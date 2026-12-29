import test from "node:test";
import assert from "node:assert/strict";
import {
  clearAllDirectCredentials,
  createNexusTransport,
} from "../src/app/nexusTransport.ts";
import {
  normalizeEndpointInput,
  routingModeForEndpoint,
  validateEndpointForRouting,
  verifyDirectHost,
} from "../src/app/hostVerification.ts";
import {
  purgeLegacyDirectCredentials,
  createDpopKey,
  createDpopProof,
  clearAllPairedAccess,
} from "../src/app/nexusPairing.ts";
import { setNexusTransport, subscribeNexusTransport } from "../src/nexus-ui/api.ts";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const validCapabilities = {
  tenantId: "tenant-local",
  principalId: "principal-local",
  role: "user",
  resourceKinds: ["agents", "runs"],
  defaultScope: { projectId: "default" },
  serverVersion: "1.2.3",
  apiVersion: "1.0",
};

function directHost(id = "host-1") {
  return {
    id,
    workspaceId: "ws-1",
    name: "Local",
    kind: "external" as const,
    endpointUrl: "http://127.0.0.1:4300",
    routingMode: "direct" as const,
    deviceId: "device-1",
    status: "connected" as const,
    version: "1.2.3",
    capabilities: ["agents", "runs"],
    serverIdentity: null,
    lastCheck: null,
    lastCheckedAt: null,
    hasCredential: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    pairingId: "pair_1",
    pairingStatus: "active" as const,
    serverId: "srv_1",
    serverOrigin: "http://127.0.0.1:4300",
    permissionCeiling: ["agents:read"],
    cloudIssuer: "http://127.0.0.1:4160",
  };
}

function installFakeBrowserWindow() {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
  const scope = globalThis as typeof globalThis & {
    window?: { localStorage: typeof storage; sessionStorage: typeof storage; location: { origin: string } };
  };
  const previousWindow = scope.window;
  scope.window = {
    localStorage: storage,
    sessionStorage: storage,
    location: { origin: "http://127.0.0.1:3160" },
  };
  return {
    values,
    restore() {
      if (previousWindow === undefined) delete scope.window;
      else scope.window = previousWindow;
    },
  };
}

test("binding a new transport notifies subscribers so per-connection caches can be cleared", () => {
  let changes = 0;
  const unsubscribe = subscribeNexusTransport(() => {
    changes += 1;
  });
  const transport = createNexusTransport({
    workspaceId: "ws-1",
    hostId: "host-1",
    endpointUrl: "http://127.0.0.1:4300",
    routingMode: "direct",
  });
  setNexusTransport(transport);
  setNexusTransport(null);
  unsubscribe();
  setNexusTransport(transport);
  setNexusTransport(null);
  assert.equal(changes, 2);
});

test("direct transport targets the server origin with no static headers and omitted cookies", () => {
  const transport = createNexusTransport({
    workspaceId: "ws-1",
    hostId: "host-1",
    endpointUrl: "http://127.0.0.1:4300/",
    routingMode: "direct",
  });
  assert.equal(transport.apiUrl("/v1/auth/me"), "http://127.0.0.1:4300/v1/auth/me");
  assert.equal(transport.uiUrl("/ui/session"), "http://127.0.0.1:4300/ui/session");
  assert.deepEqual(transport.headers?.(), {});
  assert.equal(transport.credentials, "omit");
  assert.equal(typeof transport.fetchImpl, "function");
});

test("proxy transport targets the cloud host gateway with cookies and no shared credential", () => {
  const transport = createNexusTransport({
    workspaceId: "ws 1",
    hostId: "host/1",
    endpointUrl: "https://agents.example.com",
    routingMode: "proxy",
  });
  assert.equal(
    transport.apiUrl("/v1/auth/me"),
    "/api/v1/workspaces/ws%201/hosts/host%2F1/server/v1/auth/me",
  );
  assert.equal(
    transport.uiUrl("/ui/session"),
    "/api/v1/workspaces/ws%201/hosts/host%2F1/server/ui/session",
  );
  assert.equal(transport.headers, undefined);
  assert.equal(transport.credentials, "include");
});

