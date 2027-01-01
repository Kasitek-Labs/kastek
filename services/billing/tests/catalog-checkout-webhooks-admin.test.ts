import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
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
import { activateDueScheduledPlanVersions } from "../src/catalog.js";
import { loadConfig, type BillingConfig } from "../src/config.js";
import { createPool } from "../src/db.js";
import { migrate } from "../src/migrate-main.js";
import { providerFromConfig } from "../src/paystack.js";
import { seed } from "../src/seed-main.js";
import { retryFailedWebhooks } from "../src/webhooks.js";

const databaseUrl = process.env.BILLING_TEST_DATABASE_URL;
const skip = databaseUrl
  ? false
  : "Set BILLING_TEST_DATABASE_URL to a disposable PostgreSQL database";

const INTERNAL_SECRET = "billing-focus-internal-secret-000000000000";
const SNAPSHOT_SECRET = "billing-focus-snapshot-secret-000000000000";
const ADMIN_SECRET = "billing-focus-admin-secret-0000000000000000";
const PAYSTACK_SECRET = "sk_test_billing_focus_fixture";

interface FakeTransaction {
  amount: number;
  currency: string;
  email: string;
  plan?: string;
  metadata?: Record<string, unknown>;
  callbackUrl?: string;
  customer: string;
  subscription: string;
  omitSubscription?: boolean;
  providerCustomerId?: number;
  referenceOverride?: string;
  periodStart: string;
  periodEnd: string;
  status: string;
}

function fakeTransactionId(reference: string): number {
  let hash = 11;
  for (const char of reference) hash = (hash * 31 + char.charCodeAt(0)) % 1_000_000_000;
  return 100_000 + hash;
}

class FocusFakePaystack {
  server!: Server;
  url!: string;
  transactions = new Map<string, FakeTransaction>();
  initialized: Array<{
    reference: string;
    amount: number;
    currency: string;
    email: string;
    plan?: string;
    metadata?: Record<string, unknown>;
    callbackUrl?: string;
  }> = [];
  disabled: string[] = [];

  async start(): Promise<void> {
    this.server = createServer((request, response) => void this.handle(request, response));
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
        metadata?: Record<string, unknown>;
        callback_url?: string;
      };
      this.initialized.push({
        reference: body.reference,
        amount: body.amount,
        currency: body.currency,
        email: body.email,
        plan: body.plan,
        metadata: body.metadata,
        callbackUrl: body.callback_url,
      });
      this.transactions.set(body.reference, {
        amount: body.amount,
        currency: body.currency,
        email: body.email,
        plan: body.plan,
        metadata: body.metadata,
        callbackUrl: body.callback_url,
        customer: "CUS_TEST",
        subscription: `SUB_${body.reference}`,
        periodStart: new Date().toISOString(),
        periodEnd: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        status: "success",
      });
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
          reference: value.referenceOverride ?? reference,
          amount: value.amount,
          currency: value.currency,
          customer: {
            customer_code: value.customer,
            ...(value.providerCustomerId ? { id: value.providerCustomerId } : {}),
          },
          ...(value.omitSubscription
            ? {}
            : { subscription: { subscription_code: value.subscription } }),
        },
      });
    }
    if (request.method === "GET" && url.pathname.startsWith("/subscription/")) {
      const id = decodeURIComponent(url.pathname.slice("/subscription/".length));
      return send(200, {
        status: true,
        data: {
          subscription_code: id,
          email_token: `TOK_${id}`,
          status: this.disabled.includes(id) ? "non-renewing" : "active",
          customer: { customer_code: "CUS_TEST" },
          plan: { plan_code: "PLN_KASITEK_STARTER" },
          authorization: { authorization_code: "AUTH_TEST", reusable: true },
          next_payment_date: new Date(Date.now() + 30 * 86_400_000).toISOString(),
          createdAt: new Date().toISOString(),
        },
      });
    }
    if (request.method === "POST" && url.pathname === "/subscription/disable") {
      const body = JSON.parse(await this.body(request)) as { code: string };
      this.disabled.push(body.code);
      return send(200, { status: true, data: {} });
    }
    if (request.method === "POST" && url.pathname === "/subscription/enable") {
      return send(200, { status: true, data: {} });
    }
    return send(404, { status: false, message: `Unhandled ${request.method} ${url.pathname}` });
  }
}

let pool: pg.Pool;
let app: FastifyInstance;
let config: BillingConfig;
let paystack: FocusFakePaystack;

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

function adminHeaders(
  method: string,
  path: string,
  body = "",
  role = "operator",
  actorId = "admin-focus",
): Record<string, string> {
  return {
    "x-kasitek-admin-authority": createAdminAuthority({
      secret: ADMIN_SECRET,
      audience: "billing",
      method,
      path: path.split("?")[0]!,
      body,
      actor: { id: actorId, role },
    }),
    ...(body ? { "content-type": "application/json" } : {}),
  };
}

