---
id: central-billing
title: Central billing service
sidebar_position: 4
owner: platform-engineering
last_reviewed: 2027-01-01
---

# Central billing service

`services/billing/` is the system of record for money and commercial access. Growth, Nexus
(`agents` product key), and Agency keep their own databases, identities, and feature definitions.
They link a tenant to a billing account and receive a signed entitlement snapshot from the billing
service. The retired standalone Agents product no longer has a billing tenant; Nexus retains the
`agents` product key for its subscriptions, managed inference and usage.

## What the service owns

- Billing accounts, payer identity, and tenant links.
- Catalog products, capabilities, plans, plan versions, prices, and Paystack plan codes.
- Paystack checkout, verified transactions, signed webhooks, refunds, and disputes.
- Subscriptions, periods, cancellation, past-due state, and grace.
- Invoices, immutable invoice snapshots, invoice lines, VAT breakdown, sequential invoice numbers,
  and PDF rendering from the stored snapshot.
- Durable customer notification intents for receipts and lifecycle notices, retried by the worker
  through the configured mail delivery endpoint.
- AI usage credit accounts, grants, ledger entries, expiry, and usage debits.
- Usage events and reconciliation issues.
- Admin audit records for catalog and account changes.

Products own what each capability key means and where it is enforced. The billing service stores
the plan-to-capability mapping but does not decide whether a campaign send or an inbox read is a
write.

## Product authentication

Product servers sign every request with `BILLING_INTERNAL_SECRET` using
`@kasitek-labs/server-support/billing-authority`. The assertion binds the product, HTTP method,
path, body digest, issue time, expiry, and a one-time nonce. Billing rejects a replayed nonce.

Admin requests use the existing `KASITEK_ADMIN_SERVICE_SECRET` and admin authority with audience
`billing`. Admin writes are recorded in `billing.audit`.

## Entitlement snapshots

`GET /internal/entitlements?product=growth&tenantId=<id>` returns a signed snapshot:

- access state: `active`, `trialing`, `grace`, `read_only`, or `none`;
- plan and subscription identity, including any scheduled paid plan change;
- boolean features;
- numeric limits;
- current-month meter usage;
- AI usage balance;
- account revision;
- an expiry timestamp.

Products verify the snapshot with `BILLING_SNAPSHOT_SECRET` and cache it briefly. Growth caches for
at most 60 seconds and invalidates the cache after checkout, subscription actions, and usage
writes. Scheduled provider work in Growth forces a fresh snapshot before publishing or campaign
sends so revoked plans and grace transitions are observed before external I/O. The service remains
authoritative.

## Payer identity

A billing account has one `billing_email`. Checkout uses that address, not whichever product user
started the upgrade. The first successful payment stores the Paystack customer code on the
account. If a later verified payment returns a different customer code, the payment still
activates the subscription and the service records a `provider_customer_mismatch` reconciliation
issue instead of silently replacing the payer.

Paystack can return a successful charge without a subscription code. Activation resolves the code
from the numeric customer ID and the plan, then stores it on the subscription. If resolution fails,
the `subscription.create` webhook remains the fallback that fills the code later.

One billing account can hold subscriptions for Growth, Nexus (`agents`) and Agency. Invoices
remain per subscription in v1 and are grouped by product in product billing surfaces.

## Cancellation

Cancelling a paid subscription disables renewal at Paystack and keeps local access until the end
of the paid period. Provider `subscription.disable` and `subscription.not_renew` events also keep
earned access until period end; the worker cancellation sweep cancels the subscription when the
period ends. Reactivation while the period is active uses the provider subscription-management
path; Paystack may create a new subscription code starting at the period end. Paystack rejects
re-enabling a subscription that no longer permits it, and a terminally canceled subscription needs
a fresh checkout. A fresh checkout disables previous provider subscriptions so only one recurring
charge remains active.

## Account linking

A billing account represents one verified paying organization. The owning product resolves that
organization server-side from verified membership or tenant mapping and sends the canonical id as
`payerOrganizationId` to `POST /internal/accounts/ensure`. Shared OIDC identity or billing email
alone never links accounts.

- Growth and Spectra use the Core organization id. Spectra's local workspace UUID stays the
  workspace attribution key for caps and usage while the Core organization id is the billing
  tenant.
- Vessel uses the owning partner as payer for every client workspace
  (`agency_partner:<partnerId>`), sharing one account, subscription and wallet across clients.
  Client portal users cannot act as payers. Console lists the partner's verified payer context
  only after Agency confirms the active, email-verified `agency_partners` row for the exact Ory
  issuer/subject from the Console session. Console billing calls for that context are proxied
  through Growth Core to Agency using the internal service token; Agency verifies membership and
  the canonical context on every call and uses its own Agency BillingClient with canonical tenant
  `agency_partner:<partnerId>`. No Core organization is created or auto-merged, and same-email
  identities or unrelated Core organizations remain isolated.
- Products without a verified organization mapping keep separate accounts.

The database enforces one account per verified paying organization, and first activation across
products serializes on the payer organization lock. A product link is unique per tenant; a second
workspace for a single-tenant product is rejected. Legacy accounts without a payer organization
are adopted only when one unambiguous canonical tenant matches; ambiguous or duplicate links are
reported by `GET /admin/accounts/conflicts` for operator review instead of automatic merging.

## Currency, tax, and Paystack

The service charges in the plan version currency. ZAR is the default. Monthly billing is the only
supported interval.

The active unified catalog sets `taxRateBps=0` and `taxInclusive=false`, so current subscription
offers charge the published list price with zero tax. Plan versions retain generic tax fields for
historical invoice snapshots and any future configured tax:

- **Tax-inclusive:** `amountMinor` is the gross amount the customer pays. When a version configures
  a nonzero rate (for example 1,500 bps = 15%), the invoice extracts that tax component from the
  gross amount.
