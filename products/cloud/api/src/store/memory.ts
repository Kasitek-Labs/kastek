import { randomUUID } from "node:crypto";
import type {
  CloudAccount,
  CloudDeployment,
  CloudEntitlementSummary,
  CloudUsageSummary,
  CloudWorkspace,
  CloudWorkspaceRole,
} from "@kasitek-labs/contracts";
import { DuplicateResourceError, NotFoundError } from "./errors.js";
import type {
  AuditEventInput,
  CloudStore,
  CreateDeploymentInput,
  CreateHostInput,
  EnsureAccountInput,
  HostPatch,
  HostRecord,
} from "./types.js";

interface AccountRow extends CloudAccount {
  issuer: string;
  subject: string;
}

interface WorkspaceRow extends CloudWorkspace {
  accountId: string;
}

const now = () => new Date().toISOString();

function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return `${base || "workspace"}-${randomUUID().slice(0, 8)}`;
}

export class MemoryCloudStore implements CloudStore {
  private readonly accounts = new Map<string, AccountRow>();
  private readonly workspaceRows = new Map<string, WorkspaceRow>();
  private readonly memberships = new Map<string, CloudWorkspaceRole>();
  private readonly hosts = new Map<string, HostRecord>();
  private readonly selections = new Map<string, string | null>();
  private readonly deployments = new Map<string, CloudDeployment>();
  private readonly auditEvents: AuditEventInput[] = [];

  async ensureAccount(input: EnsureAccountInput): Promise<CloudAccount> {
    const key = `${input.issuer}\u0000${input.subject}`;
    const existing = this.accounts.get(key);
    if (existing) {
      existing.email = input.email;
      existing.displayName = input.displayName;
      return this.publicAccount(existing);
    }
    const account: AccountRow = {
      id: randomUUID(),
      issuer: input.issuer,
      subject: input.subject,
      email: input.email,
      displayName: input.displayName,
      createdAt: now(),
    };
    this.accounts.set(key, account);
    return this.publicAccount(account);
  }

  private publicAccount(account: AccountRow): CloudAccount {
    return {
      id: account.id,
      email: account.email,
      displayName: account.displayName,
      createdAt: account.createdAt,
    };
  }

  private memberKey(workspaceId: string, accountId: string): string {
    return `${workspaceId}:${accountId}`;
  }

  async ensureDefaultWorkspace(accountId: string): Promise<CloudWorkspace> {
    const existing = await this.listWorkspaces(accountId);
    if (existing[0]) return existing[0];
    return this.createWorkspace(accountId, "My workspace", "owner");
  }

