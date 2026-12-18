# Daily log

Three lines a day: what I did · what broke · what I learned.

## 2026-12-15 · Day 0
- Did: scaffolded api/ (NestJS, strict), docker-compose with Postgres 16, repo folder layout
- Broke:
- Learned:

## 2026-12-16 · Week 4
- Did: k6 oversell test (1,000 distinct buyers → 100 seats) + DB check script; naive flow oversold 900 of 1,000 orders, 3/3 runs identical
- Broke: first run lost ~40% of requests to "connection reset": macOS accept queue is 128 (somaxconn) and Node drops idle keep-alive after 5 s; fixed by staggering logins just before the burst
- Learned: under load the race window is the connection-pool wait (~700 ms median), not microseconds, so the oversell is total, not occasional

## 2026-12-16 · Week 5
- Did: seat claim behind a `SeatClaim` strategy (naive / FOR UPDATE / SKIP LOCKED / conditional UPDATE) picked by `BUY_STRATEGY`; partial unique index on active order items; e2e "10 rivals → 1 order" per strategy; k6 matrix via `loadtest/run-strategies.sh`; ADR-002
- Broke: first matrix run's `kill` hit the wrapper subshell, not node, so "pessimistic" runs silently hit the still-running naive API (needed `exec`); one `P2028` pool-wait timeout under a slow burst, now a 503
- Learned: FOR UPDATE was the fastest fix (p95 ≈ 410 ms vs 550 ms optimistic); moving the naive read into the write's transaction cut oversells from 900 to ~12 without fixing anything, so rarity is not correctness

## 2026-12-16 · Week 6
- Did: seat holds (`HELD` + `hold_expires_at`, `orders.expires_at`, 10 s release job), `PENDING → PAID | EXPIRED | CANCELLED` state machine with pay/cancel endpoints, `Idempotency-Key` interceptor backed by an `idempotency_keys` table; e2e: 5 parallel retries → 1 order; ADR-003; web checkout shows the hold with a countdown and a Pay button
- Broke: an `async` supertest helper turned the chainable `.expect()` into a Promise (11 type errors); the first interceptor draft completed the key with the wrong status because Nest applies `@HttpCode` after interceptors, so the code is read from metadata
- Learned: idempotency has to reserve *before* the handler runs; a check-then-store design lets parallel retries through, the same shape as the Week 4 oversell

## 2026-12-18 · Week 7
- Did — Cached event summaries, shared Redis rate limits across instances and checked three query plans. Median event p95 fell from 22.51 to 12.50 ms across three complete pairs.
- Broke — TTL alone showed 3 available seats after one of 3 sold. A Redis fallback coincided with 149 dropped iterations in a separate run.
- Learned — Deleting a summary after commit must also stop an older read from refilling it. Seat rows stay live in Postgres.

## 2026-12-18 · Week 8
- Did — Added signed mock payments, BullMQ confirmation and email jobs, QR tickets, dead letters and a worker crash drill.
- Broke — SIGKILL during confirmation left the order PENDING. The replacement recovered in 62 seconds with one payment, sold seat, outbox receipt and matching QR email.
- Learned — Committing PAID and the event together closes the gap before scheduling mail. The order ID keeps redelivery safe.

## 2026-12-18 · Week 9
- Did — Added signed queue grants and the OrderPaid outbox. All 5,000 buyers finished in 291.98 s with 100 sales, zero oversells and checkout p95 of 28.70 ms.
- Broke — Redis timeouts cost 63 admissions. Batching still lost 64, and a later run hit 465 TCP resets during login. A failed outbox publish left the event pending for retry.
- Learned — Repeat a timed-out join with ZADD NX to keep its rank. SKIP LOCKED separates relays, but a crash after publication still needs duplicate-safe consumers.

## 2026-12-18 · Phase 3 review
- Did — Used the signed capture time for settlement, protected in-flight payments, added confirmation and outbox recovery, and made admission single-use.
- Broke — Before the fix, cancellation during payment returned 200 and one grant created two orders. Tests now cover both races and recover missing and failed jobs.
- Measured — The worker recovered in 61 s with one QR email. The 1,000-buyer burst reached 1,912 buy requests/s at 484.5 ms p95 with 900 expected conflicts, zero oversells and zero unexpected errors.
