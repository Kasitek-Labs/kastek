# Focused integrated acceptance (2026-01-01)

Sidecar record for the approved plan items **2.5, 3.7 (remaining top-up), 5.9 and 7.1/7.2/7.3**. This record consolidates observed evidence and reuses package coverage; it does not mark root-plan checkboxes.

## Isolation and invocation

- **Runner**: Node 24.22.3 (`/home/enoch/.nvm/versions/node/v24.22.3/bin`) and pnpm 10.30.1.
- **PostgreSQL**: `127.0.0.1:55432`; the test creates fresh, uniquely named `accept_billing_*`, `accept_cloud_*`, `accept_growth_*`, `accept_spectra_*`, `accept_agency_*` databases and drops only those names (plus its `accept_agents_*` database) on cleanup. It never connects to or drops the shared `postgres` database's other databases.
- **Command**:

```sh
cd /home/enoch/aworkspace/kasitek-labs/kastek
export PATH=/home/enoch/.nvm/versions/node/v24.22.3/bin:$PATH
INTEGRATED_ACCEPTANCE_DATABASE_URL="postgresql://postgres@127.0.0.1:55432/postgres" \
  pnpm --filter @kasitek/billing exec tsx --test tests/integrated-acceptance.test.ts
```

- **Result**: 9/9 tests passed, 0 skipped, 0 failed (latest run log `/tmp/opencode/integrated-acceptance-final.log`).
- **Real boundaries**: real Billing API HTTP server, real Billing/PostgreSQL migrations and seed, real Cloud/Growth/Spectra/Agency HTTP apps and stores, real Growth/Spectra workers, real Agent Server child process (sibling `agents` repo), signed Billing authority and Paystack webhook signatures.
- **Fixture boundaries**: local HTTP provider fixtures for Paystack (`/paystack/*`), OpenRouter/Tavily, Ripple caption model, Spectra managed grader, X publish and the local Growth mail sink. No external network, no external mail, no live Paystack and no provider spend. Catalog fixture plans are created through the real Admin API (clone Starter, then update/publish) and assigned through the real Admin API; no direct SQL balance, count, usage or subscription-date fabrication. Fixtures use a paid plan with `platform.feature.credit_topups=true`, compatible with the central pack-admission change coordinated with task `530a61c2-6cc9-4e58-a757-741754aceba2`.

## Observed evidence by checklist ID

### 2.5 wallet enforcement, holds and grant order

Native test: **2.5 / 5.9 / 7.2 canonical payer ...** and **3.7 / 7.3 top-up ...**.

- One canonical payer account linked to Nexus (`agents`), Ripple (`growth`) and Spectra (`spectra`) through the real Billing/Core payer mapping; one PLAN grant of 17,578 micro-USD and no promo grant (`BILLING_PROMO_DAILY_MICRO_USD=0`).
- Nexus inference settled **4** micro-USD (3 base, 15% ceiling), Ripple caption settled **2** micro-USD (1 base, 15% ceiling) and Spectra managed grader settled **322** micro-USD (280 base, 15% ceiling). All three debits hit the same wallet.
- Mid-flight Spectra grader reservation is visible in Billing credits as `reserved > 0` with `available = balance - reserved - frozen`; after settlement `reserved=0` and balance equals allowance minus posted debits.
- Dispute open on the purchased pack froze the 10,000,000 PURCHASE grant (`frozen=10000000`, `available=0`); dispute resolution released it (`frozen=0`, `available=10000000`) without changing the original ledger or unrelated wallet history.
- Ledger reconciles to six posted debits (Nexus, Ripple, grader, 3 searches) totaling the opening PLAN grant; each operation appears once (no Nexus/Spectra double debit in the shared wallet).
- Product-wide Nexus spend cap (`workspaceId: null`) denied the next inference with `402` and zero provider calls; workspace-scoped Ripple spend cap denied the next caption with `403 spend_cap_exceeded` and zero provider calls.
- Reused package coverage: `services/billing/tests/billing.test.ts` shared fungible wallet drain order (`PROMOTION -> PLAN/PURCHASE`), concurrent reservations and expiry, and spend caps; coordinator rerun evidence `/tmp/subscription-wallet-coordinator-review.log` (21/21) and `/tmp/refund-freeze-followup-coordinator.log` (16/16). Run-budget parallel admission is covered by `products/spectra/api/tests/managed-grader.postgres.test.ts` (existing package handoff `6dcbd6580`).

