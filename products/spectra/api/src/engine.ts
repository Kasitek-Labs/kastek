import { lookup } from "node:dns/promises";
import {
  HostTargetExecutionError as TargetExecutionError,
  assertHostNetworkAllowed,
  canonicalSuiteHashForHostedSuite,
  compareHostedRuns,
  compileHostedPlan,
  gradeHostedOutput,
  isHostPrivateAddress,
  renderHostedRequestTemplate,
  readHostedOutputPath,
  runHostedTarget,
  sha256Json,
  validateHostTargetUrl,
  type HostedRunSnapshot,
  type HostedTrialRecord,
} from "@kasitek/evals-host";
import type {
  FixtureTargetConfig,
  Grader,
  HttpTargetConfig,
  NexusTargetConfig,
  RuntimeCliTargetConfig,
  RunComparison,
  RunRecord,
  SafeTargetSnapshot,
  TargetConfig,
  TrialRecord,
} from "./types.js";

export { TargetExecutionError };

export interface TargetPolicy {
  allowHttpTargets: boolean;
  allowPrivateTargets: boolean;
  timeoutMs: number;
}

export type FetchLike = typeof fetch;
export type LookupLike = (hostname: string) => Promise<Array<{ address: string; family: number }>>;

/** Canonical-network private address check exposed for API compatibility. */
export function isPrivateAddress(address: string): boolean {
  return isHostPrivateAddress(address);
}

/** Validate a target URL with the canonical host network policy. */
export function validateTargetUrl(
  rawUrl: string,
  policy: Pick<TargetPolicy, "allowHttpTargets" | "allowPrivateTargets">,
): URL {
  return validateHostTargetUrl(rawUrl, policy);
}

const defaultLookup: LookupLike = async (hostname) => lookup(hostname, { all: true, verbatim: true });

export async function assertNetworkAllowed(
  url: URL,
  policy: Pick<TargetPolicy, "allowPrivateTargets">,
  lookupImpl: LookupLike = defaultLookup,
): Promise<void> {
  return assertHostNetworkAllowed(url, policy, lookupImpl);
}

export function renderRequestTemplate(template: string | undefined, input: string): string {
  return renderHostedRequestTemplate(template, input);
}

export function readOutputPath(payload: unknown, path: string | undefined): string {
  return readHostedOutputPath(payload, path);
}

export interface TargetExecutionContext {
  fetchImpl?: FetchLike;
  lookupImpl?: LookupLike;
  policy: TargetPolicy;
  secret?: string;
}

export interface TargetExecutionResult {
  actual: string;
  latencyMs: number;
  costUsd: number;
}

/**
 * Execute a target through the canonical engine's injected network/credential
 * adapter facade. All URL/DNS/redirect/redaction semantics live in
 * `@kasitek/evals-host`.
 */
export async function executeTarget(
  target: SafeTargetSnapshot,
  input: string,
  context: TargetExecutionContext,
): Promise<TargetExecutionResult> {
  return runHostedTarget(target as any, input, {
    network: {
      policy: context.policy,
      fetch: context.fetchImpl ?? fetch,
      lookup: context.lookupImpl ?? defaultLookup,
    },
    credentials: {
      async resolve() {
        return context.secret !== undefined ? context.secret : null;
      },
    },
  });
}

export const HTTP_TRIAL_COST_USD = 0.001;
export const FIXTURE_TRIAL_COST_USD = 0;
export const NEXUS_TRIAL_RESERVATION_USD = 0.003;

export function estimateTrialCostUsd(targetKind: "fixture" | "http-json" | "nexus" | "codex" | "opencode"): number {
  if (targetKind === "http-json") return HTTP_TRIAL_COST_USD;
  if (targetKind === "nexus" || targetKind === "codex" || targetKind === "opencode") return NEXUS_TRIAL_RESERVATION_USD;
  return FIXTURE_TRIAL_COST_USD;
}

/** Grade through the canonical text grader mapping. */
export function gradeTrial(
  grader: Grader | undefined,
  actual: string,
  expected: string,
): { passed: boolean; message: string; grades: Array<{ passed: boolean; message: string }> } {
  return gradeHostedOutput(grader, actual, expected);
}

