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
- Unavailable rollout capabilities remain catalog rows with implementation status
  `product_pending` and `visible_to_customer=false`; Vessel migration `016` and Nexus migration `020`
  roll active plan versions forward without them while preserving historical versions, price codes
  and pinned subscriptions/invoices. `platform.feature.byok`, `platform.feature.managed_models` and
  Growth's `limit.agent_deployments`/`agent_deployments` are marked `display_only` declarations.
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
  `PURCHASE` credits. New pack checkout admission requires the current published
  `platform.feature.credit_topups` entitlement to be strict boolean `true` (false, missing, 0 or
  null deny) and access to be `active`, `trialing` or paid `grace`; the guard runs in central
  Billing before checkout insertion or provider I/O. Scoped `MANUAL` account grants can enable a
  single account, while wallet balance and account spend caps do not block pack purchase. Existing
  initialized checkout replays and authentic fulfillment remain valid after a later plan change;
  webhook/callback/worker races grant once under the checkout lock.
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
  (`PURCHASE` top-ups), `reserved`, `frozen` and `totalAvailable`. Available and debit capacity
  exclude active reservations and open-dispute freezes; debits drain expiring plan/promo grants
  before non-expiring top-ups (`ends_at NULLS LAST`). Frozen credits stay in the grant balance
  but cannot be spent or reserved until the dispute freeze is released.
- Partial refunds reverse credits from the original payment's grant proportionally using the
  cumulative refunded amount and exact integer rounding per grant (`roundDivide`). Remaining
  unused credits are revoked; already-consumed shares are not over-reversed and record
  `credit_pack_refund_consumed_credits` / `subscription_refund_consumed_credits` reconciliation
  issues. Unrelated grants and paid subscription access are preserved unless the subscription
  payment is fully refunded, which cancels the subscription and reverses its remaining grant.
  Duplicate deliveries deduplicate by stable provider refund ID, and out-of-order replays cannot
  reverse twice.
- Open disputes freeze only the remaining credits funded by the disputed payment up to the
  disputed amount, preserving unrelated credits, active reservations and paid access. Duplicate
  create events do not double-freeze. Freeze capacity is reconciled under the credit account lock
  whenever reservations release, expire or settle (including partial settlement), grants are
  added or revoked, grants expire, or the account balance is adjusted. Released disputed capacity
  refreezes to the original payment grants without freezing unrelated top-ups or promotions;
  delivered settlement still settles before any freed hold is refrozen. Overlapping open disputes
  share the aggregate freeze, and resolving one dispute reallocates the freeze to remaining open
  disputes instead of unfreezing their credits. Consumed disputed amounts record
  `credit_pack_dispute_consumed_credits` / `subscription_dispute_consumed_credits` reconciliation
  issues. Verified provider resolution or audited operator resolution (`GET /admin/disputes`,
  `POST /admin/disputes/:id/resolve`) releases or finalizes the freeze idempotently; finalization
  applies only the incremental loss beyond any refunds already reversed, so refunds and disputes
  never subtract the same credits twice.
- Migration `017_refund_dispute_credit_notes.sql` adds grant `frozen`/`reversed` columns,
  `billing.payment_adjustments`, `billing.payment_disputes`, `billing.payment_dispute_freezes`
  and immutable `billing.credit_notes` linked to the original invoice. Existing invoices keep
  their immutable snapshots; credit notes appear on signed invoice responses under `creditNotes`
  (kind `refund` or `dispute`, cumulative tax split with integer rounding, stable source key).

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
  refunds reverse the original payment's credits proportionally, mark the invoice
  `partially_refunded`, issue a linked immutable credit note, and preserve paid access and
  unrelated purchased credits. A cumulative full subscription refund cancels the subscription and
  reverses its remaining grant; consumed shares stay flagged for reconciliation.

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

## Invoices and customer notifications

Migration `012_invoice_snapshots_and_notifications.sql` adds an immutable JSON snapshot to each
invoice and a durable notification outbox. Migration `015_notification_delivery_lease.sql` adds the
per-notice worker claim lease columns and claimable index.

- Each invoice captures issuer details (`BILLING_ISSUER_NAME`, pipe-separated
  `BILLING_ISSUER_ADDRESS`, `BILLING_ISSUER_TAX_ID`, `BILLING_ISSUER_EMAIL`,
  `BILLING_ISSUER_WEBSITE`), payer name/email/billing address/tax ID, currency, itemized lines,
  service period, configured tax rate and inclusive flag, subtotal/tax/total, paid date and
  payment reference at issuance. Existing invoices are backfilled once. Price or contact edits
  never rewrite historical invoices; a database trigger rejects changes to the snapshot and
  financial columns, allowing only `status` and `updated_at` updates for refund markers.
- The active catalog keeps 0% tax. Generic tax calculation remains for historical and future
  configured plan versions, and each invoice retains its stored tax treatment and currency.
