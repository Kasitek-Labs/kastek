# Product Lab

A clickable UI prototype for Growth, Agency, and Agents. All three share the same shell, navigation primitives, theme, command palette, and component catalog. Growth has the finished marketing suite. Agency runs the same marketing workspace per client with separate data. Agents remains a shell with placeholders.

This is not production code. It has no backend, no authentication, and no real customer data. Nothing is sent to a provider.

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
```

The Playwright config starts its own Vite server on port 3021. The suite covers the Quick WhatsApp journey, editorial variants and calendar moves, publish recovery, Agency isolation and client sign-off, and the assistant handoff. It fails if the browser makes a request outside the local app.

## Marketing routes

Growth:

- `/growth/campaigns` — portfolio, filters, status, search, playbooks, schedules, analytics, new/duplicate campaign
- `/growth/campaigns?new=1` — guided campaign creation; quick, multi-phase, and ongoing
- `/growth/campaigns/:id?stage=Overview` — campaign workspace
- `/growth/campaigns/:id?stage=Plan` — brief, phases, tasks, dependencies, date shifts, recurrence
- `/growth/campaigns/:id?stage=Audience` — recipient rules, eligibility, CSV import, reviewed audience
- `/growth/campaigns/:id?stage=Content` — campaign content, quick-message composer
- `/growth/campaigns/:id?stage=Review` — approvals, comments, version comparison
- `/growth/campaigns/:id?stage=Launch` — readiness, schedule, send, pause, retry
- `/growth/campaigns/:id?stage=Results` — delivery, engagement, attribution, export
- `/growth/content?view=overview|calendar|content|reviews|library|publish` — editorial workspace
- `/growth/content?create=<day>` — new content; choose a format first
- `/growth/content?edit=<id>` — edit content
- `/growth/content?variant=<id>` — repurpose content into another format
- `/growth/content?template=<id>` — start from a library template
- `/growth/content/calendar`, `/history`, `/media`, `/templates` — redirect into the editorial views
- `/growth/templates` — provider template library
- `/growth/analytics` — delivery and campaign analytics
- `/growth/connections` — channel connection states
- `/growth/contacts` — linked contact records
- `/growth/campaigns/create` — redirects to `?new=1`

Agency:

- `/agency/clients/:clientId/campaigns`
- `/agency/clients/:clientId/campaigns/:campaignId`
- `/agency/clients/:clientId/content`
- `/agency/clients/:clientId/templates`
- `/agency/clients/:clientId/analytics`

The other product routes keep their existing shells and placeholders.

## Local data

Marketing data is stored under `kasitek-lab:marketing:<scope>`:

- `growth:<orgId>` for a Growth workspace
- `agency:<clientId>` for an Agency client

The current schema is version 1. A scope is seeded once on first visit and then read from localStorage. Navigation and reload do not reseed it. Empty collections stay empty. Appearance preferences use separate `kasitek-lab:*` keys and are never reset by marketing data.

Stored records include campaigns, phases, tasks and dependencies, audience rules and reviewed snapshots, contacts, content versions and variants, media metadata, review notes and decisions, recurring schedules, delivery attempts, outcomes, assistant proposals, the demo clock, and the activity log.

Invalid or damaged data shows a reload warning and leaves the saved value in place. A blocked or full localStorage shows an error instead of reporting a false save. Reset marketing data from the Simulation panel after a confirmation; it only resets the current scope.

All dates are stored as ISO days or UTC instants. Campaign timezones use IANA names. Money is stored in minor units and displayed in ZAR. New campaigns stay undated until a date is chosen. Seeded content dates are generated relative to the demo clock.

Data is device and origin specific. Clearing browser storage removes it.

## Demo controls

- `Ctrl/Cmd + K` — command palette
- `Ctrl + Shift + L` — open Lab controls
- **Simulation** on a marketing route — owner/editor/reviewer/client role, open booking slots, demo clock (`+1 min` to `+1 week`), connected/disconnected/failed/unknown delivery, sold out, broken promo code, outcome recorder, activity log, and scope reset
- **Assistant** on a marketing route — simulated planning, copy adaptation, audience proposal, stale-source checks, apply, and reject

The assistant, delivery engine, provider states, and outcomes are deterministic simulations. There are no OAuth flows, live sends, ad spend, or external publishing.

## Reproduction journeys

### Quick WhatsApp campaign

1. Open `/growth/campaigns` and choose **New campaign**.
2. Keep **Quick send**, enter a name, target, and goal, then create the campaign.
3. Confirm the audience. Every direct channel available to the campaign is shown; a WhatsApp-only campaign only offers WhatsApp.
4. In **Message**, choose an approved template, target day and time, and add copy. Submit for review.
5. Approve the version. In **Launch**, choose **Schedule** or **Send now**. Both require a confirmation.
6. To run a scheduled send, open **Simulation** and advance the clock past the scheduled time. The queue processes in the browser; closing the browser runs nothing.
7. Open **Results** for delivered counts, cost, and attribution.

A quick message schedules one deliverable and sets the campaign window from its date. The campaign header stops showing **Undated** after the message is dated.

### Editorial variants

1. Open `/growth/content` and choose **Create content**.
2. Create a social post with media and a target day.
3. Use **Repurpose** on the post to create email and blog variants. Edit the format-specific fields.
4. Leave one variant undated.
5. In **Calendar**, select a variant, choose a new date and time, and confirm the move.
6. The same record keeps its ID, increments its version, and returns to draft. Submit it for review and approve it.

### Brief changes and shifts

1. Open the Plan stage of a campaign.
2. Use **Shift dates** and apply the shift. The preview shows the campaign window, phase dates, task deadlines, and affected content.
3. Published content stays fixed. Unpublished content moves and returns to draft. Fixed items do not move.
4. Use **Edit brief** to change offer terms. The impact list shows unpublished, scheduled, and published content. Unchecked items are left alone; checked drafts receive the new copy; published items can become corrections.
5. Queued work is rechecked before processing. A changed brief or approval holds the affected attempt instead of sending an obsolete offer.

### Publish failure and recovery

1. Create and approve a standalone email.
2. Open **Publish** and expand **Standalone audience**. Choose Email and confirm the audience.
3. In **Simulation**, set Email to **Delivery failure**.
4. Choose **Send now** and confirm. The attempts fail.
5. Set Email back to **Connected**, choose **Retry failed**, and confirm. Only the failed attempts are retried; delivered targets are never duplicated.

### Agency clients

1. Open `/agency/clients/labs/campaigns` and create a campaign.
2. Open `/agency/clients/harbor/campaigns`. The Labs campaign is absent and harbor has its own seeded records.
3. In a client workspace, add an internal review note as the owner.
4. Set **Workspace review** to **Client**, then switch the Simulation role to `client`.
5. The client can approve the exact version but cannot see the internal note, audience details, or launch controls.
6. Switch to `editor`; editing remains available and launch controls stay disabled.

### Assistant handoff

1. Open **Assistant** and keep **Fill appointments**.
2. Set a service and a discount no higher than 15% and choose **Prepare proposal**.
3. Inspect the eligible contacts and estimated cost, then choose **Apply draft**.
4. The assistant creates a booking campaign, reviews the audience, and opens the message composer.
5. Prepare another proposal, change the slot capacity in Simulation, and reopen the assistant. The proposal is marked stale and cannot be applied. Reject it and prepare a corrected one.

## Structure

```text
src/
  shared/
    marketing/    marketing store, campaigns, content, delivery, review, results, assistant
    shell/        app shell, sidebar, topbar, org picker, command palette, account and notifications
    store/        shared demo store for non-marketing screens
    components/   shared product components
    products.ts   product, navigation and route configuration
  products/
    growth/       Growth shell and non-marketing screens
    agency/       Agency client workspace
    agents/       Agents shell
```

The shell and composition components are shared. Product-specific screens live under `src/products/<product>`. Shared primitives come from `@kasitek-labs/ui`; do not import private source from a product web app.

## Adding a screen

1. Add the route under the product's shell in `src/app.tsx`.
2. Add the nav item in `src/shared/products.ts`.
3. Compose it from shared primitives and shell surfaces (`lab-page-surface`, `lab-table-surface`).
4. Reuse the catalog components and marketing store before adding new primitives.
