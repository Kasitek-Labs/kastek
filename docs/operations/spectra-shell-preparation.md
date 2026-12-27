# Spectra shell preparation (P3 draft, not applied)

Date: 2026-12-27
Scope: source-only P3 shell draft for `products/spectra/web` per
[`spectra-design-system-migration.md`](./spectra-design-system-migration.md).
The concrete unified diff is at `/tmp/spectra-p3-shell.patch` (1,832 lines).
Frontend source files were **not** edited; the patch passed `git apply --check`
against the current `kastek` tree. No builds, typechecks, tests, browser/server
runs, installs, snapshot trees, commits, pushes, subdelegations or active
frontend edits were performed.

Parent application is blocked on the P2 CSS proof gate (fresh production build
and preview proving shared styles, portal token inheritance, light/dark/high
contrast and no public landing/auth typography damage). Apply only after that
gate passes and coordinate with the root shared worker's provider/adapter APIs.

## Draft patch file map

The patch touches only the owned P3 shell files:

- `products/spectra/web/src/App.tsx`
  - Managed and direct shells now use shared `Sidebar` with `Button`, `Label`
    and Radix `Select`; the workspace switcher keeps `id="workspace-switcher"`,
    label `Workspace` and accessible name `Switch workspace`.
  - Mobile navigation uses shared Radix `Sheet` at the existing 940 px shell
    breakpoint. Only one sidebar mounts at a time (desktop sidebar or mobile
    sheet), avoiding a hidden focusable duplicate; `Open navigation` is
    rendered only on mobile. Focus returns to the menu button through the
    shared Sheet focus restoration.
  - Search trigger keeps the `.search-trigger` hook and `⌘K` text; Cmd/Ctrl+K
    shortcut and `base=""` (managed) / `base="/direct"` (direct) palette paths
    are unchanged.
  - Dirty guards preserve navigation confirmation, workspace-switch
    confirmation and logout confirmation in managed mode, and dirty
    navigation/disconnect confirmation in direct mode, with the same titles,
    labels, copy and post-confirm actions.
  - Nav groups, routes, route permissions, `HomeRedirect`, `AuthenticatedRoute`,
    `ManagedShell`/`NewRunModalProvider` (managed only), direct shell no-New-run
    contract, `main-inner` workspace/direct keys, managed/direct banners,
    refresh/new-run labels, role-disabled New run title, direct chip/name/url
    classes, NotFound heading/link and all 45 route elements are preserved.
  - `NotFound` keeps the console auth-page layout and uses shared `Button asChild`
    for the link.
- `products/spectra/web/src/components/ui.tsx`
  - `StatusPill`/`RolePill` delegate to shared `Badge`, preserving
    `status-pill status-*` / `role-pill role-*` hooks, `_` → space formatting
    and role casing, with semantic tone classes from shared status/danger
    tokens (`status-success`, `status-info`, `status-attention`,
    `destructive`). A public Badge status/role tone adapter remains optional.
  - `ErrorBanner` Retry uses shared `Button`; `EmptyState` composes shared
    `Empty` primitives while keeping the `.empty strong` hook and title copy;
    `Notice` keeps `role=alert` for errors and `role=status` otherwise.
  - `Modal` is now a shared Radix `Dialog` wrapper with title association,
    Escape/overlay close, focus trap/restore and `wide` sizing. The existing
    `Modal` API used by all 31 callsites is unchanged, so callers' busy guards
    remain effective (ignoring `onClose` keeps the controlled dialog open).
  - `CopyField` uses shared `Button` and keeps `.copy-field code` (screenshot
    masking and invite-token selector) and `Copy {label}` → `Copied` behavior.
  - Formatting helpers (`formatDate`, `formatPercent`, `formatUsd`,
    `errorText`) are byte-for-byte preserved.
- `products/spectra/web/src/components/workflow.tsx`
  - `PageIntro` composes shared `PageHeader` primitives and keeps `.page-head`,
    eyebrow, one `h1` and action slot.
  - `ActionFeedback` Retry uses shared `Button`; `UnsupportedPanel` copy and
    `role=status` are preserved.
  - `JsonEditor` uses shared `Label` and `Textarea`; JSON parsing/validation,
    `role=alert`, hint/label and mono class are preserved; the hardcoded error
    color is replaced with the shared `--kt-red` token.
  - `ConfirmDialog` is now composed from shared Radix `AlertDialog` + `Button`
    with `danger`, `busy`/`Working…`, disabled actions, Escape/cancel and focus
    restore. Note: Radix AlertDialog exposes role `alertdialog` instead of
    `dialog`; verification tests must migrate those selectors (see below).
  - `SearchPalette` uses shared Radix `Dialog`, `DialogTitle`, `Input` and
    `Button` options. Preserves dialog name `Search Spectra`, exact input
    accessible label/placeholder, listbox/option roles, `.palette-item.active`
    hook, ArrowUp/Down/Enter/Escape, focus input on open, focus restore to the
    trigger, async capability-gated entity loading, result caps, no-matches copy
    and all managed/direct base path construction. Escape is handled by the
    shared Dialog instead of a document listener.
  - `MetaGrid`, `StatusCell`, `CapabilityBanner`, download helpers,
    `tabsFromSearch`, `useTabQuery`, `useAction`, `parseJsonObject` and
    `JsonPreview` behavior are preserved.