function webhookHeaders(raw: string): Record<string, string> {
  const sig = createHmac("sha512", PAYSTACK_SECRET).update(raw).digest("hex");
  return {
    "content-type": "application/json",
    "x-paystack-signature": sig,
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
  role = "operator",
  actorId = "admin-focus",
) {
  const raw = payload === undefined ? "" : JSON.stringify(payload);
  return app.inject({
    method,
    url,
    headers: adminHeaders(method, url, raw, role, actorId),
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
  product?: string;
  tenantId?: string;
  name: string;
  email: string;
}): Promise<{ accountId: string; tenantId: string; product: string }> {
  const product = input.product ?? "growth";
  const tenantId = input.tenantId ?? `${product.slice(0, 2)}_${randomUUID()}`;
  const res = await productRequest(product, "POST", "/internal/accounts/ensure", {
    tenantId,
    name: input.name,
    billingEmail: input.email,
    ownerIssuer: "https://id.kasitek.test",
    ownerSubject: `usr_${randomUUID()}`,
  });
  assert.equal(res.statusCode, 200, res.body);
  return {
    accountId: (res.json() as { accountId: string }).accountId,
    tenantId,
    product,
  };
}

async function createCheckout(
  org: { tenantId: string; product: string },
  planKey: string,
  idempotencyKey = `chk-${randomUUID()}`,
) {
  return productRequest(org.product, "POST", "/internal/checkout", {
    tenantId: org.tenantId,
    planKey,
    email: "ignored@kasitek.test",
    idempotencyKey,
    returnUrl: "https://app.kasitek.test/billing",
  });
}

async function verifyCheckout(
  org: { tenantId: string; product: string },
  reference: string,
) {
  return productRequest(
    org.product,
    "POST",
    `/internal/checkout/${encodeURIComponent(reference)}/verify`,
    { tenantId: org.tenantId },
  );
}

async function createPackCheckout(
  org: { tenantId: string; product: string },
  packKey: string,
  idempotencyKey = `pack-${randomUUID()}`,
) {
  return productRequest(org.product, "POST", "/internal/checkout/credit-pack", {
    tenantId: org.tenantId,
    packKey,
    idempotencyKey,
    returnUrl: "https://app.kasitek.test/usage",
  });
}

async function assignPaidPlan(
  org: { accountId: string },
  planKey = "kasitek-starter",
): Promise<void> {
  const assigned = await adminRequest(
    "POST",
    `/admin/accounts/${org.accountId}/subscriptions/assign`,
    { planKey, status: "active", reason: "Credit pack fixture paid plan" },
  );
  assert.equal(assigned.statusCode, 200, assigned.body);
}

async function enableCreditTopups(accountId: string, reason: string): Promise<void> {
  const grant = await adminRequest("POST", `/admin/accounts/${accountId}/grants`, {
    key: "platform.feature.credit_topups",
    value: true,
    reason,
  });
  assert.equal(grant.statusCode, 200, grant.body);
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
  if (!databaseUrl) return;
  const resetPool = new pg.Pool({ connectionString: databaseUrl });
  await resetPool.query("DROP SCHEMA IF EXISTS billing CASCADE");
  await resetPool.end();

  await migrate(databaseUrl);
  await seed(databaseUrl);

  paystack = new FocusFakePaystack();
  await paystack.start();
  pool = createPool(databaseUrl);
  config = loadConfig({
    BILLING_DATABASE_URL: databaseUrl,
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
});

test("trial configuration reads the singular plan key and ignores legacy plural JSON", () => {
  const base = {
    BILLING_DATABASE_URL: "postgresql:///unused?host=/var/run/postgresql&port=5433",
    BILLING_INTERNAL_SECRET: "s".repeat(64),
    BILLING_SNAPSHOT_SECRET: "t".repeat(64),
    BILLING_RETURN_ORIGINS: "http://localhost:3000",
  };
  const pluralOnly = loadConfig({
    ...base,
    BILLING_TRIAL_PLANS_JSON: JSON.stringify({ kasitek: "kasitek-pro" }),
  });
  assert.equal(pluralOnly.trialPlanKey, null);
  assert.equal(pluralOnly.trialDays, 14);
  const singular = loadConfig({
    ...base,
    BILLING_TRIAL_PLAN_KEY: "kasitek-pro",
    BILLING_TRIAL_DAYS: "7",
  });
  assert.equal(singular.trialPlanKey, "kasitek-pro");
  assert.equal(singular.trialDays, 7);
  assert.throws(
    () => loadConfig({ ...base, BILLING_TRIAL_DAYS: "0" }),
    /BILLING_TRIAL_DAYS is out of range/,
  );
});

test("admin catalog validates, publishes, schedules, retires plans and packs, pins subscribers, and audits changes", { skip }, async () => {
  // Unauthorized and viewer access.
  const noAuth = await app.inject({ method: "GET", url: "/admin/catalog" });
  assert.equal(noAuth.statusCode, 401);
  const badAuth = await app.inject({
    method: "GET",
    url: "/admin/catalog",
    headers: { "x-kasitek-admin-authority": "invalid" },
  });
  assert.equal(badAuth.statusCode, 401);
  const viewerCatalog = await adminRequest("GET", "/admin/catalog", undefined, "viewer");
  assert.equal(viewerCatalog.statusCode, 200, viewerCatalog.body);
  assert.throws(
    () => adminHeaders("POST", "/admin/plans", "{}", "viewer"),
    /Insufficient admin capability/,
  );

  // Plan input validation.
  const validPlan = {
    product: "kasitek",
    key: `kasitek-focus-${randomUUID().slice(0, 8)}`,
    name: "Focus Plan",
    amountMinor: "1500",
    currency: "ZAR",
    taxInclusive: false,
    taxRateBps: 0,
    creditsPerPeriod: "1000000",
  };
  const invalidPlans: Array<[Record<string, unknown>, RegExp]> = [
    [{ ...validPlan, key: `${validPlan.key}-cur`, currency: "1A!" }, /Plan currency is invalid/],
    [{ ...validPlan, key: `${validPlan.key}-amt`, amountMinor: "-1" }, /out of range/],
    [{ ...validPlan, key: `${validPlan.key}-tax`, taxRateBps: 10001 }, /Tax rate is invalid/],
    [{ ...validPlan, key: `${validPlan.key}-int`, interval: "weekly" }, /Interval must be monthly or annual/],
    [{ ...validPlan, key: `${validPlan.key}-cred`, creditsPerPeriod: "-5" }, /Plan credits is invalid/],
  ];
  for (const [body, pattern] of invalidPlans) {
    const res = await adminRequest("POST", "/admin/plans", body);
    assert.equal(res.statusCode, 400, res.body);
    assert.match(String((res.json() as { error: string }).error), pattern);
  }

  // Draft cannot be purchased or shown publicly.
  const draftRes = await adminRequest("POST", "/admin/plans", validPlan);
  assert.equal(draftRes.statusCode, 200, draftRes.body);
  const draftVersion = draftRes.json() as { versionId: string; status: string };
  assert.equal(draftVersion.status, "draft");
  assert.equal((await productRequest("growth", "GET", `/internal/plans/${validPlan.key}`)).statusCode, 404);
  const draftOrg = await ensureOrg({
    name: "Draft Org",
    email: `draft-${randomUUID()}@kasitek.test`,
  });
  assert.equal((await createCheckout(draftOrg, validPlan.key)).statusCode, 404);

  // Paid publish requires a Paystack code; updates and provider mappings validate.
  const publishNoCode = await adminRequest(
    "POST",
    `/admin/plan-versions/${draftVersion.versionId}/publish`,
    {},
  );
  assert.equal(publishNoCode.statusCode, 400, publishNoCode.body);
  assert.match(String((publishNoCode.json() as { error: string }).error), /requires a Paystack plan code/);

  const wrongPaystackCurrency = await adminRequest(
    "PUT",
    `/admin/plan-versions/${draftVersion.versionId}/provider-prices`,
    {
      provider: "paystack",
      currency: "USD",
      externalPriceId: "PLN_WRONG_CURRENCY",
      active: true,
    },
  );
  assert.equal(wrongPaystackCurrency.statusCode, 400, wrongPaystackCurrency.body);
  const blankExternal = await adminRequest(
    "PUT",
    `/admin/plan-versions/${draftVersion.versionId}/provider-prices`,
    { provider: "stripe", currency: "USD", externalPriceId: "", active: true },
  );
  assert.equal(blankExternal.statusCode, 400, blankExternal.body);

  const paystackCode = `PLN_FOCUS_${randomUUID().slice(0, 8).toUpperCase()}`;
  const updateDraft = await adminRequest("PUT", `/admin/plan-versions/${draftVersion.versionId}`, {
    paystackPlanCode: paystackCode,
  });
  assert.equal(updateDraft.statusCode, 200, updateDraft.body);
  const stripeMapping = await adminRequest(
    "PUT",
    `/admin/plan-versions/${draftVersion.versionId}/provider-prices`,
    {
      provider: "stripe",
      currency: "USD",
      externalPriceId: "price_focus_usd",
      active: true,
    },
  );
  assert.equal(stripeMapping.statusCode, 200, stripeMapping.body);
  const publish = await adminRequest(
    "POST",
    `/admin/plan-versions/${draftVersion.versionId}/publish`,
    {},
  );
  assert.equal(publish.statusCode, 200, publish.body);
  const published = publish.json() as { status: string; providerPrices: Array<{ provider: string }> };
  assert.equal(published.status, "active");
  assert.ok(published.providerPrices.some((price) => price.provider === "paystack"));
  assert.ok(published.providerPrices.some((price) => price.provider === "stripe"));

  // A captured subscriber stays on version 1 when version 2 is published.
  const pinnedOrg = await ensureOrg({
    tenantId: `pin_${randomUUID()}`,
    name: "Pinned Org",
    email: `pin-${randomUUID()}@kasitek.test`,
  });
  const pinnedCheckout = await createCheckout(pinnedOrg, validPlan.key);
  assert.equal(pinnedCheckout.statusCode, 200, pinnedCheckout.body);
  const pinnedRef = (pinnedCheckout.json() as { reference: string }).reference;
  const pinnedVerify = await verifyCheckout(pinnedOrg, pinnedRef);
  assert.equal(pinnedVerify.statusCode, 200, pinnedVerify.body);
  const pinnedSubId = (pinnedVerify.json() as { subscriptionId: string }).subscriptionId;
  const firstSub = await pool.query<{
    plan_version_id: string;
    provider_subscription_id: string;
  }>(`SELECT plan_version_id, provider_subscription_id FROM billing.subscriptions WHERE id=$1`, [
    pinnedSubId,
  ]);
  assert.equal(firstSub.rows[0]?.plan_version_id, draftVersion.versionId);

  const secondCode = `PLN_FOCUS2_${randomUUID().slice(0, 8).toUpperCase()}`;
  const v2Draft = await adminRequest("POST", `/admin/plans/${validPlan.key}/versions`, {
    amountMinor: "2000",
    paystackPlanCode: secondCode,
  });
  assert.equal(v2Draft.statusCode, 200, v2Draft.body);
  const v2Id = (v2Draft.json() as { versionId: string }).versionId;
  const v2Publish = await adminRequest("POST", `/admin/plan-versions/${v2Id}/publish`, {});
  assert.equal(v2Publish.statusCode, 200, v2Publish.body);
  const firstVersion = await pool.query<{ status: string }>(
    `SELECT status FROM billing.plan_versions WHERE id=$1`,
    [draftVersion.versionId],
  );
  assert.equal(firstVersion.rows[0]?.status, "retired");
  const pinnedSubAfter = await pool.query<{ plan_version_id: string }>(
    `SELECT plan_version_id FROM billing.subscriptions WHERE id=$1`,
    [pinnedSubId],
  );
  assert.equal(pinnedSubAfter.rows[0]?.plan_version_id, draftVersion.versionId);
  const pinnedSnapshot = await productRequest(
    pinnedOrg.product,
    "GET",
    `/internal/entitlements?product=${pinnedOrg.product}&tenantId=${encodeURIComponent(pinnedOrg.tenantId)}`,
  );
  assert.equal(pinnedSnapshot.statusCode, 200, pinnedSnapshot.body);
  const snapshotPlan = parseBillingSnapshotToken(
    (pinnedSnapshot.json() as { token: string }).token,
    SNAPSHOT_SECRET,
  );
  assert.equal(snapshotPlan.plan?.key, validPlan.key);
  assert.equal(snapshotPlan.plan?.version, 1);

  // Renewal uses the pinned version price and allowance.
  await pool.query(
    `UPDATE billing.subscriptions
        SET current_period_start='2026-11-30T00:00:00.000Z',
            current_period_end='2026-12-31T00:00:00.000Z'
      WHERE id=$1`,
    [pinnedSubId],
  );
  const renewal = await sendWebhook({
    event: "charge.success",
    data: {
      id: fakeTransactionId(`renew-${pinnedRef}`),
      status: "success",
      reference: `renew-${pinnedRef}`,
      amount: 1500,
      currency: "ZAR",
      subscription_code: firstSub.rows[0]?.provider_subscription_id,
      invoice_code: `INV_PIN_${randomUUID().slice(0, 8)}`,
      customer: { customer_code: "CUS_TEST", id: 987654 },
    },
  });
  assert.equal(renewal.statusCode, 200, renewal.body);
  const invoices = await pool.query<{ total_minor: string }>(
    `SELECT total_minor::text FROM billing.invoices WHERE subscription_id=$1 ORDER BY issued_at`,
    [pinnedSubId],
  );
  assert.deepEqual(
    invoices.rows.map((row) => row.total_minor),
    ["1500", "1500"],
  );

  // A matching Paystack code is rejected for a different price even through
  // the provider-prices mapping table.
  const conflictKey = `kasitek-conflict-${randomUUID().slice(0, 8)}`;
  const conflictDraft = await adminRequest("POST", "/admin/plans", {
    ...validPlan,
    key: conflictKey,
    amountMinor: "9999",
    paystackPlanCode: `PLN_CONFLICT_${randomUUID().slice(0, 8).toUpperCase()}`,
  });
  assert.equal(conflictDraft.statusCode, 200, conflictDraft.body);
  const conflictVersionId = (conflictDraft.json() as { versionId: string }).versionId;
  const mappedConflict = await adminRequest(
    "PUT",
    `/admin/plan-versions/${conflictVersionId}/provider-prices`,
    { provider: "paystack", currency: "ZAR", externalPriceId: paystackCode, active: true },
  );
  assert.equal(mappedConflict.statusCode, 200, mappedConflict.body);
  const conflictPublish = await adminRequest(
    "POST",
    `/admin/plan-versions/${conflictVersionId}/publish`,
    {},
  );
  assert.equal(conflictPublish.statusCode, 409, conflictPublish.body);
  assert.match(
    String((conflictPublish.json() as { error: string }).error),
    /different price, currency, or interval/,
  );

  // Schedule a draft for the future, then activate it through the worker helper.
  const scheduledKey = `kasitek-scheduled-${randomUUID().slice(0, 8)}`;
  const scheduledDraft = await adminRequest("POST", "/admin/plans", {
    ...validPlan,
    key: scheduledKey,
    amountMinor: "2500",
    paystackPlanCode: `PLN_SCHED_${randomUUID().slice(0, 8).toUpperCase()}`,
  });
  assert.equal(scheduledDraft.statusCode, 200, scheduledDraft.body);
  const scheduledVersionId = (scheduledDraft.json() as { versionId: string }).versionId;
  const pastSchedule = await adminRequest(
    "POST",
    `/admin/plan-versions/${scheduledVersionId}/schedule`,
    { effectiveFrom: new Date(Date.now() - 1000).toISOString() },
  );
  assert.equal(pastSchedule.statusCode, 400, pastSchedule.body);
  const scheduled = await adminRequest(
    "POST",
    `/admin/plan-versions/${scheduledVersionId}/schedule`,
    { effectiveFrom: new Date(Date.now() + 400).toISOString() },
  );
  assert.equal(scheduled.statusCode, 200, scheduled.body);
  assert.equal((scheduled.json() as { status: string }).status, "scheduled");
  assert.equal((await createCheckout(draftOrg, scheduledKey)).statusCode, 404);
  await new Promise((resolve) => setTimeout(resolve, 450));
  assert.ok((await activateDueScheduledPlanVersions(pool, 10)) >= 1);
  const scheduledActive = await productRequest("growth", "GET", `/internal/plans/${scheduledKey}`);
  assert.equal(scheduledActive.statusCode, 200, scheduledActive.body);
  assert.equal((scheduledActive.json() as { status: string }).status, "active");

  // Retiring prevents new purchases and stays idempotent.
  const retire = await adminRequest(
    "POST",
    `/admin/plan-versions/${scheduledVersionId}/retire`,
    {},
  );
  assert.equal(retire.statusCode, 200, retire.body);
  const retireAgain = await adminRequest(
    "POST",
    `/admin/plan-versions/${scheduledVersionId}/retire`,
    {},
  );
  assert.equal(retireAgain.statusCode, 200, retireAgain.body);
  assert.equal((await productRequest("growth", "GET", `/internal/plans/${scheduledKey}`)).statusCode, 404);
  assert.equal((await createCheckout(draftOrg, scheduledKey)).statusCode, 404);

  // An active zero-priced unlisted plan is hidden and cannot be checked out.
  const hiddenKey = `kasitek-hidden-${randomUUID().slice(0, 8)}`;
  const hidden = await adminRequest("POST", "/admin/plans", {
    ...validPlan,
    key: hiddenKey,
    amountMinor: "0",
    creditsPerPeriod: "0",
  });
  assert.equal(hidden.statusCode, 200, hidden.body);
  const hiddenVersionId = (hidden.json() as { versionId: string }).versionId;
  assert.equal(
    (await adminRequest("POST", `/admin/plan-versions/${hiddenVersionId}/publish`, {})).statusCode,
    200,
  );
  const publicPlans = await productRequest("growth", "GET", "/internal/plans?currency=ZAR");
  assert.equal(publicPlans.statusCode, 200, publicPlans.body);
  assert.ok(
    !(publicPlans.json() as { plans: Array<{ key: string }> }).plans.some(
      (plan) => plan.key === hiddenKey,
    ),
  );
  assert.equal((await createCheckout(draftOrg, hiddenKey)).statusCode, 400);

  // Credit pack validation and retire lifecycle.
  const invalidPacks: Array<[Record<string, unknown>, RegExp]> = [
    [{ key: `pack-cur-${randomUUID().slice(0, 4)}`, name: "Bad", currency: "ZZ", amountMinor: "100", creditsMicroUsd: "1000000" }, /currency is invalid/],
    [{ key: `pack-amt-${randomUUID().slice(0, 4)}`, name: "Bad", amountMinor: "0", creditsMicroUsd: "1000000" }, /out of range/],
    [{ key: `pack-cred-${randomUUID().slice(0, 4)}`, name: "Bad", amountMinor: "100", creditsMicroUsd: "0" }, /out of range/],
    [{ key: `pack-tax-${randomUUID().slice(0, 4)}`, name: "Bad", amountMinor: "100", creditsMicroUsd: "1000000", taxRateBps: 10001 }, /Tax rate is invalid/],
    [{ key: `pack-exp-${randomUUID().slice(0, 4)}`, name: "Bad", amountMinor: "100", creditsMicroUsd: "1000000", expiresInDays: 0 }, /Expires in days is invalid/],
  ];
  for (const [body, pattern] of invalidPacks) {
    const res = await adminRequest("POST", "/admin/credit-packs", body);
    assert.equal(res.statusCode, 400, res.body);
    assert.match(String((res.json() as { error: string }).error), pattern);
  }
  const packKey = `focus-pack-${randomUUID().slice(0, 8)}`;
  const packCreate = await adminRequest("POST", "/admin/credit-packs", {
    key: packKey,
    name: "Focus Pack",
    amountMinor: "12900",
    creditsMicroUsd: "5000000",
  });
  assert.equal(packCreate.statusCode, 200, packCreate.body);
  const packInvalidUpdate = await adminRequest("PUT", `/admin/credit-packs/${packKey}`, {
    amountMinor: "0",
  });
  assert.equal(packInvalidUpdate.statusCode, 400, packInvalidUpdate.body);
  const packOrg = await ensureOrg({
    name: "Pack Org",
    email: `pack-focus-${randomUUID()}@kasitek.test`,
  });
  await assignPaidPlan(packOrg);
  assert.equal((await createPackCheckout(packOrg, packKey)).statusCode, 200);
  const packRetire = await adminRequest("DELETE", `/admin/credit-packs/${packKey}`);
  assert.equal(packRetire.statusCode, 200, packRetire.body);
  assert.equal((await createPackCheckout(packOrg, packKey)).statusCode, 404);
  const publicPacks = await productRequest("growth", "GET", "/internal/credit-packs?currency=ZAR");
  assert.equal(publicPacks.statusCode, 200, publicPacks.body);
  assert.ok(
    !(publicPacks.json() as { packs: Array<{ key: string }> }).packs.some(
      (pack) => pack.key === packKey,
    ),
  );

  // Operator changes are recorded in the billing audit log.
  const audit = await adminRequest("GET", "/admin/audit", undefined, "viewer");
  assert.equal(audit.statusCode, 200, audit.body);
  const rows = (audit.json() as {
    audit: Array<{ actor_id: string; action: string; resource_id: string }>;
  }).audit;
  const actions = new Set(rows.filter((row) => row.actor_id === "admin-focus").map((row) => row.action));
  for (const action of [
    "plan.draft.create",
    "plan.version.create",
    "plan.version.update",
    "plan_version.provider_price.upsert",
    "plan.version.publish",
    "plan.version.schedule",
    "plan.version.retire",
    "credit_pack.create",
    "credit_pack.deactivate",
  ]) {
    assert.ok(actions.has(action), `Expected audit action ${action}`);
  }
});

test("published tiers and packs validate genuine checkout mapping and reject mismatches, declines, and forgeries", { skip }, async () => {
  assert.equal(config.paystack?.mode, "test");
  const tiers = [
    { planKey: "kasitek-starter", code: "PLN_KASITEK_STARTER", amount: 49900, credits: "10000000" },
    { planKey: "kasitek-pro", code: "PLN_KASITEK_PRO", amount: 129900, credits: "25000000" },
    { planKey: "kasitek-scale", code: "PLN_KASITEK_SCALE", amount: 399900, credits: "75000000" },
  ];
  const packs = [
    { packKey: "kasitek-credits-10usd", amount: 24900, credits: "10000000" },
    { packKey: "kasitek-credits-25usd", amount: 59900, credits: "25000000" },
    { packKey: "kasitek-credits-50usd", amount: 114900, credits: "50000000" },
    { packKey: "kasitek-credits-100usd", amount: 219900, credits: "100000000" },
  ];

  for (const tier of tiers) {
    const org = await ensureOrg({
      name: `Tier ${tier.planKey}`,
      email: `tier-${tier.planKey}-${randomUUID()}@kasitek.test`,
    });
    const publicPlan = await productRequest("growth", "GET", `/internal/plans/${tier.planKey}?currency=ZAR`);
    assert.equal(publicPlan.statusCode, 200, publicPlan.body);
    const planBody = publicPlan.json() as {
      amountMinor: string;
      grossAmountMinor: string;
      currency: string;
      providerPrices: Array<{ provider: string; active: boolean; externalPriceId: string }>;
      checkoutReady: boolean;
    };
    assert.equal(planBody.amountMinor, String(tier.amount));
    assert.equal(planBody.grossAmountMinor, String(tier.amount));
    assert.equal(planBody.currency, "ZAR");
    assert.equal(planBody.checkoutReady, true);
    assert.ok(
      planBody.providerPrices.some(
        (price) =>
          price.provider === "paystack" &&
          price.active &&
          price.externalPriceId === tier.code,
      ),
    );

    const key = `tier-${tier.planKey}-${randomUUID()}`;
    const checkout = await createCheckout(org, tier.planKey, key);
    assert.equal(checkout.statusCode, 200, checkout.body);
    const ref = (checkout.json() as { reference: string }).reference;
    const tx = paystack.transactions.get(ref)!;
    assert.equal(tx.amount, tier.amount);
    assert.equal(tx.currency, "ZAR");
    assert.equal(tx.plan, tier.code);
    assert.equal(tx.email.includes("kasitek.test"), true);
    assert.equal(tx.callbackUrl, "https://app.kasitek.test/billing");
    assert.equal(tx.metadata?.planKey, tier.planKey);
    assert.ok(paystack.initialized.some((entry) => entry.reference === ref && entry.plan === tier.code));

    // Duplicate submission reuses the checkout without initializing another provider transaction.
    const beforeReuse = paystack.initialized.length;
    const duplicate = await createCheckout(org, tier.planKey, key);
    assert.equal(duplicate.statusCode, 200, duplicate.body);
    assert.equal((duplicate.json() as { reused: boolean }).reused, true);
    assert.equal((duplicate.json() as { reference: string }).reference, ref);
    assert.equal(paystack.initialized.length, beforeReuse);

    const verify = await verifyCheckout(org, ref);
    assert.equal(verify.statusCode, 200, verify.body);
    const verified = verify.json() as {
      status: string;
      invoiceId: string;
      subscriptionId: string;
      kind: string;
    };
    assert.equal(verified.status, "completed");
    assert.equal(verified.kind, "subscription");
    const invoice = await pool.query<{
      status: string;
      total_minor: string;
      currency: string;
      tax_rate_bps: number;
    }>(`SELECT status, total_minor::text, currency, tax_rate_bps FROM billing.invoices WHERE id=$1`, [
      verified.invoiceId,
    ]);
    assert.equal(invoice.rows[0]?.status, "paid");
    assert.equal(invoice.rows[0]?.total_minor, String(tier.amount));
    assert.equal(invoice.rows[0]?.currency, "ZAR");
    assert.equal(invoice.rows[0]?.tax_rate_bps, 0);
    const planGrant = await pool.query<{ amount: string }>(
      `SELECT g.amount::text
         FROM billing.credit_grants g
         JOIN billing.credit_accounts c ON c.id=g.account_id
        WHERE c.billing_account_id=$1 AND g.source='PLAN' AND g.metadata->>'planKey'=$2`,
      [org.accountId, tier.planKey],
    );
    assert.equal(planGrant.rows[0]?.amount, tier.credits);

    // Replaying the callback and a matching webhook does not add another effect.
    const verifyReplay = await verifyCheckout(org, ref);
    assert.equal(verifyReplay.statusCode, 200, verifyReplay.body);
    assert.equal((verifyReplay.json() as { invoiceId: string }).invoiceId, verified.invoiceId);
    const webhook = await sendWebhook({
      event: "charge.success",
      data: {
        id: fakeTransactionId(`dup-${ref}`),
        status: "success",
        reference: ref,
        amount: tier.amount,
        currency: "ZAR",
        subscription_code: tx.subscription,
        invoice_code: `INV_DUP_${randomUUID().slice(0, 8)}`,
        customer: { customer_code: "CUS_TEST", id: 987654 },
      },
    });
    assert.equal(webhook.statusCode, 200, webhook.body);
    const webhookReplay = await sendWebhook({
      event: "charge.success",
      data: {
        id: fakeTransactionId(`dup-${ref}`),
        status: "success",
        reference: ref,
        amount: tier.amount,
        currency: "ZAR",
        subscription_code: tx.subscription,
        invoice_code: `INV_DUP_${randomUUID().slice(0, 8)}`,
        customer: { customer_code: "CUS_TEST", id: 987654 },
      },
    });
    assert.equal(webhookReplay.statusCode, 200, webhookReplay.body);
    assert.equal((webhookReplay.json() as { duplicate: boolean }).duplicate, true);
    const invoiceCount = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM billing.invoices WHERE billing_account_id=$1`,
      [org.accountId],
    );
    assert.equal(invoiceCount.rows[0]?.count, "1");

    // Amount mismatch is rejected and quarantined.
    const amountRef = (await createCheckout(org, tier.planKey)).json() as unknown as { reference: string };
    paystack.transactions.get(amountRef.reference)!.amount = tier.amount + 1;
    const amountFail = await verifyCheckout(org, amountRef.reference);
    assert.equal(amountFail.statusCode, 409, amountFail.body);
    const amountIssue = await pool.query<{ issue_type: string }>(
      `SELECT issue_type FROM billing.reconciliation_issues
        WHERE resource_type='checkout' AND resource_id=$1 AND status='open'`,
      [amountRef.reference],
    );
    assert.equal(amountIssue.rows[0]?.issue_type, "amount_mismatch");

    // Currency mismatch is rejected and quarantined.
    const currencyRef = (await createCheckout(org, tier.planKey)).json() as unknown as { reference: string };
    paystack.transactions.get(currencyRef.reference)!.currency = "USD";
    const currencyFail = await verifyCheckout(org, currencyRef.reference);
    assert.equal(currencyFail.statusCode, 409, currencyFail.body);
    const currencyIssue = await pool.query<{ issue_type: string }>(
      `SELECT issue_type FROM billing.reconciliation_issues
        WHERE resource_type='checkout' AND resource_id=$1 AND status='open'`,
      [currencyRef.reference],
    );
    assert.equal(currencyIssue.rows[0]?.issue_type, "amount_mismatch");

    // A provider response for a different reference is rejected and quarantined.
    const referenceRef = (await createCheckout(org, tier.planKey)).json() as unknown as { reference: string };
    paystack.transactions.get(referenceRef.reference)!.referenceOverride = "ks_forged_reference";
    const referenceFail = await verifyCheckout(org, referenceRef.reference);
    assert.equal(referenceFail.statusCode, 409, referenceFail.body);
    const referenceIssue = await pool.query<{ issue_type: string }>(
      `SELECT issue_type FROM billing.reconciliation_issues
        WHERE resource_type='checkout' AND resource_id=$1 AND status='open'`,
      [referenceRef.reference],
    );
    assert.equal(referenceIssue.rows[0]?.issue_type, "reference_mismatch");

    // Forged redirect from another payer cannot verify this account's checkout.
    const otherOrg = await ensureOrg({
      name: "Other Payer",
      email: `other-payer-${randomUUID()}@kasitek.test`,
    });
    const forgeRef = (await createCheckout(org, tier.planKey)).json() as unknown as { reference: string };
    const forged = await verifyCheckout(otherOrg, forgeRef.reference);
    assert.equal(forged.statusCode, 404, forged.body);
    const stillPending = await pool.query<{ status: string }>(
      `SELECT status FROM billing.checkouts WHERE reference=$1`,
      [forgeRef.reference],
    );
    assert.equal(stillPending.rows[0]?.status, "pending");

    // Decline/abandon stays unpaid; a later authentic success reconciles once.
    const declinedOrg = await ensureOrg({
      name: "Declined Tier Org",
      email: `declined-${randomUUID()}@kasitek.test`,
    });
    const declinedRef = (await createCheckout(declinedOrg, tier.planKey)).json() as unknown as {
      reference: string;
    };
    paystack.transactions.get(declinedRef.reference)!.status = "abandoned";
    const declined = await verifyCheckout(declinedOrg, declinedRef.reference);
    assert.equal(declined.statusCode, 200, declined.body);
    assert.equal((declined.json() as { status: string }).status, "pending");
    const noInvoice = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM billing.invoices WHERE billing_account_id=$1`,
      [declinedOrg.accountId],
    );
    assert.equal(noInvoice.rows[0]?.count, "0");
    paystack.transactions.get(declinedRef.reference)!.status = "success";
    const recovered = await verifyCheckout(declinedOrg, declinedRef.reference);
    assert.equal(recovered.statusCode, 200, recovered.body);
    assert.equal((recovered.json() as { status: string }).status, "completed");
    const recoveredReplay = await verifyCheckout(declinedOrg, declinedRef.reference);
    assert.equal((recoveredReplay.json() as { invoiceId: string }).invoiceId,
      (recovered.json() as { invoiceId: string }).invoiceId);
    const recoveredInvoices = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM billing.invoices WHERE billing_account_id=$1`,
      [declinedOrg.accountId],
    );
    assert.equal(recoveredInvoices.rows[0]?.count, "1");

    // A different provider customer is surfaced as a reconciliation issue.
    const payerOrg = await ensureOrg({
      name: "Payer Mismatch Org",
      email: `payer-mismatch-${randomUUID()}@kasitek.test`,
    });
    const firstPayerRef = (await createCheckout(payerOrg, tier.planKey)).json() as unknown as {
      reference: string;
    };
    assert.equal((await verifyCheckout(payerOrg, firstPayerRef.reference)).statusCode, 200);
    const secondPayerRef = (await createCheckout(payerOrg, tier.planKey)).json() as unknown as {
      reference: string;
    };
    paystack.transactions.get(secondPayerRef.reference)!.customer = "CUS_DIFFERENT";
    const mismatchVerify = await verifyCheckout(payerOrg, secondPayerRef.reference);
    assert.equal(mismatchVerify.statusCode, 200, mismatchVerify.body);
    const payerIssue = await pool.query<{ issue_type: string }>(
      `SELECT issue_type FROM billing.reconciliation_issues
        WHERE billing_account_id=$1 AND issue_type='provider_customer_mismatch' AND status='open'`,
      [payerOrg.accountId],
    );
    assert.equal(payerIssue.rows[0]?.issue_type, "provider_customer_mismatch");
  }

  for (const pack of packs) {
    const org = await ensureOrg({
      name: `Pack ${pack.packKey}`,
      email: `pack-${pack.packKey}-${randomUUID()}@kasitek.test`,
    });
    await assignPaidPlan(org);
    const publicPacks = await productRequest("growth", "GET", "/internal/credit-packs?currency=ZAR");
    assert.equal(publicPacks.statusCode, 200, publicPacks.body);
    const listed = (publicPacks.json() as {
      packs: Array<{ key: string; amountMinor: string; grossAmountMinor: string; currency: string; creditsMicroUsd: string }>;
    }).packs.find((item) => item.key === pack.packKey);
    assert.ok(listed);
    assert.equal(listed.amountMinor, String(pack.amount));
    assert.equal(listed.grossAmountMinor, String(pack.amount));
    assert.equal(listed.currency, "ZAR");
    assert.equal(listed.creditsMicroUsd, pack.credits);

    const checkout = await createPackCheckout(org, pack.packKey);
    assert.equal(checkout.statusCode, 200, checkout.body);
    const ref = (checkout.json() as { reference: string }).reference;
    const tx = paystack.transactions.get(ref)!;
    assert.equal(tx.amount, pack.amount);
    assert.equal(tx.currency, "ZAR");
    assert.equal(tx.plan, undefined);
    assert.equal(tx.metadata?.kind, "credit_pack");
    assert.equal(tx.metadata?.packKey, pack.packKey);
    const verify = await verifyCheckout(org, ref);
    assert.equal(verify.statusCode, 200, verify.body);
    const verified = verify.json() as {
      status: string;
      invoiceId: string;
      creditsGrantedMicroUsd: string;
      kind: string;
    };
    assert.equal(verified.status, "completed");
    assert.equal(verified.kind, "credit_pack");
    assert.equal(verified.creditsGrantedMicroUsd, pack.credits);
    const grant = await pool.query<{ amount: string; remaining: string }>(
      `SELECT g.amount::text, g.remaining::text
         FROM billing.credit_grants g
         JOIN billing.credit_accounts c ON c.id=g.account_id
        WHERE c.billing_account_id=$1 AND g.source='PURCHASE' AND g.reference=$2`,
      [org.accountId, ref],
    );
    assert.equal(grant.rows[0]?.amount, pack.credits);
    assert.equal(grant.rows[0]?.remaining, pack.credits);
    const verifyReplay = await verifyCheckout(org, ref);
    assert.equal(verifyReplay.statusCode, 200, verifyReplay.body);
    const purchaseGrants = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM billing.credit_grants g
         JOIN billing.credit_accounts c ON c.id=g.account_id
        WHERE c.billing_account_id=$1 AND g.source='PURCHASE'`,
      [org.accountId],
    );
    assert.equal(purchaseGrants.rows[0]?.count, "1");

    const mismatchRef = (await createPackCheckout(org, pack.packKey)).json() as unknown as {
      reference: string;
    };
    paystack.transactions.get(mismatchRef.reference)!.amount = pack.amount + 1;
    const mismatch = await verifyCheckout(org, mismatchRef.reference);
    assert.equal(mismatch.statusCode, 409, mismatch.body);
    const mismatchIssue = await pool.query<{ issue_type: string }>(
      `SELECT issue_type FROM billing.reconciliation_issues
        WHERE resource_type='checkout' AND resource_id=$1 AND status='open'`,
      [mismatchRef.reference],
    );
    assert.equal(mismatchIssue.rows[0]?.issue_type, "amount_mismatch");

    const declineOrg = await ensureOrg({
      name: "Declined Pack Org",
      email: `declined-pack-${randomUUID()}@kasitek.test`,
    });
    await assignPaidPlan(declineOrg);
    const declineRef = (await createPackCheckout(declineOrg, pack.packKey)).json() as unknown as {
      reference: string;
    };
    paystack.transactions.get(declineRef.reference)!.status = "failed";
    const declined = await verifyCheckout(declineOrg, declineRef.reference);
    assert.equal(declined.statusCode, 200, declined.body);
    assert.equal((declined.json() as { status: string }).status, "pending");
    const noGrant = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM billing.credit_grants g
         JOIN billing.credit_accounts c ON c.id=g.account_id
        WHERE c.billing_account_id=$1 AND g.source='PURCHASE'`,
      [declineOrg.accountId],
    );
    assert.equal(noGrant.rows[0]?.count, "0");
  }

  // Return URL origin is validated before creating a provider checkout.
  const returnOrg = await ensureOrg({
    name: "Return Url Org",
    email: `return-${randomUUID()}@kasitek.test`,
  });
  const forgedReturn = await productRequest(returnOrg.product, "POST", "/internal/checkout", {
    tenantId: returnOrg.tenantId,
    planKey: "kasitek-starter",
    email: "ignored@kasitek.test",
    idempotencyKey: `return-${randomUUID()}`,
    returnUrl: "https://attacker.test/billing",
  });
  assert.equal(forgedReturn.statusCode, 400, forgedReturn.body);
  assert.match(String((forgedReturn.json() as { error: string }).error), /origin is not allowed/);
});

test("credit-pack admission enforces current catalog entitlement, paid grace, and fulfills paid checkouts after later plan changes", { skip }, async () => {
  // The published commercial catalog keeps Free disabled and all paid plans enabled.
  const catalogRes = await adminRequest("GET", "/admin/catalog", undefined, "viewer");
  assert.equal(catalogRes.statusCode, 200, catalogRes.body);
  const catalog = catalogRes.json() as {
    capabilities: Array<{
      key: string;
      kind: string;
      active: boolean;
      implementationStatus: string;
    }>;
    versions: Array<{
      planKey: string;
      entitlements: Array<{ key: string; value: unknown }>;
    }>;
  };
  const capability = catalog.capabilities.find(
    (item) => item.key === "platform.feature.credit_topups",
  );
  assert.ok(capability);
  assert.equal(capability.active, true);
  assert.equal(capability.kind, "feature");
  assert.equal(capability.implementationStatus, "implemented");
  for (const planKey of ["kasitek-free", "kasitek-starter", "kasitek-pro", "kasitek-scale"]) {
    const version = catalog.versions.find((item) => item.planKey === planKey);
    assert.ok(version, `Expected catalog version for ${planKey}`);
    const entitlement = version.entitlements.find(
      (item) => item.key === "platform.feature.credit_topups",
    );
    assert.equal(
      entitlement?.value,
      planKey !== "kasitek-free",
      `${planKey} credit_topups catalog target`,
    );
  }

  // Free is explicitly denied before any checkout row or provider I/O.
  const freeOrg = await ensureOrg({
    name: "Free Pack Denied Org",
    email: `pack-free-denied-${randomUUID()}@kasitek.test`,
  });
  const initializedBeforeFree = paystack.initialized.length;
  const deniedFree = await createPackCheckout(freeOrg, "kasitek-credits-10usd");
  assert.equal(deniedFree.statusCode, 403, deniedFree.body);
  assert.match(
    String((deniedFree.json() as { error: string }).error),
    /credit top-ups are not included/i,
  );
  assert.equal(paystack.initialized.length, initializedBeforeFree);
  const freeCheckoutRows = await pool.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM billing.checkouts
      WHERE billing_account_id=$1`,
    [freeOrg.accountId],
  );
  assert.equal(freeCheckoutRows.rows[0]?.count, "0");

  // Missing, zero and null catalog values also deny rather than defaulting open.
  for (const variant of [
    { label: "missing", entitlements: [] as Array<{ key: string; value: unknown }> },
    {
      label: "zero",
      entitlements: [{ key: "platform.feature.credit_topups", value: 0 }],
    },
    {
      label: "null",
      entitlements: [{ key: "platform.feature.credit_topups", value: null }],
    },
  ]) {
    const planKey = `kasitek-topup-${variant.label}-${randomUUID().slice(0, 8)}`;
    const draft = await adminRequest("POST", "/admin/plans", {
      product: "kasitek",
      key: planKey,
      name: `Topup ${variant.label}`,
      amountMinor: "1000",
      currency: "ZAR",
      taxInclusive: false,
      taxRateBps: 0,
      creditsPerPeriod: "0",
      paystackPlanCode: `PLN_TOPUP_${variant.label.toUpperCase()}_${randomUUID().slice(0, 8).toUpperCase()}`,
      entitlements: variant.entitlements,
    });
    assert.equal(draft.statusCode, 200, draft.body);
    const versionId = (draft.json() as { versionId: string }).versionId;
    const published = await adminRequest(
      "POST",
      `/admin/plan-versions/${versionId}/publish`,
      {},
    );
    assert.equal(published.statusCode, 200, published.body);
    const org = await ensureOrg({
      name: `Topup ${variant.label} Org`,
      email: `topup-${variant.label}-${randomUUID()}@kasitek.test`,
    });
    const assigned = await adminRequest(
      "POST",
      `/admin/accounts/${org.accountId}/subscriptions/assign`,
      {
        planKey,
        status: "active",
        reason: `Top-up ${variant.label} denial fixture`,
      },
    );
    assert.equal(assigned.statusCode, 200, assigned.body);
    const initializedBefore = paystack.initialized.length;
    const denied = await createPackCheckout(org, "kasitek-credits-10usd");
    assert.equal(denied.statusCode, 403, denied.body);
    assert.equal(paystack.initialized.length, initializedBefore);
  }

  // A valid paid plan allows a new checkout; an initialized payment still
  // replays and fulfills once after a later downgrade to Free.
  const paidOrg = await ensureOrg({
    name: "Paid Pack Org",
    email: `pack-paid-${randomUUID()}@kasitek.test`,
  });
  await assignPaidPlan(paidOrg);
  const paidSnapshotRes = await productRequest(
    "growth",
    "GET",
    `/internal/entitlements?product=growth&tenantId=${encodeURIComponent(paidOrg.tenantId)}`,
  );
  assert.equal(paidSnapshotRes.statusCode, 200, paidSnapshotRes.body);
  const paidSnapshot = parseBillingSnapshotToken(
    (paidSnapshotRes.json() as { token: string }).token,
    SNAPSHOT_SECRET,
  );
  assert.equal(paidSnapshot.access, "active");
  assert.equal(paidSnapshot.features["platform.feature.credit_topups"], true);

  const paidKey = `pack-paid-${randomUUID()}`;
  const initializedBeforePaid = paystack.initialized.length;
  const paidCheckout = await createPackCheckout(
    paidOrg,
    "kasitek-credits-10usd",
    paidKey,
  );
  assert.equal(paidCheckout.statusCode, 200, paidCheckout.body);
  const paidCheckoutBody = paidCheckout.json() as {
    reference: string;
    reused: boolean;
  };
  assert.equal(paidCheckoutBody.reused, false);
  assert.equal(paystack.initialized.length, initializedBeforePaid + 1);
  const paidRef = paidCheckoutBody.reference;

  const downgraded = await adminRequest(
    "POST",
    `/admin/accounts/${paidOrg.accountId}/subscriptions/assign`,
    {
      planKey: "kasitek-free",
      status: "active",
      reason: "Downgrade after pack checkout initialized",
    },
  );
  assert.equal(downgraded.statusCode, 200, downgraded.body);
  const initializedAfterDowngrade = paystack.initialized.length;
  const replayed = await createPackCheckout(
    paidOrg,
    "kasitek-credits-10usd",
    paidKey,
  );
  assert.equal(replayed.statusCode, 200, replayed.body);
  assert.equal((replayed.json() as { reference: string }).reference, paidRef);
  assert.equal((replayed.json() as { reused: boolean }).reused, true);
  assert.equal(paystack.initialized.length, initializedAfterDowngrade);
  const deniedAfterDowngrade = await createPackCheckout(
    paidOrg,
    "kasitek-credits-10usd",
    `pack-free-after-${randomUUID()}`,
  );
  assert.equal(deniedAfterDowngrade.statusCode, 403, deniedAfterDowngrade.body);
  assert.equal(paystack.initialized.length, initializedAfterDowngrade);

  const [verifyA, verifyB, chargeWebhook] = await Promise.all([
    verifyCheckout(paidOrg, paidRef),
    verifyCheckout(paidOrg, paidRef),
    sendWebhook({
      event: "charge.success",
      data: {
        id: fakeTransactionId(`pack-race-${paidRef}`),
        status: "success",
        reference: paidRef,
        amount: 24900,
        currency: "ZAR",
        customer: { customer_code: "CUS_TEST", id: 987654 },
      },
    }),
  ]);
  for (const response of [verifyA, verifyB, chargeWebhook])
    assert.equal(response.statusCode, 200, response.body);
  assert.equal((verifyA.json() as { status: string }).status, "completed");
  assert.equal((verifyB.json() as { status: string }).status, "completed");
  const paidPurchaseGrants = await pool.query<{ count: string }>(
    `SELECT count(*)::text AS count
       FROM billing.credit_grants g
       JOIN billing.credit_accounts c ON c.id=g.account_id
      WHERE c.billing_account_id=$1 AND g.source='PURCHASE'`,
    [paidOrg.accountId],
  );
  assert.equal(paidPurchaseGrants.rows[0]?.count, "1");
  const paidInvoices = await pool.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM billing.invoices
      WHERE billing_account_id=$1`,
    [paidOrg.accountId],
  );
  assert.equal(paidInvoices.rows[0]?.count, "1");
  const paidCheckoutRows = await pool.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM billing.checkouts
      WHERE billing_account_id=$1`,
    [paidOrg.accountId],
  );
  assert.equal(paidCheckoutRows.rows[0]?.count, "1");

  // A declined checkout grants nothing; concurrent verify/webhook recovery
  // after authentic success still grants exactly once.
  const declinedRaceOrg = await ensureOrg({
    name: "Declined Race Pack Org",
    email: `pack-race-declined-${randomUUID()}@kasitek.test`,
  });
  await assignPaidPlan(declinedRaceOrg);
  const raceCheckout = await createPackCheckout(
    declinedRaceOrg,
    "kasitek-credits-10usd",
  );
  assert.equal(raceCheckout.statusCode, 200, raceCheckout.body);
  const raceRef = (raceCheckout.json() as { reference: string }).reference;
  paystack.transactions.get(raceRef)!.status = "failed";
  const declined = await verifyCheckout(declinedRaceOrg, raceRef);
  assert.equal(declined.statusCode, 200, declined.body);
  assert.equal((declined.json() as { status: string }).status, "pending");
  const beforeRecovery = await pool.query<{ count: string }>(
    `SELECT count(*)::text AS count
       FROM billing.credit_grants g
       JOIN billing.credit_accounts c ON c.id=g.account_id
      WHERE c.billing_account_id=$1 AND g.source='PURCHASE'`,
    [declinedRaceOrg.accountId],
  );
  assert.equal(beforeRecovery.rows[0]?.count, "0");
  paystack.transactions.get(raceRef)!.status = "success";
  const [raceVerifyA, raceVerifyB, raceWebhook] = await Promise.all([
    verifyCheckout(declinedRaceOrg, raceRef),
    verifyCheckout(declinedRaceOrg, raceRef),
    sendWebhook({
      event: "charge.success",
      data: {
        id: fakeTransactionId(`pack-recovered-${raceRef}`),
        status: "success",
        reference: raceRef,
        amount: 24900,
        currency: "ZAR",
        customer: { customer_code: "CUS_TEST", id: 987654 },
      },
    }),
  ]);
  for (const response of [raceVerifyA, raceVerifyB, raceWebhook])
    assert.equal(response.statusCode, 200, response.body);
  const raceGrants = await pool.query<{ count: string }>(
    `SELECT count(*)::text AS count
       FROM billing.credit_grants g
       JOIN billing.credit_accounts c ON c.id=g.account_id
      WHERE c.billing_account_id=$1 AND g.source='PURCHASE'`,
    [declinedRaceOrg.accountId],
  );
  assert.equal(raceGrants.rows[0]?.count, "1");
  const raceInvoices = await pool.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM billing.invoices
      WHERE billing_account_id=$1`,
    [declinedRaceOrg.accountId],
  );
  assert.equal(raceInvoices.rows[0]?.count, "1");

  // Paid grace is allowed when the catalog feature is true, even with a zero
  // wallet balance and a zero account spend cap (packs are not wallet admission).
  const graceOrg = await ensureOrg({
    name: "Grace Pack Org",
    email: `pack-grace-${randomUUID()}@kasitek.test`,
  });
  await assignPaidPlan(graceOrg, "kasitek-pro");
  const zeroBalance = await adminRequest(
    "POST",
    `/admin/accounts/${graceOrg.accountId}/credits/balance`,
    {
      product: "kasitek",
      targetBalance: "0",
      reason: "Grace fixture zero wallet",
      idempotencyKey: `grace-zero-${graceOrg.accountId}`,
    },
  );
  assert.equal(zeroBalance.statusCode, 200, zeroBalance.body);
  assert.equal((zeroBalance.json() as { balance: string }).balance, "0");
  const zeroCap = await productRequest("growth", "PUT", "/internal/spend-caps", {
    tenantId: graceOrg.tenantId,
    targetProduct: "growth",
    workspaceId: null,
    monthlyLimitMicroUsd: "0",
    active: true,
  });
  assert.equal(zeroCap.statusCode, 200, zeroCap.body);
  const graceSubscription = await pool.query<{ id: string }>(
    `SELECT id FROM billing.subscriptions
      WHERE billing_account_id=$1 AND product_key='kasitek' AND status='active'
      ORDER BY created_at DESC LIMIT 1`,
    [graceOrg.accountId],
  );
  const graceSubscriptionId = graceSubscription.rows[0]?.id;
  assert.ok(graceSubscriptionId);
  await pool.query(
    `UPDATE billing.subscriptions
        SET status='past_due', grace_ends_at=now() + interval '7 days', updated_at=now()
      WHERE id=$1`,
    [graceSubscriptionId],
  );
  const graceSnapshotRes = await productRequest(
    "growth",
    "GET",
    `/internal/entitlements?product=growth&tenantId=${encodeURIComponent(graceOrg.tenantId)}`,
  );
  assert.equal(graceSnapshotRes.statusCode, 200, graceSnapshotRes.body);
  const graceSnapshot = parseBillingSnapshotToken(
    (graceSnapshotRes.json() as { token: string }).token,
    SNAPSHOT_SECRET,
  );
  assert.equal(graceSnapshot.access, "grace");
  assert.equal(graceSnapshot.features["platform.feature.credit_topups"], true);
  assert.equal(graceSnapshot.credits.available, "0");
  const initializedBeforeGrace = paystack.initialized.length;
  const graceCheckout = await createPackCheckout(graceOrg, "kasitek-credits-10usd");
  assert.equal(graceCheckout.statusCode, 200, graceCheckout.body);
  assert.equal(paystack.initialized.length, initializedBeforeGrace + 1);
  await pool.query(
    `UPDATE billing.subscriptions
        SET grace_ends_at=now() - interval '1 minute', updated_at=now()
      WHERE id=$1`,
    [graceSubscriptionId],
  );
  const initializedAfterGrace = paystack.initialized.length;
  const expiredGraceDenied = await createPackCheckout(
    graceOrg,
    "kasitek-credits-10usd",
  );
  assert.equal(expiredGraceDenied.statusCode, 403, expiredGraceDenied.body);
  assert.equal(paystack.initialized.length, initializedAfterGrace);

  // A trial on a plan with the feature allows pack purchase.
  const trialOrg = await ensureOrg({
    name: "Trial Pack Org",
    email: `pack-trial-${randomUUID()}@kasitek.test`,
  });
  const startedTrial = await productRequest("growth", "POST", "/internal/trials", {
    tenantId: trialOrg.tenantId,
  });
  assert.equal(startedTrial.statusCode, 200, startedTrial.body);
  const initializedBeforeTrial = paystack.initialized.length;
  const trialCheckout = await createPackCheckout(trialOrg, "kasitek-credits-10usd");
  assert.equal(trialCheckout.statusCode, 200, trialCheckout.body);
  assert.equal(paystack.initialized.length, initializedBeforeTrial + 1);

  // A scoped account grant enables only that account, never other Free accounts.
  const scopedOrg = await ensureOrg({
    name: "Scoped Pack Org",
    email: `pack-scoped-${randomUUID()}@kasitek.test`,
  });
  await enableCreditTopups(scopedOrg.accountId, "Scoped top-up capability fixture");
  const initializedBeforeScoped = paystack.initialized.length;
  const scopedCheckout = await createPackCheckout(
    scopedOrg,
    "kasitek-credits-10usd",
  );
  assert.equal(scopedCheckout.statusCode, 200, scopedCheckout.body);
  assert.equal(paystack.initialized.length, initializedBeforeScoped + 1);
  const initializedAfterScoped = paystack.initialized.length;
  const stillDeniedFree = await createPackCheckout(
    freeOrg,
    "kasitek-credits-10usd",
  );
  assert.equal(stillDeniedFree.statusCode, 403, stillDeniedFree.body);
  assert.equal(paystack.initialized.length, initializedAfterScoped);

  // An active MANUAL revocation overrides a paid plan's true catalog value and
  // denies new pack checkouts before provider I/O.
  const revokedOrg = await ensureOrg({
    name: "Revoked Pack Org",
    email: `pack-revoked-${randomUUID()}@kasitek.test`,
  });
  await assignPaidPlan(revokedOrg);
  const revokedGrant = await adminRequest(
    "POST",
    `/admin/accounts/${revokedOrg.accountId}/grants`,
    {
      key: "platform.feature.credit_topups",
      value: false,
      source: "MANUAL",
      reason: "Active top-up revocation fixture",
    },
  );
  assert.equal(revokedGrant.statusCode, 200, revokedGrant.body);
  const revokedSnapshotRes = await productRequest(
    "growth",
    "GET",
    `/internal/entitlements?product=growth&tenantId=${encodeURIComponent(revokedOrg.tenantId)}`,
  );
  assert.equal(revokedSnapshotRes.statusCode, 200, revokedSnapshotRes.body);
  const revokedSnapshot = parseBillingSnapshotToken(
    (revokedSnapshotRes.json() as { token: string }).token,
    SNAPSHOT_SECRET,
  );
  assert.equal(revokedSnapshot.features["platform.feature.credit_topups"], false);
  const initializedBeforeRevoked = paystack.initialized.length;
  const revokedCheckout = await createPackCheckout(
    revokedOrg,
    "kasitek-credits-10usd",
  );
  assert.equal(revokedCheckout.statusCode, 403, revokedCheckout.body);
  assert.equal(paystack.initialized.length, initializedBeforeRevoked);
});

test("effective snapshot entitlement honors pinned plans, MANUAL overrides and active/trial/grace access", { skip }, async () => {
  const snapshotFor = async (org: { product: string; tenantId: string }) => {
    const response = await productRequest(
      org.product,
      "GET",
      `/internal/entitlements?product=${org.product}&tenantId=${encodeURIComponent(org.tenantId)}`,
    );
    assert.equal(response.statusCode, 200, response.body);
    return parseBillingSnapshotToken(
      (response.json() as { token: string }).token,
      SNAPSHOT_SECRET,
    );
  };

  // Free with a scoped MANUAL true override is effective while access is active.
  const freeManualOrg = await ensureOrg({
    name: "Free Manual Effective Org",
    email: `free-manual-effective-${randomUUID()}@kasitek.test`,
  });
  await enableCreditTopups(freeManualOrg.accountId, "Effective snapshot MANUAL true");
  const freeManualSnapshot = await snapshotFor(freeManualOrg);
  assert.equal(freeManualSnapshot.access, "active");
  assert.equal(freeManualSnapshot.features["platform.feature.credit_topups"], true);
  assert.equal(freeManualSnapshot.effectiveFeatures?.["platform.feature.credit_topups"], true);

  // Paid with an active MANUAL false override is not effective.
  const paidRevokedOrg = await ensureOrg({
    name: "Paid Revoked Effective Org",
    email: `paid-revoked-effective-${randomUUID()}@kasitek.test`,
  });
  await assignPaidPlan(paidRevokedOrg, "kasitek-pro");
  const paidRevocation = await adminRequest(
    "POST",
    `/admin/accounts/${paidRevokedOrg.accountId}/grants`,
    {
      key: "platform.feature.credit_topups",
      value: false,
      source: "MANUAL",
      reason: "Effective snapshot MANUAL false",
    },
  );
  assert.equal(paidRevocation.statusCode, 200, paidRevocation.body);
  const paidRevokedSnapshot = await snapshotFor(paidRevokedOrg);
  assert.equal(paidRevokedSnapshot.access, "active");
  assert.equal(paidRevokedSnapshot.features["platform.feature.credit_topups"], false);
  assert.equal(paidRevokedSnapshot.effectiveFeatures?.["platform.feature.credit_topups"], false);

  // Trialing access keeps the effective feature true.
  const trialOrg = await ensureOrg({
    name: "Trial Effective Org",
    email: `trial-effective-${randomUUID()}@kasitek.test`,
  });
  const startedTrial = await productRequest("growth", "POST", "/internal/trials", {
    tenantId: trialOrg.tenantId,
  });
  assert.equal(startedTrial.statusCode, 200, startedTrial.body);
  const trialSnapshot = await snapshotFor(trialOrg);
  assert.equal(trialSnapshot.access, "trialing");
  assert.equal(trialSnapshot.features["platform.feature.credit_topups"], true);
  assert.equal(trialSnapshot.effectiveFeatures?.["platform.feature.credit_topups"], true);

  // Paid grace keeps the effective feature true; expired grace becomes read_only and denies.
  const graceOrg = await ensureOrg({
    name: "Grace Effective Org",
    email: `grace-effective-${randomUUID()}@kasitek.test`,
  });
  await assignPaidPlan(graceOrg, "kasitek-pro");
  const graceSubscription = await pool.query<{ id: string }>(
    `SELECT id FROM billing.subscriptions
      WHERE billing_account_id=$1 AND product_key='kasitek' AND status='active'
      ORDER BY created_at DESC LIMIT 1`,
    [graceOrg.accountId],
  );
  const graceSubscriptionId = graceSubscription.rows[0]?.id;
  assert.ok(graceSubscriptionId);
  await pool.query(
    `UPDATE billing.subscriptions
        SET status='past_due', grace_ends_at=now() + interval '7 days', updated_at=now()
      WHERE id=$1`,
    [graceSubscriptionId],
  );
  const graceSnapshot = await snapshotFor(graceOrg);
  assert.equal(graceSnapshot.access, "grace");
  assert.equal(graceSnapshot.features["platform.feature.credit_topups"], true);
  assert.equal(graceSnapshot.effectiveFeatures?.["platform.feature.credit_topups"], true);

  await pool.query(
    `UPDATE billing.subscriptions
        SET grace_ends_at=now() - interval '1 minute', updated_at=now()
      WHERE id=$1`,
    [graceSubscriptionId],
  );
  const readOnlySnapshot = await snapshotFor(graceOrg);
  assert.equal(readOnlySnapshot.access, "read_only");
  assert.equal(readOnlySnapshot.features["platform.feature.credit_topups"], true);
  assert.equal(readOnlySnapshot.effectiveFeatures?.["platform.feature.credit_topups"], false);
  const initializedBeforeReadOnly = paystack.initialized.length;
  const readOnlyCheckout = await createPackCheckout(graceOrg, "kasitek-credits-10usd");
  assert.equal(readOnlyCheckout.statusCode, 403, readOnlyCheckout.body);
  assert.equal(paystack.initialized.length, initializedBeforeReadOnly);

  await pool.query(
    `UPDATE billing.subscriptions SET status='canceled', updated_at=now() WHERE id=$1`,
    [graceSubscriptionId],
  );
  const noneSnapshot = await snapshotFor(graceOrg);
  assert.equal(noneSnapshot.access, "none");
  assert.equal(noneSnapshot.effectiveFeatures?.["platform.feature.credit_topups"], false);

  // Subscribers pinned to an older plan version keep its effective feature after
  // the new published catalog version turns it off.
  const planKey = `kasitek-effective-pin-${randomUUID().slice(0, 8)}`;
  const planCode = `PLN_EFFECTIVE_${randomUUID().slice(0, 8).toUpperCase()}`;
  const draft = await adminRequest("POST", "/admin/plans", {
    product: "kasitek",
    key: planKey,
    name: "Effective Pin Plan",
    amountMinor: "1000",
    currency: "ZAR",
    taxInclusive: false,
    taxRateBps: 0,
    creditsPerPeriod: "0",
    paystackPlanCode: planCode,
    entitlements: [{ key: "platform.feature.credit_topups", value: true }],
  });
  assert.equal(draft.statusCode, 200, draft.body);
  const versionOne = (draft.json() as { versionId: string }).versionId;
  const publishedOne = await adminRequest(
    "POST",
    `/admin/plan-versions/${versionOne}/publish`,
    {},
  );
  assert.equal(publishedOne.statusCode, 200, publishedOne.body);

  const pinnedOrg = await ensureOrg({
    name: "Pinned Effective Org",
    email: `pinned-effective-${randomUUID()}@kasitek.test`,
  });
  const assignedPinned = await adminRequest(
    "POST",
    `/admin/accounts/${pinnedOrg.accountId}/subscriptions/assign`,
    { planKey, status: "active", reason: "Pinned effective entitlement fixture" },
  );
  assert.equal(assignedPinned.statusCode, 200, assignedPinned.body);

  const versionTwoDraft = await adminRequest("POST", `/admin/plans/${planKey}/versions`, {
    amountMinor: "1000",
    entitlements: [{ key: "platform.feature.credit_topups", value: false }],
  });
  assert.equal(versionTwoDraft.statusCode, 200, versionTwoDraft.body);
  const versionTwo = (versionTwoDraft.json() as { versionId: string }).versionId;
  const publishedTwo = await adminRequest(
    "POST",
    `/admin/plan-versions/${versionTwo}/publish`,
    {},
  );
  assert.equal(publishedTwo.statusCode, 200, publishedTwo.body);

  const pinnedSnapshot = await snapshotFor(pinnedOrg);
  assert.equal(pinnedSnapshot.plan?.version, 1);
  assert.equal(pinnedSnapshot.features["platform.feature.credit_topups"], true);
  assert.equal(pinnedSnapshot.effectiveFeatures?.["platform.feature.credit_topups"], true);
  const initializedBeforePinned = paystack.initialized.length;
  const pinnedCheckout = await createPackCheckout(pinnedOrg, "kasitek-credits-10usd");
  assert.equal(pinnedCheckout.statusCode, 200, pinnedCheckout.body);
  assert.equal(paystack.initialized.length, initializedBeforePinned + 1);

  const newCatalogOrg = await ensureOrg({
    name: "New Catalog Effective Org",
    email: `new-catalog-effective-${randomUUID()}@kasitek.test`,
  });
  const assignedNew = await adminRequest(
    "POST",
    `/admin/accounts/${newCatalogOrg.accountId}/subscriptions/assign`,
    { planKey, status: "active", reason: "New catalog effective entitlement fixture" },
  );
  assert.equal(assignedNew.statusCode, 200, assignedNew.body);
  const newCatalogSnapshot = await snapshotFor(newCatalogOrg);
  assert.equal(newCatalogSnapshot.plan?.version, 2);
  assert.equal(newCatalogSnapshot.features["platform.feature.credit_topups"], false);
  assert.equal(newCatalogSnapshot.effectiveFeatures?.["platform.feature.credit_topups"], false);
  const initializedBeforeNewCatalog = paystack.initialized.length;
  const newCatalogCheckout = await createPackCheckout(newCatalogOrg, "kasitek-credits-10usd");
  assert.equal(newCatalogCheckout.statusCode, 403, newCatalogCheckout.body);
  assert.equal(paystack.initialized.length, initializedBeforeNewCatalog);
});

test("webhooks persist before ack, quarantine invalid or unmatched events, retry failed work, and expose audited admin recovery", { skip }, async () => {
  const provider = providerFromConfig(config);

  // Malformed authenticated payload is persisted, acknowledged, quarantined,
  // and surfaced as an actionable open reconciliation issue.
  const malformedRaw = JSON.stringify({});
  const malformed = await app.inject({
    method: "POST",
    url: "/webhooks/paystack",
    headers: webhookHeaders(malformedRaw),
    payload: malformedRaw,
  });
  assert.equal(malformed.statusCode, 200, malformed.body);
  assert.equal((malformed.json() as { received: boolean }).received, true);
  assert.equal((malformed.json() as { processed: boolean }).processed, false);
  const malformedRow = await pool.query<{ event_key: string; status: string; error_message: string | null }>(
    `SELECT event_key, status, error_message FROM billing.webhook_events
      WHERE event_type='unknown' AND payload='{}'::jsonb
      ORDER BY received_at DESC LIMIT 1`,
  );
  assert.equal(malformedRow.rows[0]?.status, "ignored");
  assert.match(malformedRow.rows[0]?.error_message ?? "", /Quarantined: Paystack event type is missing/);
  const malformedKey = malformedRow.rows[0]!.event_key;
  const malformedIssue = await pool.query<{
    id: string;
    issue_type: string;
    status: string;
    details: Record<string, unknown>;
  }>(
    `SELECT id, issue_type, status, details FROM billing.reconciliation_issues
      WHERE resource_type='webhook' AND resource_id=$1 AND issue_type='webhook_quarantined'`,
    [malformedKey],
  );
  assert.equal(malformedIssue.rows[0]?.status, "open");
  assert.equal(malformedIssue.rows[0]?.details.reason, "Paystack event type is missing");
  assert.equal(await retryFailedWebhooks(pool, config, provider), 0);
  const malformedReplay = await app.inject({
    method: "POST",
    url: "/webhooks/paystack",
    headers: webhookHeaders(malformedRaw),
    payload: malformedRaw,
  });
  assert.equal(malformedReplay.statusCode, 200, malformedReplay.body);
  assert.equal((malformedReplay.json() as { duplicate: boolean }).duplicate, true);
  assert.equal(await retryFailedWebhooks(pool, config, provider), 0);

  // Missing subscription code for a subscription event is quarantined instead
  // of causing an infinite retry loop.
  const missingCode = await sendWebhook({
    event: "subscription.disable",
    data: { id: `missing-code-${randomUUID()}` },
  });
  assert.equal(missingCode.statusCode, 200, missingCode.body);
  assert.equal((missingCode.json() as { processed: boolean }).processed, false);
  const missingIssue = await pool.query<{ id: string; details: Record<string, unknown> }>(
    `SELECT id, details FROM billing.reconciliation_issues
      WHERE issue_type='webhook_quarantined' AND details->>'reason'='Paystack subscription code is missing'
      ORDER BY detected_at DESC LIMIT 1`,
  );
  assert.equal(missingIssue.rows[0]?.details.eventType, "subscription.disable");
  assert.equal(await retryFailedWebhooks(pool, config, provider), 0);

  // Missing/unknown subscription codes on lifecycle events are visible issues.
  const unknownSub = await sendWebhook({
    event: "invoice.payment_failed",
    data: { id: `unknown-${randomUUID()}`, subscription_code: `SUB_UNKNOWN_${randomUUID().slice(0, 6)}` },
  });
  assert.equal(unknownSub.statusCode, 200, unknownSub.body);
  assert.equal((unknownSub.json() as { processed: boolean }).processed, false);
  const unknownIssue = await pool.query<{ id: string; issue_type: string }>(
    `SELECT id, issue_type FROM billing.reconciliation_issues
      WHERE resource_type='subscription' AND resource_id LIKE 'SUB_UNKNOWN_%'
        AND issue_type='unmatched_subscription_event' AND status='open'
      ORDER BY detected_at DESC LIMIT 1`,
  );
  assert.equal(unknownIssue.rows[0]?.issue_type, "unmatched_subscription_event");

  const unknownCharge = await sendWebhook({
    event: "charge.success",
    data: {
      id: fakeTransactionId(`unknown-charge-${randomUUID()}`),
      status: "success",
      reference: `ks_unknown_${randomUUID().slice(0, 8)}`,
      amount: 49900,
      currency: "ZAR",
      subscription_code: null,
      customer: { customer_code: "CUS_TEST" },
    },
  });
  assert.equal(unknownCharge.statusCode, 200, unknownCharge.body);
  const unknownChargeIssue = await pool.query<{ issue_type: string }>(
    `SELECT issue_type FROM billing.reconciliation_issues
      WHERE resource_type='payment' AND issue_type='unmatched_charge' AND status='open'`,
  );
  assert.ok(unknownChargeIssue.rowCount && unknownChargeIssue.rowCount >= 1);

  const unknownSubscriptionCharge = await sendWebhook({
    event: "charge.success",
    data: {
      id: fakeTransactionId(`unknown-sub-charge-${randomUUID()}`),
      status: "success",
      reference: `ks_sub_unknown_${randomUUID().slice(0, 8)}`,
      amount: 49900,
      currency: "ZAR",
      subscription_code: `SUB_CHARGE_UNKNOWN_${randomUUID().slice(0, 6)}`,
      customer: { customer_code: "CUS_TEST" },
    },
  });
  assert.equal(unknownSubscriptionCharge.statusCode, 200, unknownSubscriptionCharge.body);
  const unknownSubscriptionChargeIssue = await pool.query<{ issue_type: string }>(
    `SELECT issue_type FROM billing.reconciliation_issues
      WHERE resource_type='subscription' AND resource_id LIKE 'SUB_CHARGE_UNKNOWN_%'
        AND issue_type='unmatched_subscription_charge' AND status='open'`,
  );
  assert.equal(unknownSubscriptionChargeIssue.rows[0]?.issue_type, "unmatched_subscription_charge");

  // Reverse out-of-order: charge verification first without a provider
  // subscription code, then subscription.create attaches the real code.
  const lateOrg = await ensureOrg({
    name: "Late Subscription Org",
    email: `late-sub-${randomUUID()}@kasitek.test`,
  });
  const lateCheckout = await createCheckout(lateOrg, "kasitek-starter");
  assert.equal(lateCheckout.statusCode, 200, lateCheckout.body);
  const lateRef = (lateCheckout.json() as { reference: string }).reference;
  paystack.transactions.get(lateRef)!.omitSubscription = true;
  const lateVerify = await verifyCheckout(lateOrg, lateRef);
  assert.equal(lateVerify.statusCode, 200, lateVerify.body);
  const lateSubId = (lateVerify.json() as { subscriptionId: string }).subscriptionId;
  let lateSub = await pool.query<{ provider_subscription_id: string }>(
    `SELECT provider_subscription_id FROM billing.subscriptions WHERE id=$1`,
    [lateSubId],
  );
  assert.equal(lateSub.rows[0]?.provider_subscription_id, `paystack-charge:${lateRef}`);
  const lateCode = `SUB_LATE_${randomUUID().slice(0, 8)}`;
  const lateEvent = {
    event: "subscription.create",
    data: {
      id: fakeTransactionId(`late-sub-event-${randomUUID()}`),
      subscription_code: lateCode,
      status: "active",
      customer: { id: 987654, customer_code: "CUS_TEST" },
      plan: { plan_code: "PLN_KASITEK_STARTER" },
    },
  };
  const lateWebhook = await sendWebhook(lateEvent);
  assert.equal(lateWebhook.statusCode, 200, lateWebhook.body);
  assert.equal((lateWebhook.json() as { processed: boolean }).processed, true);
  lateSub = await pool.query<{ provider_subscription_id: string }>(
    `SELECT provider_subscription_id FROM billing.subscriptions WHERE id=$1`,
    [lateSubId],
  );
  assert.equal(lateSub.rows[0]?.provider_subscription_id, lateCode);
  const lateReplay = await sendWebhook(lateEvent);
  assert.equal(lateReplay.statusCode, 200, lateReplay.body);
  assert.equal((lateReplay.json() as { duplicate: boolean }).duplicate, true);

  // Worker retry processes a previously failed persisted event and is
  // idempotent across a restart/replay.
  const retryPayload = {
    event: "subscription.not_renew",
    data: { id: fakeTransactionId(`retry-not-renew-${randomUUID()}`), subscription_code: lateCode },
  };
  await pool.query(
    `INSERT INTO billing.webhook_events(
       id, provider, event_key, event_type, payload, status, error_message, processed_at
     ) VALUES($1,'paystack',$2,'subscription.not_renew',$3::jsonb,'failed','fixture failure',now())`,
    [`whe_${randomUUID()}`, `subscription.not_renew:${retryPayload.data.id}`, JSON.stringify(retryPayload)],
  );
  assert.ok((await retryFailedWebhooks(pool, config, provider)) >= 1);
  const retried = await pool.query<{ status: string }>(
    `SELECT status FROM billing.webhook_events WHERE event_key=$1`,
    [`subscription.not_renew:${retryPayload.data.id}`],
  );
  assert.equal(retried.rows[0]?.status, "processed");
  assert.equal(await retryFailedWebhooks(pool, config, provider), 0);
  const lateSubAfter = await pool.query<{ cancel_at_period_end: boolean }>(
    `SELECT cancel_at_period_end FROM billing.subscriptions WHERE id=$1`,
    [lateSubId],
  );
  assert.equal(lateSubAfter.rows[0]?.cancel_at_period_end, true);

  // Admin recovery endpoints reject missing authority.
  for (const path of [
    "/admin/reconciliation-issues",
    "/admin/disputes",
    "/admin/audit",
    "/admin/notifications",
  ]) {
    const res = await app.inject({ method: "GET", url: path });
    assert.equal(res.statusCode, 401, `${path} should require admin authority`);
  }
  const unauthorizedBalance = await app.inject({
    method: "POST",
    url: `/admin/accounts/${lateOrg.accountId}/credits/balance`,
    headers: { "content-type": "application/json" },
    payload: JSON.stringify({ targetBalance: "1", reason: "x", idempotencyKey: "x" }),
  });
  assert.equal(unauthorizedBalance.statusCode, 401);

  // Viewer reads recovery screens but cannot create write authority.
  const issues = await adminRequest("GET", "/admin/reconciliation-issues?status=open", undefined, "viewer");
  assert.equal(issues.statusCode, 200, issues.body);
  const issueRows = (issues.json() as {
    issues: Array<{ id: string; issueType: string; resourceId: string; details: Record<string, unknown> }>;
  }).issues;
  assert.ok(issueRows.some((issue) => issue.issueType === "webhook_quarantined"));
  assert.throws(
    () => adminHeaders("POST", `/admin/reconciliation-issues/${malformedIssue.rows[0]!.id}/resolve`, "{}", "viewer"),
    /Insufficient admin capability/,
  );
  const resolveIssue = await adminRequest(
    "POST",
    `/admin/reconciliation-issues/${malformedIssue.rows[0]!.id}/resolve`,
    { reason: "Malformed payload reviewed" },
    "operator",
    "admin-focus",
  );
  assert.equal(resolveIssue.statusCode, 200, resolveIssue.body);
  const resolvedRow = await pool.query<{ status: string; details: Record<string, unknown> }>(
    `SELECT status, details FROM billing.reconciliation_issues WHERE id=$1`,
    [malformedIssue.rows[0]!.id],
  );
  assert.equal(resolvedRow.rows[0]?.status, "resolved");
  assert.equal(resolvedRow.rows[0]?.details.resolution, "Malformed payload reviewed");

  // Account credit adjustments work by billing account and are audited.
  const grantRes = await adminRequest(
    "POST",
    `/admin/accounts/${lateOrg.accountId}/credits/grant`,
    {
      product: "kasitek",
      source: "ADJUSTMENT",
      amount: "5000000",
      reason: "Support credit",
      reference: "ticket-1",
      idempotencyKey: `grant-${randomUUID()}`,
    },
    "operator",
    "admin-focus",
  );
  assert.equal(grantRes.statusCode, 200, grantRes.body);
  const balanceRes = await adminRequest(
    "POST",
    `/admin/accounts/${lateOrg.accountId}/credits/balance`,
    {
      product: "kasitek",
      targetBalance: "2000000",
      reason: "Adjust to support target",
      reference: "ticket-2",
      idempotencyKey: `balance-${randomUUID()}`,
    },
    "operator",
    "admin-focus",
  );
  assert.equal(balanceRes.statusCode, 200, balanceRes.body);
  assert.equal((balanceRes.json() as { balance: string }).balance, "2000000");
  const accountCredits = await adminRequest(
    "GET",
    `/admin/accounts/${lateOrg.accountId}/credits`,
    undefined,
    "viewer",
  );
  assert.equal(accountCredits.statusCode, 200, accountCredits.body);
  const creditBody = accountCredits.json() as {
    credits: { balance: string };
    grants: Array<{ source: string; reason: string | null }>;
    ledger: Array<{ type: string }>;
  };
  assert.equal(creditBody.credits.balance, "2000000");
  assert.ok(creditBody.grants.some((grant) => grant.source === "ADJUSTMENT"));
  assert.ok(creditBody.ledger.some((entry) => entry.type === "adjustment"));

  // Subscription plan assignment through the account recovery endpoint is audited.
  const assign = await adminRequest(
    "POST",
    `/admin/accounts/${lateOrg.accountId}/subscriptions/assign`,
    { planKey: "kasitek-pro", status: "active", reason: "Operator recovery" },
    "operator",
    "admin-focus",
  );
  assert.equal(assign.statusCode, 200, assign.body);
  const accountSummary = await adminRequest(
    "GET",
    `/admin/accounts/${lateOrg.accountId}`,
    undefined,
    "viewer",
  );
  assert.equal(accountSummary.statusCode, 200, accountSummary.body);
  assert.ok(
    (accountSummary.json() as { subscriptions: Array<{ planKey: string }> }).subscriptions.some(
      (subscription) => subscription.planKey === "kasitek-pro",
    ),
  );

  // Invoice lookup and credit notes are visible through the account endpoints.
  const packOrg = await ensureOrg({
    name: "Invoice Recovery Org",
    email: `invoice-recovery-${randomUUID()}@kasitek.test`,
  });
  await enableCreditTopups(packOrg.accountId, "Invoice recovery fixture credit-pack capability");
  const packCheckout = await createPackCheckout(packOrg, "kasitek-credits-10usd");
  assert.equal(packCheckout.statusCode, 200, packCheckout.body);
  const packRef = (packCheckout.json() as { reference: string }).reference;
  const packVerify = await verifyCheckout(packOrg, packRef);
  assert.equal(packVerify.statusCode, 200, packVerify.body);
  const packInvoiceId = (packVerify.json() as { invoiceId: string }).invoiceId;
  const accountInvoices = await adminRequest(
    "GET",
    `/admin/accounts/${packOrg.accountId}/invoices`,
    undefined,
    "viewer",
  );
  assert.equal(accountInvoices.statusCode, 200, accountInvoices.body);
  const invoice = (accountInvoices.json() as {
    invoices: Array<{
      id: string;
      invoiceNumber: string;
      status: string;
      totalMinor: string;
      paymentReference: string;
      lines: Array<{ description: string }>;
      creditNotes?: unknown[];
    }>;
  }).invoices.find((row) => row.id === packInvoiceId);
  assert.ok(invoice);
  assert.equal(invoice.status, "paid");
  assert.equal(invoice.totalMinor, "24900");
  assert.equal(invoice.paymentReference, packRef);
  assert.ok(invoice.lines.length >= 1);

  // Dispute listing and resolution work through Admin and are audited.
  const disputeOpen = await sendWebhook({
    event: "charge.dispute.create",
    data: {
      id: 881001,
      refund_amount: 24900,
      currency: "ZAR",
      status: "awaiting-merchant-feedback",
      resolution: null,
      transaction: { id: 8810011, reference: packRef, amount: 24900, currency: "ZAR" },
      transaction_reference: null,
    },
  });
  assert.equal(disputeOpen.statusCode, 200, disputeOpen.body);
  const disputes = await adminRequest(
    "GET",
    `/admin/disputes?accountId=${encodeURIComponent(packOrg.accountId)}&status=open`,
    undefined,
    "viewer",
  );
  assert.equal(disputes.statusCode, 200, disputes.body);
  const dispute = (disputes.json() as {
    disputes: Array<{ id: string; providerDisputeId: string; frozenMicroUsd: string; status: string }>;
  }).disputes.find((row) => row.providerDisputeId === "881001");
  assert.ok(dispute);
  assert.equal(dispute.status, "open");
  assert.equal(dispute.frozenMicroUsd, "10000000");
  const resolvedDispute = await adminRequest(
    "POST",
    `/admin/disputes/${dispute.id}/resolve`,
    { outcome: "release", reason: "Provider evidence accepted" },
    "operator",
    "admin-focus",
  );
  assert.equal(resolvedDispute.statusCode, 200, resolvedDispute.body);
  assert.equal((resolvedDispute.json() as { dispute: { status: string } }).dispute.status, "released");

  // Billing notification replay tool works and is audited.
  const notifications = await adminRequest(
    "GET",
    `/admin/notifications?accountId=${encodeURIComponent(packOrg.accountId)}`,
    undefined,
    "viewer",
  );
  assert.equal(notifications.statusCode, 200, notifications.body);
  const notice = (notifications.json() as {
    notifications: Array<{ id: string; kind: string; status: string }>;
  }).notifications[0];
  assert.ok(notice);
  const retryNotice = await adminRequest(
    "POST",
    `/admin/notifications/${notice.id}/retry`,
    {},
    "operator",
    "admin-focus",
  );
  assert.equal(retryNotice.statusCode, 200, retryNotice.body);
  assert.equal((retryNotice.json() as { retried: boolean }).retried, true);

  // All operator recovery actions are present in the audit trail.
  const audit = await adminRequest("GET", "/admin/audit", undefined, "viewer");
  assert.equal(audit.statusCode, 200, audit.body);
  const auditRows = (audit.json() as {
    audit: Array<{ actor_id: string; action: string; resource_id: string; details: Record<string, unknown> }>;
  }).audit.filter((row) => row.actor_id === "admin-focus");
  const actions = new Set(auditRows.map((row) => row.action));
  for (const action of [
    "account.credits.grant",
    "account.credits.balance",
    "account.subscription.assign",
    "notification.retry",
    "dispute.resolve",
    "reconciliation.resolve",
  ]) {
    assert.ok(actions.has(action), `Expected audit action ${action}`);
  }
  const disputeAudit = auditRows.find((row) => row.action === "dispute.resolve");
  assert.equal(disputeAudit?.details.reason, "Provider evidence accepted");
});
