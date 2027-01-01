import assert from "node:assert/strict";
import { test } from "node:test";
import type { CloudInferenceStatus, CloudWorkspace } from "@kasitek-labs/contracts";
import { buildCloudApp } from "../src/app.js";
import { MemoryCloudStore } from "../src/store/memory.js";
import type { FetchLike } from "../src/hosts/verify.js";
import { runSettlementWorkerOnce } from "../src/billing/settlement-worker.js";
import { sessionHeaders, testConfig } from "./helpers.js";
import { FakeBillingClient, PAID_PLAN } from "./fake-billing.js";

const FREE_KEY = "sk-or-v1-free-secret-sentinel";
const PAID_KEY = "sk-or-v1-paid-secret-sentinel";
const EVALUATION_MODEL = "deepseek/deepseek-v4.1-flash-1214";
const ORIGIN = "http://localhost:3000";
const PROMPT_SENTINEL = "PROMPT_SENTINEL_DO_NOT_PERSIST";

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
      id: EVALUATION_MODEL,
      name: "DeepSeek: DeepSeek V4.1 Flash 1214",
      pricing: { prompt: "0.00000002", completion: "0.0000001" },
      architecture: { output_modalities: ["text"] },
      context_length: 1_048_576,
    },
  ],
};

class ControlledBillingClient extends FakeBillingClient {
  settleErrorsRemaining = 0;
  settleAckLossRemaining = 0;
  releaseErrorsRemaining = 0;
  countCommitErrorsRemaining = 0;
  countCommitAckLossRemaining = 0;
  countReserveAckLossRemaining = 0;
  countReleaseErrorsRemaining = 0;
  onReserveCount: ((input: Parameters<FakeBillingClient["reserveCount"]>[0]) => void | Promise<void>) | null = null;

  override async settleCreditReservation(
    reservationId: string,
    input: Parameters<FakeBillingClient["settleCreditReservation"]>[1],
  ) {
    if (this.settleErrorsRemaining > 0) {
      this.settleErrorsRemaining -= 1;
      throw new Error("Billing service is unavailable");
    }
    if (this.settleAckLossRemaining > 0) {
      this.settleAckLossRemaining -= 1;
      await super.settleCreditReservation(reservationId, input);
      throw new Error("Billing settlement response was lost");
    }
    return super.settleCreditReservation(reservationId, input);
  }

  override async releaseCreditReservation(
    reservationId: string,
    input: { tenantId: string; reason?: string },
  ) {
    if (this.releaseErrorsRemaining > 0) {
      this.releaseErrorsRemaining -= 1;
      throw new Error("Billing service is unavailable");
    }
    return super.releaseCreditReservation(reservationId, input);
  }

  override async commitCount(
    input: Parameters<FakeBillingClient["commitCount"]>[0],
  ) {
    if (this.countCommitErrorsRemaining > 0) {
      this.countCommitErrorsRemaining -= 1;
      throw new Error("Billing count service is unavailable");
    }
    if (this.countCommitAckLossRemaining > 0) {
      this.countCommitAckLossRemaining -= 1;
      await super.commitCount(input);
      throw new Error("Billing count commit response was lost");
    }
    return super.commitCount(input);
  }

  override async reserveCount(
    input: Parameters<FakeBillingClient["reserveCount"]>[0],
  ) {
    if (this.onReserveCount) await this.onReserveCount(input);
    if (this.countReserveAckLossRemaining > 0) {
      this.countReserveAckLossRemaining -= 1;
      await super.reserveCount(input);
      throw new Error("Billing count reserve response was lost");
    }
    return super.reserveCount(input);
  }

