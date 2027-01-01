import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { generateKeyPair, SignJWT, exportJWK } from "jose";
import pg from "pg";
import type { BillingEntitlementSnapshot } from "@kasitek-labs/contracts";
import { billingSnapshotToken } from "@kasitek-labs/server-support/billing-authority";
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
const CONSOLE_CLIENT = "kasitek-console-public";
const CONSOLE_ORIGIN = "http://127.0.0.1:5180";

async function setupSchema(url: string) {
  const schema = `console_billing_${randomUUID().replaceAll("-", "")}`;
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
    INSERT INTO "Organization"(id,name,slug,"ownerId","createdAt","updatedAt") VALUES
      ('org-a','Org A','org-a','owner-a',NOW()-INTERVAL '2 days',NOW()),
      ('org-b','Org B','org-b','owner-b',NOW()-INTERVAL '1 day',NOW());
    INSERT INTO "OrganizationMember"(id,"orgId","userId",role) VALUES
      ('mem-owner-a','org-a','owner-a','OWNER'),
      ('mem-admin-a','org-a','admin-a','ADMIN'),
      ('mem-member-a','org-a','member-a','MEMBER'),
      ('mem-owner-a-b','org-b','owner-a','ADMIN'),
      ('mem-owner-b','org-b','owner-b','OWNER'),
      ('mem-member-b','org-b','member-b','MEMBER');
  `);
  for (const [userId, subject] of [
    ["owner-a", "sub-owner-a"],
    ["admin-a", "sub-admin-a"],
    ["member-a", "sub-member-a"],
    ["owner-b", "sub-owner-b"],
    ["member-b", "sub-member-b"],
  ] as const) {
    await pool.query(
      'INSERT INTO "ExternalIdentity"(issuer,subject,"userId") VALUES ($1,$2,$3)',
      ["__ISSUER__", subject, userId],
    );
  }
}

async function startOidcFixture() {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "console-test-key", alg: "RS256", use: "sig" };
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
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("OIDC fixture failed to listen");
  issuer = `http://127.0.0.1:${address.port}`;
  async function token(claims: Record<string, unknown>, options: { audience?: string; issuer?: string; expiresIn?: string } = {}) {
    return await new SignJWT(claims)
      .setProtectedHeader({ alg: "RS256", kid: "console-test-key" })
      .setIssuer(options.issuer ?? issuer)
      .setAudience(options.audience ?? CONSOLE_CLIENT)
      .setIssuedAt()
      .setExpirationTime(options.expiresIn ?? "1h")
      .sign(privateKey);
  }
  return {
    issuer,
    token,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function snapshot(product: string, tenantId: string, meters: Record<string, { used: string; limit: string | null }>): BillingEntitlementSnapshot {
  const now = new Date();
  const org = tenantId.startsWith("org-b") ? "org-b" : "org-a";
  return {
    version: 1,
    accountId: `acct_${org}`,
    product,
    tenantId,
    revision: "1",
    access: "active",
    plan: { key: "kasitek-pro", name: "Pro", version: 1 },
    subscription: {
      id: `sub_${org}`,
      product: "kasitek",
      planKey: "kasitek-pro",
      planName: "Pro",
      planVersion: 1,
      status: "active",
      currentPeriodStart: now.toISOString(),
      currentPeriodEnd: new Date(now.getTime() + 30 * 86_400_000).toISOString(),
      trialEndsAt: null,
      graceEndsAt: null,
      cancelAtPeriodEnd: false,
      provider: "paystack",
    },
    features: { "platform.feature.credit_topups": true },
    effectiveFeatures: { "platform.feature.credit_topups": true },
    limits: {},
    meters,
    credits: {
      balance: "28400000",
      reserved: "500000",
      frozen: "1000000",
      available: "26900000",
      currency: "USD",
      expiringAvailable: "16900000",
      purchasedAvailable: "10000000",
      totalAvailable: "26900000",
    },
    issuedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + 300_000).toISOString(),
  };
}

async function startBillingFixture() {
  const requests: Array<{ method: string; path: string; tenantId: string | null; body: Record<string, unknown>; hasAuthority: boolean }> = [];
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
      typeof body.tenantId === "string"
        ? body.tenantId
        : url.searchParams.get("tenantId");
    requests.push({
      method: request.method ?? "",
      path: url.pathname,
      tenantId,
      body,
      hasAuthority: Boolean(request.headers["x-kasitek-billing-authority"]),
    });
    const product = url.searchParams.get("product") ?? (typeof body.product === "string" ? body.product : "growth");
    if (url.pathname === "/internal/entitlements") {
      const tenant = tenantId ?? "org-a";
      const meters =
        product === "agents"
          ? { web_search: { used: "3", limit: "250" } }
          : { social_publishes: { used: "2", limit: "50" } };
      const value = snapshot(product, tenant, meters);
      return send(200, { snapshot: value, token: billingSnapshotToken(value, SNAPSHOT_SECRET) });
    }
    if (url.pathname === "/internal/account") {
      const org = tenantId?.startsWith("org-b") ? "org-b" : "org-a";
      return send(200, {
        account: { id: `acct_${org}`, currency: "ZAR", payerOrganizationId: org, name: `Org ${org}` },
        links: [{ product: "growth", tenantId: org, role: "owner", status: "active" }],
        subscriptions: [
          {
            id: `sub_${org}`,
            product: "kasitek",
            planKey: "kasitek-pro",
            planName: "Pro",
            status: "active",
            currentPeriodStart: new Date().toISOString(),
            currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000).toISOString(),
            cancelAtPeriodEnd: false,
            provider: "paystack",
          },
        ],
        invoices: [],
        issues: [],
        credits: {},
      });
    }
    if (url.pathname === "/internal/invoices") {
      return send(200, {
        invoices: [
          {
            id: tenantId?.startsWith("org-b") ? "inv_b" : "inv_a",
            invoiceNumber: tenantId?.startsWith("org-b") ? "KS-2027-000002" : "KS-2027-000001",
            status: "paid",
            currency: "ZAR",
            subtotalMinor: "49900",
            taxMinor: "0",
            totalMinor: "49900",
            taxRateBps: 0,
            taxInclusive: false,
            periodStart: null,
            periodEnd: null,
            issuedAt: new Date().toISOString(),
            paidAt: new Date().toISOString(),
            lines: [{ id: "line_1", description: "Pro — one billing period", quantity: 1, unitAmountMinor: "49900", amountMinor: "49900", product: "kasitek", planKey: "kasitek-pro" }],
          },
        ],
      });
    }
    if (url.pathname === "/internal/plans") {
      return send(200, {
        plans: [
          {
            key: "kasitek-free",
            name: "Free",
            description: null,
            product: "kasitek",
            version: 1,
            versionId: "pv_free",
            status: "active",
            interval: "monthly",
            currency: "ZAR",
            amountMinor: "0",
            taxInclusive: false,
            taxRateBps: 0,
            grossAmountMinor: "0",
            creditsPerPeriod: null,
            checkoutReady: true,
            effectiveFrom: null,
            effectiveTo: null,
            notes: null,
            entitlements: [],
          },
          {
            key: "kasitek-pro",
            name: "Pro",
            description: null,
            product: "kasitek",
            version: 1,
            versionId: "pv_pro",
            status: "active",
            interval: "monthly",
            currency: "ZAR",
            amountMinor: "129900",
            taxInclusive: false,
            taxRateBps: 0,
            grossAmountMinor: "129900",
            creditsPerPeriod: "25000000",
            checkoutReady: true,
            effectiveFrom: null,
            effectiveTo: null,
            notes: null,
            entitlements: [],
          },
        ],
      });
    }
    if (url.pathname === "/internal/credit-packs") return send(200, { packs: [] });
    if (url.pathname === "/internal/usage") {
      return send(200, {
        from: new Date().toISOString(),
        to: new Date().toISOString(),
        meters: [],
        daily: [],
        previousDaily: [],
        breakdown: [],
        models: [],
        creditsUsed: "0",
        operations: "0",
        credits: snapshot("growth", tenantId ?? "org-a", {}).credits,
        grants: [],
        recent: [],
      });
    }
    if (url.pathname === "/internal/credits") {
      return send(200, {
        credits: snapshot("growth", tenantId ?? "org-a", {}).credits,
        grants: [],
        ledger: [],
      });
    }
    if (url.pathname === "/internal/activations") {
      const org = tenantId?.startsWith("org-b") ? "org-b" : "org-a";
      return send(200, {
        activations: [
          { product: "growth", status: "active", tenants: [{ tenantId: org }] },
          ...(org === "org-a"
            ? [{ product: "agents", status: "active", tenants: [{ tenantId: "ws-a" }] }]
            : []),
        ],
      });
    }
    if (url.pathname === "/internal/spend-caps") {
      if (request.method === "GET") return send(200, { caps: [] });
      if (request.method === "PUT") return send(200, { id: "cap_1", product: "growth", workspaceId: null, monthlyLimitMicroUsd: "25000000", active: true });
      return send(404, { error: "not found" });
    }
    if (url.pathname.startsWith("/internal/spend-caps/")) return send(200, { deleted: true });
    if (url.pathname === "/internal/checkout") {
      return send(200, { reference: "ks_ref_1", authorizationUrl: "https://paystack.test/checkout", planKey: String(body.planKey), reused: false });
    }
    if (url.pathname === "/internal/checkout/credit-pack") {
      return send(200, { reference: "ks_pack_1", authorizationUrl: "https://paystack.test/pack", planKey: "pack", reused: false });
    }
    if (url.pathname.startsWith("/internal/checkout/") && url.pathname.endsWith("/verify")) {
      return send(200, { reference: "ks_ref_1", status: "completed", subscriptionId: "sub_org-a", invoiceId: "inv_a" });
    }
    if (url.pathname.endsWith("/manage-link")) {
      return send(200, { link: "https://paystack.com/manage/subscriptions/SUB_test?subscription_token=fixture", subscriptionId: "sub_org-a", provider: "paystack" });
    }
    if (url.pathname.startsWith("/internal/subscriptions/")) {
      if (url.pathname.endsWith("/schedule-downgrade")) return send(200, { scheduled: true, planKey: "kasitek-free", planName: "Free", effectiveAt: null, amountDueMinor: "0", currency: "ZAR", requiresPayment: false });
      if (url.pathname.endsWith("/cancel-downgrade")) return send(200, { canceled: true });
      if (url.pathname.endsWith("/cancel")) return send(200, { canceled: true, cancelAtPeriodEnd: true });
      if (url.pathname.endsWith("/reactivate")) return send(200, { reactivated: true });
      return send(200, { updated: true });
    }
    const detail = /^\/internal\/invoices\/([^/]+)(?:\/(pdf|resend))?$/.exec(url.pathname);
    if (detail) {
      const invoiceId = decodeURIComponent(detail[1]!);
      const action = detail[2] ?? null;
      const owner = invoiceId === "inv_a" ? "org-a" : invoiceId === "inv_b" ? "org-b" : null;
      if (!owner || owner !== tenantId) return send(404, { error: "Invoice not found" });
      const invoice = {
        id: invoiceId,
        invoiceNumber: invoiceId === "inv_a" ? "KS-2027-000001" : "KS-2027-000002",
        status: "paid",
        currency: "ZAR",
        subtotalMinor: "49900",
        taxMinor: "0",
        totalMinor: "49900",
        taxRateBps: 0,
        taxInclusive: false,
        issuedAt: new Date().toISOString(),
        paidAt: new Date().toISOString(),
        lines: [],
        creditNotes: [
          {
            id: `cn_${invoiceId}`,
            creditNoteNumber: `CN-${invoiceId}`,
            invoiceId,
            kind: "refund",
            status: "issued",
            currency: "ZAR",
            subtotalMinor: "24950",
            taxMinor: "0",
            totalMinor: "24950",
            reason: "Refund processed",
            provider: "paystack",
            providerReference: "rf_fixture",
            issuedAt: new Date().toISOString(),
          },
        ],
      };
      if (action === null && request.method === "GET") return send(200, { invoice });
      if (action === "pdf" && request.method === "GET") {
        return send(200, { filename: `${invoice.invoiceNumber}.pdf`, contentType: "application/pdf", base64: Buffer.from("%PDF-1.4 fixture").toString("base64") });
      }
      if (action === "resend" && request.method === "POST") {
        if (typeof body.idempotencyKey !== "string" || !body.idempotencyKey) return send(400, { error: "Resend idempotency key is required" });
        return send(200, { queued: true, notificationId: `ntf_${invoiceId}_${body.idempotencyKey}`, replayed: false });
      }
    }
    return send(404, { error: "not found" });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Billing fixture failed to listen");
  return {
    url: `http://127.0.0.1:${address.port}`,
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function authHeaders(token: string, org?: string, method = "GET") {
  return {
    authorization: `Bearer ${token}`,
    ...(org ? { "x-kasitek-org-id": org } : {}),
    ...(method !== "GET" ? { origin: CONSOLE_ORIGIN } : {}),
  };
}

test(
  "Console OIDC bridge authorizes real organization billing without Ripple cookies",
  { skip },
  async () => {
    const fixture = await setupSchema(database!);
    const oidc = await startOidcFixture();
    const billing = await startBillingFixture();
    const savedEnv = {
      BILLING_SERVICE_URL: process.env.BILLING_SERVICE_URL,
      BILLING_SERVICE_SECRET: process.env.BILLING_SERVICE_SECRET,
      BILLING_SNAPSHOT_SECRET: process.env.BILLING_SNAPSHOT_SECRET,
    };
    process.env.BILLING_SERVICE_URL = billing.url;
    process.env.BILLING_SERVICE_SECRET = BILLING_SECRET;
    process.env.BILLING_SNAPSHOT_SECRET = SNAPSHOT_SECRET;
    await seed(fixture.pool);
    await fixture.pool.query('UPDATE "ExternalIdentity" SET issuer=$1', [oidc.issuer]);
    const app = await buildApp(
      {
        pool: fixture.pool,
        config: readConfig({
          DATABASE_URL: database!,
          FRONTEND_URL: "http://localhost:3000",
          CONSOLE_FRONTEND_URL: CONSOLE_ORIGIN,
          CONSOLE_OIDC_CLIENT_ID: CONSOLE_CLIENT,
          OIDC_ISSUER_URL: oidc.issuer,
          LOG_LEVEL: "silent",
          BILLING_SERVICE_URL: billing.url,
          BILLING_SERVICE_SECRET: BILLING_SECRET,
          BILLING_SNAPSHOT_SECRET: SNAPSHOT_SECRET,
        }),
      },
      [registerConsoleAuthRoutes, registerOrganizationRoutes, registerBillingRoutes],
    );
    try {
      const now = Math.floor(Date.now() / 1000);
      const signIn = async (subject: string, email: string, name: string) => {
        const idToken = await oidc.token({
          sub: subject,
          email,
          email_verified: true,
          name,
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
        assert.equal(response.headers["set-cookie"], undefined);
        return response.json() as { token: string; expiresAt: string; user: { id: string; email: string } };
      };

      // Reject forged, wrong-audience, expired and unverified identity tokens.
      const goodToken = await oidc.token({
        sub: "sub-owner-a",
        email: "owner-a@kasitek.test",
        email_verified: true,
        name: "Owner A",
        auth_time: now,
      });
      const invalidCases = [
        { idToken: `${goodToken.slice(0, -4)}AAAA`, status: 401 },
        { idToken: await oidc.token({ sub: "sub-owner-a", email: "owner-a@kasitek.test", email_verified: true, auth_time: now }, { audience: "other-client" }), status: 401 },
        { idToken: await oidc.token({ sub: "sub-owner-a", email: "owner-a@kasitek.test", email_verified: true, auth_time: now }, { expiresIn: "-1h" }), status: 401 },
        { idToken: await oidc.token({ sub: "sub-owner-a", email: "owner-a@kasitek.test", email_verified: false, auth_time: now }), status: 403 },
      ];
      for (const invalid of invalidCases) {
        const response = await app.inject({ method: "POST", url: "/api/auth/console/session", payload: { idToken: invalid.idToken } });
        assert.equal(response.statusCode, invalid.status, response.body);
      }

      const ownerA = await signIn("sub-owner-a", "owner-a@kasitek.test", "Owner A");
      const adminA = await signIn("sub-admin-a", "admin-a@kasitek.test", "Admin A");
      const memberA = await signIn("sub-member-a", "member-a@kasitek.test", "Member A");
      const ownerB = await signIn("sub-owner-b", "owner-b@kasitek.test", "Owner B");

      // Bearer-only requests need no kasitek_session cookie.
      const orgs = await app.inject({ method: "GET", url: "/api/orgs", headers: authHeaders(ownerA.token) });
      assert.equal(orgs.statusCode, 200, orgs.body);
      const memberships = (orgs.json() as { orgs: Array<{ id: string; role: string }> }).orgs;
      assert.deepEqual(memberships.map((org) => [org.id, org.role]), [["org-a", "OWNER"], ["org-b", "ADMIN"]]);
      assert.equal(orgs.headers["set-cookie"], undefined);

      const members = await app.inject({ method: "GET", url: "/api/orgs/org-a/members", headers: authHeaders(ownerA.token) });
      assert.equal(members.statusCode, 200, members.body);
      assert.equal((members.json() as { members: unknown[] }).members.length, 3);

      const summaryA = await app.inject({ method: "GET", url: "/api/billing/console-summary", headers: authHeaders(ownerA.token, "org-a") });
      assert.equal(summaryA.statusCode, 200, summaryA.body);
      const summaryABody = summaryA.json() as {
        orgId: string;
        effectiveFeatures: Record<string, boolean>;
        invoices: Array<{ id: string }>;
        meters: Array<{ key: string; product: string; used: number }>;
        products: Array<{ subscriptionId: string; provider: string }>;
      };
      assert.equal(summaryABody.orgId, "org-a");
      assert.equal(
        summaryABody.effectiveFeatures["platform.feature.credit_topups"],
        true,
      );
      assert.equal(summaryABody.invoices[0]?.id, "inv_a");
      assert.ok(summaryABody.meters.some((meter) => meter.product === "growth" && meter.key === "social_publishes" && meter.used === 2));
      assert.ok(summaryABody.meters.some((meter) => meter.product === "agents" && meter.key === "web_search" && meter.used === 3));
      assert.equal(summaryABody.products[0]?.provider, "paystack");

      // Switching organizations sends a different verified membership and fresh data.
      const summaryB = await app.inject({ method: "GET", url: "/api/billing/console-summary", headers: authHeaders(ownerA.token, "org-b") });
      assert.equal(summaryB.statusCode, 200, summaryB.body);
      assert.equal((summaryB.json() as { orgId: string }).orgId, "org-b");
      assert.equal(billing.requests.at(-1)?.tenantId, "org-b");

      // Cross-organization requests are denied before any billing call.
      const beforeCross = billing.requests.length;
      for (const [method, url] of [
        ["GET", "/api/billing/console-summary"],
        ["GET", "/api/billing/summary"],
        ["GET", "/api/billing/invoices/inv_a"],
        ["GET", "/api/billing/invoices/inv_a/pdf"],
        ["POST", "/api/billing/invoices/inv_a/resend"],
        ["POST", "/api/billing/checkout"],
        ["POST", "/api/billing/subscriptions/sub_a/cancel"],
        ["POST", "/api/billing/subscriptions/sub_a/manage-link"],
      ] as const) {
        const response = await app.inject({
          method,
          url,
          headers: authHeaders(ownerB.token, "org-a", method),
          ...(method === "POST" ? { payload: { planKey: "kasitek-pro", idempotencyKey: "cross", idToken: "x" } } : {}),
        });
        assert.equal(response.statusCode, 403, `${method} ${url}: ${response.body}`);
      }
      assert.equal(billing.requests.length, beforeCross);
      const crossOrgMembers = await app.inject({ method: "GET", url: "/api/orgs/org-a/members", headers: authHeaders(ownerB.token, "org-a") });
      assert.equal(crossOrgMembers.statusCode, 403);
      const crossInvoice = await app.inject({ method: "GET", url: "/api/billing/invoices/inv_a", headers: authHeaders(ownerB.token, "org-b") });
      assert.equal(crossInvoice.statusCode, 404);

      const creditsA = await app.inject({ method: "GET", url: "/api/billing/credits", headers: authHeaders(ownerA.token, "org-a") });
      assert.equal(creditsA.statusCode, 200, creditsA.body);
      const creditsABody = creditsA.json() as {
        credits: { frozen?: string; balance?: string };
        account: { balance: number; reservedBalance: number; frozenBalance: number; availableBalance: number };
      };
      assert.equal(creditsABody.credits.frozen, "1000000");
      assert.equal(creditsABody.account.balance, 28_400_000);
      assert.equal(creditsABody.account.reservedBalance, 500_000);
      assert.equal(creditsABody.account.frozenBalance, 1_000_000);
      assert.equal(creditsABody.account.availableBalance, 26_900_000);
      const invoiceA = await app.inject({ method: "GET", url: "/api/billing/invoices/inv_a", headers: authHeaders(ownerA.token, "org-a") });
      assert.equal(invoiceA.statusCode, 200, invoiceA.body);
      const invoiceABody = invoiceA.json() as {
        invoice: { creditNotes: Array<{ creditNoteNumber: string; kind: string; totalMinor: string }> };
      };
      assert.equal(invoiceABody.invoice.creditNotes[0]?.creditNoteNumber, "CN-inv_a");
      assert.equal(invoiceABody.invoice.creditNotes[0]?.kind, "refund");
      assert.equal(invoiceABody.invoice.creditNotes[0]?.totalMinor, "24950");

      // Ordinary members keep safe reads but cannot perform billing or admin writes.
      for (const [method, url, payload] of [
        ["GET", "/api/billing/summary", undefined],
        ["GET", "/api/billing/plans", undefined],
        ["GET", "/api/billing/credits", undefined],
        ["GET", "/api/billing/usage", undefined],
        ["GET", "/api/billing/activations", undefined],
        ["GET", "/api/billing/spend-caps", undefined],
        ["GET", "/api/billing/invoices/inv_a", undefined],
        ["GET", "/api/billing/invoices/inv_a/pdf", undefined],
      ] as const) {
        const response = await app.inject({
          method,
          url,
          headers: authHeaders(memberA.token, "org-a", method),
          ...(payload ? { payload } : {}),
        });
        assert.equal(response.statusCode, 200, `${method} ${url}: ${response.body}`);
      }
      const beforeMemberWrites = billing.requests.length;
      for (const [method, url, payload] of [
        ["POST", "/api/billing/checkout", { planKey: "kasitek-pro", idempotencyKey: "m1", returnUrl: `${CONSOLE_ORIGIN}/?payment=complete` }],
        ["POST", "/api/billing/checkout/ks_ref_1/verify", {}],
        ["POST", "/api/billing/checkout/credit-pack", { packKey: "pack", idempotencyKey: "m2", returnUrl: `${CONSOLE_ORIGIN}/?payment=complete` }],
        ["PUT", "/api/billing/spend-caps", { targetProduct: "growth", monthlyLimitMicroUsd: "25000000" }],
        ["DELETE", "/api/billing/spend-caps/cap_1", undefined],
        ["POST", "/api/billing/subscriptions/sub_a/schedule-downgrade", { planKey: "kasitek-free" }],
        ["POST", "/api/billing/subscriptions/sub_a/cancel-downgrade", {}],
        ["POST", "/api/billing/subscriptions/sub_a/cancel", {}],
        ["POST", "/api/billing/subscriptions/sub_a/reactivate", {}],
        ["POST", "/api/billing/subscriptions/sub_a/manage-link", {}],
        ["POST", "/api/billing/invoices/inv_a/resend", { idempotencyKey: "m3" }],
      ] as const) {
        const response = await app.inject({
          method,
          url,
          headers: authHeaders(memberA.token, "org-a", method),
          ...(payload ? { payload } : {}),
        });
        assert.equal(response.statusCode, 403, `${method} ${url}: ${response.body}`);
      }
      assert.equal(billing.requests.length, beforeMemberWrites);

      // Owner/admin writes work and pass the Console return URL through to Billing.
      const checkout = await app.inject({
        method: "POST",
        url: "/api/billing/checkout",
        headers: authHeaders(adminA.token, "org-a", "POST"),
        payload: { planKey: "kasitek-pro", idempotencyKey: "c1", returnUrl: `${CONSOLE_ORIGIN}/?payment=complete` },
      });
      assert.equal(checkout.statusCode, 200, checkout.body);
      assert.equal(billing.requests.at(-1)?.body.returnUrl, `${CONSOLE_ORIGIN}/?payment=complete`);
      assert.equal(billing.requests.at(-1)?.hasAuthority, true);

      const badReturn = await app.inject({
        method: "POST",
        url: "/api/billing/checkout",
        headers: authHeaders(adminA.token, "org-a", "POST"),
        payload: { planKey: "kasitek-pro", idempotencyKey: "c2", returnUrl: "javascript:alert(1)" },
      });
      assert.equal(badReturn.statusCode, 400);

      const verify = await app.inject({
        method: "POST",
        url: "/api/billing/checkout/ks_ref_1/verify",
        headers: authHeaders(adminA.token, "org-a", "POST"),
        payload: {},
      });
      assert.equal(verify.statusCode, 200, verify.body);
      assert.equal((verify.json() as { activated: boolean }).activated, true);

      const manageLink = await app.inject({
        method: "POST",
        url: "/api/billing/subscriptions/sub_a/manage-link",
        headers: authHeaders(ownerA.token, "org-a", "POST"),
        payload: {},
      });
      assert.equal(manageLink.statusCode, 200, manageLink.body);
      assert.match((manageLink.json() as { link: string }).link, /^https:\/\/paystack\.com\/manage\/subscriptions\//);
      assert.equal(billing.requests.at(-1)?.path, "/internal/subscriptions/sub_a/manage-link");

      const resend = await app.inject({
        method: "POST",
        url: "/api/billing/invoices/inv_a/resend",
        headers: authHeaders(adminA.token, "org-a", "POST"),
        payload: { idempotencyKey: "resend-1" },
      });
      assert.equal(resend.statusCode, 200, resend.body);
      assert.equal((resend.json() as { queued: boolean }).queued, true);

      // Expired invitation acceptance is rejected by Core membership handling.
      const invitationToken = "expired-invitation-token";
      await fixture.pool.query(
        `INSERT INTO "OrganizationInvitation"(id,"orgId",email,role,"tokenHash","invitedById","expiresAt")
         VALUES('inv_expired','org-a','member-a@kasitek.test','MEMBER',$1,'owner-a',NOW()-INTERVAL '1 day')`,
        [sha256(invitationToken)],
      );
      const expiredInvite = await app.inject({
        method: "POST",
        url: `/api/invitations/${invitationToken}/accept`,
        headers: authHeaders(memberA.token, "org-a", "POST"),
        payload: {},
      });
      assert.equal(expiredInvite.statusCode, 400, expiredInvite.body);
      assert.match(expiredInvite.body, /expired/);

      // Logout revokes the Core session used by Console.
      const logout = await app.inject({
        method: "POST",
        url: "/api/auth/console/logout",
        headers: authHeaders(ownerA.token, undefined, "POST"),
        payload: {},
      });
      assert.equal(logout.statusCode, 200, logout.body);
      const afterLogout = await app.inject({ method: "GET", url: "/api/orgs", headers: authHeaders(ownerA.token) });
      assert.equal(afterLogout.statusCode, 401);

      // Expired Console sessions fail closed.
      await fixture.pool.query(
        'UPDATE "Session" SET expires=NOW()-INTERVAL \'1 minute\' WHERE "sessionToken"=$1',
        [sha256(adminA.token)],
      );
      const expiredSession = await app.inject({ method: "GET", url: "/api/orgs", headers: authHeaders(adminA.token) });
      assert.equal(expiredSession.statusCode, 401);
    } finally {
      await app.close();
      await billing.close();
      await oidc.close();
      await fixture.close();
      for (const [key, value] of Object.entries(savedEnv)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  },
);
