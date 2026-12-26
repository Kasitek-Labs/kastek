# Design system retirement application

Applied Section 8 retirement change for the dashboard design transition. The reviewed draft
stored outside the worktree at `/tmp/kt-section8-retirement-reviewed.patch`, based on HEAD
`7e1a67b16` (`Document concrete flag-free retirement patch and retained shared
dependencies`), was applied and committed as `aea274537` (`Retire product design flags,
legacy dashboard branches and dead shell styles`) after the Section 8 transition verification
matrix in [ripple-vessel-design-migration.md](./ripple-vessel-design-migration.md) passed.
Post-application verification is recorded in that document's Section 8 evidence log. Keep
this document for the retired scope, retained dependencies, checks and CSS constraints.

See [design-retirement-map.md](./design-retirement-map.md) for the full source audit and
keep/retire inventory.

## Patch scope

- **Flags and boundary:** delete `pilot.ts`, `pilot-flag.ts` and `test/design-flags.test.ts`.
  Simplify `pilot-boundary.tsx` to always mount the lazy `DashboardDesignProvider`. Keep the
  `product` and public `variant` contracts.
- **Dashboard shell:** remove legacy branches and markup from
  `shared/shell/{app-shell,sidebar,topbar,command-palette,notifications-menu,account-menu,org-menu,product-switcher}.tsx`,
  drop the legacy mobile `Sheet` path and `mobile` sidebar prop, and make the shared kit path
  the only shell path. Keep `lab-sidebar-account` and `lab-icon-button` hooks consumed by the
  design shell, notifications, assistant and inbox.
- **Campaign portfolio:** remove `kit` legacy fallbacks from
  `shared/marketing/campaigns-portfolio-view.tsx` (helpers, stats, toolbar, view switcher,
  board cards, roadmap callout, empty state and tabs), keeping the kit branches and the
  current `marketing-layout.css` toolbar/stepper classes. Remove imports used only by the
  deleted fallbacks (`Input`, `fieldStyle`, `LabPill`, `LabStatCard`, `LabStatGrid` and
  legacy-only icons); leave the `fieldStyle` export in `campaign-brief.tsx` for other
  marketing consumers.
- **Settings and comments:** make the Settings Appearance callout unconditional with
  flag-free copy and a null-kit guard, update `tenant-theme.ts` accent-precedence copy, and
  refresh stale flag/legacy wording in `pilot-theme.css`, `pilot-shell.css` and
  `pilot-topbar.css`. Remove the now-dead `.lab-bg`/`.lab-bg-overlay` hide rule from
  `pilot-theme.css`.
- **Dashboard `lab.css` cleanup:** remove only the legacy background, shell, sidebar, topbar,
  breadcrumb, command-palette, legacy-only product-mark/app-switcher and legacy responsive
  rules proven unused by post-patch source, splitting grouped selectors so `.lab-icon-button`
  and `.lab-back-link svg` remain. Keep tokens, page/section/content primitives,
  `.lab-content`, `.lab-content-nav`, `.lab-glass-card`, `.lab-sidebar-account`,
  `.lab-brand*`, `.lab-header-org*`, `.lab-product-mark*`, `.lab-panel-trigger` and
  `.lab-lab-*`. No `@layer` architecture rewrite.
- **Docs:** replace active flag instructions in `kasitek-frontend/README.md` and
  `packages/ui/README.md`; mark the transition flags as historical in the migration log and
  point its retirement inventory at this draft. Historical rollout evidence and table rows
  are preserved. No `.env*`, Vite config, package script or CI workflow referenced the two
  flags, so none are edited.
- **Tests:** make `test/e2e/design-shell.spec.ts` and `test/e2e/campaign-upgrades.spec.ts`
  flag-free and pilot-only, and remove stale `.lab-shell`/`.lab-sidebar` fallbacks and the
  legacy skip guard from active shell e2e specs. Leave `phase5*` and the real-stack harness
  untouched.

## Preserved dependencies and boundaries

- Keep shared `@kasitek-labs/ui` fallback APIs and adapters (`useDesignPilotKit()` remains
  nullable for other consumers), UI provider exports, `packages/ui` adapter tests,
  `theme-bridge.tsx`, and the public `kasitek-design-public` variant.
- Keep the outer `ConfirmationProvider` in `mount.tsx`, the inner design provider
  confirmation provider, and `LabPanel` outside every `DesignPilotBoundary`.
- Keep `lab.css` imports and its live non-legacy rules/tokens, including LabPanel styles,
  shared content routes and marketing classes. Keep `shared/marketing/marketing-layout.css`
  and its imports.
- Do not delete `pilot-theme.css`, `pilot-shell.css` or `pilot-topbar.css`: they become the
  permanent design theme bridge after flags retire.

## Apply order and checks

1. Confirm transition verification is green and record the rollback point. If applying on an
   older base or a worktree with uncommitted portfolio layout edits, rebase the patch and
   resolve `campaigns-portfolio-view.tsx` around the `marketing-layout.css` import and kit
   toolbar before applying.
2. From the `kastek-design-pilot` worktree run
   `git apply --check /tmp/kt-section8-retirement-reviewed.patch`, then
   `git apply /tmp/kt-section8-retirement-reviewed.patch`. Do not commit until the checks
   below pass.
3. Confirm no active `VITE_RIPPLE_DESIGN_PILOT`/`VITE_VESSEL_DESIGN_PILOT`, parser or
   flag-conditional references remain outside historical documentation, and no active
   legacy shell selectors remain in dashboard sources/tests.
4. Run typecheck, dashboard unit tests, shared UI tests/build, boundary checks, both-product
   standalone builds with flags unset, full e2e, and a browser sweep of app shell, campaigns,
   content, settings, LabPanel in demo-lab, and public auth/onboarding. Exercise LabPanel
   confirmations and appearance with the outer provider.
5. Roll back by reverting the retirement commit (do not force-push shared branches).

## Remaining CSS constraints

- `src/lab.css` is unlayered and still outranks `@layer components` regardless of selector
  specificity. The reviewed patch deletes the proven-dead legacy shell/topbar/sidebar/
  command-palette/background/responsive selectors, but live shared tokens and content/route
  classes remain; do not delete the file wholesale or move its rules into a layer in this pass.
- Live exceptions intentionally retained in `lab.css` include `.lab-sidebar-account`,
  `.lab-icon-button`, `.lab-brand*`, `.lab-product-mark*`, `.lab-header-org*`, `.lab-content`,
  `.lab-content-nav`, `.lab-glass-card`, `.lab-status-dot`, `.lab-pill`, `.lab-stats-*`,
  `.lab-section*`, `.lab-page-*`, LabPanel `.lab-panel-trigger`/`.lab-lab-*`, and shared
  tables/inbox/calendar.
- Pre-existing unused non-shell selectors in `lab.css` (`.lab-coming-*`,
  `.lab-calendar-sync-*`, `.lab-mobile-client-*`, and `.lab-inbox-avatar.is-sm`/`.is-lg`) were
  left untouched because they are outside the legacy-shell inventory and need separate
  consumer verification.
- `social.css` and `editorial.css` still consume `--lab-*` tokens and shared marketing
  surfaces still render legacy content classes; remove matching markup or migrate consumers
  before dropping those CSS rules.
- Any future override must stay unlayered (matching `pilot-theme.css`/`pilot-*.css` and
  `marketing-layout.css`) until the `lab.css` precedence layer is intentionally migrated.
