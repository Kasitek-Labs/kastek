import { copyFile, mkdir, access } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { TrialResult } from "@kasitek/evals-contracts";
import { gradeHostedOutput } from "@kasitek/evals-host";
import {
  CodexRuntimeAdapter,
  IsolatedRuntimeWorkspaceManager,
  OpenCodeRuntimeAdapter,
} from "@kasitek/evals-targets";
import { TargetExecutionError, type TargetPolicy } from "./engine.js";
import type { RunRecord, RuntimeCliTargetConfig, TrialRecord } from "./types.js";

const HOST_ENV_ALLOWLIST: Record<"codex" | "opencode", string[]> = {
  codex: [
    "OPENAI_API_KEY",
    "OPENAI_BASE_URL",
    "OPENAI_ORG_ID",
    "OPENAI_PROJECT_ID",
    "CODEX_API_KEY",
    "CODEX_MODEL",
  ],
  opencode: [
    "OPENCODE_API_KEY",
    "OPENCODE_MODEL",
    "OPENAI_API_KEY",
    "OPENAI_BASE_URL",
    "ANTHROPIC_API_KEY",
    "GOOGLE_GENERATIVE_AI_API_KEY",
    "OPENROUTER_API_KEY",
    "OPENCODE_CONFIG_CONTENT",
  ],
};

function hostRuntimeEnv(kind: "codex" | "opencode"): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of HOST_ENV_ALLOWLIST[kind]) {
    const value = process.env[key];
    if (typeof value === "string" && value.trim()) env[key] = value;
  }
  return env;
}

function scopeFor(input: { run: RunRecord; trial: TrialRecord; targetId: string }) {
  const repetition = 1;
  const scopeId = `${input.run.id}:${input.run.suiteId}:${input.trial.caseId}:${repetition}`;
  return {
    workspaceId: input.run.workspaceId,
    environmentId: "local-runner",
    environmentRevision: 1,
    executionId: input.run.id,
    arm: "single" as const,
    profileId: input.targetId,
    suiteId: input.run.suiteId,
    caseId: input.trial.caseId,
    repetition,
    scopeId,
    namespace: `spectra-${input.trial.caseId}`.replace(/[^A-Za-z0-9._-]/g, "-").slice(0, 120),
    labels: { "evals.suite": input.run.suiteId, "evals.case": input.trial.caseId },
    trialKey: `${input.run.id}:single:${input.targetId}:${input.run.suiteId}:${input.trial.caseId}:r${repetition}`,
  };
}

export interface RuntimeCliExecutionOptions {
  run: RunRecord;
  trial: TrialRecord;
  config: RuntimeCliTargetConfig;
  policy: TargetPolicy;
  signal?: AbortSignal;
}

