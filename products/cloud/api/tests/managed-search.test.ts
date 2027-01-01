import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeJwt } from "jose";
import type { CloudInferenceStatus, CloudSessionResponse, CloudWorkspace } from "@kasitek-labs/contracts";
import { buildCloudApp } from "../src/app.js";
import { MemoryCloudStore } from "../src/store/memory.js";
import type { FetchLike } from "../src/hosts/verify.js";
import { createCloudTokenAuthority, sha256Hex } from "../src/pairing/tokens.js";
import {
  autoProvisionManagedSearchOnHost,
  provisionManagedSearchOnHost,
  revokeManagedSearchOnHost,
} from "../src/search/managed.js";
import { sessionHeaders, testConfig as baseTestConfig } from "./helpers.js";
import { FakeBillingClient, FREE_PLAN, PAID_PLAN } from "./fake-billing.js";

const ORIGIN = "http://localhost:3000";
const secretKey = "e".repeat(64);

function testConfig(overrides: Record<string, string> = {}) {
  return baseTestConfig(
    {
      CLOUD_PUBLIC_URL: "https://cloud.example.test",
      CLOUD_FRONTEND_URL: ORIGIN,
      CLOUD_SEARCH_PROVIDER: "tavily",
      CLOUD_SEARCH_API_KEY: "tvly-fixture",
      CLOUD_SEARCH_BASE_COST_MICRO_USD: "5000",
      CLOUD_BILLING_SERVICE_URL: "http://127.0.0.1:4510",
      CLOUD_BILLING_SERVICE_SECRET: "b".repeat(64),
      CLOUD_BILLING_SNAPSHOT_SECRET: "c".repeat(64),
      ...overrides,
    },
    secretKey,
  );
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

interface MockAgentServer {
  state: {
    provider: string;
    enabled: boolean;
    providers: Array<{ id: string; hasApiKey: boolean }>;
  };
  calls: Array<{
    url: string;
    method: string;
    authorization: string | null;
    dpop: string | null;
    body: Record<string, unknown> | null;
  }>;
  fetchImpl: FetchLike;
  searchCalls: Array<{ authorization: string | null; body: Record<string, unknown> }>;
}

function createMockAgentServer(): MockAgentServer {
  const state: MockAgentServer["state"] = {
    provider: "tavily",
    enabled: false,
    providers: [
      { id: "tavily", hasApiKey: false },
      { id: "brave", hasApiKey: false },
      { id: "exa", hasApiKey: false },
      { id: "remote", hasApiKey: false },
    ],
  };
  const calls: MockAgentServer["calls"] = [];
  const searchCalls: MockAgentServer["searchCalls"] = [];
  const fetchImpl: FetchLike = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? "GET").toUpperCase();
    const headers = new Headers(init?.headers);
    const rawBody = typeof init?.body === "string" ? init.body : "";
    let body: Record<string, unknown> | null = null;
    if (rawBody) {
      try {
        body = JSON.parse(rawBody) as Record<string, unknown>;
      } catch {
        body = null;
      }
    }
    if (url.startsWith("https://api.tavily.com/")) {
      searchCalls.push({ authorization: headers.get("authorization"), body: body ?? {} });
      return jsonResponse({
        results: [
          {
            title: "Fixture search result",
            url: "https://example.com/fixture",
            content: "Fixture search snippet",
          },
        ],
      });
    }
    calls.push({
      url,
      method,
      authorization: headers.get("authorization"),
      dpop: headers.get("dpop"),
      body,
    });
    const path = new URL(url).pathname;
    if (path === "/v1/capabilities") {
      return jsonResponse({
        webSearch: {
          canManage: true,
          managedSearch: { configured: true, provider: "remote" },
        },
      });
    }
    if (path === "/v1/web-search" && method === "GET") {
      return jsonResponse({
        provider: state.provider,
        enabled: state.enabled,
        providers: state.providers,
      });
    }
    if (path === "/v1/web-search" && method === "PUT") {
      const apiKey = typeof body?.apiKey === "string" ? body.apiKey : "";
      if (!apiKey) return jsonResponse({ error: { code: "WEB_SEARCH_CREDENTIAL_MISSING" } }, 400);
      state.provider = typeof body?.provider === "string" ? body.provider : state.provider;
      if (typeof body?.enabled === "boolean") state.enabled = body.enabled;
      state.providers = state.providers.map((provider) =>
        provider.id === "remote" ? { ...provider, hasApiKey: true } : provider,
      );
      return jsonResponse({
        provider: state.provider,
        enabled: state.enabled,
        providers: state.providers,
      });
    }
    if (path === "/v1/web-search/credentials/remote" && method === "DELETE") {
      state.providers = state.providers.map((provider) =>
        provider.id === "remote" ? { ...provider, hasApiKey: false } : provider,
      );
      if (state.provider === "remote") state.enabled = false;
      return jsonResponse({
        provider: state.provider,
        enabled: state.enabled,
        providers: state.providers,
      });
    }
    return jsonResponse({ error: { code: "NOT_FOUND" } }, 404);
  };
  return { state, calls, fetchImpl, searchCalls };
}

