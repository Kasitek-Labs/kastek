import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, Pool } from "pg";
import { BillingClient } from "@kasitek-labs/server-support/billing-client";
import { sha256Json } from "@kasitek/evals-host";
import { loadSpectraConfig, decodeSecretKey } from "../src/config.js";
import { createManagedGraderProvider } from "../src/managed-grader.js";
import { buildSpectraApp } from "../src/app.js";
import { runMigrations } from "../src/db/migrate.js";
import { schemaDirectory } from "../src/store/index.js";
import { PostgresSpectraStore } from "../src/store/postgres.js";
import { resolveAgentConnectionCredential, runWorkerOnce } from "../src/worker.js";
import { as, session, TEST_ORY_ENV, TEST_SECRET_KEY } from "./helpers.js";
import { buildApi as buildBillingApi } from "../../../../services/billing/src/api.js";
import { loadConfig as loadBillingConfig } from "../../../../services/billing/src/config.js";
import { createPool as createBillingPool } from "../../../../services/billing/src/db.js";
import { migrate as migrateBilling } from "../../../../services/billing/src/migrate-main.js";
import { seed as seedBilling } from "../../../../services/billing/src/seed-main.js";

const baseDatabaseUrl = process.env.SPECTRA_TEST_DATABASE_URL;
const skip = baseDatabaseUrl
  ? false
  : "Set SPECTRA_TEST_DATABASE_URL to a disposable PostgreSQL server for isolated databases";

const INTERNAL_SECRET = "spectra-managed-internal-secret-0000000000";
const SNAPSHOT_SECRET = "spectra-managed-snapshot-secret-000000000";
const PROVIDER_MODEL = "fixture-judge-model";
const PROVIDER_KEY = "provider-fixture-key";
const PROVIDER_RATES = {
  SPECTRA_MANAGED_GRADER_INPUT_MICRO_USD_PER_MILLION: "2000000",
  SPECTRA_MANAGED_GRADER_OUTPUT_MICRO_USD_PER_MILLION: "4000000",
  SPECTRA_MANAGED_GRADER_MAX_INPUT_TOKENS: "2048",
  SPECTRA_MANAGED_GRADER_MAX_OUTPUT_TOKENS: "128",
  SPECTRA_MANAGED_GRADER_MAX_PROMPT_CHARS: "4000",
  SPECTRA_MANAGED_GRADER_TIMEOUT_MS: "5000",
};

function databaseUrlFor(base: string, name: string): string {
  const url = new URL(base);
  url.pathname = `/${name}`;
  return url.toString();
}

async function startAckLossProxy(targetUrl: string): Promise<{
  url: string;
  dropNextSettleAck(): void;
  close(): Promise<void>;
}> {
  let dropSettleAck = false;
  const server: Server = createServer(async (request, response) => {
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(Buffer.from(chunk));
      const raw = Buffer.concat(chunks);
      const path = request.url ?? "/";
      const headers: Record<string, string> = {};
      for (const [name, value] of Object.entries(request.headers)) {
        if (!value || ["host", "content-length", "connection", "accept-encoding", "transfer-encoding"].includes(name.toLowerCase())) continue;
        headers[name] = Array.isArray(value) ? value.join(",") : value;
      }
      const upstream = await fetch(`${targetUrl}${path}`, {
        method: request.method,
        headers,
        ...(raw.length > 0 ? { body: raw } : {}),
      });
      const payload = Buffer.from(await upstream.arrayBuffer());
      const isSettle =
        (request.method ?? "GET") === "POST" &&
        path.startsWith("/internal/credits/reservations/") &&
        path.endsWith("/settle");
      if (isSettle && dropSettleAck) {
        dropSettleAck = false;
        response.destroy();
        return;
      }
      const responseHeaders: Record<string, string> = {};
      upstream.headers.forEach((value, name) => {
        if (name.toLowerCase() === "content-length" || name.toLowerCase() === "transfer-encoding") return;
        responseHeaders[name] = value;
      });
      response.writeHead(upstream.status, responseHeaders);
      response.end(payload);
    } catch (error) {
      if (!response.headersSent) {
        response.writeHead(502, { "content-type": "application/json" });
        response.end(JSON.stringify({ error: error instanceof Error ? error.message : "proxy error" }));
      } else {
        response.destroy();
      }
    }
  });
  server.on("clientError", () => undefined);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${address.port}`,
    dropNextSettleAck() { dropSettleAck = true; },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function startProviderFixture(options: { holdFirst?: boolean } = {}) {
  let calls = 0;
  let hold = options.holdFirst === true;
  let releaseHold: (() => void) | undefined;
  let resolveFirstRequest: (() => void) | undefined;
  const firstRequest = new Promise<void>((resolve) => { resolveFirstRequest = resolve; });
  const requests: Array<{ url: string; authorization?: string; body: Record<string, unknown> }> = [];
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString("utf8");
    const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    calls += 1;
    if (calls === 1) resolveFirstRequest?.();
    requests.push({
      url: request.url ?? "/",
      authorization: typeof request.headers.authorization === "string" ? request.headers.authorization : undefined,
      body,
    });
    if (hold && calls === 1) {
      await new Promise<void>((resolve) => { releaseHold = resolve; });
    }
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({
      id: `chatcmpl-pg-${calls}`,
      choices: [{ message: { role: "assistant", content: JSON.stringify({ score: 0.95, label: "pass", reason: "fixture ok" }) } }],
      usage: { prompt_tokens: 100, completion_tokens: 20 },
    }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  return {
    apiUrl: `http://127.0.0.1:${address.port}/v1`,
    requests,
    calls: () => calls,
    firstRequest,
    releaseHold() { releaseHold?.(); },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

