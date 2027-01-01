import type {
  AdmitBillingOperationInput,
  AdmitBillingOperationResult,
  ArtifactRecord,
  BillingOperationRecord,
  AuditInput,
  AuditRecord,
  BaselineRecord,
  CanonicalTask,
  CompleteTrialInput,
  CreateRunInput,
  CreateSuiteInput,
  CreateTargetInput,
  EnsureAccountInput,
  ExecutionRecheck,
  InvitationRecord,
  PairingPermission,
  PairingSigningKeyRecord,
  PromoteBaselineInput,
  RunEventRecord,
  RunRecord,
  SecretRecord,
  ServerEnrollmentRecord,
  ServerPairingRecord,
  SpectraAccount,
  SpectraWorkspace,
  SuiteCase,
  SuiteRecord,
  SuiteRequirement,
  TargetConfig,
  TargetKind,
  TargetRecord,
  TrialRecord,
  UsageSummary,
  WorkspaceLimits,
  WorkspaceMember,
  WorkspaceRole,
  WorkflowRecord,
} from "../types.js";

export interface CreateInvitationInput {
  workspaceId: string;
  email: string;
  role: WorkspaceRole;
  tokenHash: string;
  invitedBy: string;
  expiresAt: string;
}

export interface SeatOutboxInput {
  workspaceId: string;
  tenantId: string;
  membershipRef: string;
  action: "admit" | "release";
  status: "active" | "pending";
  role?: string | null;
  sourceType: "member" | "invitation";
  sourceId: string;
  reason?: string | null;
  metadata?: Record<string, unknown>;
}

