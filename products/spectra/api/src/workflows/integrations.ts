import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { decryptSecret, encryptSecret } from "../crypto.js";
import { SpectraError, badRequest, conflict, notFound } from "../errors.js";
import { assertNetworkAllowed, validateTargetUrl } from "../engine.js";
import {
  type WorkflowDeps,
  asRecord,
  bodyOf,
  delData,
  getData,
  getParams,
  getQuery,
  listData,
  nowIso,
  putData,
  str,
  workspaceParam,
} from "./util.js";

const TOOL_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const TOOL_KINDS = new Set(["echo", "http", "mcp", "custom"]);
const MCP_TRANSPORTS = new Set(["streamable_http", "sse"]);
const MCP_AUTH_TYPES = new Set(["none", "bearer", "oauth"]);

export const WEB_SEARCH_PRESETS = [
  { id: "tavily", name: "Tavily", defaultBaseUrl: "https://api.tavily.com" },
  { id: "brave", name: "Brave Search", defaultBaseUrl: "https://api.search.brave.com" },
  { id: "exa", name: "Exa", defaultBaseUrl: "https://api.exa.ai" },
] as const;

type WebSearchProvider = (typeof WEB_SEARCH_PRESETS)[number]["id"];

function isWebSearchProvider(value: string): value is WebSearchProvider {
  return WEB_SEARCH_PRESETS.some((preset) => preset.id === value);
}

function requireSecretKey(deps: WorkflowDeps): Buffer {
  if (!deps.secretKey) throw new SpectraError(503, "SECRETS_NOT_CONFIGURED", "Workspace secrets are not configured on this deployment");
  return deps.secretKey;
}

function maskedValue(encrypted: unknown, deps: WorkflowDeps): string | null {
  if (typeof encrypted !== "string" || !encrypted || !deps.secretKey) return null;
  try {
    const plain = decryptSecret(encrypted, deps.secretKey);
    return plain ? `••••${plain.slice(-4)}` : null;
  } catch {
    return null;
  }
}

function cleanJsonObject(value: unknown, label: string, fallback: Record<string, unknown>): Record<string, unknown> {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error(`must be a JSON object`);
      return parsed as Record<string, unknown>;
    } catch (error) {
      if (error instanceof Error && /must be a JSON object/.test(error.message)) throw badRequest(`${label} must be a JSON object`);
      throw badRequest(`${label} is not valid JSON`);
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw badRequest(`${label} must be a JSON object`);
  return value as Record<string, unknown>;
}

