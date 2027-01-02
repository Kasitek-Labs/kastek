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

The Spectra API and worker can configure one server-side, bounded, Spectra-funded managed rubric
grader provider. The provider is opt-in through the complete `SPECTRA_MANAGED_GRADER_*` server
configuration; when it is unset, `llm_rubric` grading still fails closed with
`grader_funding_unresolved`.

- **Targets**: fixture targets are free; `http-json` targets use customer headers or workspace
  secrets and are external/BYOK; Nexus targets resolve provider credentials on Agent Server and are
  external/Cloud-settled or BYOK; `codex`/`opencode` runtime targets use operator or workspace
  credentials; environment targets resolve provider credentials outside the Spectra wallet. These
  paths call `chargeTrialWithWallet` with non-billable provenance and never reserve or debit the
  Spectra wallet. Nonzero reported target cost stays analytics data, and a Nexus upstream charge
  reference is preserved in trial billing provenance. Spectra-managed grader work never converts
  those targets into a second target debit.
- **Managed rubric grader**: `products/spectra/api/src/managed-grader.ts` implements the single
  provider consumed by the canonical async rubric judge (`gradeTrialWithJudge`). The worker
  configures it per trial with the workspace, tenant, run, trial, store and Billing client, and
  passes it through the Nexus native path, the hosted fixture/HTTP-json path, the runtime CLI path
  and environment execution. Deterministic graders and workflows with no `llm_rubric` grader keep
  their existing behavior and do not require a Billing client or entitlement snapshot.
- **Enforced bounds**: before the provider request, the worker rejects prompts over
  `SPECTRA_MANAGED_GRADER_MAX_PROMPT_CHARS` and over the conservative input token bound: content
  UTF-8 bytes plus the explicit configured `SPECTRA_MANAGED_GRADER_INPUT_TOKEN_OVERHEAD`
  (default 256) for chat message framing and model special tokens, which must stay within
  `SPECTRA_MANAGED_GRADER_MAX_INPUT_TOKENS`. It sends the fixed configured model and
  `max_tokens = SPECTRA_MANAGED_GRADER_MAX_OUTPUT_TOKENS`, and reserves the marked-up ceiling
  computed from the configured input/output rates and total maximum token bounds (so the input
  ceiling covers content plus framing/special tokens without a tokenizer dependency). After the
  provider responds, measured provider usage (`prompt_tokens`, `completion_tokens`) is the exact
  cost source. Before admission it resolves the current signed Billing snapshot with a forced
  refresh and requires active, trialing or grace access with `feature.spectra.access=true`.
  Admission checks the run's remaining budget atomically in the Spectra store under the
  workspace/run locks; missing Billing configuration or a failed freshness check fails closed
  before provider HTTP.
- **Settlement and durability**: base cost is metered from the configured per-million rates and
  the single `SPECTRA_AI_MARKUP_BPS` markup (default 1500 = 15%) is applied once by
  `chargeManagedGraderWithWallet`. Provider results are persisted in
  `spectra.workflow_records` (`collection = managed_grader_results`, id = operation reference)
  before settlement, bound to the original workspace, run, trial, grader key, provider, model,
  request hash (rubric, output and transcript digest) and original pricing snapshot. A retry or
  restart validates that binding before replaying a stored judge response, so a reused reference
  with a different rubric, output, model or original pricing cannot replay the wrong grade. On
  cache replay, an original `in_flight` operation with a persisted completed result is safely
  promoted to `settlement_pending` from the saved measured usage and the original operation's
  recorded markup and bounds/rates (never current worker config), then settled without repeating
  provider HTTP. Missing or invalid usage, usage beyond the original configured input/output
  bounds, persisted-cost mismatches, cost above the reserved ceiling, HTTP/network/ambiguous
  provider failures and settlement failures never fabricate a debit: they keep the reservation
  hold in `reconciliation_required` or `settlement_pending` as appropriate, and a persisted
  reconciliation result can promote an `in_flight` operation to `reconciliation_required` without
  charging. Ambiguous outcomes with no persisted result remain reconciliation-required, and the
  provider is never repeated blindly.
- **Managed helpers**: `chargeManagedOperation` and `chargeManagedGraderWithWallet` are no longer
  helper-only; the managed rubric provider is their production caller. They still fail closed
  unless explicit `spectra_managed` provenance, a Billing client, durable store admission and a
  positive marked-up ceiling are supplied.

