# Vercel frontend release · 2026-12-27

Owner approval covers production frontend deployment, the four additional Vercel projects and the Vessel canonical-domain change. Risk is standard. Platform version is 0.9.11. Releases use each deployment's recorded source SHA. No database migrations are part of the frontend rollout.

| Client | Project | State | Source SHA | Deployment |
| --- | --- | --- | --- | --- |
| Demo | kasitek-demo | Promoted and verified | 5298d01e68680cc8178206667935b20cd430c35b | dpl_Hwhz3AhnXGMZRBBV7QjsLfMhddF5 |
| Nexus | kasitek-nexus | Promoted and verified | acd6dc6f672ceec71d1fce81fce86173229d74af | dpl_Fob7JZNRPgGfLNq2KygGjxDvVzuv |
| Spectra | kasitek-spectra | Promoted and verified | acd6dc6f672ceec71d1fce81fce86173229d74af | dpl_BpvTaLP9yfMmdJ3etxcokZDZPNHp |
| Console | kasitek-console | Promoted and verified | 5298d01e68680cc8178206667935b20cd430c35b | dpl_4t4KUYKkqrJGrEeUM2aiGe1pWKDN |
| Vessel | kasitek-portal | Promoted; logout backend repair deployed | 022739fa0c917ad950236d41355a4c48e1861c2b | dpl_8ZT5zcPUrh6n9qZ4UNfbet4r5k42 |
| Ripple | kasitek | Promoted and verified | 47a9c03988c430a58b18a9acd01ec426c6a92d7a | dpl_G5waepPfy8TFzpETBGA7ztghwaVX |
| Agents | kasitek-agents | Promoted and verified | 47a9c03988c430a58b18a9acd01ec426c6a92d7a | dpl_2oCRhr76vdARZCCgHy96kR7fgJ73 |
| Admin | kasiai-admin | Promoted and verified | 47a9c03988c430a58b18a9acd01ec426c6a92d7a | dpl_Htb3ozGZKEJCoLoKXgc5A8dPsSfk |
| Labs | kasitek-app | Promoted and verified | 47a9c03988c430a58b18a9acd01ec426c6a92d7a | dpl_Av3UyGyouonJEkArXV7QoMQWxvbC |
| Docs | kasitek-docs | Promoted and verified | 47a9c03988c430a58b18a9acd01ec426c6a92d7a | dpl_9gQjj8s25Aa33UfzEi2vdZzuGC9E |

## Demo evidence

Public URL is https://kasitek-demo.vercel.app. This is the offline demonstration app. Production build succeeded remotely. Canonical URL returned HTTP 200 without authentication or a noindex header. Browser checks covered Ripple and Vessel demo entry, offline navigation, direct routes and absence of Lab controls. API routes and missing assets returned 404. No backend or external calls were made.

The bundle includes dormant Lab code, gated off and unreachable in the verified public UI. Removing those strings from the bundle is a separate build cleanup.

No prior production deployment existed for this project. Rollback is to unpublish its new aliases. The temporary candidate-authentication bypass was revoked after verification.

## Console evidence

Public URL is https://console.kasitek.co.za. Remote source-upload production build from 5298d01e68680cc8178206667935b20cd430c35b succeeded; deployment dpl_4t4KUYKkqrJGrEeUM2aiGe1pWKDN was promoted and holds the canonical domain. Cloudflare hosts console.kasitek.co.za as an unproxied CNAME to 5a34c67e21e355a4.vercel-dns-017.com; Vercel reports the domain verified and not misconfigured.

Vercel production environment sets `VITE_OIDC_AUTHORITY=https://auth.kasitek.co.za`, `VITE_OIDC_CLIENT_ID=kasitek-console-public` and `FRONTEND_URL=https://console.kasitek.co.za`. `VITE_CONSOLE_API_URL` is unset and there is no API rewrite. The public PKCE Ory client `kasitek-console-public` (`token_endpoint_auth_method: none`, no client secret) is registered with redirect URI `https://console.kasitek.co.za/callback` and post-logout URI `https://console.kasitek.co.za`. OIDC discovery advertises `token_endpoint_auth_methods_supported` including `none` and PKCE `S256`.