async function safeFetch(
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
    throw new SpectraError(502, "OUTBOUND_REQUEST_FAILED", `Request to ${url} failed: ${error instanceof Error ? error.message : String(error)}`);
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

/* ----------------------------------------------------------------- tools */

function publicTool(record: Record<string, unknown>, deps: WorkflowDeps): Record<string, unknown> {
  const encrypted = asRecord(record.encryptedCredentials);
  const maskedCredentials: Record<string, string | null> = {};
  for (const [name, value] of Object.entries(encrypted)) maskedCredentials[name] = maskedValue(value, deps);
  const credentialNames = Object.keys(encrypted).sort();
  return {
    id: String(record.id),
    name: String(record.name),
    kind: String(record.kind ?? "custom"),
    ...(record.description ? { description: String(record.description) } : {}),
    ...(record.url ? { url: String(record.url) } : {}),
    inputSchema: asRecord(record.inputSchema),
    config: asRecord(record.config),
    ...(Array.isArray(record.requiredGrants) && record.requiredGrants.length ? { requiredGrants: record.requiredGrants } : {}),
    ...(record.requiresApproval === true ? { requiresApproval: true } : {}),
    ...(record.timeoutMs !== undefined ? { timeoutMs: record.timeoutMs } : {}),
    credentialNames,
    maskedCredentials,
    hasCredentials: credentialNames.length > 0,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function cleanCredentialName(name: string): string {
  const trimmed = name.trim();
  if (!TOOL_NAME_PATTERN.test(trimmed)) throw badRequest(`invalid credential name: ${name}`);
  return trimmed;
}

function encryptCredentials(deps: WorkflowDeps, credentials: unknown): Record<string, string> {
  if (credentials === undefined || credentials === null) return {};
  if (typeof credentials !== "object" || Array.isArray(credentials)) throw badRequest("credentials must be an object");
  const key = requireSecretKey(deps);
  const encrypted: Record<string, string> = {};
  for (const [rawName, value] of Object.entries(credentials as Record<string, unknown>)) {
    const name = cleanCredentialName(rawName);
    if (typeof value === "string" && value) encrypted[name] = encryptSecret(value, key);
  }
  return encrypted;
}

function cleanToolName(value: unknown): string {
  const name = str(value, "name", { max: 80 })!;
  if (!TOOL_NAME_PATTERN.test(name)) throw badRequest("tool name must start with a letter or digit and use letters, digits, dots, dashes, or underscores (max 80 chars)");
  return name;
}

function cleanToolKind(value: unknown, fallback: string): string {
  const kind = value === undefined ? fallback : String(value).trim() || fallback;
  if (!TOOL_KINDS.has(kind)) throw badRequest(`tool kind must be one of: ${[...TOOL_KINDS].join(", ")}`);
  return kind;
}

/* ------------------------------------------------------------ web search */

function publicWebSearchCredential(record: Record<string, unknown> | undefined, provider: WebSearchProvider, deps: WorkflowDeps): Record<string, unknown> {
  return {
    provider,
    hasApiKey: Boolean(record?.encryptedKey),
    maskedKey: maskedValue(record?.encryptedKey, deps),
    baseUrl: typeof record?.baseUrl === "string" ? record.baseUrl : "",
  };
}

async function testWebSearch(deps: WorkflowDeps, provider: WebSearchProvider, apiKey: string, baseUrl?: string): Promise<Record<string, unknown>> {
  if (!apiKey.trim()) throw badRequest(`an API key is required to test ${provider}`);
  const preset = WEB_SEARCH_PRESETS.find((item) => item.id === provider)!;
  const base = (baseUrl?.trim() || preset.defaultBaseUrl).replace(/\/+$/, "");
  const started = Date.now();
  let url: string;
  let init: { method?: string; headers?: Record<string, string>; body?: string };
  if (provider === "tavily") {
    url = `${base}/search`;
    init = {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ query: "Kasitek", search_depth: "basic", include_answer: false, max_results: 1 }),
    };
  } else if (provider === "brave") {
    url = `${base}/res/v1/web/search?q=Kasitek&count=1`;
    init = { headers: { "x-subscription-token": apiKey } };
  } else {
    url = `${base}/search`;
    init = {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ query: "Kasitek", type: "auto", numResults: 1, contents: { highlights: true } }),
    };
  }
  const response = await safeFetch(deps, url, init);
  const text = await response.text();
  if (!response.ok) {
    let detail = "";
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const message = parsed.error && typeof parsed.error === "object" ? (parsed.error as Record<string, unknown>).message : parsed.message ?? parsed.error;
      detail = typeof message === "string" ? `: ${message}` : "";
    } catch {
      detail = text.trim() ? `: ${text.trim().slice(0, 160)}` : "";
    }
    throw new SpectraError(400, "WEB_SEARCH_TEST_FAILED", `${preset.name} rejected the test request (HTTP ${response.status})${detail}`);
  }
  let payload: Record<string, unknown> = {};
  try {
    payload = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    payload = {};
  }
  const count =
    provider === "brave"
      ? Array.isArray(asRecord(payload.web).results)
        ? (asRecord(payload.web).results as unknown[]).length
        : 0
      : Array.isArray(payload.results)
        ? payload.results.length
        : 0;
  return { ok: true, provider, resultCount: count, latencyMs: Date.now() - started };
}

/* ------------------------------------------------------------------- mcp */

