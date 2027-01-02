# Nexus tools delivery record

Status: source implementation in shared `main`, operator documentation added; no release or
deployment requested or performed. This record covers the Nexus implementation tracked in
`Kasitek-Labs/kasitek#161` and the Agent Server contracts tracked in `Kasitek-Labs/agents#176`.

Source baseline reviewed for this record: `kastek` `main` at `56e8fb7bf` (docs-only commit
follows), including `547ce786d`, `02fec79f1`, `81b26807b`, `eabb88048`, `a4d4ee381`, `356a2c9f0`,
`a7cb78be6`, `898b4fc6b` and `56e8fb7bf`. Agent Server baseline: `agents` `main` at `6571390`
(PR `#184`), including `ef4776f`, `3a2b624`, `f544d5a` and `6571390`.

## Release record

Change: Nexus Tools workspace for built-in tools, MCP discovery/connections and custom HTTP
connections/actions/imports/tests/assignment, plus operator documentation for the current UI.
This docs change adds `apps/docs/src/content/docs/nexus/tools.md`, its sidebar entry and index
links, a troubleshooting section, and this operations record. No frontend source, tests or Agent
Server code changed in this docs commit.

Owner: Enoch Chirima.

Risk: standard. Tool definitions and credentials remain on the destination Agent Server; the UI
adds authenticated write surfaces for connections, actions and agent draft assignment. No database
migration or release in this change.

Affected services and user surfaces: Nexus shared Agent Server workspace at `/tools` (and legacy
`/applications` alias) and `/tools/:id`; public docs at `/nexus/tools/` and
`/nexus/troubleshooting/`; Agent Server API v1 endpoints `GET /v1/capabilities`, `/v1/tools`,
`/v1/tools/http/*`, `/v1/tools/builtin`, `/v1/http-connections*`, `/v1/connections*`,
`/v1/mcp/catalogue*`, `/v1/mcp/connections*` and agent workspace draft/publish endpoints.

Platform release version or release ID: no release ID assigned. Platform `VERSION` remains
`0.9.11`. The frontend identifies this state by its source commit; Agent Server support is detected
from `GET /v1/capabilities` `tools` flags rather than a semver threshold. The Agent Server build
required for the new operations is `agents` commit `6571390` (package version `0.1.0` is not a
release identity). The 2026-12-27 production release record
(`docs/operations/releases/2026-12-27-nexus-agents-engine.md`) pinned production `agents` to
`ebdf9b9`; no deployment of `6571390` was performed here, and production must not be assumed to
serve the new API contracts until separately upgraded.

API/schema/migration changes: none in `kastek` for this docs change. Agent Server `6571390` carries
additive contracts and migrations `0076`/`0077` from its own delivery; no migration was applied and
no production schema was touched. Nexus stores no tool definitions or credentials for these
features; Agent Server owns them.

Feature flag or rollout method: no feature flag. UI behavior is gated by Agent Server
`capabilities.tools` flags (`httpConnections`, `httpActionBuilder`, `httpImporters`,
`mcpCatalogueSearch`, `builtinMetadata`) and by server permission checks. Recommended rollout is
frontend plus compatible Agent Server as one coordinated release, with staging verification first.
No rollout or deploy occurred in this change.

Analytics events and success metrics: not applicable for this docs-only change; no new analytics
event was added. Delivery acceptance is defined by the issue `#161` and `#176` journeys, not by an
existing dashboard. If product analytics are added later, events must follow the repository
analytics contract; no event names are claimed here.

Logs, metrics, dashboards, and alerts: not applicable for this docs-only change; no new server-side
observability component was added. Agent Server audit records cover tool/connection/import/test
operations and MCP discovery/OAuth lifecycle in the implemented routes. Existing API error
envelopes and request IDs remain the client-visible diagnostics. No new dashboard or alert exists;
new failure modes (capability mismatch, credential rotation failure, uncertain write outcome,
catalogue sync failure) should be watched through Agent Server logs during rollout.

