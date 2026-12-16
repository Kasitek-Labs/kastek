# Phase 0 frontend baseline

Recorded on 16 December 2026 for the Phase 0 slice of the frontend plan. Scope was inspection, inventory and pre-change screenshots only. No tracked application code, parity thresholds or fixtures were changed.

## Checkout and capture evidence

- Working checkout: `/home/enoch/aworkspace/kasitek-labs/kastek/kasitek-frontend`.
- Pre-change tracked HEAD inspected: `389d7a37f` (`Document the tracked simulation workspace as the frontend working copy`). Other workers were active during the session and later added Phase 1 simulation files; the captures below were taken before those Phase 1 changes.
- Node `v24.22.3`, pnpm `10.30.1` from the requested Node 24 path.
- Read-only design reference: sibling `/home/enoch/aworkspace/kasitek-labs/kastek-marketing-suite` at `40a32a577`. It was not modified.
- Existing servers on `3020` and `3030`–`3033` belonged to other checkouts/workers and were not used.
- Capture tool: `scripts/baseline.mjs`, resolving the existing `@playwright/test` from `packages/dashboard/package.json`. It starts fresh Vite hosts from this checkout on isolated ports `3140` (Growth) and `3141` (Agency), captures each route in a fresh browser context with blocked service workers, cleared storage, fixed clock `2026-12-07T10:45:00+02:00`, `Africa/Johannesburg`, `en-ZA`, reduced motion, and stops its hosts on exit.

Reproduction command:

```sh
export PATH=$HOME/.nvm/versions/node/v24.22.3/bin:$PATH
node scripts/baseline.mjs
```

### Captured routes and viewports

All 12 captures passed route, visible-content marker, error-overlay, page-error, console-error and external-request checks. Horizontal overflow was `0px` for every capture. Artifacts are under the ignored `.playwright/baseline/` directory (`screenshots/<viewport>/<route>.png`, `report.json`).

| Route key | Path | Host |
| --- | --- | --- |
| `settings` | `/growth/workspace/settings?section=appearance` | Growth |
| `upgrade` | `/growth/upgrade` | Growth |
| `campaigns` | `/growth/campaigns` | Growth |
| `agency-overview` | `/agency/overview` | Agency |

Viewports: desktop `1440x900`, tablet `820x1180` (touch), mobile `390x844` (mobile + touch).

Captured storage keys on every isolated origin: `kasitek-lab-org`, `kasitek-lab:marketing:growth:labs`, the theme keys (`kasitek-lab-theme`, `kasitek-lab-accent`, `kasitek-lab-reduce-motion`, `kasitek-lab-glass`, `kasitek-lab-page-transparency`, `kasitek-lab-bg-blur`, `kasitek-lab-bg-overlay`, `kasitek-lab-bg-opacity`, `kasitek-lab-gap`, `kasitek-lab-radius`). The Agency origin also writes `kasitek-lab:marketing:growth:labs` because `MarketingStoreProvider` defaults its scope to `growth:<activeOrgId>` on non-client routes.

## Actual tracked frontend inventory

### Hosts and route guards

| Host | Command | Default port | Product routes | Notes |
| --- | --- | --- | --- | --- |
| Growth standalone | `pnpm dev:growth` | `3030` | `/growth/*` | `__KASITEK_DEMO_LAB__` compile-time false |
| Agency standalone | `pnpm dev:agency` | `3031` | `/agency/*` | `__KASITEK_DEMO_LAB__` compile-time false |
| Default Demo | `pnpm dev:demo` | `3032` | both prefixes on one origin | no Lab panel or Catalog route |
| Demo Lab | `pnpm dev:lab` | `3033` | both prefixes on one origin | Lab panel via `Ctrl+Shift+L`, Catalog route, no auth protection |

Route enforcement in `packages/dashboard/src/app.tsx`:

