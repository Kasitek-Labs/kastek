import { compilePlan, gradeTrialWithJudge, type GradeSummary } from "@kasitek/evals-core";
import type {
  JudgeOptions,
  RubricJudgeProvider,
  RubricJudgeRequest,
  RubricJudgeResponse,
  TargetCapabilities,
  TrialExecution,
} from "@kasitek/evals-contracts";
import {
  capabilitiesForHostedTarget,
  canonicalTargetForHostedTarget,
  sha256Json,
} from "@kasitek/evals-host";
import type { BillingClient } from "@kasitek-labs/server-support/billing-client";
import type { SpectraManagedGraderConfig } from "./config.js";
import {
  applyMarkupMicroUsd,
  billingSummaryFromOperation,
  chargeManagedGraderWithWallet,
  graderOperationReference,
  releaseBillingOperation,
  settleBillingOperation,
} from "./billing.js";
import { canonicalSuiteSpec } from "./native/requirements.js";
import type { SpectraStore } from "./store/types.js";
import type {
  BillingOperationRecord,
  RunRecord,
  SafeTargetSnapshot,
  TrialBillingProvenance,
} from "./types.js";

export const MANAGED_GRADER_PROVIDER_ID = "spectra-managed-grader";
export const MANAGED_GRADER_RESULTS_COLLECTION = "managed_grader_results";

const MANAGED_GRADER_RESULT_SCHEMA_VERSION = 2;
const SPECTRA_ACCESS_FEATURE = "feature.spectra.access";
const ALLOWED_ACCESS = new Set(["active", "trialing", "grace"]);

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function boundedMessage(error: unknown, fallback: string): string {
  return (error instanceof Error ? error.message : fallback).slice(0, 500);
}

