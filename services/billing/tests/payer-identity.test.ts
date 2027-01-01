import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import pg from "pg";
import type { FastifyInstance } from "fastify";
import {
  BILLING_AUTHORITY_HEADER,
  createBillingAuthority,
  parseBillingSnapshotToken,
} from "@kasitek-labs/server-support/billing-authority";
import { createAdminAuthority } from "@kasitek-labs/server-support/admin-authority";
import { buildApi } from "../src/api.js";
import { detectPayerLinkConflicts, ensureAccount } from "../src/accounts.js";
import { loadConfig, type BillingConfig } from "../src/config.js";
import { createPool } from "../src/db.js";
import { migrate } from "../src/migrate-main.js";
import { seed } from "../src/seed-main.js";

const baseDatabaseUrl = process.env.BILLING_TEST_DATABASE_URL;
const skip = baseDatabaseUrl
  ? false
  : "Set BILLING_TEST_DATABASE_URL to a disposable PostgreSQL database";

const INTERNAL_SECRET = "billing-payer-internal-secret-000000000000";
const SNAPSHOT_SECRET = "billing-payer-snapshot-secret-0000000000000";
const ADMIN_SECRET = "billing-payer-admin-secret-00000000000000000";

let admin: pg.Client;
let databaseName = "";
let pool: pg.Pool;
let app: FastifyInstance;
let config: BillingConfig;

function databaseUrlFor(base: string, name: string): string {
  const [withoutQuery, ...queryParts] = base.split("?");
  const replaced = withoutQuery!.replace(/\/[^/]*$/, `/${name}`);
  return queryParts.length > 0 ? `${replaced}?${queryParts.join("?")}` : replaced;
}

function productHeaders(product: string, method: string, path: string, body = ""): Record<string, string> {
  return {
    [BILLING_AUTHORITY_HEADER]: createBillingAuthority({
      secret: INTERNAL_SECRET,
      product,
      method,
      path,
      body,
    }),
    ...(body ? { "content-type": "application/json" } : {}),
  };
}

async function productRequest(
  product: string,
  method: "GET" | "POST" | "PUT" | "DELETE",
  url: string,
  payload?: unknown,
) {
  const raw = payload === undefined ? "" : JSON.stringify(payload);
  return app.inject({
    method,
    url,
    headers: productHeaders(product, method, url, raw),
    payload: raw || undefined,
  });
}

async function adminRequest(method: "GET", url: string) {
  return app.inject({
    method,
    url,
    headers: {
      "x-kasitek-admin-authority": createAdminAuthority({
        secret: ADMIN_SECRET,
        audience: "billing",
        method,
        path: url,
        body: "",
        actor: { id: "payer-admin", role: "owner" },
      }),
    },
  });
}

async function ensureOrg(input: {
  product: "growth" | "agents" | "spectra" | "agency";
  tenantId: string;
  name: string;
  email: string;
  ownerIssuer?: string;
  ownerSubject?: string;
  payerOrganizationId?: string;
}): Promise<string> {
  const res = await productRequest(input.product, "POST", "/internal/accounts/ensure", {
    tenantId: input.tenantId,
    name: input.name,
    billingEmail: input.email,
    ownerIssuer: input.ownerIssuer ?? "https://id.kasitek.test",
    ownerSubject: input.ownerSubject ?? `usr_${randomUUID()}`,
    ...(input.payerOrganizationId
      ? { payerOrganizationId: input.payerOrganizationId }
      : {}),
  });
  assert.equal(res.statusCode, 200, res.body);
  return (res.json() as { accountId: string }).accountId;
}

function isolatedPool(applicationName: string): pg.Pool {
  return new pg.Pool({
    connectionString: config.databaseUrl,
    max: 1,
    options: `-c timezone=UTC -c application_name=${applicationName}`,
  });
}

