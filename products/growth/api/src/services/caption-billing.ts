import { createHash, randomUUID } from "node:crypto";
import type { BillingCreditSettlementResult } from "@kasitek-labs/contracts";
import {
  BillingClient,
  BillingRequestError,
} from "@kasitek-labs/server-support/billing-client";
import { ApiError } from "../error.js";

export const CAPTION_BILLING_METER = "growth_ai_cost";
const MAX_REFERENCE_LENGTH = 240;
const DEFAULT_RESERVATION_BASE_MICRO_USD = 50_000n;
const MAX_PROVIDER_COST_USD = 1_000_000;

export interface CaptionBillingLog {
  info?(fields: Record<string, unknown>, message?: string): void;
  warn?(fields: Record<string, unknown>, message?: string): void;
  error?(fields: Record<string, unknown>, message?: string): void;
}

export interface CaptionBillingConfig {
  markupBps: number;
  reservationBaseMicroUsd: bigint;
  inputMicroUsdPerMillion: bigint | null;
  outputMicroUsdPerMillion: bigint | null;
}

export interface CaptionPricingBasis {
  version: "caption-assist-v1";
  meterKey: string;
  markupBps: number;
  reservationBaseMicroUsd: string;
  inputMicroUsdPerMillion: string | null;
  outputMicroUsdPerMillion: string | null;
}

export interface CaptionProviderUsage {
  costUsd: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  model: string | null;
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
  config: CaptionBillingConfig;
  pricingBasis: CaptionPricingBasis;
}

export interface CaptionBillingReceipt {
  reference: string;
  reservationId: string;
  reservedMicroUsd: string;
  providerCostMicroUsd: string;
  billedMicroUsd: string;
  chargedMicroUsd: string;
  shortfallMicroUsd: string;
  balance: string;
  ledgerId: string | null;
  markupBps: number;
  costSource: CaptionCostSource;
  providerModel: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
}

export type CaptionCostSource =
  | "provider_reported_cost"
  | "configured_token_rates"
  | "reservation_upper_bound";

function envValue(
  env: Record<string, string | undefined>,
  ...names: string[]
): string | undefined {
  for (const name of names) {
    const value = env[name]?.trim();
    if (value) return value;
  }
  return undefined;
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

function bigintEnv(
  value: string | undefined,
  fallback: bigint,
  min: bigint,
  max: bigint,
  name: string,
): bigint {
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(value)) {
    throw new ApiError(503, "service_unavailable", `${name} must be an integer`);
  }
  const parsed = BigInt(value);
  if (parsed < min || parsed > max) {
    throw new ApiError(503, "service_unavailable", `${name} is out of range`);
  }
  return parsed;
}

