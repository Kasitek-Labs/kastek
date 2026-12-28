import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { AgentServerClient, type ArtifactStore } from "@kasitek/evals-core";
import type { ProfileDeploymentRecord } from "@kasitek/evals-contracts";
import { badRequest, conflict, notFound, SpectraError } from "../errors.js";
import { SpectraEvalStoreView } from "../environment-store.js";
import {
  ProfileInstallationError,
  applyProfileInstallationRebind,
  applyProfileInstallationUpgrade,
  getProfileInstallation,
  installProfile,
  listProfileInstallations,
  preflightProfileInstallation,
  previewProfileInstallationRebind,
  previewProfileInstallationUpgrade,
  resolveInstallationDestination,
  type InstallationChangeOptions,
  type InstallationDestination,
  type InstallationPermission,
  type InstallationPermissionChange,
  type InstallationRequirement,
  type InstallationRequirementAction,
  type InstallationRequirementOption,
  type PreflightProfileInstallationResult,
  type ProfileInstallationRecord,
} from "../profile-installation-core.js";
import {
  resolveAgentConnectionCredentials,
  startAgentConnectionMcpOAuth,
} from "./connections.js";
import {
  type WorkflowDeps,
  bodyOf,
  getParams,
  getQuery,
  workspaceParam,
} from "./util.js";

const REQUEST_COLLECTION = "profile_installation_requests";

type JsonRecord = Record<string, unknown>;

/* --------------------------------------------------------------- validation */

function positiveRevision(value: unknown, field = "revision"): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 1_000_000) {
    throw badRequest(`${field} must be a positive integer`);
  }
  return value;
}

function parseRevisionParam(value: unknown): number {
  const text = typeof value === "string" ? value.trim() : "";
  if (!/^[1-9][0-9]{0,6}$/.test(text)) throw badRequest("revision must be a positive integer");
  return positiveRevision(Number(text));
}

function optionalRevision(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  return positiveRevision(value);
}

function parseSelections(value: unknown): Record<string, string> | undefined {
  if (value === undefined || value === null) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw badRequest("selections must be an object mapping requirement IDs to destination tool IDs");
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > 256) throw badRequest("selections has too many entries");
  const out: Record<string, string> = {};
  for (const [requirementId, rawToolId] of entries) {
    const key = requirementId.trim();
    if (!key || key.length > 300) throw badRequest("selections contains an invalid requirement ID");
    if (typeof rawToolId !== "string" || !rawToolId.trim() || rawToolId.trim().length > 512) {
      throw badRequest(`selections.${key} must be a destination tool ID string`);
    }
    out[key] = rawToolId.trim();
  }
  return out;
}

function parseStringList(value: unknown, field: string, maxEntries = 256, maxLength = 512): string[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) throw badRequest(`${field} must be an array of strings`);
  if (value.length > maxEntries) throw badRequest(`${field} has too many entries`);
  const out: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string" || !entry.trim() || entry.trim().length > maxLength) {
      throw badRequest(`${field} must contain non-empty strings`);
    }
    if (!out.includes(entry.trim())) out.push(entry.trim());
  }
  return out;
}

/** Accept both bare toolConfigIds and the prefixed requirement IDs used by previews. */
function normalizeSkippedToolConfigs(value: unknown): string[] | undefined {
  const parsed = parseStringList(value, "skippedToolConfigIds", 128, 300);
  if (!parsed) return undefined;
  return [...new Set(parsed.map((entry) => entry.startsWith("toolConfig:") ? entry.slice("toolConfig:".length) : entry))];
}

function idempotencyKeyOf(request: FastifyRequest, body: JsonRecord): string {
  const fromBody = typeof body.idempotencyKey === "string" ? body.idempotencyKey.trim() : "";
  const rawHeader = request.headers["idempotency-key"];
  const fromHeader = typeof rawHeader === "string" ? rawHeader.trim() : Array.isArray(rawHeader) ? String(rawHeader[0] ?? "").trim() : "";
  const key = fromBody || fromHeader;
  if (!key) throw badRequest("idempotencyKey is required for installation mutations", "IDEMPOTENCY_KEY_REQUIRED");
  if (key.length > 120) throw badRequest("idempotencyKey is too long");
  return key;
}

function parseLimit(value: unknown): number {
  if (typeof value !== "string" || !/^[0-9]+$/.test(value.trim())) return 100;
  return Math.min(Math.max(parseInt(value, 10) || 100, 1), 200);
}

function param(request: FastifyRequest, key: string): string {
  const value = getParams(request)[key];
  return typeof value === "string" ? value.trim() : "";
}

function requiredParam(request: FastifyRequest, key: string, what: string): string {
  const value = param(request, key);
  if (!value || value.length > 200) throw badRequest(`${what} is required`);
  return value;
}

function safeHttpUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const trimmed = value.trim();
  try {
    const url = new URL(trimmed);
    if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) return undefined;
    return trimmed;
  } catch {
    return undefined;
  }
}

/* --------------------------------------------------------------- sanitizers */

function publicCapabilities(raw: InstallationDestination["capabilities"] | undefined): JsonRecord {
  return {
    upgrade: raw?.upgrade === true,
    rebind: raw?.rebind === true,
    uninstall: false,
    manageOnServer: raw?.manageOnServer === true,
  };
}

function publicDestinationStatus(status: string): string {
  if (status === "ready") return "ready";
  if (status === "needs_setup") return "connect";
  if (status === "unauthorized") return "insufficient_permission";
  if (status === "unavailable") return "reconnect";
  if (status === "connected" || status === "ok") return "ready";
  if (status === "needs_auth" || status === "authorization_required" || status === "setup_required") return "connect";
  if (status === "needs_reconnect" || status === "expired" || status === "revoked" || status === "stale") return "reconnect";
  if (status === "permission_denied" || status === "forbidden") return "insufficient_permission";
  if (status === "not_supported") return "unsupported";
  return ["choose_account", "connect", "reconnect", "insufficient_permission", "unsupported", "unknown"].includes(status)
    ? status
    : "unknown";
}

function publicDestination(destination: InstallationDestination): JsonRecord {
  const health = destination.health;
  return {
    connectionId: destination.connectionId,
    label: destination.label,
    ...(safeHttpUrl(destination.baseUrl) ? { baseUrl: destination.baseUrl } : {}),
    ...(destination.tenantId ? { tenantId: destination.tenantId } : {}),
    ...(destination.principalId ? { principalId: destination.principalId } : {}),
    ...(destination.role ? { role: destination.role } : {}),
    ...(destination.serverVersion ? { serverVersion: destination.serverVersion } : {}),
    status: publicDestinationStatus(destination.status),
    ...(health
      ? {
          health: {
            ok: health.status === "ok",
            ...(health.checkedAt ? { checkedAt: health.checkedAt } : {}),
            ...(health.message ? { message: health.message } : {}),
          },
        }
      : {}),
    capabilities: publicCapabilities(destination.capabilities),
  };
}

function publicAction(action: InstallationRequirementAction | undefined): JsonRecord | undefined {
  if (!action) return undefined;
  const known = new Set(["connect", "reconnect", "choose_account", "manual_setup"]);
  const kind = action.kind === "manage_on_server" || action.kind === "configure_credentials"
    ? "manual_setup"
    : known.has(action.kind)
      ? action.kind
      : "manual_setup";
  const url = safeHttpUrl(action.url);
  const out: JsonRecord = { kind };
  if (action.label) out.label = action.label;
  if (url) out.url = url;
  if (action.mcpConnectionId) out.mcpConnectionId = action.mcpConnectionId;
  if (action.note) out.note = action.note;
  return out;
}

function publicOption(option: InstallationRequirementOption): JsonRecord {
  return {
    destinationToolId: option.destinationToolId,
    label: option.label || option.destinationToolId,
    ...(option.accountId ? { accountId: option.accountId } : {}),
    ...(option.accountLabel ? { accountLabel: option.accountLabel } : {}),
    ...(option.status ? { status: publicDestinationStatus(option.status) } : {}),
    ...(option.kind ? { kind: option.kind } : {}),
    ...(option.risk ? { risk: option.risk } : {}),
    ...(option.reason ? { reason: option.reason } : {}),
  };
}

function publicRequirement(requirement: InstallationRequirement): JsonRecord {
  return {
    requirementId: requirement.requirementId,
    kind: requirement.kind,
    label: requirement.label,
    ...(requirement.toolName ? { toolName: requirement.toolName } : {}),
    required: requirement.required === true,
    status: requirement.status === "skipped" ? "skipped" : publicDestinationStatus(requirement.status),
    ...(requirement.selected
      ? {
          selected: {
            destinationToolId: requirement.selected.destinationToolId,
            ...(requirement.selected.label ? { label: requirement.selected.label } : {}),
            ...(requirement.selected.accountId ? { accountId: requirement.selected.accountId } : {}),
            ...(requirement.selected.accountLabel ? { accountLabel: requirement.selected.accountLabel } : {}),
          },
        }
      : {}),
    ...(requirement.skipped === true ? { skipped: true } : {}),
    options: requirement.options.map(publicOption),
    ...(publicAction(requirement.action) ? { action: publicAction(requirement.action) } : {}),
    ...(requirement.detail ? { detail: requirement.detail } : {}),
  };
}