  async listWorkspaces(accountId: string): Promise<CloudWorkspace[]> {
    const result: CloudWorkspace[] = [];
    for (const workspace of this.workspaceRows.values()) {
      if (workspace.accountId !== accountId) continue;
      const role = this.memberships.get(this.memberKey(workspace.id, accountId));
      if (!role) continue;
      result.push(this.publicWorkspace(workspace, role));
    }
    return result.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  private publicWorkspace(workspace: WorkspaceRow, role: CloudWorkspaceRole): CloudWorkspace {
    return {
      id: workspace.id,
      name: workspace.name,
      slug: workspace.slug,
      role,
      createdAt: workspace.createdAt,
    };
  }

  async getWorkspace(accountId: string, workspaceId: string): Promise<CloudWorkspace | null> {
    const workspace = this.workspaceRows.get(workspaceId);
    if (!workspace) return null;
    const role = this.memberships.get(this.memberKey(workspaceId, accountId));
    return role ? this.publicWorkspace(workspace, role) : null;
  }

  async createWorkspace(accountId: string, name: string, role: CloudWorkspaceRole = "owner"): Promise<CloudWorkspace> {
    const workspace: WorkspaceRow = {
      id: randomUUID(),
      accountId,
      name,
      slug: slugify(name),
      role,
      createdAt: now(),
    };
    this.workspaceRows.set(workspace.id, workspace);
    this.memberships.set(this.memberKey(workspace.id, accountId), role);
    return this.publicWorkspace(workspace, role);
  }

  async listHosts(workspaceId: string): Promise<HostRecord[]> {
    return [...this.hosts.values()]
      .filter((host) => host.workspaceId === workspaceId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async getHost(workspaceId: string, hostId: string): Promise<HostRecord | null> {
    const host = this.hosts.get(hostId);
    return host && host.workspaceId === workspaceId ? host : null;
  }

  async findHostByEndpoint(workspaceId: string, ownerAccountId: string, endpointUrl: string): Promise<HostRecord | null> {
    return (
      [...this.hosts.values()].find(
        (host) =>
          host.workspaceId === workspaceId &&
          host.ownerAccountId === ownerAccountId &&
          host.endpointUrl === endpointUrl,
      ) ?? null
    );
  }

  async createHost(input: CreateHostInput): Promise<HostRecord> {
    const duplicate = [...this.hosts.values()].some(
      (host) =>
        host.workspaceId === input.workspaceId &&
        host.name.toLowerCase() === input.name.toLowerCase(),
    );
    if (duplicate) throw new DuplicateResourceError(`Host "${input.name}" already exists`);
    const timestamp = now();
    const host: HostRecord = {
      id: randomUUID(),
      workspaceId: input.workspaceId,
      name: input.name,
      kind: input.kind,
      endpointUrl: input.endpointUrl,
      routingMode: input.routingMode,
      deviceId: input.deviceId,
      ownerAccountId: input.ownerAccountId,
      credentialCiphertext: input.credentialCiphertext,
      status: input.status,
      version: input.version,
      capabilities: input.capabilities,
      serverIdentity: input.serverIdentity,
      lastCheck: input.lastCheck,
      lastCheckedAt: input.lastCheckedAt,
      hasCredential: Boolean(input.credentialCiphertext),
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    this.hosts.set(host.id, host);
    return host;
  }

  async updateHost(workspaceId: string, hostId: string, patch: HostPatch): Promise<HostRecord | null> {
    const host = await this.getHost(workspaceId, hostId);
    if (!host) return null;
    if (patch.name !== undefined) host.name = patch.name;
    if (patch.status !== undefined) host.status = patch.status;
    if (patch.version !== undefined) host.version = patch.version;
    if (patch.capabilities !== undefined) host.capabilities = patch.capabilities;
    if (patch.lastCheckedAt !== undefined) host.lastCheckedAt = patch.lastCheckedAt;
    if (patch.lastCheck !== undefined) host.lastCheck = patch.lastCheck;
    if (patch.serverIdentity !== undefined) host.serverIdentity = patch.serverIdentity;
    if (patch.credentialCiphertext !== undefined) host.credentialCiphertext = patch.credentialCiphertext;
    if (patch.deviceId !== undefined) host.deviceId = patch.deviceId;
    if (patch.ownerAccountId !== undefined) host.ownerAccountId = patch.ownerAccountId;
    if (patch.routingMode !== undefined) host.routingMode = patch.routingMode;
    host.hasCredential = Boolean(host.credentialCiphertext);
    host.updatedAt = now();
    return host;
  }

  async deleteHost(workspaceId: string, hostId: string): Promise<boolean> {
    const host = await this.getHost(workspaceId, hostId);
    if (!host) return false;
    this.hosts.delete(hostId);
    for (const [key, selected] of this.selections.entries()) {
      if (selected === hostId) this.selections.delete(key);
    }
    return true;
  }

  private selectionKey(accountId: string, workspaceId: string, deviceId: string): string {
    return `${accountId}\u0000${workspaceId}\u0000${deviceId}`;
  }

  async getHostSelection(accountId: string, workspaceId: string, deviceId: string): Promise<string | null> {
    return this.selections.get(this.selectionKey(accountId, workspaceId, deviceId)) ?? null;
  }

  async setHostSelection(accountId: string, workspaceId: string, deviceId: string, hostId: string | null): Promise<void> {
    this.selections.set(this.selectionKey(accountId, workspaceId, deviceId), hostId);
  }

  async listDeployments(workspaceId: string): Promise<CloudDeployment[]> {
    return [...this.deployments.values()]
      .filter((deployment) => deployment.workspaceId === workspaceId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async createDeployment(input: CreateDeploymentInput): Promise<CloudDeployment> {
    const duplicate = [...this.deployments.values()].some(
      (deployment) =>
        deployment.workspaceId === input.workspaceId && deployment.name.toLowerCase() === input.name.toLowerCase(),
    );
    if (duplicate) throw new DuplicateResourceError(`Deployment "${input.name}" already exists`);
    const timestamp = now();
    const deployment: CloudDeployment = {
      id: randomUUID(),
      workspaceId: input.workspaceId,
      hostId: input.hostId,
      name: input.name,
      status: input.status,
      region: input.region,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    this.deployments.set(deployment.id, deployment);
    return deployment;
  }

  async usageSummary(_workspaceId: string): Promise<CloudUsageSummary> {
    const periodEnd = new Date();
    const periodStart = new Date(Date.UTC(periodEnd.getUTCFullYear(), periodEnd.getUTCMonth(), 1));
    return {
      periodStart: periodStart.toISOString(),
      periodEnd: periodEnd.toISOString(),
      metrics: [],
    };
  }

  async entitlements(_workspaceId: string): Promise<CloudEntitlementSummary> {
    return {
      configured: false,
      planKey: null,
      planName: null,
      features: [],
      limits: {},
    };
  }

  async recordAudit(input: AuditEventInput): Promise<void> {
    this.auditEvents.push(input);
  }

  async close(): Promise<void> {
    return;
  }
}

export function assertWorkspaceExists(workspace: CloudWorkspace | null, workspaceId: string): CloudWorkspace {
  if (!workspace) throw new NotFoundError(`Workspace ${workspaceId} was not found`);
  return workspace;
}
