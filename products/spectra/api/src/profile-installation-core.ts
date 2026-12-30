import { createHash, randomUUID } from "node:crypto";
import {
  AgentServerClient,
  canonicalJsonValue,
  deployStoredProfile,
  destinationFacts,
  destinationFingerprint,
  normalizedUrlValue,
  preflightProfileDeploy,
  type AgentConnection,
  type AgentServerIdentity,
  type ArtifactStore,
  type DeployStoredProfileResult,
  type EvalStore,
  type ProfileDeployCheck,
  type ProfilePreflightResult,
  type StoredToolConfig,
} from "@kasitek/evals-core";
import type {
  JsonObject,
  ProfileDeploymentRecord,
  StoredAgentProfile,
  ToolBinding,
  WorkspaceConnectionRecord,
} from "@kasitek/evals-contracts";
import type { SpectraEvalStoreView } from "./environment-store.js";
import { toolCatalogueEntry } from "./tool-catalogue.js";

/* ------------------------------------------------------------------ errors */

export class ProfileInstallationError extends Error {
  readonly code: string;
  readonly details: Record<string, unknown>;

  constructor(message: string, code: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = "ProfileInstallationError";
    this.code = code;
    this.details = details;
  }
}

/* ------------------------------------------------------------------- types */

export type InstallationRequirementStatus =
  | "ready"
  | "choose_account"
  | "connect"
  | "reconnect"
  | "insufficient_permission"
  | "unsupported"
  | "skipped";

export type InstallationRequirementKind =
  | "tool"
  | "mcp_connection"
  | "mcp_catalogue"
  | "feature"
  | "credential"
  | "other";

export interface InstallationCapabilities {
  upgrade: boolean;
  rebind: boolean;
  uninstall: boolean;
  manageOnServer: boolean;
}

export interface InstallationDestination {
  connectionId: string;
  label: string;
  baseUrl?: string;
  tenantId?: string;
  principalId?: string;
  role?: string;
  serverVersion?: string;
  status: "ready" | "needs_setup" | "unauthorized" | "unavailable";
  health?: {
    status: "ok" | "error" | "unknown";
    checkedAt?: string;
    message?: string;
  };
  capabilities: InstallationCapabilities;
}

export interface InstallationRequirementSelection {
  destinationToolId: string;
  label?: string;
  accountId?: string;
  accountLabel?: string;
}

export interface InstallationRequirementOption {
  destinationToolId: string;
  label: string;
  accountId?: string;
  accountLabel?: string;
  status?: string;
  kind?: string;
  risk?: string;
  reason?: string;
}

export interface InstallationRequirementAction {
  kind: string;
  label?: string;
  url?: string;
  mcpConnectionId?: string;
  note?: string;
}

export interface InstallationRequirement {
  requirementId: string;
  kind: InstallationRequirementKind;
  label: string;
  toolName?: string;
  required: boolean;
  status: InstallationRequirementStatus;
  selected?: InstallationRequirementSelection;
  skipped?: boolean;
  options: InstallationRequirementOption[];
  action?: InstallationRequirementAction;
  detail?: string;
}

export interface InstallationPermission {
  id: string;
  requirementId: string;
  kind: InstallationRequirementKind;
  label: string;
  destinationToolId?: string;
  requiredGrants?: string[];
  requiresApproval?: boolean;
  accountLabel?: string;
}

export interface InstallationPermissionChange {
  requirementId: string;
  label: string;
  change: "added" | "removed" | "changed" | "unchanged";
  previous?: InstallationPermission;
  next?: InstallationPermission;
}

export interface ProfileInstallationReferences {
  profileId: string;
  profileRevision: number;
  connectionId: string;
  destinationId: string;
  tenantId: string;
  agentId: string;
  agentName: string;
  versionId?: string;
  version?: number;
  deploymentId?: string;
}