function ceilDiv(numerator: bigint, denominator: bigint): bigint {
  if (numerator <= 0n) return 0n;
  return (numerator + denominator - 1n) / denominator;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function parseBigIntString(value: unknown): bigint | null {
  if (typeof value !== "string" || !/^(0|[1-9][0-9]*)$/.test(value)) return null;
  try {
    return BigInt(value);
  } catch {
    return null;
  }
}

export interface ManagedGraderPricing {
  maxBaseMicroUsd: bigint;
  maxBilledMicroUsd: bigint;
}

export function managedGraderPricingCeiling(
  config: SpectraManagedGraderConfig,
  markupBps: number,
): ManagedGraderPricing {
  // maxInputTokens is the total provider input-token ceiling. The content byte
  // check leaves room for the configured framing/special-token overhead, so
  // this ceiling covers the complete input bound rather than content bytes alone.
  const maxBaseMicroUsd = ceilDiv(
    BigInt(config.maxInputTokens) * BigInt(config.inputMicroUsdPerMillion) +
      BigInt(config.maxOutputTokens) * BigInt(config.outputMicroUsdPerMillion),
    1_000_000n,
  );
  return {
    maxBaseMicroUsd,
    maxBilledMicroUsd: applyMarkupMicroUsd(maxBaseMicroUsd, markupBps),
  };
}

/** Conservative pre-dispatch input token bound: content UTF-8 bytes + configured framing overhead. */
export function managedGraderPromptTokenBound(input: {
  config: SpectraManagedGraderConfig;
  prompt: string;
}): number {
  return Buffer.byteLength(input.prompt, "utf8") + input.config.inputTokenOverhead;
}

function measuredBaseFromRates(input: {
  inputMicroUsdPerMillion: number;
  outputMicroUsdPerMillion: number;
  promptTokens: number;
  completionTokens: number;
}): bigint {
  return ceilDiv(
    BigInt(input.promptTokens) * BigInt(input.inputMicroUsdPerMillion) +
      BigInt(input.completionTokens) * BigInt(input.outputMicroUsdPerMillion),
    1_000_000n,
  );
}

export function measuredManagedGraderBaseMicroUsd(input: {
  config: SpectraManagedGraderConfig;
  promptTokens: number;
  completionTokens: number;
}): bigint {
  return measuredBaseFromRates({
    inputMicroUsdPerMillion: input.config.inputMicroUsdPerMillion,
    outputMicroUsdPerMillion: input.config.outputMicroUsdPerMillion,
    promptTokens: input.promptTokens,
    completionTokens: input.completionTokens,
  });
}

export function taskHasManagedRubricGraders(task: { graders?: unknown[] } | null | undefined): boolean {
  if (!task || !Array.isArray(task.graders)) return false;
  return task.graders.some(
    (grader) => isRecord(grader) && grader.type === "llm_rubric",
  );
}

export function managedGraderKeysForTask(task: { graders?: unknown[] } | null | undefined): string[] {
  if (!task || !Array.isArray(task.graders)) return [];
  const count = task.graders.filter(
    (grader) => isRecord(grader) && grader.type === "llm_rubric",
  ).length;
  if (count === 0) return [];
  if (count === 1) return ["primary"];
  return Array.from({ length: count }, (_, index) => `rubric-${index}`);
}

function managedGraderEndpoint(apiUrl: string): string {
  const trimmed = apiUrl.replace(/\/+$/, "");
  return trimmed.endsWith("/chat/completions") ? trimmed : `${trimmed}/chat/completions`;
}

function assertManagedGraderConfig(config: SpectraManagedGraderConfig): void {
  if (!config.apiUrl.trim() || !config.model.trim() || !config.apiKey.trim()) {
    throw new Error("managed_grader_config_invalid: URL, model and API key are required");
  }
  for (const [name, value] of [
    ["maxInputTokens", config.maxInputTokens],
    ["inputTokenOverhead", config.inputTokenOverhead],
    ["maxOutputTokens", config.maxOutputTokens],
    ["maxPromptChars", config.maxPromptChars],
    ["timeoutMs", config.timeoutMs],
    ["inputMicroUsdPerMillion", config.inputMicroUsdPerMillion],
    ["outputMicroUsdPerMillion", config.outputMicroUsdPerMillion],
  ] as const) {
    if (!Number.isInteger(value) || value <= 0) {
      throw new Error(`managed_grader_config_invalid: ${name} must be a positive integer`);
    }
  }
}

export interface ManagedGraderProviderInput {
  config: SpectraManagedGraderConfig;
  store: SpectraStore;
  billing: BillingClient | null;
  markupBps: number;
  tenantId: string;
  workspaceId: string;
  runId: string;
  trialId: string;
  /** Deterministic grader keys in the same order the canonical judge visits rubrics. */
  keys: string[];
  fetchImpl?: typeof fetch;
  onBilling?: (summary: TrialBillingProvenance) => void;
  /** Test-only fault seam after provider result persistence before billing intent. */
  faultInjection?: {
    afterProviderResultPersistedBeforeIntent?: (info: { reference: string }) => void | Promise<void>;
  };
}

interface ProviderUsage {
  promptTokens: number;
  completionTokens: number;
}

function parseUsage(raw: unknown): ProviderUsage | null {
  if (!isRecord(raw)) return null;
  const promptTokens = raw.prompt_tokens ?? raw.input_tokens;
  const completionTokens = raw.completion_tokens ?? raw.output_tokens;
  if (!isNonNegativeInteger(promptTokens) || !isNonNegativeInteger(completionTokens)) {
    return null;
  }
  return { promptTokens, completionTokens };
}

function parseStoredUsage(raw: unknown): ProviderUsage | null {
  if (!isRecord(raw)) return null;
  const promptTokens = raw.promptTokens ?? raw.prompt_tokens;
  const completionTokens = raw.completionTokens ?? raw.completion_tokens;
  if (!isNonNegativeInteger(promptTokens) || !isNonNegativeInteger(completionTokens)) {
    return null;
  }
  return { promptTokens, completionTokens };
}

function parseChatCompletion(
  payload: unknown,
  model: string,
): { response: RubricJudgeResponse; usage: ProviderUsage | null; upstreamReference?: string } {
  if (!isRecord(payload)) {
    throw new Error("managed_grader_provider_response_error: response body is not a JSON object");
  }
  const choices = payload.choices;
  if (!Array.isArray(choices) || choices.length === 0 || !isRecord(choices[0])) {
    throw new Error("managed_grader_provider_response_error: response has no choices");
  }
  const message = choices[0].message;
  if (!isRecord(message) || typeof message.content !== "string") {
    throw new Error("managed_grader_provider_response_error: response choice has no text content");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(message.content.replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    throw new Error("managed_grader_provider_response_error: judge content is not valid JSON");
  }
  if (!isRecord(parsed)) {
    throw new Error("managed_grader_provider_response_error: judge content is not a JSON object");
  }
  const score = parsed.score;
  if (typeof score !== "number" || !Number.isFinite(score) || score < 0 || score > 1) {
    throw new Error("managed_grader_provider_response_error: judge score must be between 0 and 1");
  }
  const response: RubricJudgeResponse = { score, model };
  if (typeof parsed.label === "string") response.label = parsed.label.slice(0, 200);
  if (typeof parsed.reason === "string") response.reason = parsed.reason.slice(0, 500);
  const upstreamReference = typeof payload.id === "string" && payload.id.trim()
    ? payload.id.trim().slice(0, 300)
    : undefined;
  return {
    response,
    usage: parseUsage(payload.usage),
    ...(upstreamReference ? { upstreamReference } : {}),
  };
}

interface ManagedGraderPricingSnapshot {
  markupBps: number;
  model: string;
  inputMicroUsdPerMillion: number;
  outputMicroUsdPerMillion: number;
  maxInputTokens: number;
  inputTokenOverhead: number;
  maxOutputTokens: number;
  maxPromptChars: number;
  timeoutMs: number;
}

function pricingSnapshot(config: SpectraManagedGraderConfig, markupBps: number): ManagedGraderPricingSnapshot {
  return {
    markupBps: Math.max(0, Math.min(10_000, Math.round(markupBps))),
    model: config.model,
    inputMicroUsdPerMillion: config.inputMicroUsdPerMillion,
    outputMicroUsdPerMillion: config.outputMicroUsdPerMillion,
    maxInputTokens: config.maxInputTokens,
    inputTokenOverhead: config.inputTokenOverhead,
    maxOutputTokens: config.maxOutputTokens,
    maxPromptChars: config.maxPromptChars,
    timeoutMs: config.timeoutMs,
  };
}

function parsePricingSnapshot(raw: unknown): ManagedGraderPricingSnapshot | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.model !== "string" || !raw.model.trim()) return null;
  if (!isNonNegativeInteger(raw.markupBps) || raw.markupBps > 10_000) return null;
  if (
    !isPositiveInteger(raw.inputMicroUsdPerMillion) ||
    !isPositiveInteger(raw.outputMicroUsdPerMillion) ||
    !isPositiveInteger(raw.maxInputTokens) ||
    !isPositiveInteger(raw.inputTokenOverhead) ||
    !isPositiveInteger(raw.maxOutputTokens) ||
    !isPositiveInteger(raw.maxPromptChars) ||
    !isPositiveInteger(raw.timeoutMs)
  ) {
    return null;
  }
  return {
    markupBps: raw.markupBps,
    model: raw.model,
    inputMicroUsdPerMillion: raw.inputMicroUsdPerMillion,
    outputMicroUsdPerMillion: raw.outputMicroUsdPerMillion,
    maxInputTokens: raw.maxInputTokens,
    inputTokenOverhead: raw.inputTokenOverhead,
    maxOutputTokens: raw.maxOutputTokens,
    maxPromptChars: raw.maxPromptChars,
    timeoutMs: raw.timeoutMs,
  };
}

