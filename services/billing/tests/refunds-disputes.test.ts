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
import type { BillingInvoiceSummary } from "@kasitek-labs/contracts";
import { buildApi } from "../src/api.js";
import { loadConfig, type BillingConfig } from "../src/config.js";
import { createPool } from "../src/db.js";
import { expireCreditReservations } from "../src/credits.js";
import { migrate } from "../src/migrate-main.js";
import { seed } from "../src/seed-main.js";

const baseDatabaseUrl = process.env.BILLING_TEST_DATABASE_URL;
const skip = baseDatabaseUrl
  ? false
  : "Set BILLING_TEST_DATABASE_URL to the disposable billing test database";

function databaseUrlFor(base: string, name: string): string {
  const [withoutQuery, ...queryParts] = base.split("?");
  const replaced = withoutQuery!.replace(/\/[^/]*$/, `/${name}`);
  return queryParts.length > 0 ? `${replaced}?${queryParts.join("?")}` : replaced;
}

const INTERNAL_SECRET = "refund-dispute-internal-secret-0000000000000";
const SNAPSHOT_SECRET = "refund-dispute-snapshot-secret-0000000000000";
const ADMIN_SECRET = "refund-dispute-admin-secret-000000000000000000";
const PAYSTACK_SECRET = "sk_test_refund_dispute_fixture";

function fakeTransactionId(reference: string): number {
  let hash = 17;
  for (const char of reference) hash = (hash * 31 + char.charCodeAt(0)) % 1_000_000_000;
  return 400_000 + hash;
}

class FakePaystack {
  server!: Server;
  url!: string;
  transactions = new Map<
    string,
    { amount: number; currency: string; email: string; subscription: string }
  >();
  subscriptions = new Map<
    string,
    { status: string; planCode: string; periodStart: string; periodEnd: string }
  >();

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
      };
      const subscription = `SUB_${body.reference}`;
      this.transactions.set(body.reference, {
        amount: body.amount,
        currency: body.currency,
        email: body.email,
        subscription,
      });
      if (body.plan) {
        this.subscriptions.set(subscription, {
          status: "active",
          planCode: body.plan,
          periodStart: new Date().toISOString(),
          periodEnd: new Date(Date.now() + 30 * 86_400_000).toISOString(),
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
          status: "success",
          reference,
          amount: value.amount,
          currency: value.currency,
          customer: { customer_code: "CUS_TEST", id: 987654 },
          subscription: { subscription_code: value.subscription },
        },
      });
    }
    if (request.method === "GET" && url.pathname.startsWith("/subscription/")) {
      const id = decodeURIComponent(url.pathname.slice("/subscription/".length));
      const state = this.subscriptions.get(id) ?? {
        status: "active",
        planCode: "PLN_KASITEK_STARTER",
        periodStart: new Date().toISOString(),
        periodEnd: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      };
      return send(200, {
        status: true,
        data: {
          subscription_code: id,
          email_token: `TOK_${id}`,
          status: state.status,
          customer: { customer_code: "CUS_TEST", id: 987654 },
          plan: { plan_code: state.planCode },
          authorization: { authorization_code: "AUTH_TEST", reusable: true },
          next_payment_date: state.periodEnd,
          most_recent_invoice: {
            invoice_code: `INV_${id}`,
            period_start: state.periodStart,
            period_end: state.periodEnd,
          },
        },
      });
    }
    if (request.method === "POST" && url.pathname === "/subscription/disable") {
      const body = JSON.parse(await this.body(request)) as { code: string };
      const current = this.subscriptions.get(body.code);
      if (current) current.status = "non-renewing";
      return send(200, { status: true, data: {} });
    }
    if (request.method === "POST" && url.pathname === "/subscription/enable") {
      return send(200, { status: true, data: {} });
    }
    if (request.method === "POST" && url.pathname === "/subscription") {
      const body = JSON.parse(await this.body(request)) as { plan: string; start_date?: string };
      const code = `SUB_RESUMED_${randomUUID().slice(0, 8)}`;
      this.subscriptions.set(code, {
        status: "active",
        planCode: body.plan,
        periodStart: new Date().toISOString(),
        periodEnd: body.start_date ?? new Date(Date.now() + 30 * 86_400_000).toISOString(),
      });
      return send(200, { status: true, data: { subscription_code: code, status: "active" } });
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

function productHeaders(
  product: string,
  method: string,
  path: string,
  body = "",
): Record<string, string> {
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
  role = "owner",
): Record<string, string> {
  return {
    "x-kasitek-admin-authority": createAdminAuthority({
      secret: ADMIN_SECRET,
      audience: "billing",
      method,
      path,
      body,
      actor: { id: "admin-refund-test", role },
    }),
    ...(body ? { "content-type": "application/json" } : {}),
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
    headers: adminHeaders(method, url.split("?")[0]!, raw),
    payload: raw || undefined,
  });
}

async function sendWebhook(event: string, data: Record<string, unknown>) {
  const payload = JSON.stringify({ event, data });
  const signature = createHmac("sha512", PAYSTACK_SECRET).update(payload).digest("hex");
  return app.inject({
    method: "POST",
    url: "/webhooks/paystack",
    headers: {
      "content-type": "application/json",
      "x-paystack-signature": signature,
    },
    payload,
  });
}

