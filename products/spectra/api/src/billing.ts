import { BillingClient, BillingRequestError } from "@kasitek-labs/server-support/billing-client";
import { TargetExecutionError } from "./engine.js";
import type { SpectraStore } from "./store/types.js";
import type {
  BillingOperationKind,
  BillingOperationRecord,
  TrialBillingProvenance,
} from "./types.js";

export type SpectraTargetKind = "fixture" | "http-json" | "nexus" | "codex" | "opencode";

export type SpectraFundingSource =
  | "free"
  | "external"
  | "customer_byok"
  | "already_settled"
  | "spectra_managed"
  | "unresolved";

export type SpectraChargeOwner = "none" | "spectra" | "cloud" | "customer" | "external";

export interface SpectraCostProvenance {
  operation: BillingOperationKind;
  fundingSource: SpectraFundingSource;
  chargeOwner: SpectraChargeOwner;
  /** How the credential was resolved, without storing credential values. */
  credentialSource: string;
  /** Human-readable basis for the ownership decision. */
  basis: string;
  upstreamReference?: string | null;
}

export function spectraBillingClient(
  env: NodeJS.ProcessEnv = process.env,
): BillingClient | null {
  return BillingClient.fromEnvironment("spectra", env);
}

export function spectraMarkupBps(env: NodeJS.ProcessEnv = process.env): number {
  const raw = (env.SPECTRA_AI_MARKUP_BPS ?? "").trim();
  if (!raw) return 1500;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return 1500;
  return Math.max(0, Math.min(10_000, Math.round(parsed)));
}

export function applyMarkupMicroUsd(
  baseMicroUsd: bigint,
  markupBps: number,
): bigint {
  if (baseMicroUsd <= 0n) return 0n;
  const clamped = Math.max(0, Math.min(10_000, Math.round(markupBps)));
  return (baseMicroUsd * BigInt(10_000 + clamped) + 9_999n) / 10_000n;
}

export function usdToMicroUsd(usd: number): bigint {
  if (!Number.isFinite(usd) || usd <= 0) return 0n;
  return BigInt(Math.max(0, Math.round(usd * 1_000_000)));
}

export function microUsdToUsd(microUsd: string | bigint): number {
  const value = typeof microUsd === "bigint" ? microUsd : BigInt(microUsd || "0");
  return Number(value) / 1_000_000;
}

export function maxBilledCeilingMicroUsd(maxBaseCostUsd: number, markupBps: number): bigint {
  if (!Number.isFinite(maxBaseCostUsd) || maxBaseCostUsd <= 0) return 0n;
  return applyMarkupMicroUsd(usdToMicroUsd(maxBaseCostUsd), markupBps);
}

export function targetOperationReference(runId: string, trialId: string): string {
  return `spectra:trial:${runId}:${trialId}`;
}

export function graderOperationReference(runId: string, trialId: string, graderKey = "primary"): string {
  return `spectra:grader:${runId}:${trialId}:${graderKey}`;
}

export interface ResolveTargetProvenanceInput {
  kind: SpectraTargetKind;
  /** Actual credential resolution path, never a secret value. */
  credentialSource?: string;
  upstreamReference?: string | null;
}

/**
 * Spectra currently supplies no platform-funded model credentials for any
 * target. HTTP targets use customer headers/secrets, Nexus targets resolve
 * provider credentials (BYOK or Cloud-managed inference) on the Agent Server,
 * runtime CLI targets use operator-supplied host credentials, and environment
 * providers resolve workspace secrets or remote server credentials. Reported
 * target cost is therefore analytics/run-safety data, never authority for a
 * Spectra wallet debit.
 */
export function resolveTargetCostProvenance(input: ResolveTargetProvenanceInput): SpectraCostProvenance {
  if (input.kind === "fixture") {
    return {
      operation: "target",
      fundingSource: "free",
      chargeOwner: "none",
      credentialSource: "none",
      basis: "fixture_no_provider_call",
      ...(input.upstreamReference ? { upstreamReference: input.upstreamReference } : {}),
    };
  }
  if (input.kind === "http-json") {
    const credentialSource = input.credentialSource ?? "target_headers_or_workspace_secret";
    const byok = credentialSource === "workspace_secret_ref" || credentialSource === "workspace_secret";
    return {
      operation: "target",
      fundingSource: byok ? "customer_byok" : "external",
      chargeOwner: "none",
      credentialSource,
      basis: byok ? "customer_workspace_secret" : "external_http_target",
      ...(input.upstreamReference ? { upstreamReference: input.upstreamReference } : {}),
    };
  }
  if (input.kind === "nexus") {
    return {
      operation: "target",
      fundingSource: "external",
      chargeOwner: "none",
      credentialSource: input.credentialSource ?? "agent_server_connection",
      basis: "agent_server_provider_or_cloud_settled",
      ...(input.upstreamReference ? { upstreamReference: input.upstreamReference } : {}),
    };
  }
  // codex / opencode runtime CLI targets use host/operator credentials or
  // workspace secrets forwarded into an isolated environment. Spectra does not
  // issue a managed provider credential for them.
  return {
    operation: "target",
    fundingSource: "customer_byok",
    chargeOwner: "none",
    credentialSource: input.credentialSource ?? "operator_supplied_runtime_credential",
    basis: "runtime_cli_operator_or_workspace_credential",
    ...(input.upstreamReference ? { upstreamReference: input.upstreamReference } : {}),
  };
}

const DETERMINISTIC_GRADER_TYPES = new Set([
  "contains",
  "equals",
  "regex",
  "text",
  "tool_calls",
  "outcome_state",
  "transcript_limits",
  "approval_behavior",
  "effect_receipts",
  "json_schema",
]);

