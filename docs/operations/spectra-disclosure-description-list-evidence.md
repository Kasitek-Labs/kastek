# Spectra Disclosure and DescriptionList migration evidence

Source-only evidence for commit `26b138c9a` on 2026-12-27. No install, build, typecheck,
test, browser, server, snapshot, push or subagent run was performed. This file is separate
from the main migration checklist/status so the doc owner can reconcile it without conflict.

## Upstream check

`/home/enoch/aworkspace/design/packages/design` exposes a data-driven button `Accordion`
(`layout.tsx`/`layout.css`) but no semantic `<details>/<summary>` Disclosure or
`DescriptionList` equivalent. No upstream source or published version changed. The new
root-UI adapters stay in `packages/ui`, avoid runtime `@kasitek/design` imports, and keep
native semantic markup rather than duplicating the upstream button accordion.

## Shared package additions

- `packages/ui/src/disclosure.tsx` — `Disclosure` / `DisclosureProps`; forwards native
  `<details>` props/ref (`open`, `data-testid`, `className`, `style`, `onToggle`, etc.),
  renders native `<summary>` with `summary`, `summaryClassName` and `summaryProps`, and keeps
  children direct under `<details>`. Preserves Enter/Space toggling, nested disclosures,
  open state and summary accessible names.
- `packages/ui/src/description-list.tsx` — `DescriptionList`, `DescriptionListItem`,
  `DescriptionTerm`, `DescriptionDetails`; semantic `<dl>/<dt>/<dd>` responsive grid cells
  accepting arbitrary compound React content without domain dependencies.
- `packages/ui/src/disclosure-adapters.css` — scoped `@layer components` token rules for
  `.kt-disclosure`, `.kt-description-list` and descendants using `--kt-*` variables. Imported
  by `packages/ui/src/design.css` (no `styles.css` or `console.css` edits).
- `packages/ui/package.json` — additive `./disclosure` and `./description-list` exports.
- `packages/ui/src/index.ts` — additive root re-exports.
- `packages/ui/test/disclosure.test.mjs` — added source tests for export map, SSR semantics,
  forwarded attributes, summary classes/props and compound grid content (not executed).

## Spectra callsite migration (27 disclosures + description lists)

All `<details>/<summary>` callsites use `@kasitek-labs/ui/disclosure`:
NewRunModal (1), run-inspection (4), trial-trajectory (7), trial-verification (3), Runs (1),
Direct (3), Captures (2), Connections (2), Environments (2), Integrations (1), Plans (1).
Existing classes, styles, `open`/`open={active}` state, `data-testid` values, summary text and
accessible names are preserved.

`MetaGrid` in `components/workflow.tsx` now renders shared `DescriptionList`/
`DescriptionListItem`; direct `dl.meta-grid` instances in `Settings.tsx` (2), `Runs.tsx` (1)
and `Suites.tsx` (2) use the same shared primitives. Content and label/value structure are
preserved. Concurrent dirty integration hunks in `NewRunModal.tsx` and `Settings.tsx` were not
staged or committed; the commit contains only the disclosure/dl import and wrapper hunks.

## Static checks and handoff notes

- `rg -n "<details|<summary|meta-grid" products/spectra/web/src --glob '*.tsx'` returned no
  matches after migration (the shared `Disclosure` implementation is in `packages/ui/src`).
- `git diff --cached --check` passed before commit `26b138c9a`; no generated `dist/` output
  was committed.
- Browser test selectors are integration-worker owned: working-tree `direct.spec.ts` and
  `upgrade.spec.ts` still use `.meta-grid`; update them to `.kt-description-list` (or the
  semantic role/text) when reconciling browser specs. `.meta-grid` remains only in
  `products/spectra/web/src/styles.css` awaiting CSS-worker cleanup.
- Shared UI build/typecheck/tests and Spectra browser keyboard/layout checks remain unrun and
  must be covered in the single heavy verification slot.
