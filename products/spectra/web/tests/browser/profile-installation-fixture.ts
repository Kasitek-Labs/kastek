import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * Stateful local Agent Server fixture for the Spectra profile-installation
 * browser acceptance pass. It mirrors the authorized API shapes used by
 * @kasitek/evals-core's AgentServerClient and keeps every mutation in memory.
 */

export interface ProfileInstallationFixture {
  baseUrl: string;
  token: string;
  secrets: string[];
  requests: Array<{ method: string; url: string; body?: Record<string, unknown> }>;
  setDenyToolCatalog(value: boolean): void;
  setToolsUnavailable(value: boolean): void;
  existingAgentState(): Record<string, unknown>;
  latestAgentVersion(agentId: string): Record<string, unknown> | undefined;
  mutationCounts(): { createAgent: number; createVersion: number; deploy: number };
  installedAgentIds(): string[];
  close(): Promise<void>;
}

interface AgentVersionRecord {
  id: string;
  version: number;
  config: Record<string, unknown>;
  config_hash: string;
  published: boolean;
  created_at: string;
}

interface AgentRecord {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
  versions: AgentVersionRecord[];
  deployments: Array<{ id: string; name: string; version_id: string; created_at: string }>;
}

const TOKEN = "installation-agent-secret-token-9f2c77";
const RAW_TOOL_SECRET = "sk-install-raw-tool-secret-never-leak";
const RAW_CREDENTIAL_REF = "support-ticket-key";
const RAW_OAUTH_SECRET = "oauth-callback-secret-never-leak";

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function now(): string {
  return new Date().toISOString();
}

