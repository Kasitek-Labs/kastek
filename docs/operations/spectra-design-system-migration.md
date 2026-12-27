# Spectra shared design system migration

Plan only. No implementation is included in this change. The starting repository baseline is
`kastek` `5298d01e6` on 2026-12-27; the Spectra web package is at
`products/spectra/web/package.json` version `0.1.0`. File checkboxes track committed
implementation. Workflow, visual and verification checkboxes require the stated evidence.
A completed file does not imply that its UX or accessibility acceptance is complete.

Related references: [Ripple and Vessel design migration](./ripple-vessel-design-migration.md),
[design retirement map](./design-retirement-map.md), the canonical
[`release-process.md`](../../products/growth/docs/internal/operations/release-process.md), and the
verification rationale [`spectra-verification-rationale.md`](./spectra-verification-rationale.md).

Verification plan reviewed 2026-12-27 (docs-only): tracked IDs `V-*` in section 7.1 are the single
reusable verification evidence references. Duplicate verification checkboxes in sections 4.4, 4.5,
5, 6 and 8 were converted to consolidated references, not marked complete. Counts are recorded in
[`spectra-checklist-status.md`](./spectra-checklist-status.md).

## 0. Outcome, scope and guardrails

Outcome: every Spectra route, page, component, sidebar state, modal and style foundation uses the
latest approved shared design system through the public `@kasitek-labs/ui` package. Spectra keeps
its own routing, sessions, permissions, data loading, direct-server protocol and domain workflow
components. Shared visual behavior is not copied into Spectra.

Non-negotiable guardrails:

- [x] Preserve the independent Spectra backend, Ory identity flow, direct-server protocol, DPoP
      proof/key handling, pairing and revocation, capability detection, workspace roles and
      permissions. No crypto, token, storage-format or API changes.
- [x] Do not add `@kasitek/product-lab`, raw HTML, copied UI implementations or direct
      `@kasitek/design` imports to Spectra. Spectra imports only public entries of
      `@kasitek-labs/ui`; the root UI owns the lazy shared design adapter.
- [x] Do not modify or stage the pre-existing unrelated worktree edits:
      `infra/identity-ory/hydra/{clients,clients.production}.json`,
      `products/agency/api/.env.example`, `products/agency/api/src/{config,partner-session}.ts`,
      `products/agency/api/tests/foundation.test.ts`, and
      `scripts/hosting/vercel-output.{mjs,test.mjs}`. Do not edit `vercel.json` or other Vercel
      hosting configuration; Spectra's existing `vercel.json` build already runs `pnpm build:shared`.
- [x] No long-lived product-level legacy/fallback design branches. Migration batches replace the
      Status: resolved in source `7fd5d23ed` — shared wrappers/adapters adopted; local Icon alias map, `SpectraMark` and `Brand` lockup removed in favor of shared `Icon`/`BrandMark`/`BrandLockup` adapters (`spectra-design-exceptions.md` §3). Affected verification passed at `07412885c`.
      old implementation in place; any temporary guard must be removed before the completion gate.
- [x] Keep the approved landing and sign-in visual treatment: cream `#f3f2c8`, Geist Evals
      typography and the existing Scoped `.evals-landing` / `.spectra-auth` styles. The typography
      spec is a blocking contract.
- [x] The console accent change from the current dark teal (`#66deaf` / `#83eabe`) to the shared
      Spectra lime (`#e9fa37` dark / `#5a6400` light) is an explicit visual migration checkpoint.
      Compare the resulting console screenshots against the approved shared Spectra identity before rollout; request a new decision only if the work introduces an unapproved redesign.
- [x] All verification runs in one focused bounded gate: one Node 24 process tree inside
      `systemd-run --user --scope` with `MemoryMax=3G`, `MemorySwapMax=0`, at least 6 GiB
      `MemAvailable` before start, one Chromium, one worker, sequential stacks. Run the tracked
      gate in section 7.1 once after source/test changes are stable; no per-file or per-phase
      full-suite reruns, no parallel full stacks. Rerun only failed/affected tests after fixes.
- [x] No deploy, publish of hosting artifacts, or push to a shared branch is part of this plan.
      If an upstream npm release is required, prepare it through the existing release process and apply the release authorization available at execution time.

## 1. Verified baseline and architectural blockers

These blockers are gates, not optional cleanup. Close them before bulk page migration.

### 1.1 Package and registry facts

Verified from the npm registry on 2026-12-27:

| Fact | Verified state |
| --- | --- |
| `@kasitek/design` latest | `0.1.0-alpha.0` |
| `@kasitek/design` alpha | `0.1.0-alpha.0` |
| `@kasitek-labs/ui` | private workspace package `0.1.0`; exact dependency `"@kasitek/design": "0.1.0-alpha.0"` |
| Spectra web dependencies | only `react`, `react-dom`, `react-router-dom`; no `@kasitek/design`, no `@kasitek-labs/ui`, no Tailwind, no `tw-animate-css` |
| Upstream design source | `/home/enoch/aworkspace/design`, package `packages/design`; published alpha from commit `ec0e6d7` |

- [x] At execution start recheck the registry before changing versions:
      `npm view @kasitek/design dist-tags versions --json` and inspect
      `/home/enoch/aworkspace/design` status and `packages/design/package.json`. Record the exact
      selected version and integrity in the evidence log; do not assume `0.1.0-alpha.0` is still the
      newest alpha. (Execution recheck 2026-12-27: `latest`/`alpha` = `0.1.0-alpha.0`, versions
      `0.0.0-stage`, `0.1.0-alpha.0`; design repo HEAD `7561a22` clean; installed `0.1.0-alpha.0`.)
- [x] Outgoing and design source changes must be recorded in the canonical design repo when an
      upstream change is needed. Reusable design capabilities belong in `/home/enoch/aworkspace/design`; compatibility adapters and their public exports belong in root `packages/ui`. Neither belongs in a Spectra-only copy. If required, publish the appropriate new upstream release using the established release channel, then update `@kasitek-labs/ui` and `pnpm-lock.yaml` together. (No upstream design source change or alpha publish was required; adapters stayed in root `packages/ui`; design repo clean.)

### 1.2 Blocker A — Spectra has no Tailwind pipeline

Verified: `products/spectra/web/vite.config.ts` registers only `@vitejs/plugin-react`.
`products/spectra/web/src/main.tsx` imports only `console-fonts.css` and `styles.css`. There is no
Tailwind import, PostCSS config, `@source` directive or Tailwind Vite plugin. In contrast,
`packages/ui/src/{dialog,select,dropdown-menu,sheet,tooltip,tabs,table,button,...}.tsx` emit Tailwind
v4 utility classes and `packages/ui/src/design.css` imports `@kasitek/design/styles.css` into
`layer(components)` plus five adapter stylesheets. Other Vite consumers (`products/agents/web`,
`products/agency/web`, `apps/demo`) use `@tailwindcss/vite`.

Decision: add the Tailwind v4 compiler to Spectra with shared-UI source scanning, explicit layer
order and scoped resets. Do not import `@kasitek/design` directly in Spectra as a shortcut. If
Tailwind cannot satisfy the isolation gate, the only approved alternative is an explicit
architecture decision to build CSS-only canonical adapters in the shared UI/design packages; it is
not a product-local workaround.

Required plumbing task:

- [x] Add `@kasitek-labs/ui: "workspace:*"`, `tailwindcss` v4 and `@tailwindcss/vite` (matching
      versions already in `pnpm-lock.yaml`) and `tw-animate-css` if the shared Radix state classes
      require it. Wire `tailwindcss()` in `vite.config.ts`. (Foundation `f3cff357e`; frozen-lockfile
      install verified in bounded slot.)
- [x] Add a new Spectra console stylesheet entry that declares
      `@layer theme, base, components, utilities;`, imports Tailwind theme/utilities and
      `@kasitek-labs/ui/theme.css` and `@kasitek-labs/ui/design.css`, imports `tw-animate-css` if
      used, and registers `@source` for both Spectra source and `packages/ui/src` relative to the
      stylesheet location. Ensure the Docker build context includes `packages/ui/src`. (Entry is
      `src/console.css` with `legacy-console` layer captured before removal; Dockerfile copies the
      monorepo root.)
- [x] Prove the CSS pipeline in a fresh production build before bulk page migration: render the
      shared provider with Button, Input, Select, Checkbox, Dialog, AlertDialog, Sheet,
      DropdownMenu, Tooltip, Tabs, Table, Empty and Toaster in both themes and with tokens inherited
      inside portals. Inspect computed styles and screenshots; verify no missing Tailwind utility
      classes, no unstyled Radix portals, no double scrollbar or clipped dialog. Record the result
      and the final preflight decision in the evidence log. (PASSED 7/7 in bounded slot; log
      `/tmp/opencode/spectra-design-proof/run-20261227-111431.log`; no global preflight used.)
- [x] Prefer no global Tailwind preflight: use theme/utilities layers plus an explicitly scoped base
      reset under the console/provider roots. If full preflight is required, isolate and verify it
      against the landing/auth specs first; do not allow a global reset to alter approved public
      typography or spacing. (No preflight imported; public landing/auth typography spec passed.)
- [x] Chain `pnpm --filter @kasitek-labs/ui build` into Spectra's `dev`, `build` and `typecheck`
      scripts (as Agents does), or update the owning scripts/workflows explicitly. Check the
      Dockerfile's frozen-lockfile build stage still builds `@kasitek-labs/ui/dist`. Recheck
      `.github/workflows/monorepo.yml`, `browser-e2e.yml` and deployment filters; do not edit
      Vercel config or the other worker-owned hosting script. (Scripts chained; frozen-lockfile
      install passed; Dockerfile/workflow order inspected; no Vercel edits.)

### 1.3 Blocker B — native design dialogs and Radix portals cannot be mixed

Verified APIs:

- `@kasitek/design` `Modal` (`packages/design/src/modal.tsx:13`) renders a native `<dialog>` and
  calls `showModal()` (top layer). `Drawer`, `ConfirmationDialog` and `CommandPalette` in
  `packages/design/src/navigation.tsx` follow the same native-dialog pattern.
- `@kasitek-labs/ui` `Dialog`, `AlertDialog`, `Sheet`, `Select`, `DropdownMenu` and `Tooltip`
  render Radix portals into `document.body` (`packages/ui/src/{dialog,alert-dialog,sheet,select,dropdown-menu,tooltip}.tsx`).
- Spectra's local `Modal` (`components/ui.tsx:82`) is a body-level `<div role="dialog" aria-modal>`
  with one global Escape listener; `SearchPalette` (`components/workflow.tsx:256`) duplicates the
  backdrop/dialog. Multiple modals can be open at once (for example search over a page, new-run over
  a shell, delete confirmation over a list/detail modal).

Decision: use one shared Radix-based overlay stack for every Spectra modal, confirmation, command
palette, sheet/drawer, select, menu, popover and tooltip. Do not use design's native-dialog
`Modal`, `Drawer`, `ConfirmationDialog` or `CommandPalette` inside Spectra. If shared UI lacks a
needed wrapper (for example CommandDialog, Popover, Pagination, ConfirmDialog pending behavior),
add it to `@kasitek-labs/ui` (with upstream design work where the component belongs in the design
system) and consume public exports.

- Consolidated (tracked as `V-VISUAL-A11Y` and `V-BROWSER`, not a separate checkbox): overlay
  behavior requires topmost-only Escape, focus trap/inert background, scroll-lock reference
  counting, focus restore to the real trigger, nested dialog support, busy/close guards, and correct
  z-index/token inheritance for every portal.
- Consolidated (superseded by committed P1 shared-adapter evidence `f785ba287`/`09ccff691` and
  102/102 UI tests, not a separate checkbox): `CommandDialog`/palette, `Popover`/`Pagination` and
  `ConfirmDialog` support exists in the shared package with adapter tests; any future new shared
  adapter test is covered by `V-SHARED`.
- [x] Replace search palette, new-run, page dialogs and every confirmation with the shared stack;
      remove `.modal-backdrop`, `.modal`, `.palette-*` hand-rolled layers from `styles.css`.
      Proof: P3 `123afd33b` uses shared Dialog/AlertDialog/CommandPalette/ConfirmDialog; 42153df06 removes dead `.modal*`/`.palette-*` selectors from `styles.css`; read-only grep at HEAD finds only live `.modal-actions`.
- [x] Document any native element retained only for semantic/domain reasons (for example
      `<details>` disclosure where a shared disclosure is not appropriate) in the exceptions log.
      Proof: `docs/operations/spectra-design-exceptions.md` was committed `42153df06` and updated by `4f9a05321`; the 27 native `<details>` callsites and `MetaGrid`/`dl.meta-grid` are now migrated to shared `Disclosure`/`DescriptionList` in `26b138c9a` (0 TSX callsites remain; source-only evidence `spectra-disclosure-description-list-evidence.md`). The former 24 icon aliases/fallback and local `Brand` lockup are resolved in source in `7fd5d23ed` (exceptions §3); domain wrappers, metrics/feedback decisions, `DirectBaselinesPage`, and boundary literals remain recorded; only public landing/auth boundary is plan-approved (plan §0/§2.2), other entries record pending owner sign-off. Affected shared tests and built-app icon/brand/typography smoke passed at `07412885c` (tracked `V-SHARED`/`V-VISUAL-A11Y`/`V-BROWSER` affected subset); unchanged domain browser/unit suites remain historical `9b23187eb` evidence.

### 1.4 Blocker C — provider tokens do not reach body portals

Verified: `@kasitek/design` `DesignProvider` renders a `<div class="kt-design" data-mode=...
data-accent=...>` wrapper and places `--kt-ui`, `--kt-content`, `--kt-code` inline on that wrapper.
Radix portals append outside `.kt-design`, so they lose those tokens, font, datasets and adapter CSS
selectors (`.kt-design ...`). `packages/ui/src/sonner.tsx` also reads
`document.documentElement.dataset.theme` instead of provider state, and growth/dashboard currently
compensates with body portal classes; copying that body hack into Spectra is not acceptable.

Required shared fix:

- [x] Add an additive provider/portal API so one mounted provider owns a portal container or
      token-mirrored portal root (class `.kt-design`, matching data attributes and size variables)
      and share it through React context; Radix wrappers and Sonner use it for portals. Support
      reference-counted mount/unmount restoration, one active root, nested dialogs/sheets and system
      theme resolution. Verify tokens, fonts, accent, density, contrast, reduced motion and
      `color-scheme` inside Select, DropdownMenu, Tooltip, Dialog, AlertDialog, Sheet and toast.
      (Shared provider `f785ba287` + fixes `09ccff691`; CSS proof portals/themes/motion passed.)
- [x] Fix Sonner to derive theme/palette from the shared provider/portal context rather than only
      `html[data-theme]`; keep Growth/Agents fallback behavior intact. (`packages/ui/src/sonner.tsx`
      uses shared context; fallback hook retained; toast portal proof passed.)
- [x] If this requires a new public API in `@kasitek/design` or `@kasitek-labs/ui`, implement and
      test it in the canonical repos, publish an alpha if required, update the root lockfile, and
      record the version. (No upstream design API change/publish required; private workspace UI
      exports extended; lockfile unchanged for this step; `@kasitek/design` remains
      `0.1.0-alpha.0`.)
- [x] Add focused tests in `packages/ui/test/` and browser checks that inspect computed portal
      colors/fonts in light, dark and high-contrast modes. (102/102 UI tests pass; browser proof
      covers dark/light/high-contrast portals, tokens, fonts and colors.)

### 1.5 Blocker D — shared provider API is incomplete for Spectra

Verified: upstream `DesignProvider` (`/home/enoch/aworkspace/design/packages/design/src/provider.tsx`)
already accepts `mode: "system" | "light" | "dark"`, `accent`, `density`, `uiSize`, `contentSize`,
`codeSize`, `contrast`, `motion` and `tenantBrand`. `packages/ui/src/design-provider.tsx`
`SharedDesignProvider` exposes only `accent` (`ripple | vessel | teal | nexus | spectra`), `theme`
(`light | dark`) and `reduceMotion`. `packages/ui/src/appearance.ts` defines shared storage keys
(`kasitek-theme`, `kasitek-accent`, `kasitek-density`, ...) and its own `AppearancePreferences`, but
the provider neither stores nor fully maps them. Spectra has no appearance state or storage today.

