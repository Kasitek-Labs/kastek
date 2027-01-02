import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  CloudBillingOverview,
  CloudInferenceModelSummary,
  CloudInferenceStatus,
  CloudWorkspace,
} from "@kasitek-labs/contracts";
import { buildCloudApp } from "../src/app.js";
import { MemoryCloudStore } from "../src/store/memory.js";
import type { FetchLike } from "../src/hosts/verify.js";
import { BillingRequestError } from "../src/billing/client.js";
import { TEST_ISSUER, sessionHeaders, testAccount, testConfig } from "./helpers.js";
import {
  FakeBillingClient,
  FREE_PLAN,
  PAID_PLAN,
  SAMPLE_PACKS,
  type FakeTenantConfig,
} from "./fake-billing.js";

const FREE_KEY = "sk-or-v1-free-test";
const PAID_KEY = "sk-or-v1-paid-test";
const EVALUATION_MODEL = "deepseek/deepseek-v4.1-flash-1214";
const PAID_MODEL = "openai/gpt-6-luna-pro";
const UPSTREAM_URL = "https://openrouter.ai/api/v1/chat/completions";
const ORIGIN = "http://localhost:3000";

const CATALOG = {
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
      id: EVALUATION_MODEL,
      name: "DeepSeek: DeepSeek V4.1 Flash 1214",
      pricing: { prompt: "0.00000002", completion: "0.0000001" },
      architecture: { output_modalities: ["text"] },
      context_length: 1_048_576,
      reasoning: { supported_efforts: ["low", "high"], mandatory: false },
    },
    {
      id: PAID_MODEL,
      name: "OpenAI: GPT-6 Luna Pro",
      pricing: { prompt: "0.0000001", completion: "0.0000005" },
      architecture: { output_modalities: ["text"] },
      context_length: 1_050_000,
    },
  ],
};

const SAMPLE_INVOICE = {
  id: "inv_seed",
  invoiceNumber: "KS-2026-000001",
  status: "paid" as const,
  currency: "ZAR",
  subtotalMinor: "49900",
  taxMinor: "0",
  totalMinor: "49900",
  taxRateBps: 0,
  taxInclusive: false,
  periodStart: "2026-01-01T00:00:00.000Z",
  periodEnd: "2026-02-01T00:00:00.000Z",
  issuedAt: "2026-01-01T00:00:00.000Z",
  paidAt: "2026-01-01T00:00:00.000Z",
  lines: [],
};

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

interface RecordedCall {
  url: string;
  method: string | undefined;
  authorization: string | null;
  body: string;
}

type ChatMode = "json" | "fail" | "sse" | "timeout";
type SearchMode = "success" | "error" | "redirect";

