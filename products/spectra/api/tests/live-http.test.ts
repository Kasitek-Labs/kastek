import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, Pool } from "pg";
import { buildSpectraApp } from "../src/app.js";
import { loadSpectraConfig } from "../src/config.js";
import { runMigrations } from "../src/db/migrate.js";
import { FileEvidenceStore } from "../src/evidence.js";
import { schemaDirectory, PostgresSpectraStore } from "../src/store/index.js";
import { runWorkerOnce } from "../src/worker.js";
import { as, TEST_SECRET_KEY } from "./helpers.js";

const baseDatabaseUrl = process.env.SPECTRA_TEST_DATABASE_URL;
const skip = !baseDatabaseUrl;
const policy = { allowHttpTargets: false, allowPrivateTargets: false, timeoutMs: 1000 };

interface HttpResult<T = any> {
  status: number;
  headers: Headers;
  body: T;
}

test("live HTTP multi-instance rehearsal shares PostgreSQL, handles concurrent idempotency, drain/read-only maintenance and quota recovery", { skip }, async () => {
  const admin = new Client({ connectionString: baseDatabaseUrl! });
  await admin.connect();
  const dbName = `spectra_live_${randomBytes(6).toString("hex")}`;
  await admin.query(`CREATE DATABASE "${dbName}"`);
  const url = new URL(baseDatabaseUrl!);
  url.pathname = `/${dbName}`;
  const databaseUrl = url.toString();
  const work = await mkdtemp(join(tmpdir(), "spectra-live-http-"));
  const pools: Pool[] = [];
  let appA: Awaited<ReturnType<typeof buildSpectraApp>> | null = null;
  let appB: Awaited<ReturnType<typeof buildSpectraApp>> | null = null;
  try {
    const migrationPool = new Pool({ connectionString: databaseUrl });
    pools.push(migrationPool);
    await runMigrations(migrationPool, schemaDirectory);

    const common = {
      NODE_ENV: "test",
      SPECTRA_STORE: "postgres",
      SPECTRA_DATABASE_URL: databaseUrl,
      SPECTRA_AUTH_MODE: "development",
      SPECTRA_ARTIFACT_DIR: join(work, "artifacts"),
      SPECTRA_SECRET_KEY: TEST_SECRET_KEY,
    };
    const configA = loadSpectraConfig({ ...common, SPECTRA_MAINTENANCE_MODE: "off" });
    const configB = loadSpectraConfig({ ...common, SPECTRA_MAINTENANCE_MODE: "off" });
    const poolA = new Pool({ connectionString: databaseUrl });
    const poolB = new Pool({ connectionString: databaseUrl });
    pools.push(poolA, poolB);
    const storeA = new PostgresSpectraStore(poolA);
    const storeB = new PostgresSpectraStore(poolB);
    appA = await buildSpectraApp({ config: configA, store: storeA });
    appB = await buildSpectraApp({ config: configB, store: storeB });
    const baseUrlA = await appA.listen({ host: "127.0.0.1", port: 0 });
    const baseUrlB = await appB.listen({ host: "127.0.0.1", port: 0 });
    assert.notEqual(baseUrlA, baseUrlB);

    const devHeaders = as("live-http@example.com", "Live HTTP");
    const call = async <T = any>(
      baseUrl: string,
      path: string,
      options: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
    ): Promise<HttpResult<T>> => {
      const headers: Record<string, string> = { ...devHeaders, ...(options.headers ?? {}) };
      if (options.body !== undefined) headers["content-type"] = "application/json";
      const response = await fetch(`${baseUrl}${path}`, {
        method: options.method ?? "GET",
        headers,
        ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      });
      let parsed: unknown = null;
      const text = await response.text();
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        parsed = text;
      }
      return { status: response.status, headers: response.headers, body: parsed as T };
    };

    const session = await call<{ workspaces: Array<{ id: string }> }>(baseUrlA, "/api/session");
    assert.equal(session.status, 200);
    const workspaceId = session.body.workspaces[0]!.id;
    const base = `/api/workspaces/${workspaceId}`;
    const suites = await call(baseUrlB, `${base}/suites`);
    const targets = await call(baseUrlB, `${base}/targets`);
    const suiteId = suites.body.suites[0].id as string;
    const goodId = targets.body.targets.find((target: any) => target.config.variant === "good").id as string;
    assert.ok(suiteId && goodId);

    // Concurrent submissions with the same idempotency key across two live instances create one logical run.
    const [submittedA, submittedB] = await Promise.all([
      call(baseUrlA, `${base}/runs`, { method: "POST", body: { suiteId, targetId: goodId, idempotencyKey: "live-idempotency-1" } }),
      call(baseUrlB, `${base}/runs`, { method: "POST", body: { suiteId, targetId: goodId, idempotencyKey: "live-idempotency-1" } }),
    ]);
    assert.ok([200, 201].includes(submittedA.status), JSON.stringify(submittedA.body));
    assert.ok([200, 201].includes(submittedB.status), JSON.stringify(submittedB.body));
    assert.equal(submittedA.body.run.id, submittedB.body.run.id);
    assert.equal([submittedA.body.created, submittedB.body.created].filter(Boolean).length, 1);
    const liveRunId = submittedA.body.run.id as string;
    const evidenceStore = new FileEvidenceStore(join(work, "artifacts"), Buffer.from(TEST_SECRET_KEY, "hex"));
    while (await runWorkerOnce({ store: storeA, policy, evidenceStore })) {
      // drain
    }
    const completed = await call(baseUrlB, `${base}/runs/${liveRunId}`);
    assert.equal(completed.body.run.status, "completed");

    // Drain mode on A blocks new work while reads remain available; B still serves writes.
    configA.maintenanceMode = "drain";
    const drainedSubmit = await call(baseUrlA, `${base}/runs`, { method: "POST", body: { suiteId, targetId: goodId, idempotencyKey: "live-drain" } });
    assert.equal(drainedSubmit.status, 503);
    assert.equal(drainedSubmit.body.error.code, "MAINTENANCE");
    assert.equal(drainedSubmit.headers.get("retry-after"), "30");
    const drainedPoll = await call(baseUrlA, "/api/runners/poll", { method: "POST", body: { runnerId: "none" } });
    assert.equal(drainedPoll.status, 503);
    const readWhileDraining = await call(baseUrlA, `${base}/runs`);
    assert.equal(readWhileDraining.status, 200);
    const secondOnB = await call(baseUrlB, `${base}/runs`, { method: "POST", body: { suiteId, targetId: goodId, idempotencyKey: "live-b-run" } });
    assert.equal(secondOnB.status, 201, JSON.stringify(secondOnB.body));
    const visibleOnA = await call(baseUrlA, `${base}/runs`);
    assert.ok((visibleOnA.body.runs as any[]).some((run) => run.id === secondOnB.body.run.id));

    // Read-only mode on A blocks mutations but keeps reads; B continues writing and A observes it.
    configA.maintenanceMode = "read_only";
    const readOnlySuiteWrite = await call(baseUrlA, `${base}/suites`, {
      method: "POST",
      body: { name: "Blocked suite", cases: [{ id: "blocked", title: "Blocked", input: "a", expected: "a" }] },
    });
    assert.equal(readOnlySuiteWrite.status, 503);
    assert.equal(readOnlySuiteWrite.body.error.code, "MAINTENANCE");
    const readOnlyPatch = await call(baseUrlA, base, { method: "PATCH", body: { name: "Should not change" } });
    assert.equal(readOnlyPatch.status, 503);
    assert.equal((await call(baseUrlA, `${base}/runs`)).status, 200);
    assert.equal((await call(baseUrlA, "/api/session")).status, 200);
    const suiteOnB = await call(baseUrlB, `${base}/suites`, {
      method: "POST",
      body: { name: "Live multi-instance suite", cases: [{ id: "live", title: "Live", input: "hello", expected: "hello" }] },
    });
    assert.equal(suiteOnB.status, 201, JSON.stringify(suiteOnB.body));
    const suitesOnA = await call(baseUrlA, `${base}/suites`);
    assert.ok((suitesOnA.body.suites as any[]).some((suite) => suite.name === "Live multi-instance suite"));
    configA.maintenanceMode = "off";
    const recoveredWrite = await call(baseUrlA, `${base}/suites`, {
      method: "POST",
      body: { name: "Recovered suite", cases: [{ id: "recovered", title: "Recovered", input: "ok", expected: "ok" }] },
    });
    assert.equal(recoveredWrite.status, 201, JSON.stringify(recoveredWrite.body));

    // Quota exhaustion over live HTTP is explicit and recovers after raising the limit.
    const lowered = await call(baseUrlB, base, { method: "PATCH", body: { limits: { maxCasesPerRun: 2 } } });
    assert.equal(lowered.status, 200, JSON.stringify(lowered.body));
    const quotaDenied = await call(baseUrlA, `${base}/runs`, { method: "POST", body: { suiteId, targetId: goodId, idempotencyKey: "live-quota" } });
    assert.equal(quotaDenied.status, 429, JSON.stringify(quotaDenied.body));
    assert.equal(quotaDenied.body.error.code, "QUOTA_EXCEEDED");
    const raised = await call(baseUrlB, base, { method: "PATCH", body: { limits: { maxCasesPerRun: 100 } } });
    assert.equal(raised.status, 200);
    const acceptedAfterRaise = await call(baseUrlA, `${base}/runs`, { method: "POST", body: { suiteId, targetId: goodId, idempotencyKey: "live-quota-recovered" } });
    assert.equal(acceptedAfterRaise.status, 201, JSON.stringify(acceptedAfterRaise.body));
  } finally {
    if (appA) await appA.close().catch(() => undefined);
    if (appB) await appB.close().catch(() => undefined);
    for (const pool of pools) await pool.end().catch(() => undefined);
    await admin.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`).catch(() => undefined);
    await admin.end().catch(() => undefined);
  }
});
