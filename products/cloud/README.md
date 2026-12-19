# Nexus

Commercial client and control plane for Nexus, the KasiTek AI Agents Platform (formerly KasiTek
Cloud). Public guides are at `https://docs.kasitek.co.za/nexus/` and source in
`apps/docs/src/content/docs/nexus/`.

- `web/`: React 19 + Vite commercial client (`@kasitek/cloud-web`). Its shell and component seed started from the open-source Agents console UI in `Kasitek-Labs/agents/apps/console`, then diverged for the cloud control-plane experience.
- `api/`: control-plane backend (`@kasitek/cloud-api`) for accounts, workspaces, Agent Server connections, managed deployments, usage and billing entitlements.

## Local development

The Cloud API defaults to `CLOUD_STORE=memory` in development and listens on `http://127.0.0.1:4160`. The web client runs on `http://127.0.0.1:3160` and proxies `/api` and `/health` to the API.

```sh
pnpm dev:cloud-api
pnpm dev:cloud
```

Development auth accepts optional `x-cloud-account-email` and `x-cloud-account-name` headers and otherwise uses `owner@kasitek.local`. Development auth is rejected when `NODE_ENV=production`; wire Ory before production.

## Backend commands

```sh
pnpm --filter @kasitek/cloud-api dev
pnpm --filter @kasitek/cloud-api test
pnpm --filter @kasitek/cloud-api build
pnpm --filter @kasitek/cloud-api migrate
```

For Postgres persistence, create a dedicated database, copy `api/.env.example` to `api/.env`, set `CLOUD_STORE=postgres`, `CLOUD_DATABASE_URL`, and a 32-byte `CLOUD_SECRET_KEY` (`openssl rand -hex 32`), then run the migration command. Migrations live in `api/schema/` and apply in filename order.

## Boundaries

- The control plane owns accounts, workspaces, memberships, server connection records, managed deployment records, usage aggregation and entitlement links.
- Agent configuration, conversations, runs, knowledge, memory, tools and channels stay in the Agent Server. The control plane talks to servers through their HTTP endpoints (`/health`, `/v1/agents`) and stores only encrypted connection credentials.
- `services/billing` remains the financial system of record. `CLOUD_BILLING_*` wiring is scaffolded but not yet connected.
- See [docs/architecture/control-plane.md](docs/architecture/control-plane.md) for the target shape.
