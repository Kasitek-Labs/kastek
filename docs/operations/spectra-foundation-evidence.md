# Spectra foundation evidence (P2 source batch)

Date: 2026-12-27
Scope: P2 foundation source only for `products/spectra/web` per
[`spectra-design-system-migration.md`](./spectra-design-system-migration.md). No builds,
typecheck, tests, browser/server runs, installs, or snapshots were run in this batch (RAM
constraint). No lockfile, shared UI package, page/component, Vercel/hosting, auth protocol, or
backend files were changed.

## Source changes

- `products/spectra/web/package.json`
  - Added `@kasitek-labs/ui: workspace:*` and `tw-animate-css: ^1.4.0`.
  - Added `tailwindcss: ^4` and `@tailwindcss/vite: ^4.0.0` matching existing workspace
    dependency specifiers.
  - Chained `pnpm --filter @kasitek-labs/ui build` into `dev`, `build`, and `typecheck` scripts.
- `products/spectra/web/vite.config.ts`
  - Registered `tailwindcss()` alongside the existing React plugin. Existing proxy, HTTPS,
    port, strictPort, alias, and preview behavior is unchanged.
- `products/spectra/web/src/console.css` (new console stylesheet entry)
  - Declares `@layer theme, base, legacy-console, components, utilities;` so the captured
    legacy layer cannot override shared components or Tailwind utilities.
  - Imports Tailwind theme/utilities layers (no Tailwind preflight), `tw-animate-css`,
    `@kasitek-labs/ui/theme.css`, `@kasitek-labs/ui/design.css`, and the captured legacy CSS.
  - Registers `@source` for Spectra `src`, `packages/ui/src` relative to the stylesheet, and the
    test-only proof fixture.
  - Adds `@custom-variant dark (&:is(.dark *));` and scoped base document resets.
  - Keeps public landing/auth surfaces on the approved cream `#f3f2c8` / ink `#191b12` /
    Geist Evals boundary, light regardless of console preference; console document canvas
    follows resolved dark/light theme.
- `products/spectra/web/src/design/appearance.ts` (new temporary foundation bridge)
  - Namespaced Spectra storage keys (`kasitek-spectra-theme`,
    `kasitek-spectra-pref-reduce-motion`); validates malformed values; tolerates unavailable
    storage.
  - Console default is `dark`; stored `light`/`system` resolve with a
    `matchMedia("(prefers-color-scheme: dark)")` listener. Exposes setters/reset and syncs
    `html[data-theme]`, `html[data-surface]`, `.dark`, and `color-scheme` synchronously before
    first paint via `bootstrapSpectraAppearance()`.
  - Temporary until the shared `SharedDesignProvider` additive API (system theme, density/sizes,
    contrast/motion, persistence/namespace, portal root) is integrated by the parent.
- `products/spectra/web/src/design/SpectraDesignFoundation.tsx` (new provider root)
  - Mounts exactly one `SharedDesignProvider` with current compatible props
    `accent="spectra"`, `theme` (`light` on public landing/auth; resolved console theme
    otherwise), and `reduceMotion`.
  - Mounts exactly one shared `ConfirmationProvider` around the app and one shared `Toaster`
    sibling, with no per-page/nested provider.
  - Applies route-based surface classes (`spectra-console-root`,
    `spectra-public-surface`/`spectra-console-surface`, `dark`).
- `products/spectra/web/src/main.tsx`
  - Bootstraps appearance before render, imports only the new `console.css` entry, and
    composes `BrowserRouter > SpectraProvider > WorkflowProvider >
    SpectraDesignFoundation > App`.
  - Removed direct `console-fonts.css`/`styles.css` imports.
