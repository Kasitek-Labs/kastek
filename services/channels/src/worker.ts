import type { Pool } from "pg";
import { setTimeout as sleep } from "node:timers/promises";
import type { ChannelsConfig } from "./config.js";
import { processDuePublishJobs, type PublishDeps } from "./publishing.js";
import { processPendingWebhookEvents } from "./webhooks.js";

export async function runWorkerTick(
  pool: Pool,
  config: ChannelsConfig,
  deps: PublishDeps = {},
): Promise<{ publishedJobs: number; dispatchedWebhooks: number }> {
  const publishedJobs = await processDuePublishJobs(
    pool,
    config,
    config.workerBatchSize,
    deps,
  );
  const dispatchedWebhooks = await processPendingWebhookEvents(
    pool,
    config,
    config.workerBatchSize,
    deps.fetch ?? fetch,
  );
  return { publishedJobs, dispatchedWebhooks };
}

export async function runWorker(
  pool: Pool,
  config: ChannelsConfig,
  signal: AbortSignal,
  deps: PublishDeps = {},
  logger: Pick<Console, "info" | "error"> = console,
): Promise<void> {
  const lock = await pool.connect();
  const locked = await lock.query<{ locked: boolean }>(
    `SELECT pg_try_advisory_lock(hashtext('kasitek-channels-worker')) AS locked`,
  );
  if (!locked.rows[0]?.locked) {
    lock.release();
    logger.info({ event: "worker.disabled", worker: "channels", reason: "already_running" });
    return;
  }

  logger.info({ event: "worker.started", worker: "channels" });
  try {
    while (!signal.aborted) {
      const started = Date.now();
      try {
        const result = await runWorkerTick(pool, config, deps);
        if (result.publishedJobs > 0 || result.dispatchedWebhooks > 0) {
          logger.info({
            event: "queue.item.completed",
            worker: "channels",
            ...result,
            durationMs: Date.now() - started,
          });
        }
      } catch (error) {
        logger.error({
          event: "queue.item.failed",
          worker: "channels",
          error: error instanceof Error ? error.message.slice(0, 500) : "unknown",
        });
      }

      try {
        await sleep(config.workerIntervalSeconds * 1000, undefined, { signal });
      } catch {
        if (!signal.aborted) throw new Error("Channels worker timer failed");
      }
    }
  } finally {
    await lock
      .query(`SELECT pg_advisory_unlock(hashtext('kasitek-channels-worker'))`)
      .catch(() => {});
    lock.release();
  }
}
