import { buildProductTelemetryApp } from "./app.js";
import { loadProductTelemetryConfig } from "./config.js";
import { createProductTelemetryStore } from "./store.js";

async function main(): Promise<void> {
  const config = loadProductTelemetryConfig();
  const store = createProductTelemetryStore(config);
  const app = await buildProductTelemetryApp({ config, store });

  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      void app.close().finally(() => store.close()).finally(() => process.exit(0));
    });
  }

  try {
    await app.listen({ host: config.host, port: config.port });
    process.stdout.write(`product-telemetry listening on ${config.host}:${config.port} (store=${config.store})\n`);
  } catch {
    await app.close();
    await store.close();
    throw new Error("product-telemetry service failed to start");
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : "product-telemetry startup failed"}\n`);
  process.exitCode = 1;
});
