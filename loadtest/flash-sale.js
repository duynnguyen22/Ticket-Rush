// Week 9. Run via run-flash-sale.sh with WAITING_ROOM_ENABLED=true on the API.
import { sleep } from "k6";
import http from "k6/http";
import exec from "k6/execution";
import { Counter, Trend } from "k6/metrics";

const base = __ENV.BASE_URL || "http://localhost:3000";
const buyers = Number(__ENV.BUYERS || 5000);
const seats = Math.min(100, buyers);
const label = __ENV.LABEL || "flash-sale";
const admissionElapsed = new Trend("admission_elapsed", true);
const admitted = new Counter("admitted");
const conflicts = new Counter("seat_conflicts");
const payments = new Counter("payments_started");
const throttled = new Counter("rate_limited");
const duration = new Trend("buy_duration", true);

export const options = {
  scenarios: {
    sale: {
      executor: "per-vu-iterations",
      vus: buyers,
      iterations: 1,
      maxDuration: "12m",
    },
  },
  thresholds: {
    http_req_failed: ["rate==0"],
    admitted: [`count==${buyers}`],
    payments_started: [`count==${seats}`],
    seat_conflicts: [`count==${buyers - seats}`],
  },
};

export function setup() {
  const event = http.get(`${base}/events`).json()[0];
  if (!event) exec.test.abort("Reseed the sale first");
  const ids = http
    .get(`${base}/events/${event.id}/seats`)
    .json()
    .filter((s) => s.section === "A" && s.status === "AVAILABLE")
    .slice(0, seats)
    .map((s) => s.id);
  if (ids.length !== seats) exec.test.abort("Expected fresh section A seats");
  return { eventId: event.id, ids };
}

export default function ({ eventId, ids }) {
  const buyer = exec.vu.idInTest;
  // Spread TCP accepts, then keep the connection warm by polling every ~2s.
  sleep((buyer - 1) / 200);
  const token = login(buyer);
  if (!token) return;
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
  const grant = waitForAdmission(eventId, headers);
  if (!grant) return;
  admissionElapsed.add(exec.instance.currentTestRunDuration);
  admitted.add(1);
  const orderId = reserve(ids[(buyer - 1) % ids.length], headers, grant);
  if (orderId) pay(orderId, headers);
}

function ok(response, expected) {
  throttled.add(response.status === 429 ? 1 : 0);
  return response.status === expected;
}

function login(buyer) {
  const email = `loadtest-buyer-${buyer}@ticketrush.test`;
  const password = __ENV.SEED_PASSWORD || "TicketRush#2026";
  const res = http.post(
    `${base}/auth/login`,
    JSON.stringify({ email, password }),
    {
      headers: { "Content-Type": "application/json" },
    },
  );
  return ok(res, 200) && res.json("accessToken");
}

function waitForAdmission(eventId, headers) {
  const url = `${base}/events/${eventId}/queue`;
  let res = http.post(url, null, { headers });
  while (ok(res, 200)) {
    if (res.json("admitted")) {
      const grant = res.json("admissionToken");
      if (!grant) exec.test.abort("Enable the waiting room before the sale");
      return grant;
    }
    sleep(1.8 + Math.random() * 0.4);
    res = http.get(url, { headers });
  }
  return null;
}

function reserve(seat, headers, grant) {
  const res = http.post(`${base}/orders`, JSON.stringify({ seatIds: [seat] }), {
    headers: {
      ...headers,
      "X-Admission-Token": grant,
      "Idempotency-Key": seat,
    },
    responseCallback: http.expectedStatuses(201, 409),
  });
  duration.add(res.timings.duration);
  conflicts.add(res.status === 409 ? 1 : 0);
  return ok(res, 201) && res.json("id");
}

function pay(order, headers) {
  const url = `${base}/orders/${order}/payments`;
  const res = http.post(url, "{}", { headers, tags: { name: "pay" } });
  if (ok(res, 201)) payments.add(1);
}

export function handleSummary(data) {
  const m = data.metrics;
  const report = {
    label,
    buyers,
    seats,
    lastAdmissionObservedMs: m.admission_elapsed?.values.max,
    runDurationMs: data.state.testRunDurationMs,
    admitted: m.admitted?.values.count || 0,
    seatConflicts409: m.seat_conflicts?.values.count || 0,
    paymentsStarted: m.payments_started?.values.count || 0,
    rateLimited429: m.rate_limited?.values.count || 0,
    errorRate: m.http_req_failed?.values.rate,
    httpReqPerSec: m.http_reqs?.values.rate,
    buyReqPerSec:
      ((m.admitted?.values.count || 0) * 1000) / data.state.testRunDurationMs,
    buyP95Ms: m.buy_duration?.values["p(95)"],
  };
  return {
    stdout: JSON.stringify(report, null, 2) + "\n",
    [`loadtest/results/${label}.json`]: JSON.stringify(
      { report, k6: data },
      null,
      2,
    ),
  };
}
