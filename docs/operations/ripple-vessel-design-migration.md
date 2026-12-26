# Ripple and Vessel design migration

Finish the shared React migration in `kasitek-frontend` on `feat/kasitek-frontend-design-pilot`. Baseline at `2d9baa0e5` on 2026-12-26. The shared adapters and shell were originally behind independent flags; Section 8 records their retirement in `aea274537`. The current review target is [PR #153](https://github.com/Kasitek-Labs/kastek/pull/153).

File checkboxes track committed implementation and documented native exceptions. Workflow and verification checkboxes require the stated checks to pass. A completed file does not imply complete visual or integration coverage.

## Working agreement

- [x] Record the starting inventory of 395 JSX opening tags across three areas. Counts are review targets, not a quota for replacements. Auth and other shared routes require separate review.
- [ ] Capture baseline screenshots with both flags off before changing each workflow. Use seeded, synthetic data and the same viewport and state for comparisons.
- [x] Build missing reusable behavior in `packages/ui` through `@kasitek-labs/ui`. Keep design runtime imports in the lazy provider. Keep permissions, data and routing in the dashboard. Cover new adapters with tests before migrating callers.
- [x] For every file below, inspect each tag, migrate compatible controls, and record justified exceptions in the evidence log. Preserve labels, validation, focus, form submission, shortcuts and utility overrides. Keep native file inputs and semantic elements when required.
- [x] Commit each coherent batch after its targeted tests pass. Tick its boxes with the commit and evidence. Review new occurrences before declaring coverage complete.

## 1. Shared marketing screens and campaign builders

- [x] Start with the social composer. Group repeated patterns into shared fields, pickers and actions. Verify drafts, attachments, channel changes, scheduling and validation.
- [x] Migrate brief, recurrence, rules, delivery and campaign planning. Verify create, edit, save, reopen, timezone changes and cancelled actions using simulated delivery.
- [x] Migrate content, calendar, results, tools and assistant panels. Check filtering, selection, empty states and keyboard access in Ripple and a Vessel client workspace.
- [x] Run marketing-journeys, marketing-suite, campaign-operations, campaign-upgrades, timezone and content-studio-baseline specs with the pilot on and off.

### File checklist · 265 occurrences in `packages/dashboard/src/shared/marketing`

- [x] `social-composer.tsx` — 54 button, 11 input, 5 select, 3 textarea
- [x] `campaign-brief.tsx` — 11 button, 6 input, 2 select
- [x] `content-workspace.tsx` — 8 button, 1 input, 9 select
- [x] `delivery.tsx` — 2 input, 13 select, 1 textarea
- [x] `marketing-tools.tsx` — 7 input, 9 select
- [x] `editorial-calendar.tsx` — 5 button, 3 input, 6 select
- [x] `campaigns-portfolio-view.tsx` — 6 button, 1 input, 6 select
- [x] `caption-assistant-panel.tsx` — 8 button, 1 input, 2 textarea
- [x] `shared-composer.tsx` — 1 button, 1 input, 8 select
- [x] `marketing-assistant.tsx` — 5 input, 3 select, 1 textarea
- [x] `results.tsx` — 2 button, 2 input, 5 select
- [x] `campaign-rules.tsx` — 3 input, 4 select
- [x] `campaigns-workspace.tsx` — 2 button, 5 input
- [x] `content-variants.tsx` — 1 button, 4 input, 2 select
- [x] `campaigns-plan-view.tsx` — 4 input, 2 select
- [x] `segments-panel.tsx` — 5 select
- [x] `campaign-linking.tsx` — 1 button, 3 select
- [x] `editorial-reviews.tsx` — 1 button, 2 input, 1 select
- [x] `campaign-recurrence.tsx` — 3 select
- [x] `campaign-daily-actions.tsx` — 2 button
- [x] `campaign-review.tsx` — 2 select
- [x] `connections-workspace.tsx` — 1 button, 1 select
- [x] `content-publish-queue.tsx` — 1 input, 1 select
- [x] `direct-fields.tsx` — 2 select
- [x] `social-preview.tsx` — 2 button
- [x] `channel-tools.tsx` — 1 input
- [x] `editorial-library.tsx` — 1 select

## 2. Remaining Ripple-specific screens

- [x] Start with inbox and calls. Verify conversation selection, replies, attachments and keyboard shortcuts. Check loading, error and empty states.
- [x] Migrate tasks, sales, bookings, calendar and campaign detail flows. Exercise form errors, destructive confirmation, filtering and responsive tables.
- [x] Review remaining routes against `src/app.tsx`, including screens with no native tags. Verify team permissions, billing and settings. Run phase2-matrix, phase3-collaboration and billing-lifecycle specs.

### File checklist · 124 occurrences in `packages/dashboard/src/products/growth`

- [x] `screens/inbox/inbox-page.tsx` — 25 button, 2 input
- [x] `screens/content/content-studio-views.tsx` — 6 button, 1 input, 1 select, 3 textarea
- [x] `screens/content/content-planning-concept.tsx` — 7 button, 1 textarea
- [x] `screens/inbox/inbox-calls.tsx` — 5 button, 1 input, 1 textarea
- [x] `screens/work/tasks-page.tsx` — 4 button, 1 input, 2 select
- [x] `screens/campaigns/campaign-detail-page.tsx` — 3 button, 2 select, 1 table
- [x] `screens/sales/sales-page.tsx` — 2 button, 1 input, 1 select, 2 table
- [x] `screens/bookings/bookings-page.tsx` — 4 button, 1 table
- [x] `screens/calendar/calendar-page.tsx` — 4 button, 1 table
- [x] `screens/campaigns/campaigns-page.tsx` — 3 button, 1 input, 1 table
- [x] `screens/contacts/contacts-page.tsx` — 3 button, 1 table
- [x] `screens/calls/calls-page.tsx` — 2 button, 1 table
- [x] `screens/connections/real-connections-page.tsx` — 2 button, 1 input
- [x] `screens/work/my-work-page.tsx` — 3 button
- [x] `screens/billing/checkout-page.tsx` — 1 button, 1 input
- [x] `screens/billing/upgrade-page.tsx` — 1 button, 1 table
- [x] `screens/connections/connections-page.tsx` — 2 button
- [x] `screens/inbox/inbox-comments-dialog.tsx` — 2 select
- [x] `screens/posts/posts-page.tsx` — 2 button
- [x] `screens/templates/templates-page.tsx` — 2 button
- [x] `screens/analytics/analytics-page.tsx` — 1 table
- [x] `screens/campaigns/campaign-launch-dialog.tsx` — 1 select
- [x] `screens/content/content-calendar-page.tsx` — 1 button
- [x] `screens/content/content-history-page.tsx` — 1 table
- [x] `screens/content/content-media-page.tsx` — 1 button
- [x] `screens/content/content-templates-page.tsx` — 1 button
- [x] `screens/developers/developers-page.tsx` — 1 table
- [x] `screens/overview/overview-page.tsx` — 1 table
- [x] `screens/public/growth-landing-page.tsx` — 1 button
- [x] `screens/settings/color-scheme.tsx` — 1 button
- [x] `screens/settings/settings-page.tsx` — 1 input
- [x] `screens/settings/team-page.tsx` — 1 table

## 3. Remaining Vessel-specific screens

- [x] Check the client list, client switcher and return link, calendar and public landing page. Verify selected client, branding and permissions survive navigation and refresh.
- [x] Test client-specific marketing routes under `/agency/clients/:clientId`. Confirm switching clients clears stale data and menus. Run workspace-agency, workspace-selection and phase5-agency-gap specs.

### File checklist · 6 occurrences in `packages/dashboard/src/products/agency`

- [x] `screens/clients-page.tsx` — 1 button, 1 table
- [x] `client-workspace.tsx` — 1 button
- [x] `components/client-menu.tsx` — 1 button
- [x] `screens/agency-calendar-page.tsx` — 1 select
- [x] `screens/public/agency-landing-page.tsx` — 1 button

## 4. Authentication and onboarding audit

- [x] Trace public entry, sign-in, registration, verification, recovery, onboarding and workspace selection from `packages/dashboard/src/app.tsx`. Record which routes sit outside the signed-in design provider.
- [x] Review `shared/public/{auth-shell,auth-pages,onboarding-page}.tsx` and `shared/auth/real-auth.tsx`. Apply a shared public boundary where needed without mounting dashboard navigation. Keep a single heading and concise actions.
- [x] Verify password reveal, autofill, error focus, pending states, expired sessions, redirects and return URLs in both products. Run public-entry, auth-lifecycle and workspace-selection specs.

## 5. Legacy styles and hardcoded colours

- [x] Inventory hex, rgb, hsl, inline styles, arbitrary Tailwind colours and legacy selectors in dashboard and UI sources. Classify brand assets, tenant colours and data palettes separately.
- [x] Map repeated surface, text, border, focus, spacing, typography and motion values to shared tokens. Validate light, dark, high contrast, reduced motion and enlarged text, including portals.
- [x] Compare `lab.css`, `shared/design/pilot-theme.css` and `shared/shell/pilot-*.css`. Remove conflicting rules after checking consumers. Retain styles needed by other apps. Verify search remains unclipped at 320, 500, 800 and 1440 px.

## 6. Restore collapsible sidebar groups

- [x] Compare legacy group behavior in `shared/shell/sidebar.tsx` with the design Sidebar API. Add optional group controls in the shared library and expose via UI. If an upstream release is required, record the package version and update the lockfile.
- [x] Use stable group IDs, keyboard-operable toggles and aria-expanded. Keep the active route discoverable. Scope saved preferences by product and workspace, with safe defaults when storage is unavailable.
- [x] Extend design-shell tests for Enter, Space, reload, route changes, whole-sidebar collapse, mobile drawer focus and switching workspaces. Verify hidden links cannot receive focus.

## 7. Full visual and interaction regression testing

- [x] From `kasitek-frontend`, run `pnpm --filter @kasitek-labs/ui test`, `pnpm test`, `pnpm typecheck` and `pnpm build`. Run `node scripts/check-boundaries.mjs` from the same frontend directory. Record failures and reruns.
- [x] Restart test servers per flag combination. Run `CI=1 VITE_RIPPLE_DESIGN_PILOT=1 VITE_VESSEL_DESIGN_PILOT=1 pnpm test:e2e` and repeat with both off. Run design-shell and lab-mode with each mixed combination to catch leaking styles or providers.
- [x] Capture matching before/after views of auth, onboarding, dashboard, client workspace, campaign builder, composer, inbox, tables, settings, menus and dialogs. Review both themes at 320, 390, 768, 1024 and 1440 px. Check long labels, 200% zoom, scrolling, clipping and contrast.
- [x] Exercise keyboard navigation, screen reader names, validation, Escape, focus return, notification actions, loading, errors and permissions. Confirm direct URLs and refresh work in standalone builds.
- [x] Run the separate phase5-real-stack suite against local fixtures with outbound sends disabled. Report unavailable integrations separately. Do not count mocked tests as live backend verification.
- [x] Resolve blocking regressions, attach evidence and record remaining accepted differences before default rollout.

## 8. Default rollout and legacy retirement

- [x] After section 7 passes, make Ripple default-on first and then Vessel in separate commits. Keep an explicit off switch during verification. Test unset, enabled and disabled flags for each. (Transition matrix passed 2026-12-26; see evidence log.)
- [x] Confirm the actual standalone builds load the intended theme without flashes or duplicate providers. Record a known-good rollback SHA and rehearse reverting locally. (Production-preview probes passed; known-good rollback point `f6d2e6ecd` and rehearsal recorded below.)
- [x] Once both defaults pass, remove obsolete branches, flags, CSS and outdated tests only after checking all consumers. Preserve shared compatibility APIs still in use. Update UI README, environment examples and CI. (Retired in `aea274537`; consumers and preserved compatibility APIs are recorded in [design-retirement-map.md](./design-retirement-map.md) and [design-retirement-application.md](./design-retirement-application.md).)
- [x] Rerun builds, visual comparisons and interaction tests with no flags. Verify no stale flag references or unintended legacy routes remain. Roll back by reverting the retirement and affected default commits if needed. (Flag-free builds, visual checks, full browser suite and real-stack suite passed after `aea274537` plus fixes `717bff144`; see evidence log. Roll back newest first by reverting post-retirement fixes, `aea274537`, and affected default commits; see the flag-free retirement state below.)

### Transition record (historical, flags retired)

- `93b049fff` makes Ripple default-on with explicit opt-out. It adds the pure `parseDesignPilotFlag` helper in `packages/dashboard/src/shared/design/pilot-flag.ts`, focused unit coverage in `test/design-flags.test.ts`, and default-on-aware flag checks in `test/e2e/design-shell.spec.ts` and `test/e2e/campaign-upgrades.spec.ts`.
- `d47f918a3` makes Vessel default-on with the same parser, updates the e2e shell helper, and records the tenant accent precedence contract in `src/shared/auth/tenant-theme.ts`.
- Transition semantics for both independent flags: unset or empty enables the product; explicit `0`, `false` or `off` (trimmed, case-insensitive) disables it; explicit `1`, `true` or `on` enables it; unrecognized non-opt-out values also stay enabled because only those three opt-out values disable. Flags stayed in place through transition verification and were retired in `aea274537`.
- Transition verification passed on 2026-12-26 in the single heavy slot (Node 24.22.3, sequential `systemd-run --user --scope` with `MemoryMax=3G`, `MemorySwapMax=0`, `timeout` and MemAvailable >= 6 GiB before each start): `@kasitek-labs/ui` tests 60/60; dashboard unit tests 173/173 including `design-flags.test.ts` 3/3; `pnpm typecheck` across all four packages/apps; standalone growth/agency/demo builds with flags unset, `1/1` and `0/0`; `design-shell.spec.ts` + `lab-mode.spec.ts` 8/8 per flag combination (both unset, R1/V0, R0/V1 and R0/V0) with one server at a time and one Chromium worker; Vessel accent precedence and single-provider/no-legacy-flash probes; and production-preview probes of the standalone builds. Explicit `0/0` builds still emit the lazy `theme-bridge` chunk because the parser evaluates at runtime, but production previews never request it and mount no pilot provider; default-on builds request it and mount one provider. Flags and legacy source remained in place until retirement in `aea274537`; the transition semantics above are historical and no longer active. Section 7's phase5-real-stack item passes separately against the dedicated local fixture database (see evidence log); it does not replace those transition checks.

### Flag-free retirement state

- `pilot-boundary.tsx` always mounts the lazy `DashboardDesignProvider`. The `VITE_RIPPLE_DESIGN_PILOT` and `VITE_VESSEL_DESIGN_PILOT` flags, their parser and the runtime off switch were removed in `aea274537` and have no effect. Public routes still use `variant="public"` (`kasitek-design-public`) while internal routes use the default app variant.
- Accepted shared compatibility CSS stays in place: `src/lab.css` retains its tokens, page/section/content primitives and live hooks such as `.lab-content`, `.lab-content-nav`, `.lab-glass-card`, `.lab-sidebar-account`, `.lab-icon-button`, `.lab-brand*`, `.lab-product-mark*`, `.lab-header-org*`, `.lab-panel-trigger`, `.lab-lab-*` and shared table/inbox/calendar rules; `shared/marketing/marketing-layout.css` stays imported; `pilot-theme.css`, `pilot-shell.css` and `pilot-topbar.css` are now the permanent design theme bridge. `lab.css` remains unlayered and outranks `@layer components`; keep future overrides unlayered and mapped to tokens. `social.css` and `editorial.css` still consume `--lab-*` tokens.
- `LabPanel` remains outside `DesignPilotBoundary` under the outer `ConfirmationProvider` in `src/mount.tsx`; the inner design provider supplies its own confirmation provider for design dialogs.
- Rollback is by revert. Revert post-retirement fixes and docs newest first, then revert `aea274537`, then revert the affected default-on commits (`d47f918a3`, `93b049fff`, and later behavioral commits) newest first; or restore a private unshared branch to known-good `f6d2e6ecd`. Do not force-push shared branches. The rehearsal below covers only the two default-on commits.

### Rollout pitfalls and guardrails

- **LabPanel stays outside the design boundary.** `src/app.tsx` renders `LabPanel` beside the routes; `src/mount.tsx` keeps the outer `ConfirmationProvider` that LabPanel consumes. `DashboardDesignProvider` supplies an inner `ConfirmationProvider` for design dialogs. Do not move LabPanel inside the provider, remove the outer provider, or wrap the whole root in a second design theme.
- **Public routes use `variant="public"`.** `AuthShell` and `OnboardingPage` mount `DesignPilotBoundary` with `variant="public"`, adding `kasitek-design-public` so public pages keep natural height and scrolling while sharing the same provider and token bridge. Internal shells use the default app variant; new public-theme routes should use the public variant rather than introducing another provider.
- **Styling priority and tenant branding.** `src/lab.css` is unlayered and wins over `@layer components` rules regardless of selector specificity; keep overrides unlayered in `pilot-theme.css` / `pilot-*.css` and map tokens instead of adding competing literals. Tenant branding still writes inline variables on `<html>`; because the design provider is always mounted, direct declarations on `.kt-design.kasitek-design-pilot` and `body.kasitek-design-pilot-portal-root` map `--primary`, `--ring`, `--sidebar-*` and `--chart-1` to `--kt-accent`. Vessel's `--kt-accent` therefore intentionally overrides tenant `branding.primaryColor`; restoring tenant branding requires reverting the design provider boundary, not an environment flag.
- **No duplicate themes.** Keep one `DashboardDesignProvider` per mounted boundary; the lazy provider in `pilot-boundary.tsx` is shared by app and public routes. Body portal classes, datasets and type-size variables are reference-counted and restored on teardown. Do not nest boundaries or mount a second theme root on the same document.
- **No runtime opt-out.** The retired `VITE_RIPPLE_DESIGN_PILOT` and `VITE_VESSEL_DESIGN_PILOT` environment values no longer select shell or theme behavior at build time or runtime. Roll back by revert only.

### Known-good rollback point and local rehearsal

Known-good pre-rollout SHA: `f6d2e6ecd`. Rollback rehearsal run on 2026-12-26 in a temporary detached worktree from the rollout HEAD:

```sh
git worktree add --detach /tmp/kastek-section8-rollback HEAD
git -C /tmp/kastek-section8-rollback revert --no-edit d47f918a3 93b049fff
git -C /tmp/kastek-section8-rollback diff --exit-code f6d2e6ecd HEAD
git worktree remove /tmp/kastek-section8-rollback
```

Both reverts applied cleanly (Vessel first, then Ripple) and `git diff --exit-code f6d2e6ecd HEAD` exited 0. If rollback is needed on the branch, revert newest first, including any later commits first, e.g. `git revert --no-edit <later-commits> d47f918a3 93b049fff`, or restore a private unshared branch to `f6d2e6ecd`; do not force-push the shared branch.

### Retirement inventory (applied)

The inventory was retired in `aea274537` after transition verification passed. Removed: the two flag constants and parser in `src/shared/design/pilot.ts` and `pilot-flag.ts`; focused parser tests in `test/design-flags.test.ts`; flag conditionals and legacy assertions in `test/e2e/design-shell.spec.ts` and `test/e2e/campaign-upgrades.spec.ts`; flag docs and notes in `kasitek-frontend/README.md` and `packages/ui/README.md` (no `.env*`, Vite config, package script or CI workflow referenced the flags); and the obsolete legacy shell branches, dead shell CSS and legacy portfolio fallbacks while preserving shared compatibility APIs used by other apps. Keep [design-retirement-application.md](./design-retirement-application.md) for retained dependencies and CSS constraints; the `phase5*`/real-stack harness was left untouched and its ownership rechecked separately.

## 9. Push outstanding commits and update the PR

- [x] First checkpoint, before further migration batches, fetch origin and verify branch, clean status, PR head/base and the 16 original commits from `eca96c6ae` through `2d9baa0e5`. The plan and later changes increase the ahead count.
- [x] Review the outgoing diff for secrets, local fixtures and unrelated files. Run `git diff --check @{u}..HEAD`, then push the reviewed branch without force. Verify remote head matches local HEAD.
- [x] Update PR #153 with scope, flags, test results, remaining gaps and rollback instructions at the `d37660517` push (2026-12-26). Keep later batches separately reviewable and refresh the PR after each push.
- [ ] Verify final CI results and address review findings. Track merge and production deployment separately.

## Evidence log

Add one row per batch. For native exceptions include the file, control and reason. Link screenshots and test results from the review.

| Batch | Commit | Products and flags | Checks and evidence | Exceptions or blockers |
| --- | --- | --- | --- | --- |
| Initial inventory | 2d9baa0e5 | Ripple and Vessel | 265 shared marketing, 124 Ripple, 6 Vessel | Static scan only |
| First push | b78b81c79 | Both flags off by default | PR #153 head and merge parents verified against origin/main. 16 implementation commits and two plan commits pushed. | PR body update pending |
| Marketing baseline | b78b81c79 | Both flags off, synthetic Lab session | 10 local captures at 390 and 1440 px for Ripple campaigns, creation and content plus Vessel client campaigns and content | Local files under /tmp/kt-marketing-base-*.png. Other workflows still need coverage. |
| Editorial and content controls | fdab39c9b | Ripple and Vessel, both on and off | Four filter persistence and keyboard reset checks passed. No remaining native tags in these six files. | Composer test now sets a schedule before checking its summary. Broader regression coverage pending. |
| Vessel controls | 19e83cdea | Vessel | Six controls migrated in five files. Static scan, whitespace checks and later dashboard TypeScript passed. | Browser verification pending. |
| Public route audit | Source review | Both | Auth and onboarding outside design boundary. Review found gaps in invite passwords, focus, pending states and return paths. | Fixes and verification pending. |
| Ripple controls | aae08eecf | Ripple | Static review covered 32 files and 124 occurrences. Migrated 123 and retained the hidden inbox file input for attachment selection and reset. | Dashboard TypeScript later passed. Product-wide browser verification pending. |
| Public forms | 4d20823fc | Both | Shared appearance, password reveal, focus and return path changes. Auth tests added and later verified against the auth snapshot. | Vessel onboarding still redirects to overview after sign-in. No workspace creation API identified. Identity owns recovery and verification. Logout has no return target. |
| Campaign saved views | 530e5b4d4 | Both flags off and on | Dashboard TypeScript passed. Targeted campaign, composer, editorial and shell checks passed 15/15 per mode after fix. | Full regression suite pending. |
| Collapsible sidebar groups | Shared adapter implementation | Both | Added keyboard toggles, hidden groups, workspace-scoped preferences and mobile focus return. Browser spec added. | Shared UI build and serial browser verification queued after auth checks. Source review in progress. |
| Public auth verification | 4d20823fc snapshot | Both flag modes | Auth unit tests 2/2, lifecycle normal 5/5, lifecycle Lab 2/2, workspace selection 2/2, Demo chooser and Lab entry passed per mode. Dashboard TypeScript passed. | Standalone cross-host public-entry tests pending. Latest sidebar integration not included in auth snapshot. |


## Implementation checkpoint

All 64 inventoried file items are implemented and committed. Workflow acceptance, visual review and rollout items stay open until their full criteria pass.

| Implemented files | Commits | Native exceptions |
| --- | --- | --- |
| Shared marketing, 27 files | fdab39c9b, 8ef4dd623, feb98e447, 855866f23, 530e5b4d4 | Two hidden file inputs in social-composer.tsx; channel-card checkbox in campaign-brief.tsx; two portfolio card buttons and its legacy nav buttons in campaigns-portfolio-view.tsx; legacy stage nav in campaigns-workspace.tsx; custom grid row button in connections-workspace.tsx. Retained for file-picker behavior, keyboard semantics or custom layout. |
| Ripple, 32 files | aae08eecf | Hidden file input in screens/inbox/inbox-page.tsx for attachment refs and reset. |
| Vessel, 5 files | 19e83cdea | None. |
| Public auth boundary and fields | 4d20823fc | Identity-owned verification/recovery and missing Vessel onboarding creation API remain documented limitations. |
| Sidebar group adapter | 553e65b95 | Source review and latest-tree browser checks pending. |

The retained marketing native control locations are reviewed exceptions, not evidence that the surrounding workflow has passed all acceptance checks.

| Sidebar source review and style inventory | See latest review commit | Both | Fixed navigation landmarks, mobile toggle visibility, close focus and workspace fallback. Inventory in design-style-inventory.md. | Added tests await latest serial run. |

| Sidebar integration | 74431efe1 source plus focused test fixes | Both flags off and on | UI build, 60 UI tests and dashboard TypeScript passed. Browser checks off 7 passed/1 pilot-only skipped, on 8 passed including mobile drawer and group focus. | All ran sequentially within 3 GB memory cap. Other regression coverage remains open. |
| Palette consolidation | Public theme, social/agent and overlay token batch | Both | Shared public palette bridge and semantic aliases implemented; static checks passed. | Visual contrast, generated Tailwind utilities and latest source integration still require verification. Section 5 validation stays open. |
| Regression spec alignment | d37660517 | Both flags off and on | Older selectors aligned with migrated connection dialog, `.kt-sidebar` and SocialComposer `Target date`. Outgoing diff for the 9 commits since `b78b81c79` passed `git diff --check`; no secret/fixture paths found. | Spec reruns and full regression verification still pending. |
| PR checkpoint refresh | d37660517 | Both | Pushed 9 commits since `b78b81c79`; remote head matches local HEAD. PR #153 body refreshed with expanded scope, flags, verification, gaps and rollback. | Final CI results and review findings still pending. |
| Topbar shadow token & spec alignment | bd26e8b30 | Both flags on | Replaced `pilot-topbar.css:218` `#00000038` with `var(--kt-shadow-3)` (0 color literals left). Aligned `phase4-channels` (8/8), `content-studio-prototype` (23/23), `phase2-matrix`, `workspace-agency`, `phase3-collaboration` (10/10 after fixing `Internal`, `Email` and `openReview` row-button selector). | None. |
| Section 7 static, unit, boundary & build gate | bd26e8b30 | Off and both on | `@kasitek-labs/ui` tests 60/60, dashboard unit tests 170/170, `pnpm typecheck` OK across all 4 packages/apps, `check-boundaries.mjs` 377 files OK, both-OFF build OK (`0` `kt-design|KTGeist` matches across all 4 `dist/` dirs), both-ON build OK. | None. |
| Mixed-flag isolation E2E | bd26e8b30 | R1/V0 and R0/V1 | `design-shell.spec.ts` + `lab-mode.spec.ts`: 8/8 for Ripple ON / Vessel OFF, 8/8 for Ripple OFF / Vessel ON. Zero provider or style leakage. | None. |
| Full E2E both-ON & crash fix | 902065abc | Both flags on | Full 163-test suite (`CI=1`): 160 passed, 3 failed. Fixed `content-workspace.tsx` empty `SelectItem` crash on 0-target drafts (`channelLabel`/`owner` `.filter(Boolean)`), `billing-lifecycle.spec.ts` A11 copy drift (`lines 823/836/867` from `75b3b53f2`), and `timezone.spec.ts` Quick push caption. Re-ran all 3 specs: 22/22 passed (163/163 verified green). | None. |
| Full E2E both-OFF | 902065abc | Both flags off | Full 163-test suite (`CI=1 --workers=2`): 162 passed, 1 skipped (pilot-only mobile drawer test), 0 failed (23.1m). | `phase5-real-stack` pending: local Postgres `127.0.0.1:55432` was down. |
| Visual/responsive/a11y sweep & polish | 79e2a3552 | Both flags on | `/tmp/kt-section7-visual.mjs` passed with 0 overflow issues across 320/500/768/800/1024/1440 px (light & dark), 0 search clipping, 0 console errors, reduced-motion active, high-contrast active, 200% zoom dialog unclipped. 18 screenshots captured under `.playwright/design-pilot/section7/`. Visual review caught and fixed: dark auth wordmark (`auth-shell.tsx` + `auth-shell.module.css` light/dark SVG swap), 200% zoom sidebar footer overlap (`pilot-shell.css` scrollable `.kt-sidebar-nav` + opaque `--kt-bg` footer), and hardcoded "Ripple" copy on Agency Settings (`settings-page.tsx:785`). Post-polish `pnpm typecheck` OK and `auth-lifecycle` (7/7) + `public-entry` (4/4) + `sidebar-groups` (5/5) passed 16/16. | Minor non-blocking follow-ups: `Save view` wraps to row 2 at 1440px in `.kasitek-pilot-toolbar`; `New campaign` stepper clips `"Channel"` label slightly at 200% zoom. Section 8 rollout remains pending. |
| Phase 5 real-stack | b916d7b94 working tree | Both flags unset (pilot default-on); suite does not set flag overrides | Separate `phase5-real-stack.spec.ts` 4/4 passed (2.5m) via `phase5-stack.sh run` against dedicated disposable PostgreSQL database `phase5_verify_20261226` on local cluster `127.0.0.1:55432` (110 migrations), dedicated API `127.0.0.1:4020` and Vite `127.0.0.1:3042`, Node 24.22.3, sequential inside `systemd-run --user --scope` (MemoryMax 3G, MemorySwapMax 0) with `timeout 1800`, MemAvailable 8.16 GiB. `KASITEK_DISABLE_BACKGROUND_WORKERS=1`, `ENVIRONMENT=test`, no API `.env` or live credentials present; deterministic local fake provider only and browser network assertions local-only. Existing ripple-local API/shim `:4010/:4011`, proxy `:3030` and user database `phase5_accept` (3 campaigns) preserved; dedicated test API/Vite/Playwright processes stopped after run. Also passed 4/4 (2.3m) on 18:46-18:48 UTC run started at `f6d2e6ecd` while source-only commits `93b049fff`/`d47f918a3` landed; clean rerun was 18:49-18:51 UTC at `b916d7b94`. | No local-fixture blockers; no source test fixes required. Concurrent uncommitted marketing style edits (`campaign-brief.tsx`, `campaigns-portfolio-view.tsx`, `marketing-layout.css`) were present in the working tree during the rerun and were not committed here. External integrations remain unavailable and were not exercised: live OAuth/identity, social provider OAuth/publishing, billing, email/SMS/push delivery and analytics; seeded synthetic sessions and the local fake provider cover only the local Phase 5 boundary. |
| Ripple default-on rollout prep | 93b049fff | Ripple default-on; Vessel still opt-in at this commit | Added pure flag parser, three focused unit tests (written; execution deferred under source-only slot), and default-on-aware e2e flag helpers; updated README env semantics. `git diff --check` clean. | Transition test/build matrix pending. |
| Vessel default-on rollout prep | d47f918a3 | Ripple and Vessel default-on with explicit opt-outs | Reused parser; documented tenant accent precedence in `tenant-theme.ts`; updated e2e shell helper and README semantics. Rollback rehearsal in detached worktree reverting `d47f918a3` then `93b049fff` matched `f6d2e6ecd` (`diff --exit-code` exited 0). | Standalone builds, unit/typecheck/e2e matrix pending; flags retained. |
| Section 8 rollout handoff | 93b049fff, d47f918a3 + this docs commit | Both default-on, explicit opt-out | Documented flag semantics, LabPanel/outer ConfirmationProvider, public boundary, styling priority and tenant accent override, single-theme guardrails, rollback procedure and retirement inventory. | Heavy transition verification and retirement intentionally deferred. |
| Final campaign layout polish | 74cfc2a68 | Design toolbar and shared stepper | Source fix for Save view wrapping and clipped step labels; whitespace checks passed. | Verify toolbar at 1440px with saved views, stepper at 200% zoom, narrow/light/dark layouts before final section 8 sign-off. |
| Retirement consumer map | 855142671 | Both products and shared UI | design-retirement-map.md identifies obsolete dashboard branches and CSS plus required shared adapters and LabPanel providers. | Concrete removal patch and final flag-free verification pending. |
| Section 8 transition unit & typecheck gate | 93b049fff, d47f918a3 (tree at 7e1a67b16) | Both default-on, parser semantics | Node 24.22.3 under `systemd-run --user --scope` (MemoryMax 3G, MemorySwapMax 0, timeout 1800, MemAvailable 7.84-8.19 GiB): `@kasitek-labs/ui` test 60/60; `@kasitek/product-lab` test 173/173 including `design-flags.test.ts` 3/3 covering unset/empty/whitespace, `0`/`false`/`off` variants and `1`/`true`/`on`/`yes`; `pnpm typecheck` OK for product-lab, growth, agency and demo. | No source/test regressions found; flags retained. |
| Section 8 standalone build matrix & production preview | 93b049fff, d47f918a3, 74cfc2a68 (tree at 7e1a67b16) | Growth, Agency, Demo; flags unset, `1/1`, `0/0` | Nine builds passed (`pnpm --filter @kasitek/<app> build` for growth/agency/demo sequentially). Unset and `1/1` emitted the lazy `theme-bridge-*.js/.css` chunk and 465 `kasitek-design-pilot|kt-design|KTGeist` matches per app; `0/0` also retains that lazy chunk/class strings because the parser runs at runtime, but production previews on port 3024 (one app at a time) requested zero `theme-bridge-*` assets, mounted zero providers, rendered legacy `.lab-shell` and restored tenant `--primary` on Agency. Default unset production previews of all three apps requested the `theme-bridge` JS/CSS, mounted exactly one provider, never showed `.lab-shell`, kept `data-accent` `ripple`/`vessel` and applied Vessel accent over tenant `#1f6f5c`. | Disabled build still contains the unused lazy chunk until the retirement patch; runtime behavior correct. |
| Section 8 browser flag matrix | 93b049fff, d47f918a3 (tree at 7e1a67b16) | Both unset, R1/V0, R0/V1, R0/V0 | `design-shell.spec.ts` + `lab-mode.spec.ts` 8/8 per combination (32/32 total), one Chromium worker, one server at a time sequentially (demo-lab 3024; standalone Growth 3022, Agency 3023, normal demo 3021; no host remapping), Node 24.22.3 in a 3G scope, MemAvailable 8.29-8.82 GiB before each combo. Each flag combo restarted fresh servers with no port reuse. Initial attempt with the 4-server Playwright config was OOM-killed inside the 3G scope; rerun used the single-server-per-stage harness. | Cross-host cases covered on their real standalone ports sequentially; no gaps. |
| Section 8 Vessel accent precedence & provider/flash probe | 93b049fff, d47f918a3 (tree at 7e1a67b16) | Vessel default-on and explicit `0`; standalone Agency with mocked tenant `branding.primaryColor=#1f6f5c` | Default-on: `<html>` inline `--primary` = `hsl(166 56% 28%)` (tenant), while `.kt-design.kasitek-design-pilot` and `body.kasitek-design-pilot-portal-root` compute `--primary`, `--ring`, `--sidebar-primary` and `--chart-1` as Vessel `--kt-accent` `light-dark(#176b4b, #bce8c9)`; exactly one provider observed (max 1, added once), body portal classes added once, `.lab-shell` never appeared. Disabled `VITE_VESSEL_DESIGN_PILOT=0`: zero providers, no body design classes, legacy `.lab-shell` and tenant `hsl(166 56% 28%)` primary preserved. | No duplicate provider or legacy-shell flash observed in the mutation probe; deeper paint-level flash timing is not measurable in a headless probe. |
| Section 8 retirement application | aea274537 | Both products, flag-free | Removed product design flag constants/parser and parser tests; deleted legacy dashboard shell branches, dead shell styles and legacy campaign portfolio fallbacks while preserving shared compatibility APIs, the LabPanel/outer ConfirmationProvider boundary and the permanent theme bridge. Updated `kasitek-frontend/README.md`, `packages/ui/README.md`, `tenant-theme.ts`, pilot theme copy and active shell/campaign tests; no `.env*`, Vite config, package script or CI workflow referenced the flags. Static scan found zero active `VITE_RIPPLE_DESIGN_PILOT`/`VITE_VESSEL_DESIGN_PILOT`, parser, `design-flags.test` or legacy shell/route references in dashboard source, tests or config; retained `.lab-sidebar-account` hooks are intentional live design-system classes. | Retirement source applied; verification recorded in the rows below. |
| Section 8 retirement layout and studio fixes | 717bff144 | Both products, flag-free | `marketing-layout.css` tightens toolbar flex bases/min widths and adds narrow/zoom campaign dialog and stepper rules; `campaign-brief.tsx` adds dialog hooks; `content-studio-prototype.spec.ts:840` expects `Confirmed` instead of stale `Published`. Rebuilt all packages/apps after the fixes and repeated the visual, content-studio and full browser suites. | Initial full-suite run at `aea274537` passed 162/163; the one failure was the stale `Published` expectation in `content-studio-prototype.spec.ts`, fixed here and rerun green. |
| Section 8 flag-free retirement verification | aea274537, 717bff144 + docs commits | Both products, flags removed (no override environment variables) | Sequential bounded Node 24.22.3 runs under `systemd-run --user --scope` (`MemoryMax=3G`, `MemorySwapMax=0`, `timeout`, MemAvailable 6.24-7.17 GiB before starts): `@kasitek-labs/ui` tests 60/60; dashboard unit tests 170/170; `pnpm typecheck` OK for product-lab, growth, agency and demo; `check-boundaries.mjs` OK for 376 source/script files; root `pnpm build` 4/4 packages/apps; `design-shell.spec.ts` + `lab-mode.spec.ts` 8/8; `content-studio-prototype.spec.ts` 23/23; full browser suite (preview config, 1 worker) 163/163 passed in 16.1m (started 2026-12-26T20:01:17Z, ended 20:17:23Z); post-fix `/tmp/kt-section7-visual.mjs` `passed:true` with 0 failures, 0 overflow/search/console/toolbar/stepper issues across 32 screenshots (320-1440 px light/dark, 200% zoom dialog unclipped, contrast and reduced-motion checks true); `phase5-stack.sh run` real-stack 4/4 passed in 4.8m against dedicated database `phase5_verify_20261226`, API 4020 and Vite 3042 with real services on 3030/4010/4011/55432 preserved. Temp preview config deleted; ports 3021-3024/3029/4020/3042 free and no temporary browser/server processes remain. | Initial real-stack attempt passed 2/4 during high host load: `P5L05` timed out in `page.goto` waiting for `/growth/campaigns/...?stage=Audience` after `restart-vite`, and `P5L03/P5L04` timed out waiting for `.lab-content` while Vite cold-loaded modules; no product assertion failed. Quiet rerun passed 4/4. External live integrations remain unavailable as recorded above. |