const NEXUS_SESSION_ID = "11111111-1111-4111-8111-111111111111";
const NEXUS_RUN_ID = "22222222-2222-4222-8222-222222222222";
const NEXUS_AGENT_ID = "33333333-3333-4333-8333-333333333333";
const NEXUS_VERSION_ID = "44444444-4444-4444-8444-444444444444";
const NEXUS_DEPLOYMENT_ID = "55555555-5555-4555-8555-555555555555";
const CONNECTION_TOKEN = "nexus-secret-token-value-123456";

const TRAJECTORY_NDJSON = [
  {
    type: "meta",
    meta: {
      schema_version: "ATIF-v2.0",
      document_type: "trajectories",
      create_time: "2026-12-21T18:00:00.000Z",
    },
  },
  {
    type: "session",
    session_id: NEXUS_SESSION_ID,
    session: {
      start_time: "2026-12-21T18:00:00.000Z",
      end_time: "2026-12-21T18:00:01.000Z",
      final_metrics: {
        total_steps: 2,
        total_llm_calls: 1,
        total_input_tokens: 30,
        total_output_tokens: 10,
        total_cost_usd: 0.005,
        cost_source: "reported",
        total_duration_ms: 1000,
      },
    },
  },
  {
    type: "trajectory",
    trajectory_id: NEXUS_RUN_ID,
    session_id: NEXUS_SESSION_ID,
    trajectory: {
      status: "completed",
      start_time: "2026-12-21T18:00:00.000Z",
      end_time: "2026-12-21T18:00:01.000Z",
      step_count: 2,
      first_step_id: 1,
      agent: { name: "Nexus Test Agent", version: "3" },
      final_metrics: {
        total_steps: 2,
        total_llm_calls: 1,
        total_input_tokens: 30,
        total_output_tokens: 10,
        total_cost_usd: 0.005,
        cost_source: "reported",
        total_duration_ms: 1000,
      },
    },
  },
  {
    type: "step",
    trajectory_id: NEXUS_RUN_ID,
    session_id: NEXUS_SESSION_ID,
    step: {
      step_id: 1,
      event_ids: ["ev-1"],
      source: "user",
      start_time: "2026-12-21T18:00:00.000Z",
      end_time: "2026-12-21T18:00:00.000Z",
      content: [{ type: "text", text: "say hello" }],
    },
  },
  {
    type: "step",
    trajectory_id: NEXUS_RUN_ID,
    session_id: NEXUS_SESSION_ID,
    step: {
      step_id: 2,
      event_ids: ["ev-2", "ev-3", "ev-4"],
      source: "agent",
      start_time: "2026-12-21T18:00:00.200Z",
      end_time: "2026-12-21T18:00:00.800Z",
      model: { name: "served-model", provider: "openai" },
      content: [
        { type: "text", text: "done" },
        { type: "action", action_id: "call-1" },
      ],
      actions: [
        {
          action_id: "call-1",
          event_ids: ["ev-3", "ev-4"],
          type: "tool",
          name: "lookup_account",
          arguments: { account: "A-1" },
          output: [{ type: "data", data: { status: "active", note: CONNECTION_TOKEN } }],
          errored: false,
        },
      ],
      stop_reason: "tools",
      metrics: {
        input_tokens: 30,
        output_tokens: 10,
        cost_usd: 0.005,
        cost_source: "reported",
      },
    },
  },
]
  .map((record) => JSON.stringify(record))
  .join("\n") + "\n";

const EVENTS_NDJSON = [
  {
    type: "meta",
    meta: { schema_version: "ATIF-v2.0", document_type: "events", create_time: "2026-12-21T18:00:00.000Z" },
  },
  {
    type: "event",
    trajectory_id: NEXUS_RUN_ID,
    session_id: NEXUS_SESSION_ID,
    event: {
      event_id: "ev-1",
      timestamp: "2026-12-21T18:00:00.000Z",
      seq: 1,
      step: { source: "user", content: [{ type: "text", text: "say hello" }] },
    },
  },
]
  .map((record) => JSON.stringify(record))
  .join("\n") + "\n";