export function resolveGraderCostProvenance(input: {
  graderType?: string;
  managed?: boolean;
  upstreamReference?: string | null;
}): SpectraCostProvenance {
  const type = (input.graderType ?? "text").trim();
  if (!input.managed && DETERMINISTIC_GRADER_TYPES.has(type)) {
    return {
      operation: "grader",
      fundingSource: "free",
      chargeOwner: "none",
      credentialSource: "local_deterministic_grader",
      basis: `deterministic_${type}_grader`,
      ...(input.upstreamReference ? { upstreamReference: input.upstreamReference } : {}),
    };
  }
  if (input.managed) {
    return {
      operation: "grader",
      fundingSource: "spectra_managed",
      chargeOwner: "spectra",
      credentialSource: "spectra_managed_grader_provider",
      basis: "spectra_owned_managed_grader",
      ...(input.upstreamReference ? { upstreamReference: input.upstreamReference } : {}),
    };
  }
  return {
    operation: "grader",
    fundingSource: "unresolved",
    chargeOwner: "none",
    credentialSource: "unconfigured_managed_grader",
    basis: "managed_grader_provider_not_configured",
    ...(input.upstreamReference ? { upstreamReference: input.upstreamReference } : {}),
  };
}

export function deterministicGraderProvenance(grader: { type?: string } | undefined): SpectraCostProvenance {
  return resolveGraderCostProvenance({ graderType: grader?.type });
}

export function billingSummaryFromOperation(
  operation: BillingOperationRecord,
  fallback: { basis?: string; upstreamChargeReference?: string | null } = {},
): TrialBillingProvenance {
  const pricingBasis = typeof operation.metadata.pricingBasis === "string"
    ? operation.metadata.pricingBasis
    : undefined;
  return {
    operationKind: operation.operationKind,
    fundingSource: operation.fundingSource,
    chargeOwner: operation.chargeOwner,
    credentialSource: operation.credentialSource,
    ...(fallback.basis ? { basis: fallback.basis } : {}),
    reference: operation.reference,
    upstreamChargeReference: operation.upstreamChargeReference ?? fallback.upstreamChargeReference ?? null,
    status: operation.status,
    reservationId: operation.reservationId,
    reservedMicroUsd: operation.reservedMicroUsd,
    ...(operation.actualBaseMicroUsd ? { actualBaseMicroUsd: operation.actualBaseMicroUsd } : {}),
    ...(operation.billedMicroUsd ? { billedMicroUsd: operation.billedMicroUsd } : {}),
    ...(pricingBasis ? { pricingBasis } : {}),
    ...(operation.lastError ? { lastError: operation.lastError } : {}),
    ...(operation.receipt ? { receipt: operation.receipt } : {}),
  };
}

function nonBillableSummary(
  provenance: SpectraCostProvenance,
  reference: string,
  upstreamReference?: string | null,
): TrialBillingProvenance {
  return {
    operationKind: provenance.operation,
    fundingSource: provenance.fundingSource,
    chargeOwner: provenance.chargeOwner,
    credentialSource: provenance.credentialSource,
    basis: provenance.basis,
    reference,
    upstreamChargeReference: upstreamReference ?? provenance.upstreamReference ?? null,
    status: "not_billable",
  };
}

export interface BilledOperationOutcome<T> {
  result: T;
  /** Reported cost for analytics/run safety only. */
  reportedCostUsd?: number;
  /** Trusted base provider cost for a Spectra-managed operation. */
  actualBaseCostUsd?: number;
  actualBaseMicroUsd?: bigint;
  /** Provider/receipt identifier for reconciliation, never a credential. */
  upstreamChargeReference?: string;
  /** Where the trusted paid cost came from (for example provider_reported_usage). */
  costSource?: string;
  /**
   * Explicit reconciliation outcome for a delivered operation whose cost or
   * bounds cannot be settled automatically. The provider result is returned to
   * the caller, but the reservation hold is retained without a settle/release.
   */
  reconciliation?: {
    error: string;
    reason: string;
    pricingBasis?: string;
    actualBaseMicroUsd?: bigint;
    metadata?: Record<string, unknown>;
  };
}

export interface ExecuteBilledOperationOptions<T> {
  store?: SpectraStore;
  billing: BillingClient | null;
  markupBps: number;
  tenantId: string;
  workspaceId: string;
  runId: string;
  trialId: string;
  operationKind: BillingOperationKind;
  reference: string;
  provenance: SpectraCostProvenance;
  /** Credible marked-up maximum for a Spectra-funded operation. */
  maxBilledMicroUsd?: bigint;
  /**
   * Optional caller-declared execution metadata (for example model,
   * maxOutputTokens or maxSteps). Stored for audit only; this helper does not
   * validate or enforce those fields. The reserved marked-up ceiling is the
   * enforced budget.
   */
  bounds?: Record<string, unknown>;
  maxRunCostUsd?: number;
  currentRunCostUsd?: number;
  metadata?: Record<string, unknown>;
  onBilling?: (summary: TrialBillingProvenance) => void;
  /**
   * Classify an execute() failure. Only `definitive_no_cost` releases the
   * reservation. The default is `ambiguous`: retain the hold and require
   * reconciliation because provider delivery or cost may be unknown.
   */
  classifyExecutionFailure?: (error: unknown) => BillingExecutionFailureDisposition;
  /** Test-only fault seam after provider result persistence before any billing intent. */
  faultInjection?: {
    afterProviderResultPersistedBeforeIntent?: (info: { reference: string }) => void | Promise<void>;
  };
  execute: () => Promise<BilledOperationOutcome<T>>;
}

export type BillingExecutionFailureDisposition = "definitive_no_cost" | "ambiguous";

export interface ExecuteBilledOperationResult<T> {
  result: T;
  billedMicroUsd: bigint;
  provenance: SpectraCostProvenance;
  billing: TrialBillingProvenance;
  reportedCostUsd: number;
}

