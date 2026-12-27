# Spectra design-system migration baseline evidence (P0/P2 preparation)

Status: **prepared, not executed**. This record covers the source-only verification
baseline, registry/dependency recheck and the ready-to-run CSS proof harness for
[`spectra-design-system-migration.md`](./spectra-design-system-migration.md) P0/P2.
No build, typecheck, test, browser, server, install or snapshot tree was run while
preparing this batch. Every "observed" item below is a read-only source, filesystem
or registry fact; rows marked `NOT RUN` are not pass claims and must be filled in
only from the assigned bounded verification slot.

- Preparation date: 2026-12-27 (Africa/Johannesburg)
- Plan baseline commit: `5298d01e68680cc8178206667935b20cd430c35b` (2026-12-27 09:51:38 +0200)
- Observed main HEAD during source inventory: `b09497d0e86c4283aab38599d286766aa6c07f56`
  (2026-12-27 10:31:09 +0200; other workers were landing foundation/parent commits
  concurrently). Lockfile commit `c02ae55c2` (`Update lockfile for Spectra web workspace
  dependencies`) landed concurrently just before this batch commit. This batch commits only the
  new verification/harness files listed below.
- Migration execution direction (already recorded in the plan): dark console default
  retained, shared Spectra lime adopted, system/light optional, public landing/auth
  remains approved light cream + Geist Evals. Backend/Ory/direct protocol/crypto untouched.

## 1. P0 source and dependency inventory (read-only)

### 1.1 Routes, source and tests

| Area | Observed source state | Compared with plan section 4 |
| --- | --- | --- |
| `src/App.tsx` routes | 45 `<Route>` elements: 43 path routes (3 public paths, 20 managed, 19 direct, `*` wildcard) plus 2 pathless shell routes | Unchanged; `grep -c "<Route"` is 46 because it also matches `<Routes>` |
| TSX source files | 31 at plan baseline; 32 now after foundation added `src/design/SpectraDesignFoundation.tsx` (`src/design/appearance.ts` is TS) | No other source TSX added; foundation files are committed in `540a5f117`, `f3cff357e` |
| CSS source files | 6 now: plan's 5 plus foundation's new `src/console.css` (`styles.css` still present in `@layer legacy-console`) | `console.css` is the layered entry; `landing.css`, `spectra-auth.css`, `landing-fonts.css`, `console-fonts.css`, `styles.css` unchanged in inventory except foundation layer wrap of `styles.css` |
| Export / public entries | Plan's 31 TSX inventory and embed points (`IntegrationsPanel`, `PlanBuilder`, `DirectBaselinesPage` export still unrouted) unchanged | No dead code removed yet; foundation scaffolding is in `src/design/` |
| Unit tests | 9 files under `tests/*.test.ts`; static `test(` declarations = 41 (the plan lists 40; the difference is the `pairing-session.test.ts` loop/template declaration) | No test files changed or added by this batch |
| Browser specs | 10 existing spec files / 17 tests unchanged (`accessibility` 2, `direct` 1, `direct-switch` 2, `https` 3, `managed` 4, `ory` 1, `private-runner` 1, `rehearsal` 1, `typography` 1, `upgrade` 1); 6 existing helper files unchanged | This batch adds new `design-proof.spec.ts` + helper/harness files only; no existing spec edited |
| Existing fixture addition | Foundation added `tests/fixtures/css-proof.{html,tsx}` and `css-proof-entry.tsx` | Left untouched; new browser proof fixture lives under `tests/browser/design-proof*` and targets the same `src/console.css` entry |
| Static source state | Baseline `styles.css`/`console-fonts.css`/local `Icon`/`icons.ts` etc. remain in source except foundation's `console.css` layer wrap; `main.tsx` now imports `console.css`, `SpectraDesignFoundation`, `bootstrapSpectraAppearance` | P3+ migration not started; CSS proof gate must still run before bulk pages |

