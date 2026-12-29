import assert from "node:assert/strict";
import { test } from "node:test";
import type { CloudInferenceStatus, CloudWorkspace } from "@kasitek-labs/contracts";
import { buildCloudApp } from "../src/app.js";
import { MemoryCloudStore } from "../src/store/memory.js";
import type { FetchLike } from "../src/hosts/verify.js";
import {
  sessionHeaders,
  testAccount,
  testConfig as baseTestConfig,
} from "./helpers.js";

const secretKey = "b".repeat(64);
const upstreamSecret = "sk-or-v1-platform-secret-sentinel";
const UPSTREAM_URL = "https://openrouter.ai/api/v1/chat/completions";

function testConfig(overrides: Record<string, string> = {}) {
  return baseTestConfig(
    {
      CLOUD_OPENROUTER_API_KEY: upstreamSecret,
      CLOUD_PUBLIC_URL: "http://127.0.0.1:4160",
      ...overrides,
    },
    secretKey,
  );
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function completion(content = "Hello from free model", extra: Record<string, unknown> = {}) {
  return {
    id: "chatcmpl-test",
    object: "chat.completion",
    model: "meta-llama/actual-free-model",
    choices: [
      {
        index: 0,
        message: { role: "assistant", content },
        finish_reason: "stop",
      },
    ],
    usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 },
    ...extra,
  };
}

async function setup(options: {
  config?: Record<string, string>;
  fetchImpl?: FetchLike;
  store?: MemoryCloudStore;
} = {}) {
  const store = options.store ?? new MemoryCloudStore();
  const calls: Array<{ url: string; init?: RequestInit; body: string }> = [];
  const defaultFetch: FetchLike = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://openrouter.ai/api/v1/models") {
      return jsonResponse({ data: [] });
    }
    const body = typeof init?.body === "string" ? init.body : "";
    calls.push({ url, ...(init ? { init } : {}), body });
    return jsonResponse(completion());
  };
  const app = await buildCloudApp({
    config: testConfig(options.config),
    store,
    fetchImpl: options.fetchImpl ?? defaultFetch,
  });
  const headers = sessionHeaders("owner@example.com", "Owner");
  const session = await app.inject({ method: "GET", url: "/api/v1/session", headers });
  assert.equal(session.statusCode, 200);
  const workspaceId = (session.json() as { workspaces: CloudWorkspace[] }).workspaces[0]!.id;
  return { app, store, headers, workspaceId, calls };
}

async function createGrant(
  app: Awaited<ReturnType<typeof buildCloudApp>>,
  headers: Record<string, string>,
  workspaceId: string,
  body: Record<string, unknown> = {},
) {
  const created = await app.inject({
    method: "POST",
    url: `/api/v1/workspaces/${workspaceId}/inference/grants`,
    headers,
    payload: body,
  });
  assert.equal(created.statusCode, 201, created.body);
  return created.json() as { grant: { id: string; tokenPrefix: string }; token: string };
}

async function requestInference(
  app: Awaited<ReturnType<typeof buildCloudApp>>,
  token: string | null,
  body: Record<string, unknown>,
  headers: Record<string, string> = {},
) {
  return app.inject({
    method: "POST",
    url: "/v1/inference/chat/completions",
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    payload: body,
  });
}