async function ensureOrg(input: {
  product?: string;
  tenantId: string;
  name: string;
  email: string;
}): Promise<string> {
  const res = await productRequest(input.product ?? "growth", "POST", "/internal/accounts/ensure", {
    tenantId: input.tenantId,
    name: input.name,
    billingEmail: input.email,
    ownerIssuer: "https://id.kasitek.test",
    ownerSubject: `usr_${randomUUID()}`,
    payerOrganizationId: `core_${input.tenantId}`,
  });
  assert.equal(res.statusCode, 200, res.body);
  return (res.json() as { accountId: string }).accountId;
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

async function startPackCheckout(
  tenantId: string,
  email: string,
  packKey = "kasitek-credits-10usd",
): Promise<{ reference: string; invoiceId: string }> {
  // These refund/dispute fixtures keep the Free baseline so credit math stays
  // exact; enable the catalog top-up capability for this isolated account
  // through the normal admin grant API before creating the pack checkout.
  const grant = await adminRequest(
    "POST",
    `/admin/tenants/growth/${encodeURIComponent(tenantId)}/grants`,
    {
      key: "platform.feature.credit_topups",
      value: true,
      reason: "Refund and dispute fixture credit-pack capability",
    },
  );
  assert.equal(grant.statusCode, 200, grant.body);
  const chk = await productRequest("growth", "POST", "/internal/checkout/credit-pack", {
    tenantId,
    packKey,
    email,
    idempotencyKey: `pack-${tenantId}-${randomUUID()}`,
    returnUrl: "https://app.kasitek.test/billing",
  });
  assert.equal(chk.statusCode, 200, chk.body);
  const reference = (chk.json() as { reference: string }).reference;
  const ver = await productRequest("growth", "POST", `/internal/checkout/${reference}/verify`, {
    tenantId,
  });
  assert.equal(ver.statusCode, 200, ver.body);
  const body = ver.json() as { invoiceId: string; status: string };
  assert.equal(body.status, "completed");
  return { reference, invoiceId: body.invoiceId };
}

async function startSubscriptionCheckout(
  tenantId: string,
  email: string,
  planKey = "kasitek-starter",
): Promise<{ reference: string; subscriptionId: string; invoiceId: string }> {
  const chk = await productRequest("growth", "POST", "/internal/checkout", {
    tenantId,
    planKey,
    email,
    idempotencyKey: `chk-${tenantId}-${randomUUID()}`,
    returnUrl: "https://app.kasitek.test/billing",
  });
  assert.equal(chk.statusCode, 200, chk.body);
  const reference = (chk.json() as { reference: string }).reference;
  const ver = await productRequest("growth", "POST", `/internal/checkout/${reference}/verify`, {
    tenantId,
  });
  assert.equal(ver.statusCode, 200, ver.body);
  const body = ver.json() as { subscriptionId: string; invoiceId: string; status: string };
  assert.equal(body.status, "completed");
  return { reference, subscriptionId: body.subscriptionId, invoiceId: body.invoiceId };
}

async function invoiceDetail(tenantId: string, invoiceId: string): Promise<BillingInvoiceSummary> {
  const res = await productRequest(
    "growth",
    "GET",
    `/internal/invoices/${encodeURIComponent(invoiceId)}?product=growth&tenantId=${encodeURIComponent(tenantId)}`,
  );
  assert.equal(res.statusCode, 200, res.body);
  return (res.json() as { invoice: BillingInvoiceSummary }).invoice;
}

async function creditSummary(tenantId: string) {
  const res = await productRequest(
    "growth",
    "GET",
    `/internal/credits?product=growth&tenantId=${encodeURIComponent(tenantId)}`,
  );
  assert.equal(res.statusCode, 200, res.body);
  return (
    res.json() as {
      credits: {
        balance: string;
        available: string;
        reserved: string;
        frozen?: string;
        expiringAvailable: string;
        purchasedAvailable: string;
        totalAvailable: string;
      };
      grants: Array<{
        id: string;
        source: string;
        amount: number;
        remainingAmount: number;
        reference: string | null;
      }>;
    }
  );
}

async function reconciliationIssues(accountId: string) {
  const res = await adminRequest("GET", "/admin/reconciliation-issues?status=open");
  assert.equal(res.statusCode, 200, res.body);
  return (
    res.json() as {
      issues: Array<{
        id: string;
        billingAccountId: string;
        issueType: string;
        details: Record<string, unknown>;
      }>;
    }
  ).issues.filter((issue) => issue.billingAccountId === accountId);
}

async function refundWebhook(input: {
  transactionReference: string;
  refundReference: string;
  amount: number | string;
  eventId?: string;
}) {
  return sendWebhook("refund.processed", {
    ...(input.eventId ? { id: input.eventId } : {}),
    status: "processed",
    transaction_reference: input.transactionReference,
    refund_reference: input.refundReference,
    amount: input.amount,
    currency: "ZAR",
  });
}

async function openDisputeWebhook(reference: string, disputeId: number, amount = 24900) {
  return sendWebhook("charge.dispute.create", {
    id: disputeId,
    refund_amount: amount,
    currency: "ZAR",
    status: "awaiting-merchant-feedback",
    resolution: null,
    transaction: { id: disputeId * 1000 + 1, reference, amount, currency: "ZAR" },
    transaction_reference: null,
  });
}

async function resolveDisputeWebhook(
  reference: string,
  disputeId: number,
  resolution = "declined",
  refundAmount = 0,
) {
  return sendWebhook("charge.dispute.resolve", {
    id: disputeId,
    refund_amount: refundAmount,
    currency: "ZAR",
    status: "resolved",
    resolution,
    transaction: { id: disputeId * 1000 + 1, reference, amount: 24900, currency: "ZAR" },
    transaction_reference: null,
  });
}

async function grantRowsForAccount(accountId: string): Promise<
  Array<{ id: string; source: string; amount: string; remaining: string; frozen: string }>
> {
  const rows = await pool.query<{
    id: string;
    source: string;
    amount: string;
    remaining: string;
    frozen: string;
  }>(
    `SELECT g.id, g.source, g.amount::text, g.remaining::text, g.frozen::text
       FROM billing.credit_grants g
       JOIN billing.credit_accounts c ON c.id=g.account_id
      WHERE c.billing_account_id=$1
      ORDER BY g.created_at, g.id`,
    [accountId],
  );
  return rows.rows;
}

before(async () => {
  if (!baseDatabaseUrl) return;
  admin = new pg.Client({ connectionString: baseDatabaseUrl });
  await admin.connect();
  databaseName = `refund_dispute_${randomBytes(5).toString("hex")}`;
  await admin.query(`CREATE DATABASE "${databaseName}"`);
  const databaseUrl = databaseUrlFor(baseDatabaseUrl, databaseName);
  await migrate(databaseUrl);
  await seed(databaseUrl);
  paystack = new FakePaystack();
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
    assert.match(databaseName, /^refund_dispute_[a-f0-9]{10}$/);
    await admin.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`).catch(() => undefined);
  }
  await admin?.end().catch(() => undefined);
});

test("partial refunds reverse original-payment credits proportionally, keep unrelated credits and issue immutable credit notes", { skip }, async () => {
  const tenantId = `rf_part_${randomUUID()}`;
  const email = `rf-part-${randomUUID()}@kasitek.test`;
  const accountId = await ensureOrg({ tenantId, name: "Partial Refund Org", email });
  const unrelated = await adminRequest("POST", `/admin/accounts/${accountId}/credits/grant`, {
    product: "kasitek",
    source: "PLAN",
    amount: "2000000",
    endsAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    idempotencyKey: `unrelated-${accountId}`,
  });
  assert.equal(unrelated.statusCode, 200, unrelated.body);
  const pack = await startPackCheckout(tenantId, email);
  const before = await creditSummary(tenantId);
  assert.equal(before.credits.purchasedAvailable, "10000000");
  assert.equal(before.credits.balance, "13000000");

  const first = await refundWebhook({
    transactionReference: pack.reference,
    refundReference: "rf-part-1",
    amount: "10000",
  });
  assert.equal(first.statusCode, 200, first.body);
  assert.equal((first.json() as { processed: boolean }).processed, true);
  // roundHalfUp(10,000,000 * 10,000 / 24,900) = 4,016,064 micro-USD.
  let summary = await creditSummary(tenantId);
  assert.equal(summary.credits.purchasedAvailable, "5983936");
  assert.equal(summary.credits.expiringAvailable, "3000000");
  assert.equal(summary.credits.balance, "8983936");
  assert.equal(summary.credits.available, "8983936");
  let invoice = await invoiceDetail(tenantId, pack.invoiceId);
  assert.equal(invoice.status, "partially_refunded");
  assert.equal(invoice.creditNotes?.length, 1);
  assert.equal(invoice.creditNotes?.[0]?.kind, "refund");
  assert.equal(invoice.creditNotes?.[0]?.totalMinor, "10000");
  assert.equal(invoice.creditNotes?.[0]?.subtotalMinor, "10000");
  assert.equal(invoice.creditNotes?.[0]?.taxMinor, "0");
  assert.equal(invoice.creditNotes?.[0]?.providerReference, "rf-part-1");
  assert.match(invoice.creditNotes?.[0]?.creditNoteNumber ?? "", /^CN-\d{4}-\d{6}$/);
  const planGrant = summary.grants.find((grant) => grant.source === "PLAN" && grant.amount === 2_000_000);
  assert.equal(planGrant?.remainingAmount, 2_000_000);

  // Duplicate delivery of the same stable refund ID changes nothing.
  const duplicate = await refundWebhook({
    transactionReference: pack.reference,
    refundReference: "rf-part-1",
    amount: "10000",
  });
  assert.equal(duplicate.statusCode, 200, duplicate.body);
  assert.equal((duplicate.json() as { duplicate: boolean }).duplicate, true);
  summary = await creditSummary(tenantId);
  assert.equal(summary.credits.purchasedAvailable, "5983936");
  invoice = await invoiceDetail(tenantId, pack.invoiceId);
  assert.equal(invoice.creditNotes?.length, 1);

  const second = await refundWebhook({
    transactionReference: pack.reference,
    refundReference: "rf-part-2",
    amount: "5000",
  });
  assert.equal(second.statusCode, 200, second.body);
  // Cumulative 15,000/24,900 -> 6,024,096 total target, delta 2,008,032.
  summary = await creditSummary(tenantId);
  assert.equal(summary.credits.purchasedAvailable, "3975904");
  assert.equal(summary.credits.expiringAvailable, "3000000");
  assert.equal(summary.credits.balance, "6975904");
  invoice = await invoiceDetail(tenantId, pack.invoiceId);
  assert.equal(invoice.status, "partially_refunded");
  assert.equal(invoice.creditNotes?.length, 2);
  assert.deepEqual(
    invoice.creditNotes?.map((note) => note.totalMinor),
    ["10000", "5000"],
  );
  const planAfter = summary.grants.find((grant) => grant.source === "PLAN" && grant.amount === 2_000_000);
  assert.equal(planAfter?.remainingAmount, 2_000_000);

  // Out-of-order older duplicate after the newer refund is inert.
  const stale = await refundWebhook({
    transactionReference: pack.reference,
    refundReference: "rf-part-1",
    amount: "10000",
  });
  assert.equal(stale.statusCode, 200, stale.body);
  summary = await creditSummary(tenantId);
  assert.equal(summary.credits.purchasedAvailable, "3975904");
  invoice = await invoiceDetail(tenantId, pack.invoiceId);
  assert.equal(invoice.creditNotes?.length, 2);

  // Credit notes are immutable once issued.
  await assert.rejects(
    () =>
      pool.query(`UPDATE billing.credit_notes SET total_minor=1 WHERE invoice_id=$1`, [
        pack.invoiceId,
      ]),
    /immutable/i,
  );
});

test("partial subscription refund preserves paid access and purchased credits; cumulative full refund cancels and reverses remaining", { skip }, async () => {
  const tenantId = `rf_sub_${randomUUID()}`;
  const email = `rf-sub-${randomUUID()}@kasitek.test`;
  const accountId = await ensureOrg({ tenantId, name: "Subscription Refund Org", email });
  const checkout = await startSubscriptionCheckout(tenantId, email, "kasitek-starter");
  const pack = await startPackCheckout(tenantId, email);
  const sub = await pool.query<{ provider_subscription_id: string }>(
    `SELECT provider_subscription_id FROM billing.subscriptions WHERE id=$1`,
    [checkout.subscriptionId],
  );
  assert.ok(sub.rows[0]?.provider_subscription_id);
  const oldStart = new Date(Date.now() - 35 * 86_400_000);
  const oldEnd = new Date(Date.now() - 5 * 86_400_000);
  await pool.query(
    `UPDATE billing.subscriptions
        SET current_period_start=$2, current_period_end=$3
      WHERE id=$1`,
    [checkout.subscriptionId, oldStart, oldEnd],
  );
  const renewalRef = `renew-${checkout.subscriptionId}`;
  const renewal = await sendWebhook("charge.success", {
    id: 930001,
    status: "success",
    reference: renewalRef,
    amount: 49900,
    currency: "ZAR",
    subscription_code: sub.rows[0]!.provider_subscription_id,
    invoice_code: `INV_RENEW_${checkout.subscriptionId}`,
    customer: { customer_code: "CUS_TEST", id: 987654 },
  });
  assert.equal(renewal.statusCode, 200, renewal.body);
  assert.equal((renewal.json() as { processed: boolean }).processed, true);
  const renewalInvoice = await pool.query<{ id: string }>(
    `SELECT id FROM billing.invoices WHERE subscription_id=$1 ORDER BY issued_at DESC LIMIT 1`,
    [checkout.subscriptionId],
  );
  assert.ok(renewalInvoice.rows[0]?.id);
  let summary = await creditSummary(tenantId);
  // Promo $1 + initial plan $10 (expired by time) + renewal plan $10 + purchase $10.
  assert.equal(summary.credits.purchasedAvailable, "10000000");
  assert.equal(summary.credits.frozen, "0");
  const purchaseGrant = summary.grants.find((grant) => grant.source === "PURCHASE");
  assert.equal(purchaseGrant?.remainingAmount, 10_000_000);

  const partial = await refundWebhook({
    transactionReference: renewalRef,
    refundReference: "rf-sub-1",
    amount: 24950,
  });
  assert.equal(partial.statusCode, 200, partial.body);
  summary = await creditSummary(tenantId);
  assert.equal(summary.credits.purchasedAvailable, "10000000");
  const subRow = await pool.query<{ status: string }>(
    `SELECT status FROM billing.subscriptions WHERE id=$1`,
    [checkout.subscriptionId],
  );
  assert.equal(subRow.rows[0]?.status, "active");
  const ent = await productRequest(
    "growth",
    "GET",
    `/internal/entitlements?product=growth&tenantId=${encodeURIComponent(tenantId)}`,
  );
  assert.equal(ent.statusCode, 200, ent.body);
  const snapshot = parseBillingSnapshotToken(
    (ent.json() as { token: string }).token,
    SNAPSHOT_SECRET,
  );
  assert.equal(snapshot.access, "active");
  let invoice = await invoiceDetail(tenantId, renewalInvoice.rows[0]!.id);
  assert.equal(invoice.status, "partially_refunded");
  assert.equal(invoice.creditNotes?.[0]?.totalMinor, "24950");
  const renewalGrants = summary.grants.filter(
    (grant) => grant.source === "PLAN" && grant.amount === 10_000_000,
  );
  assert.equal(renewalGrants.some((grant) => grant.remainingAmount === 5_000_000), true);
  assert.equal(
    summary.grants.find((grant) => grant.source === "PURCHASE")?.remainingAmount,
    10_000_000,
  );

  const full = await refundWebhook({
    transactionReference: renewalRef,
    refundReference: "rf-sub-2",
    amount: 24950,
  });
  assert.equal(full.statusCode, 200, full.body);
  const canceled = await pool.query<{ status: string }>(
    `SELECT status FROM billing.subscriptions WHERE id=$1`,
    [checkout.subscriptionId],
  );
  assert.equal(canceled.rows[0]?.status, "canceled");
  summary = await creditSummary(tenantId);
  assert.equal(summary.credits.purchasedAvailable, "10000000");
  invoice = await invoiceDetail(tenantId, renewalInvoice.rows[0]!.id);
  assert.equal(invoice.status, "refunded");
  assert.equal(invoice.creditNotes?.length, 2);
  assert.equal(
    invoice.creditNotes?.reduce((sum, note) => sum + BigInt(note.totalMinor), 0n),
    49900n,
  );
  const entAfter = await productRequest(
    "growth",
    "GET",
    `/internal/entitlements?product=growth&tenantId=${encodeURIComponent(tenantId)}`,
  );
  assert.equal(entAfter.statusCode, 200, entAfter.body);
  const snapshotAfter = parseBillingSnapshotToken(
    (entAfter.json() as { token: string }).token,
    SNAPSHOT_SECRET,
  );
  assert.equal(snapshotAfter.access, "none");
  void accountId;
  void pack;
});

test("open dispute freezes only disputed credits, preserves unrelated credits/access and releases idempotently", { skip }, async () => {
  const tenantId = `rf_dsp_${randomUUID()}`;
  const email = `rf-dsp-${randomUUID()}@kasitek.test`;
  await ensureOrg({ tenantId, name: "Dispute Freeze Org", email });
  await startSubscriptionCheckout(tenantId, email, "kasitek-starter");
  const pack = await startPackCheckout(tenantId, email);
  let summary = await creditSummary(tenantId);
  assert.equal(summary.credits.balance, "21000000");
  assert.equal(summary.credits.available, "21000000");

  const opened = await sendWebhook("charge.dispute.create", {
    id: 9001,
    refund_amount: 24900,
    currency: "ZAR",
    status: "awaiting-merchant-feedback",
    resolution: null,
    transaction: { id: 9001001, reference: pack.reference, amount: 24900, currency: "ZAR" },
    transaction_reference: null,
  });
  assert.equal(opened.statusCode, 200, opened.body);
  assert.equal((opened.json() as { processed: boolean }).processed, true);
  summary = await creditSummary(tenantId);
  assert.equal(summary.credits.frozen, "10000000");
  assert.equal(summary.credits.balance, "21000000");
  assert.equal(summary.credits.available, "11000000");
  assert.equal(summary.credits.purchasedAvailable, "0");
  assert.equal(summary.credits.expiringAvailable, "11000000");
  assert.equal(
    summary.grants.find((grant) => grant.source === "PLAN" && grant.amount === 10_000_000)
      ?.remainingAmount,
    10_000_000,
  );
  const ent = await productRequest(
    "growth",
    "GET",
    `/internal/entitlements?product=growth&tenantId=${encodeURIComponent(tenantId)}`,
  );
  assert.equal(ent.statusCode, 200, ent.body);
  assert.equal(
    parseBillingSnapshotToken((ent.json() as { token: string }).token, SNAPSHOT_SECRET).access,
    "active",
  );

  // Available spending is only the unrelated $11; disputed $10 is frozen.
  const over = await productRequest("growth", "POST", "/internal/credits/reserve", {
    tenantId,
    amountMicroUsd: "11000001",
    idempotencyKey: `freeze-over-${tenantId}`,
  });
  assert.equal(over.statusCode, 200, over.body);
  assert.equal((over.json() as { reserved: boolean; rejectionReason: string }).reserved, false);
  assert.equal((over.json() as { rejectionReason: string }).rejectionReason, "insufficient_balance");
  const okReserve = await productRequest("growth", "POST", "/internal/credits/reserve", {
    tenantId,
    amountMicroUsd: "1000000",
    idempotencyKey: `freeze-ok-${tenantId}`,
  });
  assert.equal(okReserve.statusCode, 200, okReserve.body);
  const reservationId = (okReserve.json() as { reservationId: string }).reservationId;
  assert.ok(reservationId);
  const settled = await productRequest(
    "growth",
    "POST",
    `/internal/credits/reservations/${reservationId}/settle`,
    { tenantId, actualMicroUsd: "1000000", meterKey: "growth_ai_cost" },
  );
  assert.equal(settled.statusCode, 200, settled.body);
  summary = await creditSummary(tenantId);
  assert.equal(summary.credits.balance, "20000000");
  assert.equal(summary.credits.frozen, "10000000");
  assert.equal(summary.credits.available, "10000000");

  // Duplicate create cannot double-freeze.
  const dupOpen = await sendWebhook("charge.dispute.create", {
    id: 9001,
    refund_amount: 24900,
    currency: "ZAR",
    status: "awaiting-merchant-feedback",
    resolution: null,
    transaction: { id: 9001001, reference: pack.reference, amount: 24900, currency: "ZAR" },
    transaction_reference: null,
  });
  assert.equal(dupOpen.statusCode, 200, dupOpen.body);
  summary = await creditSummary(tenantId);
  assert.equal(summary.credits.frozen, "10000000");
  assert.equal(summary.credits.available, "10000000");

  const resolved = await sendWebhook("charge.dispute.resolve", {
    id: 9001,
    refund_amount: 0,
    currency: "ZAR",
    status: "resolved",
    resolution: "declined",
    transaction: { id: 9001001, reference: pack.reference, amount: 24900, currency: "ZAR" },
    transaction_reference: null,
  });
  assert.equal(resolved.statusCode, 200, resolved.body);
  assert.equal((resolved.json() as { processed: boolean }).processed, true);
  summary = await creditSummary(tenantId);
  assert.equal(summary.credits.frozen, "0");
  assert.equal(summary.credits.available, "20000000");
  assert.equal(summary.credits.purchasedAvailable, "10000000");
  const invoice = await invoiceDetail(tenantId, pack.invoiceId);
  assert.equal(invoice.status, "paid");
  assert.equal(invoice.creditNotes?.length, 0);
  const replay = await sendWebhook("charge.dispute.resolve", {
    id: 9001,
    refund_amount: 0,
    currency: "ZAR",
    status: "resolved",
    resolution: "declined",
    transaction: { id: 9001001, reference: pack.reference, amount: 24900, currency: "ZAR" },
    transaction_reference: null,
  });
  assert.equal(replay.statusCode, 200, replay.body);
  assert.equal((replay.json() as { duplicate: boolean }).duplicate, true);
  summary = await creditSummary(tenantId);
  assert.equal(summary.credits.available, "20000000");

  // Out-of-order resolve before create finalizes once and a late create never freezes.
  const tenant2 = `rf_ooo_${randomUUID()}`;
  const email2 = `rf-ooo-${randomUUID()}@kasitek.test`;
  await ensureOrg({ tenantId: tenant2, name: "Out of Order Dispute Org", email: email2 });
  const pack2 = await startPackCheckout(tenant2, email2);
  const earlyResolve = await sendWebhook("charge.dispute.resolve", {
    id: 9002,
    refund_amount: 24900,
    currency: "ZAR",
    status: "resolved",
    resolution: "auto-accepted",
    transaction: { id: 9002001, reference: pack2.reference, amount: 24900, currency: "ZAR" },
    transaction_reference: null,
  });
  assert.equal(earlyResolve.statusCode, 200, earlyResolve.body);
  const invoice2 = await invoiceDetail(tenant2, pack2.invoiceId);
  assert.equal(invoice2.status, "refunded");
  assert.equal(invoice2.creditNotes?.length, 1);
  assert.equal(invoice2.creditNotes?.[0]?.kind, "dispute");
  assert.equal(invoice2.creditNotes?.[0]?.totalMinor, "24900");
  const summary2 = await creditSummary(tenant2);
  assert.equal(summary2.credits.frozen, "0");
  assert.equal(summary2.credits.purchasedAvailable, "0");
  const lateCreate = await sendWebhook("charge.dispute.create", {
    id: 9002,
    refund_amount: 24900,
    currency: "ZAR",
    status: "awaiting-merchant-feedback",
    resolution: null,
    transaction: { id: 9002001, reference: pack2.reference, amount: 24900, currency: "ZAR" },
    transaction_reference: null,
  });
  assert.equal(lateCreate.statusCode, 200, lateCreate.body);
  const summary2After = await creditSummary(tenant2);
  assert.equal(summary2After.credits.frozen, "0");
  const invoice2After = await invoiceDetail(tenant2, pack2.invoiceId);
  assert.equal(invoice2After.creditNotes?.length, 1);
});

test("refund while frozen and dispute finalize never double subtract; consumed credits flag shortfall", { skip }, async () => {
  const tenantId = `rf_freeze_refund_${randomUUID()}`;
  const email = `rf-fr-${randomUUID()}@kasitek.test`;
  await ensureOrg({ tenantId, name: "Freeze Refund Org", email });
  const pack = await startPackCheckout(tenantId, email);
  const opened = await sendWebhook("charge.dispute.create", {
    id: 9101,
    refund_amount: 24900,
    currency: "ZAR",
    status: "awaiting-merchant-feedback",
    resolution: null,
    transaction: { id: 9101001, reference: pack.reference, amount: 24900, currency: "ZAR" },
    transaction_reference: null,
  });
  assert.equal(opened.statusCode, 200, opened.body);
  const partial = await refundWebhook({
    transactionReference: pack.reference,
    refundReference: "rf-freeze-1",
    amount: 10000,
  });
  assert.equal(partial.statusCode, 200, partial.body);
  let summary = await creditSummary(tenantId);
  assert.equal(summary.credits.purchasedAvailable, "0");
  assert.equal(summary.credits.frozen, "5983936");
  assert.equal(summary.credits.available, "1000000");
  let invoice = await invoiceDetail(tenantId, pack.invoiceId);
  assert.equal(invoice.status, "partially_refunded");
  assert.equal(invoice.creditNotes?.length, 1);
  assert.equal(invoice.creditNotes?.[0]?.totalMinor, "10000");

  const resolved = await sendWebhook("charge.dispute.resolve", {
    id: 9101,
    refund_amount: 24900,
    currency: "ZAR",
    status: "resolved",
    resolution: "auto-accepted",
    transaction: { id: 9101001, reference: pack.reference, amount: 24900, currency: "ZAR" },
    transaction_reference: null,
  });
  assert.equal(resolved.statusCode, 200, resolved.body);
  summary = await creditSummary(tenantId);
  assert.equal(summary.credits.purchasedAvailable, "0");
  assert.equal(summary.credits.frozen, "0");
  assert.equal(summary.credits.balance, "1000000");
  invoice = await invoiceDetail(tenantId, pack.invoiceId);
  assert.equal(invoice.status, "refunded");
  assert.equal(invoice.creditNotes?.length, 2);
  assert.deepEqual(
    invoice.creditNotes?.map((note) => note.totalMinor),
    ["10000", "14900"],
  );
  assert.equal(
    invoice.creditNotes?.reduce((sum, note) => sum + BigInt(note.totalMinor), 0n),
    24900n,
  );
  const duplicateResolve = await sendWebhook("charge.dispute.resolve", {
    id: 9101,
    refund_amount: 24900,
    currency: "ZAR",
    status: "resolved",
    resolution: "auto-accepted",
    transaction: { id: 9101001, reference: pack.reference, amount: 24900, currency: "ZAR" },
    transaction_reference: null,
  });
  assert.equal(duplicateResolve.statusCode, 200, duplicateResolve.body);
  const duplicateRefund = await refundWebhook({
    transactionReference: pack.reference,
    refundReference: "rf-freeze-1",
    amount: 10000,
  });
  assert.equal(duplicateRefund.statusCode, 200, duplicateRefund.body);
  summary = await creditSummary(tenantId);
  assert.equal(summary.credits.purchasedAvailable, "0");
  assert.equal(summary.credits.balance, "1000000");
  invoice = await invoiceDetail(tenantId, pack.invoiceId);
  assert.equal(invoice.creditNotes?.length, 2);
  const grantRow = await pool.query<{ remaining: string; frozen: string; reversed: string }>(
    `SELECT g.remaining::text, g.frozen::text, g.reversed::text
       FROM billing.credit_grants g
       JOIN billing.credit_accounts c ON c.id=g.account_id
      WHERE c.billing_account_id=$1 AND g.source='PURCHASE'`,
    [await ensureAccountIdForTenant(tenantId)],
  );
  assert.equal(grantRow.rows[0]?.remaining, "0");
  assert.equal(grantRow.rows[0]?.frozen, "0");
  assert.equal(grantRow.rows[0]?.reversed, "10000000");

  // Consumed-credit shortfall on full refund.
  const shortTenant = `rf_short_${randomUUID()}`;
  const shortEmail = `rf-short-${randomUUID()}@kasitek.test`;
  const shortAccount = await ensureOrg({ tenantId: shortTenant, name: "Shortfall Org", email: shortEmail });
  const shortPack = await startPackCheckout(shortTenant, shortEmail);
  const usage = await productRequest("growth", "POST", "/internal/usage", {
    tenantId: shortTenant,
    meterKey: "growth_ai_cost",
    quantity: "3000000",
    idempotencyKey: `short-usage-${shortTenant}`,
  });
  assert.equal(usage.statusCode, 200, usage.body);
  assert.equal((usage.json() as { creditsCharged: string }).creditsCharged, "3000000");
  const refund = await refundWebhook({
    transactionReference: shortPack.reference,
    refundReference: "rf-short-full",
    amount: 24900,
  });
  assert.equal(refund.statusCode, 200, refund.body);
  const shortSummary = await creditSummary(shortTenant);
  assert.equal(shortSummary.credits.purchasedAvailable, "0");
  assert.equal(shortSummary.credits.balance, "0");
  const issues = await reconciliationIssues(shortAccount);
  const consumed = issues.find((issue) => issue.issueType === "credit_pack_refund_consumed_credits");
  assert.ok(consumed);
  assert.equal(consumed?.details.consumedMicroUsd, "2000000");
  assert.equal(consumed?.details.revokedMicroUsd, "8000000");
});

async function ensureAccountIdForTenant(tenantId: string): Promise<string> {
  const result = await pool.query<{ billing_account_id: string }>(
    `SELECT billing_account_id FROM billing.account_links
      WHERE product='growth' AND tenant_id=$1`,
    [tenantId],
  );
  assert.ok(result.rows[0]?.billing_account_id);
  return result.rows[0]!.billing_account_id;
}

test("audited operator dispute resolution releases or finalizes idempotently", { skip }, async () => {
  const tenantId = `rf_op_${randomUUID()}`;
  const email = `rf-op-${randomUUID()}@kasitek.test`;
  const accountId = await ensureOrg({ tenantId, name: "Operator Dispute Org", email });
  const pack = await startPackCheckout(tenantId, email);
  const opened = await sendWebhook("charge.dispute.create", {
    id: 9201,
    refund_amount: 24900,
    currency: "ZAR",
    status: "awaiting-merchant-feedback",
    resolution: null,
    transaction: { id: 9201001, reference: pack.reference, amount: 24900, currency: "ZAR" },
    transaction_reference: null,
  });
  assert.equal(opened.statusCode, 200, opened.body);
  const list = await adminRequest("GET", `/admin/disputes?accountId=${accountId}&status=open`);
  assert.equal(list.statusCode, 200, list.body);
  const disputes = (
    list.json() as {
      disputes: Array<{ id: string; providerDisputeId: string; frozenMicroUsd: string }>;
    }
  ).disputes;
  assert.equal(disputes.length, 1);
  assert.equal(disputes[0]?.providerDisputeId, "9201");
  assert.equal(disputes[0]?.frozenMicroUsd, "10000000");
  const release = await adminRequest(
    "POST",
    `/admin/disputes/${disputes[0]!.id}/resolve`,
    { outcome: "release", reason: "Evidence accepted" },
  );
  assert.equal(release.statusCode, 200, release.body);
  assert.equal((release.json() as { dispute: { status: string } }).dispute.status, "released");
  const releaseReplay = await adminRequest(
    "POST",
    `/admin/disputes/${disputes[0]!.id}/resolve`,
    { outcome: "release", reason: "Evidence accepted" },
  );
  assert.equal(releaseReplay.statusCode, 200, releaseReplay.body);
  assert.equal((releaseReplay.json() as { replayed: boolean }).replayed, true);
  let summary = await creditSummary(tenantId);
  assert.equal(summary.credits.frozen, "0");
  assert.equal(summary.credits.purchasedAvailable, "10000000");

  const opened2 = await sendWebhook("charge.dispute.create", {
    id: 9202,
    refund_amount: 24900,
    currency: "ZAR",
    status: "awaiting-merchant-feedback",
    resolution: null,
    transaction: { id: 9202001, reference: pack.reference, amount: 24900, currency: "ZAR" },
    transaction_reference: null,
  });
  assert.equal(opened2.statusCode, 200, opened2.body);
  const list2 = await adminRequest("GET", `/admin/disputes?accountId=${accountId}&status=open`);
  const dispute2 = (
    list2.json() as { disputes: Array<{ id: string }> }
  ).disputes.find((item) => item.id !== disputes[0]!.id);
  assert.ok(dispute2);
  const finalize = await adminRequest(
    "POST",
    `/admin/disputes/${dispute2!.id}/resolve`,
    { outcome: "finalize", reason: "Chargeback accepted" },
  );
  assert.equal(finalize.statusCode, 200, finalize.body);
  assert.equal((finalize.json() as { dispute: { status: string } }).dispute.status, "finalized");
  const finalizeReplay = await adminRequest(
    "POST",
    `/admin/disputes/${dispute2!.id}/resolve`,
    { outcome: "finalize", reason: "Chargeback accepted" },
  );
  assert.equal(finalizeReplay.statusCode, 200, finalizeReplay.body);
  assert.equal((finalizeReplay.json() as { replayed: boolean }).replayed, true);
  const conflict = await adminRequest(
    "POST",
    `/admin/disputes/${dispute2!.id}/resolve`,
    { outcome: "release", reason: "Conflicting outcome" },
  );
  assert.equal(conflict.statusCode, 409, conflict.body);
  summary = await creditSummary(tenantId);
  assert.equal(summary.credits.frozen, "0");
  assert.equal(summary.credits.purchasedAvailable, "0");
  const invoice = await invoiceDetail(tenantId, pack.invoiceId);
  assert.equal(invoice.status, "refunded");
  assert.equal(invoice.creditNotes?.length, 1);
  const audit = await adminRequest("GET", "/admin/audit");
  assert.equal(audit.statusCode, 200, audit.body);
  const entries = (audit.json() as {
    audit: Array<{ action: string; resource_type: string; resource_id: string; actor_id: string; details: Record<string, unknown> }>;
  }).audit.filter((row) => row.action === "dispute.resolve" && row.actor_id === "admin-refund-test");
  assert.equal(entries.length >= 2, true);
  assert.equal(entries.some((row) => row.details.outcome === "release"), true);
  assert.equal(entries.some((row) => row.details.outcome === "finalize"), true);
});

test("concurrent duplicate refund deliveries reverse once under the charge lock", { skip }, async () => {
  const tenantId = `rf_conc_${randomUUID()}`;
  const email = `rf-conc-${randomUUID()}@kasitek.test`;
  await ensureOrg({ tenantId, name: "Concurrent Refund Org", email });
  const pack = await startPackCheckout(tenantId, email);
  const [a, b] = await Promise.all([
    refundWebhook({
      transactionReference: pack.reference,
      refundReference: "rf-concurrent",
      amount: 10000,
      eventId: "evt-concurrent-a",
    }),
    refundWebhook({
      transactionReference: pack.reference,
      refundReference: "rf-concurrent",
      amount: 10000,
      eventId: "evt-concurrent-b",
    }),
  ]);
  assert.equal(a.statusCode, 200, a.body);
  assert.equal(b.statusCode, 200, b.body);
  const summary = await creditSummary(tenantId);
  assert.equal(summary.credits.purchasedAvailable, "5983936");
  const invoice = await invoiceDetail(tenantId, pack.invoiceId);
  assert.equal(invoice.creditNotes?.length, 1);
  const ledger = await pool.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM billing.credit_ledger
      WHERE idempotency_key LIKE 'adjustment:refund:paystack:rf-concurrent:%'`,
  );
  assert.equal(ledger.rows[0]?.count, "1");
});

