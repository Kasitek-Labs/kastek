import test from "node:test";
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readdir } from "node:fs/promises";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSpectraApp } from "../src/app.js";
import { decodeSecretKey, loadSpectraConfig } from "../src/config.js";
import { createEvidenceStore, S3EvidenceStore } from "../src/evidence.js";
import { MemorySpectraStore } from "../src/store/memory.js";
import { runWorkerOnce, startWorkerLoop } from "../src/worker.js";
import { as, createTestApp, session, TEST_ORY_ENV, TEST_SECRET_KEY } from "./helpers.js";

const policy = { allowHttpTargets: false, allowPrivateTargets: false, timeoutMs: 1000 };

function decodeJson(response: any): any {
  try {
    return response.json();
  } catch {
    return response.body;
  }
}

async function waitFor<T>(fn: () => Promise<T | undefined>, timeoutMs = 10_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await fn();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("timed out waiting for condition");
}

test("retention, run deletion, artifact cleanup, permissions and audit records", async () => {
  const { app, store, evidenceStore, config } = await createTestApp();
  const headers = as("ops@example.com", "Ops User");
  const { workspaceId } = await session(app, "ops@example.com", "Ops User");
  const base = `/api/workspaces/${workspaceId}`;
  const suites = (await app.inject({ method: "GET", url: `${base}/suites`, headers })).json().suites;
  const targets = (await app.inject({ method: "GET", url: `${base}/targets`, headers })).json().targets;
  const suiteId = suites[0].id;
  const goodId = targets.find((target: any) => target.config.variant === "good").id;
  const brokenId = targets.find((target: any) => target.config.variant === "broken").id;

  const submit = async (targetId: string) => {
    const response = await app.inject({ method: "POST", url: `${base}/runs`, headers, payload: { suiteId, targetId } });
    assert.equal(response.statusCode, 201, response.body);
    return response.json().run;
  };
  const drain = async () => {
    while (await runWorkerOnce({ store, policy, evidenceStore })) {
      // drain
    }
  };

  // A completed baseline run is retained and cannot be deleted.
  const baselineRun = await submit(goodId);
  await drain();
  const baseline = await app.inject({ method: "POST", url: `${base}/suites/${suiteId}/baselines`, headers, payload: { runId: baselineRun.id } });
  assert.equal(baseline.statusCode, 201);
  const protectedDelete = await app.inject({ method: "DELETE", url: `${base}/runs/${baselineRun.id}`, headers });
  assert.equal(protectedDelete.statusCode, 409);
  assert.equal(protectedDelete.json().error.code, "RUN_BASELINE_REFERENCE");

  // Active runs cannot be deleted until cancelled.
  const activeRun = await submit(goodId);
  const activeDelete = await app.inject({ method: "DELETE", url: `${base}/runs/${activeRun.id}`, headers });
  assert.equal(activeDelete.statusCode, 409);
  assert.equal(activeDelete.json().error.code, "RUN_ACTIVE");
  const cancelled = await app.inject({ method: "POST", url: `${base}/runs/${activeRun.id}/cancel`, headers });
  assert.equal(cancelled.statusCode, 200);

  // An editor can delete a terminal run; artifacts and files are removed.
  const deletable = await submit(brokenId);
  await drain();
  const artifacts = (await app.inject({ method: "GET", url: `${base}/runs/${deletable.id}/artifacts`, headers })).json().artifacts;
  assert.equal(artifacts.length, 1);
  const artifactId = artifacts[0].id;
  assert.equal((await app.inject({ method: "GET", url: `${base}/artifacts/${artifactId}/download`, headers })).statusCode, 200);

  // Invite a viewer and confirm deletion/permissions are denied.
  const invite = await app.inject({ method: "POST", url: `${base}/invitations`, headers, payload: { email: "viewer@example.com", role: "viewer" } });
  assert.equal(invite.statusCode, 201);
  await app.inject({ method: "GET", url: "/api/session", headers: as("viewer@example.com") });
  await app.inject({ method: "POST", url: "/api/invitations/accept", headers: as("viewer@example.com"), payload: { token: invite.json().token } });
  const viewerDelete = await app.inject({ method: "DELETE", url: `${base}/runs/${deletable.id}`, headers: as("viewer@example.com") });
  assert.equal(viewerDelete.statusCode, 403);
  const viewerPrune = await app.inject({ method: "POST", url: `${base}/retention/prune`, headers: as("viewer@example.com"), payload: { olderThanDays: 30 } });
  assert.equal(viewerPrune.statusCode, 403);

  const deleted = await app.inject({ method: "DELETE", url: `${base}/runs/${deletable.id}`, headers });
  assert.equal(deleted.statusCode, 200, deleted.body);
  assert.equal(deleted.json().artifactsDeleted, 1);
  assert.equal((await app.inject({ method: "GET", url: `${base}/runs/${deletable.id}`, headers })).statusCode, 404);
  assert.equal((await app.inject({ method: "GET", url: `${base}/artifacts/${artifactId}/download`, headers })).statusCode, 404);
  // The evidence file is gone from the artifact directory (only baseline artifact remains).
  const files: string[] = [];
  for (const entry of await readdir(config.artifactDir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      for (const nested of await readdir(join(config.artifactDir, entry.name))) files.push(`${entry.name}/${nested}`);
    } else files.push(entry.name);
  }
  assert.equal(files.length, 1, `expected only baseline evidence file, saw ${files.join(",")}`);

  // Retention dry-run reports eligible runs without deleting; real prune deletes
  // eligible runs and skips baseline history.
  const retentionRun = await submit(goodId);
  await drain();
  const dryRun = await app.inject({ method: "POST", url: `${base}/retention/prune`, headers, payload: { olderThanDays: 0, dryRun: true } });
  assert.equal(dryRun.statusCode, 200, dryRun.body);
  assert.equal(dryRun.json().dryRun, true);
  assert.ok(dryRun.json().deletedRunIds.includes(retentionRun.id));
  assert.ok(dryRun.json().skippedRunIds.includes(baselineRun.id) === false);
  assert.equal((await app.inject({ method: "GET", url: `${base}/runs/${retentionRun.id}`, headers })).statusCode, 200);

  const pruned = await app.inject({ method: "POST", url: `${base}/retention/prune`, headers, payload: { olderThanDays: 0 } });
  assert.equal(pruned.statusCode, 200, pruned.body);
  const pruneBody = pruned.json();
  assert.equal(pruneBody.dryRun, false);
  assert.ok(pruneBody.deletedRunIds.includes(retentionRun.id));
  assert.equal(pruneBody.skippedRunIds.includes(baselineRun.id), true);
  assert.ok(pruneBody.artifactsDeleted >= 1);
  assert.equal((await app.inject({ method: "GET", url: `${base}/runs/${retentionRun.id}`, headers })).statusCode, 404);
  assert.equal((await app.inject({ method: "GET", url: `${base}/runs/${baselineRun.id}`, headers })).statusCode, 200);
  assert.equal((await app.inject({ method: "GET", url: `${base}/artifacts/${artifactId}/download`, headers })).statusCode, 404);
  // Baseline evidence artifact still downloads.
  const baselineArtifacts = (await app.inject({ method: "GET", url: `${base}/runs/${baselineRun.id}/artifacts`, headers })).json().artifacts;
  assert.equal(baselineArtifacts.length, 1);
  assert.equal((await app.inject({ method: "GET", url: `${base}/artifacts/${baselineArtifacts[0].id}/download`, headers })).statusCode, 200);

  const audit = (await app.inject({ method: "GET", url: `${base}/audit?limit=200`, headers })).json().events;
  assert.ok(audit.some((event: any) => event.action === "run.deleted" && event.targetId === deletable.id));
  assert.ok(audit.some((event: any) => event.action === "retention.pruned" && event.metadata.deletedRunIds.includes(retentionRun.id)));
  // Usage history remains after payload deletion for billing/accounting.
  const usage = (await app.inject({ method: "GET", url: `${base}/usage`, headers })).json().usage;
  assert.ok(usage.trialCount >= 3);
  await app.close();
});