test("legacy kasitek-cloud:direct-credentials storage is purged and never rewritten", () => {
  const browser = installFakeBrowserWindow();
  try {
    browser.values.set("kasitek-cloud:direct-credentials", JSON.stringify({ "ws-1:host-1": "raw-server-key" }));
    purgeLegacyDirectCredentials();
    assert.equal(browser.values.has("kasitek-cloud:direct-credentials"), false);

    browser.values.set("kasitek-cloud:direct-credentials", JSON.stringify({ "ws-1:host-1": "old-token" }));
    clearAllDirectCredentials();
    assert.equal(browser.values.has("kasitek-cloud:direct-credentials"), false);
    assert.equal(
      [...browser.values.values()].some((value) => value.includes("old-token") || value.includes("raw-server-key")),
      false,
    );
  } finally {
    browser.restore();
  }
});

test("browser DPoP keys are non-extractable and every proof includes method, URI, iat, jti and ath", async () => {
  const key = await createDpopKey();
  assert.equal(key.privateKey.extractable, false);
  assert.equal(key.publicJwk.d, undefined);
  assert.equal(key.publicJwk.kty, "EC");
  assert.equal(key.publicJwk.crv, "P-256");
  assert.ok(key.thumbprint.length > 20);

  const token = "short-lived-access-token";
  const proof = await createDpopProof(key, {
    method: "GET",
    url: "http://127.0.0.1:4300/v1/workspace/agents?limit=20#fragment",
    token,
  });
  const [headerPart, payloadPart, signaturePart] = proof.split(".");
  assert.ok(headerPart && payloadPart && signaturePart);
  const header = JSON.parse(Buffer.from(headerPart!, "base64url").toString("utf8"));
  const payload = JSON.parse(Buffer.from(payloadPart!, "base64url").toString("utf8"));
  assert.equal(header.typ, "dpop+jwt");
  assert.equal(header.alg, "ES256");
  assert.deepEqual(header.jwk, key.publicJwk);
  assert.equal(header.jwk.d, undefined);
  assert.equal(payload.htm, "GET");
  assert.equal(payload.htu, "http://127.0.0.1:4300/v1/workspace/agents");
  assert.ok(Math.abs(payload.iat - Math.floor(Date.now() / 1000)) <= 2);
  assert.ok(typeof payload.jti === "string" && payload.jti.length >= 8);
  assert.equal(
    payload.ath,
    (await import("node:crypto")).createHash("sha256").update(token).digest("base64url"),
  );
  const cryptoKey = await crypto.subtle.importKey(
    "jwk",
    { ...header.jwk, ext: true },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"],
  );
  const verified = await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    cryptoKey,
    Buffer.from(signaturePart!, "base64url"),
    new TextEncoder().encode(`${headerPart}.${payloadPart}`),
  );
  assert.equal(verified, true);
});

test("routing validation rejects loopback proxy, private proxy and remote plain HTTP", () => {
  assert.throws(() => validateEndpointForRouting("http://127.0.0.1:4300", "proxy"), /direct browser connection/i);
  assert.throws(() => validateEndpointForRouting("https://192.168.1.20:4300", "proxy"), /direct browser connection/i);
  assert.throws(() => validateEndpointForRouting("https://10.0.0.5", "proxy"), /direct browser connection/i);
  assert.throws(() => validateEndpointForRouting("http://agents.example.com", "proxy"), /TLS/i);
  assert.throws(() => validateEndpointForRouting("http://agents.example.com", "direct"), /loopback/i);
  assert.doesNotThrow(() => validateEndpointForRouting("https://agents.example.com", "proxy"));
  assert.doesNotThrow(() => validateEndpointForRouting("http://127.0.0.1:4300", "direct"));
  assert.equal(routingModeForEndpoint("http://127.0.0.1:4300"), "direct");
  assert.equal(routingModeForEndpoint("https://192.168.1.20:4300"), "direct");
  assert.equal(routingModeForEndpoint("https://agents.example.com"), "proxy");
});