test("refund while partially frozen preserves the remaining disputed freeze", { skip }, async () => {
  const tenantId = `rf_pf_${randomUUID()}`;
  const email = `rf-pf-${randomUUID()}@kasitek.test`;
  await ensureOrg({ tenantId, name: "Partial Freeze Refund Org", email });
  const pack = await startPackCheckout(tenantId, email);
  const opened = await sendWebhook("charge.dispute.create", {
    id: 9301,
    refund_amount: 10000,
    currency: "ZAR",
    status: "awaiting-merchant-feedback",
    resolution: null,
    transaction: { id: 9301001, reference: pack.reference, amount: 24900, currency: "ZAR" },
    transaction_reference: null,
  });
  assert.equal(opened.statusCode, 200, opened.body);
  let summary = await creditSummary(tenantId);
  assert.equal(summary.credits.frozen, "4016064");
  assert.equal(summary.credits.available, "6983936");
  const partial = await refundWebhook({
    transactionReference: pack.reference,
    refundReference: "rf-partial-freeze-1",
    amount: 5000,
  });
  assert.equal(partial.statusCode, 200, partial.body);
  summary = await creditSummary(tenantId);
  assert.equal(summary.credits.balance, "8991968");
  assert.equal(summary.credits.frozen, "4016064");
  assert.equal(summary.credits.available, "4975904");
  const over = await productRequest("growth", "POST", "/internal/credits/reserve", {
    tenantId,
    amountMicroUsd: "4975905",
    idempotencyKey: `partial-freeze-over-${tenantId}`,
  });
  assert.equal(over.statusCode, 200, over.body);
  assert.equal((over.json() as { reserved: boolean; rejectionReason: string }).reserved, false);
  assert.equal(
    (over.json() as { rejectionReason: string }).rejectionReason,
    "insufficient_balance",
  );
  const released = await sendWebhook("charge.dispute.resolve", {
    id: 9301,
    refund_amount: 0,
    currency: "ZAR",
    status: "resolved",
    resolution: "declined",
    transaction: { id: 9301001, reference: pack.reference, amount: 24900, currency: "ZAR" },
    transaction_reference: null,
  });
  assert.equal(released.statusCode, 200, released.body);
  summary = await creditSummary(tenantId);
  assert.equal(summary.credits.frozen, "0");
  assert.equal(summary.credits.available, "8991968");
  assert.equal(summary.credits.purchasedAvailable, "7991968");
  const invoice = await invoiceDetail(tenantId, pack.invoiceId);
  assert.equal(invoice.status, "partially_refunded");
  assert.equal(invoice.creditNotes?.length, 1);
  assert.equal(invoice.creditNotes?.[0]?.totalMinor, "5000");
});

