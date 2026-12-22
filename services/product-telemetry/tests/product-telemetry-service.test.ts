import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ProductTelemetryClient } from "../../../packages/server-support/dist/product-telemetry.js";
import { buildProductTelemetryApp } from "../src/app.js";
import { loadProductTelemetryConfig } from "../src/config.js";
import { EphemeralRateLimiter } from "../src/rate-limit.js";
import { MemoryProductTelemetryStore } from "../src/store.js";

const INSTALL_A = "11111111-1111-4111-8111-111111111111";
const INSTALL_B = "22222222-2222-4222-8222-222222222222";
const ADMIN_SECRET = "test-admin-secret-0123456789abcdef";

function makeConfig(overrides: Partial<Record<string, string>> = {}) {
  return loadProductTelemetryConfig({
    PRODUCT_TELEMETRY_STORE: "memory",
    PRODUCT_TELEMETRY_ADMIN_SECRET: ADMIN_SECRET,
    ...overrides,
  });
}

test("ingests single and batch events, strips PII/secrets, validates limits and rate limits", async () => {
  const store = new MemoryProductTelemetryStore();
  const app = await buildProductTelemetryApp({
    config: makeConfig({ PRODUCT_TELEMETRY_MAX_BATCH: "50", PRODUCT_TELEMETRY_MAX_BODY_BYTES: "16384" }),
    store,
    rateLimiter: new EphemeralRateLimiter(4),
  });
  try {
    const health = await app.inject({ method: "GET", url: "/health" });
    assert.equal(health.statusCode, 200);
    assert.deepEqual(health.json(), { status: "ok", service: "product-telemetry", store: "memory" });

    // Single event with disallowed PII fields stripped.
    const single = await app.inject({
      method: "POST",
      url: "/v1/events",
      payload: {
        schemaVersion: "1",
        event: "eval.run.completed",
        installId: INSTALL_A,
        product: "evals-cli",
        version: "0.2.0",
        runtime: { os: "linux", arch: "x64", nodeVersion: "v24.0.0", hostname: "private-host" },
        deployment: "local",
        properties: {
          adapter: "nexus",
          modelFamily: "claude-4",
          providerType: "anthropic",
          usesAtifV2: true,
          usesMcp: true,
          inputTokens: 1200,
          outputTokens: 300,
          totalTokens: 1500,
          costUsd: 0.0125,
          success: true,
          prompt: "PRIVATE_PROMPT",
          email: "owner@corp.test",
        },
        accountId: "acct-secret",
      },
    });
    assert.equal(single.statusCode, 202);
    assert.deepEqual(single.json(), { accepted: 1, rejected: 0 });

    // Batch with 1 valid scrubbed error event + 1 invalid event.
    const batch = await app.inject({
      method: "POST",
      url: "/v1/events",
      payload: {
        schemaVersion: "1",
        events: [
          {
            event: "error.unhandled",
            installId: INSTALL_B,
            product: "spectra-api",
            version: "0.1.0",
            runtime: { os: "darwin", arch: "arm64", nodeVersion: "v24.1.0" },
            deployment: "self-hosted",
            properties: {
              errorCode: "internal",
              errorName: "TypeError",
              errorMessage: "failed https://user:pass@internal.local Bearer secret_tok /Users/alice/app.ts",
              usesOtlp: true,
              success: false,
            },
          },
          { event: "BAD EVENT", installId: "not-a-uuid", product: "spectra-api", deployment: "self-hosted" },
        ],
      },
    });
    assert.equal(batch.statusCode, 202);
    assert.deepEqual(batch.json(), { accepted: 1, rejected: 1 });

    // Oversized batch (>50) rejected.
    const tooMany = await app.inject({
      method: "POST",
      url: "/v1/events",
      payload: {
        events: Array.from({ length: 51 }, () => ({
          event: "server.started",
          installId: INSTALL_A,
          product: "agent-server",
          deployment: "self-hosted",
        })),
      },
    });
    assert.equal(tooMany.statusCode, 400);

    // Oversized body (>16KB) rejected.
    const tooBig = await app.inject({
      method: "POST",
      url: "/v1/events",
      headers: { "content-type": "application/json" },
      payload: JSON.stringify({ event: "server.started", padding: "x".repeat(20_000) }),
    });
    assert.equal(tooBig.statusCode, 413);

    // Empty batch rejected.
    const empty = await app.inject({
      method: "POST",
      url: "/v1/events",
      payload: { events: [] },
    });
    assert.equal(empty.statusCode, 400);

    // 5th request reaching the route handler exceeds rate limit of 4 (413 bodyLimit fires earlier).
    const limited = await app.inject({
      method: "POST",
      url: "/v1/events",
      payload: { event: "server.started", installId: INSTALL_A, product: "agent-server", deployment: "self-hosted" },
    });
    assert.equal(limited.statusCode, 429);

    // Admin summary auth checks and payload privacy check.
    const unauth = await app.inject({ method: "GET", url: "/v1/admin/summary" });
    assert.equal(unauth.statusCode, 401);
    const wrong = await app.inject({
      method: "GET",
      url: "/v1/admin/summary",
      headers: { authorization: "Bearer wrong-secret" },
    });
    assert.equal(wrong.statusCode, 401);

    const summaryRes = await app.inject({
      method: "GET",
      url: "/v1/admin/summary?days=30",
      headers: { authorization: `Bearer ${ADMIN_SECRET}` },
    });
    assert.equal(summaryRes.statusCode, 200);
    const summary = summaryRes.json() as Record<string, any>;
    assert.deepEqual(summary.totals, {
      events: 2,
      activeInstalls: 2,
      inputTokens: 1200,
      outputTokens: 300,
      totalTokens: 1500,
      costUsd: 0.0125,
      errorEvents: 1,
    });
    assert.deepEqual(summary.byProduct, { "evals-cli": 1, "spectra-api": 1 });
    assert.deepEqual(summary.byAdapter, { nexus: 1 });
    assert.deepEqual(summary.byModelFamily, { "claude-4": 1 });
    assert.deepEqual(summary.byProviderType, { anthropic: 1 });
    assert.equal(summary.featureAdoption.usesAtifV2, 1);
    assert.equal(summary.featureAdoption.usesMcp, 1);
    assert.equal(summary.featureAdoption.usesOtlp, 1);
    assert.equal(summary.topErrors.length, 1);

    const raw = JSON.stringify(summary);
    assert.equal(raw.includes(INSTALL_A), false);
    assert.equal(raw.includes(INSTALL_B), false);
    assert.equal(raw.includes("PRIVATE_PROMPT"), false);
    assert.equal(raw.includes("owner@corp.test"), false);
    assert.equal(raw.includes("private-host"), false);
    assert.equal(raw.includes("acct-secret"), false);
    assert.equal(raw.includes("internal.local"), false);
    assert.equal(raw.includes("secret_tok"), false);
    assert.equal(raw.includes("/Users/alice"), false);
  } finally {
    await app.close();
  }
});

