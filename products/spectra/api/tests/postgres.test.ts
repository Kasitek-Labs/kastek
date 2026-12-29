import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Pool } from "pg";
import { loadSpectraConfig } from "../src/config.js";
import { buildSpectraApp } from "../src/app.js";
import { runMigrations } from "../src/db/migrate.js";
import { FileEvidenceStore } from "../src/evidence.js";
import { schemaDirectory } from "../src/store/index.js";
import { PostgresSpectraStore } from "../src/store/postgres.js";
import { runWorkerOnce } from "../src/worker.js";
import { as, seedTestCatalog, TEST_ORY_ENV, TEST_SECRET_KEY } from "./helpers.js";

const databaseUrl = process.env.SPECTRA_TEST_DATABASE_URL;
const skip = !databaseUrl;

async function fingerprintDb(text: string): Promise<string> {
  const crypto = await import("node:crypto");
  return crypto.createHash("sha256").update(text).digest("hex").slice(0, 12);
}

test("PostgreSQL store runs the managed lifecycle with durable claims, isolation and idempotency", { skip }, async () => {
  const pool = new Pool({ connectionString: databaseUrl });
  try {
    await pool.query("DROP SCHEMA IF EXISTS spectra CASCADE");
    await runMigrations(pool, schemaDirectory);
    // Migrations are idempotent when re-run against the same schema.
    await runMigrations(pool, schemaDirectory);

    const dir = await mkdtemp(join(tmpdir(), "spectra-pg-test-"));
    const config = loadSpectraConfig({
      NODE_ENV: "test",
      SPECTRA_STORE: "memory",
      SPECTRA_ARTIFACT_DIR: dir,
      SPECTRA_SECRET_KEY: TEST_SECRET_KEY,
      ...TEST_ORY_ENV,
    });
    const store = new PostgresSpectraStore(pool);
    const app = await buildSpectraApp({ config, store });
    await app.ready();
    const evidenceStore = new FileEvidenceStore(dir, Buffer.from(config.secretKey!, "hex"));
    const policy = { allowHttpTargets: false, allowPrivateTargets: false, timeoutMs: 1000 };
    const headersFor = (email: string, name = "Test User") => as(email, name);

    // First session provisions an empty personal workspace exactly once, even on repeated requests.
    const sessionA = await app.inject({ method: "GET", url: "/api/session", headers: headersFor("pg-owner@example.com") });
    assert.equal(sessionA.statusCode, 200);
    const workspaceId = sessionA.json().workspaces[0].id;
    const repeated = await app.inject({ method: "GET", url: "/api/session", headers: headersFor("pg-owner@example.com") });
    assert.equal(repeated.json().workspaces.length, 1);
    const initialSuites = (await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/suites`, headers: headersFor("pg-owner@example.com") })).json().suites;
    assert.equal(initialSuites.length, 0);
    const initialTargets = (await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/targets`, headers: headersFor("pg-owner@example.com") })).json().targets;
    assert.equal(initialTargets.length, 0);
    const { suites, targets } = await seedTestCatalog(app, workspaceId, headersFor("pg-owner@example.com"));
    const suiteId = suites[0].id;
    const goodId = targets.find((target: any) => target.config.variant === "good").id;
    const brokenId = targets.find((target: any) => target.config.variant === "broken").id;

    // Idempotent submission.
    const submitHeaders = { ...headersFor("pg-owner@example.com"), "idempotency-key": "pg-run-1" };
    const first = await app.inject({ method: "POST", url: `/api/workspaces/${workspaceId}/runs`, headers: submitHeaders, payload: { suiteId, targetId: goodId } });
    assert.equal(first.statusCode, 201);
    const firstAgain = await app.inject({ method: "POST", url: `/api/workspaces/${workspaceId}/runs`, headers: submitHeaders, payload: { suiteId, targetId: goodId } });
    assert.equal(firstAgain.statusCode, 200);
    assert.equal(firstAgain.json().run.id, first.json().run.id);
    const goodRunId = first.json().run.id;

    while (await runWorkerOnce({ store, policy, evidenceStore })) {
      // drain
    }
    const detail = (await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/runs/${goodRunId}`, headers: headersFor("pg-owner@example.com") })).json();
    assert.equal(detail.run.status, "completed");
    assert.equal(detail.run.passedCases, 3);
    assert.equal(detail.run.passRate, 1);
    assert.equal(detail.trials.length, 3);
    const artifacts = (await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/runs/${goodRunId}/artifacts`, headers: headersFor("pg-owner@example.com") })).json().artifacts;
    assert.equal(artifacts.length, 1);
    const artifactDownload = await app.inject({
      method: "GET",
      url: `/api/workspaces/${workspaceId}/artifacts/${artifacts[0].id}/download`,
      headers: headersFor("pg-owner@example.com"),
    });
    assert.equal(artifactDownload.statusCode, 200);
    assert.ok((await fingerprintDb(artifactDownload.body)).length === 12);

    const baseline = await app.inject({
      method: "POST",
      url: `/api/workspaces/${workspaceId}/suites/${suiteId}/baselines`,
      headers: headersFor("pg-owner@example.com"),
      payload: { runId: goodRunId, label: "good baseline" },
    });
    assert.equal(baseline.statusCode, 201);

    const broken = (
      await app.inject({ method: "POST", url: `/api/workspaces/${workspaceId}/runs`, headers: headersFor("pg-owner@example.com"), payload: { suiteId, targetId: brokenId } })
    ).json().run;
    while (await runWorkerOnce({ store, policy, evidenceStore })) {
      // drain
    }
    const comparison = (
      await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/runs/${broken.id}/compare`, headers: headersFor("pg-owner@example.com") })
    ).json().comparison;
    assert.equal(comparison.summary.regressed, 1);
    assert.equal(comparison.summary.unchangedPass, 2);
    assert.equal(comparison.cases.find((entry: any) => entry.classification === "regressed").caseId, "refund-window");

    // Invitation + role enforcement + revocation cancelling queued runs.
    const invite = await app.inject({
      method: "POST",
      url: `/api/workspaces/${workspaceId}/invitations`,
      headers: headersFor("pg-owner@example.com"),
      payload: { email: "pg-runner@example.com", role: "runner" },
    });
    assert.equal(invite.statusCode, 201);
    await app.inject({ method: "GET", url: "/api/session", headers: headersFor("pg-runner@example.com") });
    const accept = await app.inject({
      method: "POST",
      url: "/api/invitations/accept",
      headers: headersFor("pg-runner@example.com"),
      payload: { token: invite.json().token },
    });
    assert.equal(accept.statusCode, 200);
    const runnerRun = await app.inject({
      method: "POST",
      url: `/api/workspaces/${workspaceId}/runs`,
      headers: headersFor("pg-runner@example.com"),
      payload: { suiteId, targetId: goodId },
    });
    assert.equal(runnerRun.statusCode, 201);
    const runnerEdit = await app.inject({
      method: "PUT",
      url: `/api/workspaces/${workspaceId}/suites/${suiteId}`,
      headers: headersFor("pg-runner@example.com"),
      payload: { name: "nope" },
    });
    assert.equal(runnerEdit.statusCode, 403);
    const members = (await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/members`, headers: headersFor("pg-owner@example.com") })).json().members;
    const runnerAccount = members.find((member: any) => member.email === "pg-runner@example.com");
    const removed = await app.inject({ method: "DELETE", url: `/api/workspaces/${workspaceId}/members/${runnerAccount.accountId}`, headers: headersFor("pg-owner@example.com") });
    assert.equal(removed.statusCode, 200);
    assert.equal(removed.json().cancelledRuns, 1);
    assert.equal((await store.getRun(workspaceId, runnerRun.json().run.id))?.status, "cancelled");

    // Durable lease semantics on PostgreSQL: requeue before dispatch, fail closed after dispatch.
    const leaseRun = (
      await app.inject({ method: "POST", url: `/api/workspaces/${workspaceId}/runs`, headers: headersFor("pg-owner@example.com"), payload: { suiteId, targetId: goodId } })
    ).json().run;
    const claim1 = await store.claimNextTrial("pg-worker-a", 1000);
    assert.ok(claim1);
    assert.equal(await store.expireLeases(new Date(Date.now() + 5000), 3), 1);
    const requeued = (await store.getTrials(leaseRun.id)).find((trial) => trial.id === claim1!.id)!;
    assert.equal(requeued.status, "queued");
    assert.equal(requeued.attempt, 1);
    const claim2 = await store.claimNextTrial("pg-worker-a", 1000);
    assert.equal(claim2!.id, claim1!.id);
    assert.equal(claim2!.attempt, 2);
    await store.markDispatchAttempted(claim2!.id, "pg-worker-a");
    await store.expireLeases(new Date(Date.now() + 5000), 3);
    const failedTrial = (await store.getTrials(leaseRun.id)).find((trial) => trial.id === claim2!.id)!;
    assert.equal(failedTrial.status, "error");
    assert.match(failedTrial.error ?? "", /manual retry required/);
    // Cancel finalizes remaining work and releases reservations.
    const cancelled = await store.cancelRun(workspaceId, leaseRun.id);
    assert.equal(cancelled?.status, "cancelled");
    assert.equal(await store.claimNextTrial("pg-worker-b", 1000), null);
    const usage = await store.getUsage(workspaceId);
    assert.equal(usage.reservedCostUsd, 0);
    assert.equal(usage.activeRuns, 0);
    const audit = (await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/audit`, headers: headersFor("pg-owner@example.com") })).json().events;
    assert.ok(audit.some((event: any) => event.action === "run.submitted"));
    assert.ok(audit.some((event: any) => event.action === "member.removed"));

    // Workspace isolation across two identities.
    const sessionB = await app.inject({ method: "GET", url: "/api/session", headers: headersFor("pg-other@example.com") });
    const otherWorkspace = sessionB.json().workspaces[0].id;
    const crossRead = await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/runs/${goodRunId}`, headers: headersFor("pg-other@example.com") });
    assert.equal(crossRead.statusCode, 404);
    const ownRunRead = await app.inject({ method: "GET", url: `/api/workspaces/${otherWorkspace}/runs/${goodRunId}`, headers: headersFor("pg-other@example.com") });
    assert.equal(ownRunRead.statusCode, 404);

    await app.close();
  } finally {
    await pool.query("DROP SCHEMA IF EXISTS spectra CASCADE").catch(() => undefined);
    await pool.end();
  }
});
