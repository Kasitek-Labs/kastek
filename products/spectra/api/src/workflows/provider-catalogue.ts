import type { FastifyInstance } from "fastify";
import { listModelProviderPresets } from "@kasitek/runtime";
import { notFound } from "../errors.js";
import { type WorkflowDeps, getParams, workspaceParam } from "./util.js";

/**
 * Native provider and model catalogue for profile browsing.
 *
 * Provider identities come from the @kasitek/runtime preset registry, which is
 * the same registry the Agent Server uses to create adapters. Model metadata
 * comes from the published models.dev catalogue, keyed by an explicit
 * per-provider mapping. We never derive one provider's model IDs from another
 * provider's namespaced IDs (for example OpenRouter slugs are kept as-is for
 * OpenRouter only).
 */

export const PROVIDER_CATALOGUE_SOURCE = "models.dev";
export const PROVIDER_CATALOGUE_SOURCE_URL = "https://models.dev/api.json";
export const PROVIDER_CATALOGUE_SUCCESS_TTL_MS = 6 * 60 * 60 * 1000;
export const PROVIDER_CATALOGUE_FAILURE_TTL_MS = 60 * 1000;
export const PROVIDER_CATALOGUE_TIMEOUT_MS = 10_000;
export const PROVIDER_CATALOGUE_MAX_BYTES = 16 * 1024 * 1024;

/**
 * Explicit runtime preset id -> models.dev provider id mapping. Each entry is
 * verified against the provider's published endpoint: models.dev entries are
 * provider-specific catalogues, so runtime protocol variants of the same
 * service (for example openai-responses, opencode-anthropic) reuse that same
 * service's model IDs. Local or unlisted services stay unmapped rather than
 * borrowing another provider's models.
 */
export const PROVIDER_CATALOGUE_MODELS_DEV_MAP: Readonly<Record<string, string>> = {
  openai: "openai",
  "openai-responses": "openai",
  openrouter: "openrouter",
  anthropic: "anthropic",
  google: "google",
  "google-openai": "google",
  deepseek: "deepseek",
  opencode: "opencode",
  "opencode-responses": "opencode",
  "opencode-anthropic": "opencode",
  "opencode-google": "opencode",
  "opencode-go": "opencode-go",
  "opencode-go-responses": "opencode-go",
  "opencode-go-anthropic": "opencode-go",
  "opencode-go-google": "opencode-go",
  groq: "groq",
  together: "togetherai",
  fireworks: "fireworks-ai",
  mistral: "mistral",
  xai: "xai",
  perplexity: "perplexity",
  cerebras: "cerebras",
  sambanova: "sambanova",
  moonshot: "moonshotai",
  qwen: "alibaba",
  zhipu: "zhipuai",
  minimax: "minimax",
  nvidia: "nvidia",
  nebius: "nebius",
};

export interface ProviderCatalogueModel {
  id: string;
  name?: string;
  contextLength?: number;
  maxOutputTokens?: number;
  supportsTools?: boolean;
}

export interface ProviderCatalogueProvider {
  id: string;
  name: string;
  protocol?: string;
  modelsAvailable: boolean;
}

export interface ProviderCatalogueFailure {
  code: "CATALOGUE_UNAVAILABLE" | "MODELS_UNAVAILABLE";
  message: string;
}

export interface ProviderCatalogueResponse {
  providers: ProviderCatalogueProvider[];
  source?: string;
  updatedAt?: string;
  error?: ProviderCatalogueFailure;
}

export interface ProviderModelsResponse {
  provider: string;
  models: ProviderCatalogueModel[];
  source?: string;
  updatedAt?: string;
  error?: ProviderCatalogueFailure;
}

interface CatalogueSnapshot {
  /** models.dev provider id -> published models for that provider. */
  providers: Map<string, ProviderCatalogueModel[]>;
  updatedAt: string;
}

interface CatalogueLoadResult {
  snapshot: CatalogueSnapshot | null;
  updatedAt?: string;
  error?: ProviderCatalogueFailure;
}

export interface ProviderCatalogueServiceOptions {
  fetchImpl?: typeof fetch;
  now?: () => number;
  successTtlMs?: number;
  failureTtlMs?: number;
  timeoutMs?: number;
  maxBytes?: number;
  sourceUrl?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function optionalPositiveNumber(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return undefined;
  return Math.trunc(value);
}

function optionalString(value: unknown, max = 300): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) return undefined;
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return undefined;
  return trimmed;
}

