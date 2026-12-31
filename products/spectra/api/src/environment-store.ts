import { createHash } from "node:crypto";
import type {
  CredentialSlot,
  EvaluationEnvironmentFilter,
  EvaluationEnvironmentRecord,
  EnvironmentLeaseRecord,
  EnvironmentQuarantineRecord,
  JsonObject,
  ProfileDeploymentRecord,
  StoredAgentConfig,
  StoredAgentProfile,
  StoredKnowledgeBase,
  ToolBinding,
  ToolKind,
  WorkspaceConnectionRecord,
} from "@kasitek/evals-contracts";
import type { StoredToolConfig } from "@kasitek/evals-core";
import type { ProfileInstallationAttemptRecord, ProfileInstallationRecord } from "./profile-installation-core.js";
import { resolveToolCatalogueSelection } from "./tool-catalogue.js";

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
const PROFILE_INSTALLATIONS = "profile_installations";
const PROFILE_INSTALLATION_ATTEMPTS = "profile_installation_attempts";
const TOOL_CONFIGS = "tool_configs";

function fingerprint(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function workflowData(record: { data: Record<string, unknown>; id: string }): Record<string, unknown> {
  return { ...record.data, id: record.data.id ?? record.id };
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((entry): entry is string => typeof entry === "string").map((entry) => entry.trim()).filter(Boolean))];
}

function parseToolBindings(value: unknown): ToolBinding[] {
  if (!Array.isArray(value)) return [];
  const bindings: ToolBinding[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    const toolConfigId = typeof entry.toolConfigId === "string" ? entry.toolConfigId.trim() : "";
    const destinationToolId = typeof entry.destinationToolId === "string" ? entry.destinationToolId.trim() : "";
    if (!toolConfigId || !destinationToolId) continue;
    bindings.push({
      toolConfigId,
      destinationToolId,
      destinationFingerprint: typeof entry.destinationFingerprint === "string" ? entry.destinationFingerprint : "",
      state: entry.state === "switched" ? "switched" : "verified",
      ...(typeof entry.previousDestinationToolId === "string" && entry.previousDestinationToolId
        ? { previousDestinationToolId: entry.previousDestinationToolId }
        : {}),
      ...(typeof entry.previousDestinationFingerprint === "string"
        ? { previousDestinationFingerprint: entry.previousDestinationFingerprint }
        : {}),
      ...(typeof entry.switchedRevision === "number" && Number.isFinite(entry.switchedRevision)
        ? { switchedRevision: entry.switchedRevision }
        : {}),
      ...(typeof entry.mappedAt === "string" && entry.mappedAt ? { mappedAt: entry.mappedAt } : {}),
    });
  }
  return bindings;
}