export interface SeatOutboxRecord {
  id: string;
  workspaceId: string;
  tenantId: string;
  membershipRef: string;
  action: "admit" | "release";
  status: "active" | "pending";
  role: string | null;
  sourceType: "member" | "invitation";
  sourceId: string;
  reason: string | null;
  metadata: Record<string, unknown>;
  revision: number;
  attempts: number;
  nextAttemptAt: string;
  deliveredAt: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AcceptInvitationWithSeatInput {
  invitationId: string;
  accountId: string;
  workspaceId: string;
  tenantId: string;
  membershipRef: string;
  role: WorkspaceRole;
  metadata?: Record<string, unknown>;
}

export interface RollbackAcceptedInvitationSeatInput {
  invitationId: string;
  accountId: string;
  workspaceId: string;
  tenantId: string;
  membershipRef: string;
  reason: string;
}

export interface CoreMembershipInput {
  orgId: string;
  name: string;
  role: WorkspaceRole;
  limits?: Partial<WorkspaceLimits>;
}

export interface CreateArtifactInput {
  workspaceId: string;
  runId: string | null;
  name: string;
  contentType: string;
  sha256: string;
  storageKey: string;
  sizeBytes: number;
}

export interface ClaimServerEnrollmentInput {
  id: string;
  claimedServerId: string;
  claimedServerName: string;
  claimedServerUrl: string;
  claimedServerPublicJwk: Record<string, unknown>;
  claimedServerKeyThumbprint: string;
  approvedPermissions: PairingPermission[];
  serverVersion: string | null;
  capabilities: string[] | Record<string, unknown> | null;
  claimedAt: string;
  updatedAt: string;
}

export type ClaimServerEnrollmentResult =
  | { outcome: "claimed" | "idempotent"; record: ServerEnrollmentRecord }
  | { outcome: "not_found" }
  | { outcome: "expired"; record: ServerEnrollmentRecord }
  | { outcome: "already_claimed"; record: ServerEnrollmentRecord }
  | { outcome: "cancelled"; record: ServerEnrollmentRecord }
  | { outcome: "already_completed"; record: ServerEnrollmentRecord };

export interface SpectraStore {
  ensureAccount(input: EnsureAccountInput): Promise<SpectraAccount>;
  getAccount(accountId: string): Promise<SpectraAccount | null>;
  getAccountIdentity(accountId: string): Promise<{ issuer: string; subject: string } | null>;
  ensurePersonalWorkspace(accountId: string): Promise<SpectraWorkspace>;
  createWorkspace(accountId: string, name: string): Promise<SpectraWorkspace>;
  listWorkspaces(accountId: string): Promise<SpectraWorkspace[]>;
  getWorkspace(workspaceId: string): Promise<SpectraWorkspace | null>;
  /**
   * Canonical billing tenant for a workspace. Core-linked team workspaces use
   * their Core organization id; personal or unmapped workspaces stay on the
   * local workspace id. The local workspace id remains the attribution key.
   */
  getBillingTenantId(workspaceId: string): Promise<string>;
  updateWorkspace(workspaceId: string, patch: { name?: string; limits?: Partial<WorkspaceLimits> }): Promise<SpectraWorkspace | null>;
  getMembership(workspaceId: string, accountId: string): Promise<WorkspaceRole | null>;
  listMembers(workspaceId: string): Promise<WorkspaceMember[]>;
  addMember(workspaceId: string, accountId: string, role: WorkspaceRole): Promise<void>;
  updateMemberRole(workspaceId: string, accountId: string, role: WorkspaceRole): Promise<boolean>;
  removeMember(workspaceId: string, accountId: string): Promise<boolean>;
  syncCoreMemberships(accountId: string, memberships: CoreMembershipInput[]): Promise<void>;
  countOwners(workspaceId: string): Promise<number>;
  createInvitation(input: CreateInvitationInput): Promise<InvitationRecord>;
  listInvitations(workspaceId: string): Promise<InvitationRecord[]>;
  getInvitationByTokenHash(tokenHash: string): Promise<InvitationRecord | null>;
  acceptInvitation(invitationId: string, accountId: string): Promise<boolean>;
  /** Atomically accept a local invitation, add the member and enqueue its managed seat admission. */
  acceptInvitationWithSeat(
    input: AcceptInvitationWithSeatInput,
  ): Promise<{ accepted: boolean; priorRole: WorkspaceRole | null }>;
  revokeInvitation(workspaceId: string, invitationId: string): Promise<boolean>;
  listExpiredInvitations(limit?: number): Promise<InvitationRecord[]>;
  rollbackAcceptedInvitation(invitationId: string, accountId: string): Promise<boolean>;
  /** Atomically restore an accepted invitation/member and convert its member seat intent to release. */
  rollbackAcceptedInvitationSeat(
    input: RollbackAcceptedInvitationSeatInput,
  ): Promise<SeatOutboxRecord | null>;
  deleteWorkspace(workspaceId: string): Promise<boolean>;
  enqueueSeatOutbox(input: SeatOutboxInput): Promise<void>;
  /** Serialize remote seat operations for one membership reference across workers. */
  withSeatOutboxLock<T>(
    tenantId: string,
    membershipRef: string,
    run: () => Promise<T>,
  ): Promise<T>;
  getSeatOutbox(tenantId: string, membershipRef: string): Promise<SeatOutboxRecord | null>;
  listPendingSeatOutbox(limit?: number): Promise<SeatOutboxRecord[]>;
  markSeatOutboxDelivered(id: string, revision: number): Promise<void>;
  markSeatOutboxFailed(id: string, revision: number, error: string, delaySeconds: number): Promise<void>;
  markSeatOutboxLimitExceeded(id: string, revision: number): Promise<void>;
  convertSeatOutboxToRelease(id: string, revision: number, reason: string): Promise<SeatOutboxRecord | null>;
  cancelSeatOutbox(id: string, revision: number, reason: string): Promise<void>;

  setSecret(workspaceId: string, name: string, ciphertext: string, createdBy: string | null): Promise<SecretRecord>;
  listSecrets(workspaceId: string): Promise<SecretRecord[]>;
  getSecretCiphertext(workspaceId: string, name: string): Promise<string | null>;
  deleteSecret(workspaceId: string, name: string): Promise<boolean>;

  listSuites(workspaceId: string): Promise<SuiteRecord[]>;
  getSuite(workspaceId: string, suiteId: string): Promise<SuiteRecord | null>;
  createSuite(input: CreateSuiteInput): Promise<SuiteRecord>;
  updateSuite(workspaceId: string, suiteId: string, patch: { name?: string; description?: string; cases?: SuiteCase[]; requirements?: SuiteRequirement[]; tasks?: CanonicalTask[] }): Promise<SuiteRecord | null>;
  deleteSuite(workspaceId: string, suiteId: string): Promise<boolean>;