test("open dispute freeze preserves an active reservation and settles it without touching frozen credits", { skip }, async () => {
  const tenantId = `rf_res_${randomUUID()}`;
  const email = `rf-res-${randomUUID()}@kasitek.test`;
  await ensureOrg({ tenantId, name: "Reservation Freeze Org", email });
  const pack = await startPackCheckout(tenantId, email);
  const reserve = await productRequest("growth", "POST", "/internal/credits/reserve", {
    tenantId,
    amountMicroUsd: "4000000",
    idempotencyKey: `reserve-before-freeze-${tenantId}`,
  });
  assert.equal(reserve.statusCode, 200, reserve.body);
  const reservationId = (reserve.json() as { reservationId: string }).reservationId;
  const opened = await sendWebhook("charge.dispute.create", {
    id: 9401,
    refund_amount: 24900,
    currency: "ZAR",
    status: "awaiting-merchant-feedback",
    resolution: null,
    transaction: { id: 9401001, reference: pack.reference, amount: 24900, currency: "ZAR" },
    transaction_reference: null,
  });
  assert.equal(opened.statusCode, 200, opened.body);
  let summary = await creditSummary(tenantId);
  assert.equal(summary.credits.balance, "11000000");
  assert.equal(summary.credits.reserved, "4000000");
  assert.equal(summary.credits.frozen, "7000000");
  assert.equal(summary.credits.available, "0");
  const settled = await productRequest(
    "growth",
    "POST",
    `/internal/credits/reservations/${reservationId}/settle`,
    { tenantId, actualMicroUsd: "4000000", meterKey: "growth_ai_cost" },
  );
  assert.equal(settled.statusCode, 200, settled.body);
  assert.equal((settled.json() as { chargedMicroUsd: string }).chargedMicroUsd, "4000000");
  assert.equal((settled.json() as { shortfallMicroUsd: string }).shortfallMicroUsd, "0");
  summary = await creditSummary(tenantId);
  assert.equal(summary.credits.balance, "7000000");
  assert.equal(summary.credits.reserved, "0");
  assert.equal(summary.credits.frozen, "7000000");
  assert.equal(summary.credits.available, "0");
  assert.equal(summary.credits.purchasedAvailable, "0");
  const released = await sendWebhook("charge.dispute.resolve", {
    id: 9401,
    refund_amount: 0,
    currency: "ZAR",
    status: "resolved",
    resolution: "declined",
    transaction: { id: 9401001, reference: pack.reference, amount: 24900, currency: "ZAR" },
    transaction_reference: null,
  });
  assert.equal(released.statusCode, 200, released.body);
  summary = await creditSummary(tenantId);
  assert.equal(summary.credits.frozen, "0");
  assert.equal(summary.credits.available, "7000000");
  assert.equal(summary.credits.purchasedAvailable, "7000000");
  // The delivered settlement consumed $3 of the disputed pack credits while
  // the remainder stayed frozen.
  const settlementIssues = await reconciliationIssues(
    await ensureAccountIdForTenant(tenantId),
  );
  const settlementShortfall = settlementIssues.find(
    (issue) => issue.issueType === "credit_pack_dispute_consumed_credits",
  );
  assert.ok(settlementShortfall);
  assert.equal(settlementShortfall.details.consumedMicroUsd, "3000000");
  assert.equal(settlementShortfall.details.frozenMicroUsd, "7000000");
});

