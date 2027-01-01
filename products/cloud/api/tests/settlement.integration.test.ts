import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import { createServer as createNetServer } from "node:net";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { Pool } from "pg";
import type { CloudWorkspace } from "@kasitek-labs/contracts";
import { createAdminAuthority } from "@kasitek-labs/server-support/admin-authority";
import { buildCloudApp } from "../src/app.js";
import { runMigrations } from "../src/db/migrate.js";
import { schemaDirectory } from "../src/store/index.js";
import { PostgresCloudStore } from "../src/store/postgres.js";
import { createCloudBillingClient } from "../src/billing/client.js";
import { runSettlementWorker } from "../src/billing/settlement-worker.js";
import type { FetchLike } from "../src/hosts/verify.js";
import { sessionHeaders, testConfig } from "./helpers.js";

const cloudDatabaseUrl = process.env.CLOUD_TEST_DATABASE_URL ?? null;
const billingDatabaseUrl = process.env.CLOUD_SETTLEMENT_BILLING_DATABASE_URL ?? null;
const skip =
  cloudDatabaseUrl && billingDatabaseUrl
    ? false
    : "Set CLOUD_TEST_DATABASE_URL and CLOUD_SETTLEMENT_BILLING_DATABASE_URL to disposable PostgreSQL databases";

const INTERNAL_SECRET = "cloud-settlement-internal-secret-0000000000";
const SNAPSHOT_SECRET = "cloud-settlement-snapshot-secret-0000000000";
const ADMIN_SECRET = "cloud-settlement-admin-secret-000000000000";
const FREE_KEY = "sk-or-v1-free-secret-sentinel";
const PAID_KEY = "sk-or-v1-paid-secret-sentinel";
const EVALUATION_MODEL = "deepseek/deepseek-v4.1-flash-1214";
const ORIGIN = "http://localhost:3000";
const PROMPT_SENTINEL = "INTEGRATION_PROMPT_SENTINEL";

const CATALOG = {
  data: [
    {
      id: "openrouter/free",
      name: "Free Models Router",
      pricing: { prompt: "0", completion: "0" },
      architecture: { output_modalities: ["text"] },
      context_length: 200_000,
    },
    {
      id: EVALUATION_MODEL,
      name: "DeepSeek: DeepSeek V4.1 Flash 1214",
      pricing: { prompt: "0.00000002", completion: "0.0000001" },
      architecture: { output_modalities: ["text"] },
      context_length: 1_048_576,
    },
  ],
};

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

function waitForHttp(url: string, child: ChildProcess, logs: string[], timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  return (async () => {
    let lastError = "";
    while (Date.now() < deadline) {
      if (child.exitCode !== null) {
        throw new Error(`Billing API exited ${child.exitCode}\n${logs.join("").slice(-4000)}`);
      }
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(1000) });
        if (response.ok) return;
        lastError = `HTTP ${response.status}`;
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
      }
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    throw new Error(`Billing API did not become ready (${lastError})\n${logs.join("").slice(-4000)}`);
  })();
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

interface BillingStack {
  url: string;
  proxyUrl: string;
  child: ChildProcess;
  setProxyMode: (
    mode:
      | "normal"
      | "ack_loss_once"
      | "unavailable"
      | "count_ack_loss_once"
      | "count_unavailable",
  ) => void;
  close: () => Promise<void>;
}