- `/` always redirects to `/growth/campaigns`; `/catalog` redirects to `/growth/catalog` only in Demo Lab mode, otherwise `/growth/campaigns`.
- Growth standalone redirects any non-`/growth` direct path to `/growth/campaigns`. Agency standalone redirects any non-`/agency` direct path to `/agency/overview`.
- The exception is a `PUSH` navigation from the other product's path, which renders `SwitchHost` and replaces the location on port `3030`/`3031` with the same path, search and hash. A normal URL load of the wrong product does not switch hosts.
- Demo shares one origin; the product switcher navigates to the other product's home path.
- `App` has no session, membership, role or invitation guard.

### Growth routes (`app.tsx`, `products.ts`)

Home: `/growth` → `/growth/campaigns`.

Main screens:

- `/growth/workspace` (OverviewPage), `/growth/work`, `/growth/tasks`.
- `/growth/workspace/settings` (SettingsPage tabs: Workspace, Profile, Appearance, Notifications, Billing).
- `/growth/workspace/team` (TeamPage), `/growth/workspace/team/new` → team `?invite=1`.
- `/growth/workspace/notifications` → settings `?section=notifications`; `/growth/workspace/profile` → settings `?section=profile`.
- `/growth/upgrade` (UpgradePage), `/growth/upgrade/:planKey` → `/growth/upgrade`.
- `/growth/billing` → `/growth/workspace/settings?section=billing`.
- `/growth/campaigns`, `/growth/campaigns/create` → `?new=1`, `/growth/campaigns/:campaignId`.
- `/growth/content` and query views (`?view=...`); redirects: `/growth/content/posts` → `/growth/content`, `/growth/content/posts/:id` → `?edit=:id`, `/growth/content-studio` → `/growth/content`, `/growth/content/planning-concept` → `/growth/content`, `/growth/content/calendar` → `?view=calendar`, `/growth/content/media` → `?view=library`, `/growth/content/history` → `?view=history`, `/growth/content/templates` → `?view=templates`.
- `/growth/content/analytics` and `/growth/analytics` render `MarketingAnalyticsView`; `/growth/templates` renders `TemplatesPage`.
- `/growth/inbox`, `/growth/calls` → inbox, `/growth/contacts`, `/growth/contacts/:id` → `?contact=:id`, `/growth/bookings`, `/growth/calendar`.
- `/growth/developers` plus `api-keys`, `api`, `cli`, `mcp`, `resources` all render `DevelopersPage`.
- `/growth/connections`.
- `/growth/catalog` renders `CatalogPage` only in Demo Lab mode, else redirects to `/growth/campaigns`.
- Any other `/growth/*` path renders `PlaceholderPage` ("This screen is next").

### Agency routes

Home: `/agency` → `/agency/overview`.

- `/agency/overview` (AgencyOverviewPage), `/agency/clients` (AgencyClientsPage, "New client" only shows a toast).
- `/agency/members` and `/agency/settings` are `PlaceholderPage`; no Agency pricing, billing, auth or account routes exist.
- `/agency/catalog` is Lab-mode only, else `/agency/overview`.
- `/agency/clients/:clientId` shell redirects index to `overview`; valid client IDs are static `labs`, `e2e`, `northwind`, `harbor` in `products/agency/data/clients.ts`; unknown ID redirects to `/agency/clients`.
- Client routes: `overview`, `campaigns`, `campaigns/:campaignId`, `content`, `templates`, `analytics`, `settings` (client-scoped connections, not general settings). The client nav also links `brief`, `work`, `team`, `portal`; those hit `ClientWorkspacePage` → `PlaceholderPage`. Any other child path also hits that placeholder.
- Top-level `*` redirects to the host product home (`/growth/campaigns` or `/agency/overview`).

### Routes proposed by the plan that do not exist yet

There are no `/growth` or `/agency` landing/pricing/account/auth/verification/recovery/invitation/onboarding/checkout/invoice routes. Specifically absent: `/growth/pricing`, `/agency/pricing`, `/growth/login`, `/growth/signup`, `/agency/login`, `/agency/signup`, verify/forgot/reset/auth-error, product-prefixed invite routes, onboarding, checkout, `/billing/invoices/:id`, and any `/register` aliases. On Growth, unknown paths land on the placeholder; on Agency, unknown top-level paths redirect to overview.