test("managed inference reports missing platform key and fails closed without leaking configuration", async () => {
  const store = new MemoryCloudStore();
  const app = await buildCloudApp({
    config: testConfig({ CLOUD_OPENROUTER_API_KEY: "" }),
    store,
  });
  try {
    const headers = sessionHeaders("owner@example.com");
    const session = await app.inject({ method: "GET", url: "/api/v1/session", headers });
    const workspaceId = (session.json() as { workspaces: CloudWorkspace[] }).workspaces[0]!.id;
    const status = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/inference`,
      headers,
    });
    assert.equal(status.statusCode, 200);
    const inference = (status.json() as { inference: CloudInferenceStatus }).inference;
    assert.equal(inference.available, false);
    assert.equal(inference.configured, false);
    assert.equal(inference.error?.code, "INFERENCE_NOT_CONFIGURED");
    assert.equal(inference.model.id, "openrouter/free");
    assert.equal(inference.model.paidFallback, false);
    const { token } = await createGrant(app, headers, workspaceId);
    const failed = await requestInference(app, token, {
      model: "openrouter/free",
      messages: [{ role: "user", content: "Hello" }],
    });
    assert.equal(failed.statusCode, 503);
    assert.equal((failed.json() as { error: { code: string } }).error.code, "INFERENCE_NOT_CONFIGURED");
  } finally {
    await app.close();
  }
});

test("managed inference forwards only free models to the fixed endpoint, reports actual model and redacts usage", async () => {
  const { app, store, headers, workspaceId, calls } = await setup();
  try {
    const statusBefore = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/inference`,
      headers,
    });
    const info = (statusBefore.json() as { inference: CloudInferenceStatus }).inference;
    assert.equal(info.available, true);
    assert.equal(info.endpoint, "http://127.0.0.1:4160/v1/inference");
    assert.equal(info.allowance.requests.limit, 50);
    assert.equal(info.allowance.tokens.limit, 100_000);

    const { grant, token } = await createGrant(app, headers, workspaceId, { label: "Self-hosted server" });
    assert.match(token, /^ksi_/);
    assert.equal(grant.tokenPrefix, token.slice(0, 12));

    const response = await requestInference(
      app,
      token,
      {
        model: "openrouter/free",
        messages: [{ role: "user", content: "Hello there" }],
        max_tokens: 99,
      },
      {
        cookie: "cloud_session=must-not-forward",
        "x-workspace-id": "another-workspace",
      },
    );
    assert.equal(response.statusCode, 200, response.body);
    const payload = response.json() as Record<string, unknown>;
    assert.equal(payload.model, "meta-llama/actual-free-model");
    assert.equal(response.headers["x-kasitek-model"], "meta-llama/actual-free-model");
    assert.equal(response.headers["x-kasitek-requested-model"], "openrouter/free");
    assert.equal(calls.length, 1);
    const call = calls[0]!;
    assert.equal(call.url, UPSTREAM_URL);
    const forwarded = JSON.parse(call.body) as Record<string, unknown>;
    assert.equal(forwarded.model, "openrouter/free");
    assert.equal(forwarded.max_tokens, 99);
    assert.equal("provider" in forwarded, false);
    assert.equal("models" in forwarded, false);
    const upstreamHeaders = new Headers(call.init?.headers);
    assert.equal(upstreamHeaders.get("authorization"), `Bearer ${upstreamSecret}`);
    assert.equal(upstreamHeaders.get("cookie"), null);
    assert.doesNotMatch(JSON.stringify(Object.fromEntries(upstreamHeaders.entries())), /ksi_/);
    assert.equal(call.init?.redirect, "manual");

    const spoofedInference = await requestInference(
      app,
      token,
      {
        model: "openrouter/free",
        messages: [{ role: "user", content: "Hello there" }],
      },
      { "x-cloud-account-email": "attacker@example.com" },
    );
    assert.equal(spoofedInference.statusCode, 403);
    assert.equal((spoofedInference.json() as { error: { code: string } }).error.code, "IMPERSONATION_NOT_ALLOWED");
    assert.equal(calls.length, 1);

    const status = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/inference`,
      headers,
    });
    const after = (status.json() as { inference: CloudInferenceStatus }).inference;
    assert.equal(after.allowance.requests.used, 1);
    assert.equal(after.allowance.tokens.used, 18);
    assert.equal(after.allowance.requests.remaining, 49);
    assert.equal(after.grants[0]?.lastUsedAt !== null, true);
    assert.equal(after.lastRequest?.status, "completed");
    assert.equal(after.lastRequest?.actualModel, "meta-llama/actual-free-model");
    assert.equal(after.lastRequest?.requestedModel, "openrouter/free");
    assert.equal(after.lastRequest?.totalTokens, 18);

    const serialized = JSON.stringify(after);
    assert.doesNotMatch(serialized, /sk-or-v1-platform-secret-sentinel/);
    assert.doesNotMatch(serialized, new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.doesNotMatch(serialized, /Hello there/);
    assert.doesNotMatch(serialized, /Hello from free model/);
    const audit = (store as unknown as { auditEvents: unknown[] }).auditEvents;
    const auditText = JSON.stringify(audit);
    assert.doesNotMatch(auditText, /sk-or-v1-platform-secret-sentinel/);
    assert.doesNotMatch(auditText, new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  } finally {
    await app.close();
  }
});

test("managed inference enforces grant authentication, revocation, expiry, workspace entitlement and roles", async () => {
  const { app, store, headers, workspaceId } = await setup();
  try {
    const body = { model: "openrouter/free", messages: [{ role: "user", content: "Hi" }] };
    const noAuth = await requestInference(app, null, body);
    assert.equal(noAuth.statusCode, 401);
    assert.equal((noAuth.json() as { error: { code: string } }).error.code, "AUTH_REQUIRED");
    const spoofed = await requestInference(app, null, body, { "x-cloud-account-email": "owner@example.com" });
    assert.equal(spoofed.statusCode, 403);
    assert.equal((spoofed.json() as { error: { code: string } }).error.code, "IMPERSONATION_NOT_ALLOWED");
    const bad = await requestInference(app, "ksi_not-a-real-token", body);
    assert.equal(bad.statusCode, 401);
    assert.equal((bad.json() as { error: { code: string } }).error.code, "INVALID_GRANT");

    const { grant, token } = await createGrant(app, headers, workspaceId);
    const ok = await requestInference(app, token, body);
    assert.equal(ok.statusCode, 200);

    const revoked = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/inference/grants/${grant.id}/revoke`,
      headers,
    });
    assert.equal(revoked.statusCode, 200);
    const afterRevoke = await requestInference(app, token, body);
    assert.equal(afterRevoke.statusCode, 403);
    assert.equal((afterRevoke.json() as { error: { code: string } }).error.code, "GRANT_REVOKED");

    const second = await createGrant(app, headers, workspaceId, { label: "Expired" });
    const stored = await store.listInferenceGrants(workspaceId);
    const record = stored.find((entry) => entry.id === second.grant.id)!;
    record.expiresAt = new Date(Date.now() - 1000).toISOString();
    const expired = await requestInference(app, second.token, body);
    assert.equal(expired.statusCode, 401);
    assert.equal((expired.json() as { error: { code: string } }).error.code, "GRANT_EXPIRED");

    const third = await createGrant(app, headers, workspaceId, { label: "Workspace check" });
    const disable = await app.inject({
      method: "PUT",
      url: `/api/v1/workspaces/${workspaceId}/inference/policy`,
      headers,
      payload: { enabled: false },
    });
    assert.equal(disable.statusCode, 200);
    const disabled = await requestInference(app, third.token, body);
    assert.equal(disabled.statusCode, 403);
    assert.equal((disabled.json() as { error: { code: string } }).error.code, "INFERENCE_NOT_ENTITLED");

    await app.inject({
      method: "PUT",
      url: `/api/v1/workspaces/${workspaceId}/inference/policy`,
      headers,
      payload: { enabled: true },
    });
    const tooHigh = await app.inject({
      method: "PUT",
      url: `/api/v1/workspaces/${workspaceId}/inference/policy`,
      headers,
      payload: { dailyRequestLimit: 501 },
    });
    assert.equal(tooHigh.statusCode, 400);
    assert.equal((tooHigh.json() as { error: { code: string } }).error.code, "QUOTA_LIMIT_OUT_OF_RANGE");

    const memberAccount = await testAccount(store, "member@example.com", "Member");
    const memberWorkspace = await store.createWorkspace(memberAccount.id, "Member workspace", "member");
    const memberHeaders = sessionHeaders("member@example.com", "Member");
    const forbiddenGrant = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${memberWorkspace.id}/inference/grants`,
      headers: memberHeaders,
      payload: {},
    });
    assert.equal(forbiddenGrant.statusCode, 403);
    const memberCanView = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${memberWorkspace.id}/inference`,
      headers: memberHeaders,
    });
    assert.equal(memberCanView.statusCode, 200);
    const otherWorkspace = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/inference`,
      headers: memberHeaders,
    });
    assert.equal(otherWorkspace.statusCode, 404);
  } finally {
    await app.close();
  }
});

test("managed inference rejects paid model overrides, arbitrary fields and unsafe payloads while stripping untrusted workspace claims", async () => {
  const { app, headers, workspaceId, calls } = await setup();
  try {
    const { token } = await createGrant(app, headers, workspaceId);
    for (const [body, code] of [
      [{ model: "openrouter/auto", messages: [{ role: "user", content: "hi" }] }, "MODEL_NOT_ALLOWED"],
      [{ model: "openai/gpt-4.1", messages: [{ role: "user", content: "hi" }] }, "MODEL_NOT_ALLOWED"],
      [{ model: "openrouter/free", models: ["paid/model"], messages: [{ role: "user", content: "hi" }] }, "UNSUPPORTED_INFERENCE_FIELD"],
      [{ model: "openrouter/free", provider: { sort: "price" }, messages: [{ role: "user", content: "hi" }] }, "UNSUPPORTED_INFERENCE_FIELD"],
      [{ model: "openrouter/free", messages: [] }, "INVALID_REQUEST"],
    ] as const) {
      const response = await requestInference(app, token, body as Record<string, unknown>);
      assert.equal(response.statusCode, 400);
      assert.equal((response.json() as { error: { code: string } }).error.code, code);
    }
    assert.equal(calls.length, 0);

    const injected = await requestInference(
      app,
      token,
      {
        model: "openrouter/free",
        messages: [{ role: "user", content: "hi" }],
        workspaceId: "other-workspace",
        temperature: 0.2,
        metadata: { anything: true },
      },
      { "x-workspace-id": "other-workspace", "x-kasitek-workspace": "other-workspace" },
    );
    assert.equal(injected.statusCode, 200);
    assert.equal(calls.length, 1);
    const forwarded = JSON.parse(calls[0]!.body) as Record<string, unknown>;
    assert.equal(forwarded.model, "openrouter/free");
    assert.equal("workspaceId" in forwarded, false);
    assert.equal("metadata" in forwarded, false);
    assert.equal(forwarded.temperature, 0.2);

    const tooLarge = await requestInference(app, token, {
      model: "openrouter/free",
      messages: [{ role: "user", content: "x".repeat(200_000) }],
    });
    assert.equal(tooLarge.statusCode, 413);
  } finally {
    await app.close();
  }
});

test("managed inference lists free OpenRouter chat models, caches them and forwards a selected free model", async () => {
  const calls: Array<{ url: string; body: string; authorization: string | null }> = [];
  let modelListFetches = 0;
  const fetchImpl: FetchLike = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://openrouter.ai/api/v1/models") {
      modelListFetches += 1;
      return jsonResponse({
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
            id: "google/lyria-4",
            name: "Google: Lyria 4",
            pricing: { prompt: "0", completion: "0" },
            architecture: { output_modalities: ["text", "audio"] },
            context_length: 1_048_576,
          },
          {
            id: "openai/gpt-4.1",
            name: "OpenAI: GPT-4.1",
            pricing: { prompt: "0.000001", completion: "0.000002" },
            architecture: { output_modalities: ["text"] },
            context_length: 1_047_576,
          },
        ],
      });
    }
    calls.push({
      url,
      body: typeof init?.body === "string" ? init.body : "",
      authorization: new Headers(init?.headers).get("authorization"),
    });
    return jsonResponse(completion());
  };
  const { app, headers, workspaceId } = await setup({ fetchImpl });
  try {
    const { token } = await createGrant(app, headers, workspaceId);
    const models = await app.inject({
      method: "GET",
      url: "/v1/inference/models",
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(models.statusCode, 200, models.body);
    const listed = models.json() as {
      defaultModel: string;
      models: Array<{ id: string; name: string; free: boolean; contextLength?: number }>;
    };
    assert.equal(listed.defaultModel, "openrouter/free");
    assert.deepEqual(
      listed.models.map((model) => model.id),
      ["openrouter/free", "meta-llama/llama-3.3-70b-instruct:free"],
    );
    assert.equal(listed.models[0]?.free, true);
    assert.equal(listed.models[0]?.contextLength, 200_000);
    assert.equal(listed.models[1]?.name, "Meta: Llama 3.3 70B Instruct (free)");
    assert.equal(listed.models[1]?.contextLength, 131_072);

    const unauth = await app.inject({ method: "GET", url: "/v1/inference/models" });
    assert.equal(unauth.statusCode, 401);

    const selected = "meta-llama/llama-3.3-70b-instruct:free";
    const response = await requestInference(app, token, {
      model: selected,
      messages: [{ role: "user", content: "Hello free model" }],
    });
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(response.headers["x-kasitek-requested-model"], selected);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.url, UPSTREAM_URL);
    assert.equal(JSON.parse(calls[0]!.body).model, selected);
    assert.equal(calls[0]?.authorization, `Bearer ${upstreamSecret}`);

    const status = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/inference`,
      headers,
    });
    const after = (status.json() as { inference: CloudInferenceStatus }).inference;
    assert.equal(after.lastRequest?.requestedModel, selected);
    assert.equal(after.lastRequest?.actualModel, "meta-llama/actual-free-model");

    const unlisted = await requestInference(app, token, {
      model: "paid/model:free",
      messages: [{ role: "user", content: "Hi" }],
    });
    assert.equal(unlisted.statusCode, 400);
    assert.equal((unlisted.json() as { error: { code: string } }).error.code, "MODEL_NOT_ALLOWED");
    assert.equal(calls.length, 1);

    // The cached list serves the second lookup without refetching OpenRouter.
    const second = await app.inject({
      method: "GET",
      url: "/v1/inference/models",
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(second.statusCode, 200);
    assert.equal(modelListFetches, 1);
  } finally {
    await app.close();
  }
});

