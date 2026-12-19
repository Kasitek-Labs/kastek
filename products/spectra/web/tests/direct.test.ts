import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ACTIVE_DIRECT_KEY,
  DIRECT_CONNECTIONS_KEY,
  DirectError,
  REQUIRED_DIRECT_CAPABILITIES,
  clearAllDirectTokens,
  clearDirectToken,
  directApi,
  directRequest,
  getActiveDirectId,
  getDirectToken,
  loadDirectConnections,
  normalizeServerUrl,
  removeDirectConnection,
  setActiveDirectId,
  setDirectToken,
  testDirectConnection,
  upsertDirectConnection,
  type StorageLike,
} from "../src/lib/direct";

function memoryStorage(): StorageLike & { dump: () => Record<string, string> } {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
    dump: () => Object.fromEntries(data),
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const goodCapabilities = {
  apiVersion: "1.0",
  serverVersion: "0.2.0",
  mode: "standalone",
  directBrowserAccess: true,
  capabilities: [...REQUIRED_DIRECT_CAPABILITIES],
};

function recordingFetch(
  routes: Record<string, () => Response>,
  calls: Array<{ url: string; init: RequestInit }>,
): typeof fetch {
  return (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, init });
    const path = new URL(url).pathname;
    const handler = routes[path];
    if (!handler) return jsonResponse({ error: "not found" }, 404);
    return handler();
  }) as typeof fetch;
}

test("normalizeServerUrl accepts origins and base paths without credentials or query strings", () => {
  assert.equal(normalizeServerUrl("http://127.0.0.1:4320/"), "http://127.0.0.1:4320");
  assert.equal(normalizeServerUrl("http://localhost:4320/evals/"), "http://localhost:4320/evals");
  assert.equal(normalizeServerUrl("https://evals.example.com/base"), "https://evals.example.com/base");
  assert.equal(normalizeServerUrl("  https://evals.example.com  "), "https://evals.example.com");
});

test("normalizeServerUrl rejects credentials, query strings, fragments, insecure remote URLs and non-http schemes", () => {
  assert.throws(() => normalizeServerUrl(""), (error: unknown) => error instanceof DirectError && error.code === "invalid_url");
  assert.throws(
    () => normalizeServerUrl("https://user:pass@evals.example.com"),
    (error: unknown) => error instanceof DirectError && error.code === "invalid_url",
  );
  assert.throws(
    () => normalizeServerUrl("https://evals.example.com/?token=abc"),
    (error: unknown) => error instanceof DirectError && error.code === "invalid_url",
  );
  assert.throws(
    () => normalizeServerUrl("https://evals.example.com/#frag"),
    (error: unknown) => error instanceof DirectError && error.code === "invalid_url",
  );
  assert.throws(
    () => normalizeServerUrl("http://evals.example.com"),
    (error: unknown) => error instanceof DirectError && error.code === "insecure_url",
  );
  assert.throws(
    () => normalizeServerUrl("javascript:alert(1)"),
    (error: unknown) => error instanceof DirectError && error.code === "invalid_url",
  );
});

test("saved connection metadata excludes tokens and survives only through storage helpers", () => {
  const storage = memoryStorage();
  const connection = {
    id: "http://127.0.0.1:4320",
    name: "Lab server",
    baseUrl: "http://127.0.0.1:4320",
    apiVersion: "1.0",
    serverVersion: "0.2.0",
    workspaceName: "Local workspace",
    capabilities: ["workspace", "suites", "targets", "runs", "results", "baselines", "compare"],
    lastConnectedAt: "2026-12-19T10:00:00.000Z",
  };
  upsertDirectConnection(connection, storage);
  upsertDirectConnection({ ...connection, name: "Renamed" }, storage);
  const stored = storage.dump();
  assert.equal(stored[DIRECT_CONNECTIONS_KEY]?.includes("secret-token"), false);
  assert.equal(stored[DIRECT_CONNECTIONS_KEY]?.toLowerCase().includes("token"), false);
  const loaded = loadDirectConnections(storage);
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0]!.name, "Renamed");
  assert.deepEqual(Object.keys(loaded[0]!).sort(), Object.keys(connection).sort());
});

