---
id: nexus-server-pairing
title: Nexus server pairing
sidebar_position: 14
owner: platform-engineering
last_reviewed: 2026-12-21
---

# Nexus server pairing

Nexus (Cloud control plane in `products/cloud`) connects to self-hosted Agent Servers
(Kasitek-Labs/agents) through durable pairing and short-lived delegated access instead
of static Agent Server API keys. This page records the current architecture, security
boundaries, migration behavior, verification and release decisions. The detailed
protocol and claim tables live in `products/cloud/docs/secure-server-pairing.md`, and
the Agent Server operator guide lives in the Agents repository at
`docs/operations/secure-pairing.md`.

## Current behavior

- An Agent Server administrator creates a 256-bit single-use code with
  `pnpm pairing create` (or `POST /v1/pairing/requests` with an administrator API key).
  The approval binds the exact Cloud issuer, Cloud workspace, server public origin,
  product `nexus`, local permission ceiling and a TTL of at most 300 seconds. Codes are
  stored only as SHA-256 hashes and consumed atomically.
- The Agent Server persists an ES256 server identity (`nexus_server_identity`), signs
  `nexus-pairing-info` / `nexus-pairing-receipt` assertions, and pins Cloud JWKS
  (`/.well-known/nexus/jwks.json`) with refresh on an unknown `kid`.
- Local and private-network servers use browser-direct exchange and requests. Remote
  public HTTPS servers exchange and proxy through the authenticated Cloud gateway.
- Cloud verifies the shared KasiTek Ory session and live workspace membership/role
  before every pairing/token issuance. Only owner/admin may pair or disconnect; any
  live member may receive a token scoped to the intersection of their role permissions
  and the server's approved permission ceiling.
- Cloud signs short-lived (<= 300 s) ES256 tokens: pairing grants, delegated access and
  revocation grants. Access tokens are DPoP-bound (`cnf.jkt`) with `sub`, `workspace`,
  `aud=serverId`, `pairing`, `product=nexus`, permissions, `channel` and `jti`.
- Direct browsers generate a non-extractable ECDSA P-256 key in page memory and send a
  per-request RFC 9449 DPoP proof (`htm`, `htu`, `iat`, `jti`, `ath`). The Agent Server
  verifies the proof, enforces a 60-second skew and stores used `jti` values in
  `nexus_dpop_replays` to reject replay.
- Every Cloud subject maps to its own non-admin local principal (`role = "user"`) with
  grants limited to the local ceiling. Server-admin routes are denied to paired tokens,
  and `/v1` plus `/ui` SSE protocol endpoints enforce permission gates; streams recheck
  pairing/identity/token expiry and close with `authorization_lost` when revoked.
- Proxy requests mint a per-user delegated token on every request and send it with
  Cloud's gateway DPoP proof. Cloud does not store a permanent Agent Server API key for
  a paired connection.
- Browser storage never contains raw server keys or access/refresh/ID tokens. The legacy
  `kasitek-cloud:direct-credentials` localStorage key is purged on module load, logout,
  account change, workspace switch and disconnect. Short-lived access tokens and DPoP
  keys stay in memory; reload and re-login renew from the HttpOnly Cloud session cookie.
- Disconnect/revoke covers both sides when reachable: Cloud issues a DPoP-bound
  revocation grant, calls `/v1/pairing/revoke` on the Agent Server (direct through the
  browser or proxy through Cloud), then removes the Cloud link. Local admin
  `pnpm pairing revoke <id>` revokes immediately. Re-pairing the same workspace/local
  tenant completes a new pairing, revokes the old active local pairing and updates the
  existing Cloud link id. Server identity key rotation and Cloud JWKS key rotation are
  supported.

## Schemas and APIs

- Cloud migration `004_host_pairing.sql`: adds pairing columns to `hosts`
  (`pairing_id`, `pairing_status`, `server_id`, `server_origin`, `server_public_jwk`,
  `permission_ceiling`, `cloud_issuer`), creates `pending_pairings`, clears
  `credential_ciphertext` for external links, marks legacy links `unpaired`/`disabled`
  while preserving ids/names/endpoints/selections, and adds a uniqueness guard.
- Cloud migration `005_browser_proof_replay.sql` adds a shared replay table.
  All Cloud API instances must use the same database to enforce single use.
- Agent migration `0069_nexus_pairing.sql`: `nexus_server_identity`, `nexus_pairings`,
  `nexus_pairing_identities`, `nexus_dpop_replays`.
- Cloud endpoints: `/.well-known/nexus/jwks.json`,
  `/.well-known/nexus/configuration`,
  `POST /api/v1/workspaces/:workspaceId/hosts/pairing/start`,
  `POST .../hosts/pairing/finalize`,
  `POST .../hosts/:hostId/pairing/token`,
  `POST .../hosts/:hostId/revoke-token`,
  `GET .../hosts/:hostId/pairing`.
  Legacy `/hosts/test` and `/hosts/external` return `410 PAIRING_REQUIRED`;
  unpaired hosts return `409 HOST_REPAIR_REQUIRED` for check/agents/proxy.
- Agent Server endpoints: `POST/GET /v1/pairing/requests|/v1/pairing`,
  `POST /v1/pairing/:pairingId/revoke`, `POST /v1/pairing/key/rotate`,
  `POST /v1/pairing/inspect`, `POST /v1/pairing/complete`,
  `POST /v1/pairing/revoke`, and `pnpm pairing`.
- Standalone Agent Server SDK Bearer keys, UI session login keys and embedded browser
  sessions are unchanged.

## Configuration

