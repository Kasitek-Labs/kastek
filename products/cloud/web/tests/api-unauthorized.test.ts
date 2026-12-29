import test from "node:test";
import assert from "node:assert/strict";
import {
  apiV1,
  CLOUD_SESSION_EXPIRED_EVENT,
  setNexusTransport,
  setUnauthorizedHandler,
  type ApiError,
} from "../src/nexus-ui/api.ts";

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

test("cloud session expiry preserves status and code, notifies with the typed error, and emits recovery event", async () => {
  const errors: Array<ApiError | undefined> = [];
  const events: Array<{ code?: string; status?: number }> = [];
  const target = new EventTarget();
  target.addEventListener(CLOUD_SESSION_EXPIRED_EVENT, (event) => {
    events.push((event as CustomEvent<{ code?: string; status?: number }>).detail);
  });
  Object.defineProperty(globalThis, "window", { value: target, configurable: true, writable: true });
  setUnauthorizedHandler((error) => {
    errors.push(error);
  });
  setNexusTransport({
    apiUrl: (path) => `http://nexus.test${path}`,
    uiUrl: (path) => `http://nexus.test${path}`,
    credentials: "same-origin",
    fetchImpl: async () =>
      jsonResponse(401, {
        error: { code: "CLOUD_SESSION_EXPIRED", message: "Your Nexus login needs refreshing." },
      }),
  });
  try {
    await assert.rejects(
      () => apiV1("GET", "/v1/workspace/agents"),
      (error: unknown) => {
        const apiError = error as { status?: number; code?: string };
        assert.equal(apiError.status, 401);
        assert.equal(apiError.code, "CLOUD_SESSION_EXPIRED");
        return true;
      },
    );
    assert.equal(errors.length, 1);
    assert.equal(errors[0]?.code, "CLOUD_SESSION_EXPIRED");
    assert.equal(errors[0]?.status, 401);
    assert.equal(events.length, 1);
    assert.equal(events[0]?.code, "CLOUD_SESSION_EXPIRED");
    assert.equal(events[0]?.status, 401);

    // A skipped handler (for example during bootstrap) still signals the
    // global session recovery event.
    await assert.rejects(
      () =>
        apiV1("GET", "/v1/workspace/agents", undefined, {
          skipUnauthorizedHandler: true,
        }),
    );
    assert.equal(events.length, 2);
  } finally {
    setUnauthorizedHandler(null);
    setNexusTransport(null);
    Reflect.deleteProperty(globalThis, "window");
  }
});

test("pairing rejection still notifies the handler with its original error code", async () => {
  const errors: Array<ApiError | undefined> = [];
  setUnauthorizedHandler((error) => {
    errors.push(error);
  });
  setNexusTransport({
    apiUrl: (path) => `http://nexus.test${path}`,
    uiUrl: (path) => `http://nexus.test${path}`,
    credentials: "same-origin",
    fetchImpl: async () =>
      jsonResponse(401, {
        error: { code: "PAIRING_REVOKED", message: "Pairing was revoked" },
      }),
  });
  try {
    await assert.rejects(
      () => apiV1("GET", "/v1/workspace/agents"),
      (error: unknown) => {
        const apiError = error as { status?: number; code?: string };
        assert.equal(apiError.status, 401);
        assert.equal(apiError.code, "PAIRING_REVOKED");
        return true;
      },
    );
    assert.equal(errors.length, 1);
    assert.equal(errors[0]?.code, "PAIRING_REVOKED");
  } finally {
    setUnauthorizedHandler(null);
    setNexusTransport(null);
  }
});