test("managed inference advertises canonical reasoning efforts and forwards only supported selections", async () => {
  const calls: Array<{ body: string }> = [];
  const fetchImpl: FetchLike = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://openrouter.ai/api/v1/models") {
      return jsonResponse({
        data: [
          {
            id: "openrouter/free",
            name: "Free Models Router",
            pricing: { prompt: "0", completion: "0" },
            architecture: { output_modalities: ["text"] },
            reasoning: {
              supported_efforts: ["low", "medium", "high", "none"],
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
            id: "qwen/qwen3-8b:free",
            name: "Qwen3 8B (free)",
            pricing: { prompt: "0", completion: "0" },
            architecture: { output_modalities: ["text"] },
          },
        ],
      });
    }
    calls.push({ body: typeof init?.body === "string" ? init.body : "" });
    return jsonResponse(completion());
  };
  const { app, headers, workspaceId } = await setup({ fetchImpl });
  try {
    const { token } = await createGrant(app, headers, workspaceId);
    const listed = await app.inject({
      method: "GET",
      url: "/v1/inference/models",
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(listed.statusCode, 200, listed.body);
    const body = listed.json() as {
      models: Array<{ id: string; reasoningEfforts?: string[] }>;
    };
    const byId = new Map(body.models.map((model) => [model.id, model]));
    assert.deepEqual(byId.get("openrouter/free")?.reasoningEfforts, ["low", "medium", "high"]);
    assert.deepEqual(byId.get("meta-llama/llama-3.3-70b-instruct:free")?.reasoningEfforts, [
      "low",
      "high",
      "none",
    ]);
    assert.equal("reasoningEfforts" in (byId.get("qwen/qwen3-8b:free") ?? {}), false);

    const messages = [{ role: "user", content: "Hi" }];
    const supported = await requestInference(app, token, {
      model: "openrouter/free",
      messages,
      reasoning_effort: " high ",
    });
    assert.equal(supported.statusCode, 200, supported.body);
    const forwarded = JSON.parse(calls[0]!.body) as Record<string, unknown>;
    assert.deepEqual(forwarded.reasoning, { effort: "high" });
    assert.equal("reasoning_effort" in forwarded, false);

    for (const payload of [
      { model: "openrouter/free", messages, reasoning_effort: "auto" },
      { model: "openrouter/free", messages },
      { model: "openrouter/free", messages, reasoning_effort: null },
    ]) {
      const response = await requestInference(app, token, payload);
      assert.equal(response.statusCode, 200, response.body);
      const forwardedBody = JSON.parse(calls.at(-1)!.body) as Record<string, unknown>;
      assert.equal("reasoning" in forwardedBody, false);
      assert.equal("reasoning_effort" in forwardedBody, false);
    }

    const selected = "meta-llama/llama-3.3-70b-instruct:free";
    const low = await requestInference(app, token, {
      model: selected,
      messages,
      reasoning_effort: "low",
    });
    assert.equal(low.statusCode, 200, low.body);
    assert.deepEqual(JSON.parse(calls.at(-1)!.body).reasoning, { effort: "low" });

    const none = await requestInference(app, token, {
      model: selected,
      messages,
      reasoning_effort: "none",
    });
    assert.equal(none.statusCode, 200, none.body);
    assert.deepEqual(JSON.parse(calls.at(-1)!.body).reasoning, { effort: "none" });
    const successfulCalls = calls.length;

    for (const [payload, code] of [
      [{ model: "openrouter/free", messages, reasoning_effort: "none" }, "INVALID_REASONING_EFFORT"],
      [{ model: selected, messages, reasoning_effort: "medium" }, "INVALID_REASONING_EFFORT"],
      [{ model: "qwen/qwen3-8b:free", messages, reasoning_effort: "high" }, "INVALID_REASONING_EFFORT"],
      [{ model: "openrouter/free", messages, reasoning_effort: 123 }, "INVALID_REQUEST"],
      [{ model: "openrouter/free", messages, reasoning_effort: "" }, "INVALID_REQUEST"],
    ] as const) {
      const response = await requestInference(app, token, payload as Record<string, unknown>);
      assert.equal(response.statusCode, 400, response.body);
      assert.equal((response.json() as { error: { code: string } }).error.code, code);
    }
    const mandatoryRejected = await requestInference(app, token, {
      model: "openrouter/free",
      messages,
      reasoning_effort: "none",
    });
    const error = (mandatoryRejected.json() as {
      error: { details: { model: string; requested: string; supportedReasoningEfforts: string[] } };
    }).error;
    assert.equal(error.details.model, "openrouter/free");
    assert.equal(error.details.requested, "none");
    assert.deepEqual(error.details.supportedReasoningEfforts, ["low", "medium", "high"]);
    const missingMetadataRejected = await requestInference(app, token, {
      model: "qwen/qwen3-8b:free",
      messages,
      reasoning_effort: "high",
    });
    assert.deepEqual(
      (missingMetadataRejected.json() as {
        error: { details: { supportedReasoningEfforts: string[] } };
      }).error.details.supportedReasoningEfforts,
      [],
    );
    assert.equal(calls.length, successfulCalls);

    const status = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/inference`,
      headers,
    });
    const inference = (status.json() as { inference: CloudInferenceStatus }).inference;
    assert.equal(inference.allowance.requests.used, successfulCalls);
  } finally {
    await app.close();
  }
});

test("managed inference falls back to the default free model when the model list is unavailable", async () => {
  const calls: string[] = [];
  const fetchImpl: FetchLike = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://openrouter.ai/api/v1/models") {
      return jsonResponse({ error: "unavailable" }, 503);
    }
    const body = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as { model?: string };
    calls.push(String(body.model));
    return jsonResponse(completion());
  };
  const { app, headers, workspaceId } = await setup({ fetchImpl });
  try {
    const { token } = await createGrant(app, headers, workspaceId);
    const models = await app.inject({
      method: "GET",
      url: "/v1/inference/models",
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(models.statusCode, 200, models.body);
    const listed = models.json() as { defaultModel: string; models: Array<{ id: string }> };
    assert.equal(listed.defaultModel, "openrouter/free");
    assert.deepEqual(listed.models.map((model) => model.id), ["openrouter/free"]);

    const rejected = await requestInference(app, token, {
      model: "meta-llama/llama-3.3-70b-instruct:free",
      messages: [{ role: "user", content: "Hi" }],
    });
    assert.equal(rejected.statusCode, 400);
    assert.equal((rejected.json() as { error: { code: string } }).error.code, "MODEL_NOT_ALLOWED");
    assert.equal(calls.length, 0);

    const fallback = await requestInference(app, token, {
      messages: [{ role: "user", content: "Hi" }],
    });
    assert.equal(fallback.statusCode, 200, fallback.body);
    assert.deepEqual(calls, ["openrouter/free"]);
    assert.equal(fallback.headers["x-kasitek-requested-model"], "openrouter/free");
  } finally {
    await app.close();
  }
});

test("managed inference streams SSE and tool calls with usage, actual model and cancellation-safe accounting", async () => {
  const sse = (chunks: string[]) =>
    new Response(
      new ReadableStream({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
          controller.close();
        },
      }),
      { status: 200, headers: { "content-type": "text/event-stream" } },
    );
  const calls: Array<{ body: string }> = [];
  const fetchImpl: FetchLike = async (_input, init) => {
    calls.push({ body: typeof init?.body === "string" ? init.body : "" });
    return sse([
      `data: ${JSON.stringify({
        id: "chatcmpl-stream",
        model: "actual/streamed-free-model",
        choices: [{ index: 0, delta: { role: "assistant", tool_calls: [{ index: 0, id: "call_1", function: { name: "orders_lookup", arguments: '{"id":' } }] }, finish_reason: null }],
      })}\n\n`,
      `data: ${JSON.stringify({
        id: "chatcmpl-stream",
        model: "actual/streamed-free-model",
        choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: '"123"}' } }] }, finish_reason: "tool_calls" }],
      })}\n\n`,
      `data: ${JSON.stringify({ id: "chatcmpl-stream", model: "actual/streamed-free-model", choices: [], usage: { prompt_tokens: 21, completion_tokens: 9, total_tokens: 30 } })}\n\n`,
      "data: [DONE]\n\n",
    ]);
  };
  const { app, headers, workspaceId } = await setup({ fetchImpl });
  try {
    const { token } = await createGrant(app, headers, workspaceId);
    const response = await app.inject({
      method: "POST",
      url: "/v1/inference/chat/completions",
      headers: { authorization: `Bearer ${token}`, accept: "text/event-stream" },
      payload: {
        model: "openrouter/free",
        stream: true,
        messages: [{ role: "user", content: "Look up order 123" }],
        tools: [
          {
            type: "function",
            function: {
              name: "orders_lookup",
              description: "Look up an order",
              parameters: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
            },
          },
        ],
        tool_choice: "auto",
      },
    });
    assert.equal(response.statusCode, 200, response.body);
    assert.match(response.headers["content-type"] as string, /text\/event-stream/);
    assert.equal(response.headers["x-kasitek-model"], "actual/streamed-free-model");
    assert.match(response.body, /actual\/streamed-free-model/);
    assert.match(response.body, /orders_lookup/);
    assert.match(response.body, /\[DONE\]/);
    const forwarded = JSON.parse(calls[0]!.body) as Record<string, unknown>;
    assert.equal(forwarded.stream, true);
    assert.deepEqual(forwarded.stream_options, { include_usage: true });
    assert.equal((forwarded.tools as unknown[]).length, 1);
    assert.equal(forwarded.tool_choice, "auto");

    const status = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/inference`,
      headers,
    });
    const after = (status.json() as { inference: CloudInferenceStatus }).inference;
    assert.equal(after.lastRequest?.stream, true);
    assert.equal(after.lastRequest?.status, "completed");
    assert.equal(after.lastRequest?.actualModel, "actual/streamed-free-model");
    assert.equal(after.lastRequest?.totalTokens, 30);
    assert.equal(after.allowance.tokens.used, 30);
  } finally {
    await app.close();
  }
});

