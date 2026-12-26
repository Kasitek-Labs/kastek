import assert from "node:assert/strict";
import test from "node:test";
import {
  buildConnectionCreateInput,
  buildConnectionUpdateInput,
  connectablePresetsForBrand,
  connectionName,
  connectionOptionSubtitle,
  filterConnectableBrands,
  filterProviderPicker,
  groupConnectedAccounts,
  isBrandConnectable,
  MANAGED_INFERENCE_MODEL,
  modelSecondaryName,
  preferredModelForConnection,
  primaryConnectPreset,
  providerBrandIdForConnection,
  type ConnectionFormPayload,
} from "../src/nexus-ui/providerPicker";
import { formatContextLength } from "../src/nexus-ui/providerConnections";
import type {
  ProviderCatalogue,
  ProviderCatalogueBrand,
  ProviderCataloguePreset,
  ProviderConnection,
  ProviderDefaultBinding,
} from "../src/nexus-ui/providerConnections";

function preset(
  id: string,
  brandId: string,
  brandName: string,
  overrides: Partial<ProviderCataloguePreset> = {},
): ProviderCataloguePreset {
  return {
    id,
    brandId,
    brandName,
    variantName: overrides.variantName ?? "",
    displayName: overrides.displayName ?? brandName,
    description: overrides.description ?? "",
    protocol: overrides.protocol ?? "openai-chat",
    defaultBaseUrl: overrides.defaultBaseUrl ?? "https://api.example.com/v1",
    apiKeyOptional: overrides.apiKeyOptional ?? false,
    credentialRequirement: overrides.credentialRequirement ?? "required",
    isCustom: overrides.isCustom ?? false,
    hiddenVariant: overrides.hiddenVariant ?? false,
    ...(overrides.managedInference ? { managedInference: true } : {}),
    auth: { header: "authorization", scheme: "Bearer" },
    configurableFields: [],
    discovery: { supported: true, method: "openai-models", manualModelEntry: true },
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

function brand(id: string, name: string, presetIds: string[]): ProviderCatalogueBrand {
  return {
    id,
    name,
    description: `${name} description`,
    primaryPresetId: presetIds[0]!,
    presetIds,
  };
}

const CATALOGUE: ProviderCatalogue = {
  version: 1,
  presets: [
    preset("openai", "openai", "OpenAI", { variantName: "Chat Completions", displayName: "OpenAI (Chat Completions)" }),
    preset("openai-responses", "openai", "OpenAI", {
      variantName: "Responses API",
      displayName: "OpenAI (Responses API)",
      protocol: "openai-responses",
      hiddenVariant: true,
    }),
    preset("anthropic", "anthropic", "Anthropic", { protocol: "anthropic-messages" }),
    preset("google", "google", "Google Gemini", { protocol: "google-gemini" }),
    preset("custom", "custom", "Custom OpenAI-compatible", { isCustom: true, apiKeyOptional: true }),
    preset("kasitek-auto", "kasitek", "Nexus Default", {
      managedInference: true,
      variantName: "Managed",
      displayName: "Nexus Default",
    }),
  ],
  brands: [
    brand("openai", "OpenAI", ["openai", "openai-responses"]),
    brand("anthropic", "Anthropic", ["anthropic"]),
    brand("google", "Google Gemini", ["google"]),
    brand("custom", "Custom OpenAI-compatible", ["custom"]),
    brand("kasitek", "Nexus Default", ["kasitek-auto"]),
  ],
};

function connection(overrides: Partial<ProviderConnection> & { id: string; name: string; presetId: string }): ProviderConnection {
  const presetId = overrides.presetId;
  const matched = CATALOGUE.presets.find((entry) => entry.id === presetId) ?? CATALOGUE.presets[0]!;
  return {
    ...overrides,
    id: overrides.id,
    name: overrides.name,
    presetId,
    brandId: overrides.brandId ?? matched.brandId,
    brandName: overrides.brandName ?? matched.brandName,
    variantName: overrides.variantName ?? matched.variantName,
    displayName: overrides.displayName ?? matched.displayName,
    protocol: overrides.protocol ?? matched.protocol,
    baseUrl: overrides.baseUrl ?? matched.defaultBaseUrl,
    settings: overrides.settings ?? {},
    status: overrides.status ?? "active",
    hasApiKey: overrides.hasApiKey ?? true,
    hasSecretReference: overrides.hasSecretReference ?? false,
    credentialVersion: overrides.credentialVersion ?? 1,
    version: overrides.version ?? 1,
    legacyManaged: overrides.legacyManaged ?? false,
    isDefault: overrides.isDefault ?? false,
    defaultModel: overrides.defaultModel ?? null,
    isCustom: overrides.isCustom ?? matched.isCustom,
    reviewReason: overrides.reviewReason ?? null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

const CONNECTIONS: ProviderConnection[] = [
  connection({
    id: "pc_openai_prod",
    name: "OpenAI Production",
    presetId: "openai",
    baseUrl: "https://api.openai.com/v1",
    isDefault: true,
    defaultModel: "gpt-4.1",
  }),
  connection({
    id: "pc_openai_responses",
    name: "OpenAI Responses",
    presetId: "openai-responses",
    baseUrl: "https://responses.example.com/v1",
  }),
  connection({
    id: "pc_anthropic_team",
    name: "Anthropic Team",
    presetId: "anthropic",
    baseUrl: "https://api.anthropic.com",
  }),
  connection({
    id: "pc_nexus_default",
    name: "Nexus Default",
    presetId: "kasitek-auto",
    brandId: "kasitek",
    brandName: "Nexus Default",
    baseUrl: "https://managed.example.com/v1",
  }),
];

test("connected accounts are grouped by brand and multiple accounts stay distinguishable", () => {
  const groups = groupConnectedAccounts(CONNECTIONS, CATALOGUE);
  assert.deepEqual(groups.map((group) => group.brandId), ["openai", "anthropic", "kasitek"]);
  const openai = groups.find((group) => group.brandId === "openai");
  assert.equal(openai?.accounts.length, 2);
  assert.equal(openai?.accounts[0]?.id, "pc_openai_prod");
  assert.equal(openai?.accounts[1]?.id, "pc_openai_responses");
  assert.match(connectionOptionSubtitle(openai!.accounts[0]!), /Chat Completions/);
  assert.match(connectionOptionSubtitle(openai!.accounts[0]!), /api\.openai\.com/);
  assert.match(connectionOptionSubtitle(openai!.accounts[1]!), /Responses API/);
  assert.match(connectionOptionSubtitle(openai!.accounts[1]!), /responses\.example\.com/);
  assert.notEqual(
    connectionOptionSubtitle(openai!.accounts[0]!),
    connectionOptionSubtitle(openai!.accounts[1]!),
  );
});

test("full server catalogue lists available unconnected providers even with zero connections", () => {
  const sections = filterProviderPicker({ catalogue: CATALOGUE, connections: [], query: "" });
  assert.deepEqual(sections.groups, []);
  assert.deepEqual(
    sections.unconnected.map((entry) => entry.id),
    ["openai", "anthropic", "google", "custom"],
  );
  assert.equal(sections.unconnected.some((entry) => entry.id === "kasitek"), false);
});

test("connected brands move out of available providers and retain variant choice", () => {
  const sections = filterProviderPicker({ catalogue: CATALOGUE, connections: CONNECTIONS, query: "" });
  assert.deepEqual(
    sections.unconnected.map((entry) => entry.id),
    ["google", "custom"],
  );
  const openaiBrand = CATALOGUE.brands.find((entry) => entry.id === "openai")!;
  const presets = connectablePresetsForBrand(CATALOGUE, openaiBrand);
  assert.deepEqual(
    presets.map((entry) => entry.id),
    ["openai", "openai-responses"],
  );
  assert.equal(primaryConnectPreset(openaiBrand, presets)?.id, "openai");
  const responsePreset = presets.find((entry) => entry.id === "openai-responses");
  assert.ok(responsePreset);
  // Variant options can be preselected by callers while keeping all variants in the dialog.
  assert.equal(primaryConnectPreset({ ...openaiBrand, primaryPresetId: "openai-responses" }, presets)?.id, "openai-responses");
});

test("managed Nexus Default is selectable as a connection but never offered for connection", () => {
  const nexus = CATALOGUE.brands.find((entry) => entry.id === "kasitek")!;
  assert.equal(isBrandConnectable(nexus, CATALOGUE), false);
  assert.equal(connectablePresetsForBrand(CATALOGUE, nexus).length, 0);
  const managed = CONNECTIONS.find((entry) => entry.id === "pc_nexus_default")!;
  assert.equal(connectionName(managed), "Nexus Default");
  assert.equal(providerBrandIdForConnection(managed, CATALOGUE), "kasitek");
  const binding: ProviderDefaultBinding = {
    connectionId: "pc_openai_prod",
    connectionName: "OpenAI Production",
    presetId: "openai",
    model: "gpt-4.1",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  assert.equal(preferredModelForConnection(managed, binding), MANAGED_INFERENCE_MODEL);
  const managedBinding: ProviderDefaultBinding = {
    connectionId: managed.id,
    connectionName: "Nexus Default",
    presetId: "kasitek-auto",
    model: "meta-llama/llama-3.3-70b-instruct:free",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  assert.equal(preferredModelForConnection(managed, managedBinding), managedBinding.model);
});

test("search filters connected accounts and available providers by brand, variant, account and endpoint", () => {
  const variantMatches = filterProviderPicker({
    catalogue: CATALOGUE,
    connections: CONNECTIONS,
    query: "responses",
  });
  assert.deepEqual(
    variantMatches.groups.flatMap((group) => group.accounts.map((entry) => entry.id)),
    ["pc_openai_prod", "pc_openai_responses"],
  );
  assert.deepEqual(variantMatches.unconnected.map((entry) => entry.id), []);

  const accountMatches = filterProviderPicker({
    catalogue: CATALOGUE,
    connections: CONNECTIONS,
    query: "production",
  });
  assert.deepEqual(
    accountMatches.groups.flatMap((group) => group.accounts.map((entry) => entry.id)),
    ["pc_openai_prod"],
  );

  const endpointMatches = filterProviderPicker({
    catalogue: CATALOGUE,
    connections: CONNECTIONS,
    query: "responses.example.com",
  });
  assert.deepEqual(
    endpointMatches.groups.flatMap((group) => group.accounts.map((entry) => entry.id)),
    ["pc_openai_responses"],
  );

  const providerMatches = filterProviderPicker({
    catalogue: CATALOGUE,
    connections: CONNECTIONS,
    query: "gemini",
  });
  assert.deepEqual(providerMatches.groups, []);
  assert.deepEqual(providerMatches.unconnected.map((entry) => entry.id), ["google"]);

  const noMatches = filterProviderPicker({
    catalogue: CATALOGUE,
    connections: CONNECTIONS,
    query: "definitely-not-a-provider",
  });
  assert.deepEqual(noMatches.groups, []);
  assert.deepEqual(noMatches.unconnected, []);
});

test("shared provider chooser lists connectable brands and searches brand details", () => {
  assert.deepEqual(
    filterConnectableBrands(CATALOGUE, "").map((entry) => entry.id),
    ["openai", "anthropic", "google", "custom"],
  );
  assert.deepEqual(
    filterConnectableBrands(CATALOGUE, "responses api").map((entry) => entry.id),
    ["openai"],
  );
  assert.deepEqual(
    filterConnectableBrands(CATALOGUE, "openai-compatible").map((entry) => entry.id),
    ["custom"],
  );
  assert.deepEqual(filterConnectableBrands(CATALOGUE, "kasitek"), []);
  assert.deepEqual(filterConnectableBrands(null, ""), []);

  const brokenCatalogue: ProviderCatalogue = {
    ...CATALOGUE,
    brands: [...CATALOGUE.brands, brand("missing", "Missing", ["not-in-catalogue"])],
  };
  assert.equal(
    filterConnectableBrands(brokenCatalogue, "").some((entry) => entry.id === "missing"),
    false,
  );
});

test("connection form payloads preserve the selected variant and keep secrets out of update reuse", () => {
  const payload: ConnectionFormPayload = {
    kind: "connect",
    name: "OpenAI Responses",
    presetId: "openai-responses",
    baseUrl: "  https://responses.example.com/v1/  ",
    apiKey: "  sk-secret  ",
    settings: { project: "team" },
    model: " gpt-5 ",
    idempotencyKey: "idem-1",
  };
  const withoutDefault = buildConnectionCreateInput(payload, null);
  assert.equal(withoutDefault.presetId, "openai-responses");
  assert.equal(withoutDefault.baseUrl, "https://responses.example.com/v1/");
  assert.equal(withoutDefault.apiKey, "sk-secret");
  assert.deepEqual(withoutDefault.settings, { project: "team" });
  assert.equal(withoutDefault.model, "gpt-5");
  assert.equal(withoutDefault.setDefault, true);

  const binding: ProviderDefaultBinding = {
    connectionId: "pc_existing",
    connectionName: "Existing",
    presetId: "openai",
    model: "gpt-4.1",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  const withDefault = buildConnectionCreateInput(payload, binding);
  assert.equal(withDefault.setDefault, false);

  const updatePayload: ConnectionFormPayload = {
    kind: "edit",
    connectionId: "pc_openai_prod",
    name: "OpenAI Production",
    presetId: "openai",
    baseUrl: "https://api.openai.com/v1",
    apiKey: "",
    settings: {},
  };
  const update = buildConnectionUpdateInput(updatePayload, CONNECTIONS[0]!);
  assert.equal(update.version, 1);
  assert.equal("apiKey" in update, false);
});

test("model labels drop repeated names and context values stay compact", () => {
  assert.equal(
    modelSecondaryName(
      "google/gemma-4-26b-a4b-it:free",
      "Google: Gemma 4 26B A4B  (free)",
    ),
    null,
  );
  assert.equal(
    modelSecondaryName(
      "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
      "NVIDIA: Nemotron 3 Nano Omni (free)",
    ),
    null,
  );
  assert.equal(modelSecondaryName("openrouter/free", "Free Models Router"), null);
  assert.equal(
    modelSecondaryName("vendor/opaque-id", "Readable Model Name (free)"),
    "Readable Model Name",
  );
  assert.equal(formatContextLength(200_000), "200k");
  assert.equal(formatContextLength(1_048_576), "1M");
  assert.equal(formatContextLength(1_500_000), "1.5M");
  assert.equal(formatContextLength(512), "512");
});
