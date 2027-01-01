import type {
  AdmissionResult,
  DeploymentIdentity,
  ReadinessBlocker,
  ReadinessResult,
  ReadinessWarning,
  RequirementReadiness,
  RequirementStatus,
  SkippedTaskRecord,
  SuiteRequirement,
  SuiteRequirementKind,
  TaskReadiness,
  TaskReadinessBlocker,
  UnverifiedReadiness,
} from "@kasitek/evals-contracts";

export type {
  AdmissionResult,
  DeploymentIdentity,
  ReadinessBlocker,
  ReadinessResult,
  ReadinessWarning,
  RequirementReadiness,
  RequirementStatus,
  SkippedTaskRecord,
  SuiteRequirement,
  SuiteRequirementKind,
  TaskReadiness,
  TaskReadinessBlocker,
  UnverifiedReadiness,
};

export type WorkspaceRole = "owner" | "editor" | "runner" | "viewer";

export interface SpectraAccount {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
}

export interface WorkspaceLimits {
  maxCasesPerRun: number;
  maxConcurrentRuns: number;
  maxCostUsd: number;
  maxRunsPerDay: number;
}

export type BillingOperationKind = "target" | "grader";

export type BillingOperationStatus =
  | "reserving"
  | "reserved"
  | "in_flight"
  | "settlement_pending"
  | "release_pending"
  | "settled"
  | "released"
  | "reconciliation_required";

export interface BillingOperationRecord {
  reference: string;
  workspaceId: string;
  runId: string;
  trialId: string | null;
  operationKind: BillingOperationKind;
  tenantId: string;
  fundingSource: string;
  chargeOwner: string;
  credentialSource: string;
  meterKey: string;
  reservationId: string | null;
  reservedMicroUsd: string;
  actualBaseMicroUsd: string | null;
  billedMicroUsd: string | null;
  markupBps: number;
  status: BillingOperationStatus;
  upstreamChargeReference: string | null;
  receipt: Record<string, unknown> | null;
  releaseReason: string | null;
  metadata: Record<string, unknown>;
  attempts: number;
  lastError: string | null;
  nextAttemptAt: string;
  createdAt: string;
  updatedAt: string;
  settledAt: string | null;
  releasedAt: string | null;
}

export interface AdmitBillingOperationInput {
  reference: string;
  workspaceId: string;
  runId: string;
  trialId: string;
  operationKind: BillingOperationKind;
  tenantId: string;
  fundingSource: string;
  chargeOwner: string;
  credentialSource: string;
  meterKey?: string;
  reservedMicroUsd: string;
  markupBps: number;
  upstreamChargeReference?: string | null;
  metadata?: Record<string, unknown>;
}

export interface AdmitBillingOperationResult {
  admitted: boolean;
  replayed: boolean;
  operation: BillingOperationRecord | null;
  rejectionReason?: "run_cost_limit_exceeded" | "workspace_cost_limit_exceeded" | "cancelled" | "reference_conflict";
  remainingRunMicroUsd?: string;
  remainingWorkspaceMicroUsd?: string;
}

export interface TrialBillingProvenance {
  operationKind: BillingOperationKind;
  fundingSource: string;
  chargeOwner: string;
  credentialSource: string;
  basis?: string;
  reference?: string;
  upstreamChargeReference?: string | null;
  status?: string;
  reservationId?: string | null;
  reservedMicroUsd?: string;
  actualBaseMicroUsd?: string;
  billedMicroUsd?: string;
  pricingBasis?: string;
  lastError?: string | null;
  receipt?: Record<string, unknown> | null;
}

export interface SpectraWorkspace {
  id: string;
  name: string;
  slug: string;
  kind: "personal" | "team";
  role: WorkspaceRole;
  limits: WorkspaceLimits;
  createdAt: string;
}

export interface SpectraWorkspaceResponse extends SpectraWorkspace {
  /** Canonical billing tenant used for product charges; local workspace id when unmapped. */
  billingTenantId: string;
  /** Verified Core organization id when the workspace is linked; null for standalone workspaces. */
  billingOrganizationId: string | null;
}

export interface WorkspaceMember {
  accountId: string;
  email: string;
  displayName: string;
  role: WorkspaceRole;
  createdAt: string;
}

export interface InvitationRecord {
  id: string;
  workspaceId: string;
  email: string;
  role: WorkspaceRole;
  expiresAt: string;
  acceptedAt: string | null;
  acceptedBy: string | null;
  createdAt: string;
}

export interface SecretRecord {
  name: string;
  createdAt: string;
  updatedAt: string;
}

export type GraderType = "contains" | "equals" | "regex";

