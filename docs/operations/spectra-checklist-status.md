# Spectra design-system migration checklist status

Source-only reconciliation of [`spectra-design-system-migration.md`](./spectra-design-system-migration.md)
at committed `HEAD` `42153df06` on 2026-12-27. No build, typecheck, test, install, server,
browser, process, push or source change was made. Only the checklist and this status note were
edited. Concurrent uncommitted work under `products/spectra/web` (including test/Settings edits)
was left untouched and is not counted as evidence.

## Checkbox totals

- Before reconciliation: 39 checked / 228 open (267 checkboxes).
- After reconciliation: 145 checked / 122 open (267 checkboxes).
- Net change: 107 source/inventory items ticked with commit/file proof; 1 previously checked
  compound P3 task returned to open because its verification clauses are unproven. Requirement
  wording was not changed.

## Categories

| Category | Checked | Open | Meaning |
| --- | ---: | ---: | --- |
| Guardrails (§0) | 0 | 8 | Preservation/process constraints; runtime and release guardrails remain open. |
| Baseline and prerequisites (§1) | 18 | 14 | P1/P2 plumbing and source providers are evidenced; remaining CSS, contrast, adapter, workflow, release and invariant work stays open. |
| Architecture and overlay rules (§2.1, §3.4) | 1 | 7 | Single-provider markup roles ticked as source; visual exactness and overlay behavior verification remain open. |
| Inventories (§4.1–§4.5) | 100 | 35 | 45 route entries + 3 embedded/special cases, 31 TSX files and 21 CSS/TS/config files ticked from committed source; 4 CSS/config gaps, 22 browser-spec/helper items and 9 unit-test items stay open as verification. |
| Phase batches (§5) | 26 | 13 | P0 registry recheck, P1/P2 and committed P3–P6 source batches are evidenced where source is sufficient; checks, cleanup, docs and release/rollback remain open. |
| Workflow acceptance (§6) | 0 | 30 | All route/workflow behavioral acceptance boxes remain open. |
| Bounded verification (§7.1) | 0 | 7 | Final sequential job, preview, sweep, static scan and rollback rehearsal remain open. |
| Completion gate (§8) | 0 | 8 | Aggregate completion gates remain open. |

Total: 145 checked / 122 open.

## Approved exceptions vs pending dispositions

The only approved exception counted here is the public landing/auth visual boundary (cream
`#f3f2c8`, Geist Evals typography, scoped `landing.css`/`spectra-auth.css`/`landing-fonts.css`)
under plan guardrails §0 and §2.2, recorded in `spectra-design-exceptions.md` §6.

The exceptions log also records retained source dispositions for the 27 native `<details>`, domain
wrappers and `MetaGrid`, icon aliases/local `Brand` lockup, metrics/loading/feedback decisions and
unrouted `DirectBaselinesPage`. Those entries carry pending integration-owner sign-off and browser
checks; they are not treated as approved exceptions, and affected completion gates remain open.

## Remaining implementation and cleanup work

- `styles.css` live domain-layout rules and color literals still need replacement/removal and final
  deletion with import removal; console font loading and landing/auth scoped isolation still need
  post-P3–P6 verification (console-fonts source deletion alone does not close that).
- Shared overlay contract/tests (§1.3), Spectra accent contrast and remaining legacy token
  literals (§1.5), shared MetaGrid/disclosure decisions or approved exceptions and a committed
  primitive/pattern inventory (§1.7), local `Icon`/`Brand` removal or approved mapping/lockup
  (§1.6), CI workflow decision and release-record decisions (§1.8).
- P7 static forbidden-pattern/color scan, internal/package docs and design-system changelog,
  release record, rollback rehearsal and evidence-ledger completion (§5 P7, §7.1, §7.4).
- Browser-spec/helper implementation: existing specs at HEAD still use pre-migration native
  select/dialog/palette selectors and the broken direct sign-in helper; no committed migration of
  those tests exists, so §4.4 and the browser phase checks remain open.

## Remaining verification, acceptance and release gates

- §1.9 security/behavior invariants and §0 guardrails require bounded runtime verification; source
  diffs leaving `src/lib`, `src/state`, auth/direct protocol untouched are static evidence only.
- Unit tests: 9 files present and unchanged (41 static `test(` declarations versus the plan's 40;
  `pairing-session.test.ts` has a loop/template case); no passing run recorded at HEAD.
- Browser suite: all 10 specs / 17 tests (including Ory separately), selector/helper migration,
  public isolation with `kasitek-spectra-*` keys, Settings Appearance persistence/reset/corrupt
  storage, and post-P3–P6 typography checks are unrun at HEAD.
- §6 workflow acceptance matrix (30 boxes), §7.1 bounded verification job (UI build/tests, Spectra
  typecheck/build/unit/boundary, all browser specs, production preview deep links, responsive/
  theme/high-contrast/reduced-motion/200%-zoom sweep, static/source verification, rollback
  rehearsal) and all §8 completion gates remain open.
- Existing committed P1/P2 evidence (`102/102` shared UI tests; CSS proof 7/7 and typography
  `run-20261227-111431.log`) predates P3–P6 and does not close post-migration acceptance.
