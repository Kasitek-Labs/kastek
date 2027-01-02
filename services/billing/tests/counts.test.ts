import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import pg from "pg";
import type { FastifyInstance } from "fastify";
import { createAdminAuthority } from "@kasitek-labs/server-support/admin-authority";
import {
  BillingClient,
  BillingRequestError,
} from "@kasitek-labs/server-support/billing-client";
import { buildApi } from "../src/api.js";
import { loadConfig, type BillingConfig } from "../src/config.js";
import { createPool } from "../src/db.js";
import { migrate } from "../src/migrate-main.js";
import { seed } from "../src/seed-main.js";

const baseDatabaseUrl = process.env.BILLING_TEST_DATABASE_URL;
const skip = baseDatabaseUrl
  ? false
  : "Set BILLING_TEST_DATABASE_URL to the disposable atomic_counts_test database";

const INTERNAL_SECRET = "billing-counts-internal-secret-000000000000";
const SNAPSHOT_SECRET = "billing-counts-snapshot-secret-0000000000000";
const ADMIN_SECRET = "billing-counts-admin-secret-00000000000000000";

let admin: pg.Client;
let databaseName = "";
let databaseUrl = "";
let pool: pg.Pool;
let app: FastifyInstance;
let config: BillingConfig;
let billingUrl = "";

function databaseUrlFor(base: string, name: string): string {
  const [withoutQuery, ...queryParts] = base.split("?");
  const replaced = withoutQuery!.replace(/\/[^/]*$/, `/${name}`);
  return queryParts.length > 0 ? `${replaced}?${queryParts.join("?")}` : replaced;
}

function adminHeaders(
  method: string,
  path: string,
  body = "",
): Record<string, string> {
  return {
    "x-kasitek-admin-authority": createAdminAuthority({
      secret: ADMIN_SECRET,
      audience: "billing",
      method,
      path,
      body,
      actor: { id: "counts-admin-test", role: "owner" },
    }),
    ...(body ? { "content-type": "application/json" } : {}),
  };
}

async function adminRequest(
  method: "GET" | "POST" | "PUT" | "DELETE",
  url: string,
  payload?: unknown,
) {
  const raw = payload === undefined ? "" : JSON.stringify(payload);
  return app.inject({
    method,
    url,
    headers: adminHeaders(method, url, raw),
    payload: raw || undefined,
  });
}

function client(product: "growth" | "agents" = "growth"): BillingClient {
  return new BillingClient({
    url: billingUrl,
    secret: INTERNAL_SECRET,
    snapshotSecret: SNAPSHOT_SECRET,
    product,
    timeoutMs: 10_000,
  });
}

async function account(
  product: "growth" | "agents",
  tenantId: string,
): Promise<string> {
  const result = await client(product).ensureAccount({
    tenantId,
    name: `Counts ${tenantId}`,
    billingEmail: `${tenantId}@kasitek.test`,
    ownerIssuer: "https://id.kasitek.test",
    ownerSubject: `usr_${tenantId}`,
    payerOrganizationId: tenantId,
  });
  return result.accountId;
}

async function grantLimit(
  accountId: string,
  key: string,
  value: number | string | null,
): Promise<void> {
  const result = await adminRequest("POST", `/admin/accounts/${accountId}/grants`, {
    key,
    value,
    source: "MANUAL",
    reason: "count admission test limit",
  });
  assert.equal(result.statusCode, 200, result.body);
}

before(async () => {
  if (!baseDatabaseUrl) return;
  admin = new pg.Client({ connectionString: baseDatabaseUrl });
  await admin.connect();
  databaseName = `atomic_counts_run_${randomBytes(5).toString("hex")}`;
  await admin.query(`CREATE DATABASE "${databaseName}"`);
  databaseUrl = databaseUrlFor(baseDatabaseUrl, databaseName);
  await migrate(databaseUrl);
  await seed(databaseUrl);
  pool = createPool(databaseUrl);
  config = loadConfig({
    BILLING_DATABASE_URL: databaseUrl,
    BILLING_INTERNAL_SECRET: INTERNAL_SECRET,
    BILLING_SNAPSHOT_SECRET: SNAPSHOT_SECRET,
    KASITEK_ADMIN_SERVICE_SECRET: ADMIN_SECRET,
    BILLING_RETURN_ORIGINS: "https://app.kasitek.test",
    PAYSTACK_MODE: "test",
    BILLING_FREE_PLAN_KEY: "kasitek-free",
    BILLING_TAX_RATE_BPS: "0",
  });
  app = await buildApi(pool, config);
  await app.ready();
  await app.listen({ host: "127.0.0.1", port: 0 });
  const address = app.server.address();
  if (!address || typeof address === "string")
    throw new Error("Billing count test server failed to listen");
  billingUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await app?.close();
  await pool?.end();
  if (admin && databaseName) {
    await admin.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
    await admin.end();
  }
});