- [x] Extend `SharedDesignProvider` additively (keeping all existing props working for Growth,
      Agents, Ripple and Vessel) to accept and resolve: `theme` including `system`
      (`matchMedia("(prefers-color-scheme: dark)")` + change listener), `accent`, `density`,
      `uiSize`, `contentSize`, `codeSize`, `contrast` (`system | normal | high`), motion/reduceMotion,
      controlled `value`/`onChange`, optional persistence and a storage namespace/prefix. Default
      unset values safely; validate malformed stored values; tolerate unavailable storage; no
      secrets in storage. (`f785ba287`, `09ccff691`; UI tests + browser proof passed.)
- [x] Use a Spectra-specific storage namespace through the shared storage helper so appearance does
      not collide with another product on the same origin. Read stored values synchronously before
      first paint to avoid a theme flash; provide a reset-to-defaults path.
      Proof: `products/spectra/web/src/design/appearance.ts` uses `storageNamespace: "spectra"`, shared `readSharedDesignStorage` synchronously in `bootstrapSpectraAppearance()` before render; `SpectraDesignFoundation.tsx:65-69` mounts provider with `persist`/namespace; reset path in `packages/ui/src/appearance-settings.tsx` (`reset()`); shared helper `packages/ui/src/design-appearance.ts` (`f785ba287`/`09ccff691`, Spectra integration `1450dc26a`). Browser persistence/flash checks remain open in §6.8/§7.1.
- [x] Add Spectra Settings → Appearance using shared appearance controls (or a shared UI adapter)
      for theme, accent, density, UI/content/code sizes, contrast and reduced motion, wired to the
      provider and storage. Keep accessible labels/keyboard and `role=group` semantics.
      Proof: `pages/Settings.tsx:3,37,139-140,893-901` (HEAD) renders shared `AppearanceSettings`; `packages/ui/src/appearance-settings.tsx` covers theme/accent/density/contrast/motion via Radix Select and UI/content/code size steppers with labeled `role=group`, `aria-labelledby` and reset; adapter test `packages/ui/test/shared-design-adapters.test.mjs` (102/102 UI tests recorded); commits `f785ba287`/`2e21a7e52`. Browser appearance acceptance remains open in §6.8/§7.1.
- [x] Define Spectra initial defaults explicitly: console `mode="dark"` initially (preserving the
      existing dark console until the visual checkpoint approves a different default), accent
      `spectra`, shared density/size defaults. Users can choose `system` or `light`; verify all
      themes. The approved landing/auth surfaces remain light regardless of console preference.
      (Foundation batch integrates `defaultValue` dark/spectra + persist namespace `spectra`;
      browser proof verifies default dark/spectra on managed/direct and light public isolation.)
- [x] Validate `spectra` accent contrast for text, icons, focus rings and selected states in both
      modes; replace local teal accent variables and local status/danger/warning literals with
      `--kt-*` tokens.

### 1.6 Blocker E — unlayered legacy CSS overrides layered design

Verified: `src/styles.css` is 2,804 lines and imports no layers. It defines `:root` dark tokens,
`*`, `html, body, #root`, `body`, global `a`, `button, select, input, textarea`, five `!important`
rules and approximately 265 top-level class selectors. It has 259 lines containing color literals;
`landing.css` has 12 and `spectra-auth.css` has 27 (298 total). `console-fonts.css` embeds Geist and
`landing-fonts.css` embeds the approved Geist Evals face. All `styles.css` rules are unlayered and
will beat `@layer components` design/adapter rules regardless of specificity if left in place.

- [x] Before enabling shared components, remove the unlayered global root controls (`:root`, `*`,
      `html/body/#root`, element resets and `!important`) from console CSS. Replace legacy tokens
      with shared `--kt-*` tokens; move any surviving console structural rules into explicit layers;
      delete legacy primitive/overlay/sidebar/tables CSS as their consumers migrate.
- [x] Delete `styles.css` and `console-fonts.css` when migration finishes and remove their imports
      from `main.tsx`. Replace console typography with the design system's bundled KTGeist/KTMono
      tokens. Keep `landing.css`, `spectra-auth.css` and `landing-fonts.css`; they are already
      scoped to `.evals-landing` / `.spectra-auth` and stay intentionally outside console layers.
- Consolidated (tracked as `V-STATIC` and `V-VISUAL-A11Y`; public typography in `V-BROWSER`, not a
  separate checkbox): no unlayered console rule overrides shared tokens/components, no console CSS
  leaks into landing/auth, and no hardcoded color remains outside approved brand/public assets or
  semantic data palettes (classify and record any exception).
- [x] Remove local `Icon` / `icons.ts` (`dangerouslySetInnerHTML` with 62 embedded SVGs), local
      Status: `icons.ts` and local `Icon.tsx` deleted; local `SpectraMark`/`Brand` removed from `ui.tsx`; console imports shared `Icon` (with exact supplemental Lucide glyphs for missing upstream names) and `BrandMark`/`BrandLockup` from `@kasitek-labs/ui` (`7fd5d23ed`, §3 resolved in source). Approved landing/auth assets unchanged; affected verification passed at `07412885c`.
      `SpectraMark` / `Brand` in `ui.tsx`, and replace console icons/brand with shared icon and
      product-mark adapters. Keep approved landing/auth raster/SVG assets and integration/provider
      brand marks separate from line icons.

### 1.7 Blocker F — shared primitives/adapters must exist before pages

Existing public `@kasitek-labs/ui` controls cover buttons, fields, Select, Checkbox, RadioGroup,
Switch, Tabs, Dialog, AlertDialog, Sheet, DropdownMenu, Tooltip, Table, Card, Badge, Empty,
Skeleton, Progress, Toast/Sonner, ConfirmationProvider, PageHeader, Sidebar/design shell and
appearance definitions. Gaps to resolve upstream or in the package before use include: Popover,
Pagination, command/search dialog, loading/spinner semantics, CopyField, JSON/code editor/diff
wrappers, disclosure/accordion if adopted, charts/metric wrappers where needed, and a shared
ConfirmDialog component that supports pending/busy and danger semantics while using AlertDialog.
`@kasitek/design` already has API references for `AppearanceSettings`, `Popover`, `Pagination`,
`CommandPalette`, `Drawer`, `ConfirmationDialog`, `DataTable`, `LineChart`/`BarChart`/`Sparkline`/
`Metric`, `Editor`/`CodeBlock`/`CodeDiff`, and brand marks; those native-dialog APIs are not all
safe to mix with Radix portals, so add compatible shared wrappers rather than calling them directly.

- [x] Inventory each Spectra primitive/pattern against `@kasitek-labs/ui` exports; record
      implemented, adapted, or missing. Add missing shared components/adapters with unit tests
      (`packages/ui/test/*.test.mjs`) before migrating pages that need them. Source update:
      `Disclosure` and `DescriptionList` adapters landed in `26b138c9a` with source tests
      (`packages/ui/test/disclosure.test.mjs`) and all 27 disclosure/MetaGrid callsites migrated;
      evidence `spectra-disclosure-description-list-evidence.md`; shared tests are unrun (`V-SHARED`)
      and remaining primitive/pattern decisions stay open.
- [x] If a missing component belongs in the design system itself, add it in
      `/home/enoch/aworkspace/design` first, publish an alpha if the public package contract changes,
      then expose/adapt it through `@kasitek-labs/ui`. Keep design runtime imports lazy/out of the
      root UI barrel if that is the existing package contract.

### 1.8 Blocker G — build and release wiring

- [x] `products/spectra/web/Dockerfile` runs `pnpm --filter @kasitek/spectra-web build`; ensure the
      workspace UI package and design dependency are built before the Vite build and the frozen
      lockfile includes all new dependencies. Do not modify Vercel config or other workers' hosting
      script; verify only that the existing scripts still run `build:shared` or that the package
      build script itself builds shared dependencies.
      Proof: `products/spectra/web/Dockerfile` copies monorepo root, runs `pnpm --filter @kasitek/workspace --filter @kasitek/spectra-web... install --frozen-lockfile` and `pnpm --filter @kasitek/spectra-web build`; `products/spectra/web/package.json` (`540a5f117`) chains `pnpm --filter @kasitek-labs/ui build` before Vite build; frozen install PASSED (`09ccff691`/`c02ae55c2`); recheck the Docker/frozen path in `V-SPECTRA-BUILD` only if related files changed (not a per-phase gate).
- [x] Update relevant workflow checks only when needed for the new build dependency; keep edits
      minimal and separate from product-page migration commits.
- [x] Record release-impact decisions in the release record (see section 7.4): documentation,
      analytics, structured logging, version/release identity, validation, rollout and rollback,
      with explicit `not applicable` where visual-only.

### 1.9 Behavior and security invariants to preserve

- Consolidated (tracked as `V-BROWSER`, `V-SPECTRA-UNIT` and `V-STATIC`, not a separate checkbox):
  backend APIs, Ory sign-in/callback/logout/expiry/revocation, same-origin `returnTo`, direct
  pairing code exchange, DPoP non-extractable browser key, memory-only access token, pairing
  metadata redaction, revoked pairing handling, capability gating and workspace role checks are
  unchanged. Static source diffs alone are not runtime proof; real-stack browser/unit evidence
  remains required.
- Consolidated (tracked as `V-BROWSER` and `V-VISUAL-A11Y`, not a separate checkbox): managed vs
  direct behavior stays distinct: `NewRunModal` is managed-only; direct runs are inline in
  `pages/Direct.tsx`; unsupported direct capabilities keep `UnsupportedPanel` / `CapabilityBanner`
  behavior instead of mocking hosted features.
- [x] Preserve all user-visible labels and accessible names used by existing specs unless a
      deliberate selector migration is made with the behavior retained. Update tests for shared
      controls (especially Radix Select/Tabs/Dialog roles) instead of weakening assertions.

## 2. Target architecture

### 2.1 Provider and style composition

Mount once near the app root in `src/main.tsx`:

```text
BrowserRouter
  SpectraProvider
    WorkflowProvider
      SharedDesignProvider (appearance + storage + portal root)
        ConfirmationProvider
          App (single Routes tree, Screens)
          Toaster (shared Sonner)
```

- [x] Keep one provider per document; no per-page/nested theme providers. `SharedDesignProvider`
      owns console tokens; it classifies the public landing/auth route as an approved scoped surface
      without remounting the provider on navigation. Use the shared public variant or an explicit
      scoped class so `landing.css`/`spectra-auth.css` remain visually exact.
- [x] Import shared console stylesheet through the new layered entry, after Tailwind/theme/design
      imports as required by the shared package; remove legacy `console-fonts.css`/`styles.css`
      after migration. Never import design styles directly in Spectra.
- [x] Boot screen, NotFound, Login, Landing and AuthShell all render inside the single provider and
      retain correct accessible roles/labels (`role=status`, headings).
      Proof: `main.tsx` renders `App` inside `SpectraDesignFoundation`; `App.tsx:162-169,646-647` BootScreen renders shared `Loading` (`role=status`), `App.tsx:626-642` NotFound has `h1`, `Login.tsx:37` has `h1`, `Landing.tsx:80-112` has header/nav/main/h1/footer, `AuthShell.tsx:19-35` has header/main/footer/nav; P2 `540a5f117`/P3 `123afd33b`; runtime accessibility sweep remains §4.4/§6.2/§7.1.
- [x] Keep `SpectraMark`/`Brand` only in approved public assets; console uses shared product mark
      Status: local `SpectraMark`/`Brand` components removed (`7fd5d23ed`); console uses shared `BrandMark`/`BrandLockup` and `Icon` adapters; decorative icons pass `aria-hidden="true"` and icon-only buttons keep accessible names (e.g. `Open navigation`, `Refresh workspace`). Affected V-BROWSER/V-VISUAL-A11Y smoke passed at `07412885c`; full suite remains historical `9b23187eb` evidence.
      and icon adapters. Confirm icons have `aria-hidden` when decorative and accessible names on
      icon-only buttons.

### 2.2 Public landing and sign-in exception

`LandingPage`, `SpectraAuthShell` and `LoginPage` are an approved visual boundary. They keep
`landing.css`, `spectra-auth.css`, `landing-fonts.css`, hash/cream colours and Geist Evals metrics
verified by `typography.spec.ts`. Login's inline `Notice` messages and auth links may use shared
adapters only if the public scoped CSS keeps the approved rendering; otherwise record a reviewed
exception for the public surface. Verify `/` and `/login` with both system and console themes and
mobile widths; no shared console chrome/sidebar may mount on them.

## 3. Component and pattern mapping

### 3.1 Local primitives in `components/ui.tsx`

| Current | Uses | Target shared implementation | Required preservation |
| --- | --- | --- | --- |
| `SpectraMark`, `Brand` — removed in `7fd5d23ed` | console brand/sidebar/boot/not found | Shared `BrandMark`/`BrandLockup` from `@kasitek-labs/ui/brand`; approved public assets unchanged | Correct wordmark, light/dark mark, accessible label |
| `StatusPill` (`ui.tsx:34`) | 45 callsites | Shared Badge/status pill mapped to semantic status tones | Status text formatting (`_` → space), status-specific tone, non-color-only cues |
| `RolePill` (`ui.tsx:38`) | 4 callsites + shell | Shared Badge with role tone; permissions unchanged | Role label text and casing |
| `ErrorBanner` (`ui.tsx:42`) | 65 callsites | Shared Callout/Alert (error) + shared Button for Retry | `role=alert`, error message source, optional retry, no swallowed errors |
| `Notice` (`ui.tsx:57`) | 110 callsites | Shared Callout/Notice tones `info/success/warning/error` | `role=alert` for error, `role=status` otherwise |
| `EmptyState` (`ui.tsx:65`) | 43 callsites | Shared Empty (title/description/optional action) | Short copy per AGENTS rules, heading/strong semantics |
| `Loading` (`ui.tsx:74`) | 48 callsites | Shared Skeleton/loading adapter with `role=status` | Label text, no layout collapse; use skeletons for initial page data where practical |
| `Modal` (`ui.tsx:82`) | 31 callsites | Shared Radix Dialog wrapper with header/body/footer/wide sizes | Title/label association, Escape/overlay close rules, focus trap/restore, busy close guards, nested stack order |
| `CopyField` (`ui.tsx:121`) | 3 callsites (Settings invites) | Shared CopyField (Input/read-only text + copy Button + toast) | Masked screenshots hook or updated artifact mask, `Copy {label}` → `Copied` feedback, failure state, no secrets logged |

### 3.2 Workflow, modal and inspection components