Cloud: `CLOUD_PUBLIC_URL` (token issuer), `CLOUD_TOKEN_SIGNING_KEY` (ES256 private JWK
JSON, required in production), optional `CLOUD_TOKEN_PREVIOUS_PUBLIC_KEYS`, existing
`CLOUD_ORY_*` and `CLOUD_SESSION_SECRET`. `CLOUD_SECRET_KEY` no longer encrypts host
credentials.

Agent Server: `PUBLIC_BASE_URL` (exact server origin), `SECRETS_KEY` (encrypts the
persistent signing key), `CORS_ALLOWED_ORIGINS` (hosted Nexus frontend origin; `dpop`
header allowed).

## Verification evidence

- `pnpm --filter @kasitek/cloud-api test`: unit/integration coverage for pairing
  grants, DPoP proof validation, wrong workspace/issuer/audience/ceiling, forged or
  expired assertions/tokens, single-use finalize, live membership/role changes, proxy
  per-user DPoP tokens, two-sided revocation and legacy flow rejection. Passed locally
  (24+ tests; one Postgres-gated test skipped without env).
- `CLOUD_PAIRING_TEST_DATABASE_URL=<dedicated-db> pnpm --filter @kasitek/cloud-api test`:
  `tests/pairing.postgres.test.ts` verifies the 004 migration clears legacy credentials,
  preserves link ids/selections and stores paired/pending/membership state. Passed
  against a disposable local PostgreSQL 18 database.
- `DATABASE_URL=<dedicated-test-db> pnpm vitest run test/nexus-pairing.test.ts`
  (Agents): 7 tests passed covering CLI/admin API, signed assertions, wrong
  issuer/audience/workspace/ceiling, forged/expired/replayed tokens and proofs,
  individual identities, admin route denial, SSE stream authorization refresh and
  close on revoke, Cloud JWKS rotation, local re-pair rotation, server key rotation and
  Cloud-signed revocation.
- `pnpm --filter @kasitek/cloud-web test`: 28 tests passed covering non-extractable
  browser keys, DPoP proof contents/signature, in-memory token renewal, legacy purge
  and routing/verification categories.
- Real browser integration (`PAIRING_E2E_PG_ADMIN_URL=<postgres-admin-url> pnpm
  --filter @kasitek/cloud-web test:browser`): Chromium against real Cloud API and web
  processes, two real Agent Server processes, three isolated Postgres databases, a
  test OIDC provider and a local HTTPS gateway fixture. Passed all 8 steps: OIDC
  sign-in with legacy storage purge; direct pairing and DPoP-only direct requests;
  same-tab reload renewal; logout/returning sign-in; offline/restart recovery;
  server-side revocation recovery and re-pair rotation; remote HTTPS gateway pairing
  with per-user DPoP proxy tokens; two-sided disconnect and secret-free storage.

## Release record

```text
Change: Secure Nexus Agent Server pairing replaces console static credentials.
Owner: Platform engineering.
Risk: high — authentication boundary change and credential removal.
Affected services and user surfaces: Nexus Cloud API/web, Agent Server API/CLI/migrations, Postgres schemas cloud_control and Agents.
Platform release version or release ID: recorded by the release tag/commit after the change; no release tag created here.
Apply Cloud migrations 004_host_pairing.sql and 005_browser_proof_replay.sql and Agents migration 0069_nexus_pairing.sql. The new pairing, token and revocation endpoints replace legacy credential endpoints, which return 410.
Feature flag or rollout method: no feature flag. Apply migrations first, deploy Cloud API and Agent Server together, then web. Legacy links show Re-pair required and keep ids/selections.
Analytics events and success metrics: Cloud audit events host.pairing_started, host.paired, host.repaired, host.token_issued, host.disconnected, host.deleted; Agent audit nexus.pairing.created/completed/revoked and nexus.server_key.rotated. Success: pairing completes, renewal succeeds, zero stored host credentials.
Logs, metrics, dashboards, and alerts: existing structured request logs and audit tables; no codes, keys or tokens logged. Watch 401/403 pairing error codes and refresh failures. No new dashboards required.
User, API, internal, and operational documentation: products/cloud/docs/secure-server-pairing.md, products/cloud/docs/architecture/control-plane.md, products/cloud/README.md, products/cloud/api/.env.example, agents/docs/operations/secure-pairing.md, agents/docs/architecture/security.md, agents/.env.example, agents/README.md, agents/CHANGELOG.md, products/growth/docs/internal/architecture/nexus-server-pairing.md.
Validation evidence: listed above; passed locally on 2026-12-21.
Rollback or disable plan: roll back web and API/server code together, keeping additive tables. Legacy credential columns were cleared, so rolling back to static-credential behaviour requires explicit re-issuance; do not silently restore old keys. Revoke pairings with pnpm pairing revoke for immediate cutoff; 5-minute tokens expire quickly.
Post-release review date: 2027-01-21.
```

## Known gaps

- Cloud's existing Ory session cookie is stateless signed HttpOnly with a fixed expiry;
  logout clears it in the browser, and pairing renewal verifies live membership/role,
  but an individually captured Cloud session cookie is not denylisted. Pairing tokens
  remain <= 5 minutes and Agent Server revocation is immediate.
- Direct disconnect fails closed if the local Agent Server is unreachable; the UI does
  not claim revocation and the admin must run `pnpm pairing revoke`.
- Proxy disconnect removes the Cloud link even if the remote Agent Server is
  unreachable; existing tokens expire within five minutes and the server admin can
  revoke locally.
- No membership invitation/management UI was added; live membership/role checks are
  exercised through store/API tests.
- Local documentation verification is run after the doc change as part of handoff
  evidence.
