import { useEffect, useState } from "react";
import { apiV1, subscribeNexusTransport, type ApiError } from "./api";

/** Shared client contract for versioned Agent Server provider connections. */

export interface ProviderCatalogueField {
  key: string;
  label: string;
  type: "url" | "secret" | "text" | "select";
  required: boolean;
  advanced: boolean;
  placeholder?: string;
  default?: string;
  description?: string;
}

export interface ProviderCatalogueCapabilities {
  known: boolean;
  contextWindow: number | null;
  maxOutputTokens: number | null;
  supportsTools: boolean | null;
  supportsStructuredOutput: boolean | null;
  supportsPromptCaching: boolean | null;
}

export interface ProviderCataloguePreset {
  id: string;
  brandId: string;
  brandName: string;
  variantName: string;
  displayName: string;
  description: string;
  protocol: string;
  defaultBaseUrl: string;
  apiKeyOptional: boolean;
  credentialRequirement: "required" | "optional";
  isCustom: boolean;
  hiddenVariant: boolean;
  managedInference?: boolean;
  auth: { header: string; scheme: string };
  configurableFields: ProviderCatalogueField[];
  discovery: {
    supported: boolean;
    method: string;
    manualModelEntry: boolean;
  };
  capabilities: ProviderCatalogueCapabilities;
  streaming: boolean | null;
  supportsTools: boolean | null;
  supportsStructuredOutput: boolean | null;
  pricing: Record<string, unknown> | null;
}

export interface ProviderCatalogueBrand {
  id: string;
  name: string;
  description: string;
  primaryPresetId: string;
  presetIds: string[];
}

export interface ProviderCatalogue {
  version: number;
  presets: ProviderCataloguePreset[];
  brands: ProviderCatalogueBrand[];
}

export interface ProviderConnection {
  id: string;
  name: string;
  presetId: string;
  brandId: string;
  brandName: string;
  variantName: string;
  displayName: string;
  protocol: string;
  baseUrl: string;
  settings: Record<string, string>;
  status: "active" | "disabled";
  hasApiKey: boolean;
  hasSecretReference: boolean;
  credentialVersion: number;
  version: number;
  legacyManaged: boolean;
  isDefault: boolean;
  defaultModel: string | null;
  isCustom: boolean;
  reviewReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProviderDefaultBinding {
  connectionId: string;
  connectionName: string;
  presetId: string;
  model: string;
  updatedAt: string;
}

export interface ProviderConnectionModel {
  reasoningEfforts?: string[];
  id: string;
  name?: string;
  contextLength?: number;
  maxOutputTokens?: number;
  free?: boolean;
  tier?: "free" | "free_credit" | "paid";
  available?: boolean;
  requiresCredits?: boolean;
  requiresUpgrade?: boolean;
  pricing?: {
    inputMicroUsdPerMillion?: number;
    outputMicroUsdPerMillion?: number;
  };
}

export interface ProviderConnectionModelsPage {
  connectionId: string;
  models: ProviderConnectionModel[];
  pagination: {
    total: number;
    limit: number;
    hasMore: boolean;
    nextCursor: string | null;
  };
  fetchedAt: string;
  cached: boolean;
  credentialVersion: number;
  truncated: boolean;
  manualModelEntry?: boolean;
}

export interface ProviderConnectionDependencies {
  connectionId: string;
  inUse: boolean;
  defaultBinding: boolean;
  drafts: Array<{ id: string; agentId: string; agentName: string; updatedAt: string }>;
  versions: Array<{ id: string; version: number; agentId: string; agentName: string; published: boolean }>;
  deployments: Array<{ id: string; name: string; agentId: string }>;
  queuedRuns: number;
}

export interface ProviderConnectionTestResult {
  ok: true;
  models: number;
  truncated: boolean;
  latencyMs: number;
  discoverySupported: boolean;
  inferenceProbe: "not_run";
}

export interface ProviderCapabilitiesState {
  supported: boolean;
  catalogue: ProviderCatalogue | null;
  canManage: boolean;
  localEndpointsApproved: boolean;
  managedInference?: { configured: boolean; presetId: string; model: string };
  webSearch?: {
    canManage: boolean;
    managedSearch: { configured: boolean; provider: string };
  };
  error?: string;
}

export interface ProviderConnectionListResponse {
  connections: ProviderConnection[];
  default: ProviderDefaultBinding | null;
  canManage: boolean;
  version?: number;
}

export interface LegacyProviderView {
  provider: string;
  name?: string;
  protocol?: string;
  baseUrl?: string;
  model?: string;
  hasApiKey?: boolean;
}

export interface LegacyProviderSummary {
  provider: LegacyProviderView | null;
  presets: Array<{
    id: string;
    name: string;
    protocol?: string;
    defaultBaseUrl?: string;
    apiKeyOptional?: boolean;
  }>;
}

export interface ProviderConnectionCreateInput {
  name: string;
  presetId: string;
  baseUrl?: string;
  apiKey?: string;
  secretRefId?: string;
  settings?: Record<string, string>;
  model?: string;
  setDefault?: boolean;
}

export interface ProviderConnectionUpdateInput {
  name?: string;
  baseUrl?: string;
  apiKey?: string;
  secretRefId?: string;
  settings?: Record<string, string>;
  version?: number;
}

export type ProviderConnectionError = ApiError;

function isApiErrorWithCode(error: unknown, code: string): boolean {
  return Boolean(error && typeof error === "object" && (error as { code?: string }).code === code);
}

export function providerErrorMessage(error: unknown): string {
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message?: unknown }).message ?? "Request failed");
  }
  return error instanceof Error ? error.message : String(error);
}

