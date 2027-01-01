import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { readFile } from "node:fs/promises";
import pg from "pg";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { readConfig } from "../src/config.js";
import { registerOrganizationRoutes } from "../src/routes/orgs.js";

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
    const send = (value: unknown) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(value));
    };
    if (url.pathname === "/internal/seats/admit") {
      state.admitCalls.push(body);
      const ref = String(body.membershipRef ?? "");
      const identity = (body.identity ?? {}) as Record<string, unknown>;
      const status = body.status === "pending" ? "pending" : "active";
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
      state.releaseCalls.push(body);
      const ref = String(body.membershipRef ?? "");
      const existing = state.memberships.get(ref);
      if (!existing)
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
      const replayed = existing.status === "released";
      existing.status = "released";
      const stillActive = [...state.memberships.values()].some(
        (membership) =>
          membership.holderId === existing.holderId &&
          membership.status !== "released",
      );
      const holder = state.holders.get(existing.holderId);
      if (holder && !stillActive) holder.status = "released";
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
