#!/usr/bin/env node
/**
 * Isolated full-stack Console financial verification.
 *
 * Uses only disposable databases on 127.0.0.1:55432, a local fake Paystack
 * provider (no external provider calls or spend), real Billing migrations and
 * signed webhook events, the real Growth Core Console billing routes, and the
 * real Console UI. Creates a disposable organization, creates/publishes/assigns
 * a paid fixture plan through the normal Billing Admin API (credit top-up
 * capability), buys two credit packs through normal Billing checkout/verify
 * against the fake Paystack HTTP boundary, sends a signed partial-refund event
 * (credit note) and a signed dispute-open event (frozen balance), then verifies
 * the Console shows both linked credit-note details and the frozen balance.
 *
 * Output contains statuses/amounts only: never tokens or secrets.
 */
import { createServer as createHttpServer } from "node:http";
import { createServer as createNetServer } from "node:net";
import { spawn, spawnSync } from "node:child_process";
import { createHmac, createSign, generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const requireBilling = createRequire(resolve(root, "services/billing/package.json"));
const requireConsole = createRequire(resolve(root, "apps/console/package.json"));
const pg = requireBilling("pg");
const { chromium } = requireConsole("playwright");

const moduleUrl = (relativePath) => new URL(`../../../${relativePath}`, import.meta.url).href;
const { buildApi } = await import(moduleUrl("services/billing/src/api.ts"));
const { loadConfig } = await import(moduleUrl("services/billing/src/config.ts"));
const { migrate } = await import(moduleUrl("services/billing/src/migrate-main.ts"));
const { seed } = await import(moduleUrl("services/billing/src/seed-main.ts"));
const { buildApp } = await import(moduleUrl("products/growth/api/src/app.ts"));
const { readConfig } = await import(moduleUrl("products/growth/api/src/config.ts"));
const { registerBillingRoutes } = await import(moduleUrl("products/growth/api/src/routes/billing.ts"));
const { registerConsoleAuthRoutes } = await import(moduleUrl("products/growth/api/src/routes/console-auth.ts"));
const { registerOrganizationRoutes } = await import(moduleUrl("products/growth/api/src/routes/orgs.ts"));
const {
  BILLING_AUTHORITY_HEADER,
  createBillingAuthority,
} = await import(moduleUrl("packages/server-support/src/billing-authority.ts"));
const { createAdminAuthority } = await import(
  moduleUrl("packages/server-support/src/admin-authority.ts")
);

const PG_ADMIN_URL = "postgresql://postgres@127.0.0.1:55432/postgres";
const PG_HOST = "127.0.0.1:55432";
const INTERNAL_SECRET = `console-fin-internal-${randomBytes(16).toString("hex")}`;
const SNAPSHOT_SECRET = `console-fin-snapshot-${randomBytes(16).toString("hex")}`;
const PAYSTACK_SECRET = "sk_test_console_financials_fixture";
const ADMIN_SECRET = `console-fin-admin-${randomBytes(16).toString("hex")}`;
const CONSOLE_CLIENT = "kasitek-console-public";
const OIDC_SUBJECT = "sub-financials-owner";
const OIDC_EMAIL = "financials-owner@kasitek.test";
const OIDC_NAME = "Financials Owner";

const sleep = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function freePort() {
  return await new Promise((resolvePromise, reject) => {
    const server = createNetServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolvePromise(port));
    });
  });
}

function base64url(value) {
  return Buffer.from(value).toString("base64url");
}

