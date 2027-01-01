# Vercel configuration for Nexus, Spectra, Console and Demo

Status: Nexus, Spectra, Console and Demo are deployed and verified as recorded in
`docs/operations/releases/2026-12-27-vercel-frontends.md`. Production origins are
`https://nexus.kasitek.co.za` and `https://cloud-api.kasitek.co.za` for Nexus, and
`https://spectra.kasitek.co.za` and `https://spectra-api.kasitek.co.za` for Spectra. The
corresponding production backends, dedicated Postgres databases, Ory clients and DNS records
are recorded in `docs/operations/releases/2026-12-27-nexus-spectra-backends.md`. This document
defines the checked-in Vercel Build Output API contracts for the four additional clients and
their production runtime configuration.

The existing Growth, Agency and Agents configurations are unchanged. The deployment workflow and
frontend selection catalog (`scripts/hosting/deployment-frontends.mjs` and
`.github/workflows/deploy-frontends.yml`) are owned by a separate change and already expect the
project names `kasitek-nexus`, `kasitek-spectra`, `kasitek-console` and `kasitek-demo`.

## Application roots and commands

Each application uses `framework: null`, a frozen workspace install, the shared package build,
its own production build and `scripts/hosting/vercel-output.mjs <product>`. Git automatic
deployments are disabled in every checked-in `vercel.json`.

| Product | Project | Vercel root directory | Install command | Build command |
| --- | --- | --- | --- | --- |
| Nexus | `kasitek-nexus` | `products/cloud/web` | `cd ../../.. && corepack pnpm install --frozen-lockfile` | `cd ../../.. && corepack pnpm build:shared && corepack pnpm --filter @kasitek/cloud-web build && node scripts/hosting/vercel-output.mjs cloud` |
| Spectra | `kasitek-spectra` | `products/spectra/web` | `cd ../../.. && corepack pnpm install --frozen-lockfile` | `cd ../../.. && corepack pnpm build:shared && corepack pnpm --filter @kasitek/spectra-web build && node scripts/hosting/vercel-output.mjs spectra` |
| Console | `kasitek-console` | `apps/console` | `cd ../.. && corepack pnpm install --frozen-lockfile` | `cd ../.. && corepack pnpm build:shared && corepack pnpm --filter @kasitek/console build && node scripts/hosting/vercel-output.mjs console` |
| Demo | `kasitek-demo` | `apps/demo` | `cd ../.. && corepack pnpm install --frozen-lockfile` | `cd ../.. && corepack pnpm build:shared && corepack pnpm --filter @kasitek/demo build && node scripts/hosting/vercel-output.mjs demo` |

Configure each Vercel project's root directory to the application path and enable access to
workspace files outside that root. The build command runs from the application directory and
changes to the repository root for the frozen install, shared build and packaging. The packaging
script writes the application's `.vercel/output` directory, copies `dist` to
`.vercel/output/static` while excluding dotfiles and source maps, and writes the version 3 route
configuration. No Vercel Function or function runtime environment is required.

Do not run the Vercel CLI from inside the application directory when the project's root directory
is already configured to that path; the repository workflow runs the CLI from the repository root.
Hosted project root settings and outside-root access must be verified in a real Vercel preview.

## Build-time environment

The packaging script requires an HTTPS origin with no credentials, path, query or fragment for
each required backend origin and `FRONTEND_URL`. It fails instead of guessing an origin or
producing a relative rewrite.

