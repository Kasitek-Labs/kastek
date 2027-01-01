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
| `infra/subscription-sandbox/scripts/seed-fixtures.mjs` | Synthetic organizations A/B and Vessel partner/client fixtures. |
| `docs/operations/subscription-sandbox/catalog-matrix.md` | Published catalog to enforcement matrix, policy decisions and gaps. |

Runtime files live in `kastek/.runtime/subscription-sandbox/` (ignored by git):

- `env`: local-only sandbox values including generated signing secrets and the
  copied Paystack test key; mode `0600`.
- `databases.env`: safe connection strings without secrets.
- `plan-codes.json`: local-only Paystack test plan codes for publishing the
  paid catalog in the disposable sandbox database; mode `0600`.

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
| Ory Kratos | `https://localhost:4433` public, `http://127.0.0.1:4434` admin | `/health/alive`, `/health/ready` |
| Ory Hydra | `http://localhost:4444` public, `http://127.0.0.1:4445` admin | `/health/ready` |
| Ory bridge / auth UI | `https://localhost:4455`, `https://localhost:4456` | `/health` |

The existing local Ory containers use Docker via
`DOCKER_HOST=unix:///var/run/docker.sock`; the default Docker Desktop context
is not running. `sandbox.sh` detects this socket.

Stop and reset:

```sh
infra/subscription-sandbox/sandbox.sh stop
infra/subscription-sandbox/sandbox.sh reset   # stops, resets disposable DBs, clears Mailpit
```

`reset` retains `.runtime/subscription-sandbox/env` and does not touch
interactive databases. Re-run `migrate-billing`, `seed-billing` and optionally
`apply-billing-plans` after a reset.

## Product commands and sandbox isolation

Start only the products needed by the current package. Always override product
database URLs and billing/mail endpoints with sandbox values; do not overwrite
existing interactive `.env` files. Product processes load their existing local
`.env` for OIDC client settings; exported environment variables take precedence
over dotenv values.

Example Growth API overlay (after `migrate-growth`):

```sh
source .runtime/subscription-sandbox/env
DATABASE_URL="$GROWTH_SANDBOX_DATABASE_URL" \
DIRECT_URL="$GROWTH_SANDBOX_DATABASE_URL" \
BILLING_SERVICE_URL="$BILLING_SERVICE_URL" \
BILLING_SERVICE_SECRET="$BILLING_SERVICE_SECRET" \
BILLING_SNAPSHOT_SECRET="$BILLING_SNAPSHOT_SECRET" \
LOCAL_MAILPIT_URL="$LOCAL_MAILPIT_URL" \
RESEND_API_URL="$RESEND_API_URL" \
AUTH_RESEND_KEY="$AUTH_RESEND_KEY" \
IDENTITY_EMAIL_SECRET="$IDENTITY_EMAIL_SECRET" \
FRONTEND_URL="http://localhost:3000" \
pnpm --filter @kasitek/growth-core dev
```

Other existing product commands (use sandbox DB/URL overrides the same way):

- Nexus: `pnpm --filter @kasitek/cloud-api migrate` then
  `pnpm --filter @kasitek/cloud-api dev`; health `http://127.0.0.1:4160/health`.
- Spectra: `pnpm --filter @kasitek/spectra-api migrate` then
  `pnpm --filter @kasitek/spectra-api dev`; health
  `http://127.0.0.1:4180/health`; the API embeds the worker unless
  `SPECTRA_EMBED_WORKER=false`.
- Vessel/Agency: `pnpm --filter @kasitek/agency-tenants dev`; migrations run on
  start, or use `sandbox.sh migrate-agency`; health `http://127.0.0.1:8090/health`.
- Growth/Console/Admin commands remain the repository root `pnpm dev:*` commands
  documented in `products/growth/docs/internal/development/local-development.md`.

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
Ory containers already post courier requests to host port 4500, so no existing
Ory config was modified. Verification and recovery links open the local auth UI
at `https://localhost:4456`; Growth invitations use the configured
`FRONTEND_URL`; billing return links use the approved `BILLING_RETURN_ORIGINS`.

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
(expect `duplicate: true`). The public HTTPS test webhook URL and Paystack
dashboard registration remain an owner/dashboard task: this host has no
Paystack dashboard credential and the existing `cloudflared` tunnel belongs to
the dev-client route. Do not point the public webhook at production or send
synthetic events to the shared dev deployment.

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

## Package 1 verification evidence

- Billing sandbox database migrated (`001`–`010`) and seeded with 4 plans, 4
  credit packs and 52 active capabilities; paid plans published as version 2
  active in the disposable sandbox from local test plan codes.
- Billing API `/health/live` and `/health/ready` returned 200; worker started
  and completed reconciliation passes; Mailpit and bridge `/health` returned 200.
- Signed webhook check: invalid signature 401, valid signed delivery 200,
  duplicate 200 with `duplicate: true`.
- Ory flow: public registration produced a captured verification email, the
  code verified the identity, and Kratos `sessions/whoami` returned the verified
  synthetic probe email; recovery flow produced a captured code email; external
  recipient POST returned 403. Probe identity was deleted after the check.
- Focused tests: mail bridge `node --test` 6/6; Billing sandbox config tests 5/5;
  Cloud config validation, Growth billing config, Agency billing config and
  Spectra billing config tests pass.
- Fixtures: Growth shows org A with OWNER/ADMIN/MEMBER and org B; Agency shows
  partner memberships for both workspaces and the client portal role.

## Remaining blockers / owner tasks

- Public HTTPS Paystack test webhook registration and any tunnel/dashboard
  changes require owner Paystack dashboard access (or an approved tunnel route).
- Paystack-originated receipts require a controlled test mailbox owned by the
  owner; they cannot be captured locally.
- Tax policy conflict: published seed/sandbox versions have `tax_rate_bps=0`
  and `tax_inclusive=false`, while older internal billing docs describe 15% VAT.
  Do not invent the commercial tax rule; resolve before live charging.
- Trial plan configuration mismatch: `services/billing/.env.example` documents
  `BILLING_TRIAL_PLANS_JSON`, while `config.ts` reads only
  `BILLING_TRIAL_PLAN_KEY`; no trial plan is configured in the sandbox.
- Live credentials, production deployment, real payments and external email are
  out of scope and were not touched.

## Release record

```text
Change: Reproducible subscription sandbox foundation, local mail capture, Paystack sandbox guard and startup config validation, synthetic fixtures and catalog enforcement matrix.
Owner: iamenochchirima
Risk: standard
Affected services and user surfaces: Billing API/worker, Growth/Nexus/Spectra/Agency startup configuration, local identity courier capture, local sandbox scripts and docs.
Platform release version or release ID: pending; local sandbox work only.
API/schema/migration changes: no application schema migration; disposable databases apply existing Billing/Growth/Agency migrations.
Feature flag or rollout method: local sandbox env only; no production configuration changed.
Analytics events and success metrics: not applicable; no new product analytics contract events.
Logs, metrics, dashboards, and alerts: Billing webhook events and mail bridge health checks; no hosted dashboard changes.
User, API, internal, and operational documentation: this sidecar README and catalog matrix; no live docs navigation changes.
Validation evidence: see package evidence above and catalog-matrix.md.
Rollback or disable plan: stop sandbox processes, drop only kasitek_subscription_* databases, revert local scripts/docs; no production state to roll back.
Post-release review date: after package 2 payer/wallet review.
```
