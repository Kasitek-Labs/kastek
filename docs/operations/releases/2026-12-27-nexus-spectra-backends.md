# Nexus and Spectra production backend release · 2026-12-27

This record covers the production backend deployment that unblocked the Nexus and Spectra Vercel
frontends. The frontend promotion record is
[`2026-12-27-vercel-frontends.md`](./2026-12-27-vercel-frontends.md).

## Release record

Change: Deploy the real Cloud API (`products/cloud/api`) for Nexus and the real Spectra API and
worker (`products/spectra/api`, `products/spectra/worker`) on the existing `kasitek-prod` GCP VM
under Coolify, with dedicated Postgres 17 databases, additive migrations, generated service
secrets, production Ory Hydra clients, Cloudflare DNS and Vercel production wiring. The source
change adds the Cloud API image definition, deployment-image and watch-path entries, the Coolify
migration dependency fix and a writable Spectra artifacts path in the runtime images.

Owner: Enoch Chirima.

Risk: standard. New isolated Coolify services, databases and volumes were added; existing
services, data, Traefik routes, Hydra clients and volumes were not replaced or modified.

Affected services and user surfaces: new Coolify service `kasitek-cloud`
(`s1wjhshe5mvfxzj8nfreyjny`) and `kasitek-spectra` (`dxw1k9y0rpfecp7weficdln5`) in project
`KasiTek Production` (`fzmesujrpks7xyzf6j9ge3eh`), environment `production`
(`mrsbapcc71jj5rju3kjimm8q`), server `kasitek-prod` (`pv7sxy45nq1ug7qbgzwfpts4`); public APIs
`https://cloud-api.kasitek.co.za` and `https://spectra-api.kasitek.co.za`; Nexus and Spectra
frontends through their Vercel same-origin rewrites.

Platform release version or release ID: platform `VERSION` remains `0.9.11`. Backend deployment
source is `acd6dc6f672ceec71d1fce81fce86173229d74af` (`acd6dc6f6`), archived from that commit as
SHA-256 `4f5b3eca91dd18d179cd2dd84688da6e0773becf3337341611d703bedec26a19`. Images built
sequentially on `kasitek-prod` from that archive:

| Image | Image ID | Size |
| --- | --- | --- |
| `kasi-cloud-api:acd6dc6f6` | `sha256:955ec6bc44860a4b81c7da43c28beeb742a7d4e0c5f14b8d7a83b3d0f3e84cbd` | 456,570,845 bytes |
| `kasi-spectra-api:acd6dc6f6` | `sha256:3f423d25c48ba8b7526be19ef3ef6476d7a7b26b0cf081c1f032d3f7125ef9d6` | 489,242,628 bytes |
| `kasi-spectra-worker:acd6dc6f6` | `sha256:62974336b66c223061bbf12b54a65e159d2a7d5d4782dd9087f1846f822809b5` | 488,349,185 bytes |

Both databases use `postgres:17@sha256:97fb53376be3e4fb1a8a61421daa69dcc3bf2fa39bda3259f5245f9a455af1a9`.

API/schema/migration changes: additive only, applied once by one-shot migration containers before
the APIs started.

- Cloud schema `cloud_control`: 5 migration rows (`001_init` through `005_browser_proof_replay`),
  16 tables including `accounts`, `workspaces`, `workspace_members`, `hosts`,
  `connection_selections`, `deployments`, `pending_pairings`, `browser_proofs`,
  `inference_*`, `usage_events`, `audit_events` and `schema_migrations`. Migration log:
  `cloud control-plane migrations applied`.
- Spectra schema `spectra`: 8 migration rows (`001_init` through `007_runtime_targets`, including
  both `006` migrations), 21 tables including `accounts`, `workspaces`, `workspace_members`,
  `workspace_invitations`, `workspace_secrets`, `server_pairings`, `pairing_signing_keys`,
  `pairing_replay_guards`, `targets`, `suites`, `runs`, `trials`, `run_events`, `artifacts`,
  `baselines`, `workflow_records`, `core_organisations`, `core_org_memberships`, `usage_events`,
  `audit_events` and `schema_migrations`. Migration log: `spectra migrations applied`.

