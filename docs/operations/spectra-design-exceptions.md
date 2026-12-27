# Spectra design-system exceptions log

Scope: source-only record for migration plan section 7.2 (native/domain exceptions). This
log lists each retained exception with file/line evidence, control, reason, keyboard and
accessibility coverage, and approval/verification status. It is not a blanket exemption:
every retained native disclosure is enumerated below, and items marked pending require
integration-owner sign-off and browser verification before the migration completion gate.

Last source audit: 2026-12-27, based on `HEAD` `345aaa164` plus the P7 source cleanup batch
(`styles.css`, `console.css`, `console-fonts.css` deletion, this log). No build, browser,
typecheck or test run was performed for this source-only batch.

## 1. Native `<details>` disclosures

Decision: retain the 27 native `<details>`/`<summary>` disclosures for this batch. The shared
package has `CodeBlock`/`JsonPreview` for code content but no shared disclosure/accordion
adapter; these sites use native disclosure semantics (Enter/Space toggles, summary exposes
expanded state, content remains in the DOM for tests and inspection). Each site is styled by
scoped legacy layout rules or shared `CodeBlock` content; none uses a copied control.

Evidence (`rg -n "<details" products/spectra/web/src --glob '*.tsx'`; 27 occurrences across
11 files):

| File | Count | Lines |
| --- | ---: | --- |
| `products/spectra/web/src/components/NewRunModal.tsx` | 1 | 616 |
| `products/spectra/web/src/components/run-inspection.tsx` | 4 | 297, 308, 324, 329 |
| `products/spectra/web/src/components/trial-trajectory.tsx` | 7 | 80, 85, 96, 155, 163, 177, 258 |
| `products/spectra/web/src/components/trial-verification.tsx` | 3 | 28, 74, 104 |
| `products/spectra/web/src/pages/Runs.tsx` | 1 | 1105 |
| `products/spectra/web/src/pages/Direct.tsx` | 3 | 561, 865, 1005 |
| `products/spectra/web/src/pages/workflows/Captures.tsx` | 2 | 67, 349 |
| `products/spectra/web/src/pages/workflows/Connections.tsx` | 2 | 893, 1187 |
| `products/spectra/web/src/pages/workflows/Environments.tsx` | 2 | 309, 607 |
| `products/spectra/web/src/pages/workflows/Integrations.tsx` | 1 | 205 |
| `products/spectra/web/src/pages/workflows/Plans.tsx` | 1 | 791 |

Keyboard/accessibility coverage: native `<summary>` is focusable and toggled with Enter/Space;
the disclosure state is exposed by the browser; summaries carry visible text (for example
`run-inspection.tsx:297-303`, `Environments.tsx:309-312`). Follow-up: add shared disclosure
adapter or upgrade individual sites if owner rejects native semantics; browser keyboard sweep
is still pending (migration plan §5/P7 verification).

Approval: plan §7.2 lists semantic `<details>` as an expected candidate subject to per-site
recording; integration-owner sign-off pending.

## 2. `MetaGrid` and domain layout wrappers

