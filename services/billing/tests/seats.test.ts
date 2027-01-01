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
  : "Set BILLING_TEST_DATABASE_URL to the disposable subscription_seats_test database";

const INTERNAL_SECRET = "billing-seats-internal-secret-000000000000";
const SNAPSHOT_SECRET = "billing-seats-snapshot-secret-0000000000000";
const ADMIN_SECRET = "billing-seats-admin-secret-00000000000000000";
const PAYSTACK_SECRET = "sk_test_billing_seats_fixture";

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
      actor: { id: "seats-admin-test", role: "owner" },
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

function client(product: "growth" | "agency"): BillingClient {
  return new BillingClient({
    url: billingUrl,
    secret: INTERNAL_SECRET,
    snapshotSecret: SNAPSHOT_SECRET,
    product,
    timeoutMs: 10_000,
  });
}

async function sharedAccount(input: {
  payerOrganizationId: string;
  growthTenant: string;
  agencyTenant: string;
  email: string;
  ownerSubject: string;
}): Promise<string> {
  const growth = await client("growth").ensureAccount({
    tenantId: input.growthTenant,
    name: "Seat Test Org",
    billingEmail: input.email,
    ownerIssuer: "https://id.kasitek.test",
    ownerSubject: input.ownerSubject,
    payerOrganizationId: input.payerOrganizationId,
  });
  const agency = await client("agency").ensureAccount({
    tenantId: input.agencyTenant,
    name: "Seat Test Org",
    billingEmail: input.email,
    ownerIssuer: "https://id.kasitek.test",
    ownerSubject: input.ownerSubject,
    payerOrganizationId: input.payerOrganizationId,
  });
  assert.equal(agency.accountId, growth.accountId);
  return growth.accountId;
}

async function grantLimit(accountId: string, value: number | string): Promise<void> {
  const result = await adminRequest("POST", `/admin/accounts/${accountId}/grants`, {
    key: "platform.limit.seats",
    value,
    source: "MANUAL",
    reason: "seat admission test override",
  });
  assert.equal(result.statusCode, 200, result.body);
}

async function publishStarterPlan(): Promise<void> {
  const detail = await adminRequest("GET", "/admin/plans/kasitek-starter");
  assert.equal(detail.statusCode, 200, detail.body);
  const versionId = (
    detail.json() as { versions: Array<{ versionId: string }> }
  ).versions[0]!.versionId;
  const updated = await adminRequest("PUT", `/admin/plan-versions/${versionId}`, {
    paystackPlanCode: "PLN_KASITEK_STARTER",
  });
  assert.equal(updated.statusCode, 200, updated.body);
  const published = await adminRequest(
    "POST",
    `/admin/plan-versions/${versionId}/publish`,
    {},
  );
  assert.equal(published.statusCode, 200, published.body);
}

