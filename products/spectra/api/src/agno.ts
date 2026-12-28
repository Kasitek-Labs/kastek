import { createHash } from "node:crypto";
import { AgnoAgentOSClient } from "@kasitek/evals-targets";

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
  toolkit?: string;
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
  const allowed = new Set(["name", "type", "description", "endpoint", "method", "inputSchema", "mcpServer", "toolkit"]);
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
    ...(optionalString(raw.toolkit, `tools[${index}].toolkit`, 160) ? { toolkit: optionalString(raw.toolkit, `tools[${index}].toolkit`, 160)! } : {}),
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
  version?: number;
  created: boolean;
  changed?: boolean;
  endpoint: string;
  protocol: "components" | "agents";
}

export function agnoAgentIdForProfile(profile: AgnoAgentProfileConfig): string {
  return (
    profile.name
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80)
    || `agno-${agnoProfileDigest(profile).slice(0, 8)}`
  );
}

function mapAgnoProvider(provider: string | undefined, model: string): string {
  const raw = (provider ?? "").trim();
  const lowered = raw.toLowerCase();
  if (!raw) {
    const modelLower = model.trim().toLowerCase();
    if (modelLower.startsWith("anthropic/") || modelLower.includes("claude")) return "Anthropic";
    if (modelLower.startsWith("google/") || modelLower.includes("gemini")) return "Google";
    if (modelLower.startsWith("deepseek/") || modelLower.includes("deepseek")) return "DeepSeek";
    if (modelLower.startsWith("mistral/") || modelLower.includes("mistral")) return "Mistral";
    return "OpenAI";
  }
  if (["openai", "openrouter", "openai-compatible", "openai_compatible", "openai-like"].includes(lowered)) return "OpenAI";
  if (lowered === "anthropic" || lowered === "claude") return "Anthropic";
  if (lowered === "google" || lowered === "gemini") return "Google";
  if (lowered === "groq") return "Groq";
  if (lowered === "deepseek") return "DeepSeek";
  if (lowered === "mistral") return "Mistral";
  if (lowered === "cohere") return "Cohere";
  if (lowered === "ollama") return "Ollama";
  return raw;
}

export interface AgnoRegisteredTool {
  name: string;
  toolkit?: string;
  hasEntrypoint: boolean;
}

export interface AgnoToolRequirement {
  name: string;
  type: AgnoToolDefinition["type"];
  toolkit?: string;
  status: "ready" | "unsupported" | "missing_registration";
  detail: string;
}

function agnoToolLabel(tool: AgnoToolDefinition): string {
  return tool.toolkit ? `${tool.toolkit}.${tool.name}` : tool.name;
}

function assertSupportedAgnoTools(profile: AgnoAgentProfileConfig): void {
  for (const tool of profile.tools) {
    if (tool.type === "http") {
      const target = tool.endpoint ? ` (${tool.method ?? "GET"} ${tool.endpoint})` : "";
      throw new AgnoProfileError(
        `Agno AgentOS cannot execute profile-declared HTTP tool "${tool.name}"${target} from a saved component config. Register a server-side AgentOS tool with this name, or install a Nexus agent-server profile instead.`,
        "AGNO_TOOL_UNSUPPORTED",
      );
    }
    if (tool.type === "mcp") {
      throw new AgnoProfileError(
        `Agno AgentOS cannot execute profile-declared MCP tool "${tool.name}" from a saved component config. Register or connect the MCP toolkit on the AgentOS server, or install a Nexus agent-server profile instead.`,
        "AGNO_TOOL_UNSUPPORTED",
      );
    }
    if (tool.type === "custom" && (tool.endpoint || tool.mcpServer)) {
      throw new AgnoProfileError(
        `Agno tool "${tool.name}" declares ${tool.endpoint ? "an HTTP endpoint" : `MCP server "${tool.mcpServer}"`} but AgentOS cannot execute profile-declared external tools. Register the tool on the AgentOS server, or install a Nexus agent-server profile instead.`,
        "AGNO_TOOL_UNSUPPORTED",
      );
    }
  }
  if (profile.mcpServers.length > 0) {
    const names = profile.mcpServers.map((server) => server.name).join(", ");
    throw new AgnoProfileError(
      `Agno AgentOS cannot connect profile-declared MCP server(s) (${names}) from a saved component config. Register the MCP toolkit on the AgentOS server, or install a Nexus agent-server profile instead.`,
      "AGNO_MCP_UNSUPPORTED",
    );
  }
}

/**
 * Translate Spectra's portable Agno Agent Profile into the AgentOS stored
 * component config. Credentials never appear here; they stay on the runtime
 * host or workspace secret references.
 *
 * AgentOS serialized component configs can only rehydrate tools that exist in
 * the server's live registry. HTTP and MCP declarations cannot be executed
 * from saved config, so they fail closed with an actionable error instead of
 * producing a config that claims an unavailable tool.
 */
