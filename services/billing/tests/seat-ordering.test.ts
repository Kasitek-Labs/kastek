import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import pg from "pg";
import type { FastifyInstance } from "fastify";
import { createAdminAuthority } from "@kasitek-labs/server-support/admin-authority";
import { BillingClient } from "@kasitek-labs/server-support/billing-client";
import { buildApi } from "../src/api.js";
import { loadConfig, type BillingConfig } from "../src/config.js";
import { createPool } from "../src/db.js";
import { migrate } from "../src/migrate-main.js";
import { seed } from "../src/seed-main.js";

const baseDatabaseUrl = process.env.BILLING_TEST_DATABASE_URL;
const skip = baseDatabaseUrl
  ? false
  : "Set BILLING_TEST_DATABASE_URL to a disposable seat_ordering_test database";

const INTERNAL_SECRET = "billing-seat-ordering-internal-secret-0000";
const SNAPSHOT_SECRET = "billing-seat-ordering-snapshot-secret-000000";
const ADMIN_SECRET = "billing-seat-ordering-admin-secret-0000000000";
const PAYSTACK_SECRET = "sk_test_billing_seat_ordering_fixture";

let admin: pg.Client;
let databaseName = "";
let pool: pg.Pool;
let app: FastifyInstance;
let config: BillingConfig;
let billingUrl = "";

function databaseUrlFor(base: string, name: string): string {
  const [withoutQuery, ...queryParts] = base.split("?");
  const replaced = withoutQuery!.replace(/\/[^/]*$/, `/${name}`);
  return queryParts.length > 0 ? `${replaced}?${queryParts.join("?")}` : replaced;
}

function adminHeaders(method: string, path: string, body = ""): Record<string, string> {
  return {
    "x-kasitek-admin-authority": createAdminAuthority({
      secret: ADMIN_SECRET,
      audience: "billing",
      method,
      path,
      body,
      actor: { id: "seat-ordering-test", role: "owner" },
    }),
    ...(body ? { "content-type": "application/json" } : {}),
  };
}

async function grantLimit(accountId: string, value: number): Promise<void> {
  const body = JSON.stringify({
    key: "platform.limit.seats",
    value,
    source: "MANUAL",
    reason: "seat ordering test override",
  });
  const path = `/admin/accounts/${accountId}/grants`;
  const result = await app.inject({
    method: "POST",
    url: path,
    headers: adminHeaders("POST", path, body),
    payload: body,
  });
  assert.equal(result.statusCode, 200, result.body);
}

function client(product: "growth" | "agency"): BillingClient {
  return new BillingClient({
    url: billingUrl,
    secret: INTERNAL_SECRET,
    snapshotSecret: SNAPSHOT_SECRET,
    product,
    timeoutMs: 10_000,
  });
}

type Versioned<T> = T & { revision?: number };

before(async () => {
  if (!baseDatabaseUrl) return;
  admin = new pg.Client({ connectionString: baseDatabaseUrl });
  await admin.connect();
  databaseName = `seat_ordering_run_${randomBytes(5).toString("hex")}`;
  await admin.query(`CREATE DATABASE "${databaseName}"`);
  const databaseUrl = databaseUrlFor(baseDatabaseUrl, databaseName);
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
    PAYSTACK_TEST_SECRET_KEY: PAYSTACK_SECRET,
    BILLING_FREE_PLAN_KEY: "kasitek-free",
    BILLING_TAX_RATE_BPS: "0",
  });
  app = await buildApi(pool, config);
  await app.ready();
  await app.listen({ host: "127.0.0.1", port: 0 });
  const address = app.server.address();
  if (!address || typeof address === "string")
    throw new Error("Billing seat ordering test server failed to listen");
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

async function accountForTest(limit = 1): Promise<{
  accountId: string;
  tenantId: string;
  growth: BillingClient;
}> {
  const suffix = randomUUID();
  const tenantId = `ordering_${suffix}`;
  const growth = client("growth");
  const account = await growth.ensureAccount({
    tenantId,
    name: "Seat Ordering Org",
    billingEmail: `ordering-${suffix}@kasitek.test`,
    ownerIssuer: "https://id.kasitek.test",
    ownerSubject: `usr_ordering_${suffix}`,
    payerOrganizationId: tenantId,
  });
  await grantLimit(account.accountId, limit);
  return { accountId: account.accountId, tenantId, growth };
}

