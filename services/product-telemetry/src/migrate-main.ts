import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";

export async function migrate(databaseUrl: string): Promise<void> {
  const pool = new Pool({
    connectionString: databaseUrl,
    application_name: "kasitek-product-telemetry-migrate",
    connectionTimeoutMillis: 5_000,
    statement_timeout: 30_000,
  });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('kasitek-product-telemetry-migrations'))");
    await client.query(
      `CREATE TABLE IF NOT EXISTS product_telemetry_migrations (
        name text PRIMARY KEY,
        checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )`,
    );
    const dir = new URL("../migrations/", import.meta.url);
    const files = (await readdir(dir)).filter((name) => /^\d+.*\.sql$/.test(name)).sort();
    for (const name of files) {
      const sql = await readFile(new URL(name, dir), "utf8");
      const checksum = createHash("sha256").update(sql).digest("hex");
      const existing = (
        await client.query<{ checksum: string }>(
          "SELECT checksum FROM product_telemetry_migrations WHERE name = $1",
          [name],
        )
      ).rows[0];
      if (existing) {
        if (existing.checksum !== checksum) {
          throw new Error(`Applied migration checksum differs: ${name}`);
        }
        continue;
      }
      await client.query(sql);
      await client.query(
        "INSERT INTO product_telemetry_migrations (name, checksum) VALUES ($1, $2)",
        [name, checksum],
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const databaseUrl = process.env.PRODUCT_TELEMETRY_DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error("PRODUCT_TELEMETRY_DATABASE_URL is required");
  }
  await migrate(databaseUrl);
}
