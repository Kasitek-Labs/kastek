import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Pool } from "pg";

export async function runMigrations(pool: Pool, schemaDirectory: string): Promise<void> {
  await pool.query("CREATE SCHEMA IF NOT EXISTS spectra");
  await pool.query(`
    CREATE TABLE IF NOT EXISTS spectra.schema_migrations (
      filename text PRIMARY KEY,
      checksum text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  const files = (await readdir(schemaDirectory)).filter((name) => name.endsWith(".sql")).sort();
  for (const filename of files) {
    const sql = await readFile(join(schemaDirectory, filename), "utf8");
    const checksum = createHash("sha256").update(sql).digest("hex");
    const applied = await pool.query<{ checksum: string }>(
      "SELECT checksum FROM spectra.schema_migrations WHERE filename = $1",
      [filename],
    );
    if (applied.rows[0]) {
      if (applied.rows[0].checksum !== checksum) {
        throw new Error(`Migration ${filename} differs from the applied checksum`);
      }
      continue;
    }
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(sql);
      await client.query(
        "INSERT INTO spectra.schema_migrations (filename, checksum) VALUES ($1, $2)",
        [filename, checksum],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
}
