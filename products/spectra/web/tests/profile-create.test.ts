import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCatalogueProviderOptions,
  buildProfileDraft,
  createProfileCreateState,
  filterCatalogueModels,
  filterCatalogueProviders,
  firstInvalidProfileStep,
  formatModelMetadata,
  profileProviderId,
  reconcileCatalogueModel,
  resolveProfileProvider,
} from "../src/lib/profile-create";

test("profile wizard preserves configuration in managed and direct drafts", () => {
  const state = {
    ...createProfileCreateState(),
    name: "Support agent",
    instructions: "Help customers",
    providerKey: "connection:p1",
    providerPreset: "openai",
    model: "test-model",
    toolIds: ["orders", "orders"],
    toolCatalogueIds: ["builtin:web_search", "integration:linear", "builtin:web_search"],
    knowledgeBases: [
      {
        id: "kb-1",
        name: "Policy",
        description: "Support policies",
        documents: [
          {
            name: "policy.md",
            sha256: "a".repeat(64),
            sizeBytes: 128,
            mimeType: "text/markdown",
            artifactKey: "workspace-1/doc-1",
          },
        ],
      },
    ],
  };
  assert.equal(firstInvalidProfileStep(state), null);
  const managed = buildProfileDraft("managed", state);
  const direct = buildProfileDraft("direct", state);
  assert.deepEqual(managed.model, { provider: "openai", model: "test-model" });
  assert.deepEqual(managed.toolConfigIds, ["orders"]);
  assert.deepEqual(managed.toolCatalogueIds, ["builtin:web_search", "integration:linear"]);
  assert.deepEqual(managed.knowledgeBases, [
    {
      name: "Policy",
      description: "Support policies",
      documents: state.knowledgeBases[0]!.documents,
    },
  ]);
  const agent = direct.agent as Record<string, unknown>;
  assert.deepEqual(agent.model, managed.model);
  assert.deepEqual(agent.knowledgeBases, managed.knowledgeBases);
  assert.deepEqual(agent.toolConfigIds, ["orders"]);
  assert.equal("toolCatalogueIds" in direct, false);
  assert.equal("toolCatalogueIds" in agent, false);
  assert.equal(direct.id, "support-agent");
  assert.equal(firstInvalidProfileStep(createProfileCreateState())?.step, "basics");
});

test("managed drafts preserve legacy toolConfigIds without adding portable refs", () => {
  const state = {
    ...createProfileCreateState(),
    name: "Legacy agent",
    instructions: "Help customers",
    providerKey: "openai",
    providerPreset: "openai",
    model: "test-model",
    toolIds: ["legacy-config", "legacy-config"],
  };
  const draft = buildProfileDraft("managed", state);
  assert.deepEqual(draft.toolConfigIds, ["legacy-config"]);
  assert.equal("toolCatalogueIds" in draft, false);
});

test("provider catalogue options preserve canonical IDs and resolve legacy draft keys", () => {
  const providers = buildCatalogueProviderOptions("managed", [
    { id: "openai", name: "OpenAI", protocol: "openai-responses", modelsAvailable: true },
    { id: "local-dev", name: "Local development", modelsAvailable: false },
  ]);
  assert.deepEqual(providers.map((provider) => [provider.key, provider.profileProvider]), [
    ["openai", "openai"],
    ["local-dev", "local-dev"],
  ]);
  assert.equal(providers[1]?.modelsAvailable, false);
  assert.equal(providers[0]?.protocol, "openai-responses");
  assert.equal(profileProviderId({ providerPreset: "preset:openai" }), "openai");

  const legacyPreset = resolveProfileProvider(
    { providerKey: "preset:openai", providerPreset: "openai" },
    providers,
  );
  assert.equal(legacyPreset?.key, "openai");
  const legacyConnection = resolveProfileProvider(
    { providerKey: "connection:p1", providerPreset: "openai" },
    providers,
  );
  assert.equal(legacyConnection?.key, "openai");
  assert.equal(resolveProfileProvider({ providerKey: "preset:missing", providerPreset: "missing" }, providers), null);

  const draft = buildProfileDraft("managed", {
    ...createProfileCreateState(),
    name: "Support",
    instructions: "Help",
    providerKey: "openai",
    providerPreset: "openai",
    providerName: "OpenAI",
    model: "gpt-published",
  });
  assert.deepEqual(draft.model, { provider: "openai", model: "gpt-published" });
});

test("catalogue search and metadata stay provider-specific and do not invent models", () => {
  const providers = buildCatalogueProviderOptions("managed", [
    { id: "openai", name: "OpenAI", protocol: "responses", modelsAvailable: true },
    { id: "local-dev", name: "Local development", modelsAvailable: false },
  ]);
  assert.deepEqual(filterCatalogueProviders(providers, "responses").map((provider) => provider.providerId), ["openai"]);
  assert.deepEqual(filterCatalogueProviders(providers, "local").map((provider) => provider.providerId), ["local-dev"]);

  const models = [
    { id: "gpt-published", name: "GPT Published", contextLength: 128_000, maxOutputTokens: 16_384, supportsTools: true },
    { id: "gpt-light", supportsTools: false },
  ];
  assert.deepEqual(filterCatalogueModels(models, "published").map((model) => model.id), ["gpt-published"]);
  assert.deepEqual(filterCatalogueModels(models, "light").map((model) => model.id), ["gpt-light"]);
  assert.equal(formatModelMetadata(models[0]!), "128K context · 16K output · Tools");
  assert.equal(formatModelMetadata(models[1]!), "No tools");
  assert.equal(reconcileCatalogueModel("gpt-published", models), "gpt-published");
  assert.equal(reconcileCatalogueModel("preset-default-model", models), "");
});
