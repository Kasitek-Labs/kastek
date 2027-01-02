# Ory identity stack

Kratos owns identities and sessions. Hydra issues tokens to registered product clients.

## Components

| Service | Port | Purpose |
|---|---|---|
| Kratos | 4433 public, 4434 admin | identities, login, registration, recovery, MFA, sessions |
| Hydra | 4444 public, 4445 admin | OAuth2 / OIDC provider for product clients |
| bridge | 4455 | Hydra login/consent bridge |
| auth-ui | 4456 | shared auth UI |
| Postgres | 55434 | `kratos` and `hydra` databases |

```sh
./dev/generate-certs.sh
docker compose up -d
# After Hydra is ready, register clients with their matching local secrets.
node register-clients.mjs
```

`dev/generate-certs.sh` creates a local CA (`dev/certs/ca.pem`) and a
`localhost` leaf certificate (`dev/certs/cert.pem`) signed by it. Firefox
rejects a self-signed server certificate marked `CA:TRUE`, so trust the CA in
each browser that uses the local auth UI, for example:

```sh
certutil -A -n "KasiTek Local Dev CA" -t "C,," \
  -i dev/certs/ca.pem \
  -d "sql:$HOME/snap/firefox/common/.mozilla/firefox/<profile>"
```

Restart the browser after importing the CA.

Open `https://localhost:4456`. Kratos health:
`curl -k https://localhost:4433/health/alive`; Hydra admin health:
`curl http://127.0.0.1:4445/health/ready`; bridge health:
`curl -k https://localhost:4455/health`.

The compose file pins Ory `v26.2.0`. The Kratos courier posts to
`http://host.docker.internal:4500/internal/identity/email`, so the Growth Core
email route must run on the host (or override
`COURIER_HTTP_REQUEST_CONFIG_URL`). The bridge sets
`NODE_TLS_REJECT_UNAUTHORIZED=0` only to accept the local self-signed
certificate; production must not set it.

Local Hydra serves HTTP because this image does not apply `serve.tls`. The
bridge and UI are HTTPS, and the Kratos cookies are host-scoped to `localhost`,
so the browser sends them across ports. Production puts TLS at Railway and sets
the issuer to `https://auth.kasitek.co.za`.

Local Hydra enables CORS for the Console origins (`http://127.0.0.1:5180` and
`http://localhost:5180`) in `hydra/hydra.yml`, so the Console browser can fetch
OIDC discovery and exchange authorization codes at the token endpoint. The
production Hydra template similarly allows the Console production origin
(`https://console.kasitek.co.za`); keep the Caddyfile forwarding Hydra's
discovery and OAuth endpoints unchanged so those headers reach the browser.

The local configuration uses development secrets and self-signed HTTPS on
`localhost`. Production sets `DSN`, `SECRETS_COOKIE`, `SECRETS_CIPHER`,
`SERVE_PUBLIC_BASE_URL`, `SERVE_ADMIN_BASE_URL` and TLS through environment
variables. The public origin must be `https://auth.kasitek.co.za`.

Sessions last seven days idle (`session.lifespan: 168h`) and can be extended
only in the last 24 hours. Passwords require 12 characters, are checked for
identifier similarity, and are rejected if HaveIBeenPwned reports a breach.

## Railway mapping

Create three services from pinned Ory images plus one database:

- `kratos` — `serve`, public and admin ports, health check `/health/ready`
- `hydra` — `serve all`, public and admin ports, health check `/health/ready`
- `ory-courier` — `kratos courier watch` singleton when running more than one Kratos replica
- `identity-db` — Postgres with separate `kratos` and `hydra` databases

Run `kratos migrate sql` and `hydra migrate sql` as one-shot jobs, not on every replica.
Set the issuer to `https://auth.kasitek.co.za` and keep the Hydra admin port private.

## Hydra login/consent bridge

`bridge/server.mjs` implements the three redirects Hydra requires:

- `GET /login?login_challenge=...` — reads the Kratos session cookie, accepts the Hydra login with the Kratos identity id, or redirects to the login UI when there is no session.
- `GET /consent?consent_challenge=...` — auto-accepts first-party scopes and forwards `email`, `email_verified` and `name` as ID-token claims.
- `GET /logout?logout_challenge=...` — ends the browser's Kratos session and accepts the logout request.

Verified on 2026-12-04: authorization code flow through Hydra, bridge login, consent, callback, token exchange. The ID token contained `sub`, `email`, `email_verified: true`, `name`, `aud` and `iss`.

Local Hydra in this image ignores `serve.tls`, so `dev/tls-proxy.mjs` terminates TLS for verification only. Production relies on Railway TLS.

## OAuth2 clients

