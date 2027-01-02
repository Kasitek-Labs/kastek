# Shared chat integration audit (#169 / #170)

Date: 2026-12-29. Read-only code audit against the checklists in
`Kasitek-Labs/kasitek#169` and `#170`. Baseline branch: `feat/shared-chat-ui` at
`951cdbea4` (includes `ae18d5166`, `9913830c4`, `74147f401`; parent reasoning
picker committed in `951cdbea4`). Design baseline: `5b3d7d4` plus `8d24b13`. No
live/browser run was executed for this audit. Findings are from source, tests
present in the tree, and issue checklists. Do not treat unit tests alone as proof
of completion.

Local design override: root `package.json:92` and `pnpm-lock.yaml:12,2571,10349`
currently pin `@kasitek/design` to
`file:/home/enoch/aworkspace/design/packages/design`. That override is explicitly
authorized by the user for visual polish and intentionally uncommitted until the
design publish is approved; it is not a guardrail violation. Release status
remains pending: `@kasitek/design` publication/bump per #169 Phase 2.1 has not
been approved/performed, and the override must not be committed as the release
dependency.

## Verified corrections after the baseline audit

- Nexus picker effort controls and session payloads are wired in `951cdbea4`.
  All 187 Nexus unit tests passed, plus a focused real-browser picker test with
  asynchronous saves, effort restoration, unsupported-model reset and Auto.
- Design fixes `5b3d7d4` and `8d24b13` preserve labels for paginated selections
  and keep the effort chooser open during saves. All nine chat-seam checks passed.
- Managed inference `1ff5b74df` preserves explicitly advertised effort levels
  and validates and forwards selections to OpenRouter. Cloud API typecheck and
  54 tests passed. Three database tests were skipped.
- Spectra `ac792cdfc` gates New chat for viewers and advertises Agno's current
  adapter as non-streaming. Six chat API tests and the web typecheck passed.
- Nexus's old chat fallback was removed in `7ea14f32c`. Focused typecheck,
  19 unit tests and two shared-chat browser tests passed. Dead fallback CSS and
  outdated rollout documentation were cleaned up in `79eccee3a`.
- Reasoning execution is committed in Runtime `54d25b4` and Agent Server
  `798dc9f`. Provider metadata, model validation, draft/live session persistence,
  runtime requests and Nexus Default now use the agreed fields.
- The local session migration was applied and services restarted. Live OpenRouter
  discovery returned advertised levels for `moonshotai/kimi-k3.2-flash`; an
  empty verification session saved/reloaded `max` and cleared it with Auto.
  The session was deleted afterward. No inference call was made.
- These verified fixes complete the picker reasoning path. They do not establish
  full completion of the separate #169/#170 audit checklist.

## Verdict summary

- **#169 is partial; release pending.** Nexus `AgentChat` / `ActivityTrace` and
  Dashboard `contextual-assistant.tsx`, plus Spectra trial trace/transcript, use
  `@kasitek-labs/ui/chat`. But Nexus still has a selectable legacy chat surface
  (root is delegating its removal; not resolved until edits/tests land), another
  model-picker surface remains bespoke, the chat seam is undocumented in
  `packages/ui/README.md`, the Design publish/bump is pending approval, and the
  required live chat browser test is skipped in this environment.
- **#170 is partial.** Managed Nexus/Agno/http-json chat routes, session
  persistence, SSE framing, approvals/trace inspection, and unavailable states
  exist. Direct mode is explicitly not implemented, stale streaming turns are not
  recovered after restart, the required Spectra browser chat tests are absent,
  and root is fixing Spectra viewer New chat and the false Agno streaming flag
  (not resolved until edits/tests land).
- **Activity payload visibility is correct in shared chat surfaces.** Details
  below; the separate developer Activity/inspection screens are not the shared
  conversational activity component.

## Confirmed gaps — #169

### 1. Nexus bespoke fallback — resolved after the baseline audit
- Evidence: `products/cloud/web/src/nexus-ui/features/AgentDetail.tsx:321-330`
  selects `AgentPlayground` when `?legacyChat=1` or localStorage
  `nexus.chat.ui === "off"`; `:558-566` renders `<AgentPlayground>` instead of
  `AgentChat`. `AgentPlayground` starts at `:852` and still renders bespoke
  `.pg-chat-*`, `.pg-msg*`, `.pg-composer` markup (`:1569-1802`).
  `docs/operations/nexus-design-exceptions.md:249-256` explicitly says the old
  `.pg-chat*` CSS remains temporarily for `AgentDetail.tsx`.
