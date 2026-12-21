---
id: spectra-server-pairing
title: Spectra Standalone Server Pairing
sidebar_position: 15
owner: engineering
last_reviewed: 2026-12-21
---

# Spectra standalone server pairing

Standalone Spectra (`evals serve`) pairs with the hosted Spectra web console through an
admin-approved one-time code. The browser no longer accepts or persists a static evaluation-server
API token. Standalone SDK and CLI clients keep `EVALS_API_TOKEN` / `EVALS_UI_TOKEN` bearer auth.

## Boundary

Spectra API (`products/spectra/api`) authenticates the user with the existing Ory session and
re-checks current workspace membership and role on every pairing confirmation and access-token
issuance. The Spectra pairing issuer is an independent ES256 service key, served through
`/.well-known/spectra-server-pairing` and its same-origin JWKS, proxied by the Spectra web
nginx/Vite configuration. The evaluation server pins the admin-approved issuer URL, workspace id,
server URL and local permission ceiling; it never trusts issuer, audience or server identity
supplied only by the browser.

The evaluation server keeps its ES256 server identity private key locally under
`.runtime/pairing/state.json` (mode 0600). Spectra stores only the evaluation server public JWK,
the browser DPoP public JWK, non-secret metadata, permission ceilings, public identity mappings and
audit events. No raw access tokens, pairing codes, browser private keys or evaluation-server
private keys are stored by Spectra or in browser storage.

## Protocol and tokens

- Admin: `evals pairing init --issuer <url> --workspace <id> --permissions read,run[,write,manage]`
  creates an expiring one-time code (hash stored locally), optionally pinned with `--server-url` or
  `EVALS_PUBLIC_URL`. `pairing status|revoke|revoke-code|rotate-key` manage it.
- Browser pairing: capabilities -> evaluation server pairing context (code + admin bindings) ->
  Spectra API creates a pending pairing with a `<= 300s` ES256 pairing token bound to `iss`, `aud`
  (`[serverId, serverUrl]`), subject/Ory identity, workspace, product `spectra`, pairing id,
  server id/url/key thumbprint, challenge, code binding, permissions and DPoP `cnf` (`jkt`/`jwk`).
- Claim: browser submits the pairing token with an RFC 9449 DPoP proof (`htm`, `htu`, `iat`,
  `jti`, `ath`) and code to the evaluation server. The server verifies the pinned issuer/JWKS,
  exact claims, DPoP key and replay/code guards, intersects permissions with its admin ceiling,
  consumes the code and returns a short-lived server-signed receipt. Spectra confirms the receipt
  using the registered server public key and exact pending bindings.
- Direct tokens: browser requests `POST /api/workspaces/:ws/server-pairings/:id/token` with a
  DPoP proof signed by its non-extractable IndexedDB P-256 key. Spectra re-verifies Ory and current
  workspace role, intersects the stored local ceiling with current role permissions
  (`viewer=read`, `runner=read,run`, `editor=read,run,write`, `owner=all`), and issues a `<= 300s`
  ES256 access token (`token_use: access`) bound to pairing/server/url/key thumbprint/workspace/
  individual identity and DPoP `cnf.jkt`. Default TTL is 120s
  (`SPECTRA_PAIRING_ACCESS_TTL_SECONDS`, max 300).
- Direct requests: `Authorization: DPoP <accessToken>` plus a per-request DPoP proof. The
  evaluation server checks issuer/JWKS, audience/server/workspace/identity, local permission
  ceiling and route permission (`read < run < write < manage`; unknown routes fail closed),
  DPoP proof signature/key/method/URI/`ath`/`iat`/single-use `jti`, and individual identity.
- Replay guards are persisted (evaluation-server pairing state and Spectra
  `pairing_replay_guards` table). Pairing code guessing is rate-limited per server/client.

## Browser state, renewal and revocation

- localStorage keeps only whitelisted non-secret pairing metadata under `spectra.pairings.v1`
  and a non-secret active pointer under `spectra.activePairing.v1`. Legacy
  `spectra.directConnections.v1`/`spectra.activeDirect.v1` metadata is purged on load and users
  re-pair. DPoP keys are non-extractable CryptoKeys in IndexedDB `spectra.dpop.v1`; orphaned keys
  are pruned. Access tokens stay in module memory.
