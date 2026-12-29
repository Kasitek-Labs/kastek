# Nexus design-system exceptions log

Scope: source-only record for the Nexus shared design-system migration plan section 7
(native/domain exceptions, cleanup and evidence). This log lists each retained exception with
file/line evidence, control, reason, keyboard/accessibility coverage and verification status. It is
not a blanket exemption: obsolete local primitives, duplicate theme writers, legacy tokens and dead
CSS are removed in source, and all 51 TSX files in the reference inventory are accounted for below.

Last source audit: 2026-12-27. Baseline: `main` at `31abf76cf`; integrated source includes B0/B1/P/C/W1/W2/W3
commits through `c0a661713` plus the B7 integration batch. Gate evidence for the final integrated
tree is recorded in section 7.

## 1. Retained native/domain exceptions

| Item | Evidence | Reason | Keyboard / accessibility / verification |
| --- | --- | --- | --- |
| Semantic `<form>` elements (10) | `src/features/ConnectHostPage.tsx:1169,1235`; `src/features/DeploymentsPage.tsx:170`; `src/features/SettingsPage.tsx:124`; `src/nexus-ui/features/ActivityScreen.tsx:921,1132`; `src/nexus-ui/features/AgentChat.tsx:2373`; `src/nexus-ui/features/MemoryScreen.tsx:978,1039`; `src/nexus-ui/features/SettingsScreen.tsx:227` | Preserve native submit, validation, autofill and Enter-key contracts while fields/buttons inside are shared controls. Required by migration plan section 2.4: keep semantic forms, migrate their controls. | Native form submission/validation remains; shared inputs/textareas/selects/checkboxes and submit buttons carry labels and error text. Covered by unit tests and the final browser/visual gate. |
| Native `<label>` wrappers around shared `Checkbox` (6) | `src/nexus-ui/features/AgentDetail.tsx:976`; `src/nexus-ui/features/ApprovalsScreen.tsx:627,703`; `src/nexus-ui/features/ToolBindingPicker.tsx:195,220,272` | Shared `Checkbox` renders a Radix `button[role="checkbox"]` with an `id`; the wrapping native label with matching `htmlFor` preserves the field label text and click-to-toggle affordance without inventing a second label primitive. | Labels are visible and programmatically associated via `htmlFor`/`id`; checkboxes expose `role="checkbox"` and `aria-checked`. Unit/SSR and browser tests use shared checkbox semantics. |
| Native shell/navigation `<button>` composition (12) | `src/app/ProductSwitcher.tsx:84`; `src/app/nav.tsx:146,173,185`; `src/nexus-ui/features/AgentChat.tsx:2555`; `src/nexus-ui/shell.tsx:227,301,312,324,463,482,596` | Retained semantic buttons are custom-unstyled shared `Popover` triggers/menu rows, the shell brand mark button, the shell segmented-control options, the chat history backdrop, and workspace/product switcher rows. Their domain class hooks and custom trigger/row geometry are intentional shell composition; replacing them with default shared button chrome would change the quiet shell appearance. | Native Enter/Space activation; named controls (`aria-label`, visible text), `aria-haspopup`/`aria-expanded`, `aria-current` or `aria-pressed` where applicable. Shared Popover portal/Escape/focus-restore and shell interaction behavior passed the final interaction/visual gate. |
| Native `<a>` links (32 in 12 files) | `src/app/CloudLanding.tsx` (14); `src/app/NexusAuth.tsx` (8); `src/app/ProductSwitcher.tsx:113`; `src/features/ConnectHostPage.tsx:1138`; `src/features/HostDetailPage.tsx:273`; `src/features/OverviewPage.tsx:448`; `src/features/SettingsPage.tsx:206`; `src/features/UsagePage.tsx:348`; `src/nexus-ui/features/AgentChat.tsx:2942`; `src/nexus-ui/features/MarkdownContent.tsx:174`; `src/nexus-ui/features/OAuthAppsPanel.tsx:308`; `src/nexus-ui/features/PlatformInferenceCard.tsx:188` | Navigation, external/docs/terms/mailto links and sanitized Markdown links stay semantic anchors. Button-like navigation uses shared `Button asChild` where appropriate; public landing/auth anchors are part of the approved public boundary. | Links remain focusable and keyboard operable with visible focus; external links keep safe `rel`; Markdown URLs still pass `sanitizeMarkdownUrl`; anchor underline isolation verified in browser/interaction checks. |
| Semantic landmarks: `<nav>` (2), `<main>` (2), `<header>` (2), `<aside>` (2) | `nav`: `src/app/CloudLanding.tsx:114`, `src/features/HostDetailPage.tsx:226`; `main`: `src/app/CloudLanding.tsx:112`, `src/app/NexusAuth.tsx:37`; `header`: `src/app/NexusAuth.tsx:28`, `src/nexus-ui/features/OverviewScreen.tsx:44`; `aside`: `src/nexus-ui/features/AgentChat.tsx:2268,2956` | Page-level landmarks and chat/agent side rails are semantic layout wrappers around shared controls; public landmarks preserve the approved public markup, and console pages stay inside the shared `AppShell`/`Sidebar` composition. | Landmarks have accessible names where needed (for example breadcrumb `aria-label="Breadcrumb"`), preserve heading order and remain reachable by skip link/assistive navigation. No duplicate main landmarks; checked by the visual/accessibility pass. |
| Native `<pre>`/`<code>` in Markdown and prose (1 `pre`, 6 `code`) | `pre`: `src/nexus-ui/features/MarkdownContent.tsx:142`; `code`: `src/nexus-ui/features/MarkdownContent.tsx:143,166`, `src/app/NexusPreview.tsx:445`, `src/features/SettingsPage.tsx:203,204,205` | `react-markdown`/`remark-gfm` and `MarkdownContent` sanitization are preserved. Fenced blocks keep a language class and shared copy button/Table/Checkbox presentation; inline prose code and the public preview's tool-result token stay semantic inline code. No raw HTML or HTML injection is introduced. | Sanitized link/image protocols and click-to-load images unchanged; code blocks scroll inside the message column and expose the named copy button. Unit `playground-markdown` and browser playground checks pass. |
| Trusted integration-brand SVG adapters: `ProviderIcon`, `ToolIcon` | `src/nexus-ui/ProviderIcon.tsx:75` (`dangerouslySetInnerHTML` at line 75); `src/nexus-ui/ToolIcon.tsx:92` (`dangerouslySetInnerHTML` at line 92); raw assets imported with `?raw` from `provider-icons/` and `tool-icons/` | Provider/tool brand marks are bundled build-time SVG assets, not user-supplied HTML and not line icons. Shared public mark exports are not available for these brand families; this is the audited integration-brand adapter exception from migration plan section 1.2. | Only trusted static module assets are injected; icons are `aria-hidden="true"`; PNG/data fallbacks use `<img alt="">`; user/API strings are never passed to `dangerouslySetInnerHTML`. Static scan confirms these are the only two `dangerouslySetInnerHTML` callsites in `src`. |
| Public visual boundary and public typography/fonts | `src/styles/cloud-landing.css` (421 lines, 21 colour-literal occurrences); `src/styles/nexus-auth.css` (230 lines, 13); `src/styles/nexus-preview.css` (547 lines, 24); `src/styles/cloud-landing-fonts.css` (1 line, `@font-face` for Geist Cloud); `src/styles/nexus.css:32-33` (`--nexus-public-cream: #f8f7f2`, `--nexus-public-ink: #182522`); `src/app/NexusPreview.tsx` uses approved `--nx-*` preview variables | Approved public landing/auth/preview canvas, cream/ink colours, embedded Geist Cloud typography and `--nx-*` preview variables are the public visual contract. Public CSS stays unlayered and scoped to `.cloud-landing`, `.nexus-auth` and `.nexus-demo`; it does not import console resets. Shared controls are used where the public CSS preserves the approved rendering. | Public routes remain light-only with no console shell under system dark; preview uses shared `Button`/`Disclosure`/`Select`/icons and preserves disclosure keyboard behavior; public 390/1440 light/dark-storage checks passed. Do not tokenize these literals without public-surface review. |
| Single document theme/surface sync (plus test-only fixture mirror) | `src/app/session.tsx:68-79` (`applyNexusDocumentSurface`), `src/app/session.tsx:90-100,124` (legacy `kasitek-cloud:theme` migration to `kasitek-nexus-theme`), `src/app/session.tsx:165-194` (single `SharedDesignProvider` root); `tests/fixtures/foundation.tsx:42-48` (test fixture mirror) | `SharedDesignProvider` owns appearance state, persistence and the portal root. The application needs one synchronous document bootstrap/update for `data-surface`, `data-theme`, `.dark` and `color-scheme` before first paint; the fixture mirrors that only for isolated Playwright fixtures. No product module writes theme persistence or document theme/surface attributes. | Static scan finds these as the only `dataset.theme`/`dataset.surface`/dark-class/`colorScheme` writers. System/light/dark, legacy-key migration, reload persistence, portal tokens and public light isolation passed the final interaction gate. |