async function startMockNexus() {
  const requests: Array<{ method: string; url: string; body: Record<string, unknown> }> = [];
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString("utf8");
    let body: Record<string, unknown> = {};
    try {
      body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    } catch {
      body = {};
    }
    const url = request.url ?? "/";
    requests.push({ method: request.method ?? "GET", url, body });
    const json = (status: number, payload: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(payload));
    };
    if (url === "/health") return json(200, { status: "ok" });
    if (url === "/v1/auth/me") {
      if (request.headers.authorization !== `Bearer ${CONNECTION_TOKEN}`) return json(401, { error: { message: "unauthorized" } });
      return json(200, { tenantId: "tenant-1", principalId: "principal-1", role: "owner", serverVersion: "4.0.0" });
    }
    if (url === "/v1/agents" && request.method === "GET") {
      if (request.headers.authorization !== `Bearer ${CONNECTION_TOKEN}`) return json(401, { error: { message: "unauthorized" } });
      return json(200, {
        agents: [{ id: NEXUS_AGENT_ID, name: "Nexus Test Agent", latest_version: 3, latest_version_id: NEXUS_VERSION_ID, deployment_id: NEXUS_DEPLOYMENT_ID }],
      });
    }
    if (url === `/v1/agents/${NEXUS_AGENT_ID}` && request.method === "GET") {
      if (request.headers.authorization !== `Bearer ${CONNECTION_TOKEN}`) return json(401, { error: { message: "unauthorized" } });
      return json(200, {
        agent: { id: NEXUS_AGENT_ID, name: "Nexus Test Agent" },
        versions: [
          { id: NEXUS_VERSION_ID, version: 3, published: true, config: { model: { model: "served-model" } } },
          { id: "66666666-6666-4666-8666-666666666666", version: 2, published: true, config: {} },
        ],
        deployments: [
          { id: NEXUS_DEPLOYMENT_ID, name: "prod", version_id: NEXUS_VERSION_ID },
          { id: "77777777-7777-4777-8777-777777777777", name: "old", version_id: "66666666-6666-4666-8666-666666666666" },
        ],
      });
    }
    if (url === "/v1/sessions" && request.method === "POST") {
      return json(200, { sessionId: NEXUS_SESSION_ID, deploymentId: NEXUS_DEPLOYMENT_ID, activeAgentId: NEXUS_AGENT_ID });
    }
    if (url === `/v1/sessions/${NEXUS_SESSION_ID}/messages` && request.method === "POST") {
      return json(200, { runId: NEXUS_RUN_ID, status: "completed" });
    }
    if (url === `/v1/runs/${NEXUS_RUN_ID}` && request.method === "GET") {
      return json(200, {
        run: {
          id: NEXUS_RUN_ID,
          session_id: NEXUS_SESSION_ID,
          status: "completed",
          output: { output: "done" },
          input: { model: "served-model" },
        },
        events: [
          { type: "model.started", data: { turn: 1, attempt: 1 } },
          { type: "model.completed", data: { turn: 1 } },
          {
            type: "tool.requested",
            data: { callId: "call-1", toolName: "lookup_account", arguments: { account: "A-1" } },
          },
          {
            type: "tool.completed",
            data: { callId: "call-1", toolName: "lookup_account", result: { status: "active" }, isError: false },
          },
          {
            type: "turn.completed",
            data: { usage: { inputTokens: 30, outputTokens: 10, totalTokens: 40, costUsd: 0.005, costSource: "reported" } },
          },
        ],
      });
    }
    if (url === `/v1/runs/${NEXUS_RUN_ID}/trajectory?format=atif-v2`) {
      response.writeHead(200, { "content-type": "application/x-ndjson" });
      response.end(TRAJECTORY_NDJSON);
      return;
    }
    if (url === `/v1/runs/${NEXUS_RUN_ID}/trajectory?format=atif-v2-events`) {
      response.writeHead(200, { "content-type": "application/x-ndjson" });
      response.end(EVENTS_NDJSON);
      return;
    }
    if (url === `/v1/sessions/${NEXUS_SESSION_ID}?limit=500`) {
      return json(200, {
        messages: [
          { role: "user", content: "say hello" },
          { role: "assistant", content: "done" },
        ],
      });
    }
    return json(404, { error: { message: `unexpected ${request.method} ${url}` } });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("mock server port missing");
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}



interface RealStack {
  admin: Client;
  spectraPool: Pool;
  billingPool: Pool;
  store: PostgresSpectraStore;
  billing: BillingClient;
  billingAuthority: number;
  app: Awaited<ReturnType<typeof buildSpectraApp>>;
  config: ReturnType<typeof loadSpectraConfig>;
  cleanup: () => Promise<void>;
}

