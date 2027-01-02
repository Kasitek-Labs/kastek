import { setTimeout as sleep } from "node:timers/promises";
import type { CloudBillingClient } from "./client.js";
import type { CloudStore } from "../store/types.js";
import {
  recoverPendingSettlementIntents,
  type SettlementIntentLog,
  type SettlementRecoveryResult,
} from "./settlement.js";

export interface SettlementWorkerOptions {
  store: CloudStore;
  billing: CloudBillingClient;
  signal: AbortSignal;
  intervalMs?: number;
  batchSize?: number;
  leaseMs?: number;
  staleAfterMs?: number;
  log?: SettlementIntentLog;
}

/**
 * Periodically replays persisted Cloud settlement/release intents. Safe to
 * run on every Cloud API instance: claiming uses skip-locked leases and
 * Billing settlement is idempotent under the original reservation identity.
 */
export async function runSettlementWorker(
  options: SettlementWorkerOptions,
): Promise<void> {
  const intervalMs = Math.min(300_000, Math.max(100, Math.trunc(options.intervalMs ?? 15_000)));
  const batchSize = Math.min(500, Math.max(1, Math.trunc(options.batchSize ?? 100)));
  while (!options.signal.aborted) {
    try {
      await recoverPendingSettlementIntents(options.store, options.billing, {
        limit: batchSize,
        ...(options.leaseMs !== undefined ? { leaseMs: options.leaseMs } : {}),
        ...(options.staleAfterMs !== undefined ? { staleAfterMs: options.staleAfterMs } : {}),
        ...(options.log ? { log: options.log } : {}),
      });
    } catch (error) {
      options.log?.error?.(
        {
          event: "cloud.settlement_worker_failed",
          message: error instanceof Error ? error.message.slice(0, 200) : "worker batch failed",
        },
        "Cloud settlement worker batch failed",
      );
    }
    try {
      await sleep(intervalMs, undefined, { signal: options.signal });
    } catch {
      if (!options.signal.aborted) {
        options.log?.error?.({ event: "cloud.settlement_worker_timer_failed" }, "Settlement worker timer failed");
      }
    }
  }
}

export async function runSettlementWorkerOnce(input: {
  store: CloudStore;
  billing: CloudBillingClient;
  limit?: number;
  leaseMs?: number;
  staleAfterMs?: number;
  now?: Date;
  log?: SettlementIntentLog;
}): Promise<SettlementRecoveryResult> {
  return recoverPendingSettlementIntents(input.store, input.billing, {
    ...(input.now ? { now: input.now } : {}),
    ...(input.limit !== undefined ? { limit: input.limit } : {}),
    ...(input.leaseMs !== undefined ? { leaseMs: input.leaseMs } : {}),
    ...(input.staleAfterMs !== undefined ? { staleAfterMs: input.staleAfterMs } : {}),
    ...(input.log ? { log: input.log } : {}),
  });
}
