import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { as, createTestApp, session } from "./helpers.js";

const SERVER_TOKEN = "agent-server-secret-token-123456";
const RAW_CONFIG_SECRET = "sk-raw-config-secret-should-never-leak";

async function workspaceBase(app: any, email: string) {
  const { workspaceId } = await session(app, email);
  return { workspaceId, headers: as(email), base: `/api/workspaces/${workspaceId}` };
}

async function startMockAgentServer() {
  const requests: Array<{ method: string; url: string; auth?: string }> = [];
  const server = createServer(async (request, response) => {
    for await (const _chunk of request) {
      // drain
    }
    const url = request.url ?? "/";
    requests.push({ method: request.method ?? "GET", url, ...(request.headers.authorization ? { auth: request.headers.authorization } : {}) });
    const json = (status: number, payload: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(payload));
    };
    if (url === "/health") return json(200, { status: "ok" });
    if (url === "/v1/auth/me") {
      if (request.headers.authorization !== `Bearer ${SERVER_TOKEN}`) return json(401, { error: { message: "unauthorized" } });
      return json(200, { tenantId: "tenant-support", principalId: "operator-1", role: "admin", grants: ["tools:read", "tools:write"], serverVersion: "2.4.0" });
    }
    if (url === "/v1/capabilities") {
      return json(200, { tools: { httpConnections: true, httpActionBuilder: true, mcpCatalogueSearch: true, builtinMetadata: true } });
    }
    if (url === "/v1/tools" && request.method === "GET") {
      return json(200, {
        tools: [
          {
            id: "tool-ticket-lookup",
            name: "ticket_lookup",
            kind: "http",
            latest_version: 3,
            config: { displayName: "Ticket lookup", description: "Look up a support ticket", risk: "read", apiKey: RAW_CONFIG_SECRET },
          },
          {
            id: "tool-doc-search",
            name: "doc_search",
            kind: "http",
            latest_version: 1,
            config: { displayName: "Docs search", risk: "read", headers: { authorization: `Bearer ${RAW_CONFIG_SECRET}` } },
          },
        ],
      });
    }
    if (url === "/v1/agents" && request.method === "GET") {
      return json(200, {
        agents: [
          { id: "agent-existing", name: "Existing Support Agent", description: "Existing agent", latest_version: 2, latest_version_id: "version-2", deployment_id: "deployment-2", model: "served-model" },
        ],
      });
    }
    if (url === "/v1/agents/agent-existing" && request.method === "GET") {
      return json(200, {
        agent: { id: "agent-existing", name: "Existing Support Agent", created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-02T00:00:00.000Z" },
        versions: [
          {
            id: "version-2",
            version: 2,
            published: true,
            config_hash: "hash-2",
            created_at: "2026-01-02T00:00:00.000Z",
            config: {
              instructions: "private prompt",
              toolIds: ["tool-ticket-lookup", "tool-missing"],
              builtinTools: ["web_search"],
              apiKey: RAW_CONFIG_SECRET,
            },
          },
        ],
        deployments: [{ id: "deployment-2", name: "prod", version_id: "version-2", created_at: "2026-01-02T00:00:00.000Z" }],
      });
    }
    if (url === "/v1/mcp/connections/mcp-support/oauth/start" && request.method === "POST") {
      return json(200, {
        status: "authorization_required",
        authorizationUrl: "https://mcp.example.test/authorize?state=abc&code_challenge=xyz",
        connection: {
          id: "mcp-support",
          name: "Support account",
          status: "needs_auth",
          account_label: "support@example.test",
          account_email: "support@example.test",
          auth_config: { token: RAW_CONFIG_SECRET },
          encrypted_credentials: RAW_CONFIG_SECRET,
          oauth_callback_url: "https://server.example.test/callback?secret=raw",
          catalogue_id: "catalogue-support",
        },
      });
    }
    return json(404, { error: { message: `unexpected ${request.method} ${url}` } });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("mock server port missing");
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

test("profile drafts accept canonical toolRefs, toolConfigIds and toolBindings while preserving eval bindings and rejecting invalid shapes", async () => {
  const { app } = await createTestApp();
  const { base, headers } = await workspaceBase(app, "profile-tools@example.com");
  const validDraft = {
    name: "Support profile",
    instructions: "Resolve support tickets.",
    model: { model: "openai/gpt-4.1-mini" },
    toolRefs: ["ticket_lookup", "doc_search"],
    toolConfigIds: ["tc-ticket", "tc-docs"],
    toolBindings: [
      {
        toolConfigId: "tc-ticket",
        destinationToolId: "tool-ticket-lookup",
        destinationFingerprint: "sha256:" + "a".repeat(64),
        state: "verified",
        mappedAt: "2026-01-01T00:00:00.000Z",
      },
      {
        toolConfigId: "tc-docs",
        destinationToolId: "tool-doc-search",
        destinationFingerprint: "sha256:" + "b".repeat(64),
        state: "switched",
        previousDestinationToolId: "tool-old-docs",
        previousDestinationFingerprint: "sha256:" + "c".repeat(64),
        switchedRevision: 2,
      },
    ],
    // Existing evaluation target binding strings are a different field and must remain intact.
    bindings: { environment: "connected" },
  };
  const created = await app.inject({
    method: "POST",
    url: `${base}/profiles`,
    headers,
    payload: { id: "support-tools", draft: validDraft },
  });
  assert.equal(created.statusCode, 201, created.body);
  const draft = created.json().profile.draft;
  assert.deepEqual(draft.toolRefs, validDraft.toolRefs);
  assert.deepEqual(draft.toolConfigIds, validDraft.toolConfigIds);
  assert.deepEqual(draft.toolBindings, validDraft.toolBindings);
  assert.deepEqual(draft.bindings, validDraft.bindings);

  const published = await app.inject({ method: "POST", url: `${base}/profiles/support-tools/publish`, headers, payload: {} });
  assert.equal(published.statusCode, 201, published.body);
  assert.equal(published.json().revision.draft.toolBindings.length, 2);
  assert.equal(published.json().revision.checksum.length, 64);

  const invalidCases: Array<{ label: string; draft: Record<string, unknown>; pattern: RegExp }> = [
    { label: "toolRefs not array", draft: { ...validDraft, toolRefs: "ticket_lookup" }, pattern: /toolRefs must be an array/i },
    { label: "toolRefs empty entry", draft: { ...validDraft, toolRefs: [""] }, pattern: /toolRefs must contain non-empty strings/i },
    { label: "toolConfigIds not strings", draft: { ...validDraft, toolConfigIds: [123] }, pattern: /toolConfigIds must contain non-empty strings/i },
    { label: "bindings without toolConfigIds", draft: { ...validDraft, toolConfigIds: undefined }, pattern: /toolConfigIds is required when toolBindings/i },
    { label: "binding unknown field", draft: { ...validDraft, toolBindings: [{ ...validDraft.toolBindings[0], apiEndpoint: "https://example.test" }] }, pattern: /Unknown tool binding field/i },
    { label: "binding invalid state", draft: { ...validDraft, toolBindings: [{ ...validDraft.toolBindings[0], state: "pending" }] }, pattern: /state must be "verified" or "switched"/i },
    { label: "binding missing fingerprint", draft: { ...validDraft, toolBindings: [{ ...validDraft.toolBindings[0], destinationFingerprint: "" }] }, pattern: /destinationFingerprint must be a non-empty string/i },
    { label: "switched missing previous", draft: { ...validDraft, toolBindings: [{ ...validDraft.toolBindings[0], state: "switched" }] }, pattern: /Switched bindings require/i },
    { label: "binding tool config not listed", draft: { ...validDraft, toolConfigIds: ["tc-ticket"], toolBindings: [validDraft.toolBindings[0], { ...validDraft.toolBindings[1], toolConfigId: "tc-orphan" }] }, pattern: /must be listed in toolConfigIds/i },
    { label: "binding duplicate", draft: { ...validDraft, toolBindings: [validDraft.toolBindings[0], validDraft.toolBindings[0]] }, pattern: /Duplicate tool binding/i },
    { label: "binding secret field", draft: { ...validDraft, toolBindings: [{ ...validDraft.toolBindings[0], secret: "nope" }] }, pattern: /Secrets must not be exported|secret/i },
  ];
  for (const invalid of invalidCases) {
    const response = await app.inject({
      method: "POST",
      url: `${base}/profiles`,
      headers,
      payload: { id: `invalid-${Math.random().toString(16).slice(2)}`, draft: invalid.draft },
    });
    assert.equal(response.statusCode, 400, `${invalid.label}: ${response.body}`);
    assert.match(`${response.json().error.message} ${JSON.stringify(response.json().error.issues ?? [])}`, invalid.pattern, invalid.label);
  }
});

test("Connections agent summaries expose sanitized tools and capabilities without raw config or credentials", async () => {
  const mock = await startMockAgentServer();
  const { app } = await createTestApp({
    SPECTRA_ALLOW_HTTP_TARGETS: "true",
    SPECTRA_ALLOW_PRIVATE_TARGETS: "true",
  });
  try {
    const { base, headers } = await workspaceBase(app, "connections-summary@example.com");
    const connected = await app.inject({
      method: "POST",
      url: `${base}/connections/agent-servers`,
      headers,
      payload: { baseUrl: mock.baseUrl, apiKey: SERVER_TOKEN, label: "Support server" },
    });
    assert.equal(connected.statusCode, 201, connected.body);
    const connectionId = connected.json().connection.id as string;

    const list = await app.inject({ method: "GET", url: `${base}/connections/${connectionId}/agents`, headers });
    assert.equal(list.statusCode, 200, list.body);
    const body = list.json();
    assert.equal(body.connection.connectionId, connectionId);
    assert.equal(body.connection.tenantId, "tenant-support");
    assert.equal(body.connection.capabilities.tools, true);
    assert.equal(body.connection.capabilities.mcp, true);
    assert.equal(body.agents.length, 1);
    assert.equal(body.agents[0].id, "agent-existing");
    assert.equal(body.agents[0].status, "ready");
    assert.equal(body.agents[0].toolCount, 3);
    assert.deepEqual(body.agents[0].toolsSummary.names.sort(), ["ticket_lookup", "tool-missing", "web_search"].sort());
    assert.deepEqual(body.agents[0].tools.map((tool: any) => tool.name).sort(), ["ticket_lookup", "tool-missing", "web_search"].sort());
    assert.equal(JSON.stringify(body).includes(RAW_CONFIG_SECRET), false);
    assert.equal(JSON.stringify(body).includes("private prompt"), false);
    assert.equal(JSON.stringify(body).includes(SERVER_TOKEN), false);
    assert.equal(body.agents[0].config, undefined);

    const detail = await app.inject({ method: "GET", url: `${base}/connections/${connectionId}/agents/agent-existing`, headers });
    assert.equal(detail.statusCode, 200, detail.body);
    const detailBody = detail.json();
    assert.equal(detailBody.agent.id, "agent-existing");
    assert.equal(detailBody.versions[0].id, "version-2");
    assert.equal(detailBody.versions[0].config, undefined);
    assert.deepEqual(detailBody.versions[0].toolIds, ["tool-ticket-lookup", "tool-missing"]);
    assert.equal(detailBody.deployments[0].version_id, "version-2");
    assert.equal(detailBody.capabilities.evaluate, true);
    assert.equal(detailBody.capabilities.manageOnServer, true);
    assert.equal(detailBody.toolsSummary.count, 3);
    assert.equal(JSON.stringify(detailBody).includes(RAW_CONFIG_SECRET), false);
    assert.equal(JSON.stringify(detailBody).includes("private prompt"), false);
    assert.equal(JSON.stringify(detailBody).includes(SERVER_TOKEN), false);
  } finally {
    await mock.close();
  }
});

test("MCP OAuth handoff returns only an authorization URL and sanitized connection metadata", async () => {
  const mock = await startMockAgentServer();
  const { app } = await createTestApp({
    SPECTRA_ALLOW_HTTP_TARGETS: "true",
    SPECTRA_ALLOW_PRIVATE_TARGETS: "true",
  });
  try {
    const { base, headers } = await workspaceBase(app, "oauth-handoff@example.com");
    const connected = await app.inject({
      method: "POST",
      url: `${base}/connections/agent-servers`,
      headers,
      payload: { baseUrl: mock.baseUrl, apiKey: SERVER_TOKEN, label: "Support server" },
    });
    assert.equal(connected.statusCode, 201, connected.body);
    const connectionId = connected.json().connection.id as string;
    const started = await app.inject({
      method: "POST",
      url: `${base}/profile-installations/oauth/start`,
      headers,
      payload: { connectionId, mcpConnectionId: "mcp-support" },
    });
    assert.equal(started.statusCode, 200, started.body);
    const result = started.json();
    assert.equal(result.status, "authorization_required");
    assert.equal(result.authorizationUrl, "https://mcp.example.test/authorize?state=abc&code_challenge=xyz");
    assert.equal(result.connection.id, "mcp-support");
    assert.equal(result.connection.name, "Support account");
    assert.equal(result.connection.accountLabel, "support@example.test");
    assert.equal(result.connection.catalogueId, "catalogue-support");
    assert.equal(JSON.stringify(result).includes(RAW_CONFIG_SECRET), false);
    assert.equal(JSON.stringify(result).includes("oauth_callback_url"), false);
    assert.equal(JSON.stringify(result).includes("account_email"), false);
    assert.equal(JSON.stringify(result).includes("auth_config"), false);
  } finally {
    await mock.close();
  }
});

const INSTALL_SERVER_TOKEN = "installation-agent-secret-token-123456";

async function startInstallAgentServer() {
  const requests: Array<{ method: string; url: string; body?: unknown }> = [];
  const agents = new Map<string, {
    id: string;
    name: string;
    created_at: string;
    versions: Array<{ id: string; version: number; config: Record<string, unknown>; config_hash: string; published: boolean; created_at: string }>;
    deployments: Array<{ id: string; name: string; version_id: string; created_at: string }>;
  }>();
  const tools = [
    {
      id: "tool-ticket-lookup",
      name: "ticket_lookup",
      kind: "http",
      schema: { type: "object", properties: {} },
      config: { url: "https://tools.example.test/ticket", risk: "read", secretRef: "support-ticket-key" },
      latest_version: 2,
      requiredGrants: ["tickets:read"],
    },
    {
      id: "tool-ticket-lookup-v2",
      name: "ticket_lookup",
      kind: "http",
      schema: { type: "object", properties: {} },
      config: { url: "https://tools.example.test/ticket-v2", risk: "read", secretRef: "support-ticket-key" },
      latest_version: 1,
      requiredGrants: ["tickets:read"],
    },
    {
      id: "tool-doc-search",
      name: "doc_search",
      kind: "http",
      schema: { type: "object", properties: {} },
      config: { url: "https://tools.example.test/docs", risk: "read" },
      latest_version: 1,
    },
  ];
  const existingAgent = {
    id: "agent-existing",
    name: "Support profile",
    created_at: "2026-01-01T00:00:00.000Z",
    versions: [{ id: "existing-version-1", version: 1, config: { instructions: "Existing agent" }, config_hash: "existing-hash", published: true, created_at: "2026-01-01T00:00:00.000Z" }],
    deployments: [{ id: "existing-deployment-1", name: "default", version_id: "existing-version-1", created_at: "2026-01-01T00:00:00.000Z" }],
  };
  agents.set(existingAgent.id, existingAgent);
  let sequence = 0;
  let failNextDeploy = false;
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString("utf8");
    let body: Record<string, any> = {};
    try { body = raw ? JSON.parse(raw) as Record<string, any> : {}; } catch { body = {}; }
    const url = request.url ?? "/";
    const method = request.method ?? "GET";
    requests.push({ method, url, ...(raw ? { body } : {}) });
    const json = (status: number, payload: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(payload));
    };
    if (url === "/health" && method === "GET") return json(200, { status: "ok" });
    if (request.headers.authorization !== `Bearer ${INSTALL_SERVER_TOKEN}`) return json(401, { error: { message: "unauthorized" } });
    if (url === "/v1/auth/me" && method === "GET") {
      return json(200, {
        tenantId: "tenant-install",
        principalId: "operator-install",
        role: "admin",
        grants: ["agents:read", "agents:write", "tools:read", "tools:write"],
        serverVersion: "3.1.0",
      });
    }
    if (url === "/v1/providers" && method === "GET") {
      return json(200, { provider: { provider: "openai", model: "gpt-4.1-mini", hasApiKey: true }, presets: [{ id: "openai", apiKeyOptional: false }] });
    }
    if (url === "/v1/tools" && method === "GET") return json(200, { tools });
    if (url === "/v1/mcp/connections" && method === "GET") return json(200, { connections: [] });
    if (url === "/v1/agents" && method === "GET") {
      return json(200, {
        agents: [...agents.values()].map((agent) => {
          const latest = [...agent.versions].sort((a, b) => b.version - a.version)[0];
          const deployment = [...agent.deployments].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0];
          return {
            id: agent.id,
            name: agent.name,
            latest_version: latest?.version,
            latest_version_id: latest?.id,
            ...(deployment ? { deployment_id: deployment.id } : {}),
            created_at: agent.created_at,
          };
        }),
      });
    }
    if (url === "/v1/agents" && method === "POST") {
      sequence += 1;
      const id = `agent-created-${sequence}`;
      const versionId = `version-${sequence}-1`;
      const now = new Date().toISOString();
      const config = body.config && typeof body.config === "object" ? body.config as Record<string, unknown> : {};
      agents.set(id, {
        id,
        name: String(body.name ?? id),
        created_at: now,
        versions: [{ id: versionId, version: 1, config, config_hash: `hash-${sequence}-1`, published: true, created_at: now }],
        deployments: [],
      });
      return json(200, { id, versionId, version: 1, tenantId: "tenant-install" });
    }
    const agentMatch = /^\/v1\/agents\/([^/]+)$/.exec(url);
    if (agentMatch && method === "GET") {
      const agent = agents.get(decodeURIComponent(agentMatch[1]!));
      if (!agent) return json(404, { error: { message: "agent not found" } });
      return json(200, {
        agent: { id: agent.id, name: agent.name, created_at: agent.created_at, updated_at: agent.created_at },
        versions: agent.versions.map((version) => ({
          id: version.id,
          version: version.version,
          config: version.config,
          config_hash: version.config_hash,
          published: version.published,
          created_at: version.created_at,
        })),
        deployments: agent.deployments.map((deployment) => ({
          id: deployment.id,
          name: deployment.name,
          version_id: deployment.version_id,
          created_at: deployment.created_at,
        })),
      });
    }
    const versionsMatch = /^\/v1\/agents\/([^/]+)\/versions$/.exec(url);
    if (versionsMatch && method === "POST") {
      const agent = agents.get(decodeURIComponent(versionsMatch[1]!));
      if (!agent) return json(404, { error: { message: "agent not found" } });
      sequence += 1;
      const nextVersion = Math.max(...agent.versions.map((version) => version.version), 0) + 1;
      const id = `version-${sequence}-${nextVersion}`;
      const now = new Date().toISOString();
      const config = body.config && typeof body.config === "object" ? body.config as Record<string, unknown> : {};
      agent.versions.push({ id, version: nextVersion, config, config_hash: `hash-${sequence}-${nextVersion}`, published: true, created_at: now });
      return json(200, { id, agentId: agent.id, version: nextVersion });
    }
    const deployMatch = /^\/v1\/agents\/([^/]+)\/deploy$/.exec(url);
    if (deployMatch && method === "POST") {
      const agent = agents.get(decodeURIComponent(deployMatch[1]!));
      if (!agent) return json(404, { error: { message: "agent not found" } });
      if (failNextDeploy) {
        failNextDeploy = false;
        return json(500, { error: { message: "destination deploy failed" } });
      }
      const version = body.versionId
        ? agent.versions.find((entry) => entry.id === body.versionId)
        : [...agent.versions].sort((a, b) => b.version - a.version)[0];
      if (!version) return json(404, { error: { message: "version not found" } });
      sequence += 1;
      const deploymentId = `deployment-${sequence}`;
      const now = new Date().toISOString();
      agent.deployments.push({ id: deploymentId, name: "default", version_id: version.id, created_at: now });
      return json(200, { id: deploymentId, agentId: agent.id, versionId: version.id });
    }
    return json(404, { error: { message: `unexpected ${method} ${url}` } });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("mock server port missing");
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    requests,
    agents,
    failNextDeploy: () => { failNextDeploy = true; },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

test("authorized profile installation pins revisions, maps selections, skips optional tools, handles replay and protects existing agents", async () => {
  const mock = await startInstallAgentServer();
  const { app, store } = await createTestApp({
    SPECTRA_ALLOW_HTTP_TARGETS: "true",
    SPECTRA_ALLOW_PRIVATE_TARGETS: "true",
  });
  try {
    const { base, headers, workspaceId } = await workspaceBase(app, "install-owner@example.com");
    const connected = await app.inject({
      method: "POST",
      url: `${base}/connections/agent-servers`,
      headers,
      payload: { baseUrl: mock.baseUrl, apiKey: INSTALL_SERVER_TOKEN, label: "Support destination" },
    });
    assert.equal(connected.statusCode, 201, connected.body);
    const connectionId = connected.json().connection.id as string;

    const destinations = await app.inject({ method: "GET", url: `${base}/profile-installations/destinations`, headers });
    assert.equal(destinations.statusCode, 200, destinations.body);
    assert.equal(destinations.json().destinations.length, 1);
    const destination = destinations.json().destinations[0];
    assert.equal(destination.connectionId, connectionId);
    assert.equal(destination.status, "ready");
    assert.equal(destination.tenantId, "tenant-install");
    assert.equal(destination.principalId, "operator-install");
    assert.equal(destination.capabilities.upgrade, true);
    assert.equal(destination.capabilities.rebind, true);
    assert.equal(destination.capabilities.uninstall, false);
    assert.equal(destination.capabilities.manageOnServer, true);
    assert.equal(JSON.stringify(destinations.json()).includes(INSTALL_SERVER_TOKEN), false);

    const draft1 = {
      name: "Support profile",
      description: "Support installation",
      instructions: "Resolve support tickets.",
      model: { model: "gpt-4.1-mini" },
      toolRefs: ["ticket_lookup"],
      toolConfigIds: ["tc-docs"],
    };
    const profile = await app.inject({
      method: "POST",
      url: `${base}/profiles`,
      headers,
      payload: { id: "support-profile", draft: draft1 },
    });
    assert.equal(profile.statusCode, 201, profile.body);
    const publish1 = await app.inject({ method: "POST", url: `${base}/profiles/support-profile/publish`, headers, payload: {} });
    assert.equal(publish1.statusCode, 201, publish1.body);
    const contentHash1 = publish1.json().revision.checksum as string;

    const unresolved = await app.inject({
      method: "POST",
      url: `${base}/profiles/support-profile/revisions/1/install-preview`,
      headers,
      payload: { connectionId, selections: {}, skippedToolConfigIds: ["toolConfig:tc-docs"] },
    });
    assert.equal(unresolved.statusCode, 200, unresolved.body);
    assert.equal(unresolved.json().preview.ok, false);
    assert.match(unresolved.json().preview.blockers.join(" "), /toolRef:ticket_lookup/);
    const ticketRequirement = unresolved.json().preview.requirements.find((entry: any) => entry.requirementId === "toolRef:ticket_lookup");
    assert.equal(ticketRequirement.required, true);
    assert.equal(ticketRequirement.status, "choose_account");
    assert.ok(ticketRequirement.options.some((option: any) => option.destinationToolId === "tool-ticket-lookup"));

    const missingKey = await app.inject({
      method: "POST",
      url: `${base}/profiles/support-profile/installations`,
      headers,
      payload: {
        revision: 1,
        connectionId,
        selections: { "toolRef:ticket_lookup": "tool-ticket-lookup" },
        skippedToolConfigIds: ["toolConfig:tc-docs"],
      },
    });
    assert.equal(missingKey.statusCode, 400, missingKey.body);
    assert.equal(missingKey.json().error.code, "IDEMPOTENCY_KEY_REQUIRED");

    const preview = await app.inject({
      method: "POST",
      url: `${base}/profiles/support-profile/revisions/1/install-preview`,
      headers,
      payload: {
        connectionId,
        selections: { "toolRef:ticket_lookup": "tool-ticket-lookup" },
        skippedToolConfigIds: ["toolConfig:tc-docs"],
      },
    });
    assert.equal(preview.statusCode, 200, preview.body);
    const previewBody = preview.json().preview;
    assert.equal(previewBody.ok, true, JSON.stringify(previewBody.blockers));
    assert.equal(previewBody.provisioning, false);
    assert.equal(previewBody.profileId, "support-profile");
    assert.equal(previewBody.revision, 1);
    assert.equal(previewBody.contentHash, contentHash1);
    assert.equal(previewBody.destination.connectionId, connectionId);
    assert.equal(previewBody.destination.capabilities.uninstall, false);
    const skippedReq = previewBody.requirements.find((entry: any) => entry.requirementId === "toolConfig:tc-docs");
    assert.equal(skippedReq.required, false);
    assert.equal(skippedReq.status, "skipped");
    const readyReq = previewBody.requirements.find((entry: any) => entry.requirementId === "toolRef:ticket_lookup");
    assert.equal(readyReq.status, "ready");
    assert.equal(readyReq.selected.destinationToolId, "tool-ticket-lookup");
    assert.equal(JSON.stringify(preview.json()).includes(INSTALL_SERVER_TOKEN), false);
    assert.equal(JSON.stringify(preview.json()).includes("support-ticket-key"), false);

    const installBody = {
      revision: 1,
      connectionId,
      selections: { "toolRef:ticket_lookup": "tool-ticket-lookup" },
      skippedToolConfigIds: ["toolConfig:tc-docs"],
      idempotencyKey: "install-1",
    };
    const installed = await app.inject({
      method: "POST",
      url: `${base}/profiles/support-profile/installations`,
      headers,
      payload: installBody,
    });
    assert.equal(installed.statusCode, 201, installed.body);
    const installation = installed.json().installation;
    assert.equal(installed.json().replayed, false);
    assert.equal(installation.profileId, "support-profile");
    assert.equal(installation.profileRevision, 1);
    assert.equal(installation.contentHash, contentHash1);
    assert.equal(installation.workspaceId, workspaceId);
    assert.equal(installation.connectionId, connectionId);
    assert.equal(installation.tenantId, "tenant-install");
    assert.equal(installation.capabilities.uninstall, false);
    assert.equal(installation.capabilities.manageOnServer, true);
    assert.deepEqual(installation.skippedToolConfigIds, ["toolConfig:tc-docs"]);
    assert.equal(installation.references.connectionId, connectionId);
    assert.equal(installation.references.tenantId, "tenant-install");
    assert.equal(installation.references.agentId, installation.agentId);
    assert.equal(installation.references.baseUrl, mock.baseUrl);
    assert.match(installation.references.agentName, /^Support profile \[spectra /);
    assert.equal(JSON.stringify(installed.json()).includes(INSTALL_SERVER_TOKEN), false);
    assert.ok(installation.deploymentId);
    // Existing evaluated agent on the destination was not mutated.
    assert.equal(mock.agents.get("agent-existing")?.versions.length, 1);
    assert.equal(mock.agents.get("agent-existing")?.deployments.length, 1);
    assert.notEqual(installation.agentId, "agent-existing");
    assert.equal(mock.agents.get(installation.agentId)?.versions.length, 1);

    const listed = await app.inject({ method: "GET", url: `${base}/profile-installations?profileId=support-profile`, headers });
    assert.equal(listed.statusCode, 200, listed.body);
    assert.equal(listed.json().installations.length, 1);
    assert.equal(listed.json().installations[0].id, installation.id);
    assert.equal(listed.json().installations[0].references.baseUrl, mock.baseUrl);

    const replay = await app.inject({
      method: "POST",
      url: `${base}/profiles/support-profile/installations`,
      headers,
      payload: installBody,
    });
    assert.equal(replay.statusCode, 200, replay.body);
    assert.equal(replay.json().replayed, true);
    assert.equal(replay.json().installation.id, installation.id);

    const changedSameKey = await app.inject({
      method: "POST",
      url: `${base}/profiles/support-profile/installations`,
      headers,
      payload: {
        ...installBody,
        selections: { "toolRef:ticket_lookup": "tool-ticket-lookup-v2" },
      },
    });
    assert.equal(changedSameKey.statusCode, 409, changedSameKey.body);
    assert.equal(changedSameKey.json().error.code, "INSTALLATION_IDEMPOTENCY_CONFLICT");

    const newKeyStillUnresolved = await app.inject({
      method: "POST",
      url: `${base}/profiles/support-profile/installations`,
      headers,
      payload: {
        revision: 1,
        connectionId,
        selections: {},
        skippedToolConfigIds: ["toolConfig:tc-docs"],
        idempotencyKey: "install-unresolved",
      },
    });
    assert.equal(newKeyStillUnresolved.statusCode, 409, newKeyStillUnresolved.body);
    assert.equal(newKeyStillUnresolved.json().error.code, "INSTALLATION_PREFLIGHT_FAILED");
    assert.equal((await store.listWorkflow(workspaceId, "profile_installations")).length, 1);
    const storedClaims = JSON.stringify(await store.listWorkflow(workspaceId, "profile_installation_requests"));
    assert.equal(storedClaims.includes(INSTALL_SERVER_TOKEN), false);
    assert.equal(storedClaims.includes("support-ticket-key"), false);

    // Cross-workspace access is denied and a viewer cannot install.
    const foreignHeaders = as("foreign-user@example.com");
    await session(app, "foreign-user@example.com");
    const foreign = await app.inject({ method: "GET", url: `${base}/profile-installations`, headers: foreignHeaders });
    assert.equal(foreign.statusCode, 404, foreign.body);
    const invite = await app.inject({
      method: "POST",
      url: `${base}/invitations`,
      headers,
      payload: { email: "install-viewer@example.com", role: "viewer" },
    });
    assert.equal(invite.statusCode, 201, invite.body);
    const viewerHeaders = as("install-viewer@example.com");
    const accepted = await app.inject({
      method: "POST",
      url: "/api/invitations/accept",
      headers: viewerHeaders,
      payload: { token: invite.json().token },
    });
    assert.equal(accepted.statusCode, 200, accepted.body);
    const viewerInstall = await app.inject({
      method: "POST",
      url: `${base}/profiles/support-profile/installations`,
      headers: viewerHeaders,
      payload: { ...installBody, idempotencyKey: "viewer-attempt" },
    });
    assert.equal(viewerInstall.statusCode, 403, viewerInstall.body);

    // Upgrade to revision 2 with an added required tool needs fresh approval.
    const draft2 = {
      ...draft1,
      toolRefs: ["ticket_lookup", "doc_search"],
    };
    const saved2 = await app.inject({
      method: "PUT",
      url: `${base}/profiles/support-profile`,
      headers,
      payload: { draft: draft2 },
    });
    assert.equal(saved2.statusCode, 200, saved2.body);
    const publish2 = await app.inject({ method: "POST", url: `${base}/profiles/support-profile/publish`, headers, payload: {} });
    assert.equal(publish2.statusCode, 201, publish2.body);
    assert.equal(publish2.json().revision.revision, 2);

    const upgradePreview = await app.inject({
      method: "POST",
      url: `${base}/profile-installations/${installation.id}/upgrade-preview`,
      headers,
      payload: {
        revision: 2,
        selections: {
          "toolRef:ticket_lookup": "tool-ticket-lookup",
          "toolRef:doc_search": "tool-doc-search",
        },
      },
    });
    assert.equal(upgradePreview.statusCode, 200, upgradePreview.body);
    const upgradePreviewBody = upgradePreview.json().preview;
    assert.equal(upgradePreviewBody.ok, true, JSON.stringify(upgradePreviewBody.blockers));
    assert.equal(upgradePreviewBody.change, "upgrade");
    assert.equal(upgradePreviewBody.installationId, installation.id);
    assert.equal(upgradePreviewBody.requiresApproval, true);
    assert.deepEqual(upgradePreviewBody.addedPermissions.map((permission: any) => permission.requirementId), ["toolRef:doc_search"]);
    assert.equal(upgradePreviewBody.addedPermissions[0].destinationToolId, "tool-doc-search");

    const upgradeWithoutApproval = await app.inject({
      method: "POST",
      url: `${base}/profile-installations/${installation.id}/upgrade`,
      headers,
      payload: {
        revision: 2,
        selections: {
          "toolRef:ticket_lookup": "tool-ticket-lookup",
          "toolRef:doc_search": "tool-doc-search",
        },
        approvedPermissions: [],
        idempotencyKey: "upgrade-no-approval",
      },
    });
    assert.equal(upgradeWithoutApproval.statusCode, 409, upgradeWithoutApproval.body);
    assert.equal(upgradeWithoutApproval.json().error.code, "INSTALLATION_PERMISSION_APPROVAL_REQUIRED");

    const upgradeBody = {
      revision: 2,
      selections: {
        "toolRef:ticket_lookup": "tool-ticket-lookup",
        "toolRef:doc_search": "tool-doc-search",
      },
      approvedPermissions: ["tool-doc-search"],
      idempotencyKey: "upgrade-1",
    };
    const upgraded = await app.inject({
      method: "POST",
      url: `${base}/profile-installations/${installation.id}/upgrade`,
      headers,
      payload: upgradeBody,
    });
    assert.equal(upgraded.statusCode, 201, upgraded.body);
    assert.equal(upgraded.json().installation.id, installation.id);
    assert.equal(upgraded.json().installation.profileRevision, 2);
    assert.equal(upgraded.json().installation.agentId, installation.agentId);
    assert.deepEqual(upgraded.json().installation.skippedToolConfigIds, ["toolConfig:tc-docs"]);
    assert.equal(mock.agents.get(installation.agentId)?.versions.length, 2);
    assert.equal(mock.agents.get("agent-existing")?.versions.length, 1);

    const upgradedReplay = await app.inject({
      method: "POST",
      url: `${base}/profile-installations/${installation.id}/upgrade`,
      headers,
      payload: upgradeBody,
    });
    assert.equal(upgradedReplay.statusCode, 200, upgradedReplay.body);
    assert.equal(upgradedReplay.json().replayed, true);
    assert.equal(upgradedReplay.json().installation.profileRevision, 2);

    // Rebind changes the destination tool for the same revision and requires approval for the changed permission.
    const rebindPreview = await app.inject({
      method: "POST",
      url: `${base}/profile-installations/${installation.id}/rebind-preview`,
      headers,
      payload: {
        selections: {
          "toolRef:ticket_lookup": "tool-ticket-lookup-v2",
          "toolRef:doc_search": "tool-doc-search",
        },
      },
    });
    assert.equal(rebindPreview.statusCode, 200, rebindPreview.body);
    const rebindPreviewBody = rebindPreview.json().preview;
    assert.equal(rebindPreviewBody.ok, true, JSON.stringify(rebindPreviewBody.blockers));
    assert.equal(rebindPreviewBody.change, "rebind");
    assert.equal(rebindPreviewBody.requiresApproval, true);
    const ticketChange = rebindPreviewBody.permissionChanges.find((entry: any) => entry.requirementId === "toolRef:ticket_lookup");
    assert.equal(ticketChange.change, "changed");
    assert.equal(ticketChange.from.destinationToolId, "tool-ticket-lookup");
    assert.equal(ticketChange.to.destinationToolId, "tool-ticket-lookup-v2");

    const rebindWithoutApproval = await app.inject({
      method: "POST",
      url: `${base}/profile-installations/${installation.id}/rebind`,
      headers,
      payload: {
        selections: {
          "toolRef:ticket_lookup": "tool-ticket-lookup-v2",
          "toolRef:doc_search": "tool-doc-search",
        },
        approvedPermissions: [],
        idempotencyKey: "rebind-no-approval",
      },
    });
    assert.equal(rebindWithoutApproval.statusCode, 409, rebindWithoutApproval.body);
    assert.equal(rebindWithoutApproval.json().error.code, "INSTALLATION_PERMISSION_APPROVAL_REQUIRED");

    const rebound = await app.inject({
      method: "POST",
      url: `${base}/profile-installations/${installation.id}/rebind`,
      headers,
      payload: {
        selections: {
          "toolRef:ticket_lookup": "tool-ticket-lookup-v2",
          "toolRef:doc_search": "tool-doc-search",
        },
        approvedPermissions: ["tool-ticket-lookup-v2"],
        idempotencyKey: "rebind-1",
      },
    });
    assert.equal(rebound.statusCode, 201, rebound.body);
    assert.equal(rebound.json().installation.id, installation.id);
    assert.equal(rebound.json().installation.profileRevision, 2);
    assert.equal(rebound.json().installation.agentId, installation.agentId);
    assert.ok(rebound.json().installation.permissions.some((permission: any) => permission.requirementId === "toolRef:ticket_lookup" && permission.destinationToolId === "tool-ticket-lookup-v2"));
    assert.deepEqual(rebound.json().installation.skippedToolConfigIds, ["toolConfig:tc-docs"]);
    assert.equal(mock.agents.get(installation.agentId)?.versions.length, 3);
    assert.equal(mock.agents.get("agent-existing")?.versions.length, 1);

    // Unsupported uninstall mutation is not exposed.
    const uninstall = await app.inject({ method: "POST", url: `${base}/profile-installations/${installation.id}/uninstall`, headers, payload: {} });
    assert.equal(uninstall.statusCode, 404, uninstall.body);
  } finally {
    await mock.close();
  }
});

test("installation partial failure records deployment failure without creating an installation record", async () => {
  const mock = await startInstallAgentServer();
  const { app, store } = await createTestApp({
    SPECTRA_ALLOW_HTTP_TARGETS: "true",
    SPECTRA_ALLOW_PRIVATE_TARGETS: "true",
  });
  try {
    const { base, headers, workspaceId } = await workspaceBase(app, "install-failure@example.com");
    const connected = await app.inject({
      method: "POST",
      url: `${base}/connections/agent-servers`,
      headers,
      payload: { baseUrl: mock.baseUrl, apiKey: INSTALL_SERVER_TOKEN, label: "Support destination" },
    });
    assert.equal(connected.statusCode, 201, connected.body);
    const connectionId = connected.json().connection.id as string;
    const profile = await app.inject({
      method: "POST",
      url: `${base}/profiles`,
      headers,
      payload: {
        id: "broken-profile",
        draft: { name: "Broken profile", instructions: "Test failure.", model: { model: "gpt-4.1-mini" }, toolRefs: ["ticket_lookup"] },
      },
    });
    assert.equal(profile.statusCode, 201, profile.body);
    const published = await app.inject({ method: "POST", url: `${base}/profiles/broken-profile/publish`, headers, payload: {} });
    assert.equal(published.statusCode, 201, published.body);

    mock.failNextDeploy();
    const failed = await app.inject({
      method: "POST",
      url: `${base}/profiles/broken-profile/installations`,
      headers,
      payload: {
        revision: 1,
        connectionId,
        selections: { "toolRef:ticket_lookup": "tool-ticket-lookup" },
        skippedToolConfigIds: [],
        idempotencyKey: "install-fail-1",
      },
    });
    assert.equal(failed.statusCode, 502, failed.body);
    assert.equal(failed.json().error.code, "INSTALLATION_FAILED");
    const deployments = await store.listWorkflow(workspaceId, "profile_deployments");
    assert.equal(deployments.length, 1);
    assert.equal(deployments[0]?.data.status, "failed");
    assert.match(String(deployments[0]?.data.error ?? ""), /destination deploy failed/);
    const installations = await store.listWorkflow(workspaceId, "profile_installations");
    assert.equal(installations.length, 0);
    const attempts = await store.listWorkflow(workspaceId, "profile_installation_attempts");
    assert.equal(attempts.length, 1);
    assert.equal(attempts[0]?.data.status, "failed_uncertain");
    const retrySameKey = await app.inject({
      method: "POST",
      url: `${base}/profiles/broken-profile/installations`,
      headers,
      payload: {
        revision: 1,
        connectionId,
        selections: { "toolRef:ticket_lookup": "tool-ticket-lookup" },
        skippedToolConfigIds: [],
        idempotencyKey: "install-fail-1",
      },
    });
    assert.equal(retrySameKey.statusCode, 409, retrySameKey.body);
    assert.equal(retrySameKey.json().error.code, "INSTALLATION_IDEMPOTENCY_UNCERTAIN");
    assert.equal((await store.listWorkflow(workspaceId, "profile_installation_attempts")).length, 1);
  } finally {
    await mock.close();
  }
});
