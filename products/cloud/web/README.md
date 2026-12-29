# Nexus web

Commercial Nexus client for connecting self-hosted Agent Servers and managing KasiTek-hosted
deployments. In-app Help links resolve through `@kasitek-labs/docs-help` to
`https://docs.kasitek.co.za/nexus/`.

Shared primitives, styles, feature screens, API/stream helpers and view types live in `src/nexus-ui/` (migrated from the retired Apache-2.0 `@kasitek/agents-ui` package; see `src/nexus-ui/LICENSE`). Cloud-specific layout and styling live in `src/styles/cloud.css`.

Hosted Nexus uses the shared KasiTek identity (Ory) through the Cloud API `/api/auth/*` routes. Existing local or remote Nexus Agent Servers are connected per workspace with either browser-direct transport (credentials kept in tab memory only) or the cloud proxy (public HTTPS servers only, credential encrypted by the control plane).

The Nexus landing page uses a standalone dashboard preview with simulated activity. It makes no Agent Server requests.

## Appearance and shared design system

Every Nexus surface renders inside one `SharedDesignProvider` from `@kasitek-labs/ui`. The provider owns the shared appearance state, persistence and portal root; Nexus defaults to the system theme with the `nexus` accent, and **Settings → Appearance** exposes the shared theme, accent, density, text/code size, contrast, reduced-motion and reset controls. The shell theme toggle updates the same provider. Appearance is stored under the shared `kasitek-nexus-theme` namespace; an existing `kasitek-cloud:theme` value is migrated before first paint and the legacy key is removed. Workspace selection, pairing/device keys and chat/filter storage remain unchanged.

Console styles load through the layered `src/styles/nexus.css` entry (`theme, base, nexus-legacy, nexus-domain, components, utilities`), with `cloud.css` and `playground-chat.css` scoped to `nexus-domain`. Live Nexus layout rules in `src/nexus-ui/styles/app.css` are in `nexus-legacy` and resolve shared `--kt-*` tokens; there are no local token declarations, console `@font-face` rules or legacy primitive styles. Public landing/auth/preview CSS stays unlayered, scoped and light-only, with its approved cream/ink canvas, Geist Cloud typography and `--nx-*` preview variables.

Controls, overlays, icons and brand marks come from public `@kasitek-labs/ui` exports; product code does not import `@kasitek/design`, `@kasitek-labs/dashboard` or `lucide-react` directly. Retained native semantics, trusted static provider/tool SVG assets and the public boundary are recorded in [`docs/operations/nexus-design-exceptions.md`](../../../docs/operations/nexus-design-exceptions.md). Test fixtures share the same foundation through `tests/fixtures/foundation.tsx`.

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
- `/settings/connections/:hostId/workspace`: shared Agent Server workspace (Agents, Activity, Approvals, Tools/Applications, Knowledge, Workflows, Evaluations, Memory, Usage, Developers, Settings including admin-only **Settings → OAuth apps**)
- `/deployments`: managed deployment records
- `/usage`: usage and plan entitlements
- `/settings`: account, workspace creation and theme
- `/hosts`, `/hosts/connect`: redirect to the connection routes above

## Playground chat

The agent Playground keeps conversations in memory, scoped by the active signed-in session, Agent Server transport and agent. Draft and Live modes each have their own thread history. A thread owns its transcript, composer input, error, actual provider metadata, managed-memory subject settings and, for Live conversations, the real Agent Server `/v1/sessions` ID. State is restored when switching agents, modes or threads and is cleared on logout or transport change. Nothing is written to browser storage.

Assistant messages render CommonMark and GFM with `react-markdown` and `remark-gfm` for both draft replies and streamed Live output. Raw HTML is skipped, unsafe link and image protocols are rejected, external images render a click-to-load prompt instead of making an automatic request, and fenced code blocks include a copy action. Wide tables and code blocks scroll inside the message column.

Draft test runs start a fresh sandbox session on every `/v1/agent-drafts/:id/test-runs` request. The first prompt in a thread is sent verbatim; follow-up prompts include bounded recent context from that same thread only (up to 8 messages, 6000 characters total, 1600 characters per message). Live conversations reuse their per-thread session ID across messages.

The composer includes a compact per-chat model picker next to Send. Each thread owns its model choice; new chats start on the agent's model and any thread can reset to it. The picker opens upward, groups active provider accounts by provider with brand icons, lists discovered models with context sizes and free badges, supports search, pagination, keyboard navigation, loading/error/empty states and stays within mobile viewport bounds in light and dark themes. It reuses `/v1/capabilities`, `/v1/provider-connections` and `/v1/provider-connections/:id/models`, including Nexus Default's `openrouter/free` and discovered free models.

Draft selection is passed only to the sandbox test-run request (`model: { connectionId, model }`). The Agent Server validates the tenant-owned active connection, capabilities and managed free-model restrictions on an ephemeral execution config; stored drafts, versions, deployments and workspace defaults are unchanged. Live selection is available only within the pinned deployment connection through the session model override API, resets to the deployed model with `model: null`, and otherwise renders the deployed model read-only. Serving/requested models stay visible in message traces.

## Verify

```sh
pnpm --filter @kasitek/cloud-web typecheck
pnpm --filter @kasitek/cloud-web test
pnpm --filter @kasitek/cloud-web test:browser
pnpm --filter @kasitek/cloud-web build
```

## MCP OAuth apps

Workspace admins/owners configure the official pre-registered MCP provider families (Google shared by Gmail, Calendar and Drive, Slack, GitHub, Asana, PayPal and Box) in **Settings → OAuth apps**. The panel shows workspace/deployment status, masked client ID with reveal/copy, read-only callback URL and scopes, write-only secret configure/replace flows and remove confirmation with reconnect guidance. The Tools Connect modal no longer asks for per-connection OAuth client credentials; missing apps show setup guidance and members see status without client IDs. Automatic providers such as Linear keep using DCR/CIMD with no app setup. See [Nexus MCP OAuth apps](../docs/mcp-oauth-apps.md).

`tests/browser/playground.browser.test.mjs` exercises the shared AgentChat surface,
verifies removed browser overrides cannot select the old UI, and checks the model picker
in a compact dark viewport. `model-picker.browser.test.mjs` checks effort saves,
restoration, Auto and switching to a model without effort support.
The full persistent-chat journeys in `chat.browser.test.mjs` require
`CHAT_E2E_DATABASE_URL`; they are skipped when that database is unavailable.