test("released reservation credits refreeze to the open dispute while preserving unrelated promo", { skip }, async () => {
  const tenantId = `rf_rel_${randomUUID()}`;
  const email = `rf-rel-${randomUUID()}@kasitek.test`;
  const accountId = await ensureOrg({ tenantId, name: "Released Freeze Org", email });
  const pack = await startPackCheckout(tenantId, email);
  const reserve = await productRequest("growth", "POST", "/internal/credits/reserve", {
    tenantId,
    amountMicroUsd: "4000000",
    idempotencyKey: `release-hold-${tenantId}`,
  });
  assert.equal(reserve.statusCode, 200, reserve.body);
  const reservationId = (reserve.json() as { reservationId: string }).reservationId;
  const opened = await openDisputeWebhook(pack.reference, 9501);
  assert.equal(opened.statusCode, 200, opened.body);
  let summary = await creditSummary(tenantId);
  assert.equal(summary.credits.balance, "11000000");
  assert.equal(summary.credits.reserved, "4000000");
  assert.equal(summary.credits.frozen, "7000000");
  assert.equal(summary.credits.available, "0");

  const release = await productRequest(
    "growth",
    "POST",
    `/internal/credits/reservations/${reservationId}/release`,
    { tenantId, reason: "Request canceled" },
  );
  assert.equal(release.statusCode, 200, release.body);
  summary = await creditSummary(tenantId);
  assert.equal(summary.credits.balance, "11000000");
  assert.equal(summary.credits.reserved, "0");
  assert.equal(summary.credits.frozen, "10000000");
  assert.equal(summary.credits.available, "1000000");
  assert.equal(summary.credits.purchasedAvailable, "0");
  assert.equal(summary.credits.expiringAvailable, "1000000");
  const grants = await grantRowsForAccount(accountId);
  const packGrant = grants.find((grant) => grant.source === "PURCHASE");
  assert.equal(packGrant?.remaining, "10000000");
  assert.equal(packGrant?.frozen, "10000000");
  for (const grant of grants.filter((row) => row.source !== "PURCHASE")) {
    assert.equal(grant.frozen, "0");
  }
  const over = await productRequest("growth", "POST", "/internal/credits/reserve", {
    tenantId,
    amountMicroUsd: "1000001",
    idempotencyKey: `release-over-${tenantId}`,
  });
  assert.equal(over.statusCode, 200, over.body);
  assert.equal((over.json() as { reserved: boolean }).reserved, false);
  assert.equal(
    (over.json() as { rejectionReason: string }).rejectionReason,
    "insufficient_balance",
  );

  const resolved = await resolveDisputeWebhook(pack.reference, 9501);
  assert.equal(resolved.statusCode, 200, resolved.body);
  summary = await creditSummary(tenantId);
  assert.equal(summary.credits.frozen, "0");
  assert.equal(summary.credits.available, "11000000");
  assert.equal(summary.credits.purchasedAvailable, "10000000");
});

