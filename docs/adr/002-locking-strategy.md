# ADR-002: Locking strategy for the buy flow

- **Status:** Accepted
- **Date:** 2026-12-16
- **Phase:** 2 (Week 5)

> Draft written with Claude from the Week 5 measurements. Edit it into your own words.

## Context

Week 4 proved the naive buy flow (read seat → check `AVAILABLE` → insert order → mark `SOLD`) oversells: 1,000 buyers for 100 seats produced 1,000 `PAID` orders, 900 of them for seats already sold. Postgres's default isolation level, Read Committed, lets two transactions read the same `AVAILABLE` row and both update it; nothing in the schema says "one ticket per seat".

Week 5 had to get to **zero oversells in every run** and pick a strategy with data, not taste. The seat claim now sits behind a `SeatClaim` interface (`api/src/modules/orders/claims/`), chosen by `BUY_STRATEGY`, so each strategy can be measured with the same k6 test (`loadtest/run-strategies.sh`).

## Options

| Option | How | For | Against |
|---|---|---|---|
| **A. Pessimistic** (`pessimistic`) | `SELECT … FOR UPDATE OF seats` in the transaction, check, then `UPDATE`. | Rivals wait for the lock, then see the committed `SOLD` and fail cleanly. One query per loser. Natural fit for multi-step checks (holds, Week 6). | Waiting rivals hold a pool connection. Lock order matters (we `ORDER BY id`) or multi-seat orders can deadlock. Raw SQL. |
| **A'. Pessimistic, skip** (`skip_locked`) | Same, with `SKIP LOCKED`. | Losers fail fast instead of queueing. Right tool for job queues ("give me any unlocked row"). | A rival gets 409 even if the lock holder later rolls back. For "I want *this* seat" it buys nothing over A. |
| **B. Optimistic** (`optimistic`) | `UPDATE seats SET status='SOLD' WHERE id IN (…) AND status='AVAILABLE' RETURNING *`; fewer rows than asked = lost the race, roll back. | No lock held while reading; pure Prisma (`updateManyAndReturn`). Easy to extend to holds (`OR expires_at < now()`). | Losers cost an UPDATE attempt plus a lookup to explain the 409, so more DB work under contention. |
| **C. Constraint** (any strategy + unique index) | `CREATE UNIQUE INDEX … ON order_items(seat_id) WHERE released_at IS NULL`. | Enforced by the database no matter what the code does. Survives future refactors. | Only fails at `INSERT`, after the seat was already marked `SOLD`; the error (`P2002`) is generic. Partial index is invisible to Prisma, SQL only. |

## Data

Same test as Week 4: 1,000 logged-in buyers, 100 seats, 10 buyers per seat, one burst. 3 runs each, 2026-12-16, MacBook, `node dist/main`, Postgres 16 in Docker, 10-connection pool. Raw files: `loadtest/results/<strategy>-*` and `constraint-<strategy>-*`.

| Strategy | Oversold (3 runs) | Buy p95 | Buy req/s | Errors |
|---|---|---|---|---|
| Naive, Week 4 harness (read outside the tx) | 900 / 900 / 900 | 931–987 ms | 959–1,022 | 0 |
| Naive, Week 5 harness (read + write in one tx) | 13 / 11 / 12 | 486–677 ms | 1,391–1,832 | 0 |
| **A. pessimistic** | **0 / 0 / 0** | **403–429 ms** | **2,041–2,242** | 0 |
| A'. skip_locked | 0 / 0 / 0 | 399–444 ms | 2,079–2,146 | 0 |
| B. optimistic | 0 / 0 / 0 | 544–565 ms | 1,639–1,692 | 0 |
| C. naive + unique index | 0 / 0 / 0 | 500–679 ms | 1,389–1,754 | 0 |
| B+C. optimistic + unique index | 0 / 0 / 0 | 609–759 ms | 490–1,529 | 1 × 503 (`P2028`) |
| **A+C. pessimistic + unique index (shipped)** | 0 / 0 / 0 | 485–528 ms | 1,724–1,795 | 0 |

Observations:

- **Window size changes the count, not the bug.** Moving the naive read into the same transaction as the write cut oversells from 900 to about 12 with no locking at all, because the read and the write now run back-to-back on one connection instead of queueing for the pool in between. Still wrong, just rarer: exactly the kind of bug that passes a demo and fails on launch day.
- **FOR UPDATE was the fastest fix here**, not the slowest. Losers block briefly on the row lock, wake up, read `SOLD`, and send one 409. The optimistic loser does an `UPDATE` that matches nothing, a `count` to explain why, and a rollback.
- **The unique index alone also gives zero oversells**, and it is the only option that holds if someone later adds a code path that forgets to lock.
- **One `P2028` in 6,000 requests:** Prisma waits at most 2 s (`maxWait`) for a pool connection to start a transaction; in a slow burst one request timed out. Mapped to `503`. This is the first number that argues for the Week 9 waiting room.
- **The index costs about 80 ms at p95** on top of `FOR UPDATE` (485–528 vs 403–429 ms): every INSERT now maintains one more unique index and the naive/optimistic rows show the same shift. Cheap insurance against a future bug that sells a seat twice.
- `SKIP LOCKED` gave the same numbers as plain `FOR UPDATE` because every buyer wants one specific seat; skipping it has nowhere else to go.

## Decision

Default `BUY_STRATEGY=pessimistic` (`SELECT … FOR UPDATE OF seats … ORDER BY id`), **and keep the partial unique index** `uq_order_items_active_seat` as the last line of defense. The other strategies stay selectable for Week 6 and for re-measuring once holds exist.

## Consequences

- **Good:** zero oversells in every run of every fixed strategy; the best p95 and throughput of the four; a DB guarantee independent of the code.
- **Bad:** the claim is raw SQL (no Prisma types; a typed row shape is mapped by hand). Waiting rivals occupy pool connections, so under a bigger burst the pool, not the lock, becomes the limit (`P2028`).
- **Watch:** Week 6 holds change the claim to `AVAILABLE → HELD`; re-run `loadtest/run-strategies.sh` then, since the optimistic UPDATE may win once the check becomes a single predicate. Week 6 must set `released_at` when an order expires or is cancelled, or the seat can never be sold again.
- **Revisit if:** the pool wait dominates (then PgBouncer / waiting room, Phase 3 and 5) or multi-seat orders start deadlocking (then check the lock order).