Operation references keep target and grader charges separate:
`spectra:trial:<runId>:<trialId>` for a target and
`spectra:grader:<runId>:<trialId>:<graderKey>` for a grader. Each operation records product,
tenant, workspace, run, trial, funding source, charge owner, credential source, basis, markup,
upstream charge reference and provider metadata.

Spectra workspace responses (`/api/session`, `/api/workspaces`, workspace create/get/update)
expose the server-resolved `billingTenantId` and nullable `billingOrganizationId`. A Core-linked
workspace maps `billingOrganizationId` to the verified Core organization id; personal or locally
created standalone workspaces keep the local workspace id as the billing tenant and return
`null` for the Core organization. The local workspace id remains unchanged for product
attribution, and Spectra web billing links pass only `billingOrganizationId` as the Console
`org` parameter so an unlinked workspace cannot send a local id that Console might replace with
an unrelated organization.

## Managed helper lifecycle

1. Admission reserves the marked-up maximum atomically against the run budget. Billing
   `reserveCredits` uses the operation reference as the idempotency key and local workspace
   attribution under the resolved canonical tenant (Core organization id when mapped).
2. The caller supplies `maxBilledMicroUsd` or `maxBaseCostUsd`. The default markup is 15%
   (`SPECTRA_AI_MARKUP_BPS=1500`), applied once to measured base provider cost with ceiling
   rounding. `bounds` is caller-declared audit metadata for arbitrary callers; the production
   managed grader provider itself enforces model, input, output and prompt bounds before the HTTP
   call, while the reserved marked-up ceiling is the enforced billing budget.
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
   `reconciliation_required`, and the same reference cannot start provider work again. The
   managed grader provider never classifies provider HTTP/network failures as definitive and
   writes durable results before settlement so settlement retries replay without provider calls.
7. A `reconciliation_required` operation retains its hold in run budget calculations and is
   excluded from automatic settlement or release recovery. Operators must reconcile the provider
   cost and charge policy explicitly.

Reusing a reference with different admission details returns `reference_conflict`; reusing a
started, settled, released or reconciliation-required operation for provider work returns
`billing_operation_conflict` before any Billing call or provider execution.

## Recovery and worker behavior

`recoverSpectraBillingOperations` recovers `reserving`, `reserved`, `release_pending` and
`settlement_pending` operations. Cached judge replay promotes an original `in_flight` operation
when a valid persisted result with measured usage exists, using the original recorded pricing
basis and markup. Stale or ambiguous `in_flight` operations with no safe cached recovery become
`reconciliation_required` instead of being released. Settlement intent transitions are only
allowed from `in_flight`, so concurrent replay/recovery cannot overwrite committed settlement,
reconciliation or release state. Billing settlement failures keep `settlement_pending` for retry
on transient errors and move to `reconciliation_required` on permanent 400/404/409 responses. A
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
- Production managed grader coverage in `products/spectra/api/tests/managed-grader.test.ts`:
  HTTP run route -> worker -> provider HTTP fixture -> Billing calls with 15% markup once, exact
  provider request model/max_tokens/prompt bounds, forced freshness entitlement denial, missing
  Billing fail-closed, prompt-bound rejection before provider/billing, ambiguous provider failure
  hold, missing/over-bound usage reconciliation holds, durable result replay after settlement
  acknowledgement loss, fault injection precisely after provider result persistence before billing
  intent with cached in-flight recovery using original pricing/markup, reused-reference request
  binding rejection (rubric/output/model/pricing), cached crash reconciliation for missing/over-bound
  usage without auto-debit, configured framing/special-token overhead in input-bound validation and
  pricing, runtime CLI target reuse with BYOK target zero-debit, and case/concurrency run-route
  limits.
- Real Billing API plus isolated Billing and Spectra PostgreSQL databases in
  `products/spectra/api/tests/managed-grader.postgres.test.ts`: real run route with a Nexus target
  (nonzero reported target cost stays external/not billable with its upstream reference) and
  managed rubric grader producing exactly one marked-up grader debit, a real Billing/PostgreSQL
  crash after provider result persistence before settlement intent recovered on worker restart
  with current config deliberately changed while proving one ledger charge, one usage row and no
  provider repeat, parallel same-run managed grader calls where only the last-budget winner
  proceeds and the loser is rejected before provider HTTP, insufficient run budget rejected before
  provider HTTP with no hold, and settlement acknowledgement loss recovered on worker restart
  without repeating provider HTTP or debit.
