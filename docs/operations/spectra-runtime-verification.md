# Spectra runtime verification evidence (final focused gate)

Date: 2026-12-27. Verified source HEAD: `9b23187eb7562b670de5ee32d03fb75e602fcf1b`
(`Migrate Spectra browser specs to shared controls`), which includes the final CSS
(`93adb0c45`, `15279e850`), Disclosure/DescriptionList (`26b138c9a`, `4f9a05321`), Settings
deep-link/NewRunModal fixes (`a98f5d44e`), and the selector/helper migration. No production
push, deploy, or shared-branch rewrite was performed.

Environment for every heavy command: Node `v24.22.3`; one sequential process tree inside
`systemd-run --user --scope -p MemoryMax=3G -p MemorySwapMax=0`; `MemAvailable` checked
>= 6 GiB before start; one Chromium worker; sequential stacks; reserved ports 3190/3191/4190
used to preserve the existing user-owned preview service on 3180.

> **Affected verification update (2026-12-27):** commits `7fd5d23ed`
> (`Share exact Spectra icons and brand lockup adapters`) and `07412885c`
> (`Fix shared icon adapter narrowing and test lockup markup`) are the verified source HEAD
> `07412885c0da627c502c2e4b03662ce1166d0024`. The fix commit adds the missing
> `SupplementalComponent` guard in `packages/ui/src/icons.tsx` (fixing TS2604/TS2786 during the
> shared UI build) and corrects/strengthens the shared adapter test for `BrandLockup` class
> composition plus labelled/decorative icon size and `aria-hidden` assertions. Affected checks
> passed for that SHA under Node `v24.22.3`, one sequential `systemd-run --user --scope -p
> MemoryMax=3G -p MemorySwapMax=0` process tree with `MemAvailable` 7.3–7.7 GiB and timeout
> bounds: `V-SHARED` build + 106/106 tests; `V-SPECTRA-BUILD` (shared UI build + `tsc --noEmit` +
> Vite production build); focused built-app Chromium smoke 1/1 against the production dist
> preview (sidebar/topbar/Overview/Servers shared icon sizing/orientation, exact supplemental
> `Play` glyph, brand lockups and accessible names, no console/page errors or horizontal
> overflow at 1360 and 390) plus existing blocking `typography.spec.ts` 1/1; and `V-STATIC`
> scans + `V-BOUNDARY` (3,132 files). Unchanged domain suites were not rerun after `7fd5d23ed`:
> `V-SPECTRA-UNIT` (historical 42/42), the full 10-spec/17-test browser suite, and the 8/8
> design-proof suite remain historical evidence for verified source `9b23187eb`. Logs:
> `/tmp/opencode/affected-ui-gate.log`, `/tmp/opencode/affected-spectra-build.log`,
> `/tmp/opencode/affected-browser-smoke.log`, `/tmp/opencode/affected-static-boundary.log`.
> The table below remains the historical full focused gate for `9b23187eb`.

## Affected verification for icon/brand commits (2026-12-27)

Verified source HEAD: `07412885c0da627c502c2e4b03662ce1166d0024` (includes `7fd5d23ed`).

