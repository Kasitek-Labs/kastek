import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { decryptSecret, encryptSecret, sha256Hex } from "../crypto.js";
import { SpectraError, badRequest, conflict, notFound } from "../errors.js";
import {
  TargetExecutionError,
  assertNetworkAllowed,
  executeTarget,
  validateTargetUrl,
} from "../engine.js";
import type { HttpTargetConfig, NexusTargetConfig } from "../types.js";
import {
  type WorkflowDeps,
  asRecord,
  bodyOf,
  getData,
  getParams,
  listData,
  getQuery,
  newId,
  nowIso,
  putData,
  str,
  workspaceParam,
} from "./util.js";

export const PROVIDER_PRESETS = [
  { id: "openai", name: "OpenAI", baseUrl: "https://api.openai.com/v1", authMode: "secret-ref", defaultModel: "gpt-4.1-mini" },
  { id: "openrouter", name: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", authMode: "secret-ref", defaultModel: "openai/gpt-4o-mini" },
  { id: "anthropic", name: "Anthropic", baseUrl: "https://api.anthropic.com/v1", authMode: "secret-ref", defaultModel: "claude-sonnet-4-5" },
  { id: "openai-compatible", name: "OpenAI-compatible endpoint", baseUrl: "", authMode: "secret-ref", defaultModel: "" },
  { id: "local", name: "Local development endpoint", baseUrl: "http://localhost:11434/v1", authMode: "none", defaultModel: "" },
] as const;

const PRESETS = new Set<string>(PROVIDER_PRESETS.map((preset) => preset.id));

function validateProviderInput(deps: WorkflowDeps, workspaceId: string, raw: Record<string, unknown>, existing?: Record<string, unknown> | null): Record<string, unknown> {
  const name = raw.name !== undefined ? str(raw.name, "name", { max: 120 })! : String(existing?.name ?? "");
  if (!name) throw badRequest("Provider connection name is required");
  const preset = raw.preset !== undefined ? String(raw.preset) : String(existing?.preset ?? "openai-compatible");
  if (!PRESETS.has(preset)) throw badRequest(`preset must be one of ${[...PRESETS].join(", ")}`);
  const presetInfo = PROVIDER_PRESETS.find((item) => item.id === preset)!;
  const baseUrlRaw = raw.baseUrl !== undefined ? raw.baseUrl : existing?.baseUrl ?? presetInfo.baseUrl;
  const baseUrl = typeof baseUrlRaw === "string" ? baseUrlRaw.trim() : "";
  if (baseUrl) {
    try {
      validateTargetUrl(baseUrl, deps.policy);
    } catch (error) {
      throw badRequest(error instanceof Error ? error.message : "Provider baseUrl is not allowed");
    }
  }
  const authMode = raw.authMode !== undefined ? String(raw.authMode) : String(existing?.authMode ?? presetInfo.authMode);
  if (!["secret-ref", "none"].includes(authMode)) throw badRequest("authMode must be secret-ref or none");
  if (raw.apiKey !== undefined || raw.secret !== undefined || raw.token !== undefined) {
    throw badRequest("Provider credentials must not be sent inline. Store the key with PUT /api/workspaces/:workspaceId/secrets and reference its name with secretRef.", "SECRET_INLINE_FORBIDDEN");
  }
  const secretRef = raw.secretRef !== undefined ? raw.secretRef : existing?.secretRef ?? null;
  if (authMode === "secret-ref") {
    if (typeof secretRef !== "string" || !secretRef.trim()) throw badRequest("secretRef is required when authMode is secret-ref");
  } else if (secretRef) {
    throw badRequest("secretRef must not be set when authMode is none");
  }
  const model = raw.model !== undefined ? String(raw.model).trim().slice(0, 200) : String(existing?.model ?? presetInfo.defaultModel);
  return { name, preset, baseUrl, model, authMode, secretRef: authMode === "secret-ref" ? String(secretRef).trim() : null };
}

async function assertSecretRef(deps: WorkflowDeps, workspaceId: string, secretRef: string | null): Promise<void> {
  if (!secretRef) return;
  const ciphertext = await deps.store.getSecretCiphertext(workspaceId, secretRef);
  if (!ciphertext) throw badRequest(`Secret reference ${secretRef} does not exist in this workspace`, "SECRET_NOT_FOUND");
}

function publicProvider(record: Record<string, unknown>): Record<string, unknown> {
  return {
    ...record,
    kind: "provider",
    status: record.lastTest && asRecord(record.lastTest).ok === true ? "verified" : "configured",
  };
}

const AGENT_OAUTH_SCOPES = [
  "agents:read",
  "agents:write",
  "tools:read",
  "tools:write",
  "knowledge:read",
  "knowledge:write",
  "sessions:write",
  "runs:read",
  "approvals:write",
];

export function publicAgentConnection(record: Record<string, unknown>): Record<string, unknown> {
  const { encryptedApiKey: _encrypted, ...rest } = record;
  return {
    ...rest,
    kind: "agent-server",
    name: String(record.label ?? record.name ?? record.id),
    label: String(record.label ?? record.name ?? record.id),
    hasApiKey: Boolean(record.encryptedApiKey),
  };
}

function agentBaseUrl(value: unknown, deps: WorkflowDeps): string {
  const raw = str(value, "baseUrl", { max: 2000 });
  if (!raw) throw badRequest("baseUrl is required");
  validateTargetUrl(raw, deps.policy);
  const url = new URL(raw);
  if (url.username || url.password || url.search || url.hash) {
    throw badRequest("Agent server URL must not contain credentials, query or fragment");
  }
  return raw.replace(/\/+$/, "");
}

async function agentFetch(
  deps: WorkflowDeps,
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<Response> {
  validateTargetUrl(url, deps.policy);
  try {
    await assertNetworkAllowed(new URL(url), deps.policy, deps.lookupImpl);
  } catch (error) {
    throw new SpectraError(400, "DESTINATION_BLOCKED", error instanceof Error ? error.message : "Destination blocked by outbound policy");
  }
  const fetchImpl = deps.fetchImpl ?? fetch;
  try {
    return await fetchImpl(url, {
      method: init.method ?? "GET",
      headers: { accept: "application/json", ...(init.headers ?? {}) },
      ...(init.body !== undefined ? { body: init.body } : {}),
      redirect: "error",
      signal: AbortSignal.timeout(Math.min(deps.policy.timeoutMs ?? 15_000, 15_000)),
    });
  } catch (error) {
    throw new SpectraError(
      502,
      "AGENT_SERVER_UNREACHABLE",
      `Could not reach agent server at ${url}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  try {
    const value = (await response.json()) as unknown;
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function publicAgentRow(raw: unknown): Record<string, unknown> {
  const row = asRecord(raw);
  const id = typeof row.id === "string" ? row.id : "";
  const name = typeof row.name === "string" && row.name ? row.name : id;
  if (!id && !name) return {};
  return {
    ...(id ? { id } : {}),
    name,
    ...(typeof row.description === "string" && row.description ? { description: row.description } : {}),
    ...(typeof row.model === "string" && row.model ? { model: row.model } : {}),
    ...(typeof row.latest_version === "number" ? { latest_version: row.latest_version, latestVersion: row.latest_version } : {}),
    ...(typeof row.latestVersion === "number" ? { latest_version: row.latestVersion, latestVersion: row.latestVersion } : {}),
    ...(typeof row.latest_version_id === "string" && row.latest_version_id ? { latest_version_id: row.latest_version_id, latestVersionId: row.latest_version_id } : {}),
    ...(typeof row.latestVersionId === "string" && row.latestVersionId ? { latest_version_id: row.latestVersionId, latestVersionId: row.latestVersionId } : {}),
    ...(typeof row.deployment_id === "string" && row.deployment_id ? { deployment_id: row.deployment_id, deploymentId: row.deployment_id } : {}),
    ...(typeof row.deploymentId === "string" && row.deploymentId ? { deployment_id: row.deploymentId, deploymentId: row.deploymentId } : {}),
    ...(typeof row.created_at === "string" ? { created_at: row.created_at, createdAt: row.created_at } : {}),
    ...(typeof row.createdAt === "string" ? { createdAt: row.createdAt } : {}),
  };
}

function publicMcpConnectionSummary(raw: unknown): Record<string, unknown> {
  const row = asRecord(raw);
  const id = typeof row.id === "string" ? row.id : "";
  const name = typeof row.name === "string" && row.name ? row.name : id;
  const status = typeof row.status === "string" && row.status ? row.status : "unknown";
  return {
    ...(id ? { id } : {}),
    ...(name ? { name } : {}),
    status,
    ...(typeof row.account_label === "string" && row.account_label ? { accountLabel: row.account_label } : {}),
    ...(typeof row.accountLabel === "string" && row.accountLabel ? { accountLabel: row.accountLabel } : {}),
    ...(typeof row.catalogue_id === "string" && row.catalogue_id ? { catalogueId: row.catalogue_id } : {}),
    ...(typeof row.catalogueId === "string" && row.catalogueId ? { catalogueId: row.catalogueId } : {}),
    ...(typeof row.tool_count === "number" ? { toolCount: row.tool_count } : {}),
  };
}

function publicAgentTool(raw: unknown): Record<string, unknown> {
  const row = asRecord(raw);
  const config = asRecord(row.config);
  const id = typeof row.id === "string" ? row.id : "";
  const name = typeof row.name === "string" && row.name ? row.name : id;
  if (!id && !name) return {};
  const description =
    (typeof row.description === "string" && row.description ? row.description : "")
    || (typeof config.description === "string" && config.description ? config.description : "")
    || (typeof config.displayName === "string" && config.displayName ? config.displayName : "");
  const kind = typeof row.kind === "string" ? row.kind : undefined;
  const risk = typeof config.risk === "string" ? config.risk : undefined;
  const latestVersion = typeof row.latest_version === "number"
    ? row.latest_version
    : typeof row.latestVersion === "number"
      ? row.latestVersion
      : undefined;
  return {
    ...(id ? { id } : {}),
    name,
    ...(kind ? { kind, source: kind } : {}),
    ...(description ? { description } : {}),
    ...(risk ? { risk } : {}),
    ...(latestVersion !== undefined ? { latestVersion } : {}),
  };
}

export async function listAgentServerTools(
  deps: WorkflowDeps,
  baseUrl: string,
  token: string,
): Promise<{ ok: boolean; forbidden: boolean; tools: Array<Record<string, unknown>> }> {
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  const response = await agentFetch(deps, `${baseUrl.replace(/\/+$/, "")}/v1/tools`, { headers });
  if (response.status === 401 || response.status === 403) return { ok: false, forbidden: true, tools: [] };
  if (!response.ok) return { ok: false, forbidden: false, tools: [] };
  const payload = await readJson(response);
  const rows = Array.isArray(payload.tools) ? payload.tools : [];
  return { ok: true, forbidden: false, tools: rows.map(publicAgentTool).filter((tool) => Boolean(tool.name)) };
}

export async function readAgentServerCapabilities(
  deps: WorkflowDeps,
  baseUrl: string,
  token: string,
): Promise<Record<string, unknown> | null> {
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  const response = await agentFetch(deps, `${baseUrl.replace(/\/+$/, "")}/v1/capabilities`, { headers }).catch(() => null);
  if (!response || !response.ok) return null;
  const payload = await readJson(response);
  const tools = asRecord(payload.tools);
  return {
    tools: tools.httpConnections !== false,
    mcp: true,
    oauth: true,
    httpConnections: tools.httpConnections === true,
    mcpCatalogueSearch: tools.mcpCatalogueSearch === true,
    builtinMetadata: tools.builtinMetadata === true,
  };
}

export function summarizeAgentTools(
  detail: Awaited<ReturnType<typeof fetchAgentServerDetail>> | null,
  serverTools: Array<Record<string, unknown>>,
  available: boolean,
): { count: number; names: string[]; available: boolean; tools: Array<Record<string, unknown>> } {
  if (!detail) return { count: 0, names: [], available: false, tools: [] };
  const latest = [...detail.versions].sort((a, b) => Number(b.version) - Number(a.version))[0];
  if (!latest) return { count: 0, names: [], available, tools: [] };
  const toolIds = new Set([...(latest.toolIds ?? []), ...(latest.builtinTools ?? []), ...(latest.inlineTools ?? [])]);
  const byId = new Map(serverTools.map((tool) => [String(tool.id ?? ""), tool]));
  const names = new Set<string>();
  const tools: Array<Record<string, unknown>> = [];
  for (const id of toolIds) {
    const tool = byId.get(id);
    if (tool) {
      const name = String(tool.name ?? id);
      names.add(name);
      tools.push(tool);
    } else {
      names.add(id);
      tools.push({ id, name: id });
    }
  }
  return { count: names.size, names: [...names], available, tools };
}

/**
 * Start server-side MCP OAuth for a workspace agent-server connection. The
 * returned authorization URL is a one-time handoff only; no token, verifier or
 * raw connection configuration is returned or persisted.
 */
export async function startAgentConnectionMcpOAuth(
  deps: WorkflowDeps,
  workspaceId: string,
  connectionId: string,
  mcpConnectionId: string,
): Promise<{
  status: string;
  authorizationUrl?: string;
  connection?: Record<string, unknown>;
}> {
  const record = await getData(deps, workspaceId, "agent_connections", connectionId);
  if (!record) throw notFound("Connection");
  const baseUrl = String(record.baseUrl ?? "").replace(/\/+$/, "");
  if (!baseUrl) throw badRequest("Selected agent-server connection has no base URL", "AGENT_CONNECTION_INVALID");
  const token = agentTokenOf(deps, record);
  const response = await agentFetch(
    deps,
    `${baseUrl}/v1/mcp/connections/${encodeURIComponent(mcpConnectionId)}/oauth/start`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: "{}",
    },
  );
  if (response.status === 401 || response.status === 403) {
    throw badRequest("The agent server rejected these credentials or lacks tools:write permission", "AGENT_AUTH_FAILED");
  }
  if (response.status === 404) {
    throw badRequest("MCP connection was not found on the selected agent server", "MCP_CONNECTION_NOT_FOUND");
  }
  const payload = await readJson(response);
  if (!response.ok) {
    const rawError = asRecord(payload.error);
    const detail = typeof rawError.message === "string"
      ? rawError.message
      : typeof payload.detail === "string"
        ? payload.detail
        : `Agent server returned HTTP ${response.status}`;
    throw new SpectraError(502, "MCP_OAUTH_START_FAILED", `Could not start MCP authorization on the agent server: ${detail}`);
  }
  const rawUrl = typeof payload.authorizationUrl === "string"
    ? payload.authorizationUrl
    : typeof payload.authorization_url === "string"
      ? payload.authorization_url
      : "";
  let authorizationUrl: string | undefined;
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if ((parsed.protocol === "https:" || parsed.protocol === "http:") && !parsed.username && !parsed.password) {
        authorizationUrl = parsed.toString();
      }
    } catch {
      authorizationUrl = undefined;
    }
  }
  const rawConnection = asRecord(payload.connection);
  const connection = Object.keys(rawConnection).length > 0 ? publicMcpConnectionSummary(rawConnection) : undefined;
  const status = payload.status === "connected"
    ? "connected"
    : authorizationUrl
      ? "authorization_required"
      : typeof payload.status === "string" && payload.status
        ? payload.status
        : "authorization_required";
  if (status !== "connected" && !authorizationUrl) {
    throw new SpectraError(
      409,
      "MCP_OAUTH_MANUAL_SETUP_REQUIRED",
      "The agent server did not return an automated authorization URL. Finish connecting this account in the agent server or Nexus, then refresh destination requirements.",
    );
  }
  return {
    status,
    ...(authorizationUrl ? { authorizationUrl } : {}),
    ...(connection ? { connection } : {}),
  };
}

export async function probeAgentServer(
  deps: WorkflowDeps,
  baseUrl: string,
  token: string,
): Promise<{
  ok: true;
  agents: Array<Record<string, unknown>>;
  identity: { tenantId?: string; principalId?: string; role?: string; serverVersion?: string };
}> {
  const health = await agentFetch(deps, `${baseUrl}/health`);
  if (!health.ok) {
    throw new SpectraError(502, "AGENT_SERVER_UNAVAILABLE", `Agent server health check returned HTTP ${health.status}`);
  }
  const authHeaders: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  const meResponse = await agentFetch(deps, `${baseUrl}/v1/auth/me`, { headers: authHeaders });
  if (meResponse.status === 401 || meResponse.status === 403) {
    throw new SpectraError(400, "AGENT_AUTH_FAILED", "The agent server rejected these credentials");
  }
  if (!meResponse.ok) {
    throw new SpectraError(502, "AGENT_SERVER_UNAVAILABLE", `Agent server identity check returned HTTP ${meResponse.status}`);
  }
  const me = await readJson(meResponse);
  const agentsResponse = await agentFetch(deps, `${baseUrl}/v1/agents`, { headers: authHeaders });
  if (agentsResponse.status === 401 || agentsResponse.status === 403) {
    throw new SpectraError(400, "AGENT_AUTH_FAILED", "The agent server rejected these credentials");
  }
  if (!agentsResponse.ok) {
    throw new SpectraError(502, "AGENT_SERVER_UNAVAILABLE", `Agent server agents request returned HTTP ${agentsResponse.status}`);
  }
  const agentsBody = await readJson(agentsResponse);
  const agents = (Array.isArray(agentsBody.agents) ? agentsBody.agents : []).filter(
    (item): item is Record<string, unknown> => Boolean(item && typeof item === "object" && !Array.isArray(item)),
  );
  return {
    ok: true,
    agents,
    identity: {
      ...(typeof me.tenantId === "string" ? { tenantId: me.tenantId } : {}),
      ...(typeof me.principalId === "string" ? { principalId: me.principalId } : {}),
      ...(typeof me.role === "string" ? { role: me.role } : {}),
      ...(typeof me.serverVersion === "string" ? { serverVersion: me.serverVersion } : {}),
      ...(typeof me.version === "string" ? { serverVersion: me.version } : {}),
    },
  };
}

function agentTokenOf(deps: WorkflowDeps, record: Record<string, unknown>): string {
  const encrypted = typeof record.encryptedApiKey === "string" ? record.encryptedApiKey : "";
  if (!encrypted) return "";
  if (!deps.secretKey) throw new SpectraError(503, "SECRETS_NOT_CONFIGURED", "Workspace secrets are not configured on this deployment");
  return decryptSecret(encrypted, deps.secretKey);
}

export async function resolveAgentConnectionCredentials(
  deps: WorkflowDeps,
  workspaceId: string,
  connectionId: string,
): Promise<{ record: Record<string, unknown>; baseUrl: string; token: string }> {
  const record = await getData(deps, workspaceId, "agent_connections", connectionId);
  if (!record) throw notFound("Connection");
  const baseUrl = String(record.baseUrl ?? "").replace(/\/+$/, "");
  if (!baseUrl) throw badRequest("Selected agent-server connection has no base URL", "AGENT_CONNECTION_INVALID");
  return { record, baseUrl, token: agentTokenOf(deps, record) };
}

export async function syncAgentConnectionTargets(
  deps: WorkflowDeps,
  workspaceId: string,
  connectionId: string,
  createdBy: string | null = null,
): Promise<{ created: number; targets: Array<Record<string, unknown>> }> {
  const record = await getData(deps, workspaceId, "agent_connections", connectionId);
  if (!record) throw notFound("Connection");
  const baseUrl = String(record.baseUrl ?? "").replace(/\/+$/, "");
  if (!baseUrl) throw badRequest("Agent server connection has no base URL");
  const token = agentTokenOf(deps, record);
  const probe = await probeAgentServer(deps, baseUrl, token);
  const summaries = probe.agents
    .slice(0, 50)
    .map(publicAgentRow)
    .filter((agent) => typeof agent.id === "string" && agent.id.length > 0);
  await putData(deps, workspaceId, "agent_connections", connectionId, {
    ...record,
    agents: summaries,
    updatedAt: nowIso(),
  });
  const existingTargets = await deps.store.listTargets(workspaceId);
  const coveredAgents = new Set<string>();
  for (const target of existingTargets) {
    if (target.kind !== "nexus") continue;
    const config = target.config as NexusTargetConfig;
    if (config.connectionId === connectionId) coveredAgents.add(config.agentId);
  }
  let created = 0;
  const targets: Array<Record<string, unknown>> = [];
  for (const agent of summaries) {
    const agentId = String(agent.id);
    if (coveredAgents.has(agentId)) continue;
    let detail: Awaited<ReturnType<typeof fetchAgentServerDetail>>;
    try {
      detail = await fetchAgentServerDetail(deps, baseUrl, token, agentId);
    } catch {
      continue;
    }
    const versionById = new Map(detail.versions.map((version) => [version.id, version]));
    const deployment = detail.deployments
      .filter((entry) => versionById.has(entry.version_id))
      .sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")))[0];
    const version = deployment ? versionById.get(deployment.version_id) : undefined;
    if (!deployment || !version) continue;
    const name = typeof agent.name === "string" && agent.name.trim() ? agent.name.trim() : agentId;
    const model = typeof agent.model === "string" && agent.model.trim() ? agent.model.trim() : undefined;
    const target = await deps.store.createTarget({
      workspaceId,
      name,
      kind: "nexus",
      config: {
        connectionId,
        agentId,
        versionId: version.id,
        deploymentId: deployment.id,
        agentName: name,
        agentVersion: version.version,
        ...(model ? { model } : {}),
      },
      createdBy,
    });
    created += 1;
    targets.push({ ...target, kind: "agent-target" });
  }
  return { created, targets };
}

async function storeAgentConnection(
  deps: WorkflowDeps,
  workspaceId: string,
  accountId: string,
  input: {
    baseUrl: string;
    label?: string;
    token: string;
    authType: "apiKey" | "oauth";
    identity: { tenantId?: string; principalId?: string; role?: string; serverVersion?: string };
    agents?: Array<Record<string, unknown>>;
  },
): Promise<Record<string, unknown>> {
  if (!deps.secretKey) throw new SpectraError(503, "SECRETS_NOT_CONFIGURED", "Workspace secrets are not configured on this deployment");
  const existing = (await listData(deps, workspaceId, "agent_connections")).find((item) => item.baseUrl === input.baseUrl);
  const existingRecord = existing ? await getData(deps, workspaceId, "agent_connections", String(existing.id)) : null;
  const timestamp = nowIso();
  const id = existingRecord ? String(existingRecord.id) : randomUUID();
  const existingLabel = typeof existingRecord?.label === "string" ? existingRecord.label : "";
  const label = input.label?.trim().slice(0, 120) || existingLabel || new URL(input.baseUrl).host;
  const record: Record<string, unknown> = {
    ...(existingRecord ?? {}),
    id,
    workspaceId,
    label,
    baseUrl: input.baseUrl,
    authType: input.authType,
    encryptedApiKey: encryptSecret(input.token, deps.secretKey),
    ...(input.identity.tenantId ? { tenantId: input.identity.tenantId } : {}),
    ...(input.identity.principalId ? { principalId: input.identity.principalId } : {}),
    ...(input.identity.role ? { role: input.identity.role } : {}),
    ...(input.identity.serverVersion ? { serverVersion: input.identity.serverVersion } : {}),
    ...(input.agents ? { agents: input.agents } : {}),
    createdBy: existingRecord?.createdBy ?? accountId,
    createdAt: existingRecord?.createdAt ?? timestamp,
    updatedAt: timestamp,
  };
  await putData(deps, workspaceId, "agent_connections", id, record);
  return record;
}

function oauthRedirectUri(request: FastifyRequest, deps: WorkflowDeps, workspaceId: string): string {
  const originHeader = typeof request.headers.origin === "string" ? request.headers.origin : "";
  const origin = deps.config.frontendUrl ?? (originHeader || `${request.protocol}://${request.headers.host}`);
  return `${origin.replace(/\/+$/, "")}/api/workspaces/${workspaceId}/connections/oauth/callback`;
}

export async function fetchAgentServerDetail(
  deps: WorkflowDeps,
  baseUrl: string,
  token: string,
  agentId: string,
): Promise<{
  agent: { id: string; name: string; created_at?: string; updated_at?: string };
  versions: Array<{ id: string; version: number; config_hash?: string; published?: boolean; created_at?: string; toolIds?: string[]; builtinTools?: string[]; inlineTools?: string[] }>;
  deployments: Array<{ id: string; name?: string; version_id: string; created_at?: string }>;
}> {
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  const response = await agentFetch(deps, `${baseUrl.replace(/\/+$/, "")}/v1/agents/${encodeURIComponent(agentId)}`, { headers });
  if (response.status === 401 || response.status === 403) {
    throw new SpectraError(400, "AGENT_AUTH_FAILED", "The agent server rejected these credentials");
  }
  if (response.status === 404) {
    throw badRequest("Selected agent was not found on this connection", "NEXUS_AGENT_NOT_FOUND");
  }
  if (!response.ok) {
    throw new SpectraError(502, "AGENT_SERVER_UNAVAILABLE", `Agent server detail request returned HTTP ${response.status}`);
  }
  const payload = await readJson(response);
  const agentRaw = asRecord(payload.agent);
  const agentIdValue = typeof agentRaw.id === "string" ? agentRaw.id : agentId;
  const agentName = typeof agentRaw.name === "string" ? agentRaw.name : agentIdValue;
  const versions = Array.isArray(payload.versions)
    ? payload.versions
        .map((entry) => asRecord(entry))
        .filter((entry) => typeof entry.id === "string" && typeof entry.version === "number")
        .map((entry) => {
          const config = asRecord(entry.config);
          const toolIds = Array.isArray(config.toolIds) ? config.toolIds.map(String).filter(Boolean) : [];
          const builtinTools = Array.isArray(config.builtinTools) ? config.builtinTools.map(String).filter(Boolean) : [];
          const inlineTools = Array.isArray(config.tools)
            ? config.tools
                .map((tool) => {
                  if (typeof tool === "string") return tool;
                  const record = asRecord(tool);
                  return typeof record.name === "string" ? record.name : typeof record.id === "string" ? record.id : "";
                })
                .filter(Boolean)
            : [];
          return {
            id: String(entry.id),
            version: Number(entry.version),
            ...(toolIds.length > 0 ? { toolIds } : {}),
            ...(builtinTools.length > 0 ? { builtinTools } : {}),
            ...(inlineTools.length > 0 ? { inlineTools } : {}),
            ...(typeof entry.config_hash === "string" ? { config_hash: entry.config_hash } : {}),
            ...(typeof entry.published === "boolean" ? { published: entry.published } : {}),
            ...(typeof entry.created_at === "string" ? { created_at: entry.created_at } : {}),
          };
        })
    : [];
  const deployments = Array.isArray(payload.deployments)
    ? payload.deployments
        .map((entry) => asRecord(entry))
        .filter((entry) => typeof entry.id === "string" && typeof entry.version_id === "string")
        .map((entry) => ({
          id: String(entry.id),
          ...(typeof entry.name === "string" ? { name: entry.name } : {}),
          version_id: String(entry.version_id),
          ...(typeof entry.created_at === "string" ? { created_at: entry.created_at } : {}),
        }))
    : [];
  return {
    agent: { id: agentIdValue, name: agentName, ...(typeof agentRaw.created_at === "string" ? { created_at: agentRaw.created_at } : {}), ...(typeof agentRaw.updated_at === "string" ? { updated_at: agentRaw.updated_at } : {}) },
    versions,
    deployments,
  };
}

/**
 * Validate a typed Nexus target binding against an authorized workspace
 * connection and the remote agent's immutable published versions/deployments.
 * Never accepts raw keys or mutable "latest" aliases in the stored config.
 */
export async function resolveNexusTargetBinding(
  deps: WorkflowDeps,
  workspaceId: string,
  config: NexusTargetConfig & { baseUrl?: string },
): Promise<NexusTargetConfig> {
  const record = await getData(deps, workspaceId, "agent_connections", config.connectionId);
  if (!record) throw badRequest("Selected agent-server connection does not exist in this workspace", "NEXUS_CONNECTION_NOT_FOUND");
  const baseUrl = String(record.baseUrl ?? "").replace(/\/+$/, "");
  if (!baseUrl) throw badRequest("Selected agent-server connection has no base URL", "NEXUS_CONNECTION_INVALID");
  const token = agentTokenOf(deps, record);
  const detail = await fetchAgentServerDetail(deps, baseUrl, token, config.agentId);
  const version = detail.versions.find((entry) => entry.id === config.versionId);
  if (!version || version.published === false) {
    throw badRequest(
      "Selected revision is not a published version of this agent. Refresh agent versions and choose a published revision.",
      "NEXUS_REVISION_NOT_FOUND",
    );
  }
  let deployment = config.deploymentId
    ? detail.deployments.find((entry) => entry.id === config.deploymentId)
    : undefined;
  if (config.deploymentId && !deployment) {
    throw badRequest("Selected deployment does not exist for this agent", "NEXUS_DEPLOYMENT_NOT_FOUND");
  }
  if (deployment && deployment.version_id !== config.versionId) {
    throw badRequest(
      `Deployment ${deployment.id} is bound to version ${deployment.version_id}, not the selected revision ${config.versionId}`,
      "NEXUS_DEPLOYMENT_REVISION_MISMATCH",
    );
  }
  if (!deployment) {
    deployment = detail.deployments.find((entry) => entry.version_id === config.versionId);
  }
  if (!deployment) {
    throw badRequest(
      "Selected revision is published but has no deployment on this connection. Deploy the revision or select a deployed revision.",
      "NEXUS_REVISION_NOT_DEPLOYED",
    );
  }
  return {
    connectionId: config.connectionId,
    agentId: detail.agent.id,
    versionId: config.versionId,
    deploymentId: deployment.id,
    ...(config.model ? { model: config.model } : {}),
    ...(config.timeoutMs !== undefined ? { timeoutMs: config.timeoutMs } : {}),
    baseUrl,
    agentName: detail.agent.name,
    agentVersion: version.version,
  };
}

export function registerConnectionRoutes(app: FastifyInstance, deps: WorkflowDeps): void {
  app.get("/api/capabilities", async () => {
    const features = {
      workspace: true,
      suites: true,
      targets: true,
      runs: true,
      results: true,
      baselines: true,
      compare: true,
      profiles: true,
      revisions: true,
      regressionPlans: true,
      planExecutions: true,
      datasets: true,
      graders: true,
      regressions: true,
      triage: true,
      captures: true,
      evidence: { v1: true, v2: true, migration: true },
      connections: { providers: true, oauth: true, agentTargets: true, nexusTargets: true },
      nexusTargets: true,
      trajectoryInspection: true,
      privateRunners: true,
      profileInstallations: true,
      interactiveChat: true,
    };
    return {
      apiVersion: "1.0",
      serverVersion: "0.2.0",
      engineVersion: "0.2.0",
      authMode: "ory",
      capabilities: Object.entries(features)
        .filter(([, value]) => value !== false)
        .map(([key]) => key),
      features,
      localOnlyActions: {
        processLaunch: false,
        note: "Managed and hosted workspaces never expose arbitrary local process launch. Use a direct self-hosted server or private runner for local-only targets.",
      },
    };
  });

  app.get("/api/workspaces/:workspaceId/connections/provider-presets", async (request) => {
    await deps.canRead(request, workspaceParam(request));
    return { presets: PROVIDER_PRESETS };
  });

  app.post("/api/workspaces/:workspaceId/connections/agent-servers", async (request, reply) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const body = bodyOf(request);
    const baseUrl = agentBaseUrl(body.baseUrl, deps);
    const apiKey = str(body.apiKey, "apiKey", { max: 4000 });
    if (!apiKey) throw badRequest("apiKey is required to connect an agent server");
    const probe = await probeAgentServer(deps, baseUrl, apiKey);
    const record = await storeAgentConnection(deps, workspaceId, ctx.account.id, {
      baseUrl,
      token: apiKey,
      authType: "apiKey",
      ...(typeof body.label === "string" && body.label.trim() ? { label: body.label } : {}),
      identity: probe.identity,
      agents: probe.agents.slice(0, 50).map(publicAgentRow).filter((agent) => Boolean(agent.id)),
    });
    await deps.audit(ctx, "connection.agent_server_connected", "connection", String(record.id), {
      kind: "agent-server",
      authType: "apiKey",
      agentCount: probe.agents.length,
    });
    await syncAgentConnectionTargets(deps, workspaceId, String(record.id), ctx.account.id).catch(() => undefined);
    return reply.code(201).send({ connection: publicAgentConnection(record), agents: probe.agents });
  });

  app.post("/api/workspaces/:workspaceId/connections/oauth/start", async (request, reply) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const body = bodyOf(request);
    const baseUrl = agentBaseUrl(body.baseUrl, deps);
    const verifier = randomBytes(48).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const state = randomBytes(24).toString("base64url");
    const redirectUri = oauthRedirectUri(request, deps, workspaceId);
    const authUrl = new URL(`${baseUrl}/ui/oauth/authorize`);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("client_id", "evals");
    authUrl.searchParams.set("redirect_uri", redirectUri);
    authUrl.searchParams.set("state", state);
    authUrl.searchParams.set("code_challenge", challenge);
    authUrl.searchParams.set("code_challenge_method", "S256");
    authUrl.searchParams.set("scope", AGENT_OAUTH_SCOPES.join(" "));
    const sessionId = randomUUID();
    const timestamp = nowIso();
    await putData(deps, workspaceId, "oauth_sessions", sessionId, {
      id: sessionId,
      workspaceId,
      kind: "agent-server",
      state,
      verifier,
      baseUrl,
      redirectUri,
      ...(typeof body.label === "string" && body.label.trim() ? { label: body.label.trim().slice(0, 120) } : {}),
      status: "pending",
      error: null,
      authUrl: authUrl.toString(),
      createdBy: ctx.account.id,
      createdAt: timestamp,
      expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    });
    await deps.audit(ctx, "connection.oauth_started", "oauth_session", sessionId, { kind: "agent-server", baseUrl });
    return reply.code(202).send({ sessionId, authUrl: authUrl.toString(), redirectUri });
  });

  app.get("/api/workspaces/:workspaceId/connections/oauth/status", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canRead(request, workspaceId);
    const query = getQuery(request);
    const sessionId = typeof query.session === "string" ? query.session : "";
    if (!sessionId) {
      return { supported: true, replacement: "Agent-server OAuth uses PKCE with a short-lived server-side session and completion polling." };
    }
    const session = await getData(deps, workspaceId, "oauth_sessions", sessionId);
    if (!session || session.createdBy !== ctx.account.id) throw notFound("OAuth session");
    const connection = session.connectionId ? await getData(deps, workspaceId, "agent_connections", String(session.connectionId)) : null;
    return {
      status: typeof session.status === "string" ? session.status : "pending",
      authUrl: typeof session.authUrl === "string" ? session.authUrl : "",
      error: session.error ?? null,
      connection: connection ? publicAgentConnection(connection) : null,
      agents: Array.isArray(session.agents) ? session.agents : [],
    };
  });

  app.get("/api/workspaces/:workspaceId/connections/oauth/callback", async (request, reply) => {
    const workspaceId = workspaceParam(request);
    const query = getQuery(request);
    const html = (status: number, message: string) =>
      reply
        .code(status)
        .type("text/html; charset=utf-8")
        .send(
          `<!doctype html><html><head><title>Spectra OAuth</title></head><body style="font-family:system-ui;background:#111;color:#eee;display:grid;place-items:center;height:100vh;margin:0"><div><h1>Spectra</h1><p>${message.replace(/[<>&]/g, "")}</p><script>setTimeout(() => window.close(), 800)</script></div></body></html>`,
        );
    const state = typeof query.state === "string" ? query.state : "";
    const sessions = await listData(deps, workspaceId, "oauth_sessions");
    const session = sessions.find((item) => item.kind === "agent-server" && item.state === state);
    if (!session) return html(400, "Sign-in session was not found or already completed. Start again from Connections.");
    const sessionId = String(session.id);
    const errorParam = typeof query.error === "string" ? query.error : "";
    const errorDescription = typeof query.error_description === "string" ? query.error_description : "";
    if (errorParam) {
      await putData(deps, workspaceId, "oauth_sessions", sessionId, { ...session, status: "error", error: errorDescription || errorParam, updatedAt: nowIso() });
      return html(400, `Sign-in failed: ${errorDescription || errorParam}`);
    }
    if (Date.parse(String(session.expiresAt)) < Date.now()) {
      await putData(deps, workspaceId, "oauth_sessions", sessionId, { ...session, status: "error", error: "OAuth session expired", updatedAt: nowIso() });
      return html(400, "Sign-in expired — start again from Connections.");
    }
    const code = typeof query.code === "string" ? query.code : "";
    if (!code) return html(400, "Sign-in failed: no authorization code returned.");
    try {
      const baseUrl = String(session.baseUrl ?? "");
      const tokenResponse = await agentFetch(deps, `${baseUrl}/oauth/token`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          grant_type: "authorization_code",
          client_id: "evals",
          code,
          redirect_uri: session.redirectUri,
          code_verifier: session.verifier,
        }),
      });
      const payload = await readJson(tokenResponse);
      if (!tokenResponse.ok || typeof payload.access_token !== "string") {
        const detail = typeof payload.error_description === "string" ? payload.error_description : typeof payload.error === "string" ? payload.error : `HTTP ${tokenResponse.status}`;
        throw new Error(`OAuth token exchange failed: ${detail}`);
      }
      const probe = await probeAgentServer(deps, baseUrl, payload.access_token);
      const record = await storeAgentConnection(deps, workspaceId, String(session.createdBy ?? ""), {
        baseUrl,
        token: payload.access_token,
        authType: "oauth",
        ...(typeof session.label === "string" ? { label: session.label } : {}),
        identity: probe.identity,
        agents: probe.agents.slice(0, 50).map(publicAgentRow).filter((agent) => Boolean(agent.id)),
      });
      await putData(deps, workspaceId, "oauth_sessions", sessionId, {
        ...session,
        status: "ready",
        connectionId: record.id,
        agents: probe.agents,
        error: null,
        updatedAt: nowIso(),
      });
      const createdBy = typeof session.createdBy === "string" && session.createdBy ? session.createdBy : null;
      await syncAgentConnectionTargets(deps, workspaceId, String(record.id), createdBy).catch(() => undefined);
      return html(200, "Connected — you can close this window.");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await putData(deps, workspaceId, "oauth_sessions", sessionId, { ...session, status: "error", error: message, updatedAt: nowIso() });
      return html(400, `Sign-in failed: ${message}`);
    }
  });

  app.get("/api/workspaces/:workspaceId/connections", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canRead(request, workspaceId);
    const [targets, providers, runners, agentServers] = await Promise.all([
      deps.store.listTargets(workspaceId),
      listData(deps, workspaceId, "connections"),
      listData(deps, workspaceId, "runners"),
      listData(deps, workspaceId, "agent_connections"),
    ]);
    return {
      spectraServer: {
        kind: "spectra-server",
        id: ctx.workspace.id,
        name: ctx.workspace.name,
        apiBase: `/api/workspaces/${ctx.workspace.id}`,
        authMode: "ory",
        rbac: { role: ctx.role, viewer: "read", runner: "execute/triage", editor: "catalog/evidence/publish", owner: "membership/workspace" },
        privateExecution: ctx.workspace.kind === "team" ? "managed" : "managed",
      },
      agentTargets: targets.map((target) => ({ ...target, kind: "agent-target" })),
      agentServers: agentServers.map(publicAgentConnection),
      providers: providers.map(publicProvider),
      privateRunners: runners.map((runner) => ({
        id: runner.id,
        name: runner.name,
        kind: "private-runner",
        status: runner.status,
        tokenExpiresAt: runner.tokenExpiresAt,
        lastSeenAt: runner.lastSeenAt ?? null,
        createdAt: runner.createdAt,
        revokedAt: runner.revokedAt ?? null,
      })),
      oauth: {
        supported: true,
        replacement: "Connect agent servers with API keys or PKCE OAuth. Provider API keys use workspace secret references; MCP OAuth is available in Tools, MCP & search settings.",
      },
    };
  });

  app.post("/api/workspaces/:workspaceId/connections/providers", async (request, reply) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const body = bodyOf(request);
    const normalized = validateProviderInput(deps, workspaceId, body);
    await assertSecretRef(deps, workspaceId, normalized.secretRef as string | null);
    const id = typeof body.id === "string" && body.id.trim() ? body.id.trim() : newId();
    if (await getData(deps, workspaceId, "connections", id)) throw conflict("CONNECTION_EXISTS", `Connection ${id} already exists`);
    const timestamp = nowIso();
    const record: Record<string, unknown> = {
      workspaceId,
      kind: "provider",
      ...normalized,
      lastTest: null,
      lastTestedAt: null,
      createdBy: ctx.account.id,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await putData(deps, workspaceId, "connections", id, record);
    await deps.audit(ctx, "connection.created", "connection", id, { kind: "provider", preset: record.preset });
    return reply.code(201).send({ connection: publicProvider({ ...record, id }) });
  });

  app.get("/api/workspaces/:workspaceId/connections/health", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const query = getQuery(request);
    const onlyId = typeof query.id === "string" ? query.id : "";
    const records = await listData(deps, workspaceId, "agent_connections");
    const selected = onlyId ? records.filter((item) => item.id === onlyId) : records;
    if (onlyId && selected.length === 0) throw notFound("Connection");
    const checked = await Promise.all(
      selected.map(async (record) => {
        const checkedAt = nowIso();
        try {
          const probe = await probeAgentServer(deps, String(record.baseUrl ?? ""), agentTokenOf(deps, record));
          return {
            ...publicAgentConnection(record),
            health: { status: "healthy", ok: true, checkedAt, agentCount: probe.agents.length, ...probe.identity },
          };
        } catch (error) {
          const statusCode = error instanceof SpectraError ? error.statusCode : 502;
          return {
            ...publicAgentConnection(record),
            health: {
              status: statusCode === 400 ? "auth" : statusCode === 502 ? "offline" : "error",
              ok: false,
              checkedAt,
              error: error instanceof Error ? error.message : String(error),
            },
          };
        }
      }),
    );
    return { connections: checked };
  });

  app.get("/api/workspaces/:workspaceId/connections/:connectionId/agents", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const connectionId = String(getParams(request).connectionId ?? "");
    const record = await getData(deps, workspaceId, "agent_connections", connectionId);
    if (!record) throw notFound("Connection");
    const baseUrl = String(record.baseUrl ?? "");
    const token = agentTokenOf(deps, record);
    const probe = await probeAgentServer(deps, baseUrl, token);
    const [toolResult, serverCapabilities] = await Promise.all([
      listAgentServerTools(deps, baseUrl, token).catch(() => ({ ok: false, forbidden: false, tools: [] })),
      readAgentServerCapabilities(deps, baseUrl, token).catch(() => null),
    ]);
    const baseAgents = probe.agents.slice(0, 50).map(publicAgentRow).filter((agent) => Boolean(agent.id));
    const details = await Promise.all(
      baseAgents.map((agent) =>
        fetchAgentServerDetail(deps, baseUrl, token, String(agent.id)).catch(() => null),
      ),
    );
    const agents = baseAgents.map((agent, index) => {
      const detail = details[index] ?? null;
      const tools = summarizeAgentTools(detail, toolResult.tools, toolResult.ok);
      const latestVersion = detail?.versions.length
        ? [...detail.versions].sort((a, b) => Number(b.version) - Number(a.version))[0]
        : undefined;
      return {
        ...agent,
        status: toolResult.forbidden ? "insufficient_permission" : detail ? "ready" : "unknown",
        ...(latestVersion ? { latestVersion: latestVersion.version, latestVersionId: latestVersion.id } : {}),
        toolCount: tools.count,
        toolsSummary: { count: tools.count, names: tools.names, available: tools.available },
        tools: tools.tools,
        capabilities: {
          evaluate: Boolean(latestVersion && (agent.deployment_id ?? agent.deploymentId)),
          manageOnServer: true,
          readTools: toolResult.ok,
        },
      };
    });
    return {
      connection: {
        connectionId,
        label: String(record.label ?? record.name ?? record.baseUrl ?? connectionId),
        baseUrl,
        ...(probe.identity.tenantId ? { tenantId: probe.identity.tenantId } : {}),
        ...(probe.identity.principalId ? { principalId: probe.identity.principalId } : {}),
        ...(probe.identity.role ? { role: probe.identity.role } : {}),
        ...(probe.identity.serverVersion ? { serverVersion: probe.identity.serverVersion } : {}),
        status: toolResult.forbidden ? "insufficient_permission" : toolResult.ok ? "ready" : "unknown",
        capabilities: {
          ...(serverCapabilities ?? {}),
          upgrade: false,
          rebind: false,
          uninstall: false,
          manageOnServer: true,
        },
      },
      agents,
    };
  });

  app.post("/api/workspaces/:workspaceId/connections/:connectionId/sync-targets", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const connectionId = String(getParams(request).connectionId ?? "");
    return await syncAgentConnectionTargets(deps, workspaceId, connectionId, ctx.account.id);
  });

  app.get("/api/workspaces/:workspaceId/connections/:connectionId/agents/:agentId", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const params = getParams(request);
    const connectionId = String(params.connectionId ?? "");
    const agentId = String(params.agentId ?? "");
    const record = await getData(deps, workspaceId, "agent_connections", connectionId);
    if (!record) throw notFound("Connection");
    const baseUrl = String(record.baseUrl ?? "");
    const token = agentTokenOf(deps, record);
    const [detail, toolResult] = await Promise.all([
      fetchAgentServerDetail(deps, baseUrl, token, agentId),
      listAgentServerTools(deps, baseUrl, token).catch(() => ({ ok: false, forbidden: false, tools: [] })),
    ]);
    const tools = summarizeAgentTools(detail, toolResult.tools, toolResult.ok);
    return {
      ...detail,
      status: toolResult.forbidden ? "insufficient_permission" : "ready",
      toolsSummary: { count: tools.count, names: tools.names, available: tools.available },
      tools: tools.tools,
      capabilities: {
        evaluate: Boolean(detail.deployments.length),
        manageOnServer: true,
        readTools: toolResult.ok,
      },
    };
  });

  app.get("/api/workspaces/:workspaceId/connections/:connectionId/models", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const connectionId = String(getParams(request).connectionId ?? "");
    const provider = await getData(deps, workspaceId, "connections", connectionId);
    if (!provider) throw notFound("Connection");
    const baseUrl = typeof provider.baseUrl === "string" ? provider.baseUrl.replace(/\/+$/, "") : "";
    if (!baseUrl) throw badRequest("Provider baseUrl is not configured");
    let secret: string | undefined;
    if (provider.authMode === "secret-ref" && typeof provider.secretRef === "string") {
      const ciphertext = await deps.store.getSecretCiphertext(workspaceId, provider.secretRef);
      if (!ciphertext) throw badRequest(`Secret reference ${provider.secretRef} is missing`);
      if (!deps.secretKey) throw new SpectraError(503, "SECRETS_NOT_CONFIGURED", "Workspace secrets are not configured");
      secret = decryptSecret(ciphertext, deps.secretKey);
    }
    let response: Response;
    try {
      response = await agentFetch(deps, `${baseUrl}/models`, {
        headers: secret ? { authorization: `Bearer ${secret}` } : {},
      });
    } catch (error) {
      throw error instanceof SpectraError ? error : new SpectraError(502, "PROVIDER_MODELS_FAILED", error instanceof Error ? error.message : String(error));
    }
    if (!response.ok) {
      throw new SpectraError(502, "PROVIDER_MODELS_FAILED", `Provider models request returned HTTP ${response.status}`);
    }
    const payload = await readJson(response);
    const rows = Array.isArray(payload.data) ? payload.data : Array.isArray(payload.models) ? payload.models : [];
    const models = rows
      .map((item) => {
        if (typeof item === "string") return { id: item };
        const row = asRecord(item);
        const id = typeof row.id === "string" ? row.id : "";
        return id ? { id, ...(typeof row.name === "string" ? { name: row.name } : {}) } : null;
      })
      .filter((item): item is { id: string; name?: string } => Boolean(item));
    return { provider: String(provider.preset ?? "openai"), models };
  });

  app.get("/api/workspaces/:workspaceId/connections/:connectionId", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const connectionId = String(getParams(request).connectionId ?? "");
    const provider = await getData(deps, workspaceId, "connections", connectionId);
    if (provider) return { connection: publicProvider(provider) };
    const agentConnection = await getData(deps, workspaceId, "agent_connections", connectionId);
    if (agentConnection) return { connection: publicAgentConnection(agentConnection) };
    const target = await deps.store.getTarget(workspaceId, connectionId);
    if (target) return { connection: { ...target, kind: "agent-target" } };
    throw notFound("Connection");
  });

  app.put("/api/workspaces/:workspaceId/connections/:connectionId", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const connectionId = String(getParams(request).connectionId ?? "");
    const existing = await getData(deps, workspaceId, "connections", connectionId);
    if (!existing) throw notFound("Connection");
    const body = bodyOf(request);
    const normalized = validateProviderInput(deps, workspaceId, body, existing);
    await assertSecretRef(deps, workspaceId, normalized.secretRef as string | null);
    const updated: Record<string, unknown> = { ...existing, ...normalized, lastTest: null, lastTestedAt: null, updatedAt: nowIso() };
    await putData(deps, workspaceId, "connections", connectionId, updated);
    await deps.audit(ctx, "connection.updated", "connection", connectionId, { kind: "provider", preset: updated.preset });
    return { connection: publicProvider({ ...updated, id: connectionId }) };
  });

  app.delete("/api/workspaces/:workspaceId/connections/:connectionId", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const connectionId = String(getParams(request).connectionId ?? "");
    const provider = await getData(deps, workspaceId, "connections", connectionId);
    if (provider) {
      await deps.store.deleteWorkflow(workspaceId, "connections", connectionId);
      await deps.audit(ctx, "connection.forgotten", "connection", connectionId, { kind: "provider" });
      return { ok: true };
    }
    const agentConnection = await getData(deps, workspaceId, "agent_connections", connectionId);
    if (agentConnection) {
      await deps.store.deleteWorkflow(workspaceId, "agent_connections", connectionId);
      await deps.audit(ctx, "connection.forgotten", "connection", connectionId, { kind: "agent-server" });
      return { ok: true };
    }
    throw notFound("Connection");
  });

  app.post("/api/workspaces/:workspaceId/connections/:connectionId/test", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const connectionId = String(getParams(request).connectionId ?? "");
    const body = bodyOf(request);
    const provider = await getData(deps, workspaceId, "connections", connectionId);
    if (provider) {
      const started = Date.now();
      const baseUrl = typeof provider.baseUrl === "string" ? provider.baseUrl : "";
      let result: Record<string, unknown>;
      if (!baseUrl) {
        result = { ok: false, mode: "configuration", message: "Provider baseUrl is not configured", latencyMs: 0 };
      } else {
        try {
          validateTargetUrl(baseUrl, deps.policy);
          await assertNetworkAllowed(new URL(baseUrl), deps.policy, deps.lookupImpl);
          let secret: string | undefined;
          if (provider.authMode === "secret-ref" && typeof provider.secretRef === "string") {
            const ciphertext = await deps.store.getSecretCiphertext(workspaceId, provider.secretRef);
            if (!ciphertext) throw new Error(`Secret reference ${provider.secretRef} is missing`);
            if (!deps.secretKey) throw new Error("Workspace secrets are not configured on this deployment");
            secret = decryptSecret(ciphertext, deps.secretKey);
          }
          const fetchImpl = deps.fetchImpl ?? fetch;
          const response = await fetchImpl(`${baseUrl.replace(/\/+$/, "")}/models`, {
            method: "GET",
            headers: { accept: "application/json", ...(secret ? { authorization: `Bearer ${secret}` } : {}) },
            redirect: "error",
            signal: AbortSignal.timeout(deps.policy.timeoutMs),
          });
          result = {
            ok: response.ok,
            mode: "live_request",
            status: response.status,
            message: response.ok ? "Provider endpoint responded successfully" : `Provider endpoint returned HTTP ${response.status}`,
            latencyMs: Date.now() - started,
          };
        } catch (error) {
          result = {
            ok: false,
            mode: "live_request",
            message: error instanceof TargetExecutionError ? `${error.code}: ${error.message}` : error instanceof Error ? error.message : "Provider test failed",
            latencyMs: Date.now() - started,
          };
        }
      }
      const timestamp = nowIso();
      await putData(deps, workspaceId, "connections", connectionId, { ...provider, lastTest: result, lastTestedAt: timestamp, updatedAt: timestamp });
      await deps.audit(ctx, "connection.tested", "connection", connectionId, { kind: "provider", ok: result.ok });
      return { test: result, connection: publicProvider({ ...provider, lastTest: result, lastTestedAt: timestamp, id: connectionId }) };
    }
    const agentConnection = await getData(deps, workspaceId, "agent_connections", connectionId);
    if (agentConnection) {
      try {
        const probe = await probeAgentServer(deps, String(agentConnection.baseUrl ?? ""), agentTokenOf(deps, agentConnection));
        await deps.audit(ctx, "connection.tested", "connection", connectionId, { kind: "agent-server", ok: true });
        return {
          test: { ok: true, mode: "agent-server", agentCount: probe.agents.length, agents: probe.agents },
          connection: publicAgentConnection(agentConnection),
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await deps.audit(ctx, "connection.tested", "connection", connectionId, { kind: "agent-server", ok: false });
        return { test: { ok: false, mode: "agent-server", error: "agent_server_unavailable", message } };
      }
    }
    const target = await deps.store.getTarget(workspaceId, connectionId);
    if (!target) throw notFound("Connection");
    const input = typeof body.input === "string" ? body.input.slice(0, 10_000) : "ping";
    try {
      const config = target.config as HttpTargetConfig;
      let secret: string | undefined;
      if (config.secretRef) {
        const ciphertext = await deps.store.getSecretCiphertext(workspaceId, config.secretRef);
        if (!ciphertext) throw new TargetExecutionError("secret_unavailable", `Workspace secret "${config.secretRef}" is missing`);
        if (!deps.secretKey) throw new TargetExecutionError("secret_unavailable", "Workspace secrets are not configured");
        secret = decryptSecret(ciphertext, deps.secretKey);
      }
      const outcome = await executeTarget(
        { id: target.id, name: target.name, kind: target.kind, config: target.config },
        input,
        {
          policy: deps.policy,
          ...(secret ? { secret } : {}),
          ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
          ...(deps.lookupImpl ? { lookupImpl: deps.lookupImpl } : {}),
        },
      );
      await deps.audit(ctx, "connection.tested", "connection", connectionId, { kind: "agent-target", ok: true });
      return { test: { ok: true, mode: "agent-target", actual: outcome.actual, latencyMs: outcome.latencyMs } };
    } catch (error) {
      if (error instanceof TargetExecutionError) {
        await deps.audit(ctx, "connection.tested", "connection", connectionId, { kind: "agent-target", ok: false, error: error.code });
        return { test: { ok: false, mode: "agent-target", error: error.code, message: error.message } };
      }
      throw error;
    }
  });
}
