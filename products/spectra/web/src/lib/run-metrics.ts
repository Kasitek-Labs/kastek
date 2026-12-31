import type { Run } from "./types";

function rec(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function numberValue(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function parseTimestamp(value: string | null | undefined): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

export interface TrialMetricSource {
  raw: Record<string, unknown>;
  trajectory: {
    available: boolean;
    coverage?: Record<string, string>;
    steps: unknown[];
    metrics?: Record<string, unknown> | null;
    totalWork?: Record<string, unknown> | null;
  };
  toolCallsAvailable: boolean;
  toolCallsCount: number | null;
  toolCalls: unknown[];
  costUsd?: number | null;
}

export interface TrialMetricValues {
  steps: number | null;
  tools: number | null;
  modelCalls: number | null;
  costUsd: number | null;
  score: number | null;
  durationMs: number | null;
  tokens: number | null;
}

/**
 * Read table metrics from canonical trial evidence only. Unknown values stay
 * null (rendered as "—") and are never inferred from transcript messages or a
 * weighted pass ratio over grader results.
 */
export function trialMetricValues(trial: TrialMetricSource): TrialMetricValues {
  const canonical = rec(trial.raw.canonical);
  const canonicalTrial = rec(canonical.trial);
  const canonicalExecution = rec(canonicalTrial.execution);
  const execution =
    Object.keys(canonicalExecution).length > 0 ? canonicalExecution : rec(trial.raw.canonicalExecution);
  const executionMetrics = rec(execution.metrics);

  const steps = trial.trajectory.available ? trial.trajectory.steps.length : null;
  const toolCount = numberValue(trial.toolCallsCount);
  const tools = trial.toolCallsAvailable ? toolCount ?? trial.toolCalls.length : null;
  const modelCalls =
    numberValue(executionMetrics.modelCalls) ??
    numberValue(trial.trajectory.metrics?.modelCalls) ??
    numberValue(trial.trajectory.totalWork?.modelCalls);
  const costUsd = trial.trajectory.coverage?.cost === "unavailable"
    ? null
    : numberValue(executionMetrics.costUsd) ?? numberValue(trial.trajectory.metrics?.costUsd)
      ?? numberValue(trial.trajectory.totalWork?.costUsd) ?? numberValue(trial.costUsd);
  const score = numberValue(canonical.score) ?? numberValue(canonicalTrial.score);

  const durationMs = numberValue(executionMetrics.latencyMs) ?? numberValue(trial.trajectory.metrics?.latencyMs) ?? numberValue(trial.trajectory.totalWork?.durationMs) ?? numberValue(trial.raw.latencyMs);
  const tokens = numberValue(executionMetrics.totalTokens) ?? numberValue(trial.trajectory.metrics?.totalTokens) ?? numberValue(trial.trajectory.totalWork?.totalTokens) ?? (
    numberValue(executionMetrics.inputTokens) !== null && numberValue(executionMetrics.outputTokens) !== null
      ? Number(executionMetrics.inputTokens) + Number(executionMetrics.outputTokens) : null
  );
  return { steps, tools, modelCalls, costUsd, score, durationMs, tokens };
}

export interface RunProgressValues {
  completed: number;
  total: number;
  passed: number;
  failed: number;
  percent: number;
  elapsedMs: number | null;
  elapsed: string;
}

export function formatElapsed(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return "—";
  const totalSeconds = Math.floor(ms / 1000);
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (totalMinutes < 60) return `${totalMinutes}m ${String(seconds).padStart(2, "0")}s`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${hours}h ${String(minutes).padStart(2, "0")}m`;
}

export function runProgress(
  run: Pick<Run, "status" | "totalCases" | "completedCases" | "passedCases" | "createdAt" | "startedAt" | "completedAt">,
  now = Date.now(),
): RunProgressValues {
  const total = Math.max(0, run.totalCases);
  const completed = Math.min(total, Math.max(0, run.completedCases));
  const passed = Math.min(completed, Math.max(0, run.passedCases));
  const failed = Math.max(0, completed - passed);
  const percent = total > 0 ? Math.min(100, Math.max(0, (completed / total) * 100)) : 0;
  const start = parseTimestamp(run.startedAt ?? run.createdAt);
  const terminal = run.status === "completed" || run.status === "failed" || run.status === "cancelled";
  const end = terminal ? parseTimestamp(run.completedAt) ?? now : now;
  const elapsedMs = start !== null ? Math.max(0, end - start) : null;
  return { completed, total, passed, failed, percent, elapsedMs, elapsed: formatElapsed(elapsedMs) };
}

export function formatTrialCost(value: number | null): string {
  if (value === null) return "—";
  if (value > 0 && value < 0.0001) return "<$0.0001";
  return `$${value.toFixed(4)}`;
}
