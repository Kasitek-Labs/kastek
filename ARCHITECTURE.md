# KasiTek source and runtime architecture

Owner: Platform engineering. Last reviewed: 2026-12-15.

KasiTek uses a Git monorepo with independently deployable products. Source ownership is expressed
by product directories and shared package exports. Co-location does not grant cross-product
membership, database access or permission to call internal operations. The legacy in-repo Agents
and Evals platform was retired in Plan 01 and is owned by the independent Agents platform outside
this repository; future standalone Agents integration remains deferred.

## Source owners

| Path | Responsibility |
| --- | --- |
| `products/growth/web/` | Vite/React Router Growth UI, prerendered public landing and same-origin API proxy |
| `products/growth/database/` | Growth Prisma database package |
| `products/growth/api/` | Growth API, provider callbacks, public REST API and workers |
| `products/agency/api/` | Tenant API, migrations and workers |
| `products/agency/web/` | Partner and tenant portal |
| `products/agency/api-client/` | Private React tenant API client |
| `apps/admin-site/` | Privileged UI using Growth, Agency and Analytics reporting APIs over HTTP |
| `apps/labs-site/` | Public Labs website |
| `apps/growth-lab/` | Local Growth Lab: marketing/customer UI prototype with browser-persisted fixtures (port 3020) |
| `apps/agency-lab/` | Local Agency Lab: partner/client marketing UI prototype with browser-persisted fixtures (port 3022) |
| `packages/contracts/` | Shared transport and event contracts |
| `packages/server-support/` | Shared server implementation behind explicit exports |
| `packages/ui/` | Shared workspace theme, appearance definitions and generic React controls |
| `packages/channel-providers/` | Shared channel provider definitions |
| `services/analytics/` | Analytics ingestion, publishing, registry and query service |
| `services/billing/` | Billing accounts, plan catalog, Paystack, subscriptions, invoices, credits, usage and entitlement snapshots |
| `services/channels/` | Provider apps, OAuth connections, encrypted tokens, publish jobs, webhooks and post insights for Agency and Growth |
| `services/operations/` | Independent Labs admin sessions, durable monitoring, incidents and notification intent |
| `infra/identity-ory/` | Ory development identity configuration |
| `infra/firecrawl/` | Optional pinned local website crawl provider |
| `infra/observability/` | Collector configuration and deployment source |

## Dependency and data rules

Runtime product code may import its own private packages and explicit shared package exports.
It may not import another product's private source. `pnpm verify:boundaries` checks these imports;
integration tests may cross product seams to pin consumer contracts.

Service-to-service integration remains over the existing authenticated HTTP interfaces. Product
migrations, organizations, memberships, sessions, databases and secrets remain separately owned.
Shared login does not synchronize product permissions. Agency customer identity remains scoped
according to its existing contracts. Source relocation does not change cookie scopes or callbacks.

## Billing boundary

`services/billing/` is the financial system of record. It owns billing accounts, payer identity,
tenant links, the dynamic capability and plan catalog, Paystack checkout and webhooks,
subscriptions, invoices, AI usage ledgers, usage events, reconciliation and signed entitlement
snapshots. Product APIs keep their own organizations and feature definitions, link a tenant to a
billing account, and verify the signed snapshot before serving paid access. Products never read
the billing database.

Billing accounts are independent of product memberships. A Growth organization or Agency workspace
is linked by `(product, tenant_id)`. One billing account can hold multiple product subscriptions
and receive one invoice. Legacy Agents plan catalog rows remain shared billing data; no in-repo
Agents service consumes them. Agency partners are the default payer for their client workspaces.

Plans are priced per currency and versioned. Published versions are immutable and existing
subscribers stay pinned; a new version only affects new checkouts. Plan versions declare whether
their price is VAT-inclusive or VAT-exclusive, and Paystack always receives the gross amount.
Monthly billing is the only interval. Paystack South Africa settles ZAR only, so a USD checkout
requires another provider even though USD prices can be stored. AI usage is held in USD
micro-units and shown to customers as dollars.

Growth billing routes use central billing configuration. When
`BILLING_SERVICE_URL`, `BILLING_SERVICE_SECRET`, and `BILLING_SNAPSHOT_SECRET` are absent,
customer billing routes fail closed with `503` rather than using a local provider.

## Channels boundary

`services/channels/` owns provider application credentials, OAuth state and connections,
encrypted access and refresh tokens, durable publish jobs, provider webhooks and post insights.
Connections and jobs are scoped by `(product, tenant_id)`. Agency and Growth call the service over
signed internal HTTP through `@kasitek-labs/server-support/channels-client`; neither product reads
the channels database or stores provider tokens for service-managed connections.

Agency BYOA credentials are stored per agency and provider. `resolveProviderApp` uses an active
agency override for that provider and falls back to the KasiTek platform application otherwise.
The service returns users to the originating product route, including white-label Agency hosts.
Growth and Agency keep their own content, approval and reporting records.

## Growth browser boundary

