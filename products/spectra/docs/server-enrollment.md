---
owner: platform-engineering
status: current
last_reviewed: 2026-12-27
---

# Spectra server and private-runner enrollment

Spectra supports cloud-initiated enrollment for self-hosted `evals serve` servers
(browser-direct DPoP) and tightened short-lived enrollment for private runners. Legacy
`spc_...` pairing codes, saved connections, reconnect, disconnect, and dual-side
partial-revocation reporting remain supported.

## Evaluation server enrollment

Open **Servers -> Connect server** (`/servers`) to choose:

- **Setup command** (default): creates a 5-minute single-use `spe_...` token (only its
  SHA-256 hash is persisted in `spectra.server_enrollments`) and shows protected env,
  CLI, and Docker commands using `EVALS_ENROLL_TOKEN` and `--token-stdin`:
  - `evals pairing enroll --issuer <issuer> [--server-url <url>] --token-stdin`
  - `docker run --rm -i -v "$PWD/spectra-workspace:/data" ghcr.io/kasitek/evals:latest pairing enroll --issuer <issuer> [--server-url <url>] --data-dir /data --token-stdin`
- **Existing server**: probes `GET <serverUrl>/api/pairing/identity` directly from the
  browser (including uninitialized `evals serve` servers returning `serverId: null`
  with `enrollmentSupported: true`), displays reported capabilities, and generates a
  bound setup command (or guides older servers to **Pairing code**).
- **Pairing code**: preserves the existing `spc_...` workflow for older servers.

Local CLI approval links open `/servers?enrollment=<enrollmentId>` without any secret
in the URL. Polling runs every 2 seconds while the modal is open and active, and stops
immediately on `connected`, `cancelled`, `expired`, 4xx errors, modal close, or unmount.

### API endpoints and migration

- Discovery (`GET /.well-known/spectra-server-pairing` and `GET /api/pairing/config`)
  advertises `product: "spectra"`, `enrollment_protocol_version: "1.0"`,
  `enrollment_inspect_url` (`/api/server-enrollments/inspect`),
  `enrollment_claim_url` (`/api/server-enrollments/claim`), and
  `enrollment_token_ttl_seconds: 300`.
- Server-to-server routes (no browser `Origin` required):
  - `POST /api/server-enrollments/inspect` — returns workspace, requested permissions,
    and non-secret `approvalUrl`.
  - `POST /api/server-enrollments/claim` — verifies ES256 `spectra-enrollment-claim+jwt`
    and atomically transitions `pending -> awaiting_confirmation` (idempotent for the
    same `server_id`, `key_thumbprint`, and `server_url`; `409 ENROLLMENT_ALREADY_CLAIMED`
    on competing claims).
- Workspace routes (`editor`/`owner` role minimum; viewers/runners/outsiders rejected):
  - `POST /api/workspaces/:workspaceId/server-enrollments`
  - `GET /api/workspaces/:workspaceId/server-enrollments/:enrollmentId`
  - `POST /api/workspaces/:workspaceId/server-enrollments/:enrollmentId/confirm`
    (verifies browser DPoP proof, intersects `approvedPermissions` with current role
    ceiling, creates a linked `ServerPairingRecord`, and returns a short-lived ES256
    `pairingToken` containing `enrollment_id` and `product: "spectra"`).
  - `POST /api/workspaces/:workspaceId/server-enrollments/:enrollmentId/cancel`
- `POST /api/workspaces/:workspaceId/server-pairings/:pairingId/confirm` transitions any
  linked enrollment to `connected` when the evaluation server receipt is verified.
- Migration `008_server_enrollments.sql` adds `spectra.server_enrollments` with
  `CHECK (product = 'spectra')` and unique `token_hash`.

## Private runners

- Default and maximum runner pairing token TTL is **300 seconds** (5 minutes).
- `POST /api/runners/register` consumes runner pairing tokens atomically via
  `consumePairingReplay` (`runner-pairing:<workspaceId>:<runnerId>`) so reused or
  competing registrations fail closed. Outbound polling transport, durable runner
  identity, and rotating grant tokens are unchanged.
- `api/src/private-runner.ts` supports reading pairing tokens via
  `SPECTRA_RUNNER_PAIRING_TOKEN` or stdin (`tokenStdin`/`stdin`) without echoing tokens
  in errors. Note: `private-runner.ts` is currently a programmatic helper;
  `@kasitek/spectra-api/package.json` does not yet ship a standalone `runner` CLI script
  binary referenced by the UI setup snippet.
- `Connections.tsx` emits protected env + `--token-stdin` CLI and Docker commands and
  stops polling once a runner reaches `active`, `revoked`, or pairing expiry.

## Rollout and rollback

1. Apply `008_server_enrollments.sql` and deploy updated Spectra API first.
2. Deploy updated `evals` servers (legacy `spc_...` pairing codes and existing saved
   connections remain active).
3. Deploy updated Spectra web UI.
4. Rollback: disable new enrollment routes/UI while retaining additive tables and
   active connections; revoke individual pairings or runners for immediate cutoff.