Canonical checks returned HTTP 200 for `/`, `/callback` and nested SPA routes with `no-store` HTML and the shared security headers, without `X-Robots-Tag` or Vercel SSO. `/api` and `/api/*` returned 404, missing assets and source maps returned 404, hidden files returned 404, disallowed methods returned 405, and existing `/assets/*` returned immutable 200. The bundle references the Ory issuer and public client ID and contains the fail-closed and Console-data-unavailable states; no Console API origin is configured. An authorization request for the canonical callback returned 302 to the Ory login endpoint, while unregistered callbacks were rejected.

Interactive sign-in and signed-in Console data were not exercised because no test credentials were supplied and no Console API exists; a signed-in session is expected to show Console data unavailable. No prior production deployment existed for this project before the rollout. The temporary candidate-authentication bypass was revoked after verification; rollback is to unpublish the new aliases.

## Nexus evidence

Public URL is https://nexus.kasitek.co.za. Backend origin is https://cloud-api.kasitek.co.za;
backend deployment, services, databases, migrations, Hydra client and DNS are recorded in
[`2026-12-27-nexus-spectra-backends.md`](./2026-12-27-nexus-spectra-backends.md). Production Vercel
environment sets `CLOUD_API_PROXY_TARGET=https://cloud-api.kasitek.co.za` and
`FRONTEND_URL=https://nexus.kasitek.co.za`; `VITE_CLOUD_API_BASE` is unset for same-origin
rewrites. Cloudflare hosts `nexus.kasitek.co.za` as an unproxied CNAME to
`1e935f1d8e05a4f6.vercel-dns-017.com` (record `fcc67e25184894ec00fcf5145b962a33`); Vercel reports
the domain verified with an issued certificate expiring 2027-03-27.

Deployment `dpl_Fob7JZNRPgGfLNq2KygGjxDvVzuv` was built remotely from source
`acd6dc6f672ceec71d1fce81fce86173229d74af` using CLI source upload with `--prod --skip-domain
--meta sourceSha=acd6dc6f672ceec71d1fce81fce86173229d74af`. Candidate URL
`https://kasitek-nexus-ce1sb9i7z-iamenochchirimas-projects.vercel.app` returned HTTP 200 through
deployment protection; checks confirmed the SPA title `Nexus by KasiTek — Build and operate AI
agents`, `no-store` HTML, shared security headers, immutable assets, and backend rewrite behavior.
The temporary automation protection bypass created for verification was revoked; Vercel
Authentication protection and custom-domain handling remain unchanged. The candidate was promoted
after verification and holds the production target and domain.

Canonical checks: `/`, `/overview`, `/login` and `/settings/connections/abc` returned 200 SPA HTML
with `no-store`, `X-Content-Type-Options: nosniff` and
`Referrer-Policy: strict-origin-when-cross-origin`, without `X-Robots-Tag`; existing
`/assets/index-DB44C5EB.js` (935,445 bytes) and CSS returned immutable 200; missing assets, source
maps, `/.env` and `/api` returned 404; `POST /overview` returned 405. Native rewrites reached the
real Cloud API: `/health` returned 200 `{"status":"ok"}`, `/api/auth/config` returned 200, `/api`
unknown paths returned the backend JSON 404, `/api/v1/session` returned 401, `/api/auth/login`
returned 302 to `https://auth.kasitek.co.za/oauth2/auth` with `client_id=nexus`, PKCE challenge and
redirect URI `https://nexus.kasitek.co.za/api/auth/callback`; `/v1/inference/models` returned 401
`AUTH_REQUIRED`; `/.well-known/nexus/configuration` and `/.well-known/nexus/jwks.json` returned
200. Backend `https://cloud-api.kasitek.co.za/health` returned 200 and a malformed callback state
returned 401.

