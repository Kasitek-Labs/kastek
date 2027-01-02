---
owner: platform-engineering
status: current
last_reviewed: 2026-12-27
---

# Secure Agent Server pairing

Nexus connects to an Agent Server through durable, short-lived, sender-constrained
delegated access instead of a static Agent Server API key. A browser can only connect
after an Agent Server administrator approves an exact pairing code for one Cloud
issuer, one Cloud workspace, one server origin and a local permission ceiling.

The browser never receives the Agent Server administrator key. Cloud never stores a
permanent Agent Server API key for a paired connection. Standalone `/v1` SDK Bearer
API keys, UI login keys and embedded browser-session tokens on the Agent Server keep
their existing behavior.

## Components and trust boundaries

| Component | Responsibility |
| --- | --- |
| Agent Server admin CLI / API | Creates a single-use pairing code bound to the exact Cloud issuer, Cloud workspace, server origin, product `nexus`, permission ceiling and <= 5 minute TTL. |
| Agent Server identity | Persistent ES256 server key in `nexus_server_identity`. Publishes a signed `nexus-pairing-info` assertion and signs a `nexus-pairing-receipt` after accepting a Cloud grant. |
| Cloud control plane | Verifies the shared KasiTek Ory session and live workspace membership/role before every pairing step and token issuance. Signs short-lived ES256 tokens and publishes its public keys at `/.well-known/nexus/jwks.json`. |
| Browser client | Generates a non-extractable ECDSA P-256 key in page memory and sends an RFC 9449 DPoP proof with every direct request. Holds short-lived access tokens in memory only. |
| Cloud gateway | For remote HTTPS servers, exchanges the pairing code server-to-server and proxies each request with the signed-in user's own short-lived DPoP-bound delegated token. |

Server identity and Cloud issuer are verified independently:

- The Agent Server signs its pairing assertion with its persistent key and checks the
  Cloud issuer, server audience, workspace, pairing id, product, permission ceiling,
  DPoP binding and single-use code on exchange.
- Cloud verifies the Agent Server's signed assertion and receipt with the key pinned
  at pairing time, and checks the exact issuer, workspace, pairing id, server origin
  and grant `jti`. Client-supplied verification metadata (`clientVerification`) can
  never set server identity, keys, version or capabilities.
- Cloud token signing keys are refreshed from the configured issuer's JWKS when a new
  `kid` appears, so Cloud signing key rotation works without re-pairing. The Agent
  Server keeps pinned Cloud keys for offline token verification for the short token
  lifetime.

## Cloud-initiated enrollment

Nexus Cloud supports cloud-initiated server enrollment at `/settings/connections/new`
(and `/settings/connections/connect`). The default form collects name, server URL and
permission preset and has one **Connect** action: discover the server, create a
5-minute enrollment, and open the Agent Server browser-approval page in a popup.
Technical server details stay under **Details**. Manual setup commands and the
single-use pairing code (`nxp_...`) compatibility path stay under **Advanced**.

### Discovery and endpoints

- `GET /.well-known/nexus/configuration` advertises `enrollment_protocol_version: "1.0"`,
  `enrollment_inspect_url` (`${issuer}/v1/enrollments/inspect`),
  `enrollment_claim_url` (`${issuer}/v1/enrollments/claim`), and
  `enrollment_token_ttl_seconds: 300`.
- Server-to-server routes are mounted outside `/api/v1/` so browser CSRF `Origin`
  checks remain strict on `/api/v1/*`:
  - `POST /v1/enrollments/inspect` — validates `nxe_...` token hash, expiry, and
    `product: "nexus"`; returns workspace, requested permissions, routing mode, and
    non-secret `approvalUrl` (`?enrollment=<id>`).
  - `POST /v1/enrollments/claim` — verifies ES256 `nexus-enrollment-claim+jwt` and
    atomically transitions `pending -> awaiting_confirmation` (idempotent for identical
    server ID, key thumbprint, and origin; `409 ENROLLMENT_ALREADY_CLAIMED` for
    competing claims).
