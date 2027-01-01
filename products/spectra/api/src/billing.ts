import { BillingClient } from "@kasitek-labs/server-support/billing-client";
import { TargetExecutionError } from "./engine.js";

export type SpectraTargetKind = "fixture" | "http-json" | "nexus" | "codex" | "opencode";

export function spectraBillingClient(
  env: NodeJS.ProcessEnv = process.env,
): BillingClient | null {
  return BillingClient.fromEnvironment("spectra", env);
}

export function spectraMarkupBps(env: NodeJS.ProcessEnv = process.env): number {
  const raw = (env.SPECTRA_AI_MARKUP_BPS ?? "").trim();
  if (!raw) return 1500;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return 1500;
  return Math.max(0, Math.min(10_000, Math.round(parsed)));
}

export function applyMarkupMicroUsd(
  baseMicroUsd: bigint,
  markupBps: number,
): bigint {
  if (baseMicroUsd <= 0n) return 0n;
  const clamped = Math.max(0, Math.min(10_000, Math.round(markupBps)));
  return (baseMicroUsd * BigInt(10_000 + clamped) + 9_999n) / 10_000n;
}

export function usdToMicroUsd(usd: number): bigint {
  if (!Number.isFinite(usd) || usd <= 0) return 0n;
  return BigInt(Math.max(0, Math.round(usd * 1_000_000)));
}

export interface ChargeTrialWithWalletOptions<T> {
  billing: BillingClient | null;
  markupBps: number;
  /**
   * Canonical billing tenant resolved from the workspace's Core organization
   * mapping. Falls back to the local workspace id only for non-Core workspaces.
   */
  tenantId?: string;
  /** Local Spectra workspace id retained for spend caps and usage attribution. */
  workspaceId: string;
  runId: string;
  trialId: string;
  targetKind: SpectraTargetKind;
  estimatedCostUsd: number;
  runMaxCostUsd: number;
  currentRunCostUsd: number;
  execute: () => Promise<{ result: T; actualCostUsd: number }>;
}

/**
 * Reserves worst-case trial spend atomically from the organisation's shared
 * KasiTek AI wallet before execution, settles the marked-up actual cost on
 * success, and releases the reservation on failure or $0 (BYOK/fixture) runs.
 */
export async function chargeTrialWithWallet<T>(
  options: ChargeTrialWithWalletOptions<T>,
): Promise<{ result: T; billedMicroUsd: bigint }> {
  if (
    !options.billing ||
    options.targetKind === "fixture" ||
    options.estimatedCostUsd <= 0
  ) {
    const { result } = await options.execute();
    return { result, billedMicroUsd: 0n };
  }

  if (options.runMaxCostUsd > 0 && options.currentRunCostUsd >= options.runMaxCostUsd) {
    throw new TargetExecutionError(
      "run_cost_limit_exceeded",
      `Run reached its $${options.runMaxCostUsd.toFixed(2)} cost limit`,
    );
  }

  const reserveRaw = applyMarkupMicroUsd(
    usdToMicroUsd(options.estimatedCostUsd),
    options.markupBps,
  );
  const reserveMicroUsd = reserveRaw > 0n ? reserveRaw : 1n;
  const reference = `spectra:trial:${options.runId}:${options.trialId}`;
  const tenantId = options.tenantId ?? options.workspaceId;

  let reservation;
  try {
    reservation = await options.billing.reserveCredits({
      tenantId,
      workspaceId: options.workspaceId,
      amountMicroUsd: reserveMicroUsd.toString(),
      idempotencyKey: reference,
      reference,
      metadata: {
        runId: options.runId,
        trialId: options.trialId,
        targetKind: options.targetKind,
      },
    });
  } catch (error) {
    throw new TargetExecutionError(
      "insufficient_credits",
      error instanceof Error ? error.message : "Could not reserve AI credits",
    );
  }

  if (!reservation.reserved || !reservation.reservationId) {
    const reason =
      reservation.rejectionReason === "spend_cap_exceeded"
        ? "Monthly AI spend cap reached for Spectra"
        : "Insufficient AI wallet credits to run this evaluation trial";
    throw new TargetExecutionError("insufficient_credits", reason);
  }

  const reservationId = reservation.reservationId;
  let outcome: { result: T; actualCostUsd: number };
  try {
    outcome = await options.execute();
  } catch (error) {
    await options.billing
      .releaseCreditReservation(reservationId, {
        tenantId,
        reason: "trial_execution_failed",
      })
      .catch(() => undefined);
    throw error;
  }

  const actualMicroUsd =
    outcome.actualCostUsd > 0
      ? applyMarkupMicroUsd(usdToMicroUsd(outcome.actualCostUsd), options.markupBps)
      : 0n;

  if (actualMicroUsd === 0n) {
    await options.billing
      .releaseCreditReservation(reservationId, {
        tenantId,
        reason: "zero_cost_trial",
      })
      .catch(() => undefined);
    return { result: outcome.result, billedMicroUsd: 0n };
  }

  await options.billing.settleCreditReservation(reservationId, {
    tenantId,
    workspaceId: options.workspaceId,
    actualMicroUsd: actualMicroUsd.toString(),
    meterKey: "spectra_ai_cost",
    reference,
    metadata: {
      runId: options.runId,
      trialId: options.trialId,
      baseCostUsd: outcome.actualCostUsd,
      markupBps: options.markupBps,
    },
  });

  return { result: outcome.result, billedMicroUsd: actualMicroUsd };
}