test("partial reservation settlement refreezes remaining disputed credits and records consumed shortfall", { skip }, async () => {
  const tenantId = `rf_ps_${randomUUID()}`;
  const email = `rf-ps-${randomUUID()}@kasitek.test`;
  const accountId = await ensureOrg({ tenantId, name: "Partial Settlement Freeze Org", email });
  const pack = await startPackCheckout(tenantId, email);
  const reserve = await productRequest("growth", "POST", "/internal/credits/reserve", {
    tenantId,
    amountMicroUsd: "4000000",
    idempotencyKey: `partial-settle-hold-${tenantId}`,
  });
  assert.equal(reserve.statusCode, 200, reserve.body);
  const reservationId = (reserve.json() as { reservationId: string }).reservationId;
  const opened = await openDisputeWebhook(pack.reference, 9601);
  assert.equal(opened.statusCode, 200, opened.body);
  const settled = await productRequest(
    "growth",
    "POST",
    `/internal/credits/reservations/${reservationId}/settle`,
    { tenantId, actualMicroUsd: "2000000", meterKey: "growth_ai_cost" },
  );
  assert.equal(settled.statusCode, 200, settled.body);
  assert.equal((settled.json() as { chargedMicroUsd: string }).chargedMicroUsd, "2000000");
  assert.equal((settled.json() as { shortfallMicroUsd: string }).shortfallMicroUsd, "0");
  const summary = await creditSummary(tenantId);
  assert.equal(summary.credits.balance, "9000000");
  assert.equal(summary.credits.reserved, "0");
  assert.equal(summary.credits.frozen, "9000000");
  assert.equal(summary.credits.available, "0");
  assert.equal(summary.credits.purchasedAvailable, "0");
  assert.equal(summary.credits.expiringAvailable, "0");
  const grants = await grantRowsForAccount(accountId);
  const packGrant = grants.find((grant) => grant.source === "PURCHASE");
  assert.equal(packGrant?.remaining, "9000000");
  assert.equal(packGrant?.frozen, "9000000");
  const issues = await reconciliationIssues(accountId);
  const shortfall = issues.find(
    (issue) => issue.issueType === "credit_pack_dispute_consumed_credits",
  );
  assert.ok(shortfall);
  assert.equal(shortfall.details.consumedMicroUsd, "1000000");
  assert.equal(shortfall.details.targetFrozenMicroUsd, "10000000");
  assert.equal(shortfall.details.frozenMicroUsd, "9000000");
  const resolved = await resolveDisputeWebhook(pack.reference, 9601);
  assert.equal(resolved.statusCode, 200, resolved.body);
  const after = await creditSummary(tenantId);
  assert.equal(after.credits.frozen, "0");
  assert.equal(after.credits.available, "9000000");
  assert.equal(after.credits.purchasedAvailable, "9000000");
});

