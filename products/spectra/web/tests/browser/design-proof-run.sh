#!/usr/bin/env bash
# Bounded, serial Spectra CSS proof gate (Phase P2).
#
# Run ONLY in the parent-assigned sole verification slot, with no other
# Playwright/API stack active and Node 24 available. This script intentionally
# refuses to run on any other Node major and when MemAvailable < 6 GiB.
#
# It builds @kasitek-labs/ui, the Spectra production dist and the standalone
# design-proof fixture, then runs one Chromium worker against the built dist
# preview + real local managed API + Ory HTTPS stub + direct fixture used by
# the spec. It does not start a dev server and does not push or deploy.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../../.." && pwd)"
NODE_VERSION="$(node -v 2>/dev/null || true)"
if [[ ! "$NODE_VERSION" =~ ^v24\. ]]; then
  echo "ERROR: Node 24 (>=24 <25) is required; current node is '${NODE_VERSION:-missing}'." >&2
  echo "Select Node 24 before running this bounded job (the repo/Docker target is node:24)." >&2
  exit 2
fi

MEM_AVAILABLE_KB="$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo)"
REQUIRED_KB=$((6 * 1024 * 1024))
if [[ -z "${MEM_AVAILABLE_KB:-}" || "$MEM_AVAILABLE_KB" -lt "$REQUIRED_KB" ]]; then
  echo "ERROR: MemAvailable must be >= 6 GiB; current is $(( ${MEM_AVAILABLE_KB:-0} / 1024 )) MiB." >&2
  exit 2
fi

if ! command -v systemd-run >/dev/null 2>&1; then
  echo "ERROR: systemd-run is required for the MemoryMax=3G/MemorySwapMax=0 scope." >&2
  exit 2
fi

if command -v ss >/dev/null 2>&1; then
  API_PORT="${SPECTRA_TEST_API_PORT:-4180}"
  WEB_PORT="${SPECTRA_TEST_WEB_PORT:-3180}"
  FIXTURE_PORT="${SPECTRA_DESIGN_PROOF_PORT:-3181}"
  for port in "$WEB_PORT" "$FIXTURE_PORT" "$API_PORT" 4443; do
    if ss -ltnH "sport = :${port}" 2>/dev/null | grep -q .; then
      echo "ERROR: port ${port} is already in use; stop the other stack or set SPECTRA_TEST_WEB_PORT / SPECTRA_DESIGN_PROOF_PORT / SPECTRA_TEST_API_PORT." >&2
      exit 2
    fi
  done
fi

if pgrep -af 'playwright.*test|spectra-design-proof|vite preview' | grep -v "$$" | grep -v "design-proof-run.sh" >/dev/null 2>&1; then
  echo "WARNING: another Playwright/Vite preview process appears to be running;" >&2
  echo "ensure no parallel full stack is active before continuing." >&2
fi

export SPECTRA_BROWSER_ARTIFACTS="${SPECTRA_BROWSER_ARTIFACTS:-/tmp/opencode/spectra-browser-artifacts}"
export SPECTRA_DESIGN_PROOF_DIST="${SPECTRA_DESIGN_PROOF_DIST:-/tmp/opencode/spectra-design-proof-fixture}"
export SPECTRA_TEST_API_PORT="${SPECTRA_TEST_API_PORT:-4180}"
export SPECTRA_TEST_WEB_PORT="${SPECTRA_TEST_WEB_PORT:-3180}"
export SPECTRA_DESIGN_PROOF_PORT="${SPECTRA_DESIGN_PROOF_PORT:-3181}"
if [[ -n "${SPECTRA_CONSOLE_CSS:-}" ]]; then
  export SPECTRA_CONSOLE_CSS
fi

LOG_DIR="/tmp/opencode/spectra-design-proof"
mkdir -p "$LOG_DIR"
LOG_FILE="${LOG_DIR}/run-$(date +%Y%m%d-%H%M%S).log"

echo "[design-proof] node=$(node -v) commit=$(git -C "$ROOT_DIR" rev-parse HEAD) log=$LOG_FILE"
echo "[design-proof] MemAvailable=$(( MEM_AVAILABLE_KB / 1024 )) MiB workers=1 browser=chromium scope=MemoryMax=3G"

export ROOT_DIR SPECTRA_BROWSER_ARTIFACTS SPECTRA_DESIGN_PROOF_DIST

read -r -d '' INNER_SCRIPT <<'INNER' || true
set -euo pipefail
cd "$ROOT_DIR"
echo "[design-proof] start=$(date -Is) commit=$(git rev-parse HEAD) node=$(node -v)"
pnpm --filter @kasitek-labs/ui build
pnpm --filter @kasitek/spectra-web build
case "$SPECTRA_DESIGN_PROOF_DIST" in
  /tmp/opencode/*) rm -rf -- "$SPECTRA_DESIGN_PROOF_DIST" ;;
  *) echo "ERROR: SPECTRA_DESIGN_PROOF_DIST must live under /tmp/opencode" >&2; exit 2 ;;
esac
pnpm --filter @kasitek/spectra-web exec vite build --config tests/browser/design-proof.vite.config.ts
pnpm --filter @kasitek/spectra-web exec playwright test --config playwright.design-proof.config.ts
echo "[design-proof] end=$(date -Is)"
echo "[design-proof] artifacts=$SPECTRA_BROWSER_ARTIFACTS"
INNER

set +e
systemd-run --user --scope -p MemoryMax=3G -p MemorySwapMax=0 -- \
  timeout 1800 bash -c "$INNER_SCRIPT" 2>&1 | tee "$LOG_FILE"
STATUS=${PIPESTATUS[0]}
set -e
exit "$STATUS"
