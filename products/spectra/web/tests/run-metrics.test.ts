import assert from "node:assert/strict";
import { test } from "node:test";
import { formatTrialCost, formatElapsed, runProgress, trialMetricValues, type TrialMetricSource } from "../src/lib/run-metrics";
import { trajectoryFromExecution } from "../src/lib/trajectory";

function metricSource(
  execution: Record<string, unknown> | null,
  options: {
    raw?: Record<string, unknown>;
    toolCallsAvailable?: boolean;
    toolCallsCount?: number | null;
    toolCalls?: unknown[];
    costUsd?: number | null;
  } = {},
): TrialMetricSource {
  const toolCalls = options.toolCalls ?? (Array.isArray(execution?.toolCalls) ? (execution.toolCalls as unknown[]) : []);
  return {
    raw: options.raw ?? {},
    trajectory: trajectoryFromExecution(execution ?? {}, execution ? String(execution.finalOutput ?? "") : null),
    toolCallsAvailable: options.toolCallsAvailable ?? false,
    toolCallsCount: options.toolCallsCount ?? null,
    toolCalls,
    costUsd: options.costUsd ?? null,
  };
}

test("trialMetricValues uses canonical engine score and execution metrics instead of grade weights or transcript length", () => {
  const execution = {
    status: "completed",
    finalOutput: "refund approved",
    transcript: [
      { role: "user", content: "Can I get a refund?" },
      { role: "assistant", content: "refund approved" },
    ],
    toolCalls: [{ id: "call-1", name: "lookup_order", arguments: {}, status: "ok" }],
    approvals: [],
    metrics: { latencyMs: 12, turns: 1, modelCalls: 3, toolCalls: 1, costUsd: 0.02 },
    trajectory: {
      schema_version: "ATIF-v1.8",
      steps: [
        { step_id: 0, source: "user", message: "Can I get a refund?" },
        { step_id: 1, source: "agent", message: "checking order" },
        { step_id: 2, source: "agent", message: "refund approved" },
      ],
    },
  };
  const canonical = {
    engineVersion: "0.2.0",
    score: 0.25,
    trial: {
      score: 0.25,
      execution,
      grades: [
        { graderIndex: 0, type: "text", status: "passed", score: 1, weight: 9, message: "ok" },
        { graderIndex: 1, type: "text", status: "failed", score: 0, weight: 1, message: "missing" },
      ],
    },
  };
  const source = metricSource(execution, {
    raw: { canonical },
    toolCallsAvailable: true,
    toolCallsCount: 1,
    toolCalls: execution.toolCalls,
    costUsd: 0.02,
  });

  assert.deepEqual(trialMetricValues(source), {
    steps: 3,
    tools: 1,
    modelCalls: 3,
    costUsd: 0.02,
    score: 0.25,
    durationMs: 12,
    tokens: null,
  });
});

test("trialMetricValues keeps response-only transcript evidence out of steps and leaves unknown metrics null", () => {
  const execution = {
    status: "completed",
    finalOutput: "hello",
    transcript: [
      { role: "user", content: "hi" },
      { role: "assistant", content: "hello" },
    ],
    toolCalls: [],
    approvals: [],
    metrics: { latencyMs: 5, turns: 1, toolCalls: 0 },
  };
  const source = metricSource(execution, { costUsd: null });

  assert.equal(source.trajectory.available, false);
  assert.equal(source.trajectory.steps.length, 2);
  assert.deepEqual(trialMetricValues(source), {
    steps: null,
    tools: null,
    modelCalls: null,
    costUsd: null,
    score: null,
    durationMs: 5,
    tokens: null,
  });
});

test("trialMetricValues reports partial metrics available on a running trial without status gating", () => {
  const source = metricSource(
    {
      status: "running",
      transcript: [{ role: "user", content: "working" }],
      toolCalls: [
        { id: "call-1", name: "lookup", arguments: {} },
        { id: "call-2", name: "update", arguments: {} },
      ],
      metrics: { latencyMs: 0, turns: 1, toolCalls: 2 },
    },
    {
      toolCallsAvailable: true,
      toolCallsCount: 2,
      toolCalls: [{ id: "call-1" }, { id: "call-2" }],
      costUsd: 0.001,
    },
  );

  assert.deepEqual(trialMetricValues(source), {
    steps: null,
    tools: 2,
    modelCalls: null,
    costUsd: 0.001,
    score: null,
    durationMs: 0,
    tokens: null,
  });
});

