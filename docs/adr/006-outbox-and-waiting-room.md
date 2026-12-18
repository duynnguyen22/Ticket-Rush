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

On 2026-12-18, four serial runs used 5,000 k6 VUs, one buyer per VU, 100 seats and login starts staggered at 200/s. The only limit raised for the generator was `THROTTLE_IP_LIMIT=200000` since all clients share localhost. All runs kept per-buyer limits and default admission settings. Each recorded 100 paid orders, zero oversells, zero 429s and 100 receipts. Expected seat conflicts count as successful responses.

| Run | Admitted | 409s | HTTP req/s | Checkout p95 (ms) | HTTP failures | Last admission observed (s) |
|---|---:|---:|---:|---:|---:|---:|
| [Baseline](../../loadtest/results/phase3-flash-2026-12-18T14-50-11-54661.json) | 4,937 | 4,837 | 1,167.0 | 24.14 | 63 (0.0181%) | [298.59](../../loadtest/results/phase3-flash-2026-12-18T14-50-11-54661-db.txt) |
| [Batching](../../loadtest/results/phase3-flash-batched-2026-12-18T14-56-09-56589.json) | 4,936 | 4,835 | 1,153.6 | 100.91 | 65 (0.0194%) | [290.60](../../loadtest/results/phase3-flash-batched-2026-12-18T14-56-09-56589-db.txt) |
| [Retry, TCP resets](../../loadtest/results/phase3-flash-retry-2026-12-18T15-03-02-59536.json) | 4,535 | 4,435 | 1,084.8 | 40.80 | 465 (0.1649%) | [259.89](../../loadtest/results/phase3-flash-retry-2026-12-18T15-03-02-59536-db.txt) |
| [Retry, repeat](../../loadtest/results/phase3-flash-final-2026-12-18T15-07-34-60061.json) | 5,000 | 4,900 | 1,195.5 | 28.70 | 0 (0.0000%) | [291.95](../../loadtest/results/phase3-flash-final-2026-12-18T15-07-34-60061-db.txt) |

- The 500 ms Redis command limit produced 63 timeout responses. Batching with a two-second limit still produced 64 timeouts plus one Prisma pool timeout. We dropped batching and added a single retry for a timed-out queue lookup.
- The first retry run hit TCP resets during login. The repeat used the same workload and code. All 349,063 HTTP requests succeeded or returned expected conflicts. One admission tick and one outbox tick logged timeouts. Subsequent ticks continued and no work remained. These runs show variability on the local machine.
- In the repeat, k6 observed the final grant at 291.95 s from test start, including polling delay. Redis confirmed zero waiting buyers. Checkout averaged 17.12 attempts/s. HTTP p95 across all routes was 11.65 ms.
- Postgres recorded 5.223 s from the first event to the last publication, 5.224 s to the last consumer receipt and 0.353 s from the last event to the last receipt. All seats sold early while buyers continued through the queue. All 100 paid orders had a local QR email.

[Outbox tests](../../api/test/outbox.e2e-spec.ts) rolled back an event with its transaction, ran two relays against one row, redelivered the job and forced a failed publish followed by a successful retry. [Waiting-room tests](../../api/test/waiting-room.e2e-spec.ts) raced two admission ticks for one slot and checked the buyer and event restrictions.

## Decision

### Publish from an outbox

Call `await this.outbox.orderPaid(tx, orderId)` once inside the transaction that wins the conditional `PENDING → PAID` update. A rollback discards the event along with the order and seat changes. The confirmation worker writes the event only after verifying the seat count. Late captures flagged for refund review produce no event.

Every 500 ms a relay locks up to 50 unpublished rows with `FOR UPDATE SKIP LOCKED`. Other relays skip those rows. Each event goes to `order-events` with the event UUID as the BullMQ job ID. The relay increments attempts and marks only acknowledged writes published. A failed write stays eligible.

Delivery is **at least once**. A crash after Redis accepts a job but before Postgres commits `published_at` leaves the event available for another relay. A stable job ID helps while BullMQ retains the original job. Consumers must also handle retries after job removal and crashes during processing. The consumer skips recorded event IDs. It enqueues the ticket email with the order UUID as job ID, then inserts a receipt keyed by event UUID. If enqueue fails there is no receipt and BullMQ retries the event up to ten times including the first attempt, with exponential delays totaling 511 seconds. Terminal failures are copied to `order-events-dlq`. Once a minute the relay reopens up to 100 OrderPaid rows published over ten minutes ago without receipts. It retries retained failed jobs with reset counters or recreates missing jobs. A DLQ copy is unnecessary for recovery. Concurrent deliveries or a crash before recording the receipt can repeat the enqueue. The stable job ID and atomic file replacement keep one local email per order. A receipt indicates successful scheduling. Monitor the email queue for actual delivery.

### Admit buyers in arrival order

With `WAITING_ROOM_ENABLED=true`, a buyer joins through `POST /events/:id/queue`. Redis scores a sorted set by server join time in microseconds. `ZADD NX` preserves rank on retry. Equal timestamps sort by buyer ID. Polling with `GET` reads Redis without querying seats.

A Lua script allows one batch per event per second across replicas. It spreads `WAITING_ROOM_ADMIT_PER_MINUTE` (default 1,200) across 60 batches. Popping the earliest buyers and granting expiring access happen atomically. The default `WAITING_ROOM_TOKEN_TTL_SECONDS` is 120. Rejoining during an unused grant returns the same expiry. A buyer whose grant lapses must rejoin.

When the room is enabled, the shared Redis client's command timeout is two seconds, one polling interval. Retry only a timed-out join or poll once. `ZADD NX` preserves rank and a grant survives a lost reply. An admitted checkout may wait up to five seconds for a database connection, with the normal transaction deadline unchanged. Compute the hold deadline after acquiring the connection. Outside sale mode the default pool wait and 500 ms Redis timeout remain.

An HMAC binds the event and expiry to the authenticated buyer. Each grant allows **one checkout attempt**. After idempotency replay and DTO validation, `POST /orders` checks the signature and event membership of every seat. Redis compares the signed expiry to the current buyer grant and deletes only an exact match in one Lua call before acquiring seats. Two simultaneous orders cannot spend the same grant. An old token cannot delete a newer grant. A completed idempotency key replays the original response even without a valid grant. Admission gives a chance to compete for seats. The existing transaction and unique index still decide who wins.

## Consequences

- Redis gates new checkouts when enabled. Losing queue data can lose places. Losing a grant, a seat conflict or a crash after consumption requires rejoining. This trades a possible extra wait for atomic single use across API instances.
- The relay holds database locks while contacting Redis. Monitor oldest unpublished age, attempts and failed jobs. Published means Redis acknowledged the write. Redis durability and recovery of exhausted jobs still matter. Retain receipts for the full replay window.
- Run `loadtest/run-flash-sale.sh` against a local API with the waiting room enabled. It reseeds the configured dev database. The default is 5,000 buyers, with `BUYERS=500` for smoke tests. Start the API in `api/` with `WAITING_ROOM_ENABLED=true THROTTLE_IP_LIMIT=200000 pnpm start:prod` after building. Set `BASE_URL` and `LABEL` to identify the target and run. The runner uses `POST /orders/:id/payments` and checks paid orders, distinct seats, outbox receipts and the waiting set.