| Product | Required build-time variables | Optional build-time variables |
| --- | --- | --- |
| Nexus | `CLOUD_API_PROXY_TARGET` (Cloud API HTTPS origin), `FRONTEND_URL` (public Nexus HTTPS origin) | `VITE_CLOUD_API_BASE` (leave empty for same-origin rewrites), `VITE_PRODUCT_*_URL`, `VITE_CONSOLE_URL` |
| Spectra | `SPECTRA_API_PROXY_TARGET` (Spectra API HTTPS origin), `FRONTEND_URL` (public Spectra HTTPS origin) | `VITE_SPECTRA_API_BASE` (leave empty for same-origin rewrites), `VITE_CONSOLE_URL` |
| Console | `VITE_OIDC_AUTHORITY=https://auth.kasitek.co.za`, `VITE_OIDC_CLIENT_ID` for the Console public OIDC client | `FRONTEND_URL`, `VITE_OIDC_SCOPE`, `VITE_OIDC_REDIRECT_URI`, `VITE_OIDC_POST_LOGOUT_REDIRECT_URI`, `VITE_CONSOLE_*_URL` |
| Demo | None | `FRONTEND_URL` |

`CLOUD_API_PROXY_TARGET` and `SPECTRA_API_PROXY_TARGET` are build-time inputs to the route
packager; they are not copied into the browser artifact as secrets. `FRONTEND_URL` is validated
when supplied for Console and Demo and required for Nexus and Spectra. The production Ory client
entries in `infra/identity-ory/hydra/clients.production.json` use
`https://nexus.kasitek.co.za/api/auth/callback` and
`https://spectra.kasitek.co.za/api/auth/callback`; confirm those public origins before packaging
production artifacts.

Set `VERCEL_ENV=production` only for a production artifact. Any other value adds
`X-Robots-Tag: noindex, nofollow` to the root response header rule. Vite `VITE_*` values are
public build-time configuration: never place OIDC client secrets, API secrets, database URLs or
signing keys in them.

## Route contracts

All four products share the same static and edge behavior:

- `/assets/*` is immutable (`public, max-age=31536000, immutable`); missing assets return 404.
- HTML and SPA responses use `Cache-Control: no-store`; every response receives
  `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin`.
- Source maps and hidden files or directories (`.map`, `/.env`, dot-prefixed path segments) return
  404. Existing static files are served before the SPA fallback.
- Non-`GET`/`HEAD` methods outside a backend rewrite return 405.
- The generic SPA fallback is `GET`/`HEAD` only for paths without a dot and rewrites to
  `/index.html` with `Cache-Control: no-store`; unmatched paths return 404.

### Nexus (`cloud`)

Native external rewrites send these prefixes to the configured `CLOUD_API_PROXY_TARGET`, preserving
the original path through the `$1` capture and preserving the request query:

| Prefix | Backend routes covered |
| --- | --- |
| `/api` and `/api/*` | `/api/auth/*`, `/api/v1/*` |
| `/health` | readiness health |
| `/.well-known/nexus` and descendants | `/.well-known/nexus/configuration`, `/.well-known/nexus/jwks.json` |
| `/v1` and descendants | `/v1/inference/models`, `/v1/inference/chat/completions`, `/v1/search` |

The rewrite deletes caller-supplied `forwarded` and `x-kasitek-tenant-host` headers. None of these
prefixes falls through to the SPA; a `/api` 404 fallback remains behind the API rules. Other
non-dot paths such as `/overview`, `/login` and `/settings/connections/:hostId` use the SPA
fallback.

Vercel reserves `/.well-known` routing. The native `/.well-known/nexus` rewrite and `/v1` external
rewrite must be verified in a hosted preview before production promotion. If Vercel does not
deliver the native rewrite, set `CLOUD_PUBLIC_URL` to the Cloud API's canonical public HTTPS
origin and advertise that origin for discovery and inference instead of the Vercel frontend. Do
not advertise the Vercel frontend as a canonical MCP/OAuth resource. DPoP checks accept the
`CLOUD_PUBLIC_URL` origin and the `CLOUD_FRONTEND_URL` origin; both must be consistent with the
browser-facing request URL.

### Spectra (`spectra`)

Native external rewrites send these prefixes to the configured `SPECTRA_API_PROXY_TARGET`,
preserving the original path and query:

