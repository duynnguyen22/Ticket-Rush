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

Architecture Decision Records live in [`docs/adr/`](docs/adr/). _None yet._

## Benchmarks

_Coming in Phase 2: naive vs. fixed oversell test, then cache before/after and a final capacity statement._

## How to run

Requires Node 24, pnpm and Docker.

```bash
cp .env.example .env                        # optional: defaults work without it
docker compose up -d                        # Postgres 16 on localhost:5433
cd api && pnpm install                      # approve Prisma/bcrypt build scripts if pnpm asks
pnpm prisma migrate dev                     # create the tables
pnpm prisma generate                        # generate the Prisma client into src/generated
pnpm prisma db seed                         # 3 users, 1 venue, 1 event, 500 seats (wipes data)
pnpm start:dev                              # http://localhost:3000/health
```

DB GUI: host `localhost`, port `5433`, user/password/db `ticketrush`.
