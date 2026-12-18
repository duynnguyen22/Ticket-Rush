# ADR-004 — Event cache and shared rate limits

Accepted · Phase 3, Week 7 · 2026-12-18

## Context

`GET /events/:id` joins a count of available seats and fetches the venue. Many buyers read the same event during a sale. They also retry login and checkout. Only Postgres decides whether a buyer can hold or purchase a seat.

## Options

| Choice | Benefit | Cost |
|---|---|---|
| Cache-aside with invalidation | One small value per hot event, populated on demand | A missed deletion can leave a stale count until expiry |
| Write-through | Potentially fewer misses after a sale | Every writer must rebuild the summary and order concurrent updates across Redis and Postgres |
| TTL alone | No writer changes | Even a successful purchase can leave an old count visible |
| Per-process counters | No network round trip | Restarting or switching instances gives a caller more attempts |
| Redis counters | One budget across API instances | Extra network call and a dependency on Redis availability |

## Data

- The TTL-only [purchase test](../../api/test/event-cache.e2e-spec.ts) returned 3 available seats just after buying one of 3. With post-commit invalidation it returns 2 as soon as the hold succeeds. Payment also evicts the entry even though the count stays at 2.
- Twenty concurrent cold lookups in one application invoked the loader once. A concurrent invalidation prevented an older snapshot from refilling the key. A disconnected Redis client still returned HTTP 200 from Postgres.
- [Two Nest apps](../../api/test/throttle.e2e-spec.ts) shared a limit of 2 per identity. Attempt 3 returned the global 429 body. Six requests across routes used the same IP quota and request 7 returned 429.
- [Postgres plans](../perf/week-7-explain.md) show an expiry scan median of 0.218 → 0.155 ms when ordered by expiry. None of the candidate indexes improved the measured queries.

One local smoke comparison with concurrent development activity, 6 seconds per mode, 500 seats, 100 event requests/s plus 10 seat maps/s, throttling off. Use `BASE_URL=http://localhost:3001 LABEL=w7-smoke DURATION=6s loadtest/run-read.sh` on a seeded database with a free port. Repeat on a quiet machine before drawing capacity conclusions.

| Cache | Event p95 | Seat map p95 | HTTP req/s | HTTP errors | Dropped |
|---|---:|---:|---:|---:|---:|
| [Off](../../loadtest/results/read-w7-smoke-cache-false-2026-12-18T07-29-08-211Z.json) | 13.23 ms | 20.78 ms | 109.97 | 0 | 0 |
| [On](../../loadtest/results/read-w7-smoke-cache-true-2026-12-18T07-29-15-371Z.json) | 11.23 ms | 25.65 ms | 110.03 | 0 | 0 |

## Decision

**Cache-aside.** Store published event details and `availableSeats` in the same snapshot for `CACHE_TTL_SECONDS` (30 by default). Read through the injected `EVENT_CACHE` port. Bypass reads and fills with `CACHE_ENABLED=false`. Writers still delete after a successful commit so a mixed deployment can share Redis. Invalidate on hold, payment, cancellation, expiry and event edits. Batch expiry deduplicates event IDs.

**Keep seat rows in Postgres.** The map reuses the publication check but reads every seat on each request. A cached 500-seat grid would need frequent replacement and could show a held seat as selectable. The event list also stays uncached since membership and ordering depend on the clock.

**Coalesce cold reads per API process.** One promise per event avoids a local stampede. Redis 7 `SET NX GET` returns a hit or reserves a missing key with a unique five-second token before the database read. A Lua comparison lets only that token replace itself. Deletion revokes an in-flight fill. A second instance can read Postgres immediately if it sees a token. This trades duplicate cross-instance work for avoiding waits and lock recovery on the request path.

**Apply two fixed windows.** The IP guard runs before JWT validation across routes. The user guard runs after authentication and roles on order creation and payment initiation, with a separate budget per handler and buyer. Login uses a digest of the trimmed, lowercased email before credentials are checked. Malformed requests without a string email fall back to IP. The webhook has no buyer identity and only uses the global limit.

`THROTTLE_ENABLED` defaults to true. Defaults are `THROTTLE_IP_LIMIT=600` and `THROTTLE_USER_LIMIT=10` per `THROTTLE_TTL_SECONDS=60`. Redis increments the counter and sets its first expiry atomically. Excess requests receive 429 through the existing filter. Blocked attempts do not extend the window. Load scripts that start an API turn the limits off for that process.

## Consequences

- A cache outage logs a warning and sends reads to Postgres. A failed deletion or a crash between commit and deletion can leave a stale summary until expiry. The checkout transaction always checks seat state. A later outbox can retry invalidation.
- Limits fail open with a warning during Redis outages. This preserves availability but temporarily removes abuse protection. Fixed windows also allow bursts around a boundary, and buyers behind a shared IP share the global budget.
- Configure trusted proxy hops when adding a reverse proxy. Revisit distributed miss coordination if multiple API instances overload Postgres on expiry.