async function startFakePaystack() {
  const transactions = new Map();
  const server = createHttpServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const chunks = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString("utf8");
    const send = (status, value) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(value));
    };
    if (request.method === "POST" && url.pathname === "/transaction/initialize") {
      const body = JSON.parse(raw);
      const reference = String(body.reference);
      transactions.set(reference, {
        amount: Number(body.amount),
        currency: String(body.currency),
        email: String(body.email),
      });
      return send(200, {
        status: true,
        data: {
          authorization_url: `https://pay.example/${reference}`,
          reference,
        },
      });
    }
    if (request.method === "GET" && url.pathname.startsWith("/transaction/verify/")) {
      const reference = decodeURIComponent(url.pathname.slice("/transaction/verify/".length));
      const value = transactions.get(reference);
      if (!value) return send(404, { status: false, message: "Transaction not found" });
      return send(200, {
        status: true,
        data: {
          id: 800_000 + transactions.size,
          status: "success",
          reference,
          amount: value.amount,
          currency: value.currency,
          customer: { customer_code: "CUS_FIN", id: 987001 },
        },
      });
    }
    if (request.method === "GET" && url.pathname.startsWith("/subscription/")) {
      return send(200, {
        status: true,
        data: {
          subscription_code: "SUB_FIN",
          email_token: "TOK_FIN",
          status: "active",
          customer: { customer_code: "CUS_FIN", id: 987001 },
          plan: { plan_code: "PLN_KASITEK_PRO" },
          authorization: { authorization_code: "AUTH_FIN", reusable: true },
          next_payment_date: new Date(Date.now() + 30 * 86_400_000).toISOString(),
          most_recent_invoice: {
            invoice_code: "INV_FIN",
            period_start: new Date().toISOString(),
            period_end: new Date(Date.now() + 30 * 86_400_000).toISOString(),
          },
        },
      });
    }
    return send(404, { status: false, message: `Unhandled ${request.method} ${url.pathname}` });
  });
  await new Promise((resolvePromise) => server.listen(0, "127.0.0.1", resolvePromise));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Fake Paystack failed to listen");
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise((resolvePromise) => server.close(() => resolvePromise())),
  };
}

async function startOidcFixture() {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const publicJwk = {
    ...publicKey.export({ format: "jwk" }),
    kid: "financials-test-key",
    alg: "RS256",
    use: "sig",
  };
  const codes = new Map();
  let issuer = "";
  const signIdToken = (claims) => {
    const header = base64url(JSON.stringify({ alg: "RS256", kid: "financials-test-key", typ: "JWT" }));
    const payload = base64url(JSON.stringify(claims));
    const signature = createSign("RSA-SHA256")
      .update(`${header}.${payload}`)
      .sign(privateKey);
    return `${header}.${payload}.${signature.toString("base64url")}`;
  };
  const server = createHttpServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const origin = request.headers.origin;
    if (origin) {
      response.setHeader("access-control-allow-origin", origin);
      response.setHeader("access-control-allow-methods", "GET,POST,OPTIONS");
      response.setHeader("access-control-allow-headers", "content-type,authorization");
      response.setHeader("vary", "origin");
    }
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return;
    }
    const chunks = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString("utf8");
    const send = (status, value) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(value));
    };
    if (url.pathname === "/.well-known/openid-configuration") {
      return send(200, {
        issuer,
        authorization_endpoint: `${issuer}/oauth2/auth`,
        token_endpoint: `${issuer}/oauth2/token`,
        jwks_uri: `${issuer}/jwks`,
        end_session_endpoint: `${issuer}/oauth2/logout`,
      });
    }
    if (url.pathname === "/jwks") return send(200, { keys: [publicJwk] });
    if (url.pathname === "/oauth2/auth") {
      const redirectUri = url.searchParams.get("redirect_uri");
      const stateValue = url.searchParams.get("state");
      const nonce = url.searchParams.get("nonce");
      const code = `code_${stateValue}`;
      codes.set(code, { nonce });
      const target = new URL(redirectUri);
      target.searchParams.set("code", code);
      target.searchParams.set("state", stateValue ?? "");
      response.writeHead(302, { location: target.toString() });
      response.end();
      return;
    }
    if (url.pathname === "/oauth2/token") {
      const form = new URLSearchParams(raw);
      const code = form.get("code") ?? "";
      const entry = codes.get(code);
      if (!entry) return send(400, { error: "invalid_grant" });
      const now = Math.floor(Date.now() / 1000);
      const idToken = signIdToken({
        iss: issuer,
        aud: CONSOLE_CLIENT,
        sub: OIDC_SUBJECT,
        email: OIDC_EMAIL,
        email_verified: true,
        name: OIDC_NAME,
        nonce: entry.nonce,
        auth_time: now,
        iat: now,
        exp: now + 3600,
        sid: `sid_${OIDC_SUBJECT}`,
      });
      return send(200, {
        access_token: `access_${code}`,
        token_type: "Bearer",
        expires_in: 3600,
        scope: "openid profile email",
        id_token: idToken,
      });
    }
    if (url.pathname === "/oauth2/logout") {
      const target = url.searchParams.get("post_logout_redirect_uri") ?? issuer;
      response.writeHead(302, { location: target });
      response.end();
      return;
    }
    return send(404, { error: "not found" });
  });
  await new Promise((resolvePromise) => server.listen(0, "127.0.0.1", resolvePromise));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("OIDC fixture failed to listen");
  issuer = `http://127.0.0.1:${address.port}`;
  return {
    issuer,
    close: () => new Promise((resolvePromise) => server.close(() => resolvePromise())),
  };
}

