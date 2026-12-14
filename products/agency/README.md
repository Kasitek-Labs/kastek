# Kasitek Agency

Agency owns the tenant API, its database schema and migrations, and the tenant portal.

[Managing marketing for a client](docs/marketing.md)

## Agency console

- **Clients** lists linked client workspaces. Search by name or open a workspace
  from its row.
- **Create client** opens the setup form from the client list. Successful creation
  opens the new client's settings.
- Open **Settings** from the account menu for Brand, Domains, Passkeys, Sessions,
  and Appearance.
- Appearance offers eight theme palettes, separate light, dark, and system modes,
  density, and a reduced-motion switch. Slate is the default. Preferences apply
  immediately across the Agency console, client workspaces, and signed-in
  customer portal on the current browser and host.
  Public sign-in and portal entry use the configured brand colours.
- The account menu also contains theme switching and sign-out.

### Branded customer portal

**Settings → Brand** edits the customer portal design. Owners and admins can change
the agency identity, welcome page, and workspace heading. The live preview shows
the welcome, sign-in, and workspace layouts at desktop or mobile width. The
workspace preview uses sample content.

Save a draft to keep work between sessions. Publish to update the customer portal on each
workspace's `/portal/<workspace>` link. Draft images are accessible to editors in
the agency until they are published. Publishing records the revision in the
agency's audit log.

Creating a client creates its workspace, adds the client admin as the primary
contact and issues a workspace invite in the same operation. Agency owners and
admins can archive a client; a workspace owner can delete their own workspace.
Both actions revoke access and pending invites while keeping records. The invite uses the
existing tenant admin setup flow. Accepting that invite signs the browser into
the Client Portal and clears any existing agency session, so the new account
is the current principal. The client page shows the primary contact and invite
state, with a resend action.

Clients use the workspace link from their invitation. The workspace link selects
the workspace, then opens the Client Portal sign-in flow. Workspace credentials and
permissions still apply. Customer invitations can be opened from the shared local
host because the invite token is resolved globally; accepting the invitation
selects its workspace before opening the customer portal. There is no agency-wide shared sign-in page; that
required an extra workspace link and duplicated the invitation flow.

### Client portal

The client team signs in on the workspace's own host. The Client Portal is deliberately small:

- `/` — Overview: pending approvals and recent decisions.
- `/approvals` and `/approvals/:id` — review, comment, approve or request changes.
- `/account` — profile, workspace and sign out.

The Client Portal has its own shell and sidebar. It does not expose campaigns,
work, assets, business profile, customers, leads, reports, billing, agency settings,
the agency switcher or the client switcher. The Agency Client Hub provides Overview,
Business profile, Campaigns, Work, Approvals, Reports, Team, Portal and Settings.
Legacy workspace paths redirect to the Client Portal.

## Engagement workflow

The Agency Client Hub runs the client engagement:

- **Business profile** records the business, audience, offers, channels, goals and voice. It is a read-only document with one edit action.
- **Campaigns** hold the objective, dates, budget, channels and deliverables.
- **Work** is the deliverable board. Each deliverable has content, versions, comments, assets, an assignee and a status.
- **Assets** holds images and documents for a campaign or deliverable.
- **Approvals** is the client decision queue. It shows work awaiting a decision. Submitting a deliverable moves it to client review; approving or requesting changes records the decision and notifies the team.
- **Reports** records campaign metrics by period. Social insights sync into campaign metrics.
- **Content** supports social posts, ad creatives, emails and blogs. Repurpose creates linked drafts across formats and channels.
- Approved email, blog and ad content can be exported or pushed through the configured delivery hook. Ad exports stay paused and never activate spend.

The agency console has an overview at `/app`, a cross-client content queue at `/app/content`, and a client hub at `/clients/:id`. The client hub has its own sidebar and shell; it does not use the agency sidebar or the Client Portal shell. Its Business profile, Content, Campaigns, Work, Approvals, Reports, Team and Portal sections operate in place. A Clients button returns to the clients list. The Agency Client Hub is where agency staff manage everything. The Client Portal is the separate client-facing review surface. The agency overview shows pending approvals, and `/app/content` shows upcoming scheduled content and approval bottlenecks across clients.

The old Content, Nurturing, AEO, Voice, Reputation, Ad creative and Reporting screens remain in the source but are not routed. Customer portal users still use `/client`, which remains separate from the Client Portal. The current agency UI has no customer management screen.

See [engagement workflow](docs/architecture/engagement-workflow.md) for the data model, routes, statuses and permissions, [content delivery](docs/architecture/content-delivery.md) for repurposing, the agency queue and delivery exports, and [channels](docs/architecture/channels.md) for social connections. Set `TENANT_ENGAGEMENT_UI_ENABLED=false` to hide the engagement navigation and routes. Set `TENANT_ENGAGEMENT_UI_AGENCIES` to a comma-separated agency slug allowlist for a per-agency rollout.

## Verification

```sh
pnpm --dir products/agency/api test
pnpm --dir products/agency/web lint
pnpm --dir products/agency/web build
pnpm verify:boundaries
pnpm --dir products/agency/web test:e2e
```

