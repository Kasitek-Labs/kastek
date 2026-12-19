import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import type { SpectraConfig } from "../config.js";
import { runMigrations } from "../db/migrate.js";
import { MemorySpectraStore } from "./memory.js";
import { PostgresSpectraStore } from "./postgres.js";
import type { SpectraStore } from "./types.js";

export const schemaDirectory = fileURLToPath(new URL("../../schema", import.meta.url));

export async function createSpectraStore(config: SpectraConfig): Promise<SpectraStore> {
  if (config.store === "memory") return new MemorySpectraStore();
  if (!config.databaseUrl) throw new Error("SPECTRA_DATABASE_URL is required");
  const pool = new Pool({ connectionString: config.databaseUrl, connectionTimeoutMillis: 5_000 });
  await runMigrations(pool, schemaDirectory);
  return new PostgresSpectraStore(pool);
}

export { MemorySpectraStore, PostgresSpectraStore };
export type { SpectraStore } from "./types.js";