- **Tax-exclusive:** `amountMinor` is the net amount. When a version configures a nonzero rate, the
  invoice adds tax and Paystack is initialized with the gross total.

Historical invoices keep the tax treatment and amounts stored in their snapshots. Paystack always
receives the gross total in minor units. The invoice stores subtotal, tax, and total separately.
No annual interval is enabled. The currency on the plan is the currency charged; there is no
conversion.

Paystack South Africa settles ZAR only. A USD plan version can be configured and priced, but
checkout needs a USD-capable provider before it can be activated. Product plan lists filter by the
billing account currency so customers do not see a currency that cannot be charged.

## Invoices and customer notices

Each issued invoice stores an immutable snapshot of issuer details, payer name/email/billing
address/tax ID, currency, itemized lines, service period, configured tax, subtotal/tax/total,
status, paid date and payment reference. Configuration uses `BILLING_ISSUER_NAME`,
`BILLING_ISSUER_ADDRESS` (pipe or newline separated), `BILLING_ISSUER_TAX_ID`,
`BILLING_ISSUER_EMAIL`, `BILLING_ISSUER_WEBSITE` and `BILLING_APP_URL` (defaults to the first
return origin). Later account or catalog edits do not change stored invoices; database triggers
reject changes to snapshot and financial columns, allowing only status/refund markers. PDFs are
rendered from the snapshot by the billing service and downloaded through signed product authority.
The separate Admin custom-invoice source is not joined or imported.

Customer notices are durable rows in `billing.notifications`, uniquely keyed by event key,
recipient and channel, and inserted in the same transaction as the financial effect. The worker
delivers them through the existing Resend-shaped mail endpoint (`RESEND_API_URL`,
`AUTH_RESEND_KEY`, `RESEND_FROM_EMAIL`); sandbox mode refuses non-loopback endpoints. Workers
atomically claim due rows with `FOR UPDATE SKIP LOCKED` and a per-notice lease
(`BILLING_NOTIFICATION_LEASE_SECONDS`, default 60), so simultaneous workers do not send the same
pending notice and an expired lease from a crashed worker is reclaimed. Delivery failure is retried
with backoff and never rolls back a payment or duplicates an invoice, grant or credit.
`BILLING_LOW_BALANCE_MICRO_USD` sets the low-balance threshold and
`BILLING_NOTIFICATION_MAX_ATTEMPTS` sets the terminal failure point. Failed notices remain visible
through `GET /admin/notifications` and can be retried with `POST /admin/notifications/:id/retry`.

Delivery attempts send `Idempotency-Key: <notification id>` at the provider HTTP boundary. The
delivery contract is at-least-once with provider-side deduplication after an ambiguous acceptance,
not universal exactly-once mail: Resend honors `Idempotency-Key`, and the local capture bridge
persists a bounded dedup set for accepted `POST /emails` requests. A provider that ignores the
header can duplicate a notice when it accepted the message but the response or database
acknowledgement was lost. Configure a compatible provider before relying on duplicate suppression.

Application notices cover invoice receipts (initial purchase, credit pack, renewal), trial expiry,
renewal failure and recovery, cancellation, reactivation, scheduled/applied/canceled (undone) plan
change, refund, and low/exhausted AI balance. Links open the authenticated billing surface at
`BILLING_APP_URL` and messages contain no credentials or internal secrets.

| Event | Paystack provider email | Application notice |
| --- | --- | --- |
| Successful payment | Paystack receipt when enabled in the Paystack dashboard | One invoice receipt per invoice (no separate generic payment notice) |
| Renewal payment failure | Paystack failure notice when enabled | One renewal failure notice per grace deadline |
| Renewal recovery | Paystack receipt for the recovered charge | One invoice receipt plus one recovery notice |
| Trial expiry, plan change or downgrade undo, cancel/reactivate, refund, low/exhausted balance | None | Application notice to the billing contact |
| Payment-method update | Provider-managed where supported | Hosted Paystack subscription management link opens for the customer; template remains untriggered because Paystack exposes no verifiable payment-method-updated webhook in this release |

Duplicate webhook, callback and reconciliation processing is deduplicated by event key and
recipient. In sandbox, owner verification should use the local Mailpit inbox; Paystack-originated
mail requires the controlled test address documented in 1.4.

## Dynamic plan catalog

The catalog is admin-managed. Seeding creates defaults only when a plan key does not already exist;
it never overwrites later admin changes.

### Capabilities

A capability is a product-scoped definition used to build plan entitlements:

- `kind`: `feature`, `limit`, or `meter`;
- `value_type`: `boolean`, `integer`, `decimal`, or `string`;
- `unit`, display group, display order, and customer visibility;
- `implementation_status`: `implemented`, `product_pending`, or `display_only`;
- optional credit cost per unit and minimum charge for metered usage.

A limit with `implementation_status` other than `implemented` must be marked
`display_only` in the plan entitlement or have a product guard before the version can be
published. This prevents a plan from promising a limit that the product does not enforce.

### Plan versions

A plan can have multiple versions per currency. Each version moves through:

- `draft`: editable, not sold;
- `scheduled`: validated and waiting for its effective timestamp;
- `active`: sold and returned by product plan lists; immutable;
- `retired`: no longer sold; existing subscribers remain pinned.

Publishing a version retires the previous active version for the same plan and currency. Existing
subscriptions keep their `plan_version_id`, so entitlement changes only affect new checkouts until
an explicit migration is performed. A unique index enforces one active version per plan and
currency.

A price or currency change requires a new Paystack plan code. An entitlement-only change may reuse
the existing Paystack plan code for the same price and interval. The service rejects a publish that
maps one Paystack plan code to a different price, currency, or interval, including through the
provider-price mapping table. A Paystack provider-price mapping must use the plan version currency.

### Default plans

Seeded paid plans start as drafts because a paid plan cannot be published without its real Paystack
plan code. Free plans are active. The current catalog is one unified KasiTek subscription across
Ripple, Nexus, Vessel and Spectra, with 0% configured tax:

