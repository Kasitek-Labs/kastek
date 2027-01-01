import test from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { Pool } from "pg";
import {
  captionBillingClient,
  captionBillingConfig,
  preflightCaptionGeneration,
  resolveCaptionCharge,
  resolveCaptionModelPricing,
  type CaptionPricingBasis,
} from "../src/services/caption-billing.js";
import {
  generateCaptionDrafts,
  transcribeCaptionDirection,
} from "../src/services/caption-assist.js";
import type { CaptionAssistRequest } from "../src/services/caption-assist.js";
import { recoverPendingCaptionSettlements } from "../src/services/caption-operations.js";
import { isolatedDatabase } from "./helpers/database-fixture.js";

const BILLING_SECRET = "caption-billing-test-secret-0000000000000000";
const SNAPSHOT_SECRET = "caption-snapshot-test-secret-000000000000000";
const CAPTION_TEST_DATABASE =
  process.env.CORE_CAPTION_BILLING_TEST_DATABASE_URL ??
  process.env.CORE_CAPTION_TEST_DATABASE_URL;

const DEFAULT_PRICING = JSON.stringify({
  "openai/gpt-4o-mini": {
    inputMicroUsdPerMillion: 150000,
    outputMicroUsdPerMillion: 600000,
    imageInputTokens: 2000,
    maxInputTokens: 12000,
    maxOutputTokens: 1800,
  },
});

const baseRequest: CaptionAssistRequest = {
  mode: "base",
  direction: "friendly launch post",
};

interface RecordedBillingRequest {
  method: string;
  path: string;
  body: Record<string, any>;
  authority: string | undefined;
}

interface FakeReservation {
  id: string;
  idempotencyKey: string;
  status: "reserved" | "settled" | "released" | "expired";
  reservedMicroUsd: string;
  actualMicroUsd?: string;
}

