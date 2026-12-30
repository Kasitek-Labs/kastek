import test from "node:test";
import assert from "node:assert/strict";
import { MemorySpectraStore } from "../src/store/memory.js";
import type { SpectraStore } from "../src/store/types.js";
import type { RunRecord, TrialRecord } from "../src/types.js";
import { as, createTestApp, seedTestCatalog, session } from "./helpers.js";

async function seedConcurrencyRun(concurrency: number | undefined, caseCount = 5): Promise<{
  store: MemorySpectraStore;
  workspaceId: string;
  run: RunRecord;
  accountId: string;
}> {
  const store = new MemorySpectraStore();
  const account = await store.ensureAccount({
    issuer: "test",
    subject: `concurrency-${Math.random()}@example.com`,
    email: `concurrency-${Math.random()}@example.com`,
    displayName: "Concurrency Test",
  });
  const workspace = await store.ensurePersonalWorkspace(account.id);
  const suite = await store.createSuite({
    workspaceId: workspace.id,
    name: "Concurrency suite",
    cases: Array.from({ length: caseCount }, (_, index) => ({
      id: `case-${index}`,
      title: `Case ${index}`,
      input: `input-${index}`,
      expected: `output-${index}`,
      grader: { type: "equals" as const },
    })),
    createdBy: account.id,
  });
  const target = await store.createTarget({
    workspaceId: workspace.id,
    name: "Fixture",
    kind: "fixture",
    config: { variant: "good" },
    createdBy: account.id,
  });
  const { run } = await store.createRun({
    workspaceId: workspace.id,
    suiteId: suite.id,
    targetId: target.id,
    idempotencyKey: null,
    ...(concurrency !== undefined ? { concurrency } : {}),
    createdBy: account.id,
    createdByEmail: account.email,
    createdByName: account.displayName,
  });
  return { store, workspaceId: workspace.id, run, accountId: account.id };
}

async function complete(store: SpectraStore, trial: TrialRecord, status: "passed" | "failed" = "passed") {
  return store.completeTrial({
    trialId: trial.id,
    workerId: trial.workerId!,
    status,
    actual: "ok",
    grades: [],
    passed: status === "passed",
    latencyMs: 1,
    costUsd: 0,
    error: null,
    completedAt: new Date().toISOString(),
  });
}

test("API submit accepts per-job concurrency 1..50, defaults new runs to 4 and rejects invalid values", async () => {
  const { app, store } = await createTestApp();
  try {
    const { workspaceId } = await session(app, "concurrency-api@example.com");
    const headers = as("concurrency-api@example.com");
    const base = `/api/workspaces/${workspaceId}`;
    const { suites, targets } = await seedTestCatalog(app, workspaceId, headers);
    const suiteId = suites[0].id;
    const targetId = targets.find((target) => target.config.variant === "good")!.id;
    const limits = await app.inject({
      method: "PATCH",
      url: base,
      headers,
      payload: { limits: { maxConcurrentRuns: 10 } },
    });
    assert.equal(limits.statusCode, 200, limits.body);

    const submit = (payload: Record<string, unknown> = {}) =>
      app.inject({ method: "POST", url: `${base}/runs`, headers, payload: { suiteId, targetId, ...payload } });

    const defaulted = await submit();
    assert.equal(defaulted.statusCode, 201, defaulted.body);
    assert.equal(defaulted.json().run.concurrency, 4);

    for (const concurrency of [1, 2, 50]) {
      const response = await submit({ concurrency });
      assert.equal(response.statusCode, 201, response.body);
      assert.equal(response.json().run.concurrency, concurrency);
    }

    for (const concurrency of [0, 51, 1.5, -1]) {
      const response = await submit({ concurrency });
      assert.equal(response.statusCode, 400, `concurrency ${concurrency}: ${response.body}`);
    }

    const direct = await store.createRun({
      workspaceId,
      suiteId,
      targetId,
      idempotencyKey: null,
      createdBy: defaulted.json().run.createdBy,
      createdByEmail: "concurrency-api@example.com",
      createdByName: "Test User",
    });
    assert.equal(direct.run.concurrency, 4);
  } finally {
    await app.close();
  }
});

