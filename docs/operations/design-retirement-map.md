# Design pilot retirement map

Read-only source audit for `kasitek-frontend` on the `kastek-design-pilot` worktree
(2026-12-26, after the default-on rollout commits and the Section 7 visual fixes).
This pass was source-only: no install, build, typecheck, test, browser, server,
snapshot or delegated job ran. Transition verification later passed on 2026-12-26
(see the migration log evidence log); flags and legacy source remain in place until
the parent applies the retirement patch.
Related documents: [ripple-vessel-design-migration.md](./ripple-vessel-design-migration.md)
and [design-style-inventory.md](./design-style-inventory.md).

## Current posture

- `packages/dashboard/src/shared/design/pilot.ts` and `pilot-flag.ts` parse
  `VITE_RIPPLE_DESIGN_PILOT` and `VITE_VESSEL_DESIGN_PILOT`. Unset/empty means on;
  explicit `0`, `false` or `off` opts out; `1`, `true` or `on` enables.
- `pilot-boundary.tsx` conditionally lazy-loads `theme-bridge.tsx` only when a
  product flag is on, and otherwise returns its children unwrapped. The boundary
  wraps Growth/Agency shells, the Agency client route and the public auth and
  onboarding routes.
- When mounted, `theme-bridge.tsx` loads `@kasitek-labs/ui/design.css`,
  `pilot-theme.css`, `pilot-shell.css` and `pilot-topbar.css`, adds
  `kt-design kasitek-design-pilot-portal-root` plus `--kt-ui/--kt-content/--kt-code`
  to `<body>`, and nests `ConfirmationProvider` inside `SharedDesignProvider`.
- The legacy shell and legacy marketing branches remain reachable through the
  explicit opt-out flags, so **none of the items below may be removed until the
  transition verification matrix in Section 8 of the migration log passes**.

## Keep permanently — shared contracts and provider boundaries

These are not legacy-pilot leftovers even though some files are named `pilot-*`.
Retiring them breaks non-dashboard consumers, LabPanel or the public boundary.

### `@kasitek-labs/ui` compatibility surface

- Keep `packages/ui/src/pilot-kit.ts` (`useDesignPilotKit` remains nullable and
  type-only imports `@kasitek/design`), `design-provider.tsx` (`SharedDesignProvider`),
  `confirmation-provider.tsx`, `theme.css`, `design.css` and the layered adapters in
  `packages/ui/src/{nav,form,surface,feedback,overlay}-adapters.css`.
- Keep all 34 `packages/ui/src` files that branch on `useDesignPilotKit` — the
  controls (`button`, `input`, `textarea`, `label`, `select`, `checkbox`, `switch`,
  `radio-group`, `tabs`, `dropdown-menu`, `dialog`, `alert-dialog`, `sheet`,
  `tooltip`, `scroll-area`), display/shell pieces (`card`, `badge`, `empty`, `table`,
  `sidebar`, `page-header`, `app-switcher`, `avatar`, `progress`, `skeleton`,
  `separator`, `motion-reveal`) and content adapters under `packages/ui/src/content/`.
  These fall back to legacy markup when no provider is mounted, and the package
  README explicitly preserves import compatibility for hosts that are not wrapped
  in the dashboard provider. Do not “clean up” the dual paths in the shared package.
- Keep the `./design-provider`, `./pilot-kit` and `./design.css` exports in
  `packages/ui/package.json`; keep the `packages/ui/test` adapter coverage.
- Keep `packages/dashboard/src/shared/design/theme-bridge.tsx` (all 89 lines),
  `pilot-theme.css`, `shared/shell/pilot-shell.css` and `pilot-topbar.css`. The
  provider bridge, body portal mirroring, ref-counted teardown and public
  `kasitek-design-public` variant become the permanent theme layer after flags
  retire. Only rename the stale “Ripple design-pilot” header comment in
  `pilot-theme.css` (line 2) during cleanup.
