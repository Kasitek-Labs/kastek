import type {
  CloudAccount,
  CloudDeployment,
  CloudEntitlementSummary,
  CloudHost,
  CloudHostKind,
  CloudHostStatus,
  CloudUsageSummary,
  CloudWorkspace,
  CloudWorkspaceRole,
  CloudDeploymentStatus,
} from "@kasitek-labs/contracts";

export interface EnsureAccountInput {
  issuer: string;
  subject: string;
  email: string;
  displayName: string;
}

export interface HostPatch {
  status?: CloudHostStatus;
  version?: string | null;
  capabilities?: string[];
  lastCheckedAt?: string | null;
  credentialCiphertext?: string | null;
}

export interface CreateHostInput {
  workspaceId: string;
  name: string;
  kind: CloudHostKind;
  endpointUrl: string | null;
  credentialCiphertext: string | null;
  status: CloudHostStatus;
  version: string | null;
  capabilities: string[];
  lastCheckedAt: string | null;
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
}

export interface CloudStore {
  ensureAccount(input: EnsureAccountInput): Promise<CloudAccount>;
  ensureDefaultWorkspace(accountId: string): Promise<CloudWorkspace>;
  listWorkspaces(accountId: string): Promise<CloudWorkspace[]>;
  getWorkspace(accountId: string, workspaceId: string): Promise<CloudWorkspace | null>;
  createWorkspace(accountId: string, name: string, role?: CloudWorkspaceRole): Promise<CloudWorkspace>;
  listHosts(workspaceId: string): Promise<HostRecord[]>;
  getHost(workspaceId: string, hostId: string): Promise<HostRecord | null>;
  createHost(input: CreateHostInput): Promise<HostRecord>;
  updateHost(workspaceId: string, hostId: string, patch: HostPatch): Promise<HostRecord | null>;
  deleteHost(workspaceId: string, hostId: string): Promise<boolean>;
  listDeployments(workspaceId: string): Promise<CloudDeployment[]>;
  createDeployment(input: CreateDeploymentInput): Promise<CloudDeployment>;
  usageSummary(workspaceId: string): Promise<CloudUsageSummary>;
  entitlements(workspaceId: string): Promise<CloudEntitlementSummary>;
  recordAudit(input: AuditEventInput): Promise<void>;
  close(): Promise<void>;
}
