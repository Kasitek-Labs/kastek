# Product Lab

A clickable UI prototype for Growth and Agency. Both share the same shell, navigation primitives, theme, and command palette. The component catalog is available only in the demo host's explicit Lab mode. The marketing suite uses tenant-isolated local data for each product.

## Simulation scope and boundaries

- **UI & interactive prototype only**: local mock data stored in browser `localStorage`, with zero backend APIs, zero external network requests, zero live sends, zero ad spend, and zero real OAuth flows.
- **No developer app / BYOA configuration**: there are no developer app credentials, provider app overrides, OAuth client settings, or migration previews anywhere in Product Lab. Connections simulate selecting a social account/page, connected state, expired access, reconnect, and disconnect per workspace or agency client.

## Run

```bash
pnpm install
pnpm dev:product-lab
```

Open <http://127.0.0.1:3020>.

```bash
pnpm build:product-lab
pnpm --filter @kasitek/product-lab typecheck
pnpm --filter @kasitek/product-lab test
pnpm --filter @kasitek/product-lab test:e2e
pnpm verify:boundaries
```

The Playwright config starts its own Vite server on port 3021. The E2E suite covers all baseline journeys plus the five Marketing UI review walkthroughs below and fails if the browser makes any request outside the local app.

## Marketing routes

Growth:

- `/growth/campaigns` — portfolio, lifecycle (`Active`, `Scheduled`, `Planning`, `Paused`, `Completed`, `Cancelled`) separated from duration (`Open-ended` vs `Fixed window`), objective & duration filters, playbooks, schedules, and new/duplicate campaign
- `/growth/campaigns?new=1` — guided campaign creation with neutral defaults (no forced Sales/WhatsApp defaults) and multi-channel selection with inline connection health
- `/growth/campaigns/:id?stage=Overview` — campaign workspace, active programme review & pacing for open-ended campaigns, pause, resume with missed-work review, and operational closure
- `/growth/campaigns/:id?stage=Plan` — brief, phases, tasks, dependencies, date shifts, recurrence
- `/growth/campaigns/:id?stage=Audience` — direct-channel recipient rules, eligibility, CSV import, reviewed audience (hidden for public-only social/blog/landing-page campaigns)
- `/growth/campaigns/:id?stage=Content` — campaign content and format-specific composer
- `/growth/campaigns/:id?stage=Review` — version-pinned approvals, inline revision diff (`vN -> vM`), comments, internal vs client-visible controls
- `/growth/campaigns/:id?stage=Launch` — readiness, per-destination publishing receipts, partial-failure recovery, unknown-outcome reconciliation
- `/growth/campaigns/:id?stage=Results` — separated 3-level measurement (Level 1 Fulfilment, Level 2 Publication & delivery evidence, Level 3 Content & campaign outcomes with `Unknown` on disconnected insights)
- `/growth/content?view=overview|series|calendar|content|reviews|library|publish` — editorial workspace, independent editorial series, non-truncated filterable calendar with single-vs-future edition move dialog, and reviews
- `/growth/connections` — simulated workspace social & messaging account/page connections (select account, expire access, reconnect, disconnect)
- `/growth/templates` — provider template library
- `/growth/analytics` — workspace-wide 3-level marketing analytics
- `/growth/contacts` — linked contact records

Agency:

- `/agency/overview` — cross-client portfolio aggregating pending client approvals, overdue items, expired/disconnected client accounts, publishing failures, and retainer fulfilment
- `/agency/clients/:clientId/overview` — client overview with retainer commitments (distinct approved creatives counted once regardless of destination count or retries) and separated delivery exceptions
- `/agency/clients/:clientId/campaigns` — client-scoped campaigns portfolio
- `/agency/clients/:clientId/campaigns/:campaignId` — client-scoped campaign workspace
- `/agency/clients/:clientId/content` — client-scoped editorial workspace, series, calendar, and phone-friendly client review
- `/agency/clients/:clientId/templates` — client-scoped template library
- `/agency/clients/:clientId/analytics` — client-scoped 3-level measurement with client-safe preview and account lead report sign-off
- `/agency/clients/:clientId/settings` — client-isolated simulated social & messaging connections

## Review walkthroughs

### 1. Independent weekly series & calendar moves (Monday Menu)