async function setup(options: { tenant?: typeof PAID_PLAN } = {}) {
  const store = new MemoryCloudStore();
  const fake = new FakeBillingClient();
  fake.defaults = { ...(options.tenant ?? { ...PAID_PLAN, access: "grace" }) };
  const agent = createMockAgentServer();
  const config = testConfig();
  const app = await buildCloudApp({
    config,
    store,
    fetchImpl: agent.fetchImpl,
    billingClient: fake,
  });
  const headers = {
    ...sessionHeaders("owner@example.com", "Owner"),
    origin: ORIGIN,
    "x-cloud-device-id": "device-1",
  };
  const session = await app.inject({ method: "GET", url: "/api/v1/session", headers });
  assert.equal(session.statusCode, 200, session.body);
  const sessionBody = session.json() as CloudSessionResponse;
  const workspaceId = sessionBody.workspaces[0]!.id;
  const accountId = sessionBody.account.id;
  return {
    app,
    store,
    fake,
    agent,
    headers,
    workspaceId,
    accountId,
    config,
    account: sessionBody.account,
    workspace: sessionBody.workspaces[0]!,
  };
}

async function createHost(
  store: MemoryCloudStore,
  input: {
    workspaceId: string;
    accountId: string;
    routingMode?: "proxy" | "direct";
    endpointUrl?: string;
    permissionCeiling?: string[];
  },
) {
  const routingMode = input.routingMode ?? "proxy";
  const endpointUrl =
    input.endpointUrl ?? (routingMode === "proxy" ? "https://agents.example.com" : "http://127.0.0.1:4310");
  return store.createHost({
    workspaceId: input.workspaceId,
    name: `Paired ${new URL(endpointUrl).host}`,
    kind: "external",
    endpointUrl,
    routingMode,
    deviceId: "device-1",
    ownerAccountId: input.accountId,
    credentialCiphertext: null,
    status: "connected",
    version: "1.0.0",
    capabilities: ["agent"],
    serverIdentity: {
      tenantId: "srv_1",
      principalId: "pair_1",
      role: "paired",
      serverVersion: "1.0.0",
    },
    lastCheck: null,
    lastCheckedAt: null,
    pairingId: "pair_1",
    pairingStatus: "active",
    serverId: "srv_1",
    serverOrigin: new URL(endpointUrl).origin,
    serverPublicJwk: { kty: "EC", crv: "P-256", x: "test-x", y: "test-y" },
    permissionCeiling: input.permissionCeiling ?? [
      "agents:read",
      "providers:manage",
      "web_search:manage",
    ],
    cloudIssuer: "https://cloud.example.test",
  });
}

