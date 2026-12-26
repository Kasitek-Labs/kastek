# KasiTek frontend

Ripple (Growth), Vessel (Agency) and Demo share the current dashboard in `packages/dashboard`.
Ripple and Vessel authenticate against their real local APIs and overlay the signed-in identity
and workspaces onto the dashboard. Standalone Growth marketing uses the local Growth
`/api/marketing/*` APIs for campaigns, content reviews, audience snapshots, scheduling,
fake-provider delivery, outcomes and insights. Standalone Agency marketing remains explicitly
unavailable with no Growth proxy or seeded fallback. Demo keeps the browser simulation. Each
origin has separate local data. Internal product IDs, routes and API names keep the `growth` and
`agency` identifiers.

## Start

Use Node 24 and pnpm 10.30.1. Run `pnpm install --frozen-lockfile`, then
`pnpm dev:all`.

| Entry | Command | Local address | Product routes |
| --- | --- | --- | --- |
| Growth | `pnpm dev:growth` | http://127.0.0.1:3030 | /growth |
| Agency | `pnpm dev:agency` | http://127.0.0.1:3031 | /agency |
| Demo | `pnpm dev:demo` | http://127.0.0.1:3032 | /growth and /agency |
| Demo Lab mode | `pnpm dev:lab` | http://127.0.0.1:3033 | /growth and /agency |

Direct links for the wrong product return to the host's home screen.
The product switcher opens the other local host in standalone mode.
Demo switches products on the same origin.

## Design pilot flags

Ripple and Vessel default to the shared design pilot at build time.

- `VITE_RIPPLE_DESIGN_PILOT` defaults on when unset or empty. An explicit `0`, `false` or `off` (trimmed, case-insensitive) disables it during the transition.
- `VITE_VESSEL_DESIGN_PILOT` behaves the same. While Vessel's pilot is active, its `--kt-accent` overrides tenant `branding.primaryColor`; opting out restores tenant branding.

Flags are independent. `1`, `true` and `on` explicitly enable; only `0`, `false` and `off` opt out.

## Public entry

Fresh origins open signed out:

- Growth `/growth` and Agency `/agency` show the product landing pages. `/`
  redirects to the host product landing when signed out.
- Growth `/growth/pricing` and Agency `/agency/pricing` show the shared
  catalog with a Monthly / Annual selector. The chosen plan and cadence are
  carried in the signup link.
- Demo `/` shows the product chooser with Growth and Agency previews.
- On standalone Growth and Agency, `Try demo` links to the Demo host
  (`VITE_DEMO_APP_URL`, defaulting to the current host on port 3032) instead
  of starting a simulated session in the real app. On Demo, `Try demo` opens
  the seeded owner session stored under `kasitek:sim-session:v1`. Dashboard
  routes are guarded and signed-out deep links return to the public entry.
  Entering the demo never clears existing workspace selections or marketing
  records.
- When a demo session exists, the chooser offers `Resume <product>`.
  Demo Lab mode also exposes a `Fresh visitor` control that ends only the
  session and returns to the chooser.
- `/pricing`, `/login`, `/signup` and `/register` are standalone aliases for
  the host product routes; `/growth/register` and `/agency/register` alias
  signup. Verification, recovery, invite and onboarding aliases also resolve
  on standalone hosts.
- `/growth/login`, `/growth/signup`, `/agency/login` and `/agency/signup` show
  the real auth entry screens on standalone hosts and the simulated account
  screens on Demo. `/growth/verify`,
  `/growth/forgot-password`, `/growth/reset-password`, `/growth/auth-error`
  and the Agency prefixed equivalents keep the local account lifecycle on
  Demo.
- `/growth/invite` and `/growth/invite/:id` (and Agency equivalents) show
  invitation context before authentication, then accept, decline or explain
  expired, revoked, already accepted and wrong-account states. On real
  Agency hosts, `/setup?token=...` (alias `/agency/setup`) accepts an admin
  invite and `/activate?token=...` (alias `/agency/activate`) accepts a client
  invite. Growth invite links use `/growth/invite/:token` (alias
  `/invite/:token`).