async function waitForBothRaceCallersBlocked(names: string[]): Promise<void> {
  for (let attempt = 0; attempt < 500; attempt++) {
    const result = await pool.query<{ application_name: string }>(
      `SELECT application_name
         FROM pg_stat_activity
        WHERE application_name = ANY($1::text[])
          AND state='active'
          AND wait_event_type='Lock'`,
      [names],
    );
    if (result.rows.length >= 2) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("Timed out waiting for synchronized payer activation callers");
}

before(async () => {
  if (!baseDatabaseUrl) return;
  admin = new pg.Client({ connectionString: baseDatabaseUrl });
  await admin.connect();
  databaseName = `kasitek_billing_payer_${randomBytes(5).toString("hex")}`;
  await admin.query(`CREATE DATABASE "${databaseName}"`);
  const url = databaseUrlFor(baseDatabaseUrl, databaseName);
  await migrate(url);
  await seed(url);
  pool = createPool(url);
  config = loadConfig({
    BILLING_DATABASE_URL: url,
    BILLING_INTERNAL_SECRET: INTERNAL_SECRET,
    BILLING_SNAPSHOT_SECRET: SNAPSHOT_SECRET,
    KASITEK_ADMIN_SERVICE_SECRET: ADMIN_SECRET,
    BILLING_RETURN_ORIGINS: "https://app.kasitek.test",
    PAYSTACK_MODE: "test",
    BILLING_FREE_PLAN_KEY: "kasitek-free",
    BILLING_TAX_RATE_BPS: "0",
    BILLING_PROMO_DAILY_MICRO_USD: "20000000",
  });
  app = await buildApi(pool, config);
  await app.ready();
});

after(async () => {
  await app?.close();
  await pool?.end();
  if (admin && databaseName) {
    assert.match(databaseName, /^kasitek_billing_payer_[a-f0-9]{10}$/);
    await admin.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`).catch(() => undefined);
  }
  await admin?.end().catch(() => undefined);
});

test("simultaneous first cross-product activation serializes on the verified payer organization", { skip }, async () => {
  const payerOrganizationId = `core_org_${randomUUID()}`;
  const email = `payer-race-${randomUUID()}@kasitek.test`;
  const ownerSubject = `usr_payer_race_${randomUUID()}`;
  const blocker = await pool.connect();
  const growthPool = isolatedPool("payer-race-growth");
  const spectraPool = isolatedPool("payer-race-spectra");
  try {
    await blocker.query("BEGIN");
    // EXCLUSIVE blocks account INSERT/UPDATE while allowing both callers to
    // read past their initial lookups. Without the payer lock both would create
    // separate accounts when the lock is released.
    await blocker.query("LOCK TABLE billing.accounts IN EXCLUSIVE MODE");
    const growth = ensureAccount(
      growthPool,
      {
        product: "growth",
        tenantId: payerOrganizationId,
        name: "Race Org",
        billingEmail: email,
        ownerIssuer: "https://id.kasitek.test",
        ownerSubject,
        payerOrganizationId,
      },
      config,
    );
    const spectra = ensureAccount(
      spectraPool,
      {
        product: "spectra",
        tenantId: payerOrganizationId,
        name: "Race Org",
        billingEmail: email,
        ownerIssuer: "https://id.kasitek.test",
        ownerSubject,
        payerOrganizationId,
      },
      config,
    );
    await waitForBothRaceCallersBlocked(["payer-race-growth", "payer-race-spectra"]);
    await blocker.query("COMMIT");
    const [growthResult, spectraResult] = await Promise.all([growth, spectra]);
    assert.equal(growthResult.accountId, spectraResult.accountId);

    const account = await pool.query<{ id: string; payer_organization_id: string }>(
      `SELECT id, payer_organization_id FROM billing.accounts WHERE id=$1`,
      [growthResult.accountId],
    );
    assert.equal(account.rows.length, 1);
    assert.equal(account.rows[0]!.payer_organization_id, payerOrganizationId);
    const links = await pool.query<{ product: string; tenant_id: string }>(
      `SELECT product, tenant_id FROM billing.account_links
        WHERE billing_account_id=$1 AND status='active' ORDER BY product`,
      [growthResult.accountId],
    );
    assert.deepEqual(links.rows, [
      { product: "growth", tenant_id: payerOrganizationId },
      { product: "spectra", tenant_id: payerOrganizationId },
    ]);
    const subscriptions = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM billing.subscriptions WHERE billing_account_id=$1`,
      [growthResult.accountId],
    );
    assert.equal(subscriptions.rows[0]!.count, "1");
    const grants = await pool.query<{ count: string; amount: string }>(
      `SELECT COUNT(*)::text AS count, COALESCE(SUM(amount),0)::text AS amount
         FROM billing.credit_grants g
         JOIN billing.credit_accounts c ON c.id=g.account_id
        WHERE c.billing_account_id=$1`,
      [growthResult.accountId],
    );
    assert.deepEqual(grants.rows[0], { count: "1", amount: "1000000" });
    const wallets = await pool.query<{ count: string; balance: string }>(
      `SELECT COUNT(*)::text AS count, COALESCE(MAX(balance),0)::text AS balance
         FROM billing.credit_accounts WHERE billing_account_id=$1`,
      [growthResult.accountId],
    );
    assert.deepEqual(wallets.rows[0], { count: "1", balance: "1000000" });
  } finally {
    await blocker.query("ROLLBACK").catch(() => undefined);
    blocker.release();
    await growthPool.end();
    await spectraPool.end();
  }
});

