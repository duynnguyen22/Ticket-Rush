#!/usr/bin/env bash
# Reseeds the local dev DB. Start the API with WAITING_ROOM_ENABLED=true first.
# BASE_URL=http://localhost:3003 BUYERS=500 LABEL=w9-smoke loadtest/run-flash-sale.sh
set -euo pipefail
cd "$(dirname "$0")/.."

buyers=${BUYERS:-5000}
label=${LABEL:-flash-sale}
[[ "$buyers" =~ ^[1-9][0-9]*$ && "$label" =~ ^[a-zA-Z0-9_-]+$ ]] || exit 2
run="$label-$(date +%Y-%m-%dT%H-%M-%S)-$$"
result="loadtest/results/$run"
[[ ! -e "$result.json" && ! -e "$result-db.txt" ]] || exit 2

# Compose's default database need not match the API's (parallel worktrees).
database=$(node --env-file=.env -p 'new URL(process.env.DATABASE_URL).pathname.slice(1)')
index=$(node --env-file=.env -p 'new URL(process.env.REDIS_URL || "redis://localhost").pathname.slice(1) || 0')
sql() {
  docker compose -p ticket_rush exec -T postgres sh -c \
    'exec psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$@"' sh "$database" "$@"
}
waiting() {
  docker compose -p ticket_rush exec -T redis redis-cli -n "$index" ZCARD "waiting:$event"
}

echo "Reseeding $database (wipes local data)"
(cd api && pnpm prisma db seed && LOADTEST_BUYERS="$buyers" pnpm seed:loadtest)
event=$(sql -Atc 'SELECT id FROM events')
expected=$((buyers < 100 ? buyers : 100))
base=${BASE_URL:-http://localhost:3000}

status=0
k6 run --quiet -e BASE_URL="$base" -e BUYERS="$buyers" -e LABEL="$run" loadtest/flash-sale.js || status=$?

# Wait for async payment confirmation, publication and consumption, including Week 8.
counts() {
  sql -Atc "SELECT
    (SELECT count(*) FROM orders WHERE status='PAID'),
    (SELECT count(*) FROM order_items WHERE released_at IS NULL),
    (SELECT count(DISTINCT seat_id) FROM order_items WHERE released_at IS NULL),
    (SELECT count(*) FROM outbox_events WHERE published_at IS NULL),
    (SELECT count(DISTINCT o.id) FROM orders o
      JOIN outbox_events e ON e.aggregate_id=o.id AND e.type='OrderPaid'
      JOIN order_event_receipts r ON r.event_id=e.id WHERE o.status='PAID'),
    (SELECT count(*) FROM outbox_events WHERE type='OrderPaid')"
}
target="$expected|$expected|$expected|0|$expected|$expected"
for ((i=0; i<60; i++)); do
  actual=$(counts)
  queued=$(waiting)
  if [[ "$actual" == "$target" && "$queued" == 0 ]]; then break; fi
  sleep 1
done
{
  sql -A < loadtest/check-oversell.sql
  echo "paid|active|distinct_seats|unpublished|orders_with_receipt|order_paid_events"
  echo "$actual"
  echo "waiting=$queued"
  sql -A -c "SELECT
    EXTRACT(EPOCH FROM max(e.published_at)-min(e.created_at)) AS first_event_to_last_publish_s,
    EXTRACT(EPOCH FROM max(r.received_at)-min(e.created_at)) AS first_event_to_last_receipt_s,
    EXTRACT(EPOCH FROM max(r.received_at)-max(e.created_at)) AS last_event_to_last_receipt_s
    FROM outbox_events e JOIN order_event_receipts r ON r.event_id=e.id
    WHERE e.type='OrderPaid'"
  curl -fsS "$base/health"
  echo
} | tee "$result-db.txt"
[[ "$actual" == "$target" && "$queued" == 0 ]] || exit 1
exit "$status"
