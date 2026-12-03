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
- `TENANT_AGENCY_SESSION_COOKIE_NAME`
- `TENANT_AGENCY_SESSION_IDLE_DAYS` (default 7)
- `TENANT_AGENCY_SESSION_ABSOLUTE_DAYS` (default 30)
- `TENANT_AGENCY_MAX_BUSINESSES` (default 10)
- `TENANT_AGENCY_BASE_DOMAIN` for the hosted agency fallback
- `TENANT_PROXY_SECRET` shared with the portal proxy; required in production
- `TENANT_WEBAUTHN_RP_NAME`
- `TENANT_INVITE_TTL_HOURS`

Agency partner identity is owned by this service. Passkeys, passwords and emailed
sign-in links authenticate the same agency identity. No partner OIDC client is
used. Agency workspace membership is checked for every owner operation.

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

## Members and roles

Agency owners and admins manage members through `/api/agency/members`.

- `GET /api/agency/members` lists identities and pending invites.
- `POST /api/agency/members/invites` invites an email with a role.
- `POST /api/agency/members/invites/:id/resend` rotates and resends the invite.
- `DELETE /api/agency/members/invites/:id` revokes a pending invite.
- `PATCH /api/agency/members/:id` changes a role.
- `DELETE /api/agency/members/:id` removes a member.
- `GET /api/public/agency-invite?token=...` resolves the invite for the acceptance page.
- `POST /api/agency/auth/accept-invite` creates the identity and session.

Owners can manage every role. Admins can manage members but cannot create or
change an owner or manage another admin. The last active owner cannot be demoted
or removed, and a member who owns a business cannot be removed until business
ownership is transferred.

## Agency signup and self-service provisioning

Agencies register directly in the Agency portal and create their own businesses.
The first identity becomes the owner. Workspace creation does not require Labs
Admin, an admin secret, or a manual database insert. Internal admin provisioning
remains available for platform support.

Set `TENANT_AGENCY_BASE_DOMAIN` and `TENANT_PROXY_SECRET` in the API and web
environments, then start the Tenant API and portal using the
[repository setup](../README.md). In local development, visit
`http://localhost:3010/register`. Without Resend the signup response includes
the verification link. Sign in with the password set at signup, a passkey, or
an emailed link, then create a business.

Real inbox delivery needs a configured production email service. Agency owners
can manage branding, domains, passkeys, sessions, staff and clients from the
Agency workspace. Business portals remain branded per business.

## Brand image storage

Agency logos and favicons are uploaded as files, not URLs. Set these to use a
Backblaze B2 (or any S3-compatible) bucket:

```dotenv
AGENCY_S3_ENDPOINT=https://s3.us-west-004.backblazeb2.com
AGENCY_S3_REGION=us-west-004
AGENCY_S3_BUCKET=
AGENCY_S3_ACCESS_KEY_ID=
AGENCY_S3_SECRET_ACCESS_KEY=
# Optional public/CDN base URL. Leave empty to serve through the API.
AGENCY_S3_PUBLIC_BASE_URL=
```

All five core values must be set together. Without them, uploads are stored in
the Agency database so local development still works. Uploaded files are limited
to PNG, JPEG, WebP, or GIF and 2 MB.

## Local email capture

Agency uses Mailpit as the local email sink. Start the Labs Mailpit runtime, or
run the Mailpit binary directly, then set:

```dotenv
LOCAL_MAILPIT_URL=http://127.0.0.1:8025
TENANT_RESEND_FROM_EMAIL=Agency Local <agency@local.test>
```

In non-production, `sendEmail` posts to Mailpit's `/api/v1/send` API instead of
Resend. Open `http://127.0.0.1:8025` to read signup verification and member
invitation messages. Production still uses the Resend HTTP API.

## Business creation

Business creation saves an automatically generated portal slug, the selected
IANA reporting time zone, initial brand color, owner membership, and default
workspace limits in one transaction. Repeated submits reuse an idempotency key.
Agency custom domains require a TXT ownership record and a CNAME or A record
before they resolve. Business custom domains remain separate.

## Local Testing Notes

- Workspace resolution depends on request host or `TENANT_DEFAULT_WORKSPACE_SLUG`.
- Hosted tenant domains can be derived automatically from `{workspace_slug}.{TENANT_PLATFORM_BASE_DOMAIN}`.
- For local development, set `TENANT_DEFAULT_WORKSPACE_SLUG` if you are not routing real tenant domains locally.
- Domain verification compares tenant domains against `TENANT_PORTAL_HOST_TARGET`. In local development this can be `localhost`; in production it should be your shared portal host such as `portal.kasitek.com`.
- Client-user invites send through Resend when `TENANT_APP_BASE_URL` and `TENANT_RESEND_API_KEY` or `AUTH_RESEND_KEY` are configured.
- If invite email delivery is not configured locally, the API and portal UI fall back to exposing the activation link directly so the account-activation flow can still be tested.

## Existing staff and client accounts

Staff and client accounts remain workspace-specific and continue to use the
existing invitation and password activation flow. If Resend is not configured,
the portal displays a development activation link. A local default workspace
slug is only needed when testing legacy staff/client routes without a selected
portal URL; agency registration and business creation do not need it.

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