async function createIsolatedDatabases() {
  const suffix = randomBytes(4).toString("hex");
  const billingName = `console_fin_billing_${suffix}`;
  const growthName = `console_fin_growth_${suffix}`;
  const admin = new pg.Client({ connectionString: PG_ADMIN_URL });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${billingName}"`);
  await admin.query(`CREATE DATABASE "${growthName}"`);
  return {
    billingUrl: `postgresql://postgres@${PG_HOST}/${billingName}`,
    growthUrl: `postgresql://postgres@${PG_HOST}/${growthName}`,
    drop: async () => {
      await admin
        .query(`DROP DATABASE IF EXISTS "${billingName}" WITH (FORCE)`)
        .catch(() => undefined);
      await admin
        .query(`DROP DATABASE IF EXISTS "${growthName}" WITH (FORCE)`)
        .catch(() => undefined);
      await admin.end().catch(() => undefined);
    },
  };
}

async function setupGrowthSchema(pool, { issuer, orgId }) {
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
  await pool.query(
    'INSERT INTO "User"(id,name,email,"emailVerified") VALUES (\'user_fin\',$1,$2,NOW())',
    [OIDC_NAME, OIDC_EMAIL],
  );
  await pool.query(
    'INSERT INTO "ExternalIdentity"(issuer,subject,"userId") VALUES ($1,$2,\'user_fin\')',
    [issuer, OIDC_SUBJECT],
  );
  await pool.query(
    'INSERT INTO "Organization"(id,name,slug,"ownerId") VALUES ($1,\'Financials Probe Org\',$1,\'user_fin\')',
    [orgId],
  );
  await pool.query(
    'INSERT INTO "OrganizationMember"(id,"orgId","userId",role) VALUES (\'member_fin\',$1,\'user_fin\',\'OWNER\')',
    [orgId],
  );
}