### Auth transitions, identity and guards in the tracked frontend

There is no authentication/session state in the tracked app. Every route opens directly into a seeded signed-in dashboard.

- Seed identity: `user_enoch` / Enoch Chirima / `iamenochchirima@gmail.com` (`shared/data/fixtures.ts`).
- Seed organisations: `labs` ("LABS ORG", logo `/org-avatar.jpg`) and `e2e` ("E2E Growth Second Workspace").
- `DemoStoreProvider` reads `localStorage["kasitek-lab-org"]` at startup. If the stored ID matches a seed org it becomes `activeOrgId`; otherwise it falls back to the first seed org (`labs`). There is no membership, owner or permission validation. Active org changes are persisted back to the same key.
- `OrgMenu` lists seed orgs, switches `activeOrgId`, re-navigates to the current pathname with `replace`, and toasts "Switched to …". This remounts the marketing provider with the new `growth:<orgId>` scope. "Manage organisation" navigates to the product settings path; "Create organisation" only toasts "Create organisation is not wired yet."
- `AccountMenu` offers Profile, Team, Settings and Upgrade, all navigating to hard-coded `/growth/...` paths even on the Agency host. "Take a tour" toasts. "Sign out" asks for confirmation via the custom dialog, then only toasts "Signed out — demo only."; it does not change identity, clear org selection, clear caches or leave the dashboard.
- No account settings page, credential/password model, verification, recovery, invitation acceptance, session expiry, member roles enforcement or route return intent exists.
- `TeamPage` reads the static `growthTeam` seed (4 people: owner, admin, member, invited) into local component state. Invite, role change and remove mutate only that in-memory array and are lost on reload. There is no seat limit check.
- Agency shell brand is the static `KasiTek Agency`; client selection in `ClientMenu` navigates to another client route. Client settings are connection management only; agency members/settings are placeholders.
- Product switcher uses a navigation to the other product home; standalone `App` handles that cross-product push by host replacement as noted above. `SwitchHost` preserves path/search/hash only for that push path.

## State stores and persistence

| Store / area | Location | State | Persistence / scope |
| --- | --- | --- | --- |
| `DemoStoreProvider` | `shared/store/demo-store.tsx` | orgs, activeOrgId, user, campaigns, conversations, messages; seeded from `fixtures.ts` | Only `kasitek-lab-org` is persisted. Campaign/conversation/message changes and profile rename are memory-only and lost on reload. `reset()` reseeds from `createInitialState()`, which re-reads `kasitek-lab-org`, so reset does not clear the stored active org. No user/org namespace beyond the single saved org ID. |
| `MarketingStoreProvider` | `shared/marketing/marketing-store.tsx`, `lab-state.ts` | Schema-1 `LabState`: contacts, templates, campaigns, deliverables, gates, schedules, media, library, series, commitments, connections, insights, reports, delivery, outcomes, capacity, activity, proposals, `now`/`offset`, actor | `localStorage["kasitek-lab:marketing:<scope>"]`, where scope is `growth:<activeOrgId>` or `agency:<clientId>`. Strict parse validation (`parseLab`), raw-snapshot optimistic check against another tab, storage-event warning, periodic 2-second `processDue` clock tick. Damaged/incompatible data surfaces a problem banner plus "Reload saved data"; it does not silently overwrite. Reset regenerates seed for that scope and is guarded against another tab's newer raw value. |
| `CalendarStoreProvider` | `shared/calendar/calendar-store.tsx` | accounts, calendars, events, bookings, availability settings, post links, fail-next-sync flag | In-memory React state only; no persistence or org scoping. `reset()` restores seed. |
| `WorkStoreProvider` | `shared/store/work-store.tsx` | tasks, notifications, work items | In-memory React state only; no persistence or org scoping. |
| `ThemeProvider` | `shared/theme.tsx` | theme preference, accent, reduce motion, glass/transparency/blur/overlay/opacity/gap/radius appearance values | Origin-global `localStorage` keys: `kasitek-lab-theme`, `kasitek-lab-accent`, `kasitek-lab-reduce-motion`, `kasitek-lab-glass`, `kasitek-lab-page-transparency`, `kasitek-lab-bg-blur`, `kasitek-lab-bg-overlay`, `kasitek-lab-bg-opacity`, `kasitek-lab-gap`, `kasitek-lab-radius`. No identity vs workspace separation. |
| Lab panel state | `shared/lab-panel.tsx` | panel open, hidden controls flag | `kasitek-lab-hide-controls` in `localStorage`; available only when the demo Lab compile flag is true. Panel actions include theme/accent/appearance, calendar failure simulation, demo data reset and route jumps. |
| Screen-local state | Settings, Team, Clients, campaign/content workspaces | Settings form fields (workspace name, profile, timezone, currency, notification toggles); Team members; filters/view modes | Settings workspace rename/profile dispatch into DemoStore (profile not persisted); timezone, currency and notification switches are local state only. Billing/usage/invoices are static JSX. Most other screen state is ephemeral. |
| `MarketingTools` simulation | `shared/marketing/marketing-tools.tsx`, rendered from `AppShell` | Actor role, open slots, demo clock offset, channel/destination failures, insights disconnect, outcome recorder, activity log, scope reset | Uses `MarketingStoreProvider`. It is rendered in every shell matching Growth or agency client marketing routes regardless of Lab flag, so ordinary Demo and standalone builds expose the "Simulation" sheet. This is separate from the Lab-mode-gated floating `LabPanel`. |

