/**
 * Week 4 · Break it: 1,000 buyers try to buy the same 100 seats at the same moment.
 *
 * Each VU logs in as its own buyer (loadtest-buyer-N), waits for a shared start time,
 * then POSTs one order for seat (N-1) % 100 of section A, so every seat has 10 buyers.
 * A correct system creates exactly 100 orders; every order above that is an oversell.
 * Count the real damage in the DB with loadtest/check-oversell.sql.
 *
 * Run via loadtest/run-oversell.sh (reseeds first). Env: BASE_URL, BUYERS, SEATS, LABEL.
 */
import http from "k6/http";
import { sleep } from "k6";
import exec from "k6/execution";
import { Counter, Trend } from "k6/metrics";

const BASE_URL = __ENV.BASE_URL || "http://localhost:3000";
const BUYERS = Number(__ENV.BUYERS || 1000);
const SEATS = Number(__ENV.SEATS || 100);
const PASSWORD = __ENV.PASSWORD || "TicketRush#2026";
const LABEL = __ENV.LABEL || "naive";
const RESULTS_DIR = __ENV.RESULTS_DIR || "loadtest/results";
// Logins are spread over [start - 4 s, start - 1 s]. Two macOS/Node limits shape this:
// - the TCP accept queue holds 128 pending connections (kern.ipc.somaxconn), so 1,000
//   simultaneous logins get "connection reset";
// - Node closes idle keep-alive connections after 5 s, so logging in earlier would make
//   every buy open a new connection at the same instant and overflow the queue again.
// Staggered logins keep each VU's connection warm; only the buy burst is simultaneous.
const START_DELAY_MS = 10000;
const LOGIN_LEAD_MS = 4000;
const LOGIN_SPREAD_MS = 3000;

export const options = {
  scenarios: {
    flash_sale: {
      executor: "per-vu-iterations",
      vus: BUYERS,
      iterations: 1,
      maxDuration: "3m",
    },
  },
};

const ordersCreated = new Counter("orders_created");
const seatConflicts = new Counter("seat_conflicts");
const unexpectedErrors = new Counter("unexpected_errors");
const loginFailures = new Counter("login_failures");
const lateStarts = new Counter("late_starts");
const buyDuration = new Trend("buy_duration", true);
const burstElapsed = new Trend("burst_elapsed", true);

export function setup() {
  const eventId = findEventId();
  const seatIds = findTargetSeats(eventId);
  return { seatIds, startAt: Date.now() + START_DELAY_MS };
}

export default function ({ seatIds, startAt }) {
  const buyer = exec.vu.idInTest;
  waitUntil(loginTime(buyer, startAt), false);
  const token = login(`loadtest-buyer-${buyer}@ticketrush.test`);
  if (!token) return;
  waitUntil(startAt);
  buySeat(token, seatIds[(buyer - 1) % seatIds.length], startAt);
}

function findEventId() {
  const res = http.get(`${BASE_URL}/events`);
  const events = res.json();
  if (res.status !== 200 || events.length === 0) {
    exec.test.abort(`No published event (GET /events -> ${res.status})`);
  }
  return events[0].id;
}

function findTargetSeats(eventId) {
  const seats = http.get(`${BASE_URL}/events/${eventId}/seats`).json();
  const target = seats.filter((s) => s.section === "A").slice(0, SEATS);
  if (target.some((s) => s.status !== "AVAILABLE")) {
    exec.test.abort("Target seats are not all AVAILABLE: reseed first");
  }
  return target.map((s) => s.id);
}

function login(email) {
  const res = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({ email, password: PASSWORD }),
    {
      headers: { "Content-Type": "application/json" },
      tags: { name: "login" },
    },
  );
  if (res.status === 200) return res.json("accessToken");
  loginFailures.add(1);
  console.error(`login ${email} -> ${res.status}`);
  return null;
}

function loginTime(buyer, startAt) {
  return startAt - LOGIN_LEAD_MS + ((buyer - 1) * LOGIN_SPREAD_MS) / BUYERS;
}

function waitUntil(time, countIfLate = true) {
  const wait = time - Date.now();
  if (wait > 0) sleep(wait / 1000);
  else if (countIfLate) lateStarts.add(1);
}

function buySeat(token, seatId, startAt) {
  const res = http.post(
    `${BASE_URL}/orders`,
    JSON.stringify({ seatIds: [seatId] }),
    {
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      tags: { name: "buy" },
      responseCallback: http.expectedStatuses(201, 409),
    },
  );
  buyDuration.add(res.timings.duration);
  burstElapsed.add(Date.now() - startAt);
  if (res.status === 201) ordersCreated.add(1);
  else if (res.status === 409) seatConflicts.add(1);
  else unexpectedErrors.add(1, { status: String(res.status) });
}

export function handleSummary(data) {
  const report = buildReport(data);
  const file = `${RESULTS_DIR}/${LABEL}.json`;
  return {
    [file]: JSON.stringify({ report, k6: data }, null, 2),
    stdout: formatReport(report, file),
  };
}

function buildReport(data) {
  const m = data.metrics;
  const count = (name) => (m[name] ? m[name].values.count : 0);
  const orders = count("orders_created");
  const burstMs = m.burst_elapsed ? m.burst_elapsed.values.max : 0;
  const buys = orders + count("seat_conflicts") + count("unexpected_errors");
  return {
    label: LABEL,
    buyers: BUYERS,
    seats: SEATS,
    ordersCreated: orders,
    seatConflicts409: count("seat_conflicts"),
    unexpectedErrors: count("unexpected_errors"),
    loginFailures: count("login_failures"),
    lateStarts: count("late_starts"),
    ordersAboveSeats: Math.max(0, orders - SEATS),
    buyP95Ms: round(m.buy_duration && m.buy_duration.values["p(95)"]),
    buyMedianMs: round(m.buy_duration && m.buy_duration.values.med),
    burstMs: round(burstMs),
    buyReqPerSec: burstMs > 0 ? round(buys / (burstMs / 1000)) : 0,
    errorRate: buys > 0 ? round(count("unexpected_errors") / buys, 4) : 0,
  };
}

function formatReport(r, file) {
  return [
    "",
    `Oversell test [${r.label}]: ${r.buyers} buyers -> ${r.seats} seats`,
    `  orders created     ${r.ordersCreated}  (a correct system creates ${r.seats})`,
    `  409 seat taken     ${r.seatConflicts409}`,
    `  unexpected errors  ${r.unexpectedErrors}  (error rate ${r.errorRate})`,
    `  orders above seats ${r.ordersAboveSeats}  (lower bound; the DB check has the exact oversell)`,
    `  buy p95 / median   ${r.buyP95Ms} ms / ${r.buyMedianMs} ms`,
    `  burst              ${r.burstMs} ms, ~${r.buyReqPerSec} buy req/s`,
    `  login failures     ${r.loginFailures}`,
    `  late starts        ${r.lateStarts}  (VUs that logged in after the shared start)`,
    `  saved              ${file}`,
    "",
  ].join("\n");
}

function round(value, places = 1) {
  if (value === undefined) return null;
  const f = 10 ** places;
  return Math.round(value * f) / f;
}