- `products/spectra/web/src/components/NewRunModal.tsx`
  - Keeps the managed-only provider/context, Quick/Plan tabs, initial-tab
    resolution, preselection rules, plan/suite preview queries, idempotency key
    generation, role guards, `Launching…`/`Submitting…`, inline errors, empty
    state and native `<details>` case preview.
  - Uses shared `Tabs`, `Select`, `Input`, `Label` and `Button`; the local
    `Modal` wrapper now supplies the shared Radix Dialog stack. Radix Select
    sentinel values map back to the existing empty-string state for managed
    workers, no environment and server-default provider.
  - Adds a local close guard so backdrop/Escape/Cancel cannot close while a
    launch/submit is in flight; successful launch still closes directly.
- `products/spectra/web/src/components/Icon.tsx` and `src/icons.ts`
  - Annotated as pending the shared public icon adapter; the local 62-entry
    Lucide SVG map remains the fallback until that adapter exists. No direct
    `@kasitek/design` import was added.
- `products/spectra/web/src/components/AuthShell.tsx`
  - Documented as an approved public surface; CSS imports, cream/hash palette,
    Geist Evals font imports, brand asset and links are unchanged.

Untouched by this draft: `main.tsx`, `design/*`, `styles.css`, pages,
run-inspection/trajectory/verification components, ATIF/assertion logic,
domain/protocol/state libraries, tests, `packages/ui`, lockfile, Vercel/hosting
configuration and the concurrent root shared-worker edits.

## Current public exports used

The draft integrates only exports that already exist in
`packages/ui/package.json` at preparation time:

`@kasitek-labs/ui/alert-dialog`, `/badge`, `/button`, `/dialog`, `/empty`,
`/input`, `/label`, `/page-header`, `/select`, `/sheet`, `/sidebar`, `/tabs`,
`/textarea`.

No direct `@kasitek/design` import, no `@kasitek/product-lab` import, no copied
shared UI implementation and no native design-dialog usage were introduced.
Radix portals are used for dialogs, alert dialogs, sheets, selects and the
mobile sidebar; they must be proven inside the provider-owned portal root by
the CSS proof gate before this patch is applied.

## API integration needs (root shared worker / parent)

1. **Provider and portal integration (P1/P2).** Spectra currently has the P2
   local appearance bridge and mounts `SharedDesignProvider` with compatible
   props. The parent must integrate the additive shared provider API (theme
   `system`/light/dark resolution, density, UI/content/code sizes, contrast,
   motion, controlled/persisted appearance with the `kasitek-spectra-` namespace,
   and the provider-owned portal container) and Sonner theme/portal context.
   Radix portals in this patch rely on that portal root for `--kt-*` tokens,
   fonts, accent, density and contrast. `SpectraDesignFoundation`/`appearance.ts`
   were not edited here.
2. **Unresolved public adapter names.** The draft keeps thin annotated local
   shims until the root shared worker exports these public entries; do not copy
   implementations into Spectra:
   - Product mark/brand adapter (`ProductMark`/product brand, e.g.
     `@kasitek-labs/ui/brand` or a public design-provider export) for
     `SpectraMark`/`Brand`.
   - Icon adapter (`Icon`, `IconName`, e.g. `@kasitek-labs/ui/icon` or
     `/icons`) to replace `components/Icon.tsx` + `icons.ts`.
   - Callout/Notice adapter (`Callout`/`Notice` with `info|success|warning|error`
     tones and role semantics) for `Notice`, `ErrorBanner`, `ActionFeedback` and
     `UnsupportedPanel`; public auth Notice must keep its approved rendering.
   - Loading/skeleton status adapter for `Loading` (or a shared spinner/skeleton
     status wrapper preserving `role=status` and label text).
   - `CopyField` adapter (read-only `Input`, copy `Button`, toast feedback and
     failure state) with a documented replacement for the `.copy-field code`
     hook/masking, or keep the hook contract.
   - Shared `ConfirmDialog` (AlertDialog-based with busy/danger/default focus)
     to replace the local composition in `workflow.tsx`.
   - `CommandDialog`/palette adapter to replace the local Radix Dialog
     composition in `SearchPalette` while preserving async grouping, direct
     base paths, result caps and focus behavior.
   - `CodeBlock`/JSON preview adapter for `JsonPreview`.
   - Optional public `Badge` status/role tone adapter; current draft uses
     `Badge variant="outline"` plus shared status token utility classes and the
     existing status/role hooks.
   - Optional shared `AppShell`/DescriptionList adapter; current draft uses the
     public `Sidebar` export plus `Sheet` for mobile navigation and keeps the
     semantic `dl` MetaGrid until a shared adapter exists.