### 3.7 remaining top-up through renewal and downgrade

Native test: **3.7 / 7.3 purchased top-up credits survive worker renewal and period-end downgrade ...**.

- Purchased pack through real product checkout and signed `charge.success`; one PURCHASE grant of 10,000,000 and duplicate delivery/replay produced no second grant.
- Explicit test time comes from the provider fixture period (`periodEnd` shortly after activation); the test waits past that boundary and invokes existing Billing worker entry points (`expireCreditGrants`, `reconcileSubscription`, `applyDueScheduledDowngrades`). No SQL update changes a subscription date or balance.
- Active PLAN grant expired first (`expireCreditGrants`), leaving purchased credits untouched.
- Worker renewal reconciliation advanced the period, created one renewal invoice (period start/end match provider fixture), issued one new PLAN grant and preserved the PURCHASE grant. Replaying reconciliation and a late semantic duplicate `charge.success` added no invoice, grant or debit.
- A Ripple caption debit after renewal consumed the new expiring PLAN grant first (`expiringAvailable` decreased by 2) while `purchasedAvailable` stayed 10,000,000.
- Period-end scheduled downgrade to Free via existing worker revoked the PLAN grant, preserved the 10,000,000 PURCHASE grant and balance, and a replay applied nothing.
- Growth product recovery link (`POST /api/billing/subscriptions/:id/manage-link`) returned a Paystack-hosted management URL after paid access ended.
- Reused package coverage: refunds/disputes/credit notes (`services/billing/tests/refunds-disputes.test.ts`, coordinator evidence `/tmp/refund-freeze-followup-coordinator.log`, 16/16; freeze correction `dfe46d93e`), renewal/grace/expiry lifecycle tests (`services/billing/tests/lifecycle.test.ts`), and invoice/mail delivery (`services/billing/tests/invoice-mail.test.ts`, coordinator `/tmp/notification-coordinator.log`).

### 5.9 per-product paid action, denial, restored access and recovery

Native tests: **5.9 paid action ...** and the 7.2 canonical wallet scenario.

- Shared canonical account state was changed once through Admin plan assignment and refreshed through the current product entitlement path (`GET /api/v1/workspaces/:id/entitlements` for Nexus, snapshot cache invalidation for Growth/Spectra, fresh Billing client for Vessel).
- **Nexus**: paid model request succeeded with provider call and wallet debit; Free plan refresh returned `402 PLAN_REQUIRED` for paid model and search with zero provider calls; restoring the fixture plan allowed the paid model again.
- **Ripple (direct API)**: caption generation succeeded with provider call and debit; Free plan refresh returned `403` before provider; restore allowed caption generation again.
- **Ripple (job)**: post queued under paid plan was downgraded before the worker ran; worker left it `FAILED` with no X provider call and no ambiguous outcome; after restore a new scheduled post was published by the worker with one provider call.
- **Spectra**: managed rubric grader run paid the wallet; assignment to an entitlement-empty plan removed the Core workspace membership on session refresh and rejected run admission without provider calls; restoring the plan re-synced the workspace and admitted a new managed grader run with provider call and debit.
- **Vessel**: partner white-label branding update succeeded on the paid fixture plan; Free plan returned `403` and left branding unchanged; restoring the plan allowed the update again.
- Recovery links are covered by the Growth manage-link route in the 3.7 test above; existing 4.4 mail recovery-link tests remain the evidence for emailed link delivery.
- Reused package coverage: Nexus/Core signed entitlement and paired Agent Server enforcement (Cloud integration tests, existing handoff `d23545e06`), Ripple caption/social/campaign enforcement (5.4/5.5 packages), Spectra managed grader (`6dcbd6580`), Vessel route enforcement (existing seat/feature package evidence in the catalog matrix).

