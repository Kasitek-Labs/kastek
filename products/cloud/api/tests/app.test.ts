import assert from "node:assert/strict";
import { createSign, generateKeyPairSync } from "node:crypto";
import { test } from "node:test";
import type { CloudHost, CloudWorkspace } from "@kasitek-labs/contracts";
import { buildCloudApp } from "../src/app.js";
import { loadCloudConfig } from "../src/config.js";
import { MemoryCloudStore } from "../src/store/memory.js";
import type { FetchLike } from "../src/hosts/verify.js";
import {
  TEST_CLIENT_ID,
  TEST_CLIENT_SECRET,
  TEST_ISSUER,
  TEST_SESSION_SECRET,
  sessionHeaders,
  testConfig as baseTestConfig,
} from "./helpers.js";

const secretKey = "a".repeat(64);

function testConfig(overrides: Record<string, string> = {}) {
  return baseTestConfig(overrides, secretKey);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function capabilities(overrides: Record<string, unknown> = {}) {
  return {
    tenantId: "tenant-1",
    principalId: "principal-1",
    role: "admin",
    serverVersion: "0.4.0",
    apiVersion: "1.0",
    resourceKinds: ["agents", "memory"],
    defaultScope: { tenantId: "tenant-1" },
    ...overrides,
  };
}

test("cloud API exposes health and creates a default workspace for a KasiTek Ory account", async () => {
  const app = await buildCloudApp({ config: testConfig(), store: new MemoryCloudStore() });
  try {
    const health = await app.inject({ method: "GET", url: "/health" });
    assert.equal(health.statusCode, 200);
    assert.deepEqual(health.json(), { status: "ok" });

    const authConfig = await app.inject({ method: "GET", url: "/api/auth/config" });
    assert.equal(authConfig.statusCode, 200);
    assert.deepEqual(authConfig.json(), {
      mode: "ory",
      loginUrl: "/api/auth/login",
      logoutUrl: "/api/auth/logout",
    });

    const session = await app.inject({
      method: "GET",
      url: "/api/v1/session",
      headers: sessionHeaders("owner@example.com", "Owner"),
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
      headers: sessionHeaders("owner@example.com", "Owner"),
    });
    assert.equal((replay.json() as { workspaces: CloudWorkspace[] }).workspaces.length, 1);
  } finally {
    await app.close();
  }
});

test("cloud API creates workspaces and isolates them per account", async () => {
  const app = await buildCloudApp({ config: testConfig(), store: new MemoryCloudStore() });
  try {
    const ownerHeaders = sessionHeaders("owner@example.com");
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
      headers: sessionHeaders("other@example.com"),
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

test("cloud API tests, connects, reconnects and checks a proxied remote Agent Server", async () => {
  const calls: Array<{ url: string; authorization: string | null }> = [];
  let mode: "ok" | "down" | "unauthorized" | "wrong" | "timeout" = "ok";
  const fetchImpl: FetchLike = async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    calls.push({ url, authorization: headers.get("authorization") });
    if (url.endsWith("/v1/capabilities")) {
      if (mode === "down") return jsonResponse({ error: "down" }, 503);
      if (mode === "unauthorized") return jsonResponse({ error: "no" }, 401);
      if (mode === "wrong") return jsonResponse({ hello: "world" });
      if (mode === "timeout") throw new DOMException("timed out", "TimeoutError");
      return jsonResponse(capabilities());
    }
    if (url.endsWith("/v1/workspace/agents?limit=250")) {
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
    const headers = sessionHeaders("owner@example.com");
    const session = await app.inject({ method: "GET", url: "/api/v1/session", headers });
    const workspaceId = (session.json() as { workspaces: CloudWorkspace[] }).workspaces[0]!.id;

    // Test-before-save endpoint does not create a host.
    const tested = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/test`,
      headers,
      payload: {
        endpointUrl: "https://agents.example.com/",
        routingMode: "proxy",
        credential: "secret-token",
      },
    });
    assert.equal(tested.statusCode, 200);
    assert.equal((tested.json() as { verification: { ok: boolean; category: string } }).verification.ok, true);
    assert.equal((tested.json() as { verification: { category: string } }).verification.category, "ok");
    const beforeConnect = await app.inject({ method: "GET", url: `/api/v1/workspaces/${workspaceId}/hosts`, headers });
    assert.equal((beforeConnect.json() as { hosts: unknown[] }).hosts.length, 0);

    const connected = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/external`,
      headers,
      payload: {
        name: "Self-hosted",
        endpointUrl: "https://agents.example.com/",
        routingMode: "proxy",
        credential: "secret-token",
      },
    });
    assert.equal(connected.statusCode, 201);
    const body = connected.json() as { host: CloudHost; verification: { ok: boolean } };
    assert.equal(body.verification.ok, true);
    assert.equal(body.host.kind, "external");
    assert.equal(body.host.routingMode, "proxy");
    assert.equal(body.host.endpointUrl, "https://agents.example.com");
    assert.equal(body.host.status, "connected");
    assert.equal(body.host.version, "0.4.0");
    assert.deepEqual(body.host.capabilities, ["agents", "memory"]);
    assert.deepEqual(body.host.serverIdentity, {
      tenantId: "tenant-1",
      principalId: "principal-1",
      role: "admin",
      serverVersion: "0.4.0",
    });
    assert.equal(body.host.lastCheck?.category, "ok");
    assert.equal(body.host.hasCredential, true);
    const firstCall = calls.find((call) => call.url.endsWith("/v1/capabilities"));
    assert.equal(firstCall?.url, "https://agents.example.com/v1/capabilities");
    assert.equal(firstCall?.authorization, "Bearer secret-token");

    // Reconnecting the same endpoint for the same owner is idempotent.
    const reconnect = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/external`,
      headers,
      payload: {
        name: "Self-hosted",
        endpointUrl: "https://agents.example.com",
        routingMode: "proxy",
        credential: "secret-token",
      },
    });
    assert.equal(reconnect.statusCode, 200);
    assert.equal((reconnect.json() as { host: CloudHost }).host.id, body.host.id);

    const agents = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/hosts/${body.host.id}/agents`,
      headers,
    });
    assert.equal(agents.statusCode, 200);
    assert.deepEqual((agents.json() as { agents: unknown[] }).agents, [
      { id: "agent-1", name: "Support", state: "active", latestVersion: 3 },
    ]);

    // Failure categories are classified and redacted.
    mode = "down";
    const down = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/${body.host.id}/check`,
      headers,
    });
    assert.equal(down.statusCode, 200);
    assert.equal((down.json() as { host: CloudHost }).host.status, "unreachable");
    assert.equal((down.json() as { host: CloudHost }).host.lastCheck?.category, "unavailable");

    mode = "unauthorized";
    const unauthorized = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/test`,
      headers,
      payload: { endpointUrl: "https://agents.example.com", routingMode: "proxy" },
    });
    assert.equal(
      (unauthorized.json() as { verification: { category: string; ok: boolean } }).verification.category,
      "unauthorized",
    );

    mode = "wrong";
    const wrong = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/test`,
      headers,
      payload: { endpointUrl: "https://agents.example.com", routingMode: "proxy" },
    });
    assert.equal((wrong.json() as { verification: { category: string } }).verification.category, "wrong_service");

    mode = "timeout";
    const timeout = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/test`,
      headers,
      payload: { endpointUrl: "https://agents.example.com", routingMode: "proxy" },
    });
    assert.equal((timeout.json() as { verification: { category: string } }).verification.category, "timeout");

    // Proxy routing refuses loopback, private and plain-HTTP remote endpoints.
    for (const endpointUrl of [
      "http://127.0.0.1:4300",
      "http://localhost:4300",
      "http://agents.example.com",
      "https://192.168.1.10",
      "https://10.0.0.4",
    ]) {
      const rejected = await app.inject({
        method: "POST",
        url: `/api/v1/workspaces/${workspaceId}/hosts/test`,
        headers,
        payload: { endpointUrl, routingMode: "proxy" },
      });
      assert.equal(
        (rejected.json() as { verification: { category: string; ok: boolean } }).verification.category,
        "invalid_config",
        endpointUrl,
      );
      assert.equal((rejected.json() as { verification: { ok: boolean } }).verification.ok, false);
    }

    const invalidUrl = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/external`,
      headers,
      payload: { name: "Bad", endpointUrl: "ftp://agents.example.com", routingMode: "proxy" },
    });
    assert.equal(invalidUrl.statusCode, 400);
  } finally {
    await app.close();
  }
});

test("direct connections are browser-tested, never proxied or contacted by the backend, and isolated per owner and device", async () => {
  const backendCalls: string[] = [];
  const fetchImpl: FetchLike = async (input) => {
    backendCalls.push(String(input));
    return jsonResponse({ error: "unexpected backend outbound call" }, 500);
  };
  const app = await buildCloudApp({ config: testConfig(), store: new MemoryCloudStore(), fetchImpl });
  try {
    const owner = sessionHeaders("owner@example.com");
    const other = sessionHeaders("other@example.com");
    const session = await app.inject({ method: "GET", url: "/api/v1/session", headers: owner });
    const workspaceId = (session.json() as { workspaces: CloudWorkspace[] }).workspaces[0]!.id;

    const clientVerification = {
      ok: true,
      category: "ok",
      version: "0.4.0",
      capabilities: ["agents", "memory"],
      serverIdentity: { tenantId: "local", principalId: "owner", role: "admin", serverVersion: "0.4.0" },
    };

    // Saving a direct connection requires a successful browser test.
    const untested = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/external`,
      headers: { ...owner, "x-cloud-device-id": "laptop-1" },
      payload: { name: "Local", endpointUrl: "http://127.0.0.1:4310", routingMode: "direct" },
    });
    assert.equal(untested.statusCode, 422);
    assert.equal((untested.json() as { error: { code: string } }).error.code, "HOST_VERIFICATION_REQUIRED");

    // The test endpoint for direct connections never calls the backend.
    const directTest = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/test`,
      headers: owner,
      payload: {
        endpointUrl: "http://127.0.0.1:4310",
        routingMode: "direct",
        credential: "should-not-be-used",
        clientVerification,
      },
    });
    assert.equal(directTest.statusCode, 200);
    assert.equal((directTest.json() as { verification: { ok: boolean } }).verification.ok, true);
    assert.equal(backendCalls.length, 0);

    const connected = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/external`,
      headers: { ...owner, "x-cloud-device-id": "laptop-1" },
      payload: {
        name: "Local",
        endpointUrl: "http://localhost:4310",
        routingMode: "direct",
        credential: "should-not-be-stored",
        clientVerification,
      },
    });
    assert.equal(connected.statusCode, 201);
    const host = (connected.json() as { host: CloudHost }).host;
    assert.equal(host.routingMode, "direct");
    assert.equal(host.deviceId, "laptop-1");
    assert.equal(host.hasCredential, false);
    assert.equal(host.status, "connected");
    assert.equal(host.serverIdentity?.tenantId, "local");
    assert.equal(backendCalls.length, 0);

    // Direct hosts are visible to their owner on their device only.
    const sameDevice = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/hosts`,
      headers: { ...owner, "x-cloud-device-id": "laptop-1" },
    });
    assert.equal((sameDevice.json() as { hosts: CloudHost[] }).hosts.length, 1);
    const otherDevice = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/hosts`,
      headers: { ...owner, "x-cloud-device-id": "phone-1" },
    });
    assert.equal((otherDevice.json() as { hosts: CloudHost[] }).hosts.length, 0);
    const hiddenFromOther = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/hosts/${host.id}`,
      headers: { ...other, "x-cloud-device-id": "laptop-1" },
    });
    assert.equal(hiddenFromOther.statusCode, 404);

    // Direct hosts cannot be proxied, listed via the backend, or checked outbound.
    const proxied = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/hosts/${host.id}/server/v1/workspace/agents`,
      headers: { ...owner, "x-cloud-device-id": "laptop-1" },
    });
    assert.equal(proxied.statusCode, 409);
    assert.equal((proxied.json() as { error: { code: string } }).error.code, "HOST_DIRECT_ONLY");

    const listedAgents = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/hosts/${host.id}/agents`,
      headers: { ...owner, "x-cloud-device-id": "laptop-1" },
    });
    assert.equal(listedAgents.statusCode, 409);

    const checked = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/${host.id}/check`,
      headers: { ...owner, "x-cloud-device-id": "laptop-1" },
      payload: {
        clientVerification: { ok: false, category: "unavailable", message: "server stopped" },
      },
    });
    assert.equal(checked.statusCode, 200);
    assert.equal((checked.json() as { host: CloudHost }).host.status, "unreachable");
    assert.equal((checked.json() as { host: CloudHost }).host.lastCheck?.category, "unavailable");
    assert.equal(backendCalls.length, 0);

    // Selection is persisted per account/workspace/device.
    const select = await app.inject({
      method: "PUT",
      url: `/api/v1/workspaces/${workspaceId}/connections/selection`,
      headers: { ...owner, "x-cloud-device-id": "laptop-1" },
      payload: { hostId: host.id },
    });
    assert.equal(select.statusCode, 200);
    const selection = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/connections/selection`,
      headers: { ...owner, "x-cloud-device-id": "laptop-1" },
    });
    assert.equal((selection.json() as { hostId: string | null }).hostId, host.id);
    const otherSelection = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/connections/selection`,
      headers: { ...owner, "x-cloud-device-id": "phone-1" },
    });
    assert.equal((otherSelection.json() as { hostId: string | null }).hostId, null);

    // Plain HTTP is rejected for non-loopback endpoints even in direct mode.
    const remoteHttp = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/external`,
      headers: owner,
      payload: {
        name: "Remote HTTP",
        endpointUrl: "http://agents.example.com",
        routingMode: "direct",
        clientVerification,
      },
    });
    assert.equal(remoteHttp.statusCode, 400);

    // Deletion removes the stored selection.
    const deleted = await app.inject({
      method: "DELETE",
      url: `/api/v1/workspaces/${workspaceId}/hosts/${host.id}`,
      headers: { ...owner, "x-cloud-device-id": "laptop-1" },
    });
    assert.equal(deleted.statusCode, 200);
    const selectionAfterDelete = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/connections/selection`,
      headers: { ...owner, "x-cloud-device-id": "laptop-1" },
    });
    assert.equal((selectionAfterDelete.json() as { hostId: string | null }).hostId, null);
    assert.equal(backendCalls.length, 0);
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
    if (url.endsWith("/v1/capabilities")) return jsonResponse(capabilities());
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
    const headers = sessionHeaders("owner@example.com");
    const session = await app.inject({ method: "GET", url: "/api/v1/session", headers });
    const workspaceId = (session.json() as { workspaces: CloudWorkspace[] }).workspaces[0]!.id;
    const connected = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/external`,
      headers,
      payload: {
        name: "External",
        endpointUrl: "https://agents.example.com",
        routingMode: "proxy",
        credential: "agent-secret",
      },
    });
    assert.equal(connected.statusCode, 201);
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

    // Another account cannot use the host or its proxy.
    const other = sessionHeaders("other@example.com");
    const otherAgents = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/hosts/${hostId}/server/v1/workspace/agents?limit=200`,
      headers: other,
    });
    assert.equal(otherAgents.statusCode, 404);
  } finally {
    await app.close();
  }
});

