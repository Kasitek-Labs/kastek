import test from "node:test";
import assert from "node:assert/strict";
import { listModelProviderPresets } from "@kasitek/runtime";
import {
  PROVIDER_CATALOGUE_FAILURE_TTL_MS,
  ProviderCatalogueService,
  parseModelsDevCatalogue,
} from "../src/workflows/provider-catalogue.js";
import { as, createTestApp, session } from "./helpers.js";

const MODELS_DEV_FIXTURE = {
  openai: {
    id: "openai",
    name: "OpenAI",
    models: {
      "gpt-4o-mini": {
        id: "gpt-4o-mini",
        name: "GPT-4o mini",
        tool_call: true,
        limit: { context: 128000, output: 16384 },
      },
      "gpt-4o": {
        id: "gpt-4o",
        name: "GPT-4o",
        tool_call: true,
        limit: { context: 128000, output: 16384 },
      },
      "bad-entry": {
        id: "   ",
        name: "Invalid id",
      },
    },
  },
  openrouter: {
    id: "openrouter",
    models: {
      "openai/gpt-4o-mini": {
        id: "openai/gpt-4o-mini",
        name: "OpenAI: GPT-4o mini",
        tool_call: true,
        limit: { context: 128000, output: 16384 },
      },
    },
  },
  anthropic: {
    id: "anthropic",
    models: {
      "claude-sonnet-4-5": {
        id: "claude-sonnet-4-5",
        name: "Claude Sonnet 4.5",
        tool_call: true,
        limit: { context: 200000, output: 8192 },
      },
    },
  },
  "not-a-mapped-provider": {
    id: "not-a-mapped-provider",
    models: {
      "should-not-appear": { id: "should-not-appear", name: "Ignored" },
    },
  },
};

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
    ...init,
  });
}

