import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import pg from "pg";
import type { FastifyInstance } from "fastify";
import {
  BILLING_AUTHORITY_HEADER,
  createBillingAuthority,
  parseBillingSnapshotToken,
} from "@kasitek-labs/server-support/billing-authority";
import { createAdminAuthority } from "@kasitek-labs/server-support/admin-authority";
import { buildApi } from "../src/api.js";
import { loadConfig, type BillingConfig } from "../src/config.js";
import { createPool } from "../src/db.js";
import { migrate } from "../src/migrate-main.js";
import { seed } from "../src/seed-main.js";
import { paystackEventKey, providerFromConfig } from "../src/paystack.js";
import {
  applyDueCancellations,
  applyDueScheduledDowngrades,
  expireTrialsAndGrace,
  reconcileSubscription,
  renewalPeriod,
} from "../src/subscriptions.js";

const baseDatabaseUrl = process.env.BILLING_TEST_DATABASE_URL;
const skip = baseDatabaseUrl
  ? false
  : "Set BILLING_TEST_DATABASE_URL to a disposable PostgreSQL database";

const INTERNAL_SECRET = "billing-lifecycle-internal-secret-0000000000";
const SNAPSHOT_SECRET = "billing-lifecycle-snapshot-secret-0000000000";
const ADMIN_SECRET = "billing-lifecycle-admin-secret-000000000000000";
const PAYSTACK_SECRET = "sk_test_billing_lifecycle_fixture";

interface FakeTransaction {
  amount: number;
  currency: string;
  email: string;
  customer: string;
  subscription: string;
  periodStart: string;
  periodEnd: string;
  status: string;
}

interface FakeSubscriptionState {
  state?: string;
  periodStart?: string;
  periodEnd?: string;
  invoiceCode?: string;
  planCode?: string;
  customerCode?: string;
  authorizationCode?: string;
  reusable?: boolean;
}

function fakeTransactionId(reference: string): number {
  let hash = 11;
  for (const char of reference) hash = (hash * 37 + char.charCodeAt(0)) % 1_000_000_000;
  return 200_000 + hash;
}

class FakePaystack {
  server!: Server;
  url!: string;
  transactions = new Map<string, FakeTransaction>();
  subscriptions = new Map<string, FakeSubscriptionState>();
  disabled: string[] = [];
  enabled: string[] = [];
  createdSubscriptions: Array<{
    code: string;
    customer: string;
    plan: string;
    authorization?: string;
    start_date?: string;
  }> = [];

  async start(): Promise<void> {
    this.server = createServer((request, response) => this.handle(request, response));
    await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
    const address = this.server.address();
    if (!address || typeof address === "string") throw new Error("Fake Paystack failed");
    this.url = `http://127.0.0.1:${address.port}`;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  private async body(request: IncomingMessage): Promise<string> {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    return Buffer.concat(chunks).toString("utf8");
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? "/", "http://localhost");
    const send = (status: number, value: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(value));
    };
    if (request.method === "POST" && url.pathname === "/transaction/initialize") {
      const body = JSON.parse(await this.body(request)) as {
        reference: string;
        amount: number;
        currency: string;
        email: string;
        plan?: string;
      };
      const subscription = `SUB_${body.reference}`;
      this.transactions.set(body.reference, {
        amount: body.amount,
        currency: body.currency,
        email: body.email,
        customer: "CUS_TEST",
        subscription,
        periodStart: new Date().toISOString(),
        periodEnd: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        status: "success",
      });
      if (body.plan) {
        this.subscriptions.set(subscription, {
          planCode: body.plan,
          customerCode: "CUS_TEST",
          authorizationCode: "AUTH_TEST",
          reusable: true,
        });
      }
      return send(200, {
        status: true,
        data: {
          authorization_url: `https://pay.example/${body.reference}`,
          reference: body.reference,
        },
      });
    }
    if (request.method === "GET" && url.pathname.startsWith("/transaction/verify/")) {
      const reference = decodeURIComponent(url.pathname.slice("/transaction/verify/".length));
      const value = this.transactions.get(reference);
      if (!value) return send(404, { status: false, message: "Transaction not found" });
      return send(200, {
        status: true,
        data: {
          id: fakeTransactionId(reference),
          status: value.status,
          reference,
          amount: value.amount,
          currency: value.currency,
          customer: { customer_code: value.customer, id: 987654 },
          subscription: { subscription_code: value.subscription },
        },
      });
    }
    if (request.method === "GET" && url.pathname.startsWith("/subscription/")) {
      const id = decodeURIComponent(url.pathname.slice("/subscription/".length));
      const configured = this.subscriptions.get(id) ?? {};
      const state =
        configured.state ??
        (this.disabled.includes(id) ? "non-renewing" : "active");
      return send(200, {
        status: true,
        data: {
          subscription_code: id,
          email_token: `TOK_${id}`,
          status: state,
          customer: { customer_code: configured.customerCode ?? "CUS_TEST", id: 987654 },
          plan: { plan_code: configured.planCode ?? "PLN_KASITEK_STARTER" },
          authorization: {
            authorization_code: configured.authorizationCode ?? "AUTH_TEST",
            reusable: configured.reusable ?? true,
          },
          next_payment_date: new Date(Date.now() + 30 * 86_400_000).toISOString(),
          ...(configured.periodStart || configured.periodEnd || configured.invoiceCode
            ? {
                most_recent_invoice: {
                  invoice_code: configured.invoiceCode,
                  period_start: configured.periodStart,
                  period_end: configured.periodEnd,
                },
              }
            : {}),
        },
      });
    }
    if (request.method === "POST" && url.pathname === "/subscription") {
      const body = JSON.parse(await this.body(request)) as {
        customer: string;
        plan: string;
        authorization?: string;
        start_date?: string;
      };
      const code = `SUB_RESUMED_${this.createdSubscriptions.length + 1}`;
      this.createdSubscriptions.push({ code, ...body });
      this.subscriptions.set(code, {
        planCode: body.plan,
        customerCode: body.customer,
        authorizationCode: body.authorization,
        reusable: true,
      });
      return send(200, {
        status: true,
        data: { subscription_code: code, status: "active" },
      });
    }
    if (request.method === "POST" && url.pathname === "/subscription/disable") {
      const body = JSON.parse(await this.body(request)) as { code: string };
      if (!this.disabled.includes(body.code)) this.disabled.push(body.code);
      return send(200, { status: true, data: {} });
    }
    if (request.method === "POST" && url.pathname === "/subscription/enable") {
      const body = JSON.parse(await this.body(request)) as { code: string };
      if (this.disabled.includes(body.code)) {
        return send(400, {
          status: false,
          message: "Subscription has been cancelled, and cannot be reactivated",
        });
      }
      this.enabled.push(body.code);
      return send(200, { status: true, data: {} });
    }
    return send(404, { status: false, message: `Unhandled ${request.method} ${url.pathname}` });
  }
}

let admin: pg.Client;
let databaseName = "";
let pool: pg.Pool;
let app: FastifyInstance;
let config: BillingConfig;
let paystack: FakePaystack;

function databaseUrlFor(base: string, name: string): string {
  const [withoutQuery, ...queryParts] = base.split("?");
  const replaced = withoutQuery!.replace(/\/[^/]*$/, `/${name}`);
  return queryParts.length > 0 ? `${replaced}?${queryParts.join("?")}` : replaced;
}

function productHeaders(product: string, method: string, path: string, body = ""): Record<string, string> {
  return {
    [BILLING_AUTHORITY_HEADER]: createBillingAuthority({
      secret: INTERNAL_SECRET,
      product,
      method,
      path,
      body,
    }),
    ...(body ? { "content-type": "application/json" } : {}),
  };
}

function adminHeaders(method: string, path: string, body = ""): Record<string, string> {
  return {
    "x-kasitek-admin-authority": createAdminAuthority({
      secret: ADMIN_SECRET,
      audience: "billing",
      method,
      path,
      body,
      actor: { id: "lifecycle-admin", role: "owner" },
    }),
    ...(body ? { "content-type": "application/json" } : {}),
  };
}

function webhookHeaders(raw: string): Record<string, string> {
  return {
    "content-type": "application/json",
    "x-paystack-signature": createHmac("sha512", PAYSTACK_SECRET).update(raw).digest("hex"),
  };
}

