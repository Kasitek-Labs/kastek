import test from "node:test";
import assert from "node:assert/strict";
import { normalizeProviderCatalogue, normalizeProviderCatalogueModels } from "../src/lib/workflow";

test("provider catalogue normalizers keep valid entries, metadata and stale refresh errors", () => {
  const catalogue = normalizeProviderCatalogue({
    providers: [
      { id: "openai", name: "OpenAI", protocol: "openai-responses", modelsAvailable: true, ignored: "x" },
      { id: "", name: "Invalid" },
      { id: "local-dev", name: "Local development", modelsAvailable: false },
    ],
    source: "models.dev",
    updatedAt: "2026-12-30T10:00:00.000Z",
    error: { code: "CATALOGUE_UNAVAILABLE", message: "Upstream refresh failed" },
  });
  assert.deepEqual(catalogue.providers, [
    { id: "openai", name: "OpenAI", protocol: "openai-responses", modelsAvailable: true },
    { id: "local-dev", name: "Local development", modelsAvailable: false },
  ]);
  assert.equal(catalogue.source, "models.dev");
  assert.equal(catalogue.updatedAt, "2026-12-30T10:00:00.000Z");
  assert.deepEqual(catalogue.error, { code: "CATALOGUE_UNAVAILABLE", message: "Upstream refresh failed" });

  const models = normalizeProviderCatalogueModels({
    provider: "openai",
    models: [
      { id: "gpt-published", name: "GPT Published", contextLength: 128000, maxOutputTokens: 16384, supportsTools: true },
      { id: "gpt-light", contextLength: 0, supportsTools: false },
      { id: "" },
    ],
    source: "models.dev",
    error: { code: "MODELS_UNAVAILABLE", message: "No published models" },
  }, "fallback");
  assert.equal(models.provider, "openai");
  assert.deepEqual(models.models, [
    { id: "gpt-published", name: "GPT Published", contextLength: 128000, maxOutputTokens: 16384, supportsTools: true },
    { id: "gpt-light", supportsTools: false },
  ]);
  assert.equal(models.error?.message, "No published models");
  assert.equal(normalizeProviderCatalogueModels({ models: [] }, "fallback").provider, "fallback");
});
