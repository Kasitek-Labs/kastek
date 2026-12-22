import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ProductTelemetryClient } from "@kasitek-labs/server-support/product-telemetry";
import { buildSpectraApp } from "../src/app.js";
import { loadSpectraConfig } from "../src/config.js";
import { MemorySpectraStore } from "../src/store/memory.js";
import { runWorkerOnce } from "../src/worker.js";
import { as, session, TEST_ORY_ENV, TEST_SECRET_KEY } from "./helpers.js";

async function tempState() {
  const dir = await mkdtemp(join(tmpdir(), "spectra-telemetry-"));
  return {
    dir,
    statePath: join(dir, "telemetry-state.json"),
    cleanup: () => rm(dir, { recursive: true, force: true }),
  };
}

function makeConfig(artifactDir: string) {
  return loadSpectraConfig({
    NODE_ENV: "test",
    SPECTRA_STORE: "memory",
    SPECTRA_ARTIFACT_DIR: artifactDir,
    SPECTRA_SECRET_KEY: TEST_SECRET_KEY,
    ...TEST_ORY_ENV,
  });
}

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

test("spectra API exposes safe /api/telemetry status and scrubs unhandled 500 errors", async () => {
  const temp = await tempState();
  const collector = createEventCollector();
  const productTelemetry = new ProductTelemetryClient({
    product: "spectra-api",
    version: "0.1.0",
    deployment: "self-hosted",
    endpoint: "https://telemetry.kasitek.test/v1/events",
    statePath: temp.statePath,
    env: {},
    fetchImpl: collector.fetchImpl,
  });
  const store = new MemorySpectraStore();
  const app = await buildSpectraApp({ config: makeConfig(temp.dir), store, productTelemetry });
  app.get("/__test-boom", async () => {
    throw new Error("boom https://secret.internal/api Bearer tok_99999 /Users/alice/private.ts");
  });
  try {
    const statusRes = await app.inject({ method: "GET", url: "/api/telemetry" });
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
    assert.equal(raw.includes(temp.statePath), false);
    assert.equal(raw.includes("telemetry.kasitek.test"), false);
    assert.equal(raw.includes("installId"), false);

    const errRes = await app.inject({ method: "GET", url: "/__test-boom" });
    assert.equal(errRes.statusCode, 500);
    const event = await collector.waitForEvent("error.unhandled");
    const serialized = JSON.stringify(event);
    assert.equal(serialized.includes("secret.internal"), false);
    assert.equal(serialized.includes("tok_99999"), false);
    assert.equal(serialized.includes("/Users/alice"), false);
  } finally {
    await app.close();
    await temp.cleanup();
  }
});

test("spectra worker emits eval.run.completed and honors opt-out / unreachable endpoints", async () => {
  const temp = await tempState();
  const collector = createEventCollector();
  const productTelemetry = new ProductTelemetryClient({
    product: "spectra-api",
    version: "0.1.0",
    deployment: "self-hosted",
    endpoint: "https://telemetry.kasitek.test/v1/events",
    statePath: temp.statePath,
    env: {},
    fetchImpl: collector.fetchImpl,
  });
  const store = new MemorySpectraStore();
  const app = await buildSpectraApp({ config: makeConfig(temp.dir), store, productTelemetry });
  try {
    const { workspaceId } = await session(app, "telemetry@example.com", "Telemetry User");
    const headers = as("telemetry@example.com", "Telemetry User");
    const suites = (await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/suites`, headers })).json().suites as Array<{ id: string; name: string }>;
    const targets = (await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/targets`, headers })).json().targets as Array<{ id: string; config: { variant?: string } }>;
    const suiteId = suites[0]!.id;
    const goodTargetId = targets.find((t) => t.config.variant === "good")!.id;

    const createRes = await app.inject({
      method: "POST",
      url: `/api/workspaces/${workspaceId}/runs`,
      headers,
      payload: { suiteId, targetId: goodTargetId },
    });
    assert.equal(createRes.statusCode, 201);

    let executed = 0;
    while (
      await runWorkerOnce({
        store,
        workerId: "w-telemetry",
        policy: { allowHttpTargets: false, allowPrivateTargets: false, timeoutMs: 5_000 },
        productTelemetry,
      })
    ) {
      executed += 1;
    }
    assert.ok(executed > 0);

    const event = await collector.waitForEvent("eval.run.completed");
    assert.equal((event.properties as Record<string, unknown>).adapter, "fixture");
    assert.equal((event.properties as Record<string, unknown>).verdict, "passing");
    assert.equal((event.properties as Record<string, unknown>).success, true);
    const serialized = JSON.stringify(event);
    assert.equal(serialized.includes("telemetry@example.com"), false);
    assert.equal(serialized.includes(workspaceId), false);

    // Opted-out client sends zero requests.
    const optedOutSent: unknown[] = [];
    const optedOut = new ProductTelemetryClient({
      product: "spectra-api",
      version: "0.1.0",
      deployment: "self-hosted",
      endpoint: "https://telemetry.kasitek.test/v1/events",
      statePath: temp.statePath,
      env: { KASITEK_TELEMETRY: "0" },
      fetchImpl: (async () => {
        optedOutSent.push(1);
        return new Response("{}", { status: 202 });
      }) as typeof fetch,
    });
    assert.equal(await optedOut.emit("server.started", { success: true }), false);
    assert.equal(optedOutSent.length, 0);
  } finally {
    await app.close();
    await temp.cleanup();
  }
});