| Plan | Price | AI usage | Notes |
| --- | --- | --- | --- |
| Free (`kasitek-free`) | R0 | $1 starter credit once | One seat and one channel; no repeat plan allowance |
| Starter (`kasitek-starter`) | R499 | $10 / month | 3 seats, 2 channels and 250 searches |
| Pro (`kasitek-pro`) | R1,299 | $25 / month | 10 seats, 5 channels and 1,000 searches |
| Scale (`kasitek-scale`) | R3,999 | $75 / month | 25 seats, 10 channels and 3,000 searches |

Product-specific Growth, Nexus and Agency tier names in older release records are historical.
Product keys remain `growth`, `agents`, `spectra` and `agency`; plan versions remain pinned to the
version each subscriber purchased.

Growth seats, channels, campaign recipients, social publishes and public API requests are enforced;
`limit.agent_deployments` and `agent_deployments` are display-only because no Growth deployment
caller exists. Nexus (`agents`) agent, channel, badge-removal, managed-web-search and team-seat
limits are enforced. Per the 2027-01-01 owner decision, Nexus human handoff, inbox assignment,
inbox analytics and website crawl pages are unavailable this rollout: their capability rows stay
cataloged as `product_pending` and customer-hidden, and migration `020` rolls active plan versions
forward without them while preserving historical plan versions and pinned subscriptions/invoices.
Agency bulk templates and agent commands are unavailable in the same way via migration `016`;
Vessel workspace/client-portal/white-label capabilities and workspace limits are enforced.

## AI usage credits

AI usage is denominated in USD internally. Ledger amounts are micro-USD: `$5.00` is stored as
`5,000,000`. Customers see dollar amounts, not an opaque credit count. Plan allowances, usage
prices, grants, balances, and refunds all use the same unit.

Two policies apply, chosen by who pays the model provider.

- **Managed models** debit the allowance for wallet-funded managed AI at provider
  cost plus the approved customer markup. The current approved markup for
  wallet-funded managed AI across products is 15% (`1500` basis points); Ripple
  caption generation uses that default and records the provider cost basis
  separately from the billed amount. Settlement records exact provider cost from
  the admitted model route and sums it into `usage_ledger.managed_cost_micros`.
  Nexus managed inference settles `agent_ai_cost`; Growth forwards
  `growth_ai_cost`. Both meters are priced at 1 credit per micro-USD of the
  settled billed amount.
- **Customer-supplied keys** do not debit the allowance. Their operations contribute zero to
  `managed_cost_micros`. Tokens are still recorded, and `agent_tokens` and `growth_agent_tokens`
  remain as analytics meters priced at zero.

Products differ in how they handle missing provider usage. Ripple caption operations retain an
explicit `unresolved_cost` state for reconciliation and do not fabricate a charge from the
reservation hold when measured provider usage is unavailable. Spectra managed-operation helpers
also retain a `reconciliation_required` state and hold when measured provider cost is missing or
exceeds the reserved ceiling, with no fabricated debit; those helpers are not wired to a current
production managed route and Spectra's worker fails closed for unresolved managed graders. For
other product operations that settle unknown usage as an upper bound, Billing charges the
reserved ceiling so an unresolved call is not free; the model usage report shows the same
figure. Ripple voice-direction transcription, remote or local, is included in the subscription
and does not debit or reserve wallet credit.

Spectra's `limit.spectra.max_cost_usd` is a per-run cost ceiling, not a workspace lifetime cap.
Spectra aggregates a run's settled wallet charges, active holds and reported external target cost
without double counting managed target cost or dropping external target cost beside a managed
grader; central Billing account/workspace spend caps remain enforced at credit reservation. See
[Spectra billing and managed-operation scope](./spectra-billing.md).

A reservation that expires after delivery can still settle once under the original
reservation identity. Expiry already released the hold, so settlement does not release it
again, preserves the expired history, attributes the usage to the reservation workspace and
records any shortfall rather than consuming other active holds. Ripple persists the
receipt's `reconciliationRequired` flag on settled caption operations when a
shortfall remains. The operation stays `SETTLED` so live replay and recovery do
not repeat provider work or recharge an already delivered settlement; operators
can identify the outstanding shortfall through the durable flag and receipt.
Migration `20270101140000_caption_shortfall_reconciliation` repairs the flag
on existing settled rows using their stored receipts, without replaying charges.
The focused PostgreSQL regression covers nonzero/zero shortfalls, replay,
worker exclusion and idempotent repair. No API or analytics event changes are
required; existing receipts provide the reconciliation evidence. Rollback of
the application does not require reverting repaired flags or financial history.
Explicitly released
reservations cannot be settled.

Growth does not wait for a client to open a task. Its billing worker pulls the settled-usage feed
`POST /internal/v1/products/growth/usage` from the separately deployed Agent Server every cycle.
The feed is tenant-scoped, returns ledger rows ordered by settlement time, and carries a microsecond
text cursor so a row is not replayed by millisecond truncation. Growth writes each row to
`BillingUsageOutbox` once per meter, keyed by task ID with `:cost` and `:tokens` suffixes. Nexus
managed inference settles `agent_ai_cost` directly through the billing product authority; the
former standalone Agents `billing_usage_forwarded` path is retired.

Hard monthly counts such as `social_publishes`, `campaign_recipients` and `web_search`
use `billing.count_reservations` through the signed count admission endpoints. Admission
takes a stable operation id (`idempotencyKey`), optional stable usage key
(`usageIdempotencyKey`, defaults to the operation id), product authority, tenant, meter and
optional workspace scope. Under an advisory lock scoped to the meter capability, Billing
sums committed usage events and pending reservations for the capability's reset period
(`monthly`, `daily` or `none`) and admits only if the requested quantity fits. A published
limit of `0` denies positive quantity; a missing or null limit is unlimited. Pending holds
belong to their admission period: a fresh month ignores old holds, and a delayed
confirmation records its usage event in the original period. Commit is idempotent and
inserts one usage event under `usageIdempotencyKey`; release is idempotent and cannot
undo a commit. Ambiguous outcomes stay pending for reconciliation instead of being
released. Ripple scheduled social and WhatsApp workers reserve before provider I/O,
commit state and a durable `BillingUsageOutbox` count intent in one transaction, and let
the worker deliver the commit intent instead of also posting a separate `/internal/usage`
event. Definitive provider failure releases the hold; retries use a new admission attempt
id while preserving the business usage key.

