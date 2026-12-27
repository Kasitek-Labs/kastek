# Spectra P1 shared UI evidence

Date: 2026-12-27. Scope: P1 shared design prerequisites owned by `packages/ui` on `main`.
No Spectra product files, master checklist files or upstream design source files were edited by this
work. No build, typecheck, test suite, browser run, server, install or snapshot command was run;
those remain pending the parent-owned bounded verification slot.

## Baseline and upstream facts

- `kastek` start commit for this task: `668e81e9b` (`fix(dashboard): use brand marks in product switcher`).
- Registry recheck (recorded during P1 execution): `@kasitek/design` `latest` = `0.1.0-alpha.0`,
  `alpha` = `0.1.0-alpha.0`, versions include `0.0.0-stage` and `0.1.0-alpha.0`.
- `packages/ui/package.json` keeps the exact dependency `"@kasitek/design": "0.1.0-alpha.0"`.
- Installed `packages/ui/node_modules/@kasitek/design` is `0.1.0-alpha.0` and matches the local
  design source at `/home/enoch/aworkspace/design` `HEAD 7561a22` (clean working tree).
- No upstream design change or new npm release was required for the shared adapter boundary.
- Existing upstream `@kasitek/design` already provides the provider, primitives, controls, fields,
  layout, navigation, datetime, shell, editor, table, brand and icon subpaths used by the adapters.

## Provider API

`SharedDesignProvider` (`@kasitek-labs/ui/design-provider`) keeps its existing props and defaults
(`accent: "teal"`, `theme` light/dark, `reduceMotion`) and adds:

- `theme?: "system" | "light" | "dark"` (with `mode` alias), resolving `system` through
  `matchMedia("(prefers-color-scheme: dark)")` and a change listener.
- `accent?: "teal" | "nexus" | "spectra" | "ripple" | "vessel"`.
- `density?: "comfortable" | "compact"`.
- `uiSize?`, `contentSize?`, `codeSize?`: independent numbers clamped to 11–24.
- `contrast?: "system" | "normal" | "high"`.
- `motion?: "system" | "reduce"` and legacy `reduceMotion?: boolean`.
- `value?: Partial<SharedDesignAppearance>` and `onChange?: (value: SharedDesignAppearance) => void`
  for controlled use; `defaultValue` for product-specific initial defaults.
- `persist?: boolean` (default `false`), `storageNamespace?: string`, `storagePrefix?: string`,
  `storage?: Storage | null`.

Storage keys use prefix resolution `storagePrefix` > `storageNamespace` > `"kasitek-"` (a trailing
`-` is added when absent), yielding `${prefix}theme`, `${prefix}accent`, `${prefix}density`,
`${prefix}ui-size`, `${prefix}content-size`, `${prefix}code-size`, `${prefix}contrast`,
`${prefix}motion`. Reads are synchronous, malformed values are ignored, legacy
`${prefix}pref-reduce-motion` is honoured, and unavailable/throwing storage is tolerated. Reset
clears the keys and restores provider defaults.

`SharedDesignContext` (`useSharedDesignContext`) exposes `appearance`, `resolvedTheme`, `defaults`,
`portalContainer`, `updateAppearance`, `setAppearance`, and `resetAppearance`.
`useSharedDesignPortalContainer` exposes the portal element to Radix/Sonner adapters.

Runtime-free helpers are exported from `@kasitek-labs/ui/design-appearance` and re-exported from
`@kasitek-labs/ui/design-provider`: `DEFAULT_SHARED_APPEARANCE`, `SHARED_DESIGN_DEFAULTS`,
`SHARED_DESIGN_ACCENTS`, `SHARED_DESIGN_SIZE_MIN`, `SHARED_DESIGN_SIZE_MAX`,
`normalizeSharedAppearance`, `resolveSharedTheme`, `getSystemPrefersDark`, `sharedSizeToRem`,
`resolveSharedDesignStoragePrefix`, `sharedDesignStorageKeys`, `readSharedDesignStorage`,
`writeSharedDesignStorage`, `clearSharedDesignStorage` and the associated types.