- Keep `DesignPilotBoundary` call sites (`products/growth/growth-shell.tsx:7`,
  `products/agency/agency-shell.tsx:8`, `app.tsx:409`,
  `shared/public/auth-shell.tsx:30`, `shared/public/onboarding-page.tsx:306`).
  Retirement simplifies `pilot-boundary.tsx` (below), it does not remove the
  boundary. Preserve the `variant="public"` class behavior.

### LabPanel and outer confirmation provider

- Keep the root `ConfirmationProvider` in `packages/dashboard/src/mount.tsx:36-41`
  (imported at line 8). `shared/lab-panel.tsx:17,62` calls
  `useConfirmationDialog()`, and `app.tsx:479` renders `<LabPanel>` beside the
  routes, **outside** every route-level `DesignPilotBoundary` (the boundary lives
  inside `GrowthShell`, `AgencyShell` and the Agency client route, not at the
  router root). `packages/ui/src/confirmation-provider.tsx:124-126` throws when the
  context is missing.
- Keep the inner `ConfirmationProvider` in `theme-bridge.tsx:85-87` for design
  dialogs inside the provider scope. Never remove the outer mount provider, never
  move LabPanel inside the design boundary, and never nest a second design theme.
- Keep `lab.css` rules consumed by LabPanel: `.lab-panel-trigger` (3352-3380),
  `.lab-lab-row` / `:last-child` / `.lab-lab-label` / `.lab-lab-hint`
  (3421-3446) and the shared token block (`lab.css:1-66`). Also keep the
  `theme.tsx:22-57` appearance options used by LabPanel's `SectionAppearance`
  (`lab-panel.tsx:381-385`) until that control is intentionally redesigned.

### Dashboard CSS that stays after legacy shell removal

- `shared/marketing/marketing-layout.css` (new campaign toolbar/stepper rules) and
  the two component imports.
- `lab.css` base tokens (`1-66`), page/section/chrome primitives used by pilot
  pages, and these shell-adjacent rules that still have live non-legacy consumers:
  - `.lab-brand` (120-127), `.lab-brand-mark` (129-136), brand image rules
    (138-165), `.lab-brand-name` (191-197): pilot sidebar fallback brand
    (`sidebar.tsx:341-351`), Growth/Agency shells, `agency-brand.tsx`.
  - `.lab-product-mark` and `.lab-product-mark-default` (166-180): used by
    `PilotOrgMenu` (`org-menu.tsx:294`).
  - `.lab-header-org` / `:hover` / `.lab-header-org-name` (224-253):
    `products/agency/components/client-menu.tsx:43,51`,
    `products/agency/components/agency-brand.tsx:5-16` and the pilot shell brand.
  - `.lab-kbd` (254-268): `products/growth/screens/catalog/catalog-page.tsx:487`.
  - `.lab-back-link` (274-297): `pilot-shell.css` and
    `products/agency/client-workspace.tsx:134`.
  - `.lab-sidebar-account` (463-478): shared `SidebarAccountButton` trigger
    (`account-menu.tsx:385-409`), rendered by the pilot sidebar at
    `sidebar.tsx:373`.
  - `.lab-icon-button` (574-595 and hover portion of 600-604): pilot notifications
    (`notifications-menu.tsx:214`), `contextual-assistant.tsx:452` and inbox pages.
  - `.lab-content` (634-659), scrollbars (646-659), `.lab-route-enter`
    (661-678) and `.lab-campaigns-table tbody tr` (459-461).
  - `.lab-panel-trigger` (3352-3380), `.lab-lab-*` (3421-3446).
- Keep `shared/marketing/social.css`, `editorial.css` and `marketing-tools.css`;
  they are active shared marketing/composer/demo-lab styles, not legacy-pilot
  branches (`social.css`/`editorial.css` imported by content workspace and shared
  composer; `marketing-tools.css` imported by `marketing-tools.tsx`). Keep
  `index.css`, `shared/public/public-theme.css`, `shared/agents/agents.css`.

## Safe to retire after transition verification

### 1. Flags, parser and build-time gating

