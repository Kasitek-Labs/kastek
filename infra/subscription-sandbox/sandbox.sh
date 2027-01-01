#!/usr/bin/env bash
set -euo pipefail

# Subscription sandbox helper. It only starts/stops this sandbox's own
# processes and only resets the disposable kasitek_subscription_* databases.
SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
ROOT=$(CDPATH= cd -- "$SCRIPT_DIR/../.." && pwd)
RUNTIME_DIR="$ROOT/.runtime/subscription-sandbox"
ENV_FILE="$RUNTIME_DIR/env"
DB_SCRIPT="$SCRIPT_DIR/scripts/databases.sh"
MAIL_SERVER="$SCRIPT_DIR/mail-capture/server.mjs"
MAILPIT_CONTAINER=kasitek-subscription-mailpit

# shellcheck source=../../products/growth/scripts/node24.sh
source "$ROOT/products/growth/scripts/node24.sh"

use_node24() {
  kasitek_use_node24
}

docker_cli() {
  if docker info >/dev/null 2>&1; then
    docker "$@"
  elif [[ -S /var/run/docker.sock ]]; then
    DOCKER_HOST=unix:///var/run/docker.sock docker "$@"
  else
    echo "Docker is not available for the local Mailpit container." >&2
    return 1
  fi
}

generate_env() {
  use_node24
  node - "$ENV_FILE" "$SCRIPT_DIR/env.example" "$ROOT/.runtime/subscription-sandbox/databases.env" "$ROOT/services/billing/.env" <<'NODE'
const fs = require("fs");
const crypto = require("crypto");
const [target, templatePath, dbEnvPath, sourceEnvPath] = process.argv.slice(2);
// Read the key in-process so it never appears in process arguments.
let testKey = "";
if (fs.existsSync(sourceEnvPath)) {
  for (const line of fs.readFileSync(sourceEnvPath, "utf8").split(/\r?\n/)) {
    const match = /^\s*PAYSTACK_TEST_SECRET_KEY\s*=\s*(.*)$/.exec(line);
    if (!match) continue;
    let value = match[1].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (value.startsWith("sk_test_")) testKey = value;
    break;
  }
}
const template = fs.readFileSync(templatePath, "utf8");
const dbEnv = fs.existsSync(dbEnvPath) ? fs.readFileSync(dbEnvPath, "utf8") : "";
const dbValues = {};
for (const line of dbEnv.split(/\r?\n/)) {
  const match = /^([A-Z0-9_]+)=(.*)$/.exec(line);
  if (match) dbValues[match[1]] = match[2];
}
const secret = () => crypto.randomBytes(32).toString("hex");
const internal = secret();
const snapshot = secret();
const admin = secret();
const replacements = {
  BILLING_INTERNAL_SECRET: internal,
  BILLING_SNAPSHOT_SECRET: snapshot,
  KASITEK_ADMIN_SERVICE_SECRET: admin,
  BILLING_SERVICE_SECRET: internal,
  CLOUD_BILLING_SERVICE_SECRET: internal,
  CLOUD_BILLING_SNAPSHOT_SECRET: snapshot,
  PAYSTACK_TEST_SECRET_KEY: testKey || "",
};
if (dbValues.BILLING_SANDBOX_DATABASE_URL) replacements.BILLING_DATABASE_URL = dbValues.BILLING_SANDBOX_DATABASE_URL;
for (const key of [
  "GROWTH_SANDBOX_DATABASE_URL",
  "NEXUS_SANDBOX_DATABASE_URL",
  "SPECTRA_SANDBOX_DATABASE_URL",
  "AGENCY_SANDBOX_DATABASE_URL",
]) {
  if (dbValues[key]) replacements[key] = dbValues[key];
}
const lines = template.split(/\r?\n/).map((line) => {
  const match = /^([A-Z0-9_]+)=$/.exec(line);
  if (match && Object.prototype.hasOwnProperty.call(replacements, match[1])) {
    return `${match[1]}=${replacements[match[1]]}`;
  }
  return line;
});
fs.mkdirSync(require("path").dirname(target), { recursive: true });
fs.writeFileSync(target, lines.join("\n"), { mode: 0o600 });
fs.chmodSync(target, 0o600);
NODE
  if ! grep -q '^PAYSTACK_TEST_SECRET_KEY=sk_test_' "$ENV_FILE"; then
    echo "Warning: no Paystack test key copied. Set PAYSTACK_TEST_SECRET_KEY in $ENV_FILE." >&2
  fi
}

load_env() {
  if [[ ! -f "$ENV_FILE" ]]; then
    echo "Missing $ENV_FILE. Run: $0 init" >&2
    exit 1
  fi
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
}

