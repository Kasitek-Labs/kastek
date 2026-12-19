import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import type { CloudConfig } from "../config.js";
import { runMigrations } from "../db/migrate.js";
import { MemoryCloudStore } from "./memory.js";
import { PostgresCloudStore } from "./postgres.js";
import type { CloudStore } from "./types.js";

export const schemaDirectory = fileURLToPath(new URL("../../schema", import.meta.url));

export async function createCloudStore(config: CloudConfig): Promise<CloudStore> {
  if (config.store === "memory") return new MemoryCloudStore();
  if (!config.databaseUrl) throw new Error("CLOUD_DATABASE_URL is required");
  const pool = new Pool({ connectionString: config.databaseUrl, connectionTimeoutMillis: 5_000 });
  await runMigrations(pool, schemaDirectory);
  return new PostgresCloudStore(pool);
}
