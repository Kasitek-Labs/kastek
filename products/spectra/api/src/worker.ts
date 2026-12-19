import { randomUUID } from "node:crypto";
import { sha256Hex } from "./crypto.js";
import {
  TargetExecutionError,
  compareRunToBaseline,
  executeTarget,
  gradeTrial,
  validateTargetConfig,
  type FetchLike,
  type LookupLike,
  type TargetPolicy,
} from "./engine.js";
import type { EvidenceStore } from "./evidence.js";
import type { SpectraStore } from "./store/types.js";
import type { ArtifactRecord, HttpTargetConfig, RunRecord, SafeTargetSnapshot } from "./types.js";

export interface WorkerOptions {
  store: SpectraStore;
  workerId?: string;
  policy: TargetPolicy;
  resolveSecret?: (workspaceId: string, name: string) => Promise<string | null>;
  evidenceStore?: EvidenceStore;
  fetchImpl?: FetchLike;
  lookupImpl?: LookupLike;
  leaseMs?: number;
  maxAttempts?: number;
}

export interface WorkerLoopOptions extends WorkerOptions {
  pollIntervalMs?: number;
  leaseSweepIntervalMs?: number;
}

export function targetSnapshotForRun(target: SafeTargetSnapshot): SafeTargetSnapshot {
  // Snapshots only ever contain validated, non-secret config. Strip anything
  // unknown so future fields cannot leak credentials into run history.
  const { id, name, kind, config } = target;
  if (kind === "http-json") {
    const safe = validateTargetConfig("http-json", config) as HttpTargetConfig;
    return { id, name, kind, config: safe };
  }
  return { id, name, kind, config: validateTargetConfig("fixture", config) };
}

export async function createRunEvidence(
  store: SpectraStore,
  evidenceStore: EvidenceStore,
  workspaceId: string,
  runId: string,
): Promise<ArtifactRecord> {
  const run = await store.getRun(workspaceId, runId);
  if (!run) throw new Error("Run not found while creating evidence");
  const name = `run-${run.id}-evidence.json`;
  const existing = (await store.listArtifacts(workspaceId, runId)).find((artifact) => artifact.name === name);
  if (existing) return existing;
  const trials = await store.getTrials(runId);
  const events = await store.listEvents(runId, 0);
  let comparison = null;
  const baselineRunId = run.baselineRunId;
  if (baselineRunId) {
    const baselineRun = await store.getRun(workspaceId, baselineRunId);
    if (baselineRun) comparison = compareRunToBaseline(run, trials, baselineRun, await store.getTrials(baselineRun.id));
  }
  const document = {
    schemaVersion: "spectra.evidence.v1",
    exportedAt: new Date().toISOString(),
    run,
    trials,
    events,
    comparison,
  };
  const body = JSON.stringify(document, null, 2);
  const written = await evidenceStore.write(workspaceId, body, "application/json");
  return store.createArtifact({
    workspaceId,
    runId,
    name,
    contentType: "application/json",
    sha256: sha256Hex(body),
    storageKey: written.storageKey,
    sizeBytes: written.sizeBytes,
  });
}

async function resolveTargetSecret(run: RunRecord, options: WorkerOptions): Promise<string | undefined> {
  if (run.targetSnapshot.kind !== "http-json") return undefined;
  const config = run.targetSnapshot.config as HttpTargetConfig;
  if (!config.secretRef) return undefined;
  if (!options.resolveSecret) {
    throw new TargetExecutionError("secret_unavailable", "Workspace secret could not be resolved");
  }
  const value = await options.resolveSecret(run.workspaceId, config.secretRef);
  if (!value) throw new TargetExecutionError("secret_unavailable", `Workspace secret "${config.secretRef}" is missing`);
  return value;
}

/**
 * Claim and execute at most one trial. Returns true when a trial was claimed.
 * External HTTP targets mark the dispatch before the outbound request so a
 * lease expiry after an uncertain write fails closed instead of replaying it.
 */
