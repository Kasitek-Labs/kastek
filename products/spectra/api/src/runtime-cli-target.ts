import { access, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { JudgeOptions, JsonObject, RubricJudgeProvider, TrialResult } from "@kasitek/evals-contracts";
import { gradeHostedOutput } from "@kasitek/evals-host";
import {
  CodexRuntimeAdapter,
  IsolatedRuntimeWorkspaceManager,
  OpenCodeRuntimeAdapter,
  defaultRuntimeCommandRunner,
  type RuntimeCommandResult,
} from "@kasitek/evals-targets";
import { TargetExecutionError, type TargetPolicy } from "./engine.js";
import type { RunRecord, RuntimeCliTargetConfig, TrialRecord } from "./types.js";
import { gradeCanonicalExecution, taskHasManagedRubricGraders } from "./managed-grader.js";

const HOST_ENV_ALLOWLIST: Record<"codex" | "opencode", string[]> = {
  codex: [
    "OPENAI_API_KEY",
    "OPENAI_BASE_URL",
    "OPENAI_ORG_ID",
    "OPENAI_PROJECT_ID",
    "CODEX_API_KEY",
    "CODEX_MODEL",
    "OPENROUTER_API_KEY",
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

interface RuntimeVerifierConfig {
  command: string;
  args?: string[];
  timeoutMs?: number;
}

function verifierConfigFrom(options: Record<string, unknown> | undefined): RuntimeVerifierConfig | undefined {
  const raw = options?.verifier;
  if (raw === undefined || raw === null) return undefined;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new TargetExecutionError("runtime_target_invalid", "Runtime options.verifier must be an object");
  }
  const record = raw as Record<string, unknown>;
  const allowed = new Set(["command", "args", "timeoutMs"]);
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) throw new TargetExecutionError("runtime_target_invalid", `Runtime options.verifier has unknown field "${key}"`);
  }
  if (typeof record.command !== "string" || !record.command.trim()) {
    throw new TargetExecutionError("runtime_target_invalid", "Runtime options.verifier.command must be a non-empty string");
  }
  let args: string[] | undefined;
  if (record.args !== undefined) {
    if (!Array.isArray(record.args) || record.args.some((entry) => typeof entry !== "string" || entry.includes("\0"))) {
      throw new TargetExecutionError("runtime_target_invalid", "Runtime options.verifier.args must be an array of strings");
    }
    args = record.args.map(String);
  }
  if (record.timeoutMs !== undefined && (typeof record.timeoutMs !== "number" || !Number.isFinite(record.timeoutMs) || record.timeoutMs < 1)) {
    throw new TargetExecutionError("runtime_target_invalid", "Runtime options.verifier.timeoutMs must be a positive number");
  }
  return {
    command: record.command.trim(),
    ...(args ? { args } : {}),
    ...(record.timeoutMs !== undefined ? { timeoutMs: Math.min(Math.round(record.timeoutMs as number), 600_000) } : {}),
  };
}

const RUNTIME_INTERNAL_PREFIXES = [
  ".evals/",
  ".codex-home/",
  ".local/",
  ".cache/",
  ".config/opencode/",
  ".opencode/",
  ".bun-",
  "codex-bwrap-synthetic-mount-targets-",
];

function isRuntimeInternalPath(path: string): boolean {
  return RUNTIME_INTERNAL_PREFIXES.some((prefix) => path === prefix.replace(/\/$/, "") || path.startsWith(prefix));
}

function parseCommandAllowlist(envVar: string): Set<string> {
  const raw = process.env[envVar] ?? "";
  return new Set(
    raw
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean),
  );
}

