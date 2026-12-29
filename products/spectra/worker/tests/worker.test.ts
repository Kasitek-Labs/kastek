import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  FileEvidenceStore,
  MemorySpectraStore,
  SAMPLE_CASES,
  SAMPLE_SUITE_NAME,
  SAMPLE_TARGETS,
  startWorkerLoop,
  type SpectraStore,
} from "@kasitek/spectra-api";

test("worker loop drains queued fixture trials and stops cleanly with an empty queue", async () => {
  const store: SpectraStore = new MemorySpectraStore();
  const dir = await mkdtemp(join(tmpdir(), "spectra-worker-test-"));
  const account = await store.ensureAccount({ issuer: "test", subject: "worker@example.com", email: "worker@example.com", displayName: "Worker Test" });
  const workspace = await store.ensurePersonalWorkspace(account.id);
  const suite = await store.createSuite({
    workspaceId: workspace.id,
    name: SAMPLE_SUITE_NAME,
    cases: SAMPLE_CASES,
    createdBy: account.id,
  });
  const brokenSample = SAMPLE_TARGETS.find((item) => item.key === "broken")!;
  const target = await store.createTarget({
    workspaceId: workspace.id,
    name: brokenSample.name,
    kind: "fixture",
    config: brokenSample.config,
    createdBy: account.id,
  });
  const { run } = await store.createRun({
    workspaceId: workspace.id,
    suiteId: suite.id,
    targetId: target.id,
    idempotencyKey: null,
    createdBy: account.id,
    createdByEmail: account.email,
    createdByName: account.displayName,
  });
  const loop = startWorkerLoop({
    store,
    workerId: "worker-test",
    evidenceStore: new FileEvidenceStore(dir, null),
    policy: { allowHttpTargets: false, allowPrivateTargets: false, timeoutMs: 1000 },
    pollIntervalMs: 10,
    leaseSweepIntervalMs: 10,
  });
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const current = await store.getRun(workspace.id, run.id);
    if (current?.status === "completed") break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  await loop.stop();
  const finished = await store.getRun(workspace.id, run.id);
  assert.equal(finished?.status, "completed");
  assert.equal(finished?.passedCases, 2);
  assert.equal(finished?.completedCases, 3);
  const artifacts = await store.listArtifacts(workspace.id, run.id);
  assert.equal(artifacts.length, 1);
  assert.equal(await store.claimNextTrial("idle-worker", 1000), null);
});
