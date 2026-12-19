import { Pool } from "pg";
import { loadSpectraConfig } from "../config.js";
import { runMigrations } from "../db/migrate.js";
import { schemaDirectory } from "../store/index.js";

async function main(): Promise<void> {
  const config = loadSpectraConfig();
  if (!config.databaseUrl) throw new Error("SPECTRA_DATABASE_URL is required for migrations");
  const pool = new Pool({ connectionString: config.databaseUrl, connectionTimeoutMillis: 5_000 });
  try {
    await runMigrations(pool, schemaDirectory);
    process.stdout.write("spectra migrations applied\n");
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : "Spectra migrations failed"}\n`);
  process.exitCode = 1;
});