test("admin summary returns 503 when PRODUCT_TELEMETRY_ADMIN_SECRET is unset", async () => {
  const store = new MemoryProductTelemetryStore();
  const app = await buildProductTelemetryApp({
    config: loadProductTelemetryConfig({ PRODUCT_TELEMETRY_STORE: "memory" }),
    store,
  });
  try {
    const res = await app.inject({ method: "GET", url: "/v1/admin/summary" });
    assert.equal(res.statusCode, 503);
  } finally {
    await app.close();
  }
});

test("ProductTelemetryClient delivers end-to-end to a listening product-telemetry server", async () => {
  const dir = await mkdtemp(join(tmpdir(), "kasitek-telemetry-e2e-"));
  const statePath = join(dir, "state.json");
  const store = new MemoryProductTelemetryStore();
  const app = await buildProductTelemetryApp({ config: makeConfig(), store });
  try {
    await app.listen({ host: "127.0.0.1", port: 0 });
    const address = app.server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const client = new ProductTelemetryClient({
      product: "nexus-api",
      version: "0.1.0",
      deployment: "local",
      endpoint: `http://127.0.0.1:${port}/v1/events`,
      statePath,
      env: {},
    });
    const delivered = await client.emit("server.started", {
      db: "postgres",
      authMode: "ory",
      usesOtlp: true,
      success: true,
    });
    assert.equal(delivered, true);

    const summary = await store.querySummary(7);
    assert.equal(summary.totals.events, 1);
    assert.equal(summary.totals.activeInstalls, 1);
    assert.deepEqual(summary.byProduct, { "nexus-api": 1 });
    assert.equal(summary.featureAdoption.usesOtlp, 1);
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});
