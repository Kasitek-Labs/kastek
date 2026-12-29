# KasiTek Dashboard

Shared Ripple (Growth), Vessel (Agency) and Demo dashboard. Ripple and Vessel share the same dashboard, shell, providers and marketing screens; each origin keeps its own local browser data. Routes, folders and API names keep the `growth` and `agency` identifiers. Demo remains browser simulation; standalone Growth and Agency use their local product APIs for auth, and standalone Growth uses the Growth API for Inbox and Phase 5 marketing records (`/api/marketing/*`). For standalone Growth live marketing, the Phase 5 adapter/store persists campaigns, briefs, links, reviews, audience snapshots, occurrences/jobs, outcomes and insights through local Growth APIs; live errors show error states without seeded fallback. Agency live marketing routes show the explicit unavailable state and never call Growth or seeded marketing records. Other workspace data remains browser simulation, and there is no production deployment or live ad spend.

## Run and verify

Use Node 24 and pnpm 10.30.1 from the repository root:

```bash
pnpm install --frozen-lockfile
pnpm dev:demo          # Demo (3032)
pnpm dev:lab           # Demo Lab (3033)
pnpm dev:growth        # Ripple (products/growth/web)
pnpm dev:agency        # Vessel (products/agency/web, 3010)
pnpm --filter @kasitek-labs/dashboard typecheck
pnpm --filter @kasitek-labs/dashboard test
pnpm --filter @kasitek-labs/dashboard build
pnpm --filter @kasitek/demo build
pnpm --filter @kasitek-labs/dashboard test:e2e
pnpm --filter @kasitek-labs/dashboard test:e2e:real-stack
pnpm verify:boundaries
```

Design system notes: Ripple and Vessel use the shared design system (`@kasitek-labs/ui` backed by `@kasitek/design`), including the shared `AccountMenu` and `AppearanceSettings`. Product defaults (`ripple` for Ripple, `vessel` for Vessel) apply when unset and on reset; user-selected shared accents persist without being overwritten. Legacy lab glass, transparency, spacing, radius, and custom accent keys/overrides are cleared by the one-time appearance migration. Standalone hosts switch products using `VITE_GROWTH_APP_URL` / `VITE_AGENCY_APP_URL` when configured, falling back to local preview ports only on loopback.

`test:e2e:real-stack` starts its own local Growth API (`4010`), Vite (`3032`) and disposable PostgreSQL database (`phase5_accept`), applies Growth migrations, and runs the gated Phase 5 browser → API → PostgreSQL suite with only the deterministic local fake provider boundary. It stops its own stack on exit. See `test/e2e/phase5-stack.sh` and `test/e2e/phase5-real-stack.spec.ts`.

Local hosts are Growth `3030`, Agency `3031`, Demo `3032` and Demo Lab `3033`.
The Playwright config starts isolated hosts on `3021`–`3024` (normal Demo,
standalone Growth, standalone Agency and Demo Lab). Simulation controls,
component Catalog access and `Ctrl+Shift+L` exist only on the Demo Lab host or
a build made with `--mode lab` for the Demo app. Ordinary Demo and standalone
hosts never expose them.

## Simulation scope

- Simulation records are fictional and local. Standalone Growth and Agency
  auth state, and standalone Growth Inbox conversations and messages, come from
  their local product APIs; the simulation fixtures are not authentication or
  server-side authorization.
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
- `/growth/campaigns` — portfolio in list, board and roadmap views with
  lifecycle tabs, duration/objective/owner/channel/date filters, saved filter
  views, playbooks, duplication and new campaign creation with the next useful
  action per status.
- `/growth/campaigns/:id?stage=Overview|Plan|Audience|Content|Review|Launch|Rules|Results`
  — campaign workspace. New campaign supports Quick push, Planned launch and
  Ongoing programme. A name-only or partial brief saves without placeholder
  content and reopens at its first incomplete step; no empty Review or Launch
  stage is reachable. Quick push opens the shared composer immediately;
  planned launches collect optional audience, phases, owners, deadlines and
  dependencies with missing assets and approvals shown beside each phase;
  ongoing programmes support cadence, rolling targets, missed-occurrence
  preview on resume and history-preserving close. Campaign content links
  standalone drafts from either side with one ID/history/schedule, blocks
  moves, previews unlink/copy consequences and blocks cross-client attachment.
  Direct audience shows raw versus unique recipients, skip reasons, fixed
  reviewed membership and an explicitly confirmed dynamic-growth option;
  consent and channel health are rechecked before simulated sends. Rules
  include the list/editor, presets, pause/resume, deletion confirmation, run
  history and 24h/48h journey preview with entry/exit/skip reasons and held
  unavailable channels without fallback. Pause, resume, offer change and close
  preview affected counts and apply once with a revision check. Results and
  Analytics reconcile confirmed, inferred, unattributed and unavailable
  outcomes for the same period and scope, deduplicating order/booking
  references and applying each refund once.
