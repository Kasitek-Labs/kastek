export { buildSpectraApp } from "./app.js";
export { loadSpectraConfig, decodeSecretKey } from "./config.js";
export type { SpectraConfig, SpectraOryConfig, SpectraCoreConfig, SpectraObjectStorageConfig, SpectraMaintenanceMode, SpectraManagedGraderConfig } from "./config.js";
export { createSpectraStore, MemorySpectraStore, PostgresSpectraStore, schemaDirectory } from "./store/index.js";
export type { SpectraStore, CreateInvitationInput, CreateArtifactInput } from "./store/types.js";
export { createPairingService, registerPairingRoutes, PAIRING_DISCOVERY_PATH, PAIRING_JWKS_PATH } from "./pairing.js";
export type { PairingService, PairingRouteOptions } from "./pairing.js";
export { FileEvidenceStore, S3EvidenceStore, createEvidenceStore } from "./evidence.js";
export type { EvidenceStore } from "./evidence.js";
export {
  createRunEvidence,
  resolveAgentConnectionCredential,
  runWorkerOnce,
  startWorkerLoop,
  compareRunToBaseline,
} from "./worker.js";
export { spectraBillingClient, spectraMarkupBps } from "./billing.js";
export {
  createManagedGraderProvider,
  managedGraderKeysForTask,
  taskHasManagedRubricGraders,
} from "./managed-grader.js";
export type { WorkerOptions, WorkerLoopOptions, WorkerLoop } from "./worker.js";
export {
  executeTarget,
  gradeTrial,
  validateSuiteCases,
  validateTargetConfig,
  validateTargetUrl,
  assertNetworkAllowed,
  isPrivateAddress,
  HTTP_TRIAL_COST_USD,
  FIXTURE_TRIAL_COST_USD,
  NEXUS_TRIAL_RESERVATION_USD,
  estimateTrialCostUsd,
  TargetExecutionError,
  compareRunToBaseline as compareRuns,
} from "./engine.js";
export type { TargetPolicy, TargetExecutionContext, TargetExecutionResult, FetchLike, LookupLike } from "./engine.js";
export { SpectraError } from "./errors.js";
export { decryptSecret, encryptSecret, sha256Hex, hashToken, randomToken } from "./crypto.js";
export * from "./types.js";
export { SAMPLE_CASES, SAMPLE_TARGETS, SAMPLE_SUITE_NAME } from "./seed.js";
export { computeWorkspaceMetrics } from "./metrics.js";
export type { CohortMetrics, QueueDelayMetrics } from "./metrics.js";
export { pruneExpiredRuns } from "./retention.js";
export type { PruneRunsOptions, PruneRunsResult } from "./retention.js";
import { ProductTelemetryClient, detectTelemetryDeployment } from "@kasitek-labs/server-support/product-telemetry";
export function createSpectraTelemetry(env: Record<string, string | undefined> = process.env): ProductTelemetryClient {
  return new ProductTelemetryClient({
    product: "spectra-api",
    version: "0.1.0",
    deployment: detectTelemetryDeployment(env, "self-hosted"),
    env,
  });
}