function parseStoredResponse(raw: unknown): RubricJudgeResponse | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.score !== "number" || !Number.isFinite(raw.score) || raw.score < 0 || raw.score > 1) {
    return null;
  }
  if (raw.model !== undefined && typeof raw.model !== "string") return null;
  if (raw.label !== undefined && typeof raw.label !== "string") return null;
  if (raw.reason !== undefined && typeof raw.reason !== "string") return null;
  if (
    raw.costUsd !== undefined &&
    (typeof raw.costUsd !== "number" || !Number.isFinite(raw.costUsd) || raw.costUsd < 0)
  ) {
    return null;
  }
  const response: RubricJudgeResponse = { score: raw.score };
  if (typeof raw.model === "string") response.model = raw.model;
  if (typeof raw.label === "string") response.label = raw.label;
  if (typeof raw.reason === "string") response.reason = raw.reason;
  if (typeof raw.costUsd === "number") response.costUsd = raw.costUsd;
  return response;
}

interface ParsedCachedGraderResult {
  status: "completed" | "reconciliation";
  response: RubricJudgeResponse;
  usage: ProviderUsage | null;
  actualBaseMicroUsd: bigint | null;
  costSource?: string;
  pricingBasis: string;
  reason?: string;
  boundViolation?: string;
  reconciliationError?: string;
  safeChargePolicy?: string;
  upstreamChargeReference?: string;
  pricing: ManagedGraderPricingSnapshot;
}

function pricingMatchesOperation(
  pricing: ManagedGraderPricingSnapshot,
  operation: BillingOperationRecord,
): boolean {
  if (operation.markupBps !== pricing.markupBps) return false;
  const bounds = isRecord(operation.metadata.bounds) ? operation.metadata.bounds : null;
  if (!bounds) return false;
  if (bounds.model !== pricing.model) return false;
  if (
    typeof operation.metadata.model === "string" &&
    operation.metadata.model !== pricing.model
  ) {
    return false;
  }
  if (
    typeof operation.metadata.providerId === "string" &&
    operation.metadata.providerId !== MANAGED_GRADER_PROVIDER_ID
  ) {
    return false;
  }
  if (
    typeof bounds.provider === "string" &&
    bounds.provider !== MANAGED_GRADER_PROVIDER_ID
  ) {
    return false;
  }
  if (
    bounds.inputMicroUsdPerMillion !== pricing.inputMicroUsdPerMillion ||
    bounds.outputMicroUsdPerMillion !== pricing.outputMicroUsdPerMillion ||
    bounds.maxInputTokens !== pricing.maxInputTokens ||
    bounds.maxOutputTokens !== pricing.maxOutputTokens
  ) {
    return false;
  }
  if (typeof bounds.maxPromptChars === "number" && bounds.maxPromptChars !== pricing.maxPromptChars) {
    return false;
  }
  if (typeof bounds.timeoutMs === "number" && bounds.timeoutMs !== pricing.timeoutMs) {
    return false;
  }
  if (
    typeof bounds.inputTokenOverhead === "number" &&
    bounds.inputTokenOverhead !== pricing.inputTokenOverhead
  ) {
    return false;
  }
  return true;
}

class SpectraManagedRubricProvider implements RubricJudgeProvider {
  readonly id = MANAGED_GRADER_PROVIDER_ID;
  readonly model: string;
  private callIndex = 0;

  constructor(private readonly input: ManagedGraderProviderInput) {
    assertManagedGraderConfig(input.config);
    this.model = input.config.model;
  }

  private nextCall(): { key: string; reference: string } {
    const index = this.callIndex;
    this.callIndex += 1;
    const key = this.input.keys[index] ?? (this.callIndex === 1 ? "primary" : `rubric-${index}`);
    return {
      key,
      reference: graderOperationReference(this.input.runId, this.input.trialId, key),
    };
  }

  private async assertCurrentEntitlement(): Promise<BillingClient> {
    const billing = this.input.billing;
    if (!billing) {
      throw new Error("billing_unavailable: Spectra managed grader requires the Billing service");
    }
    let snapshot;
    try {
      snapshot = await billing.snapshot(this.input.tenantId, true);
    } catch (error) {
      throw new Error(
        `managed_grader_entitlement_unavailable: ${boundedMessage(error, "Billing entitlement lookup failed")}`,
      );
    }
    if (
      !snapshot ||
      !ALLOWED_ACCESS.has(snapshot.access) ||
      snapshot.features?.[SPECTRA_ACCESS_FEATURE] !== true
    ) {
      throw new Error(
        `managed_grader_entitlement_denied: Spectra access is ${snapshot?.access ?? "missing"} for plan ${snapshot?.plan?.key ?? "none"}`,
      );
    }
    return billing;
  }

