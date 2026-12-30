import test from "node:test";
import assert from "node:assert/strict";
import { as, createTestApp, session } from "./helpers.js";

test("connecting an agent server creates targets for its deployed agents", async () => {
  const fetchImpl: typeof fetch = async (input) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const json = (payload: unknown, status = 200) =>
      new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/json" } });
    if (url === "https://agents.example.test/health") return json({ ok: true });
    if (url === "https://agents.example.test/v1/auth/me") return json({ tenantId: "tenant-1", principalId: "principal-1", role: "admin" });
    if (url === "https://agents.example.test/v1/agents") {
      return json({ agents: [{ id: "agent-1", name: "Support Agent", model: "gpt-4o-mini", latest_version: 2, latest_version_id: "ver-2" }] });
    }
    if (url === "https://agents.example.test/v1/agents/agent-1") {
      return json({
        agent: { id: "agent-1", name: "Support Agent" },
        versions: [
          { id: "ver-2", version: 2 },
          { id: "ver-1", version: 1 },
        ],
        deployments: [
          { id: "dep-1", version_id: "ver-1", created_at: "2026-01-01T00:00:00.000Z" },
          { id: "dep-2", version_id: "ver-2", created_at: "2026-01-02T00:00:00.000Z" },
        ],
      });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };
  const { app } = await createTestApp({}, { fetchImpl, lookupImpl: async () => [{ address: "93.184.216.34", family: 4 }] });
  try {
    const { workspaceId } = await session(app, "targets@example.com");
    const headers = as("targets@example.com");
    const connected = await app.inject({
      method: "POST",
      url: `/api/workspaces/${workspaceId}/connections/agent-servers`,
      headers,
      payload: { baseUrl: "https://agents.example.test", apiKey: "agent-api-key", label: "Local Agent Server" },
    });
    assert.equal(connected.statusCode, 201, connected.body);
    const connectionId = connected.json().connection.id as string;

    const targets = await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/targets`, headers });
    assert.equal(targets.statusCode, 200, targets.body);
    const target = (targets.json().targets as Array<Record<string, any>>).find((entry) => entry.name === "Support Agent");
    assert.ok(target, "connected agent target is created");
    assert.equal(target.kind, "nexus");
    assert.equal(target.config.connectionId, connectionId);
    assert.equal(target.config.agentId, "agent-1");
    assert.equal(target.config.versionId, "ver-2");
    assert.equal(target.config.deploymentId, "dep-2");

    const synced = await app.inject({
      method: "POST",
      url: `/api/workspaces/${workspaceId}/connections/${connectionId}/sync-targets`,
      headers,
    });
    assert.equal(synced.statusCode, 200, synced.body);
    assert.equal(synced.json().created, 0);
  } finally {
    await app.close();
  }
});
