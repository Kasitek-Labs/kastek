import type {
  CloudAccount,
  CloudDeployment,
  CloudEntitlementSummary,
  CloudHost,
  CloudHostCheckResult,
  CloudHostKind,
  CloudHostRoutingMode,
  CloudHostServerIdentity,
  CloudHostStatus,
  CloudUsageSummary,
  CloudWorkspace,
  CloudWorkspaceRole,
  CloudDeploymentStatus,
} from "@kasitek-labs/contracts";
import type {
  CreateInferenceGrantInput,
  InferenceAdmissionInput,
  InferenceAdmissionResult,
  InferenceFinalizationInput,
  InferenceGrantRecord,
  InferencePolicyPatch,
  InferencePolicyRecord,
  InferenceUsageSnapshot,
} from "../inference/types.js";
import type {
  ClaimSettlementIntentsInput,
  CreateSettlementIntentInput,
  MarkSettlementPendingInput,
  MarkSettlementReleasePendingInput,
  RecordSettlementCountReservationInput,
  SettlementIntentRecord,
  StaleSettlementIntentsInput,
} from "../billing/settlement.js";

export interface EnsureAccountInput {
  issuer: string;
  subject: string;
  email: string;
  displayName: string;
}

export interface WorkspaceBillingContact {
  workspaceId: string;
  workspaceName: string;
  ownerAccountId: string | null;
  ownerIssuer: string | null;
  ownerSubject: string | null;
  billingEmail: string;
  billingName: string;
}

export interface WorkspaceOrganizationLink {
  workspaceId: string;
  organizationId: string;
  organizationName: string;
  linkedByAccountId: string | null;
  linkedAt: string;
  updatedAt: string;
}

export interface LinkWorkspaceOrganizationInput {
  workspaceId: string;
  organizationId: string;
  organizationName: string;
  linkedByAccountId: string;
}

export type CloudHostPairingStatus = "unpaired" | "active" | "revoked";

export interface HostPatch {
  name?: string;
  status?: CloudHostStatus;
  version?: string | null;
  capabilities?: string[];
  lastCheckedAt?: string | null;
  lastCheck?: CloudHostCheckResult | null;
  serverIdentity?: CloudHostServerIdentity | null;
  credentialCiphertext?: string | null;
  deviceId?: string | null;
  ownerAccountId?: string | null;
  routingMode?: CloudHostRoutingMode;
  pairingId?: string | null;
  pairingStatus?: CloudHostPairingStatus;
  serverId?: string | null;
  serverOrigin?: string | null;
  serverPublicJwk?: Record<string, unknown> | null;
  permissionCeiling?: string[];
  cloudIssuer?: string | null;
  endpointUrl?: string | null;
}

export interface CreateHostInput {
  workspaceId: string;
  name: string;
  kind: CloudHostKind;
  endpointUrl: string | null;
  routingMode: CloudHostRoutingMode;
  deviceId: string | null;
  ownerAccountId: string | null;
  credentialCiphertext: string | null;
  status: CloudHostStatus;
  version: string | null;
  capabilities: string[];
  serverIdentity: CloudHostServerIdentity | null;
  lastCheck: CloudHostCheckResult | null;
  lastCheckedAt: string | null;
  pairingId?: string | null;
  pairingStatus?: CloudHostPairingStatus;
  serverId?: string | null;
  serverOrigin?: string | null;
  serverPublicJwk?: Record<string, unknown> | null;
  permissionCeiling?: string[];
  cloudIssuer?: string | null;
}

export interface PendingPairingInput {
  id: string;
  workspaceId: string;
  accountId: string;
  routingMode: CloudHostRoutingMode;
  name: string;
  endpointUrl: string;
  deviceId: string | null;
  pairingId: string;
  serverId: string;
  serverOrigin: string;
  serverPublicJwk: Record<string, unknown>;
  cloudIssuer: string;
  cloudWorkspaceId: string;
  permissionCeiling: string[];
  permissions: string[];
  grantJti: string;
  codeHash: string;
  dpopJkt: string;
  expiresAt: string;
}

export interface PendingPairingRecord extends PendingPairingInput {
  usedAt: string | null;
  createdAt: string;
}

export type HostEnrollmentStatus =
  | "pending"
  | "awaiting_confirmation"
  | "connected"
  | "cancelled"
  | "expired"
  | "failed";

export interface HostEnrollmentInput {
  id: string;
  workspaceId: string;
  createdByAccountId: string;
  product: "nexus";
  tokenHash: string;
  name: string;
  deviceId: string | null;
  routingMode: CloudHostRoutingMode | null;
  expectedServerUrl: string | null;
  requestedPermissions: string[];
  expiresAt: string;
}

