# Spectra workflow pages preparation (P5 draft, not applied)

Date: 2026-12-27
Scope: source-only P5 draft for the managed workflow pages under
`products/spectra/web/src/pages/workflows` per
[`spectra-design-system-migration.md`](./spectra-design-system-migration.md).
The concrete unified diff is at `/tmp/spectra-p5-workflows.patch` (5,628 lines).
Frontend source files were **not** edited. The patch passed
`git apply --check /tmp/spectra-p5-workflows.patch` against the current `kastek`
tree. No installs, builds, typechecks, tests, browsers, servers, snapshots,
commits, pushes, worktrees or subagents were run. Migration checklist items were
not ticked.

Parent application is blocked on the P2 CSS proof gate (fresh production build
and preview proving shared styles, portal token inheritance, light/dark/high
contrast and no public landing/auth typography damage). Apply only after that
gate passes and after coordinating with the P3 shell patch
(`/tmp/spectra-p3-shell.patch`) and the root shared worker's public exports.

## Draft patch file map

The patch touches only the nine owned workflow page files:

- `products/spectra/web/src/pages/workflows/Profiles.tsx`
  - Shared `Button`, `Checkbox`, `Input`, `Label`, `Select` and `Table`
    primitives.
  - Filter selects (`Lifecycle filter`, `Suite filter`, `Plan filter`,
    `Baseline filter`) use the empty-value sentinel `__spectra_any__`, map the
    sentinel back to `""`, keep the visible `Any` labels, preserve unknown
    suite/plan fallback options and keep the exact `aria-label` names.
  - Include archived, Publish immediately, create/import modals, JSON
    editor/preview wrappers, validate/publish/discard/archive/duplicate/diff,
    revision restore, preflight, export/download and dirty-navigation confirms
    are preserved.
  - Tables use shared `Table` primitives with the existing `.data-table` hook
    and `tbody tr` structure.
- `products/spectra/web/src/pages/workflows/Plans.tsx` and `PlanBuilder.tsx`
  - Plans list/preset cards/detail, preset and JSON creation tabs use shared
    `Tabs` (`From preset`, `From JSON`), shared `Checkbox`, `Input`, `Label`,
    `Select`, `Table` and `Button` controls.
  - Preset and private-runner selects keep labels; the optional private runner
    uses the sentinel with `Managed workers` preserved. Execution launch,
    runner placement, execution detail modal, cancel/resume/rerun, polling and
    retry behavior, archive/save/discard confirms and unsupported/direct states
    are unchanged.
  - `PlanBuilder` uses shared `Select` controls for profile, baseline, target,
    environment, direct profile, direct target and direct baseline source,
    with `__spectra_any__` sentinels for the empty options (`Select profile…`,
    `Select target…`, `None · legacy target only`). Unknown pinned values remain
    selectable fallback items. Number/text inputs and the flaky-confirmation
    checkbox use shared controls.
  - Multi-select fields (`Plan suites`, `Plan datasets`, `Plan graders`,
    `Plan profile N suites`) are composed locally from shared `Checkbox` +
    `Label` inside a `role="group"` labelled with the original accessible
    name, because no public `MultiSelect` export exists yet (see gaps). Option
    order and selected-array state are preserved.
  - The structured builder remains a native `<details>` disclosure pending a
    shared disclosure adapter.
- `products/spectra/web/src/pages/workflows/Library.tsx`
  - Library tabs use shared Radix `Tabs` while retaining `useTabQuery`
    (`?tab=datasets|graders|targets`) URL synchronization and the
    `Datasets`, `Graders (hosted only)` / `Graders`, `Targets & trust` trigger
    names plus `Library sections` tab-list name.
  - Dataset format select, dataset pin checkbox, dataset content textarea,
    grader type select, ignore-case/trim checkboxes, grader qualification and
    invalidation modals, target capability/trust suite select (sentinel
    `No suites available`), target trust cards, tables, downloads, pin
    confirmation and hosted-only grader notice are preserved.
  - `Open target setup` remains a link with the same name, now composed with
    shared `Button asChild`.
  - Inline sample error text uses `var(--kt-red)` instead of the hardcoded
    `#ffb3ab`; elevated panels use the shared `--surface-2` token instead of
    legacy `--bg-elevated`.