## Portal root and overlay stack

- One module-singleton body-level root:
  `div.kt-design[data-shared-design-portal-root][data-shared-design-portal="true"]`.
- Reference-counted owners: the topmost mounted provider mirrors `data-mode` (resolved light/dark),
  `data-accent`, `data-density`, optional `data-contrast`/`data-motion`, inline `--kt-ui`,
  `--kt-content`, `--kt-code`, and `color-scheme`. Unmount restores the previous owner or removes
  the root. No body-class hack is added.
- Radix wrappers use `useSharedDesignPortalContainer`: `Dialog`, `AlertDialog`, `Sheet`, `Select`,
  `DropdownMenu`, and `Tooltip`.
- `Toaster` derives theme/palette/portal container from `useSharedDesignContext` and falls back to
  `useDocumentTheme` outside a provider, preserving Growth/Agents behavior.
- Native top-layer design components are intentionally not used in the shared stack:
  `Modal`, `Drawer`, `ConfirmationDialog`, `CommandPalette` (native `<dialog>`). The shared
  `CommandPalette`/`CommandDialog` and `ConfirmDialog` use Radix Dialog/AlertDialog.
- `Popover` and `MultiSelect` use a provider-portal fixed layer (no native Popover API/top layer);
  `DataTable` uses shared Radix Select/Popover/Checkbox/Pagination, not design `DataTable`.
- `src/shared-adapters.css` adds scoped token-based styles for the custom adapter surfaces and is
  imported by `src/design.css`; no `!important` or literal hex colors were added.

## Public exports added

Package `exports` entries and source modules:

- `./design-appearance` — appearance model, validation, storage helpers.
- `./brand` — `ProductMark`, `productBrands`, `productMarkSvg`, brand types; `7fd5d23ed` adds
  generic `BrandMark`/`BrandLockup` adapters over the canonical design mark/name metadata.
- `./icons` — all `@kasitek/design/icons` exports plus `Icon`, `IconName`, `IconComponent`,
  `IconProps`, `iconNames`; `7fd5d23ed` adds exact Lucide glyphs from the existing
  `react-icons/lu` dependency for the 24 canonical names missing upstream (`Braces`…`Wrench`),
  exported as `supplementalIcons`/`supplementalIconNames` and individual components. No
  product-local SVG map was copied into `packages/ui`.
- `./shell` — `AppShell`, `WorkspaceSwitcher`, `ProductSwitcher`, `AccountMenu`, `ServerSwitcher`,
  `SettingsLayout`, `ContextMenu`, `NotificationCentre`, `NotificationCenter`, `ApiKeyField`,
  `OfflineState`, `useKeyboardShortcut` and exported shell prop types.
- `./fields` — `Field`, `FieldGroup`, `TextField`, `PasswordField`, `NumberInput`, `SearchField`,
  `ValidatedField`, `MultiSelect`, `TagInput`, `Slider` and types.
- `./code` and alias `./editor` — `Markdown`, `CodeBlock`, `CodeDiff`, `Editor`, `CodeEditor`,
  `JsonEditor`, `JsonPreview` and types.
- `./feedback` — `Notice`, `ErrorBanner`, `StatusPill`, `RolePill`, `EmptyState`, `Loading`,
  `Spinner`, `Callout`, `ErrorState`, `PermissionDenied`, `UnsupportedPanel`, `errorText` and types.
- `./popover` — `Popover`, `PopoverProps`, `PopoverPlacement`.
- `./pagination` — `Pagination`, `PaginationProps`.
- `./command-palette` — `CommandPalette`, `CommandDialog` alias, item/props types.
- `./confirm-dialog` — `ConfirmDialog`, `ConfirmDialogProps`.
- `./copy-field` — `CopyField`, `CopyFieldProps`.
- `./appearance-settings` — `AppearanceSettings`, `AppearanceSettingsProps`.
- `./data-table` — `DataTable`, column/sort/filter/selection/pagination/bulk-action types.
- `./table` continues to export table primitives and now re-exports `DataTable` and its types.
- Root `src/index.ts` exports the selected new adapters (except `brand`/`icons`, which keep design
  runtime imports in their subpaths) without exporting design runtime from the root.

