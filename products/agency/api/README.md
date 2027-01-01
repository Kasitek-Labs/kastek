# KasiTek Tenant API

TypeScript API and worker processes for white-label tenant services. The Rust
implementation was retired after the TypeScript replacement passed its local
service and consumer checks. Its recoverable source baseline is Agency commit
`2c7902170a8f75257c0e47b86ffaf38068dd2227`.

Initial scope:

- workspace-scoped API key auth
- tenant-isolated agent configuration
- tenant-isolated conversation history
- usage reporting and limits
- branding/domain configuration

This service keeps its own database and deployment lifecycle, separate from Growth Core.
Install dependencies from the root workspace; this API package is `products/agency/api/`.

## Required Environment

Minimum environment for local development:

- `KASITEK_TENANTS_DATABASE_URL`
- `TENANT_SERVER_PORT` or `PORT`
- `TENANT_ALLOWED_ORIGINS`

Useful auth and portal settings:

- `TENANT_DATABASE_URL` as a legacy fallback if you are migrating old envs
- `TENANT_APP_BASE_URL`
- `TENANT_PORTAL_HOST_TARGET`
- `TENANT_PLATFORM_BASE_DOMAIN`
- `TENANT_DEFAULT_WORKSPACE_SLUG`
- `TENANT_RESEND_API_KEY` or `AUTH_RESEND_KEY`
- `TENANT_RESEND_FROM_EMAIL` or `RESEND_FROM_EMAIL`
- `TENANT_CORS_ALLOW_CREDENTIALS`
- `TENANT_SESSION_COOKIE_NAME`
- `TENANT_SESSION_COOKIE_DOMAIN`
- `TENANT_SESSION_COOKIE_SECURE`
- `TENANT_SESSION_COOKIE_SAME_SITE`
- `TENANT_SESSION_TTL_HOURS`
- `TENANT_CLIENT_SESSION_COOKIE_NAME`
- `TENANT_CLIENT_SESSION_TTL_HOURS`
- `TENANT_PARTNER_SESSION_COOKIE_NAME`
- `TENANT_PARTNER_SESSION_IDLE_DAYS` (default 7)
- `TENANT_PARTNER_SESSION_ABSOLUTE_DAYS` (default 30)
- `TENANT_PARTNER_MAX_BUSINESSES` (default 10)
- `TENANT_PARTNER_OIDC_ISSUER_URL`, `TENANT_PARTNER_OIDC_CLIENT_ID`, `TENANT_PARTNER_OIDC_CLIENT_SECRET`
- `KRATOS_ADMIN_URL` and `HYDRA_ADMIN_URL` for all-device provider logout
- `TENANT_PARTNER_OIDC_REDIRECT_URI` and `TENANT_PARTNER_APP_BASE_URL`
- `TENANT_INVITE_TTL_HOURS`

The optional partner OIDC flow needs a separately registered Hydra client and matching callback. Partner sessions retain the provider ID token server-side so RP-initiated logout can send `id_token_hint` with `post_logout_redirect_uri`; the token is never returned by session APIs and is cleared when the session is revoked. Sessions created before the additive `agency_partner_sessions.id_token` migration fall back to the local partner login redirect instead of sending an invalid Hydra logout URL. For all-device logout, configure private `KRATOS_ADMIN_URL` and `HYDRA_ADMIN_URL`. Tenant staff and client accounts remain separate.

## Verified partner payer contexts in Console

Agency exposes internal service-token endpoints for Growth Core's Console bridge:

- `GET /internal/console/partner-contexts`
- `/internal/console/api/billing/*` (Console-compatible summary, plans, credits, credit packs,
  activations, spend caps, plan/pack checkout and verify, subscription lifecycle and hosted
  management link, usage, invoice detail/PDF/resend).

Set `CORE_AGENCY_SERVICE_TOKEN` to the same value as Core's `CORE_AGENCY_SERVICE_TOKEN`. Core
derives the exact Ory issuer/subject from the signed-in Console session; Agency resolves only an
active, email-verified `agency_partners` row by that issuer/subject and requires the requested
canonical context `agency_partner:<partnerId>` to match. It never matches by email or accepts a
client-selected partner id. Every operation uses Agency's own `BillingClient` (`product:
"agency"`) against the canonical partner tenant, so one partner account continues to pay for all
its client workspaces and shares one subscription and wallet. Portal/client sessions have no
partner row and still receive 401 on the existing tenant billing route. When the token is unset
the internal endpoints fail closed with 503.

Analytics publication is a separate worker process. To enable it, set these values in the Tenant
service environment; the token must match the `tenant-platform` credential configured in the
Analytics service:

- `ANALYTICS_INGESTION_URL` (default `http://127.0.0.1:4300`)
- `ANALYTICS_TENANT_INGESTION_TOKEN`
- `ANALYTICS_TENANT_PRODUCER_ID` (default `tenant-platform-customer-analytics`)
- `ANALYTICS_TENANT_PUBLISHER_ID` (default `tenant-platform-analytics-publisher`)

From the repository root, run the publisher and backfill worker as separate
native processes:

```sh
KASITEK_PROCESS=analytics-publisher corepack pnpm --dir api start
KASITEK_PROCESS=analytics-backfill-worker corepack pnpm --dir api start
```