function parseModel(entryKey: string, raw: unknown): ProviderCatalogueModel | undefined {
  if (!isRecord(raw)) return undefined;
  const id = optionalString(raw.id === undefined ? entryKey : raw.id);
  if (!id) return undefined;
  const model: ProviderCatalogueModel = { id };
  const name = optionalString(raw.name);
  if (name) model.name = name;
  if (isRecord(raw.limit)) {
    const contextLength = optionalPositiveNumber(raw.limit.context);
    if (contextLength !== undefined) model.contextLength = contextLength;
    const maxOutputTokens = optionalPositiveNumber(raw.limit.output);
    if (maxOutputTokens !== undefined) model.maxOutputTokens = maxOutputTokens;
  }
  if (typeof raw.tool_call === "boolean") model.supportsTools = raw.tool_call;
  return model;
}

export function parseModelsDevCatalogue(payload: unknown, updatedAt: string): CatalogueSnapshot {
  if (!isRecord(payload)) {
    throw new Error("catalogue response must be a JSON object");
  }
  const wanted = new Set(Object.values(PROVIDER_CATALOGUE_MODELS_DEV_MAP));
  const providers = new Map<string, ProviderCatalogueModel[]>();
  for (const modelsDevId of wanted) {
    const rawProvider = payload[modelsDevId];
    if (!isRecord(rawProvider) || !isRecord(rawProvider.models)) continue;
    const byId = new Map<string, ProviderCatalogueModel>();
    for (const [entryKey, rawModel] of Object.entries(rawProvider.models)) {
      const model = parseModel(entryKey, rawModel);
      if (model && !byId.has(model.id)) byId.set(model.id, model);
    }
    const models = [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
    providers.set(modelsDevId, models);
  }
  if (providers.size === 0) {
    throw new Error("catalogue response contained no supported provider entries");
  }
  return { providers, updatedAt };
}

async function readBoundedResponseText(response: Response, maxBytes: number): Promise<string> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new Error(`catalogue response exceeded ${maxBytes} bytes`);
  }
  if (!response.body) {
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > maxBytes) {
      throw new Error(`catalogue response exceeded ${maxBytes} bytes`);
    }
    return new TextDecoder().decode(buffer);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error(`catalogue response exceeded ${maxBytes} bytes`);
      }
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

export class ProviderCatalogueService {
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly successTtlMs: number;
  private readonly failureTtlMs: number;
  private readonly timeoutMs: number;
  private readonly maxBytes: number;
  private readonly sourceUrl: string;
  private snapshot: CatalogueSnapshot | null = null;
  private snapshotFetchedAt = 0;
  private failure: { failedAt: number; error: ProviderCatalogueFailure } | null = null;
  private inflight: Promise<CatalogueLoadResult> | null = null;

  constructor(options: ProviderCatalogueServiceOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? (() => Date.now());
    this.successTtlMs = options.successTtlMs ?? PROVIDER_CATALOGUE_SUCCESS_TTL_MS;
    this.failureTtlMs = options.failureTtlMs ?? PROVIDER_CATALOGUE_FAILURE_TTL_MS;
    this.timeoutMs = options.timeoutMs ?? PROVIDER_CATALOGUE_TIMEOUT_MS;
    this.maxBytes = options.maxBytes ?? PROVIDER_CATALOGUE_MAX_BYTES;
    this.sourceUrl = options.sourceUrl ?? PROVIDER_CATALOGUE_SOURCE_URL;
  }