  listTargets(workspaceId: string): Promise<TargetRecord[]>;
  getTarget(workspaceId: string, targetId: string): Promise<TargetRecord | null>;
  createTarget(input: CreateTargetInput): Promise<TargetRecord>;
  updateTarget(workspaceId: string, targetId: string, patch: { name?: string; kind?: TargetKind; config?: TargetConfig }): Promise<TargetRecord | null>;
  deleteTarget(workspaceId: string, targetId: string): Promise<boolean>;

  createRun(input: CreateRunInput): Promise<{ run: RunRecord; created: boolean }>;
  getRunByIdempotencyKey(workspaceId: string, idempotencyKey: string): Promise<RunRecord | null>;
  getRun(workspaceId: string, runId: string): Promise<RunRecord | null>;
  getRunById(runId: string): Promise<RunRecord | null>;
  listRuns(workspaceId: string, limit: number): Promise<RunRecord[]>;
  getTrials(runId: string): Promise<TrialRecord[]>;
  claimNextTrial(workerId: string, leaseMs: number): Promise<TrialRecord | null>;
  claimRunnerTrial(workspaceId: string, runnerId: string, workerId: string, leaseMs: number): Promise<TrialRecord | null>;
  assignRunRunner(workspaceId: string, runId: string, runnerId: string | null): Promise<RunRecord | null>;
  markDispatchAttempted(trialId: string, workerId: string): Promise<void>;
  heartbeatTrial(trialId: string, workerId: string, leaseMs: number): Promise<void>;
  completeTrial(input: CompleteTrialInput): Promise<{ trial: TrialRecord; run: RunRecord }>;

  /** Atomically admit a platform-funded operation against run/workspace remaining cost. */
  admitBillingOperation(input: AdmitBillingOperationInput): Promise<AdmitBillingOperationResult>;
  getBillingOperation(reference: string): Promise<BillingOperationRecord | null>;
  listBillingOperationsForRun(runId: string): Promise<BillingOperationRecord[]>;
  listBillingOperationsForTrial(trialId: string): Promise<BillingOperationRecord[]>;
  markBillingOperationReserved(reference: string, input: { reservationId: string; reservedMicroUsd?: string }): Promise<BillingOperationRecord>;
  markBillingOperationReserveFailed(reference: string, input: { definitive: boolean; reason?: string; error?: string }): Promise<BillingOperationRecord>;
  startBillingOperationExecution(reference: string): Promise<{ started: boolean; reason?: "cancelled" | "not_running" | "already_started" | "not_found"; operation: BillingOperationRecord | null }>;
  markBillingOperationSettlementPending(reference: string, input: { billedMicroUsd: string; actualBaseMicroUsd?: string | null; pricingBasis?: string; metadata?: Record<string, unknown> }): Promise<BillingOperationRecord>;
  markBillingOperationReleasePending(reference: string, input: { reason: string }): Promise<BillingOperationRecord>;
  markBillingOperationSettled(reference: string, input: { receipt: Record<string, unknown>; billedMicroUsd?: string }): Promise<BillingOperationRecord>;
  markBillingOperationReleased(reference: string, input?: { reason?: string }): Promise<BillingOperationRecord>;
  markBillingOperationReconciliationRequired(reference: string, input: {
    error: string;
    actualBaseMicroUsd?: string | null;
    pricingBasis?: string;
    metadata?: Record<string, unknown>;
  }): Promise<BillingOperationRecord>;
  markBillingOperationAttemptFailed(reference: string, input: { error: string; nextAttemptAt?: string }): Promise<BillingOperationRecord>;
  claimRecoverableBillingOperations(input: { now: Date; limit: number; leaseMs: number }): Promise<BillingOperationRecord[]>;
  markStaleBillingOperationsReconciliation(input: { now: Date; staleBefore: Date; limit: number }): Promise<number>;
  setRunExecutionRecheck(workspaceId: string, runId: string, recheck: ExecutionRecheck): Promise<RunRecord | null>;
  expireLeases(now: Date, maxAttempts: number): Promise<number>;
  cancelRun(workspaceId: string, runId: string): Promise<RunRecord | null>;
  cancelRunsByCreator(workspaceId: string, accountId: string): Promise<number>;
  setRunBaselineRef(runId: string, baselineRunId: string): Promise<void>;
  /** Delete a terminal run that is not referenced by a baseline; returns its artifact storage keys for cleanup. */
  deleteRun(workspaceId: string, runId: string): Promise<{ deleted: boolean; storageKeys: string[] }>;

