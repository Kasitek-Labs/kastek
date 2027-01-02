#!/usr/bin/env bash
set -euo pipefail

# Isolated public HTTPS route for the subscription sandbox Paystack webhook.
# It starts:
#   1. a path-filter proxy on 127.0.0.1:4511 (only POST /webhooks/paystack)
#   2. a dedicated ephemeral cloudflared quick tunnel to that proxy
# It never reads tokens, never reuses the existing named dev/staging/prod
# tunnels and never changes DNS. Runtime files stay under .runtime/.
SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
SANDBOX_DIR=$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)
ROOT=$(CDPATH= cd -- "$SANDBOX_DIR/../.." && pwd)
RUNTIME_DIR="$ROOT/.runtime/subscription-sandbox/webhook-tunnel"
PROXY_SCRIPT="$SANDBOX_DIR/webhook-tunnel/proxy.mjs"
CONFIG_FILE="$RUNTIME_DIR/cloudflared-empty.yml"
URL_FILE="$RUNTIME_DIR/url"
PROXY_PID_FILE="$RUNTIME_DIR/proxy.pid"
TUNNEL_PID_FILE="$RUNTIME_DIR/cloudflared.pid"
PROXY_LOG="$RUNTIME_DIR/proxy.log"
TUNNEL_LOG="$RUNTIME_DIR/cloudflared.log"
PROXY_PORT="${WEBHOOK_PROXY_PORT:-4511}"
BILLING_PORT="${BILLING_PORT:-4510}"

source "$ROOT/products/growth/scripts/node24.sh"

pid_alive() {
  local file=$1
  [[ -f "$file" ]] || return 1
  local pid
  pid=$(cat "$file" 2>/dev/null || true)
  [[ "$pid" =~ ^[0-9]+$ ]] && kill -0 "$pid" 2>/dev/null
}

require_tools() {
  command -v cloudflared >/dev/null 2>&1 || {
    echo "cloudflared is not available" >&2
    return 1
  }
  kasitek_use_node24 >/dev/null 2>&1 || true
  command -v node >/dev/null 2>&1 || {
    echo "node is not available" >&2
    return 1
  }
}

start_proxy() {
  if pid_alive "$PROXY_PID_FILE"; then
    echo "proxy already running (pid $(cat "$PROXY_PID_FILE"))"
    return 0
  fi
  ( exec setsid env \
      WEBHOOK_PROXY_HOST=127.0.0.1 \
      WEBHOOK_PROXY_PORT="$PROXY_PORT" \
      WEBHOOK_PROXY_BILLING_HOST=127.0.0.1 \
      WEBHOOK_PROXY_BILLING_PORT="$BILLING_PORT" \
      node "$PROXY_SCRIPT" </dev/null ) >>"$PROXY_LOG" 2>&1 &
  echo $! >"$PROXY_PID_FILE"
  for _ in $(seq 1 40); do
    if curl -s -o /dev/null --max-time 1 "http://127.0.0.1:${PROXY_PORT}/" 2>/dev/null; then
      break
    fi
    sleep 0.1
  done
  if ! pid_alive "$PROXY_PID_FILE"; then
    echo "proxy failed to start" >&2
    return 1
  fi
  echo "proxy pid $(cat "$PROXY_PID_FILE") on 127.0.0.1:${PROXY_PORT} -> Billing 127.0.0.1:${BILLING_PORT}"
}