function hostedRunSnapshot(run: RunRecord): HostedRunSnapshot {
  return {
    id: run.id,
    suiteId: run.suiteId,
    status: run.status,
    suiteVersion: run.suiteVersion,
    passRate: run.passRate,
    passedCases: run.passedCases,
    completedCases: run.completedCases,
    suiteSnapshot: run.suiteSnapshot,
    targetSnapshot: run.targetSnapshot as any,
  };
}

function hostedTrialRecords(trials: TrialRecord[]): HostedTrialRecord[] {
  return trials.map((trial) => ({
    caseId: trial.caseId,
    caseTitle: trial.caseTitle,
    input: trial.input,
    expected: trial.expected,
    grader: trial.grader,
    status: trial.status,
    actual: trial.actual,
    error: trial.error,
  }));
}

function comparisonTaskSelection(run: RunRecord, trials: TrialRecord[]): { requestedTaskIds: string[]; executedTaskIds: string[]; skippedTaskIds: string[]; complete: boolean } {
  const executedTaskIds = run.executedTaskIds ?? trials.map((trial) => trial.caseId);
  const requestedTaskIds = run.requestedTaskIds ?? executedTaskIds;
  const skippedTaskIds = run.skippedTasks?.map((task) => task.taskId) ?? [];
  return {
    requestedTaskIds: [...requestedTaskIds].sort(),
    executedTaskIds: [...executedTaskIds].sort(),
    skippedTaskIds: [...skippedTaskIds].sort(),
    complete: run.coverage?.complete ?? skippedTaskIds.length === 0,
  };
}

function stablePinnedResources(resources: RunRecord["pinnedResources"]): { deployment?: Record<string, unknown>; digest?: string } | undefined {
  if (!resources) return undefined;
  const rawResources = resources.resources && typeof resources.resources === "object"
    ? { ...(resources.resources as Record<string, unknown>) }
    : undefined;
  if (rawResources) delete rawResources.observedAt;
  return {
    deployment: resources.deployment as unknown as Record<string, unknown>,
    ...(rawResources ? { digest: sha256Json(rawResources as never) } : {}),
  };
}