### 1.2 Registry and dependency integrity (rechecked read-only)

`npm view @kasitek/design dist-tags versions --json` on 2026-12-27 returned:

- `dist-tags.latest` = `0.1.0-alpha.0`
- `dist-tags.alpha` = `0.1.0-alpha.0`
- `versions` = `["0.0.0-stage", "0.1.0-alpha.0"]`
- `@kasitek/design@0.1.0-alpha.0` `dist.integrity` =
  `sha512-6KtUpEiJVwK21NlzZkjvBN4aKkJUwoLYwSiodiymMboNMhux8qjSQFT3PrCYXmiXB6NICQc8d/HbqHyolwUCAg==`
- `dist.shasum` = `d1ba0dacda4df2d3548244b48dea67336e26ec5a`
- `gitHead` = `ec0e6d765dfeb6265fc7eb75a9a263084f7eb256`

Canonical design repository `/home/enoch/aworkspace/design` observed:

- HEAD `7561a228ff28ebfef2b5e987f8e19676d0e4eafd` (`docs: record public npm alpha ...`),
  two docs/chore commits after the published `ec0e6d76` source commit; working tree clean;
  `packages/design/package.json` version `0.1.0-alpha.0`; diff from `ec0e6d7` to HEAD for
  `packages/design/src` and `packages/design/package.json` is empty.
- Installed workspace package `packages/ui/node_modules/@kasitek/design/package.json` reports
  `0.1.0-alpha.0`; installed `dist/styles.css` sha256
  `b32d67fc1c5395bb0e80b86395ec59f3b250be31d7ca10cb4b8984a80759e877`.

Shared UI and Spectra web observed at inventory time:

| Package | Observed state |
| --- | --- |
| `packages/ui/package.json` | Private `@kasitek-labs/ui` `0.1.0`; exact dependency `"@kasitek/design": "0.1.0-alpha.0"`; root barrel exports controls from `packages/ui/src/index.ts` |
| `pnpm-lock.yaml` resolution | `@kasitek/design@0.1.0-alpha.0` integrity matches the registry value above |
| `packages/ui/src/design-provider.tsx` | Still the pre-P1 API (`accent`, `theme: "light" \| "dark"`, `reduceMotion`); no system/density/sizes/contrast or provider-owned portal root yet |
| `packages/ui/src/sonner.tsx` | Still derives theme from `document.documentElement.dataset.theme`; provider/portal context integration pending |
| `products/spectra/web/package.json` | Foundation commit now adds `@kasitek-labs/ui: workspace:*`, `tailwindcss`, `@tailwindcss/vite`, `tw-animate-css`; `dev`/`build`/`typecheck` chain `@kasitek-labs/ui build` |
| `pnpm-lock.yaml` / installed modules | Lockfile updated in concurrent commit `c02ae55c2` for the foundation workspace dependencies (Tailwind 4.3.3, `@tailwindcss/vite` 4.3.3, `tw-animate-css` 1.4.0, `@kasitek-labs/ui` workspace links); installed `products/spectra/web/node_modules` still shows baseline links only (`react`, `react-dom`, `react-router-dom`, Playwright/Vite/TS) — install link step must run before the proof |
| `products/spectra/web/src/console.css` | Present from foundation commit `f3cff357e`: declares `@layer theme, base, legacy-console, components, utilities`, imports Tailwind theme/utilities, `tw-animate-css`, `@kasitek-labs/ui/theme.css`, `@kasitek-labs/ui/design.css`, legacy `styles.css`; `@source` includes Spectra `src`, `packages/ui/src`, `tests/fixtures`; no global Tailwind preflight import |
| `products/spectra/web/vite.config.ts` | Foundation adds `tailwindcss()` plugin; existing proxy/HTTPS behavior preserved |
| Dockerfile / Vercel | `Dockerfile` is `node:24-bookworm-slim` frozen-lockfile build; `vercel.json` untouched (already runs `build:shared`); no Vercel/hosting edits made |