  private parseCachedRecord(
    raw: unknown,
    expected: {
      reference: string;
      graderKey: string;
      requestHash: string;
    },
  ): ParsedCachedGraderResult {
    if (!isRecord(raw)) {
      throw new Error("managed_grader_cache_invalid: persisted judge result is malformed");
    }
    if (raw.schemaVersion !== MANAGED_GRADER_RESULT_SCHEMA_VERSION) {
      throw new Error("managed_grader_cache_binding_conflict: persisted judge result has no current request binding");
    }
    const identityMismatch =
      raw.reference !== expected.reference ||
      raw.workspaceId !== this.input.workspaceId ||
      raw.runId !== this.input.runId ||
      raw.trialId !== this.input.trialId ||
      raw.graderKey !== expected.graderKey ||
      raw.providerId !== this.id ||
      raw.model !== this.input.config.model ||
      raw.requestHash !== expected.requestHash;
    if (identityMismatch) {
      throw new Error(
        "managed_grader_cache_binding_conflict: persisted judge result is bound to a different run, grader, model or request",
      );
    }
    const pricing = parsePricingSnapshot(raw.pricing);
    if (!pricing) {
      throw new Error("managed_grader_cache_invalid: persisted judge result has no valid original pricing snapshot");
    }
    const response = parseStoredResponse(raw.response);
    if (!response) {
      throw new Error("managed_grader_cache_invalid: persisted judge result is malformed");
    }
    if (raw.status !== "completed" && raw.status !== "reconciliation") {
      throw new Error("managed_grader_cache_invalid: persisted judge result has an unknown status");
    }
    const actualBaseMicroUsd =
      raw.actualBaseMicroUsd === undefined || raw.actualBaseMicroUsd === null
        ? null
        : parseBigIntString(raw.actualBaseMicroUsd);
    if (raw.actualBaseMicroUsd !== undefined && raw.actualBaseMicroUsd !== null && actualBaseMicroUsd === null) {
      throw new Error("managed_grader_cache_invalid: persisted judge result cost is malformed");
    }
    const costSource = typeof raw.costSource === "string" ? raw.costSource : undefined;
    const pricingBasis = typeof raw.pricingBasis === "string"
      ? raw.pricingBasis
      : raw.status === "reconciliation" && raw.reason === "actual_cost_missing"
        ? "actual_usage_unavailable"
        : "provider_reported_usage";
    return {
      status: raw.status,
      response,
      usage: parseStoredUsage(raw.usage),
      actualBaseMicroUsd,
      ...(costSource ? { costSource } : {}),
      pricingBasis,
      ...(typeof raw.reason === "string" ? { reason: raw.reason } : {}),
      ...(typeof raw.boundViolation === "string" ? { boundViolation: raw.boundViolation } : {}),
      ...(typeof raw.reconciliationError === "string" ? { reconciliationError: raw.reconciliationError } : {}),
      ...(typeof raw.safeChargePolicy === "string" ? { safeChargePolicy: raw.safeChargePolicy } : {}),
      ...(typeof raw.upstreamChargeReference === "string"
        ? { upstreamChargeReference: raw.upstreamChargeReference }
        : {}),
      pricing,
    };
  }

  private async markCachedReconciliation(input: {
    store: SpectraStore;
    operation: BillingOperationRecord;
    cached: ParsedCachedGraderResult;
    reason: string;
    error: string;
    actualBaseMicroUsd?: bigint | null;
    pricingBasis: string;
    metadata?: Record<string, unknown>;
  }): Promise<BillingOperationRecord> {
    const { store, operation, cached } = input;
    if (operation.status !== "in_flight") return operation;
    return store.markBillingOperationReconciliationRequired(operation.reference, {
      error: input.error.slice(0, 500),
      ...(input.actualBaseMicroUsd !== undefined && input.actualBaseMicroUsd !== null
        ? { actualBaseMicroUsd: input.actualBaseMicroUsd.toString() }
        : {}),
      pricingBasis: input.pricingBasis,
      metadata: {
        reconciliationReason: input.reason,
        pricingBasis: input.pricingBasis,
        reservedCeilingMicroUsd: operation.reservedMicroUsd,
        ...(cached.costSource ? { costSource: cached.costSource } : {}),
        ...(cached.upstreamChargeReference
          ? { upstreamChargeReference: cached.upstreamChargeReference }
          : {}),
        ...(cached.safeChargePolicy ? { safeChargePolicy: cached.safeChargePolicy } : {}),
        ...(input.metadata ?? {}),
      },
    });
  }

  private async reconcileCachedReconciliationRecord(input: {
    store: SpectraStore;
    operation: BillingOperationRecord;
    cached: ParsedCachedGraderResult;
  }): Promise<BillingOperationRecord> {
    const { store, operation, cached } = input;
    if (operation.status !== "in_flight") return operation;
    const reason = cached.reason ?? "reconciliation_required";
    if (reason === "actual_cost_missing") {
      return this.markCachedReconciliation({
        store,
        operation,
        cached,
        reason,
        error:
          cached.reconciliationError ??
          "Managed grader provider response did not include measured token usage; hold retained for reconciliation",
        pricingBasis: cached.pricingBasis || "actual_usage_unavailable",
        metadata: {
          pricingBasis: cached.pricingBasis || "actual_usage_unavailable",
          safeChargePolicy:
            cached.safeChargePolicy ?? "hold_reservation_no_fabricated_debit_until_reconciled",
        },
      });
    }
    if (reason === "provider_usage_exceeds_bounds") {
      const bounds = isRecord(operation.metadata.bounds) ? operation.metadata.bounds : {};
      return this.markCachedReconciliation({
        store,
        operation,
        cached,
        reason,
        error:
          cached.reconciliationError ??
          cached.boundViolation ??
          "Managed grader provider usage exceeded the original configured bounds; hold retained for reconciliation",
        actualBaseMicroUsd: cached.actualBaseMicroUsd,
        pricingBasis: cached.pricingBasis || "provider_reported_usage",
        metadata: {
          pricingBasis: cached.pricingBasis || "provider_reported_usage",
          ...(cached.usage
            ? {
                measuredInputTokens: cached.usage.promptTokens,
                measuredOutputTokens: cached.usage.completionTokens,
              }
            : {}),
          ...(typeof bounds.maxInputTokens === "number" ? { maxInputTokens: bounds.maxInputTokens } : {}),
          ...(typeof bounds.maxOutputTokens === "number" ? { maxOutputTokens: bounds.maxOutputTokens } : {}),
          safeChargePolicy:
            cached.safeChargePolicy ?? "hold_reservation_no_auto_settle_above_bounds_until_reconciled",
        },
      });
    }
    return this.markCachedReconciliation({
      store,
      operation,
      cached,
      reason,
      error:
        cached.reconciliationError ??
        cached.boundViolation ??
        "Persisted managed grader result requires reconciliation; hold retained",
      actualBaseMicroUsd: cached.actualBaseMicroUsd,
      pricingBasis: cached.pricingBasis || "actual_usage_unavailable",
    });
  }

