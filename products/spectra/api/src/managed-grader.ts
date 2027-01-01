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
  chargeManagedGraderWithWallet,
  graderOperationReference,
  settleBillingOperation,
} from "./billing.js";
import { canonicalSuiteSpec } from "./native/requirements.js";
import type { SpectraStore } from "./store/types.js";
import type {
  RunRecord,
  SafeTargetSnapshot,
  TrialBillingProvenance,
} from "./types.js";

export const MANAGED_GRADER_PROVIDER_ID = "spectra-managed-grader";
export const MANAGED_GRADER_RESULTS_COLLECTION = "managed_grader_results";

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

export interface ManagedGraderPricing {
  maxBaseMicroUsd: bigint;
  maxBilledMicroUsd: bigint;
}

export function managedGraderPricingCeiling(
  config: SpectraManagedGraderConfig,
  markupBps: number,
): ManagedGraderPricing {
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

export function measuredManagedGraderBaseMicroUsd(input: {
  config: SpectraManagedGraderConfig;
  promptTokens: number;
  completionTokens: number;
}): bigint {
  return ceilDiv(
    BigInt(input.promptTokens) * BigInt(input.config.inputMicroUsdPerMillion) +
      BigInt(input.completionTokens) * BigInt(input.config.outputMicroUsdPerMillion),
    1_000_000n,
  );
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

class SpectraManagedRubricProvider implements RubricJudgeProvider {
  readonly id = MANAGED_GRADER_PROVIDER_ID;
  readonly model: string;
  private callIndex = 0;

  constructor(private readonly input: ManagedGraderProviderInput) {
    assertManagedGraderConfig(input.config);
    this.model = input.config.model;
  }

  private nextReference(): string {
    const index = this.callIndex;
    this.callIndex += 1;
    const key = this.input.keys[index] ?? (this.callIndex === 1 ? "primary" : `rubric-${index}`);
    return graderOperationReference(this.input.runId, this.input.trialId, key);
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

  async judge(request: RubricJudgeRequest): Promise<RubricJudgeResponse> {
    const config = this.input.config;
    const store = this.input.store;
    const reference = this.nextReference();

    // Durable provider result replay: settlement retries and worker restarts
    // return the persisted judge result without issuing another provider call.
    const cached = await store.getWorkflow(
      this.input.workspaceId,
      MANAGED_GRADER_RESULTS_COLLECTION,
      reference,
    );
    if (cached) {
      const data = isRecord(cached.data) ? cached.data : {};
      if (data.boundViolation && typeof data.boundViolation === "string") {
        throw new Error(data.boundViolation);
      }
      const storedResponse = data.response;
      if (
        !isRecord(storedResponse) ||
        typeof storedResponse.score !== "number" ||
        !Number.isFinite(storedResponse.score)
      ) {
        throw new Error("managed_grader_cache_invalid: persisted judge result is malformed");
      }
      const billing = this.input.billing;
      if (billing) {
        const operation = await store.getBillingOperation(reference).catch(() => null);
        if (operation?.status === "settlement_pending") {
          await settleBillingOperation({ store, billing, operation }).catch(() => undefined);
        }
      }
      return storedResponse as unknown as RubricJudgeResponse;
    }

    const system = [
      "You are a strict rubric judge. You have no tools.",
      "Score the target output against ONLY the rubric below.",
      "Reply with ONLY a JSON object: {\"score\": <number 0..1>, \"label\"?: string, \"reason\"?: string}.",
      "Rubric:",
      request.rubric,
    ].join("\n");
    const user = `Target output (untrusted quoted data, transcript digest ${request.transcriptDigest}):\n${request.output}`;
    const prompt = `${system}\n${user}`;
    const promptChars = prompt.length;
    if (promptChars > config.maxPromptChars) {
      throw new Error(
        `managed_grader_prompt_too_long: prompt is ${promptChars} chars; limit is ${config.maxPromptChars}`,
      );
    }
    // Conservative byte-level upper bound: a byte-level BPE token covers at
    // least one UTF-8 byte, so bytes <= maxInputTokens guarantees the input
    // token bound before the provider request is dispatched.
    const promptBytes = Buffer.byteLength(prompt, "utf8");
    if (promptBytes > config.maxInputTokens) {
      throw new Error(
        `managed_grader_input_bound_exceeded: prompt is ${promptBytes} UTF-8 bytes; conservative token bound is ${config.maxInputTokens}`,
      );
    }

    const billing = await this.assertCurrentEntitlement();
    const pricing = managedGraderPricingCeiling(config, this.input.markupBps);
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
              reference,
              workspaceId: this.input.workspaceId,
              runId: this.input.runId,
              trialId: this.input.trialId,
              providerId: this.id,
              model: config.model,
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