- Test evidence: `products/cloud/web/tests/browser/playground.browser.test.mjs:118`
  opts into `legacyChat=1`, so its passing flows exercise the legacy UI, not the
  shared `AgentChat` surface.
- Scope: unfinished migration / retained escape hatch, not an explicitly
  unsupported capability. Decide whether `legacyChat` is a supported fallback; if
  not, remove the branch and CSS; if yes, document the retirement window and add
  shared-seam coverage for it.

### 2. Nexus has another bespoke model picker surface
- Evidence: `products/cloud/web/src/nexus-ui/features/ModelBindingPicker.tsx:118`
  is a custom Popover/Select/command picker, used by
  `AgentsDirectory.tsx:714`, `ProvidersScreen.tsx:1119`, `AgentDetail.tsx:2122`
  and `ActivityScreen.tsx:37` (`ModelBindingSummary`). It does not use the shared
  `ModelPicker`.
- In-scope playground picker is shared: both `AgentChat.tsx:2759` and the legacy
  `AgentDetail.tsx:1779` render `PlaygroundModelPicker`, which uses
  `ModelPicker` (`PlaygroundModelPicker.tsx:9,470`).
- Scope: #169 names only `PlaygroundModelPicker.tsx`, so this is a scope decision
  rather than a checklist miss; if "all Nexus model picker surfaces" is intended
  to converge, `ModelBindingPicker` remains unfinished integration.
- Reasoning picker frontend is committed. See the verified corrections above for
  remaining Agent Server/Runtime work.

### 3. Shared composer attachments/voice are not wired to any product API
- Evidence: `packages/ui/src/chat.tsx` exports `ConversationComposer`,
  `AttachmentList`, `AttachmentChip`, `VoiceInput`, and the design contract
  exposes `attachments` / `onAttach` / `remove` / `retry` and `voice`.
  Neither `AgentChat.tsx` (`:2739-2779`), `contextual-assistant.tsx` (`:331-338`),
  nor `SpectraChatPanel.tsx` (`:702-715`) passes any attachment or voice props.
  No chat upload/transcription handler or route exists in Nexus UI, Spectra
  API/chat adapters, or Dashboard agents code.
- Additional constraint: the design composer only enables rich attachment/voice
  UI for `variant="standard"`/`"agent"`; Dashboard intentionally uses
  `variant="minimal"`.
- Scope: explicitly unintegrated capability end-to-end, not a fake control shown
  today (controls render only when callbacks/voice are supplied). Do not claim
  attachment or voice chat support in product docs/UI until real APIs and error
  states exist.

### 4. Design dependency/documentation delivery items remain open
- `packages/ui/package.json:240` still pins `@kasitek/design` at
  `0.1.0-alpha.0`; #169 Phase 2.1 requires publishing `alpha.1` and bumping the
  single dependency line before merge.
- `packages/ui/README.md` does not document the `./chat` entrypoint or its
  provider requirement, despite #169 Phase 2.3.
- The working-tree absolute `file:` override noted above must not enter git.

### 5. Verification cannot be considered complete from current tests
- `products/cloud/web/tests/browser/chat.browser.test.mjs:90-96` skips the real
  persistent chat browser flow unless `CHAT_E2E_DATABASE_URL` is set and
  `PLAYWRIGHT_SKIP_CHROMIUM` is unset. `playground.browser.test.mjs` runs the
  legacy surface only.
- `packages/ui/test/chat-adapters.test.mjs:175-200` checks named files import the
  seam; it does not cover the legacy Nexus surface, `ModelBindingPicker`, or any
  Dashboard chat surface beyond `contextual-assistant.tsx`.
- Required focused/live browser evidence for #169 is therefore not established by
  the committed unit/static tests alone.

## Confirmed gaps — #170

### 1. Direct mode is not supported
- Evidence: `products/spectra/web/src/lib/chat.ts:144,432-467` marks Direct profile
  and target subjects `DIRECT_CHAT_UNSUPPORTED`; `:480-523` documents that Direct
  servers do not expose interactive chat routes yet. `SpectraChatPanel.tsx:133`
  only enables the session path when `mode === "managed"`. There is no Direct
  chat transport in `products/spectra/web/src/lib/direct.ts`.
- The UI is honest about the state, but #170 Phase 1 explicitly requires Direct
  mode support. Scope: unfinished integration, not a product-declared
  non-interactive target kind. Either implement Direct chat or explicitly descope
  it in the issue and docs.

