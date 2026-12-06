import "dotenv/config";
import { initTelemetry } from "@kasitek-labs/server-support/telemetry";

const telemetry = initTelemetry("kasitek-channels-worker");
const [{ loadConfig }, { createPool }, { runWorker }] = await Promise.all([
  import("./config.js"),
  import("./db.js"),
  import("./worker.js"),
]);
const config = loadConfig();
const pool = createPool(config.databaseUrl);
const controller = new AbortController();
let closing = false;
const stop = async () => {
  if (closing) return;
  closing = true;
  controller.abort();
  await pool.end();
  await telemetry.shutdown();
};
process.once("SIGTERM", () => void stop());
process.once("SIGINT", () => void stop());
await runWorker(pool, config, controller.signal);