test("storage loader drops malformed entries and any injected token fields", () => {
  const storage = memoryStorage();
  storage.setItem(
    DIRECT_CONNECTIONS_KEY,
    JSON.stringify([
      { id: "a", name: "A", baseUrl: "https://a.example", apiVersion: "1.0", capabilities: ["runs"], token: "leak", apiToken: "leak" },
      { id: "b", name: "missing capabilities" },
      "nonsense",
    ]),
  );
  const loaded = loadDirectConnections(storage);
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0]!.id, "a");
  assert.equal(JSON.stringify(loaded[0]).includes("leak"), false);
  assert.equal(JSON.stringify(loaded[0]).toLowerCase().includes("token"), false);
});

test("direct tokens live in module memory only and can be cleared", () => {
  clearAllDirectTokens();
  setDirectToken("conn-a", "token-a");
  setDirectToken("conn-b", "token-b");
  assert.equal(getDirectToken("conn-a"), "token-a");
  assert.equal(getDirectToken("conn-b"), "token-b");
  clearDirectToken("conn-a");
  assert.equal(getDirectToken("conn-a"), null);
  assert.equal(getDirectToken("conn-b"), "token-b");
  clearAllDirectTokens();
  assert.equal(getDirectToken("conn-b"), null);
});

test("direct requests omit credentials, reject redirects and attach a bearer token without leaking cookies", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchImpl = recordingFetch({ "/api/suites": () => jsonResponse({ suites: [] }) }, calls);
  await directRequest({ baseUrl: "https://evals.example.com" }, "top-secret", "/api/suites", { fetchImpl });
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.url, "https://evals.example.com/api/suites");
  assert.equal(calls[0]!.init.credentials, "omit");
  assert.equal(calls[0]!.init.redirect, "error");
  const headers = calls[0]!.init.headers as Record<string, string>;
  assert.equal(headers.authorization, "Bearer top-secret");
  assert.equal(headers.cookie, undefined);
});

test("direct requests reject multi-line tokens and never send them", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchImpl = recordingFetch({ "/api/suites": () => jsonResponse({ suites: [] }) }, calls);
  await assert.rejects(
    directRequest({ baseUrl: "https://evals.example.com" }, "bad\ntoken", "/api/suites", { fetchImpl }),
    (error: unknown) => error instanceof DirectError && error.code === "invalid_token",
  );
  assert.equal(calls.length, 0);
});

test("explicit connection test checks capabilities and workspace before returning metadata", async () => {
  const storage = memoryStorage();
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchImpl = recordingFetch(
    {
      "/api/capabilities": () => jsonResponse(goodCapabilities),
      "/api/workspace": () => jsonResponse({ workspace: { name: "Lab workspace" } }),
    },
    calls,
  );
  const result = await testDirectConnection(
    { name: "  Lab  ", baseUrl: "https://evals.example.com/", token: "secret-token" },
    { fetchImpl, now: () => new Date("2026-12-19T12:00:00.000Z") },
  );
  assert.equal(result.connection.id, "https://evals.example.com");
  assert.equal(result.connection.name, "Lab");
  assert.equal(result.connection.workspaceName, "Lab workspace");
  assert.equal(result.connection.apiVersion, "1.0");
  assert.equal(result.connection.serverVersion, "0.2.0");
  assert.equal(result.connection.lastConnectedAt, "2026-12-19T12:00:00.000Z");
  assert.deepEqual(result.connection.capabilities, [...REQUIRED_DIRECT_CAPABILITIES].sort());
  assert.equal(result.token, "secret-token");
  assert.deepEqual(calls.map((call) => new URL(call.url).pathname), ["/api/capabilities", "/api/workspace"]);
  for (const call of calls) {
    assert.equal((call.init.headers as Record<string, string>).authorization, "Bearer secret-token");
    assert.equal(call.init.credentials, "omit");
  }
  // Saving happens outside the test helper, and still never stores the token.
  upsertDirectConnection(result.connection, storage);
  assert.equal(storage.dump()[DIRECT_CONNECTIONS_KEY]!.includes("secret-token"), false);
});