### 1.3 Existing built dist provenance (baseline reference only)

`products/spectra/web/dist` is git-ignored and was **not built by this batch**:

| File | mtime (2026-12-26, +0200) | sha256 |
| --- | --- | --- |
| `dist/index.html` | 17:32:56 | `d6b253adc02f67b6a579129ac7ac53ae4243f9608e0cf7ac0f42b4784823eb97` |
| `dist/assets/index-BtEHAR99.css` | 17:32:56 | `f8b5d389b14d5e2248ab6e8a74b593f03a7798d1d065a5e05f88e3a8fb1be6b9` |
| `dist/assets/index-DGZtSzDl.js` | 17:32:56 | `a7cbdb7a9b4d2796e28152a7bb7fac9d6d92d4f6734ccd2a6a9172e0d96e5614` |

Provenance limits: bundle markers (`evals-landing`, `spectra-auth`, `#66deaf` teal accent,
Geist Evals embedded font) and source history (web source last changed 2026-12-22; build
mtime 2026-12-26) are consistent with the pre-migration baseline, but this artifact predates
baseline commit `5298d01e6` and has no build log/commit stamp. Treat it only as an optional
visual baseline reference if explicitly needed; do not use it as a pass/fail proof artifact.
No baseline screenshots were found under `/tmp/opencode` during preparation; fresh P0
baseline captures must be produced in the assigned verification slot and kept under
`/tmp/opencode/...` (never the repo).

### 1.4 Environment constraints observed

- Current shell Node: `v26.8.1` — outside the required `>=24 <25`; the script refuses to run
  until Node 24 is selected.
- `MemAvailable` observed ~7.2 GiB at preparation (`/proc/meminfo`), above the 6 GiB gate but
  must be rechecked in the execution slot.
- No other Playwright/full-stack process check is enforced by the script via port checks
  (3180/3181/4180/4443) and a process warning.

## 2. Prepared P2 CSS proof harness (new files)

All files below are new and owned by this verification/docs batch; no existing spec, source
or config was modified:

| File | Purpose |
| --- | --- |
| `products/spectra/web/tests/browser/design-proof.html` | Standalone fixture HTML entry |
| `products/spectra/web/tests/browser/design-proof-main.tsx` | React proof fixture: `SharedDesignProvider` + `ConfirmationProvider` + `Toaster` with URL-controlled mode/density/sizes/contrast/motion, all shared controls, nested Dialog/AlertDialog/Sheet/DropdownMenu/Tooltip/Tabs/Table/Empty/Card/Badge/Progress/Skeleton, Selects inside dialogs and confirmation/toast probes |
| `products/spectra/web/tests/browser/design-proof.vite.config.ts` | Fixture Vite build/preview config using the real Spectra layered console CSS entry (auto-discovered from `src/*.css` importing `tailwindcss` + `@kasitek-labs/ui/design.css`, or `SPECTRA_CONSOLE_CSS` override), `react()` and `tailwindcss()` plugins; builds to `/tmp/opencode/spectra-design-proof-fixture`; aliases `sonner` to the UI package's installed dependency without adding a Spectra dependency |
| `products/spectra/web/tests/browser/design-proof.preview.config.ts` | Preview-only config that serves fresh `dist/` with SPA fallback and `/api`/`/health`/pairing proxy to the local API; leaves product Vite/Vercel config untouched |
| `products/spectra/web/playwright.design-proof.config.ts` | One Chromium worker (`workers: 1`, `fullyParallel: false`, `projects: [{ name: "chromium" }]`), sequential webServers: Ory HTTPS stub + real managed API (`src/composition/server.ts`, memory store, embedded worker, Ory env) + built Spectra preview + built fixture preview; runs `design-proof.spec.ts` and existing `typography.spec.ts`; artifacts in `/tmp/opencode/spectra-browser-artifacts` |
| `products/spectra/web/tests/browser/design-proof-harness.ts` | Error tracking, provider/portal computed-style probes, portal token inheritance assertions (`.kt-design` host, mirrored mode/accent/density/contrast/motion datasets, size/font/focus vars, resolved ink/surface/bg colors, KTGeist font, no `body.kt-design` hack), viewport/overflow/dialog-fit assertions, fixture URL/screenshot helpers |
| `products/spectra/web/tests/browser/design-proof.spec.ts` | Proof tests: (1) all shared controls + Tailwind/design styles + KTGeist/KTMono + dark/light accents (`rgb(233,250,55)` / `rgb(90,100,0)`) + system matchMedia resolution; (2) comfortable/compact density, 14/15/13 defaults, 18/20/16 sizes, high contrast focus width 3px, reduce-motion via provider and media, portal inheritance in oversized high-contrast dialog; (3) per-theme nested Dialog -> dialog Select -> nested Dialog -> nested AlertDialog -> topmost Escape/focus restore, standalone AlertDialog, Sheet, DropdownMenu, Tooltip, Toast, ConfirmationProvider, all portal tokens; (4) public landing/login isolation with dark console prefs/media: exact Geist Evals typography contract (106.76px/52px, weight 515, cream/card colors), no console chrome, mobile overflow; (5) real Ory app login via `/login` -> `/overview`, managed provider tokens/default dark, shared Toaster mount, real direct fixture pairing via `/servers` -> `/direct` |
| `products/spectra/web/tests/browser/design-proof-run.sh` | Bounded serial script: refuses non-Node-24, checks MemAvailable >= 6 GiB, port collisions and other Playwright/Vite processes; runs inside `systemd-run --user --scope -p MemoryMax=3G -p MemorySwapMax=0 -- timeout 1800`; builds UI, Spectra dist, fixture dist, then runs the Playwright config once; logs to `/tmp/opencode/spectra-design-proof/run-*.log` |
| `docs/operations/spectra-baseline-evidence.md` | This evidence and command record |

Design choices for fixture integrity:

- The fixture does not seed auth or bypass the real login flow. The managed check uses the
  existing real-app `signIn` helper (`/login?returnTo=/overview` -> Ory HTTPS stub -> API
  callback -> session cookie), and the direct check uses the real `/servers` pairing form
  through `pairFixture` + `startDirectFixture`. The pre-existing `signInForDirect` dev-identity
  helper is deliberately not used (its email/name form fields are not present in the current
  Ory-only `Login.tsx`).
- The fixture asserts portal content is portaled outside the main provider tree into a
  provider-owned `.kt-design` portal root with mirrored data attributes and size/font tokens;
  it rejects `body.kt-design` compatibility hacks and unstyled/default-font portals.
- The fixture does not import `@kasitek/design` directly; it imports only public
  `@kasitek-labs/ui` entries and exercises the real `src/console.css` pipeline.

## 3. Ready-to-run commands (only in the assigned verification slot)

Prerequisites before running:

1. Parent/integration owner has landed the remaining P1 `@kasitek-labs/ui` provider/portal
   API and run the workspace install for the updated `pnpm-lock.yaml` (commit `c02ae55c2`) so
   `@kasitek-labs/ui`, `tailwindcss`, `@tailwindcss/vite` and `tw-animate-css` resolve from
   `products/spectra/web`.
2. Node 24 (`node -v` -> `v24.x`) is selected; no other full Playwright/API stack is running.
3. `SPECTRA_CONSOLE_CSS` is not required with the current `src/console.css` entry; set it only
   if the entry moves.

Run from `/home/enoch/aworkspace/kasitek-labs/kastek`:

```sh
bash products/spectra/web/tests/browser/design-proof-run.sh
```