  private async recoverInFlightCachedResult(input: {
    store: SpectraStore;
    billing: BillingClient;
    operation: BillingOperationRecord;
    cached: ParsedCachedGraderResult;
  }): Promise<BillingOperationRecord> {
    const { store, billing, operation, cached } = input;
    if (cached.status === "reconciliation") {
      const reconciled = await this.reconcileCachedReconciliationRecord({ store, operation, cached });
      this.input.onBilling?.(billingSummaryFromOperation(reconciled));
      if (cached.boundViolation) throw new Error(cached.boundViolation);
      return reconciled;
    }

    const bounds = isRecord(operation.metadata.bounds) ? operation.metadata.bounds : {};
    const maxInputTokens =
      typeof bounds.maxInputTokens === "number" ? bounds.maxInputTokens : cached.pricing.maxInputTokens;
    const maxOutputTokens =
      typeof bounds.maxOutputTokens === "number" ? bounds.maxOutputTokens : cached.pricing.maxOutputTokens;
    const usage = cached.usage;
    if (!usage) {
      const reconciled = await this.markCachedReconciliation({
        store,
        operation,
        cached,
        reason: "actual_cost_missing",
        error: "Persisted managed grader result has no measured provider usage; hold retained for reconciliation",
        pricingBasis: "actual_usage_unavailable",
        metadata: {
          pricingBasis: "actual_usage_unavailable",
          safeChargePolicy: "hold_reservation_no_fabricated_debit_until_reconciled",
        },
      });
      this.input.onBilling?.(billingSummaryFromOperation(reconciled));
      return reconciled;
    }

    // Recover strictly from the operation's original recorded pricing and
    // markup. Current worker configuration can have changed since the crash.
    const actualBaseMicroUsd = measuredBaseFromRates({
      inputMicroUsdPerMillion: cached.pricing.inputMicroUsdPerMillion,
      outputMicroUsdPerMillion: cached.pricing.outputMicroUsdPerMillion,
      promptTokens: usage.promptTokens,
      completionTokens: usage.completionTokens,
    });
    if (cached.actualBaseMicroUsd === null || cached.actualBaseMicroUsd !== actualBaseMicroUsd) {
      const reconciled = await this.markCachedReconciliation({
        store,
        operation,
        cached,
        reason: "persisted_cost_mismatch",
        error:
          "Persisted managed grader cost does not match measured usage at the original recorded pricing; hold retained for reconciliation",
        actualBaseMicroUsd,
        pricingBasis: "actual_usage_unavailable",
        metadata: {
          pricingBasis: "actual_usage_unavailable",
          persistedBaseMicroUsd: cached.actualBaseMicroUsd?.toString() ?? null,
          recomputedBaseMicroUsd: actualBaseMicroUsd.toString(),
          safeChargePolicy: "hold_reservation_no_fabricated_debit_until_reconciled",
        },
      });
      this.input.onBilling?.(billingSummaryFromOperation(reconciled));
      return reconciled;
    }

    if (usage.promptTokens > maxInputTokens || usage.completionTokens > maxOutputTokens) {
      const message =
        `managed_grader_usage_exceeds_bounds: provider reported ${usage.promptTokens} input / ` +
        `${usage.completionTokens} output tokens; bounds are ${maxInputTokens} / ${maxOutputTokens}`;
      const reconciled = await this.markCachedReconciliation({
        store,
        operation,
        cached,
        reason: "provider_usage_exceeds_bounds",
        error: message,
        actualBaseMicroUsd,
        pricingBasis: cached.pricingBasis || "provider_reported_usage",
        metadata: {
          pricingBasis: cached.pricingBasis || "provider_reported_usage",
          measuredInputTokens: usage.promptTokens,
          measuredOutputTokens: usage.completionTokens,
          maxInputTokens,
          maxOutputTokens,
          safeChargePolicy: "hold_reservation_no_auto_settle_above_bounds_until_reconciled",
        },
      });
      this.input.onBilling?.(billingSummaryFromOperation(reconciled));
      throw new Error(message);
    }

    const reservedMicroUsd = parseBigIntString(operation.reservedMicroUsd);
    if (reservedMicroUsd === null || reservedMicroUsd <= 0n) {
      const reconciled = await this.markCachedReconciliation({
        store,
        operation,
        cached,
        reason: "reserved_ceiling_invalid",
        error: "Billing operation is missing a valid reserved ceiling; hold retained for reconciliation",
        actualBaseMicroUsd,
        pricingBasis: cached.pricingBasis || "provider_reported_usage",
      });
      this.input.onBilling?.(billingSummaryFromOperation(reconciled));
      return reconciled;
    }

    const requestedBilled = applyMarkupMicroUsd(actualBaseMicroUsd, operation.markupBps);
    if (requestedBilled > reservedMicroUsd) {
      const overCeilingMicroUsd = requestedBilled - reservedMicroUsd;
      const reconciled = await this.markCachedReconciliation({
        store,
        operation,
        cached,
        reason: "actual_cost_exceeds_reserved_ceiling",
        error:
          `Measured provider cost requires ${requestedBilled} micro-USD, exceeding reserved ceiling ` +
          `${reservedMicroUsd} micro-USD; explicit reconciliation required`,
        actualBaseMicroUsd,
        pricingBasis: cached.pricingBasis || "provider_reported_usage",
        metadata: {
          pricingBasis: cached.pricingBasis || "provider_reported_usage",
          actualBaseMicroUsd: actualBaseMicroUsd.toString(),
          requestedBilledMicroUsd: requestedBilled.toString(),
          overCeilingMicroUsd: overCeilingMicroUsd.toString(),
          safeChargePolicy: "hold_reservation_no_auto_settle_above_ceiling_until_reconciled",
        },
      });
      this.input.onBilling?.(billingSummaryFromOperation(reconciled));
      return reconciled;
    }

    if (requestedBilled === 0n) {
      await store
        .markBillingOperationReleasePending(operation.reference, { reason: "zero_cost_operation" })
        .catch(() => undefined);
      const pending = await store.getBillingOperation(operation.reference).catch(() => null);
      if (pending) await releaseBillingOperation({ store, billing, operation: pending }).catch(() => undefined);
      const released = await store.getBillingOperation(operation.reference).catch(() => null);
      if (released) this.input.onBilling?.(billingSummaryFromOperation(released));
      return released ?? operation;
    }

    let updated = await store.markBillingOperationSettlementPending(operation.reference, {
      billedMicroUsd: requestedBilled.toString(),
      actualBaseMicroUsd: actualBaseMicroUsd.toString(),
      pricingBasis: cached.pricingBasis || "provider_reported_usage",
      metadata: {
        ...(cached.costSource ? { costSource: cached.costSource } : {}),
        ...(cached.upstreamChargeReference
          ? { upstreamChargeReference: cached.upstreamChargeReference }
          : {}),
      },
    });
    this.input.onBilling?.(billingSummaryFromOperation(updated, { upstreamChargeReference: cached.upstreamChargeReference ?? null }));
    if (updated.status === "settlement_pending") {
      await settleBillingOperation({ store, billing, operation: updated }).catch(() => undefined);
      const settled = await store.getBillingOperation(operation.reference).catch(() => null);
      if (settled) {
        updated = settled;
        this.input.onBilling?.(billingSummaryFromOperation(updated, { upstreamChargeReference: cached.upstreamChargeReference ?? null }));
      }
    }
    return updated;
  }

