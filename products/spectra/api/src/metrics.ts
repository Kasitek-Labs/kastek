import type { SpectraStore } from "./store/types.js";

export interface QueueDelayMetrics {
  averageMs: number | null;
  maxMs: number | null;
  samples: number;
}

export interface CohortMetrics {
  workspaceId: string;
  generatedAt: string;
  runs: {
    total: number;
    completed: number;
    failed: number;
    cancelled: number;
    active: number;
  };
  trials: {
    total: number;
    passed: number;
    failed: number;
    error: number;
    cancelled: number;
  };
  failureRate: number | null;
  trialErrorRate: number | null;
  queueDelayMs: QueueDelayMetrics;
  timeToFirstCompletedRunMs: number | null;
  firstCompletedRun: {
    runId: string;
    createdAt: string;
    startedAt: string | null;
    completedAt: string;
    queueDelayMs: number | null;
    totalTimeMs: number;
  } | null;
  costUsd: number;
  costPerTrial: number | null;
}

const MAX_METRIC_RUNS = 100_000;

function elapsedSeconds(start: string | null | undefined, end: string | null | undefined): number | null {
  if (!start || !end) return null;
  const from = Date.parse(start);
  const to = Date.parse(end);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  return Math.max(0, to - from);
}

/**
 * Cohort/operator metrics derived from durable run, trial and usage records:
 * time to first completed run, queue delay, run and trial failure rates and
 * cost per trial. Computed on demand so the API needs no separate telemetry
 * pipeline; no prompts, outputs or secrets are included.
 */
export async function computeWorkspaceMetrics(store: SpectraStore, workspaceId: string): Promise<CohortMetrics> {
  const runs = await store.listRuns(workspaceId, MAX_METRIC_RUNS);
  const usage = await store.getUsage(workspaceId);
  const counts = { total: runs.length, completed: 0, failed: 0, cancelled: 0, active: 0 };
  const trials = { total: 0, passed: 0, failed: 0, error: 0, cancelled: 0 };
  const queueDelays: number[] = [];
  let earliestCreatedAt: string | null = null;
  const completedRuns: Array<{ run: (typeof runs)[number]; completedAt: string }> = [];

  for (const run of runs) {
    if (run.status === "completed") counts.completed += 1;
    else if (run.status === "failed") counts.failed += 1;
    else if (run.status === "cancelled") counts.cancelled += 1;
    else counts.active += 1;

    if (!earliestCreatedAt || Date.parse(run.createdAt) < Date.parse(earliestCreatedAt)) earliestCreatedAt = run.createdAt;
    const queueDelay = elapsedSeconds(run.createdAt, run.startedAt);
    if (queueDelay !== null) queueDelays.push(queueDelay);
    if (run.status === "completed" && run.completedAt) completedRuns.push({ run, completedAt: run.completedAt });

    for (const trial of await store.getTrials(run.id)) {
      trials.total += 1;
      if (trial.status === "passed") trials.passed += 1;
      else if (trial.status === "failed") trials.failed += 1;
      else if (trial.status === "error") trials.error += 1;
      else if (trial.status === "cancelled") trials.cancelled += 1;
    }
  }

  completedRuns.sort((a, b) => Date.parse(a.completedAt) - Date.parse(b.completedAt));
  const first = completedRuns[0] ?? null;
  const firstCompletedRun = first
    ? {
        runId: first.run.id,
        createdAt: first.run.createdAt,
        startedAt: first.run.startedAt,
        completedAt: first.completedAt,
        queueDelayMs: elapsedSeconds(first.run.createdAt, first.run.startedAt),
        totalTimeMs: elapsedSeconds(first.run.createdAt, first.completedAt) ?? 0,
      }
    : null;
  const timeToFirstCompletedRunMs = first && earliestCreatedAt
    ? elapsedSeconds(earliestCreatedAt, first.completedAt)
    : null;
  const terminalRuns = counts.completed + counts.failed + counts.cancelled;
  const finishedTrials = trials.passed + trials.failed + trials.error;
  const costUsd = Number(usage.costUsd.toFixed(6));

  return {
    workspaceId,
    generatedAt: new Date().toISOString(),
    runs: counts,
    trials,
    failureRate: terminalRuns > 0 ? Number((counts.failed / terminalRuns).toFixed(4)) : null,
    trialErrorRate: finishedTrials > 0 ? Number((trials.error / finishedTrials).toFixed(4)) : null,
    queueDelayMs: {
      averageMs: queueDelays.length > 0 ? Math.round(queueDelays.reduce((sum, value) => sum + value, 0) / queueDelays.length) : null,
      maxMs: queueDelays.length > 0 ? Math.max(...queueDelays) : null,
      samples: queueDelays.length,
    },
    timeToFirstCompletedRunMs,
    firstCompletedRun,
    costUsd,
    costPerTrial: usage.trialCount > 0 ? Number((costUsd / usage.trialCount).toFixed(6)) : null,
  };
}