| Check | Command | Result | Log / artifact |
| --- | --- | --- | --- |
| `V-SHARED` | `pnpm --filter @kasitek-labs/ui build`; `pnpm --filter @kasitek-labs/ui test` | PASSED after fix: build clean; 106/106 tests pass including supplemental exports, SSR size/type/aria, `BrandMark`/`BrandLockup` markup | `/tmp/opencode/affected-ui-gate.log` |
| `V-SPECTRA-BUILD` | `pnpm --filter @kasitek/spectra-web build` (shared UI build + `tsc --noEmit` + Vite production build) | PASSED: `dist/index.html`, `assets/index-BwKv0SBT.css`, `assets/index-DDMAy6kT.js`, KTGeist/KTMono fonts | `/tmp/opencode/affected-spectra-build.log` |
| `V-BROWSER` / `V-VISUAL-A11Y` / `V-PREVIEW` affected subset | Temporary focused Playwright config against `vite preview` of production `dist` on port 3190 with API 4190 (one Chromium worker); existing `tests/browser/typography.spec.ts` | PASSED: focused smoke 1/1 and typography 1/1; sidebar/topbar/Overview/Servers icons are square 13.5–17px SVGs (14px stat icons) with `transform: none`, `viewBox="0 0 24 24"` and decorative `aria-hidden="true"`; exact supplemental `Play` polygon renders; sidebar brand link accessible name `Spectra` and Servers lockup `Spectra by KasiTek` with 24px decorative mark; `Refresh workspace`/`Open navigation`/`New run` named; zero page/console errors; zero horizontal overflow/offenders at 1360x900 and 390x844; approved Geist Evals landing/login typography passed | `/tmp/opencode/affected-browser-smoke.log`; temp config/spec removed before commit |
| `V-STATIC` / `V-BOUNDARY` | Source scans + `node --check` + `git diff --check`; `pnpm verify:boundaries` | PASSED: local `Icon.tsx` absent, no local `SpectraMark`/`Brand`/`components/Icon` refs, no direct `@kasitek/design` imports in Spectra, no unsafe HTML/native dialogs (only string literal `prompt(s)` in `Suites.tsx`), no legacy `styles.css`/`console-fonts.css`/`icons.ts`, no legacy built-CSS remnants; boundaries passed for 3,132 files | terminal scan; `/tmp/opencode/affected-static-boundary.log` |
| `V-RECORD` | This document + checklist/evidence/status updates | PASSED for affected scope; docs-only commit follows verified source SHA | this file |

Not rerun because domain/source was unchanged by `7fd5d23ed`: `V-SPECTRA-UNIT` 42/42, full
`V-BROWSER` 10 specs/17 tests, `V-APPEARANCE` design-proof 8/8. Those remain historical evidence
for `9b23187eb`; the focused affected checks above do not claim a new full-suite pass.

## Final stable-source gate results

