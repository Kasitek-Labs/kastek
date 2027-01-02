---
title: KasiTek Console
owner: engineering
last_reviewed: 2027-01-01
---

# KasiTek Console

`apps/console` is the customer access console and the first implementation of the approved
dark Geist console design. It manages an organisation and its product access without embedding
Nexus, Ripple or Vessel dashboards. Core remains the source of truth for identity, memberships,
roles, organization invitations and billing reads.

## Modes and data boundaries

- **Demo**: `pnpm --filter @kasitek/console demo` runs Vite with `--mode demo`. The shell is
  labelled `Local demo`, uses sample people and events, and persists edits in browser
  `localStorage` under `kasitek.console.demo.v1`. Friendly resets use an in-app confirmation
  dialog. Demo state is only loaded by `src/demo/DemoApp.tsx`; production builds do not emit the
  demo chunk.
- **Development and production**: every other Vite mode is fail-closed. Sample data and demo
  storage are never loaded. Missing or unsafe OIDC configuration shows `Sign-in unavailable`
  with the missing variable names. A configured provider enables OIDC sign-in with PKCE and no
  client secret. With `VITE_CONSOLE_API_URL` configured, Console exchanges the verified Ory ID
  token at `POST /api/auth/console/session` for a Core session token and sends it as a Bearer
  header. No Ripple session cookie is required or sent.

The Console does not create an identity or membership store. Core verifies the Ory token, maps
the issuer/subject to its existing `ExternalIdentity` and `User`, and records the session in its
existing `Session` table. Console sessions are marked internally so Core does not attempt to
refresh them through the Growth OIDC client; they expire under the normal local session rules
and are revoked by Console logout or provider backchannel logout. The local
`kasitek-console-public` Ory client registers
`http://host.docker.internal:4000/api/auth/backchannel-logout` with
`backchannel_logout_session_required: true`; production registers
`https://api.kasitek.co.za/api/auth/backchannel-logout`. Core accepts logout tokens for
`OIDC_CLIENT_ID` and `CONSOLE_OIDC_CLIENT_ID`; a Console token with `sid` revokes that session,
and a subject-wide token revokes the verified subject's sessions without affecting other
subjects. Console requests send
`X-Kasitek-Org-Id`; Core resolves the active organization only after checking the verified
membership. A client-supplied organization id never grants access to another payer.

## Screens and behaviour

The desktop sidebar and mobile drawer group General, Members, Products & access, Connected
servers, API keys, Subscriptions, Usage, Invoices, Sessions and Audit log, with My account
reachable from the organisation and profile controls.

- First organization: an authenticated user with no Core memberships sees a concise onboarding
  form rather than a loading state. It validates the name, posts to Core `POST /api/orgs` so the
  existing transaction and seat admission run, preserves input on validation/service errors,
  retries safely without creating duplicate organizations after ambiguous failures, and reloads
  the server membership and role. No organization or role is fabricated locally.
- Products & access shows real billing product activations and links each product to its own
  management surface. Manage access is a link to the product surface rather than fabricated
  cross-product permissions.
- Members shows real Core organization members and roles. Owners/admins can invite, change roles,
  remove members and revoke invitations; ordinary members see read-only membership data.
- General renames the organization through Core for owners/admins and keeps the demo reset panel
  in demo mode only.
- Subscriptions loads the published plan catalog, current subscription, scheduled downgrade,
  cancellation and reactivation state. Checkout and top-up return URLs point back to Console,
  and the Paystack reference is verified before reloading billing data. Owners/admins can manage
  the payment method through the official Paystack hosted subscription management link
  (`GET /subscription/:code/manage/link`); no card form is rendered.
- Usage shows the shared AI wallet split (balance, reserved in-flight, frozen dispute credits,
  available and expiring/purchased grants) with an explicit
  `balance - reserved - frozen = available` breakdown, spend caps and usage meters grouped by
  product from the verified product links. Owners/admins can write spend caps; ordinary members
  have read-only access. Credit top-ups use the effective current
  `platform.feature.credit_topups` entitlement from the Billing/Core/Agency snapshot response
  (pinned plan version, scoped grants/MANUAL overrides, strict boolean true with active, trialing
  or grace access); Console does not look up the published plan list for this permission and fails
  closed when the field is missing. Effective access shows `Buy credits`; otherwise owners/admins
  get an `Upgrade plan` action to Subscriptions.
- Invoices lists stored invoice snapshots, loads detail from the authorized invoice route
  (including immutable linked credit notes from the Billing contract), downloads the
  server-rendered PDF and allows owners/admins to queue an idempotent resend. Ordinary members
  can read and download invoices for their organization.