Shared UI package `packages/ui` provides primitives (`billing-allowance.ts` exists but is not imported by dashboard screens). There is no shared plan catalog, subscription store, identity provider, membership store, eligibility engine or checkout store yet.

## Assets inventory

### Tracked frontend (`packages/dashboard/public`, 19 files; shared Vite `publicDir` for all hosts)

- Brand/background: `logo.svg`, `logo.png`, `lab-bg.jpg`, `org-avatar.jpg`.
- Content media: `media/content/head-roaster.jpg`, `iced-pour-over.jpg`, `morning-ritual.jpg`, `roastery-note.jpg`, `sunday-pour.jpg`.
- Brand icons SVG (10): `facebook`, `gmail`, `google-calendar`, `google`, `instagram`, `messenger`, `sms`, `stripe`, `tiktok`, `whatsapp` under `brand-icons/`.
- Fonts come from workspace packages `@fontsource-variable/geist` and `@fontsource-variable/geist-mono`.
- No public landing, pricing, auth or onboarding imagery exists in the tracked frontend yet.

### Read-only reference `../kastek-marketing-suite` at `40a32a577`

Growth (`products/growth/web/public`, 59 files):

- Brand/shell assets: `logo.png`, `logo.svg`, `logo-1024.png`, `favicon.svg`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`, `maskable-icon-512.png`, `lab-bg.jpg`, `manifest.webmanifest`, `robots.txt`, `sitemap.xml`, `sw.js`, `offline.html`, `font-licenses.txt`, plus Facebook/TikTok app icons.
- `agent-avatars/primary.png`, `agent-avatars/more.png` (~1.5 MB each).
- `images/smb-hero.png`, `smb-hero-v2.png`, `smb-hero-v3.png` (~1.1–1.3 MB each). These exist but are not referenced by the current reference Growth landing source.
- `images/custom-services/` (16 PNGs, ~0.6–1.1 MB each): `agencies-campaigns`, `agencies-content`, `agencies-lead-gen`, `agencies-nurturing`, `agencies-packages`, `agencies-portal`, `agencies-reporting`, `agencies-rollout`, `agencies-voice`, `agencies-workflows`, `automation`, `booking`, `campaigns`, `lead-capture`, `portal`, `reporting`.
- `images/onboarding-previews/` (3 PNGs, ~1.8–2.3 MB each): `messages-editorial`, `content-editorial`, `ai-automation-editorial`.
- `images/integrations/` SVGs (5): apple, apple-calendar, google-calendar, google-drive, google-gmail (plus tavily).
- `images/model-providers/` SVGs (12): anthropic, deepseek, gemini, glm, kimi, minimax, openai, opencode_go, opencode_zen, openrouter, xai.
- Reference sources currently reference `/logo.png` in the shared Growth auth shell and `/images/onboarding-previews/messages-editorial.png` plus `/images/custom-services/{agencies-content,booking,campaigns,portal}.png` in onboarding. Growth landing CSS has no image reference; the plan's "existing hero and product preview" is not present in the current reference landing markup, so `smb-hero*.png` and other imagery are candidates rather than a literal existing landing preview.

Agency (`products/agency/web/public`, 4 files):

- `favicon.svg`, `lab-bg.jpg`, `opengraph.jpg`, `images/product/agency-preview.png` (referenced by the Agency landing product preview).
- No static Agency wordmark/logo asset beyond these; auth shell falls back to a building icon or tenant-provided logo URL.

## Read-only public design reference inventory (marketing-suite `40a32a577`)

The reference uses real session/tenant/billing APIs and must not be imported as-is. Layout, brand, copy and selected assets are the useful parts; real checks, tenant fetches, OAuth, passkeys, analytics, external redirects and backend imports stay behind.

### Growth public sources

- Landing `/`: `app/page.tsx` + `landing.module.css`. Header brand `kasitek / growth`, nav Pricing and Sign in, hero "Stay close to your customers." with intro and "Get started" CTA, three cards (Talk to your customers, Plan your next campaign, Keep work in one place), footer links (KasiTek Labs, About, Pricing, Book a demo, Privacy, Terms). On mount it queries `getCoreSession()` and redirects signed-in users to `/workspace`.
- Pricing `/pricing`: `app/pricing/page.tsx` loads `GET /api/public/plans`, renders `components/pricing/public-pricing-page.tsx` + `public-pricing.module.css`. Has 4-column card grid, selected-card state, "Compare plans" table and "Early access pricing" note; monthly-only copy (`per month · billed monthly`); paid card CTA points to `/signup?returnTo=/upgrade/:key`; unavailable `checkoutReady` cards show "Coming soon"; empty/not-configured copy exists.
- Auth routes under `(auth)` with shared `AuthShell` from `@kasitek-labs/ui/screens/auth-shell` (Growth adapter passes `/logo.png` and external Terms/Privacy links):
  - `/login` and `/signup`: both render `components/auth/login-form.tsx`, which is only a link to `loginUrl(...)` → backend `/api/auth/login` (no local fields).
  - `/verify-request` and `/set-password`: redirect to `/api/auth/account`.
  - `/auth-error`: maps `code`/`error` values `access_denied`, `identity_unavailable`, `email_unverified`, `invalid_state` to messages with a "Try again" link to login.
  - `/invite`: `InviteLookupClient` accepts a link or token, validates input, and navigates to `/invite/:token`.
  - `/invite/:token`: server loader fetches `/api/invitations/:token` and session; `AcceptInviteClient` shows organisation, inviter, role, sent email and expiry; handles not found, already accepted, expired and valid states; unauthenticated users get Create account / Sign in links with `callbackUrl`; authenticated accept calls `POST /api/invitations/:token/accept`.
  - `/onboarding`: requires session; if no orgs shows `CreateOrgForm`, otherwise 5-step `OnboardingWizard` (Business details, Goal visual cards, Role, Industry, Source) with Back/Skip and `PATCH /api/onboarding`; redirects to goal destination.
  - Additional reference routes not in the proposed plan: `/early-access/:token`, `/offline`, and dashboard routes.

### Agency public/account sources

- Landing `/`: `screens/agency-landing.tsx` + `styles/marketing.css`. Brand `kasitek / agency`, nav Explore anchor and Sign in, hero "Make room for your next chapter." (italic serif accent), "Create your agency" CTA, "See how it works" anchor, three cards (Your clients, Your identity, Your people), product preview figure using `/images/product/agency-preview.png`, closing CTA "Create your account", footer "Open your workspace". No pricing page or public pricing copy exists in this reference.
- Agency signup `/register`: `screens/agency-signup.tsx` with agency name, optional display name, work email, password (12+ with strength meter), confirm password; success state shows verification sent, optional local verification link and resend button; calls `/api/public/agency-signup` and resend endpoint.
- Agency login `/login` is chosen by `routes.tsx` `SignIn`: `?audience=tenant` or tenant portal context selects `screens/login.tsx`; otherwise with no workspace context it falls back to `screens/agency-login.tsx`. Agency login supports email/password, email magic link, and passkey only when agency branding context exists; redirects to `/clients`. The agency verify-email `/verify-email` and magic-link `/auth/magic` screens show verifying/success/error states and call backend endpoints.
- Agency accept-invite `/accept-invite` (`screens/agency-accept-invite.tsx`): agency-member invite using `?token=`, shows agency name/branding, invited role, email expiry; sets display name and password (12+), calls `/api/agency/auth/accept-invite`; states loading, invalid/expired and error.
- Agency onboarding `/onboarding` (`screens/agency-onboarding.tsx`): despite the name, this is an authenticated **Create a client workspace** screen (client name, reporting timezone, client admin name/email, idempotency key persisted in `sessionStorage`, session loading/error/retry, created state with optional invite link). It is not agency organisation signup and should not be reused as the proposed Agency signup/onboarding flow unchanged.
- Client/customer-facing screens to keep out of owner flows unless deliberately adapted: `screens/login.tsx` (multi-audience tenant/client portal sign-in, password + setup link + audience choice), `screens/accept-invite.tsx` at `/activate` (client portal invitation), `client-home`, `client-*`, `client-portal-*`, `portal-entry.tsx` (`/portal/:slug` branded tenant portal), and `tenant-home`. They depend on client/tenant session APIs and roles.

### Reference backend/network calls to leave behind

Growth: `getCoreSession`, `getWorkspaceSession`, `loginUrl` (`/api/auth/login`), `/api/auth/account`, `/api/auth/logout*`, `/api/public/plans`, `/api/invitations/*`, onboarding fetch/status/PATCH, orgs/members/invitations/logo APIs, billing and other dashboard fetches.

Agency: `tenantFetch` to `/api/agency/session`, `/api/agency/auth/*` (password, magic link, verify email, passkey options/verify, logout, accept-invite), `/api/public/agency-signup`, `/api/public/agency-resend-verification`, `/api/public/agency-invite`, `/api/public/tenant-context`, `/api/agency/businesses`, `/api/auth/session/*` for portal accounts, `@simplewebauthn/browser` `startAuthentication`, published agency portal fetches, marketing analytics/billing/upload APIs. No real credentials, mail, OAuth, WebAuthn or network calls should be ported.

## Observed discrepancies and baseline constraints

### Billing and plan inconsistencies in tracked screens

- Settings → Billing (`settings-page.tsx`): shows `Growth Pro` (pill `Pro`) and "Growth workspace · billed monthly", "R499 per month · renews 7 January 2027", usage rows `Messages sent 1231/5000`, `Contacts 8/1000`, `Team members 4/5`, and three static paid invoices dated 7 Dec/Nov/Oct 2026 for `R499.00`. There is no plan/store backing these values and no reset date, currency or invoice reference/detail.
- Upgrade (`upgrade-page.tsx`): plan names are `Starter`, `Growth`, `Scale`; monthly/annual values are `R0`, `R499`, `R1299` / `R0`, `R4990`, `R12990`; annual cards show total `/year` with only "Annual billing includes two months free." (no equivalent monthly, computed savings or per-cadence label). Current `Growth` card is marked `Current` and its button is disabled on both cadences, so annual selection disables the current tier instead of offering a switch. Starter/Scale buttons only toast "`Name` selected — demo only."; there is no subscription change, quote, checkout, invoice or entitlement update.
- Plan feature copy conflicts: Growth says `3 workspaces` and Scale says `Unlimited workspaces`, while the plan's proposed payer model is one independent subscription per workspace (and Settings never shows a workspace count). Saved screenshot baselines reflect this pre-change copy.
- Settings plan label (`Growth Pro`, 1,000 contacts) disagrees with Upgrade (`Growth`, 10,000 contacts, R499) and usage `5` members vs `4/5` current data. Invoice export and plan selection use success toasts without producing a file or state change.
- Settings → Workspace has "Current plan" copy and a Manage plan button to `/growth/upgrade`; workspace timezone/currency/notification controls are not persisted; profile/avatar management is name/email only.
- There is no shared catalog, subscription lifecycle, pending change, payment method, billing history or invoice detail route; Agency has no settings/billing screen at all (placeholder).

### Navigation, auth and scope gaps

- No public entry, auth, onboarding or return-intent flow exists; `/` goes straight to `/growth/campaigns` as a seeded signed-in user.
- Account menu links are hard-coded to Growth paths even on Agency. Agency's "Manage organisation" path is a placeholder. Agency `/agency/members` and `/agency/settings` are placeholders.
- Active org silently falls back to seed `labs` when `kasitek-lab-org` is missing or unknown; there is no membership/role validation, account picker or signed-out state. Marketing scope keys are `growth:<orgId>` and `agency:<clientId>`; the marketing provider still seeds/open a Growth scope on Agency top-level screens.
- `MarketingTools` Simulation (actor, demo clock, delivery conditions, outcomes) is rendered in ordinary demo/standalone shells, not only Demo Lab, and provides scope resets separate from the Lab panel's DemoStore reset and calendar reset. Existing reset does not reset theme/org/marketing together.
- Agency overview reads client scope snapshots directly via `readScopeSnapshot` at render time; it is not subscribed to marketing store updates from a later route until remount, and uses static `agencyClients` data.
- Reference and proposed routes differ in places to decide explicitly: Growth reference has unprefixed `/invite`, `/invite/:token`, `/login`, `/signup`, `/pricing`, `/onboarding`; plan proposes product prefixes (`/growth/invite/:id`, `/growth/login`, etc.). Agency reference uses `/login`, `/register`, `/accept-invite?token=`, `/verify-email`, `/auth/magic`; plan proposes `/agency/login`, `/agency/signup`, `/agency/invite/:id`, `/agency/onboarding`. Agency reference has no pricing page or sample catalog.
- Growth reference landing source has no hero/product preview image despite its plan mention; available unused hero assets are `smb-hero*.png` and custom-service/onboarding imagery.
- Reference Agency onboarding route is actually client-workspace creation; Agency owner onboarding and first-client setup need a deliberate split in later phases.
- Tracked document title during captures is `KasiTek Product Lab` on all three hosts; no per-product/public route titles exist.
- Styling tokens differ between public references (warm `#f4f2ea`/`#182b25`, green accent `#699236`, agency accent `#c6e868`) and the dashboard shell (glass tokens/theme). Preserve dashboard tokens for workspace shell; public pages need an intentional mapping when ported.

## Proposed fixture assumptions vs open decisions

The following are proposed implementation assumptions for Phase 1 fixtures only. They do not approve production pricing, auth method support, or any open owner decision.

### Proposed fixture assumptions (to validate with owner/spec)

1. **Fixture version and namespaces**: versioned local fixtures with stable IDs and separate namespaces for person/preferences, product memberships, workspace data and agency client data. Keep per-scope marketing keys compatible where practical, but add explicit version metadata and scoped reset. Existing origin separation remains: standalone hosts do not share storage; same-origin Demo can demonstrate one identity.
2. **Seed continuity in Phase 1**: keep the current seeded dashboard navigable (`user_enoch`, `labs`, `e2e`, `KasiTek Agency` and four static clients) behind provider interfaces; do not change default entry or remove Simulation/Lab controls until later approved phases.
3. **Identity fixture**: model restoring, signed out, awaiting verification, signed in and expired states with synthetic profiles, reserved example addresses and local demo credentials/challenges only. No raw passwords, real tokens, payment numbers or live providers. Cross-origin SSO is not assumed; each port has its own session record.
4. **Workspace membership fixture**: derive allowed scopes from fixtures rather than seed index; replace `kasitek-lab-org` fallback with validated membership resolution. Proposed default: one active personal Growth workspace per identity; organization membership and agency client scope are distinct. Sign-out clears selection and private caches while retaining local records.
5. **Payer model fixture**: follow the plan's proposed default of one independent subscription per Growth workspace and one per agency organization, with agency clients subordinate and no automatic Growth workspace on agency signup; exclude old multi-workspace plan claims from fixture copy/catalog. Owner confirmation is still listed below.
6. **Plan catalog fixture**: one shared catalog with stable product/plan IDs, version, currency ZAR, integer minor units, monthly/annual cadence, limits/features and capacity checks. Proposed example vector remains Starter `R0`, Growth `R499/month` or `R4990/year` (equivalent `R415.83/month`, save `R998` vs 12×R499), Scale `R1299/month` or `R12990/year`, contacts `1,000/10,000/50,000`, members `2/5/15`; no multi-workspace allowance. Agency gets a separate sample catalog (limits/features/price to be confirmed) and no Growth pricing for client reviewers.
7. **Clock and operation fixtures**: keep fixed baseline clock `2026-12-07T10:45:00+02:00` for deterministic captures, with an injectable fake clock for subscription periods (illustrative 30-day period halfway elapsed: Growth→Scale monthly `R400.00 due now` from `R649.50` remaining less `R249.50` credit before tax), persistence of applied operations and pending changes, repeat-safe due events, and Lab-only scenario/reset/failure injection. Marketing's existing `now`/`offset` should be reconciled with the shared clock rather than creating conflicting clocks.
8. **First auth methods (proposal only)**: implement local email/password with synthetic verification link/resend/expiry and recovery first; omit magic-link/passkey/provider affordances unless simulated with explicit local success/cancel/error paths. Demo default entry choice remains open.
9. **Billing defaults (proposal only)**: demo invoice/receipt artifacts generated locally and marked Demo; no invoice for failed/unscheduled changes; mock instruments such as Demo Visa ending 4242; fresh accounts start with no invented payment history; pending/unknown status is explicit and retryable.

### Owner decisions still open (do not infer approval)

1. Independent Growth workspace billing vs multi-workspace bundles; whether a converted owner may create another personal workspace (plan proposes one active personal workspace per identity).
2. Agency seats, client counts, reviewer treatment, and who can cancel or transfer ownership; separation of billing permissions from ordinary admin rights; Agency tier catalog names, limits and prices.
3. Final tier names, limits, annual discounts, prices, currency/display, trials, usage reset rules and add-ons. The prototype numbers above are fixture examples only.
4. First simulated auth methods across email/password/magic link/passkey, and whether default Demo opens a chooser or seeded dashboard while keeping a fast presentation path.
5. Live proration/tax/grace/retention/refund rules only before a later real integration; which terms and privacy destinations are current.
6. Whether future deployments require cross-origin SSO and how private Lab hosting is authenticated (no unrestricted public Lab).
7. Route and copy decisions surfaced here: product-prefixed auth/invite routes vs reference unprefixed paths and `/register` aliases; whether normal demo keeps the current in-shell `Simulation` sheet or only Demo Lab exposes simulation controls; which Growth hero/product preview imagery and Agency owner onboarding/client-creation split to use; Agency pricing page/catalog content; and how public reference styling maps to dashboard theme tokens.

## Phase 0 exit state

- Captured 12 pre-change screenshots plus machine report under ignored `.playwright/baseline/`.
- Added only `scripts/baseline.mjs` and this `scripts/baseline.md`; no application code, test config, parity thresholds or reference files changed, and no commits made.
- Next slice is Phase 1 simulation foundation after owner approval; use this inventory and the capture script as the restart point.