function createUpstream() {
  const calls: RecordedCall[] = [];
  const searchCalls: RecordedCall[] = [];
  let chatMode: ChatMode = "json";
  let searchMode: SearchMode = "success";
  const fetchImpl: FetchLike = async (input, init) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    if (url === "https://openrouter.ai/api/v1/models") return jsonResponse(CATALOG);
    const headers = new Headers(init?.headers);
    const recorded: RecordedCall = {
      url,
      method: init?.method,
      authorization: headers.get("authorization"),
      body: typeof init?.body === "string" ? init.body : "",
    };
    if (url.startsWith("https://api.tavily.com/")) {
      searchCalls.push(recorded);
      if (searchMode === "error") return jsonResponse({ error: "down" }, 503);
      if (searchMode === "redirect")
        return new Response(null, {
          status: 302,
          headers: { location: "https://evil.test/redirect" },
        });
      return jsonResponse({
        results: [
          {
            title: "Linear docs",
            url: "https://docs.example.com/linear",
            content: "Linear docs snippet",
            score: 0.91,
            published_date: "2026-01-02T00:00:00Z",
          },
          { title: "Other site", url: "https://evil.test/linear", content: "filtered" },
        ],
      });
    }
    calls.push(recorded);
    if (chatMode === "fail") return jsonResponse({ error: { message: "failed" } }, 500);
    if (chatMode === "timeout") {
      return await new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    }
    if (chatMode === "sse") {
      const body = [
        `data: ${JSON.stringify({ model: "actual-stream-model", choices: [{ index: 0, delta: { content: "Hello " } }] })}\n\n`,
        `data: ${JSON.stringify({ model: "actual-stream-model", choices: [{ index: 0, delta: { content: "world" } }] })}\n\n`,
        `data: ${JSON.stringify({ model: "actual-stream-model", choices: [], usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30, cost: 0.00001 } })}\n\n`,
        "data: [DONE]\n\n",
      ].join("");
      return new Response(body, {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    }
    return jsonResponse({
      id: "chatcmpl-test",
      object: "chat.completion",
      model: "actual-billed-model",
      choices: [
        { index: 0, message: { role: "assistant", content: "Hello" }, finish_reason: "stop" },
      ],
      usage: {
        prompt_tokens: 10,
        completion_tokens: 20,
        total_tokens: 30,
        cost: 0.000003,
      },
    });
  };
  return {
    fetchImpl,
    calls,
    searchCalls,
    setChatMode: (mode: ChatMode) => {
      chatMode = mode;
    },
    setSearchMode: (mode: SearchMode) => {
      searchMode = mode;
    },
  };
}

async function setup(options: {
  tenant?: FakeTenantConfig;
  configOverrides?: Record<string, string>;
  billing?: FakeBillingClient | null;
} = {}) {
  const store = new MemoryCloudStore();
  const fake = options.billing ?? new FakeBillingClient();
  if (options.tenant) fake.defaults = { ...fake.defaults, ...options.tenant };
  const upstream = createUpstream();
  const app = await buildCloudApp({
    config: testConfig({
      CLOUD_OPENROUTER_API_KEY: FREE_KEY,
      CLOUD_INFERENCE_PAID_OPENROUTER_API_KEY: PAID_KEY,
      CLOUD_INFERENCE_FREE_CREDIT_MODELS: JSON.stringify([EVALUATION_MODEL]),
      CLOUD_INFERENCE_PAID_MODELS: JSON.stringify([PAID_MODEL]),
      CLOUD_INFERENCE_MARKUP_BPS: "1500",
      CLOUD_PUBLIC_URL: "http://127.0.0.1:4160",
      CLOUD_FRONTEND_URL: ORIGIN,
      CLOUD_SEARCH_PROVIDER: "tavily",
      CLOUD_SEARCH_API_KEY: "tvly-test",
      CLOUD_SEARCH_BASE_COST_MICRO_USD: "5000",
      CLOUD_BILLING_SERVICE_URL: "http://127.0.0.1:4510",
      CLOUD_BILLING_SERVICE_SECRET: "b".repeat(64),
      CLOUD_BILLING_SNAPSHOT_SECRET: "c".repeat(64),
      ...options.configOverrides,
    }),
    store,
    fetchImpl: upstream.fetchImpl,
    billingClient: options.billing === undefined ? fake : options.billing,
  });
  const headers = {
    ...sessionHeaders("owner@example.com", "Owner"),
    origin: ORIGIN,
  };
  const session = await app.inject({ method: "GET", url: "/api/v1/session", headers });
  assert.equal(session.statusCode, 200, session.body);
  const workspaceId = (session.json() as { workspaces: CloudWorkspace[] }).workspaces[0]!.id;
  const created = await app.inject({
    method: "POST",
    url: `/api/v1/workspaces/${workspaceId}/inference/grants`,
    headers,
    payload: { label: "billing-test" },
  });
  assert.equal(created.statusCode, 201, created.body);
  const token = created.json().token as string;
  return { app, store, fake, headers, workspaceId, token, upstream };
}

async function chat(
  app: Awaited<ReturnType<typeof buildCloudApp>>,
  token: string,
  body: Record<string, unknown>,
) {
  return app.inject({
    method: "POST",
    url: "/v1/inference/chat/completions",
    headers: { authorization: `Bearer ${token}` },
    payload: body,
  });
}

test("billing catalog tiers gate requests, reserve worst-case credits and settle usage", async () => {
  const { app, fake, headers, workspaceId, token, upstream } = await setup();
  try {
    const models = await app.inject({
      method: "GET",
      url: "/v1/inference/models",
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(models.statusCode, 200, models.body);
    const body = models.json() as {
      defaultModel: string;
      models: CloudInferenceModelSummary[];
      constraints: { models: Array<{ id: string }> };
    };
    assert.equal(body.defaultModel, "openrouter/free");
    assert.deepEqual(
      body.models.map((model) => [model.id, model.tier]),
      [
        ["openrouter/free", "free"],
        ["meta-llama/llama-3.3-70b-instruct:free", "free"],
        [EVALUATION_MODEL, "free_credit"],
        [PAID_MODEL, "paid"],
      ],
    );
    const evaluation = body.models.find((model) => model.id === EVALUATION_MODEL)!;
    assert.equal(evaluation.available, true);
    assert.equal(evaluation.requiresCredits, true);
    assert.equal(evaluation.requiresUpgrade, false);
    assert.deepEqual(evaluation.pricing, {
      inputMicroUsdPerMillion: 23_000,
      outputMicroUsdPerMillion: 115_000,
    });
    assert.deepEqual(evaluation.reasoningEfforts, ["low", "high"]);
    const paid = body.models.find((model) => model.id === PAID_MODEL)!;
    assert.equal(paid.available, false);
    assert.equal(paid.requiresUpgrade, true);
    assert.deepEqual(paid.pricing, {
      inputMicroUsdPerMillion: 115_000,
      outputMicroUsdPerMillion: 575_000,
    });
    assert.deepEqual(body.constraints.models.map((model) => model.id), [
      "openrouter/free",
      "meta-llama/llama-3.3-70b-instruct:free",
      EVALUATION_MODEL,
      PAID_MODEL,
    ]);
    const ensured = fake.callsOf("ensureAccount");
    assert.equal(ensured.length, 1);
    assert.equal(ensured[0]!.tenantId, workspaceId);
    assert.equal(ensured[0]!.billingEmail, "owner@example.com");
    assert.equal(ensured[0]!.ownerIssuer, TEST_ISSUER);
    assert.equal(ensured[0]!.ownerSubject, "owner@example.com");

    const freeStatus = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/inference`,
      headers,
    });
    const freeBilling = (freeStatus.json() as { inference: CloudInferenceStatus }).inference.billing;
    assert.equal(freeBilling?.configured, true);
    assert.equal(freeBilling?.linked, true);
    assert.equal(freeBilling?.planKey, "kasitek-free");
    assert.equal(freeBilling?.canUsePaidModels, false);
    assert.equal(freeBilling?.canUseManagedSearch, false);

    const evaluationResponse = await chat(app, token, {
      model: EVALUATION_MODEL,
      messages: [{ role: "user", content: "Hi" }],
      reasoning_effort: "high",
    });
    assert.equal(evaluationResponse.statusCode, 200, evaluationResponse.body);
    assert.equal(evaluationResponse.headers["x-kasitek-model-tier"], "free_credit");
    assert.equal(evaluationResponse.headers["x-kasitek-cost-micro-usd"], "4");
    assert.equal(upstream.calls.length, 1);
    assert.equal(upstream.calls[0]!.url, UPSTREAM_URL);
    assert.equal(upstream.calls[0]!.authorization, `Bearer ${PAID_KEY}`);
    const forwarded = JSON.parse(upstream.calls[0]!.body) as Record<string, unknown>;
    assert.equal(forwarded.model, EVALUATION_MODEL);
    assert.equal(forwarded.max_tokens, 4096);
    assert.deepEqual(forwarded.reasoning, { effort: "high" });
    assert.equal("reasoning_effort" in forwarded, false);
    const settlement = fake.callsOf("settleCreditReservation")[0]!;
    assert.equal(settlement.actualMicroUsd, "4");
    assert.equal(settlement.meterKey, "agent_ai_cost");
    assert.equal(settlement.reference, evaluationResponse.headers["x-kasitek-request-id"]);
    const reservations = fake.reservationsFor(workspaceId);
    assert.equal(reservations.length, 1);
    assert.equal(reservations[0]!.status, "settled");
    assert.equal(reservations[0]!.actual, 4n);
    const reservedCall = fake.callsOf("reserveCredits")[0]!;
    assert.equal(reservedCall.workspaceId, workspaceId);
    assert.ok(BigInt(reservedCall.amountMicroUsd as string) > 4n);
    assert.equal(fake.ensureTenant(workspaceId).balance, 999_996n);

    const paidOnFree = await chat(app, token, {
      model: PAID_MODEL,
      messages: [{ role: "user", content: "Hi" }],
    });
    assert.equal(paidOnFree.statusCode, 402, paidOnFree.body);
    const planError = (
      paidOnFree.json() as {
        error: { code: string; details?: Record<string, unknown> };
      }
    ).error;
    assert.equal(planError.code, "PLAN_REQUIRED");
    assert.equal(planError.details?.requiredPlan, "kasitek-starter");
    assert.equal(upstream.calls.length, 1);
    assert.equal(fake.reservationsFor(workspaceId).length, 1);

    fake.configure(workspaceId, { ...PAID_PLAN, creditsMicroUsd: "1000000" });
    const paidModels = await app.inject({
      method: "GET",
      url: "/v1/inference/models",
      headers: { authorization: `Bearer ${token}` },
    });
    const paidModel = (
      paidModels.json() as { models: CloudInferenceModelSummary[] }
    ).models.find((model) => model.id === PAID_MODEL)!;
    assert.equal(paidModel.available, true);
    const paidStatus = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/inference`,
      headers,
    });
    const statusBilling = (paidStatus.json() as { inference: CloudInferenceStatus }).inference.billing;
    assert.equal(statusBilling?.planKey, "kasitek-starter");
    assert.equal(statusBilling?.canUsePaidModels, true);
    assert.equal(statusBilling?.canUseManagedSearch, true);

    const paidResponse = await chat(app, token, {
      model: PAID_MODEL,
      messages: [{ role: "user", content: "Hi" }],
      max_tokens: 100,
    });
    assert.equal(paidResponse.statusCode, 200, paidResponse.body);
    assert.equal(paidResponse.headers["x-kasitek-model-tier"], "paid");
    assert.equal(paidResponse.headers["x-kasitek-cost-micro-usd"], "4");
    assert.equal(upstream.calls.length, 2);
    assert.equal(upstream.calls[1]!.authorization, `Bearer ${PAID_KEY}`);
    assert.equal((JSON.parse(upstream.calls[1]!.body) as Record<string, unknown>).max_tokens, 100);
    assert.equal(fake.ensureTenant(workspaceId).balance, 999_996n);

    fake.configure(workspaceId, { ...PAID_PLAN, creditsMicroUsd: "0" });
    const exhausted = await chat(app, token, {
      model: PAID_MODEL,
      messages: [{ role: "user", content: "Hi" }],
    });
    assert.equal(exhausted.statusCode, 402, exhausted.body);
    const creditError = (
      exhausted.json() as {
        error: { code: string; details?: Record<string, unknown> };
      }
    ).error;
    assert.equal(creditError.code, "INSUFFICIENT_CREDITS");
    assert.equal(creditError.details?.availableMicroUsd, "0");
    assert.equal(creditError.details?.fallbackModel, "openrouter/free");
    assert.equal(creditError.details?.topUpRequired, true);
    assert.equal(upstream.calls.length, 2);
    const reserveCallsBeforeFree = fake.callsOf("reserveCredits").length;

    const defaultFree = await chat(app, token, {
      messages: [{ role: "user", content: "Hi free" }],
    });
    assert.equal(defaultFree.statusCode, 200, defaultFree.body);
    assert.equal(defaultFree.headers["x-kasitek-model-tier"], "free");
    assert.equal(defaultFree.headers["x-kasitek-cost-micro-usd"], undefined);
    assert.equal(upstream.calls.length, 3);
    assert.equal(upstream.calls[2]!.authorization, `Bearer ${FREE_KEY}`);
    assert.equal(fake.callsOf("reserveCredits").length, reserveCallsBeforeFree);
    assert.equal((JSON.parse(upstream.calls[2]!.body) as Record<string, unknown>).max_tokens, undefined);

    const unknown = await chat(app, token, {
      model: "openai/gpt-4.1",
      messages: [{ role: "user", content: "Hi" }],
    });
    assert.equal(unknown.statusCode, 400, unknown.body);
    assert.equal(
      (unknown.json() as { error: { code: string } }).error.code,
      "MODEL_NOT_ALLOWED",
    );
  } finally {
    await app.close();
  }
});

test("billing streaming settles usage cost and failures release reservations", async () => {
  const { app, fake, headers, workspaceId, token, upstream } = await setup({
    tenant: { ...PAID_PLAN, creditsMicroUsd: "1000000" },
    configOverrides: { CLOUD_INFERENCE_REQUEST_TIMEOUT_MS: "1000" },
  });
  try {
    upstream.setChatMode("sse");
    const streamed = await chat(app, token, {
      model: EVALUATION_MODEL,
      messages: [{ role: "user", content: "Stream please" }],
      stream: true,
    });
    assert.equal(streamed.statusCode, 200, streamed.body);
    assert.match(streamed.body, /Hello /);
    assert.match(streamed.body, /world/);
    assert.equal(streamed.headers["x-kasitek-model-tier"], "free_credit");
    assert.ok(streamed.headers["x-kasitek-reserved-micro-usd"]);
    const reservations = fake.reservationsFor(workspaceId);
    assert.equal(reservations.length, 1);
    assert.equal(reservations[0]!.status, "settled");
    assert.equal(reservations[0]!.actual, 12n);
    const settlement = fake.callsOf("settleCreditReservation")[0]!;
    assert.equal(settlement.actualMicroUsd, "12");
    assert.equal(settlement.meterKey, "agent_ai_cost");
    assert.equal(fake.ensureTenant(workspaceId).balance, 999_988n);
    assert.equal(fake.ensureTenant(workspaceId).reserved, 0n);

    upstream.setChatMode("fail");
    const failed = await chat(app, token, {
      model: EVALUATION_MODEL,
      messages: [{ role: "user", content: "Fail please" }],
    });
    assert.equal(failed.statusCode, 502, failed.body);
    assert.equal(
      (failed.json() as { error: { code: string } }).error.code,
      "INFERENCE_UPSTREAM_UNAVAILABLE",
    );
    assert.equal(fake.reservationsFor(workspaceId)[1]!.status, "released");
    assert.equal(fake.ensureTenant(workspaceId).balance, 999_988n);
    assert.equal(fake.ensureTenant(workspaceId).reserved, 0n);

    const policy = await app.inject({
      method: "PUT",
      url: `/api/v1/workspaces/${workspaceId}/inference/policy`,
      headers,
      payload: { dailyRequestLimit: 1 },
    });
    assert.equal(policy.statusCode, 200, policy.body);
    upstream.setChatMode("json");
    const callsBeforeAdmission = upstream.calls.length;
    const denied = await chat(app, token, {
      model: EVALUATION_MODEL,
      messages: [{ role: "user", content: "Denied" }],
    });
    assert.equal(denied.statusCode, 429, denied.body);
    assert.equal(
      (denied.json() as { error: { code: string } }).error.code,
      "DAILY_REQUEST_QUOTA_EXCEEDED",
    );
    assert.equal(fake.reservationsFor(workspaceId)[2]!.status, "released");
    assert.equal(fake.ensureTenant(workspaceId).balance, 999_988n);
    assert.equal(fake.ensureTenant(workspaceId).reserved, 0n);
    assert.equal(upstream.calls.length, callsBeforeAdmission);

    // Clear the daily request cap again so the timeout path reaches upstream.
    const resetPolicy = await app.inject({
      method: "PUT",
      url: `/api/v1/workspaces/${workspaceId}/inference/policy`,
      headers,
      payload: { dailyRequestLimit: 50 },
    });
    assert.equal(resetPolicy.statusCode, 200, resetPolicy.body);
    upstream.setChatMode("timeout");
    const timedOut = await chat(app, token, {
      model: EVALUATION_MODEL,
      messages: [{ role: "user", content: "Timeout" }],
    });
    assert.equal(timedOut.statusCode, 504, timedOut.body);
    assert.equal(
      (timedOut.json() as { error: { code: string } }).error.code,
      "INFERENCE_TIMEOUT",
    );
    assert.equal(fake.reservationsFor(workspaceId)[3]!.status, "released");
    assert.equal(fake.ensureTenant(workspaceId).balance, 999_988n);
    assert.equal(fake.ensureTenant(workspaceId).reserved, 0n);
  } finally {
    await app.close();
  }
});

test("managed web search enforces plans, reserves and settles credits and records usage", async () => {
  const { app, fake, workspaceId, token, upstream } = await setup({
    tenant: { ...PAID_PLAN, creditsMicroUsd: "1000000" },
  });
  try {
    const response = await app.inject({
      method: "POST",
      url: "/v1/search",
      headers: { authorization: `Bearer ${token}` },
      payload: { query: "linear issues", maxResults: 2, allowedDomains: ["example.com"] },
    });
    assert.equal(response.statusCode, 200, response.body);
    const body = response.json() as {
      provider: string;
      query: string;
      costMicroUsd: string;
      results: Array<{
        title: string;
        url: string;
        snippet: string;
        publishedAt?: string;
        score?: number;
      }>;
    };
    assert.equal(body.provider, "tavily");
    assert.equal(body.query, "linear issues");
    assert.equal(body.costMicroUsd, "5750");
    assert.equal(response.headers["x-kasitek-cost-micro-usd"], "5750");
    assert.equal(response.headers["x-kasitek-search-provider"], "tavily");
    assert.equal(body.results.length, 1);
    assert.equal(body.results[0]!.url, "https://docs.example.com/linear");
    assert.equal(body.results[0]!.title, "Linear docs");
    assert.equal(body.results[0]!.snippet, "Linear docs snippet");
    assert.equal(body.results[0]!.publishedAt, "2026-01-02T00:00:00Z");
    assert.equal(body.results[0]!.score, 0.91);
    assert.equal(upstream.searchCalls.length, 1);
    const upstreamCall = upstream.searchCalls[0]!;
    assert.equal(upstreamCall.method, "POST");
    assert.equal(upstreamCall.authorization, "Bearer tvly-test");
    const forwarded = JSON.parse(upstreamCall.body) as Record<string, unknown>;
    assert.equal(forwarded.query, "linear issues");
    assert.equal(forwarded.max_results, 2);
    assert.deepEqual(forwarded.include_domains, ["example.com"]);
    assert.equal(forwarded.search_depth, "basic");
    assert.equal(forwarded.include_answer, false);

    const reserves = fake.callsOf("reserveCredits");
    assert.equal(reserves.at(-1)!.amountMicroUsd, "5750");
    const settle = fake.callsOf("settleCreditReservation").at(-1)!;
    assert.equal(settle.actualMicroUsd, "5750");
    assert.equal(settle.meterKey, "agent_web_search_cost");
    assert.equal(fake.usageCalls.length, 0);
    const countReserve = fake.callsOf("reserveCount").at(-1)!;
    assert.equal(countReserve.tenantId, workspaceId);
    assert.equal(countReserve.meterKey, "web_search");
    assert.equal(countReserve.quantity, "1");
    const countCommit = fake.callsOf("commitCount").at(-1)!;
    assert.equal(countCommit.tenantId, workspaceId);
    assert.equal(countCommit.meterKey, "web_search");
    assert.equal(countCommit.quantity, "1");
    assert.equal(fake.countUsageEvents.length, 1);
    assert.equal(fake.countUsageEvents[0]!.meterKey, "web_search");
    assert.equal(fake.countUsageEvents[0]!.quantity, "1");
    assert.equal(fake.ensureTenant(workspaceId).balance, 994_250n);

    fake.configure(workspaceId, { ...FREE_PLAN, creditsMicroUsd: "1000000" });
    const searchCallsBeforeFree = upstream.searchCalls.length;
    const onFree = await app.inject({
      method: "POST",
      url: "/v1/search",
      headers: { authorization: `Bearer ${token}` },
      payload: { query: "hello" },
    });
    assert.equal(onFree.statusCode, 402, onFree.body);
    assert.equal(
      (onFree.json() as { error: { code: string } }).error.code,
      "PLAN_REQUIRED",
    );
    assert.equal(upstream.searchCalls.length, searchCallsBeforeFree);

    fake.configure(workspaceId, { ...PAID_PLAN, creditsMicroUsd: "0" });
    const noCredits = await app.inject({
      method: "POST",
      url: "/v1/search",
      headers: { authorization: `Bearer ${token}` },
      payload: { query: "hello" },
    });
    assert.equal(noCredits.statusCode, 402, noCredits.body);
    assert.equal(
      (noCredits.json() as { error: { code: string } }).error.code,
      "INSUFFICIENT_CREDITS",
    );
    assert.equal(upstream.searchCalls.length, searchCallsBeforeFree);

    fake.configure(workspaceId, { ...PAID_PLAN, creditsMicroUsd: "100000" });
    upstream.setSearchMode("error");
    const upstreamFailed = await app.inject({
      method: "POST",
      url: "/v1/search",
      headers: { authorization: `Bearer ${token}` },
      payload: { query: "hello" },
    });
    assert.equal(upstreamFailed.statusCode, 502, upstreamFailed.body);
    assert.equal(
      (upstreamFailed.json() as { error: { code: string } }).error.code,
      "SEARCH_UPSTREAM_UNAVAILABLE",
    );
    assert.equal(fake.reservationsFor(workspaceId).at(-1)!.status, "released");
    assert.equal(fake.ensureTenant(workspaceId).balance, 100_000n);
    assert.equal(fake.ensureTenant(workspaceId).reserved, 0n);

    upstream.setSearchMode("redirect");
    const redirect = await app.inject({
      method: "POST",
      url: "/v1/search",
      headers: { authorization: `Bearer ${token}` },
      payload: { query: "hello" },
    });
    assert.equal(redirect.statusCode, 502, redirect.body);
    assert.equal(
      (redirect.json() as { error: { code: string } }).error.code,
      "SEARCH_UPSTREAM_REDIRECT_BLOCKED",
    );
    assert.equal(fake.reservationsFor(workspaceId).at(-1)!.status, "released");
    assert.equal(fake.ensureTenant(workspaceId).balance, 100_000n);

    fake.configure(workspaceId, {
      ...PAID_PLAN,
      creditsMicroUsd: "100000",
      meters: {
        web_search: { used: "500", limit: "500" },
        agent_ai_cost: { used: "0", limit: null },
        agent_web_search_cost: { used: "0", limit: null },
      },
    });
    upstream.setSearchMode("success");
    const quota = await app.inject({
      method: "POST",
      url: "/v1/search",
      headers: { authorization: `Bearer ${token}` },
      payload: { query: "hello" },
    });
    assert.equal(quota.statusCode, 429, quota.body);
    assert.equal(
      (quota.json() as { error: { code: string } }).error.code,
      "SEARCH_QUOTA_EXCEEDED",
    );

    const unauth = await app.inject({
      method: "POST",
      url: "/v1/search",
      payload: { query: "hello" },
    });
    assert.equal(unauth.statusCode, 401);
    assert.equal(
      (unauth.json() as { error: { code: string } }).error.code,
      "AUTH_REQUIRED",
    );
  } finally {
    await app.close();
  }
});

test("managed web search fails closed when not configured", async () => {
  const { app, token } = await setup({
    tenant: { ...PAID_PLAN, creditsMicroUsd: "1000000" },
    configOverrides: { CLOUD_SEARCH_PROVIDER: "", CLOUD_SEARCH_API_KEY: "" },
  });
  try {
    const response = await app.inject({
      method: "POST",
      url: "/v1/search",
      headers: { authorization: `Bearer ${token}` },
      payload: { query: "hello" },
    });
    assert.equal(response.statusCode, 503, response.body);
    assert.equal(
      (response.json() as { error: { code: string } }).error.code,
      "SEARCH_NOT_CONFIGURED",
    );
  } finally {
    await app.close();
  }
});

test("workspace billing overview, checkouts and subscription actions are role-gated and audited", async () => {
  const { app, store, fake, headers, workspaceId } = await setup({
    tenant: {
      ...PAID_PLAN,
      planKey: "kasitek-starter",
      planName: "Starter",
      creditsMicroUsd: "25000000",
      purchasedAvailableMicroUsd: "10000000",
      features: { "agents.feature.manage": true, "agents.feature.web_search": true },
      limits: { "limit.agent_count": 3, "limit.web_search_monthly": 250 },
      meters: {
        web_search: { used: "3", limit: "250" },
        agent_ai_cost: { used: "1200", limit: null },
        agent_web_search_cost: { used: "17250", limit: null },
      },
      invoices: [SAMPLE_INVOICE],
    },
  });
  try {
    const overview = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/billing/overview`,
      headers,
    });
    assert.equal(overview.statusCode, 200, overview.body);
    const billing = (overview.json() as { billing: CloudBillingOverview }).billing;
    assert.equal(billing.configured, true);
    assert.equal(billing.linked, true);
    assert.equal(billing.accountId, `acct_${workspaceId}`);
    assert.equal(billing.tenantId, workspaceId);
    assert.equal(billing.access, "active");
    assert.deepEqual(billing.plan, { key: "kasitek-starter", name: "Starter", version: 1 });
    assert.equal(billing.subscription?.planKey, "kasitek-starter");
    assert.equal(billing.features["agents.feature.web_search"], true);
    assert.equal(billing.credits?.balance, "25000000");
    assert.equal(billing.credits?.purchasedAvailable, "10000000");
    assert.equal(billing.credits?.expiringAvailable, "15000000");
    assert.equal(billing.credits?.totalAvailable, "25000000");
    assert.deepEqual(billing.plans, []);
    assert.equal(billing.creditPacks[0]!.key, SAMPLE_PACKS[0]!.key);
    assert.equal(billing.invoices.length, 1);
    assert.equal(billing.invoices[0]!.id, "inv_seed");
    assert.deepEqual(billing.usage, fake.usageSummaryValue);
    assert.equal(billing.grants.length, 1);
    const ensured = fake.callsOf("ensureAccount").at(-1)!;
    assert.equal(ensured.tenantId, workspaceId);
    assert.equal(ensured.billingEmail, "owner@example.com");
    assert.equal(ensured.ownerIssuer, TEST_ISSUER);
    assert.equal(ensured.ownerSubject, "owner@example.com");
    assert.equal(ensured.name, "My workspace");

    const memberAccount = await testAccount(store, "member@example.com", "Member");
    await store.addWorkspaceMember(workspaceId, memberAccount.id, "member");
    const memberHeaders = {
      ...sessionHeaders("member@example.com", "Member"),
      origin: ORIGIN,
    };
    const memberOverview = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/billing/overview`,
      headers: memberHeaders,
    });
    assert.equal(memberOverview.statusCode, 200, memberOverview.body);
    const memberCheckout = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/billing/checkout/credit-pack`,
      headers: memberHeaders,
      payload: { packKey: SAMPLE_PACKS[0]!.key, idempotencyKey: "member-attempt" },
    });
    assert.equal(memberCheckout.statusCode, 403, memberCheckout.body);
    assert.equal(
      (memberCheckout.json() as { error: { code: string } }).error.code,
      "FORBIDDEN",
    );

    const packCheckout = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/billing/checkout/credit-pack`,
      headers,
      payload: {
        packKey: SAMPLE_PACKS[0]!.key,
        idempotencyKey: "pack-checkout-1",
        returnUrl: "http://localhost:3000/billing?pack=1",
      },
    });
    assert.equal(packCheckout.statusCode, 200, packCheckout.body);
    const pack = packCheckout.json().checkout as { reference: string; packKey: string };
    assert.match(pack.reference, /^ks_test_pack_/);
    assert.equal(pack.packKey, SAMPLE_PACKS[0]!.key);
    const packCalls = fake.callsOf("checkoutCreditPack");
    assert.equal(packCalls.length, 1);
    assert.equal(packCalls[0]!.packKey, SAMPLE_PACKS[0]!.key);
    assert.equal(packCalls[0]!.returnUrl, "http://localhost:3000/billing?pack=1");

    const verify = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/billing/checkout/${pack.reference}/verify`,
      headers,
    });
    assert.equal(verify.statusCode, 200, verify.body);
    const verification = verify.json().verification as {
      status: string;
      kind: string;
      creditPackKey: string;
      creditsGrantedMicroUsd: string;
    };
    assert.equal(verification.status, "completed");
    assert.equal(verification.kind, "credit_pack");
    assert.equal(verification.creditPackKey, "kasitek-credits-10usd");
    assert.equal(verification.creditsGrantedMicroUsd, "10000000");
    assert.equal(fake.callsOf("verifyCheckout")[0]!.tenantId, workspaceId);
    assert.equal(fake.callsOf("verifyCheckout")[0]!.reference, pack.reference);

    const removedSubCheckout = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/billing/checkout/subscription`,
      headers,
      payload: { planKey: "kasitek-starter", idempotencyKey: "removed-route" },
    });
    assert.equal(removedSubCheckout.statusCode, 404, removedSubCheckout.body);

    const ledger = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/billing/ledger`,
      headers,
    });
    assert.equal(ledger.statusCode, 200, ledger.body);
    assert.equal(ledger.json().credits.balance, "25000000");
    assert.equal(ledger.json().grants.length, 1);
    const invoices = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/billing/invoices`,
      headers,
    });
    assert.equal(invoices.statusCode, 200, invoices.body);
    assert.equal(invoices.json().invoices.length, 1);
    assert.equal(invoices.json().invoices[0].id, "inv_seed");

    const audit = (
      store as unknown as { auditEvents: Array<{ action: string }> }
    ).auditEvents.map((event) => event.action);
    for (const action of [
      "billing.checkout.credit_pack",
      "billing.checkout.verify",
    ]) {
      assert.ok(audit.includes(action), `expected audit action ${action}`);
    }
  } finally {
    await app.close();
  }
});

