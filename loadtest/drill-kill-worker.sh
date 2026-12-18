#!/usr/bin/env bash
# Requires a migrated, seeded local DB, Redis, jq and a free PORT. Uses one available seat.
set -euo pipefail
cd "$(dirname "$0")/../api"
logs=$(mktemp -d)
api_pid=
worker_pid=
cleanup() {
  local result=$?
  for pid in "$worker_pid" "$api_pid"; do
    if [[ -n "$pid" ]]; then
      kill "$pid" 2>/dev/null || true
      wait "$pid" 2>/dev/null || true
    fi
  done
  if [[ $result != 0 ]]; then tail -n 25 "$logs"/*.log; fi
  rm -rf "$logs"
}
trap cleanup EXIT

pnpm build
export PORT=$(node --env-file=../.env -p 'process.env.PORT || 3000')
base="http://127.0.0.1:$PORT"
export WAITING_ROOM_ENABLED=false
RUN_WORKERS=false node dist/main >"$logs/api.log" 2>&1 &
api_pid=$!
for _ in {1..100}; do
  grep -q 'Nest application successfully started' "$logs/api.log" && break
  sleep 0.2
done
kill -0 "$api_pid"
curl -fsS "$base/health" >/dev/null

login=$(node --env-file=../.env -p 'JSON.stringify({
  email: "buyer@ticketrush.test", password: process.env.SEED_PASSWORD ?? "TicketRush#2026"
})')
token=$(curl -fsS "$base/auth/login" --json "$login" | jq -er .accessToken)
buyer() { curl -fsS -H "Authorization: Bearer $token" "$@"; }
event=$(buyer "$base/events" | jq -er 'map(select(.availableSeats > 0))[0].id')
seat=$(buyer "$base/events/$event/seats" | jq -er 'map(select(.status == "AVAILABLE"))[0].id')
order=$(buyer "$base/orders" --json "{\"seatIds\":[\"$seat\"]}" | jq -er .id)
payment=$(buyer -X POST "$base/orders/$order/payments" | jq -er .paymentId)
echo "Created order $order and payment $payment"

PAYMENT_JOB_DELAY_MS=15000 node dist/worker >"$logs/first.log" 2>&1 &
worker_pid=$!
for _ in {1..150}; do
  grep -q "Confirming payment $payment" "$logs/first.log" && break
  sleep 0.2
done
grep -q "Confirming payment $payment" "$logs/first.log"
kill -9 "$worker_pid"
wait "$worker_pid" 2>/dev/null || true
worker_pid=
buyer "$base/orders/$order" | jq -e '.status == "PENDING"' >/dev/null
echo "SIGKILL during payment-confirmation. Order still PENDING."

start=$SECONDS
PAYMENT_JOB_DELAY_MS=0 node dist/worker >"$logs/restart.log" 2>&1 &
worker_pid=$!
mail="tmp/outbox-mail/$order.html"
for _ in {1..100}; do
  [[ -s "$mail" ]] && break
  sleep 1
done
grep -q "Confirming payment $payment" "$logs/restart.log"
echo "Restarted worker reclaimed the stalled job after $((SECONDS-start))s."
buyer "$base/orders/$order" | jq -e '.status == "PAID"' >/dev/null
buyer "$base/orders/$order/ticket" | jq -er .qrDataUrl | grep -F -f - "$mail" >/dev/null
transitions=$(cat "$logs/first.log" "$logs/restart.log" | grep -c "Order $order transitioned to PAID")
emails=$(find tmp/outbox-mail -name "$order*.html" | wc -l | tr -d ' ')
[[ "$transitions" == 1 && "$emails" == 1 ]]
node --env-file=../.env --input-type=module - "$order" <<'JS'
import { Client } from 'pg';
import assert from 'node:assert/strict';
const db = new Client({connectionString: process.env.DATABASE_URL});
await db.connect();
const result = await db.query(`
  SELECT o.status, p.status AS payment, p.needs_review, s.status AS seat
  FROM orders o JOIN payments p ON p.order_id=o.id
  JOIN order_items i ON i.order_id=o.id JOIN seats s ON s.id=i.seat_id
  JOIN outbox_events e ON e.aggregate_id=o.id AND e.type='OrderPaid'
  JOIN order_event_receipts r ON r.event_id=e.id
  WHERE o.id=$1 AND p.provider_event_id IS NOT NULL AND e.published_at IS NOT NULL`, [process.argv[2]]);
await db.end();
assert.deepEqual(result.rows, [{status:'PAID', payment:'SUCCEEDED', needs_review:false, seat:'SOLD'}]);
JS
echo "PASS: PAID transitions=$transitions, SUCCEEDED payments=1, SOLD seats=1, published OrderPaid with receipt=1, matching QR emails=$emails"