start_tunnel() {
  if pid_alive "$TUNNEL_PID_FILE" && [[ -f "$URL_FILE" ]]; then
    echo "tunnel already running (pid $(cat "$TUNNEL_PID_FILE"))"
    return 0
  fi
  : >"$CONFIG_FILE"
  chmod 600 "$CONFIG_FILE"
  rm -f "$URL_FILE"
  # Explicitly clear tunnel/token environment variables so this quick tunnel
  # cannot pick up an existing named tunnel configuration.
  ( exec setsid env \
      -u TUNNEL_TOKEN -u TUNNEL_URL -u TUNNEL_ORIGIN_CERT -u TUNNEL_PIDFILE \
      -u TUNNEL_METRICS -u TUNNEL_HTTP_HOST_HEADER -u NO_AUTOUPDATE \
      HOME="${HOME:-/tmp}" \
      cloudflared --no-autoupdate --config "$CONFIG_FILE" \
        tunnel --url "http://127.0.0.1:${PROXY_PORT}" --metrics 127.0.0.1:0 </dev/null ) \
    >>"$TUNNEL_LOG" 2>&1 &
  echo $! >"$TUNNEL_PID_FILE"
  local url=""
  for _ in $(seq 1 120); do
    if ! pid_alive "$TUNNEL_PID_FILE"; then
      echo "cloudflared quick tunnel exited; see $TUNNEL_LOG" >&2
      return 1
    fi
    url=$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "$TUNNEL_LOG" 2>/dev/null | tail -1 || true)
    [[ -n "$url" ]] && break
    sleep 0.25
  done
  if [[ -z "$url" ]]; then
    echo "cloudflared did not publish a quick tunnel URL; see $TUNNEL_LOG" >&2
    return 1
  fi
  printf '%s\n' "$url" >"$URL_FILE"
  chmod 600 "$URL_FILE"
  echo "quick tunnel $url -> http://127.0.0.1:${PROXY_PORT} (pid $(cat "$TUNNEL_PID_FILE"))"
}

verify_public_route() {
  local url
  url=$(cat "$URL_FILE")
  local webhook_status="" isolation_status=""
  # Use Cloudflare DoH for the public check: a local resolver may cache a
  # negative answer for a freshly created trycloudflare hostname while public
  # DNS (and Paystack) already resolve it.
  for _ in $(seq 1 60); do
    webhook_status=$(curl -s -o /dev/null -w '%{http_code}' --max-time 8 \
      --doh-url https://1.1.1.1/dns-query \
      -X POST "${url}/webhooks/paystack" \
      -H 'content-type: application/json' \
      -H "x-paystack-signature: $(printf '0%.0s' $(seq 1 128))" \
      --data '{}' || true)
    isolation_status=$(curl -s -o /dev/null -w '%{http_code}' --max-time 8 \
      --doh-url https://1.1.1.1/dns-query \
      "${url}/health/ready" || true)
    if [[ "$webhook_status" == "401" && "$isolation_status" == "404" ]]; then
      echo "verified public route: webhook invalid-signature=401, non-webhook=404"
      return 0
    fi
    sleep 0.5
  done
  echo "public route verification failed: webhook=${webhook_status:-none}, non-webhook=${isolation_status:-none}" >&2
  return 1
}

status() {
  local proxy_state="stopped" tunnel_state="stopped" url=""
  pid_alive "$PROXY_PID_FILE" && proxy_state="running pid $(cat "$PROXY_PID_FILE")"
  pid_alive "$TUNNEL_PID_FILE" && tunnel_state="running pid $(cat "$TUNNEL_PID_FILE")"
  [[ -f "$URL_FILE" ]] && url=$(cat "$URL_FILE")
  echo "proxy: $proxy_state"
  echo "tunnel: $tunnel_state"
  echo "url: ${url:-none}"
  if [[ -n "$url" ]]; then
    echo "webhook_url: ${url}/webhooks/paystack"
  fi
}

case "${1:-status}" in
  start)
    require_tools
    mkdir -p "$RUNTIME_DIR"
    chmod 700 "$RUNTIME_DIR"
    start_proxy
    start_tunnel
    verify_public_route
    status
    ;;
  restart)
    "$0" stop
    "$0" start
    ;;
  status)
    status
    ;;
  url)
    [[ -f "$URL_FILE" ]] || {
      echo "no tunnel URL" >&2
      exit 1
    }
    echo "$(cat "$URL_FILE")/webhooks/paystack"
    ;;
  verify)
    require_tools
    verify_public_route
    ;;
  stop)
    for file in "$TUNNEL_PID_FILE" "$PROXY_PID_FILE"; do
      if pid_alive "$file"; then
        kill "$(cat "$file")" 2>/dev/null || true
      fi
      rm -f "$file"
    done
    rm -f "$URL_FILE"
    echo "stopped sandbox webhook tunnel and proxy"
    ;;
  *)
    echo "Usage: $0 <start|restart|status|url|verify|stop>" >&2
    exit 2
    ;;
esac