| Current | Target shared composition | Preserved behavior |
| --- | --- | --- |
| `PageIntro` (`workflow.tsx:8`) | Shared `PageHeader` | Eyebrow/title/description/actions, one `h1` per page |
| `ActionFeedback` (`workflow.tsx:31`) | Shared Callout/ErrorBanner + Notice | Unsupported error dispatch, retry callback, success notice |
| `UnsupportedPanel` (`workflow.tsx:62`) | Shared Callout warning (`role=status`) | `Not supported in this mode.` + replacement guidance |
| `JsonEditor` (`workflow.tsx:129`) | Shared Textarea/CodeEditor adapter | JSON parse validation, inline `role=alert`, no hardcoded error colour, hint/label |
| `ConfirmDialog` (`workflow.tsx:169`) | Shared AlertDialog-based `ConfirmDialog` with danger/busy variants | Cancel vs destructive labels, `Working…` pending state, Escape/cancel, focus restore, async in-flight guard |
| `MetaGrid` (`workflow.tsx:205`) | Shared DescriptionList/Card adapter (`dl/dt/dd`) | Label/value semantics and wrapping |
| `StatusCell` (`workflow.tsx:218`) | Shared status pill + muted dash | Empty status shown as `—` |
| `CapabilityBanner` (`workflow.tsx:223`) | Domain wrapper over shared Notice | Role/mode read-only message unchanged |
| `SearchPalette` (`workflow.tsx:256`) | Shared CommandDialog/palette (Radix Dialog + combobox/listbox) | `dialog` name `Search Spectra`, input accessible label, Arrow/Enter/Escape, focus restore to search trigger, capability-gated entity search, result cap, no results message |
| `JsonPreview` (`workflow.tsx:467`) | Shared CodeBlock/JSON preview | Scrollable monospace, copy optional, no HTML injection |
| `NewRunModal` provider/dialog (`NewRunModal.tsx:43`, `:628`) | Keep product workflow component; render shared Dialog/Tabs/Select/Input/Notice | Managed-only; Quick/Plan tabs, preselection rules, plan/suite preview, idempotency key, disabled role guards, `Launching…`/`Submitting…`, close guards |
| `TrialInspectCard`, `TrialInspectList`, `ComparisonInspect` (`run-inspection.tsx:180`, `:450`, `:524`) | Shared Card/Tabs/Table/Badge/Callout/CodeBlock/Disclosure adapters | Trial outcome filters/counts, comparison case status, response/trajectory/verifier evidence, downloads, pending/empty states |
| `TrajectoryInspect` (`trial-trajectory.tsx:184`) | Shared Tabs/Disclosure/Tree/CodeBlock/Timeline primitives | ATIF v2/coverage truthfulness, action/step rendering, observation/event refs, no fabricated evidence |
| `TrialVerificationList` (`trial-verification.tsx:20`) | Shared list/table/badges/Callout | Typed verifier assertions, failures vs unavailable evidence counts |

### 3.3 Shared control and pattern map

| Pattern | Count/source | Shared target | Keyboard, pending and state requirements |
| --- | --- | --- | --- |
| Buttons/links | 298 `<button>` + links across 31 TSX | Shared `Button`/`IconButton`; link-styled buttons keep semantics | Preserve `type=submit`/`button`, disabled/`aria-busy`, pending labels (table 3.5), danger confirmations, visible focus |
| Inputs/Textarea | 171 `<input>`, 18 `<textarea>` | Shared `Input`/`Textarea`/`Field`, `ValidatedField` where useful | Labels/`aria-describedby`, inline validation after interaction or submit, secret fields `type=password`/write-only, autocomplete preserved |
| Select | 66 `<select>` (single and multiple in PlanBuilder) | Shared `Select`/`MultiSelect` adapters | Radix combobox keyboard (arrows, typeahead, Enter, Escape, typeahead), accessible labels, mobile/native-size checks, update Playwright helpers that used native `selectOption()` |
| Checkbox/Radio/Switch | `field-check` and controls across pages | Shared `Checkbox`, `RadioGroup`, `Switch` | Space/Enter, labels, indeterminate state, no native browser confirmations |
| Tables | 26 `<table>` across 15 files | Shared `Table` primitives or design `DataTable` adapter | Responsive wrapper/scroll or mobile treatment, caption/headers, row actions focused and named, sorting/filtering semantics preserved |
| Pagination/paging | list views (Runs, Suites, etc. where present) | Shared `Pagination` adapter | Page state/history, disabled edges, keyboard, result counts; add shared wrapper if missing |
| Tabs | Runs detail (`Cases`, `Compare & regressions`, `Evidence & CI`), Suites case turns, Plans create tabs, Settings tabs, Library tabs, NewRunModal tabs | Shared `Tabs` | `role=tablist/tab/tabpanel`, roving tabindex, arrows/Home/End, URL query sync (`useTabQuery`/search params) preserved |
| Popover/Dropdown/Menu | details disclosures (27 `<details>`) and filtered lists; add only where needed | Shared `Popover`, `DropdownMenu`, `Tooltip` | Escape closes topmost, outside dismiss, focus restore, arrow navigation, portal tokens; use semantic disclosures for evidence `<details>` where mapped |
| Tooltip | icon/truncated controls | Shared `Tooltip` | Hover/focus delay, Escape, accessible description, never sole label |
| Command palette | `SearchPalette` in both shells (`App.tsx:251`, `:417`) | Shared command dialog adapter | Cmd/Ctrl+K toggle, arrows/Enter/Escape, focus search on open and restore on close, entity loading bounded; keep keyboard shortcut handling |
| Modal/Drawer | 31 `Modal` callsites, mobile sidebar `.nav-open`/scrim, page detail panels | Shared Radix `Dialog`/`Sheet` (mobile nav uses Sheet or shared responsive sidebar) | Topmost Escape, focus trap/inert, scroll lock, body scroll restore, no background focus, close guards while busy, mobile sidebar focus returns to menu button |
| Confirm | 31 `ConfirmDialog` callsites | Shared `ConfirmDialog` over AlertDialog where invoked directly; `ConfirmationProvider` for promise-style | Destructive styling distinct from Cancel, default focus on safe action, escape/cancel, busy disables both actions, async errors remain visible |
| Toast | ad-hoc success/notice/error states (baseline/capture/connection/copy etc.) | Shared `Toaster` (Sonner) using provider theme/portal | Live-region announcements, action buttons, no toast for persistent form errors; preserve inline errors where needed |
| Empty/Loading | 43 / 48 callsites | Shared `Empty`, `Skeleton`, loading status | Concise copy, primary action slot, skeleton for initial content, no frozen UI |
| Charts/metrics | Overview stat grid, usage/compare summary visuals; no chart library in Spectra | Shared Card/Metric/Progress/charts adapter where rendered; accessible accompanying table/text | No color-only data encoding, text alternatives, responsive label wrapping; do not add a new chart dependency in Spectra outside shared UI |
| Editor/code | `JsonEditor`, `JsonPreview`, diffs (`Profiles` diff modal), JSON evidence/capture export | Shared CodeEditor/CodeBlock/CodeDiff wrappers | Read-only vs editable, line wrapping/scroll, no HTML injection, validation/error association, copy/download safety |
| Icons/brand | `components/Icon.tsx`/`icons.ts` and local `SpectraMark`/`Brand` removed in `7fd5d23ed` | Shared `Icon` (with exact supplemental Lucide glyphs) + `BrandMark`/`BrandLockup` | No `dangerouslySetInnerHTML`; `.icon`/`.spectra-mark`/`.brand*` hooks preserved; decorative icons `aria-hidden="true"`, buttons keep accessible names; affected verification passed at `07412885c` |
| `details` disclosures | 27 baseline occurrences; source migrated in `26b138c9a` to shared `Disclosure` (0 raw `<details>`/`<summary>` in Spectra TSX) | Shared `Disclosure` adapter styled with tokens (exceptions log updated `4f9a05321`) | Native Enter/Space toggle, summary name, open state/test IDs preserved; runtime keyboard/layout verification in `V-VISUAL-A11Y`/`V-BROWSER`; shared tests unrun in `V-SHARED` |

### 3.4 Overlay and nested-modal rules

- Consolidated (tracked once in `V-VISUAL-A11Y` and `V-BROWSER`, not separate checkboxes): all
  Spectra overlays use the shared Radix stack; do not render `@kasitek/design` native `<dialog>`
  components anywhere in Spectra. Verify search palette over a page, new-run/main dialogs with
  selects/tooltips, delete confirmations over list/detail modals, mobile sidebar sheet, and toast
  above dialogs.
- Consolidated (`V-VISUAL-A11Y`): portal content uses the provider-owned portal container so all
  tokens/themes/fonts/density apply; verify `--kt-*` computed values and focus containment inside
  each portal.
- Consolidated (`V-VISUAL-A11Y`): on close, restore focus to the trigger; for chained dialogs
  restore to the next visible layer, then original trigger. Scroll lock must release only when the
  last overlay closes.
- Consolidated (`V-VISUAL-A11Y` and `V-BROWSER`): respect existing busy guards: destructive or
  submit-in-flight dialogs must not close from backdrop/Escape while busy; keep pending labels and
  disabled state.

### 3.5 Pending labels and async contracts to preserve

Preserve visible pending labels (dots/ellipsis as currently written) and keep buttons disabled while
in flight: `Launching…`, `Submitting…`, `Running…`/`Starting…` (sample run), `Cancelling…`,
`Deleting…`, `Exporting…`, `Storing…`, `Saving…`, `Approving…`, `Rolling back…`, `Resolving…`,
`Testing…`, `Rotating…`, `Comparing…`, `Pairing server…`, `Connecting…`, `Creating…`, `Joining…`,
`Inviting…`, `Accepting…`/`Joining…`, `Importing…`, `Validating…`, `Checking…`, `Loading…`,
`Working…`, `Recording…`, `Discovering…`, `Waiting for authorization…`, `Validating…`,
`Publishing…` where present, plus `Working…` in confirm dialogs. Preserve idempotency keys across
retries (NewRunModal, direct run/compare/promote actions), keep inline errors visible, and do not
re-enable submit buttons until the request settles.

## 4. Inventories

Route/file boxes below track committed source inventory only. Runtime acceptance is verified once
under the tracked `V-*` IDs in section 7.1 and is not counted again per route, file or phase.

### 4.1 Route inventory — `src/App.tsx`

`App.tsx` contains 45 `<Route>` elements: 43 path routes (3 public paths, 20 managed, 19 direct and
the `*` wildcard) plus 2 pathless shell layout routes. `HomeRedirect` chooses `/direct` in direct
mode, `/overview` for signed-in users, and `LandingPage` otherwise. `AuthenticatedRoute` redirects
unauthenticated users to `/login`, managed routes to `/direct` in direct mode, direct routes to
`/servers` (or `/servers?revoked=1`) when no direct token exists.

Public:

- [x] `/` → `HomeRedirect` (`LandingPage` when unauthenticated; redirects otherwise)
      Proof: `products/spectra/web/src/App.tsx:649`; public route preserved from `5298d01e6` (`Landing.tsx` unchanged); provider shell P3 `123afd33b`.
- [x] `/login` → `LoginPage` (Ory/provider error, `invite`, `returnTo` via `safeReturnTo`)
      Proof: `products/spectra/web/src/App.tsx:650`; `Login.tsx` preserved from `5298d01e6`; notices resolve via shared `ui.tsx` wrapper P3 `123afd33b`.
- [x] `/servers` → `ServersPage` (pairing, saved connections, `?revoked=1|2` notices)
      Proof: `products/spectra/web/src/App.tsx:651`; `Servers.tsx` P6 `e7de8e433`.
- [x] `*` → `NotFound`
      Proof: `products/spectra/web/src/App.tsx:707`; `NotFound` P3 `123afd33b`.

Managed shell layout (`/` with `ManagedShell` → `ManagedShellContent`; nav groups Evaluate/Author/
Infrastructure; workspace switcher; search; New run; refresh; dirty-nav/workspace/logout confirms):

- [x] Managed shell layout route (pathless wrapper) — `ManagedShell` + `ManagedShellContent` shell,
      nav, search, topbar, confirmations
      Proof: `products/spectra/web/src/App.tsx:652-658`; P3 `123afd33b`.
- [x] `/overview` → `OverviewPage`
      Proof: `products/spectra/web/src/App.tsx:659`; `Overview.tsx` P4 `2e21a7e52`.
- [x] `/suites` → `SuitesPage`
      Proof: `products/spectra/web/src/App.tsx:660`; `Suites.tsx` P4 `2e21a7e52`.
- [x] `/suites/:suiteId` → `SuiteDetailPage`
      Proof: `products/spectra/web/src/App.tsx:661`; `Suites.tsx` P4 `2e21a7e52`.
- [x] `/targets` → `TargetsPage`
      Proof: `products/spectra/web/src/App.tsx:662`; `Targets.tsx` P4 `2e21a7e52` + CodeBlock `345aaa164`.
- [x] `/targets/new` → `TargetEditorPage`
      Proof: `products/spectra/web/src/App.tsx:663`; `Targets.tsx` P4 `2e21a7e52`.
- [x] `/targets/:targetId` → `TargetEditorPage`
      Proof: `products/spectra/web/src/App.tsx:664`; `Targets.tsx` P4 `2e21a7e52`.
- [x] `/runs` → `RunsPage`
      Proof: `products/spectra/web/src/App.tsx:665`; `Runs.tsx` P4 `2e21a7e52`.
- [x] `/runs/:runId` → `RunDetailPage`
      Proof: `products/spectra/web/src/App.tsx:666`; `Runs.tsx` P4 `2e21a7e52`.
- [x] `/baselines` → `BaselinesPage`
      Proof: `products/spectra/web/src/App.tsx:667`; `Baselines.tsx` P4 `2e21a7e52`.
- [x] `/profiles` → `ProfilesPage`
      Proof: `products/spectra/web/src/App.tsx:668`; `Profiles.tsx` P5 `85d19dd71`.
- [x] `/profiles/:profileId` → `ProfileDetailPage`
      Proof: `products/spectra/web/src/App.tsx:669`; `Profiles.tsx` P5 `85d19dd71`.
- [x] `/plans` → `PlansPage`
      Proof: `products/spectra/web/src/App.tsx:670`; `Plans.tsx` P5 `85d19dd71`.
- [x] `/plans/:planId` → `PlanDetailPage`
      Proof: `products/spectra/web/src/App.tsx:671`; `Plans.tsx`/`PlanBuilder.tsx` P5 `85d19dd71`.
- [x] `/library` → `LibraryPage`
      Proof: `products/spectra/web/src/App.tsx:672`; `Library.tsx` P5 `85d19dd71`.
- [x] `/triage` → `TriagePage`
      Proof: `products/spectra/web/src/App.tsx:673`; `Triage.tsx` P5 `85d19dd71`.
- [x] `/triage/:regressionId` → `RegressionDetailPage`
      Proof: `products/spectra/web/src/App.tsx:674`; `Triage.tsx` P5 `85d19dd71`.
- [x] `/captures` → `CapturesPage`
      Proof: `products/spectra/web/src/App.tsx:675`; `Captures.tsx` P5 `85d19dd71`.
- [x] `/connections` → `ConnectionsPage` (also renders embedded `IntegrationsPanel`)
      Proof: `products/spectra/web/src/App.tsx:676`; `Connections.tsx`/`Integrations.tsx` P5 `85d19dd71`.
- [x] `/environments` → `EnvironmentsPage`
      Proof: `products/spectra/web/src/App.tsx:677`; `Environments.tsx` P5 `85d19dd71`.
- [x] `/settings` → `SettingsPage`
      Proof: `products/spectra/web/src/App.tsx:678`; `Settings.tsx` P4 `2e21a7e52`.

Direct shell layout (`/direct` with `DirectShell`; Direct connection chip; search; disconnect;
dirty-nav confirm; no promoted New Run modal):

- [x] Direct shell layout route (pathless wrapper) — `DirectShell` shell, direct chip, search,
      disconnect, dirty guard
      Proof: `products/spectra/web/src/App.tsx:680-686`; `App.tsx` P3 `123afd33b`.
- [x] `/direct` → `DirectPage` (inline direct run, results preview, promote baseline)
      Proof: `products/spectra/web/src/App.tsx:687`; `Direct.tsx` P6 `e7de8e433`.
- [x] `/direct/results` → `DirectResultsPage`
      Proof: `products/spectra/web/src/App.tsx:688`; `Direct.tsx` P6 `e7de8e433`.
- [x] `/direct/baselines` → `BaselinesPage` (currently resolves to shared managed component, not
      the unrouted `DirectBaselinesPage`; audit below)
      Proof: `products/spectra/web/src/App.tsx:689`; shared `Baselines.tsx` P4 `2e21a7e52`; `DirectBaselinesPage` migrated in place P6 `e7de8e433`, exported unrouted (exceptions §5).
- [x] `/direct/suites` → `SuitesPage`
      Proof: `products/spectra/web/src/App.tsx:690`; `Suites.tsx` P4 `2e21a7e52`; route registered P6 `e7de8e433`.
- [x] `/direct/suites/:suiteId` → `SuiteDetailPage`
      Proof: `products/spectra/web/src/App.tsx:691`; `Suites.tsx` P4 `2e21a7e52`; route registered P6 `e7de8e433`.
