# Subscription catalog and enforcement matrix

Snapshot: 2026-01-01, from `services/billing/src/seed-main.ts`, the seeded
disposable sandbox (`kasitek_subscription_sandbox`), and source inspection of
product routes/workers. This is a sidecar record; it is not part of the live
documentation navigation. Do not treat a capability marked `implemented` in the
Billing capability table as proof of product enforcement; the actual gaps are
listed below.

## Owner policy decisions (2026-01-01)

- Remote and local Ripple voice transcription is included in the subscription
  and does not charge the AI wallet. Ripple caption generation managed AI remains
  wallet-funded; the caption owner implements the matching config/docs.
- Wallet-funded managed AI uses a **15% markup (1500 bps)** across products.
  This overrides older Ripple zero-markup documentation.
- BYOK is exempt from the AI wallet markup/charge.
- Genuinely unresolved commercial policy is listed under "Unresolved policy"
  and must be decided by the owner before charging under it.

## Published catalog

Published seed defaults are monthly, currency `ZAR`, `tax_inclusive=false`,
`tax_rate_bps=0`. The disposable sandbox was seeded and the three paid plans
were published as version 2 active using local Paystack test plan codes (not
committed). Fresh seed-only databases keep paid plans as drafts until published
through Admin or `apply-plans`.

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
recorded above keeps 0% tax for current offers; older internal 15% VAT wording is
superseded for current offers and historical invoice snapshots remain preserved.

## Feature capability matrix

Legend: F = Free, S = Starter, P = Pro, Sc = Scale. All listed features are
`true` for the plans shown unless marked `—`.