export async function runWorkerOnce(options: WorkerOptions): Promise<boolean> {
  const { store, policy } = options;
  const workerId = options.workerId ?? `worker-${randomUUID().slice(0, 8)}`;
  const leaseMs = options.leaseMs ?? 30_000;
  const trial = await store.claimNextTrial(workerId, leaseMs);
  if (!trial) return false;
  const run = await store.getRunById(trial.runId);
  if (!run) return true;
  if (run.status === "cancelled") {
    await store.completeTrial({
      trialId: trial.id,
      workerId,
      status: "error",
      actual: null,
      grades: [],
      passed: false,
      latencyMs: 0,
      costUsd: 0,
      error: "Run cancelled",
      completedAt: new Date().toISOString(),
    }).catch(() => undefined);
    return true;
  }
  const completedAt = () => new Date().toISOString();
  try {
    if (run.targetSnapshot.kind === "http-json") {
      // Mark before dispatch: an expired lease from here on becomes a manual
      // retry rather than an automatic duplicate external write.
      await store.markDispatchAttempted(trial.id, workerId);
    }
    const secret = await resolveTargetSecret(run, options);
    const result = await executeTarget(run.targetSnapshot, trial.input, {
      policy,
      ...(secret !== undefined ? { secret } : {}),
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      ...(options.lookupImpl ? { lookupImpl: options.lookupImpl } : {}),
    });
    const graded = gradeTrial(trial.grader, result.actual, trial.expected);
    const completed = await store.completeTrial({
      trialId: trial.id,
      workerId,
      status: graded.passed ? "passed" : "failed",
      actual: result.actual,
      grades: graded.grades,
      passed: graded.passed,
      latencyMs: result.latencyMs,
      costUsd: result.costUsd,
      error: null,
      completedAt: completedAt(),
    });
    await persistEvidenceIfTerminal(completed.run, options);
  } catch (error) {
    const code = error instanceof TargetExecutionError ? error.code : "worker_error";
    const message = error instanceof TargetExecutionError ? error.message : "Trial execution failed";
    try {
      const completed = await store.completeTrial({
        trialId: trial.id,
        workerId,
        status: "error",
        actual: null,
        grades: [],
        passed: false,
        latencyMs: 0,
        costUsd: run.targetSnapshot.kind === "http-json" ? 0 : 0,
        error: `${code}: ${message}`.slice(0, 400),
        completedAt: completedAt(),
      });
      await persistEvidenceIfTerminal(completed.run, options);
    } catch {
      // Lease lost or run cancelled while executing; the sweep finalises state.
    }
  }
  return true;
}

async function persistEvidenceIfTerminal(run: RunRecord, options: WorkerOptions): Promise<void> {
  if (!options.evidenceStore) return;
  if (run.status !== "completed" && run.status !== "failed") return;
  try {
    await createRunEvidence(options.store, options.evidenceStore, run.workspaceId, run.id);
  } catch {
    // Evidence export is regenerable through the API; never fail a trial for it.
  }
}

export interface WorkerLoop {
  stop(): Promise<void>;
}

export function startWorkerLoop(options: WorkerLoopOptions): WorkerLoop {
  const pollIntervalMs = options.pollIntervalMs ?? 250;
  const leaseSweepIntervalMs = options.leaseSweepIntervalMs ?? 5_000;
  const maxAttempts = options.maxAttempts ?? 3;
  let stopped = false;
  let lastSweep = 0;
  let timer: NodeJS.Timeout | null = null;
  let current: Promise<void> | null = null;
  const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

  const tick = async () => {
    if (stopped) return;
    const now = Date.now();
    if (now - lastSweep >= leaseSweepIntervalMs) {
      lastSweep = now;
      await options.store.expireLeases(new Date(now), maxAttempts).catch(() => undefined);
    }
    let processed = 0;
    while (!stopped && processed < 25) {
      const claimed = await runWorkerOnce(options);
      if (!claimed) break;
      processed += 1;
    }
  };

  const run = async () => {
    while (!stopped) {
      try {
        await tick();
      } catch {
        // Transient store failures should not kill the worker loop.
      }
      if (stopped) break;
      await wait(pollIntervalMs);
    }
  };

  current = run();
  return {
    async stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      await current;
    },
  };
}

export { compareRunToBaseline };
