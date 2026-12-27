# Vercel frontend release · 2026-12-27

Owner approval covers production frontend deployment, the four additional Vercel projects and the Vessel canonical-domain change. Risk is standard. Platform version is 0.9.11. Releases use each deployment's recorded source SHA. No database migrations are part of the frontend rollout.

| Client | Project | State | Source SHA | Deployment |
| --- | --- | --- | --- | --- |
| Demo | kasitek-demo | Promoted and verified | 5298d01e68680cc8178206667935b20cd430c35b | dpl_Hwhz3AhnXGMZRBBV7QjsLfMhddF5 |
| Nexus | kasitek-nexus | Blocked: no production Cloud API origin | Pending | Pending |
| Spectra | kasitek-spectra | Blocked: no production Spectra API origin | Pending | Pending |
| Console | kasitek-console | Promoted and verified | 5298d01e68680cc8178206667935b20cd430c35b | dpl_4t4KUYKkqrJGrEeUM2aiGe1pWKDN |
| Vessel | kasitek-portal | Promoted; logout follow-up in progress | 022739fa0c917ad950236d41355a4c48e1861c2b | dpl_8ZT5zcPUrh6n9qZ4UNfbet4r5k42 |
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

## Blocked clients

Nexus and Spectra were not configured, deployed or promoted. Recheck on 2026-12-27 found no production Cloud API or Spectra API service in Coolify (`kasitek-prod`), Railway `KasiTek` or GCP Cloud Run, no matching container or `/opt/kasi/*.env` file, and no `cloud-api` or `spectra-api` DNS record. `CLOUD_API_PROXY_TARGET` and `SPECTRA_API_PROXY_TARGET` require real HTTPS origins; inventing a backend is prohibited. Both projects remain without production environment variables, deployments, domains or aliases until a real production backend origin exists.

## Release verification and rollback

For each real product, record the prior deployment before promotion, verify real API and identity routes as applicable, and retain its prior alias when blocked. Rollback restores that project's previous verified deployment and related host configuration. Vessel's old portal and tenant routes remain available during canonical-domain transition.

Application analytics events and database schema changes are not applicable to this frontend packaging release. Existing API logs and Vercel deployment logs remain the verification sources. Post-release review is required after each client promotion. Production backend changes, DNS and identity configuration will be recorded separately if needed by a client.

## Vessel canonical host

https://vessel.kasitek.co.za serves the current Vessel landing with HTTP 200. Legacy portal document URLs redirect with 308 and preserve paths/queries. Legacy API routes and existing tenant wildcard hosts remain routed without redirect. Ory accepts both canonical and legacy callbacks and logout origins. Image kasi-agency-api:47a9c03 adds the origin transition.

Verification found a pre-existing logout error: Hydra requires an ID token hint when returning to the app. The local session clears but the provider can display invalid_request. Backend repair is assigned and the release remains incomplete for this flow. No claim of complete interactive sign-in/logout has been made without that fix.