test("shared login and email never pool unrelated organizations", { skip }, async () => {
  const email = `shared-owner-${randomUUID()}@kasitek.test`;
  const ownerSubject = `usr_shared_${randomUUID()}`;
  const growthNoPayer = await ensureOrg({
    product: "growth",
    tenantId: `gr_${randomUUID()}`,
    name: "Unrelated A",
    email,
    ownerSubject,
  });
  const agentsNoPayer = await ensureOrg({
    product: "agents",
    tenantId: `ag_${randomUUID()}`,
    name: "Unrelated B",
    email,
    ownerSubject,
  });
  assert.notEqual(growthNoPayer, agentsNoPayer);

  const orgA = `core_org_${randomUUID()}`;
  const orgB = `core_org_${randomUUID()}`;
  const accountA = await ensureOrg({
    product: "growth",
    tenantId: `gr_${randomUUID()}`,
    name: "Org A",
    email,
    ownerSubject,
    payerOrganizationId: orgA,
  });
  const accountB = await ensureOrg({
    product: "agents",
    tenantId: `ag_${randomUUID()}`,
    name: "Org B",
    email,
    ownerSubject,
    payerOrganizationId: orgB,
  });
  assert.notEqual(accountA, accountB);

  for (const accountId of [growthNoPayer, agentsNoPayer, accountA, accountB]) {
    const grants = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
         FROM billing.credit_grants g
         JOIN billing.credit_accounts c ON c.id=g.account_id
        WHERE c.billing_account_id=$1 AND g.source='PROMOTION'`,
      [accountId],
    );
    assert.equal(grants.rows[0]!.count, "1");
  }
});

test("Spectra canonical organization tenant shares the payer account while local workspaces stay separate for caps", { skip }, async () => {
  const orgId = `core_org_spectra_${randomUUID()}`;
  const email = `spectra-${randomUUID()}@kasitek.test`;
  const ownerSubject = `usr_spectra_${randomUUID()}`;
  const growthAccount = await ensureOrg({
    product: "growth",
    tenantId: orgId,
    name: "Spectra Org",
    email,
    ownerSubject,
    payerOrganizationId: orgId,
  });
  const spectraAccount = await ensureOrg({
    product: "spectra",
    tenantId: orgId,
    name: "Spectra Org",
    email,
    ownerSubject,
    payerOrganizationId: orgId,
  });
  assert.equal(spectraAccount, growthAccount);

  const snap = await productRequest(
    "spectra",
    "GET",
    `/internal/entitlements?product=spectra&tenantId=${encodeURIComponent(orgId)}`,
  );
  assert.equal(snap.statusCode, 200, snap.body);
  const snapshot = parseBillingSnapshotToken(
    (snap.json() as { token: string }).token,
    SNAPSHOT_SECRET,
  );
  assert.equal(snapshot.accountId, growthAccount);
  assert.equal(snapshot.tenantId, orgId);

  const localWorkspace = `ws_local_${randomUUID()}`;
  const otherWorkspace = `ws_other_${randomUUID()}`;
  const cap = await productRequest("spectra", "PUT", "/internal/spend-caps", {
    tenantId: orgId,
    targetProduct: "spectra",
    workspaceId: localWorkspace,
    monthlyLimitMicroUsd: "500000",
  });
  assert.equal(cap.statusCode, 200, cap.body);

  const overCap = await productRequest("spectra", "POST", "/internal/credits/reserve", {
    tenantId: orgId,
    workspaceId: localWorkspace,
    amountMicroUsd: "600000",
    idempotencyKey: `spectra-over-${randomUUID()}`,
  });
  assert.equal(overCap.statusCode, 200, overCap.body);
  assert.equal((overCap.json() as { reserved: boolean }).reserved, false);

  const reserved = await productRequest("spectra", "POST", "/internal/credits/reserve", {
    tenantId: orgId,
    workspaceId: localWorkspace,
    amountMicroUsd: "400000",
    idempotencyKey: `spectra-reserve-${randomUUID()}`,
  });
  assert.equal(reserved.statusCode, 200, reserved.body);
  const reservation = reserved.json() as { reserved: boolean; reservationId: string };
  assert.equal(reservation.reserved, true);
  const stored = await pool.query<{ tenant_id: string; workspace_id: string }>(
    `SELECT l.tenant_id, r.workspace_id
       FROM billing.credit_reservations r
       JOIN billing.credit_accounts c ON c.id=r.account_id
       JOIN billing.account_links l
         ON l.billing_account_id=c.billing_account_id AND l.product=r.product_key
      WHERE r.id=$1`,
    [reservation.reservationId],
  );
  assert.equal(stored.rows[0]!.tenant_id, orgId);
  assert.equal(stored.rows[0]!.workspace_id, localWorkspace);

  const settled = await productRequest(
    "spectra",
    "POST",
    `/internal/credits/reservations/${reservation.reservationId}/settle`,
    {
      tenantId: orgId,
      workspaceId: localWorkspace,
      actualMicroUsd: "300000",
      meterKey: "spectra_ai_cost",
      reference: `spectra-trial-${randomUUID()}`,
    },
  );
  assert.equal(settled.statusCode, 200, settled.body);
  const usage = await pool.query<{ tenant_id: string; workspace_id: string; credits_charged: string }>(
    `SELECT tenant_id, workspace_id, credits_charged::text
       FROM billing.usage_events
      WHERE product='spectra' AND billing_account_id=$1 AND meter_key='spectra_ai_cost'`,
    [growthAccount],
  );
  assert.equal(usage.rows[0]!.tenant_id, orgId);
  assert.equal(usage.rows[0]!.workspace_id, localWorkspace);
  assert.equal(usage.rows[0]!.credits_charged, "300000");

  const other = await productRequest("spectra", "POST", "/internal/credits/reserve", {
    tenantId: orgId,
    workspaceId: otherWorkspace,
    amountMicroUsd: "600000",
    idempotencyKey: `spectra-other-${randomUUID()}`,
  });
  assert.equal(other.statusCode, 200, other.body);
  assert.equal((other.json() as { reserved: boolean }).reserved, true);
  await productRequest(
    "spectra",
    "POST",
    `/internal/credits/reservations/${(other.json() as { reservationId: string }).reservationId}/release`,
    { tenantId: orgId, reason: "test cleanup" },
  );
});

test("Vessel partner payer covers multiple client workspaces with one wallet, subscription and starter grant", { skip }, async () => {
  const partnerOrganizationId = `agency_partner:prt_${randomUUID()}`;
  const email = `vessel-${randomUUID()}@kasitek.test`;
  const ownerSubject = `usr_vessel_${randomUUID()}`;
  const clientOne = `ws_client_${randomUUID()}`;
  const clientTwo = `ws_client_${randomUUID()}`;
  const accountOne = await ensureOrg({
    product: "agency",
    tenantId: clientOne,
    name: "Vessel Partner",
    email,
    ownerSubject,
    payerOrganizationId: partnerOrganizationId,
  });
  const accountTwo = await ensureOrg({
    product: "agency",
    tenantId: clientTwo,
    name: "Vessel Partner",
    email,
    ownerSubject,
    payerOrganizationId: partnerOrganizationId,
  });
  assert.equal(accountOne, accountTwo);
  const links = await pool.query<{ tenant_id: string }>(
    `SELECT tenant_id FROM billing.account_links
      WHERE billing_account_id=$1 AND product='agency' AND status='active'
      ORDER BY tenant_id`,
    [accountOne],
  );
  assert.deepEqual(links.rows.map((row) => row.tenant_id), [clientOne, clientTwo].sort());
  const counts = await pool.query<{ subscriptions: string; grants: string; wallets: string }>(
    `SELECT
       (SELECT COUNT(*)::text FROM billing.subscriptions WHERE billing_account_id=$1) AS subscriptions,
       (SELECT COUNT(*)::text FROM billing.credit_grants g
          JOIN billing.credit_accounts c ON c.id=g.account_id
         WHERE c.billing_account_id=$1 AND g.source='PROMOTION') AS grants,
       (SELECT COUNT(*)::text FROM billing.credit_accounts WHERE billing_account_id=$1) AS wallets`,
    [accountOne],
  );
  assert.deepEqual(counts.rows[0], { subscriptions: "1", grants: "1", wallets: "1" });
  const snap = await productRequest(
    "agency",
    "GET",
    `/internal/entitlements?product=agency&tenantId=${encodeURIComponent(clientTwo)}`,
  );
  assert.equal(snap.statusCode, 200, snap.body);
  const snapshot = parseBillingSnapshotToken(
    (snap.json() as { token: string }).token,
    SNAPSHOT_SECRET,
  );
  assert.equal(snapshot.accountId, accountOne);
});

test("legacy single-account Core links adopt the verified payer while ambiguous or duplicate links are reported", { skip }, async () => {
  const legacyOrg = `core_org_legacy_${randomUUID()}`;
  const email = `legacy-${randomUUID()}@kasitek.test`;
  const ownerSubject = `usr_legacy_${randomUUID()}`;
  const legacyAccount = await ensureOrg({
    product: "growth",
    tenantId: legacyOrg,
    name: "Legacy Org",
    email,
    ownerSubject,
  });
  const beforeRow = await pool.query<{ payer_organization_id: string | null }>(
    `SELECT payer_organization_id FROM billing.accounts WHERE id=$1`,
    [legacyAccount],
  );
  assert.equal(beforeRow.rows[0]!.payer_organization_id, null);
  const adopted = await ensureOrg({
    product: "spectra",
    tenantId: legacyOrg,
    name: "Legacy Org",
    email,
    ownerSubject,
    payerOrganizationId: legacyOrg,
  });
  assert.equal(adopted, legacyAccount);
  const afterRow = await pool.query<{ payer_organization_id: string | null }>(
    `SELECT payer_organization_id FROM billing.accounts WHERE id=$1`,
    [legacyAccount],
  );
  assert.equal(afterRow.rows[0]!.payer_organization_id, legacyOrg);

  // Two legacy accounts mapped to the same canonical tenant are ambiguous and
  // must not be merged automatically.
  const ambiguousTenant = `core_org_ambiguous_${randomUUID()}`;
  const ambiguousEmail = `ambiguous-${randomUUID()}@kasitek.test`;
  const ambiguousOwner = `usr_ambiguous_${randomUUID()}`;
  const ambiguousA = await ensureOrg({
    product: "growth",
    tenantId: ambiguousTenant,
    name: "Ambiguous A",
    email: ambiguousEmail,
    ownerSubject: ambiguousOwner,
  });
  const ambiguousB = await ensureOrg({
    product: "agents",
    tenantId: ambiguousTenant,
    name: "Ambiguous B",
    email: ambiguousEmail,
    ownerSubject: ambiguousOwner,
  });
  assert.notEqual(ambiguousA, ambiguousB);
  const conflict = await productRequest("spectra", "POST", "/internal/accounts/ensure", {
    tenantId: ambiguousTenant,
    name: "Ambiguous C",
    billingEmail: ambiguousEmail,
    ownerIssuer: "https://id.kasitek.test",
    ownerSubject: ambiguousOwner,
    payerOrganizationId: ambiguousTenant,
  });
  assert.equal(conflict.statusCode, 409, conflict.body);
  assert.match(conflict.body, /Multiple billing accounts|duplicate/i);

  // Database uniqueness rejects a second account for the same verified payer.
  await assert.rejects(
    pool.query(
      `INSERT INTO billing.accounts(
         id, name, billing_email, billing_email_normalized, payer_organization_id
       ) VALUES($1,'Duplicate Payer',$2,$3,$4)`,
      [
        `acct_dup_${randomUUID()}`,
        `dup-${randomUUID()}@kasitek.test`,
        `dup-${randomUUID()}@kasitek.test`,
        legacyOrg,
      ],
    ),
    (error: unknown) =>
      typeof error === "object" && error !== null && "code" in error && (error as { code: string }).code === "23505",
  );

  // Legacy shared account and single-mode duplicate link are reported without mutation.
  const sharedEmail = `shared-legacy-${randomUUID()}@kasitek.test`;
  const sharedOwner = `usr_shared_legacy_${randomUUID()}`;
  // Simulate an old pooled account created before verified organization ids.
  const pooledId = `acct_pooled_${randomUUID()}`;
  await pool.query(
    `INSERT INTO billing.accounts(
       id, name, billing_email, billing_email_normalized, owner_issuer, owner_subject
     ) VALUES($1,'Pooled Legacy',$2,$3,'https://id.kasitek.test',$4)`,
    [pooledId, sharedEmail, sharedEmail, sharedOwner],
  );
  const pooledTenantA = `gr_pool_${randomUUID()}`;
  const pooledTenantB = `ag_pool_${randomUUID()}`;
  await pool.query(
    `INSERT INTO billing.account_links(id, billing_account_id, product, tenant_id)
     VALUES($1,$2,'growth',$3),($4,$2,'agents',$5)`,
    [`lnk_${randomUUID()}`, pooledId, pooledTenantA, `lnk_${randomUUID()}`, pooledTenantB],
  );
  // Same single-mode product on two tenants in one account is also reported.
  const dupTenant = `gr_dup_${randomUUID()}`;
  await pool.query(
    `INSERT INTO billing.account_links(id, billing_account_id, product, tenant_id)
     VALUES($1,$2,'growth',$3)`,
    [`lnk_${randomUUID()}`, pooledId, dupTenant],
  );
  const conflicts = await detectPayerLinkConflicts(pool);
  assert.ok(
    conflicts.legacyUnmappedSharedAccounts.some((entry) => entry.accountId === pooledId),
  );
  assert.ok(
    conflicts.singleModeDuplicateLinks.some(
      (entry) => entry.accountId === pooledId && entry.product === "growth",
    ),
  );
  const report = await adminRequest("GET", "/admin/accounts/conflicts");
  assert.equal(report.statusCode, 200, report.body);
  assert.equal((report.json() as { ok: boolean }).ok, false);
  const pooledRow = await pool.query<{ payer_organization_id: string | null }>(
    `SELECT payer_organization_id FROM billing.accounts WHERE id=$1`,
    [pooledId],
  );
  assert.equal(pooledRow.rows[0]!.payer_organization_id, null);
});
