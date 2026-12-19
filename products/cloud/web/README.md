# Nexus web

Commercial Nexus client for connecting self-hosted Agent Servers and managing KasiTek-hosted
deployments. In-app Help links resolve through `@kasitek-labs/docs-help` to
`https://docs.kasitek.co.za/nexus/`.

Shared primitives, styles, feature screens, API/stream helpers and view types come from the published `@kasitek/agents-ui` package (Apache-2.0). Cloud-specific layout and styling live in `src/styles/cloud.css`.

The Nexus landing page uses a standalone dashboard preview with simulated activity. It makes no Agent Server requests.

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

- `/`: Nexus landing page
- `/get-started`: entry page linking to sign-in
- `/login`: sign-in flow (preview access)
- `/overview`: workspace overview
- `/settings/connections`: connected and managed Agent Servers
- `/settings/connections/connect`: connect an external Agent Server
- `/settings/connections/:hostId`: connection detail, health check and agent list
- `/settings/connections/:hostId/workspace`: shared Agent Server workspace (Agents, Activity, Approvals, Applications, Knowledge, Workflows, Evaluations, Memory, Usage, Developers, Settings)
- `/deployments`: managed deployment records
- `/usage`: usage and plan entitlements
- `/settings`: account, workspace creation and theme
- `/hosts`, `/hosts/connect`: redirect to the connection routes above

## Verify

```sh
pnpm --filter @kasitek/cloud-web typecheck
pnpm --filter @kasitek/cloud-web build
```