| Location | Obsolete lines | Retirement action |
| --- | --- | --- |
| `packages/dashboard/src/shared/design/pilot.ts` | 1-14 (both flag constants, parser import) | Delete the file once nothing imports it. |
| `packages/dashboard/src/shared/design/pilot-flag.ts` | 1-12 (`parseDesignPilotFlag`) | Delete; update remaining imports first. |
| `packages/dashboard/src/shared/design/pilot-boundary.tsx` | 2 (flag import), 4-11 (conditional lazy `DesignPilotProvider`), 18-19 (`enabled` and early return) | Keep the lazy `DashboardDesignProvider` boundary and `variant` class logic (21-26); render it for every product unconditionally. Keep lazy chunking if bundle splitting is still wanted. |
| `packages/dashboard/test/design-flags.test.ts` | 1-22 | Delete with the parser. |
| `packages/dashboard/test/e2e/design-shell.spec.ts` | 2, 5-6, 10-11 flag array, 18-23 legacy branch, 62-67 legacy selector branch | Keep the pilot assertions; assert `.kt-app`/`.kt-sidebar` directly. |
| `packages/dashboard/test/e2e/campaign-upgrades.spec.ts` | 2, 6, 9, 13, 67-68, 100, 109, 120 (flag-conditional helper/assertions) | Keep the pilot tab/radio/button paths; delete legacy `getByRole("button")` variants and `.kt-btn` count conditionals. |
| `packages/dashboard/src/shared/auth/tenant-theme.ts` | 5-12 comment referring to the Vessel pilot opt-out | Keep the token writer; update comment once the pilot is permanent (tenant accent override becomes permanent behavior). |
| `kasitek-frontend/README.md` | 29-36 design pilot flags section | Remove flag documentation; describe the shared design system as the only mode if needed. |
| `packages/ui/README.md` | 13-27 flag/opt-out paragraphs; 45-50 “exercise consumers with the pilot both enabled and disabled” wording | Keep provider/offset/LabPanel/portal rules; drop flag instructions. |
| `docs/operations/ripple-vessel-design-migration.md` | Section 8 (133-172) and evidence log rows describing flags/rollback | Rollout-owner document; update/retire only with that owner, not in this cleanup pass. |

No `.env*`, Vite config, package script or CI workflow references the two flags
today. If env examples or CI entries are added before retirement, remove them with
the parser. Because unset currently means enabled, any leftover `VITE_*_PILOT=0`
local/test configuration silently opts out until these lines are removed.

### 2. Legacy dashboard shell branches

| File | Legacy-only code to remove | Keep |
| --- | --- | --- |
| `shared/shell/app-shell.tsx` | Legacy return branch 298-350: `.lab-bg`/`.lab-bg-overlay` images 300-301, `.lab-shell` 302-347, mobile `Sheet` block 312-330, `.lab-main` 332-343. Also simplify the focus query at line 85 from `.kt-app-menu, .lab-mobile-menu` to `.kt-app-menu`. | Kit branch 258-296, shared effects/commands 35-256, `routeContent` 240-256. Remove the `Sheet*` import at line 8 and `Sheet`-only imports once unused. |
| `shared/shell/sidebar.tsx` | Wrapper split 161-165 (keep single pilot implementation), `LegacySidebarContent` 167-276, the `mobile` prop declaration at line 21 (only legacy app-shell passes it) and its destructuring. | `PilotSidebarContent` 278-392, sidebar group hooks/helpers 33-159, `SidebarAccountButton` usage 373. Keep fallback brand classes 344-346 (`lab-brand*` CSS stays). |
| `shared/shell/topbar.tsx` | Wrapper 23-27, `LegacyTopbar` 29-109. | `PilotTopbar` 111-220. |
| `shared/shell/command-palette.tsx` | Wrapper 31-35, `LegacyCommandPalette` 74-188. | `PilotCommandPalette` 37-72. Legacy CSS `.lab-command-*` then has no consumer. |
| `shared/shell/notifications-menu.tsx` | Wrapper 32-36, `LegacyNotificationsMenu` 198-312. | `PilotNotificationsMenu` 38-196. `.lab-notification-dot` (legacy usage line 217) becomes removable; `.lab-icon-button` at line 214 is still used by pilot. |
| `shared/shell/account-menu.tsx` | `AccountMenuContent` 141-206, `AccountMenu` legacy branch 377-382 (and DropdownMenu imports 15-21). | `PilotAccountMenu` 242-360, `PilotMenuAction` 208-240, `useAccountMenuModel` 79-139, `AccountMenu` kit branch 369-376, `SidebarAccountButton` 385-409, `handlePilotMenuKeys` 50-77. |
| `shared/shell/org-menu.tsx` | `renderGroup` 118-151, legacy return 192-253, kit dispatch 164-190 can become direct return of `PilotOrgMenu`; remove DropdownMenu imports 7-14. | `PilotOrgMenu` 255-461, shared data/helpers 82-162 (`itemDetails`, `switchWorkspace`, `go`, plan label). |
| `shared/shell/product-switcher.tsx` | Kit branch 77-159 vs legacy return 161-218: keep the kit branch, delete legacy return 161-218 and DropdownMenu imports 4-11. | Wrapper/model 58-76, helpers 20-56. |

