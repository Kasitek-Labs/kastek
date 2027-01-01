import test from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { FastifyInstance } from "fastify";
import { billingSnapshotToken } from "@kasitek-labs/server-support/billing-authority";
import { analyticsFixture } from "./analytics-fixture.js";
import { buildApp } from "../src/app.js";
import { readConfig } from "../src/config.js";
import { tokenHash } from "../src/middleware.js";
import { registerWorkspaceRoutes } from "../src/controllers/workspace.js";
import { registerPartnerBusinessRoutes } from "../src/controllers/partner-businesses.js";
import { registerClientsRoutes } from "../src/controllers/clients.js";
import { registerClientPortalRoutes } from "../src/controllers/client-portal.js";
import { registerAgentsRoutes } from "../src/controllers/agents.js";
import { registerBillingRoutes } from "../src/controllers/billing.js";
import { registerAdminInvitesRoutes } from "../src/controllers/admin-invites.js";
import {
  enqueueAgencySeatAdmission,
  enqueueAgencySeatRelease,
  processAgencySeatOutbox,
  reconcileAgencySeats,
  settleAgencyStaffSeat,
} from "../src/capabilities/seat-sync.js";

const BILLING_SECRET = "agency-seat-feature-billing-secret-000000000000";
const SNAPSHOT_SECRET = "agency-seat-feature-snapshot-secret-00000000000";

interface MockSeatMembership {
  id: string;
  tenantId: string;
  membershipRef: string;
  holderId: string;
  status: "active" | "pending" | "released";
  identityKey: string;
  email: string | null;
}

