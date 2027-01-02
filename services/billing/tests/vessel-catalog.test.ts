import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { migrate } from "../src/migrate-main.js";
import { seed, PLANS } from "../src/seed-main.js";

const baseDatabaseUrl = process.env.BILLING_TEST_DATABASE_URL;
const skip = baseDatabaseUrl
  ? false
  : "Set BILLING_TEST_DATABASE_URL to the disposable seat_recovery_test database";

const REMOVED_KEYS = [
  "agency.feature.bulk_templates",
  "limit.agency_agent_commands",
  "agency_agent_commands",
];

let admin: pg.Client;
let databaseName = "";
let pool: pg.Pool;

function databaseUrlFor(base: string, name: string): string {
  const [withoutQuery, ...queryParts] = base.split("?");
  const replaced = withoutQuery!.replace(/\/[^/]*$/, `/${name}`);
  return queryParts.length > 0 ? `${replaced}?${queryParts.join("?")}` : replaced;
}

before(async () => {
  if (!baseDatabaseUrl) return;
  admin = new pg.Client({ connectionString: baseDatabaseUrl });
  await admin.connect();
  databaseName = `vessel_catalog_${randomBytes(5).toString("hex")}`;
  await admin.query(`CREATE DATABASE "${databaseName}"`);
  const databaseUrl = databaseUrlFor(baseDatabaseUrl, databaseName);
  await migrate(databaseUrl);
  await seed(databaseUrl);
  pool = new pg.Pool({ connectionString: databaseUrl });
});

after(async () => {
  await pool?.end();
  if (admin && databaseName) {
    await admin.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
    await admin.end();
  }
});

test(
  "seed marks Vessel bulk templates and agent commands unavailable and omits them from current offers",
  { skip },
  async () => {
    const capabilities = await pool.query<{
      key: string;
      implementation_status: string;
      visible_to_customer: boolean;
      description: string | null;
    }>(
      `SELECT key, implementation_status, visible_to_customer, description
         FROM billing.capabilities
        WHERE key = ANY($1::text[])
        ORDER BY key`,
      [[...REMOVED_KEYS, "agency.feature.agents"]],
    );
    const byKey = new Map(capabilities.rows.map((row) => [row.key, row]));
    for (const key of REMOVED_KEYS) {
      assert.equal(byKey.get(key)?.implementation_status, "product_pending", key);
      assert.equal(byKey.get(key)?.visible_to_customer, false, key);
    }
    assert.equal(byKey.get("agency.feature.agents")?.implementation_status, "implemented");
    assert.equal(byKey.get("agency.feature.agents")?.visible_to_customer, true);
    assert.match(byKey.get("agency.feature.agents")?.description ?? "", /read-only/i);

    const activeEntitlements = await pool.query<{ key: string }>(
      `SELECT DISTINCT pe.key
         FROM billing.plan_entitlements pe
         JOIN billing.plan_versions v ON v.id = pe.plan_version_id
         JOIN billing.plans p ON p.id = v.plan_id
        WHERE p.status='active' AND v.status='active' AND v.active=true`,
    );
    for (const key of REMOVED_KEYS)
      assert.equal(activeEntitlements.rows.some((row) => row.key === key), false, key);

    for (const plan of PLANS)
      for (const item of plan.entitlements)
        assert.equal(REMOVED_KEYS.includes(item.key), false, `${plan.key}:${item.key}`);
    const scale = PLANS.find((plan) => plan.key === "kasitek-scale");
    assert.ok(scale);
    assert.equal(
      scale.entitlements.some((item) => item.key === "agency.feature.bulk_templates"),
      false,
    );
  },
);