Growth's React Router application uses Vite with server rendering disabled at runtime and an
explicit public prerender for `/`. Private route modules load data in the browser through
same-origin `/api` and `/v1/operations` requests. Core remains the authority for sessions,
organization membership, permissions and data. Browser state cannot authorize a product operation.

The production frontend process, `products/growth/web/scripts/serve.mjs`, serves `build/client`
and streams `/api` and `/v1` requests to the independently deployed Growth API. It preserves the
browser Host for exact-origin checks and rebuilds forwarding headers from trusted configuration.
`FRONTEND_URL` identifies the public origin. API secrets remain server-side.
Agency, Labs website, Product Lab and Admin retain their own build and deployment boundaries.

The [frontend release runbook](products/growth/docs/internal/operations/growth-frontend-release.md)
records SEO, caching, session integration, validation requirements, and rollback.

## Growth public API

Growth exposes a same-origin `/v1` REST API for workspace sessions and Developer API keys, with
its canonical operation catalogue in `products/growth/api/src/operations/`. Public REST requests
are audited and rate limited through `PublicApiRequest`; webhook subscriptions and deliveries are
owned by Growth. Developer API keys are managed from the Growth Developers screens. The retired
Growth MCP endpoint and Growth agent OAuth flow are no longer registered.

## Administrative reporting

The admin provides cross-product reporting through product-owned metadata APIs for Growth,
Agency and Labs Analytics. Growth and Agency retain independent databases and resource identities.
Authoritative current-state and financial values come from those APIs. Registered event trends
come from Labs Analytics. The admin does not join product databases.

With `OPS_BACKEND_URL` configured, Labs Operations validates its own opaque admin session through
the dedicated Ory client and explicit issuer/subject grants. Product adapters verify
request-bound, short-lived administrative actor assertions. Growth also checks its existing
explicit admin record; a product outage cannot supply a cached or inferred platform grant. Reporting,
exports, commercial writes and support-content access have separate capabilities. Organization or
workspace display labels and IDs may appear in scoped customer records; messages, prompts,
credentials and raw provider payloads are excluded.

Sources expose their own availability, freshness, completeness and instrumented-scope coverage.
Unknown or unsupported values remain explicit. `/operations` exposes durable incidents and
monitor coverage while retaining source publication and Analytics projection diagnostics.
Queue progress and historical completeness remain separate. Customer search filters safe name/ID
records within product ownership, with a 100-character bound; it does not change aggregate metrics.
Analytics can use a separate non-owner reporting pool while ingestion and workers retain their
writer pool. Historical Agents source rows are no longer queried by the current admin surfaces.
Reports do not invent a unique cross-product person count or a combined amount across currencies.

See the [reporting contract and operations reference](docs/operations/admin-reporting.md) for
source coverage, additive migrations, configuration, verification and rollback. The
[admin README](apps/admin-site/README.md#cross-product-reporting) maps the implemented pages.

## Build and release rules

Runtime apps use the root Node 24/pnpm workspace and lockfile. Shared exports build first, then
consumer packages. Prisma generation belongs to Growth. The documentation sites and Railway IaC
remain isolated tooling installs, as recorded in the root README.

CI selects changed products and transitive shared-package consumers. Required aggregate checks
remain present even when unrelated jobs skip. Deployments remain per-service with explicit source
paths and runtime dependencies. [Hosting cutover](docs/operations/hosting-cutover.md) records the
unverified provider connections; source import alone is not a production cutover.

Product architecture documentation remains under each product. Historical plans and ADRs may
refer to earlier repository splits; the [directory restructure record](docs/operations/directory-restructure.md)
maps the previous package paths and the [retirement record](docs/operations/agents-evals-retirement.md)
records removed legacy Agents/Evals paths. Existing ADR numbers retain their original product scope.

## Administrative customer operations

The Labs admin customer workspace calls product-owned metadata and scoped operation APIs for Growth
and Agency. Recovery uses explicit operate authority and durable actor/customer/request-bound
receipts. The BFF never joins product databases or impersonates customer sessions. The feature is
development-only and independently gated for metadata and each action. See
[Customer operations](docs/operations/admin-customer-operations.md).

## Incident and operations centre

Labs Operations runs a separate API and worker against its own PostgreSQL database. The worker
collects fixed product-owned signal endpoints using destination-specific observer keys. It never
receives human admin signing or identity-session credentials. Transactional leases and fencing
protect collection; stable fingerprints and active-episode uniqueness protect incident state.
The API independently observes worker progress. Unknown evidence cannot resolve an incident.

Product services retain business recovery authority. Operations records human investigation and
links to existing customer controls. Its transactional outbox delivers immutable per-recipient
in-app events through Growth. Delivery outages preserve incidents and pending intent. Safe
audit queries federate source-owned projections through a current human admin assertion.

See the [incident-centre reference](docs/operations/incident-centre.md),
[operator runbook](docs/labs/operations-centre-runbook.md), and
[domain decision](docs/labs/adr/0002-labs-operations-and-admin-identity.md). Production rollout,
external notifications and an external uptime provider remain separate owner decisions.
