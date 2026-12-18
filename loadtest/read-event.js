// Week 7. Run from the repo root against a seeded API with throttling disabled.
import http from "k6/http";
import { check } from "k6";
import exec from "k6/execution";
import { Counter, Rate, Trend } from "k6/metrics";

const base = __ENV.BASE_URL || "http://localhost:3000";
const label = __ENV.LABEL || "manual";
const duration = __ENV.DURATION || "30s";
const eventRequests = new Counter("event_requests");
const eventErrors = new Rate("event_errors");
const details = new Trend("event_duration", true);
const seats = new Trend("seat_map_duration", true);
const eventRate = Number(__ENV.EVENT_RATE || 100);
const mapRate = Number(__ENV.MAP_RATE || 10);

function scenario(rate, handler) {
  return {
    executor: "constant-arrival-rate",
    rate,
    duration,
    timeUnit: "1s",
    preAllocatedVUs: 20,
    maxVUs: 100,
    exec: handler,
  };
}

export const options = {
  scenarios: {
    event: scenario(eventRate, "readEvent"),
    seats: scenario(mapRate, "readMap"),
  },
  thresholds: {
    checks: ["rate==1"],
    http_req_failed: ["rate==0"],
    dropped_iterations: ["count==0"],
  },
};

export function setup() {
  const id = __ENV.EVENT_ID || http.get(base + "/events").json("0.id");
  if (!id) exec.test.abort("Seed a published event first");
  return base + "/events/" + id;
}

export function readEvent(url) {
  const response = http.get(url);
  eventRequests.add(1);
  eventErrors.add(response.status !== 200);
  details.add(response.timings.duration);
  check(response, {
    "event includes availability": (r) =>
      r.status === 200 && typeof r.json("availableSeats") === "number",
  });
}

export function readMap(url) {
  const response = http.get(url + "/seats");
  seats.add(response.timings.duration);
  check(response, {
    "seat map returned": (r) => r.status === 200 && Array.isArray(r.json()),
  });
}

export function handleSummary(data) {
  const m = data.metrics;
  const report = {
    label,
    duration,
    eventRate,
    mapRate,
    eventReqPerSec: m.event_requests?.values.rate,
    eventErrorRate: m.event_errors?.values.rate,
    eventP95Ms: m.event_duration?.values["p(95)"],
    seatMapP95Ms: m.seat_map_duration?.values["p(95)"],
    reqPerSec: m.http_reqs.values.rate,
    errorRate: m.http_req_failed.values.rate,
    dropped: m.dropped_iterations?.values.count || 0,
  };
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = `loadtest/results/read-${label}-${stamp}.json`;
  return {
    [file]: JSON.stringify({ report, k6: data }, null, 2),
    stdout: `${file}\n${JSON.stringify(report, null, 2)}\n`,
  };
}