Not retained as exceptions: raw `<input>`, `<select>`, `<textarea>`, `<table>`, `<details>`, `<summary>` and
`<dialog>` are 0 across `src/**/*.tsx`; local `Modal`/`Drawer`/`Field`/`PasswordField`/`Badge`
implementations, local toast state and native `alert`/`confirm`/`prompt`/`showModal` calls are 0.

## 2. 51-file TSX audit

Counts are static opening-tag inventory in `products/cloud/web/src` after B7. Every reference-inventory
file is listed; retained exception references are in section 1.

| File | Batch | Disposition |
| --- | --- | --- |
| `src/main.tsx` | B1 | Shared provider/root and layered CSS entry; no exception. |
| `src/app/CloudApp.tsx` | B1 | Shared `AppShell`, `CommandPalette`, `Button` and icons; public auth cards; no retained native control. |
| `src/app/CloudLanding.tsx` | P | Public boundary; shared `Button`/`Table`; native public `a`/`nav`/`main` retained. |
| `src/app/NexusAuth.tsx` | P | Public boundary; shared `Button`/feedback; native public `a`/`header`/`main` retained. |
| `src/app/NexusPreview.tsx` | P | Public preview; shared `Button`/`Disclosure`/`Select`/icons; inline `code` and `--nx-*` boundary retained. |
| `src/app/ProductSwitcher.tsx` | B1 | Shared `Popover`; native custom trigger and anchor retained. |
| `src/app/nav.tsx` | B1 | Shared `Popover`/`Input`/brand/icons; native workspace trigger/options/add retained. |
| `src/app/platformInference.tsx` | B1 | Audit-only bridge; no controls; behavior unchanged. |
| `src/app/session.tsx` | B1 | Single shared design provider, appearance/storage/portal/toaster and approved document sync; no duplicate theme writer. |
| `src/features/ConnectHostPage.tsx` | C | Shared controls/cards/disclosure/table/code; native forms and external anchor retained. |
| `src/features/DeploymentsPage.tsx` | C | Shared dialog/forms/fields/buttons; native form retained. |
| `src/features/HostDetailPage.tsx` | C | Shared controls/breadcrumb anchor; native breadcrumb `nav` and link retained. |
| `src/features/HostWorkspacePage.tsx` | B1 | Shared shell/provider/fallback buttons; no native control retained. |
| `src/features/HostsPage.tsx` | C | Shared cards/buttons/feedback; no retained native control. |
| `src/features/OverviewPage.tsx` | C | Shared cards/table/feedback; native link retained. |
| `src/features/SettingsPage.tsx` | C | Shared `AppearanceSettings`/forms/disclosure; native form, inline code and anchor retained. |
| `src/features/SettingsTabs.tsx` | C | Shared `Tabs`; no exception. |
| `src/features/UsagePage.tsx` | C | Shared cards/dialog/table/buttons; native anchor retained. |
| `src/features/common.tsx` | C | Audit/feedback helpers; no controls. |
| `src/nexus-ui/context.tsx` | B1 | Theme bridged to shared provider; no UI exception. |
| `src/nexus-ui/platformInference.tsx` | B1 | Audit-only inference helper; no controls. |
| `src/nexus-ui/primitives.tsx` | B1 | Thin shared adapters (`Button`, `Avatar`, `EmptyState`, `StatusDot`, `cx`, `Tone`); obsolete local primitives removed. |
| `src/nexus-ui/routes.tsx` | B1 | Shared route fallback/`EmptyState`/`Button`; no retained native control. |
| `src/nexus-ui/shell.tsx` | B1 | Shared `AppShell`/`Sidebar`/`Popover`/`CommandPalette`/`Button`; native custom popover/segmented/brand buttons retained. |
| `src/nexus-ui/store.tsx` | B1 | Shared appearance bridge and shared toast; no duplicate theme persistence; no UI exception. |
| `src/nexus-ui/workspaceNav.tsx` | B1 | Navigation data only; no controls. |
| `src/nexus-ui/features/ActivityScreen.tsx` | W1 | Shared controls/tables/dialog/disclosure/code; native forms retained. |
| `src/nexus-ui/features/ActivityTrace.tsx` | W1 | Shared `@kasitek-labs/ui/chat` (`ExecutionActivity`, `ToolApproval`) plus shared `Badge`/`Button`/`Notice` via `chatAdapters.ts`; no raw tool payloads; no retained native control. |
| `src/nexus-ui/features/AgentChat.tsx` | W1 | Shared `@kasitek-labs/ui/chat` (`ConversationLayout`, `ConversationDivider`, `MessageBubble`, `ConversationComposer`) plus buttons/dialog/tabs/Markdown; native form, backdrop button, `aside` and link retained. |
| `src/nexus-ui/features/AgentDetail.tsx` | W1 | Shared tabs/forms/pickers/table; native checkbox label retained; chat tab renders shared `AgentChat`. |
| `src/nexus-ui/features/AgentsDirectory.tsx` | W1 | Shared dialog/fields/table; no retained native control. |
| `src/nexus-ui/features/ApprovalsScreen.tsx` | W1 | Shared dialog/select/checkbox; native checkbox labels retained. |
| `src/nexus-ui/features/ApplicationsScreen.tsx` | W2 | Shared dialogs/forms/tables/tabs; no retained native control. |
| `src/nexus-ui/features/DevelopersScreen.tsx` | W3 | Shared tabs/table/sheet/dialog/copy; no retained native control. |
| `src/nexus-ui/features/MarkdownContent.tsx` | W1 | Shared `Table`/`Checkbox`/`Button`; native sanitized Markdown `pre`/`code` and link retained. |
| `src/nexus-ui/features/MemoryExplorer.tsx` | W3 | Shared explorer controls/dialogs; no retained native control. |
| `src/nexus-ui/features/MemoryScreen.tsx` | W3 | Shared fields/dialog/tabs/controls; native forms retained. |
| `src/nexus-ui/features/ModelBindingPicker.tsx` | W2 | Shared popover/select/fields; no retained native control. |
| `src/nexus-ui/features/OAuthAppsPanel.tsx` | W2 | Shared dialog/fields/skeleton; native docs anchor retained. |
| `src/nexus-ui/features/OverviewScreen.tsx` | W1 | Shared cards/tables/select; native `header` landmark retained. |
| `src/nexus-ui/features/PlatformInferenceCard.tsx` | W2 | Shared cards/checkbox/dialog/label; native link retained. |
| `src/nexus-ui/features/PlaygroundModelPicker.tsx` | W2 | Shared `@kasitek-labs/ui/chat` (`ModelPicker`) via `chatAdapters.ts`; no retained native control. |
| `src/nexus-ui/features/ProviderConnectionDialog.tsx` | W2 | Shared dialog/fields/select; no retained native control. |
| `src/nexus-ui/features/ProviderPickerDialog.tsx` | W2 | Shared dialog/input; no retained native control. |
| `src/nexus-ui/features/ProvidersScreen.tsx` | W2 | Shared cards/dialog/fields/select; no retained native control. |
| `src/nexus-ui/features/ResourceScreens.tsx` | W3 | Shared tables/dialogs/forms/tabs; no retained native control. |
| `src/nexus-ui/features/SettingsScreen.tsx` | W3 | Shared settings/tabs/table/forms; native form retained. |
| `src/nexus-ui/features/ToolBindingPicker.tsx` | W2 | Shared checkbox/label/buttons; native checkbox labels retained. |
| `src/nexus-ui/features/WebSearchSection.tsx` | W2 | Shared dialog/select/checkbox/fields; no retained native control. |
| `src/nexus-ui/ProviderIcon.tsx` | W2 | Shared `Icon`; trusted static `?raw` SVG adapter exception retained. |
| `src/nexus-ui/ToolIcon.tsx` | W2 | Shared `Icon`; trusted static `?raw` SVG adapter exception retained. |