test("quota exhaustion is explicit and recovers after cancellation or limit changes", async () => {
  const { app } = await createTestApp();
  const { workspaceId } = await session(app, "quota@example.com");
  const headers = as("quota@example.com");
  const base = `/api/workspaces/${workspaceId}`;
  const suites = (await app.inject({ method: "GET", url: `${base}/suites`, headers })).json().suites;
  const targets = (await app.inject({ method: "GET", url: `${base}/targets`, headers })).json().targets;
  const suiteId = suites[0].id;
  const goodId = targets.find((target: any) => target.config.variant === "good").id;

  const updateLimits = async (limits: Record<string, number>) => {
    const response = await app.inject({ method: "PATCH", url: base, headers, payload: { limits } });
    assert.equal(response.statusCode, 200, response.body);
    return response.json().workspace;
  };
  const submit = () => app.inject({ method: "POST", url: `${base}/runs`, headers, payload: { suiteId, targetId: goodId } });

  await updateLimits({ maxCasesPerRun: 2 });
  const tooManyCases = await submit();
  assert.equal(tooManyCases.statusCode, 429);
  assert.equal(tooManyCases.json().error.code, "QUOTA_EXCEEDED");
  assert.match(tooManyCases.json().error.message, /case limit/);

  await updateLimits({ maxCasesPerRun: 100, maxRunsPerDay: 1, maxConcurrentRuns: 4, maxCostUsd: 10 });
  const first = await submit();
  assert.equal(first.statusCode, 201, first.body);
  const firstRun = first.json().run;
  const daily = await submit();
  assert.equal(daily.statusCode, 429);
  assert.match(daily.json().error.message, /daily run limit/);

  // Raise daily limit but keep concurrency at 1: second active run is rejected.
  await updateLimits({ maxRunsPerDay: 10, maxConcurrentRuns: 1 });
  const concurrency = await submit();
  assert.equal(concurrency.statusCode, 429);
  assert.match(concurrency.json().error.message, /concurrency limit/);

  // Cancel frees the active slot and reservations, so a new run is accepted.
  const cancelled = await app.inject({ method: "POST", url: `${base}/runs/${firstRun.id}/cancel`, headers });
  assert.equal(cancelled.statusCode, 200);
  const usageAfterCancel = (await app.inject({ method: "GET", url: `${base}/usage`, headers })).json().usage;
  assert.equal(usageAfterCancel.activeRuns, 0);
  assert.equal(usageAfterCancel.reservedCostUsd, 0);
  const afterCancel = await submit();
  assert.equal(afterCancel.statusCode, 201, afterCancel.body);

  // A zero cost limit rejects paid HTTP target runs; raising it recovers.
  const httpTarget = await app.inject({
    method: "POST",
    url: `${base}/targets`,
    headers,
    payload: { name: "Paid HTTP agent", kind: "http-json", config: { url: "https://agent.example.com/respond" } },
  });
  assert.equal(httpTarget.statusCode, 201, httpTarget.body);
  const httpTargetId = httpTarget.json().target.id;
  await updateLimits({ maxCostUsd: 0, maxConcurrentRuns: 4 });
  const costLimited = await app.inject({ method: "POST", url: `${base}/runs`, headers, payload: { suiteId, targetId: httpTargetId } });
  assert.equal(costLimited.statusCode, 429);
  assert.match(costLimited.json().error.message, /cost limit/);
  await updateLimits({ maxCostUsd: 10 });
  const recovered = await app.inject({ method: "POST", url: `${base}/runs`, headers, payload: { suiteId, targetId: httpTargetId } });
  assert.equal(recovered.statusCode, 201, recovered.body);
  await app.close();
});