| Capability key | Product | F | S | P | Sc | Actual enforcement and gaps |
| --- | --- | --- | --- | --- | --- | --- |
| `platform.feature.byok` | platform | ✓ | ✓ | ✓ | ✓ | No code reads this key. BYOK exemption is product/Agent-Server behavior; confirm each product boundary in package 5. Key enforcement gap. |
| `platform.feature.managed_models` | platform | ✓ | ✓ | ✓ | ✓ | No code reads this key. Nexus inference uses its own config/billing checks; other products must enforce at their managed-model boundary. Gap. |
| `platform.feature.credit_topups` | platform | — | ✓ | ✓ | ✓ | Enforced in central Billing `createCreditPackCheckout` before inserting a new checkout or calling the provider. The account's current catalog plan/account grant value must be strict boolean `true` (false, missing, 0 and null deny) with active, trialing or within-grace access; paid grace retains the capability. Scoped MANUAL account grants can enable one account without a global override. Existing initialized checkout replay and authentic payment fulfillment continue after a later plan change with one grant; wallet balance and account spend caps do not block pack purchase. |
| `feature.inbox.access` | growth | ✓ | ✓ | ✓ | ✓ | Direct inbox routes (`routes/inbox.ts`) check membership/org only, not `requireCapability`; embedded operations catalog lists it as a required entitlement. Direct-route gap. |
| `feature.contacts.access` | growth | ✓ | ✓ | ✓ | ✓ | `routes/customers.ts` checks membership/org only; embedded operations catalog requires it. Direct-route gap. |
| `feature.bookings.access` | growth | ✓ | ✓ | ✓ | ✓ | `routes/bookings.ts` checks product context/membership only; no `requireCapability`. Gap. |
| `feature.templates.manage` | growth | ✓ | ✓ | ✓ | ✓ | WhatsApp template routes scope with `requireCapability(..., "feature.templates.manage")`; other template endpoints need audit in package 5.5. |
| `feature.campaigns.manage` | growth | — | ✓ | ✓ | ✓ | WhatsApp campaign routes scope with `requireCapability(..., "feature.campaigns.manage")`; marketing campaign routes currently use `feature.content.manage`/`publish`. Cross-surface mapping gap. |
| `feature.campaigns.send` | growth | — | ✓ | ✓ | ✓ | Enforced on WhatsApp send route and worker (`campaigns.ts`); scheduled/queued send rechecks before provider call. Good base; concurrency/recovery in 5.5. |
| `feature.content.manage` | growth | — | ✓ | ✓ | ✓ | Enforced in social, marketing, social-oauth and caption-assist routes (`requireCapability`); embedded operations catalog also requires it. Good base. |
| `feature.content.publish` | growth | — | ✓ | ✓ | ✓ | Enforced in social publish, marketing manage, operations delegation and connection capability mapping. Good base; worker recheck in 5.5. |
| `feature.analytics.view` | growth | — | ✓ | ✓ | ✓ | Enforced on plan-required analytics queries; overview summary is intentionally free. Connection analytics capability maps to it. Good base. |
| `feature.agents.manage` | growth | — | ✓ | ✓ | ✓ | Connection capability mapping and embedded operation catalog require it; verify all embedded agent execution routes in package 5.5. |
| `agents.feature.manage` | agents | ✓ | ✓ | ✓ | ✓ | Enforced by Agent Server managed entitlements (`KASITEK_ENTITLEMENTS_URL`, paired to Cloud `POST /v1/entitlements/snapshot`) on agent/channel/draft writes, direct session/message routes, public widget config/session/message routes, workflow creation/tick/worker steps, connected-channel inbound/outbound delivery and the central `LocalRunExecutor` gate. Cloud `GET /api/v1/workspaces/:workspaceId/entitlements` returns the verified signed Billing snapshot and token; `read_only`/`none` deny, `grace` keeps paid features while limits remain enforced. |
| `agents.feature.handoff` | agents | — | ✓ | ✓ | ✓ | Current Agent Server has only agent-to-agent handoff configuration and conversation `paused_handoff` status; no human shared-inbox handoff tool/route exists, so the sold human-handoff capability is absent. Gap 5.1. |
| `agents.feature.assignment` | agents | — | ✓ | ✓ | ✓ | Current Agent Server has no inbox assignment route or operation; absent capability. Gap 5.1. |
| `agents.feature.analytics` | agents | — | — | ✓ | ✓ | Current Agent Server has no inbox analytics route or operation; absent capability. Gap 5.1. |
| `agents.feature.branding` | agents | — | — | ✓ | ✓ | Enforced on website channel create/update when `appearance.showBranding=false` requires `agents.feature.branding` (403 `BILLING_PLAN_REQUIRED` otherwise); public widget config projects `showBranding=true` while the feature is absent after downgrade and restores after upgrade. |
| `agents.feature.web_search` | agents | — | ✓ | ✓ | ✓ | Enforced in Cloud `POST /v1/search` via `canUseManagedWebSearch`; requires billing and paid/trialing/grace access (grace retains paid features; expired/read-only loses search). |
| `agency.feature.agents` | agency | ✓ | ✓ | ✓ | ✓ | Enforced on Vessel read-only `/api/agents` listing routes via signed snapshot; no agent command execution route exists and listing is not charged. Description now states read-only listing so it does not promise command execution. |
| `agency.feature.client_portal` | agency | ✓ | ✓ | ✓ | ✓ | Enforced on Vessel client creation/invites, client auth invite/accept/login/me and `/api/client/*` portal routes; portal users are excluded from seats and cannot access tenant billing. |
| `agency.feature.white_label` | agency | — | — | ✓ | ✓ | Enforced on partner branding update (`PATCH /api/partner/businesses/:id/branding`); lower plans receive 403 without mutating branding. |
| `agency.feature.bulk_templates` | agency | — | — | — | — | Owner decision: unavailable for this rollout. Marked `product_pending`, `visible_to_customer=false`; migration 016 rolls active plans to new versions without it. Historical plan versions/invoices preserved. No template API exists. |
| `feature.spectra.access` | spectra | ✓ | ✓ | ✓ | ✓ | Core `spectraEntitlementFromSnapshot` grants only when access is `active`/`trialing` and feature is true; Spectra `parseCoreOrganisations` fails closed. Grace/read_only denied. Good base; payer mapping in 2.2. |

## Limit capability matrix

