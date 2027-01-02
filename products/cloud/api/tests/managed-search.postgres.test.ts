import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { Pool } from "pg";
import { runMigrations } from "../src/db/migrate.js";
import { schemaDirectory } from "../src/store/index.js";
import { PostgresCloudStore } from "../src/store/postgres.js";
import { createCloudTokenAuthority, sha256Hex } from "../src/pairing/tokens.js";
import { provisionManagedSearchOnHost } from "../src/search/managed.js";
import type { FetchLike } from "../src/hosts/verify.js";
import { testConfig as baseTestConfig } from "./helpers.js";
import { FakeBillingClient, PAID_PLAN } from "./fake-billing.js";

const databaseUrl = process.env.CLOUD_TEST_DATABASE_URL ?? null;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test(
  "managed-search provisioning serializes across Postgres-backed Cloud instances",
  { skip: !databaseUrl, timeout: 30_000 },
  async () => {
    if (!databaseUrl) return;
    const poolA = new Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 5_000 });
    const poolB = new Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 5_000 });
    const storeA = new PostgresCloudStore(poolA);
    const storeB = new PostgresCloudStore(poolB);
    try {
      await runMigrations(poolA, schemaDirectory);
      const suffix = `${Date.now()}-${randomBytes(4).toString("hex")}`;
      const account = await storeA.ensureAccount({
        issuer: "https://auth.example.test",
        subject: `search-lock-${suffix}@example.com`,
        email: `search-lock-${suffix}@example.com`,
        displayName: "Search Lock Owner",
      });
      const workspace = await storeA.createWorkspace(account.id, "Search Lock Workspace", "owner");
      const host = await storeA.createHost({
        workspaceId: workspace.id,
        name: `Paired agents-${suffix}.example.com`,
        kind: "external",
        endpointUrl: "https://agents-lock.example.com",
        routingMode: "proxy",
        deviceId: "device-1",
        ownerAccountId: account.id,
        credentialCiphertext: null,
        status: "connected",
        version: "1.0.0",
        capabilities: ["agent"],
        serverIdentity: {
          tenantId: "srv_lock",
          principalId: "pair_lock",
          role: "paired",
          serverVersion: "1.0.0",
        },
        lastCheck: null,
        lastCheckedAt: null,
        pairingId: `pair_${suffix}`,
        pairingStatus: "active",
        serverId: "srv_lock",
        serverOrigin: "https://agents-lock.example.com",
        serverPublicJwk: { kty: "EC", crv: "P-256", x: "lock-x", y: "lock-y" },
        permissionCeiling: ["agents:read", "providers:manage", "web_search:manage"],
        cloudIssuer: "https://cloud.example.test",
      });
      const fake = new FakeBillingClient();
      fake.seed(workspace.id, { ...PAID_PLAN, access: "grace", creditsMicroUsd: "1000000" });
      const config = baseTestConfig({
        CLOUD_PUBLIC_URL: "https://cloud.example.test",
        CLOUD_SEARCH_PROVIDER: "tavily",
        CLOUD_SEARCH_API_KEY: "tvly-lock-fixture",
        CLOUD_BILLING_SERVICE_URL: "http://127.0.0.1:4510",
        CLOUD_BILLING_SERVICE_SECRET: "b".repeat(64),
        CLOUD_BILLING_SNAPSHOT_SECRET: "c".repeat(64),
      });
      const tokens = await createCloudTokenAuthority(config);

      const state = {
        provider: "remote",
        enabled: true,
        providers: [
          { id: "tavily", hasApiKey: false },
          { id: "brave", hasApiKey: false },
          { id: "exa", hasApiKey: false },
          { id: "remote", hasApiKey: false },
        ],
      };
      const puts: string[] = [];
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
        const path = new URL(url).pathname;
        const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : null;
        if (path === "/v1/capabilities") {
          return jsonResponse({
            webSearch: {
              canManage: true,
              managedSearch: { configured: true, provider: "remote" },
            },
          });
        }
        if (path === "/v1/web-search" && method === "GET") {
          getCount += 1;
          if (getCount === 1) {
            firstGetEntered();
            await firstGetGate;
          }
          return jsonResponse(state);
        }
        if (path === "/v1/web-search" && method === "PUT") {
          const token = typeof body?.apiKey === "string" ? body.apiKey : "";
          puts.push(token);
          state.provider = "remote";
          if (typeof body?.enabled === "boolean") state.enabled = body.enabled;
          state.providers = state.providers.map((provider) =>
            provider.id === "remote" ? { ...provider, hasApiKey: true } : provider,
          );
          return jsonResponse(state);
        }
        return jsonResponse({ error: { code: "NOT_FOUND" } }, 404);
      };

      const provision = (store: PostgresCloudStore) =>
        provisionManagedSearchOnHost({
          config,
          store,
          tokens,
          fetchImpl,
          billing: fake,
          account,
          workspace,
          workspaceId: workspace.id,
          host,
          mode: "rotate",
        });

      const first = provision(storeA);
      await entered;
      const second = provision(storeB);
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(getCount, 1, "second Postgres instance must wait on the per-host advisory lock");
      releaseFirstGet();
      const [firstResult, secondResult] = await Promise.all([first, second]);
      assert.equal(firstResult.provisioned, true);
      assert.equal(secondResult.provisioned, true);
      assert.equal(puts.length, 2);
      assert.notEqual(puts[0], puts[1]);
      const label = `Nexus search · ${host.id}`;
      const grants = (await storeA.listInferenceGrants(workspace.id)).filter(
        (grant) => grant.label === label,
      );
      const active = grants.filter((grant) => !grant.revokedAt);
      assert.equal(active.length, 1);
      assert.equal(active[0]!.tokenHash, sha256Hex(puts[1]!));
    } finally {
      await storeA.close();
      await storeB.close();
    }
  },
);
