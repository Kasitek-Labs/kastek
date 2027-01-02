# Subscription catalog and enforcement matrix

Snapshot: 2027-01-01, updated by the focused 1.6/3.1/5.9 catalog audit from current
source, `services/billing/src/seed-main.ts`, migrations `016` and `020`, and focused
API/PostgreSQL tests. This is a sidecar record; it is not part of the live
documentation navigation. Do not treat a capability marked `implemented` in the
Billing capability table as proof of product enforcement; the actual behavior
and gaps are listed below.

## Owner policy decisions (2026-01-01 / 2027-01-01)

- Remote and local Ripple voice transcription is included in the subscription
  and does not charge the AI wallet. Ripple caption generation managed AI remains
  wallet-funded; the caption owner implements the matching config/docs.
- Wallet-funded managed AI uses a **15% markup (1500 bps)** across products.
  This overrides older Ripple zero-markup documentation.
- BYOK is exempt from the AI wallet markup/charge.
- **Nexus unavailable rollout decision (2027-01-01):** human shared-inbox handoff
  (`agents.feature.handoff`), inbox assignment (`agents.feature.assignment`),
  inbox analytics (`agents.feature.analytics`) and website crawl-page allowances
  (`limit.crawl_pages`) are unavailable this rollout. Their capability rows are
  `product_pending` and customer-hidden; migration `020` rolls active plan
  versions forward without them while preserving historical plan versions, price
  codes, pinned subscriptions and invoice snapshots. No missing product APIs are
  invented. `agents.feature.manage`, managed web search, branding and agent/channel
  limits remain offered.
- **Vessel unavailable rollout decision:** bulk client templates and monthly
  agent commands are unavailable; marked `product_pending` and customer-hidden,
  rolled off current offers by migration `016` with historical plans/invoices
  preserved. Read-only agent listing remains offered and uncharged.
- Genuinely unresolved commercial policy is listed under "Unresolved policy" and
  must be decided by the owner before charging under it.

## Published catalog

Published seed defaults are monthly, currency `ZAR`, `tax_inclusive=false`,
`tax_rate_bps=0`. The three paid plans are published as active versions through
Admin/apply-plans; fresh seed-only databases keep paid plans as drafts until
published. Current offer versions exclude the unavailable Vessel and Nexus keys
above.

| Plan key | Name | Monthly ZAR (minor) | Included AI credit (micro-USD) | Seats | Credit top-ups |
| --- | --- | ---: | ---: | ---: | --- |
| `kasitek-free` | Free | R0.00 (0) | $1.00 (1,000,000) | 1 | No |
| `kasitek-starter` | Starter | R499.00 (49,900) | $10.00 (10,000,000) | 3 | Yes |
| `kasitek-pro` | Pro | R1,299.00 (129,900) | $25.00 (25,000,000) | 10 | Yes |
| `kasitek-scale` | Scale | R3,999.00 (399,900) | $75.00 (75,000,000) | 25 | Yes |

The Free starter credit is a one-time `PROMOTION` grant per billing account
(`starter:kasitek:<accountId>`), bounded by the daily promo ceiling. Paid plan
credits are `PLAN` grants for the current period.

### Credit packs (product `kasitek`, ZAR, non-expiring)

| Pack key | Price ZAR (minor) | Credit value micro-USD | Expiry |
| --- | ---: | ---: | --- |
| `kasitek-credits-10usd` | R249.00 (24,900) | $10.00 (10,000,000) | None |
| `kasitek-credits-25usd` | R599.00 (59,900) | $25.00 (25,000,000) | None |
| `kasitek-credits-50usd` | R1,149.00 (114,900) | $50.00 (50,000,000) | None |
| `kasitek-credits-100usd` | R2,199.00 (219,900) | $100.00 (100,000,000) | None |

Tax policy: these seeded/sandbox versions have 0 bps tax. The owner decision
keeps 0% tax for current offers; older internal 15% VAT wording is superseded for
current offers and historical invoice snapshots remain preserved.

### Public and in-product price projections

The canonical Growth public `/pricing` route reads `GET /api/public/plans`, which
returns only active/customer-visible catalog plan versions and derives
`grossAmountMinor` from the published version. Static price tables in the
internal architecture/runbook docs were compared with the seed and match the
current amounts above (Starter 49,900; Pro 129,900; Scale 399,900; packs
24,900/59,900/114,900/219,900). No new pricing was introduced. The shared
dashboard `/growth/pricing` route is the explicitly labelled demo-price component
for the demo host; it is not the published catalog page. The Console sample-data
demo was updated to remove the unavailable Vessel and Nexus offers.

## Feature capability matrix

