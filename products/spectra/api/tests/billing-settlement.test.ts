import test from "node:test";
import assert from "node:assert/strict";
import {
  applyMarkupMicroUsd,
  chargeManagedGraderWithWallet,
  chargeManagedOperation,
  chargeTrialWithWallet,
  maxBilledCeilingMicroUsd,
  recoverSpectraBillingOperations,
  resolveGraderCostProvenance,
  resolveTargetCostProvenance,
  spectraMarkupBps,
  usdToMicroUsd,
} from "../src/billing.js";
import { TargetExecutionError } from "../src/engine.js";
import { MemorySpectraStore } from "../src/store/memory.js";
import { runWorkerOnce } from "../src/worker.js";
import type { RunRecord, TrialRecord } from "../src/types.js";

function fakeBilling(options: {
  reserved?: boolean;
  rejectionReason?: "insufficient_balance" | "spend_cap_exceeded";
  failReserve?: boolean;
  settleFailures?: number;
  releaseFailures?: number;
  availableMicroUsd?: string;
} = {}) {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const reservations = new Map<string, {
    id: string;
    idempotencyKey: string;
    status: "reserved" | "settled" | "released";
    reservedMicroUsd: string;
    chargedMicroUsd?: string;
  }>();
  let settleFailures = options.settleFailures ?? 0;
  let releaseFailures = options.releaseFailures ?? 0;
  let nextId = 0;
  const available = () => BigInt(options.availableMicroUsd ?? "1000000");
  const client = {
    reserveCredits: async (input: Record<string, unknown>) => {
      calls.push({ method: "reserveCredits", args: [input] });
      if (options.failReserve) throw new Error("billing unavailable");
      const idempotencyKey = String(input.idempotencyKey);
      const existing = [...reservations.values()].find((entry) => entry.idempotencyKey === idempotencyKey);
      if (existing) {
        return {
          reserved: existing.status === "reserved" || existing.status === "settled",
          replayed: true,
          reservationId: existing.id,
          status: existing.status,
          reservedMicroUsd: existing.reservedMicroUsd,
          availableMicroUsd: available().toString(),
          requiredMicroUsd: String(input.amountMicroUsd),
          rejectionReason: null,
        };
      }
      if (options.reserved === false) {
        return {
          reserved: false,
          replayed: false,
          reservationId: null,
          status: null,
          reservedMicroUsd: "0",
          availableMicroUsd: available().toString(),
          requiredMicroUsd: String(input.amountMicroUsd),
          rejectionReason: options.rejectionReason ?? "insufficient_balance",
        };
      }
      nextId += 1;
      const id = `res_${nextId}`;
      reservations.set(id, {
        id,
        idempotencyKey,
        status: "reserved",
        reservedMicroUsd: String(input.amountMicroUsd),
      });
      return {
        reserved: true,
        replayed: false,
        reservationId: id,
        status: "reserved",
        reservedMicroUsd: String(input.amountMicroUsd),
        availableMicroUsd: available().toString(),
        requiredMicroUsd: String(input.amountMicroUsd),
        rejectionReason: null,
      };
    },
    settleCreditReservation: async (id: string, input: Record<string, unknown>) => {
      calls.push({ method: "settleCreditReservation", args: [id, input] });
      if (settleFailures > 0) {
        settleFailures -= 1;
        throw new Error("billing temporarily unavailable");
      }
      const reservation = reservations.get(id);
      if (!reservation) throw new Error("reservation not found");
      if (reservation.status === "released") throw new Error("reservation was released");
      const replayed = reservation.status === "settled";
      reservation.status = "settled";
      reservation.chargedMicroUsd = String(input.actualMicroUsd);
      return {
        settled: true,
        replayed,
        reservationId: id,
        status: "settled",
        chargedMicroUsd: String(input.actualMicroUsd),
        shortfallMicroUsd: "0",
        balance: (available() - BigInt(String(input.actualMicroUsd))).toString(),
        ledgerId: `crl_${id}`,
      };
    },
    releaseCreditReservation: async (id: string, input: Record<string, unknown>) => {
      calls.push({ method: "releaseCreditReservation", args: [id, input] });
      if (releaseFailures > 0) {
        releaseFailures -= 1;
        throw new Error("billing temporarily unavailable");
      }
      const reservation = reservations.get(id);
      if (!reservation) throw new Error("reservation not found");
      if (reservation.status === "settled") throw new Error("reservation already settled");
      const replayed = reservation.status === "released";
      reservation.status = "released";
      return { released: true, replayed, reservationId: id, status: "released" };
    },
  };
  return { calls, client, reservations };
}

