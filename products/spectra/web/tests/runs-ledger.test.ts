import assert from "node:assert/strict";
import { test } from "node:test";
import {
  filterRuns,
  indexExecutionsByRunId,
  resolveInitialNewRunTab,
  resolveRunOrigin,
} from "../src/lib/runs-ledger";
import type { Run, WorkflowExecution } from "../src/lib/types";

function makeRun(overrides: Partial<Run> = {}): Run {
  const id = overrides.id ?? "run-1";
  return {
    id,
    workspaceId: "ws-1",
    suiteId: "suite-1",
    suiteVersion: 1,
    suiteSnapshot: { id: "suite-1", name: "Support replies", version: 1, cases: [] },
    targetId: "target-1",
    targetSnapshot: { id: "target-1", name: "Sample agent (good)", kind: "fixture", config: { variant: "good" } },
    status: "completed",
    totalCases: 3,
    completedCases: 3,
    passedCases: 3,
    passRate: 1,
    costUsd: 0,
    reservedCases: 0,
    reservedCostUsd: 0,
    createdAt: "2026-12-21T10:00:00.000Z",
    startedAt: "2026-12-21T10:00:01.000Z",
    completedAt: "2026-12-21T10:00:02.000Z",
    cancelledAt: null,
    error: null,
    baselineRunId: null,
    ...overrides,
  };
}

function makeExecution(overrides: Partial<WorkflowExecution> = {}): WorkflowExecution {
  return {
    id: "exec-1",
    planId: "nightly-support",
    planRevision: 4,
    planName: "Nightly Support Check",
    status: "completed",
    verdict: "passed",
    blockers: [],
    runIds: ["run-plan-a"],
    runs: [{ id: "run-plan-b", suiteId: "suite-2", status: "completed" }],
    raw: {},
    ...overrides,
  };
}

test("indexExecutionsByRunId indexes both runIds and nested runs entries", () => {
  const exec = makeExecution();
  const index = indexExecutionsByRunId([exec]);
  assert.equal(index.get("run-plan-a"), exec);
  assert.equal(index.get("run-plan-b"), exec);
  assert.equal(index.get("missing"), undefined);
});

test("resolveRunOrigin returns plan metadata when linked and Quick run otherwise", () => {
  const exec = makeExecution();
  const index = indexExecutionsByRunId([exec]);

  assert.deepEqual(resolveRunOrigin(makeRun({ id: "run-plan-a" }), index), {
    kind: "plan",
    label: "Nightly Support Check",
    planId: "nightly-support",
    planName: "Nightly Support Check",
    planRevision: 4,
    executionId: "exec-1",
  });

  const fallbackPlan = makeExecution({ id: "exec-2", planId: "smoke-plan", planName: "", runIds: ["run-fallback"], runs: [] });
  const fallbackIndex = indexExecutionsByRunId([fallbackPlan]);
  assert.equal(resolveRunOrigin(makeRun({ id: "run-fallback" }), fallbackIndex).label, "smoke-plan");

  assert.deepEqual(resolveRunOrigin(makeRun({ id: "run-quick" }), index), {
    kind: "quick",
    label: "Quick run",
  });
});

test("filterRuns filters by status, origin, and case-insensitive search query", () => {
  const exec = makeExecution({ runIds: ["run-1"], runs: [] });
  const index = indexExecutionsByRunId([exec]);
  const runs = [
    makeRun({
      id: "run-1",
      status: "completed",
      suiteSnapshot: { id: "s1", name: "Billing Suite", version: 1, cases: [] },
      targetSnapshot: { id: "t1", name: "Prod Agent", kind: "fixture", config: { variant: "good" } },
    }),
    makeRun({
      id: "run-2",
      status: "failed",
      suiteSnapshot: { id: "s2", name: "Refund Suite", version: 1, cases: [] },
      targetSnapshot: { id: "t2", name: "Staging Agent", kind: "fixture", config: { variant: "broken" } },
    }),
    makeRun({
      id: "run-abc-3",
      status: "completed",
      suiteSnapshot: { id: "s3", name: "Support Smoke", version: 1, cases: [] },
      targetSnapshot: { id: "t3", name: "Canary Agent", kind: "fixture", config: { variant: "good" } },
    }),
  ];

  assert.deepEqual(
    filterRuns(runs, index, { status: "completed", origin: "all", query: "" }).map((r) => r.id),
    ["run-1", "run-abc-3"],
  );
  assert.deepEqual(
    filterRuns(runs, index, { status: "all", origin: "plan", query: "" }).map((r) => r.id),
    ["run-1"],
  );
  assert.deepEqual(
    filterRuns(runs, index, { status: "all", origin: "quick", query: "" }).map((r) => r.id),
    ["run-2", "run-abc-3"],
  );
  assert.deepEqual(
    filterRuns(runs, index, { status: "all", origin: "all", query: "nightly support" }).map((r) => r.id),
    ["run-1"],
  );
  assert.deepEqual(
    filterRuns(runs, index, { status: "all", origin: "all", query: "STAGING" }).map((r) => r.id),
    ["run-2"],
  );
  assert.deepEqual(
    filterRuns(runs, index, { status: "all", origin: "all", query: "abc-3" }).map((r) => r.id),
    ["run-abc-3"],
  );
});

test("resolveInitialNewRunTab respects explicit tab, preselected IDs, and active plan count", () => {
  assert.equal(
    resolveInitialNewRunTab({ requestedTab: "quick", planId: "p1", activePlanCount: 3 }),
    "quick",
  );
  assert.equal(
    resolveInitialNewRunTab({ planId: "p1", targetId: "t1", activePlanCount: 0 }),
    "plan",
  );
  assert.equal(
    resolveInitialNewRunTab({ targetId: "t1", activePlanCount: 3 }),
    "quick",
  );
  assert.equal(
    resolveInitialNewRunTab({ suiteId: "s1", activePlanCount: 3 }),
    "quick",
  );
  assert.equal(
    resolveInitialNewRunTab({ activePlanCount: 2 }),
    "plan",
  );
  assert.equal(
    resolveInitialNewRunTab({ activePlanCount: 0 }),
    "quick",
  );
});