- `/growth/content` — **Content Studio**, defaulting to **All content** with
  tabs **All content · Calendar · Series · Reviews · Library · Publishing**
  (subject to permission). Legacy `view=overview`, `view=content`,
  `view=studio` and `view=history` map to All content; `view=publish` stays
  Publishing and calendar, series, reviews, library, template, edit, create,
  variant, series and date aliases remain supported. It hosts the shared
  social composer for Instagram feed and Facebook Page (explicit account
  targets, per-account caption/media/crop/link/format/time overrides, shared
  recap and previews, blockers, review and simulated scheduling) alongside the
  independent editorial series, calendar moves, versioned content, review
  queue, media/templates/brand kit, unified publishing queue, bulk actions and
  Needs attention. Idea variants can be compared side by side with linked or
  independent edits. Non-social format editors remain available. Review policy
  supports Solo, Internal, Client and staged Internal → client; Vessel projects
  snapshot required stages on submission, keep pending stages when defaults
  change, hide internal notes and draft history from client reviewers, and let
  the assigned client approve, request changes and trigger a fresh staged
  resubmission on mobile. Permission changes apply to links, search, bulk
  actions, notifications and exports.
- `/growth/contacts` — contacts, CSV import, saved segments with nested
  all/any/exclusions, fixed/dynamic recalculation previews and linked marketing
  timelines.
- `/growth/sales` — fictional products, prices, stock, promo codes, orders,
  order detail and refunds linked to contacts, campaigns and content.
- `/growth/bookings` — availability, calendar sync, marketing booking outcomes,
  source links and reminder reopen decisions.
- `/growth/inbox` — conversations plus simulated campaign replies with source,
  thread, assignee and follow-up state in Demo and Agency. Standalone Growth
  loads real conversations and threads from the Growth inbox APIs and supports
  read state, text and WhatsApp media replies, retry, star/delete and WhatsApp
  reactions.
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
- `/agency/calendar` — cross-client calendar filtered to accessible clients
  (assigned client only for reviewers), with tentative/confirmed schedules and
  the next upcoming future item.
- `/agency/onboarding`, `/agency/clients`, `/agency/members`, `/agency/settings`
  and billing cover setup, roster, team, connections and subscription.

## Content Studio

- Repurpose offers a choice of copy, headline, CTA, link and compatible media.
  Drafts share an idea ID. Reviews, schedules and recipient configuration start fresh.
- Email and WhatsApp preview eligible sample recipients and missing substitutions.
  Blog formatting works on selected text. Landing handoffs need manual completion
  before receiving a receipt. Ad exports stay paused. Delivery is simulated.

- Content Studio shares one scoped marketing store and route surface across
  Ripple (`/growth/content`), Vessel (`/agency/clients/:clientId/content`),
  normal Demo and Demo Lab. Older direct records keep their IDs, comments,
  approvals, media, schedules and attempts; legacy ambiguous social accounts
  need explicit reselection and explicitly empty target lists stay empty.
- Demo Lab Simulation presets: `content-coffee` (Fieldwork Coffee),
  `content-empty`, `content-harbor` (Harbor & Co) and `content-atelier`
  (Harbor Atelier), with deterministic accounts, media, content, reviews and
  simulated delivery attempts. Normal Demo and standalone hosts never expose
  the preset, role, clock or account simulation controls.
- Social drafts store explicit Instagram/Facebook/LinkedIn account targets with bounded
  external identity. Previews, review summaries and scheduled attempts derive
  from that target list; expired, renamed or disconnected accounts block
  scheduling until resolved. Simulated receipts are labelled and no real
  publishing API is called.
- The calendar keeps one filter row (scope, series, campaign, channel, state,
  owner), visual tentative/confirmed cards, a collapsible unscheduled tray,
  keyboard/touch bulk moves, collision/series move previews and timezone-aware
  edition moves. Publishing separates blocked/failed/uncertain work first and
  labels Scheduled, Processing, Accepted, Confirmed, Failed, Uncertain, Held
  and Cancelled with per-target last attempt, next action and receipt details.
  Bulk actions preview affected/skipped/irreversible counts, recheck the
  revision, apply once and link unresolved items. Retainer commitments count
  one distinct approved creative once regardless of destination count.
