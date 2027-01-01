# KasiTek Billing

Central billing service for Growth, Nexus (`agents` product key), Agency and Spectra. It owns
payment provider integration, billing accounts, the plan catalog, subscriptions, one-time credit
top-up packs, invoices, micro-USD credit balances/grants/ledger/reservations, usage records, and
the signed entitlement snapshots products use for access. The retired standalone Agents product no
longer uses the `agents` product key; Nexus retains it for subscriptions and managed inference/usage.

## Boundary

| Owner | Responsibility |
| --- | --- |
| Billing service | Money, Paystack, catalog prices, plan versions, subscriptions, invoices, credit ledger, usage events, reconciliation. |
| Product APIs | What a capability means, product permissions, write/read policy, local entitlement cache, product usage emission. |
| Product databases | Product organizations, memberships, resources, and product-local usage. |

Products do not read the billing database. They call the internal API with a signed product
authority and verify the signed entitlement snapshot.

## Local setup

```sh
cp .env.example .env
pnpm install
pnpm build:shared
pnpm migrate:billing
pnpm seed:billing
pnpm dev:billing
pnpm dev:billing-worker
```

The service uses a dedicated database URL. Do not point `BILLING_DATABASE_URL` at Growth, Nexus
(`agents`), Agency, Analytics, Operations, or Admin data.

`BILLING_INTERNAL_SECRET`, `BILLING_SNAPSHOT_SECRET`, and `KASITEK_ADMIN_SERVICE_SECRET` must be
at least 32 bytes. `PAYSTACK_MODE=live` fails closed if `PAYSTACK_LIVE_SECRET_KEY` is missing; it
never falls back to a test key.

## Money and tax

All amounts are integer minor units. ZAR is the default and monthly is the only enabled interval.
AI usage is denominated in USD and stored as micro-USD; customers see dollar amounts.

The active unified catalog sets `taxInclusive=false` and `taxRateBps=0`, so current subscription
offers charge the list price with zero tax. Plan versions retain generic tax fields for historical
invoice snapshots and any future configured tax (1,500 = 15% VAT):

- inclusive: `amountMinor` is gross; the invoice extracts the configured tax component from it.
- exclusive: `amountMinor` is net; the invoice adds configured tax and Paystack charges the gross
  total.

Paystack receives the gross total. The invoice stores net, tax, and gross separately. Invoice
numbers use the `billing.invoice_number_seq` sequence, not provider references. Historical
invoices keep the tax treatment stored in their snapshots.

Paystack South Africa settles ZAR only. USD plan versions can be stored, but checkout needs a
USD-capable provider.

## Dynamic catalog

`002_dynamic_catalog.sql` adds capability metadata and the plan-version lifecycle.

- Capabilities declare `kind`, `value_type`, unit, display group/order, customer visibility, and
  `implementation_status` (`implemented`, `product_pending`, `display_only`).
- Plan versions move through `draft`, `scheduled`, `active`, and `retired`.
- Published versions are immutable. A subscription keeps its `plan_version_id`, so publishing a
  new version does not change an existing subscriber.
- A unique partial index enforces one active version per plan and currency.
- Publish rejects an unimplemented limit unless its entitlement metadata marks it `display_only`.
- An entitlement-only change may reuse a Paystack plan code. A price, currency, or interval change
  requires a new code.
- Seeding creates defaults only for missing plan keys and never overwrites admin edits.
- `pnpm exec tsx src/apply-plans.ts` publishes the seeded plan definitions as new versions when
  `BILLING_PLAN_CODES_JSON` supplies a Paystack plan code for each paid plan. Existing subscribers
  stay pinned to the version they bought.
- `BILLING_FREE_PLAN_KEY` selects the unified Free plan key (default `kasitek-free`).
- `BILLING_TRIAL_PLAN_KEY` selects the unified self-serve trial plan key; `BILLING_TRIAL_DAYS`
  defaults to 14. The billing account gets one trial across products, with no provider subscription.
  The older plural `BILLING_FREE_PLANS_JSON` and `BILLING_TRIAL_PLANS_JSON` names are not read.
