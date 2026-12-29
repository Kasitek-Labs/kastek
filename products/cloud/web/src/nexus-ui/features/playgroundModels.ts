import type { AgentStatus, PlaygroundModelSelection } from "../types";
import {
  endpointHost,
  formatContextLength,
  type ProviderCatalogue,
  type ProviderCataloguePreset,
  type ProviderConnection,
  type ProviderConnectionModel,
} from "../providerConnections";
import {
  connectionName,
  groupConnectedAccounts,
  matchesSearchTerms,
  modelSecondaryName,
  providerBrandIdForConnection,
  searchTerms,
} from "../providerPicker";

export const PLAYGROUND_MODEL_PAGE_LIMIT = 200;

export interface PlaygroundModelAccount {
  connection: ProviderConnection;
  models: ProviderConnectionModel[];
}

export interface PlaygroundModelGroup {
  brandId: string;
  brandName: string;
  accounts: PlaygroundModelAccount[];
}

export interface PlaygroundModelOption {
  key: string;
  connectionId: string;
  model: ProviderConnectionModel;
}

export type PlaygroundModelTier = "free" | "free_credit" | "paid";

export interface PlaygroundModelDisplay {
  secondaryName: string | null;
  context: string | null;
  free: boolean;
  tier: PlaygroundModelTier | null;
  priceLabel: string | null;
}

function formatRateMicroUsdPerMillion(value: number): string {
  const usd = value / 1_000_000;
  const fixed = usd >= 1 ? usd.toFixed(2) : usd.toFixed(4);
  return `$${fixed.replace(/0+$/, "").replace(/\.$/, "")}`;
}

export function modelPriceLabel(pricing: ProviderConnectionModel["pricing"]): string | null {
  if (!pricing) return null;
  const input = pricing.inputMicroUsdPerMillion;
  const output = pricing.outputMicroUsdPerMillion;
  if (input === undefined && output === undefined) return null;
  if ((input ?? 0) === 0 && (output ?? 0) === 0) return null;
  const parts: string[] = [];
  if (input !== undefined) parts.push(formatRateMicroUsdPerMillion(input));
  if (output !== undefined) parts.push(formatRateMicroUsdPerMillion(output));
  return `${parts.join(" / ")} per 1M`;
}

export function modelOptionKey(connectionId: string, modelId: string): string {
  return `${connectionId}:${modelId}`;
}

export function dedupeProviderModels(models: ProviderConnectionModel[]): ProviderConnectionModel[] {
  const seen = new Set<string>();
  const result: ProviderConnectionModel[] = [];
  for (const model of models) {
    if (!model?.id || seen.has(model.id)) continue;
    seen.add(model.id);
    result.push(model);
  }
  return result;
}

export function modelDisplay(model: ProviderConnectionModel): PlaygroundModelDisplay {
  const tier: PlaygroundModelTier | null =
    model.tier === "free" || model.tier === "free_credit" || model.tier === "paid"
      ? model.tier
      : model.free === true
        ? "free"
        : null;
  return {
    secondaryName: modelSecondaryName(model.id, model.name),
    context: formatContextLength(model.contextLength),
    free: tier === "free",
    tier,
    priceLabel: tier === "free" ? null : modelPriceLabel(model.pricing),
  };
}

function modelMatchesQuery(model: ProviderConnectionModel, terms: string[]): boolean {
  return matchesSearchTerms(`${model.id} ${model.name ?? ""}`, terms);
}

function connectionHaystack(connection: ProviderConnection, brandId: string, brandName: string): string {
  return [
    connection.id,
    connection.name,
    connection.brandId,
    connection.brandName,
    connection.variantName,
    connection.displayName,
    connection.presetId,
    connection.protocol,
    connectionName(connection),
    brandId,
    brandName,
    endpointHost(connection.baseUrl),
  ].join(" ");
}

/**
 * Build the grouped, searchable model list shown in the Playground composer.
 * Connections are active, tenant-provided accounts only; a Live picker can be
 * restricted to the deployed connection ID so session overrides never cross
 * providers.
 */
