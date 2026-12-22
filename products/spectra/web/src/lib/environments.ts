import type {
  EnvironmentLeaseRecord,
  EnvironmentQuarantineRecord,
  EvaluationEnvironmentDefinition,
  EvaluationEnvironmentLifecycle,
  EvaluationEnvironmentPreview,
  EvaluationEnvironmentRecord,
  EvaluationEnvironmentStatus,
  JsonObject,
} from "./types";

function rec(value: unknown): JsonObject {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as JsonObject) : {};
}

function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value) : fallback;
}

function num(value: unknown, fallback = 0): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function bool(value: unknown): boolean {
  return value === true;
}

function strList(value: unknown): string[] {
  return arr(value).map(String).filter(Boolean);
}

const LIFECYCLES: EvaluationEnvironmentLifecycle[] = ["connected", "ephemeral", "persistent"];
const STATUSES: EvaluationEnvironmentStatus[] = ["draft", "published", "archived"];

function normalizeDefinition(raw: JsonObject, id: string, workspaceId: string): EvaluationEnvironmentDefinition {
  const adapter = rec(raw.adapter);
  const reset = rec(raw.reset);
  const lifecycle = LIFECYCLES.includes(raw.lifecycle as EvaluationEnvironmentLifecycle)
    ? (raw.lifecycle as EvaluationEnvironmentLifecycle)
    : "ephemeral";
  return {
    schemaVersion: "1.0",
    id: str(raw.id, id),
    name: str(raw.name, id),
    ...(typeof raw.description === "string" ? { description: raw.description } : {}),
    workspaceId: str(raw.workspaceId, workspaceId),
    lifecycle,
    adapter: {
      id: str(adapter.id, "nexus-agent-server"),
      ...(Array.isArray(adapter.capabilities) ? { capabilities: strList(adapter.capabilities) } : {}),
    },
    ...(str(raw.runtimeRef) ? { runtimeRef: str(raw.runtimeRef) } : {}),
    ...(str(raw.runtimeDigest) ? { runtimeDigest: str(raw.runtimeDigest) } : {}),
    ...(str(raw.connectionRef) ? { connectionRef: str(raw.connectionRef) } : {}),
    ...(raw.testOnly === true ? { testOnly: true } : {}),
    ...(str(reset.mode) ? { reset: { mode: reset.mode as "none" | "fresh" | "verified-reset" } } : {}),
    ...(raw.policy && typeof raw.policy === "object" ? { policy: rec(raw.policy) } : {}),
    ...(raw.resourceLimits && typeof raw.resourceLimits === "object" ? { resourceLimits: rec(raw.resourceLimits) } : {}),
    ...(raw.retention && typeof raw.retention === "object" ? { retention: rec(raw.retention) } : {}),
    ...(Array.isArray(raw.tags) ? { tags: strList(raw.tags) } : {}),
    ...(raw.metadata && typeof raw.metadata === "object" ? { metadata: rec(raw.metadata) } : {}),
    raw,
  };
}

export function normalizeEnvironmentRecord(rawInput: unknown, fallbackWorkspaceId = ""): EvaluationEnvironmentRecord {
  const raw = rec(rawInput);
  const id = str(raw.id);
  const definitionRaw = rec(raw.definition ?? raw);
  const definition = normalizeDefinition(definitionRaw, id, str(raw.workspaceId, fallbackWorkspaceId));
  const revision = num(raw.revision, 1);
  const status = STATUSES.includes(raw.status as EvaluationEnvironmentStatus)
    ? (raw.status as EvaluationEnvironmentStatus)
    : "published";
  return {
    id,
    name: str(raw.name, definition.name || id),
    revision,
    status,
    workspaceId: str(raw.workspaceId, definition.workspaceId || fallbackWorkspaceId),
    contentHash: str(raw.contentHash),
    definition,
    lifecycle: definition.lifecycle,
    adapterId: definition.adapter.id,
    ...(definition.description ? { description: definition.description } : {}),
    ...(definition.runtimeRef ? { runtimeRef: definition.runtimeRef } : {}),
    ...(definition.runtimeDigest ? { runtimeDigest: definition.runtimeDigest } : {}),
    ...(definition.connectionRef ? { connectionRef: definition.connectionRef } : {}),
    ...(typeof raw.note === "string" ? { note: raw.note } : {}),
    createdAt: str(raw.createdAt),
    updatedAt: str(raw.updatedAt ?? raw.createdAt),
    raw,
  };
}

