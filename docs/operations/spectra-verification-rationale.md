# Spectra verification plan rationale

Docs-only review of [`spectra-design-system-migration.md`](./spectra-design-system-migration.md)
on 2026-12-27, based on committed `HEAD` `4f9a05321` plus this uncommitted docs edit. No build,
typecheck, test, install, browser, server, process, push or subagent command was run. Concurrent
uncommitted worker files under `products/spectra/web` were left untouched and are not counted as
evidence. This review changes the verification plan only: no test source was deleted, no assertion
was weakened, and all pages/shared migration and implementation gaps remain required.

## What changed

- The single reusable gate is the tracked `V-*` list in migration plan section 7.1.
- Duplicate verification checkboxes in sections 4.4, 4.5, 5, 6 and 8 were converted to consolidated
  text/references; none was marked complete.
- The old section 7.1 list was replaced by 10 tracked `V-*` checkboxes; no old open checkbox was
  ticked.
- Source proof from `26b138c9a`/`4f9a05321` (shared `Disclosure`/`DescriptionList`, 27 disclosure
  callsites and `MetaGrid`/`dl.meta-grid`, source-only evidence
  [`spectra-disclosure-description-list-evidence.md`](./spectra-disclosure-description-list-evidence.md))
  is reflected as source status only. Shared tests and runtime checks remain unrun; `V-SHARED` is
  required because `packages/ui` changed.
- Historical evidence and `NOT RUN`/failure rows remain unchanged in the evidence documents.

## Tracked gate and evidence reuse

| ID | Single evidence requirement | Reuse rule |
| --- | --- | --- |
| `V-SHARED` | `pnpm --filter @kasitek-labs/ui build` + `test`; required for `26b138c9a` Disclosure/DescriptionList shared changes | Reuse 102/102 historical evidence only if `packages/ui` is unchanged at final gate |
| `V-SPECTRA-BUILD` | `pnpm --filter @kasitek/spectra-web build` (includes UI build, `tsc --noEmit`, Vite build) | Run once; do not also run `typecheck` or separate `tsc --noEmit`; Docker/frozen path check only if related files changed |
| `V-SPECTRA-UNIT` | `pnpm --filter @kasitek/spectra-web test` (9 files; 40 plan tests / 41 static declarations) | Run existing behavior/security tests once; do not add implementation-mirroring unit tests |
| `V-BOUNDARY` | `pnpm verify:boundaries` | Once in the same stable gate |
| `V-BROWSER` | Existing 10 specs / 17 tests: `test:browser` (9/16) then `test:browser:ory` (1), one Chromium worker | Run once; includes blocking `typography.spec.ts`; rerun only failed/affected specs after fixes; committed selector/helper migration required |
| `V-APPEARANCE` | Settings Appearance functional check once (themes, accent, density, sizes, contrast, motion, persistence `kasitek-spectra-*`, corrupt/unavailable storage, reset, no flash, public isolation) | One representative check; no route x preference Cartesian matrix |
| `V-VISUAL-A11Y` | Representative 320/768/1440 unique layouts, 200% zoom, theme/contrast/motion, nested overlays/focus/scroll lock/busy close, Disclosure/DescriptionList keyboard/layout | Unique layouts/overlay stacks only; fixed `accessibility.spec` assertions run once in `V-BROWSER` |
| `V-PREVIEW` | One `vite preview` stack probing representative deep links/SPA fallback/assets/fonts/console errors | One stack; no duplicate per-route runs |
| `V-STATIC` | Forbidden-pattern/legacy/CSS/color/static checks, `git diff --check`, intended-files check | Source-only check; no browser rerun |
| `V-RECORD` | Section 9 evidence ledger entry with Node/systemd/MemAvailable/timestamps/SHA/commands/artifacts | One final record; root `test:release` only if manifests/versioning changed |

## Removed or downgraded checks and rationale

- **Per-file and per-phase full-suite reruns removed.** Source batches are committed; `V-SPECTRA-*`
  and `V-BROWSER` run once after source/test changes are stable, with only failed/affected tests
  rerun after fixes. Phase owner lines no longer instruct separate accessibility/typography/unit
  runs per batch.
- **Duplicate `typecheck`/`tsc --noEmit`/build runs removed.** Spectra `build` already runs shared UI
  build, `tsc --noEmit` and Vite build; one build invocation replaces the repeated checks.
- **Unavailable historical baseline screenshot recreation removed.** Pre-migration captures were not
  produced; `spectra-baseline-evidence.md` preserves `NOT RUN` and reference-only dist provenance.
  Use approved shared Spectra identity plus targeted `V-VISUAL-A11Y` evidence instead of recreating
  history.
- **Exhaustive route x theme/viewport Cartesian sweep removed.** `V-VISUAL-A11Y` covers
  representative unique layouts/overlay stacks and 200% zoom across required theme/contrast/motion
  states. Existing `accessibility.spec.ts` fixed assertions still run once in `V-BROWSER`; no
  behavior is dropped, only repeated combinations.
- **Rollback rehearsal removed as a gate.** The change is UI-only with no API/schema/data migration;
  section 7.3 documents safe revert/redeploy instructions (newest-first revert or recorded
  known-good SHA/artifact; restore lockfile/alpha if adopted). Record the pre-rollout SHA/artifact;
  historical `not run` evidence stays. No temporary-worktree rehearsal is required.
- **No redundant unit tests mirroring implementation.** Existing Spectra behavior/security tests
  remain in `V-SPECTRA-UNIT`; shared UI tests run in `V-SHARED` only when shared code changed.
  Static assertions that merely restate markup are not added to the plan.
- **Duplicate browser/acceptance/final checkboxes consolidated.** All 10 specs/17 tests and every
  acceptance behavior remain listed as consolidated references to `V-*`; completion gate references
  the same IDs rather than counting identical work again. No new permission flow or owner-approval
  blocker was added.

## Preserved coverage

All original functional scope remains: login/session/logout/Ory expiry/revocation, permissions and
viewer read-only behavior, managed/direct capability and navigation differences, forms/async
pending/idempotency, nested overlay focus/scroll lock/busy close, public approved cream/Geist Evals
typography, Settings Appearance persistence/fallback/reset/no-flash/public isolation, all 43 path
routes + 2 shell layouts + 31 TSX files, embedded `IntegrationsPanel`/`PlanBuilder`,
`DirectBaselinesPage` disposition, legacy CSS/token/icon cleanup and static scans, and release/evidence
records. `Disclosure`/`DescriptionList` source migration is recorded as source-only pending
`V-SHARED`/`V-BROWSER`/`V-VISUAL-A11Y`; stale `.meta-grid` test selectors remain a test-migration
gap. Uncommitted working-tree test/source edits are not evidence until committed and verified.

## Integration note

The focused gate replaces repeated full-suite runs while integration checks are in progress. Do not
rerun per-file/per-phase/full suites; commit selector/helper/source changes, run `V-*` once after
stable, and rerun only failed/affected tests after fixes.