export function toAgnoAgentOSConfig(profile: AgnoAgentProfileConfig): Record<string, unknown> {
  assertSupportedAgnoTools(profile);
  return {
    name: profile.name,
    instructions: profile.instructions,
    model: {
      id: profile.model.model,
      provider: mapAgnoProvider(profile.model.provider, profile.model.model),
      ...(profile.model.baseUrl ? { name: "OpenAILike" } : {}),
    },
    tools: profile.tools.map((tool) => ({
      name: tool.name,
      ...(tool.description ? { description: tool.description } : {}),
      parameters: tool.inputSchema ?? { type: "object", properties: {} },
      requires_confirmation: false,
      external_execution: false,
      ...(tool.toolkit ? { toolkit: tool.toolkit } : {}),
    })),
    ...(profile.memory ? { memory: profile.memory } : {}),
    ...(profile.metadata ? { metadata: profile.metadata } : {}),
    telemetry: false,
    markdown: false,
  };
}

/** Normalize GET /registry?resource_type=tool from an AgentOS server. */
export function parseAgnoRegistryTools(payload: unknown): AgnoRegisteredTool[] {
  const rows = Array.isArray(payload)
    ? payload
    : isRecord(payload) && Array.isArray(payload.data)
      ? payload.data
      : [];
  const out: AgnoRegisteredTool[] = [];
  for (const raw of rows) {
    if (!isRecord(raw)) continue;
    const type = typeof raw.type === "string" ? raw.type.toLowerCase() : "";
    if (type && type !== "tool" && type !== "function") continue;
    const name = typeof raw.name === "string" ? raw.name.trim() : "";
    if (!name) continue;
    const metadata = isRecord(raw.metadata) ? raw.metadata : {};
    if (metadata.is_toolkit === true || Array.isArray(metadata.functions)) {
      for (const rawFunction of Array.isArray(metadata.functions) ? metadata.functions : []) {
        if (!isRecord(rawFunction)) continue;
        const functionName = typeof rawFunction.name === "string" ? rawFunction.name.trim() : "";
        if (!functionName) continue;
        out.push({
          name: functionName,
          toolkit: name,
          hasEntrypoint: rawFunction.has_entrypoint === true,
        });
      }
      continue;
    }
    out.push({
      name,
      hasEntrypoint: metadata.has_entrypoint === true,
    });
  }
  return out;
}

/** Compare profile tool declarations with the destination AgentOS registry. */
export function assessAgnoProfileTools(
  profile: AgnoAgentProfileConfig,
  registered: AgnoRegisteredTool[],
): { ok: boolean; tools: AgnoToolRequirement[]; blockers: string[] } {
  const tools: AgnoToolRequirement[] = [];
  const blockers: string[] = [];
  for (const tool of profile.tools) {
    const label = agnoToolLabel(tool);
    if (tool.type === "http" || tool.type === "mcp" || (tool.type === "custom" && (tool.endpoint || tool.mcpServer))) {
      const detail = `Agno AgentOS cannot execute profile-declared ${tool.type === "http" || tool.endpoint ? "HTTP" : "MCP"} tool "${label}" from saved config; register it on the AgentOS server or use a Nexus profile.`;
      tools.push({ name: tool.name, type: tool.type, ...(tool.toolkit ? { toolkit: tool.toolkit } : {}), status: "unsupported", detail });
      blockers.push(detail);
      continue;
    }
    const match = registered.find((entry) =>
      entry.name === tool.name &&
      entry.hasEntrypoint &&
      (tool.toolkit ? entry.toolkit === tool.toolkit : true),
    );
    if (match) {
      tools.push({
        name: tool.name,
        type: tool.type,
        ...(tool.toolkit ? { toolkit: tool.toolkit } : {}),
        status: "ready",
        detail: tool.toolkit
          ? `registered in AgentOS toolkit ${tool.toolkit} with an executable entrypoint`
          : "registered in the AgentOS registry with an executable entrypoint",
      });
      continue;
    }
    const existing = registered.filter((entry) => entry.name === tool.name);
    const detail = existing.length > 0 && !existing.some((entry) => entry.hasEntrypoint)
      ? `Agno tool "${label}" is registered without an executable entrypoint; register an executable function or remove the tool declaration.`
      : tool.toolkit
        ? `Agno tool "${label}" is not registered in AgentOS toolkit "${tool.toolkit}". Register the toolkit function on the AgentOS server or remove the tool declaration.`
        : `Agno tool "${label}" is not registered on this AgentOS server. Register the tool function in the AgentOS registry or remove the tool declaration.`;
    tools.push({ name: tool.name, type: tool.type, ...(tool.toolkit ? { toolkit: tool.toolkit } : {}), status: "missing_registration", detail });
    blockers.push(detail);
  }
  for (const server of profile.mcpServers) {
    const detail = `Agno AgentOS cannot connect profile-declared MCP server "${server.name}" from saved config; register the MCP toolkit on the AgentOS server or use a Nexus profile.`;
    tools.push({ name: server.name, type: "mcp", status: "unsupported", detail });
    blockers.push(detail);
  }
  return { ok: blockers.length === 0, tools, blockers };
}