async function seedRun(
  store: MemorySpectraStore,
  options: { maxCostUsd?: number; cases?: number; targetKind?: "fixture" | "http-json" } = {},
): Promise<{ workspaceId: string; run: RunRecord; trials: TrialRecord[] }> {
  const account = await store.ensureAccount({
    issuer: "test",
    subject: `billing-${Math.random()}@example.com`,
    email: `billing-${Math.random()}@example.com`,
    displayName: "Billing Test",
  });
  const workspace = await store.ensurePersonalWorkspace(account.id);
  if (options.maxCostUsd !== undefined) {
    await store.updateWorkspace(workspace.id, {
      limits: { maxCasesPerRun: 100, maxConcurrentRuns: 10, maxCostUsd: options.maxCostUsd, maxRunsPerDay: 100 },
    });
  }
  const suite = await store.createSuite({
    workspaceId: workspace.id,
    name: "Billing suite",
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
    name: "Target",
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

test("applyMarkupMicroUsd applies 15% default markup with ceiling rounding", () => {
  assert.equal(spectraMarkupBps({}), 1500);
  assert.equal(applyMarkupMicroUsd(0n, 1500), 0n);
  assert.equal(applyMarkupMicroUsd(1000n, 1500), 1150n);
  assert.equal(applyMarkupMicroUsd(1n, 1500), 2n);
  assert.equal(usdToMicroUsd(0.003), 3000n);
  assert.equal(applyMarkupMicroUsd(usdToMicroUsd(0.003), 1500), 3450n);
  assert.equal(maxBilledCeilingMicroUsd(0.003, 1500), 3450n);
});

test("fixture target bypasses wallet reservation completely", async () => {
  const billing = fakeBilling();
  const { result, billedMicroUsd, provenance, billing: summary } = await chargeTrialWithWallet({
    billing: billing.client as never,
    markupBps: 1500,
    workspaceId: "ws_1",
    runId: "run_1",
    trialId: "tr_1",
    targetKind: "fixture",
    runMaxCostUsd: 1,
    currentRunCostUsd: 0,
    execute: async () => ({ result: "ok", reportedCostUsd: 0 }),
  });
  assert.equal(result, "ok");
  assert.equal(billedMicroUsd, 0n);
  assert.equal(billing.calls.length, 0);
  assert.equal(provenance.fundingSource, "free");
  assert.equal(provenance.chargeOwner, "none");
  assert.equal(summary.status, "not_billable");
});

test("external HTTP target with nonzero reported cost incurs zero wallet debit", async () => {
  const billing = fakeBilling();
  const { result, billedMicroUsd, reportedCostUsd, provenance, billing: summary } = await chargeTrialWithWallet({
    billing: billing.client as never,
    markupBps: 1500,
    workspaceId: "ws_1",
    runId: "run_1",
    trialId: "tr_http",
    targetKind: "http-json",
    runMaxCostUsd: 5,
    currentRunCostUsd: 0,
    execute: async () => ({ result: { score: 1 }, actualCostUsd: 0.005, costSource: "reported" }),
  });
  assert.deepEqual(result, { score: 1 });
  assert.equal(billedMicroUsd, 0n);
  assert.equal(reportedCostUsd, 0.005);
  assert.equal(billing.calls.length, 0);
  assert.equal(provenance.chargeOwner, "none");
  assert.notEqual(provenance.fundingSource, "spectra_managed");
  assert.equal(summary.chargeOwner, "none");
  assert.equal(summary.status, "not_billable");
});

test("BYOK Nexus target with nonzero reported cost incurs zero Spectra wallet debit", async () => {
  const billing = fakeBilling();
  const { billedMicroUsd, reportedCostUsd, provenance } = await chargeTrialWithWallet({
    billing: billing.client as never,
    markupBps: 1500,
    workspaceId: "ws_1",
    runId: "run_nexus",
    trialId: "tr_nexus",
    targetKind: "nexus",
    provenance: resolveTargetCostProvenance({ kind: "nexus", credentialSource: "agent_server_connection" }),
    runMaxCostUsd: 5,
    currentRunCostUsd: 0,
    execute: async () => ({
      result: "byok",
      reportedCostUsd: 0.005,
      upstreamChargeReference: "nexus:run:22222222-2222-4222-8222-222222222222",
    }),
  });
  assert.equal(billedMicroUsd, 0n);
  assert.equal(reportedCostUsd, 0.005);
  assert.equal(billing.calls.length, 0);
  assert.equal(provenance.chargeOwner, "none");
  assert.equal(provenance.credentialSource, "agent_server_connection");
  assert.equal(provenance.upstreamReference, "nexus:run:22222222-2222-4222-8222-222222222222");
});

test("runtime CLI target reported cost is analytics only", async () => {
  const billing = fakeBilling();
  const { billedMicroUsd, reportedCostUsd, provenance } = await chargeTrialWithWallet({
    billing: billing.client as never,
    markupBps: 1500,
    workspaceId: "ws_1",
    runId: "run_cli",
    trialId: "tr_cli",
    targetKind: "codex",
    provenance: resolveTargetCostProvenance({ kind: "codex", credentialSource: "host_runtime_env" }),
    runMaxCostUsd: 5,
    currentRunCostUsd: 0,
    execute: async () => ({ result: "cli", reportedCostUsd: 0.004 }),
  });
  assert.equal(billedMicroUsd, 0n);
  assert.equal(reportedCostUsd, 0.004);
  assert.equal(billing.calls.length, 0);
  assert.equal(provenance.chargeOwner, "none");
  assert.equal(provenance.fundingSource, "customer_byok");
});

test("managed grader reserves ceiling, executes, and settles 15% markup once with separate reference", async () => {
  const store = new MemorySpectraStore();
  const { workspaceId, run, trials } = await seedRun(store, { maxCostUsd: 5, cases: 1 });
  const claimed = await store.claimNextTrial("worker-1", 30_000);
  assert.ok(claimed);
  const billing = fakeBilling();
  const summaries: unknown[] = [];
  const result = await chargeManagedGraderWithWallet({
    store,
    billing: billing.client as never,
    markupBps: 1500,
    tenantId: "core-org-1",
    workspaceId,
    runId: run.id,
    trialId: claimed!.id,
    maxBaseCostUsd: 0.002,
    bounds: { model: "judge-model", maxOutputTokens: 512, maxSteps: 1 },
    graderKey: "rubric",
    onBilling: (summary) => summaries.push(summary),
    execute: async () => ({ result: { score: 1 }, actualBaseCostUsd: 0.001, reportedCostUsd: 0.001, costSource: "provider_reported" }),
  });
  assert.deepEqual(result.result, { score: 1 });
  assert.equal(result.billedMicroUsd, 1150n);
  assert.equal(result.provenance.chargeOwner, "spectra");
  assert.equal(result.provenance.fundingSource, "spectra_managed");
  assert.equal(result.provenance.operation, "grader");
  assert.equal(billing.calls.length, 2);
  assert.deepEqual(billing.calls.map((call) => call.method), ["reserveCredits", "settleCreditReservation"]);
  const reserve = billing.calls[0]!.args[0] as Record<string, unknown>;
  assert.equal(reserve.tenantId, "core-org-1");
  assert.equal(reserve.workspaceId, workspaceId);
  assert.equal(reserve.amountMicroUsd, "2300");
  assert.equal(reserve.idempotencyKey, `spectra:grader:${run.id}:${claimed!.id}:rubric`);
  assert.equal((reserve.metadata as Record<string, unknown>).operationKind, "grader");
  const settle = billing.calls[1]!.args[1] as Record<string, unknown>;
  assert.equal(settle.actualMicroUsd, "1150");
  assert.equal(settle.meterKey, "spectra_ai_cost");
  assert.equal(settle.tenantId, "core-org-1");
  assert.equal(settle.workspaceId, workspaceId);
  assert.equal(settle.reference, reserve.idempotencyKey);
  const operations = await store.listBillingOperationsForRun(run.id);
  assert.equal(operations.length, 1);
  assert.equal(operations[0]!.operationKind, "grader");
  assert.equal(operations[0]!.status, "settled");
  assert.equal(operations[0]!.billedMicroUsd, "1150");
  assert.equal((operations[0]!.receipt as Record<string, unknown>).ledgerId, "crl_res_1");
  const reloaded = await store.getRun(workspaceId, run.id);
  assert.equal(reloaded!.billedMicroUsd, "1150");
  assert.equal(reloaded!.reservedBilledMicroUsd, "0");
  assert.equal(summaries.length >= 1, true);
  assert.equal(trials.length, 1);
});

test("managed target zero actual cost releases the reservation without debiting", async () => {
  const store = new MemorySpectraStore();
  const { workspaceId, run } = await seedRun(store, { maxCostUsd: 5, cases: 1 });
  const claimed = await store.claimNextTrial("worker-zero", 30_000);
  const billing = fakeBilling();
  const result = await chargeManagedOperation({
    store,
    billing: billing.client as never,
    markupBps: 1500,
    tenantId: "org-zero",
    workspaceId,
    runId: run.id,
    trialId: claimed!.id,
    operationKind: "target",
    maxBaseCostUsd: 0.002,
    bounds: { model: "managed-model", maxOutputTokens: 64, maxSteps: 1 },
    execute: async () => ({ result: "zero", actualBaseCostUsd: 0, costSource: "provider_reported" }),
  });
  assert.equal(result.result, "zero");
  assert.equal(result.billedMicroUsd, 0n);
  assert.deepEqual(billing.calls.map((call) => call.method), ["reserveCredits", "releaseCreditReservation"]);
  const operations = await store.listBillingOperationsForRun(run.id);
  assert.equal(operations[0]!.status, "released");
  const reloaded = await store.getRun(workspaceId, run.id);
  assert.equal(reloaded!.billedMicroUsd, "0");
  assert.equal(reloaded!.reservedBilledMicroUsd, "0");
});

test("definitive no-cost execution failure releases reservation and rethrows", async () => {
  const store = new MemorySpectraStore();
  const { workspaceId, run } = await seedRun(store, { maxCostUsd: 5, cases: 1 });
  const claimed = await store.claimNextTrial("worker-fail-definitive", 30_000);
  const billing = fakeBilling();
  await assert.rejects(
    chargeManagedOperation({
      store,
      billing: billing.client as never,
      markupBps: 1500,
      tenantId: "org-fail",
      workspaceId,
      runId: run.id,
      trialId: claimed!.id,
      operationKind: "target",
      maxBaseCostUsd: 0.002,
      bounds: { maxSteps: 1 },
      classifyExecutionFailure: () => "definitive_no_cost",
      execute: async () => {
        throw new Error("request rejected before provider dispatch");
      },
    }),
    /rejected before provider dispatch/,
  );
  assert.deepEqual(billing.calls.map((call) => call.method), ["reserveCredits", "releaseCreditReservation"]);
  const operations = await store.listBillingOperationsForRun(run.id);
  assert.equal(operations[0]!.status, "released");
  assert.equal(operations[0]!.releaseReason, "execution_failed_definitive_no_cost");
  assert.equal((await store.getRun(workspaceId, run.id))!.reservedBilledMicroUsd, "0");
});

test("ambiguous managed execution failure retains hold for reconciliation and blocks blind re-execution", async () => {
  const store = new MemorySpectraStore();
  const { workspaceId, run } = await seedRun(store, { maxCostUsd: 5, cases: 1 });
  const claimed = await store.claimNextTrial("worker-fail-ambiguous", 30_000);
  const billing = fakeBilling();
  const summaries: unknown[] = [];
  let executions = 0;
  await assert.rejects(
    chargeManagedOperation({
      store,
      billing: billing.client as never,
      markupBps: 1500,
      tenantId: "org-fail",
      workspaceId,
      runId: run.id,
      trialId: claimed!.id,
      operationKind: "target",
      maxBaseCostUsd: 0.002,
      bounds: { maxSteps: 1 },
      onBilling: (summary) => summaries.push(summary),
      execute: async () => {
        executions += 1;
        throw new Error("network timeout after provider request was sent");
      },
    }),
    /network timeout/,
  );
  assert.equal(executions, 1);
  assert.deepEqual(billing.calls.map((call) => call.method), ["reserveCredits"]);
  const operations = await store.listBillingOperationsForRun(run.id);
  assert.equal(operations[0]!.status, "reconciliation_required");
  assert.match(operations[0]!.lastError ?? "", /Ambiguous managed execution outcome/);
  assert.equal(operations[0]!.metadata.reconciliationReason, "ambiguous_execution_outcome");
  assert.equal(operations[0]!.metadata.safeChargePolicy, "hold_reservation_no_auto_release_or_settle_until_reconciled");
  const reloaded = await store.getRun(workspaceId, run.id);
  assert.equal(reloaded!.billedMicroUsd, "0");
  assert.equal(reloaded!.reservedBilledMicroUsd, "2300");
  assert.ok(summaries.some((entry) => (entry as { status?: string }).status === "reconciliation_required"));
  const recovery = await recoverSpectraBillingOperations({
    store,
    billing: billing.client as never,
    now: new Date(Date.now() + 10_000),
  });
  assert.equal(recovery.settled, 0);
  assert.equal(recovery.released, 0);
  assert.deepEqual(billing.calls.map((call) => call.method), ["reserveCredits"]);
  await assert.rejects(
    chargeManagedOperation({
      store,
      billing: billing.client as never,
      markupBps: 1500,
      tenantId: "org-fail",
      workspaceId,
      runId: run.id,
      trialId: claimed!.id,
      operationKind: "target",
      maxBaseCostUsd: 0.002,
      execute: async () => {
        executions += 1;
        return { result: "must-not-repeat", actualBaseCostUsd: 0.001 };
      },
    }),
    (error: unknown) => error instanceof TargetExecutionError && error.code === "billing_operation_conflict",
  );
  assert.equal(executions, 1);
});

test("managed operation without measured provider cost records reconciliation_required without fabricated debit", async () => {
  const store = new MemorySpectraStore();
  const { workspaceId, run } = await seedRun(store, { maxCostUsd: 5, cases: 1 });
  const claimed = await store.claimNextTrial("worker-unknown-cost", 30_000);
  const billing = fakeBilling();
  let executions = 0;
  const result = await chargeManagedOperation({
    store,
    billing: billing.client as never,
    markupBps: 1500,
    tenantId: "org-unknown",
    workspaceId,
    runId: run.id,
    trialId: claimed!.id,
    operationKind: "target",
    maxBaseCostUsd: 0.002,
    bounds: { model: "managed-model", maxSteps: 1 },
    execute: async () => {
      executions += 1;
      return { result: "delivered", reportedCostUsd: 0.001, costSource: "provider_reported" };
    },
  });
  assert.equal(result.result, "delivered");
  assert.equal(result.billedMicroUsd, 0n);
  assert.equal(result.billing.status, "reconciliation_required");
  assert.deepEqual(billing.calls.map((call) => call.method), ["reserveCredits"]);
  const operations = await store.listBillingOperationsForRun(run.id);
  assert.equal(operations[0]!.status, "reconciliation_required");
  assert.equal(operations[0]!.actualBaseMicroUsd, null);
  assert.equal(operations[0]!.billedMicroUsd, null);
  assert.equal(operations[0]!.metadata.reconciliationReason, "actual_cost_missing");
  assert.equal(operations[0]!.metadata.pricingBasis, "actual_usage_unavailable");
  assert.equal(operations[0]!.metadata.reservedCeilingMicroUsd, "2300");
  assert.equal(operations[0]!.metadata.safeChargePolicy, "hold_reservation_no_fabricated_debit_until_reconciled");
  const reloaded = await store.getRun(workspaceId, run.id);
  assert.equal(reloaded!.billedMicroUsd, "0");
  assert.equal(reloaded!.reservedBilledMicroUsd, "2300");
  const recovery = await recoverSpectraBillingOperations({
    store,
    billing: billing.client as never,
    now: new Date(Date.now() + 10_000),
  });
  assert.equal(recovery.settled, 0);
  assert.equal(recovery.released, 0);
  await assert.rejects(
    chargeManagedOperation({
      store,
      billing: billing.client as never,
      markupBps: 1500,
      tenantId: "org-unknown",
      workspaceId,
      runId: run.id,
      trialId: claimed!.id,
      operationKind: "target",
      maxBaseCostUsd: 0.002,
      execute: async () => {
        executions += 1;
        return { result: "must-not-repeat", actualBaseCostUsd: 0.001 };
      },
    }),
    (error: unknown) => error instanceof TargetExecutionError && error.code === "billing_operation_conflict",
  );
  assert.equal(executions, 1);
});

test("managed operation measured over reserved ceiling records true cost for explicit reconciliation", async () => {
  const store = new MemorySpectraStore();
  const { workspaceId, run } = await seedRun(store, { maxCostUsd: 5, cases: 1 });
  const claimed = await store.claimNextTrial("worker-over-ceiling", 30_000);
  const billing = fakeBilling();
  let executions = 0;
  const result = await chargeManagedOperation({
    store,
    billing: billing.client as never,
    markupBps: 1500,
    tenantId: "org-over",
    workspaceId,
    runId: run.id,
    trialId: claimed!.id,
    operationKind: "target",
    maxBaseCostUsd: 0.002,
    bounds: { model: "managed-model", maxOutputTokens: 1, maxSteps: 1 },
    execute: async () => {
      executions += 1;
      return { result: "delivered-over", actualBaseCostUsd: 0.003, costSource: "provider_reported" };
    },
  });
  assert.equal(result.result, "delivered-over");
  assert.equal(result.billedMicroUsd, 0n);
  assert.equal(result.billing.status, "reconciliation_required");
  assert.deepEqual(billing.calls.map((call) => call.method), ["reserveCredits"]);
  const operations = await store.listBillingOperationsForRun(run.id);
  assert.equal(operations[0]!.status, "reconciliation_required");
  assert.equal(operations[0]!.actualBaseMicroUsd, "3000");
  assert.equal(operations[0]!.billedMicroUsd, null);
  assert.equal(operations[0]!.metadata.reconciliationReason, "actual_cost_exceeds_reserved_ceiling");
  assert.equal(operations[0]!.metadata.actualBaseMicroUsd, "3000");
  assert.equal(operations[0]!.metadata.requestedBilledMicroUsd, "3450");
  assert.equal(operations[0]!.metadata.reservedCeilingMicroUsd, "2300");
  assert.equal(operations[0]!.metadata.overCeilingMicroUsd, "1150");
  assert.equal(operations[0]!.metadata.safeChargePolicy, "hold_reservation_no_auto_settle_above_ceiling_until_reconciled");
  const reloaded = await store.getRun(workspaceId, run.id);
  assert.equal(reloaded!.billedMicroUsd, "0");
  assert.equal(reloaded!.reservedBilledMicroUsd, "2300");
  await assert.rejects(
    chargeManagedOperation({
      store,
      billing: billing.client as never,
      markupBps: 1500,
      tenantId: "org-over",
      workspaceId,
      runId: run.id,
      trialId: claimed!.id,
      operationKind: "target",
      maxBaseCostUsd: 0.002,
      execute: async () => {
        executions += 1;
        return { result: "must-not-repeat", actualBaseCostUsd: 0.001 };
      },
    }),
    (error: unknown) => error instanceof TargetExecutionError && error.code === "billing_operation_conflict",
  );
  assert.equal(executions, 1);
});

test("insufficient credits hard-stops managed operation without executing", async () => {
  const store = new MemorySpectraStore();
  const { workspaceId, run } = await seedRun(store, { maxCostUsd: 5, cases: 1 });
  const claimed = await store.claimNextTrial("worker-insufficient", 30_000);
  const billing = fakeBilling({ reserved: false });
  let ran = false;
  await assert.rejects(
    chargeManagedOperation({
      store,
      billing: billing.client as never,
      markupBps: 1500,
      tenantId: "org-insufficient",
      workspaceId,
      runId: run.id,
      trialId: claimed!.id,
      operationKind: "target",
      maxBaseCostUsd: 0.002,
      bounds: { maxSteps: 1 },
      execute: async () => {
        ran = true;
        return { result: "should-not-run", actualBaseCostUsd: 0.001 };
      },
    }),
    (error: unknown) =>
      error instanceof TargetExecutionError && error.code === "insufficient_credits",
  );
  assert.equal(ran, false);
  assert.deepEqual(billing.calls.map((call) => call.method), ["reserveCredits"]);
  const operations = await store.listBillingOperationsForRun(run.id);
  assert.equal(operations[0]!.status, "released");
  assert.equal((await store.getRun(workspaceId, run.id))!.reservedBilledMicroUsd, "0");
});

test("run maxCostUsd circuit breaker blocks before external execution or billing", async () => {
  const billing = fakeBilling();
  let ran = false;
  await assert.rejects(
    chargeTrialWithWallet({
      billing: billing.client as never,
      markupBps: 1500,
      workspaceId: "ws_1",
      runId: "run_1",
      trialId: "tr_6",
      targetKind: "http-json",
      runMaxCostUsd: 1,
      currentRunCostUsd: 1,
      execute: async () => {
        ran = true;
        return { result: "nope", reportedCostUsd: 0.001 };
      },
    }),
    (error: unknown) =>
      error instanceof TargetExecutionError && error.code === "run_cost_limit_exceeded",
  );
  assert.equal(ran, false);
  assert.equal(billing.calls.length, 0);
});

test("managed settlement outage leaves durable pending intent and recovery settles once", async () => {
  const store = new MemorySpectraStore();
  const { workspaceId, run } = await seedRun(store, { maxCostUsd: 5, cases: 1 });
  const claimed = await store.claimNextTrial("worker-recover", 30_000);
  const billing = fakeBilling({ settleFailures: 1 });
  let executions = 0;
  const result = await chargeManagedOperation({
    store,
    billing: billing.client as never,
    markupBps: 1500,
    tenantId: "org-recover",
    workspaceId,
    runId: run.id,
    trialId: claimed!.id,
    operationKind: "target",
    maxBaseCostUsd: 0.002,
    bounds: { maxSteps: 1 },
    execute: async () => {
      executions += 1;
      return { result: "delivered", actualBaseCostUsd: 0.001, costSource: "provider_reported" };
    },
  });
  assert.equal(result.result, "delivered");
  assert.equal(executions, 1);
  const pending = await store.listBillingOperationsForRun(run.id);
  assert.equal(pending[0]!.status, "settlement_pending");
  assert.equal(pending[0]!.billedMicroUsd, "1150");
  const recovery = await recoverSpectraBillingOperations({
    store,
    billing: billing.client as never,
    now: new Date(Date.now() + 1000),
  });
  assert.equal(recovery.settled, 1);
  const settled = await store.getBillingOperation(pending[0]!.reference);
  assert.equal(settled!.status, "settled");
  assert.equal(settled!.billedMicroUsd, "1150");
  assert.equal(settled!.receipt!.chargedMicroUsd, "1150");
  assert.equal(settled!.receipt!.ledgerId, "crl_res_1");
  assert.equal((await store.getRun(workspaceId, run.id))!.billedMicroUsd, "1150");
  const before = billing.calls.length;
  const again = await recoverSpectraBillingOperations({
    store,
    billing: billing.client as never,
    now: new Date(Date.now() + 2000),
  });
  assert.equal(again.settled, 0);
  assert.equal(billing.calls.length, before);
  assert.equal(executions, 1);
});

test("run cancellation releases a reserved managed operation without debiting", async () => {
  const store = new MemorySpectraStore();
  const { workspaceId, run, trials } = await seedRun(store, { maxCostUsd: 5, cases: 1 });
  const claimed = await store.claimNextTrial("worker-cancel", 30_000);
  const billing = fakeBilling();
  const admission = await store.admitBillingOperation({
    reference: `spectra:grader:${run.id}:${claimed!.id}:primary`,
    workspaceId,
    runId: run.id,
    trialId: claimed!.id,
    operationKind: "grader",
    tenantId: "org-cancel",
    fundingSource: "spectra_managed",
    chargeOwner: "spectra",
    credentialSource: "spectra_managed_grader_provider",
    reservedMicroUsd: "1150",
    markupBps: 1500,
  });
  assert.equal(admission.admitted, true);
  const reserved = await billing.client.reserveCredits({
    tenantId: "org-cancel",
    workspaceId,
    amountMicroUsd: "1150",
    idempotencyKey: admission.operation!.reference,
    reference: admission.operation!.reference,
  });
  await store.markBillingOperationReserved(admission.operation!.reference, { reservationId: reserved.reservationId! });
  await store.cancelRun(workspaceId, run.id);
  const pending = await store.getBillingOperation(admission.operation!.reference);
  assert.equal(pending!.status, "release_pending");
  const recovery = await recoverSpectraBillingOperations({
    store,
    billing: billing.client as never,
    now: new Date(Date.now() + 1000),
  });
  assert.equal(recovery.released, 1);
  const released = await store.getBillingOperation(admission.operation!.reference);
  assert.equal(released!.status, "released");
  assert.equal((await store.getRun(workspaceId, run.id))!.billedMicroUsd, "0");
  assert.equal(trials.length, 1);
  // A cancelled run cannot admit new managed work.
  const denied = await store.admitBillingOperation({
    reference: `spectra:grader:${run.id}:${claimed!.id}:after-cancel`,
    workspaceId,
    runId: run.id,
    trialId: claimed!.id,
    operationKind: "grader",
    tenantId: "org-cancel",
    fundingSource: "spectra_managed",
    chargeOwner: "spectra",
    credentialSource: "spectra_managed_grader_provider",
    reservedMicroUsd: "1150",
    markupBps: 1500,
  });
  assert.equal(denied.admitted, false);
  assert.equal(denied.rejectionReason, "cancelled");
});

test("managed operation requires explicit positive ceiling; bounds metadata is not treated as enforced limits", async () => {
  const store = new MemorySpectraStore();
  const { workspaceId, run } = await seedRun(store, { maxCostUsd: 5, cases: 1 });
  const claimed = await store.claimNextTrial("worker-bounds", 30_000);
  const billing = fakeBilling();
  await assert.rejects(
    chargeManagedOperation({
      store,
      billing: billing.client as never,
      markupBps: 1500,
      tenantId: "org-bounds",
      workspaceId,
      runId: run.id,
      trialId: claimed!.id,
      operationKind: "target",
      maxBaseCostUsd: 0,
      bounds: {},
      execute: async () => ({ result: "never", actualBaseCostUsd: 0.001 }),
    }),
    (error: unknown) => error instanceof TargetExecutionError && error.code === "invalid_budget",
  );
  assert.equal(billing.calls.length, 0);
  const withoutBounds = await chargeManagedOperation({
    store,
    billing: billing.client as never,
    markupBps: 1500,
    tenantId: "org-bounds",
    workspaceId,
    runId: run.id,
    trialId: claimed!.id,
    operationKind: "target",
    maxBaseCostUsd: 0.002,
    execute: async () => ({ result: "metadata-only", actualBaseCostUsd: 0.001, costSource: "provider_reported" }),
  });
  assert.equal(withoutBounds.billedMicroUsd, 1150n);
  const operations = await store.listBillingOperationsForRun(run.id);
  assert.deepEqual(operations[0]!.metadata.bounds, {});
});

test("managed grader without platform provider is unresolved and never silently free", async () => {
  const provenance = resolveGraderCostProvenance({ graderType: "llm_rubric" });
  assert.equal(provenance.fundingSource, "unresolved");
  assert.equal(provenance.chargeOwner, "none");
  const billing = fakeBilling();
  let ran = false;
  await assert.rejects(
    chargeTrialWithWallet({
      billing: billing.client as never,
      markupBps: 1500,
      workspaceId: "ws_1",
      runId: "run_unresolved",
      trialId: "tr_unresolved",
      targetKind: "http-json",
      provenance: { ...provenance, operation: "target" },
      runMaxCostUsd: 5,
      currentRunCostUsd: 0,
      execute: async () => {
        ran = true;
        return { result: "never", reportedCostUsd: 0 };
      },
    }),
    (error: unknown) => error instanceof TargetExecutionError && error.code === "funding_unresolved",
  );
  assert.equal(ran, false);
  assert.equal(billing.calls.length, 0);
});


test("run budget includes external target analytics cost alongside a managed grader without double counting managed targets", async () => {
  const store = new MemorySpectraStore();
  const { workspaceId, run, trials } = await seedRun(store, { maxCostUsd: 0.003, cases: 2 });
  const billing = fakeBilling();
  const externalTrial = await store.claimNextTrial("worker-mixed-external", 30_000);
  assert.ok(externalTrial);
  const grader = await chargeManagedGraderWithWallet({
    store,
    billing: billing.client as never,
    markupBps: 1500,
    tenantId: "org-mixed",
    workspaceId,
    runId: run.id,
    trialId: externalTrial!.id,
    maxBaseCostUsd: 0.002,
    bounds: { model: "judge", maxSteps: 1 },
    execute: async () => ({ result: "graded", actualBaseCostUsd: 0.001, costSource: "provider_reported" }),
  });
  assert.equal(grader.billedMicroUsd, 1150n);
  await store.completeTrial({
    trialId: externalTrial!.id,
    workerId: "worker-mixed-external",
    status: "passed",
    actual: "external target output",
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
        credentialSource: "external_http_target",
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
  const nextTrial = await store.claimNextTrial("worker-mixed-next", 30_000);
  assert.ok(nextTrial);
  const requestsBefore = billing.calls.length;
  await assert.rejects(
    chargeManagedGraderWithWallet({
      store,
      billing: billing.client as never,
      markupBps: 1500,
      tenantId: "org-mixed",
      workspaceId,
      runId: run.id,
      trialId: nextTrial!.id,
      graderKey: "next",
      maxBilledMicroUsd: 1500n,
      execute: async () => ({ result: "must-not-run", actualBaseCostUsd: 0.0001, costSource: "provider_reported" }),
    }),
    (error: unknown) => error instanceof TargetExecutionError && error.code === "run_cost_limit_exceeded",
  );
  assert.equal(billing.calls.length, requestsBefore);
  assert.equal(trials.length, 2);

  // A managed target's base cost is already represented by its marked-up wallet
  // charge, so its trial.costUsd is not added a second time.
  const managed = await seedRun(store, { maxCostUsd: 0.0016, cases: 2 });
  const managedTrial = await store.claimNextTrial("worker-managed-target", 30_000);
  assert.ok(managedTrial);
  const targetCharge = await chargeManagedOperation({
    store,
    billing: billing.client as never,
    markupBps: 1500,
    tenantId: "org-managed-target",
    workspaceId: managed.workspaceId,
    runId: managed.run.id,
    trialId: managedTrial!.id,
    operationKind: "target",
    maxBaseCostUsd: 0.001,
    execute: async () => ({ result: "managed-target", actualBaseCostUsd: 0.001, costSource: "provider_reported" }),
  });
  assert.equal(targetCharge.billedMicroUsd, 1150n);
  await store.completeTrial({
    trialId: managedTrial!.id,
    workerId: "worker-managed-target",
    status: "passed",
    actual: "managed target output",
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
    billing: billing.client as never,
    markupBps: 1500,
    tenantId: "org-managed-target",
    workspaceId: managed.workspaceId,
    runId: managed.run.id,
    trialId: managedNext!.id,
    graderKey: "after-managed-target",
    maxBilledMicroUsd: 400n,
    execute: async () => ({ result: "grader-ok", actualBaseCostUsd: 0.0003, costSource: "provider_reported" }),
  });
  assert.equal(second.billedMicroUsd, 345n);
});

test("maxCostUsd is a per-run ceiling and does not become a workspace lifetime cap", async () => {
  const store = new MemorySpectraStore();
  const { workspaceId, run } = await seedRun(store, { maxCostUsd: 0.001, cases: 1 });
  const billing = fakeBilling();
  const claimed = await store.claimNextTrial("worker-per-run-1", 30_000);
  assert.ok(claimed);
  const first = await chargeManagedGraderWithWallet({
    store,
    billing: billing.client as never,
    markupBps: 1500,
    tenantId: "org-per-run",
    workspaceId,
    runId: run.id,
    trialId: claimed!.id,
    maxBilledMicroUsd: 1000n,
    execute: async () => ({ result: "first", actualBaseCostUsd: 0.0008, costSource: "provider_reported" }),
  });
  assert.equal(first.billedMicroUsd, 920n);
  const suite = await store.createSuite({
    workspaceId,
    name: "Second suite",
    cases: [{ id: "case-0", title: "Case", input: "in", expected: "out", grader: { type: "equals" } }],
    createdBy: null,
  });
  const target = (await store.listTargets(workspaceId))[0]!;
  const { run: secondRun } = await store.createRun({
    workspaceId,
    suiteId: suite.id,
    targetId: target.id,
    idempotencyKey: null,
    concurrency: 1,
    createdBy: "account",
    createdByEmail: "billing@example.com",
    createdByName: "Billing",
  });
  const secondTrial = await store.claimNextTrial("worker-per-run-2", 30_000);
  assert.ok(secondTrial && secondTrial.runId === secondRun.id);
  const second = await chargeManagedGraderWithWallet({
    store,
    billing: billing.client as never,
    markupBps: 1500,
    tenantId: "org-per-run",
    workspaceId,
    runId: secondRun.id,
    trialId: secondTrial!.id,
    maxBilledMicroUsd: 1000n,
    execute: async () => ({ result: "second", actualBaseCostUsd: 0.0008, costSource: "provider_reported" }),
  });
  assert.equal(second.billedMicroUsd, 920n);
});

test("worker fails closed on an unresolved managed grader before provider execution", async () => {
  const store = new MemorySpectraStore();
  const account = await store.ensureAccount({
    issuer: "test",
    subject: "worker-grader-fail-closed@example.com",
    email: "worker-grader-fail-closed@example.com",
    displayName: "Worker Grader",
  });
  const workspace = await store.ensurePersonalWorkspace(account.id);
  const suite = await store.createSuite({
    workspaceId: workspace.id,
    name: "Managed grader suite",
    cases: [{ id: "case-0", title: "Case 0", input: "hi", expected: "hi", grader: { type: "equals" } }],
    tasks: [
      {
        id: "case-0",
        title: "Case 0",
        turns: [{ content: "hi" }],
        graders: [{ type: "llm_rubric", label: "managed judge" }],
        requirementIds: [],
      },
    ],
    createdBy: account.id,
  });
  const target = await store.createTarget({
    workspaceId: workspace.id,
    name: "Fixture",
    kind: "fixture",
    config: { variant: "good" },
    createdBy: account.id,
  });
  const { run } = await store.createRun({
    workspaceId: workspace.id,
    suiteId: suite.id,
    targetId: target.id,
    idempotencyKey: null,
    createdBy: account.id,
    createdByEmail: account.email,
    createdByName: account.displayName,
  });
  const billing = fakeBilling();
  const claimed = await runWorkerOnce({
    store,
    policy: { allowHttpTargets: false, allowPrivateTargets: false, timeoutMs: 1000 },
    billing: billing.client as never,
    markupBps: 1500,
  });
  assert.equal(claimed, true);
  const trials = await store.getTrials(run.id);
  assert.equal(trials[0]!.status, "error");
  assert.match(trials[0]!.error ?? "", /grader_funding_unresolved/);
  assert.equal(billing.calls.length, 0);
});