Shared organization seats use `billing.seat_holders` and `billing.seat_memberships`
through the signed seat admission endpoints. Products send a stable membership or
invitation reference, an active or pending state, and a verified member identity
resolved server-side from their own membership rows (Ory issuer/subject when present,
otherwise the normalized email used by invitations or staff records). Billing
serializes admissions per billing account, counts distinct active holders, and only
admits a new holder when the current subscription's `platform.limit.seats` cap has
room. The same holder can hold memberships across Growth, Vessel and other product
surfaces without multiplying the seat count. Pending invitations reserve capacity;
accepting an invitation upgrades the same holder and cannot increase the count;
releasing one surface keeps the seat while another membership remains active, and
releasing the final membership releases the slot. Grace keeps the paid plan cap,
downgrades preserve existing members without deleting users, and reactivation is
admitted only when a slot is available. Standalone/self-hosted deployments without
central billing keep their license-independent membership behavior.

Email-only identities are accepted only from a verified, server-resolved product
membership or pending invitation record (for example a Growth `User`/invitation row
or a Vessel `tenant_users`/invite row). Products never accept a caller-supplied email
request field as an active seat identity.

Growth wires owner/member writes and pending invitation creation/acceptance/revocation
through a durable `BillingSeatOutbox` written in the same transaction as the local
membership or invitation change. Vessel wires partner-owned workspaces, staff
invitations, acceptance and removal through the same outbox pattern in
`billing_seat_outbox`; client portal users are deliberately excluded and can never
resolve tenant billing or consume a seat. Both products retry failed admit/release
calls with the same stable membership reference, compensate a rejected or failed
admission with a durable release, sweep revoked and expired invitations, and keep the
release intent after a committed local delete so an HTTP outage cannot leak a seat.
Acceptance replays idempotently for the same holder and releases only the invitation
reference, preserving any other product membership.

Each product outbox row carries a monotonically increasing revision. Billing records
the latest applied revision per product/tenant/membership reference in
`billing.seat_membership_revisions`, including release tombstones for references that
never admitted, and ignores older admit or release requests with a `stale` result.
Products also serialize remote work per membership reference (row/advisory locking) so
outbox workers, direct settlement, compensation and recovery paths do not race. A new
release cannot be overwritten by a delayed older admit, and a delayed older release
cannot remove a newer active admission. Pending local memberships created by invitation
acceptance are excluded from product authorization until their active admission is
delivered; a definitive background rejection restores the pending invitation and
removes the unadmitted local member so the invitation remains usable.

Nexus and Spectra Core organization members are the same Core `OrganizationMember`
rows counted through Growth and are therefore covered by Core admission. Standalone
and self-hosted Nexus/Spectra deployments without central billing keep independent
membership behavior. Managed Spectra local memberships (personal/team workspaces and
local invitations) have active supported routes and are wired to the same signed seat
API through `spectra.membership_seat_outbox`; Core-derived sync memberships are not
admitted a second time. Nexus exposes no supported customer route for adding or
removing workspace members outside Core organization linking, so managed Nexus
admission fails closed until the workspace has a canonical Core organization link,
while standalone workspace-scoped billing remains independent.

Vessel white-label branding, client portal and read-only agent listing routes enforce
their feature flags. Under the owner decision for this rollout, bulk client templates
and agent commands are unavailable: their catalog capabilities are marked
`product_pending` and hidden from customer offers, current active plan versions are
rolled forward without those entitlements by migration 016, and historical plan
versions and invoice snapshots are preserved. Read-only agent listing remains
supported and is not charged; no command execution or bulk-template product API is
added.

Usage events are idempotent and debit the account ledger. Products record local usage and forward
it through a durable outbox where available; the billing service is the settlement authority.
Growth commits social publication state and its `social_publishes` outbox intent in the same
transaction, and does the same for accepted campaign recipient sends and `campaign_recipients`.
A confirmed provider publish whose local commit fails is kept as an explicit `UNKNOWN` ambiguity
record with the provider ID; reconciliation finalizes that record without repeating the provider
publication. Payment-failure grace keeps paid feature access while credits, caps and all usage and
resource limits continue to apply. Credit-pack checkout follows the current catalog
`platform.feature.credit_topups` entitlement (false, missing, 0 or null deny) with active,
trialing or paid-grace access; central Billing enforces it before provider I/O, while scoped
account grants may enable one account. Already initialized pack checkouts still replay and fulfill
once if the plan changes later, and wallet balance or spend caps do not gate pack purchase.

## Managed model catalogue

