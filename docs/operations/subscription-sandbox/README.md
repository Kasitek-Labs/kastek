# Subscription sandbox foundation

This sidecar documents work package 1 (checklist 1.1–1.6) for the subscription
implementation plan. It is outside the live Growth docs navigation and is meant
to support later packages without rewriting current product docs.

## Scope and layout

| Path | Purpose |
| --- | --- |
| `infra/subscription-sandbox/sandbox.sh` | Local sandbox commands (init, databases, Billing API/worker, mail capture, health, reset, webhook check, fixtures). |
| `infra/subscription-sandbox/env.example` | Non-secret local environment template. |
| `infra/subscription-sandbox/scripts/databases.sh` | Creates/resets only `kasitek_subscription_*` databases on the local PostgreSQL cluster. |
| `infra/subscription-sandbox/mail-capture/server.mjs` | Restricted local mail bridge for Ory courier, application mail and the Mailpit test API. |
| `infra/subscription-sandbox/scripts/verify-webhook.mjs` | Local signed/unsigned/duplicate Paystack webhook check. |
| `infra/subscription-sandbox/webhook-tunnel/proxy.mjs` | Path-filtered local proxy exposing only `POST /webhooks/paystack` to the isolated quick tunnel. |
| `infra/subscription-sandbox/scripts/webhook-tunnel.sh` | Dedicated ephemeral Cloudflare quick tunnel for the sandbox webhook route (no token, no DNS, no existing named tunnel). |
| `infra/subscription-sandbox/scripts/paystack-webhook-endpoint.mjs` | Manages only the sandbox Paystack test webhook endpoint through the test-mode Webhook Endpoints API. |
| `infra/subscription-sandbox/scripts/verify-paystack-readiness.mjs` | Redacted Paystack test-mode readiness report for 1.2/7.4/7.5. |
| `infra/subscription-sandbox/scripts/verify-search-provider-readiness.mjs` | Redacted supported managed-search provider credential readiness report (key names/paths only; fails until owner supplies a real Tavily/Brave/Exa key). |
| `infra/subscription-sandbox/scripts/verify-hosted-journey.mjs` | Read-only verification of the completed hosted test-mode journey (checkouts, invoices, wallet grants, webhooks, mail, refund) written as redacted runtime evidence. |
| `infra/subscription-sandbox/scripts/paystack-test-mailbox.mjs` | Records the owner-controlled receipt mailbox and adds it to the local mail bridge allowlist. |
| `docs/operations/subscription-sandbox/paystack-test-mode-readiness.md` | Current test-mode readiness evidence, prepared HTTPS URL, dashboard steps, test cards and owner actions. |
| `docs/operations/subscription-sandbox/search-provider-readiness.md` | Supported managed-search provider readiness, local key-name inventory, invalid keyless-adapter evidence correction and pending bounded real-query procedure. |
| `infra/subscription-sandbox/scripts/verify-identity.mjs` | Real browser signup, captured-mail verification, Console OIDC sign-in and provider backchannel logout check with probe cleanup. |
| `infra/subscription-sandbox/scripts/verify-console-onboarding.mjs` | Real fixture-owner HTTP/browser billing read check plus new-user signup, first-organisation creation via Core seat admission, Console billing reads and cross-organisation denial with probe cleanup. |
| `infra/subscription-sandbox/scripts/verify-console-financials.mjs` | Isolated Billing/Growth databases on `127.0.0.1:55432` with a normal-Admin-API paid fixture plan, local fake Paystack, signed refund/dispute events, real Core billing routes and Console browser verification of linked credit notes and frozen balance. |
| `infra/subscription-sandbox/scripts/verify-vessel-console-partner.mjs` | Real local-stack Vessel partner Console billing check: genuine Ory verified signup, Vessel partner OIDC login, Core session -> Agency issuer/subject context -> real Billing/Postgres -> Console UI, one shared client wallet, authorized spend-cap write, portal/cross-partner denials. |
| `infra/subscription-sandbox/scripts/verify-identity-links.mjs` | Real local Ory/Mailpit/Core check for captured recovery code, expired verification link and captured organization invitation + acceptance with probe cleanup. |
| `infra/subscription-sandbox/scripts/seed-fixtures.mjs` | Synthetic organizations A/B and Vessel partner/client fixtures. |
| `docs/operations/subscription-sandbox/catalog-matrix.md` | Published catalog to enforcement matrix, policy decisions and gaps. |
| `docs/operations/subscription-sandbox/remaining-acceptance.md` | Focused remaining-ID acceptance matrix and essential gaps (1.1/1.3/1.5, 3.5/3.6, 4.3/4.4, 7.6, 8.1/8.2). |
| `docs/operations/subscription-sandbox/owner-runbook.md` | Concise owner walkthrough (8.1), production setup steps and rollback (8.2). |

Runtime files live in `kastek/.runtime/subscription-sandbox/` (ignored by git):

- `env`: local-only sandbox values including generated signing secrets and the
  copied Paystack test key; mode `0600`.
- `databases.env`: safe connection strings without secrets.
- `core.env`: generated sandbox-only Growth Core environment pointing at the
  disposable Growth/Billing databases and local Ory/mail endpoints plus
  `AGENCY_API_URL` and `CORE_AGENCY_SERVICE_TOKEN` for the verified Vessel
  partner Console bridge; mode `0600`.
  Core is started with `KASITEK_ENV_FILE` pointing here so the interactive
  `products/growth/api/.env` real provider credentials are not loaded.
- `agency.env`: generated sandbox-only Agency API environment with the
  disposable Agency database, matching `CORE_AGENCY_SERVICE_TOKEN`, Billing
  service connection, local Ory partner OIDC client settings (secret copied
  in-process from ignored local configuration and never printed) and local
  origins; mode `0600`.
- `vessel.env`: generated sandbox-only Vessel dashboard launch environment with
  `VITE_CONSOLE_URL=http://127.0.0.1:5180`, local Agency proxy target and HTTP
  portal protocol; mode `0600`.