- Free-plan starter credits are granted once when the account opens. Assigning Free, trial expiry,
  or a downgrade to Free never issues another plan allowance. Paid plan and trial allowances remain
  period grants and expire or revoke with their subscription period.

Admin endpoints: `GET /admin/catalog`, `POST /admin/products`, `POST /admin/capabilities`,
`POST /admin/plans`, `GET /admin/plans/:planKey`, `POST /admin/plans/:planKey/versions`,
`POST /admin/plans/:planKey/clone`, `PUT /admin/plan-versions/:id`,
`PUT /admin/plan-versions/:id/entitlements`, `POST /admin/plan-versions/:id/schedule`,
`POST /admin/plan-versions/:id/publish`, and `POST /admin/plan-versions/:id/retire`.

## Credits, reservations, top-up packs and starter promotions

Migration `009_credit_reservations_and_topups.sql` adds:

- `billing.credit_packs`: one-time ZAR credit packs (e.g. `agents-credits-10usd` at R199 for
  10,000,000 micro-USD). Checkouts reuse `billing.checkouts` with `kind='credit_pack'` and a
  nullable `plan_version_id`; paid packs issue an invoice using the configured tax and grant
  `PURCHASE` credits.
- `billing.credit_reservations`: atomic pre-flight holds backed by
  `billing.credit_accounts.reserved_balance`. `reserveCredits`, `settleCreditReservation`,
  `releaseCreditReservation` and the worker `expireCreditReservations` sweep guarantee
  balances never go below zero and abandoned holds are recovered. Settlement records an
  `agent_ai_cost`/`agent_web_search_cost` usage event when a meter key is supplied. A hold
  that expired after delivery can still settle once under the original reservation identity;
  expiry already released the hold so reserved balance is not reduced twice, expired state
  history is preserved and any shortfall is recorded without consuming other holds. Explicitly
  released reservations are rejected.
- `agent_web_search_cost` meter (micro-USD, 1 credit per micro-USD) for managed web search.
- Free-plan starter credits are granted once per verified billing account and product as a
  `PROMOTION` grant (`starter:<product>:<accountId>`), bounded by the global daily
  `BILLING_PROMO_DAILY_MICRO_USD` ceiling (default 100,000,000 = $100/day; 0 disables grants).
- Credit summaries include `expiringAvailable` (non-purchase grants), `purchasedAvailable`
  (`PURCHASE` top-ups), `reserved` and `totalAvailable`. Debits drain expiring plan/promo
  grants before non-expiring top-ups (`ends_at NULLS LAST`).
- Full refunds and disputes on credit-pack charges revoke the remaining unused `PURCHASE`
  credits and record a `credit_pack_refund_consumed_credits` /
  `credit_pack_dispute_consumed_credits` reconciliation issue when credits were already spent.

Additional internal endpoints (signed product authority): `GET /internal/credit-packs`,
`POST /internal/checkout/credit-pack`, `POST /internal/credits/reserve`,
`POST /internal/credits/reservations/:id/settle` and
`POST /internal/credits/reservations/:id/release`.

## Account linking and payer identity

A billing account may represent one verified paying organization. Products resolve that
organization server-side from verified membership or tenant links and send its canonical id as
`payerOrganizationId` on `POST /internal/accounts/ensure`. `billing.accounts.payer_organization_id`
is unique when set, and cross-product first activation serializes on the payer organization lock.
A shared OIDC login or billing email never pools unrelated organizations on its own.

Growth and Spectra use the Core organization id. Spectra keeps its local workspace UUID as the
workspace attribution key for spend caps and usage while using the Core organization id as the
billing tenant. Vessel (Agency) uses the owning partner as payer for every client workspace
(`agency_partner:<partnerId>`), so multiple client workspaces share one account, subscription and
wallet; client portal users never gain payer access. Nexus workspaces without an explicit
organization link stay isolated until an identity contract maps them.

Each product link is unique per tenant; single-tenant products allow one active workspace per
account and multi-tenant Vessel allows several client workspaces on the partner account. Legacy
accounts without `payer_organization_id` are adopted only when one unambiguous canonical tenant
matches. Ambiguous or duplicate legacy links are reported by `GET /admin/accounts/conflicts` for
operator review instead of being merged or deleted automatically.