async function startRealStack(input: {
  label: string;
  providerApiUrl: string;
  spectraDatabase?: string;
  billingDatabase?: string;
}): Promise<RealStack> {
  assert.ok(baseDatabaseUrl);
  const admin = new Client({ connectionString: baseDatabaseUrl });
  await admin.connect();
  const suffix = randomBytes(5).toString("hex");
  const spectraDatabase = input.spectraDatabase ?? `spectra_managed_${input.label}_${suffix}`;
  const billingDatabase = input.billingDatabase ?? `billing_managed_${input.label}_${suffix}`;
  let spectraPool: Pool | null = null;
  let billingPool: Pool | null = null;
  let billingApp: Awaited<ReturnType<typeof buildBillingApi>> | null = null;
  let proxy: Awaited<ReturnType<typeof startAckLossProxy>> | null = null;
  try {
    if (!input.spectraDatabase) await admin.query(`CREATE DATABASE "${spectraDatabase}"`);
    if (!input.billingDatabase) await admin.query(`CREATE DATABASE "${billingDatabase}"`);
    const spectraUrl = databaseUrlFor(baseDatabaseUrl, spectraDatabase);
    const billingUrl = databaseUrlFor(baseDatabaseUrl, billingDatabase);
    await migrateBilling(billingUrl);
    await seedBilling(billingUrl);
    billingPool = createBillingPool(billingUrl);
    const billingConfig = loadBillingConfig({
      NODE_ENV: "test",
      BILLING_DATABASE_URL: billingUrl,
      BILLING_INTERNAL_SECRET: INTERNAL_SECRET,
      BILLING_SNAPSHOT_SECRET: SNAPSHOT_SECRET,
      BILLING_RETURN_ORIGINS: "http://localhost:3000",
      PAYSTACK_MODE: "test",
      BILLING_FREE_PLAN_KEY: "kasitek-free",
      BILLING_TAX_RATE_BPS: "0",
      BILLING_PROMO_DAILY_MICRO_USD: "100000000",
    });
    billingApp = await buildBillingApi(billingPool, billingConfig);
    await billingApp.listen({ host: "127.0.0.1", port: 0 });
    const billingAddress = billingApp.server.address() as AddressInfo;
    proxy = await startAckLossProxy(`http://127.0.0.1:${billingAddress.port}`);
    const billing = new BillingClient({
      url: proxy.url,
      secret: INTERNAL_SECRET,
      snapshotSecret: SNAPSHOT_SECRET,
      product: "spectra",
      timeoutMs: 5_000,
    });
    spectraPool = new Pool({ connectionString: spectraUrl, max: 8 });
    spectraPool.on("error", () => undefined);
    await runMigrations(spectraPool, schemaDirectory);
    const store = new PostgresSpectraStore(spectraPool);
    const artifactDir = await mkdtemp(join(tmpdir(), "spectra-managed-pg-"));
    const config = loadSpectraConfig({
      NODE_ENV: "test",
      SPECTRA_STORE: "postgres",
      SPECTRA_DATABASE_URL: spectraUrl,
      SPECTRA_SECRET_KEY: TEST_SECRET_KEY,
      ...TEST_ORY_ENV,
      SPECTRA_ARTIFACT_DIR: artifactDir,
      SPECTRA_ALLOW_HTTP_TARGETS: "true",
      SPECTRA_ALLOW_PRIVATE_TARGETS: "true",
      BILLING_SERVICE_URL: proxy.url,
      BILLING_SERVICE_SECRET: INTERNAL_SECRET,
      BILLING_SNAPSHOT_SECRET: SNAPSHOT_SECRET,
      SPECTRA_MANAGED_GRADER_API_URL: input.providerApiUrl,
      SPECTRA_MANAGED_GRADER_API_KEY: PROVIDER_KEY,
      SPECTRA_MANAGED_GRADER_MODEL: PROVIDER_MODEL,
      ...PROVIDER_RATES,
    });
    const app = await buildSpectraApp({ config, store });
    await app.ready();
    const p = proxy;
    return {
      admin,
      spectraPool,
      billingPool,
      store,
      billing,
      billingAuthority: billingAddress.port,
      app,
      config,
      cleanup: async () => {
        await app.close().catch(() => undefined);
        await p.close().catch(() => undefined);
        await billingApp?.close().catch(() => undefined);
        await billingPool?.end().catch(() => undefined);
        await spectraPool?.end().catch(() => undefined);
        if (!input.billingDatabase) {
          await admin.query(`DROP DATABASE IF EXISTS "${billingDatabase}" WITH (FORCE)`).catch(() => undefined);
        }
        if (!input.spectraDatabase) {
          await admin.query(`DROP DATABASE IF EXISTS "${spectraDatabase}" WITH (FORCE)`).catch(() => undefined);
        }
        await admin.end().catch(() => undefined);
      },
      proxy: p,
    } as RealStack & { proxy: Awaited<ReturnType<typeof startAckLossProxy>> };
  } catch (error) {
    await proxy?.close().catch(() => undefined);
    await billingApp?.close().catch(() => undefined);
    await billingPool?.end().catch(() => undefined);
    await spectraPool?.end().catch(() => undefined);
    await admin.end().catch(() => undefined);
    throw error;
  }
}

const POLICY = { allowHttpTargets: true, allowPrivateTargets: true, timeoutMs: 10_000 };

async function workerOptionsFor(stack: RealStack, provider: Awaited<ReturnType<typeof startProviderFixture>>) {
  const secretKey = decodeSecretKey(TEST_SECRET_KEY);
  return {
    store: stack.store,
    policy: POLICY,
    billing: stack.billing,
    markupBps: 1500,
    managedGrader: stack.config.managedGrader,
    resolveConnection: (workspaceId: string, connectionId: string) =>
      resolveAgentConnectionCredential(stack.store, secretKey, workspaceId, connectionId),
    lookupImpl: async () => [{ address: "127.0.0.1", family: 4 }],
  };
}