The Growth and Agency shell wrappers (`products/growth/growth-shell.tsx`,
`products/agency/agency-shell.tsx`) and `app.tsx:409` are boundary mounts, not
legacy branches; keep them. Do not remove agency brand helpers
(`products/agency/components/client-menu.tsx`, `agency-brand.tsx`) with the legacy
shell — their `lab-header-org*`/`lab-brand-mark` markup is still rendered from the
pilot brand slot.

### 3. Legacy marketing branches and pilot-only callout

`packages/dashboard/src/shared/marketing/campaigns-portfolio-view.tsx`:

- Helper dual branches: `PortfolioPill` 70-75 (delete legacy `LabPill` return
  73-75), `StatusLabel` 85-91 (delete `.lab-status-dot` return 87-91),
  `SurfaceCard` 99-111 (delete `.lab-glass-card` return 107-111).
- Overview stats: delete legacy `LabStatGrid`/`LabStatCard` branch 565-589; keep
  kit branch 492-564.
- Filter toolbar: delete legacy flex toolbar branch 767-909; keep kit branch
  615-766 (including the new `kasitek-campaign-toolbar` layout classes).
- View-mode control: delete legacy segmented buttons branch 979-1008; keep
  `kit.SegmentedControl` 955-978.
- Board view: delete legacy card button branch 1053-1062 and legacy column wrapper
  1080-1087; keep kit branches 1044-1052 and 1072-1079.
- Roadmap callout: delete legacy amber notice branch 1110-1123; keep
  `kit.Callout` 1094-1109.
- Empty state: delete legacy text empty state 1199-1203; keep `kit.EmptyState`
  1194-1198.
- Organization tabs: delete legacy `nav.lab-content-nav` branch 1247-1268; keep
  `kit.Tabs` 1222-1246.
- Import cleanup after branches are gone: `Input` (line 22), `LabStatCard`,
  `LabStatGrid`, `LabPill` (38-40), `fieldStyle` from line 19 (still used by other
  marketing files, so keep the export in `campaign-brief.tsx`), and the legacy-only
  icon imports used by removed branches. Keep `useDesignPilotKit` resolution (or
  refactor to a guaranteed-provider helper) until all dashboard routes are inside
  the permanent boundary and the shared hook type remains nullable for other
  consumers.

`packages/dashboard/src/shared/marketing/campaign-brief.tsx` has no `kit` branch;
its stepper is shared markup. Keep the new `marketing-layout.css` import and
classes.

`packages/dashboard/src/products/growth/screens/settings/settings-page.tsx`:

