---
title: Service deployment ownership
owner: platform-ops
last_reviewed: 2026-11-02
---

# Service deployment ownership

This monorepo contains Growth, Agency, Nexus, Spectra, Analytics, Labs and central Admin source.
Source changes do not modify hosted services or authorize deployment.

Growth web/API use products/growth/web and products/growth/api. Growth's independent workers use
the process modes listed in the API README. The optional Growth agent execution connection targets
an Agent Server deployment owned by the independent
[`Kasitek-Labs/agents`](https://github.com/Kasitek-Labs/agents) repository; normal Growth startup
does not require it.

The retired standalone Agents API/worker source, its Restate runtime and `infra/agents-runtime/`
were removed from this monorepo. Agent Server images, worker versions and database setup are owned
by the independent `Kasitek-Labs/agents` repository. Retired Temporal, installation gateway and old
private HMAC deployment commands are not supported.

Use separate databases, credentials, domains, service keys and telemetry destinations per
environment. Backend calls authenticate independently. Public widget deployment/origin settings
are explicit, while internal product commands use the approved service trust configuration.

Before a separately authorized hosted rollout, record exact code/schema/worker artifacts,
environment ownership, configured readiness checks, current permission mappings and disable plan.
Apply source migrations only to the intended environment with a matching source cutover.
The obsolete Growth widget-table removal must never reset Growth's business database.

The repository's `infra/backend/README.md` defines explicit monorepo build arguments, start
commands, runtime migration files and health paths for Growth, Agency, Billing, Analytics,
Operations and Product Telemetry. Agent Server is built and deployed from its own repository.
These packaging files do not establish hosted deployment readiness or change live service
settings.

## Production Identity

Human sign-in uses `https://auth.kasitek.co.za`. Configure the exact Hydra issuer and keep both admin APIs private. Production Ory images (`kastek-ory-kratos`, `kastek-ory-hydra`, `kastek-ory-bridge`, `kastek-ory-ui`, `kastek-ory-proxy`) are rendered from `production` environment secrets and pushed by the approved production deploy job; `kasitek-identity` then rolls them out through the Coolify verification and rollback path. See `infra/identity-ory/README.md`.

## Hosted CD migrations and verification

The GitHub Actions `Build and deploy` workflow updates Coolify compose services with immutable GHCR image tags. A push to `main` deploys staging only; production requires `workflow_dispatch` with `deploy_production` and the `production` environment approval.

Before an API release unit starts, the Coolify compose stack runs a one-shot migration service whose successful completion gates the API and worker containers (`depends_on: condition: service_completed_successfully`). Growth uses the packaged `kastek-growth-migrate` image to run `prisma migrate deploy` with `DIRECT_URL` derived from `DATABASE_URL`; Analytics, Billing, Operations and Product Telemetry run their compiled migration entrypoints from the same release image. Billing's `billing-migrate` service runs `dist/migrate-main.js` and then the idempotent `dist/seed-main.js` before `billing-api` and `billing-worker` start. Agency keeps its advisory-locked startup migration. Migrations must stay expand/contract compatible: rolling back images restores the previous compose configuration and containers but does not reverse applied schema changes.

After triggering Coolify, `scripts/hosting/coolify-deploy.mjs` waits for every updated application to report a fresh running state and checks the public production health endpoints. On verification failure it restores each changed service's previous `docker_compose_raw` and redeploys it. Staging endpoints are IP-restricted to the operator and staging host, so staging verification relies on Coolify application state.

## Database backups

The `kastek-backups` image (`infra/backups/Dockerfile`) packages PostgreSQL 17
`pg_dump`/`pg_restore` and `rclone`. Coolify runs it as a persistent idle container on each
environment's database network (`kasitek-backups` in production, `kasitek-staging-backups`
in staging) and executes `/usr/local/bin/backup-databases` through a Coolify scheduled task
at `0 2 * * *` UTC. The script dumps every database named by `BACKUP_DB_<NAME>_URL` in
custom format, verifies each dump with `pg_restore --list`, and uploads it plus a SHA-256
manifest to the `kasitek-db-backups` Cloudflare R2 bucket under
`postgres/<environment>/<database>/<timestamp>.dump`. A 30-day R2 lifecycle rule deletes
expired objects. Credentials live only in the host env files `/opt/kasi/backups.env` and
`/opt/kasi-staging/env/backups.env`. Restore uses `rclone copyto` to fetch the dump and
`pg_restore --no-owner --no-privileges --dbname <target-url> <dump>` against a scratch or
restored database; applied schema migrations are never reversed by a backup restore.

## Shared production settings

Analytics ingestion and reporting URLs on Growth and Agency use direct Railway references to
`analytics-api.RAILWAY_PUBLIC_DOMAIN`. Production shared variables `NODE_ENV`
and `KASITEK_ENVIRONMENT` centralize environment labels only. Service keys, database credentials,
client secrets and release identities remain independently configured. The Collector endpoint
continues to use its direct service reference. See
`docs/operations/production-email-and-references.md` for rollout and rollback evidence.

## Oracle staging frontends

`infra/staging-web/compose.yml` packages the eight main UIs for the Oracle staging
network `kasitek_stage_mesh`. Growth, Agency, Console, Cloud, Spectra and Docs use the static
Nginx image. Admin and Labs use separate Next.js server images
and receive requests through the same edge. Admin must receive its own API routes
rather than the former operations placeholder ingress. See
`infra/staging-web/README.md` for hosts, build inputs, health checks, external API
and identity dependencies, and rollback steps. Packaging and successful frontend
builds alone do not establish working hosted authentication or product APIs.