- Browser-facing admin routes (`owner`/`admin` role + `/api/v1/` Origin check):
  - `POST /api/v1/workspaces/:workspaceId/hosts/discover` — probes remote HTTPS server
    `GET /v1/pairing/capabilities` (with `/health` fallback); rejects loopback and
    private SSRF targets cleanly (the browser probes localhost directly).
  - `POST /api/v1/workspaces/:workspaceId/hosts/enrollments` — creates a 5-minute
    single-use `nxe_...` token (SHA-256 hash stored in `cloud_control.host_enrollments`)
    and returns protected `NEXUS_ENROLL_TOKEN` + `--token-stdin` CLI and Docker
    commands (`pnpm pairing enroll` / `docker exec ... node /app/dist/apps/api/src/pairing-cli.js enroll`)
    for the advanced manual fallback. When `expectedServerUrl` is supplied, the
    additive `browserApproval: { origin, url } | null` field points to
    `${origin}/ui/nexus/connect#token=<encoded>&cloudIssuer=<encoded>`; the token is
    only in the fragment, never in `approvalUrl`, query parameters or logs. Agent
    Server `/v1/pairing/capabilities` advertises `interactiveApprovalSupported` and
    `interactiveApprovalPath: "/ui/nexus/connect"`. The approval page scrubs the
    fragment synchronously before async handoff/login, posts it to
    `/ui/nexus/connect/inspect` with local administrator auth, CSRF and Origin checks,
    and holds it in a short-lived server transaction. Approve/deny consume the
    transaction; approval claims the enrollment to `awaiting_confirmation` without
    redirecting the popup.
  - `GET /api/v1/workspaces/:workspaceId/hosts/enrollments/:enrollmentId` — status
    polling endpoint (lazy expiry; never returns token). UI stops polling immediately
    on `connected`, `cancelled`, `expired`, `failed`, or unmount.
  - `POST /api/v1/workspaces/:workspaceId/hosts/enrollments/:enrollmentId/confirm` —
    for remote HTTPS servers (`proxy`), Cloud signs a `nexus-pairing-grant`, calls
    `POST ${origin}/v1/pairing/enroll/activate` with gateway DPoP, verifies the receipt,
    and upserts the paired host. For loopback/private servers (`direct`), Cloud never
    contacts the server; it verifies the browser DPoP proof and returns `{ mode: "direct",
    grantToken, activateUrl }` so the browser activates directly and calls `.../finalize`.
    The confirming browser's `x-cloud-device-id` takes precedence over a missing or
    different creating device ID.
  - `POST /api/v1/workspaces/:workspaceId/hosts/enrollments/:enrollmentId/finalize` and
    `.../cancel`.
- The Connect page polls enrollment status. Only an active Connect flow auto-confirms
  after the server explicitly approves and status becomes `awaiting_confirmation`,
  using the granted intersection of requested and approved permissions; opening an old
  `?enrollment=` link never auto-confirms. Cancel re-reads the latest enrollment status
  before cancelling so a just-approved request is not discarded. Direct browser DPoP
  confirmation/activation/finalization and proxy gateway activation constraints are
  unchanged.
- Migration `006_host_enrollments.sql` adds `cloud_control.host_enrollments` with
  `CHECK (product = 'nexus')` and unique `token_hash`.

### Managed server auto-attachment status

Automatic managed server attachment is **not enabled** in `/deployments` because no
multi-tenant managed-hosting provisioner exists yet. The shared permanent server
(`https://nexus-agents.kasitek.co.za`) is intentionally not auto-attached to unrelated
workspaces. A verified helper `attachProvisionedManagedHost(store, tokens, assignment)`
in `api/src/pairing/enrollment.ts` enforces explicit `assignmentVerified`,
`product === "nexus"`, issuer match, public HTTPS origin, permission ceiling, and
revocation checks for future provisioner integration.

### Deploy

Apply the additive migrations (`006_host_enrollments.sql` in Cloud, `0075_nexus_enrollment.sql` in Agent Server) and deploy Cloud API, Agent Server, and the web UI together; legacy `nxp_...` pairing codes keep working. If immediate cutoff is needed, revoke individual pairings with `pnpm pairing revoke <pairingId>`.

## Pairing lifecycle (legacy pairing codes)

### Administrator approval

The Agent Server administrator runs the setup CLI (or `POST /v1/pairing/requests`
with an administrator API key):

```bash
cd agents
AGENTS_API_URL=http://127.0.0.1:3100 \
AGENTS_ADMIN_API_KEY="$ADMIN_KEY" \
pnpm pairing create \
  --cloud-issuer https://nexus.example.com \
  --cloud-workspace "<cloud-workspace-id>" \
  --server-url https://agents.example.com \
  --preset operator \
  --ttl-seconds 300 \
  --yes
```