/** Compare runs through the canonical comparison engine. */
export function compareRunToBaseline(
  candidateRun: RunRecord,
  candidateTrials: TrialRecord[],
  baselineRun: RunRecord | null,
  baselineTrials: TrialRecord[],
): RunComparison {
  const comparison = compareHostedRuns({
    candidateRun: hostedRunSnapshot(candidateRun) as any,
    candidateTrials: hostedTrialRecords(candidateTrials),
    baselineRun: baselineRun ? hostedRunSnapshot(baselineRun) as any : null,
    baselineTrials: hostedTrialRecords(baselineTrials),
  }) as RunComparison;
  if (!baselineRun) return comparison;
  const reasons = [...comparison.reasons];
  const canonicalBlockers = [...(comparison.canonical?.blockers ?? [])];
  const candidateCoverage = comparisonTaskSelection(candidateRun, candidateTrials);
  const baselineCoverage = comparisonTaskSelection(baselineRun, baselineTrials);
  const sharedTaskIds = candidateCoverage.executedTaskIds.filter((taskId) => baselineCoverage.executedTaskIds.includes(taskId));
  const onlyCandidateTaskIds = candidateCoverage.executedTaskIds.filter((taskId) => !baselineCoverage.executedTaskIds.includes(taskId));
  const onlyBaselineTaskIds = baselineCoverage.executedTaskIds.filter((taskId) => !candidateCoverage.executedTaskIds.includes(taskId));
  const coverageCompatible =
    onlyCandidateTaskIds.length === 0 &&
    onlyBaselineTaskIds.length === 0 &&
    candidateCoverage.complete === baselineCoverage.complete &&
    JSON.stringify(candidateCoverage.skippedTaskIds) === JSON.stringify(baselineCoverage.skippedTaskIds);
  if (!coverageCompatible) {
    const message =
      `Executed task coverage differs (baseline ${baselineCoverage.executedTaskIds.length}/${baselineCoverage.requestedTaskIds.length} tasks` +
      `${baselineCoverage.complete ? "" : ", incomplete"}; candidate ${candidateCoverage.executedTaskIds.length}/${candidateCoverage.requestedTaskIds.length} tasks` +
      `${candidateCoverage.complete ? "" : ", incomplete"}; shared tasks: ${sharedTaskIds.length > 0 ? sharedTaskIds.join(", ") : "none"}).`;
    reasons.push(message);
    canonicalBlockers.push(message);
  }
  const candidateResources = stablePinnedResources(candidateRun.pinnedResources);
  const baselineResources = stablePinnedResources(baselineRun.pinnedResources);
  const resourceReasons: string[] = [];
  if (candidateResources || baselineResources) {
    if (!candidateResources || !baselineResources) {
      resourceReasons.push("Only one run records pinned deployment resources; resource equivalence cannot be established.");
    } else {
      const candidateDeployment = candidateResources.deployment ?? {};
      const baselineDeployment = baselineResources.deployment ?? {};
      for (const key of ["versionId", "deploymentId", "configHash"]) {
        if (candidateDeployment[key] !== baselineDeployment[key]) {
          resourceReasons.push(
            `Pinned deployment ${key} differs (baseline ${String(baselineDeployment[key] ?? "unknown")}, candidate ${String(candidateDeployment[key] ?? "unknown")}).`,
          );
        }
      }
      if (candidateResources.digest !== baselineResources.digest) {
        resourceReasons.push("Resolved deployment resource snapshots differ between baseline and candidate.");
      }
    }
  }
  const resourcesCompatible = resourceReasons.length === 0;
  if (!resourcesCompatible) {
    reasons.push(...resourceReasons);
    canonicalBlockers.push(...resourceReasons);
  }
  const compatible = comparison.compatible && coverageCompatible && resourcesCompatible;
  return {
    ...comparison,
    compatible,
    reasons,
    coverage: {
      candidate: candidateCoverage,
      baseline: baselineCoverage,
      sharedTaskIds,
      onlyCandidateTaskIds,
      onlyBaselineTaskIds,
      compatible: coverageCompatible,
    },
    resources: {
      ...(candidateResources ? { candidate: candidateResources } : {}),
      ...(baselineResources ? { baseline: baselineResources } : {}),
      compatible: resourcesCompatible,
      reasons: resourceReasons,
    },
    ...(comparison.canonical ? { canonical: { ...comparison.canonical, blockers: canonicalBlockers } } : {}),
  };
}

export interface SuiteCaseValidationIssue {
  path: string;
  message: string;
}

export interface ValidatedSuiteCase {
  id: string;
  title: string;
  input: string;
  expected: string;
  grader?: Grader;
}

export function validateSuiteCasesDetailed(cases: unknown): { cases: ValidatedSuiteCase[]; issues: SuiteCaseValidationIssue[] } {
  const issues: SuiteCaseValidationIssue[] = [];
  if (!Array.isArray(cases) || cases.length === 0) {
    issues.push({ path: "cases", message: "Suite requires at least one case" });
    return { cases: [], issues };
  }
  if (cases.length > 500) {
    issues.push({ path: "cases", message: "Suite cannot exceed 500 cases" });
    return { cases: [], issues };
  }
  const seen = new Set<string>();
  const validated: ValidatedSuiteCase[] = [];
  cases.forEach((raw, index) => {
    const base = `cases[${index}]`;
    const item = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
    const id = typeof item.id === "string" && item.id.trim() ? item.id.trim().slice(0, 80) : `case-${index + 1}`;
    if (seen.has(id)) {
      issues.push({ path: `${base}.id`, message: `Duplicate case id: ${id}` });
      return;
    }
    seen.add(id);
    const title = typeof item.title === "string" && item.title.trim() ? item.title.trim().slice(0, 160) : id;
    if (typeof item.input !== "string" || !item.input.trim()) {
      issues.push({ path: `${base}.input`, message: `Case ${id} requires a non-empty string input` });
    }
    if (typeof item.expected !== "string") {
      issues.push({ path: `${base}.expected`, message: `Case ${id} requires a string expected value` });
    }
    let grader: Grader | undefined;
    if (item.grader && typeof item.grader === "object") {
      const rawGrader = item.grader as Record<string, unknown>;
      const type = rawGrader.type;
      if (type !== "contains" && type !== "equals" && type !== "regex") {
        issues.push({ path: `${base}.grader.type`, message: `Case ${id} has an unsupported grader type` });
      } else if (type === "regex" && typeof rawGrader.value !== "string") {
        issues.push({ path: `${base}.grader.value`, message: `Case ${id} regex grader requires a pattern` });
      } else if ((type === "contains" || type === "regex") && rawGrader.value !== undefined && typeof rawGrader.value !== "string") {
        issues.push({ path: `${base}.grader.value`, message: `Case ${id} grader value must be a string` });
      } else {
        if (type === "regex") {
          try {
            new RegExp(String(rawGrader.value ?? ""));
          } catch (error) {
            issues.push({
              path: `${base}.grader.value`,
              message: `Case ${id} regex grader is invalid: ${error instanceof Error ? error.message : String(error)}`,
            });
          }
        }
        grader = {
          type,
          ...(typeof rawGrader.value === "string" ? { value: rawGrader.value } : {}),
          ...(typeof rawGrader.ignoreCase === "boolean" ? { ignoreCase: rawGrader.ignoreCase } : {}),
        };
      }
    }
    if (issues.some((issue) => issue.path.startsWith(base))) return;
    validated.push({
      id,
      title,
      input: item.input as string,
      expected: item.expected as string,
      ...(grader ? { grader } : {}),
    });
  });
  return { cases: validated, issues };
}

