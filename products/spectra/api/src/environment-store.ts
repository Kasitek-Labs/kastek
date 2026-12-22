import { createHash } from "node:crypto";
import type {
  EvaluationEnvironmentFilter,
  EvaluationEnvironmentRecord,
  EnvironmentLeaseRecord,
  EnvironmentQuarantineRecord,
  StoredAgentProfile,
  WorkspaceConnectionRecord,
} from "@kasitek/evals-contracts";

interface EnvironmentLeaseFilter {
  workspaceId?: string;
  executionId?: string;
  leaseId?: string;
  jobId?: string;
  provider?: string;
  phase?: EnvironmentLeaseRecord["phase"];
  cleanupStatus?: EnvironmentLeaseRecord["cleanupStatus"];
  expiredBefore?: string;
  limit?: number;
}

interface EnvironmentQuarantineFilter {
  workspaceId?: string;
  provider?: string;
  resourceId?: string;
  status?: EnvironmentQuarantineRecord["status"];
  limit?: number;
}

interface WorkspaceConnectionFilter {
  workspaceId?: string;
  kind?: WorkspaceConnectionRecord["kind"];
  status?: WorkspaceConnectionRecord["status"];
  limit?: number;
}
import type { SpectraStore } from "./store/types.js";

const ENVIRONMENTS = "environments";
const ENVIRONMENT_REVISIONS = "environment_revisions";
const ENVIRONMENT_LEASES = "environment_leases";
const ENVIRONMENT_QUARANTINES = "environment_quarantines";

