import { randomUUID } from "node:crypto";
import type {
  CloudAccount,
  CloudDeployment,
  CloudEntitlementSummary,
  CloudUsageSummary,
  CloudWorkspace,
  CloudWorkspaceRole,
} from "@kasitek-labs/contracts";
import { ConflictError, DuplicateResourceError, NotFoundError } from "./errors.js";
import type {
  AuditEventInput,
  ClaimHostEnrollmentInput,
  ClaimHostEnrollmentResult,
  CloudStore,
  CreateDeploymentInput,
  CreateHostInput,
  EnsureAccountInput,
  HostEnrollmentInput,
  HostEnrollmentPatch,
  HostEnrollmentRecord,
  HostEnrollmentStatus,
  HostPatch,
  HostRecord,
  LinkWorkspaceOrganizationInput,
  PendingPairingInput,
  PendingPairingRecord,
  WorkspaceBillingContact,
  WorkspaceOrganizationLink,
} from "./types.js";
import type {
  CreateInferenceGrantInput,
  InferenceAdmissionInput,
  InferenceAdmissionResult,
  InferenceFinalizationInput,
  InferenceGrantRecord,
  InferencePolicyPatch,
  InferencePolicyRecord,
  InferenceRequestRecord,
  InferenceUsageCounters,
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
  private readonly workspaceOrganizations = new Map<string, WorkspaceOrganizationLink>();
  private readonly memberships = new Map<string, CloudWorkspaceRole>();
  private readonly hosts = new Map<string, HostRecord>();
  private readonly pendingPairings = new Map<string, PendingPairingRecord>();
  private readonly hostEnrollments = new Map<string, HostEnrollmentRecord>();
  private readonly hostEnrollmentsByTokenHash = new Map<string, string>();
  private readonly selections = new Map<string, string | null>();
  private readonly deployments = new Map<string, CloudDeployment>();
  private readonly auditEvents: AuditEventInput[] = [];
  private readonly inferencePolicies = new Map<string, InferencePolicyRecord>();
  private readonly inferenceGrants = new Map<string, InferenceGrantRecord>();
  private readonly inferenceRequests = new Map<
    string,
    InferenceRequestRecord & {
      workspaceId: string;
      expiresAtMs: number;
      createdAtMs: number;
      reservedTokens: number;
      maxOutputTokens: number;
      estimatedInputTokens: number;
    }
  >();
  private readonly inferenceDaily = new Map<
    string,
    {
      requests: number;
      completed: number;
      failed: number;
      cancelled: number;
      inputTokens: number;
      outputTokens: number;
      totalTokens: number;
    }
  >();
  private readonly settlementIntents = new Map<string, SettlementIntentRecord>();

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

  async getAccountIdentity(accountId: string): Promise<{ issuer: string; subject: string } | null> {
    const account = [...this.accounts.values()].find((entry) => entry.id === accountId);
    return account ? { issuer: account.issuer, subject: account.subject } : null;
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

  async getWorkspaceName(workspaceId: string): Promise<string | null> {
    return this.workspaceRows.get(workspaceId)?.name ?? null;
  }

  async getWorkspaceBillingContact(workspaceId: string): Promise<WorkspaceBillingContact | null> {
    const workspace = this.workspaceRows.get(workspaceId);
    if (!workspace) return null;
    let ownerAccountId: string | null = null;
    for (const [key, role] of this.memberships) {
      const separator = key.indexOf(":");
      if (separator < 0) continue;
      if (key.slice(0, separator) === workspaceId && role === "owner") {
        ownerAccountId = key.slice(separator + 1);
        break;
      }
    }
    if (!ownerAccountId) {
      for (const key of this.memberships.keys()) {
        const separator = key.indexOf(":");
        if (separator >= 0 && key.slice(0, separator) === workspaceId) {
          ownerAccountId = key.slice(separator + 1);
          break;
        }
      }
    }
    ownerAccountId ??= workspace.accountId;
    const account = [...this.accounts.values()].find((entry) => entry.id === ownerAccountId);
    if (!account) return null;
    return {
      workspaceId,
      workspaceName: workspace.name,
      ownerAccountId: account.id,
      ownerIssuer: account.issuer,
      ownerSubject: account.subject,
      billingEmail: account.email,
      billingName: workspace.name || account.displayName,
    };
  }

  async getWorkspaceOrganization(workspaceId: string): Promise<WorkspaceOrganizationLink | null> {
    const link = this.workspaceOrganizations.get(workspaceId);
    return link ? { ...link } : null;
  }

  async linkWorkspaceOrganization(
    input: LinkWorkspaceOrganizationInput,
  ): Promise<{ link: WorkspaceOrganizationLink; created: boolean }> {
    const existing = this.workspaceOrganizations.get(input.workspaceId);
    if (existing) {
      if (existing.organizationId !== input.organizationId) {
        throw new ConflictError(
          "Workspace is already linked to another organization",
          "ORGANIZATION_LINK_CONFLICT",
        );
      }
      existing.organizationName = input.organizationName;
      existing.updatedAt = now();
      return { link: { ...existing }, created: false };
    }
    for (const other of this.workspaceOrganizations.values()) {
      if (
        other.workspaceId !== input.workspaceId &&
        other.organizationId === input.organizationId
      ) {
        throw new ConflictError(
          "Organization is already linked to another Nexus workspace",
          "ORGANIZATION_ALREADY_LINKED",
        );
      }
    }
    const timestamp = now();
    const link: WorkspaceOrganizationLink = {
      workspaceId: input.workspaceId,
      organizationId: input.organizationId,
      organizationName: input.organizationName,
      linkedByAccountId: input.linkedByAccountId,
      linkedAt: timestamp,
      updatedAt: timestamp,
    };
    this.workspaceOrganizations.set(input.workspaceId, link);
    return { link: { ...link }, created: true };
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

  async addWorkspaceMember(workspaceId: string, accountId: string, role: CloudWorkspaceRole): Promise<void> {
    if (!this.workspaceRows.has(workspaceId)) throw new NotFoundError(`Workspace ${workspaceId} was not found`);
    this.memberships.set(this.memberKey(workspaceId, accountId), role);
  }

  async removeWorkspaceMember(workspaceId: string, accountId: string): Promise<void> {
    this.memberships.delete(this.memberKey(workspaceId, accountId));
  }

  private readonly browserProofs = new Map<string, number>();

  async consumeBrowserProof(hash: string, ttlSeconds: number): Promise<boolean> {
    const time = Date.now();
    for (const [key, expiry] of this.browserProofs) {
      if (expiry <= time) this.browserProofs.delete(key);
    }
    if (this.browserProofs.has(hash)) return false;
    this.browserProofs.set(hash, time + ttlSeconds * 1000);
    return true;
  }

  async createPendingPairing(input: PendingPairingInput): Promise<PendingPairingRecord> {
    const record: PendingPairingRecord = { ...input, usedAt: null, createdAt: now() };
    this.pendingPairings.set(record.id, record);
    return record;
  }

  async getPendingPairing(workspaceId: string, pendingId: string): Promise<PendingPairingRecord | null> {
    const record = this.pendingPairings.get(pendingId);
    return record && record.workspaceId === workspaceId ? record : null;
  }

  async consumePendingPairing(
    workspaceId: string,
    pendingId: string,
    accountId: string,
  ): Promise<PendingPairingRecord | null> {
    const record = this.pendingPairings.get(pendingId);
    if (
      !record ||
      record.workspaceId !== workspaceId ||
      record.accountId !== accountId ||
      record.usedAt !== null ||
      new Date(record.expiresAt).getTime() <= Date.now()
    ) {
      return null;
    }
    record.usedAt = now();
    return record;
  }

  async createHostEnrollment(input: HostEnrollmentInput): Promise<HostEnrollmentRecord> {
    if (this.hostEnrollmentsByTokenHash.has(input.tokenHash)) {
      throw new DuplicateResourceError("Enrollment token already exists");
    }
    const timestamp = now();
    const record: HostEnrollmentRecord = {
      ...input,
      status: "pending",
      claimedServerId: null,
      claimedServerOrigin: null,
      claimedServerPublicJwk: null,
      claimedServerKeyThumbprint: null,
      claimedServerVersion: null,
      claimedCapabilities: [],
      pairingId: null,
      approvedPermissions: [],
      effectivePermissions: [],
      grantJti: null,
      dpopJkt: null,
      hostId: null,
      errorCode: null,
      errorMessage: null,
      claimedAt: null,
      confirmedAt: null,
      completedAt: null,
      cancelledAt: null,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    this.hostEnrollments.set(record.id, record);
    this.hostEnrollmentsByTokenHash.set(record.tokenHash, record.id);
    return { ...record };
  }

  async getHostEnrollmentById(workspaceId: string, enrollmentId: string): Promise<HostEnrollmentRecord | null> {
    const record = this.hostEnrollments.get(enrollmentId);
    return record && record.workspaceId === workspaceId && record.product === "nexus" ? { ...record } : null;
  }

  async getHostEnrollmentByTokenHash(tokenHash: string): Promise<HostEnrollmentRecord | null> {
    const id = this.hostEnrollmentsByTokenHash.get(tokenHash);
    if (!id) return null;
    const record = this.hostEnrollments.get(id);
    return record && record.product === "nexus" ? { ...record } : null;
  }

  async claimHostEnrollment(input: ClaimHostEnrollmentInput): Promise<ClaimHostEnrollmentResult> {
    const id = this.hostEnrollmentsByTokenHash.get(input.tokenHash);
    const record = id ? this.hostEnrollments.get(id) : undefined;
    if (!record || record.product !== "nexus") return { outcome: "not_found" };
    if (record.status === "cancelled") return { outcome: "cancelled", enrollment: { ...record } };
    if (record.status === "connected") return { outcome: "already_completed", enrollment: { ...record } };
    const timestamp = now();
    if (record.status === "expired" || Date.parse(record.expiresAt) <= Date.now()) {
      if (record.status === "pending" || record.status === "awaiting_confirmation") {
        record.status = "expired";
        record.updatedAt = timestamp;
      }
      return { outcome: "expired", enrollment: { ...record } };
    }
    if (record.status === "awaiting_confirmation") {
      const sameServer =
        record.claimedServerId === input.claimedServerId &&
        record.claimedServerKeyThumbprint === input.claimedServerKeyThumbprint &&
        record.claimedServerOrigin === input.claimedServerOrigin;
      return {
        outcome: sameServer ? "idempotent" : "already_claimed",
        enrollment: { ...record },
      };
    }
    if (record.status !== "pending") {
      return { outcome: "already_claimed", enrollment: { ...record } };
    }
    record.status = "awaiting_confirmation";
    record.routingMode = input.routingMode;
    record.claimedServerId = input.claimedServerId;
    record.claimedServerOrigin = input.claimedServerOrigin;
    record.claimedServerPublicJwk = input.claimedServerPublicJwk;
    record.claimedServerKeyThumbprint = input.claimedServerKeyThumbprint;
    record.claimedServerVersion = input.claimedServerVersion;
    record.claimedCapabilities = [...input.claimedCapabilities];
    record.pairingId = input.pairingId;
    record.approvedPermissions = [...input.approvedPermissions];
    record.claimedAt = timestamp;
    record.updatedAt = timestamp;
    return { outcome: "claimed", enrollment: { ...record } };
  }

  async updateHostEnrollment(
    workspaceId: string,
    enrollmentId: string,
    patch: HostEnrollmentPatch,
    expectedStatus?: HostEnrollmentStatus,
  ): Promise<HostEnrollmentRecord | null> {
    const record = this.hostEnrollments.get(enrollmentId);
    if (!record || record.workspaceId !== workspaceId || record.product !== "nexus") return null;
    if (expectedStatus !== undefined && record.status !== expectedStatus) return null;
    if (patch.status !== undefined) record.status = patch.status;
    if (patch.name !== undefined) record.name = patch.name;
    if (patch.deviceId !== undefined) record.deviceId = patch.deviceId;
    if (patch.routingMode !== undefined) record.routingMode = patch.routingMode;
    if (patch.effectivePermissions !== undefined) record.effectivePermissions = [...patch.effectivePermissions];
    if (patch.grantJti !== undefined) record.grantJti = patch.grantJti;
    if (patch.dpopJkt !== undefined) record.dpopJkt = patch.dpopJkt;
    if (patch.hostId !== undefined) record.hostId = patch.hostId;
    if (patch.errorCode !== undefined) record.errorCode = patch.errorCode;
    if (patch.errorMessage !== undefined) record.errorMessage = patch.errorMessage;
    if (patch.confirmedAt !== undefined) record.confirmedAt = patch.confirmedAt;
    if (patch.completedAt !== undefined) record.completedAt = patch.completedAt;
    if (patch.cancelledAt !== undefined) record.cancelledAt = patch.cancelledAt;
    record.updatedAt = now();
    return { ...record };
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

  private readonly hostLocks = new Map<string, Promise<void>>();

  async withWorkspaceHostLock<T>(
    workspaceId: string,
    hostId: string,
    fn: () => Promise<T>,
  ): Promise<T> {
    const key = `${workspaceId}\u0000${hostId}`;
    const previous = this.hostLocks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.then(() => current);
    this.hostLocks.set(key, tail);
    await previous;
    try {
      return await fn();
    } finally {
      release();
      if (this.hostLocks.get(key) === tail) this.hostLocks.delete(key);
    }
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
      pairingId: input.pairingId ?? null,
      pairingStatus: input.pairingStatus ?? "unpaired",
      serverId: input.serverId ?? null,
      serverOrigin: input.serverOrigin ?? null,
      serverPublicJwk: input.serverPublicJwk ?? null,
      permissionCeiling: input.permissionCeiling ?? [],
      cloudIssuer: input.cloudIssuer ?? null,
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
    if (patch.pairingId !== undefined) host.pairingId = patch.pairingId;
    if (patch.pairingStatus !== undefined) host.pairingStatus = patch.pairingStatus;
    if (patch.serverId !== undefined) host.serverId = patch.serverId;
    if (patch.serverOrigin !== undefined) host.serverOrigin = patch.serverOrigin;
    if (patch.serverPublicJwk !== undefined) host.serverPublicJwk = patch.serverPublicJwk;
    if (patch.permissionCeiling !== undefined) host.permissionCeiling = patch.permissionCeiling;
    if (patch.cloudIssuer !== undefined) host.cloudIssuer = patch.cloudIssuer;
    if (patch.endpointUrl !== undefined) host.endpointUrl = patch.endpointUrl;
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

  private inferenceDay(now: Date): string {
    return now.toISOString().slice(0, 10);
  }

  private inferenceDailyRow(scope: "workspace" | "global", scopeId: string, day: string) {
    const key = `${scope}:${scopeId}:${day}`;
    let row = this.inferenceDaily.get(key);
    if (!row) {
      row = {
        requests: 0,
        completed: 0,
        failed: 0,
        cancelled: 0,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
      };
      this.inferenceDaily.set(key, row);
    }
    return row;
  }

  private inferenceCounters(
    scope: "workspace" | "global",
    scopeId: string,
    now: Date,
  ): InferenceUsageCounters {
    const day = this.inferenceDay(now);
    const daily = this.inferenceDaily.get(`${scope}:${scopeId}:${day}`);
    const windowStartMs = Math.floor(now.getTime() / 60_000) * 60_000;
    const windowEndMs = windowStartMs + 60_000;
    let minuteRequests = 0;
    let activeConcurrent = 0;
    for (const request of this.inferenceRequests.values()) {
      if (scope === "workspace" && request.workspaceId !== scopeId) continue;
      if (request.createdAtMs >= windowStartMs && request.createdAtMs <= now.getTime()) {
        minuteRequests += 1;
      }
      if (request.status === "reserved" && request.expiresAtMs > now.getTime()) {
        activeConcurrent += 1;
      }
    }
    return {
      day,
      windowStart: new Date(windowStartMs).toISOString(),
      windowEnd: new Date(windowEndMs).toISOString(),
      dailyRequests: daily?.requests ?? 0,
      dailyTokens: daily?.totalTokens ?? 0,
      minuteRequests,
      activeConcurrent,
    };
  }

  async getInferencePolicy(workspaceId: string): Promise<InferencePolicyRecord | null> {
    return this.inferencePolicies.get(workspaceId) ?? null;
  }

  async setInferencePolicy(
    workspaceId: string,
    patch: InferencePolicyPatch,
    accountId: string | null,
  ): Promise<InferencePolicyRecord> {
    const current = this.inferencePolicies.get(workspaceId) ?? {
      workspaceId,
      enabled: true,
      overrides: {
        dailyRequestLimit: null,
        dailyTokenLimit: null,
        requestsPerMinute: null,
        maxConcurrent: null,
      },
      updatedAt: now(),
    };
    const overrides = { ...current.overrides };
    if (patch.overrides) {
      for (const key of ["dailyRequestLimit", "dailyTokenLimit", "requestsPerMinute", "maxConcurrent"] as const) {
        if (key in patch.overrides && patch.overrides[key] !== undefined) {
          overrides[key] = patch.overrides[key] ?? null;
        }
      }
    }
    const next: InferencePolicyRecord = {
      workspaceId,
      enabled: patch.enabled ?? current.enabled,
      overrides,
      updatedAt: now(),
    };
    void accountId;
    this.inferencePolicies.set(workspaceId, next);
    return next;
  }

  async listInferenceGrants(workspaceId: string): Promise<InferenceGrantRecord[]> {
    return [...this.inferenceGrants.values()]
      .filter((grant) => grant.workspaceId === workspaceId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async createInferenceGrant(input: CreateInferenceGrantInput): Promise<InferenceGrantRecord> {
    const grant: InferenceGrantRecord = {
      id: randomUUID(),
      workspaceId: input.workspaceId,
      label: input.label,
      tokenHash: input.tokenHash,
      tokenPrefix: input.tokenPrefix,
      scope: "inference:invoke",
      createdByAccountId: input.createdByAccountId,
      createdAt: now(),
      expiresAt: input.expiresAt,
      revokedAt: null,
      revokedByAccountId: null,
      lastUsedAt: null,
    };
    this.inferenceGrants.set(grant.id, grant);
    return grant;
  }

  async findInferenceGrantByTokenHash(tokenHash: string): Promise<InferenceGrantRecord | null> {
    for (const grant of this.inferenceGrants.values()) {
      if (grant.tokenHash === tokenHash) return grant;
    }
    return null;
  }

  async revokeInferenceGrant(
    workspaceId: string,
    grantId: string,
    accountId: string | null,
  ): Promise<InferenceGrantRecord | null> {
    const grant = this.inferenceGrants.get(grantId);
    if (!grant || grant.workspaceId !== workspaceId) return null;
    if (!grant.revokedAt) {
      grant.revokedAt = now();
      grant.revokedByAccountId = accountId;
    }
    return grant;
  }

  async admitInferenceRequest(input: InferenceAdmissionInput): Promise<InferenceAdmissionResult> {
    const nowMs = input.now.getTime();
    for (const request of this.inferenceRequests.values()) {
      if (request.status === "reserved" && request.expiresAtMs <= nowMs) {
        request.status = "failed";
        request.errorCode = "RESERVATION_EXPIRED";
        request.completedAt = input.now.toISOString();
        request.durationMs = Math.max(0, nowMs - request.createdAtMs);
      }
    }
    const policy = this.inferencePolicies.get(input.workspaceId);
    if (policy && !policy.enabled) {
      return {
        admitted: false,
        code: "INFERENCE_NOT_ENTITLED",
        message: "Managed inference is disabled for this workspace",
      };
    }
    const day = this.inferenceDay(input.now);
    const workspaceDaily = this.inferenceDaily.get(`workspace:${input.workspaceId}:${day}`);
    const globalDaily = this.inferenceDaily.get(`global:global:${day}`);
    const workspaceCounters = this.inferenceCounters("workspace", input.workspaceId, input.now);
    const globalCounters = this.inferenceCounters("global", "global", input.now);

    const deny = (code: InferenceAdmissionResult["code"], message: string, details: Record<string, number | string> = {}, retryAfterSeconds?: number): InferenceAdmissionResult => ({
      admitted: false,
      ...(code ? { code } : {}),
      message,
      ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
      details,
    });
    if (workspaceCounters.dailyRequests >= input.workspaceLimits.dailyRequestLimit) {
      return deny("DAILY_REQUEST_QUOTA_EXCEEDED", "Daily request allowance reached for this workspace", {
        used: workspaceCounters.dailyRequests,
        limit: input.workspaceLimits.dailyRequestLimit,
      });
    }
    if (globalCounters.dailyRequests >= input.globalLimits.dailyRequestLimit) {
      return deny("DAILY_REQUEST_QUOTA_EXCEEDED", "Platform daily request capacity reached", {
        scope: "global",
      });
    }
    const workspaceReservedTokens = [...this.inferenceRequests.values()]
      .filter(
        (request) =>
          request.workspaceId === input.workspaceId &&
          request.status === "reserved" &&
          request.expiresAtMs > nowMs,
      )
      .reduce((total, request) => total + request.reservedTokens, 0);
    const globalReservedTokens = [...this.inferenceRequests.values()]
      .filter((request) => request.status === "reserved" && request.expiresAtMs > nowMs)
      .reduce((total, request) => total + request.reservedTokens, 0);
    if ((workspaceDaily?.totalTokens ?? 0) + workspaceReservedTokens + input.reservedTokens > input.workspaceLimits.dailyTokenLimit) {
      return deny("DAILY_TOKEN_QUOTA_EXCEEDED", "Daily token allowance exceeded for this workspace", {
        used: (workspaceDaily?.totalTokens ?? 0) + workspaceReservedTokens,
        limit: input.workspaceLimits.dailyTokenLimit,
        requested: input.reservedTokens,
      });
    }
    if ((globalDaily?.totalTokens ?? 0) + globalReservedTokens + input.reservedTokens > input.globalLimits.dailyTokenLimit) {
      return deny("DAILY_TOKEN_QUOTA_EXCEEDED", "Platform daily token capacity reached", {
        scope: "global",
      });
    }
    if (workspaceCounters.minuteRequests >= input.workspaceLimits.requestsPerMinute) {
      const retryAfterSeconds = Math.max(1, Math.ceil((Date.parse(workspaceCounters.windowEnd) - nowMs) / 1000));
      return deny("RATE_LIMITED", "Request rate limit reached for this workspace", {
        used: workspaceCounters.minuteRequests,
        limit: input.workspaceLimits.requestsPerMinute,
      }, retryAfterSeconds);
    }
    if (globalCounters.minuteRequests >= input.globalLimits.requestsPerMinute) {
      const retryAfterSeconds = Math.max(1, Math.ceil((Date.parse(globalCounters.windowEnd) - nowMs) / 1000));
      return deny("RATE_LIMITED", "Platform request rate limit reached", { scope: "global" }, retryAfterSeconds);
    }
    if (workspaceCounters.activeConcurrent >= input.workspaceLimits.maxConcurrent) {
      return deny("CONCURRENCY_LIMIT", "Concurrent request limit reached for this workspace", {
        active: workspaceCounters.activeConcurrent,
        limit: input.workspaceLimits.maxConcurrent,
      }, 1);
    }
    if (globalCounters.activeConcurrent >= input.globalLimits.maxConcurrent) {
      return deny("CONCURRENCY_LIMIT", "Platform concurrency limit reached", { scope: "global" }, 1);
    }

    const createdAt = input.now.toISOString();
    const request = {
      id: input.requestId,
      workspaceId: input.workspaceId,
      grantId: input.grantId,
      status: "reserved" as const,
      requestedModel: input.requestedModel,
      actualModel: null,
      stream: input.stream,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      upstreamStatus: null,
      errorCode: null,
      durationMs: null,
      createdAt,
      completedAt: null,
      expiresAtMs: input.expiresAt.getTime(),
      createdAtMs: input.now.getTime(),
      reservedTokens: input.reservedTokens,
      maxOutputTokens: input.maxOutputTokens,
      estimatedInputTokens: input.estimatedInputTokens,
    };
    this.inferenceRequests.set(request.id, request);
    this.inferenceDailyRow("workspace", input.workspaceId, day).requests += 1;
    this.inferenceDailyRow("global", "global", day).requests += 1;
    if (input.grantId) {
      const grant = this.inferenceGrants.get(input.grantId);
      if (grant) grant.lastUsedAt = createdAt;
    }
    return { admitted: true };
  }

  async finalizeInferenceRequest(input: InferenceFinalizationInput): Promise<void> {
    const request = this.inferenceRequests.get(input.requestId);
    if (!request || request.workspaceId !== input.workspaceId) return;
    if (request.status !== "reserved") return;
    const inputTokens = Math.max(0, Math.trunc(input.inputTokens) || 0);
    const outputTokens = Math.max(0, Math.trunc(input.outputTokens) || 0);
    const totalTokens = Math.max(0, Math.trunc(input.totalTokens) || 0, inputTokens + outputTokens);
    request.status = input.status;
    request.inputTokens = inputTokens;
    request.outputTokens = outputTokens;
    request.totalTokens = totalTokens;
    request.actualModel = input.actualModel;
    request.upstreamStatus = input.upstreamStatus;
    request.errorCode = input.errorCode;
    request.durationMs = Math.max(0, Math.trunc(input.durationMs) || 0);
    request.completedAt = input.now.toISOString();
    const day = this.inferenceDay(input.now);
    for (const [scope, scopeId] of [
      ["workspace", input.workspaceId],
      ["global", "global"],
    ] as const) {
      const row = this.inferenceDailyRow(scope, scopeId, day);
      row[input.status] += 1;
      row.inputTokens += inputTokens;
      row.outputTokens += outputTokens;
      row.totalTokens += totalTokens;
    }
  }

  async inferenceUsage(workspaceId: string, nowValue: Date = new Date()): Promise<InferenceUsageSnapshot> {
    const recent = [...this.inferenceRequests.values()]
      .filter((request) => request.workspaceId === workspaceId && request.status !== "reserved")
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 10)
      .map((request) => ({
        id: request.id,
        workspaceId: request.workspaceId,
        grantId: request.grantId,
        status: request.status as "completed" | "failed" | "cancelled",
        requestedModel: request.requestedModel,
        actualModel: request.actualModel,
        stream: request.stream,
        inputTokens: request.inputTokens,
        outputTokens: request.outputTokens,
        totalTokens: request.totalTokens,
        upstreamStatus: request.upstreamStatus,
        errorCode: request.errorCode,
        durationMs: request.durationMs,
        createdAt: request.createdAt,
        completedAt: request.completedAt,
      }));
    return {
      workspace: this.inferenceCounters("workspace", workspaceId, nowValue),
      global: this.inferenceCounters("global", "global", nowValue),
      recent,
    };
  }

  private settlementIntentKey(workspaceId: string, reference: string): string {
    return `${workspaceId}\u0000${reference}`;
  }

  private cloneSettlementIntent(record: SettlementIntentRecord): SettlementIntentRecord {
    return {
      ...record,
      pricingBasis: record.pricingBasis ? structuredClone(record.pricingBasis) : null,
      usage: record.usage ? structuredClone(record.usage) : null,
      metadata: structuredClone(record.metadata),
      receipt: record.receipt ? structuredClone(record.receipt) : null,
    };
  }

  async createSettlementIntent(input: CreateSettlementIntentInput): Promise<SettlementIntentRecord> {
    const key = this.settlementIntentKey(input.workspaceId, input.reference);
    const existing = this.settlementIntents.get(key);
    if (existing) return this.cloneSettlementIntent(existing);
    const timestamp = now();
    const record: SettlementIntentRecord = {
      id: randomUUID(),
      workspaceId: input.workspaceId,
      kind: input.kind,
      reference: input.reference,
      status: "in_flight",
      reservationId: input.reservationId,
      reservedMicroUsd: input.reservedMicroUsd,
      actualMicroUsd: null,
      meterKey: null,
      pricingBasis: input.pricingBasis ? structuredClone(input.pricingBasis) : null,
      usage: null,
      metadata: structuredClone(input.metadata ?? {}),
      receipt: null,
      releaseReason: null,
      attempts: 0,
      nextAttemptAt: timestamp,
      lastError: null,
      countStatus: input.countIdempotencyKey ? "reserve_pending" : "none",
      countIdempotencyKey: input.countIdempotencyKey ?? null,
      countUsageIdempotencyKey: input.countUsageIdempotencyKey ?? null,
      countReservationId: null,
      countReleaseReason: null,
      countAttempts: 0,
      countNextAttemptAt: timestamp,
      countLastError: null,
      createdAt: timestamp,
      updatedAt: timestamp,
      settledAt: null,
      releasedAt: null,
    };
    this.settlementIntents.set(key, record);
    return this.cloneSettlementIntent(record);
  }

  async getSettlementIntent(workspaceId: string, reference: string): Promise<SettlementIntentRecord | null> {
    const record = this.settlementIntents.get(this.settlementIntentKey(workspaceId, reference));
    return record ? this.cloneSettlementIntent(record) : null;
  }

  async markSettlementPending(input: MarkSettlementPendingInput): Promise<SettlementIntentRecord | null> {
    const record = this.settlementIntents.get(this.settlementIntentKey(input.workspaceId, input.reference));
    if (!record) return null;
    if (record.status === "settled" || record.status === "released") {
      return this.cloneSettlementIntent(record);
    }
    const timestamp = (input.now ?? new Date()).toISOString();
    record.status = "settlement_pending";
    record.actualMicroUsd = input.actualMicroUsd;
    record.meterKey = input.meterKey;
    if (input.pricingBasis !== undefined) {
      record.pricingBasis = input.pricingBasis ? structuredClone(input.pricingBasis) : null;
    }
    if (input.usage !== undefined) {
      record.usage = input.usage ? structuredClone(input.usage) : null;
    }
    if (input.metadata) {
      record.metadata = { ...record.metadata, ...structuredClone(input.metadata) };
    }
    if (
      input.commitCount &&
      record.countReservationId &&
      (record.countStatus === "held" ||
        record.countStatus === "provider_active" ||
        record.countStatus === "reconciliation_required")
    ) {
      record.countStatus = "commit_pending";
      record.countNextAttemptAt = timestamp;
    }
    record.nextAttemptAt = timestamp;
    record.lastError = null;
    record.updatedAt = timestamp;
    return this.cloneSettlementIntent(record);
  }

  async markSettlementReleasePending(
    input: MarkSettlementReleasePendingInput,
  ): Promise<SettlementIntentRecord | null> {
    const record = this.settlementIntents.get(this.settlementIntentKey(input.workspaceId, input.reference));
    if (!record) return null;
    if (record.status === "settled" || record.status === "released") {
      return this.cloneSettlementIntent(record);
    }
    const timestamp = (input.now ?? new Date()).toISOString();
    record.status = "release_pending";
    record.releaseReason = input.reason;
    if (
      input.releaseCount &&
      record.countIdempotencyKey &&
      (record.countStatus === "none" ||
        record.countStatus === "reserve_pending" ||
        record.countStatus === "held" ||
        record.countStatus === "provider_active" ||
        record.countStatus === "commit_pending")
    ) {
      record.countStatus = "release_pending";
      record.countReleaseReason = input.reason;
      record.countNextAttemptAt = timestamp;
      record.countLastError = null;
    }
    record.nextAttemptAt = timestamp;
    record.lastError = null;
    record.updatedAt = timestamp;
    return this.cloneSettlementIntent(record);
  }

  async markSettlementSettled(
    workspaceId: string,
    reference: string,
    receipt: Record<string, unknown>,
  ): Promise<SettlementIntentRecord | null> {
    const record = this.settlementIntents.get(this.settlementIntentKey(workspaceId, reference));
    if (!record) return null;
    if (record.status === "released") return this.cloneSettlementIntent(record);
    const timestamp = now();
    record.status = "settled";
    record.receipt = structuredClone(receipt);
    record.settledAt = timestamp;
    record.nextAttemptAt = timestamp;
    record.lastError = null;
    record.updatedAt = timestamp;
    return this.cloneSettlementIntent(record);
  }

  async markSettlementReleased(
    workspaceId: string,
    reference: string,
  ): Promise<SettlementIntentRecord | null> {
    const record = this.settlementIntents.get(this.settlementIntentKey(workspaceId, reference));
    if (!record) return null;
    if (record.status === "settled") return this.cloneSettlementIntent(record);
    const timestamp = now();
    record.status = "released";
    record.releasedAt = timestamp;
    record.nextAttemptAt = timestamp;
    record.lastError = null;
    record.updatedAt = timestamp;
    return this.cloneSettlementIntent(record);
  }

  async markSettlementAttemptFailed(
    workspaceId: string,
    reference: string,
    errorMessage: string,
    nowValue?: Date,
  ): Promise<SettlementIntentRecord | null> {
    const record = this.settlementIntents.get(this.settlementIntentKey(workspaceId, reference));
    if (!record) return null;
    if (record.status !== "settlement_pending" && record.status !== "release_pending") {
      return this.cloneSettlementIntent(record);
    }
    const timestamp = (nowValue ?? new Date()).toISOString();
    record.attempts += 1;
    const delaySeconds = Math.min(300, 2 ** Math.min(record.attempts + 1, 8));
    record.nextAttemptAt = new Date((nowValue ?? new Date()).getTime() + delaySeconds * 1000).toISOString();
    record.lastError = errorMessage.slice(0, 500);
    record.updatedAt = timestamp;
    return this.cloneSettlementIntent(record);
  }

  async markSettlementReconciliationRequired(
    workspaceId: string,
    reference: string,
    errorMessage: string,
  ): Promise<SettlementIntentRecord | null> {
    const record = this.settlementIntents.get(this.settlementIntentKey(workspaceId, reference));
    if (!record) return null;
    const timestamp = now();
    record.status = "reconciliation_required";
    record.lastError = errorMessage.slice(0, 500);
    record.nextAttemptAt = timestamp;
    record.updatedAt = timestamp;
    return this.cloneSettlementIntent(record);
  }

  async claimPendingSettlementIntents(
    input: ClaimSettlementIntentsInput,
  ): Promise<SettlementIntentRecord[]> {
    const nowMs = input.now.getTime();
    const limit = Math.min(500, Math.max(1, Math.trunc(input.limit) || 1));
    const leaseUntil = new Date(nowMs + Math.max(1, input.leaseMs)).toISOString();
    const timestamp = input.now.toISOString();
    const candidates = [...this.settlementIntents.values()]
      .filter(
        (record) =>
          (record.status === "settlement_pending" || record.status === "release_pending") &&
          Date.parse(record.nextAttemptAt) <= nowMs,
      )
      .sort((a, b) => a.nextAttemptAt.localeCompare(b.nextAttemptAt))
      .slice(0, limit);
    for (const record of candidates) {
      record.nextAttemptAt = leaseUntil;
      record.updatedAt = timestamp;
    }
    return candidates.map((record) => this.cloneSettlementIntent(record));
  }

  async markStaleSettlementIntentsReconciliation(
    input: StaleSettlementIntentsInput,
  ): Promise<number> {
    const staleBeforeMs = input.staleBefore.getTime();
    const limit = Math.min(500, Math.max(1, Math.trunc(input.limit) || 1));
    const timestamp = input.now.toISOString();
    let marked = 0;
    let processed = 0;
    for (const record of this.settlementIntents.values()) {
      if (processed >= limit) break;
      if (record.status !== "in_flight") continue;
      if (Date.parse(record.updatedAt) > staleBeforeMs) continue;
      processed += 1;
      const preProvider =
        Boolean(record.countIdempotencyKey) &&
        (record.countStatus === "none" ||
          record.countStatus === "reserve_pending" ||
          record.countStatus === "held");
      if (preProvider) {
        record.status = "release_pending";
        record.releaseReason = "provider_not_started";
        record.lastError = null;
        record.countStatus = "release_pending";
        record.countReleaseReason = "provider_not_started";
        record.countLastError = null;
        record.countNextAttemptAt = timestamp;
        record.updatedAt = timestamp;
        record.nextAttemptAt = timestamp;
        continue;
      }
      record.status = "reconciliation_required";
      record.lastError = "provider_outcome_ambiguous";
      if (
        record.countStatus === "held" ||
        record.countStatus === "provider_active" ||
        record.countStatus === "commit_pending"
      ) {
        record.countStatus = "reconciliation_required";
        record.countLastError = "provider_outcome_ambiguous";
      }
      record.updatedAt = timestamp;
      record.nextAttemptAt = timestamp;
      marked += 1;
    }
    return marked;
  }

  async recordSettlementCountReservation(
    input: RecordSettlementCountReservationInput,
  ): Promise<SettlementIntentRecord | null> {
    const record = this.settlementIntents.get(this.settlementIntentKey(input.workspaceId, input.reference));
    if (!record) return null;
    if (
      record.countStatus !== "none" &&
      record.countStatus !== "reserve_pending" &&
      record.countStatus !== "held"
    ) {
      return this.cloneSettlementIntent(record);
    }
    const timestamp = (input.now ?? new Date()).toISOString();
    record.countStatus = "held";
    record.countReservationId = input.countReservationId;
    record.countIdempotencyKey = input.countIdempotencyKey;
    record.countUsageIdempotencyKey = input.countUsageIdempotencyKey;
    record.countNextAttemptAt = timestamp;
    record.countLastError = null;
    record.updatedAt = timestamp;
    return this.cloneSettlementIntent(record);
  }

  async markSettlementCountProviderStarted(
    workspaceId: string,
    reference: string,
    nowValue?: Date,
  ): Promise<SettlementIntentRecord | null> {
    const record = this.settlementIntents.get(this.settlementIntentKey(workspaceId, reference));
    if (!record) return null;
    if (record.countStatus !== "held") return this.cloneSettlementIntent(record);
    const timestamp = (nowValue ?? new Date()).toISOString();
    record.countStatus = "provider_active";
    record.countNextAttemptAt = timestamp;
    record.countLastError = null;
    record.updatedAt = timestamp;
    return this.cloneSettlementIntent(record);
  }

  async markSettlementCountCommitPending(
    workspaceId: string,
    reference: string,
    nowValue?: Date,
  ): Promise<SettlementIntentRecord | null> {
    const record = this.settlementIntents.get(this.settlementIntentKey(workspaceId, reference));
    if (!record) return null;
    if (
      record.countStatus !== "held" &&
      record.countStatus !== "none" &&
      record.countStatus !== "reserve_pending" &&
      record.countStatus !== "provider_active"
    ) {
      return this.cloneSettlementIntent(record);
    }
    const timestamp = (nowValue ?? new Date()).toISOString();
    record.countStatus = "commit_pending";
    record.countNextAttemptAt = timestamp;
    record.countLastError = null;
    record.updatedAt = timestamp;
    return this.cloneSettlementIntent(record);
  }

  async markSettlementCountReleasePending(
    workspaceId: string,
    reference: string,
    reason: string,
    nowValue?: Date,
  ): Promise<SettlementIntentRecord | null> {
    const record = this.settlementIntents.get(this.settlementIntentKey(workspaceId, reference));
    if (!record) return null;
    if (record.countStatus === "committed" || record.countStatus === "released") {
      return this.cloneSettlementIntent(record);
    }
    const timestamp = (nowValue ?? new Date()).toISOString();
    record.countStatus = "release_pending";
    record.countReleaseReason = reason;
    record.countNextAttemptAt = timestamp;
    record.countLastError = null;
    record.updatedAt = timestamp;
    return this.cloneSettlementIntent(record);
  }

  async markSettlementCountCommitted(
    workspaceId: string,
    reference: string,
  ): Promise<SettlementIntentRecord | null> {
    const record = this.settlementIntents.get(this.settlementIntentKey(workspaceId, reference));
    if (!record) return null;
    const timestamp = now();
    record.countStatus = "committed";
    record.countNextAttemptAt = timestamp;
    record.countLastError = null;
    record.updatedAt = timestamp;
    return this.cloneSettlementIntent(record);
  }

  async markSettlementCountReleased(
    workspaceId: string,
    reference: string,
  ): Promise<SettlementIntentRecord | null> {
    const record = this.settlementIntents.get(this.settlementIntentKey(workspaceId, reference));
    if (!record) return null;
    const timestamp = now();
    record.countStatus = "released";
    record.countNextAttemptAt = timestamp;
    record.countLastError = null;
    record.updatedAt = timestamp;
    return this.cloneSettlementIntent(record);
  }

  async markSettlementCountAttemptFailed(
    workspaceId: string,
    reference: string,
    errorMessage: string,
    nowValue?: Date,
  ): Promise<SettlementIntentRecord | null> {
    const record = this.settlementIntents.get(this.settlementIntentKey(workspaceId, reference));
    if (!record) return null;
    if (record.countStatus !== "commit_pending" && record.countStatus !== "release_pending") {
      return this.cloneSettlementIntent(record);
    }
    const timestamp = (nowValue ?? new Date()).toISOString();
    record.countAttempts += 1;
    const delaySeconds = Math.min(300, 2 ** Math.min(record.countAttempts + 1, 8));
    record.countNextAttemptAt = new Date((nowValue ?? new Date()).getTime() + delaySeconds * 1000).toISOString();
    record.countLastError = errorMessage.slice(0, 500);
    record.updatedAt = timestamp;
    return this.cloneSettlementIntent(record);
  }

  async markSettlementCountReconciliationRequired(
    workspaceId: string,
    reference: string,
    errorMessage: string,
  ): Promise<SettlementIntentRecord | null> {
    const record = this.settlementIntents.get(this.settlementIntentKey(workspaceId, reference));
    if (!record) return null;
    const timestamp = now();
    record.countStatus = "reconciliation_required";
    record.countLastError = errorMessage.slice(0, 500);
    record.countNextAttemptAt = timestamp;
    record.updatedAt = timestamp;
    return this.cloneSettlementIntent(record);
  }

  async claimPendingCountIntents(
    input: ClaimSettlementIntentsInput,
  ): Promise<SettlementIntentRecord[]> {
    const nowMs = input.now.getTime();
    const limit = Math.min(500, Math.max(1, Math.trunc(input.limit) || 1));
    const leaseUntil = new Date(nowMs + Math.max(1, input.leaseMs)).toISOString();
    const timestamp = input.now.toISOString();
    const candidates = [...this.settlementIntents.values()]
      .filter(
        (record) =>
          (record.countStatus === "commit_pending" || record.countStatus === "release_pending") &&
          Date.parse(record.countNextAttemptAt) <= nowMs,
      )
      .sort((a, b) => a.countNextAttemptAt.localeCompare(b.countNextAttemptAt))
      .slice(0, limit);
    for (const record of candidates) {
      record.countNextAttemptAt = leaseUntil;
      record.updatedAt = timestamp;
    }
    return candidates.map((record) => this.cloneSettlementIntent(record));
  }

  async close(): Promise<void> {
    return;
  }
}

export function assertWorkspaceExists(workspace: CloudWorkspace | null, workspaceId: string): CloudWorkspace {
  if (!workspace) throw new NotFoundError(`Workspace ${workspaceId} was not found`);
  return workspace;
}
