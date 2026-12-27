# Spectra design-system migration checklist status

Source/docs reconciliation of [`spectra-design-system-migration.md`](./spectra-design-system-migration.md)
and [`spectra-verification-rationale.md`](./spectra-verification-rationale.md) on 2026-12-27, based
on verified source HEAD `07412885c` (includes `7fd5d23ed`; the docs-only evidence commit follows)
plus this docs-only reconciliation edit. No build, typecheck, test, install, server, browser,
process, push or source change was made by this docs edit. Affected verification for the
icon/brand commits passed at verified source `07412885c` (shared UI build + 106/106 tests,
Spectra production build including `tsc --noEmit`, focused built-app smoke + blocking typography
1/1 each, static scans and boundaries); unchanged domain suites (`V-SPECTRA-UNIT` 42/42, full
10-spec/17-test browser suite, 8/8 design-proof) remain historical evidence for `9b23187eb` and
were not rerun.

## Checkbox totals

- Before verification-plan consolidation: 145 checked / 122 open (267 checkboxes).
- After verification-plan consolidation: 145 checked / 34 open (179 checkboxes).
- After final runtime gate and documentation evidence updates (2026-12-27): **175 checked / 4 open
  (179 checkboxes)**. The four remaining boxes were the retained Icon alias/Brand lockup
  dispositions pending owner sign-off: no long-lived legacy branches, local Icon/Brand removal,
  console SpectraMark/Brand restriction, and P7 local Icon/Brand deletion; all tracked `V-*` gates
  were checked with evidence in `spectra-runtime-verification.md`.
- After the icon compatibility and brand lockup resolution (`7fd5d23ed`) and affected
  verification fix (`07412885c`, 2026-12-27): **179 checked / 0 open (179 checkboxes)**. The four
  boxes are ticked because the local `Icon` alias map and local `SpectraMark`/`Brand` wrappers are
  removed and shared `@kasitek-labs/ui` owns exact supplemental icon glyphs plus generic
  `BrandMark`/`BrandLockup` adapters. Affected verification passed at verified source
  `07412885c`: `V-SHARED` build + 106/106 tests, `V-SPECTRA-BUILD` (including `tsc --noEmit`),
  focused built-app smoke + blocking typography 1/1 each, `V-STATIC`/`V-BOUNDARY`; unchanged
  domain suites remain historical `9b23187eb` evidence and were not rerun.
- Net change from consolidation: 88 fewer open checkboxes. 98 old open checkboxes were converted to
  consolidated text/references or replaced, and 10 new tracked `V-*` checkboxes were added in
  section 7.1. No historical evidence, failure or functional scope was removed.

## Categories

| Category | Checked | Open | Meaning |
| --- | ---: | ---: | --- |
| Guardrails (§0) | 8 | 0 | Runtime/process guardrails verified by final gate; no-long-lived legacy branches resolved in source and affected-verified at `07412885c`. |
| Baseline and prerequisites (§1) | 27 | 0 | P1/P2 plumbing, provider, accent contrast, scoped CSS, adapter inventory, workflow/release source decisions and invariants evidenced; local Icon/Brand removal resolved and affected-verified at `07412885c`. |
| Architecture and overlay rules (§2.1, §3.4) | 4 | 0 | Single-provider, scoped public surface and layered stylesheet verified; console uses shared `BrandMark`/`BrandLockup`/`Icon` adapters with decorative `aria-hidden` and accessible button names (affected-verified at `07412885c`). |
| Inventories (§4.1–§4.5) | 101 | 0 | 45 route entries + 3 embedded/special cases, 31 TSX files and CSS/TS/config source inventory ticked; `styles.css` deleted in `93adb0c45`; final runtime gate verified. |
| Phase batches (§5) | 29 | 0 | P0–P7 source/cleanup/docs batches evidenced and runtime-verified; P7 local `Icon`/`SpectraMark`/`Brand` deletion resolved and affected-verified at `07412885c`. |
| Workflow acceptance (§6) | 0 | 0 | All 30 acceptance requirements remain as consolidated references to tracked `V-*` IDs (no duplicate checkboxes). |
| Bounded verification (§7.1) | 10 | 0 | Focused tracked gate `V-SHARED`, `V-SPECTRA-BUILD`, `V-SPECTRA-UNIT`, `V-BOUNDARY`, `V-BROWSER`, `V-APPEARANCE`, `V-VISUAL-A11Y`, `V-PREVIEW`, `V-STATIC`, `V-RECORD`. |
| Completion gate (§8) | 0 | 0 | Eight completion criteria remain as consolidated references to source boxes and `V-*` IDs (no duplicate checkboxes). |

Total: 179 checked / 0 open (179 checkboxes).

## Source proof update: icon compatibility and brand lockup