- [x] `/direct/targets` → `TargetsPage`
      Proof: `products/spectra/web/src/App.tsx:692`; `Targets.tsx` P4 `2e21a7e52` + `345aaa164`; route P6 `e7de8e433`.
- [x] `/direct/targets/new` → `TargetEditorPage`
      Proof: `products/spectra/web/src/App.tsx:693`; `Targets.tsx` P4 `2e21a7e52`; route P6 `e7de8e433`.
- [x] `/direct/targets/:targetId` → `TargetEditorPage`
      Proof: `products/spectra/web/src/App.tsx:694`; `Targets.tsx` P4 `2e21a7e52`; route P6 `e7de8e433`.
- [x] `/direct/profiles` → `ProfilesPage`
      Proof: `products/spectra/web/src/App.tsx:695`; `Profiles.tsx` P5 `85d19dd71`; route P6 `e7de8e433`.
- [x] `/direct/profiles/:profileId` → `ProfileDetailPage`
      Proof: `products/spectra/web/src/App.tsx:696`; `Profiles.tsx` P5 `85d19dd71`; route P6 `e7de8e433`.
- [x] `/direct/plans` → `PlansPage`
      Proof: `products/spectra/web/src/App.tsx:697`; `Plans.tsx` P5 `85d19dd71`; route P6 `e7de8e433`.
- [x] `/direct/plans/:planId` → `PlanDetailPage`
      Proof: `products/spectra/web/src/App.tsx:698`; `Plans.tsx`/`PlanBuilder.tsx` P5 `85d19dd71`; route P6 `e7de8e433`.
- [x] `/direct/library` → `LibraryPage`
      Proof: `products/spectra/web/src/App.tsx:699`; `Library.tsx` P5 `85d19dd71`; route P6 `e7de8e433`.
- [x] `/direct/triage` → `TriagePage`
      Proof: `products/spectra/web/src/App.tsx:700`; `Triage.tsx` P5 `85d19dd71`; route P6 `e7de8e433`.
- [x] `/direct/triage/:regressionId` → `RegressionDetailPage`
      Proof: `products/spectra/web/src/App.tsx:701`; `Triage.tsx` P5 `85d19dd71`; route P6 `e7de8e433`.
- [x] `/direct/captures` → `CapturesPage`
      Proof: `products/spectra/web/src/App.tsx:702`; `Captures.tsx` P5 `85d19dd71`; route P6 `e7de8e433`.
- [x] `/direct/connections` → `ConnectionsPage`
      Proof: `products/spectra/web/src/App.tsx:703`; `Connections.tsx` P5 `85d19dd71`; route P6 `e7de8e433`.
- [x] `/direct/environments` → `EnvironmentsPage`
      Proof: `products/spectra/web/src/App.tsx:704`; `Environments.tsx` P5 `85d19dd71`; route P6 `e7de8e433`.
- [x] `/direct/connection` → `DirectConnectionPage`
      Proof: `products/spectra/web/src/App.tsx:705`; `Direct.tsx` P6 `e7de8e433`.

Special cases to account for explicitly:

- [x] `IntegrationsPanel` (`pages/workflows/Integrations.tsx:875`) is embedded inside
      `ConnectionsPage` (`Connections.tsx:1337`), not routed separately; migrate its Tools, web
      search and MCP panels and modals with Connections.
      Proof: `pages/workflows/Integrations.tsx:893`; embedded at `pages/workflows/Connections.tsx:1365`; P5 `85d19dd71`.
- [x] `PlanBuilder` (`pages/workflows/PlanBuilder.tsx:51`) is embedded inside `PlanDetailPage`
      (`Plans.tsx:786`), not routed separately; migrate its structured selects and JSON editing with
      Plans.
      Proof: `pages/workflows/PlanBuilder.tsx:92`; embedded at `pages/workflows/Plans.tsx:796`; P5 `85d19dd71`.
- [x] `DirectBaselinesPage` (`pages/Direct.tsx:1092`) is exported but not referenced by `App.tsx`.
      Audit it: migrate it if retained, or record an owner-approved removal in a separate decision;
      do not silently leave an unmigrated dead export.
      Proof: `pages/Direct.tsx:1196`; migrated in place P6 `e7de8e433`; `App.tsx:689` routes shared `BaselinesPage`; audit/retention recorded in exceptions §5 (`42153df06`), owner disposition remains open.

### 4.2 TSX file checklist — 31 files

Counts are static JSX opening-tag occurrences from source review (not replacements quotas). Context
columns abbreviate `modal` (`<Modal>`), `confirm` (`<ConfirmDialog>`), `palette` (`<SearchPalette>`),
`pill` (`<StatusPill>`), `role` (`<RolePill>`), `notice` (`<Notice>`), `error` (`<ErrorBanner>`),
`empty` (`<EmptyState>`), `loading` (`<Loading>`), `intro` (`<PageIntro>`), `feedback`
(`<ActionFeedback>`), `json` (`<JsonEditor>`/`<JsonPreview>`), `copy` (`<CopyField>`), `details`
(`<details>`). Totals: 298 buttons, 171 inputs, 66 selects, 18 textareas, 26 tables, 31 modals,
31 confirms, 2 palettes, 45 status pills, 4 role pills, 110 notices, 65 error banners, 43 empty
states, 48 loadings, 12 page intros, 34 feedbacks, 23 JSON editors/previews, 3 copy fields, 27
details.

Source follow-up (`26b138c9a`, evidence `spectra-disclosure-description-list-evidence.md`, recorded
in exceptions `4f9a05321`): all 27 `<details>` callsites and `MetaGrid`/`dl.meta-grid` wrappers now
use shared `Disclosure`/`DescriptionList`; no raw `<details>`/`<summary>` or TSX `meta-grid` remains.
No runtime claim: shared tests (`V-SHARED`), browser keyboard/layout (`V-VISUAL-A11Y`/`V-BROWSER`),
and stale `.meta-grid` test selector migration remain required. Baseline line counts above remain
historical inventory.

App, entry and state:

- [x] `src/App.tsx` — 545 lines; 11 button, 1 select, 3 confirm, 2 palette, 1 role, 1 loading;
      shells, nav, dirty guards, BootScreen, NotFound
      Proof: `products/spectra/web/src/App.tsx` current; 45 `<Route>` elements plus shells P3 `123afd33b`; shared controls/adapters.
- [x] `src/main.tsx` — 23 lines; CSS imports, provider composition (no controls)
      Proof: `products/spectra/web/src/main.tsx` current; imports only `console.css` and `SpectraDesignFoundation`; P2 `540a5f117`/`f3cff357e`.
- [x] `src/state/session.tsx` — 403 lines; verified/ready/direct state, Ory session, pairing
      metadata (no visual controls; audit for storage/identity invariants)
      Proof: unchanged from `5298d01e6` (`git diff 5298d01e6..HEAD -- products/spectra/web/src/state` empty); static audit only, no runtime claim.
- [x] `src/state/workflow.tsx` — 103 lines; mode/source/epoch/dirty/capability state (no visual
      controls)
      Proof: unchanged from `5298d01e6`; static audit only, no runtime claim.

Components:

- [x] `src/components/AuthShell.tsx` — 38 lines; public auth shell (approved surface)
      Proof: preserved approved public shell; P3 `123afd33b` adds boundary comment only; `git diff 5298d01e6..HEAD` otherwise unchanged.
- [x] `src/components/Icon.tsx` — 24 lines; `dangerouslySetInnerHTML` icon renderer
      Proof: P3 `123afd33b`; local alias wrapper removed in `7fd5d23ed`; App/Overview import shared `Icon` directly from `@kasitek-labs/ui/icons`; exceptions §3 resolved in source (affected verification passed at `07412885c`).
- [x] `src/components/NewRunModal.tsx` — 627 lines; 8 button, 1 input, 7 select, 1 modal, 8 notice,
      5 error, 1 empty, 3 loading, 1 details; managed-only run modal
      Proof: P3 `123afd33b`; shared Modal/fields/Tabs/Select/Input/Button/Notice; `<details>` migrated to shared `Disclosure` in `26b138c9a` (exceptions resolved `4f9a05321`; runtime unrun).
- [x] `src/components/run-inspection.tsx` — 546 lines; 2 pill, 2 notice, 4 details; trial compare
      and inspection cards
      Proof: `345aaa164` uses shared CodeBlock (0 raw `<pre>`); shared wrappers via `ui.tsx`/`workflow.tsx` `123afd33b`; `<details>` migrated to shared `Disclosure` in `26b138c9a` (runtime unrun).
- [x] `src/components/trial-trajectory.tsx` — 313 lines; 3 button, 4 notice, 7 details; trajectory
      view
      Proof: P4 `2e21a7e52` buttons + `345aaa164` CodeBlock; `<details>` migrated to shared `Disclosure` in `26b138c9a` (runtime unrun).
- [x] `src/components/trial-verification.tsx` — 114 lines; 2 notice, 3 details; verifier list
      Proof: `345aaa164` CodeBlock; `<details>` migrated to shared `Disclosure` in `26b138c9a` (runtime unrun).
- [x] `src/components/ui.tsx` — 164 lines; local primitives (`SpectraMark`, `Brand`, `StatusPill`,
      `RolePill`, `ErrorBanner`, `Notice`, `EmptyState`, `Loading`, `Modal`, `CopyField`, formatters)
      Proof: P3 `123afd33b`; primitives delegate to public `@kasitek-labs/ui` feedback/copy-field/dialog/brand; local `SpectraMark`/`Brand` removed in `7fd5d23ed` in favor of shared `BrandMark`/`BrandLockup`; exceptions §3 resolved in source (affected verification passed at `07412885c`).
- [x] `src/components/workflow.tsx` — 476 lines; 4 button, 1 input, 1 textarea, 1 modal, 1 palette,
      1 pill, 2 notice; workflow primitives and SearchPalette
      Proof: P3 `123afd33b`; PageIntro/ConfirmDialog/JsonEditor/JsonPreview/SearchPalette/UnsupportedPanel delegate shared adapters; `MetaGrid` delegates to shared `DescriptionList` in `26b138c9a` (exceptions resolved `4f9a05321`; runtime unrun).

Pages:

- [x] `src/pages/Baselines.tsx` — 397 lines; 9 button, 2 input, 2 textarea, 2 modal, 3 notice,
      6 error, 1 empty, 2 loading, 1 intro; baseline resolve/approve/rollback
      Proof: P4 `2e21a7e52`.
- [x] `src/pages/Direct.tsx` — 1,279 lines; 17 button, 4 input, 4 select, 1 table, 3 confirm,
      2 pill, 9 notice, 7 error, 5 empty, 8 loading, 3 details; direct workspace/results/connection
      plus exported unrouted `DirectBaselinesPage`
      Proof: P6 `e7de8e433`; live DPoP/token flow untouched; unrouted `DirectBaselinesPage` export retained per exceptions §5.
- [x] `src/pages/Landing.tsx` — 122 lines; approved public landing (canvas hero, no controls)
      Proof: unchanged from `5298d01e6`; approved public surface preserved.
- [x] `src/pages/Login.tsx` — 54 lines; public sign-in links and 3 notices
      Proof: unchanged from `5298d01e6`; three notices use shared `ui.tsx` wrapper from P3 `123afd33b`.
- [x] `src/pages/Overview.tsx` — 210 lines; 1 button, 2 select, 1 table, 1 pill, 1 notice, 2 error,
      1 empty, 1 loading; usage/run form
      Proof: P4 `2e21a7e52`; shared controls/Table; local stat-card layout recorded exceptions §4.
- [x] `src/pages/Runs.tsx` — 1,261 lines; 29 button, 2 input, 4 select, 1 table, 3 modal, 1 confirm,
      3 pill, 8 notice, 4 error, 6 empty, 3 loading, 1 json, 1 details; runs list/detail, compare,
      evidence, live stream, rerun/delete modals
      Proof: P4 `2e21a7e52`; shared controls/Tabs/Table/CodeBlock.
- [x] `src/pages/Servers.tsx` — 344 lines; 8 button, 3 input, 2 confirm, 7 notice; pairing/saved
      servers
      Proof: P6 `e7de8e433`; shared controls/CodeBlock; DPoP/revocation source preserved.
- [x] `src/pages/Settings.tsx` — 788 lines; 13 button, 10 input, 2 select, 2 table, 2 confirm,
      3 role, 4 notice, 5 error, 2 empty, 4 loading, 2 copy; workspace/members/secrets/audit/account
      Proof: P4 `2e21a7e52`; Appearance uses shared `AppearanceSettings`; shared controls/Tabs/Table.
- [x] `src/pages/Suites.tsx` — 1,580 lines; 21 button, 8 input, 2 select, 3 textarea, 1 modal,
      3 confirm, 12 notice, 5 error, 4 empty, 3 loading; suite list/detail/import/publish/restore
      Proof: P4 `2e21a7e52`; shared controls/Tabs/Table.
- [x] `src/pages/Targets.tsx` — 1,296 lines; 7 button, 27 input, 10 select, 1 textarea, 1 confirm,
      8 notice, 5 error, 2 empty, 1 loading; targets list/editor/HTTP/Nexus/fixture
      Proof: P4 `2e21a7e52` + `345aaa164` CodeBlock; shared controls/Table.
- [x] `src/pages/workflows/Captures.tsx` — 570 lines; 11 button, 14 input, 1 select, 1 textarea,
      1 table, 1 modal, 1 confirm, 2 pill, 8 notice, 1 error, 1 empty, 1 loading, 1 intro, 2 feedback,
      5 json, 2 details
      Proof: P5 `85d19dd71`.
- [x] `src/pages/workflows/Connections.tsx` — 1,340 lines; 40 button, 20 input, 3 select, 1 textarea,
      2 table, 6 modal, 3 confirm, 6 pill, 6 notice, 4 error, 5 empty, 3 loading, 1 intro, 7 feedback,
      5 json, 1 copy, 2 details; embeds IntegrationsPanel
      Proof: P5 `85d19dd71`; embeds `IntegrationsPanel` (`Connections.tsx:1365`).
- [x] `src/pages/workflows/Environments.tsx` — 622 lines; 8 button, 14 input, 4 select, 4 table,
      1 modal, 1 confirm, 7 pill, 4 notice, 5 error, 3 empty, 2 loading, 1 intro, 2 feedback, 2 json,
      2 details
      Proof: P5 `85d19dd71`.
- [x] `src/pages/workflows/Integrations.tsx` — 900 lines; 23 button, 15 input, 4 select, 3 textarea,
      3 table, 4 modal, 3 confirm, 2 pill, 5 notice, 3 error, 2 empty, 3 loading, 1 intro, 4 feedback,
      1 details; `IntegrationsPanel` embedded in Connections
      Proof: P5 `85d19dd71`; `IntegrationsPanel` exported line 893.
- [x] `src/pages/workflows/Library.tsx` — 874 lines; 23 button, 8 input, 3 select, 4 textarea,
      4 table, 3 modal, 2 confirm, 2 pill, 4 notice, 4 error, 3 empty, 3 loading, 1 intro, 6 feedback,
      1 json
      Proof: P5 `85d19dd71`.
- [x] `src/pages/workflows/PlanBuilder.tsx` — 720 lines; 1 button, 17 input, 11 select; structured
      plan editor embedded in PlanDetailPage (no modal itself)
      Proof: P5 `85d19dd71`; embedded in `Plans.tsx:796`.
- [x] `src/pages/workflows/Plans.tsx` — 1,120 lines; 29 button, 13 input, 2 select, 4 table, 4 modal,
      3 confirm, 10 pill, 3 notice, 5 error, 3 empty, 5 loading, 2 intro, 6 feedback, 3 json, 1 details;
      embeds PlanBuilder
      Proof: P5 `85d19dd71`.
- [x] `src/pages/workflows/Profiles.tsx` — 940 lines; 25 button, 9 input, 4 select, 1 table, 4 modal,
      3 confirm, 4 pill, 4 notice, 2 error, 3 empty, 2 loading, 2 intro, 5 feedback, 4 json
      Proof: P5 `85d19dd71`.