Legend: F = Free, S = Starter, P = Pro, Sc = Scale. All listed features are
`true` for the plans shown unless marked `—`.

| Capability key | Product | F | S | P | Sc | Current verified enforcement, gaps and unresolved policy |
| --- | --- | --- | --- | --- | --- | --- |
| `platform.feature.byok` | platform | ✓ | ✓ | ✓ | ✓ | **Display-only declaration** (`implementationStatus=display_only`). No code reads this key as a paid gate; provider-connection/BYOK boundaries enforce zero wallet debit and explicit self-hosted BYOK remains supported. Unresolved policy: internal copy says customer provider keys require a paid plan while the shared declaration is true on Free; confirm whether the declaration should be enforced or the copy corrected. |
| `platform.feature.managed_models` | platform | ✓ | ✓ | ✓ | ✓ | **Display-only declaration**. Nexus paid/free-credit model admission uses its own paid-plan/access and wallet rules; other products keep their managed-model/wallet boundaries. Unresolved policy: whether an Admin MANUAL false override should centrally disable managed-model routes in every product; no mechanical guards were added without a product decision. |
| `platform.feature.credit_topups` | platform | — | ✓ | ✓ | ✓ | Enforced in central Billing `createCreditPackCheckout` before inserting a new checkout or calling the provider. Account value must be strict boolean `true` (false/missing/0/null deny) with active, trialing or paid-grace access; scoped MANUAL account grants enable one account; a MANUAL false grant revokes a paid plan value. Existing initialized checkout replay and authentic fulfillment continue after a plan change. Billing signed snapshots expose `effectiveFeatures` (pinned plan + grants/overrides + active/trial/grace access); Core and Agency console-summary responses forward it and Console gates `Buy credits` from that field without a published plan-list lookup. |
| `feature.inbox.access` | growth | ✓ | ✓ | ✓ | ✓ | Enforced on direct unified inbox routes (`routes/inbox.ts`) and WhatsApp inbox routes (`routes/whatsapp-inbox.ts`) with method-aware `requireCapability`; GET/HEAD reads stay available during `read_only`, while POST/PATCH/PUT/DELETE mutations are denied. Provider webhooks remain unauthenticated signature checks. Free keeps the capability, MANUAL false or `access=none` denies access. |
| `feature.contacts.access` | growth | ✓ | ✓ | ✓ | ✓ | Enforced on customer detail (`routes/customers.ts`, read) and WhatsApp contact list/update/export/import/list-management routes (`routes/whatsapp.ts`, method-aware). GET/HEAD reads stay available during `read_only`, while contact mutations are denied; import/list management also retains the existing `feature.campaigns.manage` requirement. Free keeps the capability, MANUAL false or `access=none` denies access. |
| `feature.bookings.access` | growth | ✓ | ✓ | ✓ | ✓ | Enforced on all booking and booking-service routes (`routes/bookings.ts`) with `requireCapability`; Free keeps the capability, while MANUAL false, `read_only` (write capability) or `access=none` denies. |
| `feature.templates.manage` | growth | ✓ | ✓ | ✓ | ✓ | Enforced on WhatsApp template list create and connection sync (`routes/whatsapp.ts`). Blocked sync returns 403 before any provider call. Free keeps the capability; MANUAL false or `access=none` denies. |
| `feature.campaigns.manage` | growth | — | ✓ | ✓ | ✓ | Enforced on WhatsApp campaign list/preflight/create/get/patch/delete routes (`routes/whatsapp.ts`). Marketing Phase 5 planning campaigns are a separate content-planning surface and keep `feature.content.manage`/`publish`; no cross-surface mismatch remains in code. |
| `feature.campaigns.send` | growth | — | ✓ | ✓ | ✓ | Enforced on WhatsApp launch and resume/retry-failed/send-more routes and rechecked with a fresh snapshot in the recipient worker before provider calls/count admission. |
| `feature.content.manage` | growth | — | ✓ | ✓ | ✓ | Enforced on social, marketing writes, social OAuth and caption-assist routes; marketing reads remain available to limited/read-only plans while writes are denied. |
| `feature.content.publish` | growth | — | ✓ | ✓ | ✓ | Enforced on social publish, marketing manage/approve/schedule/lifecycle/dispatch actions, delegation and the social publishing worker's fresh-snapshot recheck. Marketing occurrence dispatch now reserves/records `social_publishes` through the existing Billing count API and releases an unused pending hold when dispatch has no provider effect. |
| `feature.analytics.view` | growth | — | ✓ | ✓ | ✓ | Enforced on plan-required `/api/analytics/query` reports after input parsing and before the Analytics gateway; the overview summary remains intentionally free. Connection analytics capability maps to it. |
| `feature.agents.manage` | growth | — | ✓ | ✓ | ✓ | Used by the connection capability catalog (`AGENT_CHANNEL`/`AGENT_EMAIL`) and legacy action-catalog fixture; no current Growth workspace-agent execution route exists because Agent Server owns runtime execution. Unresolved product ownership: decide whether this Growth offer remains separate from Nexus. |
| `agents.feature.manage` | agents | ✓ | ✓ | ✓ | ✓ | Enforced by Agent Server managed entitlements on agent/channel/draft writes, direct session/message routes, public widget config/session/message routes, workflow creation/tick/worker steps, connected-channel inbound/outbound delivery and the central `LocalRunExecutor` gate; Cloud returns the signed Billing snapshot. `read_only`/`none` deny; `grace` keeps paid features with limits enforced. |
| `agents.feature.handoff` | agents | — | — | — | — | **Unavailable this rollout (owner decision 2027-01-01).** No human shared-inbox handoff API exists; `product_pending`, customer-hidden, omitted from current active offers by migration `020`. Historical plan versions/pinned subscriptions/invoices preserved. |
| `agents.feature.assignment` | agents | — | — | — | — | **Unavailable this rollout.** No inbox assignment API exists; `product_pending`, customer-hidden, migration `020`. |
| `agents.feature.analytics` | agents | — | — | — | — | **Unavailable this rollout.** No inbox analytics API exists; `product_pending`, customer-hidden, migration `020`. |
| `agents.feature.branding` | agents | — | — | ✓ | ✓ | Enforced on website channel create/update when `appearance.showBranding=false` requires the feature (403 otherwise); public widget config projects the default badge after downgrade and restores the stored setting after upgrade. |
| `agents.feature.web_search` | agents | — | ✓ | ✓ | ✓ | Enforced in Cloud search via `canUseManagedWebSearch`: requires paid/trialing/grace access and features true; expired/read-only/none deny. Monthly limit uses the catalog key and atomic Billing count admission. |
| `agency.feature.agents` | agency | ✓ | ✓ | ✓ | ✓ | Enforced on Vessel read-only `/api/agents` listing routes via the signed snapshot; no agent command execution route exists and listing is uncharged. |
| `agency.feature.client_portal` | agency | ✓ | ✓ | ✓ | ✓ | Enforced on Vessel client creation/invites, client auth invite/accept/login/me and `/api/client/*` portal routes; portal users are excluded from seats and cannot access tenant billing. |
| `agency.feature.white_label` | agency | — | — | ✓ | ✓ | Enforced on partner branding update (`PATCH /api/partner/businesses/:id/branding`); lower plans receive 403 without mutating branding. |
| `agency.feature.bulk_templates` | agency | — | — | — | — | **Unavailable this rollout.** `product_pending`, `visible_to_customer=false`, omitted from current active offers by migration `016`; historical plan versions/invoices preserved. No template API exists. |
| `feature.spectra.access` | spectra | ✓ | ✓ | ✓ | ✓ | Enforced by Core `spectraEntitlementFromSnapshot` (active/trialing/grace with explicit feature true; `read_only`/`none` deny) and fail-closed Spectra organisation parsing. Managed grader rechecks current snapshot with force fresh before provider work. |

