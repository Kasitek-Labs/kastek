# Shared workspace UI

`@kasitek-labs/ui` owns the common light and charcoal dark theme, appearance definitions and generic React controls used by the workspace products. Product navigation, data loading, sessions and business permissions stay in each product.

```tsx
import { Button } from "@kasitek-labs/ui/button";
import { Dialog, DialogContent } from "@kasitek-labs/ui/dialog";
import { ACCENTS, WORKSPACE_PALETTE } from "@kasitek-labs/ui/appearance";
```

Import the theme after Tailwind in the consumer stylesheet, and import the design stylesheet explicitly once in any app that renders the shared design controls:

```css
@import "tailwindcss";
@import "@kasitek-labs/ui/theme.css";
@import "@kasitek-labs/ui/design.css";
```

`theme.css` registers this package's source for Tailwind, maps Tailwind theme utilities onto canonical `--kt-*` tokens, provides shared document chrome tokens (`--overlay`, z-index) and imports `agent.css`; it does not import `design.css`. `design.css` owns the design palette and tokens: it imports `@kasitek/design/styles.css` in the `components` layer and the adapter stylesheets. Import `@kasitek-labs/ui/assistant.css` separately where assistant styles are needed.

The theme explicitly registers this package's source with Tailwind. Consumers also register `packages/ui/src` relative to their stylesheet, so scanning works in workspace and Docker builds. Keep the package source in the frontend build context. The shared CSS does not load Tailwind or product layout styles itself.

Run `pnpm --filter @kasitek-labs/ui build` before a consumer build or typecheck. Growth's and Agents' dev, build and typecheck commands chain this build explicitly. They do not rely on pnpm's optional pre/post script hooks. Root `build:shared` includes this package. JavaScript and declaration exports live in ignored `dist/`; do not commit build output. Rebuild the package after changing a React control or appearance definitions during development.

Controls retain existing props, `asChild`, refs and `data-slot` hooks. Product-local UI modules may re-export these public modules so existing imports keep working. Do not copy shared implementations back into a product or import another product's private UI source.

Theme mode, density and accent definitions are shared. Storage remains browser-origin local; using the same keys does not synchronize preferences across separate production domains. Products retain their own preference lifecycle. A valid saved accent remains explicit; an unset Growth preference uses blue. Agents may normalize its former implicit Indigo default because it has no accent picker. Neither policy changes product authorization.

Shared styles use Geist through each application's existing font loading. Shared controls use the regular Phosphor icons from react-icons. Keep provider logos separate from UI line icons. Public landing pages and embedded website widgets retain their own scoped visual treatment.

For rollback, revert the package and consumer imports together and rebuild each affected frontend artifact. There is no API or database migration. The package is private and is bundled into independently deployed clients.

## Agent conversations

`@kasitek-labs/ui/agent` owns the shared conversation presentation used by product adapters:

- `AgentMessage` and `AgentMessageContent` render user/public assistant messages. Markdown blocks
  reject raw HTML, executable links and remote images. Customer/staff histories use `format="plain"`
  to preserve literal message semantics. Product source policies can supply `resolveLink` and
  citation transforms through `remarkPlugins`.
- `AgentComposer` owns the controlled input, Enter/Shift+Enter and IME behavior, and neutral
  composer layout. Product context and authorized action controls occupy slots; submissions and
  stable request keys remain in the adapter.
- `AgentExecutionView` presents public updates, a revisable Approach, compact tool activity,
  clickable specialists and output. `AgentContextUsage` exposes capacity and optional diagnostics
  separately; context is hidden inside execution views unless `showContext` is requested. Activity
  shows only the generic `Generating response` label for active model work; it never renders model
  request/response details or historical model-call rows. Model counts and timing remain in
  measurements. Supply `errorCode` to render the shared failure label alongside the
  terminal state; explicit provider unavailability stays distinct from an uncertain result.
  Product adapters retain the native operations without their own presentation filter.
  Supply catalogue-backed `label`/`category` and typed `activityKind` for capability discovery or
  schema loading. Consecutive calls in the same task are grouped as an expandable Capability lookup,
  retaining each real call, failure state and measured elapsed span. Public updates, other operations
  and different task identities break a group. Missing duration is omitted. `technicalName` appears
  only inside an explicit Technical details disclosure and is suppressed for restricted/unavailable
  rows. Connection-sourced titles carry a Connected service label; supply `source` from accepted
  catalogue metadata. A technical name must contain only an accepted tool identity, never arguments or response bodies.