  private async fetchCatalogue(): Promise<CatalogueSnapshot> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      let response: Response;
      try {
        response = await this.fetchImpl(this.sourceUrl, {
          method: "GET",
          headers: {
            accept: "application/json",
            "user-agent": "spectra-api-provider-catalogue",
          },
          redirect: "error",
          signal: controller.signal,
        });
      } catch (error) {
        if (controller.signal.aborted) throw new Error("catalogue request timed out");
        if (error instanceof Error && error.name === "AbortError") throw new Error("catalogue request timed out");
        throw new Error("catalogue source could not be reached");
      }
      if (!response.ok) {
        throw new Error(`catalogue source returned HTTP ${response.status}`);
      }
      let text: string;
      try {
        text = await readBoundedResponseText(response, this.maxBytes);
      } catch (error) {
        if (controller.signal.aborted) throw new Error("catalogue request timed out");
        throw error;
      }
      let payload: unknown;
      try {
        payload = JSON.parse(text);
      } catch {
        throw new Error("catalogue source returned invalid JSON");
      }
      return parseModelsDevCatalogue(payload, new Date(this.now()).toISOString());
    } finally {
      clearTimeout(timer);
    }
  }

  private async refresh(): Promise<CatalogueLoadResult> {
    try {
      const snapshot = await this.fetchCatalogue();
      this.snapshot = snapshot;
      this.snapshotFetchedAt = this.now();
      this.failure = null;
      return { snapshot, updatedAt: snapshot.updatedAt };
    } catch (error) {
      const failure: ProviderCatalogueFailure = {
        code: "CATALOGUE_UNAVAILABLE",
        message: error instanceof Error && error.message ? error.message : "catalogue source is unavailable",
      };
      this.failure = { failedAt: this.now(), error: failure };
      if (this.snapshot) {
        return { snapshot: this.snapshot, updatedAt: this.snapshot.updatedAt, error: failure };
      }
      return { snapshot: null, error: failure };
    }
  }

  private async load(): Promise<CatalogueLoadResult> {
    const now = this.now();
    if (this.snapshot && now - this.snapshotFetchedAt < this.successTtlMs) {
      return { snapshot: this.snapshot, updatedAt: this.snapshot.updatedAt };
    }
    if (this.failure && now - this.failure.failedAt < this.failureTtlMs) {
      if (this.snapshot) {
        return { snapshot: this.snapshot, updatedAt: this.snapshot.updatedAt, error: this.failure.error };
      }
      return { snapshot: null, error: this.failure.error };
    }
    if (!this.inflight) {
      const promise = this.refresh();
      this.inflight = promise;
      try {
        return await promise;
      } finally {
        if (this.inflight === promise) this.inflight = null;
      }
    }
    return this.inflight;
  }

  async listProviders(): Promise<ProviderCatalogueResponse> {
    const presets = listModelProviderPresets();
    const load = await this.load();
    const providers: ProviderCatalogueProvider[] = presets.map((preset) => {
      const modelsDevId = PROVIDER_CATALOGUE_MODELS_DEV_MAP[preset.id];
      const models = modelsDevId && load.snapshot ? load.snapshot.providers.get(modelsDevId) : undefined;
      return {
        id: preset.id,
        name: preset.name,
        protocol: preset.protocol,
        modelsAvailable: Boolean(models && models.length > 0),
      };
    });
    return {
      providers,
      source: PROVIDER_CATALOGUE_SOURCE,
      ...(load.updatedAt ? { updatedAt: load.updatedAt } : {}),
      ...(load.error ? { error: load.error } : {}),
    };
  }

  async getProviderModels(providerId: string): Promise<ProviderModelsResponse | undefined> {
    const preset = listModelProviderPresets().find((entry) => entry.id === providerId);
    if (!preset) return undefined;
    const modelsDevId = PROVIDER_CATALOGUE_MODELS_DEV_MAP[preset.id];
    if (!modelsDevId) {
      return {
        provider: preset.id,
        models: [],
        source: PROVIDER_CATALOGUE_SOURCE,
        error: {
          code: "MODELS_UNAVAILABLE",
          message: `No published model catalogue is mapped for provider "${preset.id}"`,
        },
      };
    }
    const load = await this.load();
    if (!load.snapshot) {
      return {
        provider: preset.id,
        models: [],
        source: PROVIDER_CATALOGUE_SOURCE,
        ...(load.error ? { error: load.error } : {}),
      };
    }
    const models = load.snapshot.providers.get(modelsDevId) ?? [];
    return {
      provider: preset.id,
      models,
      source: PROVIDER_CATALOGUE_SOURCE,
      updatedAt: load.snapshot.updatedAt,
      ...(load.error
        ? { error: load.error }
        : models.length === 0
          ? {
              error: {
                code: "MODELS_UNAVAILABLE" as const,
                message: `No published models found for provider "${preset.id}" in the catalogue`,
              },
            }
          : {}),
    };
  }
}

export function registerProviderCatalogueRoutes(app: FastifyInstance, deps: WorkflowDeps): void {
  const catalogue = new ProviderCatalogueService({
    ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
  });

  app.get("/api/workspaces/:workspaceId/provider-catalogue", async (request) => {
    await deps.canRead(request, workspaceParam(request));
    return catalogue.listProviders();
  });

  app.get("/api/workspaces/:workspaceId/provider-catalogue/:providerId/models", async (request) => {
    await deps.canRead(request, workspaceParam(request));
    const providerIdRaw = getParams(request).providerId;
    const providerId = typeof providerIdRaw === "string" ? providerIdRaw.trim() : "";
    if (!providerId) throw notFound("Provider");
    const result = await catalogue.getProviderModels(providerId);
    if (!result) throw notFound("Provider");
    return result;
  });
}