## Limit capability matrix

| Capability key | Product | F | S | P | Sc | Reset | Current verified enforcement, gaps and unresolved policy |
| --- | --- | ---: | ---: | ---: | ---: | --- | --- |
| `platform.limit.seats` | platform | 1 | 3 | 10 | 25 | none | Central Billing seat admission (`billing.seat_holders`/`seat_memberships`) counts distinct active/pending holders per billing account, serializes last-slot admission, dedupes the same verified member across Growth/Vessel/Spectra, excludes Vessel portal users, and uses durable local seat outboxes with retry/compensation/invitation release. Grace keeps paid cap; downgrade preserves existing members. Core-derived Nexus/Spectra members use Core/Growth admission; standalone/self-hosted stay independent; managed Nexus without supported member routes fails closed until canonical linkage. |
| `limit.connected_channels` | growth | 1 | 2 | 5 | 15 | none | Growth counts `CONNECTED` external connections against the Billing snapshot limit under the org-scoped PostgreSQL advisory lock. Manual social create/reconnect, external status restore, WhatsApp connect/embedded signup and social/email OAuth callbacks admit atomically; provider-I/O paths reserve a pending `ConnectionCapacityAdmission` before unnecessary provider calls, consume it only with source+projection in one transaction, and release it on provider/local failure. Reconnecting an existing connected row does not double-count; no local counter replaces the Billing snapshot limit. |
| `limit.campaign_recipients` | growth | 0 | 1,000 | 5,000 | 25,000 | monthly | Growth WhatsApp campaign recipient worker reserves one Billing count unit before provider I/O, commits the usage intent with local send state in one transaction, and releases a failed reservation; 0 denies any positive count. |
| `limit.social_publishes` | growth | 0 | 50 | 200 | 750 | monthly | Growth social publishing and marketing occurrence dispatch reserve/record `social_publishes` through Billing count APIs; 0 denies. Provider-confirmed publication state and usage intent commit together and ambiguity is retained without blind retry. |
| `limit.agent_deployments` | growth | — | — | — | — | monthly | **Display-only declaration** (`implementationStatus=display_only`; minted entitlement metadata `display_only`). No supported Growth deployment caller or route exists; the catalog no longer claims an enforced hard limit. Unresolved product decision: implement a deployment operation or retire the declaration. |
| `limit.public_api_requests` | growth | 1,000 | 10,000 | 50,000 | 250,000 | monthly | Growth public API `beginRequest` checks Billing meter availability and writes one usage event via the durable outbox per accepted request; count totals live only in Billing usage events. |
| `limit.agent_count` | agents | 1 | 3 | 10 | 25 | none | Enforced atomically on `POST /v1/agents`, `POST /v1/workspace/agents` and integration-package agent creation: tenant transaction advisory lock + count against signed `limit.agent_count`; 403 `BILLING_LIMIT_REACHED`; one winner under real-PG contention; upgrade restores. |
| `limit.agent_channels` | agents | 1 | 2 | 5 | 10 | none | Enforced atomically on website/messaging channel creation, WhatsApp embedded signup and Meta OAuth asset selection: preflight before provider side effects then tenant lock + count inside insert transaction against signed `limit.agent_channels`; 403 `BILLING_LIMIT_REACHED`. |
| `limit.crawl_pages` | agents | — | — | — | — | monthly | **Unavailable this rollout (owner decision 2027-01-01).** No crawler/crawl admission route exists; `product_pending`, customer-hidden, omitted from current active offers by migration `020`. |
| `limit.web_search_monthly` | agents | 0 | 250 | 1,000 | 3,000 | monthly | Cloud reads exact catalog key with explicit `null` unlimited, `0` deny and `used >= limit` denial, then atomically reserves one Billing count unit with durable release/commit recovery; Billing search meter displays the same limit key. |
| `limit.agency_workspaces` | agency | 1 | 2 | 5 | 20 | none | Enforced in `assertAgencyWorkspaceLimit` when Agency billing enforcement is configured; partner business creation calls it. Standalone/self-hosted disabled configuration stays explicit. Staff seats use shared Billing admission and portal users are excluded. |
| `limit.agency_agent_commands` | agency | — | — | — | — | monthly | **Unavailable this rollout.** `product_pending`, customer-hidden, migration `016`. No command execution route exists; read-only listing remains uncharged. |
| `limit.spectra.max_cases_per_run` | spectra | 25 | 100 | 250 | 500 | none | Core maps the catalog key into workspace limits; Spectra store enforces on run/suite creation. |
| `limit.spectra.max_concurrent_runs` | spectra | 1 | 4 | 8 | 16 | none | Mapped and enforced in Spectra store active-run admission. |
| `limit.spectra.max_runs_per_day` | spectra | 20 | 250 | 1,000 | 2,500 | daily | Mapped and enforced in Spectra store `runsToday` admission. |
| `limit.spectra.max_cost_usd` | spectra | 1 | 5 | 15 | 25 | none | Mapped to workspace limits and published as a per-run ceiling, not a workspace lifetime cap. Spectra run admission rejects zero ceiling for non-free targets; managed helper admission checks run budget (settled wallet + active holds + external target cost without double counting managed targets); non-managed worker breaker checks reported run cost. Managed grader is the production managed caller; no production managed target caller exists and unresolved providers fail closed. |