test("Ory login rejects identity headers, rejects failed closed config and runs the PKCE callback", async () => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = publicKey.export({ format: "jwk" }) as Record<string, unknown>;
  const issuer = "https://auth.example.test";
  const clientId = "cloud-client";
  const clientSecret = "cloud-client-secret";
  let expectedNonce = "";
  let tokenRequest: URLSearchParams | null = null;
  let tokenAuthorization: string | null = null;

  const fetchImpl: FetchLike = async (input, init) => {
    const url = String(input);
    if (url === `${issuer}/.well-known/openid-configuration`) {
      return jsonResponse({
        issuer,
        authorization_endpoint: `${issuer}/oauth2/auth`,
        token_endpoint: `${issuer}/oauth2/token`,
        jwks_uri: `${issuer}/.well-known/jwks.json`,
      });
    }
    if (url === `${issuer}/.well-known/jwks.json`) {
      return jsonResponse({ keys: [{ ...jwk, kid: "test-key", alg: "RS256", use: "sig" }] });
    }
    if (url === `${issuer}/oauth2/token`) {
      tokenAuthorization = new Headers(init?.headers).get("authorization");
      tokenRequest = new URLSearchParams(String(init?.body ?? ""));
      if (tokenRequest.get("client_id") !== clientId || tokenRequest.get("client_secret") !== clientSecret) {
        return jsonResponse({ error: "invalid_client" }, 401);
      }
      const now = Math.floor(Date.now() / 1000);
      const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT", kid: "test-key" })).toString("base64url");
      const payload = Buffer.from(
        JSON.stringify({
          iss: issuer,
          aud: clientId,
          sub: "ory-user-1",
          email: "person@example.com",
          name: "Ory Person",
          nonce: expectedNonce,
          iat: now,
          exp: now + 300,
        }),
      ).toString("base64url");
      const signature = createSign("RSA-SHA256").update(`${header}.${payload}`).sign(privateKey).toString("base64url");
      return jsonResponse({ id_token: `${header}.${payload}.${signature}`, token_type: "Bearer" });
    }
    return jsonResponse({ error: "not found" }, 404);
  };

  const config = testConfig({
    CLOUD_ORY_ISSUER: issuer,
    CLOUD_ORY_CLIENT_ID: clientId,
    CLOUD_ORY_CLIENT_SECRET: clientSecret,
    CLOUD_ORY_REDIRECT_URI: "http://localhost:4160/api/auth/callback",
    CLOUD_FRONTEND_URL: "http://localhost:4170",
    CLOUD_SESSION_SECRET: "s".repeat(48),
  });
  const app = await buildCloudApp({ config, store: new MemoryCloudStore(), fetchImpl });
  try {
    // Spoofed identity headers are rejected even when a valid session cookie is present.
    const spoofed = await app.inject({
      method: "GET",
      url: "/api/v1/session",
      headers: { ...sessionHeaders("owner@example.com"), "x-cloud-account-email": "owner@example.com" },
    });
    assert.equal(spoofed.statusCode, 403);
    assert.equal((spoofed.json() as { error: { code: string } }).error.code, "IMPERSONATION_NOT_ALLOWED");

    const anonymous = await app.inject({ method: "GET", url: "/api/v1/session" });
    assert.equal(anonymous.statusCode, 401);

    const login = await app.inject({
      method: "GET",
      url: "/api/auth/login?returnTo=%2Fhosts",
    });
    assert.equal(login.statusCode, 302);
    const authorize = new URL(login.headers.location as string);
    assert.equal(authorize.origin + authorize.pathname, `${issuer}/oauth2/auth`);
    assert.equal(authorize.searchParams.get("client_id"), clientId);
    assert.equal(authorize.searchParams.get("code_challenge_method"), "S256");
    assert.equal(authorize.searchParams.get("response_type"), "code");
    const state = authorize.searchParams.get("state")!;
    expectedNonce = authorize.searchParams.get("nonce")!;
    const oidcCookie = String(login.headers["set-cookie"]).split(";")[0]!;
    assert.match(oidcCookie, /^kasitek_cloud_oidc=/);

    // A forged state is rejected.
    const badCallback = await app.inject({
      method: "GET",
      url: "/api/auth/callback?code=code-1&state=wrong",
      headers: { cookie: oidcCookie },
    });
    assert.equal(badCallback.statusCode, 401);

    const callback = await app.inject({
      method: "GET",
      url: `/api/auth/callback?code=code-1&state=${encodeURIComponent(state)}`,
      headers: { cookie: oidcCookie },
    });
    assert.equal(callback.statusCode, 302);
    assert.equal(callback.headers.location, "http://localhost:4170/hosts");
    assert.equal(tokenAuthorization, null);
    assert.equal(tokenRequest?.get("client_id"), clientId);
    assert.equal(tokenRequest?.get("client_secret"), clientSecret);
    assert.equal(tokenRequest?.get("grant_type"), "authorization_code");
    assert.equal(tokenRequest?.get("code"), "code-1");
    assert.ok(tokenRequest?.get("code_verifier"));
    const sessionCookie = String(callback.headers["set-cookie"])
      .split(",")
      .map((part) => part.trim())
      .find((part) => part.startsWith("kasitek_cloud_session="))!
      .split(";")[0]!;

    const session = await app.inject({
      method: "GET",
      url: "/api/v1/session",
      headers: { cookie: sessionCookie },
    });
    assert.equal(session.statusCode, 200);
    assert.equal((session.json() as { account: { email: string } }).account.email, "person@example.com");

    // Mutations require the configured frontend origin.
    const noOrigin = await app.inject({
      method: "POST",
      url: "/api/v1/workspaces",
      headers: { cookie: sessionCookie },
      payload: { name: "No origin" },
    });
    assert.equal(noOrigin.statusCode, 403);
    const withOrigin = await app.inject({
      method: "POST",
      url: "/api/v1/workspaces",
      headers: { cookie: sessionCookie, origin: "http://localhost:4170" },
      payload: { name: "Ory Workspace" },
    });
    assert.equal(withOrigin.statusCode, 201);

    const logout = await app.inject({
      method: "POST",
      url: "/api/auth/logout",
      headers: { cookie: sessionCookie, origin: "http://localhost:4170" },
    });
    assert.equal(logout.statusCode, 200);
    assert.match(String(logout.headers["set-cookie"]), /kasitek_cloud_session=;.*Max-Age=0/);

    const productionConfig = loadCloudConfig({
      NODE_ENV: "production",
      CLOUD_STORE: "postgres",
      CLOUD_DATABASE_URL: "postgres://localhost/cloud",
      CLOUD_ORY_ISSUER: issuer,
      CLOUD_ORY_CLIENT_ID: clientId,
      CLOUD_ORY_CLIENT_SECRET: clientSecret,
      CLOUD_ORY_REDIRECT_URI: "https://cloud.example.com/api/auth/callback",
      CLOUD_FRONTEND_URL: "https://cloud.example.com",
      CLOUD_SESSION_SECRET: "s".repeat(48),
    });
    assert.equal(productionConfig.ory.clientId, clientId);

    const requiredEnvironment = {
      NODE_ENV: "development",
      CLOUD_STORE: "memory",
      CLOUD_SECRET_KEY: secretKey,
      CLOUD_ORY_ISSUER: TEST_ISSUER,
      CLOUD_ORY_CLIENT_ID: TEST_CLIENT_ID,
      CLOUD_ORY_CLIENT_SECRET: TEST_CLIENT_SECRET,
      CLOUD_ORY_REDIRECT_URI: "http://localhost:4160/api/auth/callback",
      CLOUD_SESSION_SECRET: TEST_SESSION_SECRET,
    };
    for (const key of [
      "CLOUD_ORY_ISSUER",
      "CLOUD_ORY_CLIENT_ID",
      "CLOUD_ORY_CLIENT_SECRET",
      "CLOUD_ORY_REDIRECT_URI",
    ]) {
      assert.throws(
        () => loadCloudConfig({ ...requiredEnvironment, [key]: "" }),
        /Shared KasiTek Ory login is required/,
      );
    }
    assert.throws(
      () => loadCloudConfig({ ...requiredEnvironment, CLOUD_SESSION_SECRET: "too-short" }),
      /CLOUD_SESSION_SECRET/,
    );
    assert.throws(
      () =>
        loadCloudConfig({
          NODE_ENV: "development",
          CLOUD_STORE: "memory",
          CLOUD_SECRET_KEY: secretKey,
          CLOUD_AUTH_MODE: "development",
        }),
      /Shared KasiTek Ory login is required/,
    );
    assert.equal(
      loadCloudConfig({ ...requiredEnvironment, CLOUD_AUTH_MODE: "development" }).ory.clientId,
      TEST_CLIENT_ID,
    );
  } finally {
    await app.close();
  }
});

test("cloud API records managed deployment requests and exposes usage and entitlement surfaces", async () => {
  const app = await buildCloudApp({ config: testConfig(), store: new MemoryCloudStore() });
  try {
    const headers = sessionHeaders("owner@example.com");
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