export function assertAgnoProfileToolsRegistered(
  profile: AgnoAgentProfileConfig,
  registered: AgnoRegisteredTool[],
): void {
  const assessment = assessAgnoProfileTools(profile, registered);
  if (assessment.ok) return;
  throw new AgnoProfileError(
    `Agno profile tools are not executable on this AgentOS server: ${assessment.blockers.join("; ")}`,
    assessment.tools.some((tool) => tool.status === "unsupported") ? "AGNO_TOOL_UNSUPPORTED" : "AGNO_TOOL_NOT_REGISTERED",
  );
}

export function requireAgnoProfileConfig(raw: unknown): AgnoAgentProfileConfig {
  const profile = normalizeAgnoProfileConfig(raw);
  const runtimeKind = isRecord(raw) ? raw.runtimeKind : undefined;
  if (runtimeKind !== undefined && runtimeKind !== "agno") {
    throw new AgnoProfileError("profile runtimeKind must be agno for an Agno environment", "AGNO_PROFILE_RUNTIME_MISMATCH");
  }
  return profile;
}

export class AgnoAgentOSInstaller {
  private readonly baseUrl: string;
  private readonly apiKey?: string;
  private readonly headers: Record<string, string>;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly client: AgnoAgentOSClient;

  constructor(options: { baseUrl: string; apiKey?: string; headers?: Record<string, string>; fetchImpl?: typeof fetch; timeoutMs?: number }) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.apiKey = options.apiKey;
    this.headers = options.headers ?? {};
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.client = new AgnoAgentOSClient({
      baseUrl: this.baseUrl,
      ...(options.apiKey ? { apiKey: options.apiKey } : {}),
      ...(options.headers ? { headers: options.headers } : {}),
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    });
  }

  async health(): Promise<{ ok: boolean; version?: string; agentCount?: number; status?: string }> {
    return await this.client.health();
  }

  /** Discover executable tools from the destination AgentOS registry API. */
  async registryTools(): Promise<AgnoRegisteredTool[]> {
    const registered: AgnoRegisteredTool[] = [];
    for (let page = 1; page <= 20; page += 1) {
      const url = new URL("/registry", `${this.baseUrl}/`);
      url.searchParams.set("resource_type", "tool");
      url.searchParams.set("page", String(page));
      url.searchParams.set("limit", "100");
      let response: Response;
      try {
        response = await this.fetchImpl(url.toString(), {
          method: "GET",
          headers: {
            accept: "application/json",
            ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}),
            ...this.headers,
          },
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch (error) {
        throw new AgnoProfileError(
          `Agno AgentOS registry discovery failed: ${error instanceof Error ? error.message : String(error)}`,
          "AGNO_REGISTRY_UNAVAILABLE",
        );
      }
      if (response.status === 404 || response.status === 405 || response.status === 501) {
        throw new AgnoProfileError(
          "AgentOS registry discovery is unavailable on this server (GET /registry returned " + `${response.status}). Upgrade AgentOS or verify registered tools before installing.`,
          "AGNO_REGISTRY_UNAVAILABLE",
        );
      }
      if (!response.ok) {
        throw new AgnoProfileError(
          `Agno AgentOS registry discovery failed with HTTP ${response.status}. Verify the server URL and API key permissions.`,
          response.status === 401 || response.status === 403 ? "AGNO_REGISTRY_UNAUTHORIZED" : "AGNO_REGISTRY_UNAVAILABLE",
        );
      }
      const payload = await response.json().catch(() => undefined) as unknown;
      registered.push(...parseAgnoRegistryTools(payload));
      const meta: Record<string, unknown> = isRecord(payload) && isRecord(payload.meta) ? payload.meta : {};
      const totalPages = typeof meta.total_pages === "number" ? meta.total_pages : 1;
      if (page >= totalPages) break;
    }
    return registered;
  }

  async deploy(profileInput: unknown): Promise<AgnoDeployResult> {
    const profile = requireAgnoProfileConfig(profileInput);
    const config = toAgnoAgentOSConfig(profile);
    if (profile.tools.length > 0 || profile.mcpServers.length > 0) {
      const registered = await this.registryTools();
      assertAgnoProfileToolsRegistered(profile, registered);
    }
    const agentId = agnoAgentIdForProfile(profile);
    const result = await this.client.deployAgent({
      agentId,
      name: profile.name,
      ...(profile.description ? { description: profile.description } : {}),
      config,
    });
    return {
      agentId: result.agentId,
      ...(result.deploymentId ? { deploymentId: result.deploymentId } : {}),
      ...(result.version !== undefined ? { version: result.version } : {}),
      created: result.created,
      changed: result.changed,
      endpoint: `${this.baseUrl}/agents/${encodeURIComponent(result.agentId)}`,
      protocol: result.protocol,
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