The CLI prints the approvals and confirms interactively unless `--yes` is given. The
code has 256 bits of entropy, is shown once, is stored only as a SHA-256 hash on the
Agent Server, is single-use and expires in at most 300 seconds. `POST /v1/pairing/inspect`
returns a signed assertion for the code without consuming it; `POST /v1/pairing/complete`
consumes it atomically.

`--preset readonly|operator|full` (or an explicit `--permissions` CSV) defines the
local ceiling. `full` includes `providers:manage` and `web_search:manage` and is meant
for a trusted operator's own managed preview. Presets affect only newly created
pairings; an existing pairing keeps its stored ceiling until it is deliberately
re-paired. Cloud owners and admins receive those two management grants only when the
ceiling includes them, and members never receive them.

Other CLI commands: `pnpm pairing list`, `pnpm pairing revoke <pairingId>` and
`pnpm pairing rotate-key`.

### Direct local/private flow

Used for loopback and private-network Agent Servers (and plain HTTP on loopback
development servers):

1. The signed-in Cloud owner/admin enters the server URL and pairing code. The browser
   calls the Agent Server `/v1/pairing/inspect`, which returns a signed pairing info
   assertion.
2. The browser sends the assertion and its DPoP proof to Cloud
   `POST /api/v1/workspaces/:workspaceId/hosts/pairing/start`. Cloud verifies the
   Ory session, live owner/admin role, assertion signature, exact issuer, workspace and
   origin, then signs a <= 5 minute `nexus-pairing-grant` bound to `sub`, `aud=serverId`,
   `workspace`, `pairing`, `product`, scoped permissions and `cnf.jkt` (the browser key).
3. The browser calls the Agent Server `/v1/pairing/complete` with the grant and a DPoP
   proof including `ath`. The Agent Server verifies the Cloud signature with its pinned
   Cloud keys, checks the claim bindings, consumes the code, records the individual
   non-admin principal for the Cloud subject and returns a signed pairing receipt.
4. The browser sends the receipt to Cloud `.../pairing/finalize`. Cloud verifies the
   receipt with the pinned server key, consumes the pending pairing once and creates or
   updates the paired host record. Re-pairing an endpoint updates the existing link id
   and revokes any previously active local pairing for the same issuer/workspace/tenant.

### Remote gateway flow

Used for public HTTPS Agent Servers:

1. The browser submits the URL and code to Cloud `.../pairing/start` with
   `routingMode: "proxy"`.
2. Cloud verifies the Ory session and live owner/admin role, then calls the Agent
   Server `/v1/pairing/inspect` and `/v1/pairing/complete` itself using its own
   short-lived gateway DPoP key bound to the grant (`cnf.jkt`).
3. Cloud verifies the signed pairing receipt and saves the paired host. No static
   credential is stored. The browser never needs direct network access to the remote
   server.

### Token issuance and use

Direct browser clients renew tokens through
`POST /api/v1/workspaces/:workspaceId/hosts/:hostId/pairing/token` with a DPoP proof
over the Cloud request. Cloud re-reads live workspace membership and role before signing
a `nexus-delegated-access` token of at most 300 seconds.

Direct requests carry `Authorization: DPoP <token>` and a fresh `DPoP` proof containing
`htm`, `htu`, `iat`, `jti` and `ath`. The Agent Server verifies:

- Cloud JWT signature (with issuer/audience checks), issuer equals the paired Cloud
  issuer, audience equals the server's own persistent `serverId`, workspace, pairing,
  product, lifetime <= 300 seconds and permissions within the local ceiling.
- DPoP proof type/algorithm, public EC P-256 key, `cnf.jkt` thumbprint match, method,
  exact configured server origin + path, `ath`, `iat` skew (60 seconds), `jti` length and
  single-use replay protection persisted in `nexus_dpop_replays`.
- The pairing is still active and the individual Cloud subject identity is active.
- Every request maps the Cloud subject to its own non-admin local principal
  (`role = "user"`) with grants equal to the intersection of the token permissions and
  the server-approved ceiling. A paired user is never mapped to a shared server admin.

Proxy requests mint a new per-user delegated token on every request after re-reading
live membership/role; Cloud sends `Authorization: DPoP <token>` plus a proof signed by
its gateway key. No shared server credential is stored or forwarded.

### Local permission and stream enforcement

