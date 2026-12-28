import { redactValue } from "@kasitek/evals-core";

export interface ToolCallEvidenceStatus {
  available: boolean;
  count: number | null;
  reason?: string;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

/**
 * Sanitize only known tool-call evidence surfaces (arguments/results, approval
 * payloads, trajectory artifacts and runtime evidence) with the shared
 * key-pattern and secret-pattern redactor. Ordinary transcript/output content
 * is left intact so diagnostics are not erased wholesale.
 */
export function sanitizeExecutionEvidence(execution: unknown): Record<string, unknown> | null {
  if (!execution || typeof execution !== "object" || Array.isArray(execution)) return null;
  const copy = clone(execution as Record<string, unknown>);
  for (const key of ["toolCalls", "approvals", "atifV2", "trajectory", "runtimeEvidence"] as const) {
    if (copy[key] !== undefined && copy[key] !== null) {
      copy[key] = redactValue(copy[key], {});
    }
  }
  return copy;
}

export function sanitizeTrialEvidence<T>(trial: T): T {
  if (!trial || typeof trial !== "object" || Array.isArray(trial)) return trial;
  const copy = clone(trial as Record<string, unknown>);
  const canonical = record(copy.canonical);
  const canonicalTrial = record(canonical.trial);
  if (canonicalTrial.execution) {
    const sanitized = sanitizeExecutionEvidence(canonicalTrial.execution);
    if (sanitized) canonicalTrial.execution = sanitized;
  }
  return copy as unknown as T;
}

/**
 * Distinguish a runtime that explicitly reported zero tool calls from one that
 * did not expose tool-call evidence. ATIF v2 coverage is authoritative when
 * present; otherwise an explicit toolCalls array/metric is treated as reported.
 */
export function toolCallEvidenceForExecution(execution: unknown): ToolCallEvidenceStatus {
  if (!execution || typeof execution !== "object" || Array.isArray(execution)) {
    return { available: false, count: null, reason: "Trial execution evidence is unavailable." };
  }
  const source = execution as Record<string, unknown>;
  const atif = record(source.atifV2);
  const coverage = record(atif.coverage);
  const toolsCoverage = typeof coverage.tools === "string" ? coverage.tools : undefined;
  const metrics = record(source.metrics);
  const metricCount = typeof metrics.toolCalls === "number" && Number.isFinite(metrics.toolCalls) && metrics.toolCalls >= 0
    ? metrics.toolCalls
    : undefined;
  const toolCalls = source.toolCalls;
  if (Array.isArray(toolCalls)) {
    if (toolCalls.length > 0) return { available: true, count: toolCalls.length };
    if (toolsCoverage === "unavailable") {
      return {
        available: false,
        count: null,
        reason: "Runtime did not expose tool-call evidence for this trial.",
      };
    }
    return { available: true, count: metricCount ?? 0 };
  }
  if (metricCount !== undefined) {
    if (toolsCoverage === "unavailable") {
      return {
        available: false,
        count: null,
        reason: "Runtime did not expose tool-call evidence for this trial.",
      };
    }
    return { available: true, count: metricCount };
  }
  if (toolsCoverage === "reported" || toolsCoverage === "measured") {
    return { available: true, count: 0 };
  }
  return { available: false, count: null, reason: "Runtime did not report tool-call evidence for this trial." };
}

export function toolCallEvidenceForTrial(trial: unknown): ToolCallEvidenceStatus {
  const source = record(trial);
  const canonical = record(source.canonical);
  const canonicalTrial = record(canonical.trial);
  return toolCallEvidenceForExecution(canonicalTrial.execution);
}