async function main() {
  const checks = {
    endpoints: { postgres: PG_HOST, billing: "isolated", core: "isolated", console: "vite", provider: "local-fake" },
  };
  const databases = await createIsolatedDatabases();
  const fakePaystack = await startFakePaystack();
  const oidc = await startOidcFixture();
  let billingApp;
  let billingPool;
  let coreApp;
  let growthPool;
  let browser;
  let vite;
  let viteLogs = [];
  try {
    const consolePort = await freePort();
    const consoleUrl = `http://127.0.0.1:${consolePort}/`;
    const consoleOrigin = `http://127.0.0.1:${consolePort}`;
    checks.isolatedDatabases = { host: PG_HOST, billing: "created", growth: "created" };
    await migrate(databases.billingUrl);
    await seed(databases.billingUrl);
    billingPool = new pg.Pool({ connectionString: databases.billingUrl });
    billingPool.on("error", () => undefined);
    const billingConfig = loadConfig({
      BILLING_DATABASE_URL: databases.billingUrl,
      BILLING_INTERNAL_SECRET: INTERNAL_SECRET,
      BILLING_SNAPSHOT_SECRET: SNAPSHOT_SECRET,
      BILLING_RETURN_ORIGINS: consoleOrigin,
      BILLING_APP_URL: consoleOrigin,
      PAYSTACK_MODE: "test",
      PAYSTACK_TEST_SECRET_KEY: PAYSTACK_SECRET,
      PAYSTACK_API_BASE_URL: fakePaystack.url,
      KASITEK_ADMIN_SERVICE_SECRET: ADMIN_SECRET,
      BILLING_FREE_PLAN_KEY: "kasitek-free",
      BILLING_TRIAL_PLAN_KEY: "kasitek-pro",
      BILLING_TAX_RATE_BPS: "0",
      BILLING_PROMO_DAILY_MICRO_USD: "20000000",
      BILLING_ENVIRONMENT: "sandbox",
      BILLING_SANDBOX: "true",
    });
    billingApp = await buildApi(billingPool, billingConfig);
    await billingApp.listen({ host: "127.0.0.1", port: 0 });
    const billingAddress = billingApp.server.address();
    const billingBase = `http://127.0.0.1:${billingAddress.port}`;

    const productHeaders = (product, method, path, body) => ({
      [BILLING_AUTHORITY_HEADER]: createBillingAuthority({
        secret: INTERNAL_SECRET,
        product,
        method,
        path,
        body,
      }),
      ...(body ? { "content-type": "application/json" } : {}),
    });
    async function productRequest(product, method, path, payload) {
      const raw = payload === undefined ? "" : JSON.stringify(payload);
      const response = await fetch(`${billingBase}${path}`, {
        method,
        headers: productHeaders(product, method, path, raw),
        body: raw || undefined,
      });
      const json = await response.json().catch(() => null);
      return { status: response.status, json };
    }
    async function sendWebhook(event, data) {
      const payload = JSON.stringify({ event, data });
      const signature = createHmac("sha512", PAYSTACK_SECRET).update(payload).digest("hex");
      const response = await fetch(`${billingBase}/webhooks/paystack`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-paystack-signature": signature },
        body: payload,
      });
      const json = await response.json().catch(() => null);
      return { status: response.status, json };
    }
    async function billingAdmin(method, path, body) {
      const raw = body === undefined ? "" : JSON.stringify(body);
      const response = await fetch(`${billingBase}${path}`, {
        method,
        headers: {
          accept: "application/json",
          "x-kasitek-admin-authority": createAdminAuthority({
            secret: ADMIN_SECRET,
            audience: "billing",
            method,
            path,
            body: raw,
            actor: { id: "console-financials-fixture", role: "owner" },
          }),
          ...(raw ? { "content-type": "application/json" } : {}),
        },
        body: raw || undefined,
      });
      const json = await response.json().catch(() => null);
      return { status: response.status, json };
    }
    async function startPackCheckout(tenantId, email, packKey = "kasitek-credits-10usd") {
      const chk = await productRequest("growth", "POST", "/internal/checkout/credit-pack", {
        tenantId,
        packKey,
        email,
        idempotencyKey: `pack-${tenantId}-${randomUUID()}`,
        returnUrl: `${consoleOrigin}/billing`,
      });
      assert(chk.status === 200, `Credit-pack checkout HTTP ${chk.status}: ${JSON.stringify(chk.json)}`);
      const reference = chk.json.reference;
      const verify = await productRequest(
        "growth",
        "POST",
        `/internal/checkout/${encodeURIComponent(reference)}/verify`,
        { tenantId },
      );
      assert(verify.status === 200, `Credit-pack verify HTTP ${verify.status}: ${JSON.stringify(verify.json)}`);
      assert(verify.json.status === "completed", "Credit-pack checkout did not complete");
      return { reference, invoiceId: verify.json.invoiceId };
    }

    const orgId = `org_fin_${randomBytes(4).toString("hex")}`;
    const ensure = await productRequest("growth", "POST", "/internal/accounts/ensure", {
      product: "growth",
      tenantId: orgId,
      name: "Financials Probe Org",
      billingEmail: OIDC_EMAIL,
      ownerIssuer: oidc.issuer,
      ownerSubject: OIDC_SUBJECT,
      payerOrganizationId: orgId,
    });
    assert(ensure.status === 200, `Billing account ensure HTTP ${ensure.status}: ${JSON.stringify(ensure.json)}`);

    // Credit top-ups require the current plan to grant platform.feature.credit_topups.
    // Create and publish an isolated paid fixture plan through the real Admin API,
    // then assign it through the same API; the provider boundary stays fake.
    const fixturePlanKey = `console-fin-paid-${randomBytes(4).toString("hex")}`;
    const cloned = await billingAdmin("POST", "/admin/plans/kasitek-starter/clone", {
      key: fixturePlanKey,
      name: "Console Financials Paid Fixture",
    });
    assert(cloned.status === 200, `Fixture plan clone HTTP ${cloned.status}: ${JSON.stringify(cloned.json)}`);
    const versionId = cloned.json.versionId;
    assert(versionId, "Fixture plan version id missing");
    const entitlements = (cloned.json.entitlements ?? []).map((entry) => ({
      key: entry.key,
      value: entry.key === "platform.feature.credit_topups" ? true : entry.value,
      metadata: entry.metadata ?? {},
    }));
    if (!entitlements.some((entry) => entry.key === "platform.feature.credit_topups")) {
      entitlements.push({
        key: "platform.feature.credit_topups",
        value: true,
        metadata: {},
      });
    }
    const updatedEntitlements = await billingAdmin(
      "PUT",
      `/admin/plan-versions/${versionId}/entitlements`,
      { entitlements },
    );
    assert(
      updatedEntitlements.status === 200,
      `Fixture plan entitlements HTTP ${updatedEntitlements.status}: ${JSON.stringify(updatedEntitlements.json)}`,
    );
    const updatedVersion = await billingAdmin(
      "PUT",
      `/admin/plan-versions/${versionId}`,
      { paystackPlanCode: `PLN_FIN_${randomBytes(4).toString("hex").toUpperCase()}` },
    );
    assert(
      updatedVersion.status === 200,
      `Fixture plan version update HTTP ${updatedVersion.status}: ${JSON.stringify(updatedVersion.json)}`,
    );
    const published = await billingAdmin("POST", `/admin/plan-versions/${versionId}/publish`, {});
    assert(published.status === 200, `Fixture plan publish HTTP ${published.status}: ${JSON.stringify(published.json)}`);
    const assigned = await billingAdmin(
      "POST",
      `/admin/accounts/${ensure.json.accountId}/subscriptions/assign`,
      { planKey: fixturePlanKey, reason: "Console financials paid fixture plan" },
    );
    assert(assigned.status === 200, `Fixture plan assignment HTTP ${assigned.status}: ${JSON.stringify(assigned.json)}`);

    const pack1 = await startPackCheckout(orgId, OIDC_EMAIL);
    const refundReference = `rf-console-${randomBytes(4).toString("hex")}`;
    const refundEvent = await sendWebhook("refund.processed", {
      id: randomUUID(),
      transaction_reference: pack1.reference,
      refund_reference: refundReference,
      amount: 10000,
      currency: "ZAR",
    });
    assert(refundEvent.status === 200 && refundEvent.json?.processed === true, `Refund event failed: ${JSON.stringify(refundEvent)}`);

    const pack2 = await startPackCheckout(orgId, OIDC_EMAIL);
    const disputeId = 70000 + Number.parseInt(randomBytes(2).toString("hex"), 16);
    const disputeEvent = await sendWebhook("charge.dispute.create", {
      id: disputeId,
      refund_amount: 24900,
      currency: "ZAR",
      status: "awaiting-merchant-feedback",
      resolution: null,
      transaction: { id: disputeId * 10 + 1, reference: pack2.reference, amount: 24900, currency: "ZAR" },
      transaction_reference: null,
    });
    assert(disputeEvent.status === 200 && disputeEvent.json?.processed === true, `Dispute event failed: ${JSON.stringify(disputeEvent)}`);

    const invoiceResponse = await productRequest(
      "growth",
      "GET",
      `/internal/invoices/${encodeURIComponent(pack1.invoiceId)}?product=growth&tenantId=${encodeURIComponent(orgId)}`,
    );
    assert(invoiceResponse.status === 200, `Billing invoice HTTP ${invoiceResponse.status}`);
    const invoice = invoiceResponse.json.invoice;
    assert(invoice.creditNotes?.length === 1, "Billing refund event did not create a linked credit note");
    assert(invoice.creditNotes[0].kind === "refund", "Credit note kind mismatch");
    assert(invoice.creditNotes[0].providerReference === refundReference, "Credit note provider reference mismatch");
    const creditsResponse = await productRequest(
      "growth",
      "GET",
      `/internal/credits?product=growth&tenantId=${encodeURIComponent(orgId)}`,
    );
    assert(creditsResponse.status === 200, `Billing credits HTTP ${creditsResponse.status}`);
    const billingCredits = creditsResponse.json.credits;
    assert(BigInt(billingCredits.frozen) > 0n, "Dispute event did not freeze credits");
    assert(
      BigInt(billingCredits.available) ===
        BigInt(billingCredits.balance) - BigInt(billingCredits.reserved) - BigInt(billingCredits.frozen),
      "Billing available balance did not reconcile",
    );

    // Real Growth Core app with only the Console billing routes, isolated DB.
    process.env.BILLING_SERVICE_URL = billingBase;
    process.env.BILLING_SERVICE_SECRET = INTERNAL_SECRET;
    process.env.BILLING_SNAPSHOT_SECRET = SNAPSHOT_SECRET;
    growthPool = new pg.Pool({ connectionString: databases.growthUrl });
    growthPool.on("error", () => undefined);
    await setupGrowthSchema(growthPool, { issuer: oidc.issuer, orgId });
    coreApp = await buildApp(
      {
        pool: growthPool,
        config: readConfig({
          DATABASE_URL: databases.growthUrl,
          ENVIRONMENT: "development",
          FRONTEND_URL: consoleOrigin,
          CONSOLE_FRONTEND_URL: consoleOrigin,
          CONSOLE_OIDC_CLIENT_ID: CONSOLE_CLIENT,
          OIDC_ISSUER_URL: oidc.issuer,
          LOG_LEVEL: "silent",
          BILLING_SERVICE_URL: billingBase,
          BILLING_SERVICE_SECRET: INTERNAL_SECRET,
          BILLING_SNAPSHOT_SECRET: SNAPSHOT_SECRET,
        }),
      },
      [registerConsoleAuthRoutes, registerOrganizationRoutes, registerBillingRoutes],
    );
    await coreApp.listen({ host: "127.0.0.1", port: 0 });
    const coreAddress = coreApp.server.address();
    const coreBase = `http://127.0.0.1:${coreAddress.port}`;

    const viteBin = resolve(root, "apps/console/node_modules/vite/bin/vite.js");
    vite = spawn(
      process.execPath,
      [viteBin, "--host", "127.0.0.1", "--port", String(consolePort), "--strictPort"],
      {
        cwd: resolve(root, "apps/console"),
        env: {
          ...process.env,
          VITE_CONSOLE_API_URL: coreBase,
          VITE_OIDC_AUTHORITY: oidc.issuer,
          VITE_OIDC_CLIENT_ID: CONSOLE_CLIENT,
          VITE_OIDC_SCOPE: "openid profile email",
          VITE_OIDC_REDIRECT_URI: `${consoleUrl}callback`,
          VITE_OIDC_POST_LOGOUT_REDIRECT_URI: consoleUrl,
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    vite.stdout.setEncoding("utf8");
    vite.stderr.setEncoding("utf8");
    vite.stdout.on("data", (chunk) => viteLogs.push(chunk));
    vite.stderr.on("data", (chunk) => viteLogs.push(chunk));
    const deadline = Date.now() + 20000;
    let consoleReady = false;
    while (Date.now() < deadline) {
      if (vite.exitCode !== null) throw new Error(`Console Vite exited early: ${viteLogs.join("")}`);
      try {
        const response = await fetch(consoleUrl);
        if (response.ok) {
          consoleReady = true;
          break;
        }
      } catch {
        // Console Vite is still starting.
      }
      await sleep(150);
    }
    assert(consoleReady, `Console Vite did not start: ${viteLogs.join("")}`);

    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      acceptDownloads: true,
    });
    const page = await context.newPage();
    const billingResponses = {};
    page.on("response", (response) => {
      const path = new URL(response.url()).pathname;
      if (path.startsWith("/api/billing/")) billingResponses[path] = response.status();
    });
    await page.goto(consoleUrl, { waitUntil: "load" });
    await page.getByTestId("gate-sign-in").waitFor({ timeout: 15000 });
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(String(error)));
    page.on("console", (message) => {
      if (message.type() === "error") pageErrors.push(message.text());
    });
    await page.getByRole("button", { name: "Sign in" }).click();
    try {
      await page
        .getByRole("heading", { level: 1, name: "Products & access" })
        .waitFor({ timeout: 20000 });
    } catch (error) {
      const text = await page.locator("body").innerText().catch(() => "");
      throw new Error(`Console sign-in did not reach Products & access. url=${page.url()} text=${text.slice(0, 500)} errors=${pageErrors.join(" | ")} billing=${JSON.stringify(billingResponses)}: ${error instanceof Error ? error.message : error}`);
    }
    const orgLabel = (await page.locator("#org").innerText()).trim();
    assert(/Financials Probe Org/.test(orgLabel), `Console loaded unexpected org: ${orgLabel}`);

    await page
      .getByRole("navigation", { name: "Console" })
      .getByRole("button", { name: "Usage", exact: true })
      .click();
    await page.getByRole("heading", { level: 1, name: "Usage" }).waitFor();
    const equation = await page.getByTestId("wallet-equation").innerText();
    const equationMatch =
      /\$([\d,]+\.\d{2}) balance\s+−\s+\$([\d,]+\.\d{2}) reserved\s+−\s+\$([\d,]+\.\d{2}) frozen\s+=\s+\$([\d,]+\.\d{2}) available/.exec(
        equation,
      );
    assert(equationMatch, `Console wallet equation missing: ${equation}`);
    const micros = (value) => Math.round(Number(value.replaceAll(",", "")) * 1_000_000);
    assert(
      micros(equationMatch[4]) === micros(equationMatch[1]) - micros(equationMatch[2]) - micros(equationMatch[3]),
      "Console wallet equation did not reconcile",
    );
    assert(micros(equationMatch[3]) > 0, "Console did not display frozen balance");

    await page
      .getByRole("navigation", { name: "Console" })
      .getByRole("button", { name: "Invoices", exact: true })
      .click();
    await page.getByRole("heading", { level: 1, name: "Invoices" }).waitFor();
    try {
      await page.getByRole("button", { name: invoice.invoiceNumber }).click({ timeout: 10000 });
    } catch (error) {
      const pageText = await page.locator("#page").innerText().catch(() => "");
      throw new Error(`Invoice ${invoice.invoiceNumber} button missing. page=${pageText.slice(0, 600)} billing=${JSON.stringify(billingResponses)} errors=${pageErrors.join(" | ")}: ${error instanceof Error ? error.message : error}`);
    }
    const dialog = page.getByRole("dialog", { name: invoice.invoiceNumber });
    await dialog.waitFor();
    const creditNotes = dialog.getByTestId("invoice-credit-notes");
    await creditNotes.waitFor();
    const creditText = await creditNotes.innerText();
    assert(creditText.includes(invoice.creditNotes[0].creditNoteNumber), "Credit note number missing in Console");
    assert(creditText.includes("refund"), "Credit note kind missing in Console");
    assert(creditText.includes("Refund processed"), "Credit note reason missing in Console");
    assert(creditText.includes(refundReference), "Credit note provider reference missing in Console");
    const downloadPromise = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "Download PDF" }).click();
    const download = await downloadPromise;
    assert(
      download.suggestedFilename() === `${invoice.invoiceNumber}.pdf`,
      `Unexpected PDF filename: ${download.suggestedFilename()}`,
    );

    for (const path of [
      "/api/billing/console-summary",
      "/api/billing/plans",
      "/api/billing/credits",
      "/api/billing/credit-packs",
      "/api/billing/spend-caps",
      "/api/billing/activations",
    ]) {
      assert(billingResponses[path] === 200, `Console ${path} returned HTTP ${billingResponses[path]}`);
    }
    assert(billingResponses[`/api/billing/invoices/${pack1.invoiceId}`] === 200, "Console invoice detail route failed");
    assert(billingResponses[`/api/billing/invoices/${pack1.invoiceId}/pdf`] === 200, "Console invoice PDF route failed");

    checks.financials = {
      isolatedOrganization: "created",
      labels: {
        identity: "fixture OIDC identity (isolated fake OIDC provider)",
        provider: "local fake Paystack HTTP boundary (no external provider payment)",
      },
      adminFixturePlan: {
        key: fixturePlanKey,
        via: "normal Billing Admin API clone/publish/assign",
        status: assigned.status,
      },
      normalSignedEvents: {
        refundStatus: refundEvent.status,
        disputeStatus: disputeEvent.status,
      },
      billing: {
        invoiceNumber: invoice.invoiceNumber,
        invoiceStatus: invoice.status,
        creditNoteNumber: invoice.creditNotes[0].creditNoteNumber,
        creditNoteTotalMinor: invoice.creditNotes[0].totalMinor,
        balanceMicroUsd: billingCredits.balance,
        reservedMicroUsd: billingCredits.reserved,
        frozenMicroUsd: billingCredits.frozen,
        availableMicroUsd: billingCredits.available,
      },
      console: {
        walletEquationShown: true,
        frozenShown: true,
        creditNoteShown: true,
        pdfDownloaded: true,
        billingRouteStatuses: billingResponses,
      },
    };
    await context.close();
    checks.completed = true;
  } finally {
    await browser?.close().catch(() => undefined);
    if (vite && vite.exitCode === null) {
      vite.kill("SIGTERM");
      await Promise.race([
        new Promise((resolvePromise) => vite.once("exit", resolvePromise)),
        sleep(3000),
      ]);
      if (vite.exitCode === null) vite.kill("SIGKILL");
    }
    await coreApp?.close().catch(() => undefined);
    await growthPool?.end().catch(() => undefined);
    await billingApp?.close().catch(() => undefined);
    await billingPool?.end().catch(() => undefined);
    await fakePaystack.close().catch(() => undefined);
    await oidc.close().catch(() => undefined);
    await databases.drop();
  }
  return checks;
}

const result = await main();
console.log(JSON.stringify(result, null, 2));
