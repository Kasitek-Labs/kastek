# Design retirement source review

Source-only review of `/tmp/kt-section8-retirement.patch` against the
`kastek-design-pilot` worktree at HEAD `7e1a67b16`. The reviewed replacement patch is
`/tmp/kt-section8-retirement-reviewed.patch`; it applies cleanly with
`git apply --check` on that HEAD and includes the draft's changes, the dead `lab.css`
retirement and an update to
[design-retirement-application.md](./design-retirement-application.md).

No build, typecheck, unit test, e2e, browser, server, snapshot or install command ran
for this review. Everything below is static source and CSS evidence; the Section 8
transition verification matrix in
[ripple-vessel-design-migration.md](./ripple-vessel-design-migration.md) is still
required before applying either patch.

See [design-retirement-map.md](./design-retirement-map.md) for the original
keep/retire inventory.

## Objections and dispositions

1. **The draft did not retire dead `lab.css` rules.** The draft removed the
   `pilot-theme.css` `.lab-bg` hide rule and the legacy shell markup, but left every
   dead legacy selector in `kasitek-frontend/packages/dashboard/src/lab.css`. The
   reviewed patch removes them (507 lines changed: 505 deletions and 2 split selector
   replacements).
2. **The map's responsive-block instruction depended on an unverified override.** The
   map says deleting `.lab-content` narrow padding at the max-1100 and max-767 blocks is
   safe only because `pilot-shell.css` overrides it. Verified in post-patch source:
   `pilot-shell.css:45-55` targets `.kt-app-content.lab-pilot-main > .lab-content` with
   higher specificity and sets `padding: var(--kt-pad)`, and the removed media
   declarations were also identical to the base `.lab-content` declaration
   (`padding: 0 0 var(--lab-shell-gap)`). Removal is safe with or without the override.
3. **Grouped selectors needed splitting before deletion.** `.lab-nav-item svg,
   .lab-sidebar-footer-link svg, .lab-back-link svg` mixed dead selectors with the live
   `.lab-back-link svg` stroke rule, and `.lab-icon-button` shared rule blocks with
   `.lab-theme-button`. The reviewed patch keeps `.lab-back-link svg` and the
   `.lab-icon-button` base plus hover rules rather than deleting the whole blocks.
4. **The status document became stale once `lab.css` was extended.** The tracked
   `design-retirement-application.md` still said dead legacy selectors remained in
   `lab.css` and named the old patch path. The reviewed patch updates its scope, apply
   command and remaining-CSS wording to match this review.
5. **No concrete code/API defect was found in the draft.** Static checks confirmed the
   deleted flag modules and `design-flags.test.ts` have no remaining imports; changed
   TSX files have no unused imports introduced by the deletions; every `useDesignPilotKit()`
   null guard comes after hooks in its component; `DashboardDesignProvider` is a named
   export of `theme-bridge.tsx`; `LabPanel` remains outside `DesignPilotBoundary` under
   the outer mount `ConfirmationProvider`; and all product routes remain inside a
   `DesignPilotBoundary` (including the Agency client route). No correction was needed
   beyond the CSS/doc extensions.
6. **Open verification objection.** Static reachability cannot prove visual/regression
   behavior. In particular the removed responsive shell rules, `.lab-content` padding
   duplicates, and retained unlayered `lab.css` precedence still need the scheduled
   browser/e2e sweep on shell, campaigns, content, settings, LabPanel demo mode and
   public auth/onboarding.

## Removed from `lab.css`

Only rules whose class names have no consumers in post-patch dashboard source, tests or
CSS were removed:

- Legacy background and shell: `.lab-bg`, `.lab-bg-overlay`, `.lab-shell`,
  `.lab-sidebar`, `.lab-sidebar-head`, `.lab-sidebar-body`, `.lab-sidebar-leading`,
  `.lab-sidebar-mobile`, `.lab-sidebar-footer`, `.lab-sidebar-footer-link`, and the
  legacy `.lab-sidebar`/`.lab-topbar` chrome block.
