import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import pg from "pg";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { readConfig } from "../src/config.js";
import { registerOrganizationRoutes } from "../src/routes/orgs.js";
import {
  enqueueGrowthSeatAdmission,
  enqueueGrowthSeatRelease,
  processGrowthSeatOutbox,
  reconcileGrowthSeats,
} from "../src/services/seat-admission.js";

const databaseUrl = process.env.CORE_ORGS_TEST_DATABASE_URL ?? process.env.TENANT_TEST_DATABASE_URL;
const skip = databaseUrl
  ? false
  : "Set CORE_ORGS_TEST_DATABASE_URL or TENANT_TEST_DATABASE_URL to a disposable PostgreSQL database";

const BILLING_SECRET = "growth-seat-route-billing-secret-000000000000";
const SNAPSHOT_SECRET = "growth-seat-route-snapshot-secret-00000000000";

function sessionHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

async function startBilling(limit: number) {
  const state = {
    admitCalls: [] as Array<Record<string, unknown>>,
    releaseCalls: [] as Array<Record<string, unknown>>,
    holders: new Map<string, { id: string; email: string | null; status: "active" | "released" }>(),
    memberships: new Map<string, { id: string; holderId: string; status: "active" | "pending" | "released" }>(),
    revisions: new Map<string, { revision: number; action: "admit" | "release" }>(),
    forceLimitRefs: new Set<string>(),
    onAdmit: null as null | ((body: Record<string, unknown>) => Promise<void> | void),
    onRelease: null as null | ((body: Record<string, unknown>) => Promise<void> | void),
    failAdmit: false,
    failRelease: false,
  };
  const keyFor = (identity: Record<string, unknown>) =>
    identity.issuer && identity.subject
      ? `ory:${String(identity.issuer)}:${String(identity.subject)}`
      : `email:${String(identity.email ?? "").toLowerCase()}`;
  const used = () =>
    [...state.holders.values()].filter((holder) => holder.status === "active").length;
  const findHolder = (identity: Record<string, unknown>) => {
    const key = keyFor(identity);
    const direct = state.holders.get(key);
    if (direct) return direct;
    const email = typeof identity.email === "string" ? identity.email.toLowerCase() : null;
    if (!email) return undefined;
    return [...state.holders.values()].find((holder) => holder.email === email);
  };
  const server: Server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const chunks: Buffer[] = [];
    if (request.method !== "GET" && request.method !== "HEAD")
      for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const body = Buffer.concat(chunks).toString("utf8")
      ? (JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>)
      : {};
    const send = (value: unknown, status = 200) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(value));
    };
    if (url.pathname === "/internal/seats/admit") {
      if (state.failAdmit) return send({ error: "billing service unavailable" }, 503);
      state.admitCalls.push(body);
      if (state.onAdmit) await state.onAdmit(body);
      const ref = String(body.membershipRef ?? "");
      const identity = (body.identity ?? {}) as Record<string, unknown>;
      const status = body.status === "pending" ? "pending" : "active";
      const revision =
        typeof body.revision === "number" ? body.revision : null;
      const held = state.revisions.get(ref);
      if (revision !== null && held) {
        if (held.revision > revision)
          return send({
            admitted: false,
            replayed: false,
            stale: true,
            seatId: null,
            identityKey: keyFor(identity),
            membershipId: null,
            status: null,
            limit: String(limit),
            used: String(used()),
            remaining: "0",
            rejectionReason: null,
          });
        if (held.revision === revision && held.action !== "admit")
          return send({ error: "seat revision conflict" }, 409);
      }
      if (state.forceLimitRefs.has(ref) && status === "active")
        return send({
          admitted: false,
          replayed: false,
          seatId: null,
          identityKey: keyFor(identity),
          membershipId: null,
          status: null,
          limit: String(limit),
          used: String(limit),
          remaining: "0",
          rejectionReason: "limit_exceeded",
        });
      const existing = state.memberships.get(ref);
      let holder = existing
        ? state.holders.get(existing.holderId)
        : findHolder(identity);
      if (!holder) {
        if (used() >= limit)
          return send({
            admitted: false,
            replayed: false,
            seatId: null,
            identityKey: keyFor(identity),
            membershipId: null,
            status: null,
            limit: String(limit),
            used: String(used()),
            remaining: "0",
            rejectionReason: "limit_exceeded",
          });
        const id = keyFor(identity);
        holder = {
          id,
          email: typeof identity.email === "string" ? identity.email.toLowerCase() : null,
          status: "active",
        };
        state.holders.set(id, holder);
      } else if (holder.status === "released") {
        if (used() >= limit)
          return send({
            admitted: false,
            replayed: false,
            seatId: null,
            identityKey: holder.id,
            membershipId: null,
            status: null,
            limit: String(limit),
            used: String(used()),
            remaining: "0",
            rejectionReason: "limit_exceeded",
          });
        holder.status = "active";
      }
      const membership = {
        id: existing?.id ?? `smem_${state.memberships.size + 1}`,
        holderId: holder.id,
        status,
      };
      state.memberships.set(ref, membership);
      if (revision !== null)
        state.revisions.set(ref, { revision, action: "admit" });
      return send({
        admitted: true,
        replayed: existing?.status === status,
        seatId: holder.id,
        identityKey: keyFor(identity),
        membershipId: membership.id,
        status,
        limit: String(limit),
        used: String(used()),
        remaining: String(Math.max(0, limit - used())),
        rejectionReason: null,
      });
    }
    if (url.pathname === "/internal/seats/release") {
      if (state.failRelease) return send({ error: "billing service unavailable" }, 503);
      state.releaseCalls.push(body);
      if (state.onRelease) await state.onRelease(body);
      const ref = String(body.membershipRef ?? "");
      const revision =
        typeof body.revision === "number" ? body.revision : null;
      const held = state.revisions.get(ref);
      if (revision !== null && held) {
        if (held.revision > revision) {
          const current = state.memberships.get(ref);
          return send({
            released: false,
            replayed: false,
            stale: true,
            seatId: current?.holderId ?? null,
            membershipId: current?.id ?? null,
            membershipStatus: current?.status ?? "released",
            seatReleased: false,
            limit: String(limit),
            used: String(used()),
            remaining: String(Math.max(0, limit - used())),
          });
        }
        if (held.revision === revision && held.action !== "release")
          return send({ error: "seat revision conflict" }, 409);
      }
      const existing = state.memberships.get(ref);
      if (!existing) {
        if (revision !== null)
          state.revisions.set(ref, { revision, action: "release" });
        return send({
          released: false,
          replayed: true,
          seatId: null,
          membershipId: null,
          membershipStatus: "released",
          seatReleased: false,
          limit: String(limit),
          used: String(used()),
          remaining: String(Math.max(0, limit - used())),
        });
      }
      const replayed = existing.status === "released";
      existing.status = "released";
      const stillActive = [...state.memberships.values()].some(
        (membership) =>
          membership.holderId === existing.holderId &&
          membership.status !== "released",
      );
      const holder = state.holders.get(existing.holderId);
      if (holder && !stillActive) holder.status = "released";
      if (revision !== null)
        state.revisions.set(ref, { revision, action: "release" });
      return send({
        released: !replayed,
        replayed,
        seatId: existing.holderId,
        membershipId: existing.id,
        membershipStatus: "released",
        seatReleased: !stillActive,
        limit: String(limit),
        used: String(used()),
        remaining: String(Math.max(0, limit - used())),
      });
    }
    response.statusCode = 404;
    response.end(JSON.stringify({ error: "not found" }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${address.port}`,
    state,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function startMailSink() {
  const messages: Array<{ Text: string }> = [];
  const server: Server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    request.on("end", () => {
      messages.push(JSON.parse(Buffer.concat(chunks).toString("utf8")) as { Text: string });
      response.writeHead(200, { "content-type": "application/json" });
      response.end("{}");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${address.port}`,
    messages,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

test(
  "Growth organization routes admit owners and pending invitations, accept without increasing seats, and release on removal or revoke",
  { skip },
  async () => {
    const suffix = randomUUID().replaceAll("-", "").slice(0, 10);
    const admin = new pg.Pool({ connectionString: databaseUrl! });
    const schema = `growth_seats_${suffix}`;
    await admin.query(`CREATE SCHEMA "${schema}"`);
    const pool = new pg.Pool({
      connectionString: databaseUrl!,
      options: `-c search_path=${schema} -c timezone=UTC`,
    });
    const billing = await startBilling(2);
    const mail = await startMailSink();
    const saved = new Map(
      ["BILLING_SERVICE_URL", "BILLING_SERVICE_SECRET", "BILLING_SNAPSHOT_SECRET"].map(
        (key) => [key, process.env[key]],
      ),
    );
    process.env.BILLING_SERVICE_URL = billing.url;
    process.env.BILLING_SERVICE_SECRET = BILLING_SECRET;
    process.env.BILLING_SNAPSHOT_SECRET = SNAPSHOT_SECRET;
    let app: FastifyInstance | undefined;
    try {
      await pool.query(`CREATE TYPE "OrgRole" AS ENUM('OWNER','ADMIN','MEMBER')`);
      await pool.query(`CREATE TABLE "User"(
        id text PRIMARY KEY,name text,email text,phone text,image text,"emailVerified" timestamp,
        password text,"createdAt" timestamp,"updatedAt" timestamp
      )`);
      await pool.query(`CREATE TABLE "ExternalIdentity"(
        issuer text NOT NULL,subject text NOT NULL,"userId" text NOT NULL,
        PRIMARY KEY (issuer,subject), UNIQUE("userId")
      )`);
      await pool.query(`CREATE TABLE "Session"(
        id text PRIMARY KEY,"userId" text NOT NULL,"sessionToken" text NOT NULL,
        "refreshToken" text NOT NULL,"identityCheckedAt" timestamp NOT NULL,
        "providerRefreshedAt" timestamp NOT NULL,expires timestamp NOT NULL,
        "lastActivityAt" timestamp NOT NULL
      )`);
      await pool.query(`CREATE TABLE "Organization"(
        id text PRIMARY KEY,name text,slug text UNIQUE,logo text,"ownerId" text,
        "reportingTimezone" text,"createdAt" timestamp,"updatedAt" timestamp
      )`);
      await pool.query(`CREATE TABLE "OrganizationMember"(
        id text PRIMARY KEY,"orgId" text,"userId" text,role "OrgRole",
        "joinedAt" timestamp,"createdAt" timestamp,"updatedAt" timestamp,
        UNIQUE("orgId","userId")
      )`);
      await pool.query(`CREATE TABLE "OrganizationInvitation"(
        id text PRIMARY KEY,"orgId" text,email text,role "OrgRole",
        "tokenHash" text,"invitedById" text,"expiresAt" timestamp,
        "acceptedAt" timestamp,"revokedAt" timestamp,
        "createdAt" timestamp,"updatedAt" timestamp
      )`);
      await pool.query(`CREATE TABLE analytics_outbox(
        outbox_id text PRIMARY KEY,source_service text,source_domain text,
        source_stream_key text,record_category text,record_id text,
        contract_name text,schema_version integer,scope_kind text,
        scope_external_id text,idempotency_key text,envelope jsonb,
        payload_hash text,source_sequence bigserial,
        UNIQUE(source_service,record_category,record_id)
      )`);
      await pool.query(`CREATE TABLE "BillingSeatOutbox"(
        id text PRIMARY KEY,"tenantId" text NOT NULL,"membershipRef" text NOT NULL,
        action text NOT NULL CHECK (action IN ('admit','release')),
        status text NOT NULL CHECK (status IN ('active','pending')),role text,
        "sourceType" text NOT NULL CHECK ("sourceType" IN ('member','invitation')),
        "sourceId" text NOT NULL,reason text,metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
        revision integer NOT NULL DEFAULT 1,attempts integer NOT NULL DEFAULT 0,
        "nextAttemptAt" timestamptz NOT NULL DEFAULT now(),"deliveredAt" timestamptz,
        "lastError" text,"createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),UNIQUE("tenantId","membershipRef")
      )`);
      await pool.query(
        await readFile(
          new URL(
            "../../database/prisma/migrations/20261023170000_growth_agent_setup/migration.sql",
            import.meta.url,
          ),
          "utf8",
        ),
      );
      const ownerToken = `owner-${suffix}`;
      const inviteeToken = `invitee-${suffix}`;
      await pool.query(
        `INSERT INTO "User"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES
           ('owner-user','Owner','owner@example.test',NOW(),NOW(),NOW()),
           ('invitee-user','Invitee','invitee@example.test',NOW(),NOW(),NOW())`,
      );
      await pool.query(
        `INSERT INTO "ExternalIdentity"(issuer,subject,"userId") VALUES
           ('https://id.kasitek.test','sub-owner','owner-user'),
           ('https://id.kasitek.test','sub-invitee','invitee-user')`,
      );
      for (const [id, userId, token] of [
        ["owner-session", "owner-user", ownerToken],
        ["invitee-session", "invitee-user", inviteeToken],
      ] as const) {
        await pool.query(
          `INSERT INTO "Session"(id,"userId","sessionToken","refreshToken","identityCheckedAt","providerRefreshedAt",expires,"lastActivityAt")
           VALUES($1,$2,$3,'refresh',NOW(),NOW(),NOW()+INTERVAL '1 day',NOW())`,
          [id, userId, sessionHash(token)],
        );
      }
      const config = readConfig({
        DATABASE_URL: databaseUrl!,
        FRONTEND_URL: "http://localhost:3000",
        LOG_LEVEL: "silent",
        LOCAL_MAILPIT_URL: mail.url,
      });
      app = await buildApp({ pool, config }, [registerOrganizationRoutes]);
      const call = (
        method: "GET" | "POST" | "DELETE",
        url: string,
        token: string,
        payload?: unknown,
      ) =>
        app!.inject({
          method,
          url,
          headers: {
            cookie: `kasitek_session=${token}`,
            origin: "http://localhost:3000",
          },
          ...(payload === undefined ? {} : { payload }),
        });

      const created = await call("POST", "/api/orgs", ownerToken, {
        name: "Seat Org",
        slug: "seat-org",
        logo: null,
      });
      assert.equal(created.statusCode, 201, created.body);
      const orgId = created.json().org.id as string;
      assert.equal(billing.state.admitCalls.length, 1);
      assert.equal(
        billing.state.admitCalls[0]!.membershipRef,
        `growth:member:${orgId}:owner-user`,
      );
      assert.equal(billing.state.admitCalls[0]!.status, "active");
      assert.deepEqual(billing.state.admitCalls[0]!.identity, {
        issuer: "https://id.kasitek.test",
        subject: "sub-owner",
        email: "owner@example.test",
      });
      assert.equal(billing.state.holders.size, 1);

      const invited = await call("POST", `/api/orgs/${orgId}/invitations`, ownerToken, {
        email: "invitee@example.test",
        role: "MEMBER",
      });
      assert.equal(invited.statusCode, 201, invited.body);
      const invitationId = invited.json().invitation.id as string;
      assert.equal(billing.state.admitCalls.length, 2);
      assert.equal(
        billing.state.admitCalls[1]!.membershipRef,
        `growth:invitation:${invitationId}`,
      );
      assert.equal(billing.state.admitCalls[1]!.status, "pending");
      assert.equal(billing.state.holders.size, 2);
      const inviteText = mail.messages.at(-1)!.Text;
      const inviteToken = inviteText.match(/\/invite\/([A-Za-z0-9_-]+)/)?.[1];
      assert.ok(inviteToken);

      const overCap = await call("POST", `/api/orgs/${orgId}/invitations`, ownerToken, {
        email: "third@example.test",
        role: "MEMBER",
      });
      assert.equal(overCap.statusCode, 403, overCap.body);
      assert.match(overCap.body, /seats limit/i);
      const thirdInvite = await pool.query(
        `SELECT 1 FROM "OrganizationInvitation" WHERE "orgId"=$1 AND email='third@example.test'`,
        [orgId],
      );
      assert.equal(thirdInvite.rowCount, 0);
      assert.equal(billing.state.holders.size, 2);

      const accepted = await call(
        "POST",
        `/api/invitations/${inviteToken}/accept`,
        inviteeToken,
      );
      assert.equal(accepted.statusCode, 200, accepted.body);
      const activeCall = billing.state.admitCalls.find(
        (entry) =>
          entry.membershipRef === `growth:member:${orgId}:invitee-user` &&
          entry.status === "active",
      );
      assert.ok(activeCall);
      assert.deepEqual(activeCall!.identity, {
        issuer: "https://id.kasitek.test",
        subject: "sub-invitee",
        email: "invitee@example.test",
      });
      assert.equal(billing.state.holders.size, 2);
      assert.ok(
        billing.state.releaseCalls.some(
          (entry) =>
            entry.membershipRef === `growth:invitation:${invitationId}`,
        ),
      );

      const removed = await call(
        "DELETE",
        `/api/orgs/${orgId}/members/invitee-user`,
        ownerToken,
      );
      assert.equal(removed.statusCode, 200, removed.body);
      assert.ok(
        billing.state.releaseCalls.some(
          (entry) =>
            entry.membershipRef === `growth:member:${orgId}:invitee-user`,
        ),
      );
      assert.equal(
        [...billing.state.holders.values()].filter(
          (holder) => holder.status === "active",
        ).length,
        1,
      );

      const secondInvite = await call(
        "POST",
        `/api/orgs/${orgId}/invitations`,
        ownerToken,
        { email: "replacement@example.test", role: "MEMBER" },
      );
      assert.equal(secondInvite.statusCode, 201, secondInvite.body);
      const replacementId = secondInvite.json().invitation.id as string;
      const revoked = await call(
        "DELETE",
        `/api/orgs/${orgId}/invitations/${replacementId}`,
        ownerToken,
      );
      assert.equal(revoked.statusCode, 200, revoked.body);
      assert.ok(
        billing.state.releaseCalls.some(
          (entry) => entry.membershipRef === `growth:invitation:${replacementId}`,
        ),
      );
      assert.equal(
        [...billing.state.holders.values()].filter(
          (holder) => holder.status === "active",
        ).length,
        1,
      );
    } finally {
      await app?.close().catch(() => undefined);
      await billing.close();
      await mail.close();
      for (const [key, value] of saved) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      await pool.end().catch(() => undefined);
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
      await admin.end().catch(() => undefined);
    }
  },
);

async function setupGrowthSeatFixture(limit: number) {
  const suffix = randomUUID().replaceAll("-", "").slice(0, 10);
  const admin = new pg.Pool({ connectionString: databaseUrl! });
  const schema = `growth_recovery_${suffix}`;
  await admin.query(`CREATE SCHEMA "${schema}"`);
  const pool = new pg.Pool({
    connectionString: databaseUrl!,
    options: `-c search_path=${schema} -c timezone=UTC`,
  });
  const billing = await startBilling(limit);
  const mail = await startMailSink();
  const saved = new Map(
    ["BILLING_SERVICE_URL", "BILLING_SERVICE_SECRET", "BILLING_SNAPSHOT_SECRET"].map(
      (key) => [key, process.env[key]],
    ),
  );
  process.env.BILLING_SERVICE_URL = billing.url;
  process.env.BILLING_SERVICE_SECRET = BILLING_SECRET;
  process.env.BILLING_SNAPSHOT_SECRET = SNAPSHOT_SECRET;
  let app: FastifyInstance | undefined;
  try {
    await pool.query(`CREATE TYPE "OrgRole" AS ENUM('OWNER','ADMIN','MEMBER')`);
    await pool.query(`CREATE TABLE "User"(
      id text PRIMARY KEY,name text,email text,phone text,image text,"emailVerified" timestamp,
      password text,"createdAt" timestamp,"updatedAt" timestamp
    )`);
    await pool.query(`CREATE TABLE "ExternalIdentity"(
      issuer text NOT NULL,subject text NOT NULL,"userId" text NOT NULL,
      PRIMARY KEY (issuer,subject), UNIQUE("userId")
    )`);
    await pool.query(`CREATE TABLE "Session"(
      id text PRIMARY KEY,"userId" text NOT NULL,"sessionToken" text NOT NULL,
      "refreshToken" text NOT NULL,"identityCheckedAt" timestamp NOT NULL,
      "providerRefreshedAt" timestamp NOT NULL,expires timestamp NOT NULL,
      "lastActivityAt" timestamp NOT NULL
    )`);
    await pool.query(`CREATE TABLE "Organization"(
      id text PRIMARY KEY,name text,slug text UNIQUE,logo text,"ownerId" text,
      "reportingTimezone" text,"createdAt" timestamp,"updatedAt" timestamp
    )`);
    await pool.query(`CREATE TABLE "OrganizationMember"(
      id text PRIMARY KEY,"orgId" text,"userId" text,role "OrgRole",
      "joinedAt" timestamp,"createdAt" timestamp,"updatedAt" timestamp,
      UNIQUE("orgId","userId")
    )`);
    await pool.query(`CREATE TABLE "OrganizationInvitation"(
      id text PRIMARY KEY,"orgId" text,email text,role "OrgRole",
      "tokenHash" text,"invitedById" text,"expiresAt" timestamp,
      "acceptedAt" timestamp,"revokedAt" timestamp,
      "createdAt" timestamp,"updatedAt" timestamp
    )`);
    await pool.query(`CREATE TABLE analytics_outbox(
      outbox_id text PRIMARY KEY,source_service text,source_domain text,
      source_stream_key text,record_category text,record_id text,
      contract_name text,schema_version integer,scope_kind text,
      scope_external_id text,idempotency_key text,envelope jsonb,
      payload_hash text,source_sequence bigserial,
      UNIQUE(source_service,record_category,record_id)
    )`);
    await pool.query(`CREATE TABLE "BillingSeatOutbox"(
      id text PRIMARY KEY,"tenantId" text NOT NULL,"membershipRef" text NOT NULL,
      action text NOT NULL CHECK (action IN ('admit','release')),
      status text NOT NULL CHECK (status IN ('active','pending')),role text,
      "sourceType" text NOT NULL CHECK ("sourceType" IN ('member','invitation')),
      "sourceId" text NOT NULL,reason text,metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
      revision integer NOT NULL DEFAULT 1,attempts integer NOT NULL DEFAULT 0,
      "nextAttemptAt" timestamptz NOT NULL DEFAULT now(),"deliveredAt" timestamptz,
      "lastError" text,"createdAt" timestamptz NOT NULL DEFAULT now(),
      "updatedAt" timestamptz NOT NULL DEFAULT now(),UNIQUE("tenantId","membershipRef")
    )`);
    await pool.query(
      await readFile(
        new URL(
          "../../database/prisma/migrations/20261023170000_growth_agent_setup/migration.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    const ownerToken = `owner-${suffix}`;
    const inviteeToken = `invitee-${suffix}`;
    await pool.query(
      `INSERT INTO "User"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES
         ('owner-user','Owner','owner@example.test',NOW(),NOW(),NOW()),
         ('invitee-user','Invitee','invitee@example.test',NOW(),NOW(),NOW())`,
    );
    await pool.query(
      `INSERT INTO "ExternalIdentity"(issuer,subject,"userId") VALUES
         ('https://id.kasitek.test','sub-owner','owner-user'),
         ('https://id.kasitek.test','sub-invitee','invitee-user')`,
    );
    for (const [id, userId, token] of [
      ["owner-session", "owner-user", ownerToken],
      ["invitee-session", "invitee-user", inviteeToken],
    ] as const) {
      await pool.query(
        `INSERT INTO "Session"(id,"userId","sessionToken","refreshToken","identityCheckedAt","providerRefreshedAt",expires,"lastActivityAt")
         VALUES($1,$2,$3,'refresh',NOW(),NOW(),NOW()+INTERVAL '1 day',NOW())`,
        [id, userId, sessionHash(token)],
      );
    }
    const config = readConfig({
      DATABASE_URL: databaseUrl!,
      FRONTEND_URL: "http://localhost:3000",
      LOG_LEVEL: "silent",
      LOCAL_MAILPIT_URL: mail.url,
    });
    app = await buildApp({ pool, config }, [registerOrganizationRoutes]);
    const call = (
      method: "GET" | "POST" | "DELETE",
      url: string,
      token: string,
      payload?: unknown,
    ) =>
      app!.inject({
        method,
        url,
        headers: {
          cookie: `kasitek_session=${token}`,
          origin: "http://localhost:3000",
        },
        ...(payload === undefined ? {} : { payload }),
      });
    const cleanup = async () => {
      await app?.close().catch(() => undefined);
      await billing.close();
      await mail.close();
      for (const [key, value] of saved) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      await pool.end().catch(() => undefined);
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
      await admin.end().catch(() => undefined);
    };
    return {
      pool,
      billing,
      mail,
      call,
      ownerToken,
      inviteeToken,
      schema,
      databaseUrl: databaseUrl!,
      cleanup,
    };
  } catch (error) {
    await app?.close().catch(() => undefined);
    await billing.close();
    await mail.close();
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await pool.end().catch(() => undefined);
    await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    await admin.end().catch(() => undefined);
    throw error;
  }
}

test(
  "member removal commits locally, retries a failed seat release and frees the seat",
  { skip },
  async () => {
    const f = await setupGrowthSeatFixture(2);
    try {
      const created = await f.call("POST", "/api/orgs", f.ownerToken, {
        name: "Recovery Org",
        slug: "recovery-org",
        logo: null,
      });
      assert.equal(created.statusCode, 201, created.body);
      const orgId = created.json().org.id as string;
      const invited = await f.call("POST", `/api/orgs/${orgId}/invitations`, f.ownerToken, {
        email: "invitee@example.test",
        role: "MEMBER",
      });
      assert.equal(invited.statusCode, 201, invited.body);
      const inviteText = f.mail.messages.at(-1)!.Text;
      const inviteToken = inviteText.match(/\/invite\/([A-Za-z0-9_-]+)/)?.[1];
      assert.ok(inviteToken);
      const accepted = await f.call(
        "POST",
        `/api/invitations/${inviteToken}/accept`,
        f.inviteeToken,
      );
      assert.equal(accepted.statusCode, 200, accepted.body);
      const memberRef = `growth:member:${orgId}:invitee-user`;

      f.billing.state.failRelease = true;
      const removed = await f.call(
        "DELETE",
        `/api/orgs/${orgId}/members/invitee-user`,
        f.ownerToken,
      );
      assert.equal(removed.statusCode, 200, removed.body);
      const member = await f.pool.query(
        `SELECT 1 FROM "OrganizationMember" WHERE "orgId"=$1 AND "userId"='invitee-user'`,
        [orgId],
      );
      assert.equal(member.rowCount, 0);
      const pending = await f.pool.query<{ delivered_at: Date | null; attempts: number }>(
        `SELECT "deliveredAt" AS delivered_at, attempts FROM "BillingSeatOutbox"
          WHERE "membershipRef"=$1`,
        [memberRef],
      );
      assert.equal(pending.rows[0]?.delivered_at, null);
      assert.ok((pending.rows[0]?.attempts ?? 0) >= 1);
      assert.equal(
        [...f.billing.state.holders.values()].filter((holder) => holder.status === "active").length,
        2,
      );

      f.billing.state.failRelease = false;
      await f.pool.query(
        `UPDATE "BillingSeatOutbox" SET "nextAttemptAt"=NOW() WHERE "membershipRef"=$1`,
        [memberRef],
      );
      await processGrowthSeatOutbox(f.pool, { membershipRef: memberRef });
      assert.ok(
        f.billing.state.releaseCalls.some(
          (entry) => entry.membershipRef === memberRef && entry.reason === "member_removed",
        ),
      );
      assert.equal(
        [...f.billing.state.holders.values()].filter((holder) => holder.status === "active").length,
        1,
      );
    } finally {
      await f.cleanup();
    }
  },
);

test(
  "expired invitations release only their pending seat and leave active members admitted",
  { skip },
  async () => {
    const f = await setupGrowthSeatFixture(2);
    try {
      const created = await f.call("POST", "/api/orgs", f.ownerToken, {
        name: "Expiry Org",
        slug: "expiry-org",
        logo: null,
      });
      assert.equal(created.statusCode, 201, created.body);
      const orgId = created.json().org.id as string;
      const invited = await f.call("POST", `/api/orgs/${orgId}/invitations`, f.ownerToken, {
        email: "invitee@example.test",
        role: "MEMBER",
      });
      assert.equal(invited.statusCode, 201, invited.body);
      const invitationId = invited.json().invitation.id as string;
      await f.pool.query(
        `UPDATE "OrganizationInvitation" SET "expiresAt"=NOW()-INTERVAL '1 hour' WHERE id=$1`,
        [invitationId],
      );
      const result = await reconcileGrowthSeats(f.pool);
      assert.equal(result.expiredInvitations, 1);
      assert.ok(
        f.billing.state.releaseCalls.some(
          (entry) =>
            entry.membershipRef === `growth:invitation:${invitationId}` &&
            entry.reason === "invitation_expired",
        ),
      );
      const invite = await f.pool.query<{ revoked_at: Date | null }>(
        `SELECT "revokedAt" AS revoked_at FROM "OrganizationInvitation" WHERE id=$1`,
        [invitationId],
      );
      assert.ok(invite.rows[0]?.revoked_at);
      assert.equal(
        [...f.billing.state.holders.values()].filter((holder) => holder.status === "active").length,
        1,
      );
    } finally {
      await f.cleanup();
    }
  },
);

const tsxBin = fileURLToPath(
  new URL("../node_modules/.bin/tsx", import.meta.url),
);
function spawnGrowthFixture(
  script: string,
  env: Record<string, string>,
): ChildProcess {
  return spawn(
    tsxBin,
    [fileURLToPath(new URL(`./fixtures/${script}`, import.meta.url))],
    {
      cwd: process.cwd(),
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
    },
  );
}
function killChildTree(child: ChildProcess | undefined): void {
  if (!child?.pid) return;
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    child.kill("SIGKILL");
  }
}
function waitChild(child: ChildProcess): Promise<{
  code: number | null;
  stdout: string;
  stderr: string;
}> {
  return new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr?.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.once("error", reject);
    child.once("exit", (code) => resolve({ code, stdout, stderr }));
  });
}
async function waitUntil(
  check: () => Promise<boolean>,
  timeoutMs = 3000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("condition was not met before timeout");
}
async function waitBriefly(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

test(
  "a delayed admission racing member removal converges to a released seat",
  { skip },
  async () => {
    const f = await setupGrowthSeatFixture(3);
    try {
      const created = await f.call("POST", "/api/orgs", f.ownerToken, {
        name: "Ordering Org",
        slug: "ordering-org",
        logo: null,
      });
      assert.equal(created.statusCode, 201, created.body);
      const orgId = created.json().org.id as string;
      const invited = await f.call(
        "POST",
        `/api/orgs/${orgId}/invitations`,
        f.ownerToken,
        { email: "invitee@example.test", role: "MEMBER" },
      );
      assert.equal(invited.statusCode, 201, invited.body);
      const inviteText = f.mail.messages.at(-1)!.Text;
      const inviteToken = inviteText.match(/\/invite\/([A-Za-z0-9_-]+)/)?.[1];
      assert.ok(inviteToken);
      const memberRef = `growth:member:${orgId}:invitee-user`;
      let admitArrived!: () => void;
      const arrived = new Promise<void>((resolve) => {
        admitArrived = resolve;
      });
      let admitGate!: () => void;
      const gate = new Promise<void>((resolve) => {
        admitGate = resolve;
      });
      f.billing.state.onAdmit = async (body) => {
        if (body.membershipRef === memberRef && body.status === "active") {
          admitArrived();
          await gate;
        }
      };
      const acceptPromise = f.call(
        "POST",
        `/api/invitations/${inviteToken}/accept`,
        f.inviteeToken,
      );
      await arrived;
      const removePromise = f.call(
        "DELETE",
        `/api/orgs/${orgId}/members/invitee-user`,
        f.ownerToken,
      );
      await Promise.race([
        (async () => {
          await waitUntil(async () => {
            const releaseCall = f.billing.state.releaseCalls.find(
              (call) => call.membershipRef === memberRef,
            );
            if (!releaseCall) return false;
            return f.billing.state.memberships.get(memberRef)?.status === "released";
          });
        })(),
        waitBriefly(250),
      ]);
      admitGate();
      const [acceptResult, removeResult] = await Promise.all([
        acceptPromise,
        removePromise,
      ]);
      assert.equal(removeResult.statusCode, 200, removeResult.body);
      assert.equal(acceptResult.statusCode, 200, acceptResult.body);
      const member = await f.pool.query(
        `SELECT 1 FROM "OrganizationMember" WHERE "orgId"=$1 AND "userId"='invitee-user'`,
        [orgId],
      );
      assert.equal(member.rowCount, 0);
      const outbox = await f.pool.query<{
        action: string;
        delivered_at: Date | null;
        revision: number;
      }>(
        `SELECT action, "deliveredAt" AS delivered_at, revision
           FROM "BillingSeatOutbox" WHERE "membershipRef"=$1`,
        [memberRef],
      );
      assert.equal(outbox.rows[0]?.action, "release");
      assert.ok(outbox.rows[0]?.delivered_at);
      const membership = f.billing.state.memberships.get(memberRef);
      assert.ok(!membership || membership.status === "released");
      assert.equal(
        [...f.billing.state.holders.values()].filter(
          (holder) => holder.status === "active",
        ).length,
        1,
      );
      const admitCall = f.billing.state.admitCalls.find(
        (call) => call.membershipRef === memberRef && call.status === "active",
      );
      const releaseCall = f.billing.state.releaseCalls.find(
        (call) => call.membershipRef === memberRef,
      );
      assert.ok(admitCall);
      assert.ok(releaseCall);
      assert.ok(
        Number(releaseCall.revision) > Number(admitCall.revision),
        `release revision ${String(releaseCall.revision)} must follow admit revision ${String(admitCall.revision)}`,
      );
    } finally {
      f.billing.state.onAdmit = null;
      await f.cleanup();
    }
  },
);

test(
  "a delayed release racing member readmission converges to an active holder",
  { skip },
  async () => {
    const f = await setupGrowthSeatFixture(3);
    try {
      const created = await f.call("POST", "/api/orgs", f.ownerToken, {
        name: "Inverse Ordering Org",
        slug: "inverse-ordering-org",
        logo: null,
      });
      assert.equal(created.statusCode, 201, created.body);
      const orgId = created.json().org.id as string;
      const firstInvite = await f.call(
        "POST",
        `/api/orgs/${orgId}/invitations`,
        f.ownerToken,
        { email: "invitee@example.test", role: "MEMBER" },
      );
      assert.equal(firstInvite.statusCode, 201, firstInvite.body);
      const firstToken = f.mail.messages
        .at(-1)!
        .Text.match(/\/invite\/([A-Za-z0-9_-]+)/)?.[1];
      assert.ok(firstToken);
      const accepted = await f.call(
        "POST",
        `/api/invitations/${firstToken}/accept`,
        f.inviteeToken,
      );
      assert.equal(accepted.statusCode, 200, accepted.body);
      const memberRef = `growth:member:${orgId}:invitee-user`;

      let releaseArrived!: () => void;
      const arrived = new Promise<void>((resolve) => {
        releaseArrived = resolve;
      });
      let releaseGate!: () => void;
      const gate = new Promise<void>((resolve) => {
        releaseGate = resolve;
      });
      f.billing.state.onRelease = async (body) => {
        if (body.membershipRef === memberRef) {
          releaseArrived();
          await gate;
        }
      };
      const removePromise = f.call(
        "DELETE",
        `/api/orgs/${orgId}/members/invitee-user`,
        f.ownerToken,
      );
      await arrived;

      const secondInvite = await f.call(
        "POST",
        `/api/orgs/${orgId}/invitations`,
        f.ownerToken,
        { email: "invitee@example.test", role: "MEMBER" },
      );
      assert.equal(secondInvite.statusCode, 201, secondInvite.body);
      const secondToken = f.mail.messages
        .at(-1)!
        .Text.match(/\/invite\/([A-Za-z0-9_-]+)/)?.[1];
      assert.ok(secondToken);
      const reacceptPromise = f.call(
        "POST",
        `/api/invitations/${secondToken}/accept`,
        f.inviteeToken,
      );
      await Promise.race([
        waitUntil(async () =>
          f.billing.state.admitCalls.some(
            (call) =>
              call.membershipRef === memberRef &&
              call.status === "active" &&
              typeof call.revision === "number" &&
              call.revision >= 3,
          ),
        ),
        waitBriefly(250),
      ]);
      releaseGate();
      const [removeResult, reacceptResult] = await Promise.all([
        removePromise,
        reacceptPromise,
      ]);
      assert.equal(removeResult.statusCode, 200, removeResult.body);
      assert.equal(reacceptResult.statusCode, 200, reacceptResult.body);
      const member = await f.pool.query(
        `SELECT 1 FROM "OrganizationMember" WHERE "orgId"=$1 AND "userId"='invitee-user'`,
        [orgId],
      );
      assert.equal(member.rowCount, 1);
      const outbox = await f.pool.query<{
        action: string;
        delivered_at: Date | null;
      }>(
        `SELECT action, "deliveredAt" AS delivered_at
           FROM "BillingSeatOutbox" WHERE "membershipRef"=$1`,
        [memberRef],
      );
      assert.equal(outbox.rows[0]?.action, "admit");
      assert.ok(outbox.rows[0]?.delivered_at);
      const membership = f.billing.state.memberships.get(memberRef);
      assert.equal(membership?.status, "active");
      const holder = f.billing.state.holders.get(membership?.holderId ?? "");
      assert.equal(holder?.status, "active");
      const releaseCall = f.billing.state.releaseCalls.find(
        (call) => call.membershipRef === memberRef,
      );
      const latestAdmit = [...f.billing.state.admitCalls]
        .reverse()
        .find(
          (call) =>
            call.membershipRef === memberRef && call.status === "active",
        );
      assert.ok(releaseCall);
      assert.ok(latestAdmit);
      assert.ok(
        Number(latestAdmit.revision) > Number(releaseCall.revision),
        `readmit revision ${String(latestAdmit.revision)} must follow release revision ${String(releaseCall.revision)}`,
      );
    } finally {
      f.billing.state.onRelease = null;
      await f.cleanup();
    }
  },
);

test(
  "a crashed invitation acceptance cannot authorize paid access and background denial restores the invitation durably",
  { skip },
  async () => {
    const f = await setupGrowthSeatFixture(3);
    let child: ChildProcess | undefined;
    try {
      const created = await f.call("POST", "/api/orgs", f.ownerToken, {
        name: "Crash Org",
        slug: "crash-org",
        logo: null,
      });
      assert.equal(created.statusCode, 201, created.body);
      const orgId = created.json().org.id as string;
      const invited = await f.call(
        "POST",
        `/api/orgs/${orgId}/invitations`,
        f.ownerToken,
        { email: "invitee@example.test", role: "MEMBER" },
      );
      assert.equal(invited.statusCode, 201, invited.body);
      const invitationId = invited.json().invitation.id as string;
      const inviteToken = f.mail.messages
        .at(-1)!
        .Text.match(/\/invite\/([A-Za-z0-9_-]+)/)?.[1];
      assert.ok(inviteToken);
      const memberRef = `growth:member:${orgId}:invitee-user`;
      let arrivedResolve!: () => void;
      const arrived = new Promise<void>((resolve) => {
        arrivedResolve = resolve;
      });
      let releaseServer!: () => void;
      const serverGate = new Promise<void>((resolve) => {
        releaseServer = resolve;
      });
      f.billing.state.onAdmit = async (body) => {
        if (body.membershipRef === memberRef && body.status === "active") {
          arrivedResolve();
          await serverGate;
        }
      };
      child = spawnGrowthFixture("accept-invitation-child.ts", {
        CHILD_DATABASE_URL: f.databaseUrl,
        CHILD_SCHEMA: f.schema,
        CHILD_INVITE_TOKEN: inviteToken,
        CHILD_USER_ID: "invitee-user",
      });
      await Promise.race([
        arrived,
        waitChild(child).then((result) => {
          throw new Error(
            `child exited before seat admit: ${result.stderr || result.stdout}`,
          );
        }),
      ]);
      await waitUntil(async () => {
        const rows = await f.pool.query(
          `SELECT 1 FROM "OrganizationMember" WHERE "orgId"=$1 AND "userId"='invitee-user'`,
          [orgId],
        );
        return rows.rowCount === 1;
      });
      killChildTree(child);
      await once(child, "exit");
      child = undefined;
      releaseServer();
      f.billing.state.onAdmit = null;

      const denied = await f.call(
        "GET",
        `/api/orgs/${orgId}`,
        f.inviteeToken,
      );
      assert.equal(denied.statusCode, 403, denied.body);
      const listed = await f.call("GET", "/api/orgs", f.inviteeToken);
      assert.equal(listed.statusCode, 200, listed.body);
      assert.equal(
        (listed.json().orgs as Array<{ id: string }>).some(
          (org) => org.id === orgId,
        ),
        false,
      );

      f.billing.state.forceLimitRefs.add(memberRef);
      await processGrowthSeatOutbox(f.pool, { membershipRef: memberRef });
      const member = await f.pool.query(
        `SELECT 1 FROM "OrganizationMember" WHERE "orgId"=$1 AND "userId"='invitee-user'`,
        [orgId],
      );
      assert.equal(member.rowCount, 0);
      const invitation = await f.pool.query<{
        accepted_at: Date | null;
        revoked_at: Date | null;
      }>(
        `SELECT "acceptedAt" AS accepted_at, "revokedAt" AS revoked_at
           FROM "OrganizationInvitation" WHERE id=$1`,
        [invitationId],
      );
      assert.equal(invitation.rows[0]?.accepted_at, null);
      assert.equal(invitation.rows[0]?.revoked_at, null);
      const invitationOutbox = await f.pool.query<{
        action: string;
        status: string;
        delivered_at: Date | null;
      }>(
        `SELECT action, status, "deliveredAt" AS delivered_at
           FROM "BillingSeatOutbox" WHERE "tenantId"=$1 AND "membershipRef"=$2`,
        [orgId, `growth:invitation:${invitationId}`],
      );
      assert.equal(invitationOutbox.rows[0]?.action, "admit");
      assert.equal(invitationOutbox.rows[0]?.status, "pending");
      assert.equal(invitationOutbox.rows[0]?.delivered_at, null);
      const memberOutbox = await f.pool.query<{
        action: string;
        delivered_at: Date | null;
      }>(
        `SELECT action, "deliveredAt" AS delivered_at
           FROM "BillingSeatOutbox" WHERE "tenantId"=$1 AND "membershipRef"=$2`,
        [orgId, memberRef],
      );
      assert.equal(memberOutbox.rows[0]?.action, "release");
      assert.ok(memberOutbox.rows[0]?.delivered_at);
      assert.notEqual(
        f.billing.state.memberships.get(memberRef)?.status,
        "active",
      );

      f.billing.state.forceLimitRefs.delete(memberRef);
      const retried = await f.call(
        "POST",
        `/api/invitations/${inviteToken}/accept`,
        f.inviteeToken,
      );
      assert.equal(retried.statusCode, 200, retried.body);
      const allowed = await f.call(
        "GET",
        `/api/orgs/${orgId}`,
        f.inviteeToken,
      );
      assert.equal(allowed.statusCode, 200, allowed.body);
    } finally {
      if (child && child.exitCode === null) killChildTree(child);
      f.billing.state.onAdmit = null;
      await f.cleanup();
    }
  },
);

test(
  "two worker processes serialize one membership reference and converge on the latest release",
  { skip },
  async () => {
    const f = await setupGrowthSeatFixture(3);
    let workerA: ChildProcess | undefined;
    let workerB: ChildProcess | undefined;
    try {
      const created = await f.call("POST", "/api/orgs", f.ownerToken, {
        name: "Workers Org",
        slug: "workers-org",
        logo: null,
      });
      assert.equal(created.statusCode, 201, created.body);
      const orgId = created.json().org.id as string;
      const memberRef = `growth:member:${orgId}:invitee-user`;
      await f.pool.query(
        `INSERT INTO "OrganizationMember"(id,"orgId","userId",role,"joinedAt","createdAt","updatedAt")
         VALUES('member-invitee',$1,'invitee-user','MEMBER'::"OrgRole",NOW(),NOW(),NOW())`,
        [orgId],
      );
      await enqueueGrowthSeatAdmission(f.pool, {
        tenantId: orgId,
        membershipRef: memberRef,
        status: "active",
        role: "MEMBER",
        metadata: { orgId, userId: "invitee-user" },
        sourceType: "member",
        sourceId: "invitee-user",
      });
      let admitArrived!: () => void;
      const arrived = new Promise<void>((resolve) => {
        admitArrived = resolve;
      });
      let admitGate!: () => void;
      const gate = new Promise<void>((resolve) => {
        admitGate = resolve;
      });
      f.billing.state.onAdmit = async (body) => {
        if (body.membershipRef === memberRef && body.status === "active") {
          admitArrived();
          await gate;
        }
      };
      workerA = spawnGrowthFixture("process-growth-seat-outbox.ts", {
        CHILD_DATABASE_URL: f.databaseUrl,
        CHILD_SCHEMA: f.schema,
        CHILD_MEMBERSHIP_REF: memberRef,
      });
      const runA = waitChild(workerA);
      await arrived;
      const releaseJob = (async () => {
        await f.pool.query(
          `DELETE FROM "OrganizationMember" WHERE "orgId"=$1 AND "userId"='invitee-user'`,
          [orgId],
        );
        await enqueueGrowthSeatRelease(f.pool, {
          tenantId: orgId,
          membershipRef: memberRef,
          reason: "member_removed",
          sourceType: "member",
          sourceId: "invitee-user",
        });
        workerB = spawnGrowthFixture("process-growth-seat-outbox.ts", {
          CHILD_DATABASE_URL: f.databaseUrl,
          CHILD_SCHEMA: f.schema,
          CHILD_MEMBERSHIP_REF: memberRef,
        });
        return waitChild(workerB);
      })();
      await Promise.race([releaseJob, waitBriefly(250)]);
      admitGate();
      const [resultA, resultB] = await Promise.all([runA, releaseJob]);
      assert.equal(resultA.code, 0, resultA.stderr);
      assert.equal(resultB.code, 0, resultB.stderr);
      const member = await f.pool.query(
        `SELECT 1 FROM "OrganizationMember" WHERE "orgId"=$1 AND "userId"='invitee-user'`,
        [orgId],
      );
      assert.equal(member.rowCount, 0);
      const outbox = await f.pool.query<{
        action: string;
        delivered_at: Date | null;
      }>(
        `SELECT action, "deliveredAt" AS delivered_at
           FROM "BillingSeatOutbox" WHERE "tenantId"=$1 AND "membershipRef"=$2`,
        [orgId, memberRef],
      );
      assert.equal(outbox.rows[0]?.action, "release");
      assert.ok(outbox.rows[0]?.delivered_at);
      const membership = f.billing.state.memberships.get(memberRef);
      assert.ok(!membership || membership.status === "released");
      assert.equal(
        [...f.billing.state.holders.values()].filter(
          (holder) => holder.status === "active",
        ).length,
        1,
      );
      const admitCall = f.billing.state.admitCalls.find(
        (call) => call.membershipRef === memberRef && call.status === "active",
      );
      const releaseCall = f.billing.state.releaseCalls.find(
        (call) => call.membershipRef === memberRef,
      );
      assert.ok(admitCall);
      assert.ok(releaseCall);
      assert.ok(
        Number(releaseCall.revision) > Number(admitCall.revision),
        `release revision ${String(releaseCall.revision)} must follow admit revision ${String(admitCall.revision)}`,
      );
    } finally {
      f.billing.state.onAdmit = null;
      if (workerA && workerA.exitCode === null) killChildTree(workerA);
      if (workerB && workerB.exitCode === null) killChildTree(workerB);
      await f.cleanup();
    }
  },
);

test(
  "failed invitation acceptance rolls back local member and invite state and retries idempotently",
  { skip },
  async () => {
    const f = await setupGrowthSeatFixture(2);
    try {
      const created = await f.call("POST", "/api/orgs", f.ownerToken, {
        name: "Rollback Org",
        slug: "rollback-org",
        logo: null,
      });
      assert.equal(created.statusCode, 201, created.body);
      const orgId = created.json().org.id as string;
      const invited = await f.call("POST", `/api/orgs/${orgId}/invitations`, f.ownerToken, {
        email: "invitee@example.test",
        role: "MEMBER",
      });
      assert.equal(invited.statusCode, 201, invited.body);
      const invitationId = invited.json().invitation.id as string;
      const inviteText = f.mail.messages.at(-1)!.Text;
      const inviteToken = inviteText.match(/\/invite\/([A-Za-z0-9_-]+)/)?.[1];
      assert.ok(inviteToken);
      const holderId = [...f.billing.state.holders.keys()][0]!;

      f.billing.state.failAdmit = true;
      const failed = await f.call(
        "POST",
        `/api/invitations/${inviteToken}/accept`,
        f.inviteeToken,
      );
      assert.equal(failed.statusCode, 503, failed.body);
      const member = await f.pool.query(
        `SELECT 1 FROM "OrganizationMember" WHERE "orgId"=$1 AND "userId"='invitee-user'`,
        [orgId],
      );
      assert.equal(member.rowCount, 0);
      const invite = await f.pool.query<{ accepted_at: Date | null }>(
        `SELECT "acceptedAt" AS accepted_at FROM "OrganizationInvitation" WHERE id=$1`,
        [invitationId],
      );
      assert.equal(invite.rows[0]?.accepted_at, null);
      const outbox = await f.pool.query<{
        action: string;
        status: string;
        delivered_at: Date | null;
      }>(
        `SELECT action, status, "deliveredAt" AS delivered_at FROM "BillingSeatOutbox"
          WHERE "membershipRef"=$1`,
        [`growth:invitation:${invitationId}`],
      );
      assert.equal(outbox.rows[0]?.action, "admit");
      assert.equal(outbox.rows[0]?.status, "pending");
      assert.equal(outbox.rows[0]?.delivered_at, null);
      assert.equal(
        [...f.billing.state.holders.values()].filter((holder) => holder.status === "active").length,
        2,
      );

      f.billing.state.failAdmit = false;
      const retried = await f.call(
        "POST",
        `/api/invitations/${inviteToken}/accept`,
        f.inviteeToken,
      );
      assert.equal(retried.statusCode, 200, retried.body);
      const active = await f.pool.query(
        `SELECT 1 FROM "OrganizationMember" WHERE "orgId"=$1 AND "userId"='invitee-user'`,
        [orgId],
      );
      assert.equal(active.rowCount, 1);
      assert.equal([...f.billing.state.holders.keys()][0], holderId);
      assert.equal(
        [...f.billing.state.holders.values()].filter((holder) => holder.status === "active").length,
        2,
      );
      const activeAdmit = f.billing.state.admitCalls.find(
        (entry) =>
          entry.membershipRef === `growth:member:${orgId}:invitee-user` &&
          entry.status === "active",
      );
      assert.ok(activeAdmit);
    } finally {
      await f.cleanup();
    }
  },
);