Checkout uses `billing.accounts.billing_email`, not the product user's email. The account stores
the provider customer code after the first successful payment. A different customer code on a
later verified payment is recorded as a reconciliation issue rather than overwriting the payer.

## Product authority

Product servers create the header with
`@kasitek-labs/server-support/billing-authority`:

```ts
createBillingAuthority({
  secret: BILLING_SERVICE_SECRET,
  product: "growth",
  method: "POST",
  path: "/internal/usage",
  body: JSON.stringify(payload),
});
```

The assertion covers the product, method, path, body digest, issue time, expiry, and nonce.
Replays are rejected. Admin requests use the existing admin authority with audience `billing`.

## Subscription lifecycle

- Cancelling a paid subscription disables renewal at the provider and keeps local access until the
  paid period ends. Provider `subscription.disable` / `subscription.not_renew` events also keep
  earned access until period end. The worker cancellation sweep applies the end-of-period
  cancellation.
- Reactivation while the period is active uses the provider subscription-management path and may
  return a new provider subscription code starting at the period end. A terminal canceled
  subscription needs a fresh checkout. Fresh checkout disables previous provider subscriptions so
  one recurring charge remains active.
- A renewal success advances the period once and issues one invoice and one allowance. Duplicate
  webhook deliveries, replays and reconciliation of an already invoiced period do not add another
  invoice or grant. Reconciliation can recover a missed renewal period once from the provider
  subscription period.
- A failed payment moves the subscription to `past_due` with a seven-day grace deadline. Repeated
  failure events preserve the first deadline. During grace the snapshot keeps the paid plan's
  features, limits and meters; products must allow paid features while still enforcing available
  wallet funds, spend caps, seats and usage limits. Unpaid renewals never add credits. After the
  deadline the worker cancels the subscription. A successful late payment clears grace or restores
  a canceled subscription once, issuing at most one invoice and allowance.
- A scheduled downgrade to Free applies at period end without minting another starter grant. A
  scheduled downgrade to a lower paid plan keeps the old paid access through its earned period end,
  then falls back to Free while preserving the scheduled target and effective date. The target
  paid plan's access, allowance and invoice are created only after a fresh hosted checkout payment
  is verified for the matching target plan; the scheduled intent can still be canceled before or
  after the boundary. Paystack has no safe per-subscription in-place plan change API. Partial
  refunds mark the invoice `partially_refunded` and record a reconciliation issue without changing
  credit or cancellation policy; that commercial policy remains open.

## Entitlement snapshots

The snapshot includes access state, plan and subscription identity, boolean features, numeric
limits, current-month meter usage, credit balance, revision, and expiry. It is signed with
`BILLING_SNAPSHOT_SECRET`. Products cache it briefly and verify it before trusting a cached copy.

- `active`: full access.
- `trialing`: trial access.
- `grace`: full paid feature access during the seven-day payment-failure grace window; wallet
  funds, spend caps, seats and usage limits still apply.
- `read_only`: local provider state is not yet reconciled.
- `none`: no access.

## Tests

```sh
BILLING_TEST_DATABASE_URL=postgresql://.../kasitek_billing_test pnpm test:billing
```

The integration fixture covers signed product authority, free-plan assignment, cross-product
account linking, checkout, VAT invoice math, AI usage debit and daily usage aggregation,
recurring charge visibility, full-refund credit revocation, amount mismatch reconciliation,
dynamic plan publication, plan-version pinning, trial administration, display-only limit
validation, invalid webhook signatures, credit-pack checkout/webhook activation and refund
reconciliation, starter-credit idempotency and promo cap, concurrent reservation races,
settlement shortfall clamping, release and expiry sweeping. It uses a local fake Paystack HTTP
server; no real payment is made.

The seeded paid Nexus plans under the `agents` product key (`agents-starter`, etc.) start as
drafts without Paystack plan codes. Publish them with `apply:plans` and
`BILLING_PLAN_CODES_JSON` (or the admin catalog) before enabling paid checkouts. The standalone
Agents product is retired; no standalone Agents plan is active.