async function productRequest(
  product: string,
  method: "GET" | "POST" | "PUT" | "DELETE",
  url: string,
  payload?: unknown,
) {
  const raw = payload === undefined ? "" : JSON.stringify(payload);
  return app.inject({
    method,
    url,
    headers: productHeaders(product, method, url, raw),
    payload: raw || undefined,
  });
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

async function sendWebhook(payload: unknown) {
  const raw = JSON.stringify(payload);
  return app.inject({
    method: "POST",
    url: "/webhooks/paystack",
    headers: webhookHeaders(raw),
    payload: raw,
  });
}

async function ensureOrg(input: {
  product: "growth" | "agents" | "spectra" | "agency";
  tenantId: string;
  name: string;
  email: string;
  ownerIssuer?: string;
  ownerSubject?: string;
  payerOrganizationId?: string;
}): Promise<string> {
  const res = await productRequest(input.product, "POST", "/internal/accounts/ensure", {
    tenantId: input.tenantId,
    name: input.name,
    billingEmail: input.email,
    ownerIssuer: input.ownerIssuer ?? "https://id.kasitek.test",
    ownerSubject: input.ownerSubject ?? `usr_${randomUUID()}`,
    ...(input.payerOrganizationId ? { payerOrganizationId: input.payerOrganizationId } : {}),
  });
  assert.equal(res.statusCode, 200, res.body);
  return (res.json() as { accountId: string }).accountId;
}

async function snapshot(tenantId: string, product = "agents") {
  const res = await productRequest(
    product,
    "GET",
    `/internal/entitlements?product=${product}&tenantId=${encodeURIComponent(tenantId)}`,
  );
  assert.equal(res.statusCode, 200, res.body);
  return parseBillingSnapshotToken(
    (res.json() as { token: string }).token,
    SNAPSHOT_SECRET,
  );
}

async function startCheckout(
  tenantId: string,
  planKey: string,
  email: string,
): Promise<{ reference: string; subscriptionId: string; invoiceId: string }> {
  const chk = await productRequest("agents", "POST", "/internal/checkout", {
    tenantId,
    planKey,
    email,
    idempotencyKey: `life-${planKey}-${randomUUID()}`,
    returnUrl: "https://app.kasitek.test/billing",
  });
  assert.equal(chk.statusCode, 200, chk.body);
  const reference = (chk.json() as { reference: string }).reference;
  const ver = await productRequest(
    "agents",
    "POST",
    `/internal/checkout/${reference}/verify`,
    { tenantId },
  );
  assert.equal(ver.statusCode, 200, ver.body);
  const body = ver.json() as { subscriptionId: string; invoiceId: string; status: string };
  assert.equal(body.status, "completed");
  return { reference, subscriptionId: body.subscriptionId, invoiceId: body.invoiceId };
}

async function subscriptionRow(subscriptionId: string) {
  const result = await pool.query<{
    id: string;
    status: string;
    cancel_at_period_end: boolean;
    current_period_start: Date | null;
    current_period_end: Date | null;
    grace_ends_at: Date | null;
    trial_ends_at: Date | null;
    provider_subscription_id: string | null;
    scheduled_plan_version_id: string | null;
  }>(
    `SELECT id, status, cancel_at_period_end, current_period_start,
            current_period_end, grace_ends_at, trial_ends_at,
            provider_subscription_id, scheduled_plan_version_id
       FROM billing.subscriptions WHERE id=$1`,
    [subscriptionId],
  );
  assert.ok(result.rows[0], `Subscription ${subscriptionId} not found`);
  return result.rows[0]!;
}

async function activeSubscription(accountId: string) {
  const result = await pool.query<{
    id: string;
    status: string;
    plan_key: string;
    cancel_at_period_end: boolean;
    current_period_start: Date | null;
    current_period_end: Date | null;
    grace_ends_at: Date | null;
    provider_subscription_id: string | null;
    scheduled_plan_version_id: string | null;
  }>(
    `SELECT s.id, s.status, p.key AS plan_key, s.cancel_at_period_end,
            s.current_period_start, s.current_period_end, s.grace_ends_at,
            s.provider_subscription_id, s.scheduled_plan_version_id
       FROM billing.subscriptions s
       JOIN billing.plan_versions v ON v.id=s.plan_version_id
       JOIN billing.plans p ON p.id=v.plan_id
      WHERE s.billing_account_id=$1
        AND s.status IN ('trialing','active','past_due','grace')
      ORDER BY s.created_at DESC LIMIT 1`,
    [accountId],
  );
  return result.rows[0] ?? null;
}

async function grantStats(accountId: string) {
  const result = await pool.query<{
    source: string;
    count: string;
    amount: string;
    remaining: string;
  }>(
    `SELECT g.source, COUNT(*)::text AS count,
            COALESCE(SUM(g.amount),0)::text AS amount,
            COALESCE(SUM(g.remaining),0)::text AS remaining
       FROM billing.credit_grants g
       JOIN billing.credit_accounts c ON c.id=g.account_id
      WHERE c.billing_account_id=$1
      GROUP BY g.source ORDER BY g.source`,
    [accountId],
  );
  return result.rows;
}

async function invoiceRows(subscriptionId: string) {
  const result = await pool.query<{
    id: string;
    status: string;
    period_start: Date | null;
    period_end: Date | null;
    provider_invoice_id: string | null;
    total_minor: string;
  }>(
    `SELECT id, status, period_start, period_end, provider_invoice_id, total_minor::text
       FROM billing.invoices WHERE subscription_id=$1
      ORDER BY issued_at, id`,
    [subscriptionId],
  );
  return result.rows;
}

async function planGrants(subscriptionId: string) {
  const result = await pool.query<{
    id: string;
    amount: string;
    remaining: string;
    ends_at: Date | null;
    idempotency_key: string | null;
  }>(
    `SELECT g.id, g.amount::text, g.remaining::text, g.ends_at, g.idempotency_key
       FROM billing.credit_grants g
       JOIN billing.credit_accounts c ON c.id=g.account_id
       JOIN billing.subscriptions s ON s.billing_account_id=c.billing_account_id
      WHERE g.source='PLAN' AND g.metadata->>'subscriptionId'=s.id AND s.id=$1
      ORDER BY g.created_at, g.id`,
    [subscriptionId],
  );
  return result.rows;
}

async function publishSeededPaidPlans(): Promise<void> {
  const codes: Record<string, string> = {
    "kasitek-starter": "PLN_KASITEK_STARTER",
    "kasitek-pro": "PLN_KASITEK_PRO",
    "kasitek-scale": "PLN_KASITEK_SCALE",
  };
  for (const [planKey, code] of Object.entries(codes)) {
    const detail = await adminRequest("GET", `/admin/plans/${planKey}`);
    assert.equal(detail.statusCode, 200, detail.body);
    const versionId = (detail.json() as { versions: Array<{ versionId: string }> }).versions[0]!
      .versionId;
    const upd = await adminRequest("PUT", `/admin/plan-versions/${versionId}`, {
      paystackPlanCode: code,
    });
    assert.equal(upd.statusCode, 200, upd.body);
    const pub = await adminRequest("POST", `/admin/plan-versions/${versionId}/publish`, {});
    assert.equal(pub.statusCode, 200, pub.body);
  }
}

before(async () => {
  if (!baseDatabaseUrl) return;
  admin = new pg.Client({ connectionString: baseDatabaseUrl });
  await admin.connect();
  databaseName = `kasitek_billing_lifecycle_${randomBytes(5).toString("hex")}`;
  await admin.query(`CREATE DATABASE "${databaseName}"`);
  const url = databaseUrlFor(baseDatabaseUrl, databaseName);
  await migrate(url);
  await seed(url);
  paystack = new FakePaystack();
  await paystack.start();
  pool = createPool(url);
  config = loadConfig({
    BILLING_DATABASE_URL: url,
    BILLING_INTERNAL_SECRET: INTERNAL_SECRET,
    BILLING_SNAPSHOT_SECRET: SNAPSHOT_SECRET,
    KASITEK_ADMIN_SERVICE_SECRET: ADMIN_SECRET,
    BILLING_RETURN_ORIGINS: "https://app.kasitek.test",
    PAYSTACK_MODE: "test",
    PAYSTACK_TEST_SECRET_KEY: PAYSTACK_SECRET,
    PAYSTACK_API_BASE_URL: paystack.url,
    BILLING_FREE_PLAN_KEY: "kasitek-free",
    BILLING_TRIAL_PLAN_KEY: "kasitek-pro",
    BILLING_TRIAL_DAYS: "14",
    BILLING_TAX_RATE_BPS: "0",
    BILLING_PROMO_DAILY_MICRO_USD: "20000000",
  });
  app = await buildApi(pool, config);
  await app.ready();
  await publishSeededPaidPlans();
});

after(async () => {
  await app?.close();
  await pool?.end();
  await paystack?.stop();
  if (admin && databaseName) {
    assert.match(databaseName, /^kasitek_billing_lifecycle_[a-f0-9]{10}$/);
    await admin.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`).catch(() => undefined);
  }
  await admin?.end().catch(() => undefined);
});

test("free signup starter credit is one-time across products and trial expiry never replenishes it", { skip }, async () => {
  const payerOrganizationId = `core_org_${randomUUID()}`;
  const email = `free-trial-${randomUUID()}@kasitek.test`;
  const ownerSubject = `usr_${randomUUID()}`;
  const agentsTenant = `ag_${randomUUID()}`;
  const accountId = await ensureOrg({
    product: "agents",
    tenantId: agentsTenant,
    name: "Free Trial Org",
    email,
    ownerSubject,
    payerOrganizationId,
  });
  const growthTenant = `gr_${randomUUID()}`;
  const spectraTenant = `sp_${randomUUID()}`;
  assert.equal(
    await ensureOrg({
      product: "growth",
      tenantId: growthTenant,
      name: "Free Trial Org",
      email,
      ownerSubject,
      payerOrganizationId,
    }),
    accountId,
  );
  assert.equal(
    await ensureOrg({
      product: "spectra",
      tenantId: spectraTenant,
      name: "Free Trial Org",
      email,
      ownerSubject,
      payerOrganizationId,
    }),
    accountId,
  );

  let subs = await pool.query<{ count: string; status: string }>(
    `SELECT COUNT(*)::text AS count, MIN(status) AS status
       FROM billing.subscriptions WHERE billing_account_id=$1`,
    [accountId],
  );
  assert.deepEqual(subs.rows[0], { count: "1", status: "active" });
  let grants = await grantStats(accountId);
  assert.deepEqual(grants, [
    { source: "PROMOTION", count: "1", amount: "1000000", remaining: "1000000" },
  ]);
  let snap = await snapshot(agentsTenant);
  assert.equal(snap.access, "active");
  assert.equal(snap.plan?.key, "kasitek-free");
  assert.equal(snap.credits.balance, "1000000");

  const elig = await productRequest(
    "agents",
    "GET",
    `/internal/trials/eligibility?product=agents&tenantId=${encodeURIComponent(agentsTenant)}`,
  );
  assert.equal(elig.statusCode, 200, elig.body);
  assert.equal((elig.json() as { eligible: boolean }).eligible, true);

  const started = await productRequest("agents", "POST", "/internal/trials", {
    tenantId: agentsTenant,
  });
  assert.equal(started.statusCode, 200, started.body);
  const trial = (started.json() as { subscription: { id: string; status: string; trial_ends_at: string } }).subscription;
  assert.equal(trial.status, "trialing");
  const again = await productRequest("agents", "POST", "/internal/trials", {
    tenantId: agentsTenant,
  });
  assert.equal(again.statusCode, 409);
  // Linking another product while trialing must not start another trial or grant.
  assert.equal(
    await ensureOrg({
      product: "agency",
      tenantId: `vc_${randomUUID()}`,
      name: "Free Trial Org",
      email,
      ownerSubject,
      payerOrganizationId,
    }),
    accountId,
  );
  grants = await grantStats(accountId);
  assert.deepEqual(grants, [
    { source: "PLAN", count: "1", amount: "25000000", remaining: "25000000" },
    { source: "PROMOTION", count: "1", amount: "1000000", remaining: "1000000" },
  ]);
  snap = await snapshot(agentsTenant);
  assert.equal(snap.access, "trialing");
  assert.equal(snap.plan?.key, "kasitek-pro");

  // Expire at the exact boundary; the free fallback keeps the one-time starter
  // grant and revokes unspent trial credits without issuing another PLAN grant.
  await pool.query(
    `UPDATE billing.subscriptions SET trial_ends_at = now() - interval '1 second' WHERE id=$1`,
    [trial.id],
  );
  const expired = await expireTrialsAndGrace(pool, config);
  assert.equal(expired.trialsExpired, 1);
  const trialAfter = await subscriptionRow(trial.id);
  assert.equal(trialAfter.status, "canceled");
  const active = await activeSubscription(accountId);
  assert.ok(active);
  assert.equal(active.plan_key, "kasitek-free");
  assert.equal(active.status, "active");
  grants = await grantStats(accountId);
  assert.deepEqual(grants, [
    { source: "PLAN", count: "1", amount: "25000000", remaining: "0" },
    { source: "PROMOTION", count: "1", amount: "1000000", remaining: "1000000" },
  ]);
  snap = await snapshot(agentsTenant);
  assert.equal(snap.access, "active");
  assert.equal(snap.plan?.key, "kasitek-free");
  assert.equal(snap.credits.balance, "1000000");

  // Admin reassignment to Free also cannot mint another allowance.
  const reassign = await adminRequest(
    "POST",
    `/admin/accounts/${accountId}/subscriptions/assign`,
    { planKey: "kasitek-free", status: "active", reason: "Reassign Free" },
  );
  assert.equal(reassign.statusCode, 200, reassign.body);
  grants = await grantStats(accountId);
  assert.deepEqual(grants, [
    { source: "PLAN", count: "1", amount: "25000000", remaining: "0" },
    { source: "PROMOTION", count: "1", amount: "1000000", remaining: "1000000" },
  ]);
});

test("checkout conversion racing trial expiry leaves one paid subscription and one paid allowance", { skip }, async () => {
  const payerOrganizationId = `core_org_${randomUUID()}`;
  const email = `trial-race-${randomUUID()}@kasitek.test`;
  const tenantId = `ag_${randomUUID()}`;
  const accountId = await ensureOrg({
    product: "agents",
    tenantId,
    name: "Trial Race Org",
    email,
    payerOrganizationId,
  });
  const started = await productRequest("agents", "POST", "/internal/trials", {
    tenantId,
  });
  assert.equal(started.statusCode, 200, started.body);
  const trialId = (started.json() as { subscription: { id: string } }).subscription.id;
  const chk = await productRequest("agents", "POST", "/internal/checkout", {
    tenantId,
    planKey: "kasitek-pro",
    email,
    idempotencyKey: `race-chk-${accountId}`,
    returnUrl: "https://app.kasitek.test/billing",
  });
  assert.equal(chk.statusCode, 200, chk.body);
  const reference = (chk.json() as { reference: string }).reference;
  await pool.query(
    `UPDATE billing.subscriptions SET trial_ends_at = now() - interval '1 second' WHERE id=$1`,
    [trialId],
  );
  const [verifyRes, expiryResult] = await Promise.all([
    productRequest("agents", "POST", `/internal/checkout/${reference}/verify`, {
      tenantId,
    }),
    expireTrialsAndGrace(pool, config),
  ]);
  assert.equal(verifyRes.statusCode, 200, verifyRes.body);
  assert.equal(expiryResult.trialsExpired + expiryResult.graceExpired >= 0, true);
  const activeRows = await pool.query<{ id: string; plan_key: string }>(
    `SELECT s.id, p.key AS plan_key
       FROM billing.subscriptions s
       JOIN billing.plan_versions v ON v.id=s.plan_version_id
       JOIN billing.plans p ON p.id=v.plan_id
      WHERE s.billing_account_id=$1
        AND s.status IN ('trialing','active','past_due','grace')`,
    [accountId],
  );
  assert.equal(activeRows.rows.length, 1);
  assert.equal(activeRows.rows[0]!.plan_key, "kasitek-pro");
  const trialAfter = await subscriptionRow(trialId);
  assert.equal(trialAfter.status, "canceled");
  const grants = await grantStats(accountId);
  // The expired trial grant is revoked (remaining 0); exactly one paid allowance remains.
  assert.deepEqual(grants, [
    { source: "PLAN", count: "2", amount: "50000000", remaining: "25000000" },
    { source: "PROMOTION", count: "1", amount: "1000000", remaining: "1000000" },
  ]);
  const snap = await snapshot(tenantId);
  assert.equal(snap.access, "active");
  assert.equal(snap.plan?.key, "kasitek-pro");
});

test("cancel keeps earned access through provider disable and period end; reactivation and fresh checkout stay single", { skip }, async () => {
  const payerOrganizationId = `core_org_${randomUUID()}`;
  const email = `cancel-${randomUUID()}@kasitek.test`;
  const tenantId = `ag_${randomUUID()}`;
  const accountId = await ensureOrg({
    product: "agents",
    tenantId,
    name: "Cancel Org",
    email,
    payerOrganizationId,
  });
  const checkout = await startCheckout(tenantId, "kasitek-starter", email);
  const providerSub = `SUB_${checkout.reference}`;
  const cancel = await productRequest(
    "agents",
    "POST",
    `/internal/subscriptions/${checkout.subscriptionId}/cancel`,
    { tenantId },
  );
  assert.equal(cancel.statusCode, 200, cancel.body);
  assert.equal((cancel.json() as { cancelAtPeriodEnd: boolean }).cancelAtPeriodEnd, true);
  assert.ok(paystack.disabled.includes(providerSub));
  let sub = await subscriptionRow(checkout.subscriptionId);
  assert.equal(sub.status, "active");
  assert.equal(sub.cancel_at_period_end, true);
  let snap = await snapshot(tenantId);
  assert.equal(snap.access, "active");
  assert.equal(snap.credits.balance, "11000000");

  const disablePayload = {
    event: "subscription.disable",
    data: { id: `disable-${checkout.subscriptionId}`, subscription_code: providerSub },
  };
  const disableRes = await sendWebhook(disablePayload);
  assert.equal(disableRes.statusCode, 200, disableRes.body);
  sub = await subscriptionRow(checkout.subscriptionId);
  assert.equal(sub.status, "active");
  assert.equal(sub.cancel_at_period_end, true);
  snap = await snapshot(tenantId);
  assert.equal(snap.access, "active");

  // A failed webhook delivery can be retried by the provider without losing the effect.
  const retryPayload = {
    event: "subscription.not_renew",
    data: { id: `retry-${checkout.subscriptionId}`, subscription_code: providerSub },
  };
  const retryKey = paystackEventKey(retryPayload);
  await pool.query(
    `INSERT INTO billing.webhook_events(
       id, provider, event_key, event_type, payload, status, error_message, processed_at
     ) VALUES($1,'paystack',$2,'subscription.not_renew',$3::jsonb,'failed','fixture failure',now())`,
    [`whe_${randomUUID()}`, retryKey, JSON.stringify(retryPayload)],
  );
  const retryRes = await sendWebhook(retryPayload);
  assert.equal(retryRes.statusCode, 200, retryRes.body);
  assert.equal((retryRes.json() as { duplicate: boolean }).duplicate, true);
  const retryRow = await pool.query<{ status: string }>(
    `SELECT status FROM billing.webhook_events WHERE event_key=$1`,
    [retryKey],
  );
  assert.equal(retryRow.rows[0]!.status, "processed");

  // Still inside the paid period: no cancellation sweep yet.
  assert.equal(await applyDueCancellations(pool), 0);
  await pool.query(
    `UPDATE billing.subscriptions SET current_period_end = now() - interval '1 second' WHERE id=$1`,
    [checkout.subscriptionId],
  );
  assert.equal(await applyDueCancellations(pool), 1);
  sub = await subscriptionRow(checkout.subscriptionId);
  assert.equal(sub.status, "canceled");
  snap = await snapshot(tenantId);
  assert.equal(snap.access, "none");
  assert.equal(snap.subscription, null);

  // A late successful renewal charge after cancellation is honored for the
  // paid period, but the renewal instruction stays canceled.
  const latePayload = {
    event: "charge.success",
    data: {
      id: 910001,
      status: "success",
      reference: `late-${checkout.reference}`,
      amount: 49900,
      currency: "ZAR",
      subscription_code: providerSub,
      invoice_code: `INV_LATE_${checkout.subscriptionId}`,
      customer: { customer_code: "CUS_TEST", id: 987654 },
    },
  };
  const lateRes = await sendWebhook(latePayload);
  assert.equal(lateRes.statusCode, 200, lateRes.body);
  assert.equal((lateRes.json() as { processed: boolean }).processed, true);
  sub = await subscriptionRow(checkout.subscriptionId);
  assert.equal(sub.status, "active");
  assert.equal(sub.cancel_at_period_end, true);
  assert.ok(sub.current_period_end && sub.current_period_end.getTime() > Date.now());
  const invoices = await invoiceRows(checkout.subscriptionId);
  assert.equal(invoices.length, 2);
  assert.equal(invoices[1]!.status, "paid");
  assert.equal(invoices[1]!.provider_invoice_id, `INV_LATE_${checkout.subscriptionId}`);
  assert.equal((await planGrants(checkout.subscriptionId)).length, 2);
  const replay = await sendWebhook(latePayload);
  assert.equal(replay.statusCode, 200, replay.body);
  assert.equal((replay.json() as { duplicate: boolean }).duplicate, true);
  assert.equal((await invoiceRows(checkout.subscriptionId)).length, 2);
  assert.equal((await planGrants(checkout.subscriptionId)).length, 2);
  snap = await snapshot(tenantId);
  assert.equal(snap.access, "active");

  // Reactivating during the earned period re-enables renewal at the provider.
  const reactivate = await productRequest(
    "agents",
    "POST",
    `/internal/subscriptions/${checkout.subscriptionId}/reactivate`,
    { tenantId },
  );
  assert.equal(reactivate.statusCode, 200, reactivate.body);
  sub = await subscriptionRow(checkout.subscriptionId);
  assert.equal(sub.status, "active");
  assert.equal(sub.cancel_at_period_end, false);
  assert.match(sub.provider_subscription_id ?? "", /^SUB_RESUMED_/);
  assert.equal(paystack.createdSubscriptions.length, 1);

  // Once the cancellation has taken effect, reactivation needs a fresh checkout.
  await productRequest(
    "agents",
    "POST",
    `/internal/subscriptions/${checkout.subscriptionId}/cancel`,
    { tenantId },
  );
  await pool.query(
    `UPDATE billing.subscriptions SET current_period_end = now() - interval '1 second' WHERE id=$1`,
    [checkout.subscriptionId],
  );
  assert.equal(await applyDueCancellations(pool), 1);
  const endedReactivate = await productRequest(
    "agents",
    "POST",
    `/internal/subscriptions/${checkout.subscriptionId}/reactivate`,
    { tenantId },
  );
  assert.equal(endedReactivate.statusCode, 409, endedReactivate.body);
  const oldProviderSub = (await subscriptionRow(checkout.subscriptionId)).provider_subscription_id;
  assert.ok(oldProviderSub);

  const fresh = await startCheckout(tenantId, "kasitek-starter", email);
  const activeRows = await pool.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM billing.subscriptions
      WHERE billing_account_id=$1 AND status IN ('trialing','active','past_due','grace')`,
    [accountId],
  );
  assert.equal(activeRows.rows[0]!.count, "1");
  assert.equal((await activeSubscription(accountId))?.id, fresh.subscriptionId);
  assert.ok(paystack.disabled.includes(oldProviderSub));
});

test("renewal success advances month-end period and grants once; duplicates and replays stay inert", { skip }, async () => {
  const monthEnd = renewalPeriod(
    {
      periodStart: new Date("2026-12-31T00:00:00.000Z"),
      periodEnd: new Date("2027-01-31T00:00:00.000Z"),
    },
    new Date("2027-01-31T00:00:01.000Z"),
  );
  assert.equal(monthEnd.start.toISOString(), "2027-01-31T00:00:00.000Z");
  assert.equal(monthEnd.end.toISOString(), "2027-02-28T00:00:00.000Z");
  assert.equal(monthEnd.recovered, false);

  const payerOrganizationId = `core_org_${randomUUID()}`;
  const email = `renew-${randomUUID()}@kasitek.test`;
  const tenantId = `ag_${randomUUID()}`;
  const accountId = await ensureOrg({
    product: "agents",
    tenantId,
    name: "Renewal Org",
    email,
    payerOrganizationId,
  });
  const checkout = await startCheckout(tenantId, "kasitek-starter", email);
  const providerSub = `SUB_${checkout.reference}`;
  await pool.query(
    `UPDATE billing.subscriptions
        SET current_period_start='2026-11-30T00:00:00.000Z',
            current_period_end='2026-12-31T00:00:00.000Z'
      WHERE id=$1`,
    [checkout.subscriptionId],
  );
  const payload = {
    event: "charge.success",
    data: {
      id: 920001,
      status: "success",
      reference: `renew-${checkout.subscriptionId}`,
      amount: 49900,
      currency: "ZAR",
      subscription_code: providerSub,
      invoice_code: `INV_RENEW_${checkout.subscriptionId}`,
      customer: { customer_code: "CUS_TEST", id: 987654 },
    },
  };
  const res = await sendWebhook(payload);
  assert.equal(res.statusCode, 200, res.body);
  assert.equal((res.json() as { processed: boolean }).processed, true);
  let sub = await subscriptionRow(checkout.subscriptionId);
  assert.equal(sub.status, "active");
  assert.equal(sub.current_period_start?.toISOString(), "2026-12-31T00:00:00.000Z");
  assert.equal(sub.current_period_end?.toISOString(), "2027-01-31T00:00:00.000Z");
  let invoices = await invoiceRows(checkout.subscriptionId);
  assert.equal(invoices.length, 2);
  assert.equal(invoices[1]!.period_start?.toISOString(), "2026-12-31T00:00:00.000Z");
  assert.equal(invoices[1]!.period_end?.toISOString(), "2027-01-31T00:00:00.000Z");
  assert.equal(invoices[1]!.total_minor, "49900");
  let grants = await planGrants(checkout.subscriptionId);
  assert.equal(grants.length, 2);
  assert.equal(grants[1]!.amount, "10000000");
  assert.equal(grants[1]!.ends_at?.toISOString(), "2027-01-31T00:00:00.000Z");
  let snap = await snapshot(tenantId);
  assert.equal(snap.access, "active");
  assert.equal(snap.plan?.key, "kasitek-starter");

  const duplicate = await sendWebhook(payload);
  assert.equal(duplicate.statusCode, 200, duplicate.body);
  assert.equal((duplicate.json() as { duplicate: boolean }).duplicate, true);
  const differentEventSameCharge = await sendWebhook({
    ...payload,
    data: { ...payload.data, id: 920002 },
  });
  assert.equal(differentEventSameCharge.statusCode, 200, differentEventSameCharge.body);
  assert.equal((differentEventSameCharge.json() as { processed: boolean }).processed, true);
  invoices = await invoiceRows(checkout.subscriptionId);
  grants = await planGrants(checkout.subscriptionId);
  assert.equal(invoices.length, 2);
  assert.equal(grants.length, 2);
  sub = await subscriptionRow(checkout.subscriptionId);
  assert.equal(sub.current_period_end?.toISOString(), "2027-01-31T00:00:00.000Z");
  assert.equal(accountId.length > 0, true);
});

test("renewal failure grants grace, preserves deadline, recovers once, expires and recovers late", { skip }, async () => {
  const payerOrganizationId = `core_org_${randomUUID()}`;
  const email = `grace-${randomUUID()}@kasitek.test`;
  const tenantId = `ag_${randomUUID()}`;
  const accountId = await ensureOrg({
    product: "agents",
    tenantId,
    name: "Grace Org",
    email,
    payerOrganizationId,
  });
  const checkout = await startCheckout(tenantId, "kasitek-starter", email);
  const providerSub = `SUB_${checkout.reference}`;

  const failPayload = {
    event: "invoice.payment_failed",
    data: { id: 930001, subscription_code: providerSub },
  };
  const failed = await sendWebhook(failPayload);
  assert.equal(failed.statusCode, 200, failed.body);
  let sub = await subscriptionRow(checkout.subscriptionId);
  assert.equal(sub.status, "past_due");
  assert.ok(sub.grace_ends_at);
  const firstDeadline = sub.grace_ends_at.toISOString();
  let snap = await snapshot(tenantId);
  assert.equal(snap.access, "grace");
  assert.equal(snap.plan?.key, "kasitek-starter");
  assert.equal(snap.features["agents.feature.manage"], true);
  assert.equal(snap.features["agents.feature.handoff"], false);
  assert.equal(snap.limits["limit.agent_count"], 3);
  assert.equal(snap.subscription?.graceEndsAt, firstDeadline);
  assert.deepEqual(await grantStats(accountId), [
    { source: "PLAN", count: "1", amount: "10000000", remaining: "10000000" },
    { source: "PROMOTION", count: "1", amount: "1000000", remaining: "1000000" },
  ]);

  const duplicateFailure = await sendWebhook({
    ...failPayload,
    data: { ...failPayload.data, id: 930002 },
  });
  assert.equal(duplicateFailure.statusCode, 200, duplicateFailure.body);
  sub = await subscriptionRow(checkout.subscriptionId);
  assert.equal(sub.grace_ends_at?.toISOString(), firstDeadline);
  assert.deepEqual(await grantStats(accountId), [
    { source: "PLAN", count: "1", amount: "10000000", remaining: "10000000" },
    { source: "PROMOTION", count: "1", amount: "1000000", remaining: "1000000" },
  ]);

  // Recovery on an already invoiced period clears grace without another invoice or grant.
  const recoverPayload = {
    event: "charge.success",
    data: {
      id: 930003,
      status: "success",
      reference: `recover-${checkout.subscriptionId}`,
      amount: 49900,
      currency: "ZAR",
      subscription_code: providerSub,
      customer: { customer_code: "CUS_TEST", id: 987654 },
    },
  };
  const recovered = await sendWebhook(recoverPayload);
  assert.equal(recovered.statusCode, 200, recovered.body);
  sub = await subscriptionRow(checkout.subscriptionId);
  assert.equal(sub.status, "active");
  assert.equal(sub.grace_ends_at, null);
  assert.equal((await invoiceRows(checkout.subscriptionId)).length, 1);
  assert.equal((await planGrants(checkout.subscriptionId)).length, 1);
  snap = await snapshot(tenantId);
  assert.equal(snap.access, "active");

  // Fail again, verify the deadline boundary, then expire grace.
  const failAgain = await sendWebhook({
    ...failPayload,
    data: { id: 930004, subscription_code: providerSub },
  });
  assert.equal(failAgain.statusCode, 200, failAgain.body);
  await pool.query(
    `UPDATE billing.subscriptions
        SET current_period_start='2026-12-01T00:00:00.000Z',
            current_period_end='2027-01-01T00:00:00.000Z',
            grace_ends_at=now() + interval '1 hour'
      WHERE id=$1`,
    [checkout.subscriptionId],
  );
  let expired = await expireTrialsAndGrace(pool, config);
  assert.equal(expired.graceExpired, 0);
  snap = await snapshot(tenantId);
  assert.equal(snap.access, "grace");
  await pool.query(
    `UPDATE billing.subscriptions SET grace_ends_at = now() - interval '1 second' WHERE id=$1`,
    [checkout.subscriptionId],
  );
  expired = await expireTrialsAndGrace(pool, config);
  assert.equal(expired.graceExpired, 1);
  sub = await subscriptionRow(checkout.subscriptionId);
  assert.equal(sub.status, "canceled");
  snap = await snapshot(tenantId);
  assert.equal(snap.access, "none");

  // A late failure after expiry cannot resurrect the canceled subscription.
  const lateFailure = await sendWebhook({
    ...failPayload,
    data: { id: 930005, subscription_code: providerSub },
  });
  assert.equal(lateFailure.statusCode, 200, lateFailure.body);
  assert.equal((await subscriptionRow(checkout.subscriptionId)).status, "canceled");

  // A late successful payment after grace expiry restores access once.
  const lateRecovery = await sendWebhook({
    event: "charge.success",
    data: {
      id: 930006,
      status: "success",
      reference: `late-grace-${checkout.subscriptionId}`,
      amount: 49900,
      currency: "ZAR",
      subscription_code: providerSub,
      invoice_code: `INV_GRACE_${checkout.subscriptionId}`,
      customer: { customer_code: "CUS_TEST", id: 987654 },
    },
  });
  assert.equal(lateRecovery.statusCode, 200, lateRecovery.body);
  assert.equal((lateRecovery.json() as { processed: boolean }).processed, true);
  sub = await subscriptionRow(checkout.subscriptionId);
  assert.equal(sub.status, "active");
  assert.equal(sub.grace_ends_at, null);
  assert.equal(sub.cancel_at_period_end, false);
  assert.equal((await invoiceRows(checkout.subscriptionId)).length, 2);
  assert.equal((await planGrants(checkout.subscriptionId)).length, 2);
  snap = await snapshot(tenantId);
  assert.equal(snap.access, "active");
  assert.equal(snap.plan?.key, "kasitek-starter");
});

test("reconciliation recovers a missed renewal once and normalizes attention/cancel states", { skip }, async () => {
  const payerOrganizationId = `core_org_${randomUUID()}`;
  const email = `reconcile-${randomUUID()}@kasitek.test`;
  const tenantId = `ag_${randomUUID()}`;
  await ensureOrg({
    product: "agents",
    tenantId,
    name: "Reconcile Org",
    email,
    payerOrganizationId,
  });
  const checkout = await startCheckout(tenantId, "kasitek-starter", email);
  const providerSub = `SUB_${checkout.reference}`;
  await pool.query(
    `UPDATE billing.subscriptions
        SET current_period_start='2026-12-01T00:00:00.000Z',
            current_period_end='2027-01-01T00:00:00.000Z'
      WHERE id=$1`,
    [checkout.subscriptionId],
  );
  paystack.subscriptions.set(providerSub, {
    state: "active",
    periodStart: "2027-01-01T00:00:00.000Z",
    periodEnd: "2027-02-01T00:00:00.000Z",
    invoiceCode: `INV_RECON_${checkout.subscriptionId}`,
    planCode: "PLN_KASITEK_STARTER",
  });
  const provider = providerFromConfig(config);
  const reconciled = await reconcileSubscription(
    pool,
    provider,
    checkout.subscriptionId,
    config,
  );
  assert.equal(reconciled.updated, true);
  assert.equal(reconciled.status, "active");
  let sub = await subscriptionRow(checkout.subscriptionId);
  assert.equal(sub.current_period_start?.toISOString(), "2027-01-01T00:00:00.000Z");
  assert.equal(sub.current_period_end?.toISOString(), "2027-02-01T00:00:00.000Z");
  let invoices = await invoiceRows(checkout.subscriptionId);
  assert.equal(invoices.length, 2);
  assert.equal(invoices[1]!.provider_invoice_id, `INV_RECON_${checkout.subscriptionId}`);
  assert.equal(invoices[1]!.period_start?.toISOString(), "2027-01-01T00:00:00.000Z");
  assert.equal(invoices[1]!.period_end?.toISOString(), "2027-02-01T00:00:00.000Z");
  assert.equal((await planGrants(checkout.subscriptionId)).length, 2);
  const recoveredIssue = await pool.query(
    `SELECT 1 FROM billing.reconciliation_issues
      WHERE provider='paystack' AND resource_type='subscription'
        AND resource_id=$1 AND issue_type='renewal_recovered_by_reconciliation'`,
    [checkout.subscriptionId],
  );
  assert.ok(recoveredIssue.rowCount);

  // Replaying reconciliation and the late webhook does not add invoice/grant.
  await reconcileSubscription(pool, provider, checkout.subscriptionId, config);
  const lateWebhook = await sendWebhook({
    event: "charge.success",
    data: {
      id: 940001,
      status: "success",
      reference: `late-reconcile-${checkout.subscriptionId}`,
      amount: 49900,
      currency: "ZAR",
      subscription_code: providerSub,
      invoice_code: `INV_RECON_${checkout.subscriptionId}`,
      customer: { customer_code: "CUS_TEST", id: 987654 },
    },
  });
  assert.equal(lateWebhook.statusCode, 200, lateWebhook.body);
  invoices = await invoiceRows(checkout.subscriptionId);
  assert.equal(invoices.length, 2);
  assert.equal((await planGrants(checkout.subscriptionId)).length, 2);

  // Provider attention maps to past_due with a real grace deadline (not read_only forever).
  paystack.subscriptions.set(providerSub, {
    state: "attention",
    periodStart: "2027-01-01T00:00:00.000Z",
    periodEnd: "2027-02-01T00:00:00.000Z",
  });
  const attention = await reconcileSubscription(
    pool,
    provider,
    checkout.subscriptionId,
    config,
  );
  assert.equal(attention.status, "past_due");
  sub = await subscriptionRow(checkout.subscriptionId);
  assert.equal(sub.status, "past_due");
  assert.ok(sub.grace_ends_at);
  let snap = await snapshot(tenantId);
  assert.equal(snap.access, "grace");

  // Active clears grace; provider cancelled while period remains retains access.
  paystack.subscriptions.set(providerSub, {
    state: "active",
    periodStart: "2027-01-01T00:00:00.000Z",
    periodEnd: "2027-02-01T00:00:00.000Z",
  });
  await reconcileSubscription(pool, provider, checkout.subscriptionId, config);
  paystack.subscriptions.set(providerSub, {
    state: "cancelled",
    periodStart: "2027-01-01T00:00:00.000Z",
    periodEnd: "2027-02-01T00:00:00.000Z",
  });
  const cancelled = await reconcileSubscription(
    pool,
    provider,
    checkout.subscriptionId,
    config,
  );
  assert.equal(cancelled.status, "active");
  sub = await subscriptionRow(checkout.subscriptionId);
  assert.equal(sub.status, "active");
  assert.equal(sub.cancel_at_period_end, true);
  snap = await snapshot(tenantId);
  assert.equal(snap.access, "active");
});

test("scheduled downgrade undo and period-end apply keep one active subscription and free fallback does not replenish", { skip }, async () => {
  const payerOrganizationId = `core_org_${randomUUID()}`;
  const email = `downgrade-${randomUUID()}@kasitek.test`;
  const tenantId = `ag_${randomUUID()}`;
  const accountId = await ensureOrg({
    product: "agents",
    tenantId,
    name: "Downgrade Org",
    email,
    payerOrganizationId,
  });
  const checkout = await startCheckout(tenantId, "kasitek-pro", email);
  const providerSub = `SUB_${checkout.reference}`;
  let grants = await grantStats(accountId);
  assert.deepEqual(grants, [
    { source: "PLAN", count: "1", amount: "25000000", remaining: "25000000" },
    { source: "PROMOTION", count: "1", amount: "1000000", remaining: "1000000" },
  ]);

  const schedule = await productRequest(
    "agents",
    "POST",
    `/internal/subscriptions/${checkout.subscriptionId}/schedule-downgrade`,
    { tenantId, planKey: "kasitek-starter" },
  );
  assert.equal(schedule.statusCode, 200, schedule.body);
  const scheduled = schedule.json() as {
    scheduled: boolean;
    planKey: string;
    planName: string;
    effectiveAt: string;
    amountDueMinor: string;
    currency: string;
    requiresPayment: boolean;
  };
  assert.equal(scheduled.scheduled, true);
  assert.equal(scheduled.planKey, "kasitek-starter");
  assert.equal(scheduled.planName, "Starter");
  assert.equal(scheduled.amountDueMinor, "49900");
  assert.equal(scheduled.currency, "ZAR");
  assert.equal(scheduled.requiresPayment, true);
  assert.ok(scheduled.effectiveAt);
  assert.ok(paystack.disabled.includes(providerSub));
  let sub = await subscriptionRow(checkout.subscriptionId);
  assert.ok(sub.scheduled_plan_version_id);
  assert.equal(sub.cancel_at_period_end, true);
  assert.equal(sub.current_period_end?.toISOString(), scheduled.effectiveAt);
  let snap = await snapshot(tenantId);
  assert.equal(snap.subscription?.scheduledPlanKey, "kasitek-starter");
  assert.equal(snap.access, "active");

  // Disable webhook must not end earned access early.
  const disable = await sendWebhook({
    event: "subscription.disable",
    data: { id: 950001, subscription_code: providerSub },
  });
  assert.equal(disable.statusCode, 200, disable.body);
  sub = await subscriptionRow(checkout.subscriptionId);
  assert.equal(sub.status, "active");
  assert.equal(sub.cancel_at_period_end, true);

  const createdBeforeUndo = paystack.createdSubscriptions.length;
  const undo = await productRequest(
    "agents",
    "POST",
    `/internal/subscriptions/${checkout.subscriptionId}/cancel-downgrade`,
    { tenantId },
  );
  assert.equal(undo.statusCode, 200, undo.body);
  sub = await subscriptionRow(checkout.subscriptionId);
  assert.equal(sub.scheduled_plan_version_id, null);
  assert.equal(sub.cancel_at_period_end, false);
  assert.match(sub.provider_subscription_id ?? "", /^SUB_RESUMED_/);
  assert.equal(paystack.createdSubscriptions.length, createdBeforeUndo + 1);

  // An undone downgrade never applies at the period boundary.
  await pool.query(
    `UPDATE billing.subscriptions SET current_period_end = now() - interval '1 minute' WHERE id=$1`,
    [checkout.subscriptionId],
  );
  assert.equal(await applyDueScheduledDowngrades(pool, config), 0);
  snap = await snapshot(tenantId);
  assert.equal(snap.plan?.key, "kasitek-pro");

  // Scheduling a paid downgrade again at period end preserves the earned paid
  // term, then falls back to Free without charging, invoicing or granting the
  // target paid plan until a fresh checkout payment is verified.
  const scheduleAgain = await productRequest(
    "agents",
    "POST",
    `/internal/subscriptions/${checkout.subscriptionId}/schedule-downgrade`,
    { tenantId, planKey: "kasitek-starter" },
  );
  assert.equal(scheduleAgain.statusCode, 200, scheduleAgain.body);
  const oldEnd = (await subscriptionRow(checkout.subscriptionId)).current_period_end!;
  const createdBeforeApply = paystack.createdSubscriptions.length;
  assert.equal(await applyDueScheduledDowngrades(pool, config), 1);
  const oldAfter = await subscriptionRow(checkout.subscriptionId);
  assert.equal(oldAfter.status, "canceled");
  assert.equal(oldAfter.scheduled_plan_version_id, null);
  const activeRows = await pool.query<{ count: string; id: string }>(
    `SELECT COUNT(*)::text AS count, MIN(id) AS id
       FROM billing.subscriptions
      WHERE billing_account_id=$1
        AND status IN ('trialing','active','past_due','grace')`,
    [accountId],
  );
  assert.equal(activeRows.rows[0]!.count, "1");
  assert.notEqual(activeRows.rows[0]!.id, checkout.subscriptionId);
  const active = await activeSubscription(accountId);
  assert.equal(active?.plan_key, "kasitek-free");
  assert.equal(active?.status, "active");
  assert.equal(active?.provider_subscription_id, null);
  assert.ok(active?.scheduled_plan_version_id);
  assert.equal(active?.current_period_end?.getTime(), oldEnd.getTime());
  const newSubId = active!.id;
  assert.equal((await planGrants(newSubId)).length, 0);
  assert.equal((await invoiceRows(newSubId)).length, 0);
  assert.equal((await invoiceRows(checkout.subscriptionId)).length, 1);
  grants = await grantStats(accountId);
  assert.deepEqual(grants, [
    { source: "PLAN", count: "1", amount: "25000000", remaining: "0" },
    { source: "PROMOTION", count: "1", amount: "1000000", remaining: "1000000" },
  ]);
  assert.equal(paystack.createdSubscriptions.length, createdBeforeApply);
  assert.equal(await applyDueScheduledDowngrades(pool, config), 0);
  snap = await snapshot(tenantId);
  assert.equal(snap.access, "active");
  assert.equal(snap.plan?.key, "kasitek-free");
  assert.equal(snap.subscription?.scheduledPlanKey, "kasitek-starter");
  assert.equal(snap.credits.balance, "1000000");

  // Downgrade to Free at period end does not mint a second starter allowance.
  const freeTenant = `ag_${randomUUID()}`;
  const freeEmail = `free-down-${randomUUID()}@kasitek.test`;
  const freeAccountId = await ensureOrg({
    product: "agents",
    tenantId: freeTenant,
    name: "Free Downgrade Org",
    email: freeEmail,
    payerOrganizationId: `core_org_${randomUUID()}`,
  });
  const freeCheckout = await startCheckout(freeTenant, "kasitek-starter", freeEmail);
  const freeSchedule = await productRequest(
    "agents",
    "POST",
    `/internal/subscriptions/${freeCheckout.subscriptionId}/schedule-downgrade`,
    { tenantId: freeTenant, planKey: "kasitek-free" },
  );
  assert.equal(freeSchedule.statusCode, 200, freeSchedule.body);
  await pool.query(
    `UPDATE billing.subscriptions SET current_period_end = now() - interval '1 minute' WHERE id=$1`,
    [freeCheckout.subscriptionId],
  );
  assert.equal(await applyDueScheduledDowngrades(pool, config), 1);
  const freeActive = await activeSubscription(freeAccountId);
  assert.equal(freeActive?.plan_key, "kasitek-free");
  const freeGrants = await grantStats(freeAccountId);
  assert.deepEqual(freeGrants, [
    { source: "PLAN", count: "1", amount: "10000000", remaining: "0" },
    { source: "PROMOTION", count: "1", amount: "1000000", remaining: "1000000" },
  ]);
  const freeSnap = await snapshot(freeTenant);
  assert.equal(freeSnap.access, "active");
  assert.equal(freeSnap.plan?.key, "kasitek-free");
  assert.equal(freeSnap.credits.balance, "1000000");
});

test("paid downgrade waits for fresh verified checkout across abandon, delayed webhook, callback replay and duplicate events", { skip }, async () => {
  const payerOrganizationId = `core_org_${randomUUID()}`;
  const email = `paid-down-${randomUUID()}@kasitek.test`;
  const tenantId = `ag_${randomUUID()}`;
  const accountId = await ensureOrg({
    product: "agents",
    tenantId,
    name: "Paid Downgrade Org",
    email,
    payerOrganizationId,
  });
  const checkout = await startCheckout(tenantId, "kasitek-pro", email);
  const providerSub = `SUB_${checkout.reference}`;
  await pool.query(
    `UPDATE billing.subscriptions
        SET current_period_start='2026-12-01T00:00:00.000Z',
            current_period_end='2026-12-31T00:00:00.000Z'
      WHERE id=$1`,
    [checkout.subscriptionId],
  );

  const createdBefore = paystack.createdSubscriptions.length;
  const schedule = await productRequest(
    "agents",
    "POST",
    `/internal/subscriptions/${checkout.subscriptionId}/schedule-downgrade`,
    { tenantId, planKey: "kasitek-starter" },
  );
  assert.equal(schedule.statusCode, 200, schedule.body);
  const scheduled = schedule.json() as {
    planKey: string;
    effectiveAt: string;
    amountDueMinor: string;
    currency: string;
    requiresPayment: boolean;
  };
  assert.equal(scheduled.planKey, "kasitek-starter");
  assert.equal(scheduled.effectiveAt, "2026-12-31T00:00:00.000Z");
  assert.equal(scheduled.amountDueMinor, "49900");
  assert.equal(scheduled.currency, "ZAR");
  assert.equal(scheduled.requiresPayment, true);
  assert.ok(paystack.disabled.includes(providerSub));
  assert.equal(paystack.createdSubscriptions.length, createdBefore);
  let snap = await snapshot(tenantId);
  assert.equal(snap.plan?.key, "kasitek-pro");
  assert.equal(snap.subscription?.scheduledPlanKey, "kasitek-starter");
  assert.equal(snap.credits.balance, "26000000");

  assert.equal(await applyDueScheduledDowngrades(pool, config), 1);
  const oldAfter = await subscriptionRow(checkout.subscriptionId);
  assert.equal(oldAfter.status, "canceled");
  assert.equal(oldAfter.scheduled_plan_version_id, null);
  const fallback = await activeSubscription(accountId);
  assert.ok(fallback);
  assert.equal(fallback!.plan_key, "kasitek-free");
  assert.equal(fallback!.status, "active");
  assert.equal(fallback!.provider_subscription_id, null);
  assert.ok(fallback!.scheduled_plan_version_id);
  assert.equal(fallback!.current_period_end?.toISOString(), "2026-12-31T00:00:00.000Z");
  assert.equal((await planGrants(fallback!.id)).length, 0);
  assert.equal((await invoiceRows(fallback!.id)).length, 0);
  assert.equal((await invoiceRows(checkout.subscriptionId)).length, 1);
  assert.deepEqual(await grantStats(accountId), [
    { source: "PLAN", count: "1", amount: "25000000", remaining: "0" },
    { source: "PROMOTION", count: "1", amount: "1000000", remaining: "1000000" },
  ]);

  // An abandoned fresh checkout leaves the account on Free with the pending
  // intent and no paid period, allowance or invoice.
  const abandon = await productRequest("agents", "POST", "/internal/checkout", {
    tenantId,
    planKey: "kasitek-starter",
    email,
    idempotencyKey: `down-abandon-${randomUUID()}`,
    returnUrl: "https://app.kasitek.test/billing",
  });
  assert.equal(abandon.statusCode, 200, abandon.body);
  const abandonReference = (abandon.json() as { reference: string }).reference;
  paystack.transactions.get(abandonReference)!.status = "failed";
  const abandoned = await productRequest(
    "agents",
    "POST",
    `/internal/checkout/${abandonReference}/verify`,
    { tenantId },
  );
  assert.equal(abandoned.statusCode, 200, abandoned.body);
  assert.equal((abandoned.json() as { status: string }).status, "pending");
  const stillFallback = await activeSubscription(accountId);
  assert.equal(stillFallback?.id, fallback!.id);
  assert.equal(stillFallback?.plan_key, "kasitek-free");
  assert.equal((await invoiceRows(fallback!.id)).length, 0);
  assert.equal((await planGrants(fallback!.id)).length, 0);

  // A new checkout completes through a delayed signed webhook before the
  // browser callback arrives.
  const fresh = await productRequest("agents", "POST", "/internal/checkout", {
    tenantId,
    planKey: "kasitek-starter",
    email,
    idempotencyKey: `down-fresh-${randomUUID()}`,
    returnUrl: "https://app.kasitek.test/billing",
  });
  assert.equal(fresh.statusCode, 200, fresh.body);
  const freshReference = (fresh.json() as { reference: string }).reference;
  const freshProviderSub = `SUB_${freshReference}`;
  const payload = {
    event: "charge.success",
    data: {
      id: 960001,
      status: "success",
      reference: freshReference,
      amount: 49900,
      currency: "ZAR",
      subscription_code: freshProviderSub,
      invoice_code: `INV_DOWN_${freshReference}`,
      customer: { customer_code: "CUS_TEST", id: 987654 },
    },
  };
  const webhook = await sendWebhook(payload);
  assert.equal(webhook.statusCode, 200, webhook.body);
  assert.equal((webhook.json() as { processed: boolean }).processed, true);
  const activeRows = await pool.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM billing.subscriptions
      WHERE billing_account_id=$1
        AND status IN ('trialing','active','past_due','grace')`,
    [accountId],
  );
  assert.equal(activeRows.rows[0]!.count, "1");
  const active = await activeSubscription(accountId);
  assert.ok(active);
  assert.notEqual(active!.id, fallback!.id);
  assert.equal(active!.plan_key, "kasitek-starter");
  assert.equal(active!.status, "active");
  assert.equal(active!.scheduled_plan_version_id, null);
  assert.equal(active!.provider_subscription_id, freshProviderSub);
  assert.equal((await subscriptionRow(fallback!.id)).status, "canceled");
  assert.equal((await subscriptionRow(fallback!.id)).scheduled_plan_version_id, null);
  assert.equal(paystack.subscriptions.get(freshProviderSub)?.planCode, "PLN_KASITEK_STARTER");
  assert.ok(paystack.disabled.includes(providerSub));
  assert.equal(paystack.disabled.includes(freshProviderSub), false);
  assert.equal(paystack.createdSubscriptions.length, createdBefore);
  const freshInvoices = await invoiceRows(active!.id);
  assert.equal(freshInvoices.length, 1);
  assert.equal(freshInvoices[0]!.status, "paid");
  assert.equal(freshInvoices[0]!.total_minor, "49900");
  const freshGrants = await planGrants(active!.id);
  assert.equal(freshGrants.length, 1);
  assert.equal(freshGrants[0]!.amount, "10000000");
  assert.equal((await planGrants(checkout.subscriptionId))[0]!.remaining, "0");
  assert.deepEqual(await grantStats(accountId), [
    { source: "PLAN", count: "2", amount: "35000000", remaining: "10000000" },
    { source: "PROMOTION", count: "1", amount: "1000000", remaining: "1000000" },
  ]);
  snap = await snapshot(tenantId);
  assert.equal(snap.access, "active");
  assert.equal(snap.plan?.key, "kasitek-starter");
  assert.equal(snap.subscription?.scheduledPlanKey, null);
  assert.equal(snap.credits.balance, "11000000");

  // Duplicate delivery and a second event for the same charge stay inert.
  const duplicate = await sendWebhook(payload);
  assert.equal(duplicate.statusCode, 200, duplicate.body);
  assert.equal((duplicate.json() as { duplicate: boolean }).duplicate, true);
  const sameCharge = await sendWebhook({
    ...payload,
    data: { ...payload.data, id: 960002 },
  });
  assert.equal(sameCharge.statusCode, 200, sameCharge.body);
  assert.equal((sameCharge.json() as { processed: boolean }).processed, true);
  // A delayed browser callback after the webhook also stays inert.
  const callback = await productRequest(
    "agents",
    "POST",
    `/internal/checkout/${freshReference}/verify`,
    { tenantId },
  );
  assert.equal(callback.statusCode, 200, callback.body);
  const callbackBody = callback.json() as {
    status: string;
    subscriptionId: string;
    invoiceId: string;
  };
  assert.equal(callbackBody.status, "completed");
  assert.equal(callbackBody.subscriptionId, active!.id);
  assert.equal((await invoiceRows(active!.id)).length, 1);
  assert.equal((await planGrants(active!.id)).length, 1);
  assert.deepEqual(await grantStats(accountId), [
    { source: "PLAN", count: "2", amount: "35000000", remaining: "10000000" },
    { source: "PROMOTION", count: "1", amount: "1000000", remaining: "1000000" },
  ]);
});

test("pending paid downgrade intent can be canceled after the boundary without granting a paid plan", { skip }, async () => {
  const payerOrganizationId = `core_org_${randomUUID()}`;
  const email = `pending-undo-${randomUUID()}@kasitek.test`;
  const tenantId = `ag_${randomUUID()}`;
  const accountId = await ensureOrg({
    product: "agents",
    tenantId,
    name: "Pending Undo Org",
    email,
    payerOrganizationId,
  });
  const checkout = await startCheckout(tenantId, "kasitek-pro", email);
  await pool.query(
    `UPDATE billing.subscriptions
        SET current_period_start='2026-12-01T00:00:00.000Z',
            current_period_end='2026-12-31T00:00:00.000Z'
      WHERE id=$1`,
    [checkout.subscriptionId],
  );
  const schedule = await productRequest(
    "agents",
    "POST",
    `/internal/subscriptions/${checkout.subscriptionId}/schedule-downgrade`,
    { tenantId, planKey: "kasitek-starter" },
  );
  assert.equal(schedule.statusCode, 200, schedule.body);
  assert.equal(await applyDueScheduledDowngrades(pool, config), 1);
  const fallback = await activeSubscription(accountId);
  assert.ok(fallback);
  assert.equal(fallback!.plan_key, "kasitek-free");
  assert.ok(fallback!.scheduled_plan_version_id);

  const undo = await productRequest(
    "agents",
    "POST",
    `/internal/subscriptions/${fallback!.id}/cancel-downgrade`,
    { tenantId },
  );
  assert.equal(undo.statusCode, 200, undo.body);
  const after = await activeSubscription(accountId);
  assert.equal(after?.id, fallback!.id);
  assert.equal(after?.plan_key, "kasitek-free");
  assert.equal(after?.scheduled_plan_version_id, null);
  assert.equal(after?.cancel_at_period_end, false);
  assert.equal(after?.current_period_end, null);
  assert.equal((await planGrants(fallback!.id)).length, 0);
  assert.equal((await invoiceRows(fallback!.id)).length, 0);
  assert.deepEqual(await grantStats(accountId), [
    { source: "PLAN", count: "1", amount: "25000000", remaining: "0" },
    { source: "PROMOTION", count: "1", amount: "1000000", remaining: "1000000" },
  ]);
  const snap = await snapshot(tenantId);
  assert.equal(snap.access, "active");
  assert.equal(snap.plan?.key, "kasitek-free");
  assert.equal(snap.subscription?.scheduledPlanKey, null);
  assert.equal(snap.credits.balance, "1000000");
});

test("scheduled paid downgrade does not cut short an active payment-failure grace window", { skip }, async () => {
  const payerOrganizationId = `core_org_${randomUUID()}`;
  const email = `down-grace-${randomUUID()}@kasitek.test`;
  const tenantId = `ag_${randomUUID()}`;
  const accountId = await ensureOrg({
    product: "agents",
    tenantId,
    name: "Downgrade Grace Org",
    email,
    payerOrganizationId,
  });
  const checkout = await startCheckout(tenantId, "kasitek-pro", email);
  const providerSub = `SUB_${checkout.reference}`;
  await pool.query(
    `UPDATE billing.subscriptions
        SET current_period_start='2026-12-01T00:00:00.000Z',
            current_period_end='2026-12-31T00:00:00.000Z'
      WHERE id=$1`,
    [checkout.subscriptionId],
  );
  const schedule = await productRequest(
    "agents",
    "POST",
    `/internal/subscriptions/${checkout.subscriptionId}/schedule-downgrade`,
    { tenantId, planKey: "kasitek-starter" },
  );
  assert.equal(schedule.statusCode, 200, schedule.body);
  const failed = await sendWebhook({
    event: "invoice.payment_failed",
    data: { id: 970001, subscription_code: providerSub },
  });
  assert.equal(failed.statusCode, 200, failed.body);
  assert.equal(await applyDueScheduledDowngrades(pool, config), 0);
  let snap = await snapshot(tenantId);
  assert.equal(snap.access, "grace");
  assert.equal(snap.plan?.key, "kasitek-pro");
  assert.equal(snap.features["agents.feature.branding"], true);
  assert.equal(snap.subscription?.scheduledPlanKey, "kasitek-starter");
  assert.deepEqual(await grantStats(accountId), [
    { source: "PLAN", count: "1", amount: "25000000", remaining: "25000000" },
    { source: "PROMOTION", count: "1", amount: "1000000", remaining: "1000000" },
  ]);

  await pool.query(
    `UPDATE billing.subscriptions SET grace_ends_at = now() - interval '1 second' WHERE id=$1`,
    [checkout.subscriptionId],
  );
  const expired = await expireTrialsAndGrace(pool, config);
  assert.equal(expired.graceExpired, 1);
  assert.equal(await applyDueScheduledDowngrades(pool, config), 0);
  snap = await snapshot(tenantId);
  assert.equal(snap.access, "none");
  assert.equal((await subscriptionRow(checkout.subscriptionId)).status, "canceled");
});
