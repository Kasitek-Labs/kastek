import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import pg from "pg";
import { buildApp } from "../src/app.js";
import { readConfig } from "../src/config.js";
import { installPgTimestampParsers } from "../src/db.js";
import { sha256 } from "../src/identity/session.js";
import { registerBillingRoutes } from "../src/routes/billing.js";

installPgTimestampParsers();

const database =
  process.env.CORE_INVOICE_ROUTE_TEST_DATABASE_URL ??
  process.env.CORE_BILLING_TEST_DATABASE_URL;
const skip = database
  ? false
  : "Set CORE_INVOICE_ROUTE_TEST_DATABASE_URL to a disposable PostgreSQL database";

const BILLING_SECRET = "growth-invoice-route-billing-secret-0000000000";
const SNAPSHOT_SECRET = "growth-invoice-route-snapshot-secret-000000000";

interface RecordedBillingRequest {
  method: string;
  path: string;
  tenantId: string | null;
  idempotencyKey: string | null;
  hasAuthority: boolean;
}

async function setupSchema(url: string) {
  const schema = `billing_invoice_routes_${randomUUID().replaceAll("-", "")}`;
  const admin = new pg.Pool({ connectionString: url });
  await admin.query(`CREATE SCHEMA "${schema}"`);
  const pool = new pg.Pool({
    connectionString: url,
    options: `-c search_path=${schema} -c timezone=UTC`,
  });
  const close = async () => {
    await pool.end().catch(() => {});
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
  };
  try {
    await pool.query(`
      CREATE TYPE "OrgRole" AS ENUM('OWNER','ADMIN','MEMBER');
      CREATE TABLE "User"(
        id text PRIMARY KEY, name text, email text, phone text, image text,
        "emailVerified" timestamp, "createdAt" timestamp DEFAULT NOW(),
        "updatedAt" timestamp DEFAULT NOW()
      );
      CREATE TABLE "Session"(
        "userId" text, "refreshToken" text, "identityCheckedAt" timestamp,
        "providerRefreshedAt" timestamp, "sessionToken" text, expires timestamp,
        "lastActivityAt" timestamp
      );
      CREATE TABLE "Organization"(
        id text PRIMARY KEY, name text, slug text, "ownerId" text,
        "reportingTimezone" text DEFAULT 'UTC', "createdAt" timestamp DEFAULT NOW(),
        "updatedAt" timestamp DEFAULT NOW()
      );
      CREATE TABLE "OrganizationMember"(
        id text PRIMARY KEY, "orgId" text, "userId" text, role "OrgRole",
        "joinedAt" timestamp DEFAULT NOW(), "createdAt" timestamp DEFAULT NOW(),
        "updatedAt" timestamp DEFAULT NOW()
      );
    `);
    return { pool, close };
  } catch (error) {
    await close();
    throw error;
  }
}

async function seed(pool: pg.Pool) {
  await pool.query(`
    INSERT INTO "User"(id,name,email,"emailVerified") VALUES
      ('owner-a','Owner A','owner-a@kasitek.test',NOW()),
      ('admin-a','Admin A','admin-a@kasitek.test',NOW()),
      ('member-a','Member A','member-a@kasitek.test',NOW()),
      ('owner-b','Owner B','owner-b@kasitek.test',NOW()),
      ('member-b','Member B','member-b@kasitek.test',NOW());
    INSERT INTO "Organization"(id,name,slug,"ownerId") VALUES
      ('org-a','Org A','org-a','owner-a'),
      ('org-b','Org B','org-b','owner-b');
    INSERT INTO "OrganizationMember"(id,"orgId","userId",role) VALUES
      ('mem-owner-a','org-a','owner-a','OWNER'),
      ('mem-admin-a','org-a','admin-a','ADMIN'),
      ('mem-member-a','org-a','member-a','MEMBER'),
      ('mem-owner-b','org-b','owner-b','OWNER'),
      ('mem-member-b','org-b','member-b','MEMBER');
  `);
  for (const [userId, token] of [
    ["owner-a", "owner-a-session"],
    ["admin-a", "admin-a-session"],
    ["member-a", "member-a-session"],
    ["owner-b", "owner-b-session"],
    ["member-b", "member-b-session"],
  ] as const) {
    await pool.query(
      `INSERT INTO "Session"("userId","refreshToken","identityCheckedAt","providerRefreshedAt","sessionToken",expires,"lastActivityAt")
       VALUES($1,'refresh',NOW(),NOW(),$2,NOW()+INTERVAL '1 day',NOW())`,
      [userId, sha256(token)],
    );
  }
}