- `products/spectra/web/src/pages/workflows/Triage.tsx`
  - Status filter uses the empty sentinel with the `Regression status filter`
    name preserved; search input, run sync input, transition action select,
    assignee/reason/note fields and submit button use shared controls.
  - Queue/detail views, transition validation (`resolve`/`waive` reason and
    `assign`/`note` rules), pending labels, role gating, history table,
    waiver/resolution JSON previews and direct/managed notices are unchanged.
- `products/spectra/web/src/pages/workflows/Captures.tsx`
  - Managed and direct capture flows use shared `Button`, `Input`, `Label`,
    `Select`, `Table` and `Textarea`; the status filter uses the sentinel and
    preserves `Capture status filter`.
  - Preview/redactions/provenance, create/export, capture detail modal, draft
    case, publish-to-suite nested confirmation, rerun and reviewer/runner role
    restrictions are preserved.
- `products/spectra/web/src/pages/workflows/Connections.tsx`
  - Managed/direct server panels, agent servers, OAuth polling, provider
    presets/auth modes, private runners, runner jobs boundary, run assignment,
    pairing token `CopyField`, revoke modal and confirmations use shared
    controls and tables.
  - The optional assign-runner select uses the sentinel with `Choose runner…`
    preserved; provider preset/auth selects keep `Preset` and `Auth mode`
    accessible names. `Manage targets` remains a link with the same name via
    shared `Button asChild`.
  - Polling intervals (OAuth 2s, runner pairing 4s) and cleanup are untouched.
- `products/spectra/web/src/pages/workflows/Integrations.tsx`
  - Embedded `IntegrationsPanel` tools, web search and MCP panels use shared
    controls and tables. Tool kind, MCP transport and auth selects keep their
    names; MCP risk uses the sentinel with `unspecified` preserved. Requires
    approval uses shared `Checkbox`; schema/config JSON uses `JsonPreview`.
  - `Back to connections` remains a link with the same name via shared
    `Button asChild`. OAuth flows, credential write-only fields, tests,
    modals and confirmations are preserved.
- `products/spectra/web/src/pages/workflows/Environments.tsx`
  - Environment editor modal uses shared `Select` for lifecycle, adapter,
    reset mode and retention, shared `Checkbox` for `testOnly`, and shared
    `Input`/`Label` for all fields; lifecycle validation and payload mapping
    are unchanged.
  - `Show archived`, preflight panel, environment/lease/quarantine/revision
    tables, archive confirmation, detail snapshot and role gating are
    preserved.
- All nine files keep existing `Modal`, `ConfirmDialog`, `Notice`,
  `ErrorBanner`, `ActionFeedback`, `EmptyState`, `Loading`, `PageIntro`,
  `CapabilityBanner`, `JsonEditor`, `JsonPreview`, `MetaGrid`, `StatusPill` and
  `CopyField` imports from `components/ui.tsx` and `components/workflow.tsx`.
  Routes, query state, async/action hooks, validation, capability checks,
  managed/direct distinctions, entity IDs and accessible names were preserved.

## Current public exports used

The draft integrates only exports that already exist in
`packages/ui/package.json` at preparation time:

`@kasitek-labs/ui/button`, `/checkbox`, `/input`, `/label`, `/select`,
`/table`, `/tabs`, `/textarea`.

No direct `@kasitek/design` import, `@kasitek/product-lab` import, copied shared
UI implementation, native `alert`/`confirm`/`prompt`, raw `<select>`/`<input>`/
`<textarea>`/`<button>`/`<table>` control or backend/protocol/crypto change was
introduced. Radix portals (selects, dialogs, alert dialogs, tabs) rely on the
provider-owned portal root from the shared/P3 work and must be proven by the
CSS proof gate before application.

## Shared API gaps and integration needs

1. **Multi-select adapter not publicly exported.** `packages/ui/src/fields.tsx`
   contains `MultiSelect`/`Field`/`TextField`/`ValidatedField`, but the file is
   untracked and not listed in `packages/ui/package.json` exports or
   `packages/ui/src/index.ts`. `PlanBuilder` therefore composes a local
   `CheckboxListField` from shared `Checkbox` + `Label` for the four multiple
   selects. Export a public `MultiSelect` (and field adapters) before final
   verification, then swap `CheckboxListField` to it while keeping the
   accessible group names (`Plan suites`, `Plan datasets`, `Plan graders`,
   `Plan profile N suites`).
