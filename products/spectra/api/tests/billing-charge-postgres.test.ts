import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { Client, Pool } from "pg";
import { BillingClient } from "@kasitek-labs/server-support/billing-client";
import {
  chargeManagedGraderWithWallet,
  chargeManagedOperation,
  chargeTrialWithWallet,
  recoverSpectraBillingOperations,
  resolveTargetCostProvenance,
} from "../src/billing.js";
import { TargetExecutionError } from "../src/engine.js";
import { runMigrations } from "../src/db/migrate.js";
import { schemaDirectory } from "../src/store/index.js";
import { PostgresSpectraStore } from "../src/store/postgres.js";
import type { RunRecord, TrialRecord } from "../src/types.js";

// This suite uses a REAL PostgreSQL Spectra database and the real BillingClient
// HTTP transport, but the Billing HTTP server below is a local FAKE
// implementation, not the real services/billing API or database. Real Billing
// API coverage lives in billing-real-billing-api.postgres.test.ts.
const baseDatabaseUrl = process.env.SPECTRA_TEST_DATABASE_URL;
const skip = baseDatabaseUrl ? false : "Set SPECTRA_TEST_DATABASE_URL to a disposable PostgreSQL database";

const BILLING_SECRET = "spectra-billing-test-secret-000000000000000";
const SNAPSHOT_SECRET = "spectra-snapshot-test-secret-0000000000000";

function databaseUrlFor(base: string, name: string): string {
  const url = new URL(base);
  url.pathname = `/${name}`;
  return url.toString();
}