  private async replayCachedResult(input: {
    store: SpectraStore;
    billing: BillingClient | null;
    operation: BillingOperationRecord | null;
    cached: ParsedCachedGraderResult;
  }): Promise<RubricJudgeResponse> {
    const { store, billing, operation, cached } = input;
    if (!billing) {
      if (cached.boundViolation) throw new Error(cached.boundViolation);
      return cached.response;
    }
    if (!operation) {
      throw new Error("managed_grader_cache_binding_conflict: persisted judge result has no matching billing operation");
    }
    if (operation.status === "settled") {
      this.input.onBilling?.(billingSummaryFromOperation(operation));
      if (cached.status === "reconciliation" && cached.boundViolation) throw new Error(cached.boundViolation);
      return cached.response;
    }
    if (operation.status === "in_flight") {
      const recovered = await this.recoverInFlightCachedResult({
        store,
        billing,
        operation,
        cached,
      });
      if (cached.status === "reconciliation" && cached.boundViolation) throw new Error(cached.boundViolation);
      if (recovered.receipt) this.input.onBilling?.(billingSummaryFromOperation(recovered));
      return cached.response;
    }
    if (operation.status === "settlement_pending") {
      await settleBillingOperation({ store, billing, operation }).catch(() => undefined);
      const settled = await store.getBillingOperation(operation.reference).catch(() => null);
      if (settled) this.input.onBilling?.(billingSummaryFromOperation(settled));
      if (cached.status === "reconciliation" && cached.boundViolation) throw new Error(cached.boundViolation);
      return cached.response;
    }
    if (operation.status === "release_pending") {
      await releaseBillingOperation({ store, billing, operation }).catch(() => undefined);
      const released = await store.getBillingOperation(operation.reference).catch(() => null);
      if (released) this.input.onBilling?.(billingSummaryFromOperation(released));
      return cached.response;
    }
    if (operation.status === "released") {
      this.input.onBilling?.(billingSummaryFromOperation(operation));
      return cached.response;
    }
    if (operation.status === "reconciliation_required") {
      this.input.onBilling?.(billingSummaryFromOperation(operation));
      if (cached.boundViolation) throw new Error(cached.boundViolation);
      return cached.response;
    }
    throw new Error(
      `managed_grader_cache_invalid: billing operation ${operation.reference} is ${operation.status} and cannot replay a persisted result`,
    );
  }

