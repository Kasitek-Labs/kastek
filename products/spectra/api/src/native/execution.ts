import { compilePlan, executeTrial, redactValue, sha256Json } from "@kasitek/evals-core";
import type {
  FrozenPlan,
  GraderResult,
  JudgeOptions,
  PlanResult,
  RubricJudgeProvider,
  TargetAdapter,
  TargetCapabilities,
  TargetConfig,
  TrialHost,
  TrialResult,
} from "@kasitek/evals-contracts";
import type { Grade, NexusTargetConfig, SafeTargetSnapshot, SuiteSnapshot } from "../types.js";
import { canonicalSuiteSpec, type CanonicalEvalsSuite } from "./requirements.js";
import { NATIVE_AGENT_SERVER_CAPABILITIES } from "./readiness.js";

export type CanonicalSuiteInput = Pick<SuiteSnapshot, "id" | "name" | "description" | "requirements" | "tasks" | "cases">;

export function canonicalNativeSuite(suite: CanonicalSuiteInput): CanonicalEvalsSuite {
  return canonicalSuiteSpec({
    id: suite.id,
    name: suite.name,
    ...(suite.description ? { description: suite.description } : {}),
    requirements: suite.requirements ?? [],
    ...(suite.tasks && suite.tasks.length > 0 ? { tasks: suite.tasks } : {}),
    cases: suite.cases ?? [],
  });
}

export function nativeCanonicalTargetConfig(target: SafeTargetSnapshot): TargetConfig {
  const config = target.config as NexusTargetConfig;
  return {
    id: target.id,
    title: target.name,
    adapter: "agent-server",
    baseUrl: config.baseUrl ?? `https://nexus.invalid/${encodeURIComponent(config.connectionId)}`,
    agentId: config.agentId,
    deploymentId: config.deploymentId,
    ...(config.model ? { model: config.model } : {}),
    ...(config.timeoutMs !== undefined ? { timeoutMs: config.timeoutMs } : {}),
    options: {
      nexusConnectionId: config.connectionId,
      nexusVersionId: config.versionId,
    },
  };
}

export function compileNativeTrialPlan(input: {
  suite: CanonicalSuiteInput;
  target: SafeTargetSnapshot;
  planId: string;
  now?: string;
  taskId?: string;
  taskIds?: string[];
  capabilities?: TargetCapabilities;
}): { compiled: PlanResult; suite: CanonicalEvalsSuite; target: TargetConfig; suiteHash: string } {
  const suite = canonicalNativeSuite(input.suite);
  const suiteHash = sha256Json(suite as never);
  const target = nativeCanonicalTargetConfig(input.target);
  const taskIds = input.taskId ? [input.taskId] : input.taskIds;
  const compiled = compilePlan(
    { suite: suite as never, suiteHash },
    input.capabilities ?? { ...NATIVE_AGENT_SERVER_CAPABILITIES },
    {
      planId: input.planId,
      targetId: input.target.id,
      target,
      k: 1,
      ...(input.now ? { now: input.now } : {}),
      ...(taskIds && taskIds.length > 0 ? { selection: { taskIds } } : {}),
    },
  );
  return { compiled, suite, target, suiteHash };
}

export interface CanonicalTrialExecutionInput {
  plan: FrozenPlan;
  runId: string;
  target: TargetConfig;
  targetAdapter: TargetAdapter;
  taskId: string;
  trial: number;
  now?: () => string;
  extraSecrets?: string[];
  rubricJudge?: RubricJudgeProvider;
  judgeOptions?: JudgeOptions;
}

const sessionEnvironmentResolver: TrialHost["environmentResolver"] = {
  async prepare(context) {
    if (context.environment.kind !== "none") {
      throw new Error("Local fixture environments are not supported for deployed Agent Server evaluations");
    }
    return {
      id: `agent-session-${context.runId}-${context.taskId}-${context.trial}`,
      provider: "none",
      env: {},
      async snapshot() { return { state: {}, sideEffects: [] }; },
      async teardown() {},
    };
  },
};

export async function executeCanonicalTrial(input: CanonicalTrialExecutionInput): Promise<TrialResult> {
  const extraSecrets = (input.extraSecrets ?? []).filter((value) => typeof value === "string" && value.length > 0);
  const host: TrialHost = {
    runId: input.runId,
    target: input.target,
    targetAdapter: input.targetAdapter,
    environmentResolver: sessionEnvironmentResolver,
    evidenceSink: {
      async recordTrial() {},
    },
    clock: { now: input.now ?? (() => new Date().toISOString()) },
    redact: (value) => redactValue(value, extraSecrets.length > 0 ? { extraSecrets } : {}),
    ...(input.rubricJudge ? { rubricJudge: input.rubricJudge } : {}),
    ...(input.judgeOptions ? { judgeOptions: input.judgeOptions } : {}),
  };
  return executeTrial(input.plan, { taskId: input.taskId, trial: input.trial }, host);
}

export function gradeFromCanonicalResult(grade: GraderResult): Grade {
  const evidence = grade.evidence && typeof grade.evidence === "object" && !Array.isArray(grade.evidence)
    ? (grade.evidence as Record<string, unknown>)
    : {};
  const unsupportedRequired = evidence.unsupportedRequired === true;
  return {
    passed: grade.status === "passed",
    message: grade.message,
    status: grade.status,
    score: grade.score,
    graderType: grade.type,
    label: grade.label,
    weight: grade.weight,
    hardGate: grade.hardGate,
    required: grade.required ?? false,
    evidence,
    ...(grade.status === "error"
      ? {
          blocker: {
            code: unsupportedRequired ? "GRADER_CAPABILITY_UNSUPPORTED" : "GRADER_ERROR",
            message: grade.message,
          },
        }
      : {}),
  };
}

export function canonicalGradesFromTrial(trial: TrialResult): Grade[] {
  return trial.grades.map(gradeFromCanonicalResult);
}

export interface NativeTrialOutcome {
  status: "passed" | "failed" | "error";
  actual: string | null;
  grades: Grade[];
  passed: boolean;
  score: number;
  latencyMs: number;
  costUsd: number;
  error: string | null;
  errorKind: "setup" | "infrastructure" | "agent" | null;
  canonical: TrialResult;
}

function looksLikeInfrastructureError(message: string): boolean {
  return /timeout|timed out|econn|enotfound|network|fetch failed|socket|connection refused|connection reset|nexus_execution_failed/i.test(message);
}

export function nativeTrialOutcome(trial: TrialResult, adapterFailure?: string): NativeTrialOutcome {
  const executionFailed = trial.execution.status === "failed" || trial.execution.status === "cancelled";
  const status: NativeTrialOutcome["status"] = executionFailed
    ? "error"
    : trial.passed
      ? "passed"
      : "failed";
  const error = executionFailed
    ? trial.execution.error ?? trial.error ?? (trial.execution.status === "cancelled" ? "cancelled: trial cancelled" : "worker_error: Trial execution failed")
    : trial.error ?? null;
  const errorKind: NativeTrialOutcome["errorKind"] = executionFailed
    ? adapterFailure !== undefined || (error !== null && looksLikeInfrastructureError(error))
      ? "infrastructure"
      : "agent"
    : null;
  return {
    status,
    actual: executionFailed ? null : trial.execution.finalOutput,
    grades: executionFailed ? [] : canonicalGradesFromTrial(trial),
    passed: !executionFailed && trial.passed,
    score: trial.score,
    latencyMs: Math.max(0, Math.round(trial.execution.metrics.latencyMs ?? 0)),
    costUsd: trial.execution.metrics.costUsd ?? 0,
    error,
    errorKind,
    canonical: trial,
  };
}
