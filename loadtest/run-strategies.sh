#!/usr/bin/env bash
# Week 5: measure each seat-claim strategy with the same oversell test.
# For every strategy: build once, boot the API with BUY_STRATEGY=<strategy>,
# run loadtest/run-oversell.sh RUNS times, stop the API.
# Usage: loadtest/run-strategies.sh [runs] [strategy...]   (Postgres must be up)
#   loadtest/run-strategies.sh 3 naive pessimistic skip_locked optimistic
# LABEL_PREFIX=constraint- prefixes the result files (e.g. after adding the unique index).
set -euo pipefail
cd "$(dirname "$0")/.."

RUNS="${1:-3}"
shift || true
STRATEGIES=("$@")
[ ${#STRATEGIES[@]} -eq 0 ] && STRATEGIES=(naive pessimistic skip_locked optimistic)
export BASE_URL="${BASE_URL:-http://localhost:${PORT:-3000}}"
export PORT="$(node -p 'new URL(process.env.BASE_URL).port || 80')"
LABEL_PREFIX="${LABEL_PREFIX:-}"

(cd api && pnpm build >/dev/null)

stop_api() {
  if [[ -n "${api_pid:-}" ]]; then
    kill "$api_pid" 2>/dev/null || true
    wait "$api_pid" 2>/dev/null || true
    api_pid=""
  fi
}
trap stop_api EXIT
trap 'exit 1' INT TERM

wait_for_api() {
  for _ in $(seq 1 60); do
    curl -fs "$BASE_URL/health" >/dev/null 2>&1 && return 0
    sleep 0.5
  done
  echo "API did not come up on $BASE_URL" >&2
  return 1
}

if curl -fs "$BASE_URL/health" >/dev/null 2>&1; then
  echo "Something already listens on $BASE_URL; stop it first" >&2
  exit 1
fi

for strategy in "${STRATEGIES[@]}"; do
  echo "#### strategy=$strategy"
  # exec: the background pid must be node itself, so `kill` frees the port.
  (cd api && THROTTLE_ENABLED=false BUY_STRATEGY="$strategy" exec node dist/main >"../loadtest/.api-$strategy.log" 2>&1) &
  api_pid=$!
  wait_for_api
  for run in $(seq 1 "$RUNS"); do
    echo "---- run $run/$RUNS"
    loadtest/run-oversell.sh "${LABEL_PREFIX}${strategy}"
  done
  stop_api
done