before(async () => {
  if (!baseDatabaseUrl) return;
  admin = new pg.Client({ connectionString: baseDatabaseUrl });
  await admin.connect();
  databaseName = `atomic_seats_run_${randomBytes(5).toString("hex")}`;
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
    throw new Error("Billing seat test server failed to listen");
  billingUrl = `http://127.0.0.1:${address.port}`;
  await publishStarterPlan();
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
  "the same verified member on Growth and Vessel consumes one shared seat and only the final removal releases it",
  { skip },
  async () => {
    const suffix = randomUUID();
    const growthTenant = `gr_seat_${suffix}`;
    const agencyTenant = `ag_seat_${suffix}`;
    const email = `shared-member-${suffix}@kasitek.test`;
    const ownerSubject = `usr_shared_${suffix}`;
    await sharedAccount({
      payerOrganizationId: `core_org_${suffix}`,
      growthTenant,
      agencyTenant,
      email: `billing-${suffix}@kasitek.test`,
      ownerSubject,
    });
    // Free plan has one seat; proving dedupe without raising the cap.
    const growth = client("growth");
    const agency = client("agency");
    const first = await growth.admitSeat({
      tenantId: growthTenant,
      membershipRef: `growth:member:${growthTenant}:owner`,
      identity: {
        issuer: "https://id.kasitek.test",
        subject: ownerSubject,
        email,
      },
      status: "active",
      role: "OWNER",
    });
    assert.equal(first.admitted, true);
    assert.equal(first.used, "1");
    assert.equal(first.remaining, "0");

    const second = await agency.admitSeat({
      tenantId: agencyTenant,
      membershipRef: `agency:staff:${agencyTenant}:owner`,
      identity: { email: email.toUpperCase() },
      status: "active",
      role: "owner",
    });
    assert.equal(second.admitted, true);
    assert.equal(second.seatId, first.seatId);
    assert.equal(second.used, "1");
    assert.equal(second.remaining, "0");

    const summary = await growth.seats(growthTenant);
    assert.equal(summary.used, "1");
    assert.equal(summary.limit, "1");
    assert.equal(summary.memberships.length, 1);

    const releaseGrowth = await growth.releaseSeat({
      tenantId: growthTenant,
      membershipRef: `growth:member:${growthTenant}:owner`,
      reason: "member_removed",
    });
    assert.equal(releaseGrowth.released, true);
    assert.equal(releaseGrowth.seatReleased, false);
    assert.equal(releaseGrowth.used, "1");

    const agencySummary = await agency.seats(agencyTenant);
    assert.equal(agencySummary.used, "1");
    assert.equal(agencySummary.memberships[0]?.membershipRef, `agency:staff:${agencyTenant}:owner`);

    const releaseAgency = await agency.releaseSeat({
      tenantId: agencyTenant,
      membershipRef: `agency:staff:${agencyTenant}:owner`,
      reason: "staff_removed",
    });
    assert.equal(releaseAgency.seatReleased, true);
    assert.equal(releaseAgency.used, "0");
    assert.equal(releaseAgency.remaining, "1");

    // The released identity can be re-admitted when a slot is available.
    const reactivated = await agency.admitSeat({
      tenantId: agencyTenant,
      membershipRef: `agency:staff:${agencyTenant}:owner`,
      identity: { email },
      status: "active",
      role: "owner",
    });
    assert.equal(reactivated.admitted, true);
    assert.equal(reactivated.used, "1");
  },
);

test(
  "simultaneous last-seat admissions from Growth and Vessel admit exactly one member",
  { skip },
  async () => {
    const suffix = randomUUID();
    const growthTenant = `gr_race_${suffix}`;
    const agencyTenant = `ag_race_${suffix}`;
    const accountId = await sharedAccount({
      payerOrganizationId: `core_org_${suffix}`,
      growthTenant,
      agencyTenant,
      email: `billing-${suffix}@kasitek.test`,
      ownerSubject: `usr_billing_${suffix}`,
    });
    assert.ok(accountId);
    const growth = client("growth");
    const agency = client("agency");
    const [a, b] = await Promise.all([
      growth.admitSeat({
        tenantId: growthTenant,
        membershipRef: `growth:member:${growthTenant}:race-a`,
        identity: {
          issuer: "https://id.kasitek.test",
          subject: `usr_a_${suffix}`,
          email: `a-${suffix}@kasitek.test`,
        },
        status: "active",
      }),
      agency.admitSeat({
        tenantId: agencyTenant,
        membershipRef: `agency:staff:${agencyTenant}:race-b`,
        identity: {
          issuer: "https://id.kasitek.test",
          subject: `usr_b_${suffix}`,
          email: `b-${suffix}@kasitek.test`,
        },
        status: "active",
      }),
    ]);
    const admitted = [a, b].filter((result) => result.admitted);
    const denied = [a, b].filter((result) => !result.admitted);
    assert.equal(admitted.length, 1, JSON.stringify([a, b]));
    assert.equal(denied.length, 1);
    assert.equal(admitted[0]!.used, "1");
    assert.equal(admitted[0]!.remaining, "0");
    assert.equal(denied[0]!.rejectionReason, "limit_exceeded");
    assert.equal(denied[0]!.used, "1");

    const winnerIsGrowth = a.admitted;
    if (winnerIsGrowth) {
      await growth.releaseSeat({
        tenantId: growthTenant,
        membershipRef: `growth:member:${growthTenant}:race-a`,
        reason: "race_cleanup",
      });
      const retried = await agency.admitSeat({
        tenantId: agencyTenant,
        membershipRef: `agency:staff:${agencyTenant}:race-b`,
        identity: {
          issuer: "https://id.kasitek.test",
          subject: `usr_b_${suffix}`,
          email: `b-${suffix}@kasitek.test`,
        },
        status: "active",
      });
      assert.equal(retried.admitted, true);
      assert.equal(retried.used, "1");
    } else {
      await agency.releaseSeat({
        tenantId: agencyTenant,
        membershipRef: `agency:staff:${agencyTenant}:race-b`,
        reason: "race_cleanup",
      });
      const retried = await growth.admitSeat({
        tenantId: growthTenant,
        membershipRef: `growth:member:${growthTenant}:race-a`,
        identity: {
          issuer: "https://id.kasitek.test",
          subject: `usr_a_${suffix}`,
          email: `a-${suffix}@kasitek.test`,
        },
        status: "active",
      });
      assert.equal(retried.admitted, true);
      assert.equal(retried.used, "1");
    }
  },
);

test(
  "pending invitations reserve a seat, acceptance cannot increase the count, and release frees the final slot",
  { skip },
  async () => {
    const suffix = randomUUID();
    const growthTenant = `gr_invite_${suffix}`;
    const agencyTenant = `ag_invite_${suffix}`;
    const email = `invitee-${suffix}@kasitek.test`;
    await sharedAccount({
      payerOrganizationId: `core_org_${suffix}`,
      growthTenant,
      agencyTenant,
      email: `billing-${suffix}@kasitek.test`,
      ownerSubject: `usr_billing_${suffix}`,
    });
    const growth = client("growth");
    const pending = await growth.admitSeat({
      tenantId: growthTenant,
      membershipRef: `growth:invitation:invite-${suffix}`,
      identity: { email },
      status: "pending",
      role: "MEMBER",
    });
    assert.equal(pending.admitted, true);
    assert.equal(pending.used, "1");
    assert.equal(pending.remaining, "0");

    // At the one-seat cap, accepting the already-reserved invitation upgrades
    // the pending holder instead of adding a second seat.
    const accepted = await growth.admitSeat({
      tenantId: growthTenant,
      membershipRef: `growth:member:${growthTenant}:invitee`,
      identity: {
        issuer: "https://id.kasitek.test",
        subject: `usr_invitee_${suffix}`,
        email,
      },
      status: "active",
      role: "MEMBER",
    });
    assert.equal(accepted.admitted, true);
    assert.equal(accepted.seatId, pending.seatId);
    assert.equal(accepted.used, "1");
    assert.equal(accepted.remaining, "0");

    const releasedPending = await growth.releaseSeat({
      tenantId: growthTenant,
      membershipRef: `growth:invitation:invite-${suffix}`,
      reason: "invitation_accepted",
    });
    assert.equal(releasedPending.seatReleased, false);
    assert.equal(releasedPending.used, "1");

    const denied = await growth.admitSeat({
      tenantId: growthTenant,
      membershipRef: `growth:member:${growthTenant}:other`,
      identity: { email: `other-${suffix}@kasitek.test` },
      status: "active",
    });
    assert.equal(denied.admitted, false);
    assert.equal(denied.rejectionReason, "limit_exceeded");

    const releasedFinal = await growth.releaseSeat({
      tenantId: growthTenant,
      membershipRef: `growth:member:${growthTenant}:invitee`,
      reason: "member_removed",
    });
    assert.equal(releasedFinal.seatReleased, true);
    assert.equal(releasedFinal.used, "0");

    const admittedAfterRelease = await growth.admitSeat({
      tenantId: growthTenant,
      membershipRef: `growth:member:${growthTenant}:other`,
      identity: { email: `other-${suffix}@kasitek.test` },
      status: "active",
    });
    assert.equal(admittedAfterRelease.admitted, true);
    assert.equal(admittedAfterRelease.used, "1");
  },
);

test(
  "grace retains the paid seat cap and a downgrade keeps existing members without deleting them",
  { skip },
  async () => {
    const suffix = randomUUID();
    const growthTenant = `gr_grace_${suffix}`;
    const agencyTenant = `ag_grace_${suffix}`;
    const accountId = await sharedAccount({
      payerOrganizationId: `core_org_${suffix}`,
      growthTenant,
      agencyTenant,
      email: `billing-${suffix}@kasitek.test`,
      ownerSubject: `usr_billing_${suffix}`,
    });
    const assigned = await adminRequest(
      "POST",
      `/admin/accounts/${accountId}/subscriptions/assign`,
      { planKey: "kasitek-starter", status: "active", reason: "seat grace test" },
    );
    assert.equal(assigned.statusCode, 200, assigned.body);
    // Simulate the billing worker marking a failed payment into seven-day grace.
    await pool.query(
      `UPDATE billing.subscriptions
          SET status='grace', grace_ends_at=now()+interval '7 days', updated_at=now()
        WHERE billing_account_id=$1 AND product_key='kasitek'
          AND status IN ('active','trialing')`,
      [accountId],
    );
    const growth = client("growth");
    const agency = client("agency");
    for (let index = 0; index < 3; index++) {
      const result =
        index % 2 === 0
          ? await growth.admitSeat({
              tenantId: growthTenant,
              membershipRef: `growth:member:${growthTenant}:${index}`,
              identity: {
                issuer: "https://id.kasitek.test",
                subject: `usr_grace_${suffix}_${index}`,
                email: `grace-${suffix}-${index}@kasitek.test`,
              },
              status: "active",
            })
          : await agency.admitSeat({
              tenantId: agencyTenant,
              membershipRef: `agency:staff:${agencyTenant}:${index}`,
              identity: {
                issuer: "https://id.kasitek.test",
                subject: `usr_grace_${suffix}_${index}`,
                email: `grace-${suffix}-${index}@kasitek.test`,
              },
              status: "active",
            });
      assert.equal(result.admitted, true, JSON.stringify(result));
      assert.equal(result.limit, "3");
      assert.equal(result.used, String(index + 1));
    }
    const fourth = await growth.admitSeat({
      tenantId: growthTenant,
      membershipRef: `growth:member:${growthTenant}:fourth`,
      identity: {
        issuer: "https://id.kasitek.test",
        subject: `usr_grace_${suffix}_fourth`,
        email: `grace-${suffix}-fourth@kasitek.test`,
      },
      status: "active",
    });
    assert.equal(fourth.admitted, false);
    assert.equal(fourth.rejectionReason, "limit_exceeded");
    assert.equal(fourth.limit, "3");

    // Downgrade to Free (one seat): existing members are preserved, no user is
    // deleted, and new admissions stay denied until usage is under the new cap.
    const downgraded = await adminRequest(
      "POST",
      `/admin/accounts/${accountId}/subscriptions/assign`,
      { planKey: "kasitek-free", status: "active", reason: "seat downgrade test" },
    );
    assert.equal(downgraded.statusCode, 200, downgraded.body);
    const summary = await growth.seats(growthTenant);
    assert.equal(summary.limit, "1");
    assert.equal(summary.used, "3");
    assert.equal(summary.remaining, "0");
    const members = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM billing.seat_memberships
        WHERE billing_account_id=$1 AND status IN ('active','pending')`,
      [accountId],
    );
    assert.equal(members.rows[0]!.count, "3");
    await assert.rejects(
      () =>
        growth.admitSeat({
          tenantId: growthTenant,
          membershipRef: `growth:member:${growthTenant}:after-downgrade`,
          identity: { email: `after-downgrade-${suffix}@kasitek.test` },
          status: "active",
        }).then((result) => {
          if (!result.admitted)
            throw new BillingRequestError(403, "seat limit exceeded");
          return result;
        }),
      (error: unknown) =>
        error instanceof BillingRequestError && error.status === 403,
    );
    // Removing one member still leaves two active seats above the new cap.
    await growth.releaseSeat({
      tenantId: growthTenant,
      membershipRef: `growth:member:${growthTenant}:0`,
      reason: "downgrade_cleanup",
    });
    const stillDenied = await growth.admitSeat({
      tenantId: growthTenant,
      membershipRef: `growth:member:${growthTenant}:after-downgrade`,
      identity: { email: `after-downgrade-${suffix}@kasitek.test` },
      status: "active",
    });
    assert.equal(stillDenied.admitted, false);
    assert.equal(stillDenied.used, "2");
    assert.equal(stillDenied.limit, "1");
  },
);

test("seat API rejects mismatched signed product authority and invalid identities", { skip }, async () => {
  const suffix = randomUUID();
  const growthTenant = `gr_auth_${suffix}`;
  const agencyTenant = `ag_auth_${suffix}`;
  await sharedAccount({
    payerOrganizationId: `core_org_${suffix}`,
    growthTenant,
    agencyTenant,
    email: `billing-${suffix}@kasitek.test`,
    ownerSubject: `usr_billing_${suffix}`,
  });
  await assert.rejects(
    () =>
      client("growth").admitSeat({
        tenantId: growthTenant,
        membershipRef: "ref-invalid-identity",
        identity: { issuer: "https://id.kasitek.test" },
        status: "active",
      }),
    (error: unknown) =>
      error instanceof BillingRequestError && error.status === 400,
  );
  // Agency authority cannot use a Growth tenant id; getAccountForTenant 404s.
  await assert.rejects(
    () =>
      client("agency").admitSeat({
        tenantId: growthTenant,
        membershipRef: "ref-cross-product",
        identity: { email: "cross@kasitek.test" },
        status: "active",
      }),
    (error: unknown) =>
      error instanceof BillingRequestError && error.status === 404,
  );
});