test(
  "two simultaneous BillingClient admissions for the last slot admit exactly one provider operation",
  { skip },
  async () => {
    const tenantId = `growth_last_${randomUUID()}`;
    const accountId = await account("growth", tenantId);
    await grantLimit(accountId, "limit.social_publishes", 1);
    const first = client();
    const second = client();
    const [a, b] = await Promise.all([
      first.reserveCount({
        tenantId,
        meterKey: "social_publishes",
        quantity: "1",
        workspaceId: tenantId,
        reference: "job-a",
        idempotencyKey: `last-a-${tenantId}`,
      }),
      second.reserveCount({
        tenantId,
        meterKey: "social_publishes",
        quantity: "1",
        workspaceId: tenantId,
        reference: "job-b",
        idempotencyKey: `last-b-${tenantId}`,
      }),
    ]);
    const admitted = [a, b].filter((result) => result.admitted);
    const denied = [a, b].filter((result) => !result.admitted);
    assert.equal(admitted.length, 1, JSON.stringify([a, b]));
    assert.equal(denied.length, 1);
    assert.equal(admitted[0]!.status, "pending");
    assert.equal(admitted[0]!.limit, "1");
    assert.equal(admitted[0]!.remaining, "0");
    assert.equal(denied[0]!.reservationId, null);
    assert.equal(denied[0]!.rejectionReason, "limit_exceeded");
    assert.equal(denied[0]!.remaining, "0");

    const winnerKey = admitted[0]!.reservationId === a.reservationId
      ? `last-a-${tenantId}`
      : `last-b-${tenantId}`;
    const usage = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM billing.usage_events WHERE tenant_id=$1`,
      [tenantId],
    );
    assert.equal(usage.rows[0]!.count, "0");
    const pending = await pool.query<{ status: string; count: string }>(
      `SELECT status, COUNT(*)::text AS count FROM billing.count_reservations
        WHERE tenant_id=$1 GROUP BY status`,
      [tenantId],
    );
    assert.deepEqual(pending.rows, [{ status: "pending", count: "1" }]);

    const committed = await first.commitCount({
      tenantId,
      meterKey: "social_publishes",
      quantity: "1",
      workspaceId: tenantId,
      idempotencyKey: winnerKey,
    });
    assert.equal(committed.committed, true);
    assert.equal(committed.replayed, false);
    assert.equal(committed.status, "committed");
    assert.equal(committed.used, "1");
    assert.equal(committed.pending, "0");
    assert.equal(committed.remaining, "0");
    assert.ok(committed.usageEventId);

    const replay = await second.commitCount({
      tenantId,
      idempotencyKey: winnerKey,
    });
    assert.equal(replay.replayed, true);
    assert.equal(replay.usageEventId, committed.usageEventId);
    assert.equal(replay.used, "1");
    const events = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM billing.usage_events WHERE tenant_id=$1`,
      [tenantId],
    );
    assert.equal(events.rows[0]!.count, "1");
  },
);