pid_alive() {
  local pid_file=$1
  [[ -f "$pid_file" ]] || return 1
  local pid
  pid=$(cat "$pid_file")
  kill -0 "$pid" 2>/dev/null
}

stop_pid() {
  local name=$1
  local pid_file="$RUNTIME_DIR/$name.pid"
  if pid_alive "$pid_file"; then
    kill "$(cat "$pid_file")" 2>/dev/null || true
    for _ in $(seq 1 30); do
      pid_alive "$pid_file" || break
      sleep 0.1
    done
  fi
  rm -f "$pid_file"
}

start_billing_api() {
  use_node24
  load_env
  if pid_alive "$RUNTIME_DIR/billing-api.pid"; then
    echo "billing-api already running (pid $(cat "$RUNTIME_DIR/billing-api.pid"))"
    return
  fi
  ( cd "$ROOT/services/billing" && exec setsid env DOTENV_CONFIG_PATH="$ENV_FILE" node --import tsx src/api-main.ts </dev/null ) \
    >>"$RUNTIME_DIR/billing-api.log" 2>&1 &
  echo $! > "$RUNTIME_DIR/billing-api.pid"
  echo "billing-api pid $(cat "$RUNTIME_DIR/billing-api.pid")"
}

start_billing_worker() {
  use_node24
  load_env
  if pid_alive "$RUNTIME_DIR/billing-worker.pid"; then
    echo "billing-worker already running (pid $(cat "$RUNTIME_DIR/billing-worker.pid"))"
    return
  fi
  ( cd "$ROOT/services/billing" && exec setsid env DOTENV_CONFIG_PATH="$ENV_FILE" node --import tsx src/worker-main.ts </dev/null ) \
    >>"$RUNTIME_DIR/billing-worker.log" 2>&1 &
  echo $! > "$RUNTIME_DIR/billing-worker.pid"
  echo "billing-worker pid $(cat "$RUNTIME_DIR/billing-worker.pid")"
}

start_mail() {
  use_node24
  load_env
  docker_cli inspect "$MAILPIT_CONTAINER" >/dev/null 2>&1 || \
    docker_cli run -d --name "$MAILPIT_CONTAINER" -p 127.0.0.1:8025:8025 axllent/mailpit:v1.27.8 >/dev/null
  if [[ "$(docker_cli inspect -f '{{.State.Running}}' "$MAILPIT_CONTAINER" 2>/dev/null || true)" != "true" ]]; then
    docker_cli start "$MAILPIT_CONTAINER" >/dev/null
  fi
  if ! pid_alive "$RUNTIME_DIR/mail-bridge.pid"; then
    ( exec setsid env \
      MAILPIT_URL="${MAILPIT_URL:-http://127.0.0.1:8025}" \
      MAIL_BRIDGE_HOST="${MAIL_BRIDGE_HOST:-0.0.0.0}" \
      MAIL_BRIDGE_PORT="${MAIL_BRIDGE_PORT:-4500}" \
      MAIL_ALLOWED_DOMAINS="${MAIL_ALLOWED_DOMAINS:-kasitek.test,example.test,local.test}" \
      MAIL_ALLOWED_RECIPIENTS="${MAIL_ALLOWED_RECIPIENTS:-}" \
      MAIL_BRIDGE_DEDUP_FILE="${MAIL_BRIDGE_DEDUP_FILE:-$RUNTIME_DIR/mail-dedup.json}" \
      MAIL_BRIDGE_DEDUP_TTL_MS="${MAIL_BRIDGE_DEDUP_TTL_MS:-86400000}" \
      MAIL_BRIDGE_DEDUP_MAX_ENTRIES="${MAIL_BRIDGE_DEDUP_MAX_ENTRIES:-1000}" \
      IDENTITY_EMAIL_SECRET="${IDENTITY_EMAIL_SECRET:-development-identity-email-secret}" \
      node "$MAIL_SERVER" </dev/null ) >>"$RUNTIME_DIR/mail-bridge.log" 2>&1 &
    echo $! > "$RUNTIME_DIR/mail-bridge.pid"
  fi
  echo "mail capture: Mailpit http://127.0.0.1:8025, bridge http://127.0.0.1:${MAIL_BRIDGE_PORT:-4500}"
}

run_billing_script() {
  use_node24
  load_env
  local script=$1
  ( cd "$ROOT/services/billing" && exec env DOTENV_CONFIG_PATH="$ENV_FILE" node --import tsx "$script" )
}

health() {
  use_node24
  load_env
  local failed=0
  local port="${BILLING_PORT:-4510}"
  for target in \
    "http://127.0.0.1:${port}/health/live" \
    "http://127.0.0.1:${port}/health/ready" \
    "http://127.0.0.1:8025/api/v1/info" \
    "http://127.0.0.1:${MAIL_BRIDGE_PORT:-4500}/health"; do
    if curl -fsS --max-time 3 "$target" >/dev/null; then
      echo "ok $target"
    else
      echo "FAIL $target" >&2
      failed=1
    fi
  done
  return "$failed"
}