Native tag totals after audit: `form` 11, `label` 7, `button` 12, `a` 33, `nav` 2, `main` 2,
`header` 2, `aside` 3, `pre` 1, `code` 8; `input` 0, `select` 0, `textarea` 0, `table` 0,
`details` 0, `summary` 0, `dialog` 0.

## 3. Theme, provider and storage evidence

- One provider root: `src/main.tsx:19-29` mounts `NexusDesignFoundation`; `src/app/session.tsx:185-194`
  renders one `SharedDesignProvider` with `storageNamespace="nexus"`, `persist`, and
  `defaultValue={NEXUS_DEFAULT_APPEARANCE}` (`theme: "system"` / `accent: "nexus"`). The provider
  owns the portal container; shared Radix overlays and toasts portal through it.
- Legacy appearance migration: `src/app/session.tsx:61,90-100,124` migrates an existing
  `kasitek-cloud:theme` value into the shared `kasitek-nexus-theme` key before first paint and
  removes the legacy key. No other product module writes theme storage.
- Theme bridge: `src/nexus-ui/store.tsx:670-677` reads the shared design context and bridges
  `theme`/`setTheme` for hosted workspace consumers without a second provider or writer;
  `src/nexus-ui/context.tsx` contains only the context type. `HostWorkspacePage` no longer passes
  a duplicate `themeKey`.
