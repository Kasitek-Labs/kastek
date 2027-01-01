import { createHash, randomUUID } from "node:crypto";
import type {
  BillingCreditSettlementResult,
  BillingUsageEventResult,
} from "@kasitek-labs/contracts";
import {
  BillingClient,
  BillingRequestError,
} from "@kasitek-labs/server-support/billing-client";
import { ApiError } from "../error.js";

export const CAPTION_BILLING_METER = "growth_ai_cost";
const MAX_REFERENCE_LENGTH = 240;
const MAX_PROVIDER_COST_USD = 1_000_000;
const MAX_RATE_MICRO_USD_PER_MILLION = 1_000_000_000_000n;
const MAX_INPUT_TOKENS = 1_000_000n;
const MAX_OUTPUT_TOKENS = 100_000n;
const MESSAGE_OVERHEAD_TOKENS = 64n;
const BASE_MODE_MAX_OUTPUT_TOKENS = 700n;
const TAILOR_MODE_MAX_OUTPUT_TOKENS = 1800n;
export const CAPTION_RESERVATION_TTL_SECONDS = 900;

export interface CaptionBillingLog {
  info?(fields: Record<string, unknown>, message?: string): void;
  warn?(fields: Record<string, unknown>, message?: string): void;
  error?(fields: Record<string, unknown>, message?: string): void;
}

export interface CaptionModelPricing {
  model: string;
  inputMicroUsdPerMillion: bigint;
  outputMicroUsdPerMillion: bigint;
  /** Conservative input-token allowance per attached image. Null rejects image inputs. */
  imageInputTokens: bigint | null;
  maxInputTokens: bigint;
  maxOutputTokens: bigint;
}

export interface CaptionBillingConfig {
  markupBps: number;
  models: ReadonlyMap<string, CaptionModelPricing>;
}

export interface CaptionPricingBasis {
  version: "caption-assist-v2";
  meterKey: string;
  markupBps: number;
  model: string;
  inputMicroUsdPerMillion: string;
  outputMicroUsdPerMillion: string;
  imageInputTokens: string | null;
  maxInputTokens: string;
  maxOutputTokens: string;
  requestMaxOutputTokens: string;
}

export interface CaptionProviderUsage {
  costUsd: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  model: string | null;
}

export type CaptionResolvedCostSource =
  | "provider_reported_cost"
  | "configured_token_rates";
export type CaptionCostSource =
  | CaptionResolvedCostSource
  | "unresolved_usage";

export type CaptionChargeResolution =
  | {
      resolved: true;
      baseMicroUsd: bigint;
      billedMicroUsd: bigint;
      costSource: CaptionResolvedCostSource;
    }
  | {
      resolved: false;
      baseMicroUsd: null;
      billedMicroUsd: null;
      costSource: "unresolved_usage";
    };

export type CaptionSettlementStatus =
  | "settled"
  | "pending_settlement"
  | "unresolved_cost";

export interface CaptionBillingReceipt {
  status: CaptionSettlementStatus;
  reference: string;
  reservationId: string | null;
  reservedMicroUsd: string;
  providerCostMicroUsd: string | null;
  billedMicroUsd: string | null;
  chargedMicroUsd: string | null;
  shortfallMicroUsd: string | null;
  balance: string | null;
  ledgerId: string | null;
  markupBps: number;
  costSource: CaptionCostSource;
  settlementMethod: "reservation" | "usage_fallback" | null;
  reconciliationRequired: boolean;
  providerModel: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
}

export interface CaptionReservation {
  client: BillingClient;
  orgId: string;
  operationKey: string;
  reference: string;
  reservationId: string;
  reservedMicroUsd: string;
  mode: string;
  model: string;
  pricingBasis: CaptionPricingBasis;
}

export interface CaptionPreflight {
  pricing: CaptionModelPricing;
  pricingBasis: CaptionPricingBasis;
  requestMaxOutputTokens: bigint;
  inputUpperBoundTokens: bigint;
  baseUpperBoundMicroUsd: bigint;
  billedUpperBoundMicroUsd: bigint;
  reservedMicroUsd: bigint;
}