export function normalizeEnvironmentPreview(rawInput: unknown, environmentId: string, fallbackWorkspaceId = ""): EvaluationEnvironmentPreview {
  const raw = rec(rawInput);
  const source = rec(raw.preview ?? raw);
  const record = source.environment ? normalizeEnvironmentRecord(source.environment, fallbackWorkspaceId) : null;
  const runnerRaw = rec(source.runner);
  const revisions = arr(source.revisions)
    .map((entry) => (typeof entry === "object" && entry ? num(rec(entry).revision) : num(entry)))
    .filter((value) => value > 0);
  const blockers = strList(source.blockers);
  return {
    ok: typeof source.ok === "boolean" ? source.ok : blockers.length === 0,
    environmentId: record?.id || environmentId,
    ...(record ? { name: record.name, revision: record.revision, lifecycle: record.lifecycle, status: record.status } : {}),
    runner: runnerRaw.runnerId ? { runnerId: str(runnerRaw.runnerId), placement: str(runnerRaw.placement, "local") } : null,
    provisioning: false,
    blockers,
    warnings: strList(source.warnings),
    capabilities: arr(source.capabilities).map((entry) => rec(entry)),
    ...(Object.keys(rec(source.binding)).length > 0 ? { binding: rec(source.binding) } : {}),
    revisions,
    raw: source,
  };
}

export function normalizeEnvironmentLease(rawInput: unknown): EnvironmentLeaseRecord {
  const raw = rec(rawInput);
  const endpoint = rec(raw.endpoint);
  return {
    id: str(raw.id),
    workspaceId: str(raw.workspaceId),
    environmentId: str(raw.environmentId),
    environmentRevision: num(raw.environmentRevision, 1),
    ...(str(raw.lifecycle) ? { lifecycle: str(raw.lifecycle) } : {}),
    executionId: str(raw.executionId),
    jobId: str(raw.jobId),
    arm: str(raw.arm, "single"),
    attempt: num(raw.attempt, 1),
    phase: str(raw.phase, "reserved"),
    provider: str(raw.provider),
    scopeId: str(raw.scopeId),
    cleanupStatus: str(raw.cleanupStatus, "pending"),
    ...(str(raw.resetStatus) ? { resetStatus: str(raw.resetStatus) } : {}),
    ...(str(raw.error) ? { error: str(raw.error) } : {}),
    ...(Object.keys(endpoint).length > 0
      ? {
          endpoint: {
            ...(str(endpoint.baseUrl) ? { baseUrl: str(endpoint.baseUrl) } : {}),
            ...(typeof endpoint.hostPort === "number" ? { hostPort: endpoint.hostPort } : {}),
            ...(str(endpoint.workdir) ? { workdir: str(endpoint.workdir) } : {}),
          },
        }
      : {}),
    resources: arr(raw.resources).map((entry) => rec(entry)),
    acquiredAt: str(raw.acquiredAt),
    expiresAt: str(raw.expiresAt),
    updatedAt: str(raw.updatedAt ?? raw.acquiredAt),
    raw,
  };
}

export function normalizeEnvironmentQuarantine(rawInput: unknown): EnvironmentQuarantineRecord {
  const raw = rec(rawInput);
  return {
    id: str(raw.id),
    workspaceId: str(raw.workspaceId),
    provider: str(raw.provider),
    resourceId: str(raw.resourceId),
    ...(str(raw.scopeId) ? { scopeId: str(raw.scopeId) } : {}),
    ...(str(raw.leaseId) ? { leaseId: str(raw.leaseId) } : {}),
    reason: str(raw.reason),
    status: raw.status === "released" ? "released" : "active",
    cleanupVerified: bool(raw.cleanupVerified),
    createdAt: str(raw.createdAt),
    updatedAt: str(raw.updatedAt ?? raw.createdAt),
    ...(str(raw.releasedAt) ? { releasedAt: str(raw.releasedAt) } : {}),
    raw,
  };
}

export interface EnvironmentDraftFields {
  id?: string;
  name: string;
  description?: string;
  lifecycle: EvaluationEnvironmentLifecycle;
  adapterId: string;
  connectionRef?: string;
  runtimeRef?: string;
  runtimeDigest?: string;
  resetMode?: "none" | "fresh" | "verified-reset";
  retentionMode?: "destroy-on-completion" | "destroy-after-ttl" | "retain-on-failure";
  retentionTtlSeconds?: number;
  testOnly?: boolean;
  cpu?: number;
  memoryMb?: number;
  timeoutSeconds?: number;
  maxCostUsd?: number;
  tags?: string[];
}

