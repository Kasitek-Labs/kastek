import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { SignJWT, calculateJwkThumbprint, exportJWK, generateKeyPair, type JWK } from "jose";
import { Client } from "pg";
import type { CloudHost, CloudInferenceGrant, CloudWorkspace } from "@kasitek-labs/contracts";
import { buildCloudApp } from "../src/app.js";
import { MemoryCloudStore } from "../src/store/memory.js";
import type { FetchLike } from "../src/hosts/verify.js";
import { sessionCookie, testConfig as baseTestConfig } from "./helpers.js";
import { FakeBillingClient, PAID_PLAN } from "./fake-billing.js";

const baseDatabaseUrl = process.env.CLOUD_SEARCH_E2E_DATABASE_URL ?? "";
const skip = baseDatabaseUrl
  ? false
  : "Set CLOUD_SEARCH_E2E_DATABASE_URL to a disposable PostgreSQL admin URL to run the paired managed search journey";

const ORIGIN = "http://localhost:3000";
const CLOUD_SECRET_KEY = "f".repeat(64);
const AGENT_ADMIN_KEY = "agent-e2e-admin-key";
const AGENT_SECRETS_KEY = "managed-search-e2e-secrets-key-32ch";
const TAVILY_FIXTURE_KEY = "tvly-e2e-fixture-secret";

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => {
        if (address && typeof address === "object") resolve(address.port);
        else reject(new Error("No free port"));
      });
    });
  });
}

function databaseUrlFor(base: string, name: string): string {
  const [withoutQuery, ...query] = base.split("?");
  const replaced = withoutQuery!.replace(/\/[^/]*$/, `/${name}`);
  return query.length > 0 ? `${replaced}?${query.join("?")}` : replaced;
}

function b64url(value: string): string {
  return createHash("sha256").update(value).digest("base64url");
}

interface BrowserKey {
  privateKey: CryptoKey;
  publicJwk: JWK;
  jkt: string;
}

async function browserKey(): Promise<BrowserKey> {
  const { publicKey, privateKey } = await generateKeyPair("ES256", { extractable: true });
  const exported = await exportJWK(publicKey);
  const publicJwk: JWK = { kty: "EC", crv: "P-256", x: exported.x, y: exported.y };
  return { privateKey, publicJwk, jkt: await calculateJwkThumbprint(publicJwk, "sha256") };
}

async function dpopProof(
  key: BrowserKey,
  input: { method: string; url: string; token?: string },
): Promise<string> {
  const target = new URL(input.url);
  const payload: Record<string, unknown> = {
    htm: input.method.toUpperCase(),
    htu: `${target.origin}${target.pathname}`,
    iat: Math.floor(Date.now() / 1000),
    jti: `proof-${randomUUID()}`,
  };
  if (input.token) payload.ath = b64url(input.token);
  return new SignJWT(payload)
    .setProtectedHeader({ typ: "dpop+jwt", alg: "ES256", jwk: key.publicJwk })
    .sign(key.privateKey);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}


async function expectJson<T>(response: Response, status: number): Promise<T> {
  const text = await response.text();
  assert.equal(response.status, status, text);
  return (text ? JSON.parse(text) : undefined) as T;
}

async function waitForHttp(url: string, child: ChildProcess, logs: string[], timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastError = "";
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Agent Server exited with ${child.exitCode}\n${logs.join("").slice(-4000)}`);
    }
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (response.ok) return;
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Agent Server did not become ready at ${url} (${lastError})\n${logs.join("").slice(-4000)}`);
}

async function stopChild(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) return;
  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    child.once("exit", finish);
    child.kill("SIGTERM");
    setTimeout(() => {
      if (child.exitCode === null) child.kill("SIGKILL");
      finish();
    }, 3000).unref();
  });
}

