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

## Playground chat

The agent Playground keeps conversations in memory, scoped by the active signed-in session, Agent Server transport and agent. Draft and Live modes each have their own thread history. A thread owns its transcript, composer input, error, actual provider metadata, managed-memory subject settings and, for Live conversations, the real Agent Server `/v1/sessions` ID. State is restored when switching agents, modes or threads and is cleared on logout or transport change. Nothing is written to browser storage.

Assistant messages render CommonMark and GFM with `react-markdown` and `remark-gfm` for both draft replies and streamed Live output. Raw HTML is skipped, unsafe link and image protocols are rejected, external images render a click-to-load prompt instead of making an automatic request, and fenced code blocks include a copy action. Wide tables and code blocks scroll inside the message column.

Draft test runs start a fresh sandbox session on every `/v1/agent-drafts/:id/test-runs` request. The first prompt in a thread is sent verbatim; follow-up prompts include bounded recent context from that same thread only (up to 8 messages, 6000 characters total, 1600 characters per message). Live conversations reuse their per-thread session ID across messages.

## Verify

```sh
pnpm --filter @kasitek/cloud-web typecheck
pnpm --filter @kasitek/cloud-web test
pnpm --filter @kasitek/cloud-web test:browser
pnpm --filter @kasitek/cloud-web build
```

`test:browser` includes an isolated Playwright fixture under `tests/fixtures/playground/` that verifies Markdown rendering, XSS handling, click-to-load images, IME/keyboard behavior, draft context isolation, per-thread Live sessions, stop/retry, autoscroll and a small dark viewport without using live workspace services.
