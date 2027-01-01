---
id: spectra-billing
title: Spectra billing and managed-operation scope
sidebar_position: 16
owner: engineering
last_reviewed: 2027-01-01
---

# Spectra billing and managed-operation scope

Spectra keeps reported evaluation cost for analytics and run safety separate from wallet charges.
`spectra.runs.cost_usd`, `spectra.trials.cost_usd` and trial usage events hold reported provider
cost. Wallet reservations, charges and funding provenance live in `spectra.billing_operations`,
`spectra.runs.billed_micro_usd`, `spectra.runs.reserved_billed_micro_usd` and `spectra.trials.billing`
(migration `products/spectra/api/schema/012_billing_operations.sql`).

## Production callers and current scope

The current production worker does not configure a platform-funded managed target model or a
platform-funded managed grader provider.

- **Targets**: fixture targets are free; `http-json` targets use customer headers or workspace
  secrets and are external/BYOK; Nexus targets resolve provider credentials on Agent Server and are
  external/Cloud-settled or BYOK; `codex`/`opencode` runtime targets use operator or workspace
  credentials; environment targets resolve provider credentials outside the Spectra wallet. These
  paths call `chargeTrialWithWallet` with non-billable provenance and never reserve or debit the
  Spectra wallet. Nonzero reported target cost stays analytics data, and a Nexus upstream charge
  reference is preserved in trial billing provenance.
- **Graders**: deterministic local graders are free. A non-deterministic grader has unresolved
  funding and `assertTrialGraderFunding` fails closed with `grader_funding_unresolved` before
  provider execution.
- **Managed helpers**: `chargeManagedOperation` and `chargeManagedGraderWithWallet` are tested
  helper primitives for a future Spectra-owned managed provider. No production route or worker
  calls them today. They fail closed unless explicit `spectra_managed` provenance, a Billing
  client, durable store admission and a positive marked-up ceiling are supplied. Do not describe
  them as a working managed product route until a production caller and provider enforcement are
  wired.

Operation references keep target and grader charges separate:
`spectra:trial:<runId>:<trialId>` for a target and
`spectra:grader:<runId>:<trialId>:<graderKey>` for a grader. Each operation records product,
tenant, workspace, run, trial, funding source, charge owner, credential source, basis, markup,
upstream charge reference and provider metadata.

## Managed helper lifecycle

1. Admission reserves the marked-up maximum atomically against the run budget. Billing
   `reserveCredits` uses the operation reference as the idempotency key and local workspace
   attribution under the resolved canonical tenant (Core organization id when mapped).
2. The caller supplies `maxBilledMicroUsd` or `maxBaseCostUsd`. The default markup is 15%
   (`SPECTRA_AI_MARKUP_BPS=1500`), applied once to measured base provider cost with ceiling
   rounding. `bounds` is optional caller-declared audit metadata only; the helper does not enforce
   model, output-token or step limits from arbitrary metadata. The reserved marked-up ceiling is
   the enforced budget.
3. After provider success, settlement is automatic only when measured base provider cost is
   present and the marked-up amount is within the reserved ceiling. Billing settles once and the
   receipt (`chargedMicroUsd`, `shortfallMicroUsd`, `ledgerId`, `balance`, replay flag) is persisted.
   Measured zero cost releases the hold without a debit.
4. Missing measured provider cost after provider success does not charge the reserved ceiling. The
   operation becomes `reconciliation_required`, the reservation hold is retained, no settle or
   release call is made, and metadata records the missing-cost reason, reserved ceiling, upstream
   reference and safe charge policy (`hold_reservation_no_fabricated_debit_until_reconciled`).
5. Measured cost above the reserved ceiling is not silently capped. The operation becomes
   `reconciliation_required` with `actual_base_micro_usd` set to the true cost and metadata
   recording `requestedBilledMicroUsd`, `reservedCeilingMicroUsd`, `overCeilingMicroUsd` and the
   safe charge policy (`hold_reservation_no_auto_settle_above_ceiling_until_reconciled`). No debit
   is posted until explicit reconciliation.
6. Execution failures are classified. Only an explicit `classifyExecutionFailure` result of
   `definitive_no_cost` releases the reservation. The default for a generic error or network
   timeout is `ambiguous`: the hold is retained, the operation becomes
   `reconciliation_required`, and the same reference cannot start provider work again.
7. A `reconciliation_required` operation retains its hold in run budget calculations and is
   excluded from automatic settlement or release recovery. Operators must reconcile the provider
   cost and charge policy explicitly.

Reusing a reference with different admission details returns `reference_conflict`; reusing a
started, settled, released or reconciliation-required operation for provider work returns
`billing_operation_conflict` before any Billing call or provider execution.

## Recovery and worker behavior