test("memory claims atomically enforce per-job concurrency 1 and 2 under parallel workers", async () => {
  for (const concurrency of [1, 2] as const) {
    const { store, run } = await seedConcurrencyRun(concurrency, 5);
    const claims = await Promise.all(
      Array.from({ length: 8 }, (_, index) => store.claimNextTrial(`worker-${concurrency}-${index}`, 30_000)),
    );
    const claimed = claims.filter((trial): trial is TrialRecord => trial !== null);
    assert.equal(claimed.length, concurrency, `concurrency ${concurrency} claims`);
    assert.equal(new Set(claimed.map((trial) => trial.id)).size, concurrency);
    assert.equal(new Set(claimed.map((trial) => trial.workerId)).size, concurrency);
    assert.ok(claimed.every((trial) => trial.runId === run.id && trial.attempt === 1));
    const trials = await store.getTrials(run.id);
    assert.equal(trials.filter((trial) => trial.status === "running").length, concurrency);
    assert.equal(await store.claimNextTrial(`worker-${concurrency}-extra`, 30_000), null);

    await complete(store, claimed[0]!);
    const replacement = await store.claimNextTrial(`worker-${concurrency}-replacement`, 30_000);
    assert.ok(replacement);
    assert.equal(replacement!.runId, run.id);
    assert.ok(!claimed.some((trial) => trial.id === replacement!.id), "a queued trial fills the freed slot");
    assert.equal(replacement!.attempt, 1);
    const after = await store.getTrials(run.id);
    assert.equal(after.filter((trial) => trial.status === "running").length, concurrency);
    assert.equal(await store.claimNextTrial(`worker-${concurrency}-extra-2`, 30_000), null);
    await store.cancelRun(run.workspaceId, run.id);
  }
});

test("memory lease retry and fail-closed recovery free concurrency slots without duplicate running trials", async () => {
  const { store, run } = await seedConcurrencyRun(1, 3);
  const first = await store.claimNextTrial("worker-a", 1000);
  assert.ok(first);
  assert.equal(first!.attempt, 1);
  assert.equal(await store.claimNextTrial("worker-b", 1000), null);

  // Lease expires before dispatch: trial is requeued and the single slot is reclaimed.
  assert.equal(await store.expireLeases(new Date(Date.now() + 5000), 3), 1);
  const requeued = (await store.getTrials(run.id)).find((trial) => trial.id === first!.id)!;
  assert.equal(requeued.status, "queued");
  assert.equal(requeued.attempt, 1);
  const retried = await store.claimNextTrial("worker-a", 1000);
  assert.equal(retried!.id, first!.id);
  assert.equal(retried!.attempt, 2);
  assert.equal(await store.claimNextTrial("worker-b", 1000), null);

  // Lease expires after uncertain dispatch: fail closed and release the slot for another trial.
  await store.markDispatchAttempted(retried!.id, "worker-a");
  assert.equal(await store.expireLeases(new Date(Date.now() + 5000), 3), 1);
  const failed = (await store.getTrials(run.id)).find((trial) => trial.id === first!.id)!;
  assert.equal(failed.status, "error");
  assert.match(failed.error ?? "", /manual retry required/);
  assert.equal(await store.expireLeases(new Date(Date.now() + 5000), 3), 0);

  const next = await store.claimNextTrial("worker-c", 1000);
  assert.ok(next);
  assert.notEqual(next!.id, first!.id);
  assert.equal(next!.attempt, 1);
  const running = (await store.getTrials(run.id)).filter((trial) => trial.status === "running");
  assert.equal(running.length, 1);
  assert.equal(running[0]!.id, next!.id);
  await complete(store, next!);
  await store.cancelRun(run.workspaceId, run.id);
});

test("memory cancellation clears running concurrency slots and late finalization cannot overwrite cancelled trials", async () => {
  const { store, run } = await seedConcurrencyRun(2, 4);
  const claims = await Promise.all([
    store.claimNextTrial("worker-a", 1000),
    store.claimNextTrial("worker-b", 1000),
    store.claimNextTrial("worker-c", 1000),
  ]);
  const claimed = claims.filter((trial): trial is TrialRecord => trial !== null);
  assert.equal(claimed.length, 2);

  const cancelled = await store.cancelRun(run.workspaceId, run.id);
  assert.equal(cancelled?.status, "cancelled");
  const trials = await store.getTrials(run.id);
  assert.ok(trials.every((trial) => trial.status === "cancelled"));
  assert.equal(await store.claimNextTrial("worker-d", 1000), null);

  const late = await store.completeTrial({
    trialId: claimed[0]!.id,
    workerId: claimed[0]!.workerId!,
    status: "passed",
    actual: "late",
    grades: [],
    passed: true,
    latencyMs: 1,
    costUsd: 0,
    error: null,
    completedAt: new Date().toISOString(),
  });
  assert.equal(late.trial.status, "cancelled");
  assert.equal(late.trial.actual, null);

  const fresh = await store.createRun({
    workspaceId: run.workspaceId,
    suiteId: run.suiteId,
    targetId: run.targetId,
    idempotencyKey: null,
    concurrency: 2,
    createdBy: run.createdBy!,
    createdByEmail: "test@example.com",
    createdByName: "Test",
  });
  assert.equal(fresh.run.concurrency, 2);
  const freshClaims = await Promise.all([
    store.claimNextTrial("worker-e", 1000),
    store.claimNextTrial("worker-f", 1000),
    store.claimNextTrial("worker-g", 1000),
  ]);
  assert.equal(freshClaims.filter(Boolean).length, 2);
  await store.cancelRun(run.workspaceId, fresh.run.id);
});