function boundedError(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : fallback;
  return message.slice(0, 500);
}

function isPermanentBillingError(error: unknown): boolean {
  return error instanceof BillingRequestError && [400, 404, 409].includes(error.status);
}

function finiteCost(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
}

function measuredBaseCostMicroUsd(outcome: BilledOperationOutcome<unknown>): bigint | undefined {
  if (outcome.actualBaseMicroUsd !== undefined) {
    return typeof outcome.actualBaseMicroUsd === "bigint" && outcome.actualBaseMicroUsd >= 0n
      ? outcome.actualBaseMicroUsd
      : undefined;
  }
  if (outcome.actualBaseCostUsd !== undefined) {
    if (
      typeof outcome.actualBaseCostUsd !== "number" ||
      !Number.isFinite(outcome.actualBaseCostUsd) ||
      outcome.actualBaseCostUsd < 0
    ) {
      return undefined;
    }
    return usdToMicroUsd(outcome.actualBaseCostUsd);
  }
  return undefined;
}

function classifyExecutionFailureSafely(
  classifier: ((error: unknown) => BillingExecutionFailureDisposition) | undefined,
  error: unknown,
): BillingExecutionFailureDisposition {
  if (!classifier) return "ambiguous";
  try {
    return classifier(error) === "definitive_no_cost" ? "definitive_no_cost" : "ambiguous";
  } catch {
    return "ambiguous";
  }
}

function assertRunSafetyBudget(input: {
  maxRunCostUsd?: number;
  currentRunCostUsd?: number;
  provenance: SpectraCostProvenance;
}): void {
  const max = input.maxRunCostUsd;
  if (max === undefined || !Number.isFinite(max) || max < 0) return;
  const current = finiteCost(input.currentRunCostUsd);
  if (max <= 0 && input.provenance.fundingSource !== "free") {
    throw new TargetExecutionError(
      "run_cost_limit_exceeded",
      "Run cost limit is $0.00; non-free work is blocked before execution",
    );
  }
  if (max > 0 && current >= max) {
    throw new TargetExecutionError(
      "run_cost_limit_exceeded",
      `Run reached its $${max.toFixed(2)} cost limit`,
    );
  }
}

