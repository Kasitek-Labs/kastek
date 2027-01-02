# KasiTek Console

Customer access console for KasiTek organisations. It manages organisation details, members,
invitations, product access, connected servers, API keys, subscriptions, usage, invoices,
sessions and audit activity. It does not embed product dashboards.

## Run

Use Node 24 and run pnpm commands from the repository root.

```sh
pnpm --filter @kasitek/console demo
```

The sample-data demo runs at `http://127.0.0.1:5180` by default. It is explicitly labelled
`Local demo` and persists edits in browser `localStorage` under `kasitek.console.demo.v1`.
Resetting the demo restores the sample state.

```sh
pnpm --filter @kasitek/console dev
```

Development and production builds do not load sample data. Sign-in requires an Ory OIDC public
client configured with the `VITE_OIDC_*` variables listed in `.env.example`. Without that
configuration the app shows a `Sign-in unavailable` state and loads no customer data. With a
configured provider, sign-in uses the authorization code flow with PKCE (S256) and no client
secret. `VITE_CONSOLE_API_URL` points at Core. The verified Ory ID token is exchanged at
`POST /api/auth/console/session` for a Core session token sent as a Bearer header; no Ripple
session cookie is required.

Live Console loads real Core memberships, roles, organization members and invitations, billing
plans, wallet, spend caps, usage meters, product activations and invoices. A signed-in user with no
organizations gets a first-organization onboarding form instead of a loading gate; creation uses
Core `POST /api/orgs` (including seat admission), validates the name, preserves input on error and
reloads the server membership/role. Owners/admins manage checkout, top-ups, plan changes,
cancellation, spend caps, invitations and invoice resend; ordinary members have read-only access
to billing data and invoice PDFs. The wallet shows balance, reserved, frozen and available with the
`balance - reserved - frozen = available` breakdown, and invoice details list linked credit notes.
`?org=` and a safe `return=` deep link select a verified membership and show a back link to the
product. An `org` that is not one of the caller's verified memberships never falls back to a
stored or active organization; Console shows a verified organization chooser and preserves the
return destination. Organization switching clears the previous organization's data before loading
the newly verified membership. Unavailable sections show a retryable error instead of an empty
state. Credit top-ups follow the server snapshot's effective current
`platform.feature.credit_topups` entitlement (pinned plan version, account grants/MANUAL
overrides, and active/trialing/grace access) rather than a published plan-list lookup. Strict
boolean true shows `Buy credits`; denied or missing snapshots hide it and owners/admins see an
`Upgrade plan` action to Subscriptions. Payment-method management opens the Paystack hosted
subscription management link when the subscription has a Paystack subscription code.

Verified Vessel partner payer contexts appear in the same organization chooser as Core
organizations when Core returns them from Agency's verified issuer/subject lookup. Selecting the
partner context uses the normal Subscriptions, Usage and Invoices screens, hides Core-only
organization administration, never creates a Core organization, and keeps the safe return link to
Vessel. Portal users cannot act as payers and unrelated same-email identities are denied.

Product destinations are configured with `VITE_CONSOLE_<PRODUCT>_URL`. Invalid or unsafe
overrides fall back to the documented default URL.

## Verification

```sh
pnpm --filter @kasitek/console typecheck
pnpm --filter @kasitek/console test
pnpm --filter @kasitek/console build
pnpm --filter @kasitek/console test:e2e
```

`test:e2e` builds the production bundle, starts isolated demo, production-preview,
configured-OIDC and authenticated live-fixture dev servers on free ports, and verifies desktop and
mobile behavior with Playwright. The live fixture covers sign-in exchange, first-organization
validation/retry/creation, organization switching and deep links, checkout return verification,
wallet frozen breakdown, invoices with linked credit-note details/PDF/resend and member read-only
permissions against a real HTTP API fixture. Set `CONSOLE_E2E_SCREENSHOTS=/path` to keep
screenshots.

Internal documentation:
[KasiTek Console](../../products/growth/docs/internal/development/console.md).