test(
  "real route -> Nexus worker -> provider fixture -> real Billing API/PostgreSQL bills one 15% grader charge, keeps Nexus target zero-debit, and recovers ack loss without provider repeat",
  { skip, timeout: 90_000 },
  async () => {
    if (!baseDatabaseUrl) return;
    const provider = await startProviderFixture();
    const nexus = await startMockNexus();
    let stack: (RealStack & { proxy: Awaited<ReturnType<typeof startAckLossProxy>> }) | null = null;
    try {
      stack = (await startRealStack({ label: "nexus", providerApiUrl: provider.apiUrl })) as RealStack & {
        proxy: Awaited<ReturnType<typeof startAckLossProxy>>;
      };
      const { app, store, billing, billingPool, config } = stack;
      const email = `managed-nexus-${randomBytes(4).toString("hex")}@example.test`;
      const { body } = await session(app, email, "Managed Nexus");
      const workspaceId = body.workspaces[0]!.id as string;
      const headers = as(email, "Managed Nexus");
      const base = `/api/workspaces/${workspaceId}`;
      await billing.ensureAccount({ tenantId: workspaceId, name: "Managed Nexus Spectra", billingEmail: email });
      const wallet = async () => {
        const row = await billingPool.query<{ id: string }>(
          `SELECT billing_account_id AS id FROM billing.account_links
            WHERE product='spectra' AND tenant_id=$1 AND status='active'`,
          [workspaceId],
        );
        const accountId = row.rows[0]!.id;
        const walletRow = await billingPool.query<{ balance: string; reserved_balance: string }>(
          `SELECT balance::text, reserved_balance::text FROM billing.credit_accounts WHERE billing_account_id=$1`,
          [accountId],
        );
        return {
          accountId,
          balance: BigInt(walletRow.rows[0]!.balance),
          reserved: BigInt(walletRow.rows[0]!.reserved_balance),
        };
      };
      const walletBefore = await wallet();
      assert.ok(walletBefore.balance >= 100_000n);

      const connectionResponse = await app.inject({
        method: "POST",
        url: `${base}/connections/agent-servers`,
        headers,
        payload: { baseUrl: nexus.baseUrl, apiKey: CONNECTION_TOKEN, label: "Local Nexus" },
      });
      assert.equal(connectionResponse.statusCode, 201, connectionResponse.body);
      const connection = connectionResponse.json().connection;
      const targetResponse = await app.inject({
        method: "POST",
        url: `${base}/targets`,
        headers,
        payload: {
          name: "Nexus support agent",
          kind: "nexus",
          config: {
            connectionId: connection.id,
            agentId: NEXUS_AGENT_ID,
            versionId: NEXUS_VERSION_ID,
            deploymentId: NEXUS_DEPLOYMENT_ID,
            model: "requested-model",
            timeoutMs: 5000,
          },
        },
      });
      assert.equal(targetResponse.statusCode, 201, targetResponse.body);
      const target = targetResponse.json().target;
      const suiteResponse = await app.inject({
        method: "POST",
        url: `${base}/suites`,
        headers,
        payload: {
          name: "Managed Nexus rubric suite",
          tasks: [{
            id: "case-0",
            title: "Case 0",
            turns: [{ content: "say hello" }],
            graders: [{ type: "llm_rubric", rubric: "The output must be done.", min: 0.8, label: "managed rubric" }],
            requirementIds: [],
          }],
        },
      });
      assert.equal(suiteResponse.statusCode, 201, suiteResponse.body);
      const suite = suiteResponse.json().suite;
      const runResponse = await app.inject({
        method: "POST",
        url: `${base}/runs`,
        headers,
        payload: { suiteId: suite.id, targetId: target.id },
      });
      assert.equal(runResponse.statusCode, 201, runResponse.body);
      const run = runResponse.json().run;

      stack.proxy.dropNextSettleAck();
      const options = await workerOptionsFor(stack, provider);
      const claimed = await runWorkerOnce({ ...options, workerId: "managed-nexus-worker" });
      assert.equal(claimed, true);
      assert.equal(provider.calls(), 1);
      const providerRequest = provider.requests[0]!;
      assert.equal(providerRequest.url, "/v1/chat/completions");
      assert.equal(providerRequest.authorization, `Bearer ${PROVIDER_KEY}`);
      assert.equal(providerRequest.body.model, PROVIDER_MODEL);
      assert.equal(providerRequest.body.max_tokens, 128);
      const messages = providerRequest.body.messages as Array<{ role: string; content: string }>;
      assert.match(messages[0]!.content, /The output must be done\./);
      assert.match(messages[1]!.content, /done/);

      const reference = `spectra:grader:${run.id}:case-0:1:primary`;
      const pendingDetail = (await app.inject({ method: "GET", url: `${base}/runs/${run.id}`, headers })).json();
      assert.equal(pendingDetail.run.status, "completed");
      assert.equal(pendingDetail.trials[0].status, "passed");
      const pendingTrialId = pendingDetail.trials[0].id as string;
      const actualReference = `spectra:grader:${run.id}:${pendingTrialId}:primary`;
      void reference;
      const pendingOp = await store.getBillingOperation(actualReference);
      assert.equal(pendingOp?.status, "settlement_pending");
      assert.equal(pendingOp?.reservedMicroUsd, "5300");
      assert.equal(pendingDetail.run.billedMicroUsd, "0");
      assert.equal(pendingDetail.run.reservedBilledMicroUsd, "5300");
      assert.equal(pendingDetail.run.costUsd, 0.005);
      assert.equal(provider.calls(), 1);

      const walletAfterCommit = await wallet();
      assert.equal(walletAfterCommit.balance, walletBefore.balance - 322n);
      assert.equal(walletAfterCommit.reserved, 0n);
      const ledgerBefore = await billingPool.query<{ amount: string; reference: string }>(
        `SELECT amount::text, reference FROM billing.credit_ledger
          WHERE account_id=(SELECT id FROM billing.credit_accounts WHERE billing_account_id=$1) AND type='debit'`,
        [walletBefore.accountId],
      );
      assert.equal(ledgerBefore.rows.length, 1);
      assert.equal(ledgerBefore.rows[0]!.amount, "-322");
      assert.equal(ledgerBefore.rows[0]!.reference, actualReference);

      // Restart the worker: startup recovery replays the original settlement
      // acknowledgement without repeating the provider request or debit.
      const recovered = await runWorkerOnce({ ...options, workerId: "managed-nexus-worker-restarted" });
      assert.equal(recovered, false);
      assert.equal(provider.calls(), 1);
      const settledOp = await store.getBillingOperation(actualReference);
      assert.equal(settledOp?.status, "settled");
      assert.equal(settledOp?.billedMicroUsd, "322");
      assert.equal((settledOp?.receipt as Record<string, unknown>)?.replayed, true);
      assert.equal((settledOp?.receipt as Record<string, unknown>)?.chargedMicroUsd, "322");
      const walletAfterRecovery = await wallet();
      assert.equal(walletAfterRecovery.balance, walletBefore.balance - 322n);
      assert.equal(walletAfterRecovery.reserved, 0n);
      const ledgerAfter = await billingPool.query<{ amount: string; reference: string }>(
        `SELECT amount::text, reference FROM billing.credit_ledger
          WHERE account_id=(SELECT id FROM billing.credit_accounts WHERE billing_account_id=$1) AND type='debit'`,
        [walletBefore.accountId],
      );
      assert.equal(ledgerAfter.rows.length, 1);
      const usageRows = await billingPool.query<{ quantity: string; credits_charged: string }>(
        `SELECT quantity::text, credits_charged::text FROM billing.usage_events
          WHERE billing_account_id=$1 AND meter_key='spectra_ai_cost'`,
        [walletBefore.accountId],
      );
      assert.equal(usageRows.rows.length, 1);
      assert.equal(Number(usageRows.rows[0]!.quantity), 322);
      assert.equal(usageRows.rows[0]!.credits_charged, "322");

      const finalDetail = (await app.inject({ method: "GET", url: `${base}/runs/${run.id}`, headers })).json();
      assert.equal(finalDetail.run.billedMicroUsd, "322");
      assert.equal(finalDetail.run.reservedBilledMicroUsd, "0");
      assert.equal(finalDetail.run.costUsd, 0.005);
      const targetBilling = finalDetail.trials[0].billing.find((entry: any) => entry.operationKind === "target");
      assert.equal(targetBilling.chargeOwner, "none");
      assert.equal(targetBilling.fundingSource, "external");
      assert.equal(targetBilling.status, "not_billable");
      assert.equal(targetBilling.upstreamChargeReference, `nexus:run:${NEXUS_RUN_ID}`);
      const graderBilling = finalDetail.trials[0].billing.find((entry: any) => entry.operationKind === "grader");
      assert.equal(graderBilling.chargeOwner, "spectra");
      assert.equal(graderBilling.fundingSource, "spectra_managed");
      assert.equal(graderBilling.status, "settled");
      assert.equal(graderBilling.billedMicroUsd, "322");
      assert.equal(graderBilling.actualBaseMicroUsd, "280");
      const resultRecord = await store.getWorkflow(workspaceId, "managed_grader_results", actualReference);
      assert.equal(resultRecord?.data.status, "completed");
      assert.equal(finalDetail.run.status, "completed");
    } finally {
      await stack?.cleanup().catch(() => undefined);
      await nexus.close().catch(() => undefined);
      await provider.close().catch(() => undefined);
    }
  },
);

