# ADR-005 — Queues and payments

- Accepted on 2026-12-18 for Phase 3, Week 8.

## Context

The Week 6 pay endpoint let a buyer mark an order paid. With a provider in the loop, payment can arrive twice, after cancellation, or after the seat has been sold to somebody else. A slow email sender should never keep the provider waiting. The worker can disappear between any two writes.

## Options

| Approach | Trade-off |
|---|---|
| Confirm and send inline | The provider waits for QR generation and email. A timeout can replay the entire request. |
| In-process timers | A restart loses every pending callback. |
| BullMQ on Redis | A worker can reclaim a stalled delivery. Duplicate executions and the Postgres to Redis handoff need explicit handling. |
| Transactional outbox | Commits the sale and notification intent together. A relay adds polling and requires a duplicate-safe consumer. |

## Data

- In `api/test/payments.e2e-spec.ts`, five parallel starts and five parallel copies of one signed callback produced one payment and one paid order. Another delivery left the order including its update timestamp unchanged. An invalid signature returned 401.
- A capture after expiry left the first order expired and the next buyer's seat held. The payment succeeded with `needs_review = true`.
- An email for a missing order failed four times and entered `payments-dlq`.
- The [integrated worker drill](../../loadtest/results/drill-kill-worker-2026-12-18T14-48-52.txt) took 62 seconds from restarting the worker to observing the email, including stalled-job detection. It produced one logged transition to PAID, one SUCCEEDED payment, one SOLD seat, one published OrderPaid event with a receipt and one HTML file containing the QR returned by the ticket endpoint.

## Decision

1. `POST /orders/:id/payments` locks the buyer's order and checks its deadline. Concurrent starts reuse the pending payment. Its amount and currency come from the order. The payment ID is the provider idempotency key.
2. The local mock schedules a delayed `mock-webhook` job. It posts `{ paymentId, eventId }` to the local API on `PORT`. This mock emits successful captures only. Each retry uses the same event ID. The provider port requires invalid signatures to throw.
3. `POST /payments/webhook` verifies the hex HMAC-SHA256 in `X-Signature` against the original body bytes using a constant-time comparison. The first capture sets the unique `payments.provider_event_id`. The API waits for `payment-confirmation` to be enqueued before returning 200. A repeated event for a pending payment can repair a failed enqueue using the same job ID. Settled payments need no work.
4. The worker claims the signed pending payment, conditionally changes the unexpired pending order to PAID, sells all its held seats and writes `OrderPaid` in one Postgres transaction. A seat count mismatch or failed outbox insert rolls everything back. After commit the worker evicts the event summary, including on replay. The deadline applies **at confirmation time**. If expiry or cancellation wins, retain the successful capture, flag it for manual refund review, log a warning and issue no ticket. No worker can revive a released hold.
5. The [outbox relay](006-outbox-and-waiting-room.md) publishes `OrderPaid` to `order-events`. Its consumer enqueues `email` with the order ID before recording a receipt. The email worker loads the paid order and signs `ticket:v1:<orderId>` with HMAC-SHA256 under an independent `TICKET_SIGNING_SECRET`. The QR encodes the code, a dot and the base64url signature. The buyer can fetch the same ticket from `GET /orders/:id/ticket`. The file channel atomically renames a complete email to `api/tmp/outbox-mail/<orderId>.html`. Redelivery leaves one file.
6. The mock, confirmation and email queues use four attempts with exponential delays of 1, 2 and 4 seconds. We retain failures on the source queue and copy terminal failures to `payments-dlq` with the job name, ID and reason. Inspect the cause, correct it and retry the original failed job. A crash while copying to the DLQ can leave only the original failed job, so inspect both.

## Consequences

BullMQ delivers at least once. SIGKILL stops lock renewal. Once the lock expires, the stalled-job check returns the abandoned job to the waiting list. Another worker processes it. Correctness comes from conditional database writes and repeatable side effects, even after BullMQ evicts old completed job IDs.

The API runs workers by default. For separate processes use `pnpm build`, then `RUN_WORKERS=false pnpm start:prod` and `pnpm start:worker` in separate terminals under `api/`. The mock worker needs the same host, port, Redis database and signing secrets as the API. For the drill stop both first and run the script from the repo root with a seeded database, Redis, curl and jq. It chooses one available seat and stops the processes it starts.

A failed enqueue before HTTP acknowledgment relies on the caller retrying. A Redis data loss **after** acknowledgment can still strand a recorded event. The drill keeps Redis and Postgres alive. The paid-order outbox protects the handoff to email. Production still needs durable Redis storage and reconciliation of recorded callbacks and published jobs. A real email channel must also deduplicate by order ID. Refund execution and ticket scanning are outside this mock.