| Item | Evidence | Reason | Accessibility / follow-up | Approval |
| --- | --- | --- | --- | --- |
| `MetaGrid` (`dl/dt/dd` description list) | Defined at `products/spectra/web/src/components/workflow.tsx:197-208`; styled by `.meta-grid` at `products/spectra/web/src/styles.css:1695-1714`; consumed in Direct, Triage, Plans, Connections, Profiles, Captures and Environments workflow views | `@kasitek-labs/ui` exposes no `DescriptionList`/`MetaList` primitive; the wrapper is a semantic `<dl>` rather than copied controls | Native description-list semantics; labels/values remain text nodes. Add shared primitive or keep documented exception; browser layout check pending | Retained source disposition; integration-owner sign-off pending |
| `NewRunModal` domain wrapper | `products/spectra/web/src/components/NewRunModal.tsx`; shared `Modal`/fields/buttons plus `.modal-actions` layout hook used at lines 427 and 633 | Composes shared primitives for a product workflow form; retained structural class keeps action row layout | Uses shared `Modal` focus trap/Escape restore and shared form controls; browser modal check pending | Retained; owner sign-off pending |
| Run inspection / trajectory / verification wrappers | `products/spectra/web/src/components/run-inspection.tsx`, `trial-trajectory.tsx`, `trial-verification.tsx`; code/JSON rendered through shared `CodeBlock`/`JsonPreview` (audit confirms 0 raw `<pre>` at `345aaa164`) | Domain evidence layout with multiple nested disclosures and structured result rows; no shared equivalent for the full inspection composition | Native disclosure semantics listed in §1; shared code block accessibility; browser checks pending | Retained; owner sign-off pending |
| Legacy domain layout CSS | `products/spectra/web/src/styles.css` (`@layer legacy-console`, 2,571 lines after cleanup) retains live domain layouts (`.app-shell`, `.sidebar`, `.panel`, `.stat-grid`, `.meta-grid`, `.workflow-grid`, `.diff-*`, `.run-log`, etc.); proven-dead `.btn*`, `.modal-*` (except live `.modal-actions`), `.palette-*`, `.nav-open`/`.nav-scrim` rules removed | These classes still have TSX consumers; removing them would break live layouts. Layer order keeps shared components/utilities above them | No behavior additions; static dead-selector scan and `git diff --check` run; browser responsive/theme sweep pending | Retained; P7 full `styles.css` deletion remains open |

## 3. Upstream icon missing mappings and brand lockup

Evidence: `products/spectra/web/src/components/Icon.tsx:8-33` defines 24 alias entries for names
missing from `@kasitek/design/icons`, and `resolveIconName` falls back to `FileText` at line 41
when a name is absent from both the shared icon set and the alias table.

| Local name | Shared icon used | Note |
| --- | --- | --- |
| `Braces` | `CodeXml` | Missing canonical name |
| `ChevronUp` | `ChevronDown` | Direction reversal for collapsed/expanded indicator; verify orientation in browser |
| `CircleDashed` | `CircleDot` | Semantic approximation |
| `CircleX` | `CircleAlert` | Semantic approximation |
| `Clock` | `Clock3` | Canonical alias |
| `Cpu` | `Settings2` | Semantic approximation |
| `Crosshair` | `CircleDot` | Semantic approximation |
| `EllipsisVertical` | `Ellipsis` | Orientation approximation |
| `File` | `FileText` | Canonical alias |
| `Filter` | `SlidersHorizontal` | Semantic approximation |
| `GitCompare` | `ArrowUpDown` | Semantic approximation |
| `Headphones` | `MessageSquareText` | Semantic approximation |
| `History` | `Clock3` | Canonical alias |
| `Import` | `FileUp` | Semantic approximation |
| `Info` | `CircleHelp` | Semantic approximation |
| `Library` | `BookOpen` | Semantic approximation |
| `Link` | `Link2` | Canonical alias |
| `Play` | `Activity` | Semantic approximation |
| `Plug` | `Server` | Semantic approximation |
| `Target` | `CircleDot` | Semantic approximation |
| `TrendingUp` | `ChartNoAxesColumn` | Semantic approximation |
| `Upload` | `FileUp` | Canonical alias |
| `User` | `UserRound` | Canonical alias |
| `Wrench` | `Settings2` | Semantic approximation |

Accessibility: `Icon` renders an `aria-hidden="true"` span (`Icon.tsx:55-63`); accessible names
come from surrounding labels/buttons. Risk: the silent `FileText` fallback can mask a missing
mapping. Disposition: retained as an alias adapter pending owner approval; upstream additions
to `@kasitek/design/icons` (or explicit approved mapping table) are the follow-up. No local SVG
copy and no `dangerouslySetInnerHTML` icon map remain (`icons.ts` already deleted).

