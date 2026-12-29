# Oracle staging frontends

The staging edge serves Growth, Agency, Console, Cloud, Spectra and Docs from the static image.
Admin and Labs require Next.js servers for their API routes.
The edge proxies those two hosts to `admin-web:3001` and `labs-web:3007` on
`kasitek_stage_mesh`.

| Host | Application |
| --- | --- |
| staging-app.kasitek.co.za | Growth |
| staging-portal.kasitek.co.za | Agency |
| staging-admin.kasitek.co.za | Admin |
| staging-labs.kasitek.co.za | Labs |
| staging-docs.kasitek.co.za | Docs |
| staging-console.kasitek.co.za | Console |
| staging-cloud.kasitek.co.za | Cloud |
| staging-spectra.kasitek.co.za | Spectra |

## Build and start

Run from this directory with the release identifier set to the source commit SHA.

```sh
export STAGING_UI_RELEASE=$(git rev-parse HEAD)
docker compose build
docker compose up -d
```

The Compose file requires existing runtime environment files
`/opt/kasi-staging/env/admin-web.env` and `/opt/kasi-staging/env/labs-web.env`.
Override their locations with `STAGING_ADMIN_ENV_FILE` and `STAGING_LABS_ENV_FILE`.
Admin needs staging backend URLs, the admin service secret and its frontend URL.
Labs needs its staging Core API URL. See each app's `.env.example` for additional
mail and authentication settings. Never supply live payment credentials.

The Dockerfile-specific ignore files exclude local environment files and build
outputs while including all frontend and shared package sources. No secrets belong
in build arguments. Console's OIDC authority defaults to staging Auth and its
public client is `kasitek-console-public`. Register its `/callback` redirect and
logout origin in staging Hydra before verifying sign-in.

Console uses its own origin as the API base. The tunnel must route its `/api/`
requests to Growth. Cloud and Spectra use same-origin APIs by default. Supply
`STAGING_CLOUD_API_BASE` or `STAGING_SPECTRA_API_BASE` at build time when using
separate API hosts. DNS, tunnel ingress, API services, allowed origins and OIDC
clients are external dependencies of this Compose file. Serve only the UI traffic
through the static edge and preserve existing API ingress routes. Register all
eight hosts on the staging tunnel. The retired standalone Agents host and image were removed from
this Compose stack. Admin `/api/` traffic must reach its Next.js
server, replacing the earlier operations API placeholder routing.

## Verification and rollback

Build all three image targets, wait for Admin and Labs health checks, and validate
`nginx -t` before switching the tunnel's web origin. Check each root URL and a
nested route, static assets, sign-in, and authenticated API requests. A successful
HTML response alone does not establish working product APIs or billing. The Docs
server returns 404 for missing routes instead of serving SPA HTML.

Record source SHA, image IDs, tunnel configuration revision and smoke results with
the deployment. Keep the previous images and tunnel configuration until smoke
checks pass. Roll back by restoring the previous image tags and ingress routes.

The change adds no API schema, migrations, analytics events or product feature
flags. Those release concerns are not applicable. Existing container logs and
health checks provide deployment failure signals. Payment testing requires an
independently deployed billing service configured in Paystack test mode.