export function validateSuiteCases(cases: unknown): ValidatedSuiteCase[] {
  const { cases: validated, issues } = validateSuiteCasesDetailed(cases);
  if (issues.length > 0) {
    throw Object.assign(new Error(issues[0]!.message), { statusCode: 400, issues });
  }
  return validated;
}

export interface HostedSuitePreview {
  ok: boolean;
  suiteHash: string;
  digest?: string;
  trialIds: string[];
  manifest: Array<Record<string, unknown>>;
  blockers: Array<{ code?: string; message?: string }>;
  warnings: Array<{ code?: string; message?: string }>;
  issues: SuiteCaseValidationIssue[];
}

/** Compile a suite draft through the canonical hosted engine for preview and validation. */
export function previewHostedSuite(input: { name?: string; description?: string; cases: unknown }): HostedSuitePreview {
  const suiteName = input.name?.trim() || "Suite preview";
  const validated = validateSuiteCasesDetailed(input.cases);
  const suite = {
    id: "suite-preview",
    name: suiteName,
    ...(input.description ? { description: input.description } : {}),
    cases: validated.cases.map((item) => ({
      id: item.id,
      title: item.title,
      input: item.input,
      expected: item.expected,
      ...(item.grader ? { grader: item.grader } : {}),
    })),
  };
  const suiteHash = canonicalSuiteHashForHostedSuite(suite);
  if (validated.issues.length > 0) {
    return {
      ok: false,
      suiteHash,
      trialIds: [],
      manifest: [],
      blockers: validated.issues.map((issue) => ({ code: "INVALID_CASE", message: `${issue.path}: ${issue.message}` })),
      warnings: [],
      issues: validated.issues,
    };
  }
  const compiled = compileHostedPlan({
    suite,
    target: { id: "preview-target", name: "Preview target", kind: "fixture", config: { variant: "good" } },
    planId: "suite-preview",
    now: "1970-01-01T00:00:00.000Z",
  });
  const manifest = (compiled.plan?.manifest ?? []) as unknown as Array<Record<string, unknown>>;
  return {
    ok: compiled.ok,
    suiteHash,
    ...(compiled.plan ? { digest: compiled.plan.digest } : {}),
    trialIds: manifest.map((entry) => String(entry.trialId ?? `${String(entry.taskId)}:${String(entry.trial)}`)),
    manifest,
    blockers: (compiled.blockers ?? []) as Array<{ code?: string; message?: string }>,
    warnings: (compiled.warnings ?? []) as Array<{ code?: string; message?: string }>,
    issues: [],
  };
}

