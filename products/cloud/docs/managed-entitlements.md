# Managed Nexus entitlements

Status: current as of 2027-01-01.

Nexus Cloud resolves the canonical Billing payer for a workspace and exposes
the verified, signed product snapshot to both authenticated workspace users and
paired Agent Servers. The Agent Server uses the snapshot to enforce agent,
channel, branding and execution limits; Cloud keeps ownership of payer identity,
billing lifecycle and shared seat admission. Cloud's real Billing client verifies
the Billing snapshot signature before Cloud returns it. The Agent Server validates
the returned JSON identity and freshness but does not independently verify the
Billing signature token; it trusts the response from the Cloud origin it calls
over HTTPS (loopback HTTP is limited to local development).

## User entitlement response

`GET /api/v1/workspaces/:workspaceId/entitlements` requires a live workspace
membership. When billing is not configured it returns the explicit disabled
shape (`configured: false`, `linked: false`, null snapshot/token). When Core
linking is configured and the workspace has no canonical organization link it
returns `configured: true, organizationLinkRequired: true` without creating a
billing account.

When linked, the route returns the existing summary fields plus the verified
snapshot and its signed Billing token:

- `planKey`, `planName`, `features` (enabled feature keys), `limits` (numeric
  projection for existing Cloud UI)
- `access`, `revision`, `plan`, `featureFlags`, `meters`, `issuedAt`,
  `expiresAt`
- `snapshot` (verified `BillingEntitlementSnapshot`) and `token` (the signed
  snapshot token issued by Billing)

`loadWorkspaceBillingSigned` resolves the same canonical payer/account as the
existing billing routes (`ensureAccount` with the linked Core organization as
payer when Core linking is configured), including standalone workspace-scoped
billing. The token is verified by the shared Billing snapshot secret before
being returned.

## Paired Agent Server snapshot endpoint

`POST /v1/entitlements/snapshot` accepts an Agent Server assertion in the
`Authorization: NexusServer <jwt>` header. The assertion must:

- be a short-lived ES256 JWT (`type: nexus-entitlement-request`, `product:
  nexus`) issued by the server identity and bound to the Cloud issuer,
  workspace, active pairing id and server id
- match an active host pairing in the claimed workspace with the same server
  id, pairing id, Cloud issuer and pinned server public key

Valid requests return `{ configured: true, managed: true, workspaceId,
snapshot, token }`; without billing configured they return `configured: false`.
An Agent Server with `KASITEK_ENTITLEMENTS_URL` configured treats
`configured: false` as `503 ENTITLEMENTS_NOT_CONFIGURED` and fails closed. Cloud
also rejects a returned snapshot whose product is not `agents` or whose tenantId
does not match the paired workspace. Invalid, expired, mismatched-pairing,
wrong-product or wrong-key assertions are rejected (`401`/`403`). Billing/link
failures propagate rather than returning a fabricated entitlement snapshot.

Host enrollment commands now include `KASITEK_ENTITLEMENTS_URL=<Cloud issuer>`
alongside `NEXUS_ENROLL_TOKEN` so a provisioned Agent Server has the required
managed entitlement gate; the Agent Server scopes enforcement per paired tenant
and validates snapshot `product: "agents"`, freshness and the paired workspace.

## Shared seat admission

Issuing a delegated workspace access token (direct pairing token route, proxy
gateway requests and managed-search provisioning requests) admits the workspace
member through the canonical Billing seat API (`POST /internal/seats/admit` in
the billing client). The membership reference is stable per workspace member
(`nexus:workspace-member:<workspaceId>:<accountId>`), with the verified Ory
identity (issuer/subject) and email, so repeated token issuance is idempotent
and the same verified member dedupes across products. A full plan rejects new
members with `403 BILLING_LIMIT_REACHED`; existing members keep access after a
downgrade because admission is idempotent. Standalone workspaces keep
independent local membership behavior. Core-linked organizations remain covered
by Core/Growth seat admission; managed workspaces without the canonical link
fail closed until linked. The release path uses the shared Billing seat release
API from the owning member-removal surface.

## Not reworked

Managed web search provisioning/revocation and settlement (`POST /v1/search`,
credits, counts and durable intents) keep their existing behavior. Per the
2027-01-01 owner decision, Nexus human shared-inbox handoff, inbox assignment,
inbox analytics and website crawl-page allowances are unavailable for this
rollout. No missing product APIs were invented in Cloud or Agent Server. Billing
migration `020` marks those capability rows `product_pending` and customer-hidden
and rolls active plan versions forward without those entitlements, preserving
historical plan versions, price codes, pinned subscriptions and invoice
snapshots. `agents.feature.manage`, managed web search, branding and the offered
agent/channel limits remain unchanged.