The Playwright flow needs the local Agency API, web server and Mailpit. It defaults to `http://agency.localhost:3010` and `http://127.0.0.1:8025`. It covers the agency console, Client Portal, Agency Client Hub content flow and flag-off navigation/route behavior. The customer portal creation flow is not covered after the Client Portal v1 cut. Set `AGENCY_E2E_BASE_URL`, `AGENCY_E2E_MAILPIT_URL` and `AGENCY_E2E_DATABASE_URL` when those differ. The test reads `api/.env` for the database when `AGENCY_E2E_DATABASE_URL` is unset, and removes its agency and workspace when it finishes.


## Source layout

- `api/` — Tenant Platform API and SQL migrations.
- `web/` — tenant and client portal.
- `api-client/` — the portal's required tenant API client.

## Local commands

Use Node 24.15.0 and pnpm 10.30.1 from the repository root:

```sh
pnpm install --frozen-lockfile
pnpm build:shared
pnpm dev:agency
# In a second terminal, after configuring Agency's local environment:
pnpm dev:agency-api
```

The TypeScript Tenant API is under `api/src/`. The retired Rust implementation remains
recoverable at Agency commit `2c7902170a8f75257c0e47b86ffaf38068dd2227`.

Copy `api/.env.example` to `.env` in the same directory and
configure a dedicated Agency PostgreSQL database. `TENANT_DEFAULT_WORKSPACE_SLUG`
is optional and is only needed for legacy staff/client login without a selected
portal URL. Agency signup and business creation do not need a pre-created
workspace. Then run:

```sh
pnpm --dir products/agency/api start
```

The API binds port 8090 by default and exposes `/health`. Startup applies the
all Agency SQL migrations using the same SQLx ledger, SHA-384 checksums
and database advisory lock. Do not start it against another product's database.
The portal runs on port 3010 and proxies through `TENANT_BACKEND_URL`, defaulting
to `http://localhost:8090`.

Agency signup, members and sign-in are Agency-owned. Set `TENANT_AGENCY_BASE_DOMAIN`
(for example `agency.localhost`) and the same `TENANT_PROXY_SECRET` in the API
and web environments, then open `http://localhost:3010/register`. In development
without Resend, the signup response includes the verification link. No partner
OIDC client is required.

Run the Analytics publisher and backfill in separate native processes using
`KASITEK_PROCESS=analytics-publisher` or `analytics-backfill-worker`. The publisher
mode runs both loops, matching the source service. They require private ingestion
configuration; the API does not start these loops automatically.

Shared TypeScript packages resolve through the root workspace and explicit package exports.
Hosted source paths and production settings still require verification.
No hosted deployment has been performed.

## Ownership and integration

The TypeScript migration has not deployed either service. Labs Admin consumes
the Tenant API's provisioning endpoints. Portal routing, authentication
cookies, tenant domains, Analytics publication, and private TypeScript package
ownership are recorded in
[source boundaries](docs/source-boundaries.md).

For a future Railway deployment, configure the monorepo workspace and service source
`products/agency/api/`; see the [hosting cutover record](../../docs/operations/hosting-cutover.md).
The service package retains `pnpm build` and `pnpm start`. Set `TENANT_SERVER_PORT` or Railway's `PORT`, health path
`/health`, and a dedicated Agency database URL. The API and dedicated workers use
the same artifact with different `KASITEK_PROCESS` values. All processes run the
same guarded migration startup. Hosted build access and deployment settings have
not been verified or applied.

## Agency frontend

The landing page, agency business manager and white-label portal use React,
TypeScript, React Router and Vite. The visual foundation is copied from the
Agents app, including Geist fonts, sidebar/header and appearance preferences.
Business branding is separate from the agency brand and the agency's appearance preferences.

Shared UI primitives and the domain studio contract are documented in
[shared-ui](docs/architecture/shared-ui.md).

Use Node 24. From the repository root run `pnpm dev:agency` for the frontend at `http://localhost:3010`.
The Tenant API remains at port 8090. Vite forwards `/api/tenant/*` to it,
including cookies and authentication redirects. Set `TENANT_BACKEND_URL` in
`web/.env.local` if the API is elsewhere. Never put client
secrets in `VITE_*` variables.

For a local production build, run `pnpm build:agency`, followed by
`pnpm --dir products/agency/web start`. This starts the native
static server and API proxy on port 3010. `PORT` and `HOST` override the listening
address; the default is loopback. When hosted behind HTTPS, configure
`PORTAL_PUBLIC_PROTOCOL=https` and the corresponding existing Agency auth/public
URL settings. Deployment itself is outside this UI migration.

Focused proxy verification: `pnpm --dir products/agency/web test:server`.

## Shared agent execution

Authorized staff can open **Assistant** from a client detail page. Agency owns the session,
workspace/client assignment, setup mappings and metadata grant; the shared Agents runtime owns
accepted work and context. Conversations, activity, elapsed time, subagent modals and reviewed
memory management use the shared UI package. Memory starts disabled. Legacy voice/metadata
records do not become executable shared agents automatically.

Configure separate private ingress/action trust and an explicit managed model profile before use.
The [capability reference](docs/agent-capabilities.md) lists endpoints, current client boundaries,
environment settings, migrations, verification and rollback. Ordinary Agency features continue
independently when shared execution is unavailable. No production rollout is implied.
