import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import pg from "pg";
import { migrate } from "../src/migrate-main.js";

const baseUrl = process.env.BILLING_MIGRATION_TEST_DATABASE_URL;
const skip = baseUrl
  ? false
  : "Set BILLING_MIGRATION_TEST_DATABASE_URL to a disposable PostgreSQL cluster";

function assertDisposableLocalUrl(value: string): void {
  const url = new URL(value);
  const socketHost = url.searchParams.get("host") ?? "";
  const local =
    ["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) ||
    (url.hostname === "" && socketHost.startsWith("/"));
  assert.ok(local, "Migration preflight tests require a local disposable PostgreSQL host");
}

async function withTempDatabase<T>(
  base: string,
  run: (url: string) => Promise<T>,
): Promise<T> {
  assertDisposableLocalUrl(base);
  const adminUrl = new URL(base);
  adminUrl.pathname = "/postgres";
  const name = `kasitek_billing_migration_preflight_${randomBytes(6).toString("hex")}`;
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE "${name}"`);
    const target = new URL(base);
    target.pathname = `/${name}`;
    try {
      return await run(target.toString());
    } finally {
      await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => {});
    }
  } finally {
    await admin.end();
  }
}

async function migrationFiles(): Promise<Array<{ name: string; sql: string; checksum: string }>> {
  const dir = new URL("../migrations/", import.meta.url);
  const names = (await readdir(dir))
    .filter((item) => /^\d+.*\.sql$/.test(item))
    .sort();
  return Promise.all(
    names.map(async (name) => {
      const sql = await readFile(new URL(name, dir), "utf8");
      return {
        name,
        sql,
        checksum: createHash("sha256").update(sql).digest("hex"),
      };
    }),
  );
}

async function applyMigrationsBefore010(url: string): Promise<void> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query("CREATE SCHEMA IF NOT EXISTS billing");
    await client.query(
      `CREATE TABLE IF NOT EXISTS billing.schema_migrations(
         name text PRIMARY KEY, checksum text NOT NULL,
         applied_at timestamptz NOT NULL DEFAULT now()
       )`,
    );
    for (const file of await migrationFiles()) {
      if (file.name >= "010") break;
      await client.query(file.sql);
      await client.query(
        `INSERT INTO billing.schema_migrations(name, checksum) VALUES($1,$2)`,
        [file.name, file.checksum],
      );
    }
  } finally {
    await client.end();
  }
}

async function seedLegacyTarget(url: string, options: { sandboxGrantOnly?: boolean } = {}): Promise<void> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(`
      INSERT INTO billing.accounts(
        id, name, tax_rate_bps, vat_number, billing_email, billing_email_normalized
      ) VALUES (
        'acct_legacy', 'Legacy Target', 1500, NULL, 'legacy@example.test', 'legacy@example.test'
      );
      INSERT INTO billing.credit_accounts(id, billing_account_id, balance)
      VALUES ('credit_legacy', 'acct_legacy', 100000000000);
      INSERT INTO billing.credit_grants(
        id, account_id, product_key, source, amount, remaining, metadata
      ) VALUES (
        'grant_legacy', 'credit_legacy', 'growth', 'PLAN', 1000, 1000,
        '{"planKey":"growth-sandbox-unlimited"}'::jsonb
      );
    `);
    if (options.sandboxGrantOnly) return;
    await client.query(`
      INSERT INTO billing.plans(id, product_key, key, name, status)
      VALUES ('plan_legacy', 'growth', 'growth-legacy', 'Legacy Growth', 'active');
      INSERT INTO billing.plan_versions(
        id, plan_id, version, interval, currency, amount_minor,
        tax_inclusive, tax_rate_bps, active, status
      ) VALUES (
        'planver_legacy', 'plan_legacy', 1, 'monthly', 'ZAR', 10000,
        false, 0, true, 'active'
      );
      INSERT INTO billing.credit_packs(
        id, key, product_key, name, currency, amount_minor,
        tax_inclusive, tax_rate_bps, credits_micro_usd
      ) VALUES (
        'pack_legacy', 'growth-pack-legacy', 'growth', 'Legacy Pack', 'ZAR', 10000,
        false, 0, 1000
      );
      INSERT INTO billing.subscriptions(
        id, billing_account_id, plan_version_id, product_key, status
      ) VALUES ('sub_legacy', 'acct_legacy', 'planver_legacy', 'growth', 'active');
      INSERT INTO billing.checkouts(
        id, reference, idempotency_key, billing_account_id, plan_version_id,
        product_key, provider, status, expected_amount_minor, expected_currency,
        expected_tax_inclusive, expected_tax_rate_bps
      ) VALUES (
        'chk_legacy', 'legacy-ref', 'legacy-idem', 'acct_legacy', 'planver_legacy',
        'growth', 'paystack', 'pending', 10000, 'ZAR', false, 0
      );
    `);
  } finally {
    await client.end();
  }
}

async function snapshot(url: string) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const one = async (sql: string) => (await client.query(sql)).rows;
    return {
      migrations: await one(
        "SELECT name, checksum FROM billing.schema_migrations ORDER BY name",
      ),
      subscriptions: await one(
        "SELECT id, product_key, status FROM billing.subscriptions ORDER BY id",
      ),
      checkouts: await one(
        "SELECT id, product_key, status FROM billing.checkouts ORDER BY id",
      ),
      plans: await one("SELECT id, product_key FROM billing.plans ORDER BY id"),
      creditPacks: await one(
        "SELECT id, product_key FROM billing.credit_packs ORDER BY id",
      ),
      creditGrants: await one(
        "SELECT id, remaining, metadata FROM billing.credit_grants ORDER BY id",
      ),
      accounts: await one(
        "SELECT id, tax_rate_bps, vat_number FROM billing.accounts ORDER BY id",
      ),
      creditAccounts: await one(
        "SELECT id, balance FROM billing.credit_accounts ORDER BY id",
      ),
      planProviderPrices: await one(
        "SELECT to_regclass('billing.plan_provider_prices')::text AS relation",
      ),
      spendCaps: await one(
        "SELECT to_regclass('billing.spend_caps')::text AS relation",
      ),
    };
  } finally {
    await client.end();
  }
}

test(
  "billing migrations boot from empty and preserve applied migration checksums",
  { skip },
  async () => {
    await withTempDatabase(baseUrl!, async (url) => {
      const files = await migrationFiles();
      await migrate(url);
      const first = await snapshot(url);
      assert.equal(first.migrations.length, files.length);
      assert.deepEqual(
        first.migrations.map((row) => [row.name, row.checksum]),
        files.map((file) => [file.name, file.checksum]),
      );
      assert.equal(first.subscriptions.length, 0);
      assert.equal(first.checkouts.length, 0);
      assert.equal(first.plans.length, 0);
      assert.equal(first.creditPacks.length, 0);
      assert.equal(first.creditGrants.length, 0);
      assert.equal(first.accounts.length, 0);
      assert.equal(first.creditAccounts.length, 0);
      assert.notEqual(first.planProviderPrices[0]?.relation, null);
      assert.notEqual(first.spendCaps[0]?.relation, null);

      // A second boot is a no-op and keeps the applied checksums intact.
      await migrate(url);
      assert.deepEqual(await snapshot(url), first);

      // Applied migrations are still checksum-verified.
      const client = new pg.Client({ connectionString: url });
      await client.connect();
      try {
        await client.query(
          `UPDATE billing.schema_migrations SET checksum='tampered' WHERE name='010_unified_kasitek_platform.sql'`,
        );
      } finally {
        await client.end();
      }
      await assert.rejects(
        migrate(url),
        /Applied billing migration checksum differs: 010_unified_kasitek_platform\.sql/,
      );
    });
  },
);

test(
  "migration 010 preflight aborts on a populated legacy target without changes",
  { skip },
  async () => {
    await withTempDatabase(baseUrl!, async (url) => {
      await applyMigrationsBefore010(url);
      await seedLegacyTarget(url);
      const before = await snapshot(url);
      assert.equal(
        before.migrations.some((row) => row.name === "010_unified_kasitek_platform.sql"),
        false,
      );
      assert.equal(before.planProviderPrices[0]?.relation, null);
      assert.equal(before.spendCaps[0]?.relation, null);

      await assert.rejects(
        migrate(url),
        (error: unknown) => {
          assert.ok(error instanceof Error);
          assert.match(error.message, /Refusing to apply billing migration 010_unified_kasitek_platform\.sql/);
          assert.match(error.message, /legacy_subscriptions=1/);
          assert.match(error.message, /legacy_checkouts=1/);
          assert.match(error.message, /legacy_plans=1/);
          assert.match(error.message, /legacy_credit_packs=1/);
          assert.match(error.message, /sandbox_unlimited_grants=1/);
          assert.match(error.message, /large_balance_accounts=1/);
          assert.match(error.message, /tax_reset_accounts=1/);
          return true;
        },
      );
      assert.deepEqual(await snapshot(url), before);
    });
  },
);

test(
  "migration 010 preflight aborts on a sandbox-unlimited grant alone",
  { skip },
  async () => {
    await withTempDatabase(baseUrl!, async (url) => {
      await applyMigrationsBefore010(url);
      await seedLegacyTarget(url, { sandboxGrantOnly: true });
      const before = await snapshot(url);
      await assert.rejects(
        migrate(url),
        /Refusing to apply billing migration 010_unified_kasitek_platform\.sql.*sandbox_unlimited_grants=1/,
      );
      assert.deepEqual(await snapshot(url), before);
    });
  },
);