export interface HostEnrollmentRecord extends HostEnrollmentInput {
  status: HostEnrollmentStatus;
  claimedServerId: string | null;
  claimedServerOrigin: string | null;
  claimedServerPublicJwk: Record<string, unknown> | null;
  claimedServerKeyThumbprint: string | null;
  claimedServerVersion: string | null;
  claimedCapabilities: string[];
  pairingId: string | null;
  approvedPermissions: string[];
  effectivePermissions: string[];
  grantJti: string | null;
  dpopJkt: string | null;
  hostId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  claimedAt: string | null;
  confirmedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ClaimHostEnrollmentInput {
  tokenHash: string;
  claimedServerId: string;
  claimedServerOrigin: string;
  claimedServerPublicJwk: Record<string, unknown>;
  claimedServerKeyThumbprint: string;
  claimedServerVersion: string | null;
  claimedCapabilities: string[];
  pairingId: string;
  approvedPermissions: string[];
  routingMode: CloudHostRoutingMode;
}

export type ClaimHostEnrollmentResult =
  | { outcome: "claimed"; enrollment: HostEnrollmentRecord }
  | { outcome: "idempotent"; enrollment: HostEnrollmentRecord }
  | { outcome: "not_found" }
  | { outcome: "expired"; enrollment: HostEnrollmentRecord }
  | { outcome: "cancelled"; enrollment: HostEnrollmentRecord }
  | { outcome: "already_completed"; enrollment: HostEnrollmentRecord }
  | { outcome: "already_claimed"; enrollment: HostEnrollmentRecord };

export interface HostEnrollmentPatch {
  status?: HostEnrollmentStatus;
  name?: string;
  deviceId?: string | null;
  routingMode?: CloudHostRoutingMode | null;
  effectivePermissions?: string[];
  grantJti?: string | null;
  dpopJkt?: string | null;
  hostId?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  confirmedAt?: string | null;
  completedAt?: string | null;
  cancelledAt?: string | null;
}

export interface CreateDeploymentInput {
  workspaceId: string;
  hostId: string | null;
  name: string;
  status: CloudDeploymentStatus;
  region: string | null;
}

export interface AuditEventInput {
  workspaceId: string;
  accountId: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  metadata?: Record<string, unknown>;
}

export interface HostRecord extends CloudHost {
  credentialCiphertext: string | null;
  ownerAccountId: string | null;
  pairingId: string | null;
  pairingStatus: CloudHostPairingStatus;
  serverId: string | null;
  serverOrigin: string | null;
  serverPublicJwk: Record<string, unknown> | null;
  permissionCeiling: string[];
  cloudIssuer: string | null;
}

export interface CloudStore {
  ensureAccount(input: EnsureAccountInput): Promise<CloudAccount>;
  getAccountIdentity(accountId: string): Promise<{ issuer: string; subject: string } | null>;
  ensureDefaultWorkspace(accountId: string): Promise<CloudWorkspace>;
  listWorkspaces(accountId: string): Promise<CloudWorkspace[]>;
  getWorkspace(accountId: string, workspaceId: string): Promise<CloudWorkspace | null>;
  getWorkspaceName(workspaceId: string): Promise<string | null>;
  getWorkspaceBillingContact(workspaceId: string): Promise<WorkspaceBillingContact | null>;
  getWorkspaceOrganization(workspaceId: string): Promise<WorkspaceOrganizationLink | null>;
  linkWorkspaceOrganization(
    input: LinkWorkspaceOrganizationInput,
  ): Promise<{ link: WorkspaceOrganizationLink; created: boolean }>;
  createWorkspace(accountId: string, name: string, role?: CloudWorkspaceRole): Promise<CloudWorkspace>;
  addWorkspaceMember(workspaceId: string, accountId: string, role: CloudWorkspaceRole): Promise<void>;
  removeWorkspaceMember(workspaceId: string, accountId: string): Promise<void>;
  consumeBrowserProof(hash: string, ttlSeconds: number): Promise<boolean>;
  createPendingPairing(input: PendingPairingInput): Promise<PendingPairingRecord>;
  getPendingPairing(workspaceId: string, pendingId: string): Promise<PendingPairingRecord | null>;
  consumePendingPairing(workspaceId: string, pendingId: string, accountId: string): Promise<PendingPairingRecord | null>;
  createHostEnrollment(input: HostEnrollmentInput): Promise<HostEnrollmentRecord>;
  getHostEnrollmentById(workspaceId: string, enrollmentId: string): Promise<HostEnrollmentRecord | null>;
  getHostEnrollmentByTokenHash(tokenHash: string): Promise<HostEnrollmentRecord | null>;
  claimHostEnrollment(input: ClaimHostEnrollmentInput): Promise<ClaimHostEnrollmentResult>;
  updateHostEnrollment(
    workspaceId: string,
    enrollmentId: string,
    patch: HostEnrollmentPatch,
    expectedStatus?: HostEnrollmentStatus,
  ): Promise<HostEnrollmentRecord | null>;
  listHosts(workspaceId: string): Promise<HostRecord[]>;
  getHost(workspaceId: string, hostId: string): Promise<HostRecord | null>;
  findHostByEndpoint(workspaceId: string, ownerAccountId: string, endpointUrl: string): Promise<HostRecord | null>;
  /**
   * Serializes a host-scoped remote provisioning/revocation sequence across
   * API processes for the same workspace and host. Callers keep remote calls
   * inside the callback bounded by request timeouts; the lock is released on
   * completion or error.
   */
  withWorkspaceHostLock<T>(workspaceId: string, hostId: string, fn: () => Promise<T>): Promise<T>;
  createHost(input: CreateHostInput): Promise<HostRecord>;
  updateHost(workspaceId: string, hostId: string, patch: HostPatch): Promise<HostRecord | null>;
  deleteHost(workspaceId: string, hostId: string): Promise<boolean>;
  getHostSelection(accountId: string, workspaceId: string, deviceId: string): Promise<string | null>;
  setHostSelection(accountId: string, workspaceId: string, deviceId: string, hostId: string | null): Promise<void>;
  listDeployments(workspaceId: string): Promise<CloudDeployment[]>;
  createDeployment(input: CreateDeploymentInput): Promise<CloudDeployment>;
  usageSummary(workspaceId: string): Promise<CloudUsageSummary>;
  entitlements(workspaceId: string): Promise<CloudEntitlementSummary>;
  getInferencePolicy(workspaceId: string): Promise<InferencePolicyRecord | null>;
  setInferencePolicy(
    workspaceId: string,
    patch: InferencePolicyPatch,
    accountId: string | null,
  ): Promise<InferencePolicyRecord>;
  listInferenceGrants(workspaceId: string): Promise<InferenceGrantRecord[]>;
  createInferenceGrant(input: CreateInferenceGrantInput): Promise<InferenceGrantRecord>;
  findInferenceGrantByTokenHash(tokenHash: string): Promise<InferenceGrantRecord | null>;
  revokeInferenceGrant(
    workspaceId: string,
    grantId: string,
    accountId: string | null,
  ): Promise<InferenceGrantRecord | null>;
  admitInferenceRequest(input: InferenceAdmissionInput): Promise<InferenceAdmissionResult>;
  finalizeInferenceRequest(input: InferenceFinalizationInput): Promise<void>;
  inferenceUsage(workspaceId: string, now?: Date): Promise<InferenceUsageSnapshot>;
  createSettlementIntent(input: CreateSettlementIntentInput): Promise<SettlementIntentRecord>;
  getSettlementIntent(workspaceId: string, reference: string): Promise<SettlementIntentRecord | null>;
  markSettlementPending(input: MarkSettlementPendingInput): Promise<SettlementIntentRecord | null>;
  markSettlementReleasePending(
    input: MarkSettlementReleasePendingInput,
  ): Promise<SettlementIntentRecord | null>;
  markSettlementSettled(
    workspaceId: string,
    reference: string,
    receipt: Record<string, unknown>,
  ): Promise<SettlementIntentRecord | null>;
  markSettlementReleased(
    workspaceId: string,
    reference: string,
  ): Promise<SettlementIntentRecord | null>;
  markSettlementAttemptFailed(
    workspaceId: string,
    reference: string,
    errorMessage: string,
    now?: Date,
  ): Promise<SettlementIntentRecord | null>;
  markSettlementReconciliationRequired(
    workspaceId: string,
    reference: string,
    errorMessage: string,
  ): Promise<SettlementIntentRecord | null>;
  claimPendingSettlementIntents(
    input: ClaimSettlementIntentsInput,
  ): Promise<SettlementIntentRecord[]>;
  markStaleSettlementIntentsReconciliation(
    input: StaleSettlementIntentsInput,
  ): Promise<number>;
  recordSettlementCountReservation(
    input: RecordSettlementCountReservationInput,
  ): Promise<SettlementIntentRecord | null>;
  markSettlementCountProviderStarted(
    workspaceId: string,
    reference: string,
    now?: Date,
  ): Promise<SettlementIntentRecord | null>;
  markSettlementCountCommitPending(
    workspaceId: string,
    reference: string,
    now?: Date,
  ): Promise<SettlementIntentRecord | null>;
  markSettlementCountReleasePending(
    workspaceId: string,
    reference: string,
    reason: string,
    now?: Date,
  ): Promise<SettlementIntentRecord | null>;
  markSettlementCountCommitted(
    workspaceId: string,
    reference: string,
  ): Promise<SettlementIntentRecord | null>;
  markSettlementCountReleased(
    workspaceId: string,
    reference: string,
  ): Promise<SettlementIntentRecord | null>;
  markSettlementCountAttemptFailed(
    workspaceId: string,
    reference: string,
    errorMessage: string,
    now?: Date,
  ): Promise<SettlementIntentRecord | null>;
  markSettlementCountReconciliationRequired(
    workspaceId: string,
    reference: string,
    errorMessage: string,
  ): Promise<SettlementIntentRecord | null>;
  claimPendingCountIntents(
    input: ClaimSettlementIntentsInput,
  ): Promise<SettlementIntentRecord[]>;
  recordAudit(input: AuditEventInput): Promise<void>;
  close(): Promise<void>;
}
