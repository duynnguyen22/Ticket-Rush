# TicketRush

A flash-sale ticket booking platform. Thousands of buyers hit the same 100 seats in the same second; the system must never sell a seat twice, never lose a payment, and stay up.

Built as a project-first backend & infrastructure learning roadmap: **build → break → fix → measure → write it down**.

## Problem

Organizers create events at a venue with seats. Buyers browse, hold a seat for 10 minutes, pay, and receive an e-ticket with a QR code. Under a flash sale, a naive "read seat → check available → mark sold" flow oversells. This repo shows the oversell with numbers, then fixes it and measures each fix.

## Architecture

Target after Phase 5:

```
Next.js web / k6 ──▶ Nginx/ALB ──▶ NestJS API ×3 ──▶ Redis (cache · locks · queue)
                                         │        ──▶ PgBouncer ──▶ Postgres primary + read replica
                                         │        ──▶ BullMQ workers (email · payment) ──▶ payment webhook
                                         └──▶ Prometheus · Grafana · OpenTelemetry
```

Each box is added only when a measured problem asks for it.

**Stack:** NestJS · PostgreSQL · Prisma · Redis · BullMQ · Docker · GitHub Actions · Nginx · Terraform + AWS · k6 · Prometheus/Grafana · OpenTelemetry · thin Next.js frontend.

## Roadmap

| Phase | Focus | Weeks | Proof |
|---|---|---|---|
| 1 | Solid monolith | 1–3 | Auth, roles, data model, buy flow, tests, Docker Compose |
| 2 | Correctness under concurrency | 4–6 | Zero oversells under 1,000 concurrent buyers; seat holds; idempotency |
| 3 | Performance & async | 7–9 | Redis cache + rate limit, BullMQ jobs, payment webhook, waiting room, outbox |
| 4 | Production infrastructure | 10–12 | CI/CD, HTTPS on a VPS, backups, Terraform on AWS |
| 5 | Observability & scale | 13–15 | Logs, metrics, tracing, 3 API instances, PgBouncer, capacity numbers |
| 6 | Distributed systems (optional) | 16–20 | Extracted service, message broker, saga, Kubernetes, chaos drill |

## Decisions

Architecture Decision Records live in [`docs/adr/`](docs/adr/).

| # | Decision | Status |
|---|---|---|
| [001](docs/adr/001-orm-choice.md) | Prisma 7 as the ORM; raw SQL only where locking needs it | Accepted |
| [002](docs/adr/002-locking-strategy.md) | `SELECT … FOR UPDATE` for the seat claim, plus a partial unique index on active order items as the last line of defense | Accepted |
| [003](docs/adr/003-holds-and-idempotency.md) | Holds on the seat row (`HELD` + expiry, 10 s release job); `Idempotency-Key` as a reserve-then-complete row | Accepted |
| [004](docs/adr/004-caching-and-rate-limiting.md) | Cache event summaries and share rate limits in Redis | Accepted |
| [005](docs/adr/005-queues-and-payments.md) | Confirm signed payment callbacks in BullMQ and issue QR tickets | Accepted |
| [006](docs/adr/006-outbox-and-waiting-room.md) | Queue buyers per event and publish paid orders from Postgres | Accepted |

## Benchmarks
### Oversell test (1,000 buyers → 100 seats)

Each row: 3 runs on 2026-12-16, `BUY_STRATEGY` as named, oversold counted in the database.