/** Local fake Billing HTTP server used only to exercise BillingClient transport and Spectra store recovery. */
async function startFakeBilling(options: { balanceMicroUsd?: bigint } = {}) {
  let balance = options.balanceMicroUsd ?? 1_000_000n;
  let reserved = 0n;
  let nextReservation = 0;
  let nextLedger = 0;
  let failSettleNext = 0;
  const reservations = new Map<string, {
    id: string;
    idempotencyKey: string;
    status: "reserved" | "settled" | "released";
    reservedMicroUsd: bigint;
    chargedMicroUsd?: bigint;
  }>();
  const ledger: Array<{ reservationId: string; amountMicroUsd: string; reference: string | null }> = [];
  const requests: Array<{ method: string; path: string; body: Record<string, unknown> }> = [];
  const server: Server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString("utf8");
    const body = raw ? JSON.parse(raw) as Record<string, unknown> : {};
    requests.push({ method: request.method ?? "", path: url.pathname, body });
    const send = (status: number, payload: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(payload));
    };
    if (request.method === "POST" && url.pathname === "/internal/credits/reserve") {
      const idempotencyKey = String(body.idempotencyKey);
      const amount = BigInt(String(body.amountMicroUsd));
      const existing = [...reservations.values()].find((entry) => entry.idempotencyKey === idempotencyKey);
      if (existing) {
        return send(200, {
          reserved: existing.status === "reserved" || existing.status === "settled",
          replayed: true,
          reservationId: existing.id,
          status: existing.status,
          reservedMicroUsd: existing.reservedMicroUsd.toString(),
          availableMicroUsd: (balance - reserved).toString(),
          requiredMicroUsd: amount.toString(),
          rejectionReason: null,
        });
      }
      if (amount > balance - reserved) {
        return send(200, {
          reserved: false,
          replayed: false,
          reservationId: null,
          status: null,
          reservedMicroUsd: "0",
          availableMicroUsd: (balance - reserved).toString(),
          requiredMicroUsd: amount.toString(),
          rejectionReason: "insufficient_balance",
        });
      }
      nextReservation += 1;
      const id = `crr_${nextReservation}`;
      reservations.set(id, {
        id,
        idempotencyKey,
        status: "reserved",
        reservedMicroUsd: amount,
      });
      reserved += amount;
      return send(200, {
        reserved: true,
        replayed: false,
        reservationId: id,
        status: "reserved",
        reservedMicroUsd: amount.toString(),
        availableMicroUsd: (balance - reserved).toString(),
        requiredMicroUsd: amount.toString(),
        rejectionReason: null,
      });
    }
    const settleMatch = url.pathname.match(/^\/internal\/credits\/reservations\/([^/]+)\/settle$/);
    if (request.method === "POST" && settleMatch) {
      if (failSettleNext > 0) {
        failSettleNext -= 1;
        return send(503, { error: "billing temporarily unavailable" });
      }
      const id = decodeURIComponent(settleMatch[1]!);
      const reservation = reservations.get(id);
      if (!reservation) return send(404, { error: "reservation not found" });
      const actual = BigInt(String(body.actualMicroUsd));
      if (reservation.status === "settled") {
        return send(200, {
          settled: true,
          replayed: true,
          reservationId: id,
          status: "settled",
          chargedMicroUsd: (reservation.chargedMicroUsd ?? actual).toString(),
          shortfallMicroUsd: "0",
          balance: balance.toString(),
          ledgerId: `crl_${ledger.findIndex((entry) => entry.reservationId === id) + 1}`,
        });
      }
      if (reservation.status === "released") return send(409, { error: "reservation was released" });
      reservation.status = "settled";
      reservation.chargedMicroUsd = actual;
      reserved -= reservation.reservedMicroUsd;
      const charged = actual > balance ? balance : actual;
      balance -= charged;
      nextLedger += 1;
      ledger.push({ reservationId: id, amountMicroUsd: charged.toString(), reference: typeof body.reference === "string" ? body.reference : null });
      return send(200, {
        settled: true,
        replayed: false,
        reservationId: id,
        status: "settled",
        chargedMicroUsd: charged.toString(),
        shortfallMicroUsd: (actual - charged).toString(),
        balance: balance.toString(),
        ledgerId: `crl_${nextLedger}`,
      });
    }
    const releaseMatch = url.pathname.match(/^\/internal\/credits\/reservations\/([^/]+)\/release$/);
    if (request.method === "POST" && releaseMatch) {
      const id = decodeURIComponent(releaseMatch[1]!);
      const reservation = reservations.get(id);
      if (!reservation) return send(404, { error: "reservation not found" });
      if (reservation.status === "settled") return send(409, { error: "reservation was settled" });
      const replayed = reservation.status === "released";
      if (!replayed) {
        reservation.status = "released";
        reserved -= reservation.reservedMicroUsd;
      }
      return send(200, { released: true, replayed, reservationId: id, status: "released" });
    }
    return send(404, { error: `unexpected ${request.method} ${url.pathname}` });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("fake billing server failed");
  const url = `http://127.0.0.1:${address.port}`;
  const client = new BillingClient({
    url,
    secret: BILLING_SECRET,
    snapshotSecret: SNAPSHOT_SECRET,
    product: "spectra",
  });
  return {
    url,
    client,
    requests,
    ledger,
    reservations,
    failNextSettle(count = 1) { failSettleNext = count; },
    balance: () => balance,
    reserved: () => reserved,
    async close() {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

async function seedPgRun(
  store: PostgresSpectraStore,
  options: { maxCostUsd?: number; cases?: number; targetKind?: "fixture" | "http-json" } = {},
): Promise<{ workspaceId: string; run: RunRecord; trials: TrialRecord[] }> {
  const account = await store.ensureAccount({
    issuer: "https://issuer.spectra.test",
    subject: `charge-${randomUUID()}@example.com`,
    email: `charge-${randomUUID()}@example.com`,
    displayName: "Charge PG",
  });
  const workspace = await store.ensurePersonalWorkspace(account.id);
  await store.updateWorkspace(workspace.id, {
    limits: {
      maxCasesPerRun: 100,
      maxConcurrentRuns: 20,
      maxCostUsd: options.maxCostUsd ?? 25,
      maxRunsPerDay: 200,
    },
  });
  const suite = await store.createSuite({
    workspaceId: workspace.id,
    name: "Charge PG suite",
    cases: Array.from({ length: options.cases ?? 2 }, (_, index) => ({
      id: `case-${index}`,
      title: `Case ${index}`,
      input: `input-${index}`,
      expected: `output-${index}`,
      grader: { type: "equals" as const },
    })),
    createdBy: account.id,
  });
  const target = await store.createTarget({
    workspaceId: workspace.id,
    name: "Charge PG target",
    kind: options.targetKind ?? "http-json",
    config: options.targetKind === "fixture" ? { variant: "good" } : { url: "https://agent.example.test/respond" },
    createdBy: account.id,
  });
  const { run } = await store.createRun({
    workspaceId: workspace.id,
    suiteId: suite.id,
    targetId: target.id,
    idempotencyKey: null,
    concurrency: 2,
    createdBy: account.id,
    createdByEmail: account.email,
    createdByName: account.displayName,
  });
  const trials = await store.getTrials(run.id);
  return { workspaceId: workspace.id, run, trials };
}

test("Fake Billing HTTP + real PostgreSQL/BillingClient: Nexus/BYOK nonzero reports do not debit; managed grader charges once; parallel run budget admits one", { skip }, async () => {
  const admin = new Client({ connectionString: baseDatabaseUrl });
  await admin.connect();
  const databaseName = `spectra_charge_${randomBytes(6).toString("hex")}`;
  let created = false;
  let pool: Pool | null = null;
  const billing = await startFakeBilling();
  try {
    await admin.query(`CREATE DATABASE "${databaseName}"`);
    created = true;
    pool = new Pool({ connectionString: databaseUrlFor(baseDatabaseUrl!, databaseName), max: 20 });
    pool.on("error", () => undefined);
    await runMigrations(pool, schemaDirectory);
    const store = new PostgresSpectraStore(pool);

    // 1. A Nexus target call that Cloud already billed (or that is BYOK) reports
    // a nonzero cost but must never cause a Spectra wallet debit.
    const externalSeed = await seedPgRun(store, { maxCostUsd: 5, cases: 1, targetKind: "http-json" });
    const externalTrial = await store.claimNextTrial("worker-external", 30_000);
    assert.ok(externalTrial);
    const nexus = await chargeTrialWithWallet({
      store,
      billing: billing.client,
      markupBps: 1500,
      tenantId: externalSeed.workspaceId,
      workspaceId: externalSeed.workspaceId,
      runId: externalSeed.run.id,
      trialId: externalTrial!.id,
      targetKind: "nexus",
      provenance: resolveTargetCostProvenance({ kind: "nexus", credentialSource: "agent_server_connection" }),
      runMaxCostUsd: 5,
      currentRunCostUsd: 0,
      execute: async () => ({
        result: "nexus-done",
        reportedCostUsd: 0.005,
        upstreamChargeReference: "nexus:run:22222222-2222-4222-8222-222222222222",
      }),
    });
    assert.equal(nexus.billedMicroUsd, 0n);
    assert.equal(nexus.reportedCostUsd, 0.005);
    assert.equal(nexus.provenance.chargeOwner, "none");
    assert.equal(billing.requests.length, 0);
    assert.equal(await store.listBillingOperationsForRun(externalSeed.run.id).then((rows) => rows.length), 0);

    const byok = await chargeTrialWithWallet({
      store,
      billing: billing.client,
      markupBps: 1500,
      tenantId: externalSeed.workspaceId,
      workspaceId: externalSeed.workspaceId,
      runId: externalSeed.run.id,
      trialId: externalTrial!.id,
      targetKind: "http-json",
      provenance: resolveTargetCostProvenance({ kind: "http-json", credentialSource: "workspace_secret_ref" }),
      runMaxCostUsd: 5,
      currentRunCostUsd: 0,
      execute: async () => ({ result: "byok-done", reportedCostUsd: 0.005 }),
    });
    assert.equal(byok.billedMicroUsd, 0n);
    assert.equal(byok.provenance.fundingSource, "customer_byok");
    assert.equal(billing.requests.length, 0);

    // 2. A Spectra-owned managed grader is reserved, executed and settled once
    // at 15% markup on the canonical tenant with the local workspace attribution.
    const graderSeed = await seedPgRun(store, { maxCostUsd: 5, cases: 1 });
    const graderTrial = await store.claimNextTrial("worker-grader", 30_000);
    assert.ok(graderTrial);
    const grader = await chargeManagedGraderWithWallet({
      store,
      billing: billing.client,
      markupBps: 1500,
      tenantId: graderSeed.workspaceId,
      workspaceId: graderSeed.workspaceId,
      runId: graderSeed.run.id,
      trialId: graderTrial!.id,
      maxBaseCostUsd: 0.002,
      bounds: { model: "managed-judge", maxOutputTokens: 256, maxSteps: 1 },
      execute: async () => ({
        result: { score: 0.9 },
        actualBaseCostUsd: 0.001,
        reportedCostUsd: 0.001,
        costSource: "provider_reported",
      }),
    });
    assert.equal(grader.billedMicroUsd, 1150n);
    assert.equal(billing.requests.filter((request) => request.path === "/internal/credits/reserve").length, 1);
    assert.equal(billing.requests.filter((request) => request.path.endsWith("/settle")).length, 1);
    assert.equal(billing.ledger.length, 1);
    assert.equal(billing.ledger[0]!.amountMicroUsd, "1150");
    const operations = await store.listBillingOperationsForRun(graderSeed.run.id);
    assert.equal(operations.length, 1);
    assert.equal(operations[0]!.operationKind, "grader");
    assert.equal(operations[0]!.status, "settled");
    assert.equal(operations[0]!.billedMicroUsd, "1150");
    assert.equal((operations[0]!.receipt as Record<string, unknown>).ledgerId, "crl_1");
    assert.equal((await store.getRun(graderSeed.workspaceId, graderSeed.run.id))!.billedMicroUsd, "1150");
    const afterSettleRequests = billing.requests.length;
    const replay = await recoverSpectraBillingOperations({ store, billing: billing.client, now: new Date(Date.now() + 5000) });
    assert.equal(replay.settled, 0);
    assert.equal(billing.requests.length, afterSettleRequests);
    assert.equal(billing.ledger.length, 1);

    // 3. Concurrent operations against the final remaining run budget admit
    // exactly one; the loser stops before calling Billing.
    const budgetSeed = await seedPgRun(store, { maxCostUsd: 0.0015, cases: 2 });
    const firstTrial = await store.claimNextTrial("worker-budget-a", 30_000);
    const secondTrial = await store.claimNextTrial("worker-budget-b", 30_000);
    assert.ok(firstTrial && secondTrial);
    let releaseFirst!: () => void;
    const firstEntered = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let gate!: () => void;
    const gatePromise = new Promise<void>((resolve) => { gate = resolve; });
    let firstExecuted = false;
    const firstCharge = chargeManagedGraderWithWallet({
      store,
      billing: billing.client,
      markupBps: 1500,
      tenantId: budgetSeed.workspaceId,
      workspaceId: budgetSeed.workspaceId,
      runId: budgetSeed.run.id,
      trialId: firstTrial!.id,
      graderKey: "budget-a",
      maxBaseCostUsd: 0.001,
      bounds: { maxSteps: 1 },
      execute: async () => {
        firstExecuted = true;
        releaseFirst();
        await gatePromise;
        return { result: "first", actualBaseCostUsd: 0.001, costSource: "provider_reported" };
      },
    });
    await firstEntered;
    const requestsBeforeSecond = billing.requests.length;
    const second = await chargeManagedGraderWithWallet({
      store,
      billing: billing.client,
      markupBps: 1500,
      tenantId: budgetSeed.workspaceId,
      workspaceId: budgetSeed.workspaceId,
      runId: budgetSeed.run.id,
      trialId: secondTrial!.id,
      graderKey: "budget-b",
      maxBaseCostUsd: 0.001,
      bounds: { maxSteps: 1 },
      execute: async () => {
        throw new Error("second must not execute");
      },
    }).catch((error) => error);
    assert.equal(firstExecuted, true);
    assert.ok(second instanceof Error);
    assert.match(second.message, /run budget/i);
    assert.equal(billing.requests.length, requestsBeforeSecond, "losing admission must not call Billing");
    gate();
    const firstResult = await firstCharge;
    assert.equal(firstResult.billedMicroUsd, 1150n);
    const budgetOperations = await store.listBillingOperationsForRun(budgetSeed.run.id);
    assert.equal(budgetOperations.length, 1);
    assert.equal(budgetOperations[0]!.reference, `spectra:grader:${budgetSeed.run.id}:${firstTrial!.id}:budget-a`);
    assert.equal(billing.reserved(), 0n);

    // 4. Settle outage leaves a durable pending intent; worker recovery settles
    // once without repeating provider work or changing the price.
    const outageSeed = await seedPgRun(store, { maxCostUsd: 5, cases: 1 });
    const outageTrial = await store.claimNextTrial("worker-outage", 30_000);
    assert.ok(outageTrial);
    billing.failNextSettle(1);
    let executions = 0;
    const outage = await chargeManagedGraderWithWallet({
      store,
      billing: billing.client,
      markupBps: 1500,
      tenantId: outageSeed.workspaceId,
      workspaceId: outageSeed.workspaceId,
      runId: outageSeed.run.id,
      trialId: outageTrial!.id,
      maxBaseCostUsd: 0.002,
      bounds: { maxSteps: 1 },
      execute: async () => {
        executions += 1;
        return { result: "delivered", actualBaseCostUsd: 0.001, costSource: "provider_reported" };
      },
    });
    assert.equal(outage.result, "delivered");
    assert.equal(executions, 1);
    const pending = await store.listBillingOperationsForRun(outageSeed.run.id);
    assert.equal(pending[0]!.status, "settlement_pending");
    assert.equal(pending[0]!.billedMicroUsd, "1150");
    const recovered = await recoverSpectraBillingOperations({
      store,
      billing: billing.client,
      now: new Date(Date.now() + 5000),
    });
    assert.equal(recovered.settled, 1);
    const settled = await store.getBillingOperation(pending[0]!.reference);
    assert.equal(settled!.status, "settled");
    assert.equal(settled!.billedMicroUsd, "1150");
    assert.equal((settled!.receipt as Record<string, unknown>).chargedMicroUsd, "1150");
    const outageTrialAfter = (await store.getTrials(outageSeed.run.id)).find((trial) => trial.id === outageTrial!.id);
    const outageBilling = outageTrialAfter?.billing?.find((entry) => entry.reference === settled!.reference);
    assert.equal(outageBilling?.status, "settled");
    assert.equal(outageBilling?.billedMicroUsd, "1150");
    assert.equal((outageBilling?.receipt as Record<string, unknown>).ledgerId, settled!.receipt!.ledgerId);
    assert.equal(executions, 1);
    const ledgerBeforeReplay = billing.ledger.length;
    await recoverSpectraBillingOperations({ store, billing: billing.client, now: new Date(Date.now() + 10000) });
    assert.equal(billing.ledger.length, ledgerBeforeReplay);

    // 5. Cancellation releases the reservation without a wallet debit.
    const cancelSeed = await seedPgRun(store, { maxCostUsd: 5, cases: 1 });
    const cancelTrial = await store.claimNextTrial("worker-cancel-pg", 30_000);
    assert.ok(cancelTrial);
    const admission = await store.admitBillingOperation({
      reference: `spectra:grader:${cancelSeed.run.id}:${cancelTrial!.id}:cancel`,
      workspaceId: cancelSeed.workspaceId,
      runId: cancelSeed.run.id,
      trialId: cancelTrial!.id,
      operationKind: "grader",
      tenantId: cancelSeed.workspaceId,
      fundingSource: "spectra_managed",
      chargeOwner: "spectra",
      credentialSource: "spectra_managed_grader_provider",
      reservedMicroUsd: "1150",
      markupBps: 1500,
    });
    assert.equal(admission.admitted, true);
    const reserved = await billing.client.reserveCredits({
      tenantId: cancelSeed.workspaceId,
      workspaceId: cancelSeed.workspaceId,
      amountMicroUsd: "1150",
      idempotencyKey: admission.operation!.reference,
      reference: admission.operation!.reference,
      ttlSeconds: 900,
    });
    assert.equal(reserved.reserved, true);
    await store.markBillingOperationReserved(admission.operation!.reference, { reservationId: reserved.reservationId! });
    await store.cancelRun(cancelSeed.workspaceId, cancelSeed.run.id);
    assert.equal((await store.getBillingOperation(admission.operation!.reference))!.status, "release_pending");
    const cancelRecovery = await recoverSpectraBillingOperations({
      store,
      billing: billing.client,
      now: new Date(Date.now() + 5000),
    });
    assert.ok(cancelRecovery.released >= 1);
    assert.equal((await store.getBillingOperation(admission.operation!.reference))!.status, "released");
    assert.equal((await store.getRun(cancelSeed.workspaceId, cancelSeed.run.id))!.billedMicroUsd, "0");
  } finally {
    await billing.close().catch(() => undefined);
    if (pool) await pool.end().catch(() => undefined);
    if (created) {
      assert.match(databaseName, /^spectra_charge_[a-f0-9]{12}$/);
      await admin.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`).catch(() => undefined);
    }
    await admin.end().catch(() => undefined);
  }
});


test("Fake Billing HTTP + real PostgreSQL: managed unknown cost, over-ceiling and ambiguous failure retain reconciliation holds; replay conflicts are explicit", { skip }, async () => {
  const admin = new Client({ connectionString: baseDatabaseUrl });
  await admin.connect();
  const databaseName = `spectra_recon_${randomBytes(6).toString("hex")}`;
  let created = false;
  let pool: Pool | null = null;
  const billing = await startFakeBilling();
  try {
    await admin.query(`CREATE DATABASE "${databaseName}"`);
    created = true;
    pool = new Pool({ connectionString: databaseUrlFor(baseDatabaseUrl!, databaseName), max: 12 });
    pool.on("error", () => undefined);
    await runMigrations(pool, schemaDirectory);
    const store = new PostgresSpectraStore(pool);
    const countPaths = (suffix: string) => billing.requests.filter((request) => request.path.endsWith(suffix)).length;

    // 1. Provider success without measured provider cost: no fabricated debit,
    // hold retained, durable reconciliation state, no provider re-execution.
    const unknownSeed = await seedPgRun(store, { maxCostUsd: 5, cases: 1 });
    const unknownTrial = await store.claimNextTrial("worker-unknown", 30_000);
    assert.ok(unknownTrial);
    const unknownBefore = billing.requests.length;
    let unknownExecutions = 0;
    const unknown = await chargeManagedGraderWithWallet({
      store,
      billing: billing.client,
      markupBps: 1500,
      tenantId: unknownSeed.workspaceId,
      workspaceId: unknownSeed.workspaceId,
      runId: unknownSeed.run.id,
      trialId: unknownTrial!.id,
      graderKey: "unknown",
      maxBaseCostUsd: 0.002,
      bounds: { model: "judge", maxSteps: 1 },
      execute: async () => {
        unknownExecutions += 1;
        return { result: "delivered-unknown", reportedCostUsd: 0.001, costSource: "provider_reported" };
      },
    });
    assert.equal(unknown.result, "delivered-unknown");
    assert.equal(unknown.billedMicroUsd, 0n);
    assert.equal(unknown.billing.status, "reconciliation_required");
    const unknownRef = unknown.billing.reference!;
    const unknownOps = await store.listBillingOperationsForRun(unknownSeed.run.id);
    assert.equal(unknownOps.length, 1);
    assert.equal(unknownOps[0]!.status, "reconciliation_required");
    assert.equal(unknownOps[0]!.actualBaseMicroUsd, null);
    assert.equal(unknownOps[0]!.billedMicroUsd, null);
    assert.equal(unknownOps[0]!.metadata.reconciliationReason, "actual_cost_missing");
    assert.equal(unknownOps[0]!.metadata.safeChargePolicy, "hold_reservation_no_fabricated_debit_until_reconciled");
    assert.equal(countPaths("/settle"), 0);
    assert.equal(countPaths("/release"), 0);
    assert.equal(billing.requests.slice(unknownBefore).filter((request) => request.path === "/internal/credits/reserve").length, 1);
    const unknownRun = await store.getRun(unknownSeed.workspaceId, unknownSeed.run.id);
    assert.equal(unknownRun!.billedMicroUsd, "0");
    assert.equal(unknownRun!.reservedBilledMicroUsd, "2300");
    const unknownTrialAfter = (await store.getTrials(unknownSeed.run.id)).find((trial) => trial.id === unknownTrial!.id);
    assert.equal(unknownTrialAfter?.billing?.[0]?.status, "reconciliation_required");
    assert.equal(unknownTrialAfter?.billing?.[0]?.pricingBasis, "actual_usage_unavailable");
    assert.equal((await recoverSpectraBillingOperations({ store, billing: billing.client, now: new Date(Date.now() + 10_000) })).settled, 0);
    assert.equal((await recoverSpectraBillingOperations({ store, billing: billing.client, now: new Date(Date.now() + 20_000) })).released, 0);
    await assert.rejects(
      chargeManagedGraderWithWallet({
        store,
        billing: billing.client,
        markupBps: 1500,
        tenantId: unknownSeed.workspaceId,
        workspaceId: unknownSeed.workspaceId,
        runId: unknownSeed.run.id,
        trialId: unknownTrial!.id,
        graderKey: "unknown",
        maxBaseCostUsd: 0.002,
        execute: async () => {
          unknownExecutions += 1;
          return { result: "must-not-repeat", actualBaseCostUsd: 0.001 };
        },
      }),
      (error: unknown) => error instanceof TargetExecutionError && error.code === "billing_operation_conflict",
    );
    assert.equal(unknownExecutions, 1);

    // Replay conflict details: identical admission replays the original record;
    // changed reservation details are rejected without mutating it.
    const replayAdmission = await store.admitBillingOperation({
      reference: unknownRef,
      workspaceId: unknownSeed.workspaceId,
      runId: unknownSeed.run.id,
      trialId: unknownTrial!.id,
      operationKind: "grader",
      tenantId: unknownSeed.workspaceId,
      fundingSource: "spectra_managed",
      chargeOwner: "spectra",
      credentialSource: "spectra_managed_grader_provider",
      reservedMicroUsd: "2300",
      markupBps: 1500,
    });
    assert.equal(replayAdmission.admitted, true);
    assert.equal(replayAdmission.replayed, true);
    assert.equal(replayAdmission.operation!.status, "reconciliation_required");
    const conflictAdmission = await store.admitBillingOperation({
      reference: unknownRef,
      workspaceId: unknownSeed.workspaceId,
      runId: unknownSeed.run.id,
      trialId: unknownTrial!.id,
      operationKind: "grader",
      tenantId: unknownSeed.workspaceId,
      fundingSource: "spectra_managed",
      chargeOwner: "spectra",
      credentialSource: "spectra_managed_grader_provider",
      reservedMicroUsd: "2400",
      markupBps: 1500,
    });
    assert.equal(conflictAdmission.admitted, false);
    assert.equal(conflictAdmission.rejectionReason, "reference_conflict");
    assert.equal(conflictAdmission.operation!.reservedMicroUsd, "2300");
    assert.equal((await store.getBillingOperation(unknownRef))!.status, "reconciliation_required");

    // 2. Measured provider cost over the reserved ceiling records the true
    // cost and required charge instead of silently capping and settling.
    const overSeed = await seedPgRun(store, { maxCostUsd: 5, cases: 1 });
    const overTrial = await store.claimNextTrial("worker-over", 30_000);
    assert.ok(overTrial);
    const over = await chargeManagedGraderWithWallet({
      store,
      billing: billing.client,
      markupBps: 1500,
      tenantId: overSeed.workspaceId,
      workspaceId: overSeed.workspaceId,
      runId: overSeed.run.id,
      trialId: overTrial!.id,
      graderKey: "over",
      maxBaseCostUsd: 0.002,
      bounds: { model: "judge", maxSteps: 1 },
      execute: async () => ({ result: "delivered-over", actualBaseCostUsd: 0.003, costSource: "provider_reported" }),
    });
    assert.equal(over.billedMicroUsd, 0n);
    assert.equal(over.billing.status, "reconciliation_required");
    const overOps = await store.listBillingOperationsForRun(overSeed.run.id);
    assert.equal(overOps[0]!.status, "reconciliation_required");
    assert.equal(overOps[0]!.actualBaseMicroUsd, "3000");
    assert.equal(overOps[0]!.billedMicroUsd, null);
    assert.equal(overOps[0]!.metadata.requestedBilledMicroUsd, "3450");
    assert.equal(overOps[0]!.metadata.reservedCeilingMicroUsd, "2300");
    assert.equal(overOps[0]!.metadata.overCeilingMicroUsd, "1150");
    assert.equal(overOps[0]!.metadata.safeChargePolicy, "hold_reservation_no_auto_settle_above_ceiling_until_reconciled");
    assert.equal(countPaths("/settle"), 0);
    assert.equal(countPaths("/release"), 0);
    const overRun = await store.getRun(overSeed.workspaceId, overSeed.run.id);
    assert.equal(overRun!.billedMicroUsd, "0");
    assert.equal(overRun!.reservedBilledMicroUsd, "2300");

    // 3. Ambiguous execution failure retains the hold for reconciliation and
    // blocks blind retry; a definitively failed call releases its hold.
    const ambiguousSeed = await seedPgRun(store, { maxCostUsd: 5, cases: 1 });
    const ambiguousTrial = await store.claimNextTrial("worker-ambiguous", 30_000);
    assert.ok(ambiguousTrial);
    let ambiguousExecutions = 0;
    await assert.rejects(
      chargeManagedGraderWithWallet({
        store,
        billing: billing.client,
        markupBps: 1500,
        tenantId: ambiguousSeed.workspaceId,
        workspaceId: ambiguousSeed.workspaceId,
        runId: ambiguousSeed.run.id,
        trialId: ambiguousTrial!.id,
        graderKey: "ambiguous",
        maxBaseCostUsd: 0.002,
        execute: async () => {
          ambiguousExecutions += 1;
          throw new Error("socket timeout after provider dispatch");
        },
      }),
      /socket timeout/,
    );
    const ambiguousOps = await store.listBillingOperationsForRun(ambiguousSeed.run.id);
    assert.equal(ambiguousOps[0]!.status, "reconciliation_required");
    assert.equal(ambiguousOps[0]!.metadata.reconciliationReason, "ambiguous_execution_outcome");
    assert.equal(ambiguousOps[0]!.metadata.safeChargePolicy, "hold_reservation_no_auto_release_or_settle_until_reconciled");
    assert.equal((await store.getRun(ambiguousSeed.workspaceId, ambiguousSeed.run.id))!.reservedBilledMicroUsd, "2300");
    assert.equal(countPaths("/settle"), 0);
    assert.equal(countPaths("/release"), 0);
    await assert.rejects(
      chargeManagedGraderWithWallet({
        store,
        billing: billing.client,
        markupBps: 1500,
        tenantId: ambiguousSeed.workspaceId,
        workspaceId: ambiguousSeed.workspaceId,
        runId: ambiguousSeed.run.id,
        trialId: ambiguousTrial!.id,
        graderKey: "ambiguous",
        maxBaseCostUsd: 0.002,
        execute: async () => {
          ambiguousExecutions += 1;
          return { result: "must-not-repeat", actualBaseCostUsd: 0.001 };
        },
      }),
      (error: unknown) => error instanceof TargetExecutionError && error.code === "billing_operation_conflict",
    );
    assert.equal(ambiguousExecutions, 1);

    const definitiveSeed = await seedPgRun(store, { maxCostUsd: 5, cases: 1 });
    const definitiveTrial = await store.claimNextTrial("worker-definitive", 30_000);
    assert.ok(definitiveTrial);
    await assert.rejects(
      chargeManagedGraderWithWallet({
        store,
        billing: billing.client,
        markupBps: 1500,
        tenantId: definitiveSeed.workspaceId,
        workspaceId: definitiveSeed.workspaceId,
        runId: definitiveSeed.run.id,
        trialId: definitiveTrial!.id,
        graderKey: "definitive",
        maxBaseCostUsd: 0.002,
        classifyExecutionFailure: () => "definitive_no_cost",
        execute: async () => {
          throw new Error("provider rejected request before work");
        },
      }),
      /provider rejected request/,
    );
    const definitiveOps = await store.listBillingOperationsForRun(definitiveSeed.run.id);
    assert.equal(definitiveOps[0]!.status, "released");
    assert.equal(definitiveOps[0]!.releaseReason, "execution_failed_definitive_no_cost");
    const definitiveRun = await store.getRun(definitiveSeed.workspaceId, definitiveSeed.run.id);
    assert.equal(definitiveRun!.billedMicroUsd, "0");
    assert.equal(definitiveRun!.reservedBilledMicroUsd, "0");
    assert.equal(countPaths("/release"), 1);
  } finally {
    await billing.close().catch(() => undefined);
    if (pool) await pool.end().catch(() => undefined);
    if (created) {
      assert.match(databaseName, /^spectra_recon_[a-f0-9]{12}$/);
      await admin.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`).catch(() => undefined);
    }
    await admin.end().catch(() => undefined);
  }
});

test("Fake Billing HTTP + real PostgreSQL: mixed target and grader budget aggregation is funding-specific and per-run", { skip }, async () => {
  const admin = new Client({ connectionString: baseDatabaseUrl });
  await admin.connect();
  const databaseName = `spectra_budget_${randomBytes(6).toString("hex")}`;
  let created = false;
  let pool: Pool | null = null;
  const billing = await startFakeBilling();
  try {
    await admin.query(`CREATE DATABASE "${databaseName}"`);
    created = true;
    pool = new Pool({ connectionString: databaseUrlFor(baseDatabaseUrl!, databaseName), max: 12 });
    pool.on("error", () => undefined);
    await runMigrations(pool, schemaDirectory);
    const store = new PostgresSpectraStore(pool);

    // External target cost stays in the run budget alongside a separately
    // managed grader; the next admission is rejected by the per-run ceiling.
    const mixedSeed = await seedPgRun(store, { maxCostUsd: 0.003, cases: 2 });
    const mixedTrial = await store.claimNextTrial("worker-mixed", 30_000);
    assert.ok(mixedTrial);
    const external = await chargeTrialWithWallet({
      store,
      billing: billing.client,
      markupBps: 1500,
      tenantId: mixedSeed.workspaceId,
      workspaceId: mixedSeed.workspaceId,
      runId: mixedSeed.run.id,
      trialId: mixedTrial!.id,
      targetKind: "http-json",
      provenance: resolveTargetCostProvenance({ kind: "http-json", credentialSource: "target_headers" }),
      runMaxCostUsd: 0.003,
      currentRunCostUsd: 0,
      execute: async () => ({ result: "external", reportedCostUsd: 0.0005 }),
    });
    assert.equal(external.billedMicroUsd, 0n);
    const grader = await chargeManagedGraderWithWallet({
      store,
      billing: billing.client,
      markupBps: 1500,
      tenantId: mixedSeed.workspaceId,
      workspaceId: mixedSeed.workspaceId,
      runId: mixedSeed.run.id,
      trialId: mixedTrial!.id,
      graderKey: "mixed",
      maxBaseCostUsd: 0.002,
      execute: async () => ({ result: "graded", actualBaseCostUsd: 0.001, costSource: "provider_reported" }),
    });
    assert.equal(grader.billedMicroUsd, 1150n);
    await store.completeTrial({
      trialId: mixedTrial!.id,
      workerId: "worker-mixed",
      status: "passed",
      actual: "external output",
      grades: [],
      passed: true,
      latencyMs: 1,
      costUsd: 0.0005,
      error: null,
      completedAt: new Date().toISOString(),
      billing: [
        {
          operationKind: "target",
          fundingSource: "external",
          chargeOwner: "none",
          credentialSource: "target_headers",
          status: "not_billable",
        },
        {
          operationKind: "grader",
          fundingSource: "spectra_managed",
          chargeOwner: "spectra",
          credentialSource: "spectra_managed_grader_provider",
          reference: grader.billing.reference,
          status: "settled",
          billedMicroUsd: "1150",
        },
      ],
    });
    const mixedNext = await store.claimNextTrial("worker-mixed-next", 30_000);
    assert.ok(mixedNext);
    const requestsBefore = billing.requests.length;
    await assert.rejects(
      chargeManagedGraderWithWallet({
        store,
        billing: billing.client,
        markupBps: 1500,
        tenantId: mixedSeed.workspaceId,
        workspaceId: mixedSeed.workspaceId,
        runId: mixedSeed.run.id,
        trialId: mixedNext!.id,
        graderKey: "mixed-next",
        maxBilledMicroUsd: 1500n,
        execute: async () => ({ result: "must-not-run", actualBaseCostUsd: 0.0001, costSource: "provider_reported" }),
      }),
      (error: unknown) => error instanceof TargetExecutionError && error.code === "run_cost_limit_exceeded",
    );
    assert.equal(billing.requests.length, requestsBefore, "rejected mixed-budget admission must not call Billing");

    // A new run in the same workspace still gets the full per-run ceiling;
    // prior workspace history is not treated as a lifetime cap.
    const suite = await store.createSuite({
      workspaceId: mixedSeed.workspaceId,
      name: "Fresh run suite",
      cases: [{ id: "case-0", title: "Case", input: "in", expected: "out", grader: { type: "equals" } }],
      createdBy: mixedSeed.run.createdBy,
    });
    const target = (await store.listTargets(mixedSeed.workspaceId))[0]!;
    const { run: freshRun } = await store.createRun({
      workspaceId: mixedSeed.workspaceId,
      suiteId: suite.id,
      targetId: target.id,
      idempotencyKey: null,
      concurrency: 1,
      createdBy: mixedSeed.run.createdBy!,
      createdByEmail: "budget@example.test",
      createdByName: "Budget Test",
    });
    const freshTrial = await store.claimNextTrial("worker-fresh-run", 30_000);
    assert.ok(freshTrial && freshTrial.runId === freshRun.id);
    const fresh = await chargeManagedGraderWithWallet({
      store,
      billing: billing.client,
      markupBps: 1500,
      tenantId: mixedSeed.workspaceId,
      workspaceId: mixedSeed.workspaceId,
      runId: freshRun.id,
      trialId: freshTrial!.id,
      graderKey: "fresh",
      maxBilledMicroUsd: 2000n,
      execute: async () => ({ result: "fresh", actualBaseCostUsd: 0.001, costSource: "provider_reported" }),
    });
    assert.equal(fresh.billedMicroUsd, 1150n);

    // A managed target's trial.cost_usd is not added on top of its wallet
    // charge; a later operation still fits the remaining per-run budget.
    const managedSeed = await seedPgRun(store, { maxCostUsd: 0.0016, cases: 2 });
    const managedTrial = await store.claimNextTrial("worker-managed-target", 30_000);
    assert.ok(managedTrial);
    const targetCharge = await chargeManagedOperation({
      store,
      billing: billing.client,
      markupBps: 1500,
      tenantId: managedSeed.workspaceId,
      workspaceId: managedSeed.workspaceId,
      runId: managedSeed.run.id,
      trialId: managedTrial!.id,
      operationKind: "target",
      maxBaseCostUsd: 0.001,
      execute: async () => ({ result: "managed", actualBaseCostUsd: 0.001, costSource: "provider_reported" }),
    });
    assert.equal(targetCharge.billedMicroUsd, 1150n);
    await store.completeTrial({
      trialId: managedTrial!.id,
      workerId: "worker-managed-target",
      status: "passed",
      actual: "managed output",
      grades: [],
      passed: true,
      latencyMs: 1,
      costUsd: 0.001,
      error: null,
      completedAt: new Date().toISOString(),
    });
    const managedNext = await store.claimNextTrial("worker-managed-next", 30_000);
    assert.ok(managedNext);
    const second = await chargeManagedGraderWithWallet({
      store,
      billing: billing.client,
      markupBps: 1500,
      tenantId: managedSeed.workspaceId,
      workspaceId: managedSeed.workspaceId,
      runId: managedSeed.run.id,
      trialId: managedNext!.id,
      graderKey: "managed-next",
      maxBilledMicroUsd: 400n,
      execute: async () => ({ result: "second", actualBaseCostUsd: 0.0003, costSource: "provider_reported" }),
    });
    assert.equal(second.billedMicroUsd, 345n);
  } finally {
    await billing.close().catch(() => undefined);
    if (pool) await pool.end().catch(() => undefined);
    if (created) {
      assert.match(databaseName, /^spectra_budget_[a-f0-9]{12}$/);
      await admin.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`).catch(() => undefined);
    }
    await admin.end().catch(() => undefined);
  }
});