test("connection test rejects unsupported API versions, browser access opt-out and missing capabilities", async () => {
  const cases: Array<{ name: string; capabilities: Record<string, unknown>; code: string }> = [
    { name: "future API", capabilities: { ...goodCapabilities, apiVersion: "2.0" }, code: "unsupported_version" },
    { name: "missing API version", capabilities: { ...goodCapabilities, apiVersion: undefined }, code: "unsupported_version" },
    { name: "browser opt-out", capabilities: { ...goodCapabilities, directBrowserAccess: false }, code: "unsupported_capability" },
    {
      name: "missing capabilities",
      capabilities: { ...goodCapabilities, capabilities: goodCapabilities.capabilities.filter((capability) => capability !== "compare") },
      code: "unsupported_capability",
    },
  ];
  for (const scenario of cases) {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchImpl = recordingFetch(
      {
        "/api/capabilities": () => jsonResponse(scenario.capabilities),
        "/api/workspace": () => jsonResponse({ workspace: { name: "Should not be reached" } }),
      },
      calls,
    );
    await assert.rejects(
      testDirectConnection({ baseUrl: "https://evals.example.com", token: "" }, { fetchImpl }),
      (error: unknown) => error instanceof DirectError && error.code === scenario.code,
      scenario.name,
    );
    assert.deepEqual(
      calls.map((call) => new URL(call.url).pathname),
      ["/api/capabilities"],
      `${scenario.name} must not probe workspace after capability failure`,
    );
  }
});

test("connection test reports unreachable servers and unauthorized tokens explicitly", async () => {
  await assert.rejects(
    testDirectConnection(
      { baseUrl: "https://evals.example.com", token: "" },
      {
        fetchImpl: (async () => {
          throw new TypeError("connect ECONNREFUSED");
        }) as typeof fetch,
      },
    ),
    (error: unknown) => error instanceof DirectError && error.code === "network",
  );

  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchImpl = recordingFetch({ "/api/capabilities": () => jsonResponse({ error: "unauthorized" }, 401) }, calls);
  await assert.rejects(
    testDirectConnection({ baseUrl: "https://evals.example.com", token: "old-token" }, { fetchImpl }),
    (error: unknown) => error instanceof DirectError && error.code === "unauthorized",
  );
});

test("direct requests surface server-provided error messages and run scoped calls against the server URL", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchImpl = recordingFetch(
    {
      "/api/runs": () => jsonResponse({ error: "a run is already active" }, 409),
      "/api/compare": () =>
        jsonResponse({ ok: false, data: { report: { counts: { regressed: 1 }, transitions: [] } } }),
    },
    calls,
  );
  const connection = {
    id: "https://evals.example.com",
    name: "Lab",
    baseUrl: "https://evals.example.com",
    apiVersion: "1.0",
    serverVersion: "",
    workspaceName: "Local workspace",
    capabilities: [],
    lastConnectedAt: "",
  };
  await assert.rejects(
    directApi.startRun(connection, "secret", { suite: "suites/a.yaml", target: "targets/b.yaml" }, { fetchImpl }),
    (error: unknown) => error instanceof DirectError && error.code === "HTTP_409" && error.message.includes("already active"),
  );
  const compared = await directApi.compare(connection, "secret", ["baseline", "candidate"], { fetchImpl });
  assert.equal(compared.ok, false);
  assert.equal(compared.data?.report?.counts?.regressed, 1);
  const compareCall = calls[1]!;
  assert.equal(compareCall.url, "https://evals.example.com/api/compare");
  assert.equal(compareCall.init.method, "POST");
  assert.deepEqual(JSON.parse(String(compareCall.init.body)), { bundles: ["baseline", "candidate"] });
});

test("active direct pointer is server-scoped and forget only removes local metadata", () => {
  const storage = memoryStorage();
  const base = {
    name: "Lab",
    apiVersion: "1.0",
    serverVersion: "",
    workspaceName: "Local workspace",
    capabilities: [],
    lastConnectedAt: "2026-12-19T12:00:00.000Z",
  };
  upsertDirectConnection({ ...base, id: "https://a.example", baseUrl: "https://a.example" }, storage);
  upsertDirectConnection({ ...base, id: "https://b.example", baseUrl: "https://b.example", name: "Other" }, storage);
  setActiveDirectId("https://a.example", storage);
  assert.equal(getActiveDirectId(storage), "https://a.example");
  // Reconnecting a saved server keeps the same id and does not duplicate rows.
  upsertDirectConnection({ ...base, id: "https://a.example", baseUrl: "https://a.example", workspaceName: "Renamed workspace" }, storage);
  assert.equal(loadDirectConnections(storage).length, 2);
  assert.equal(loadDirectConnections(storage).find((connection) => connection.id === "https://a.example")?.workspaceName, "Renamed workspace");

  const next = removeDirectConnection("https://a.example", storage);
  assert.equal(next.length, 1);
  assert.equal(next[0]!.id, "https://b.example");
  // The active pointer is cleared by the session layer; storage still clears on disconnect.
  setActiveDirectId(null, storage);
  assert.equal(storage.getItem(ACTIVE_DIRECT_KEY), null);
});
