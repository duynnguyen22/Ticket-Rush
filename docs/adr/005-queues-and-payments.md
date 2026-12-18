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
- [Recovery tests](../../api/test/payment-recovery.e2e-spec.ts) delayed a signed callback past expiry, raced cancellation and expiry against two confirmations and found one sale and one event. Competing reconcilers recovered a missing job and an exhausted job. Neither payment needed review.
- An email for a missing order failed four times and entered `payments-dlq`.
- The [integrated worker drill](../../loadtest/results/drill-kill-worker-2026-12-18T14-48-52.txt) took 62 seconds from restarting the worker to observing the email, including stalled-job detection. The [review rerun](../../loadtest/results/drill-kill-worker-review-2026-12-18T15-28-23.txt) recovered in 61 seconds. It produced one logged transition to PAID, one SUCCEEDED payment, one SOLD seat, one published OrderPaid event with a receipt and one HTML file containing the QR returned by the ticket endpoint.

## Decision

1. `POST /orders/:id/payments` locks the buyer's order through the Orders settlement port. It checks the deadline and takes the amount and currency from the order. Repeated starts reuse the payment. A partial unique index permits one pending payment per order.
2. The mock records its first capture time on the BullMQ job before sending `{ paymentId, eventId, capturedAt }` to the local API. Retries preserve this time and event ID. The webhook authenticates the original bytes using HMAC-SHA256 and constant-time comparison. Legacy callbacks without a timestamp use the time of the first verified callback.
3. **The original hold deadline applies to provider capture.** Payment initiation, webhook recording and release lock the same order. While awaiting the provider, cancellation returns 409 and expiry waits up to ten extra minutes. This covers 511 seconds of backoff plus ten five-second HTTP timeouts. Grace never extends the purchase deadline. Release rechecks payment status and the expiry deadline after locking. Once recorded, a successful capture blocks release until settlement even if workers are offline longer than the grace period.
4. The first signed success stores `SUCCEEDED`, `paid_at` and the provider-scoped event ID before enqueue. The worker claims the capture by setting `confirmed_at` exactly once. For a capture strictly before expiry, Orders marks the pending order PAID and sells all held seats. The worker writes `OrderPaid` in the same transaction. A seat count mismatch or outbox failure rolls back settlement, preserving the capture for retry. The worker invalidates cache after commit. Late captures yield no ticket and appear at admin-only `GET /payments/review` for manual refund. A callback first reported after grace and release can never reclaim another buyer's seat and requires the same review.
5. The [outbox relay](006-outbox-and-waiting-room.md) publishes `OrderPaid` to `order-events`. Its consumer enqueues `email` with the order ID before recording a receipt. The email worker loads the paid order and signs `ticket:v1:<orderId>` with HMAC-SHA256 under an independent `TICKET_SIGNING_SECRET`. The QR encodes the code, a dot and the base64url signature. The buyer can fetch the same ticket from `GET /orders/:id/ticket`. The file channel atomically renames a complete email to `api/tmp/outbox-mail/<orderId>.html`. Redelivery leaves one file.
6. Mock delivery and confirmation each get ten attempts with exponential delays from 1 through 256 seconds. Email gets four attempts. We retain failures on the source queue and copy terminal failures to `payments-dlq` with the job name, ID and reason. Inspect the cause, correct it and retry the original failed job. A crash while copying to the DLQ can leave only the original failed job, so inspect both.
7. Every 30 seconds a reconciler claims up to 100 unconfirmed successes untouched for a minute, oldest first. Postgres row locks with `SKIP LOCKED` and a timestamp update separate concurrent scans. Missing jobs are recreated. Failed jobs retry with reset attempt counts. Stable job IDs leave active jobs alone. A crashed scan becomes eligible again after a minute.

## Consequences

BullMQ delivers at least once. SIGKILL stops lock renewal. Once the lock expires, the stalled-job check returns the abandoned job to the waiting list. Another worker processes it. Correctness comes from conditional database writes and repeatable side effects, even after BullMQ evicts old completed job IDs.

The API runs workers by default. For separate processes use `pnpm build`, then `RUN_WORKERS=false pnpm start:prod` and `pnpm start:worker` in separate terminals under `api/`. The mock worker needs the same host, port, Redis database and signing secrets as the API. For the drill stop both first and run the script from the repo root with a seeded database, Redis, curl and jq. It chooses one available seat and stops the processes it starts.

Recovery covers lost confirmation jobs after the webhook commits and published events without receipts. The drill keeps Redis and Postgres alive. Production still needs durable Redis storage, provider reconciliation for captures never reported to the API and delivery monitoring after email scheduling. A real email channel must also deduplicate by order ID. Refund execution and ticket scanning are outside this mock.