export async function executeBilledOperation<T>(
  options: ExecuteBilledOperationOptions<T>,
): Promise<ExecuteBilledOperationResult<T>> {
  const { provenance, reference } = options;

  if (provenance.chargeOwner !== "spectra") {
    if (provenance.fundingSource === "unresolved") {
      throw new TargetExecutionError(
        "funding_unresolved",
        `Operation funding source is unresolved (${provenance.basis}); refusing to spend`,
      );
    }
    assertRunSafetyBudget(options);
    const outcome = await options.execute();
    const reportedCostUsd = finiteCost(outcome.reportedCostUsd ?? outcome.actualBaseCostUsd);
    const upstreamReference = outcome.upstreamChargeReference ?? provenance.upstreamReference ?? null;
    const summary = nonBillableSummary(
      { ...provenance, ...(upstreamReference ? { upstreamReference } : {}) },
      reference,
      upstreamReference,
    );
    options.onBilling?.(summary);
    return {
      result: outcome.result,
      billedMicroUsd: 0n,
      provenance: { ...provenance, ...(upstreamReference ? { upstreamReference } : {}) },
      billing: summary,
      reportedCostUsd,
    };
  }

  if (provenance.fundingSource !== "spectra_managed") {
    throw new TargetExecutionError(
      "funding_unresolved",
      "Spectra charge ownership requires explicit spectra_managed funding provenance",
    );
  }
  if (!options.billing) {
    throw new TargetExecutionError(
      "billing_unavailable",
      "Spectra managed operation requires the Billing service; refusing unmetered spend",
    );
  }
  if (!options.store) {
    throw new TargetExecutionError(
      "billing_unavailable",
      "Spectra managed operation requires durable store admission",
    );
  }
  const maxBilled = options.maxBilledMicroUsd ?? 0n;
  if (maxBilled <= 0n) {
    throw new TargetExecutionError(
      "invalid_budget",
      "Spectra managed operation requires an explicit positive maximum budget",
    );
  }
  const bounds = options.bounds ?? {};

  const store = options.store;
  const billing = options.billing;
  const markupBps = Math.max(0, Math.min(10_000, Math.round(options.markupBps)));
  const metadata: Record<string, unknown> = {
    ...(options.metadata ?? {}),
    runId: options.runId,
    trialId: options.trialId,
    operationKind: options.operationKind,
    fundingSource: provenance.fundingSource,
    chargeOwner: provenance.chargeOwner,
    credentialSource: provenance.credentialSource,
    basis: provenance.basis,
    markupBps,
    bounds,
  };

  const admission = await store.admitBillingOperation({
    reference,
    workspaceId: options.workspaceId,
    runId: options.runId,
    trialId: options.trialId,
    operationKind: options.operationKind,
    tenantId: options.tenantId,
    fundingSource: provenance.fundingSource,
    chargeOwner: provenance.chargeOwner,
    credentialSource: provenance.credentialSource,
    meterKey: "spectra_ai_cost",
    reservedMicroUsd: maxBilled.toString(),
    markupBps,
    upstreamChargeReference: provenance.upstreamReference ?? null,
    metadata,
  });
  if (!admission.admitted || !admission.operation) {
    const reason = admission.rejectionReason ?? "run_cost_limit_exceeded";
    if (reason === "run_cost_limit_exceeded" || reason === "workspace_cost_limit_exceeded") {
      throw new TargetExecutionError(
        "run_cost_limit_exceeded",
        `Spectra run budget cannot admit $${microUsdToUsd(maxBilled).toFixed(6)} of managed work` +
          (admission.remainingRunMicroUsd !== undefined
            ? ` (remaining $${microUsdToUsd(admission.remainingRunMicroUsd).toFixed(6)})`
            : ""),
      );
    }
    if (reason === "cancelled") {
      throw new TargetExecutionError("cancelled", "Run was cancelled before managed operation admission");
    }
    throw new TargetExecutionError("billing_operation_conflict", "Billing operation reference is already in use with different details");
  }

  let operation = admission.operation;
  if (operation.status === "settled" || operation.status === "released" || operation.status === "reconciliation_required") {
    throw new TargetExecutionError(
      "billing_operation_conflict",
      `Billing operation ${reference} is already ${operation.status}`,
    );
  }

  // Confirm the Billing reservation once using the durable operation reference.
  if (!operation.reservationId) {
    let reservation;
    try {
      reservation = await billing.reserveCredits({
        tenantId: options.tenantId,
        workspaceId: options.workspaceId,
        amountMicroUsd: maxBilled.toString(),
        idempotencyKey: reference,
        reference,
        ttlSeconds: 900,
        metadata,
      });
    } catch (error) {
      await store
        .markBillingOperationReserveFailed(reference, {
          definitive: false,
          error: boundedError(error, "Could not reserve AI credits"),
        })
        .catch(() => undefined);
      throw new TargetExecutionError(
        "billing_unavailable",
        error instanceof Error ? error.message : "Could not reserve AI credits",
      );
    }
    if (!reservation.reserved || !reservation.reservationId) {
      await store
        .markBillingOperationReserveFailed(reference, {
          definitive: true,
          reason: reservation.rejectionReason ?? "reservation_rejected",
        })
        .catch(() => undefined);
      const reason =
        reservation.rejectionReason === "spend_cap_exceeded"
          ? "Monthly AI spend cap reached for Spectra"
          : "Insufficient AI wallet credits to run this evaluation operation";
      throw new TargetExecutionError("insufficient_credits", reason);
    }
    operation = await store.markBillingOperationReserved(reference, {
      reservationId: reservation.reservationId,
      reservedMicroUsd: reservation.reservedMicroUsd,
    });
    if (operation.status !== "reserved" && operation.status !== "in_flight") {
      if (operation.status === "release_pending") {
        await releaseBillingOperation({
          store,
          billing,
          operation: { ...operation, releaseReason: operation.releaseReason ?? "run_cancelled_before_execution" },
        }).catch(() => undefined);
      } else if (operation.status === "reserving") {
        // A concurrent cancellation may have changed the state; release the
        // confirmed Billing hold instead of starting provider work.
        await billing.releaseCreditReservation(reservation.reservationId, {
          tenantId: options.tenantId,
          reason: "run_cancelled_before_execution",
        }).catch(() => undefined);
        await store.markBillingOperationReleased(reference, { reason: "run_cancelled_before_execution" }).catch(() => undefined);
      }
      throw new TargetExecutionError(
        "cancelled",
        `Billing operation ${reference} was cancelled or released before execution`,
      );
    }
  }

  const started = await store.startBillingOperationExecution(reference);
  if (!started.started || !started.operation) {
    if (started.reason === "cancelled" || started.reason === "not_running") {
      await store.markBillingOperationReleasePending(reference, {
        reason: started.reason === "cancelled" ? "run_cancelled_before_execution" : "trial_not_running",
      }).catch(() => undefined);
      const pending = await store.getBillingOperation(reference).catch(() => null);
      if (pending) await releaseBillingOperation({ store, billing, operation: pending }).catch(() => undefined);
      throw new TargetExecutionError(
        started.reason === "cancelled" ? "cancelled" : "worker_error",
        started.reason === "cancelled"
          ? "Run was cancelled before managed operation execution"
          : "Trial is no longer running before managed operation execution",
      );
    }
    if (started.reason === "already_started") {
      throw new TargetExecutionError(
        "billing_operation_conflict",
        `Billing operation ${reference} was already started`,
      );
    }
    throw new TargetExecutionError("billing_operation_conflict", `Billing operation ${reference} could not start`);
  }
  operation = started.operation;
  options.onBilling?.(billingSummaryFromOperation(operation));

  let outcome: BilledOperationOutcome<T>;
  try {
    outcome = await options.execute();
  } catch (error) {
    const disposition = classifyExecutionFailureSafely(options.classifyExecutionFailure, error);
    if (disposition === "definitive_no_cost") {
      await store
        .markBillingOperationReleasePending(reference, { reason: "execution_failed_definitive_no_cost" })
        .catch(() => undefined);
      const pending = await store.getBillingOperation(reference).catch(() => null);
      if (pending) await releaseBillingOperation({ store, billing, operation: pending }).catch(() => undefined);
      const released = await store.getBillingOperation(reference).catch(() => null);
      if (released) options.onBilling?.(billingSummaryFromOperation(released));
      throw error;
    }
    // A generic failure or timeout can happen after provider delivery. Keep
    // the reservation hold and require reconciliation instead of releasing
    // funds or allowing a blind retry of the same operation reference.
    const reconciliation = await store
      .markBillingOperationReconciliationRequired(reference, {
        error: `Ambiguous managed execution outcome after dispatch; hold retained for reconciliation: ${boundedError(error, "execution outcome ambiguous")}`,
        metadata: {
          reconciliationReason: "ambiguous_execution_outcome",
          safeChargePolicy: "hold_reservation_no_auto_release_or_settle_until_reconciled",
        },
      })
      .catch(() => null);
    const current = reconciliation ?? (await store.getBillingOperation(reference).catch(() => null));
    if (current) options.onBilling?.(billingSummaryFromOperation(current));
    throw error;
  }

  const actualBaseMicroUsd = measuredBaseCostMicroUsd(outcome);
  const upstreamReference = outcome.upstreamChargeReference ?? provenance.upstreamReference ?? null;
  const reportedCostUsd = finiteCost(outcome.reportedCostUsd ?? outcome.actualBaseCostUsd);

  // Fault-injection boundary used by crash-recovery tests: provider work is
  // persisted but no settlement/reconciliation/release intent is committed.
  if (options.faultInjection?.afterProviderResultPersistedBeforeIntent) {
    await options.faultInjection.afterProviderResultPersistedBeforeIntent({ reference });
  }

  if (outcome.reconciliation) {
    const reconciliation = await store
      .markBillingOperationReconciliationRequired(reference, {
        error: outcome.reconciliation.error,
        ...(outcome.reconciliation.actualBaseMicroUsd !== undefined
          ? { actualBaseMicroUsd: outcome.reconciliation.actualBaseMicroUsd.toString() }
          : {}),
        ...(outcome.reconciliation.pricingBasis ? { pricingBasis: outcome.reconciliation.pricingBasis } : {}),
        metadata: {
          reconciliationReason: outcome.reconciliation.reason,
          reservedCeilingMicroUsd: maxBilled.toString(),
          ...(outcome.reconciliation.pricingBasis ? { pricingBasis: outcome.reconciliation.pricingBasis } : {}),
          ...(outcome.reconciliation.actualBaseMicroUsd !== undefined
            ? { actualBaseMicroUsd: outcome.reconciliation.actualBaseMicroUsd.toString() }
            : {}),
          ...(upstreamReference ? { upstreamChargeReference: upstreamReference } : {}),
          safeChargePolicy: "hold_reservation_no_auto_settle_until_reconciled",
          ...(outcome.reconciliation.metadata ?? {}),
        },
      })
      .catch(() => null);
    const current = reconciliation ?? (await store.getBillingOperation(reference).catch(() => null)) ?? operation;
    const summary = billingSummaryFromOperation(current, {
      basis: provenance.basis,
      upstreamChargeReference: upstreamReference,
    });
    options.onBilling?.(summary);
    return {
      result: outcome.result,
      billedMicroUsd: 0n,
      provenance: { ...provenance, ...(upstreamReference ? { upstreamReference } : {}) },
      billing: summary,
      reportedCostUsd,
    };
  }

  if (actualBaseMicroUsd === undefined) {
    // A reservation is not a measured cost. Persist the delivered operation as
    // unresolved with its hold retained; do not fabricate a debit from the
    // reserved ceiling and do not allow the provider call to be repeated.
    const reconciliation = await store
      .markBillingOperationReconciliationRequired(reference, {
        error: "Provider operation succeeded without measured provider cost; hold retained for reconciliation",
        pricingBasis: "actual_usage_unavailable",
        metadata: {
          reconciliationReason: "actual_cost_missing",
          pricingBasis: "actual_usage_unavailable",
          reservedCeilingMicroUsd: maxBilled.toString(),
          ...(outcome.costSource ? { costSource: outcome.costSource } : {}),
          ...(outcome.reportedCostUsd !== undefined ? { reportedCostUsd } : {}),
          ...(upstreamReference ? { upstreamChargeReference: upstreamReference } : {}),
          safeChargePolicy: "hold_reservation_no_fabricated_debit_until_reconciled",
        },
      })
      .catch(() => null);
    const current = reconciliation ?? (await store.getBillingOperation(reference).catch(() => null)) ?? operation;
    const summary = billingSummaryFromOperation(current, {
      basis: provenance.basis,
      upstreamChargeReference: upstreamReference,
    });
    options.onBilling?.(summary);
    return {
      result: outcome.result,
      billedMicroUsd: 0n,
      provenance: { ...provenance, ...(upstreamReference ? { upstreamReference } : {}) },
      billing: summary,
      reportedCostUsd,
    };
  }

  const requestedBilled = applyMarkupMicroUsd(actualBaseMicroUsd, markupBps);
  if (requestedBilled > maxBilled) {
    // Never silently cap a measured over-ceiling cost. Record the true cost
    // and required charge, keep the hold, and require explicit reconciliation.
    const overCeilingMicroUsd = requestedBilled - maxBilled;
    const reconciliation = await store
      .markBillingOperationReconciliationRequired(reference, {
        error: `Measured provider cost requires ${requestedBilled} micro-USD, exceeding reserved ceiling ${maxBilled} micro-USD; explicit reconciliation required`,
        actualBaseMicroUsd: actualBaseMicroUsd.toString(),
        pricingBasis: outcome.costSource ?? "provider_reported",
        metadata: {
          reconciliationReason: "actual_cost_exceeds_reserved_ceiling",
          pricingBasis: outcome.costSource ?? "provider_reported",
          actualBaseMicroUsd: actualBaseMicroUsd.toString(),
          requestedBilledMicroUsd: requestedBilled.toString(),
          reservedCeilingMicroUsd: maxBilled.toString(),
          overCeilingMicroUsd: overCeilingMicroUsd.toString(),
          ...(outcome.costSource ? { costSource: outcome.costSource } : {}),
          ...(upstreamReference ? { upstreamChargeReference: upstreamReference } : {}),
          safeChargePolicy: "hold_reservation_no_auto_settle_above_ceiling_until_reconciled",
        },
      })
      .catch(() => null);
    const current = reconciliation ?? (await store.getBillingOperation(reference).catch(() => null)) ?? operation;
    const summary = billingSummaryFromOperation(current, {
      basis: provenance.basis,
      upstreamChargeReference: upstreamReference,
    });
    options.onBilling?.(summary);
    return {
      result: outcome.result,
      billedMicroUsd: 0n,
      provenance: { ...provenance, ...(upstreamReference ? { upstreamReference } : {}) },
      billing: summary,
      reportedCostUsd,
    };
  }

  if (requestedBilled === 0n) {
    await store
      .markBillingOperationReleasePending(reference, { reason: "zero_cost_operation" })
      .catch(() => undefined);
    const pending = await store.getBillingOperation(reference).catch(() => null);
    if (pending) await releaseBillingOperation({ store, billing, operation: pending }).catch(() => undefined);
    const released = await store.getBillingOperation(reference).catch(() => null);
    const summary = released
      ? billingSummaryFromOperation(released, { basis: provenance.basis, upstreamChargeReference: upstreamReference })
      : nonBillableSummary(provenance, reference, upstreamReference);
    options.onBilling?.(summary);
    return {
      result: outcome.result,
      billedMicroUsd: 0n,
      provenance: { ...provenance, ...(upstreamReference ? { upstreamReference } : {}) },
      billing: summary,
      reportedCostUsd,
    };
  }

  const pricingBasis = outcome.costSource ?? "provider_reported";
  operation = await store.markBillingOperationSettlementPending(reference, {
    billedMicroUsd: requestedBilled.toString(),
    actualBaseMicroUsd: actualBaseMicroUsd.toString(),
    pricingBasis,
    metadata: {
      ...(outcome.costSource ? { costSource: outcome.costSource } : {}),
      ...(upstreamReference ? { upstreamChargeReference: upstreamReference } : {}),
    },
  });
  options.onBilling?.(billingSummaryFromOperation(operation, { basis: provenance.basis, upstreamChargeReference: upstreamReference }));
  if (operation.status === "settlement_pending") {
    await settleBillingOperation({ store, billing, operation }).catch(() => undefined);
  }
  const settled = await store.getBillingOperation(reference).catch(() => null);
  const finalOperation = settled ?? operation;
  const summary = billingSummaryFromOperation(finalOperation, {
    basis: provenance.basis,
    upstreamChargeReference: upstreamReference,
  });
  options.onBilling?.(summary);
  return {
    result: outcome.result,
    billedMicroUsd: requestedBilled,
    provenance: { ...provenance, ...(upstreamReference ? { upstreamReference } : {}) },
    billing: summary,
    reportedCostUsd,
  };
}

