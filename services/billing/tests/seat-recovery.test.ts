import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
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
  : "Set BILLING_TEST_DATABASE_URL to the disposable seat_recovery_test database";

const INTERNAL_SECRET = "billing-seat-recovery-internal-secret-0000";
const SNAPSHOT_SECRET = "billing-seat-recovery-snapshot-secret-00000";
const ADMIN_SECRET = "billing-seat-recovery-admin-secret-000000000";
const PAYSTACK_SECRET = "sk_test_billing_seat_recovery_fixture";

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
      actor: { id: "seat-recovery-test", role: "owner" },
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

function directClient(product: "growth" | "agency", url = billingUrl): BillingClient {
  return new BillingClient({
    url,
    secret: INTERNAL_SECRET,
    snapshotSecret: SNAPSHOT_SECRET,
    product,
    timeoutMs: 10_000,
  });
}

async function sharedAccount(input: {
  growthTenant: string;
  agencyTenant: string;
  email: string;
  ownerSubject: string;
}): Promise<string> {
  const growth = await directClient("growth").ensureAccount({
    tenantId: input.growthTenant,
    name: "Seat Recovery Org",
    billingEmail: input.email,
    ownerIssuer: "https://id.kasitek.test",
    ownerSubject: input.ownerSubject,
    payerOrganizationId: input.growthTenant,
  });
  const agency = await directClient("agency").ensureAccount({
    tenantId: input.agencyTenant,
    name: "Seat Recovery Org",
    billingEmail: input.email,
    ownerIssuer: "https://id.kasitek.test",
    ownerSubject: input.ownerSubject,
    payerOrganizationId: input.growthTenant,
  });
  assert.equal(agency.accountId, growth.accountId);
  return growth.accountId;
}

async function grantLimit(accountId: string, value: number): Promise<void> {
  const result = await adminRequest("POST", `/admin/accounts/${accountId}/grants`, {
    key: "platform.limit.seats",
    value,
    source: "MANUAL",
    reason: "seat recovery test override",
  });
  assert.equal(result.statusCode, 200, result.body);
}

async function startOutageProxy(targetUrl: string): Promise<{
  url: string;
  failRelease: boolean;
  failAdmit: boolean;
  close(): Promise<void>;
}> {
  const state = {
    failRelease: false,
    failAdmit: false,
    url: "",
    close: async () => {},
  };
  const server: Server = createServer(async (request, response) => {
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(Buffer.from(chunk));
      const raw = Buffer.concat(chunks);
      const path = request.url ?? "/";
      if (
        (path === "/internal/seats/release" && state.failRelease) ||
        (path === "/internal/seats/admit" && state.failAdmit)
      ) {
        response.writeHead(503, { "content-type": "application/json" });
        response.end(JSON.stringify({ error: "billing service unavailable" }));
        return;
      }
      const headers: Record<string, string> = {};
      for (const [name, value] of Object.entries(request.headers)) {
        if (
          !value ||
          ["host", "content-length", "connection", "accept-encoding", "transfer-encoding"].includes(
            name.toLowerCase(),
          )
        )
          continue;
        headers[name] = Array.isArray(value) ? value.join(",") : value;
      }
      const upstream = await fetch(`${targetUrl}${path}`, {
        method: request.method,
        headers,
        ...(raw.length > 0 ? { body: raw } : {}),
      });
      const payload = Buffer.from(await upstream.arrayBuffer());
      const responseHeaders: Record<string, string> = {};
      upstream.headers.forEach((value, name) => {
        if (name.toLowerCase() === "content-length" || name.toLowerCase() === "transfer-encoding") return;
        responseHeaders[name] = value;
      });
      response.writeHead(upstream.status, responseHeaders);
      response.end(payload);
    } catch (error) {
      if (!response.headersSent) {
        response.writeHead(502, { "content-type": "application/json" });
        response.end(JSON.stringify({ error: error instanceof Error ? error.message : "proxy error" }));
      } else {
        response.destroy();
      }
    }
  });
  server.on("clientError", () => undefined);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  state.url = `http://127.0.0.1:${address.port}`;
  state.close = () => new Promise<void>((resolve) => server.close(() => resolve()));
  return state;
}

