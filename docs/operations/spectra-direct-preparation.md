# Spectra direct workspace preparation (P6 draft, not applied)

Date: 2026-12-27
Scope: source-only P6 direct draft for `products/spectra/web` per
[`spectra-design-system-migration.md`](./spectra-design-system-migration.md).
The concrete unified diff is at `/tmp/spectra-p6-direct.patch` (1,570 lines,
two files). Active frontend source files were **not** edited; the patch passed
`git apply --check` against the current `kastek` tree.

No builds, typechecks, unit tests, browser/server runs, installs, snapshots,
worktrees, commits, pushes, subdelegations or active frontend edits were
performed. Verification is **not** complete; this document records source
preparation only. Parent application is blocked on the foundation CSS proof
gate and must coordinate with the P3 shell patch and shared provider/portal
work before applying.

## Draft patch file map

The patch touches only the owned P6 files:

- `products/spectra/web/src/pages/Direct.tsx`
  - Uses public shared `Button`, `Input`, `Label`, `Select`, `Table`, `Card`
    and `Badge`, plus existing domain wrappers `PageIntro`, `MetaGrid`,
    `ConfirmDialog`, `Notice`, `ErrorBanner`, `EmptyState`, `Loading` and
    `StatusPill`.
  - `DirectSummary` keeps the three stat cards (`.stat-card`, `.stat-grid`),
    values and the task table (`.data-table`) with shared `Table` primitives.
  - `DirectWorkspace` keeps the inline run form (`Suite`, `Target`, `Trials
    per case`), suite picker (`.suite-picker`, `.suite-pick.active`), suite
    detail (`.suite-detail`, task `.task-card`s), plan preview, run result
    (`.direct-run-result`), server output disclosure, baseline label input and
    `Promote run to active baseline?` confirmation.
  - `DirectResultsPage` keeps the compare selects (`Baseline bundle`,
    `Candidate bundle`), compare/retry/export actions, bundle picker
    (`.suite-picker`, `.suite-pick.active`), bundle detail, manifest and
    checksum code blocks, linked regressions, `.artifact-row` downloads and
    `Promote bundle to active baseline?` confirmation.
  - `DirectBaselinesPage` is migrated in place (select, active baseline,
    history list, badges) and its export is retained. It is currently not
    routed; see disposition below.
  - `DirectConnectionPage` keeps test/rotate/revoke actions, `.meta-grid`
    metadata, capability `.chip` badges, disconnect/revoke actions and the
    `Revoke pairing "…"?` confirmation.
  - Direct protocol calls, DPoP/token handling, query keys, polling, abort
    signals, capability checks, `DirectError` handling, redirects, labels,
    pending copy and `navigate("/servers?revoked=1")` behavior are unchanged.
- `products/spectra/web/src/pages/Servers.tsx`
  - Pairing form uses shared `Input`, `Label` and `Button` while keeping the
    `Display name (optional)`, `Server URL` and `Pairing code` labels,
    password/autocomplete attributes, validation, error notices and pending
    copy.
  - Saved connections keep `.connection-row`, `.connection-main`,
    `.direct-url`, permission/workspace/thumbprint text, `Connected` badge,
    connect/open/disconnect/revoke/forget actions, inline feedback and both
    confirmations (`Revoke pairing "…"?`, `Forget "…"?`).
  - Navigation links use shared `Button asChild`; `Brand`, `PageIntro`,
    revoked/active notices, saved-pairings empty state and the run-server help
    details (`Pairing, CORS & limits`) are preserved.
  - `normalizeServerUrl`, `connectDirect`, `reconnectDirect`,
    `disconnectDirect`, `forgetDirect`, `revokePairing`, navigation and error
    copy are unchanged.

## Preserved hooks and behavior

The draft intentionally preserves these DOM/test hooks and contracts:

- Direct: `.direct-url`, `.direct-name` (shell), `.direct-run-result`,
  `.suite-detail`, `.suite-picker`, `.suite-pick`, `.suite-pick.active`,
  `.promote-row`, `.artifact-row`, `.meta-grid`, `.baseline-active`,
  `.simple-list`, `.data-table`, `.status-pill.status-*`, `.page-head`,
  `.field`, `.direct-grid`, `.stat-card`, `.chip-row .chip`,
  `pre.code-block`.