export function buildPlaygroundModelGroups({
  connections,
  catalogue,
  modelsByConnection,
  query,
  allowedConnectionId,
}: {
  connections: ProviderConnection[];
  catalogue: ProviderCatalogue | null;
  modelsByConnection: Record<string, ProviderConnectionModel[]>;
  query: string;
  allowedConnectionId?: string | null;
}): PlaygroundModelGroup[] {
  const active = connections.filter(
    (connection) =>
      connection.status === "active" &&
      (!allowedConnectionId || connection.id === allowedConnectionId),
  );
  const terms = searchTerms(query);
  const groups = groupConnectedAccounts(active, catalogue);
  const result: PlaygroundModelGroup[] = [];
  for (const group of groups) {
    const brandMatches = terms.length === 0 || matchesSearchTerms(`${group.brandId} ${group.brandName}`, terms);
    const accounts: PlaygroundModelAccount[] = [];
    for (const connection of group.accounts) {
      const brandId = providerBrandIdForConnection(connection, catalogue);
      const brandName = group.brandName;
      const accountMatches =
        terms.length === 0 ||
        brandMatches ||
        matchesSearchTerms(connectionHaystack(connection, brandId, brandName), terms);
      const loaded = dedupeProviderModels(modelsByConnection[connection.id] ?? []);
      const models = accountMatches ? loaded : loaded.filter((model) => modelMatchesQuery(model, terms));
      if (models.length > 0 || accountMatches) {
        accounts.push({ connection, models });
      }
    }
    if (accounts.length > 0) {
      result.push({ brandId: group.brandId, brandName: group.brandName, accounts });
    }
  }
  return result;
}

export function flattenPlaygroundModelOptions(groups: PlaygroundModelGroup[]): PlaygroundModelOption[] {
  const options: PlaygroundModelOption[] = [];
  for (const group of groups) {
    for (const account of group.accounts) {
      for (const model of account.models) {
        options.push({
          key: modelOptionKey(account.connection.id, model.id),
          connectionId: account.connection.id,
          model,
        });
      }
    }
  }
  return options;
}

export function resolveEffectiveModel(
  override: PlaygroundModelSelection | null,
  fallback: { connectionId?: string | null; model?: string | null },
): PlaygroundModelSelection | null {
  if (override) return override;
  const model = fallback.model?.trim();
  if (!model) return null;
  return { connectionId: fallback.connectionId ?? "", model };
}

export interface LiveModelBindingInput {
  liveVersion: number | null;
  liveModel?: string | null;
  liveConnectionId?: string | null;
  status?: AgentStatus;
  draftModel?: string | null;
  draftConnectionId?: string | null;
  effectiveProvider?: {
    model?: string | null;
    actualModel?: string | null;
    connectionId?: string | null;
  } | null;
  chatModel?: string | null;
  chatConnectionId?: string | null;
}

/**
 * Resolve the model/connection binding to show in Live chat when the deployed
 * version summary omits `liveModel` or `liveConnectionId`. Only falls back to
 * the draft config when `status === "live"` (no pending draft changes).
 */
export function resolveLiveModelBinding(
  input: LiveModelBindingInput,
): { connectionId: string | null; model: string | null } | null {
  if (!input.liveVersion) return null;
  const draftMatchesLive = input.status === "live";
  const rawDraftModel = draftMatchesLive ? input.draftModel?.trim() ?? "" : "";
  const normalizedDraftModel = rawDraftModel && rawDraftModel !== "—" ? rawDraftModel : null;
  const model =
    input.liveModel?.trim() ||
    input.effectiveProvider?.model?.trim() ||
    input.effectiveProvider?.actualModel?.trim() ||
    input.chatModel?.trim() ||
    normalizedDraftModel ||
    null;
  const connectionId =
    input.liveConnectionId?.trim() ||
    input.effectiveProvider?.connectionId?.trim() ||
    input.chatConnectionId?.trim() ||
    (draftMatchesLive ? input.draftConnectionId?.trim() || null : null) ||
    null;
  return { connectionId, model };
}

