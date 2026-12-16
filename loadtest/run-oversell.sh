#!/usr/bin/env bash
# Reproduce the oversell on demand: reseed, fire 1,000 buyers at 100 seats, count the damage.
# Usage (API running on BASE_URL, default http://localhost:3000):
#   loadtest/run-oversell.sh [label]        e.g. loadtest/run-oversell.sh naive
# Writes loadtest/results/<label>-<timestamp>.json (k6) and -db.txt (DB check).
set -euo pipefail
cd "$(dirname "$0")/.."

RUN="${1:-naive}-$(date +%Y-%m-%dT%H-%M-%S)"

echo "== Reseeding (wipes all data) =="
(cd api && pnpm prisma db seed && pnpm seed:loadtest)

echo "== k6: $RUN =="
k6 run --quiet -e LABEL="$RUN" loadtest/oversell.js

echo "== DB check =="
docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
  < loadtest/check-oversell.sql | tee "loadtest/results/${RUN}-db.txt"