- Servers: `.servers-page`, `.servers-nav`, `.servers-main`, `.servers-grid`,
  `.servers-help`, `.connection-list`, `.connection-row`, `.connection-main`,
  `.direct-url`, `.field`, `.page-head`, `.sample-badge`, `pre.code-block`.
- Accessible labels and button names: `Display name (optional)`, `Server URL`,
  `Pairing code`, `Pair server and open workspace`, `Connect`, `Disconnect`,
  `Revoke pairing`, `Forget`, `Direct target`, `Baseline bundle`,
  `Candidate bundle`, `Baseline suite`, `Baseline label on your server`,
  `Promote to baseline`, `Run suite on this server`, `Open result bundle`,
  `Compare on server`, `Test connection`, `Rotate browser key`, and the
  existing confirmation titles.
- Existing `direct.spec.ts` journeys for pairing, reconnect, run/promote,
  compare, downloads, manifest/checksums, connection metadata and revoke keep
  their class/text hooks. Direct shell/nav/search is owned by the P3 patch and
  was not changed here.

## Intentional selector and DOM migration notes

These are shared-control consequences for the verification owner; behavior
and accessible names are intended to stay equivalent:

1. **Radix `Select` replaces native `<select>`** for `Direct target`,
   `Baseline bundle`, `Candidate bundle` and the unrouted `Baseline suite`.
   The trigger keeps its label/`aria-label`, but existing native operations
   such as `getByLabel("Direct target").selectOption(...)`,
   `getByLabel("Baseline bundle").locator("option")` and
   `expect(getByLabel("Direct target")).toHaveValue(...)` must be migrated to
   open the combobox and choose an option by role/name (or assert the trigger's
   selected text). Known direct/rehearsal call sites include
   `direct.spec.ts` lines around 106, 116-117, 123-124 and 553, and
   `rehearsal.spec.ts` lines around 180, 187-188, 201 and 208-209.
2. **Confirmations become `alertdialog` once P3 `ConfirmDialog` is applied.**
   `ConfirmDialog` remains API-compatible, but the P3 wrapper renders Radix
   `AlertDialog` with role `alertdialog`, not `dialog`. Update direct/Servers
   confirmation queries (`Promote run to active baseline?`,
   `Promote bundle to active baseline?`, `Revoke pairing "…"?`,
   `Forget "…"?`) accordingly. Existing examples include `direct.spec.ts`
   lines around 77, 162 and 820, `upgrade.spec.ts` around 85, and
   `rehearsal.spec.ts` around 170 and 243. Modal dialogs remain role `dialog`.
3. **Card replaces `<section className="panel">` and `<article>` markup** on
   Direct/Servers while retaining `.panel`, `.task-card`, `.stat-card` and
   other class hooks. Existing `section.panel` queries in
   `direct.spec.ts`/`managed.spec.ts` target workflow Connections/Integrations
   panels, not these pages; any new `section.panel` or `article.task-card`
   query for Direct/Servers would need a class/role update.
4. **Saved pairing row structure:** `.connection-row` now sits on the inner
   shared `Card` inside the `<li>` rather than on the `<li>` itself.
   `.connection-row` text/button queries and the pairing helper continue to
   work; a selector requiring `li.connection-row` would need updating.
5. **Shared `Table` wrapper:** `.data-table` stays on the `<table>`, while the
   legacy `.table-wrap` wrapper class is replaced by the shared table scroll
   wrapper. No Direct/Servers browser test queries `.table-wrap`.
6. **Metadata values:** `MetaGrid` keeps `.meta-grid` and text values; mono
   metadata uses `<span className="mono">` instead of `dd.mono` so the
   wrapper's `dl/dt/dd` API and legacy font sizing are preserved.
7. **Saved-pairings empty state:** `No paired servers yet.` now renders via
   shared `EmptyState` (`strong` title) instead of a muted paragraph; the text
   assertion remains valid.

## `DirectBaselinesPage` disposition

