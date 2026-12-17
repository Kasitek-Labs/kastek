# Product Lab

Shared simulated Growth, Agency and Demo dashboard. Growth and Agency share the same dashboard, shell, providers and marketing screens; each origin keeps its own local browser data. There are no production APIs, live sends, ad spend, payments or OAuth flows.

## Run and verify

Use Node 24 and pnpm 10.30.1 from `kasitek-frontend/`:

```bash
pnpm install --frozen-lockfile
pnpm dev:all
pnpm typecheck
pnpm test
pnpm build
pnpm test:e2e
pnpm verify:boundaries
```

Local hosts are Growth `3030`, Agency `3031`, Demo `3032` and Demo Lab `3033`.
The Playwright config starts isolated hosts on `3021`–`3024` (normal Demo,
standalone Growth, standalone Agency and Demo Lab). Simulation controls,
component Catalog access and `Ctrl+Shift+L` exist only on the Demo Lab host or
a build made with `--mode lab` for the Demo app. Ordinary Demo and standalone
hosts never expose them.

## Simulation scope

- All records are fictional and local. Nothing here is authentication,
  server-side authorization or production data security.
- Marketing state is stored under
  `kasitek-lab:marketing:growth:<workspaceId>` or
  `kasitek-lab:marketing:agency:<clientId>` with a versioned schema and
  revision check. Each client workspace is isolated.
- Simulation identity, workspaces, memberships, invitations, subscriptions and
  billing live in `src/shared/simulation/` under `kasitek:sim-state:v2`; session
  and selection keys are described in the root README.
- New workspaces start without prebuilt campaigns. Seeded demo workspaces keep
  the fixture set; Demo Lab also offers workspace presets (baseline, salon,
  retailer, services, empty).
- Malformed or unsupported marketing data shows a recovery message instead of
  overwriting the saved copy. Storage quota failures keep the current screen
  interactive and report that changes were not saved. If another tab changes
  the same scope, reload before continuing. Resets require confirmation per
  scope and preserve appearance settings.
- Scheduled work is reconciled on cold start without re-sending completed
  recipients. Unknown provider receipts require explicit confirmation before
  retry. Rules and follow-ups recheck conditions after their delay.

## Marketing routes

Growth:

- `/growth/workspace` (alias `/growth/overview`) — existing workspace Overview
  and main business landing page.
- `/growth/marketing-overview` (alias `/growth/marketing`) — Marketing
  Overview under **Marketing → Overview**, using its own marketing layout
  with confirmed revenue, bookings, delivered and spend summary cards,
  active campaigns, today's publishing, upcoming deadlines, approvals,
  failures, replies, sales, bookings, recommendations and period drill-through.
- `/growth/campaigns` — portfolio, lifecycle tabs, duration/objective/owner/
  channel/date filters, playbooks, duplication and new campaign creation.
- `/growth/campaigns/:id?stage=Overview|Plan|Audience|Content|Review|Launch|Rules|Results`
  — campaign workspace. Rules includes the list/editor, presets, pause/resume,
  deletion confirmation, run history and 24h/48h journey preview. Overview
  adapts to planning, scheduled, active, paused, completed and cancelled
  campaigns with execution health, owner, target, today's work and next action.
- `/growth/content?view=overview|calendar|content|series|reviews|library|publish`
  — independent editorial series, calendar moves, versioned content, review
  queue, media/templates/brand kit, unified publishing queue, bulk actions and
  Needs attention. Idea variants can be compared side by side with linked or
  independent edits.
- `/growth/contacts` — contacts, CSV import, saved segments with nested
  all/any/exclusions, fixed/dynamic recalculation previews and linked marketing
  timelines.
- `/growth/sales` — fictional products, prices, stock, promo codes, orders,
  order detail and refunds linked to contacts, campaigns and content.
- `/growth/bookings` — availability, calendar sync, marketing booking outcomes,
  source links and reminder reopen decisions.
- `/growth/inbox` — conversations plus simulated campaign replies with source,
  thread, assignee and follow-up state.
- `/growth/connections` — per-workspace social and messaging accounts with
  expiry, reconnect, disconnect and publish impact.
- `/growth/templates`, `/growth/content/analytics`, `/growth/analytics` —
  template library and three-level measurement/analytics.

Agency:

- `/agency/overview` — cross-client exceptions, approvals and retainer health.
- `/agency/clients/:clientId/overview` — retainer commitments counted once per
  approved creative and separated delivery exceptions.
- `/agency/clients/:clientId/marketing-overview` — shared Marketing Overview
  under **Marketing → Overview**, scoped and linked to that client workspace.
- `/agency/clients/:clientId/campaigns`, `/content`, `/templates`, `/analytics`,
  `/settings` — client-scoped marketing workspace. Signed-in client reviewers
  are read-only, see only their assigned client and use client-safe reporting.
- `/agency/onboarding`, `/agency/clients`, `/agency/members`, `/agency/settings`
  and billing cover setup, roster, team, connections and subscription.

## Demo Lab controls

- Marketing clock: `+1 min`, `+1 hour`, `+1 day`, `+1 week`; scheduled sends,
  delayed rules and follow-ups process deterministically.
- Delivery conditions: channel offline, failure, missing/unknown receipt, sold
  out, broken promo code, per-platform publishing failure and insights
  disconnected.
- Outcomes: record booking, purchase (product, promo code, amount, reference),
  lead, reply or click outcomes. Duplicate references are rejected; bookings
  update capacity/contacts and purchases update orders/stock.
- Scenario controls in the shared Lab panel cover identity, workspace and
  subscription presets, clock advance, injections, one-shot session expiry and
  scoped resets. Appearance preferences survive reset.

## Where to work

- `src/shared/marketing` owns campaigns, content/editorial, delivery engine,
  audience eligibility, segments, rules/journeys, commerce, timeline, metrics,
  agency commitments and the marketing store.
- `src/shared/simulation` and `src/shared/store/demo-store.tsx` own local
  identity, workspaces, memberships, billing, quotes, invoices and persistence.
- `src/products/growth` and `src/products/agency` own routed product screens.
- `src/shared/shell`, `src/shared/components` and `src/shared/public` own shell,
  navigation primitives, public entry and auth surfaces.

## Verification notes

Unit tests cover audience eligibility and reconciliation, time zones and DST
inputs, multi-destination retries, unknown receipts, retainer commitments,
tenant-scoped connections, segments, automation rules/journeys, commerce,
summary reconciliation, identity/workspaces, billing lifecycle and persistence.
Playwright covers marketing journeys, Content variant/calendar identity,
publishing recovery, agency isolation and sign-off, reload/reset, responsive
overflow, time zones, workspace switching and Demo Lab visibility. Browser specs
assert that no request leaves localhost and that no `/api/` requests occur.