User, API, internal, and operational documentation: public operator guide
[`apps/docs/src/content/docs/nexus/tools.md`](../../apps/docs/src/content/docs/nexus/tools.md),
linked from `apps/docs/src/content/docs/nexus/index.md` and the Nexus sidebar in
`apps/docs/astro.config.mjs`; troubleshooting section in
`apps/docs/src/content/docs/nexus/troubleshooting.md`; this record. Agent Server contract reference
remains `agents/docs/integration/tools-api-contract.md` and
`agents/docs/integration/mcp-catalogue-nexus.md`. The public page marks unfinished verification and
current UI limitations explicitly.

Validation evidence: parent session reported 47 focused helper tests passing at this source
(`tool-bindings` 16, `tool-discovery` 9, HTTP helpers 19, `http-tools-api` 3) and the real-browser
`tools.browser.test.mjs` passing against Agent Server `6571390`, the production Nexus store and a
controlled destination. The browser fixture exercises custom MCP creation with explicit
`includeTools: []`, later-page tool review and explicit acceptance, HTTP connection creation,
manual HTTP action save, draft assignment preserving existing instructions, projected inventory
output excluding `internalCost`, read-only custom MCP disabled state and 390 px no-overflow. These
results were reported by the parent; this docs-only task did not rerun builds, tests, typecheck,
install, server or browser checks, and did not run the docs verification scripts because the parent
owns the verification slot. Full HTTP parity, write approval/denial, credential rotation across two
tools and second-account independence, published-agent version retention through Nexus, keyboard
and server-switching verification remain open (see below). No screenshots or traces were added to
this record.

Rollback or disable plan: deploy a prior Nexus frontend build without changing Agent Server tool
versions, connections, credentials, rotations or revocations. The frontend holds no tool data and
performs no migration; existing published agent versions remain pinned to their Agent Server
`agent_version_tools` versions. If the Agent Server must roll back, follow its own release record
and keep its volumes intact; never restore revoked credentials or permissions by rolling back an
action definition. Because the UI degrades on missing capability flags, a frontend rollback is
independent of the Agent Server upgrade, but the older frontend will not expose the new HTTP
management flows.

Post-release review date: not scheduled; no release. Review after the first staging deployment
that pairs the frontend with Agent Server `6571390`, and before production promotion.

## Issue `#161` checklist audit (source review at `56e8fb7bf`)

This is a source-review audit, not a checkbox update. Checkboxes remain for the parent/owner to
update against verified evidence.