function publicMcp(record: Record<string, unknown>, deps: WorkflowDeps): Record<string, unknown> {
  return {
    id: String(record.id),
    name: String(record.name),
    serverUrl: String(record.serverUrl),
    transport: String(record.transport ?? "streamable_http"),
    authType: String(record.authType ?? "none"),
    ...(record.catalogueId ? { catalogueId: String(record.catalogueId) } : {}),
    ...(Array.isArray(record.includeTools) && record.includeTools.length ? { includeTools: record.includeTools } : {}),
    ...(record.risk ? { risk: String(record.risk) } : {}),
    hasToken: Boolean(record.encryptedToken),
    maskedToken:
      record.authType === "oauth"
        ? (() => {
            const tokens = parseTokenSet(record.encryptedToken, deps);
            return tokens?.access_token ? `••••${tokens.access_token.slice(-4)}` : null;
          })()
        : maskedValue(record.encryptedToken, deps),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function cleanMcpName(value: unknown): string {
  const name = str(value, "name", { max: 120 })!;
  return name;
}

function cleanMcpUrl(value: unknown, deps: WorkflowDeps): string {
  const raw = str(value, "serverUrl", { max: 2000 })!;
  validateTargetUrl(raw, deps.policy);
  const parsed = new URL(raw);
  if (parsed.username || parsed.password || parsed.hash) throw badRequest("MCP server URL must not contain credentials or a fragment");
  return raw.trim();
}

function parseTokenSet(encrypted: unknown, deps: WorkflowDeps): { access_token?: string; refresh_token?: string; expires_at?: number; client_id?: string; token_endpoint?: string; resource?: string } | undefined {
  if (typeof encrypted !== "string" || !encrypted) return undefined;
  try {
    const parsed = JSON.parse(decryptSecret(encrypted, requireSecretKey(deps))) as Record<string, unknown>;
    return parsed && typeof parsed === "object" ? parsed : undefined;
  } catch {
    return undefined;
  }
}

async function resolveMcpCredentials(deps: WorkflowDeps, record: Record<string, unknown>): Promise<string> {
  const encrypted = record.encryptedToken;
  if (!encrypted || typeof encrypted !== "string") {
    if (record.authType === "oauth") throw badRequest(`OAuth sign-in not completed for MCP connection ${String(record.name)}`);
    return "";
  }
  if (record.authType !== "oauth") return decryptSecret(encrypted, requireSecretKey(deps));
  const tokens = parseTokenSet(encrypted, deps);
  if (!tokens?.access_token) throw badRequest(`OAuth sign-in not completed for MCP connection ${String(record.name)}`);
  if (tokens.expires_at && tokens.expires_at < Date.now() + 60_000 && tokens.refresh_token && tokens.token_endpoint) {
    const form = new URLSearchParams({ grant_type: "refresh_token", refresh_token: tokens.refresh_token });
    if (tokens.client_id) form.set("client_id", tokens.client_id);
    if (tokens.resource) form.set("resource", tokens.resource);
    const response = await safeFetch(deps, tokens.token_endpoint, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    const payload = await readJson(response);
    if (!response.ok || typeof payload.access_token !== "string") throw badRequest("OAuth token refresh failed — reconnect this MCP server");
    const next = {
      ...tokens,
      access_token: payload.access_token,
      ...(typeof payload.refresh_token === "string" ? { refresh_token: payload.refresh_token } : {}),
      ...(typeof payload.expires_in === "number" ? { expires_at: Date.now() + payload.expires_in * 1000 } : {}),
    };
    await putData(deps, String(record.workspaceId ?? ""), "mcp_connections", String(record.id), {
      ...record,
      encryptedToken: encryptSecret(JSON.stringify(next), requireSecretKey(deps)),
      updatedAt: nowIso(),
    });
    return next.access_token;
  }
  return tokens.access_token;
}

function parseProbePayload(text: string, contentType: string): Record<string, unknown> {
  const trimmed = text.trim();
  if (!trimmed) return {};
  if (contentType.includes("text/event-stream")) {
    const payloads: Array<Record<string, unknown>> = [];
    for (const line of trimmed.split(/\r?\n/)) {
      if (!line.startsWith("data:")) continue;
      try {
        const parsed = JSON.parse(line.slice(5).trim()) as Record<string, unknown>;
        payloads.push(parsed);
      } catch {
        // skip keep-alives
      }
    }
    return payloads.find((entry) => "result" in entry || "error" in entry) ?? payloads.at(-1) ?? {};
  }
  try {
    return JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    return {};
  }
}

async function mcpPost(deps: WorkflowDeps, url: string, token: string, body: Record<string, unknown>, sessionId?: string): Promise<{ payload: Record<string, unknown>; sessionId: string }> {
  const response = await safeFetch(deps, url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(sessionId ? { "mcp-session-id": sessionId } : {}),
    },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  const payload = parseProbePayload(text, response.headers.get("content-type") ?? "");
  if (!response.ok) {
    const rpcError = asRecord(payload.error).message;
    const detail = typeof rpcError === "string" ? rpcError : text.trim().slice(0, 160);
    throw new SpectraError(502, "MCP_PROBE_FAILED", `MCP server returned HTTP ${response.status}${detail ? `: ${detail}` : ""}`);
  }
  if (payload.error && typeof payload.error === "object") {
    const message = asRecord(payload.error).message;
    throw new SpectraError(502, "MCP_PROBE_FAILED", `MCP server error: ${typeof message === "string" ? message : "request failed"}`);
  }
  return { payload, sessionId: response.headers.get("mcp-session-id") ?? sessionId ?? "" };
}

async function probeMcp(deps: WorkflowDeps, record: Record<string, unknown>): Promise<Record<string, unknown>> {
  const token = await resolveMcpCredentials(deps, record);
  const serverUrl = String(record.serverUrl ?? "");
  const initialized = await mcpPost(deps, serverUrl, token, {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "kasitek-spectra", version: "0.2.0" } },
  });
  const sessionId = initialized.sessionId;
  await mcpPost(deps, serverUrl, token, { jsonrpc: "2.0", method: "notifications/initialized" }, sessionId).catch(() => undefined);
  const listed = await mcpPost(deps, serverUrl, token, { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }, sessionId);
  const result = asRecord(listed.payload.result);
  const tools = Array.isArray(result.tools)
    ? result.tools
        .map((tool) => (tool && typeof tool === "object" ? String((tool as Record<string, unknown>).name ?? "") : ""))
        .filter(Boolean)
    : [];
  return { ok: true, name: String(record.name ?? ""), toolCount: tools.length, tools };
}

async function fetchJsonObject(deps: WorkflowDeps, url: string): Promise<Record<string, unknown> | undefined> {
  try {
    const response = await safeFetch(deps, url);
    if (!response.ok) return undefined;
    return await readJson(response);
  } catch {
    return undefined;
  }
}

function parseWwwAuthenticate(header: string): Map<string, string> {
  const params = new Map<string, string>();
  for (const match of header.matchAll(/(\w+)="([^"]*)"/g)) params.set(match[1]!, match[2]!);
  return params;
}

async function discoverMcpOAuth(deps: WorkflowDeps, serverUrl: string): Promise<{
  resource: string;
  issuer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  registrationEndpoint?: string;
  scopes: string[];
}> {
  const target = new URL(serverUrl);
  let resourceMetadataUrl: string | undefined;
  let challengeScopes: string[] = [];
  try {
    const probe = await safeFetch(deps, serverUrl, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "kasitek-spectra", version: "0.2.0" } },
      }),
    });
    const challenge = parseWwwAuthenticate(probe.headers.get("www-authenticate") ?? "");
    resourceMetadataUrl = challenge.get("resource_metadata");
    challengeScopes = (challenge.get("scope") ?? "").split(/\s+/).filter(Boolean);
    await probe.body?.cancel().catch(() => undefined);
  } catch {
    // Fall through to metadata guesses.
  }
  const candidates = [
    ...(resourceMetadataUrl ? [resourceMetadataUrl] : []),
    `${target.origin}/.well-known/oauth-protected-resource${target.pathname}`,
    `${target.origin}/.well-known/oauth-protected-resource`,
  ];
  let resourceDoc: Record<string, unknown> | undefined;
  for (const candidate of candidates) {
    resourceDoc = await fetchJsonObject(deps, candidate);
    if (Array.isArray(resourceDoc?.authorization_servers) && resourceDoc.authorization_servers.length > 0) break;
  }
  if (!resourceDoc || !Array.isArray(resourceDoc.authorization_servers) || resourceDoc.authorization_servers.length === 0) {
    throw badRequest(`No OAuth protected-resource metadata found for ${serverUrl}`);
  }
  const issuer = String(resourceDoc.authorization_servers[0]).replace(/\/+$/, "");
  const resource = typeof resourceDoc.resource === "string" ? resourceDoc.resource : serverUrl;
  const asDoc =
    (await fetchJsonObject(deps, `${issuer}/.well-known/oauth-authorization-server`)) ??
    (await fetchJsonObject(deps, `${issuer}/.well-known/openid-configuration`));
  if (!asDoc || typeof asDoc.authorization_endpoint !== "string" || typeof asDoc.token_endpoint !== "string") {
    throw badRequest(`No OAuth authorization-server metadata found at ${issuer}`);
  }
  const scopes =
    challengeScopes.length > 0
      ? challengeScopes
      : Array.isArray(resourceDoc.scopes_supported)
        ? resourceDoc.scopes_supported.map(String)
        : Array.isArray(asDoc.scopes_supported)
          ? asDoc.scopes_supported.map(String)
          : [];
  return {
    resource,
    issuer: typeof asDoc.issuer === "string" ? asDoc.issuer : issuer,
    authorizationEndpoint: asDoc.authorization_endpoint,
    tokenEndpoint: asDoc.token_endpoint,
    ...(typeof asDoc.registration_endpoint === "string" ? { registrationEndpoint: asDoc.registration_endpoint } : {}),
    scopes,
  };
}