export async function settleBillingOperation(input: {
  store: SpectraStore;
  billing: BillingClient;
  operation: BillingOperationRecord;
}): Promise<{ settled: boolean; operation: BillingOperationRecord }> {
  const { store, billing, operation } = input;
  if (operation.status === "reconciliation_required") {
    return { settled: false, operation };
  }
  if (!operation.reservationId || !operation.billedMicroUsd) {
    const updated = await store.markBillingOperationReconciliationRequired(operation.reference, {
      error: "Billing operation is missing its reservation or priced amount",
    });
    return { settled: false, operation: updated };
  }
  let result;
  try {
    result = await billing.settleCreditReservation(operation.reservationId, {
      tenantId: operation.tenantId,
      workspaceId: operation.workspaceId,
      actualMicroUsd: operation.billedMicroUsd,
      meterKey: operation.meterKey,
      reference: operation.reference,
      metadata: {
        ...operation.metadata,
        operationKind: operation.operationKind,
        fundingSource: operation.fundingSource,
        chargeOwner: operation.chargeOwner,
        credentialSource: operation.credentialSource,
        markupBps: operation.markupBps,
        ...(operation.actualBaseMicroUsd ? { baseCostMicroUsd: operation.actualBaseMicroUsd } : {}),
      },
    });
  } catch (error) {
    const message = boundedError(error, "settlement failed");
    const updated = isPermanentBillingError(error)
      ? await store.markBillingOperationReconciliationRequired(operation.reference, { error: message })
      : await store.markBillingOperationAttemptFailed(operation.reference, { error: message });
    return { settled: false, operation: updated };
  }
  const receipt = {
    settled: result.settled,
    replayed: result.replayed,
    reservationId: result.reservationId,
    status: result.status,
    chargedMicroUsd: result.chargedMicroUsd,
    shortfallMicroUsd: result.shortfallMicroUsd,
    balance: result.balance,
    ledgerId: result.ledgerId,
  };
  const updated = await store.markBillingOperationSettled(operation.reference, {
    receipt,
    billedMicroUsd: result.chargedMicroUsd,
  });
  return { settled: true, operation: updated };
}