| # | Item | Source status | Evidence or gap |
| --- | --- | --- | --- |
| 1 | Reuse Nexus transport, permissions, shared UI and connection lifecycle | Implemented | `ApplicationsScreen.tsx`, `ToolBindingPicker.tsx`, `toolBindings.ts`; shared transport/epoch and server permission checks. |
| 2 | Map API contracts, document supported versions, show upgrade/setup states | Implemented (docs added) | Capability normalization in `helpers.ts` and `toolBindings.ts`; HTTP panel capability checks in `http-tools/HttpToolsPanel.tsx`; supported versions documented in `nexus/tools.md`. |
| 3 | Scope caches/drafts to server+workspace, discard stale responses, keep creds/execution on destination server | Implemented (switch verification pending) | `useToolDiscovery.ts` epoch/scope guards; `DiscoverPanel.tsx` abort/seq guards; HTTP panel keyed by epoch and remounts; `apiV1` uses active transport. Browser server-switch check not yet run. |
| 4 | Discover, Connected, My tools; preserve Apps/HTTP connections/deep links; built-in/MCP/HTTP offers | Implemented with minor gap | Tabs and Apps preserve `/applications` route alias; `/tools/:id` `ApplicationDetail` remains. Gap: `MyToolsPanel.tsx:64` passes `onOpenConnection`, but `HttpToolsPanel.tsx:48` never uses it, and the HTTP connection list does not link to `/tools/http:<id>` details. |
| 5 | Recommended/Explore paginated search, metadata fields, dedupe, curated-only/stale/empty/refresh states | Implemented (partial browser verification) | `DiscoverPanel.tsx` and `helpers.ts`; helper tests cover search path/dedupe/normalization. Stale/empty/curated-only/refresh browser checks not all recorded. |
| 6 | Built-ins enable with availability explanation; six entries against server response | Implemented (partial verification) | `BuiltinToolsSection.tsx`; per-agent selection in `ToolBindingPicker.tsx`; `normalizeBuiltinTools` uses server response. Six-entry UI/availability browser verification not recorded beyond helper/source checks. |
| 7 | Catalogue/custom MCP, OAuth/token flows, pending redirect handling, cancellation/reconnection/permission | Implemented with verification gap | `ConnectMcpDialog.tsx`, `useToolDiscovery.ts` session-storage pending state, OAuth popup/return handling, `ConnectedPanel.tsx`. Browser evidence covers custom MCP no-auth; OAuth redirect/cancel/reconnect not browser-verified. Custom MCP form has no arbitrary custom-header input (catalogue entries collect required headers). |
| 8 | Review tools with account/description/risk/selection; later-page tools; preserve choices; changed review | Implemented (partial browser verification) | `DiscoveryReviewDialog.tsx`, `useToolDiscovery.ts`; later-page tools and explicit acceptance verified in browser fixture; failed-refresh choice preservation and changed-capability confirmation covered by source/helpers, not browser evidence. |
| 9 | Named connection select or inline create; base URL/auth/optional test; reachability vs authenticated; no health assumption | Partial | `HttpConnectionEditor.tsx` supports auth/base URL and optional health path; `HttpConnectionsPanel.tsx` distinguishes reachability from authenticated proof and reports saved-without-path. **Missing:** no inline connection creation in `HttpActionEditor.tsx:714-740` or `ImportCommitControls.tsx:34-59`; test button calls `testConnection(id, {})` at `HttpConnectionsPanel.tsx:223`, so an ad-hoc read-only test path/method cannot be entered without editing the connection health path. |
| 10 | Auth options including protected headers/signing; mask saved credentials; show dependencies before rotate/disable/delete; no credential persistence | Partial | Auth types in `connectionHelpers.ts:44-50`; write-only secret handling and redaction; `HttpConnectionsPanel.tsx` loads dependencies before rotate/delete. **Action-level signing:** `HttpActionEditor.tsx` exposes an optional collapsed Request signing section that selects an existing workspace secret reference or creates one via `/v1/secret-refs`, storing only `signingSecretRef` in the draft; Agent Server validates tenant-scoped reference existence on validate/save/import, resolves the secret for live tests and runtime HMAC-SHA256 `x-signature`/`x-timestamp`, and keeps connection auth types unchanged. **Gap:** HMAC is not part of connection auth (that requires a new server auth contract); dependencies for MCP removal are not listed, only a generic warning. Lifecycle rotation/disable/delete not yet verified end to end. |
| 11 | OpenAPI, cURL and manual in same editor; HTTP custom only | Implemented with limitation | `HttpToolsPanel.tsx` tabs share `HttpActionEditor.tsx`; imports can open in editor; no HTTP provider catalogue. Connection must be created beforehand (no inline dialog). |
| 12 | OpenAPI file/paste/URL, tags/filter/select, mappings/auth review, unsupported flags, reimport diff | Implemented (partial verification) | `HttpOpenApiImport.tsx`, `importHelpers.ts`, server importer in `agents` `6571390`; helper tests cover grouping/filter/selection/diff/commit. No browser verification of OpenAPI flow; destination selector is existing-connections only; authentication mapping is shown globally/per-operation warnings rather than editable scheme selection. |
| 13 | cURL safe parser, extracted parameters, credential prompts, raw secret not retained, promote literals | Partial | `HttpCurlImport.tsx` uses server parser and masks secrets; literal promotion implemented/helper-tested. **Missing:** detected credentials are redacted metadata chips only (`HttpCurlImport.tsx:359-374`), with no credential prompt or connection creation; only remaining literals are listed, not a full extracted-parameter mapping view. |
| 14 | Manual method/path/inputs, all methods, path/query/header/nested JSON/form mappings from inputs/fixed/context, advanced/simple consistency | Partial | `HttpActionEditor.tsx` and `actionHelpers.ts` cover methods, mappings, form/JSON and context; validation requires non-read retry/approval. **Gaps:** path placeholders do not auto-create editable inputs (server only infers when an input already exists; UI shows `inferredPathParams`); switching a complex draft from Advanced JSON to Builder and saving drops input `properties`, `items`, `enum` and `default` because `inputRowsFromFields`/`draftFromSimpleActionForm` (`actionHelpers.ts:347-355`, `427-439`) retain only name/type/required/description. |
| 15 | Test sample values, masked request/status/duration/field selection/agent output, write preview/confirmation/approval, explain timeouts/uncertain outcomes | Partial | `HttpTestPanel.tsx` implements sample args, validate/preview/live, masked request, status/duration, projection field selection/copy and write confirm. Browser fixture checks read live preview/projection. **Gaps:** test panel only renders raw error code/message (`HttpTestPanel.tsx:445-449`) with no timeout/uncertain-write reconciliation guidance or retry guard; live-write confirmation is a UI dialog plus `confirmWrite` (`HttpTestPanel.tsx:686-722`), while saved-tool approval remains a server execution policy. |
| 16 | Group by connection in agent editor, risk/permissions/version/changes before publish, separate accounts, no silent fallback | Partial | `ToolBindingPicker.tsx` groups by connection, shows status/account/risk/approval/version and marks missing connections unavailable; `AgentPublishReview.tsx` diffs live vs draft configuration and grants. **Gap:** version badges use `/v1/tools` `latest_version` via `toolBindings.ts:993-1000,1153` for both live and draft summaries, not the live agent's pinned `agent_version_tools` version; after a tool edit, the review can show the latest version on both sides instead of the pinned live version. |
| 17 | Inventory connection shared by lookup/update, field limit, denied write, one approval, rotation once, independent second account | Not verified end to end | Source supports projections, approval flags, connection rotation/dependencies and multi-account connections. Browser fixture verifies lookup projection excludes `internalCost`; PATCH write, denied write, single approval, rotation across two tools and second account remain to be exercised through Nexus. |
| 18 | Manual/cURL/OpenAPI parity, published agent version retention, compare results with headless API | Not verified | Helper tests cover builders/import helpers; browser fixture covers only manual lookup and headless preview output. Full parity, published-agent version retention through Nexus and headless result comparison remain open. |
| 19 | Keyboard/mobile/read-only/error recovery/server switching; focused tests; record evidence/docs/rollback and link to agents#176 | Partial | Browser fixture verifies read-only Custom MCP disabled and 390 px no overflow; helper tests listed above; this record and operator guide provide evidence summary and rollback. Keyboard focus/traversal, error recovery, server-switch browser check, screenshots/traces and the GitHub evidence link to `Kasitek-Labs/agents#176` remain for the parent. |