test("endpoint normalization rejects embedded credentials, paths and query strings", () => {
  assert.equal(normalizeEndpointInput(" http://127.0.0.1:4300/ "), "http://127.0.0.1:4300");
  assert.throws(() => normalizeEndpointInput("http://user:pass@127.0.0.1:4300"), /credentials/i);
  assert.throws(() => normalizeEndpointInput("http://127.0.0.1:4300?token=secret"), /query or fragment/i);
  assert.throws(() => normalizeEndpointInput("http://127.0.0.1:4300/prefix"), /without a path/i);
  assert.throws(() => normalizeEndpointInput("ftp://127.0.0.1:4300"), /http or https/i);
});

test("direct verification renews a short-lived token in memory with DPoP and sends no bearer server key", async () => {
  const browser = installFakeBrowserWindow();
  clearAllPairedAccess();
  const requests: Array<{ url: string; headers: Headers }> = [];
  const originalFetch = globalThis.fetch;
  const tokenRequests: Array<{ dpop: string | null; body: string }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const headers = new Headers(init?.headers);
    requests.push({ url, headers });
    if (url.endsWith("/pairing/token")) {
      tokenRequests.push({ dpop: headers.get("dpop"), body: String(init?.body ?? "") });
      assert.match(headers.get("dpop") ?? "", /^[^.]+\.[^.]+\.[^.]+$/);
      assert.equal(headers.get("authorization"), null);
      return jsonResponse(200, {
        accessToken: `short-lived-token-${tokenRequests.length}`,
        expiresAt: new Date(Date.now() + 300_000).toISOString(),
      });
    }
    assert.match(url, /^http:\/\/127\.0\.0\.1:4300\/v1\/capabilities$/);
    assert.match(headers.get("authorization") ?? "", /^DPoP short-lived-token-/);
    assert.match(headers.get("dpop") ?? "", /^[^.]+\.[^.]+\.[^.]+$/);
    assert.equal(headers.get("authorization")?.includes("local-key"), false);
    return jsonResponse(200, validCapabilities);
  }) as typeof fetch;
  try {
    const verification = await verifyDirectHost("ws-1", directHost());
    assert.equal(verification.ok, true);
    assert.equal(verification.category, "ok");
    assert.equal(verification.version, "1.2.3");
    assert.deepEqual(verification.capabilities, ["agents", "runs"]);
    assert.equal(verification.serverIdentity?.tenantId, "tenant-local");
    assert.equal(tokenRequests.length, 1);
    assert.equal(tokenRequests[0]!.body, "{}");
    // No token or credential was written to browser storage.
    assert.deepEqual([...browser.values.keys()], ["kasitek-cloud:device-id"]);
    assert.equal(
      [...browser.values.values()].some((value) => value.includes("short-lived-token")),
      false,
    );

    // Second call reuses the in-memory token until it approaches expiry.
    const second = await verifyDirectHost("ws-1", directHost());
    assert.equal(second.ok, true);
    assert.equal(tokenRequests.length, 1);

    // Clearing memory forces a new token renewal, as logout/workspace switch does.
    clearAllPairedAccess();
    const third = await verifyDirectHost("ws-1", directHost());
    assert.equal(third.ok, true);
    assert.equal(tokenRequests.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
    clearAllPairedAccess();
    browser.restore();
  }
});

