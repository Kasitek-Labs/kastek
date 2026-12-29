import type { FetchLike } from "../hosts/verify.js";
import { MANAGED_INFERENCE_MODEL } from "./upstream.js";

export const OPENROUTER_MODELS_URL = "https://openrouter.ai/api/v1/models";
const FREE_MODELS_CACHE_TTL_MS = 5 * 60_000;
const FREE_MODELS_TIMEOUT_MS = 8_000;

export interface FreeInferenceModel {
  id: string;
  name: string;
  contextLength?: number;
  /** Explicit per-model reasoning effort levels published by OpenRouter. */
  reasoningEfforts?: string[];
}

export interface FreeModelCatalog {
  list(options?: { refresh?: boolean }): Promise<FreeInferenceModel[]>;
  allowedModelIds(): Promise<ReadonlySet<string>>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isZeroPrice(value: unknown): boolean {
  if (typeof value === "number") return Number.isFinite(value) && value === 0;
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed === 0;
}

/**
 * Read explicit OpenRouter reasoning effort metadata for one model. The list
 * is normalized (trimmed, de-duplicated, bounded) and `none` is removed when
 * the model marks reasoning as mandatory. No defaults are invented when the
 * upstream row omits the metadata.
 */
export function parseOpenRouterReasoningEfforts(row: Record<string, unknown>): string[] | undefined {
  const reasoning = isRecord(row.reasoning) ? row.reasoning : null;
  if (!reasoning || !Array.isArray(reasoning.supported_efforts)) return undefined;
  const efforts: string[] = [];
  const seen = new Set<string>();
  for (const entry of reasoning.supported_efforts) {
    if (typeof entry !== "string") continue;
    const effort = entry.trim();
    if (!effort || effort.length > 64 || seen.has(effort)) continue;
    seen.add(effort);
    efforts.push(effort);
    if (efforts.length >= 16) break;
  }
  const supported = reasoning.mandatory === true ? efforts.filter((effort) => effort !== "none") : efforts;
  return supported.length > 0 ? supported : undefined;
}

function isFreeChatModel(row: Record<string, unknown>): boolean {
  const pricing = isRecord(row.pricing) ? row.pricing : null;
  if (!pricing || !isZeroPrice(pricing.prompt) || !isZeroPrice(pricing.completion)) {
    return false;
  }
  const architecture = isRecord(row.architecture) ? row.architecture : null;
  if (!architecture) return true;
  if (Array.isArray(architecture.output_modalities)) {
    const outputs = architecture.output_modalities.filter(
      (entry): entry is string => typeof entry === "string",
    );
    if (outputs.length > 0 && (!outputs.includes("text") || outputs.includes("audio"))) {
      return false;
    }
  } else if (typeof architecture.modality === "string") {
    const target = architecture.modality.split("->")[1] ?? "";
    const outputs = target.split("+");
    if (!outputs.includes("text") || outputs.includes("audio")) return false;
  }
  return true;
}

export function parseFreeOpenRouterModels(payload: unknown): FreeInferenceModel[] {
  if (!isRecord(payload) || !Array.isArray(payload.data)) {
    throw new Error("unexpected OpenRouter model list response");
  }
  const byId = new Map<string, FreeInferenceModel>();
  for (const row of payload.data) {
    if (!isRecord(row)) continue;
    const id = typeof row.id === "string" ? row.id.trim() : "";
    if (!id || id.length > 200 || !isFreeChatModel(row)) continue;
    const rawName = typeof row.name === "string" ? row.name.trim() : "";
    const name = rawName ? rawName.slice(0, 160) : id;
    const contextLength =
      typeof row.context_length === "number" &&
      Number.isFinite(row.context_length) &&
      row.context_length > 0
        ? Math.trunc(row.context_length)
        : undefined;
    const reasoningEfforts = parseOpenRouterReasoningEfforts(row);
    byId.set(id, {
      id,
      name,
      ...(contextLength !== undefined ? { contextLength } : {}),
      ...(reasoningEfforts ? { reasoningEfforts } : {}),
    });
  }
  if (!byId.has(MANAGED_INFERENCE_MODEL)) {
    byId.set(MANAGED_INFERENCE_MODEL, { id: MANAGED_INFERENCE_MODEL, name: "Nexus Default" });
  }
  const models = [...byId.values()];
  const defaultModel = models.find((model) => model.id === MANAGED_INFERENCE_MODEL)!;
  const rest = models
    .filter((model) => model.id !== MANAGED_INFERENCE_MODEL)
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return [defaultModel, ...rest];
}

export function createFreeModelCatalog(options: {
  fetchImpl: FetchLike;
  now?: () => number;
  ttlMs?: number;
}): FreeModelCatalog {
  const now = options.now ?? Date.now;
  const ttlMs = options.ttlMs ?? FREE_MODELS_CACHE_TTL_MS;
  let cached: { models: FreeInferenceModel[]; fetchedAt: number } | null = null;
  let inflight: Promise<FreeInferenceModel[]> | null = null;

  const load = async (): Promise<FreeInferenceModel[]> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FREE_MODELS_TIMEOUT_MS);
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
      return parseFreeOpenRouterModels(await response.json());
    } finally {
      clearTimeout(timer);
    }
  };

  return {
    async list(listOptions = {}) {
      if (!listOptions.refresh && cached && now() - cached.fetchedAt < ttlMs) {
        return cached.models;
      }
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
    },
    async allowedModelIds() {
      const models = await this.list();
      return new Set(models.map((model) => model.id));
    },
  };
}