`hydra/clients.json` defines local development product and service clients; `hydra/clients.production.json` defines their production origins, including the Console public client.

| Client | Grant | Type |
|---|---|---|
| `growth` | authorization code + refresh | browser |
| `agents` | authorization code + refresh | browser |
| `labs-admin` | authorization code + refresh | browser |
| `agency-partner` | authorization code + refresh | browser |
| `spectra` | authorization code + refresh | browser |
| `nexus` | authorization code + refresh | browser |
| `kasitek-console-public` | authorization code + refresh | browser (public PKCE, no secret) |
| `agents-execution` | client credentials | service |

`kasitek-console-public` is the Console browser client. It uses
`token_endpoint_auth_method: none` with PKCE S256, redirect URI
`https://console.kasitek.co.za/callback` and post-logout redirect URI
`https://console.kasitek.co.za`. Its production definition is in
`hydra/clients.production.json`; never set a client secret for it. Local
development uses `http://127.0.0.1:5180/callback` and `http://localhost:5180/callback`
with post-logout `http://127.0.0.1:5180` and `http://localhost:5180`.

Both Console client definitions register Core's backchannel logout endpoint with
`backchannel_logout_session_required: true`: local uses
`http://host.docker.internal:4000/api/auth/backchannel-logout` so Hydra in Docker can reach
Growth Core on the host port 4000, and production uses
`https://api.kasitek.co.za/api/auth/backchannel-logout`. Run `node register-clients.mjs`
again after changing client definitions so existing Hydra clients receive the new fields.
Local backchannel logout delivery requires Growth Core to be running on host port 4000.

`spectra` uses `SPECTRA_ORY_CLIENT_ID=spectra` and a dedicated
`SPECTRA_ORY_CLIENT_SECRET` (`HYDRA_CLIENT_SECRET_SPECTRA` when registering).
Its local redirect URIs are `http://localhost:3180/api/auth/callback` and
`http://localhost:4180/api/auth/callback`; production uses
`https://spectra.kasitek.co.za/api/auth/callback`. Spectra requires this Ory
client locally and in production; there is no development auth mode or local
identity fallback, and startup fails closed without it.

`nexus` uses `CLOUD_ORY_CLIENT_ID=nexus` and a dedicated
`CLOUD_ORY_CLIENT_SECRET` (`HYDRA_CLIENT_SECRET_NEXUS` when registering). Its
local redirect URIs are `http://localhost:3160/api/auth/callback` and
`http://127.0.0.1:3160/api/auth/callback`; production uses
`https://nexus.kasitek.co.za/api/auth/callback`. Nexus requires this Ory client
locally and in production; there is no development auth mode or local identity
fallback, and startup fails closed without it.

```sh
HYDRA_ADMIN_URL=http://127.0.0.1:4445 node register-clients.mjs
```

Secrets are never committed. Set `HYDRA_CLIENT_SECRET_<CLIENT_ID>` per client, or let the
script generate one on creation and print it once. The script updates existing clients
idempotently.

## Product organisation resolution

Products that separate their own workspaces from Core organisations call
`GET {CORE_API_URL}/v1/identities/{issuer}/{subject}/organisations` with
`Authorization: Bearer <CORE_IDENTITY_SERVICE_TOKEN>`. Core resolves the linked
`ExternalIdentity` and returns that user's organisation memberships with
organisation roles mapped to product roles (`OWNER` → `owner`, `ADMIN` →
`editor`, `MEMBER` → `viewer`). Core does not store product grants itself: for
each organisation it reads the signed central billing snapshot for the
requested product (`product=spectra`) and maps `feature.spectra.access` plus
`limit.spectra.*` into `entitlements.spectra`. Products fail closed: an
organisation is only accessible when that entitlement is explicitly enabled,
and missing, inactive, disabled or malformed billing snapshots yield no
entitlement. Unlinked identities receive an empty organisation list; the
product still provisions its personal workspace from the Ory identity. Unset
`CORE_IDENTITY_SERVICE_TOKEN` disables the endpoint (HTTP 503); missing or
wrong bearer tokens are rejected with HTTP 401.

Spectra configures `SPECTRA_CORE_API_URL=http://localhost:4000` and
`SPECTRA_CORE_SERVICE_TOKEN=<same token>` when running against local Core.
Membership and entitlement changes take effect on the next Spectra session/API
request without waiting for re-login.

## Email delivery

Kratos uses HTTP courier delivery; Railway blocks SMTP.

- `kratos/email.jsonnet` maps `ctx` to the Core payload.
- Core exposes `POST /internal/identity/email`, guarded by `x-identity-email-secret`.
- The route renders a clean text and HTML shell and sends through Resend
  (`AUTH_RESEND_KEY`, `RESEND_FROM_EMAIL`, optional `RESEND_API_URL`).