No prior production deployment existed for this project; rollback is to unpublish the new domain
and aliases, remove the Vercel production environment values, and follow the backend rollback in
the backend release record. Interactive signed-in OIDC callback/logout, workspace mutations,
authenticated DPoP and authenticated inference calls were not exercised because no production
test credentials were supplied.

## Spectra evidence

Public URL is https://spectra.kasitek.co.za. Backend origin is https://spectra-api.kasitek.co.za;
backend deployment, services, databases, migrations, Hydra client and DNS are recorded in
[`2026-12-27-nexus-spectra-backends.md`](./2026-12-27-nexus-spectra-backends.md). Production Vercel
environment sets `SPECTRA_API_PROXY_TARGET=https://spectra-api.kasitek.co.za` and
`FRONTEND_URL=https://spectra.kasitek.co.za`; `VITE_SPECTRA_API_BASE` is unset for same-origin
rewrites. Cloudflare hosts `spectra.kasitek.co.za` as an unproxied CNAME to
`42524bfcd0b04142.vercel-dns-017.com` (record `a0ab32677266840385194e94b0f970e8`); Vercel reports
the domain verified with an issued certificate expiring 2027-03-27.

Deployment `dpl_BpvTaLP9yfMmdJ3etxcokZDZPNHp` was built remotely from source
`acd6dc6f672ceec71d1fce81fce86173229d74af` using CLI source upload with `--prod --skip-domain
--meta sourceSha=acd6dc6f672ceec71d1fce81fce86173229d74af`. Candidate URL
`https://kasitek-spectra-odmp4u0zl-iamenochchirimas-projects.vercel.app` returned HTTP 200 through
deployment protection; checks confirmed the SPA title `Spectra by KasiTek — Build more reliable
agents`, static headers and backend rewrites. The temporary automation protection bypass created
for verification was revoked; Vercel Authentication protection and custom-domain handling remain
unchanged. The candidate was promoted after verification and holds the production target and
domain.

Canonical checks: `/`, `/login`, `/workspace/example` and `/runs/example` returned 200 SPA HTML
with `no-store`, `X-Content-Type-Options: nosniff` and
`Referrer-Policy: strict-origin-when-cross-origin`, without `X-Robots-Tag`; existing
`/assets/index-CBpElXkt.js` (1,092,514 bytes) and CSS returned immutable 200; missing assets,
source maps, `/.env` and `/api` returned 404; `POST /login` returned 405. Native rewrites reached the
real Spectra API: `/health` returned 200
`{"status":"ok","service":"spectra-api","maintenanceMode":"off"}`, `/api/auth/config` returned 200
mode `ory`, unknown `/api/*` returned the backend JSON 404, `/api/workspaces` returned 401,
`/api/auth/login` returned 302 to `https://auth.kasitek.co.za/oauth2/auth` with
`client_id=spectra`, PKCE challenge and redirect URI
`https://spectra.kasitek.co.za/api/auth/callback`, `/api/pairing/config` returned 200,
`/.well-known/spectra-server-pairing` and `/.well-known/spectra-server-pairing/jwks` returned 200
with issuer `https://spectra.kasitek.co.za` and one ES256 key. The run-stream and run-events paths
reached the backend (`Workspace not found` 404 for an unknown workspace). Backend
`https://spectra-api.kasitek.co.za/health` returned 200 and a malformed callback state returned
401.

No prior production deployment existed for this project; rollback is to unpublish the new domain
and aliases, remove the Vercel production environment values, and follow the backend rollback in
the backend release record. Interactive signed-in OIDC callback/logout, workspace mutations,
authenticated pairing DPoP exchanges and authenticated SSE first-chunk/reconnect/multipart/media
downloads were not exercised because no production test credentials were supplied.

## Existing client evidence

All five clients were built remotely from `47a9c03988c430a58b18a9acd01ec426c6a92d7a` using CLI source upload with `--prod --skip-domain`; no checked-in Vercel configuration change was required. Each candidate was verified through its deployment protection before promotion. Production environment values were inspected privately; only non-secret origin settings are recorded here.

### Ripple

