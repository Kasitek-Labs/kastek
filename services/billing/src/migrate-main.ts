import "dotenv/config";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { createPool, transaction } from "./db.js";

const LEGACY_CLEANUP_MIGRATION = "010_unified_kasitek_platform.sql";

interface LegacyTargetCounts {
  legacy_subscriptions: string;
  legacy_checkouts: string;
  legacy_plans: string;
  legacy_credit_packs: string;
  sandbox_unlimited_grants: string;
  large_balance_accounts: string;
  tax_reset_accounts: string;
}

/**
 * Migration 010 is a clean-slate purge: it deletes non-kasitek catalog and
 * billing records, removes sandbox-unlimited grants, recalculates large credit
 * balances and resets tax rates for accounts without a VAT number. Refuse to
 * apply it to a populated legacy target before any statement runs. Applied
 * migrations and their checksums are never modified by this check.
 */
async function preflightLegacyCleanup(
  client: PoolClient,
  name: string,
): Promise<void> {
  if (name !== LEGACY_CLEANUP_MIGRATION) return;
  const result = await client.query<LegacyTargetCounts>(
    `SELECT
       (SELECT count(*) FROM billing.subscriptions WHERE product_key <> 'kasitek')::text AS legacy_subscriptions,
       (SELECT count(*) FROM billing.checkouts WHERE product_key <> 'kasitek')::text AS legacy_checkouts,
       (SELECT count(*) FROM billing.plans WHERE product_key <> 'kasitek')::text AS legacy_plans,
       (SELECT count(*) FROM billing.credit_packs WHERE product_key <> 'kasitek')::text AS legacy_credit_packs,
       (SELECT count(*) FROM billing.credit_grants WHERE metadata->>'planKey' LIKE '%-sandbox-unlimited')::text AS sandbox_unlimited_grants,
       (SELECT count(*) FROM billing.credit_accounts WHERE balance >= 100000000000)::text AS large_balance_accounts,
       (SELECT count(*) FROM billing.accounts WHERE vat_number IS NULL AND tax_rate_bps <> 0)::text AS tax_reset_accounts`,
  );
  const counts = result.rows[0];
  if (!counts) return;
  const found = Object.entries(counts)
    .filter(([, value]) => value !== "0")
    .map(([key, value]) => `${key}=${value}`);
  if (found.length === 0) return;
  throw new Error(
    `Refusing to apply billing migration ${LEGACY_CLEANUP_MIGRATION} to a populated legacy target (${found.join(", ")}). ` +
      "This migration deletes legacy non-kasitek subscriptions, checkouts, plans and credit packs, removes sandbox-unlimited grants, " +
      "adjusts large credit balances and resets tax rates for accounts without VAT numbers. " +
      "Use a fresh disposable database, or complete an explicit preserving migration and rehearsal before upgrading this target. " +
      "No changes were applied.",
  );
}

export async function migrate(databaseUrl: string): Promise<void> {
  const pool = createPool(databaseUrl);
  try {
    await transaction(pool, async (client) => {
      await client.query("CREATE SCHEMA IF NOT EXISTS billing");
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtext('kasitek-billing-migrations'))",
      );
      await client.query(
        `CREATE TABLE IF NOT EXISTS billing.schema_migrations(
           name text PRIMARY KEY, checksum text NOT NULL,
           applied_at timestamptz NOT NULL DEFAULT now()
         )`,
      );
      const dir = new URL("../migrations/", import.meta.url);
      for (const name of (await readdir(dir))
        .filter((item) => /^\d+.*\.sql$/.test(item))
        .sort()) {
        const sql = await readFile(new URL(name, dir), "utf8");
        const checksum = createHash("sha256").update(sql).digest("hex");
        const saved = await client.query<{ checksum: string }>(
          `SELECT checksum FROM billing.schema_migrations WHERE name=$1`,
          [name],
        );
        if (saved.rows[0]) {
          if (saved.rows[0].checksum !== checksum)
            throw new Error(`Applied billing migration checksum differs: ${name}`);
          continue;
        }
        await preflightLegacyCleanup(client, name);
        await client.query(sql);
        await client.query(
          `INSERT INTO billing.schema_migrations(name, checksum) VALUES($1,$2)`,
          [name, checksum],
        );
      }
    });
  } finally {
    await pool.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const url = process.env.BILLING_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url) throw new Error("BILLING_DATABASE_URL is required");
  await migrate(url);
}