Feature flag or rollout method: no feature flag. Coolify compose services pin the local image tags
with `pull_policy: never`. Cloud starts with platform inference disabled and no billing, search or
inference provider credentials (`CLOUD_INFERENCE_ENABLED=false`), so those optional integrations
fail closed. Spectra runs the API with `SPECTRA_EMBED_WORKER=false` and a separate dedicated worker
container; artifacts use the shared `kasi-spectra-artifacts` volume (`/data/artifacts`). No S3
configuration is set. Maintenance mode is `off`.

Analytics events and success metrics: existing structured server logs and product telemetry clients
(`nexus-api`, `spectra-api`) are unchanged; the telemetry endpoint is not configured
(`/api/v1/telemetry` reports `enabled: true, active: false, endpointConfigured: false`). No new
analytics event or dashboard was added. Success is: migration containers exit 0, APIs answer
`/health` with 200, the Spectra worker logs ready, external HTTPS certificates are valid, Ory login
starts for the registered clients, and protected API routes fail closed without a session.

Logs, metrics, dashboards, and alerts: container stdout is captured by Docker/Coolify. Smoke
checks found API and worker `RestartCount=0`, `cloud-api` and `spectra-api` serving through
Traefik, both databases `running:healthy`, and migrations exited 0. Coolify reports the compose
application containers as `running:unknown` because those services do not define container
healthchecks; external `/health` probes are the readiness signal. No new OpenTelemetry Collector
configuration was introduced; this is not applicable to the existing host Collector setup.

User, API, internal, and operational documentation: this record,
[`../vercel-additional-clients.md`](../vercel-additional-clients.md) and
[`2026-12-27-vercel-frontends.md`](./2026-12-27-vercel-frontends.md). No public API contract or
customer documentation change was required beyond recording the live backend origins.

Validation evidence (2026-12-27, credential-free production probes):

- `https://cloud-api.kasitek.co.za/health` returned 200 `{"status":"ok"}`. Direct discovery
  returned 200 at `/.well-known/nexus/configuration` (issuer `https://cloud-api.kasitek.co.za`)
  and `/.well-known/nexus/jwks.json` (one ES256 key). `/api/auth/login` returned 302 to
  `https://auth.kasitek.co.za/oauth2/auth` with `client_id=nexus` and redirect URI
  `https://nexus.kasitek.co.za/api/auth/callback`; `/api/auth/config` returned 200 mode `ory`;
  `/api/v1/session` returned 401; `/api/v1/telemetry` returned 200 with telemetry disabled;
  `/v1/inference/models` returned 401 `AUTH_REQUIRED`; a malformed callback state returned 401.
- `https://spectra-api.kasitek.co.za/health` returned 200
  `{"status":"ok","service":"spectra-api","maintenanceMode":"off"}`. Discovery
  `/.well-known/spectra-server-pairing` and `/jwks` returned 200 with issuer
  `https://spectra.kasitek.co.za` and one ES256 key; `/api/pairing/config` returned 200;
  `/api/auth/login` returned 302 to `https://auth.kasitek.co.za/oauth2/auth` with
  `client_id=spectra` and redirect URI `https://spectra.kasitek.co.za/api/auth/callback`;
  `/api/workspaces` returned 401; a malformed callback state returned 401.
- Let's Encrypt certificates were issued for both API hostnames (valid 2026-12-27 to
  2027-03-27). Cloud and Spectra database containers report healthy and the one-shot migration
  containers exited 0. Spectra worker log: `spectra worker ready: spectra-worker-1-5c3c8e`.
- Existing production services were not changed; only the two new Coolify services and their
  dedicated volumes were created. All generated env files are root-owned mode 600 under
  `/opt/kasi/` (`cloud-db.env`, `cloud-api.env`, `spectra-db.env`, `spectra-api.env`,
  `spectra-worker.env`); secret values are not recorded here.

Production configuration record (non-secret values only):