function optionalRate(
  value: string | undefined,
  name: string,
): bigint | null {
  if (value === undefined) return null;
  if (!/^\d+$/.test(value)) {
    throw new ApiError(503, "service_unavailable", `${name} must be an integer`);
  }
  const parsed = BigInt(value);
  if (parsed > 1_000_000_000_000n) {
    throw new ApiError(503, "service_unavailable", `${name} is out of range`);
  }
  return parsed;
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
 * override exists for isolated tuning. The default of zero preserves the
 * current documented no-markup policy until a published price changes it.
 */
export function captionBillingConfig(
  env: Record<string, string | undefined>,
): CaptionBillingConfig {
  const markupBps = integerEnv(
    envValue(env, "CAPTION_ASSIST_MARKUP_BPS", "GROWTH_AI_MARKUP_BPS"),
    0,
    0,
    10_000,
    "Caption AI markup",
  );
  const reservationBaseMicroUsd = bigintEnv(
    env.CAPTION_ASSIST_RESERVATION_MICRO_USD?.trim() || undefined,
    DEFAULT_RESERVATION_BASE_MICRO_USD,
    1n,
    1_000_000_000n,
    "Caption reservation ceiling",
  );
  return {
    markupBps,
    reservationBaseMicroUsd,
    inputMicroUsdPerMillion: optionalRate(
      env.CAPTION_ASSIST_INPUT_MICRO_USD_PER_M?.trim() || undefined,
      "Caption input token rate",
    ),
    outputMicroUsdPerMillion: optionalRate(
      env.CAPTION_ASSIST_OUTPUT_MICRO_USD_PER_M?.trim() || undefined,
      "Caption output token rate",
    ),
  };
}

export function captionPricingBasis(
  config: CaptionBillingConfig,
): CaptionPricingBasis {
  return {
    version: "caption-assist-v1",
    meterKey: CAPTION_BILLING_METER,
    markupBps: config.markupBps,
    reservationBaseMicroUsd: config.reservationBaseMicroUsd.toString(),
    inputMicroUsdPerMillion:
      config.inputMicroUsdPerMillion?.toString() ?? null,
    outputMicroUsdPerMillion:
      config.outputMicroUsdPerMillion?.toString() ?? null,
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
  const usage = isRecord(payload) && isRecord(payload.usage) ? payload.usage : null;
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

export function resolveCaptionCharge(
  usage: CaptionProviderUsage,
  config: CaptionBillingConfig,
): {
  baseMicroUsd: bigint;
  billedMicroUsd: bigint;
  costSource: CaptionCostSource;
} {
  let baseMicroUsd: bigint;
  let costSource: CaptionCostSource;
  if (usage.costUsd !== null) {
    baseMicroUsd = BigInt(Math.max(0, Math.ceil(usage.costUsd * 1_000_000)));
    costSource = "provider_reported_cost";
  } else if (
    usage.inputTokens !== null &&
    usage.outputTokens !== null &&
    config.inputMicroUsdPerMillion !== null &&
    config.outputMicroUsdPerMillion !== null
  ) {
    const inputCost =
      (BigInt(usage.inputTokens) * config.inputMicroUsdPerMillion + 999_999n) /
      1_000_000n;
    const outputCost =
      (BigInt(usage.outputTokens) * config.outputMicroUsdPerMillion + 999_999n) /
      1_000_000n;
    baseMicroUsd = inputCost + outputCost;
    costSource = "configured_token_rates";
  } else {
    // Provider usage is unknown. Charge the reserved ceiling rather than making
    // the operation free, and retain the source in settlement metadata.
    baseMicroUsd = config.reservationBaseMicroUsd;
    costSource = "reservation_upper_bound";
  }
  return {
    baseMicroUsd,
    billedMicroUsd: applyCaptionMarkupMicroUsd(
      baseMicroUsd,
      config.markupBps,
    ),
    costSource,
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
  operationKey?: string;
  config: CaptionBillingConfig;
  mode: string;
  model: string;
  log?: CaptionBillingLog;
}): Promise<CaptionReservation> {
  const operationKey =
    options.operationKey === undefined
      ? `cap_${randomUUID()}`
      : normalizeCaptionOperationKey(options.operationKey);
  const reference = captionReference(options.orgId, operationKey);
  const pricingBasis = captionPricingBasis(options.config);
  const reserveBase = applyCaptionMarkupMicroUsd(
    options.config.reservationBaseMicroUsd,
    options.config.markupBps,
  );
  const amountMicroUsd = reserveBase > 0n ? reserveBase : 1n;
  let result;
  try {
    result = await options.client.reserveCredits({
      tenantId: options.orgId,
      workspaceId: options.orgId,
      amountMicroUsd: amountMicroUsd.toString(),
      reference,
      idempotencyKey: reference,
      ttlSeconds: 60,
      metadata: {
        product: "growth",
        orgId: options.orgId,
        workspaceId: options.orgId,
        operationKey,
        reference,
        kind: "caption_generation",
        mode: options.mode,
        model: options.model,
        fundingSource: "managed",
        pricingBasis,
      },
    });
  } catch (error) {
    options.log?.warn?.(
      {
        event: "caption_assist.billing_reserve_failed",
        orgId: options.orgId,
        reference,
      },
      "Caption generation credit reservation failed",
    );
    throw billingApiError(
      error,
      "Billing service is unavailable for caption generation",
    );
  }
  if (result.replayed) {
    options.log?.warn?.(
      {
        event: "caption_assist.billing_replay",
        orgId: options.orgId,
        reference,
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
        reference,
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
    operationKey,
    reference,
    reservationId: result.reservationId,
    reservedMicroUsd: result.reservedMicroUsd || amountMicroUsd.toString(),
    mode: options.mode,
    model: options.model,
    config: options.config,
    pricingBasis,
  };
}

export async function settleCaptionGeneration(
  reservation: CaptionReservation,
  usage: CaptionProviderUsage,
  log?: CaptionBillingLog,
): Promise<CaptionBillingReceipt> {
  const charge = resolveCaptionCharge(usage, reservation.config);
  let result: BillingCreditSettlementResult;
  try {
    result = await reservation.client.settleCreditReservation(
      reservation.reservationId,
      {
        tenantId: reservation.orgId,
        workspaceId: reservation.orgId,
        actualMicroUsd: charge.billedMicroUsd.toString(),
        meterKey: CAPTION_BILLING_METER,
        reference: reservation.reference,
        metadata: {
          product: "growth",
          orgId: reservation.orgId,
          workspaceId: reservation.orgId,
          operationKey: reservation.operationKey,
          kind: "caption_generation",
          mode: reservation.mode,
          model: reservation.model,
          providerModel: usage.model,
          fundingSource: "managed",
          pricingBasis: reservation.pricingBasis,
          providerCostMicroUsd: charge.baseMicroUsd.toString(),
          billedMicroUsd: charge.billedMicroUsd.toString(),
          costSource: charge.costSource,
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          totalTokens: usage.totalTokens,
          reservedMicroUsd: reservation.reservedMicroUsd,
        },
      },
    );
  } catch (error) {
    // Provider work already succeeded, so funds are owed. Do not release the
    // reservation; it expires by TTL and needs durable settlement retry.
    log?.error?.(
      {
        event: "caption_assist.billing_settlement_failed",
        orgId: reservation.orgId,
        reference: reservation.reference,
        reservationId: reservation.reservationId,
        providerCostMicroUsd: charge.baseMicroUsd.toString(),
        billedMicroUsd: charge.billedMicroUsd.toString(),
        costSource: charge.costSource,
      },
      "Caption generation usage settlement failed",
    );
    throw billingApiError(
      error,
      "Caption generation usage could not be settled",
    );
  }
  const receipt: CaptionBillingReceipt = {
    reference: reservation.reference,
    reservationId: reservation.reservationId,
    reservedMicroUsd: reservation.reservedMicroUsd,
    providerCostMicroUsd: charge.baseMicroUsd.toString(),
    billedMicroUsd: charge.billedMicroUsd.toString(),
    chargedMicroUsd: result.chargedMicroUsd,
    shortfallMicroUsd: result.shortfallMicroUsd,
    balance: result.balance,
    ledgerId: result.ledgerId,
    markupBps: reservation.config.markupBps,
    costSource: charge.costSource,
    providerModel: usage.model,
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    totalTokens: usage.totalTokens,
  };
  log?.info?.(
    {
      event: "caption_assist.billing_settled",
      orgId: reservation.orgId,
      reference: receipt.reference,
      reservationId: receipt.reservationId,
      providerCostMicroUsd: receipt.providerCostMicroUsd,
      billedMicroUsd: receipt.billedMicroUsd,
      chargedMicroUsd: receipt.chargedMicroUsd,
      shortfallMicroUsd: receipt.shortfallMicroUsd,
      markupBps: receipt.markupBps,
      costSource: receipt.costSource,
    },
    "Caption generation usage settled",
  );
  return receipt;
}

export async function releaseCaptionGeneration(
  reservation: CaptionReservation,
  reason: string,
  log?: CaptionBillingLog,
): Promise<void> {
  try {
    await reservation.client.releaseCreditReservation(
      reservation.reservationId,
      { tenantId: reservation.orgId, reason },
    );
    log?.info?.(
      {
        event: "caption_assist.billing_released",
        orgId: reservation.orgId,
        reference: reservation.reference,
        reservationId: reservation.reservationId,
        reason,
      },
      "Caption generation reservation released",
    );
  } catch (error) {
    log?.error?.(
      {
        event: "caption_assist.billing_release_failed",
        orgId: reservation.orgId,
        reference: reservation.reference,
        reservationId: reservation.reservationId,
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