Existing `AlertDialogAction` now accepts optional `tone?: "default" | "danger"` while preserving the
default `kt-btn kt-primary` output; `Skeleton` forwards `variant`/`width`/`height` while preserving
the default `rect` variant.

## Dependencies

No new dependencies were added. `@radix-ui/react-popover` is not present in the package dependency
set or lockfile and no install was run, so the shared Popover/MultiSelect use the custom fixed-layer
adapter. Existing dependencies continue to provide Radix primitives, Sonner, react-icons,
react-markdown and `@kasitek/design` alpha. `packages/ui/package.json` only gained export entries.

## Tests and docs

- Added `packages/ui/test/shared-design-provider.test.mjs`: defaults/normalization/validation,
  storage prefix/keys/read/write/legacy/invalid/failure tolerance, SSR provider mapping/context,
  and portal helper ref-count/mirroring/restoration.
- Added `packages/ui/test/shared-design-adapters.test.mjs`: export map, source constraints (no
  direct design runtime imports, no native dialogs/Popover API/body hack), Radix portal wiring,
  Sonner context wiring, and SSR adapter semantics for Popover, CopyField, Pagination, feedback,
  fields/MultiSelect, code/JSON, shell fallbacks, DataTable, AppearanceSettings, brand, icons and
  Toaster.
- Updated `packages/ui/test/form-adapters.test.mjs` for the shared Select portal container prop.
- Updated `packages/ui/README.md` with provider props, storage keys, portal behavior, public
  adapter entries and verification status.
- Added this evidence file.

## Static checks and pending verification

Run and passing:

- `node --check test/shared-design-provider.test.mjs`
- `node --check test/shared-design-adapters.test.mjs`
- `git diff --check` (for the committed shared UI files)

Pending (not run in the source-only phase, per guardrails):

- `pnpm --filter @kasitek-labs/ui build`
- `pnpm --filter @kasitek-labs/ui typecheck`
- `pnpm --filter @kasitek-labs/ui test`
- Spectra production build and browser proof harness (`design-proof` provider/portal/theme/size/
  contrast/motion and nested Radix stack checks)
- Visual contrast verification of the shared Spectra lime accent (`#e9fa37` dark / `#5a6400` light)
  and the console dark default
- Downstream integration of P3/P4/P5/P6 patches against the exact public exports listed above.

## Known gaps / deferred items

- `@kasitek/design/icons` still lacks the 24 canonical names resolved by `7fd5d23ed`; the shared
  `@kasitek-labs/ui/icons` adapter now provides exact supplemental Lucide glyphs from the existing
  `react-icons/lu` dependency with no semantic approximations or `FileText` fallback. Spectra no
  longer keeps a local icon alias map (`components/Icon.tsx` deleted) and imports shared `Icon`
  directly. A future upstream design addition may replace the supplemental map, but no publish or
  design-repo change was required for this migration.
- The shared brand adapter exposes `ProductMark`/`productBrands`/`productMarkSvg` plus generic
  `BrandMark`/`BrandLockup` adapters (`7fd5d23ed`); Spectra uses them with scoped `.brand*`/
  `.spectra-mark` hooks and no local `SpectraMark`/`Brand` wrapper. Upstream `@kasitek/design/brand`
  still has no lockup export.
- No upstream design source change or alpha publish was needed for P1 or the `7fd5d23ed` follow-up.

## Follow-up resolution and affected verification (`7fd5d23ed`, `07412885c`)

