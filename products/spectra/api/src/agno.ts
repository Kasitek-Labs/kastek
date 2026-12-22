import { createHash } from "node:crypto";

const FORBIDDEN_KEYS = /^(?:api[_-]?key|apikey|token|access[_-]?token|refresh[_-]?token|secret|secrets|password|passwd|credential|credentials|private[_-]?key|authorization|auth[_-]?header|env|env[_-]?vars|environment|command|cmd|shell|script|entrypoint)$/i;
const INLINE_SECRETS = [
  /:\/\/[^/\s:@]+(?::[^/\s@]*)?@/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b(?:ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]{8,}/,
  /\b(?:sk|pk)_(?:live|test)_[A-Za-z0-9]{8,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{8,}/,
  /\bBearer\s+[A-Za-z0-9._~+/-]{12,}=*/i,
  /\bsk-[A-Za-z0-9_-]{16,}\b/,
];

export class AgnoProfileError extends Error {
  constructor(message: string, readonly code = "AGNO_PROFILE_INVALID") {
    super(message);
    this.name = "AgnoProfileError";
  }
}

export interface AgnoToolDefinition {
  name: string;
  type: "http" | "mcp" | "builtin" | "custom";
  description?: string;
  endpoint?: string;
  method?: string;
  inputSchema?: Record<string, unknown>;
  mcpServer?: string;
}

export interface AgnoMcpServerDefinition {
  name: string;
  url?: string;
  transport?: "stdio" | "streamable_http" | "sse" | "websocket";
}

export interface AgnoMemoryConfig {
  enabled?: boolean;
  backend?: string;
  namespace?: string;
}

export interface AgnoAgentProfileConfig {
  schemaVersion: "1.0";
  name: string;
  description?: string;
  instructions: string;
  model: {
    model: string;
    provider?: string;
    baseUrl?: string;
    temperature?: number;
  };
  tools: AgnoToolDefinition[];
  mcpServers: AgnoMcpServerDefinition[];
  memory?: AgnoMemoryConfig;
  metadata?: Record<string, unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function assertSafe(value: unknown, path = ""): void {
  if (typeof value === "string") {
    if (INLINE_SECRETS.some((pattern) => pattern.test(value))) {
      throw new AgnoProfileError(`Agno profile must not contain inline credentials at "${path || "value"}"`, "AGNO_PROFILE_UNSAFE_VALUE");
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertSafe(item, `${path}[${index}]`));
    return;
  }
  if (!isRecord(value)) return;
  for (const [key, nested] of Object.entries(value)) {
    const next = path ? `${path}.${key}` : key;
    if (FORBIDDEN_KEYS.test(key)) {
      throw new AgnoProfileError(`Agno profile must not contain credential or executable field "${next}"`, "AGNO_PROFILE_UNSAFE_FIELD");
    }
    assertSafe(nested, next);
  }
}

function optionalString(value: unknown, field: string, max = 2000): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new AgnoProfileError(`${field} must be a string`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw new AgnoProfileError(`${field} is too long`);
  return trimmed || undefined;
}

function normalizeTool(raw: unknown, index: number): AgnoToolDefinition {
  if (!isRecord(raw)) throw new AgnoProfileError(`tools[${index}] must be an object`);
  const allowed = new Set(["name", "type", "description", "endpoint", "method", "inputSchema", "mcpServer"]);
  for (const key of Object.keys(raw)) {
    if (!allowed.has(key)) throw new AgnoProfileError(`tools[${index}] has unknown field "${key}"`);
  }
  const name = optionalString(raw.name, `tools[${index}].name`, 160);
  if (!name) throw new AgnoProfileError(`tools[${index}].name is required`);
  const typeRaw = optionalString(raw.type, `tools[${index}].type`, 40) ?? "custom";
  if (!["http", "mcp", "builtin", "custom"].includes(typeRaw)) {
    throw new AgnoProfileError(`tools[${index}].type must be http, mcp, builtin or custom`);
  }
  const endpoint = optionalString(raw.endpoint, `tools[${index}].endpoint`, 2000);
  if (endpoint) {
    try {
      const url = new URL(endpoint);
      if (url.username || url.password || url.search || url.hash) throw new Error("credentials/query/fragment not allowed");
      if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("unsupported protocol");
    } catch (error) {
      throw new AgnoProfileError(`tools[${index}].endpoint is invalid: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const method = optionalString(raw.method, `tools[${index}].method`, 10)?.toUpperCase();
  if (method && !["GET", "POST", "PUT", "PATCH", "DELETE"].includes(method)) throw new AgnoProfileError(`tools[${index}].method is invalid`);
  if (raw.inputSchema !== undefined && raw.inputSchema !== null && !isRecord(raw.inputSchema)) {
    throw new AgnoProfileError(`tools[${index}].inputSchema must be an object`);
  }
  return {
    name,
    type: typeRaw as AgnoToolDefinition["type"],
    ...(optionalString(raw.description, `tools[${index}].description`, 2000) ? { description: optionalString(raw.description, `tools[${index}].description`, 2000)! } : {}),
    ...(endpoint ? { endpoint } : {}),
    ...(method ? { method } : {}),
    ...(isRecord(raw.inputSchema) ? { inputSchema: raw.inputSchema } : {}),
    ...(optionalString(raw.mcpServer, `tools[${index}].mcpServer`, 160) ? { mcpServer: optionalString(raw.mcpServer, `tools[${index}].mcpServer`, 160)! } : {}),
  };
}

export function normalizeAgnoProfileConfig(raw: unknown): AgnoAgentProfileConfig {
  if (!isRecord(raw)) throw new AgnoProfileError("Agno profile config must be an object");
  assertSafe(raw, "profile");
  const allowed = new Set(["schemaVersion", "name", "description", "instructions", "model", "tools", "mcpServers", "memory", "metadata", "runtimeKind", "targetId", "suiteId", "evalSuite", "bindings", "credentialSlots"]);
  for (const key of Object.keys(raw)) {
    if (!allowed.has(key)) throw new AgnoProfileError(`unknown Agno profile field "${key}"`);
  }
  if (raw.runtimeKind !== undefined && raw.runtimeKind !== "agno") throw new AgnoProfileError("runtimeKind must be agno for an Agno profile");
  if (raw.schemaVersion !== undefined && raw.schemaVersion !== "1.0") throw new AgnoProfileError('schemaVersion must be "1.0"');
  const name = optionalString(raw.name, "name", 160);
  if (!name) throw new AgnoProfileError("name is required");
  const instructions = typeof raw.instructions === "string" ? raw.instructions.trim() : "";
  if (!instructions) throw new AgnoProfileError("instructions are required");
  if (instructions.length > 100_000) throw new AgnoProfileError("instructions are too long");
  const modelRaw = raw.model;
  let model: AgnoAgentProfileConfig["model"];
  if (typeof modelRaw === "string") model = { model: modelRaw.trim() };
  else if (isRecord(modelRaw)) {
    const modelName = optionalString(modelRaw.model, "model.model", 200);
    if (!modelName) throw new AgnoProfileError("model.model is required");
    const baseUrl = optionalString(modelRaw.baseUrl, "model.baseUrl", 2000);
    if (baseUrl) {
      try {
        const url = new URL(baseUrl);
        if (url.username || url.password || url.search || url.hash) throw new Error("credentials/query/fragment not allowed");
      } catch (error) {
        throw new AgnoProfileError(`model.baseUrl is invalid: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (modelRaw.temperature !== undefined && (typeof modelRaw.temperature !== "number" || modelRaw.temperature < 0 || modelRaw.temperature > 2)) {
      throw new AgnoProfileError("model.temperature must be between 0 and 2");
    }
    model = {
      model: modelName,
      ...(optionalString(modelRaw.provider, "model.provider", 80) ? { provider: optionalString(modelRaw.provider, "model.provider", 80)! } : {}),
      ...(baseUrl ? { baseUrl } : {}),
      ...(typeof modelRaw.temperature === "number" ? { temperature: modelRaw.temperature } : {}),
    };
  } else {
    throw new AgnoProfileError("model is required");
  }
  const tools = raw.tools === undefined ? [] : Array.isArray(raw.tools) ? raw.tools.map((tool, index) => normalizeTool(tool, index)) : (() => { throw new AgnoProfileError("tools must be an array"); })();
  const mcpRaw = raw.mcpServers ?? raw.mcp_servers;
  const mcpServers = mcpRaw === undefined ? [] : Array.isArray(mcpRaw)
    ? mcpRaw.map((entry, index) => {
        if (!isRecord(entry)) throw new AgnoProfileError(`mcpServers[${index}] must be an object`);
        const serverName = optionalString(entry.name, `mcpServers[${index}].name`, 160);
        if (!serverName) throw new AgnoProfileError(`mcpServers[${index}].name is required`);
        const url = optionalString(entry.url, `mcpServers[${index}].url`, 2000);
        if (url) {
          try {
            new URL(url);
          } catch {
            throw new AgnoProfileError(`mcpServers[${index}].url is invalid`);
          }
        }
        const transport = optionalString(entry.transport, `mcpServers[${index}].transport`, 40);
        if (transport && !["stdio", "streamable_http", "sse", "websocket"].includes(transport)) throw new AgnoProfileError(`mcpServers[${index}].transport is invalid`);
        return {
          name: serverName,
          ...(url ? { url } : {}),
          ...(transport ? { transport: transport as AgnoMcpServerDefinition["transport"] } : {}),
        };
      })
    : (() => { throw new AgnoProfileError("mcpServers must be an array"); })();
  const memoryRaw = raw.memory;
  if (memoryRaw !== undefined && !isRecord(memoryRaw)) throw new AgnoProfileError("memory must be an object");
  const memory = isRecord(memoryRaw) ? {
    ...(typeof memoryRaw.enabled === "boolean" ? { enabled: memoryRaw.enabled } : {}),
    ...(optionalString(memoryRaw.backend, "memory.backend", 120) ? { backend: optionalString(memoryRaw.backend, "memory.backend", 120)! } : {}),
    ...(optionalString(memoryRaw.namespace, "memory.namespace", 120) ? { namespace: optionalString(memoryRaw.namespace, "memory.namespace", 120)! } : {}),
  } : undefined;
  return {
    schemaVersion: "1.0",
    name,
    ...(optionalString(raw.description, "description", 4000) ? { description: optionalString(raw.description, "description", 4000)! } : {}),
    instructions,
    model,
    tools,
    mcpServers,
    ...(memory && Object.keys(memory).length > 0 ? { memory } : {}),
    ...(isRecord(raw.metadata) ? { metadata: raw.metadata } : {}),
  };
}

export function agnoProfileDigest(config: AgnoAgentProfileConfig): string {
  return createHash("sha256").update(JSON.stringify(config)).digest("hex");
}

export interface AgnoDeployResult {
  agentId: string;
  deploymentId?: string;
  created: boolean;
  endpoint: string;
  protocol: "components" | "agents";
}

export class AgnoAgentOSInstaller {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly headers: Record<string, string>;
  private readonly timeoutMs: number;

  constructor(options: { baseUrl: string; apiKey?: string; headers?: Record<string, string>; fetchImpl?: typeof fetch; timeoutMs?: number }) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.headers = { accept: "application/json", ...(options.apiKey ? { authorization: `Bearer ${options.apiKey}` } : {}), ...(options.headers ?? {}) };
    this.timeoutMs = options.timeoutMs ?? 30_000;
  }

  private async request(path: string, init: { method?: string; body?: unknown } = {}): Promise<{ status: number; ok: boolean; payload: Record<string, unknown> }> {
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method: init.method ?? "GET",
      headers: { ...this.headers, ...(init.body !== undefined ? { "content-type": "application/json" } : {}) },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const text = await response.text();
    let payload: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(text) as unknown;
      if (isRecord(parsed)) payload = parsed;
    } catch {
      payload = text ? { text } : {};
    }
    return { status: response.status, ok: response.ok, payload };
  }

  async health(): Promise<{ ok: boolean; version?: string; agentCount?: number }> {
    const agents = await this.request("/agents").catch(() => null);
    if (agents?.ok) {
      const list = Array.isArray(agents.payload.agents) ? agents.payload.agents : Array.isArray(agents.payload.data) ? agents.payload.data : [];
      const version = typeof agents.payload.version === "string" ? agents.payload.version : typeof agents.payload.server_version === "string" ? agents.payload.server_version : undefined;
      return { ok: true, agentCount: list.length, ...(version ? { version } : {}) };
    }
    const health = await this.request("/health").catch(() => null);
    return { ok: Boolean(health?.ok), ...(typeof health?.payload.version === "string" ? { version: health.payload.version } : {}) };
  }

  async deploy(profileInput: unknown): Promise<AgnoDeployResult> {
    const profile = isRecord(profileInput) && profileInput.schemaVersion === "1.0" && profileInput.instructions
      ? normalizeAgnoProfileConfig(profileInput)
      : normalizeAgnoProfileConfig(profileInput);
    const agentId = profile.name.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || `agno-${agnoProfileDigest(profile).slice(0, 8)}`;
    const agentConfig = {
      instructions: profile.instructions,
      model: profile.model,
      tools: profile.tools,
      mcp_servers: profile.mcpServers,
      ...(profile.memory ? { memory: profile.memory } : {}),
      ...(profile.metadata ? { metadata: profile.metadata } : {}),
    };
    const existing = await this.request("/agents").catch(() => null);
    const existingAgents = existing?.ok && Array.isArray(existing.payload.agents) ? existing.payload.agents.filter(isRecord) : [];
    const current = existingAgents.find((agent) => agent.id === agentId || agent.name === profile.name);
    if (current) {
      const update = await this.request(`/agents/${encodeURIComponent(String(current.id ?? agentId))}`, {
        method: "PUT",
        body: { name: profile.name, ...agentConfig },
      }).catch(() => null);
      if (update?.ok) {
        return {
          agentId: String(current.id ?? agentId),
          ...(typeof update.payload.deployment_id === "string" ? { deploymentId: update.payload.deployment_id } : typeof update.payload.deploymentId === "string" ? { deploymentId: update.payload.deploymentId } : {}),
          created: false,
          endpoint: `${this.baseUrl}/agents/${encodeURIComponent(String(current.id ?? agentId))}`,
          protocol: "agents",
        };
      }
    }
    const components = await this.request("/components", {
      method: "POST",
      body: { id: agentId, name: profile.name, type: "agent", config: agentConfig },
    }).catch(() => null);
    if (components?.ok) {
      const result = isRecord(components.payload.component) ? components.payload.component : components.payload;
      return {
        agentId: String(result.id ?? agentId),
        ...(typeof result.deployment_id === "string" ? { deploymentId: result.deployment_id } : {}),
        created: !current,
        endpoint: `${this.baseUrl}/agents/${encodeURIComponent(String(result.id ?? agentId))}`,
        protocol: "components",
      };
    }
    if (components && ![404, 405].includes(components.status)) {
      throw new AgnoProfileError(`Agno /components deploy failed with HTTP ${components.status}: ${JSON.stringify(components.payload).slice(0, 200)}`, "AGNO_DEPLOY_FAILED");
    }
    const created = await this.request("/agents", {
      method: "POST",
      body: { id: agentId, name: profile.name, ...agentConfig },
    });
    if (!created.ok) {
      throw new AgnoProfileError(`Agno /agents deploy failed with HTTP ${created.status}: ${JSON.stringify(created.payload).slice(0, 200)}`, "AGNO_DEPLOY_FAILED");
    }
    const result = isRecord(created.payload.agent) ? created.payload.agent : created.payload;
    return {
      agentId: String(result.id ?? agentId),
      ...(typeof result.deployment_id === "string" ? { deploymentId: result.deployment_id } : {}),
      created: !current,
      endpoint: `${this.baseUrl}/agents/${encodeURIComponent(String(result.id ?? agentId))}`,
      protocol: "agents",
    };
  }
}

/** Build the Agno/OpenTelemetry environment that correlates spans to one Spectra trial. */
export function agnoTrialOtlpEnv(input: { endpoint: string; token: string; serviceName?: string }): Record<string, string> {
  return {
    OTEL_EXPORTER_OTLP_ENDPOINT: input.endpoint,
    OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: input.endpoint,
    OTEL_EXPORTER_OTLP_PROTOCOL: "http/json",
    OTEL_EXPORTER_OTLP_HEADERS: `Authorization=Bearer ${input.token}`,
    OTEL_SERVICE_NAME: input.serviceName ?? "agno-agentos",
  };
}