test("cohort metrics report time to first completed run, queue delay, failure rate and cost per trial", async () => {
  const expectedByInput: Record<string, string> = {
    "Say hello to a customer.": "Hello! How can I help?",
    "What is your refund window?": "Refunds are available within 30 days.",
    "When are you open?": "We are open Monday to Friday.",
  };
  const fakeFetch = (async (url: any, init: any = {}) => {
    const target = String(url);
    if (target.includes("/down")) return new Response("unavailable", { status: 503 });
    let input = "";
    try {
      input = String(JSON.parse(String(init.body ?? "{}")).input ?? "");
    } catch {
      input = "";
    }
    return new Response(JSON.stringify({ output: expectedByInput[input] ?? "unknown" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as unknown as typeof fetch;
  const lookupImpl = async () => [{ address: "203.0.113.10", family: 4 as const }];
  const { app, store, evidenceStore } = await createTestApp({}, { fetchImpl: fakeFetch, lookupImpl });
  const { workspaceId } = await session(app, "metrics@example.com");
  const headers = as("metrics@example.com");
  const base = `/api/workspaces/${workspaceId}`;
  const suites = (await app.inject({ method: "GET", url: `${base}/suites`, headers })).json().suites;
  const suiteId = suites[0].id;
  const createTarget = async (name: string, path: string) => {
    const response = await app.inject({
      method: "POST",
      url: `${base}/targets`,
      headers,
      payload: {
        name,
        kind: "http-json",
        config: { url: `https://agent.example.test${path}`, method: "POST", requestTemplate: '{"input":"{{input}}"}', outputPath: "output" },
      },
    });
    assert.equal(response.statusCode, 201, response.body);
    return response.json().target.id;
  };
  const goodTargetId = await createTarget("HTTP good", "/respond");
  const downTargetId = await createTarget("HTTP down", "/down");
  const submit = async (targetId: string) =>
    (await app.inject({ method: "POST", url: `${base}/runs`, headers, payload: { suiteId, targetId } })).json().run;
  const drain = async () => {
    while (await runWorkerOnce({ store, policy: { ...policy, allowHttpTargets: true }, evidenceStore, fetchImpl: fakeFetch as any, lookupImpl })) {
      // drain
    }
  };

  const goodRun = await submit(goodTargetId);
  await drain();
  const failedRun = await submit(downTargetId);
  await drain();
  const goodDetail = (await app.inject({ method: "GET", url: `${base}/runs/${goodRun.id}`, headers })).json();
  assert.equal(goodDetail.run.status, "completed");
  assert.equal(goodDetail.run.costUsd, 0.003);
  const failedDetail = (await app.inject({ method: "GET", url: `${base}/runs/${failedRun.id}`, headers })).json();
  assert.equal(failedDetail.run.status, "failed");

  const metricsResponse = await app.inject({ method: "GET", url: `${base}/metrics`, headers });
  assert.equal(metricsResponse.statusCode, 200, metricsResponse.body);
  const metrics = metricsResponse.json().metrics;
  assert.deepEqual(metrics.runs, { total: 2, completed: 1, failed: 1, cancelled: 0, active: 0 });
  assert.equal(metrics.trials.total, 6);
  assert.equal(metrics.trials.passed, 3);
  assert.equal(metrics.trials.error, 3);
  assert.equal(metrics.failureRate, 0.5);
  assert.equal(metrics.trialErrorRate, 0.5);
  assert.equal(metrics.queueDelayMs.samples, 2);
  assert.ok(metrics.queueDelayMs.averageMs !== null && metrics.queueDelayMs.averageMs >= 0);
  assert.ok(metrics.queueDelayMs.maxMs !== null && metrics.queueDelayMs.maxMs >= 0);
  assert.equal(metrics.firstCompletedRun.runId, goodRun.id);
  assert.ok(metrics.timeToFirstCompletedRunMs !== null && metrics.timeToFirstCompletedRunMs >= 0);
  assert.equal(metrics.costUsd, 0.003);
  assert.equal(metrics.costPerTrial, 0.0005);

  // Cross-workspace metrics access is denied without data leakage.
  await session(app, "other-metrics@example.com");
  const denied = await app.inject({ method: "GET", url: `${base}/metrics`, headers: as("other-metrics@example.com") });
  assert.equal(denied.statusCode, 404);
  await app.close();
});

test("maintenance modes disable new jobs or writes while keeping reads and draining workers", async () => {
  // Drain mode rejects new jobs and runner polls but keeps read endpoints.
  const drainCtx = await createTestApp({ SPECTRA_MAINTENANCE_MODE: "drain" });
  const drainSession = await session(drainCtx.app, "drain@example.com");
  const drainHeaders = as("drain@example.com");
  const drainBase = `/api/workspaces/${drainSession.workspaceId}`;
  const health = await drainCtx.app.inject({ method: "GET", url: "/health" });
  assert.equal(health.json().maintenanceMode, "drain");
  const drainSuites = await drainCtx.app.inject({ method: "GET", url: `${drainBase}/suites`, headers: drainHeaders });
  assert.equal(drainSuites.statusCode, 200);
  const suiteId = drainSuites.json().suites[0].id;
  const drainTargets = await drainCtx.app.inject({ method: "GET", url: `${drainBase}/targets`, headers: drainHeaders });
  const goodId = drainTargets.json().targets.find((target: any) => target.config.variant === "good").id;
  const newRun = await drainCtx.app.inject({ method: "POST", url: `${drainBase}/runs`, headers: drainHeaders, payload: { suiteId, targetId: goodId } });
  assert.equal(newRun.statusCode, 503);
  assert.equal(newRun.json().error.code, "MAINTENANCE");
  assert.equal(newRun.headers["retry-after"], "30");
  const planLaunch = await drainCtx.app.inject({ method: "POST", url: `${drainBase}/plan-executions`, headers: drainHeaders, payload: { planId: "missing" } });
  assert.equal(planLaunch.statusCode, 503);
  const runnerPoll = await drainCtx.app.inject({ method: "POST", url: "/api/runners/poll", headers: { "content-type": "application/json" }, payload: {} });
  assert.equal(runnerPoll.statusCode, 503);
  assert.equal((await drainCtx.app.inject({ method: "GET", url: `${drainBase}/runs`, headers: drainHeaders })).statusCode, 200);
  // Non-job catalog edits still work during drain.
  const edited = await drainCtx.app.inject({ method: "PATCH", url: `${drainBase}`, headers: drainHeaders, payload: { name: "Draining workspace" } });
  assert.equal(edited.statusCode, 200);
  await drainCtx.app.close();

  // Read-only mode rejects all API writes (except auth) and preserves reads/downloads.
  const readOnlyCtx = await createTestApp({ SPECTRA_MAINTENANCE_MODE: "read_only" });
  const readSession = await session(readOnlyCtx.app, "readonly@example.com");
  const readHeaders = as("readonly@example.com");
  const readBase = `/api/workspaces/${readSession.workspaceId}`;
  const suites = (await readOnlyCtx.app.inject({ method: "GET", url: `${readBase}/suites`, headers: readHeaders })).json().suites;
  const targets = (await readOnlyCtx.app.inject({ method: "GET", url: `${readBase}/targets`, headers: readHeaders })).json().targets;
  const good = targets.find((target: any) => target.config.variant === "good").id;
  const created = await readOnlyCtx.app.inject({ method: "POST", url: "/api/workspaces", headers: readHeaders, payload: { name: "Blocked" } });
  assert.equal(created.statusCode, 503);
  assert.equal(created.json().error.code, "MAINTENANCE");
  const runBlocked = await readOnlyCtx.app.inject({ method: "POST", url: `${readBase}/runs`, headers: readHeaders, payload: { suiteId: suites[0].id, targetId: good } });
  assert.equal(runBlocked.statusCode, 503);
  const deleteBlocked = await readOnlyCtx.app.inject({ method: "DELETE", url: `${readBase}/suites/${suites[0].id}`, headers: readHeaders });
  assert.equal(deleteBlocked.statusCode, 503);
  const reads = await readOnlyCtx.app.inject({ method: "GET", url: `${readBase}/runs`, headers: readHeaders });
  assert.equal(reads.statusCode, 200);
  const authLogout = await readOnlyCtx.app.inject({ method: "POST", url: "/api/auth/logout", headers: readHeaders });
  assert.equal(authLogout.statusCode, 200);
  await readOnlyCtx.app.close();

  // Draining workers: a worker loop with claiming disabled leaves work queued;
  // enabling claims drains the queue without restarting the loop.
  const workerCtx = await createTestApp();
  const workerSession = await session(workerCtx.app, "worker-drain@example.com");
  const workerHeaders = as("worker-drain@example.com");
  const workerBase = `/api/workspaces/${workerSession.workspaceId}`;
  const workerSuites = (await workerCtx.app.inject({ method: "GET", url: `${workerBase}/suites`, headers: workerHeaders })).json().suites;
  const workerTargets = (await workerCtx.app.inject({ method: "GET", url: `${workerBase}/targets`, headers: workerHeaders })).json().targets;
  const workerGoodId = workerTargets.find((target: any) => target.config.variant === "good").id;
  const run = (
    await workerCtx.app.inject({
      method: "POST",
      url: `${workerBase}/runs`,
      headers: workerHeaders,
      payload: { suiteId: workerSuites[0].id, targetId: workerGoodId },
    })
  ).json().run;
  let claiming = false;
  const loop = startWorkerLoop({
    store: workerCtx.store,
    evidenceStore: workerCtx.evidenceStore,
    policy,
    pollIntervalMs: 10,
    leaseSweepIntervalMs: 10,
    isClaimingEnabled: () => claiming,
  });
  await new Promise((resolve) => setTimeout(resolve, 80));
  const whileDraining = (await workerCtx.app.inject({ method: "GET", url: `${workerBase}/runs/${run.id}`, headers: workerHeaders })).json();
  assert.equal(whileDraining.run.status, "queued");
  assert.ok(whileDraining.trials.every((trial: any) => trial.status === "queued"));
  // Read access remains available while new work is not claimed.
  assert.equal((await workerCtx.app.inject({ method: "GET", url: `${workerBase}/runs`, headers: workerHeaders })).statusCode, 200);
  claiming = true;
  await waitFor(async () => {
    const detail = (await workerCtx.app.inject({ method: "GET", url: `${workerBase}/runs/${run.id}`, headers: workerHeaders })).json();
    return detail.run.status === "completed" ? detail : undefined;
  });
  await loop.stop();
  await workerCtx.app.close();
});

test("worker crash recovery requeues safe work, fails closed after uncertain dispatch and revocation cancels active runs", async () => {
  const { app, store, evidenceStore } = await createTestApp();
  const { workspaceId } = await session(app, "crash@example.com");
  const headers = as("crash@example.com");
  const base = `/api/workspaces/${workspaceId}`;
  const suites = (await app.inject({ method: "GET", url: `${base}/suites`, headers })).json().suites;
  const targets = (await app.inject({ method: "GET", url: `${base}/targets`, headers })).json().targets;
  const suiteId = suites[0].id;
  const goodId = targets.find((target: any) => target.config.variant === "good").id;

  // Worker crash before dispatch: lease expiry requeues the trial and another worker completes it.
  const run = (
    await app.inject({ method: "POST", url: `${base}/runs`, headers, payload: { suiteId, targetId: goodId } })
  ).json().run;
  const claimed = await store.claimNextTrial("crashed-worker-a", 10);
  assert.ok(claimed);
  assert.equal(claimed.status, "running");
  await store.expireLeases(new Date(Date.now() + 60_000), 3);
  const requeued = (await store.getTrials(run.id)).find((trial) => trial.id === claimed!.id)!;
  assert.equal(requeued.status, "queued");
  assert.equal(requeued.attempt, 1);
  const events = await store.listEvents(run.id, 0);
  assert.ok(events.some((event) => event.type === "trial.requeued" && event.payload.trialId === claimed!.id));
  while (await runWorkerOnce({ store, policy, evidenceStore })) {
    // drain
  }
  const recovered = (await app.inject({ method: "GET", url: `${base}/runs/${run.id}`, headers })).json();
  assert.equal(recovered.run.status, "completed");
  assert.equal(recovered.run.passedCases, 3);

  // A second worker cannot finalize a lease it no longer owns.
  const run2 = (
    await app.inject({ method: "POST", url: `${base}/runs`, headers, payload: { suiteId, targetId: goodId } })
  ).json().run;
  const claim = await store.claimNextTrial("crashed-worker-b", 10);
  assert.ok(claim);
  const trial = (await store.getTrials(run2.id)).find((entry) => entry.id === claim!.id)!;
  await assert.rejects(
    () =>
      store.completeTrial({
        trialId: trial.id,
        workerId: "different-worker",
        status: "passed",
        actual: "forged",
        grades: [],
        passed: true,
        latencyMs: 0,
        costUsd: 0,
        error: null,
        completedAt: new Date().toISOString(),
      }),
    /lease/i,
  );
  await store.expireLeases(new Date(Date.now() + 60_000), 3);
  while (await runWorkerOnce({ store, policy, evidenceStore })) {
    // drain
  }
  assert.equal((await store.getRun(workspaceId, run2.id))?.status, "completed");

  // Crash after an uncertain external dispatch: lease expiry fails closed and
  // never automatically replays the HTTP write.
  const httpTarget = await app.inject({
    method: "POST",
    url: `${base}/targets`,
    headers,
    payload: { name: "Uncertain HTTP target", kind: "http-json", config: { url: "https://agent.example.com/respond" } },
  });
  assert.equal(httpTarget.statusCode, 201, httpTarget.body);
  const uncertainRun = (
    await app.inject({ method: "POST", url: `${base}/runs`, headers, payload: { suiteId, targetId: httpTarget.json().target.id } })
  ).json().run;
  const uncertainClaim = await store.claimNextTrial("crashed-worker-c", 10);
  assert.ok(uncertainClaim);
  await store.markDispatchAttempted(uncertainClaim!.id, "crashed-worker-c");
  const expired = await store.expireLeases(new Date(Date.now() + 60_000), 3);
  assert.ok(expired >= 1);
  const failedTrial = (await store.getTrials(uncertainRun.id)).find((entry) => entry.id === uncertainClaim!.id)!;
  assert.equal(failedTrial.status, "error");
  assert.match(failedTrial.error ?? "", /manual retry required/);
  assert.ok(!["queued", "running"].includes(failedTrial.status));
  assert.ok((await store.listEvents(uncertainRun.id, 0)).some((event) => event.type === "trial.failed" && event.payload.trialId === uncertainClaim!.id));
  assert.equal((await store.cancelRun(workspaceId, uncertainRun.id))?.status, "cancelled");

  // Access revocation during an active session cancels runs and denies every follow-up read.
  const invite = await app.inject({ method: "POST", url: `${base}/invitations`, headers, payload: { email: "revoked@example.com", role: "runner" } });
  assert.equal(invite.statusCode, 201);
  await app.inject({ method: "GET", url: "/api/session", headers: as("revoked@example.com") });
  await app.inject({ method: "POST", url: "/api/invitations/accept", headers: as("revoked@example.com"), payload: { token: invite.json().token } });
  const runnerRun = (
    await app.inject({ method: "POST", url: `${base}/runs`, headers: as("revoked@example.com"), payload: { suiteId, targetId: goodId } })
  ).json().run;
  const members = (await app.inject({ method: "GET", url: `${base}/members`, headers })).json().members;
  const runnerAccount = members.find((member: any) => member.email === "revoked@example.com");
  const removed = await app.inject({ method: "DELETE", url: `${base}/members/${runnerAccount.accountId}`, headers });
  assert.equal(removed.statusCode, 200);
  assert.equal(removed.json().cancelledRuns, 1);
  assert.equal((await store.getRun(workspaceId, runnerRun.id))?.status, "cancelled");
  const retainedArtifacts = (await app.inject({ method: "GET", url: `${base}/runs/${run.id}/artifacts`, headers })).json().artifacts as any[];
  assert.ok(retainedArtifacts.length >= 1);
  for (const url of [
    `${base}/runs/${runnerRun.id}`,
    `${base}/runs/${runnerRun.id}/events`,
    `${base}/runs/${runnerRun.id}/artifacts`,
    `${base}/runs/${runnerRun.id}/evidence`,
    `${base}/artifacts/${retainedArtifacts[0].id}/download`,
    `${base}/audit`,
  ]) {
    const denied = await app.inject({ method: "GET", url, headers: as("revoked@example.com") });
    assert.equal(denied.statusCode, 404, `${url} should be denied`);
    assert.equal(denied.body.includes("refund-window"), false);
  }
  await app.close();
});

test("private S3-compatible evidence storage encrypts objects, signs requests and deletes artifacts", async () => {
  const objects = new Map<string, Buffer>();
  const requests: Array<{ method: string; path: string }> = [];
  const accessKeyId = "AKIASPECTRATEST";
  const secretAccessKey = "spectra-test-secret-access-key";
  const region = "us-east-1";
  const bucket = "spectra-private-evidence";

  const readBody = (req: IncomingMessage) =>
    new Promise<Buffer>((resolve) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
      req.on("end", () => resolve(Buffer.concat(chunks)));
    });
  const verifySignature = (req: IncomingMessage, path: string, body: Buffer) => {
    const auth = String(req.headers.authorization ?? "");
    const match = /^AWS4-HMAC-SHA256 Credential=([^/]+)\/([^,]+), SignedHeaders=([^,]+), Signature=([0-9a-f]{64})$/.exec(auth);
    assert.ok(match, `missing SigV4 authorization: ${auth}`);
    const [, credentialKey, scope, signedHeaders, signature] = match;
    assert.equal(credentialKey, accessKeyId);
    const amzDate = String(req.headers["x-amz-date"] ?? "");
    assert.ok(amzDate.length === 16);
    const day = amzDate.slice(0, 8);
    assert.equal(scope, `${day}/${region}/s3/aws4_request`);
    const payloadHash = createHash("sha256").update(body).digest("hex");
    assert.equal(req.headers["x-amz-content-sha256"], payloadHash);
    const headerNames = signedHeaders.split(";");
    assert.ok(headerNames.includes("host"));
    assert.ok(headerNames.includes("x-amz-content-sha256"));
    assert.ok(headerNames.includes("x-amz-date"));
    const canonicalHeaders = headerNames.map((name) => `${name}:${String(req.headers[name] ?? "")}\n`).join("");
    const canonicalRequest = [req.method, path, "", canonicalHeaders, signedHeaders, payloadHash].join("\n");
    const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${createHash("sha256").update(canonicalRequest).digest("hex")}`;
    const hmac = (key: string | Buffer, value: string) => createHmac("sha256", key).update(value).digest();
    const signingKey = hmac(hmac(hmac(hmac(`AWS4${secretAccessKey}`, day), region), "s3"), "aws4_request");
    const expected = createHmac("sha256", signingKey).update(stringToSign).digest("hex");
    assert.equal(signature, expected, "SigV4 signature mismatch");
  };

  const fakeS3 = createServer((req: IncomingMessage, res: ServerResponse) => {
    void (async () => {
      try {
        const body = await readBody(req);
        const path = String(req.url ?? "/");
        const method = String(req.method ?? "GET");
        requests.push({ method, path });
        verifySignature(req, path, body);
        const key = decodeURIComponent(path);
        if (!key.startsWith(`/${bucket}/`)) {
          res.writeHead(404);
          res.end();
          return;
        }
        if (method === "PUT") {
          objects.set(key, body);
          res.writeHead(200);
          res.end();
        } else if (method === "GET") {
          const stored = objects.get(key);
          if (!stored) {
            res.writeHead(404);
            res.end();
            return;
          }
          res.writeHead(200, { "content-type": "application/octet-stream" });
          res.end(stored);
        } else if (method === "DELETE") {
          if (!objects.delete(key)) {
            res.writeHead(404);
            res.end();
            return;
          }
          res.writeHead(204);
          res.end();
        } else {
          res.writeHead(405);
          res.end();
        }
      } catch (error) {
        res.writeHead(403);
        res.end(String(error instanceof Error ? error.message : "signature error"));
      }
    })();
  });
  await new Promise<void>((resolveListen) => fakeS3.listen(0, "127.0.0.1", resolveListen));
  const address = fakeS3.address() as { port: number };
  const endpoint = `http://127.0.0.1:${address.port}`;

  try {
    // Configuration validation: all-or-none and HTTPS outside loopback.
    assert.throws(
      () => loadSpectraConfig({ NODE_ENV: "test", ...TEST_ORY_ENV, SPECTRA_S3_ENDPOINT: endpoint }),
      /incomplete/,
    );
    assert.throws(
      () =>
        loadSpectraConfig({
          NODE_ENV: "test",
          ...TEST_ORY_ENV,
          SPECTRA_S3_ENDPOINT: "http://s3.example.com",
          SPECTRA_S3_REGION: region,
          SPECTRA_S3_BUCKET: bucket,
          SPECTRA_S3_ACCESS_KEY_ID: accessKeyId,
          SPECTRA_S3_SECRET_ACCESS_KEY: secretAccessKey,
        }),
      /HTTPS/,
    );

    const dir = await mkdtemp(join(tmpdir(), "spectra-s3-test-"));
    const config = loadSpectraConfig({
      NODE_ENV: "test",
      SPECTRA_STORE: "memory",
      SPECTRA_ARTIFACT_DIR: dir,
      SPECTRA_SECRET_KEY: TEST_SECRET_KEY,
      ...TEST_ORY_ENV,
      SPECTRA_S3_ENDPOINT: endpoint,
      SPECTRA_S3_REGION: region,
      SPECTRA_S3_BUCKET: bucket,
      SPECTRA_S3_ACCESS_KEY_ID: accessKeyId,
      SPECTRA_S3_SECRET_ACCESS_KEY: secretAccessKey,
    });
    assert.ok(config.objectStorage);
    const secretKey = decodeSecretKey(config.secretKey!);
    const store = new MemorySpectraStore();
    const evidenceStore = createEvidenceStore(config, secretKey);
    assert.ok(evidenceStore instanceof S3EvidenceStore);
    const app = await buildSpectraApp({ config, store });
    await app.ready();
    const headers = as("s3@example.com");
    const { workspaceId } = await session(app, "s3@example.com");
    const base = `/api/workspaces/${workspaceId}`;
    const suites = (await app.inject({ method: "GET", url: `${base}/suites`, headers })).json().suites;
    const targets = (await app.inject({ method: "GET", url: `${base}/targets`, headers })).json().targets;
    const goodId = targets.find((target: any) => target.config.variant === "good").id;
    const run = (
      await app.inject({ method: "POST", url: `${base}/runs`, headers, payload: { suiteId: suites[0].id, targetId: goodId } })
    ).json().run;
    while (await runWorkerOnce({ store, policy, evidenceStore })) {
      // drain
    }
    const artifacts = (await app.inject({ method: "GET", url: `${base}/runs/${run.id}/artifacts`, headers })).json().artifacts;
    assert.equal(artifacts.length, 1);
    assert.equal(requests.filter((entry) => entry.method === "PUT").length, 1);
    const storedEntries = [...objects.entries()];
    assert.equal(storedEntries.length, 1);
    assert.ok(storedEntries[0]![0].startsWith(`/${bucket}/${workspaceId}/`));
    // Stored object is encrypted: plaintext evidence markers and agent output are absent.
    const storedText = storedEntries[0]![1].toString("utf8");
    assert.equal(storedText.includes("spectra.evidence"), false);
    assert.equal(storedText.includes("Refunds are available within 30 days."), false);
    assert.equal(storedText.includes("Hello! How can I help?"), false);
    // The authenticated API decrypts and returns a checksum-valid evidence document.
    const download = await app.inject({ method: "GET", url: `${base}/artifacts/${artifacts[0].id}/download`, headers });
    assert.equal(download.statusCode, 200, download.body);
    const document = download.json();
    assert.equal(document.schemaVersion, "spectra.evidence.v1");
    assert.equal(createHash("sha256").update(download.body).digest("hex"), artifacts[0].sha256);

    const deleted = await app.inject({ method: "DELETE", url: `${base}/runs/${run.id}`, headers });
    assert.equal(deleted.statusCode, 200, deleted.body);
    assert.equal(deleted.json().artifactsDeleted, 1);
    assert.equal(objects.size, 0);
    assert.ok(requests.some((entry) => entry.method === "DELETE"));
    // Idempotent delete of an already-missing object is treated as success.
    await evidenceStore.remove(`${workspaceId}/missing-object`);
    await app.close();
  } finally {
    await new Promise<void>((resolveClose) => {
      fakeS3.closeAllConnections();
      fakeS3.close(() => resolveClose());
    });
  }
});