Commit `7fd5d23ed` resolves the two P1 deferred gaps above in shared UI and Spectra source:
exact supplemental Lucide glyphs for the 24 missing icon names, generic `BrandMark`/`BrandLockup`
composition over canonical brand primitives, removal of local `products/spectra/web/src/components/Icon.tsx`
and local `SpectraMark`/`Brand`, and source tests in
`packages/ui/test/shared-design-adapters.test.mjs`. The first affected verification run failed on
the shared UI build (`TS2604`/`TS2786` because `SupplementalComponent` was not narrowed after the
design-icon branch) and on a `BrandLockup` class-order assertion; commit `07412885c` adds the
missing `if (!SupplementalComponent) return null;` guard and corrects/strengthens the test
assertions for `kt-brand-mark kt-brand-lockup-mark spectra-mark`, labelled vs decorative icon
`aria-hidden`, and icon `width`/`height` attributes.

Affected verification passed at verified source HEAD
`07412885c0da627c502c2e4b03662ce1166d0024` under Node `v24.22.3`, one sequential
`systemd-run --user --scope -p MemoryMax=3G -p MemorySwapMax=0` process tree with `MemAvailable`
>= 6 GiB and timeout bounds:

- `pnpm --filter @kasitek-labs/ui build` and `pnpm --filter @kasitek-labs/ui test`: PASSED,
  106/106 tests including supplemental exports/SSR markup, icon size/aria and `BrandMark`/
  `BrandLockup` class/aria/name assertions — log `/tmp/opencode/affected-ui-gate.log`.
- `pnpm --filter @kasitek/spectra-web build` (shared UI build + `tsc --noEmit` + Vite production
  build): PASSED — log `/tmp/opencode/affected-spectra-build.log`.
- Focused built-app Chromium smoke against production `dist` preview plus existing blocking
  `typography.spec.ts`: PASSED 1/1 each (sidebar/topbar/Overview/Servers icon sizing/orientation,
  exact supplemental `Play` glyph, brand lockups/accessible names, approved public typography, no
  console/page errors or horizontal overflow) — log `/tmp/opencode/affected-browser-smoke.log`.
- Static scans (`node --check`, `git diff --check`, no local `Icon`/`SpectraMark`/`Brand` wrappers
  or direct `@kasitek/design` imports, no legacy CSS remnants) and `pnpm verify:boundaries`
  (3,132 files): PASSED — log `/tmp/opencode/affected-static-boundary.log`.

Unchanged domain suites (`V-SPECTRA-UNIT` 42/42, full 10-spec/17-test browser suite, 8/8
design-proof) remain historical evidence for `9b23187eb` and were not rerun. See
[`spectra-runtime-verification.md`](./spectra-runtime-verification.md).

## Execution verification and fixes (2026-12-27)

The parent-owned bounded verification slot ran on Node `v24.22.3` under
`systemd-run --user --scope -p MemoryMax=3G -p MemorySwapMax=0`:

- `pnpm install --frozen-lockfile` passed; the Spectra workspace links now resolve
  `@kasitek-labs/ui`, `tailwindcss`, `@tailwindcss/vite` and `tw-animate-css`.
- `pnpm --filter @kasitek-labs/ui build` and `typecheck` passed after fixing the union type in
  `normalizeSharedAppearance` (`design-appearance.ts`).
- `pnpm --filter @kasitek-labs/ui test` passes 102/102 after:
  - fixing two over-broad assertions in `shared-design-adapters.test.mjs` and
    `shared-design-provider.test.mjs` so they inspect the intended DOM attributes/root element;
  - letting `DataTable` render the shared pagination status (`Page N of M`);
  - resolving `motion: "system"` through `matchMedia("(prefers-reduced-motion: reduce)")` and
    mirroring the effective motion to the provider-owned portal root, with exported
    `getSystemPrefersReducedMotion` helper and test.
- Evidence logs: `/tmp/opencode/ui-build-test.log`, `/tmp/opencode/ui-test-rerun.log`,
  `/tmp/opencode/ui-test-after-motion.log`.
- CSS proof gate and downstream adapter integration are recorded in
  `docs/operations/spectra-baseline-evidence.md` and `docs/operations/spectra-foundation-evidence.md`.