export async function releaseBillingOperation(input: {
  store: SpectraStore;
  billing: BillingClient;
  operation: BillingOperationRecord;
}): Promise<{ released: boolean; operation: BillingOperationRecord }> {
  const { store, billing, operation } = input;
  if (!operation.reservationId) {
    const updated = await store.markBillingOperationReleased(operation.reference, {
      reason: operation.releaseReason ?? "released_without_reservation",
    });
    return { released: true, operation: updated };
  }
  try {
    await billing.releaseCreditReservation(operation.reservationId, {
      tenantId: operation.tenantId,
      reason: operation.releaseReason ?? "released",
    });
  } catch (error) {
    if (error instanceof BillingRequestError && error.status === 404) {
      const updated = await store.markBillingOperationReleased(operation.reference, {
        reason: operation.releaseReason ?? "reservation_not_found",
      });
      return { released: true, operation: updated };
    }
    const message = boundedError(error, "release failed");
    const updated = isPermanentBillingError(error)
      ? await store.markBillingOperationReconciliationRequired(operation.reference, { error: message })
      : await store.markBillingOperationAttemptFailed(operation.reference, { error: message });
    return { released: false, operation: updated };
  }
  const updated = await store.markBillingOperationReleased(operation.reference, {
    reason: operation.releaseReason ?? "released",
  });
  return { released: true, operation: updated };
}