- `kasitek-lab:content-studio:v1:*` remains untouched legacy browser data and
  is never imported into the shared store or cleared by marketing reset.
  Malformed scoped marketing records show an unavailable state without
  overwriting the saved copy. `/lab/content-studio` is retired; direct visits
  follow the normal host fallback and never open a second editor.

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

- Agent state is stored under `kasitek-lab:agents:v1:growth:<workspaceId>`,
  `kasitek-lab:agents:v1:agency:<workspaceId>:client:<clientId>` and
  `kasitek-lab:agents:v1:agency:<workspaceId>:portfolio`, with schema 1,
  revision checks and non-destructive recovery. The portfolio scope only
  aggregates per-client summaries; client agents remain in their client key.
- Agent drafts, grants, triggers, knowledge, runs, approvals, usage and
  activity are browser fixtures. Active-configuration working copies use
  `kasitek:sim-draft:agent-config:<scopeKey>:<agentId>`.
- Runs execute draft/task/reply effects through the existing marketing, work
  and inbox stores. Approval-required external actions (publish, send reply,
  book, reminders) wait for an eligible human; approvals expire or block on
  config changes, revocation, pause, takeover and reassignment.
- Campaign monitors evaluate recorded lead outcomes against prorated simulated
  budget only when the agent is active, the trigger is enabled and campaigns
  knowledge plus the monitor grant are granted. Missing data is explicit, and
  threshold alerts notify once per crossing.
- The customer-facing Customer Support template is a separate prototype flow
  with explicit test-channel activation and no real connection or delivery.
  Guided checks cover missing source, out-of-hours, unavailable slot, explicit
  booking confirmation, competing reservation and human handover; out-of-hours
  and missing-source messages escalate as tasks and handover blocks automated
  replies until an explicit restart.
- Contextual Assistant responses are deterministic local functions over
  existing records; drafts are editable and agent handoff requires confirmation.
- Local event reconciliation reads recorded outcomes, paused campaigns,
  approved deliverables and unanswered conversations using stable event IDs.
  Processed event IDs are tracked per agent trigger in the scope record so
  replaying the same event does not duplicate runs or tasks. Content Studio
  feedback and Inbox comment mentions resolve `@AgentName` tokens, create one
  linked run and post the result back into the comment thread.
- Contacts and Bookings expose agent assignment/check dialogs that link runs to
  the original contact or booking and display linked runs on the record.
  Repeated identical requests reuse the existing run; bookings remain
  approval-gated with capacity rechecked on execution.
- Active configuration edits through the detail quick controls record a
  confirmed revision and invalidate affected approvals; wizard edits of active
  agents keep a local working copy and create the revision only on confirm.

## Agents baseline audit (Phase 0)

- **Reused working surfaces:** identity/workspaces/memberships and permissions,
  marketing campaigns/content/review/publish/delivery, persistent WorkStore
  tasks, Inbox conversations/messages, theme/shell/dialog/toast primitives and
  the Demo Lab compile-time gate.
- **Partially extended for agents:** WorkTask assignee/agent/progress/review
  fields, MarketingDeliverable `sourceAgent` metadata, WorkStore notifications
  derived from pending agent approvals/monitor alerts, Inbox draft/takeover
  behaviour, Overview/Analytics run counts, and Lab Simulation access on agent
  routes.
- **Missing before this build (implemented):** Growth/Agency Agents routes and
  navigation, shared agent records/templates/run engine/controller/persistence,
  approvals/activity/knowledge/settings/detail screens, creation wizard with
  reload-safe drafts, campaign monitors and assistant, agency portfolio/reviewer
  isolation, comment mentions and event reconciliation, Contacts/Bookings
  linkage and the separate customer-facing prototype checks.
- **Deferred:** live product API integration, real model providers, OAuth
  connections, external channels, production telemetry/rollout/migrations, a
  visual workflow builder, marketplace or mandatory orchestration (Phase 8 and
  plan exclusions).

## Agents routes

Growth:

- `/growth/agents` — My agents, Templates (19 workspace templates + Customer
  Support prototype), Activity and Approvals; `/growth/agents/new`,
  `/growth/agents/:agentId` (Chat default, Tasks, Activity, Approvals,
  Knowledge, Settings) and `/growth/agents/:agentId/edit?step=identity|knowledge|tools|test`
  (legacy `step=access` and `step=triggers` resolve to Tools). The shared
  Growth/Agency wizard is centered at 720px and fluid on mobile; Identity holds
  agent identity fields and Tools holds grouped product switches backed by
  scoped grants and knowledge. Consequential actions use the normal approval
  grants; external and sensitive actions never run automatically. Agent Chat
  uses local chat sessions with a session sidebar, New chat and reload
  persistence. Request, schedule, event and campaign monitor triggers run
  internally without user trigger controls.
