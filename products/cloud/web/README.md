# KasiTek Cloud web

Commercial KasiTek Cloud client for connecting self-hosted Agent Servers and managing KasiTek-hosted deployments.

The visual foundation (`src/styles/app.css`, `src/components/ui.tsx`) was seeded from the open-source KasiTek Agents console UI, with a new cloud-specific information architecture and API layer.

## Run

```sh
pnpm --filter @kasitek/cloud-web dev
```

Or from the repository root:

```sh
pnpm dev:cloud-api
pnpm dev:cloud
```

Open `http://127.0.0.1:3160`. The Vite dev server proxies `/api` and `/health` to `CLOUD_API_PROXY_TARGET` (default `http://127.0.0.1:4160`).

## Routes

- `/`: workspace overview
- `/hosts`: connected and managed Agent Servers
- `/hosts/connect`: connect an external Agent Server
- `/hosts/:hostId`: connection detail, health check and agent list
- `/deployments`: managed deployment records
- `/usage`: usage and plan entitlements
- `/settings`: account, workspace creation and theme

## Verify

```sh
pnpm --filter @kasitek/cloud-web typecheck
pnpm --filter @kasitek/cloud-web build
```
