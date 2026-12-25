import test from "node:test";
import assert from "node:assert/strict";
import { apiV1, setNexusTransport, setUnauthorizedHandler } from "../src/nexus-ui/api.ts";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test("provider credential 401s do not sign the user out of their Nexus session", async () => {
  let unauthorized = 0;
  setUnauthorizedHandler(() => {
    unauthorized += 1;
  });
  setNexusTransport({
    apiUrl: (path) => `http://nexus.test${path}`,
    uiUrl: (path) => `http://nexus.test${path}`,
    credentials: "same-origin",
    fetchImpl: async () =>
      jsonResponse(401, {
        error: { code: "INVALID_CREDENTIALS", message: "provider rejected the credential (HTTP 401)" },
      }),
  });
  try {
    await assert.rejects(
      () => apiV1("GET", "/v1/provider-connections/pc_1/models"),
      (error: unknown) => {
        const apiError = error as { status?: number; code?: string };
        assert.equal(apiError.status, 401);
        assert.equal(apiError.code, "INVALID_CREDENTIALS");
        return true;
      },
    );
    assert.equal(unauthorized, 0);

    setNexusTransport({
      apiUrl: (path) => `http://nexus.test${path}`,
      uiUrl: (path) => `http://nexus.test${path}`,
      credentials: "same-origin",
      fetchImpl: async () =>
        jsonResponse(401, { error: { code: "UNAUTHORIZED", message: "Session revoked" } }),
    });
    await assert.rejects(() => apiV1("GET", "/v1/workspace/agents"));
    assert.equal(unauthorized, 1);
  } finally {
    setUnauthorizedHandler(null);
    setNexusTransport(null);
  }
});