| Prefix | Backend routes covered |
| --- | --- |
| `/api` and `/api/*` | `/api/auth/*`, `/api/telemetry`, workspace/pairing routes and run event streams |
| `/health` | readiness health |
| `/.well-known/spectra-server-pairing` and descendants | pairing discovery and JWKS |

The rewrite deletes caller-supplied `forwarded` and `x-kasitek-tenant-host` headers. API and
pairing paths never fall through to the SPA; a `/api` 404 fallback remains behind the API rules.
Other non-dot paths use the SPA fallback, including `/login` and nested workspace routes. SSE is a
native external rewrite, not a function proxy; first-chunk delivery, reconnect behavior and
buffering must be checked against the real backend in a hosted preview.

### Console (`console`)

Console has no backend or API rewrite. `/api` and `/api/*` return 404 for all methods. The SPA
fallback serves `/`, `/callback` and nested application paths; missing assets, dotfiles and source
maps return 404. The production build is the normal Vite production build and excludes the demo
sample-data chunk.

Sign-in uses Ory authorization code with PKCE and defaults to `<console-origin>/callback` for the
redirect URI and `<console-origin>` for post-logout. Without OIDC configuration the app shows
`Sign-in unavailable`. Console uses `VITE_CONSOLE_API_URL` to call Core's authenticated session
bridge, organization and billing routes with a Bearer Core session token; it does not require a
Vercel backend or same-origin `/api` rewrite. A signed-in session without an API shows
`Console data unavailable`. The Nexus and Spectra product switchers default their Console link
to `https://console.kasitek.co.za`; confirm the actual Console production origin before
registering Ory and before promotion.

### Demo (`demo`)

Demo has no backend or API rewrite. `/api` and `/api/*` return 404 for all methods. The SPA
fallback serves `/`, `/growth/*`, `/agency/*` and other non-dot paths; missing assets, dotfiles and
source maps return 404. It serves the offline synthetic-data Demo only.

The checked-in build command runs `pnpm --filter @kasitek/demo build`, whose script is
`tsc --noEmit && vite build` with default non-lab mode (`__KASITEK_DEMO_LAB__` is false). It never
selects `vite --mode lab` or `dev:lab`. The packaging script rejects a Demo package build script
that selects Lab mode and packages only the resulting `dist`. Hosted preview acceptance must still
confirm that no Lab panel, Lab control or Lab-only copy is present in the built bundle.

## Production runtime configuration

### Nexus backend

The production Cloud API origin is `https://cloud-api.kasitek.co.za` and the Nexus frontend
origin is `https://nexus.kasitek.co.za`. Vercel production sets
`CLOUD_API_PROXY_TARGET=https://cloud-api.kasitek.co.za` and
`FRONTEND_URL=https://nexus.kasitek.co.za`; `VITE_CLOUD_API_BASE` remains unset for same-origin
rewrites. The backend runtime remains aligned with the frontend routing and checked-in Ory client:

- `NODE_ENV=production`, `CLOUD_STORE=postgres` (`memory` is rejected in production),
  `CLOUD_DATABASE_URL`.
- `CLOUD_SESSION_SECRET` (32+ characters) or `CLOUD_SECRET_KEY`; a supplied `CLOUD_SECRET_KEY`
  must decode to 32 bytes.
- `CLOUD_ORY_ISSUER` (production Ory issuer, `https://auth.kasitek.co.za` in the checked-in
  identity documentation), `CLOUD_ORY_CLIENT_ID=nexus`, `CLOUD_ORY_CLIENT_SECRET`,
  `CLOUD_ORY_REDIRECT_URI=https://nexus.kasitek.co.za/api/auth/callback` matching the registered
  production client.
- `CLOUD_FRONTEND_URL=https://nexus.kasitek.co.za`.
- `CLOUD_TOKEN_SIGNING_KEY` (ES256 private JWK JSON) is required in production for Nexus server
  pairing; `CLOUD_TOKEN_PREVIOUS_PUBLIC_KEYS` is used only during key rotation.
