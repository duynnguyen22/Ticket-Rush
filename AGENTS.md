# AGENTS.md

## Project Overview
TicketRush is a flash-sale ticket booking platform: organizers publish events with seats, buyers hold a seat for 10 minutes, pay, and get an e-ticket with a QR code. Thousands of buyers can hit the same 100 seats in the same second.

**Core invariant:** no seat is ever sold twice, no payment is lost, the system stays up.

It is also a learning portfolio project. Its method is **build → break → fix → measure → write it down**: every phase breaks something on purpose, fixes it, and measures the fix.

## Tech Stack & Architecture
- **Backend:** NestJS (TypeScript, strict mode), a modular monolith in `api/`
- **Database:** PostgreSQL 16 + Prisma (schema, migrations, seed)
- **Cache / locks / rate limit:** Redis (from Phase 3)
- **Background jobs:** BullMQ workers for payment confirmation and e-ticket email (from Phase 3)
- **Auth:** JWT access token (15 min) + rotating refresh tokens stored hashed; bcrypt for passwords
- **Validation:** `class-validator` DTOs with a global `ValidationPipe`; env validated with zod at startup
- **API docs:** Swagger/OpenAPI at `/docs`
- **Frontend:** thin Next.js (App Router, TypeScript) in `web/`: event list, seat grid, checkout
- **Testing:** Jest unit tests; e2e tests against real Postgres (Testcontainers or a Compose test DB); k6 for load tests
- **Infra:** Docker Compose locally; GitHub Actions → GHCR; Nginx + Let's Encrypt; Terraform on AWS (Phase 4)
- **Observability:** pino JSON logs, Prometheus + Grafana, OpenTelemetry (Phase 5)
- **Tooling:** pnpm, ESLint, Prettier

## Directory Structure
```
api/
  prisma/              schema.prisma, migrations/, seed.ts
  src/
    main.ts, app.module.ts
    config/            env schema (zod) + typed config service
    common/            guards, interceptors, filters, decorators, pipes
    prisma/            PrismaService + PrismaModule
    modules/<feature>/ auth, users, events, seats, orders, payments
                       *.controller.ts · *.service.ts · *.repository.ts · dto/ · *.spec.ts
  test/                e2e tests
web/src/
  app/                 App Router pages, layouts, loading.tsx / error.tsx
  components/          UI components
  lib/                 API client, helpers
  types/               shared API types
infra/                 Terraform, Nginx config
loadtest/              k6 scripts; results/ holds saved runs
docs/adr/              Architecture Decision Records (NNN-title.md)
docs/log.md            daily 3-line log
docker-compose.yml
```

## Commands
```bash
docker compose up -d                # Postgres (later Redis)
cd api && pnpm start:dev            # run the API
cd api && pnpm lint                 # ESLint
cd api && pnpm format               # Prettier
cd api && pnpm exec tsc --noEmit    # type-check
cd api && pnpm test                 # unit tests
cd api && pnpm test:e2e             # e2e tests (real Postgres)
cd api && pnpm prisma migrate dev   # create/apply migrations
cd api && pnpm prisma db seed       # seed: 1 venue, 1 event, 500 seats, 3 users
cd web && pnpm dev                  # run the frontend
k6 run loadtest/<script>.js         # load test
```

## Domain
- Tables: `users`, `venues`, `events`, `seats`, `orders`, `order_items`, `payments`.
- Each seat is a **row with a status**, never an `available_count` column.
- Seat status: `AVAILABLE → HELD (expires_at, 10 min) → SOLD`.
- Order state machine: `PENDING → PAID | EXPIRED | CANCELLED`; reject invalid transitions.
- Roles: `ADMIN`, `ORGANIZER`, `BUYER`. Return 401 when unauthenticated, 403 when the role is wrong.

## Coding Conventions & Rules

### TypeScript
- **No `any`.** Define explicit types; use `unknown` and narrow it when the type is truly unknown.
- Keep Prisma models, request/response DTOs and domain types separate; map between them at the edges.

### NestJS
- One module per feature; modules talk through exported services, never by reaching into another module's repository.
- Controllers handle HTTP only; business rules live in services; Prisma calls live in repositories.
- Errors use one consistent format via a global exception filter. Throw Nest HTTP exceptions or domain errors that the filter maps; never return error objects.

