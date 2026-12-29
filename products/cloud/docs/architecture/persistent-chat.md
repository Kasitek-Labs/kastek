# Nexus Chat (persistent agent chat)

Owner: Nexus web platform. Status: implemented behind the Chat UI rollback flag; local/pilot verified with isolated services.

## UX contract

- **Ordered activity.** Public assistant commentary appears directly above its associated actions, grouped by message and tool-call IDs. Parallel calls remain together and retries update their original action; repeated tools never merge across message groups. Completed runs collapse to “Completed”. Earlier activity folds by complete groups. Live and reopened traces use the same public message boundaries; private provider reasoning is not rendered. The final answer remains separate from commentary, and pending approvals remain available.

- **Context usage.** A circular meter beside the composer shows the latest session context estimate as a percentage of the model context window. Hover or keyboard focus exposes estimated tokens and capacity. It updates on runtime `context.usage` events, including after compaction, and reload restores the last reported session usage. Missing telemetry displays an unavailable state rather than a fabricated estimate. This is active model input, not cumulative billing usage.

- **Chat is the first agent tab.** Configure, Activity and Versions remain. `/agents/{id}/chat` is canonical; old `/agents/{id}/playground` links redirect to Chat. Debugging stays available on demand through Activity links (header button and side panel).
- **Mode default and labels.** Deployed agents default to Live; Draft-only agents default to Draft. The last mode per agent is remembered per identity. Switching mode is explicit and starts a new chat context; mode is never changed silently while a chat is open. Live actions and Draft sandbox are labelled with distinct callouts.
- **History sidebar.** Collapsible on desktop and a drawer on mobile, with New chat, search, Active/Archived filter, recency groups (Today/Yesterday/Previous 7 days/Older), active selection, inline rename, archive/restore and confirmed delete. Composer remains visible; messages get the main area.
- **URLs and refresh.** The selected chat and mode are in the URL (`?chat=<sessionId>&mode=live|draft`). Refresh restores the chat after authorization; browser Back/Forward updates selection. Entry without a chat link opens the most recent chat when present. Unavailable/deleted/foreign chats show an explicit unavailable state instead of a blank chat.
- **Chat rendering and controls.** Markdown/code copy, searchable model picker with per-chat selection, Stop, Retry on failed turns (distinct attempt, no duplicate user message), **Continue generating** only when the persisted final reply was genuinely truncated for output length, reconnect banner/button, older-message pagination with scroll preservation, accessible live log announcements and keyboard/focus support.
- **Output length.** The Chat UI does not request or impose a default output limit; the selected agent model and provider own that decision. A provider length stop persists on the transcript and keeps the manual continuation affordance after reload. Continuation adds a hidden prompt and a new assistant message; it never auto-retries, replays or resumes pending tool calls.
- **Version tracking.** Live chats follow the agent's currently active deployment on each new message, including rollback, while keeping the same chat ID and history. The Chat header shows the version the next message will use (or the pinned version with a Pinned badge), and inline transitions mark turns that ran on a different version. In-flight runs keep their original version. Draft chats remain on the saved draft and API/evaluation chats can pin a deployment explicitly.
- **Distinct states.** Loading, offline, unauthorized/revoked access, empty and unavailable history are separate states. Identity/transport changes immediately clear visible chats/messages and reload for the new identity. Older servers without chat history get an explicit "Temporary chat" label.

## Persistence and auth boundaries

Nexus keeps only in-memory caches of chat summaries/messages. Saved chats live on the connected Agent Server (`/v1/sessions`). Cloud remains the account/workspace/host-routing layer and proxies paired requests with short-lived DPoP tokens; no chat content is copied into the Cloud control plane. Agent Server derives ownership from the verified Cloud/issuer/workspace/subject subject, not rotating tokens or pairing IDs. Embedded browser sessions use host-verified business subjects or are isolated by service principal.

Draft mode uses durable `/v1/sessions?mode=draft` history with the latest saved draft each turn and temporary sandbox resources; it never moves messages into Live when the draft is published/deployed. Draft execution strips memory bindings; memory-enabled recall stays opt-in.

Delete removes chats from history, search, context and streams immediately; Agent Server's `pnpm cleanup` job hard-purges soft-deleted chats after `CHAT_PURGE_RETENTION_DAYS` (defaults to `RETENTION_DAYS`, 30 days), skipping legal holds and chats with in-flight work. Usage/cost records, evaluation evidence, audit logs and backups follow their separate retention policies.

## Feature flag and rollback

AgentChat is the shared chat surface. The former browser overrides
`nexus.chat.ui` and `?legacyChat=1` have been removed.
`/playground` routes redirect to `/chat`.

## Pilot and measurement

Pilot locally with Lina and an isolated second account on isolated Agent Server/Postgres services (no production changes or pushes). Measure save failures, duplicate sends/idempotency replays, `CHAT_BUSY`, reconnect failures/successes, list/detail latency, stop/delete outcomes — never log message content, titles, prompts or provider secrets.

## Verification

- `pnpm --filter @kasitek/cloud-web typecheck`, `test`, `build`.
- Real browser E2E: `products/cloud/web/tests/browser/chat.browser.test.mjs` (isolated Vite fixture + real isolated Agent Server/Postgres + Playwright; requires `CHAT_E2E_DATABASE_URL`). Covers desktop/mobile, reload, two chats with different models, history actions, Draft, reload mid-stream/reconnect, Stop, Retry, ownership isolation/identity reset/revoked access, long transcript pagination/scroll preservation, and Live deploy/rollback with inline version transitions, pinned-chat header and in-flight version retention.
- Shared chat and ignored legacy-override regression: `products/cloud/web/tests/browser/playground.browser.test.mjs`.