Paired tokens are checked against a route permission boundary for `/v1` and the
remaining `/ui` SSE protocol endpoints (activity, run events, timelines and evaluation
run events). Local administration routes (API keys, users, enterprise providers,
operator grants, template references, private connectors, webhook management, outbox
and release policies) remain denied to paired tokens even if the Cloud role is
owner/admin. Paired tokens may read approval policies for the Approvals screen;
approval policy writes remain local-administrator only. Provider connection
mutations require `providers:manage`; web search settings, credential and test
routes require `web_search:manage`; MCP connection and application
administration require `tools:write`. Those grants are
issued only to Cloud owners/admins and only within the host ceiling, and the paired UI
uses the returned capabilities instead of a local admin role. Streams re-check the
pairing active state and token expiry on their refresh loop and close with
`authorization_lost` when revoked or expired. The local permission ceiling always wins
over the Cloud workspace role: members receive only the read/invoke subset; owner/admin
roles receive only the approved ceiling.

## Claims

| Token | Type / token_use | Lifetime | Key claims |
| --- | --- | --- | --- |
| Pairing grant | `nexus-pairing-grant` | <= 300 s | `aud=serverId`, `workspace`, `pairing`, `product=nexus`, `sub`, `permissions`, `cnf.jkt`, `jti` |
| Pairing info | JWS, type claim `nexus-pairing-info` | <= code expiry | `iss/aud`, `pairingId`, `serverId`, `serverOrigin`, `cloudIssuer`, `cloudWorkspaceId`, `permissionCeiling`, `codeExpiresAt` |
| Pairing receipt | JWS, type claim `nexus-pairing-receipt` | <= 10 min | Matching pairing/server/issuer/workspace/origin, `grantJti`, `permissionCeiling`, `permissions` |
| Delegated access | `nexus-delegated-access` | <= 300 s | `aud=serverId`, `sub`, `workspace`, `pairing`, `product=nexus`, `permissions`, `channel`, `cnf.jkt`, `jti` |
| Revocation grant | `nexus-pairing-revoke` | <= 300 s | `aud=serverId`, `sub`, `workspace`, `pairing`, `cnf.jkt` |

## Browser persistence and upgrade safety

- The old `kasitek-cloud:direct-credentials` localStorage key is purged on module load,
  sign-out, account change, workspace switch and disconnect. Raw server keys, access
  tokens, refresh tokens and ID tokens are never written to localStorage or
  sessionStorage.
- DPoP private keys are generated with `extractable: false` and exist only in page
  memory. Short-lived access tokens are cached in memory and renewed through the
  HttpOnly Cloud session cookie. A same-tab reload or re-login creates a fresh key and
  renews a token; no credential needs to be persisted.
- Sign-out and workspace switch clear in-memory tokens and keys. Cloud sign-in expiry
  (`CLOUD_SESSION_EXPIRED`) preserves existing paired access: the web client re-checks
  `/api/v1/session` and routes to sign-in with the current path as `returnTo`, then
  resumes the same connection without re-pairing. Only a confirmed Agent Server pairing
  rejection clears that connection's in-memory access and shows the recovery panel with
  a Re-pair action.

## Disconnect, revocation, rotation, renewal and offline behavior

- **Browser renewal recovery**: simultaneous requests share one token renewal per
  connection. A late rejection of an older token retries once using the renewed
  session. Network, rate-limit and server failures remain retryable errors rather
  than becoming sign-out responses. Cloud login expiry is reported separately as
  `CLOUD_SESSION_EXPIRED`, preserves the pairing, and revalidates the Cloud session
  before routing to sign-in with the current workspace path.

- **Disconnect direct link**: Cloud issues a short-lived DPoP-bound revocation grant
  to the owner/admin browser; the browser calls the Agent Server `/v1/pairing/revoke`;
  Cloud then removes the link. If the local server is unreachable, the UI fails closed
  and does not claim the server pairing was revoked; the administrator can revoke it
  with `pnpm pairing revoke <id>`.
- **Disconnect proxy link**: Cloud signs a revocation grant with its gateway key and
  calls the remote `/v1/pairing/revoke` while deleting the link. If the remote server is
  unreachable, Cloud still removes the link (no new tokens can be issued); existing
  tokens expire within five minutes and the server admin can revoke the pairing locally.
