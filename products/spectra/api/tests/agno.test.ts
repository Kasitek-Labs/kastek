import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { AgnoAgentOSInstaller, AgnoProfileError, agnoProfileDigest, agnoTrialOtlpEnv, normalizeAgnoProfileConfig } from "../src/agno.js";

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
  model: { provider: "openai", model: "gpt-4.1-mini", temperature: 0.2 },
  tools: [
    { name: "lookup_order", type: "http", endpoint: "https://tools.example.test/lookup", method: "POST" },
    { name: "knowledge", type: "builtin" },
  ],
  mcpServers: [{ name: "crm", url: "https://mcp.example.test/crm", transport: "streamable_http" }],
  memory: { enabled: true, backend: "postgres", namespace: "support" },
};

test("Agno profile schema validates instructions, model, tools, MCPs and memory and rejects inline secrets", () => {
  const profile = normalizeAgnoProfileConfig(VALID_PROFILE);
  assert.equal(profile.name, "Agno Support");
  assert.equal(profile.model.model, "gpt-4.1-mini");
  assert.equal(profile.tools.length, 2);
  assert.equal(profile.mcpServers[0]?.transport, "streamable_http");
  assert.equal(profile.memory?.backend, "postgres");
  assert.match(agnoProfileDigest(profile), /^[a-f0-9]{64}$/);
  assert.throws(() => normalizeAgnoProfileConfig({ ...VALID_PROFILE, apiKey: "sk-secret" }), /unknown Agno profile field|credential/i);
  assert.throws(() => normalizeAgnoProfileConfig({ ...VALID_PROFILE, tools: [{ name: "bad", type: "http", endpoint: "https://user:pass@tools.example.test/x" }] }), /endpoint|credential/i);
  assert.throws(() => normalizeAgnoProfileConfig({ ...VALID_PROFILE, instructions: "Use sk-secretvalue1234567890abcdef" }), /inline credentials/i);
  assert.throws(() => normalizeAgnoProfileConfig({ ...VALID_PROFILE, instructions: "" }), /instructions are required/);
  assert.throws(() => normalizeAgnoProfileConfig({ ...VALID_PROFILE, model: { provider: "openai" } }), /model.model is required/);
  assert.throws(() => normalizeAgnoProfileConfig({ ...VALID_PROFILE, mcpServers: [{ name: "x", transport: "ftp" }] }), /transport is invalid/);
  assert.ok(new AgnoProfileError("x") instanceof Error);
});

test("Agno AgentOS installer creates/updates connected agents via /components or /agents and health reports version", async () => {
  const requests: Array<{ method: string; url: string; body: any; auth?: string }> = [];
  let componentMode = false;
  const agents = new Map<string, Record<string, unknown>>();
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : undefined;
    requests.push({ method: req.method ?? "GET", url: req.url ?? "", body, auth: req.headers.authorization });
    res.setHeader("content-type", "application/json");
    if (req.url === "/agents" && req.method === "GET") {
      res.end(JSON.stringify({ version: "3.0.4", agents: [...agents.values()] }));
      return;
    }
    if (req.url === "/components" && req.method === "POST") {
      if (!componentMode) { res.statusCode = 404; res.end(JSON.stringify({ detail: "not found" })); return; }
      agents.set(body.id, { id: body.id, name: body.name, config: body.config });
      res.statusCode = 201;
      res.end(JSON.stringify({ id: body.id, name: body.name }));
      return;
    }
    if (req.url === "/agents" && req.method === "POST") {
      const id = body.id ?? "agent-generated";
      agents.set(id, { id, name: body.name, config: body });
      res.statusCode = 201;
      res.end(JSON.stringify({ id, name: body.name }));
      return;
    }
    if (req.method === "PUT" && req.url?.startsWith("/agents/")) {
      const id = decodeURIComponent(req.url.slice("/agents/".length));
      agents.set(id, { ...(agents.get(id) ?? {}), name: body.name, config: body });
      res.end(JSON.stringify({ id, deployment_id: `dep-${id}`, config: body }));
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
    assert.equal(health.version, "3.0.4");
    assert.equal(health.agentCount, 0);

    // Fallback to /agents when /components is unavailable.
    const first = await installer.deploy(VALID_PROFILE);
    assert.equal(first.created, true);
    assert.equal(first.protocol, "agents");
    assert.equal(first.agentId, "agno-support");
    assert.equal(requests.every((request) => request.auth === "Bearer test-key"), true);
    const deployBody = requests.find((request) => request.url === "/agents" && request.method === "POST")?.body;
    assert.deepEqual(deployBody.tools, VALID_PROFILE.tools);
    assert.deepEqual(deployBody.mcp_servers, VALID_PROFILE.mcpServers);
    assert.equal(deployBody.model.model, "gpt-4.1-mini");

    // Existing agent updates in place and returns deployment id.
    const second = await installer.deploy({ ...VALID_PROFILE, instructions: "Updated instructions." });
    assert.equal(second.created, false);
    assert.equal(second.deploymentId, "dep-agno-support");
    const putBody = requests.find((request) => request.method === "PUT")?.body;
    assert.equal(putBody.instructions, "Updated instructions.");

    // Prefer /components when supported.
    componentMode = true;
    const thirdInstaller = new AgnoAgentOSInstaller({ baseUrl: `http://127.0.0.1:${port}` });
    const third = await thirdInstaller.deploy({ ...VALID_PROFILE, name: "Agno Billing", instructions: "Bill using policy." });
    assert.equal(third.protocol, "components");
    assert.equal(third.created, true);
    assert.equal(third.agentId, "agno-billing");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("Agno OTLP trial env contains the signed per-trial bearer token and endpoint", () => {
  const env = agnoTrialOtlpEnv({ endpoint: "http://localhost:4180/api/otlp/v1/traces", token: "evals_otlp_v1.payload.sig" });
  assert.equal(env.OTEL_EXPORTER_OTLP_ENDPOINT, "http://localhost:4180/api/otlp/v1/traces");
  assert.equal(env.OTEL_EXPORTER_OTLP_HEADERS, "Authorization=Bearer evals_otlp_v1.payload.sig");
  assert.equal(env.OTEL_EXPORTER_OTLP_PROTOCOL, "http/json");
  assert.equal(env.OTEL_SERVICE_NAME, "agno-agentos");
});

test("managed profile API validates Agno profile schema when runtimeKind is agno", async () => {
  const { as, createTestApp, session } = await import("./helpers.js");
  const { app } = await createTestApp();
  const { workspaceId } = await session(app, "agno-owner@example.com");
  const headers = as("agno-owner@example.com");
  const base = `/api/workspaces/${workspaceId}`;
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