test("paired host managed search provisions, rotates, preserves BYOK and revokes with a bound grant", async () => {
  const { app, store, fake, agent, headers, workspaceId, accountId } = await setup();
  try {
    const host = await createHost(store, { workspaceId, accountId });
    const provision = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/${host.id}/managed-search`,
      headers,
      payload: {},
    });
    assert.equal(provision.statusCode, 200, provision.body);
    const provisioned = provision.json() as {
      provisioned: boolean;
      rotated: boolean;
      grant: { id: string; scope: string; label: string };
    };
    assert.equal(provisioned.provisioned, true);
    assert.equal(provisioned.rotated, false);
    assert.equal(provisioned.grant.scope, "inference:invoke");
    assert.equal(provisioned.grant.label, `Nexus search · ${host.id}`);

    const putCalls = agent.calls.filter((call) => call.method === "PUT" && call.url.endsWith("/v1/web-search"));
    assert.equal(putCalls.length, 1);
    assert.equal(putCalls[0]!.body?.provider, "remote");
    assert.equal(putCalls[0]!.body?.enabled, true);
    const token1 = String(putCalls[0]!.body?.apiKey);
    assert.match(token1, /^ksi_/);
    assert.ok(!provision.body.includes(token1));
    const authorization = putCalls[0]!.authorization ?? "";
    assert.match(authorization, /^DPoP /);
    const delegated = decodeJwt(authorization.slice("DPoP ".length));
    assert.equal(delegated.workspace, workspaceId);
    assert.ok(Array.isArray(delegated.permissions) && delegated.permissions.includes("web_search:manage"));
    assert.ok(putCalls[0]!.dpop);
    const storedGrant = (await store.listInferenceGrants(workspaceId)).find(
      (grant) => grant.id === provisioned.grant.id,
    );
    assert.equal(storedGrant?.tokenHash, sha256Hex(token1));

    // The provisioned grant is a real Cloud search credential.
    fake.configure(workspaceId, { ...PAID_PLAN, access: "grace", creditsMicroUsd: "1000000" });
    const searched = await app.inject({
      method: "POST",
      url: "/v1/search",
      headers: { authorization: `Bearer ${token1}` },
      payload: { query: "provisioned search" },
    });
    assert.equal(searched.statusCode, 200, searched.body);
    assert.equal(agent.searchCalls.length, 1);
    assert.equal(agent.searchCalls[0]!.authorization, "Bearer tvly-fixture");

    // Rotate: a disabled managed provider keeps its disabled setting, the old
    // grant is revoked after the Agent Server accepts the new credential.
    agent.state.enabled = false;
    const rotated = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/${host.id}/managed-search`,
      headers,
      payload: {},
    });
    assert.equal(rotated.statusCode, 200, rotated.body);
    const rotatedBody = rotated.json() as { provisioned: boolean; rotated: boolean; grant: { id: string } };
    assert.equal(rotatedBody.provisioned, true);
    assert.equal(rotatedBody.rotated, true);
    const putCalls2 = agent.calls.filter((call) => call.method === "PUT" && call.url.endsWith("/v1/web-search"));
    assert.equal(putCalls2.length, 2);
    assert.equal(putCalls2[1]!.body?.enabled, undefined);
    const token2 = String(putCalls2[1]!.body?.apiKey);
    assert.notEqual(token2, token1);
    const oldGrant = await app.inject({
      method: "POST",
      url: "/v1/search",
      headers: { authorization: `Bearer ${token1}` },
      payload: { query: "old grant" },
    });
    assert.equal(oldGrant.statusCode, 403, oldGrant.body);
    assert.equal((oldGrant.json() as { error: { code: string } }).error.code, "GRANT_REVOKED");
    const newGrant = await app.inject({
      method: "POST",
      url: "/v1/search",
      headers: { authorization: `Bearer ${token2}` },
      payload: { query: "new grant" },
    });
    assert.equal(newGrant.statusCode, 200, newGrant.body);

    // Explicit BYOK selection is preserved: no grant, no Agent Server write.
    agent.state.provider = "tavily";
    agent.state.enabled = true;
    agent.state.providers = agent.state.providers.map((provider) =>
      provider.id === "tavily" ? { ...provider, hasApiKey: true } : provider,
    );
    const beforePreserve = agent.calls.filter(
      (call) => call.method === "PUT" && call.url.endsWith("/v1/web-search"),
    ).length;
    const grantsBefore = (await store.listInferenceGrants(workspaceId)).length;
    const preserved = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/${host.id}/managed-search`,
      headers,
      payload: {},
    });
    assert.equal(preserved.statusCode, 200, preserved.body);
    assert.deepEqual(preserved.json(), { provisioned: false, preserved: "byok" });
    assert.equal(
      agent.calls.filter((call) => call.method === "PUT" && call.url.endsWith("/v1/web-search")).length,
      beforePreserve,
    );
    assert.equal((await store.listInferenceGrants(workspaceId)).length, grantsBefore);

    // Revoke removes the remote credential (leaving BYOK rows) and revokes grants.
    agent.state.provider = "remote";
    agent.state.enabled = true;
    agent.state.providers = agent.state.providers.map((provider) =>
      provider.id === "remote" ? { ...provider, hasApiKey: true } : provider,
    );
    const revoked = await app.inject({
      method: "DELETE",
      url: `/api/v1/workspaces/${workspaceId}/hosts/${host.id}/managed-search`,
      headers,
    });
    assert.equal(revoked.statusCode, 200, revoked.body);
    const revokedBody = revoked.json() as { ok: boolean; revokedGrants: number; remoteRemoved: boolean };
    assert.equal(revokedBody.ok, true);
    assert.equal(revokedBody.revokedGrants, 1);
    assert.equal(revokedBody.remoteRemoved, true);
    assert.equal(agent.state.providers.find((provider) => provider.id === "remote")?.hasApiKey, false);
    assert.equal(agent.state.providers.find((provider) => provider.id === "tavily")?.hasApiKey, true);
    assert.equal(agent.state.enabled, false);
    const afterRevoke = await app.inject({
      method: "POST",
      url: "/v1/search",
      headers: { authorization: `Bearer ${token2}` },
      payload: { query: "revoked" },
    });
    assert.equal(afterRevoke.statusCode, 403, afterRevoke.body);
    assert.equal((afterRevoke.json() as { error: { code: string } }).error.code, "GRANT_REVOKED");
  } finally {
    await app.close();
  }
});

test("paired host managed search enforces plan access, permissions and direct-host restrictions", async () => {
  const { app, store, fake, headers, workspaceId, accountId } = await setup({
    tenant: { ...FREE_PLAN, creditsMicroUsd: "1000000" },
  });
  try {
    const host = await createHost(store, { workspaceId, accountId });
    const onFree = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/${host.id}/managed-search`,
      headers,
      payload: {},
    });
    assert.equal(onFree.statusCode, 402, onFree.body);
    assert.equal((onFree.json() as { error: { code: string } }).error.code, "PLAN_REQUIRED");

    fake.configure(workspaceId, { ...PAID_PLAN, access: "read_only", creditsMicroUsd: "1000000" });
    const expired = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/${host.id}/managed-search`,
      headers,
      payload: {},
    });
    assert.equal(expired.statusCode, 402, expired.body);

    fake.configure(workspaceId, { ...PAID_PLAN, access: "grace", creditsMicroUsd: "1000000" });
    const noPermission = await createHost(store, {
      workspaceId,
      accountId,
      endpointUrl: "https://agents-no-permission.example.com",
      permissionCeiling: ["agents:read"],
    });
    const deniedPermission = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/${noPermission.id}/managed-search`,
      headers,
      payload: {},
    });
    assert.equal(deniedPermission.statusCode, 409, deniedPermission.body);
    assert.equal(
      (deniedPermission.json() as { error: { code: string } }).error.code,
      "HOST_PERMISSION_REQUIRED",
    );

    const direct = await createHost(store, {
      workspaceId,
      accountId,
      routingMode: "direct",
      endpointUrl: "http://127.0.0.1:4310",
    });
    const directDenied = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/${direct.id}/managed-search`,
      headers,
      payload: {},
    });
    assert.equal(directDenied.statusCode, 409, directDenied.body);
    assert.equal((directDenied.json() as { error: { code: string } }).error.code, "HOST_DIRECT_ONLY");

    const status = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/inference`,
      headers,
    });
    assert.equal(status.statusCode, 200, status.body);
    assert.equal(
      (status.json() as { inference: CloudInferenceStatus }).inference.billing?.canUseManagedSearch,
      true,
    );
  } finally {
    await app.close();
  }
});