- Remove the pilot-status callout `{kit ? <kit.Callout>…</kit.Callout> : null}` at
  lines 783-788, plus the now-unused `useDesignPilotKit` import (line 58) and
  `const kit` (line 114). This is the only `kit` use in that file. If product wants
  permanence messaging in Appearance, replace with static copy in a separate
  product decision; otherwise delete the callout.

### 4. Legacy CSS inventory in `packages/dashboard/src/lab.css`

Safe to delete only after the matching branches above are gone:

| Selectors / blocks | Lines | Evidence |
| --- | --- | --- |
| `.lab-bg`, `.lab-bg-overlay` | 68-79, 81-90 | Rendered only by legacy `app-shell.tsx:300-301`; pilot hides them via `pilot-theme.css:178-181` (remove that hide block at the same time). |
| `.lab-shell`, `.lab-sidebar`, `.lab-sidebar-head`, `.lab-sidebar-body`, `.lab-sidebar-leading`, `.lab-sidebar-footer`, `.lab-sidebar-footer-link`, `.lab-sidebar-mobile` | 92-98, 100-108, 110-118, 217-223, 269-273, 409-414, 415-442, 447-453 | Only `LegacySidebarContent` and legacy `app-shell` shell markup. |
| `.lab-main`, `.lab-topbar`, `.lab-topbar .lab-mobile-menu`, `.lab-breadcrumb*`, `.lab-command-trigger*`, `.lab-topbar-actions`, `.lab-mobile-search`, `.lab-notification-dot`, `.lab-avatar-button` | 479-488, 490-500, 455-457, 502-530, 532-565, 567-572, 596-598, 606-615, 617-632 | Only legacy shell/topbar/notifications branches. |
| `.lab-nav*`, `.lab-nav-group*`, `.lab-nav-label*`, `.lab-nav-badge` | 298-408 | Only `LegacySidebarContent` (pilot sidebar uses `.kt-nav-*`). |
| `.lab-sidebar, .lab-topbar` chrome card block | 682-690 | Only legacy shell elements; pilot styles `.kt-app`/`.kt-sidebar`/`.kt-topbar`. |
| `.lab-command-list`, `.lab-command-item`, `.lab-command-item:hover/.is-selected`, `.lab-command-item small`, `.lab-command-empty` | 3382-3419 | Only `LegacyCommandPalette` (`command-palette.tsx:151,161,177`). |
| `.lab-theme-button` references in grouped `.lab-icon-button` rules | 574-588, 600-604 (split selectors; keep `.lab-icon-button`) | Legacy topbar line 90 only; `.lab-icon-button` remains used by pilot notifications, assistant and inbox. |
| Dead/unused selectors: `.lab-product-mark-agency`, `.lab-product-mark-agents`, `.lab-app-switcher`, `.lab-lab-link` rule | 181-190, 198-216, 443-445 | No TSX consumers found; safe cleanup after a fresh grep (`.lab-lab-*` used by LabPanel are different classes at 3421-3446 — do not delete). |
| Responsive legacy shell blocks | 3983-3985, 3995-4002, 4004-4006 (`@media` max-1100); 4019-4039 (`@media` max-860, entire block is legacy shell); 4065-4094 and 4096-4098 (`@media` max-767) | Legacy shell only. Keep shared tokens at 4100-4104 and the other shared rules inside the max-1100 block (stats/panel/inbox). Removing `.lab-content` legacy padding at 4004-4006/4096-4098 is safe only because `pilot-shell.css:46-56` overrides `.lab-content` padding in pilot mode; verify. |
| `pilot-theme.css` hide rule | 178-181 | Remove with `.lab-bg*`. |

Do not remove all of `lab.css`: it still supplies global tokens, page/section
primitives (`lab-section*`, `lab-page-*`, `lab-glass-card`, `lab-status-dot`,
tables, inbox/calendar/agent surfaces), shared marketing classes and LabPanel
styles. `social.css` and `editorial.css` use `--lab-*` tokens as well.

### 5. Test selector cleanup after branch deletion

Legacy selectors/conditional assertions to simplify with the branch removal (keep
pilot assertions, remove legacy fallbacks):