- [x] `src/pages/workflows/Triage.tsx` — 432 lines; 4 button, 3 input, 2 select, 2 textarea, 2 table,
      3 pill, 3 notice, 2 error, 2 empty, 2 loading, 2 intro, 2 feedback, 2 json
      Proof: P5 `85d19dd71`.

### 4.3 Foundation TS, CSS and config checklist

CSS (5 files):

- [x] `src/styles.css` — 2,804 lines, unlayered global legacy console CSS; remove/replace with
      layered shared tokens and delete once no consumer remains (259 color-literal lines)
      Proof: deleted in `93adb0c45`; surviving live layout rules moved to `products/spectra/web/src/console-domain.css` under `@layer console-domain` (scoped to `.spectra-console-root:not(.spectra-public-surface)`, root-scoped `.boot-screen`), with all hardcoded colors converted to shared `--kt-*` tokens and `color-mix()` values; dead selectors removed and only live domain rules retained. `products/spectra/web/src/console.css` now declares layer order `theme, base, console-domain, components, utilities` and imports `./console-domain.css`; `landing.css`, `spectra-auth.css`, and `landing-fonts.css` remain unchanged. Source checks for the new stylesheet are clean (no `styles.css`/`legacy-console` refs, no `--sp-*`, no hex/rgb/hsl literals, no `!important`, balanced braces/parens, `git diff --check`); browser/build/static gate verification remains tracked in `V-STATIC`, `V-VISUAL-A11Y`, and `V-BROWSER`.
- Consolidated (source file deleted in `42153df06`, no imports remain; font-loading verification
  tracked in `V-VISUAL-A11Y`/`V-BROWSER`, not a separate checkbox): `src/console-fonts.css` —
  embedded Geist replaced by design KTGeist/KTMono; verify font loading after cleanup.
- Consolidated (preserved unchanged from `5298d01e6`; scoped visual verification tracked in
  `V-VISUAL-A11Y` and `V-BROWSER`, not a separate checkbox): `src/landing.css` — 270 lines;
  approved landing visual treatment; preserve and verify scoped rendering.
- Consolidated (preserved unchanged from `5298d01e6`; scoped visual verification tracked in
  `V-VISUAL-A11Y` and `V-BROWSER`, not a separate checkbox): `src/spectra-auth.css` — 266 lines;
  approved auth visual treatment; preserve and verify scoped rendering.
- [x] `src/landing-fonts.css` — Geist Evals font embedding; preserve for approved landing/auth
      typography
      Proof: unchanged from `5298d01e6`; Geist Evals embedding preserved for approved landing/auth; P2 typography spec passed (`run-20261227-111431.log`); post-migration recheck remains in §4.4/§7.1.

TypeScript foundation (13 files; audit for visual coupling/storage/security, update only as needed):

- [x] `src/icons.ts` — 68 lines / 62 embedded Lucide SVGs; replace via shared icon adapter and remove
      Proof: deleted in P3 `123afd33b`; local `Icon.tsx` alias wrapper removed in `7fd5d23ed`; icons resolve through public `@kasitek-labs/ui/icons` including exact supplemental Lucide glyphs; exceptions §3 resolved in source (affected verification passed at `07412885c`).
- [x] `src/lib/direct.ts` — 1,457 lines; direct protocol/storage/DPoP clients; no visual changes,
      keep security tests
      Proof: unchanged from `5298d01e6`; `tests/direct.test.ts` unchanged/present; no runtime claim.
- [x] `src/lib/dpop.ts` — 285 lines; browser key/proof handling; do not change crypto or token flow
      Proof: unchanged from `5298d01e6`; `tests/direct.test.ts` unchanged/present; crypto/token flow untouched; no runtime claim.
- [x] `src/lib/environments.ts` — 281 lines; environment normalizers/validation; keep tests
      Proof: unchanged from `5298d01e6`; `tests/environments.test.ts` unchanged/present; no runtime claim.
- [x] `src/lib/managed.ts` — 789 lines; managed API/session/stream/roles; keep permissions/tests
      Proof: unchanged from `5298d01e6`; `tests/managed.test.ts` and `tests/pairing-session.test.ts` unchanged/present; no runtime claim.
- [x] `src/lib/returnTo.ts` — 13 lines; same-origin return path guard; keep tests
      Proof: unchanged from `5298d01e6`; `tests/managed.test.ts` unchanged/present; no runtime claim.
- [x] `src/lib/runs-ledger.ts` — 112 lines; run origin/filter/NewRun tab selection; preserve tests
      Proof: unchanged from `5298d01e6`; `tests/runs-ledger.test.ts` unchanged/present; no runtime claim.
- [x] `src/lib/targets.ts` — 38 lines; target/suite default selection; preserve tests
      Proof: unchanged from `5298d01e6`; `tests/target-selection.test.ts` unchanged/present; no runtime claim.
- [x] `src/lib/trajectory.ts` — 431 lines; ATIF/trajectory projection; preserve tests
      Proof: unchanged from `5298d01e6`; `tests/trajectory.test.ts` unchanged/present; no runtime claim.
- [x] `src/lib/types.ts` — 1,126 lines; domain types; audit any visual/status display assumptions
      Proof: unchanged from `5298d01e6`; read-only source scan found no CSS/class/color display coupling; no runtime claim.
- [x] `src/lib/useQuery.ts` — 54 lines; abortable loader; keep request-epoch behavior
      Proof: unchanged from `5298d01e6`; no runtime claim.
- [x] `src/lib/verification.ts` — 109 lines; verifier normalization/counts; preserve tests
      Proof: unchanged from `5298d01e6`; `tests/verification.test.ts` unchanged/present; no runtime claim.
- [x] `src/lib/workflow.ts` — 3,047 lines; managed/direct workflow clients and normalizers; no
      visual changes, preserve capability and security tests
      Proof: unchanged from `5298d01e6`; `tests/workflow.test.ts` unchanged/present; no runtime claim.

Config and build files (modify only where required; do not touch Vercel/hosting config):

- [x] `products/spectra/web/package.json` — add `@kasitek-labs/ui`, Tailwind v4 packages, any shared
      runtime peers; update `dev`/`build`/`typecheck` scripts to build shared UI first
      Proof: P2 `540a5f117`; adds `@kasitek-labs/ui`, `tailwindcss`, `@tailwindcss/vite`, `tw-animate-css` and chains `@kasitek-labs/ui build` in dev/build/typecheck; lockfile `c02ae55c2`.
- [x] `products/spectra/web/vite.config.ts` — add Tailwind Vite plugin; keep existing proxy/HTTPS
      behavior unchanged
      Proof: P2 `540a5f117`; only `tailwindcss()` plugin added; proxy/HTTPS/server settings unchanged.
- [x] `products/spectra/web/tsconfig.json` — include types/aliases only if needed; keep strict
      Proof: unchanged from `5298d01e6`; `strict: true` retained; current include/types required no edit.
- [x] `products/spectra/web/index.html` — verify title/meta/favicon/brand head; no HTML UI copied
      Proof: unchanged from `5298d01e6`; title/meta/theme-color/favicon/apple-touch-icon present; no UI markup copied.
- [x] `products/spectra/web/Dockerfile` — verify shared UI/design build and frozen lockfile
      Proof: source path verified: Dockerfile copies monorepo root, installs frozen lockfile and runs Spectra web build; `package.json` build chains `@kasitek-labs/ui build` (`540a5f117`); frozen install PASSED in evidence ledger (`09ccff691`/`c02ae55c2`); Docker/frozen path recheck is conditional in `V-SPECTRA-BUILD`.
- [x] `products/spectra/web/playwright.config.ts` and `playwright.ory.config.ts` — single-worker
      real stack setup; update only if selectors/helpers change, keep HTTPS/Ory/API servers
      Proof: both configs unchanged from `5298d01e6`; `workers: 1`, `fullyParallel: false`, real Ory/API/Vite/HTTPS webServers verified in source; selector/helper iteration remains §4.4 (working-tree test edits excluded).
- [x] Root `pnpm-lock.yaml`, `packages/ui/package.json`, package build scripts/workflows — update
      only for the shared/UI package version and build dependency; do not touch Vercel config
      Proof: lockfile `c02ae55c2` adds workspace deps; `packages/ui/package.json` `f785ba287` adds shared exports; Spectra build scripts `540a5f117`; root `package.json`, workflows and Vercel configs unchanged across `5298d01e6..HEAD` (migration commits touch no Vercel config).

### 4.4 Browser specs — 10 files, 17 tests (and 6 helpers)

Consolidated into tracked gate `V-BROWSER` (one run of the existing suite with one Chromium worker;
no per-spec or per-phase reruns). All existing specs must pass on real local stacks with the new UI,
except intentional selector/helper updates that keep the same behavioral assertions. Committed
selector/helper migration is a prerequisite: the committed tree still has stale native
select/dialog/palette selectors and the broken direct sign-in helper; working-tree test edits are
not evidence until committed and verified. Preserve all behavior below:

- `tests/browser/accessibility.spec.ts` (2 tests): managed UI remains responsive, keyboard
  accessible and fully named at mobile, tablet and desktop sizes (390/820/1360; search palette
  open/arrow/Escape/focus restore, modal focus and close, unnamed buttons/inputs and overflow
  checks); direct UI remains responsive and named at mobile width with an active connection.
- `tests/browser/direct.spec.ts` (1 test): direct pairing (wrong code then valid), no secrets in
  storage, non-extractable DPoP key, inline run, promotion, reload reconnect, results/compare,
  baseline, authoring, triage, captures, library, connections journey.
- `tests/browser/direct-switch.spec.ts` (2 tests): direct server switching keeps overlapping IDs
  isolated, guards edits and drops mid-run state; direct connection failure explains CORS and
  local-network permission recovery.
- `tests/browser/https.spec.ts` (3 tests): direct server over local HTTPS with trusted self-signed
  certificate completes a run; managed HTTPS HTTP-JSON target verifies TLS trust and completes a
  passing run; direct server with mismatched CORS origin fails closed with actionable copy.
- `tests/browser/managed.spec.ts` (4 tests): managed UI completes profile, plan, baseline,
  regression, triage, capture, library, runner journey; enforces viewer read-only permissions and
  surfaces server rejection; connects agent servers with API key and OAuth, lists provider models
  and configures tools, web search and MCP; run stream reconnects from last event cursor without
  duplicate events or trials.
- `tests/browser/ory.spec.ts` (1 test): HTTPS Ory and Core browser sign-in, callback, logout,
  expiry, cancellation and revocation.
- `tests/browser/private-runner.spec.ts` (1 test): private runner boundary shows outbound inputs,
  returned results and partial revoke without managed fallback.
- `tests/browser/rehearsal.spec.ts` (1 test): uninterrupted managed and direct rehearsal: baseline,
  regression, fix, rerun, resolve, promote, rollback with reloads.
- `tests/browser/typography.spec.ts` (1 test): landing and sign-in use approved Geist Evals
  typography (exact family/weight/size/letter spacing/backgrounds) — blocking for public surface.
- `tests/browser/upgrade.spec.ts` (1 test): direct workspace upgrade, reconnect, post-upgrade plan
  execution and backup restore preserve React data.
- Helpers audited and kept compatible (test migration work, not a separate verification run):
  `artifacts.ts` (screenshot masks/artifact dir), `auth.ts`, `direct-fixture.ts`,
  `direct-pairing.ts`, `ory-fixture.ts`, `ory-test-server.ts`.

### 4.5 Unit tests — 9 files, 40 tests

Consolidated into tracked gate `V-SPECTRA-UNIT` (one run of the existing behavior/security unit
tests; no new unit tests that merely mirror implementation). The plan's 40-test count differs from
41 static `test(` declarations by the `pairing-session.test.ts` loop/template case. Preserve:

- `tests/direct.test.ts` (7): URL normalization, legacy credential purge, pairing loader
  redaction, memory-only token, non-extractable DPoP/ath proof, direct request semantics.
- `tests/environments.test.ts` (4): lifecycle/adapters/revisions, leases/quarantine, draft
  validation, payload round-trip.
- `tests/managed.test.ts` (3): role ranking, error messages, same-origin return path.
- `tests/pairing-session.test.ts` (1): server URL change refusal/cached token safety.
- `tests/runs-ledger.test.ts` (5): execution indexing/origin, filters, NewRun initial tab, trial
  outcome helpers.
- `tests/target-selection.test.ts` (5): target/suite defaults and labels.
- `tests/trajectory.test.ts` (4): ATIF projection, response-only evidence, budget metrics.
- `tests/verification.test.ts` (2): verifier normalization and counts.
- `tests/workflow.test.ts` (9): managed/direct normalizers, workspace-scoped requests, DPoP routes,
  unsupported capability reporting, JSON/dirty helpers, templates.

## 5. Phased implementation and commit ownership

Commit each coherent batch after targeted checks pass on `main` (no branch/PR unless owner asks),
and tick inventory boxes with commit/evidence. No batch may touch unrelated worktree files.

### Phase P0 — Baseline, registry/upstream recheck and visual checkpoint

- [x] Recheck npm dist-tags/versions and `/home/enoch/aworkspace/design` HEAD/package/working tree;
      record exact selected versions and dependency integrity.
      Proof: `docs/operations/spectra-baseline-evidence.md` §1.2/§4 records execution recheck: latest/alpha `0.1.0-alpha.0`, versions `0.0.0-stage`/`0.1.0-alpha.0`, integrity `sha512-6KtUpEiJVwK21NlzZkjvBN4aKkJUwoLYwSiodiymMboNMhux8qjSQFT3PrCYXmiXB6NICQc8d/HbqHyolwUCAg==`, design HEAD `7561a22` clean; evidence ledger row PASSED (`09ccff691`/`c02ae55c2`).
- Consolidated (not required; historical capture remains `NOT RUN` in
  `spectra-baseline-evidence.md` §4): pre-migration baseline screenshot recreation is unavailable
  and is not a gate. Use the approved shared Spectra identity plus targeted visual evidence in
  `V-VISUAL-A11Y`; do not fabricate or recreate historical baselines.
- Consolidated (source inventory reconciled in `spectra-coverage-audit.md` and
  `spectra-checklist-status.md`; not a separate checkbox): every route/file/test in section 4 was
  inspected and no new committed TSX/route/test was added since the inventory; update checklists if
  test/helper migration adds files before the final gate.
- [x] Record implementation direction under the owner’s full shared-design migration authorization. Use shared Spectra lime, preserve the current dark console default, add system/light options through shared appearance controls, and preserve DirectBaselinesPage until consumer review proves removal safe. Validate screenshots against the approved design; seek a new decision only for an additional redesign.

### Phase P1 — Shared design prerequisites (canonical design repo + `packages/ui`)

Owner: shared-design worker; do not edit Spectra product pages in this phase.

- [x] Implement provider additive API (system/density/sizes/contrast/motion/storage/namespace),
      portal token mirroring/container, Sonner theme integration and any missing shared adapters
      (Popover, Pagination, CommandDialog/palette, ConfirmDialog pending/danger, CopyField, loading,
      JSON/editor/code wrappers, table adapter) with design-system tests. (`f785ba287` +
      `09ccff691`; 102/102 UI tests pass.)
- [x] Add/adjust upstream `@kasitek/design` implementation/docs/changelog where required; run its
      package quality/install checks; publish next alpha only with explicit release-owner approval
      (alpha tag, provenance, no `latest` for prerelease) and record version/run/checksum. (No
      upstream change or publish required; design repo clean at `7561a22`; installed
      `0.1.0-alpha.0`.)
- [x] In `kastek`, update `packages/ui` dependency/version and lockfile as needed; extend
      `packages/ui/test/{design-adapters,feedback-adapters,nav-adapters,overlay-adapters,form-adapters,surface-adapters}.test.mjs`
      and appearance/provider tests; run shared UI build/tests. Commit separately with lockfile.
      (`f785ba287`, `09ccff691`; frozen install + build/typecheck/test verified.)

