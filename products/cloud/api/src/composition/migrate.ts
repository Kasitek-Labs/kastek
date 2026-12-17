import { Pool } from "pg";
import { loadCloudConfig } from "../config.js";
import { runMigrations } from "../db/migrate.js";
import { schemaDirectory } from "../store/index.js";

async function main(): Promise<void> {
  const config = loadCloudConfig();
  if (!config.databaseUrl) throw new Error("CLOUD_DATABASE_URL is required for migrations");
  const pool = new Pool({ connectionString: config.databaseUrl, connectionTimeoutMillis: 5_000 });
  try {
    await runMigrations(pool, schemaDirectory);
    process.stdout.write("cloud control-plane migrations applied\n");
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : "Cloud migrations failed"}\n`);
  process.exitCode = 1;
});