function fingerprint(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function workflowData(record: { data: Record<string, unknown>; id: string }): Record<string, unknown> {
  return { ...record.data, id: record.data.id ?? record.id };
}

/**
 * Workspace-scoped view of the canonical evals store interface backed by
 * Spectra's workflow records. Environment definitions, leases, quarantines
 * and workspace connections are reused directly from @kasitek/evals-core.
 */
export class SpectraEvalStoreView {
  constructor(
    private readonly store: SpectraStore,
    readonly workspaceId: string,
  ) {}

  // --- evaluation environments ------------------------------------------------
  async saveEvaluationEnvironment(record: EvaluationEnvironmentRecord): Promise<void> {
    const timestamp = new Date().toISOString();
    await this.store.putWorkflow(this.workspaceId, ENVIRONMENTS, record.id, { ...record });
    await this.store.putWorkflow(this.workspaceId, ENVIRONMENT_REVISIONS, `${record.id}:${record.revision}`, {
      ...record,
      environmentId: record.id,
      createdAt: record.createdAt ?? timestamp,
    });
  }

  async getEvaluationEnvironment(environmentId: string, revision?: number): Promise<EvaluationEnvironmentRecord | undefined> {
    if (revision !== undefined) {
      const record = await this.store.getWorkflow(this.workspaceId, ENVIRONMENT_REVISIONS, `${environmentId}:${revision}`);
      if (!record) return undefined;
      const data = workflowData(record);
      return { ...data, id: environmentId } as unknown as EvaluationEnvironmentRecord;
    }
    const record = await this.store.getWorkflow(this.workspaceId, ENVIRONMENTS, environmentId);
    return record ? ({ ...workflowData(record), id: environmentId } as unknown as EvaluationEnvironmentRecord) : undefined;
  }

  async listEvaluationEnvironments(filter: EvaluationEnvironmentFilter = {}): Promise<EvaluationEnvironmentRecord[]> {
    if (filter.workspaceId && filter.workspaceId !== this.workspaceId) return [];
    const records = await this.store.listWorkflow(this.workspaceId, ENVIRONMENTS);
    let items = records.map((record) => ({ ...workflowData(record), id: record.id }) as unknown as EvaluationEnvironmentRecord);
    if (filter.status) items = items.filter((item) => item.status === filter.status);
    if (!filter.includeArchived && !filter.status) items = items.filter((item) => item.status !== "archived");
    items.sort((a, b) => String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")));
    return filter.limit !== undefined ? items.slice(0, filter.limit) : items;
  }

  async listEvaluationEnvironmentRevisions(environmentId: string): Promise<EvaluationEnvironmentRecord[]> {
    const records = await this.store.listWorkflow(this.workspaceId, ENVIRONMENT_REVISIONS);
    return records
      .map((record) => workflowData(record))
      .filter((data) => data.environmentId === environmentId || data.id === environmentId)
      .map((data) => ({ ...data, id: environmentId }) as unknown as EvaluationEnvironmentRecord)
      .sort((a, b) => Number(b.revision) - Number(a.revision));
  }

  // --- workspace connections --------------------------------------------------
  private async agentConnection(id: string): Promise<WorkspaceConnectionRecord | undefined> {
    const record = await this.store.getWorkflow(this.workspaceId, "agent_connections", id);
    if (!record) return undefined;
    const data = workflowData(record);
    const baseUrl = String(data.baseUrl ?? "");
    const timestamp = String(data.updatedAt ?? data.createdAt ?? new Date().toISOString());
    const hasSecret = typeof data.encryptedApiKey === "string" && data.encryptedApiKey.length > 0;
    return {
      schemaVersion: "1.0",
      id,
      revision: 1,
      workspaceId: this.workspaceId,
      name: String(data.label ?? data.name ?? baseUrl ?? id),
      kind: "agent-server",
      service: "nexus",
      destination: baseUrl,
      authType: data.authType === "oauth" ? "oauth" : "api-key",
          status: hasSecret ? "active" : "error",
      health: { status: hasSecret ? "ok" : "error", checkedAt: timestamp, ...(hasSecret ? {} : { message: "No stored API key" }) },
      secretRef: `connection:${id}`,
      secretVersion: 1,
      hasSecret,
      owner: String(data.createdBy ?? "workspace"),
      configFingerprint: fingerprint({ baseUrl, authType: data.authType, tenantId: data.tenantId }),
      createdAt: String(data.createdAt ?? timestamp),
      updatedAt: timestamp,
      ...(typeof data.tenantId === "string" ? { tenantId: data.tenantId } : {}),
      ...(typeof data.principalId === "string" ? { accountId: data.principalId } : {}),
    } as WorkspaceConnectionRecord;
  }

  private async providerConnection(id: string): Promise<WorkspaceConnectionRecord | undefined> {
    const record = await this.store.getWorkflow(this.workspaceId, "connections", id);
    if (!record) return undefined;
    const data = workflowData(record);
    const lastTest = isRecord(data.lastTest) ? data.lastTest : undefined;
    const secretRef = typeof data.secretRef === "string" && data.secretRef ? data.secretRef : undefined;
    const hasSecret = Boolean(secretRef);
    const timestamp = String(data.updatedAt ?? data.createdAt ?? new Date().toISOString());
    const ok = lastTest?.ok === true;
    return {
      schemaVersion: "1.0",
      id,
      revision: 1,
      workspaceId: this.workspaceId,
      name: String(data.name ?? id),
      kind: "model-provider",
      service: String(data.preset ?? "openai-compatible"),
      destination: String(data.baseUrl ?? ""),
      authType: hasSecret ? "api-key" : "none",
      status: lastTest && lastTest.ok === false ? "error" : "active",
      health: lastTest ? { status: ok ? "ok" : "error", checkedAt: String(data.lastTestedAt ?? timestamp), ...(ok ? {} : { message: String(lastTest.error ?? lastTest.message ?? "Last connection test failed") }) } : { status: "unknown" },
      ...(secretRef ? { secretRef } : {}),
      secretVersion: hasSecret ? 1 : 0,
      hasSecret,
      owner: String(data.createdBy ?? "workspace"),
      configFingerprint: fingerprint({ baseUrl: data.baseUrl, preset: data.preset, model: data.model, secretRef }),
      createdAt: String(data.createdAt ?? timestamp),
      updatedAt: timestamp,
    } as WorkspaceConnectionRecord;
  }

  async getWorkspaceConnection(id: string): Promise<WorkspaceConnectionRecord | undefined> {
    return (await this.agentConnection(id)) ?? (await this.providerConnection(id));
  }

  async listWorkspaceConnections(filter: WorkspaceConnectionFilter = {}): Promise<WorkspaceConnectionRecord[]> {
    if (filter.workspaceId && filter.workspaceId !== this.workspaceId) return [];
    const ids = new Set<string>();
    for (const record of await this.store.listWorkflow(this.workspaceId, "agent_connections")) ids.add(record.id);
    for (const record of await this.store.listWorkflow(this.workspaceId, "connections")) ids.add(record.id);
    const items = (await Promise.all([...ids].map((id) => this.getWorkspaceConnection(id)))).filter(
      (item): item is WorkspaceConnectionRecord => Boolean(item),
    );
    const filtered = filter.kind ? items.filter((item) => item.kind === filter.kind) : items;
    return filter.limit !== undefined ? filtered.slice(0, filter.limit) : filtered;
  }

  // --- leases & quarantines ---------------------------------------------------
  async saveEnvironmentLease(record: EnvironmentLeaseRecord): Promise<void> {
    await this.store.putWorkflow(this.workspaceId, ENVIRONMENT_LEASES, record.id, { ...record });
  }

  async getEnvironmentLease(leaseId: string): Promise<EnvironmentLeaseRecord | undefined> {
    const record = await this.store.getWorkflow(this.workspaceId, ENVIRONMENT_LEASES, leaseId);
    return record ? ({ ...workflowData(record), id: leaseId } as unknown as EnvironmentLeaseRecord) : undefined;
  }

  async listEnvironmentLeases(filter: EnvironmentLeaseFilter = {}): Promise<EnvironmentLeaseRecord[]> {
    if (filter.workspaceId && filter.workspaceId !== this.workspaceId) return [];
    const records = await this.store.listWorkflow(this.workspaceId, ENVIRONMENT_LEASES);
    let items = records.map((record) => ({ ...workflowData(record), id: record.id }) as unknown as EnvironmentLeaseRecord);
    if (filter.executionId) items = items.filter((item) => item.executionId === filter.executionId);
    if (filter.leaseId) items = items.filter((item) => item.id === filter.leaseId);
    if (filter.jobId) items = items.filter((item) => item.jobId === filter.jobId);
    if (filter.provider) items = items.filter((item) => item.provider === filter.provider);
    if (filter.phase) items = items.filter((item) => item.phase === filter.phase);
    if (filter.cleanupStatus) items = items.filter((item) => item.cleanupStatus === filter.cleanupStatus);
    if (filter.expiredBefore) items = items.filter((item) => item.expiresAt <= filter.expiredBefore!);
    items.sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")));
    return filter.limit !== undefined ? items.slice(0, filter.limit) : items;
  }

  async saveEnvironmentQuarantine(record: EnvironmentQuarantineRecord): Promise<void> {
    await this.store.putWorkflow(this.workspaceId, ENVIRONMENT_QUARANTINES, record.id, { ...record });
  }

  async getEnvironmentQuarantine(id: string): Promise<EnvironmentQuarantineRecord | undefined> {
    const record = await this.store.getWorkflow(this.workspaceId, ENVIRONMENT_QUARANTINES, id);
    return record ? ({ ...workflowData(record), id } as unknown as EnvironmentQuarantineRecord) : undefined;
  }

  async listEnvironmentQuarantines(filter: EnvironmentQuarantineFilter = {}): Promise<EnvironmentQuarantineRecord[]> {
    if (filter.workspaceId && filter.workspaceId !== this.workspaceId) return [];
    const records = await this.store.listWorkflow(this.workspaceId, ENVIRONMENT_QUARANTINES);
    let items = records.map((record) => ({ ...workflowData(record), id: record.id }) as unknown as EnvironmentQuarantineRecord);
    if (filter.provider) items = items.filter((item) => item.provider === filter.provider);
    if (filter.resourceId) items = items.filter((item) => item.resourceId === filter.resourceId);
    if (filter.status) items = items.filter((item) => item.status === filter.status);
    items.sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")));
    return filter.limit !== undefined ? items.slice(0, filter.limit) : items;
  }

  // --- profiles (evals StoredAgentProfile projection) -------------------------
  async getAgentProfile(profileId: string, revision?: number): Promise<StoredAgentProfile | undefined> {
    const profile = await this.store.getWorkflow(this.workspaceId, "profiles", profileId);
    if (!profile) return undefined;
    const profileData = workflowData(profile);
    const latest = Number(profileData.currentRevision ?? 0);
    const requested = revision ?? latest;
    if (requested < 1) return undefined;
    const revisionRecord = await this.store.getWorkflow(this.workspaceId, "profile_revisions", `${profileId}:${requested}`);
    if (!revisionRecord) return undefined;
    const data = workflowData(revisionRecord);
    const draft = isRecord(data.draft) ? data.draft : {};
    return {
      id: profileId,
      revision: requested,
      contentHash: String(data.checksum ?? ""),
      ...draft,
      name: String(draft.name ?? profileData.name ?? profileId),
      ...(data.createdAt ? { createdAt: String(data.createdAt) } : {}),
    } as unknown as StoredAgentProfile;
  }
}
