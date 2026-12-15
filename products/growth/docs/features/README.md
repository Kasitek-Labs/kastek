---
owner: engineering
last_reviewed: 2026-12-15
---

# Feature map

This is the index of user-facing routes currently present in Growth. The Agency tenant portal
and central Admin UI live in their owning monorepo directories and are outside this Growth route map.
The legacy in-repo Agents workspace, assistant, MCP/OAuth integration, Telegram bridge and
operation-review page are retired; their records remain historical only.

For local startup, environment, and test commands, use [Local Development](../internal/development/local-development.md).
The main client runs on port `3000`; the other app ports and service prerequisites are listed in
that guide.

## Main client

React Router declarations are in `web/src/routes.ts`; route modules remain under `web/src/app/`.
`web/scripts/route-contract.json` records the complete 48-route URL inventory and alias behavior.
The table below groups those routes by feature; it is not the complete route list.

| Feature area | User entry point | Source route | Verification starting point |
| --- | --- | --- | --- |
| Public landing | `/` | `page.tsx`, `landing.module.css`, `root.tsx` | Public page carries Growth content, signup/sign-in actions and Labs links. Production build prerenders public HTML. Inspect raw HTML metadata, canonical URL, sitemap, robots, and real HTTP status using `web/scripts/serve.mjs`. Signed-in navigation resolves in the browser; private session data is excluded from the prerender. |
| Shared login | `/login`, `/signup`, `/auth-error`, `/onboarding`, `/invite/<token>`, workspace Account security | `(auth)/`, `onboarding/`, `invite/`, `components/auth/` | Provider login, registration and account management use Labs Ory through Core. [Frontend contracts and verification](../internal/development/shared-login-frontend.md). Browser verification requires the configured Labs identity runtime, Core database and email delivery; Google additionally needs its configured OAuth client. |
| Campaigns | `/campaigns`, `/campaigns/create`, `/campaigns/<id>` | `(dashboard)/campaigns/` | Compact status-filtered records, four-step creation with authoritative audience preflight, explicit draft/send/schedule review and a recipient/template inspector preserve lifecycle and recovery controls. Run `playwright.campaigns.config.ts` and the migration draft-save journey; API recovery tests cover queue semantics. [Campaign behavior and verification](../internal/architecture/campaigns.md). Live delivery and model quality remain owner acceptance. |
| Contacts | `/contacts` | `(dashboard)/contacts/page.tsx` | Real contact rows, list/consent filters, pagination and a responsive record inspector retain CSV import/export, custom fields, consent and editing. Current-page sorting, field visibility, explicit page selection and formula-safe selected CSV export are available; single-contact creation reuses the existing import contract. The linked customer detail keeps channel identities and activity. Run the saved-edit migration journey and focused Contacts design checks; consent is separate from customer lifecycle. |
| Inbox | `/inbox` | `(dashboard)/inbox/page.tsx` | Channel tabs remain above the conversation list and reading pane. Search filters names, contact identifiers, previews and connected accounts; unread/starred filters remain available. Selected conversations show actual contact details and recent message activity in a sidebar from 1280px or a smaller-screen drawer. The reply composer keeps its Send action visible. SMS remains unavailable. Run the controlled `playwright.inbox.config.ts` browser journeys for channel navigation, search, mobile details and persisted replies; live delivery needs the configured provider. |
| Calls | `/calls` | `(dashboard)/calls/page.tsx` | Verify filtered call history, responsive details, partial-read failures and Twilio cancellation/cleanup with `playwright.communications.config.ts`. Live calls remain owner-run. |
| Connections | `/connections`, `/connections/whatsapp-onboarding` | `(dashboard)/connections/` | Verify connected-account state, split-host OAuth callback → authenticated completion, and WhatsApp onboarding with the required provider configuration. Social provider connections and credentials remain in `services/channels` when configured; Growth keeps its own account projections and publishing controls. |
| Templates | `/templates` | `(dashboard)/templates/page.tsx` | Verify scoped template filters, responsive previews, two-account creation, retained input and persisted provider-review state with `playwright.communications.config.ts`. Live submission/sync remain owner-run. |
| Calendar and bookings | `/calendar`, `/bookings` | `(dashboard)/calendar/page.tsx`, `(dashboard)/bookings/page.tsx` | Open the route with the required service and test data available; verify the visible event or booking and its persisted result. |
| Content | `/content`, `/content/posts`, `/content/calendar`, `/content/history`, `/content/media`, `/content/templates` | `(dashboard)/content/` | `/content` presents the unified post-state library with search, platform/status filters and a selected-post preview. `/content/posts` remains a Published-first entry. Media library and social templates support retained upload reuse, metadata/usage/archive, literal field previews, independent drafts, duplication and Save as template. WhatsApp `/templates` remains separate. [Content reuse](../public/docs/operations/content-reuse.md) and [technical behavior](../internal/architecture/content-library.md) describe contracts and verification. The responsive four-step New post composer has a compact writing area, numbered thumbnails with the first item marked Cover when several are attached, drag handles, and Move earlier/Move later actions for keyboard and touch. The same attachment order carries into previews and saved posts. The fallback Instagram image URL is collapsed under Use an image URL. Detail, calendar, history, consent and publishing actions remain reachable. Saved drafts and scheduled posts use a direct editor; confirmed Facebook-only posts support text/caption updates and single-photo removal on the existing provider post. Published media replacement and destination changes are unavailable. Threads-only published edit previews and execution report the Threads API limitation explicitly and preserve the Threads destination in the preview. Drafts require a platform but can be saved before connecting an account; scheduling and publication require selected connected accounts. The controlled draft-save and unconnected Facebook journeys verify preview, retained platform copy and editing the same record at mobile, tablet and desktop widths in both themes. Database checks cover persistence, account isolation and manual channel response fields. Controlled publishing checks cover valid JSON batch requests, destination names, retained drafts after unreadable responses and automatic processing-to-terminal status updates without losing composer input. Instagram accepts one image or a carousel of up to 20 attached images; Facebook, Threads and LinkedIn remain single-image. See [draft destinations](../internal/architecture/growth-operations.md#draft-destinations). Live publication remains owner acceptance. Repurpose creates a linked draft on another supported social platform through the shared Content Studio dialog. |
| Analytics | `/analytics` | `(dashboard)/analytics/page.tsx` | The Growth client requests Analytics catalog and report data through its `/api/analytics` routes. Analytics service source and local setup live in Labs. This source move preserves the Growth client routes and configured endpoint; it does not verify a live report response. |
| Workspace | `/workspace`, `/workspace/team`, `/workspace/settings`, `/workspace/profile` | `(dashboard)/workspace/` | Overview uses a compact metric strip, activity chart, real attention counts, recent campaigns and workspace totals. Metric definitions and coverage come from the existing analytics contract; unavailable data is not zero. Date/metric selectors and report context behavior remain. Other workspace routes retain their current data flows. |
| Billing | `/billing`, `/upgrade`, `/upgrade/<planKey>` | `(dashboard)/billing/page.tsx`, `(dashboard)/upgrade/page.tsx`, `(dashboard)/upgrade/[planKey]/page.tsx` | Plans, prices, trials, and usage allowances come from the central billing catalog and are filtered to the account currency. Customers can start the configured one-time trial without a card and manage subscriptions through the configured billing environment. Billing settings show the current plan, invoices and renewal date; cancellation takes effect at the end of the period and can be reversed. Use a test account and the configured billing test environment; do not use live payment credentials for local verification. |
| Public pricing | `/pricing` | `app/pricing/page.tsx`, `components/pricing/public-pricing-page.tsx` | Public plan cards and comparison come from `GET /api/public/plans`, which returns only active customer-visible catalog plans without requiring a workspace session and omits internal billing fields. Paid plan calls to action route through signup to the in-app plan page. The page is canonical at `https://app.kasitek.co.za/pricing`, is listed in the sitemap, and supports mouse and keyboard card selection. Verify that plan names, prices and visible limits match the active catalog. |
| Developer surfaces | `/developers`, `/developers/api`, `/developers/cli`, `/developers/api-keys`, `/developers/resources` | `(dashboard)/developers/` | Developer API keys authenticate the Growth `/v1` REST API from scripts and integrations. The REST API, canonical operation catalogue and OpenAPI contract share workspace authorization, scopes, bounded results and receipts. MCP and Growth agent OAuth were retired; the standalone Agents platform has its own contracts. [Public API v1](../public/docs/api/public-v1.md) records the current REST contract. |

## Workspace appearance

Growth uses the shared `@kasitek-labs/ui` Geist theme and controls, with white light
surfaces and neutral charcoal dark surfaces. The dashboard retains its own navigation
and data flows. Appearance settings under `/workspace/settings?section=appearance`
retain theme, accent, density and motion controls. Existing saved accents remain;
unset preferences use blue. Preferences remain local to each browser origin.
The sidebar uses the bundled KasiTek logo in expanded and collapsed states, with the workspace switcher, quick search and account/settings footer. The posts calendar is available within Posts at `/content/calendar`; it has no separate sidebar entry. The existing `/calendar` URL and quick-search entry remain available. Connections offers direct Instagram Business/Creator login without a Facebook Page, alongside the Page-linked Meta option. Verify direct login → account identity → granted capabilities separately from Page discovery. Connections uses a searchable account table with status filters, a compact categorized provider catalogue, and existing email/OAuth APIs. Provider access selection, manual WhatsApp setup and connection reporting remain reachable.
The Growth redesign uses Hugeicons Stroke Rounded
through `components/ui/interface-icons.tsx`; provider logos remain separate. Public
landing styles retain their cream and green treatment.

## Frontend and offline verification

The built Vite application uses the same-origin API proxy in `web/scripts/serve.mjs`.
The route contract check covers all 48 current pages and aliases.

`api/tests/frontend-identity.test.ts` passed against the built proxy, a synthetic OIDC provider,
and an isolated database. It verifies product persistence, uploads larger than 5 MB, private
inbox/notification ownership, developer key rotation, and logout. These checks use controlled
boundaries and do not qualify live provider accounts.

The static `/manifest.webmanifest` keeps the installed app identity and scope. `/sw.js` caches
only selected public static assets and `/offline.html`. It never stores authenticated documents,
API responses, invitations, or OAuth returns. Push payload and same-origin click restrictions
have unit coverage; actual push delivery remains owner acceptance.

## Retained compatibility

Existing database columns and historical receipts that mention retired agents or conversations
remain for operational rollback. They are not active product entry points. See
[Agents and Evals retirement](../../../../docs/operations/agents-evals-retirement.md) for the
source classification and rollback boundary.