test("catalogue routes expose runtime providers and provider-specific models with caching", async () => {
  let fetchCount = 0;
  const fetchImpl = (async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://models.dev/api.json") {
      fetchCount += 1;
      return jsonResponse(MODELS_DEV_FIXTURE);
    }
    return jsonResponse({}, { status: 404 });
  }) as typeof fetch;

  const { app } = await createTestApp({}, { fetchImpl });
  const { workspaceId } = await session(app, "catalogue-owner@example.com");
  const headers = as("catalogue-owner@example.com");
  const base = `/api/workspaces/${workspaceId}/provider-catalogue`;

  const listed = await app.inject({ method: "GET", url: base, headers });
  assert.equal(listed.statusCode, 200);
  const body = listed.json();
  const runtimeIds = listModelProviderPresets().map((preset) => preset.id);
  assert.deepEqual(body.providers.map((provider: any) => provider.id), runtimeIds);
  const byId = new Map<string, any>(body.providers.map((provider: any) => [provider.id, provider]));
  assert.equal(byId.get("openai").modelsAvailable, true);
  assert.equal(byId.get("openai").protocol, "openai-chat");
  assert.equal(byId.get("openai-responses").modelsAvailable, true);
  assert.equal(byId.get("openrouter").modelsAvailable, true);
  assert.equal(byId.get("anthropic").modelsAvailable, true);
  // Unmapped providers stay explicit unavailable instead of borrowing models.
  assert.equal(byId.get("ollama").modelsAvailable, false);
  assert.equal(byId.get("vllm").modelsAvailable, false);
  assert.equal(byId.get("hyperbolic").modelsAvailable, false);
  assert.equal(byId.get("azure-openai").modelsAvailable, false);
  assert.equal(byId.get("groq").modelsAvailable, false);
  assert.equal(body.source, "models.dev");
  assert.match(body.updatedAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(body.error, undefined);
  assert.equal(fetchCount, 1);

  const openai = await app.inject({ method: "GET", url: `${base}/openai/models`, headers });
  assert.equal(openai.statusCode, 200);
  const openaiBody = openai.json();
  assert.equal(openaiBody.provider, "openai");
  assert.equal(openaiBody.source, "models.dev");
  assert.match(openaiBody.updatedAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.deepEqual(openaiBody.models, [
    { id: "gpt-4o", name: "GPT-4o", contextLength: 128000, maxOutputTokens: 16384, supportsTools: true },
    { id: "gpt-4o-mini", name: "GPT-4o mini", contextLength: 128000, maxOutputTokens: 16384, supportsTools: true },
  ]);

  const openrouter = await app.inject({ method: "GET", url: `${base}/openrouter/models`, headers });
  assert.equal(openrouter.statusCode, 200);
  assert.deepEqual(openrouter.json().models.map((model: any) => model.id), ["openai/gpt-4o-mini"]);
  // The namespaced OpenRouter slug must not leak into the first-party OpenAI list.
  assert.equal(openaiBody.models.some((model: any) => model.id === "openai/gpt-4o-mini"), false);

  // Runtime protocol variants use the same provider-specific catalogue.
  const responses = await app.inject({ method: "GET", url: `${base}/openai-responses/models`, headers });
  assert.equal(responses.statusCode, 200);
  assert.deepEqual(responses.json().models.map((model: any) => model.id), ["gpt-4o", "gpt-4o-mini"]);

  // Cached catalogue is reused across list and models requests.
  assert.equal(fetchCount, 1);

  const unmapped = await app.inject({ method: "GET", url: `${base}/ollama/models`, headers });
  assert.equal(unmapped.statusCode, 200);
  assert.deepEqual(unmapped.json().models, []);
  assert.equal(unmapped.json().error.code, "MODELS_UNAVAILABLE");

  const unknown = await app.inject({ method: "GET", url: `${base}/not-a-provider/models`, headers });
  assert.equal(unknown.statusCode, 404);

  // Current connected provider defaults remain unchanged.
  const presets = await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/connections/provider-presets`, headers });
  assert.equal(presets.statusCode, 200);
  assert.deepEqual(presets.json().presets.map((preset: any) => preset.id), [
    "openai",
    "openrouter",
    "anthropic",
    "openai-compatible",
    "local",
  ]);
  await app.close();
});

test("catalogue routes require workspace read authorization", async () => {
  const fetchImpl = (async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://models.dev/api.json") return jsonResponse(MODELS_DEV_FIXTURE);
    return jsonResponse({}, { status: 404 });
  }) as typeof fetch;
  const { app } = await createTestApp({}, { fetchImpl });
  const { workspaceId } = await session(app, "owner-auth@example.com");
  const base = `/api/workspaces/${workspaceId}/provider-catalogue`;

  const unauthenticated = await app.inject({ method: "GET", url: base });
  assert.equal(unauthenticated.statusCode, 401);
  const unauthenticatedModels = await app.inject({ method: "GET", url: `${base}/openai/models` });
  assert.equal(unauthenticatedModels.statusCode, 401);

  const outsider = await app.inject({ method: "GET", url: base, headers: as("outsider@example.com") });
  assert.equal(outsider.statusCode, 404);

  const invite = await app.inject({
    method: "POST",
    url: `/api/workspaces/${workspaceId}/invitations`,
    headers: as("owner-auth@example.com"),
    payload: { email: "viewer@example.com", role: "viewer" },
  });
  assert.equal(invite.statusCode, 201);
  const viewerSession = await session(app, "viewer@example.com", "Viewer");
  const accepted = await app.inject({
    method: "POST",
    url: "/api/invitations/accept",
    headers: as("viewer@example.com", "Viewer"),
    payload: { token: invite.json().token },
  });
  assert.equal(accepted.statusCode, 200);
  void viewerSession;

  const viewerList = await app.inject({ method: "GET", url: base, headers: as("viewer@example.com", "Viewer") });
  assert.equal(viewerList.statusCode, 200);
  const viewerModels = await app.inject({ method: "GET", url: `${base}/openai/models`, headers: as("viewer@example.com", "Viewer") });
  assert.equal(viewerModels.statusCode, 200);
  assert.equal(viewerModels.json().provider, "openai");
  await app.close();
});

test("catalogue routes expose explicit failure state and cache failures", async () => {
  let fetchCount = 0;
  const fetchImpl = (async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://models.dev/api.json") {
      fetchCount += 1;
      throw new Error("upstream offline");
    }
    return jsonResponse({}, { status: 404 });
  }) as typeof fetch;

  const { app } = await createTestApp({}, { fetchImpl });
  const { workspaceId } = await session(app, "catalogue-failure@example.com");
  const headers = as("catalogue-failure@example.com");
  const base = `/api/workspaces/${workspaceId}/provider-catalogue`;

  const listed = await app.inject({ method: "GET", url: base, headers });
  assert.equal(listed.statusCode, 200);
  const body = listed.json();
  assert.ok(body.providers.length > 0);
  assert.ok(body.providers.every((provider: any) => provider.modelsAvailable === false));
  assert.equal(body.source, "models.dev");
  assert.equal(body.updatedAt, undefined);
  assert.equal(body.error.code, "CATALOGUE_UNAVAILABLE");
  assert.match(body.error.message, /could not be reached/);
  assert.equal(fetchCount, 1);

  const models = await app.inject({ method: "GET", url: `${base}/openai/models`, headers });
  assert.equal(models.statusCode, 200);
  assert.deepEqual(models.json().models, []);
  assert.equal(models.json().source, "models.dev");
  assert.equal(models.json().error.code, "CATALOGUE_UNAVAILABLE");
  // Failure state is cached for the bounded retry window.
  assert.equal(fetchCount, 1);
  await app.close();
});

test("catalogue service parses only mapped provider entries and sanitized fields", () => {
  const parsed = parseModelsDevCatalogue(
    {
      ...MODELS_DEV_FIXTURE,
      openai: {
        models: {
          "gpt-4o": {
            id: "gpt-4o",
            name: "GPT-4o",
            tool_call: false,
            limit: { context: 128000, output: 0 },
          },
          "missing-id": { name: "No id" },
          "too-large": { id: "x".repeat(400), name: "Too long" },
        },
      },
    },
    "2026-01-01T00:00:00.000Z",
  );
  assert.deepEqual([...parsed.providers.keys()].sort(), ["anthropic", "openai", "openrouter"]);
  const openai = parsed.providers.get("openai")!;
  assert.deepEqual(openai.map((model) => model.id), ["gpt-4o", "missing-id"]);
  assert.deepEqual(openai[0], {
    id: "gpt-4o",
    name: "GPT-4o",
    contextLength: 128000,
    supportsTools: false,
  });
  assert.equal(parsed.providers.has("not-a-mapped-provider"), false);

  assert.throws(() => parseModelsDevCatalogue({}, "2026-01-01T00:00:00.000Z"), /no supported provider entries/);
  assert.throws(() => parseModelsDevCatalogue([], "2026-01-01T00:00:00.000Z"), /JSON object/);
});

test("catalogue service bounds response size, timeouts and retains stale data on refresh failure", async () => {
  let now = 1_000_000;
  let mode: "ok" | "fail" | "oversize" | "bad-json" = "ok";
  let fetchCount = 0;
  const fetchImpl = (async () => {
    fetchCount += 1;
    if (mode === "fail") throw new Error("offline");
    if (mode === "oversize") {
      return new Response(JSON.stringify({ ...MODELS_DEV_FIXTURE, padding: "x".repeat(6000) }), { status: 200 });
    }
    if (mode === "bad-json") return new Response("not json", { status: 200 });
    return jsonResponse(MODELS_DEV_FIXTURE);
  }) as typeof fetch;

  const service = new ProviderCatalogueService({
    fetchImpl,
    now: () => now,
    maxBytes: 900,
    successTtlMs: 1000,
    failureTtlMs: 500,
  });

  mode = "oversize";
  const oversize = await service.getProviderModels("openai");
  assert.equal(oversize?.models.length, 0);
  assert.equal(oversize?.error?.code, "CATALOGUE_UNAVAILABLE");
  assert.match(oversize?.error?.message ?? "", /exceeded 900 bytes/);
  assert.equal(fetchCount, 1);

  // Failure cached until the retry window elapses.
  await service.getProviderModels("openai");
  assert.equal(fetchCount, 1);
  now += 501;
  mode = "bad-json";
  const badJson = await service.getProviderModels("openai");
  assert.match(badJson?.error?.message ?? "", /invalid JSON/);
  assert.equal(fetchCount, 2);

  // Successful load, then expiry and upstream failure keeps the last snapshot.
  now += 501;
  mode = "ok";
  const loaded = await service.getProviderModels("openai");
  assert.equal(loaded?.models.length, 2);
  assert.equal(loaded?.error, undefined);
  const firstUpdatedAt = loaded?.updatedAt;
  assert.ok(firstUpdatedAt);
  assert.equal(fetchCount, 3);

  // Still fresh: no new fetch.
  now += 500;
  const fresh = await service.getProviderModels("openai");
  assert.equal(fresh?.models.length, 2);
  assert.equal(fresh?.error, undefined);
  assert.equal(fetchCount, 3);

  // Expired and refresh fails: stale models remain visible with an explicit error.
  now += 1000;
  mode = "fail";
  const stale = await service.getProviderModels("openai");
  assert.equal(stale?.models.length, 2);
  assert.equal(stale?.updatedAt, firstUpdatedAt);
  assert.equal(stale?.error?.code, "CATALOGUE_UNAVAILABLE");
  assert.equal(fetchCount, 4);

  // Stale + cached failure avoids amplifying upstream calls.
  const staleCached = await service.getProviderModels("openai");
  assert.equal(staleCached?.models.length, 2);
  assert.equal(staleCached?.error?.code, "CATALOGUE_UNAVAILABLE");
  assert.equal(fetchCount, 4);
  assert.ok(PROVIDER_CATALOGUE_FAILURE_TTL_MS > 0);

  const hanging = new ProviderCatalogueService({
    fetchImpl: ((_url: string | URL | Request, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      })) as typeof fetch,
    timeoutMs: 20,
  });
  const timedOut = await hanging.getProviderModels("openai");
  assert.equal(timedOut?.models.length, 0);
  assert.equal(timedOut?.error?.code, "CATALOGUE_UNAVAILABLE");
  assert.match(timedOut?.error?.message ?? "", /timed out/);
});
