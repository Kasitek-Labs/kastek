import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import {
  AgnoAgentOSInstaller,
  AgnoProfileError,
  agnoProfileDigest,
  agnoTrialOtlpEnv,
  assessAgnoProfileTools,
  normalizeAgnoProfileConfig,
  parseAgnoRegistryTools,
  requireAgnoProfileConfig,
  toAgnoAgentOSConfig,
} from "../src/agno.js";

function listen(server: ReturnType<typeof createServer>): Promise<number> {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => {
    const address = server.address();
    resolve(typeof address === "object" && address ? address.port : 0);
  }));
}

const VALID_PROFILE = {
  runtimeKind: "agno",
  name: "Agno Support",
  description: "Support agent",
  instructions: "Answer using policy.",
  model: { provider: "openrouter", model: "openai/gpt-4o-mini", temperature: 0.2 },
  tools: [
    { name: "lookup_order", type: "http", endpoint: "https://tools.example.test/lookup", method: "POST" },
    { name: "multiply", type: "builtin", description: "Multiply numbers", inputSchema: { type: "object", properties: { a: { type: "number" }, b: { type: "number" } } }, toolkit: "calculator" },
  ],
  mcpServers: [{ name: "crm", url: "https://mcp.example.test/crm", transport: "streamable_http" }],
  memory: { enabled: true, backend: "postgres", namespace: "support" },
};

const SUPPORTED_PROFILE = {
  runtimeKind: "agno",
  name: "Agno Support",
  description: "Support agent",
  instructions: "Answer using policy.",
  model: { provider: "openrouter", model: "openai/gpt-4o-mini", temperature: 0.2 },
  tools: [
    { name: "multiply", type: "builtin", description: "Multiply numbers", inputSchema: { type: "object", properties: { a: { type: "number" }, b: { type: "number" } } }, toolkit: "calculator" },
  ],
};

test("Agno profile schema validates instructions, model, tools, MCPs and memory and rejects inline secrets", () => {
  const profile = normalizeAgnoProfileConfig(VALID_PROFILE);
  assert.equal(profile.name, "Agno Support");
  assert.equal(profile.model.model, "openai/gpt-4o-mini");
  assert.equal(profile.tools.length, 2);
  assert.equal(profile.tools[1]?.toolkit, "calculator");
  assert.equal(profile.mcpServers[0]?.transport, "streamable_http");
  assert.equal(profile.memory?.backend, "postgres");
  assert.match(agnoProfileDigest(profile), /^[a-f0-9]{64}$/);
  assert.throws(() => normalizeAgnoProfileConfig({ ...VALID_PROFILE, apiKey: "sk-secret" }), /unknown Agno profile field|credential/i);
  assert.throws(() => normalizeAgnoProfileConfig({ ...VALID_PROFILE, tools: [{ name: "bad", type: "http", endpoint: "https://user:pass@tools.example.test/x" }] }), /endpoint|credential/i);
  assert.throws(() => normalizeAgnoProfileConfig({ ...VALID_PROFILE, instructions: "Use sk-secretvalue1234567890abcdef" }), /inline credentials/i);
  assert.throws(() => normalizeAgnoProfileConfig({ ...VALID_PROFILE, instructions: "" }), /instructions are required/);
  assert.throws(() => normalizeAgnoProfileConfig({ ...VALID_PROFILE, model: { provider: "openai" } }), /model.model is required/);
  assert.throws(() => normalizeAgnoProfileConfig({ ...VALID_PROFILE, mcpServers: [{ name: "x", transport: "ftp" }] }), /transport is invalid/);
  assert.throws(() => requireAgnoProfileConfig({ ...VALID_PROFILE, runtimeKind: "nexus" }), /runtimeKind must be agno/);
  assert.ok(new AgnoProfileError("x") instanceof Error);
});

test("Agno profile translates to AgentOS stored component config without secrets", () => {
  const profile = requireAgnoProfileConfig(SUPPORTED_PROFILE);
  const config = toAgnoAgentOSConfig(profile);
  assert.equal(config.name, "Agno Support");
  assert.equal(config.instructions, "Answer using policy.");
  assert.deepEqual(config.model, { id: "openai/gpt-4o-mini", provider: "OpenAI" });
  const tools = config.tools as Array<Record<string, unknown>>;
  assert.equal(tools.length, 1);
  assert.equal(tools[0]?.name, "multiply");
  assert.equal(tools[0]?.toolkit, "calculator");
  assert.deepEqual(tools[0]?.parameters, SUPPORTED_PROFILE.tools[0]?.inputSchema);
  assert.equal(config.mcp_servers, undefined);
  assert.equal(config.telemetry, false);
  assert.equal(JSON.stringify(config).includes("sk-"), false);
  const anthropic = toAgnoAgentOSConfig(requireAgnoProfileConfig({ ...SUPPORTED_PROFILE, model: { model: "claude-3-5-sonnet" } }));
  assert.equal((anthropic.model as Record<string, unknown>).provider, "Anthropic");
  const google = toAgnoAgentOSConfig(requireAgnoProfileConfig({ ...SUPPORTED_PROFILE, model: { model: "gemini-2.5-pro" } }));
  assert.equal((google.model as Record<string, unknown>).provider, "Google");
});