- `identity-clients-report.json`: local-only output from local Hydra client
  registration; mode `0600`.
- `plan-codes.json`: local-only Paystack test plan codes for publishing the
  paid catalog in the disposable sandbox database; mode `0600`.
- `webhook-tunnel/`: sandbox-only quick tunnel/proxy PID files, logs and the
  current ephemeral `url`; mode `0600`/`0700`.
- `paystack-webhook-endpoint.json`: the sandbox test webhook endpoint code/URL
  created via the Webhook Endpoints API; mode `0600`.
- `paystack-readiness.json`: redacted readiness report written by
  `verify-paystack-readiness.mjs`; mode `0600`.
- `search-provider-readiness.json`: redacted supported managed-search provider
  readiness report written by `verify-search-provider-readiness.mjs`; key
  names/paths and empty/set state only, mode `0600`.
- `controlled-mailbox.json` and `paystack-email-probe.json`: owner-controlled
  receipt mailbox state and provider email-domain probe result; mode `0600`.
- `hosted-journey-state.json`, `hosted-journey-evidence.json` and
  `hosted-owner-credentials.json` / `hosted-owner-oidc-user.json`: isolated
  hosted-journey identifiers, redacted verification evidence and local-only
  owner session material; mode `0600`, never committed.

Never commit `.runtime/` files or copy live credentials into this sandbox.

## Node 24