  override async releaseCount(
    input: Parameters<FakeBillingClient["releaseCount"]>[0],
  ) {
    if (this.countReleaseErrorsRemaining > 0) {
      this.countReleaseErrorsRemaining -= 1;
      throw new Error("Billing count service is unavailable");
    }
    return super.releaseCount(input);
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function createUpstream() {
  const chatCalls: Array<Record<string, unknown>> = [];
  const searchCalls: Array<Record<string, unknown>> = [];
  let chatMode: "json" | "sse" | "sse_error" | "sse_hang" = "json";
  let searchMode: "ok" | "error" = "ok";
  const fetchImpl: FetchLike = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://openrouter.ai/api/v1/models") return jsonResponse(CATALOG);
    const raw = typeof init?.body === "string" ? init.body : "";
    if (url.startsWith("https://api.tavily.com/")) {
      searchCalls.push(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
      if (searchMode === "error") return jsonResponse({ error: "down" }, 503);
      return jsonResponse({
        results: [
          { title: "Fixture", url: "https://example.com/fixture", content: "Snippet" },
        ],
      });
    }
    chatCalls.push(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
    if (chatMode === "sse") {
      const body = [
        `data: ${JSON.stringify({ model: "actual/stream-model", choices: [{ index: 0, delta: { content: "Partial " } }] })}\n\n`,
        `data: ${JSON.stringify({ model: "actual/stream-model", choices: [{ index: 0, delta: { content: "output" } }] })}\n\n`,
        `data: ${JSON.stringify({ model: "actual/stream-model", choices: [], usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30, cost: 0.00001 } })}\n\n`,
        "data: [DONE]\n\n",
      ].join("");
      return new Response(body, {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    }
    if (chatMode === "sse_hang") {
      const encoder = new TextEncoder();
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({ model: "actual/cancel-model", choices: [{ index: 0, delta: { content: "partial cancel output " } }] })}\n\n`,
            ),
          );
          const abort = () => {
            try {
              controller.error(new DOMException("aborted", "AbortError"));
            } catch {
              // ignore
            }
          };
          if (init?.signal?.aborted) abort();
          else init?.signal?.addEventListener("abort", abort, { once: true });
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    }
    if (chatMode === "sse_error") {
      const body = [
        `data: ${JSON.stringify({ model: "actual/partial-model", choices: [{ index: 0, delta: { content: "partial output " } }] })}\n\n`,
        `data: ${JSON.stringify({ error: { code: "upstream_stream_failed" } })}\n\n`,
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
      model: "actual/billed-model",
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
    chatCalls,
    searchCalls,
    setChatMode: (mode: "json" | "sse" | "sse_error" | "sse_hang") => {
      chatMode = mode;
    },
    setSearchMode: (mode: "ok" | "error") => {
      searchMode = mode;
    },
  };
}

async function setup() {
  const store = new MemoryCloudStore();
  const billing = new ControlledBillingClient();
  billing.seed("placeholder", { ...PAID_PLAN, creditsMicroUsd: "1000000" });
  const upstream = createUpstream();
  const app = await buildCloudApp({
    config: testConfig({
      CLOUD_OPENROUTER_API_KEY: FREE_KEY,
      CLOUD_INFERENCE_PAID_OPENROUTER_API_KEY: PAID_KEY,
      CLOUD_INFERENCE_FREE_CREDIT_MODELS: JSON.stringify([EVALUATION_MODEL]),
      CLOUD_INFERENCE_MARKUP_BPS: "1500",
      CLOUD_PUBLIC_URL: "http://127.0.0.1:4160",
      CLOUD_FRONTEND_URL: ORIGIN,
      CLOUD_SEARCH_PROVIDER: "tavily",
      CLOUD_SEARCH_API_KEY: "tvly-test",
      CLOUD_SEARCH_BASE_COST_MICRO_USD: "5000",
      CLOUD_BILLING_SERVICE_URL: "http://127.0.0.1:4510",
      CLOUD_BILLING_SERVICE_SECRET: "b".repeat(64),
      CLOUD_BILLING_SNAPSHOT_SECRET: "c".repeat(64),
    }),
    store,
    fetchImpl: upstream.fetchImpl,
    billingClient: billing,
  });
  const headers = { ...sessionHeaders("owner@example.com", "Owner"), origin: ORIGIN };
  const session = await app.inject({ method: "GET", url: "/api/v1/session", headers });
  assert.equal(session.statusCode, 200, session.body);
  const workspaceId = (session.json() as { workspaces: CloudWorkspace[] }).workspaces[0]!.id;
  billing.seed(workspaceId, { ...PAID_PLAN, creditsMicroUsd: "1000000" });
  const created = await app.inject({
    method: "POST",
    url: `/api/v1/workspaces/${workspaceId}/inference/grants`,
    headers,
    payload: { label: "settlement-test" },
  });
  assert.equal(created.statusCode, 201, created.body);
  const token = created.json().token as string;
  return { app, store, billing, upstream, headers, workspaceId, token };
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

async function search(
  app: Awaited<ReturnType<typeof buildCloudApp>>,
  token: string,
  body: Record<string, unknown>,
) {
  return app.inject({
    method: "POST",
    url: "/v1/search",
    headers: { authorization: `Bearer ${token}` },
    payload: body,
  });
}

test("inference settlement outage persists priced redacted intent and worker recovers without provider work", async () => {
  const { app, store, billing, upstream, workspaceId, token } = await setup();
  try {
    billing.settleErrorsRemaining = 1;
    const response = await chat(app, token, {
      model: EVALUATION_MODEL,
      messages: [{ role: "user", content: `${PROMPT_SENTINEL} title prompt` }],
    });
    assert.equal(response.statusCode, 200, response.body);
    const requestId = response.headers["x-kasitek-request-id"] as string;
    assert.equal(response.headers["x-kasitek-cost-micro-usd"], "4");
    assert.equal(upstream.chatCalls.length, 1);
    const intent = await store.getSettlementIntent(workspaceId, requestId);
    assert.ok(intent);
    assert.equal(intent.status, "settlement_pending");
    assert.equal(intent.actualMicroUsd, "4");
    assert.equal(intent.meterKey, "agent_ai_cost");
    assert.equal(intent.reservationId, billing.reservationsFor(workspaceId)[0]!.id);
    assert.deepEqual(intent.usage, {
      status: "completed",
      inputTokens: 10,
      outputTokens: 20,
      totalTokens: 30,
    });
    const stored = JSON.stringify(intent);
    assert.equal(stored.includes(PROMPT_SENTINEL), false);
    assert.equal(stored.includes(FREE_KEY), false);
    assert.equal(stored.includes(PAID_KEY), false);
    assert.equal(stored.includes(token), false);
    assert.equal(billing.reservationsFor(workspaceId)[0]!.status, "reserved");
    assert.equal(billing.ensureTenant(workspaceId).balance, 1_000_000n);

    // Simulate a fresh worker after an API restart: it replays the stored
    // reservation identity without touching the provider.
    const recovered = await runSettlementWorkerOnce({
      store,
      billing,
      now: new Date(Date.now() + 10_000),
    });
    assert.equal(recovered.settled, 1);
    assert.equal(recovered.failed, 0);
    const settledIntent = await store.getSettlementIntent(workspaceId, requestId);
    assert.equal(settledIntent?.status, "settled");
    assert.equal(settledIntent?.receipt?.chargedMicroUsd, "4");
    assert.equal(billing.reservationsFor(workspaceId)[0]!.status, "settled");
    assert.equal(billing.ensureTenant(workspaceId).balance, 999_996n);
    assert.equal(billing.ensureTenant(workspaceId).ledger.length, 1);
    assert.equal(upstream.chatCalls.length, 1);

    const replay = await runSettlementWorkerOnce({
      store,
      billing,
      now: new Date(Date.now() + 20_000),
    });
    assert.equal(replay.settled, 0);
    assert.equal(billing.ensureTenant(workspaceId).balance, 999_996n);
    assert.equal(billing.ensureTenant(workspaceId).ledger.length, 1);
  } finally {
    await app.close();
  }
});

test("lost Billing settlement acknowledgement replays to one ledger charge and one receipt", async () => {
  const { app, store, billing, upstream, workspaceId, token } = await setup();
  try {
    billing.settleAckLossRemaining = 1;
    const response = await chat(app, token, {
      model: EVALUATION_MODEL,
      messages: [{ role: "user", content: "ack loss" }],
    });
    assert.equal(response.statusCode, 200, response.body);
    const requestId = response.headers["x-kasitek-request-id"] as string;
    const intent = await store.getSettlementIntent(workspaceId, requestId);
    assert.equal(intent?.status, "settlement_pending");
    // Billing committed before the response was lost.
    assert.equal(billing.reservationsFor(workspaceId)[0]!.status, "settled");
    assert.equal(billing.ensureTenant(workspaceId).balance, 999_996n);
    assert.equal(billing.ensureTenant(workspaceId).ledger.length, 1);

    const recovered = await runSettlementWorkerOnce({
      store,
      billing,
      now: new Date(Date.now() + 10_000),
    });
    assert.equal(recovered.settled, 1);
    const settled = await store.getSettlementIntent(workspaceId, requestId);
    assert.equal(settled?.status, "settled");
    assert.equal(settled?.receipt?.replayed, true);
    assert.equal(settled?.receipt?.chargedMicroUsd, "4");
    assert.equal(billing.ensureTenant(workspaceId).balance, 999_996n);
    assert.equal(billing.ensureTenant(workspaceId).ledger.length, 1);
    assert.equal(upstream.chatCalls.length, 1);

    await runSettlementWorkerOnce({ store, billing, now: new Date(Date.now() + 20_000) });
    assert.equal(billing.ensureTenant(workspaceId).balance, 999_996n);
    assert.equal(billing.ensureTenant(workspaceId).ledger.length, 1);
  } finally {
    await app.close();
  }
});

test("streaming partial output and title/summary requests settle once with redacted intents", async () => {
  const { app, store, billing, upstream, workspaceId, token } = await setup();
  try {
    upstream.setChatMode("sse");
    const streamed = await chat(app, token, {
      model: EVALUATION_MODEL,
      stream: true,
      messages: [{ role: "user", content: "stream" }],
    });
    assert.equal(streamed.statusCode, 200, streamed.body);
    assert.match(streamed.body, /Partial /);
    const streamId = streamed.headers["x-kasitek-request-id"] as string;
    const streamIntent = await store.getSettlementIntent(workspaceId, streamId);
    assert.equal(streamIntent?.status, "settled");
    assert.equal(streamIntent?.receipt?.chargedMicroUsd, "12");
    assert.equal(billing.ensureTenant(workspaceId).ledger.length, 1);

    // Upstream failure after partial output still charges the measured partial
    // usage once instead of releasing the whole reservation.
    upstream.setChatMode("sse_error");
    const partial = await chat(app, token, {
      model: EVALUATION_MODEL,
      stream: true,
      messages: [{ role: "user", content: "partial" }],
    });
    assert.equal(partial.statusCode, 200, partial.body);
    const partialId = partial.headers["x-kasitek-request-id"] as string;
    const partialIntent = await store.getSettlementIntent(workspaceId, partialId);
    assert.equal(partialIntent?.status, "settled");
    assert.equal(partialIntent?.usage?.status, "failed");
    assert.ok(BigInt(String(partialIntent?.actualMicroUsd)) > 0n);
    assert.equal(billing.ensureTenant(workspaceId).ledger.length, 2);

    // Session title and summary calls go through the same inference route and
    // settle once without storing their prompts or responses.
    upstream.setChatMode("json");
    const titles: Array<{ id: string }> = [];
    for (const prompt of [
      "You name chat sessions. Return only a short title.",
      "Summarize this conversation for compaction.",
    ]) {
      const response = await chat(app, token, {
        model: EVALUATION_MODEL,
        messages: [
          { role: "system", content: prompt },
          { role: "user", content: `${PROMPT_SENTINEL} ${prompt}` },
        ],
      });
      assert.equal(response.statusCode, 200, response.body);
      const id = response.headers["x-kasitek-request-id"] as string;
      titles.push({ id });
      const intent = await store.getSettlementIntent(workspaceId, id);
      assert.equal(intent?.status, "settled");
      assert.equal(JSON.stringify(intent).includes(PROMPT_SENTINEL), false);
      assert.equal(JSON.stringify(intent).includes(prompt), false);
    }
    assert.equal(upstream.chatCalls.length, 4);
    assert.equal(billing.ensureTenant(workspaceId).ledger.length, 4);
    const charges = await Promise.all(
      [streamId, partialId, ...titles.map((entry) => entry.id)].map(async (id) =>
        BigInt(String((await store.getSettlementIntent(workspaceId, id))?.actualMicroUsd)),
      ),
    );
    const total = charges.reduce((sum, value) => sum + value, 0n);
    assert.ok(total > 0n);
    assert.equal(billing.ensureTenant(workspaceId).balance, 1_000_000n - total);
  } finally {
    await app.close();
  }
});

test("search settlement and count events recover independently after outages and ack loss", async () => {
  const { app, store, billing, upstream, workspaceId, token } = await setup();
  try {
    billing.settleErrorsRemaining = 1;
    billing.countCommitErrorsRemaining = 1;
    const response = await search(app, token, { query: "recover me" });
    assert.equal(response.statusCode, 200, response.body);
    const requestId = response.headers["x-kasitek-request-id"] as string;
    const intent = await store.getSettlementIntent(workspaceId, requestId);
    assert.ok(intent);
    assert.equal(intent.status, "settlement_pending");
    assert.equal(intent.countStatus, "commit_pending");
    assert.equal(intent.countIdempotencyKey, `search-count:${requestId}`);
    assert.equal(JSON.stringify(intent).includes("recover me"), false);
    assert.equal(billing.usageCalls.length, 0);
    assert.equal(billing.countUsageEvents.length, 0);
    assert.equal(upstream.searchCalls.length, 1);

    const recovered = await runSettlementWorkerOnce({
      store,
      billing,
      now: new Date(Date.now() + 10_000),
    });
    assert.equal(recovered.settled, 1);
    assert.equal(recovered.countsCommitted, 1);
    const settled = await store.getSettlementIntent(workspaceId, requestId);
    assert.equal(settled?.status, "settled");
    assert.equal(settled?.countStatus, "committed");
    assert.equal(billing.reservationsFor(workspaceId)[0]!.status, "settled");
    assert.equal(billing.countUsageEvents.length, 1);
    assert.equal(billing.countUsageEvents[0]!.idempotencyKey, `search-count:${requestId}`);
    assert.equal(billing.ensureTenant(workspaceId).balance, 1_000_000n - 5750n);
    assert.equal(upstream.searchCalls.length, 1);

    // Count commit acknowledgement lost after Billing committed: replay is
    // idempotent and creates no second usage event.
    billing.countCommitAckLossRemaining = 1;
    const second = await search(app, token, { query: "ack loss" });
    assert.equal(second.statusCode, 200, second.body);
    const secondId = second.headers["x-kasitek-request-id"] as string;
    const secondIntent = await store.getSettlementIntent(workspaceId, secondId);
    assert.equal(secondIntent?.countStatus, "commit_pending");
    assert.equal(billing.countUsageEvents.length, 2);
    const replay = await runSettlementWorkerOnce({
      store,
      billing,
      now: new Date(Date.now() + 20_000),
    });
    assert.equal(replay.countsCommitted, 1);
    assert.equal(billing.countUsageEvents.length, 2);
    assert.equal((await store.getSettlementIntent(workspaceId, secondId))?.countStatus, "committed");
    assert.equal(upstream.searchCalls.length, 2);
    assert.equal(billing.ensureTenant(workspaceId).balance, 1_000_000n - 11_500n);
  } finally {
    await app.close();
  }
});

test("search upstream failure durably releases both credit and count reservations", async () => {
  const { app, store, billing, upstream, workspaceId, token } = await setup();
  try {
    upstream.setSearchMode("error");
    billing.releaseErrorsRemaining = 1;
    billing.countReleaseErrorsRemaining = 1;
    const failed = await search(app, token, { query: "fail search" });
    assert.equal(failed.statusCode, 502, failed.body);
    const requestId = failed.headers["x-kasitek-request-id"] as string;
    const intent = await store.getSettlementIntent(workspaceId, requestId);
    assert.equal(intent?.status, "release_pending");
    assert.equal(intent?.countStatus, "release_pending");
    assert.equal(billing.ensureTenant(workspaceId).balance, 1_000_000n);
    assert.equal(billing.ensureTenant(workspaceId).reserved, 5750n);
    // The failed release was durable; the worker releases both reservations.
    const recovered = await runSettlementWorkerOnce({
      store,
      billing,
      now: new Date(Date.now() + 10_000),
    });
    assert.equal(recovered.released, 1);
    assert.equal(recovered.countsReleased, 1);
    const released = await store.getSettlementIntent(workspaceId, requestId);
    assert.equal(released?.status, "released");
    assert.equal(released?.countStatus, "released");
    assert.equal(billing.reservationsFor(workspaceId)[0]!.status, "released");
    assert.equal(billing.ensureTenant(workspaceId).reserved, 0n);
    assert.equal(billing.countUsageEvents.length, 0);
  } finally {
    await app.close();
  }
});

test("search persists count intent before reserve and releases a lost reserve acknowledgement by stable key", async () => {
  const { app, store, billing, upstream, workspaceId, token } = await setup();
  try {
    const observed: Array<{
      status: string | undefined;
      countStatus: string | undefined;
      countIdempotencyKey: string | null | undefined;
      reserveKey: unknown;
    }> = [];
    billing.onReserveCount = async (input) => {
      const intent = await store.getSettlementIntent(
        workspaceId,
        String(input.reference),
      );
      observed.push({
        status: intent?.status,
        countStatus: intent?.countStatus,
        countIdempotencyKey: intent?.countIdempotencyKey,
        reserveKey: input.idempotencyKey,
      });
    };
    billing.countReserveAckLossRemaining = 1;
    const lostAck = await search(app, token, { query: "reserve ack loss" });
    assert.equal(lostAck.statusCode, 503, lostAck.body);
    assert.equal(
      (lostAck.json() as { error: { code: string } }).error.code,
      "BILLING_UNAVAILABLE",
    );
    const lostId = lostAck.headers["x-kasitek-request-id"] as string;
    const expectedKey = `search-count:${lostId}`;
    assert.deepEqual(observed, [
      {
        status: "in_flight",
        countStatus: "reserve_pending",
        countIdempotencyKey: expectedKey,
        reserveKey: expectedKey,
      },
    ]);
    const releasedIntent = await store.getSettlementIntent(workspaceId, lostId);
    assert.equal(releasedIntent?.status, "released");
    assert.equal(releasedIntent?.countStatus, "released");
    assert.equal(billing.countReservations.get(expectedKey)?.status, "released");
    assert.equal(billing.reservationsFor(workspaceId).at(-1)!.status, "released");
    assert.equal(billing.ensureTenant(workspaceId).balance, 1_000_000n);
    assert.equal(billing.ensureTenant(workspaceId).reserved, 0n);
    assert.equal(billing.countUsageEvents.length, 0);
    assert.equal(upstream.searchCalls.length, 0);

    const normal = await search(app, token, { query: "after ack loss" });
    assert.equal(normal.statusCode, 200, normal.body);
    const normalId = normal.headers["x-kasitek-request-id"] as string;
    assert.equal(
      (await store.getSettlementIntent(workspaceId, normalId))?.countStatus,
      "committed",
    );
    assert.equal(billing.countUsageEvents.length, 1);
    assert.equal(upstream.searchCalls.length, 1);
    assert.equal(billing.ensureTenant(workspaceId).reserved, 0n);
  } finally {
    await app.close();
  }
});

test("stale search intents release unused pre-provider holds after a restart without provider work", async () => {
  const { app, store, billing, upstream, workspaceId } = await setup();
  try {
    const createHeld = async (
      requestId: string,
      phase: "reserve_pending" | "held",
    ) => {
      const countKey = `search-count:${requestId}`;
      const credit = await billing.reserveCredits({
        tenantId: workspaceId,
        workspaceId,
        amountMicroUsd: "5750",
        reference: requestId,
        idempotencyKey: `search:${requestId}`,
        ttlSeconds: 60,
        metadata: { kind: "web_search", provider: "tavily", queryCount: 1, requestId },
      });
      assert.equal(credit.reserved, true);
      const created = await store.createSettlementIntent({
        workspaceId,
        kind: "search",
        reference: requestId,
        reservationId: credit.reservationId!,
        reservedMicroUsd: "5750",
        pricingBasis: {
          version: "nexus-search-v1",
          meterKey: "agent_web_search_cost",
          markupBps: 1500,
          provider: "tavily",
          baseCostMicroUsd: 5000,
        },
        metadata: { provider: "tavily", queryCount: 1, requestId, workspaceId },
        countIdempotencyKey: countKey,
        countUsageIdempotencyKey: countKey,
      });
      assert.equal(created.countStatus, "reserve_pending");
      const admission = await billing.reserveCount({
        tenantId: workspaceId,
        meterKey: "web_search",
        quantity: "1",
        workspaceId,
        reference: requestId,
        idempotencyKey: countKey,
        usageIdempotencyKey: countKey,
        metadata: { provider: "tavily", queryCount: 1, requestId, workspaceId },
      });
      assert.equal(admission.admitted, true);
      if (phase === "held") {
        const held = await store.recordSettlementCountReservation({
          workspaceId,
          reference: requestId,
          countReservationId: admission.reservationId!,
          countIdempotencyKey: countKey,
          countUsageIdempotencyKey: countKey,
        });
        assert.equal(held?.countStatus, "held");
      }
    };

    await createHeld("00000000-0000-4000-8000-000000000101", "reserve_pending");
    await createHeld("00000000-0000-4000-8000-000000000102", "held");
    assert.equal(billing.countUsageEvents.length, 0);
    assert.equal(billing.ensureTenant(workspaceId).reserved, 11_500n);

    const recovered = await runSettlementWorkerOnce({
      store,
      billing,
      now: new Date(Date.now() + 15 * 60_000),
      staleAfterMs: 1_000,
    });
    assert.equal(recovered.ambiguous, 0);
    assert.equal(recovered.released, 2);
    assert.equal(recovered.countsReleased, 2);
    for (const requestId of [
      "00000000-0000-4000-8000-000000000101",
      "00000000-0000-4000-8000-000000000102",
    ]) {
      const intent = await store.getSettlementIntent(workspaceId, requestId);
      assert.equal(intent?.status, "released");
      assert.equal(intent?.releaseReason, "provider_not_started");
      assert.equal(intent?.countStatus, "released");
      assert.equal(intent?.countReleaseReason, "provider_not_started");
      assert.equal(
        billing.countReservations.get(`search-count:${requestId}`)?.status,
        "released",
      );
    }
    assert.equal(
      billing.reservationsFor(workspaceId).every((entry) => entry.status === "released"),
      true,
    );
    assert.equal(billing.ensureTenant(workspaceId).reserved, 0n);
    assert.equal(billing.ensureTenant(workspaceId).balance, 1_000_000n);
    assert.equal(billing.countUsageEvents.length, 0);
    assert.equal(upstream.searchCalls.length, 0);

    const replay = await runSettlementWorkerOnce({
      store,
      billing,
      now: new Date(Date.now() + 30 * 60_000),
      staleAfterMs: 1_000,
    });
    assert.equal(replay.released, 0);
    assert.equal(replay.countsReleased, 0);
    assert.equal(billing.ensureTenant(workspaceId).balance, 1_000_000n);
  } finally {
    await app.close();
  }
});

test("stale search intent after provider start stays reconciliation_required with no release or provider repeat", async () => {
  const { app, store, billing, upstream, workspaceId } = await setup();
  try {
    const requestId = "00000000-0000-4000-8000-000000000103";
    const countKey = `search-count:${requestId}`;
    const credit = await billing.reserveCredits({
      tenantId: workspaceId,
      workspaceId,
      amountMicroUsd: "5750",
      reference: requestId,
      idempotencyKey: `search:${requestId}`,
      ttlSeconds: 60,
      metadata: { kind: "web_search", provider: "tavily", queryCount: 1, requestId },
    });
    assert.equal(credit.reserved, true);
    const intent = await store.createSettlementIntent({
      workspaceId,
      kind: "search",
      reference: requestId,
      reservationId: credit.reservationId!,
      reservedMicroUsd: "5750",
      pricingBasis: {
        version: "nexus-search-v1",
        meterKey: "agent_web_search_cost",
        markupBps: 1500,
        provider: "tavily",
        baseCostMicroUsd: 5000,
      },
      metadata: { provider: "tavily", queryCount: 1, requestId, workspaceId },
      countIdempotencyKey: countKey,
      countUsageIdempotencyKey: countKey,
    });
    assert.equal(intent.countStatus, "reserve_pending");
    const admission = await billing.reserveCount({
      tenantId: workspaceId,
      meterKey: "web_search",
      quantity: "1",
      workspaceId,
      reference: requestId,
      idempotencyKey: countKey,
      usageIdempotencyKey: countKey,
      metadata: { provider: "tavily", queryCount: 1, requestId, workspaceId },
    });
    assert.equal(admission.admitted, true);
    assert.equal(
      (
        await store.recordSettlementCountReservation({
          workspaceId,
          reference: requestId,
          countReservationId: admission.reservationId!,
          countIdempotencyKey: countKey,
          countUsageIdempotencyKey: countKey,
        })
      )?.countStatus,
      "held",
    );
    const started = await store.markSettlementCountProviderStarted(
      workspaceId,
      requestId,
    );
    assert.equal(started?.status, "in_flight");
    assert.equal(started?.countStatus, "provider_active");

    const recovered = await runSettlementWorkerOnce({
      store,
      billing,
      now: new Date(Date.now() + 15 * 60_000),
      staleAfterMs: 1_000,
    });
    assert.equal(recovered.ambiguous, 1);
    assert.equal(recovered.released, 0);
    assert.equal(recovered.countsReleased, 0);
    const stale = await store.getSettlementIntent(workspaceId, requestId);
    assert.equal(stale?.status, "reconciliation_required");
    assert.equal(stale?.lastError, "provider_outcome_ambiguous");
    assert.equal(stale?.countStatus, "reconciliation_required");
    assert.equal(stale?.countLastError, "provider_outcome_ambiguous");
    assert.equal(billing.countReservations.get(countKey)?.status, "pending");
    assert.equal(billing.reservationsFor(workspaceId)[0]!.status, "reserved");
    assert.equal(billing.ensureTenant(workspaceId).reserved, 5750n);
    assert.equal(billing.ensureTenant(workspaceId).balance, 1_000_000n);
    assert.equal(billing.countUsageEvents.length, 0);
    assert.equal(upstream.searchCalls.length, 0);
  } finally {
    await app.close();
  }
});

test("search quota denial releases the credit reservation before any provider work", async () => {
  const { app, store, billing, upstream, workspaceId, token } = await setup();
  try {
    billing.configure(workspaceId, {
      ...PAID_PLAN,
      creditsMicroUsd: "1000000",
      limits: { "limit.agent_count": 3, "limit.web_search_monthly": 1 },
      meters: {
        web_search: { used: "0", limit: null },
        agent_ai_cost: { used: "0", limit: null },
        agent_web_search_cost: { used: "0", limit: null },
      },
    });
    // Another search holds the final slot in the shared count API; the
    // signed snapshot has not observed the pending reservation yet.
    const held = await billing.reserveCount({
      tenantId: workspaceId,
      meterKey: "web_search",
      quantity: "1",
      workspaceId,
      reference: "other-search",
      idempotencyKey: "other-search",
    });
    assert.equal(held.admitted, true);
    const response = await search(app, token, { query: "over limit" });
    assert.equal(response.statusCode, 429, response.body);
    assert.equal((response.json() as { error: { code: string } }).error.code, "SEARCH_QUOTA_EXCEEDED");
    const deniedIntent = await store.getSettlementIntent(
      workspaceId,
      response.headers["x-kasitek-request-id"] as string,
    );
    assert.equal(deniedIntent?.status, "released");
    assert.equal(deniedIntent?.countStatus, "released");
    assert.equal(upstream.searchCalls.length, 0);
    assert.equal(billing.ensureTenant(workspaceId).balance, 1_000_000n);
    assert.equal(billing.ensureTenant(workspaceId).reserved, 0n);
    assert.equal(billing.reservationsFor(workspaceId).at(-1)!.status, "released");
    assert.equal(billing.countReservations.get("other-search")?.status, "pending");
  } finally {
    await app.close();
  }
});

test("stale in-flight intent becomes reconciliation_required without provider or billing work", async () => {
  const { app, store, billing, upstream, workspaceId, token } = await setup();
  try {
    const response = await chat(app, token, {
      model: EVALUATION_MODEL,
      messages: [{ role: "user", content: "stale" }],
    });
    assert.equal(response.statusCode, 200, response.body);
    const requestId = response.headers["x-kasitek-request-id"] as string;
    // Simulate a crash after intent creation but before any priced result.
    const created = await store.createSettlementIntent({
      workspaceId,
      kind: "inference",
      reference: "00000000-0000-4000-8000-000000000099",
      reservationId: "crr_stale",
      reservedMicroUsd: "100",
    });
    assert.equal(created.status, "in_flight");
    const billingCallsBefore = billing.calls.length;
    const upstreamCallsBefore = upstream.chatCalls.length;
    const recovered = await runSettlementWorkerOnce({
      store,
      billing,
      now: new Date(Date.now() + 10 * 60_000),
      staleAfterMs: 1_000,
    });
    assert.equal(recovered.ambiguous, 1);
    assert.equal(recovered.settled, 0);
    const stale = await store.getSettlementIntent(
      workspaceId,
      "00000000-0000-4000-8000-000000000099",
    );
    assert.equal(stale?.status, "reconciliation_required");
    assert.equal(stale?.lastError, "provider_outcome_ambiguous");
    assert.equal(billing.calls.length, billingCallsBefore);
    assert.equal(upstream.chatCalls.length, upstreamCallsBefore);
  } finally {
    await app.close();
  }
});

test("inference status remains redacted after durable settlement intents", async () => {
  const { app, store, billing, workspaceId, token, headers } = await setup();
  try {
    const response = await chat(app, token, {
      model: EVALUATION_MODEL,
      messages: [{ role: "user", content: PROMPT_SENTINEL }],
    });
    assert.equal(response.statusCode, 200, response.body);
    const status = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/inference`,
      headers,
    });
    assert.equal(status.statusCode, 200, status.body);
    const body = JSON.stringify((status.json() as { inference: CloudInferenceStatus }).inference);
    assert.equal(body.includes(PROMPT_SENTINEL), false);
    assert.equal(body.includes(FREE_KEY), false);
    assert.equal(body.includes(PAID_KEY), false);
    assert.equal(body.includes(token), false);
    const intents = await Promise.all(
      billing.reservationsFor(workspaceId).map((reservation) =>
        store.getSettlementIntent(workspaceId, response.headers["x-kasitek-request-id"] as string),
      ),
    );
    assert.equal(JSON.stringify(intents).includes(PROMPT_SENTINEL), false);
  } finally {
    await app.close();
  }
});


test("cancelled billed stream with partial output settles measured usage once", async () => {
  const { app, store, billing, upstream, workspaceId, token } = await setup();
  try {
    upstream.setChatMode("sse_hang");
    await app.listen({ port: 0, host: "127.0.0.1" });
    const address = app.server.address();
    assert.ok(address && typeof address === "object");
    const controller = new AbortController();
    const response = await fetch(
      `http://127.0.0.1:${address.port}/v1/inference/chat/completions`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: EVALUATION_MODEL,
          stream: true,
          messages: [{ role: "user", content: "cancel after partial" }],
        }),
        signal: controller.signal,
      },
    );
    assert.equal(response.status, 200);
    const requestId = response.headers.get("x-kasitek-request-id")!;
    const reader = response.body!.getReader();
    const first = await reader.read();
    assert.equal(first.done, false);
    assert.match(new TextDecoder().decode(first.value), /partial cancel output/);
    controller.abort();
    await reader.cancel().catch(() => undefined);
    const deadline = Date.now() + 5_000;
    let intent = await store.getSettlementIntent(workspaceId, requestId);
    while (Date.now() < deadline && intent?.status !== "settled") {
      await new Promise((resolve) => setTimeout(resolve, 25));
      intent = await store.getSettlementIntent(workspaceId, requestId);
    }
    assert.equal(intent?.status, "settled");
    assert.equal(intent?.usage?.status, "cancelled");
    assert.ok(BigInt(String(intent?.actualMicroUsd)) > 0n);
    assert.equal(billing.reservationsFor(workspaceId)[0]!.status, "settled");
    assert.equal(billing.ensureTenant(workspaceId).ledger.length, 1);
    assert.equal(upstream.chatCalls.length, 1);
  } finally {
    await app.close();
  }
});