function collectSeededSecrets(filename: string, content: string): string[] {
  const secrets: string[] = [];
  const push = (value: unknown) => {
    if (typeof value === "string" && value.length >= 8) secrets.push(value);
  };
  if (filename.endsWith(".json")) {
    try {
      const parsed: unknown = JSON.parse(content);
      const walk = (node: unknown) => {
        if (typeof node === "string") {
          push(node);
          return;
        }
        if (Array.isArray(node)) {
          node.forEach(walk);
          return;
        }
        if (node && typeof node === "object") {
          for (const value of Object.values(node as Record<string, unknown>)) walk(value);
        }
      };
      walk(parsed);
    } catch {
      // Non-JSON auth files are still redacted via pattern rules below.
    }
    return secrets;
  }
  for (const line of content.split(/\r?\n/)) {
    const match = line.match(/(?:token|key|secret|password)\s*=\s*["']?([^"'\s#]+)/i);
    if (match?.[1]) push(match[1]);
  }
  return secrets;
}

function redactRuntimeOutput(value: string, secrets: string[]): string {
  let out = value;
  for (const secret of secrets) {
    if (secret && secret.length >= 4) out = out.split(secret).join("[REDACTED]");
  }
  return out
    .replace(/(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, "$1 [REDACTED]")
    .replace(/\b(sk|pk)[-_][A-Za-z0-9_-]{8,}/g, "[REDACTED]");
}

function verifierResult(input: {
  config: RuntimeVerifierConfig;
  result?: RuntimeCommandResult;
  error?: unknown;
  secrets: string[];
}): { name: string; status: "passed" | "failed"; detail: string; exitCode: number; timedOut: boolean } {
  const exitCode = input.result?.code ?? 127;
  const timedOut = exitCode === 124 || input.result?.signal === "SIGTERM";
  const output = redactRuntimeOutput(
    [input.result?.stdout, input.result?.stderr, input.error instanceof Error ? input.error.message : input.error ? String(input.error) : ""]
      .filter((part) => part && String(part).trim())
      .join("\n")
      .trim(),
    input.secrets,
  ).slice(0, 4000);
  const commandLabel = [input.config.command, ...(input.config.args ?? [])].join(" ");
  return {
    name: "independent verifier",
    status: exitCode === 0 && !timedOut ? "passed" : "failed",
    exitCode,
    timedOut,
    detail: `exit ${exitCode}${timedOut ? " (timed out)" : ""} · ${commandLabel}${output ? ` · ${output}` : ""}`,
  };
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
  /** Canonical task from the run suite snapshot when managed rubric grading is required. */
  task?: Record<string, unknown>;
  rubricJudge?: RubricJudgeProvider;
  judgeOptions?: JudgeOptions;
}

export async function executeRuntimeCliTrial(
  options: RuntimeCliExecutionOptions,
): Promise<{ trial: TrialResult; runtimeInfo: Record<string, unknown> }> {
  const kind = options.run.targetSnapshot.kind === "opencode" ? "opencode" : "codex";
  if (process.env.SPECTRA_ALLOW_LOCAL_RUNTIME_TARGETS !== "true") {
    throw new TargetExecutionError(
      "runtime_runner_required",
      `${kind} local host targets require SPECTRA_ALLOW_LOCAL_RUNTIME_TARGETS=true or an ephemeral sandbox environment`,
    );
  }
  const config = options.config;
  const command = config.command ?? kind;
  const allowedRuntimeCommands = parseCommandAllowlist("SPECTRA_ALLOWED_RUNTIME_COMMANDS");
  if (command !== kind && !allowedRuntimeCommands.has(command)) {
    throw new TargetExecutionError(
      "runtime_command_not_allowed",
      `Runtime command "${command}" is not allowed on this host; use "${kind}" or add it to SPECTRA_ALLOWED_RUNTIME_COMMANDS`,
    );
  }
  const verifier = verifierConfigFrom(config.options);
  if (verifier) {
    const allowedVerifierCommands = parseCommandAllowlist("SPECTRA_ALLOWED_VERIFIER_COMMANDS");
    if (!allowedVerifierCommands.has(verifier.command)) {
      throw new TargetExecutionError(
        "runtime_verifier_not_allowed",
        `Verifier command "${verifier.command}" is not allowed on this host; configure SPECTRA_ALLOWED_VERIFIER_COMMANDS`,
      );
    }
  }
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
  const optionFiles: Record<string, string> = config.options && typeof config.options.files === "object" && config.options.files && !Array.isArray(config.options.files)
    ? Object.fromEntries(
        Object.entries(config.options.files as Record<string, unknown>).filter(
          (entry): entry is [string, string] => typeof entry[1] === "string",
        ),
      )
    : {};
  const seededSecrets: string[] = [];
  if (config.options?.hostAuthSeed === true) {
    if (process.env.SPECTRA_ALLOW_HOST_AUTH_SEED !== "true") {
      throw new TargetExecutionError(
        "runtime_host_auth_seed_disabled",
        "Host auth seeding is disabled on this runner; set SPECTRA_ALLOW_HOST_AUTH_SEED=true only on trusted local development hosts",
      );
    }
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
        const content = await readFile(candidate.source, "utf8");
        optionFiles[candidate.target] = content;
        seededSecrets.push(...collectSeededSecrets(candidate.source, content));
      } catch {
        // Optional host auth seed; missing files leave the CLI to its own authentication.
      }
    }
  }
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
  const cleanupFailures: string[] = [];
  let cleaned = false;
  const cleanupWorkspace = async (): Promise<void> => {
    if (cleaned) return;
    cleaned = true;
    try {
      const cleanup = await runtime.cleanup({ workspaceId: workspace.id });
      if (cleanup.status !== "cleaned") cleanupFailures.push(cleanup.detail ?? `cleanup ${cleanup.status}`);
    } catch (error) {
      cleanupFailures.push(error instanceof Error ? error.message : String(error));
    }
  };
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
    const rawDiff = invoked.evidence.filesystemDiff ?? collected.filesystemDiff;
    const evidence = {
      ...collected,
      ...invoked.evidence,
      filesystemDiff: rawDiff?.filter((entry) => !isRuntimeInternalPath(entry.path)),
      testResults: collected.testResults ?? invoked.evidence.testResults,
    };
    let check: ReturnType<typeof verifierResult> | undefined;
    if (verifier) {
      let outcome: RuntimeCommandResult | undefined;
      let verifierError: unknown;
      try {
        outcome = await defaultRuntimeCommandRunner(verifier.command, verifier.args ?? [], {
          cwd: workspace.cwd,
          env: { PATH: process.env.PATH ?? "", HOME: workspace.cwd, TMPDIR: workspace.cwd },
          ...(options.signal ? { signal: options.signal } : {}),
          timeoutMs: verifier.timeoutMs ?? timeoutMs,
        });
      } catch (error) {
        verifierError = error;
      }
      const secretValues = [
        ...Object.values(hostRuntimeEnv(kind)),
        ...seededSecrets,
      ].filter((value) => value.length >= 4);
      check = verifierResult({
        config: verifier,
        ...(outcome ? { result: outcome } : {}),
        ...(verifierError !== undefined ? { error: verifierError } : {}),
        secrets: secretValues,
      });
    }
    const verifierFailed = check?.status === "failed";
    const executionFailed = invoked.execution.status !== "completed";
    const runtimeEvidence = JSON.parse(JSON.stringify({
      ...evidence,
      ...(check
        ? {
            testResults: [{ name: check.name, status: check.status, detail: check.detail }],
            verifier: {
              command: verifier!.command,
              ...(verifier!.args ? { args: verifier!.args } : {}),
              exitCode: check.exitCode,
              timedOut: check.timedOut,
              result: { name: check.name, status: check.status, detail: check.detail },
            },
          }
        : {}),
      exitStatus: evidence.exitStatus ?? (executionFailed ? 1 : 0),
      durationMs: evidence.durationMs ?? Date.now() - Date.parse(startedAt),
      secretsRedacted: true,
    })) as JsonObject;
    await cleanupWorkspace();
    const execution = {
      ...invoked.execution,
      metrics: {
        ...invoked.execution.metrics,
        latencyMs: invoked.execution.metrics.latencyMs || Math.max(0, Date.now() - Date.parse(startedAt)),
        turns: 1,
      },
      ...(executionFailed && !invoked.execution.error
        ? { error: evidence.unavailable?.[0] ?? `${kind} runtime exited with a nonzero status` }
        : {}),
      runtimeEvidence,
      cleanupFailures,
    };
    const failedOverall = executionFailed || Boolean(verifierFailed);
    const useCanonicalJudge = Boolean(
      options.rubricJudge && taskHasManagedRubricGraders(options.task as { graders?: unknown[] } | undefined),
    );
    const completedAt = new Date().toISOString();
    let grades: TrialResult["grades"];
    let passed: boolean;
    let score: number;
    let hardGateViolations = 0;
    if (useCanonicalJudge) {
      const summary = await gradeCanonicalExecution({
        task: options.task,
        execution: {
          ...execution,
          status: executionFailed ? "failed" : "completed",
        },
        rubricJudge: options.rubricJudge,
        ...(options.judgeOptions ? { judgeOptions: options.judgeOptions } : {}),
        ...(options.signal ? { signal: options.signal } : {}),
      });
      passed = !failedOverall && summary.passed;
      score = passed ? summary.score : 0;
      hardGateViolations = summary.hardGateViolations;
      grades = summary.results;
    } else {
      const graded = gradeHostedOutput(options.trial.grader, execution.finalOutput, options.trial.expected, options.trial.caseId);
      passed = !failedOverall && graded.passed;
      score = passed ? 1 : 0;
      grades = [{
        graderIndex: 0,
        type: "text" as const,
        label: options.trial.caseTitle,
        status: (executionFailed ? "error" : passed ? "passed" : "failed") as "error" | "passed" | "failed",
        score: passed ? 1 : 0,
        weight: 1,
        hardGate: false,
        required: true,
        evidence: { output: execution.finalOutput, ...(check ? { verifier: { exitCode: check.exitCode, status: check.status, detail: check.detail } } : {}) },
        message: execution.error ?? (verifierFailed ? `independent verifier failed: ${check!.detail}` : graded.message),
      }];
    }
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
      grades,
      score,
      passed,
      hardGateViolations,
      ...(execution.error ? { error: execution.error } : {}),
    };
    const files = Array.isArray(runtimeEvidence.filesystemDiff) ? runtimeEvidence.filesystemDiff as Array<{ path: string; change: string }> : [];
    const tests = Array.isArray(runtimeEvidence.testResults) ? runtimeEvidence.testResults as Array<{ name: string; status: string; detail?: string }> : [];
    return {
      trial: canonical,
      runtimeInfo: {
        kind,
        command,
        version: resolvedVersion,
        exitStatus: runtimeEvidence.exitStatus,
        workspaceDiff: files.map((entry) => `${entry.change}:${entry.path}`),
        verifierResults: tests,
        ...(check ? { verifierExitCode: check.exitCode, verifierTimedOut: check.timedOut } : {}),
        cleanupStatus: cleanupFailures.length ? "failed" : "cleaned",
        ...(cleanupFailures.length ? { cleanupDetail: cleanupFailures.join("; ") } : {}),
      },
    };
  } finally {
    await cleanupWorkspace();
  }
}