Brand lockup: `SpectraMark` uses shared `ProductMark` (`ui.tsx:21-27`); `Brand` at
`ui.tsx:29-37` keeps a local “Spectra / by KasiTek” text lockup around the shared mark. Reason:
shared package has no matching canonical lockup for this wordmark. Retained pending owner
approval/upstream lockup; browser visual check pending.

## 4. Metrics, loading and transient feedback decisions

| Decision | Evidence | Disposition / reason | Verification |
| --- | --- | --- | --- |
| Overview metrics remain local `.stat-card` markup | `products/spectra/web/src/pages/Overview.tsx:127-156`; shared `Card` is used in Direct (`Direct.tsx:63-80`) and `Skeleton` has 0 references in Spectra source | No shared `Metric`/chart wrapper is exported for these link-style usage counters; keep existing semantic headings/links until shared wrapper exists or owner approves migration | Source disposition recorded; browser metrics/layout check pending |
| Initial loading uses shared `Loading` spinner, not `Skeleton` | `products/spectra/web/src/components/ui.tsx:88-90` wraps shared `Loading`; shared implementation at `packages/ui/src/feedback.tsx:307-327` (`role="status"`, `aria-live="polite"`, spinner + label); 48 `<Loading>` callsites across 17 TSX files; `rg -n "Skeleton" products/spectra/web/src` returns 0 | Shared `Loading` is the approved existing primitive; migration to `Skeleton` for initial content is a separate design decision not made in this source batch. Inline loading labels preserve status semantics | Source count recorded; screen-reader/live-region and visual check pending |
| Transient feedback remains inline `Notice`/`ActionFeedback`/`CopyField`; no product `toast` callsites | `SpectraDesignFoundation.tsx:32-35` mounts shared `Toaster`; `rg` finds no product `toast` callsite; `CopyField` uses inline `Copied`/`Copy failed` labels (`packages/ui/src/copy-field.tsx:52-57`; wrapper `ui.tsx:108-111`) | Inline notices preserve context near forms and existing tests; shared toast is available for a future decision. No silent removal of feedback | Browser feedback/notice check pending |
| Empty-select sentinel strings remain (`__spectra_any__`, `__empty__`, `__active_baseline__`) | `Targets.tsx:19`, `Runs.tsx:45`, `Library.tsx:28`, `Plans.tsx:28`, `PlanBuilder.tsx:12`, `Integrations.tsx:16`, `Captures.tsx:25`, `Profiles.tsx:28`, `Connections.tsx:27`, `Triage.tsx:27` | Plain string sentinels could collide with entity IDs; hardening to non-string sentinel values is a follow-up, retained for this batch to avoid behavior change | Follow-up recorded; data/selection test pending |

## 5. `DirectBaselinesPage` unrouted export

Evidence: `DirectBaselinesPage` is exported from
`products/spectra/web/src/pages/Direct.tsx:1196-1200`; the `/direct/baselines` route in
`products/spectra/web/src/App.tsx:689` renders the shared `BaselinesPage` instead. The export is
not imported by `App.tsx` or any route. Disposition: retained (migrated in place to shared
primitives) pending integration-owner decision to remove it or wire a consumer; removal is not
performed in this source batch because it changes a public module export and needs owner review.
Verification: direct-mode browser route/export review pending; no runtime claim made.

## 6. Approved public boundary and color-literal classification