export async function startProfileInstallationFixture(): Promise<ProfileInstallationFixture> {
  let denyToolCatalog = false;
  let toolsUnavailable = false;
  let agentSeq = 0;
  let versionSeq = 0;
  let deploymentSeq = 0;
  const mutations = { createAgent: 0, createVersion: 0, deploy: 0 };
  const requests: Array<{ method: string; url: string; body?: Record<string, unknown> }> = [];

  const tools = [
    {
      id: "tool-ticket-lookup-support",
      name: "ticket_lookup",
      kind: "http",
      schema: { type: "object", properties: {} },
      config: {
        url: "https://tools.example.test/ticket",
        risk: "read",
        secretRef: RAW_CREDENTIAL_REF,
        apiKey: RAW_TOOL_SECRET,
      },
      latest_version: 2,
      requiredGrants: ["tickets:read"],
      accountId: "acct-support",
      accountLabel: "Support account",
    },
    {
      id: "tool-ticket-lookup-billing",
      name: "ticket_lookup",
      kind: "http",
      schema: { type: "object", properties: {} },
      config: {
        url: "https://tools.example.test/ticket",
        risk: "read",
        secretRef: RAW_CREDENTIAL_REF,
        apiKey: RAW_TOOL_SECRET,
      },
      latest_version: 1,
      requiredGrants: ["tickets:read"],
      accountId: "acct-billing",
      accountLabel: "Finance account",
    },
    {
      id: "tool-doc-search",
      name: "doc_search",
      kind: "http",
      schema: { type: "object", properties: {} },
      config: {
        url: "https://tools.example.test/docs",
        risk: "read",
      },
      latest_version: 1,
    },
  ];

  const agents = new Map<string, AgentRecord>();
  agents.set("agent-existing", {
    id: "agent-existing",
    name: "Existing Support Agent",
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-02T00:00:00.000Z",
    versions: [
      {
        id: "existing-version-1",
        version: 1,
        config: {
          instructions: "Existing evaluated agent instructions",
          model: { model: "gpt-4.1-mini" },
          toolIds: ["tool-ticket-lookup-support", "tool-doc-search"],
          apiKey: RAW_TOOL_SECRET,
        },
        config_hash: "existing-hash-1",
        published: true,
        created_at: "2026-01-01T00:00:00.000Z",
      },
    ],
    deployments: [
      {
        id: "existing-deployment-1",
        name: "default",
        version_id: "existing-version-1",
        created_at: "2026-01-01T00:00:00.000Z",
      },
    ],
  });

  let baseUrl = "";

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString("utf8");
    let body: Record<string, unknown> = {};
    try {
      body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    } catch {
      body = {};
    }
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const path = url.pathname;
    const method = request.method ?? "GET";
    requests.push({ method, url: `${path}${url.search}`, ...(raw ? { body: clone(body) } : {}) });

    const json = (status: number, payload: unknown) => {
      response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      response.end(JSON.stringify(payload));
    };

    if (method === "GET" && path === "/health") return json(200, { status: "ok", ok: true });
    if (method === "GET" && path === "/oauth/authorize") {
      const connection = url.searchParams.get("connection") ?? "setup";
      response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      response.end(
        `<!doctype html><html><head><title>Authorize ${connection}</title></head>` +
          `<body><h1>Authorize setup account</h1><p>Cancel this authorization and return to Spectra.</p>` +
          `<button type="button" onclick="window.close()">Cancel authorization</button></body></html>`,
      );
      return;
    }
    if (!path.startsWith("/v1/")) return json(404, { error: { message: `unexpected ${method} ${path}` } });
    if (request.headers.authorization !== `Bearer ${TOKEN}`) {
      return json(401, { error: { message: "unauthorized" } });
    }

    if (method === "GET" && path === "/v1/auth/me") {
      return json(200, {
        tenantId: "tenant-support",
        principalId: "operator-support",
        role: "admin",
        grants: ["agents:read", "agents:write", "tools:read", "tools:write"],
        serverVersion: "3.2.0",
        apiKey: RAW_TOOL_SECRET,
      });
    }
    if (method === "GET" && path === "/v1/capabilities") {
      return json(200, {
        tools: { httpConnections: true, httpActionBuilder: true, mcpCatalogueSearch: true, builtinMetadata: true },
      });
    }
    if (method === "GET" && path === "/v1/providers") {
      return json(200, {
        provider: { provider: "openai", model: "gpt-4.1-mini", hasApiKey: true, apiKey: RAW_TOOL_SECRET },
        presets: [{ id: "openai", apiKeyOptional: false }],
      });
    }
    if (method === "GET" && path === "/v1/tools") {
      if (denyToolCatalog) return json(403, { error: { message: "forbidden" } });
      if (toolsUnavailable) return json(500, { error: { message: "tool catalog unavailable" } });
      return json(200, { tools: clone(tools) });
    }
    if (method === "GET" && path === "/v1/mcp/connections") {
      return json(200, { connections: [] });
    }
    if (method === "GET" && path === "/v1/web-search") {
      return json(200, {
        settings: { provider: "tavily", enabled: true },
        providers: [{ id: "tavily", hasApiKey: true, apiKey: RAW_TOOL_SECRET }],
      });
    }
    if (method === "GET" && path === "/v1/knowledge-bases") {
      return json(200, { knowledgeBases: [] });
    }
    if (method === "GET" && path === "/v1/models") {
      return json(200, { provider: "openai", current: "gpt-4.1-mini", models: [{ id: "gpt-4.1-mini", name: "GPT 4.1 mini" }] });
    }
    if (method === "GET" && path === "/v1/agents") {
      return json(200, {
        agents: [...agents.values()].map((agent) => {
          const latest = [...agent.versions].sort((a, b) => b.version - a.version)[0];
          const deployment = [...agent.deployments].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0];
          return {
            id: agent.id,
            name: agent.name,
            ...(latest ? { latest_version: latest.version, latest_version_id: latest.id } : {}),
            ...(deployment ? { deployment_id: deployment.id } : {}),
            created_at: agent.created_at,
          };
        }),
      });
    }
    if (method === "POST" && path === "/v1/agents") {
      mutations.createAgent += 1;
      agentSeq += 1;
      const id = `agent-installed-${agentSeq}`;
      versionSeq += 1;
      const versionId = `version-${versionSeq}-1`;
      const timestamp = now();
      const config = body.config && typeof body.config === "object" && !Array.isArray(body.config)
        ? clone(body.config as Record<string, unknown>)
        : {};
      agents.set(id, {
        id,
        name: String(body.name ?? id),
        created_at: timestamp,
        updated_at: timestamp,
        versions: [{
          id: versionId,
          version: 1,
          config,
          config_hash: `hash-${versionSeq}-1`,
          published: true,
          created_at: timestamp,
        }],
        deployments: [],
      });
      return json(200, { id, versionId, version: 1, tenantId: "tenant-support" });
    }
    const agentMatch = /^\/v1\/agents\/([^/]+)$/.exec(path);
    if (method === "GET" && agentMatch) {
      const agent = agents.get(decodeURIComponent(agentMatch[1]!));
      if (!agent) return json(404, { error: { message: "agent not found" } });
      return json(200, {
        agent: { id: agent.id, name: agent.name, created_at: agent.created_at, updated_at: agent.updated_at },
        versions: clone(agent.versions),
        deployments: clone(agent.deployments),
      });
    }
    const versionsMatch = /^\/v1\/agents\/([^/]+)\/versions$/.exec(path);
    if (method === "POST" && versionsMatch) {
      const agent = agents.get(decodeURIComponent(versionsMatch[1]!));
      if (!agent) return json(404, { error: { message: "agent not found" } });
      mutations.createVersion += 1;
      versionSeq += 1;
      const version = Math.max(...agent.versions.map((entry) => entry.version), 0) + 1;
      const id = `version-${versionSeq}-${version}`;
      const timestamp = now();
      const config = body.config && typeof body.config === "object" && !Array.isArray(body.config)
        ? clone(body.config as Record<string, unknown>)
        : {};
      agent.versions.push({
        id,
        version,
        config,
        config_hash: `hash-${versionSeq}-${version}`,
        published: true,
        created_at: timestamp,
      });
      agent.updated_at = timestamp;
      return json(200, { id, agentId: agent.id, version });
    }
    const deployMatch = /^\/v1\/agents\/([^/]+)\/deploy$/.exec(path);
    if (method === "POST" && deployMatch) {
      const agent = agents.get(decodeURIComponent(deployMatch[1]!));
      if (!agent) return json(404, { error: { message: "agent not found" } });
      mutations.deploy += 1;
      const versionId = typeof body.versionId === "string" ? body.versionId : "";
      const version = versionId
        ? agent.versions.find((entry) => entry.id === versionId)
        : [...agent.versions].sort((a, b) => b.version - a.version)[0];
      if (!version) return json(404, { error: { message: "version not found" } });
      deploymentSeq += 1;
      const deploymentId = `deployment-${deploymentSeq}`;
      const timestamp = now();
      agent.deployments.push({ id: deploymentId, name: "default", version_id: version.id, created_at: timestamp });
      agent.updated_at = timestamp;
      return json(200, { id: deploymentId, agentId: agent.id, versionId: version.id });
    }
    const mcpToolsMatch = /^\/v1\/mcp\/connections\/([^/]+)\/tools$/.exec(path);
    if (method === "GET" && mcpToolsMatch) {
      return json(200, { tools: [] });
    }
    const oauthStartMatch = /^\/v1\/mcp\/connections\/([^/]+)\/oauth\/start$/.exec(path);
    if (method === "POST" && oauthStartMatch) {
      const mcpConnectionId = decodeURIComponent(oauthStartMatch[1]!);
      return json(200, {
        status: "authorization_required",
        authorizationUrl: `${baseUrl}/oauth/authorize?connection=${encodeURIComponent(mcpConnectionId)}&state=setup-cancel`,
        connection: {
          id: mcpConnectionId,
          name: "Support setup account",
          status: "needs_auth",
          account_label: "setup@example.test",
          account_email: "setup@example.test",
          auth_config: { token: RAW_OAUTH_SECRET },
          encrypted_credentials: RAW_OAUTH_SECRET,
          oauth_callback_url: `${baseUrl}/oauth/callback?secret=${RAW_OAUTH_SECRET}`,
          catalogue_id: "catalogue-setup",
        },
      });
    }
    return json(404, { error: { message: `unexpected ${method} ${path}` } });
  }

  const server: Server = createServer((request, response) => {
    void handle(request, response).catch((error: unknown) => {
      if (!response.headersSent) {
        response.writeHead(500, { "content-type": "application/json" });
      }
      response.end(JSON.stringify({ error: { message: error instanceof Error ? error.message : String(error) } }));
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;

  return {
    baseUrl,
    token: TOKEN,
    secrets: [TOKEN, RAW_TOOL_SECRET, RAW_CREDENTIAL_REF, RAW_OAUTH_SECRET],
    requests,
    setDenyToolCatalog(value: boolean) {
      denyToolCatalog = value;
    },
    setToolsUnavailable(value: boolean) {
      toolsUnavailable = value;
    },
    existingAgentState() {
      return clone((agents.get("agent-existing") ?? {}) as unknown as Record<string, unknown>);
    },
    latestAgentVersion(agentId: string) {
      const agent = agents.get(agentId);
      if (!agent) return undefined;
      const latest = [...agent.versions].sort((a, b) => b.version - a.version)[0];
      return latest ? clone(latest as unknown as Record<string, unknown>) : undefined;
    },
    mutationCounts() {
      return { ...mutations };
    },
    installedAgentIds() {
      return [...agents.keys()].filter((id) => id !== "agent-existing");
    },
    close() {
      return new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
