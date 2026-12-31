import test from "node:test";
import assert from "node:assert/strict";
import {
  MemorySpectraStore,
  loadSpectraConfig,
  startWorkerLoop,
  type SpectraStore,
  type WorkerLoop,
} from "@kasitek/spectra-api";

const policy = { allowHttpTargets: false, allowPrivateTargets: false, timeoutMs: 5_000 };
const publicLookup = async () => [{ address: "203.0.113.5", family: 4 }];

async function createHttpRun(caseCount: number, concurrency?: number) {
  const store: SpectraStore = new MemorySpectraStore();
  const account = await store.ensureAccount({
    issuer: "https://issuer.worker-pool.test",
    subject: "worker-pool-owner",
    email: "worker-pool@example.com",
    displayName: "Worker Pool",
  });
  const workspace = await store.ensurePersonalWorkspace(account.id);
  const suite = await store.createSuite({
    workspaceId: workspace.id,
    name: "Worker pool suite",
    cases: Array.from({ length: caseCount }, (_, index) => ({
      id: `case-${index}`,
      title: `Case ${index}`,
      input: `input-${index}`,
      expected: "ok",
      grader: { type: "equals" as const },
    })),
    createdBy: account.id,
  });
  const target = await store.createTarget({
    workspaceId: workspace.id,
    name: "HTTP target",
    kind: "http-json",
    config: {
      url: "https://agent.example.com/respond",
      method: "POST",
      requestTemplate: '{"input":"{{input}}"}',
      outputPath: "output",
      timeoutMs: 5_000,
    },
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
  return { store, workspace, run, account };
}

async function waitFor<T>(check: () => Promise<T | undefined>, timeoutMs = 5_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await check();
    if (value !== undefined) return value;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("Timed out waiting for worker pool condition");
}

test("worker capacity configuration defaults to 4 and rejects invalid values", () => {
  const defaults = loadSpectraConfig({ NODE_ENV: "test", SPECTRA_STORE: "memory" }, { requireOry: false });
  assert.equal(defaults.workerCapacity, 4);
  const configured = loadSpectraConfig(
    { NODE_ENV: "test", SPECTRA_STORE: "memory", SPECTRA_WORKER_CAPACITY: "8" },
    { requireOry: false },
  );
  assert.equal(configured.workerCapacity, 8);
  const blank = loadSpectraConfig(
    { NODE_ENV: "test", SPECTRA_STORE: "memory", SPECTRA_WORKER_CAPACITY: "" },
    { requireOry: false },
  );
  assert.equal(blank.workerCapacity, 4);
  for (const invalid of ["0", "65", "2.5", "abc", "-1"]) {
    assert.throws(
      () => loadSpectraConfig(
        { NODE_ENV: "test", SPECTRA_STORE: "memory", SPECTRA_WORKER_CAPACITY: invalid },
        { requireOry: false },
      ),
      `SPECTRA_WORKER_CAPACITY=${invalid} should be rejected`,
    );
  }
  const store = new MemorySpectraStore();
  for (const capacity of [0, 65, 1.5]) {
    assert.throws(
      () => startWorkerLoop({ store, policy, capacity }),
      /Worker capacity must be an integer between 1 and 64/,
    );
  }
});

test("one worker pool runs four trials concurrently with unique lane identities", async () => {
  const { store, workspace, run } = await createHttpRun(6);
  let active = 0;
  let maxActive = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let reachedFour!: () => void;
  const fourActive = new Promise<void>((resolve) => {
    reachedFour = resolve;
  });
  const fetchImpl = (async () => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    if (active === 4) reachedFour();
    await gate;
    active -= 1;
    return new Response(JSON.stringify({ output: "ok" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  let loop: WorkerLoop | null = null;
  try {
    loop = startWorkerLoop({
      store,
      policy,
      capacity: 4,
      workerId: "pool-base",
      fetchImpl,
      lookupImpl: publicLookup,
      pollIntervalMs: 10,
      leaseSweepIntervalMs: 10,
    });
    await Promise.race([
      fourActive,
      new Promise((_, reject) => setTimeout(() => reject(new Error("pool did not reach four active trials")), 5_000)),
    ]);
    const running = (await store.getTrials(run.id)).filter((trial) => trial.status === "running");
    assert.equal(running.length, 4);
    assert.equal(new Set(running.map((trial) => trial.workerId)).size, 4);
    assert.ok(running.every((trial) => /^pool-base-lane-[1-4]$/.test(trial.workerId ?? "")));
    release();
    const finished = await waitFor(async () => {
      const current = await store.getRun(workspace.id, run.id);
      return current?.status === "completed" ? current : undefined;
    });
    assert.equal(finished.passedCases, 6);
    assert.equal(finished.completedCases, 6);
    assert.equal(maxActive, 4);
    const allTrials = await store.getTrials(run.id);
    assert.equal(allTrials.length, 6);
    assert.ok(allTrials.every((trial) => /^pool-base-lane-[1-4]$/.test(trial.workerId ?? "")));
  } finally {
    release();
    if (loop) await loop.stop();
  }
});

test("worker pool stop awaits active trials and does not claim more work", async () => {
  const { store, workspace, run } = await createHttpRun(2, 1);
  let active = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started!: () => void;
  const firstStarted = new Promise<void>((resolve) => {
    started = resolve;
  });
  const fetchImpl = (async () => {
    active += 1;
    started();
    await gate;
    active -= 1;
    return new Response(JSON.stringify({ output: "ok" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  let loop: WorkerLoop | null = null;
  try {
    loop = startWorkerLoop({
      store,
      policy,
      capacity: 4,
      workerId: "drain-base",
      fetchImpl,
      lookupImpl: publicLookup,
      pollIntervalMs: 10,
      leaseSweepIntervalMs: 10,
    });
    await Promise.race([
      firstStarted,
      new Promise((_, reject) => setTimeout(() => reject(new Error("worker did not start a trial")), 5_000)),
    ]);
    let stopped = false;
    const stopping = loop.stop().then(() => {
      stopped = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.equal(stopped, false, "stop must wait for the active trial");
    assert.equal(active, 1);
    release();
    await stopping;
    assert.equal(stopped, true);
    const trials = await store.getTrials(run.id);
    assert.equal(trials.filter((trial) => trial.status === "passed").length, 1);
    assert.equal(trials.filter((trial) => trial.status === "queued").length, 1);
    const current = await store.getRun(workspace.id, run.id);
    assert.equal(current?.status, "running");
    await store.cancelRun(workspace.id, run.id);
  } finally {
    release();
    if (loop) await loop.stop();
  }
});