- Organization switching clears the previous organization's subscription, invoices and members
  before loading the newly selected verified membership. Product billing links pass `org` and a
  safe `return` destination; Console selects only a matching verified membership and shows a back
  link. When an explicit `org` does not match a verified membership, Console never falls back to
  the stored or active organization; it shows a verified organization chooser while preserving
  the return destination. Unavailable billing or organization sections show a retryable error
  instead of an empty result.
- Verified Vessel partners see their own payer context (`agency_partner:<partnerId>`) in the same
  organization chooser and manage the partner's single subscription, wallet, spend caps, payments
  and invoices through the standard Console screens. Console never creates a Core organization or
  membership for this context. The selected context hides Core-only organization administration
  (General, Members, invitations, infrastructure and security) and keeps the safe product return
  link. Vessel's real partner navigation links to Console with the canonical partner context and a
  safe Vessel return URL. Client portal users cannot act as payers; tenant sessions still reject
  the Agency billing route with 401.
- Plan comparison consumes catalog availability metadata and omits capabilities whose
  implementation status is not implemented; historical invoices remain unchanged.
- All modal dialogs, alerts and toasts are React components or shared `@kasitek-labs/ui`
  primitives; the source has no HTML injection sinks or native browser dialogs.

## Public configuration

Vite exposes only `VITE_*` values to the browser. See `apps/console/.env.example`.

| Variable | Purpose |
| --- | --- |
| `VITE_CONSOLE_API_URL` | Core API origin for the session bridge, organizations and billing |
| `VITE_CONSOLE_NEXUS_URL` | Nexus destination; defaults to `https://nexus.kasitek.co.za` |
| `VITE_CONSOLE_SPECTRA_URL` | Spectra destination; defaults to `https://spectra.kasitek.co.za` |
| `VITE_CONSOLE_RIPPLE_URL` | Ripple destination; defaults to `https://ripple.kasitek.co.za` |
| `VITE_CONSOLE_VESSEL_URL` | Vessel destination; defaults to `https://vessel.kasitek.co.za` |
| `VITE_OIDC_AUTHORITY` | Ory issuer, local `http://localhost:4444` or production `https://auth.kasitek.co.za` |
| `VITE_OIDC_CLIENT_ID` | Public OIDC client identifier (`kasitek-console-public`) |
| `VITE_OIDC_SCOPE` | Optional scope; defaults to `openid profile email` |
| `VITE_OIDC_REDIRECT_URI` | Optional callback URL; defaults to `<origin>/callback` |
| `VITE_OIDC_POST_LOGOUT_REDIRECT_URI` | Optional logout URL; defaults to `<origin>` |

Product URLs accept only HTTP(S) origins with no embedded credentials and no backslash. OIDC
uses `oidc-client-ts` with `response_type: 'code'` and `disablePKCE: false`; no client secret is
configured or read. Tokens and transaction state live in `sessionStorage`, not `localStorage`.
The browser callback is `/callback`; a production public Ory client must be registered with
the console origin before sign-in can be enabled.

Core configuration for the bridge:

| Variable | Purpose |
| --- | --- |
| `CONSOLE_OIDC_CLIENT_ID` | Public Ory client whose ID token and backchannel logout token audience is accepted; defaults to `kasitek-console-public` |
| `CONSOLE_FRONTEND_URL` | Console origin allowed by Core CORS and checkout return URL validation |
| `OIDC_ISSUER_URL` | Ory issuer used to load discovery/JWKS for ID token verification |

The Billing service's `BILLING_RETURN_ORIGINS` must include the Console origin so checkout and
top-up return URLs are accepted. Production Console deployment still needs `VITE_CONSOLE_API_URL`
and the Core `CONSOLE_FRONTEND_URL` set to the Console origin.

Optional verified Vessel partner payer-context bridge (both Growth Core and Agency):

| Variable | Purpose |
| --- | --- |
| `AGENCY_API_URL` | Agency API origin used by Core for the internal partner-context and Console billing calls |
| `CORE_AGENCY_SERVICE_TOKEN` | Shared service bearer token verified by Agency; set with `AGENCY_API_URL` on Core and on Agency with the same value |

When configured, Core derives the exact Ory issuer/subject from the active Console session and
calls Agency's `GET /internal/console/partner-contexts`; it never matches by email or accepts a
browser-supplied partner subject. `GET /api/orgs` merges only the verified partner context(s) from
Agency alongside Core organizations. Billing requests for an `agency_partner:<id>` context are
proxied to Agency's `/internal/console/api/billing/*` endpoints after Core re-authenticates the
Console session and sends the same service token and verified identity. Agency independently
verifies the active, email-verified `agency_partners` row for that issuer/subject, checks the
requested canonical context matches that partner, and executes the operation with its own
`BillingClient` (`product: "agency"`, canonical payer tenant `agency_partner:<id>`). Partner
contexts must carry an explicit `OWNER`, `ADMIN`, or `MEMBER` role; unrecognized or missing roles
are rejected instead of defaulting to owner. Partner layout/namespace mismatches return 403 before
Billing; internal Agency auth failures become 503
on Core so they never sign out a Console user with 401. The existing tenant partner/staff billing
route stays read/write for owner/admin staff and portal sessions stay rejected with 401. When
either variable is unset, partner contexts are omitted and explicit partner billing requests are
denied.