test("billing fails closed when disabled or unavailable", async () => {
  const disabled = await setup({ billing: null });
  try {
    const overview = await disabled.app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${disabled.workspaceId}/billing/overview`,
      headers: disabled.headers,
    });
    assert.equal(overview.statusCode, 200, overview.body);
    const billing = (overview.json() as { billing: CloudBillingOverview }).billing;
    assert.equal(billing.configured, false);
    assert.equal(billing.linked, false);
    assert.equal(billing.credits, null);
    assert.deepEqual(billing.plans, []);
    const checkout = await disabled.app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${disabled.workspaceId}/billing/checkout/credit-pack`,
      headers: disabled.headers,
      payload: { packKey: "kasitek-credits-10usd", idempotencyKey: "disabled-checkout" },
    });
    assert.equal(checkout.statusCode, 503, checkout.body);
    assert.equal(
      (checkout.json() as { error: { code: string } }).error.code,
      "BILLING_NOT_CONFIGURED",
    );
    const ledger = await disabled.app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${disabled.workspaceId}/billing/ledger`,
      headers: disabled.headers,
    });
    assert.equal(ledger.statusCode, 503, ledger.body);
    const paidChat = await chat(disabled.app, disabled.token, {
      model: EVALUATION_MODEL,
      messages: [{ role: "user", content: "Hi" }],
    });
    assert.equal(paidChat.statusCode, 400, paidChat.body);
    assert.equal(
      (paidChat.json() as { error: { code: string } }).error.code,
      "MODEL_NOT_ALLOWED",
    );
    assert.equal(disabled.upstream.calls.length, 0);
    const freeChat = await chat(disabled.app, disabled.token, {
      messages: [{ role: "user", content: "Hi" }],
    });
    assert.equal(freeChat.statusCode, 200, freeChat.body);
    assert.equal(disabled.upstream.calls[0]!.authorization, `Bearer ${FREE_KEY}`);
  } finally {
    await disabled.app.close();
  }

  const unavailable = await setup();
  try {
    unavailable.fake.failNext = new Error("Billing service is unavailable");
    const failed = await unavailable.app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${unavailable.workspaceId}/billing/overview`,
      headers: unavailable.headers,
    });
    assert.equal(failed.statusCode, 503, failed.body);
    assert.equal(
      (failed.json() as { error: { code: string } }).error.code,
      "BILLING_UNAVAILABLE",
    );
    const recovered = await unavailable.app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${unavailable.workspaceId}/billing/overview`,
      headers: unavailable.headers,
    });
    assert.equal(recovered.statusCode, 200, recovered.body);

    unavailable.fake.failNext = new BillingRequestError(
      409,
      "Checkout already failed; use a new idempotency key",
    );
    const conflict = await unavailable.app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${unavailable.workspaceId}/billing/checkout/credit-pack`,
      headers: unavailable.headers,
      payload: { packKey: "kasitek-credits-10usd", idempotencyKey: "conflict-checkout" },
    });
    assert.equal(conflict.statusCode, 409, conflict.body);
    assert.equal(
      (conflict.json() as { error: { code: string; message: string } }).error.code,
      "BILLING_CONFLICT",
    );
    assert.equal(
      (conflict.json() as { error: { message: string } }).error.message,
      "Checkout already failed; use a new idempotency key",
    );
  } finally {
    await unavailable.app.close();
  }
});

