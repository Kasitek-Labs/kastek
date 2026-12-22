import { buildCloudApp } from "../app.js";
import { loadCloudConfig } from "../config.js";
import { createCloudStore } from "../store/index.js";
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
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      void app.close().finally(() => store.close()).finally(() => process.exit(0));
    });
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
    await app.close();
    await store.close();
    throw new Error("KasiTek Cloud API could not start");
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : "KasiTek Cloud API failed to start"}\n`);
  process.exitCode = 1;
});
