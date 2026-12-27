# Vercel frontend release · 2026-12-27

Owner approval covers production frontend deployment, the four additional Vercel projects and the Vessel canonical-domain change. Risk is standard. Platform version is 0.9.11. Releases use each deployment's recorded source SHA. No database migrations are part of the frontend rollout.

| Client | Project | State | Source SHA | Deployment |
| --- | --- | --- | --- | --- |
| Demo | kasitek-demo | Promoted and verified | 5298d01e68680cc8178206667935b20cd430c35b | dpl_Hwhz3AhnXGMZRBBV7QjsLfMhddF5 |
| Nexus | kasitek-nexus | Blocked: no production Cloud API origin | Pending | Pending |
| Spectra | kasitek-spectra | Blocked: no production Spectra API origin | Pending | Pending |
| Console | kasitek-console | Promoted and verified | 5298d01e68680cc8178206667935b20cd430c35b | dpl_4t4KUYKkqrJGrEeUM2aiGe1pWKDN |
| Vessel | kasitek-portal | Canonical domain cutover in progress | Pending | Pending |
| Ripple | kasitek | In progress | Pending | Pending |
| Agents | kasitek-agents | In progress | Pending | Pending |
| Admin | kasiai-admin | In progress | Pending | Pending |
| Labs | kasitek-app | In progress | Pending | Pending |
| Docs | kasitek-docs | In progress | Pending | Pending |

## Demo evidence

Public URL is https://kasitek-demo.vercel.app. This is the offline demonstration app. Production build succeeded remotely. Canonical URL returned HTTP 200 without authentication or a noindex header. Browser checks covered Ripple and Vessel demo entry, offline navigation, direct routes and absence of Lab controls. API routes and missing assets returned 404. No backend or external calls were made.

The bundle includes dormant Lab code, gated off and unreachable in the verified public UI. Removing those strings from the bundle is a separate build cleanup.

No prior production deployment existed for this project. Rollback is to unpublish its new aliases. The temporary candidate-authentication bypass was revoked after verification.

## Console evidence

Public URL is https://console.kasitek.co.za. Remote source-upload production build from 5298d01e68680cc8178206667935b20cd430c35b succeeded; deployment dpl_4t4KUYKkqrJGrEeUM2aiGe1pWKDN was promoted and holds the canonical domain. Cloudflare hosts console.kasitek.co.za as an unproxied CNAME to 5a34c67e21e355a4.vercel-dns-017.com; Vercel reports the domain verified and not misconfigured.

Vercel production environment sets `VITE_OIDC_AUTHORITY=https://auth.kasitek.co.za`, `VITE_OIDC_CLIENT_ID=kasitek-console-public` and `FRONTEND_URL=https://console.kasitek.co.za`. `VITE_CONSOLE_API_URL` is unset and there is no API rewrite. The public PKCE Ory client `kasitek-console-public` (`token_endpoint_auth_method: none`, no client secret) is registered with redirect URI `https://console.kasitek.co.za/callback` and post-logout URI `https://console.kasitek.co.za`. OIDC discovery advertises `token_endpoint_auth_methods_supported` including `none` and PKCE `S256`.

Canonical checks returned HTTP 200 for `/`, `/callback` and nested SPA routes with `no-store` HTML and the shared security headers, without `X-Robots-Tag` or Vercel SSO. `/api` and `/api/*` returned 404, missing assets and source maps returned 404, hidden files returned 404, disallowed methods returned 405, and existing `/assets/*` returned immutable 200. The bundle references the Ory issuer and public client ID and contains the fail-closed and Console-data-unavailable states; no Console API origin is configured. An authorization request for the canonical callback returned 302 to the Ory login endpoint, while unregistered callbacks were rejected.

Interactive sign-in and signed-in Console data were not exercised because no test credentials were supplied and no Console API exists; a signed-in session is expected to show Console data unavailable. No prior production deployment existed for this project before the rollout. The temporary candidate-authentication bypass was revoked after verification; rollback is to unpublish the new aliases.

## Blocked clients

Nexus and Spectra were not configured, deployed or promoted. Recheck on 2026-12-27 found no production Cloud API or Spectra API service in Coolify (`kasitek-prod`), Railway `KasiTek` or GCP Cloud Run, no matching container or `/opt/kasi/*.env` file, and no `cloud-api` or `spectra-api` DNS record. `CLOUD_API_PROXY_TARGET` and `SPECTRA_API_PROXY_TARGET` require real HTTPS origins; inventing a backend is prohibited. Both projects remain without production environment variables, deployments, domains or aliases until a real production backend origin exists.

## Release verification and rollback

For each real product, record the prior deployment before promotion, verify real API and identity routes as applicable, and retain its prior alias when blocked. Rollback restores that project's previous verified deployment and related host configuration. Vessel's old portal and tenant routes remain available during canonical-domain transition.

Application analytics events and database schema changes are not applicable to this frontend packaging release. Existing API logs and Vercel deployment logs remain the verification sources. Post-release review is required after each client promotion. Production backend changes, DNS and identity configuration will be recorded separately if needed by a client.
