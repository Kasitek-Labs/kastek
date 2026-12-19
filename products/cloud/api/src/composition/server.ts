import { buildCloudApp } from "../app.js";
import { loadCloudConfig } from "../config.js";
import { createCloudStore } from "../store/index.js";

async function main(): Promise<void> {
  const config = loadCloudConfig();
  const store = await createCloudStore(config);
  const app = await buildCloudApp({ config, store });
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      void app.close().finally(() => store.close()).finally(() => process.exit(0));
    });
  }
  try {
    await app.listen({ host: config.host, port: config.port });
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
