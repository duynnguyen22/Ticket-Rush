#!/usr/bin/env bash
# One build, one seeded event, constant arrival rates. Does not reseed.
# BASE_URL=http://localhost:3001 LABEL=smoke DURATION=5s loadtest/run-read.sh
set -euo pipefail
cd "$(dirname "$0")/.."

export BASE_URL="${BASE_URL:-http://localhost:${PORT:-3000}}"
export PORT="$(node -p 'new URL(process.env.BASE_URL).port || 80')"
label="${LABEL:-week7}"
api_pid=""

stop_api() {
  if [[ -n "$api_pid" ]]; then
    kill "$api_pid" 2>/dev/null || true
    wait "$api_pid" 2>/dev/null || true
    api_pid=""
  fi
}
trap stop_api EXIT
trap 'exit 1' INT TERM

wait_for_api() {
  for _ in $(seq 1 60); do
    kill -0 "$api_pid" 2>/dev/null || break
    if curl -fs "$BASE_URL/health" >/dev/null; then return 0; fi
    sleep 0.5
  done
  echo "API failed to start on $BASE_URL, see $log" >&2
  return 1
}

if curl -s "$BASE_URL/health" >/dev/null; then
  echo "Port already in use on $BASE_URL" >&2
  exit 1
fi
mkdir -p loadtest/results
(cd api && pnpm build >/dev/null)
for enabled in false true; do
  log="loadtest/.api-read-$enabled.log"
  (cd api && CACHE_ENABLED="$enabled" THROTTLE_ENABLED=false exec node dist/main) >"$log" 2>&1 &
  api_pid=$!
  wait_for_api
  if [[ -z "${EVENT_ID:-}" ]]; then
    EVENT_ID=$(curl -fs "$BASE_URL/events" | node -pe 'JSON.parse(require("fs").readFileSync(0))[0]?.id || ""')
    [[ -n "$EVENT_ID" ]] || { echo "Seed a published event first" >&2; exit 1; }
  fi
  k6 run --quiet -e BASE_URL="$BASE_URL" -e EVENT_ID="$EVENT_ID" \
    -e LABEL="$label-cache-$enabled" loadtest/read-event.js
  stop_api
  if [[ "$enabled" == true ]] && grep -Eq 'Event cache (unavailable|fill failed)' "$log"; then
    echo "Redis fallback detected. Discard this comparison, see $log" >&2
    exit 1
  fi
done