test("direct verification categorizes revocation, incompatibility, wrong service, timeout and unavailable", async () => {
  const browser = installFakeBrowserWindow();
  clearAllPairedAccess();
  const originalFetch = globalThis.fetch;
  let mode = "ok";
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.endsWith("/pairing/token")) {
      if (mode === "session-revoked") return jsonResponse(401, { error: { code: "UNAUTHORIZED", message: "Sign in required" } });
      return jsonResponse(200, {
        accessToken: "token-1",
        expiresAt: new Date(Date.now() + 300_000).toISOString(),
      });
    }
    if (mode === "unauthorized") return jsonResponse(401, {});
    if (mode === "forbidden") return jsonResponse(403, {});
    if (mode === "wrong-service") return jsonResponse(404, {});
    if (mode === "wrong-shape") return jsonResponse(200, { ok: true });
    if (mode === "incompatible") return jsonResponse(200, { ...validCapabilities, apiVersion: "2.0" });
    if (mode === "timeout") throw new DOMException("timed out", "TimeoutError");
    if (mode === "unavailable") throw new TypeError("fetch failed");
    return jsonResponse(200, validCapabilities);
  }) as typeof fetch;
  try {
    mode = "unauthorized";
    assert.equal((await verifyDirectHost("ws-1", directHost("h1"))).category, "unauthorized");
    clearAllPairedAccess();
    mode = "session-revoked";
    assert.equal((await verifyDirectHost("ws-1", directHost("h2"))).category, "unauthorized");
    clearAllPairedAccess();
    mode = "forbidden";
    assert.equal((await verifyDirectHost("ws-1", directHost("h3"))).category, "forbidden");
    clearAllPairedAccess();
    mode = "wrong-service";
    assert.equal((await verifyDirectHost("ws-1", directHost("h4"))).category, "wrong_service");
    clearAllPairedAccess();
    mode = "wrong-shape";
    assert.equal((await verifyDirectHost("ws-1", directHost("h5"))).category, "wrong_service");
    clearAllPairedAccess();
    mode = "incompatible";
    assert.equal((await verifyDirectHost("ws-1", directHost("h6"))).category, "incompatible");
    clearAllPairedAccess();
    mode = "timeout";
    assert.equal((await verifyDirectHost("ws-1", directHost("h7"))).category, "timeout");
    clearAllPairedAccess();
    mode = "unavailable";
    assert.equal((await verifyDirectHost("ws-1", directHost("h8"))).category, "unavailable");
    clearAllPairedAccess();
    const invalid = { ...directHost("h9"), endpointUrl: "http://agents.example.com" };
    assert.equal((await verifyDirectHost("ws-1", invalid)).category, "invalid_config");
  } finally {
    globalThis.fetch = originalFetch;
    clearAllPairedAccess();
    browser.restore();
  }
});

test("logout invalidates a pending token renewal before it can reach the server", async () => {
  const browser = installFakeBrowserWindow();
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    clearAllPairedAccess();
    return jsonResponse(200, { accessToken: "discard-me", expiresAt: new Date(Date.now() + 60000).toISOString() });
  };
  try {
    const verification = await verifyDirectHost("ws-1", directHost());
    assert.equal(verification.ok, false);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = original;
    clearAllPairedAccess();
    browser.restore();
  }
});

test("parallel initial requests share a renewal", async () => {
  const browser = installFakeBrowserWindow();
  const original = globalThis.fetch;
  clearAllPairedAccess();
  let renewals = 0;
  globalThis.fetch = async (input) => {
    if (String(input).endsWith("/pairing/token")) {
      renewals++;
      return jsonResponse(200, { accessToken: `token-${renewals}`, expiresAt: new Date(Date.now() + 300000).toISOString() });
    }
    return jsonResponse(200, {});
  };
  const transport = createNexusTransport({ workspaceId: "ws-1", hostId: "host-1", endpointUrl: "http://127.0.0.1:4300", routingMode: "direct" });
  try {
    const responses = await Promise.all(Array.from({ length: 5 }, () => transport.fetchImpl!("http://127.0.0.1:4300/v1/auth/me")));
    assert.deepEqual(responses.map((r) => r.status), [200, 200, 200, 200, 200]);
    assert.equal(renewals, 1);
  } finally { globalThis.fetch = original; clearAllPairedAccess(); browser.restore(); }
});