| Gate | Command | Result | Log / artifact |
| --- | --- | --- | --- |
| `V-SHARED` | `pnpm --filter @kasitek-labs/ui build` then `pnpm --filter @kasitek-labs/ui test` | PASSED: build clean; 106/106 tests pass (includes Disclosure/DescriptionList adapter tests added in `26b138c9a`) | `/tmp/opencode/final-nonbrowser-gate.log` |
| `V-SPECTRA-BUILD` | `pnpm --filter @kasitek/spectra-web build` (shared UI build + `tsc --noEmit` + Vite production build) | PASSED: production dist built (`dist/index.html`, `assets/index-CtPgwW7S.css`, `assets/index-Dupcf47Y.js`, KTGeist/KTMono fonts) | `/tmp/opencode/final-nonbrowser-gate.log` |
| `V-SPECTRA-UNIT` | `pnpm --filter @kasitek/spectra-web test` | PASSED: 42/42 tests (9 files; plan's 40 count differs by static loop/template declarations) | `/tmp/opencode/final-nonbrowser-gate.log` |
| `V-BOUNDARY` | `pnpm verify:boundaries` | PASSED: 3,133 source and script files | `/tmp/opencode/final-nonbrowser-gate.log` |
| `V-BROWSER` | `pnpm --filter @kasitek/spectra-web test:browser` then `test:browser:ory` (`SPECTRA_TEST_WEB_PORT=3190 SPECTRA_TEST_API_PORT=4190`) | PASSED: 16/16 non-Ory tests across 9 specs + 1/1 Ory HTTPS test = 10 specs/17 tests; blocking `typography.spec.ts` passed; real Ory/API/worker/direct fixtures | `/tmp/opencode/final-browser-gate.log`; artifacts `/tmp/opencode/spectra-browser-artifacts/` |
| `V-APPEARANCE` | `bash products/spectra/web/tests/browser/design-proof-run.sh` with `SPECTRA_TEST_WEB_PORT=3190 SPECTRA_DESIGN_PROOF_PORT=3191 SPECTRA_TEST_API_PORT=4190` | PASSED: 8/8 (fixture dark/light/system, density/sizes/contrast/reduced motion, nested portals dark/light, public isolation/Geist Evals typography, Settings Appearance persistence/reset/corrupt storage/portal/public isolation, real Ory managed+direct smoke, blocking typography) | `/tmp/opencode/spectra-design-proof/run-20261227-122302.log`; screenshots `/tmp/opencode/spectra-browser-artifacts/design-proof-*.png` |
| `V-VISUAL-A11Y` | Covered by `accessibility.spec.ts` in `V-BROWSER` + design-proof fixture/portals + preview probe | PASSED: 320/390/768/820/1024/1360/1440 widths and 680x450 200% zoom equivalent; mobile Sheet focus/inert/escape restoration; Radix control accessible names; system light/dark + reduced motion; nested Radix Dialog→Select→Dialog→AlertDialog, Sheet, menu, tooltip, toast, confirmation portal tokens; direct shared routes; public landing/login and NotFound/auth-card styled | logs above; screenshots in `/tmp/opencode/spectra-browser-artifacts/` |
| `V-PREVIEW` | One `vite preview` stack (`tests/browser/design-proof.preview.config.ts`, port 3192, API 4190) | PASSED: `/runs/abc`, `/suites/abc`, `/settings?tab=members`, `/direct/results`, `/login?returnTo=%2Fruns`, `/unknown-route` all 200 HTML SPA fallback; JS/CSS/woff2/favicon 200; login card cream/Geist Evals; NotFound dark auth-page/auth-card; zero browser console/page errors; built CSS has no `modal-backdrop`, `palette-*`, `--sp-accent`, `#66deaf`, `#83eabe`, or `console-fonts` remnants | `/tmp/opencode/final-preview-gate.log` |
| `V-STATIC` | Source scans + `git diff --check` | PASSED: no `@kasitek/design`/`@kasitek/product-lab` imports, no `dangerouslySetInnerHTML`, no native alert/confirm/prompt/`<dialog>`, no raw `<select>/<input>/<textarea>/<table>/<button>/<details>/<summary>/<pre>` in Spectra TSX, no legacy `styles.css`/`console-fonts.css`/`icons.ts`, no teal literals/`--sp-accent`, no unlayered console root controls, no TSX `meta-grid`; console CSS retains only the four classified boundary/canvas literals; `git diff --check` clean | terminal scan; files above |
| `V-RECORD` | This document + migration plan §9 ledger | PASSED: Node/systemd/MemAvailable/commit/commands/artifacts recorded; no manifests/versioning changes requiring root `test:release` | this file |

## Behavior fixes verified

- `a98f5d44e`: `NewRunModal` now invokes its `onClose` option callback synchronously before
  navigation so quick-run submission from `/runs?target=...` reaches `/runs/:id` instead of racing
  back to `/runs`; `Settings` now reads/writes `?tab=workspace|members|secrets|audit|account|appearance`
  (falling back for unavailable viewer tabs and honoring `?invite=`).
- `9b23187eb`: browser specs migrated to shared controls (`selectSharedOption`,
  `selectSharedMultiOption`, `readSharedOptions`, `alertdialog` confirmations, palette option
  selection, Ory `signInForDirect`, `.kt-description-list`, `.kt-codeblock`, direct fixture close
  cleanup); regular `playwright.config.ts` excludes the separate design-proof harness spec;
  design-proof fixture has a test-only Tailwind source wrapper (`tests/browser/design-proof.css`).
- `26b138c9a`/`4f9a05321`: Disclosure/DescriptionList shared adapters and all 27 disclosure/MetaGrid
  source migrations verified by `V-SHARED` 106/106 and `V-BROWSER`.
- `93adb0c45`/`15279e850`: scoped `console-domain.css` under shared `--kt-*` tokens, `styles.css`
  and `console-fonts.css` deleted, `console.css` fixture `@source` removed; proof fixture scanning
  moved to the test-only wrapper.

## Remaining documented gaps / pending owner decisions

These are recorded in `spectra-design-exceptions.md` and are not claimed as owner-approved:
Overview metrics local markup, Loading-spinner vs Skeleton, inline feedback vs toast,
empty-select sentinel collision hardening, unrouted `DirectBaselinesPage` export disposition,
and the four classified `console.css` boundary/canvas literals. The former 24 icon aliases/fallback
and local `Brand` lockup are resolved and affected-verified by `07412885c` (including
`7fd5d23ed`) through exact supplemental Lucide glyphs in `@kasitek-labs/ui/icons` and generic
`BrandMark`/`BrandLockup` in `@kasitek-labs/ui/brand`; they are no longer pending owner
decisions. CI workflow Ory decision and full Docker image build remain out of scope for this
focused gate (Dockerfile/frozen-lockfile source path was previously inspected and frozen install
passed; no manifests/versioning changed).