Public URL is https://app.kasitek.co.za. Deployment `dpl_G5waepPfy8TFzpETBGA7ztghwaVX` was promoted and holds `app.kasitek.co.za`, `kasiai-zeta.vercel.app` and `kasitek-iamenochchirimas-projects.vercel.app`. Production build inputs are `FRONTEND_URL=https://app.kasitek.co.za`, `CORE_API_BASE_URL=https://api.kasitek.co.za` and `GROWTH_CANONICAL_ORIGIN=https://app.kasitek.co.za`.

Canonical checks: `/` returned 200 with `no-store`, the shared security headers, no `X-Robots-Tag`, and title `Ripple by KasiTek — Marketing and customer management`. `/growth/inbox`, `/login` and `/workspace/settings` returned 200 SPA HTML with `no-store`; `/pricing` returned the approved 308 redirect to https://kasitek.co.za. Existing `/assets/*` returned immutable 200; missing assets, source maps, `/.env` and unknown routes returned 404. Native rewrites reached the real Core API: `/v1/health` returned 200 `kasitek-core` JSON, `/api/auth/me` returned 401 unauthorized, and `/api/auth/login` returned 302 to https://auth.kasitek.co.za/oauth2/auth. Backend https://api.kasitek.co.za/health returned 200.

Previous production deployment was `dpl_HGYbGbWPwvPmaaeV6815FhxdC9DS`. Rollback restores that deployment and its aliases.

### Agents

Public URL is https://agents.kasitek.co.za. Deployment `dpl_2oCRhr76vdARZCCgHy96kR7fgJ73` was promoted and holds `agents.kasitek.co.za`, `kasitek-agents.vercel.app` and `kasitek-agents-iamenochchirimas-projects.vercel.app`. Production build inputs are `FRONTEND_URL=https://agents.kasitek.co.za` and `AGENTS_API_PROXY_TARGET=https://agents-api.kasitek.co.za`.

Canonical checks: `/` returned 200 with title `KasiTek Agents`, `no-store` and the shared security headers without `X-Robots-Tag`; `/workspace` returned 200 SPA HTML. Existing `/assets/*` returned immutable 200; missing assets, source maps and `/.env` returned 404. Native rewrites reached the real Agents API: `/api/session` returned 401 `SIGN_IN_REQUIRED`, `/api/auth/login` returned 302 to https://auth.kasitek.co.za/oauth2/auth, `/.well-known/oauth-authorization-server` returned 200 JSON advertising issuer https://agents.kasitek.co.za, and `/mcp` GET returned 405. Backend https://agents-api.kasitek.co.za/health returned 200.

Previous production deployment was `dpl_EZXjowQ3A9AKoNnZzdxNS8TmY2iS`. Rollback restores that deployment and its aliases.

### Admin

Public URL is https://admin.kasitek.co.za. Deployment `dpl_Htb3ozGZKEJCoLoKXgc5A8dPsSfk` was promoted and holds `admin.kasitek.co.za`, `kasiai-admin.vercel.app` and `kasiai-admin-iamenochchirimas-projects.vercel.app`. Production build inputs include `CORE_BACKEND_URL=https://api.kasitek.co.za`, `TENANTS_BACKEND_URL=https://api-tenants.kasitek.co.za`, `AGENTS_BACKEND_URL=https://agents-api.kasitek.co.za`, `ANALYTICS_REPORTING_URL=https://analytics-api.kasitek.co.za`, `OPS_BACKEND_URL=https://ops-api.kasitek.co.za`, `ADMIN_FRONTEND_URL=https://admin.kasitek.co.za` and `PRODUCT_TELEMETRY_URL=https://telemetry-api.kasitek.co.za`.

Canonical checks: `/` and `/dashboard` returned 307 to `/login`; `/login` returned 200 with title `Kasitek Labs` and the `Sign in` link to `/api/operations-auth/login`. Next.js immutable static chunks returned 200; missing assets returned 404; `/logo.png` returned 200. `/api/operations-auth/login` returned 302 to https://auth.kasitek.co.za/oauth2/auth with client `labs-admin`; `/api/operations-auth/session` returned 401 and `/api/core/admin/me` returned 401. Backends returned healthy 200 for Core, Tenants, Analytics, Telemetry, and Operations `/health/live` and `/health/ready`.