async function startFakeBilling() {
  const state = {
    reserveMode: "ok" as "ok" | "insufficient" | "spend_cap" | "error",
    settleMode: "ok" as "ok" | "error" | "expired",
    releaseMode: "ok" as "ok" | "error",
    usageMode: "ok" as "ok" | "error",
    requests: [] as RecordedBillingRequest[],
    reservations: new Map<string, FakeReservation>(),
    byKey: new Map<string, string>(),
    usageByKey: new Map<string, { charged: string; balance: string }>(),
    counter: 0,
  };
  const server: Server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString("utf8");
    const body = raw ? (JSON.parse(raw) as Record<string, any>) : {};
    const send = (status: number, value: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(value));
    };
    state.requests.push({
      method: request.method ?? "",
      path: url.pathname,
      body,
      authority: request.headers["x-kasitek-billing-authority"] as
        | string
        | undefined,
    });
    if (request.method === "POST" && url.pathname === "/internal/credits/reserve") {
      if (state.reserveMode === "error") return send(503, { error: "billing down" });
      if (state.reserveMode === "insufficient") {
        return send(200, {
          reserved: false,
          replayed: false,
          reservationId: null,
          status: null,
          reservedMicroUsd: "0",
          availableMicroUsd: "0",
          requiredMicroUsd: String(body.amountMicroUsd),
          rejectionReason: "insufficient_balance",
        });
      }
      if (state.reserveMode === "spend_cap") {
        return send(200, {
          reserved: false,
          replayed: false,
          reservationId: null,
          status: null,
          reservedMicroUsd: "0",
          availableMicroUsd: "500000",
          requiredMicroUsd: String(body.amountMicroUsd),
          rejectionReason: "spend_cap_exceeded",
        });
      }
      const existingId = state.byKey.get(String(body.idempotencyKey));
      if (existingId) {
        const existing = state.reservations.get(existingId)!;
        return send(200, {
          reserved:
            existing.status === "reserved" || existing.status === "settled",
          replayed: true,
          reservationId: existing.id,
          status: existing.status,
          reservedMicroUsd: existing.reservedMicroUsd,
          availableMicroUsd: "1000000",
          requiredMicroUsd: String(body.amountMicroUsd),
          rejectionReason: null,
        });
      }
      const id = `crr_test_${++state.counter}`;
      const reservation: FakeReservation = {
        id,
        idempotencyKey: String(body.idempotencyKey),
        status: "reserved",
        reservedMicroUsd: String(body.amountMicroUsd),
      };
      state.reservations.set(id, reservation);
      state.byKey.set(reservation.idempotencyKey, id);
      return send(200, {
        reserved: true,
        replayed: false,
        reservationId: id,
        status: "reserved",
        reservedMicroUsd: reservation.reservedMicroUsd,
        availableMicroUsd: "1000000",
        requiredMicroUsd: reservation.reservedMicroUsd,
        rejectionReason: null,
      });
    }
    const settle = /^\/internal\/credits\/reservations\/([^/]+)\/settle$/.exec(
      url.pathname,
    );
    if (request.method === "POST" && settle) {
      if (state.settleMode === "error") return send(503, { error: "billing down" });
      const reservation = state.reservations.get(decodeURIComponent(settle[1]!));
      if (!reservation) return send(404, { error: "Credit reservation not found" });
      if (state.settleMode === "expired" && reservation.status === "reserved") {
        reservation.status = "expired";
        return send(409, { error: "Credit reservation is expired and cannot be settled" });
      }
      if (reservation.status === "expired") {
        return send(409, { error: "Credit reservation is expired and cannot be settled" });
      }
      if (reservation.status === "settled") {
        return send(200, {
          settled: true,
          replayed: true,
          reservationId: reservation.id,
          status: "settled",
          chargedMicroUsd: reservation.actualMicroUsd ?? "0",
          shortfallMicroUsd: "0",
          balance: "1000000",
          ledgerId: `crl_${reservation.id}`,
        });
      }
      if (reservation.status !== "reserved") {
        return send(409, { error: "Credit reservation is not active" });
      }
      reservation.status = "settled";
      reservation.actualMicroUsd = String(body.actualMicroUsd);
      return send(200, {
        settled: true,
        replayed: false,
        reservationId: reservation.id,
        status: "settled",
        chargedMicroUsd: reservation.actualMicroUsd,
        shortfallMicroUsd: "0",
        balance: "1000000",
        ledgerId: `crl_${reservation.id}`,
      });
    }
    const release =
      /^\/internal\/credits\/reservations\/([^/]+)\/release$/.exec(url.pathname);
    if (request.method === "POST" && release) {
      if (state.releaseMode === "error") return send(503, { error: "billing down" });
      const reservation = state.reservations.get(decodeURIComponent(release[1]!));
      if (!reservation) return send(404, { error: "Credit reservation not found" });
      if (reservation.status === "released" || reservation.status === "expired") {
        return send(200, {
          released: true,
          replayed: true,
          reservationId: reservation.id,
          status: reservation.status,
        });
      }
      if (reservation.status !== "reserved") {
        return send(409, { error: "Credit reservation is not active" });
      }
      reservation.status = "released";
      return send(200, {
        released: true,
        replayed: false,
        reservationId: reservation.id,
        status: "released",
      });
    }
    if (request.method === "POST" && url.pathname === "/internal/usage") {
      if (state.usageMode === "error") return send(503, { error: "billing down" });
      const key = String(body.idempotencyKey);
      const existing = state.usageByKey.get(key);
      if (existing) {
        return send(200, {
          accepted: true,
          duplicate: true,
          creditsCharged: existing.charged,
          balance: existing.balance,
          shortfall: "0",
        });
      }
      const charged = BigInt(String(body.quantity));
      const balance = 1_000_000n - charged;
      state.usageByKey.set(key, {
        charged: charged.toString(),
        balance: balance.toString(),
      });
      return send(200, {
        accepted: true,
        duplicate: false,
        creditsCharged: charged.toString(),
        balance: balance.toString(),
        shortfall: "0",
      });
    }
    return send(404, { error: "not found" });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Fake billing failed to listen");
  return {
    url: `http://127.0.0.1:${address.port}`,
    state,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function context(
  env: Record<string, string | undefined>,
  environment = "test",
  pool: unknown = {},
) {
  return {
    config: {
      environment,
      frontendUrl: "http://localhost:3032",
      env,
    },
    pool,
  } as never;
}

function billingEnv(
  url: string,
  extra: Record<string, string | undefined> = {},
) {
  return {
    OPENROUTER_API_KEY: "test-key",
    BILLING_SERVICE_URL: url,
    BILLING_SERVICE_SECRET: BILLING_SECRET,
    BILLING_SNAPSHOT_SECRET: SNAPSHOT_SECRET,
    CAPTION_ASSIST_MODEL_PRICING_JSON: DEFAULT_PRICING,
    ...extra,
  };
}

function installFetch(
  billingUrl: string,
  providerHandler: (
    url: string,
    init: RequestInit | undefined,
    body: Record<string, any> | undefined,
  ) => Response | Promise<Response>,
) {
  const originalFetch = globalThis.fetch.bind(globalThis);
  const providerCalls: Array<{
    url: string;
    body: Record<string, any> | undefined;
    headers: Headers;
  }> = [];
  globalThis.fetch = (async (
    input: string | URL | Request,
    init?: RequestInit,
  ) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    if (url.startsWith(billingUrl)) return originalFetch(input, init);
    const headers = new Headers(init?.headers);
    const body =
      typeof init?.body === "string"
        ? (JSON.parse(init.body) as Record<string, any>)
        : undefined;
    providerCalls.push({ url, body, headers });
    return providerHandler(url, init, body);
  }) as typeof fetch;
  return {
    providerCalls,
    restore: () => {
      globalThis.fetch = originalFetch;
    },
  };
}