test("expired reservation refreezes disputed credits while the dispute remains open", { skip }, async () => {
  const tenantId = `rf_exp_${randomUUID()}`;
  const email = `rf-exp-${randomUUID()}@kasitek.test`;
  await ensureOrg({ tenantId, name: "Expired Freeze Org", email });
  const pack = await startPackCheckout(tenantId, email);
  const reserve = await productRequest("growth", "POST", "/internal/credits/reserve", {
    tenantId,
    amountMicroUsd: "4000000",
    idempotencyKey: `expire-hold-${tenantId}`,
  });
  assert.equal(reserve.statusCode, 200, reserve.body);
  const reservationId = (reserve.json() as { reservationId: string }).reservationId;
  const opened = await openDisputeWebhook(pack.reference, 9701);
  assert.equal(opened.statusCode, 200, opened.body);
  await pool.query(
    `UPDATE billing.credit_reservations
        SET expires_at=now() - interval '1 minute'
      WHERE id=$1`,
    [reservationId],
  );
  assert.equal(await expireCreditReservations(pool, 50), 1);
  let summary = await creditSummary(tenantId);
  assert.equal(summary.credits.reserved, "0");
  assert.equal(summary.credits.frozen, "10000000");
  assert.equal(summary.credits.available, "1000000");
  assert.equal(summary.credits.purchasedAvailable, "0");
  const resolved = await resolveDisputeWebhook(pack.reference, 9701);
  assert.equal(resolved.statusCode, 200, resolved.body);
  summary = await creditSummary(tenantId);
  assert.equal(summary.credits.frozen, "0");
  assert.equal(summary.credits.available, "11000000");
  assert.equal(summary.credits.purchasedAvailable, "10000000");
});

test("multiple pending holds refreeze disputed credits incrementally as each hold releases", { skip }, async () => {
  const tenantId = `rf_mh_${randomUUID()}`;
  const email = `rf-mh-${randomUUID()}@kasitek.test`;
  const accountId = await ensureOrg({ tenantId, name: "Multiple Holds Org", email });
  const pack = await startPackCheckout(tenantId, email);
  const holdA = await productRequest("growth", "POST", "/internal/credits/reserve", {
    tenantId,
    amountMicroUsd: "2000000",
    idempotencyKey: `multi-hold-a-${tenantId}`,
  });
  const holdB = await productRequest("growth", "POST", "/internal/credits/reserve", {
    tenantId,
    amountMicroUsd: "2000000",
    idempotencyKey: `multi-hold-b-${tenantId}`,
  });
  assert.equal(holdA.statusCode, 200, holdA.body);
  assert.equal(holdB.statusCode, 200, holdB.body);
  const opened = await openDisputeWebhook(pack.reference, 9801);
  assert.equal(opened.statusCode, 200, opened.body);
  let summary = await creditSummary(tenantId);
  assert.equal(summary.credits.reserved, "4000000");
  assert.equal(summary.credits.frozen, "7000000");
  assert.equal(summary.credits.available, "0");
  const firstRelease = await productRequest(
    "growth",
    "POST",
    `/internal/credits/reservations/${(holdA.json() as { reservationId: string }).reservationId}/release`,
    { tenantId },
  );
  assert.equal(firstRelease.statusCode, 200, firstRelease.body);
  summary = await creditSummary(tenantId);
  assert.equal(summary.credits.reserved, "2000000");
  assert.equal(summary.credits.frozen, "9000000");
  assert.equal(summary.credits.available, "0");
  assert.equal(summary.credits.purchasedAvailable, "1000000");
  const packGrant = (await grantRowsForAccount(accountId)).find(
    (grant) => grant.source === "PURCHASE",
  );
  assert.equal(packGrant?.frozen, "9000000");
  const secondRelease = await productRequest(
    "growth",
    "POST",
    `/internal/credits/reservations/${(holdB.json() as { reservationId: string }).reservationId}/release`,
    { tenantId },
  );
  assert.equal(secondRelease.statusCode, 200, secondRelease.body);
  summary = await creditSummary(tenantId);
  assert.equal(summary.credits.reserved, "0");
  assert.equal(summary.credits.frozen, "10000000");
  assert.equal(summary.credits.available, "1000000");
  assert.equal(summary.credits.purchasedAvailable, "0");
});

test("concurrent reservation release and dispute open reconcile without deadlock or double freeze", { skip }, async () => {
  const tenantId = `rf_cc_${randomUUID()}`;
  const email = `rf-cc-${randomUUID()}@kasitek.test`;
  await ensureOrg({ tenantId, name: "Concurrent Release Freeze Org", email });
  const pack = await startPackCheckout(tenantId, email);
  const reserve = await productRequest("growth", "POST", "/internal/credits/reserve", {
    tenantId,
    amountMicroUsd: "4000000",
    idempotencyKey: `concurrent-release-hold-${tenantId}`,
  });
  assert.equal(reserve.statusCode, 200, reserve.body);
  const reservationId = (reserve.json() as { reservationId: string }).reservationId;
  const [release, opened] = await Promise.all([
    productRequest(
      "growth",
      "POST",
      `/internal/credits/reservations/${reservationId}/release`,
      { tenantId, reason: "Concurrent cancel" },
    ),
    openDisputeWebhook(pack.reference, 9901),
  ]);
  assert.equal(release.statusCode, 200, release.body);
  assert.equal(opened.statusCode, 200, opened.body);
  let summary = await creditSummary(tenantId);
  assert.equal(summary.credits.balance, "11000000");
  assert.equal(summary.credits.reserved, "0");
  assert.equal(summary.credits.frozen, "10000000");
  assert.equal(summary.credits.available, "1000000");
  const freezeTotal = await pool.query<{ total: string }>(
    `SELECT COALESCE(SUM(f.frozen_micro_usd),0)::text AS total
       FROM billing.payment_dispute_freezes f
       JOIN billing.payment_disputes d ON d.id=f.dispute_id
      WHERE d.charge_reference=$1 AND d.status='open'`,
    [pack.reference],
  );
  assert.equal(freezeTotal.rows[0]?.total, "10000000");
  const resolved = await resolveDisputeWebhook(pack.reference, 9901);
  assert.equal(resolved.statusCode, 200, resolved.body);
  summary = await creditSummary(tenantId);
  assert.equal(summary.credits.frozen, "0");
  assert.equal(summary.credits.available, "11000000");
});