- Other storage keys remain intact: workspace selection (`kasitek-cloud:workspace`), shell
  collapse (`kasitek:shell-collapsed`), chat display mode (`nexus.chat.mode.*`), pairing/device keys and
  activity/filter state are unchanged. The legacy `nexus.chat.ui` override is removed. No secrets are written to appearance storage.
- Shared toast: `packages/ui/src/sonner.tsx` exports `toast`; `src/nexus-ui/store.tsx` sends
  success/error/info feedback through shared `toast`, and the local `toast`/`dismissToast`/shell
  toast implementation was removed.

## 4. CSS, token, font and dead-primitive cleanup evidence

| Item | Evidence |
| --- | --- |
| Layered entry order | `src/styles/nexus.css:16` declares `@layer theme, base, nexus-legacy, nexus-domain, components, utilities;`; imports Tailwind theme/utilities, `tw-animate-css`, shared `theme.css`, shared `design.css` and `app.css` in `layer(nexus-legacy)`. `src/main.tsx` imports `nexus.css`, then `cloud.css`, then `playground-chat.css` before app imports. Production build confirmed the emitted layer order includes `theme, base, nexus-legacy, nexus-domain, components, utilities`. |
| Legacy console cleanup (`app.css`) | Reduced from 6,075 lines to 816 lines in `@layer nexus-legacy`; 0 colour literals, 0 `@font-face`, 0 local token declarations and 0 global resets. All values resolve through shared `--kt-*` tokens. The only remaining `!important` rules are the three legacy shell utility visibility rules at lines 68, 359 and 583. Dead button/badge/modal/drawer/toast/palette/overlay/duplicate-reset rules were removed. |
| Shared cascade compatibility | Shared kit control/surface rules promoted into `@layer components` in `src/styles/nexus.css` (blocks starting at lines 113, 537 and 1155), scoped with `.kt-design` where needed; the `@layer utilities` block at line 1225 neutralizes the shared Table wrapper's `overflow-x-auto` for `.pg-table-scroll` so the focusable Markdown region owns horizontal scrolling. Base resets are scoped to `.nexus-console-root`; anchor underline rules exclude buttons/nav tabs/error/list links; portal styling matches the `.kt-design[data-shared-design-portal]` root. Shared `Popover` recomputes fixed positioning when the anchor or layer resizes (`ResizeObserver` in `packages/ui/src/popover.tsx`), keeping async content growth inside the viewport and opening upward from the composer trigger. |
| Domain CSS (`cloud.css`, `playground-chat.css`) | `src/styles/cloud.css` is 879 lines in `@layer nexus-domain`, 0 colour literals, 0 `!important`; dead Nexus light/dark mark selectors removed. `src/nexus-ui/styles/playground-chat.css` is 805 lines in `@layer nexus-domain`, 0 actual colour literals, 0 `!important`; `.btn`/`.badge` selectors migrated to `.kt-btn`/`.kt-badge`, duplicate `.sr-only` and dead `.chat-delete-btn:hover`/`.run-activity-note` removed. Legacy `AgentPlayground` layout, transcript, history-menu, typing, empty-state and composer rules were removed; shared `AgentChat` shell (`.pg-chat*`, `.pg-aside`, `.pg-error*`, `.pg-trace-body`, `.pg-msg-actions`), `PlaygroundModelPicker` footer and Markdown rules remain. |
| Dead CSS/primitive removal | Removed dead `nexus.css` compatibility blocks for `.shell-server-wrap`, `.nexus-dialog .dialog-body`, `.nexus-dialog .kt-overlay-header`, `.nexus-drawer .drawer-body` and `.nexus-drawer .kt-overlay-sheet-header`; removed dead `primitives.tsx` exports `Badge`, `Modal`, `Drawer`, `Field` and `PasswordField`; removed dead `avatar-sm`; removed local `ShellToast` and toast state; removed `lucide-react` from `products/cloud/web/package.json` and root `pnpm-lock.yaml`. |
| Fonts | Deleted `src/nexus-ui/styles/fonts/geist-latin.woff2` and all console `@font-face` rules. The only remaining `@font-face` is the approved public `src/styles/cloud-landing-fonts.css` (Geist Cloud for the public boundary). |
| Public CSS isolation | `cloud-landing.css`, `nexus-auth.css`, `nexus-preview.css` and `cloud-landing-fonts.css` remain unlayered and scoped to `.cloud-landing`, `.nexus-auth` and `.nexus-demo`; no console resets or console tokens leak into public routes. Public CSS was not modified by the migration. |
| Inline TSX token cleanup | Inline `var(--font-mono)`/`var(--muted-foreground)` were normalized to `var(--kt-mono)`/`var(--kt-muted)` in `MemoryScreen`, `MemoryExplorer`, `DevelopersScreen` and `ResourceScreens`; static scan finds 0 remaining. |
| Primitive adapters | `src/nexus-ui/primitives.tsx` now exports only thin shared adapters: `Button` -> shared `Button` (variant/size/asChild mapping), `Avatar` -> shared `Avatar`/`AvatarFallback`, `EmptyState` -> shared `EmptyState`, `StatusDot` token wrapper, `cx` and `Tone`. |