async function registerMcpOAuthClient(deps: WorkflowDeps, discovery: { registrationEndpoint?: string; scopes: string[] }, redirectUri: string, clientName: string): Promise<string> {
  if (!discovery.registrationEndpoint) throw badRequest("This MCP server requires a pre-registered OAuth client — connect it with an API key instead");
  const response = await safeFetch(deps, discovery.registrationEndpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: clientName || "Kasitek Spectra",
      redirect_uris: [redirectUri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      ...(discovery.scopes.length ? { scope: discovery.scopes.join(" ") } : {}),
    }),
  });
  const payload = await readJson(response);
  if (!response.ok || typeof payload.client_id !== "string") {
    const detail = typeof payload.error_description === "string" ? payload.error_description : typeof payload.error === "string" ? payload.error : `HTTP ${response.status}`;
    throw badRequest(`OAuth client registration failed: ${detail}`);
  }
  return payload.client_id;
}

function mcpRedirectUri(request: FastifyRequest, deps: WorkflowDeps, workspaceId: string): string {
  const originHeader = typeof request.headers.origin === "string" ? request.headers.origin : "";
  const origin = deps.config.frontendUrl ?? (originHeader || `${request.protocol}://${request.headers.host}`);
  return `${origin.replace(/\/+$/, "")}/api/workspaces/${workspaceId}/settings/mcp-connections/oauth/callback`;
}

