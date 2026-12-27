# Vercel frontend release · 2026-12-27

Owner approval covers production frontend deployment, the four additional Vercel projects and the Vessel canonical-domain change. Risk is standard. Platform version is 0.9.11. Releases use each deployment's recorded source SHA. No database migrations are part of the frontend rollout.

| Client | Project | State | Source SHA | Deployment |
| --- | --- | --- | --- | --- |
| Demo | kasitek-demo | Promoted and verified | 5298d01e68680cc8178206667935b20cd430c35b | dpl_Hwhz3AhnXGMZRBBV7QjsLfMhddF5 |
| Nexus | kasitek-nexus | In progress | Pending | Pending |
| Spectra | kasitek-spectra | In progress | Pending | Pending |
| Console | kasitek-console | In progress | Pending | Pending |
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

## Release verification and rollback

For each real product, record the prior deployment before promotion, verify real API and identity routes as applicable, and retain its prior alias when blocked. Rollback restores that project's previous verified deployment and related host configuration. Vessel's old portal and tenant routes remain available during canonical-domain transition.

Application analytics events and database schema changes are not applicable to this frontend packaging release. Existing API logs and Vercel deployment logs remain the verification sources. Post-release review is required after each client promotion. Production backend changes, DNS and identity configuration will be recorded separately if needed by a client.
