# ADR-001: ORM choice: Prisma

- **Status:** Accepted
- **Date:** 2026-12-15
- **Phase:** 1 (Weeks 1–3)

> Draft written with Claude from what we hit while building Weeks 1–3. Edit it into your own words.

## Context

TicketRush is a NestJS (TypeScript strict) API on PostgreSQL 16. The data layer needs to:

- Express the schema once and version every change as a migration (we never edit an applied one).
- Give typed queries, so a renamed column breaks the build, not production.
- Handle money as `BIGINT` in the smallest unit (VND) without float rounding.
- **Let us write the concurrency fixes in Phase 2:** conditional updates (`UPDATE ... WHERE status = 'AVAILABLE'`), `SELECT ... FOR UPDATE`, and isolation levels. This is the heart of the project, so the ORM must not hide SQL from us.
- Be quick to learn for one developer coming from frontend.

## Options

| Option | For | Against |
|---|---|---|
| **Prisma 7** | One `schema.prisma` file is the schema, migrations and types. Generated client types follow `select`. Clear migration workflow. Huge docs and community. | Not SQL: no `FOR UPDATE` in the query API (needs `$queryRaw`). Extra generate step. v7 changed setup (driver adapter, generated client in `src/`). |
| **TypeORM** | NestJS's traditional default, decorator entities, supports `FOR UPDATE` (`setLock('pessimistic_write')`). | Weaker type inference on relations and partial selects; `synchronize` is easy to misuse; slower-moving project. |
| **Drizzle** | SQL-shaped TypeScript, excellent types, `.for('update')` built in, no generate step for queries. | Younger migration tooling; more SQL to write; less learning material. |
| **Raw SQL (`pg`, maybe Kysely)** | Full control, nothing hidden, best for learning locks. | No schema-to-types link without extra tooling; hand-written migrations; most boilerplate. |

## Data

What we actually observed (not benchmarks; performance is measured from Phase 2 on with k6):

- **Setup cost (Prisma 7):** needed `prisma.config.ts` for the datasource URL, the `PrismaPg` driver adapter, a CommonJS client (`moduleFormat = "cjs"`) generated into `src/generated/prisma`, `importFileExtension = ""` so Jest can resolve it, and `NODE_OPTIONS=--experimental-vm-modules` for e2e (the WASM query compiler is loaded with dynamic `import()`). `migrate dev` no longer generates the client; `prisma generate` is a separate step. About half a day of friction, all one-time.
- **Type safety:** `select` results are typed exactly, which made it easy to keep Prisma models, domain types and response DTOs separate (AGENTS.md rule).
- **Atomic, race-safe writes are already possible:** `updateMany({ where: { id, revokedAt: null } })` returns a `count`, which we use for refresh-token rotation and `DRAFT -> PUBLISHED`. Only one concurrent request can win.
- **Constraints still do their job:** unique-index violations surface as `P2002`, which the global filter maps to 409 (duplicate seats, duplicate emails).
- **Gap:** row locks (`FOR UPDATE`) and per-transaction isolation for raw statements will need `$queryRaw` / `$transaction(..., { isolationLevel })` in Weeks 5–6.

## Decision

Use **Prisma 7** for schema, migrations and most queries. Drop to `$queryRaw` (parameterized, never string-built) where the concurrency work needs SQL that the query API can't express, starting with the `SELECT ... FOR UPDATE` fix in Week 5.

## Consequences

- **Good:** one source of truth for the schema; migrations reviewed as SQL files; typed results everywhere; fast to build the Phase 1 CRUD.
- **Bad:** the locking fixes will mix Prisma calls with raw SQL, so those queries lose some type safety and need careful tests; the generated client is one more build step (`prisma generate`) in CI.
- **Watch:** Prisma hides the SQL it sends. When checking slow queries (`EXPLAIN ANALYZE`), turn on query logging (`log: ['query']`) to see the real statements.
- **Revisit if:** Phase 2 ends up mostly `$queryRaw`. Then Drizzle or Kysely would fit better, and this ADR gets superseded by a new one.