- Invoice PDFs render from the stored snapshot with a small built-in PDF operation builder. Admin
  invoices remain a separate source and are not imported or joined.
- Notices are durable `billing.notifications` rows keyed by `(event_key, recipient, channel)` and
  are enqueued in the same transaction as the financial effect. The worker delivers them through
  the existing Resend-shaped mail configuration (`RESEND_API_URL`, `AUTH_RESEND_KEY`,
  `RESEND_FROM_EMAIL`); sandbox mode rejects non-loopback mail endpoints. Delivery failure never
  rolls back payment or duplicates financial state. Retries use backoff, and terminal failures
  remain visible through the admin notification endpoints.
- Workers atomically claim due notices with `FOR UPDATE SKIP LOCKED` and a per-notice lease
  (`BILLING_NOTIFICATION_LEASE_SECONDS`, default 60). Simultaneous workers never deliver the same
  pending notice; a crashed worker's expired lease is reclaimed on a later pass. Admin retry
  clears the claim and resets attempts.
- Delivery attempts send `Idempotency-Key: <notification id>` at the provider HTTP boundary. This
  is at-least-once delivery with provider-side deduplication after an ambiguous acceptance, not a
  universal exactly-once guarantee: Resend supports `Idempotency-Key`, and the local capture bridge
  persists a bounded `Idempotency-Key` dedup set (24h TTL, 1,000 entries by default) for accepted
  `POST /emails` requests. A configured provider that ignores the header may duplicate a notice if
  it accepted the message but the response or database acknowledgement was lost.
- Events: invoice receipt for initial purchase, credit pack and renewal; trial expiry; renewal
  failure and recovery; cancellation; reactivation; scheduled, applied and canceled (undone)
  plan change; refund; low and exhausted AI balance. Links open `BILLING_APP_URL` (defaults to the
  first return origin), an authenticated billing surface. Messages contain no API keys or internal
  secrets. A payment-method-update template exists, but no legitimate provider event or self-serve
  hosted payment-method update flow triggers it in this release.
- Paystack sends its own successful-charge receipt and failed-payment notices to the billing
  email when those emails are enabled in the Paystack dashboard. The application suppresses a
  separate generic "payment received" or renewal-success notice: it sends one invoice receipt per
  invoice plus the lifecycle notices above. Webhook, callback and reconciliation duplicates are
  deduplicated by event key and recipient. The owner controls provider payment-attempt mail in
  Paystack and should expect application billing notices in the local Mailpit inbox in sandbox.
- Configuration: `BILLING_LOW_BALANCE_MICRO_USD` (default `1000000`, $1) controls the low-balance
  threshold, `BILLING_NOTIFICATION_MAX_ATTEMPTS` (default `8`) controls when a pending notice
  becomes visibly failed, and `BILLING_NOTIFICATION_LEASE_SECONDS` (default `60`) bounds a worker
  claim before another worker may reclaim it after a crash.

## Tests

```sh
BILLING_TEST_DATABASE_URL=postgresql://.../kasitek_billing_test pnpm test:billing
```

The integration fixture covers signed product authority, free-plan assignment, cross-product
account linking, checkout, VAT invoice math, AI usage debit and daily usage aggregation,
recurring charge visibility, refund/dispute proportional reversal, cumulative partial refunds,
dispute freeze/resolution/operator recovery, open-dispute freeze reconciliation across reservation
release, partial settlement, expiry, multiple holds, concurrent release, overlapping disputes,
top-ups and balance adjustments, consumed-credit reconciliation, linked immutable credit notes,
amount mismatch reconciliation, dynamic plan publication, plan-version pinning, trial
administration, display-only limit validation, invalid webhook signatures, credit-pack
checkout/webhook activation and refund reconciliation, starter-credit idempotency and promo cap,
concurrent reservation races, settlement shortfall clamping, release and expiry sweeping. `tests/invoice-mail.test.ts` adds
immutable invoice snapshots, historical tax retention, PDF rendering, signed lookup/download/resend
authorization, cross-tenant and revoked-link denial, mail-capture receipts, outage retry, lifecycle
notice deduplication, atomic concurrent worker claims, acceptance-before-ack idempotency with the
local capture bridge, crashed lease recovery, visible terminal failures and scheduled-downgrade
undo notices. `products/growth/api/tests/billing-invoice-routes.test.ts` exercises the actual Growth
invoice routes with real session/membership checks, member read versus admin/owner resend, and
cross-organization denial. The mail bridge tests cover persisted bounded `Idempotency-Key`
deduplication. These tests use local fake Paystack, mail and capture servers; no real payment or
external email is made.

The seeded paid Nexus plans under the `agents` product key (`agents-starter`, etc.) start as
drafts without Paystack plan codes. Publish them with `apply:plans` and
`BILLING_PLAN_CODES_JSON` (or the admin catalog) before enabling paid checkouts. The standalone
Agents product is retired; no standalone Agents plan is active.