- After verification, `/growth/onboarding` offers **For myself** and
  **For an organization**. Existing personal workspace owners can reopen
  their workspace. Invited users can follow the invitation link instead.
  Only Demo Lab exposes the channel failure control during personal setup.
- `/agency/onboarding` shows agency, team and first client steps without
  creating a Growth workspace.
- `/growth/upgrade`, `/agency/upgrade`, `/growth/checkout`, `/agency/checkout`
  and `/:product/billing/invoices/:id` cover plan comparison, synthetic
  checkout and demo receipts. Billing lives in each workspace's Settings.

## Authentication

Standalone Growth and Agency use real auth. Demo (`apps/demo`, `product="demo"`)
keeps the simulation for both `/growth` and `/agency` and never accepts or writes
real sessions. Real apps never accept the simulation session or credentials, and
never write `kasitek:sim-session:v1`. They seed the dashboard state in memory and
overlay the signed-in identity and memberships so existing screens render.

Growth (`apps/growth`, port 3030):

- Vite proxies `/api`, `/v1`, `/mcp`, `/.well-known/oauth-*` and `/oauth/(authorize|register|token|revoke)`
  to `CORE_API_BASE_URL` (default `http://127.0.0.1:4000`).
- `/growth/login` starts OIDC through `/api/auth/login?returnTo=...`; signup
  adds `screen=signup`. The callback sets the HttpOnly session cookie and the
  app bootstraps `/api/auth/me` and `/api/orgs`, posts activity to
  `/api/auth/activity`, and logs out through `/api/auth/logout` or
  `/api/auth/logout-all` (`{ redirectUrl }`).
- Use `http://localhost:3030` for the OIDC flow. The local Ory client and
  `OIDC_REDIRECT_URI=http://localhost:3030/api/auth/callback` are registered on
  `localhost`; Vite listens on `127.0.0.1` and accepts both hostnames.

Agency (`apps/agency`, port 3031):

- Vite proxies `/api/tenant` to `TENANT_BACKEND_URL` (default `http://127.0.0.1:8090`),
  strips the `/api/tenant` prefix, and sets `x-kasitek-tenant-host`,
  `x-forwarded-host` and `x-forwarded-proto`.
- `/agency/login` uses the tenant email-first flow: `/api/auth/session/continue`
  returns `password`, `setup_link_sent`, `partner_login`, `choose_audience` or
  `not_found`; `/api/auth/session/login` signs in; `/api/auth/session` bootstraps;
  `/api/auth/session/logout` logs out. Partner accounts use
  `/api/tenant/api/partner/auth/start` and `/api/tenant/api/partner/auth/logout`.
- `/api/public/tenant-context` resolves the workspace and branding. The
  provider applies theme CSS variables and uses the workspace/brand name for
  the page title. Workspace resolution uses the host, the selected workspace
  slug or `TENANT_DEFAULT_WORKSPACE_SLUG`.
- `/agency/setup` (alias `/setup`) accepts an admin invite via
  `/api/auth/admin-invite` and `/api/auth/accept-admin-invite`.
  `/agency/activate` (alias `/activate`) accepts a client invite via
  `/api/client-auth/invite` and `/api/client-auth/accept-invite`.

Demo (`apps/demo`, ports 3032 and 3033) makes no auth API requests and keeps all
simulation behavior below.

## Demo Lab mode

The default Demo is public and matches standalone: no Lab panel, no
`Ctrl+Shift+L` listener, and no Component Catalog link, shortcut, command
palette entry or direct route. Growth and Agency standalone builds always
compile Lab mode off, even if Vite is started with `--mode lab`.

Lab mode is a local, demo-only Vite build flag:

- `pnpm dev:lab` runs `apps/demo` with Vite mode `lab` on port 3033.
- Only `apps/demo/vite.config.ts` maps `mode === "lab"` to the compile-time
  `__KASITEK_DEMO_LAB__` flag. It is `false` in the default demo build and in
  the Growth, Agency and dashboard configs.
- In Lab mode, `Ctrl+Shift+L` opens the existing Lab controls panel.
  **Component catalog** opens `/growth/catalog` or `/agency/catalog` for the
  active product. The Catalog page stays intact and is not added back to any
  main sidebar or the command palette.