async function billingServer(options: {
  features?: Record<string, boolean>;
  seatLimit?: number;
} = {}) {
  const state = {
    features: {
      "agency.feature.client_portal": true,
      "agency.feature.white_label": false,
      "agency.feature.agents": true,
      ...options.features,
    },
    seatLimit: options.seatLimit ?? 1,
    memberships: new Map<string, MockSeatMembership>(),
    holders: new Map<string, { id: string; email: string | null; status: "active" | "released" }>(),
    admitCalls: [] as Array<Record<string, unknown>>,
    releaseCalls: [] as Array<Record<string, unknown>>,
    ensureCalls: [] as Array<Record<string, unknown>>,
    entitlementCalls: [] as string[],
    revisions: new Map<string, { revision: number; action: "admit" | "release" }>(),
    forceLimitRefs: new Set<string>(),
    onAdmit: null as null | ((body: Record<string, unknown>) => Promise<void> | void),
    onRelease: null as null | ((body: Record<string, unknown>) => Promise<void> | void),
    failAdmit: false,
    failRelease: false,
  };
  const holderKey = (identity: Record<string, unknown>) =>
    identity.issuer && identity.subject
      ? `ory:${String(identity.issuer)}:${String(identity.subject)}`
      : `email:${String(identity.email ?? "").toLowerCase()}`;
  const findHolder = (identity: Record<string, unknown>) => {
    const key = holderKey(identity);
    const byKey = [...state.holders.values()].find((holder) => holder.id === key);
    if (byKey) return byKey;
    const email = typeof identity.email === "string" ? identity.email.toLowerCase() : null;
    if (email) {
      const byEmail = [...state.holders.values()].find(
        (holder) => holder.email === email,
      );
      if (byEmail) return byEmail;
    }
    return undefined;
  };
  const used = () =>
    [...state.holders.values()].filter((holder) => holder.status === "active").length;
  const server: Server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const chunks: Buffer[] = [];
    if (request.method !== "GET" && request.method !== "HEAD")
      for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString("utf8");
    const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    const send = (value: unknown, status = 200) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(value));
    };
    if (request.method === "POST" && url.pathname === "/internal/accounts/ensure") {
      state.ensureCalls.push(body);
      return send({
        accountId: "acct_shared",
        product: "agency",
        tenantId: body.tenantId,
        revision: "1",
      });
    }
    if (request.method === "GET" && url.pathname === "/internal/entitlements") {
      const tenantId = url.searchParams.get("tenantId") ?? "";
      state.entitlementCalls.push(tenantId);
      const issuedAt = new Date();
      const snapshot = {
        version: 1,
        accountId: "acct_shared",
        product: "agency",
        tenantId,
        revision: "1",
        access: "active",
        plan: { key: "kasitek-starter", name: "Starter", version: 1 },
        subscription: null,
        features: state.features,
        limits: {
          "platform.limit.seats": state.seatLimit,
          "limit.agency_workspaces": 2,
        },
        meters: { agency_agent_commands: { used: "0", limit: "100" } },
        credits: { balance: "1000000", reserved: "0", available: "1000000", currency: "USD" },
        issuedAt: issuedAt.toISOString(),
        expiresAt: new Date(issuedAt.getTime() + 60_000).toISOString(),
      };
      return send({
        snapshot,
        token: billingSnapshotToken(snapshot as never, SNAPSHOT_SECRET),
      });
    }
    if (request.method === "POST" && url.pathname === "/internal/seats/admit") {
      if (state.failAdmit) return send({ error: "billing service unavailable" }, 503);
      state.admitCalls.push(body);
      if (state.onAdmit) await state.onAdmit(body);
      const tenantId = String(body.tenantId ?? "");
      const membershipRef = String(body.membershipRef ?? "");
      const identity = (body.identity ?? {}) as Record<string, unknown>;
      const status = body.status === "pending" ? "pending" : "active";
      const key = `${tenantId}:${membershipRef}`;
      const revision =
        typeof body.revision === "number" ? body.revision : null;
      const held = state.revisions.get(key);
      if (revision !== null && held) {
        if (held.revision > revision)
          return send({
            admitted: false,
            replayed: false,
            stale: true,
            seatId: null,
            identityKey: holderKey(identity),
            membershipId: null,
            status: null,
            limit: String(state.seatLimit),
            used: String(used()),
            remaining: "0",
            rejectionReason: null,
          });
        if (held.revision === revision && held.action !== "admit")
          return send({ error: "seat revision conflict" }, 409);
      }
      if (state.forceLimitRefs.has(membershipRef) && status === "active")
        return send({
          admitted: false,
          replayed: false,
          seatId: null,
          identityKey: holderKey(identity),
          membershipId: null,
          status: null,
          limit: String(state.seatLimit),
          used: String(state.seatLimit),
          remaining: "0",
          rejectionReason: "limit_exceeded",
        });
      const existing = state.memberships.get(key);
      let holder = existing
        ? state.holders.get(existing.holderId)
        : findHolder(identity);
      if (!holder) {
        if (used() >= state.seatLimit) {
          return send({
            admitted: false,
            replayed: false,
            seatId: null,
            identityKey: holderKey(identity),
            membershipId: null,
            status: null,
            limit: String(state.seatLimit),
            used: String(used()),
            remaining: "0",
            rejectionReason: "limit_exceeded",
          });
        }
        const id = holderKey(identity);
        holder = {
          id,
          email:
            typeof identity.email === "string"
              ? identity.email.toLowerCase()
              : null,
          status: "active",
        };
        state.holders.set(id, holder);
      } else if (holder.status === "released") {
        if (used() >= state.seatLimit) {
          return send({
            admitted: false,
            replayed: false,
            seatId: null,
            identityKey: holder.id,
            membershipId: null,
            status: null,
            limit: String(state.seatLimit),
            used: String(used()),
            remaining: "0",
            rejectionReason: "limit_exceeded",
          });
        }
        holder.status = "active";
      }
      const membership: MockSeatMembership = {
        id: existing?.id ?? `smem_${state.memberships.size + 1}`,
        tenantId,
        membershipRef,
        holderId: holder.id,
        status,
        identityKey: holderKey(identity),
        email:
          typeof identity.email === "string"
            ? identity.email.toLowerCase()
            : holder.email,
      };
      state.memberships.set(key, membership);
      if (revision !== null)
        state.revisions.set(key, { revision, action: "admit" });
      return send({
        admitted: true,
        replayed:
          existing?.status === status && existing?.holderId === membership.holderId,
        seatId: holder.id,
        identityKey: membership.identityKey,
        membershipId: membership.id,
        status,
        limit: String(state.seatLimit),
        used: String(used()),
        remaining: String(Math.max(0, state.seatLimit - used())),
        rejectionReason: null,
      });
    }
    if (request.method === "POST" && url.pathname === "/internal/seats/release") {
      if (state.failRelease) return send({ error: "billing service unavailable" }, 503);
      state.releaseCalls.push(body);
      if (state.onRelease) await state.onRelease(body);
      const tenantId = String(body.tenantId ?? "");
      const membershipRef = String(body.membershipRef ?? "");
      const key = `${tenantId}:${membershipRef}`;
      const revision =
        typeof body.revision === "number" ? body.revision : null;
      const held = state.revisions.get(key);
      if (revision !== null && held) {
        if (held.revision > revision) {
          const current = state.memberships.get(key);
          return send({
            released: false,
            replayed: false,
            stale: true,
            seatId: current?.holderId ?? null,
            membershipId: current?.id ?? null,
            membershipStatus: current?.status ?? "released",
            seatReleased: false,
            limit: String(state.seatLimit),
            used: String(used()),
            remaining: String(Math.max(0, state.seatLimit - used())),
          });
        }
        if (held.revision === revision && held.action !== "release")
          return send({ error: "seat revision conflict" }, 409);
      }
      const existing = state.memberships.get(key);
      if (!existing) {
        if (revision !== null)
          state.revisions.set(key, { revision, action: "release" });
        return send({
          released: false,
          replayed: true,
          seatId: null,
          membershipId: null,
          membershipStatus: "released",
          seatReleased: false,
          limit: String(state.seatLimit),
          used: String(used()),
          remaining: String(Math.max(0, state.seatLimit - used())),
        });
      }
      const replayed = existing.status === "released";
      existing.status = "released";
      const holder = state.holders.get(existing.holderId);
      const stillActive = [...state.memberships.values()].some(
        (membership) =>
          membership.holderId === existing.holderId &&
          membership.status !== "released",
      );
      if (holder && !stillActive) holder.status = "released";
      if (revision !== null)
        state.revisions.set(key, { revision, action: "release" });
      return send({
        released: !replayed,
        replayed,
        seatId: existing.holderId,
        membershipId: existing.id,
        membershipStatus: "released",
        seatReleased: !stillActive,
        limit: String(state.seatLimit),
        used: String(used()),
        remaining: String(Math.max(0, state.seatLimit - used())),
      });
    }
    return send({ error: "not found" }, 404);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${address.port}`,
    state,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function appFor(options: {
  billingUrl: string;
  features?: Record<string, boolean>;
  seatLimit?: number;
}) {
  const fixture = await analyticsFixture();
  const billing = await billingServer({
    features: options.features,
    seatLimit: options.seatLimit,
  });
  const config = readConfig({
    TENANT_DATABASE_URL: process.env.TENANT_TEST_DATABASE_URL!,
    TENANT_PLATFORM_BASE_DOMAIN: "agency.example",
    TENANT_PARTNER_OIDC_ISSUER_URL: "http://issuer.example",
    TENANT_PARTNER_APP_BASE_URL: "http://partner.example",
    TENANT_APP_BASE_URL: "http://localhost:3010",
    LOG_LEVEL: "silent",
    AGENCY_BILLING_ENFORCEMENT: "true",
    BILLING_SERVICE_URL: billing.url,
    BILLING_SERVICE_SECRET: BILLING_SECRET,
    BILLING_SNAPSHOT_SECRET: SNAPSHOT_SECRET,
  });
  const context = { pool: fixture.pool, config };
  let app: FastifyInstance | undefined;
  try {
    app = await buildApp(context, [
      registerWorkspaceRoutes,
      registerPartnerBusinessRoutes,
      registerClientsRoutes,
      registerClientPortalRoutes,
      registerAgentsRoutes,
      registerBillingRoutes,
      registerAdminInvitesRoutes,
    ]);
    const partnerToken = "fixture-partner-session-token";
    const staffToken = "fixture-staff-session-token";
    const clientToken = "fixture-client-session-token";
    await fixture.pool.query(
      `INSERT INTO workspaces(id,slug,display_name) VALUES('alpha','alpha','Agency Alpha')`,
    );
    await fixture.pool.query(
      `INSERT INTO workspace_branding(workspace_id,display_name,primary_color) VALUES('alpha','Original Brand','#123456')`,
    );
    await fixture.pool.query(
      `INSERT INTO tenant_clients(id,workspace_id,name,slug) VALUES('client-a','alpha','Client A','client-a')`,
    );
    await fixture.pool.query(
      `INSERT INTO tenant_users(id,workspace_id,email,password_hash,status) VALUES
         ('partner-user','alpha','partner@agency.test',NULL,'active'),
         ('staff-owner','alpha','owner@agency.test','unused','active')`,
    );
    await fixture.pool.query(
      `INSERT INTO tenant_user_roles(tenant_user_id,role) VALUES
         ('partner-user','owner'),('staff-owner','owner')`,
    );
    await fixture.pool.query(
      `INSERT INTO agency_partners(id,issuer,subject,email,email_verified,display_name,status)
         VALUES('partner-a','http://issuer.example','partner-subject','partner@agency.test',TRUE,'Agency Partner','active')`,
    );
    await fixture.pool.query(
      `INSERT INTO agency_partner_memberships(partner_id,workspace_id,tenant_user_id,role)
         VALUES('partner-a','alpha','partner-user','owner')`,
    );
    await fixture.pool.query(
      `INSERT INTO agency_partner_sessions(id,partner_id,token_hash,expires_at,last_used_at)
         VALUES('partner-session','partner-a',$1,NOW()+INTERVAL '30 days',NOW())`,
      [tokenHash(partnerToken)],
    );
    await fixture.pool.query(
      `INSERT INTO tenant_sessions(id,workspace_id,tenant_user_id,token_hash,expires_at)
         VALUES('staff-session','alpha','staff-owner',$1,NOW()+INTERVAL '1 hour')`,
      [tokenHash(staffToken)],
    );
    await fixture.pool.query(
      `INSERT INTO tenant_client_users(id,workspace_id,tenant_client_id,email,status)
         VALUES('portal-user','alpha','client-a','portal@agency.test','active')`,
    );
    await fixture.pool.query(
      `INSERT INTO tenant_client_user_roles(tenant_client_user_id,role)
         VALUES('portal-user','client')`,
    );
    await fixture.pool.query(
      `INSERT INTO tenant_client_sessions(id,workspace_id,tenant_client_id,tenant_client_user_id,token_hash,expires_at)
         VALUES('portal-session','alpha','client-a','portal-user',$1,NOW()+INTERVAL '1 hour')`,
      [tokenHash(clientToken)],
    );
    const close = async () => {
      await app?.close();
      await billing.close();
      await fixture.close();
    };
    return {
      app,
      pool: fixture.pool,
      config,
      billing,
      close,
      partnerCookie: `${config.partner_session_cookie_name}=${partnerToken}`,
      staffCookie: `${config.session_cookie_name}=${staffToken}`,
      clientCookie: `${config.client_session_cookie_name}=${clientToken}`,
    };
  } catch (error) {
    await app?.close().catch(() => undefined);
    await billing.close();
    await fixture.close();
    throw error;
  }
}

function inject(
  app: FastifyInstance,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  url: string,
  cookie: string,
  payload?: unknown,
  extraHeaders: Record<string, string> = {},
) {
  return app.inject({
    method,
    url,
    headers: {
      host: "alpha.agency.example",
      cookie,
      ...(payload === undefined ? {} : { origin: "http://partner.example" }),
      ...extraHeaders,
    },
    ...(payload === undefined ? {} : { payload }),
  });
}

test(
  "lower plans cannot change partner white-label branding and read-only agent listing does not consume seats",
  { skip: !process.env.TENANT_TEST_DATABASE_URL },
  async () => {
    const f = await appFor({ billingUrl: "http://unused" });
    try {
      f.billing.state.features["agency.feature.white_label"] = false;
      const denied = await inject(
        f.app,
        "PATCH",
        "/api/partner/businesses/alpha/branding",
        f.partnerCookie,
        { displayName: "Lower Plan Brand", primaryColor: "#000000" },
      );
      assert.equal(denied.statusCode, 403, denied.body);
      assert.match(denied.body, /White-label branding/i);
      const branding = await f.pool.query<{ display_name: string; primary_color: string }>(
        "SELECT display_name, primary_color FROM workspace_branding WHERE workspace_id='alpha'",
      );
      assert.deepEqual(branding.rows[0], {
        display_name: "Original Brand",
        primary_color: "#123456",
      });

      f.billing.state.features["agency.feature.agents"] = false;
      const deniedAgents = await inject(f.app, "GET", "/api/agents", f.staffCookie);
      assert.equal(deniedAgents.statusCode, 403, deniedAgents.body);
      assert.match(deniedAgents.body, /Agency agents/i);
      f.billing.state.features["agency.feature.agents"] = true;
      const allowedAgents = await inject(f.app, "GET", "/api/agents", f.staffCookie);
      assert.equal(allowedAgents.statusCode, 200, allowedAgents.body);
      assert.deepEqual(allowedAgents.json().agents, []);
      assert.equal(f.billing.state.admitCalls.length, 0);
      assert.equal(f.billing.state.releaseCalls.length, 0);

      f.billing.state.features["agency.feature.white_label"] = true;
      const allowed = await inject(
        f.app,
        "PATCH",
        "/api/partner/businesses/alpha/branding",
        f.partnerCookie,
        { displayName: "Paid Brand" },
      );
      assert.equal(allowed.statusCode, 200, allowed.body);
      assert.equal(allowed.json().business.branding.primaryColor, "#123456");
    } finally {
      await f.close();
    }
  },
);

test(
  "Vessel client portal users never become payer or consume a seat, and the portal capability is enforced on actual routes",
  { skip: !process.env.TENANT_TEST_DATABASE_URL },
  async () => {
    const f = await appFor({ billingUrl: "http://unused", seatLimit: 1 });
    try {
      const portal = await inject(f.app, "GET", "/api/client/overview", f.clientCookie);
      assert.equal(portal.statusCode, 200, portal.body);
      assert.equal(portal.json().overview.workspaceId, "alpha");
      assert.equal(f.billing.state.admitCalls.length, 0);
      assert.equal(f.billing.state.releaseCalls.length, 0);

      const billingDenied = await inject(f.app, "GET", "/api/billing", f.clientCookie);
      assert.equal(billingDenied.statusCode, 401, billingDenied.body);

      const invite = await inject(
        f.app,
        "POST",
        "/api/clients/client-a/invites",
        f.staffCookie,
        { email: "second-portal@agency.test", role: "member" },
      );
      assert.equal(invite.statusCode, 200, invite.body);
      assert.equal(invite.json().invite.email, "second-portal@agency.test");
      assert.equal(f.billing.state.admitCalls.length, 0);
      assert.equal(f.billing.state.releaseCalls.length, 0);
      // Portal feature checks resolve the partner payer, never the portal user.
      assert.ok(
        f.billing.state.ensureCalls.every(
          (call) => call.billingEmail === "partner@agency.test",
        ),
      );

      f.billing.state.features["agency.feature.client_portal"] = false;
      const portalDenied = await inject(
        f.app,
        "GET",
        "/api/client/overview",
        f.clientCookie,
      );
      assert.equal(portalDenied.statusCode, 403, portalDenied.body);
      assert.match(portalDenied.body, /client portal/i);
      const inviteDenied = await inject(
        f.app,
        "POST",
        "/api/clients/client-a/invites",
        f.staffCookie,
        { email: "blocked-portal@agency.test", role: "member" },
      );
      assert.equal(inviteDenied.statusCode, 403, inviteDenied.body);
      const createClientDenied = await inject(
        f.app,
        "POST",
        "/api/clients",
        f.staffCookie,
        { name: "Blocked Client", adminEmail: "blocked@agency.test" },
      );
      assert.equal(createClientDenied.statusCode, 403, createClientDenied.body);
    } finally {
      await f.close();
    }
  },
);

test(
  "Vessel staff admission, invitation acceptance and removal use the shared seat API at the actual routes",
  { skip: !process.env.TENANT_TEST_DATABASE_URL },
  async () => {
    const f = await appFor({ billingUrl: "http://unused", seatLimit: 1 });
    try {
      const added = await inject(
        f.app,
        "POST",
        "/api/workspace/staff",
        f.staffCookie,
        { email: "new-staff@agency.test", name: "New Staff", role: "admin" },
      );
      assert.equal(added.statusCode, 201, added.body);
      const staffId = added.json().staff.id as string;
      assert.equal(f.billing.state.admitCalls.length, 1);
      assert.equal(f.billing.state.admitCalls[0]!.status, "pending");
      assert.match(String(f.billing.state.admitCalls[0]!.membershipRef), /agency:staff:alpha:/);
      assert.equal(f.billing.state.holders.size, 1);

      const overCap = await inject(
        f.app,
        "POST",
        "/api/workspace/staff",
        f.staffCookie,
        { email: "second-staff@agency.test", name: "Second Staff", role: "admin" },
      );
      assert.equal(overCap.statusCode, 403, overCap.body);
      assert.match(overCap.body, /organization seats/i);
      const secondUser = await f.pool.query(
        "SELECT 1 FROM tenant_users WHERE workspace_id='alpha' AND email='second-staff@agency.test'",
      );
      assert.equal(secondUser.rowCount, 0);

      const activationUrl = added.json().invite.activationUrl as string;
      const token = new URL(activationUrl).searchParams.get("token")!;
      const accepted = await f.app.inject({
        method: "POST",
        url: "/api/auth/accept-admin-invite",
        payload: { token, password: "fixture password 123" },
      });
      assert.equal(accepted.statusCode, 200, accepted.body);
      assert.equal(accepted.json().user.id, staffId);
      assert.equal(f.billing.state.admitCalls.at(-1)!.status, "active");
      assert.equal(f.billing.state.holders.size, 1);

      const removed = await inject(
        f.app,
        "DELETE",
        `/api/workspace/staff/${staffId}`,
        f.staffCookie,
      );
      assert.equal(removed.statusCode, 200, removed.body);
      const memberRelease = f.billing.state.releaseCalls.find(
        (call) => call.membershipRef === f.billing.state.admitCalls[0]!.membershipRef,
      );
      assert.ok(memberRelease);
      const releasedHolder = [...f.billing.state.holders.values()][0]!;
      assert.equal(releasedHolder.status, "released");

      const replacement = await inject(
        f.app,
        "POST",
        "/api/workspace/staff",
        f.staffCookie,
        { email: "replacement-staff@agency.test", name: "Replacement", role: "admin" },
      );
      assert.equal(replacement.statusCode, 201, replacement.body);
    } finally {
      await f.close();
    }
  },
);

test(
  "staff removal commits the local delete, retries the failed seat release and frees the holder",
  { skip: !process.env.TENANT_TEST_DATABASE_URL },
  async () => {
    const f = await appFor({ billingUrl: "http://unused", seatLimit: 1 });
    try {
      const added = await inject(
        f.app,
        "POST",
        "/api/workspace/staff",
        f.staffCookie,
        { email: "outage-staff@agency.test", name: "Outage Staff", role: "admin" },
      );
      assert.equal(added.statusCode, 201, added.body);
      const staffId = added.json().staff.id as string;
      const activationUrl = added.json().invite.activationUrl as string;
      const token = new URL(activationUrl).searchParams.get("token")!;
      const accepted = await f.app.inject({
        method: "POST",
        url: "/api/auth/accept-admin-invite",
        payload: { token, password: "fixture password 123" },
      });
      assert.equal(accepted.statusCode, 200, accepted.body);
      const membershipRef = String(f.billing.state.admitCalls[0]!.membershipRef);

      f.billing.state.failRelease = true;
      const removed = await inject(
        f.app,
        "DELETE",
        `/api/workspace/staff/${staffId}`,
        f.staffCookie,
      );
      assert.equal(removed.statusCode, 200, removed.body);
      const local = await f.pool.query("SELECT 1 FROM tenant_users WHERE id=$1", [staffId]);
      assert.equal(local.rowCount, 0);
      const outbox = await f.pool.query<{ delivered_at: Date | null; attempts: number }>(
        "SELECT delivered_at, attempts FROM billing_seat_outbox WHERE membership_ref=$1",
        [membershipRef],
      );
      assert.equal(outbox.rows[0]?.delivered_at, null);
      assert.ok((outbox.rows[0]?.attempts ?? 0) >= 1);
      assert.equal([...f.billing.state.holders.values()][0]!.status, "active");

      f.billing.state.failRelease = false;
      await f.pool.query(
        "UPDATE billing_seat_outbox SET next_attempt_at=NOW() WHERE membership_ref=$1",
        [membershipRef],
      );
      const context = { pool: f.pool, config: f.config };
      await processAgencySeatOutbox(context, { membershipRef });
      assert.equal(f.billing.state.releaseCalls.length, 1);
      assert.equal(f.billing.state.releaseCalls[0]!.membershipRef, membershipRef);
      assert.equal([...f.billing.state.holders.values()][0]!.status, "released");
      const delivered = await f.pool.query<{ delivered_at: Date | null }>(
        "SELECT delivered_at FROM billing_seat_outbox WHERE membership_ref=$1",
        [membershipRef],
      );
      assert.ok(delivered.rows[0]?.delivered_at);
    } finally {
      await f.close();
    }
  },
);

test(
  "expired pending staff invitations release only their pending seat and revoke the invite",
  { skip: !process.env.TENANT_TEST_DATABASE_URL },
  async () => {
    const f = await appFor({ billingUrl: "http://unused", seatLimit: 2 });
    try {
      const added = await inject(
        f.app,
        "POST",
        "/api/workspace/staff",
        f.staffCookie,
        { email: "expired-staff@agency.test", name: "Expired Staff", role: "admin" },
      );
      assert.equal(added.statusCode, 201, added.body);
      const staffId = added.json().staff.id as string;
      const membershipRef = String(f.billing.state.admitCalls[0]!.membershipRef);
      await f.pool.query(
        "UPDATE tenant_user_invites SET expires_at=NOW()-INTERVAL '1 hour' WHERE tenant_user_id=$1",
        [staffId],
      );
      const context = { pool: f.pool, config: f.config };
      const result = await reconcileAgencySeats(context);
      assert.equal(result.expiredInvitations, 1);
      assert.ok(
        f.billing.state.releaseCalls.some(
          (call) =>
            call.membershipRef === membershipRef &&
            call.reason === "invitation_expired",
        ),
      );
      const invite = await f.pool.query<{ revoked_at: Date | null }>(
        "SELECT revoked_at FROM tenant_user_invites WHERE tenant_user_id=$1",
        [staffId],
      );
      assert.ok(invite.rows[0]?.revoked_at);
      assert.equal([...f.billing.state.holders.values()][0]!.status, "released");
    } finally {
      await f.close();
    }
  },
);

test(
  "failed invitation acceptance rolls back local state, keeps the pending seat and retries idempotently",
  { skip: !process.env.TENANT_TEST_DATABASE_URL },
  async () => {
    const f = await appFor({ billingUrl: "http://unused", seatLimit: 1 });
    try {
      const added = await inject(
        f.app,
        "POST",
        "/api/workspace/staff",
        f.staffCookie,
        { email: "rollback-staff@agency.test", name: "Rollback Staff", role: "admin" },
      );
      assert.equal(added.statusCode, 201, added.body);
      const staffId = added.json().staff.id as string;
      const membershipRef = String(f.billing.state.admitCalls[0]!.membershipRef);
      const activationUrl = added.json().invite.activationUrl as string;
      const token = new URL(activationUrl).searchParams.get("token")!;
      const pendingHolderId = [...f.billing.state.holders.keys()][0]!;

      f.billing.state.failAdmit = true;
      const failed = await f.app.inject({
        method: "POST",
        url: "/api/auth/accept-admin-invite",
        payload: { token, password: "fixture password 123" },
      });
      assert.equal(failed.statusCode, 503, failed.body);
      const user = await f.pool.query<{ status: string }>(
        "SELECT status FROM tenant_users WHERE id=$1",
        [staffId],
      );
      assert.equal(user.rows[0]?.status, "pending");
      const invite = await f.pool.query<{ accepted_at: Date | null }>(
        "SELECT accepted_at FROM tenant_user_invites WHERE tenant_user_id=$1",
        [staffId],
      );
      assert.equal(invite.rows[0]?.accepted_at, null);
      const sessions = await f.pool.query(
        "SELECT 1 FROM tenant_sessions WHERE tenant_user_id=$1",
        [staffId],
      );
      assert.equal(sessions.rowCount, 0);
      assert.equal(f.billing.state.releaseCalls.length, 0);
      assert.equal([...f.billing.state.holders.values()][0]!.status, "active");

      f.billing.state.failAdmit = false;
      const retried = await f.app.inject({
        method: "POST",
        url: "/api/auth/accept-admin-invite",
        payload: { token, password: "fixture password 123" },
      });
      assert.equal(retried.statusCode, 200, retried.body);
      assert.equal(retried.json().user.id, staffId);
      const active = await f.pool.query<{ status: string }>(
        "SELECT status FROM tenant_users WHERE id=$1",
        [staffId],
      );
      assert.equal(active.rows[0]?.status, "active");
      assert.equal(f.billing.state.releaseCalls.length, 0);
      assert.equal([...f.billing.state.holders.keys()][0], pendingHolderId);
      assert.equal(f.billing.state.holders.size, 1);
      assert.equal(f.billing.state.admitCalls.at(-1)!.status, "active");
      assert.equal(f.billing.state.admitCalls.at(-1)!.membershipRef, membershipRef);
    } finally {
      await f.close();
    }
  },
);

test(
  "a local invite write failure after central admission compensates the pending seat and removes the staff row",
  { skip: !process.env.TENANT_TEST_DATABASE_URL },
  async () => {
    const f = await appFor({ billingUrl: "http://unused", seatLimit: 1 });
    try {
      await f.pool.query("ALTER TABLE tenant_user_invites RENAME TO tenant_user_invites_hidden");
      try {
        const added = await inject(
          f.app,
          "POST",
          "/api/workspace/staff",
          f.staffCookie,
          { email: "fail-after-admit@agency.test", name: "Fail After Admit", role: "admin" },
        );
        assert.equal(added.statusCode, 500, added.body);
      } finally {
        await f.pool.query("ALTER TABLE tenant_user_invites_hidden RENAME TO tenant_user_invites");
      }
      const user = await f.pool.query(
        "SELECT 1 FROM tenant_users WHERE workspace_id='alpha' AND email='fail-after-admit@agency.test'",
      );
      assert.equal(user.rowCount, 0);
      assert.equal(f.billing.state.admitCalls.length, 1);
      assert.equal(f.billing.state.admitCalls[0]!.status, "pending");
      assert.equal(f.billing.state.releaseCalls.length, 1);
      assert.equal(
        f.billing.state.releaseCalls[0]!.membershipRef,
        f.billing.state.admitCalls[0]!.membershipRef,
      );
      assert.equal([...f.billing.state.holders.values()][0]!.status, "released");
      const outbox = await f.pool.query<{ delivered_at: Date | null }>(
        "SELECT delivered_at FROM billing_seat_outbox WHERE membership_ref=$1",
        [String(f.billing.state.admitCalls[0]!.membershipRef)],
      );
      assert.ok(outbox.rows[0]?.delivered_at);
    } finally {
      await f.close();
    }
  },
);

async function waitAgencyUntil(
  check: () => Promise<boolean> | boolean,
  timeoutMs = 3000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("condition was not met before timeout");
}
async function waitAgencyBriefly(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

test(
  "Vessel delayed acceptance admission racing staff removal converges to a released seat",
  { skip: !process.env.TENANT_TEST_DATABASE_URL },
  async () => {
    const f = await appFor({ billingUrl: "http://unused", seatLimit: 2 });
    try {
      const added = await inject(
        f.app,
        "POST",
        "/api/workspace/staff",
        f.staffCookie,
        { email: "race-staff@agency.test", name: "Race Staff", role: "admin" },
      );
      assert.equal(added.statusCode, 201, added.body);
      const staffId = added.json().staff.id as string;
      const activationUrl = added.json().invite.activationUrl as string;
      const token = new URL(activationUrl).searchParams.get("token")!;
      const membershipRef = String(f.billing.state.admitCalls[0]!.membershipRef);
      let admitArrived!: () => void;
      const arrived = new Promise<void>((resolve) => {
        admitArrived = resolve;
      });
      let admitGate!: () => void;
      const gate = new Promise<void>((resolve) => {
        admitGate = resolve;
      });
      f.billing.state.onAdmit = async (body) => {
        if (body.membershipRef === membershipRef && body.status === "active") {
          admitArrived();
          await gate;
        }
      };
      const acceptPromise = f.app.inject({
        method: "POST",
        url: "/api/auth/accept-admin-invite",
        payload: { token, password: "fixture password 123" },
      });
      await arrived;
      const removePromise = inject(
        f.app,
        "DELETE",
        `/api/workspace/staff/${staffId}`,
        f.staffCookie,
      );
      await Promise.race([
        waitAgencyUntil(async () => {
          if (
            !f.billing.state.releaseCalls.some(
              (call) => call.membershipRef === membershipRef,
            )
          )
            return false;
          const key = `alpha:${membershipRef}`;
          return f.billing.state.memberships.get(key)?.status === "released";
        }),
        waitAgencyBriefly(250),
      ]);
      admitGate();
      const [accepted, removed] = await Promise.all([
        acceptPromise,
        removePromise,
      ]);
      assert.equal(removed.statusCode, 200, removed.body);
      assert.equal(accepted.statusCode, 200, accepted.body);
      const local = await f.pool.query(
        "SELECT 1 FROM tenant_users WHERE id=$1",
        [staffId],
      );
      assert.equal(local.rowCount, 0);
      const outbox = await f.pool.query<{
        action: string;
        delivered_at: Date | null;
      }>(
        "SELECT action, delivered_at FROM billing_seat_outbox WHERE membership_ref=$1",
        [membershipRef],
      );
      assert.equal(outbox.rows[0]?.action, "release");
      assert.ok(outbox.rows[0]?.delivered_at);
      const membership = f.billing.state.memberships.get(
        `alpha:${membershipRef}`,
      );
      assert.ok(!membership || membership.status === "released");
      assert.equal(
        [...f.billing.state.holders.values()].filter(
          (holder) => holder.status === "active",
        ).length,
        0,
      );
      const admitCall = f.billing.state.admitCalls.find(
        (call) =>
          call.membershipRef === membershipRef && call.status === "active",
      );
      const releaseCall = f.billing.state.releaseCalls.find(
        (call) => call.membershipRef === membershipRef,
      );
      assert.ok(admitCall);
      assert.ok(releaseCall);
      assert.ok(
        Number(releaseCall.revision) > Number(admitCall.revision),
        `release revision ${String(releaseCall.revision)} must follow admit revision ${String(admitCall.revision)}`,
      );
    } finally {
      f.billing.state.onAdmit = null;
      await f.close();
    }
  },
);

test(
  "Vessel outdated release cannot override a later active staff readmission",
  { skip: !process.env.TENANT_TEST_DATABASE_URL },
  async () => {
    const f = await appFor({ billingUrl: "http://unused", seatLimit: 2 });
    try {
      const context = { pool: f.pool, config: f.config };
      const membershipRef = "agency:staff:alpha:staff-owner";
      await enqueueAgencySeatAdmission(context, f.pool, {
        tenantId: "alpha",
        membershipRef,
        status: "active",
        role: "owner",
        sourceId: "staff-owner",
      });
      const first = await settleAgencyStaffSeat(context, "alpha", "staff-owner");
      assert.equal(first.state, "admitted", JSON.stringify(first));
      let releaseArrived!: () => void;
      const arrived = new Promise<void>((resolve) => {
        releaseArrived = resolve;
      });
      let releaseGate!: () => void;
      const gate = new Promise<void>((resolve) => {
        releaseGate = resolve;
      });
      f.billing.state.onRelease = async (body) => {
        if (body.membershipRef === membershipRef) {
          releaseArrived();
          await gate;
        }
      };
      await enqueueAgencySeatRelease(context, f.pool, {
        tenantId: "alpha",
        membershipRef,
        reason: "member_removed",
        sourceId: "staff-owner",
      });
      const releasePromise = processAgencySeatOutbox(context, {
        membershipRef,
      });
      await arrived;
      const readmitPromise = (async () => {
        await enqueueAgencySeatAdmission(context, f.pool, {
          tenantId: "alpha",
          membershipRef,
          status: "active",
          role: "owner",
          sourceId: "staff-owner",
        });
        return settleAgencyStaffSeat(context, "alpha", "staff-owner");
      })();
      await Promise.race([
        waitAgencyUntil(async () =>
          f.billing.state.admitCalls.some(
            (call) =>
              call.membershipRef === membershipRef &&
              call.status === "active" &&
              typeof call.revision === "number" &&
              call.revision >= 3,
          ),
        ),
        waitAgencyBriefly(250),
      ]);
      releaseGate();
      const [, readmitOutcome] = await Promise.all([
        releasePromise,
        readmitPromise,
      ]);
      assert.equal(readmitOutcome.state, "admitted");
      const outbox = await f.pool.query<{
        action: string;
        delivered_at: Date | null;
      }>(
        "SELECT action, delivered_at FROM billing_seat_outbox WHERE membership_ref=$1",
        [membershipRef],
      );
      assert.equal(outbox.rows[0]?.action, "admit");
      assert.ok(outbox.rows[0]?.delivered_at);
      const membership = f.billing.state.memberships.get(
        `alpha:${membershipRef}`,
      );
      assert.equal(membership?.status, "active");
      const holder = f.billing.state.holders.get(membership?.holderId ?? "");
      assert.equal(holder?.status, "active");
      const releaseCall = f.billing.state.releaseCalls.find(
        (call) => call.membershipRef === membershipRef,
      );
      const latestAdmit = [...f.billing.state.admitCalls]
        .reverse()
        .find(
          (call) =>
            call.membershipRef === membershipRef && call.status === "active",
        );
      assert.ok(releaseCall);
      assert.ok(latestAdmit);
      assert.ok(
        Number(latestAdmit.revision) > Number(releaseCall.revision),
        `readmit revision ${String(latestAdmit.revision)} must follow release revision ${String(releaseCall.revision)}`,
      );
    } finally {
      f.billing.state.onRelease = null;
      await f.close();
    }
  },
);

test(
  "Vessel pending accepted staff cannot authorize access and background denial restores the invitation",
  { skip: !process.env.TENANT_TEST_DATABASE_URL },
  async () => {
    const f = await appFor({ billingUrl: "http://unused", seatLimit: 2 });
    try {
      const added = await inject(
        f.app,
        "POST",
        "/api/workspace/staff",
        f.staffCookie,
        { email: "crash-staff@agency.test", name: "Crash Staff", role: "admin" },
      );
      assert.equal(added.statusCode, 201, added.body);
      const staffId = added.json().staff.id as string;
      const activationUrl = added.json().invite.activationUrl as string;
      const membershipRef = String(f.billing.state.admitCalls[0]!.membershipRef);
      const invite = await f.pool.query<{ id: string }>(
        "SELECT id FROM tenant_user_invites WHERE tenant_user_id=$1",
        [staffId],
      );
      const inviteId = invite.rows[0]!.id;
      const crashSession = `crash-session-${staffId}`;
      const client = await f.pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(
          "UPDATE tenant_user_invites SET accepted_at=NOW(), updated_at=NOW() WHERE id=$1",
          [inviteId],
        );
        await client.query(
          "UPDATE tenant_users SET status='active', updated_at=NOW() WHERE id=$1",
          [staffId],
        );
        await client.query(
          `INSERT INTO tenant_sessions(id,workspace_id,tenant_user_id,token_hash,expires_at)
           VALUES($1,'alpha',$2,$3,NOW()+INTERVAL '1 hour')`,
          [`session-${staffId}`, staffId, tokenHash(crashSession)],
        );
        await client.query(
          `UPDATE billing_seat_outbox
              SET action='admit', status='active', revision=revision+1,
                  attempts=0, next_attempt_at=NOW(), delivered_at=NULL,
                  last_error=NULL, metadata=metadata || jsonb_build_object('acceptedInviteId',$2::text),
                  updated_at=NOW()
            WHERE tenant_id='alpha' AND membership_ref=$1`,
          [membershipRef, inviteId],
        );
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
      const crashCookie = `${f.config.session_cookie_name}=${crashSession}`;
      const denied = await inject(
        f.app,
        "GET",
        "/api/workspace/staff",
        crashCookie,
      );
      assert.ok(
        denied.statusCode === 401 || denied.statusCode === 403,
        denied.body,
      );
      f.billing.state.forceLimitRefs.add(membershipRef);
      const context = { pool: f.pool, config: f.config };
      await processAgencySeatOutbox(context, { membershipRef });
      const user = await f.pool.query<{ status: string }>(
        "SELECT status FROM tenant_users WHERE id=$1",
        [staffId],
      );
      assert.equal(user.rows[0]?.status, "pending");
      const inviteState = await f.pool.query<{ accepted_at: Date | null }>(
        "SELECT accepted_at FROM tenant_user_invites WHERE id=$1",
        [inviteId],
      );
      assert.equal(inviteState.rows[0]?.accepted_at, null);
      const outbox = await f.pool.query<{
        action: string;
        status: string;
        delivered_at: Date | null;
      }>(
        "SELECT action, status, delivered_at FROM billing_seat_outbox WHERE membership_ref=$1",
        [membershipRef],
      );
      assert.equal(outbox.rows[0]?.action, "admit");
      assert.equal(outbox.rows[0]?.status, "pending");
      assert.equal(outbox.rows[0]?.delivered_at, null);
      const sessions = await f.pool.query(
        "SELECT 1 FROM tenant_sessions WHERE tenant_user_id=$1",
        [staffId],
      );
      assert.equal(sessions.rowCount, 0);
      assert.notEqual(
        f.billing.state.memberships.get(`alpha:${membershipRef}`)?.status,
        "active",
      );
    } finally {
      await f.close();
    }
  },
);
