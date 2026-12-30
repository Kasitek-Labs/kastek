import type { Run, Trial, WorkflowExecution } from "./types";

export type NewRunTab = "plan" | "quick";
export type RunOriginFilter = "all" | "plan" | "quick";
export type RunDetailTab = "cases" | "compare" | "evidence";
export type CaseStatusFilter = "all" | "failed" | "passed";

export interface RunOriginInfo {
  kind: "plan" | "quick";
  label: string;
  planId?: string;
  planName?: string;
  planRevision?: number;
  executionId?: string;
}

export function indexExecutionsByRunId(executions: WorkflowExecution[]): Map<string, WorkflowExecution> {
  const index = new Map<string, WorkflowExecution>();
  for (const exec of executions) {
    for (const runId of exec.runIds ?? []) {
      if (runId) index.set(runId, exec);
    }
    for (const run of exec.runs ?? []) {
      if (run.id) index.set(run.id, exec);
    }
  }
  return index;
}

export function resolveRunOrigin(run: Run, executionByRunId: Map<string, WorkflowExecution>): RunOriginInfo {
  const exec = executionByRunId.get(run.id);
  if (exec) {
    const planName = exec.planName || exec.planId;
    return {
      kind: "plan",
      label: planName,
      planId: exec.planId,
      planName,
      planRevision: exec.planRevision,
      executionId: exec.id,
    };
  }
  return {
    kind: "quick",
    label: "Quick job",
  };
}

export function filterRuns(
  runs: Run[],
  executionByRunId: Map<string, WorkflowExecution>,
  filters: { status: string; origin: RunOriginFilter; query: string },
): Run[] {
  const normalizedQuery = filters.query.trim().toLowerCase();
  return runs.filter((run) => {
    if (filters.status !== "all" && run.status !== filters.status) {
      return false;
    }
    const origin = resolveRunOrigin(run, executionByRunId);
    if (filters.origin !== "all" && origin.kind !== filters.origin) {
      return false;
    }
    if (!normalizedQuery) {
      return true;
    }
    const haystack = [
      run.id,
      run.suiteSnapshot?.name ?? "",
      run.targetSnapshot?.name ?? "",
      origin.planName ?? "",
      origin.planId ?? "",
    ];
    return haystack.some((value) => value.toLowerCase().includes(normalizedQuery));
  });
}

export function resolveInitialNewRunTab(options: {
  requestedTab?: NewRunTab;
  targetId?: string;
  suiteId?: string;
  planId?: string;
  activePlanCount: number;
}): NewRunTab {
  if (options.requestedTab) return options.requestedTab;
  if (options.planId) return "plan";
  if (options.targetId || options.suiteId) return "quick";
  return options.activePlanCount > 0 ? "plan" : "quick";
}

export function isTrialFailed(trial: Pick<Trial, "status" | "passed">): boolean {
  return trial.status === "failed" || trial.status === "error" || trial.passed === false;
}

export function isTrialPassed(trial: Pick<Trial, "status" | "passed">): boolean {
  return !isTrialFailed(trial) && (trial.status === "passed" || trial.passed === true);
}

export function filterTrialsByStatus(trials: Trial[], filter: CaseStatusFilter): Trial[] {
  if (filter === "failed") return trials.filter(isTrialFailed);
  if (filter === "passed") return trials.filter(isTrialPassed);
  return trials;
}

export function countTrialOutcomes(trials: Trial[]): { total: number; passed: number; failed: number } {
  let passed = 0;
  let failed = 0;
  for (const trial of trials) {
    if (isTrialFailed(trial)) failed += 1;
    else if (isTrialPassed(trial)) passed += 1;
  }
  return { total: trials.length, passed, failed };
}

export function countTrialStates(trials: Array<Pick<Trial, "status">>): { running: number; queued: number; completed: number } {
  let running = 0;
  let queued = 0;
  let completed = 0;
  for (const trial of trials) {
    if (trial.status === "running") running += 1;
    else if (trial.status === "queued") queued += 1;
    else if (trial.status !== "cancelled") completed += 1;
  }
  return { running, queued, completed };
}
