import { SpectraError } from "./errors.js";
import type { EvidenceStore } from "./evidence.js";
import type { SpectraStore } from "./store/types.js";

export interface PruneRunsOptions {
  store: SpectraStore;
  evidenceStore: EvidenceStore;
  workspaceId: string;
  olderThanDays: number;
  dryRun?: boolean;
  now?: Date;
}

export interface PruneRunsResult {
  workspaceId: string;
  cutoff: string;
  dryRun: boolean;
  deletedRunIds: string[];
  skippedRunIds: string[];
  deletedTrialCount: number;
  artifactsDeleted: number;
  artifactCleanupFailures: number;
}

/**
 * Retention sweep for one workspace. Only terminal runs older than the cutoff
 * are eligible. Runs referenced by baseline history are always retained so
 * comparisons and evidence remain reproducible. Usage records are kept for
 * billing/audit even after run payloads are deleted.
 */
export async function pruneExpiredRuns(options: PruneRunsOptions): Promise<PruneRunsResult> {
  const now = options.now ?? new Date();
  const cutoffDate = new Date(now.getTime() - options.olderThanDays * 24 * 60 * 60 * 1000);
  const cutoff = cutoffDate.toISOString();
  const dryRun = options.dryRun ?? false;
  const runs = await options.store.listRuns(options.workspaceId, 100_000);
  const deletedRunIds: string[] = [];
  const skippedRunIds: string[] = [];
  let deletedTrialCount = 0;
  let artifactsDeleted = 0;
  let artifactCleanupFailures = 0;

  for (const run of runs) {
    if (!["completed", "failed", "cancelled"].includes(run.status)) continue;
    if (Date.parse(run.createdAt) >= cutoffDate.getTime()) continue;
    const trialCount = (await options.store.getTrials(run.id)).length;
    if (dryRun) {
      const artifacts = await options.store.listArtifacts(options.workspaceId, run.id);
      deletedRunIds.push(run.id);
      deletedTrialCount += trialCount;
      artifactsDeleted += artifacts.length;
      continue;
    }
    try {
      const result = await options.store.deleteRun(options.workspaceId, run.id);
      if (!result.deleted) {
        skippedRunIds.push(run.id);
        continue;
      }
      deletedRunIds.push(run.id);
      deletedTrialCount += trialCount;
      for (const key of result.storageKeys) {
        try {
          await options.evidenceStore.remove(key);
          artifactsDeleted += 1;
        } catch {
          artifactCleanupFailures += 1;
        }
      }
    } catch (error) {
      if (error instanceof SpectraError && (error.code === "RUN_BASELINE_REFERENCE" || error.code === "RUN_ACTIVE")) {
        skippedRunIds.push(run.id);
        continue;
      }
      throw error;
    }
  }

  return {
    workspaceId: options.workspaceId,
    cutoff,
    dryRun,
    deletedRunIds,
    skippedRunIds,
    deletedTrialCount,
    artifactsDeleted,
    artifactCleanupFailures,
  };
}