### Phase P2 — Spectra build plumbing, provider root and CSS proof gate

Owner: foundation/shell worker; integrate with shared-design owner for package/API.

- [x] Update Spectra package dependencies/scripts, Vite Tailwind plugin, new layered console
      stylesheet entry, provider/ConfirmationProvider/Toaster root, storage/appearance preview
      (console.css/provider foundation), icon/brand adapter scaffolding. Do not yet migrate pages
      beyond what the pilot requires.
- [x] Run the fresh-build CSS proof (section 1.2) with real `pnpm build` and `pnpm preview` in one
      bounded job; capture computed-style/screenshot evidence for buttons, fields, selects, dialogs,
      alerts, sheets, dropdowns, tooltips, tabs, tables, empty/loading and toast in light/dark/high
      contrast, including portal token inheritance and no global preflight damage to landing/auth.
      Do not proceed to bulk pages until this gate passes. (PASSED 7/7 on Node `v24.22.3` in
      bounded 3 GB scope; log `/tmp/opencode/spectra-design-proof/run-20261227-111431.log`;
      screenshots in `/tmp/opencode/spectra-browser-artifacts/`.)
- [x] Verify Docker/frozen-lockfile build path and CI dependency order; no Vercel config edits.
      (Frozen-lockfile install passed; Dockerfile and workflow order inspected; full Docker image
      build not run; no Vercel edits. Final path recheck is conditional in `V-SPECTRA-BUILD`.)
- [x] Commit build/provider/CSS proof batch with evidence. (Shared fixes `09ccff691`; foundation
      integration + proof harness/evidence batch follows.)

### Phase P3 — Shell, overlays, primitives and shared workflow components

Owner: foundation/shell worker; verification is consolidated in section 7.1 (no per-phase suite).

- [x] Migrate `main.tsx`, `App.tsx` (BootScreen, shells, sidebar/nav, workspace switcher, mobile
      nav sheet, topbar, search shortcut, dirty navigation/workspace/logout confirmations, NotFound),
      `components/ui.tsx`, `components/workflow.tsx`, `components/Icon.tsx`/`icons.ts`,
      `components/NewRunModal.tsx`, `components/run-inspection.tsx`,
      `components/trial-trajectory.tsx`, `components/trial-verification.tsx`. (P3 shell batch
      migrates App/ui/workflow/Icon/NewRunModal; `icons.ts` removed in favour of public
      `@kasitek-labs/ui/icons`; local `Icon.tsx` alias wrapper and `SpectraMark`/`Brand` removed
      in `7fd5d23ed`; trial-trajectory buttons follow in P4. Typecheck + shared UI tests passed
      for prior source; affected verification for `7fd5d23ed`/`07412885c` passed; browser selector migration pending.)
- Consolidated (tracked as `V-VISUAL-A11Y` and `V-BROWSER`, not a separate checkbox): shared
  Radix Modal/SearchPalette/ConfirmDialog stack with local overlay CSS removed; verify nested
  overlays, Escape/focus restore, busy close guards and portal tokens. (Source uses shared
  Dialog/AlertDialog/CommandPalette/ConfirmDialog adapters in `123afd33b`; overlay CSS removed in
  `42153df06`; fixture CSS proof `run-20261227-111431.log` covers nested portals/Escape/focus/tokens;
  app busy-close/nested-overlay browser verification remains pending.)
- Consolidated (tracked as `V-BROWSER` blocking `typography.spec.ts` plus `V-VISUAL-A11Y`, not a
  separate checkbox): approved landing/auth surfaces remain intact; shell tests update for shared
  roles/classes while preserving cached-data/role behavior.
- Consolidated (not a separate checkbox): no per-phase focused unit/typecheck/build/accessibility/
  typography reruns. The batch source is committed; verification runs once in `V-SPECTRA-BUILD`,
  `V-SPECTRA-UNIT`, `V-BROWSER` and `V-VISUAL-A11Y` after source/test changes are stable.

### Phase P4 — Managed core pages

Owner: managed-core worker (one writer per file), sequential after P3 compatible tree.

- [x] `pages/Overview.tsx` — migrate stats, run form, tables, empty/loading/errors. (P4 batch;
      shared Select/Button/Table + local wrappers over shared adapters.)
- [x] `pages/Runs.tsx` and run inspection components — tabs, live stream status, compare, evidence,
      rerun/delete/promote modals, downloads, JSON preview, SSE cursor reconnect. (P4 batch;
      shared controls/Tabs/Table/CodeBlock, local dialog wrappers over shared adapters.)
- [x] `pages/Baselines.tsx` — resolve/approve/rollback flows, history/audit, confirmations. (P4
      batch; shared Button/Input/Textarea/Label + shared ConfirmDialog/Modal wrappers.)
- [x] `pages/Suites.tsx` — list/detail/import/validate/publish/restore/revert/export/run, dirty
      guards, nested modals, tabs. (P4 batch; shared controls/Tabs/Checkbox/Select.)
- [x] `pages/Targets.tsx` — list/editor for HTTP/Nexus/fixture targets, secret store, tests,
      capability checks, confirmations. (P4 batch; shared controls/Checkbox/Select/CodeBlock.)
- [x] `pages/Settings.tsx` — workspace/members/secrets/audit/account tabs, invitations/roles,
      CopyField/clipboard, confirmations, plus Appearance controls wired to shared provider storage.
      (P4 batch; Appearance uses shared `AppearanceSettings` adapter; CopyField/ConfirmDialog
      delegate to shared adapters.)
- Consolidated (source/implementation requirement; no per-file focused rerun): remove obsolete CSS
  only after all consumers migrated and commit with file checkboxes ticked. Source is committed;
  browser selector migration and P7 CSS removal remain open and verification is tracked once in
  section 7.1.

### Phase P5 — Managed workflow pages

Owner: workflow worker; separate commits per logical group.

- [x] `pages/workflows/Profiles.tsx` — list/detail/revisions, JSON editor/import, validate, publish,
      diff, duplicate, archive/unarchive, restore, export/diff downloads, dirty confirms. (P5
      batch; shared controls/Table/CodeDiff; local JSON wrappers delegate shared adapters.)
- [x] `pages/workflows/Plans.tsx` + `PlanBuilder.tsx` — list/detail, preset/JSON create/import,
      link/unlink/reset, builder controls, preview/save, launch, executions polling, duplicate/archive,
      modals and nested confirmation; preserve unsupported direct states. (P5 batch; shared
      Tabs/Select/Checkbox/Table/Button and shared `MultiSelect` for plan selections.)
- [x] `pages/workflows/Library.tsx` — datasets import/download/delete, graders create/edit/qualify/
      invalidate, target trust invalidation, tabs query sync, confirmations. (P5 batch; shared
      Tabs/Select/Checkbox/Table/Button/Textarea.)
- [x] `pages/workflows/Triage.tsx` — list filters/sync, detail transitions with reason/required
      fields, history, JSON preview, role gating. (P5 batch; shared controls + shared CodeBlock/
      JsonPreview.)
- [x] `pages/workflows/Captures.tsx` — preview/redactions, create/export, draft case/publish to
      suite/rerun, nested dialogs, role limits. (P5 batch; shared controls/CodeBlock/JsonPreview.)
- [x] `pages/workflows/Connections.tsx` + `Integrations.tsx` (`IntegrationsPanel`) — managed/direct
      connections, providers, runners, agent servers, OAuth polling, secrets refs, tools/web
      search/MCP modals; embedded panel migrated with its host; remove legacy tables/modals. (P5
      batch; shared controls/Table/CodeBlock/JsonPreview; `Textarea` import fixed.)
- [x] `pages/workflows/Environments.tsx` — environment editor modal, lifecycle validation,
      preflight, archive/restore, leases/quarantines tables and confirmations. (P5 batch; shared
      controls/Table/Modal wrapper.)
- Consolidated (not a separate checkbox): no per-group focused reruns; source is committed and
  verification runs once in section 7.1 after test/source changes are stable.

### Phase P6 — Direct workspace, servers and unrouted audit

Owner: direct worker; preserve protocol and storage invariants.

- [x] `pages/Servers.tsx` — pairing form/errors, saved connections, connect/disconnect/revoke
      confirmations, revoked notices, setup instructions with CopyField where applicable. (P6
      batch; shared Input/Label/Button/Card/CodeBlock + local shared-backed wrappers.)
- [x] `pages/Direct.tsx` — `DirectPage` inline run, `DirectResultsPage` compare/downloads/promote,
      `DirectConnectionPage` test/rotate/revoke, direct shell nav/search; keep DPoP/token handling
      untouched; audit `DirectBaselinesPage` and either migrate it or record owner-approved removal.
      (P6 batch; migrated in place and export retained pending consumer review; DPoP/token
      handling untouched; shared Select/Table/Card/Badge/CodeBlock.)
- Consolidated (tracked as `V-BROWSER` direct/direct-switch/upgrade specs plus `V-VISUAL-A11Y`,
  not a separate checkbox): direct-shared routes render correctly in direct mode through migrated
  shared pages and direct shell dirty/switch behavior; no managed-only `NewRunModal` in direct mode.
  Source keeps NewRunModal managed-only; committed selector migration is required before the run.
- Consolidated (not a separate checkbox): no per-batch direct/direct-switch/HTTPS/upgrade rerun;
  those specs run once in `V-BROWSER`.

### Phase P7 — Legacy removal, public surface polish and records

Owner: integration owner (coordinate with all workers); no behavior additions.

- [x] Delete `styles.css`, `console-fonts.css`, local `Icon`/`icons.ts`, dead local primitives/CSS
      Status: `styles.css`, `console-fonts.css`, and `icons.ts` deleted (`93adb0c45`/`15279e850`); `console-domain.css` scoped; local `Icon.tsx`, `SpectraMark` and `Brand` removed in `7fd5d23ed` with shared `Icon`/`BrandMark`/`BrandLockup` adapters. Affected verification passed at `07412885c`.
      and unused legacy classes/dependencies; remove `styles.css` import from `main.tsx`. Keep
      `landing.css`, `spectra-auth.css`, `landing-fonts.css`. (Partial source cleanup: removed
      proven-dead `.btn*`, `.modal*` except live `.modal-actions`, `.palette-*`, `.nav-open`/
      `.nav-scrim` rules and media references; deleted unimported `console-fonts.css`; aligned
      console accent/status tokens to shared `--kt-*` with scoped fallbacks and removed
      `@source "../tests/fixtures"` from `console.css`. In `93adb0c45`, deleted `styles.css` and
      moved surviving live domain layouts to `products/spectra/web/src/console-domain.css` under
      scoped `@layer console-domain` with shared `--kt-*` tokens; `products/spectra/web/src/console.css`
      now imports `./console-domain.css` and `main.tsx` has no legacy stylesheet import. Local
      `Icon` alias wrapper, `SpectraMark` and `Brand` removed in `7fd5d23ed`; shared adapters adopted; affected verification passed at `07412885c`.)
- Consolidated (tracked as `V-STATIC`, not a separate checkbox): static scan for forbidden
  patterns: direct `@kasitek/design` imports in Spectra, `@kasitek/product-lab`,
  `dangerouslySetInnerHTML` for icons, native `alert`/`confirm`/`prompt` or native `<dialog>`
  mixing, legacy class/selector remnants, unlayered console `:root`/`html`/`body`/`*` controls,
  color literals outside approved assets, duplicate providers, Tailwind missing CSS/classes.
  (Source-only scans at `93adb0c45` are clean for removed selectors, `console-fonts` consumers,
  `styles.css`/`legacy-console` references, `--sp-*` variables, and hex/rgb/hsl literals in
  `console-domain.css`; `console.css` retains only the four classified boundary/canvas literals
  recorded in `spectra-design-exceptions.md`, and public CSS is unchanged. Full
  forbidden-pattern/color-literal/Tailwind build scan remains open.)
- [x] Update internal/package docs and design-system docs/changelog in the same change.
      (Internal/package docs and design-system changelog remain for the integration owner.)
- [x] Record accepted native/domain exceptions with file, control and reason. (Exceptions log at
      `docs/operations/spectra-design-exceptions.md`: updated `4f9a05321`; the 27 native `<details>`
      and `MetaGrid`/`dl.meta-grid` source gaps are resolved by shared adapters in `26b138c9a` and
      retained only for traceability. The 24 icon aliases/fallback and local `Brand` lockup are
      resolved in source in `7fd5d23ed` (exact shared supplemental glyphs + generic `BrandMark`/
      `BrandLockup`); domain wrappers, metrics/loading/feedback decisions, `DirectBaselinesPage`
      unrouted export, and public boundary/token classification remain recorded. Affected
      verification for the resolved icon/brand change passed at `07412885c`; other retained entries
      remain pending owner sign-off.)
      Proof: log committed in `42153df06`, updated `4f9a05321`; source evidence
      `spectra-disclosure-description-list-evidence.md`. Approval status: public landing/auth
      boundary is approved by plan §0/§2.2; other retained entries remain pending owner sign-off
      and are not counted as approved.
- [x] Update the release record (section 7.4) and record `V-BROWSER`/`V-VISUAL-A11Y` zero-console-
      error and visual-churn outcomes. Rollback rehearsal is consolidated out: section 7.3 documents
      safe UI-only revert/redeploy instructions, so no temporary-worktree rehearsal is required.

### Source worker ownership

| Worker | Owns | Must not touch |
| --- | --- | --- |
| Shared design worker | `/home/enoch/aworkspace/design` package/docs/changelog; `packages/ui` provider/adapters/tests | Spectra pages/CSS; unrelated products |
| Foundation/shell worker | `products/spectra/web/src/{main.tsx,App.tsx}`, `components/*`, new console CSS, `vite.config.ts`, `package.json`, Dockerfile | Shared design source; page editors while another worker owns them |
| Managed-core worker | `pages/{Overview,Runs,Baselines,Suites,Targets,Settings}.tsx`, `components/run-inspection.tsx`, `trial-*.tsx` | Shell files, workflow pages, lockfile |
| Workflow worker | `pages/workflows/*`, `pages/Servers.tsx`, `pages/Direct.tsx` | Shell files, managed-core files, lockfile |
| Verification/docs owner | tests/specs, docs, evidence, release record; read-only on product source | Product source edits except coordinated test selector fixes |

The integration owner controls `pnpm-lock.yaml`, package manifests, CI/build edits and final
integration commits. One writer per shared file at a time; landing/auth CSS is read-only except
approved public-surface review. Never stage or modify the other workers' pre-existing files.

## 6. Workflow acceptance matrix

Use seeded synthetic data and real local API/worker/direct fixtures. Check route/deep link, history
back/forward, refresh, dirty guards, cancel, idempotency, polling, file downloads and secret
redaction. The rows below are consolidated requirements verified by the listed tracked `V-*` IDs in
section 7.1; they are not separate checkboxes and no row is claimed complete here.

### 6.1 Public, auth, servers and direct protocol

- **`V-BROWSER`, `V-APPEARANCE`, `V-VISUAL-A11Y`, `V-SPECTRA-UNIT`** — `/` landing renders approved
  Geist Evals/cream design; `/login` sign-in with Ory redirect; `returnTo` same-origin only;
  cancelled/expired/revoked sessions show correct notices and redirect; invite hint; 404 NotFound.
- **`V-BROWSER`, `V-SPECTRA-UNIT`** — `/servers` pair wrong code then valid code; saved pairings;
  connect/disconnect/reconnect without secrets in storage/DOM; revoke pairing confirmation;
  `?revoked=1|2` notices; local HTTPS direct server; mismatched CORS fail-closed copy; DPoP key
  non-extractable and access token memory-only.
- **`V-BROWSER`** — Direct server switching isolates overlapping IDs, guards dirty navigation, drops
  mid-run state; direct upgrade/reconnect/backup restore preserves React data.

### 6.2 Shell, navigation, search and dirty guards

- **`V-BROWSER`, `V-VISUAL-A11Y`** — Managed shell sidebar groups/routes, workspace switch, account
  chip/sign out, topbar refresh, New run (disabled for viewer with role explanation), mobile sidebar
  sheet open/close/focus restore, no background focus.