| Flow (`BUY_STRATEGY`) | Oversold per run | Buy p95 | Buy req/s | Errors |
|---|---|---|---|---|
| Naive, Week 4 (read outside the transaction) | **900 / 900 / 900** | 931–987 ms | 959–1,022 | 0 |
| `naive`, Week 5 (read + write in one transaction) | **13 / 11 / 12** | 486–677 ms | 1,391–1,832 | 0 |
| `pessimistic` · A: `SELECT … FOR UPDATE` | 0 / 0 / 0 | **403–429 ms** | **2,041–2,242** | 0 |
| `skip_locked` · A': `FOR UPDATE SKIP LOCKED` | 0 / 0 / 0 | 399–444 ms | 2,079–2,146 | 0 |
| `optimistic` · B: conditional `UPDATE … RETURNING` | 0 / 0 / 0 | 544–565 ms | 1,639–1,692 | 0 |
| `naive` + unique index · C alone | 0 / 0 / 0 | 500–679 ms | 1,389–1,754 | 0 |
| `optimistic` + unique index | 0 / 0 / 0 | 609–759 ms | 490–1,529 | 1 (503, pool wait) |
| **`pessimistic` + unique index (shipped)** | 0 / 0 / 0 | 485–528 ms | 1,724–1,795 | 0 |
| `pessimistic`, Week 6 hold flow (`HELD` + expiry) | 0 / 0 / 0 | 491–537 ms (one noisy run: 1,791) | 511–1,876 | 0 |
| `optimistic`, Week 6 hold flow | 0 / 0 / 0 | 578–981 ms | 918–1,531 | 0 |