export async function executeRuntimeCliTrial(
  options: RuntimeCliExecutionOptions,
): Promise<{ trial: TrialResult; runtimeInfo: Record<string, unknown> }> {
  const kind = options.run.targetSnapshot.kind === "opencode" ? "opencode" : "codex";
  if (!options.policy.allowPrivateTargets && process.env.SPECTRA_ALLOW_LOCAL_RUNTIME_TARGETS !== "true") {
    throw new TargetExecutionError(
      "runtime_runner_required",
      `${kind} targets require an ephemeral sandbox environment or an authorized local/private runner; no compatible runner is available`,
    );
  }
  const config = options.config;
  const command = config.command ?? kind;
  const version = config.version;
  const versionPin = { kind, ...(version ? { version } : {}) } as const;
  const workspaces = new IsolatedRuntimeWorkspaceManager();
  const runtime = kind === "codex"
    ? new CodexRuntimeAdapter({
        command,
        versionPin,
        ...(config.model ? { modelName: config.model } : {}),
        baseEnv: hostRuntimeEnv(kind),
        workspaceManager: workspaces,
      })
    : new OpenCodeRuntimeAdapter({
        command,
        versionPin,
        ...(config.model ? { modelName: config.model } : {}),
        baseEnv: hostRuntimeEnv(kind),
        workspaceManager: workspaces,
      });

  let resolvedVersion: string | undefined;
  try {
    const resolved = await runtime.resolveVersion(versionPin);
    resolvedVersion = resolved.resolved.version ?? resolved.digest;
  } catch (error) {
    throw new TargetExecutionError(
      "runtime_version_unavailable",
      error instanceof Error ? error.message : String(error),
    );
  }

  const scope = scopeFor({ run: options.run, trial: options.trial, targetId: options.run.targetSnapshot.id });
  const task = {
    id: options.trial.caseId,
    title: options.trial.caseTitle,
    turns: [{ content: options.trial.input }],
    graders: [],
  };
  const optionFiles = config.options && typeof config.options.files === "object" && config.options.files && !Array.isArray(config.options.files)
    ? Object.fromEntries(
        Object.entries(config.options.files as Record<string, unknown>).filter(
          (entry): entry is [string, string] => typeof entry[1] === "string",
        ),
      )
    : {};
  const timeoutMs = config.timeoutMs ?? 120_000;
  const startedAt = new Date().toISOString();
  const workspace = await runtime.prepareWorkspace({
    scopeId: scope.scopeId,
    taskId: options.trial.caseId,
    trial: 1,
    ...(Object.keys(optionFiles).length > 0 ? { files: optionFiles } : {}),
    cwd: "",
    network: "none",
    resourceLimits: { timeoutSeconds: Math.max(1, Math.ceil(timeoutMs / 1000)) },
  });
  if (config.options?.hostAuthSeed === true) {
    const home = process.env.HOME || homedir();
    const candidates = kind === "codex"
      ? [
          { source: process.env.CODEX_HOST_AUTH_FILE || join(home, ".codex", "auth.json"), target: ".codex-home/auth.json" },
          { source: process.env.CODEX_HOST_CONFIG_FILE || join(home, ".codex", "config.toml"), target: ".codex-home/config.toml" },
        ]
      : [
          { source: process.env.OPENCODE_HOST_AUTH_FILE || join(home, ".local", "share", "opencode", "auth.json"), target: ".local/share/opencode/auth.json" },
          { source: process.env.OPENCODE_HOST_CONFIG_FILE || join(home, ".config", "opencode", "opencode.jsonc"), target: ".config/opencode/opencode.jsonc" },
        ];
    for (const candidate of candidates) {
      try {
        await access(candidate.source);
        const destination = join(workspace.cwd, candidate.target);
        await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
        await copyFile(candidate.source, destination);
      } catch {
        // Optional host auth seed; missing files leave the CLI to its own authentication.
      }
    }
  }
  let cleanupFailures: string[] = [];
  try {
    const invoked = await runtime.invoke({
      workspace: { id: workspace.id, cwd: workspace.cwd },
      task,
      turns: task.turns,
      scope,
      ...(options.signal ? { signal: options.signal } : {}),
      timeoutMs,
      network: "none",
      resourceLimits: { timeoutSeconds: Math.max(1, Math.ceil(timeoutMs / 1000)) },
    });
    const collected = await runtime.collectEvidence({ workspaceId: workspace.id }).catch(() => invoked.evidence);
    const evidence = {
      ...collected,
      ...invoked.evidence,
      filesystemDiff: invoked.evidence.filesystemDiff ?? collected.filesystemDiff,
      testResults: collected.testResults ?? invoked.evidence.testResults,
    };
    const executionFailed = invoked.execution.status !== "completed";
    const runtimeEvidence = JSON.parse(JSON.stringify({
      ...evidence,
      exitStatus: evidence.exitStatus ?? (executionFailed ? 1 : 0),
      durationMs: evidence.durationMs ?? Date.now() - Date.parse(startedAt),
      secretsRedacted: true,
    })) as Record<string, unknown>;
    const execution = {
      ...invoked.execution,
      metrics: {
        ...invoked.execution.metrics,
        latencyMs: invoked.execution.metrics.latencyMs || Math.max(0, Date.now() - Date.parse(startedAt)),
        turns: 1,
      },
      runtimeEvidence,
      cleanupFailures,
    };
    const graded = gradeHostedOutput(options.trial.grader, execution.finalOutput, options.trial.expected, options.trial.caseId);
    const passed = !executionFailed && graded.passed;
    const gradeResult = {
      graderIndex: 0,
      type: "text" as const,
      label: options.trial.caseTitle,
      status: (executionFailed ? "error" : passed ? "passed" : "failed") as "error" | "passed" | "failed",
      score: passed ? 1 : 0,
      weight: 1,
      hardGate: false,
      required: true,
      evidence: { output: execution.finalOutput },
      message: execution.error ?? graded.message,
    };
    const completedAt = new Date().toISOString();
    const canonical: TrialResult = {
      runId: options.run.id,
      taskId: options.trial.caseId,
      taskTitle: options.trial.caseTitle,
      trial: 1,
      trialId: options.trial.id,
      targetId: options.run.targetId,
      startedAt,
      completedAt,
      status: execution.status,
      execution,
      grades: [gradeResult],
      score: passed ? 1 : 0,
      passed,
      hardGateViolations: 0,
      ...(execution.error ? { error: execution.error } : {}),
    };
    const files = Array.isArray(runtimeEvidence.filesystemDiff) ? runtimeEvidence.filesystemDiff as Array<{ path: string; change: string }> : [];
    const tests = Array.isArray(runtimeEvidence.testResults) ? runtimeEvidence.testResults as Array<{ name: string; status: string }> : [];
    return {
      trial: canonical,
      runtimeInfo: {
        kind,
        command,
        version: resolvedVersion,
        exitStatus: runtimeEvidence.exitStatus,
        workspaceDiff: files.map((entry) => `${entry.change}:${entry.path}`),
        verifierResults: tests,
        cleanupStatus: cleanupFailures.length ? "failed" : "cleaned",
      },
    };
  } finally {
    const cleanup = await runtime.cleanup({ workspaceId: workspace.id });
    if (cleanup.status !== "cleaned") cleanupFailures.push(cleanup.detail ?? `cleanup ${cleanup.status}`);
  }
}