function publicPermission(permission: InstallationPermission): JsonRecord {
  return {
    id: permission.id,
    requirementId: permission.requirementId,
    kind: permission.kind,
    label: permission.label,
    ...(permission.accountLabel ? { accountLabel: permission.accountLabel } : {}),
    ...(permission.destinationToolId ? { destinationToolId: permission.destinationToolId } : {}),
    ...(permission.requiredGrants?.length ? { requiredGrants: permission.requiredGrants } : {}),
    ...(permission.requiresApproval ? { requiresApproval: true } : {}),
  };
}

function publicPermissionEndpoint(permission: InstallationPermission | undefined): JsonRecord | undefined {
  if (!permission) return undefined;
  return {
    requirementId: permission.requirementId,
    label: permission.label,
    ...(permission.accountLabel ? { accountLabel: permission.accountLabel } : {}),
    ...(permission.destinationToolId ? { destinationToolId: permission.destinationToolId } : {}),
  };
}

function publicPermissionChange(change: InstallationPermissionChange): JsonRecord {
  const from = publicPermissionEndpoint(change.previous);
  const to = publicPermissionEndpoint(change.next);
  return {
    requirementId: change.requirementId,
    label: change.label,
    change: change.change,
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  };
}

function publicSkipped(ids: string[] | undefined): string[] {
  return [...new Set((ids ?? []).map((id) => id.startsWith("toolConfig:") ? id : `toolConfig:${id}`))];
}

function publicPreview(
  preflight: PreflightProfileInstallationResult,
  extras: {
    installationId?: string;
    change?: "upgrade" | "rebind";
    addedPermissions?: InstallationPermission[];
    permissionChanges?: InstallationPermissionChange[];
    requiresApproval?: boolean;
  } = {},
): JsonRecord {
  return {
    ok: preflight.ok,
    profileId: preflight.profileId,
    revision: preflight.revision,
    contentHash: preflight.contentHash,
    connectionId: preflight.connectionId,
    ...(preflight.destinationId ? { destinationId: preflight.destinationId } : {}),
    destination: publicDestination(preflight.destination),
    requirements: preflight.requirements.map(publicRequirement),
    blockers: preflight.blockers,
    warnings: preflight.warnings,
    checks: preflight.checks.map((check) => ({ name: check.name, ok: check.ok, detail: check.detail })),
    skippedToolConfigIds: publicSkipped(preflight.skippedToolConfigIds),
    provisioning: false,
    ...(extras.installationId ? { installationId: extras.installationId } : {}),
    ...(extras.change ? { change: extras.change } : {}),
    ...(extras.addedPermissions ? { addedPermissions: extras.addedPermissions.map(publicPermission) } : {}),
    ...(extras.permissionChanges ? { permissionChanges: extras.permissionChanges.map(publicPermissionChange) } : {}),
    ...(extras.requiresApproval !== undefined ? { requiresApproval: extras.requiresApproval } : {}),
  };
}

function publicDeployment(record: ProfileDeploymentRecord): JsonRecord {
  return {
    id: record.id,
    profileId: record.profileId,
    revision: record.revision,
    contentHash: record.contentHash,
    connectionId: record.connectionId,
    agentId: record.agentId,
    ...(record.versionId ? { versionId: record.versionId } : {}),
    ...(record.version !== undefined ? { version: record.version } : {}),
    ...(record.deploymentId ? { deploymentId: record.deploymentId } : {}),
    ...(record.knowledgeBaseIds?.length ? { knowledgeBaseIds: record.knowledgeBaseIds } : {}),
    status: record.status,
    deployedAt: record.deployedAt,
  };
}

