# Channels service

Shared social provider service for Agency and Growth. It owns provider app overrides, OAuth
connections, encrypted tokens, publish jobs, provider webhooks and post insights.

## Scope

Connections and jobs are scoped by `(product, tenant_id)`. Agency may configure a BYOA app at
partner scope; child client workspaces pass `appTenantId` and resolve that app without copying
provider credentials. Growth and Agency never read this database.

## Commands

```sh
pnpm dev:channels
pnpm dev:channels-worker
pnpm migrate:channels
pnpm build:channels
pnpm start:channels
pnpm start:channels-worker
pnpm test:channels
```

`pnpm test:channels` requires `CHANNELS_TEST_DATABASE_URL` pointing at a disposable PostgreSQL
database. Without it, database integration tests are skipped and configuration/signature tests
still run.

## Configuration

See [`.env.example`](.env.example). `CHANNELS_DATABASE_URL`, `CHANNELS_INTERNAL_SECRET` and
`CHANNELS_ENCRYPTION_KEY` are required. Provider credentials are optional and determine which
platform apps are available by default; BYOA overrides are stored and encrypted in PostgreSQL.

## Endpoints

The API exposes signed internal endpoints under `/internal`: provider apps, OAuth start and
callback, connections, publish preflight and jobs, insights and job actions. Provider webhooks are
served under `/webhooks/:provider`. Products receive signed publish callbacks on their own webhook
route.

## Migrations

Apply `migrations/001_channels.sql` then `migrations/002_app_tenant.sql`. Both are additive.