| Capability key | Product | F | S | P | Sc | Reset | Actual enforcement and gaps |
| --- | --- | ---: | ---: | ---: | ---: | --- | --- |
| `platform.limit.seats` | platform | 1 | 3 | 10 | 25 | none | Central Billing seat admission (`billing.seat_holders`/`seat_memberships`) counts distinct active/pending holders per billing account with serialized last-slot admission and dedupes the same verified member across Growth/Vessel/Spectra surfaces. Growth and Vessel write local state plus a durable seat outbox in one transaction; retries, compensation, delete/release outage recovery and expired/revoked invitation sweeps are wired. Vessel client portal users are excluded. Grace keeps paid cap; downgrade preserves existing members. Core-derived Nexus/Spectra members are covered by Core `OrganizationMember` through Growth; managed Spectra local memberships are wired through `spectra.membership_seat_outbox`; standalone/self-hosted deployments stay independent. Nexus Cloud delegated workspace access token issuance admits workspace members through canonical Billing seat admission; managed Nexus has no member-management route outside Core linking and fails closed for managed admission until canonical organization linkage. |
| `limit.connected_channels` | growth | 1 | 2 | 5 | 15 | none | Growth `services/connections.ts` counts `CONNECTED` connections and rejects above limit. Good base; atomic admission/races in 2.6. |
| `limit.campaign_recipients` | growth | 0 | 1,000 | 5,000 | 25,000 | monthly | Growth WhatsApp campaign launch calls `requireMeterAvailable` and records `campaign_recipients`; 0 denies any positive count. Concurrency/worker recheck in 5.5. |
| `limit.social_publishes` | growth | 0 | 50 | 200 | 750 | monthly | Growth social publishing/marketing calls `requireMeterAvailable` and records `social_publishes`; 0 denies. Concurrency/crash recovery in 5.5. |
| `limit.agent_deployments` | growth | 0 | 50 | 200 | 750 | monthly | Meter definition exists but no writer/admission found in Growth API (matches earlier credit coverage audit). Gap. |
| `limit.public_api_requests` | growth | 1,000 | 10,000 | 50,000 | 250,000 | monthly | Growth public API `beginRequest` calls `requireMeterAvailable` and records usage in outbox. Good base; action/read classification in 5.5. |
| `limit.agent_count` | agents | 1 | 3 | 10 | 25 | none | Enforced atomically on `POST /v1/agents`, `POST /v1/workspace/agents` and new agents created by `POST /v1/integration-packages/install`: tenant PostgreSQL transaction advisory lock + count under the same transaction, compared with signed `limit.agent_count`; 403 `BILLING_LIMIT_REACHED`, real-PG contention test one winner, upgrade restores. Gap 5.1 closed for current creation routes. |
| `limit.agent_channels` | agents | 1 | 2 | 5 | 10 | none | Enforced atomically on website/messaging channel creation, WhatsApp embedded signup and Meta OAuth asset selection: preflight before provider side effects then tenant advisory lock + count inside the insert transaction against signed `limit.agent_channels`; 403 `BILLING_LIMIT_REACHED`, real-PG contention test one winner. Gap 5.1 closed for current creation routes. |
| `limit.crawl_pages` | agents | 0 | 100 | 500 | 2,000 | monthly | No website crawler or crawl admission route exists in the current Agent Server; not enforced. Gap 5.1. |
| `limit.web_search_monthly` | agents | 0 | 250 | 1,000 | 3,000 | monthly | Cloud search reads the exact catalog key `limit.web_search_monthly` with explicit `null` unlimited, `0` deny and positive `used >= limit` denial. Atomic shared monthly count admission across concurrent requests remains the shared 2.6/5.3 dependency (no second Cloud counter store). |
| `limit.agency_workspaces` | agency | 1 | 2 | 5 | 20 | none | Enforced in `assertAgencyWorkspaceLimit` when `AGENCY_BILLING_ENFORCEMENT=true`; partner business creation calls it. Enforcement is off by default. Staff seats use shared Billing seat admission and Vessel client portal users are excluded. |
| `limit.agency_agent_commands` | agency | — | — | — | — | monthly | Owner decision: unavailable for this rollout. Marked `product_pending`, `visible_to_customer=false`; migration 016 removes it from active plan versions. Historical plan versions/invoices preserved. Read-only agent listing remains supported and not charged; no command execution route exists. |
| `limit.spectra.max_cases_per_run` | spectra | 25 | 100 | 250 | 500 | none | Core maps `limit.spectra.max_cases_per_run` into workspace limits; Spectra store enforces on run/suite creation. Good base; enforcement at worker/target boundary in 5.7. |
| `limit.spectra.max_concurrent_runs` | spectra | 1 | 4 | 8 | 16 | none | Mapped and enforced in Spectra store active-run admission. Good base; race proof in 5.7. |
| `limit.spectra.max_runs_per_day` | spectra | 20 | 250 | 1,000 | 2,500 | daily | Mapped and enforced in Spectra store `runsToday` admission. Good base; time-zone/day boundary in 5.7. |
| `limit.spectra.max_cost_usd` | spectra | 1 | 5 | 15 | 25 | none | Mapped to workspace limits and published as a per-run ceiling, not a workspace lifetime cap. Spectra run admission rejects zero ceiling for non-free targets; managed helper admission checks the run budget (settled wallet charges + active holds + external target reported cost without double counting managed targets or dropping external cost beside a managed grader); non-managed worker circuit breaker checks current run reported cost. No fixed trial estimate remains. The configured managed rubric grader is the production managed caller (separate grader reference, measured usage, 15% markup once, original price/markup recovery after a crash before settlement intent); no production managed target caller exists and unresolved providers fail closed. |