function providerJson(
  content: string,
  usage: Record<string, unknown> | null | undefined = {
    prompt_tokens: 10,
    completion_tokens: 20,
    total_tokens: 30,
    cost: 0.000003,
  },
  model = "openai/gpt-4o-mini",
) {
  return new Response(
    JSON.stringify({
      model,
      choices: [{ message: { content } }],
      ...(usage ? { usage } : {}),
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

function billingRequests(
  state: { requests: RecordedBillingRequest[] },
  path: string,
) {
  return state.requests.filter((request) => request.path === path);
}

async function withCaptionDb(run: (pool: Pool) => Promise<void>) {
  assert.ok(CAPTION_TEST_DATABASE, "Set CORE_CAPTION_TEST_DATABASE_URL");
  const db = await isolatedDatabase(CAPTION_TEST_DATABASE, "caption_billing", [
    "Organization",
    "CaptionGenerationOperation",
  ]);
  try {
    await db.pool.query(
      `INSERT INTO "Organization"(id,name,slug,"ownerId","createdAt","updatedAt")
       VALUES('org_caption','Caption Org','caption-org','owner-caption',NOW(),NOW())`,
    );
    await run(db.pool);
  } finally {
    await db.close();
  }
}

test("caption model pricing config validates per-model rates, bounds and 15% default markup", () => {
  const config = captionBillingConfig({
    CAPTION_ASSIST_MODEL_PRICING_JSON: DEFAULT_PRICING,
  });
  assert.equal(config.markupBps, 1500);
  const pricing = resolveCaptionModelPricing(config, "openai/gpt-4o-mini");
  assert.equal(pricing.inputMicroUsdPerMillion, 150000n);
  assert.equal(pricing.outputMicroUsdPerMillion, 600000n);
  assert.equal(pricing.imageInputTokens, 2000n);
  assert.equal(pricing.maxInputTokens, 12000n);
  assert.equal(pricing.maxOutputTokens, 1800n);
  assert.throws(
    () => resolveCaptionModelPricing(config, "unsupported/model"),
    (error: unknown) =>
      error instanceof Error &&
      (error as { code?: string }).code === "caption_pricing_unavailable",
  );
  assert.throws(
    () =>
      captionBillingConfig({
        CAPTION_ASSIST_MODEL_PRICING_JSON: "{not json",
      }),
    /must be valid JSON/,
  );
  assert.throws(
    () =>
      captionBillingConfig({
        CAPTION_ASSIST_MODEL_PRICING_JSON: JSON.stringify({
          model: {
            inputMicroUsdPerMillion: 1,
            outputMicroUsdPerMillion: 1,
            maxInputTokens: 100,
            maxOutputTokens: 100,
            extra: 1,
          },
        }),
      }),
    /unknown field extra/,
  );
});

test("preflight reserves a bounded verifiable upper cost and rejects unsupported images or oversized input", () => {
  const config = captionBillingConfig({
    CAPTION_ASSIST_MODEL_PRICING_JSON: DEFAULT_PRICING,
  });
  const pricing = resolveCaptionModelPricing(config, "openai/gpt-4o-mini");
  const preflight = preflightCaptionGeneration({
    pricing,
    markupBps: config.markupBps,
    mode: "base",
    textBytes: 100,
    imageCount: 2,
  });
  // (100 bytes + 64 overhead + 2*2000 image tokens) at $0.15/M = 625 micro-USD
  // input; 700 output tokens at $0.60/M = 420 micro-USD; 15% markup = 1202.
  assert.equal(preflight.inputUpperBoundTokens, 4164n);
  assert.equal(preflight.baseUpperBoundMicroUsd, 1045n);
  assert.equal(preflight.billedUpperBoundMicroUsd, 1202n);
  assert.equal(preflight.reservedMicroUsd, 1202n);
  assert.equal(preflight.pricingBasis.requestMaxOutputTokens, "700");
  assert.equal(preflight.pricingBasis.maxOutputTokens, "1800");

  const tailor = preflightCaptionGeneration({
    pricing,
    markupBps: config.markupBps,
    mode: "tailor",
    textBytes: 100,
    imageCount: 0,
  });
  assert.equal(tailor.requestMaxOutputTokens, 1800n);
  assert.equal(tailor.baseUpperBoundMicroUsd, 25n + 1080n);

  const noImagePricing = captionBillingConfig({
    CAPTION_ASSIST_MODEL_PRICING_JSON: JSON.stringify({
      "openai/gpt-4o-mini": {
        inputMicroUsdPerMillion: 150000,
        outputMicroUsdPerMillion: 600000,
        maxInputTokens: 12000,
        maxOutputTokens: 1800,
      },
    }),
  });
  assert.throws(
    () =>
      preflightCaptionGeneration({
        pricing: resolveCaptionModelPricing(noImagePricing, "openai/gpt-4o-mini"),
        markupBps: 1500,
        mode: "base",
        textBytes: 100,
        imageCount: 1,
      }),
    (error: unknown) =>
      error instanceof Error &&
      (error as { code?: string }).code === "caption_pricing_unavailable",
  );
  assert.throws(
    () =>
      preflightCaptionGeneration({
        pricing,
        markupBps: 1500,
        mode: "base",
        textBytes: 20_000,
        imageCount: 0,
      }),
    (error: unknown) =>
      error instanceof Error &&
      (error as { code?: string }).code === "caption_input_too_large",
  );
});

test("resolveCaptionCharge uses measured cost or configured rates and leaves unknown usage unresolved", () => {
  const basis: CaptionPricingBasis = {
    version: "caption-assist-v2",
    meterKey: "growth_ai_cost",
    markupBps: 1500,
    model: "openai/gpt-4o-mini",
    inputMicroUsdPerMillion: "150000",
    outputMicroUsdPerMillion: "600000",
    imageInputTokens: "2000",
    maxInputTokens: "12000",
    maxOutputTokens: "1800",
    requestMaxOutputTokens: "700",
  };
  assert.deepEqual(
    resolveCaptionCharge(
      {
        costUsd: 0.000003,
        inputTokens: 10,
        outputTokens: 20,
        totalTokens: 30,
        model: "openai/gpt-4o-mini",
      },
      basis,
    ),
    {
      resolved: true,
      baseMicroUsd: 3n,
      billedMicroUsd: 4n,
      costSource: "provider_reported_cost",
    },
  );
  assert.deepEqual(
    resolveCaptionCharge(
      {
        costUsd: null,
        inputTokens: 1000,
        outputTokens: 500,
        totalTokens: 1500,
        model: "openai/gpt-4o-mini",
      },
      basis,
    ),
    {
      resolved: true,
      baseMicroUsd: 450n,
      billedMicroUsd: 518n,
      costSource: "configured_token_rates",
    },
  );
  assert.deepEqual(
    resolveCaptionCharge(
      {
        costUsd: null,
        inputTokens: 1000,
        outputTokens: 500,
        totalTokens: 1500,
        model: "other/model",
      },
      basis,
    ),
    {
      resolved: false,
      baseMicroUsd: null,
      billedMicroUsd: null,
      costSource: "unresolved_usage",
    },
  );
  assert.deepEqual(
    resolveCaptionCharge(
      {
        costUsd: null,
        inputTokens: null,
        outputTokens: null,
        totalTokens: null,
        model: "openai/gpt-4o-mini",
      },
      basis,
    ),
    {
      resolved: false,
      baseMicroUsd: null,
      billedMicroUsd: null,
      costSource: "unresolved_usage",
    },
  );
});

test(
  "managed caption generation reserves bounded preflight cost, settles measured cost with 15% markup once and replays safely",
  { skip: !CAPTION_TEST_DATABASE, timeout: 30000 },
  async () => {
    await withCaptionDb(async (pool) => {
      const billing = await startFakeBilling();
      const fetchMock = installFetch(billing.url, () =>
        providerJson("Fresh caption", {
          prompt_tokens: 10,
          completion_tokens: 20,
          total_tokens: 30,
          cost: 0.000003,
        }),
      );
      try {
        const result = await generateCaptionDrafts(
          context(billingEnv(billing.url), "test", pool),
          "org_caption",
          baseRequest,
          { operationKey: "caption-op-0001" },
        );
        assert.equal(result.provider, "model");
        assert.equal(result.captions[0]?.caption, "Fresh caption");
        assert.equal(fetchMock.providerCalls.length, 1);
        assert.equal(fetchMock.providerCalls[0]?.body?.max_tokens, 700);
        assert.deepEqual(fetchMock.providerCalls[0]?.body?.usage, {
          include: true,
        });
        assert.equal(
          fetchMock.providerCalls[0]?.headers.get("authorization"),
          "Bearer test-key",
        );
        assert.ok(result.billing);
        assert.equal(result.billing.status, "settled");
        assert.equal(result.billing.reference, "caption:org_caption:caption-op-0001");
        assert.equal(result.billing.providerCostMicroUsd, "3");
        assert.equal(result.billing.billedMicroUsd, "4");
        assert.equal(result.billing.chargedMicroUsd, "4");
        assert.equal(result.billing.shortfallMicroUsd, "0");
        assert.equal(result.billing.markupBps, 1500);
        assert.equal(result.billing.costSource, "provider_reported_cost");
        assert.equal(result.billing.settlementMethod, "reservation");

        const reserves = billingRequests(billing.state, "/internal/credits/reserve");
        const settles = billing.state.requests.filter((request) =>
          request.path.endsWith("/settle"),
        );
        const releases = billing.state.requests.filter((request) =>
          request.path.endsWith("/release"),
        );
        assert.equal(reserves.length, 1);
        assert.equal(settles.length, 1);
        assert.equal(releases.length, 0);

        const reserve = reserves[0]!;
        assert.ok(reserve.authority);
        assert.equal(reserve.body.product, "growth");
        assert.equal(reserve.body.tenantId, "org_caption");
        assert.equal(reserve.body.workspaceId, "org_caption");
        assert.equal(reserve.body.idempotencyKey, "caption:org_caption:caption-op-0001");
        assert.equal(reserve.body.reference, "caption:org_caption:caption-op-0001");
        assert.equal(reserve.body.metadata.orgId, "org_caption");
        assert.equal(reserve.body.metadata.workspaceId, "org_caption");
        assert.equal(reserve.body.metadata.fundingSource, "managed");
        assert.equal(reserve.body.metadata.pricingBasis.markupBps, 1500);
        assert.equal(reserve.body.metadata.pricingBasis.meterKey, "growth_ai_cost");
        assert.equal(reserve.body.metadata.pricingBasis.model, "openai/gpt-4o-mini");
        assert.equal(reserve.body.metadata.pricingBasis.requestMaxOutputTokens, "700");
        assert.equal(reserve.body.metadata.pricingBasis.maxOutputTokens, "1800");
        assert.equal(reserve.body.metadata.pricingBasis.imageInputTokens, "2000");
        assert.ok(Number(reserve.body.amountMicroUsd) > 483);
        assert.ok(Number(reserve.body.amountMicroUsd) < 50_000);

        const settle = settles[0]!;
        assert.equal(settle.body.product, "growth");
        assert.equal(settle.body.tenantId, "org_caption");
        assert.equal(settle.body.workspaceId, "org_caption");
        assert.equal(settle.body.actualMicroUsd, "4");
        assert.equal(settle.body.meterKey, "growth_ai_cost");
        assert.equal(settle.body.reference, "caption:org_caption:caption-op-0001");
        assert.equal(settle.body.metadata.providerCostMicroUsd, "3");
        assert.equal(settle.body.metadata.billedMicroUsd, "4");
        assert.equal(settle.body.metadata.pricingBasis.markupBps, 1500);
        assert.equal(settle.body.metadata.costSource, "provider_reported_cost");

        const row = (
          await pool.query(
            `SELECT status, "settlementStatus", "providerResult", receipt,
                    "providerCostMicroUsd", "billedMicroUsd", "costSource"
               FROM "CaptionGenerationOperation"`,
          )
        ).rows[0];
        assert.equal(row.status, "SETTLED");
        assert.equal(row.settlementStatus, "settled");
        assert.equal(row.providerResult.captions[0].caption, "Fresh caption");
        assert.equal(row.receipt.status, "settled");
        assert.equal(row.receipt.chargedMicroUsd, "4");
        assert.equal(row.providerCostMicroUsd, "3");
        assert.equal(row.billedMicroUsd, "4");
        assert.equal(row.costSource, "provider_reported_cost");

        const replay = await generateCaptionDrafts(
          context(billingEnv(billing.url), "test", pool),
          "org_caption",
          baseRequest,
          { operationKey: "caption-op-0001" },
        );
        assert.equal(replay.captions[0]?.caption, "Fresh caption");
        assert.equal(replay.billing?.status, "settled");
        assert.equal(replay.billing?.chargedMicroUsd, "4");
        assert.equal(fetchMock.providerCalls.length, 1);
        assert.equal(
          billing.state.requests.filter((request) => request.path.endsWith("/settle"))
            .length,
          1,
        );

        await assert.rejects(
          () =>
            generateCaptionDrafts(
              context(billingEnv(billing.url), "test", pool),
              "org_caption",
              { ...baseRequest, direction: "different direction" },
              { operationKey: "caption-op-0001" },
            ),
          (error: unknown) =>
            error instanceof Error &&
            (error as { status?: number }).status === 409 &&
            (error as { code?: string }).code === "caption_request_conflict",
        );
        assert.equal(fetchMock.providerCalls.length, 1);
      } finally {
        fetchMock.restore();
        await billing.close();
      }
    });
  },
);

test(
  "configured token rates settle recorded usage with exact 15% markup and tailor uses the configured output bound",
  { skip: !CAPTION_TEST_DATABASE, timeout: 30000 },
  async () => {
    await withCaptionDb(async (pool) => {
      const billing = await startFakeBilling();
      const fetchMock = installFetch(billing.url, () =>
        providerJson(
          "Token priced caption",
          {
            prompt_tokens: 1000,
            completion_tokens: 500,
            total_tokens: 1500,
          },
          "openai/gpt-4o-mini",
        ),
      );
      try {
        const priced = await generateCaptionDrafts(
          context(billingEnv(billing.url), "test", pool),
          "org_caption",
          baseRequest,
          { operationKey: "caption-op-token-rates" },
        );
        assert.equal(priced.billing?.status, "settled");
        assert.equal(priced.billing?.costSource, "configured_token_rates");
        assert.equal(priced.billing?.providerCostMicroUsd, "450");
        assert.equal(priced.billing?.billedMicroUsd, "518");
        assert.equal(priced.billing?.chargedMicroUsd, "518");
        assert.equal(priced.billing?.markupBps, 1500);
        const settle = billing.state.requests.find((request) =>
          request.path.endsWith("/settle"),
        );
        assert.equal(settle?.body.actualMicroUsd, "518");
        assert.equal(settle?.body.metadata.providerCostMicroUsd, "450");

        const tailor = await generateCaptionDrafts(
          context(billingEnv(billing.url), "test", pool),
          "org_caption",
          {
            mode: "tailor",
            direction: "tailor this",
            accounts: [{ accountId: "ig", handle: "@coffee", platform: "INSTAGRAM" }],
          },
          { operationKey: "caption-op-tailor" },
        );
        assert.equal(tailor.provider, "model");
        assert.equal(fetchMock.providerCalls[1]?.body?.max_tokens, 1800);
      } finally {
        fetchMock.restore();
        await billing.close();
      }
    });
  },
);

test(
  "unknown provider usage remains unresolved for reconciliation without fabricating a charge",
  { skip: !CAPTION_TEST_DATABASE, timeout: 30000 },
  async () => {
    await withCaptionDb(async (pool) => {
      const billing = await startFakeBilling();
      const fetchMock = installFetch(billing.url, () =>
        providerJson("Unmeasured caption", null),
      );
      try {
        const result = await generateCaptionDrafts(
          context(billingEnv(billing.url), "test", pool),
          "org_caption",
          baseRequest,
          { operationKey: "caption-op-unknown-usage" },
        );
        assert.equal(result.provider, "model");
        assert.equal(result.captions[0]?.caption, "Unmeasured caption");
        assert.equal(result.billing?.status, "unresolved_cost");
        assert.equal(result.billing?.costSource, "unresolved_usage");
        assert.equal(result.billing?.providerCostMicroUsd, null);
        assert.equal(result.billing?.billedMicroUsd, null);
        assert.equal(result.billing?.chargedMicroUsd, null);
        assert.equal(result.billing?.shortfallMicroUsd, null);
        assert.equal(result.billing?.reconciliationRequired, true);
        assert.equal(
          billing.state.requests.filter((request) => request.path.endsWith("/settle"))
            .length,
          0,
        );
        const releases = billing.state.requests.filter((request) =>
          request.path.endsWith("/release"),
        );
        assert.equal(releases.length, 1);
        assert.equal(releases[0]?.body.reason, "unresolved_usage");
        assert.equal(
          billing.state.reservations.get("crr_test_1")?.status,
          "released",
        );

        const row = (
          await pool.query(
            `SELECT status, "settlementStatus", "reconciliationRequired", receipt
               FROM "CaptionGenerationOperation"`,
          )
        ).rows[0];
        assert.equal(row.status, "UNRESOLVED_COST");
        assert.equal(row.settlementStatus, "unresolved_cost");
        assert.equal(row.reconciliationRequired, true);
        assert.equal(row.receipt.status, "unresolved_cost");
        assert.equal(row.receipt.chargedMicroUsd, null);

        const replay = await generateCaptionDrafts(
          context(billingEnv(billing.url), "test", pool),
          "org_caption",
          baseRequest,
          { operationKey: "caption-op-unknown-usage" },
        );
        assert.equal(replay.captions[0]?.caption, "Unmeasured caption");
        assert.equal(replay.billing?.status, "unresolved_cost");
        assert.equal(fetchMock.providerCalls.length, 1);
        assert.equal(
          billing.state.requests.filter((request) => request.path.endsWith("/release"))
            .length,
          1,
        );
      } finally {
        fetchMock.restore();
        await billing.close();
      }
    });
  },
);

test(
  "missing model pricing or oversized requests are rejected before provider I/O",
  { skip: !CAPTION_TEST_DATABASE, timeout: 30000 },
  async () => {
    await withCaptionDb(async (pool) => {
      const billing = await startFakeBilling();
      const fetchMock = installFetch(billing.url, () =>
        providerJson("Should not be called"),
      );
      try {
        await assert.rejects(
          () =>
            generateCaptionDrafts(
              context(
                billingEnv(billing.url, {
                  CAPTION_ASSIST_MODEL_PRICING_JSON: "{}",
                }),
                "test",
                pool,
              ),
              "org_caption",
              baseRequest,
              { operationKey: "caption-op-no-pricing" },
            ),
          (error: unknown) =>
            error instanceof Error &&
            (error as { status?: number }).status === 503 &&
            (error as { code?: string }).code === "caption_pricing_unavailable",
        );
        assert.equal(fetchMock.providerCalls.length, 0);
        assert.equal(
          billingRequests(billing.state, "/internal/credits/reserve").length,
          0,
        );

        const tinyInputPricing = JSON.stringify({
          "openai/gpt-4o-mini": {
            inputMicroUsdPerMillion: 150000,
            outputMicroUsdPerMillion: 600000,
            maxInputTokens: 10,
            maxOutputTokens: 1800,
          },
        });
        await assert.rejects(
          () =>
            generateCaptionDrafts(
              context(
                billingEnv(billing.url, {
                  CAPTION_ASSIST_MODEL_PRICING_JSON: tinyInputPricing,
                }),
                "test",
                pool,
              ),
              "org_caption",
              baseRequest,
              { operationKey: "caption-op-too-large" },
            ),
          (error: unknown) =>
            error instanceof Error &&
            (error as { status?: number }).status === 400 &&
            (error as { code?: string }).code === "caption_input_too_large",
        );
        assert.equal(fetchMock.providerCalls.length, 0);
        assert.equal(
          billingRequests(billing.state, "/internal/credits/reserve").length,
          0,
        );
      } finally {
        fetchMock.restore();
        await billing.close();
      }
    });
  },
);

test(
  "settlement timeout stays durably pending, retry returns stored captions without provider work and worker settles once",
  { skip: !CAPTION_TEST_DATABASE, timeout: 30000 },
  async () => {
    await withCaptionDb(async (pool) => {
      const billing = await startFakeBilling();
      billing.state.settleMode = "error";
      const fetchMock = installFetch(billing.url, () =>
        providerJson("Paid caption"),
      );
      try {
        await assert.rejects(
          () =>
            generateCaptionDrafts(
              context(billingEnv(billing.url), "test", pool),
              "org_caption",
              baseRequest,
              { operationKey: "caption-op-settle-fail" },
            ),
          (error: unknown) =>
            error instanceof Error && (error as { status?: number }).status === 503,
        );
        assert.equal(fetchMock.providerCalls.length, 1);
        let row = (
          await pool.query(
            `SELECT status, "settlementStatus", "providerResult",
                    "providerCostMicroUsd", "billedMicroUsd", "settlementAttempts"
               FROM "CaptionGenerationOperation"`,
          )
        ).rows[0];
        assert.equal(row.status, "SETTLEMENT_PENDING");
        assert.equal(row.settlementStatus, "pending");
        assert.equal(row.providerResult.captions[0].caption, "Paid caption");
        assert.equal(row.providerCostMicroUsd, "3");
        assert.equal(row.billedMicroUsd, "4");
        assert.equal(row.settlementAttempts, 1);
        assert.equal(
          billing.state.reservations.get("crr_test_1")?.status,
          "reserved",
        );

        const replayPending = await generateCaptionDrafts(
          context(billingEnv(billing.url), "test", pool),
          "org_caption",
          baseRequest,
          { operationKey: "caption-op-settle-fail" },
        );
        assert.equal(replayPending.provider, "model");
        assert.equal(replayPending.captions[0]?.caption, "Paid caption");
        assert.equal(replayPending.billing?.status, "pending_settlement");
        assert.equal(fetchMock.providerCalls.length, 1);

        billing.state.settleMode = "ok";
        await pool.query(
          `UPDATE "CaptionGenerationOperation"
              SET "nextAttemptAt"=NOW()-INTERVAL '1 second'`,
        );
        const client = captionBillingClient(billingEnv(billing.url));
        assert.ok(client);
        const recovered = await recoverPendingCaptionSettlements(pool, client, undefined, 10);
        assert.equal(recovered.settled, 1);
        assert.equal(recovered.failed, 0);
        row = (
          await pool.query(
            `SELECT status, "settlementStatus", receipt, "settlementMethod"
               FROM "CaptionGenerationOperation"`,
          )
        ).rows[0];
        assert.equal(row.status, "SETTLED");
        assert.equal(row.settlementStatus, "settled");
        assert.equal(row.settlementMethod, "reservation");
        assert.equal(row.receipt.status, "settled");
        assert.equal(row.receipt.chargedMicroUsd, "4");
        assert.equal(fetchMock.providerCalls.length, 1);

        const replaySettled = await generateCaptionDrafts(
          context(billingEnv(billing.url), "test", pool),
          "org_caption",
          baseRequest,
          { operationKey: "caption-op-settle-fail" },
        );
        assert.equal(replaySettled.captions[0]?.caption, "Paid caption");
        assert.equal(replaySettled.billing?.status, "settled");
        assert.equal(replaySettled.billing?.chargedMicroUsd, "4");
        assert.equal(fetchMock.providerCalls.length, 1);
        assert.equal(
          billing.state.requests.filter((request) => request.path.endsWith("/settle"))
            .length,
          3,
        );
      } finally {
        fetchMock.restore();
        await billing.close();
      }
    });
  },
);

test(
  "reservation expiry keeps the settled intent through the idempotent usage fallback",
  { skip: !CAPTION_TEST_DATABASE, timeout: 30000 },
  async () => {
    await withCaptionDb(async (pool) => {
      const billing = await startFakeBilling();
      billing.state.settleMode = "expired";
      const fetchMock = installFetch(billing.url, () =>
        providerJson("Expired reservation caption"),
      );
      try {
        const result = await generateCaptionDrafts(
          context(billingEnv(billing.url), "test", pool),
          "org_caption",
          baseRequest,
          { operationKey: "caption-op-expired" },
        );
        assert.equal(result.billing?.status, "settled");
        assert.equal(result.billing?.settlementMethod, "usage_fallback");
        assert.equal(result.billing?.providerCostMicroUsd, "3");
        assert.equal(result.billing?.billedMicroUsd, "4");
        assert.equal(result.billing?.chargedMicroUsd, "4");
        assert.equal(result.billing?.shortfallMicroUsd, "0");
        assert.equal(result.billing?.ledgerId, null);
        assert.equal(
          billing.state.reservations.get("crr_test_1")?.status,
          "expired",
        );
        const usageCalls = billingRequests(billing.state, "/internal/usage");
        assert.equal(usageCalls.length, 1);
        assert.equal(usageCalls[0]?.body.meterKey, "growth_ai_cost");
        assert.equal(usageCalls[0]?.body.quantity, "4");
        assert.equal(
          usageCalls[0]?.body.idempotencyKey,
          "caption-settlement:crr_test_1",
        );
        const row = (
          await pool.query(
            `SELECT status, "settlementMethod", receipt
               FROM "CaptionGenerationOperation"`,
          )
        ).rows[0];
        assert.equal(row.status, "SETTLED");
        assert.equal(row.settlementMethod, "usage_fallback");
        assert.equal(row.receipt.chargedMicroUsd, "4");

        const replay = await generateCaptionDrafts(
          context(billingEnv(billing.url), "test", pool),
          "org_caption",
          baseRequest,
          { operationKey: "caption-op-expired" },
        );
        assert.equal(replay.billing?.status, "settled");
        assert.equal(replay.billing?.settlementMethod, "usage_fallback");
        assert.equal(fetchMock.providerCalls.length, 1);
        assert.equal(
          billingRequests(billing.state, "/internal/usage").length,
          1,
        );
      } finally {
        fetchMock.restore();
        await billing.close();
      }
    });
  },
);

test(
  "ambiguous provider timeout is marked for reconciliation without releasing funds or repeating provider work",
  { skip: !CAPTION_TEST_DATABASE, timeout: 30000 },
  async () => {
    await withCaptionDb(async (pool) => {
      const billing = await startFakeBilling();
      const fetchMock = installFetch(billing.url, () => {
        throw new DOMException("The operation was aborted", "TimeoutError");
      });
      try {
        await assert.rejects(
          () =>
            generateCaptionDrafts(
              context(billingEnv(billing.url), "test", pool),
              "org_caption",
              baseRequest,
              { operationKey: "caption-op-ambiguous" },
            ),
          (error: unknown) =>
            error instanceof Error &&
            (error as { status?: number }).status === 503 &&
            (error as { code?: string }).code === "caption_provider_ambiguous",
        );
        assert.equal(fetchMock.providerCalls.length, 1);
        assert.equal(
          billing.state.requests.filter((request) => request.path.endsWith("/release"))
            .length,
          0,
        );
        assert.equal(
          billing.state.reservations.get("crr_test_1")?.status,
          "reserved",
        );
        const row = (
          await pool.query(
            `SELECT status, "settlementStatus", "reconciliationRequired"
               FROM "CaptionGenerationOperation"`,
          )
        ).rows[0];
        assert.equal(row.status, "PROVIDER_AMBIGUOUS");
        assert.equal(row.settlementStatus, "reconciliation_required");
        assert.equal(row.reconciliationRequired, true);

        await assert.rejects(
          () =>
            generateCaptionDrafts(
              context(billingEnv(billing.url), "test", pool),
              "org_caption",
              baseRequest,
              { operationKey: "caption-op-ambiguous" },
            ),
          (error: unknown) =>
            error instanceof Error &&
            (error as { status?: number }).status === 409 &&
            (error as { code?: string }).code === "caption_provider_ambiguous",
        );
        assert.equal(fetchMock.providerCalls.length, 1);
        assert.equal(
          billing.state.requests.filter((request) => request.path.endsWith("/release"))
            .length,
          0,
        );
      } finally {
        fetchMock.restore();
        await billing.close();
      }
    });
  },
);

test(
  "definitive provider failure releases the hold, blocks same-key replay and allows a new key",
  { skip: !CAPTION_TEST_DATABASE, timeout: 30000 },
  async () => {
    await withCaptionDb(async (pool) => {
      const billing = await startFakeBilling();
      let providerAttempt = 0;
      const fetchMock = installFetch(billing.url, () => {
        providerAttempt += 1;
        if (providerAttempt === 1) {
          return new Response(
            JSON.stringify({ error: { message: "upstream failed" } }),
            {
              status: 500,
              headers: { "content-type": "application/json" },
            },
          );
        }
        return providerJson("Retried caption");
      });
      try {
        const failed = await generateCaptionDrafts(
          context(billingEnv(billing.url), "test", pool),
          "org_caption",
          baseRequest,
          { operationKey: "caption-op-retry-fail" },
        );
        assert.equal(failed.provider, "local");
        assert.equal(failed.billing, undefined);
        assert.equal(fetchMock.providerCalls.length, 1);
        const releases = billing.state.requests.filter((request) =>
          request.path.endsWith("/release"),
        );
        assert.equal(releases.length, 1);
        assert.equal(releases[0]?.body.reason, "caption_assist_unavailable");
        assert.equal(
          billing.state.reservations.get("crr_test_1")?.status,
          "released",
        );
        const row = (
          await pool.query(
            `SELECT status, "settlementStatus" FROM "CaptionGenerationOperation"`,
          )
        ).rows[0];
        assert.equal(row.status, "RELEASED");
        assert.equal(row.settlementStatus, "released");

        await assert.rejects(
          () =>
            generateCaptionDrafts(
              context(billingEnv(billing.url), "test", pool),
              "org_caption",
              baseRequest,
              { operationKey: "caption-op-retry-fail" },
            ),
          (error: unknown) =>
            error instanceof Error &&
            (error as { status?: number }).status === 409 &&
            (error as { code?: string }).code === "caption_request_replayed",
        );
        assert.equal(fetchMock.providerCalls.length, 1);

        const retried = await generateCaptionDrafts(
          context(billingEnv(billing.url), "test", pool),
          "org_caption",
          baseRequest,
          { operationKey: "caption-op-retry-new" },
        );
        assert.equal(retried.provider, "model");
        assert.equal(retried.billing?.status, "settled");
        assert.equal(retried.billing?.chargedMicroUsd, "4");
        assert.equal(fetchMock.providerCalls.length, 2);
        assert.equal(
          billing.state.requests.filter((request) => request.path.endsWith("/settle"))
            .length,
          1,
        );
        assert.equal(
          billing.state.requests.filter((request) => request.path.endsWith("/release"))
            .length,
          1,
        );
      } finally {
        fetchMock.restore();
        await billing.close();
      }
    });
  },
);

test(
  "worker marks stale in-flight caption operations ambiguous without provider work",
  { skip: !CAPTION_TEST_DATABASE, timeout: 30000 },
  async () => {
    await withCaptionDb(async (pool) => {
      const billing = await startFakeBilling();
      try {
        await pool.query(
          `INSERT INTO "CaptionGenerationOperation"(
             id, "orgId", "operationKey", reference, "requestHash", mode, model,
             status, "settlementStatus", "reconciliationRequired",
             "reserveMicroUsd", "pricingBasis", "providerStartedAt",
             "nextAttemptAt", "createdAt", "updatedAt"
           ) VALUES(
             'op_stale','org_caption','caption-op-stale','caption:org_caption:caption-op-stale',
             'hash','base','openai/gpt-4o-mini','PROVIDER_IN_FLIGHT','none',false,
             '500','{}'::jsonb,NOW()-INTERVAL '2 minutes',NOW(),NOW(),NOW()
           )`,
        );
        const client = captionBillingClient(billingEnv(billing.url));
        assert.ok(client);
        const recovered = await recoverPendingCaptionSettlements(pool, client, undefined, 10);
        assert.equal(recovered.ambiguous, 1);
        assert.equal(recovered.settled, 0);
        const row = (
          await pool.query(
            `SELECT status, "settlementStatus", "reconciliationRequired", "lastError"
               FROM "CaptionGenerationOperation" WHERE id='op_stale'`,
          )
        ).rows[0];
        assert.equal(row.status, "PROVIDER_AMBIGUOUS");
        assert.equal(row.settlementStatus, "reconciliation_required");
        assert.equal(row.reconciliationRequired, true);
        assert.equal(row.lastError, "provider_outcome_ambiguous");
        assert.equal(billing.state.requests.length, 0);
      } finally {
        await billing.close();
      }
    });
  },
);

test("unmanaged model calls stay exempt from wallet charging when billing is not configured", async () => {
  const fetchMock = installFetch("http://127.0.0.1:1", () =>
    providerJson("Unmanaged caption"),
  );
  try {
    const model = await generateCaptionDrafts(
      context({ OPENROUTER_API_KEY: "test-key" }),
      "org_caption",
      baseRequest,
    );
    assert.equal(model.provider, "model");
    assert.equal(model.captions[0]?.caption, "Unmanaged caption");
    assert.equal(model.billing, undefined);

    const local = await generateCaptionDrafts(
      context({}),
      "org_caption",
      baseRequest,
    );
    assert.equal(local.provider, "local");
    assert.equal(local.billing, undefined);
  } finally {
    fetchMock.restore();
  }
});

test("included remote transcription stays separate from caption billing", async () => {
  const billing = await startFakeBilling();
  const fetchMock = installFetch(billing.url, () =>
    new Response(JSON.stringify({ text: "friendly voice direction" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
  );
  try {
    const transcript = await transcribeCaptionDirection(
      context(
        billingEnv(billing.url, {
          CAPTION_ASSIST_TRANSCRIBE_URL:
            "https://transcribe.example/v1/audio/transcriptions",
          CAPTION_ASSIST_TRANSCRIBE_API_KEY: "transcribe-key",
        }),
      ),
      Buffer.from("audio-bytes"),
      "audio/webm",
    );
    assert.equal(transcript, "friendly voice direction");
    assert.equal(fetchMock.providerCalls.length, 1);
    assert.equal(billing.state.requests.length, 0);
  } finally {
    fetchMock.restore();
    await billing.close();
  }
});
