import test from "node:test";
import assert from "node:assert/strict";
import {
  clearAllDirectCredentials,
  clearDirectCredential,
  createNexusTransport,
  directRequestHeaders,
  getDirectCredential,
  setDirectCredential,
} from "../src/app/nexusTransport.ts";
import {
  normalizeEndpointInput,
  validateEndpointForRouting,
  verifyDirectHost,
} from "../src/app/hostVerification.ts";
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
  role: "admin",
  resourceKinds: ["agents", "runs"],
  defaultScope: { projectId: "default" },
  serverVersion: "1.2.3",
  apiVersion: "1.0",
};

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
    credential: "secret-token",
  });
  setNexusTransport(transport);
  setNexusTransport(null);
  unsubscribe();
  setNexusTransport(transport);
  setNexusTransport(null);
  assert.equal(changes, 2);
});

test("direct transport targets the server origin with in-memory bearer and omitted cookies", () => {
  const transport = createNexusTransport({
    workspaceId: "ws-1",
    hostId: "host-1",
    endpointUrl: "http://127.0.0.1:4300/",
    routingMode: "direct",
    credential: "secret-token",
  });
  assert.equal(transport.apiUrl("/v1/auth/me"), "http://127.0.0.1:4300/v1/auth/me");
  assert.equal(transport.uiUrl("/ui/session"), "http://127.0.0.1:4300/ui/session");
  assert.deepEqual(transport.headers?.(), { authorization: "Bearer secret-token" });
  assert.equal(transport.credentials, "omit");
});

test("proxy transport targets the cloud host gateway without forwarding browser credentials", () => {
  const transport = createNexusTransport({
    workspaceId: "ws 1",
    hostId: "host/1",
    endpointUrl: "https://agents.example.com",
    routingMode: "proxy",
    credential: "must-not-be-sent",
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

test("direct credentials are scoped by workspace and host and never cross connections", () => {
  clearAllDirectCredentials();
  setDirectCredential("ws-a", "host-1", "token-a");
  setDirectCredential("ws-b", "host-1", "token-b");
  setDirectCredential("ws-a", "host-2", "token-c");
  assert.equal(getDirectCredential("ws-a", "host-1"), "token-a");
  assert.equal(getDirectCredential("ws-b", "host-1"), "token-b");
  assert.equal(getDirectCredential("ws-a", "host-2"), "token-c");
  clearDirectCredential("ws-a", "host-1");
  assert.equal(getDirectCredential("ws-a", "host-1"), null);
  assert.equal(getDirectCredential("ws-b", "host-1"), "token-b");
  clearAllDirectCredentials();
  assert.equal(getDirectCredential("ws-a", "host-2"), null);
});

test("routing validation rejects loopback proxy, private proxy and remote plain HTTP", () => {
  assert.throws(() => validateEndpointForRouting("http://127.0.0.1:4300", "proxy"), /direct browser connection/i);
  assert.throws(() => validateEndpointForRouting("https://192.168.1.20:4300", "proxy"), /direct browser connection/i);
  assert.throws(() => validateEndpointForRouting("https://10.0.0.5", "proxy"), /direct browser connection/i);
  assert.throws(() => validateEndpointForRouting("http://agents.example.com", "proxy"), /TLS/i);
  assert.throws(() => validateEndpointForRouting("http://agents.example.com", "direct"), /loopback/i);
  assert.doesNotThrow(() => validateEndpointForRouting("https://agents.example.com", "proxy"));
  assert.doesNotThrow(() => validateEndpointForRouting("http://127.0.0.1:4300", "direct"));
  assert.doesNotThrow(() => validateEndpointForRouting("https://192.168.1.20:4300", "direct"));
});

test("endpoint normalization rejects embedded credentials and query strings", () => {
  assert.equal(normalizeEndpointInput(" http://127.0.0.1:4300/ "), "http://127.0.0.1:4300");
  assert.throws(() => normalizeEndpointInput("http://user:pass@127.0.0.1:4300"), /credentials/i);
  assert.throws(() => normalizeEndpointInput("http://127.0.0.1:4300?token=secret"), /query or fragment/i);
  assert.throws(() => normalizeEndpointInput("ftp://127.0.0.1:4300"), /http or https/i);
});

test("direct capability verification returns server identity and capabilities", async () => {
  let capturedHeaders: HeadersInit | undefined;
  const verification = await verifyDirectHost(
    "http://127.0.0.1:4300",
    "local-key",
    async (_input, init) => {
      capturedHeaders = init?.headers;
      assert.equal(init?.credentials, "omit");
      assert.equal(init?.redirect, "error");
      return jsonResponse(200, validCapabilities);
    },
  );
  assert.equal(verification.ok, true);
  assert.equal(verification.category, "ok");
  assert.equal(verification.version, "1.2.3");
  assert.deepEqual(verification.capabilities, ["agents", "runs"]);
  assert.equal(verification.serverIdentity?.tenantId, "tenant-local");
  assert.equal((capturedHeaders as Record<string, string>).authorization, "Bearer local-key");
  assert.deepEqual(directRequestHeaders(null), {});
});

test("direct verification categorizes auth, incompatibility, wrong service, timeout and unavailable", async () => {
  const unauthorized = await verifyDirectHost("http://127.0.0.1:4300", null, async () => jsonResponse(401, {}));
  assert.equal(unauthorized.category, "unauthorized");
  const forbidden = await verifyDirectHost("http://127.0.0.1:4300", "key", async () => jsonResponse(403, {}));
  assert.equal(forbidden.category, "forbidden");
  const wrongService = await verifyDirectHost("http://127.0.0.1:4300", "key", async () => jsonResponse(404, {}));
  assert.equal(wrongService.category, "wrong_service");
  const wrongShape = await verifyDirectHost("http://127.0.0.1:4300", "key", async () =>
    jsonResponse(200, { ok: true }),
  );
  assert.equal(wrongShape.category, "wrong_service");
  const incompatible = await verifyDirectHost("http://127.0.0.1:4300", "key", async () =>
    jsonResponse(200, { ...validCapabilities, apiVersion: "2.0" }),
  );
  assert.equal(incompatible.category, "incompatible");
  const timeout = await verifyDirectHost("http://127.0.0.1:4300", "key", async () => {
    throw new DOMException("timed out", "TimeoutError");
  });
  assert.equal(timeout.category, "timeout");
  const unavailable = await verifyDirectHost("http://127.0.0.1:4300", "key", async () => {
    throw new TypeError("fetch failed");
  });
  assert.equal(unavailable.category, "unavailable");
  const invalid = await verifyDirectHost("http://agents.example.com", "key", async () => jsonResponse(200, validCapabilities));
  assert.equal(invalid.category, "invalid_config");
});
