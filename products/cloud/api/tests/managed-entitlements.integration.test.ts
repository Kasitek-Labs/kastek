import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import { createServer as createNetServer } from "node:net";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { Client, Pool } from "pg";
import { createAdminAuthority } from "@kasitek-labs/server-support/admin-authority";
import type { CloudHost, CloudWorkspace } from "@kasitek-labs/contracts";
import { buildCloudApp } from "../src/app.js";
import { runMigrations } from "../src/db/migrate.js";
import { schemaDirectory } from "../src/store/index.js";
import { PostgresCloudStore } from "../src/store/postgres.js";
import { sessionCookie, testConfig as baseTestConfig } from "./helpers.js";

const adminDatabaseUrl = process.env.CLOUD_ENTITLEMENTS_E2E_DATABASE_URL ?? "";
const skip = adminDatabaseUrl
  ? false
  : "Set CLOUD_ENTITLEMENTS_E2E_DATABASE_URL to a disposable PostgreSQL admin URL to run the paired real Billing/Agent integration";

const ORIGIN = "http://localhost:3000";
const CLOUD_SECRET_KEY = "e".repeat(64);
const AGENT_ADMIN_KEY = "agent-entitlements-e2e-admin-key";
const AGENT_SECRETS_KEY = "managed-entitlements-e2e-secrets-key-32ch";
const INTERNAL_SECRET = "managed-entitlements-internal-secret-000000";
const SNAPSHOT_SECRET = "managed-entitlements-snapshot-secret-00000";
const ADMIN_SECRET = "managed-entitlements-admin-secret-00000000";

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createNetServer();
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

async function browserKey(): Promise<{
  privateKey: CryptoKey;
  publicJwk: Record<string, unknown>;
  jkt: string;
}> {
  const { generateKeyPair, exportJWK, calculateJwkThumbprint } = await import("jose");
  const { publicKey, privateKey } = await generateKeyPair("ES256", { extractable: true });
  const exported = await exportJWK(publicKey);
  const publicJwk = { kty: "EC", crv: "P-256", x: exported.x, y: exported.y };
  return {
    privateKey,
    publicJwk,
    jkt: await calculateJwkThumbprint(publicJwk, "sha256"),
  };
}

async function dpopProof(
  key: Awaited<ReturnType<typeof browserKey>>,
  input: { method: string; url: string; token?: string },
): Promise<string> {
  const { SignJWT } = await import("jose");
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
      throw new Error(`Child exited ${child.exitCode}\n${logs.join("").slice(-4000)}`);
    }
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (response.ok) return;
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Process did not become ready at ${url} (${lastError})\n${logs.join("").slice(-4000)}`);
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

async function startBillingApi(input: {
  databaseUrl: string;
  port: number;
  logs: string[];
}): Promise<{ url: string; child: ChildProcess; close: () => Promise<void> }> {
  const billingRoot = fileURLToPath(new URL("../../../../services/billing/", import.meta.url));
  const url = `http://127.0.0.1:${input.port}`;
  const env = {
    ...process.env,
    NODE_ENV: "test",
    CI: "true",
    BILLING_DATABASE_URL: input.databaseUrl,
    BILLING_HOST: "127.0.0.1",
    BILLING_PORT: String(input.port),
    BILLING_PUBLIC_URL: url,
    BILLING_RETURN_ORIGINS: ORIGIN,
    BILLING_INTERNAL_SECRET: INTERNAL_SECRET,
    BILLING_SNAPSHOT_SECRET: SNAPSHOT_SECRET,
    KASITEK_ADMIN_SERVICE_SECRET: ADMIN_SECRET,
    BILLING_ADMIN_AUDIENCE: "billing",
    PAYSTACK_MODE: "test",
  };
  for (const script of ["src/migrate-main.ts", "src/seed-main.ts", "src/apply-plans.ts"]) {
    const extra =
      script === "src/apply-plans.ts"
        ? { BILLING_PLAN_CODES_JSON: JSON.stringify({ "kasitek-starter": "PLN_E2E_STARTER" }) }
        : {};
    const result = spawnSync(process.execPath, ["--import", "tsx", script], {
      cwd: billingRoot,
      env: { ...env, ...extra },
      encoding: "utf8",
      timeout: 60_000,
    });
    if (result.status !== 0) {
      throw new Error(`Billing ${script} failed\n${result.stdout}\n${result.stderr}`);
    }
  }
  const child = spawn(process.execPath, ["--import", "tsx", "src/api-main.ts"], {
    cwd: billingRoot,
    env,
  });
  child.stdout?.on("data", (chunk) => input.logs.push(String(chunk)));
  child.stderr?.on("data", (chunk) => input.logs.push(String(chunk)));
  await waitForHttp(`${url}/health/ready`, child, input.logs);
  return { url, child, close: () => stopChild(child) };
}