test("Agno conversion blocks unsupported HTTP, MCP and custom executable declarations with actionable errors", () => {
  assert.throws(
    () => toAgnoAgentOSConfig(requireAgnoProfileConfig(VALID_PROFILE)),
    (error: unknown) => error instanceof AgnoProfileError && error.code === "AGNO_TOOL_UNSUPPORTED"
      && /lookup_order/.test(error.message) && /POST https:\/\/tools\.example\.test\/lookup/.test(error.message),
  );
  assert.throws(
    () => toAgnoAgentOSConfig(requireAgnoProfileConfig({ ...SUPPORTED_PROFILE, mcpServers: VALID_PROFILE.mcpServers })),
    /cannot connect profile-declared MCP server|AGNO_MCP_UNSUPPORTED/,
  );
  assert.throws(
    () => toAgnoAgentOSConfig(requireAgnoProfileConfig({
      ...SUPPORTED_PROFILE,
      tools: [{ name: "remote_lookup", type: "mcp", mcpServer: "crm" }],
    })),
    /cannot execute profile-declared MCP tool/,
  );
  assert.throws(
    () => toAgnoAgentOSConfig(requireAgnoProfileConfig({
      ...SUPPORTED_PROFILE,
      tools: [{ name: "custom_http", type: "custom", endpoint: "https://tools.example.test/x", method: "GET" }],
    })),
    /cannot execute profile-declared external tools/,
  );
  const registered = parseAgnoRegistryTools({
    data: [
      { name: "calculator", type: "tool", metadata: { is_toolkit: true, functions: [{ name: "multiply", has_entrypoint: true }] } },
      { name: "lookup_order", type: "tool", metadata: { is_toolkit: false, has_entrypoint: true } },
      { name: "missing_entry", type: "tool", metadata: { is_toolkit: false, has_entrypoint: false } },
      { name: "ignored", type: "model" },
    ],
  });
  assert.deepEqual(registered, [
    { name: "multiply", toolkit: "calculator", hasEntrypoint: true },
    { name: "lookup_order", hasEntrypoint: true },
    { name: "missing_entry", hasEntrypoint: false },
  ]);
  const supported = assessAgnoProfileTools(requireAgnoProfileConfig(SUPPORTED_PROFILE), registered);
  assert.equal(supported.ok, true);
  assert.equal(supported.tools[0]?.status, "ready");
  const missing = assessAgnoProfileTools(
    requireAgnoProfileConfig({ ...SUPPORTED_PROFILE, tools: [{ name: "missing_entry", type: "custom" }] }),
    registered,
  );
  assert.equal(missing.ok, false);
  assert.match(missing.blockers.join(" "), /without an executable entrypoint/);
  const wrongToolkit = assessAgnoProfileTools(
    requireAgnoProfileConfig({ ...SUPPORTED_PROFILE, tools: [{ name: "multiply", type: "builtin", toolkit: "other" }] }),
    registered,
  );
  assert.equal(wrongToolkit.ok, false);
  assert.match(wrongToolkit.blockers.join(" "), /toolkit "other"/);
});