`recoverSpectraBillingOperations` recovers `reserving`, `reserved`, `release_pending` and
`settlement_pending` operations. Stale `in_flight` operations become `reconciliation_required`
instead of being released. Billing settlement failures keep `settlement_pending` for retry on
transient errors and move to `reconciliation_required` on permanent 400/404/409 responses. A
settlement replay uses the same reservation identity and returns Billing's original receipt.

## Budgets and `maxCostUsd` semantics

`limit.spectra.max_cost_usd` is published as **Run cost ceiling** and is enforced as a per-run
ceiling, not a workspace lifetime cap. Creating a run rejects a zero ceiling for a non-free target;
managed operation admission checks the run's remaining budget against the marked-up reservation;
the non-managed worker circuit breaker checks the current run's reported cost before execution.

The per-run budget used is:

- settled wallet charges (receipt `chargedMicroUsd`, falling back to billed amount) for all
  operations in the run;
- active holds (`reserving`, `reserved`, `in_flight`, `settlement_pending`, `release_pending`,
  `reconciliation_required`) for parallel work;
- reported `trial.cost_usd` only for trials with no managed `target` operation. This retains an
  external target's analytics cost beside a separately managed grader while excluding a managed
  target's base cost because its marked-up wallet charge already represents it.

Workspace/account monthly spend caps remain central Billing `billing.spend_caps`, enforced during
credit reservation. Spectra does not derive a lifetime workspace cap from `maxCostUsd`.

## Funding and entitlement preservation

Nexus requests already settled by Cloud and BYOK targets incur zero additional Spectra debit and
preserve the upstream charge reference. Fixture and external targets are not wallet-billed. The
15% markup applies once to managed operations. Core payer mapping keeps the Core organization id as
the Billing tenant and the local Spectra workspace id for caps and attribution; existing Spectra
Core entitlement and grace behavior is unchanged.

## Verification

- Memory unit coverage in `products/spectra/api/tests/billing-settlement.test.ts`: funding
  provenance, 15% markup once, zero cost, definitive versus ambiguous failure, unknown cost,
  over-ceiling reconciliation, replay conflicts, per-run budget aggregation and worker fail-closed
  grader behavior.
- Fake Billing HTTP server plus real PostgreSQL and real `BillingClient` transport in
  `products/spectra/api/tests/billing-charge-postgres.test.ts`: fake Billing responses only;
  includes Nexus/BYOK exemption, managed settlement recovery, mixed target/grader budget
  aggregation, unknown/over-ceiling/ambiguous persistence and replay conflicts.
- Real Billing API plus isolated Billing and Spectra PostgreSQL databases in
  `products/spectra/api/tests/billing-real-billing-api.postgres.test.ts`: settlement
  acknowledgement loss after Billing commit, replay without a second provider call or debit,
  reservation/wallet/ledger/usage effects, and conflicting settlement replay 409.
- Core tenant mapping and Nexus target coverage remain in
  `billing-tenant-mapping.test.ts` and `nexus-target.test.ts`.

## Release record

```text
Change: Make Spectra billing helper scope explicit, fail closed on unknown/over-ceiling managed cost and ambiguous execution failures, persist reconciliation holds, fix funding-specific per-run budget aggregation, and add real Billing API + isolated PostgreSQL settlement replay coverage.
Owner: iamenochchirima
Risk: standard
Affected services and user surfaces: Spectra API worker/store/billing helpers and schema 012; central Billing reservation/settlement calls made by managed helpers (no production managed caller yet).
Platform release version or release ID: pending; local implementation and verification only, not deployed.
API/schema/migration changes: existing additive Spectra migration 012_billing_operations.sql (billing_operations table, runs billed/reserved columns, trials billing jsonb). No destructive change. Billing schema unchanged.
Feature flag or rollout method: no feature flag; production worker behavior remains non-billed for current targets and fails closed for unresolved managed graders. Managed helper route is not exposed.
Analytics events and success metrics: not applicable; no new Analytics contract event. Success is zero Spectra wallet debit for fixture/external/BYOK/Cloud-settled Nexus work, one marked-up managed debit when measured cost is within ceiling, and explicit reconciliation state for unknown/over-ceiling/ambiguous outcomes.
Logs, metrics, dashboards, and alerts: operation rows persist status, bounded last_error, metadata reconciliation reasons and safe charge policy; existing worker structured errors surface fail-closed codes. No new dashboard or alert.
User, API, internal, and operational documentation: this document, central-billing.md and the subscription sandbox catalog matrix updated.
Validation evidence: see commit verification record; Node 24 focused Spectra billing, PostgreSQL and real Billing API tests plus typecheck and boundaries.
Rollback or disable plan: revert the code change; migration 012 is additive and can remain in place. Existing reconciliation_required operations and held reservations require explicit operator reconciliation before changing settlement behavior.
Post-release review date: not applicable until a production managed caller is wired or migration is deployed.
```