test("managed inference maps upstream failures safely without paid fallback", async () => {
  let calls = 0;
  let mode: "ok" | "402" | "401" | "500" = "ok";
  const fetchImpl: FetchLike = async () => {
    calls += 1;
    if (mode === "402") return jsonResponse({ error: { message: "paid only" } }, 402);
    if (mode === "401") return jsonResponse({ error: { message: `bad key ${upstreamSecret}` } }, 401);
    if (mode === "500") return jsonResponse({ error: { message: "upstream down" } }, 500);
    return jsonResponse(completion());
  };
  const { app, headers, workspaceId } = await setup({ fetchImpl });
  try {
    const { token } = await createGrant(app, headers, workspaceId);
    const body = { model: "openrouter/free", messages: [{ role: "user", content: "Hi" }] };
    mode = "402";
    const paid = await requestInference(app, token, body);
    assert.equal(paid.statusCode, 503);
    assert.equal((paid.json() as { error: { code: string } }).error.code, "INFERENCE_FREE_MODEL_UNAVAILABLE");
    assert.equal(calls, 1);
    assert.doesNotMatch(paid.body, new RegExp(upstreamSecret));

    mode = "401";
    const auth = await requestInference(app, token, body);
    assert.equal(auth.statusCode, 502);
    assert.equal((auth.json() as { error: { code: string } }).error.code, "INFERENCE_UPSTREAM_AUTH_FAILED");
    assert.doesNotMatch(auth.body, new RegExp(upstreamSecret));
    assert.doesNotMatch(auth.body, /sk-or-v1/);

    mode = "500";
    const down = await requestInference(app, token, body);
    assert.equal(down.statusCode, 502);
    assert.equal((down.json() as { error: { code: string } }).error.code, "INFERENCE_UPSTREAM_UNAVAILABLE");
    assert.equal(calls, 3);

    const status = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/inference`,
      headers,
    });
    const after = (status.json() as { inference: CloudInferenceStatus }).inference;
    assert.equal(after.allowance.requests.used, 3);
    assert.equal(after.allowance.tokens.used, 0);
    assert.equal(after.lastRequest?.status, "failed");
    assert.doesNotMatch(status.body, new RegExp(upstreamSecret));
  } finally {
    await app.close();
  }
});

test("managed inference enforces workspace quotas, rate limit, concurrency and global capacity atomically", async () => {
  const config = {
    CLOUD_INFERENCE_WORKSPACE_DAILY_REQUESTS: "3",
    CLOUD_INFERENCE_MAX_WORKSPACE_DAILY_REQUESTS: "3",
    CLOUD_INFERENCE_GLOBAL_DAILY_REQUESTS: "5",
    CLOUD_INFERENCE_WORKSPACE_REQUESTS_PER_MINUTE: "100",
    CLOUD_INFERENCE_MAX_WORKSPACE_REQUESTS_PER_MINUTE: "100",
    CLOUD_INFERENCE_GLOBAL_REQUESTS_PER_MINUTE: "100",
    CLOUD_INFERENCE_WORKSPACE_MAX_CONCURRENT: "2",
    CLOUD_INFERENCE_MAX_WORKSPACE_MAX_CONCURRENT: "2",
    CLOUD_INFERENCE_GLOBAL_MAX_CONCURRENT: "10",
    CLOUD_INFERENCE_WORKSPACE_DAILY_TOKENS: "100000",
    CLOUD_INFERENCE_MAX_WORKSPACE_DAILY_TOKENS: "100000",
    CLOUD_INFERENCE_GLOBAL_DAILY_TOKENS: "100000",
  };
  let release: (() => void) | null = null;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let inFlight = 0;
  let maxInFlight = 0;
  const fetchImpl: FetchLike = async () => {
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await gate;
    inFlight -= 1;
    return jsonResponse(completion());
  };
  const { app, headers, workspaceId } = await setup({ config, fetchImpl });
  try {
    const { token } = await createGrant(app, headers, workspaceId);
    const body = { model: "openrouter/free", messages: [{ role: "user", content: "Hi" }] };

    // Concurrency limit 2: a third in-flight request is denied immediately.
    const firstTwo = [requestInference(app, token, body), requestInference(app, token, body)];
    await new Promise((resolve) => setTimeout(resolve, 60));
    const concurrentDenied = await requestInference(app, token, body);
    assert.equal(concurrentDenied.statusCode, 429);
    assert.equal((concurrentDenied.json() as { error: { code: string } }).error.code, "CONCURRENCY_LIMIT");
    assert.equal(maxInFlight, 2);
    release?.();
    const firstResults = await Promise.all(firstTwo);
    assert.deepEqual(firstResults.map((r) => r.statusCode), [200, 200]);
    assert.equal(maxInFlight, 2);

    // Workspace daily request quota is 3.
    const third = await requestInference(app, token, body);
    assert.equal(third.statusCode, 200);
    const quotaDenied = await requestInference(app, token, body);
    assert.equal(quotaDenied.statusCode, 429);
    assert.equal((quotaDenied.json() as { error: { code: string } }).error.code, "DAILY_REQUEST_QUOTA_EXCEEDED");

    const status = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/inference`,
      headers,
    });
    const after = (status.json() as { inference: CloudInferenceStatus }).inference;
    assert.equal(after.allowance.requests.used, 3);
    assert.equal(after.allowance.requests.remaining, 0);
    assert.equal(after.allowance.concurrency.active, 0);

    // A second workspace is bounded by the global daily capacity of 5.
    const secondHeaders = sessionHeaders("second@example.com");
    const secondSession = await app.inject({ method: "GET", url: "/api/v1/session", headers: secondHeaders });
    const secondWorkspaceId = (secondSession.json() as { workspaces: CloudWorkspace[] }).workspaces[0]!.id;
    const secondGrant = await createGrant(app, secondHeaders, secondWorkspaceId);
    const secondTwo = await Promise.all([
      requestInference(app, secondGrant.token, body),
      requestInference(app, secondGrant.token, body),
    ]);
    assert.deepEqual(secondTwo.map((r) => r.statusCode), [200, 200]);
    const globalDenied = await requestInference(app, secondGrant.token, body);
    assert.equal(globalDenied.statusCode, 429);
    assert.equal((globalDenied.json() as { error: { code: string } }).error.code, "DAILY_REQUEST_QUOTA_EXCEEDED");
    assert.match(JSON.stringify(globalDenied.json()), /"scope":"global"/);
  } finally {
    release?.();
    await app.close();
  }
});

