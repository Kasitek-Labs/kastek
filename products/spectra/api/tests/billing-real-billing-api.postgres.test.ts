import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Client, Pool } from "pg";
import { BillingClient, BillingRequestError } from "@kasitek-labs/server-support/billing-client";
import {
  chargeManagedGraderWithWallet,
  recoverSpectraBillingOperations,
} from "../src/billing.js";
import { runMigrations } from "../src/db/migrate.js";
import { schemaDirectory } from "../src/store/index.js";
import { PostgresSpectraStore } from "../src/store/postgres.js";
// Integration test may exercise another product contract (boundary check skips tests).
import { buildApi as buildBillingApi } from "../../../../services/billing/src/api.js";
import { loadConfig as loadBillingConfig } from "../../../../services/billing/src/config.js";
import { createPool as createBillingPool } from "../../../../services/billing/src/db.js";
import { migrate as migrateBilling } from "../../../../services/billing/src/migrate-main.js";
import { seed as seedBilling } from "../../../../services/billing/src/seed-main.js";

// This suite uses the REAL services/billing API, a REAL isolated Billing
// PostgreSQL database, a REAL isolated Spectra PostgreSQL database and the real
// BillingClient. A thin HTTP proxy only drops one settlement acknowledgement
// after the real Billing API has committed, to exercise Spectra replay.
const baseDatabaseUrl = process.env.SPECTRA_TEST_DATABASE_URL;
const skip = baseDatabaseUrl
  ? false
  : "Set SPECTRA_TEST_DATABASE_URL to a disposable PostgreSQL server for isolated databases";