test(
  "real Billing/PostgreSQL crash after provider result persistence before settlement intent recovers original in-flight operation on worker restart with one charge, one usage row and no provider repeat",
  { skip, timeout: 90_000 },
  async () => {
    if (!baseDatabaseUrl) return;
    const provider = await startProviderFixture();
    let stack: RealStack | null = null;
    try {
      stack = await startRealStack({ label: "crash", providerApiUrl: provider.apiUrl });
      const { app, store, billing, billingPool } = stack;
      const email = `managed-crash-${randomBytes(4).toString("hex")}@example.test`;
      const { body } = await session(app, email, "Managed Crash");
      const workspaceId = body.workspaces[0]!.id as string;
      const headers = as(email, "Managed Crash");
      const base = `/api/workspaces/${workspaceId}`;
      await billing.ensureAccount({ tenantId: workspaceId, name: "Managed Crash Spectra", billingEmail: email });
      const wallet = async () => {
        const row = await billingPool.query<{ id: string }>(
          `SELECT billing_account_id AS id FROM billing.account_links
            WHERE product='spectra' AND tenant_id=$1 AND status='active'`,
          [workspaceId],
        );
        const accountId = row.rows[0]!.id;
        const walletRow = await billingPool.query<{ balance: string; reserved_balance: string }>(
          `SELECT balance::text, reserved_balance::text FROM billing.credit_accounts WHERE billing_account_id=$1`,
          [accountId],
        );
        return {
          accountId,
          balance: BigInt(walletRow.rows[0]!.balance),
          reserved: BigInt(walletRow.rows[0]!.reserved_balance),
        };
      };
      const walletBefore = await wallet();
      assert.ok(walletBefore.balance >= 100_000n);

      const suiteResponse = await app.inject({
        method: "POST",
        url: `${base}/suites`,
        headers,
        payload: {
          name: "Crash recovery rubric suite",
          tasks: [{
            id: "case-0",
            title: "Case 0",
            turns: [{ content: "say hello" }],
            graders: [{ type: "llm_rubric", rubric: "The output must be ok.", min: 0.8 }],
            requirementIds: [],
          }],
        },
      });
      assert.equal(suiteResponse.statusCode, 201, suiteResponse.body);
      const suite = suiteResponse.json().suite;
      const targetResponse = await app.inject({
        method: "POST",
        url: `${base}/targets`,
        headers,
        payload: { name: "Fixture target", kind: "fixture", config: { variant: "good" } },
      });
      assert.equal(targetResponse.statusCode, 201, targetResponse.body);
      const target = targetResponse.json().target;
      const runResponse = await app.inject({
        method: "POST",
        url: `${base}/runs`,
        headers,
        payload: { suiteId: suite.id, targetId: target.id },
      });
      assert.equal(runResponse.statusCode, 201, runResponse.body);
      const run = runResponse.json().run;
      const trial = await store.claimNextTrial("managed-crash-worker", 60_000);
      assert.ok(trial);
      assert.equal(trial.runId, run.id);
      const reference = `spectra:grader:${run.id}:${trial.id}:primary`;
      const tenantId = await store.getBillingTenantId(workspaceId);
      const request = {
        rubric: "The output must be ok.",
        output: "ok",
        transcriptDigest: sha256Json([
          { role: "user", content: "say hello" },
          { role: "assistant", content: "ok" },
        ] as never),
      };
      const crashedProvider = createManagedGraderProvider({
        config: stack.config.managedGrader!,
        store,
        billing,
        markupBps: 1500,
        tenantId,
        workspaceId,
        runId: run.id,
        trialId: trial.id,
        keys: ["primary"],
        faultInjection: {
          afterProviderResultPersistedBeforeIntent: () => {
            throw new Error("simulated worker process crash after result persistence before settlement intent");
          },
        },
      });
      await assert.rejects(
        crashedProvider.judge(request),
        /simulated worker process crash after result persistence before settlement intent/,
      );
      assert.equal(provider.calls(), 1);
      const crashedOp = await store.getBillingOperation(reference);
      assert.equal(crashedOp?.status, "in_flight");
      assert.equal(crashedOp?.reservedMicroUsd, "5300");
      const persisted = await store.getWorkflow(workspaceId, "managed_grader_results", reference);
      assert.equal(persisted?.data.status, "completed");
      assert.equal((persisted?.data.usage as Record<string, unknown>).promptTokens, 100);
      assert.equal((persisted?.data.usage as Record<string, unknown>).completionTokens, 20);
      const walletAfterCrash = await wallet();
      assert.equal(walletAfterCrash.balance, walletBefore.balance);
      assert.equal(walletAfterCrash.reserved, walletBefore.reserved + 5300n);

      // Simulate worker process loss: expire the dead lease so a fresh worker
      // can claim the queued trial and replay the persisted judge result.
      assert.equal(await store.expireLeases(new Date(Date.now() + 120_000), 3), 1);
      const restartedOptions = await workerOptionsFor(stack, provider);
      const restarted = await runWorkerOnce({
        ...restartedOptions,
        workerId: "managed-crash-worker-restarted",
        // Current worker config is deliberately different: recovery must use
        // the original operation markup and recorded bounds/rates.
        markupBps: 5000,
        managedGrader: {
          ...stack.config.managedGrader!,
          inputMicroUsdPerMillion: 9_000_000,
          outputMicroUsdPerMillion: 9_000_000,
        },
      });
      assert.equal(restarted, true);
      assert.equal(provider.calls(), 1, "worker restart must replay the cached result without provider HTTP");

      const settledOp = await store.getBillingOperation(reference);
      assert.equal(settledOp?.status, "settled");
      assert.equal(settledOp?.billedMicroUsd, "322");
      assert.equal(settledOp?.actualBaseMicroUsd, "280");
      assert.equal(settledOp?.markupBps, 1500);
      const walletAfterRestart = await wallet();
      assert.equal(walletAfterRestart.balance, walletBefore.balance - 322n);
      assert.equal(walletAfterRestart.reserved, walletBefore.reserved);
      const ledgerRows = await billingPool.query<{ amount: string; reference: string }>(
        `SELECT amount::text, reference FROM billing.credit_ledger
          WHERE account_id=(SELECT id FROM billing.credit_accounts WHERE billing_account_id=$1) AND type='debit'`,
        [walletBefore.accountId],
      );
      assert.equal(ledgerRows.rows.length, 1);
      assert.equal(ledgerRows.rows[0]!.amount, "-322");
      assert.equal(ledgerRows.rows[0]!.reference, reference);
      const usageRows = await billingPool.query<{ quantity: string; credits_charged: string }>(
        `SELECT quantity::text, credits_charged::text FROM billing.usage_events
          WHERE billing_account_id=$1 AND meter_key='spectra_ai_cost'`,
        [walletBefore.accountId],
      );
      assert.equal(usageRows.rows.length, 1);
      assert.equal(Number(usageRows.rows[0]!.quantity), 322);
      assert.equal(usageRows.rows[0]!.credits_charged, "322");

      const detail = (await app.inject({ method: "GET", url: `${base}/runs/${run.id}`, headers })).json();
      assert.equal(detail.run.status, "completed");
      assert.equal(detail.run.billedMicroUsd, "322");
      assert.equal(detail.run.reservedBilledMicroUsd, "0");
      assert.equal(detail.trials[0].status, "passed");
      const graderBilling = detail.trials[0].billing.find((entry: any) => entry.operationKind === "grader");
      assert.equal(graderBilling.status, "settled");
      assert.equal(graderBilling.billedMicroUsd, "322");
      assert.equal(graderBilling.actualBaseMicroUsd, "280");
    } finally {
      await stack?.cleanup().catch(() => undefined);
      await provider.close().catch(() => undefined);
    }
  },
);