## Meter and wallet matrix

| Meter key | Product | Credit cost per unit | Actual settlement and gaps |
| --- | --- | ---: | --- |
| `agent_ai_cost` | agents | 1 micro-USD per micro-USD | Cloud inference reserves/settles wallet for free-credit/paid tiers with `CLOUD_INFERENCE_MARKUP_BPS` (default 1500 = 15%). Free-tier models use the free provider key without wallet settlement. Settlement failure is logged but not durably retried (5.3). |
| `agent_web_search_cost` | agents | 1 micro-USD per micro-USD | Cloud search reserves `CLOUD_SEARCH_BASE_COST_MICRO_USD` with markup and settles on success; failure logs without durable retry (5.3). |
| `agent_tokens` | agents | 0 | Analytics meter; no Cloud settlement event found in this repository. Gap 5.3. |
| `web_search` | agents | 0 | Cloud search records one usage event after settlement; count admission and settlement durability remain 2.6/5.3 shared work. |
| `growth_ai_cost` | growth | 1 micro-USD per micro-USD | Current managed captions use Billing reservations and this meter. No current Agent Server settled-usage consumer was found. Durable recovery and measured pricing remain under review in 5.4. Owner requires 15% markup; old zero-markup docs are superseded. |
| `growth_agent_tokens` | growth | 0 | Defined analytics meter; no current Agent Server usage-feed writer was found. Verify active callers before claiming token reporting. |
| `campaign_recipients` | growth | 0 | Usage event per accepted campaign recipient; count limit is separate. |
| `social_publishes` | growth | 0 | Usage event per publish; count limit separate. |
| `agent_deployments` | growth | 0 | No writer found. Gap. |
| `public_api_requests` | growth | 0 | Usage event per public API request; count limit separate. |
| `agency_agent_commands` | agency | 0 | Owner decision: unavailable for this rollout. Marked `product_pending`, `visible_to_customer=false`; outbox forwarding code remains but no current offer exposes the meter. |
| `spectra_ai_cost` | spectra | 1 micro-USD per micro-USD | Managed helper operations and the production bounded managed rubric grader reserve/settle at `SPECTRA_AI_MARKUP_BPS` default 1500 (15% once) with separate target/grader references; fixture/external/BYOK/Cloud-settled Nexus paths make no Spectra wallet call. Pre-dispatch input bounds include configured chat-framing/special-token overhead within `SPECTRA_MANAGED_GRADER_MAX_INPUT_TOKENS` and the marked-up ceiling. Provider results persist with run/grader/model/request-binding and original pricing; cached replay promotes an original in-flight operation from saved measured usage and original recorded pricing/markup then settles without provider repeat. Missing/invalid usage, usage beyond bounds, cost mismatch or measured cost above the reserved ceiling becomes `reconciliation_required` with hold retained and no fabricated debit; ambiguous execution failure with no persisted result also retains hold and blocks re-execution. |

## Policy matrix

