import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type {
  CaseComparison,
  FixtureTargetConfig,
  Grader,
  HttpTargetConfig,
  RunComparison,
  RunRecord,
  SafeTargetSnapshot,
  TargetConfig,
  TrialRecord,
} from "./types.js";

export interface TargetPolicy {
  allowHttpTargets: boolean;
  allowPrivateTargets: boolean;
  timeoutMs: number;
}

export type FetchLike = typeof fetch;
export type LookupLike = (hostname: string) => Promise<Array<{ address: string; family: number }>>;

export class TargetExecutionError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "TargetExecutionError";
    this.code = code;
  }
}

function isPrivateIpv4(address: string): boolean {
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => Number.isNaN(part))) return true;
  const [a, b] = parts as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateIpv6(address: string): boolean {
  const normalized = address.toLowerCase();
  if (normalized === "::" || normalized === "::1") return true;
  if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true;
  if (normalized.startsWith("fe8") || normalized.startsWith("fe9") || normalized.startsWith("fea") || normalized.startsWith("feb")) return true;
  if (normalized.startsWith("::ffff:")) {
    const mapped = normalized.slice("::ffff:".length);
    if (isIP(mapped) === 4) return isPrivateIpv4(mapped);
    const hex = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(mapped);
    if (hex) {
      const hi = parseInt(hex[1]!, 16);
      const lo = parseInt(hex[2]!, 16);
      return isPrivateIpv4([hi >> 8, hi & 255, lo >> 8, lo & 255].join("."));
    }
  }
  return false;
}

export function isPrivateAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return isPrivateIpv4(address);
  if (version === 6) return isPrivateIpv6(address);
  return true;
}

/**
 * Validate a target URL for managed execution. Credentials in URLs are always
 * rejected; non-HTTPS and private destinations are rejected unless the
 * deployment explicitly opts in (development and tests only).
 */
export function validateTargetUrl(rawUrl: string, policy: Pick<TargetPolicy, "allowHttpTargets" | "allowPrivateTargets">): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new TargetExecutionError("invalid_url", "Target URL is not a valid URL");
  }
  if (url.username || url.password) {
    throw new TargetExecutionError("invalid_url", "Target URL must not contain embedded credentials");
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && policy.allowHttpTargets)) {
    throw new TargetExecutionError("insecure_url", "Target URL must use HTTPS");
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    if (!policy.allowPrivateTargets) {
      throw new TargetExecutionError("private_destination", "Target destination is not permitted");
    }
  }
  if (isIP(host) && isPrivateAddress(host) && !policy.allowPrivateTargets) {
    throw new TargetExecutionError("private_destination", "Target destination is not permitted");
  }
  return url;
}

const defaultLookup: LookupLike = async (hostname) => lookup(hostname, { all: true, verbatim: true });

export async function assertNetworkAllowed(
  url: URL,
  policy: Pick<TargetPolicy, "allowPrivateTargets">,
  lookupImpl: LookupLike = defaultLookup,
): Promise<void> {
  if (policy.allowPrivateTargets) return;
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (isIP(host)) {
    if (isPrivateAddress(host)) throw new TargetExecutionError("private_destination", "Target destination is not permitted");
    return;
  }
  let addresses: Array<{ address: string }>;
  try {
    addresses = await lookupImpl(host);
  } catch {
    throw new TargetExecutionError("dns_failed", "Target host could not be resolved");
  }
  if (addresses.length === 0) throw new TargetExecutionError("dns_failed", "Target host could not be resolved");
  for (const entry of addresses) {
    if (isPrivateAddress(entry.address)) {
      throw new TargetExecutionError("private_destination", "Target destination is not permitted");
    }
  }
}

export function renderRequestTemplate(template: string | undefined, input: string): string {
  const base = template ?? '{"input":"{{input}}"}';
  const escaped = JSON.stringify(input).slice(1, -1);
  return base.replaceAll("{{input}}", escaped);
}

export function readOutputPath(payload: unknown, path: string | undefined): string {
  const targetPath = (path ?? "reply").trim();
  let current: unknown = payload;
  if (targetPath) {
    for (const segment of targetPath.split(".").filter(Boolean)) {
      if (current === null || typeof current !== "object") return missingOutput(targetPath);
      current = (current as Record<string, unknown>)[segment];
      if (current === undefined) return missingOutput(targetPath);
    }
  }
  if (typeof current === "string") return current;
  if (current === null || current === undefined) return missingOutput(targetPath);
  return JSON.stringify(current);
}