## Remaining work before claiming completion

1. Add inline HTTP connection creation (or document a deliberate product decision to require the
   Connections tab first) and expose an ad-hoc safe connection test path/method where the contract
   allows it.
2. Resolve advanced/simple schema loss and path-input inference gaps in the HTTP action editor.
3. Add cURL credential prompts/connection reuse guidance and show the full extracted mapping if
   required by the acceptance wording.
4. Improve test-panel timeout/uncertain-write guidance and clarify how server approval applies to
   saved tools versus live test requests.
5. Fix agent publish review version semantics so the displayed version is the pinned live tool
   version (or explicitly label workspace latest vs live pin) and detect tool version/risk changes.
6. Wire the saved HTTP connection detail deep link (`onOpenConnection`) and test the legacy
   `/tools/http:<id>` route.
7. Complete the missing journeys (write approval/denial, rotation across two tools, second account,
   import parity, version retention, keyboard/mobile/server switch) and then update issue `#161`
   checkboxes and link the evidence to `Kasitek-Labs/agents#176`.

## Follow-up verification at exact published bindings

The audit above describes the earlier source and remains a historical record.
The following corrections have landed locally and supersede its matching gaps.

- Manual connection creation and path input inference landed in 41729f188.
- Import connection creation, cURL credential prompts, ad-hoc GET/HEAD connection tests,
  saved connection links and uncertain-write guidance landed in 37ccd7047.