- **Server-side revoke**: An Agent Server admin can revoke any pairing immediately
  (`POST /v1/pairing/:id/revoke` or CLI); existing tokens and open streams stop within
  the next stream refresh (<= ~0.5 s) or immediately on the next request.
- **Managed search provisioning**: When Cloud search is configured and the
  workspace has paid or grace access, proxy pairing best-effort provisions the
  Agent Server's managed `remote` web search with a scoped workspace grant when
  the host ceiling includes `web_search:manage`. Cloud can rotate or revoke that
  host credential through `/hosts/:hostId/managed-search`; the grant is bound to
  the workspace and the upstream search provider key never reaches the Agent
  Server or browser. Explicit BYOK search credentials and selections are
  preserved. Direct paired hosts use the same grant and paired transport from
  hosted Nexus.
- **Rotation**: New pairing codes for the same local tenant/Cloud issuer/workspace
  atomically revoke the old active local pairing when the new one completes. Cloud
  re-pairing updates the existing link id. Agent Server identity signing keys can be
  rotated with `pnpm pairing rotate-key` without breaking active Cloud tokens. Cloud
  signing keys rotate by publishing the new key in `CLOUD_TOKEN_SIGNING_KEY` and
  keeping previous public keys in `CLOUD_TOKEN_PREVIOUS_PUBLIC_KEYS`; Agent Servers
  refresh JWKS on an unknown `kid`.
- **Offline**: A direct Agent Server that is temporarily unreachable shows an offline
  state and recovers after restart with the durable pairing (server identity persists
  in Postgres). An offline Agent Server cannot verify tokens issued while it was down
  until it returns; no offline token cache is written in the browser.

## Legacy links and migration

Cloud schema migration `004_host_pairing.sql` adds pairing columns and pending-pairing
state, clears `credential_ciphertext` for every existing external link, marks legacy
links `pairing_status = 'unpaired'` and `status = 'disabled'`, and preserves host ids,
names, endpoints and connection selections. The Cloud API rejects `/hosts/test` and
`/hosts/external` with `410 PAIRING_REQUIRED`, ignores stored credentials, and returns
`409 HOST_REPAIR_REQUIRED` for proxy/check/agents operations on unpaired links. The UI
shows **Re-pair required** and links to the pairing flow prefilled with the existing
endpoint and name; completing a new pairing updates the same Cloud link id. The legacy
`hosts/credentials.ts` module was removed.

Apply Cloud migration `005_browser_proof_replay.sql` before starting the API.
All instances share a short-lived record of the digest of each browser key
thumbprint and proof ID. Only the first request using that proof can succeed.
Local links also require the saved device identifier for token renewal, pairing
details and revocation. The identifier is a visibility filter. Authentication
still requires a valid session and current workspace membership.

Agent Server migration `0069_nexus_pairing.sql` adds `nexus_server_identity`,
`nexus_pairings`, `nexus_pairing_identities` and `nexus_dpop_replays`. It does not
alter standalone API keys, UI sessions or embedded browser sessions.

## Configuration

Cloud API:

- `CLOUD_PUBLIC_URL`: exact public HTTPS origin used as token `iss` and in discovery.
- `CLOUD_TOKEN_SIGNING_KEY`: private ES256 JWK JSON for durable Cloud token signing.
  Required in production; development/test generates an ephemeral key when omitted.
- `CLOUD_TOKEN_PREVIOUS_PUBLIC_KEYS`: optional JSON array of previous public JWKs to
  publish during Cloud key rotation.
- `CLOUD_ORY_*` and `CLOUD_SESSION_SECRET`: unchanged shared KasiTek Ory login.

Agent Server:

- `PUBLIC_BASE_URL`: exact public origin for pairing (validated against `serverUrl`);
  HTTPS, or HTTP on loopback for local development.
- `SECRETS_KEY`: encrypts the persistent Agent Server signing key at rest (and other
  existing secrets).
- `CORS_ALLOWED_ORIGINS`: must include the hosted Nexus frontend origin for
  browser-direct pairing and DPoP requests. The server permits the `dpop` header.

## Verification

- Cloud API: `pnpm --filter @kasitek/cloud-api test` (pairing grants, DPoP proof
  validation, issuer/workspace/ceiling/origin checks, forged/expired assertions,
  single-use finalize, live membership/role changes, proxy per-user DPoP, revocation,
  legacy link rejection).