- `test/e2e/auth-lifecycle.spec.ts:372,388,395` — `.lab-shell, .lab-pilot-app` to
  `.lab-pilot-app` (or `.lab-shell` negative assertions to `.lab-pilot-app`).
- `test/e2e/marketing-suite.spec.ts:114,291` — drop `.lab-sidebar` fallback.
- `test/e2e/sidebar-groups.spec.ts:12,160` — drop `.lab-sidebar` selector and
  legacy/pilot skip guard.
- `test/e2e/lab-mode.spec.ts:14,104` — drop `.lab-sidebar` fallback.
- `test/e2e/workspace-agency.spec.ts:107` — drop `.lab-sidebar` fallback.
- `test/e2e/public-entry.spec.ts:31,61,121,159,188` — update/remove `.lab-shell`
  expectations to `.lab-pilot-app`.
- `test/e2e/design-shell.spec.ts` and `campaign-upgrades.spec.ts` — remove flag
  helper branches listed in section 1.

Also recheck the `phase5*`/real-stack harness ownership noted in the migration log
before changing any test selectors or snapshots.

## Risks and required verification

### Before retirement (flags retained)

- Transition matrix is still pending from Section 8: run the unit/typecheck suite,
  both products default-on and explicit `0`/`false`/`off` opt-out builds, mixed-flag
  isolation (`design-shell.spec.ts`, `lab-mode.spec.ts`), and refresh the affected
  e2e/visual baselines. Because Vite inlines `VITE_*` at server start/build, restart
  servers between flag combinations.
- Real-browser check of the unverified visual fixes: at 1440px `.kasitek-pilot-toolbar`
  keeps Clear/Save view on row 1 both with and without saved views; at 200% root
  text the New campaign stepper wraps without clipping `Channels`; check 320/390/768/
  1024/1440 widths, light/dark, reduced motion and high contrast. The stepper CSS is
  shared, so check both pilot-on and legacy opt-out modes; the toolbar CSS targets
  only the kit branch.
- Verify focus rings, keyboard targets and container-query behavior of the new
  unlayered `marketing-layout.css`; unlayered rules beat Tailwind utilities and the
  layered `@kasitek/design`/adapter styles, matching the `lab.css` precedence
  documented in the style inventory.

### During retirement

- Do not delete `lab.css` wholesale or the keep-list rules above: agency
  `ClientMenu`/`AgencyBrand`/`client-workspace`, pilot sidebar fallback brand,
  catalog page, notifications/assistant/inbox, and LabPanel still consume them.
- Do not remove the mount-level `ConfirmationProvider` or move `LabPanel` inside
  `DesignPilotBoundary`; `useConfirmationDialog` throws outside a provider. Keep
  the inner provider in `theme-bridge.tsx` for design dialogs and keep one provider
  per document with body portal mirroring/ref-counted teardown.
- Do not remove `useDesignPilotKit` fallbacks or legacy branches inside
  `@kasitek-labs/ui`; external/package consumers without a provider still need
  them. Keep `@kasitek/design` imports lazy/out of the UI barrel.
- After flags are removed, `tenant-theme.ts` inline tenant tokens (`--primary`,
  etc.) remain overridden by `pilot-theme.css` whenever the provider mounts. This
  is intended Vessel accent precedence, but the legacy tenant-branding fallback
  disappears for all consumers — verify tenant-branded public and app pages.
- Public auth/onboarding still need the `variant="public"` boundary and
  `kasitek-design-public` class; do not collapse public routes into app-frame
  scroll behavior.
- After deleting legacy branches, rerun: `pnpm typecheck`, UI build + 60 UI tests,
  dashboard unit tests, `scripts/check-boundaries.mjs`, both-product builds, full
  e2e, and a real browser sweep (shell, marketing, content, settings, LabPanel demo
  lab, public auth/onboarding). Run LabPanel in demo-lab mode with the outer
  ConfirmationProvider to exercise its confirmation dialogs and appearance sheet.
