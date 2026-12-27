# Spectra managed-core preparation (P4 draft, not applied)

Date: 2026-12-27
Scope: source-only P4 managed-core draft for `products/spectra/web` per
[`spectra-design-system-migration.md`](./spectra-design-system-migration.md).
The concrete unified diff is at `/tmp/spectra-p4-core.patch` (3,528 lines,
7 changed files; 2 scoped components reviewed unchanged). Frontend source
files were **not** edited; the patch passed `git apply --check` and a static
TypeScript TSX parse against the current `kastek` tree. No builds,
typechecks, tests, browser/server runs, installs, snapshot trees, commits,
pushes, subdelegations or active frontend edits were performed.

Parent application is blocked on the P2 CSS proof gate and the provider
integration in `SpectraDesignFoundation`/`packages/ui`. Apply only after that
gate passes, on a tree that includes P3 shell wrappers (or verify their
signatures unchanged).

## Draft patch file map

The patch touches only the owned P4 files:

- `pages/Overview.tsx` — shared `Select` for suite/target, `Button` and
  `Table` primitives; stats, usage query, run submission, idempotency key,
  role guard, links and `View all runs` labels preserved.
- `pages/Runs.tsx` — shared `Input`, `Select`, `Table`, `Tabs`, `Button`;
  run list filters/search/origin/status, detail tabs (Cases / Compare &
  regressions / Evidence & CI), live SSE status/reconnect, compare baseline
  selector (`__active_baseline__` sentinel maps to `""`), rerun/promote/
  evidence/delete dialogs, downloads and polling preserved. `Run events`
  remains a native `<details>` disclosure.
- `pages/Baselines.tsx` — shared `Button`, `Input`, `Textarea`, `Label`;
  resolve/approve/rollback forms and busy close guards preserved through the
  local P3 `Modal` wrapper; managed/direct run links and rollback audit
  unchanged.
- `pages/Suites.tsx` — shared `Button`, `Input`, `Textarea`, `Checkbox`,
  `Select`, `Tabs`; list/import/editor/validation/revisions/delete/revert/
  export flows, direct/managed mode gates, multi-turn capability gate,
  grader binding and stale-edit guards preserved. Case-turn tabs keep
  `Turn n` names; native JSON textarea and grader checkbox are shared.
- `pages/Targets.tsx` — shared `Button`, `Input`, `Textarea`, `Label`,
  `Checkbox`, `Select`; list/editor for HTTP JSON, Nexus, fixture, CLI
  runtime, direct agent-server/model/cli-process target types, secret quick
  create (write-only password input preserved), headers, API key field,
  validation, test/capability check and delete confirmation preserved.
  Empty selectable options use `__empty__` and map back to `""`.
- `pages/Settings.tsx` — shared `Tabs`, `Table`, `Input`, `Select`, `Button`,
  `Checkbox`, `Label`; workspace/members/secrets/audit/account flows,
  `?tab=members`/`?invite=` initialization, role gating, invitation copy
  fields, remove/delete confirmations and pending labels preserved. Adds an
  `Appearance` tab wired to `useSharedDesignContext` from the public
  `@kasitek-labs/ui/design-provider` entry (see pending provider notes).
- `components/trial-trajectory.tsx` — only the three native buttons moved to
  shared `Button` (ATIF download, filter buttons with existing
  `.case-filter-btn`/`aria-pressed`, show-all). ATIF/coverage/step/action
  rendering, metrics, document provenance and test IDs remain product-owned.

Reviewed but unchanged (no native buttons/fields/selects/checkboxes/tables/
tabs/dialogs present): `components/run-inspection.tsx` and
`components/trial-verification.tsx`. Their comparison, verification and
provenance logic is domain-owned and stays unchanged.

Untouched: `main.tsx`, `App.tsx`, `components/ui.tsx`, `components/workflow.tsx`,
`components/NewRunModal.tsx`, `design/*`, stylesheets, workflow/direct pages,
libraries, tests, `packages/ui`, lockfile, Vercel/hosting configuration and
concurrent shared-worker files. No crypto, DPoP, token, storage-format or API
edits.

## Public exports and wrappers used

Imports come only from existing public `@kasitek-labs/ui` entries:
`/button`, `/checkbox`, `/design-provider`, `/input`, `/label`, `/select`,
`/table`, `/tabs`, `/textarea`.
Drafts/pending shared files that appeared in the concurrent shared-worker
working tree during preparation (`confirm-dialog.tsx`, `copy-field.tsx`,
`appearance-settings.tsx`, `code.tsx`, `data-table.tsx`, `feedback.tsx`,
`fields.tsx`, `command-palette.tsx`, `popover.tsx`, `pagination.tsx`,
`shell.tsx`) were not imported because they are not exported from
`packages/ui/package.json` at preparation time; the parent should recheck
these exports after the provider/API work lands and may swap annotated local
wrappers in a later cleanup.

Local domain wrappers keep their P3 APIs and stay the import surface in
pages: `components/ui` (`Notice`, `ErrorBanner`, `EmptyState`, `Loading`,
`Modal`, `CopyField`, `StatusPill`, `RolePill`, `formatDate`, etc.) and
`components/workflow` (`PageIntro`, `CapabilityBanner`, `ConfirmDialog`,
`JsonPreview`, `useAction`, `parseJsonObject`, download helpers).

## Controlled values and empty sentinels

Radix `SelectItem` values cannot be `""`, so explicit empty options use
sentinels that map back to the original `""` state:

- Runs baseline comparison: `ACTIVE_BASELINE_VALUE = "__active_baseline__"`.
- Targets Nexus server/agent/revision/deployment, workspace secret reference,
  and direct test-suite selector: `EMPTY_SELECT_VALUE = "__empty__"`.
