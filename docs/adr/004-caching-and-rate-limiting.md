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

The integrated service ran three complete pairs with `loadtest/run-read.sh` on 2026-12-18. Each mode ran for 30 seconds against 500 seats, targeting 100 event requests/s and 10 seat maps/s. Throttling was disabled. These rates measure latency at a fixed load.

| Pair · cache | Event p95 (ms) | Map p95 (ms) | Event req/s | All req/s | HTTP errors | Dropped |
|---|---:|---:|---:|---:|---:|---:|
| [1 · Off](../../loadtest/results/read-phase3-1-cache-false-2026-12-18T07-42-56-654Z.json) | 17.28 | 25.16 | 99.97 | 109.99 | 0% | 0 |
| [1 · On](../../loadtest/results/read-phase3-1-cache-true-2026-12-18T07-43-28-313Z.json) | 12.50 | 25.99 | 100.02 | 110.02 | 0% | 0 |
| [2b · Off](../../loadtest/results/read-phase3-2b-cache-false-2026-12-18T07-45-22-125Z.json) | 22.51 | 32.03 | 99.89 | 109.92 | 0% | 0 |
| [2b · On](../../loadtest/results/read-phase3-2b-cache-true-2026-12-18T07-45-57-054Z.json) | 12.39 | 25.92 | 99.96 | 109.99 | 0% | 0 |
| [3c · Off](../../loadtest/results/read-phase3-3c-cache-false-2026-12-18T07-48-01-192Z.json) | 45.35 | 61.88 | 99.96 | 109.99 | 0% | 0 |
| [3c · On](../../loadtest/results/read-phase3-3c-cache-true-2026-12-18T07-48-32-889Z.json) | 14.66 | 29.41 | 99.96 | 109.99 | 0% | 0 |

Median event p95 fell from 22.51 to 12.50 ms. The map used a cached publication check but queried live seats in both modes. Its p95 rose slightly in the first pair and fell in the other two. The results do not establish a benefit from caching seat rows. Keep live reads for freshness.

The harness requires zero dropped iterations and rejects Redis fallback. All attempts are in [results](../../loadtest/results/). Pair 2 had a Redis fallback, 149 drops and event p95 of 130.12 ms with caching on. Runs 3 and 3b stopped in the off leg with 5 and 26 drops. All returned zero HTTP errors for completed requests. We repeated those pairs as 2b and 3c with unchanged settings. The spread between runs limits the precision of the estimate.

## Decision

**Cache-aside.** Store published event details and `availableSeats` in the same snapshot for `CACHE_TTL_SECONDS` (30 by default). Read through the injected `EVENT_CACHE` port. Bypass reads and fills with `CACHE_ENABLED=false`. Writers still delete after a successful commit so a mixed deployment can share Redis. Invalidate on hold, payment, cancellation, expiry and event edits. Batch expiry deduplicates event IDs.

**Keep seat rows in Postgres.** The map reuses the publication check but reads every seat on each request. A cached 500-seat grid would need frequent replacement and could show a held seat as selectable. The event list also stays uncached since membership and ordering depend on the clock.

**Coalesce cold reads per API process.** One promise per event avoids a local stampede. Redis 7 `SET NX GET` returns a hit or reserves a missing key with a unique five-second token before the database read. A Lua comparison lets only that token replace itself. Deletion revokes an in-flight fill. A second instance can read Postgres immediately if it sees a token. This trades duplicate cross-instance work for avoiding waits and lock recovery on the request path.

**Apply two fixed windows.** The IP guard runs before JWT validation across routes. The user guard runs after authentication and roles on order creation, payment initiation and queue joins, with a separate budget per handler and buyer. Queue status has its own buyer limit of one request per second averaged over the same window (60 per minute by default), so a two-second poll leaves headroom for retries. Login hashes the client IP with the trimmed, lowercased email before checking credentials. Exhausting this budget leaves the same account accessible from another IP. Malformed requests without a string email fall back to IP. The payment webhook skips both windows so a provider can deliver a burst from a shared IP. HMAC authentication still applies even after the IP budget runs out.

`THROTTLE_ENABLED` defaults to true. Defaults are `THROTTLE_IP_LIMIT=600` and `THROTTLE_USER_LIMIT=10` per `THROTTLE_TTL_SECONDS=60`. Redis increments the counter and sets its first expiry atomically. Excess requests receive 429 through the existing filter. Blocked attempts do not extend the window. Load scripts that start an API turn the limits off for that process.

## Consequences

- A cache outage logs a warning and sends reads to Postgres. A failed deletion or a crash between commit and deletion can leave a stale summary until expiry. The checkout transaction always checks seat state. Confirmation retries invalidate the summary again.
- Limits fail open with a warning during Redis outages. This preserves availability but temporarily removes abuse protection. Fixed windows also allow bursts around a boundary, and buyers behind a shared IP share the global budget.
- Configure trusted proxy hops when adding a reverse proxy. Revisit distributed miss coordination if multiple API instances overload Postgres on expiry.