async function recoverReservingOperation(input: {
  store: SpectraStore;
  billing: BillingClient;
  operation: BillingOperationRecord;
}): Promise<"released" | "failed"> {
  const { store, billing, operation } = input;
  let reservation;
  try {
    reservation = await billing.reserveCredits({
      tenantId: operation.tenantId,
      workspaceId: operation.workspaceId,
      amountMicroUsd: operation.reservedMicroUsd,
      idempotencyKey: operation.reference,
      reference: operation.reference,
      ttlSeconds: 900,
      metadata: operation.metadata,
    });
  } catch (error) {
    await store
      .markBillingOperationAttemptFailed(operation.reference, {
        error: boundedError(error, "reservation recovery failed"),
      })
      .catch(() => undefined);
    return "failed";
  }
  if (!reservation.reserved || !reservation.reservationId) {
    await store
      .markBillingOperationReleased(operation.reference, { reason: "reservation_rejected" })
      .catch(() => undefined);
    return "released";
  }
  const reserved = await store.markBillingOperationReserved(operation.reference, {
    reservationId: reservation.reservationId,
    reservedMicroUsd: reservation.reservedMicroUsd,
  });
  const outcome = await releaseBillingOperation({
    store,
    billing,
    operation: { ...reserved, releaseReason: "abandoned_before_execution" },
  });
  return outcome.released ? "released" : "failed";
}

export interface BillingRecoveryResult {
  settled: number;
  released: number;
  failed: number;
  ambiguous: number;
}

export async function recoverSpectraBillingOperations(input: {
  store: SpectraStore;
  billing: BillingClient | null;
  now?: Date;
  limit?: number;
  leaseMs?: number;
  staleAfterMs?: number;
}): Promise<BillingRecoveryResult> {
  const result: BillingRecoveryResult = { settled: 0, released: 0, failed: 0, ambiguous: 0 };
  if (!input.billing) return result;
  const now = input.now ?? new Date();
  const limit = Math.min(500, Math.max(1, input.limit ?? 100));
  const leaseMs = Math.min(600_000, Math.max(1_000, input.leaseMs ?? 60_000));
  const staleAfterMs = Math.min(86_400_000, Math.max(1_000, input.staleAfterMs ?? 600_000));
  result.ambiguous = await input.store
    .markStaleBillingOperationsReconciliation({
      now,
      staleBefore: new Date(now.getTime() - staleAfterMs),
      limit,
    })
    .catch(() => 0);
  const pending = await input.store
    .claimRecoverableBillingOperations({ now, limit, leaseMs })
    .catch(() => [] as BillingOperationRecord[]);
  for (const operation of pending) {
    if (operation.status === "reserving") {
      const outcome = await recoverReservingOperation({
        store: input.store,
        billing: input.billing,
        operation,
      });
      if (outcome === "released") result.released += 1;
      else result.failed += 1;
      continue;
    }
    if (operation.status === "release_pending" || operation.status === "reserved") {
      const outcome = await releaseBillingOperation({
        store: input.store,
        billing: input.billing,
        operation: {
          ...operation,
          releaseReason: operation.releaseReason ?? (operation.status === "reserved" ? "abandoned_before_execution" : "released"),
        },
      });
      if (outcome.released) result.released += 1;
      else result.failed += 1;
      continue;
    }
    if (operation.status === "settlement_pending") {
      const outcome = await settleBillingOperation({
        store: input.store,
        billing: input.billing,
        operation,
      });
      if (outcome.settled) result.settled += 1;
      else result.failed += 1;
      continue;
    }
    result.failed += 1;
  }
  return result;
}

export interface ChargeTrialWithWalletOptions<T> {
  billing: BillingClient | null;
  markupBps: number;
  /** Canonical billing tenant resolved from the workspace's Core organization mapping. */
  tenantId?: string;
  /** Local Spectra workspace id retained for spend caps and usage attribution. */
  workspaceId: string;
  runId: string;
  trialId: string;
  targetKind: SpectraTargetKind;
  provenance?: SpectraCostProvenance;
  /** Deprecated fixed estimate retained for source compatibility; never authorizes a charge. */
  estimatedCostUsd?: number;
  /** Credible marked-up maximum budget for a Spectra-managed operation. */
  maxBilledMicroUsd?: bigint;
  maxBaseCostUsd?: number;
  /** Optional caller-declared metadata; not enforced by the billing helper. */
  bounds?: Record<string, unknown>;
  runMaxCostUsd?: number;
  currentRunCostUsd?: number;
  store?: SpectraStore;
  metadata?: Record<string, unknown>;
  onBilling?: (summary: TrialBillingProvenance) => void;
  classifyExecutionFailure?: (error: unknown) => BillingExecutionFailureDisposition;
  execute: () => Promise<BilledOperationOutcome<T> & { actualCostUsd?: number }>;
}

/**
 * Runs one trial operation with explicit funding provenance. Only an explicit
 * `spectra_managed` operation owned by Spectra may reserve/settle the wallet.
 * External, BYOK, already-settled Nexus and fixture targets execute with zero
 * wallet debit; their reported cost remains analytics/run-safety data.
 */