function fixturePreset(input: {
  id: string;
  brandId: string;
  brandName: string;
  variantName?: string;
  displayName: string;
  description: string;
  managedInference?: boolean;
  defaultBaseUrl?: string;
}): ProviderCataloguePreset {
  return {
    id: input.id,
    brandId: input.brandId,
    brandName: input.brandName,
    variantName: input.variantName ?? "",
    displayName: input.displayName,
    description: input.description,
    protocol: "openai-chat",
    defaultBaseUrl: input.defaultBaseUrl ?? "",
    apiKeyOptional: false,
    credentialRequirement: "required",
    isCustom: false,
    hiddenVariant: false,
    ...(input.managedInference ? { managedInference: true } : {}),
    auth: { header: "authorization", scheme: "Bearer" },
    configurableFields: [],
    discovery: { supported: true, method: "openai-models", manualModelEntry: !input.managedInference },
    capabilities: {
      known: false,
      contextWindow: null,
      maxOutputTokens: null,
      supportsTools: null,
      supportsStructuredOutput: null,
      supportsPromptCaching: null,
    },
    streaming: true,
    supportsTools: null,
    supportsStructuredOutput: null,
    pricing: null,
  };
}

/** Fixture-only provider catalogue used when the console runs without an Agent Server. */
export const PLAYGROUND_FIXTURE_CATALOGUE: ProviderCatalogue = {
  version: 1,
  presets: [
    fixturePreset({
      id: "kasitek-auto",
      brandId: "nexus",
      brandName: "Nexus",
      variantName: "Default",
      displayName: "Nexus Default",
      managedInference: true,
      description: "Nexus hosted free inference.",
    }),
    fixturePreset({
      id: "openai",
      brandId: "openai",
      brandName: "OpenAI",
      displayName: "OpenAI",
      description: "OpenAI models.",
      defaultBaseUrl: "https://api.openai.com/v1",
    }),
    fixturePreset({
      id: "openrouter",
      brandId: "openrouter",
      brandName: "OpenRouter",
      displayName: "OpenRouter",
      description: "OpenRouter models.",
      defaultBaseUrl: "https://openrouter.ai/api/v1",
    }),
  ],
  brands: [
    { id: "nexus", name: "Nexus", description: "Nexus managed inference.", primaryPresetId: "kasitek-auto", presetIds: ["kasitek-auto"] },
    { id: "openai", name: "OpenAI", description: "OpenAI models.", primaryPresetId: "openai", presetIds: ["openai"] },
    { id: "openrouter", name: "OpenRouter", description: "OpenRouter models.", primaryPresetId: "openrouter", presetIds: ["openrouter"] },
  ],
};

function fixtureConnection(input: {
  id: string;
  name: string;
  presetId: string;
  brandId: string;
  brandName: string;
  variantName?: string;
  displayName: string;
  baseUrl: string;
  defaultModel: string;
  isDefault?: boolean;
}): ProviderConnection {
  return {
    id: input.id,
    name: input.name,
    presetId: input.presetId,
    brandId: input.brandId,
    brandName: input.brandName,
    variantName: input.variantName ?? "",
    displayName: input.displayName,
    protocol: "openai-chat",
    baseUrl: input.baseUrl,
    settings: {},
    status: "active",
    hasApiKey: true,
    hasSecretReference: false,
    credentialVersion: 1,
    version: 1,
    legacyManaged: false,
    isDefault: input.isDefault === true,
    defaultModel: input.defaultModel,
    isCustom: false,
    reviewReason: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

export const PLAYGROUND_FIXTURE_CONNECTIONS: ProviderConnection[] = [
  fixtureConnection({
    id: "pc_fixture_nexus",
    name: "Nexus Default",
    presetId: "kasitek-auto",
    brandId: "nexus",
    brandName: "Nexus",
    variantName: "Default",
    displayName: "Nexus Default",
    baseUrl: "https://nexus.invalid/v1",
    defaultModel: "openrouter/free",
    isDefault: true,
  }),
  fixtureConnection({
    id: "pc_fixture_openai",
    name: "OpenAI",
    presetId: "openai",
    brandId: "openai",
    brandName: "OpenAI",
    displayName: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4.1-mini",
  }),
];

export const PLAYGROUND_FIXTURE_MODELS: Record<string, ProviderConnectionModel[]> = {
  pc_fixture_nexus: [
    { id: "openrouter/free", name: "Nexus Default", free: true, contextLength: 200_000 },
    {
      id: "meta-llama/llama-3.3-70b-instruct:free",
      name: "Meta: Llama 3.3 70B Instruct (free)",
      free: true,
      contextLength: 131_072,
    },
  ],
  pc_fixture_openai: [
    { id: "gpt-4.1-mini", name: "GPT-4.1 mini", contextLength: 128_000 },
    { id: "gpt-4.1", name: "GPT-4.1", contextLength: 1_047_576 },
  ],
};