Agent Server model-provider configuration and managed model catalogue live in the independent
`Kasitek-Labs/agents` repository. Nexus managed inference, its allowlisted free-credit and paid
models, and its credit reservations are documented in
[Nexus managed inference](https://github.com/Kasitek-Labs/kasitek/blob/main/products/cloud/docs/managed-inference.md).

Free plans keep the free managed models, and admission independently rejects paid models with
`MODEL_PLAN_REQUIRED`. Customer-supplied provider keys are a paid-plan capability. AI usage stops
when the available credit balance reaches zero: Growth checks the balance before messages, task
continuation, task instructions and review approval, and Nexus checks it for managed inference.
Customer-supplied connections keep running at zero because they never debit the allowance. Products
return an upgrade-required error instead of starting new work, and their usage panels warn at 80%
and 100%. A task already running may settle with a shortfall, which is not billed as overage.
Concurrent work admitted against the same balance can reserve the full remainder, so a burst can
overshoot by at most its concurrency. The dollar credit balance is the customer-facing allowance;
the `limit.agent_tokens` limit is not granted by new plan versions because the credit balance
provides the stop.

## Free plan, trial, and grace

- A new account is assigned the configured unified Free plan (`BILLING_FREE_PLAN_KEY`, default
  `kasitek-free`) and receives its one-time `PROMOTION` starter grant once per billing account.
  Linking another product, assigning Free, ending a trial, or downgrading to Free never replenishes
  that allowance or creates another Free subscription.
- A trial is created through the admin assignment endpoint or the product-facing
  `POST /internal/trials` endpoint; it has no provider subscription and no card.
  `BILLING_TRIAL_PLAN_KEY` selects one unified trial plan and `BILLING_TRIAL_DAYS` defaults to 14.
  The older plural `BILLING_FREE_PLANS_JSON` and `BILLING_TRIAL_PLANS_JSON` names are not read.
  A billing account gets one trial across products; a prior trial blocks a second one.
- Admin can start a trial, extend it in place, or end it early. Ending or expiring a trial assigns
  the Free plan, revokes unspent trial AI usage, keeps the one-time starter grant, and keeps
  subscription history. Checkout conversion and trial expiry serialize on the account lifecycle
  lock so one active subscription and one paid allowance remain. The trial UI is in Admin → Billing
  → Trials and subscriptions.
- A trial receives the selected plan's AI usage allowance for the trial period. Extending the
  trial extends the grant expiry. Converting or changing plans revokes unspent plan AI usage
  before granting the new plan.
- A failed Paystack payment moves the subscription to `past_due` with `grace_ends_at` seven days
  later; repeated failures keep the first deadline and a late failure after cancellation does not
  resurrect the subscription. Reconciliation maps provider `attention` to the same seven-day
  grace deadline. During grace the snapshot keeps the paid plan's features, limits and meters;
  products must allow paid features while still enforcing available wallet funds, spend caps,
  seats and usage limits. Unpaid renewals never add credits and never extend the first deadline.
- After grace, the worker cancels the subscription and the snapshot reports `none`. A successful
  late payment during grace or after grace cancellation clears grace and restores access once,
  with at most one invoice and one allowance.
- Renewal success advances the period once and issues one invoice and one allowance. Duplicate and
  out-of-order deliveries are idempotent. Reconciliation recovers a missed renewal period once from
  the provider subscription period and issues the missing invoice and allowance.
- A scheduled downgrade to Free applies at period end without minting another starter grant. A
  scheduled downgrade to a lower paid plan keeps the old paid access through its earned period
  end, then falls back to Free while preserving the scheduled target and effective date. The
  target paid plan's access, allowance and invoice are created only after a fresh hosted checkout
  payment is verified for the matching target plan; the scheduled intent can still be canceled
  before or after the boundary. Paystack has no safe per-subscription in-place plan change API.
  Partial refunds reverse the original payment's credits proportionally from the cumulative
  refunded amount with exact integer rounding, revoke only its unused credits, preserve unrelated
  grants and paid access, mark the invoice `partially_refunded` or `refunded` when fully
  reversed, and issue linked immutable credit notes. Consumed shares record reconciliation issues
  instead of overdrawing or reversing other grants. A cumulative full refund of the subscription
  payment cancels the subscription and reverses its remaining grant; purchased credits survive
  renewal and partial refunds.
- Open disputes freeze only remaining credits funded by the disputed payment up to the disputed
  amount; unrelated credits, active reservations and paid access are preserved. Freeze and
  resolution are idempotent under stable provider dispute IDs and per-charge locks. Provider
  resolution (`charge.dispute.resolve`) or an audited operator action (`GET /admin/disputes`,
  `POST /admin/disputes/:id/resolve`) releases or finalizes the freeze; finalization reverses
  only the loss beyond refunds already applied, so refunds and disputes never deduct the same
  credits twice. Unclassified provider resolutions and unmatched events stay visible as
  reconciliation issues until an operator resolves them.

## Endpoints

Product-facing:

| Endpoint | Purpose |
| --- | --- |
| `POST /internal/accounts/ensure` | Create or resolve the billing account for a product tenant. |
| `GET` or `POST /internal/entitlements` | Return the signed entitlement snapshot. |
| `POST /internal/usage` | Record idempotent product usage and debit AI usage. |
| `GET /internal/usage` | Current-month meter totals and recent events. |
| `POST /internal/counts/reserve` | Atomically reserve whole count units against a published hard-limit meter for its current reset period. |
| `POST /internal/counts/commit` | Commit a pending count reservation once and write its usage event. |
| `POST /internal/counts/release` | Release a pending count reservation after a definitive failure. |
| `POST /internal/seats/admit` | Atomically admit or attach a distinct member/invite to a shared organization seat, enforcing `platform.limit.seats` per billing account. Accepts an optional monotonic outbox `revision` and ignores stale revisions. |
| `POST /internal/seats/release` | Release a product membership reference; the seat is released only when no active or pending membership remains for that holder. Accepts an optional monotonic outbox `revision`, records a tombstone for never-admitted references, and ignores stale revisions. |
| `GET /internal/seats` | Inspect the current shared seat limit, usage and active/pending memberships for a product tenant. |
| `GET /internal/plans?currency=ZAR` | Active public plans for the authenticated product, filtered by currency. |
| `GET /internal/plans/:planKey?currency=ZAR` | Current plan version and customer-visible entitlements. |
| `POST /internal/checkout` | Create a Paystack checkout using the account payer identity. |
| `POST /internal/checkout/:reference/verify` | Verify and activate a checkout. |
| `POST /internal/subscriptions/:id/cancel` | Disable renewal at Paystack and keep access to period end. |
| `POST /internal/subscriptions/:id/reactivate` | Re-enable renewal when Paystack still permits it. |
| `POST /internal/subscriptions/:id/manage-link` | Generate the official Paystack hosted subscription management link for a Paystack-backed subscription. No notification is emitted. |
| `GET /internal/account` | Account, links, subscriptions, invoices, open issues, and AI usage. |
| `GET /internal/invoices` | All invoices, including recurring invoices and linked credit notes. |
| `GET /internal/invoices/:id` | Immutable invoice detail including issuer, payer, address, tax identifiers, payment reference and linked credit notes. |
| `GET /internal/invoices/:id/pdf` | PDF download payload rendered from the stored invoice snapshot. |
| `POST /internal/invoices/:id/resend` | Queue an authorized, idempotent invoice receipt resend to the billing contact. |
| `GET /internal/credits` | AI usage balance and ledger. |

Product routes reuse these signed calls: Growth exposes `GET /api/billing/invoices/:id`,
`GET /api/billing/invoices/:id/pdf` and owner/admin-only `POST /api/billing/invoices/:id/resend`
through its existing organization membership session. The shared `BillingClient` also exposes
`invoice`, `invoicePdf` and `resendInvoice` for other products. Core also exposes
`GET /api/billing/console-summary` for the authenticated Console, aggregating product usage
meters from active product links, and owner/admin-only
`POST /api/billing/subscriptions/:id/manage-link` backed by the Billing manage-link endpoint.
Console checkout, verification, subscription changes and spend-cap writes require the verified
Core organization owner/admin role; ordinary members retain read and invoice PDF access.

Public webhook: `POST /webhooks/paystack` with the raw body and `x-paystack-signature`.
The service handles `charge.success`, `subscription.create`, `subscription.not_renew`,
`subscription.disable`, `invoice.payment_failed`, `refund.pending`, `refund.processed`,
`charge.dispute.create`, `charge.dispute.remind` and `charge.dispute.resolve`. Refund and
dispute effects deduplicate by stable provider refund/dispute identifiers, not only webhook
delivery keys. Event delivery is idempotent; failed or interrupted events are retried by the
worker. The development endpoint is `https://billing-dev.kasitek.co.za/webhooks/paystack`; the
live endpoint is recorded in the production rollout runbook.

Admin catalog endpoints:

- `GET /admin/notifications` lists pending, sent and failed customer notices for support.
- `POST /admin/notifications/:id/retry` resets a failed notice for worker retry and writes an audit
  record.
- `GET /admin/disputes` lists provider disputes with account/status filters and current frozen
  micro-USD; `POST /admin/disputes/:id/resolve` performs an audited `release` or `finalize`
  (optional `lossAmountMinor`) and is idempotent for the same outcome.

- `GET /admin/catalog`: offerings, capabilities, plans, versions, entitlements, access definitions.
- `POST /admin/products`, `POST /admin/capabilities`.
- `POST /admin/plans`, `GET /admin/plans/:planKey`.
- `POST /admin/plans/:planKey/versions`, `PUT /admin/plan-versions/:id`.
- `PUT /admin/plan-versions/:id/entitlements`.
- `POST /admin/plan-versions/:id/schedule`, `POST /admin/plan-versions/:id/publish`,
  `POST /admin/plan-versions/:id/retire`.
- `POST /admin/plans/:planKey/clone`.

Trial administration:

- `POST /admin/accounts/:id/subscriptions/assign` with `status: "trialing"` and `trialDays`.
- `POST /admin/accounts/:id/subscriptions/:subscriptionId/trial/extend`.
- `POST /admin/accounts/:id/subscriptions/:subscriptionId/trial/end`.

Account, grant, credit, assignment, invoice, reconciliation, audit, and metrics endpoints remain
available for support operations. Admin → Product billing exposes catalog and credit-pack editing,
provider price mappings, plan assignment/trial controls, account credit adjustments, invoice lookup
with linked credit notes, reconciliation issue resolution, dispute resolution, billing notice retry,
and the billing audit log. These routes use the shared admin authority: viewer/support roles can
read, while writes require `admin:write`; every operator mutation writes an audit record.

Webhook events are persisted before acknowledgement. Malformed payloads (including missing
subscription codes) are quarantined as `webhook_quarantined` reconciliation issues without an
infinite retry loop, and unmatched charges/subscription events create reconciliation issues for
operator review. Transient processing failures remain retryable by the worker.

## Product billing surfaces

- Growth shows plan pricing, AI usage, invoices, trial start, checkout, and renewal controls.
- Console shows real Core organization memberships, roles and invitations, billing plan
  comparison, checkout verification, top-ups, cancellation/recovery, spend caps, wallet split,
  product-grouped usage, invoice detail/PDF/resend, and hosted Paystack payment-method management.
  Unavailable sections show retryable errors; organization switches clear prior data.
- Growth exposes `GET /api/public/plans` for the public `/pricing` page. It returns only active,
  customer-visible catalog plans and does not require a workspace session.
- Nexus workspace billing shows the current plan, AI usage, plan prices, checkout, invoices, and
  open billing issues.
- Agency Billing remains read-only while its paid plan stays draft.

Agency plan changes and payment method updates are not self-serve in this release. Growth and
Console payment-method management uses the Paystack hosted subscription management link; no
custom card form is rendered. The `payment_method_updated` notification template remains
untriggered because no verified payment-method-update provider event is available (4.3 gap).

## Public catalog

Each product exposes `GET /api/public/plans` for its public pricing page. The endpoint:

- returns only active plans and active versions, filtered to ZAR;
- includes only customer-visible entitlements with a public `available` boolean derived from
  implementation status;
- omits Paystack plan codes, internal costs, tenant identifiers, internal status values and draft
  metadata;
- caches for 60 seconds at the browser and shared cache, with a 300-second stale window;
- returns an empty `configured: false` response rather than internal errors when billing is
  unavailable.

The canonical pricing hosts are `https://app.kasitek.co.za/pricing` for Growth and
`https://nexus.kasitek.co.za/pricing` for Nexus. The retired `https://agents.kasitek.co.za` host is
not a current pricing surface. The Labs `/pricing` page routes to the configured product pages and
contains no prices of its own.

## Live publication gate

Live catalog publication is the final release step. Test and live plan codes are never mixed in one
deployment. Before live publication, the release owner must approve live mode, the billing service
must run with the live Paystack key and public webhook URL, and the release record must contain the
live plan-code matrix and rollback steps. Publishing new versions retires the previous active
version for the same plan and currency; existing subscribers remain pinned to their purchased
versions.

## Sandbox verification

Historical entries below labeled Agents describe the retired standalone Agents product before its
retirement; billing retains the same `agents` product key for Nexus.

On 2026-11-08 the original Growth plans were published against Paystack test mode:

| Plan | Paystack sandbox plan code | Amount |
| --- | --- | --- |
| Growth Entry | `PLN_938zqbi735rutu0` | R350 |
| Growth Mid | `PLN_6j1bbb4kw4z3nnl` | R999 |
| Growth Scale | `PLN_x6m880cpcxqz8b8` | R1,999 |

A sandbox checkout for Growth Entry completed with reference
`ks_4e922fb59906439bb5458c6f6133e998`. The billing service:

- stored provider customer `CUS_01w89fb1nkod36j` on the billing account;
- activated `growth-entry` version 1 and canceled the account's free subscription;
- created paid invoice `KS-2026-000001` for ZAR 350.00;
- granted USD 5.00 (`5,000,000` micro-USD) of AI usage;
- returned an active entitlement snapshot with 3 seats, 1 channel and 500 campaign recipients.

A second sandbox check linked a Growth organization and an Agents organization through the same
owner identity and billing email. Agents Starter then completed for ZAR 499.00, producing invoice
`KS-2026-000002` and USD 10.00 of AI usage under the same billing account and Paystack customer.

On 2026-11-09 the catalog was repackaged into product-specific tiers. Historical sandbox plan codes from that period (before the unified catalog in Default plans):

| Plan | Paystack sandbox plan code | Amount |
| --- | --- | --- |
| Growth Starter | `PLN_0szdbuzvvglr0xi` | R350 |
| Growth | `PLN_6j1bbb4kw4z3nnl` | R999 |
| Growth Scale | `PLN_x6m880cpcxqz8b8` | R1,999 |
| Agents Starter | `PLN_fj6pj1fx6zldscu` | R350 |
| Agents Growth | `PLN_lgemcs47h9pxhdz` | R999 |
| Agents Scale | `PLN_1409yztz8quozkl` | R1,999 |
| Agents Reseller | `PLN_l11l4imajo7mgjj` | R4,999 |

The active sandbox versions are Growth Starter version 2, Growth version 2 and Scale version 2;
Agents Free version 3, Starter version 4, Growth version 3, Scale version 3 and Reseller version 3.
Existing subscribers remain pinned to earlier versions.

All seven paid tiers completed a sandbox checkout on 2026-11-09 and 2026-11-10. Each produced a
paid invoice with a 15% VAT split, an active subscription, the expected pinned plan version, the
expected AI credit grant and the expected entitlement limits. Invoices `KS-2026-000003` through
`KS-2026-000009` cover the seven tiers. Upgrade, downgrade, cancel-at-period-end, pinned legacy
subscribers and admin trial start/extend/end were also checked.

The webhook endpoint is `https://billing-dev.kasitek.co.za/webhooks/paystack`, routed through the
development Cloudflare tunnel to the billing service. A real Paystack `refund.pending` and
`refund.processed` event reached it; duplicate delivery, invalid signature, renewal, failed renewal,
grace expiry and dispute handling were verified. The production sequence is in
[`billing-production-rollout.md`](../runbooks/billing-production-rollout.md).

No live checkout has been recorded. Live publication is the final gate described above.

## Growth cutover

Growth has no legacy billing implementation or local billing tables. These variables are required
for customer billing:

```text
BILLING_SERVICE_URL=http://127.0.0.1:4500
BILLING_SERVICE_SECRET=<shared product authority secret>
BILLING_SNAPSHOT_SECRET=<shared snapshot secret>
BILLING_SERVICE_TIMEOUT_MS=3000
```

Without them, Growth billing routes return `503 service_unavailable`; they do not fall back to a
local provider. Growth records usage in `BillingUsageOutbox` and the worker forwards it to billing;
rows marked as count admissions commit their Billing count reservation rather than creating a
second usage event.
Growth no longer registers a Paystack webhook.

## Operating the service

```sh
pnpm install
pnpm build:shared
pnpm build:billing
BILLING_DATABASE_URL=... pnpm migrate:billing
BILLING_DATABASE_URL=... pnpm seed:billing
pnpm start:billing
pnpm start:billing-worker
```

The API and worker use the same build artifact. The worker holds a PostgreSQL advisory lock so
only one reconciliation loop runs per database. It retries failed webhooks, checks pending
checkouts, reconciles provider subscriptions, activates due scheduled plan versions, expires
credit grants, and transitions expired trials and grace periods. Agency usage outbox rows are drained by the Agency
`analytics-publisher` worker process and can also run under `billing-usage-worker`.

## Release record

| Field | Decision |
| --- | --- |
| Change | Central billing, Growth cutover, and dynamic plan catalog. |
| Owner | Platform engineering. |
| Risk | High: money, access, signed webhooks, subscription state, and catalog publication. |
| Affected surfaces | Growth billing routes and guards, central billing API/worker, Admin billing catalog and AI usage controls, Agents settings and admission, Agency billing and agent execution. |
| Migration | New `billing` schema, `002_dynamic_catalog.sql`, Growth billing cutover migration, Agents schema `135_billing_usage.sql`, Agency `20261108100000_billing_usage_outbox.sql`. |
| Rollout | Run the service in Paystack test mode, publish ZAR plans with real Paystack plan codes, verify checkout/webhook/renewal/refund/grace, then switch live keys. Publish new versions for catalog changes; do not mutate published versions. |
| Rollback | Disable checkout by retiring the affected plan versions. Restore the previous active version where a rollback is needed. Billing data remains in the service database. Removing product billing variables disables billing; it does not restore local billing. |
| Analytics and logs | Structured worker and request logs; no card data or full webhook payloads in logs. Usage forwarding failures remain in outboxes with retry state. |
| Documentation | This page, `services/billing/README.md`, `ARCHITECTURE.md`, and product billing support runbooks. |
| Validation | Billing typecheck/build and integration tests; Growth typecheck/build and 180 passing tests; Agents, Agency, Admin, Growth web, Agents web, and Agency web typecheck/build; fresh billing migrate and seed; boundary check; Paystack sandbox plans published and Growth Starter checkout completed with paid invoice, active subscription and USD 10.00 AI usage. |
| Open decisions | Live Paystack keys and a public webhook URL, a USD-capable provider, self-serve top-ups, Agents and Agency product guards for currently display-only limits, and custom-work invoice migration. |

### Invoice and notification package record

| Field | Decision |
| --- | --- |
| Change | Immutable invoice snapshots, snapshot PDF rendering, signed invoice lookup/download/resend, durable customer notification outbox and worker delivery. |
| Owner | Platform engineering (billing package 4.1, 4.3, 4.4). |
| Risk | Standard: financial document immutability, PII in billing email, and mail delivery retries; no commercial lifecycle rule changed. |
| Affected surfaces | Billing migration 012, Billing API/worker, Growth invoice routes, shared contracts/BillingClient, sandbox env example. Console UI (4.2) remains later work. |
| Migration | `012_invoice_snapshots_and_notifications.sql` adds invoice snapshots, immutable triggers and `billing.notifications`; backfills existing invoices once. `015_notification_delivery_lease.sql` adds the worker claim lease columns and index. Additive and non-destructive. |
| Rollout | Apply migration with normal Billing release, configure issuer fields and `BILLING_APP_URL`, keep sandbox mail on the local bridge, and verify one receipt in Mailpit. |
| Rollback | Stop worker notice delivery by removing mail configuration; invoice snapshots remain readable. Reverting triggers/columns requires a forward migration; do not drop historical snapshots. |
| Analytics | Not applicable; no analytics event contract added. |
| Logs | Structured worker counts only; notice failures store bounded error codes (`mail_http_*`, `mail_timeout`, `mail_request_failed`) and never log message bodies, recipients or secrets. |
| Documentation | This page, `services/billing/README.md`, `billing-support.md`, feature map, sandbox env example and sandbox operations README. |
| Validation | Billing typecheck, Billing PostgreSQL suite including concurrent claim, acceptance-before-ack idempotency, crashed lease recovery, terminal failure visibility and downgrade undo notices; Growth full route authorization test; local capture bridge dedup tests; internal-docs verification; real local Mailpit delivery evidence. |
| Open limitations | Payment-method update has a template but no legitimate provider event or hosted self-serve flow to trigger it; invoice links point to the authenticated billing surface without embedding tokens; SMTP acceptance is not confirmed delivery; universal exactly-once mail requires a provider honoring `Idempotency-Key`; Console invoice UI and browser journey remain 4.2/7.5. |

### Refund, dispute and credit-note package record

| Field | Decision |
| --- | --- |
| Change | Owner-approved partial refund proportional credit reversal, dispute-scoped credit freeze, audited operator resolution and immutable invoice-linked credit notes (billing package 3.7/4.2). |
| Owner | Platform engineering (billing). |
| Risk | High: financial reversal, dispute deduction, concurrent wallet mutations and immutable financial documents. |
| Affected surfaces | Billing API/webhook/worker, `billing.credit_grants`/`frozen` summaries, shared contracts and signed invoice responses; Console can consume `creditNotes` additively later. |
| API/schema/migration | `017_refund_dispute_credit_notes.sql` adds grant `frozen`/`reversed`, `payment_adjustments`, `payment_disputes`, `payment_dispute_freezes`, `credit_notes` and immutable-note trigger. Additive forward migration; no existing invoice rows are rewritten. |
| Feature flag or rollout | No flag; provider events apply only after signed webhook verification. Operator resolution is available through `GET /admin/disputes` and `POST /admin/disputes/:id/resolve` for unresolved or ambiguous outcomes. |
| Analytics events and success metrics | Not applicable; reconciliation issues and structured request logs expose shortfalls and failures. |
| Logs, metrics, dashboards, and alerts | Existing reconciliation issues (`*_refund_consumed_credits`, `*_dispute_consumed_credits`, `dispute_resolution_ambiguous`, `dispute_resolution_conflict`, `refund_exceeds_charge`) and audit records for operator resolution; no new dashboard or alert added. |
| User, API, internal, and operational documentation | This document and `services/billing/README.md`; invoice responses expose linked `creditNotes` through the existing signed invoice APIs. |
| Validation evidence | Focused Billing API/PostgreSQL suite `services/billing/tests/refunds-disputes.test.ts` with Node 24 on a fresh disposable database; existing Billing regression suites, typecheck and internal-doc verification recorded in the handoff. |
| Rollback or disable plan | Reverting code while leaving additive migration tables/columns in place keeps existing invoices readable; frozen grants only change behavior after a dispute webhook, and operator resolution can release freezes. Remove webhook subscription to stop provider effects. |
| Post-release review date | 2027-02-01. |
| Open limitations | Paystack test-mode hosted refund/dispute deliveries and Console credit-note rendering remain integration work (7.4/4.2); automatic provider dispute polling is not added, so unmatched or ambiguous provider resolutions require audited operator action. Pre-migration partial refunds without persisted refund IDs/amounts cannot be backfilled automatically and need operator reconciliation if encountered. |