test("paired host auto-provisioning provisions once, then skips BYOK and already managed servers", async () => {
  const { app, store, fake, agent, workspaceId, accountId, config, account, workspace } = await setup();
  try {
    fake.seed(workspaceId, { ...PAID_PLAN, access: "grace", creditsMicroUsd: "1000000" });
    const tokens = await createCloudTokenAuthority(config);
    const host = await createHost(store, { workspaceId, accountId });
    const first = await autoProvisionManagedSearchOnHost({
      config,
      store,
      tokens,
      fetchImpl: agent.fetchImpl,
      billing: fake,
      account,
      workspace,
      workspaceId,
      host,
    });
    assert.equal(first?.provisioned, true);
    assert.equal(agent.calls.filter((call) => call.method === "PUT").length, 1);

    const second = await autoProvisionManagedSearchOnHost({
      config,
      store,
      tokens,
      fetchImpl: agent.fetchImpl,
      billing: fake,
      account,
      workspace,
      workspaceId,
      host,
    });
    assert.deepEqual(second, { provisioned: false, preserved: "already_provisioned" });
    assert.equal(agent.calls.filter((call) => call.method === "PUT").length, 1);

    // A fresh server with explicit BYOK search is left alone.
    const byokHost = await createHost(store, {
      workspaceId,
      accountId,
      endpointUrl: "https://agents-byok.example.com",
    });
    agent.state.provider = "tavily";
    agent.state.enabled = true;
    agent.state.providers = agent.state.providers.map((provider) =>
      provider.id === "remote"
        ? { ...provider, hasApiKey: false }
        : provider.id === "tavily"
          ? { ...provider, hasApiKey: true }
          : provider,
    );
    const byok = await autoProvisionManagedSearchOnHost({
      config,
      store,
      tokens,
      fetchImpl: agent.fetchImpl,
      billing: fake,
      account,
      workspace,
      workspaceId,
      host: byokHost,
    });
    assert.deepEqual(byok, { provisioned: false, preserved: "byok" });
    assert.equal(agent.calls.filter((call) => call.method === "PUT").length, 1);
  } finally {
    await app.close();
  }
});