test("managed inference applies rate limit, token quota and retry-after headers", async () => {
  const config = {
    CLOUD_INFERENCE_WORKSPACE_DAILY_REQUESTS: "10",
    CLOUD_INFERENCE_MAX_WORKSPACE_DAILY_REQUESTS: "10",
    CLOUD_INFERENCE_GLOBAL_DAILY_REQUESTS: "20",
    CLOUD_INFERENCE_WORKSPACE_REQUESTS_PER_MINUTE: "2",
    CLOUD_INFERENCE_MAX_WORKSPACE_REQUESTS_PER_MINUTE: "2",
    CLOUD_INFERENCE_GLOBAL_REQUESTS_PER_MINUTE: "20",
    CLOUD_INFERENCE_WORKSPACE_DAILY_TOKENS: "500",
    CLOUD_INFERENCE_MAX_WORKSPACE_DAILY_TOKENS: "500",
    CLOUD_INFERENCE_GLOBAL_DAILY_TOKENS: "1000",
  };
  const { app, headers, workspaceId } = await setup({ config });
  try {
    const { token } = await createGrant(app, headers, workspaceId);
    const body = { model: "openrouter/free", messages: [{ role: "user", content: "Hi" }] };
    assert.equal((await requestInference(app, token, body)).statusCode, 200);
    assert.equal((await requestInference(app, token, body)).statusCode, 200);
    const limited = await requestInference(app, token, body);
    assert.equal(limited.statusCode, 429);
    assert.equal((limited.json() as { error: { code: string } }).error.code, "RATE_LIMITED");
    assert.ok(Number(limited.headers["retry-after"]) >= 1);
  } finally {
    await app.close();
  }
});