## Verification

Run from the repository root:

```sh
pnpm --filter @kasitek/console typecheck
pnpm --filter @kasitek/console test
pnpm --filter @kasitek/console build
pnpm --filter @kasitek/console test:e2e
pnpm verify:boundaries
node scripts/verify-internal-docs.mjs
```

Unit tests cover URL and OIDC fail-closed configuration, demo reducers and persistence, live client
headers/mapping, first-organization validation/creation, frozen wallet mapping, credit-note
mapping, partial organization failures, invoice PDF/resend/manage-link calls, session
exchange/logout and static safety checks. Playwright coverage runs desktop and mobile demo flows,
production preview without OIDC config, configured OIDC/callback fail-closed behavior, and an
authenticated live API fixture journey covering sign-in exchange, first-organization
validation/retry/creation, checkout return verification, subscription actions, hosted
payment-method link, spend caps, wallet frozen breakdown, invoice detail/credit notes/PDF/resend,
organization switching/deep links and ordinary-member read-only permissions. Core route tests use
actual PostgreSQL organization memberships and sessions to verify the bridge, cross-organization
denial, owner/admin writes, member reads, expired sessions and expired invitations. The sandbox
scripts additionally verify real Ory signup/first-organization onboarding and an isolated real
Billing signed-event credit-note/frozen-wallet browser flow (see
`docs/operations/subscription-sandbox/README.md`).

## Limitations

- The browser journey uses a local HTTP API fixture for the live Console flow; real Paystack
  hosted payment completion remains a phase 7 sandbox check.
- Paystack exposes the hosted subscription management link but no verifiable payment-method-updated
  webhook in this release. Console opens the hosted page and confirms that action only; the
  `payment_method_updated` notification template remains untriggered until a verified provider
  event exists (tracked under 4.3).
- The invoice PDF endpoint renders the immutable invoice snapshot; credit notes are shown in the
  invoice detail dialog from the existing Billing contract rather than as separate documents.
- Demo actions are local previews: no invitation email is sent and no billing, server or API
  key change leaves the browser.
- The Console Ory client definitions register backchannel logout, but existing live Hydra clients
  must be updated with `register-clients.mjs` or the admin API. Backchannel logout was verified
  against signed JWKS fixtures and PostgreSQL, not a live Hydra round trip.

## Release record — verified Vessel partner payer context

Change: Add the Core→Agency verified partner payer-context bridge so Vessel partners can manage their single payer subscription, wallet, caps, checkout, cancellation/reactivation, hosted payment link, usage and invoices/credit notes in Console; add Vessel's real navigation billing link with canonical partner context and safe return; keep Core organizations unchanged and no Core org auto-merge/backfill.

Owner: engineering.

Risk: high (cross-product authorization boundary, additive service-token bridge; no schema migration).

Affected services and user surfaces: Growth Core `/api/orgs` and `/api/billing/*` partner-context proxy; Agency internal console partner billing routes and session `partnerId`; Console organization chooser/partner-context navigation; Vessel dashboard sidebar billing link; shared BillingClient subscription manage-link method.

Platform release version or release ID: not applicable, local package changes only.

API/schema/migration changes: no schema migration. New Agency internal routes under `/internal/console/partner-contexts` and `/internal/console/api/billing/*` authenticated by shared `CORE_AGENCY_SERVICE_TOKEN`; Growth env pair `AGENCY_API_URL` and `CORE_AGENCY_SERVICE_TOKEN`; no new public Growth routes.

Feature flag or rollout method: env configuration `AGENCY_API_URL` + `CORE_AGENCY_SERVICE_TOKEN` on Growth and Agency; unset disables partner contexts fail-closed. Agency billing still requires its existing billing service config; `VITE_CONSOLE_URL` controls Vessel's link destination.

Analytics events and success metrics: not applicable; no new analytics event.

Logs, metrics, dashboards, and alerts: existing Core/Agency HTTP logs cover bridge requests; service token, identity headers and financial payloads are not logged. No new metric.

User, API, internal, and operational documentation: this document, `products/growth/docs/internal/architecture/central-billing.md`, `apps/console/README.md`, `products/agency/api/README.md`, Growth/Agency `.env.example`.