- Content Studio uses the shared `/growth/content` and
  `/agency/clients/:clientId/content` routes in Demo Lab and ordinary hosts.
  Demo Lab Simulation loads deterministic Content Studio fixture presets and
  role/account controls; its social accounts stay in the scoped marketing
  store. The retired `/lab/content-studio` address no longer opens a second
  editor, and legacy `kasitek-lab:content-studio:v1:*` browser data is left
  untouched.
- Lab mode also adds a `Fresh visitor` action to the public chooser and Lab
  panel. It ends the seeded demo session without erasing workspace records.
- A static lab build can be produced with
  `pnpm --filter @kasitek/demo exec vite build --mode lab`.

Lab mode is not authentication and does not hide or protect anything. Anyone
who can reach a Lab-mode dev server or static build can open the panel and
Catalog. Do not present it as access control or deploy it as a restricted
production surface.

## Where to work

- `apps/` contains the three entry points. Keep screens out of these directories.
- `packages/dashboard/src` owns routing, providers, product screens, shell,
  simulation and styling. The recovered stores are still coupled to screens.
- `packages/ui` contains UI primitives. `packages/contracts` contains shared types.
- The [original Lab guide](packages/dashboard/README.md) documents simulated workflows.
  Use the root commands here for this workspace.

## Simulation foundation

Use the tracked `kastek/kasitek-frontend` directory for all changes. The [baseline](scripts/baseline.md)
records the earlier dashboard and public design references.