function integerEnv(
  value: string | undefined,
  fallback: number,
  min: number,
  max: number,
  name: string,
): number {
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(value)) {
    throw new ApiError(503, "service_unavailable", `${name} must be an integer`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new ApiError(503, "service_unavailable", `${name} is out of range`);
  }
  return parsed;
}

function jsonInteger(
  value: unknown,
  name: string,
  max: bigint,
  allowZero: boolean,
): bigint {
  let parsed: bigint;
  if (typeof value === "number" && Number.isSafeInteger(value)) {
    parsed = BigInt(value);
  } else if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    parsed = BigInt(value.trim());
  } else {
    throw new ApiError(
      503,
      "service_unavailable",
      `CAPTION_ASSIST_MODEL_PRICING_JSON ${name} must be an integer`,
    );
  }
  if (parsed < (allowZero ? 0n : 1n) || parsed > max) {
    throw new ApiError(
      503,
      "service_unavailable",
      `CAPTION_ASSIST_MODEL_PRICING_JSON ${name} is out of range`,
    );
  }
  return parsed;
}

function parseModelPricing(
  raw: string | undefined,
): ReadonlyMap<string, CaptionModelPricing> {
  const models = new Map<string, CaptionModelPricing>();
  if (!raw) return models;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ApiError(
      503,
      "service_unavailable",
      "CAPTION_ASSIST_MODEL_PRICING_JSON must be valid JSON",
    );
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ApiError(
      503,
      "service_unavailable",
      "CAPTION_ASSIST_MODEL_PRICING_JSON must be a model-keyed object",
    );
  }
  const allowed = new Set([
    "inputMicroUsdPerMillion",
    "outputMicroUsdPerMillion",
    "imageInputTokens",
    "maxInputTokens",
    "maxOutputTokens",
  ]);
  for (const [model, value] of Object.entries(parsed)) {
    if (
      !model.trim() ||
      model.length > 200 ||
      /[\u0000-\u001f\u007f]/.test(model)
    ) {
      throw new ApiError(
        503,
        "service_unavailable",
        "CAPTION_ASSIST_MODEL_PRICING_JSON has an invalid model id",
      );
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new ApiError(
        503,
        "service_unavailable",
        `CAPTION_ASSIST_MODEL_PRICING_JSON entry for ${model} must be an object`,
      );
    }
    const entry = value as Record<string, unknown>;
    for (const key of Object.keys(entry)) {
      if (!allowed.has(key)) {
        throw new ApiError(
          503,
          "service_unavailable",
          `CAPTION_ASSIST_MODEL_PRICING_JSON entry for ${model} has an unknown field ${key}`,
        );
      }
    }
    const inputMicroUsdPerMillion = jsonInteger(
      entry.inputMicroUsdPerMillion,
      `${model}.inputMicroUsdPerMillion`,
      MAX_RATE_MICRO_USD_PER_MILLION,
      true,
    );
    const outputMicroUsdPerMillion = jsonInteger(
      entry.outputMicroUsdPerMillion,
      `${model}.outputMicroUsdPerMillion`,
      MAX_RATE_MICRO_USD_PER_MILLION,
      true,
    );
    const maxInputTokens = jsonInteger(
      entry.maxInputTokens,
      `${model}.maxInputTokens`,
      MAX_INPUT_TOKENS,
      false,
    );
    const maxOutputTokens = jsonInteger(
      entry.maxOutputTokens,
      `${model}.maxOutputTokens`,
      MAX_OUTPUT_TOKENS,
      false,
    );
    const imageInputTokens =
      entry.imageInputTokens === undefined || entry.imageInputTokens === null
        ? null
        : jsonInteger(
            entry.imageInputTokens,
            `${model}.imageInputTokens`,
            MAX_INPUT_TOKENS,
            true,
          );
    models.set(model, {
      model,
      inputMicroUsdPerMillion,
      outputMicroUsdPerMillion,
      imageInputTokens,
      maxInputTokens,
      maxOutputTokens,
    });
  }
  return models;
}