export interface Grader {
  type: GraderType;
  value?: string;
  ignoreCase?: boolean;
}

export interface SuiteCase {
  id: string;
  title: string;
  input: string;
  expected: string;
  grader?: Grader;
}

export interface CanonicalTaskTurn {
  content: string;
  action?: "send" | "cancel";
  approvalPolicy?: "ask" | "auto" | "full" | "custom";
  approvals?: Array<{ tool?: string; decision: "approve" | "deny"; scope?: string }>;
}

export interface CanonicalTask {
  id: string;
  title: string;
  description?: string;
  tags?: string[];
  turns: CanonicalTaskTurn[];
  graders: Array<Record<string, unknown>>;
  environment?: Record<string, unknown>;
  scoring?: Record<string, unknown>;
  limits?: Record<string, unknown>;
  requirementIds?: string[];
  referenceSolution?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface SuiteRecord {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  version: number;
  cases: SuiteCase[];
  requirements: SuiteRequirement[];
  tasks: CanonicalTask[];
  sample: boolean;
  ephemeral: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface FixtureTargetConfig {
  variant: "good" | "broken";
  responses?: Record<string, string>;
}

export interface HttpTargetConfig {
  url: string;
  method?: "POST" | "PUT";
  requestTemplate?: string;
  outputPath?: string;
  headers?: Record<string, string>;
  secretRef?: string;
  authHeader?: string;
  authPrefix?: string;
  timeoutMs?: number;
}

export interface NexusTargetConfig {
  /** Authorized agent-server connection; raw keys are never stored on the target/run. */
  connectionId: string;
  agentId: string;
  /** Immutable published agent version id. */
  versionId: string;
  /** Deployment pinned to versionId; sessions are created against this immutable binding. */
  deploymentId: string;
  model?: string;
  timeoutMs?: number;
  /** Safe connection URL snapshot for display / private runner dispatch (never a credential). */
  baseUrl?: string;
  agentName?: string;
  agentVersion?: number;
}

export interface RuntimeCliTargetConfig {
  /** CLI executable override (defaults to the runtime name). */
  command?: string;
  /** Pinned CLI runtime version. */
  version?: string;
  model?: string;
  timeoutMs?: number;
  options?: Record<string, unknown>;
}

export type TargetKind = "fixture" | "http-json" | "nexus" | "codex" | "opencode";

export type TargetConfig = FixtureTargetConfig | HttpTargetConfig | NexusTargetConfig | RuntimeCliTargetConfig;

export interface TargetRecord {
  id: string;
  workspaceId: string;
  name: string;
  kind: TargetKind;
  config: TargetConfig;
  sample: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Target snapshot persisted on a run never contains secret values. */
export interface SafeTargetSnapshot {
  id: string;
  name: string;
  kind: TargetKind;
  config: TargetConfig;
}

export const DEFAULT_RUN_CONCURRENCY = 4;
export const MIN_RUN_CONCURRENCY = 1;
export const MAX_RUN_CONCURRENCY = 50;

export type RunStatus = "queued" | "running" | "completed" | "failed" | "cancelled";
export type TrialStatus = "queued" | "running" | "passed" | "failed" | "error" | "cancelled";

export interface Grade {
  passed: boolean;
  message: string;
  status?: "passed" | "failed" | "error" | "skipped";
  score?: number;
  graderType?: string;
  label?: string;
  weight?: number;
  hardGate?: boolean;
  required?: boolean;
  evidence?: Record<string, unknown>;
  blocker?: { code: string; message: string };
}

export interface RunCoverage {
  selected: number;
  executed: number;
  skipped: number;
  complete: boolean;
  skippedTaskIds: string[];
}

export interface ExecutionRecheck {
  checkedAt: string;
  status: "ready" | "blocked" | "changed";
  reasons: Array<{ code: string; message: string }>;
  deployment?: DeploymentIdentity;
  resources?: Record<string, unknown>;
}

export interface PinnedResources {
  deployment: DeploymentIdentity;
  resources: Record<string, unknown>;
  observedAt: string;
  limitations?: string[];
}

export interface SuiteSnapshot {
  id: string;
  name: string;
  version: number;
  description?: string;
  cases: SuiteCase[];
  requirements?: SuiteRequirement[];
  tasks?: CanonicalTask[];
}

export interface RunRecord {
  id: string;
  workspaceId: string;
  suiteId: string;
  suiteVersion: number;
  suiteSnapshot: SuiteSnapshot;
  targetId: string;
  targetSnapshot: SafeTargetSnapshot;
  status: RunStatus;
  idempotencyKey: string | null;
  /** Maximum number of trials this run may execute concurrently. */
  concurrency: number;
  totalCases: number;
  completedCases: number;
  passedCases: number;
  passRate: number | null;
  costUsd: number;
  reservedCases: number;
  reservedCostUsd: number;
  /** Wallet charges settled through Billing (separate from reported costUsd). */
  billedMicroUsd?: string;
  /** Active wallet reservation holds for this run (separate from reported costUsd). */
  reservedBilledMicroUsd?: string;
  createdBy: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  error: string | null;
  baselineRunId: string | null;
  /** Managed runs are executed by hosted workers; private runs are leased only to the assigned runner. */
  executionMode?: "managed" | "private";
  privateRunnerId?: string | null;
  requestedTaskIds?: string[];
  executedTaskIds?: string[];
  skippedTasks?: SkippedTaskRecord[];
  coverage?: RunCoverage;
  admission?: AdmissionResult | null;
  executionRecheck?: ExecutionRecheck | null;
  pinnedResources?: PinnedResources | null;
}

/** Canonical engine output retained per trial for provenance and parity. */
export interface CanonicalTrialEvidence {
  engineVersion: string;
  planId: string;
  planDigest: string;
  suiteHash: string;
  trialFingerprint: string;
  score: number;
  passAtK: number | null;
  verdict: "passed" | "failed" | "error";
  trial: unknown;
}

export interface TrialRecord {
  id: string;
  workspaceId: string;
  runId: string;
  caseId: string;
  taskId?: string;
  caseTitle: string;
  position: number;
  input: string;
  expected: string;
  grader: Grader;
  status: TrialStatus;
  attempt: number;
  dispatchAttemptedAt: string | null;
  workerId: string | null;
  leaseExpiresAt: string | null;
  actual: string | null;
  grades: Grade[];
  passed: boolean | null;
  latencyMs: number | null;
  costUsd: number | null;
  error: string | null;
  errorKind?: "setup" | "infrastructure" | "agent" | null;
  setupError?: Record<string, unknown> | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  canonical?: CanonicalTrialEvidence | null;
  /** Funding provenance and billable references, separate from reported costUsd. */
  billing?: TrialBillingProvenance[] | null;
}

export interface RunEventRecord {
  id: number;
  workspaceId: string;
  runId: string;
  seq: number;
  type: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface BaselineRecord {
  id: string;
  workspaceId: string;
  suiteId: string;
  runId: string;
  label: string;
  active: boolean;
  createdBy: string | null;
  createdAt: string;
}

export interface UsageSummary {
  workspaceId: string;
  runCount: number;
  trialCount: number;
  costUsd: number;
  reservedCostUsd: number;
  billedMicroUsd?: string;
  reservedBilledMicroUsd?: string;
  runsToday: number;
  activeRuns: number;
  limits: WorkspaceLimits;
}

export interface ArtifactRecord {
  id: string;
  workspaceId: string;
  runId: string | null;
  name: string;
  contentType: string;
  sha256: string;
  storageKey: string;
  sizeBytes: number;
  createdAt: string;
}

export interface AuditRecord {
  id: number;
  workspaceId: string;
  accountId: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface CaseComparison {
  caseId: string;
  title: string;
  input: string;
  baselineStatus: TrialStatus | "missing";
  candidateStatus: TrialStatus | "missing";
  classification: "regressed" | "improved" | "unchanged_pass" | "unchanged_fail" | "added" | "removed" | "incompatible";
  explanation: string;
  expected: string;
  baselineActual: string | null;
  candidateActual: string | null;
}

export interface RunComparisonCoverage {
  candidate: { requestedTaskIds: string[]; executedTaskIds: string[]; skippedTaskIds: string[]; complete: boolean };
  baseline: { requestedTaskIds: string[]; executedTaskIds: string[]; skippedTaskIds: string[]; complete: boolean };
  sharedTaskIds: string[];
  onlyCandidateTaskIds: string[];
  onlyBaselineTaskIds: string[];
  compatible: boolean;
}

export interface RunComparisonResources {
  candidate?: { deployment?: Record<string, unknown>; digest?: string };
  baseline?: { deployment?: Record<string, unknown>; digest?: string };
  compatible: boolean;
  reasons: string[];
}

export interface RunComparison {
  runId: string;
  baselineRunId: string | null;
  suiteId: string;
  compatible: boolean;
  reasons: string[];
  coverage?: RunComparisonCoverage;
  resources?: RunComparisonResources;
  summary: {
    total: number;
    passed: number;
    failed: number;
    regressed: number;
    improved: number;
    unchangedPass: number;
    unchangedFail: number;
    added: number;
    removed: number;
  };
  cases: CaseComparison[];
  canonical?: {
    engineVersion: string;
    fingerprint: string;
    baselineSummary: unknown;
    candidateSummary: unknown;
    controlled: boolean;
    blockers: string[];
  };
}

export interface EnsureAccountInput {
  issuer: string;
  subject: string;
  email: string;
  displayName: string;
}

export interface CreateSuiteInput {
  workspaceId: string;
  name: string;
  description?: string;
  cases: SuiteCase[];
  requirements?: SuiteRequirement[];
  tasks?: CanonicalTask[];
  sample?: boolean;
  ephemeral?: boolean;
  createdBy?: string | null;
}

export interface UpdateSuiteInput {
  name?: string;
  description?: string;
  cases?: SuiteCase[];
  requirements?: SuiteRequirement[];
  tasks?: CanonicalTask[];
}

export interface CreateTargetInput {
  workspaceId: string;
  name: string;
  kind: TargetKind;
  config: TargetConfig;
  sample?: boolean;
  createdBy?: string | null;
}

export interface CreateRunInput {
  workspaceId: string;
  suiteId: string;
  targetId: string;
  idempotencyKey: string | null;
  concurrency?: number;
  createdBy: string;
  createdByEmail: string;
  createdByName: string;
  privateRunnerId?: string | null;
  requestedTaskIds?: string[];
  executedTaskIds?: string[];
  skippedTasks?: SkippedTaskRecord[];
  coverage?: RunCoverage;
  admission?: AdmissionResult | null;
  pinnedResources?: PinnedResources | null;
}

export interface CompleteTrialInput {
  trialId: string;
  workerId: string;
  status: "passed" | "failed" | "error";
  actual: string | null;
  grades: Grade[];
  passed: boolean;
  latencyMs: number;
  costUsd: number;
  error: string | null;
  completedAt: string;
  canonical?: CanonicalTrialEvidence;
  errorKind?: "setup" | "infrastructure" | "agent" | null;
  setupError?: Record<string, unknown> | null;
  billing?: TrialBillingProvenance[];
}

export interface PromoteBaselineInput {
  workspaceId: string;
  suiteId: string;
  runId: string;
  label: string;
  createdBy: string;
  /** When defined, the promotion fails with BASELINE_CONFLICT unless the current active baseline matches. */
  expectedActiveBaselineId?: string | null;
}

/** Generic versioned catalog/workflow record persisted per workspace and collection. */
export interface WorkflowRecord {
  workspaceId: string;
  collection: string;
  id: string;
  data: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface AuditInput {
  workspaceId: string;
  accountId: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  metadata?: Record<string, unknown>;
}

export type PairingPermission = "read" | "run" | "write" | "manage";
export type ServerPairingStatus = "pending" | "active" | "revoked" | "expired";

export interface ServerPairingRecord {
  id: string;
  workspaceId: string;
  accountId: string;
  issuer: string;
  oryIssuer: string;
  orySubject: string;
  email: string;
  displayName: string;
  serverId: string;
  serverUrl: string;
  serverName: string;
  serverPublicJwk: Record<string, unknown>;
  serverKeyThumbprint: string;
  dpopJwk: Record<string, unknown>;
  dpopJkt: string;
  localPermissions: PairingPermission[];
  effectivePermissions: PairingPermission[];
  status: ServerPairingStatus;
  challenge: string | null;
  tokenJti: string | null;
  expiresAt: string;
  pairedAt: string | null;
  activatedAt: string | null;
  revokedAt: string | null;
  revokedBy: string | null;
  lastTokenIssuedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PairingSigningKeyRecord {
  kid: string;
  publicJwk: Record<string, unknown>;
  encryptedPrivateJwk: string;
  status: "active" | "retired";
  createdAt: string;
  rotatedAt: string | null;
}

export type ServerEnrollmentStatus =
  | "pending"
  | "awaiting_confirmation"
  | "connected"
  | "cancelled"
  | "expired";

export interface ServerEnrollmentRecord {
  id: string;
  product: "spectra";
  workspaceId: string;
  accountId: string;
  issuer: string;
  name: string;
  expectedServerUrl: string | null;
  tokenHash: string;
  requestedPermissions: PairingPermission[];
  status: ServerEnrollmentStatus;
  claimedServerId: string | null;
  claimedServerName: string | null;
  claimedServerUrl: string | null;
  claimedServerPublicJwk: Record<string, unknown> | null;
  claimedServerKeyThumbprint: string | null;
  approvedPermissions: PairingPermission[];
  serverVersion: string | null;
  capabilities: string[] | Record<string, unknown> | null;
  claimedAt: string | null;
  pairingId: string | null;
  confirmedAt: string | null;
  cancelledAt: string | null;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}