- `CLOUD_PUBLIC_URL` is required in production when platform inference is configured and is the
  issuer/discovery and inference endpoint base (`${CLOUD_PUBLIC_URL}/v1/inference`). Optional
  billing (`CLOUD_BILLING_SERVICE_URL` and both billing secrets), platform inference
  (`CLOUD_OPENROUTER_API_KEY` / `CLOUD_INFERENCE_OPENROUTER_API_KEY`, optional paid key,
  allowlists, markup and limits) and search (`CLOUD_SEARCH_PROVIDER`, `CLOUD_SEARCH_API_KEY`)
  settings are configured only when that feature is enabled.

### Spectra backend

The production Spectra API origin is `https://spectra-api.kasitek.co.za` and the Spectra frontend
origin is `https://spectra.kasitek.co.za`. Vercel production sets
`SPECTRA_API_PROXY_TARGET=https://spectra-api.kasitek.co.za` and
`FRONTEND_URL=https://spectra.kasitek.co.za`; `VITE_SPECTRA_API_BASE` remains unset for
same-origin rewrites. The backend runtime remains aligned with the frontend routing and checked-in
Ory client:

- `NODE_ENV=production`, `SPECTRA_STORE=postgres` (default; `memory` is rejected in production),
  `SPECTRA_DATABASE_URL`.
- `SPECTRA_SECRET_KEY` required in production (32-byte hex or base64).
- `SPECTRA_SESSION_SECRET` (32+ characters) or the `SPECTRA_SECRET_KEY` fallback.
- `SPECTRA_ORY_ISSUER`, `SPECTRA_ORY_CLIENT_ID=spectra`, `SPECTRA_ORY_CLIENT_SECRET`,
  `SPECTRA_ORY_REDIRECT_URI=https://spectra.kasitek.co.za/api/auth/callback` matching the
  registered production client.
- `SPECTRA_FRONTEND_URL=https://spectra.kasitek.co.za`.
- `SPECTRA_PAIRING_ISSUER` must be HTTPS in production and defaults to the frontend origin. Set it
  to the public Spectra origin (`https://spectra.kasitek.co.za`) when API requests are same-origin
  through the Vercel rewrite: DPoP verification requires the exact
  `${SPECTRA_PAIRING_ISSUER}${pathname}` value for the browser-facing pairing path. Pairing
  discovery advertises this issuer, so it must match the URL the browser actually calls.
- Optional: `SPECTRA_CORE_API_URL`/`SPECTRA_CORE_SERVICE_TOKEN`, all five `SPECTRA_S3_*` object
  storage variables together or none, `SPECTRA_PAIRING_PRIVATE_JWKS` and
  `SPECTRA_OTLP_PUBLIC_URL`. Production rejects `SPECTRA_ALLOW_HTTP_TARGETS=true` and
  `SPECTRA_ALLOW_PRIVATE_TARGETS=true`.

### Console identity

The Console production origin is `https://console.kasitek.co.za`. The public PKCE client
`kasitek-console-public` (`token_endpoint_auth_method: none`, no client secret) is registered in
production Ory Hydra and defined in `infra/identity-ory/hydra/clients.production.json` with
redirect URI `https://console.kasitek.co.za/callback`, post-logout URI
`https://console.kasitek.co.za` and backchannel logout URI
`https://api.kasitek.co.za/api/auth/backchannel-logout` with
`backchannel_logout_session_required: true`. Supply the public client ID in
`VITE_OIDC_CLIENT_ID`; never add a client secret to the browser build. After changing the client
definition, update the live Hydra client with `register-clients.mjs` or the admin API. The Vercel
production environment sets
`VITE_OIDC_AUTHORITY=https://auth.kasitek.co.za`, `VITE_OIDC_CLIENT_ID=kasitek-console-public` and
`FRONTEND_URL=https://console.kasitek.co.za`. Without OIDC configuration the Console fails closed
with `Sign-in unavailable`.