Public entry opens signed out; `Try demo` opens the seeded owner session.
Demo password for fixture identities is `kasi-demo-2026` (also shown in the
sign-in screen's Demo accounts disclosure). Credentials are stored only as
local fingerprints. The account, membership, invitation, subscription,
quote, operation and invoice state persists under `kasitek:sim-state:v2`;
the current session lives in `kasitek:sim-session:v1`, workspace selection
in `kasitek:selection:v1:<product>:<user>`, and drafts in
`kasitek:sim-draft:*`.

One subscription belongs to each Growth workspace or agency organization;
selecting an Agency client never transfers agency billing ownership. Plans,
members, invitations, clients, usage, payment methods, invoices and the
simulation clock live in `packages/dashboard/src/shared/simulation`.
Amounts are ZAR minor units. Public pricing, Plans & pricing, Settings,
checkout and receipts all read the same catalog. Quotes expire and are
bound to the payer, actor, catalog and subscription version. Immediate paid
changes create one invoice on success; failed or scheduled future changes
do not create invoices. Fresh free workspaces have no invented payment
history. Demo receipts and exports are marked Demo; no real email, payment,
provider consent or network request is made.

Growth and Agency remember an eligible workspace per user and product under
`kasitek:selection:v1:<product>:<user>`. When storage is blocked the
selection lasts only for this session. Sign out clears the session, active
selections, pending challenges and visible in-memory caches while keeping
local workspace records available on a later sign-in. Agency portfolio
storage is separate from client and Growth marketing data. The Growth Lab
records reset restores only the active workspace's in-memory campaigns and
conversations after confirmation. Marketing and calendar have their own
stores and resets. These browser fixtures do not provide authentication or
enforce server-side access; production Ory authentication remains separate.

New workspaces and agency clients detect the browser IANA timezone once on
creation with a UTC fallback; onboarding has no timezone prompt. Saved zones
stay unchanged on reload or travel to another browser timezone. Workspace and
client settings allow manual changes from the full IANA timezone list. New
campaigns default to the saved workspace zone, can adjust it in the campaign
brief or scheduling controls, and keep scheduled instants when a campaign
timezone changes. Analytics date filters and timestamps use the saved
workspace or client zone.

## Simulation scenarios and billing limits

Demo Lab mode adds scenario controls to the Lab panel: identity presets
(visitor, personal creator, billing manager, restricted member, invited
user, agency owner, client reviewer, blank account, unverified creator,
failed verification), workspace presets (Growth at 5/5 seats, Agency at
client capacity), subscription presets (annual renewal, pending downgrade,
trial ending, missed payment), payment presets (decline once, delayed
success), clock advances (+1/+7/+30 days), fail-next-payment,
fail-next-action and delayed-operation injections, a one-shot session
expiry and a confirmed reset of all simulation fixtures. Appearance
preferences are preserved by reset. Ordinary Demo and standalone builds
never expose these controls.

Inviting a sixth member at 5/5 seats opens the seat limit flow. Upgrading
creates a quote in `/growth/checkout` with editable cadence, billing
details and synthetic payment methods (Demo Visa 4242 succeeds; Demo Visa
0002 declines). Declined charges keep the old plan and allow retry; delayed
operations can be checked until they resolve once. Members without billing
rights can send one upgrade request that the billing owner approves or
declines in Settings → Billing. Downgrades over a plan limit are blocked
until usage fits, schedule at period end with R0 due today, can be undone,
and are rechecked at the effective date. Cancel renewal, resume, trial
ending, failed renewal and payment-method updates follow the same local
lifecycle.

## Marketing suite

Growth, Agency and Demo share one simulated marketing implementation. New
workspaces and clients start without prebuilt campaigns; the seeded demo
workspaces keep the full fixture set. Demo Lab adds workspace presets for the
coffee/retail baseline, salon appointments, retailer launch, services lead
programme and an empty workspace.

Key routes:

- `/growth/workspace` (alias `/growth/overview`) — the existing workspace
  Overview remains the main business landing page.
- `/growth/marketing-overview` (alias `/growth/marketing`) — Marketing
  Overview under **Marketing → Overview**. It keeps a distinct marketing
  layout with confirmed revenue, bookings, delivered and spend summary cards
  and section panels, reading shared attempts, outcomes and orders with period
  filters and drill-through links to campaigns, publishing, approvals, replies,
  sales, bookings and recommendations.
- `/growth/campaigns` and `/growth/campaigns/:id?stage=...` — portfolio,
  creation, plan, audience, content, review, launch, rules and results.
- `/growth/content?view=...` — independent series, calendar, content,
  reviews, library and the unified publishing queue. Vessel client workspaces
  use staged Internal → client review: stages are snapshotted at submission,
  internal notes and draft history stay hidden from client reviewers, and the
  assigned client can approve or request changes on mobile. Publishing
  separates scheduled, processing, accepted, confirmed, failed, uncertain,
  held and cancelled work with per-target next actions and receipt details;
  bulk actions preview impact and link unresolved items. The cross-client
  agency calendar restricts clients by permission, separates tentative and
  confirmed schedules and computes the next future item.
- `/growth/contacts` — contacts, reusable segments, imports and the linked
  marketing timeline. `/growth/sales` holds fictional products, promo codes,
  orders, refunds and stock. `/growth/bookings` links campaign bookings,
  contacts and reminder suppression. `/growth/inbox` receives simulated
  replies with source, thread and ownership in Demo and Agency; standalone
  Growth loads the active workspace's real conversations and threads instead.
- `/growth/analytics` — objective definitions, current and prior period
  comparisons, confirmed/inferred/unattributed outcomes, client-safe reports
  and reconciled JSON exports.
- `/agency/calendar` — cross-client calendar scoped to accessible clients,
  with the assigned client only for reviewers.
- `/agency/clients/:clientId/...` — the same campaigns, content, templates,
  analytics and settings surfaces, scoped to that client workspace.

Marketing state lives under `kasitek-lab:marketing:growth:<workspaceId>` and
`kasitek-lab:marketing:agency:<clientId>`, with versioned schema and stale-tab
protection. Malformed or unsupported saved data is reported without silently
overwriting it; a storage quota error keeps the current page interactive and
explains that changes were not saved. If the tab falls behind another tab,
reload before continuing. Scheduled work reconciles on cold start without
re-sending completed recipients, unknown provider receipts require explicit
confirmation or retry, and resets are confirmed per scope while appearance
settings stay intact. These fixtures are local simulation only and do not
provide production authentication or server-side security.

The demo clock and simulation controls live only in Demo Lab mode. Advance the
marketing clock there to process scheduled sends, delayed rules and follow-ups;
use the deliveries and per-destination controls to test failure, replay and
reconciliation without any external request.

Standalone Growth Inbox uses the real Growth API: `GET /api/inbox/conversations`,
`GET /api/inbox/:id/messages`, `POST /api/inbox/:id/messages`,
`POST /api/inbox/:id/messages/:message_id/retry`, `POST /api/inbox/:id/read` and
attachment downloads. WhatsApp conversations also use the WhatsApp inbox routes
for star/delete, message delete, reactions and multipart media sends. Real mode
does not merge marketing simulation conversations, does not read or write
simulation session state and does not schedule simulated customer replies.
Attachments and reactions are available for WhatsApp conversations only, and
marking a conversation unread or closing/reopening it remains local UI state
because the Growth API does not persist those fields. Demo and Agency continue
to use the browser simulation path.

## Agents simulation

Growth, Agency and Demo share a simulated Agents workspace backed by the same
dashboard, work store, marketing records and client scope. New workspaces and
clients start without agents. The UI is draft-only and client-local until a
human explicitly activates a draft.

Key routes:

- `/growth/agents?tab=my-agents|templates|activity|approvals` — agent list
  (grid/list, search, status and Needs attention), 19 working workspace
  templates plus the separately scoped Customer Support prototype, activity
  with filters and approvals. Detail routes are `/growth/agents/:agentId`
  (Chat by default; `?tab=chat|tasks|activity|approvals|knowledge|settings`),
  `/growth/agents/new` and `/growth/agents/:agentId/edit?step=...`.
- `/agency/clients/:clientId/agents` and the matching detail/new/edit routes —
  the same workspace-scoped Agents surface for one client. Client reviewers see
  only shared client-safe review items in `/agency/clients/:clientId/agents`.
- `/agency/agents` — cross-client agency view for owners/admins. It aggregates
  read-only client agent summaries and links into each client workspace; client
  agents remain client-local and are stored per client.
- Agent creation supports template, plain-language description (deterministic
  fixture inference with missing-information notes) and blank paths. All paths
  converge on one centered, mobile-fluid editable draft with Identity, Knowledge,
  Tools and Test & activate steps. Tools are compact grouped switches for
  Marketing, Customers, Workspace and Sales surfaces, backed by the same scoped
  grants and knowledge sources. Consequential actions use the normal approval
  grants. Requests, schedules, events and campaign monitors use internal trigger
  handling without a trigger editor. Draft edits persist to the scope store;
  edits to active configurations use a local working copy and create a revision
  only on confirm.
- Agent Chat keeps separate local chat sessions per agent with a session list,
  New chat and reload persistence; linked runs stay inspectable from replies.
- Agent actions create ordinary editable `MarketingDeliverable` drafts in
  Content Studio (`needs_review`), internal `WorkTask` records or approval-gated
  simulated replies; publishing checks exact approval, destination health and
  the existing publishing queue. Reject, request changes, approval expiry,
  revoked access, human takeover and reassignment cancel or block stale work.
- The contextual Assistant is available from the topbar without creating an
  agent. It explains blockers from recorded evidence, summarises unread
  conversations, drafts editable proposals and can explicitly hand off to a
  named active agent with confirmation. Page context clears on scope switch.
- Agent events and mentions reconcile locally with stable event IDs. Event
  triggers watch recorded outcomes (`lead_created`, `purchase_recorded`,
  `booking_confirmed`), paused campaigns, approved deliverables and unanswered
  conversations. `@AgentName` comments in Content Studio feedback and Inbox
  social comments create one linked run and post the outcome back into the
  same thread. Replaying the same event ID does not duplicate runs or tasks.
- Contacts and Bookings expose **Assign agent** / **Check with agent** actions.
  Qualification, follow-up, availability, reminder and confirmation work links
  to the selected contact or booking, shows linked agent runs on the record,
  and reuses an existing run for repeated identical requests. Booking
  confirmations remain approval-gated and recheck capacity so competing
  reservations cannot double-book.
- Campaigns expose **Assign agent** and **Ask AI**. The campaign monitor stores
  a condition trigger and evaluates recorded leads against the campaign's
  simulated prorated budget; no-data periods show insufficient data, alerts
  notify once per crossing, and alerts create tasks/notifications only.
  Pausing the agent or revoking the monitor trigger stops further evaluation.
- The customer-facing Customer Support prototype is separate: it collects
  responsibilities, knowledge, support days/hours/timezone, runs in a simulated
  test channel and only activates that channel after testing and explicit
  confirmation. Guided checks preview missing source, out-of-hours,
  unavailable slot, explicit booking confirmation, competing reservation and
  human handover behaviour. Out-of-hours and missing-source questions escalate
  as tasks instead of replying; handover pauses the test conversation until an
  explicit restart. No real connection, publication or external message is
  used.

Agent state lives under `kasitek-lab:agents:v1:growth:<workspaceId>`,
`kasitek-lab:agents:v1:agency:<workspaceId>:client:<clientId>` and
`kasitek-lab:agents:v1:agency:<workspaceId>:portfolio`, with versioned schema
`1`, revision checks, stale-tab protection and non-destructive recovery.
Working copies for active-configuration edits use
`kasitek:sim-draft:agent-config:<agentsScopeKey>:<agentId>`. Simulated usage is
displayed in Rand minor units with no real charges. Existing manual task,
campaign, Content Studio and Inbox flows remain available when agents are
paused or disabled.

Demo Lab only: the **Simulation** sheet adds agent controls to disable agents
for manual fallback, inject the next action failure, record simulated leads
and clear campaign outcomes for threshold/recovery checks, replay the last lead
event with the same event ID to verify deduplication, and reset agents for the
current scope only. The customer-facing prototype is a separate Agents product
flow and is not a live channel deployment.

## Verification

Run `pnpm verify:boundaries`, `pnpm test`, `pnpm build` and `pnpm test:e2e`.
The browser suite starts local hosts on ports 3021-3024 for normal demo,
standalone Growth (including an ignored `--mode lab`), standalone Agency and
demo Lab mode. Standalone Growth and Agency servers get
`VITE_DEMO_APP_URL=http://127.0.0.1:3021` so `Try demo` crosses to the running
Demo server. `test/e2e/helpers.ts` stubs the standalone session bootstrap
endpoints (`mockStandaloneAuth`) so browser tests do not depend on local
backend processes; simulation flows seed the session through `signInSeeded` on
the Demo hosts. `public-entry.spec.ts` covers signed-out public
routes, `auth-lifecycle.spec.ts` covers Demo account, recovery, invitation and
conversion flows, `billing-lifecycle.spec.ts` covers plans, limits,
checkout, downgrade and invoice flows, `workspace-agency.spec.ts` covers
workspace isolation, revocations, Agency onboarding, reviewer access and Lab
mode behaviour, `marketing-suite.spec.ts` covers saved segments, linked
sales/timelines, Marketing Overview reconciliation/export and signed-in
client-reviewer permissions, and `agents.spec.ts` covers the creation wizard
reload and activation, Content Studio review/publish queue, approvals,
Inbox takeover, campaign monitors, delegated tasks, contextual assistant,
Agency client isolation/reviewer visibility, the customer-facing prototype
guided checks and handover, Contacts/Bookings linkage and deduplication,
comment mentions, event-trigger dedupe replay, injected failure retry, stale
two-tab recovery and mobile request changes with scoped reset preservation.
`real-inbox.spec.ts` covers standalone Growth Inbox loading real conversations,
marking read, sending a reply and avoiding simulated replies. Unit tests in
`packages/dashboard/test/agents.test.ts` and `agents-workflows.test.ts` cover
templates, prompt inference, validation, permissions, run
transitions/expiry/idempotency, limits, trigger timing/DST, knowledge scope,
duplicate/templates, monitor evaluation, assistant responses, event
collection/dedupe, comment mentions and prototype gates; `real-inbox.test.ts`
covers server conversation, message, reaction and attachment mapping.
With all three default hosts running, run `node scripts/routes.mjs`.
For [visual checks](scripts/parity.md), run `pnpm dev:dashboard` on port 3020
and run `node scripts/parity.mjs` here. All four targets use this checkout.

For a same-checkout comparison, run `node scripts/baseline.mjs` before edits
and `node scripts/baseline.mjs --candidate` afterwards. Compare using
`diff -qr .playwright/baseline/screenshots .playwright/candidate/screenshots`.
Both commands launch isolated Growth and Agency hosts and seed the dashboard
session. The baseline command replaces the previous local baseline.

## Release impact

Standalone Growth and Agency call their local product APIs for auth and
identity, standalone Growth Inbox calls the real Growth inbox APIs, and
standalone Growth marketing uses the local Growth Phase 5 `/api/marketing/*`
endpoints with a deterministic local fake provider boundary. Demo remains
browser simulation only; standalone Agency marketing remains explicitly
unavailable. No production deployment, production database migration or
external provider configuration is changed by this workspace alone; production
rollout and credentials remain separately approved work. Stop the local hosts
to return to the separate reference app.

Release record (local Phase 5 marketing wiring):

```text
Change: Wire standalone Growth marketing screens and store to local Growth /api/marketing APIs, add Agency explicit marketing-unavailable UI/API, and verify local browser → API → disposable PostgreSQL acceptance with a deterministic local fake provider.
Owner: Repository owner (local-only implementation request; not a production release or live pilot approval).
Risk: standard locally; high for any production promotion because this adds durable marketing schema, review/schedule/delivery state and provider-boundary behavior.
Affected services and user surfaces: kasitek-frontend packages/dashboard Growth/Agency marketing screens, shared API clients, live adapter/store, Agency unavailable guard; consumes products/growth/api /api/marketing/*, /api/orgs membership role and local deterministic fake provider; Agency API explicit 501 marketing routes.
Platform release version or release ID: not applicable locally; local main commit identifies the build.
API/schema/migration changes: local Growth additive migration 20261221090000_phase5_marketing_records and 34 /api/marketing/* endpoints; no production migration applied. Agency /api/marketing* returns 501 capability_unavailable.
Feature flag or rollout method: none for production. Demo/Lab live API guard remains hard-blocked; local fake provider makes no network call; billing gates activate only with BILLING_* configuration.
Analytics events and success metrics: not applicable locally; durable outcomes/receipts are product records, not production analytics events.
Logs, metrics, dashboards, and alerts: existing Growth API structured logs and test evidence only; no production telemetry or alerts added.
User, API, internal, and operational documentation: kasitek-frontend README/dashboard README, products/growth/docs/internal/architecture/phase5-marketing-api-map.md, access-control.md and local-development.md updated.
Validation evidence: local real-stack Playwright via test:e2e:real-stack (4 tests passed against 110 migrations and disposable PostgreSQL); focused backend marketing-phase5.test.ts and Agency marketing-unavailable.test.ts passed; frontend typecheck/unit/mocked browser/full browser/build/boundary checks recorded in the Linear Phase 5 evidence packet.
Rollback or disable plan: revert the local code changes and drop additive Phase 5 tables on the disposable local database; no production or external state exists. A future production rollout requires separate LI10 approval and rollback plan.
Post-release review date: not applicable locally; QA05 and LI10 remain open.
```

Release record (Growth Inbox wiring):

```text
Change: Wire standalone Growth Inbox to real Growth inbox and WhatsApp inbox APIs while preserving the existing Inbox layout and Demo/Agency simulation paths.
Owner: Repository owner (implementation request in current chat; not a production release approval).
Risk: standard — real inbox reads, replies, reactions and deletes now depend on the local Growth API and connected channel providers.
Affected services and user surfaces: kasitek-frontend packages/dashboard Growth Inbox page, shared conversation/message types, Growth API consumers.
Platform release version or release ID: not applicable locally; Git commit identifies the build.
API/schema/migration changes: no API or schema changes; frontend consumes existing `/api/inbox/*` and `/api/whatsapp/inbox/*` endpoints.
Feature flag or rollout method: none; real inbox mode derives from the standalone Growth host, with Demo and Agency keeping simulation.
Analytics events and success metrics: not applicable; no new production analytics.
Logs, metrics, dashboards, and alerts: existing API logs only; no new production telemetry.
User, API, internal, and operational documentation: kasitek-frontend/README.md updated for real Inbox endpoints, capabilities, local-only fields and verification.
Validation evidence: pnpm typecheck, pnpm verify:boundaries, pnpm --filter @kasitek/product-lab test (including real-inbox.test.ts), Playwright real-inbox.spec.ts, Demo Inbox regression specs, and manual local Growth Inbox verification against LABS ORG (180 conversations, 28 unread, real thread messages).
Rollback or disable plan: revert the Growth Inbox wiring commit; Demo and Agency simulation paths are unchanged and standalone Growth falls back to the prior simulation-backed Inbox only through revert.
Post-release review date: not applicable locally; review separately before production rollout.
```

Release record (auth wiring):

```text
Change: Wire standalone Growth and Agency login, session bootstrap, logout, tenant context and invite acceptance to the real local APIs; keep Demo simulation separate.
Owner: Repository owner (implementation request in current chat; not a production release approval).
Risk: standard — real auth paths now depend on local Growth/Agency APIs and Ory.
Affected services and user surfaces: kasitek-frontend apps/growth, apps/agency, shared real-auth provider and dashboard store; infra/identity-ory/hydra/clients.json (agency-partner client).
Platform release version or release ID: not applicable locally; Git commit identifies the build.
API/schema/migration changes: no API or schema changes; frontend consumes existing Growth `/api/auth/*`, `/api/orgs`, `/api/invitations/*` and Agency `/api/tenant/api/*` endpoints.
Feature flag or rollout method: none; auth mode derives from the host product, with Demo keeping simulation.
Analytics events and success metrics: Growth activity posts to `/api/auth/activity` as before; no new production analytics.
Logs, metrics, dashboards, and alerts: existing API logs only; no new production telemetry.
User, API, internal, and operational documentation: kasitek-frontend/README.md updated for auth flows, proxies, invite routes and verification.
Validation evidence: pnpm typecheck; Playwright public-entry, lab-mode, billing A08 and workspace-agency A14/onboarding specs; manual local OIDC/tenant/invite flows recorded in session.
Rollback or disable plan: revert the auth wiring commit; Demo simulation paths are unchanged and standalone apps can fall back to their prior behavior only through revert.
Post-release review date: not applicable locally; review separately before production rollout.
```

Prior release record:

```text
Change: Simulated Agents as teammates UI and shared browser records for Growth, Agency and Demo.
Owner: Repository owner (owner decision recorded in Linear plan 388ca9bd397d).
Risk: standard — browser-only simulation; no live effects, sends or spend.
Affected services and user surfaces: kasitek-frontend dashboard (Growth, Agency, Demo); topbar Assistant; Tasks/My work; Content Studio review/publish surfaces; Inbox; Campaigns; Agency portfolio/client overviews; Demo Lab Simulation sheet.
Platform release version or release ID: not applicable to local simulation; Git commit identifies the build.
API/schema/migration changes: browser-local versioned fixture schema (kasitek-lab:agents:v1, schema 1) only; no server API, database or production migration.
Feature flag or rollout method: none for production; agents are draft/approval-gated by default, and Demo Lab controls are compile-gated to Lab demo builds.
Analytics events and success metrics: not applicable to production; simulated usage and run/approval outcomes are visible in-agent.
Logs, metrics, dashboards, and alerts: not applicable to production telemetry; activity history and simulated run cost are local fixture data.
User, API, internal, and operational documentation: kasitek-frontend/README.md and packages/dashboard/README.md updated with routes, state keys, boundaries and verification.
Validation evidence: pnpm verify:boundaries, pnpm typecheck, pnpm test (agents unit suites), pnpm build and agents Playwright spec; existing browser suites retained.
Rollback or disable plan: pause or archive agents, disable agents in Demo Lab manual fallback, or use confirmed per-scope agent reset (or clear local fixture storage); manual Growth/Agency screens remain intact.
Post-release review date: not applicable to local simulation; review separately before any real integration or production rollout.
```
