import { buildCloudApp } from "../app.js";
import { loadCloudConfig } from "../config.js";
import { createCloudStore } from "../store/index.js";
import { createCloudBillingClient } from "../billing/client.js";
import { runSettlementWorker } from "../billing/settlement-worker.js";
import { ProductTelemetryClient, detectTelemetryDeployment } from "@kasitek-labs/server-support/product-telemetry";

async function main(): Promise<void> {
  const config = loadCloudConfig();
  const productTelemetry = new ProductTelemetryClient({
    product: "nexus-api",
    version: "0.1.0",
    deployment: detectTelemetryDeployment(process.env, "self-hosted"),
    env: process.env,
  });
  const store = await createCloudStore(config);
  const app = await buildCloudApp({ config, store, productTelemetry });
  const settlementAbort = new AbortController();
  const billing = createCloudBillingClient(config);
  const settlementWorker = billing
    ? runSettlementWorker({
        store,
        billing,
        signal: settlementAbort.signal,
        log: {
          info: (fields, message) => app.log.info(fields, message),
          error: (fields, message) => app.log.error(fields, message),
        },
      })
    : null;
  let closing = false;
  const shutdown = () => {
    if (closing) return;
    closing = true;
    settlementAbort.abort();
    void Promise.resolve(settlementWorker)
      .catch(() => undefined)
      .then(() => app.close())
      .finally(() => store.close())
      .finally(() => process.exit(0));
  };
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, shutdown);
  }
  try {
    await app.listen({ host: config.host, port: config.port });
    void productTelemetry.maybePrintNotice();
    void productTelemetry.emit("server.started", {
      db: config.store === "postgres" ? "postgres" : "memory",
      authMode: "ory",
      success: true,
    });
  } catch {
    settlementAbort.abort();
    await Promise.resolve(settlementWorker).catch(() => undefined);
    await app.close();
    await store.close();
    throw new Error("KasiTek Cloud API could not start");
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : "KasiTek Cloud API failed to start"}\n`);
  process.exitCode = 1;
});
