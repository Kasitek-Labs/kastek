import type { CloudInferenceConfig } from "../config.js";
import type { FetchLike } from "../hosts/verify.js";
import {
  OPENROUTER_MODELS_URL,
  parseFreeOpenRouterModels,
  parseOpenRouterReasoningEfforts,
} from "./free-models.js";

const MODEL_CATALOG_CACHE_TTL_MS = 5 * 60_000;
const MODEL_CATALOG_TIMEOUT_MS = 8_000;

export type ManagedModelTier = "free" | "free_credit" | "paid";

export interface CatalogModel {
  id: string;
  name: string;
  contextLength?: number;
  /** Explicit per-model reasoning effort levels published by OpenRouter. */
  reasoningEfforts?: string[];
  tier: ManagedModelTier;
  /** Upstream wholesale rate in micro-USD per 1,000,000 tokens. Internal only. */
  inputMicroUsdPerMillion: number;
  /** Upstream wholesale rate in micro-USD per 1,000,000 tokens. Internal only. */
  outputMicroUsdPerMillion: number;
}

export interface ModelCatalogPricingConfig {
  markupBps: number;
  freeCreditModels: string[];
  paidModels: string[];
  freeCreditMaxInputMicroUsdPerM: number;
  freeCreditMaxOutputMicroUsdPerM: number;
  defaultModel: string;
}

export interface ModelCatalog {
  list(options?: { refresh?: boolean }): Promise<CatalogModel[]>;
  find(modelId: string): Promise<CatalogModel | null>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/**
 * Converts an OpenRouter USD-per-token decimal (e.g. "0.00000027") into integer
 * micro-USD per 1,000,000 tokens (e.g. 270_000), rounding up. Returns null for
 * missing, negative, non-finite or excessively precise values.
 */
export function parseUsdPerTokenToMicroUsdPerMillion(value: unknown): number | null {
  const raw =
    typeof value === "number" && Number.isFinite(value) && value >= 0
      ? String(value)
      : typeof value === "string"
        ? value.trim()
        : "";
  if (!raw || !/^\d+(?:\.\d+)?$/.test(raw)) return null;
  const [whole, fraction = ""] = raw.split(".");
  if (fraction.length > 18) return null;
  try {
    const scale = 10n ** BigInt(fraction.length);
    const numerator = BigInt(`${whole || "0"}${fraction}`) * 1_000_000_000_000n;
    const result = (numerator + scale - 1n) / scale;
    if (result > BigInt(Number.MAX_SAFE_INTEGER)) return null;
    return Number(result);
  } catch {
    return null;
  }
}

export function defaultCatalogModel(modelId: string): CatalogModel {
  return {
    id: modelId,
    name: "Nexus Default",
    tier: "free",
    inputMicroUsdPerMillion: 0,
    outputMicroUsdPerMillion: 0,
  };
}

function rowContextLength(row: Record<string, unknown>): number | undefined {
  const value = row.context_length;
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.trunc(value)
    : undefined;
}

function rowName(row: Record<string, unknown>, id: string): string {
  const raw = typeof row.name === "string" ? row.name.trim() : "";
  return raw ? raw.slice(0, 160) : id;
}

function rowPricing(
  row: Record<string, unknown>,
): { input: number; output: number } | null {
  const pricing = isRecord(row.pricing) ? row.pricing : null;
  if (!pricing) return null;
  const input = parseUsdPerTokenToMicroUsdPerMillion(pricing.prompt);
  const output = parseUsdPerTokenToMicroUsdPerMillion(pricing.completion);
  if (input === null || output === null) return null;
  return { input, output };
}

export function parseModelCatalog(
  payload: unknown,
  config: ModelCatalogPricingConfig,
): CatalogModel[] {
  if (!isRecord(payload) || !Array.isArray(payload.data)) {
    throw new Error("unexpected OpenRouter model list response");
  }
  const rows = new Map<string, Record<string, unknown>>();
  for (const row of payload.data) {
    if (!isRecord(row)) continue;
    const id = typeof row.id === "string" ? row.id.trim() : "";
    if (!id || id.length > 200) continue;
    rows.set(id, row);
  }

  const models: CatalogModel[] = [];
  const seen = new Set<string>();

  const freeModels = parseFreeOpenRouterModels(payload);
  for (const free of freeModels) {
    seen.add(free.id);
    models.push({
      id: free.id,
      name: free.name,
      ...(free.contextLength !== undefined ? { contextLength: free.contextLength } : {}),
      ...(free.reasoningEfforts?.length ? { reasoningEfforts: [...free.reasoningEfforts] } : {}),
      tier: "free",
      inputMicroUsdPerMillion: 0,
      outputMicroUsdPerMillion: 0,
    });
  }

  const addAllowlisted = (
    id: string,
    tier: "free_credit" | "paid",
    guardrail: { input: number; output: number } | null,
  ) => {
    if (seen.has(id) || id === config.defaultModel) return;
    const row = rows.get(id);
    if (!row) return;
    const pricing = rowPricing(row);
    if (!pricing) return;
    if (
      guardrail &&
      (pricing.input > guardrail.input || pricing.output > guardrail.output)
    )
      return;
    seen.add(id);
    const contextLength = rowContextLength(row);
    const reasoningEfforts = parseOpenRouterReasoningEfforts(row);
    models.push({
      id,
      name: rowName(row, id),
      ...(contextLength !== undefined ? { contextLength } : {}),
      ...(reasoningEfforts ? { reasoningEfforts } : {}),
      tier,
      inputMicroUsdPerMillion: pricing.input,
      outputMicroUsdPerMillion: pricing.output,
    });
  };

  for (const id of config.freeCreditModels)
    addAllowlisted(id, "free_credit", {
      input: config.freeCreditMaxInputMicroUsdPerM,
      output: config.freeCreditMaxOutputMicroUsdPerM,
    });
  for (const id of config.paidModels) addAllowlisted(id, "paid", null);

  return models;
}

export function createModelCatalog(options: {
  fetchImpl: FetchLike;
  config: ModelCatalogPricingConfig;
  now?: () => number;
  ttlMs?: number;
}): ModelCatalog {
  const now = options.now ?? Date.now;
  const ttlMs = options.ttlMs ?? MODEL_CATALOG_CACHE_TTL_MS;
  let cached: { models: CatalogModel[]; fetchedAt: number } | null = null;
  let inflight: Promise<CatalogModel[]> | null = null;

  const load = async (): Promise<CatalogModel[]> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), MODEL_CATALOG_TIMEOUT_MS);
    try {
      const response = await options.fetchImpl(OPENROUTER_MODELS_URL, {
        method: "GET",
        headers: { accept: "application/json" },
        signal: controller.signal,
        redirect: "manual",
      });
      if (!response.ok) {
        throw new Error(`OpenRouter model list failed with HTTP ${response.status}`);
      }
      return parseModelCatalog(await response.json(), options.config);
    } finally {
      clearTimeout(timer);
    }
  };

  const list = async (listOptions: { refresh?: boolean } = {}): Promise<CatalogModel[]> => {
    if (!listOptions.refresh && cached && now() - cached.fetchedAt < ttlMs)
      return cached.models;
    if (inflight) return inflight;
    inflight = load()
      .then((models) => {
        cached = { models, fetchedAt: now() };
        return models;
      })
      .finally(() => {
        inflight = null;
      });
    try {
      return await inflight;
    } catch (error) {
      if (cached) return cached.models;
      throw error;
    }
  };

  return {
    list,
    async find(modelId: string) {
      const models = await list();
      return models.find((model) => model.id === modelId) ?? null;
    },
  };
}