export function captionBillingClient(
  env: Record<string, string | undefined>,
): BillingClient | null {
  try {
    return BillingClient.fromEnvironment("growth", env);
  } catch {
    throw new ApiError(
      503,
      "service_unavailable",
      "Central billing is not configured correctly",
    );
  }
}

/**
 * Reads the caption pricing basis once per operation. The markup is shared
 * with Growth AI accounting through GROWTH_AI_MARKUP_BPS; the caption-specific
 * override exists for isolated tuning. The default of 1500 basis points (15%)
 * matches the approved wallet-funded managed AI markup across products.
 *
 * Billed caption models must be listed explicitly in
 * CAPTION_ASSIST_MODEL_PRICING_JSON with their own rates, input/output bounds
 * and optional per-image input-token allowance. Unsupported models or image
 * requests without image pricing are rejected before any provider I/O.
 */
export function captionBillingConfig(
  env: Record<string, string | undefined>,
): CaptionBillingConfig {
  const markupBps = integerEnv(
    env.CAPTION_ASSIST_MARKUP_BPS?.trim() ||
      env.GROWTH_AI_MARKUP_BPS?.trim() ||
      undefined,
    1500,
    0,
    10_000,
    "Caption AI markup",
  );
  return {
    markupBps,
    models: parseModelPricing(env.CAPTION_ASSIST_MODEL_PRICING_JSON?.trim()),
  };
}

export function resolveCaptionModelPricing(
  config: CaptionBillingConfig,
  model: string,
): CaptionModelPricing {
  const pricing = config.models.get(model);
  if (!pricing) {
    throw new ApiError(
      503,
      "caption_pricing_unavailable",
      `Caption pricing is not configured for model ${model}`,
    );
  }
  return pricing;
}

export function captionPricingBasis(
  config: Pick<CaptionBillingConfig, "markupBps">,
  pricing: CaptionModelPricing,
  requestMaxOutputTokens: bigint,
): CaptionPricingBasis {
  return {
    version: "caption-assist-v2",
    meterKey: CAPTION_BILLING_METER,
    markupBps: config.markupBps,
    model: pricing.model,
    inputMicroUsdPerMillion: pricing.inputMicroUsdPerMillion.toString(),
    outputMicroUsdPerMillion: pricing.outputMicroUsdPerMillion.toString(),
    imageInputTokens: pricing.imageInputTokens?.toString() ?? null,
    maxInputTokens: pricing.maxInputTokens.toString(),
    maxOutputTokens: pricing.maxOutputTokens.toString(),
    requestMaxOutputTokens: requestMaxOutputTokens.toString(),
  };
}

/** Applies customer markup in basis points, rounding up. */
export function applyCaptionMarkupMicroUsd(
  baseMicroUsd: bigint,
  markupBps: number,
): bigint {
  if (baseMicroUsd <= 0n) return 0n;
  const clamped = Math.max(0, Math.min(10_000, Math.round(markupBps)));
  return (baseMicroUsd * BigInt(10_000 + clamped) + 9_999n) / 10_000n;
}

function tokenCostMicroUsd(tokens: bigint, ratePerMillion: bigint): bigint {
  if (tokens <= 0n || ratePerMillion <= 0n) return 0n;
  return (tokens * ratePerMillion + 999_999n) / 1_000_000n;
}

export function captionRequestMaxOutputTokens(
  mode: string,
  pricing: CaptionModelPricing,
): bigint {
  const budget =
    mode === "tailor"
      ? TAILOR_MODE_MAX_OUTPUT_TOKENS
      : BASE_MODE_MAX_OUTPUT_TOKENS;
  const capped = budget < pricing.maxOutputTokens ? budget : pricing.maxOutputTokens;
  return capped > 0n ? capped : 1n;
}