### 7.1 exhaustion boundaries through normal product operations

Native tests: five 7.1 exhaustion tests plus the top-up count/spend-cap checks in 7.2.

- **Nexus searches (`limit.web_search_monthly = 3`)**: three Cloud `/v1/search` requests succeeded (provider calls 3); fourth returned `429 SEARCH_QUOTA_EXCEEDED` with no provider call and no pending count hold. Upgrade to the large fixture plan refreshed entitlements and allowed the next search (limit 50).
- **Growth seats (`platform.limit.seats = 2`)**: organization created through `POST /api/orgs` with owner seat admission; first invitation succeeded (mail captured once). Second invitation returned `403 seats limit` with no additional mail and no invitation row. Revoking the first invitation released the seat; a new invitation succeeded.
- **Ripple social publishes (`limit.social_publishes = 3`)**: four scheduled posts created through `POST /api/social/posts`, then the real worker published three (3 X provider calls) and rejected the fourth (`FAILED`, count limit message, no provider call, no ambiguous outcome). Upgrade and refresh allowed a fifth post to publish (4 provider calls, limit 50).
- **Spectra evaluation limits (`max_cases_per_run = 2`, `max_runs_per_day = 3`)**: a 3-case suite run was rejected `429` before creating a run; three 2-case runs were created; the fourth returned `429 daily run limit` with run count still 3. Plan upgrade and Core session sync updated workspace limits to 50 runs/day and allowed a fourth run.
- **Vessel client workspaces (`limit.agency_workspaces = 2`)**: second business created through `POST /api/partner/businesses`; third returned `403 allows up to 2 client workspaces` with no workspace row and membership count 2. Upgrade to the large plan allowed the retry (count 3).
- **Nexus agents (`limit.agent_count = 2`)**: real paired Agent Server child process via Cloud pairing; two `POST /v1/agents` succeeded; third returned `403 BILLING_LIMIT_REACHED` and list stayed at 2 with zero provider calls; plan upgrade plus entitlement refresh allowed the third agent.
- **Top-up cannot override count or cap**: after wallet exhaustion, a normal credit-pack checkout + signed webhook restored 10,000,000 credits; exhausted search count still returned `429` with no provider call, and active product/workspace spend caps still denied Nexus/Ripple with no provider call.
- Reused concurrency coverage: `services/billing/tests/counts.test.ts`, `seats.test.ts`, `seat-ordering.test.ts`, `seat-recovery.test.ts` and coordinator logs (`/tmp/subscription-wallet-coordinator-review.log`, `/tmp/seat-*-coordinator*.log`).

### 7.2 shared balance across Nexus, Ripple and Spectra

Native test: **2.5 / 5.9 / 7.2 canonical payer ...**.

- Actual product HTTP routes (Cloud `/v1/inference/chat/completions` and `/v1/search`, Growth `/api/caption-assist/generate`, Spectra `/api/workspaces/:workspaceId/runs` + worker) against one real Billing API/PostgreSQL account; provider responses come from the local fixture boundary.
- Independent micro-USD math checked in assertions: 3 * 1.15 -> 4 ceiling, 1 * 1.15 -> 2 ceiling, 280 * 1.15 -> 322 exact, 5000 * 1.15 -> 5750 exact.
- Pending grader hold reduces availability while in flight; settlement debits once and releases the hold.
- Final affordable operation (third search) reaches exactly zero; following Nexus inference is denied `402`, new Spectra grader run produces no provider call and no leaked hold, and the exhausted search count returns `429`.
- Normal pack fulfillment through checkout + signed webhook recovers the wallet exactly once (replay no-op), with dispute freeze/release reconciling balance/available/frozen.
- Reused last-slot concurrency coverage from 2.7 (`services/billing/tests/billing.test.ts`, `counts.test.ts`, seat suites); 2.7 contention evidence `/tmp/subscription-wallet-coordinator-review.log`.

