# Spectra design-system migration coverage audit

Read-only source audit. Baseline audited 2026-12-27 at `e7de8e4332ef8c72b5f515e8e62dac304903b7d2`; during the audit the
live integration worker committed `345aaa164` ("Use shared CodeBlock in Spectra managed core evidence"), replacing raw
`<pre>` blocks in `run-inspection.tsx`, `trial-trajectory.tsx`, `trial-verification.tsx`, and `Targets.tsx` with shared
`CodeBlock`. This audit did not touch those files; findings below record the `e7de8e433` baseline plus that landed
follow-up where relevant. Current live `HEAD` is `345aaa164`. No builds, typechecks, tests, installs, servers, browsers,
process jobs, commits, pushes, subagents, or source edits were performed by this audit. This document does not tick the
migration checklist.

Post-audit source note (2026-12-27): the findings below are preserved as the historical baseline audit. Later commits
`93adb0c45`/`15279e850` (legacy CSS/token cleanup), `26b138c9a`/`4f9a05321` (Disclosure/DescriptionList), and
`7fd5d23ed`/`07412885c` (exact shared supplemental icon glyphs + generic `BrandMark`/`BrandLockup`; local
`Icon.tsx`/`SpectraMark`/`Brand` removed) resolve the source gaps in rows below. Affected verification for the
icon/brand commits passed at verified source `07412885c` (shared UI build + 106/106 tests, Spectra production build
including `tsc --noEmit`, focused built-app smoke + blocking typography 1/1 each, static scans/boundaries); unchanged
domain suites remain historical `9b23187eb` evidence. See `spectra-design-exceptions.md` §3,
`spectra-checklist-status.md` and `spectra-runtime-verification.md`.

Inputs reviewed:

- [`AGENTS.md`](../../AGENTS.md), the migration plan, and the evidence/preparation docs:
  [`spectra-baseline-evidence.md`](./spectra-baseline-evidence.md),
  [`spectra-foundation-evidence.md`](./spectra-foundation-evidence.md),
  [`spectra-shared-ui-evidence.md`](./spectra-shared-ui-evidence.md),
  [`spectra-shell-preparation.md`](./spectra-shell-preparation.md),
  [`spectra-core-preparation.md`](./spectra-core-preparation.md),
  [`spectra-workflows-preparation.md`](./spectra-workflows-preparation.md),
  [`spectra-direct-preparation.md`](./spectra-direct-preparation.md).
