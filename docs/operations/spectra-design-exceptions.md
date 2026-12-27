# Spectra design-system exceptions log

Scope: source-only record for migration plan section 7.2 (native/domain exceptions). This
log lists each retained exception with file/line evidence, control, reason, keyboard and
accessibility coverage, and approval/verification status. It is not a blanket exemption:
resolved source gaps are retained below for traceability and are not retained exceptions.
Items marked pending require integration-owner sign-off and browser verification before the
migration completion gate.

Last source audit: 2026-12-27. Initial retained-exception audit based on `HEAD` `345aaa164` plus
the P7 source cleanup batch; Disclosure/DescriptionList gap resolution based on `26b138c9a`;
icon compatibility and brand lockup resolution based on `7fd5d23ed` with affected verification
at `07412885c`; documentation updates.

## 1. Native `<details>` disclosures — resolved in source

Status: resolved by shared `Disclosure` (`packages/ui/src/disclosure.tsx`, public subpath
`@kasitek-labs/ui/disclosure`; scoped styles in `packages/ui/src/disclosure-adapters.css`
imported by `design.css`). No raw `<details>` or `<summary>` callsites remain under
`products/spectra/web/src/**/*.tsx` (`rg -n "<details|<summary" ...` returns 0 matches).
The shared component wraps semantic native `<details>/<summary>`, forwards root attributes
(`open`, `data-testid`, `className`, `style`, etc.) and summary classes/attributes, and keeps
arbitrary children as direct disclosure content. Browser-managed Enter/Space toggling, open
state, nested disclosures and summary accessible names are preserved; no native callsite
exception remains.

Migrated 27 callsites (commit `26b138c9a`; previous audit line numbers are superseded):

| File | Count |
| --- | ---: |
| `products/spectra/web/src/components/NewRunModal.tsx` | 1 |
| `products/spectra/web/src/components/run-inspection.tsx` | 4 |
| `products/spectra/web/src/components/trial-trajectory.tsx` | 7 |
| `products/spectra/web/src/components/trial-verification.tsx` | 3 |
| `products/spectra/web/src/pages/Runs.tsx` | 1 |
| `products/spectra/web/src/pages/Direct.tsx` | 3 |
| `products/spectra/web/src/pages/workflows/Captures.tsx` | 2 |
| `products/spectra/web/src/pages/workflows/Connections.tsx` | 2 |
| `products/spectra/web/src/pages/workflows/Environments.tsx` | 2 |
| `products/spectra/web/src/pages/workflows/Integrations.tsx` | 1 |
| `products/spectra/web/src/pages/workflows/Plans.tsx` | 1 |

Keyboard/accessibility coverage: the shared wrapper retains native `<summary>` focusability,
Enter/Space toggling, expanded-state exposure and visible accessible names (including test IDs
`trial-trajectory-details`, `trial-verification-details` and `run-stream-status`). Shared UI
test source `packages/ui/test/disclosure.test.mjs` asserts SSR semantics and attributes but is
not executed in this source-only batch. Browser keyboard/evidence sweep remains pending
(migration plan §5/P7 verification).

Approval: no exception is requested; source disposition is resolved.

## 2. `MetaGrid` and domain layout wrappers

| Item | Evidence | Reason | Accessibility / follow-up | Approval |
| --- | --- | --- | --- | --- |
| `MetaGrid` and local `dl.meta-grid` — resolved in source | `MetaGrid` at `products/spectra/web/src/components/workflow.tsx:198-207` now delegates to shared `DescriptionList`/`DescriptionListItem` (`packages/ui/src/description-list.tsx`); direct `dl.meta-grid` sites in `Settings.tsx`, `Runs.tsx` and `Suites.tsx` migrated; no `meta-grid` TSX consumers remain | Shared `DescriptionList` fills the missing primitive while preserving semantic `dl/dt/dd`, arbitrary compound label/value content and responsive token-grid layout | Shared CSS is scoped to `.kt-description-list*`; shared UI test source added; browser layout check pending | Resolved in source; not a retained exception |
| `NewRunModal` domain wrapper | `products/spectra/web/src/components/NewRunModal.tsx`; shared `Modal`/fields/buttons plus `.modal-actions` layout hook | Composes shared primitives for a product workflow form; retained structural class keeps action row layout | Uses shared `Modal` focus trap/Escape restore and shared form controls; browser modal check pending | Retained; owner sign-off pending |
| Run inspection / trajectory / verification wrappers | `products/spectra/web/src/components/run-inspection.tsx`, `trial-trajectory.tsx`, `trial-verification.tsx`; code/JSON rendered through shared `CodeBlock`/`JsonPreview`, disclosures through shared `Disclosure` | Domain evidence layout with nested shared disclosures and structured result rows; no shared equivalent for the full inspection composition | Shared disclosure/code block semantics in §1; browser checks pending | Retained; owner sign-off pending |
| Legacy domain layout CSS | `products/spectra/web/src/styles.css` was deleted in `93adb0c45`; surviving live domain layouts live in `products/spectra/web/src/console-domain.css` under scoped `:where(.spectra-console-root:not(.spectra-public-surface))` selectors in `@layer console-domain` using shared `--kt-*` tokens. `console.css` imports it below components/utilities and keeps only the four classified boundary/canvas literals. | Shared component layer remains above domain layout rules; no legacy `--sp-*`, teal, `!important`, or dead overlay/button/palette/nav selectors remain. | Final `V-STATIC` scan clean; `V-BROWSER`/`V-VISUAL-A11Y` representative layouts and public isolation passed (`spectra-runtime-verification.md`). | Source cleanup verified; only the documented pending owner-sign-off exceptions in this log remain |

