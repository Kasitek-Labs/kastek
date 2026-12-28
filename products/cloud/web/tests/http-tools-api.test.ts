import test from "node:test";
import assert from "node:assert/strict";
import { createHttpToolsApi } from "../src/nexus-ui/features/http-tools/api.ts";
import type { HttpToolsRequest } from "../src/nexus-ui/features/http-tools/types.ts";

function fakeRequest(response: unknown) {
  const calls: Array<{
    method: string;
    path: string;
    body: unknown;
    options: unknown;
  }> = [];
  const request: HttpToolsRequest = async (method, path, body, options) => {
    calls.push({ method, path, body, options });
    return response as never;
  };
  return { request, calls };
}

test("capabilities maps server flags and importers", async () => {
  const { request, calls } = fakeRequest({
    serverVersion: "2.0.0",
    apiVersion: "1.0",
    tools: {
      httpConnections: true,
      httpActionBuilder: true,
      httpImporters: ["openapi"],
    },
  });
  const api = createHttpToolsApi(request);
  const capabilities = await api.capabilities();
  assert.deepEqual(calls[0], {
    method: "GET",
    path: "/v1/capabilities",
    body: undefined,
    options: { signal: undefined },
  });
  assert.equal(capabilities.serverVersion, "2.0.0");
  assert.equal(capabilities.httpConnections, true);
  assert.equal(capabilities.httpActionBuilder, true);
  assert.equal(capabilities.openapiImporter, true);
  assert.equal(capabilities.curlImporter, false);

  const missing = createHttpToolsApi(async () => ({}) as never);
  const none = await missing.capabilities();
  assert.equal(none.httpConnections, false);
  assert.equal(none.httpActionBuilder, false);
  assert.equal(none.openapiImporter, false);
  assert.equal(none.curlImporter, false);

  const legacy = createHttpToolsApi(async () => ({ tools: {} }) as never);
  const unsupported = await legacy.capabilities();
  assert.equal(unsupported.httpConnections, false);
  assert.equal(unsupported.httpActionBuilder, false);
  assert.equal(unsupported.openapiImporter, false);
  assert.equal(unsupported.curlImporter, false);
});

test("connection mutations send revisions and preserve auth payloads", async () => {
  const created = fakeRequest({
    connection: { id: "conn_1", name: "Billing", revision: 1 },
  });
  await createHttpToolsApi(created.request).createConnection({
    name: "Billing",
    baseUrl: "https://api.example.com",
    healthPath: "/health",
    auth: { authType: "custom_headers", headers: { "X-Api-Key": "secret" } },
  });
  assert.equal(created.calls[0]?.method, "POST");
  assert.equal(created.calls[0]?.path, "/v1/http-connections");
  assert.deepEqual(created.calls[0]?.body, {
    name: "Billing",
    baseUrl: "https://api.example.com",
    healthPath: "/health",
    auth: { authType: "custom_headers", headers: { "X-Api-Key": "secret" } },
  });

  const updated = fakeRequest({ connection: { id: "conn_1", revision: 2 } });
  await createHttpToolsApi(updated.request).updateConnection(
    "conn_1",
    { name: "Billing", baseUrl: "https://api.example.com", healthPath: null },
    4,
  );
  assert.equal(updated.calls[0]?.method, "PATCH");
  assert.equal(updated.calls[0]?.path, "/v1/http-connections/conn_1");
  assert.deepEqual(updated.calls[0]?.body, {
    name: "Billing",
    baseUrl: "https://api.example.com",
    healthPath: null,
    revision: 4,
  });
  assert.deepEqual(updated.calls[0]?.options, {
    signal: undefined,
    headers: { "if-match": '"4"' },
  });

  const rotated = fakeRequest({
    connection: { id: "conn_1", revision: 5 },
    rotationId: "rot_1",
    credentialVersion: 2,
    probed: true,
    proof: "authenticated",
  });
  await createHttpToolsApi(rotated.request).rotateConnection(
    "conn_1",
    {
      auth: { authType: "bearer", secret: "new-token" },
      testPath: "/health",
    },
    5,
  );
  assert.equal(rotated.calls[0]?.method, "POST");
  assert.equal(rotated.calls[0]?.path, "/v1/http-connections/conn_1/rotate");
  // authType must stay inside the auth payload or the server defaults to none.
  assert.deepEqual(rotated.calls[0]?.body, {
    auth: { authType: "bearer", secret: "new-token" },
    testPath: "/health",
    expectedRevision: 5,
  });
  assert.deepEqual(rotated.calls[0]?.options, {
    signal: undefined,
    headers: { "if-match": '"5"' },
  });
});