/** Client-side mirror of the portable definition requirements; the API remains authoritative. */
export function validateEnvironmentDraft(draft: EnvironmentDraftFields): string[] {
  const issues: string[] = [];
  if (!draft.name.trim()) issues.push("Name is required");
  if (draft.id !== undefined && draft.id.trim() && !/^[a-z0-9][a-z0-9._-]{0,119}$/.test(draft.id.trim())) {
    issues.push("ID must start with a lowercase letter or digit and contain only lowercase letters, digits, dot, underscore or dash");
  }
  if (!draft.adapterId.trim()) issues.push("Adapter is required");
  if (draft.lifecycle === "connected") {
    if (!draft.connectionRef?.trim()) issues.push("Connected environments require a workspace connection reference");
    if (draft.runtimeRef?.trim() || draft.runtimeDigest?.trim()) issues.push("Connected environments cannot declare runtime provisioning fields");
  } else if (draft.lifecycle === "ephemeral") {
    if (!draft.runtimeRef?.trim()) issues.push("Ephemeral environments require an approved runtime reference");
    if (!draft.runtimeDigest?.trim()) issues.push("Ephemeral environments require an immutable sha256 runtime digest");
    else if (!/^sha256:[a-f0-9]{8,64}$/i.test(draft.runtimeDigest.trim())) issues.push("Runtime digest must be an immutable sha256:<hex> digest");
    if (draft.resetMode === "verified-reset") issues.push("Ephemeral environments cannot use verified-reset reuse");
  } else {
    if (!draft.testOnly) issues.push("Persistent environments require explicit testOnly registration");
    if (draft.resetMode !== "verified-reset") issues.push("Persistent environments require verified-reset");
    if (!draft.runtimeRef?.trim() && !draft.connectionRef?.trim()) issues.push("Persistent environments require a runtime reference or connection reference");
  }
  return issues;
}

export function environmentPayloadFromDraft(draft: EnvironmentDraftFields): JsonObject {
  const resourceLimits: JsonObject = {
    ...(draft.cpu !== undefined && Number.isFinite(draft.cpu) ? { cpu: draft.cpu } : {}),
    ...(draft.memoryMb !== undefined && Number.isFinite(draft.memoryMb) ? { memoryMb: draft.memoryMb } : {}),
    ...(draft.timeoutSeconds !== undefined && Number.isFinite(draft.timeoutSeconds) ? { timeoutSeconds: draft.timeoutSeconds } : {}),
    ...(draft.maxCostUsd !== undefined && Number.isFinite(draft.maxCostUsd) ? { maxCostUsd: draft.maxCostUsd } : {}),
  };
  const payload: JsonObject = {
    schemaVersion: "1.0",
    name: draft.name.trim(),
    ...(draft.description?.trim() ? { description: draft.description.trim() } : {}),
    lifecycle: draft.lifecycle,
    adapter: { id: draft.adapterId.trim() },
    ...(draft.connectionRef?.trim() ? { connectionRef: draft.connectionRef.trim() } : {}),
    ...(draft.lifecycle !== "connected" && draft.runtimeRef?.trim() ? { runtimeRef: draft.runtimeRef.trim() } : {}),
    ...(draft.lifecycle !== "connected" && draft.runtimeDigest?.trim() ? { runtimeDigest: draft.runtimeDigest.trim() } : {}),
    ...(draft.lifecycle === "persistent" && draft.testOnly ? { testOnly: true } : {}),
    ...(draft.lifecycle !== "connected" && draft.resetMode ? { reset: { mode: draft.resetMode } } : {}),
    ...(draft.lifecycle !== "connected" && draft.retentionMode
      ? {
          retention: {
            mode: draft.retentionMode,
            ...(draft.retentionMode === "destroy-after-ttl" && draft.retentionTtlSeconds
              ? { ttlSeconds: draft.retentionTtlSeconds }
              : {}),
          },
        }
      : {}),
    ...(Object.keys(resourceLimits).length > 0 ? { resourceLimits } : {}),
    ...(draft.tags?.length ? { tags: draft.tags } : {}),
  };
  return payload;
}

export function environmentDraftFromRecord(record: EvaluationEnvironmentRecord): EnvironmentDraftFields {
  const def = record.definition;
  const limits = rec(def.resourceLimits);
  const retention = rec(def.retention);
  return {
    id: record.id,
    name: record.name,
    description: record.description ?? "",
    lifecycle: record.lifecycle,
    adapterId: record.adapterId,
    connectionRef: record.connectionRef ?? "",
    runtimeRef: record.runtimeRef ?? "",
    runtimeDigest: record.runtimeDigest ?? "",
    resetMode: def.reset?.mode ?? (record.lifecycle === "connected" ? "none" : record.lifecycle === "persistent" ? "verified-reset" : "fresh"),
    retentionMode: (retention.mode as EnvironmentDraftFields["retentionMode"]) ?? (record.lifecycle === "connected" ? undefined : "destroy-on-completion"),
    ...(typeof retention.ttlSeconds === "number" ? { retentionTtlSeconds: retention.ttlSeconds } : {}),
    testOnly: def.testOnly === true,
    ...(typeof limits.cpu === "number" ? { cpu: limits.cpu } : {}),
    ...(typeof limits.memoryMb === "number" ? { memoryMb: limits.memoryMb } : {}),
    ...(typeof limits.timeoutSeconds === "number" ? { timeoutSeconds: limits.timeoutSeconds } : {}),
    ...(typeof limits.maxCostUsd === "number" ? { maxCostUsd: limits.maxCostUsd } : {}),
    tags: def.tags ?? [],
  };
}