- Legacy topbar/navigation: `.lab-nav*`, `.lab-main`, `.lab-topbar`,
  `.lab-topbar .lab-mobile-menu`, `.lab-breadcrumb*`, `.lab-command-trigger*`,
  `.lab-topbar-actions`, `.lab-mobile-search`, `.lab-notification-dot`,
  `.lab-avatar-button`, `.lab-theme-button` selector references, and the
  `.lab-command-{list,item,empty}` command-palette rules.
- Unused non-shell-cleanup candidates listed by the map: `.lab-product-mark-agency`,
  `.lab-product-mark-agents`, `.lab-app-switcher*`, and
  `:root[data-lab-controls="hidden"] .lab-lab-link`.
- Legacy responsive shell rules: the max-1100 `:root` sidebar width, `.lab-topbar`,
  `.lab-command-trigger` and `.lab-content` overrides; the entire max-860 block; and
  the max-767 `.lab-topbar`, `.lab-theme-button`, `.lab-mobile-search`,
  `.lab-breadcrumb*`, `.lab-command-trigger`, `.lab-topbar-actions` and `.lab-content`
  overrides. Shared max-1100 stats/panel/inbox rules and the max-767 shared token block
  and content rules were kept.

## Residual CSS rationale

`kasitek-frontend/packages/dashboard/src/lab.css` is intentionally not deleted or
layered in this pass. It remains unlayered and outranks `@layer components`; moving or
rewriting that precedence would be a separate design-system change.

- Kept live shared rules include tokens (`:root` blocks), page/section/content
  primitives, `.lab-brand*`, `.lab-product-mark*`, `.lab-header-org*`, `.lab-kbd`,
  `.lab-back-link`, `.lab-sidebar-account`, `.lab-icon-button`, `.lab-content`,
  `.lab-content-nav`, `.lab-glass-card`, `.lab-status-dot`, `.lab-pill`,
  `.lab-route-enter`, `.lab-campaigns-table tbody tr`, and LabPanel's
  `.lab-panel-trigger` and `.lab-lab-*` rules.
- `.lab-content-nav` remains consumed by content, campaigns, inbox, contacts, sales and
  developers screens plus e2e tests; `.lab-glass-card`, `.lab-status-dot` and
  `.lab-pill` remain consumed by shared marketing/agent surfaces. LabPanel consumes the
  shared token block, `.lab-panel-trigger` and `.lab-lab-*`.
- Pre-existing unused non-shell selectors were deliberately left untouched:
  `.lab-coming-*`, `.lab-calendar-sync-head`/`.lab-calendar-sync-icon`,
  `.lab-mobile-client-list`/`.lab-mobile-client-row`, and
  `.lab-inbox-avatar.is-sm`/`.is-lg`. They are outside the legacy-shell inventory and
  need separate consumer verification before removal.
- `social.css` and `editorial.css` still consume `--lab-*` tokens; shared marketing
  surfaces still render content classes that rely on `lab.css`. Do not drop those rules
  until their consumers migrate.
- `pilot-theme.css`, `pilot-shell.css`, `pilot-topbar.css`, `theme-bridge.tsx`, the
  outer and inner `ConfirmationProvider` boundaries, shared `@kasitek-labs/ui` fallback
  APIs and `marketing-layout.css` remain intact.

## Static checks performed

- Read the map, application document and draft patch; inspected all modified TS/TSX,
  CSS and test files in an isolated applied copy.
- Confirmed no remaining source/test/CSS references to deleted flag modules, parsers or
  removed legacy shell/background/command/responsive class names outside historical
  documentation.
- Checked hook ordering in every component that gained `if (!kit) return null`, and
  checked the preserved provider/route/LabPanel boundaries listed above.
- Verified `git apply --check /tmp/kt-section8-retirement-reviewed.patch` on worktree
  HEAD `7e1a67b16` and verified a fresh archive apply matches the review copy.