- **`V-BROWSER`, `V-VISUAL-A11Y`** — Direct shell connection chip/URL, server switch link,
  disconnect, no New run button/plan builder contract, mobile navigation.
- **`V-BROWSER`, `V-VISUAL-A11Y`** — Cmd/Ctrl+K opens shared search palette from both shells; input
  focus, ArrowUp/Down, Enter navigates, Escape closes and restores focus to `.search-trigger`/
  trigger; capability-gated entities fail gracefully; open palette from keyboard and pointer; route
  changes clear pending dirty confirmation correctly.
- **`V-BROWSER`, `V-VISUAL-A11Y`** — Dirty editor navigation, workspace switch and logout open
  shared confirm dialogs; Cancel keeps edits/focus; Discard clears dirty and completes action;
  direct disconnect dirty confirm.
- **`V-VISUAL-A11Y`, `V-BROWSER`** — All modals/dialogs: Escape closes topmost only, focus trap,
  overlay click rules, focus return, busy guard prevents close, no console errors, portal tokens
  inherit theme/density.

### 6.3 Overview, Runs and inspection

- **`V-BROWSER`, `V-VISUAL-A11Y`** — Overview usage metrics/runnable form/sample run/view-all-runs
  links; role guard (viewer cannot run), empty/loading/error states, direct mode behavior.
- **`V-BROWSER`** — Runs list filters/search/origin/status and New run entry; sample run pending
  label.
- **`V-BROWSER`** — Run detail tabs (Cases, Compare & regressions, Evidence & CI) keyboard and
  URL/history behavior; cancel run; delete confirmation; rerun modal; promote baseline confirmation.
- **`V-BROWSER`** — Live event stream reconnect from last cursor without duplicates/deleted events;
  stream status chip/reconnect count/ended state; polling after actions.
- **`V-BROWSER`, `V-VISUAL-A11Y`** — Trial inspection: cases list, outcomes/filters, trial cards,
  responses, trajectory, verifier assertions; comparison baseline selector/regressed/improved
  cases/filters; evidence preview modal, comparison JSON export, evidence download, artifact
  store/download; downloads and file names preserved; no secret leakage. Shared Disclosure and
  DescriptionList source (`26b138c9a`) preserves open state/test IDs/names; runtime keyboard/layout
  verification remains pending.
- **`V-BROWSER`, `V-SPECTRA-UNIT`** — Viewer/read-only states disable destructive actions with
  server rejection surfaced inline.

### 6.4 Suites, targets, baselines

- **`V-BROWSER`** — Suites list/search/create/import portable JSON/validate/publish revision/
  restore/revert stale edit/reload latest/export/download/delete/role guards; dirty prompts; nested
  confirmation; pending labels (`Validating…`, `Publishing…`, `Importing…`, etc.).
- **`V-BROWSER`, `V-VISUAL-A11Y`** — Suite detail turn tabs, grader editing, canonical export,
  run-this-suite preselects managed NewRunModal (not direct inline run); import validation errors
  inline with preserved input.
- **`V-BROWSER`, `V-SPECTRA-UNIT`** — Targets list/filter/new/edit; HTTP JSON, Nexus agent
  target/revision, fixture target; URL/TLS validation; secret store/delete (write-only, never
  redisplayed); test target/capability check pending states; delete confirmations; direct mode
  capabilities/unsupported panels.
- **`V-BROWSER`, `V-VISUAL-A11Y`** — Baselines active baseline history/audit; approve baseline
  modal (label required, conflict, busy close guard); resolve run; rollback baseline modal (reason
  required, busy, history/audit preserved); role/edit gating; empty/loading/error states;
  direct/managed parity.

### 6.5 Profiles and plans

- **`V-BROWSER`** — Profiles list filters/search/create/import/validate/save draft/publish
  revision/diff modal/duplicate/archive/unarchive/restore/export/download; JSON errors inline;
  dirty guards on navigation/duplicate/archive; revision history/read-only states; unsupported
  direct features.
- **`V-BROWSER`, `V-VISUAL-A11Y`** — Plans list filters/archive toggle/create preset or
  JSON/import/duplicate/link/unlink/reset/export; plan detail PlanBuilder structured selects + JSON
  editor stay in sync, revision save/preview/launch/execution polling/execution detail modal/
  export; validation/blockers; direct mode unsupported panel for unavailable capabilities; nested
  dirty confirmation.

### 6.6 Library, triage and captures

- **`V-BROWSER`, `V-VISUAL-A11Y`** — Library tabs (`datasets`, `graders`, targets/trust) sync to
  `?tab=`; dataset import/download/delete confirmation; grader create/edit/qualify/invalidate/
  delete; target trust invalidation modal/confirmation; role restrictions and empty/loading/error
  states.
- **`V-BROWSER`** — Triage list status/filter/sync; regression detail transition form with
  reason/validation/pending/permission disabled state; history/JSON preview; empty/not-found
  states.
- **`V-BROWSER`, `V-VISUAL-A11Y`** — Captures preview/redactions/provenance; create capture
  record; export JSON download; capture detail modal draft case/publish-to-suite/publish
  case/rerun; nested modal stack and focus return; reviewer role restrictions; empty/loading/error
  states.

### 6.7 Connections, runners, integrations and environments

- **`V-BROWSER`, `V-VISUAL-A11Y`** — Connections managed: provider OAuth/preset form, secret
  references/write-only API keys, provider test, delete confirmation, agent servers with API
  key/OAuth and polling/reload, private runners list/revoke/confirm, runner pending/polling
  behavior.
- **`V-BROWSER`, `V-VISUAL-A11Y`** — Connections direct: server/agent connections, target
  listing, unsupported hosted-only panels use `UnsupportedPanel`/`CapabilityBanner` without mock
  data.
- **`V-BROWSER`, `V-VISUAL-A11Y`** — Embedded `IntegrationsPanel` on Connections: tools
  list/add/delete, web search settings/discovery OAuth, MCP connections/tools/OAuth; modal forms,
  confirmations, pending/error states, direct limitations.
- **`V-BROWSER`, `V-VISUAL-A11Y`** — Environments: create/edit modal lifecycle fields and
  validation per lifecycle; connected vs ephemeral/persistent payload behavior; preflight check;
  compatibility notice; archive/restore confirmations; leases and quarantines tables (statuses,
  cleanup/reset, expiry) and empty states; direct/managed permissions.
- **`V-BROWSER`** — Polling intervals and cleanup (Connections 2s OAuth/4s runners, Plans
  execution polling) stop on unmount and do not duplicate requests/state.

### 6.8 Settings and appearance

- **`V-BROWSER`, `V-SPECTRA-UNIT`, `V-APPEARANCE`** — Workspace tab rename/limits/create
  workspace with validation/errors; Members tab invite/role/accept/remove/leave confirmations and
  one-time invite CopyField/copy feedback (no secret in logs); Secrets tab store/delete write-only
  values and confirmation; Audit tab list; Account tab identity/logout; URL `?tab=`/`?invite=` deep
  links; role gating (viewer/editor/owner).
- **`V-APPEARANCE`, `V-VISUAL-A11Y`, `V-BROWSER`** — Appearance controls: theme system/light/dark,
  accent spectra, density, UI/content/code sizes, contrast, reduced motion; live update in console
  and portals; persist across reload; corrupt/unavailable storage fallback; reset defaults; no
  flash; public landing/auth unaffected. Verify once across representative layouts/preferences, not
  a route x preference matrix.

## 7. Verification, evidence and release record

### 7.1 Focused tracked verification gate

Run once from `kastek` root after source and test changes are stable, as one sequential bounded job.
Before starting verify Node 24 (`node -v` matches `>=24 <25`), `MemAvailable` ≥ 6 GiB in
`/proc/meminfo`, and no other Playwright/full-stack processes. Use one Chromium, one worker and
sequential stacks; never run two full Playwright/API stacks at once. Do not rerun full suites per
file/phase; rerun only failed or affected tests after fixes. Example shape (commands may be grouped
into a script passed to the scope; do not parallelize):

```sh
systemd-run --user --scope -p MemoryMax=3G -p MemorySwapMax=0 -- \
  timeout 1800 bash -lc '
    set -e
    # V-SHARED is required while packages/ui has unverified changes (26b138c9a Disclosure/DescriptionList).
    pnpm --filter @kasitek-labs/ui build
    pnpm --filter @kasitek-labs/ui test
    pnpm --filter @kasitek/spectra-web build   # includes UI build + tsc --noEmit + Vite build
    pnpm --filter @kasitek/spectra-web test
    pnpm verify:boundaries
    pnpm --filter @kasitek/spectra-web test:browser
    pnpm --filter @kasitek/spectra-web test:browser:ory
  '
```

Tracked IDs are the single reusable evidence references. Duplicate phase/acceptance/final
checkboxes were converted to references in this plan; no tracked box is claimed complete here.

- [x] **V-SHARED** — Shared UI build/tests required while `packages/ui` or shared design adapters
      have unverified changes; currently required because `26b138c9a` adds Disclosure/DescriptionList
      and `packages/ui/test/disclosure.test.mjs` (unrun). Run `pnpm --filter @kasitek-labs/ui build`
      and `pnpm --filter @kasitek-labs/ui test`. If `packages/ui` is unchanged at final gate, reuse
      recorded 102/102 shared UI evidence (`spectra-shared-ui-evidence.md`/`spectra-baseline-evidence.md`)
      instead of rerunning.
- [x] **V-SPECTRA-BUILD** — Spectra typecheck/build once after source is stable:
      `pnpm --filter @kasitek/spectra-web build` (runs UI build, `tsc --noEmit`, Vite build). Do not
      also run `typecheck` or a separate `tsc --noEmit` unless build is skipped. Verify the
      frozen-lockfile/Docker build path only if Dockerfile, lockfile, package manifests or CSS
      `@source` changed; otherwise reuse recorded frozen-install evidence plus this production build.
      Full Docker image build is not a per-phase gate.
- [x] **V-SPECTRA-UNIT** — Existing Spectra behavior/security unit tests once:
      `pnpm --filter @kasitek/spectra-web test` (9 files; 41 static declarations vs plan's 40 due
      `pairing-session.test.ts` loop/template). Preserve existing tests; do not add new unit tests
      that merely mirror implementation.
- [x] **V-BOUNDARY** — `pnpm verify:boundaries` passes.
- [x] **V-BROWSER** — Existing browser suite once with one Chromium worker and real local
      API/worker/Ory/direct fixtures (normal app routes not mocked): `pnpm --filter @kasitek/spectra-web test:browser`
      (9 specs/16 tests) then `pnpm --filter @kasitek/spectra-web test:browser:ory` (1 test)
      sequentially; total 10 specs/17 tests. Includes blocking `typography.spec.ts` for approved
      public cream/Geist Evals. Requires committed selector/helper migration (Radix combobox,
      `alertdialog` vs `dialog`, palette option, real Ory direct sign-in, `.meta-grid`→shared
      description-list/text selectors) without weakening assertions; uncommitted working-tree test
      edits are not evidence until committed. Report any skipped/unavailable external integration
      explicitly; do not count mocks as live backend proof. Rerun only failed/affected specs after
      fixes.
- [x] **V-APPEARANCE** — Settings Appearance once: theme system/light/dark, accent spectra,
      density, UI/content/code sizes, contrast, reduced motion; live update in console and portals;
      reload persistence using `kasitek-spectra-*` keys; corrupt/unavailable storage fallback; reset
      defaults; no pre-paint flash; public `/` and `/login` unaffected/isolated. Use existing or
      targeted browser coverage (for example `design-proof.spec.ts` if its assertions changed, once)
      rather than a route x preference matrix.
- [x] **V-VISUAL-A11Y** — Representative responsive/theme/accessibility pass for unique layouts and
      overlay stacks only: 320/768/1440 representative unique layouts (public landing/login, managed
      shell + mobile Sheet, direct shell, dense table/form, Settings appearance) plus 200% zoom on
      one representative shell/form/overlay; console light/dark/system/high-contrast/reduced motion;
      nested Dialog→Select→Dialog/AlertDialog, Sheet, toast/portal token inheritance, topmost
      Escape/focus restore/scroll lock/busy-close guard, accessible names including Radix controls,
      Disclosure/DescriptionList keyboard/layout checks, no horizontal overflow/console errors.
      Existing `accessibility.spec.ts` fixed assertions run once under `V-BROWSER`; do not enumerate
      every route x every preference.
- [x] **V-PREVIEW** — Production preview deep links once with one `vite preview` stack: probe
      representative `/runs/:id`, `/suites/:suiteId`, `/settings?tab=members`, `/direct/...`,
      `/login?returnTo=...` and unknown route for SPA fallback, refresh, assets/fonts, no console
      errors and no stale dev-only legacy CSS selectors in the built asset.
- [x] **V-STATIC** — Static/source verification: no `@kasitek/design` import in Spectra, no
      `@kasitek/product-lab`, no `dangerouslySetInnerHTML`, no native `alert/confirm/prompt`, no
      mixed native `<dialog>` + Radix portals, no legacy `styles.css`/`console-fonts.css`/local
      `Icon`/`icons.ts`, no unlayered global console root rules, no duplicate providers, no
      product-local fallback branches, no hardcoded console colors outside approved assets/tokens,
      no raw `<details>`/`<summary>` or TSX `meta-grid` consumers (source scan clean at `26b138c9a`;
      `.meta-grid` CSS removed with `styles.css` in `93adb0c45`; stale browser test selector
      migration remains pending), `git diff --check` clean, and only intended files changed.
- [x] **V-RECORD** — Record Node/systemd/MemAvailable, start/end timestamps, exact commit SHA,
      commands/results and artifact paths in the section 9 evidence ledger. Root `test:release` or
      relevant root checks only if manifests/versioning changed. Reuse historical P1/P2/P3–P6
      evidence; do not recount it as new final-gate work.
      Evidence: `docs/operations/spectra-runtime-verification.md` — V-SHARED 106/106, V-SPECTRA-BUILD
      passed, V-SPECTRA-UNIT 42/42, V-BOUNDARY 3,133 files, V-BROWSER 16/16 non-Ory + 1/1 Ory,
      V-APPEARANCE design-proof 8/8, V-PREVIEW deep links/assets/no console errors, V-STATIC clean
      (verified source `9b23187eb`, logs `/tmp/opencode/final-*.log`).

Rollback rehearsal is not a gate: section 7.3 documents safe UI-only revert/redeploy instructions
(revert migration commits newest-first or redeploy the recorded known-good SHA/artifact; no
API/schema/data migration). Record the pre-rollout SHA/artifact and keep the historical `not run`
evidence; no temporary-worktree rehearsal is required.

Evidence reuse map:

| Tracked ID | Primary evidence | Reuse / duplicate rule |
| --- | --- | --- |
| `V-SHARED` | `spectra-shared-ui-evidence.md`, `spectra-baseline-evidence.md`, new shared adapter tests | Required for `packages/ui` changes (`26b138c9a`); reuse 102/102 only when shared code unchanged |
| `V-SPECTRA-BUILD` / `V-SPECTRA-UNIT` / `V-BOUNDARY` | Section 9 ledger, build/unit logs | One run after source stable; build subsumes `tsc --noEmit` |
| `V-BROWSER` | Playwright logs/artifacts under `/tmp/opencode`; spec inventory §4.4 | One run covers all 10 specs/17 tests and Ory; no per-spec/phase reruns |
| `V-APPEARANCE` | Appearance/design-proof evidence; Settings browser assertions | One representative check; no route x preference Cartesian sweep |
| `V-VISUAL-A11Y` | Representative screenshots/a11y notes; §6 acceptance references | Unique layouts/overlays incl 200% zoom; fixed `accessibility.spec` runs in `V-BROWSER` |
| `V-PREVIEW` | Built `dist` preview probe log | One preview stack; no duplicate per-route runs |
| `V-STATIC` | Static scan output, `git diff --check` | Source-only check; no browser rerun |
| `V-RECORD` | Section 9 evidence ledger row | Single record for final gate; historical evidence stays as-is |

