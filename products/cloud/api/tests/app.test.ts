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

test("legacy static Agent Server credentials are rejected and no unpaired host is created", async () => {
  const calls: string[] = [];
  const fetchImpl: FetchLike = async (input) => {
    calls.push(String(input));
    return jsonResponse({ hello: "unexpected" });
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

    const tested = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/test`,
      headers,
      payload: { endpointUrl: "https://agents.example.com/", routingMode: "proxy", credential: "secret-token" },
    });
    assert.equal(tested.statusCode, 410);
    assert.equal((tested.json() as { error: { code: string } }).error.code, "PAIRING_REQUIRED");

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
    assert.equal(connected.statusCode, 410);
    assert.equal((connected.json() as { error: { code: string } }).error.code, "PAIRING_REQUIRED");

    const direct = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/external`,
      headers,
      payload: {
        name: "Local",
        endpointUrl: "http://127.0.0.1:4310",
        routingMode: "direct",
        credential: "static-key",
        clientVerification: { ok: true, category: "ok", serverIdentity: { tenantId: "spoof", principalId: "spoof", role: "admin" } },
      },
    });
    assert.equal(direct.statusCode, 410);

    const beforeConnect = await app.inject({ method: "GET", url: `/api/v1/workspaces/${workspaceId}/hosts`, headers });
    assert.equal((beforeConnect.json() as { hosts: unknown[] }).hosts.length, 0);
    assert.equal(calls.length, 0);
  } finally {
    await app.close();
  }
});

test("legacy host links require re-pairing and cannot be proxied with removed credentials", async () => {
  const store = new MemoryCloudStore();
  const app = await buildCloudApp({ config: testConfig(), store });
  try {
    const headers = sessionHeaders("owner@example.com");
    const session = await app.inject({ method: "GET", url: "/api/v1/session", headers });
    const workspaceId = (session.json() as { workspaces: CloudWorkspace[] }).workspaces[0]!.id;
    const legacy = await store.createHost({
      workspaceId,
      name: "Legacy",
      kind: "external",
      endpointUrl: "https://agents.example.com",
      routingMode: "proxy",
      deviceId: null,
      ownerAccountId: null,
      credentialCiphertext: null,
      status: "disabled",
      version: null,
      capabilities: [],
      serverIdentity: null,
      lastCheck: null,
      lastCheckedAt: null,
      pairingStatus: "unpaired",
    });
    const check = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/${legacy.id}/check`,
      headers,
    });
    assert.equal(check.statusCode, 409);
    assert.equal((check.json() as { error: { code: string } }).error.code, "HOST_REPAIR_REQUIRED");
    const proxy = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/hosts/${legacy.id}/server/v1/workspace/agents`,
      headers,
    });
    assert.equal(proxy.statusCode, 409);
    assert.equal((proxy.json() as { error: { code: string } }).error.code, "HOST_REPAIR_REQUIRED");
    const patch = await app.inject({
      method: "PATCH",
      url: `/api/v1/workspaces/${workspaceId}/hosts/${legacy.id}`,
      headers,
      payload: { credential: "new-static-secret" },
    });
    assert.equal(patch.statusCode, 410);
    assert.equal((patch.json() as { error: { code: string } }).error.code, "PAIRING_REQUIRED");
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
      headers: { host: "localhost:4160" },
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
      CLOUD_TOKEN_SIGNING_KEY: JSON.stringify(
        generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({ format: "jwk" }),
      ),
    });
    assert.equal(productionConfig.ory.clientId, clientId);
    assert.throws(
      () =>
        loadCloudConfig({
          NODE_ENV: "production",
          CLOUD_STORE: "postgres",
          CLOUD_DATABASE_URL: "postgres://localhost/cloud",
          CLOUD_ORY_ISSUER: issuer,
          CLOUD_ORY_CLIENT_ID: clientId,
          CLOUD_ORY_CLIENT_SECRET: clientSecret,
          CLOUD_ORY_REDIRECT_URI: "https://cloud.example.com/api/auth/callback",
          CLOUD_FRONTEND_URL: "https://cloud.example.com",
          CLOUD_SESSION_SECRET: "s".repeat(48),
        }),
      /CLOUD_TOKEN_SIGNING_KEY/,
    );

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