The repository requires Node 24. The host default shell currently resolves
`node` to a newer binary, so use the repository selector (it now also prepends
the installed nvm v24 bin when nvm's `use` is shadowed):

```sh
cd /home/enoch/aworkspace/kasitek-labs/kastek
source products/growth/scripts/node24.sh
kasitek_use_node24
node --version   # v24.x
pnpm --version   # 10.30.1
```

`sandbox.sh` calls the same selector itself.

## Disposable PostgreSQL databases

The local PostgreSQL 18 cluster listens on `127.0.0.1:5433` and accepts peer
authentication over `/var/run/postgresql` for the local user. The sandbox uses
only these databases:

| Variable in `databases.env` | Database |
| --- | --- |
| `BILLING_SANDBOX_DATABASE_URL` | `kasitek_subscription_sandbox` |
| `BILLING_TEST_DATABASE_URL` | `kasitek_subscription_billing_test` |
| `BILLING_WALLET_TEST_DATABASE_URL` | `kasitek_subscription_wallet_test` |
| `GROWTH_SANDBOX_DATABASE_URL` | `kasitek_subscription_growth` |
| `NEXUS_SANDBOX_DATABASE_URL` | `kasitek_subscription_nexus` |
| `SPECTRA_SANDBOX_DATABASE_URL` | `kasitek_subscription_spectra` |
| `AGENCY_SANDBOX_DATABASE_URL` | `kasitek_subscription_agency` |

Safe connection setup for wallet verification is recorded in
`/home/enoch/aworkspace/kasitek-labs/kastek/.runtime/subscription-sandbox/databases.env`
(no secret values). Example:

```sh
source .runtime/subscription-sandbox/databases.env
export BILLING_TEST_DATABASE_URL="$BILLING_WALLET_TEST_DATABASE_URL"
```

Do not point `BILLING_TEST_DATABASE_URL` at `kasitek_billing_sandbox`,
`kasitek`, or any interactive database; the Billing suite drops the billing
schema. Do not run `db-reset` against existing interactive databases; the
script only accepts the fixed `kasitek_subscription_*` list and refuses
non-local hosts.

Create or reset disposable databases:

```sh
infra/subscription-sandbox/sandbox.sh init          # env + databases
infra/subscription-sandbox/sandbox.sh db-create
infra/subscription-sandbox/sandbox.sh db-reset      # only disposable DBs
infra/subscription-sandbox/sandbox.sh db-status
```

## Billing API and worker

```sh
infra/subscription-sandbox/sandbox.sh migrate-billing
infra/subscription-sandbox/sandbox.sh seed-billing
# Optional: publish paid plans from local test plan codes in .runtime/.../plan-codes.json
infra/subscription-sandbox/sandbox.sh apply-billing-plans
infra/subscription-sandbox/sandbox.sh start
infra/subscription-sandbox/sandbox.sh health
```

Endpoints:

| Service | Address | Health / purpose |
| --- | --- | --- |
| Billing API | `http://127.0.0.1:4510` | `/health/live`, `/health/ready` |
| Billing worker | process in `.runtime/subscription-sandbox/billing-worker.pid` | reconciliation every 30s in sandbox env |
| Mailpit UI/API | `http://127.0.0.1:8025` | `/api/v1/info`, inbox UI |
| Mail bridge / Ory courier target | `http://127.0.0.1:4500` (also bound `0.0.0.0:4500` for Docker) | `/health`, `/api/v1/messages`, `/api/v1/message/:id` |
| Growth Core | `http://127.0.0.1:4000` | `/api/auth/me` returns 401 without a session |
| Console | `http://127.0.0.1:5180` | Vite dev server for the real Console UI |
| Ory Kratos | `https://localhost:4433` public, `http://127.0.0.1:4434` admin | `/health/alive`, `/health/ready` |
| Ory Hydra | `http://localhost:4444` public, `http://127.0.0.1:4445` admin | `/health/ready` |
| Ory bridge / auth UI | `https://localhost:4455`, `https://localhost:4456` | `/health`, `/config.json` |

The existing local Ory containers use Docker via
`DOCKER_HOST=unix:///var/run/docker.sock`; the default Docker Desktop context
is not running. `sandbox.sh` detects this socket.

Stop and reset:

```sh
infra/subscription-sandbox/sandbox.sh stop
infra/subscription-sandbox/sandbox.sh reset   # stops, resets disposable DBs, clears Mailpit
```

`reset` retains `.runtime/subscription-sandbox/env` and does not touch
interactive databases. It stops sandbox Billing/Core/Console/mail processes and
leaves the local Ory containers and their volumes untouched. Re-run
`migrate-billing`, `seed-billing` and optionally `apply-billing-plans` after a
reset; re-run `migrate-growth`, `migrate-agency` and `fixtures` before the
identity/Console checks.

## Local identity, Core and Console boot (1.1, 1.4, 1.5)

The local Ory stack is managed by `infra/identity-ory/docker-compose.yml`.
`sandbox.sh` uses the local Docker socket when the Docker Desktop context is
not running and generates missing local certificates first:

```sh
infra/subscription-sandbox/sandbox.sh start-identity
infra/subscription-sandbox/sandbox.sh register-identity-clients
```

`start-identity` starts Kratos, Hydra, the login/consent bridge and auth UI and
waits for their health endpoints. `register-identity-clients` runs
`infra/identity-ory/register-clients.mjs` (including the local
`kasitek-console-public` client with backchannel logout) and stores the report
in `.runtime/subscription-sandbox/identity-clients-report.json` mode `0600`.
Generated client secrets are only counted in command output, never printed.
Local Hydra enables CORS for the Console loopback origins in
`infra/identity-ory/hydra/hydra.yml` so browser OIDC discovery and token
exchange work; that local-only change is not in the production template.

Growth Core and Console run against only sandbox data:

```sh
infra/subscription-sandbox/sandbox.sh migrate-growth
infra/subscription-sandbox/sandbox.sh migrate-agency
infra/subscription-sandbox/sandbox.sh fixtures
infra/subscription-sandbox/sandbox.sh start-core
infra/subscription-sandbox/sandbox.sh start-console
infra/subscription-sandbox/sandbox.sh start-agency
infra/subscription-sandbox/sandbox.sh start-vessel
infra/subscription-sandbox/sandbox.sh health-identity
infra/subscription-sandbox/sandbox.sh identity-check
infra/subscription-sandbox/sandbox.sh identity-links-check
```

`identity-links-check` runs the real local expired-verification-link,
recovery-code/password-reset and captured organization-invitation checks over
the running stack and removes only its probe rows. Verified 2027-01-01 with
completed `true`; output is statuses only.

`start-core` generates `.runtime/subscription-sandbox/core.env` with
sandbox-only values (including the verified Vessel partner Console bridge
`AGENCY_API_URL` and `CORE_AGENCY_SERVICE_TOKEN`), disables background workers
and launches Growth Core with `KASITEK_ENV_FILE` pointing at that file. It does
not load the interactive `products/growth/api/.env` secrets. `start-console`
starts Vite with the public OIDC client and Core API URLs only. `start-agency`
generates `.runtime/subscription-sandbox/agency.env`, launches the real Agency
API on port 8090 with the matching bridge token and local Billing/OIDC settings,
and relies on the existing startup migrations. `start-vessel` generates
`.runtime/subscription-sandbox/vessel.env` with `VITE_CONSOLE_URL` and launches
the Vessel dashboard Vite server on port 3010; the partner sidebar Billing link
then targets the sandbox Console with the canonical partner context and return
URL. `identity-check` uses Playwright with a
unique `probe-*@kasitek.test` identity: it registers through the auth UI,
reads the captured verification code from Mailpit, verifies the email, signs
in to Console through Hydra OIDC, checks the Core session, calls Hydra
end-session to trigger provider backchannel logout, confirms the old Core
token returns 401, and deletes the probe Kratos/Core rows. It prints statuses
only (no tokens or secrets).

Stop identity explicitly with `sandbox.sh stop-identity` when needed; the
sandbox `stop`/`reset` commands do not stop the shared local Ory containers.

### Console onboarding and financial checks

Run the focused Console verification against the already running sandbox
services (do not reset or delete fixtures):

```sh
source products/growth/scripts/node24.sh
kasitek_use_node24
set -a
source .runtime/subscription-sandbox/env
set +a
node infra/subscription-sandbox/scripts/verify-console-onboarding.mjs
```

The onboarding probe verifies the fixture organization A owner in the browser
and over HTTP (summary, plans, credits, credit-packs, spend-caps and
activations return 200), then registers a unique `*.kasitek.test` identity,
verifies through captured Mailpit mail, signs in to Console, creates the first
organization through Core `POST /api/orgs` and seat admission, reads the new
organization's billing routes and verifies cross-organization reads and writes
return 403. It prints statuses only and deletes only its own probe identity,
organization, sessions and user rows.

The financial verification runs on an isolated disposable pair of databases on
`127.0.0.1:55432` and never calls an external provider:

```sh
source products/growth/scripts/node24.sh
kasitek_use_node24
pnpm --filter @kasitek/growth-core exec tsx "$PWD/infra/subscription-sandbox/scripts/verify-console-financials.mjs"
```

It starts real Billing migrations/seed and a local fake Paystack provider,
creates a disposable organization, creates/publishes/assigns an isolated paid
fixture plan through the normal Billing Admin API so credit top-ups are
entitled, buys two credit packs through normal Billing checkout/verify against
the fake provider HTTP boundary, delivers signed `refund.processed` and
`charge.dispute.create` events, then starts the real Growth Core Console
billing routes and Console UI to verify the linked credit-note detail, the
wallet `balance - reserved - frozen = available` breakdown, invoice PDF
download and billing route statuses. It drops only its disposable
`console_fin_*` databases and labels its fixture OIDC identity and fake
provider separately from the real-identity partner check.

The real Vessel partner Console billing check runs against the already running
sandbox (do not reset or delete fixtures):

```sh
source products/growth/scripts/node24.sh
kasitek_use_node24
set -a
source .runtime/subscription-sandbox/env
set +a
infra/subscription-sandbox/sandbox.sh partner-check
```

It creates a fresh `probe-vessel-partner-*@kasitek.test` identity through real
Ory signup and captured Mailpit verification, signs in through real Vessel
partner OIDC to create an isolated `PROBE` Agency partner and two client
workspaces, signs in to Console through real OIDC, and verifies the Core
`/api/orgs` partner context, real Billing/Postgres reads, wallet, subscription
plan assignment through the normal Billing Admin API (no provider payment and no
direct SQL financial writes), authorized spend-cap write through the Console UI,
same payer account/wallet for both client workspaces, and unauthenticated,
client-portal and cross-partner denials. It prints statuses and synthetic probe
identifiers only, never tokens, cookies or secrets. The isolated probe partner,
workspaces and Ory identity are retained rather than deleting financial rows with
SQL. Invoice PDF and credit-note rendering beyond the live empty invoice list are
covered by the isolated fake-Paystack financial run above.

## Product commands and sandbox isolation

Start only the products needed by the current package. Always override product
database URLs and billing/mail endpoints with sandbox values; do not overwrite
existing interactive `.env` files. Other product processes load their existing
local `.env`; exported environment variables take precedence over dotenv
values. Growth Core sandbox launch uses `sandbox.sh start-core`, which points
`KASITEK_ENV_FILE` at the generated sandbox-only `core.env` so interactive
provider credentials are not loaded. Do not start the interactive root `pnpm
dev` Growth/Core stack for sandbox checks.

Other existing product commands (use sandbox DB/URL overrides the same way):

- Nexus: `pnpm --filter @kasitek/cloud-api migrate` then
  `pnpm --filter @kasitek/cloud-api dev`; health `http://127.0.0.1:4160/health`.
- Spectra: `pnpm --filter @kasitek/spectra-api migrate` then
  `pnpm --filter @kasitek/spectra-api dev`; health
  `http://127.0.0.1:4180/health`; the API embeds the worker unless
  `SPECTRA_EMBED_WORKER=false`.
- Vessel/Agency: `pnpm --filter @kasitek/agency-tenants dev`; migrations run on
  start, or use `sandbox.sh migrate-agency`; health `http://127.0.0.1:8090/health`.
- Growth Core/Console sandbox commands are `sandbox.sh start-core` and
  `sandbox.sh start-console` above; interactive Admin/other dev commands remain
  the repository root `pnpm dev:*` commands documented in
  `products/growth/docs/internal/development/local-development.md`.

Product startup now fails closed on incomplete billing/search/provider
configuration:

- Growth/Agency/Spectra reject partial billing variables; production requires
  complete billing or explicit `BILLING_ALLOW_UNBILLED=true` /
  `AGENCY_ALLOW_UNBILLED=true` / `SPECTRA_ALLOW_UNBILLED=true`.
- Nexus rejects partial billing or partial search configuration, requires
  billing for paid/free-credit models and managed search, and requires explicit
  `CLOUD_INFERENCE_ALLOW_UNBILLED=true` for intentional unbilled free-model
  operation.
- Billing sandbox mode rejects `PAYSTACK_MODE=live`, live keys and non-`sk_test_`
  keys.

### Full-stack startup and health (1.1)

Start only the products needed for the current package. Source the sandbox env
and use explicit sandbox overrides; do not load interactive `.env` provider
credentials for a sandbox process. The minimum local stack for billing/mail
checks is Billing API/worker, Ory, Mailpit/bridge, Growth Core and Console
(`sandbox.sh start`, `start-identity`, `register-identity-clients`,
`start-core`, `start-console`, `health`, `health-identity`). For full-stack
integrated checks also start the product APIs and Agent Server against the
disposable `kasitek_subscription_*` databases:

```sh
# Nexus Cloud API (default port 4160; use sandbox DB and billing env)
cd products/cloud/api
env NODE_ENV=development HOST=127.0.0.1 PORT=4160 CLOUD_STORE=postgres \
  CLOUD_DATABASE_URL="$NEXUS_SANDBOX_DATABASE_URL" \
  CLOUD_BILLING_SERVICE_URL="$CLOUD_BILLING_SERVICE_URL" \
  CLOUD_BILLING_SERVICE_SECRET="$CLOUD_BILLING_SERVICE_SECRET" \
  CLOUD_BILLING_SNAPSHOT_SECRET="$CLOUD_BILLING_SNAPSHOT_SECRET" \
  CLOUD_ORY_ISSUER=http://localhost:4444 CLOUD_ORY_CLIENT_ID=nexus \
  CLOUD_ORY_CLIENT_SECRET=<local nexus Ory client secret> \
  CLOUD_ORY_REDIRECT_URI=http://localhost:3160/api/auth/callback \
  node --import tsx src/composition/server.ts
# health: curl http://127.0.0.1:4160/health

# Spectra API + embedded worker disabled for a health-only check (default port 4180)
cd products/spectra/api
env NODE_ENV=development HOST=127.0.0.1 PORT=4180 SPECTRA_STORE=postgres \
  SPECTRA_DATABASE_URL="$SPECTRA_SANDBOX_DATABASE_URL" \
  SPECTRA_FRONTEND_URL=http://localhost:3180 \
  SPECTRA_SECRET_KEY=<64-hex sandbox-only key> \
  SPECTRA_SESSION_SECRET=<32+ char sandbox-only secret> \
  SPECTRA_ORY_ISSUER=http://localhost:4444 SPECTRA_ORY_CLIENT_ID=spectra \
  SPECTRA_ORY_CLIENT_SECRET=<local spectra Ory client secret> \
  SPECTRA_ORY_REDIRECT_URI=http://localhost:4180/api/auth/callback \
  SPECTRA_PAIRING_ISSUER=http://localhost:3180 SPECTRA_EMBED_WORKER=false \
  BILLING_SERVICE_URL=http://127.0.0.1:4510 \
  BILLING_SERVICE_SECRET="$BILLING_SERVICE_SECRET" \
  BILLING_SNAPSHOT_SECRET="$BILLING_SNAPSHOT_SECRET" \
  node --import tsx src/composition/migrate.ts
# repeat with node --import tsx src/composition/server.ts
# health: curl http://127.0.0.1:4180/health

# Vessel/Agency API (port 8090): use the sandbox agency DB and billing/Core
# bridge env overrides with the existing product command above
cd products/agency/api
env KASITEK_TENANTS_DATABASE_URL="$AGENCY_SANDBOX_DATABASE_URL" \
  TENANT_SERVER_PORT=8090 BILLING_SERVICE_URL="$BILLING_SERVICE_URL" \
  BILLING_SERVICE_SECRET="$BILLING_SERVICE_SECRET" \
  BILLING_SNAPSHOT_SECRET="$BILLING_SNAPSHOT_SECRET" \
  pnpm --filter @kasitek/agency-tenants dev
# health: curl http://127.0.0.1:8090/health

# Agent Server (Nexus paired; default port 3100 unless local env overrides it)
# Use the existing agents checkout env against a disposable Agent Server
# DATABASE_URL; do not point it at shared data.
cd /home/enoch/aworkspace/kasitek-labs/agents
env KASITEK_INFERENCE_URL=http://127.0.0.1:4160/v1/inference \
  KASITEK_SEARCH_URL=http://127.0.0.1:4160/v1/search \
  KASITEK_ENTITLEMENTS_URL=http://127.0.0.1:4160 \
  pnpm dev:api
# health: curl http://127.0.0.1:<PORT>/health
```

Verified on 2027-01-01 with no external provider spend: Billing
`4510/health/live` and `/health/ready` 200; Mailpit `8025/api/v1/info` 200;
mail bridge `4500/health` 200; Kratos/Hydra/bridge/auth UI ready; Core
`4000/api/auth/me` 401; Console `5180/` 200; Nexus Cloud `4160/health` 200;
Agency `8090/health` 200; Agent Server `4301/health` 200 (local env port);
Spectra migrated its disposable sandbox DB and returned `4180/health` 200
`{"status":"ok","service":"spectra-api","maintenanceMode":"off"}` with
`SPECTRA_EMBED_WORKER=false` and no managed grader/provider keys.

Managed provider keys are explicit owner inputs and are intentionally absent
from the committed sandbox template (the local ignored runtime env loaded a
local OpenRouter key for verification). Without configured keys, paid/free-
credit managed model calls and managed search stay disabled and fail closed
(`CLOUD_INFERENCE_ALLOW_UNBILLED=false`); never commit keys or silently rely on
unbilled calls. Required owner inputs for a managed sandbox/product check:

- Nexus: `CLOUD_OPENROUTER_API_KEY` (free models), optional
  `CLOUD_INFERENCE_PAID_OPENROUTER_API_KEY` with allowlisted
  `CLOUD_INFERENCE_FREE_CREDIT_MODELS` / `CLOUD_INFERENCE_PAID_MODELS`,
  `CLOUD_INFERENCE_ENABLED=true`.
- Managed search: `CLOUD_SEARCH_PROVIDER=tavily|brave|exa` and an owner-provided
  `CLOUD_SEARCH_API_KEY`. Check with `infra/subscription-sandbox/sandbox.sh
  search-readiness`; never use fixture/placeholder keys or `NODE_OPTIONS` fetch
  interceptors as provider verification. See
  [`search-provider-readiness.md`](search-provider-readiness.md).
- Spectra managed grader: all of `SPECTRA_MANAGED_GRADER_API_URL`,
  `SPECTRA_MANAGED_GRADER_API_KEY`, `SPECTRA_MANAGED_GRADER_MODEL` and input/
  output micro-USD rates; leave unset to keep managed grader disabled.
- Ripple/managed providers and mail: Ripple provider credentials plus Resend
  `AUTH_RESEND_KEY`/`RESEND_FROM_EMAIL` (sandbox uses only the local capture
  bridge, never external Resend).
- Billing per-product secrets: `BILLING_SERVICE_SECRET` and
  `BILLING_SNAPSHOT_SECRET` (already generated locally for sandbox; production
  values must be owner-provisioned secrets).

## Local mail capture (1.4)

Mailpit runs on `127.0.0.1:8025`. The bridge on port 4500 accepts:

- `POST /internal/identity/email` — Ory Kratos HTTP courier payloads, guarded by
  `x-identity-email-secret` (matches the local Kratos config secret).
- `POST /emails` — Resend-shaped payloads for Growth identity email and
  Billing customer notices (`RESEND_API_URL=http://127.0.0.1:4500/emails`).
  Accepted deliveries are deduplicated by the `Idempotency-Key` header using a
  bounded state file (`MAIL_BRIDGE_DEDUP_FILE`, default
  `.runtime/subscription-sandbox/mail-dedup.json` under `sandbox.sh`; 24h TTL
  and 1,000 entries by default). Failed upstream attempts are not cached.
- `POST /api/v1/send` — Mailpit-shaped application mail
  (`LOCAL_MAILPIT_URL=http://127.0.0.1:4500`).
- `GET /api/v1/messages`, `GET /api/v1/message/:id`, `DELETE /api/v1/messages`
  and `GET /api/v1/info` — test inbox API proxied to Mailpit.

All recipients must match `MAIL_ALLOWED_DOMAINS` (default
`kasitek.test,example.test,local.test`) or exact `MAIL_ALLOWED_RECIPIENTS`.
External recipients are rejected with HTTP 403 and never forwarded. The local
Ory containers already post courier requests to host port 4500, so the Ory
courier config remains untouched. Verification and recovery links open the
local auth UI at `https://localhost:4456`; Growth invitations use the
configured `FRONTEND_URL`; billing return links use the approved
`BILLING_RETURN_ORIGINS`.

With `start-core`, the generated sandbox `core.env` uses
`AUTH_RESEND_KEY=sandbox-local-capture-key` and
`RESEND_API_URL=http://127.0.0.1:4500/emails`, so Growth identity and billing
mail go through the local bridge and never call external Resend.

Paystack-originated mail (for example provider receipts) cannot be intercepted
by the local capture service. Use a controlled test mailbox you own for the
billing account email; do not commit that address or its credentials. The
fixture addresses (`*.kasitek.test`) are only for captured mail.

## Paystack test webhook (1.2)

Sandbox env uses `PAYSTACK_MODE=test`, approved localhost return origins and
`BILLING_ENVIRONMENT=sandbox`. Verify local signature handling and duplicate
deduplication:

```sh
infra/subscription-sandbox/sandbox.sh webhook-test
```

The check sends an invalid signature (expect 401), a valid HMAC-SHA512 delivery
(expect 200 `received: true, duplicate: false`) and the same delivery again
(expect `duplicate: true`). Those locally signed fixtures are not genuine
Paystack deliveries.

For genuine test-mode webhook delivery, the sandbox uses its own isolated
ephemeral Cloudflare quick tunnel (no token, no DNS, no named tunnel and no
reuse of the existing dev-client tunnel) in front of a path-filtered proxy that
only exposes `POST /webhooks/paystack`:

```sh
infra/subscription-sandbox/sandbox.sh webhook-tunnel start
infra/subscription-sandbox/sandbox.sh webhook-tunnel status
infra/subscription-sandbox/sandbox.sh webhook-tunnel url
infra/subscription-sandbox/sandbox.sh paystack-webhook ensure \
  --url "$(infra/subscription-sandbox/sandbox.sh webhook-tunnel url)"
infra/subscription-sandbox/sandbox.sh paystack-webhook ping
infra/subscription-sandbox/sandbox.sh paystack-readiness
```

`paystack-webhook` uses only the test secret key against Paystack's test-mode
Webhook Endpoints API and only touches the endpoint named
`KasiTek Subscription Sandbox (ephemeral)`; the shared dev endpoint
`WHK_9839f174` and the dev tunnel are left untouched. The prepared URL, current
readiness evidence, official test-card details, exact Paystack Test Mode
dashboard steps and owner actions are recorded in
[`paystack-test-mode-readiness.md`](paystack-test-mode-readiness.md).

`WHK_755958b7` was created for the hosted window, received a Paystack-signed
`ping`, then the two genuine `charge.success` deliveries, `subscription.create`
(ignored), `subscription.not_renew` and `refund.processed`; it was deleted after
the journey. The hosted subscription and credit-pack purchases, closed-browser
fulfillment, duplicate replay, cancellation and provider refund API call were
executed on 2027-01-01 and are recorded in
[`paystack-test-mode-readiness.md`](paystack-test-mode-readiness.md). The
shared `WHK_9839f174` test endpoint was restored enabled. Never point the
public webhook at production, switch to a live key, or send synthetic events
to the shared dev deployment.

## Synthetic fixtures (1.5)

```sh
infra/subscription-sandbox/sandbox.sh migrate-growth
infra/subscription-sandbox/sandbox.sh migrate-agency
infra/subscription-sandbox/sandbox.sh fixtures
```

Fixtures are idempotent and use only `*.kasitek.test` addresses:

- Organization A (`org_sbx_a`): owner `owner-a@kasitek.test`, billing admin
  `billing-admin-a@kasitek.test`, ordinary member `member-a@kasitek.test`.
- Organization B (`org_sbx_b`): owner `owner-b@kasitek.test`, member
  `member-b@kasitek.test`.
- Vessel partner `partner@kasitek.test` with workspaces `ws_sbx_partner` and
  `ws_sbx_client`; client `client@kasitek.test` in `cli_sbx_client`.

The script creates/links local Kratos identities through the admin API and sets
the local fixture password from `SANDBOX_FIXTURE_PASSWORD` (local-only default in
the script). The primary acceptance customer is not seeded; create it through
normal Ory signup. Remove probe identities after manual tests.

## Migration 010 safety (7.7)

`services/billing/src/migrate-main.ts` runs a fail-closed preflight before it
applies `010_unified_kasitek_platform.sql`. Migration 010 deletes non-kasitek
subscriptions, checkouts, plans and credit packs, removes `*-sandbox-unlimited`
grants, recalculates large credit balances and resets tax for accounts without a
VAT number. On a target with any of those legacy conditions present, the runner
refuses before executing 010 and leaves applied migration rows/checksums
unchanged. Fresh databases still apply the full migration chain, and previously
applied migrations remain checksum-verified. The 010 SQL file was not changed;
its checksum remains
`5f7a3ec1fa9602607d5cc8412ba4c520208676a6cc59ce94ff6b93a7f6c572a1`.

Run the real-PostgreSQL guard tests against a disposable local cluster (the
suite creates and drops its own `kasitek_billing_migration_preflight_*`
databases and refuses non-local hosts):

```sh
BILLING_MIGRATION_TEST_DATABASE_URL="postgresql://postgres@127.0.0.1:<port>/postgres" \
  pnpm --filter @kasitek/billing exec tsx --test tests/migrate-legacy-preflight.test.ts
```

Verified 3/3 passed on a dedicated local disposable PostgreSQL cluster:
fresh boot plus checksum-tamper rejection, populated legacy target abort with
the complete public snapshot unchanged, and sandbox-unlimited-grant-only abort.
No populated target was migrated; upgrading a populated target still requires an
explicit preserving migration and rehearsal.

## Focused remaining audit and owner runbook

The focused acceptance record is updated in
[`remaining-acceptance.md`](remaining-acceptance.md) with per-ID evidence and
remaining gaps. The original 2027-01-01 pass recorded **46/46 complete**, but
the later independent review opened corrections in the root plan; this record
is not final sign-off. Real provider-backed sandbox verification used the local
OpenRouter key from ignored workspace env state for managed model, Spectra
grader and BYOK calls. The earlier managed search run was a keyless
fetch-interceptor adapter fixture masquerading as Exa, not a supported-provider
query; supported Tavily/Brave/Exa external verification remains pending owner
credential and `sandbox.sh search-readiness` currently fails closed
([`search-provider-readiness.md`](search-provider-readiness.md)). Hosted
Console, local-email invite, invoice download, Vessel partner payer and
cross-organization denials passed. Paystack's absent payment-method-update
event remains a provider-owned limitation (no fake event added). The concise
manual walkthrough, production setup and rollback checklist is in
[`owner-runbook.md`](owner-runbook.md).

## Package 1 verification evidence

Labels: **real** means the local Ory/Hydra/Mailpit/Core/Console HTTP and browser
flow against disposable PostgreSQL databases; **fixture** means synthetic
data/keys seeded by scripts or route tests.

- **real** Sandbox boot: disposable Billing database has the current migration
  chain applied and seeded catalog (4 plans, 4 credit packs, 52 capabilities);
  Billing API `/health/live` and `/health/ready` 200, worker running, Mailpit
  and bridge `/health` 200, Kratos/Hydra/bridge/auth UI health 200, Growth Core
  `/api/auth/me` 401 without a session, Console 200. Ory was started through the
  local Docker socket with `sandbox.sh start-identity`.
- **real** Signup/verification/Console/provider logout
  (`sandbox.sh identity-check`, 2027-01-01): browser registration through
  `https://localhost:4456/registration` produced a captured verification mail in
  Mailpit; the verification UI accepted the captured code and showed
  `Email verified`; Console OIDC sign-in through Hydra/bridge completed and
  `POST /api/auth/console/session` returned 200; Core `/api/auth/me` returned 200
  for the probe user; Hydra end-session delivered a real backchannel logout
  (`POST /api/auth/backchannel-logout` 200 from Hydra) and the old Core token
  then returned 401. The probe Kratos identity and Core rows were deleted.
- **real** Console UI with the **fixture** organization A owner
  (`owner-a@kasitek.test`): Console loaded `Sandbox Organization A` and
  `Products & access`; the account Sign out action called
  `POST /api/auth/console/logout` 200 and Hydra called
  `POST /api/auth/backchannel-logout` 200; the old token returned 401.
- **fixture** Ancillary identity lifecycle and Console logout route tests were
  rerun against the migrated Growth sandbox database as the base: 4/4 passed, no
  skips (isolated schemas use fixture OIDC keys while using real PostgreSQL).
- **real** Synthetic fixtures (1.5): Growth has `org_sbx_a` with
  OWNER/ADMIN/MEMBER, `org_sbx_b` with OWNER/MEMBER and linked ExternalIdentity
  rows; Agency has partner `prt_sbx_partner`, workspaces `ws_sbx_partner` and
  `ws_sbx_client`, client `cli_sbx_client` and client portal user.
- **real** Console onboarding and fixture owner check
  (`verify-console-onboarding.mjs`): fixture `org_sbx_a` owner loaded in the
  browser and received 200 for console-summary, plans, credits, credit-packs,
  spend-caps and activations; a real Ory signup/verified-mail/Console sign-in
  created its first organization through Core `POST /api/orgs` with seat
  admission, loaded the Owner role and all billing routes 200 with frozen balance
  fields, and received 403 for cross-organization reads and writes against
  `org_sbx_a`. Probe identity, organization and Core rows were removed. The
  same run (`/tmp/opencode/console-onboarding-trial.json`) exercised the
  documented unified sandbox trial policy through `GET`/`POST /api/billing/trial`:
  eligible `true`, plan `kasitek-pro`, 14 days, start 200 `trialing`, then
  `trial_active` and duplicate start 409, with no SQL date changes.
- **real** Identity/mail link checks (`sandbox.sh identity-links-check`,
  `/tmp/opencode/identity-links-verify.json`): captured recovery code reset the
  password and new-password sign-in succeeded; expired verification flow showed
  `Link expired` / `This verification link has expired`; captured organization
  invitation linked to `http://127.0.0.1:5180/invite/...`, token acceptance
  returned 200 and membership `MEMBER`, with membership release 200 and probe
  identity/Core row cleanup.
- **real/isolated** Console financials (`verify-console-financials.mjs`):
  disposable Billing and Growth databases on `127.0.0.1:55432`, real Billing
  migrations/seed and a local fake Paystack provider processed two credit-pack
  checkouts and signed refund/dispute events; real Core billing routes and the
  Console browser showed invoice `KS-2027-000001` partially refunded with linked
  credit note details, wallet balance `$16.98` minus reserved `$0.00` minus
  frozen `$10.00` equals available `$6.98`, and PDF download; all Console billing
  route calls returned 200. No external provider or real payment was used.
- **fixture** Console test suite 29/29 and Playwright e2e pass: first
  organization validation/retry/creation, linked credit notes, frozen wallet
  equation, organization deep link/return link, fixture owner and member flows;
  Core console-billing route test passed on an isolated PostgreSQL database on
  `127.0.0.1:55432`.
- **real** Signed webhook check: invalid signature 401, valid signed delivery
  200, duplicate 200 with `duplicate: true`. Mail bridge `node --test` 6/6.
- **fixture** Mail/probe/identity tests use only `*.kasitek.test` recipients;
  no external mail, production endpoint, real payment or provider spend was
  used. Local Hydra CORS was added for the Console loopback origins after a real
  browser discovery CORS failure.

## Remaining blockers / owner tasks

- Production Console OIDC CORS is not configured in
  `infra/identity-ory/production/hydra.yml.template` or the Caddyfile. Local
  `hydra/hydra.yml` now allows the Console loopback origins; production must
  mirror equivalent allowed origins (Hydra CORS or client/edge configuration)
  before enabling production Console sign-in.
- Console first-organization onboarding, linked credit-note detail, frozen
  wallet breakdown and organization/return product links are implemented and
  verified against the real local stack. The earlier fixture owner 404s for
  `/api/billing/credits`, `/api/billing/spend-caps` and `/api/billing/activations`
  were traced to the sandbox Core process that predated commit `7e8a95752`;
  restarting only the sandbox Core process loaded the existing routes and the
  fixture owner now receives 200s. No broad route rewrite was needed.
- Hosted Paystack test-mode journey executed 2027-01-01: Starter and `$10`
  credit-pack purchases, genuine signed HTTPS `charge.success`/`refund.processed`
  deliveries, closed-browser fulfillment, duplicate replay, supported refund
  and period-end cancellation with hosted management page. Ephemeral endpoint
  `WHK_755958b7` was deleted and shared dev `WHK_9839f174` restored enabled; see
  [`paystack-test-mode-readiness.md`](paystack-test-mode-readiness.md). Owner
  Gmail screenshot confirmed both Paystack test receipts and subscription
  active/disabled mail; application receipts/cancellation were captured in Mailpit.
- Payment-method update confirmation remains provider-owned: no verified
  Paystack payment-method-update event exists in this release, so the
  `payment_method_updated` template stays untriggered; Console/Growth open
  Paystack's hosted management link. This provider-owned limitation is accepted
  under 4.3; no fake event was added.
- Real sandbox provider verification using the local OpenRouter key from ignored
  env state covers managed model call (2 micro-USD debit), managed Spectra
  grader (7 micro-USD), real BYOK call (wallet unchanged), and real Nexus Agent
  Server target in Spectra (target not billable, grader debit). Managed search
  is **not** externally verified: the earlier 3-result/5,750 micro-USD run used
  a keyless fetch-interceptor adapter masquerading as Exa (fixture only).
  Supported Tavily/Brave/Exa verification is pending an owner-provided key; run
  `sandbox.sh search-readiness` (currently `fail`, see
  [`search-provider-readiness.md`](search-provider-readiness.md)). See
  `remaining-acceptance.md`; local provider keys stay in ignored runtime env.
- Owner decisions for 0% current-offer tax, Vessel bulk templates/agent commands
  and Nexus handoff/assignment/analytics/crawl are applied in
  [`catalog-matrix.md`](catalog-matrix.md) and Billing migrations 016/020;
  historical plan versions and invoice snapshots are preserved.
- Trial configuration uses the singular `BILLING_TRIAL_PLAN_KEY` (`kasitek-pro`,
  14 days; older plural JSON keys are not read). Verified through standard Core
  `GET`/`POST /api/billing/trial`: eligible, started `trialing`, then
  `trial_active` / duplicate 409.
- Live credentials, production deployment, real payments and external email are
  out of scope and were not touched; production CORS and live Paystack/catalog
  setup remain owner-gated in `owner-runbook.md`.

## Payment, webhook and Admin recovery verification (3.1, 3.3, 3.4, 6.3)

Verified on Node 24.22.3 with the fake Paystack provider at the external HTTP
boundary, the real Billing API and disposable PostgreSQL databases. No live
credentials, provider payments or environment files were changed.

- **fixture** `services/billing/tests/catalog-checkout-webhooks-admin.test.ts`
  (4/4, no skips): singular trial config; admin catalog validation, draft/
  published/scheduled/retired plan versions and credit packs, provider mapping
  conflicts, pinned subscriber renewal, hidden/draft/retired rejection; every
  published tier and pack genuine checkout mapping plus amount/currency/
  reference mismatch, payer/forged redirect, declined/abandoned recovery and
  duplicate submission/webhook handling; webhook persistence before ack,
  quarantined malformed/missing-subscription-code events, unmatched subscription
  and charge issues, reverse out-of-order subscription attach, worker retry and
  replay, authorized/unauthorized admin recovery endpoints with audit evidence.
- **fixture** Existing Billing suites rerun on fresh disposable databases with
  no skips: `billing.test.ts` 20/20, `lifecycle.test.ts` 10/10,
  `invoice-mail.test.ts` 11/11, `refunds-disputes.test.ts` 16/16;
  `sandbox-config.test.ts` and `paystack-subscription.test.ts` 9/9.
- **fixture** Admin site: `tests/billing-proxy-policy.test.ts`,
  `tests/billing-api-auth.test.ts` and `tests/admin-proxy-policy.test.ts`
  (3/3 no skips), `pnpm --filter @kasitek/admin-site typecheck` and build.
- **historical snapshot** 0% tax on current offers, 15% managed AI markup and
  seven-day failed-payment grace remain unchanged; existing refund financial
  math and credit/dispute code were not edited.

## Release record

```text
Change: Reproducible subscription sandbox boot with local Ory/Core/Console identity flow, real signup/verification/Console sign-in and provider backchannel logout verification, fail-closed migration 010 legacy-data preflight, and updated sandbox docs.
Owner: iamenochchirima
Risk: standard
Affected services and user surfaces: Billing migration runner, local Ory Hydra config, Growth Core sandbox launch env, Console local verification scripts, subscription sandbox scripts/docs, Console onboarding/billing UI, Core billing credits response, product billing deep links.
Platform release version or release ID: pending; local sandbox work only, no push/deploy.
API/schema/migration changes: migration preflight refusal path only; no SQL migration file changed (010 checksum unchanged); disposable databases apply existing Billing/Growth/Agency migrations.
Feature flag or rollout method: local sandbox scripts/env only; no production configuration changed and no production Hydra template edit.
Analytics events and success metrics: not applicable; no new product analytics contract events.
Logs, metrics, dashboards, and alerts: Core request logs show local auth session, backchannel logout and route statuses; sandbox health commands cover Billing, mail, Ory, Core and Console.
User, API, internal, and operational documentation: docs/operations/subscription-sandbox/README.md and local infra/identity-ory/README.md note; catalog matrix remains owned by its package.
Validation evidence: migration preflight 3/3 real PostgreSQL; identity lifecycle/Console logout 4/4 on migrated Growth base; real browser identity-check JSON statuses (signup, captured mail, verification, Console session 200, Core /me 200, provider backchannel logout 200, old token 401, probe cleanup); sandbox endpoints listed in this README; Console 29/29 unit tests, Playwright e2e, Core console-billing route test on isolated PostgreSQL; real onboarding/cross-org check and isolated full-stack credit-note/frozen wallet browser check.
Rollback or disable plan: stop sandbox Core/Console/Billing/mail processes, run sandbox.sh stop-identity to stop local Ory containers, drop only kasitek_subscription_* databases, revert local scripts/config/docs; no production state to roll back.
Post-release review date: after package 2 payer/wallet review.
```
