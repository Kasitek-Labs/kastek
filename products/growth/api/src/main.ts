import { loadServiceEnvironment } from "@kasitek-labs/server-support/config";
import { config as loadEnvironment } from "dotenv";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import type { FastifyInstance } from "fastify";
import { readConfig } from "./config.js";
import { billingServiceConfig } from "./services/billing-service.js";
import { createPool } from "./db.js";
import { buildApp } from "./app.js";
import { CORE_REGISTRARS } from "./routes/index.js";
import {
  API_WORKERS,
  apiWorkersEnabled,
  createWorkerRunners,
  processWorkers,
  runWorkerGroup,
} from "./workers/runtime.js";

export { CORE_REGISTRARS };

export async function start(runtime?: {
  shutdownTelemetry(): Promise<void>;
}): Promise<void> {
  // Load service-local environment settings even when launched from another directory.
  loadServiceEnvironment(fileURLToPath(new URL("../.env", import.meta.url)), path => loadEnvironment(path === undefined ? {} : {path}));
  process.env.TZ = "UTC";
  const config = readConfig();
  const billing = billingServiceConfig(config.env);
  if (
    config.environment.toLowerCase() === "production" &&
    !billing &&
    config.env.BILLING_ALLOW_UNBILLED !== "true"
  ) {
    throw new Error(
      "Production Growth requires central billing configuration or explicit BILLING_ALLOW_UNBILLED=true",
    );
  }
  const dedicatedWorkers = processWorkers(config.rawEnv.KASITEK_PROCESS);
  const pool = createPool(config);
  const core = { config, pool };
  let app: FastifyInstance;
  try {
    app = await buildApp(core, dedicatedWorkers ? [] : CORE_REGISTRARS);
  } catch (error) {
    await pool.end();
    throw error;
  }
  const controller = new AbortController();
  let workers: Promise<void> = Promise.resolve();
  app.addHook("preClose", async () => {
    controller.abort();
  });
  app.addHook("onClose", async () => {
    controller.abort();
    await workers.catch(() => {});
    try {
      await pool.end();
    } finally {
      await runtime?.shutdownTelemetry();
    }
  });
  const shutdown = () => {
    controller.abort();
    void app.close().catch(() => {
      process.exitCode = 1;
    });
  };
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.once(signal, shutdown);
  app.addHook("onClose", async () => {
    for (const signal of ["SIGINT", "SIGTERM"] as const)
      process.removeListener(signal, shutdown);
  });
  try {
    await pool.query("SELECT 1");
    if (dedicatedWorkers) {
      workers = runWorkerGroup(
        dedicatedWorkers,
        createWorkerRunners(core, app.log),
        controller,
        app.log,
      );
      await workers;
      await app.close();
      return;
    }
    await app.listen({ host: "0.0.0.0", port: config.port });
    if (apiWorkersEnabled(config.rawEnv.KASITEK_DISABLE_BACKGROUND_WORKERS)) {
      app.log.info({
        event: "service.startup",
        component: "background_workers",
        process: "api",
      });
      workers = runWorkerGroup(
        API_WORKERS,
        createWorkerRunners(core, app.log),
        controller,
        app.log,
      );
      void workers.catch(() => {
        process.exitCode = 1;
        shutdown();
      });
    } else {
      app.log.info({
        event: "worker.disabled",
        process: "api",
        reason: "separate_worker_deployment_required",
      });
    }
  } catch (error) {
    await app.close();
    throw error;
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  import("./bootstrap.js")
    .then(({ boot }) => boot())
    .catch(() => {
      console.error(
        "Core startup failed. Check service configuration and database availability.",
      );
      process.exitCode = 1;
    });
}
