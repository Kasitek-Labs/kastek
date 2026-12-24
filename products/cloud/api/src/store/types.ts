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
  ensureDefaultWorkspace(accountId: string): Promise<CloudWorkspace>;
  listWorkspaces(accountId: string): Promise<CloudWorkspace[]>;
  getWorkspace(accountId: string, workspaceId: string): Promise<CloudWorkspace | null>;
  getWorkspaceBillingContact(workspaceId: string): Promise<WorkspaceBillingContact | null>;
  createWorkspace(accountId: string, name: string, role?: CloudWorkspaceRole): Promise<CloudWorkspace>;
  addWorkspaceMember(workspaceId: string, accountId: string, role: CloudWorkspaceRole): Promise<void>;
  removeWorkspaceMember(workspaceId: string, accountId: string): Promise<void>;
  consumeBrowserProof(hash: string, ttlSeconds: number): Promise<boolean>;
  createPendingPairing(input: PendingPairingInput): Promise<PendingPairingRecord>;
  getPendingPairing(workspaceId: string, pendingId: string): Promise<PendingPairingRecord | null>;
  consumePendingPairing(workspaceId: string, pendingId: string, accountId: string): Promise<PendingPairingRecord | null>;
  listHosts(workspaceId: string): Promise<HostRecord[]>;
  getHost(workspaceId: string, hostId: string): Promise<HostRecord | null>;
  findHostByEndpoint(workspaceId: string, ownerAccountId: string, endpointUrl: string): Promise<HostRecord | null>;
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
  recordAudit(input: AuditEventInput): Promise<void>;
  close(): Promise<void>;
}
