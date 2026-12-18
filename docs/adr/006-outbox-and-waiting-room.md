# ADR-006 · Transactional outbox and waiting room

Accepted on 2026-12-18 for Phase 3, Week 9.

## Context

The payment transaction changes an order to `PAID` and sells the seats in Postgres. A worker needs to hear about the payment through BullMQ in Redis. This creates a dual-write problem. A crash between committing and publishing silently loses the notification. Publishing first can announce a payment that rolls back.

Seat locks and the unique active-ticket index prevent oversells. They still let thousands of requests compete for the ten database connections. In Week 5, one of 6,000 requests timed out waiting for a connection ([ADR-002](002-locking-strategy.md)). A buyer who retries aggressively can also crowd out someone who arrived earlier.

## Options

| Approach | Trade-off |
| --- | --- |
| Enqueue inside the payment transaction | BullMQ can accept work before a failed commit. Redis latency also extends seat locks. |
| Enqueue after commit | Simple, with a crash window that needs reconciliation. |
| Store an event in the payment transaction and relay it | One atomic Postgres commit. Requires polling and duplicate-safe consumers. |
| Reject excess traffic and ask buyers to retry | Limits work, but rewards repeated attempts and gives buyers no place in line. |
| Queue buyers separately for each event | Gives buyers a visible rank and bounds new admissions. Costs Redis memory and polling traffic. |

## Data

The [500-VU smoke run](../../loadtest/results/w9-smoke-2026-12-18T14-29-26-27641.json) used the synchronous pay endpoint and a limit of 1,200 admissions per minute. Other lanes shared the machine. These figures cover the whole sale, including staggered logins and polling.

| Measure | Result |
| --- | --- |
| Admitted / attempted checkout | 500 / 500 |
| Paid / expected seat conflicts | 100 / 400 |
| HTTP requests/s / checkout attempts/s | 162.6 / 16.7 |
| Checkout p95 | 740.9 ms |
| Unexpected HTTP errors / 429s | 0% / 0 |
| Oversells / remaining buyers / unpublished rows | 0 / 0 / 0 |

The [database check](../../loadtest/results/w9-smoke-2026-12-18T14-29-26-27641-db.txt) found 100 distinct active seats and a consumer receipt for each of the 100 paid orders. The official 5,000-VU run follows integration with asynchronous payments and rate limiting.

[Outbox tests](../../api/test/outbox.e2e-spec.ts) rolled back an event with its transaction, ran two relays against one row, redelivered the job and forced a failed publish followed by a successful retry. [Waiting-room tests](../../api/test/waiting-room.e2e-spec.ts) raced two admission ticks for one slot and checked the buyer and event restrictions.

## Decision

### Publish from an outbox

Call `await this.outbox.orderPaid(tx, orderId)` once inside the transaction that wins the conditional `PENDING → PAID` update. A rollback discards the event along with the order and seat changes. This call belongs in the confirmation job when asynchronous payments land.

Every 500 ms a relay locks up to 50 unpublished rows with `FOR UPDATE SKIP LOCKED`. Other relays skip those rows. Each event goes to `order-events` with the event UUID as the BullMQ job ID. The relay increments attempts and marks only acknowledged writes published. A failed write stays eligible.

Delivery is **at least once**. A crash after Redis accepts a job but before Postgres commits `published_at` leaves the event available for another relay. A stable job ID helps while BullMQ retains the original job. Consumers must also handle retries after job removal and crashes during processing. The example consumer inserts one receipt per event ID with a primary key and conflict handling. A consumer changing business data should commit its receipt and effect together. For an external effect, use the event ID as the provider's idempotency key.

### Admit buyers in arrival order

With `WAITING_ROOM_ENABLED=true`, a buyer joins through `POST /events/:id/queue`. Redis scores a sorted set by server join time in microseconds. `ZADD NX` preserves rank on retry. Equal timestamps sort by buyer ID. Polling with `GET` reads Redis without querying seats.

A Lua script allows one batch per event per second across replicas. It spreads `WAITING_ROOM_ADMIT_PER_MINUTE` (default 1,200) across 60 batches. Popping the earliest buyers and granting expiring access happen atomically. The default `WAITING_ROOM_TOKEN_TTL_SECONDS` is 120. Rejoining during the grant returns the same expiry. A buyer whose grant lapses must rejoin.

An HMAC binds the event and expiry to the authenticated buyer. The `POST /orders` guard checks `X-Admission-Token` and verifies all requested seats belong to that event. Admission gives a chance to compete for seats. The existing transaction and unique index still decide who wins.

## Consequences

- Redis gates new checkouts when enabled. Losing queue data can lose places. A previously signed token stays valid until its expiry. The rate limits new buyers, so repeated requests within a grant still need rate limiting.
- The relay holds database locks while contacting Redis. Monitor oldest unpublished age, attempts and failed jobs. Published means Redis acknowledged the write. Redis durability and recovery of exhausted jobs still matter. Retain receipts for the full replay window.
- Run `loadtest/run-flash-sale.sh` against a local API with the waiting room enabled. It reseeds the configured dev database. The default is 5,000 buyers, with `BUYERS=500` for smoke tests. Set `BASE_URL` and `LABEL` to identify the target and run. The runner detects the payment endpoint from OpenAPI and waits for paid orders, receipts and empty queues.