### 7.3 time and retry

Native test: **3.7 / 7.3 ...** covers renewal, plan expiry, scheduled downgrade, replay of worker reconciliation and a late semantic duplicate webhook, plus pack duplicate webhook fulfillment, without repeating invoice/grant/debit/provider work.

Reused unchanged package evidence (not rerun by this task; no shared source was changed by this acceptance work):

- **Lost settlement ack/expired hold/restart**: `products/cloud/api/tests/settlement.integration.test.ts` (Cloud settlement worker), `products/spectra/api/tests/managed-grader.postgres.test.ts` (real Billing/Postgres crash after provider result persistence, ack loss, budget race; coordinator log `/tmp/spectra-crash-final-coordinator.log`, handoff `6dcbd6580`).
- **Expiry/grace/renewal/cancellation/scheduled change**: `services/billing/tests/lifecycle.test.ts` (coordinator record in root plan `/tmp/subscription-lifecycle-coordinator.log`).
- **Mail outbox failure/retry/dedup and recovery links**: `services/billing/tests/invoice-mail.test.ts` (coordinator logs `/tmp/notification-coordinator.log`, `/tmp/notification-bridge-coordinator.log`).
- **Refund/dispute replay and freeze reconciliation**: `services/billing/tests/refunds-disputes.test.ts` (coordinator log `/tmp/refund-freeze-followup-coordinator.log`, 16/16; handoff `dfe46d93e`).
- **Seat outbox ordering/retry and recovery**: `services/billing/tests/seat-ordering.test.ts`, `seat-recovery.test.ts`, and coordinator logs `/tmp/seat-*-ordering-coordinator.log`, `/tmp/seat-recovery-coordinator-final.log`.

## Precise release gaps / observations

1. **Nexus workspace-scoped spend cap attribution (2.5/5.9 gap)**: Cloud inference and search call `billing.reserveCredits` without `workspaceId` (`products/cloud/api/src/inference/routes.ts` around the reservation call, `products/cloud/api/src/search/routes.ts` around the reservation call). A cap with `workspace_id=null` (product-wide) blocks as observed, but a cap scoped to the Nexus workspace does not match. Ripple caption does pass `workspaceId` and its workspace cap is enforced. Producer coordination is needed before editing the Cloud routes/shared source.
2. **Snapshot meter display alias (7.1 observation)**: `services/billing/src/entitlements.ts` builds `meters.web_search.limit` from `limits["limit.web_search"]`, while the published catalog key is `limit.web_search_monthly`; enforcement in `services/billing/src/counts.ts` special-cases the correct key and works (observed used=3, limit enforced at 3). `snapshot.meters.web_search.limit` reads null/0 for consumers that display it; the test checks `limits["limit.web_search_monthly"]` instead. This needs an owner/coordinator decision for the snapshot alias.
3. **Real hosted Paystack payments (7.4)**: intentionally not exercised here; provider interaction is the local signed HTTP fixture. Hosted checkout purchase, public HTTPS webhook delivery, receipt email and real refund remain the owner/dashboard item 7.4 (and no external spend or email was used).
4. **Agent Server sibling checkout**: the 7.1 agent boundary uses the current sibling `agents` checkout via its public `apps/api` entrypoint; no changes were made in that repository. Re-run the 7.1 agent case if Agent Server startup or entitlement contract changes.
5. **Catalog fixture coupling**: the new central pack-admission change requires a paid/trial plan or Admin-scoped `platform.feature.credit_topups`; this fixture intentionally uses a paid plan with the capability true. No global catalog mutation beyond the isolated per-test Billing database.
