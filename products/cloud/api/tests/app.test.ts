import assert from "node:assert/strict";
import { test } from "node:test";
import type { CloudHost, CloudWorkspace } from "@kasitek-labs/contracts";
import { buildCloudApp } from "../src/app.js";
import { loadCloudConfig } from "../src/config.js";
import { MemoryCloudStore } from "../src/store/memory.js";
import type { FetchLike } from "../src/hosts/verify.js";

const secretKey = "a".repeat(64);

function testConfig() {
  return loadCloudConfig({
    NODE_ENV: "test",
    CLOUD_STORE: "memory",
    CLOUD_SECRET_KEY: secretKey,
  });
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

test("cloud API exposes health and creates a default workspace for a development account", async () => {
  const app = await buildCloudApp({ config: testConfig(), store: new MemoryCloudStore() });
  try {
    const health = await app.inject({ method: "GET", url: "/health" });
    assert.equal(health.statusCode, 200);
    assert.deepEqual(health.json(), { status: "ok" });

    const session = await app.inject({
      method: "GET",
      url: "/api/v1/session",
      headers: { "x-cloud-account-email": "owner@example.com", "x-cloud-account-name": "Owner" },
    });
    assert.equal(session.statusCode, 200);
    const payload = session.json() as { account: { email: string; displayName: string }; workspaces: CloudWorkspace[] };
    assert.equal(payload.account.email, "owner@example.com");
    assert.equal(payload.account.displayName, "Owner");
    assert.equal(payload.workspaces.length, 1);
    assert.equal(payload.workspaces[0]?.role, "owner");

    const replay = await app.inject({
      method: "GET",
      url: "/api/v1/session",
      headers: { "x-cloud-account-email": "owner@example.com" },
    });
    assert.equal((replay.json() as { workspaces: CloudWorkspace[] }).workspaces.length, 1);
  } finally {
    await app.close();
  }
});

test("cloud API creates workspaces and isolates them per account", async () => {
  const app = await buildCloudApp({ config: testConfig(), store: new MemoryCloudStore() });
  try {
    const ownerHeaders = { "x-cloud-account-email": "owner@example.com" };
    const created = await app.inject({
      method: "POST",
      url: "/api/v1/workspaces",
      headers: ownerHeaders,
      payload: { name: "Acme Support" },
    });
    assert.equal(created.statusCode, 201);
    const workspace = (created.json() as { workspace: CloudWorkspace }).workspace;
    assert.equal(workspace.role, "owner");
    assert.match(workspace.slug, /^acme-support-/);

    const other = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspace.id}/hosts`,
      headers: { "x-cloud-account-email": "other@example.com" },
    });
    assert.equal(other.statusCode, 404);

    const invalid = await app.inject({
      method: "POST",
      url: "/api/v1/workspaces",
      headers: ownerHeaders,
      payload: { name: "" },
    });
    assert.equal(invalid.statusCode, 400);
    assert.equal((invalid.json() as { error: { code: string } }).error.code, "INVALID_INPUT");
  } finally {
    await app.close();
  }
});

test("cloud API connects an external Agent Server, checks health and proxies agents", async () => {
  const calls: Array<{ url: string; authorization: string | null }> = [];
  let healthy = true;
  const fetchImpl: FetchLike = async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    calls.push({ url, authorization: headers.get("authorization") });
    if (url.endsWith("/health")) {
      return healthy
        ? jsonResponse({ status: "ok", version: "0.2.0", capabilities: ["agents", "memory"] })
        : jsonResponse({ error: "down" }, 503);
    }
    if (url.endsWith("/v1/agents")) {
      return jsonResponse({ agents: [{ id: "agent-1", name: "Support", state: "active", latestVersion: 3 }] });
    }
    return jsonResponse({ error: "not found" }, 404);
  };
  const app = await buildCloudApp({
    config: testConfig(),
    store: new MemoryCloudStore(),
    fetchImpl,
  });
  try {
    const headers = { "x-cloud-account-email": "owner@example.com" };
    const session = await app.inject({ method: "GET", url: "/api/v1/session", headers });
    const workspaceId = (session.json() as { workspaces: CloudWorkspace[] }).workspaces[0]!.id;

    const connected = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/external`,
      headers,
      payload: {
        name: "Self-hosted",
        endpointUrl: "https://agents.example.com/",
        credential: "secret-token",
      },
    });
    assert.equal(connected.statusCode, 201);
    const body = connected.json() as { host: CloudHost; verification: { ok: boolean } };
    assert.equal(body.verification.ok, true);
    assert.equal(body.host.kind, "external");
    assert.equal(body.host.endpointUrl, "https://agents.example.com");
    assert.equal(body.host.status, "connected");
    assert.equal(body.host.version, "0.2.0");
    assert.deepEqual(body.host.capabilities, ["agents", "memory"]);
    assert.equal(body.host.hasCredential, true);
    assert.equal(calls[0]?.url, "https://agents.example.com/health");
    assert.equal(calls[0]?.authorization, "Bearer secret-token");

    const duplicate = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/external`,
      headers,
      payload: { name: "Self-hosted", endpointUrl: "https://agents.example.com" },
    });
    assert.equal(duplicate.statusCode, 409);

    const agents = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/hosts/${body.host.id}/agents`,
      headers,
    });
    assert.equal(agents.statusCode, 200);
    assert.deepEqual((agents.json() as { agents: unknown[] }).agents, [
      { id: "agent-1", name: "Support", state: "active", latestVersion: 3 },
    ]);
    assert.equal(calls.at(-1)?.authorization, "Bearer secret-token");

    healthy = false;
    const check = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/${body.host.id}/check`,
      headers,
    });
    assert.equal(check.statusCode, 200);
    assert.equal((check.json() as { host: CloudHost }).host.status, "unreachable");

    const invalidUrl = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/external`,
      headers,
      payload: { name: "Bad", endpointUrl: "ftp://agents.example.com" },
    });
    assert.equal(invalidUrl.statusCode, 400);
  } finally {
    await app.close();
  }
});