The publisher claims the Tenant outbox, sends authenticated batches, and applies
each Analytics acknowledgement without affecting the API process.

## Partner signup and self-service provisioning

Agency partners register through Labs Ory and create their own businesses
from the Agency portal. The partner becomes the primary owner. Workspace
creation does not require Labs Admin, an admin secret, or a manual database
insert. Internal admin provisioning remains available for platform support.

Start Ory and Mailpit from the Labs checkout, configure the
`agency-partner` client, then start the Tenant API and portal using the
[repository setup](../README.md). In local development, visit
`http://localhost:3010/register`, complete email verification from
`http://localhost:8025`, sign in, and create a business. Keep the browser,
Ory and WebAuthn relying-party hostname on `localhost`.

The local Mailpit inbox captures verification messages; it does not deliver to
the address's external inbox. Real inbox delivery needs a configured production
email service. Google login also needs the authorized Google callback URI to
match the Labs Ory broker. Partners can manage branding, invite staff,
create clients, and preview `/portal/<slug>` from their Agency workspace.

Business creation saves an automatically generated portal slug, the selected
IANA reporting time zone, initial brand color, owner membership, and default
workspace limits in one transaction. Repeated submits reuse an idempotency key.
Custom-domain activation stays disabled until ownership verification is
implemented.

## Local Testing Notes

- Workspace resolution depends on request host or `TENANT_DEFAULT_WORKSPACE_SLUG`.
- Hosted tenant domains can be derived automatically from `{workspace_slug}.{TENANT_PLATFORM_BASE_DOMAIN}`.
- `TENANT_PARTNER_APP_BASE_URL` is the canonical partner origin used for OIDC redirects and logout. Set `TENANT_PARTNER_LEGACY_APP_BASE_URLS` to comma-separated exact origins accepted for same-origin partner actions during a hostname transition.
- For local development, set `TENANT_DEFAULT_WORKSPACE_SLUG` if you are not routing real tenant domains locally.
- Domain verification compares tenant domains against `TENANT_PORTAL_HOST_TARGET`. In local development this can be `localhost`; in production it should be your shared portal host such as `portal.kasitek.com`.
- Client-user invites send through Resend when `TENANT_APP_BASE_URL` and `TENANT_RESEND_API_KEY` or `AUTH_RESEND_KEY` are configured.
- If invite email delivery is not configured locally, the API and portal UI fall back to exposing the activation link directly so the account-activation flow can still be tested.

## Existing staff and client accounts

Staff and client accounts remain workspace-specific and continue to use the
existing invitation and password activation flow. If Resend is not configured,
the portal displays a development activation link. A local default workspace
slug is only needed when testing legacy staff/client routes without a selected
portal URL; partner registration and business creation do not need it.

## Labs customer operations

The development-only customer API requires signed platform authority, not a tenant session or
`x-admin-secret`. Set `KASITEK_CUSTOMER_OPERATIONS=1` for metadata. Both `NODE_ENV=production`
and `TENANT_SERVER_ENVIRONMENT=production` disable admission. Actions additionally require their
names in `KASITEK_CUSTOMER_ACTIONS`, such as `client.suspend,client.resume`.

- `GET /api/admin/customers/:customerId` returns workspace metadata and section availability.
- `GET /api/admin/customers/:customerId/:collection?limit=50&cursor=<last-id>` returns one section.
  Collections are clients, staff, domains, api-keys, agents, conversations, usage, limits, plans,
  deployments and operations. ID keyset pages cap at 100 records.
- `POST /api/admin/customers/:customerId/operations/preview` checks eligibility without changing state.
- `POST /api/admin/customers/:customerId/operations` accepts a reasoned client suspend/resume command.
- `GET /api/admin/customers/:customerId/operations/:operationId` reconciles a receipt.

Reads require `admin:read`; preview and execute require `admin:operate` at the owning service.
Client commands require the exact parent workspace, target ID and `expected: {state: "active"}`
for suspension or `{state: "suspended"}` for resumption. Archived clients cannot transition here.
Commands also require an operation ID and reason. The operation ID binds actor, customer and the
complete normalized request. Conflicting reuse returns 409; identical reuse returns the original
receipt. Client status, lifecycle outbox, receipt and audit commit in one transaction. Stale or
cross-workspace targets produce a durable rejected receipt without changing the target.

The additive `20261023190000_admin_customer_operations.sql` migration retains operation evidence.
Disable individual actions to stop new effects while keeping metadata, receipt reads and identical
command reconciliation available. No retention deletion job is installed. Roll back compatible
code or disable admission without deleting receipts or the lifecycle outbox.

Collections exclude staff email, key material, instructions, messages and arbitrary configuration.
Agency plan/entitlement and shared deployment sections are unsupported. Configured monthly limits
have unknown enforcement. Measured usage is the current UTC calendar month and remains exact decimal
text. Workspace agent/conversation rows are Agency records; arbitrary `external_ref` does not produce
an Agents execution relationship.

Engineering verification uses `ADMIN_CUSTOMERS_TEST_DATABASE_URL` with a disposable schema. Run
`pnpm --filter @kasitek/agency-tenants exec tsx --test tests/admin-customers.test.ts` against a local
test database. It exercises signed HTTP paths, isolation, concurrent commands, receipt recovery and
transaction rollback. It does not run model or load evals.
