import type { JsonObject } from "./types";

function rec(value: unknown): JsonObject {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as JsonObject) : {};
}

function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value) : fallback;
}

function bool(value: unknown): boolean {
  return value === true;
}

function strList(value: unknown): string[] {
  return arr(value)
    .map((item) => (typeof item === "string" ? item : str(rec(item).id ?? rec(item).value ?? rec(item).name)))
    .filter(Boolean);
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function firstString(...values: unknown[]): string {
  for (const value of values) {
    const text = str(value).trim();
    if (text) return text;
  }
  return "";
}

export type InstallDestinationStatus =
  | "ready"
  | "choose_account"
  | "connect"
  | "reconnect"
  | "insufficient_permission"
  | "unsupported"
  | "unknown";

export type InstallRequirementStatus =
  | "ready"
  | "choose_account"
  | "connect"
  | "reconnect"
  | "insufficient_permission"
  | "unsupported"
  | "unknown"
  | "pending"
  | "skipped";

export type InstallActionKind = "connect" | "reconnect" | "choose_account" | "manual_setup";

export interface InstallAction {
  kind: InstallActionKind;
  label?: string;
  url?: string;
  mcpConnectionId?: string;
  note?: string;
}

export interface InstallCapabilities {
  upgrade: boolean;
  rebind: boolean;
  uninstall: boolean;
  manageOnServer: boolean;
  tools?: boolean;
  mcp?: boolean;
  oauth?: boolean;
  httpConnections?: boolean;
  mcpCatalogueSearch?: boolean;
  builtinMetadata?: boolean;
}

export interface InstallDestinationHealth {
  ok?: boolean;
  checkedAt?: string;
  message?: string;
}

export interface InstallDestination {
  connectionId: string;
  label: string;
  baseUrl?: string;
  tenantId?: string;
  principalId?: string;
  role?: string;
  serverVersion?: string;
  status: InstallDestinationStatus;
  health?: InstallDestinationHealth;
  capabilities: InstallCapabilities;
}

export interface InstallRequirementOption {
  destinationToolId: string;
  label: string;
  accountId?: string;
  accountLabel?: string;
  status?: InstallRequirementStatus;
  kind?: string;
  risk?: string;
  reason?: string;
}

export interface InstallRequirement {
  id: string;
  label: string;
  toolName?: string;
  kind?: string;
  required: boolean;
  status: InstallRequirementStatus;
  selectedToolId?: string;
  selectedToolLabel?: string;
  selectedAccount?: { id?: string; label?: string };
  skipped: boolean;
  options: InstallRequirementOption[];
  action?: InstallAction;
  detail?: string;
}

export interface InstallPermission {
  id?: string;
  requirementId: string;
  destinationToolId?: string;
  label: string;
  accountId?: string;
  accountLabel?: string;
}

export interface InstallPermissionChange {
  requirementId: string;
  label?: string;
  change?: string;
  detail?: string;
  from?: { destinationToolId?: string; label?: string; accountId?: string; accountLabel?: string };
  to?: { destinationToolId?: string; label?: string; accountId?: string; accountLabel?: string };
}

export interface InstallPreview {
  ok: boolean;
  profileId: string;
  revision: number;
  contentHash?: string;
  connectionId: string;
  destination?: InstallDestination;
  requirements: InstallRequirement[];
  blockers: string[];
  warnings: string[];
  checks: Array<{ name?: string; ok?: boolean; message?: string }>;
  skippedToolConfigIds: string[];
  provisioning: false;
  installationId?: string;
  change?: "upgrade" | "rebind";
  addedPermissions: InstallPermission[];
  permissionChanges: InstallPermissionChange[];
}

export type InstallationLifecycleAction = "upgrade" | "rebind" | "uninstall";

export interface InstallationBinding {
  requirementId: string;
  destinationToolId: string;
  label?: string;
  accountId?: string;
  accountLabel?: string;
}

export interface InstallationReferences {
  connectionId: string;
  destinationId?: string;
  baseUrl?: string;
  tenantId?: string;
  agentId: string;
  versionId?: string;
  deploymentId?: string;
}

export interface ProfileInstallation {
  id: string;
  workspaceId?: string;
  profileId: string;
  profileRevision: number;
  contentHash?: string;
  connectionId: string;
  destinationId?: string;
  destinationLabel?: string;
  tenantId?: string;
  agentId: string;
  versionId?: string;
  version?: number;
  deploymentId?: string;
  status: string;
  bindings: InstallationBinding[];
  skippedToolConfigIds: string[];
  capabilities: InstallCapabilities;
  references: InstallationReferences;
  createdAt?: string;
  updatedAt?: string;
}

export interface InstallDraft {
  connectionId: string;
  selections: Record<string, string>;
  skipped: string[];
  approvedPermissions?: string[];
}

export interface ConnectionAgentToolSummary {
  id: string;
  name: string;
  description?: string;
  risk?: string;
  source?: string;
  status?: string;
  schemaDigest?: string;
}

export interface ConnectionAgentSummary {
  id: string;
  name: string;
  description?: string;
  model?: string;
  latestVersion?: number;
  latestVersionId?: string;
  deploymentId?: string;
  status?: string;
  capabilities: Record<string, string | number | boolean>;
  evaluate?: boolean;
  manageOnServer?: boolean;
  toolCount?: number;
  toolsSummary?: { count?: number; names: string[]; available?: boolean };
  tools: ConnectionAgentToolSummary[];
}

export interface ConnectionAgentsResponse {
  connection?: InstallDestination;
  agents: ConnectionAgentSummary[];
}

export function normalizeInstallStatus(raw: unknown): InstallRequirementStatus {
  const value = str(raw).trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (["ready", "available", "installed", "verified", "connected"].includes(value)) return "ready";
  if (["choose_account", "select_account", "ambiguous", "needs_selection", "select", "needs_choice"].includes(value)) return "choose_account";
  if (["connect", "needs_connect", "not_connected", "needs_auth", "needs_setup", "authorization_required", "setup_required", "missing", "configure"].includes(value)) return "connect";
  if (["reconnect", "needs_reconnect", "expired", "revoked", "auth_expired", "stale"].includes(value)) return "reconnect";
  if (["insufficient_permission", "permission_denied", "forbidden", "denied", "missing_permission", "unauthorized"].includes(value)) return "insufficient_permission";
  if (value === "unavailable") return "unknown";
  if (["unsupported", "not_supported"].includes(value)) return "unsupported";
  if (value === "pending") return "pending";
  if (value === "skipped") return "skipped";
  return "unknown";
}

export function normalizeInstallDestinationStatus(raw: unknown): InstallDestinationStatus {
  const status = normalizeInstallStatus(raw);
  return status === "ready" ||
    status === "choose_account" ||
    status === "connect" ||
    status === "reconnect" ||
    status === "insufficient_permission" ||
    status === "unsupported"
    ? status
    : "unknown";
}

function normalizeActionKind(raw: unknown): InstallActionKind | null {
  const value = str(raw).trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (value === "connect" || value === "needs_connect") return "connect";
  if (value === "reconnect" || value === "needs_reconnect") return "reconnect";
  if (value === "choose_account" || value === "select_account" || value === "select") return "choose_account";
  if (value === "manual_setup" || value === "manual" || value === "setup" || value === "nexus" || value === "open") return "manual_setup";
  return null;
}

/** Only explicit http(s) URLs are usable for a manual handoff. */
export function safeExternalUrl(raw: unknown): string | undefined {
  const value = str(raw).trim();
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
    if (url.username || url.password) return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}

/** Only same-origin paths or absolute http(s) URLs are usable for in-app result links. */
export function safeAppUrl(raw: unknown): string | undefined {
  const value = str(raw).trim();
  if (!value) return undefined;
  if (value.startsWith("/") && !value.startsWith("//") && !value.includes("\\")) return value;
  return safeExternalUrl(value);
}

function normalizeCapabilities(raw: unknown): InstallCapabilities {
  const source = rec(raw);
  const result: InstallCapabilities = {
    upgrade: bool(source.upgrade ?? source.update),
    rebind: bool(source.rebind),
    uninstall: bool(source.uninstall),
    manageOnServer: bool(source.manageOnServer),
  };
  for (const key of ["tools", "mcp", "oauth", "httpConnections", "mcpCatalogueSearch", "builtinMetadata"] as const) {
    if (typeof source[key] === "boolean") result[key] = source[key] as boolean;
  }
  return result;
}

function normalizeAction(raw: unknown): InstallAction | undefined {
  const source = rec(raw);
  if (Object.keys(source).length === 0) return undefined;
  const url = safeExternalUrl(source.url);
  const kind = normalizeActionKind(source.kind ?? source.type ?? source.action) ?? (url ? "manual_setup" : null);
  if (!kind) return undefined;
  const label = firstString(
    source.label,
    kind === "connect" ? "Connect" : kind === "reconnect" ? "Reconnect" : kind === "choose_account" ? "Choose account" : "Set up on server",
  );
  return {
    kind,
    label,
    ...(url ? { url } : {}),
    ...(firstString(source.mcpConnectionId, source.mcp_connection_id) ? { mcpConnectionId: firstString(source.mcpConnectionId, source.mcp_connection_id) } : {}),
    ...(firstString(source.note, source.detail) ? { note: firstString(source.note, source.detail) } : {}),
  };
}

export function normalizeInstallDestination(raw: unknown): InstallDestination | null {
  const source = rec(raw);
  const connectionId = firstString(source.connectionId, source.id, source.connection_id);
  if (!connectionId) return null;
  const health = rec(source.health);
  const healthOk = typeof health.ok === "boolean"
    ? health.ok
    : health.status === "ok"
      ? true
      : health.status === "error"
        ? false
        : undefined;
  return {
    connectionId,
    label: firstString(source.label, source.name, source.serverLabel, connectionId),
    ...(safeExternalUrl(source.baseUrl ?? source.base_url) ? { baseUrl: safeExternalUrl(source.baseUrl ?? source.base_url) } : {}),
    ...(firstString(source.tenantId, source.tenant_id) ? { tenantId: firstString(source.tenantId, source.tenant_id) } : {}),
    ...(firstString(source.principalId, source.principal_id) ? { principalId: firstString(source.principalId, source.principal_id) } : {}),
    ...(firstString(source.role) ? { role: firstString(source.role) } : {}),
    ...(firstString(source.serverVersion, source.server_version) ? { serverVersion: firstString(source.serverVersion, source.server_version) } : {}),
    status: normalizeInstallDestinationStatus(source.status ?? "unknown"),
    ...(Object.keys(health).length > 0
      ? {
          health: {
            ...(healthOk !== undefined ? { ok: healthOk } : {}),
            ...(firstString(health.checkedAt, health.checked_at) ? { checkedAt: firstString(health.checkedAt, health.checked_at) } : {}),
            ...(firstString(health.message) ? { message: firstString(health.message) } : {}),
          },
        }
      : {}),
    capabilities: normalizeCapabilities(source.capabilities),
  };
}

export function normalizeInstallDestinations(raw: unknown): InstallDestination[] {
  const envelope = rec(raw);
  const container = envelope.destinations ?? raw;
  return arr(container)
    .map((item) => normalizeInstallDestination(item))
    .filter((item): item is InstallDestination => Boolean(item));
}

function normalizeRequirementOption(raw: unknown): InstallRequirementOption | null {
  const source = rec(raw);
  const destinationToolId = firstString(source.destinationToolId, source.destination_tool_id, source.toolId, source.id);
  if (!destinationToolId) return null;
  return {
    destinationToolId,
    label: firstString(source.label, source.toolName, source.name, destinationToolId),
    ...(firstString(source.accountId, source.account_id) ? { accountId: firstString(source.accountId, source.account_id) } : {}),
    ...(firstString(source.accountLabel, source.account_label) ? { accountLabel: firstString(source.accountLabel, source.account_label) } : {}),
    ...(source.status !== undefined ? { status: normalizeInstallStatus(source.status) } : {}),
    ...(firstString(source.kind) ? { kind: firstString(source.kind) } : {}),
    ...(firstString(source.risk) ? { risk: firstString(source.risk) } : {}),
    ...(firstString(source.reason) ? { reason: firstString(source.reason) } : {}),
  };
}

export function normalizeInstallRequirement(raw: unknown, index = 0): InstallRequirement {
  const source = rec(raw);
  const id = firstString(source.requirementId, source.requirement_id, source.id, source.toolConfigId, source.key, `requirement-${index + 1}`);
  const options = arr(source.options)
    .map((item) => normalizeRequirementOption(item))
    .filter((item): item is InstallRequirementOption => Boolean(item));
  const seen = new Set<string>();
  const dedupedOptions = options.filter((option) => {
    const key = `${option.accountId ?? ""}:${option.destinationToolId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const selected = rec(source.selected);
  const selectedToolId = firstString(selected.destinationToolId, selected.destination_tool_id, source.selectedToolId);
  const selectedOption = selectedToolId ? dedupedOptions.find((option) => option.destinationToolId === selectedToolId) : undefined;
  const selectedLabel = firstString(selected.label, source.selectedToolLabel, selectedOption?.label);
  const accountId = firstString(selected.accountId, selected.account_id, selectedOption?.accountId);
  const accountLabel = firstString(selected.accountLabel, selected.account_label, selectedOption?.accountLabel);
  const action = normalizeAction(source.action);
  const rawStatus = source.status === undefined
    ? selectedToolId
      ? "ready"
      : dedupedOptions.length > 1
        ? "choose_account"
        : "unknown"
    : normalizeInstallStatus(source.status);
  return {
    id,
    label: firstString(source.label, source.toolName, source.name, id),
    ...(firstString(source.toolName, source.name) ? { toolName: firstString(source.toolName, source.name) } : {}),
    ...(firstString(source.kind) ? { kind: firstString(source.kind) } : {}),
    required: source.required === false ? false : true,
    status: rawStatus,
    ...(selectedToolId ? { selectedToolId } : {}),
    ...(selectedLabel ? { selectedToolLabel: selectedLabel } : {}),
    ...(accountId || accountLabel ? { selectedAccount: { ...(accountId ? { id: accountId } : {}), ...(accountLabel ? { label: accountLabel } : {}) } } : {}),
    skipped: source.skipped === true,
    options: dedupedOptions,
    ...(action ? { action } : {}),
    ...(firstString(source.detail, source.message, source.reason) ? { detail: firstString(source.detail, source.message, source.reason) } : {}),
  };
}

function normalizeChecks(raw: unknown): InstallPreview["checks"] {
  return arr(raw).map((item) => {
    if (typeof item === "string") return { message: item };
    const source = rec(item);
    return {
      ...(firstString(source.name) ? { name: firstString(source.name) } : {}),
      ...(typeof source.ok === "boolean" ? { ok: source.ok } : {}),
      ...(firstString(source.message, source.detail) ? { message: firstString(source.message, source.detail) } : {}),
    };
  });
}

function normalizePermission(raw: unknown): InstallPermission | null {
  const source = rec(raw);
  const requirementId = firstString(source.requirementId, source.requirement_id, source.toolConfigId);
  const destinationToolId = firstString(source.destinationToolId, source.destination_tool_id, source.toolId);
  const label = firstString(source.label, source.toolLabel, destinationToolId, requirementId);
  if (!requirementId && !destinationToolId) return null;
  return {
    ...(firstString(source.id) ? { id: firstString(source.id) } : {}),
    requirementId: requirementId || destinationToolId,
    ...(destinationToolId ? { destinationToolId } : {}),
    label: label || requirementId,
    ...(firstString(source.accountId, source.account_id) ? { accountId: firstString(source.accountId, source.account_id) } : {}),
    ...(firstString(source.accountLabel, source.account_label) ? { accountLabel: firstString(source.accountLabel, source.account_label) } : {}),
  };
}

function normalizePermissionEndpoint(raw: unknown): InstallPermissionChange["from"] {
  const source = rec(raw);
  if (Object.keys(source).length === 0) return undefined;
  return {
    ...(firstString(source.destinationToolId, source.destination_tool_id) ? { destinationToolId: firstString(source.destinationToolId, source.destination_tool_id) } : {}),
    ...(firstString(source.label) ? { label: firstString(source.label) } : {}),
    ...(firstString(source.accountId, source.account_id) ? { accountId: firstString(source.accountId, source.account_id) } : {}),
    ...(firstString(source.accountLabel, source.account_label) ? { accountLabel: firstString(source.accountLabel, source.account_label) } : {}),
  };
}

function normalizePermissionChange(raw: unknown): InstallPermissionChange | null {
  const source = rec(raw);
  const requirementId = firstString(source.requirementId, source.requirement_id, source.toolConfigId);
  if (!requirementId) return null;
  const from = normalizePermissionEndpoint(source.from ?? source.previous);
  const to = normalizePermissionEndpoint(source.to ?? source.next);
  return {
    requirementId,
    ...(firstString(source.label) ? { label: firstString(source.label) } : {}),
    ...(firstString(source.change, source.kind, source.type) ? { change: firstString(source.change, source.kind, source.type) } : {}),
    ...(firstString(source.detail, source.message) ? { detail: firstString(source.detail, source.message) } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  };
}

export function normalizeInstallPreview(raw: unknown): InstallPreview {
  const envelope = rec(raw);
  const source = rec(envelope.preview ?? envelope);
  const blockers = uniqueStrings(strList(source.blockers));
  const requirements = arr(source.requirements).map((item, index) => normalizeInstallRequirement(item, index));
  const checks = normalizeChecks(source.checks);
  const destination = source.destination ? normalizeInstallDestination(source.destination) : null;
  const skippedToolConfigIds = uniqueStrings(strList(source.skippedToolConfigIds ?? source.skipped_tool_config_ids));
  const changeRaw = str(source.change).trim().toLowerCase();
  const change = changeRaw === "upgrade" || changeRaw === "rebind" ? changeRaw : undefined;
  const ok = typeof source.ok === "boolean"
    ? source.ok && blockers.length === 0
    : blockers.length === 0 && checks.every((check) => check.ok !== false);
  return {
    ok,
    profileId: firstString(source.profileId, source.profile_id),
    revision: Number(source.revision ?? 0) || 0,
    ...(firstString(source.contentHash, source.content_hash) ? { contentHash: firstString(source.contentHash, source.content_hash) } : {}),
    connectionId: firstString(source.connectionId, source.connection_id, destination?.connectionId),
    ...(destination ? { destination } : {}),
    requirements,
    blockers,
    warnings: strList(source.warnings),
    checks,
    skippedToolConfigIds,
    provisioning: false,
    ...(firstString(source.installationId) ? { installationId: firstString(source.installationId) } : {}),
    ...(change ? { change } : {}),
    addedPermissions: arr(source.addedPermissions).map(normalizePermission).filter((item): item is InstallPermission => Boolean(item)),
    permissionChanges: arr(source.permissionChanges).map(normalizePermissionChange).filter((item): item is InstallPermissionChange => Boolean(item)),
  };
}

function normalizeBindings(raw: unknown): InstallationBinding[] {
  return arr(raw)
    .map((item) => {
      if (typeof item === "string") return null;
      const source = rec(item);
      const requirementId = firstString(source.requirementId, source.requirement_id, source.toolConfigId, source.id);
      const destinationToolId = firstString(source.destinationToolId, source.destination_tool_id, source.toolId);
      if (!requirementId || !destinationToolId) return null;
      return {
        requirementId,
        destinationToolId,
        ...(firstString(source.label) ? { label: firstString(source.label) } : {}),
        ...(firstString(source.accountId, source.account_id) ? { accountId: firstString(source.accountId, source.account_id) } : {}),
        ...(firstString(source.accountLabel, source.account_label) ? { accountLabel: firstString(source.accountLabel, source.account_label) } : {}),
      };
    })
    .filter((item): item is InstallationBinding => Boolean(item));
}

function normalizeReferences(raw: unknown, source: JsonObject): InstallationReferences {
  const refs = rec(raw);
  return {
    connectionId: firstString(refs.connectionId, refs.connection_id, source.connectionId, source.connection_id),
    ...(firstString(refs.destinationId, refs.destination_id, source.destinationId, source.destination_id)
      ? { destinationId: firstString(refs.destinationId, refs.destination_id, source.destinationId, source.destination_id) }
      : {}),
    ...(safeExternalUrl(refs.baseUrl ?? refs.base_url ?? source.baseUrl) ? { baseUrl: safeExternalUrl(refs.baseUrl ?? refs.base_url ?? source.baseUrl) } : {}),
    ...(firstString(refs.tenantId, refs.tenant_id, source.tenantId, source.tenant_id) ? { tenantId: firstString(refs.tenantId, refs.tenant_id, source.tenantId, source.tenant_id) } : {}),
    agentId: firstString(refs.agentId, refs.agent_id, source.agentId, source.agent_id),
    ...(firstString(refs.versionId, refs.version_id, source.versionId, source.version_id) ? { versionId: firstString(refs.versionId, refs.version_id, source.versionId, source.version_id) } : {}),
    ...(firstString(refs.deploymentId, refs.deployment_id, source.deploymentId, source.deployment_id) ? { deploymentId: firstString(refs.deploymentId, refs.deployment_id, source.deploymentId, source.deployment_id) } : {}),
  };
}

export function normalizeProfileInstallation(raw: unknown): ProfileInstallation {
  const envelope = rec(raw);
  const source = rec(envelope.installation ?? raw);
  const referencesRaw = rec(source.references);
  const references = normalizeReferences(source.references, source);
  const versionRaw = source.version ?? referencesRaw.version;
  const version = versionRaw === undefined || versionRaw === null ? undefined : Number(versionRaw);
  return {
    id: firstString(source.id, source.installationId),
    ...(firstString(source.workspaceId, source.workspace_id) ? { workspaceId: firstString(source.workspaceId, source.workspace_id) } : {}),
    profileId: firstString(source.profileId, source.profile_id),
    profileRevision: Number(source.profileRevision ?? source.profile_revision ?? source.revision ?? 0) || 0,
    ...(firstString(source.contentHash, source.content_hash) ? { contentHash: firstString(source.contentHash, source.content_hash) } : {}),
    connectionId: firstString(source.connectionId, source.connection_id, references.connectionId),
    ...(firstString(source.destinationId, source.destination_id, references.destinationId)
      ? { destinationId: firstString(source.destinationId, source.destination_id, references.destinationId) }
      : {}),
    ...(firstString(source.destinationLabel) ? { destinationLabel: firstString(source.destinationLabel) } : {}),
    ...(firstString(source.tenantId, references.tenantId) ? { tenantId: firstString(source.tenantId, references.tenantId) } : {}),
    agentId: firstString(source.agentId, source.agent_id, references.agentId),
    ...(firstString(source.versionId, references.versionId) ? { versionId: firstString(source.versionId, references.versionId) } : {}),
    ...(version !== undefined && Number.isFinite(version) ? { version } : {}),
    ...(firstString(source.deploymentId, references.deploymentId) ? { deploymentId: firstString(source.deploymentId, references.deploymentId) } : {}),
    status: firstString(source.status, "installed"),
    bindings: normalizeBindings(source.bindings),
    skippedToolConfigIds: uniqueStrings(strList(source.skippedToolConfigIds ?? source.skipped_tool_config_ids)),
    capabilities: normalizeCapabilities(source.capabilities),
    references,
    ...(firstString(source.createdAt, source.created_at) ? { createdAt: firstString(source.createdAt, source.created_at) } : {}),
    ...(firstString(source.updatedAt, source.updated_at) ? { updatedAt: firstString(source.updatedAt, source.updated_at) } : {}),
  };
}

export function normalizeProfileInstallations(raw: unknown): ProfileInstallation[] {
  const envelope = rec(raw);
  const source = envelope.installations ?? raw;
  return arr(source)
    .map((item) => normalizeProfileInstallation(item))
    .filter((item) => Boolean(item.id));
}

export function installDraftStorageKey(scope: string, profileId: string, revision: number): string {
  return `spectra.profile-install-draft.v1:${scope}:${profileId}:${revision}`;
}

export function createInstallIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `install-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function emptyInstallDraft(connectionId = ""): InstallDraft {
  return { connectionId, selections: {}, skipped: [] };
}

function normalizeDraft(raw: unknown): InstallDraft | null {
  const source = rec(raw);
  const connectionId = str(source.connectionId).trim();
  if (!connectionId) return null;
  const selections: Record<string, string> = {};
  for (const [key, value] of Object.entries(rec(source.selections))) {
    const text = str(value).trim();
    if (key.trim() && text) selections[key.trim()] = text;
  }
  const skipped = uniqueStrings(strList(source.skipped));
  const approved = uniqueStrings(strList(source.approvedPermissions));
  return {
    connectionId,
    selections,
    skipped,
    ...(approved.length > 0 ? { approvedPermissions: approved } : {}),
  };
}

export function loadInstallDraft(
  storage: Pick<Storage, "getItem"> | null | undefined,
  key: string,
): InstallDraft | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    return normalizeDraft(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

export function saveInstallDraft(
  storage: Pick<Storage, "setItem" | "removeItem"> | null | undefined,
  key: string,
  draft: InstallDraft,
): void {
  if (!storage) return;
  try {
    const payload = normalizeDraft(draft);
    if (!payload) {
      storage.removeItem(key);
      return;
    }
    // Fresh permission approval is required after recovery or reopening; never persist approvals.
    const { connectionId, selections, skipped } = payload;
    storage.setItem(key, JSON.stringify({ connectionId, selections, skipped }));
  } catch {
    // Storage can be unavailable in private contexts; the in-memory draft still works.
  }
}

export function clearInstallDraft(storage: Pick<Storage, "removeItem"> | null | undefined, key: string): void {
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // Ignore unavailable storage.
  }
}

export function selectInstallDestination(draft: InstallDraft, connectionId: string): InstallDraft {
  if (draft.connectionId === connectionId) return draft;
  return { connectionId, selections: {}, skipped: [], approvedPermissions: [] };
}

export function setInstallSelection(draft: InstallDraft, requirementId: string, destinationToolId: string): InstallDraft {
  const selections = { ...draft.selections };
  if (destinationToolId) selections[requirementId] = destinationToolId;
  else delete selections[requirementId];
  return {
    ...draft,
    selections,
    skipped: draft.skipped.filter((id) => id !== requirementId),
  };
}

export function setInstallSkipped(draft: InstallDraft, requirementId: string, skipped: boolean): InstallDraft {
  const next = new Set(draft.skipped);
  if (skipped) next.add(requirementId);
  else next.delete(requirementId);
  const selections = { ...draft.selections };
  if (skipped) delete selections[requirementId];
  return { ...draft, skipped: [...next], selections };
}

export function selectedRequirementToolId(requirement: InstallRequirement, draft: InstallDraft): string {
  const selected = draft.selections[requirement.id] ?? requirement.selectedToolId;
  if (selected) return selected;
  // An unambiguous single ready tool resolves to its server-owned ID without asking for a redundant choice.
  if (requirement.options.length === 1 && requirement.status === "ready") return requirement.options[0]!.destinationToolId;
  return "";
}

export function effectiveRequirementStatus(requirement: InstallRequirement, draft: InstallDraft): InstallRequirementStatus {
  if (draft.skipped.includes(requirement.id) && !requirement.required) return "skipped";
  const selected = draft.selections[requirement.id];
  if (selected && selected !== (requirement.selectedToolId ?? "")) return "pending";
  const toolId = selectedRequirementToolId(requirement, draft);
  const option = toolId ? requirement.options.find((entry) => entry.destinationToolId === toolId) : undefined;
  if (requirement.options.length > 1 && !toolId) return "choose_account";
  return option?.status ?? requirement.status;
}

export function requirementSelectedOption(requirement: InstallRequirement, draft: InstallDraft): InstallRequirementOption | undefined {
  const toolId = selectedRequirementToolId(requirement, draft);
  return toolId ? requirement.options.find((entry) => entry.destinationToolId === toolId) : undefined;
}

export function requirementAccountLabel(requirement: InstallRequirement, draft: InstallDraft): string {
  const selected = requirementSelectedOption(requirement, draft);
  return selected?.accountLabel
    ?? (draft.selections[requirement.id] ? undefined : requirement.selectedAccount?.label)
    ?? selected?.label
    ?? requirement.selectedToolLabel
    ?? selected?.destinationToolId
    ?? "";
}

export function requirementStatusLabel(status: InstallRequirementStatus): string {
  switch (status) {
    case "ready":
      return "Ready";
    case "choose_account":
      return "Choose account";
    case "connect":
      return "Connect";
    case "reconnect":
      return "Reconnect";
    case "insufficient_permission":
      return "Insufficient permission";
    case "unsupported":
      return "Unsupported";
    case "pending":
      return "Updating…";
    case "skipped":
      return "Skipped";
    default:
      return "Unknown";
  }
}

export function installBlockers(preview: InstallPreview | null, draft: InstallDraft, expected?: { profileId?: string; revision?: number }): string[] {
  if (!draft.connectionId) return ["Select a destination server."];
  if (!preview) return ["Check destination requirements."];
  if (preview.connectionId !== draft.connectionId) return ["Refresh destination requirements."];
  if (expected?.profileId && preview.profileId && preview.profileId !== expected.profileId) return ["Requirements do not match this profile."];
  if (expected?.revision !== undefined && preview.revision !== expected.revision) return ["Requirements do not match this published revision."];
  const blockers = [...preview.blockers];
  if (!preview.ok && blockers.length === 0) blockers.push("Destination requirements are not ready.");
  const known = new Set(preview.requirements.map((requirement) => requirement.id));
  for (const selectionId of Object.keys(draft.selections)) {
    if (!known.has(selectionId)) blockers.push("Destination requirements changed. Refresh and reselect.");
  }
  for (const skippedId of draft.skipped) {
    if (!known.has(skippedId)) blockers.push("Destination requirements changed. Refresh and reselect.");
  }
  for (const requirement of preview.requirements) {
    const status = effectiveRequirementStatus(requirement, draft);
    if (status === "skipped") continue;
    if (status === "pending") {
      blockers.push(`${requirement.label}: refreshing…`);
      continue;
    }
    if (status !== "ready") {
      blockers.push(`${requirement.label}: ${requirementStatusLabel(status).toLowerCase()}`);
    }
  }
  return uniqueStrings(blockers);
}

export function installReady(
  preview: InstallPreview | null,
  draft: InstallDraft,
  expected?: { profileId?: string; revision?: number },
): boolean {
  return installBlockers(preview, draft, expected).length === 0;
}

export function installRequestSelections(preview: InstallPreview | null, draft: InstallDraft): {
  selections: Record<string, string>;
  skippedToolConfigIds: string[];
} {
  if (!preview) return { selections: {}, skippedToolConfigIds: [] };
  const selections: Record<string, string> = {};
  const skippedToolConfigIds: string[] = [];
  for (const requirement of preview.requirements) {
    const status = effectiveRequirementStatus(requirement, draft);
    if (status === "skipped" && !requirement.required) {
      skippedToolConfigIds.push(requirement.id);
      continue;
    }
    if (requirement.options.length > 1 && !selectedRequirementToolId(requirement, draft)) {
      continue;
    }
    const toolId = selectedRequirementToolId(requirement, draft);
    if (toolId) selections[requirement.id] = toolId;
  }
  return { selections, skippedToolConfigIds };
}

export function permissionApprovalIds(preview: InstallPreview): string[] {
  return uniqueStrings(
    preview.addedPermissions
      .map((permission) => permission.id ?? permission.destinationToolId ?? permission.requirementId)
      .filter(Boolean),
  );
}

export function canInstallProfileRevision(input: {
  profileInstall: boolean;
  mode: "managed" | "direct";
  runtimeKind?: string;
  lifecycle?: string;
  revision: number;
  canEdit: boolean;
}): boolean {
  return Boolean(
    input.profileInstall
    && input.mode === "managed"
    && input.runtimeKind !== "agno"
    && input.lifecycle !== "archived"
    && input.revision > 0
    && input.canEdit,
  );
}

export function supportedInstallationActions(installation: ProfileInstallation): InstallationLifecycleAction[] {
  const actions: InstallationLifecycleAction[] = [];
  if (installation.capabilities.upgrade) actions.push("upgrade");
  if (installation.capabilities.rebind) actions.push("rebind");
  if (installation.capabilities.uninstall) actions.push("uninstall");
  return actions;
}

export function buildRunEvaluationHref(
  profileId: string,
  revision: number,
  base = "",
  installation?: { id?: string } | null,
): string {
  const params = new URLSearchParams();
  if (profileId) params.set("newFromProfile", profileId);
  if (revision > 0) params.set("profileRevision", String(revision));
  const installationId = installation?.id?.trim();
  if (installationId) params.set("installationId", installationId);
  const query = params.toString();
  return `${base}/plans${query ? `?${query}` : ""}`;
}

export function buildManageOnServerUrl(
  installation: ProfileInstallation,
  destination?: InstallDestination | null,
): string | undefined {
  if (!installation.capabilities.manageOnServer) return undefined;
  const base = safeExternalUrl(installation.references.baseUrl ?? destination?.baseUrl);
  if (!base || !installation.references.agentId) return undefined;
  return `${base.replace(/\/+$/, "")}/app/agents/${encodeURIComponent(installation.references.agentId)}`;
}

export function destinationOptionLabel(destination: InstallDestination): string {
  const workspace = destination.tenantId ?? destination.principalId;
  return workspace ? `${destination.label} · ${workspace}` : destination.label;
}

export function buildServerSetupUrl(
  destination?: InstallDestination | null,
  installation?: ProfileInstallation | null,
): string | undefined {
  const base = safeExternalUrl(destination?.baseUrl ?? installation?.references.baseUrl);
  if (!base) return undefined;
  return `${base.replace(/\/+$/, "")}/app/connections`;
}

const SENSITIVE_CAPABILITY_KEY = /(secret|token|password|passwd|api[-_]?key|authorization|credential|cookie|private[-_]?key|callback|raw|config)/i;

function sanitizeCapabilities(raw: unknown): Record<string, string | number | boolean> {
  const source = rec(raw);
  const result: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(source)) {
    if (SENSITIVE_CAPABILITY_KEY.test(key)) continue;
    if (typeof value === "boolean" || typeof value === "number") result[key] = value;
    else if (typeof value === "string" && value.length <= 200) result[key] = value;
  }
  return result;
}

function normalizeToolSummary(raw: unknown): ConnectionAgentToolSummary | null {
  const source = rec(raw);
  if (Object.keys(source).length === 0) {
    const text = str(raw).trim();
    return text ? { id: text, name: text } : null;
  }
  const id = firstString(source.id, source.toolId, source.name, source.label);
  if (!id) return null;
  return {
    id,
    name: firstString(source.name, source.label, source.id, source.toolId),
    ...(firstString(source.description) ? { description: firstString(source.description) } : {}),
    ...(firstString(source.risk) ? { risk: firstString(source.risk) } : {}),
    ...(firstString(source.source, source.kind) ? { source: firstString(source.source, source.kind) } : {}),
    ...(firstString(source.status, source.readiness) ? { status: firstString(source.status, source.readiness) } : {}),
    ...(firstString(source.schemaDigest, source.inputSchemaDigest, source.fingerprint) ? { schemaDigest: firstString(source.schemaDigest, source.inputSchemaDigest, source.fingerprint) } : {}),
  };
}

function normalizeToolList(raw: unknown): ConnectionAgentToolSummary[] {
  return arr(raw)
    .map((item) => normalizeToolSummary(item))
    .filter((item): item is ConnectionAgentToolSummary => Boolean(item));
}

export function normalizeConnectionAgentSummary(raw: unknown): ConnectionAgentSummary | null {
  const envelope = rec(raw);
  const source = rec(envelope.agent ?? raw);
  const id = firstString(source.id, source.agentId, source.agent_id);
  if (!id) return null;
  const tools = normalizeToolList(source.tools ?? source.toolSummaries ?? rec(source.toolSummary).tools);
  const summary = rec(source.toolsSummary ?? source.toolSummary ?? envelope.toolsSummary ?? envelope.toolSummary);
  const available = typeof summary.available === "boolean" ? summary.available : undefined;
  const names = available === false ? [] : uniqueStrings([...strList(summary.names ?? summary.tools), ...tools.map((tool) => tool.name)]);
  const countRaw = summary.count ?? source.toolCount ?? source.toolsCount;
  const count = available === false || countRaw === undefined || countRaw === null ? undefined : Number(countRaw);
  const normalizedTools = available === false ? [] : tools;
  const latestVersionRaw = source.latestVersion ?? source.latest_version ?? source.version ?? envelope.version;
  const latestVersion = latestVersionRaw === undefined || latestVersionRaw === null || latestVersionRaw === ""
    ? undefined
    : Number(latestVersionRaw);
  const capabilities = sanitizeCapabilities(
    Object.keys(rec(source.capabilities)).length > 0 ? source.capabilities : envelope.capabilities,
  );
  return {
    id,
    name: firstString(source.name, source.title, id),
    ...(firstString(source.description) ? { description: firstString(source.description) } : {}),
    ...(firstString(source.model) ? { model: firstString(source.model) } : {}),
    ...(latestVersion !== undefined && Number.isFinite(latestVersion) ? { latestVersion } : {}),
    ...(firstString(source.latestVersionId, source.latest_version_id, source.versionId, source.version_id)
      ? { latestVersionId: firstString(source.latestVersionId, source.latest_version_id, source.versionId, source.version_id) }
      : {}),
    ...(firstString(source.deploymentId, source.deployment_id)
      ? { deploymentId: firstString(source.deploymentId, source.deployment_id) }
      : {}),
    ...(firstString(source.status, source.state) ? { status: firstString(source.status, source.state) } : {}),
    capabilities,
    ...(typeof capabilities.evaluate === "boolean" ? { evaluate: capabilities.evaluate } : {}),
    ...(typeof capabilities.manageOnServer === "boolean" ? { manageOnServer: capabilities.manageOnServer } : {}),
    ...(count !== undefined && Number.isFinite(count) ? { toolCount: count } : {}),
    ...(names.length > 0 || (count !== undefined && Number.isFinite(count)) || available !== undefined
      ? {
          toolsSummary: {
            ...(count !== undefined && Number.isFinite(count) ? { count } : {}),
            names,
            ...(available !== undefined ? { available } : {}),
          },
        }
      : {}),
    tools: normalizedTools,
  };
}

export function normalizeConnectionAgentsResponse(raw: unknown): ConnectionAgentsResponse {
  const envelope = rec(raw);
  const connection = envelope.connection ? normalizeInstallDestination(envelope.connection) : null;
  const container = envelope.agents ?? raw;
  const agents = arr(container)
    .map((item) => normalizeConnectionAgentSummary(item))
    .filter((item): item is ConnectionAgentSummary => Boolean(item));
  return {
    ...(connection ? { connection } : {}),
    agents,
  };
}

/** Preserve legacy Target client fields while exposing only sanitized tool/capability fields. */
export function connectionAgentRecord(summary: ConnectionAgentSummary): Record<string, unknown> {
  return {
    id: summary.id,
    name: summary.name,
    ...(summary.description ? { description: summary.description } : {}),
    ...(summary.model ? { model: summary.model } : {}),
    ...(summary.latestVersion !== undefined ? { latestVersion: summary.latestVersion, latest_version: summary.latestVersion } : {}),
    ...(summary.latestVersionId ? { latestVersionId: summary.latestVersionId, latest_version_id: summary.latestVersionId, versionId: summary.latestVersionId } : {}),
    ...(summary.deploymentId ? { deploymentId: summary.deploymentId, deployment_id: summary.deploymentId } : {}),
    ...(summary.status ? { status: summary.status } : {}),
    capabilities: summary.capabilities,
    ...(summary.toolCount !== undefined ? { toolCount: summary.toolCount } : {}),
    ...(summary.toolsSummary ? { toolsSummary: summary.toolsSummary } : {}),
    ...(summary.tools.length > 0 ? { tools: summary.tools } : {}),
  };
}