- Existing helper coverage: fake Billing HTTP server plus real PostgreSQL in
  `billing-charge-postgres.test.ts`, real Billing API settlement replay in
  `billing-real-billing-api.postgres.test.ts`, and core tenant mapping/Nexus target coverage in
  `billing-tenant-mapping.test.ts` and `nexus-target.test.ts`.

## Release record

```text
Change: Wire one bounded Spectra-funded managed rubric grader provider through the canonical async rubric judge and worker execution paths, enforce server-side model/input/output/prompt/framing-overhead bounds and fresh entitlement admission before provider HTTP, meter settlement from measured provider usage with 15% markup once, persist request-bound durable provider results, recover original in-flight operations from saved measured usage and original pricing/markup after a crash before settlement intent, and retain reconciliation holds for missing/over-bound/over-ceiling/ambiguous outcomes without repeating provider work.
Owner: iamenochchirima
Risk: standard
Affected services and user surfaces: Spectra API worker/config/runtime/environment/Nexus/hosted execution and managed-grader billing callers; central Billing reservation/settlement and snapshot calls; vendored evals-host package (rubric judge pass-through).
Platform release version or release ID: pending; local implementation and verification only, not deployed.
API/schema/migration changes: no new schema migration; uses existing additive migration 012 billing_operations and existing workflow_records collection for request-bound durable provider results. Settlement-intent transitions are guarded to original in_flight operations in the existing store methods. Evals-host vendored tarball and lockfile integrity updated.
Feature flag or rollout method: opt-in server-only `SPECTRA_MANAGED_GRADER_*` configuration; leave unset to keep llm_rubric grading disabled. No browser exposure.
Analytics events and success metrics: not applicable; no new Analytics contract event. Success is one marked-up managed grader debit per delivered rubric call, zero extra Spectra target debit for Nexus/BYOK/external targets, and explicit reconciliation state for missing/over-bound/ambiguous cost.
Logs, metrics, dashboards, and alerts: billing operation rows persist status, bounded last_error, measured usage metadata and reconciliation reasons; durable provider result records retain judge responses without credentials. No new dashboard or alert.
User, API, internal, and operational documentation: this document and Spectra API/worker .env examples updated; central-billing.md and subscription sandbox catalog matrix remain owned by their existing package updates.
Validation evidence: Node 24 focused managed-grader memory and real Billing API/PostgreSQL suites including fault-injection crash recovery, request binding, token-overhead and no-provider-repeat checks, existing Spectra billing/nexus/config suites, typechecks, builds and internal docs verification are recorded in the commit message.

## Workspace billing-organization response

Change: Expose `billingTenantId` and nullable `billingOrganizationId` on Spectra workspace responses and use only the Core-mapped organization in Spectra's Console billing links. Owner: engineering. Risk: standard additive response contract; no migration. Affected surfaces: Spectra API session/workspace responses, Spectra web managed session types and App/Settings billing links. Analytics/logging/metrics: not applicable; no new events or fields in logs. Documentation: this document. Validation: Spectra API identity/mapping tests including real PostgreSQL plus Spectra web link unit tests and typechecks; Console deep-link coverage validates unverified organizations never fall back. Rollback: remove the additive workspace fields and restore the previous web link builder; no data migration or external state.
Rollback or disable plan: unset `SPECTRA_MANAGED_GRADER_*` and `SPECTRA_MANAGED_GRADER_API_KEY` to disable llm_rubric grading immediately, or revert the code commits; existing reconciliation_required operations and held reservations require explicit operator reconciliation before changing settlement behavior.
Post-release review date: 2027-04-01 or after first production managed grader deployment.
```

If the managed grader is enabled, the provider URL/model/rates and `SPECTRA_MANAGED_GRADER_*`
bounds are server-side deployment configuration only; never expose the API key or provider URL to
browser code. The local verification fixture is an external HTTP boundary only and no real model
spend is required for tests.