const INTERNAL_SECRET = "spectra-real-billing-internal-secret-0000000";
const SNAPSHOT_SECRET = "spectra-real-billing-snapshot-secret-000000";
const ORIGIN = "http://localhost:3000";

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
        if (
          !value ||
          ["host", "content-length", "connection", "accept-encoding", "transfer-encoding"].includes(
            name.toLowerCase(),
          )
        ) {
          continue;
        }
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
        // The real Billing API already committed; drop the response so the
        // BillingClient sees a transport failure and Spectra keeps the intent.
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
    dropNextSettleAck() {
      dropSettleAck = true;
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

test(
  "real Billing API + isolated PostgreSQL: managed settlement ack-loss replays once with correct wallet effects",
  { skip, timeout: 60_000 },
  async () => {
    if (!baseDatabaseUrl) return;
    const admin = new Client({ connectionString: baseDatabaseUrl });
    await admin.connect();
    const suffix = randomBytes(5).toString("hex");
    const spectraDatabase = `spectra_real_api_${suffix}`;
    const billingDatabase = `billing_real_api_${suffix}`;
    let createdSpectra = false;
    let createdBilling = false;
    let spectraPool: Pool | null = null;
    let billingPool: Pool | null = null;
    let billingApp: Awaited<ReturnType<typeof buildBillingApi>> | null = null;
    let proxy: Awaited<ReturnType<typeof startAckLossProxy>> | null = null;
    try {
      await admin.query(`CREATE DATABASE "${spectraDatabase}"`);
      createdSpectra = true;
      await admin.query(`CREATE DATABASE "${billingDatabase}"`);
      createdBilling = true;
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
        BILLING_RETURN_ORIGINS: ORIGIN,
        PAYSTACK_MODE: "test",
        BILLING_FREE_PLAN_KEY: "kasitek-free",
        BILLING_TAX_RATE_BPS: "0",
        BILLING_PROMO_DAILY_MICRO_USD: "100000000",
      });
      billingApp = await buildBillingApi(billingPool, billingConfig);
      await billingApp.listen({ host: "127.0.0.1", port: 0 });
      const billingAddress = billingApp.server.address() as AddressInfo;
      const billingApiUrl = `http://127.0.0.1:${billingAddress.port}`;
      proxy = await startAckLossProxy(billingApiUrl);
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
      const account = await store.ensureAccount({
        issuer: "https://issuer.spectra.test",
        subject: `real-billing-${suffix}@example.test`,
        email: `real-billing-${suffix}@example.test`,
        displayName: "Real Billing",
      });
      const workspace = await store.ensurePersonalWorkspace(account.id);
      await store.updateWorkspace(workspace.id, {
        limits: { maxCasesPerRun: 100, maxConcurrentRuns: 10, maxCostUsd: 5, maxRunsPerDay: 100 },
      });
      const suite = await store.createSuite({
        workspaceId: workspace.id,
        name: "Real billing suite",
        cases: [{ id: "case-0", title: "Case 0", input: "hi", expected: "hi", grader: { type: "equals" } }],
        createdBy: account.id,
      });
      const target = await store.createTarget({
        workspaceId: workspace.id,
        name: "HTTP target",
        kind: "http-json",
        config: { url: "https://agent.example.test/respond" },
        createdBy: account.id,
      });
      const { run } = await store.createRun({
        workspaceId: workspace.id,
        suiteId: suite.id,
        targetId: target.id,
        idempotencyKey: null,
        concurrency: 1,
        createdBy: account.id,
        createdByEmail: account.email,
        createdByName: account.displayName,
      });
      const trial = await store.claimNextTrial("worker-real-api", 30_000);
      assert.ok(trial);

      await billing.ensureAccount({
        tenantId: workspace.id,
        name: "Real Billing Spectra",
        billingEmail: account.email,
      });
      await billing.grantCredits({
        tenantId: workspace.id,
        source: "PROMOTION",
        amount: "100000",
        reference: "real-billing-test-grant",
        idempotencyKey: `real-billing-grant-${workspace.id}`,
      });
      const accountRow = await billingPool.query<{ billing_account_id: string }>(
        `SELECT billing_account_id FROM billing.account_links
          WHERE product='spectra' AND tenant_id=$1 AND status='active'`,
        [workspace.id],
      );
      const billingAccountId = accountRow.rows[0]!.billing_account_id;
      const wallet = async () => {
        const row = await billingPool!.query<{ balance: string; reserved_balance: string }>(
          `SELECT balance::text, reserved_balance::text
             FROM billing.credit_accounts WHERE billing_account_id=$1`,
          [billingAccountId],
        );
        return { balance: BigInt(row.rows[0]!.balance), reserved: BigInt(row.rows[0]!.reserved_balance) };
      };
      const walletBefore = await wallet();
      assert.ok(walletBefore.balance >= 100000n);

      proxy.dropNextSettleAck();
      let executions = 0;
      const result = await chargeManagedGraderWithWallet({
        store,
        billing,
        markupBps: 1500,
        tenantId: workspace.id,
        workspaceId: workspace.id,
        runId: run.id,
        trialId: trial!.id,
        graderKey: "real-api",
        maxBaseCostUsd: 0.002,
        bounds: { model: "judge", maxSteps: 1 },
        execute: async () => {
          executions += 1;
          return { result: { score: 1 }, actualBaseCostUsd: 0.001, reportedCostUsd: 0.001, costSource: "provider_reported" };
        },
      });
      assert.equal(result.result && (result.result as { score: number }).score, 1);
      assert.equal(executions, 1);
      const reference = result.billing.reference!;
      const pending = await store.getBillingOperation(reference);
      assert.equal(pending!.status, "settlement_pending");
      assert.equal(pending!.billedMicroUsd, "1150");
      assert.equal(pending!.reservationId !== null, true);
      const reservationId = pending!.reservationId!;

      // Billing committed the settlement before the acknowledgement was lost.
      const walletAfterAckLoss = await wallet();
      assert.equal(walletAfterAckLoss.balance, walletBefore.balance - 1150n);
      assert.equal(walletAfterAckLoss.reserved, 0n);
      const reservationAfterAckLoss = await billingPool.query<{ status: string; settled_micro_usd: string }>(
        `SELECT status, settled_micro_usd::text FROM billing.credit_reservations WHERE id=$1`,
        [reservationId],
      );
      assert.equal(reservationAfterAckLoss.rows[0]!.status, "settled");
      assert.equal(reservationAfterAckLoss.rows[0]!.settled_micro_usd, "1150");
      const ledgerRows = async () =>
        (await billingPool!.query<{ amount: string; reference: string }>(
          `SELECT amount::text, reference FROM billing.credit_ledger
            WHERE account_id=(SELECT id FROM billing.credit_accounts WHERE billing_account_id=$1)
              AND type='debit'`,
          [billingAccountId],
        )).rows;
      const usageRows = async () =>
        (await billingPool!.query<{ quantity: string; credits_charged: string }>(
          `SELECT quantity::text, credits_charged::text FROM billing.usage_events
            WHERE billing_account_id=$1 AND meter_key='spectra_ai_cost'`,
          [billingAccountId],
        )).rows;
      assert.equal((await ledgerRows()).length, 1);
      assert.equal((await ledgerRows())[0]!.amount, "-1150");
      assert.equal((await ledgerRows())[0]!.reference, reference);
      assert.equal((await usageRows()).length, 1);
      assert.equal(Number((await usageRows())[0]!.quantity), 1150);
      assert.equal((await usageRows())[0]!.credits_charged, "1150");

      // Recovery replays the original settlement idempotently without
      // repeating provider work or double-debiting the wallet.
      const recovered = await recoverSpectraBillingOperations({
        store,
        billing,
        now: new Date(Date.now() + 10_000),
      });
      assert.equal(recovered.settled, 1);
      const settled = await store.getBillingOperation(reference);
      assert.equal(settled!.status, "settled");
      assert.equal(settled!.billedMicroUsd, "1150");
      assert.equal((settled!.receipt as Record<string, unknown>).replayed, true);
      assert.equal((settled!.receipt as Record<string, unknown>).chargedMicroUsd, "1150");
      assert.ok((settled!.receipt as Record<string, unknown>).ledgerId);
      const walletAfterRecovery = await wallet();
      assert.equal(walletAfterRecovery.balance, walletBefore.balance - 1150n);
      assert.equal(walletAfterRecovery.reserved, 0n);
      assert.equal((await ledgerRows()).length, 1);
      assert.equal((await usageRows()).length, 1);
      assert.equal(executions, 1);
      const runAfter = await store.getRun(workspace.id, run.id);
      assert.equal(runAfter!.billedMicroUsd, "1150");
      assert.equal(runAfter!.reservedBilledMicroUsd, "0");
      const trialAfter = (await store.getTrials(run.id)).find((entry) => entry.id === trial!.id);
      const trialBilling = trialAfter?.billing?.find((entry) => entry.reference === reference);
      assert.equal(trialBilling?.status, "settled");
      assert.equal(trialBilling?.billedMicroUsd, "1150");
      const replay = await recoverSpectraBillingOperations({
        store,
        billing,
        now: new Date(Date.now() + 20_000),
      });
      assert.equal(replay.settled, 0);
      assert.equal(replay.released, 0);
      assert.equal((await ledgerRows()).length, 1);
      assert.equal((await usageRows()).length, 1);

      // Real Billing rejects a conflicting settlement replay amount explicitly.
      await assert.rejects(
        billing.settleCreditReservation(reservationId, {
          tenantId: workspace.id,
          workspaceId: workspace.id,
          actualMicroUsd: "1200",
          meterKey: "spectra_ai_cost",
          reference,
        }),
        (error: unknown) =>
          error instanceof BillingRequestError &&
          error.status === 409 &&
          /already settled with a different amount/i.test(error.message),
      );
      const walletAfterConflict = await wallet();
      assert.equal(walletAfterConflict.balance, walletBefore.balance - 1150n);
      assert.equal(walletAfterConflict.reserved, 0n);
    } finally {
      await proxy?.close().catch(() => undefined);
      await billingApp?.close().catch(() => undefined);
      await billingPool?.end().catch(() => undefined);
      await spectraPool?.end().catch(() => undefined);
      if (createdBilling) {
        assert.match(billingDatabase, /^billing_real_api_[a-f0-9]{10}$/);
        await admin.query(`DROP DATABASE IF EXISTS "${billingDatabase}" WITH (FORCE)`).catch(() => undefined);
      }
      if (createdSpectra) {
        assert.match(spectraDatabase, /^spectra_real_api_[a-f0-9]{10}$/);
        await admin.query(`DROP DATABASE IF EXISTS "${spectraDatabase}" WITH (FORCE)`).catch(() => undefined);
      }
      await admin.end().catch(() => undefined);
    }
  },
);