Verified on 2026-12-04: a verification flow produced a courier request, the Core route
rendered it, and the mock Resend endpoint received the recipient, subject, text and HTML.

Production sets `COURIER_HTTP_REQUEST_CONFIG_URL` to the public Core endpoint and
`COURIER_HTTP_REQUEST_CONFIG_AUTH_CONFIG_VALUE` to `IDENTITY_EMAIL_SECRET`.

## Shared auth UI

`ui/` is a dependency-free static app against the Kratos flow API.

| Route | Purpose |
|---|---|
| `/login` | password sign-in, Google button, AAL2 challenge, inline errors |
| `/registration` | unified password registration, "Check your email" |
| `/recovery` | request a code, resend, enter code, then set a new password |
| `/settings` | account, profile, password, TOTP, recovery codes, passkeys, Google |
| `/verification` | request a code, resend, verify an email |
| `/signed-in` | session check and account link |

Account settings supports profile and email changes, password changes, TOTP
enrolment and removal, recovery-code generation/reveal/disable, passkey
registration and removal, and Google linking. After a second factor is
enabled, the settings flow and sign-in may require AAL2; the UI follows
Kratos's AAL2 redirect and accepts a recovery code when no authenticator is
available.

```sh
# The local stack uses localhost, not 127.0.0.1, because WebAuthn rejects IP RP IDs.
TLS_CERT_PATH=/path/cert.pem TLS_KEY_PATH=/path/key.pem \
KRATOS_PUBLIC_URL=https://localhost:4433 \
DEFAULT_RETURN_URL=/signed-in PORT=3000 node ui/server.mjs
```

The certificate must cover `localhost`. The Kratos WebAuthn relying party is
`localhost` locally and `auth.kasitek.co.za` in production, with the matching
origin. Override with `SELFSERVICE_METHODS_WEBAUTHN_CONFIG_RP_ID` and
`SELFSERVICE_METHODS_WEBAUTHN_CONFIG_RP_ORIGINS`.

Design: paper surfaces, 1px rules, one accent, no gradients or decoration; light and
dark from the same tokens; 16px inputs.

Verified with Playwright on 2026-12-04: login, wrong password, registration,
recovery request/resend/reset, verification request/resend/code, profile save,
password change, TOTP enrol/disable, recovery-code generate/reveal/disable,
passkey add/remove with a virtual authenticator, Google redirect, AAL2 login
with a recovery code, mobile 390×844, desktop 1280×800, and dark mode.

```sh
TLS_CERT_PATH=/path/cert.pem TLS_KEY_PATH=/path/key.pem \
KRATOS_PUBLIC_URL=https://auth.kasitek.co.za \
DEFAULT_RETURN_URL=/signed-in PORT=3000 node ui/server.mjs
```

Design: paper surfaces, 1px rules, one accent, no gradients or decoration; light and
dark from the same tokens; 16px inputs; 380px content width.

## Recovery and verification

- `/recovery` requests a code, shows the code step, and supports resend and a different email.
- `/settings?flow=...&reset=1` sets the new password after the code is accepted.
- `/verification` requests a code, supports resend, and marks the address verified.
- Expired or invalid links show a clear expired state.
- The email trait must declare `verification.via: email` and `recovery.via: email`, as
  `kratos/identity.schema.json` does. Do not declare `code` as a credential identifier:
  Kratos then treats registration as profile-only and hides the password field.

## Production images and CI/CD

Production Ory images are built by the `Build and deploy` GitHub Actions workflow inside the
approved `production` deploy job. `scripts/hosting/build-ory-images.mjs` runs
`production/render.mjs` with the `production` environment secrets (`ORY_PUBLIC_ORIGIN`,
`ORY_KRATOS_COOKIE_SECRET`, `ORY_KRATOS_CIPHER_SECRET`, `ORY_HYDRA_SYSTEM_SECRET`,
`ORY_IDENTITY_EMAIL_SECRET`, and optional `ORY_GOOGLE_CLIENT_ID`/`ORY_GOOGLE_CLIENT_SECRET`),
then pushes immutable `ghcr.io/kasitek-labs/kastek-ory-*:<sha>` images. Coolify's
`kasitek-identity` service updates those image tags through the same post-deploy verification
and rollback path as other release units. Production dispatch requires `workflow_dispatch`,
`deploy_production=true`, and `production` environment approval; pushes to `main` never deploy
production. The Ory image tags remain pinned to the intentional Ory version in the Dockerfiles,
so schema-changing Ory upgrades still need a reviewed migration run (`kratos migrate sql` /
`hydra migrate sql`) before rollout. Staging identity keeps the pinned upstream images with host
config mounts.