- `AgentSubagentModal` uses the same conversation body supplied by its host. The modal owns one
  scrolling area and becomes full screen on mobile. Opening/closing it does not execute commands.
- `AgentConversationScroll` follows new output only while already at the latest content. It offers
  Jump to latest when someone reads earlier content. Give `resetKey`/modal `viewKey` a unique
  product, principal, organization and task identity to preserve the correct reading position.

The shared module has no product APIs, router, sessions or permission logic. Adapters must supply
currently authorized public content, scoped stable identities, explicit lifecycle states and
capability callbacks. Tool detail availability must be explicit; restricted details are never
rendered even if a stale adapter value is present. Use a new scoped component key on account or
organization changes, and clear protected content when access is withdrawn. Review and delivery
actions remain in the owning product's slots.

Do not copy this renderer into a product or create host-specific timeline/modals. Shared changes
require rebuilding and releasing each independently deployed consumer. Run
`pnpm --filter @kasitek-labs/ui test` for safe-rendering, ordering and required-consumer checks.
Growth's focused `playwright.shared-agent-ui.config.ts` suite verifies nested mobile modals,
viewport resize, disclosure Escape behavior and scroll restoration through root completion.
The consuming applications' broader browser suites retain their own admission, authority,
review, delivery and responsive checks.

Execution status includes a compact duration when the product supplies `elapsedMs`, for example `Finished · 2m 34s`. Subagent modal headers use the same formatter. Duration covers acceptance through the recorded outcome, including queue/waiting and specialist work; it is separate from model latency. Missing or invalid timing is omitted. Active durations advance locally between authoritative observations; terminal observations freeze the value. Supply `observedAt` with `elapsedMs` and a scoped execution identity. A new task or observation resets the local clock without inventing a starting value.

`agentRuntimePresentation` maps the safe runtime scalar envelope to the shared context/diagnostic
fields used by Growth, standalone and Agency. Model latency, observed/accounted usage, compaction
state and input/output reserves keep the same labels. Missing measurements stay unavailable.
Optional `workElapsedMs` measures original-request acceptance through this task's current/final
endpoint and appears separately when it differs from the task's own elapsed time.

Specialist modals share their styling from `agent.css`, imported by `theme.css` or the host stylesheet and scoped to `data-agent-subagent-modal`. Pass the current authorized task input as `assignment`; it appears as an expandable assignment above the transcript. Do not also render that input as a duplicate user message. Clear it when evidence access is withdrawn. The header, response typography, activity grouping and active-state footer adapt to the shared light/dark theme and mobile full-screen layout.

`@kasitek-labs/ui/agent-memory` exports `AgentMemoryPanel`. The host supplies a product/actor/client
`scopeKey`, current selection, and authorized load/mutation callbacks. The panel supports suggested
memory review, exact acceptance, correction, Forget confirmation, pagination and optional selection
toggle. The visible panel rechecks its displayed pages every five seconds and when the tab becomes
visible. A failed read clears cached memory and the open review; a changed or withdrawn record
closes its stale review. Fresh authorized reads can restore the list. Pending mutations pause this
refresh; a failed mutation rechecks the record before leaving an unchanged authorized edit open.
Stable request keys survive such retries. A scope change clears protected state and fences old
responses. The component never accepts a suggestion
autonomously, installs a capability, chooses a memory namespace or claims provider unlearning.

`@kasitek-labs/ui/agent-model-picker` supplies the shared responsive model-selection trigger and dialog. Product adapters own authorized catalogue loading, saved selection, request identity, revisions and scope changes. The renderer accepts disabled options/reasons and a footer slot for product-specific configuration links or notices.

## Shared design system