test(
  "duplicate reserve/commit/release, declined operations and 0/null limits keep exact semantics",
  { skip },
  async () => {
    const tenantId = `growth_release_${randomUUID()}`;
    const accountId = await account("growth", tenantId);
    await grantLimit(accountId, "limit.social_publishes", 2);
    const billing = client();

    const r1 = await billing.reserveCount({
      tenantId,
      meterKey: "social_publishes",
      quantity: "1",
      workspaceId: tenantId,
      idempotencyKey: `r1-${tenantId}`,
    });
    assert.equal(r1.admitted, true);
    assert.equal(r1.pending, "1");
    assert.equal(r1.remaining, "1");
    const r1Replay = await billing.reserveCount({
      tenantId,
      meterKey: "social_publishes",
      quantity: "1",
      workspaceId: tenantId,
      idempotencyKey: `r1-${tenantId}`,
    });
    assert.equal(r1Replay.replayed, true);
    assert.equal(r1Replay.reservationId, r1.reservationId);
    await assert.rejects(
      () =>
        billing.reserveCount({
          tenantId,
          meterKey: "social_publishes",
          quantity: "2",
          workspaceId: tenantId,
          idempotencyKey: `r1-${tenantId}`,
        }),
      (error: unknown) =>
        error instanceof BillingRequestError && error.status === 409,
    );

    const r2 = await billing.reserveCount({
      tenantId,
      meterKey: "social_publishes",
      quantity: "1",
      workspaceId: tenantId,
      idempotencyKey: `r2-${tenantId}`,
    });
    assert.equal(r2.admitted, true);
    assert.equal(r2.remaining, "0");
    const denied = await billing.reserveCount({
      tenantId,
      meterKey: "social_publishes",
      quantity: "1",
      workspaceId: tenantId,
      idempotencyKey: `r3-${tenantId}`,
    });
    assert.equal(denied.admitted, false);
    assert.equal(denied.rejectionReason, "limit_exceeded");
    const deniedRows = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM billing.count_reservations
        WHERE idempotency_key=$1`,
      [`r3-${tenantId}`],
    );
    assert.equal(deniedRows.rows[0]!.count, "0");

    const released = await billing.releaseCount({
      tenantId,
      meterKey: "social_publishes",
      workspaceId: tenantId,
      idempotencyKey: `r2-${tenantId}`,
      reason: "provider_rejected",
    });
    assert.equal(released.released, true);
    assert.equal(released.replayed, false);
    assert.equal(released.status, "released");
    const releasedAgain = await billing.releaseCount({
      tenantId,
      idempotencyKey: `r2-${tenantId}`,
    });
    assert.equal(releasedAgain.replayed, true);
    assert.equal(releasedAgain.status, "released");
    await assert.rejects(
      () =>
        billing.commitCount({
          tenantId,
          idempotencyKey: `r2-${tenantId}`,
        }),
      (error: unknown) =>
        error instanceof BillingRequestError && error.status === 409,
    );

    const r4 = await billing.reserveCount({
      tenantId,
      meterKey: "social_publishes",
      quantity: "1",
      workspaceId: tenantId,
      idempotencyKey: `r4-${tenantId}`,
    });
    assert.equal(r4.admitted, true, "released slot is reusable");
    const committed = await billing.commitCount({
      tenantId,
      meterKey: "social_publishes",
      quantity: "1",
      workspaceId: tenantId,
      idempotencyKey: `r4-${tenantId}`,
    });
    assert.equal(committed.replayed, false);
    await assert.rejects(
      () =>
        billing.releaseCount({
          tenantId,
          idempotencyKey: `r4-${tenantId}`,
        }),
      (error: unknown) =>
        error instanceof BillingRequestError && error.status === 409,
    );
    const events = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM billing.usage_events WHERE tenant_id=$1`,
      [tenantId],
    );
    assert.equal(events.rows[0]!.count, "1", "only confirmed success records usage");
    const declinedEvents = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM billing.usage_events
        WHERE idempotency_key=$1`,
      [`r3-${tenantId}`],
    );
    assert.equal(declinedEvents.rows[0]!.count, "0");

    const zeroTenant = `growth_zero_${randomUUID()}`;
    const zeroAccount = await account("growth", zeroTenant);
    await grantLimit(zeroAccount, "limit.campaign_recipients", 0);
    const zero = await client().reserveCount({
      tenantId: zeroTenant,
      meterKey: "campaign_recipients",
      quantity: "1",
      workspaceId: zeroTenant,
      idempotencyKey: `zero-${zeroTenant}`,
    });
    assert.equal(zero.admitted, false);
    assert.equal(zero.limit, "0");
    assert.equal(zero.rejectionReason, "limit_exceeded");

    const unlimitedTenant = `growth_unlimited_${randomUUID()}`;
    const unlimitedAccount = await account("growth", unlimitedTenant);
    await grantLimit(unlimitedAccount, "limit.social_publishes", null);
    const unlimited = await client().reserveCount({
      tenantId: unlimitedTenant,
      meterKey: "social_publishes",
      quantity: "5",
      workspaceId: unlimitedTenant,
      idempotencyKey: `unlimited-${unlimitedTenant}`,
    });
    assert.equal(unlimited.admitted, true);
    assert.equal(unlimited.limit, null);
    assert.equal(unlimited.remaining, null);
    const unlimitedCommit = await client().commitCount({
      tenantId: unlimitedTenant,
      idempotencyKey: `unlimited-${unlimitedTenant}`,
    });
    assert.equal(unlimitedCommit.used, "5");
  },
);

test(
  "fresh month, delayed confirmation and reset policy keep holds in their admission period",
  { skip },
  async () => {
    const tenantId = `growth_month_${randomUUID()}`;
    const accountId = await account("growth", tenantId);
    await grantLimit(accountId, "limit.social_publishes", 1);
    const billing = client();

    // Usage from a previous UTC month does not consume the fresh month's quota.
    await billing.usage({
      tenantId,
      meterKey: "social_publishes",
      quantity: "1",
      occurredAt: new Date(
        Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 1, 15),
      ).toISOString(),
      sourceType: "test_previous_month",
      sourceId: "previous",
      idempotencyKey: `previous-month-${tenantId}`,
    });
    const fresh = await billing.reserveCount({
      tenantId,
      meterKey: "social_publishes",
      quantity: "1",
      workspaceId: tenantId,
      idempotencyKey: `fresh-${tenantId}`,
    });
    assert.equal(fresh.admitted, true, "previous month usage is outside the reset window");
    await billing.releaseCount({
      tenantId,
      idempotencyKey: `fresh-${tenantId}`,
    });

    // Hold an admission, roll its period back to last month, then admit in the
    // new month. The old pending hold must not block the new month, and its
    // delayed confirmation must record usage in the old period.
    const delayed = await billing.reserveCount({
      tenantId,
      meterKey: "social_publishes",
      quantity: "1",
      workspaceId: tenantId,
      idempotencyKey: `delayed-${tenantId}`,
    });
    assert.equal(delayed.admitted, true);
    await pool.query(
      `UPDATE billing.count_reservations
          SET period_start = date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' - interval '1 month',
              period_end = date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
        WHERE idempotency_key=$1`,
      [`delayed-${tenantId}`],
    );
    const current = await billing.reserveCount({
      tenantId,
      meterKey: "social_publishes",
      quantity: "1",
      workspaceId: tenantId,
      idempotencyKey: `current-${tenantId}`,
    });
    assert.equal(current.admitted, true, "old-period pending hold does not block fresh month");
    const delayedCommit = await billing.commitCount({
      tenantId,
      idempotencyKey: `delayed-${tenantId}`,
    });
    assert.equal(delayedCommit.replayed, false);
    const currentCommit = await billing.commitCount({
      tenantId,
      idempotencyKey: `current-${tenantId}`,
    });
    assert.equal(currentCommit.used, "1", "delayed old-period confirmation stays out of current month");
    const oldUsage = await pool.query<{ occurred_at: Date }>(
      `SELECT occurred_at FROM billing.usage_events WHERE id=$1`,
      [delayedCommit.usageEventId],
    );
    assert.ok(
      oldUsage.rows[0]!.occurred_at.getTime() <
        Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1),
    );
  },
);

test(
  "current Billing authority and published web_search mapping drive admission instead of cached snapshots",
  { skip },
  async () => {
    const tenantId = `agents_search_${randomUUID()}`;
    const accountId = await account("agents", tenantId);
    await grantLimit(accountId, "limit.web_search_monthly", 1);
    const billing = client("agents");
    const snapshot = await billing.snapshot(tenantId);
    assert.equal(snapshot.limits["limit.web_search_monthly"], 1);

    const first = await billing.reserveCount({
      tenantId,
      meterKey: "web_search",
      quantity: "1",
      workspaceId: tenantId,
      idempotencyKey: `search-a-${tenantId}`,
    });
    assert.equal(first.admitted, true);
    const second = await billing.reserveCount({
      tenantId,
      meterKey: "web_search",
      quantity: "1",
      workspaceId: tenantId,
      idempotencyKey: `search-b-${tenantId}`,
    });
    assert.equal(second.admitted, false);
    assert.equal(second.rejectionReason, "limit_exceeded");

    // Raising the limit in Billing makes the next admission succeed even
    // though the product still holds the older cached signed snapshot.
    await grantLimit(accountId, "limit.web_search_monthly", 2);
    const third = await billing.reserveCount({
      tenantId,
      meterKey: "web_search",
      quantity: "1",
      workspaceId: tenantId,
      idempotencyKey: `search-c-${tenantId}`,
    });
    assert.equal(third.admitted, true, "cached snapshot does not gate atomic admission");
    await billing.commitCount({
      tenantId,
      idempotencyKey: `search-c-${tenantId}`,
    });
    const events = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM billing.usage_events
        WHERE tenant_id=$1 AND meter_key='web_search'`,
      [tenantId],
    );
    assert.equal(events.rows[0]!.count, "1");
  },
);
