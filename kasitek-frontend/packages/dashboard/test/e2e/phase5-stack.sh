#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/../../../../.." && pwd)"
API_DIR="$ROOT/products/growth/api"
FRONT_DIR="$ROOT/kasitek-frontend"
LOG_DIR="${PHASE5_STACK_LOG_DIR:-/tmp/opencode}"
MEDIA_DIR="${PHASE5_MEDIA_PATH:-/tmp/opencode/phase5-media}"
DB_URL="${PHASE5_DATABASE_URL:-postgresql://postgres@127.0.0.1:55432/phase5_accept}"
API_PORT="${PHASE5_API_PORT:-4010}"
WEB_PORT="${PHASE5_WEB_PORT:-3032}"
mkdir -p "$LOG_DIR" "$MEDIA_DIR"

stop_port() {
  local port="$1"
  local pids
  pids=$(ss -ltnp "sport = :$port" 2>/dev/null | grep -oP 'pid=\K[0-9]+' | sort -u || true)
  for pid in $pids; do
    kill "$pid" 2>/dev/null || true
  done
  for _ in $(seq 1 40); do
    if ! ss -ltn "sport = :$port" 2>/dev/null | grep -q LISTEN; then break; fi
    sleep 0.2
  done
}

start_api() {
  stop_port "$API_PORT"
  (
    cd "$API_DIR"
    env \
      DATABASE_URL="$DB_URL" \
      PORT="$API_PORT" \
      ENVIRONMENT=test \
      FRONTEND_URL="http://127.0.0.1:$WEB_PORT" \
      KASITEK_DISABLE_BACKGROUND_WORKERS=1 \
      KASITEK_MEDIA_STORAGE_PATH="$MEDIA_DIR" \
      nohup pnpm exec tsx src/main.ts > "$LOG_DIR/phase5-api.log" 2>&1 &
    echo $! > "$LOG_DIR/phase5-api.pid"
  )
  for _ in $(seq 1 120); do
    if curl -s -o /dev/null "http://127.0.0.1:$API_PORT/api/auth/me"; then return 0; fi
    sleep 0.3
  done
  echo "API failed to start" >&2
  tail -60 "$LOG_DIR/phase5-api.log" >&2 || true
  return 1
}

start_vite() {
  stop_port "$WEB_PORT"
  (
    cd "$FRONT_DIR"
    env \
      CORE_API_BASE_URL="http://127.0.0.1:$API_PORT" \
      VITE_DEMO_APP_URL="http://127.0.0.1:3021" \
      nohup pnpm --filter @kasitek/growth exec vite --port "$WEB_PORT" --strictPort > "$LOG_DIR/phase5-vite.log" 2>&1 &
    echo $! > "$LOG_DIR/phase5-vite.pid"
  )
  for _ in $(seq 1 120); do
    if curl -s -o /dev/null "http://127.0.0.1:$WEB_PORT/"; then return 0; fi
    sleep 0.3
  done
  echo "Vite failed to start" >&2
  tail -60 "$LOG_DIR/phase5-vite.log" >&2 || true
  return 1
}

reset_db() {
  (
    cd "$API_DIR"
    env \
      PHASE5_ADMIN_DATABASE_URL="${PHASE5_ADMIN_DATABASE_URL:-postgresql://postgres@127.0.0.1:55432/postgres}" \
      PHASE5_DATABASE_NAME="${PHASE5_DATABASE_NAME:-phase5_accept}" \
      pnpm exec tsx tests/phase5-local-acceptance-db.ts
  )
}

reset_all() {
  stop_port "$API_PORT"
  reset_db
  rm -rf "$MEDIA_DIR"
  mkdir -p "$MEDIA_DIR"
  start_api
}

stop_all() {
  stop_port "$API_PORT"
  stop_port "$WEB_PORT"
}

run_suite() {
  trap stop_all EXIT
  reset_all
  start_vite
  (
    cd "$FRONT_DIR"
    env PHASE5_REAL_STACK=1 \
      pnpm --filter @kasitek/product-lab exec playwright test \
        -c playwright.real-stack.config.ts "$@"
  )
}

case "${1:-}" in
  reset-db) reset_db ;;
  start-api) start_api ;;
  start-vite) start_vite ;;
  stop-api) stop_port "$API_PORT" ;;
  stop-vite) stop_port "$WEB_PORT" ;;
  restart-api) start_api ;;
  restart-vite) start_vite ;;
  reset-all) reset_all ;;
  start-all)
    mkdir -p "$MEDIA_DIR"
    start_api
    start_vite
    ;;
  stop-all) stop_all ;;
  run)
    shift
    run_suite "$@"
    ;;
  *)
    echo "usage: $0 {reset-db|start-api|start-vite|stop-api|stop-vite|restart-api|restart-vite|reset-all|start-all|stop-all|run}" >&2
    exit 2
    ;;
esac
