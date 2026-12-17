# ADR-003: Seat holds and idempotent checkout

- **Status:** Accepted
- **Date:** 2026-12-16
- **Phase:** 2 (Week 6)

> Draft written with Claude while building Week 6. Edit it into your own words.

## Context

After Week 5 a buyer who wins the seat race gets a `PAID` order instantly. Real checkout has a gap between picking seats and paying, and clients retry: a double-click on "Pay", a mobile app that resends after a timeout, a proxy that replays. Two things must hold through that gap:

1. A seat a buyer is about to pay for cannot be taken by someone else, but an abandoned checkout must not block it forever.
2. The same request sent twice must not create two orders (or charge twice, from Week 8).

Decisions here shape Week 8 (payments, webhooks) and Week 9 (waiting room), so they are written down.

## Options

### Holds

| Option | For | Against |
|---|---|---|
| **Seat row carries the hold** (`seats.status = HELD`, `seats.hold_expires_at`; `orders.expires_at`; a job turns lapsed holds back into `AVAILABLE`) | Fits "each seat is a row with a status"; the seat grid shows `HELD` for free; the Week 5 claim strategies only change `SOLD` to `HELD`. | Needs a job; between lapse and the job's next tick the seat is blocked (bounded by the 10 s interval). |
| Redis key per seat with TTL | Expiry is automatic. | Phase 3 tool; two sources of truth for seat state; a crash loses holds or leaves orphans. |
| Claim strategies treat an *expired* `HELD` seat as claimable (no job) | No job at all. | Every claim gets a second predicate and must also release the old order's items in the same transaction; pay/cancel/expiry logic spreads across the claims. The job is simpler. |

### Idempotency

| Option | For | Against |
|---|---|---|
| **Reserve-then-complete row** in `idempotency_keys` (`UNIQUE (user_id, key)`, inserted *before* the handler runs; `status_code` NULL = in flight; response stored on success; row deleted on failure; 24 h TTL) | Parallel retries can't all create an order: the unique index lets one in, the rest get 409 while it runs and the stored response after. Scoped per user, so keys can't collide across accounts. Different payload under the same key is a client bug: 422. | One extra INSERT and UPDATE per keyed request. Replayed responses are the stored JSON, not recomputed. |
| Check-after (look the key up, run, then store) | Simpler. | Two parallel retries both miss the lookup and both run: exactly the bug we're preventing. |
| Natural idempotency only (unique index on active ticket per seat) | Already there (Week 5). | A retry gets a 409 instead of its order; the client can't tell "I already own this" from "someone else got it". |

## Data

- `api/test/checkout.e2e-spec.ts`: 5 parallel identical `POST /orders` with one key → exactly 1 order; a sequential retry returns the stored 201 with `Idempotent-Replayed: true`; same key + different seats → 422; a failed request frees its key.
- Hold flow under the Week 4 burst (1,000 buyers → 100 seats, 3 runs, `hold-*` in `loadtest/results/`): 0 oversells in every run; pessimistic p95 491–537 ms in two runs and 1,791 ms in one noisy run, optimistic 578–981 ms. Marking `HELD` instead of `SOLD` costs nothing measurable; the extra columns are written in the same UPDATE.
- The order state machine (`order-state.ts`) is unit-tested for every valid and invalid transition; every write that moves an order is conditional on `status = 'PENDING'` (and `expires_at > now()` for pay), so the buyer and the expiry job cannot both win.

## Decision

- Holds live on the seat row: `HELD` + `hold_expires_at`, with `orders.expires_at` for the job. `HOLD_TTL_SECONDS` (default 600). `HoldExpiryService` runs every 10 s in-process and moves lapsed `PENDING` orders to `EXPIRED`, releases their items (`released_at`) and frees their seats.
- `PENDING → PAID | EXPIRED | CANCELLED` only, enforced in code (`assertTransition`) and in SQL (conditional updates).
- `Idempotency-Key` on `POST /orders` via `IdempotencyInterceptor`: reserve row → run → store response; replay on retry; 409 in flight; 422 on mismatch; 24 h TTL.

## Consequences

- **Good:** a double-click or a retried timeout can never create two orders; abandoned checkouts free their seats within 10 min + 10 s; the seat grid shows holds; Week 8 can reuse the interceptor on the payment endpoint and the reserve-then-complete pattern on the webhook.
- **Bad:** a hold that lapses while the API is down stays `HELD` until the next tick after restart (never oversold: paying checks `expires_at`). One API instance only runs the job safely; with 3 instances (Phase 5) it must become a BullMQ repeatable job or take a lock.
- **Watch:** `idempotency_keys` grows by one row per keyed request; the `expires_at` index exists but no cleanup runs yet. Add a sweep to the Phase 3 job runner.
- **Revisit if:** holds need to survive restarts precisely (then persist the job's last run, or move expiry into the claim), or the waiting room (Week 9) changes who is allowed to hold at all.