## 5. Selector and test migration evidence

| Test surface | Intentional semantic update | Assertion preserved |
| --- | --- | --- |
| `tests/browser/billing.browser.test.mjs` | `dialog[open]` -> `getByRole("dialog")` for credit and invoice dialogs; waits for the shared dialog to detach after Close before checking responsive layout | Dialog title/text, VAT row, close behavior and billing amounts remain asserted. |
| `tests/browser/chat.browser.test.mjs` | `dialog[open]` -> `getByRole("dialog")` for delete confirmation | Delete-chat confirmation and resulting 404/chat removal remain asserted. |
| `tests/browser/playground.browser.test.mjs` | Retired the legacy `AgentPlayground` draft/live fixture flows; the fixture now loads `AgentDetail` at the chat tab with shared `AgentChat`. Legacy query/localStorage overrides (`?legacyChat=1`, `nexus.chat.ui=off`) are present in the fixture request and must still render shared chat; small dark viewport checks target shared composer/model-picker bounds. | Shared chat is the sole `AgentDetail` chat surface, legacy `pg-layout`/transcript/composer selectors are absent, and shared chat/model picker remain usable at 390px dark. Persistent chat flows stay covered by `chat.browser.test.mjs`; Markdown/session logic stays covered by `playground-markdown.test.ts`, `playground-chat.test.ts` and `playground-model-picker.test.ts`. |
| `tests/playground-markdown.test.ts` | Native checkbox/table markup -> shared `role="checkbox"`, `aria-label="Task item"`, `data-slot="table"` header/cell markup; asserts no react-markdown AST `node` attribute leaks into the DOM | CommonMark/GFM rendering, sanitization, copy action, table and footnote behavior remain asserted. |
| `tests/web-search-section.test.ts` | SSR native option/checkbox assertions -> Radix combobox/checkbox semantics and `WebSearchModalBody` dialog body tests; closed Radix dialog renders empty | Provider options, enabled state, API-key visibility/replace flow and save/test actions remain asserted. |
| Fixtures | `tests/fixtures/foundation.tsx` centralizes `SharedDesignProvider` + `ConfirmationProvider` + `Toaster` + document surface sync for billing/chat/playground fixtures; each fixture preserves its own scenario and dark-theme assertion. | Fixture routes, data and behavior assertions unchanged; temporary workspace visual fixture is not committed. |