test(
  "real paired Cloud, Agent Server, Billing API and PostgreSQL enforce downgrade, zero provider calls, restore and final agent count",
  { skip, timeout: 120_000 },
  async () => {
    if (!adminDatabaseUrl) return;
    const suffix = randomBytes(4).toString("hex");
    const cloudDbName = `cloud_ent_e2e_${suffix}`;
    const billingDbName = `billing_ent_e2e_${suffix}`;
    const agentDbName = `agents_ent_e2e_${suffix}`;
    const cloudDbUrl = databaseUrlFor(adminDatabaseUrl, cloudDbName);
    const billingDbUrl = databaseUrlFor(adminDatabaseUrl, billingDbName);
    const agentDbUrl = databaseUrlFor(adminDatabaseUrl, agentDbName);
    const admin = new Client({ connectionString: adminDatabaseUrl });
    const logs: string[] = [];
    let cloudPool: Pool | null = null;
    let store: PostgresCloudStore | null = null;
    let app: Awaited<ReturnType<typeof buildCloudApp>> | null = null;
    let billing: { close: () => Promise<void> } | null = null;
    let billingPool: Pool | null = null;
    let agentProcess: ChildProcess | null = null;
    let agentDb: Client | null = null;
    let providerServer: Server | null = null;
    const providerCalls: Array<{ path: string; body: Record<string, unknown> }> = [];
    try {
      await admin.connect();
      for (const name of [cloudDbName, billingDbName, agentDbName]) {
        await admin.query(`CREATE DATABASE "${name}"`);
      }

      const billingPort = await freePort();
      const billingStack = await startBillingApi({
        databaseUrl: billingDbUrl,
        port: billingPort,
        logs,
      });
      billing = billingStack;
      billingPool = new Pool({ connectionString: billingDbUrl });

      const cloudPort = await freePort();
      const cloudUrl = `http://127.0.0.1:${cloudPort}`;
      cloudPool = new Pool({ connectionString: cloudDbUrl, connectionTimeoutMillis: 5_000 });
      await runMigrations(cloudPool, schemaDirectory);
      store = new PostgresCloudStore(cloudPool);
      const config = baseTestConfig(
        {
          CLOUD_STORE: "postgres",
          CLOUD_DATABASE_URL: cloudDbUrl,
          CLOUD_PUBLIC_URL: cloudUrl,
          CLOUD_FRONTEND_URL: ORIGIN,
          CLOUD_BILLING_SERVICE_URL: billingStack.url,
          CLOUD_BILLING_SERVICE_SECRET: INTERNAL_SECRET,
          CLOUD_BILLING_SNAPSHOT_SECRET: SNAPSHOT_SECRET,
        },
        CLOUD_SECRET_KEY,
      );
      app = await buildCloudApp({ config, store });
      await app.listen({ port: cloudPort, host: "127.0.0.1" });

      const cookie = sessionCookie("entitlements-owner@example.com", "Entitlements Owner");
      const sessionResponse = await fetch(`${cloudUrl}/api/v1/session`, { headers: { cookie } });
      assert.equal(sessionResponse.status, 200);
      const session = (await sessionResponse.json()) as { workspaces: CloudWorkspace[] };
      const workspaceId = session.workspaces[0]!.id;
      const cloudHeaders = {
        cookie,
        origin: ORIGIN,
        "x-cloud-device-id": "device-1",
        "content-type": "application/json",
      };
      const accountEnsure = await fetch(`${cloudUrl}/api/v1/workspaces/${workspaceId}/entitlements`, {
        headers: cloudHeaders,
      });
      await expectJson(accountEnsure, 200);
      const assignPath = `/admin/tenants/agents/${workspaceId}/subscriptions/assign`;
      const assignBody = JSON.stringify({ planKey: "kasitek-starter" });
      const assigned = await fetch(`${billingStack.url}${assignPath}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-kasitek-admin-authority": createAdminAuthority({
            secret: ADMIN_SECRET,
            audience: "billing",
            method: "POST",
            path: assignPath,
            body: assignBody,
            actor: { id: "test-admin", role: "admin" },
          }),
        },
        body: assignBody,
      });
      assert.equal(assigned.status, 200, await assigned.text());

      const providerPort = await freePort();
      providerServer = createServer(async (request, response) => {
        const chunks: Buffer[] = [];
        for await (const chunk of request) chunks.push(Buffer.from(chunk));
        const path = (request.url ?? "").split("?")[0] ?? "";
        const raw = Buffer.concat(chunks).toString("utf8");
        const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
        if (path.endsWith("/models")) {
          response.writeHead(200, { "content-type": "application/json" });
          response.end(JSON.stringify({ data: [{ id: "e2e-provider-model" }] }));
          return;
        }
        if (path.endsWith("/chat/completions")) {
          providerCalls.push({ path, body });
          response.writeHead(200, { "content-type": "application/json" });
          response.end(
            JSON.stringify({
              id: `chatcmpl-${randomUUID()}`,
              object: "chat.completion",
              model: "e2e-provider-model",
              choices: [
                { index: 0, message: { role: "assistant", content: "provider ok" }, finish_reason: "stop" },
              ],
              usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 },
            }),
          );
          return;
        }
        response.writeHead(404, { "content-type": "application/json" });
        response.end(JSON.stringify({ error: { message: "not found" } }));
      });
      await new Promise<void>((resolve) => providerServer!.listen(providerPort, "127.0.0.1", resolve));

      const agentPort = await freePort();
      const agentUrl = `http://127.0.0.1:${agentPort}`;
      agentProcess = spawn(process.execPath, ["--import", "tsx", "apps/api/src/api-main.ts"], {
        cwd: fileURLToPath(new URL("../../../../../agents/", import.meta.url)),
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
          MODEL_MODE: "provider",
          OPENAI_API_KEY: "e2e-provider-key",
          OPENAI_BASE_URL: `http://127.0.0.1:${providerPort}/v1`,
          OPENAI_MODEL: "e2e-provider-model",
          PROVIDER_ALLOW_LOCAL_ENDPOINTS: "true",
          WORKER_ID: "agent-entitlements-e2e",
          WORKER_INLINE: "false",
          KNOWLEDGE_WORKER_INLINE: "false",
          REGISTRATION_MODE: "invite",
          PUBLIC_BASE_URL: agentUrl,
          SECRETS_KEY: AGENT_SECRETS_KEY,
          KASITEK_ENTITLEMENTS_URL: cloudUrl,
          KASITEK_INFERENCE_URL: `${cloudUrl}/v1/inference`,
          RATE_LIMIT_PER_MINUTE: "100000",
        },
        stdio: ["ignore", "pipe", "pipe"],
      });
      agentProcess.stdout?.on("data", (chunk) => logs.push(String(chunk)));
      agentProcess.stderr?.on("data", (chunk) => logs.push(String(chunk)));
      await waitForHttp(`${agentUrl}/health`, agentProcess, logs);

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
          permissions: ["agents:read", "runs:read", "sessions:write", "providers:manage"],
        }),
      });
      const pairingCode = (await expectJson<{ code: string }>(pairingRequest, 201)).code;
      const inspected = await fetch(`${agentUrl}/v1/pairing/inspect`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: pairingCode }),
      });
      const serverInfo = (await expectJson<{ serverInfo: string }>(inspected, 200)).serverInfo;
      const browser = await browserKey();
      const startPath = `/api/v1/workspaces/${workspaceId}/hosts/pairing/start`;
      const start = await fetch(`${cloudUrl}${startPath}`, {
        method: "POST",
        headers: {
          ...cloudHeaders,
          dpop: await dpopProof(browser, { method: "POST", url: `${cloudUrl}${startPath}` }),
        },
        body: JSON.stringify({
          name: "Paired real entitlement E2E",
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
          dpop: await dpopProof(browser, { method: "POST", url: `${agentUrl}/v1/pairing/complete`, token: grant }),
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
      await expectJson<{ host: CloudHost }>(finalized, 200);

      const agentApi = async (
        method: "GET" | "POST",
        path: string,
        body?: unknown,
      ): Promise<{ status: number; text: string; json: Record<string, any> }> => {
        const response = await fetch(`${agentUrl}${path}`, {
          method,
          headers: {
            authorization: `Bearer ${AGENT_ADMIN_KEY}`,
            accept: "application/json",
            ...(body !== undefined ? { "content-type": "application/json" } : {}),
          },
          ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        });
        const text = await response.text();
        let json: Record<string, any> = {};
        try {
          json = text ? (JSON.parse(text) as Record<string, any>) : {};
        } catch {
          json = {};
        }
        return { status: response.status, text, json };
      };
      const entitlements = async () => {
        const response = await fetch(`${cloudUrl}/api/v1/workspaces/${workspaceId}/entitlements`, {
          headers: cloudHeaders,
        });
        return (await expectJson<{ entitlements: { access: string; limits: Record<string, number | null> } }>(response, 200))
          .entitlements;
      };

      const agentBody = (name: string) => ({
        name,
        config: { instructions: "Reply briefly.", model: { model: "e2e-provider-model" } },
      });
      const firstAgent = await agentApi("POST", "/v1/agents", agentBody("E2E agent one"));
      assert.equal(firstAgent.status, 200, firstAgent.text);
      const firstAgentId = String(firstAgent.json.id);

      const firstSession = await agentApi("POST", "/v1/sessions", {
        agentId: firstAgentId,
        message: "hello from provider",
      });
      assert.equal(firstSession.status, 200, firstSession.text);
      await new Promise((resolve) => setTimeout(resolve, 150));
      const providerCallsAfterFirst = providerCalls.length;
      assert.ok(providerCallsAfterFirst >= 1);
      agentDb = new Client({ connectionString: agentDbUrl });
      await agentDb.connect();
      const sessionRow = await agentDb.query<{ session_id: string }>(
        `select session_id from sessions where tenant_id = 'tenant-e2e' order by created_at desc limit 1`,
      );
      const sessionId = sessionRow.rows[0]!.session_id;

      await billingPool.query(
        `update billing.subscriptions
            set status = 'past_due', grace_ends_at = null, updated_at = now()
          where status = 'active' and billing_account_id = (
            select billing_account_id from billing.account_links
             where product = 'agents' and tenant_id = $1 and status = 'active'
          )`,
        [workspaceId],
      );
      assert.equal((await entitlements()).access, "read_only");
      const deniedCreate = await agentApi("POST", "/v1/sessions", {
        agentId: firstAgentId,
        message: "must not reach provider",
      });
      assert.equal(deniedCreate.status, 403, deniedCreate.text);
      assert.equal(deniedCreate.json.error.code, "BILLING_READ_ONLY");
      const deniedMessage = await agentApi("POST", `/v1/sessions/${sessionId}/messages`, {
        content: "must not reach provider",
        clientRequestId: "entitlement-e2e-denied",
      });
      assert.equal(deniedMessage.status, 403, deniedMessage.text);
      assert.equal(deniedMessage.json.error.code, "BILLING_READ_ONLY");
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(providerCalls.length, providerCallsAfterFirst);

      await billingPool.query(
        `update billing.subscriptions
            set status = 'active', grace_ends_at = null, updated_at = now()
          where status = 'past_due' and billing_account_id = (
            select billing_account_id from billing.account_links
             where product = 'agents' and tenant_id = $1 and status = 'active'
          )`,
        [workspaceId],
      );
      assert.equal((await entitlements()).access, "active");
      const restored = await agentApi("POST", `/v1/sessions/${sessionId}/messages`, {
        content: "works again",
        clientRequestId: "entitlement-e2e-restored",
      });
      assert.equal(restored.status, 200, restored.text);
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.ok(providerCalls.length > providerCallsAfterFirst);

      // Downgrade to Free (limit.agent_count = 1) through the real Billing admin
      // API. The denied insert must leave the resource count unchanged.
      const assignFreePath = `/admin/tenants/agents/${workspaceId}/subscriptions/assign`;
      const assignFreeBody = JSON.stringify({ planKey: "kasitek-free" });
      const downgraded = await fetch(`${billingStack.url}${assignFreePath}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-kasitek-admin-authority": createAdminAuthority({
            secret: ADMIN_SECRET,
            audience: "billing",
            method: "POST",
            path: assignFreePath,
            body: assignFreeBody,
            actor: { id: "test-admin", role: "admin" },
          }),
        },
        body: assignFreeBody,
      });
      assert.equal(downgraded.status, 200, await downgraded.text());
      assert.equal((await entitlements()).limits["limit.agent_count"], 1);
      const deniedAgent = await agentApi("POST", "/v1/agents", agentBody("E2E agent two"));
      assert.equal(deniedAgent.status, 403, deniedAgent.text);
      assert.equal(deniedAgent.json.error.code, "BILLING_LIMIT_REACHED");
      const countAfterDenial = await agentDb.query<{ count: string }>(
        `select count(*)::text as count from agents where tenant_id = 'tenant-e2e'`,
      );
      assert.equal(countAfterDenial.rows[0]?.count, "1");

      const upgradePath = `/admin/tenants/agents/${workspaceId}/subscriptions/assign`;
      const upgradeBody = JSON.stringify({ planKey: "kasitek-starter" });
      const upgraded = await fetch(`${billingStack.url}${upgradePath}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-kasitek-admin-authority": createAdminAuthority({
            secret: ADMIN_SECRET,
            audience: "billing",
            method: "POST",
            path: upgradePath,
            body: upgradeBody,
            actor: { id: "test-admin", role: "admin" },
          }),
        },
        body: upgradeBody,
      });
      assert.equal(upgraded.status, 200, await upgraded.text());
      assert.equal((await entitlements()).limits["limit.agent_count"], 3);
      const secondAgent = await agentApi("POST", "/v1/agents", agentBody("E2E agent two"));
      assert.equal(secondAgent.status, 200, secondAgent.text);
      const finalCount = await agentDb.query<{ count: string }>(
        `select count(*)::text as count from agents where tenant_id = 'tenant-e2e'`,
      );
      assert.equal(finalCount.rows[0]?.count, "2");
    } finally {
      if (agentDb) await agentDb.end().catch(() => undefined);
      if (agentProcess) await stopChild(agentProcess).catch(() => undefined);
      if (providerServer) {
        providerServer.closeAllConnections?.();
        await new Promise<void>((resolve) => providerServer!.close(() => resolve()));
      }
      if (app) await app.close().catch(() => undefined);
      if (store) await store.close().catch(() => undefined);
      if (cloudPool) await cloudPool.end().catch(() => undefined);
      if (billingPool) await billingPool.end().catch(() => undefined);
      if (billing) await billing.close().catch(() => undefined);
      for (const name of [cloudDbName, billingDbName, agentDbName]) {
        await admin
          .query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)
          .catch(() => undefined);
      }
      await admin.end().catch(() => undefined);
    }
  },
);