| Policy | Current code/contract behavior | Status / gap |
| --- | --- | --- |
| Zero vs unlimited | Published limits use `0` for no allowance. Growth/Agency treat `null` as no cap and `0` as deny any positive use. Cloud search treats `0` as no check (`Number(monthlyLimit) > 0`); Spectra worker treats run cost `0` as no cap while store treats it as a cap. | Standardize in package 2/5; add tests for 0 vs null vs positive. |
| Trial eligibility | `trialEligibility` looks at `kasitek` subscriptions for the billing account: active trial -> `trial_active`, prior trial -> `trial_used`, paid provider subscription -> `already_subscribed`; one trial per account/platform, not per product. `startTrial` serializes with an advisory lock and assigns `config.trialPlanKey`. | Current implementation reads the singular `BILLING_TRIAL_PLAN_KEY` (one unified trial plan; `BILLING_TRIAL_DAYS` default 14); the older plural `BILLING_TRIAL_PLANS_JSON` name is not read. The sandbox template/runtime now set `BILLING_TRIAL_PLAN_KEY=kasitek-pro` per the existing published runbook policy (no new offer); standard `GET`/`POST /api/billing/trial` eligibility/start/duplicate checks passed on a fresh sandbox account with no SQL date changes. |
| Grace | `invoice_payment_failed` sets `past_due` and `grace_ends_at = now()+7 days` (hardcoded). `accessState` returns `grace` until expiry, then `read_only` for `past_due` until worker cancels. Growth denies write capabilities during grace/read_only; Spectra denies grace (requires active/trialing); Nexus `isPaidPlanSnapshot` includes grace and search only checks feature flag, so paid inference/search can continue during grace. | Inconsistent grace behavior and hardcoded 7 days. Decide/implement shared grace policy in package 3.6/5.9. |
| Effective dates | Plan versions use `effective_from`/`effective_to`; worker activates due scheduled versions. Scheduled downgrade applies at `current_period_end`. `cancel_at_period_end` leaves local status active, but provider `subscription.disable` webhook sets `canceled` immediately; there is no local end-of-period cancellation sweep. | Verify provider cancel/resume timing and effective dates in package 3.5/3.6. |
| Credit expiry | Plan `PLAN` grants expire at period end; trial grants expire at trial end; seeded `PURCHASE` packs have `expires_in_days=null` (non-expiring); Free starter `PROMOTION` has no end date. Worker `expireCreditGrants` zeroes remaining and writes expiry ledger. Debits drain `PROMOTION`, `TRIAL`, `PLAN`, `PURCHASE` (then expiry, created order). | Plan/trial expiry order and free-credit replenishment on plan reassignment need regression coverage (2.4/3.2). |
| Refund / dispute | Full subscription refund marks invoice refunded, cancels subscription immediately, revokes unspent plan credits. Full pack refund revokes unspent `PURCHASE` credits and records consumed-credit issue. Partial refund only marks invoice `partially_refunded` and records issue (no credit adjustment/cancellation). Pack dispute revokes unspent purchase credits; subscription dispute records issue only. No credit notes. | Partial refund/proration, subscription dispute and credit-note policy unresolved; package 3.7/4.1–4.2. Do not invent proration rules. |
| Transcription | Owner decision (2027-01-01): remote/local Ripple voice transcription included in subscription, no AI-wallet charge. Current Ripple `transcribeCaptionDirection` uses configured remote/local transcription without a wallet reservation; caption delegate owns matching config/docs. | Included/no-charge policy recorded; verify implementation/tests in package 5.4 without editing caption-owned files from package 1. |
| Managed AI markup / BYOK | Owner decision: wallet-funded managed AI 15% markup (1500 bps) across products; BYOK exempt. Cloud default markup 1500 and Spectra default 1500; Ripple caption delegate updates Ripple; old Ripple zero-markup docs are superseded. | Verify each product charges marked-up amount once and BYOK contributes zero in package 5.9/7.2. |
| Tax | Seeded/sandbox plan and pack versions: `tax_rate_bps=0`, `tax_inclusive=false`. | Owner decision (2027-01-01): current subscription offers charge 0% tax; older internal 15% VAT wording is superseded and historical invoice tax snapshots remain preserved. |
| Spend caps | `billing.spend_caps` supports per-account/product/workspace monthly micro-USD limits and is enforced in credit reservation (see `credits.ts` reserve path, owned by wallet package). Console/Agency surfaces exist. | Verify all wallet-funded product operations pass workspace attribution and enforce caps in 2.5/5.9; non-credit meters are not spend-capped by credits. |
| Seats / Vessel portal | Central Billing `seat_holders`/`seat_memberships` serializes shared seat admission per billing account, dedupes the same verified member across Growth, Vessel and Spectra, counts pending invitations, releases only the final membership, preserves paid cap during grace and existing members on downgrade, and excludes Vessel client portal users. Growth/Vessel/Spectra write local changes with a durable seat outbox; retries, compensation, committed-delete release outage retry, and revoked/expired invitation release sweeps are tested. Email-only identity is accepted only from verified server-resolved membership/invite records. Core-derived Nexus/Spectra members are covered by Core/Growth admission; managed Spectra local memberships are wired; standalone/self-hosted stay independent; managed Nexus without supported member routes fails closed until canonical Core organization linkage. Vessel white-label, client-portal and read-only agent listing flags are enforced; bulk templates and agent commands are marked unavailable/hidden and rolled off current offers via migration 016 while preserving historical plan versions/invoices. | Package 2.6/2.7/5.8 implementation complete; isolated PostgreSQL migration and recovery evidence below. |