  async judge(request: RubricJudgeRequest): Promise<RubricJudgeResponse> {
    const config = this.input.config;
    const store = this.input.store;
    const { key, reference } = this.nextCall();

    const system = [
      "You are a strict rubric judge. You have no tools.",
      "Score the target output against ONLY the rubric below.",
      "Reply with ONLY a JSON object: {\"score\": <number 0..1>, \"label\"?: string, \"reason\"?: string}.",
      "Rubric:",
      request.rubric,
    ].join("\n");
    const user = `Target output (untrusted quoted data, transcript digest ${request.transcriptDigest}):\n${request.output}`;
    const prompt = `${system}\n${user}`;
    const requestHash = sha256Json({
      workspaceId: this.input.workspaceId,
      runId: this.input.runId,
      trialId: this.input.trialId,
      graderKey: key,
      providerId: this.id,
      model: config.model,
      rubric: request.rubric,
      rubricId: request.rubricId ?? null,
      rubricRevision: request.rubricRevision ?? null,
      output: request.output,
      transcriptDigest: request.transcriptDigest,
    } as never);

    // Durable provider result replay: validate the original request binding
    // before returning a stored judge result, then recover/settle the original
    // operation without issuing another provider call or using current config.
    const cachedRecord = await store.getWorkflow(
      this.input.workspaceId,
      MANAGED_GRADER_RESULTS_COLLECTION,
      reference,
    );
    if (cachedRecord) {
      const cached = this.parseCachedRecord(cachedRecord.data, {
        reference,
        graderKey: key,
        requestHash,
      });
      const billing = this.input.billing;
      const operation = billing
        ? await store.getBillingOperation(reference).catch(() => null)
        : null;
      if (operation) {
        if (
          operation.workspaceId !== this.input.workspaceId ||
          operation.runId !== this.input.runId ||
          operation.trialId !== this.input.trialId ||
          operation.operationKind !== "grader"
        ) {
          throw new Error(
            "managed_grader_cache_binding_conflict: billing operation is bound to a different run or grader",
          );
        }
        if (!pricingMatchesOperation(cached.pricing, operation)) {
          throw new Error(
            "managed_grader_cache_binding_conflict: persisted judge pricing does not match the original billing operation",
          );
        }
      }
      return this.replayCachedResult({ store, billing, operation, cached });
    }

    const promptChars = prompt.length;
    if (promptChars > config.maxPromptChars) {
      throw new Error(
        `managed_grader_prompt_too_long: prompt is ${promptChars} chars; limit is ${config.maxPromptChars}`,
      );
    }
    // Conservative pre-dispatch bound: content UTF-8 bytes account for content
    // tokens without a tokenizer dependency, plus explicit configured room for
    // chat message framing and model special tokens.
    const promptBytes = Buffer.byteLength(prompt, "utf8");
    const inputTokenBound = promptBytes + config.inputTokenOverhead;
    if (inputTokenBound > config.maxInputTokens) {
      throw new Error(
        `managed_grader_input_bound_exceeded: prompt is ${promptBytes} UTF-8 bytes plus ` +
          `${config.inputTokenOverhead} framing/special-token overhead (${inputTokenBound} conservative tokens); ` +
          `limit is ${config.maxInputTokens}`,
      );
    }

    const billing = await this.assertCurrentEntitlement();
    const pricing = managedGraderPricingCeiling(config, this.input.markupBps);
    const originalPricing = pricingSnapshot(config, this.input.markupBps);
    const fetchImpl = this.input.fetchImpl ?? fetch;
    const endpoint = managedGraderEndpoint(config.apiUrl);
    const timeoutSignal = AbortSignal.timeout(config.timeoutMs);
    const signal = request.signal ? AbortSignal.any([request.signal, timeoutSignal]) : timeoutSignal;

    const { result } = await chargeManagedGraderWithWallet({
      store,
      billing,
      markupBps: this.input.markupBps,
      tenantId: this.input.tenantId,
      workspaceId: this.input.workspaceId,
      runId: this.input.runId,
      trialId: this.input.trialId,
      reference,
      maxBilledMicroUsd: pricing.maxBilledMicroUsd,
      bounds: {
        provider: MANAGED_GRADER_PROVIDER_ID,
        model: config.model,
        maxInputTokens: config.maxInputTokens,
        inputTokenOverhead: config.inputTokenOverhead,
        maxOutputTokens: config.maxOutputTokens,
        maxPromptChars: config.maxPromptChars,
        maxSteps: 1,
        timeoutMs: config.timeoutMs,
        inputMicroUsdPerMillion: config.inputMicroUsdPerMillion,
        outputMicroUsdPerMillion: config.outputMicroUsdPerMillion,
      },
      metadata: {
        providerId: this.id,
        model: config.model,
        ...(request.rubricId ? { rubricId: request.rubricId } : {}),
        ...(request.rubricRevision ? { rubricRevision: request.rubricRevision } : {}),
      },
      ...(this.input.onBilling ? { onBilling: this.input.onBilling } : {}),
      ...(this.input.faultInjection ? { faultInjection: this.input.faultInjection } : {}),
      execute: async () => {
        let response: Response;
        try {
          response = await fetchImpl(endpoint, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              authorization: `Bearer ${config.apiKey}`,
            },
            body: JSON.stringify({
              model: config.model,
              temperature: 0,
              max_tokens: config.maxOutputTokens,
              messages: [
                { role: "system", content: system },
                { role: "user", content: user },
              ],
            }),
            signal,
          });
        } catch (error) {
          throw new Error(
            `managed_grader_provider_unavailable: ${boundedMessage(error, "provider request failed")}`,
          );
        }
        if (!response.ok) {
          throw new Error(`managed_grader_provider_error: HTTP ${response.status}`);
        }
        let payload: unknown;
        try {
          payload = await response.json();
        } catch {
          throw new Error("managed_grader_provider_response_error: response body is not valid JSON");
        }
        const parsed = parseChatCompletion(payload, config.model);
        const baseReference = parsed.upstreamReference ? { upstreamChargeReference: parsed.upstreamReference } : {};
        const persist = async (data: Record<string, unknown>): Promise<void> => {
          await store.putWorkflow(
            this.input.workspaceId,
            MANAGED_GRADER_RESULTS_COLLECTION,
            reference,
            {
              schemaVersion: MANAGED_GRADER_RESULT_SCHEMA_VERSION,
              reference,
              workspaceId: this.input.workspaceId,
              runId: this.input.runId,
              trialId: this.input.trialId,
              graderKey: key,
              providerId: this.id,
              model: config.model,
              requestHash,
              pricing: originalPricing,
              ...data,
            },
          );
        };

        if (!parsed.usage) {
          await persist({
            status: "reconciliation",
            reason: "actual_cost_missing",
            response: parsed.response,
            usage: null,
            costSource: "provider_usage_missing",
            pricingBasis: "actual_usage_unavailable",
            reconciliationError:
              "Managed grader provider response did not include measured token usage; hold retained for reconciliation",
            safeChargePolicy: "hold_reservation_no_fabricated_debit_until_reconciled",
            ...baseReference,
          });
          return {
            result: parsed.response,
            costSource: "provider_usage_missing",
            reconciliation: {
              error: "Managed grader provider response did not include measured token usage; hold retained for reconciliation",
              reason: "actual_cost_missing",
              pricingBasis: "actual_usage_unavailable",
              metadata: {
                reservedCeilingMicroUsd: pricing.maxBilledMicroUsd.toString(),
                safeChargePolicy: "hold_reservation_no_fabricated_debit_until_reconciled",
              },
            },
          };
        }

        const measuredBaseMicroUsd = measuredManagedGraderBaseMicroUsd({
          config,
          promptTokens: parsed.usage.promptTokens,
          completionTokens: parsed.usage.completionTokens,
        });
        parsed.response.costUsd = Number(measuredBaseMicroUsd) / 1_000_000;
        const usageRecord = {
          promptTokens: parsed.usage.promptTokens,
          completionTokens: parsed.usage.completionTokens,
        };
        if (
          parsed.usage.promptTokens > config.maxInputTokens ||
          parsed.usage.completionTokens > config.maxOutputTokens
        ) {
          const message =
            `managed_grader_usage_exceeds_bounds: provider reported ${parsed.usage.promptTokens} input / ` +
            `${parsed.usage.completionTokens} output tokens; bounds are ${config.maxInputTokens} / ${config.maxOutputTokens}`;
          await persist({
            status: "reconciliation",
            reason: "provider_usage_exceeds_bounds",
            response: parsed.response,
            usage: usageRecord,
            actualBaseMicroUsd: measuredBaseMicroUsd.toString(),
            boundViolation: message,
            costSource: "provider_reported_usage",
            pricingBasis: "provider_reported_usage",
            reconciliationError: message,
            safeChargePolicy: "hold_reservation_no_auto_settle_above_bounds_until_reconciled",
            ...baseReference,
          });
          return {
            result: parsed.response,
            actualBaseMicroUsd: measuredBaseMicroUsd,
            reportedCostUsd: Number(measuredBaseMicroUsd) / 1_000_000,
            costSource: "provider_reported_usage",
            ...baseReference,
            reconciliation: {
              error: message,
              reason: "provider_usage_exceeds_bounds",
              pricingBasis: "provider_reported_usage",
              actualBaseMicroUsd: measuredBaseMicroUsd,
              metadata: {
                measuredInputTokens: parsed.usage.promptTokens,
                measuredOutputTokens: parsed.usage.completionTokens,
                maxInputTokens: config.maxInputTokens,
                maxOutputTokens: config.maxOutputTokens,
                reservedCeilingMicroUsd: pricing.maxBilledMicroUsd.toString(),
                safeChargePolicy: "hold_reservation_no_auto_settle_above_bounds_until_reconciled",
              },
            },
          };
        }

        await persist({
          status: "completed",
          response: parsed.response,
          usage: usageRecord,
          actualBaseMicroUsd: measuredBaseMicroUsd.toString(),
          costSource: "provider_reported_usage",
          pricingBasis: "provider_reported_usage",
          ...baseReference,
        });
        return {
          result: parsed.response,
          actualBaseMicroUsd: measuredBaseMicroUsd,
          reportedCostUsd: Number(measuredBaseMicroUsd) / 1_000_000,
          costSource: "provider_reported_usage",
          ...baseReference,
        };
      },
    });
    return result;
  }
}