`DirectBaselinesPage` is exported from `Direct.tsx` but is not wired in
`App.tsx`; `/direct/baselines` renders the shared workflow `BaselinesPage`.
The draft migrates the exported component in place and retains the export, so
no behavior is removed. Its final disposition (route/use or owner-approved
removal) remains pending and must be recorded before the completion gate.

## Native/domain exceptions kept

These remain native/semantic pending public shared adapters, and are listed
for the final exceptions record:

- Native `<details>/<summary>` disclosures for run output, bundle manifest and
  comparison fallback output; semantic disclosure behavior is exact today.
- Native `<pre className="code-block">` and inline `<code>` for server output,
  manifests/checksums, comparison fallback JSON and servers help commands until
  a public `CodeBlock`/JSON preview adapter exists.
- Existing `MetaGrid` semantic `<dl>/<dt>/<dd>` composition until a shared
  DescriptionList adapter is exported.
- `Brand`/`SpectraMark` remain behind the existing domain wrapper pending a
  public product-mark adapter; no direct `@kasitek/design` import was added.
- Legacy structural hooks (`.panel-head`, `.stack`, `.field`, `.page-actions`,
  etc.) remain inside shared `Card`/`Button`/`Input`/`Select` composition to
  preserve layout and test hooks.

## Shared API gaps (root shared worker / parent)

Only public exports present in `packages/ui/package.json` were used:
`@kasitek-labs/ui/badge`, `/button`, `/card`, `/input`, `/label`, `/select`,
`/table`. No direct `@kasitek/design` import, no `@kasitek/product-lab`
import, no raw HTML form/table controls and no native
`alert`/`confirm`/`prompt` remain in the patched pages.

Still needed publicly before replacing the remaining domain shims:

1. Callout/Notice/ErrorBanner adapter with `info|success|warning|error` tones
   and `role=alert`/`role=status` semantics.
2. Loading/skeleton status adapter preserving `role=status` and label text.
3. Product mark/brand adapter for `Brand`/`SpectraMark`.
4. Icon adapter for the local icon map.
5. `CopyField` adapter (read-only input, copy button, feedback, masking hook).
6. Public shared `ConfirmDialog` export over AlertDialog (the P3 composition
   currently lives in Spectra's workflow wrapper).
7. `CommandDialog`/palette adapter.
8. `CodeBlock`/JSON preview adapter for the retained `<pre className="code-block">`
   sites.
9. Optional `Badge` status/role tone adapter and shared
   `DescriptionList`/MetaGrid adapter.
10. The concurrently added shared files `fields.tsx`, `confirm-dialog.tsx`,
    `copy-field.tsx`, `command-palette.tsx`, `popover.tsx`, `pagination.tsx`,
    `code.tsx` and `feedback.tsx` are untracked/unexported at preparation time
    and were **not** used as dependencies.

Concurrent shared-worker edits in `packages/ui/src` and the untracked P3
preparation doc were left untouched.

## Apply-check result

From `/home/enoch/aworkspace/kasitek-labs/kastek`:

```text
$ git apply --check /tmp/spectra-p6-direct.patch
(exit 0, no output)
```

The patch contains only `products/spectra/web/src/pages/Direct.tsx` and
`products/spectra/web/src/pages/Servers.tsx`. No unrelated worktree files were
staged or modified.

## Parent application checklist (after CSS proof gate)

1. Confirm the foundation CSS proof gate passed and record its evidence.
2. Coordinate the P3 shell patch, provider/portal integration and shared API
   gaps above; apply only when the parent owns the integration window.
3. From `kastek`, run `git apply --check /tmp/spectra-p6-direct.patch`, then
   `git apply /tmp/spectra-p6-direct.patch`. Do not stage unrelated worker
   files or Vercel/hosting configuration.
4. Update verification-owned browser selectors for Radix `Select` and
   `AlertDialog` as noted above without weakening behavioral assertions.
5. Run the bounded P6 direct/direct-switch/HTTPS/upgrade checks in the approved
   single bounded job, then commit the batch with evidence. Do not mark P6
   verification complete until those checks and manual/browser evidence pass.