Details: [Bug: overselling](#bug-overselling), [Fix: three ways, measured](#fix-three-ways-measured) and [Checkout: holds and idempotency](#checkout-holds-and-idempotency). Decisions: [ADR-002](docs/adr/002-locking-strategy.md), [ADR-003](docs/adr/003-holds-and-idempotency.md).

## Phase 3 · Performance and async checkout

### Week 7 · Event cache and rate limits
Redis caches event summaries for 30 seconds. Holds, payments, cancellations, expiry and organizer edits invalidate after commit. Seat maps read live rows. Each minute, the default limits allow 600 requests per IP, 10 attempts per identity per sensitive endpoint and 60 queue polls per buyer. Login uses email plus IP. Signed payment webhooks bypass both limits. See [query plans](docs/perf/week-7-explain.md).

Three complete `loadtest/run-read.sh` pairs on 2026-12-18, 30 seconds each mode, 500 seats, throttling off. The target was 100 event reads/s plus 10 maps/s. [ADR-004](docs/adr/004-caching-and-rate-limiting.md) links the runs and documents three attempts repeated after dropped iterations, including a Redis fallback.

| Cache | GET /events/:id p95 (ms) | Event req/s | Map p95 (ms) | HTTP errors | Dropped |
|---|---|---|---|---|---|
| Off | 17.28 / 22.51 / 45.35 | 99.97 / 99.89 / 99.96 | 25.16 / 32.03 / 61.88 | 0% | 0 |
| On | 12.50 / 12.39 / 14.66 | 100.02 / 99.96 / 99.96 | 25.99 / 25.92 / 29.41 | 0% | 0 |

With throttling off, the 1,000-buyer [baseline](loadtest/results/phase3-pessimistic-2026-12-18T14-48-38.json) and [pre-review run](loadtest/results/phase3-final-pessimistic-2026-12-18T15-02-47.json) each produced 100 holds, 900 expected conflicts, [zero oversells](loadtest/results/phase3-final-pessimistic-2026-12-18T15-02-47-db.txt) and 0% unexpected errors. Checkout p95 was 546.4 / 481.6 ms at 1,706.5 / 1,926.8 buy requests/s. The [review rerun](loadtest/results/phase3-review-pessimistic-2026-12-18T15-28-09.json) had the same counts and [zero oversells](loadtest/results/phase3-review-pessimistic-2026-12-18T15-28-09-db.txt), with p95 of 484.5 ms and 1,912 buy requests/s.

### Week 8 · Payments and QR tickets
`POST /orders/:id/payments` starts a mock payment. The signed webhook records capture time and schedules confirmation. Cancel returns 409 during payment. A pending callback gets up to ten minutes of grace after expiry. A recorded on-time capture stays protected until confirmation, and a reconciler retries stranded confirmations. Poll `GET /orders/:id` until PAID, then fetch `GET /orders/:id/ticket`. Admins review late captures at `GET /payments/review` for manual refund. The email worker writes the signed QR to `api/tmp/outbox-mail/<orderId>.html`.

Run `loadtest/drill-kill-worker.sh` with a seeded database, curl, jq and no API or workers running. [Recovery took 62 seconds](loadtest/results/drill-kill-worker-2026-12-18T14-48-52.txt) after restarting the worker. The [review rerun](loadtest/results/drill-kill-worker-review-2026-12-18T15-28-23.txt) took 61 seconds. One payment succeeded, one order became PAID, one seat sold and one published event produced one receipt and one matching email.

### Week 9 · Waiting room and transactional outbox
With `WAITING_ROOM_ENABLED=true`, the web client joins `POST /events/:id/queue`, polls with GET every two seconds and passes `X-Admission-Token` on checkout. Each event admits up to 1,200 buyers per minute with 120-second single-use grants. Retry a completed request with the same idempotency key. A new attempt requires rejoining. Payment confirmation writes `OrderPaid` in the sale transaction. The relay publishes it to `order-events`, whose consumer schedules email before recording its receipt. The relay reopens published events missing receipts after ten minutes.

The [5,000-VU run](loadtest/results/phase3-flash-final-2026-12-18T15-07-34-60061.json) admitted everyone by 291.95 s. There were 100 payments, 4,900 expected conflicts, [zero oversells](loadtest/results/phase3-flash-final-2026-12-18T15-07-34-60061-db.txt), 0% unexpected errors and zero 429s. Admission paced these requests and the shared IP limit was raised to 200,000. This workload differs from the simultaneous burst above. Checkout p95 was 28.70 ms at 17.12 attempts/s (1,195.5 HTTP req/s overall). All 100 receipts arrived within 5.224 s of the first event and 0.353 s of the last.

Run `loadtest/run-flash-sale.sh` against an API started with `WAITING_ROOM_ENABLED=true THROTTLE_IP_LIMIT=200000` for the shared test IP. **Reseeds the dev database.** [ADR-006](docs/adr/006-outbox-and-waiting-room.md) covers three failed runs, the retry and two recovered background timeouts.

## How to run

Requires Node 24, pnpm and Docker. In the root `.env`, generate separate values for `JWT_ACCESS_SECRET`, `PAYMENT_WEBHOOK_SECRET` and `TICKET_SIGNING_SECRET` with `openssl rand -base64 48` for each.

```bash
cp .env.example .env                        # then set the three secrets
docker compose -p ticket_rush up -d postgres redis  # localhost ports 5433 and 6379
cd api && pnpm install                      # approve Prisma/bcrypt build scripts if pnpm asks
pnpm prisma migrate dev                     # create the tables
pnpm prisma generate                        # generate the Prisma client into src/generated
pnpm prisma db seed                         # 3 users, 1 venue, 1 event, 500 seats (wipes data)
pnpm start:dev                              # API on http://localhost:3000
```

`BUY_STRATEGY` (default `pessimistic`) picks how `POST /orders` claims seats: `naive | pessimistic | skip_locked | optimistic` ([ADR-002](docs/adr/002-locking-strategy.md)). `HOLD_TTL_SECONDS` (default 600) sets the capture deadline.

- API docs (Swagger): http://localhost:3000/docs (spec at `/docs-json`). Log in with `POST /auth/login`, then click **Authorize**.
- Seed accounts: `admin@`, `organizer@`, `buyer@ticketrush.test`; password in `api/prisma/seed.ts` (or `SEED_PASSWORD`).

Frontend (thin Next.js, talks to the API through a `/api` rewrite):

```bash
cd web && pnpm install
cp .env.example .env.local                  # API_URL=http://localhost:3000
pnpm dev                                    # http://localhost:3001
```

Tests (unit with fakes + e2e against a separate `<db>_test` Postgres database, created automatically):

```bash
cd api && pnpm test:all
```

Manual checks by hand (API, Swagger, web buy flow): [docs/manual-testing.md](docs/manual-testing.md).

DB GUI: host `localhost`, port `5433`, user/password/db `ticketrush`.

## Bug: overselling
Until Week 5, `POST /orders` was the naive flow: read seat, check `AVAILABLE`, insert order, mark `SOLD`. It was racy on purpose. It is still available as `BUY_STRATEGY=naive` for comparison (the unique index now stops it from overselling, see below).

**Reproduce it** with k6, Postgres and Redis running. Start the API with `THROTTLE_ENABLED=false` and `WAITING_ROOM_ENABLED=false`.

```bash
COMPOSE_PROJECT_NAME=ticket_rush loadtest/run-oversell.sh naive
```

The script reseeds the database, adds 1,000 buyers (`api/prisma/seed-loadtest.ts`) and runs [`loadtest/oversell.js`](loadtest/oversell.js). Each buyer logs in, then all 1,000 send `POST /orders` for one of 100 seats in section A at the same instant, so each seat gets 10 buyers. Finally it counts the damage in the database with [`loadtest/check-oversell.sql`](loadtest/check-oversell.sql). Results are saved in [`loadtest/results/`](loadtest/results/).

**Result (3 runs, 2026-12-16, MacBook, API in dev mode, Postgres 16 in Docker):** every buyer got `201 Created`. All 100 seats were sold 10 times each, to 10 different buyers: **900 oversold seats out of 1,000 orders**. The result was identical in all 3 runs.

**Why it happens.** The check and the write are separate steps, and nothing stops a second buyer from acting between them:

```
time  Buyer A (tx A)                          Buyer B (tx B)
 t1   SELECT seat A-1-1 → AVAILABLE
 t2                                           SELECT seat A-1-1 → AVAILABLE
 t3   check passes                            check passes
 t4   INSERT order + order_item; UPDATE seat SET status='SOLD'; COMMIT
 t5                                           INSERT order + order_item; UPDATE seat SET status='SOLD'; COMMIT
      → two PAID orders for one seat. B's UPDATE doesn't fail: it sets SOLD again.
```

- The race window is between the SELECT and the UPDATE in [`naive.claim.ts`](api/src/modules/orders/claims/naive.claim.ts) (in Week 4 it sat between `findSeatsForPurchase` and `createPaidOrder` in the service).
- The write cannot notice the problem. The `updateMany` has no `AND status = 'AVAILABLE'`, and (until Week 5) `order_items` had no unique rule per seat.
- **Why 100%, not "a few".** The API shares a pool of 10 DB connections (node-postgres default). In a burst, all 1,000 `SELECT`s queue for the pool before any purchase transaction does, so every buyer reads the seat while it is still `AVAILABLE`. Under load, the race window is the pool wait (median ~700 ms), not microseconds.

**Harness notes.** macOS accepts only 128 pending TCP connections (`kern.ipc.somaxconn`), and Node closes idle keep-alive connections after 5 s. So the script spreads logins over the 4 s before the start, and each buy reuses its warm connection. A first attempt that logged everyone in at once lost about 40% of requests to `connection reset` (`naive-run1-*` in results).

## Fix: three ways, measured
Week 5 moved the seat claim behind a `SeatClaim` interface ([`api/src/modules/orders/claims/`](api/src/modules/orders/claims/)), selected by `BUY_STRATEGY`, and ran the same k6 test against each:

- **A. Pessimistic** (`pessimistic`): `SELECT … FROM seats … FOR UPDATE OF s ORDER BY id` inside the transaction. A rival's SELECT blocks on the row lock, then sees `SOLD` and gets a 409. `skip_locked` is the same with `SKIP LOCKED`: rivals skip the locked row and fail fast.
- **B. Optimistic** (`optimistic`): `UPDATE seats SET status = 'SOLD' WHERE id IN (…) AND status = 'AVAILABLE' RETURNING *`. The write is the check; fewer rows than asked means someone won first, and the transaction rolls back.
- **C. Constraint** (always on): migration `order_items_active_seat_unique` adds `CREATE UNIQUE INDEX … ON order_items(seat_id) WHERE released_at IS NULL`. Even the naive code cannot insert a second active ticket for a seat; the `P2002` becomes a 409.

**Result:** 0 oversells in every run of A, A', B and C (table above). Pessimistic was fastest: a losing buyer costs one blocked SELECT, while a losing optimistic buyer costs an UPDATE that matches nothing plus a lookup to explain the 409. Shipped default: `pessimistic` + the index. One request in 6,000 hit Prisma's 2 s wait for a pool connection (`P2028`, now a 503): the first measurement that argues for a waiting room (Week 9).

**Surprise.** Just moving the naive read into the same transaction as the write (one connection, no lock) cut oversells from 900 to about 12. The window got smaller; the bug did not go away.

**Proof in tests:** [`api/test/oversell.e2e-spec.ts`](api/test/oversell.e2e-spec.ts) fires 10 parallel buyers at one seat for every strategy and expects exactly one order.

**Reproduce the comparison** (Postgres up, nothing on port 3000):

```bash
COMPOSE_PROJECT_NAME=ticket_rush loadtest/run-strategies.sh 3 naive pessimistic skip_locked optimistic
```

**Study (Week 5):** PostgreSQL docs, [13.3.2 Row-Level Locks](https://www.postgresql.org/docs/16/explicit-locking.html#LOCKING-ROWS) (`FOR UPDATE`, `SKIP LOCKED`), [7.8 SELECT … The Locking Clause](https://www.postgresql.org/docs/16/sql-select.html#SQL-FOR-UPDATE-SHARE), [11.8 Partial Indexes](https://www.postgresql.org/docs/16/indexes-partial.html); Prisma [interactive transactions](https://www.prisma.io/docs/orm/prisma-client/queries/transactions#interactive-transactions) (`maxWait`, `timeout`).

## Checkout: holds and idempotency
Week 6 turned the instant purchase into a real checkout ([ADR-003](docs/adr/003-holds-and-idempotency.md)):

- `POST /orders` now **holds** the seats: the order is `PENDING` with `expiresAt` 10 minutes ahead, the seats are `HELD` (the grid shows them as taken). Week 8 replaced direct payment with `POST /orders/:id/payments` and asynchronous confirmation. Before payment starts, `POST /orders/:id/cancel` returns the seats to sale. `GET /orders/:id` for the owner.
- **Order state machine:** `PENDING → PAID | EXPIRED | CANCELLED`, nothing else. Enforced twice: in code ([`order-state.ts`](api/src/modules/orders/order-state.ts)) and in every SQL write, which is conditional on the current status, so a buyer paying and the expiry job can never both win.
- **Expiry job:** [`hold-expiry.service.ts`](api/src/modules/orders/hold-expiry.service.ts) runs every 10 s, moves lapsed `PENDING` orders without payment protection to `EXPIRED`, releases their items and frees the seats. Paying checks `expires_at` itself, so a late job can delay a seat's return but never oversell it.
- **`Idempotency-Key`:** send any unique string per attempt on `POST /orders`. The key is reserved in `idempotency_keys` *before* the order is created, so parallel retries can't all get in: one runs, the others get 409 while it is in flight and the stored response afterwards (`Idempotent-Replayed: true`). Same key with a different body → 422. Keys live 24 h.

**Proof in tests:** [`api/test/checkout.e2e-spec.ts`](api/test/checkout.e2e-spec.ts): 5 parallel identical requests → exactly 1 order; hold → pay → `SOLD`; cancel frees the seat; a lapsed hold is expired by the job and the seat is buyable again; every invalid transition is a 409.

**Still true under load:** the hold flow re-ran the oversell test (table above): 0 oversells, same cost as marking `SOLD`.

**Study (Week 6):** Stripe, [Idempotent requests](https://docs.stripe.com/api/idempotent_requests); IETF draft [The Idempotency-Key HTTP Header Field](https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/); PostgreSQL docs, [Partial Indexes](https://www.postgresql.org/docs/16/indexes-partial.html) (why released items don't count).

**Study (Week 4):** PostgreSQL docs, [13.2 Transaction Isolation](https://www.postgresql.org/docs/16/transaction-iso.html) and [13.3 Explicit Locking](https://www.postgresql.org/docs/16/explicit-locking.html); *Designing Data-Intensive Applications*, ch. 7 (lost updates, write skew).
