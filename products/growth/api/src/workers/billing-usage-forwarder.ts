import type { Pool } from "pg";
import { setTimeout as sleep } from "node:timers/promises";
import { BillingClient } from "@kasitek-labs/server-support/billing-client";
import type { CoreConfig } from "../config.js";
import { workerSpan } from "../observability/operations.js";
import { billingServiceConfig } from "../services/billing-service.js";
import { forwardPendingUsage } from "../services/billing.js";
import { recoverPendingCaptionSettlements } from "../services/caption-operations.js";
import { reconcileGrowthSeats } from "../services/seat-admission.js";
import type { WorkerLogger } from "./runtime.js";

export async function runBillingUsageForwarder(
  pool: Pool,
  core: CoreConfig,
  log: WorkerLogger,
  signal: AbortSignal,
): Promise<void> {
  const config = billingServiceConfig(process.env);
  if (!config) {
    log.warn({
      event: "worker.disabled",
      worker: "billing_usage_forwarder",
      reason: "billing_not_configured",
    });
    return;
  }
  const billingClient = new BillingClient({
    url: config.url,
    secret: config.secret,
    snapshotSecret: config.snapshotSecret,
    product: "growth",
    timeoutMs: config.timeoutMs,
  });
  log.info({ event: "worker.started", worker: "billing_usage_forwarder" });
  while (!signal.aborted) {
    try {
      const forwarded = await workerSpan("billing_usage_forwarder.process_batch", () =>
        forwardPendingUsage(pool, config, 100),
      );
      const seats = await workerSpan("billing_usage_forwarder.seat_reconcile", () =>
        reconcileGrowthSeats(pool),
      );
      const recovered = await workerSpan(
        "billing_usage_forwarder.caption_recovery",
        () => recoverPendingCaptionSettlements(pool, billingClient, log, 100),
      );
      if (
        forwarded > 0 ||
        seats.processed > 0 ||
        seats.expiredInvitations > 0 ||
        recovered.settled > 0 ||
        recovered.failed > 0 ||
        recovered.ambiguous > 0
      )
        log.info({
          event: "queue.item.completed",
          worker: "billing_usage_forwarder",
          forwarded,
          seatProcessed: seats.processed,
          seatExpiredInvitations: seats.expiredInvitations,
          captionSettled: recovered.settled,
          captionFailed: recovered.failed,
          captionAmbiguous: recovered.ambiguous,
        });
    } catch (error) {
      log.error({
        event: "queue.item.failed",
        worker: "billing_usage_forwarder",
        error_type: error instanceof Error ? error.name : "unknown",
      });
    }
    try {
      await sleep(15_000, undefined, { signal });
    } catch {
      if (!signal.aborted) throw new Error("Billing usage forwarder timer failed");
    }
  }
}