test(
  "real route parallel managed grader calls admit one last-budget winner atomically and reject insufficient budget before provider HTTP",
  { skip, timeout: 90_000 },
  async () => {
    if (!baseDatabaseUrl) return;
    const provider = await startProviderFixture({ holdFirst: true });
    let stack: (RealStack & { proxy: Awaited<ReturnType<typeof startAckLossProxy>> }) | null = null;
    try {
      stack = (await startRealStack({ label: "budget", providerApiUrl: provider.apiUrl })) as RealStack & {
        proxy: Awaited<ReturnType<typeof startAckLossProxy>>;
      };
      const { app, store, billing, billingPool, config } = stack;
      const email = `managed-budget-${randomBytes(4).toString("hex")}@example.test`;
      const { body } = await session(app, email, "Managed Budget");
      const workspaceId = body.workspaces[0]!.id as string;
      const headers = as(email, "Managed Budget");
      const base = `/api/workspaces/${workspaceId}`;
      await billing.ensureAccount({ tenantId: workspaceId, name: "Managed Budget Spectra", billingEmail: email });
      await store.updateWorkspace(workspaceId, {
        limits: { maxCasesPerRun: 10, maxConcurrentRuns: 4, maxCostUsd: 0.0053, maxRunsPerDay: 10 },
      });
      const suiteResponse = await app.inject({
        method: "POST",
        url: `${base}/suites`,
        headers,
        payload: {
          name: "Parallel rubric suite",
          tasks: [
            {
              id: "case-0",
              title: "Case 0",
              turns: [{ content: "input zero" }],
              graders: [{ type: "llm_rubric", rubric: "Output must be ok.", min: 0.8 }],
              requirementIds: [],
            },
            {
              id: "case-1",
              title: "Case 1",
              turns: [{ content: "input one" }],
              graders: [{ type: "llm_rubric", rubric: "Output must be ok.", min: 0.8 }],
              requirementIds: [],
            },
          ],
        },
      });
      assert.equal(suiteResponse.statusCode, 201, suiteResponse.body);
      const suite = suiteResponse.json().suite;
      const targetResponse = await app.inject({
        method: "POST",
        url: `${base}/targets`,
        headers,
        payload: { name: "Fixture target", kind: "fixture", config: { variant: "good" } },
      });
      assert.equal(targetResponse.statusCode, 201, targetResponse.body);
      const target = targetResponse.json().target;
      const runResponse = await app.inject({
        method: "POST",
        url: `${base}/runs`,
        headers,
        payload: { suiteId: suite.id, targetId: target.id, concurrency: 2 },
      });
      assert.equal(runResponse.statusCode, 201, runResponse.body);
      const run = runResponse.json().run;
      const options = await workerOptionsFor(stack, provider);
      const firstWorker = runWorkerOnce({ ...options, workerId: "managed-budget-a" });
      const secondWorker = runWorkerOnce({ ...options, workerId: "managed-budget-b" });
      await Promise.race([
        provider.firstRequest,
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("provider request did not start")), 10_000)),
      ]);
      // Wait until the losing trial has failed admission while the winner's
      // provider request is still held open.
      const deadline = Date.now() + 10_000;
      let losingTrial: any;
      while (Date.now() < deadline) {
        const trials = await store.getTrials(run.id);
        losingTrial = trials.find((trial) => ["failed", "error"].includes(trial.status));
        if (losingTrial) break;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      assert.ok(losingTrial, "one parallel trial must fail admission while the winner holds the budget");
      assert.equal(provider.calls(), 1, "losing trial must be rejected before provider HTTP");
      const losingMessage = String(
        losingTrial.grades?.[0]?.message ?? losingTrial.canonical?.trial?.grades?.[0]?.message ?? "",
      );
      assert.match(losingMessage, /run budget cannot admit|cannot admit/i);
      provider.releaseHold();
      await Promise.all([firstWorker, secondWorker]);
      assert.equal(provider.calls(), 1);
      const detail = (await app.inject({ method: "GET", url: `${base}/runs/${run.id}`, headers })).json();
      assert.equal(detail.run.status, "completed");
      const statuses = detail.trials.map((trial: any) => trial.status).sort();
      assert.deepEqual(statuses, ["failed", "passed"]);
      assert.equal(detail.run.billedMicroUsd, "322");
      assert.equal(detail.run.reservedBilledMicroUsd, "0");
      const operations = await store.listBillingOperationsForRun(run.id);
      assert.equal(operations.length, 1);
      assert.equal(operations[0]!.status, "settled");
      const ledger = await billingPool.query<{ amount: string }>(
        `SELECT amount::text FROM billing.credit_ledger
          WHERE account_id=(SELECT id FROM billing.credit_accounts WHERE billing_account_id=(
            SELECT billing_account_id FROM billing.account_links WHERE product='spectra' AND tenant_id=$1 AND status='active'
          )) AND type='debit'`,
        [workspaceId],
      );
      assert.equal(ledger.rows.length, 1);
      assert.equal(ledger.rows[0]!.amount, "-322");

      // Insufficient run budget is rejected before provider HTTP and creates no hold.
      await store.updateWorkspace(workspaceId, { limits: { maxCostUsd: 0.001 } });
      const insufficientSuite = await app.inject({
        method: "POST",
        url: `${base}/suites`,
        headers,
        payload: {
          name: "Insufficient budget suite",
          tasks: [{
            id: "case-0",
            title: "Case 0",
            turns: [{ content: "insufficient" }],
            graders: [{ type: "llm_rubric", rubric: "Output must be ok.", min: 0.8 }],
            requirementIds: [],
          }],
        },
      });
      assert.equal(insufficientSuite.statusCode, 201, insufficientSuite.body);
      const insufficientRunResponse = await app.inject({
        method: "POST",
        url: `${base}/runs`,
        headers,
        payload: { suiteId: insufficientSuite.json().suite.id, targetId: target.id },
      });
      assert.equal(insufficientRunResponse.statusCode, 201, insufficientRunResponse.body);
      const insufficientRun = insufficientRunResponse.json().run;
      const callsBefore = provider.calls();
      await runWorkerOnce({ ...options, workerId: "managed-budget-insufficient" });
      assert.equal(provider.calls(), callsBefore, "insufficient run budget must not call provider");
      const insufficientDetail = (await app.inject({ method: "GET", url: `${base}/runs/${insufficientRun.id}`, headers })).json();
      const message = String(
        insufficientDetail.trials[0].grades?.[0]?.message ??
          insufficientDetail.trials[0].canonical?.trial?.grades?.[0]?.message ?? "",
      );
      assert.match(message, /run budget cannot admit/i);
      assert.equal((await store.listBillingOperationsForRun(insufficientRun.id)).length, 0);
      assert.equal(insufficientDetail.run.billedMicroUsd, "0");
      assert.equal(insufficientDetail.run.reservedBilledMicroUsd, "0");
    } finally {
      provider.releaseHold();
      await stack?.cleanup().catch(() => undefined);
      await provider.close().catch(() => undefined);
    }
  },
);
