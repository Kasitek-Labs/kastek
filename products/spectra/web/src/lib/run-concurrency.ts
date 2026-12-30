import type { Run } from "./types";

export const DEFAULT_RUN_CONCURRENCY = 4;
export const MIN_RUN_CONCURRENCY = 1;
export const MAX_RUN_CONCURRENCY = 50;

export const RUN_CONCURRENCY_ERROR = `Enter a whole number from ${MIN_RUN_CONCURRENCY} to ${MAX_RUN_CONCURRENCY}.`;

/** Parse a job concurrency value. Non-integers and out-of-range values return null. */
export function parseRunConcurrency(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isInteger(value) && value >= MIN_RUN_CONCURRENCY && value <= MAX_RUN_CONCURRENCY ? value : null;
  }
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isInteger(parsed) && parsed >= MIN_RUN_CONCURRENCY && parsed <= MAX_RUN_CONCURRENCY ? parsed : null;
}

/** Preserve a stored job concurrency, falling back to the new-job default. */
export function runConcurrency(run: Pick<Run, "concurrency"> | null | undefined): number {
  return parseRunConcurrency(run?.concurrency) ?? DEFAULT_RUN_CONCURRENCY;
}