- Refresh, reload, and sign-in recovery renew tokens through the Spectra session without pasting
  a code or key. Logout, workspace switch, server switch, disconnect and revocation clear memory
  and active pointers. Manual Disconnect keeps saved pairing metadata/key for reconnect; manual
  Revoke pairing calls both evaluation-server `/api/pairing/revoke` and Spectra revoke, then
  removes local metadata/key.
- Admin `evals pairing revoke` rejects the next request immediately; the browser clears state/key
  and best-effort revokes the Spectra record. Re-pairing with a new admin code for the same member
  and server replaces a stale active record so local admin revocation works offline.
- Browser key rotation uses both old-key and new-key DPoP proofs at Spectra
  `rotate-key`. Evaluation server `evals pairing rotate-key` creates a signed rotation-proof chain;
  the next `PAIRING_SERVER_KEY_ROTATED` response lets the browser update the Spectra public key
  via `rotate-server-key` and retry with a fresh token. Spectra issuer keys can be rotated with an
  overlapping JWKS (`SPECTRA_PAIRING_PRIVATE_JWKS` or service key rotation; old public keys remain
  published).
- Reverse proxy access uses the same origin/path pinning: the Spectra web proxy forwards
  `/.well-known/spectra-server-pairing`; evaluation servers behind a path prefix pin
  `EVALS_PUBLIC_URL`/`--server-url` (or explicitly set `EVALS_TRUST_PROXY=1`).

## Configuration and migration

- Spectra API: `SPECTRA_PAIRING_ISSUER` (public frontend/API origin; HTTPS in production),
  `SPECTRA_PAIRING_ACCESS_TTL_SECONDS`, `SPECTRA_PAIRING_PRIVATE_JWKS`, `SPECTRA_SECRET_KEY`.
- Spectra web: proxy `/.well-known/spectra-server-pairing` added to Vite and nginx templates;
  direct-mode UI uses pairing code, connection details expose permission ceiling and rotation/
  revoke controls.
- Evaluation server: `EVALS_CORS_ORIGINS`, `EVALS_PUBLIC_URL`, `EVALS_TRUST_PROXY`,
  `EVALS_REQUIRE_PAIRING`, static `EVALS_API_TOKEN` preserved for SDK/CLI.
- Migration `products/spectra/api/schema/006_server_pairings.sql` adds `server_pairings`,
  `pairing_replay_guards` and `pairing_signing_keys` with `IF NOT EXISTS`; additive and
  expand-only. Rollback disables pairing UI/routes/deployment and leaves additive tables/audit
  records in place; evaluation-server pairing state is local `.runtime/pairing/` and can be
  revoked/removed without touching standalone static API-key auth.

## Verification and release record

- Evals: `packages/server/test/pairing.test.mjs`, `packages/cli/test/pairing-cli.test.ts`,
  `docs/server-pairing.md`; real rehearsal `scripts/rehearse-pairing.mjs` writes
  `evidence/server-pairing/verification.json` (isolated Spectra Postgres, real `evals serve`,
  Chromium: pairing, wrong code/workspace, run, reload, 30s token renewal, server/browser key
  rotation, logout/login reconnect, admin revocation, read-only ceiling, dual-side revocation).
- Spectra: `products/spectra/api/tests/pairing.test.ts`, `pairing-ory.test.ts`,
  `pairing-postgres.test.ts`; `products/spectra/web/tests/direct.test.ts`, `workflow.test.ts` and
  Playwright direct/switch/https/accessibility/rehearsal/upgrade suites.
- **Change:** security-boundary replacement of browser static console server credentials with
  server pairing and DPoP tokens. **Risk:** high. **Analytics:** not applicable. **Logs/audit:**
  Spectra audit actions `server_pairing.requested|activated|token_issued|revoked|replaced|*key_rotated`;
  evaluation-server state tracks pairing status/last-used without secrets; no tokens/codes/private
  keys are logged. **Docs:** this file, evals `docs/server-pairing.md` and README/architecture/
  contracts, Spectra env examples. **Rollout:** additive migration, deploy API + web proxy +
  client together, pairing opt-in per admin code; legacy browser metadata purged requiring
  re-pair. **Validation:** commands above plus real rehearsal evidence. **Rollback:** disable
  pairing issuance, revoke active pairings on both sides; standalone SDK auth unaffected.
  **Post-release review:** follow up on staged deployment adoption/revocation logs.