Expected artifacts: screenshots `design-proof-fixture-{dark,light}.png`,
`design-proof-comfortable.png`, `design-proof-compact.png`,
`design-proof-high-contrast-oversized.png`, `design-proof-portals-{dark,light}.png`,
`design-proof-public-{landing,login}-{desktop,mobile}.png`,
`design-proof-real-{managed-overview,direct-workspace}.png` and Playwright test output under
`/tmp/opencode/spectra-browser-artifacts`; log in `/tmp/opencode/spectra-design-proof/`.

If only the fixture build needs to be re-run manually after the UI/Spectra builds:

```sh
pnpm --filter @kasitek/spectra-web exec vite build --config tests/browser/design-proof.vite.config.ts
pnpm --filter @kasitek/spectra-web exec playwright test --config playwright.design-proof.config.ts
```

Do not run the `playwright.design-proof.config.ts` suite directly before building `dist` and the
fixture; its config fails fast with a missing-build message.

## 4. Verification evidence ledger (execution results)

| Check | Command | Result | Commit | Evidence artifacts |
| --- | --- | --- | --- | --- |
| Registry/design source recheck at execution | `npm view @kasitek/design dist-tags versions --json` + `git -C /home/enoch/aworkspace/design status/HEAD` | PASSED (2026-12-27): latest/alpha `0.1.0-alpha.0`; versions `0.0.0-stage`, `0.1.0-alpha.0`; design repo HEAD `7561a22` clean; installed `@kasitek/design` `0.1.0-alpha.0` | `09ccff691` | terminal recheck during verification slot |
| P0 baseline screenshots (320/390/768/1024/1440, console dark + public landing/login light) | assigned bounded slot, baseline dist or baseline source before migration | NOT RUN — fresh pre-migration baseline captures were not produced; existing ignored `dist/` provenance in section 1.3 remains reference-only | pending | none |
| Frozen workspace install | `pnpm install --frozen-lockfile` inside systemd-run scope (Node `v24.22.3`, `MemoryMax=3G`) | PASSED: lockfile up to date; Spectra links `@kasitek-labs/ui`, `tailwindcss`, `@tailwindcss/vite`, `tw-animate-css` resolved | `09ccff691` + lockfile `c02ae55c2` | terminal log |
| Shared UI build/typecheck/tests | `pnpm --filter @kasitek-labs/ui build && typecheck && test` bounded | PASSED: build/typecheck clean; 102/102 tests pass after `09ccff691` fixes | `09ccff691` | `/tmp/opencode/ui-build-test.log`, `/tmp/opencode/ui-test-after-motion.log` |
| Fresh UI build + Spectra build + fixture build | `design-proof-run.sh` (runs `pnpm --filter @kasitek-labs/ui build`, `pnpm --filter @kasitek/spectra-web build`, fixture `vite build`) | PASSED on Node `v24.22.3` in `systemd-run --user --scope -p MemoryMax=3G -p MemorySwapMax=0` using alternate ports 3190/3191/4190 to preserve existing 3180 preview service | `09ccff691` + foundation batch | `/tmp/opencode/spectra-design-proof/run-20261227-111431.log` |
| CSS proof fixture (themes, sizes, density, contrast, motion, nested portals, typography) | `design-proof.spec.ts` via `design-proof-run.sh` | PASSED: 4/4 design-proof fixture tests, including dark/light/system, density, 14/15/13 and 18/20/16 sizes, high contrast 3px focus, provider/media reduced motion, nested Radix portals + tokens in dark/light, public isolation | `09ccff691` + foundation batch | screenshots `design-proof-*.png`, log `run-20261227-111431.log` |
| Existing blocking typography contract | `typography.spec.ts` via `design-proof-run.sh` | PASSED (1/1): Geist Evals/cream landing + sign-in metrics | `09ccff691` + foundation batch | log `run-20261227-111431.log` |
| Real managed API/Ory login + real direct pairing smoke | `design-proof.spec.ts` test 6 via `design-proof-run.sh` | PASSED: real Ory login reaches `/overview`, provider default dark/spectra tokens, Toaster region mounted, real `/servers` pairing reaches `/direct` | `09ccff691` + foundation batch | `design-proof-real-managed-overview.png`, `design-proof-real-direct-workspace.png`, log |
| Full existing browser suite (17 tests / 10 specs) + Ory HTTPS config | plan section 7.1 bounded job | NOT RUN — pending after P3–P6 migration batches | pending | later final verification |