test("managed web search keeps paid access during grace and reads the catalog monthly limit key", async () => {
  const { app, fake, headers, workspaceId, token, upstream } = await setup({
    tenant: { ...PAID_PLAN, access: "grace", creditsMicroUsd: "1000000" },
  });
  try {
    fake.configure(workspaceId, { ...PAID_PLAN, access: "grace", creditsMicroUsd: "1000000" });
    const status = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/inference`,
      headers,
    });
    assert.equal(status.statusCode, 200, status.body);
    const inference = (status.json() as { inference: CloudInferenceStatus }).inference;
    assert.equal(inference.billing?.access, "grace");
    assert.equal(inference.billing?.canUseManagedSearch, true);
    assert.deepEqual(inference.search, {
      configured: true,
      endpoint: "http://127.0.0.1:4160/v1/search",
    });

    const grace = await app.inject({
      method: "POST",
      url: "/v1/search",
      headers: { authorization: `Bearer ${token}` },
      payload: { query: "grace search" },
    });
    assert.equal(grace.statusCode, 200, grace.body);
    assert.equal(upstream.searchCalls.length, 1);
    assert.equal(fake.callsOf("commitCount").at(-1)!.meterKey, "web_search");

    // Expired access loses the paid feature even though the signed snapshot
    // still lists plan features.
    fake.configure(workspaceId, { ...PAID_PLAN, access: "read_only", creditsMicroUsd: "1000000" });
    const expired = await app.inject({
      method: "POST",
      url: "/v1/search",
      headers: { authorization: `Bearer ${token}` },
      payload: { query: "expired search" },
    });
    assert.equal(expired.statusCode, 402, expired.body);
    assert.equal((expired.json() as { error: { code: string } }).error.code, "PLAN_REQUIRED");
    assert.equal(upstream.searchCalls.length, 1);

    // Exact catalog key: limit.web_search_monthly = 0 denies even though the
    // legacy meter mirror still reports a positive limit.
    fake.configure(workspaceId, {
      ...PAID_PLAN,
      creditsMicroUsd: "1000000",
      limits: { "limit.agent_count": 3, "limit.web_search_monthly": 0 },
      meters: {
        web_search: { used: "0", limit: "250" },
        agent_ai_cost: { used: "0", limit: null },
        agent_web_search_cost: { used: "0", limit: null },
      },
    });
    const zero = await app.inject({
      method: "POST",
      url: "/v1/search",
      headers: { authorization: `Bearer ${token}` },
      payload: { query: "zero quota" },
    });
    assert.equal(zero.statusCode, 429, zero.body);
    const zeroError = (zero.json() as { error: { code: string; details?: Record<string, unknown> } }).error;
    assert.equal(zeroError.code, "SEARCH_QUOTA_EXCEEDED");
    assert.deepEqual(zeroError.details, { used: 0, limit: 0 });
    assert.equal(upstream.searchCalls.length, 1);

    // null means unlimited even if the old meter mirror is zero.
    fake.configure(workspaceId, {
      ...PAID_PLAN,
      creditsMicroUsd: "1000000",
      limits: { "limit.agent_count": 3, "limit.web_search_monthly": null },
      meters: {
        web_search: { used: "500", limit: "0" },
        agent_ai_cost: { used: "0", limit: null },
        agent_web_search_cost: { used: "0", limit: null },
      },
    });
    const unlimited = await app.inject({
      method: "POST",
      url: "/v1/search",
      headers: { authorization: `Bearer ${token}` },
      payload: { query: "unlimited search" },
    });
    assert.equal(unlimited.statusCode, 200, unlimited.body);
    assert.equal(upstream.searchCalls.length, 2);

    // A positive monthly limit denies at the final allowed slot.
    fake.configure(workspaceId, {
      ...PAID_PLAN,
      creditsMicroUsd: "1000000",
      limits: { "limit.agent_count": 3, "limit.web_search_monthly": 3 },
      meters: {
        web_search: { used: "2", limit: null },
        agent_ai_cost: { used: "0", limit: null },
        agent_web_search_cost: { used: "0", limit: null },
      },
    });
    const beforeLast = await app.inject({
      method: "POST",
      url: "/v1/search",
      headers: { authorization: `Bearer ${token}` },
      payload: { query: "last allowed" },
    });
    assert.equal(beforeLast.statusCode, 200, beforeLast.body);
    fake.configure(workspaceId, {
      ...PAID_PLAN,
      creditsMicroUsd: "1000000",
      limits: { "limit.agent_count": 3, "limit.web_search_monthly": 3 },
      meters: {
        web_search: { used: "3", limit: null },
        agent_ai_cost: { used: "0", limit: null },
        agent_web_search_cost: { used: "0", limit: null },
      },
    });
    const atLimit = await app.inject({
      method: "POST",
      url: "/v1/search",
      headers: { authorization: `Bearer ${token}` },
      payload: { query: "over limit" },
    });
    assert.equal(atLimit.statusCode, 429, atLimit.body);
    assert.deepEqual(
      (atLimit.json() as { error: { details?: Record<string, unknown> } }).error.details,
      { used: 3, limit: 3 },
    );
    assert.equal(upstream.searchCalls.length, 3);
  } finally {
    await app.close();
  }
});

test("managed web search binds grant identity to its workspace and ignores workspace headers", async () => {
  const { app, fake, headers, workspaceId, token, upstream } = await setup({
    tenant: { ...FREE_PLAN, creditsMicroUsd: "1000000" },
  });
  try {
    const created = await app.inject({
      method: "POST",
      url: "/api/v1/workspaces",
      headers,
      payload: { name: "Other workspace" },
    });
    assert.equal(created.statusCode, 201, created.body);
    const otherWorkspaceId = (created.json() as { workspace: CloudWorkspace }).workspace.id;
    fake.configure(otherWorkspaceId, { ...PAID_PLAN, creditsMicroUsd: "1000000" });

    const denied = await app.inject({
      method: "POST",
      url: "/v1/search",
      headers: {
        authorization: `Bearer ${token}`,
        "x-workspace-id": otherWorkspaceId,
        "x-cloud-workspace-id": otherWorkspaceId,
        "x-workspace-tenant-id": otherWorkspaceId,
      },
      payload: { query: "wrong tenant header" },
    });
    assert.equal(denied.statusCode, 402, denied.body);
    assert.equal(upstream.searchCalls.length, 0);

    fake.configure(workspaceId, { ...PAID_PLAN, creditsMicroUsd: "1000000" });
    const allowed = await app.inject({
      method: "POST",
      url: "/v1/search",
      headers: {
        authorization: `Bearer ${token}`,
        "x-workspace-id": otherWorkspaceId,
        "x-cloud-workspace-id": otherWorkspaceId,
        "x-workspace-tenant-id": otherWorkspaceId,
      },
      payload: { query: "grant workspace" },
    });
    assert.equal(allowed.statusCode, 200, allowed.body);
    assert.equal(upstream.searchCalls.length, 1);
    const reserve = fake.callsOf("reserveCredits").at(-1)!;
    assert.equal(reserve.tenantId, workspaceId);
    const settle = fake.callsOf("settleCreditReservation").at(-1)!;
    assert.equal(settle.tenantId, workspaceId);
    assert.equal(fake.callsOf("commitCount").at(-1)!.tenantId, workspaceId);

    // Revoking the workspace grant immediately stops search.
    const grants = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/inference`,
      headers,
    });
    const grantId = (grants.json() as { inference: CloudInferenceStatus }).inference.grants[0]!.id;
    const revoked = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/inference/grants/${grantId}/revoke`,
      headers,
      payload: {},
    });
    assert.equal(revoked.statusCode, 200, revoked.body);
    const afterRevoke = await app.inject({
      method: "POST",
      url: "/v1/search",
      headers: { authorization: `Bearer ${token}` },
      payload: { query: "revoked" },
    });
    assert.equal(afterRevoke.statusCode, 403, afterRevoke.body);
    assert.equal((afterRevoke.json() as { error: { code: string } }).error.code, "GRANT_REVOKED");
    assert.equal(upstream.searchCalls.length, 1);
  } finally {
    await app.close();
  }
});