`SharedDesignProvider` from `@kasitek-labs/ui/design-provider` owns the canonical `.kt-design` root for visual applications using the shared adapters. It loads the `@kasitek/design` runtime and provides the canonical kit API: `DesignKit`, `DesignKitContext` and `useDesignKit()`. `useDesignKit()` throws outside a provider. `@kasitek-labs/ui/design-appearance` exposes the runtime-free appearance defaults, normalization and storage helpers; keep design runtime imports out of the root UI barrel.

### Provider, appearance and portal root

The provider defaults are `theme: "system"`, `accent: "teal"`, comfortable density, 14/15/13px UI/content/code sizes, system contrast and system motion. Spectra passes its own defaults explicitly (`theme="dark"`, `accent="spectra"`).

Provider props:

- `theme` / `mode`: `"system" | "light" | "dark"`. `system` listens to `matchMedia("(prefers-color-scheme: dark)")`.
- `accent`: `"teal" | "nexus" | "spectra" | "ripple" | "vessel"`.
- `density`: `"comfortable" | "compact"`.
- `uiSize`, `contentSize`, `codeSize`: independent numbers, validated and clamped to 11–24.
- `contrast`: `"system" | "normal" | "high"`; `motion`: `"system" | "reduce"` (or the legacy boolean `reduceMotion`).
- `tenantBrand`: optional tenant accent input; Vessel's provider accent takes precedence.
- `value` / `onChange`: controlled appearance state; `defaultValue` supplies per-product initial defaults.
- `persist`: opt-in persistence (default `false`); `storageNamespace` (for example `"spectra"` -> `kasitek-spectra-*` keys), `storagePrefix` (wins over namespace), and injectable `storage` for tests or non-browser hosts.
- `className`, `style` and safe `data-*`/`dir`/`lang` attributes are mirrored onto the provider portal scope.

Server and first client render use deterministic initial state: system resolves to light, reduced motion is off, and storage is not read during render. Storage, storage events and `matchMedia` synchronize in effects after hydration. The sync helpers `getSystemPrefersDark` and `getSystemPrefersReducedMotion` remain exported.

Storage keys are `${prefix}theme`, `accent`, `density`, `ui-size`, `content-size`, `code-size`, `contrast`, `motion`. Prefix resolution is `storagePrefix` > `storageNamespace` > `kasitek-`. Reads validate malformed values; legacy `${prefix}pref-reduce-motion` is honoured; unavailable or throwing storage is tolerated. `useSharedDesignContext()` exposes `appearance`, `effectiveAppearance`, `resolvedTheme`, `defaults`, `portalContainer`, `updateAppearance`, `setAppearance`, and `resetAppearance`; reset clears persisted keys and returns to the provider defaults. `AppearanceSettings` wires these controls to the shared Radix `Select` stack and reset path.

One mounted provider owns a single ref-counted body-level portal root (`div.kt-design[data-shared-design-portal-root][data-shared-design-portal="true"]`) managed by `design-portal.ts`. The topmost provider mirrors resolved appearance (`data-mode`, `data-accent`, `data-density`, optional `data-contrast`/`data-motion`, `color-scheme`), `--kt-ui`/`--kt-content`/`--kt-code`, provider `className`/`style`/custom tokens (including tenant `--kt-accent`) and safe scope attributes. Unmounting restores the previous owner or removes the root. Radix `Dialog`, `AlertDialog`, `Sheet`, `Select`, `DropdownMenu`, `Tooltip` and `Popover` portals use this container; `Toaster` derives theme and palette from shared context and portals into the same root, falling back to document theme outside a provider. Product-scoped CSS that must apply inside portals belongs on provider scope or uses canonical tokens.

### Public adapter entries

Adapters render canonically through the provider-backed design kit; there is no legacy fallback renderer and no public `./pilot-kit` export. Product code imports public subpaths rather than `@kasitek/design` directly:

- `./design-provider` — `SharedDesignProvider`, `DesignKitContext`, `useDesignKit`, `useSharedDesignContext`, `useSharedDesignPortalContainer`, appearance constants/types, storage helpers and `SharedDesignPortalScope`.
- `./design-appearance` — runtime-free appearance defaults, normalization, storage keys/read/write/clear helpers and system preference helpers.
- `./brand` — `ProductMark`, `productBrands`, `productMarkSvg`, generic `BrandMark`/`BrandLockup` adapters and brand types. `BrandLockup` composes the canonical mark, product-name metadata and an optional byline with class hooks for scoped product styling; `BrandMark` wraps the canonical mark with decorative/class/style hooks.
- `./icons` — all `@kasitek/design/icons` components plus exact supplemental Lucide glyphs from the existing `react-icons` dependency for canonical names not yet exported upstream (`Braces`, `ChevronUp`, `CircleDashed`, `CircleX`, `Clock`, `Cpu`, `Crosshair`, `EllipsisVertical`, `File`, `Filter`, `GitCompare`, `Headphones`, `History`, `Import`, `Info`, `Library`, `Link`, `Play`, `Plug`, `Target`, `TrendingUp`, `Upload`, `User`, `Wrench`), and `Icon`, `IconName`, `IconComponent`, `IconProps`, `iconNames`, `supplementalIcons`, `supplementalIconNames`. Unknown icon names render nothing instead of substituting an unrelated glyph, and `Icon` defaults decorative icons to `aria-hidden="true"` unless an accessible label is supplied.
- `./shell` — `AppShell`, `WorkspaceSwitcher`, `ProductSwitcher`, `AccountMenu`, `ServerSwitcher`, `SettingsLayout`, `ContextMenu`, `NotificationCentre`/`NotificationCenter`, `ApiKeyField`, `OfflineState`, `useKeyboardShortcut` and shell prop types.
- `./fields` — `Field`, `FieldGroup`, `TextField`, `PasswordField`, `NumberInput`, `SearchField`, `ValidatedField`, `MultiSelect`, `TagInput`, `Slider`.
- `./code` (alias `./editor`) — `Markdown`, `CodeBlock`, `CodeDiff`, `Editor`/`CodeEditor`, `JsonEditor`, `JsonPreview`.
- `./feedback` — `Notice`, `ErrorBanner`, `StatusPill`, `RolePill`, `EmptyState`, `Loading`, `Spinner`, `Callout`, `ErrorState`, `PermissionDenied`, `UnsupportedPanel`, `errorText`.
- `./popover` — fixed-layer `Popover` portaled into the provider root (no native Popover API/top layer).
- `./pagination` — `Pagination`.
- `./command-palette` — Radix-Dialog-based `CommandPalette` and `CommandDialog` alias.
- `./confirm-dialog` — Radix `AlertDialog`-based `ConfirmDialog` with busy/error/danger states.
- `./copy-field` — `CopyField` with copied/failure feedback.
- `./disclosure` and `./description-list` — native disclosure and description-list primitives.
- `./appearance-settings` — `AppearanceSettings` provider-wired controls.
- `./table` — table primitives; `./data-table` exports the shared `DataTable` adapter. `DataTable` uses shared Radix Select/Popover/Checkbox/Pagination rather than native dialogs or the design `DataTable`.
- Root-level subpaths such as `./button`, `./dialog`, `./alert-dialog`, `./confirmation-provider`, `./sonner`, `./tabs`, `./select`, `./dropdown-menu`, `./sheet`, `./tooltip`, `./checkbox`, `./switch`, `./radio-group`, `./progress`, `./separator`, `./skeleton`, `./card`, `./badge`, `./avatar`, `./empty`, `./page-header`, `./motion-reveal`, `./app-switcher`, `./sidebar`, `./content`, `./studio`, `./assistant`, `./agent`, `./agent-memory`, `./agent-model-picker`, `./billing-allowance`, `./appearance` and `./utils` expose the remaining shared primitives and modules.

`Modal`, `Drawer`, `ConfirmationDialog`, and `CommandPalette` from `@kasitek/design` render native `<dialog>` top-layer surfaces and must not be mixed with the Radix stack; the shared adapters above keep one Radix-compatible floating stack.
