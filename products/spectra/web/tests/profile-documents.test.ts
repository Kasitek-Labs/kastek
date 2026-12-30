import test from "node:test";
import assert from "node:assert/strict";
import { createManagedWorkflowClient } from "../src/lib/workflow";

test("managed workflow client uploads profile documents as binary to workspace storage", async () => {
  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const document = {
    name: "policy.md",
    sha256: "c".repeat(64),
    sizeBytes: 4,
    mimeType: "text/markdown",
    artifactKey: "ws-1/artifact-1",
  };
  globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, init });
    return new Response(JSON.stringify({ document }), { status: 201, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  try {
    const bytes = new Uint8Array([1, 2, 3, 4]).buffer;
    const uploaded = await createManagedWorkflowClient("ws-1").uploadProfileDocument({
      filename: "policy.md",
      mimeType: "text/markdown",
      bytes,
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.url, "/api/workspaces/ws-1/profile-documents?filename=policy.md&mimeType=text%2Fmarkdown");
    assert.equal(calls[0]!.init.method, "POST");
    assert.equal(calls[0]!.init.credentials, "include");
    assert.deepEqual(calls[0]!.init.headers, {
      accept: "application/json",
      "content-type": "application/octet-stream",
    });
    assert.deepEqual(calls[0]!.init.body, bytes);
    assert.deepEqual(uploaded, document);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