test(
  "real paired Cloud and Agent Server run managed search, rotate/revoke grants and preserve BYOK",
  { skip },
  async () => {
    if (!baseDatabaseUrl) return;
    const agentsRoot = fileURLToPath(new URL("../../../../../agents/", import.meta.url));
    const admin = new Client({ connectionString: databaseUrlFor(baseDatabaseUrl, "postgres") });
    await admin.connect();
    const agentDbName = `cloud_search_e2e_${randomBytes(4).toString("hex")}`;
    const agentDbUrl = databaseUrlFor(baseDatabaseUrl, agentDbName);
    const logs: string[] = [];
    let agentProcess: ChildProcess | null = null;
    let app: Awaited<ReturnType<typeof buildCloudApp>> | null = null;
    try {
      await admin.query(`create database "${agentDbName}"`);

      const cloudPort = await freePort();
      const agentPort = await freePort();
      const cloudUrl = `http://127.0.0.1:${cloudPort}`;
      const agentUrl = `http://127.0.0.1:${agentPort}`;

      const upstreamSearchCalls: Array<{ authorization: string | null; body: Record<string, unknown> }> = [];
      const fetchImpl: FetchLike = async (input, init) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        const headers = new Headers(init?.headers);
        if (url.startsWith("https://api.tavily.com/")) {
          const raw = typeof init?.body === "string" ? init.body : "";
          upstreamSearchCalls.push({
            authorization: headers.get("authorization"),
            body: raw ? (JSON.parse(raw) as Record<string, unknown>) : {},
          });
          return jsonResponse({
            results: [
              {
                title: "Paired Cloud search fixture",
                url: "https://example.com/kasitek-search",
                content: "Fixture search snippet",
                score: 0.9,
              },
            ],
          });
        }
        return jsonResponse({ error: { code: "NOT_FOUND" } }, 404);
      };

      const store = new MemoryCloudStore();
      const fakeBilling = new FakeBillingClient();
      app = await buildCloudApp({
        config: baseTestConfig(
          {
            CLOUD_PUBLIC_URL: cloudUrl,
            CLOUD_FRONTEND_URL: ORIGIN,
            CLOUD_SEARCH_PROVIDER: "tavily",
            CLOUD_SEARCH_API_KEY: TAVILY_FIXTURE_KEY,
            CLOUD_SEARCH_BASE_COST_MICRO_USD: "5000",
            CLOUD_BILLING_SERVICE_URL: "http://127.0.0.1:4510",
            CLOUD_BILLING_SERVICE_SECRET: "b".repeat(64),
            CLOUD_BILLING_SNAPSHOT_SECRET: "c".repeat(64),
          },
          CLOUD_SECRET_KEY,
        ),
        store,
        fetchImpl,
        billingClient: fakeBilling,
      });
      await app.listen({ port: cloudPort, host: "127.0.0.1" });

      agentProcess = spawn(process.execPath, ["--import", "tsx", "apps/api/src/api-main.ts"], {
        cwd: agentsRoot,
        env: {
          ...process.env,
          NODE_ENV: "test",
          CI: "true",
          KASITEK_TELEMETRY: "0",
          PORT: String(agentPort),
          DATABASE_URL: agentDbUrl,
          SERVER_API_KEY: AGENT_ADMIN_KEY,
          SERVER_TENANT_ID: "tenant-e2e",
          SERVER_PRINCIPAL_ID: "principal-admin",
          SERVER_PRINCIPAL_ROLE: "admin",
          EXECUTION_MODE: "inline",
          MODEL_MODE: "deterministic",
          WORKER_ID: "agent-e2e",
          WORKER_INLINE: "false",
          KNOWLEDGE_WORKER_INLINE: "false",
          REGISTRATION_MODE: "invite",
          PUBLIC_BASE_URL: agentUrl,
          SECRETS_KEY: AGENT_SECRETS_KEY,
          KASITEK_SEARCH_URL: `${cloudUrl}/v1/search`,
          KASITEK_ENTITLEMENTS_URL: cloudUrl,
          RATE_LIMIT_PER_MINUTE: "100000",
        },
        stdio: ["ignore", "pipe", "pipe"],
      });
      agentProcess.stdout?.on("data", (chunk) => logs.push(String(chunk)));
      agentProcess.stderr?.on("data", (chunk) => logs.push(String(chunk)));
      await waitForHttp(`${agentUrl}/health`, agentProcess, logs);

      const cookie = sessionCookie("owner@example.com", "Owner");
      const sessionResponse = await fetch(`${cloudUrl}/api/v1/session`, { headers: { cookie } });
      assert.equal(sessionResponse.status, 200);
      const session = (await sessionResponse.json()) as { workspaces: CloudWorkspace[] };
      const workspaceId = session.workspaces[0]!.id;
      fakeBilling.seed(workspaceId, { ...PAID_PLAN, access: "grace", creditsMicroUsd: "1000000" });

      const browser = await browserKey();
      const cloudHeaders = {
        cookie,
        origin: ORIGIN,
        "x-cloud-device-id": "device-1",
        "content-type": "application/json",
      };
      const pairedAgentRequest = async (
        accessToken: string,
        method: string,
        path: string,
        body?: unknown,
      ) => {
        const proof = await dpopProof(browser, {
          method,
          url: `${agentUrl}${path}`,
          token: accessToken,
        });
        return fetch(`${agentUrl}${path}`, {
          method,
          headers: {
            authorization: `DPoP ${accessToken}`,
            dpop: proof,
            accept: "application/json",
            ...(body !== undefined ? { "content-type": "application/json" } : {}),
          },
          ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        });
      };

      // Real Agent Server pairing request + inspect.
      const pairingRequest = await fetch(`${agentUrl}/v1/pairing/requests`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${AGENT_ADMIN_KEY}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          cloudIssuer: cloudUrl,
          cloudWorkspaceId: workspaceId,
          serverUrl: agentUrl,
          product: "nexus",
          permissions: [
            "agents:read",
            "runs:read",
            "sessions:write",
            "providers:manage",
            "web_search:manage",
          ],
        }),
      });
      const pairingCode = (await expectJson<{ code: string }>(pairingRequest, 201)).code;
      const inspected = await fetch(`${agentUrl}/v1/pairing/inspect`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: pairingCode }),
      });
      const serverInfo = (await expectJson<{ serverInfo: string }>(inspected, 200)).serverInfo;

      // Direct pairing through real Cloud API and real Agent Server.
      const startPath = `/api/v1/workspaces/${workspaceId}/hosts/pairing/start`;
      const start = await fetch(`${cloudUrl}${startPath}`, {
        method: "POST",
        headers: {
          ...cloudHeaders,
          dpop: await dpopProof(browser, { method: "POST", url: `${cloudUrl}${startPath}` }),
        },
        body: JSON.stringify({
          name: "Paired local E2E",
          endpointUrl: agentUrl,
          routingMode: "direct",
          code: pairingCode,
          deviceId: "device-1",
          serverInfo,
        }),
      });
      const started = await expectJson<{ pendingId: string; grantToken: string }>(start, 200);
      const grant = started.grantToken;
      const complete = await fetch(`${agentUrl}/v1/pairing/complete`, {
        method: "POST",
        headers: {
          authorization: `DPoP ${grant}`,
          dpop: await dpopProof(browser, {
            method: "POST",
            url: `${agentUrl}/v1/pairing/complete`,
            token: grant,
          }),
          "content-type": "application/json",
        },
        body: JSON.stringify({ code: pairingCode }),
      });
      const receipt = (await expectJson<{ receipt: string }>(complete, 200)).receipt;
      const finalized = await fetch(`${cloudUrl}/api/v1/workspaces/${workspaceId}/hosts/pairing/finalize`, {
        method: "POST",
        headers: cloudHeaders,
        body: JSON.stringify({ pendingId: started.pendingId, receipt }),
      });
      const host = (await expectJson<{ host: CloudHost }>(finalized, 200)).host;

      const tokenPath = `/api/v1/workspaces/${workspaceId}/hosts/${host.id}/pairing/token`;
      const issueAccess = async (): Promise<string> => {
        const issued = await fetch(`${cloudUrl}${tokenPath}`, {
          method: "POST",
          headers: {
            ...cloudHeaders,
            dpop: await dpopProof(browser, { method: "POST", url: `${cloudUrl}${tokenPath}` }),
          },
          body: "{}",
        });
        return (await expectJson<{ accessToken: string }>(issued, 200)).accessToken;
      };
      let accessToken = await issueAccess();

      // Existing BYOK credential is preserved through managed provisioning,
      // rotation and revocation.
      const byok = await pairedAgentRequest(accessToken, "PUT", "/v1/web-search", {
        provider: "tavily",
        apiKey: "tvly-byok-e2e-secret",
        enabled: true,
        defaultLimit: 3,
        allowedDomains: ["byok.example"],
      });
      await expectJson<Record<string, unknown>>(byok, 200);

      const createCloudGrant = async (label: string) => {
        const created = await fetch(`${cloudUrl}/api/v1/workspaces/${workspaceId}/inference/grants`, {
          method: "POST",
          headers: cloudHeaders,
          body: JSON.stringify({ label }),
        });
        return await expectJson<{ grant: CloudInferenceGrant; token: string }>(created, 201);
      };
      const grant1 = await createCloudGrant("E2E managed search 1");
      const provisioned = await pairedAgentRequest(accessToken, "PUT", "/v1/web-search", {
        provider: "remote",
        apiKey: grant1.token,
        enabled: true,
        defaultLimit: 2,
        allowedDomains: ["example.com"],
      });
      const provisionedText = await provisioned.text();
      assert.equal(provisioned.status, 200, provisionedText);
      assert.ok(!provisionedText.includes(grant1.token));

      const searchTest = async (token: string) => {
        const response = await pairedAgentRequest(token, "POST", "/v1/web-search/test", {
          provider: "remote",
        });
        const text = await response.text();
        return { status: response.status, text };
      };
      const firstSearch = await searchTest(accessToken);
      assert.equal(firstSearch.status, 200, firstSearch.text);
      assert.match(firstSearch.text, /"resultCount":1/);
      assert.ok(!firstSearch.text.includes(grant1.token));
      assert.equal(upstreamSearchCalls.length, 1);
      assert.equal(upstreamSearchCalls[0]!.authorization, `Bearer ${TAVILY_FIXTURE_KEY}`);
      assert.equal(upstreamSearchCalls[0]!.body.query, "Kasitek");
      assert.equal(fakeBilling.usageCalls.length, 0);
      assert.equal(fakeBilling.callsOf("commitCount").at(-1)!.tenantId, workspaceId);
      assert.equal(fakeBilling.callsOf("commitCount").at(-1)!.meterKey, "web_search");

      const agentDb = new Client({ connectionString: agentDbUrl });
      await agentDb.connect();
      try {
        const stored = await agentDb.query<{
          encrypted_api_key: string;
          base_url: string | null;
          provider: string;
          enabled: boolean;
          default_limit: number;
        }>(
          `select c.encrypted_api_key, c.base_url, s.provider, s.enabled, s.default_limit
             from web_search_credentials c
             join web_search_settings s on s.tenant_id = c.tenant_id
            where c.tenant_id = 'tenant-e2e' and c.provider = 'remote'`,
        );
        assert.equal(stored.rows.length, 1);
        assert.ok(stored.rows[0]!.encrypted_api_key);
        assert.ok(!stored.rows[0]!.encrypted_api_key.includes(grant1.token));
        assert.equal(stored.rows[0]!.base_url, null);
        assert.equal(stored.rows[0]!.provider, "remote");
        assert.equal(stored.rows[0]!.enabled, true);
        assert.equal(stored.rows[0]!.default_limit, 2);
      } finally {
        await agentDb.end();
      }

      // Rotate: new workspace grant replaces the Agent Server credential while
      // preserving search settings and BYOK credentials; old grant is revoked.
      const grant2 = await createCloudGrant("E2E managed search 2");
      const rotated = await pairedAgentRequest(accessToken, "PUT", "/v1/web-search", {
        provider: "remote",
        apiKey: grant2.token,
      });
      const rotatedBody = await expectJson<{
        provider: string;
        enabled: boolean;
        defaultLimit: number;
        allowedDomains: string[];
        providers: Array<{ id: string; hasApiKey: boolean; managed?: boolean }>;
      }>(rotated, 200);
      assert.equal(rotatedBody.provider, "remote");
      assert.equal(rotatedBody.enabled, true);
      assert.equal(rotatedBody.defaultLimit, 2);
      assert.deepEqual(rotatedBody.allowedDomains, ["example.com"]);
      assert.equal(rotatedBody.providers.find((provider) => provider.id === "tavily")?.hasApiKey, true);
      assert.equal(rotatedBody.providers.find((provider) => provider.id === "remote")?.hasApiKey, true);

      const revokeOld = await fetch(
        `${cloudUrl}/api/v1/workspaces/${workspaceId}/inference/grants/${grant1.grant.id}/revoke`,
        { method: "POST", headers: cloudHeaders, body: "{}" },
      );
      await expectJson<Record<string, unknown>>(revokeOld, 200);
      const oldTokenSearch = await fetch(`${cloudUrl}/v1/search`, {
        method: "POST",
        headers: { authorization: `Bearer ${grant1.token}`, "content-type": "application/json" },
        body: JSON.stringify({ query: "revoked" }),
      });
      const oldTokenError = await expectJson<{ error: { code: string } }>(oldTokenSearch, 403);
      assert.equal(oldTokenError.error.code, "GRANT_REVOKED");
      const afterRotate = await searchTest(accessToken);
      assert.equal(afterRotate.status, 200, afterRotate.text);
      assert.equal(upstreamSearchCalls.length, 2);

      // Revoke managed search on the Agent Server; BYOK survives and the
      // managed remote provider fails closed.
      const revoked = await pairedAgentRequest(accessToken, "DELETE", "/v1/web-search/credentials/remote");
      const revokedBody = await expectJson<{
        enabled: boolean;
        providers: Array<{ id: string; hasApiKey: boolean }>;
      }>(revoked, 200);
      assert.equal(revokedBody.enabled, false);
      assert.equal(revokedBody.providers.find((provider) => provider.id === "remote")?.hasApiKey, false);
      assert.equal(revokedBody.providers.find((provider) => provider.id === "tavily")?.hasApiKey, true);
      const afterRevoke = await searchTest(accessToken);
      assert.equal(afterRevoke.status, 502, afterRevoke.text);
      assert.equal(upstreamSearchCalls.length, 2);

      const revokeSecond = await fetch(
        `${cloudUrl}/api/v1/workspaces/${workspaceId}/inference/grants/${grant2.grant.id}/revoke`,
        { method: "POST", headers: cloudHeaders, body: "{}" },
      );
      await expectJson<Record<string, unknown>>(revokeSecond, 200);
      assert.ok(!logs.join("").includes(grant1.token));
      assert.ok(!logs.join("").includes(grant2.token));
      assert.ok(!logs.join("").includes(TAVILY_FIXTURE_KEY));
    } finally {
      if (agentProcess) await stopChild(agentProcess);
      if (app) await app.close();
      await admin.query(
        `select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()`,
        [agentDbName],
      ).catch(() => undefined);
      await admin.query(`drop database if exists "${agentDbName}"`).catch(() => undefined);
      await admin.end();
    }
  },
);