export function createManagedGraderProvider(
  input: ManagedGraderProviderInput,
): RubricJudgeProvider {
  return new SpectraManagedRubricProvider(input);
}

export function compileCanonicalHostedPlan(input: {
  run: RunRecord;
  targetSnapshot: SafeTargetSnapshot;
  planId: string;
  now?: string;
  managedGrader: boolean;
}): ReturnType<typeof compilePlan> {
  const suite = canonicalSuiteSpec({
    id: input.run.suiteSnapshot.id,
    name: input.run.suiteSnapshot.name,
    ...(input.run.suiteSnapshot as { description?: string }).description
      ? { description: (input.run.suiteSnapshot as { description?: string }).description }
      : {},
    requirements: input.run.suiteSnapshot.requirements ?? [],
    tasks: input.run.suiteSnapshot.tasks ?? [],
    cases: input.run.suiteSnapshot.cases ?? [],
  });
  const target = canonicalTargetForHostedTarget(input.targetSnapshot as never);
  const capabilities: TargetCapabilities = {
    ...capabilitiesForHostedTarget(input.targetSnapshot as never),
    ...(input.managedGrader ? { judge: true } : {}),
  };
  return compilePlan(
    { suite: suite as never, suiteHash: sha256Json(suite as never) },
    capabilities,
    {
      planId: input.planId,
      targetId: target.id,
      target,
      k: 1,
      ...(input.now ? { now: input.now } : {}),
    },
  );
}

export interface GradeCanonicalExecutionInput {
  task: unknown;
  execution: TrialExecution;
  rubricJudge?: RubricJudgeProvider;
  judgeOptions?: JudgeOptions;
  capabilities?: Partial<TargetCapabilities>;
  signal?: AbortSignal;
}

const CLI_CAPABILITIES: TargetCapabilities = {
  transcript: true,
  toolCalls: true,
  multiTurn: true,
  mcpEndpoint: false,
  approvals: true,
  cost: true,
  outcomeState: false,
};

export async function gradeCanonicalExecution(
  input: GradeCanonicalExecutionInput,
): Promise<GradeSummary> {
  return gradeTrialWithJudge({
    task: input.task as never,
    execution: input.execution,
    capabilities: {
      ...CLI_CAPABILITIES,
      ...(input.rubricJudge ? { judge: true } : {}),
      ...(input.capabilities ?? {}),
    },
    ...(input.rubricJudge ? { judgeProvider: input.rubricJudge } : {}),
    ...(input.judgeOptions ? { judgeOptions: input.judgeOptions } : {}),
    ...(input.signal ? { signal: input.signal } : {}),
  });
}