async function startBillingFixture() {
  const requests: RecordedBillingRequest[] = [];
  const owners: Record<string, string> = {
    inv_a: "org-a",
    inv_b: "org-b",
  };
  const server: Server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString("utf8");
    const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    const send = (status: number, value: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(value));
    };
    const tenantId =
      url.pathname.endsWith("/resend")
        ? typeof body.tenantId === "string"
          ? body.tenantId
          : null
        : url.searchParams.get("tenantId");
    const idempotencyKey =
      typeof body.idempotencyKey === "string" ? body.idempotencyKey : null;
    requests.push({
      method: request.method ?? "",
      path: url.pathname,
      tenantId,
      idempotencyKey,
      hasAuthority: Boolean(request.headers["x-kasitek-billing-authority"]),
    });
    if (url.searchParams.has("product") && url.searchParams.get("product") !== "growth")
      return send(400, { error: "product mismatch" });
    if (typeof body.product === "string" && body.product !== "growth")
      return send(400, { error: "product mismatch" });

    const detail = /^\/internal\/invoices\/([^/]+)(?:\/(pdf|resend))?$/.exec(url.pathname);
    if (!detail) return send(404, { error: "not found" });
    const invoiceId = decodeURIComponent(detail[1]!);
    const action = detail[2] ?? null;
    const owner = owners[invoiceId];
    if (!owner || owner !== tenantId) return send(404, { error: "Invoice not found" });
    const invoice = {
      id: invoiceId,
      invoiceNumber: invoiceId === "inv_a" ? "KS-2027-000001" : "KS-2027-000002",
      status: "paid",
      currency: "ZAR",
      totalMinor: "49900",
    };
    if (action === null && request.method === "GET") return send(200, { invoice });
    if (action === "pdf" && request.method === "GET") {
      return send(200, {
        filename: `${invoice.invoiceNumber}.pdf`,
        contentType: "application/pdf",
        base64: Buffer.from("%PDF-1.4 fixture").toString("base64"),
      });
    }
    if (action === "resend" && request.method === "POST") {
      if (!idempotencyKey) return send(400, { error: "Resend idempotency key is required" });
      return send(200, {
        queued: true,
        notificationId: `ntf_${invoiceId}_${idempotencyKey}`,
        replayed: false,
      });
    }
    return send(404, { error: "not found" });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Billing fixture failed to listen");
  return {
    url: `http://127.0.0.1:${address.port}`,
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function headers(session: string, org: string, method: string) {
  return {
    cookie: `kasitek_session=${session}; kasitek_active_org=${org}`,
    ...(method === "POST" ? { origin: "http://localhost:3000" } : {}),
  };
}

test(
  "Growth invoice routes enforce actual session membership and admin resend authorization across organizations",
  { skip },
  async () => {
    const fixture = await setupSchema(database!);
    const billing = await startBillingFixture();
    const app = await buildApp(
      {
        pool: fixture.pool,
        config: readConfig({
          DATABASE_URL: database!,
          FRONTEND_URL: "http://localhost:3000",
          LOG_LEVEL: "silent",
          BILLING_SERVICE_URL: billing.url,
          BILLING_SERVICE_SECRET: BILLING_SECRET,
          BILLING_SNAPSHOT_SECRET: SNAPSHOT_SECRET,
        }),
      },
      [registerBillingRoutes],
    );
    try {
      await seed(fixture.pool);
      const ownerA = headers("owner-a-session", "org-a", "GET");
      const adminA = headers("admin-a-session", "org-a", "GET");
      const memberA = headers("member-a-session", "org-a", "GET");
      const ownerB = headers("owner-b-session", "org-b", "GET");
      const memberB = headers("member-b-session", "org-b", "GET");

      const unauthenticated = await app.inject({
        method: "GET",
        url: "/api/billing/invoices/inv_a",
      });
      assert.equal(unauthenticated.statusCode, 401);

      // Ordinary members can read and download invoices for their organization.
      const memberRead = await app.inject({
        method: "GET",
        url: "/api/billing/invoices/inv_a",
        headers: memberA,
      });
      assert.equal(memberRead.statusCode, 200, memberRead.body);
      assert.equal((memberRead.json() as { invoice: { id: string } }).invoice.id, "inv_a");
      assert.equal(billing.requests.at(-1)?.tenantId, "org-a");
      assert.equal(billing.requests.at(-1)?.hasAuthority, true);

      const memberPdf = await app.inject({
        method: "GET",
        url: "/api/billing/invoices/inv_a/pdf",
        headers: memberA,
      });
      assert.equal(memberPdf.statusCode, 200, memberPdf.body);
      assert.match(String(memberPdf.headers["content-type"]), /application\/pdf/);
      assert.match(memberPdf.body, /^%PDF-1\.4/);
      assert.equal(billing.requests.at(-1)?.tenantId, "org-a");

      // A member cannot resend; only owner/admin may.
      const memberResend = await app.inject({
        method: "POST",
        url: "/api/billing/invoices/inv_a/resend",
        headers: headers("member-a-session", "org-a", "POST"),
        payload: { idempotencyKey: "member-resend" },
      });
      assert.equal(memberResend.statusCode, 403);
      assert.equal(
        billing.requests.filter((request) => request.path.endsWith("/resend")).length,
        0,
      );

      const adminMissingKey = await app.inject({
        method: "POST",
        url: "/api/billing/invoices/inv_a/resend",
        headers: headers("admin-a-session", "org-a", "POST"),
        payload: {},
      });
      assert.equal(adminMissingKey.statusCode, 400);
      assert.equal(
        billing.requests.filter((request) => request.path.endsWith("/resend")).length,
        0,
      );

      const adminResend = await app.inject({
        method: "POST",
        url: "/api/billing/invoices/inv_a/resend",
        headers: headers("admin-a-session", "org-a", "POST"),
        payload: { idempotencyKey: "admin-resend" },
      });
      assert.equal(adminResend.statusCode, 200, adminResend.body);
      assert.equal((adminResend.json() as { queued: boolean }).queued, true);
      assert.equal(billing.requests.at(-1)?.tenantId, "org-a");
      assert.equal(billing.requests.at(-1)?.idempotencyKey, "admin-resend");
      assert.equal(billing.requests.at(-1)?.hasAuthority, true);

      const ownerResend = await app.inject({
        method: "POST",
        url: "/api/billing/invoices/inv_a/resend",
        headers: headers("owner-a-session", "org-a", "POST"),
        payload: { idempotencyKey: "owner-resend" },
      });
      assert.equal(ownerResend.statusCode, 200, ownerResend.body);
      assert.equal(billing.requests.at(-1)?.tenantId, "org-a");
      assert.equal(billing.requests.at(-1)?.idempotencyKey, "owner-resend");

      // Another organization's owner resolves their own tenant and cannot read
      // or resend Org A's invoice, even when naming the invoice id directly.
      const crossRead = await app.inject({
        method: "GET",
        url: "/api/billing/invoices/inv_a",
        headers: ownerB,
      });
      assert.equal(crossRead.statusCode, 404);
      assert.equal(billing.requests.at(-1)?.tenantId, "org-b");

      const crossPdf = await app.inject({
        method: "GET",
        url: "/api/billing/invoices/inv_a/pdf",
        headers: ownerB,
      });
      assert.equal(crossPdf.statusCode, 404);
      assert.equal(billing.requests.at(-1)?.tenantId, "org-b");

      const crossResend = await app.inject({
        method: "POST",
        url: "/api/billing/invoices/inv_a/resend",
        headers: headers("owner-b-session", "org-b", "POST"),
        payload: { idempotencyKey: "cross-resend" },
      });
      assert.equal(crossResend.statusCode, 404);
      assert.equal(billing.requests.at(-1)?.tenantId, "org-b");

      // Org B's owner still reaches Org B's own invoice with the actual identity.
      const ownRead = await app.inject({
        method: "GET",
        url: "/api/billing/invoices/inv_b",
        headers: ownerB,
      });
      assert.equal(ownRead.statusCode, 200, ownRead.body);
      assert.equal((ownRead.json() as { invoice: { id: string } }).invoice.id, "inv_b");
      assert.equal(billing.requests.at(-1)?.tenantId, "org-b");

      // A stale active-org cookie for an organization the user does not belong
      // to is rejected before any billing request.
      const beforeForged = billing.requests.length;
      const forgedCookie = await app.inject({
        method: "GET",
        url: "/api/billing/invoices/inv_a",
        headers: headers("owner-b-session", "org-a", "GET"),
      });
      assert.equal(forgedCookie.statusCode, 403);
      assert.equal(billing.requests.length, beforeForged);

      const memberBCannotResend = await app.inject({
        method: "POST",
        url: "/api/billing/invoices/inv_b/resend",
        headers: headers("member-b-session", "org-b", "POST"),
        payload: { idempotencyKey: "member-b-resend" },
      });
      assert.equal(memberBCannotResend.statusCode, 403);
      assert.equal(
        billing.requests.filter((request) => request.path === "/internal/invoices/inv_b/resend")
          .length,
        0,
      );
    } finally {
      await app.close();
      await billing.close();
      await fixture.close();
    }
  },
);