## Meter and wallet matrix

| Meter key | Product | Credit cost per unit | Current settlement and gaps |
| --- | --- | ---: | --- |
| `agent_ai_cost` | agents | 1 micro-USD per micro-USD | Cloud inference reserves/settles wallet for free-credit/paid tiers with default 15% markup; free/zero-cost calls use free provider key without wallet; durable settlement intents and worker replay recover lost acks without repeating provider work; permanent/stale failures become reconciliation-required; BYOK/customer-funded paths incur zero wallet debit. |
| `agent_web_search_cost` | agents | 1 micro-USD per micro-USD | Cloud search reserves marked-up base cost and settles measured usage with durable settlement/count intent recovery; failure releases held reservations; no double usage event after count commit. |
| `agent_tokens` | agents | 0 | Analytics meter; durable usage/accounting is recorded with managed operations; pricing is zero. |
| `web_search` | agents | 0 | Cloud search records one count/usage through Billing count admission/usage flow after settlement; count and credit recovery are independent. |
| `growth_ai_cost` | growth | 1 micro-USD per micro-USD | Ripple managed caption generation uses Billing reservations and this meter with 15% markup once and durable recovery; BYOK/fixture/local calls make no wallet charge. No current Agent Server settled-usage consumer was found under this meter. |
| `growth_agent_tokens` | growth | 0 | Defined analytics meter; no current Agent Server usage-feed writer was verified. |
| `campaign_recipients` | growth | 0 | Usage intent committed atomically with accepted campaign recipient sends through Billing count API. |
| `social_publishes` | growth | 0 | Usage intent committed atomically with confirmed social publication/marketing dispatch through Billing count API. |
| `agent_deployments` | growth | 0 | **Display-only declaration**; no writer/caller exists (migration `019`/seed status display-only). |
| `public_api_requests` | growth | 0 | Usage event per public API request via durable outbox; count limit uses Billing snapshot. |
| `agency_agent_commands` | agency | 0 | **Unavailable this rollout** (`product_pending`, hidden, migration `016`); no current offer exposes the meter. |
| `spectra_ai_cost` | spectra | 1 micro-USD per micro-USD | Managed helper/grader operations reserve/settle at default 15% markup once with separate target/grader references; fixture/external/BYOK/Cloud-settled Nexus paths make no Spectra wallet call. Provider results persist with run/grader/model/request binding and original pricing; replay promotes original in-flight operation and settles without provider repeat; missing/invalid/over-bound/cost-mismatch/ambiguous outcomes become reconciliation-required with hold retained and no fabricated debit. |