function missingOutput(path: string): never {
  throw new TargetExecutionError("invalid_response", `Target response did not contain "${path}"`);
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

export async function executeTarget(
  target: SafeTargetSnapshot,
  input: string,
  context: TargetExecutionContext,
): Promise<TargetExecutionResult> {
  if (target.kind === "fixture") return executeFixture(target.config as FixtureTargetConfig, input);
  return executeHttp(target.config as HttpTargetConfig, input, context);
}

function executeFixture(config: FixtureTargetConfig, input: string): TargetExecutionResult {
  const started = Date.now();
  const configured = config.responses?.[input];
  let actual: string;
  if (typeof configured === "string") {
    actual = configured;
  } else if (config.variant === "broken") {
    actual = "This fixture variant intentionally returns an incorrect answer.";
  } else {
    actual = "ok";
  }
  return { actual, latencyMs: Math.max(0, Date.now() - started), costUsd: 0 };
}

async function executeHttp(config: HttpTargetConfig, input: string, context: TargetExecutionContext): Promise<TargetExecutionResult> {
  const url = validateTargetUrl(config.url, context.policy);
  await assertNetworkAllowed(url, context.policy, context.lookupImpl);
  const method = config.method ?? "POST";
  const headers: Record<string, string> = {
    accept: "application/json",
    "content-type": "application/json",
    ...(config.headers ?? {}),
  };
  if (config.secretRef && context.secret) {
    headers[config.authHeader ?? "authorization"] = `${config.authPrefix ?? "Bearer "}${context.secret}`;
  }
  const timeoutMs = Math.min(Math.max(config.timeoutMs ?? 15_000, 500), context.policy.timeoutMs);
  const started = Date.now();
  let response: Response;
  try {
    response = await (context.fetchImpl ?? fetch)(url, {
      method,
      headers,
      body: renderRequestTemplate(config.requestTemplate, input),
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    if (name === "TimeoutError" || name === "AbortError") {
      throw new TargetExecutionError("target_timeout", "Target request timed out");
    }
    throw new TargetExecutionError("target_unreachable", "Target request failed");
  }
  const latencyMs = Math.max(0, Date.now() - started);
  if (response.status >= 300 && response.status < 400) {
    throw new TargetExecutionError("redirect_blocked", "Target redirects are not followed");
  }
  if (!response.ok) {
    throw new TargetExecutionError("target_http_error", `Target returned HTTP ${response.status}`);
  }
  const text = await response.text();
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    if (config.outputPath) throw new TargetExecutionError("invalid_response", "Target response was not valid JSON");
    return { actual: text.slice(0, 10_000), latencyMs, costUsd: estimateTrialCostUsd("http-json") };
  }
  const actual = readOutputPath(payload, config.outputPath);
  return { actual, latencyMs, costUsd: estimateTrialCostUsd("http-json") };
}

export const HTTP_TRIAL_COST_USD = 0.001;
export const FIXTURE_TRIAL_COST_USD = 0;

export function estimateTrialCostUsd(targetKind: "fixture" | "http-json"): number {
  return targetKind === "http-json" ? HTTP_TRIAL_COST_USD : FIXTURE_TRIAL_COST_USD;
}

export function gradeTrial(grader: Grader | undefined, actual: string, expected: string): { passed: boolean; message: string; grades: Array<{ passed: boolean; message: string }> } {
  const type = grader?.type ?? "equals";
  const ignoreCase = grader?.ignoreCase ?? true;
  const compare = (value: string) => (ignoreCase ? value.toLowerCase() : value);
  const expectedValue = grader?.value ?? expected;
  let passed = false;
  let message = "";
  if (type === "equals") {
    passed = compare(actual.trim()) === compare(expectedValue.trim());
    message = passed ? "Matched expected output" : `Expected ${JSON.stringify(expectedValue)} but received ${JSON.stringify(actual)}`;
  } else if (type === "contains") {
    passed = compare(actual).includes(compare(expectedValue));
    message = passed ? `Contained ${JSON.stringify(expectedValue)}` : `Expected output to contain ${JSON.stringify(expectedValue)} but received ${JSON.stringify(actual)}`;
  } else {
    try {
      const regex = new RegExp(expectedValue, ignoreCase ? "i" : "");
      passed = regex.test(actual);
      message = passed ? `Matched /${expectedValue}/` : `Expected output to match /${expectedValue}/ but received ${JSON.stringify(actual)}`;
    } catch {
      passed = false;
      message = "Invalid regular expression grader";
    }
  }
  return { passed, message, grades: [{ passed, message }] };
}

export function compareRunToBaseline(
  candidateRun: RunRecord,
  candidateTrials: TrialRecord[],
  baselineRun: RunRecord | null,
  baselineTrials: TrialRecord[],
): RunComparison {
  const reasons: string[] = [];
  if (!baselineRun) {
    reasons.push("No baseline has been promoted for this suite.");
    return {
      runId: candidateRun.id,
      baselineRunId: null,
      suiteId: candidateRun.suiteId,
      compatible: false,
      reasons,
      summary: { total: candidateTrials.length, passed: candidateRun.passedCases, failed: candidateRun.completedCases - candidateRun.passedCases, regressed: 0, improved: 0, unchangedPass: 0, unchangedFail: 0, added: 0, removed: 0 },
      cases: candidateTrials.map((trial) => ({
        caseId: trial.caseId,
        title: trial.caseTitle,
        input: trial.input,
        baselineStatus: "missing",
        candidateStatus: trial.status,
        classification: "incompatible",
        explanation: "No baseline run is available for comparison.",
        expected: trial.expected,
        baselineActual: null,
        candidateActual: trial.actual,
      })),
    };
  }
  if (candidateRun.status !== "completed") reasons.push(`Candidate run is ${candidateRun.status}, not completed.`);
  if (baselineRun.status !== "completed") reasons.push(`Baseline run is ${baselineRun.status}, not completed.`);
  if (candidateRun.suiteVersion !== baselineRun.suiteVersion) {
    reasons.push(`Suite versions differ (baseline v${baselineRun.suiteVersion}, candidate v${candidateRun.suiteVersion}).`);
  }
  const baselineByCase = new Map(baselineTrials.map((trial) => [trial.caseId, trial]));
  const candidateByCase = new Map(candidateTrials.map((trial) => [trial.caseId, trial]));
  const incompatible = reasons.length > 0;
  const cases: CaseComparison[] = [];
  let regressed = 0;
  let improved = 0;
  let unchangedPass = 0;
  let unchangedFail = 0;
  let added = 0;
  let removed = 0;
  for (const trial of candidateTrials) {
    const base = baselineByCase.get(trial.caseId);
    const candidatePassed = trial.status === "passed";
    if (!base) {
      added += 1;
      cases.push({
        caseId: trial.caseId,
        title: trial.caseTitle,
        input: trial.input,
        baselineStatus: "missing",
        candidateStatus: trial.status,
        classification: incompatible ? "incompatible" : "added",
        explanation: "This case was added after the baseline run.",
        expected: trial.expected,
        baselineActual: null,
        candidateActual: trial.actual,
      });
      continue;
    }
    const baselinePassed = base.status === "passed";
    let classification: CaseComparison["classification"];
    let explanation: string;
    if (incompatible) {
      classification = "incompatible";
      explanation = reasons.join(" ");
    } else if (baselinePassed && !candidatePassed) {
      classification = "regressed";
      regressed += 1;
      explanation = trial.status === "error"
        ? `Regressed: ${trial.caseTitle} errored with "${trial.error ?? "unknown error"}" (baseline passed with ${JSON.stringify(base.actual)}).`
        : `Regressed: ${trial.caseTitle} expected ${JSON.stringify(trial.expected)} but received ${JSON.stringify(trial.actual)} (baseline received ${JSON.stringify(base.actual)}).`;
    } else if (!baselinePassed && candidatePassed) {
      classification = "improved";
      improved += 1;
      explanation = `Improved: previously failed with ${JSON.stringify(base.actual)}, now passes.`;
    } else if (candidatePassed) {
      classification = "unchanged_pass";
      unchangedPass += 1;
      explanation = "Continues to pass.";
    } else {
      classification = "unchanged_fail";
      unchangedFail += 1;
      explanation = `Still failing: expected ${JSON.stringify(trial.expected)} but received ${JSON.stringify(trial.actual)}.`;
    }
    cases.push({
      caseId: trial.caseId,
      title: trial.caseTitle,
      input: trial.input,
      baselineStatus: base.status,
      candidateStatus: trial.status,
      classification,
      explanation,
      expected: trial.expected,
      baselineActual: base.actual,
      candidateActual: trial.actual,
    });
  }
  for (const base of baselineTrials) {
    if (candidateByCase.has(base.caseId)) continue;
    removed += 1;
    cases.push({
      caseId: base.caseId,
      title: base.caseTitle,
      input: base.input,
      baselineStatus: base.status,
      candidateStatus: "missing",
      classification: incompatible ? "incompatible" : "removed",
      explanation: "This case existed in the baseline run but not in the candidate.",
      expected: base.expected,
      baselineActual: base.actual,
      candidateActual: null,
    });
  }
  return {
    runId: candidateRun.id,
    baselineRunId: baselineRun.id,
    suiteId: candidateRun.suiteId,
    compatible: !incompatible,
    reasons,
    summary: {
      total: cases.length,
      passed: candidateRun.passedCases,
      failed: candidateRun.completedCases - candidateRun.passedCases,
      regressed,
      improved,
      unchangedPass,
      unchangedFail,
      added,
      removed,
    },
    cases,
  };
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
