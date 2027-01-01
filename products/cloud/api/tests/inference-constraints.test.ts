import assert from "node:assert/strict";
import { test } from "node:test";
import type { CloudWorkspace } from "@kasitek-labs/contracts";
import { buildCloudApp } from "../src/app.js";
import { loadCloudConfig } from "../src/config.js";
import { MemoryCloudStore } from "../src/store/memory.js";
import type { FetchLike } from "../src/hosts/verify.js";
import {
  MANAGED_INFERENCE_ACCOUNTING,
  MANAGED_INFERENCE_CONSTRAINTS_VERSION,
  managedInferenceConstraints,
} from "../src/inference/constraints.js";
import { sessionHeaders, testConfig as baseTestConfig } from "./helpers.js";

const secretKey = "e".repeat(64);

const CONFIG_OVERRIDES = {
  CLOUD_OPENROUTER_API_KEY: "sk-or-v1-constraints-sentinel",
  CLOUD_PUBLIC_URL: "http://127.0.0.1:4160",
};

function testConfig(overrides: Record<string, string> = {}) {
  return baseTestConfig({ ...CONFIG_OVERRIDES, ...overrides }, secretKey);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const catalogue = {
  data: [
    {
      id: "meta-llama/llama-3.3-70b-instruct:free",
      name: "Meta: Llama 3.3 70B Instruct (free)",
      pricing: { prompt: "0", completion: "0" },
      context_length: 131_072,
    },
    {
      id: "qwen/qwen3-8b:free",
      name: "Qwen3 8B (free)",
      // Text-only but no published window: the route must report "unknown",
      // never invent one from the default model.
      pricing: { prompt: "0", completion: "0" },
    },
  ],
};

async function setup(overrides: Record<string, string> = {}) {
  const calls: string[] = [];
  const fetchImpl: FetchLike = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://openrouter.ai/api/v1/models") return jsonResponse(catalogue);
    calls.push(typeof init?.body === "string" ? init.body : "");
    return jsonResponse({
      id: "chatcmpl-constraints",
      model: "meta-llama/actual-free",
      choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 5, completion_tokens: 1, total_tokens: 6 },
    });
  };
  const app = await buildCloudApp({ config: testConfig(overrides), store: new MemoryCloudStore(), fetchImpl });
  const headers = sessionHeaders("owner@example.com", "Owner");
  const session = await app.inject({ method: "GET", url: "/api/v1/session", headers });
  const workspaceId = (session.json() as { workspaces: CloudWorkspace[] }).workspaces[0]!.id;
  const created = await app.inject({
    method: "POST",
    url: `/api/v1/workspaces/${workspaceId}/inference/grants`,
    headers,
    payload: { label: "constraints" },
  });
  assert.equal(created.statusCode, 201, created.body);
  const { token } = created.json() as { token: string };
  return { app, headers, workspaceId, token, calls };
}

interface ConstraintsPayload {
  version: number;
  accounting: string;
  defaultModel: string;
  accountingCodeUnitsPerToken: number;
  limits: Record<string, number | null>;
  models: Array<{ id: string; contextWindow: number | null }>;
}