## Policy matrix

| Policy | Current verified code/contract behavior | Status / unresolved policy |
| --- | --- | --- |
| Zero vs unlimited | Growth/Agency resource limits use `null`/missing as unlimited and `0` as deny any positive use; Growth meters use `0` as deny positive use; Cloud search treats `null` as unlimited and `0` as no allowance; Spectra store admission rejects zero ceiling for non-free targets. | Standardized for current enforced paths; no new policy invented. |
| Trial eligibility | `trialEligibility` examines `kasitek` subscriptions for the billing account: active trial -> `trial_active`, prior trial -> `trial_used`, paid provider subscription -> `already_subscribed`; one trial per account/platform. `startTrial` serializes on account lifecycle lock and assigns `config.trialPlanKey`. | Current config reads singular `BILLING_TRIAL_PLAN_KEY` (sandbox `kasitek-pro`, 14 days); older plural key is not read. Verified in lifecycle/sandbox checks. |
| Grace | `invoice_payment_failed` sets `past_due` with seven-day `grace_ends_at`; repeated failures preserve original deadline; worker expires grace after deadline. Growth/Nexus/Spectra/Agency keep paid features in grace while credits/caps/usage/resource limits remain enforced; `read_only` denies write capabilities/paid features except explicitly free reads; `none` denies access. | Current grace behavior verified across Billing, Growth worker/Direct routes, Nexus Cloud/search, Spectra grader and Agency routes. Hardcoded seven days is the approved rollout policy; changing it requires an owner decision. |
| Effective dates | Plan versions use `effective_from`/`effective_to`; worker activates due scheduled versions; scheduled downgrade applies at `current_period_end`; cancel-at-period-end remains active until effective end and resubscribe/fresh checkout rules prevent duplicate active renewals. | Hosted provider confirmation remains 7.4; no new rule invented. |
| Credit expiry | Plan `PLAN` grants expire at period end; trial grants expire at trial end; packs `PURCHASE` non-expiring; Free `PROMOTION` one-time grant has no end date. Worker zeroes remaining expired grants and writes expiry ledger; debits drain `PROMOTION`, `TRIAL`, `PLAN`, `PURCHASE` then expiry order. | Current behavior covered by lifecycle/wallet tests. |
| Refund / dispute | Full subscription refund marks invoice refunded, cancels subscription immediately, revokes unspent plan credits; full pack refund revokes unspent purchase credits and records consumed-credit issue; partial refund reverses credits proportionally against original payment grant and preserves unrelated grants; disputes freeze disputed credits and require idempotent resolution; credit notes preserve original history. | Owner-approved partial/dispute policy implemented and tested; no proration/credit-note expansion invented. |
| Transcription | Owner decision: remote/local Ripple voice transcription included in subscription, no AI-wallet charge; current Ripple transcription path uses configured remote/local backend without wallet reservation; caption generation managed AI remains wallet-funded with 15% markup. | Verify implementation/tests in 5.4; caption owner config/docs aligned; no separate speech price/quota. |
| Managed AI markup / BYOK | Wallet-funded managed AI 15% markup (1500 bps) across Growth captions, Nexus inference/search and Spectra managed grader/helpers; markup applied once and original pricing basis recovered on replay; BYOK/customer-funded/fixture/external paths make zero wallet debit. | Current code verified; central `platform.feature.byok` remains display-only declaration. |
| Tax | Seeded/sandbox plan and pack versions: `tax_rate_bps=0`, `tax_inclusive=false`. Generic tax calculation remains supported and historical invoice snapshots preserved. | Owner decision keeps 0% tax for current offers; older 15% VAT wording superseded. |
| Spend caps | `billing.spend_caps` supports per-account/product/workspace monthly micro-USD caps enforced in credit reservation/settlement; Console/Agency surfaces exist. | Current wallet-funded operations pass workspace attribution and enforce caps; non-credit meters are not spend-capped by credits (by design). |
| Seats / Vessel portal | Central Billing serializes shared seat admission per billing account, dedupes same verified member across Growth/Vessel/Spectra, counts pending invites, releases final membership with durable outbox/retry/compensation, preserves paid cap in grace and existing members on downgrade, excludes Vessel portal users. Managed Nexus without supported member routes fails closed until canonical linkage. Vessel white-label/client-portal/read-only-agent flags enforced; bulk templates/commands hidden and rolled off current offers by migration `016`. | Package 2.6/2.7/5.8 implementation complete; migration 016 evidence below. |
| Public pricing / catalog offers | Growth `/pricing` reads `/api/public/plans` active customer-visible catalog versions; unavailable Vessel/Nexus capabilities have `product_pending` + hidden rows and are absent from active offers via migrations 016/020; historical plan versions/pinned subscriptions/invoices untouched; Console demo removes unavailable offers; static internal price tables match seed amounts. | Current amounts verified; no new pricing. Dashboard demo pricing remains explicitly demo-only sample data. |