### Execution harness adjustments

- `design-proof-run.sh` now preserves Node 24 through `systemd-run` (non-login inner shell) and
  checks/exports configurable `SPECTRA_TEST_WEB_PORT`, `SPECTRA_DESIGN_PROOF_PORT` and
  `SPECTRA_TEST_API_PORT` so an existing user-owned `vite preview` on 3180 can stay running.
- `design-proof-harness.ts` fixes portal selector serialization, scopes expected unauthenticated
  `/api/session` 401 console filtering to actual session 401 responses, and accepts blockified
  flex display on buttons inside flex containers.
- `ory-fixture.ts` accepts the configured test web origin in addition to the default 3180 origins.
- `design-proof.spec.ts` uses exact badge text and checks the Sonner mount region when idle.

## 5. Unresolved items / fixtures to watch at execution

1. **Shared provider/portal API (P1) was not yet present** in `packages/ui/src` when this batch
   was prepared. The fixture sends additive `SharedDesignProvider` props (`theme` including
   `system`, `density`, `uiSize`, `contentSize`, `codeSize`, `contrast`, `reduceMotion`) and
   asserts resolved `data-mode`, provider-owned portal root token mirroring, and provider-driven
   Sonner theme. These assertions are intentionally red until P1 lands/integrates; do not claim
   the CSS proof passed before then.
2. **Install is pending**: foundation updated `products/spectra/web/package.json` and
   `pnpm-lock.yaml` (commit `c02ae55c2`), but this preparation session did not run an install
   (and must not before the assigned slot); `products/spectra/web/node_modules` does not yet
   link `@kasitek-labs/ui`/Tailwind packages. Run the frozen install step in the execution slot
   before the bounded script.
3. **Node version**: current environment is Node `v26.8.1`, not the required Node 24. The
   script aborts early; use a Node 24 environment for the assigned slot.
4. **Fixture discovery assumption**: `design-proof.vite.config.ts` auto-detects the single
   non-legacy `src/*.css` file containing `tailwindcss` and `@kasitek-labs/ui/design.css`; the
   current foundation entry is `src/console.css`. If another console entry is added later,
   pass `SPECTRA_CONSOLE_CSS=src/<entry>.css` explicitly.
5. **Toast import alias**: the fixture imports `toast` from `sonner` through a harness Vite
   alias to `packages/ui/node_modules/sonner` because Spectra does not declare `sonner`
   directly. If that dependency layout changes or the UI package adds a public `toast`
   re-export, update the alias/public import; do not add a Spectra product dependency just for
   the fixture.
6. **Baseline visual references**: no existing baseline screenshots were present; the only
   built artifact is the ignored `dist/` with recorded hashes and inferred pre-migration
   provenance (not a verified build stamp). Produce fresh baseline captures only in the
   assigned slot if the owner needs comparison; otherwise compare against approved shared
   Spectra identity screenshots/decisions.
7. **Direct spec helper drift (read-only observation)**: existing `direct-pairing.ts
   signInForDirect` fills an email/display-name dev login form that is absent from the current
   Ory-only `Login.tsx`; this design proof uses real Ory `signIn` + `/servers` pairing instead.
   The existing direct specs should be audited in the verification slot before counting them as
   live proof; no existing spec was modified here.
8. **Port assumptions**: script/harness reserve 3180 (Spectra preview), 3181 (fixture preview),
   4180 (managed API), 4443 (Ory stub). Ensure no concurrent stack owns them.