export function validateTargetConfig(kind: "fixture" | "http-json" | "nexus" | "codex" | "opencode", config: unknown): TargetConfig {
  if (!config || typeof config !== "object") throw Object.assign(new Error("Target config is required"), { statusCode: 400 });
  const raw = config as Record<string, unknown>;
  if (kind === "nexus") {
    const requiredString = (key: string, max = 120) => {
      if (typeof raw[key] !== "string" || !raw[key].trim()) {
        throw Object.assign(new Error(`Nexus target requires ${key}`), { statusCode: 400 });
      }
      return raw[key].trim().slice(0, max);
    };
    const connectionId = requiredString("connectionId");
    const agentId = requiredString("agentId");
    const versionId = requiredString("versionId");
    const deploymentId = requiredString("deploymentId");
    const model = typeof raw.model === "string" && raw.model.trim() ? raw.model.trim().slice(0, 200) : undefined;
    const timeoutMs = typeof raw.timeoutMs === "number" && Number.isFinite(raw.timeoutMs)
      ? Math.min(Math.max(Math.round(raw.timeoutMs), 500), 300_000)
      : undefined;
    const baseUrl = typeof raw.baseUrl === "string" && raw.baseUrl.trim() ? raw.baseUrl.trim().slice(0, 2000) : undefined;
    const agentName = typeof raw.agentName === "string" && raw.agentName.trim() ? raw.agentName.trim().slice(0, 200) : undefined;
    const agentVersion = typeof raw.agentVersion === "number" && Number.isFinite(raw.agentVersion) ? raw.agentVersion : undefined;
    const normalized: NexusTargetConfig = {
      connectionId,
      agentId,
      versionId,
      deploymentId,
      ...(model ? { model } : {}),
      ...(timeoutMs !== undefined ? { timeoutMs } : {}),
      ...(baseUrl ? { baseUrl } : {}),
      ...(agentName ? { agentName } : {}),
      ...(agentVersion !== undefined ? { agentVersion } : {}),
    };
    return normalized;
  }
  if (kind === "codex" || kind === "opencode") {
    const allowed = new Set(["command", "version", "model", "timeoutMs", "options"]);
    for (const key of Object.keys(raw)) {
      if (!allowed.has(key)) {
        throw Object.assign(new Error(`Runtime target config field "${key}" is not allowed; credentials come from the authorized runner host`), { statusCode: 400 });
      }
    }
    const command = typeof raw.command === "string" && raw.command.trim() ? raw.command.trim().slice(0, 200) : kind;
    const version = typeof raw.version === "string" && raw.version.trim() ? raw.version.trim().slice(0, 80) : undefined;
    const model = typeof raw.model === "string" && raw.model.trim() ? raw.model.trim().slice(0, 200) : undefined;
    const timeoutMs = typeof raw.timeoutMs === "number" && Number.isFinite(raw.timeoutMs)
      ? Math.min(Math.max(Math.round(raw.timeoutMs), 500), 300_000)
      : undefined;
    if (raw.command !== undefined && (typeof raw.command !== "string" || !raw.command.trim())) {
      throw Object.assign(new Error("Runtime command must be a non-empty string"), { statusCode: 400 });
    }
    if (raw.version !== undefined && (typeof raw.version !== "string" || !raw.version.trim())) {
      throw Object.assign(new Error("Runtime version must be a non-empty string"), { statusCode: 400 });
    }
    if (raw.model !== undefined && (typeof raw.model !== "string" || !raw.model.trim())) {
      throw Object.assign(new Error("Runtime model must be a non-empty string"), { statusCode: 400 });
    }
    if (raw.options !== undefined) {
      if (!raw.options || typeof raw.options !== "object" || Array.isArray(raw.options)) {
        throw Object.assign(new Error("Runtime options must be an object"), { statusCode: 400 });
      }
      const serialized = JSON.stringify(raw.options);
      if (/(api[_-]?key|token|secret|password|authorization|bearer\s+[A-Za-z0-9._-]{8,}|sk-[A-Za-z0-9_-]{8,})/i.test(serialized)) {
        throw Object.assign(new Error("Runtime options must not contain credentials; configure them on the authorized runner host"), { statusCode: 400 });
      }
      if (serialized.length > 100_000) throw Object.assign(new Error("Runtime options are too large"), { statusCode: 400 });
      const verifier = (raw.options as Record<string, unknown>).verifier;
      if (verifier !== undefined) {
        if (!verifier || typeof verifier !== "object" || Array.isArray(verifier)) {
          throw Object.assign(new Error("Runtime options.verifier must be an object"), { statusCode: 400 });
        }
        const verifierRecord = verifier as Record<string, unknown>;
        const allowedVerifierKeys = new Set(["command", "args", "timeoutMs"]);
        for (const key of Object.keys(verifierRecord)) {
          if (!allowedVerifierKeys.has(key)) {
            throw Object.assign(new Error(`Runtime options.verifier field "${key}" is not allowed`), { statusCode: 400 });
          }
        }
        if (typeof verifierRecord.command !== "string" || !verifierRecord.command.trim() || verifierRecord.command.length > 300) {
          throw Object.assign(new Error("Runtime options.verifier.command must be a non-empty executable name or path"), { statusCode: 400 });
        }
        if (verifierRecord.args !== undefined && (!Array.isArray(verifierRecord.args) || verifierRecord.args.some((entry) => typeof entry !== "string" || entry.length > 1000))) {
          throw Object.assign(new Error("Runtime options.verifier.args must be an array of strings"), { statusCode: 400 });
        }
        if (verifierRecord.timeoutMs !== undefined && (typeof verifierRecord.timeoutMs !== "number" || !Number.isFinite(verifierRecord.timeoutMs) || verifierRecord.timeoutMs < 1)) {
          throw Object.assign(new Error("Runtime options.verifier.timeoutMs must be a positive number"), { statusCode: 400 });
        }
      }
    }
    const normalized: RuntimeCliTargetConfig = {
      command,
      ...(version ? { version } : {}),
      ...(model ? { model } : {}),
      ...(timeoutMs !== undefined ? { timeoutMs } : {}),
      ...(raw.options && typeof raw.options === "object" ? { options: raw.options as Record<string, unknown> } : {}),
    };
    return normalized;
  }
  if (kind === "fixture") {
    const variant = raw.variant === "broken" ? "broken" : "good";
    const responses: Record<string, string> = {};
    if (raw.responses && typeof raw.responses === "object") {
      for (const [key, value] of Object.entries(raw.responses as Record<string, unknown>)) {
        if (typeof value === "string") responses[key] = value;
      }
    }
    return { variant, ...(Object.keys(responses).length ? { responses } : {}) };
  }
  if (typeof raw.url !== "string" || !raw.url.trim()) throw Object.assign(new Error("HTTP target requires a URL"), { statusCode: 400 });
  const headers: Record<string, string> = {};
  if (raw.headers && typeof raw.headers === "object") {
    for (const [key, value] of Object.entries(raw.headers as Record<string, unknown>)) {
      if (typeof value !== "string") continue;
      if (/^(authorization|cookie|x-api-key)$/i.test(key)) {
        throw Object.assign(new Error("Secret values must use a workspace secret reference, not literal headers"), { statusCode: 400 });
      }
      headers[key] = value;
    }
  }
  const method = raw.method === "PUT" ? "PUT" : "POST";
  return {
    url: raw.url.trim().slice(0, 2000),
    method,
    ...(typeof raw.requestTemplate === "string" && raw.requestTemplate.trim() ? { requestTemplate: raw.requestTemplate.slice(0, 10_000) } : {}),
    ...(typeof raw.outputPath === "string" && raw.outputPath.trim() ? { outputPath: raw.outputPath.trim().slice(0, 200) } : {}),
    ...(Object.keys(headers).length ? { headers } : {}),
    ...(typeof raw.secretRef === "string" && raw.secretRef.trim() ? { secretRef: raw.secretRef.trim().slice(0, 80) } : {}),
    ...(typeof raw.authHeader === "string" && raw.authHeader.trim() ? { authHeader: raw.authHeader.trim().slice(0, 80) } : {}),
    ...(typeof raw.authPrefix === "string" ? { authPrefix: raw.authPrefix.slice(0, 40) } : {}),
    ...(typeof raw.timeoutMs === "number" && Number.isFinite(raw.timeoutMs) ? { timeoutMs: Math.min(Math.max(raw.timeoutMs, 500), 60_000) } : {}),
  };
}