stop_all() {
  stop_pid billing-api
  stop_pid billing-worker
  stop_pid mail-bridge
  if docker_cli inspect "$MAILPIT_CONTAINER" >/dev/null 2>&1; then
    docker_cli stop "$MAILPIT_CONTAINER" >/dev/null 2>&1 || true
  fi
}

case "${1:-help}" in
  init)
    if [[ -f "$ENV_FILE" && "${2:-}" != "--force" ]]; then
      echo "Keeping existing $ENV_FILE (use init --force to regenerate local secrets)"
    else
      generate_env
      echo "Generated $ENV_FILE (local-only, ignored by git)"
    fi
    "$DB_SCRIPT" create
    ;;
  db-create)
    "$DB_SCRIPT" create
    ;;
  db-reset)
    "$DB_SCRIPT" reset
    ;;
  db-status)
    "$DB_SCRIPT" status
    ;;
  migrate-billing)
    run_billing_script src/migrate-main.ts
    ;;
  seed-billing)
    run_billing_script src/seed-main.ts
    ;;
  apply-billing-plans)
    use_node24
    load_env
    if [[ -f "$RUNTIME_DIR/plan-codes.json" ]]; then
      export BILLING_PLAN_CODES_JSON
      BILLING_PLAN_CODES_JSON=$(cat "$RUNTIME_DIR/plan-codes.json")
    fi
    ( cd "$ROOT/services/billing" && exec env DOTENV_CONFIG_PATH="$ENV_FILE" BILLING_PLAN_CODES_JSON="${BILLING_PLAN_CODES_JSON:-{\}}" node --import tsx src/apply-plans.ts )
    ;;
  start-mail)
    start_mail
    ;;
  start-billing-api)
    start_billing_api
    ;;
  start-billing-worker)
    start_billing_worker
    ;;
  start)
    start_mail
    start_billing_api
    start_billing_worker
    ;;
  stop)
    stop_all
    ;;
  reset)
    stop_all
    "$DB_SCRIPT" reset
    if docker_cli inspect "$MAILPIT_CONTAINER" >/dev/null 2>&1; then
      docker_cli rm -f "$MAILPIT_CONTAINER" >/dev/null 2>&1 || true
    fi
    rm -f "$RUNTIME_DIR"/*.log "$RUNTIME_DIR"/*.pid
    echo "Reset disposable databases and stopped sandbox processes. Local env retained."
    ;;
  health)
    health
    ;;
  webhook-test)
    use_node24
    load_env
    node "$SCRIPT_DIR/scripts/verify-webhook.mjs"
    ;;
  migrate-growth)
    use_node24
    load_env
    node "$SCRIPT_DIR/scripts/migrate-growth.mjs"
    ;;
  migrate-agency)
    use_node24
    load_env
    ( cd "$ROOT/products/agency/api" && exec env KASITEK_TENANTS_DATABASE_URL="$AGENCY_SANDBOX_DATABASE_URL" node --import tsx --input-type=module -e 'const {createPool}=await import("./src/db.ts");const {readConfig}=await import("./src/config.ts");const {runMigrations}=await import("./src/migrate.ts");const pool=createPool(readConfig());try{await runMigrations(pool);}finally{await pool.end();}' )
    ;;
  fixtures)
    use_node24
    load_env
    node "$SCRIPT_DIR/scripts/seed-fixtures.mjs"
    ;;
  *)
    cat <<EOF
Usage: $0 <command>

  init [--force]         Create .runtime/subscription-sandbox/env and disposable databases
  db-create|db-reset     Create or reset only kasitek_subscription_* databases
  db-status              Show disposable database presence and size
  migrate-billing        Apply Billing migrations to the disposable sandbox database
  seed-billing           Seed the Billing catalog into the disposable sandbox database
  apply-billing-plans    Publish paid plans using .runtime/subscription-sandbox/plan-codes.json
  start-mail             Start local Mailpit and the capture bridge
  start-billing-api      Start Billing API on the sandbox port (default 4510)
  start-billing-worker   Start the Billing worker/reconciliation loop
  start                  Start mail capture, Billing API and Billing worker
  stop                   Stop sandbox processes and the sandbox Mailpit container
  reset                  Stop, reset only disposable databases and clear captured mail
  health                 Check Billing API/worker readiness and mail capture
  webhook-test           Send signed, invalid and duplicate Paystack webhook deliveries
  migrate-growth         Apply Growth migrations to the disposable Growth database
  migrate-agency         Apply Agency migrations to the disposable Agency database
  fixtures               Seed synthetic organizations, roles, partner and client
EOF
    ;;
esac