test("temporary renewal errors retain their status instead of becoming sign-out", async () => {
  const browser = installFakeBrowserWindow();
  const original = globalThis.fetch;
  const transport = createNexusTransport({ workspaceId: "ws-1", hostId: "host-1", endpointUrl: "http://127.0.0.1:4300", routingMode: "direct" });
  try {
    for (const status of [429, 503]) {
      clearAllPairedAccess();
      globalThis.fetch = async () => jsonResponse(status, { error: { code: "TEMPORARY", message: "Retry later" } });
      assert.equal((await transport.fetchImpl!("http://127.0.0.1:4300/v1/auth/me")).status, status);
    }
  } finally { globalThis.fetch = original; clearAllPairedAccess(); browser.restore(); }
});

test("late stale 401 retries with the renewed token without signing out", async () => {
  const browser = installFakeBrowserWindow();
  const original = globalThis.fetch;
  clearAllPairedAccess();
  let renewals = 0;
  let releaseLate!: () => void;
  const late = new Promise<void>((resolve) => { releaseLate = resolve; });
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith("/pairing/token")) return jsonResponse(200, {
      accessToken: `token-${++renewals}`, expiresAt: new Date(Date.now() + 300000).toISOString(),
    });
    if (url.endsWith("/warm")) return jsonResponse(200, {});
    if (new Headers(init?.headers).get("authorization") === "DPoP token-1") {
      if (url.endsWith("/late")) await late;
      return jsonResponse(401, {});
    }
    releaseLate();
    return jsonResponse(200, {});
  };
  const transport = createNexusTransport({ workspaceId: "ws-1", hostId: "host-1", endpointUrl: "http://127.0.0.1:4300", routingMode: "direct" });
  try {
    await transport.fetchImpl!("http://127.0.0.1:4300/warm");
    const responses = await Promise.all([transport.fetchImpl!("http://127.0.0.1:4300/first"), transport.fetchImpl!("http://127.0.0.1:4300/late")]);
    assert.deepEqual(responses.map((r) => r.status), [200, 200]);
    assert.equal(renewals, 2);
  } finally { releaseLate(); globalThis.fetch = original; clearAllPairedAccess(); browser.restore(); }
});

test("Cloud login expiry stays distinct from pairing revocation and preserves the session key", async () => {
  const browser = installFakeBrowserWindow();
  const original = globalThis.fetch;
  clearAllPairedAccess();
  const publicKeys: string[] = [];
  let expired = true;
  globalThis.fetch = async (input, init) => {
    if (String(input).endsWith("/pairing/token")) {
      const proof = new Headers(init?.headers).get("dpop")!;
      publicKeys.push(JSON.stringify(JSON.parse(Buffer.from(proof.split(".")[0]!, "base64url").toString()).jwk));
      return expired ? jsonResponse(401, { error: { code: "UNAUTHORIZED", message: "Sign in required" } })
        : jsonResponse(200, { accessToken: "renewed", expiresAt: new Date(Date.now() + 300000).toISOString() });
    }
    return jsonResponse(200, {});
  };
  const transport = createNexusTransport({ workspaceId: "ws-1", hostId: "host-1", endpointUrl: "http://127.0.0.1:4300", routingMode: "direct" });
  try {
    const response = await transport.fetchImpl!("http://127.0.0.1:4300/v1/auth/me");
    assert.equal((await response.json()).error.code, "CLOUD_SESSION_EXPIRED");
    expired = false;
    assert.equal((await transport.fetchImpl!("http://127.0.0.1:4300/v1/auth/me")).status, 200);
    assert.equal(publicKeys[0], publicKeys[1]);
  } finally { globalThis.fetch = original; clearAllPairedAccess(); browser.restore(); }
});
