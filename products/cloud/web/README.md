# Nexus web

Commercial Nexus client for connecting self-hosted Agent Servers and managing KasiTek-hosted
deployments. In-app Help links resolve through `@kasitek-labs/docs-help` to
`https://docs.kasitek.co.za/nexus/`.

Shared primitives, styles, feature screens, API/stream helpers and view types now live in `src/nexus-ui/` (migrated from the retired Apache-2.0 `@kasitek/agents-ui` package; see `src/nexus-ui/LICENSE`). Cloud-specific layout and styling live in `src/styles/cloud.css`.

Hosted Nexus uses the shared KasiTek identity (Ory) through the Cloud API `/api/auth/*` routes. Existing local or remote Nexus Agent Servers are connected per workspace with either browser-direct transport (credentials kept in tab memory only) or the cloud proxy (public HTTPS servers only, credential encrypted by the control plane).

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
- `/login`: shared KasiTek Ory sign-in (required locally and in production)
- `/overview`: workspace overview
- `/settings/connections`: connected and managed Agent Servers
- `/settings/connections/connect`: connect and test an external local or remote Agent Server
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