1. Open `/growth/content?view=series`.
2. Create a new series (or pick **Monday Menu**) without creating a campaign, then click **Draft next edition**.
3. Save the draft and open **Calendar** (`/growth/content?view=calendar`).
4. Inspect the non-truncated calendar chips (title, local time + timezone, destination account, status, series badge) and filter by Scope/Series.
5. Select the edition, choose a new date/time, click **Move selected**, and choose **Move this edition only** or **Move this and future editions** after reviewing the impact preview.

### 2. Public-only social promotion & per-destination recovery (Weekend Social Offer)

1. Open `/growth/campaigns` and click **New campaign**.
2. Choose **Quick send**, select an objective (e.g. **Promotion**), check **Social post** only (no WhatsApp or Email), and create the campaign.
3. Confirm it opens straight into **Content** and hides the **Audience** stage (visiting `?stage=Audience` shows non-blocking guidance instead of blocking on contacts).
4. Complete the social post with Instagram + Facebook destinations, submit for review, approve, and open **Launch**.
5. Set Facebook to **Simulate failure**, click **Publish now**, and confirm. Instagram records an independent receipt (`rcpt_...`), Facebook fails, and the item shows **Partial · Needs recovery** (never collapsed to Published).
6. Clear Facebook failure and click **Retry Facebook**. Only Facebook is retried; Instagram keeps its original receipt with zero duplication.

### 3. Multi-phase launch & operational closure (Black Friday)

1. Open `/growth/campaigns/camp_bfcm_2026`.
2. Click **Close campaign** to open the **Operational closure** modal.
3. Review rollback/cleanup gates, enter a closure note, and confirm closure.
4. Confirm pending dispatches are cancelled, the campaign moves to **Completed**, and linked independent series under `/growth/content?view=series` remain **Active**.

### 4. Open-ended leads programme, pause/resume missed-work review & disconnected insights

1. Open `/growth/campaigns/camp_always_on_leads`.
2. Inspect the **Active programme review & pacing** panel (current vs previous period, next creative refresh, next review date) and click **Log review (+7d)**.
3. Click **Pause campaign**, open **Simulation** and advance the demo clock (`+1 week`), then click **Resume campaign**.
4. In the **Resume campaign & review missed work** modal, explicitly skip or reschedule held items (missed windows are never silently auto-replayed) and confirm resume.
5. Open **Results** and click **Simulate insights disconnected**. Confirm **Level 3** shows **Unknown** (never `0`) while **Level 2** publication receipts remain intact.

### 5. Agency cross-client overview, retainer commitments, 390px review & isolated client connections

1. Open `/agency/overview` to see aggregated approvals, overdue items, expired connections, publishing failures, and per-client retainer health across clients.
2. Open `/agency/clients/harbor/overview` to verify **Retainer commitments** (multi-destination creatives counted once) and separated delivery exceptions.
3. Open `/agency/clients/harbor/analytics`, toggle **Client-safe preview**, and click **Sign off client summary**.
4. Resize to `390px` phone width and open `/agency/clients/harbor/content?view=reviews` to inspect revision diffs (`vN -> vM`), hidden internal notes under the `client` role, and touch-friendly approval actions.
5. Open `/agency/clients/harbor/settings`, select **Instagram**, and disconnect it. Open `/agency/clients/northwind/settings` and verify Northwind’s `@northwind.studio` Instagram account remains **Connected** and unaffected.

## Local data & demo controls

Marketing data is stored under `kasitek-lab:marketing:<scope>` (`growth:<orgId>` or `agency:<clientId>`). Data persists across reloads and is reset per scope from the **Simulation** sheet (with confirmation).

- `Ctrl/Cmd + K` — command palette
- `Ctrl + Shift + L` — Lab controls and Component catalog in the demo host's explicit Lab mode only; standalone apps and the default demo do not expose them
- **Simulation** — actor role (`owner`, `editor`, `reviewer`, `client`), open booking slots, demo clock (`+1 min` to `+1 week`), channel & per-platform failure simulation, disconnected insights toggle, outcome recorder, activity log, and scope reset
- **Assistant** — simulated planning, audience proposal, stale-source detection, apply, and reject

## Structure

```text
src/
  shared/
    marketing/    marketing store, campaigns, content, connections, delivery, review, results, commitments, assistant
    shell/        app shell, sidebar, topbar, org picker, command palette, account and notifications
    store/        shared demo store for non-marketing screens
    components/   shared product components
    products.ts   product, navigation and route configuration
  products/
    growth/       Growth shell, connections, and non-marketing screens
    agency/       Agency cross-client overview and isolated client workspaces
```