- Cloud · Coolify compose services: `cloud-db` (Postgres 17, volume
  `s1wjhshe5mvfxzj8nfreyjny_kasi-cloud-pg`), `cloud-migrate` (one-shot), `cloud-api` (port 4160,
  Traefik HTTPS for `cloud-api.kasitek.co.za`). Env sets `NODE_ENV=production`, `CLOUD_STORE=postgres`,
  `CLOUD_FRONTEND_URL=https://nexus.kasitek.co.za`, `CLOUD_PUBLIC_URL=https://cloud-api.kasitek.co.za`,
  `CLOUD_ORY_ISSUER=https://auth.kasitek.co.za`, `CLOUD_ORY_CLIENT_ID=nexus`,
  `CLOUD_ORY_REDIRECT_URI=https://nexus.kasitek.co.za/api/auth/callback`, generated session/secret
  keys and an ES256 private `CLOUD_TOKEN_SIGNING_KEY`, with `CLOUD_INFERENCE_ENABLED=false`.
- Spectra · Coolify compose services: `spectra-db` (Postgres 17, volume
  `dxw1k9y0rpfecp7weficdln5_kasi-spectra-pg`), `spectra-migrate` (one-shot), `spectra-api` (port
  4180, Traefik HTTPS for `spectra-api.kasitek.co.za`) and `spectra-worker`, sharing volume
  `dxw1k9y0rpfecp7weficdln5_kasi-spectra-artifacts`. Env sets `NODE_ENV=production`,
  `SPECTRA_STORE=postgres`, `SPECTRA_FRONTEND_URL=https://spectra.kasitek.co.za`,
  `SPECTRA_PAIRING_ISSUER=https://spectra.kasitek.co.za`,
  `SPECTRA_ORY_ISSUER=https://auth.kasitek.co.za`, `SPECTRA_ORY_CLIENT_ID=spectra`,
  `SPECTRA_ORY_REDIRECT_URI=https://spectra.kasitek.co.za/api/auth/callback`,
  `SPECTRA_ARTIFACT_DIR=/data/artifacts`, generated `SPECTRA_SECRET_KEY`,
  `SPECTRA_SESSION_SECRET` and ES256 `SPECTRA_PAIRING_PRIVATE_JWKS`, with
  `SPECTRA_EMBED_WORKER=false` on the API and HTTP/private targets disabled.
- Ory Hydra clients `nexus` and `spectra` were created through the live admin API and verified
  with status 200: `authorization_code` and `refresh_token` grants, `code` responses,
  `client_secret_post`, scopes `openid profile email offline_access`, `skip_consent=true`,
  redirect URIs `https://nexus.kasitek.co.za/api/auth/callback` and
  `https://spectra.kasitek.co.za/api/auth/callback`, post-logout URIs
  `https://nexus.kasitek.co.za/login` and `https://spectra.kasitek.co.za/login`. Client secrets
  were generated on the VM and written only to Hydra and the root-only env files.
- Cloudflare zone `a465908a5ef092c1b9b012349bda1f2a`: unproxied A records
  `cloud-api.kasitek.co.za` (`324e8685220a5752173589c532b98b61`) and `spectra-api.kasitek.co.za`
  (`0c3ae12dc1d3d1122a5316fc9dd2360e`) point to `34.35.135.199`. Unproxied frontend CNAMEs
  `nexus.kasitek.co.za` (`fcc67e25184894ec00fcf5145b962a33` -> `1e935f1d8e05a4f6.vercel-dns-017.com`)
  and `spectra.kasitek.co.za` (`a0ab32677266840385194e94b0f970e8` -> `42524bfcd0b04142.vercel-dns-017.com`)
  were also added.

Known verification limits: no production test credentials were supplied, so an interactive OIDC
sign-in/callback/logout round-trip, signed-in workspace/session mutations, authenticated DPoP
token issuance/verification, and authenticated Spectra run SSE/multipart/media downloads were
not exercised. Public discovery, JWKS, login redirects, callback rejection, protected-route
fail-closed responses and durable Postgres schema state were verified.

Rollback or disable plan: there was no prior production Cloud or Spectra backend deployment.
Rollback to the pre-release state is to remove the two new Coolify services (or stop/remove their
compose containers) while keeping the dedicated Postgres volumes if data must be retained; the
migrations are additive and do not alter existing service schemas. Remove or disable the
`cloud-api`/`spectra-api` DNS records and Traefik routing, and disable/remove the Hydra clients
if the services will not be restored. Remove the Nexus/Spectra Vercel production environment
values and custom domains if the frontends are also withdrawn. Do not drop the new volumes
without explicit approval. If rolling back only the frontend, keep the backend services intact.

Post-release review date: 2026-12-28.