Commit `7fd5d23ed` removes local `products/spectra/web/src/components/Icon.tsx` and local
`SpectraMark`/`Brand` wrappers from `components/ui.tsx`. `@kasitek-labs/ui/icons` now provides
exact Lucide glyphs from the existing `react-icons/lu` dependency for the 24 canonical names
missing from `@kasitek/design/icons` (no semantic approximations and no `FileText` fallback), and
`@kasitek-labs/ui/brand` provides generic `BrandMark`/`BrandLockup` adapters over canonical
`ProductMark`/`productBrands`. Spectra `App.tsx`, `Overview.tsx` and `Servers.tsx` import the
shared adapters directly while preserving `.icon`, `.spectra-mark`, `.brand`, `.brand-name` and
`.brand-by` hooks and decorative `aria-hidden`. Shared UI tests and README source were updated.
Evidence: [`spectra-design-exceptions.md`](./spectra-design-exceptions.md) §3 and
[`spectra-shared-ui-evidence.md`](./spectra-shared-ui-evidence.md). Affected verification passed
at verified source `07412885c` (fix commit adding the shared icon narrowing guard and correcting
the lockup class plus icon size/aria test assertions): `V-SHARED` build + 106/106 tests,
`V-SPECTRA-BUILD` (including `tsc --noEmit`), focused built-app smoke 1/1 for shared icon
sizing/orientation, exact supplemental glyph, brand lockups/accessible names and no
console/error/overflow, existing blocking `typography.spec.ts` 1/1, `V-STATIC`/`V-BOUNDARY`
(3,132 files); logs `/tmp/opencode/affected-*.log` and
[`spectra-runtime-verification.md`](./spectra-runtime-verification.md). Unchanged
`V-SPECTRA-UNIT` 42/42, full 10-spec/17-test browser suite and 8/8 design-proof remain historical
`9b23187eb` evidence and were not rerun.

## Source proof update: Disclosure/DescriptionList

Commits `26b138c9a` and `4f9a05321` add shared `Disclosure`/`DescriptionList` adapters and migrate
all 27 `<details>` callsites plus `MetaGrid`/`dl.meta-grid` in Spectra source. Evidence:
[`spectra-disclosure-description-list-evidence.md`](./spectra-disclosure-description-list-evidence.md)
and updated [`spectra-design-exceptions.md`](./spectra-design-exceptions.md). This is source-only
evidence: shared UI build/typecheck/tests are unrun (now required in `V-SHARED` because `packages/ui`
changed), browser keyboard/layout and stale `.meta-grid` selector migration remain pending
(`V-BROWSER`/`V-VISUAL-A11Y`), and no runtime pass is claimed.

## Approved exceptions vs pending dispositions

The only approved exception counted here is the public landing/auth visual boundary (cream
`#f3f2c8`, Geist Evals typography, scoped `landing.css`/`spectra-auth.css`/`landing-fonts.css`)
under plan guardrails §0 and §2.2, recorded in `spectra-design-exceptions.md` §6.

The exceptions log updated by `4f9a05321` resolves the former 27 native `<details>` and `MetaGrid`
source gaps; those entries are retained for traceability, not as retained exceptions. Commit
`7fd5d23ed` likewise resolves the 24 icon aliases/fallback and local `Brand` lockup in source
(§3); those entries are also retained for traceability, not as retained exceptions. Remaining
entries (domain wrappers, metrics/loading/feedback decisions, unrouted `DirectBaselinesPage`,
boundary literals) carry pending integration-owner sign-off and browser checks; they are not
treated as approved exceptions. This plan consolidation adds no new permission flow or
owner-approval blocker.

## Remaining implementation and cleanup work

- Earlier source cleanup items (`styles.css`/`console-fonts.css`/`icons.ts` deletion in
  `93adb0c45`/`15279e850`, Disclosure/DescriptionList migration in `26b138c9a`/`4f9a05321`, and
  browser selector/helper migration in `a98f5d44e`/`9b23187eb`) are recorded in the migration plan
  and historical runtime gate; affected verification of `7fd5d23ed`/`07412885c` is recorded in
  `spectra-runtime-verification.md`.
- Spectra accent contrast and remaining legacy token literals (§1.5), primitive/pattern inventory
  and shared-adapter decisions beyond Disclosure/DescriptionList (§1.7), CI workflow decision and
  release-record decisions (§1.8). Local `Icon`/`Brand` removal and the exact icon
  compatibility/brand lockup adapters (§1.6, §3) are resolved and affected-verified at
  `07412885c`.
- P7 static forbidden-pattern/color scan, internal/package docs and design-system changelog,
  release record and evidence-ledger completion (§5 P7, §7.1, §7.4): historical final gate covered
  `9b23187eb`; affected scans for `7fd5d23ed`/`07412885c` passed and the remaining documented
  exceptions/owner-sign-off items are unchanged.

## Remaining verification, acceptance and release gates

- Focused tracked gate in §7.1 is the single evidence reference: affected checks for
  `7fd5d23ed`/`07412885c` passed at verified source `07412885c` — `V-SHARED` build + 106/106 tests,
  `V-SPECTRA-BUILD`, `V-BOUNDARY` (3,132 files), focused built-app `V-BROWSER`/`V-VISUAL-A11Y`/
  `V-PREVIEW` smoke 1/1 plus blocking typography 1/1, `V-STATIC`, and this `V-RECORD` update.
  Unchanged domain checks (`V-SPECTRA-UNIT` 42/42, full 10-spec/17-test browser suite including
  Ory, 8/8 design-proof) remain historical `9b23187eb` evidence and were not rerun; remaining
  documented exceptions/pending owner sign-off are listed in `spectra-design-exceptions.md`.
- Removed as unnecessary or duplicated: per-file/per-phase full-suite reruns, duplicate
  typecheck/`tsc`/build runs, unavailable historical baseline screenshot recreation, exhaustive
  route x preference Cartesian sweep, rollback rehearsal (safe revert instructions in §7.3 and
  pre-rollout SHA/artifact record provide proportionate confidence), and redundant
  implementation-mirroring unit tests.
- Historical committed P1/P2 evidence (`102/102` shared UI tests; CSS proof 7/7 and typography
  `run-20261227-111431.log`) and P3–P6 source/typecheck rows remain preserved; they predate
  P3–P6 runtime acceptance and `26b138c9a`, so they do not close post-migration gates.
- Integration worker note: do not rerun full suites per file/phase while checks are in progress;
  commit selector/helper/source changes, run `V-*` once after stable, and rerun only failed/affected
  tests after fixes.