test(
  "migration rolls active offers to a new version without touching historical plan versions",
  { skip },
  async () => {
    // Simulate a pre-migration published Scale version that still advertises
    // the unavailable capabilities.
    const plan = await pool.query<{ id: string }>(
      `SELECT id FROM billing.plans WHERE key='kasitek-scale'`,
    );
    const planId = plan.rows[0]!.id;
    await pool.query(
      `UPDATE billing.plans SET status='active' WHERE id=$1`,
      [planId],
    );
    const legacy = await pool.query<{ id: string }>(
      `SELECT id FROM billing.plan_versions WHERE plan_id=$1 ORDER BY version DESC LIMIT 1`,
      [planId],
    );
    const legacyId = legacy.rows[0]!.id;
    await pool.query(
      `UPDATE billing.plan_versions
          SET status='active', active=true, paystack_plan_code='PLN_LEGACY_SCALE',
              published_at=now(), published_by='legacy-seed'
        WHERE id=$1`,
      [legacyId],
    );
    await pool.query(
      `INSERT INTO billing.plan_entitlements(id, plan_version_id, key, value, metadata)
       VALUES
         ('ple_legacy_bulk',$1,'agency.feature.bulk_templates','true'::jsonb,'{}'::jsonb),
         ('ple_legacy_commands',$1,'limit.agency_agent_commands','500000'::jsonb,'{}'::jsonb)
       ON CONFLICT (plan_version_id, key) DO NOTHING`,
      [legacyId],
    );
    await pool.query(
      `INSERT INTO billing.plan_provider_prices(
         id, plan_version_id, provider, currency, external_price_id, active
       ) VALUES('ppp_legacy_scale',$1,'paystack','ZAR','PLN_LEGACY_SCALE',true)
       ON CONFLICT (plan_version_id, provider, currency) DO NOTHING`,
      [legacyId],
    );

    const migrationSql = await readFile(
      new URL("../migrations/016_vessel_unavailable_capabilities.sql", import.meta.url),
      "utf8",
    );
    await pool.query(migrationSql);

    const oldVersion = await pool.query<{ status: string; active: boolean }>(
      `SELECT status, active FROM billing.plan_versions WHERE id=$1`,
      [legacyId],
    );
    assert.deepEqual(oldVersion.rows[0], { status: "retired", active: false });
    const oldEntitlements = await pool.query<{ key: string }>(
      `SELECT key FROM billing.plan_entitlements WHERE plan_version_id=$1 ORDER BY key`,
      [legacyId],
    );
    assert.ok(
      oldEntitlements.rows.some((row) => row.key === "agency.feature.bulk_templates"),
    );
    assert.ok(
      oldEntitlements.rows.some((row) => row.key === "limit.agency_agent_commands"),
    );

    const activeVersion = await pool.query<{
      id: string;
      version: number;
      published_by: string | null;
    }>(
      `SELECT id, version, published_by FROM billing.plan_versions
        WHERE plan_id=$1 AND status='active' AND active=true`,
      [planId],
    );
    assert.equal(activeVersion.rows.length, 1);
    assert.equal(activeVersion.rows[0]!.published_by, "migration_016");
    const newEntitlements = await pool.query<{ key: string }>(
      `SELECT key FROM billing.plan_entitlements WHERE plan_version_id=$1`,
      [activeVersion.rows[0]!.id],
    );
    for (const key of REMOVED_KEYS)
      assert.equal(newEntitlements.rows.some((row) => row.key === key), false, key);
    assert.ok(
      newEntitlements.rows.some((row) => row.key === "agency.feature.agents"),
      "read-only agent listing stays offered",
    );
    assert.ok(
      newEntitlements.rows.some((row) => row.key === "limit.agency_workspaces"),
    );
    const copiedPrice = await pool.query<{ external_price_id: string }>(
      `SELECT external_price_id FROM billing.plan_provider_prices
        WHERE plan_version_id=$1 AND provider='paystack'`,
      [activeVersion.rows[0]!.id],
    );
    assert.equal(copiedPrice.rows[0]?.external_price_id, "PLN_LEGACY_SCALE");
  },
);