Console has no Vercel backend or same-origin `/api` rewrite. It calls the configured Core API
origin in `VITE_CONSOLE_API_URL` (for example the production Core origin). Core must set
`CONSOLE_FRONTEND_URL=https://console.kasitek.co.za` so CORS allows the Console origin and the
OIDC session bridge accepts the public client audience (`CONSOLE_OIDC_CLIENT_ID`, default
`kasitek-console-public`). The Billing service's `BILLING_RETURN_ORIGINS` must also include
`https://console.kasitek.co.za` for checkout and top-up returns. Without
`VITE_CONSOLE_API_URL`, Console stays fail-closed with `Console data unavailable`.

### Demo public host

No Demo public hostname is documented or established. Decide the Vercel production alias and DNS
entry before any production promotion; do not assume a hostname from this record. Demo uses no
server runtime environment and no backend.

## Verification and promotion gates

Local route-contract validation is:

```sh
node --test scripts/hosting/vercel-output.test.mjs
```

It covers `createVercelRoutes` contracts for all new prefix groups, transforms, SPA fallbacks,
404/405 behavior, asset caching headers, preview noindex versus production headers, HTTPS-origin
and named-environment validation, Console/Demo backend exclusion, and the checked-in build
commands. Local tests do not establish Vercel edge behavior.

Before promoting any new client, verify a real Vercel preview for that project:

1. Confirm the project root, outside-root workspace access, frozen install, shared build, app
   build and `.vercel/output` packaging succeed from the exact source SHA. Confirm Git automatic
   deployment remains disabled.
2. Verify static responses and headers: security headers, HTML `no-store`, immutable `/assets/*`,
   `X-Robots-Tag: noindex` only on non-production artifacts, 404 for missing assets, source maps
   and hidden files, and 405 for disallowed methods.
3. Verify native external rewrites, query strings, redirect targets, streaming/SSE first-chunk
   delivery and reconnect where the API supports them, multipart uploads above 5 MB where
   supported, and media downloads. Confirm API and pairing paths never return the SPA document.
4. For Nexus, verify `/api/auth/*`, `/api/v1/*`, `/health`, `/v1/*` and `/.well-known/nexus/*`
   on the preview host, including OIDC callback/logout cookies, workspace switching, DPoP proof
   checks and the chosen `CLOUD_PUBLIC_URL`. Treat Vercel's `/.well-known` handling as a hosted
   gate, not something local route tests prove.
5. For Spectra, verify `/api/auth/*`, `/api/*`, `/health` and
   `/.well-known/spectra-server-pairing*` on the preview host, including OIDC callback/logout
   cookies, run SSE streaming and the exact pairing DPoP `htu` for `SPECTRA_PAIRING_ISSUER`.
6. For Console, verify the production build contains no demo/sample-data state, `/api/*` returns
   404, `/callback` completes the registered OIDC PKCE round-trip and logout returns to the
   configured origin, the missing-API state shows `Console data unavailable`, and canonical and
   preview host cookies remain separate.
7. For Demo, verify only the non-lab offline artifact is served: `/`, `/growth/*` and `/agency/*`
   load synthetic data without a backend, `/api/*` returns 404, and no Lab panel or Lab-only copy
   is present. Confirm the chosen production alias and DNS entry.
8. Record deployment IDs, source SHA, configuration revision and previous production alias
   targets. Keep preview and canonical host cookies separate; do not point a preview at production
   identity configuration that has not been registered for that preview origin.

Follow the manual prebuilt promotion and rollback procedure in
[`docs/operations/hosting-cutover.md`](./hosting-cutover.md). The approved flow is `vercel build
--prod --project <project> --yes`, `vercel deploy --prebuilt --prod --skip-domain --project
<project> --meta sourceSha=<commit>` and, only after verification of the candidate and its own
backend, `vercel promote <deployment-url>`. The initial upload does not promote public domains.
Roll back by restoring the previous Vercel deployment and matching backend configuration; retain
database state and do not replay provider effects. No hosted acceptance is claimed by this source
change.