before(async () => {
  if (!baseDatabaseUrl) return;
  admin = new pg.Client({ connectionString: baseDatabaseUrl });
  await admin.connect();
  databaseName = `seat_recovery_run_${randomBytes(5).toString("hex")}`;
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
    throw new Error("Billing seat recovery test server failed to listen");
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
  "failed local write compensation releases the orphan seat while multi-surface same-holder membership dedupes",
  { skip },
  async () => {
    const suffix = randomUUID();
    const growthTenant = `gr_recovery_${suffix}`;
    const agencyTenant = `ag_recovery_${suffix}`;
    const email = `recovery-${suffix}@kasitek.test`;
    const accountId = await sharedAccount({
      growthTenant,
      agencyTenant,
      email: `billing-${suffix}@kasitek.test`,
      ownerSubject: `usr_recovery_${suffix}`,
    });
    await grantLimit(accountId, 3);
    const growth = directClient("growth");
    const agency = directClient("agency");
    const first = await growth.admitSeat({
      tenantId: growthTenant,
      membershipRef: `growth:member:${growthTenant}:owner`,
      identity: {
        issuer: "https://id.kasitek.test",
        subject: `usr_${suffix}`,
        email,
      },
      status: "active",
    });
    assert.equal(first.admitted, true);
    assert.equal(first.used, "1");

    // Simulate a product local write failing after central admission: the
    // durable compensation releases the same membership reference.
    const compensated = await growth.releaseSeat({
      tenantId: growthTenant,
      membershipRef: `growth:member:${growthTenant}:owner`,
      reason: "local_write_failed",
    });
    assert.equal(compensated.released, true);
    assert.equal(compensated.used, "0");
    assert.equal(compensated.seatReleased, true);

    const agencyAdmit = await agency.admitSeat({
      tenantId: agencyTenant,
      membershipRef: `agency:staff:${agencyTenant}:owner`,
      identity: {
        issuer: "https://id.kasitek.test",
        subject: `usr_${suffix}`,
        email: email.toUpperCase(),
      },
      status: "active",
      role: "owner",
    });
    assert.equal(agencyAdmit.admitted, true);
    assert.equal(agencyAdmit.seatId, first.seatId);
    assert.equal(agencyAdmit.used, "1");

    const growthAgain = await growth.admitSeat({
      tenantId: growthTenant,
      membershipRef: `growth:member:${growthTenant}:owner`,
      identity: {
        issuer: "https://id.kasitek.test",
        subject: `usr_${suffix}`,
        email,
      },
      status: "active",
    });
    assert.equal(growthAgain.admitted, true);
    assert.equal(growthAgain.seatId, first.seatId);
    assert.equal(growthAgain.used, "1");

    const releaseGrowth = await growth.releaseSeat({
      tenantId: growthTenant,
      membershipRef: `growth:member:${growthTenant}:owner`,
      reason: "member_removed",
    });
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
  },
);

test(
  "release retry after an HTTP outage succeeds idempotently and leaves no leaked seat",
  { skip },
  async () => {
    const suffix = randomUUID();
    const growthTenant = `gr_outage_${suffix}`;
    const agencyTenant = `ag_outage_${suffix}`;
    const email = `outage-${suffix}@kasitek.test`;
    const accountId = await sharedAccount({
      growthTenant,
      agencyTenant,
      email: `billing-${suffix}@kasitek.test`,
      ownerSubject: `usr_outage_${suffix}`,
    });
    await grantLimit(accountId, 2);
    const proxy = await startOutageProxy(billingUrl);
    try {
      const growth = directClient("growth", proxy.url);
      const direct = directClient("growth");
      const ref = `growth:member:${growthTenant}:removed`;
      const admitted = await growth.admitSeat({
        tenantId: growthTenant,
        membershipRef: ref,
        identity: { email },
        status: "active",
      });
      assert.equal(admitted.admitted, true);
      assert.equal(admitted.used, "1");

      proxy.failRelease = true;
      await assert.rejects(
        () => growth.releaseSeat({ tenantId: growthTenant, membershipRef: ref, reason: "member_removed" }),
        (error: unknown) => error instanceof BillingRequestError && error.status === 503,
      );
      // Local delete already committed; central seat is still active until retry.
      const duringOutage = await direct.seats(growthTenant);
      assert.equal(duringOutage.used, "1");

      proxy.failRelease = false;
      const retried = await growth.releaseSeat({
        tenantId: growthTenant,
        membershipRef: ref,
        reason: "member_removed",
      });
      assert.equal(retried.released, true);
      assert.equal(retried.used, "0");
      const replay = await growth.releaseSeat({
        tenantId: growthTenant,
        membershipRef: ref,
        reason: "member_removed",
      });
      assert.equal(replay.replayed, true);
      assert.equal(replay.used, "0");
    } finally {
      await proxy.close();
    }
  },
);

test(
  "invitation acceptance is idempotent for the same holder and revoked or expired invitations preserve other product membership",
  { skip },
  async () => {
    const suffix = randomUUID();
    const growthTenant = `gr_accept_${suffix}`;
    const agencyTenant = `ag_accept_${suffix}`;
    const inviteeEmail = `invitee-${suffix}@kasitek.test`;
    const accountId = await sharedAccount({
      growthTenant,
      agencyTenant,
      email: `billing-${suffix}@kasitek.test`,
      ownerSubject: `usr_accept_${suffix}`,
    });
    await grantLimit(accountId, 3);
    const growth = directClient("growth");
    const agency = directClient("agency");
    const pending = await growth.admitSeat({
      tenantId: growthTenant,
      membershipRef: `growth:invitation:invite-${suffix}`,
      identity: { email: inviteeEmail },
      status: "pending",
      role: "MEMBER",
    });
    assert.equal(pending.admitted, true);
    assert.equal(pending.used, "1");

    const agencyMember = await agency.admitSeat({
      tenantId: agencyTenant,
      membershipRef: `agency:staff:${agencyTenant}:invitee`,
      identity: {
        issuer: "https://id.kasitek.test",
        subject: `usr_invitee_${suffix}`,
        email: inviteeEmail,
      },
      status: "active",
    });
    assert.equal(agencyMember.admitted, true);
    assert.equal(agencyMember.seatId, pending.seatId);
    assert.equal(agencyMember.used, "1");

    const accepted = await growth.admitSeat({
      tenantId: growthTenant,
      membershipRef: `growth:member:${growthTenant}:invitee`,
      identity: {
        issuer: "https://id.kasitek.test",
        subject: `usr_invitee_${suffix}`,
        email: inviteeEmail,
      },
      status: "active",
      role: "MEMBER",
    });
    assert.equal(accepted.admitted, true);
    assert.equal(accepted.seatId, pending.seatId);
    assert.equal(accepted.used, "1");
    const replayed = await growth.admitSeat({
      tenantId: growthTenant,
      membershipRef: `growth:member:${growthTenant}:invitee`,
      identity: {
        issuer: "https://id.kasitek.test",
        subject: `usr_invitee_${suffix}`,
        email: inviteeEmail,
      },
      status: "active",
      role: "MEMBER",
    });
    assert.equal(replayed.replayed, true);
    assert.equal(replayed.seatId, pending.seatId);
    assert.equal(replayed.used, "1");

    const releasedInvitation = await growth.releaseSeat({
      tenantId: growthTenant,
      membershipRef: `growth:invitation:invite-${suffix}`,
      reason: "invitation_accepted",
    });
    assert.equal(releasedInvitation.seatReleased, false);
    assert.equal(releasedInvitation.used, "1");
    assert.equal((await agency.seats(agencyTenant)).used, "1");

    // A separate expired invitation on a holder that also has an active Vessel
    // membership must release only the invitation reference.
    const expiredEmail = `expired-${suffix}@kasitek.test`;
    const expiredPending = await growth.admitSeat({
      tenantId: growthTenant,
      membershipRef: `growth:invitation:expired-${suffix}`,
      identity: { email: expiredEmail },
      status: "pending",
    });
    assert.equal(expiredPending.admitted, true);
    assert.equal(expiredPending.used, "2");
    const otherMembership = await agency.admitSeat({
      tenantId: agencyTenant,
      membershipRef: `agency:staff:${agencyTenant}:expired`,
      identity: { email: expiredEmail },
      status: "active",
    });
    assert.equal(otherMembership.seatId, expiredPending.seatId);
    assert.equal(otherMembership.used, "2");
    const releasedExpired = await growth.releaseSeat({
      tenantId: growthTenant,
      membershipRef: `growth:invitation:expired-${suffix}`,
      reason: "invitation_expired",
    });
    assert.equal(releasedExpired.seatReleased, false);
    assert.equal(releasedExpired.used, "2");
    assert.equal((await agency.seats(agencyTenant)).used, "2");
    const releaseOther = await agency.releaseSeat({
      tenantId: agencyTenant,
      membershipRef: `agency:staff:${agencyTenant}:expired`,
      reason: "staff_removed",
    });
    assert.equal(releaseOther.seatReleased, true);
    assert.equal(releaseOther.used, "1");
  },
);