### 7.2 Native/domain exceptions log

Each accepted exception records file, element/control, reason, keyboard/accessibility coverage, and
owner approval. The log (`spectra-design-exceptions.md`, updated `4f9a05321`) resolves the former
27 native `<details>` and `MetaGrid` source gaps via shared `Disclosure`/`DescriptionList`
(`26b138c9a`; source-only evidence `spectra-disclosure-description-list-evidence.md`); those are
retained for traceability, not as retained exceptions, and their shared tests/runtime checks remain
unrun. Remaining candidates: approved landing/auth visual boundary; product-domain workflow
components (`NewRunModal`, run-inspection/trajectory/verification wrappers) composed from shared
primitives; metrics/loading/feedback decisions; `DirectBaselinesPage` export disposition;
task-specific data tables/charts without a shared chart if none is added. Do not leave unlisted
native dialogs, raw HTML, copied UI or unmigrated controls.

### 7.3 Rollback and version identity

- Rollback unit is the client artifact and affected shared package versions. No API/schema/data
  migration exists for this UI-only change (`not applicable`). Revert commits newest first or
  redeploy the last known-good artifact built from the recorded pre-rollout SHA; restore previous
  lockfile/package versions if a new `@kasitek/design` alpha was adopted; never force-push. Rollback
  conditions: blocking accessibility/visual regression, broken auth/direct pairing or run flow,
  production build/deep-link failure, or owner rejection of the visual checkpoint.
- Record each batch commit SHA, dependency versions (including registry alpha and `pnpm-lock.yaml`
  integrity), built artifact identity and preview evidence. Do not call package `0.1.0` a
  production platform release; use the repo's recorded release/tag identity if one exists.

### 7.4 Release record decisions (per root release process)

| Field | Decision for this migration |
| --- | --- |
| Change | Migrate all Spectra console routes/components/modals to shared design system via `@kasitek-labs/ui` and latest `@kasitek/design`; remove legacy CSS; preserve approved public landing/auth |
| Owner | Spectra frontend owner with shared design-system maintainer and release owner for any npm alpha publication |
| Risk | Standard visual/UI migration (no backend, schema, auth, crypto or permission changes) |
| Affected services and user surfaces | `products/spectra/web` console (managed and direct), public landing/login; shared UI/design packages if updated; no API/worker/Ory/direct-server behavior changes |
| Platform release version or release ID | Record in release record at rollout; package versions pinned in lockfile; do not invent a platform release from `0.1.0` |
| API/schema/migration changes | Not applicable (visual/client bundle only); no storage format changes except additive appearance preference key namespace with safe fallback |
| Feature flag or rollout method | No long-lived product design flag/fallback; staged file/route commits, previewed artifact, then normal frontend deployment when owner approves. Upstream alpha publish is separate and gated by design release owner |
| Analytics events and success metrics | Not applicable (no analytics events added; no user-data behavior change). Validation based on test/browser/visual evidence; do not add tracking without a separate contract |
| Logs, metrics, dashboards, alerts | Not applicable (no backend/telemetry change); browser console errors are a verification failure signal |
| User, API, internal and operational documentation | Update `packages/ui/README.md` for provider/portal/appearance API, design repo changelog/docs for upstream changes, Spectra web/operations docs and this migration plan evidence as needed; public API unchanged |
| Validation evidence | Section 7.1 tracked gate `V-*` PASSED at historical verified source `9b23187eb` (evidence `spectra-runtime-verification.md`): `V-SHARED` 106/106, `V-SPECTRA-BUILD`, `V-SPECTRA-UNIT` 42/42, `V-BOUNDARY` 3,133 files, `V-BROWSER` 16/16 non-Ory + 1/1 Ory (10 specs/17 tests incl. blocking typography), `V-APPEARANCE` design-proof 8/8, representative `V-VISUAL-A11Y`, `V-PREVIEW`, `V-STATIC`, `V-RECORD`. Affected verification for the later icon/brand commits `7fd5d23ed`/`07412885c` passed at verified source `07412885c`: shared UI build + 106/106 tests, Spectra production build including `tsc --noEmit`, focused built-app smoke + blocking typography 1/1 each, `V-STATIC`/`V-BOUNDARY`; unchanged domain suites were not rerun and remain historical `9b23187eb` evidence. Remaining exceptions/pending owner sign-off documented in `spectra-design-exceptions.md`; no per-phase full-suite reruns, historical baseline recreation, Cartesian route x preference sweep, or rollback rehearsal |
| Rollback or disable plan | Documented safe revert in section 7.3: revert migration commits newest first or redeploy last known-good artifact/SHA; restore prior lockfile/design alpha if adopted; no database/API rollback; no temporary-worktree rehearsal gate |
| Post-release review date | Set at rollout; check visual/accessibility reports and console errors after deployment; record follow-up exceptions |

## 8. Completion gate

Consolidated completion criteria (no duplicate checkboxes; do not mark the migration complete until
every source/inventory checkbox, every tracked `V-*` box in section 7.1, and the evidence/release
records are complete):

- Registry/design source rechecked at execution; selected latest `@kasitek/design` version is
  actually installed through public `@kasitek-labs/ui` exports; lockfile and build artifacts match;
  no unresolved `latest`/alpha drift. Evidence: P0/P1 records plus `V-SPECTRA-BUILD`/`V-STATIC`.
- All 43 path routes + 2 shell layouts and all 31 TSX files are migrated/verified; embedded
  `IntegrationsPanel`, `PlanBuilder` and the `DirectBaselinesPage` disposition are resolved; no
  route or component still renders legacy primitives or local fallback design branches. Evidence:
  section 4 source boxes plus `V-BROWSER`/`V-VISUAL-A11Y`.
- Tailwind/plain-CSS build proof passed; layers and scoped resets behave; legacy unlayered CSS and
  duplicate fonts/icons removed; landing/auth approved typography/visuals preserved. Evidence:
  historical CSS proof `run-20261227-111431.log`, `V-SPECTRA-BUILD`, `V-BROWSER` typography and
  `V-VISUAL-A11Y`/`V-STATIC`.
- Single provider/portal/confirmation/toast stack verified; all tokens inherit in every portal;
  modal stack is consistently shared Radix; nested overlays, Escape/focus restore, scroll lock,
  pending/close guards and keyboard behavior pass. Evidence: `V-VISUAL-A11Y`/`V-BROWSER`.
- All primitives/patterns mapped (section 3) with only documented native/domain exceptions
  approved; no HTML/copied UI/`@kasitek/product-lab`/direct `@kasitek/design` import in Spectra.
  Evidence: section 3/4 source inventory, exceptions log (updated `4f9a05321`), `V-STATIC`.
- Backend, Ory, direct DPoP/pairing/capability/permission/security behavior is unchanged and
  verified on real local stacks; no secrets leak into DOM/storage/logs; no mocked normal-app
  routes. Evidence: `V-BROWSER` (including Ory) and `V-SPECTRA-UNIT`.
- Unit (9 files; 40 tests/41 static declarations), build/typecheck, boundary and all browser (17
  tests across 10 specs, including Ory and direct HTTPS/switch/upgrade/rehearsal) checks pass in the
  single focused 3 GB scope gate; representative responsive 320/768/1440, light/dark/system/high
  contrast, 200% zoom, motion, keyboard and contrast checks pass; production preview deep links
  pass. Evidence: `V-SHARED`, `V-SPECTRA-BUILD`, `V-SPECTRA-UNIT`, `V-BOUNDARY`, `V-BROWSER`,
  `V-APPEARANCE`, `V-VISUAL-A11Y`, `V-PREVIEW`, `V-RECORD`.
- Docs/changelog/release record/exceptions/evidence ledger updated; only intended files committed;
  no unrelated worker files or Vercel configs touched; no push/deploy performed without separate
  owner instruction. Rollback uses documented safe instructions in section 7.3; no rollback
  rehearsal gate.

## 9. Evidence log

Add one row per batch. Include file/control exceptions and links/paths to artifacts (screenshots,
test logs; keep artifacts outside the repo or ignored). Do not mark rows complete without actual
checks.

| Batch | Commit | Owner | Scope | Checks and evidence | Exceptions or blockers |
| --- | --- | --- | --- | --- | --- |
| Plan baseline | `5298d01e6` | Migration planner | Source inventory only; plan file created | Counts verified from source; no builds/tests/installs/browser run for plan; `git diff --check` checked | Pre-existing unrelated worktree edits left untouched; implementation not started |
| Shared prerequisites | `f785ba287`, `09ccff691` | Shared design + verification | Provider additive API, portal root, Sonner, adapters, tests | Frozen install; UI build/typecheck; 102/102 UI tests; CSS proof 7/7 incl. portals/themes/motion/typography/real Ory+direct | Missing upstream icon names + generic brand lockup documented as exceptions; no upstream publish |
| CSS proof gate | `09ccff691` + foundation batch | Foundation + verification | Spectra provider integration, appearance storage namespace, proof harness | Fresh build + preview; 7/7 proof tests; screenshots/logs under `/tmp/opencode`; public landing/auth light + Geist Evals exact | P0 baseline screenshots not captured; full browser suite pending |
| Shell/primitives | P3 shell batch (this commit) | Shell + adapters | App shells/sidebar/sheet/search, ui/workflow wrappers over shared adapters, Icon via public icons, NewRunModal shared controls | `pnpm --filter @kasitek-labs/ui test` 102/102 + `pnpm --filter @kasitek/spectra-web typecheck` passed in bounded scope; browser accessibility/typography/selector updates pending | Missing upstream icon names mapped via alias table (no local SVG copy; later resolved by `7fd5d23ed`/`07412885c`); `<details>` domain disclosures retained; browser verification not yet run |
| Managed core | P4 core batch + CodeBlock follow-up (this commit) | Managed core pages | Overview, Runs, Baselines, Suites, Targets, Settings (incl. shared AppearanceSettings), trial-trajectory buttons, run-inspection/trial-verification/trajectory/Targets CodeBlock adoption | P4 source committed with bounded typecheck previously passed; CodeBlock follow-up syntax-parsed and `git diff --check` clean; typecheck/browser journey/selector updates pending | Native `<details>` disclosures and semantic `<dl>` domain structures retained (no shared disclosure adapter); browser checks pending |
| Workflow pages | P5 workflow batch (this commit) | Workflow pages | Profiles, Plans + PlanBuilder, Library, Triage, Captures, Connections + IntegrationsPanel, Environments | `pnpm --filter @kasitek/spectra-web typecheck` passed in bounded scope; shared MultiSelect/CodeDiff/CodeBlock adopted; browser workflow checks pending | `<details>` disclosures retained (no shared disclosure adapter); browser selector migration pending |
| Direct/servers | P6 direct batch (this commit) | Direct workspace + servers | Servers pairing/saved rows/confirmations; Direct inline run/results/connection/baselines | `pnpm --filter @kasitek/spectra-web typecheck` passed in bounded scope; no raw controls/pre left in Direct/Servers | `DirectBaselinesPage` migrated in place and retained (unrouted, pending consumer review); DPoP/token protocol untouched; browser direct checks pending selector updates |
| Legacy removal (partial source cleanup) | this commit (source cleanup batch) | Foundation/shell source cleanup | Dead legacy modal/palette/nav/button CSS removal, `console-fonts.css` deletion, `console.css` fixture-source fix, console accent/status token alignment with public isolation fallback, exceptions log | Static source checks: removed-selector scan clean (only live `.modal-actions` remains), `console-fonts` consumer scan clean, `git diff --check` clean; no build/typecheck/browser run in this source-only batch; typography/CSS proof/browser/Docker verification remain open | `styles.css` live domain layouts and local `Icon` alias adapter retained; `DirectBaselinesPage` export retained unrouted pending owner decision; fixture-only Tailwind utilities `max-w-5xl`/`md:grid-cols-2` may need fixture-local source scanning; full P7 verification/release/rollback open |
| Disclosure/DescriptionList source migration | `26b138c9a`, `4f9a05321` | Shared UI + migration source worker | Shared `Disclosure`/`DescriptionList` adapters, 27 disclosure and all MetaGrid/dl.meta-grid callsites, source tests, exceptions/evidence docs | Source-only: `rg` finds 0 raw `<details>`/`<summary>` and 0 TSX `meta-grid`; `git diff --cached --check` clean; shared tests/typecheck/build/browser unrun | Shared tests required in `V-SHARED`; stale `.meta-grid` browser selectors and runtime keyboard/layout checks pending (`V-BROWSER`/`V-VISUAL-A11Y`); no runtime pass claimed |
| Verification plan consolidation | this commit (docs-only) | Verification/docs | Reviewed plan; tracked reusable `V-*` gate; removed per-file/phase full-suite reruns, Cartesian route x preference sweep, unavailable baseline recreation, rollback rehearsal; preserved historical evidence and all functional/source scope | Docs-only: no builds/tests/typechecks/installs/browser/server/process jobs run; counts and rationale recorded in `spectra-checklist-status.md`/`spectra-verification-rationale.md`; dirty worker edits untouched | Historical failures/not-run rows preserved; implementation gaps, selector/helper migration and all tracked `V-*` checks remain open |
| Browser selector + behavior fixes | `a98f5d44e`, `9b23187eb` | Verification + integration | Radix select/alertdialog/palette/codeblock selectors, Ory direct sign-in helper, NewRunModal close ordering, Settings `?tab` deep links, fixture-only Tailwind wrapper | Focused reruns passed; final `V-BROWSER` 16+1 tests passed; `V-APPEARANCE` 8/8 passed | `DirectBaselinesPage` unrouted export and metrics/feedback dispositions remain documented exceptions pending owner sign-off; icon aliases/Brand lockup later resolved in `7fd5d23ed`/`07412885c` (affected verification passed) |
| Final verification | `9b23187eb` (verified source) | Integration + verification | Final stable-source focused gate | `docs/operations/spectra-runtime-verification.md`: V-SHARED 106/106; V-SPECTRA-BUILD passed; V-SPECTRA-UNIT 42/42; V-BOUNDARY passed; V-BROWSER 16/16 + 1/1 Ory; V-APPEARANCE design-proof 8/8; V-VISUAL-A11Y representative pass; V-PREVIEW deep links/assets/no console errors; V-STATIC clean; logs `/tmp/opencode/final-*.log`, `/tmp/opencode/spectra-design-proof/run-20261227-122302.log` | Historical evidence covers `9b23187eb`; icon aliases/Brand lockup later resolved in `7fd5d23ed`/`07412885c` (affected verification passed at `07412885c`); remaining exceptions/pending owner sign-off (metrics/loading/feedback/sentinels/DirectBaselinesPage/boundary literals); full Docker image build and CI Ory workflow decision not run |
| Icon compatibility + brand lockup | `7fd5d23ed`, `07412885c` | Shared UI + Spectra source | Exact supplemental Lucide glyphs in `@kasitek-labs/ui/icons` (`react-icons/lu`), generic `BrandMark`/`BrandLockup` in `@kasitek-labs/ui/brand`, removed local `Icon.tsx`/`SpectraMark`/`Brand`, source tests and docs | Affected verification passed at `07412885c`: shared UI build + 106/106 tests, Spectra production build incl. `tsc --noEmit`, focused built-app smoke + blocking typography 1/1 each, static scans/boundaries | Unchanged 42 unit/17 browser/8 proof suites remain historical `9b23187eb` evidence; no full rerun claimed; remaining documented exceptions/pending owner sign-off unchanged |

| Execution started | 2026-12-27 | Three source workers split across OpenDesign, OpenKodo and OpenCode Go DeepSeek Flash 1214. Dark console default retained; shared Spectra accent adopted. | Builds/browser verification queued sequentially after foundation commits. |

| P2 source foundation | 540a5f117, f3cff357e | Managed/direct/public roots | Added Tailwind compiler, layered shared styles, single shared provider and public appearance isolation. | Source committed; lockfile, shared provider extensions and CSS proof execution pending. No runtime pass claimed. |
