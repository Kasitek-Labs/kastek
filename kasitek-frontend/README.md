# KasiTek frontend

Growth, Agency and Demo run the recovered Product Lab dashboard from commit
`eed3478`. All three use the existing browser simulation. Each origin has
separate local data. No production APIs, sign-in or credentials are required.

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

## Public entry

Fresh origins open signed out:

- Growth `/growth` and Agency `/agency` show the product landing pages. `/`
  redirects to the host product landing when signed out.
- Growth `/growth/pricing` and Agency `/agency/pricing` show the shared
  simulation catalog with a Monthly / Annual selector. The chosen plan and
  cadence are carried in the signup link.
- Demo `/` shows the product chooser with Growth and Agency previews.
- `Try demo` opens the seeded owner session stored under
  `kasitek:sim-session:v1`. Dashboard routes are guarded and signed-out deep
  links return to the public entry. Entering the demo never clears existing
  workspace selections or marketing records.
- When a demo session exists, the chooser offers `Resume <product>`.
  Demo Lab mode also exposes a `Fresh visitor` control that ends only the
  session and returns to the chooser.
- `/pricing`, `/login`, `/signup` and `/register` are standalone aliases for
  the host product routes; `/growth/register` and `/agency/register` alias
  signup. Verification, recovery, invite and onboarding aliases also resolve
  on standalone hosts.
- `/growth/login`, `/growth/signup`, `/agency/login` and `/agency/signup` are
  the simulated account entry screens. `/growth/verify`,
  `/growth/forgot-password`, `/growth/reset-password`, `/growth/auth-error`
  and the Agency prefixed equivalents complete the local account lifecycle.
  Verification and reset links are local, expiring, single-use demo tokens.
- `/growth/invite` and `/growth/invite/:id` (and Agency equivalents) show
  invitation context before authentication, then accept, decline or explain
  expired, revoked, already accepted and wrong-account states.
- After verification, `/growth/onboarding` offers **For myself** and
  **For an organization**. Existing personal workspace owners can reopen
  their workspace. Invited users can follow the invitation link instead.
  Only Demo Lab exposes the channel failure control during personal setup.
- `/agency/onboarding` shows agency, team and first client steps without
  creating a Growth workspace.
- `/growth/upgrade`, `/agency/upgrade`, `/growth/checkout`, `/agency/checkout`
  and `/:product/billing/invoices/:id` cover plan comparison, synthetic
  checkout and demo receipts. Billing lives in each workspace's Settings.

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

Use the tracked `kastek/kasitek-frontend` directory for all changes. The sibling
checkout does not follow these commits. The [baseline](scripts/baseline.md)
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
  reviews, library and the unified publishing queue.
- `/growth/contacts` — contacts, reusable segments, imports and the linked
  marketing timeline. `/growth/sales` holds fictional products, promo codes,
  orders, refunds and stock. `/growth/bookings` links campaign bookings,
  contacts and reminder suppression. `/growth/inbox` receives simulated
  replies with source, thread and ownership.
- `/growth/analytics` — objective definitions, current and prior period
  comparisons, confirmed/inferred/unattributed outcomes, client-safe reports
  and reconciled JSON exports.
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

## Verification

Run `pnpm verify:boundaries`, `pnpm test`, `pnpm build` and `pnpm test:e2e`.
The browser suite starts local hosts on ports 3021-3024 for normal demo,
standalone Growth (including an ignored `--mode lab`), standalone Agency and
demo Lab mode. Dashboard browser suites sign in through
`test/e2e/helpers.ts`; `public-entry.spec.ts` covers signed-out public
routes, `auth-lifecycle.spec.ts` covers account, recovery, invitation and
conversion flows, `billing-lifecycle.spec.ts` covers plans, limits,
checkout, downgrade and invoice flows, `workspace-agency.spec.ts` covers
workspace isolation, revocations, Agency onboarding, reviewer access and Lab
mode behaviour, and `marketing-suite.spec.ts` covers saved segments, linked
sales/timelines, Marketing Overview reconciliation/export and signed-in
client-reviewer permissions.
With all three default hosts running, run `node scripts/routes.mjs`.
For [visual checks](scripts/parity.md), run the unchanged sibling Product Lab
on port 3020 and run `node scripts/parity.mjs` here. Keep port 3020 reserved
for the reference during comparisons.

For a same-checkout comparison, run `node scripts/baseline.mjs` before edits
and `node scripts/baseline.mjs --candidate` afterwards. Compare using
`diff -qr .playwright/baseline/screenshots .playwright/candidate/screenshots`.
Both commands launch isolated Growth and Agency hosts and seed the dashboard
session. The baseline command replaces the previous local baseline.

## Release impact

Local simulation only. Production rollout, migrations, analytics, logging,
metrics and operational changes are not applicable. The Git commit identifies
the local build. Stop the local hosts to return to the separate reference app.
