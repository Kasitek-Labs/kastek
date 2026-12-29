# KasiTek source and runtime architecture

Owner: Platform engineering. Last reviewed: 2026-12-29.

KasiTek uses a Git monorepo with independently deployable products. Source ownership is expressed
by product directories and shared package exports. Co-location does not grant cross-product
membership, database access or permission to call internal operations.

## Source owners

| Path | Responsibility |
| --- | --- |
| [`packages/dashboard/`](packages/dashboard/README.md) | Shared Ripple (Growth), Vessel (Agency) and Demo dashboard (`@kasitek-labs/dashboard`), including centralized API clients, local real auth/inbox/Growth Phase 5 marketing wiring and Demo simulation. |
| `apps/demo/` | Standalone Demo and Demo Lab host (`@kasitek/demo`) mounting `@kasitek-labs/dashboard` with synthetic browser data. |
| `products/growth/web/` | Ripple web app (`client`): Vite/React Router v7 host mounting `@kasitek-labs/dashboard` with preserved prerendered public landing, server-coupled OAuth/review/early-access/pricing routes, and same-origin API proxy |
| `products/growth/database/` | Growth Prisma database package |
| `products/growth/api/` | Growth API, provider callbacks and workers |
| `products/cloud/api/` | Nexus control plane: accounts, workspaces, Agent Server hosts, deployments and entitlements |
| `products/cloud/web/` | Nexus commercial client for managed and self-hosted Agent Servers |
| `products/agency/api/` | Tenant API, migrations and workers |
| `products/agency/web/` | Vessel partner, tenant and client portal |
| `products/agency/api-client/` | Private React tenant API client |
| `apps/docs/` | Public product documentation site (Astro Starlight) served at `docs.kasitek.co.za` |
| `apps/admin-site/` | Privileged UI using Growth, Agency and Analytics reporting APIs over HTTP |
| [`apps/console/`](apps/console/README.md) | Customer access console with configurable product destinations, local sample-data demo and fail-closed OIDC gate; no product dashboards or console API yet |
| `apps/labs-site/` | Public Labs website |
| `packages/contracts/` | Shared transport and event contracts |
| `packages/server-support/` | Shared server implementation behind explicit exports |
| `packages/docs-help/` | Shared in-app help topic map, public docs URL resolver and Vessel client support destination |
| `packages/ui/` | Shared workspace theme, appearance definitions, generic React controls and design adapters |
| `services/analytics/` | Analytics ingestion, publishing, registry and query service |
| `services/billing/` | Billing accounts, plan catalog, Paystack, subscriptions, invoices, credits, usage and entitlement snapshots |
| `services/operations/` | Independent Labs admin sessions, durable monitoring, incidents, and notification intent |
| `infra/identity-ory/` | Ory development identity configuration |
| `infra/firecrawl/` | Optional pinned local website crawl provider; independent from agent execution |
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

Billing accounts are independent of product memberships. A Growth organization, Nexus workspace,
or Agency workspace is linked by `(product, tenant_id)`. Nexus uses the existing `agents` billing
product key. One billing account can hold multiple product subscriptions and receive one invoice.
Embedded Growth and Agency agent usage belongs to the host product’s plan; the retired standalone
Agents product no longer has a separate plan. Agency partners are the default payer for their
client workspaces.

Plans are priced per currency and versioned. Published versions are immutable and existing
subscribers stay pinned; a new version only affects new checkouts. Plan versions declare whether
their price is VAT-inclusive or VAT-exclusive, and Paystack always receives the gross amount.
Monthly billing is the only interval. Paystack South Africa settles ZAR only, so a USD checkout
requires another provider even though USD prices can be stored. AI usage is held in USD
micro-units and shown to customers as dollars.

Growth has no legacy billing implementation or local billing tables. When
`BILLING_SERVICE_URL`, `BILLING_SERVICE_SECRET`, and `BILLING_SNAPSHOT_SECRET` are absent,
customer billing routes fail closed with `503` rather than using a local provider.

## Growth browser boundary

Growth's React Router application uses Vite with server rendering disabled at runtime and an
explicit public prerender for `/`. Private route modules load data in the browser through
same-origin `/api` requests. Core remains the authority for sessions, organization membership,
permissions, data, and agent delegation. Browser state cannot authorize a product operation.