## Recovery, migration and verification evidence (2026-01-01)

Verified with Node 24.22.3 and PostgreSQL 19 at `127.0.0.1:55432`, using fresh
isolated databases for each suite.

- Billing `services/billing/tests/seat-recovery.test.ts` (3/3) and
  `services/billing/tests/vessel-catalog.test.ts` (2/2) passed with no skips.
  Coverage includes local-write failure compensation, release retry after an HTTP
  outage, same-holder dedupe and final-membership release across Growth/Vessel,
  invitation acceptance idempotency, and expired/revoked invitation release.
  Vessel catalog coverage proves seed and migration 016 hide the unavailable
  capabilities, roll active plan versions to `published_by=migration_016` without
  those entitlements, and preserve older plan versions, their entitlements and
  provider price mappings.
- Billing `services/billing/tests/catalog-checkout-webhooks-admin.test.ts`
  (5/5) real PostgreSQL/API coverage verifies the published catalog target
  (`platform.feature.credit_topups` false on Free, true on paid plans), Free
  and missing/0/null entitlement denial before any provider call, paid, trial
  and paid-grace admission with a zero wallet balance and zero spend cap,
  account-scoped grant isolation, replay and fulfillment after a later plan
  change, and declined/concurrent verify/webhook recovery granting exactly
  once. Affected refund/dispute (16/16), invoice mail (11/11) and Billing
  (20/20) suites passed with no skips using isolated databases.
- Growth `products/growth/api/tests/seat-admission.test.ts` (4/4) passed with no
  skips: owner/member/invitation admission, committed local removal with failed
  release retry, expired invitation release/revoke, and failed invitation
  acceptance rollback with idempotent retry. The sibling `tests/orgs.test.ts`
  seat assertions were not reached because that file has a pre-existing baseline
  failure at its `GrowthAgentSetup` expectation: `createOrg` on HEAD does not
  insert that row.
- Vessel `products/agency/api/tests/billing-seats-features.test.ts` (7/7) passed
  with no skips: white-label/client-portal/read-only-agent enforcement, portal
  user seat exclusion, staff admission/acceptance/removal, committed removal
  with failed release retry, expired invitation sweep/revoke, failed acceptance
  rollback/retry, and local invite-write failure compensation.
- Spectra `products/spectra/api/tests/membership-policy.test.ts` (2/2) passed:
  standalone local memberships remain independent; managed local admission,
  release and seat-limit failure close admission; Core-derived memberships are
  covered by Core without a duplicate Spectra seat. Cloud
  `products/cloud/api/tests/membership-policy.test.ts` (1/1) passed: standalone
  workspaces stay independent, managed workspaces without a canonical
  organization link fail closed, and linked workspaces proceed.
- Typechecks passed for `@kasitek/growth-core`, `@kasitek/agency-tenants`,
  `@kasitek/spectra-api`, `@kasitek/cloud-api` and `@kasitek/billing`.
  `verify-internal-docs.mjs` and `check-boundaries.mjs` passed.

## Baseline failures observed while bringing up package 1

- Ory courier previously targeted host port `4500`, which collides with the
  Billing API default port; the sandbox moves Billing to `4510` and uses port
  `4500` for the mail capture bridge, leaving existing Ory config untouched.
- `products/growth/scripts/node24.sh` did not select Node 24 when a newer
  `node` earlier on `PATH` shadowed nvm; fixed to prepend the installed nvm v24
  bin. No product start failures were observed for the services started in this
  package (identity, Billing API/worker, Mailpit/bridge).
- Cloud/Nexus and Vessel/Agency product APIs were not started in package 1;
  their startup validation is covered by focused config tests and existing
  package commands. Full-stack startup belongs to integration package 7.
