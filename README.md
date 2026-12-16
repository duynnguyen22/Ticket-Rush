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

## Benchmarks

### Oversell test (1,000 buyers → 100 seats)

| Flow | Orders created | Seats sold | Oversold | Buy p95 | Buy req/s | Errors | Runs |
|---|---|---|---|---|---|---|---|
| Naive (Week 4) | 1,000 | 100 | **900** | 931–987 ms | 959–1,022 | 0 | 3/3 identical |

Details and how to reproduce: [Bug: overselling](#bug-overselling). Fixed flows are added in Week 5.

## How to run

Requires Node 24, pnpm and Docker.

```bash
cp .env.example .env                        # then set JWT_ACCESS_SECRET: openssl rand -base64 48
docker compose up -d                        # Postgres 16 on localhost:5433
cd api && pnpm install                      # approve Prisma/bcrypt build scripts if pnpm asks
pnpm prisma migrate dev                     # create the tables
pnpm prisma generate                        # generate the Prisma client into src/generated
pnpm prisma db seed                         # 3 users, 1 venue, 1 event, 500 seats (wipes data)
pnpm start:dev                              # API on http://localhost:3000
```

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

`POST /orders` is the naive flow: read seat, check `AVAILABLE`, insert order, mark `SOLD`. It is racy on purpose until Week 5 fixes it.

**Reproduce it** (API running, Postgres up, k6 installed):

```bash
loadtest/run-oversell.sh naive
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

- The race window is between `findSeatsForPurchase` and `createPaidOrder` in [`orders.service.ts`](api/src/modules/orders/orders.service.ts).
- The write cannot notice the problem. `updateMany` in [`orders.repository.ts`](api/src/modules/orders/orders.repository.ts) has no `AND status = 'AVAILABLE'`, and `order_items` has no unique rule per seat.
- **Why 100%, not "a few".** The API shares a pool of 10 DB connections (node-postgres default). In a burst, all 1,000 `SELECT`s queue for the pool before any purchase transaction does, so every buyer reads the seat while it is still `AVAILABLE`. Under load, the race window is the pool wait (median ~700 ms), not microseconds.

**Harness notes.** macOS accepts only 128 pending TCP connections (`kern.ipc.somaxconn`), and Node closes idle keep-alive connections after 5 s. So the script spreads logins over the 4 s before the start, and each buy reuses its warm connection. A first attempt that logged everyone in at once lost about 40% of requests to `connection reset` (`naive-run1-*` in results).

**Study (Week 4):** PostgreSQL docs, [13.2 Transaction Isolation](https://www.postgresql.org/docs/16/transaction-iso.html) and [13.3 Explicit Locking](https://www.postgresql.org/docs/16/explicit-locking.html); *Designing Data-Intensive Applications*, ch. 7 (lost updates, write skew).
