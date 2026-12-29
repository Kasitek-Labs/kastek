import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyMarkupMicroUsd,
  computeActualChargeMicroUsd,
  customerRatePerMillionMicroUsd,
  defaultCatalogModel,
  estimateReservationMicroUsd,
  parseModelCatalog,
  parseUsdPerTokenToMicroUsdPerMillion,
  type CatalogModel,
} from "../src/inference/model-catalog.js";
import {
  parseFreeOpenRouterModels,
  parseOpenRouterReasoningEfforts,
} from "../src/inference/free-models.js";
import { parseUpstreamCostUsd } from "../src/inference/upstream.js";

const CONFIG = {
  markupBps: 1_500,
  freeCreditModels: [
    "deepseek/deepseek-v4.1-flash-1214",
    "expensive/model",
    "missing/model",
  ],
  paidModels: ["openai/gpt-6-luna-pro"],
  freeCreditMaxInputMicroUsdPerM: 2_000_000,
  freeCreditMaxOutputMicroUsdPerM: 10_000_000,
  defaultModel: "openrouter/free",
};

const PAYLOAD = {
  data: [
    {
      id: "openrouter/free",
      name: "Free Models Router",
      pricing: { prompt: "0", completion: "0" },
      architecture: { output_modalities: ["text"] },
      context_length: 200_000,
    },
    {
      id: "meta-llama/llama-3.3-70b-instruct:free",
      name: "Meta: Llama 3.3 70B Instruct (free)",
      pricing: { prompt: "0", completion: "0" },
      architecture: { output_modalities: ["text"] },
      context_length: 131_072,
    },
    {
      id: "deepseek/deepseek-v4.1-flash-1214",
      name: "DeepSeek: DeepSeek V4.1 Flash 1214",
      pricing: { prompt: "0.00000002", completion: "0.0000001" },
      architecture: { output_modalities: ["text"] },
      context_length: 1_048_576,
    },
    {
      id: "openai/gpt-6-luna-pro",
      name: "OpenAI: GPT-6 Luna Pro",
      pricing: { prompt: "0.0000001", completion: "0.0000005" },
      architecture: { output_modalities: ["text"] },
      context_length: 1_050_000,
    },
    {
      id: "expensive/model",
      name: "Expensive Model",
      pricing: { prompt: "0.00001", completion: "0.00002" },
      architecture: { output_modalities: ["text"] },
    },
    {
      id: "audio/only",
      name: "Audio Only",
      pricing: { prompt: "0", completion: "0" },
      architecture: { output_modalities: ["audio"] },
    },
  ],
};

test("model pricing converts USD per token decimals into integer micro-USD per million", () => {
  assert.equal(parseUsdPerTokenToMicroUsdPerMillion("0.00000002"), 20_000);
  assert.equal(parseUsdPerTokenToMicroUsdPerMillion("0.00000027"), 270_000);
  assert.equal(parseUsdPerTokenToMicroUsdPerMillion("0.000001"), 1_000_000);
  assert.equal(parseUsdPerTokenToMicroUsdPerMillion("0"), 0);
  assert.equal(parseUsdPerTokenToMicroUsdPerMillion(0), 0);
  assert.equal(parseUsdPerTokenToMicroUsdPerMillion("-0.000001"), null);
  assert.equal(parseUsdPerTokenToMicroUsdPerMillion("1e-7"), null);
  assert.equal(parseUsdPerTokenToMicroUsdPerMillion("not-a-number"), null);
  assert.equal(parseUsdPerTokenToMicroUsdPerMillion(undefined), null);
});

test("catalog parsing classifies free, free-credit and paid tiers with guardrails", () => {
  const models = parseModelCatalog(PAYLOAD, CONFIG);
  assert.deepEqual(
    models.map((model) => [model.id, model.tier]),
    [
      ["openrouter/free", "free"],
      ["meta-llama/llama-3.3-70b-instruct:free", "free"],
      ["deepseek/deepseek-v4.1-flash-1214", "free_credit"],
      ["openai/gpt-6-luna-pro", "paid"],
    ],
  );
  const deepseek = models.find((model) => model.id === "deepseek/deepseek-v4.1-flash-1214")!;
  assert.equal(deepseek.inputMicroUsdPerMillion, 20_000);
  assert.equal(deepseek.outputMicroUsdPerMillion, 100_000);
  assert.equal(deepseek.contextLength, 1_048_576);
  assert.equal(deepseek.name, "DeepSeek: DeepSeek V4.1 Flash 1214");

  // Expensive allowlisted free-credit model is dropped by the guardrail; the
  // missing allowlisted slug fails closed; audio-only zero-price rows stay out.
  assert.equal(models.some((model) => model.id === "expensive/model"), false);
  assert.equal(models.some((model) => model.id === "missing/model"), false);
  assert.equal(models.some((model) => model.id === "audio/only"), false);
});