No stale native-control selector is retained as a permanent exception.

## 6. Static scan evidence

- Forbidden direct imports: 0 matches for `@kasitek/design`, `@kasitek/product-lab` and
  `lucide-react` across `src`, `tests`, `package.json` and `vite.config.ts`.
- Overlay/feedback ownership: no local `Modal`/`Drawer`/`Field`/`PasswordField`/`Badge`
  implementations, no native `<dialog>`/`showModal`/`alert`/`confirm`/`prompt` calls, no local
  `toast` definition; `CommandPalette` in `shell.tsx` is the thin shared composition adapter.
- HTML injection: only `ProviderIcon.tsx:75` and `ToolIcon.tsx:92` use
  `dangerouslySetInnerHTML`, both for trusted bundled static SVG assets.
- Theme writers: only `src/app/session.tsx:75-78` (approved single application sync) and
  `tests/fixtures/foundation.tsx:44-47` (test fixture mirror); no other product module writes
  `dataset.theme`, `dataset.surface`, `.dark` or `colorScheme`.
- Tokens/legacy values: no `--sp-*`, no raw `var(--font-mono)`/`var(--muted-foreground)` in TSX,
  no old Nexus `--*` variables in TSX, no local token declarations in `app.css`.
- CSS boundaries: console CSS (`app.css`, `cloud.css`, `playground-chat.css`, `nexus.css`) has
  0 colour literals outside the two approved public boundary variables in `nexus.css:32-33` and
  0 console `@font-face`; public CSS keeps the approved boundary literals/font file.