- Patch drafts `/tmp/spectra-p3-shell.patch`, `/tmp/spectra-p4-core.patch`, `/tmp/spectra-p5-workflows.patch`,
  `/tmp/spectra-p6-direct.patch`. All files named in the four patches are present in the committed tree; the committed
  implementation supersedes the drafts in several places (see [Draft-to-source reconciliation](#draft-to-source-reconciliation)).

Status vocabulary used below:

- **Implemented**: present in current source on `main`.
- **Drafted/planned only**: specified in a preparation/patch/plan document but not present in current source.
- **Verified**: backed by a recorded execution result in the evidence docs. This audit did not run checks itself.

## 1. Prioritized actionable gaps

### P0 — Required before the migration can be called complete

| Gap | Current evidence | Action needed |
| --- | --- | --- |
| Existing browser suite still targets pre-migration DOM/roles | None of the 10 existing browser specs were updated after migration (only `design-proof.spec.ts` and fixtures were added). `direct.spec.ts`: 17 `selectOption()` calls; `managed.spec.ts`: 20; `rehearsal.spec.ts`: 12; `https.spec.ts`, `ory.spec.ts`, `upgrade.spec.ts` also use it. `managed.spec.ts:758` still does `.locator("select").selectOption("viewer")`. Confirmation dialogs are shared `AlertDialog` (`role=alertdialog`), but existing specs still query `getByRole("dialog")` for confirmations (for example `managed.spec.ts:111,122,254,279,351,540,681`, `direct.spec.ts:77,162,184,263,437,820`, `rehearsal.spec.ts:50,170`). `accessibility.spec.ts:125` queries `.palette-item.active`, which the shared `CommandPalette` no longer emits. | Add Radix Select/combobox helpers and update all existing specs without weakening assertions. Change confirmation queries to `alertdialog` while keeping `dialog` for `Modal` dialogs. Replace `.palette-item.active` with `[role="option"][aria-selected="true"]` or restore an approved hook. Run the full bounded suite. |
| Direct browser specs cannot authenticate with the current helper | `tests/browser/direct-pairing.ts:4-28` (`signInForDirect`) still fills `Email`, `Display name`, and clicks `Continue to workspace` on `/login`. Current [`Login.tsx`](../../products/spectra/web/src/pages/Login.tsx) is Ory-only and has none of those fields; only `Continue with KasiTek` exists. This blocks `accessibility.spec.ts` direct test and the direct/direct-switch/https/rehearsal/upgrade specs before they reach migrated UI. | Migrate `signInForDirect` to the real Ory `signIn` helper or the Ory test server flow, preserving the workspace lookup and direct-pairing behavior. This was already flagged in `spectra-baseline-evidence.md` §5 item 7 and remains unresolved. |
| Legacy CSS/token cleanup and P7 deletions are not done | [`styles.css`](../../products/spectra/web/src/styles.css) is still 2,800 lines, still imported by `console.css:22`, still contains legacy teal tokens (`--sp-accent: #66deaf`, `--sp-accent-strong: #83eabe`), 254 lines with hex/rgba color literals, and dead legacy rules for `.modal-backdrop`, `.modal*`, `.palette-*`, `.btn*`, `.nav-open`, `.nav-scrim` (TSX uses none of those overlay/button/nav selectors; `.modal-actions` is still used in 5 files and needs a surviving structural rule). [`console-fonts.css`](../../products/spectra/web/src/console-fonts.css) still exists (unimported). Local [`Icon.tsx`](../../products/spectra/web/src/components/Icon.tsx) remains. No static-scan evidence exists. | Delete `styles.css` and `console-fonts.css` after moving surviving layout classes to explicit layered, token-backed rules; delete/replace local `Icon.tsx` or formally approve it as an alias adapter. Replace teal/status/danger/warning literals with `--kt-*` tokens; classify the four literals in `console.css` and the approved landing/auth literals (`landing.css` 12, `spectra-auth.css` 27). Run the P7 static scan and contrast check. |
| Missing shared parity for MetaGrid, disclosures, and inspection structure | [`workflow.tsx:197-208`](../../products/spectra/web/src/components/workflow.tsx) still defines local `MetaGrid` (`dl/dt/dd`); `@kasitek-labs/ui` has no `DescriptionList` export. 27 native `<details>` remain across 11 files: `NewRunModal.tsx` 1; `run-inspection.tsx` 4; `trial-trajectory.tsx` 7; `trial-verification.tsx` 3; `Environments.tsx` 2; `Captures.tsx` 2; `Connections.tsx` 2; `Integrations.tsx` 1; `Plans.tsx` 1; `Direct.tsx` 3; `Runs.tsx` 1. At the `e7de8e433` baseline 15 raw `<pre>` remained (`run-inspection.tsx` 5, `trial-trajectory.tsx` 8, `trial-verification.tsx` 1, `Targets.tsx:1312` 1); concurrent live integration edits landed in commit `345aaa164` during this audit and replaced those with shared `CodeBlock`, leaving 0 raw `<pre>` in those four files at current `HEAD`. `run-inspection`/`trial-verification` otherwise remain largely unchanged in P4. No formal exceptions log exists in `docs/operations/` (§7.2 is still unchecked). | Either add shared `DescriptionList`/disclosure adapters or record each retained native occurrence in the formal exceptions log with file, control, reason, keyboard/accessibility coverage, and owner approval. Confirm the live `CodeBlock` edits typecheck/behave and account for any remaining raw `<pre>`/code sites. |
| Icon/brand coverage is approximate and undocumented | [`Icon.tsx:8-33`](../../products/spectra/web/src/components/Icon.tsx) keeps a 23-entry alias table mapping missing names to unrelated upstream icons (`Play → Activity`, `Library → BookOpen`, `Crosshair → CircleDot`, `Plug → Server`, `GitCompare → ArrowUpDown`, `Cpu/Wrench → Settings2`, `Target → CircleDot`, etc.) and silently falls back to `FileText` at line 41. `@kasitek/design/icons` lacks those names. [`ui.tsx:21-37`](../../products/spectra/web/src/components/ui.tsx) uses shared `ProductMark` for `SpectraMark`, but `Brand` keeps a local “Spectra / by KasiTek” lockup. `icons.ts` is deleted and the `dangerouslySetInnerHTML` map is gone. | Decide per missing icon: add to canonical design repo or record an approved exception; avoid silent semantic remapping/fallback. Record the local `Brand` lockup (or add a canonical lockup upstream) in the exceptions log. Verify icon size/class hooks and accessible names in tests. |

### P1 — Required for behavioral/accessibility acceptance and the Appearance workflow

| Gap | Current evidence | Action needed |
| --- | --- | --- |
| Settings Appearance and persistence lack browser verification | Implemented in source: `Settings.tsx:3,139-140,893-901` uses `AppearanceSettings` from `@kasitek-labs/ui/appearance-settings`; `SpectraDesignFoundation.tsx:65-69` mounts one provider with `persist` and `storageNamespace="spectra"`; `appearance.ts:28-48,82-99` uses `kasitek-spectra-*` keys, dark/spectra defaults, synchronous pre-paint attributes, and a reset path in the shared control. There are no browser tests for Settings Appearance or persistence. | Add browser coverage for theme system/light/dark, accent, density, UI/content/code sizes, contrast, reduced motion; live console/portal updates; reload persistence; malformed/unavailable storage fallback; reset; no flash; public landing/auth unaffected. |
| Public isolation proof uses the wrong storage keys | `design-proof.spec.ts:429-435` sets `kasitek-theme`, `kasitek-density`, `kasitek-accent` (and an invalid accent `indigo`), but Spectra now reads `kasitek-spectra-*` keys. The existing proof therefore does not exercise Spectra console preference isolation for `/` and `/login`. The recorded 7/7 proof predates P3–P6, and Login's notices now render through the shared `Notice` wrapper (`ui.tsx:62-76`, `Login.tsx:38-44`) while `spectra-auth.css` still styles `.banner-*`. | Change the test to seed valid `kasitek-spectra-*` values, add console/system theme variations and mobile `/` + `/login`, and render cancelled/invite/boot-error notice states on Login. Re-run blocking typography, public isolation, and login flow checks after P3–P6. |
| Accessibility/responsiveness coverage is narrower than the plan | `accessibility.spec.ts` checks only 390/820/1360 (plan requires 320/390/768/1024/1440), no 200% zoom, light/system/high-contrast/reduced-motion app routes, mobile Sheet focus/background inertness, nested dialogs/busy close guards, or appearance controls. Its unnamed-input audit only queries `input, select, textarea` (`accessibility.spec.ts:23`), so Radix `combobox`/`checkbox`/`tab` controls are not covered there. It does not explicitly cover `/environments`, `/direct`, or several `/direct/*` shared-page routes. | Expand the accessibility spec (or add focused specs) for all breakpoints, zoom, themes/contrast/motion, all shell/nav/sheet/overlay behaviors, and accessible names on Radix controls. Add explicit route coverage for every migrated route/deep link, including managed/direct parity for shared pages. |
| Pattern decisions still open (Loading, Toast, metrics, sentinels, Settings tabs) | `Loading` renders shared spinner (`feedback.tsx:307-327`); 0 uses of shared `Skeleton` despite 48 loading callsites and the plan/AGENTS preference for skeletons on initial content. `Toaster` is mounted (`SpectraDesignFoundation.tsx:32-35`), but no Spectra file imports/calls `toast`; transient feedback remains inline `Notice`/`ActionFeedback` (including `CopyField`, which shows inline `Copied`/`Copy failed` state at `copy-field.tsx:71-127`). `Overview.tsx:127-156` stat cards remain local `.stat-card` divs/links (Direct uses shared `Card`). Radix empty sentinels (`__spectra_any__`, `__empty__`, `__active_baseline__`) are plain strings that can collide with entity IDs. Settings reads only `?tab=members`/`?invite=` (`Settings.tsx:29`); Appearance and other tabs do not initialize from `?tab=`. | Decide and record: Which initial-loading sites move to shared `Skeleton`? Which transient successes move to shared toast (or are inline-notice exceptions)? Whether Overview metrics need shared Card/Metric wrapper (no chart library exists). Harden or document empty-select sentinel collisions. If checklist §6.8 requires `?tab=appearance`/`secrets`/`audit`/`account` deep links, sync Settings tabs to the query string and test. |

### P2 — Build, verification, and records closure

| Gap | Current evidence | Action needed |
| --- | --- | --- |
| Production Docker/build risk from test-only Tailwind source | `console.css:21` declares `@source "../tests/fixtures";`, but `.dockerignore` excludes `products/spectra/web/tests`. The Dockerfile has never had a full image build run (evidence says only inspected/frozen install). Tailwind's behavior for a missing `@source` path in the Docker context is unverified. | Remove the test-only fixture source from the production stylesheet (or provide it in a fixture-only config), then run a fresh frozen-lockfile Docker image build in the bounded slot. |
| Final bounded verification is still mostly unrun | Verified from evidence: registry/dependency recheck, frozen install, UI build/typecheck, 102/102 UI tests, CSS proof 7/7 (Node 24, 3 GB scope), blocking typography, real Ory login + direct pairing smoke in the fixture; P3–P6 evidence rows record typechecks only. Not run: Spectra unit tests (9 files / 40–41 declarations), Spectra production build, `verify:boundaries`, all 10 existing browser specs / 17 tests, `test:browser:ory` separately, appearance persistence/reset/corrupt-storage browser checks, 320/390/768/1024/1440 + light/dark/system/high-contrast/reduced-motion/200%-zoom sweep, production preview deep links, static scans, rollback rehearsal, P0 baseline screenshot capture. Evidence ledger rows for Legacy removal and Final verification are empty. | Run the single sequential bounded job from §7.1 and record exact Node/systemd/MemAvailable/commit/command/artifact results. Do not count the P2 fixture proof or source typechecks as full migration verification. |
| CI/verification wiring check | `.github/workflows/browser-e2e.yml` runs `pnpm test:spectra:browser` only; `playwright.config.ts` ignores `ory.spec.ts`, so Ory is not run in that job. Root `test:spectra:browser` has no shared-UI prebuild step, though the `pnpm dev` webServer now chains UI build. CI browser job timeout/ordering and Ory config were not re-verified after the new dependency/build chain. | Confirm CI builds shared UI before browser runs and decide whether `test:browser:ory` belongs in CI or only the final bounded job; keep workflow edits minimal and separate. |
| Records/exceptions/release/cleanup disposition incomplete | No formal exceptions log (§7.2) or final release record/rollback rehearsal. `DirectBaselinesPage` is migrated in place (`Direct.tsx:1196`) but remains exported and unrouted (`App.tsx:689` routes `/direct/baselines` to shared `BaselinesPage`). `spectra-shared-ui-evidence.md:139-148` still says build/typecheck/tests/browser are pending and lists missing adapters/exports that have since landed; `packages/ui/README.md` and docs may need current-state updates. | Record accepted native/domain exceptions; decide `DirectBaselinesPage` keep/removal with owner approval; complete release decisions (documentation, analytics/logging/version/validation/rollout/rollback with explicit not-applicable) and rollback rehearsal; refresh stale evidence text and ensure only intended files are committed. |

## 2. Implementation status vs checklist

### 2.1 Foundation and shared prerequisites

| Area | Status | Evidence |
| --- | --- | --- |
| Package/version/registry recheck and upstream design status | Implemented and Verified | `spectra-baseline-evidence.md` §1.2; `@kasitek/design` `0.1.0-alpha.0`, design HEAD `7561a22` clean; no upstream change/publish. |
| Tailwind v4, shared UI source scanning, layered `console.css`, provider chain | Implemented and Verified (CSS proof) | `vite.config.ts` has `tailwindcss()`; `main.tsx:9` imports only `console.css`; `console.css` declares `@layer theme, base, legacy-console, components, utilities`, imports Tailwind theme/utilities, `tw-animate-css`, UI theme/design, and legacy CSS; `package.json` chains `@kasitek-labs/ui build`; CSS proof 7/7 recorded in `spectra-baseline-evidence.md` §4. |
| Blocker B/C/D shared provider, portal root, Sonner theme | Implemented and Verified at shared/fixture level | `packages/ui/src/{design-provider,design-portal,sonner,confirm-dialog,command-palette,appearance-settings,feedback,code,fields,...}.tsx`; `packages/ui/test/*` 102/102; `design-proof.spec.ts` nested portals/themes/motion/persistence-independent fixture. |
| Spectra namespace, synchronous pre-paint appearance, reset | Implemented; browser verification pending | `appearance.ts`; `SpectraDesignFoundation.tsx`; `Settings.tsx` Appearance tab. |
| Spectra accent contrast + legacy token replacement | **Not implemented** | `styles.css:19-21` keeps teal `--sp-accent*`; 254 lines with hex/rgba literals; `console.css:32-35` literals unclassified. |
| Overlay/local CSS removal | **Not implemented** | `.modal*`, `.palette-*`, `.nav-open`, `.nav-scrim` still in `styles.css`; no consumers in TSX. |
| Icon/brand shared replacement | Partial / implemented with exceptions | `Icon.tsx` wraps shared icons with alias table; `icons.ts` removed; `ui.tsx` uses shared `ProductMark`; local lockup/aliases need approval or upstream additions. |
| Shared adapter inventory and exceptions log | **Drafted/planned only** (preparation docs only) | No committed inventory/`§7.2` exceptions log; this audit supplies the missing inventory and gap list. |
| Build/Docker/CI frozen path | Source implemented; full verification pending | Dockerfile copies monorepo root and builds `@kasitek/spectra-web` (which builds shared UI); full Docker image not built; `.dockerignore` tests exclusion vs `console.css` `@source` risk above. |

### 2.2 Phase batches (P3–P6) and source coverage

| Batch | Checked-in source | Evidence status | Residuals |
| --- | --- | --- | --- |
| P3 shell/primitives | `123afd33b`: `App.tsx`, `ui.tsx`, `workflow.tsx`, `Icon.tsx`, deleted `icons.ts`, `AuthShell.tsx` comment, `NewRunModal.tsx` | Typecheck + 102 shared UI tests recorded; browser selector/accessibility/typography check pending | Existing shell/a11y selectors not migrated; `.palette-item.active` dropped vs draft; P7 deletions pending. |
| P4 managed core | `2e21a7e52`: `Overview`, `Runs`, `Baselines`, `Suites`, `Targets`, `Settings`, `trial-trajectory` buttons; `345aaa164`: inspection/trajectory/verification/Targets `CodeBlock` migration | Typecheck recorded for P4; browser journeys/selectors pending | `run-inspection`/`trial-verification` otherwise unchanged; 14 native `details` remain across inspection/trajectory/verification; Settings Appearance browser checks absent; `?tab=` sync limited. |
| P5 workflows | `85d19dd71`: all 9 files under `pages/workflows/`, including embedded `PlanBuilder` and `IntegrationsPanel` | Typecheck recorded; browser workflow checks pending | Native disclosures remain in Plans/Captures/Connections/Integrations/Environments; `pre` remain in some files; sentinel collision risk; browser selectors pending. |
| P6 direct/servers | `e7de8e433`: `Direct.tsx`, `Servers.tsx`; `DirectBaselinesPage` migrated, still exported/unrouted | Typecheck recorded; direct/direct-switch/https/upgrade browser checks pending | Direct auth helper broken; `details` remain in Direct (3) and Servers help; `Targets.tsx:1312` `pre` outside P6; disposition pending. |
| P7 legacy removal | Not started in source beyond `icons.ts` deletion and `main.tsx` moving to `console.css` | Not run | All cleanup/static-scan/exceptions/docs/release items open. |

All 31 baseline TSX files plus the foundation TSX wrapper exist in `products/spectra/web/src`; route inventory in `App.tsx` preserves 45 `<Route>` elements (43 path routes + 2 pathless shell layouts, 3 public paths, 20 managed, 19 direct, wildcard). `src/state/*` and `src/lib/*` are unchanged by the migration (`git diff 5298d01e6..HEAD` was empty for them), preserving direct/Ory/DPoP/session/security source boundaries; this is a static observation, not runtime verification.

### 2.3 Component and pattern mapping (section 3)

| Target | Status | Concrete evidence / gap |
| --- | --- | --- |
| Local primitives in `components/ui.tsx` | Implemented (shared adapters) with local wrappers | `SpectraMark`/`Brand` use `ProductMark` (`ui.tsx:21-37`); `StatusPill`/`RolePill`/`ErrorBanner`/`Notice`/`EmptyState`/`Loading` delegate to `@kasitek-labs/ui/feedback`; `Modal` uses Radix `Dialog` (`ui.tsx:95-106`); `CopyField` uses shared `CopyField` (`ui.tsx:108-111`). Hooks/roles preserved in source; browser verification pending. |
| `MetaGrid` / description list | **Missing shared adapter** | Local `dl` in `workflow.tsx:197-208`; no shared export. |
| `SearchPalette` / `CommandDialog` | Implemented, hook drift | `workflow.tsx:248-378` uses shared `CommandPalette`; draft claim that `.palette-item.active` is preserved is false in current source (`command-palette.tsx` uses `.kt-cmd-option` + `role=option`). |
| `ConfirmDialog` | Implemented | Shared AlertDialog wrapper (`workflow.tsx:159-195`, `packages/ui/src/confirm-dialog.tsx`); existing specs still expect `dialog`. |
| `JsonEditor` / `JsonPreview` / `CodeBlock` / `CodeDiff` | Implemented across pages; baseline residuals fixed in `345aaa164` | Shared exports used in `workflow.tsx`, Profiles `CodeDiff`, Triage/Captures/Connections/Servers/Direct `CodeBlock`. At `e7de8e433`, `run-inspection`/`trial-trajectory`/`trial-verification`/`Targets.tsx:1312` retained 15 raw `<pre>`; `345aaa164` replaced them with shared `CodeBlock` (current `HEAD` has 0 raw `<pre>`; re-verify the follow-up build/typecheck/browser run). |
| `NewRunModal` | Implemented with shared controls | Managed-only provider/dialog, Tabs/Select/Input/Button, `details` at line 616 retained. |
| `TrialInspect*` / `TrajectoryInspect` / `TrialVerificationList` | Partially implemented | Shared `Notice`/buttons/status pills where present; `345aaa164` now uses shared `CodeBlock` (baseline had 15 raw `<pre>`), but domain markup retains 14 native `details` and no shared Disclosure/Card migration; `trial-trajectory` only buttons changed in P4. |
| Buttons/inputs/selects/checks/tables/tabs | Implemented in Spectra source | `grep` finds 0 raw `<button>`, `<input>`, `<select>`, `<textarea>`, `<table>` in `products/spectra/web/src/**/*.tsx`; shared `Button`, `Input`, `Textarea`, `Label`, `Select`, `Checkbox`, `Table`, `Tabs`, `MultiSelect` used. Radix DOM/role selector migration and responsive tests pending. |
| Pagination / Popover / Tooltip / DropdownMenu | Shared adapters exist; not used in Spectra source | No callsites found. Record as not applicable unless a list/filter pattern needs them; do not treat as missing source by itself. |
| Charts/metrics | Partial | No chart library/callsite; Direct stat cards use shared `Card`; Overview `.stat-card` markup remains local (`Overview.tsx:127-156`). Document accessible metric/table treatment. |
| Toaster | Mounted, no product toast callsites | `SpectraDesignFoundation.tsx:32-35`; no `toast` import in Spectra source. Inline `Notice`/`ActionFeedback` and CopyField inline feedback remain. Decide migration vs exception. |
| Icons/brand | Partial with aliases | See P0 gap above. |
| Disclosures | **Native only, unclassified** | 27 `<details>` across 11 files; see P0 gap. |

### 2.4 Tests and verification inventory

| Area | Status | Details |
| --- | --- | --- |
| Shared UI tests | Verified (prior run) | 102/102 in `spectra-baseline-evidence.md`; includes provider storage namespace/corrupt/failure tolerance, portal ref-counting, adapters. |
| CSS/design proof | Verified (prior run) | 7/7 bounded run on Node 24 (`run-20261227-111431.log`), including nested portals/themes/high-contrast/motion/public typography/real Ory+direct smoke; fixture-only for controls. |
| Existing browser specs (10 files / 17 tests) | **Not verified / selectors stale** | Untouched in migration; direct helper broken; Radix select/alertdialog/palette selectors need migration; no responsive/theme/appearance coverage. |
| `tests/browser/accessibility.spec.ts` | Present but incomplete | 2 tests; 390/820/1360, subset of routes; palette hook broken; no 320/768/1024/1440, 200% zoom, light/system/high-contrast/reduced motion, Settings Appearance, mobile Sheet focus, nested overlays/busy guards; does not include all routes. |
| Public surface | Verified at P2 fixture only; needs recheck | `typography.spec.ts` checks typography/card/fonts; `design-proof.spec.ts` public test uses wrong storage namespace; Login notices/mobile not covered after shared `Notice` switch. Landing/Login/AuthShell/landing.css/spectra-auth.css/landing-fonts.css source preserved (AuthShell comment only). |
| Unit tests (9 files) | Present, unchanged; not run in final job | `products/spectra/web/tests/*.test.ts`; final job must run `pnpm --filter @kasitek/spectra-web test` (40/41 declarations). |
| Build/boundary/browser/Ory/rollback | Not verified | Evidence ledger rows P7/Final empty; full Docker not built; no rollback rehearsal; P0 baseline screenshots not captured (`spectra-baseline-evidence.md` §4). |

## 3. Draft-to-source reconciliation

All four patch file sets landed in commits `123afd33b`, `2e21a7e52`, `85d19dd71`, and `e7de8e433`; no patched route/component remains draft-only. Differences between drafts and landed source that affect the checklist:

- Landed P3/P4/P5/P6 switched local wrappers to the shared public adapters that P1 exported (`feedback.tsx`, `confirm-dialog.tsx`, `command-palette.tsx`, `code.tsx`, `copy-field.tsx`, `appearance-settings.tsx`, `fields.tsx`), so preparation-doc statements about pending local shims/adapters are superseded.
- P3 preparation claimed `SearchPalette` preserved `.palette-item.active`; landed `CommandPalette` uses `.kt-cmd-option`/`role=option`, leaving `accessibility.spec.ts:125` stale.
- P4 preparation noted `run-inspection`/`trial-verification` reviewed unchanged; at the baseline commit they still retained native `details`/`pre`. Follow-up commit `345aaa164` migrated the `pre` blocks to shared `CodeBlock`; native `details` remain.
- P5/P6 preparation allowed retained `<details>`/`<pre>` pending public adapters; those adapters now exist for code (`CodeBlock`/`JsonPreview`) and are now used in inspection contexts as well, but not for description list/disclosure; the 27 native `<details>` still need migration or formal exceptions.
- P7 cleanup, selector test migration, appearance/public browser proof, static scans, exceptions log, production build/browser/Ory/rollback/release record remain planned only.

## 4. Suggested completion order for integration

1. Fix `direct-pairing.ts` sign-in and migrate all existing browser selectors/roles (`selectOption`, `alertdialog`, palette option), then run all unit + browser checks in the single bounded job.
2. Finish P7 CSS/token cleanup and icon/brand decisions, including contrast validation and static scans.
3. Close adapter/exception gaps (MetaGrid, 27 native disclosures, icon aliases/lockup; verify `345aaa164` build/typecheck/browser) and decide Skeleton/Toast/Overview metrics/sentinel handling.
4. Extend and run accessibility/theme/responsiveness/appearance/public-surface tests; fix the wrong storage keys in the public isolation proof.
5. Verify Docker/frozen build and CI ordering; update evidence ledger, exceptions log, release record, rollback rehearsal, and `DirectBaselinesPage` disposition.