### 2. Persisted Spectra turns can remain stuck "streaming" after restart
- Evidence: `products/spectra/api/src/workflows/chat.ts:90` keeps active runs only
  in an in-memory `activeRuns` map; `:322-335` persists the assistant turn with
  `status: "streaming"` before awaiting the adapter. After a process restart or
  crash, `GET`/list return that turn as `streaming` indefinitely, and
  `POST .../stop` returns `{ok:true,stopped:false}` without finalizing the stored
  turn (`:565-585`). There is no recovery pass analogous to Nexus
  `markRecoveredMessages` (`AgentChat.tsx:181-191`).
- Scope: session-persistence correctness gap. On load/list, mark orphaned
  streaming turns stopped/interrupted when no active run exists (or reconcile
  with upstream session/run), and cover restart recovery in API tests.

### 3. Read-only workspace role can trigger a failing New chat action
- Evidence: `products/spectra/web/src/components/SpectraChatPanel.tsx:673-681`
  enables "New chat" when a session exists without checking `canRun`;
  `handleNewChat` at `:472-496` does not guard `canRun` and calls
  `deleteChatSession`. The API `DELETE` route requires `canRun`
  (`products/spectra/api/src/workflows/chat.ts:265-267`), so a viewer gets a 403
  error instead of an honest read-only UI.
- Scope: unfinished read-only state handling. Hide/disable New chat when
  `!canRun` or make session reset read-only-safe; add a viewer-role UI test.

### 4. Agno capability flag overstates streaming; capability flags lack tools
- Evidence: `products/spectra/api/src/chat/adapters.ts:230-236` sets
  `AGNO_CAPABILITIES.streaming = true`, but `AgnoChatAdapter.sendTurn`
  (`:1306-1336`) calls the non-streaming `client.runAgent()` Promise API
  (`@kasitek/evals-targets` declares only `runAgent(...): Promise<...>`) and emits
  one `text.delta` after completion. `stopRun()` (`:1420`) is a no-op returning
  `true` (cancellation relies on the abort signal). HTTP JSON similarly declares
  `cancel: true` (`:238-244`) with a no-op stop (`:1685`).
- #170 Phase 3 asks for documented capability flags
  `supportsStreaming` / `supportsTools` / `supportsApprovals` /
  `supportsTraceInspection`. Current `ChatCapabilities`
  (`adapters.ts:44-50`) uses `streaming/approvals/cancel/trace/multiTurn` and has
  no `supportsTools`, so the UI cannot distinguish tool-event support.
- Scope: unfinished adapter contract/UI parity. Wire Agno streaming if available
  or advertise `streaming: false` and label it honestly; add tool capability and
  align tests/docs with the normalized capability set.

### 5. Spectra browser chat verification is absent
- #170 Verification requires Playwright tests in `products/spectra/web/tests/`
  covering live chat against a fixture Agent Server, activity collapse + trace
  toggle, revision switching (`resetKey`), and unavailable-target handling.
- Evidence: `products/spectra/web/tests/browser/` has no chat spec (no references
  to `/chat`, `Inspect trace`, or `spectra-chat` in the browser specs); only
  `products/spectra/web/tests/chat.test.ts` unit tests and API `chat.test.ts`
  exist.
- Scope: required verification gap. Add managed fixture browser coverage before
  marking #170 complete.

### 6. Profile revision switching is implicit
- Evidence: `Chat.tsx` lists every profile installation as a sidebar subject
  (`installations` group) and selects via query params; `selectInitialChatSubject`
  falls back to the first supported installed revision when only `profile` is
  supplied (`products/spectra/web/src/lib/chat.ts:607-664`). There is no explicit
  revision selector in the chat panel/header, and the profile-detail link at
  `Profiles.tsx:607` omits revision/installation.
- Scope: partial against the #170 "profile revision selector" wording; switching
  works when multiple installation subjects are visible, but a link/profile with
  several revisions does not let the user choose an explicit revision in-panel.
  Add revision selection or make the default/by-link revision explicit.

## Confirmed working behavior (do not re-open as gaps)

- **Activity payload visibility in shared chat:** Nexus
  `chatAdapters.ts:178-183,206-262` maps only public labels/status/errors and
  omits `input`/`output`/`details`; `runActivity.ts:217-330` allowlist-strips
  events; `AgentChat.tsx:250-256` strips `pending_approvals` from `latestRun`.
  Spectra client `lib/chat.ts:537-543` omits raw activity payloads; server
  `adapters.ts:305-329` strips trace payloads via `toPublicActivityStep` /
  `stripTracePayloads`; `workflows/chat.ts:98-105` strips turns returned in
  session/list responses. Full trace payloads are exposed only by the explicit
  turn trace route (`workflows/chat.ts:683-694`, `canRead`), matching the
  Inspect trace intent. Nexus `ActivityScreen.tsx:540-547` is a separate
  developer Activity detail and renders explicitly redacted payloads built in
  `store.tsx:567-589`, not shared chat activity.