- Overview and Suites target selectors have no explicit empty option; their
  controlled values remain `""` only while the disabled/empty source list has
  no item. All other selects are non-empty controlled values.

## Native/domain exceptions in this batch

- Native `<details>/<summary>` evidence disclosures remain (no shared
  disclosure adapter is exported yet): `pages/Runs.tsx` 1 (`Run events`),
  `components/run-inspection.tsx` 4, `components/trial-trajectory.tsx` 7,
  `components/trial-verification.tsx` 3. Existing `data-testid` hooks
  (`trial-trajectory-details`, `trial-verification-details`,
  `trajectory-view`, `run-stream-status`, provenance test IDs) are preserved.
- No native dialogs or `<dialog>` elements are added; all dialogs continue to
  use the local P3 `Modal`/`ConfirmDialog` wrappers (shared Radix stack after
  P3 application) and keep caller busy/close guards.
- Native `<details>` and semantic `<dl>` domain structures in run inspection,
  trajectory and verification are intentionally product-owned.

## Selector migration notes for the verification owner

Accessible names, visible labels, test IDs, query/deep links and pending labels
are preserved; intentional Radix DOM changes:

- Radix `Select` renders a combobox trigger instead of native `<select>`.
  Playwright `selectOption()` on these P4 controls must open the trigger and
  choose an option by role/name: Overview `Suite`/`Target`; Runs
  `Filter by origin`, `Filter by status`, `Compare baseline run`, `Rerun
  target`; Suites `Grader binding`, `Suite target`; Targets `Target type`,
  `Fixture variant`, `Method`, `Provider`, `Connected agent server`, `Agent`,
  `Published revision (immutable)`, `Deployment (must match revision)`,
  `Workspace secret reference`, `Suite`; Settings member `Role for <email>`,
  invite `Role`, and Appearance `Theme`/`Accent`/`Density`/`Contrast`.
  Existing managed/direct/rehearsal/https specs that call `selectOption` on
  these controls need that helper migration.
- Shared `Tabs` keeps tab names/roles: Runs `Cases`, `Compare & regressions`,
  `Evidence & CI`; Settings section names incl. `Members & invitations` and
  `Audit`; Suites `Turn 1`/`Turn 2` etc. Tab panels are Radix `TabsContent`
  (inactive panels unmount as before); `?tab=`/`?invite=` behavior unchanged.
- Shared `Table` keeps `.data-table` on the `<table>` and semantic
  `thead/tbody/tr/th/td` structure (inside existing `.table-wrap` layout).
- Shared `Button` removes legacy `.btn*` classes in these pages; selectors
  should use roles/accessible names (all button labels and pending labels are
  unchanged). Buttons rendered with `asChild` preserve link semantics.
- Shared `Checkbox` keeps labels `Ignore letter case` and `I trust this local
  command on my self-hosted host`; checked state is controlled.

## Public API gaps / pending parent work

1. **Provider/Appearance gate (P2/shared worker).** `Settings.tsx` imports
   `useSharedDesignContext`, `SHARED_DESIGN_ACCENTS` and appearance types from
   `@kasitek-labs/ui/design-provider`. Those exports exist only in the current
   uncommitted shared-worker `packages/ui/src/design-provider.tsx` working tree
   (not yet in the committed dist build). The parent must land that provider
   API and wire `persist` + `storageNamespace="spectra"` (and preserve public
   route light isolation/no flash) in `SpectraDesignFoundation`; until then the
   Appearance tab updates live provider state only and does not persist across
   reload. A dedicated shared `AppearanceSettings` control adapter is still
   missing.
2. **Callout/Notice adapter.** `Notice`/`ErrorBanner`/`ActionFeedback`/
   `UnsupportedPanel` still use local token-backed wrapper divs; no public
   `Callout`/`Notice` export in `@kasitek-labs/ui`.
3. **Loading adapter.** Local `Loading` status text remains; no shared
   spinner/loading status wrapper exported.
4. **ConfirmDialog / CopyField.** Shared implementations are present as
   untracked working-tree files in `packages/ui/src/{confirm-dialog,copy-field}.tsx`
   but not exported in `package.json`/`index.ts`; P4 keeps the P3 local
   wrappers (`ConfirmDialog`, `CopyField`).
5. **CodeBlock/JsonPreview and disclosure.** `Runs.tsx` keeps local
   `JsonPreview` (`pre.code-block`) and native `<details>` because no public
   `CodeBlock`/disclosure adapter exists.
6. **Semantic Badge status/role tones / DocumentList adapter.** Local
   `StatusPill`/`RolePill`/`MetaGrid` wrappers remain pending public adapters.
7. **P3 shell signatures.** P4 relies on the present signatures of local
   `Modal`, `ConfirmDialog`, `CopyField`, `Notice`, `ErrorBanner`,
   `EmptyState`, `Loading`, `PageIntro`, `CapabilityBanner` and
   `StatusPill`/`RolePill`; do not rename them before applying this patch.

## Parent application checklist (after CSS proof)

1. Confirm P2 CSS proof passed and land P3 shell/provider definitions.
2. From `kastek`: `git apply --check /tmp/spectra-p4-core.patch`, then
   `git apply /tmp/spectra-p4-core.patch`.
3. Update verification-owned browser tests for Radix selects/tabs/buttons as
   listed above without weakening assertions.
4. Run the bounded P4 checks (typecheck/build/unit + focused managed/direct
   browser journeys) in the approved single bounded job, then commit with
   evidence. This draft makes no runtime-pass claim.

Release impact: visual/client UI-only preparation; no API, schema, auth,
crypto, DPoP, storage-format (except the additive appearance preference
namespace to be wired by the provider owner), analytics, logging or deployment
changes. No production release or push is part of this draft.
