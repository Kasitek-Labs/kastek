import test from "node:test";
import assert from "node:assert/strict";
import {
  applyMarkupMicroUsd,
  chargeTrialWithWallet,
  spectraMarkupBps,
  usdToMicroUsd,
} from "../src/billing.js";
import { TargetExecutionError } from "../src/engine.js";

function fakeBilling(options: {
  reserved?: boolean;
  rejectionReason?: "insufficient_balance" | "spend_cap_exceeded";
} = {}) {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  return {
    calls,
    client: {
      reserveCredits: async (input: unknown) => {
        calls.push({ method: "reserveCredits", args: [input] });
        if (options.reserved === false) {
          return {
            reserved: false,
            replayed: false,
            reservationId: null,
            status: null,
            reservedMicroUsd: "0",
            availableMicroUsd: "0",
            requiredMicroUsd: "3450",
            rejectionReason: options.rejectionReason ?? "insufficient_balance",
          };
        }
        return {
          reserved: true,
          replayed: false,
          reservationId: "res_1",
          status: "reserved",
          reservedMicroUsd: "3450",
          availableMicroUsd: "1000000",
          requiredMicroUsd: "3450",
        };
      },
      settleCreditReservation: async (id: string, input: unknown) => {
        calls.push({ method: "settleCreditReservation", args: [id, input] });
        return {
          settled: true,
          replayed: false,
          reservationId: id,
          status: "settled",
          chargedMicroUsd: "1150",
          shortfallMicroUsd: "0",
          balance: "998850",
          ledgerId: "crl_1",
        };
      },
      releaseCreditReservation: async (id: string, input: unknown) => {
        calls.push({ method: "releaseCreditReservation", args: [id, input] });
        return {
          released: true,
          replayed: false,
          reservationId: id,
          status: "released",
        };
      },
    },
  };
}

test("applyMarkupMicroUsd applies 15% default markup with ceiling rounding", () => {
  assert.equal(spectraMarkupBps({}), 1500);
  assert.equal(applyMarkupMicroUsd(0n, 1500), 0n);
  assert.equal(applyMarkupMicroUsd(1000n, 1500), 1150n);
  assert.equal(applyMarkupMicroUsd(1n, 1500), 2n);
  assert.equal(usdToMicroUsd(0.003), 3000n);
  assert.equal(applyMarkupMicroUsd(usdToMicroUsd(0.003), 1500), 3450n);
});

test("fixture target bypasses wallet reservation completely", async () => {
  const billing = fakeBilling();
  const { result, billedMicroUsd } = await chargeTrialWithWallet({
    billing: billing.client as never,
    markupBps: 1500,
    workspaceId: "ws_1",
    runId: "run_1",
    trialId: "tr_1",
    targetKind: "fixture",
    estimatedCostUsd: 0,
    runMaxCostUsd: 1,
    currentRunCostUsd: 0,
    execute: async () => ({ result: "ok", actualCostUsd: 0 }),
  });
  assert.equal(result, "ok");
  assert.equal(billedMicroUsd, 0n);
  assert.equal(billing.calls.length, 0);
});

test("paid target reserves, runs, and settles marked-up actual cost on spectra_ai_cost", async () => {
  const billing = fakeBilling();
  const { result, billedMicroUsd } = await chargeTrialWithWallet({
    billing: billing.client as never,
    markupBps: 1500,
    workspaceId: "ws_1",
    runId: "run_1",
    trialId: "tr_2",
    targetKind: "http-json",
    estimatedCostUsd: 0.003,
    runMaxCostUsd: 5,
    currentRunCostUsd: 0.1,
    execute: async () => ({ result: { score: 1 }, actualCostUsd: 0.001 }),
  });
  assert.deepEqual(result, { score: 1 });
  assert.equal(billedMicroUsd, 1150n);
  assert.deepEqual(
    billing.calls.map((c) => c.method),
    ["reserveCredits", "settleCreditReservation"],
  );
  const settle = billing.calls[1]!.args[1] as Record<string, unknown>;
  assert.equal(settle.actualMicroUsd, "1150");
  assert.equal(settle.meterKey, "spectra_ai_cost");
  assert.equal(settle.workspaceId, "ws_1");
});

test("zero-cost (BYOK) execution releases reservation without debiting", async () => {
  const billing = fakeBilling();
  const { billedMicroUsd } = await chargeTrialWithWallet({
    billing: billing.client as never,
    markupBps: 1500,
    workspaceId: "ws_1",
    runId: "run_1",
    trialId: "tr_3",
    targetKind: "nexus",
    estimatedCostUsd: 0.003,
    runMaxCostUsd: 5,
    currentRunCostUsd: 0,
    execute: async () => ({ result: "byok", actualCostUsd: 0 }),
  });
  assert.equal(billedMicroUsd, 0n);
  assert.deepEqual(
    billing.calls.map((c) => c.method),
    ["reserveCredits", "releaseCreditReservation"],
  );
});

test("execution failure releases reservation and rethrows", async () => {
  const billing = fakeBilling();
  await assert.rejects(
    chargeTrialWithWallet({
      billing: billing.client as never,
      markupBps: 1500,
      workspaceId: "ws_1",
      runId: "run_1",
      trialId: "tr_4",
      targetKind: "http-json",
      estimatedCostUsd: 0.003,
      runMaxCostUsd: 5,
      currentRunCostUsd: 0,
      execute: async () => {
        throw new Error("boom");
      },
    }),
    /boom/,
  );
  assert.deepEqual(
    billing.calls.map((c) => c.method),
    ["reserveCredits", "releaseCreditReservation"],
  );
});

test("insufficient credits hard-stops without executing target", async () => {
  const billing = fakeBilling({ reserved: false });
  let ran = false;
  await assert.rejects(
    chargeTrialWithWallet({
      billing: billing.client as never,
      markupBps: 1500,
      workspaceId: "ws_1",
      runId: "run_1",
      trialId: "tr_5",
      targetKind: "http-json",
      estimatedCostUsd: 0.003,
      runMaxCostUsd: 5,
      currentRunCostUsd: 0,
      execute: async () => {
        ran = true;
        return { result: "should-not-run", actualCostUsd: 0.001 };
      },
    }),
    (error: unknown) =>
      error instanceof TargetExecutionError && error.code === "insufficient_credits",
  );
  assert.equal(ran, false);
});

test("run maxCostUsd circuit breaker blocks before reserving", async () => {
  const billing = fakeBilling();
  await assert.rejects(
    chargeTrialWithWallet({
      billing: billing.client as never,
      markupBps: 1500,
      workspaceId: "ws_1",
      runId: "run_1",
      trialId: "tr_6",
      targetKind: "http-json",
      estimatedCostUsd: 0.003,
      runMaxCostUsd: 1,
      currentRunCostUsd: 1,
      execute: async () => ({ result: "nope", actualCostUsd: 0.001 }),
    }),
    (error: unknown) =>
      error instanceof TargetExecutionError && error.code === "run_cost_limit_exceeded",
  );
  assert.equal(billing.calls.length, 0);
});