- Cloud Postgres migration/store:
  `CLOUD_PAIRING_TEST_DATABASE_URL=<dedicated-db> pnpm --filter @kasitek/cloud-api test`
  exercises `tests/pairing.postgres.test.ts` (first four schema files, legacy host
  cleanup, pending pairing single-use, membership roles).
- Agent Server: `DATABASE_URL=<dedicated-test-db> pnpm vitest run test/nexus-pairing.test.ts`
  (admin CLI/API, signed inspect/receipt, wrong issuer/audience/workspace/ceiling,
  forged/expired tokens, DPoP replay/URI/method/ath/iat, individual identities,
  admin route denial, stream auth/reauthorization, Cloud JWKS key rotation, local
  re-pair rotation, server key rotation, Cloud revocation grant replay).
- Browser integration (real local Cloud, two real Agent Servers, two Postgres
  databases, HTTPS gateway fixture, test OIDC provider, Chromium):
  `PAIRING_E2E_PG_ADMIN_URL=<postgres-admin-url> pnpm --filter @kasitek/cloud-web test:browser`
  covers OIDC sign-in, legacy storage purge, direct and proxy connect, DPoP-only
  requests, same-tab reload, logout/login, offline/restart, server-side revocation,
  re-pair rotation, disconnect on both sides, and secret-free browser storage.
- Web unit tests: `pnpm --filter @kasitek/cloud-web test` cover non-extractable keys,
  DPoP proof claims/verification, token renewal in memory, legacy purge and categories.

## Release record

```text
Change: Secure durable Nexus Agent Server pairing replaces static Agent Server credentials.
Owner: Platform engineering.
Risk: high (authentication boundary and credential removal).
Affected services and user surfaces: Cloud API, Nexus web client, Agent Server API/CLI/migrations, Postgres cloud control schema.
Platform release version or release ID: not set by this change; commit/migration ids are the identifiers.
Cloud migrations 004_host_pairing.sql and 005_browser_proof_replay.sql add pairing, remove legacy credentials and prevent proof reuse. Agent Server migration 0069_nexus_pairing.sql adds pairing support. The new pairing, token and revocation routes replace /hosts/test and /hosts/external, which return 410.
Feature flag or rollout method: no flag; deploy migration first, then Cloud API and Agent Server, then web. Legacy links remain visible in Re-pair required state.
Analytics events and success metrics: audit events host.pairing_started, host.paired, host.repaired, host.token_issued, host.disconnected, host.deleted and Agent Server nexus.pairing.* audit rows. Success is a completed pairing, token renewal, and zero stored host credentials.
Logs, metrics, dashboards, and alerts: existing structured request logs and Cloud/Agent audit tables; tokens, codes and keys are never logged. No new dashboards; watch 401/403 pairing error codes and pairing failures. Redaction evidence is covered by unit and browser storage assertions.
User, API, internal, and operational documentation: products/cloud/docs/secure-server-pairing.md, products/cloud/README.md, products/cloud/docs/architecture/control-plane.md, products/cloud/api/.env.example, agents/docs/operations/secure-pairing.md, agents/.env.example, products/growth/docs/internal/architecture/nexus-server-pairing.md.
Validation evidence: Cloud API tests, Postgres pairing test, Agent Server nexus-pairing tests, Cloud web unit tests, and the real browser integration test listed above.
Rollback or disable plan: roll back web and Cloud/Agent Server code together; keep the additive tables. Legacy credential columns are cleared, so rolling back to static-credential Cloud code requires re-issuing credentials explicitly; do not restore legacy links silently. Short-lived Cloud tokens expire within five minutes; revoke pairings with the CLI for immediate cutoff.
Post-release review date: 2027-01-21 (or before production promotion).
```

## Known limits

- The Cloud Ory session cookie is a signed, HttpOnly cookie with a 7-day inactivity
  expiry and a 30-day cap from login. Active sessions renew on authenticated requests
  without moving the original login timestamp; logout clears it in the browser and
  pairing renewal checks live membership/role, but a previously captured session cookie
  is not individually denylisted. Pairing tokens are still limited to five minutes and
  Agent Server-side revocation is immediate.
- Direct disconnect requires the local Agent Server to be reachable for two-sided
  revocation; otherwise use `pnpm pairing revoke` on the server (the UI fails closed).
- No invitation/membership management UI was added; live membership/role behavior was
  verified through the store/API tests and browser flow for the authenticated owner.