export function catalogPricingConfig(
  config: CloudInferenceConfig,
): ModelCatalogPricingConfig {
  return {
    markupBps: config.markupBps,
    freeCreditModels: config.freeCreditModels,
    paidModels: config.paidModels,
    freeCreditMaxInputMicroUsdPerM: config.freeCreditMaxInputMicroUsdPerM,
    freeCreditMaxOutputMicroUsdPerM: config.freeCreditMaxOutputMicroUsdPerM,
    defaultModel: config.model,
  };
}

/** Applies the customer markup (basis points) to a micro-USD amount, rounding up. */
export function applyMarkupMicroUsd(amountMicroUsd: number, markupBps: number): number {
  if (!Number.isFinite(amountMicroUsd) || amountMicroUsd <= 0) return 0;
  return Math.ceil((amountMicroUsd * (10_000 + markupBps)) / 10_000);
}

export function customerRatePerMillionMicroUsd(
  rawRate: number,
  markupBps: number,
): number {
  if (rawRate <= 0) return 0;
  return Math.ceil((rawRate * (10_000 + markupBps)) / 10_000);
}

/**
 * Pre-flight worst-case reservation in micro-USD for a billed request:
 * estimated input tokens plus the explicit (or capped default) output budget,
 * at the model's wholesale rate plus markup.
 */
export function estimateReservationMicroUsd(input: {
  model: CatalogModel;
  inputTokens: number;
  maxOutputTokens: number;
  markupBps: number;
}): number {
  const inputCost = Math.ceil(
    (Math.max(0, input.inputTokens) * input.model.inputMicroUsdPerMillion) / 1_000_000,
  );
  const outputCost = Math.ceil(
    (Math.max(0, input.maxOutputTokens) * input.model.outputMicroUsdPerMillion) / 1_000_000,
  );
  return Math.max(1, applyMarkupMicroUsd(inputCost + outputCost, input.markupBps));
}

/**
 * Actual cost to settle after a response completes. Prefers the upstream
 * `usage.cost` when present; otherwise falls back to token counts at the
 * catalog rates. Markup is applied and the result rounds up.
 */
export function computeActualChargeMicroUsd(input: {
  model: CatalogModel;
  inputTokens: number;
  outputTokens: number;
  upstreamCostUsd: number | null;
  markupBps: number;
}): number {
  let base: number;
  if (
    input.upstreamCostUsd !== null &&
    Number.isFinite(input.upstreamCostUsd) &&
    input.upstreamCostUsd >= 0 &&
    input.upstreamCostUsd <= 1_000_000
  ) {
    base = Math.ceil(input.upstreamCostUsd * 1_000_000);
  } else {
    base =
      Math.ceil(
        (Math.max(0, input.inputTokens) * input.model.inputMicroUsdPerMillion) / 1_000_000,
      ) +
      Math.ceil(
        (Math.max(0, input.outputTokens) * input.model.outputMicroUsdPerMillion) / 1_000_000,
      );
  }
  if (base <= 0) return 0;
  return applyMarkupMicroUsd(base, input.markupBps);
}