- **Nexus model unavailable/readOnly:** `PlaygroundModelPicker.tsx:111-127`
  marks unsupported catalogues or live deployments without an active/known
  connection read-only, with `readOnlyLabel` fallback in
  `chatAdapters.ts:462-474`; unavailable models (working-tree reasoning change)
  are filtered in `handleChange` and model metadata; tests cover read-only/error
  mapping (`chat-adapters.test.ts:324-328`). Legacy `AgentDetail.tsx:1779-1797`
  still passes its own live model shape rather than the `resolveLiveModelBinding`
  helper used by `AgentChat`; keep both paths checked if legacy remains.
- **Spectra unavailable/readOnly states:** non-interactive fixture/CLI/uninstalled
  subjects return structured codes and render an unavailable notice
  (`SpectraChatPanel.tsx:618-648`); read-only workspace roles get disabled
  composer/readOnly label and trace access, except the New chat bug above.
- **Session persistence:** Nexus is server-backed (`AgentChat.tsx:639-663,700-730`,
  `markRecoveredMessages` at `:181-191`) with existing chat models/archive
  actions; Spectra managed sessions persist through workflow collections
  (`workflows/chat.ts:169-175,185-255`) and the panel reloads the latest session
  for the subject (`SpectraChatPanel.tsx:137-166`). Dashboard
  `contextual-assistant.tsx` is intentionally ephemeral (local deterministic
  `answerAssistantQuestion`, state resets on scope key/open:
  `contextual-assistant.tsx:59-68,508-512`); it has no server chat backend.
- **Dashboard in-scope assistant:** `contextual-assistant.tsx:7-11,295-396` uses
  `ConversationLayout`, `MessageBubble`, `ConversationComposer variant="minimal"`,
  and `ChatMessageContent format="plain"`; its draft Textarea/handoff form is a
  proposal workflow, not a chat composer.

## Scope classification notes

- **Unfinished integration:** Nexus `legacyChat` surface; Nexus
  `ModelBindingPicker` consolidation if in scope; package dependency bump and
  README docs; Spectra Direct mode; Spectra orphaned streaming recovery; Spectra
  viewer New chat; Spectra Agno streaming/capability flags; Spectra browser chat
  tests; explicit revision selector.
- **Explicitly unsupported/non-interactive by product design:** Spectra fixture
  targets, CLI targets, uninstalled profile revisions, and non-interactive
  Direct subjects fail closed with structured reasons. Shared composer
  attachments/voice are not wired to any API yet; do not present them as a
  supported product capability.
- **Out-of-#169-checklist but active Dashboard chat pathway:**
  `packages/dashboard/src/shared/agents/agent-detail-page.tsx:1039-1245` renders a
  separate bespoke `.agent-chat-*` Chat tab with its own composer/session
  sidebar and store-backed messages (`store.chats`, e2e coverage
  `packages/dashboard/test/e2e/agents.spec.ts:124-161`). #169 only names
  `contextual-assistant.tsx`; decide whether this Dashboard chat surface is
  intentionally outside the shared seam or an omitted migration path.

## Actionable checks before claiming completion

- [x] Remove/retire `AgentDetail.tsx` legacy chat branch and `.pg-chat*` CSS, or
      document it as supported with shared-seam tests; stop relying on
      `?legacyChat=1` browser coverage for playground flows.
- [ ] Decide `ModelBindingPicker` scope; if in scope migrate it to shared
      `ModelPicker` (including manual-entry/footer/read-only parity).
- [ ] Publish/bump `@kasitek/design` per #169 Phase 2.1; ensure no `file:`
      override is committed; document `./chat` in `packages/ui/README.md`.
- [ ] Wire attachments/voice only after real chat upload/transcription APIs and
      error/retry states exist; otherwise explicitly mark unsupported in product
      UI/docs.
- [ ] Implement Direct chat transport or formally descope it in #170 and docs.
- [ ] Recover orphaned Spectra "streaming" turns on load/restart and make
      New chat respect `canRun`; add viewer/restart tests.
- [ ] Correct Agno/HTTP capability flags and add `supportsTools` (or equivalent)
      to the normalized contract; test streaming claims.
- [ ] Add Spectra Playwright chat tests (fixture Agent Server live chat, activity
      collapse + Inspect trace, revision/subject switching, unavailable target)
      and run the real Nexus `chat.browser.test.mjs` with database configured.
- [ ] Verify explicit revision selection/default behavior from profile links.
