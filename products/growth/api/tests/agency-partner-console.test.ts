import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { generateKeyPair, SignJWT, exportJWK } from "jose";
import pg from "pg";
import { buildApp } from "../src/app.js";
import { readConfig } from "../src/config.js";
import { installPgTimestampParsers } from "../src/db.js";
import { sha256 } from "../src/identity/session.js";
import { registerBillingRoutes } from "../src/routes/billing.js";
import { registerConsoleAuthRoutes } from "../src/routes/console-auth.js";
import { registerOrganizationRoutes } from "../src/routes/orgs.js";

installPgTimestampParsers();

const database =
  process.env.CORE_CONSOLE_TEST_DATABASE_URL ??
  process.env.CORE_INVOICE_ROUTE_TEST_DATABASE_URL;
const skip = database
  ? false
  : "Set CORE_CONSOLE_TEST_DATABASE_URL to a disposable PostgreSQL database";

const BILLING_SECRET = "growth-console-billing-secret-00000000000000";
const SNAPSHOT_SECRET = "growth-console-snapshot-secret-0000000000000";
const AGENCY_SECRET = "growth-agency-console-secret-000000000000";
const CONSOLE_CLIENT = "kasitek-console-public";
const CONSOLE_ORIGIN = "http://127.0.0.1:5180";