## Verified test map — one actual test per distinct sold capability

| Capability / policy | Actual test file and test |
| --- | --- |
| `platform.feature.byok`, `platform.feature.managed_models`, `limit.agent_deployments`, `agent_deployments` declaration status | `services/billing/tests/nexus-catalog.test.ts` — "shared platform declarations and Growth agent deployments are marked display_only without changing offers" |
| `platform.feature.credit_topups` (including MANUAL false revocation before provider I/O) | `services/billing/tests/catalog-checkout-webhooks-admin.test.ts` — "credit-pack admission enforces current catalog entitlement, paid grace, and fulfills paid checkouts after later plan changes" |
| `feature.inbox.access` | `products/growth/api/tests/catalog-enforcement.test.ts` — "current feature capability routes deny false, blocked or overridden snapshots and restore after refresh" |
| `feature.contacts.access` | `products/growth/api/tests/catalog-enforcement.test.ts` — same actual API test (customer detail + WhatsApp contacts deny/restore) |
| `feature.bookings.access` | `products/growth/api/tests/catalog-enforcement.test.ts` — same actual API test (all booking routes deny, service list restore) |
| `feature.templates.manage` | `products/growth/api/tests/catalog-enforcement.test.ts` — same actual API test (list/create/sync deny, blocked sync provider 0, list restore) |
| `feature.campaigns.manage` | `products/growth/api/tests/catalog-enforcement.test.ts` — same actual API test (campaign list/preflight deny/restore) |
| `feature.campaigns.send` | `products/growth/api/tests/catalog-enforcement.test.ts` — same actual API test (resume deny/provider 0/restore) plus `products/growth/api/tests/whatsapp.test.ts` recipient count reservation |
| `feature.content.manage` | `products/growth/api/tests/marketing-phase5.test.ts` — "Phase 5 marketing API persists..." (limited plan write denied, owner allowed) |
| `feature.content.publish` | `products/growth/api/tests/social-publish-billing.test.ts` — "scheduled worker rechecks current plan capability and grace policy before provider calls"; `marketing-phase5.test.ts` dispatch/meter checks |
| `feature.analytics.view` | `products/growth/api/tests/catalog-enforcement.test.ts` — same actual API test (plan report denied before Analytics gateway, restore) |
| `feature.agents.manage` | No current Growth execution route/caller; connection capability mapping verified in source and `services/billing/tests/nexus-catalog.test.ts` preserves the Growth offer; product ownership unresolved. |
| `agents.feature.manage` | `agents/test/managed-entitlements.test.ts` — "Nexus managed entitlements" direct/widget/channel/workflow/executor denial/restore tests; `products/cloud/api/tests/managed-entitlements.integration.test.ts` paired Cloud/Agent/Billing real-PG downgrade/restore |
| `agents.feature.branding` | `agents/test/managed-entitlements.test.ts` — "enforces channel count atomically and honors branding feature denial and downgrade projection" |
| `agents.feature.web_search` | `products/cloud/api/tests/managed-billing.test.ts` — "managed web search enforces plans, reserves and settles credits and records usage" and grace/quota test |
| `agents.feature.handoff`, `agents.feature.assignment`, `agents.feature.analytics`, `limit.crawl_pages` unavailable | `services/billing/tests/nexus-catalog.test.ts` — seed omission + migration roll-forward/pinned-history/idempotency tests |
| `limit.agent_count`, `limit.agent_channels` | `agents/test/managed-entitlements.test.ts` — atomic PostgreSQL contention and recovery tests |
| `limit.web_search_monthly` + search count recovery | `products/cloud/api/tests/managed-billing.test.ts` — quota/key tests; `products/cloud/api/tests/settlement-recovery.test.ts` — "search settlement and count events recover independently after outages and ack loss" and quota denial |
| `platform.limit.seats` | `services/billing/tests/seats.test.ts`; `products/growth/api/tests/seat-admission.test.ts`; `products/agency/api/tests/billing-seats-features.test.ts`; `products/spectra/api/tests/membership-policy.test.ts` |
| `limit.connected_channels` | `products/growth/api/tests/billing-guards.test.ts` — helper limit/read-only guards; `products/growth/api/tests/connection-capacity.test.ts` — real PostgreSQL synchronized TikTok OAuth callbacks (last-slot winner 1, loser denied before provider exchange), reconnect without double count, provider/local transaction failure release and retry, manual social create/reconnect, external status restore, WhatsApp connect pre-provider denial/reconnect/provider retry; `products/growth/api/tests/catalog-enforcement.test.ts` — read-only inbox/contacts GET allowed, POST/PATCH denied, grace writes allowed, restore |
| `limit.campaign_recipients` | `products/growth/api/tests/whatsapp.test.ts` — isolated WhatsApp campaign lifecycle/count reservation test |
| `limit.social_publishes` | `products/growth/api/tests/social-publish-billing.test.ts` — worker recheck/settlement tests; `marketing-phase5.test.ts` over-limit dispatch denial |
| `limit.public_api_requests` | `products/growth/api/tests/public-api.test.ts` — isolated PostgreSQL keys/distributed rate accounting |
| `agency.feature.agents`, `agency.feature.client_portal`, `agency.feature.white_label`, `limit.agency_workspaces` | `products/agency/api/tests/billing-seats-features.test.ts` — white-label/client-portal/read-only listing route denial tests; `limits` route tests in same file |
| `agency.feature.bulk_templates`, `limit.agency_agent_commands` unavailable | `services/billing/tests/vessel-catalog.test.ts` — seed pending/hidden + migration 016 roll-forward/price-code preservation |
| `feature.spectra.access` and Spectra limits | `products/growth/api/tests/identity-organisations.test.ts` — snapshot grant/grace/read-only/limits mapping; `products/spectra/api/tests/managed-grader.test.ts`; `products/spectra/api/tests/billing-settlement.test.ts` limits/budget tests |
| `agent_ai_cost`, `agent_web_search_cost` settlement recovery | `products/cloud/api/tests/settlement-recovery.test.ts` — inference/search outage, ack loss, durable release/commit tests; `products/cloud/api/tests/managed-billing.test.ts` |
| `growth_ai_cost` / transcription policy | `products/growth/api/tests/caption-billing.test.ts` — pricing, reservation/recovery, BYOK/transcription no-charge tests |
| `spectra_ai_cost` | `products/spectra/api/tests/billing-settlement.test.ts`; `products/spectra/api/tests/billing-charge-postgres.test.ts`; `products/spectra/api/tests/managed-grader.postgres.test.ts` |