Validation evidence: shared build; Growth/Agency/Console/dashboard typechecks; Agency console-billing PostgreSQL test 1/1; Growth agency-partner-console PostgreSQL test 2/2 plus existing console-billing 1/1; Console unit tests 31/31 and Playwright e2e; dashboard tests 177/177; boundaries. See session record for exact commands and skips.

Rollback or disable plan: unset `AGENCY_API_URL`/`CORE_AGENCY_SERVICE_TOKEN` on Growth and Agency to disable partner contexts; revert code changes; no data migration or external state to roll back.

Post-release review date: not scheduled. Re-run phase 7 sandbox journey with real Ory partner identity and hosted Paystack test mode before production rollout.

## Release record

Change: Connect Console to verified Core organizations, memberships and billing; add authenticated organization-aware reads/actions, invoice detail/PDF/resend and hosted payment-method management.

Owner: engineering.

Risk: standard. Adds an OIDC-to-Core session bridge and organization header resolution, and tightens Core billing route authorization.

Affected services and user surfaces: `apps/console` browser UI; Core identity/session, backchannel logout, organization and billing read routes; local and production Ory Console client definitions; Billing service hosted subscription manage-link endpoint.

Platform release version or release ID: not applicable. Package version `0.1.0` is not a production platform release; no deploy or tag.

API/schema/migration changes: no schema migration. New Core routes `POST /api/auth/console/session`, `POST /api/auth/console/logout`, `GET /api/billing/console-summary`, `POST /api/billing/subscriptions/:id/manage-link`; new Billing internal route `POST /internal/subscriptions/:id/manage-link`. Existing Core billing checkout/verify/subscription writes now require owner/admin.

Feature flag or rollout method: Vite `--mode demo` is the local demo switch. Production mode requires `VITE_OIDC_*` and `VITE_CONSOLE_API_URL`; Core requires `CONSOLE_FRONTEND_URL` and matching Ory client configuration.

Analytics events and success metrics: not applicable. No new telemetry event is emitted.

Logs, metrics, dashboards, and alerts: existing Core request logs cover the new routes without tokens or ID tokens in logs. No new metric is added.

User, API, internal, and operational documentation: `apps/console/README.md`, `apps/console/.env.example`, `products/growth/docs/internal/development/console.md`, `products/growth/docs/internal/architecture/shared-login.md`, `products/growth/docs/internal/architecture/central-billing.md`, and `products/growth/api/.env.example`.

Validation evidence: `pnpm --filter @kasitek/console typecheck`, `test` (28/28), `build`, `test:e2e`; `pnpm --filter @kasitek/growth-core typecheck`; `pnpm --filter @kasitek/billing typecheck`; focused Billing manage-link test (3/3); Core console-billing PostgreSQL route test and route census passed; focused Console backchannel logout PostgreSQL route test with signed JWKS fixture, identity lifecycle and OAuth revocation tests passed; internal docs verification; boundary check.

Rollback or disable plan: Remove `VITE_CONSOLE_API_URL` to return to the fail-closed Console data-unavailable gate; revert the bridge and billing route changes if needed. No data migration or external state requires rollback.

Post-release review date: Not scheduled. Review after phase 7 real Paystack sandbox journey and when a verified payment-method update event is available.

## Release record — canonical organization deep links and capability-gated top-ups

Change: Reject unmatched product `org` deep links without stored/active fallback, expose a verified organization chooser, follow the effective current `platform.feature.credit_topups` snapshot entitlement for Console top-ups (Billing snapshot + Core/Agency response; pinned plans, MANUAL overrides, active/trial/grace access; no published plan lookup), and unmount the development root on HMR update. Owner: engineering. Risk: standard; additive UI and navigation behavior. Affected services and user surfaces: `apps/console` navigation, Usage wallet pack CTA and entry HMR lifecycle; Billing signed snapshot adds `effectiveFeatures`, and Core/Agency console summaries expose it. Platform release version or release ID: not applicable, local package changes only. API/schema/migration changes: additive snapshot field `effectiveFeatures` and console-summary response field; no schema migration. Feature flag or rollout method: use existing catalog entitlement `platform.feature.credit_topups`; no new flag. Analytics events and success metrics: not applicable. Logs, metrics, dashboards, and alerts: existing browser/API error reporting unchanged; no new log field. Documentation: this document and `apps/console/README.md`. Validation evidence: Console typecheck, 31/31 unit tests and Playwright `test:e2e` including unmatched/valid two-organization deep links and Free upgrade CTA; Spectra web link tests and API identity/mapping tests; Cloud browser billing test. Rollback: revert the Console change; no persisted state or migration is affected. Post-release review date: not scheduled.