async function startBillingStack(): Promise<BillingStack> {
  if (!billingDatabaseUrl) throw new Error("Billing database URL is required");
  const billingRoot = fileURLToPath(new URL("../../../../services/billing/", import.meta.url));
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const env = {
    ...process.env,
    NODE_ENV: "test",
    CI: "true",
    BILLING_DATABASE_URL: billingDatabaseUrl,
    BILLING_HOST: "127.0.0.1",
    BILLING_PORT: String(port),
    BILLING_PUBLIC_URL: url,
    BILLING_RETURN_ORIGINS: ORIGIN,
    BILLING_INTERNAL_SECRET: INTERNAL_SECRET,
    BILLING_SNAPSHOT_SECRET: SNAPSHOT_SECRET,
    KASITEK_ADMIN_SERVICE_SECRET: ADMIN_SECRET,
    BILLING_ADMIN_AUDIENCE: "billing",
    PAYSTACK_MODE: "test",
    BILLING_PROMO_DAILY_MICRO_USD: "100000000",
  };
  for (const script of ["src/migrate-main.ts", "src/seed-main.ts", "src/apply-plans.ts"]) {
    const extra =
      script === "src/apply-plans.ts"
        ? { BILLING_PLAN_CODES_JSON: JSON.stringify({ "kasitek-starter": "PLN_TEST_STARTER" }) }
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
  const logs: string[] = [];
  const child = spawn(process.execPath, ["--import", "tsx", "src/api-main.ts"], {
    cwd: billingRoot,
    env,
  });
  child.stdout?.on("data", (chunk) => logs.push(String(chunk)));
  child.stderr?.on("data", (chunk) => logs.push(String(chunk)));
  await waitForHttp(`${url}/health/ready`, child, logs);

  let proxyMode:
    | "normal"
    | "ack_loss_once"
    | "unavailable"
    | "count_ack_loss_once"
    | "count_unavailable" = "normal";
  const proxyServer: Server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const raw = Buffer.concat(chunks);
    const path = request.url ?? "/";
    const method = request.method ?? "GET";
    const settle = path.startsWith("/internal/credits/reservations/") && path.endsWith("/settle");
    const countCommit = path === "/internal/counts/commit";
    if (
      (settle && proxyMode === "unavailable") ||
      (countCommit && proxyMode === "count_unavailable")
    ) {
      response.writeHead(503, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: "Billing service is unavailable" }));
      return;
    }
    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(request.headers)) {
      if (
        !value ||
        ["host", "content-length", "connection", "accept-encoding", "transfer-encoding"].includes(
          name.toLowerCase(),
        )
      )
        continue;
      headers[name] = Array.isArray(value) ? value.join(",") : value;
    }
    const upstream = await fetch(`${url}${path}`, {
      method,
      headers,
      ...(raw.length > 0 ? { body: raw } : {}),
    });
    const payload = Buffer.from(await upstream.arrayBuffer());
    if (
      (settle && proxyMode === "ack_loss_once") ||
      (countCommit && proxyMode === "count_ack_loss_once")
    ) {
      proxyMode = "normal";
      request.socket.destroy();
      return;
    }
    const responseHeaders: Record<string, string> = {};
    upstream.headers.forEach((value, name) => {
      if (name.toLowerCase() === "content-length" || name.toLowerCase() === "transfer-encoding") return;
      responseHeaders[name] = value;
    });
    response.writeHead(upstream.status, responseHeaders);
    response.end(payload);
  });
  await new Promise<void>((resolve) => proxyServer.listen(0, "127.0.0.1", resolve));
  const proxyAddress = proxyServer.address();
  if (!proxyAddress || typeof proxyAddress === "string") throw new Error("Proxy failed to start");
  const proxyUrl = `http://127.0.0.1:${proxyAddress.port}`;
  return {
    url,
    proxyUrl,
    child,
    setProxyMode: (mode) => {
      proxyMode = mode;
    },
    close: async () => {
      await new Promise<void>((resolve) => proxyServer.close(() => resolve()));
      await stopChild(child);
    },
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function createUpstream() {
  const chatCalls: Array<Record<string, unknown>> = [];
  const searchCalls: Array<Record<string, unknown>> = [];
  let searchMode: "ok" | "error" = "ok";
  const fetchImpl: FetchLike = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://openrouter.ai/api/v1/models") return jsonResponse(CATALOG);
    const raw = typeof init?.body === "string" ? init.body : "";
    if (url.startsWith("https://api.tavily.com/")) {
      searchCalls.push(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
      if (searchMode === "error") return jsonResponse({ error: "down" }, 503);
      await new Promise((resolve) => setTimeout(resolve, 80));
      return jsonResponse({
        results: [{ title: "Fixture", url: "https://example.com/fixture", content: "Snippet" }],
      });
    }
    chatCalls.push(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
    return jsonResponse({
      id: "chatcmpl-integration",
      object: "chat.completion",
      model: "actual/integration-model",
      choices: [
        { index: 0, message: { role: "assistant", content: "Hello" }, finish_reason: "stop" },
      ],
      usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30, cost: 0.000003 },
    });
  };
  return {
    fetchImpl,
    chatCalls,
    searchCalls,
    setSearchMode: (mode: "ok" | "error") => {
      searchMode = mode;
    },
  };
}

async function setupCloud(stack: BillingStack) {
  if (!cloudDatabaseUrl) throw new Error("Cloud database URL is required");
  const pool = new Pool({ connectionString: cloudDatabaseUrl, connectionTimeoutMillis: 5_000 });
  await runMigrations(pool, schemaDirectory);
  const store = new PostgresCloudStore(pool);
  const upstream = createUpstream();
  const config = testConfig({
    CLOUD_STORE: "postgres",
    CLOUD_DATABASE_URL: cloudDatabaseUrl,
    CLOUD_OPENROUTER_API_KEY: FREE_KEY,
    CLOUD_INFERENCE_PAID_OPENROUTER_API_KEY: PAID_KEY,
    CLOUD_INFERENCE_FREE_CREDIT_MODELS: JSON.stringify([EVALUATION_MODEL]),
    CLOUD_INFERENCE_MARKUP_BPS: "1500",
    CLOUD_PUBLIC_URL: "http://127.0.0.1:4160",
    CLOUD_FRONTEND_URL: ORIGIN,
    CLOUD_SEARCH_PROVIDER: "tavily",
    CLOUD_SEARCH_API_KEY: "tvly-integration-test",
    CLOUD_SEARCH_BASE_COST_MICRO_USD: "5000",
    CLOUD_BILLING_SERVICE_URL: stack.proxyUrl,
    CLOUD_BILLING_SERVICE_SECRET: INTERNAL_SECRET,
    CLOUD_BILLING_SNAPSHOT_SECRET: SNAPSHOT_SECRET,
  });
  const billing = createCloudBillingClient(config);
  assert.ok(billing);
  const app = await buildCloudApp({
    config,
    store,
    fetchImpl: upstream.fetchImpl,
    billingClient: billing,
  });
  const email = `settlement-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}@example.com`;
  const headers = { ...sessionHeaders(email, "Settlement Owner"), origin: ORIGIN };
  const session = await app.inject({ method: "GET", url: "/api/v1/session", headers });
  assert.equal(session.statusCode, 200, session.body);
  const workspaceId = (session.json() as { workspaces: CloudWorkspace[] }).workspaces[0]!.id;
  // Trigger account creation and snapshot signing, then assign Starter for
  // managed search. The free account starts with starter credits too.
  const initial = await app.inject({
    method: "GET",
    url: `/api/v1/workspaces/${workspaceId}/billing/overview`,
    headers,
  });
  assert.equal(initial.statusCode, 200, initial.body);
  const assignBody = JSON.stringify({ planKey: "kasitek-starter" });
  const assignPath = `/admin/tenants/agents/${workspaceId}/subscriptions/assign`;
  const authority = createAdminAuthority({
    secret: ADMIN_SECRET,
    audience: "billing",
    method: "POST",
    path: assignPath,
    body: assignBody,
    actor: { id: "test-admin", role: "admin" },
  });
  const assigned = await fetch(`${stack.url}${assignPath}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-kasitek-admin-authority": authority,
    },
    body: assignBody,
  });
  assert.equal(assigned.status, 200, await assigned.text());
  billing.invalidate(workspaceId);
  const created = await app.inject({
    method: "POST",
    url: `/api/v1/workspaces/${workspaceId}/inference/grants`,
    headers,
    payload: { label: "settlement-integration" },
  });
  assert.equal(created.statusCode, 201, created.body);
  const token = created.json().token as string;
  return { app, store, pool, billing, upstream, headers, workspaceId, token, config };
}

test(
  "real BillingClient settlement recovers ack loss, restarts and settles expired holds once",
  { skip, timeout: 90_000 },
  async () => {
    if (!cloudDatabaseUrl || !billingDatabaseUrl) return;
    const stack = await startBillingStack();
    const billingPool = new Pool({ connectionString: billingDatabaseUrl });
    const cloud = await setupCloud(stack);
    try {
      // 1. Billing commits the reservation settlement but the acknowledgement
      // is lost. Cloud keeps the durable priced intent pending.
      stack.setProxyMode("ack_loss_once");
      const first = await cloud.app.inject({
        method: "POST",
        url: "/v1/inference/chat/completions",
        headers: { authorization: `Bearer ${cloud.token}` },
        payload: {
          model: EVALUATION_MODEL,
          messages: [{ role: "user", content: `${PROMPT_SENTINEL} title` }],
        },
      });
      assert.equal(first.statusCode, 200, first.body);
      const firstId = first.headers["x-kasitek-request-id"] as string;
      const pending = await cloud.store.getSettlementIntent(cloud.workspaceId, firstId);
      assert.equal(pending?.status, "settlement_pending");
      const pendingRow = await cloud.pool.query(
        `SELECT row_to_json(i)::text AS intent FROM cloud_control.billing_settlement_intents i
          WHERE workspace_id=$1 AND reference=$2`,
        [cloud.workspaceId, firstId],
      );
      assert.equal(JSON.stringify(pendingRow.rows).includes(PROMPT_SENTINEL), false);
      assert.equal(JSON.stringify(pendingRow.rows).includes(FREE_KEY), false);
      assert.equal(JSON.stringify(pendingRow.rows).includes(PAID_KEY), false);
      assert.equal(JSON.stringify(pendingRow.rows).includes(cloud.token), false);
      const firstReservation = pending!.reservationId!;
      const beforeRestart = await billingPool.query(
        `SELECT status FROM billing.credit_reservations WHERE id=$1`,
        [firstReservation],
      );
      assert.equal(beforeRestart.rows[0]?.status, "settled");

      // 2. Restart: a fresh Cloud store pool and worker loop replay the
      // pending intent without repeating provider work or charging twice.
      const restartedPool = new Pool({ connectionString: cloudDatabaseUrl, connectionTimeoutMillis: 5_000 });
      const restartedStore = new PostgresCloudStore(restartedPool);
      const restartedBilling = createCloudBillingClient(cloud.config);
      assert.ok(restartedBilling);
      const controller = new AbortController();
      const worker = runSettlementWorker({
        store: restartedStore,
        billing: restartedBilling,
        signal: controller.signal,
        intervalMs: 100,
      });
      try {
        const deadline = Date.now() + 15_000;
        let settled = false;
        while (Date.now() < deadline) {
          const current = await restartedStore.getSettlementIntent(cloud.workspaceId, firstId);
          if (current?.status === "settled") {
            settled = true;
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        assert.equal(settled, true);
      } finally {
        controller.abort();
        await worker;
      }
      const settledIntent = await restartedStore.getSettlementIntent(cloud.workspaceId, firstId);
      assert.equal(settledIntent?.receipt?.replayed, true);
      assert.equal(settledIntent?.receipt?.chargedMicroUsd, "4");
      const ledger = await billingPool.query(
        `SELECT amount::text AS amount FROM billing.credit_ledger
          WHERE account_id=(SELECT ca.id FROM billing.credit_accounts ca
                              JOIN billing.account_links l ON l.billing_account_id=ca.billing_account_id
                             WHERE l.product='agents' AND l.tenant_id=$1 AND l.status='active')
            AND reference=$2`,
        [cloud.workspaceId, firstId],
      );
      assert.equal(ledger.rows.length, 1);
      assert.equal(ledger.rows[0]?.amount, "-4");
      assert.equal(cloud.upstream.chatCalls.length, 1);
      await restartedStore.close();

      // 3. Billing outage leaves the priced intent pending; the reservation
      // expires before recovery and native Billing settles the expired hold
      // once without releasing reserved balance twice.
      stack.setProxyMode("unavailable");
      const second = await cloud.app.inject({
        method: "POST",
        url: "/v1/inference/chat/completions",
        headers: { authorization: `Bearer ${cloud.token}` },
        payload: { model: EVALUATION_MODEL, messages: [{ role: "user", content: "expired hold" }] },
      });
      assert.equal(second.statusCode, 200, second.body);
      const secondId = second.headers["x-kasitek-request-id"] as string;
      const secondIntent = await cloud.store.getSettlementIntent(cloud.workspaceId, secondId);
      assert.equal(secondIntent?.status, "settlement_pending");
      const secondReservation = secondIntent!.reservationId!;
      const accountId = (
        await billingPool.query<{ billing_account_id: string }>(
          `SELECT billing_account_id FROM billing.account_links
            WHERE product='agents' AND tenant_id=$1 AND status='active'`,
          [cloud.workspaceId],
        )
      ).rows[0]!.billing_account_id;
      const reservedBefore = await billingPool.query<{ reserved_balance: string }>(
        `SELECT reserved_balance::text FROM billing.credit_accounts WHERE billing_account_id=$1`,
        [accountId],
      );
      const reservationAmount = await billingPool.query<{ reserved_micro_usd: string }>(
        `SELECT reserved_micro_usd::text FROM billing.credit_reservations WHERE id=$1`,
        [secondReservation],
      );
      // Simulate the Billing expiry sweep for this isolated reservation.
      await billingPool.query(
        `UPDATE billing.credit_reservations
            SET status='expired', expires_at=now() - interval '1 minute'
          WHERE id=$1`,
        [secondReservation],
      );
      await billingPool.query(
        `UPDATE billing.credit_accounts
            SET reserved_balance=GREATEST(0, reserved_balance - $2::bigint)
          WHERE billing_account_id=$1`,
        [accountId, reservationAmount.rows[0]!.reserved_micro_usd],
      );
      const reservedAfterExpiry = await billingPool.query<{ reserved_balance: string }>(
        `SELECT reserved_balance::text FROM billing.credit_accounts WHERE billing_account_id=$1`,
        [accountId],
      );
      assert.ok(
        BigInt(reservedAfterExpiry.rows[0]!.reserved_balance) <
          BigInt(reservedBefore.rows[0]!.reserved_balance),
      );
      stack.setProxyMode("normal");
      const { runSettlementWorkerOnce } = await import("../src/billing/settlement-worker.js");
      const recovered = await runSettlementWorkerOnce({
        store: cloud.store,
        billing: cloud.billing,
        now: new Date(Date.now() + 10_000),
      });
      assert.equal(recovered.settled, 1);
      const settledExpired = await cloud.store.getSettlementIntent(cloud.workspaceId, secondId);
      assert.equal(settledExpired?.status, "settled");
      const expiredReservation = await billingPool.query<{ status: string }>(
        `SELECT status FROM billing.credit_reservations WHERE id=$1`,
        [secondReservation],
      );
      assert.equal(expiredReservation.rows[0]?.status, "settled");
      const reservedAfterSettle = await billingPool.query<{ reserved_balance: string }>(
        `SELECT reserved_balance::text FROM billing.credit_accounts WHERE billing_account_id=$1`,
        [accountId],
      );
      assert.equal(reservedAfterSettle.rows[0]?.reserved_balance, "0");
      const secondLedger = await billingPool.query(
        `SELECT amount::text AS amount FROM billing.credit_ledger
          WHERE account_id=(SELECT ca.id FROM billing.credit_accounts ca
                              JOIN billing.account_links l ON l.billing_account_id=ca.billing_account_id
                             WHERE l.product='agents' AND l.tenant_id=$1 AND l.status='active')
            AND reference=$2`,
        [cloud.workspaceId, secondId],
      );
      assert.equal(secondLedger.rows.length, 1);
      assert.equal(secondLedger.rows[0]?.amount, "-4");
      assert.equal(cloud.upstream.chatCalls.length, 2);
    } finally {
      await cloud.app.close();
      await cloud.store.close();
      await billingPool.end();
      await stack.close();
    }
  },
);

test(
  "real BillingClient count admission admits one of two simultaneous final-slot searches",
  { skip, timeout: 90_000 },
  async () => {
    if (!cloudDatabaseUrl || !billingDatabaseUrl) return;
    const stack = await startBillingStack();
    const billingPool = new Pool({ connectionString: billingDatabaseUrl });
    const cloud = await setupCloud(stack);
    try {
      // Use the seeded Starter plan version but cap monthly web searches at 3
      // in this disposable Billing database for count recovery and the final-slot race.
      await billingPool.query(
        `UPDATE billing.plan_entitlements pe
            SET value='3'::jsonb
           FROM billing.plan_versions v, billing.plans p
          WHERE pe.plan_version_id=v.id AND v.plan_id=p.id
            AND p.key='kasitek-starter' AND pe.key='limit.web_search_monthly'`,
      );
      cloud.billing.invalidate(cloud.workspaceId);

      const search = (query: string) =>
        cloud.app.inject({
          method: "POST",
          url: "/v1/search",
          headers: { authorization: `Bearer ${cloud.token}` },
          payload: { query },
        });

      // First search consumes slot 1 and settles its credit.
      const first = await search("first search");
      assert.equal(first.statusCode, 200, first.body);
      const firstId = first.headers["x-kasitek-request-id"] as string;
      const firstIntent = await cloud.store.getSettlementIntent(cloud.workspaceId, firstId);
      assert.equal(firstIntent?.status, "settled");
      assert.equal(firstIntent?.countStatus, "committed");

      // A provider failure releases both the count slot and credit hold.
      cloud.upstream.setSearchMode("error");
      const failed = await search("failed search");
      assert.equal(failed.statusCode, 502, failed.body);
      const failedId = failed.headers["x-kasitek-request-id"] as string;
      const failedIntent = await cloud.store.getSettlementIntent(cloud.workspaceId, failedId);
      assert.equal(failedIntent?.status, "released");
      assert.equal(failedIntent?.countStatus, "released");
      const afterFailure = await billingPool.query<{ reserved_balance: string }>(
        `SELECT reserved_balance::text FROM billing.credit_accounts
          WHERE billing_account_id=(SELECT billing_account_id FROM billing.account_links
                                     WHERE product='agents' AND tenant_id=$1 AND status='active')`,
        [cloud.workspaceId],
      );
      assert.equal(afterFailure.rows[0]?.reserved_balance, "0");

      // Count commit acknowledgement is lost after Billing commits. Cloud
      // keeps the count intent pending; a restarted worker replays commit
      // idempotently without a second usage event.
      cloud.upstream.setSearchMode("ok");
      stack.setProxyMode("count_ack_loss_once");
      const ackLoss = await search("count ack loss");
      assert.equal(ackLoss.statusCode, 200, ackLoss.body);
      const ackLossId = ackLoss.headers["x-kasitek-request-id"] as string;
      const ackLossIntent = await cloud.store.getSettlementIntent(cloud.workspaceId, ackLossId);
      assert.equal(ackLossIntent?.status, "settled");
      assert.equal(ackLossIntent?.countStatus, "commit_pending");
      const restartedPool = new Pool({ connectionString: cloudDatabaseUrl, connectionTimeoutMillis: 5_000 });
      const restartedStore = new PostgresCloudStore(restartedPool);
      const restartedBilling = createCloudBillingClient(cloud.config);
      assert.ok(restartedBilling);
      try {
        const { runSettlementWorkerOnce } = await import("../src/billing/settlement-worker.js");
        const recovered = await runSettlementWorkerOnce({
          store: restartedStore,
          billing: restartedBilling,
          now: new Date(Date.now() + 10_000),
        });
        assert.equal(recovered.countsCommitted, 1);
        const recoveredIntent = await restartedStore.getSettlementIntent(cloud.workspaceId, ackLossId);
        assert.equal(recoveredIntent?.countStatus, "committed");
      } finally {
        await restartedStore.close();
      }

      // One slot remains. Two simultaneous searches race for it through the
      // real Billing count API; exactly one is admitted and calls the provider.
      const searchCallsBefore = cloud.upstream.searchCalls.length;
      const [left, right] = await Promise.all([search("race left"), search("race right")]);
      const statuses = [left.statusCode, right.statusCode].sort((a, b) => a - b);
      assert.deepEqual(statuses, [200, 429]);
      const denied = left.statusCode === 429 ? left : right;
      const winner = left.statusCode === 200 ? left : right;
      assert.equal(
        (denied.json() as { error: { code: string } }).error.code,
        "SEARCH_QUOTA_EXCEEDED",
      );
      assert.equal(cloud.upstream.searchCalls.length, searchCallsBefore + 1);
      const winnerId = winner.headers["x-kasitek-request-id"] as string;
      const winnerIntent = await cloud.store.getSettlementIntent(cloud.workspaceId, winnerId);
      assert.equal(winnerIntent?.status, "settled");
      assert.equal(winnerIntent?.countStatus, "committed");

      const countRows = await billingPool.query<{ status: string; quantity: string }>(
        `SELECT status, quantity::text FROM billing.count_reservations
          WHERE billing_account_id=(SELECT billing_account_id FROM billing.account_links
                                     WHERE product='agents' AND tenant_id=$1 AND status='active')
            AND meter_key='web_search'
          ORDER BY created_at ASC`,
        [cloud.workspaceId],
      );
      const committed = countRows.rows.filter((row) => row.status === "committed");
      assert.equal(committed.length, 3);
      const usageEvents = await billingPool.query<{ quantity: string }>(
        `SELECT quantity::text FROM billing.usage_events
          WHERE billing_account_id=(SELECT billing_account_id FROM billing.account_links
                                     WHERE product='agents' AND tenant_id=$1 AND status='active')
            AND meter_key='web_search'`,
        [cloud.workspaceId],
      );
      assert.equal(usageEvents.rows.length, 3);
      const account = await billingPool.query<{ reserved_balance: string; balance: string }>(
        `SELECT reserved_balance::text, balance::text FROM billing.credit_accounts
          WHERE billing_account_id=(SELECT billing_account_id FROM billing.account_links
                                     WHERE product='agents' AND tenant_id=$1 AND status='active')`,
        [cloud.workspaceId],
      );
      assert.equal(account.rows[0]?.reserved_balance, "0");
      // Three successful searches settle 5750 micro-USD each; the failed search
      // released its hold and was not charged.
      assert.equal(account.rows[0]?.balance, String(11_000_000n - 17_250n));
    } finally {
      await cloud.app.close();
      await cloud.store.close();
      await billingPool.end();
      await stack.close();
    }
  },
);
