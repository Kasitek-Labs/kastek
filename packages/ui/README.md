# Shared workspace UI

`@kasitek-labs/ui` owns the common light and charcoal dark theme, appearance definitions and generic React controls used by the workspace products. Product navigation, data loading, sessions and business permissions stay in each product.

```tsx
import { Button } from "@kasitek-labs/ui/button";
import { Dialog, DialogContent } from "@kasitek-labs/ui/dialog";
import { AppearanceSettings } from "@kasitek-labs/ui/appearance-settings";
import { SharedDesignProvider } from "@kasitek-labs/ui/design-provider";
```

Import the theme after Tailwind in the consumer stylesheet, and import the design stylesheet explicitly once in any app that renders the shared design controls:

```css
@import "tailwindcss";
@import "@kasitek-labs/ui/theme.css";
@import "@kasitek-labs/ui/design.css";
```

`theme.css` registers this package's source for Tailwind, maps Tailwind theme utilities onto canonical `--kt-*` tokens and provides shared document chrome tokens (`--overlay`, z-index); it does not import `design.css`. `design.css` owns the design palette and tokens: it imports `@kasitek/design/styles.css` in the `components` layer and the adapter stylesheets.

The theme explicitly registers this package's source with Tailwind. Consumers also register `packages/ui/src` relative to their stylesheet, so scanning works in workspace and Docker builds. Keep the package source in the frontend build context. The shared CSS does not load Tailwind or product layout styles itself.

Run `pnpm --filter @kasitek-labs/ui build` before a consumer build or typecheck. Growth's dev, build and typecheck commands chain this build explicitly. They do not rely on pnpm's optional pre/post script hooks. Root `build:shared` includes this package. JavaScript and declaration exports live in ignored `dist/`; do not commit build output. Rebuild the package after changing a React control or appearance definitions during development.

Controls retain existing props, `asChild`, refs and `data-slot` hooks. Product-local UI modules may re-export these public modules so existing imports keep working. Do not copy shared implementations back into a product or import another product's private UI source.

Theme mode, density and accent definitions are shared. Storage remains browser-origin local; using the same keys does not synchronize preferences across separate production domains. Products retain their own preference lifecycle. A valid saved accent remains explicit; an unset Growth preference uses blue. This policy does not change product authorization.

Shared styles use Geist through each application's existing font loading. Shared controls use the regular Phosphor icons from react-icons. Keep provider logos separate from UI line icons. Public landing pages and embedded website widgets retain their own scoped visual treatment.

For rollback, revert the package and consumer imports together and rebuild each affected frontend artifact. There is no API or database migration. The package is private and is bundled into independently deployed clients.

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

Storage keys are `${prefix}theme`, `accent`, `density`, `ui-size`, `content-size`, `code-size`, `contrast`, `motion`. Prefix resolution is `storagePrefix` > `storageNamespace` > `kasitek-`. Reads validate malformed values; legacy `${prefix}pref-reduce-motion` is honoured; unavailable or throwing storage is tolerated. `useSharedDesignContext()` exposes `appearance`, `effectiveAppearance`, `resolvedTheme`, `defaults`, `portalContainer`, `updateAppearance`, `setAppearance`, and `resetAppearance`; reset clears persisted keys and returns to the provider defaults. `AppearanceSettings` delegates directly to `@kasitek/design`'s `AppearanceSettings` (flat mode preview cards, accent swatches, layout & text, and accessibility controls) and uses `resetAppearance()` to clear persisted keys when uncontrolled.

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
- `./chat` — shared conversational seam: `Conversation`/`ConversationLayout`, `ConversationDivider`, `MessageBubble`, `ConversationComposer`/`ChatComposer`, `ModelPicker`, `ContextPicker`, `AttachmentList`/`AttachmentChip`, `VoiceInput`, execution activity/trace/log, tool call/approval and provider-icon adapters. The kit-backed components require a mounted `SharedDesignProvider`; see "Shared chat seam" below.
- `./table` — table primitives; `./data-table` exports the shared `DataTable` adapter. `DataTable` uses shared Radix Select/Popover/Checkbox/Pagination rather than native dialogs or the design `DataTable`.
- Root-level subpaths such as `./button`, `./dialog`, `./alert-dialog`, `./confirmation-provider`, `./sonner`, `./tabs`, `./select`, `./dropdown-menu`, `./sheet`, `./tooltip`, `./checkbox`, `./switch`, `./radio-group`, `./progress`, `./separator`, `./skeleton`, `./card`, `./badge`, `./avatar`, `./empty`, `./page-header`, `./motion-reveal`, `./app-switcher`, `./sidebar`, `./content`, `./studio`, `./billing-allowance` and `./utils` expose the remaining shared primitives and modules.

### Shared chat seam

`@kasitek-labs/ui/chat` is the shared conversational UI seam used by Nexus chat and activity views, Dashboard's contextual assistant and Spectra chat. Kit-backed exports (`Conversation`, `ConversationLayout`, `ConversationDivider`, `MessageBubble`, `ConversationComposer`, `ChatComposer`, `ModelPicker`, `ContextPicker`, `AttachmentList`, `AttachmentChip`, `VoiceInput`, `ExecutionActivity`, `ExecutionTrace`, `ExecutionLog`, `ToolCall`, `ToolApproval` and `ProviderIcon`) call `useDesignKit()` and therefore require a mounted `SharedDesignProvider` from `@kasitek-labs/ui/design-provider`. Rendering them outside a provider throws. The provider also owns the portal root used by shared overlays and the model picker.

```tsx
import { SharedDesignProvider } from "@kasitek-labs/ui/design-provider";
import {
  ConversationComposer,
  ConversationLayout,
  MessageBubble,
} from "@kasitek-labs/ui/chat";
```

`ChatMessageContent` is the provider-free message renderer in the same entrypoint: `format="plain"` renders verbatim text and is safe for plain transcript or server-rendered views, while `format="markdown"` uses `react-markdown`/GFM with raw HTML disabled and unsafe URL protocols filtered. Both accept `className` and `remarkPlugins`; the Markdown variant also accepts `resolveLink` for product link rewriting.

Product code owns session loading, persistence, transport and permission states, mapping its data into these generic props. `ConversationComposer` exposes attachment and voice props, but they stay hidden until a product supplies real handlers; there is no shared upload or transcription API in this package. Do not treat those controls as product support until the consuming product wires uploads/transcription, errors and retry behavior.

`Modal`, `Drawer`, `ConfirmationDialog`, and `CommandPalette` from `@kasitek/design` render native `<dialog>` top-layer surfaces and must not be mixed with the Radix stack; the shared adapters above keep one Radix-compatible floating stack.


## Card spacing

`@kasitek-labs/ui/card` keeps the shared design inset for content placed directly
inside a Card. Cards with direct CardHeader, CardContent or CardFooter sections
delegate padding to those sections. Nested compound cards do not remove their
parent's inset. Explicit padding utilities such as `p-0` and `p-4` retain
priority over these defaults.