## Unresolved policy / product scope (do not invent rules)

- `platform.feature.byok` / `managed_models` are declaration-only shared flags;
  decide whether paid-plan BYOK copy or central Admin revocation semantics should
  change. No mechanical guards were added.
- `limit.agent_deployments` / `agent_deployments` have no supported caller;
  decide whether to implement a deployment operation or retire the declaration.
- `feature.agents.manage` on Growth has no current execution route; decide its
  relationship to Nexus Agent Server ownership.
- Hosted Paystack test-mode delivery, closed-browser fulfillment, duplicate
  replay, refund and period-end cancellation were verified on 2027-01-01 (7.4
  accepted; genuine signed HTTPS webhooks captured). The 7.5 browser/provider
  journey was completed with real OpenRouter model, managed Spectra grader,
  BYOK exemption and real Nexus Agent Server target in Spectra. Managed search
  external verification remains pending owner credential: the earlier run used
  a keyless fetch-interceptor adapter masquerading as Exa (fixture only), and
  `sandbox.sh search-readiness` fails closed; see
  `search-provider-readiness.md` and `remaining-acceptance.md`. Provider
  fixtures still simulate publish/managed-search/other boundaries where keys are
  absent.
- Marketing Phase 5 planning campaigns remain on the content capability surface;
  WhatsApp messaging campaigns use `feature.campaigns.manage/send`.