test("resolving one overlapping open dispute keeps credits frozen for the remaining dispute", { skip }, async () => {
  const tenantId = `rf_ov_${randomUUID()}`;
  const email = `rf-ov-${randomUUID()}@kasitek.test`;
  const accountId = await ensureOrg({ tenantId, name: "Overlapping Dispute Org", email });
  const pack = await startPackCheckout(tenantId, email);
  const first = await openDisputeWebhook(pack.reference, 10001);
  const second = await openDisputeWebhook(pack.reference, 10002);
  assert.equal(first.statusCode, 200, first.body);
  assert.equal(second.statusCode, 200, second.body);
  let summary = await creditSummary(tenantId);
  assert.equal(summary.credits.frozen, "10000000");
  assert.equal(summary.credits.available, "1000000");
  const firstResolve = await resolveDisputeWebhook(pack.reference, 10001);
  assert.equal(firstResolve.statusCode, 200, firstResolve.body);
  summary = await creditSummary(tenantId);
  assert.equal(summary.credits.frozen, "10000000");
  assert.equal(summary.credits.available, "1000000");
  assert.equal(summary.credits.purchasedAvailable, "0");
  const openList = await adminRequest(
    "GET",
    `/admin/disputes?accountId=${accountId}&status=open`,
  );
  assert.equal(openList.statusCode, 200, openList.body);
  const openDisputes = (
    openList.json() as {
      disputes: Array<{ providerDisputeId: string; frozenMicroUsd: string }>;
    }
  ).disputes;
  assert.equal(openDisputes.length, 1);
  assert.equal(openDisputes[0]?.providerDisputeId, "10002");
  assert.equal(openDisputes[0]?.frozenMicroUsd, "10000000");
  const secondResolve = await resolveDisputeWebhook(pack.reference, 10002);
  assert.equal(secondResolve.statusCode, 200, secondResolve.body);
  summary = await creditSummary(tenantId);
  assert.equal(summary.credits.frozen, "0");
  assert.equal(summary.credits.available, "11000000");
  assert.equal(summary.credits.purchasedAvailable, "10000000");
});

test("top-up grants and balance adjustments reconcile freeze capacity without freezing unrelated credits", { skip }, async () => {
  const tenantId = `rf_adj_${randomUUID()}`;
  const email = `rf-adj-${randomUUID()}@kasitek.test`;
  const accountId = await ensureOrg({ tenantId, name: "Adjustment Freeze Org", email });
  const pack = await startPackCheckout(tenantId, email);
  const reserve = await productRequest("growth", "POST", "/internal/credits/reserve", {
    tenantId,
    amountMicroUsd: "4000000",
    idempotencyKey: `adjust-hold-${tenantId}`,
  });
  assert.equal(reserve.statusCode, 200, reserve.body);
  const reservationId = (reserve.json() as { reservationId: string }).reservationId;
  const opened = await openDisputeWebhook(pack.reference, 10101);
  assert.equal(opened.statusCode, 200, opened.body);
  const topup = await adminRequest("POST", `/admin/accounts/${accountId}/credits/grant`, {
    product: "kasitek",
    source: "PURCHASE",
    amount: "2000000",
    idempotencyKey: `adjust-topup-${tenantId}`,
  });
  assert.equal(topup.statusCode, 200, topup.body);
  let summary = await creditSummary(tenantId);
  assert.equal(summary.credits.balance, "13000000");
  assert.equal(summary.credits.reserved, "4000000");
  assert.equal(summary.credits.frozen, "9000000");
  assert.equal(summary.credits.available, "0");
  assert.equal(summary.credits.purchasedAvailable, "3000000");
  const grants = await grantRowsForAccount(accountId);
  const originalPack = grants.find(
    (grant) => grant.source === "PURCHASE" && grant.amount === "10000000",
  );
  const topupGrant = grants.find((grant) => grant.amount === "2000000");
  assert.equal(originalPack?.frozen, "9000000");
  assert.equal(topupGrant?.frozen, "0");

  const release = await productRequest(
    "growth",
    "POST",
    `/internal/credits/reservations/${reservationId}/release`,
    { tenantId },
  );
  assert.equal(release.statusCode, 200, release.body);
  summary = await creditSummary(tenantId);
  assert.equal(summary.credits.balance, "13000000");
  assert.equal(summary.credits.reserved, "0");
  assert.equal(summary.credits.frozen, "10000000");
  assert.equal(summary.credits.available, "3000000");
  assert.equal(summary.credits.purchasedAvailable, "2000000");
  assert.equal(summary.credits.expiringAvailable, "1000000");

  const lower = await adminRequest(
    "POST",
    `/admin/tenants/growth/${tenantId}/credits/balance`,
    {
      targetBalance: "6000000",
      reason: "Lower balance while dispute open",
      idempotencyKey: `adjust-lower-${tenantId}`,
    },
  );
  assert.equal(lower.statusCode, 200, lower.body);
  summary = await creditSummary(tenantId);
  assert.equal(summary.credits.balance, "6000000");
  assert.equal(summary.credits.frozen, "6000000");
  assert.equal(summary.credits.available, "0");
  const loweredPack = (await grantRowsForAccount(accountId)).find(
    (grant) => grant.source === "PURCHASE" && grant.amount === "10000000",
  );
  assert.equal(loweredPack?.frozen, "6000000");

  const restore = await adminRequest(
    "POST",
    `/admin/tenants/growth/${tenantId}/credits/balance`,
    {
      targetBalance: "13000000",
      reason: "Restore balance while dispute open",
      idempotencyKey: `adjust-restore-${tenantId}`,
    },
  );
  assert.equal(restore.statusCode, 200, restore.body);
  summary = await creditSummary(tenantId);
  assert.equal(summary.credits.balance, "13000000");
  assert.equal(summary.credits.frozen, "10000000");
  assert.equal(summary.credits.available, "3000000");
  const resolved = await resolveDisputeWebhook(pack.reference, 10101);
  assert.equal(resolved.statusCode, 200, resolved.body);
  summary = await creditSummary(tenantId);
  assert.equal(summary.credits.frozen, "0");
  assert.equal(summary.credits.available, "13000000");
  assert.equal(summary.credits.purchasedAvailable, "12000000");
});

test("credit notes split tax with exact cumulative integer rounding", { skip }, async () => {
  const tenantId = `rf_tax_${randomUUID()}`;
  const email = `rf-tax-${randomUUID()}@kasitek.test`;
  await ensureOrg({ tenantId, name: "Tax Credit Note Org", email });
  const key = `tax-pack-${randomUUID().slice(0, 8)}`;
  const created = await adminRequest("POST", "/admin/credit-packs", {
    key,
    name: "Tax Test Pack",
    amountMinor: "10000",
    taxInclusive: false,
    taxRateBps: 1500,
    creditsMicroUsd: "10000000",
  });
  assert.equal(created.statusCode, 200, created.body);
  const pack = await startPackCheckout(tenantId, email, key);
  const invoiceBefore = await invoiceDetail(tenantId, pack.invoiceId);
  assert.equal(invoiceBefore.subtotalMinor, "10000");
  assert.equal(invoiceBefore.taxMinor, "1500");
  assert.equal(invoiceBefore.totalMinor, "11500");
  const first = await refundWebhook({
    transactionReference: pack.reference,
    refundReference: "rf-tax-1",
    amount: 5750,
  });
  assert.equal(first.statusCode, 200, first.body);
  let invoice = await invoiceDetail(tenantId, pack.invoiceId);
  assert.equal(invoice.creditNotes?.[0]?.subtotalMinor, "5000");
  assert.equal(invoice.creditNotes?.[0]?.taxMinor, "750");
  assert.equal(invoice.creditNotes?.[0]?.totalMinor, "5750");
  const second = await refundWebhook({
    transactionReference: pack.reference,
    refundReference: "rf-tax-2",
    amount: 5750,
  });
  assert.equal(second.statusCode, 200, second.body);
  invoice = await invoiceDetail(tenantId, pack.invoiceId);
  assert.equal(invoice.status, "refunded");
  assert.equal(invoice.creditNotes?.length, 2);
  assert.equal(invoice.creditNotes?.[1]?.subtotalMinor, "5000");
  assert.equal(invoice.creditNotes?.[1]?.taxMinor, "750");
  assert.equal(
    invoice.creditNotes?.reduce((sum, note) => sum + BigInt(note.subtotalMinor), 0n),
    10000n,
  );
  assert.equal(
    invoice.creditNotes?.reduce((sum, note) => sum + BigInt(note.taxMinor), 0n),
    1500n,
  );
});