test("test, validation, and import requests match server contracts", async () => {
  const testCall = fakeRequest({
    ok: true,
    mode: "preview",
    maskedRequest: null,
    statusCode: null,
    durationMs: 1,
    rawPreview: null,
    projectedOutput: null,
    outputValid: null,
    outputErrors: [],
  });
  const draft = {
    name: "create_item",
    httpAction: { method: "POST" as const, pathTemplate: "/v1/items", inputs: [] },
  };
  await createHttpToolsApi(testCall.request).testAction(draft, {
    sampleArgs: { name: "x" },
    executeLive: true,
    confirmWrite: true,
  });
  assert.equal(testCall.calls[0]?.path, "/v1/tools/http/test");
  assert.deepEqual(testCall.calls[0]?.body, {
    draft,
    sampleArgs: { name: "x" },
    executeLive: true,
    confirmWrite: true,
  });

  const importCall = fakeRequest({ created: [], updated: [], connectionId: "conn_1" });
  await createHttpToolsApi(importCall.request).commitImport({
    connectionId: "conn_1",
    operations: [
      {
        name: "create_item",
        httpAction: { method: "POST", pathTemplate: "/v1/items", inputs: [] },
        risk: "write",
        retry: { mode: "manual" },
      },
    ],
  });
  assert.equal(importCall.calls[0]?.path, "/v1/tools/http/import/commit");
  assert.deepEqual(importCall.calls[0]?.body, {
    connectionId: "conn_1",
    operations: [
      {
        name: "create_item",
        httpAction: { method: "POST", pathTemplate: "/v1/items", inputs: [] },
        risk: "write",
        retry: { mode: "manual" },
      },
    ],
  });

  const curlCall = fakeRequest({
    name: "get_item",
    description: "",
    url: "https://api.example.com/v1/items/1",
    draft: { method: "GET", pathTemplate: "/v1/items/1", inputs: [] },
    inputSchema: {},
    risk: "read",
    requiresApproval: false,
    detectedAuth: [],
    maskedRequest: {
      method: "GET",
      url: "https://api.example.com/v1/items/1",
      headers: {},
      queryParams: {},
      bodyMode: "none",
    },
    remainingLiterals: { pathSegments: [], queryParams: {}, headers: {}, bodyFields: {} },
    warnings: [],
  });
  await createHttpToolsApi(curlCall.request).previewCurl({
    command: "curl https://api.example.com/v1/items/1",
    name: "get_item",
  });
  assert.equal(curlCall.calls[0]?.path, "/v1/tools/http/import/curl/preview");
  assert.deepEqual(curlCall.calls[0]?.body, {
    command: "curl https://api.example.com/v1/items/1",
    name: "get_item",
  });
});

test("secret reference API lists named refs and creates write-only metadata", async () => {
  const listCall = fakeRequest({
    secretRefs: [
      { id: "sec_env", name: "Billing HMAC", provider: "env", reference: "BILLING_HMAC" },
    ],
  });
  const refs = await createHttpToolsApi(listCall.request).listSecretRefs();
  assert.deepEqual(listCall.calls[0], {
    method: "GET",
    path: "/v1/secret-refs",
    body: undefined,
    options: { signal: undefined },
  });
  assert.equal(refs.length, 1);
  assert.equal(refs[0]?.name, "Billing HMAC");

  const createCall = fakeRequest({
    id: "sec_file",
    name: "File HMAC",
    provider: "file",
    reference: "/run/secrets/hmac",
  });
  const created = await createHttpToolsApi(createCall.request).createSecretRef({
    name: "File HMAC",
    provider: "file",
    reference: "/run/secrets/hmac",
  });
  assert.deepEqual(createCall.calls[0], {
    method: "POST",
    path: "/v1/secret-refs",
    body: {
      name: "File HMAC",
      provider: "file",
      reference: "/run/secrets/hmac",
    },
    options: undefined,
  });
  assert.equal(created.id, "sec_file");
});