## Sandbox and migration verification evidence

Verified with Node 24.22.3 (`/home/enoch/.nvm/versions/node/v24.22.3/bin`) and
PostgreSQL on `127.0.0.1:55432` using fresh dedicated databases only (no base
database dropped):

- Billing `services/billing/tests/nexus-catalog.test.ts` (3/3): seed marks
  Nexus handoff/assignment/inbox analytics/crawl `product_pending` + hidden and
  omits them from current offers; migration `020` rolls active offers to a new
  immutable version, preserves old plan entitlements/crawl value, paystack plan
  code and provider price mapping, preserves pinned subscription and invoice
  snapshot, and is idempotent on re-execution; platform BYOK/managed-model and
  Growth deployment declarations are `display_only`.
- Growth `catalog-enforcement.test.ts`: actual read-only inbox/contacts GET
  allowed, POST/PATCH denied, grace writes allowed, active restore verified.
- Growth `connection-capacity.test.ts`: real PostgreSQL synchronized actual
  TikTok OAuth callbacks admit one last-slot winner and deny loser before
  provider exchange; reconnect no double-count; provider/local projection
  failures release pending admission and retry succeeds; manual social,
  status restore and WhatsApp route capacity checks verified.
- Billing `services/billing/tests/vessel-catalog.test.ts` (2/2): migration `016`
  Vessel unavailable seed/migration/history/price-code behavior remains intact.
- Billing `services/billing/tests/catalog-checkout-webhooks-admin.test.ts` (5/5):
  published credit-topup admission, Free/missing/0/null denial before provider,
  paid/trial/grace admission, account grant isolation, MANUAL false revocation
  denial before provider, replay/fulfillment recovery once.
- Billing `services/billing/tests/lifecycle.test.ts` (10/10): renewal, grace,
  recovery, expiry, cancellation/resubscription, scheduled downgrade undo and
  pinned plan behavior with updated unavailable handoff snapshot assertion.
- Growth `products/growth/api/tests/catalog-enforcement.test.ts` (1/1): actual
  API route tests with billing fixture for inbox unified/WhatsApp, contacts
  customer/WhatsApp, all booking routes, templates list/sync (blocked sync graph
  provider calls 0), campaigns manage/send (blocked provider calls 0), and
  analytics report gateway; each denies feature false, MANUAL-style override
  false, and `no-access` blocked accounts, then restores after snapshot refresh.
- Growth `products/growth/api/tests/marketing-phase5.test.ts` (1/1): billing
  read-only write denial, over-limit occurrence dispatch 403 before any provider
  receipt, and allowed occurrence dispatch records one `social_publishes` outbox
  usage intent and commits one Billing count reservation.
- Console `apps/console/test/billing.test.mjs` (31/31) including demo catalog
  assertions that unavailable Vessel/Nexus offers are absent from all demo plans.
- Existing package recovery evidence referenced by earlier records remains
  applicable: Billing seat recovery/counts/refunds/invoice mail; Growth seat
  admission and WhatsApp/social count recovery; Agency billing seats/features;
  Spectra membership/settlement/grader; Cloud settlement/search recovery.
- Typechecks passed for `@kasitek/billing` and `@kasitek/growth-core`; internal
  docs verification and boundary check run with the final change.

## Baseline failures observed while bringing up package 1

- Ory courier previously targeted host port `4500`, which collides with the
  Billing API default port; sandbox moves Billing to `4510` and uses port `4500`
  for the mail capture bridge, leaving existing Ory config untouched.
- `products/growth/scripts/node24.sh` did not select Node 24 when a newer
  `node` earlier on `PATH` shadowed nvm; fixed to prepend the installed nvm v24
  bin. No product start failures were observed for the services started in this
  package (identity, Billing API/worker, Mailpit/bridge).
- Cloud/Nexus and Vessel/Agency product APIs were not started in package 1;
  their startup validation is covered by focused config tests and existing
  package commands. Full-stack startup belongs to integration package 7.