test("trialMetricValues preserves reported zero values instead of treating them as unknown", () => {
  const execution = {
    status: "completed",
    finalOutput: "",
    transcript: [],
    toolCalls: [],
    approvals: [],
    metrics: { latencyMs: 0, turns: 0, modelCalls: 0, toolCalls: 0, costUsd: 0 },
    trajectory: { schema_version: "ATIF-v1.8", steps: [] },
  };
  const canonical = { engineVersion: "0.2.0", score: 0, trial: { score: 0, execution } };
  const source = metricSource(execution, {
    raw: { canonical },
    toolCallsAvailable: true,
    toolCallsCount: 0,
    toolCalls: [],
    costUsd: 0,
  });

  assert.deepEqual(trialMetricValues(source), {
    steps: 0,
    tools: 0,
    modelCalls: 0,
    costUsd: 0,
    score: 0,
    durationMs: 0,
    tokens: null,
  });
});

test("trialMetricValues can read metrics from the flattened canonicalExecution fallback", () => {
  const execution = {
    status: "completed",
    finalOutput: "done",
    transcript: [{ role: "assistant", content: "done" }],
    toolCalls: [],
    approvals: [],
    metrics: { latencyMs: 8, turns: 1, modelCalls: 2, toolCalls: 0, costUsd: 0.004 },
  };
  const source = metricSource(execution, { raw: { canonicalExecution: execution } });

  assert.deepEqual(trialMetricValues(source), {
    steps: null,
    tools: null,
    modelCalls: 2,
    costUsd: 0.004,
    score: null,
    durationMs: 8,
    tokens: null,
  });
});

test("runProgress reports live completed, passed, failed, percent and elapsed values", () => {
  const now = Date.parse("2026-12-30T10:01:15.000Z");
  const progress = runProgress(
    {
      status: "running",
      totalCases: 4,
      completedCases: 2,
      passedCases: 1,
      createdAt: "2026-12-30T10:00:00.000Z",
      startedAt: "2026-12-30T10:00:10.000Z",
      completedAt: null,
    },
    now,
  );

  assert.deepEqual(progress, {
    completed: 2,
    total: 4,
    passed: 1,
    failed: 1,
    percent: 50,
    elapsedMs: 65_000,
    elapsed: "1m 05s",
  });
});

test("runProgress freezes elapsed time at completedAt for terminal jobs and uses createdAt while queued", () => {
  const completed = runProgress(
    {
      status: "completed",
      totalCases: 3,
      completedCases: 3,
      passedCases: 2,
      createdAt: "2026-12-30T10:00:00.000Z",
      startedAt: "2026-12-30T10:00:05.000Z",
      completedAt: "2026-12-30T10:02:05.000Z",
    },
    Date.parse("2026-12-30T11:00:00.000Z"),
  );
  assert.equal(completed.failed, 1);
  assert.equal(completed.percent, 100);
  assert.equal(completed.elapsedMs, 120_000);
  assert.equal(completed.elapsed, "2m 00s");

  const queued = runProgress(
    {
      status: "queued",
      totalCases: 2,
      completedCases: 0,
      passedCases: 0,
      createdAt: "2026-12-30T10:00:00.000Z",
      startedAt: null,
      completedAt: null,
    },
    Date.parse("2026-12-30T10:00:05.000Z"),
  );
  assert.equal(queued.failed, 0);
  assert.equal(queued.percent, 0);
  assert.equal(queued.elapsedMs, 5_000);
  assert.equal(queued.elapsed, "5s");
});

test("formatElapsed formats compact seconds, minutes and hours and unknown values as an em dash", () => {
  assert.equal(formatElapsed(null), "—");
  assert.equal(formatElapsed(999), "0s");
  assert.equal(formatElapsed(59_999), "59s");
  assert.equal(formatElapsed(60_000), "1m 00s");
  assert.equal(formatElapsed(3_661_000), "1h 01m");
});

test("token totals preserve zero and only sum complete input/output counts", () => {
  const source = (metrics: Record<string, unknown>) => metricSource(null, { raw: { canonical: { trial: { execution: { metrics } } } } });
  assert.equal(trialMetricValues(source({ totalTokens: 0, inputTokens: 12, outputTokens: 3 })).tokens, 0);
  assert.equal(trialMetricValues(source({ inputTokens: 12, outputTokens: 3, cacheReadTokens: 10 })).tokens, 15);
  assert.equal(trialMetricValues(source({ inputTokens: 12 })).tokens, null);
  assert.equal(formatTrialCost(null), "—");
  assert.equal(formatTrialCost(0.000001), "<$0.0001");
  assert.equal(formatTrialCost(0), "$0.0000");
});

test("unavailable cost coverage overrides a stored zero", () => {
  const source = metricSource(null, { costUsd: 0 });
  source.trajectory.coverage = { cost: "unavailable" };
  assert.equal(trialMetricValues(source).costUsd, null);
});