test("cloud API proxies host-scoped Agent Server API and stream routes with the stored credential", async () => {
  const proxied: Array<{ url: string; authorization: string | null; method: string }> = [];
  const fetchImpl: FetchLike = async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    proxied.push({ url, authorization: headers.get("authorization"), method: init?.method ?? "GET" });
    if (url === "https://agents.example.com/health") return jsonResponse({ status: "ok" });
    if (url.endsWith("/v1/workspace/agents?limit=200")) {
      return jsonResponse({ agents: [{ id: "agent-1", name: "Support" }] });
    }
    if (url.endsWith("/v1/runs/run-1/events/stream")) {
      return new Response("id: 1\nevent: text.delta\ndata: {}\n\n", {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    }
    return jsonResponse({ error: { code: "NOT_FOUND", message: "not found" } }, 404);
  };
  const app = await buildCloudApp({ config: testConfig(), store: new MemoryCloudStore(), fetchImpl });
  try {
    const headers = { "x-cloud-account-email": "owner@example.com" };
    const session = await app.inject({ method: "GET", url: "/api/v1/session", headers });
    const workspaceId = (session.json() as { workspaces: CloudWorkspace[] }).workspaces[0]!.id;
    const connected = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/external`,
      headers,
      payload: { name: "External", endpointUrl: "https://agents.example.com", credential: "agent-secret" },
    });
    const hostId = (connected.json() as { host: CloudHost }).host.id;

    const agents = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/hosts/${hostId}/server/v1/workspace/agents?limit=200`,
      headers,
    });
    assert.equal(agents.statusCode, 200);
    assert.deepEqual(agents.json(), { agents: [{ id: "agent-1", name: "Support" }] });
    assert.equal(proxied.at(-1)?.url, "https://agents.example.com/v1/workspace/agents?limit=200");
    assert.equal(proxied.at(-1)?.authorization, "Bearer agent-secret");

    const stream = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/hosts/${hostId}/server/ui/run-events/stream?runId=run-1`,
      headers,
    });
    assert.equal(stream.statusCode, 200);
    assert.match(stream.headers["content-type"] as string, /text\/event-stream/);
    assert.match(stream.body, /text\.delta/);
    assert.equal(proxied.at(-1)?.url, "https://agents.example.com/v1/runs/run-1/events/stream");

    const blocked = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/hosts/${hostId}/server/v1/%2e%2e%2fsecrets`,
      headers,
    });
    assert.equal(blocked.statusCode, 400);
  } finally {
    await app.close();
  }
});

test("cloud API records managed deployment requests and exposes usage and entitlement surfaces", async () => {
  const app = await buildCloudApp({ config: testConfig(), store: new MemoryCloudStore() });
  try {
    const headers = { "x-cloud-account-email": "owner@example.com" };
    const session = await app.inject({ method: "GET", url: "/api/v1/session", headers });
    const workspaceId = (session.json() as { workspaces: CloudWorkspace[] }).workspaces[0]!.id;

    const deployment = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/deployments`,
      headers,
      payload: { name: "Production", region: "af-south-1" },
    });
    assert.equal(deployment.statusCode, 201);
    const record = (deployment.json() as { deployment: { status: string; region: string } }).deployment;
    assert.equal(record.status, "provisioning");
    assert.equal(record.region, "af-south-1");

    const listed = await app.inject({ method: "GET", url: `/api/v1/workspaces/${workspaceId}/deployments`, headers });
    assert.equal((listed.json() as { deployments: unknown[] }).deployments.length, 1);

    const usage = await app.inject({ method: "GET", url: `/api/v1/workspaces/${workspaceId}/usage`, headers });
    assert.equal(usage.statusCode, 200);
    assert.deepEqual((usage.json() as { usage: { metrics: unknown[] } }).usage.metrics, []);

    const entitlements = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/entitlements`,
      headers,
    });
    assert.equal(entitlements.statusCode, 200);
    assert.equal((entitlements.json() as { entitlements: { configured: boolean } }).entitlements.configured, false);
  } finally {
    await app.close();
  }
});