- `/growth/tasks` and `/growth/work` — grouped People/AI assignee picker,
  delegated tasks with progress and live review status, reassignment that
  cancels future agent work and retains prior outputs.
- `/growth/content` — agent drafts are ordinary `needs_review` content with AI
  origin badges and version-specific Content Studio review.
- `/growth/inbox` — Draft with agent inserts an editable suggestion and shows
  evidence/takeover controls; human reply or takeover cancels pending agent
  replies and prevents restart.
- `/growth/campaigns/:id` — Assign agent and Ask AI; monitor banner with
  insufficient-data/above/within state, pause and revoke controls.
- `/growth/contacts` and `/growth/bookings` — Assign agent / Check with agent
  dialogs, linked agent runs on the selected record, duplicate request reuse
  and approval-gated capacity-checked booking confirmations.
- `/growth/workspace`, `/growth/analytics` — run/agent counts derive from agent
  runs and active agents; needs-attention links point to agent approvals/runs.

Agency:

- `/agency/clients/:clientId/agents` — the same hub/detail/new/edit routes,
  scoped to one client. Client reviewers see only shared client-safe review
  items.
- `/agency/agents` — owner/admin cross-client summaries with links into client
  agent workspaces.
- Agency client overview shows client agent counts and a link to the client
  Agents surface; client branding own nested settings remain separate.

## Agents demo lab controls

Only the Demo Lab Simulation sheet (`MarketingTools` + `AgentsLabControls`)
exposes agent fixture controls:

- disable agents for manual fallback, fail next agent action;
- record 1 or 100 simulated qualified leads for the selected campaign and clear
  campaign outcomes to exercise insufficient data → crossing → recovery;
- replay the last lead event with the same event ID to verify event dedupe;
- confirmed reset of agents for the current scope only (other workspaces,
  clients, marketing records and appearance stay intact).

## Where to work

- `src/shared/agents` owns agent types, templates (19 + prototype), policy,
  run engine, monitors, event/mention resolution, prototype gates, persistence,
  provider/controller, detail/hub/wizard screens, approvals, campaign dialog,
  contact/booking record dialogs, assistant, reconciler, Lab controls and
  styles.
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
summary reconciliation, identity/workspaces, billing lifecycle, persistence,
agent templates/validation/permissions/transitions/idempotency/limits/DST,
monitor evaluation, assistant answers, event collection/dedupe, comment
mentions and prototype support/booking/handover gates. Playwright covers
marketing journeys, Content variant/calendar identity, publishing recovery,
agency isolation and sign-off, reload/reset, responsive overflow, time zones,
workspace switching, Demo Lab visibility and the Agents journeys (creation
reload/activation, Content Studio review/publish, approvals, Inbox takeover,
campaign monitor, delegated tasks, assistant, client isolation/reviewer,
customer-facing prototype checks/handover, Contacts/Bookings linkage, comment
mentions, event dedupe replay, injected failure retry, stale two-tab recovery,
mobile request changes and scoped reset preservation). Playwright also covers
the shared Content Studio routes and retired legacy path, Demo Lab fixture
presets, composer targets/overrides/previews, scheduling/review/publishing,
media library, Vessel client review, storage compatibility and 390px layout.
Campaign upgrade browser coverage covers portfolio views/saved views,
name-only resume, empty campaign actions, linking/copy/unlink, cross-client
isolation, phased prerequisites and ongoing missed occurrences; campaign
operations coverage covers direct audience snapshots and dynamic growth, rule
previews and unavailable channels, pause/offer/close impact, and reconciled
period results across Overview, Results and Analytics. Phase 3 browser coverage
covers staged Vessel internal → client review snapshots, private notes,
client-safe history, mobile request changes and resubmission, tentative vs
confirmed calendar cards, the collapsible unscheduled tray, reviewer-scoped
cross-client calendar future dates and publish queue uncertain/reconciliation
next actions. Unit tests cover the marketing permission matrix, staged review
helpers, client-safe notifications and queue state separation. Browser specs
assert that no request leaves localhost and that no `/api/` requests occur.

## Agents release impact

Local browser simulation only. No production API, database migration, model
call, credentials, payment or live channel is added. Production analytics,
logging pipelines, metrics, deployment and rollback automation are not
applicable; real product integration requires separate product-owned
authorization, runtime bindings and rollout approval. The local fixture schema
is versioned (`kasitek-lab:agents:v1`, schema 1) and can be reset per scope in
Demo Lab or by clearing local fixture storage. Manual Growth/Agency workflows
remain the fallback.