export function providerErrorCode(error: unknown): string | undefined {
  return error && typeof error === "object" && typeof (error as { code?: unknown }).code === "string"
    ? (error as { code: string }).code
    : undefined;
}

export function providerErrorStatus(error: unknown): number | undefined {
  return error && typeof error === "object" && typeof (error as { status?: unknown }).status === "number"
    ? (error as { status: number }).status
    : undefined;
}

export async function fetchProviderCapabilities(signal?: AbortSignal): Promise<ProviderCapabilitiesState> {
  const payload = await apiV1<{
    providerCatalogue?: ProviderCatalogue;
    providerConnections?: {
      version?: number;
      supported?: boolean;
      canManage?: boolean;
      localEndpointsApproved?: boolean;
      managedInference?: { configured?: boolean; presetId?: string; model?: string };
    };
    webSearch?: {
      canManage?: boolean;
      managedSearch?: { configured?: boolean; provider?: string };
    };
  }>("GET", "/v1/capabilities", undefined, { signal });
  const supported = payload.providerConnections?.supported === true;
  const managed = payload.providerConnections?.managedInference;
  const webSearch = payload.webSearch;
  return {
    supported,
    catalogue: payload.providerCatalogue ?? null,
    canManage: payload.providerConnections?.canManage === true,
    localEndpointsApproved: payload.providerConnections?.localEndpointsApproved === true,
    ...(managed
      ? {
          managedInference: {
            configured: managed.configured === true,
            presetId: managed.presetId ?? "kasitek-auto",
            model: managed.model ?? "openrouter/free",
          },
        }
      : {}),
    ...(webSearch
      ? {
          webSearch: {
            canManage: webSearch.canManage === true,
            managedSearch: {
              configured: webSearch.managedSearch?.configured === true,
              provider: webSearch.managedSearch?.provider ?? "remote",
            },
          },
        }
      : {}),
  };
}

export async function fetchProviderConnections(
  signal?: AbortSignal,
): Promise<ProviderConnectionListResponse> {
  return apiV1<ProviderConnectionListResponse>("GET", "/v1/provider-connections", undefined, { signal });
}

export async function fetchLegacyProviders(signal?: AbortSignal): Promise<LegacyProviderSummary> {
  return apiV1<LegacyProviderSummary>("GET", "/v1/providers", undefined, { signal });
}

export async function testProviderConnection(
  input: {
    connectionId?: string;
    presetId?: string;
    baseUrl?: string;
    apiKey?: string;
    secretRefId?: string;
    settings?: Record<string, string>;
  },
  signal?: AbortSignal,
): Promise<ProviderConnectionTestResult> {
  return apiV1<ProviderConnectionTestResult>("POST", "/v1/provider-connections/test", input, { signal });
}

export async function retestProviderConnection(
  connectionId: string,
  signal?: AbortSignal,
): Promise<ProviderConnectionTestResult> {
  return apiV1<ProviderConnectionTestResult>(
    "POST",
    `/v1/provider-connections/${encodeURIComponent(connectionId)}/test`,
    {},
    { signal },
  );
}

function newIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `pc-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export async function createProviderConnection(
  input: ProviderConnectionCreateInput,
  idempotencyKey = newIdempotencyKey(),
): Promise<{ connection: ProviderConnection; default: ProviderDefaultBinding | null }> {
  return apiV1<{ connection: ProviderConnection; default: ProviderDefaultBinding | null }>(
    "POST",
    "/v1/provider-connections",
    input,
    { headers: { "Idempotency-Key": idempotencyKey } },
  );
}

export async function updateProviderConnection(
  connectionId: string,
  input: ProviderConnectionUpdateInput,
): Promise<{ connection: ProviderConnection }> {
  return apiV1<{ connection: ProviderConnection }>(
    "PATCH",
    `/v1/provider-connections/${encodeURIComponent(connectionId)}`,
    input,
  );
}

export async function rotateProviderConnectionKey(
  connectionId: string,
  input: { apiKey?: string; secretRefId?: string; version?: number },
): Promise<{ connection: ProviderConnection; previousCredentialVersion: number }> {
  clearProviderModelCache(connectionId);
  return apiV1<{ connection: ProviderConnection; previousCredentialVersion: number }>(
    "POST",
    `/v1/provider-connections/${encodeURIComponent(connectionId)}/rotate-key`,
    input,
  );
}

export async function setProviderConnectionStatus(
  connectionId: string,
  action: "disable" | "enable",
  version?: number,
): Promise<{ connection: ProviderConnection; dependencies?: ProviderConnectionDependencies }> {
  clearProviderModelCache(connectionId);
  return apiV1<{ connection: ProviderConnection; dependencies?: ProviderConnectionDependencies }>(
    "POST",
    `/v1/provider-connections/${encodeURIComponent(connectionId)}/${action}`,
    version !== undefined ? { version } : {},
  );
}

export async function deleteProviderConnection(connectionId: string): Promise<{ deleted: true; id: string }> {
  clearProviderModelCache(connectionId);
  return apiV1<{ deleted: true; id: string }>(
    "DELETE",
    `/v1/provider-connections/${encodeURIComponent(connectionId)}`,
  );
}

export async function fetchProviderConnectionDependencies(
  connectionId: string,
  signal?: AbortSignal,
): Promise<ProviderConnectionDependencies> {
  return apiV1<ProviderConnectionDependencies>(
    "GET",
    `/v1/provider-connections/${encodeURIComponent(connectionId)}/dependencies`,
    undefined,
    { signal },
  );
}

export async function setDefaultProviderBinding(
  connectionId: string,
  model: string,
): Promise<{ default: ProviderDefaultBinding }> {
  return apiV1<{ default: ProviderDefaultBinding }>("PUT", "/v1/provider-connections/default", {
    connectionId,
    model,
  });
}

export async function fetchDefaultProviderBinding(
  signal?: AbortSignal,
): Promise<{ default: ProviderDefaultBinding | null }> {
  return apiV1<{ default: ProviderDefaultBinding | null }>(
    "GET",
    "/v1/provider-connections/default",
    undefined,
    { signal },
  );
}

// ---------------------------------------------------------------------------
// Model discovery cache (scoped to the active Agent Server transport)
// ---------------------------------------------------------------------------

interface ModelCacheEntry {
  page: ProviderConnectionModelsPage;
  expiresAt: number;
}

const modelCache = new Map<string, ModelCacheEntry>();
const MODEL_CACHE_TTL_MS = 120_000;

export function clearProviderModelCache(connectionId?: string): void {
  if (connectionId) modelCache.delete(connectionId);
  else modelCache.clear();
}

subscribeNexusTransport(() => clearProviderModelCache());
if (typeof window !== "undefined") {
  window.addEventListener("kasitek:logout", () => clearProviderModelCache());
}

export async function listProviderConnectionModels(
  connectionId: string,
  options: {
    refresh?: boolean;
    limit?: number;
    cursor?: string;
    signal?: AbortSignal;
  } = {},
): Promise<ProviderConnectionModelsPage> {
  const isFirstPage = !options.cursor;
  if (isFirstPage && !options.refresh) {
    const cached = modelCache.get(connectionId);
    if (cached && cached.expiresAt > Date.now()) return cached.page;
  }
  const query = new URLSearchParams();
  if (options.refresh) query.set("refresh", "true");
  if (options.limit !== undefined) query.set("limit", String(options.limit));
  if (options.cursor) query.set("cursor", options.cursor);
  const page = await apiV1<ProviderConnectionModelsPage>(
    "GET",
    `/v1/provider-connections/${encodeURIComponent(connectionId)}/models${query.size ? `?${query}` : ""}`,
    undefined,
    { ...(options.signal ? { signal: options.signal } : {}) },
  );
  if (isFirstPage) {
    modelCache.set(connectionId, { page, expiresAt: Date.now() + MODEL_CACHE_TTL_MS });
  }
  return page;
}

export function isUnsupportedModelListing(error: unknown): boolean {
  return isApiErrorWithCode(error, "UNSUPPORTED_MODEL_LISTING");
}

// ---------------------------------------------------------------------------
// Transport-aware helpers and hooks
// ---------------------------------------------------------------------------

export function useTransportEpoch(): number {
  const [epoch, setEpoch] = useState(0);
  useEffect(() => {
    const unsubscribe = subscribeNexusTransport(() => setEpoch((value) => value + 1));
    const onLogout = () => setEpoch((value) => value + 1);
    window.addEventListener("kasitek:logout", onLogout);
    return () => {
      unsubscribe();
      window.removeEventListener("kasitek:logout", onLogout);
    };
  }, []);
  return epoch;
}

export function useProviderConnectionNames(runtimeMode: "fixture" | "live" = "live"): {
  names: Record<string, string>;
  connections: ProviderConnection[];
  default: ProviderDefaultBinding | null;
  canManage: boolean;
  supported: boolean;
  loading: boolean;
} {
  const epoch = useTransportEpoch();
  const [state, setState] = useState<{
    names: Record<string, string>;
    connections: ProviderConnection[];
    default: ProviderDefaultBinding | null;
    canManage: boolean;
    supported: boolean;
    loading: boolean;
  }>({
    names: {},
    connections: [],
    default: null,
    canManage: false,
    supported: true,
    loading: runtimeMode === "live",
  });
  useEffect(() => {
    if (runtimeMode === "fixture") {
      setState({
        names: {},
        connections: [],
        default: null,
        canManage: false,
        supported: true,
        loading: false,
      });
      return;
    }
    const controller = new AbortController();
    let active = true;
    setState((current) => ({ ...current, loading: true }));
    void fetchProviderCapabilities(controller.signal)
      .then(async (caps) => {
        if (!active) return;
        if (!caps.supported) {
          setState({
            names: {},
            connections: [],
            default: null,
            canManage: false,
            supported: false,
            loading: false,
          });
          return;
        }
        const listed = await fetchProviderConnections(controller.signal);
        if (!active) return;
        const namesObject: Record<string, string> = {};
        for (const connection of listed.connections) namesObject[connection.id] = connection.name;
        setState({
          names: namesObject,
          connections: listed.connections,
          default: listed.default,
          canManage: listed.canManage,
          supported: true,
          loading: false,
        });
      })
      .catch(() => {
        if (!active) return;
        setState((current) => ({ ...current, loading: false }));
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [epoch, runtimeMode]);
  return state;
}

export function brandInitials(name: string): string {
  const words = name
    .replace(/[()]/g, " ")
    .split(/[\s/-]+/)
    .filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return `${words[0]![0] ?? ""}${words[1]![0] ?? ""}`.toUpperCase();
}

export function endpointHost(baseUrl: string): string {
  try {
    return new URL(baseUrl).host;
  } catch {
    return baseUrl;
  }
}

export function formatContextLength(value: number | null | undefined): string | null {
  if (!value || !Number.isFinite(value)) return null;
  if (value >= 1_000_000) {
    const rounded = Math.round((value / 1_000_000) * 10) / 10;
    return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}M`;
  }
  if (value >= 1_000) return `${Math.round(value / 1000)}k`;
  return `${value}`;
}

export function capabilityLabel(value: boolean | null | undefined): string {
  if (value === true) return "Yes";
  if (value === false) return "No";
  return "Unknown";
}

export function findCataloguePreset(
  catalogue: ProviderCatalogue | null,
  presetId: string | null | undefined,
): ProviderCataloguePreset | undefined {
  if (!catalogue || !presetId) return undefined;
  return catalogue.presets.find((preset) => preset.id === presetId);
}

export function findConnection(
  connections: ProviderConnection[],
  connectionId: string | null | undefined,
): ProviderConnection | undefined {
  if (!connectionId) return undefined;
  return connections.find((connection) => connection.id === connectionId);
}