Previous production alias target was `dpl_C2Za4C5RjDU8tJsLaMKwaSLxuN6A` (the newer non-aliased production candidate `dpl_En8UnEsUvnH8RQDHPNFbMVMg4Zg7` was not the serving alias). Rollback restores `dpl_C2Za4C5RjDU8tJsLaMKwaSLxuN6A` and its aliases.

### Labs

Public URL is https://kasitek.co.za with https://www.kasitek.co.za redirecting 301 to the canonical host. Deployment `dpl_Av3UyGyouonJEkArXV7QoMQWxvbC` was promoted and holds `kasitek.co.za`, `www.kasitek.co.za`, `kasitek-app.vercel.app` and `kasitek-app-iamenochchirimas-projects.vercel.app`. Production inputs are `CORE_API_BASE_URL=https://api.kasitek.co.za`, `NEXT_PUBLIC_AGENTS_PUBLIC_URL=https://agents.kasitek.co.za` and the public Agents widget deployment ID.

Canonical checks: `/` returned 200 with title `KasiTek Labs | Applied AI Lab` and the approved landing heading `AI systems for real-world work.`; `/products/growth`, `/products/agents`, `/about`, `/contact`, `/get-quote`, `/early-access` and `/waitlist` returned 200. `/playground` and `/pricing` returned 307 to `/#products`; existing static assets returned 200, while missing assets, `/.env` and unknown routes returned 404. `/api/waitlist` GET returned 405; POST validation checks with a non-object body reached the real Core API and returned 400 `bad_request` for both `/api/waitlist` and `/api/quote-requests`, with no record created.

Previous production deployment was `dpl_5aeFNXr8MCzjsbP5vJ198rxnLqSN`. Rollback restores that deployment and its aliases.

### Docs

Public URL is https://docs.kasitek.co.za. Deployment `dpl_9gQjj8s25Aa33UfzEi2vdZzuGC9E` was promoted and holds `docs.kasitek.co.za`, `kasitek-docs.vercel.app` and `kasitek-docs-iamenochchirimas-projects.vercel.app`. No production environment variables are required.

Canonical checks: `/`, `/ripple/`, `/ripple/quickstart/`, `/ripple/api/public-v1/`, `/vessel/`, `/nexus/` and `/platform/` returned 200 HTML. Existing `/_astro/*` assets returned immutable 200; missing pages, missing assets and `/.env` returned 404. Legacy redirects returned 308 to their validated destinations, including `/intro` to `/ripple/`, `/workspace/email-sending` to `/vessel/settings-and-email/`, `/operations/clients` and `/ripple/operations/clients` to `/ripple/operations/contacts/`.

Previous production deployment was `dpl_3hjzdHNhDK9m4onCtfHqyN7e9Yfx`. Rollback restores that deployment and its aliases.

## Previously blocked clients

Nexus and Spectra were initially blocked because no production Cloud API or Spectra API origin
existed. That blocker was resolved on 2026-12-27 by deploying the real backends on `kasitek-prod`
with dedicated Postgres databases, migrations, Ory clients and HTTPS routing as recorded in
[`2026-12-27-nexus-spectra-backends.md`](./2026-12-27-nexus-spectra-backends.md). Both frontends
were then configured with their real HTTPS proxy targets, built remotely from the recorded source
SHA, verified as candidates and promoted.

## Release verification and rollback

For each real product, record the prior deployment before promotion, verify real API and identity routes as applicable, and retain its prior alias when blocked. Rollback restores that project's previous verified deployment and related host configuration. Vessel's old portal and tenant routes remain available during canonical-domain transition.

Application analytics events and database schema changes are not applicable to this frontend packaging release. Existing API logs and Vercel deployment logs remain the verification sources. Post-release review is required after each client promotion. Production backend changes, DNS and identity configuration will be recorded separately if needed by a client.

## Vessel canonical host