async function setupSchema(url: string) {
  const schema = `agency_partner_console_${randomUUID().replaceAll("-", "")}`;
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
      CREATE TABLE "ExternalIdentity"(
        issuer text, subject text, "userId" text, PRIMARY KEY(issuer,subject)
      );
      CREATE TABLE "Session"(
        id text, "userId" text, "refreshToken" text, "identityCheckedAt" timestamp,
        "providerRefreshedAt" timestamp, "sessionToken" text UNIQUE, expires timestamp,
        "lastActivityAt" timestamp, "idToken" text, "providerSid" text
      );
      CREATE TABLE "Organization"(
        id text PRIMARY KEY, name text, slug text, logo text, "ownerId" text,
        "reportingTimezone" text DEFAULT 'UTC', "createdAt" timestamp DEFAULT NOW(),
        "updatedAt" timestamp DEFAULT NOW()
      );
      CREATE TABLE "OrganizationMember"(
        id text PRIMARY KEY, "orgId" text, "userId" text, role "OrgRole",
        "joinedAt" timestamp DEFAULT NOW(), "createdAt" timestamp DEFAULT NOW(),
        "updatedAt" timestamp DEFAULT NOW()
      );
      CREATE TABLE "OrganizationInvitation"(
        id text PRIMARY KEY, "orgId" text, email text, role "OrgRole",
        "tokenHash" text, "invitedById" text, "expiresAt" timestamp,
        "acceptedAt" timestamp, "revokedAt" timestamp,
        "createdAt" timestamp DEFAULT NOW(), "updatedAt" timestamp DEFAULT NOW()
      );
      CREATE TABLE "BillingSeatOutbox"(
        id text PRIMARY KEY, "tenantId" text, "membershipRef" text,
        action text, status text, role text, "sourceType" text,
        "sourceId" text, reason text, metadata jsonb DEFAULT '{}'::jsonb,
        revision integer DEFAULT 1, attempts integer DEFAULT 0,
        "nextAttemptAt" timestamp DEFAULT NOW(), "deliveredAt" timestamp,
        "lastError" text, "createdAt" timestamp DEFAULT NOW(),
        "updatedAt" timestamp DEFAULT NOW(),
        UNIQUE ("tenantId", "membershipRef")
      );
    `);
    await pool.query(`
      INSERT INTO "User"(id,name,email,"emailVerified") VALUES
        ('owner-a','Owner A','owner-a@kasitek.test',NOW());
      INSERT INTO "Organization"(id,name,slug,"ownerId") VALUES
        ('org-a','Org A','org-a','owner-a');
      INSERT INTO "OrganizationMember"(id,"orgId","userId",role) VALUES
        ('mem-owner-a','org-a','owner-a','OWNER');
    `);
    return { pool, close };
  } catch (error) {
    await close();
    throw error;
  }
}

async function startOidcFixture() {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = {
    ...(await exportJWK(publicKey)),
    kid: "agency-console-test-key",
    alg: "RS256",
    use: "sig",
  };
  let issuer = "";
  const server: Server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const send = (value: unknown) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(value));
    };
    if (url.pathname === "/.well-known/openid-configuration") {
      return send({
        issuer,
        authorization_endpoint: `${issuer}/oauth2/auth`,
        token_endpoint: `${issuer}/oauth2/token`,
        jwks_uri: `${issuer}/jwks`,
      });
    }
    if (url.pathname === "/jwks") return send({ keys: [jwk] });
    response.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  issuer = `http://127.0.0.1:${address.port}`;
  async function token(claims: Record<string, unknown>) {
    return await new SignJWT(claims)
      .setProtectedHeader({ alg: "RS256", kid: "agency-console-test-key" })
      .setIssuer(issuer)
      .setAudience(CONSOLE_CLIENT)
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(privateKey);
  }
  return {
    issuer,
    token,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function decodeIdentity(value: string | string[] | undefined): {
  issuer: string;
  subject: string;
} {
  const raw = Array.isArray(value) ? value[0] : value;
  return JSON.parse(Buffer.from(String(raw), "base64url").toString("utf8"));
}

async function startAgencyFixture() {
  const requests: Array<{
    method: string;
    path: string;
    query: string;
    identity: { issuer: string; subject: string };
    context: string;
    body: Record<string, unknown>;
    token: string;
    authorization: string;
  }> = [];
  const server: Server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString("utf8");
    const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    const authorization = String(request.headers.authorization ?? "");
    const token = authorization.replace(/^Bearer\s+/i, "");
    if (token !== AGENCY_SECRET) {
      response.writeHead(401, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: "unauthorized" }));
      return;
    }
    const identity = decodeIdentity(request.headers["x-kasitek-console-identity"]);
    const context = String(request.headers["x-kasitek-console-context"] ?? "");
    requests.push({
      method: request.method ?? "",
      path: url.pathname,
      query: url.search,
      identity,
      context,
      body,
      token,
      authorization,
    });
    const send = (status: number, value: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(value));
    };
    if (url.pathname === "/internal/console/partner-contexts") {
      const contexts =
        identity.subject === "sub-partner-a"
          ? [{ id: "agency_partner:prt_a", name: "Partner A", role: "OWNER" }]
          : identity.subject === "sub-partner-b"
            ? [{ id: "agency_partner:prt_b", name: "Partner B", role: "OWNER" }]
            : identity.subject === "sub-partner-malformed"
              ? [
                  { id: "agency_partner:prt_malformed", name: "Malformed Partner", role: "SUPERADMIN" },
                  { id: "agency_partner:prt_missing_role", name: "Missing Role Partner" },
                ]
              : [];
      return send(200, { contexts });
    }
    if (!url.pathname.startsWith("/internal/console/api/billing/")) {
      return send(404, { error: "not found" });
    }
    const expectedContext =
      identity.subject === "sub-partner-a"
        ? "agency_partner:prt_a"
        : identity.subject === "sub-partner-b"
          ? "agency_partner:prt_b"
          : null;
    if (!expectedContext || context !== expectedContext) {
      return send(403, { error: "forbidden" });
    }
    if (url.pathname === "/internal/console/api/billing/console-summary") {
      return send(200, {
        orgId: expectedContext,
        products: [
          {
            key: "kasitek",
            subscriptionId: "sub_shared",
            planKey: "kasitek-pro",
            planName: "Pro",
            subscriptionStatus: "active",
          },
        ],
        invoices: [],
        meters: [{ key: "agency_agent_commands", product: "agency", used: 0, limit: 100 }],
        meterErrors: [],
      });
    }
    if (url.pathname === "/internal/console/api/billing/plans") {
      return send(200, { plans: [{ key: "kasitek-pro", name: "Pro", entitlements: [] }] });
    }
    if (url.pathname === "/internal/console/api/billing/credits") {
      // Simulate an internal authority failure; Growth must not turn this into
      // a user 401 that signs the Console session out.
      return send(401, { error: "internal token invalid" });
    }
    if (url.pathname === "/internal/console/api/billing/checkout") {
      return send(200, {
        reference: "ref_partner",
        authorizationUrl: "https://paystack.test/checkout/partner",
        planKey: String(body.planKey),
        reused: false,
      });
    }
    if (url.pathname === "/internal/console/api/billing/invoices/inv_a/pdf") {
      response.writeHead(200, {
        "content-type": "application/pdf",
        "content-disposition": 'attachment; filename="KS-2027-000001.pdf"',
        "cache-control": "no-store",
      });
      response.end(Buffer.from("%PDF-1.4 partner invoice"));
      return;
    }
    return send(404, { error: "not found" });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${address.port}`,
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

test(
  "Core proxies only verified Console partner payer contexts to Agency without email matching",
  { skip },
  async () => {
    const fixture = await setupSchema(database!);
    const oidc = await startOidcFixture();
    const agency = await startAgencyFixture();
    const savedEnv = {
      BILLING_SERVICE_URL: process.env.BILLING_SERVICE_URL,
      BILLING_SERVICE_SECRET: process.env.BILLING_SERVICE_SECRET,
      BILLING_SNAPSHOT_SECRET: process.env.BILLING_SNAPSHOT_SECRET,
    };
    process.env.BILLING_SERVICE_URL = "http://127.0.0.1:1";
    process.env.BILLING_SERVICE_SECRET = BILLING_SECRET;
    process.env.BILLING_SNAPSHOT_SECRET = SNAPSHOT_SECRET;
    const app = await buildApp(
      {
        pool: fixture.pool,
        config: readConfig({
          DATABASE_URL: database!,
          FRONTEND_URL: "http://localhost:3000",
          CONSOLE_FRONTEND_URL: CONSOLE_ORIGIN,
          CONSOLE_OIDC_CLIENT_ID: CONSOLE_CLIENT,
          OIDC_ISSUER_URL: oidc.issuer,
          AGENCY_API_URL: agency.url,
          CORE_AGENCY_SERVICE_TOKEN: AGENCY_SECRET,
          LOG_LEVEL: "silent",
          BILLING_SERVICE_URL: "http://127.0.0.1:1",
          BILLING_SERVICE_SECRET: BILLING_SECRET,
          BILLING_SNAPSHOT_SECRET: SNAPSHOT_SECRET,
        }),
      },
      [registerConsoleAuthRoutes, registerOrganizationRoutes, registerBillingRoutes],
    );
    try {
      await fixture.pool.query(
        `INSERT INTO "ExternalIdentity"(issuer,subject,"userId")
         VALUES($1,'sub-owner-a','owner-a')`,
        [oidc.issuer],
      );
      const now = Math.floor(Date.now() / 1000);
      const signIn = async (subject: string, email: string) => {
        const idToken = await oidc.token({
          sub: subject,
          email,
          email_verified: true,
          name: subject,
          auth_time: now,
          sid: `sid-${subject}`,
        });
        const response = await app.inject({
          method: "POST",
          url: "/api/auth/console/session",
          headers: { origin: CONSOLE_ORIGIN },
          payload: { idToken },
        });
        assert.equal(response.statusCode, 200, response.body);
        return response.json().token as string;
      };
      const partnerA = await signIn("sub-partner-a", "shared@partner.test");
      const partnerB = await signIn("sub-partner-b", "shared@partner.test");
      const ownerA = await signIn("sub-owner-a", "owner-a@kasitek.test");
      assert.equal(ownerA.length > 0, true);

      // Same email on two subjects never shares a partner context: Agency
      // receives the exact verified Core session issuer/subject.
      const orgsA = await app.inject({
        method: "GET",
        url: "/api/orgs",
        headers: { authorization: `Bearer ${partnerA}` },
      });
      assert.equal(orgsA.statusCode, 200, orgsA.body);
      assert.deepEqual(
        orgsA.json().orgs.map((org: { id: string; kind: string; role: string }) => [
          org.id,
          org.kind,
          org.role,
        ]),
        [["agency_partner:prt_a", "agency_partner", "OWNER"]],
      );
      const orgsB = await app.inject({
        method: "GET",
        url: "/api/orgs",
        headers: { authorization: `Bearer ${partnerB}` },
      });
      assert.equal(orgsB.statusCode, 200, orgsB.body);
      assert.deepEqual(
        orgsB.json().orgs.map((org: { id: string }) => org.id),
        ["agency_partner:prt_b"],
      );
      const orgsOwner = await app.inject({
        method: "GET",
        url: "/api/orgs",
        headers: { authorization: `Bearer ${ownerA}` },
      });
      assert.equal(orgsOwner.statusCode, 200, orgsOwner.body);
      assert.deepEqual(
        orgsOwner.json().orgs.map((org: { id: string; kind: string }) => [org.id, org.kind]),
        [["org-a", "core"]],
      );
      const contextRequests = agency.requests.filter(
        (request) => request.path === "/internal/console/partner-contexts",
      );
      assert.equal(contextRequests.length, 3);
      assert.deepEqual(
        contextRequests.map((request) => [request.identity.issuer, request.identity.subject]),
        [
          [oidc.issuer, "sub-partner-a"],
          [oidc.issuer, "sub-partner-b"],
          [oidc.issuer, "sub-owner-a"],
        ],
      );
      assert.ok(contextRequests.every((request) => request.token === AGENCY_SECRET));

      // Partner billing actions route to Agency with the verified context.
      const summary = await app.inject({
        method: "GET",
        url: "/api/billing/console-summary",
        headers: {
          authorization: `Bearer ${partnerA}`,
          "x-kasitek-org-id": "agency_partner:prt_a",
        },
      });
      assert.equal(summary.statusCode, 200, summary.body);
      assert.equal(summary.json().orgId, "agency_partner:prt_a");
      const summaryRequest = agency.requests.at(-1)!;
      assert.equal(summaryRequest.path, "/internal/console/api/billing/console-summary");
      assert.equal(summaryRequest.identity.issuer, oidc.issuer);
      assert.equal(summaryRequest.identity.subject, "sub-partner-a");
      assert.equal(summaryRequest.context, "agency_partner:prt_a");
      assert.equal(summaryRequest.authorization, `Bearer ${AGENCY_SECRET}`);

      const checkout = await app.inject({
        method: "POST",
        url: "/api/billing/checkout",
        headers: {
          authorization: `Bearer ${partnerA}`,
          "x-kasitek-org-id": "agency_partner:prt_a",
          origin: CONSOLE_ORIGIN,
        },
        payload: {
          planKey: "kasitek-pro",
          idempotencyKey: "partner-checkout-1",
          returnUrl: `${CONSOLE_ORIGIN}/?org=agency_partner%3Aprt_a&payment=complete`,
        },
      });
      assert.equal(checkout.statusCode, 200, checkout.body);
      const checkoutRequest = agency.requests.at(-1)!;
      assert.equal(checkoutRequest.method, "POST");
      assert.equal(checkoutRequest.body.planKey, "kasitek-pro");
      assert.equal(checkoutRequest.body.idempotencyKey, "partner-checkout-1");
      assert.equal(checkoutRequest.context, "agency_partner:prt_a");

      const pdf = await app.inject({
        method: "GET",
        url: "/api/billing/invoices/inv_a/pdf",
        headers: {
          authorization: `Bearer ${partnerA}`,
          "x-kasitek-org-id": "agency_partner:prt_a",
        },
      });
      assert.equal(pdf.statusCode, 200, pdf.body);
      assert.match(pdf.headers["content-type"] as string, /^application\/pdf/);
      assert.match(pdf.headers["content-disposition"] as string, /KS-2027-000001\.pdf/);
      assert.equal(pdf.body, "%PDF-1.4 partner invoice");

      // Cross-partner context is rejected by Agency and never falls through to Core orgs.
      const cross = await app.inject({
        method: "GET",
        url: "/api/billing/console-summary",
        headers: {
          authorization: `Bearer ${partnerA}`,
          "x-kasitek-org-id": "agency_partner:prt_b",
        },
      });
      assert.equal(cross.statusCode, 403, cross.body);

      // Unrecognized or missing Agency roles are rejected instead of becoming OWNER.
      const malformed = await signIn("sub-partner-malformed", "malformed@partner.test");
      const orgsMalformed = await app.inject({
        method: "GET",
        url: "/api/orgs",
        headers: { authorization: `Bearer ${malformed}` },
      });
      assert.equal(orgsMalformed.statusCode, 200, orgsMalformed.body);
      assert.deepEqual(orgsMalformed.json().orgs, []);
      const malformedBilling = await app.inject({
        method: "GET",
        url: "/api/billing/console-summary",
        headers: {
          authorization: `Bearer ${malformed}`,
          "x-kasitek-org-id": "agency_partner:prt_malformed",
        },
      });
      assert.equal(malformedBilling.statusCode, 403, malformedBilling.body);

      // Internal Agency auth failures become 503, not a Console session-expiring 401.
      const unavailable = await app.inject({
        method: "GET",
        url: "/api/billing/credits",
        headers: {
          authorization: `Bearer ${partnerA}`,
          "x-kasitek-org-id": "agency_partner:prt_a",
        },
      });
      assert.equal(unavailable.statusCode, 503, unavailable.body);

      // A non-Console Growth session does not get a partner context or proxy.
      const growthToken = "growth-session-token";
      await fixture.pool.query(
        `INSERT INTO "User"(id,name,email,"emailVerified") VALUES
           ('growth-user','Growth User','growth@kasitek.test',NOW())`,
      );
      await fixture.pool.query(
        `INSERT INTO "Session"(id,"userId","refreshToken","identityCheckedAt","providerRefreshedAt","sessionToken",expires,"lastActivityAt")
         VALUES('growth-session','growth-user','ory-refresh-token',NOW(),NOW(),$1,NOW()+INTERVAL '1 hour',NOW())`,
        [sha256(growthToken)],
      );
      const beforeNonConsole = agency.requests.length;
      const nonConsole = await app.inject({
        method: "GET",
        url: "/api/billing/console-summary",
        headers: {
          authorization: `Bearer ${growthToken}`,
          "x-kasitek-org-id": "agency_partner:prt_a",
        },
      });
      assert.equal(nonConsole.statusCode, 403, nonConsole.body);
      assert.equal(agency.requests.length, beforeNonConsole);
    } finally {
      await app.close();
      await agency.close();
      await oidc.close();
      await fixture.close();
      for (const [key, value] of Object.entries(savedEnv)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  },
);

test("AGENCY_API_URL and CORE_AGENCY_SERVICE_TOKEN must be configured together", () => {
  assert.throws(
    () =>
      readConfig({
        DATABASE_URL: "postgres://unused",
        AGENCY_API_URL: "http://127.0.0.1:8090",
      }),
    /AGENCY_API_URL and CORE_AGENCY_SERVICE_TOKEN must be set together/,
  );
  assert.throws(
    () =>
      readConfig({
        DATABASE_URL: "postgres://unused",
        CORE_AGENCY_SERVICE_TOKEN: AGENCY_SECRET,
      }),
    /AGENCY_API_URL and CORE_AGENCY_SERVICE_TOKEN must be set together/,
  );
  assert.throws(
    () =>
      readConfig({
        DATABASE_URL: "postgres://unused",
        AGENCY_API_URL: "not-a-url",
        CORE_AGENCY_SERVICE_TOKEN: AGENCY_SECRET,
      }),
    /Invalid URL|AGENCY_API_URL/,
  );
});
