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
  : "Set BILLING_TEST_DATABASE_URL to a disposable nexus_catalog_test database";

const REMOVED_KEYS = [
  "agents.feature.handoff",
  "agents.feature.assignment",
  "agents.feature.analytics",
  "limit.crawl_pages",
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
  databaseName = `nexus_catalog_${randomBytes(5).toString("hex")}`;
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
  "seed marks Nexus handoff, assignment, inbox analytics and crawl pages unavailable and omits them from current offers",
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
      [[...REMOVED_KEYS, "agents.feature.manage", "agents.feature.web_search", "agents.feature.branding"]],
    );
    const byKey = new Map(capabilities.rows.map((row) => [row.key, row]));
    for (const key of REMOVED_KEYS) {
      assert.equal(byKey.get(key)?.implementation_status, "product_pending", key);
      assert.equal(byKey.get(key)?.visible_to_customer, false, key);
      assert.match(byKey.get(key)?.description ?? "", /unavailable/i, key);
    }
    for (const key of ["agents.feature.manage", "agents.feature.web_search", "agents.feature.branding"])
      assert.equal(byKey.get(key)?.implementation_status, "implemented", key);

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
  },
);

test(
  "migration rolls active Nexus offers forward, preserves price codes and pinned history, and is idempotent",
  { skip },
  async () => {
    const plan = await pool.query<{ id: string }>(
      `SELECT id FROM billing.plans WHERE key='kasitek-scale'`,
    );
    const planId = plan.rows[0]!.id;
    await pool.query(`UPDATE billing.plans SET status='active' WHERE id=$1`, [planId]);
    const legacy = await pool.query<{ id: string; version: number }>(
      `SELECT id, version FROM billing.plan_versions WHERE plan_id=$1 ORDER BY version DESC LIMIT 1`,
      [planId],
    );
    const legacyId = legacy.rows[0]!.id;
    await pool.query(
      `UPDATE billing.plan_versions
          SET status='active', active=true, paystack_plan_code='PLN_LEGACY_NEXUS_SCALE',
              published_at=now(), published_by='legacy-seed'
        WHERE id=$1`,
      [legacyId],
    );
    await pool.query(
      `INSERT INTO billing.plan_entitlements(id, plan_version_id, key, value, metadata)
       VALUES
         ('ple_legacy_handoff',$1,'agents.feature.handoff','true'::jsonb,'{}'::jsonb),
         ('ple_legacy_assignment',$1,'agents.feature.assignment','true'::jsonb,'{}'::jsonb),
         ('ple_legacy_analytics',$1,'agents.feature.analytics','true'::jsonb,'{}'::jsonb),
         ('ple_legacy_crawl',$1,'limit.crawl_pages','500'::jsonb,'{}'::jsonb)
       ON CONFLICT (plan_version_id, key) DO NOTHING`,
      [legacyId],
    );
    await pool.query(
      `INSERT INTO billing.plan_provider_prices(
         id, plan_version_id, provider, currency, external_price_id, active
       ) VALUES('ppp_legacy_nexus_scale',$1,'paystack','ZAR','PLN_LEGACY_NEXUS_SCALE',true)
       ON CONFLICT (plan_version_id, provider, currency) DO NOTHING`,
      [legacyId],
    );
    await pool.query(
      `INSERT INTO billing.accounts(id,name,billing_email,billing_email_normalized) VALUES('acct_legacy','Legacy Nexus','legacy@kasitek.test','legacy@kasitek.test') ON CONFLICT (id) DO NOTHING`,
    );
    await pool.query(
      `INSERT INTO billing.subscriptions(
         id, billing_account_id, plan_version_id, product_key, status, provider
       ) VALUES('sub_legacy_nexus','acct_legacy',$1,'kasitek','active','paystack')
       ON CONFLICT (id) DO NOTHING`,
      [legacyId],
    );
    const snapshot = { version: 1, pinned: "nexus-scale-legacy", planVersion: legacy.rows[0]!.version };
    await pool.query(
      `INSERT INTO billing.invoices(
         id, invoice_number, billing_account_id, subscription_id, status, currency,
         subtotal_minor, tax_minor, total_minor, tax_rate_bps, tax_inclusive, snapshot
       ) VALUES('inv_legacy_nexus', 'KS-LEGACY-NEXUS', 'acct_legacy', 'sub_legacy_nexus',
         'paid', 'ZAR', 399900, 0, 399900, 0, false, $1::jsonb)
       ON CONFLICT (id) DO NOTHING`,
      [JSON.stringify(snapshot)],
    );

    const migrationSql = await readFile(
      new URL("../migrations/020_nexus_unavailable_capabilities.sql", import.meta.url),
      "utf8",
    );
    await pool.query(migrationSql);

    const oldVersion = await pool.query<{ status: string; active: boolean }>(
      `SELECT status, active FROM billing.plan_versions WHERE id=$1`,
      [legacyId],
    );
    assert.deepEqual(oldVersion.rows[0], { status: "retired", active: false });
    const oldEntitlements = await pool.query<{ key: string; value: unknown }>(
      `SELECT key, value FROM billing.plan_entitlements WHERE plan_version_id=$1 ORDER BY key`,
      [legacyId],
    );
    for (const key of REMOVED_KEYS)
      assert.ok(oldEntitlements.rows.some((row) => row.key === key), `history preserves ${key}`);
    const crawl = oldEntitlements.rows.find((row) => row.key === "limit.crawl_pages");
    assert.equal(Number(crawl?.value), 500);

    const activeVersion = await pool.query<{
      id: string;
      version: number;
      published_by: string | null;
      paystack_plan_code: string | null;
    }>(
      `SELECT id, version, published_by, paystack_plan_code FROM billing.plan_versions
        WHERE plan_id=$1 AND status='active' AND active=true`,
      [planId],
    );
    assert.equal(activeVersion.rows.length, 1);
    assert.equal(activeVersion.rows[0]!.version, legacy.rows[0]!.version + 1);
    assert.equal(activeVersion.rows[0]!.published_by, "migration_020");
    assert.equal(activeVersion.rows[0]!.paystack_plan_code, "PLN_LEGACY_NEXUS_SCALE");
    const activeVersionId = activeVersion.rows[0]!.id;
    const newEntitlements = await pool.query<{ key: string }>(
      `SELECT key FROM billing.plan_entitlements WHERE plan_version_id=$1`,
      [activeVersionId],
    );
    for (const key of REMOVED_KEYS)
      assert.equal(newEntitlements.rows.some((row) => row.key === key), false, key);
    for (const key of [
      "agents.feature.manage",
      "agents.feature.web_search",
      "agents.feature.branding",
      "limit.agent_count",
      "limit.agent_channels",
      "limit.web_search_monthly",
    ])
      assert.ok(newEntitlements.rows.some((row) => row.key === key), `offered ${key}`);
    const copiedPrice = await pool.query<{ external_price_id: string }>(
      `SELECT external_price_id FROM billing.plan_provider_prices
        WHERE plan_version_id=$1 AND provider='paystack'`,
      [activeVersionId],
    );
    assert.equal(copiedPrice.rows[0]?.external_price_id, "PLN_LEGACY_NEXUS_SCALE");

    const pinnedSubscription = await pool.query<{ plan_version_id: string }>(
      `SELECT plan_version_id FROM billing.subscriptions WHERE id='sub_legacy_nexus'`,
    );
    assert.equal(pinnedSubscription.rows[0]?.plan_version_id, legacyId);
    const pinnedInvoice = await pool.query<{ snapshot: unknown }>(
      `SELECT snapshot FROM billing.invoices WHERE id='inv_legacy_nexus'`,
    );
    assert.deepEqual(pinnedInvoice.rows[0]?.snapshot, snapshot);

    const versionCountBefore = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM billing.plan_versions WHERE plan_id=$1`,
      [planId],
    );
    await pool.query(migrationSql);
    const versionCountAfter = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM billing.plan_versions WHERE plan_id=$1`,
      [planId],
    );
    assert.equal(versionCountAfter.rows[0]?.count, versionCountBefore.rows[0]?.count);
    const afterSecond = await pool.query<{ id: string }>(
      `SELECT id FROM billing.plan_versions WHERE plan_id=$1 AND status='active' AND active=true`,
      [planId],
    );
    assert.equal(afterSecond.rows[0]?.id, activeVersionId);
  },
);