https://vessel.kasitek.co.za serves the current Vessel landing with HTTP 200. Legacy portal document URLs redirect with 308 and preserve paths/queries. Legacy API routes and existing tenant wildcard hosts remain routed without redirect. Ory accepts both canonical and legacy callbacks and logout origins. Image kasi-agency-api:47a9c03 adds the origin transition.

Verification found a pre-existing logout error: Hydra requires an ID token hint when returning to the app. The local session cleared but the provider displayed `invalid_request` because `post_logout_redirect_uri` was sent without `id_token_hint`.

## Vessel partner logout repair

Backend repair source commit is `2baed99deb955e1f878e710d461bfab15e1f21d7`. Agency sources match that commit exactly; the image build restored only the unrelated `products/spectra/web/package.json` manifest to its lockfile-matching `47a9c0398` version. Image `kasi-agency-api:2baed99` (`sha256:09e72235899394c9ccfea2270ad8d1895f2bcf444d6b4d3a3af10519ca3a76a8`) was built remotely on `kasitek-prod` and deployed to existing Coolify service `kasitek-agency` (`4mt27qzcqsb2mw01wqfc7dat`) at `2026-12-27T08:32:47Z` for both `agency-api` and `agency-analytics-worker`. Only the two image tag lines changed from the previous `kasi-agency-api:47a9c03` compose; environment files, data, canonical routing and wildcard routing were preserved.

Additive migration `20261227120000_agency_partner_session_id_token.sql` adds nullable `agency_partner_sessions.id_token TEXT`. Production schema verification confirmed both the `id_token` column and migration row `20261227120000`. Partner OIDC callback stores the verified ID token server-side with the session, never returns it from session APIs, and clears it on single-session logout, all-device logout and backchannel logout. Single-session logout now sends `id_token_hint` with `client_id` and the canonical `post_logout_redirect_uri` to Hydra. Sessions without a stored ID token (including pre-migration sessions) fall back to the local Vessel partner login URL instead of sending an invalid Hydra logout request.

Credential-free production checks after deployment:

- `https://api-tenants.kasitek.co.za/health` returned `200` and `https://vessel.kasitek.co.za/` returned `200`.
- `https://portal.kasitek.co.za/app/businesses` returned `308` to `https://vessel.kasitek.co.za/app/businesses`.
- Partner logout without `Origin` returned `401`; `Origin: https://evil.example` returned `401`.
- Partner logout with canonical `Origin: https://vessel.kasitek.co.za` and no session returned `200` with `Cache-Control: no-store`, a cleared partner cookie and `logoutUrl` at `https://vessel.kasitek.co.za/login?audience=partner` instead of an invalid Hydra URL.
- Partner logout with legacy allowlisted `Origin: https://portal.kasitek.co.za` returned `200` with the same canonical Vessel fallback URL.
- Hydra still returns `invalid_request` when it receives `post_logout_redirect_uri` without `id_token_hint`; the pre-fix response was captured before deploying.

Focused integration tests cover valid logout URL construction with `id_token_hint`, token confidentiality, revocation cleanup, legacy sessions without an ID token, origin errors, legacy-origin allowlisting, token-exchange errors and backchannel logout. Interactive signed-in logout was not exercised because no production test credentials were supplied; full provider-round-trip acceptance remains unverified until a real partner session runs through Hydra. Rollback restores the prior `kasi-agency-api:47a9c03` service compose; the additive nullable column is safe to retain.

## Release completion

All ten listed frontend projects have been promoted. The Nexus and Spectra backend deployments and additive schema setup are documented separately in [2026-12-27-nexus-spectra-backends.md](./2026-12-27-nexus-spectra-backends.md). Vessel's logout backend repair is deployed as recorded above. Interactive production sign-in, workspace mutations, authenticated uploads/streams and provider logout were not verified using a real user account. Console has no data API; its unavailable state remains intentional and is not a full signed-in data integration.

Exact deployed source revisions are preserved with deploy/frontends and deploy/vessel Git tags. Concurrent Spectra design work remains separate from this release and must be verified before any later promotion.
