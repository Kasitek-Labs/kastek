# Ripple and Vessel design migration

Finish the shared React migration in `kasitek-frontend` on `feat/kasitek-frontend-design-pilot`. Baseline at `2d9baa0e5` on 2026-12-26. The shared adapters and shell are already behind independent flags. The current review target is [PR #153](https://github.com/Kasitek-Labs/kastek/pull/153).

## Working agreement

- [x] Record the starting inventory of 395 JSX opening tags across three areas. Counts are review targets, not a quota for replacements. Auth and other shared routes require separate review.
- [ ] Capture baseline screenshots with both flags off before changing each workflow. Use seeded, synthetic data and the same viewport and state for comparisons.
- [ ] Build missing reusable behavior in `packages/ui` through `@kasitek-labs/ui`. Keep design runtime imports in the lazy provider. Keep permissions, data and routing in the dashboard. Cover new adapters with tests before migrating callers.
- [ ] For every file below, inspect each tag, migrate compatible controls, and record justified exceptions in the evidence log. Preserve labels, validation, focus, form submission, shortcuts and utility overrides. Keep native file inputs and semantic elements when required.
- [ ] Commit each coherent batch after its targeted tests pass. Tick its boxes with the commit and evidence. Review new occurrences before declaring coverage complete.

## 1. Shared marketing screens and campaign builders

- [ ] Start with the social composer. Group repeated patterns into shared fields, pickers and actions. Verify drafts, attachments, channel changes, scheduling and validation.
- [ ] Migrate brief, recurrence, rules, delivery and campaign planning. Verify create, edit, save, reopen, timezone changes and cancelled actions using simulated delivery.
- [ ] Migrate content, calendar, results, tools and assistant panels. Check filtering, selection, empty states and keyboard access in Ripple and a Vessel client workspace.
- [ ] Run marketing-journeys, marketing-suite, campaign-operations, campaign-upgrades, timezone and content-studio-baseline specs with the pilot on and off.

### File checklist · 265 occurrences in `packages/dashboard/src/shared/marketing`

- [ ] `social-composer.tsx` — 54 button, 11 input, 5 select, 3 textarea
- [ ] `campaign-brief.tsx` — 11 button, 6 input, 2 select
- [x] `content-workspace.tsx` — 8 button, 1 input, 9 select
- [ ] `delivery.tsx` — 2 input, 13 select, 1 textarea
- [ ] `marketing-tools.tsx` — 7 input, 9 select
- [x] `editorial-calendar.tsx` — 5 button, 3 input, 6 select
- [ ] `campaigns-portfolio-view.tsx` — 6 button, 1 input, 6 select
- [ ] `caption-assistant-panel.tsx` — 8 button, 1 input, 2 textarea
- [ ] `shared-composer.tsx` — 1 button, 1 input, 8 select
- [ ] `marketing-assistant.tsx` — 5 input, 3 select, 1 textarea
- [ ] `results.tsx` — 2 button, 2 input, 5 select
- [ ] `campaign-rules.tsx` — 3 input, 4 select
- [ ] `campaigns-workspace.tsx` — 2 button, 5 input
- [x] `content-variants.tsx` — 1 button, 4 input, 2 select
- [ ] `campaigns-plan-view.tsx` — 4 input, 2 select
- [ ] `segments-panel.tsx` — 5 select
- [ ] `campaign-linking.tsx` — 1 button, 3 select
- [x] `editorial-reviews.tsx` — 1 button, 2 input, 1 select
- [ ] `campaign-recurrence.tsx` — 3 select
- [ ] `campaign-daily-actions.tsx` — 2 button
- [ ] `campaign-review.tsx` — 2 select
- [ ] `connections-workspace.tsx` — 1 button, 1 select
- [x] `content-publish-queue.tsx` — 1 input, 1 select
- [ ] `direct-fields.tsx` — 2 select
- [ ] `social-preview.tsx` — 2 button
- [ ] `channel-tools.tsx` — 1 input
- [x] `editorial-library.tsx` — 1 select

## 2. Remaining Ripple-specific screens

- [ ] Start with inbox and calls. Verify conversation selection, replies, attachments and keyboard shortcuts. Check loading, error and empty states.
- [ ] Migrate tasks, sales, bookings, calendar and campaign detail flows. Exercise form errors, destructive confirmation, filtering and responsive tables.
- [ ] Review remaining routes against `src/app.tsx`, including screens with no native tags. Verify team permissions, billing and settings. Run phase2-matrix, phase3-collaboration and billing-lifecycle specs.

### File checklist · 124 occurrences in `packages/dashboard/src/products/growth`

- [ ] `screens/inbox/inbox-page.tsx` — 25 button, 2 input
- [ ] `screens/content/content-studio-views.tsx` — 6 button, 1 input, 1 select, 3 textarea
- [ ] `screens/content/content-planning-concept.tsx` — 7 button, 1 textarea
- [ ] `screens/inbox/inbox-calls.tsx` — 5 button, 1 input, 1 textarea
- [ ] `screens/work/tasks-page.tsx` — 4 button, 1 input, 2 select
- [ ] `screens/campaigns/campaign-detail-page.tsx` — 3 button, 2 select, 1 table
- [ ] `screens/sales/sales-page.tsx` — 2 button, 1 input, 1 select, 2 table
- [ ] `screens/bookings/bookings-page.tsx` — 4 button, 1 table
- [ ] `screens/calendar/calendar-page.tsx` — 4 button, 1 table
- [ ] `screens/campaigns/campaigns-page.tsx` — 3 button, 1 input, 1 table
- [ ] `screens/contacts/contacts-page.tsx` — 3 button, 1 table
- [ ] `screens/calls/calls-page.tsx` — 2 button, 1 table
- [ ] `screens/connections/real-connections-page.tsx` — 2 button, 1 input
- [ ] `screens/work/my-work-page.tsx` — 3 button
- [ ] `screens/billing/checkout-page.tsx` — 1 button, 1 input
- [ ] `screens/billing/upgrade-page.tsx` — 1 button, 1 table
- [ ] `screens/connections/connections-page.tsx` — 2 button
- [ ] `screens/inbox/inbox-comments-dialog.tsx` — 2 select
- [ ] `screens/posts/posts-page.tsx` — 2 button
- [ ] `screens/templates/templates-page.tsx` — 2 button
- [ ] `screens/analytics/analytics-page.tsx` — 1 table
- [ ] `screens/campaigns/campaign-launch-dialog.tsx` — 1 select
- [ ] `screens/content/content-calendar-page.tsx` — 1 button
- [ ] `screens/content/content-history-page.tsx` — 1 table
- [ ] `screens/content/content-media-page.tsx` — 1 button
- [ ] `screens/content/content-templates-page.tsx` — 1 button
- [ ] `screens/developers/developers-page.tsx` — 1 table
- [ ] `screens/overview/overview-page.tsx` — 1 table
- [ ] `screens/public/growth-landing-page.tsx` — 1 button
- [ ] `screens/settings/color-scheme.tsx` — 1 button
- [ ] `screens/settings/settings-page.tsx` — 1 input
- [ ] `screens/settings/team-page.tsx` — 1 table

## 3. Remaining Vessel-specific screens

- [ ] Check the client list, client switcher and return link, calendar and public landing page. Verify selected client, branding and permissions survive navigation and refresh.
- [ ] Test client-specific marketing routes under `/agency/clients/:clientId`. Confirm switching clients clears stale data and menus. Run workspace-agency, workspace-selection and phase5-agency-gap specs.

### File checklist · 6 occurrences in `packages/dashboard/src/products/agency`

- [ ] `screens/clients-page.tsx` — 1 button, 1 table
- [ ] `client-workspace.tsx` — 1 button
- [ ] `components/client-menu.tsx` — 1 button
- [ ] `screens/agency-calendar-page.tsx` — 1 select
- [ ] `screens/public/agency-landing-page.tsx` — 1 button

## 4. Authentication and onboarding audit

- [x] Trace public entry, sign-in, registration, verification, recovery, onboarding and workspace selection from `packages/dashboard/src/app.tsx`. Record which routes sit outside the signed-in design provider.
- [ ] Review `shared/public/{auth-shell,auth-pages,onboarding-page}.tsx` and `shared/auth/real-auth.tsx`. Apply a shared public boundary where needed without mounting dashboard navigation. Keep a single heading and concise actions.
- [ ] Verify password reveal, autofill, error focus, pending states, expired sessions, redirects and return URLs in both products. Run public-entry, auth-lifecycle and workspace-selection specs.

## 5. Legacy styles and hardcoded colours

- [ ] Inventory hex, rgb, hsl, inline styles, arbitrary Tailwind colours and legacy selectors in dashboard and UI sources. Classify brand assets, tenant colours and data palettes separately.
- [ ] Map repeated surface, text, border, focus, spacing, typography and motion values to shared tokens. Validate light, dark, high contrast, reduced motion and enlarged text, including portals.
- [ ] Compare `lab.css`, `shared/design/pilot-theme.css` and `shared/shell/pilot-*.css`. Remove conflicting rules after checking consumers. Retain styles needed by other apps. Verify search remains unclipped at 320, 500, 800 and 1440 px.

## 6. Restore collapsible sidebar groups

- [ ] Compare legacy group behavior in `shared/shell/sidebar.tsx` with the design Sidebar API. Add optional group controls in the shared library and expose via UI. If an upstream release is required, record the package version and update the lockfile.
- [ ] Use stable group IDs, keyboard-operable toggles and aria-expanded. Keep the active route discoverable. Scope saved preferences by product and workspace, with safe defaults when storage is unavailable.
- [ ] Extend design-shell tests for Enter, Space, reload, route changes, whole-sidebar collapse, mobile drawer focus and switching workspaces. Verify hidden links cannot receive focus.

## 7. Full visual and interaction regression testing

- [ ] From `kasitek-frontend`, run `pnpm --filter @kasitek-labs/ui test`, `pnpm test`, `pnpm typecheck` and `pnpm build`. Run `node scripts/check-boundaries.mjs` from the same frontend directory. Record failures and reruns.
- [ ] Restart test servers per flag combination. Run `CI=1 VITE_RIPPLE_DESIGN_PILOT=1 VITE_VESSEL_DESIGN_PILOT=1 pnpm test:e2e` and repeat with both off. Run design-shell and lab-mode with each mixed combination to catch leaking styles or providers.
- [ ] Capture matching before/after views of auth, onboarding, dashboard, client workspace, campaign builder, composer, inbox, tables, settings, menus and dialogs. Review both themes at 320, 390, 768, 1024 and 1440 px. Check long labels, 200% zoom, scrolling, clipping and contrast.
- [ ] Exercise keyboard navigation, screen reader names, validation, Escape, focus return, notification actions, loading, errors and permissions. Confirm direct URLs and refresh work in standalone builds.
- [ ] Run the separate phase5-real-stack suite against local fixtures with outbound sends disabled. Report unavailable integrations separately. Do not count mocked tests as live backend verification.
- [ ] Resolve blocking regressions, attach evidence and record remaining accepted differences before default rollout.

## 8. Default rollout and legacy retirement

- [ ] After section 7 passes, make Ripple default-on first and then Vessel in separate commits. Keep an explicit off switch during verification. Test unset, enabled and disabled flags for each.
- [ ] Confirm the actual standalone builds load the intended theme without flashes or duplicate providers. Record a known-good rollback SHA and rehearse reverting locally.
- [ ] Once both defaults pass, remove obsolete branches, flags, CSS and outdated tests only after checking all consumers. Preserve shared compatibility APIs still in use. Update UI README, environment examples and CI.
- [ ] Rerun builds, visual comparisons and interaction tests with no flags. Verify no stale flag references or unintended legacy routes remain. Roll back by reverting the retirement and affected default commits if needed.

## 9. Push outstanding commits and update the PR

- [x] First checkpoint, before further migration batches, fetch origin and verify branch, clean status, PR head/base and the 16 original commits from `eca96c6ae` through `2d9baa0e5`. The plan and later changes increase the ahead count.
- [x] Review the outgoing diff for secrets, local fixtures and unrelated files. Run `git diff --check @{u}..HEAD`, then push the reviewed branch without force. Verify remote head matches local HEAD.
- [ ] Update PR #153 with scope, flags, screenshots, test results, remaining gaps and rollback instructions. Keep later batches separately reviewable and refresh the PR after each push.
- [ ] Verify final CI results and address review findings. Track merge and production deployment separately.

## Evidence log

Add one row per batch. For native exceptions include the file, control and reason. Link screenshots and test results from the review.

| Batch | Commit | Products and flags | Checks and evidence | Exceptions or blockers |
| --- | --- | --- | --- | --- |
| Initial inventory | 2d9baa0e5 | Ripple and Vessel | 265 shared marketing, 124 Ripple, 6 Vessel | Static scan only |
| First push | b78b81c79 | Both flags off by default | PR #153 head and merge parents verified against origin/main. 16 implementation commits and two plan commits pushed. | PR body update pending |
| Marketing baseline | b78b81c79 | Both flags off, synthetic Lab session | 10 local captures at 390 and 1440 px for Ripple campaigns, creation and content plus Vessel client campaigns and content | Local files under /tmp/kt-marketing-base-*.png. Other workflows still need coverage. |
| Editorial and content controls | fdab39c9b | Ripple and Vessel, both on and off | Four filter persistence and keyboard reset checks passed. No remaining native tags in these six files. | Broader composer test expects summary on unscheduled draft. Workflow review pending. |
| Vessel controls | 19e83cdea | Vessel | Six controls migrated in five files. Static scan and whitespace checks passed. | Browser verification pending. |
| Public route audit | Source review | Both | Auth and onboarding outside design boundary. Review found gaps in invite passwords, focus, pending states and return paths. | Fixes and verification pending. |
| Ripple controls | aae08eecf | Ripple | Static review covered 32 files and 124 occurrences. Migrated 123 and retained the hidden inbox file input for attachment selection and reset. | Type and browser verification pending. |
| Public forms | 4d20823fc | Both | Shared appearance, password reveal, focus and return path changes. Tests added, execution pending. | Vessel onboarding still redirects to overview after sign-in. No workspace creation API identified. Identity owns recovery and verification. Logout has no return target. |
| Campaign saved views | 530e5b4d4 | Both flags off and on | Dashboard TypeScript passed. Targeted campaign, composer, editorial and shell checks passed 15/15 per mode after fix. | Full regression suite pending. |
| Collapsible sidebar groups | Shared adapter implementation | Both | Added keyboard toggles, hidden groups, workspace-scoped preferences and mobile focus return. Browser spec added. | Shared UI build and serial browser verification queued after auth checks. Source review in progress. |
| Public auth verification | 4d20823fc snapshot | Both flag modes | Auth unit tests 2/2, lifecycle normal 5/5, lifecycle Lab 2/2, workspace selection 2/2, Demo chooser and Lab entry passed per mode. Dashboard TypeScript passed. | Standalone cross-host public-entry tests pending. Latest sidebar integration not included in auth snapshot. |