export interface ProfileInstallationRecord {
  schemaVersion: "1.0";
  id: string;
  workspaceId: string;
  profileId: string;
  profileRevision: number;
  contentHash: string;
  connectionId: string;
  destinationId: string;
  tenantId: string;
  principalId?: string;
  role?: string;
  serverVersion?: string;
  baseUrl: string;
  destinationLabel: string;
  agentId: string;
  deployedAgentName: string;
  versionId?: string;
  version?: number;
  deploymentId?: string;
  status: "installed";
  bindings: ToolBinding[];
  skippedToolConfigIds: string[];
  selectedToolIds: string[];
  permissions: InstallationPermission[];
  capabilities: InstallationCapabilities;
  references: ProfileInstallationReferences;
  idempotencyKey?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProfileInstallationAttemptRecord {
  schemaVersion: "1.0";
  keyHash: string;
  workspaceId: string;
  kind: "install" | "upgrade" | "rebind";
  status: "deploying" | "failed_before_deploy" | "failed_uncertain" | "succeeded";
  installationId?: string;
  deploymentId?: string;
  profileId: string;
  profileRevision: number;
  connectionId: string;
  destinationId?: string;
  idempotencyKey?: string;
  resultPreflight?: PreflightProfileInstallationResult;
  result?: DeployStoredProfileResult["result"];
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export type ProfileInstallationCheck = ProfileDeployCheck;

export interface PreflightProfileInstallationResult {
  ok: boolean;
  profileId: string;
  revision: number;
  contentHash: string;
  connectionId: string;
  destinationId?: string;
  destination: InstallationDestination;
  requirements: InstallationRequirement[];
  blockers: string[];
  warnings: string[];
  checks: ProfileInstallationCheck[];
  skippedToolConfigIds: string[];
  provisioning: false;
}

export interface ProfileInstallationChangePreview extends PreflightProfileInstallationResult {
  installation: ProfileInstallationRecord;
  permissionChanges: InstallationPermissionChange[];
  addedPermissions: InstallationPermission[];
  requiresApproval: boolean;
}

export interface ProfileInstallationMcpToolSummary {
  id: string;
  label: string;
  description?: string;
  status?: string;
}

export interface ProfileInstallationMcpConnectionSummary {
  id: string;
  label: string;
  status: string;
  tools: ProfileInstallationMcpToolSummary[];
}

export interface ResolvedInstallationDestination {
  destination: InstallationDestination;
  destinationId?: string;
  tools: InstallationRequirementOption[];
  mcpConnections: ProfileInstallationMcpConnectionSummary[];
  toolsAvailable: boolean;
  mcpAvailable: boolean;
}

export interface ResolveInstallationDestinationOptions {
  view: SpectraEvalStoreView;
  connectionId: string;
  client: AgentServerClient;
}

export interface PreflightProfileInstallationOptions {
  view: SpectraEvalStoreView;
  profileId: string;
  revision?: number;
  connectionId: string;
  client: AgentServerClient;
  artifacts?: ArtifactStore;
  credentials?: Record<string, string>;
  selections?: Record<string, string>;
  skippedToolConfigIds?: string[];
}

export interface InstallProfileOptions extends PreflightProfileInstallationOptions {
  idempotencyKey?: string;
  actor?: string;
  onProgress?: (event: unknown) => void;
}

export interface InstallProfileResult {
  installation: ProfileInstallationRecord;
  deployment: ProfileDeploymentRecord;
  preflight: PreflightProfileInstallationResult;
  result: DeployStoredProfileResult["result"];
}

export interface InstallationChangeOptions
  extends Omit<PreflightProfileInstallationOptions, "profileId" | "connectionId" | "revision"> {
  installationId: string;
  revision?: number;
  connectionId?: string;
}

export interface ApplyInstallationChangeOptions extends InstallationChangeOptions {
  approvedPermissions?: string[];
  idempotencyKey?: string;
  actor?: string;
  onProgress?: (event: unknown) => void;
}

export interface ApplyInstallationChangeResult {
  installation: ProfileInstallationRecord;
  deployment: ProfileDeploymentRecord;
  preflight: PreflightProfileInstallationResult;
  result: DeployStoredProfileResult["result"];
  permissionChanges: InstallationPermissionChange[];
  addedPermissions: InstallationPermission[];
}

export interface ListProfileInstallationsFilter {
  profileId?: string;
  connectionId?: string;
  destinationId?: string;
  status?: ProfileInstallationRecord["status"];
  limit?: number;
}

/* --------------------------------------------------------------- internals */

const AUTH_ERROR = /HTTP (401|403)|unauthori[sz]ed|forbidden|invalid.*token|auth/i;

interface RawDestinationTool {
  row: Record<string, unknown>;
  facts: ReturnType<typeof destinationFacts>;
  fingerprint: string;
  option: InstallationRequirementOption;
  requiredGrants: string[];
  requiresApproval: boolean;
  risk?: string;
}

interface RawDestinationMcp {
  row: Record<string, unknown>;
  id: string;
  label: string;
  status: string;
}

interface RawDestinationInventory {
  connection: WorkspaceConnectionRecord;
  endpoint: string;
  destination: InstallationDestination;
  destinationId?: string;
  identity?: AgentServerIdentity;
  toolsAvailable: boolean;
  toolsError?: string;
  tools: RawDestinationTool[];
  toolsById: Map<string, RawDestinationTool>;
  mcpAvailable: boolean;
  mcpError?: string;
  mcpConnections: RawDestinationMcp[];
  publicMcpConnections: ProfileInstallationMcpConnectionSummary[];
  agentsAvailable: boolean;
  agentsError?: string;
  agents: Array<{ id: string; name: string; latestVersion?: number; latestVersionId?: string; deploymentId?: string }>;
}

interface InstallationPlanInput {
  view: SpectraEvalStoreView;
  profileId: string;
  revision?: number;
  connectionId: string;
  client: AgentServerClient;
  artifacts?: ArtifactStore;
  credentials?: Record<string, string>;
  selections?: Record<string, string>;
  skippedToolConfigIds?: string[];
  existingInstallation?: ProfileInstallationRecord;
  installationId?: string;
  mode: "install" | "upgrade" | "rebind";
}

interface InstallationPlan {
  profile: StoredAgentProfile;
  revision: number;
  contentHash: string;
  connectionId: string;
  raw: RawDestinationInventory;
  requirements: InstallationRequirement[];
  blockers: string[];
  warnings: string[];
  checks: ProfileInstallationCheck[];
  bindings: ToolBinding[];
  selectedToolIds: string[];
  skippedToolConfigIds: string[];
  permissions: InstallationPermission[];
  effectiveProfile: StoredAgentProfile;
  plannedAgentName?: string;
  installationId?: string;
  existingInstallation?: ProfileInstallationRecord;
  ok: boolean;
}

const BLOCKED_GLOBAL_CLIENT_METHODS = new Set([
  "saveProviderConfig",
  "testProvider",
  "saveWebSearch",
  "testWebSearch",
  "createMcpConnection",
  "deleteMcpConnection",
  "discoverMcpConnection",
  "startMcpOAuth",
  "createTool",
]);

const installationLocks = new Map<string, Promise<unknown>>();

function nowIso(): string {
  return new Date().toISOString();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function hashHex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function normalizeEndpoint(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  try {
    const url = new URL(trimmed);
    if (url.username || url.password) return `${url.origin}${url.pathname}`.replace(/\/+$/, "");
    return `${url.origin}${url.pathname}`.replace(/\/+$/, "");
  } catch {
    return trimmed.replace(/\/+$/, "");
  }
}

export function destinationIdentityKey(endpoint: string, tenantId: string): string {
  const normalizedEndpoint = normalizeEndpoint(endpoint);
  const digest = hashHex(`${normalizedEndpoint}\n${tenantId}`).slice(0, 24);
  return `agent-server:${tenantId}:${digest}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isAuthError(error: unknown): boolean {
  return AUTH_ERROR.test(errorMessage(error));
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((entry): entry is string => typeof entry === "string").map((entry) => entry.trim()).filter(Boolean))];
}

function toolSlug(name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 32);
  return slug || "mcp";
}

function materializedToolId(tools: RawDestinationTool[], connectionId: string, connectionName: string): string {
  const byConnection = tools.find((tool) => {
    const config = isRecord(tool.row.config) ? tool.row.config : {};
    const mcp = isRecord(config.mcp) ? config.mcp : {};
    return text(mcp.connectionId) === connectionId;
  });
  if (byConnection?.facts.id) return byConnection.facts.id;
  const byName = tools.find((tool) => tool.facts.name === `mcp_${toolSlug(connectionName)}`);
  return byName?.facts.id ?? "";
}

function safeToolStatus(row: Record<string, unknown>): string {
  if (row.enabled === false) return "unsupported";
  const status = text(row.status).toLowerCase();
  if (status === "needs_auth" || status === "revoked" || status === "expired") return "reconnect";
  if (status === "disabled" || status === "error" || status === "unsupported") return "unsupported";
  if (status === "needs_setup" || status === "pending") return "needs_setup";
  return "ready";
}

function destinationToolAvailabilityIssue(
  raw: RawDestinationInventory,
  destinationTool: RawDestinationTool,
): { status: InstallationRequirementStatus; detail: string; action: InstallationRequirementAction } | null {
  const status = destinationTool.option.status;
  if (!status || status === "ready") return null;
  if (status === "reconnect") {
    const config = isRecord(destinationTool.row.config) ? destinationTool.row.config : {};
    const mcp = isRecord(config.mcp) ? config.mcp : {};
    const mcpConnectionId = text(mcp.connectionId);
    return {
      status: "reconnect",
      detail: `Destination tool ${destinationTool.facts.id} requires re-authorization or reconnection on this server.`,
      action: mcpConnectionId
        ? { kind: "reconnect", label: "Reconnect tool", mcpConnectionId }
        : { kind: "manage_on_server", label: "Reconnect on server", ...(raw.endpoint ? { url: raw.endpoint } : {}) },
    };
  }
  if (status === "needs_setup") {
    return {
      status: "connect",
      detail: `Destination tool ${destinationTool.facts.id} is not finished setting up on this server.`,
      action: { kind: "manage_on_server", label: "Finish tool setup", ...(raw.endpoint ? { url: raw.endpoint } : {}) },
    };
  }
  return {
    status: "unsupported",
    detail: `Destination tool ${destinationTool.facts.id} is disabled or unsupported on this server.`,
    action: { kind: "choose_account", label: "Choose another tool" },
  };
}

function safeToolOption(row: Record<string, unknown>, facts: ReturnType<typeof destinationFacts>, reason?: string): InstallationRequirementOption {
  return {
    destinationToolId: facts.id,
    label: facts.name || facts.id,
    ...(typeof row.accountId === "string" && row.accountId ? { accountId: row.accountId } : {}),
    ...(typeof row.accountLabel === "string" && row.accountLabel ? { accountLabel: row.accountLabel } : {}),
    status: safeToolStatus(row),
    ...(facts.kind ? { kind: facts.kind } : {}),
    ...(typeof row.risk === "string" && row.risk ? { risk: row.risk } : {}),
    ...(reason ? { reason } : {}),
  };
}

function rawTool(row: Record<string, unknown>): RawDestinationTool | undefined {
  const facts = destinationFacts(row);
  if (!facts.id) return undefined;
  return {
    row,
    facts,
    fingerprint: destinationFingerprint(facts),
    option: safeToolOption(row, facts),
    requiredGrants: stringArray(row.requiredGrants),
    requiresApproval: row.requiresApproval === true,
    ...(typeof row.risk === "string" && row.risk ? { risk: row.risk } : {}),
  };
}

function healthSummary(ok: boolean, message?: string): InstallationDestination["health"] {
  return {
    status: ok ? "ok" : "error",
    checkedAt: nowIso(),
    ...(ok ? {} : { message: message ?? "health check failed" }),
  };
}

function normalizeMcpConnection(row: Record<string, unknown>): RawDestinationMcp | undefined {
  const id = text(row.id);
  if (!id) return undefined;
  const name = text(row.name) || id;
  const status = text(row.status) || "unknown";
  return { row, id, label: name, status };
}

function mcpCatalogueId(row: Record<string, unknown>): string {
  return text(row.catalogue_id) || text(row.catalogueId);
}

function safeMcpTools(rows: Array<Record<string, unknown>>): ProfileInstallationMcpToolSummary[] {
  const out: ProfileInstallationMcpToolSummary[] = [];
  for (const row of rows) {
    const id = text(row.id) || text(row.name);
    if (!id) continue;
    out.push({
      id,
      label: text(row.name) || id,
      ...(text(row.description) ? { description: text(row.description) } : {}),
      ...(text(row.status) ? { status: text(row.status) } : {}),
    });
  }
  return out;
}

async function readDestinationInventory(
  view: SpectraEvalStoreView,
  connectionId: string,
  client: AgentServerClient,
): Promise<RawDestinationInventory> {
  const connection = await view.getWorkspaceConnection(connectionId);
  if (!connection) {
    throw new ProfileInstallationError(`Workspace connection ${connectionId} was not found`, "CONNECTION_NOT_FOUND");
  }
  if (connection.kind !== "agent-server") {
    throw new ProfileInstallationError(`Workspace connection ${connectionId} is ${connection.kind}, not an agent-server`, "CONNECTION_KIND_MISMATCH");
  }
  const endpoint = normalizeEndpoint(connection.destination ?? "");
  const destination: InstallationDestination = {
    connectionId,
    label: connection.name || connectionId,
    ...(endpoint ? { baseUrl: endpoint } : {}),
    status: "needs_setup",
    capabilities: { upgrade: false, rebind: false, uninstall: false, manageOnServer: Boolean(endpoint) },
  };

  let healthOk = false;
  try {
    const health = await client.health();
    healthOk = health.ok === true;
    destination.health = healthSummary(healthOk, health.ok ? undefined : "server health check failed");
  } catch {
    destination.health = healthSummary(false, "server health check failed");
  }

  let identity: AgentServerIdentity | undefined;
  try {
    identity = await client.identity();
  } catch (error) {
    destination.status = isAuthError(error) ? "unauthorized" : "unavailable";
    destination.health = destination.health ?? healthSummary(false, isAuthError(error) ? "server authorization failed" : "server unavailable");
    return {
      connection,
      endpoint,
      destination,
      toolsAvailable: false,
      toolsError: errorMessage(error),
      tools: [],
      toolsById: new Map(),
      mcpAvailable: false,
      mcpError: errorMessage(error),
      mcpConnections: [],
      publicMcpConnections: [],
      agentsAvailable: false,
      agentsError: errorMessage(error),
      agents: [],
    };
  }

  const destinationId = destinationIdentityKey(endpoint, identity.tenantId);
  const canWrite = identity.role === "admin" || identity.grants.some((grant) => grant === "agents:write" || grant === "agents:*");
  destination.tenantId = identity.tenantId;
  destination.principalId = identity.principalId;
  destination.role = identity.role;
  if (identity.serverVersion) destination.serverVersion = identity.serverVersion;
  destination.status = endpoint ? "ready" : "needs_setup";
  destination.capabilities = {
    upgrade: canWrite,
    rebind: canWrite,
    uninstall: false,
    manageOnServer: Boolean(endpoint),
  };

  const [toolsResult, mcpResult, agentsResult] = await Promise.allSettled([
    client.tools(),
    client.mcpConnections(),
    client.agents(),
  ]);

  let tools: RawDestinationTool[] = [];
  let toolsAvailable = false;
  let toolsError: string | undefined;
  if (toolsResult.status === "fulfilled") {
    toolsAvailable = true;
    tools = toolsResult.value.map(rawTool).filter((entry): entry is RawDestinationTool => Boolean(entry));
  } else {
    toolsError = errorMessage(toolsResult.reason);
  }

  let mcpConnections: RawDestinationMcp[] = [];
  let publicMcpConnections: ProfileInstallationMcpConnectionSummary[] = [];
  let mcpAvailable = false;
  let mcpError: string | undefined;
  if (mcpResult.status === "fulfilled") {
    mcpAvailable = true;
    mcpConnections = mcpResult.value
      .map(normalizeMcpConnection)
      .filter((entry): entry is RawDestinationMcp => Boolean(entry));
    publicMcpConnections = await Promise.all(
      mcpConnections.map(async (entry) => {
        let toolRows: Array<Record<string, unknown>> = [];
        if (entry.status === "connected") {
          toolRows = await client.mcpConnectionTools(entry.id).catch(() => []);
        }
        return {
          id: entry.id,
          label: entry.label,
          status: entry.status,
          tools: safeMcpTools(toolRows),
        };
      }),
    );
  } else {
    mcpError = errorMessage(mcpResult.reason);
  }

  let agentsAvailable = false;
  let agentsError: string | undefined;
  let agents: RawDestinationInventory["agents"] = [];
  if (agentsResult.status === "fulfilled") {
    agentsAvailable = true;
    agents = agentsResult.value.map((agent) => ({
      id: agent.id,
      name: agent.name,
      ...(agent.latestVersion !== undefined ? { latestVersion: agent.latestVersion } : {}),
      ...(agent.latestVersionId ? { latestVersionId: agent.latestVersionId } : {}),
      ...(agent.deploymentId ? { deploymentId: agent.deploymentId } : {}),
    }));
  } else {
    agentsError = errorMessage(agentsResult.reason);
  }

  return {
    connection,
    endpoint,
    destination,
    destinationId,
    identity,
    toolsAvailable,
    ...(toolsError ? { toolsError } : {}),
    tools,
    toolsById: new Map(tools.map((entry) => [entry.facts.id, entry])),
    mcpAvailable,
    ...(mcpError ? { mcpError } : {}),
    mcpConnections,
    publicMcpConnections,
    agentsAvailable,
    ...(agentsError ? { agentsError } : {}),
    agents,
  };
}

export async function resolveInstallationDestination(
  options: ResolveInstallationDestinationOptions,
): Promise<ResolvedInstallationDestination> {
  const raw = await readDestinationInventory(options.view, options.connectionId, options.client);
  return {
    destination: raw.destination,
    ...(raw.destinationId ? { destinationId: raw.destinationId } : {}),
    tools: raw.tools.map((entry) => entry.option),
    mcpConnections: raw.publicMcpConnections,
    toolsAvailable: raw.toolsAvailable,
    mcpAvailable: raw.mcpAvailable,
  };
}

function syntheticConnection(raw: RawDestinationInventory): AgentConnection {
  const identity = raw.identity;
  const timestamp = raw.connection.createdAt ?? nowIso();
  return {
    id: raw.destinationId ?? `connection:${raw.connection.id}`,
    label: raw.connection.name || raw.connection.id,
    baseUrl: raw.endpoint,
    apiKey: "",
    authType: raw.connection.authType === "oauth" ? "oauth" : "apiKey",
    ...(identity?.tenantId ? { tenantId: identity.tenantId } : {}),
    ...(identity?.principalId ? { principalId: identity.principalId } : {}),
    ...(identity?.role ? { role: identity.role } : {}),
    ...(identity?.serverVersion ? { serverVersion: identity.serverVersion } : {}),
    createdAt: timestamp,
    updatedAt: raw.connection.updatedAt ?? timestamp,
  };
}

function readOnlyGlobalClient(client: AgentServerClient): AgentServerClient {
  return new Proxy(client, {
    get(target, property) {
      if (typeof property === "string" && BLOCKED_GLOBAL_CLIENT_METHODS.has(property)) {
        return async () => {
          throw new Error(`profile installation does not configure server global ${property}`);
        };
      }
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

function unavailableArtifacts(): ArtifactStore {
  return {
    put: async () => {
      throw new ProfileInstallationError("Profile installation has no artifact store configured", "INSTALLATION_ARTIFACTS_UNAVAILABLE");
    },
    get: async (key: string) => {
      throw new ProfileInstallationError(
        `Artifact ${key} is unavailable: profile installation has no artifact store configured`,
        "INSTALLATION_ARTIFACTS_UNAVAILABLE",
      );
    },
    list: async () => [],
    remove: async () => undefined,
    uri: (key: string) => key,
  };
}

function installationEvalStore(view: SpectraEvalStoreView, effectiveProfile: StoredAgentProfile): EvalStore {
  const wrapper = new Proxy(view as unknown as Record<PropertyKey, unknown>, {
    get(target, property) {
      if (property === "getAgentProfile") {
        return async (profileId: string, revision?: number) => {
          if (profileId === effectiveProfile.id && (revision === undefined || revision === effectiveProfile.revision)) {
            return effectiveProfile;
          }
          return view.getAgentProfile(profileId, revision);
        };
      }
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return wrapper as unknown as EvalStore;
}

function latestAgentMetadata(detail: Record<string, unknown>): Record<string, unknown> | undefined {
  const versions = Array.isArray(detail.versions) ? detail.versions.filter(isRecord) : [];
  const latest = versions.sort((a, b) => Number(b.version ?? 0) - Number(a.version ?? 0))[0];
  const config = isRecord(latest?.config) ? latest.config : isRecord(detail.config) ? detail.config : undefined;
  return config && isRecord(config.metadata) ? config.metadata : undefined;
}

async function verifyOwnedAgent(
  client: AgentServerClient,
  raw: RawDestinationInventory,
  installation: ProfileInstallationRecord,
  profileId: string,
): Promise<{ ok: boolean; detail?: string }> {
  if (!raw.agentsAvailable) {
    return { ok: false, detail: "Destination agents could not be read; ownership could not be verified." };
  }
  const matching = raw.agents.filter((agent) => agent.name === installation.deployedAgentName);
  const foreign = matching.filter((agent) => agent.id !== installation.agentId);
  if (foreign.length > 0) {
    return { ok: false, detail: `Another destination agent uses installation name ${installation.deployedAgentName}; refusing to overwrite it.` };
  }
  if (!matching.some((agent) => agent.id === installation.agentId)) {
    return { ok: false, detail: `Installation-owned agent ${installation.agentId} (${installation.deployedAgentName}) was not found on this destination.` };
  }
  let detail: Record<string, unknown>;
  try {
    detail = await client.agent(installation.agentId);
  } catch (error) {
    return { ok: false, detail: `Installation-owned agent could not be verified: ${errorMessage(error)}` };
  }
  const metadata = latestAgentMetadata(detail);
  if (!metadata) {
    return { ok: false, detail: "Installation-owned agent has no ownership metadata; refusing to modify it." };
  }
  if (typeof metadata.spectraInstallationId === "string" && metadata.spectraInstallationId !== installation.id) {
    return { ok: false, detail: "Destination agent belongs to a different Spectra installation; refusing to modify it." };
  }
  if (typeof metadata.evalProfileId === "string" && metadata.evalProfileId !== profileId) {
    return { ok: false, detail: "Destination agent belongs to a different profile; refusing to modify it." };
  }
  if (typeof metadata.spectraInstallationId !== "string" && typeof metadata.evalProfileId !== "string") {
    return { ok: false, detail: "Destination agent has no recognized ownership metadata; refusing to modify it." };
  }
  return { ok: true };
}

function permissionId(permission: Omit<InstallationPermission, "id">): string {
  return `perm_${hashHex(canonicalJsonValue({
    requirementId: permission.requirementId,
    kind: permission.kind,
    destinationToolId: permission.destinationToolId ?? null,
    requiredGrants: [...(permission.requiredGrants ?? [])].sort(),
    requiresApproval: permission.requiresApproval === true,
  })).slice(0, 24)}`;
}

function makePermission(input: Omit<InstallationPermission, "id">): InstallationPermission {
  return { id: permissionId(input), ...input };
}

function sourceComparisonFailure(source: StoredToolConfig, destination: RawDestinationTool): string | undefined {
  if (destination.facts.name !== source.name) return `destination tool name does not match ${source.name}`;
  if (destination.facts.kind && destination.facts.kind !== source.kind) return `destination tool kind does not match ${source.kind}`;
  if (canonicalJsonValue(destination.facts.schema) !== canonicalJsonValue(source.inputSchema)) {
    return `destination tool schema does not match ${source.name}`;
  }
  const sourceUrl = normalizedUrlValue(source.url);
  if (sourceUrl && destination.facts.url && sourceUrl !== destination.facts.url) {
    return `destination tool origin does not match ${source.name}`;
  }
  const sourceHasCredentials = Object.keys(source.encryptedCredentials ?? {}).length > 0;
  if (sourceHasCredentials !== destination.facts.hasCredentialBinding) {
    return `destination credential binding does not match ${source.name}`;
  }
  return undefined;
}

function isRequirementReady(requirement: InstallationRequirement): boolean {
  return requirement.status === "ready" || requirement.status === "skipped";
}

function addUnique(list: string[], value: string): void {
  if (!list.includes(value)) list.push(value);
}

async function buildInstallationPlanCore(
  input: InstallationPlanInput,
  resolved: {
    profile: StoredAgentProfile;
    raw: RawDestinationInventory;
    existingInstallation?: ProfileInstallationRecord;
    plannedAgentName?: string;
    requirements: InstallationRequirement[];
    blockers: string[];
    warnings: string[];
    bindings: ToolBinding[];
    selectedToolIds: string[];
    skippedToolConfigIds: string[];
    permissions: InstallationPermission[];
  },
): Promise<InstallationPlan> {
  const { profile, raw, existingInstallation } = resolved;
  const toolConfigIds = stringArray(profile.agent.toolConfigIds);
  const skippedSet = new Set(resolved.skippedToolConfigIds);
  const activeToolConfigIds = toolConfigIds.filter((id) => !skippedSet.has(id));
  const selectedToolRefIds = resolved.requirements
    .filter((req) => req.kind === "tool" && req.requirementId.startsWith("toolRef:") && req.status === "ready" && req.selected)
    .map((req) => req.selected!.destinationToolId);
  const effectiveAgent = {
    ...profile.agent,
    name: resolved.plannedAgentName ?? profile.agent.name,
    ...(activeToolConfigIds.length > 0 ? { toolConfigIds: activeToolConfigIds } : {}),
    ...(resolved.bindings.length > 0 ? { toolBindings: resolved.bindings } : {}),
    metadata: {
      ...(profile.agent.metadata ?? {}),
      ...(input.installationId ? { spectraInstallationId: input.installationId } : {}),
    } as JsonObject,
  };
  if (activeToolConfigIds.length === 0) delete (effectiveAgent as { toolConfigIds?: string[] }).toolConfigIds;
  if (resolved.bindings.length === 0) delete (effectiveAgent as { toolBindings?: ToolBinding[] }).toolBindings;
  const effectiveProfile: StoredAgentProfile = {
    ...profile,
    agent: effectiveAgent,
    requires: {
      ...(profile.requires ?? {}),
      features: profile.requires?.features ?? [],
      toolRefs: selectedToolRefIds,
    },
  };

  const blockers = [...resolved.blockers];
  const warnings = [...resolved.warnings];
  const checks: ProfileInstallationCheck[] = [];
  const runtimeKind = text(profile.agent.metadata?.spectraRuntimeKind);
  if (runtimeKind === "agno") {
    addUnique(blockers, "Agno profiles use the separate Agno AgentOS installer and cannot be installed on an Agent Server.");
  }

  if (raw.destination.status !== "ready" || !raw.destinationId) {
    if (raw.destination.status === "unauthorized") {
      addUnique(blockers, "Destination server authorization failed; reconnect the workspace connection.");
    } else if (raw.destination.status === "unavailable") {
      addUnique(blockers, "Destination server is unavailable; check the server connection.");
    } else {
      addUnique(blockers, "Destination server is not ready for profile installation.");
    }
    checks.push({ name: "server", ok: raw.destination.health?.status === "ok", detail: raw.destination.health?.message ?? raw.destination.status });
    checks.push({ name: "identity", ok: false, detail: "Destination server identity is unavailable" });
  } else if (!raw.destination.capabilities.upgrade || !raw.destination.capabilities.rebind) {
    addUnique(blockers, "Server identity does not grant permission to deploy or update agents.");
    checks.push({ name: "identity", ok: false, detail: "Missing agent write permission" });
  } else {
    checks.push({ name: "identity", ok: true, detail: `${raw.destination.tenantId ?? "unknown"} · ${raw.destination.principalId ?? "unknown"}` });
  }

  if (!raw.agentsAvailable) {
    if (existingInstallation) {
      addUnique(blockers, "Destination agents could not be read; installation ownership could not be verified.");
    } else {
      addUnique(blockers, "Destination agents could not be read; refusing to install without an ownership check.");
    }
  }

  for (const requirement of resolved.requirements) {
    if (!isRequirementReady(requirement)) {
      addUnique(blockers, `${requirement.requirementId}: ${requirement.detail ?? requirement.status}`);
    }
  }

  if (raw.destination.status === "ready" && raw.destinationId && runtimeKind !== "agno") {
    const safeClient = readOnlyGlobalClient(input.client);
    const artifacts = input.artifacts ?? unavailableArtifacts();
    try {
      const corePreflight: ProfilePreflightResult = await preflightProfileDeploy({
        stored: effectiveProfile,
        connection: syntheticConnection(raw),
        artifacts,
        credentials: input.credentials,
        client: safeClient,
        store: installationEvalStore(input.view, effectiveProfile),
      });
      const filteredChecks = raw.toolsAvailable
        ? corePreflight.checks
        : corePreflight.checks.filter((check) => check.name !== "toolRefs" && !check.name.startsWith("toolConfig:"));
      checks.push(...filteredChecks);
      if (!raw.toolsAvailable) {
        checks.push({ name: "tools", ok: false, detail: "Destination tool catalog is inaccessible (unavailable or insufficient permission), not empty" });
      }
      for (const check of corePreflight.checks) {
        if (!check.ok) addUnique(blockers, `${check.name}: ${check.detail}`);
      }
      if (!corePreflight.ok && raw.toolsAvailable) {
        // Failed checks were added above; guard against a future check without detail.
        if (!corePreflight.checks.some((check) => !check.ok)) {
          addUnique(blockers, "Bundled profile preflight failed");
        }
      }
    } catch (error) {
      checks.push({ name: "preflight", ok: false, detail: errorMessage(error) });
      addUnique(blockers, `preflight: ${errorMessage(error)}`);
    }
  }

  const uniqueBlockers = [...new Set(blockers)];
  const uniqueWarnings = [...new Set(warnings)];
  return {
    profile,
    revision: profile.revision,
    contentHash: profile.contentHash,
    connectionId: input.connectionId,
    raw,
    requirements: resolved.requirements,
    blockers: uniqueBlockers,
    warnings: uniqueWarnings,
    checks,
    bindings: resolved.bindings,
    selectedToolIds: [...new Set(resolved.selectedToolIds)],
    skippedToolConfigIds: resolved.skippedToolConfigIds,
    permissions: resolved.permissions,
    effectiveProfile,
    ...(resolved.plannedAgentName ? { plannedAgentName: resolved.plannedAgentName } : {}),
    ...(input.installationId ? { installationId: input.installationId } : {}),
    ...(existingInstallation ? { existingInstallation } : {}),
    ok: uniqueBlockers.length === 0 && checks.every((check) => check.ok) && raw.destination.status === "ready",
  };
}

function requirementSelection(
  raw: RawDestinationInventory,
  destinationToolId: string,
): InstallationRequirementSelection {
  const found = raw.toolsById.get(destinationToolId);
  return {
    destinationToolId,
    ...(found ? { label: found.facts.name || found.facts.id } : {}),
    ...(found?.option.accountId ? { accountId: found.option.accountId } : {}),
    ...(found?.option.accountLabel ? { accountLabel: found.option.accountLabel } : {}),
  };
}

function unresolvedToolStatus(raw: RawDestinationInventory): InstallationRequirementStatus {
  if (raw.destination.status === "unauthorized" || (raw.toolsError && isAuthError(raw.toolsError))) {
    return "insufficient_permission";
  }
  if (!raw.toolsAvailable) return "reconnect";
  return raw.tools.length > 0 ? "choose_account" : "connect";
}

function generatePlannedAgentName(
  baseName: string,
  raw: RawDestinationInventory,
  workspaceId: string,
  profileId: string,
): { name: string; collided: boolean } {
  const existingNames = new Set(raw.agents.map((agent) => agent.name));
  if (!existingNames.has(baseName)) return { name: baseName, collided: false };
  const suffix = hashHex(`${workspaceId}\n${profileId}\n${raw.destinationId ?? raw.endpoint}`).slice(0, 8);
  let candidate = `${baseName} [spectra ${suffix}]`;
  let counter = 2;
  while (existingNames.has(candidate)) {
    candidate = `${baseName} [spectra ${suffix} ${counter}]`;
    counter += 1;
  }
  return { name: candidate, collided: true };
}

async function buildInstallationPlan(input: InstallationPlanInput): Promise<InstallationPlan> {
  const profile = await input.view.getAgentProfile(input.profileId, input.revision);
  if (!profile) {
    throw new ProfileInstallationError(
      `Agent profile ${input.profileId}${input.revision !== undefined ? ` revision ${input.revision}` : ""} was not found`,
      "PROFILE_NOT_FOUND",
    );
  }
  const raw = await readDestinationInventory(input.view, input.connectionId, input.client);
  const blockers: string[] = [];
  const warnings: string[] = [];
  const requirements: InstallationRequirement[] = [];
  const bindings: ToolBinding[] = [];
  const selectedToolIds: string[] = [];
  const permissions: InstallationPermission[] = [];
  const existingInstallation = input.existingInstallation;
  const skippedInput = stringArray(input.skippedToolConfigIds ?? existingInstallation?.skippedToolConfigIds);
  const skippedSet = new Set(skippedInput);
  const toolConfigIds = stringArray(profile.agent.toolConfigIds);
  const toolRefs = stringArray(profile.requires?.toolRefs);
  const skippedToolConfigIds = toolConfigIds.filter((id) => skippedSet.has(id));
  for (const id of skippedInput) {
    if (!toolConfigIds.includes(id)) warnings.push(`Skipped tool config ${id} is not present in this profile revision.`);
  }
  for (const unknownCatalogueId of stringArray(profile.agent.metadata?.spectraUnknownToolCatalogueIds)) {
    const requirementId = `toolCatalogue:${unknownCatalogueId}`;
    const detail = `Tool catalogue selection ${unknownCatalogueId} is not available in this Spectra catalogue version; update the profile tool selection.`;
    requirements.push({
      requirementId,
      kind: "tool",
      label: unknownCatalogueId,
      required: true,
      status: "unsupported",
      options: [],
      detail,
      action: { kind: "manual_setup", label: "Update profile tools" },
    });
    addUnique(blockers, `${requirementId}: ${detail}`);
  }

  const installationId = input.installationId ?? existingInstallation?.id;
  if (!existingInstallation && input.mode === "install" && raw.destinationId) {
    const existing = await input.view.listProfileInstallations({
      profileId: profile.id,
      destinationId: raw.destinationId,
    });
    const installed = existing.find((record) => record.status === "installed");
    if (installed) {
      addUnique(blockers, `Profile ${profile.id} is already installed on this destination (${installed.id}); use upgrade or rebind.`);
    }
  }

  // Ownership and installation-owned agent naming.
  const baseAgentName = profile.agent.name || profile.title || profile.id;
  let plannedAgentName = baseAgentName;
  if (existingInstallation) {
    plannedAgentName = existingInstallation.deployedAgentName || baseAgentName;
    const ownership = await verifyOwnedAgent(input.client, raw, existingInstallation, profile.id);
    if (!ownership.ok) {
      addUnique(blockers, ownership.detail ?? "Installation-owned agent could not be verified.");
    }
  } else if (raw.agentsAvailable) {
    const planned = generatePlannedAgentName(baseAgentName, raw, input.view.workspaceId, profile.id);
    plannedAgentName = planned.name;
    if (planned.collided) {
      warnings.push(
        `Existing destination agent ${baseAgentName} is not owned by this installation and will not be modified; installing as ${plannedAgentName}.`,
      );
    }
  } else {
    plannedAgentName = baseAgentName;
  }

  const baselineSelections = new Map<string, string>();
  if (existingInstallation) {
    for (const permission of existingInstallation.permissions ?? []) {
      if (permission.destinationToolId) baselineSelections.set(permission.requirementId, permission.destinationToolId);
    }
    for (const binding of existingInstallation.bindings ?? []) {
      baselineSelections.set(`toolConfig:${binding.toolConfigId}`, binding.destinationToolId);
    }
  }
  const explicitSelections = input.selections ?? {};

  const toolOptionList = (): InstallationRequirementOption[] => raw.tools.map((entry) => entry.option);

  /* --------------------------------------------------------- toolConfigIds */
  for (const toolConfigId of toolConfigIds) {
    const requirementId = `toolConfig:${toolConfigId}`;
    const skipped = skippedSet.has(toolConfigId);
    const source = await input.view.getToolConfig(toolConfigId).catch(() => undefined);
    const label = source?.name ? `${source.name}` : toolConfigId;
    const options = toolOptionList();
    const baseRequirement = {
      requirementId,
      kind: "tool" as const,
      label,
      toolName: source?.name,
      required: false,
      options,
    };
    if (skipped) {
      requirements.push({
        ...baseRequirement,
        status: "skipped",
        skipped: true,
        detail: "Optional tool skipped by operator.",
      });
      continue;
    }
    if (!raw.toolsAvailable) {
      const auth = Boolean(raw.toolsError && (isAuthError(raw.toolsError) || raw.destination.status === "unauthorized"));
      const requirement: InstallationRequirement = {
        ...baseRequirement,
        status: auth ? "insufficient_permission" : "reconnect",
        detail: "Destination tool catalog is inaccessible; tool availability is unknown, not empty.",
        action: { kind: "reconnect", label: "Reconnect server" },
      };
      requirements.push(requirement);
      addUnique(blockers, `${requirementId}: ${requirement.detail}`);
      continue;
    }

    const previousBinding =
      (existingInstallation?.bindings ?? []).find((entry) => entry.toolConfigId === toolConfigId)
      ?? (profile.agent.toolBindings ?? []).find((entry) => entry.toolConfigId === toolConfigId);
    const explicit = explicitSelections[requirementId];
    const baseline = baselineSelections.get(requirementId);
    const candidateToolId = explicit ?? baseline ?? previousBinding?.destinationToolId;
    if (!candidateToolId) {
      const requirement: InstallationRequirement = {
        ...baseRequirement,
        status: options.length > 0 ? "choose_account" : "connect",
        detail: source
          ? `Select a server-owned tool for ${source.name}; name matches are never treated as permission.`
          : `Tool config ${toolConfigId} was not found in this workspace; select a destination tool or skip this optional tool.`,
        action: options.length > 0
          ? { kind: "choose_account", label: "Choose tool" }
          : { kind: "manage_on_server", label: "Set up tool on server", ...(raw.endpoint ? { url: raw.endpoint } : {}), note: "Create the destination tool, then refresh." },
      };
      requirements.push(requirement);
      addUnique(blockers, `${requirementId}: ${requirement.detail}`);
      continue;
    }

    const destinationTool = raw.toolsById.get(candidateToolId);
    if (!destinationTool) {
      const requirement: InstallationRequirement = {
        ...baseRequirement,
        status: "reconnect",
        selected: requirementSelection(raw, candidateToolId),
        detail: `Bound destination tool ${candidateToolId} is missing or revoked on this server; choose a current tool or rebind.`,
        action: { kind: "choose_account", label: "Choose tool" },
      };
      requirements.push(requirement);
      addUnique(blockers, `${requirementId}: ${requirement.detail}`);
      continue;
    }
    const availabilityIssue = destinationToolAvailabilityIssue(raw, destinationTool);
    if (availabilityIssue) {
      const requirement: InstallationRequirement = {
        ...baseRequirement,
        status: availabilityIssue.status,
        selected: requirementSelection(raw, candidateToolId),
        detail: availabilityIssue.detail,
        action: availabilityIssue.action,
      };
      requirements.push(requirement);
      addUnique(blockers, `${requirementId}: ${availabilityIssue.detail}`);
      continue;
    }
    const mismatch = source ? sourceComparisonFailure(source, destinationTool) : undefined;
    if (mismatch) {
      const requirement: InstallationRequirement = {
        ...baseRequirement,
        status: "choose_account",
        selected: requirementSelection(raw, candidateToolId),
        detail: mismatch,
        action: { kind: "choose_account", label: "Choose matching tool" },
      };
      requirements.push(requirement);
      addUnique(blockers, `${requirementId}: ${mismatch}`);
      continue;
    }
    if (!explicit && previousBinding) {
      if (previousBinding.destinationFingerprint && previousBinding.destinationFingerprint !== destinationTool.fingerprint) {
        const detail = `Destination tool ${candidateToolId} no longer matches the published binding fingerprint; choose the tool or rebind.`;
        const requirement: InstallationRequirement = {
          ...baseRequirement,
          status: "choose_account",
          selected: requirementSelection(raw, candidateToolId),
          detail,
          action: { kind: "choose_account", label: "Choose tool" },
        };
        requirements.push(requirement);
        addUnique(blockers, `${requirementId}: ${detail}`);
        continue;
      }
    }
    const prior = previousBinding && previousBinding.destinationToolId === candidateToolId && previousBinding.destinationFingerprint === destinationTool.fingerprint
      ? previousBinding
      : undefined;
    const binding: ToolBinding = prior ?? {
      toolConfigId,
      destinationToolId: destinationTool.facts.id,
      destinationFingerprint: destinationTool.fingerprint,
      state: "verified",
      ...(previousBinding?.destinationToolId && previousBinding.destinationToolId !== destinationTool.facts.id
        ? {
            previousDestinationToolId: previousBinding.destinationToolId,
            ...(previousBinding.destinationFingerprint ? { previousDestinationFingerprint: previousBinding.destinationFingerprint } : {}),
          }
        : {}),
      mappedAt: nowIso(),
    };
    bindings.push(binding);
    requirements.push({
      ...baseRequirement,
      status: "ready",
      selected: requirementSelection(raw, destinationTool.facts.id),
      detail: `Bound to server-owned tool ${destinationTool.facts.id}.`,
    });
    permissions.push(makePermission({
      requirementId,
      kind: "tool",
      label: source?.name ?? destinationTool.facts.name ?? label,
      destinationToolId: destinationTool.facts.id,
      ...(destinationTool.option.accountLabel ? { accountLabel: destinationTool.option.accountLabel } : {}),
      ...(destinationTool.requiredGrants.length > 0 ? { requiredGrants: destinationTool.requiredGrants } : {}),
      ...(destinationTool.requiresApproval ? { requiresApproval: true } : {}),
    }));
  }

  /* ------------------------------------------------------------- toolRefs */
  for (const toolRef of toolRefs) {
    const requirementId = `toolRef:${toolRef}`;
    const options = toolOptionList();
    const baseRequirement = {
      requirementId,
      kind: "tool" as const,
      label: toolRef,
      toolName: toolRef,
      required: true,
      options,
    };
    if (!raw.toolsAvailable) {
      const auth = Boolean(raw.toolsError && (isAuthError(raw.toolsError) || raw.destination.status === "unauthorized"));
      const requirement: InstallationRequirement = {
        ...baseRequirement,
        status: auth ? "insufficient_permission" : "reconnect",
        detail: "Destination tool catalog is inaccessible; required tool availability is unknown, not empty.",
        action: { kind: "reconnect", label: "Reconnect server" },
      };
      requirements.push(requirement);
      addUnique(blockers, `${requirementId}: ${requirement.detail}`);
      continue;
    }
    const candidateToolId = explicitSelections[requirementId] ?? baselineSelections.get(requirementId);
    if (!candidateToolId) {
      const requirement: InstallationRequirement = {
        ...baseRequirement,
        status: options.length > 0 ? "choose_account" : "connect",
        detail: options.length > 0
          ? `Select an existing server tool for ${toolRef}; name matches are never treated as permission.`
          : "No server-owned tools are available; connect or set up the required tool on the server.",
        action: options.length > 0
          ? { kind: "choose_account", label: "Choose tool" }
          : { kind: "connect", label: "Set up tool on server", ...(raw.endpoint ? { url: raw.endpoint } : {}), note: "Create the destination tool, then refresh." },
      };
      requirements.push(requirement);
      addUnique(blockers, `${requirementId}: ${requirement.detail}`);
      continue;
    }
    const destinationTool = raw.toolsById.get(candidateToolId);
    if (!destinationTool) {
      const requirement: InstallationRequirement = {
        ...baseRequirement,
        status: "reconnect",
        selected: requirementSelection(raw, candidateToolId),
        detail: `Selected destination tool ${candidateToolId} is missing or revoked on this server; choose a current tool.`,
        action: { kind: "choose_account", label: "Choose tool" },
      };
      requirements.push(requirement);
      addUnique(blockers, `${requirementId}: ${requirement.detail}`);
      continue;
    }
    const availabilityIssue = destinationToolAvailabilityIssue(raw, destinationTool);
    if (availabilityIssue) {
      const requirement: InstallationRequirement = {
        ...baseRequirement,
        status: availabilityIssue.status,
        selected: requirementSelection(raw, candidateToolId),
        detail: availabilityIssue.detail,
        action: availabilityIssue.action,
      };
      requirements.push(requirement);
      addUnique(blockers, `${requirementId}: ${availabilityIssue.detail}`);
      continue;
    }
    selectedToolIds.push(destinationTool.facts.id);
    requirements.push({
      ...baseRequirement,
      status: "ready",
      selected: requirementSelection(raw, destinationTool.facts.id),
      detail: `Mapped to server-owned tool ${destinationTool.facts.id}.`,
    });
    permissions.push(makePermission({
      requirementId,
      kind: "tool",
      label: toolRef,
      destinationToolId: destinationTool.facts.id,
      ...(destinationTool.option.accountLabel ? { accountLabel: destinationTool.option.accountLabel } : {}),
      ...(destinationTool.requiredGrants.length > 0 ? { requiredGrants: destinationTool.requiredGrants } : {}),
      ...(destinationTool.requiresApproval ? { requiresApproval: true } : {}),
    }));
  }

  /* ------------------------------------------------- mcpConnectionConfigIds */
  for (const mcpId of stringArray(profile.agent.mcpConnectionConfigIds)) {
    const requirementId = `mcpConnection:${mcpId}`;
    const baseRequirement = {
      requirementId,
      kind: "mcp_connection" as const,
      label: mcpId,
      required: true,
      options: [] as InstallationRequirementOption[],
    };
    if (!raw.mcpAvailable) {
      const auth = Boolean(raw.mcpError && (isAuthError(raw.mcpError) || raw.destination.status === "unauthorized"));
      const requirement: InstallationRequirement = {
        ...baseRequirement,
        status: auth ? "insufficient_permission" : "reconnect",
        detail: "Destination MCP connections are inaccessible; availability is unknown, not missing.",
        action: { kind: "reconnect", label: "Reconnect server" },
      };
      requirements.push(requirement);
      addUnique(blockers, `${requirementId}: ${requirement.detail}`);
      continue;
    }
    const row = raw.mcpConnections.find((entry) => entry.id === mcpId || mcpCatalogueId(entry.row) === mcpId);
    if (!row) {
      const requirement: InstallationRequirement = {
        ...baseRequirement,
        status: "connect",
        detail: `MCP connection ${mcpId} is not present on this server; connect it on the server first.`,
        action: { kind: "manage_on_server", label: "Connect MCP server", ...(raw.endpoint ? { url: raw.endpoint } : {}), note: "Connect the MCP server on this destination, then refresh." },
      };
      requirements.push(requirement);
      addUnique(blockers, `${requirementId}: ${requirement.detail}`);
      continue;
    }
    const status = row.status;
    if (status === "needs_auth") {
      const requirement: InstallationRequirement = {
        ...baseRequirement,
        label: row.label,
        status: "reconnect",
        detail: `MCP connection ${row.label} needs authorization on this server.`,
        action: { kind: "connect", label: "Reconnect MCP server", mcpConnectionId: row.id },
      };
      requirements.push(requirement);
      addUnique(blockers, `${requirementId}: ${requirement.detail}`);
      continue;
    }
    if (!["connected", "ready", "ok"].includes(status.toLowerCase()) && status !== "unknown") {
      const requirement: InstallationRequirement = {
        ...baseRequirement,
        label: row.label,
        status: "reconnect",
        detail: `MCP connection ${row.label} is ${status}; reconnect or enable it on this server.`,
        action: { kind: "manage_on_server", label: "Manage MCP connection", mcpConnectionId: row.id, ...(raw.endpoint ? { url: raw.endpoint } : {}) },
      };
      requirements.push(requirement);
      addUnique(blockers, `${requirementId}: ${requirement.detail}`);
      continue;
    }
    const toolId = raw.toolsAvailable ? materializedToolId(raw.tools, row.id, row.label) : "";
    if (raw.toolsAvailable && !toolId) {
      const requirement: InstallationRequirement = {
        ...baseRequirement,
        label: row.label,
        status: "connect",
        detail: `MCP connection ${row.label} has no materialized tool on this server; finish discovery on the server.`,
        action: { kind: "manage_on_server", label: "Finish MCP setup", mcpConnectionId: row.id, ...(raw.endpoint ? { url: raw.endpoint } : {}) },
      };
      requirements.push(requirement);
      addUnique(blockers, `${requirementId}: ${requirement.detail}`);
      continue;
    }
    requirements.push({
      ...baseRequirement,
      label: row.label,
      status: "ready",
      ...(toolId ? { selected: { destinationToolId: toolId, label: row.label } } : {}),
      detail: `MCP connection ${row.label} is available on this server.`,
    });
    permissions.push(makePermission({
      requirementId,
      kind: "mcp_connection",
      label: row.label,
      ...(toolId ? { destinationToolId: toolId } : {}),
    }));
  }

  /* ------------------------------------------------------- mcpCatalogueIds */
  for (const catalogueId of stringArray(profile.agent.mcpCatalogueIds)) {
    const requirementId = `mcpCatalogue:${catalogueId}`;
    const catalogueEntry = toolCatalogueEntry(`integration:${catalogueId}`);
    const catalogueLabel = catalogueEntry?.name ?? catalogueId;
    const baseRequirement = {
      requirementId,
      kind: "mcp_catalogue" as const,
      label: catalogueLabel,
      required: true,
      options: [] as InstallationRequirementOption[],
    };
    if (!raw.mcpAvailable) {
      const auth = Boolean(raw.mcpError && (isAuthError(raw.mcpError) || raw.destination.status === "unauthorized"));
      const requirement: InstallationRequirement = {
        ...baseRequirement,
        status: auth ? "insufficient_permission" : "reconnect",
        detail: "Destination MCP connections are inaccessible; catalogue availability is unknown, not missing.",
        action: { kind: "reconnect", label: "Reconnect server" },
      };
      requirements.push(requirement);
      addUnique(blockers, `${requirementId}: ${requirement.detail}`);
      continue;
    }
    const row = raw.mcpConnections.find((entry) => mcpCatalogueId(entry.row) === catalogueId);
    if (!row) {
      const requirement: InstallationRequirement = {
        ...baseRequirement,
        status: "connect",
        detail: `MCP catalogue integration ${catalogueLabel} (${catalogueId}) is not connected on this server.`,
        action: { kind: "connect", label: "Connect catalogue MCP", ...(raw.endpoint ? { url: raw.endpoint } : {}), note: "Connect and finish setup on the destination server." },
      };
      requirements.push(requirement);
      addUnique(blockers, `${requirementId}: ${requirement.detail}`);
      continue;
    }
    if (row.status !== "connected") {
      const requirement: InstallationRequirement = {
        ...baseRequirement,
        label: row.label,
        status: row.status === "needs_auth" || row.status === "error" ? "reconnect" : "connect",
        detail: `MCP catalogue connection ${row.label} is ${row.status}; finish connecting or discovery on this server.`,
        action: { kind: "manage_on_server", label: "Finish MCP setup", mcpConnectionId: row.id, ...(raw.endpoint ? { url: raw.endpoint } : {}) },
      };
      requirements.push(requirement);
      addUnique(blockers, `${requirementId}: ${requirement.detail}`);
      continue;
    }
    const toolId = raw.toolsAvailable ? materializedToolId(raw.tools, row.id, row.label) : "";
    if (raw.toolsAvailable && !toolId) {
      const requirement: InstallationRequirement = {
        ...baseRequirement,
        label: row.label,
        status: "connect",
        detail: `MCP catalogue connection ${row.label} has no materialized tool on this server; finish discovery on the server.`,
        action: { kind: "manage_on_server", label: "Finish MCP setup", mcpConnectionId: row.id, ...(raw.endpoint ? { url: raw.endpoint } : {}) },
      };
      requirements.push(requirement);
      addUnique(blockers, `${requirementId}: ${requirement.detail}`);
      continue;
    }
    requirements.push({
      ...baseRequirement,
      label: row.label,
      status: "ready",
      ...(toolId ? { selected: { destinationToolId: toolId, label: row.label } } : {}),
      detail: `MCP catalogue connection ${row.label} is available on this server.`,
    });
    permissions.push(makePermission({
      requirementId,
      kind: "mcp_catalogue",
      label: row.label,
      ...(toolId ? { destinationToolId: toolId } : {}),
    }));
  }

  /* ----------------------------------------------- global web search setup */
  const webSearchProvider = profile.agent.webSearchProvider;
  const builtinWebSearch = (profile.agent.builtinTools ?? []).some((tool) => tool === "web_search" || tool === "web_fetch");
  if (webSearchProvider || builtinWebSearch) {
    const requirementId = "global:web_search";
    const baseRequirement = {
      requirementId,
      kind: "other" as const,
      label: "Web search",
      required: true,
      options: [] as InstallationRequirementOption[],
    };
    if (!raw.destinationId) {
      const requirement: InstallationRequirement = {
        ...baseRequirement,
        status: "reconnect",
        detail: "Destination server is unavailable; web search readiness could not be checked.",
      };
      requirements.push(requirement);
      addUnique(blockers, `${requirementId}: ${requirement.detail}`);
    } else {
      try {
        const payload = (await input.client.webSearch()) as Record<string, unknown>;
        const settings = isRecord(payload.settings) ? payload.settings : payload;
        const providers = Array.isArray(payload.providers) ? payload.providers.filter(isRecord) : [];
        const target = webSearchProvider || text(settings.provider);
        const row = providers.find((entry) => text(entry.id) === target);
        const ready = Boolean(target) && row?.hasApiKey === true && (webSearchProvider ? true : settings.enabled === true);
        if (ready) {
          requirements.push({
            ...baseRequirement,
            status: "ready",
            detail: `Server web search is already configured with provider ${target}.`,
          });
          permissions.push(makePermission({
            requirementId,
            kind: "other",
            label: "Web search",
            destinationToolId: target,
          }));
        } else {
          const requirement: InstallationRequirement = {
            ...baseRequirement,
            status: "unsupported",
            detail: webSearchProvider
              ? `Server web search provider ${webSearchProvider} has no saved key on this server; configure it on the server before installing.`
              : "Web search is not enabled on this server; configure it on the server before installing.",
            action: {
              kind: "manage_on_server",
              label: "Configure web search on server",
              ...(raw.endpoint ? { url: raw.endpoint } : {}),
              note: "Profile installation never changes server-wide web search defaults.",
            },
          };
          requirements.push(requirement);
          addUnique(blockers, `${requirementId}: ${requirement.detail}`);
        }
      } catch (error) {
        const auth = isAuthError(error);
        const requirement: InstallationRequirement = {
          ...baseRequirement,
          status: auth ? "insufficient_permission" : "reconnect",
          detail: `Web search settings could not be read: ${errorMessage(error)}`,
          action: { kind: "manage_on_server", label: "Check web search on server", ...(raw.endpoint ? { url: raw.endpoint } : {}) },
        };
        requirements.push(requirement);
        addUnique(blockers, `${requirementId}: ${requirement.detail}`);
      }
    }
  }

  /* ------------------------------------------------------------- features */
  for (const feature of stringArray(profile.requires?.features)) {
    const requirementId = `feature:${feature}`;
    const baseRequirement = {
      requirementId,
      kind: "feature" as const,
      label: feature,
      required: true,
      options: [] as InstallationRequirementOption[],
    };
    let status: InstallationRequirementStatus = "ready";
    let detail = `Feature ${feature} is available on this server.`;
    if (feature === "knowledge_bases") {
      try {
        const bases = await input.client.knowledgeBases();
        detail = `${bases.length} knowledge base(s) on this server.`;
      } catch (error) {
        status = isAuthError(error) ? "insufficient_permission" : "reconnect";
        detail = `Knowledge base capability unavailable: ${errorMessage(error)}`;
      }
    } else if (feature === "tools") {
      if (raw.toolsAvailable) detail = `${raw.tools.length} tool(s) on this server.`;
      else {
        status = raw.toolsError && isAuthError(raw.toolsError) ? "insufficient_permission" : "reconnect";
        detail = "Tool catalog is inaccessible on this server.";
      }
    } else if (feature === "agents") {
      if (raw.agentsAvailable) detail = `${raw.agents.length} agent(s) on this server.`;
      else {
        status = raw.agentsError && isAuthError(raw.agentsError) ? "insufficient_permission" : "reconnect";
        detail = "Agent catalog is inaccessible on this server.";
      }
    } else {
      status = "unsupported";
      detail = `Unknown feature requirement: ${feature}`;
    }
    requirements.push({ ...baseRequirement, status, detail });
    if (!isRequirementReady({ ...baseRequirement, requirementId, kind: "feature", label: feature, required: true, status, options: [] })) {
      addUnique(blockers, `${requirementId}: ${detail}`);
    }
  }

  /* ---------------------------------------------------------- credentials */
  for (const slot of profile.credentials ?? []) {
    const requirementId = `credential:${slot.name}`;
    const supplied = Boolean(input.credentials?.[slot.name]?.trim());
    const required = slot.required === true;
    const status: InstallationRequirementStatus = supplied || !required ? "ready" : "connect";
    const detail = supplied
      ? "Credential slot value supplied for deployment (not stored in installation records)."
      : required
        ? `Required credential slot ${slot.label || slot.name} is not supplied.`
        : "Optional credential slot not supplied.";
    const requirement: InstallationRequirement = {
      requirementId,
      kind: "credential",
      label: slot.label || slot.name,
      toolName: slot.name,
      required,
      status,
      options: [],
      ...(status === "ready" ? {} : { action: { kind: "configure_credentials", label: "Provide credential" } }),
      detail,
    };
    requirements.push(requirement);
    if (status !== "ready") {
      addUnique(blockers, `${requirementId}: ${detail}`);
    }
  }

  const plan = await buildInstallationPlanCore(input, {
    profile,
    raw,
    ...(existingInstallation ? { existingInstallation } : {}),
    ...(plannedAgentName ? { plannedAgentName } : {}),
    requirements,
    blockers,
    warnings,
    bindings,
    selectedToolIds,
    skippedToolConfigIds,
    permissions,
  });
  // Retain resolved installation id for downstream persistence.
  plan.installationId = installationId;
  return plan;
}

function preflightFromPlan(plan: InstallationPlan): PreflightProfileInstallationResult {
  return {
    ok: plan.ok,
    profileId: plan.profile.id,
    revision: plan.revision,
    contentHash: plan.contentHash,
    connectionId: plan.connectionId,
    ...(plan.raw.destinationId ? { destinationId: plan.raw.destinationId } : {}),
    destination: plan.raw.destination,
    requirements: plan.requirements,
    blockers: plan.blockers,
    warnings: plan.warnings,
    checks: plan.checks,
    skippedToolConfigIds: plan.skippedToolConfigIds,
    provisioning: false,
  };
}

function permissionMap(permissions: InstallationPermission[]): Map<string, InstallationPermission> {
  return new Map(permissions.map((permission) => [permission.requirementId, permission]));
}

function diffPermissions(
  previousPermissions: InstallationPermission[],
  nextPermissions: InstallationPermission[],
): { permissionChanges: InstallationPermissionChange[]; addedPermissions: InstallationPermission[] } {
  const previous = permissionMap(previousPermissions);
  const next = permissionMap(nextPermissions);
  const ids = [...new Set([...previous.keys(), ...next.keys()])].sort();
  const permissionChanges: InstallationPermissionChange[] = [];
  const addedPermissions: InstallationPermission[] = [];
  for (const requirementId of ids) {
    const before = previous.get(requirementId);
    const after = next.get(requirementId);
    if (!before && after) {
      permissionChanges.push({ requirementId, label: after.label, change: "added", next: after });
      addedPermissions.push(after);
    } else if (before && !after) {
      permissionChanges.push({ requirementId, label: before.label, change: "removed", previous: before });
    } else if (before && after) {
      if (before.id !== after.id) {
        permissionChanges.push({ requirementId, label: after.label, change: "changed", previous: before, next: after });
        addedPermissions.push(after);
      } else {
        permissionChanges.push({ requirementId, label: after.label, change: "unchanged", previous: before, next: after });
      }
    }
  }
  return { permissionChanges, addedPermissions };
}

async function withInstallationLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const previous = installationLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const tail = previous.then(() => current, () => current);
  installationLocks.set(key, tail);
  await previous.catch(() => undefined);
  try {
    return await fn();
  } finally {
    release();
    if (installationLocks.get(key) === tail) installationLocks.delete(key);
  }
}

function attemptKeyHash(workspaceId: string, kind: "install" | "upgrade" | "rebind", idempotencyKey: string): string {
  return hashHex(`${workspaceId}\n${kind}\n${idempotencyKey}`);
}

async function findDeployment(
  view: SpectraEvalStoreView,
  installation: ProfileInstallationRecord,
  deploymentId?: string,
): Promise<ProfileDeploymentRecord | undefined> {
  const records = await view.listProfileDeployments({ profileId: installation.profileId });
  if (deploymentId) return records.find((record) => record.id === deploymentId);
  return installation.deploymentId ? records.find((record) => record.id === installation.deploymentId) : records[0];
}

async function replaySucceededAttempt(
  view: SpectraEvalStoreView,
  attempt: ProfileInstallationAttemptRecord,
): Promise<{
  installation: ProfileInstallationRecord;
  deployment: ProfileDeploymentRecord;
  preflight: PreflightProfileInstallationResult;
  result: DeployStoredProfileResult["result"];
}> {
  const installationId = attempt.installationId;
  if (!installationId) {
    throw new ProfileInstallationError("Previous installation succeeded without an installation reference", "INSTALLATION_REPLAY_INVALID");
  }
  const installation = await view.getProfileInstallation(installationId);
  if (!installation) {
    throw new ProfileInstallationError("Previous installation record is missing", "INSTALLATION_REPLAY_INVALID");
  }
  const deployment = await findDeployment(view, installation, attempt.deploymentId);
  if (!deployment) {
    throw new ProfileInstallationError("Previous installation deployment record is missing", "INSTALLATION_REPLAY_INVALID");
  }
  const preflight = attempt.resultPreflight ?? {
    ok: true,
    profileId: installation.profileId,
    revision: installation.profileRevision,
    contentHash: installation.contentHash,
    connectionId: installation.connectionId,
    destinationId: installation.destinationId,
    destination: {
      connectionId: installation.connectionId,
      label: installation.destinationLabel,
      baseUrl: installation.baseUrl,
      tenantId: installation.tenantId,
      status: "ready",
      capabilities: installation.capabilities,
    },
    requirements: [],
    blockers: [],
    warnings: ["Replayed idempotent installation result."],
    checks: [],
    skippedToolConfigIds: installation.skippedToolConfigIds,
    provisioning: false,
  };
  const result: DeployStoredProfileResult["result"] = attempt.result ?? {
    connectionId: deployment.connectionId,
    profileId: deployment.profileId,
    profileHash: deployment.contentHash,
    agentId: deployment.agentId,
    versionId: deployment.versionId ?? "",
    version: deployment.version ?? 1,
    deploymentId: deployment.deploymentId ?? "",
    knowledgeBaseIds: deployment.knowledgeBaseIds ?? [],
    createdAgent: false,
    createdVersion: false,
  };
  return { installation, deployment, preflight, result };
}

/* -------------------------------------------------------------- public API */

export async function preflightProfileInstallation(
  options: PreflightProfileInstallationOptions,
): Promise<PreflightProfileInstallationResult> {
  const plan = await buildInstallationPlan({
    view: options.view,
    profileId: options.profileId,
    ...(options.revision !== undefined ? { revision: options.revision } : {}),
    connectionId: options.connectionId,
    client: options.client,
    ...(options.artifacts ? { artifacts: options.artifacts } : {}),
    ...(options.credentials ? { credentials: options.credentials } : {}),
    ...(options.selections ? { selections: options.selections } : {}),
    ...(options.skippedToolConfigIds ? { skippedToolConfigIds: options.skippedToolConfigIds } : {}),
    mode: "install",
  });
  return preflightFromPlan(plan);
}

export async function installProfile(options: InstallProfileOptions): Promise<InstallProfileResult> {
  const keyHash = options.idempotencyKey
    ? attemptKeyHash(options.view.workspaceId, "install", options.idempotencyKey)
    : undefined;
  const lockKey = keyHash ?? `${options.view.workspaceId}:install:${options.profileId}:${options.connectionId}`;
  return withInstallationLock(lockKey, async () => {
    if (keyHash) {
      const existingAttempt = await options.view.getProfileInstallationAttempt(keyHash);
      if (existingAttempt) {
        if (existingAttempt.status === "succeeded") {
          const replayed = await replaySucceededAttempt(options.view, existingAttempt);
          throw new ProfileInstallationError(
            "Installation already completed for this idempotency key",
            "INSTALLATION_IDEMPOTENT_REPLAY",
            { ...replayed, replay: true },
          );
        }
        if (existingAttempt.status === "failed_uncertain" || existingAttempt.status === "deploying") {
          throw new ProfileInstallationError(
            "A previous installation attempt with this idempotency key may have changed the destination; verify on the server before retrying with a new key.",
            "INSTALLATION_IDEMPOTENCY_UNCERTAIN",
            { attempt: existingAttempt },
          );
        }
      }
    }

    const installationId = randomUUID();
    const plan = await buildInstallationPlan({
      view: options.view,
      profileId: options.profileId,
      ...(options.revision !== undefined ? { revision: options.revision } : {}),
      connectionId: options.connectionId,
      client: options.client,
      ...(options.artifacts ? { artifacts: options.artifacts } : {}),
      ...(options.credentials ? { credentials: options.credentials } : {}),
      ...(options.selections ? { selections: options.selections } : {}),
      ...(options.skippedToolConfigIds ? { skippedToolConfigIds: options.skippedToolConfigIds } : {}),
      installationId,
      mode: "install",
    });
    const preflight = preflightFromPlan(plan);
    if (!preflight.ok) {
      throw new ProfileInstallationError(
        `Profile installation preflight failed: ${preflight.blockers.join("; ") || "unresolved requirements"}`,
        "INSTALLATION_PREFLIGHT_FAILED",
        { preflight },
      );
    }
    if (!plan.raw.destinationId || !plan.plannedAgentName) {
      throw new ProfileInstallationError("Installation destination or agent identity is missing", "INSTALLATION_PLAN_INVALID");
    }

    const timestamp = nowIso();
    const attempt: ProfileInstallationAttemptRecord = {
      schemaVersion: "1.0",
      keyHash: keyHash ?? hashHex(`${options.view.workspaceId}\ninstall\n${installationId}`),
      workspaceId: options.view.workspaceId,
      kind: "install",
      status: "deploying",
      installationId,
      profileId: plan.profile.id,
      profileRevision: plan.revision,
      connectionId: options.connectionId,
      destinationId: plan.raw.destinationId,
      ...(options.idempotencyKey ? { idempotencyKey: options.idempotencyKey } : {}),
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    if (keyHash) await options.view.saveProfileInstallationAttempt(attempt);

    let deployed: DeployStoredProfileResult;
    const artifacts = options.artifacts ?? unavailableArtifacts();
    try {
      deployed = await deployStoredProfile(
        installationEvalStore(options.view, plan.effectiveProfile),
        artifacts,
        plan.profile.id,
        {
          revision: plan.revision,
          connectionId: plan.raw.destinationId,
          connection: syntheticConnection(plan.raw),
          ...(options.credentials ? { credentials: options.credentials } : {}),
          ...(plan.selectedToolIds.length > 0 ? { extraToolIds: plan.selectedToolIds } : {}),
          client: readOnlyGlobalClient(options.client),
          ...(options.onProgress ? { onProgress: options.onProgress as never } : {}),
        },
      );
    } catch (error) {
      const message = errorMessage(error);
      if (keyHash) {
        const beforeDeploy = message.startsWith("deploy preflight failed:");
        await options.view.saveProfileInstallationAttempt({
          ...attempt,
          status: beforeDeploy ? "failed_before_deploy" : "failed_uncertain",
          error: message.slice(0, 1000),
          updatedAt: nowIso(),
        });
      }
      throw error;
    }

    const updatedAt = nowIso();
    const installation: ProfileInstallationRecord = {
      schemaVersion: "1.0",
      id: installationId,
      workspaceId: options.view.workspaceId,
      profileId: plan.profile.id,
      profileRevision: plan.revision,
      contentHash: plan.contentHash,
      connectionId: options.connectionId,
      destinationId: plan.raw.destinationId,
      tenantId: plan.raw.destination.tenantId ?? plan.raw.identity?.tenantId ?? "unknown",
      ...(plan.raw.destination.principalId ? { principalId: plan.raw.destination.principalId } : {}),
      ...(plan.raw.destination.role ? { role: plan.raw.destination.role } : {}),
      ...(plan.raw.destination.serverVersion ? { serverVersion: plan.raw.destination.serverVersion } : {}),
      baseUrl: plan.raw.endpoint,
      destinationLabel: plan.raw.destination.label,
      agentId: deployed.deployment.agentId,
      deployedAgentName: plan.plannedAgentName,
      ...(deployed.deployment.versionId ? { versionId: deployed.deployment.versionId } : {}),
      ...(deployed.deployment.version !== undefined ? { version: deployed.deployment.version } : {}),
      ...(deployed.deployment.deploymentId ? { deploymentId: deployed.deployment.deploymentId } : {}),
      status: "installed",
      bindings: plan.bindings,
      skippedToolConfigIds: plan.skippedToolConfigIds,
      selectedToolIds: plan.selectedToolIds,
      permissions: plan.permissions,
      capabilities: {
        upgrade: plan.raw.destination.capabilities.upgrade,
        rebind: plan.raw.destination.capabilities.rebind,
        uninstall: false,
        manageOnServer: plan.raw.destination.capabilities.manageOnServer,
      },
      references: {
        profileId: plan.profile.id,
        profileRevision: plan.revision,
        connectionId: options.connectionId,
        destinationId: plan.raw.destinationId,
        tenantId: plan.raw.destination.tenantId ?? plan.raw.identity?.tenantId ?? "unknown",
        agentId: deployed.deployment.agentId,
        agentName: plan.plannedAgentName,
        ...(deployed.deployment.versionId ? { versionId: deployed.deployment.versionId } : {}),
        ...(deployed.deployment.version !== undefined ? { version: deployed.deployment.version } : {}),
        ...(deployed.deployment.deploymentId ? { deploymentId: deployed.deployment.deploymentId } : {}),
      },
      ...(options.idempotencyKey ? { idempotencyKey: options.idempotencyKey } : {}),
      createdAt: timestamp,
      updatedAt,
    };
    try {
      await options.view.saveProfileInstallation(installation);
    } catch (error) {
      if (keyHash) {
        await options.view.saveProfileInstallationAttempt({
          ...attempt,
          status: "failed_uncertain",
          deploymentId: deployed.deployment.id,
          error: `deployment succeeded but installation record persistence failed: ${errorMessage(error)}`.slice(0, 1000),
          updatedAt: nowIso(),
        }).catch(() => undefined);
      }
      throw error;
    }
    if (keyHash) {
      await options.view.saveProfileInstallationAttempt({
        ...attempt,
        status: "succeeded",
        deploymentId: deployed.deployment.id,
        resultPreflight: preflight,
        result: deployed.result,
        updatedAt: nowIso(),
      });
    }
    return {
      installation,
      deployment: deployed.deployment,
      preflight,
      result: deployed.result,
    };
  });
}

export async function listProfileInstallations(
  view: SpectraEvalStoreView,
  filter: ListProfileInstallationsFilter = {},
): Promise<ProfileInstallationRecord[]> {
  return view.listProfileInstallations(filter);
}

export async function getProfileInstallation(
  view: SpectraEvalStoreView,
  installationId: string,
): Promise<ProfileInstallationRecord | undefined> {
  return view.getProfileInstallation(installationId);
}

async function loadInstallationForChange(view: SpectraEvalStoreView, installationId: string): Promise<ProfileInstallationRecord> {
  const installation = await view.getProfileInstallation(installationId);
  if (!installation) {
    throw new ProfileInstallationError(`Profile installation ${installationId} was not found`, "INSTALLATION_NOT_FOUND");
  }
  return installation;
}

async function buildChangePreview(
  kind: "upgrade" | "rebind",
  options: InstallationChangeOptions,
): Promise<{ plan: InstallationPlan; preview: ProfileInstallationChangePreview; installation: ProfileInstallationRecord }> {
  const installation = await loadInstallationForChange(options.view, options.installationId);
  if (options.connectionId && options.connectionId !== installation.connectionId) {
    throw new ProfileInstallationError(
      "Changing destination connection requires a new installation with its own verified bindings",
      "INSTALLATION_CONNECTION_CHANGED",
    );
  }
  if (kind === "rebind" && options.revision !== undefined && options.revision !== installation.profileRevision) {
    throw new ProfileInstallationError(
      "Rebind keeps the installed profile revision; use upgrade to change revisions",
      "INSTALLATION_REBIND_REVISION_MISMATCH",
    );
  }
  const revision = kind === "rebind" ? installation.profileRevision : options.revision;
  const plan = await buildInstallationPlan({
    view: options.view,
    profileId: installation.profileId,
    ...(revision !== undefined ? { revision } : {}),
    connectionId: installation.connectionId,
    client: options.client,
    ...(options.artifacts ? { artifacts: options.artifacts } : {}),
    ...(options.credentials ? { credentials: options.credentials } : {}),
    ...(options.selections ? { selections: options.selections } : {}),
    ...(options.skippedToolConfigIds ? { skippedToolConfigIds: options.skippedToolConfigIds } : {}),
    existingInstallation: installation,
    installationId: installation.id,
    mode: kind,
  });
  if (plan.raw.destinationId && plan.raw.destinationId !== installation.destinationId) {
    throw new ProfileInstallationError(
      "Destination server identity no longer matches this installation; stale bindings are rejected",
      "INSTALLATION_DESTINATION_CHANGED",
    );
  }
  const preflight = preflightFromPlan(plan);
  const { permissionChanges, addedPermissions } = diffPermissions(installation.permissions ?? [], plan.permissions);
  const preview: ProfileInstallationChangePreview = {
    ...preflight,
    installation,
    permissionChanges,
    addedPermissions,
    requiresApproval: addedPermissions.length > 0,
  };
  return { plan, preview, installation };
}

export async function previewProfileInstallationUpgrade(
  options: InstallationChangeOptions,
): Promise<ProfileInstallationChangePreview> {
  const { preview } = await buildChangePreview("upgrade", options);
  return preview;
}

export async function previewProfileInstallationRebind(
  options: InstallationChangeOptions,
): Promise<ProfileInstallationChangePreview> {
  const { preview } = await buildChangePreview("rebind", options);
  return preview;
}

async function applyInstallationChange(
  kind: "upgrade" | "rebind",
  options: ApplyInstallationChangeOptions,
): Promise<ApplyInstallationChangeResult> {
  const lockKey = options.idempotencyKey
    ? attemptKeyHash(options.view.workspaceId, kind, options.idempotencyKey)
    : `${options.view.workspaceId}:${kind}:${options.installationId}`;
  return withInstallationLock(lockKey, async () => {
    const keyHash = options.idempotencyKey
      ? attemptKeyHash(options.view.workspaceId, kind, options.idempotencyKey)
      : undefined;
    if (keyHash) {
      const existingAttempt = await options.view.getProfileInstallationAttempt(keyHash);
      if (existingAttempt) {
        if (existingAttempt.status === "succeeded") {
          const replayed = await replaySucceededAttempt(options.view, existingAttempt);
          throw new ProfileInstallationError(
            "Installation change already completed for this idempotency key",
            "INSTALLATION_IDEMPOTENT_REPLAY",
            { ...replayed, replay: true },
          );
        }
        if (existingAttempt.status === "failed_uncertain" || existingAttempt.status === "deploying") {
          throw new ProfileInstallationError(
            "A previous installation change with this idempotency key may have changed the destination; verify on the server before retrying with a new key.",
            "INSTALLATION_IDEMPOTENCY_UNCERTAIN",
            { attempt: existingAttempt },
          );
        }
      }
    }

    const { plan, preview, installation } = await buildChangePreview(kind, options);
    if (!preview.ok) {
      throw new ProfileInstallationError(
        `Profile installation ${kind} preflight failed: ${preview.blockers.join("; ") || "unresolved requirements"}`,
        "INSTALLATION_PREFLIGHT_FAILED",
        { preflight: preview },
      );
    }
    const approved = new Set(options.approvedPermissions ?? []);
    const missingApproval = preview.addedPermissions.filter((permission) => !approved.has(permission.id));
    if (missingApproval.length > 0) {
      throw new ProfileInstallationError(
        "Fresh approval is required for added or changed permissions before applying this installation change",
        "INSTALLATION_APPROVAL_REQUIRED",
        { addedPermissions: preview.addedPermissions, permissionChanges: preview.permissionChanges },
      );
    }
    if (!plan.raw.destinationId || !plan.plannedAgentName) {
      throw new ProfileInstallationError("Installation destination or agent identity is missing", "INSTALLATION_PLAN_INVALID");
    }

    const timestamp = nowIso();
    const attempt: ProfileInstallationAttemptRecord = {
      schemaVersion: "1.0",
      keyHash: keyHash ?? hashHex(`${options.view.workspaceId}\n${kind}\n${installation.id}`),
      workspaceId: options.view.workspaceId,
      kind,
      status: "deploying",
      installationId: installation.id,
      profileId: installation.profileId,
      profileRevision: plan.revision,
      connectionId: installation.connectionId,
      destinationId: plan.raw.destinationId,
      ...(options.idempotencyKey ? { idempotencyKey: options.idempotencyKey } : {}),
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    if (keyHash) await options.view.saveProfileInstallationAttempt(attempt);

    let deployed: DeployStoredProfileResult;
    try {
      deployed = await deployStoredProfile(
        installationEvalStore(options.view, plan.effectiveProfile),
        options.artifacts ?? unavailableArtifacts(),
        installation.profileId,
        {
          revision: plan.revision,
          connectionId: plan.raw.destinationId,
          connection: syntheticConnection(plan.raw),
          ...(options.credentials ? { credentials: options.credentials } : {}),
          ...(plan.selectedToolIds.length > 0 ? { extraToolIds: plan.selectedToolIds } : {}),
          client: readOnlyGlobalClient(options.client),
          ...(options.onProgress ? { onProgress: options.onProgress as never } : {}),
        },
      );
    } catch (error) {
      const message = errorMessage(error);
      if (keyHash) {
        const beforeDeploy = message.startsWith("deploy preflight failed:");
        await options.view.saveProfileInstallationAttempt({
          ...attempt,
          status: beforeDeploy ? "failed_before_deploy" : "failed_uncertain",
          error: message.slice(0, 1000),
          updatedAt: nowIso(),
        });
      }
      throw error;
    }

    const updatedAt = nowIso();
    const updated: ProfileInstallationRecord = {
      ...installation,
      profileRevision: plan.revision,
      contentHash: plan.contentHash,
      destinationId: plan.raw.destinationId,
      tenantId: plan.raw.destination.tenantId ?? plan.raw.identity?.tenantId ?? installation.tenantId,
      ...(plan.raw.destination.principalId ? { principalId: plan.raw.destination.principalId } : {}),
      ...(plan.raw.destination.role ? { role: plan.raw.destination.role } : {}),
      ...(plan.raw.destination.serverVersion ? { serverVersion: plan.raw.destination.serverVersion } : {}),
      baseUrl: plan.raw.endpoint,
      destinationLabel: plan.raw.destination.label,
      agentId: deployed.deployment.agentId,
      deployedAgentName: plan.plannedAgentName,
      ...(deployed.deployment.versionId ? { versionId: deployed.deployment.versionId } : {}),
      ...(deployed.deployment.version !== undefined ? { version: deployed.deployment.version } : {}),
      ...(deployed.deployment.deploymentId ? { deploymentId: deployed.deployment.deploymentId } : {}),
      status: "installed",
      bindings: plan.bindings,
      skippedToolConfigIds: plan.skippedToolConfigIds,
      selectedToolIds: plan.selectedToolIds,
      permissions: plan.permissions,
      capabilities: {
        upgrade: plan.raw.destination.capabilities.upgrade,
        rebind: plan.raw.destination.capabilities.rebind,
        uninstall: false,
        manageOnServer: plan.raw.destination.capabilities.manageOnServer,
      },
      references: {
        profileId: installation.profileId,
        profileRevision: plan.revision,
        connectionId: installation.connectionId,
        destinationId: plan.raw.destinationId,
        tenantId: plan.raw.destination.tenantId ?? plan.raw.identity?.tenantId ?? installation.tenantId,
        agentId: deployed.deployment.agentId,
        agentName: plan.plannedAgentName,
        ...(deployed.deployment.versionId ? { versionId: deployed.deployment.versionId } : {}),
        ...(deployed.deployment.version !== undefined ? { version: deployed.deployment.version } : {}),
        ...(deployed.deployment.deploymentId ? { deploymentId: deployed.deployment.deploymentId } : {}),
      },
      updatedAt,
    };
    try {
      await options.view.saveProfileInstallation(updated);
    } catch (error) {
      if (keyHash) {
        await options.view.saveProfileInstallationAttempt({
          ...attempt,
          status: "failed_uncertain",
          deploymentId: deployed.deployment.id,
          error: `deployment succeeded but installation record persistence failed: ${errorMessage(error)}`.slice(0, 1000),
          updatedAt: nowIso(),
        }).catch(() => undefined);
      }
      throw error;
    }
    if (keyHash) {
      await options.view.saveProfileInstallationAttempt({
        ...attempt,
        status: "succeeded",
        deploymentId: deployed.deployment.id,
        resultPreflight: {
          ok: true,
          profileId: plan.profile.id,
          revision: plan.revision,
          contentHash: plan.contentHash,
          connectionId: installation.connectionId,
          destinationId: plan.raw.destinationId,
          destination: plan.raw.destination,
          requirements: plan.requirements,
          blockers: plan.blockers,
          warnings: plan.warnings,
          checks: plan.checks,
          skippedToolConfigIds: plan.skippedToolConfigIds,
          provisioning: false,
        },
        result: deployed.result,
        updatedAt: nowIso(),
      });
    }
    return {
      installation: updated,
      deployment: deployed.deployment,
      preflight: preview,
      result: deployed.result,
      permissionChanges: preview.permissionChanges,
      addedPermissions: preview.addedPermissions,
    };
  });
}

export async function applyProfileInstallationUpgrade(
  options: ApplyInstallationChangeOptions,
): Promise<ApplyInstallationChangeResult> {
  return applyInstallationChange("upgrade", options);
}

export async function applyProfileInstallationRebind(
  options: ApplyInstallationChangeOptions,
): Promise<ApplyInstallationChangeResult> {
  return applyInstallationChange("rebind", options);
}