test("models discovery advertises versioned route constraints from the enforced configuration", async () => {
  const { app, token } = await setup();
  try {
    const response = await app.inject({
      method: "GET",
      url: "/v1/inference/models",
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(response.statusCode, 200, response.body);
    const body = response.json() as {
      defaultModel: string;
      models: Array<{ id: string; contextLength?: number }>;
      constraints: ConstraintsPayload;
    };
    // Legacy fields are unchanged for clients that ignore constraints.
    assert.equal(body.defaultModel, "openrouter/free");
    assert.deepEqual(
      body.models.map((model) => model.id),
      ["openrouter/free", "meta-llama/llama-3.3-70b-instruct:free", "qwen/qwen3-8b:free"],
    );

    const constraints = body.constraints;
    assert.equal(constraints.version, MANAGED_INFERENCE_CONSTRAINTS_VERSION);
    assert.equal(constraints.accounting, MANAGED_INFERENCE_ACCOUNTING);
    assert.equal(constraints.defaultModel, "openrouter/free");
    assert.equal(constraints.accountingCodeUnitsPerToken, 4);
    // Defaults from `loadCloudConfig`; these are the values the request path
    // enforces, not copies maintained in a second place.
    const config = loadCloudConfig({
      NODE_ENV: "test",
      CLOUD_STORE: "memory",
      CLOUD_SECRET_KEY: secretKey,
      CLOUD_ORY_ISSUER: "https://auth.example.test",
      CLOUD_ORY_CLIENT_ID: "cloud-client",
      CLOUD_ORY_CLIENT_SECRET: "cloud-client-secret",
      CLOUD_ORY_REDIRECT_URI: "http://localhost:4160/api/auth/callback",
      CLOUD_SESSION_SECRET: "test-session-secret-with-at-least-32-chars",
      CLOUD_INFERENCE_ALLOW_UNBILLED: "true",
      ...CONFIG_OVERRIDES,
    });
    assert.equal(constraints.limits.maxInputTokens, config.inference.maxInputTokens);
    assert.equal(constraints.limits.maxRequestBytes, config.inference.maxRequestBytes);
    assert.equal(constraints.limits.maxMessages, config.inference.maxMessages);
    assert.equal(constraints.limits.maxTools, 128);
    // Route-level context/output are per-model; the route never claims one.
    assert.equal(constraints.limits.contextWindow, null);
    assert.equal(constraints.limits.maxOutputTokens, null);
    assert.deepEqual(
      constraints.models,
      [
        { id: "openrouter/free", contextWindow: null },
        { id: "meta-llama/llama-3.3-70b-instruct:free", contextWindow: 131_072 },
        { id: "qwen/qwen3-8b:free", contextWindow: null },
      ],
    );
    assert.equal(response.body.includes("sk-or-v1-constraints-sentinel"), false);
  } finally {
    await app.close();
  }
});

test("advertised constraints track configuration changes and stay available when discovery fails", async () => {
  const configured = await setup({
    CLOUD_INFERENCE_MAX_INPUT_TOKENS: "8000",
    CLOUD_INFERENCE_MAX_REQUEST_BYTES: "65536",
    CLOUD_INFERENCE_MAX_MESSAGES: "50",
  });
  try {
    const response = await configured.app.inject({
      method: "GET",
      url: "/v1/inference/models",
      headers: { authorization: `Bearer ${configured.token}` },
    });
    const constraints = (response.json() as { constraints: ConstraintsPayload }).constraints;
    assert.equal(constraints.limits.maxInputTokens, 8_000);
    assert.equal(constraints.limits.maxRequestBytes, 65_536);
    assert.equal(constraints.limits.maxMessages, 50);
  } finally {
    await configured.app.close();
  }

  const failing: FetchLike = async (input) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://openrouter.ai/api/v1/models") return jsonResponse({ error: "down" }, 503);
    return jsonResponse({});
  };
  const app = await buildCloudApp({ config: testConfig(), store: new MemoryCloudStore(), fetchImpl: failing });
  try {
    const headers = sessionHeaders("owner@example.com", "Owner");
    const session = await app.inject({ method: "GET", url: "/api/v1/session", headers });
    const workspaceId = (session.json() as { workspaces: CloudWorkspace[] }).workspaces[0]!.id;
    const created = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/inference/grants`,
      headers,
      payload: {},
    });
    const { token } = created.json() as { token: string };
    const response = await app.inject({
      method: "GET",
      url: "/v1/inference/models",
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(response.statusCode, 200, response.body);
    const body = response.json() as { constraints: ConstraintsPayload };
    // The gateway limits are always advertised, even without an upstream
    // catalogue, so a caller can still plan against the hard input cap.
    assert.equal(body.constraints.limits.maxInputTokens, 16_000);
    assert.deepEqual(body.constraints.models, [{ id: "openrouter/free", contextWindow: null }]);
  } finally {
    await app.close();
  }
});

test("an over-budget request is rejected locally with a typed, structured error", async () => {
  const { app, token, calls } = await setup({ CLOUD_INFERENCE_MAX_INPUT_TOKENS: "300" });
  try {
    const over = await app.inject({
      method: "POST",
      url: "/v1/inference/chat/completions",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        model: "openrouter/free",
        messages: [{ role: "user", content: "x".repeat(4_000) }],
      },
    });
    assert.equal(over.statusCode, 413);
    const error = (over.json() as { error: { code: string; details: Record<string, number> } }).error;
    assert.equal(error.code, "INPUT_TOO_LARGE");
    assert.equal(error.details.limit, 300);
    assert.equal(typeof error.details.estimated, "number");
    assert.ok((error.details.estimated as number) > 300);
    // Nothing left the gateway.
    assert.equal(calls.length, 0);

    const tools = await app.inject({
      method: "POST",
      url: "/v1/inference/chat/completions",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        model: "openrouter/free",
        messages: [{ role: "user", content: "hi" }],
        tools: Array.from({ length: 129 }, (_, index) => ({
          type: "function",
          function: { name: `tool_${index}`, parameters: { type: "object" } },
        })),
      },
    });
    assert.equal(tools.statusCode, 400);
    assert.equal(
      (tools.json() as { error: { message: string } }).error.message,
      "tools must contain at most 128 entries",
    );
    assert.equal(calls.length, 0);
  } finally {
    await app.close();
  }
});

test("constraint builder reports unknown values explicitly and never invents a gateway cap", () => {
  const constraints = managedInferenceConstraints(
    { maxInputTokens: 16_000, maxRequestBytes: 262_144, maxMessages: 200, model: "openrouter/free" },
    [{ id: "openrouter/free" }],
  );
  assert.equal(constraints.models[0]?.contextWindow, null);
  assert.equal(constraints.limits.contextWindow, null);
  const unset = managedInferenceConstraints(
    { model: "openrouter/free" } as Parameters<typeof managedInferenceConstraints>[0],
    [],
  );
  // Non-positive settings are impossible via the schema, but if they were
  // ever passed the builder says "not limited" explicitly instead of a
  // fabricated number.
  assert.equal(unset.limits.maxInputTokens, null);
  assert.equal(unset.limits.maxRequestBytes, null);
  assert.equal(unset.limits.maxMessages, null);
});