## Release record

Change: Add checked-in Vercel Build Output API configuration, route packaging and route-contract
tests for Nexus (`products/cloud/web`), Spectra (`products/spectra/web`), Console (`apps/console`)
and Demo (`apps/demo`), plus this operational record.

Owner: Enoch Chirima.

Risk: standard.

Affected services and user surfaces: the four frontend deployments and their same-origin route
contracts; new backend/OIDC/runtime configuration is required before any production promotion.
No backend source, Identity configuration or existing Growth/Agency/Agents configuration is
changed.

Platform release version or release ID: not applicable to this source-only change; `VERSION` is
unchanged and no release tag or production promotion exists. Each later promotion records the
source SHA, deployment ID, configuration revision and previous alias target.

API/schema/migration changes: not applicable. No API contract, database migration, schema or
provider effect is added.

Feature flag or rollout method: no feature flag. Rollout is manual per-project prebuilt Vercel
promotion with Git auto-deployments disabled, after the hosted preview gates above. Production
artifacts require `VERCEL_ENV=production`; non-production artifacts carry `noindex`. Console
sign-in remains fail-closed until a production OIDC public client is registered. Demo's public
hostname, and the Nexus/Spectra backend origins, are open decisions in this change.

Analytics events and success metrics: not applicable; no analytics event, browser telemetry or
product metric is added. Success for a later rollout is the hosted preview gate passing with
correct static headers, route/rewrite behavior, backend health, OIDC callback/logout and offline
Demo behavior. Existing API outcome logs and telemetry remain authoritative.

Logs, metrics, dashboards, and alerts: not applicable; no server runtime, Collector configuration,
dashboards or alerts change. Existing backend logs, metrics and telemetry are unchanged.
Operational evidence for a promotion is recorded in the deployment record described above.

User, API, internal, and operational documentation: this document records the app roots, build
commands, build-time and backend runtime configuration, route contracts, open decisions and
promotion gates. No public user documentation or API contract changes are included. Hosted
preview acceptance remains pending.

Validation evidence: `node --test scripts/hosting/vercel-output.test.mjs` (2026-12-27) passed
10/10 tests covering existing Growth/Agents/Agency contracts and the new Nexus, Spectra, Console
and Demo contracts. No app build, install, browser run, network deployment or hosted preview was
performed by this change.

Rollback or disable plan: this source change does not modify production. For a later promotion,
record the previous Vercel deployment and alias target; roll back by restoring that deployment and
matching backend configuration while retaining database state and not replaying provider effects.
Disable a failed Console rollout by reverting to the previous deployment or removing its OIDC
client ID so the app fails closed; do not deploy a fabricated Console API. For Demo, revert to the
previous deployment or withhold promotion if the host or non-lab artifact cannot be verified.

Post-release review date: not scheduled; set it when a production promotion is approved and
verified.

## Production outcome

On 2026-12-27 Nexus and Spectra were built remotely from source
`acd6dc6f672ceec71d1fce81fce86173229d74af`, verified and promoted. Nexus deployment
`dpl_Fob7JZNRPgGfLNq2KygGjxDvVzuv` serves `https://nexus.kasitek.co.za` and Spectra deployment
`dpl_BpvTaLP9yfMmdJ3etxcokZDZPNHp` serves `https://spectra.kasitek.co.za`. The full production
origins, headers, rewrite, OIDC, DNS, candidate and rollback evidence is in
[`releases/2026-12-27-vercel-frontends.md`](./releases/2026-12-27-vercel-frontends.md); the
backends are recorded in
[`releases/2026-12-27-nexus-spectra-backends.md`](./releases/2026-12-27-nexus-spectra-backends.md).