2. **CodeBlock/CodeEditor/CodeDiff adapter not publicly exported.** `JsonEditor`
   and `JsonPreview` wrappers are retained. Plain-text `<pre className="code-block">`
   remains in `Triage` (expected/baseline/candidate actual), `Captures`
   (input/expected/actual/error), `Connections` (pairing command) and
   `Integrations` (schema/config was switched to `JsonPreview`). `Profiles`
   keeps its custom line-diff markup in the diff modal. Replace these with a
   shared CodeBlock/diff adapter when exported.
3. **Disclosure/accordion adapter not publicly exported.** Native `<details>` /
   `<summary>` remains in `Plans` (structured plan builder), `Captures`
   (provenance), `Connections` (health result), `Integrations` (schema/config)
   and `Environments` (capabilities/host binding, definition snapshot). Keep
   these as semantic disclosures or migrate when a shared disclosure adapter is
   exported.
4. **Callout/Notice, Loading/skeleton, CopyField and ConfirmDialog wrappers.**
   The shell draft keeps local compatibility shims over shared tokens/Radix
   primitives pending public Callout, loading, CopyField and ConfirmDialog
   adapters; workflow pages continue to use those wrappers and inherit the P3
   changes when the shell patch lands.
5. **Field/TextField/ValidatedField wrappers.** Pages use shared `Label` with
   `Input`/`Textarea` and explicit `aria-label` on select triggers. Adopt public
   field wrappers when exported; keep the existing label text and accessible
   names.
6. **Sentinel constant.** Each affected page defines
   `const ANY_FILTER = "__spectra_any__"` to represent empty native option
   values for Radix Select. If an entity ID could equal that sentinel, switch to
   a collision-safe sentinel or shared empty-value convention before rollout.
7. **Provider/portal integration.** As in the shell preparation, Radix Select
   and Tabs portals must render inside the provider-owned portal root with
   `--kt-*` tokens, theme, density and contrast inherited. Coordinate with the
   root shared worker before applying this patch.

## Test selector migration notes

Accessible names, labels and existing `.data-table` / `.status-pill` hooks are
preserved, but intentional shared-control DOM/role changes require test updates
by the verification owner:

- Native `<select>` elements are now Radix `Select` triggers with role
  `combobox`. Tests using `selectOption()` must open the combobox and choose the
  option by role/name. Preserved names include `Lifecycle filter`, `Suite
  filter`, `Plan filter`, `Baseline filter`, `Preset`, `Private runner
  (optional)`, `Private runner`, `Format`, `Type`, `Suite for target capability
  check`, `Regression status filter`, `Capture status filter`, `Auth mode`,
  `Kind`, `Transport`, `Auth type`, `Risk`, `Lifecycle`, `Runtime adapter`,
  `Reset mode`, `Retention`, `Action`, and all `Plan *` / `Direct plan *`
  builder names.
- The four multiple selects in `PlanBuilder` are checkbox groups with
  `role="group"` and the original `aria-label`s; tests using
  `selectOption(["support"])` must check/uncheck the corresponding checkbox by
  option label.
- Checkboxes are shared Radix checkbox buttons (`role="checkbox"`) associated
  with labels by `id`/`htmlFor`. Preserved names include `Include archived`,
  `Publish immediately`, `Pin revision`, `Ignore case`, `Trim whitespace`,
  `Requires approval`, `Confirm flaky cases`, `testOnly evaluation server` and
  `Show archived`.
- Tables use shared `Table` with a `[data-slot="table-container"]` scroll
  wrapper; `.data-table tbody tr` selectors remain valid.
- Tabs use shared Radix `Tabs`; trigger names (`Datasets`, `Graders`,
  `Graders (hosted only)`, `Targets & trust`, `From preset`, `From JSON`) and
  the Library `?tab=` query sync are preserved. Tab panels now render inside
  `role="tabpanel"` wrappers.
- `Button asChild` links (`Open target setup`, `Manage targets`, `Back to
  connections`) remain anchors with the same accessible names.

## Parent application checklist (after CSS proof gate)

1. Confirm the P2 CSS proof gate passed and record its evidence.
2. Coordinate provider/portal and any public adapter exports with the root
   shared worker and shell owner.
3. From `kastek`, run `git apply --check /tmp/spectra-p5-workflows.patch`, then
   apply it; do not stage unrelated worker files or Vercel/hosting config.
4. Update verification-owned browser tests for the intentional shared-control
   selector changes above without weakening behavioral assertions.
5. Run the bounded P5 checks (typecheck/build/unit/accessibility and workflow
   browser paths) in the approved single bounded job, then commit with evidence
   rows. Do not tick plan checkboxes before those checks pass.