The production frontend process, `products/growth/web/scripts/serve.mjs`, serves `build/client`
and streams `/api` requests to the independently deployed Growth API. It preserves the browser
Host for exact-origin checks and rebuilds forwarding headers from trusted configuration.
`FRONTEND_URL` identifies the public origin. API secrets and product signing keys remain server-side.
Agency, Labs website, Admin, Nexus and Spectra retain their own build and deployment boundaries. The independent [`Kasitek-Labs/agents`](https://github.com/Kasitek-Labs/agents) repository owns Agent Server.

The [frontend release runbook](products/growth/docs/internal/operations/growth-frontend-release.md)
records SEO, caching, session integration, validation requirements, and rollback.

## Administrative reporting

The existing admin provides cross-product reporting for Growth and Agency through product-owned
metadata APIs. Growth and Agency retain independent databases and resource identities.
Authoritative current-state and financial values come from those APIs. Registered event trends
come from Labs Analytics. The admin does not join product databases. Legacy standalone Agents
reporting and operator panels are retired.

With `OPS_BACKEND_URL` configured, Labs Operations validates its own opaque admin session through
the dedicated Ory client and explicit issuer/subject grants. Product adapters verify
request-bound, short-lived administrative actor assertions. Growth also checks its existing
explicit admin record; a product outage cannot supply a cached or inferred platform grant. Reporting,
exports, commercial writes, and support-content access have separate capabilities.
Organization/workspace display labels and IDs may appear in scoped customer records; messages,
prompts, credentials, and raw provider payloads are excluded.

Sources expose their own availability, freshness, completeness, and instrumented-scope coverage.
Unknown or unsupported values remain explicit. `/operations` exposes durable incidents and
monitor coverage while retaining source publication and Analytics projection diagnostics.
Queue progress and historical completeness remain separate.
Customer search filters safe name/ID records within product ownership, with a 100-character bound;
it does not change aggregate metrics. Analytics can use a separate non-owner reporting pool while
ingestion and workers retain their writer pool. The dedicated development process profile uses
private configuration and identity-checked start/status/stop commands, without replacing existing
product APIs or databases. Reports do not invent a unique cross-product person count or a combined
amount across currencies.

## Agent Server integration

The independent [`Kasitek-Labs/agents`](https://github.com/Kasitek-Labs/agents) repository owns
Agent Server: agent configuration, conversations, runs, knowledge, memory, tools, channels and
business execution. Nexus connects managed and self-hosted Agent Servers to its commercial control
plane through paired connections; Spectra evaluates agents through Agent Server API v1 or managed
Nexus profiles. The retired standalone `products/agents/` product source and `infra/agents-runtime/`
configuration remain available in Git history.

Growth and Agency embed configured assistants through authenticated, signed product contracts
without requiring their customers to create standalone Agents accounts, memberships or
subscriptions. Product permissions, entitlements, and workspace structures remain separately
owned. Growth retains its general assistant, Research, Content and Campaign definitions, business
reviews, approvals, records and agent access REST/MCP operation catalogue. Agency retains its client
assistant setup, workspace/client assignment, metadata authority and grants. The Agent Server
supplies shared execution and its own model/tool configuration; runtime architecture and deployment
details live in its repository.

External agents access Growth product operations through OAuth or deliberately supported scoped
keys. Embedded product backends call the Agent Server execution API. Executing agents call typed
owning-product APIs with destination-specific delegated authority. These are three separate
contracts. Ordinary product features operate independently; agent-powered features may depend on
the separately deployed Agent Server, and unavailable execution remains explicit.

## Build and release rules

Runtime apps use the root Node 24/pnpm workspace and lockfile. Shared exports build first, then
consumer packages. Prisma generation belongs to Growth. The public docs site in `apps/docs/` and
the internal docs site in `products/growth/docs/internal-site/` are workspace packages; the legacy
Growth public Docusaurus site and Railway IaC remain isolated tooling installs, as recorded in the
root README.

CI selects changed products and transitive shared-package consumers. Required aggregate checks
remain present even when unrelated jobs skip. Deployments remain per-service with explicit source
paths and runtime dependencies. [Hosting cutover](docs/operations/hosting-cutover.md) records the
unverified provider connections; source import alone is not a production cutover.

Product architecture documentation remains under each product. Historical plans and ADRs may
refer to earlier repository splits; the [directory restructure record](docs/operations/directory-restructure.md)
maps the previous package paths. Existing ADR numbers retain their original product or platform scope.

## Administrative customer operations

The existing Labs admin customer workspace calls Growth and Agency product-owned metadata and
scoped operation APIs. Recovery uses explicit operate authority and durable
actor/customer/request-bound receipts. Legacy Agents customer operations and cross-product
execution links are retired. The BFF never joins product databases or impersonates customer
sessions. The feature is development-only and independently gated for metadata and each action.
See [Customer operations](docs/operations/admin-customer-operations.md).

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
external notifications, and an external uptime provider remain separate owner decisions.