function parseKnowledgeBases(value: unknown): StoredKnowledgeBase[] {
  if (!Array.isArray(value)) return [];
  const bases: StoredKnowledgeBase[] = [];
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry.name !== "string" || !entry.name.trim()) continue;
    const documents = Array.isArray(entry.documents)
      ? entry.documents
          .filter(isRecord)
          .map((doc) => ({
            name: String(doc.name ?? ""),
            sha256: String(doc.sha256 ?? ""),
            sizeBytes: Number(doc.sizeBytes ?? 0),
            mimeType: String(doc.mimeType ?? "application/octet-stream"),
            artifactKey: String(doc.artifactKey ?? ""),
          }))
          .filter((doc) => doc.name && doc.sha256 && doc.artifactKey)
      : [];
    const citationMode =
      entry.citationMode === "none" || entry.citationMode === "document" || entry.citationMode === "link" || entry.citationMode === "detailed"
        ? entry.citationMode
        : undefined;
    bases.push({
      name: entry.name.trim(),
      ...(typeof entry.description === "string" && entry.description ? { description: entry.description } : {}),
      ...(citationMode ? { citationMode } : {}),
      documents,
    });
  }
  return bases;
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

  // --- tool configs (evals EvalStore.getToolConfig) ---------------------------
  async getToolConfig(id: string): Promise<StoredToolConfig | undefined> {
    const record = await this.store.getWorkflow(this.workspaceId, TOOL_CONFIGS, id);
    if (!record) return undefined;
    const data = workflowData(record);
    const kind: ToolKind = data.kind === "echo" || data.kind === "http" || data.kind === "mcp" || data.kind === "custom"
      ? data.kind
      : "custom";
    const encryptedCredentials: Record<string, string> = {};
    if (isRecord(data.encryptedCredentials)) {
      for (const [name, value] of Object.entries(data.encryptedCredentials)) {
        if (typeof value === "string" && value) encryptedCredentials[name] = value;
      }
    }
    const timestamp = String(data.updatedAt ?? data.createdAt ?? new Date().toISOString());
    return {
      id,
      name: String(data.name ?? id),
      kind,
      description: String(data.description ?? ""),
      url: String(data.url ?? ""),
      inputSchema: (isRecord(data.inputSchema) ? data.inputSchema : { type: "object", properties: {} }) as JsonObject,
      config: (isRecord(data.config) ? data.config : {}) as JsonObject,
      requiredGrants: stringList(data.requiredGrants),
      requiresApproval: data.requiresApproval === true,
      ...(typeof data.timeoutMs === "number" && Number.isFinite(data.timeoutMs) ? { timeoutMs: data.timeoutMs } : {}),
      encryptedCredentials,
      createdAt: String(data.createdAt ?? timestamp),
      updatedAt: timestamp,
    };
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
    const timestamp = String(data.publishedAt ?? data.createdAt ?? new Date().toISOString());
    const runtimeKind = String(draft.runtimeKind ?? "nexus");
    const slots = Array.isArray(draft.credentialSlots) ? draft.credentialSlots : [];
    const modelValue = draft.model;
    const model = isRecord(modelValue)
      ? {
          model: typeof modelValue.model === "string" && modelValue.model.trim() ? modelValue.model.trim() : "openrouter/free",
          ...(typeof modelValue.provider === "string" && modelValue.provider.trim() ? { provider: modelValue.provider.trim() } : {}),
        }
      : { model: typeof modelValue === "string" && modelValue.trim() ? modelValue.trim() : "openrouter/free" };
    const declaredTools = Array.isArray(draft.tools) ? draft.tools : [];
    const toolCatalogueIds = stringList(draft.toolCatalogueIds);
    const resolvedCatalogue = resolveToolCatalogueSelection(toolCatalogueIds);
    const builtinTools = [...new Set([
      ...(Array.isArray(draft.builtinTools) ? draft.builtinTools.map(String) : []),
      ...declaredTools.filter((entry): entry is string => typeof entry === "string"),
      ...resolvedCatalogue.builtinTools,
    ])];
    const objectTools = declaredTools.filter(
      (entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object" && !Array.isArray(entry),
    );
    const toolConfigIds = stringList(draft.toolConfigIds);
    const toolBindings = parseToolBindings(draft.toolBindings);
    const toolRefs = stringList(draft.toolRefs);
    const mcpConnectionConfigIds = stringList(draft.mcpConnectionConfigIds);
    const mcpCatalogueIds = [...new Set([
      ...stringList(draft.mcpCatalogueIds),
      ...resolvedCatalogue.mcpCatalogueIds,
    ])];
    const knowledgeBases = parseKnowledgeBases(draft.knowledgeBases);
    const webSearchProvider =
      draft.webSearchProvider === "tavily" || draft.webSearchProvider === "brave" || draft.webSearchProvider === "exa"
        ? draft.webSearchProvider
        : undefined;
    const citationMode =
      draft.citationMode === "none" || draft.citationMode === "document" || draft.citationMode === "link" || draft.citationMode === "detailed"
        ? draft.citationMode
        : undefined;
    const metadata = {
      ...(isRecord(draft.metadata) ? draft.metadata : {}),
      spectraRuntimeKind: runtimeKind,
      ...(resolvedCatalogue.unknownIds.length > 0
        ? { spectraUnknownToolCatalogueIds: resolvedCatalogue.unknownIds }
        : {}),
    } as JsonObject;
    const agent: StoredAgentConfig = {
      name: String(draft.name ?? profileData.name ?? profileId),
      instructions: typeof draft.instructions === "string" ? draft.instructions : "",
      model,
      ...(objectTools.length > 0 ? { tools: objectTools as JsonObject[] } : {}),
      ...(builtinTools.length > 0 ? { builtinTools } : {}),
      ...(toolConfigIds.length > 0 ? { toolConfigIds } : {}),
      ...(toolBindings.length > 0 ? { toolBindings } : {}),
      ...(webSearchProvider ? { webSearchProvider } : {}),
      ...(mcpConnectionConfigIds.length > 0 ? { mcpConnectionConfigIds } : {}),
      ...(mcpCatalogueIds.length > 0 ? { mcpCatalogueIds } : {}),
      ...(knowledgeBases.length > 0 ? { knowledgeBases } : {}),
      ...(citationMode ? { citationMode } : {}),
      ...(isRecord(draft.sessionPolicy) ? { sessionPolicy: draft.sessionPolicy as JsonObject } : {}),
      ...(isRecord(draft.limits) ? { limits: draft.limits as JsonObject } : {}),
      metadata,
    };
    const credentials: CredentialSlot[] = slots
      .filter((slot): slot is Record<string, unknown> => Boolean(slot) && typeof slot === "object" && !Array.isArray(slot))
      .map((slot) => ({
        name: String(slot.name ?? ""),
        label: String(slot.name ?? ""),
        target: String(slot.target ?? ""),
        required: slot.required === true,
      }))
      .filter((slot) => slot.name && slot.target);
    const projected: StoredAgentProfile & { runtimeKind?: string } = {
      id: profileId,
      revision: requested,
      contentHash: String(data.checksum ?? data.contentHash ?? ""),
      title: String(draft.name ?? profileData.name ?? profileId),
      ...(typeof draft.description === "string" && draft.description ? { description: draft.description } : {}),
      agent,
      ...(credentials.length > 0 ? { credentials } : {}),
      requires: { features: [], toolRefs },
      source: "manual",
      createdAt: timestamp,
      updatedAt: timestamp,
      ...(runtimeKind ? { runtimeKind } : {}),
    };
    return projected;
  }

  async saveProfileDeployment(record: ProfileDeploymentRecord): Promise<void> {
    const id = typeof record.id === "string" && record.id ? record.id : `deployment-${Date.now()}`;
    await this.store.putWorkflow(this.workspaceId, "profile_deployments", id, {
      ...record,
      id,
      workspaceId: this.workspaceId,
    });
  }

  async listProfileDeployments(filter: { profileId?: string; connectionId?: string; status?: ProfileDeploymentRecord["status"]; limit?: number } = {}): Promise<ProfileDeploymentRecord[]> {
    const records = await this.store.listWorkflow(this.workspaceId, "profile_deployments");
    let items = records.map((record) => ({ ...workflowData(record), workspaceId: this.workspaceId })) as unknown as ProfileDeploymentRecord[];
    if (filter.profileId) items = items.filter((item) => item.profileId === filter.profileId);
    if (filter.connectionId) items = items.filter((item) => item.connectionId === filter.connectionId);
    if (filter.status) items = items.filter((item) => item.status === filter.status);
    items.sort((a, b) => String(b.deployedAt ?? "").localeCompare(String(a.deployedAt ?? "")));
    return filter.limit !== undefined ? items.slice(0, filter.limit) : items;
  }

  // --- profile installations --------------------------------------------------
  async saveProfileInstallation(record: ProfileInstallationRecord): Promise<void> {
    await this.store.putWorkflow(this.workspaceId, PROFILE_INSTALLATIONS, record.id, {
      ...record,
      workspaceId: this.workspaceId,
    });
  }

  async getProfileInstallation(id: string): Promise<ProfileInstallationRecord | undefined> {
    const record = await this.store.getWorkflow(this.workspaceId, PROFILE_INSTALLATIONS, id);
    if (!record) return undefined;
    const data = workflowData(record);
    if (data.workspaceId !== this.workspaceId) return undefined;
    return { ...data, id } as unknown as ProfileInstallationRecord;
  }

  async listProfileInstallations(filter: {
    profileId?: string;
    connectionId?: string;
    destinationId?: string;
    status?: ProfileInstallationRecord["status"];
    limit?: number;
  } = {}): Promise<ProfileInstallationRecord[]> {
    const records = await this.store.listWorkflow(this.workspaceId, PROFILE_INSTALLATIONS);
    let items = records
      .map((record) => ({ ...workflowData(record), workspaceId: this.workspaceId }))
      .filter((item) => item.workspaceId === this.workspaceId) as unknown as ProfileInstallationRecord[];
    if (filter.profileId) items = items.filter((item) => item.profileId === filter.profileId);
    if (filter.connectionId) items = items.filter((item) => item.connectionId === filter.connectionId);
    if (filter.destinationId) items = items.filter((item) => item.destinationId === filter.destinationId);
    if (filter.status) items = items.filter((item) => item.status === filter.status);
    items.sort((a, b) => String(b.updatedAt ?? b.createdAt ?? "").localeCompare(String(a.updatedAt ?? a.createdAt ?? "")));
    return filter.limit !== undefined ? items.slice(0, filter.limit) : items;
  }

  async saveProfileInstallationAttempt(record: ProfileInstallationAttemptRecord): Promise<void> {
    await this.store.putWorkflow(this.workspaceId, PROFILE_INSTALLATION_ATTEMPTS, record.keyHash, {
      ...record,
      workspaceId: this.workspaceId,
    });
  }

  async getProfileInstallationAttempt(keyHash: string): Promise<ProfileInstallationAttemptRecord | undefined> {
    const record = await this.store.getWorkflow(this.workspaceId, PROFILE_INSTALLATION_ATTEMPTS, keyHash);
    if (!record) return undefined;
    const data = workflowData(record);
    if (data.workspaceId !== this.workspaceId) return undefined;
    return { ...data, keyHash } as unknown as ProfileInstallationAttemptRecord;
  }
}