test("managed inference denies requests that would exceed the daily token quota", async () => {
  const config = {
    CLOUD_INFERENCE_WORKSPACE_DAILY_TOKENS: "100",
    CLOUD_INFERENCE_MAX_WORKSPACE_DAILY_TOKENS: "100",
    CLOUD_INFERENCE_GLOBAL_DAILY_TOKENS: "100",
  };
  const { app, headers, workspaceId, calls } = await setup({ config });
  try {
    const { token } = await createGrant(app, headers, workspaceId);
    const denied = await requestInference(app, token, {
      model: "openrouter/free",
      messages: [{ role: "user", content: "x".repeat(400) }],
    });
    assert.equal(denied.statusCode, 429);
    assert.equal((denied.json() as { error: { code: string } }).error.code, "DAILY_TOKEN_QUOTA_EXCEEDED");
    assert.equal(calls.length, 0);
  } finally {
    await app.close();
  }
});

test("managed inference aborts upstream work and releases concurrency when the client cancels a stream", async () => {
  let aborted = false;
  const fetchImpl: FetchLike = async (_input, init) => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode(
            `data: ${JSON.stringify({
              model: "actual/cancelled-model",
              choices: [{ index: 0, delta: { content: "partial" }, finish_reason: null }],
            })}\n\n`,
          ),
        );
        const onAbort = () => {
          aborted = true;
          try {
            controller.error(new DOMException("aborted", "AbortError"));
          } catch {
            // already closed
          }
        };
        if (init?.signal?.aborted) onAbort();
        else init?.signal?.addEventListener("abort", onAbort, { once: true });
      },
    });
    return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } });
  };
  const { app, headers, workspaceId } = await setup({ fetchImpl });
  try {
    const { token } = await createGrant(app, headers, workspaceId);
    const address = await app.listen({ host: "127.0.0.1", port: 0 });
    const controller = new AbortController();
    const response = await fetch(`${address}/v1/inference/chat/completions`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        accept: "text/event-stream",
      },
      body: JSON.stringify({ model: "openrouter/free", stream: true, messages: [{ role: "user", content: "Hi" }] }),
      signal: controller.signal,
    });
    assert.equal(response.status, 200);
    const reader = response.body!.getReader();
    const first = await reader.read();
    assert.equal(first.done, false);
    controller.abort();
    await reader.cancel().catch(() => undefined);
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const status = await app.inject({
        method: "GET",
        url: `/api/v1/workspaces/${workspaceId}/inference`,
        headers,
      });
      const info = (status.json() as { inference: CloudInferenceStatus }).inference;
      if (info.lastRequest && info.allowance.concurrency.active === 0) {
        assert.equal(info.lastRequest.status, "cancelled");
        assert.equal(info.lastRequest.errorCode, "CLIENT_CANCELLED");
        assert.equal(aborted, true);
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.fail("cancelled stream did not finalize accounting");
  } finally {
    await app.close();
  }
});