| Surface / file | Evidence | Disposition |
| --- | --- | --- |
| Public landing/auth visual boundary | `landing.css` (12 lines with color literals), `spectra-auth.css` (27 lines with color literals), `landing-fonts.css`; scoped `.evals-landing`/`.spectra-auth`; cream `#f3f2c8` and Geist Evals typography are the blocking contract in migration plan §1.4 | Approved exception retained unchanged; `console.css` keeps public isolation (`html[data-surface="public"]` cream/light and `.kt-design.spectra-public-surface` cream/ink/Geist Evals at lines 80-84). Do not tokenize these literals without public-surface review |
| Four console stylesheet literals | `products/spectra/web/src/console.css:31-34`: `--spectra-public-cream: #f3f2c8`, `--spectra-public-ink: #191b12`, `--spectra-console-dark: #141416`, `--spectra-console-light: #f4f5f6` | Classified boundary/canvas literals: public cream/ink are the approved boundary; console dark/light are the document canvas. Retained intentionally; all other console accent/status tokens now resolve shared `--kt-*` tokens with legacy fallbacks scoped to `.spectra-console-root:not(.spectra-public-surface)` |
| Console accent/status token alignment | `styles.css` token block: `--sp-accent: var(--kt-accent, #66deaf)`, `--sp-accent-strong: var(--kt-accent, #83eabe)`, `--sp-accent-ink: var(--kt-on-accent, #08140f)`, semantic tokens map to `--kt-red`/`--kt-warning`/`--kt-green`/`--kt-info` with legacy fallbacks; teal/status literals in live rules replaced with token/`color-mix()` values | Console uses shared Spectra accent (`#e9fa37` dark / `#5a6400` light) via provider; fallbacks keep standalone/unthemed rendering safe; public roots excluded from console token overrides. Contrast/browser proof pending |

## 7. Cleanup evidence and open verification

- Removed from `styles.css`: `.btn`, `.btn:hover`, `.btn:disabled`, `.btn .icon`,
  `.btn-primary`, `.btn-primary:hover`, `.btn-ghost`, `.btn-ghost:hover`, `.btn-danger`,
  `.btn-danger:hover`, `.btn-small`, `.btn-large`, `.btn-block`; `.modal-backdrop`, `.modal`,
  `.modal-wide`, `.modal-head`, `.modal-head h2`, `.modal-head .btn-ghost`,
  `.modal-head .btn-ghost:hover`, `.modal-body`; `.palette-modal`, `.palette-input`,
  `.palette-input:focus`, `.palette-results`, `.palette-item`, `.palette-item:hover/.active`;
  `.nav-scrim`, `.nav-open .sidebar`, `.nav-open .nav-scrim`; responsive `.btn`, `.modal`,
  `.console-topbar .btn-primary`, `.console-topbar .btn-primary .icon`, `.form-actions .btn`.
  Kept `.modal-actions` (live in `NewRunModal.tsx:427,633`, `Runs.tsx:1164,1194`,
  `Environments.tsx:263`) and `.nav-toggle` (live in `App.tsx:351,559`).
- Deleted `products/spectra/web/src/console-fonts.css`: `rg -n "console-fonts"
  products/spectra/web packages/ui --glob '!**/node_modules/**'` after deletion only reports the
  filename in `tests/browser/design-proof.vite.config.ts:28`’s legacy exclusion set (no import
  or stylesheet consumer). `main.tsx` imports only `console.css`; `console.css` imports
  `styles.css` only.
- Removed `@source "../tests/fixtures";` from `console.css` so production CSS does not scan the
  Docker-excluded `products/spectra/web/tests` path. Fixture-only Tailwind utilities
  (`max-w-5xl`, `md:grid-cols-2`) used by `tests/fixtures/css-proof.tsx` are not present in
  `src` or `packages/ui/src`; the fixture/proof owner should add fixture-local source scanning
  or fixture-only classes if the proof still requires them. This is a verification request, not
  a production dependency.
- Open verification (not claimed): typecheck/build, CSS proof, full browser suite (including
  stale `.palette-item.active` selector in `tests/browser/accessibility.spec.ts:125` which is
  test-owned and intentionally untouched), responsive/theme/contrast/accessibility sweep,
  direct-mode checks, Docker frozen build, rollback rehearsal, release record/evidence ledger.