test(
  "stale admit and release revisions cannot override the latest desired state",
  { skip },
  async () => {
    const { tenantId, growth } = await accountForTest(1);
    const ref = `growth:member:${tenantId}:member-1`;
    const identity = {
      issuer: "https://id.kasitek.test",
      subject: `sub-${tenantId}`,
      email: `member-${tenantId}@kasitek.test`,
    };

    const admitted = await growth.admitSeat(
      {
        tenantId,
        membershipRef: ref,
        identity,
        status: "active",
        role: "MEMBER",
        revision: 1,
      } as Versioned<Parameters<BillingClient["admitSeat"]>[0]> as never,
    );
    assert.equal(admitted.admitted, true);

    const released = await growth.releaseSeat(
      {
        tenantId,
        membershipRef: ref,
        reason: "member_removed",
        revision: 2,
      } as Versioned<Parameters<BillingClient["releaseSeat"]>[0]> as never,
    );
    assert.equal(released.released, true);
    assert.equal(released.seatReleased, true);

    // An old admit request can arrive after the newer release (for example
    // after an HTTP timeout). It must not resurrect the released seat.
    const lateAdmit = await growth.admitSeat(
      {
        tenantId,
        membershipRef: ref,
        identity,
        status: "active",
        role: "MEMBER",
        revision: 1,
      } as Versioned<Parameters<BillingClient["admitSeat"]>[0]> as never,
    );
    assert.equal((lateAdmit as { stale?: boolean }).stale, true);
    assert.equal(lateAdmit.admitted, false);
    const afterLateAdmit = await growth.seats(tenantId);
    assert.equal(afterLateAdmit.used, "0");
    assert.equal(afterLateAdmit.memberships.length, 0);

    const readmitted = await growth.admitSeat(
      {
        tenantId,
        membershipRef: ref,
        identity,
        status: "active",
        role: "MEMBER",
        revision: 3,
      } as Versioned<Parameters<BillingClient["admitSeat"]>[0]> as never,
    );
    assert.equal(readmitted.admitted, true);
    assert.equal(readmitted.used, "1");

    // An old release must not remove a newer active admission.
    const lateRelease = await growth.releaseSeat(
      {
        tenantId,
        membershipRef: ref,
        reason: "member_removed",
        revision: 2,
      } as Versioned<Parameters<BillingClient["releaseSeat"]>[0]> as never,
    );
    assert.equal((lateRelease as { stale?: boolean }).stale, true);
    assert.equal(lateRelease.released, false);
    const finalSummary = await growth.seats(tenantId);
    assert.equal(finalSummary.used, "1");
    assert.equal(finalSummary.memberships.length, 1);
    assert.equal(finalSummary.memberships[0]?.status, "active");

    // A release for a never-admitted reference still records a tombstone that
    // rejects an older delayed admission.
    const otherRef = `growth:member:${tenantId}:member-2`;
    const tombstone = await growth.releaseSeat(
      {
        tenantId,
        membershipRef: otherRef,
        reason: "member_removed",
        revision: 2,
      } as Versioned<Parameters<BillingClient["releaseSeat"]>[0]> as never,
    );
    assert.equal(tombstone.released, false);
    const delayedOther = await growth.admitSeat(
      {
        tenantId,
        membershipRef: otherRef,
        identity: {
          issuer: "https://id.kasitek.test",
          subject: `sub-other-${tenantId}`,
          email: `other-${tenantId}@kasitek.test`,
        },
        status: "active",
        role: "MEMBER",
        revision: 1,
      } as Versioned<Parameters<BillingClient["admitSeat"]>[0]> as never,
    );
    assert.equal((delayedOther as { stale?: boolean }).stale, true);
    assert.equal(delayedOther.admitted, false);
    const summaryAfterTombstone = await growth.seats(tenantId);
    assert.equal(summaryAfterTombstone.used, "1");
    assert.equal(summaryAfterTombstone.memberships.length, 1);
  },
);