export function preflightCaptionGeneration(input: {
  pricing: CaptionModelPricing;
  markupBps: number;
  mode: string;
  textBytes: number;
  imageCount: number;
}): CaptionPreflight {
  if (!Number.isSafeInteger(input.textBytes) || input.textBytes < 0) {
    throw new ApiError(
      503,
      "service_unavailable",
      "Caption request input size is invalid",
    );
  }
  if (!Number.isSafeInteger(input.imageCount) || input.imageCount < 0) {
    throw new ApiError(
      503,
      "service_unavailable",
      "Caption request image count is invalid",
    );
  }
  if (input.imageCount > 0 && input.pricing.imageInputTokens === null) {
    throw new ApiError(
      503,
      "caption_pricing_unavailable",
      `Image input pricing is not configured for model ${input.pricing.model}`,
    );
  }
  const imageTokens = input.pricing.imageInputTokens ?? 0n;
  const inputUpperBoundTokens =
    BigInt(input.textBytes) +
    MESSAGE_OVERHEAD_TOKENS +
    BigInt(input.imageCount) * imageTokens;
  if (inputUpperBoundTokens > input.pricing.maxInputTokens) {
    throw new ApiError(
      400,
      "caption_input_too_large",
      `Caption request exceeds the configured input limit for ${input.pricing.model}`,
    );
  }
  const requestMaxOutputTokens = captionRequestMaxOutputTokens(
    input.mode,
    input.pricing,
  );
  const baseUpperBoundMicroUsd =
    tokenCostMicroUsd(
      inputUpperBoundTokens,
      input.pricing.inputMicroUsdPerMillion,
    ) +
    tokenCostMicroUsd(
      requestMaxOutputTokens,
      input.pricing.outputMicroUsdPerMillion,
    );
  const billedUpperBoundMicroUsd = applyCaptionMarkupMicroUsd(
    baseUpperBoundMicroUsd,
    input.markupBps,
  );
  const reservedMicroUsd =
    billedUpperBoundMicroUsd > 0n ? billedUpperBoundMicroUsd : 1n;
  return {
    pricing: input.pricing,
    pricingBasis: captionPricingBasis(
      { markupBps: input.markupBps },
      input.pricing,
      requestMaxOutputTokens,
    ),
    requestMaxOutputTokens,
    inputUpperBoundTokens,
    baseUpperBoundMicroUsd,
    billedUpperBoundMicroUsd,
    reservedMicroUsd,
  };
}

export function normalizeCaptionOperationKey(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length < 8 || trimmed.length > 120) {
    throw new ApiError(
      400,
      "bad_request",
      "Idempotency-Key must be between 8 and 120 characters",
    );
  }
  return trimmed;
}