export async function chargeTrialWithWallet<T>(
  options: ChargeTrialWithWalletOptions<T>,
): Promise<{
  result: T;
  billedMicroUsd: bigint;
  provenance: SpectraCostProvenance;
  billing: TrialBillingProvenance;
  reportedCostUsd: number;
}> {
  const provenance =
    options.provenance ??
    resolveTargetCostProvenance({ kind: options.targetKind });
  const reference = targetOperationReference(options.runId, options.trialId);
  const tenantId = options.tenantId ?? options.workspaceId;
  const maxBilledMicroUsd =
    options.maxBilledMicroUsd ??
    (options.maxBaseCostUsd !== undefined
      ? maxBilledCeilingMicroUsd(options.maxBaseCostUsd, options.markupBps)
      : undefined);
  const outcome = await executeBilledOperation({
    ...(options.store ? { store: options.store } : {}),
    billing: options.billing,
    markupBps: options.markupBps,
    tenantId,
    workspaceId: options.workspaceId,
    runId: options.runId,
    trialId: options.trialId,
    operationKind: "target",
    reference,
    provenance: { ...provenance, operation: "target" },
    ...(maxBilledMicroUsd !== undefined ? { maxBilledMicroUsd } : {}),
    ...(options.bounds ? { bounds: options.bounds } : {}),
    ...(options.runMaxCostUsd !== undefined ? { maxRunCostUsd: options.runMaxCostUsd } : {}),
    ...(options.currentRunCostUsd !== undefined ? { currentRunCostUsd: options.currentRunCostUsd } : {}),
    ...(options.metadata ? { metadata: options.metadata } : {}),
    ...(options.onBilling ? { onBilling: options.onBilling } : {}),
    ...(options.classifyExecutionFailure ? { classifyExecutionFailure: options.classifyExecutionFailure } : {}),
    execute: async () => {
      const result = await options.execute();
      return {
        ...result,
        reportedCostUsd: result.reportedCostUsd ?? result.actualCostUsd ?? result.actualBaseCostUsd ?? 0,
      };
    },
  });
  return {
    result: outcome.result,
    billedMicroUsd: outcome.billedMicroUsd,
    provenance: outcome.provenance,
    billing: outcome.billing,
    reportedCostUsd: outcome.reportedCostUsd,
  };
}

export interface ManagedOperationOptions<T> {
  store: SpectraStore;
  billing: BillingClient | null;
  markupBps: number;
  tenantId: string;
  workspaceId: string;
  runId: string;
  trialId: string;
  operationKind: BillingOperationKind;
  reference?: string;
  maxBilledMicroUsd?: bigint;
  maxBaseCostUsd?: number;
  /** Optional caller-declared metadata; not enforced by the billing helper. */
  bounds?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  onBilling?: (summary: TrialBillingProvenance) => void;
  classifyExecutionFailure?: (error: unknown) => BillingExecutionFailureDisposition;
  faultInjection?: {
    afterProviderResultPersistedBeforeIntent?: (info: { reference: string }) => void | Promise<void>;
  };
  execute: () => Promise<BilledOperationOutcome<T>>;
}

/**
 * Bounded Spectra-owned managed operation wrapper used by the production
 * managed rubric grader. It fails closed unless explicit spectra_managed
 * provenance, a Billing client, durable store admission and a positive
 * marked-up ceiling are supplied.
 */
export async function chargeManagedOperation<T>(
  options: ManagedOperationOptions<T>,
): Promise<{
  result: T;
  billedMicroUsd: bigint;
  provenance: SpectraCostProvenance;
  billing: TrialBillingProvenance;
  reportedCostUsd: number;
}> {
  const reference =
    options.reference ??
    (options.operationKind === "grader"
      ? graderOperationReference(options.runId, options.trialId)
      : targetOperationReference(options.runId, options.trialId));
  const provenance = resolveGraderCostProvenance({
    graderType: options.operationKind === "grader" ? "managed" : undefined,
    managed: true,
  });
  const managedProvenance: SpectraCostProvenance = {
    ...provenance,
    operation: options.operationKind,
    fundingSource: "spectra_managed",
    chargeOwner: "spectra",
    credentialSource:
      options.operationKind === "grader"
        ? "spectra_managed_grader_provider"
        : "spectra_managed_provider",
    basis:
      options.operationKind === "grader"
        ? "spectra_owned_managed_grader"
        : "spectra_owned_managed_provider",
  };
  const maxBilledMicroUsd =
    options.maxBilledMicroUsd ??
    (options.maxBaseCostUsd !== undefined
      ? maxBilledCeilingMicroUsd(options.maxBaseCostUsd, options.markupBps)
      : undefined);
  const outcome = await executeBilledOperation({
    store: options.store,
    billing: options.billing,
    markupBps: options.markupBps,
    tenantId: options.tenantId,
    workspaceId: options.workspaceId,
    runId: options.runId,
    trialId: options.trialId,
    operationKind: options.operationKind,
    reference,
    provenance: managedProvenance,
    ...(maxBilledMicroUsd !== undefined ? { maxBilledMicroUsd } : {}),
    ...(options.bounds ? { bounds: options.bounds } : {}),
    ...(options.metadata ? { metadata: options.metadata } : {}),
    ...(options.onBilling ? { onBilling: options.onBilling } : {}),
    ...(options.classifyExecutionFailure ? { classifyExecutionFailure: options.classifyExecutionFailure } : {}),
    ...(options.faultInjection ? { faultInjection: options.faultInjection } : {}),
    execute: options.execute,
  });
  return {
    result: outcome.result,
    billedMicroUsd: outcome.billedMicroUsd,
    provenance: outcome.provenance,
    billing: outcome.billing,
    reportedCostUsd: outcome.reportedCostUsd,
  };
}

/** Managed grader wrapper used by the bounded Spectra rubric judge provider. */
export async function chargeManagedGraderWithWallet<T>(
  options: Omit<ManagedOperationOptions<T>, "operationKind"> & { graderKey?: string },
): Promise<{
  result: T;
  billedMicroUsd: bigint;
  provenance: SpectraCostProvenance;
  billing: TrialBillingProvenance;
  reportedCostUsd: number;
}> {
  return chargeManagedOperation({
    ...options,
    operationKind: "grader",
    reference: options.reference ?? graderOperationReference(options.runId, options.trialId, options.graderKey),
  });
}