- `products/spectra/web/src/styles.css`
  - Captured all legacy console rules inside `@layer legacy-console`.
  - Replaced unlayered `:root` tokens with `.spectra-console-root` scoped legacy tokens
    namespaced `--sp-*` (plus `--bg-elevated` alias for existing inline TSX styles) so legacy
    tokens cannot collide with shared `--kt-*` or `theme.css` tokens.
  - Removed global `*`, `html/body/#root`, `body`, `a`, form, heading, `p`, and code/pre
    resets from the global scope; surviving base rules are scoped to
    `.spectra-console-root:not(.spectra-public-surface)` with `:where()` low specificity.
  - Removed five `!important` legacy utility declarations (important declarations reverse layer
    order and would beat shared components).
  - Replaced undefined `var(--border, #2a2a2a)` with `--sp-border`; mapped legacy sans/mono
    tokens to shared `--kt-font-sans`/`--kt-mono` fallbacks.
  - Legacy dark values and teal legacy accent remain for unmigrated pages until page batches
    replace them; shared components use the authorized shared Spectra lime via the provider.
- `products/spectra/web/tests/fixtures/{css-proof.html,css-proof-entry.tsx,css-proof.tsx}` (new
  test-only fixture)
  - Development-only proof entry under `tests/fixtures` (not imported by `main.tsx` or built by
    Vite's default production `index.html` entry) rendering shared Button, Input, Select,
    Checkbox, Dialog, AlertDialog, Sheet, DropdownMenu, Tooltip, Tabs, Table, Empty,
    ConfirmationProvider, and Toaster in light/dark with optional open portals.
- `products/spectra/web/src/console-fonts.css`
  - Retained unchanged for now; no longer imported after console typography moved to shared
    `--kt-font-sans`/`--kt-mono` tokens. Delete in P7 after font verification.

## Known gaps / parent integration

Resolved by the parent integration batch (foundation + shared UI `09ccff691`):

- `SpectraDesignFoundation` now mounts one `SharedDesignProvider` with Spectra defaults
  (`theme: "dark"`, `accent: "spectra"`, shared density/size defaults), `persist` and
  `storageNamespace="spectra"`, reading persisted values synchronously before first paint.
  The local appearance state bridge is removed; `appearance.ts` now uses the shared
  `@kasitek-labs/ui/design-appearance` storage/validation helpers for synchronous pre-paint
  document attributes and public-surface light isolation.
- Provider-owned portal root and Sonner context integration are verified by the CSS proof
  (nested Radix portals inherit tokens in dark/light/high-contrast; toast portal tokens checked).
- CSS proof gate passed on the fresh production build: 7/7 Playwright tests (4 fixture tests,
  public isolation/typography, real Ory managed + direct flow, blocking typography spec) under
  Node `v24.22.3` in the bounded 3 GB scope; log
  `/tmp/opencode/spectra-design-proof/run-20261227-111431.log` and artifacts under
  `/tmp/opencode/spectra-browser-artifacts/`.

Still pending after this foundation batch:

- Unmigrated pages still use legacy `--sp-*` dark tokens and teal literals; light/system console
  preference and shared Spectra lime only apply to shared components until P3+ page migration.
- `console-fonts.css` remains on disk (unimported) until P7 deletion.
- Settings Appearance controls are wired in P4 using the shared provider context/adapters;
  browser persistence/reset checks run with that batch.
- `styles.css` legacy rules remain layered under `@layer legacy-console` until P7 removal.
- Release impact: visual-only foundation; no analytics, structured logging, backend/API, data
  migration, or version/release identity changes. Rollback is reverting this source batch and
  the shared UI fix; runtime behavior/auth/direct protocol unchanged.

## Lightweight checks performed

- Reviewed git status/diff to confirm only owned Spectra source/docs/fixture files changed and
  no lockfile, shared UI, page/component, Vercel/hosting, auth, or backend files were touched.
- Checked legacy CSS braces/layer wrapper and confirmed no remaining unlayered global
  `:root`/`body`/`html`/`*` controls or `!important` declarations in `styles.css`.
- Checked `console.css` relative `@source` paths and imports against existing workspace
  Tailwind consumers (`products/agents/web/src/styles/app.css`).
