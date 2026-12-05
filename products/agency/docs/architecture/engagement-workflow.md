# Agency engagement workflow

The engagement workflow turns an agency client workspace into a record of the work the agency is doing for that client.

## Terminology

- **Agency** — the business using the product.
- **Client** — an agency client workspace. The agency console lists clients.
- **Customer** — a customer of the agency's client. These remain in `tenant_clients` and use the customer portal.
- **Campaign** — a bounded piece of marketing work with an objective, dates, channels, budget and deliverables.
- **Deliverable** — one unit of work in a campaign.

## Surfaces

### Agency console

- `/app` — cross-client overview.
- `/app/businesses/:id` — client dashboard with Overview, Campaigns, Work, Approvals, Reports, Team, Portal and Business profile tabs. These tabs are embedded in the agency console; they do not switch into the client workspace shell.
- `/app/businesses/:id/settings` — existing rename, invite and archive controls.
The agency overview surfaces work waiting on a client decision. The approval queue itself is inside each client workspace; there is no agency-level approvals page.

### Client workspace

- `/` — workspace overview with the work that needs attention.
- `/brief` — the business profile: a read-only account of the client's context, audience, offers, channels, goals, voice and website. One edit action opens the profile form.
- `/campaigns` and `/campaigns/:id` — campaign plan and deliverables.
- `/work` and `/work/:id` — deliverable board, content, versions, comments and approvals.
- `/approvals` — work awaiting a decision.
- `/reports` and `/reports/:id` — campaign metrics and reporting periods.

The old Content, Nurturing, AEO, Voice, Reputation, Ad creative and Reporting navigation entries were removed. Their routes remain in the bundle for source compatibility but are not linked. Content and ad work now lives in deliverables, and reporting lives in Reports.

### Customer portal

`/client` remains the portal for the agency client's customers. It is separate from the client workspace and is not used for agency approvals.

## Data model

Migration `20261205120000_engagement_workflow.sql` adds:

- `workspace_briefs`
- `workspace_campaigns`
- `workspace_deliverables`
- `workspace_deliverable_versions`
- `workspace_deliverable_comments`
- `workspace_approval_events`
- `workspace_assets`
- `workspace_campaign_metrics`
- `notifications`
- `agency_business_assignments`

All tables are additive and scoped by `workspace_id`. Campaign and deliverable tables use `ON DELETE CASCADE` from the workspace and campaign. Audit rows and notifications retain bounded identifiers rather than content.

## Campaign and deliverable status

Campaigns: `draft`, `active`, `paused`, `completed`, `archived`.

Deliverables: `draft`, `internal_review`, `changes_requested`, `client_review`, `approved`, `scheduled`, `published`, `archived`.

Allowed deliverable transitions:

- `draft` → `internal_review`, `client_review`, `archived`
- `internal_review` → `draft`, `client_review`, `archived`
- `changes_requested` → `draft`, `internal_review`, `client_review`, `archived`
- `client_review` → `draft`, `approved`, `changes_requested`, `archived`
- `approved` → `draft`, `scheduled`, `published`, `archived`
- `scheduled` → `approved`, `published`, `archived`
- `published` → `archived`
- `archived` → `draft`

Submitting a deliverable moves it to `client_review` and records a `submitted` approval event. Approving or requesting changes records the decision and notifies the creator and assignee. Every action writes an audit log row.

## API

Workspace routes:

- `GET/PUT /api/workspace/brief`
- `GET/POST /api/workspace/campaigns`
- `GET/PATCH/DELETE /api/workspace/campaigns/:id`
- `GET/POST /api/workspace/deliverables`
- `GET/PATCH /api/workspace/deliverables/:id`
- `POST /api/workspace/deliverables/:id/submit`
- `POST /api/workspace/deliverables/:id/approve`
- `POST /api/workspace/deliverables/:id/request-changes`
- `GET/POST /api/workspace/deliverables/:id/comments`
- `POST /api/workspace/deliverables/:id/versions`
- `GET/POST /api/workspace/assets`
- `GET /api/workspace/assets/:id/content`
- `DELETE /api/workspace/assets/:id`
- `GET /api/workspace/engagement/summary`
- `GET /api/workspace/notifications`
- `POST /api/workspace/notifications/:id/read`
- `GET /api/workspace/reports`
- `GET /api/workspace/reports/:id`
- `POST /api/workspace/reports/:id/metrics`

Agency routes:

- `GET /api/agency/overview`
- `GET /api/agency/businesses/:id/summary`
- `GET /api/agency/approvals` — overview count and list; there is no agency approvals page.
- `GET/POST /api/agency/businesses/:id/assignments`
- `DELETE /api/agency/businesses/:id/assignments/:identityId`

## Permissions

- Workspace owner, admin and account manager: brief, campaigns, deliverables, approvals, reports and team.
- Content manager: brief, campaigns, deliverables and internal review.
- Viewer: read-only.
- Agency owner/admin: agency overview, client hub, assignments and opening the client workspace.
- Agency member: read-only agency surfaces.
- Customer portal users: customer-scoped leads, conversations and published portal content only.

## Agency client dashboard mode

The agency client hub embeds the existing workspace panels under `/app/businesses/:id/...`. The embedded provider selects the client workspace slug so the workspace APIs resolve against that client. `Layout` renders the panels without a second workspace shell, and `ProtectedRoute` accepts the agency session for these embedded routes. The client workspace remains a separate surface for the client's own sign-in.

## Assets

Workspace members can upload images, documents and other files up to 2 MB. Assets can be attached to a campaign or a deliverable, previewed from the authenticated content endpoint and removed by a workspace editor. When the Agency S3 configuration is present, the bytes are written to object storage and `workspace_assets.storage_key` is set; otherwise the bytes stay in the row for local development.

## Customer invitations

A customer invite token is resolved without a host workspace lookup, so the invite link works on the shared local host. The accept response includes the workspace slug, and the customer portal stores it as the active workspace before loading `/client`. Existing customer sign-in still uses the workspace link from the published portal.

## Rollout flag

`TENANT_ENGAGEMENT_UI_ENABLED` controls the engagement navigation and routes. It defaults to `true`. `TENANT_ENGAGEMENT_UI_AGENCIES` optionally limits the UI to a comma-separated agency slug allowlist. Set the global flag to `false` to hide the agency overview, client hub tabs and the workspace Brief, Campaigns, Work, Assets, Approvals and Reports surfaces. The public agency and tenant context responses expose the same flag, and the web redirects direct engagement routes to the existing client list or workspace home.

The public agency context evaluates the flag for the resolved agency. The workspace context evaluates it for the agency linked to the workspace; standalone workspaces require the global flag and an empty allowlist.

## Known gaps

- Customer portal work, approvals and reports are not part of the customer portal. Those actions belong to the client workspace.
- Campaign metrics are manual only. Ad-platform imports and automated publishing are not implemented.
- The old placeholder modules are hidden, not deleted.