test("concurrent managed-search rotations serialize per host and leave one matching active credential", async () => {
  const { app, store, fake, agent, workspaceId, accountId, config, account, workspace } = await setup();
  try {
    fake.seed(workspaceId, { ...PAID_PLAN, access: "grace", creditsMicroUsd: "1000000" });
    const tokens = await createCloudTokenAuthority(config);
    const host = await createHost(store, { workspaceId, accountId });

    let releaseFirstGet!: () => void;
    const firstGetGate = new Promise<void>((resolve) => {
      releaseFirstGet = resolve;
    });
    let firstGetEntered!: () => void;
    const entered = new Promise<void>((resolve) => {
      firstGetEntered = resolve;
    });
    let getCount = 0;
    const fetchImpl: FetchLike = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? "GET").toUpperCase();
      if (new URL(url).pathname === "/v1/web-search" && method === "GET") {
        getCount += 1;
        if (getCount === 1) {
          firstGetEntered();
          await firstGetGate;
        }
      }
      return agent.fetchImpl(input, init);
    };
    const provision = () =>
      provisionManagedSearchOnHost({
        config,
        store,
        tokens,
        fetchImpl,
        billing: fake,
        account,
        workspace,
        workspaceId,
        host,
        mode: "rotate",
      });

    const first = provision();
    await entered;
    const second = provision();
    await new Promise((resolve) => setTimeout(resolve, 50));
    // The second rotation must not read remote state while the first is still
    // between its GET and PUT; otherwise it could overwrite and then revoke
    // the first request's new credential.
    assert.equal(getCount, 1);
    releaseFirstGet();
    const [firstResult, secondResult] = await Promise.all([first, second]);
    assert.equal(firstResult.provisioned, true);
    assert.equal(secondResult.provisioned, true);

    const puts = agent.calls.filter((call) => call.method === "PUT" && call.url.endsWith("/v1/web-search"));
    assert.equal(puts.length, 2);
    const token1 = String(puts[0]!.body?.apiKey);
    const token2 = String(puts[1]!.body?.apiKey);
    assert.match(token1, /^ksi_/);
    assert.match(token2, /^ksi_/);
    assert.notEqual(token1, token2);

    const label = `Nexus search · ${host.id}`;
    const hostGrants = (await store.listInferenceGrants(workspaceId)).filter((grant) => grant.label === label);
    assert.equal(hostGrants.length, 2);
    const active = hostGrants.filter((grant) => !grant.revokedAt);
    assert.equal(active.length, 1);
    assert.equal(active[0]!.tokenHash, sha256Hex(token2));
    assert.equal(agent.state.provider, "remote");
    assert.equal(agent.state.providers.find((provider) => provider.id === "remote")?.hasApiKey, true);

    fake.configure(workspaceId, { ...PAID_PLAN, access: "grace", creditsMicroUsd: "1000000" });
    const oldToken = await app.inject({
      method: "POST",
      url: "/v1/search",
      headers: { authorization: `Bearer ${token1}` },
      payload: { query: "superseded token" },
    });
    assert.equal(oldToken.statusCode, 403, oldToken.body);
    const newToken = await app.inject({
      method: "POST",
      url: "/v1/search",
      headers: { authorization: `Bearer ${token2}` },
      payload: { query: "current token" },
    });
    assert.equal(newToken.statusCode, 200, newToken.body);
  } finally {
    await app.close();
  }
});

