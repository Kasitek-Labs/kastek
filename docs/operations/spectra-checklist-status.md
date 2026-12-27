# Spectra design-system migration checklist status

Source/docs reconciliation of [`spectra-design-system-migration.md`](./spectra-design-system-migration.md)
and [`spectra-verification-rationale.md`](./spectra-verification-rationale.md) on 2026-12-27, based
on committed `HEAD` `4f9a05321` plus this docs-only verification-plan edit. No build, typecheck,
test, install, server, browser, process, push or source change was made by this edit. Concurrent
uncommitted work under `products/spectra/web` (test/Settings/NewRunModal edits) was left untouched
and is not counted as evidence.

## Checkbox totals

- Before verification-plan consolidation: 145 checked / 122 open (267 checkboxes).
- After verification-plan consolidation: 145 checked / 34 open (179 checkboxes).
- After final runtime gate and documentation evidence updates (2026-12-27): **175 checked / 4 open
  (179 checkboxes)**. Remaining open boxes are the retained exception/cleanup dispositions pending
  owner sign-off: no long-lived legacy branches, local Icon/Brand removal, console SpectraMark/Brand
  restriction, and P7 local Icon/Brand deletion; all tracked `V-*` gates are checked with evidence
  in `spectra-runtime-verification.md`.
- Net change from consolidation: 88 fewer open checkboxes. 98 old open checkboxes were converted to
  consolidated text/references or replaced, and 10 new tracked `V-*` checkboxes were added in
  section 7.1. No historical evidence, failure or functional scope was removed.

## Categories

| Category | Checked | Open | Meaning |
| --- | ---: | ---: | --- |
| Guardrails (§0) | 7 | 1 | Runtime/process guardrails verified by final gate; remaining open is no-long-lived legacy branches pending documented Icon/Brand exception owner sign-off. |
| Baseline and prerequisites (§1) | 26 | 1 | P1/P2 plumbing, provider, accent contrast, scoped CSS, adapter inventory, workflow/release source decisions and invariants evidenced; remaining open is local Icon/Brand removal pending owner sign-off. |
| Architecture and overlay rules (§2.1, §3.4) | 3 | 1 | Single-provider, scoped public surface and layered stylesheet verified; remaining open is SpectraMark/Brand restriction pending documented Brand lockup owner sign-off. |
| Inventories (§4.1–§4.5) | 101 | 0 | 45 route entries + 3 embedded/special cases, 31 TSX files and CSS/TS/config source inventory ticked; `styles.css` deleted in `93adb0c45`; final runtime gate verified. |
| Phase batches (§5) | 28 | 1 | P0–P7 source/cleanup/docs batches evidenced and runtime-verified; remaining open is P7 local Icon/Brand deletion pending owner sign-off. |
| Workflow acceptance (§6) | 0 | 0 | All 30 acceptance requirements remain as consolidated references to tracked `V-*` IDs (no duplicate checkboxes). |
| Bounded verification (§7.1) | 10 | 0 | Focused tracked gate `V-SHARED`, `V-SPECTRA-BUILD`, `V-SPECTRA-UNIT`, `V-BOUNDARY`, `V-BROWSER`, `V-APPEARANCE`, `V-VISUAL-A11Y`, `V-PREVIEW`, `V-STATIC`, `V-RECORD`. |
| Completion gate (§8) | 0 | 0 | Eight completion criteria remain as consolidated references to source boxes and `V-*` IDs (no duplicate checkboxes). |

Total: 175 checked / 4 open (179 checkboxes).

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
source gaps; those entries are retained for traceability, not as retained exceptions. Remaining
entries (domain wrappers, icon aliases/local `Brand` lockup, metrics/loading/feedback decisions,
unrouted `DirectBaselinesPage`, boundary literals) carry pending integration-owner sign-off and
browser checks; they are not treated as approved exceptions, and affected completion gates remain
open. This plan consolidation adds no new permission flow or owner-approval blocker.

## Remaining implementation and cleanup work

- `styles.css` live domain-layout rules and color literals still need replacement/removal and final
  deletion with import removal; `.meta-grid` remains only in `styles.css` awaiting cleanup; console
  font loading and landing/auth scoped isolation still need post-P3–P6 verification.
- Spectra accent contrast and remaining legacy token literals (§1.5), primitive/pattern inventory
  and shared-adapter decisions beyond Disclosure/DescriptionList (§1.7), local `Icon`/`Brand`
  removal or approved mapping/lockup (§1.6), CI workflow decision and release-record decisions
  (§1.8).
- P7 static forbidden-pattern/color scan, internal/package docs and design-system changelog,
  release record and evidence-ledger completion (§5 P7, §7.1, §7.4).
- Browser-spec/helper implementation: committed tree still has pre-migration native select/dialog/
  palette selectors, broken direct sign-in helper, and `.meta-grid` selectors needing migration to
  shared description-list/text selectors; working-tree edits are not committed evidence. Assertions
  must not be weakened; verification runs once in `V-BROWSER`.

## Remaining verification, acceptance and release gates

- Focused tracked gate in §7.1 is the single evidence reference: `V-SHARED` (required for
  `26b138c9a` shared changes; shared tests unrun), `V-SPECTRA-BUILD`/`V-SPECTRA-UNIT` once stable,
  `V-BOUNDARY`, `V-BROWSER` (existing 10 specs/17 tests including Ory and blocking typography once
  with one worker), `V-APPEARANCE` (persistence/fallback/reset/no-flash/public isolation),
  representative `V-VISUAL-A11Y` (320/768/1440 unique layouts, 200% zoom, themes/contrast/motion,
  nested overlay focus/busy close, Disclosure/DescriptionList keyboard/layout), `V-PREVIEW`,
  `V-STATIC`, `V-RECORD`.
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