3. **Concurrent shared-worker files.** During preparation, uncommitted root
   shared-worker changes appeared in `packages/ui/src` (provider/portal/
   appearance/popover work). They were not inspected as a dependency and were
   left untouched; the patch uses only the existing public exports above. If the
   root worker renames or extends these exports before application, update the
   annotated shims and keep the current export integration first.

## Parent application checklist (after CSS proof gate)

1. Confirm the P2 CSS proof gate passed and record its evidence.
2. Coordinate provider/portal and any P1 adapter exports with the root shared
   worker; do not mix native `@kasitek/design` dialogs with these Radix portals.
3. From `kastek`, run `git apply --check /tmp/spectra-p3-shell.patch`, then
   `git apply /tmp/spectra-p3-shell.patch`. Do not stage unrelated worker files
   or Vercel/hosting configuration.
4. Update the verification-owned browser tests for intentional shared-control
   selector changes (below); do not weaken behavioral assertions.
5. Run the bounded P3 checks (typecheck/build/unit/accessibility/typography) in
   the approved single bounded job, then commit the batch with evidence.

## Test selector migration notes

These are intentional shared-control role/DOM changes for the verification
owner; accessible names and labels are preserved:

- Confirmations using `ConfirmDialog` now render Radix `AlertDialog` role
  `alertdialog` (not `dialog`). Tests that use
  `getByRole("dialog", { name: "<confirm title>" })` for publish/restore/
  discard/archive/delete/rollback/promote confirmations must query
  `alertdialog` (or use the accessible name without weakening assertions).
  Modal dialogs (New run, profile create/import/diff, etc.) remain role
  `dialog`.
- Workspace switcher is a Radix `Select` trigger, not a native `<select>`.
  Tests using `getByLabel("Switch workspace").locator("option")` or
  `selectOption()` must open the combobox and select an option by role/name;
  accessible name `Switch workspace` and workspace option labels are preserved.
- NewRunModal plan/runner/suite/target/environment/profile/provider selects are
  Radix `Select` comboboxes; `toHaveValue`/`selectOption` checks on
  `Run target`, `Run suite`, etc. must assert the trigger's selected text or
  option role. Labels and aria-labels are preserved; sentinel options still
  display `Managed workers`, `None · run the selected target directly`, and
  `Server default / deterministic`.
- NewRunModal tabs keep role `tab` and accessible names `Regression plan (n)` /
  `Quick run`; `TabsList` is labelled `Run type`.
- Search palette keeps role `dialog` named `Search Spectra`, input label
  `Search pages, profiles, plans, suites, targets, datasets, connections and
  regressions`, `.palette-item.active`, `.search-trigger` focus return and
  option names containing group labels.
- Mobile sidebar uses shared Sheet: the old scrim button `Close navigation` is
  replaced by the Sheet close control named `Close`; `Open navigation` remains
  on the mobile menu button and focus returns to it. Tests should update any
  `Close navigation` selector.
- Preserved hooks: `.page-head h1`, `.status-pill.status-*`, `.role-pill`,
  `.empty strong`, `.copy-field code`, `.direct-name`, `.direct-url`,
  `.search-trigger`, `.managed-banner`, `.workspace-meta`.
- `styles.css` still contains legacy overlay/sidebar classes until a separate
  cleanup batch removes `.modal-backdrop`, `.modal*`, `.palette-*` and legacy
  mobile `.nav-open`/`.nav-scrim` rules after all consumers migrate.

## Deferred cleanup / follow-ups

- Remove local overlay CSS classes from `styles.css` in a separately owned
  cleanup batch once all Modal/SearchPalette/ConfirmDialog consumers use the
  shared Radix stack.
- Replace annotated local shims with public shared adapters as they land; do
  not leave product-level fallback branches at the P7 completion gate.
- Delete local `Icon.tsx`/`icons.ts`, `styles.css` and `console-fonts.css` only
  at P7 after icon/font verification and all page batches.
- Native `<details>` disclosures (for example NewRunModal case preview) remain
  documented semantic exceptions until a shared disclosure adapter is approved.
- Release impact: visual/client UI-only preparation; no API, schema, auth,
  crypto, DPoP, storage-format, analytics, logging or deployment changes. No
  production release or push is part of this draft.