- `git diff --check` clean; no trailing-whitespace/conflict errors.

## 7. Final gate evidence

Environment: Node `v24.22.3` (pnpm `10.30.1`), one sequential process tree inside
`systemd-run --user --scope -p MemoryMax=3G -p MemorySwapMax=0 -- timeout 1800`, `MemAvailable`
checked at least 6 GiB before start, one Chromium worker for browser/visual work, outbound sends
disabled/local mocks only. Existing user services on ports 3180 (Spectra) and 3160 (Nexus preview)
were preserved; the final preview refresh targets only the Nexus service.

### V-STATIC

`python3 /tmp/opencode/nexus-static-check.py` (source audit script, not committed) ran after the final
code changes: **53 passed, 0 failed**. It rechecked the 51-TSX inventory and native-tag totals,
forbidden direct imports/dependencies (`@kasitek/design`, `@kasitek/product-lab`, `lucide-react`),
no local overlay primitives or native dialog/alert/confirm/prompt calls, the two approved
`dangerouslySetInnerHTML` SVG callsites, the single application theme/surface writer plus fixture
mirror, token/legacy-value cleanup, console colour-literal/font/`!important`/selector boundaries,
public CSS unchanged, route/nav coverage, 21 unit and 5 browser suites, and `git diff --check`.
Log: `/tmp/opencode/nexus-final-static.log`.

### V-SHARED

`pnpm install --frozen-lockfile --offline` completed with the lockfile up to date across all 32
workspace projects. `pnpm --filter @kasitek-labs/ui test` built shared UI + contracts and passed
**106/106** tests (0 fail). Logs: `/tmp/opencode/nexus-final-shared-install.log`,
`/tmp/opencode/nexus-final-shared-test.log`.

### V-BUILD

`pnpm --filter @kasitek/cloud-web build` ran shared UI build, `tsc --noEmit` and Vite production
build: 2,290 modules transformed, built in 4.83 s, CSS 473.90 kB (99.82 kB gzip), JS 1,418.28 kB
(436.93 kB gzip). Emitted CSS establishes the layer order
`properties, theme, base, nexus-legacy, nexus-domain, components, utilities` and includes the
shared overlay/backdrop, dialog and popover styles (`.kt-overlay-backdrop`, `.kt-overlay-dialog`,
`.kt-popover`) and the `.pg-table-scroll [data-slot="table-container"]` utilities override.
Log: `/tmp/opencode/nexus-final-build.log`.

### V-UNIT

`pnpm --filter @kasitek/cloud-web test` ran all 21 suites: **115/115 tests passed**, 0 failed,
0 cancelled, 0 skipped. Log: `/tmp/opencode/nexus-final-unit.log`.

### V-BROWSER

`node --test --test-concurrency=1 tests/browser/*.browser.test.mjs` ran the 5 existing browser
suites sequentially with one Chromium worker and local fixtures/mocks (outbound integration env
unset): **8 passed, 3 skipped, 0 failed**. `billing.browser.test.mjs` and
`playground.browser.test.mjs` passed their full fixture flows; the chat, hosted-Nexus and pairing
suites skipped by their documented env gates (`CHAT_E2E_DATABASE_URL`, `CLOUD_E2E_BASE_URL`,
`PAIRING_E2E_PG_ADMIN_URL` not set) because those external services are not part of the bounded
local gate. Log: `/tmp/opencode/nexus-final-browser.log`.

