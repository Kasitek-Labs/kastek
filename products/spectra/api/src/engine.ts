import { lookup } from "node:dns/promises";
import {
  HostTargetExecutionError as TargetExecutionError,
  assertHostNetworkAllowed,
  compareHostedRuns,
  gradeHostedOutput,
  isHostPrivateAddress,
  renderHostedRequestTemplate,
  readHostedOutputPath,
  runHostedTarget,
  validateHostTargetUrl,
  type HostedRunSnapshot,
  type HostedTrialRecord,
} from "@kasitek/evals-host";
import type {
  FixtureTargetConfig,
  Grader,
  HttpTargetConfig,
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
  return runHostedTarget(target, input, {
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

export function estimateTrialCostUsd(targetKind: "fixture" | "http-json"): number {
  return targetKind === "http-json" ? HTTP_TRIAL_COST_USD : FIXTURE_TRIAL_COST_USD;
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
    targetSnapshot: run.targetSnapshot,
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

/** Compare runs through the canonical comparison engine. */
export function compareRunToBaseline(
  candidateRun: RunRecord,
  candidateTrials: TrialRecord[],
  baselineRun: RunRecord | null,
  baselineTrials: TrialRecord[],
): RunComparison {
  return compareHostedRuns({
    candidateRun: hostedRunSnapshot(candidateRun),
    candidateTrials: hostedTrialRecords(candidateTrials),
    baselineRun: baselineRun ? hostedRunSnapshot(baselineRun) : null,
    baselineTrials: hostedTrialRecords(baselineTrials),
  });
}

export function validateSuiteCases(cases: unknown): Array<{ id: string; title: string; input: string; expected: string; grader?: Grader }> {
  if (!Array.isArray(cases) || cases.length === 0) throw Object.assign(new Error("Suite requires at least one case"), { statusCode: 400 });
  if (cases.length > 500) throw Object.assign(new Error("Suite cannot exceed 500 cases"), { statusCode: 400 });
  const seen = new Set<string>();
  return cases.map((raw, index) => {
    const item = raw as Record<string, unknown>;
    const id = typeof item.id === "string" && item.id.trim() ? item.id.trim().slice(0, 80) : `case-${index + 1}`;
    if (seen.has(id)) throw Object.assign(new Error(`Duplicate case id: ${id}`), { statusCode: 400 });
    seen.add(id);
    const title = typeof item.title === "string" && item.title.trim() ? item.title.trim().slice(0, 160) : id;
    if (typeof item.input !== "string") throw Object.assign(new Error(`Case ${id} requires a string input`), { statusCode: 400 });
    if (typeof item.expected !== "string") throw Object.assign(new Error(`Case ${id} requires a string expected value`), { statusCode: 400 });
    let grader: Grader | undefined;
    if (item.grader && typeof item.grader === "object") {
      const rawGrader = item.grader as Record<string, unknown>;
      const type = rawGrader.type;
      if (type !== "contains" && type !== "equals" && type !== "regex") {
        throw Object.assign(new Error(`Case ${id} has an unsupported grader type`), { statusCode: 400 });
      }
      if (type === "regex" && typeof rawGrader.value !== "string") {
        throw Object.assign(new Error(`Case ${id} regex grader requires a pattern`), { statusCode: 400 });
      }
      if ((type === "contains" || type === "regex") && rawGrader.value !== undefined && typeof rawGrader.value !== "string") {
        throw Object.assign(new Error(`Case ${id} grader value must be a string`), { statusCode: 400 });
      }
      grader = {
        type,
        ...(typeof rawGrader.value === "string" ? { value: rawGrader.value } : {}),
        ...(typeof rawGrader.ignoreCase === "boolean" ? { ignoreCase: rawGrader.ignoreCase } : {}),
      };
    }
    return { id, title, input: item.input, expected: item.expected, ...(grader ? { grader } : {}) };
  });
}

export function validateTargetConfig(kind: TargetConfig extends never ? never : "fixture" | "http-json", config: unknown): TargetConfig {
  if (!config || typeof config !== "object") throw Object.assign(new Error("Target config is required"), { statusCode: 400 });
  const raw = config as Record<string, unknown>;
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