test(
  "shared platform declarations and Growth agent deployments are marked display_only without changing offers",
  { skip },
  async () => {
    const keys = [
      "platform.feature.byok",
      "platform.feature.managed_models",
      "limit.agent_deployments",
      "agent_deployments",
    ];
    const rows = await pool.query<{
      key: string;
      implementation_status: string;
      visible_to_customer: boolean;
    }>(
      `SELECT key, implementation_status, visible_to_customer
         FROM billing.capabilities
        WHERE key = ANY($1::text[]) ORDER BY key`,
      [keys],
    );
    assert.equal(rows.rows.length, keys.length);
    for (const row of rows.rows) {
      assert.equal(row.implementation_status, "display_only", row.key);
      assert.equal(row.visible_to_customer, true, row.key);
    }
    const metadata = await pool.query<{ metadata: Record<string, unknown> }>(
      `SELECT pe.metadata
         FROM billing.plan_entitlements pe
         JOIN billing.plan_versions v ON v.id=pe.plan_version_id
         JOIN billing.plans p ON p.id=v.plan_id
        WHERE p.key='kasitek-free' AND pe.key='limit.agent_deployments'
        LIMIT 1`,
    );
    assert.equal(metadata.rows[0]?.metadata.enforcement, "display_only");
  },
);
