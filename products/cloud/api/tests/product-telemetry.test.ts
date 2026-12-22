import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ProductTelemetryClient } from "@kasitek-labs/server-support/product-telemetry";
import { buildCloudApp } from "../src/app.js";
import { MemoryCloudStore } from "../src/store/memory.js";
import { testConfig as baseTestConfig } from "./helpers.js";

function createEventCollector() {
  const events: Array<Record<string, unknown>> = [];
  const waiters = new Set<{ name: string; resolve: (event: Record<string, unknown>) => void }>();
  const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
    const parsed = JSON.parse(String(init?.body)) as Record<string, unknown>;
    events.push(parsed);
    for (const waiter of [...waiters]) {
      if (parsed.event === waiter.name) {
        waiters.delete(waiter);
        waiter.resolve(parsed);
      }
    }
    return new Response("{}", { status: 202 });
  }) as typeof fetch;

  const waitForEvent = (name: string, timeoutMs = 2_000): Promise<Record<string, unknown>> => {
    const existing = events.find((item) => item.event === name);
    if (existing) return Promise.resolve(existing);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiters.delete(entry);
        reject(new Error(`Timed out waiting for telemetry event "${name}" (received: ${events.map((e) => String(e.event)).join(", ") || "none"})`));
      }, timeoutMs);
      const entry = {
        name,
        resolve: (event: Record<string, unknown>) => {
          clearTimeout(timer);
          resolve(event);
        },
      };
      waiters.add(entry);
    });
  };

  return { events, fetchImpl, waitForEvent };
}

test("cloud API exposes safe /api/v1/telemetry status, scrubs 500 errors, and honors opt-out", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cloud-telemetry-"));
  const statePath = join(dir, "telemetry-state.json");
  const collector = createEventCollector();
  const productTelemetry = new ProductTelemetryClient({
    product: "nexus-api",
    version: "0.1.0",
    deployment: "self-hosted",
    endpoint: "https://telemetry.kasitek.test/v1/events",
    statePath,
    env: {},
    fetchImpl: collector.fetchImpl,
  });
  const app = await buildCloudApp({
    config: baseTestConfig({}, "a".repeat(64)),
    store: new MemoryCloudStore(),
    productTelemetry,
  });
  app.get("/__test-boom", async () => {
    throw new Error("boom https://secret.internal Bearer tok_12345 /Users/alice/main.ts");
  });
  try {
    const statusRes = await app.inject({ method: "GET", url: "/api/v1/telemetry" });
    assert.equal(statusRes.statusCode, 200);
    const body = statusRes.json() as Record<string, unknown>;
    assert.deepEqual(body, {
      enabled: true,
      active: true,
      endpointConfigured: true,
      debug: false,
      docsUrl: "https://docs.kasitek.co.za/platform/telemetry/",
      optOutEnvVars: ["KASITEK_TELEMETRY=0", "DO_NOT_TRACK=1"],
    });
    const raw = JSON.stringify(body);
    assert.equal(raw.includes(statePath), false);
    assert.equal(raw.includes("telemetry.kasitek.test"), false);
    assert.equal(raw.includes("installId"), false);

    const errRes = await app.inject({ method: "GET", url: "/__test-boom" });
    assert.equal(errRes.statusCode, 500);
    const event = await collector.waitForEvent("error.unhandled");
    const serialized = JSON.stringify(event);
    assert.equal(serialized.includes("secret.internal"), false);
    assert.equal(serialized.includes("tok_12345"), false);
    assert.equal(serialized.includes("/Users/alice"), false);

    const disabledSent: unknown[] = [];
    const disabled = new ProductTelemetryClient({
      product: "nexus-api",
      version: "0.1.0",
      deployment: "self-hosted",
      endpoint: "https://telemetry.kasitek.test/v1/events",
      statePath,
      env: { DO_NOT_TRACK: "1" },
      fetchImpl: (async () => {
        disabledSent.push(1);
        return new Response("{}", { status: 202 });
      }) as typeof fetch,
    });
    assert.equal(await disabled.emit("server.started", { success: true }), false);
    assert.equal(disabledSent.length, 0);
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});