- Complex input constraints survive builder edits in 3c2b11d41.
- Custom MCP headers landed in 1f3af2925, with pure helper extraction and type fixes.
- Agent Server b6d7fa5 adds exact published tool bindings to GET /v1/agents/:id.
  Nexus 56891f23b requires these bindings and does not infer pinned versions from timestamps.
  Deploy both repositories together to enable the exact live baseline.
- TypeScript passed in both repositories. Binding/discovery helper tests passed 28/28.
  The broader tools helper suite previously passed 57/57 before the last binding/header changes.
- Real browser fixture passed at 4a5f568d4 against local Agent Server b6d7fa5. It uses
  the production Nexus store, disposable PostgreSQL 18 and controlled HTTP/MCP destinations.
  Checks cover explicit later-page tool acceptance, custom header encryption/no browser storage,
  manual/cURL/OpenAPI authoring and execution, typed cURL promotion, assignment preservation,
  exact published binding metadata, all three tool families, denied/approved writes, rotation,
  disable and independent account, read-only identity, 390px layout and inline-modal Escape.
- Screenshot evidence remains local at /tmp/nexus161-tools-mobile.png.
- A production frontend build passed before the later scoped fixes. Action-level HTTP signing
  support is now implemented in source (optional `signingSecretRef` action field with
  secret-reference selection or creation via `/v1/secret-refs`; server validation/test/save/import
  support and live-test resolution); the final affected build and browser acceptance still need
  to be run. Connection authentication is unchanged and still has no HMAC signing contract.
- Complete version rollback, cancellation and server-switch browser acceptance before closing
  the aggregate issues. No push, deployment or production migrations were performed.


## Final integrated verification

This section supersedes the earlier incomplete-source audit.

Agent Server additions are b6d7fa5 (exact version bindings) and e608435
(action-level signing secret references). The signing implementation uses existing
secret resolvers and HMAC runtime. No credential values enter tool definitions.
Secret-reference management retains the existing admin permission requirement.
No database migration is needed.

The 25 affected backend builder, importer and reusable-auth tests passed, including
an actual expected HMAC signature comparison, missing reference validation, save,
version clearing, import propagation and redaction. All 171 Nexus unit tests passed.
The real browser journey covers typed import execution and immutable published tool
bindings through promotion and rollback. The connection/account actions use controlled
destinations, with no live provider OAuth or external write performed.

The source remains local. Production rollout must deploy both repositories together.
Older servers can display tools, but an exact live permissions baseline requires the
new binding metadata. Rollback deploys the prior frontend/server versions and does not
rewrite published tools, bindings or encrypted credentials.

### Completion evidence

Implementation source is committed in both repositories. Final integrated gates passed
with Node 24, sequential execution and memory caps.

- Nexus unit tests: 171/171.
- Affected Agent Server HTTP builder/import/auth tests: 25/25, including HMAC signature checks.
- Real browser journey: passed with production Nexus store and Agent Server, controlled destinations,
  disposable PostgreSQL 18 and one Chromium worker.
- Final Nexus build and both repository typechecks: passed.
- Scoped Agent Server lint: zero errors, four existing unused-variable warnings in app.ts.
- Product boundaries: 3,174 files passed.
- Documentation verification: passed, including the tools operator guide and navigation.

Cancellation is exposed in HTTP testing and is verified in the browser. Cancelling a live write
retains an uncertain-outcome warning and requires reconciliation before another attempt.
Switching the active server clears prior connection data. Published tool v1 stays pinned after
tool v2 is created; promoting then rolling back restores the prior agent version.

The no-live-provider limitation remains. Real external OAuth, live third-party credentials and
production deployment are outside this controlled acceptance run. Existing Vite chunk-size
warnings remain. Exact binding and action signing capabilities require the accompanying
Agent Server updates. Existing admin restrictions on managing secret references remain enforced.