test("concurrent auto-provisioning creates one managed-search grant and keeps BYOK untouched", async () => {
  const { app, store, fake, agent, workspaceId, accountId, config, account, workspace } = await setup();
  try {
    fake.seed(workspaceId, { ...PAID_PLAN, access: "grace", creditsMicroUsd: "1000000" });
    const tokens = await createCloudTokenAuthority(config);
    const host = await createHost(store, { workspaceId, accountId });
    let releaseFirstGet!: () => void;
    const firstGetGate = new Promise<void>((resolve) => {
      releaseFirstGet = resolve;
    });
    let firstGetEntered!: () => void;
    const entered = new Promise<void>((resolve) => {
      firstGetEntered = resolve;
    });
    let getCount = 0;
    const fetchImpl: FetchLike = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? "GET").toUpperCase();
      if (new URL(url).pathname === "/v1/web-search" && method === "GET") {
        getCount += 1;
        if (getCount === 1) {
          firstGetEntered();
          await firstGetGate;
        }
      }
      return agent.fetchImpl(input, init);
    };
    const autoProvision = () =>
      autoProvisionManagedSearchOnHost({
        config,
        store,
        tokens,
        fetchImpl,
        billing: fake,
        account,
        workspace,
        workspaceId,
        host,
      });
    const first = autoProvision();
    await entered;
    const second = autoProvision();
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(getCount, 1);
    releaseFirstGet();
    const [firstResult, secondResult] = await Promise.all([first, second]);
    assert.equal(firstResult?.provisioned, true);
    assert.deepEqual(secondResult, { provisioned: false, preserved: "already_provisioned" });
    assert.equal(agent.calls.filter((call) => call.method === "PUT").length, 1);
    const label = `Nexus search · ${host.id}`;
    const active = (await store.listInferenceGrants(workspaceId)).filter(
      (grant) => grant.label === label && !grant.revokedAt,
    );
    assert.equal(active.length, 1);
  } finally {
    await app.close();
  }
});

test("managed-search revoke waits for an in-flight provision and preserves BYOK rows", async () => {
  const { app, store, fake, agent, workspaceId, accountId, config, account, workspace } = await setup();
  try {
    fake.seed(workspaceId, { ...PAID_PLAN, access: "grace", creditsMicroUsd: "1000000" });
    const tokens = await createCloudTokenAuthority(config);
    const host = await createHost(store, { workspaceId, accountId });
    agent.state.provider = "remote";
    agent.state.enabled = true;
    agent.state.providers = agent.state.providers.map((provider) =>
      provider.id === "tavily" ? { ...provider, hasApiKey: true } : provider,
    );
    let releasePut!: () => void;
    const putGate = new Promise<void>((resolve) => {
      releasePut = resolve;
    });
    let putEntered!: () => void;
    const entered = new Promise<void>((resolve) => {
      putEntered = resolve;
    });
    let heldPut = false;
    const fetchImpl: FetchLike = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? "GET").toUpperCase();
      if (!heldPut && new URL(url).pathname === "/v1/web-search" && method === "PUT") {
        heldPut = true;
        putEntered();
        await putGate;
      }
      return agent.fetchImpl(input, init);
    };
    const provision = provisionManagedSearchOnHost({
      config,
      store,
      tokens,
      fetchImpl,
      billing: fake,
      account,
      workspace,
      workspaceId,
      host,
      mode: "rotate",
    });
    await entered;
    const revoke = revokeManagedSearchOnHost({
      config,
      store,
      tokens,
      fetchImpl,
      account,
      workspace,
      workspaceId,
      host,
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(
      agent.calls.filter((call) => call.method === "DELETE" && call.url.includes("/v1/web-search")).length,
      0,
    );
    releasePut();
    const [provisioned, revoked] = await Promise.all([provision, revoke]);
    assert.equal(provisioned.provisioned, true);
    assert.equal(revoked.ok, true);
    assert.equal(revoked.revokedGrants, 1);
    assert.equal(revoked.remoteRemoved, true);
    assert.equal(agent.state.providers.find((provider) => provider.id === "remote")?.hasApiKey, false);
    assert.equal(agent.state.providers.find((provider) => provider.id === "tavily")?.hasApiKey, true);
    const label = `Nexus search · ${host.id}`;
    const active = (await store.listInferenceGrants(workspaceId)).filter(
      (grant) => grant.label === label && !grant.revokedAt,
    );
    assert.equal(active.length, 0);
  } finally {
    await app.close();
  }
});