The first final-gate browser attempt exposed four real integration regressions, all fixed before
the final pass: the billing test did not wait for the shared Radix dialog's exit animation before
checking responsive layout (test now waits for dialog detach); the shared `Popover` measured layer
height once before async model options loaded, so it now observes anchor/layer resizes with
`ResizeObserver`; the shared `Table` wrapper's Tailwind `overflow-x-auto` outranked the
`components`-layer override, so the Markdown scroll override moved to `@layer utilities`; and
react-markdown's AST `node` prop leaked into shared table elements, so the table adapters now strip
`node` before spreading props (with a unit assertion). Focused reruns of the billing and playground
suites passed before the final bounded gate above.

### V-VISUAL-A11Y

The 39-scenario visual/accessibility pass ran against the final tree with the temporary workspace
visual fixture (not committed) and local mocks: **39 scenarios clean** — 8 public and 31 console
scenarios, 38 light and 1 dark (`ws-agent-chat-dark`), at 1440 and 390 px. All scenarios had zero
horizontal overflow, zero unnamed interactive controls, zero duplicate IDs, zero page errors and
zero unexpected console errors; the only failed-resource logs were the two intentional error-state
scenarios (`cloud-overview-error` 503, `cloud-login-redirect` 401). Public routes stayed light-only
with no console root even with `kasitek-nexus-theme=dark` storage; console routes rendered inside
`.nexus-console-root` with the shared portal root; dark theme, focus/Escape, popovers, palette,
tables, empty/error/loading states and nested overlays were covered. Screenshots:
`/tmp/opencode/nexus-visual/`; JSON: `/tmp/opencode/nexus-visual-pass.json`; check log:
`/tmp/opencode/nexus-final-visual-check.log`.

The companion interaction pass passed **24/24** checks (0 failures): command palette, popovers,
theme persistence/reload, legacy key migration, system dark + reduced motion, public light
isolation, settings tabs/buttons-as-links, composer, anchor underline isolation and focus/Escape
behavior. Log: `/tmp/opencode/nexus-final-interactions.log`. Full gate log:
`/tmp/opencode/nexus-final-gate.log`.

## 8. Remaining documented gaps / owner notes

- The public boundary literals/font file and the two trusted static SVG adapter callsites are
  intentional retained exceptions above; no console tokenization or shared brand export change is
  requested in this batch.
- No other source exception is pending. Browser/visual/a11y results are recorded in section 7 for
  the final integrated tree; any future change to public CSS, Markdown sanitization, transport,
  session, pairing or appearance persistence must re-run the affected checks.
- **2026-12-29 (issue #169):** `AgentChat`, `ActivityTrace`, `HistoricalActivityTrace`, and
  `PlaygroundModelPicker` moved onto the shared `@kasitek-labs/ui/chat` seam (`ConversationLayout`,
  `ConversationDivider`, `MessageBubble`, `ConversationComposer`, `ExecutionActivity`,
  `ToolApproval`, `ModelPicker`) via `src/nexus-ui/features/chatAdapters.ts` (conversational
  activity omits raw `input`/`output`/`details`). Obsolete `.run-activity*`, `.run-approval*`,
  `.pg-model-*`, and `.chat-version-transition` styles were trimmed from `playground-chat.css` and
  `nexus.css`. `AgentDetail.tsx` now renders shared `AgentChat` as its only chat surface; the
  `AgentPlayground` component, its playground-chat helpers/imports, the `?legacyChat=1` query and
  `nexus.chat.ui` localStorage override are removed. Legacy `AgentPlayground`-only rules were removed
  from `playground-chat.css`, retaining shared `AgentChat` shell, `PlaygroundModelPicker` footer and
  Markdown rules. `playground.browser.test.mjs` now verifies shared chat ignores those legacy
  overrides and stays usable in a small dark viewport; full legacy playground flows were retired in
  favor of shared chat browser coverage (`chat.browser.test.mjs`) and the independent
  playground-chat/markdown/model-picker unit tests. Residual cleanup outside this change: `nexus.css`
  still contains legacy `.pg-composer`, `.pg-jump`, `.pg-history-btn` and `.pg-history-item` rules
  with no remaining callers.