export function captionReference(
  orgId: string,
  operationKey: string,
): string {
  const candidate = `caption:${orgId}:${operationKey}`;
  if (Buffer.byteLength(candidate) <= MAX_REFERENCE_LENGTH) return candidate;
  const digest = createHash("sha256").update(candidate).digest("hex");
  return `caption:${digest}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function nonNegativeInt(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return Math.trunc(value);
  }
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    if (Number.isSafeInteger(parsed) && parsed >= 0) return parsed;
  }
  return null;
}

function providerCostUsd(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return value <= MAX_PROVIDER_COST_USD ? value : null;
  }
  if (typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value.trim())) {
    const parsed = Number(value.trim());
    if (
      Number.isFinite(parsed) &&
      parsed >= 0 &&
      parsed <= MAX_PROVIDER_COST_USD
    )
      return parsed;
  }
  return null;
}

export function parseCaptionProviderUsage(
  payload: unknown,
): CaptionProviderUsage {
  const usage =
    isRecord(payload) && isRecord(payload.usage) ? payload.usage : null;
  const modelRaw = isRecord(payload) ? payload.model : undefined;
  const model =
    typeof modelRaw === "string" &&
    modelRaw.trim() &&
    modelRaw.trim().length <= 200 &&
    !/[\u0000-\u001f\u007f]/.test(modelRaw)
      ? modelRaw.trim()
      : null;
  if (!usage) {
    return {
      costUsd: null,
      inputTokens: null,
      outputTokens: null,
      totalTokens: null,
      model,
    };
  }
  return {
    costUsd: providerCostUsd(usage.cost),
    inputTokens: nonNegativeInt(usage.prompt_tokens ?? usage.input_tokens),
    outputTokens: nonNegativeInt(
      usage.completion_tokens ?? usage.output_tokens,
    ),
    totalTokens: nonNegativeInt(usage.total_tokens),
    model,
  };
}

/**
 * Resolves only measured provider cost or configured per-model token rates
 * from recorded usage. Missing or unusable usage stays unresolved; it never
 * falls back to charging the reservation ceiling.
 */
export function resolveCaptionCharge(
  usage: CaptionProviderUsage,
  pricingBasis: CaptionPricingBasis,
): CaptionChargeResolution {
  if (usage.costUsd !== null) {
    const baseMicroUsd = BigInt(
      Math.max(0, Math.ceil(usage.costUsd * 1_000_000)),
    );
    return {
      resolved: true,
      baseMicroUsd,
      billedMicroUsd: applyCaptionMarkupMicroUsd(
        baseMicroUsd,
        pricingBasis.markupBps,
      ),
      costSource: "provider_reported_cost",
    };
  }
  if (
    usage.inputTokens !== null &&
    usage.outputTokens !== null &&
    (usage.model === null || usage.model === pricingBasis.model)
  ) {
    const baseMicroUsd =
      tokenCostMicroUsd(
        BigInt(usage.inputTokens),
        BigInt(pricingBasis.inputMicroUsdPerMillion),
      ) +
      tokenCostMicroUsd(
        BigInt(usage.outputTokens),
        BigInt(pricingBasis.outputMicroUsdPerMillion),
      );
    return {
      resolved: true,
      baseMicroUsd,
      billedMicroUsd: applyCaptionMarkupMicroUsd(
        baseMicroUsd,
        pricingBasis.markupBps,
      ),
      costSource: "configured_token_rates",
    };
  }
  return {
    resolved: false,
    baseMicroUsd: null,
    billedMicroUsd: null,
    costSource: "unresolved_usage",
  };
}

function billingApiError(error: unknown, fallback: string): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof BillingRequestError) {
    if (error.status === 400)
      return new ApiError(400, "bad_request", error.message);
    if (error.status === 409)
      return new ApiError(409, "conflict", error.message);
    return new ApiError(503, "service_unavailable", fallback);
  }
  return new ApiError(503, "service_unavailable", fallback);
}

export async function reserveCaptionGeneration(options: {
  client: BillingClient;
  orgId: string;
  operationKey: string;
  reference: string;
  amountMicroUsd: bigint;
  pricingBasis: CaptionPricingBasis;
  mode: string;
  model: string;
  log?: CaptionBillingLog;
}): Promise<CaptionReservation> {
  const amountMicroUsd =
    options.amountMicroUsd > 0n ? options.amountMicroUsd : 1n;
  let result;
  try {
    result = await options.client.reserveCredits({
      tenantId: options.orgId,
      workspaceId: options.orgId,
      amountMicroUsd: amountMicroUsd.toString(),
      reference: options.reference,
      idempotencyKey: options.reference,
      ttlSeconds: CAPTION_RESERVATION_TTL_SECONDS,
      metadata: {
        product: "growth",
        orgId: options.orgId,
        workspaceId: options.orgId,
        operationKey: options.operationKey,
        reference: options.reference,
        kind: "caption_generation",
        mode: options.mode,
        model: options.model,
        fundingSource: "managed",
        pricingBasis: options.pricingBasis,
      },
    });
  } catch (error) {
    options.log?.warn?.(
      {
        event: "caption_assist.billing_reserve_failed",
        orgId: options.orgId,
        reference: options.reference,
      },
      "Caption generation credit reservation failed",
    );
    throw billingApiError(
      error,
      "Billing service is unavailable for caption generation",
    );
  }
  if (result.replayed) {
    if (result.status === "reserved" && result.reservationId) {
      options.log?.warn?.(
        {
          event: "caption_assist.billing_reserve_recovered",
          orgId: options.orgId,
          reference: options.reference,
          reservationId: result.reservationId,
        },
        "Recovered existing caption generation credit reservation",
      );
      return {
        client: options.client,
        orgId: options.orgId,
        operationKey: options.operationKey,
        reference: options.reference,
        reservationId: result.reservationId,
        reservedMicroUsd: result.reservedMicroUsd || amountMicroUsd.toString(),
        mode: options.mode,
        model: options.model,
        pricingBasis: options.pricingBasis,
      };
    }
    options.log?.warn?.(
      {
        event: "caption_assist.billing_replay",
        orgId: options.orgId,
        reference: options.reference,
        reservationId: result.reservationId,
        status: result.status,
      },
      "Caption generation replay blocked before provider call",
    );
    throw new ApiError(
      409,
      "caption_request_replayed",
      result.status === "settled"
        ? "This caption request has already been completed. Start a new request with a new Idempotency-Key."
        : "This caption request has already been processed. Start a new request with a new Idempotency-Key.",
    );
  }
  if (!result.reserved || !result.reservationId) {
    const spendCap = result.rejectionReason === "spend_cap_exceeded";
    options.log?.warn?.(
      {
        event: "caption_assist.billing_denied",
        orgId: options.orgId,
        reference: options.reference,
        reason: result.rejectionReason ?? "not_reserved",
        requiredMicroUsd: result.requiredMicroUsd,
        availableMicroUsd: result.availableMicroUsd,
      },
      "Caption generation denied by billing",
    );
    throw new ApiError(
      403,
      spendCap ? "spend_cap_exceeded" : "ai_allowance_exhausted",
      spendCap
        ? "This workspace has reached its monthly AI spend cap."
        : "The monthly AI usage allowance is used up. Upgrade your plan or wait for the next billing period.",
    );
  }
  return {
    client: options.client,
    orgId: options.orgId,
    operationKey: options.operationKey,
    reference: options.reference,
    reservationId: result.reservationId,
    reservedMicroUsd: result.reservedMicroUsd || amountMicroUsd.toString(),
    mode: options.mode,
    model: options.model,
    pricingBasis: options.pricingBasis,
  };
}

function settlementMetadata(
  input: Pick<
    CaptionSettlementInput,
    | "orgId"
    | "operationKey"
    | "reference"
    | "reservationId"
    | "reservedMicroUsd"
    | "mode"
    | "model"
    | "pricingBasis"
    | "usage"
    | "baseMicroUsd"
    | "billedMicroUsd"
    | "costSource"
  >,
): Record<string, unknown> {
  return {
    product: "growth",
    orgId: input.orgId,
    workspaceId: input.orgId,
    operationKey: input.operationKey,
    kind: "caption_generation",
    mode: input.mode,
    model: input.model,
    providerModel: input.usage.model,
    fundingSource: "managed",
    pricingBasis: input.pricingBasis,
    providerCostMicroUsd: input.baseMicroUsd.toString(),
    billedMicroUsd: input.billedMicroUsd.toString(),
    costSource: input.costSource,
    inputTokens: input.usage.inputTokens,
    outputTokens: input.usage.outputTokens,
    totalTokens: input.usage.totalTokens,
    reservedMicroUsd: input.reservedMicroUsd,
  };
}

export interface CaptionSettlementInput {
  client: BillingClient;
  orgId: string;
  operationKey: string;
  reference: string;
  reservationId: string;
  reservedMicroUsd: string;
  mode: string;
  model: string;
  pricingBasis: CaptionPricingBasis;
  usage: CaptionProviderUsage;
  baseMicroUsd: bigint;
  billedMicroUsd: bigint;
  costSource: CaptionResolvedCostSource;
  log?: CaptionBillingLog;
}

function receiptBase(
  input: Pick<
    CaptionSettlementInput,
    | "reference"
    | "reservationId"
    | "reservedMicroUsd"
    | "pricingBasis"
    | "usage"
    | "baseMicroUsd"
    | "billedMicroUsd"
    | "costSource"
  >,
): Omit<
  CaptionBillingReceipt,
  | "status"
  | "chargedMicroUsd"
  | "shortfallMicroUsd"
  | "balance"
  | "ledgerId"
  | "settlementMethod"
  | "reconciliationRequired"
> {
  return {
    reference: input.reference,
    reservationId: input.reservationId,
    reservedMicroUsd: input.reservedMicroUsd,
    providerCostMicroUsd: input.baseMicroUsd.toString(),
    billedMicroUsd: input.billedMicroUsd.toString(),
    markupBps: input.pricingBasis.markupBps,
    costSource: input.costSource,
    providerModel: input.usage.model,
    inputTokens: input.usage.inputTokens,
    outputTokens: input.usage.outputTokens,
    totalTokens: input.usage.totalTokens,
  };
}

function receiptFromSettlement(
  input: CaptionSettlementInput,
  result: BillingCreditSettlementResult,
): CaptionBillingReceipt {
  return {
    ...receiptBase(input),
    status: "settled",
    chargedMicroUsd: result.chargedMicroUsd,
    shortfallMicroUsd: result.shortfallMicroUsd,
    balance: result.balance,
    ledgerId: result.ledgerId,
    settlementMethod: "reservation",
    reconciliationRequired: false,
  };
}

function receiptFromUsageFallback(
  input: CaptionSettlementInput,
  result: BillingUsageEventResult,
): CaptionBillingReceipt {
  return {
    ...receiptBase(input),
    status: "settled",
    chargedMicroUsd: result.creditsCharged,
    shortfallMicroUsd: result.shortfall,
    balance: result.balance,
    ledgerId: null,
    settlementMethod: "usage_fallback",
    reconciliationRequired: false,
  };
}

export function pendingCaptionReceipt(input: {
  reference: string;
  reservationId: string;
  reservedMicroUsd: string;
  pricingBasis: CaptionPricingBasis;
  usage: CaptionProviderUsage;
  baseMicroUsd: bigint;
  billedMicroUsd: bigint;
  costSource: CaptionResolvedCostSource;
}): CaptionBillingReceipt {
  return {
    ...receiptBase(input),
    status: "pending_settlement",
    chargedMicroUsd: null,
    shortfallMicroUsd: null,
    balance: null,
    ledgerId: null,
    settlementMethod: null,
    reconciliationRequired: false,
  };
}

export function unresolvedCaptionReceipt(input: {
  reference: string;
  reservationId: string | null;
  reservedMicroUsd: string;
  pricingBasis: CaptionPricingBasis;
  usage: CaptionProviderUsage;
}): CaptionBillingReceipt {
  return {
    status: "unresolved_cost",
    reference: input.reference,
    reservationId: input.reservationId,
    reservedMicroUsd: input.reservedMicroUsd,
    providerCostMicroUsd: null,
    billedMicroUsd: null,
    chargedMicroUsd: null,
    shortfallMicroUsd: null,
    balance: null,
    ledgerId: null,
    markupBps: input.pricingBasis.markupBps,
    costSource: "unresolved_usage",
    settlementMethod: null,
    reconciliationRequired: true,
    providerModel: input.usage.model,
    inputTokens: input.usage.inputTokens,
    outputTokens: input.usage.outputTokens,
    totalTokens: input.usage.totalTokens,
  };
}

export async function settleCaptionGeneration(
  input: CaptionSettlementInput,
): Promise<{
  receipt: CaptionBillingReceipt;
  settlementMethod: "reservation" | "usage_fallback";
}> {
  const metadata = settlementMetadata(input);
  try {
    const result = await input.client.settleCreditReservation(
      input.reservationId,
      {
        tenantId: input.orgId,
        workspaceId: input.orgId,
        actualMicroUsd: input.billedMicroUsd.toString(),
        meterKey: CAPTION_BILLING_METER,
        reference: input.reference,
        metadata,
      },
    );
    const receipt = receiptFromSettlement(input, result);
    input.log?.info?.(
      {
        event: "caption_assist.billing_settled",
        orgId: input.orgId,
        reference: receipt.reference,
        reservationId: receipt.reservationId,
        providerCostMicroUsd: receipt.providerCostMicroUsd,
        billedMicroUsd: receipt.billedMicroUsd,
        chargedMicroUsd: receipt.chargedMicroUsd,
        shortfallMicroUsd: receipt.shortfallMicroUsd,
        markupBps: receipt.markupBps,
        costSource: receipt.costSource,
        settlementMethod: "reservation",
      },
      "Caption generation usage settled",
    );
    return { receipt, settlementMethod: "reservation" };
  } catch (error) {
    if (
      error instanceof BillingRequestError &&
      error.status === 409 &&
      /expired/i.test(error.message)
    ) {
      // Billing currently refuses to settle an expired reservation. Keep the
      // already-earned charge intent by recording the same measured amount as
      // an idempotent usage event instead of losing it at expiry.
      try {
        const result = await input.client.usage({
          tenantId: input.orgId,
          meterKey: CAPTION_BILLING_METER,
          quantity: input.billedMicroUsd.toString(),
          sourceType: "caption_settlement",
          sourceId: input.reservationId,
          idempotencyKey: `caption-settlement:${input.reservationId}`,
          metadata: {
            ...metadata,
            settlementMethod: "usage_fallback",
          },
        });
        const receipt = receiptFromUsageFallback(input, result);
        input.log?.warn?.(
          {
            event: "caption_assist.billing_settled_after_expiry",
            orgId: input.orgId,
            reference: receipt.reference,
            reservationId: receipt.reservationId,
            providerCostMicroUsd: receipt.providerCostMicroUsd,
            billedMicroUsd: receipt.billedMicroUsd,
            chargedMicroUsd: receipt.chargedMicroUsd,
            shortfallMicroUsd: receipt.shortfallMicroUsd,
            costSource: receipt.costSource,
            settlementMethod: "usage_fallback",
          },
          "Caption generation usage settled through the usage event fallback after reservation expiry",
        );
        return { receipt, settlementMethod: "usage_fallback" };
      } catch (fallbackError) {
        input.log?.error?.(
          {
            event: "caption_assist.billing_settlement_failed",
            orgId: input.orgId,
            reference: input.reference,
            reservationId: input.reservationId,
            providerCostMicroUsd: input.baseMicroUsd.toString(),
            billedMicroUsd: input.billedMicroUsd.toString(),
            costSource: input.costSource,
            settlementMethod: "usage_fallback",
          },
          "Caption generation usage settlement failed after reservation expiry",
        );
        throw billingApiError(
          fallbackError,
          "Caption generation usage could not be settled",
        );
      }
    }
    input.log?.error?.(
      {
        event: "caption_assist.billing_settlement_failed",
        orgId: input.orgId,
        reference: input.reference,
        reservationId: input.reservationId,
        providerCostMicroUsd: input.baseMicroUsd.toString(),
        billedMicroUsd: input.billedMicroUsd.toString(),
        costSource: input.costSource,
      },
      "Caption generation usage settlement failed",
    );
    throw billingApiError(
      error,
      "Caption generation usage could not be settled",
    );
  }
}

export async function releaseCaptionGeneration(
  input: {
    client: BillingClient;
    orgId: string;
    operationKey: string;
    reference: string;
    reservationId: string;
  },
  reason: string,
  log?: CaptionBillingLog,
): Promise<void> {
  try {
    await input.client.releaseCreditReservation(input.reservationId, {
      tenantId: input.orgId,
      reason,
    });
    log?.info?.(
      {
        event: "caption_assist.billing_released",
        orgId: input.orgId,
        reference: input.reference,
        reservationId: input.reservationId,
        reason,
      },
      "Caption generation reservation released",
    );
  } catch (error) {
    log?.error?.(
      {
        event: "caption_assist.billing_release_failed",
        orgId: input.orgId,
        reference: input.reference,
        reservationId: input.reservationId,
        reason,
      },
      "Caption generation reservation release failed",
    );
    throw billingApiError(
      error,
      "Caption generation reservation could not be released",
    );
  }
}

export function newCaptionOperationKey(): string {
  return `cap_${randomUUID()}`;
}