export function registerIntegrationRoutes(app: FastifyInstance, deps: WorkflowDeps): void {
  /* ---------------------------------------------------------------- tools */
  app.get("/api/workspaces/:workspaceId/settings/tools", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const tools = (await listData(deps, workspaceId, "tool_configs")).map((record) => publicTool(record, deps));
    return { secretsConfigured: Boolean(deps.secretKey), tools };
  });

  app.post("/api/workspaces/:workspaceId/settings/tools", async (request, reply) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const body = bodyOf(request);
    const name = cleanToolName(body.name);
    const existing = await listData(deps, workspaceId, "tool_configs");
    if (existing.some((item) => String(item.name).toLowerCase() === name.toLowerCase())) {
      throw conflict("TOOL_EXISTS", `tool config already exists: ${name}`);
    }
    const timestamp = nowIso();
    const record: Record<string, unknown> = {
      id: randomUUID(),
      workspaceId,
      name,
      kind: cleanToolKind(body.kind, "custom"),
      description: typeof body.description === "string" ? body.description.trim() : "",
      url: typeof body.url === "string" ? body.url.trim() : "",
      inputSchema: cleanJsonObject(body.inputSchema, "tool inputSchema", { type: "object", properties: {} }),
      config: cleanJsonObject(body.config, "tool config", {}),
      requiredGrants: Array.isArray(body.requiredGrants) ? body.requiredGrants.map(String).map((item) => item.trim()).filter(Boolean) : [],
      requiresApproval: body.requiresApproval === true,
      ...(body.timeoutMs !== undefined && Number.isFinite(Number(body.timeoutMs)) && Number(body.timeoutMs) > 0 ? { timeoutMs: Math.round(Number(body.timeoutMs)) } : {}),
      encryptedCredentials: encryptCredentials(deps, body.credentials),
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await putData(deps, workspaceId, "tool_configs", String(record.id), record);
    await deps.audit(ctx, "tool.created", "tool", String(record.id), { name });
    return reply.code(201).send({ tool: publicTool(record, deps) });
  });

  app.put("/api/workspaces/:workspaceId/settings/tools/:toolId", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const toolId = String(getParams(request).toolId ?? "");
    const existing = await getData(deps, workspaceId, "tool_configs", toolId);
    if (!existing) throw notFound("Tool config");
    const body = bodyOf(request);
    const name = body.name !== undefined ? cleanToolName(body.name) : String(existing.name);
    if (name.toLowerCase() !== String(existing.name).toLowerCase()) {
      const all = await listData(deps, workspaceId, "tool_configs");
      if (all.some((item) => item.id !== toolId && String(item.name).toLowerCase() === name.toLowerCase())) {
        throw conflict("TOOL_EXISTS", `tool config already exists: ${name}`);
      }
    }
    const encryptedCredentials = { ...asRecord(existing.encryptedCredentials) };
    if (Array.isArray(body.removedCredentials)) {
      for (const raw of body.removedCredentials) delete encryptedCredentials[cleanCredentialName(String(raw))];
    }
    Object.assign(encryptedCredentials, encryptCredentials(deps, body.credentials));
    const updated: Record<string, unknown> = {
      ...existing,
      name,
      kind: body.kind !== undefined ? cleanToolKind(body.kind, String(existing.kind ?? "custom")) : existing.kind,
      description: body.description !== undefined ? String(body.description).trim() : existing.description,
      url: body.url !== undefined ? String(body.url).trim() : existing.url,
      inputSchema: body.inputSchema !== undefined ? cleanJsonObject(body.inputSchema, "tool inputSchema", asRecord(existing.inputSchema)) : existing.inputSchema,
      config: body.config !== undefined ? cleanJsonObject(body.config, "tool config", asRecord(existing.config)) : existing.config,
      requiredGrants:
        body.requiredGrants !== undefined
          ? Array.isArray(body.requiredGrants)
            ? body.requiredGrants.map(String).map((item) => item.trim()).filter(Boolean)
            : []
          : existing.requiredGrants,
      requiresApproval: body.requiresApproval !== undefined ? body.requiresApproval === true : existing.requiresApproval,
      ...(body.timeoutMs !== undefined
        ? Number.isFinite(Number(body.timeoutMs)) && Number(body.timeoutMs) > 0
          ? { timeoutMs: Math.round(Number(body.timeoutMs)) }
          : { timeoutMs: undefined }
        : {}),
      encryptedCredentials,
      updatedAt: nowIso(),
    };
    await putData(deps, workspaceId, "tool_configs", toolId, updated);
    await deps.audit(ctx, "tool.updated", "tool", toolId, { name });
    return { tool: publicTool({ ...updated, id: toolId }, deps) };
  });

  app.delete("/api/workspaces/:workspaceId/settings/tools/:toolId", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const toolId = String(getParams(request).toolId ?? "");
    if (!(await delData(deps, workspaceId, "tool_configs", toolId))) throw notFound("Tool config");
    await deps.audit(ctx, "tool.deleted", "tool", toolId);
    return { deleted: true };
  });

  /* ----------------------------------------------------------- web search */
  app.get("/api/workspaces/:workspaceId/settings/web-search", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const records = await listData(deps, workspaceId, "web_search_credentials");
    const providers = WEB_SEARCH_PRESETS.map((preset) => ({
      id: preset.id,
      name: preset.name,
      defaultBaseUrl: preset.defaultBaseUrl,
      ...publicWebSearchCredential(
        records.find((record) => record.provider === preset.id),
        preset.id,
        deps,
      ),
    }));
    return { secretsConfigured: Boolean(deps.secretKey), providers };
  });

  app.put("/api/workspaces/:workspaceId/settings/web-search/:provider", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const provider = String(getParams(request).provider ?? "");
    if (!isWebSearchProvider(provider)) throw badRequest(`unsupported web search provider: ${provider}`);
    const key = requireSecretKey(deps);
    const existing = await getData(deps, workspaceId, "web_search_credentials", provider);
    const body = bodyOf(request);
    const apiKey = typeof body.apiKey === "string" && body.apiKey.trim() ? body.apiKey.trim() : "";
    const encryptedKey = apiKey ? encryptSecret(apiKey, key) : existing?.encryptedKey ?? "";
    if (!encryptedKey) throw badRequest(`an API key is required for ${provider}`);
    let baseUrl = typeof existing?.baseUrl === "string" ? existing.baseUrl : "";
    if (body.baseUrl !== undefined) {
      const next = String(body.baseUrl ?? "").trim();
      if (next) validateTargetUrl(next, deps.policy);
      baseUrl = next;
    }
    const timestamp = nowIso();
    const record: Record<string, unknown> = {
      id: provider,
      workspaceId,
      provider,
      encryptedKey: typeof encryptedKey === "string" ? encryptedKey : "",
      baseUrl,
      createdAt: existing?.createdAt ?? timestamp,
      updatedAt: timestamp,
    };
    await putData(deps, workspaceId, "web_search_credentials", provider, record);
    await deps.audit(ctx, "web_search.saved", "web_search", provider, { baseUrl });
    return { credential: publicWebSearchCredential(record, provider, deps) };
  });

  app.delete("/api/workspaces/:workspaceId/settings/web-search/:provider", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const provider = String(getParams(request).provider ?? "");
    if (!isWebSearchProvider(provider)) throw badRequest(`unsupported web search provider: ${provider}`);
    if (!(await delData(deps, workspaceId, "web_search_credentials", provider))) throw notFound("Web search credential");
    await deps.audit(ctx, "web_search.deleted", "web_search", provider);
    return { deleted: true };
  });

  app.post("/api/workspaces/:workspaceId/settings/web-search/:provider/test", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const provider = String(getParams(request).provider ?? "");
    if (!isWebSearchProvider(provider)) throw badRequest(`unsupported web search provider: ${provider}`);
    const body = bodyOf(request);
    const existing = await getData(deps, workspaceId, "web_search_credentials", provider);
    let apiKey = typeof body.apiKey === "string" ? body.apiKey : "";
    if (!apiKey && typeof existing?.encryptedKey === "string" && existing.encryptedKey) {
      apiKey = decryptSecret(existing.encryptedKey, requireSecretKey(deps));
    }
    const baseUrl = typeof body.baseUrl === "string" ? body.baseUrl : typeof existing?.baseUrl === "string" ? existing.baseUrl : undefined;
    return await testWebSearch(deps, provider, apiKey, baseUrl);
  });

  /* ------------------------------------------------------------------ mcp */
  app.get("/api/workspaces/:workspaceId/settings/mcp-connections", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const connections = (await listData(deps, workspaceId, "mcp_connections")).map((record) => publicMcp(record, deps));
    return { secretsConfigured: Boolean(deps.secretKey), connections };
  });

  app.post("/api/workspaces/:workspaceId/settings/mcp-connections", async (request, reply) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const body = bodyOf(request);
    const name = cleanMcpName(body.name);
    const existing = await listData(deps, workspaceId, "mcp_connections");
    if (existing.some((item) => String(item.name).toLowerCase() === name.toLowerCase())) {
      throw conflict("MCP_CONNECTION_EXISTS", `MCP connection config already exists: ${name}`);
    }
    const authType = String(body.authType ?? "none").trim().toLowerCase();
    if (!MCP_AUTH_TYPES.has(authType)) throw badRequest(`MCP auth type must be one of: ${[...MCP_AUTH_TYPES].join(", ")}`);
    const serverUrl = cleanMcpUrl(body.serverUrl, deps);
    const transport = String(body.transport ?? (serverUrl.toLowerCase().endsWith("/sse") ? "sse" : "streamable_http")).trim().toLowerCase();
    if (!MCP_TRANSPORTS.has(transport)) throw badRequest(`MCP transport must be one of: ${[...MCP_TRANSPORTS].join(", ")}`);
    const token = typeof body.token === "string" && body.token ? body.token : "";
    const encryptedToken = token ? encryptSecret(token, requireSecretKey(deps)) : "";
    const timestamp = nowIso();
    const record: Record<string, unknown> = {
      id: randomUUID(),
      workspaceId,
      name,
      serverUrl,
      transport,
      authType,
      catalogueId: typeof body.catalogueId === "string" ? body.catalogueId.trim() : "",
      includeTools: Array.isArray(body.includeTools) ? body.includeTools.map(String).map((item) => item.trim()).filter(Boolean) : [],
      risk: typeof body.risk === "string" ? body.risk.trim().toLowerCase() : "",
      encryptedToken,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await putData(deps, workspaceId, "mcp_connections", String(record.id), record);
    await deps.audit(ctx, "mcp_connection.created", "mcp_connection", String(record.id), { name, authType });
    return reply.code(201).send({ connection: publicMcp(record, deps) });
  });

  app.put("/api/workspaces/:workspaceId/settings/mcp-connections/:connectionId", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const connectionId = String(getParams(request).connectionId ?? "");
    const existing = await getData(deps, workspaceId, "mcp_connections", connectionId);
    if (!existing) throw notFound("MCP connection config");
    const body = bodyOf(request);
    const name = body.name !== undefined ? cleanMcpName(body.name) : String(existing.name);
    if (name.toLowerCase() !== String(existing.name).toLowerCase()) {
      const all = await listData(deps, workspaceId, "mcp_connections");
      if (all.some((item) => item.id !== connectionId && String(item.name).toLowerCase() === name.toLowerCase())) {
        throw conflict("MCP_CONNECTION_EXISTS", `MCP connection config already exists: ${name}`);
      }
    }
    const authType = body.authType !== undefined ? String(body.authType).trim().toLowerCase() : String(existing.authType ?? "none");
    if (!MCP_AUTH_TYPES.has(authType)) throw badRequest(`MCP auth type must be one of: ${[...MCP_AUTH_TYPES].join(", ")}`);
    const transport = body.transport !== undefined ? String(body.transport).trim().toLowerCase() : String(existing.transport ?? "streamable_http");
    if (!MCP_TRANSPORTS.has(transport)) throw badRequest(`MCP transport must be one of: ${[...MCP_TRANSPORTS].join(", ")}`);
    const serverUrl = body.serverUrl !== undefined ? cleanMcpUrl(body.serverUrl, deps) : String(existing.serverUrl);
    let encryptedToken = typeof existing.encryptedToken === "string" ? existing.encryptedToken : "";
    if (body.clearToken === true) encryptedToken = "";
    else if (typeof body.token === "string" && body.token) encryptedToken = encryptSecret(body.token, requireSecretKey(deps));
    else if (authType !== String(existing.authType ?? "none") && authType !== "oauth") encryptedToken = "";
    const updated: Record<string, unknown> = {
      ...existing,
      name,
      serverUrl,
      transport,
      authType,
      catalogueId: body.catalogueId !== undefined ? String(body.catalogueId).trim() : existing.catalogueId,
      includeTools:
        body.includeTools !== undefined
          ? Array.isArray(body.includeTools)
            ? body.includeTools.map(String).map((item) => item.trim()).filter(Boolean)
            : []
          : existing.includeTools,
      risk: body.risk !== undefined ? String(body.risk).trim().toLowerCase() : existing.risk,
      encryptedToken,
      updatedAt: nowIso(),
    };
    await putData(deps, workspaceId, "mcp_connections", connectionId, updated);
    await deps.audit(ctx, "mcp_connection.updated", "mcp_connection", connectionId, { name, authType });
    return { connection: publicMcp({ ...updated, id: connectionId }, deps) };
  });

  app.delete("/api/workspaces/:workspaceId/settings/mcp-connections/:connectionId", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const connectionId = String(getParams(request).connectionId ?? "");
    if (!(await delData(deps, workspaceId, "mcp_connections", connectionId))) throw notFound("MCP connection config");
    await deps.audit(ctx, "mcp_connection.deleted", "mcp_connection", connectionId);
    return { deleted: true };
  });

  app.post("/api/workspaces/:workspaceId/settings/mcp-connections/:connectionId/test", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const connectionId = String(getParams(request).connectionId ?? "");
    const record = await getData(deps, workspaceId, "mcp_connections", connectionId);
    if (!record) throw notFound("MCP connection config");
    return await probeMcp(deps, { ...record, workspaceId });
  });

  app.post("/api/workspaces/:workspaceId/settings/mcp-connections/oauth/start", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const body = bodyOf(request);
    const serverUrl = cleanMcpUrl(body.serverUrl, deps);
    const name = cleanMcpName(body.name ?? new URL(serverUrl).host);
    const discovery = await discoverMcpOAuth(deps, serverUrl);
    const redirectUri = mcpRedirectUri(request, deps, workspaceId);
    const clientId = await registerMcpOAuthClient(deps, discovery, redirectUri, name);
    let configRecord: Record<string, unknown>;
    if (typeof body.configId === "string" && body.configId.trim()) {
      const existing = await getData(deps, workspaceId, "mcp_connections", body.configId.trim());
      if (!existing) throw notFound("MCP connection config");
      configRecord = { ...existing, name, serverUrl, authType: "oauth", updatedAt: nowIso() };
    } else {
      const existing = (await listData(deps, workspaceId, "mcp_connections")).find((item) => String(item.name).toLowerCase() === name.toLowerCase());
      if (existing && existing.serverUrl === serverUrl) {
        configRecord = { ...existing, authType: "oauth", updatedAt: nowIso() };
      } else {
        const timestamp = nowIso();
        configRecord = {
          id: randomUUID(),
          workspaceId,
          name,
          serverUrl,
          transport: discovery.authorizationEndpoint ? "streamable_http" : "streamable_http",
          authType: "oauth",
          catalogueId: "",
          includeTools: [],
          risk: "",
          encryptedToken: "",
          createdAt: timestamp,
          updatedAt: timestamp,
        };
      }
    }
    await putData(deps, workspaceId, "mcp_connections", String(configRecord.id), configRecord);
    const verifier = randomBytes(48).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const state = randomBytes(24).toString("base64url");
    const sessionId = randomUUID();
    await putData(deps, workspaceId, "mcp_oauth_sessions", sessionId, {
      id: sessionId,
      workspaceId,
      state,
      configId: configRecord.id,
      name,
      verifier,
      clientId,
      redirectUri,
      tokenEndpoint: discovery.tokenEndpoint,
      resource: discovery.resource,
      issuer: discovery.issuer,
      status: "pending",
      createdAt: nowIso(),
      expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    });
    const authorizationUrl = new URL(discovery.authorizationEndpoint);
    authorizationUrl.searchParams.set("response_type", "code");
    authorizationUrl.searchParams.set("client_id", clientId);
    authorizationUrl.searchParams.set("redirect_uri", redirectUri);
    if (discovery.scopes.length) authorizationUrl.searchParams.set("scope", discovery.scopes.join(" "));
    authorizationUrl.searchParams.set("state", state);
    authorizationUrl.searchParams.set("code_challenge", challenge);
    authorizationUrl.searchParams.set("code_challenge_method", "S256");
    if (discovery.resource) authorizationUrl.searchParams.set("resource", discovery.resource);
    await deps.audit(ctx, "mcp_connection.oauth_started", "mcp_connection", String(configRecord.id), { name });
    return { authorizationUrl: authorizationUrl.toString(), configId: configRecord.id, name, sessionId };
  });

  app.get("/api/workspaces/:workspaceId/settings/mcp-connections/oauth/callback", async (request, reply) => {
    const workspaceId = workspaceParam(request);
    const query = getQuery(request);
    const html = (status: number, message: string) =>
      reply
        .code(status)
        .type("text/html; charset=utf-8")
        .send(
          `<!doctype html><html><head><title>Spectra MCP OAuth</title></head><body style="font-family:system-ui;background:#111;color:#eee;display:grid;place-items:center;height:100vh;margin:0"><div><h1>Spectra</h1><p>${message.replace(/[<>&]/g, "")}</p><script>setTimeout(() => window.close(), 800)</script></div></body></html>`,
        );
    const state = typeof query.state === "string" ? query.state : "";
    const sessions = await listData(deps, workspaceId, "mcp_oauth_sessions");
    const session = sessions.find((item) => item.state === state);
    if (!session) return html(400, "MCP sign-in session was not found or already completed.");
    const finish = async (status: "ready" | "error", error?: string) => {
      await putData(deps, workspaceId, "mcp_oauth_sessions", String(session.id), {
        ...session,
        status,
        ...(error ? { error } : {}),
        updatedAt: nowIso(),
      });
    };
    if (typeof query.error === "string" && query.error) {
      const message = typeof query.error_description === "string" ? query.error_description : query.error;
      await finish("error", message);
      return html(400, `Sign-in failed: ${message}`);
    }
    if (Date.parse(String(session.expiresAt)) < Date.now()) {
      await finish("error", "OAuth session expired");
      return html(400, "Sign-in expired — start again from Spectra settings.");
    }
    const iss = typeof query.iss === "string" ? query.iss : "";
    if (iss && iss !== String(session.issuer)) return html(400, "Sign-in failed: issuer mismatch.");
    const code = typeof query.code === "string" ? query.code : "";
    if (!code) return html(400, "Sign-in failed: no authorization code returned.");
    try {
      const form = new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: String(session.redirectUri),
        client_id: String(session.clientId),
        code_verifier: String(session.verifier),
      });
      if (session.resource) form.set("resource", String(session.resource));
      const response = await safeFetch(deps, String(session.tokenEndpoint), {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: form.toString(),
      });
      const payload = await readJson(response);
      if (!response.ok || typeof payload.access_token !== "string") {
        const detail = typeof payload.error_description === "string" ? payload.error_description : typeof payload.error === "string" ? payload.error : `HTTP ${response.status}`;
        throw new Error(`OAuth token exchange failed: ${detail}`);
      }
      const tokens = {
        access_token: payload.access_token,
        ...(typeof payload.refresh_token === "string" ? { refresh_token: payload.refresh_token } : {}),
        ...(typeof payload.expires_in === "number" ? { expires_at: Date.now() + payload.expires_in * 1000 } : {}),
        client_id: String(session.clientId),
        token_endpoint: String(session.tokenEndpoint),
        ...(session.resource ? { resource: String(session.resource) } : {}),
      };
      const configRecord = await getData(deps, workspaceId, "mcp_connections", String(session.configId));
      if (!configRecord) throw new Error("MCP connection config not found");
      await putData(deps, workspaceId, "mcp_connections", String(session.configId), {
        ...configRecord,
        authType: "oauth",
        encryptedToken: encryptSecret(JSON.stringify(tokens), requireSecretKey(deps)),
        updatedAt: nowIso(),
      });
      await finish("ready");
      return html(200, `Connected ${String(session.name)} — you can close this tab.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await finish("error", message);
      return html(400, `Sign-in failed: ${message}`);
    }
  });

  app.get("/api/workspaces/:workspaceId/settings/mcp-connections/oauth/status", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const query = getQuery(request);
    const sessionId = typeof query.session === "string" ? query.session : "";
    const session = await getData(deps, workspaceId, "mcp_oauth_sessions", sessionId);
    if (!session) throw notFound("MCP OAuth session");
    return {
      status: typeof session.status === "string" ? session.status : "pending",
      error: session.error ?? null,
      configId: session.configId,
      name: session.name,
    };
  });
}