### Data & Concurrency
- Every schema change is a Prisma migration. **Never edit an applied migration**; add a new one.
- Multi-step writes run in a transaction. Keep DB constraints (unique indexes, checks) as the last line of defense even when the code is correct.
- Every consumer (webhooks, queue jobs) must be idempotent; `POST /orders` honors an `Idempotency-Key` header.
- Index columns used in filters and joins; check slow queries with `EXPLAIN ANALYZE`.

### Frontend (web/)
- Keep it thin: default to Server Components, add `'use client'` only for interactivity (seat selection, checkout).
- No state-management or UI libraries unless the owner asks for one.

### Testing
- Unit-test services with injected fakes; e2e-test endpoints against real Postgres, not mocks.
- Concurrency fixes need a test or k6 run that proves them (for example, 5 parallel identical requests create exactly 1 order).

### SOLID
Apply with judgment: don't add an abstraction until a second implementation or a test needs it.
- **S: Single Responsibility.** One reason to change per class. Auth, logging and errors go in guards, interceptors and filters, not services.
- **O: Open/Closed.** Swappable behaviour sits behind an interface (locking strategies, payment providers, notification channels). Prefer strategy maps over growing `switch` chains.
- **L: Liskov Substitution.** Every implementation honours its interface's contract, including error semantics: a mock and a real payment provider both throw on a bad signature.
- **I: Interface Segregation.** Small role-based interfaces (`SeatReader`, `SeatLocker`); DTOs carry only the fields an endpoint needs.
- **D: Dependency Inversion.** Inject dependencies by token (`@Inject(PAYMENT_PROVIDER)`), never `new` them. Services reach Prisma, Redis and BullMQ through injected ports.

### Code Size & Style
- **Files: under 200 lines.** Split by responsibility as a file nears the limit. Generated files (Prisma client, migrations, lockfiles) are exempt.
- **Functions do one thing.** If describing one needs "and", split it. Aim for about 20 lines; extract named helpers instead of explaining blocks with comments.
- Descriptive names; early returns; nesting at most 2 levels; at most 3 parameters (use an options object beyond that).
- No dead code, commented-out code or unused imports. Code must pass ESLint and Prettier.

## Agent Workflow & Boundaries
1. **Plan first.** For multi-file changes, outline the plan before editing.
2. **Follow the current phase.** Don't add tools before the roadmap reaches them: no Redis, queues or microservices in Phase 1; no Kubernetes before Phase 6.
3. **Keep the Week 3 race condition.** The naive buy flow (read seat → check AVAILABLE → insert order → mark SOLD) is intentionally racy until Phase 2 reproduces and fixes it.
4. **Measure, don't guess.** Performance or concurrency changes need before/after k6 numbers (oversells, req/s, p95, error rate) in `loadtest/results/`, summarized in the README.
5. **Write the decision down.** Significant choices get an ADR in `docs/adr/`: Context, Options, Data, Decision, Consequences.
6. **Verify changes.** Run `pnpm lint`, `pnpm exec tsc --noEmit` and the relevant tests before finishing.
7. **Do not modify** without explicit permission: `.env*` files, applied migrations, `pnpm-lock.yaml` by hand, saved results in `loadtest/results/`, Terraform state.
8. **Dependencies.** Don't install new packages unless requested or the current phase calls for them.
9. **Never commit secrets.** Config comes from env vars; keep `.env.example` up to date.
10. **Always end with a short summary.** Every reply that changed something closes with a 3–5 line recap: what was done (files touched, commands run), what was verified (lint, type-check, tests, k6) and anything left open or needing the owner's decision. Keep it concise; no narration of intermediate steps.

## Roadmap
| Phase | Focus | Weeks |
|---|---|---|
| 1 | Solid monolith: data model, auth/roles, naive buy flow, tests | 1–3 |
| 2 | Correctness under concurrency: prove oversell, fix 3 ways, holds, idempotency | 4–6 |
| 3 | Performance & async: Redis cache/rate limit, BullMQ, payments, waiting room, outbox | 7–9 |
| 4 | Production infra: Docker + CI, VPS + HTTPS + backups, Terraform on AWS | 10–12 |
| 5 | Observability & scale: logs/metrics, tracing, 3 instances, PgBouncer, capacity | 13–15 |
| 6 | Distributed systems (optional): service extraction, broker, saga, k8s, chaos | 16–20 |