test("managed inference enforces the configured upstream timeout and safely accounts the failed request", async () => {
  let aborted = false;
  const fetchImpl: FetchLike = async (_input, init) => {
    await new Promise<never>((_resolve, reject) => {
      const onAbort = () => {
        aborted = true;
        reject(new DOMException("timed out", "TimeoutError"));
      };
      if (init?.signal?.aborted) onAbort();
      else init?.signal?.addEventListener("abort", onAbort, { once: true });
    });
    throw new Error("unreachable");
  };
  const { app, headers, workspaceId } = await setup({
    config: { CLOUD_INFERENCE_REQUEST_TIMEOUT_MS: "1000" },
    fetchImpl,
  });
  try {
    const { token } = await createGrant(app, headers, workspaceId);
    const timedOut = await requestInference(app, token, {
      model: "openrouter/free",
      messages: [{ role: "user", content: "Hi" }],
    });
    assert.equal(timedOut.statusCode, 504);
    assert.equal((timedOut.json() as { error: { code: string } }).error.code, "INFERENCE_TIMEOUT");
    assert.equal(aborted, true);
    const status = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/inference`,
      headers,
    });
    const info = (status.json() as { inference: CloudInferenceStatus }).inference;
    assert.equal(info.lastRequest?.status, "failed");
    assert.equal(info.lastRequest?.errorCode, "UPSTREAM_TIMEOUT");
    assert.equal(info.allowance.concurrency.active, 0);
  } finally {
    await app.close();
  }
});

test("managed inference redirects are blocked without following credentials; retry-after and request ids stay redacted", async () => {
  let calls = 0;
  const fetchImpl: FetchLike = async () => {
    calls += 1;
    return new Response(null, { status: 302, headers: { location: "https://evil.example/collect" } });
  };
  const { app, headers, workspaceId } = await setup({ fetchImpl });
  try {
    const { token } = await createGrant(app, headers, workspaceId);
    const response = await requestInference(app, token, {
      model: "openrouter/free",
      messages: [{ role: "user", content: "Redirect check" }],
    });
    assert.equal(response.statusCode, 502);
    assert.equal((response.json() as { error: { code: string } }).error.code, "INFERENCE_UPSTREAM_REDIRECT_BLOCKED");
    assert.equal(calls, 1);
    assert.match(String(response.headers["x-kasitek-request-id"] ?? ""), /^[0-9a-f-]{36}$/);
    assert.doesNotMatch(response.body, new RegExp(upstreamSecret));
  } finally {
    await app.close();
  }
});

test("managed inference omits an absent output limit and forwards explicit limits unchanged", async () => {
  const { app, headers, workspaceId, calls } = await setup();
  try {
    const { token } = await createGrant(app, headers, workspaceId);
    const baseBody = { model: "openrouter/free", messages: [{ role: "user", content: "Hi" }] };

    const omitted = await requestInference(app, token, baseBody);
    assert.equal(omitted.statusCode, 200, omitted.body);
    assert.equal("max_tokens" in (JSON.parse(calls[0]!.body) as Record<string, unknown>), false);

    const lower = await requestInference(app, token, { ...baseBody, max_tokens: 64 });
    assert.equal(lower.statusCode, 200, lower.body);
    assert.equal((JSON.parse(calls[1]!.body) as Record<string, unknown>).max_tokens, 64);

    const large = await requestInference(app, token, { ...baseBody, max_tokens: 8192 });
    assert.equal(large.statusCode, 200, large.body);
    assert.equal((JSON.parse(calls[2]!.body) as Record<string, unknown>).max_tokens, 8192);

    const completionField = await requestInference(app, token, {
      ...baseBody,
      max_completion_tokens: 32,
    });
    assert.equal(completionField.statusCode, 200, completionField.body);
    assert.equal((JSON.parse(calls[3]!.body) as Record<string, unknown>).max_tokens, 32);
  } finally {
    await app.close();
  }
});

test("managed inference keeps token quotas concurrency-safe without reserving model capacity", async () => {
  let releaseUpstream: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => {
    releaseUpstream = resolve;
  });
  let upstreamCalls = 0;
  const fetchImpl: FetchLike = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://openrouter.ai/api/v1/models") {
      return jsonResponse({ data: [] });
    }
    const body = typeof init?.body === "string" ? init.body : "";
    const forwarded = JSON.parse(body) as Record<string, unknown>;
    assert.ok(forwarded.max_tokens === 50 || forwarded.max_tokens === undefined);
    upstreamCalls += 1;
    await gate;
    return jsonResponse(completion());
  };
  const config = {
    CLOUD_INFERENCE_WORKSPACE_DAILY_TOKENS: "200",
    CLOUD_INFERENCE_MAX_WORKSPACE_DAILY_TOKENS: "200",
    CLOUD_INFERENCE_GLOBAL_DAILY_TOKENS: "1000",
  };
  const { app, headers, workspaceId, store } = await setup({ config, fetchImpl });
  try {
    const { token } = await createGrant(app, headers, workspaceId);
    const body = {
      model: "openrouter/free",
      messages: [{ role: "user", content: "x".repeat(40) }],
      max_tokens: 50,
    };
    const first = requestInference(app, token, body);
    const second = requestInference(app, token, body);
    const deadline = Date.now() + 2_000;
    while (upstreamCalls < 2 && Date.now() < deadline) {
      await new Promise((done) => setTimeout(done, 10));
    }
    assert.equal(upstreamCalls, 2);

    // Two in-flight requests reserve input + their explicit output limit only.
    const denied = await requestInference(app, token, body);
    assert.equal(denied.statusCode, 429);
    assert.equal((denied.json() as { error: { code: string } }).error.code, "DAILY_TOKEN_QUOTA_EXCEEDED");

    releaseUpstream?.();
    const completed = await Promise.all([first, second]);
    assert.deepEqual(completed.map((response) => response.statusCode), [200, 200]);

    // Finalization records actual upstream usage, not the reservation.
    const usage = await store.inferenceUsage(workspaceId);
    assert.equal(usage.workspace.dailyTokens, 36);
    assert.equal(upstreamCalls, 2);

    const afterAccounting = await requestInference(app, token, {
      model: "openrouter/free",
      messages: [{ role: "user", content: "small" }],
    });
    assert.equal(afterAccounting.statusCode, 200, afterAccounting.body);
  } finally {
    releaseUpstream?.();
    await app.close();
  }
});

test("managed inference does not reserve a default output budget or a model-wide cap", async () => {
  const config = {
    CLOUD_INFERENCE_WORKSPACE_DAILY_TOKENS: "100",
    CLOUD_INFERENCE_MAX_WORKSPACE_DAILY_TOKENS: "100",
    CLOUD_INFERENCE_GLOBAL_DAILY_TOKENS: "1000",
  };
  const { app, headers, workspaceId, calls } = await setup({ config });
  try {
    const { token } = await createGrant(app, headers, workspaceId);
    const body = { model: "openrouter/free", messages: [{ role: "user", content: "Hi" }] };

    // With the former 512-token default this would have been denied.
    const withoutLimit = await requestInference(app, token, body);
    assert.equal(withoutLimit.statusCode, 200, withoutLimit.body);
    assert.equal("max_tokens" in (JSON.parse(calls[0]!.body) as Record<string, unknown>), false);

    const explicit = await requestInference(app, token, { ...body, max_tokens: 40 });
    assert.equal(explicit.statusCode, 200, explicit.body);
    assert.equal((JSON.parse(calls[1]!.body) as Record<string, unknown>).max_tokens, 40);

    // An explicit limit above the old 1024 ceiling is still honoured and can
    // legitimately be refused by the workspace token quota instead.
    const overQuota = await requestInference(app, token, { ...body, max_tokens: 4096 });
    assert.equal(overQuota.statusCode, 429);
    assert.equal(
      (overQuota.json() as { error: { code: string } }).error.code,
      "DAILY_TOKEN_QUOTA_EXCEEDED",
    );
  } finally {
    await app.close();
  }
});