  appendEvent(runId: string, type: string, payload?: Record<string, unknown>): Promise<RunEventRecord>;
  listEvents(runId: string, afterSeq: number): Promise<RunEventRecord[]>;

  promoteBaseline(input: PromoteBaselineInput): Promise<BaselineRecord>;
  rollbackBaseline(workspaceId: string, suiteId: string, baselineId: string): Promise<BaselineRecord | null>;
  getActiveBaseline(workspaceId: string, suiteId: string): Promise<BaselineRecord | null>;
  getBaseline(workspaceId: string, baselineId: string): Promise<BaselineRecord | null>;
  listBaselines(workspaceId: string, suiteId: string): Promise<BaselineRecord[]>;

  getUsage(workspaceId: string): Promise<UsageSummary>;
  recordAudit(input: AuditInput): Promise<void>;
  listAudit(workspaceId: string, limit: number): Promise<AuditRecord[]>;

  createArtifact(input: CreateArtifactInput): Promise<ArtifactRecord>;
  getArtifact(workspaceId: string, artifactId: string): Promise<ArtifactRecord | null>;
  listArtifacts(workspaceId: string, runId?: string | null): Promise<ArtifactRecord[]>;

  listWorkflow(workspaceId: string, collection: string): Promise<WorkflowRecord[]>;
  getWorkflow(workspaceId: string, collection: string, id: string): Promise<WorkflowRecord | null>;
  putWorkflow(workspaceId: string, collection: string, id: string, data: Record<string, unknown>): Promise<WorkflowRecord>;
  /** Atomically insert a workflow record only when the id does not already exist. */
  createWorkflowIfAbsent(
    workspaceId: string,
    collection: string,
    id: string,
    data: Record<string, unknown>,
  ): Promise<{ created: boolean; record: WorkflowRecord }>;
  deleteWorkflow(workspaceId: string, collection: string, id: string): Promise<boolean>;

  createServerPairing(record: ServerPairingRecord): Promise<ServerPairingRecord>;
  getServerPairing(id: string): Promise<ServerPairingRecord | null>;
  listServerPairings(workspaceId: string): Promise<ServerPairingRecord[]>;
  updateServerPairing(id: string, patch: Partial<ServerPairingRecord>): Promise<ServerPairingRecord | null>;
  consumePairingReplay(scope: string, jtiHash: string, expiresAt: string): Promise<boolean>;
  prunePairingReplay(now: string): Promise<void>;
  listPairingSigningKeys(): Promise<PairingSigningKeyRecord[]>;
  savePairingSigningKey(record: PairingSigningKeyRecord): Promise<PairingSigningKeyRecord>;
  updatePairingSigningKey(kid: string, patch: Partial<PairingSigningKeyRecord>): Promise<PairingSigningKeyRecord | null>;

  createServerEnrollment(record: ServerEnrollmentRecord): Promise<ServerEnrollmentRecord>;
  getServerEnrollmentById(id: string): Promise<ServerEnrollmentRecord | null>;
  getServerEnrollmentByTokenHash(tokenHash: string): Promise<ServerEnrollmentRecord | null>;
  getServerEnrollmentByPairingId(pairingId: string): Promise<ServerEnrollmentRecord | null>;
  claimServerEnrollment(input: ClaimServerEnrollmentInput): Promise<ClaimServerEnrollmentResult>;
  updateServerEnrollment(id: string, patch: Partial<ServerEnrollmentRecord>): Promise<ServerEnrollmentRecord | null>;

  close(): Promise<void>;
}

export type WorkspaceLimitsPatch = Partial<WorkspaceLimits>;
