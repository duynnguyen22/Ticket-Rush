# AGENTS.md

Guidance for AI coding agents working in this repository.

## Project

TicketRush is a flash-sale ticket booking platform and a portfolio project for learning backend and infrastructure. The core invariant: **no seat is ever sold twice, no payment is lost, the system stays up.**

The method is **build → break → fix → measure → write it down**. Every phase starts by breaking something on purpose (overselling seats, killing a worker, dropping the database), then fixing it and measuring the fix.

## Stack

NestJS · PostgreSQL 16 · Prisma · Redis · BullMQ · Docker Compose · GitHub Actions · Nginx · Terraform + AWS · k6 · Prometheus/Grafana · OpenTelemetry · thin Next.js frontend. Package manager: **pnpm**.

## Layout

```
api/          NestJS backend (most of the work)
web/          Next.js frontend, kept thin
infra/        Terraform, Nginx config (Phase 4)
loadtest/     k6 scripts; results in loadtest/results/
docs/adr/     Architecture Decision Records (NNN-title.md)
docs/log.md   Daily 3-line log
docker-compose.yml
```

## Domain

Tables: `users`, `venues`, `events`, `seats`, `orders`, `order_items`, `payments`.

- Each seat is a **row with a status**, never an `available_count` column.
- Seat status: `AVAILABLE → HELD (expires_at, 10 min) → SOLD`.
- Order state machine: `PENDING → PAID | EXPIRED | CANCELLED`; reject invalid transitions.
- Roles: `ADMIN`, `ORGANIZER`, `BUYER`.

## Rules for agents

1. **Follow the current phase.** Don't add tools before the roadmap reaches them: no Redis, queues or microservices in Phase 1; no Kubernetes before Phase 6.
2. **Keep the Week 3 race condition.** The naive buy flow (read seat → check AVAILABLE → insert order → mark SOLD) is intentionally racy. Don't "fix" it before Phase 2, where it is reproduced with k6 and fixed with measurements.
3. **Measure, don't guess.** Performance or concurrency changes need before/after numbers (k6: oversells, req/s, p95, error rate) saved to `loadtest/results/` and summarized in the README.
4. **Write the decision down.** Significant choices (ORM, locking strategy, outbox, infra) get an ADR in `docs/adr/` with Context, Options, Data, Decision, Consequences.
5. **Correctness first.** Keep DB constraints as the last line of defense even when code is correct. Every consumer (webhooks, queue jobs) must be idempotent; `POST /orders` honors an `Idempotency-Key` header.
6. **Test against real Postgres.** Unit tests for services; e2e tests use a real database (Testcontainers or a Compose test DB), not mocks.
7. **API conventions.** Global `ValidationPipe`, one consistent error format via an exception filter, Swagger at `/docs`, env validated at startup with a committed `.env.example`.
8. **Never commit secrets** or `.env` files.

## Commands

```bash
docker compose up -d                 # start Postgres (and later Redis)
cd api && pnpm start:dev             # run the API
cd api && pnpm test                  # unit tests
cd api && pnpm test:e2e              # e2e tests
cd api && pnpm prisma migrate dev    # apply migrations
k6 run loadtest/<script>.js          # load test
```

## Roadmap

| Phase | Focus | Weeks |
|---|---|---|
| 1 | Solid monolith: data model, auth/roles, naive buy flow, tests | 1–3 |
| 2 | Correctness under concurrency: prove oversell, fix 3 ways, holds, idempotency | 4–6 |
| 3 | Performance & async: Redis cache/rate limit, BullMQ, payments, waiting room, outbox | 7–9 |
| 4 | Production infra: Docker + CI, VPS + HTTPS + backups, Terraform on AWS | 10–12 |
| 5 | Observability & scale: logs/metrics, tracing, 3 instances, PgBouncer, capacity | 13–15 |
| 6 | Distributed systems (optional): service extraction, broker, saga, k8s, chaos | 16–20 |