function publicInstallation(record: ProfileInstallationRecord): JsonRecord {
  const permissionByRequirement = new Map((record.permissions ?? []).map((permission) => [permission.requirementId, permission]));
  return {
    id: record.id,
    workspaceId: record.workspaceId,
    profileId: record.profileId,
    profileRevision: record.profileRevision,
    contentHash: record.contentHash,
    connectionId: record.connectionId,
    destinationId: record.destinationId,
    tenantId: record.tenantId,
    ...(record.principalId ? { principalId: record.principalId } : {}),
    ...(record.role ? { role: record.role } : {}),
    ...(record.serverVersion ? { serverVersion: record.serverVersion } : {}),
    baseUrl: record.baseUrl,
    destinationLabel: record.destinationLabel,
    agentId: record.agentId,
    ...(record.versionId ? { versionId: record.versionId } : {}),
    ...(record.version !== undefined ? { version: record.version } : {}),
    ...(record.deploymentId ? { deploymentId: record.deploymentId } : {}),
    status: record.status,
    bindings: (record.bindings ?? []).map((binding) => {
      const requirementId = `toolConfig:${binding.toolConfigId}`;
      const permission = permissionByRequirement.get(requirementId);
      return {
        requirementId,
        toolConfigId: binding.toolConfigId,
        destinationToolId: binding.destinationToolId,
        ...(permission?.label ? { label: permission.label } : {}),
      };
    }),
    skippedToolConfigIds: publicSkipped(record.skippedToolConfigIds),
    selectedToolIds: record.selectedToolIds ?? [],
    permissions: (record.permissions ?? []).map(publicPermission),
    capabilities: publicCapabilities(record.capabilities),
    references: {
      profileId: record.references?.profileId ?? record.profileId,
      profileRevision: record.references?.profileRevision ?? record.profileRevision,
      connectionId: record.references?.connectionId ?? record.connectionId,
      destinationId: record.references?.destinationId ?? record.destinationId,
      tenantId: record.references?.tenantId ?? record.tenantId,
      agentId: record.references?.agentId ?? record.agentId,
      agentName: record.references?.agentName ?? record.deployedAgentName,
      baseUrl: record.baseUrl,
      ...(record.versionId ?? record.references?.versionId ? { versionId: record.versionId ?? record.references?.versionId } : {}),
      ...(record.version !== undefined || record.references?.version !== undefined
        ? { version: record.version ?? record.references?.version }
        : {}),
      ...(record.deploymentId ?? record.references?.deploymentId
        ? { deploymentId: record.deploymentId ?? record.references?.deploymentId }
        : {}),
    },
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

/* ------------------------------------------------------------- core context */

function viewFor(deps: WorkflowDeps, workspaceId: string): SpectraEvalStoreView {
  return new SpectraEvalStoreView(deps.store, workspaceId);
}

async function installationClient(
  deps: WorkflowDeps,
  workspaceId: string,
  connectionId: string,
): Promise<AgentServerClient> {
  const credentials = await resolveAgentConnectionCredentials(deps, workspaceId, connectionId);
  return new AgentServerClient({
    baseUrl: credentials.baseUrl,
    apiKey: credentials.token,
    timeoutMs: Math.min(deps.policy.timeoutMs ?? 30_000, 30_000),
  });
}

function installationArtifacts(deps: WorkflowDeps): ArtifactStore {
  return {
    put: async () => {
      throw new ProfileInstallationError("Profile installation cannot write artifacts", "INSTALLATION_ARTIFACTS_UNAVAILABLE");
    },
    get: async (key: string) => new Uint8Array(await deps.evidenceStore.read(key)),
    list: async () => [],
    remove: async () => {},
    uri: (key: string) => key,
  };
}

function attemptHash(workspaceId: string, kind: "install" | "upgrade" | "rebind", key: string): string {
  return createHash("sha256").update(`${workspaceId}\n${kind}\n${key}`).digest("hex");
}

function requestHash(input: {
  kind: "install" | "upgrade" | "rebind";
  profileId: string;
  revision: number;
  connectionId: string;
  selections: Record<string, string>;
  skippedToolConfigIds: string[] | undefined;
}): string {
  const selections = Object.fromEntries(Object.entries(input.selections).sort(([a], [b]) => a.localeCompare(b)));
  return createHash("sha256")
    .update(JSON.stringify({
      kind: input.kind,
      profileId: input.profileId,
      revision: input.revision,
      connectionId: input.connectionId,
      selections,
      skippedToolConfigIds: input.skippedToolConfigIds === undefined ? null : [...input.skippedToolConfigIds].sort(),
    }))
    .digest("hex");
}

async function assertIdempotencyScope(
  view: SpectraEvalStoreView,
  workspaceId: string,
  kind: "install" | "upgrade" | "rebind",
  key: string,
  expected: { profileId: string; revision: number; connectionId: string },
): Promise<string> {
  const keyHash = attemptHash(workspaceId, kind, key);
  const attempt = await view.getProfileInstallationAttempt(keyHash);
  if (
    attempt &&
    (attempt.kind !== kind ||
      attempt.profileId !== expected.profileId ||
      attempt.profileRevision !== expected.revision ||
      attempt.connectionId !== expected.connectionId)
  ) {
    throw conflict(
      "INSTALLATION_IDEMPOTENCY_CONFLICT",
      "This idempotency key was already used for a different installation request",
    );
  }
  return keyHash;
}

interface RequestClaim {
  kind: "install" | "upgrade" | "rebind";
  requestHash: string;
  status: "in_progress" | "succeeded" | "failed_uncertain";
  installationId?: string;
  createdAt?: string;
  updatedAt?: string;
}

async function createRequestClaim(
  deps: WorkflowDeps,
  view: SpectraEvalStoreView,
  workspaceId: string,
  keyHash: string,
  hash: string,
  kind: "install" | "upgrade" | "rebind",
): Promise<void> {
  const existingRecord = await deps.store.getWorkflow(workspaceId, REQUEST_COLLECTION, keyHash);
  const existing = existingRecord ? (existingRecord.data as Partial<RequestClaim>) : undefined;
  if (existing && existing.requestHash !== hash) {
    throw conflict(
      "INSTALLATION_IDEMPOTENCY_CONFLICT",
      "This idempotency key was already used with a different installation request",
    );
  }
  const attempt = await view.getProfileInstallationAttempt(keyHash);
  if (attempt?.status === "succeeded") return;
  if (attempt && (attempt.status === "failed_uncertain" || attempt.status === "deploying")) {
    throw conflict(
      "INSTALLATION_IDEMPOTENCY_UNCERTAIN",
      "A previous installation attempt with this idempotency key may have changed the destination; verify on the server before retrying with a new key.",
    );
  }
  if (existing) {
    if (existing.status === "in_progress" || existing.status === "failed_uncertain") {
      throw conflict(
        "INSTALLATION_IDEMPOTENCY_UNCERTAIN",
        "An installation attempt with this idempotency key is already in progress or may have changed the destination; verify on the server before retrying with a new key.",
      );
    }
    if (existing.status === "succeeded") {
      throw conflict(
        "INSTALLATION_IDEMPOTENCY_UNCERTAIN",
        "The previous installation result for this idempotency key could not be replayed safely; verify on the server before retrying with a new key.",
      );
    }
    if (attempt?.status === "failed_before_deploy") {
      await deps.store.deleteWorkflow(workspaceId, REQUEST_COLLECTION, keyHash);
    }
  }
  const now = new Date().toISOString();
  const created = await deps.store.createWorkflowIfAbsent(workspaceId, REQUEST_COLLECTION, keyHash, {
    kind,
    requestHash: hash,
    status: "in_progress",
    createdAt: now,
    updatedAt: now,
  } satisfies RequestClaim);
  if (created.created) return;
  const current = created.record.data as Partial<RequestClaim>;
  if (current.requestHash !== hash) {
    throw conflict(
      "INSTALLATION_IDEMPOTENCY_CONFLICT",
      "This idempotency key was already used with a different installation request",
    );
  }
  const refreshed = await view.getProfileInstallationAttempt(keyHash);
  if (refreshed?.status === "succeeded") return;
  throw conflict(
    "INSTALLATION_IDEMPOTENCY_UNCERTAIN",
    "An installation attempt with this idempotency key is already in progress or may have changed the destination; verify on the server before retrying with a new key.",
  );
}

async function markRequestSucceeded(
  deps: WorkflowDeps,
  workspaceId: string,
  keyHash: string,
  hash: string,
  kind: "install" | "upgrade" | "rebind",
  installationId: string,
): Promise<void> {
  const now = new Date().toISOString();
  const existing = await deps.store.getWorkflow(workspaceId, REQUEST_COLLECTION, keyHash);
  const createdAt = existing && typeof existing.data.createdAt === "string" ? existing.data.createdAt : now;
  await deps.store.putWorkflow(workspaceId, REQUEST_COLLECTION, keyHash, {
    kind,
    requestHash: hash,
    status: "succeeded",
    installationId,
    createdAt,
    updatedAt: now,
  } satisfies RequestClaim);
}

async function releaseRequestClaim(
  deps: WorkflowDeps,
  view: SpectraEvalStoreView,
  workspaceId: string,
  keyHash: string,
  hash: string,
  kind: "install" | "upgrade" | "rebind",
): Promise<void> {
  const attempt = await view.getProfileInstallationAttempt(keyHash);
  if (attempt && (attempt.status === "failed_uncertain" || attempt.status === "deploying")) {
    const now = new Date().toISOString();
    await deps.store.putWorkflow(workspaceId, REQUEST_COLLECTION, keyHash, {
      kind,
      requestHash: hash,
      status: "failed_uncertain",
      ...(attempt.installationId ? { installationId: attempt.installationId } : {}),
      updatedAt: now,
    } satisfies RequestClaim).catch(() => undefined);
    return;
  }
  await deps.store.deleteWorkflow(workspaceId, REQUEST_COLLECTION, keyHash).catch(() => undefined);
}

function installationError(error: unknown): SpectraError {
  if (error instanceof SpectraError) return error;
  if (error instanceof ProfileInstallationError) {
    switch (error.code) {
      case "CONNECTION_NOT_FOUND":
        return notFound("Connection");
      case "PROFILE_NOT_FOUND":
        return notFound("Profile");
      case "INSTALLATION_NOT_FOUND":
        return notFound("Profile installation");
      case "CONNECTION_KIND_MISMATCH":
      case "INSTALLATION_PLAN_INVALID":
      case "INSTALLATION_ARTIFACTS_UNAVAILABLE":
        return badRequest(error.message, error.code);
      case "INSTALLATION_APPROVAL_REQUIRED":
        return conflict("INSTALLATION_PERMISSION_APPROVAL_REQUIRED", error.message);
      case "INSTALLATION_IDEMPOTENCY_CONFLICT":
      case "INSTALLATION_IDEMPOTENCY_UNCERTAIN":
      case "INSTALLATION_CONNECTION_CHANGED":
      case "INSTALLATION_REBIND_REVISION_MISMATCH":
      case "INSTALLATION_DESTINATION_CHANGED":
      case "INSTALLATION_PREFLIGHT_FAILED":
        return conflict(error.code, error.message);
      default:
        return new SpectraError(502, error.code, error.message);
    }
  }
  const message = error instanceof Error ? error.message : String(error);
  if (message.startsWith("deploy preflight failed:")) {
    return conflict("INSTALLATION_PREFLIGHT_FAILED", message);
  }
  return new SpectraError(502, "INSTALLATION_FAILED", message);
}

type ReplayResult = {
  installation: ProfileInstallationRecord;
  deployment: ProfileDeploymentRecord;
  preflight?: PreflightProfileInstallationResult;
};

function replayOf(error: unknown): ReplayResult | null {
  if (!(error instanceof ProfileInstallationError) || error.code !== "INSTALLATION_IDEMPOTENT_REPLAY") return null;
  const details = error.details as { installation?: ProfileInstallationRecord; deployment?: ProfileDeploymentRecord; preflight?: PreflightProfileInstallationResult };
  if (!details.installation || !details.deployment) return null;
  return {
    installation: details.installation,
    deployment: details.deployment,
    ...(details.preflight ? { preflight: details.preflight } : {}),
  };
}

function respondInstallation(
  reply: FastifyReply,
  result: { installation: ProfileInstallationRecord; deployment: ProfileDeploymentRecord },
  replayed: boolean,
  extra: JsonRecord = {},
) {
  return reply.code(replayed ? 200 : 201).send({
    installation: publicInstallation(result.installation),
    replayed,
    ...(result.deployment ? { deployment: publicDeployment(result.deployment) } : {}),
    ...extra,
  });
}

/* ------------------------------------------------------------------ routes */

export function registerProfileInstallationRoutes(app: FastifyInstance, deps: WorkflowDeps): void {
  app.get("/api/workspaces/:workspaceId/profile-installations/destinations", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const view = viewFor(deps, workspaceId);
    const records = await deps.store.listWorkflow(workspaceId, "agent_connections");
    const destinations: JsonRecord[] = [];
    for (const record of records) {
      const connectionId = record.id;
      const data = record.data && typeof record.data === "object" ? record.data : {};
      try {
        const client = await installationClient(deps, workspaceId, connectionId);
        const resolved = await resolveInstallationDestination({ view, connectionId, client });
        destinations.push(publicDestination(resolved.destination));
      } catch {
        const baseUrl = safeHttpUrl(typeof data.baseUrl === "string" ? data.baseUrl : undefined);
        destinations.push({
          connectionId,
          label: typeof data.label === "string" && data.label ? data.label : typeof data.name === "string" && data.name ? data.name : connectionId,
          ...(baseUrl ? { baseUrl } : {}),
          status: "reconnect",
          capabilities: { upgrade: false, rebind: false, uninstall: false, manageOnServer: Boolean(baseUrl) },
        });
      }
    }
    return { destinations };
  });

  app.post("/api/workspaces/:workspaceId/profiles/:profileId/revisions/:revision/install-preview", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const profileId = requiredParam(request, "profileId", "profileId");
    const revision = parseRevisionParam(param(request, "revision"));
    const body = bodyOf(request);
    const connectionId = typeof body.connectionId === "string" ? body.connectionId.trim() : "";
    if (!connectionId) throw badRequest("connectionId is required");
    const selections = parseSelections(body.selections);
    const skippedToolConfigIds = normalizeSkippedToolConfigs(body.skippedToolConfigIds);
    const view = viewFor(deps, workspaceId);
    try {
      const client = await installationClient(deps, workspaceId, connectionId);
      const preflight = await preflightProfileInstallation({
        view,
        profileId,
        revision,
        connectionId,
        client,
        artifacts: installationArtifacts(deps),
        ...(selections ? { selections } : {}),
        ...(skippedToolConfigIds ? { skippedToolConfigIds } : {}),
      });
      return { preview: publicPreview(preflight) };
    } catch (error) {
      throw installationError(error);
    }
  });

  app.post("/api/workspaces/:workspaceId/profile-installations/oauth/start", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const body = bodyOf(request);
    const connectionId = typeof body.connectionId === "string" ? body.connectionId.trim() : "";
    const mcpConnectionId = typeof body.mcpConnectionId === "string" ? body.mcpConnectionId.trim() : "";
    if (!connectionId || !mcpConnectionId) throw badRequest("connectionId and mcpConnectionId are required");
    const result = await startAgentConnectionMcpOAuth(deps, workspaceId, connectionId, mcpConnectionId);
    await deps.audit(ctx, "profile_installation.oauth_started", "connection", connectionId, {
      mcpConnectionId,
      status: result.status,
    });
    return result;
  });

  app.get("/api/workspaces/:workspaceId/profile-installations", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const query = getQuery(request);
    const filter = {
      ...(typeof query.profileId === "string" && query.profileId.trim() ? { profileId: query.profileId.trim() } : {}),
      ...(typeof query.connectionId === "string" && query.connectionId.trim() ? { connectionId: query.connectionId.trim() } : {}),
      ...(typeof query.limit === "string" ? { limit: parseLimit(query.limit) } : { limit: 100 }),
    };
    const view = viewFor(deps, workspaceId);
    const installations = await listProfileInstallations(view, filter);
    return { installations: installations.map(publicInstallation) };
  });

  app.post("/api/workspaces/:workspaceId/profiles/:profileId/installations", async (request, reply) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const profileId = requiredParam(request, "profileId", "profileId");
    const body = bodyOf(request);
    const revision = positiveRevision(body.revision);
    const connectionId = typeof body.connectionId === "string" ? body.connectionId.trim() : "";
    if (!connectionId) throw badRequest("connectionId is required");
    const selections = parseSelections(body.selections) ?? {};
    const skippedToolConfigIds = normalizeSkippedToolConfigs(body.skippedToolConfigIds) ?? [];
    const idempotencyKey = idempotencyKeyOf(request, body);
    const hash = requestHash({ kind: "install", profileId, revision, connectionId, selections, skippedToolConfigIds });
    const view = viewFor(deps, workspaceId);
    const keyHash = await assertIdempotencyScope(view, workspaceId, "install", idempotencyKey, {
      profileId,
      revision,
      connectionId,
    });
    await createRequestClaim(deps, view, workspaceId, keyHash, hash, "install");
    try {
      const client = await installationClient(deps, workspaceId, connectionId);
      const result = await installProfile({
        view,
        profileId,
        revision,
        connectionId,
        client,
        artifacts: installationArtifacts(deps),
        selections,
        skippedToolConfigIds,
        idempotencyKey,
        actor: ctx.account.id,
      });
      await markRequestSucceeded(deps, workspaceId, keyHash, hash, "install", result.installation.id);
      await deps.audit(ctx, "profile_installation.created", "profile_installation", result.installation.id, {
        profileId,
        revision,
        connectionId,
        destinationId: result.installation.destinationId,
        agentId: result.installation.agentId,
        deploymentId: result.installation.deploymentId ?? null,
      });
      return respondInstallation(reply, result, false);
    } catch (error) {
      const replay = replayOf(error);
      if (replay) {
        await markRequestSucceeded(deps, workspaceId, keyHash, hash, "install", replay.installation.id);
        return respondInstallation(reply, replay, true);
      }
      await releaseRequestClaim(deps, view, workspaceId, keyHash, hash, "install");
      throw installationError(error);
    }
  });

  app.post("/api/workspaces/:workspaceId/profile-installations/:installationId/upgrade-preview", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const installationId = requiredParam(request, "installationId", "installationId");
    const body = bodyOf(request);
    const revision = positiveRevision(body.revision);
    const selections = parseSelections(body.selections);
    const skippedToolConfigIds = normalizeSkippedToolConfigs(body.skippedToolConfigIds);
    const view = viewFor(deps, workspaceId);
    const installation = await getProfileInstallation(view, installationId);
    if (!installation) throw notFound("Profile installation");
    try {
      const client = await installationClient(deps, workspaceId, installation.connectionId);
      const preview = await previewProfileInstallationUpgrade({
        view,
        installationId,
        revision,
        client,
        artifacts: installationArtifacts(deps),
        ...(selections ? { selections } : {}),
        ...(skippedToolConfigIds ? { skippedToolConfigIds } : {}),
      });
      return {
        preview: publicPreview(preview, {
          installationId,
          change: "upgrade",
          addedPermissions: preview.addedPermissions,
          permissionChanges: preview.permissionChanges,
          requiresApproval: preview.requiresApproval,
        }),
      };
    } catch (error) {
      throw installationError(error);
    }
  });

  app.post("/api/workspaces/:workspaceId/profile-installations/:installationId/rebind-preview", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const installationId = requiredParam(request, "installationId", "installationId");
    const body = bodyOf(request);
    const revision = optionalRevision(body.revision);
    const selections = parseSelections(body.selections);
    const skippedToolConfigIds = normalizeSkippedToolConfigs(body.skippedToolConfigIds);
    const view = viewFor(deps, workspaceId);
    const installation = await getProfileInstallation(view, installationId);
    if (!installation) throw notFound("Profile installation");
    try {
      const client = await installationClient(deps, workspaceId, installation.connectionId);
      const preview = await previewProfileInstallationRebind({
        view,
        installationId,
        ...(revision !== undefined ? { revision } : {}),
        client,
        artifacts: installationArtifacts(deps),
        ...(selections ? { selections } : {}),
        ...(skippedToolConfigIds ? { skippedToolConfigIds } : {}),
      });
      return {
        preview: publicPreview(preview, {
          installationId,
          change: "rebind",
          addedPermissions: preview.addedPermissions,
          permissionChanges: preview.permissionChanges,
          requiresApproval: preview.requiresApproval,
        }),
      };
    } catch (error) {
      throw installationError(error);
    }
  });

  const lifecycleApply = (kind: "upgrade" | "rebind") => async (request: FastifyRequest, reply: FastifyReply) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const installationId = requiredParam(request, "installationId", "installationId");
    const body = bodyOf(request);
    const revisionBody = kind === "upgrade" ? positiveRevision(body.revision) : optionalRevision(body.revision);
    const selections = parseSelections(body.selections) ?? {};
    const skippedToolConfigIds = normalizeSkippedToolConfigs(body.skippedToolConfigIds);
    const approvedInput = parseStringList(body.approvedPermissions, "approvedPermissions", 256, 512) ?? [];
    const idempotencyKey = idempotencyKeyOf(request, body);
    const view = viewFor(deps, workspaceId);
    const installation = await getProfileInstallation(view, installationId);
    if (!installation) throw notFound("Profile installation");
    const expectedRevision = kind === "upgrade" ? revisionBody! : installation.profileRevision;
    const hash = requestHash({
      kind,
      profileId: installation.profileId,
      revision: expectedRevision,
      connectionId: installation.connectionId,
      selections,
      skippedToolConfigIds,
    });
    const keyHash = await assertIdempotencyScope(
      view,
      workspaceId,
      kind,
      idempotencyKey,
      { profileId: installation.profileId, revision: expectedRevision, connectionId: installation.connectionId },
    );
    await createRequestClaim(deps, view, workspaceId, keyHash, hash, kind);
    try {
      const client = await installationClient(deps, workspaceId, installation.connectionId);
      const artifacts = installationArtifacts(deps);
      let approvedPermissions: string[] = [];
      if (approvedInput.length > 0) {
        const preview = kind === "upgrade"
          ? await previewProfileInstallationUpgrade({
              view,
              installationId,
              revision: expectedRevision,
              client,
              artifacts,
              selections,
              ...(skippedToolConfigIds ? { skippedToolConfigIds } : {}),
            })
          : await previewProfileInstallationRebind({
              view,
              installationId,
              ...(revisionBody !== undefined ? { revision: revisionBody } : {}),
              client,
              artifacts,
              selections,
              ...(skippedToolConfigIds ? { skippedToolConfigIds } : {}),
            });
        const approved = new Set(approvedInput);
        approvedPermissions = preview.addedPermissions
          .filter((permission) => approved.has(permission.id) || (!permission.destinationToolId && approved.has(permission.requirementId)) || (permission.destinationToolId !== undefined && approved.has(permission.destinationToolId)))
          .map((permission) => permission.id);
      }
      const options: InstallationChangeOptions & {
        approvedPermissions: string[];
        idempotencyKey: string;
        actor: string;
      } = {
        view,
        installationId,
        client,
        artifacts,
        selections,
        ...(skippedToolConfigIds ? { skippedToolConfigIds } : {}),
        approvedPermissions,
        idempotencyKey,
        actor: ctx.account.id,
        ...(kind === "upgrade" ? { revision: expectedRevision } : revisionBody !== undefined ? { revision: revisionBody } : {}),
      };
      const result = kind === "upgrade"
        ? await applyProfileInstallationUpgrade(options)
        : await applyProfileInstallationRebind(options);
      await markRequestSucceeded(deps, workspaceId, keyHash, hash, kind, result.installation.id);
      await deps.audit(ctx, `profile_installation.${kind}`, "profile_installation", result.installation.id, {
        profileId: result.installation.profileId,
        revision: result.installation.profileRevision,
        connectionId: result.installation.connectionId,
        destinationId: result.installation.destinationId,
        agentId: result.installation.agentId,
        deploymentId: result.installation.deploymentId ?? null,
      });
      return respondInstallation(reply, result, false);
    } catch (error) {
      const replay = replayOf(error);
      if (replay) {
        await markRequestSucceeded(deps, workspaceId, keyHash, hash, kind, replay.installation.id);
        return respondInstallation(reply, replay, true);
      }
      await releaseRequestClaim(deps, view, workspaceId, keyHash, hash, kind);
      throw installationError(error);
    }
  };

  app.post("/api/workspaces/:workspaceId/profile-installations/:installationId/upgrade", lifecycleApply("upgrade"));
  app.post("/api/workspaces/:workspaceId/profile-installations/:installationId/rebind", lifecycleApply("rebind"));
}
