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
IDENTITY_DIR="$ROOT/infra/identity-ory"
IDENTITY_COMPOSE="$IDENTITY_DIR/docker-compose.yml"
IDENTITY_CERTS_DIR="$IDENTITY_DIR/dev/certs"
CORE_ENV="$RUNTIME_DIR/core.env"
AGENCY_ENV="$RUNTIME_DIR/agency.env"
VESSEL_ENV="$RUNTIME_DIR/vessel.env"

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
  CORE_AGENCY_SERVICE_TOKEN: secret(),
  CORE_IDENTITY_SERVICE_TOKEN: secret(),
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

wait_for_url() {
  local label=$1
  local url=$2
  shift 2
  for _ in $(seq 1 80); do
    if curl -fsS --max-time 2 "$@" "$url" >/dev/null 2>&1; then
      return 0
    fi
    sleep 0.25
  done
  echo "FAIL waiting for $label at $url" >&2
  return 1
}

wait_for_status() {
  local label=$1
  local url=$2
  local expected=$3
  shift 3
  local code
  for _ in $(seq 1 80); do
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$@" "$url" || true)
    if [[ "$code" == "$expected" ]]; then
      return 0
    fi
    sleep 0.25
  done
  echo "FAIL waiting for $label at $url (expected HTTP $expected)" >&2
  return 1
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

identity_certs() {
  if [[ ! -f "$IDENTITY_CERTS_DIR/cert.pem" || ! -f "$IDENTITY_CERTS_DIR/key.pem" ]]; then
    sh "$IDENTITY_DIR/dev/generate-certs.sh"
  fi
}

start_identity() {
  identity_certs
  docker_cli compose -f "$IDENTITY_COMPOSE" up -d
  wait_for_url "Kratos" "https://localhost:4433/health/ready" -k
  wait_for_url "Hydra admin" "http://127.0.0.1:4445/health/ready"
  wait_for_url "identity bridge" "https://localhost:4455/health" -k
  wait_for_url "auth UI" "https://localhost:4456/config.json" -k
  echo "identity: Kratos https://localhost:4433, Hydra http://localhost:4444, bridge https://localhost:4455, auth UI https://localhost:4456"
}

register_identity_clients() {
  use_node24
  load_env
  local report="$RUNTIME_DIR/identity-clients-report.json"
  local status=0
  HYDRA_ADMIN_URL="${HYDRA_ADMIN_URL:-http://127.0.0.1:4445}" \
    node "$IDENTITY_DIR/register-clients.mjs" > "$report" || status=$?
  chmod 600 "$report"
  node - "$report" <<'NODE'
const fs = require("fs");
const report = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
console.log(JSON.stringify({
  created: report.created,
  updated: report.updated,
  unchanged: report.unchanged,
  secretsGenerated: Object.keys(report.secrets ?? {}).length,
  errors: report.errors,
  report: process.argv[2],
}));
if (report.errors?.length) process.exitCode = 1;
NODE
  [[ "$status" -eq 0 ]] || return "$status"
}

stop_identity() {
  docker_cli compose -f "$IDENTITY_COMPOSE" stop >/dev/null
  echo "stopped local Ory containers (volumes retained)"
}

write_core_env() {
  use_node24
  load_env
  node - "$CORE_ENV" <<'NODE'
const fs = require("fs");
const env = process.env;
for (const key of [
  "GROWTH_SANDBOX_DATABASE_URL",
  "BILLING_SERVICE_URL",
  "BILLING_SERVICE_SECRET",
  "BILLING_SNAPSHOT_SECRET",
  "KASITEK_ADMIN_SERVICE_SECRET",
  "IDENTITY_EMAIL_SECRET",
  "LOCAL_MAILPIT_URL",
  "RESEND_API_URL",
  "RESEND_FROM_EMAIL",
  "AUTH_RESEND_KEY",
  "AGENCY_API_URL",
  "CORE_AGENCY_SERVICE_TOKEN",
  "CORE_IDENTITY_SERVICE_TOKEN",
]) {
  if (!env[key]) throw new Error(`${key} is missing from the sandbox env file`);
}
const values = {
  ENVIRONMENT: "development",
  PORT: "4000",
  DATABASE_URL: env.GROWTH_SANDBOX_DATABASE_URL,
  DATABASE_MAX_CONNECTIONS: "5",
  FRONTEND_URL: "http://127.0.0.1:5180",
  ADMIN_FRONTEND_URL: "http://127.0.0.1:5180",
  KASITEK_CORE_PUBLIC_URL: "http://localhost:4000",
  CONSOLE_FRONTEND_URL: "http://127.0.0.1:5180",
  CONSOLE_OIDC_CLIENT_ID: "kasitek-console-public",
  OIDC_ISSUER_URL: "http://localhost:4444",
  ORY_UI_URL: "https://localhost:4456",
  OIDC_CLIENT_ID: "growth",
  OIDC_CLIENT_SECRET: "sandbox-local-unused-oidc-secret",
  OIDC_REDIRECT_URI: "http://127.0.0.1:5180/api/auth/callback",
  KRATOS_ADMIN_URL: "http://127.0.0.1:4434",
  HYDRA_ADMIN_URL: "http://127.0.0.1:4445",
  OIDC_REVOCATION_CHECK_SECONDS: "300",
  KASITEK_DISABLE_BACKGROUND_WORKERS: "1",
  LOCAL_MAILPIT_URL: env.LOCAL_MAILPIT_URL,
  RESEND_API_URL: env.RESEND_API_URL,
  RESEND_FROM_EMAIL: env.RESEND_FROM_EMAIL,
  AUTH_RESEND_KEY: env.AUTH_RESEND_KEY,
  IDENTITY_EMAIL_SECRET: env.IDENTITY_EMAIL_SECRET,
  BILLING_SERVICE_URL: env.BILLING_SERVICE_URL,
  BILLING_SERVICE_TIMEOUT_MS: env.BILLING_SERVICE_TIMEOUT_MS || "15000",
  BILLING_SERVICE_SECRET: env.BILLING_SERVICE_SECRET,
  BILLING_SNAPSHOT_SECRET: env.BILLING_SNAPSHOT_SECRET,
  KASITEK_ADMIN_SERVICE_SECRET: env.KASITEK_ADMIN_SERVICE_SECRET,
  AGENCY_API_URL: env.AGENCY_API_URL,
  CORE_AGENCY_SERVICE_TOKEN: env.CORE_AGENCY_SERVICE_TOKEN,
  CORE_IDENTITY_SERVICE_TOKEN: env.CORE_IDENTITY_SERVICE_TOKEN,
};
const body = Object.entries(values)
  .map(([key, value]) => `${key}=${JSON.stringify(value)}`)
  .join("\n");
fs.writeFileSync(process.argv[2], `${body}\n`, { mode: 0o600 });
fs.chmodSync(process.argv[2], 0o600);
NODE
}

start_core() {
  use_node24
  if pid_alive "$RUNTIME_DIR/core.pid"; then
    echo "core api already running (pid $(cat "$RUNTIME_DIR/core.pid"))"
    return
  fi
  write_core_env
  local node_path
  node_path=$(command -v node)
  ( cd "$ROOT/products/growth/api" && exec setsid env -i \
      PATH="$PATH" HOME="${HOME:-/tmp}" USER="${USER:-$(id -un)}" LOGNAME="${LOGNAME:-$(id -un)}" \
      KASITEK_ENV_FILE="$CORE_ENV" \
      "$node_path" --import tsx src/bootstrap.ts </dev/null ) \
    >>"$RUNTIME_DIR/core.log" 2>&1 &
  echo $! > "$RUNTIME_DIR/core.pid"
  if ! wait_for_status "Growth Core" "http://127.0.0.1:4000/api/auth/me" 401; then
    stop_pid core
    return 1
  fi
  echo "core api http://127.0.0.1:4000 pid $(cat "$RUNTIME_DIR/core.pid")"
}

write_agency_env() {
  use_node24
  load_env
  node - "$AGENCY_ENV" "$ROOT/products/agency/api/.env" <<'NODE'
const fs = require("fs");
const env = process.env;
const [target, localEnvPath] = process.argv.slice(2);
function localValue(key) {
  if (!fs.existsSync(localEnvPath)) return "";
  for (const line of fs.readFileSync(localEnvPath, "utf8").split(/\r?\n/)) {
    const match = new RegExp(`^\\s*${key}\\s*=\\s*(.*)$`).exec(line);
    if (!match) continue;
    let value = match[1].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    return value;
  }
  return "";
}
for (const key of [
  "AGENCY_SANDBOX_DATABASE_URL",
  "BILLING_SERVICE_URL",
  "BILLING_SERVICE_SECRET",
  "BILLING_SNAPSHOT_SECRET",
  "CORE_AGENCY_SERVICE_TOKEN",
]) {
  if (!env[key]) throw new Error(`${key} is missing from the sandbox env file`);
}
const partnerClientSecret =
  env.TENANT_PARTNER_OIDC_CLIENT_SECRET || localValue("TENANT_PARTNER_OIDC_CLIENT_SECRET");
if (!partnerClientSecret) throw new Error("TENANT_PARTNER_OIDC_CLIENT_SECRET is missing");
const values = {
  KASITEK_TENANTS_DATABASE_URL: env.AGENCY_SANDBOX_DATABASE_URL,
  TENANT_SERVER_ENVIRONMENT: "development",
  TENANT_SERVER_PORT: "8090",
  TENANT_ALLOWED_ORIGINS: "http://localhost:3010,http://127.0.0.1:3010,http://localhost:5180,http://127.0.0.1:5180",
  TENANT_APP_BASE_URL: "http://localhost:3010",
  TENANT_PARTNER_APP_BASE_URL: "http://localhost:3010",
  TENANT_PARTNER_OIDC_ISSUER_URL: "http://localhost:4444",
  TENANT_PARTNER_OIDC_CLIENT_ID: "agency-partner",
  TENANT_PARTNER_OIDC_CLIENT_SECRET: partnerClientSecret,
  TENANT_PARTNER_OIDC_REDIRECT_URI: "http://localhost:3010/api/tenant/api/partner/auth/callback",
  TENANT_SESSION_COOKIE_SECURE: "false",
  KRATOS_ADMIN_URL: "http://127.0.0.1:4434",
  HYDRA_ADMIN_URL: "http://127.0.0.1:4445",
  CORE_AGENCY_SERVICE_TOKEN: env.CORE_AGENCY_SERVICE_TOKEN,
  BILLING_SERVICE_URL: env.BILLING_SERVICE_URL,
  BILLING_SERVICE_SECRET: env.BILLING_SERVICE_SECRET,
  BILLING_SNAPSHOT_SECRET: env.BILLING_SNAPSHOT_SECRET,
};
const body = Object.entries(values)
  .map(([key, value]) => `${key}=${JSON.stringify(value)}`)
  .join("\n");
fs.writeFileSync(target, `${body}\n`, { mode: 0o600 });
fs.chmodSync(target, 0o600);
NODE
}

start_agency() {
  use_node24
  if pid_alive "$RUNTIME_DIR/agency.pid"; then
    echo "agency api already running (pid $(cat "$RUNTIME_DIR/agency.pid"))"
    return
  fi
  write_agency_env
  local node_path
  node_path=$(command -v node)
  ( cd "$ROOT/products/agency/api" && exec setsid env -i \
      PATH="$PATH" HOME="${HOME:-/tmp}" USER="${USER:-$(id -un)}" LOGNAME="${LOGNAME:-$(id -un)}" \
      KASITEK_ENV_FILE="$AGENCY_ENV" \
      "$node_path" --import tsx src/bootstrap.ts </dev/null ) \
    >>"$RUNTIME_DIR/agency.log" 2>&1 &
  echo $! > "$RUNTIME_DIR/agency.pid"
  if ! wait_for_url "Agency API" "http://127.0.0.1:8090/health"; then
    stop_pid agency
    return 1
  fi
  echo "agency api http://127.0.0.1:8090 pid $(cat "$RUNTIME_DIR/agency.pid")"
}

write_vessel_env() {
  use_node24
  load_env
  node - "$VESSEL_ENV" <<'NODE'
const fs = require("fs");
const env = process.env;
const values = {
  VITE_CONSOLE_URL: env.VITE_CONSOLE_URL || "http://127.0.0.1:5180",
  TENANT_BACKEND_URL: "http://127.0.0.1:8090",
  PORTAL_PUBLIC_PROTOCOL: "http",
};
const body = Object.entries(values)
  .map(([key, value]) => `${key}=${JSON.stringify(value)}`)
  .join("\n");
fs.writeFileSync(process.argv[2], `${body}\n`, { mode: 0o600 });
fs.chmodSync(process.argv[2], 0o600);
NODE
}

start_vessel() {
  use_node24
  if pid_alive "$RUNTIME_DIR/vessel.pid"; then
    echo "vessel web already running (pid $(cat "$RUNTIME_DIR/vessel.pid"))"
    return
  fi
  write_vessel_env
  load_env
  local node_path
  node_path=$(command -v node)
  ( cd "$ROOT/products/agency/web" && exec setsid env -i \
      PATH="$PATH" HOME="${HOME:-/tmp}" USER="${USER:-$(id -un)}" LOGNAME="${LOGNAME:-$(id -un)}" \
      VITE_CONSOLE_URL="${VITE_CONSOLE_URL:-http://127.0.0.1:5180}" \
      TENANT_BACKEND_URL="http://127.0.0.1:8090" \
      PORTAL_PUBLIC_PROTOCOL="http" \
      "$node_path" node_modules/vite/bin/vite.js --host 127.0.0.1 --port 3010 --strictPort </dev/null ) \
    >>"$RUNTIME_DIR/vessel.log" 2>&1 &
  echo $! > "$RUNTIME_DIR/vessel.pid"
  if ! wait_for_status "Vessel" "http://127.0.0.1:3010/" 200; then
    stop_pid vessel
    return 1
  fi
  echo "vessel http://127.0.0.1:3010 pid $(cat "$RUNTIME_DIR/vessel.pid")"
}

start_console() {
  use_node24
  if pid_alive "$RUNTIME_DIR/console.pid"; then
    echo "console already running (pid $(cat "$RUNTIME_DIR/console.pid"))"
    return
  fi
  ( cd "$ROOT/apps/console" && exec setsid env \
      VITE_CONSOLE_API_URL="http://127.0.0.1:4000" \
      VITE_OIDC_AUTHORITY="http://localhost:4444" \
      VITE_OIDC_CLIENT_ID="kasitek-console-public" \
      VITE_OIDC_SCOPE="openid profile email" \
      VITE_OIDC_REDIRECT_URI="http://127.0.0.1:5180/callback" \
      VITE_OIDC_POST_LOGOUT_REDIRECT_URI="http://127.0.0.1:5180" \
      node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5180 --strictPort </dev/null ) \
    >>"$RUNTIME_DIR/console.log" 2>&1 &
  echo $! > "$RUNTIME_DIR/console.pid"
  if ! wait_for_status "Console" "http://127.0.0.1:5180/" 200; then
    stop_pid console
    return 1
  fi
  echo "console http://127.0.0.1:5180 pid $(cat "$RUNTIME_DIR/console.pid")"
}

identity_check() {
  use_node24
  load_env
  node "$SCRIPT_DIR/scripts/verify-identity.mjs"
}

identity_links_check() {
  use_node24
  load_env
  node "$SCRIPT_DIR/scripts/verify-identity-links.mjs"
}

health_identity() {
  local failed=0
  check_ok() {
    local label=$1
    local url=$2
    shift 2
    if curl -fsS --max-time 3 "$@" "$url" >/dev/null; then
      echo "ok $label $url"
    else
      echo "FAIL $label $url" >&2
      failed=1
    fi
  }
  check_ok "Kratos" "https://localhost:4433/health/ready" -k
  check_ok "Hydra" "http://127.0.0.1:4445/health/ready"
  check_ok "identity bridge" "https://localhost:4455/health" -k
  check_ok "auth UI" "https://localhost:4456/config.json" -k
  local core_code
  core_code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 http://127.0.0.1:4000/api/auth/me || true)
  if [[ "$core_code" == "401" ]]; then
    echo "ok Core http://127.0.0.1:4000/api/auth/me"
  else
    echo "FAIL Core http://127.0.0.1:4000/api/auth/me (got HTTP $core_code)" >&2
    failed=1
  fi
  check_ok "Console" "http://127.0.0.1:5180/"
  check_ok "Agency API" "http://127.0.0.1:8090/health"
  check_ok "Vessel" "http://127.0.0.1:3010/"
  return "$failed"
}

stop_all() {
  stop_pid vessel
  stop_pid agency
  stop_pid console
  stop_pid core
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
  restart-mail-bridge)
    stop_pid mail-bridge
    start_mail
    ;;
  webhook-tunnel)
    shift
    exec "$SCRIPT_DIR/scripts/webhook-tunnel.sh" "${@:-status}"
    ;;
  paystack-webhook)
    use_node24
    load_env
    shift
    exec node "$SCRIPT_DIR/scripts/paystack-webhook-endpoint.mjs" "$@"
    ;;
  paystack-readiness)
    use_node24
    load_env
    shift
    exec node "$SCRIPT_DIR/scripts/verify-paystack-readiness.mjs" "$@"
    ;;
  search-readiness)
    use_node24
    load_env
    shift
    exec node "$SCRIPT_DIR/scripts/verify-search-provider-readiness.mjs" "$@"
    ;;
  hosted-journey-check)
    use_node24
    node "$SCRIPT_DIR/scripts/verify-hosted-journey.mjs"
    ;;
  paystack-test-mailbox)
    use_node24
    shift
    exec node "$SCRIPT_DIR/scripts/paystack-test-mailbox.mjs" "$@"
    ;;
  start-billing-api)
    start_billing_api
    ;;
  start-billing-worker)
    start_billing_worker
    ;;
  start-identity)
    start_identity
    ;;
  register-identity-clients)
    register_identity_clients
    ;;
  stop-identity)
    stop_identity
    ;;
  start-core)
    start_core
    ;;
  start-console)
    start_console
    ;;
  start-agency)
    start_agency
    ;;
  start-vessel)
    start_vessel
    ;;
  identity-check)
    identity_check
    ;;
  partner-check)
    use_node24
    load_env
    ( cd "$ROOT" && exec pnpm --filter @kasitek/growth-core exec tsx "$SCRIPT_DIR/scripts/verify-vessel-console-partner.mjs" )
    ;;
  identity-links-check)
    identity_links_check
    ;;
  health-identity)
    health_identity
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
  restart-mail-bridge    Restart only the local mail capture bridge (reload allowlist)
  webhook-tunnel <start|restart|status|url|verify|stop>
                         Isolated public HTTPS quick tunnel + path-filtered proxy for /webhooks/paystack
  paystack-webhook <list|ensure --url URL|ping|enable|disable|delete>
                         Manage only the sandbox Paystack test webhook endpoint
  paystack-readiness [--probe-email]
                         Write the redacted Paystack test-mode readiness report
  search-readiness       Check supported managed-search provider credential readiness
                         (redacted names/state only; fails until owner provides a key)
  hosted-journey-check   Verify completed hosted journey evidence (read-only, redacted)
  paystack-test-mailbox --email ADDRESS
                         Record the owner-controlled receipt mailbox and allowlist it for local capture
  start-billing-api      Start Billing API on the sandbox port (default 4510)
  start-billing-worker   Start the Billing worker/reconciliation loop
  start-identity         Start local Ory Kratos, Hydra, bridge and auth UI containers
  register-identity-clients  Register/update local Hydra OAuth2 clients (secret report stays in .runtime)
  stop-identity          Stop local Ory containers; volumes retained
  start-core             Start Growth Core on port 4000 with the sandbox Core env
  start-console          Start Console (Vite) on http://127.0.0.1:5180
  start-agency           Start Agency API on port 8090 with the sandbox Agency env
  start-vessel           Start Vessel dashboard (Vite) on http://127.0.0.1:3010 with VITE_CONSOLE_URL
  start                  Start mail capture, Billing API and Billing worker
  stop                   Stop sandbox processes and the sandbox Mailpit container
  reset                  Stop, reset only disposable databases and clear captured mail
  health                 Check Billing API/worker readiness and mail capture
  health-identity        Check Ory, Growth Core and Console sandbox endpoints
  identity-check         Run real signup/verification, Console sign-in and provider logout check
  partner-check          Run the real Vessel partner Console billing bridge check (genuine Ory session + PROBE partner org)
  identity-links-check   Run real expired verification-link, recovery-code and captured invitation checks
  webhook-test           Send signed, invalid and duplicate Paystack webhook deliveries
  migrate-growth         Apply Growth migrations to the disposable Growth database
  migrate-agency         Apply Agency migrations to the disposable Agency database
  fixtures               Seed synthetic organizations, roles, partner and client
EOF
    ;;
esac
