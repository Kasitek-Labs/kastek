import test from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import {
  generateCaptionDrafts,
  transcribeCaptionDirection,
} from "../src/services/caption-assist.js";
import type { CaptionAssistRequest } from "../src/services/caption-assist.js";

const BILLING_SECRET = "caption-billing-test-secret-0000000000000000";
const SNAPSHOT_SECRET = "caption-snapshot-test-secret-000000000000000";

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
  status: "reserved" | "settled" | "released";
  reservedMicroUsd: string;
  actualMicroUsd?: string;
}

async function startFakeBilling() {
  const state = {
    reserveMode: "ok" as "ok" | "insufficient" | "spend_cap" | "error",
    settleMode: "ok" as "ok" | "error",
    releaseMode: "ok" as "ok" | "error",
    requests: [] as RecordedBillingRequest[],
    reservations: new Map<string, FakeReservation>(),
    byKey: new Map<string, string>(),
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
      if (reservation.status === "released") {
        return send(200, {
          released: true,
          replayed: true,
          reservationId: reservation.id,
          status: "released",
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
) {
  return {
    config: {
      environment,
      frontendUrl: "http://localhost:3032",
      env,
    },
    pool: {},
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
    CAPTION_ASSIST_RESERVATION_MICRO_USD: "2000",
    GROWTH_AI_MARKUP_BPS: "1500",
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

test("managed caption generation reserves with org attribution, applies markup and settles actual provider cost once", async () => {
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
      context(billingEnv(billing.url)),
      "org_caption",
      baseRequest,
      { operationKey: "caption-op-0001" },
    );
    assert.equal(result.provider, "model");
    assert.equal(result.captions[0]?.caption, "Fresh caption");
    assert.equal(fetchMock.providerCalls.length, 1);
    assert.deepEqual(fetchMock.providerCalls[0]?.body?.usage, {
      include: true,
    });
    assert.equal(
      fetchMock.providerCalls[0]?.headers.get("authorization"),
      "Bearer test-key",
    );
    assert.ok(result.billing);
    assert.equal(result.billing.reference, "caption:org_caption:caption-op-0001");
    assert.equal(result.billing.providerCostMicroUsd, "3");
    assert.equal(result.billing.billedMicroUsd, "4");
    assert.equal(result.billing.chargedMicroUsd, "4");
    assert.equal(result.billing.shortfallMicroUsd, "0");
    assert.equal(result.billing.markupBps, 1500);
    assert.equal(result.billing.costSource, "provider_reported_cost");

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
    assert.equal(reserve.body.amountMicroUsd, "2300");
    assert.equal(reserve.body.idempotencyKey, "caption:org_caption:caption-op-0001");
    assert.equal(reserve.body.reference, "caption:org_caption:caption-op-0001");
    assert.equal(reserve.body.metadata.orgId, "org_caption");
    assert.equal(reserve.body.metadata.workspaceId, "org_caption");
    assert.equal(reserve.body.metadata.fundingSource, "managed");
    assert.equal(reserve.body.metadata.pricingBasis.markupBps, 1500);
    assert.equal(reserve.body.metadata.pricingBasis.meterKey, "growth_ai_cost");

    const settle = settles[0]!;
    assert.equal(settle.body.product, "growth");
    assert.equal(settle.body.tenantId, "org_caption");
    assert.equal(settle.body.workspaceId, "org_caption");
    assert.equal(settle.body.actualMicroUsd, "4");
    assert.equal(settle.body.meterKey, "growth_ai_cost");
    assert.equal(settle.body.reference, "caption:org_caption:caption-op-0001");
    assert.equal(settle.body.metadata.orgId, "org_caption");
    assert.equal(settle.body.metadata.providerCostMicroUsd, "3");
    assert.equal(settle.body.metadata.billedMicroUsd, "4");
    assert.equal(settle.body.metadata.pricingBasis.markupBps, 1500);
    assert.equal(settle.body.metadata.costSource, "provider_reported_cost");
  } finally {
    fetchMock.restore();
    await billing.close();
  }
});

test("zero or insufficient credit denies before the provider call", async () => {
  const billing = await startFakeBilling();
  billing.state.reserveMode = "insufficient";
  const fetchMock = installFetch(billing.url, () =>
    providerJson("Should not be called"),
  );
  try {
    await assert.rejects(
      () =>
        generateCaptionDrafts(
          context(billingEnv(billing.url)),
          "org_caption",
          baseRequest,
          { operationKey: "caption-op-deny" },
        ),
      (error: unknown) =>
        error instanceof Error &&
        (error as { status?: number; code?: string }).status === 403 &&
        (error as { code?: string }).code === "ai_allowance_exhausted",
    );
    assert.equal(fetchMock.providerCalls.length, 0);
    assert.equal(
      billingRequests(billing.state, "/internal/credits/reserve").length,
      1,
    );
    assert.equal(
      billing.state.requests.filter((request) => request.path.endsWith("/settle"))
        .length,
      0,
    );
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

test("spend cap rejection denies before the provider call", async () => {
  const billing = await startFakeBilling();
  billing.state.reserveMode = "spend_cap";
  const fetchMock = installFetch(billing.url, () =>
    providerJson("Should not be called"),
  );
  try {
    await assert.rejects(
      () =>
        generateCaptionDrafts(
          context(billingEnv(billing.url)),
          "org_caption",
          baseRequest,
          { operationKey: "caption-op-cap" },
        ),
      (error: unknown) =>
        error instanceof Error &&
        (error as { status?: number; code?: string }).status === 403 &&
        (error as { code?: string }).code === "spend_cap_exceeded",
    );
    assert.equal(fetchMock.providerCalls.length, 0);
    assert.equal(
      billingRequests(billing.state, "/internal/credits/reserve").length,
      1,
    );
    assert.equal(
      billing.state.requests.filter((request) => request.path.endsWith("/settle"))
        .length,
      0,
    );
  } finally {
    fetchMock.restore();
    await billing.close();
  }
});

test("failed provider releases the reservation and keeps local fallback outside production", async () => {
  const billing = await startFakeBilling();
  const fetchMock = installFetch(
    billing.url,
    () =>
      new Response(JSON.stringify({ error: { message: "upstream failed" } }), {
        status: 500,
        headers: { "content-type": "application/json" },
      }),
  );
  try {
    const result = await generateCaptionDrafts(
      context(billingEnv(billing.url)),
      "org_caption",
      baseRequest,
      { operationKey: "caption-op-fail" },
    );
    assert.equal(result.provider, "local");
    assert.equal(result.captions.length, 1);
    assert.equal(result.billing, undefined);
    assert.equal(fetchMock.providerCalls.length, 1);
    const releases = billing.state.requests.filter((request) =>
      request.path.endsWith("/release"),
    );
    assert.equal(releases.length, 1);
    assert.equal(releases[0]?.body.reason, "caption_assist_unavailable");
    assert.equal(
      billing.state.requests.filter((request) => request.path.endsWith("/settle"))
        .length,
      0,
    );
    assert.equal(
      billing.state.reservations.get("crr_test_1")?.status,
      "released",
    );
  } finally {
    fetchMock.restore();
    await billing.close();
  }
});

test("no provider output releases the reservation and fails in production", async () => {
  const billing = await startFakeBilling();
  const fetchMock = installFetch(billing.url, () => providerJson(""));
  try {
    await assert.rejects(
      () =>
        generateCaptionDrafts(
          context(billingEnv(billing.url), "production"),
          "org_caption",
          baseRequest,
          { operationKey: "caption-op-empty" },
        ),
      (error: unknown) =>
        error instanceof Error &&
        (error as { status?: number; code?: string }).status === 502 &&
        (error as { code?: string }).code === "caption_assist_invalid",
    );
    assert.equal(fetchMock.providerCalls.length, 1);
    const releases = billing.state.requests.filter((request) =>
      request.path.endsWith("/release"),
    );
    assert.equal(releases.length, 1);
    assert.equal(releases[0]?.body.reason, "caption_assist_invalid");
    assert.equal(
      billing.state.requests.filter((request) => request.path.endsWith("/settle"))
        .length,
      0,
    );
    assert.equal(
      billing.state.reservations.get("crr_test_1")?.status,
      "released",
    );
  } finally {
    fetchMock.restore();
    await billing.close();
  }
});

test("settlement failure after provider output keeps the reservation held and blocks replay", async () => {
  const billing = await startFakeBilling();
  billing.state.settleMode = "error";
  const fetchMock = installFetch(billing.url, () =>
    providerJson("Paid caption"),
  );
  try {
    await assert.rejects(
      () =>
        generateCaptionDrafts(
          context(billingEnv(billing.url)),
          "org_caption",
          baseRequest,
          { operationKey: "caption-op-settle-fail" },
        ),
      (error: unknown) =>
        error instanceof Error &&
        (error as { status?: number }).status === 503,
    );
    assert.equal(fetchMock.providerCalls.length, 1);
    assert.equal(
      billing.state.requests.filter((request) => request.path.endsWith("/settle"))
        .length,
      1,
    );
    assert.equal(
      billing.state.requests.filter((request) => request.path.endsWith("/release"))
        .length,
      0,
    );
    assert.equal(
      billing.state.reservations.get("crr_test_1")?.status,
      "reserved",
    );

    billing.state.settleMode = "ok";
    await assert.rejects(
      () =>
        generateCaptionDrafts(
          context(billingEnv(billing.url)),
          "org_caption",
          baseRequest,
          { operationKey: "caption-op-settle-fail" },
        ),
      (error: unknown) =>
        error instanceof Error &&
        (error as { status?: number; code?: string }).status === 409 &&
        (error as { code?: string }).code === "caption_request_replayed",
    );
    assert.equal(fetchMock.providerCalls.length, 1);
    assert.equal(
      billing.state.requests.filter((request) => request.path.endsWith("/settle"))
        .length,
      1,
    );
  } finally {
    fetchMock.restore();
    await billing.close();
  }
});

test("replay of a settled request does not call the provider or debit again", async () => {
  const billing = await startFakeBilling();
  const fetchMock = installFetch(billing.url, () =>
    providerJson("Fresh caption"),
  );
  try {
    const first = await generateCaptionDrafts(
      context(billingEnv(billing.url)),
      "org_caption",
      baseRequest,
      { operationKey: "caption-op-replay" },
    );
    assert.equal(first.billing?.chargedMicroUsd, "4");
    assert.equal(fetchMock.providerCalls.length, 1);
    assert.equal(
      billing.state.requests.filter((request) => request.path.endsWith("/settle"))
        .length,
      1,
    );

    await assert.rejects(
      () =>
        generateCaptionDrafts(
          context(billingEnv(billing.url)),
          "org_caption",
          baseRequest,
          { operationKey: "caption-op-replay" },
        ),
      (error: unknown) =>
        error instanceof Error &&
        (error as { status?: number; code?: string }).status === 409 &&
        (error as { code?: string }).code === "caption_request_replayed",
    );
    assert.equal(fetchMock.providerCalls.length, 1);
    assert.equal(
      billing.state.requests.filter((request) => request.path.endsWith("/settle"))
        .length,
      1,
    );
    assert.equal(
      billing.state.requests.filter((request) => request.path.endsWith("/release"))
        .length,
      0,
    );

    const second = await generateCaptionDrafts(
      context(billingEnv(billing.url)),
      "org_caption",
      baseRequest,
      { operationKey: "caption-op-replay-2" },
    );
    assert.equal(second.billing?.reference, "caption:org_caption:caption-op-replay-2");
    assert.notEqual(second.billing?.reservationId, first.billing?.reservationId);
    assert.equal(fetchMock.providerCalls.length, 2);
    assert.equal(
      billing.state.requests.filter((request) => request.path.endsWith("/settle"))
        .length,
      2,
    );
  } finally {
    fetchMock.restore();
    await billing.close();
  }
});

test("failed provider retry with the same key is blocked and a new key debits once", async () => {
  const billing = await startFakeBilling();
  let providerAttempt = 0;
  const fetchMock = installFetch(billing.url, () => {
    providerAttempt += 1;
    if (providerAttempt === 1) {
      return new Response(JSON.stringify({ error: { message: "upstream failed" } }), {
        status: 500,
        headers: { "content-type": "application/json" },
      });
    }
    return providerJson("Retried caption");
  });
  try {
    const failed = await generateCaptionDrafts(
      context(billingEnv(billing.url)),
      "org_caption",
      baseRequest,
      { operationKey: "caption-op-retry-fail" },
    );
    assert.equal(failed.provider, "local");
    assert.equal(
      billing.state.requests.filter((request) => request.path.endsWith("/release"))
        .length,
      1,
    );

    await assert.rejects(
      () =>
        generateCaptionDrafts(
          context(billingEnv(billing.url)),
          "org_caption",
          baseRequest,
          { operationKey: "caption-op-retry-fail" },
        ),
      (error: unknown) =>
        error instanceof Error &&
        (error as { status?: number; code?: string }).status === 409 &&
        (error as { code?: string }).code === "caption_request_replayed",
    );
    assert.equal(fetchMock.providerCalls.length, 1);
    assert.equal(
      billing.state.requests.filter((request) => request.path.endsWith("/settle"))
        .length,
      0,
    );

    const retried = await generateCaptionDrafts(
      context(billingEnv(billing.url)),
      "org_caption",
      baseRequest,
      { operationKey: "caption-op-retry-new" },
    );
    assert.equal(retried.provider, "model");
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
    assert.equal(
      billing.state.reservations.get("crr_test_1")?.status,
      "released",
    );
    assert.equal(
      billing.state.reservations.get("crr_test_2")?.status,
      "settled",
    );
  } finally {
    fetchMock.restore();
    await billing.close();
  }
});

test("configured token rates price usage when the provider omits cost and unknown usage settles the upper bound", async () => {
  const billing = await startFakeBilling();
  let response = providerJson("Token priced caption", {
    prompt_tokens: 1000,
    completion_tokens: 500,
    total_tokens: 1500,
  });
  const fetchMock = installFetch(billing.url, () => response);
  try {
    const priced = await generateCaptionDrafts(
      context(
        billingEnv(billing.url, {
          CAPTION_ASSIST_INPUT_MICRO_USD_PER_M: "150000",
          CAPTION_ASSIST_OUTPUT_MICRO_USD_PER_M: "600000",
        }),
      ),
      "org_caption",
      baseRequest,
      { operationKey: "caption-op-token-rates" },
    );
    assert.equal(priced.billing?.costSource, "configured_token_rates");
    assert.equal(priced.billing?.providerCostMicroUsd, "450");
    assert.equal(priced.billing?.billedMicroUsd, "518");
    const firstSettle = billing.state.requests.find((request) =>
      request.path.endsWith("/settle"),
    );
    assert.equal(firstSettle?.body.actualMicroUsd, "518");
    assert.equal(firstSettle?.body.metadata.providerCostMicroUsd, "450");

    response = providerJson("Unknown usage caption", null);
    const unknown = await generateCaptionDrafts(
      context(billingEnv(billing.url)),
      "org_caption",
      baseRequest,
      { operationKey: "caption-op-unknown-usage" },
    );
    assert.equal(unknown.billing?.costSource, "reservation_upper_bound");
    assert.equal(unknown.billing?.providerCostMicroUsd, "2000");
    assert.equal(unknown.billing?.billedMicroUsd, "2300");
  } finally {
    fetchMock.restore();
    await billing.close();
  }
});

test("local and nonmanaged model calls are not charged when billing is not configured", async () => {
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

test("remote transcription stays separate from caption billing", async () => {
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