test("catalog parsing preserves explicit OpenRouter reasoning efforts and drops none when mandatory", () => {
  const payload = {
    data: [
      {
        id: "openrouter/free",
        name: "Free Models Router",
        pricing: { prompt: "0", completion: "0" },
        architecture: { output_modalities: ["text"] },
        reasoning: {
          supported_efforts: ["low", "medium", " high ", "low", 42, "", "x".repeat(65), "none"],
          mandatory: true,
        },
      },
      {
        id: "meta-llama/llama-3.3-70b-instruct:free",
        name: "Meta: Llama 3.3 70B Instruct (free)",
        pricing: { prompt: "0", completion: "0" },
        architecture: { output_modalities: ["text"] },
        reasoning: { supported_efforts: ["low", "high", "none"], mandatory: false },
      },
      {
        id: "deepseek/deepseek-v4.1-flash-1214",
        name: "DeepSeek: DeepSeek V4.1 Flash 1214",
        pricing: { prompt: "0.00000002", completion: "0.0000001" },
        architecture: { output_modalities: ["text"] },
        reasoning: { supported_efforts: ["low", "medium", "high"], mandatory: false },
      },
      {
        id: "openai/gpt-6-luna-pro",
        name: "OpenAI: GPT-6 Luna Pro",
        pricing: { prompt: "0.0000001", completion: "0.0000005" },
        architecture: { output_modalities: ["text"] },
        reasoning: { supported_efforts: ["minimal", "high", "none"], mandatory: true },
      },
      {
        id: "qwen/qwen3-8b:free",
        name: "Qwen3 8B (free)",
        pricing: { prompt: "0", completion: "0" },
        architecture: { output_modalities: ["text"] },
      },
    ],
  };
  const models = parseModelCatalog(payload, CONFIG);
  const byId = new Map(models.map((model) => [model.id, model]));
  assert.deepEqual(byId.get("openrouter/free")?.reasoningEfforts, ["low", "medium", "high"]);
  assert.deepEqual(byId.get("meta-llama/llama-3.3-70b-instruct:free")?.reasoningEfforts, [
    "low",
    "high",
    "none",
  ]);
  assert.deepEqual(byId.get("deepseek/deepseek-v4.1-flash-1214")?.reasoningEfforts, [
    "low",
    "medium",
    "high",
  ]);
  assert.deepEqual(byId.get("openai/gpt-6-luna-pro")?.reasoningEfforts, ["minimal", "high"]);
  assert.equal("reasoningEfforts" in (byId.get("qwen/qwen3-8b:free") ?? {}), false);

  const freeModels = parseFreeOpenRouterModels(payload);
  const freeById = new Map(freeModels.map((model) => [model.id, model]));
  assert.deepEqual(freeById.get("openrouter/free")?.reasoningEfforts, ["low", "medium", "high"]);
  assert.deepEqual(freeById.get("meta-llama/llama-3.3-70b-instruct:free")?.reasoningEfforts, [
    "low",
    "high",
    "none",
  ]);
  assert.equal("reasoningEfforts" in (freeById.get("qwen/qwen3-8b:free") ?? {}), false);

  // Explicit metadata only: invalid or empty lists do not invent values, and
  // mandatory models that only advertise "none" expose no selectable efforts.
  assert.equal(parseOpenRouterReasoningEfforts({ id: "no-metadata" }), undefined);
  assert.equal(parseOpenRouterReasoningEfforts({ reasoning: { supported_efforts: [] } }), undefined);
  assert.equal(
    parseOpenRouterReasoningEfforts({
      reasoning: { supported_efforts: ["none"], mandatory: true },
    }),
    undefined,
  );
});

test("markup and cost helpers round up in integer micro-USD", () => {
  assert.equal(customerRatePerMillionMicroUsd(20_000, 1_500), 23_000);
  assert.equal(customerRatePerMillionMicroUsd(100_000, 1_500), 115_000);
  assert.equal(customerRatePerMillionMicroUsd(0, 1_500), 0);
  assert.equal(applyMarkupMicroUsd(3, 1_500), 4);
  assert.equal(applyMarkupMicroUsd(0, 1_500), 0);

  const model: CatalogModel = {
    id: "deepseek/deepseek-v4.1-flash-1214",
    name: "DeepSeek",
    tier: "free_credit",
    inputMicroUsdPerMillion: 20_000,
    outputMicroUsdPerMillion: 100_000,
  };
  // 1,000 input tokens = 20 micro-USD; 2,000 output tokens = 200 micro-USD;
  // 220 * 1.15 = 253 micro-USD.
  assert.equal(
    estimateReservationMicroUsd({
      model,
      inputTokens: 1_000,
      maxOutputTokens: 2_000,
      markupBps: 1_500,
    }),
    253,
  );
  assert.equal(
    computeActualChargeMicroUsd({
      model,
      inputTokens: 1_000,
      outputTokens: 2_000,
      upstreamCostUsd: null,
      markupBps: 1_500,
    }),
    253,
  );
  // Upstream cost wins over token math: $0.00001 = 10 micro-USD * 1.15 = 12.
  assert.equal(
    computeActualChargeMicroUsd({
      model,
      inputTokens: 1_000,
      outputTokens: 2_000,
      upstreamCostUsd: 0.00001,
      markupBps: 1_500,
    }),
    12,
  );
  assert.equal(
    computeActualChargeMicroUsd({
      model,
      inputTokens: 0,
      outputTokens: 0,
      upstreamCostUsd: 0,
      markupBps: 1_500,
    }),
    0,
  );
  const fallback = defaultCatalogModel("openrouter/free");
  assert.equal(fallback.tier, "free");
  assert.equal(fallback.inputMicroUsdPerMillion, 0);
  assert.equal(
    estimateReservationMicroUsd({
      model: fallback,
      inputTokens: 100,
      maxOutputTokens: 100,
      markupBps: 1_500,
    }),
    1,
  );
});

test("upstream cost parsing accepts non-negative numbers and numeric strings only", () => {
  assert.equal(parseUpstreamCostUsd({ cost: 0.000012 }), 0.000012);
  assert.equal(parseUpstreamCostUsd({ cost: "0.000003" }), 0.000003);
  assert.equal(parseUpstreamCostUsd({ cost: "0" }), 0);
  assert.equal(parseUpstreamCostUsd({ cost: -1 }), null);
  assert.equal(parseUpstreamCostUsd({ cost: "1e-6" }), null);
  assert.equal(parseUpstreamCostUsd({ cost: "free" }), null);
  assert.equal(parseUpstreamCostUsd(null), null);
});