## 3. Upstream icon missing mappings and brand lockup — resolved in source

Status: resolved in source by `7fd5d23ed`. The local `products/spectra/web/src/components/Icon.tsx`
alias table (24 entries) and its silent `FileText` fallback were removed, and local
`SpectraMark`/`Brand` wrappers were removed from `components/ui.tsx`. No local SVG map or
`dangerouslySetInnerHTML` remains (`icons.ts` was already deleted).

Icon evidence: `packages/ui/src/icons.tsx` exports exact Lucide glyphs from the existing
`react-icons` dependency (`react-icons/lu`) for the 24 canonical names missing from
`@kasitek/design/icons`: `Braces`, `ChevronUp`, `CircleDashed`, `CircleX`, `Clock`, `Cpu`,
`Crosshair`, `EllipsisVertical`, `File`, `Filter`, `GitCompare`, `Headphones`, `History`,
`Import`, `Info`, `Library`, `Link`, `Play`, `Plug`, `Target`, `TrendingUp`, `Upload`, `User`,
`Wrench`. Each name now maps to its own glyph (no semantic approximations, orientation reversals
or `FileText` fallback); `Icon` renders nothing for an unknown name. Spectra `App.tsx` and
`Overview.tsx` import shared `Icon` directly, pass `className="icon"`, `size={17}`,
`strokeWidth={1.7}` and `aria-hidden="true"` for decorative glyphs, and keep icon-only button
labels (`Open navigation`, `Refresh workspace`). Shared `Icon` also defaults decorative glyphs to
`aria-hidden="true"` unless `aria-label`/`aria-labelledby` is supplied.

Brand evidence: `packages/ui/src/brand.tsx` adds generic `BrandMark` and `BrandLockup` adapters
over canonical `ProductMark`/`productBrands`/`productMarkSvg` from `@kasitek/design/brand`.
`BrandLockup` composes the mark, product-name metadata and optional byline with class hooks;
Spectra `App.tsx`/`Servers.tsx` use it with `.brand`, `.spectra-mark`, `.brand-name` and
`.brand-by` hooks, and boot/NotFound use `BrandMark` with `decorative` + `.spectra-mark`.
Approved public landing/auth brand assets were not changed.

Shared UI source tests in `packages/ui/test/shared-design-adapters.test.mjs` assert supplemental
icon names, no fallback for unknown names, labelled vs decorative `aria-hidden`, icon size, and
`BrandMark`/`BrandLockup` SSR markup. Affected verification passed at verified source
`07412885c` (including `7fd5d23ed`): `V-SHARED` build + 106/106 tests, `V-SPECTRA-BUILD`
(including `tsc --noEmit`), focused built-app smoke 1/1 for icon sizing/orientation, exact
supplemental glyph, brand lockup/accessible names and no console/error/overflow, blocking
`typography.spec.ts` 1/1, and `V-STATIC`/`V-BOUNDARY` scans. Unchanged `V-SPECTRA-UNIT` 42/42,
full 10-spec/17-test browser suite and 8/8 design-proof remain historical `9b23187eb` evidence
and were not rerun; see [`spectra-runtime-verification.md`](./spectra-runtime-verification.md).
Disposition: resolved in source and affected-verified; not a retained exception.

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
- Shared Disclosure/DescriptionList source migration (`26b138c9a`) removes all raw
  `<details>`/`<summary>` and TSX `meta-grid` consumers; see
  [`spectra-disclosure-description-list-evidence.md`](./spectra-disclosure-description-list-evidence.md)
  for owned files, export surface and static checks. Browser specs that still target `.meta-grid`
  (for example `tests/browser/direct.spec.ts` and `upgrade.spec.ts` in the concurrent dirty
  test worktree) are integration-worker owned and need selector updates to `.kt-description-list`.
- Final verification (`docs/operations/spectra-runtime-verification.md`, verified source
  `9b23187eb`): shared UI build/tests 106/106, Spectra production build, unit 42/42, boundaries,
  full browser suite 16/16 non-Ory + 1/1 Ory, design-proof/Appearance 8/8, production preview
  deep-link/asset/console probe, and static scans all passed. The earlier `.palette-item.active`
  selector was migrated to shared option semantics and `.meta-grid` selectors migrated to
  `.kt-description-list`; fixture-only Tailwind scanning lives in `tests/browser/design-proof.css`.
  Docker full image build and CI Ory workflow decision were not run (source path/frozen install
  previously verified); remaining retained exceptions above await owner sign-off.