test("Agno AgentOS installer creates/updates components via real AgentOS endpoints and health reports agents", async () => {
  const requests: Array<{ method: string; url: string; body: any; auth?: string }> = [];
  let componentMode = true;
  const components = new Map<string, { name: string; description?: string; version: number; config: Record<string, unknown>; stage: string }>();
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const text = chunks.length ? Buffer.concat(chunks).toString("utf8") : "";
    let body: any;
    try { body = text ? JSON.parse(text) : undefined; } catch { body = text; }
    requests.push({ method: req.method ?? "GET", url: req.url ?? "", body, auth: req.headers.authorization });
    res.setHeader("content-type", "application/json");
    if (req.url?.startsWith("/registry") && req.method === "GET") {
      res.end(JSON.stringify({
        data: [{ name: "calculator", type: "tool", metadata: { is_toolkit: true, functions: [{ name: "multiply", has_entrypoint: true }] } }],
        meta: { page: 1, total_pages: 1 },
      }));
      return;
    }
    if (req.url === "/health" && req.method === "GET") {
      res.end(JSON.stringify({ status: "ok", instantiated_at: "2026-01-01T00:00:00Z" }));
      return;
    }
    if (req.url === "/agents" && req.method === "GET") {
      res.end(JSON.stringify([...components.entries()].map(([id, value]) => ({ id, name: value.name }))));
      return;
    }
    if (req.url?.startsWith("/components/") && req.url.endsWith("/configs/current") && req.method === "GET") {
      const id = decodeURIComponent(req.url.slice("/components/".length, -"/configs/current".length));
      const component = components.get(id);
      if (!component) { res.statusCode = 404; res.end(JSON.stringify({ detail: "not found" })); return; }
      res.end(JSON.stringify({ component_id: id, version: component.version, stage: component.stage, config: component.config }));
      return;
    }
    if (req.url?.endsWith("/configs") && req.method === "POST" && req.url.startsWith("/components/")) {
      const id = decodeURIComponent(req.url.slice("/components/".length, -"/configs".length));
      const component = components.get(id);
      if (!component) { res.statusCode = 404; res.end(JSON.stringify({ detail: "not found" })); return; }
      component.version += 1;
      component.config = body.config;
      component.stage = body.stage ?? "draft";
      res.statusCode = 201;
      res.end(JSON.stringify({ component_id: id, version: component.version, stage: component.stage, config: component.config }));
      return;
    }
    if (req.url?.startsWith("/components/") && req.method === "GET") {
      const id = decodeURIComponent(req.url.slice("/components/".length));
      const component = components.get(id);
      if (!component) { res.statusCode = 404; res.end(JSON.stringify({ detail: "not found" })); return; }
      res.end(JSON.stringify({ component_id: id, component_type: "agent", name: component.name, ...(component.description ? { description: component.description } : {}), current_version: component.version }));
      return;
    }
    if (req.url?.startsWith("/components/") && req.method === "PATCH") {
      const id = decodeURIComponent(req.url.slice("/components/".length));
      const component = components.get(id);
      if (!component) { res.statusCode = 404; res.end(JSON.stringify({ detail: "not found" })); return; }
      if (typeof body.name === "string") component.name = body.name;
      if (typeof body.description === "string") component.description = body.description;
      res.end(JSON.stringify({ component_id: id, component_type: "agent", name: component.name, current_version: component.version }));
      return;
    }
    if (req.url === "/components" && req.method === "POST") {
      if (!componentMode) { res.statusCode = 404; res.end(JSON.stringify({ detail: "not found" })); return; }
      const id = body.component_id;
      components.set(id, { name: body.name, ...(body.description ? { description: body.description } : {}), version: 1, config: body.config, stage: body.stage ?? "draft" });
      res.statusCode = 201;
      res.end(JSON.stringify({ component_id: id, component_type: "agent", name: body.name, current_version: 1 }));
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ detail: `${req.method} ${req.url} not found` }));
  });
  const port = await listen(server);
  try {
    const installer = new AgnoAgentOSInstaller({ baseUrl: `http://127.0.0.1:${port}`, apiKey: "test-key" });
    const health = await installer.health();
    assert.equal(health.ok, true);
    assert.equal(health.status, "ok");
    assert.equal(health.agentCount, 0);

    const first = await installer.deploy(SUPPORTED_PROFILE);
    assert.equal(first.created, true);
    assert.equal(first.changed, true);
    assert.equal(first.protocol, "components");
    assert.equal(first.agentId, "agno-support");
    assert.equal(first.version, 1);
    assert.equal(requests.filter((request) => request.url !== "/health").every((request) => request.auth === "Bearer test-key"), true);
    const created = requests.find((request) => request.url === "/components" && request.method === "POST");
    assert.equal(created?.body.component_id, "agno-support");
    assert.equal(created?.body.component_type, "agent");
    assert.equal(created?.body.stage, "published");
    assert.equal(created?.body.config.instructions, SUPPORTED_PROFILE.instructions);
    assert.equal(requests.some((request) => request.url.startsWith("/registry")), true, "deploy verifies registry capabilities");

    // Identical deploy is idempotent.
    const same = await installer.deploy(SUPPORTED_PROFILE);
    assert.equal(same.created, false);
    assert.equal(same.changed, false);
    assert.equal(same.version, 1);

    // Updates create a new published config version.
    const second = await installer.deploy({ ...SUPPORTED_PROFILE, instructions: "Updated instructions." });
    assert.equal(second.created, false);
    assert.equal(second.changed, true);
    assert.equal(second.version, 2);
    const updateRequest = requests.find((request) => request.method === "POST" && request.url === "/components/agno-support/configs");
    assert.equal(updateRequest?.body.config.instructions, "Updated instructions.");
    assert.equal(updateRequest?.body.stage, "published");

    componentMode = false;
    const legacyInstaller = new AgnoAgentOSInstaller({ baseUrl: `http://127.0.0.1:${port}` });
    await assert.rejects(() => legacyInstaller.deploy({ ...SUPPORTED_PROFILE, name: "Agno Legacy" }), /Agno AgentOS POST \/agents failed|failed/);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("Agno installer blocks unregistered tools before deploying a component", async () => {
  const requests: Array<{ method: string; url: string }> = [];
  const server = createServer(async (req, res) => {
    for await (const _chunk of req) {
      // drain
    }
    requests.push({ method: req.method ?? "GET", url: req.url ?? "" });
    res.setHeader("content-type", "application/json");
    if (req.url?.startsWith("/registry")) {
      res.end(JSON.stringify({ data: [], meta: { page: 1, total_pages: 1 } }));
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ detail: "unexpected" }));
  });
  const port = await listen(server);
  try {
    const installer = new AgnoAgentOSInstaller({ baseUrl: `http://127.0.0.1:${port}`, apiKey: "test-key" });
    await assert.rejects(
      () => installer.deploy(SUPPORTED_PROFILE),
      (error: unknown) => error instanceof AgnoProfileError && error.code === "AGNO_TOOL_NOT_REGISTERED"
        && /calculator\.multiply/.test(error.message) && /Register the toolkit function/.test(error.message),
    );
    assert.equal(requests.some((request) => request.url === "/components"), false, "no component is created when a tool is not executable");
    await assert.rejects(
      () => installer.deploy(VALID_PROFILE),
      (error: unknown) => error instanceof AgnoProfileError && error.code === "AGNO_TOOL_UNSUPPORTED",
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("Agno OTLP trial env contains the signed per-trial bearer token and endpoint", () => {
  const env = agnoTrialOtlpEnv({ endpoint: "http://localhost:4180/api/otlp/v1/traces", token: "evals_otlp_v1.payload.sig" });
  assert.equal(env.OTEL_EXPORTER_OTLP_ENDPOINT, "http://localhost:4180/api/otlp/v1/traces");
  assert.equal(env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT, "http://localhost:4180/api/otlp/v1/traces");
  assert.equal(env.OTEL_EXPORTER_OTLP_HEADERS, "Authorization=Bearer evals_otlp_v1.payload.sig");
  assert.equal(env.OTEL_EXPORTER_OTLP_PROTOCOL, "http/json");
  assert.equal(env.OTEL_SERVICE_NAME, "agno-agentos");
});

test("managed profile API validates Agno profile schema when runtimeKind is agno", async () => {
  const { as, createTestApp, seedTestCatalog, session } = await import("./helpers.js");
  const { app } = await createTestApp();
  const { workspaceId } = await session(app, "agno-owner@example.com");
  const headers = as("agno-owner@example.com");
  const base = `/api/workspaces/${workspaceId}`;
  await seedTestCatalog(app, workspaceId, headers);
  const created = await app.inject({
    method: "POST",
    url: `${base}/profiles`,
    headers,
    payload: {
      id: "agno-support",
      draft: {
        ...VALID_PROFILE,
        targetId: (await app.inject({ method: "GET", url: `${base}/targets`, headers })).json().targets[0].id,
      },
    },
  });
  assert.equal(created.statusCode, 201, created.body);
  assert.equal(created.json().profile.draft.runtimeKind, "agno");
  assert.equal(created.json().profile.draft.tools.length, 2);
  assert.equal(created.json().profile.draft.mcpServers[0].name, "crm");

  const bad = await app.inject({
    method: "POST",
    url: `${base}/profiles`,
    headers,
    payload: {
      id: "agno-bad",
      draft: {
        ...VALID_PROFILE,
        name: "Bad",
        tools: [{ name: "lookup", type: "http", endpoint: "https://user:pass@tools.example.test/x" }],
      },
    },
  });
  assert.equal(bad.statusCode, 400);
  assert.match(bad.json().error.message, /Agno profile|invalid|credential/i);
});
