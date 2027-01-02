import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import pg from "pg";
import type { FastifyInstance } from "fastify";
import {
  BILLING_AUTHORITY_HEADER,
  createBillingAuthority,
} from "@kasitek-labs/server-support/billing-authority";
import { createAdminAuthority } from "@kasitek-labs/server-support/admin-authority";
import type {
  BillingInvoicePdf,
  BillingInvoiceResendResult,
  BillingInvoiceSummary,
} from "@kasitek-labs/contracts";
import { buildApi } from "../src/api.js";
import { loadConfig, type BillingConfig } from "../src/config.js";
import { createPool, transaction } from "../src/db.js";
import { migrate } from "../src/migrate-main.js";
import { seed } from "../src/seed-main.js";
import { debitCreditsTx, grantCredits } from "../src/credits.js";
import { renderInvoicePdf } from "../src/invoice-pdf.js";
import {
  enqueueBalanceNotifications,
  enqueueNotificationTx,
  processNotificationOutbox,
  type NotificationRow,
} from "../src/notifications.js";
import {
  applyDueScheduledDowngrades,
  expireTrialsAndGrace,
} from "../src/subscriptions.js";

const baseDatabaseUrl = process.env.BILLING_TEST_DATABASE_URL;
const skip = baseDatabaseUrl
  ? false
  : "Set BILLING_TEST_DATABASE_URL to the disposable invoice_mail_test database";

function databaseUrlFor(base: string, name: string): string {
  const [withoutQuery, ...queryParts] = base.split("?");
  const replaced = withoutQuery!.replace(/\/[^/]*$/, `/${name}`);
  return queryParts.length > 0 ? `${replaced}?${queryParts.join("?")}` : replaced;
}

const INTERNAL_SECRET = "invoice-mail-internal-secret-0000000000000000";
const SNAPSHOT_SECRET = "invoice-mail-snapshot-secret-0000000000000000";
const ADMIN_SECRET = "invoice-mail-admin-secret-00000000000000000000";
const PAYSTACK_SECRET = "sk_test_invoice_mail_fixture";
const MAIL_API_KEY = "invoice-mail-capture-key";

function fakeTransactionId(reference: string): number {
  let hash = 13;
  for (const char of reference) hash = (hash * 31 + char.charCodeAt(0)) % 1_000_000_000;
  return 300_000 + hash;
}

interface FakeTransaction {
  amount: number;
  currency: string;
  email: string;
  customer: string;
  subscription: string;
  status: string;
}

interface FakeSubscription {
  status: string;
  planCode: string;
  periodStart?: string;
  periodEnd?: string;
}

class FakePaystack {
  server!: Server;
  url!: string;
  transactions = new Map<string, FakeTransaction>();
  subscriptions = new Map<string, FakeSubscription>();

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
        customer: "CUS_TEST",
        subscription,
        status: "success",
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
      const state = this.subscriptions.get(id) ?? { status: "active", planCode: "PLN_KASITEK_STARTER" };
      return send(200, {
        status: true,
        data: {
          subscription_code: id,
          email_token: `TOK_${id}`,
          status: state.status,
          customer: { customer_code: "CUS_TEST", id: 987654 },
          plan: { plan_code: state.planCode },
          authorization: { authorization_code: "AUTH_TEST", reusable: true },
          next_payment_date:
            state.periodEnd ?? new Date(Date.now() + 30 * 86_400_000).toISOString(),
          ...(state.periodStart && state.periodEnd
            ? {
                most_recent_invoice: {
                  invoice_code: `INV_${id}`,
                  period_start: state.periodStart,
                  period_end: state.periodEnd,
                },
              }
            : {}),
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
      const body = JSON.parse(await this.body(request)) as { code: string };
      const current = this.subscriptions.get(body.code);
      if (current) current.status = "active";
      return send(200, { status: true, data: {} });
    }
    if (request.method === "POST" && url.pathname === "/subscription") {
      const body = JSON.parse(await this.body(request)) as {
        customer: string;
        plan: string;
        authorization?: string;
        start_date?: string;
      };
      const code = `SUB_RESUMED_${this.subscriptions.size + 1}_${randomUUID().slice(0, 6)}`;
      this.subscriptions.set(code, {
        status: "active",
        planCode: body.plan,
        periodStart: new Date().toISOString(),
        periodEnd: body.start_date ?? new Date(Date.now() + 30 * 86_400_000).toISOString(),
      });
      return send(200, {
        status: true,
        data: { subscription_code: code, status: "active" },
      });
    }
    return send(404, { status: false, message: `Unhandled ${request.method} ${url.pathname}` });
  }
}

class FakeMail {
  server!: Server;
  url!: string;
  requests: Array<{
    authorization: string;
    body: Record<string, unknown>;
    idempotencyKey: string | undefined;
  }> = [];
  deliveries: Array<{
    authorization: string;
    body: Record<string, unknown>;
    idempotencyKey: string | undefined;
  }> = [];
  failuresRemaining = 0;
  acceptThenDropRemaining = 0;
  delayMs = 0;
  private acceptedByKey = new Map<string, string>();

  async start(): Promise<void> {
    this.server = createServer((request, response) => void this.handle(request, response));
    await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
    const address = this.server.address();
    if (!address || typeof address === "string") throw new Error("Fake mail failed");
    this.url = `http://127.0.0.1:${address.port}/emails`;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  reset(): void {
    this.requests = [];
    this.deliveries = [];
    this.failuresRemaining = 0;
    this.acceptThenDropRemaining = 0;
    this.delayMs = 0;
    this.acceptedByKey.clear();
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString("utf8");
    let body: Record<string, unknown> = {};
    try {
      body = JSON.parse(raw || "{}") as Record<string, unknown>;
    } catch {
      // handled as bad request below
    }
    if (request.method !== "POST" || new URL(request.url ?? "/", "http://localhost").pathname !== "/emails") {
      response.writeHead(404, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: "Not found" }));
      return;
    }
    const authorization = String(request.headers.authorization ?? "");
    const idempotencyKey =
      typeof request.headers["idempotency-key"] === "string"
        ? request.headers["idempotency-key"]
        : undefined;
    const record = { authorization, body, idempotencyKey };
    this.requests.push(record);
    if (this.delayMs > 0)
      await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    if (this.failuresRemaining > 0) {
      this.failuresRemaining--;
      response.writeHead(503, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: "capture outage" }));
      return;
    }
    if (idempotencyKey && this.acceptedByKey.has(idempotencyKey)) {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ id: this.acceptedByKey.get(idempotencyKey) }));
      return;
    }
    this.deliveries.push(record);
    const id = `local-capture-${this.deliveries.length}`;
    if (idempotencyKey) this.acceptedByKey.set(idempotencyKey, id);
    if (this.acceptThenDropRemaining > 0) {
      this.acceptThenDropRemaining--;
      response.destroy();
      return;
    }
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ id }));
  }
}

let pool: pg.Pool;
let app: FastifyInstance;
let config: BillingConfig;
let paystack: FakePaystack;
let mail: FakeMail;
let admin: pg.Client;
let databaseName: string;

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

function adminHeaders(method: string, path: string, body = "", role = "owner"): Record<string, string> {
  return {
    "x-kasitek-admin-authority": createAdminAuthority({
      secret: ADMIN_SECRET,
      audience: "billing",
      method,
      path: path.split("?")[0]!,
      body,
      actor: { id: "invoice-mail-admin", role },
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
    headers: adminHeaders(method, url, raw),
    payload: raw || undefined,
  });
}

async function ensureOrg(input: {
  tenantId: string;
  name: string;
  email: string;
  product?: string;
  payerOrganizationId?: string;
}): Promise<string> {
  const res = await productRequest(input.product ?? "growth", "POST", "/internal/accounts/ensure", {
    tenantId: input.tenantId,
    name: input.name,
    billingEmail: input.email,
    ownerIssuer: "https://id.kasitek.test",
    ownerSubject: `usr_${randomUUID()}`,
    payerOrganizationId: input.payerOrganizationId ?? `core_${input.tenantId}`,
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
    const versionId = (detail.json() as { versions: Array<{ versionId: string }> }).versions[0]!.versionId;
    const upd = await adminRequest("PUT", `/admin/plan-versions/${versionId}`, {
      paystackPlanCode: code,
    });
    assert.equal(upd.statusCode, 200, upd.body);
    const pub = await adminRequest("POST", `/admin/plan-versions/${versionId}/publish`, {});
    assert.equal(pub.statusCode, 200, pub.body);
  }
}

async function startCheckout(
  tenantId: string,
  planKey: string,
  email: string,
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

async function enableCreditTopups(tenantId: string, reason: string): Promise<void> {
  const grant = await adminRequest(
    "POST",
    `/admin/tenants/growth/${encodeURIComponent(tenantId)}/grants`,
    {
      key: "platform.feature.credit_topups",
      value: true,
      reason,
    },
  );
  assert.equal(grant.statusCode, 200, grant.body);
}

async function startPackCheckout(
  tenantId: string,
  email: string,
): Promise<{ reference: string; invoiceId: string }> {
  const chk = await productRequest("growth", "POST", "/internal/checkout/credit-pack", {
    tenantId,
    packKey: "kasitek-credits-10usd",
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

async function invoiceDetail(
  product: string,
  tenantId: string,
  invoiceId: string,
): Promise<BillingInvoiceSummary> {
  const url = `/internal/invoices/${encodeURIComponent(invoiceId)}?product=${product}&tenantId=${encodeURIComponent(tenantId)}`;
  const res = await productRequest(product, "GET", url);
  assert.equal(res.statusCode, 200, res.body);
  return (res.json() as { invoice: BillingInvoiceSummary }).invoice;
}

async function invoicePdf(
  product: string,
  tenantId: string,
  invoiceId: string,
): Promise<{ pdf: Buffer; file: BillingInvoicePdf }> {
  const url = `/internal/invoices/${encodeURIComponent(invoiceId)}/pdf?product=${product}&tenantId=${encodeURIComponent(tenantId)}`;
  const res = await productRequest(product, "GET", url);
  assert.equal(res.statusCode, 200, res.body);
  const file = res.json() as BillingInvoicePdf;
  assert.equal(file.contentType, "application/pdf");
  return { pdf: Buffer.from(file.base64, "base64"), file };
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

async function notifications(accountId: string, kind?: string): Promise<NotificationRow[]> {
  const result = await pool.query<NotificationRow>(
    `SELECT id, billing_account_id, event_key, recipient, channel, kind, payload,
            status, attempts, next_attempt_at, last_error, provider_message_id,
            sent_at, created_at, updated_at
       FROM billing.notifications
      WHERE billing_account_id=$1
        AND ($2::text IS NULL OR kind=$2)
      ORDER BY created_at, id`,
    [accountId, kind ?? null],
  );
  return result.rows;
}

async function deliver(now = new Date(Date.now() + 1000)) {
  return processNotificationOutbox(pool, config, { now, limit: 200 });
}

async function enqueueTestNotification(
  accountId: string,
  payload: Record<string, unknown> = {},
): Promise<string> {
  const result = await enqueueNotificationTx(pool, {
    billingAccountId: accountId,
    eventKey: `test:${randomUUID()}`,
    kind: "invoice_receipt",
    payload: {
      invoiceNumber: "KS-2027-000099",
      description: "Starter",
      totalMinor: "49900",
      subtotalMinor: "49900",
      taxMinor: "0",
      taxRateBps: "0",
      currency: "ZAR",
      ...payload,
    },
  });
  assert.ok(result);
  return result.id;
}

function textOf(delivery: { body: Record<string, unknown> }): string {
  return String(delivery.body.text ?? "");
}

before(async () => {
  if (!baseDatabaseUrl) return;
  admin = new pg.Client({ connectionString: baseDatabaseUrl });
  await admin.connect();
  databaseName = `invoice_mail_${randomBytes(5).toString("hex")}`;
  await admin.query(`CREATE DATABASE "${databaseName}"`);
  const databaseUrl = databaseUrlFor(baseDatabaseUrl, databaseName);

  await migrate(databaseUrl);
  await seed(databaseUrl);

  paystack = new FakePaystack();
  await paystack.start();
  mail = new FakeMail();
  await mail.start();
  pool = createPool(databaseUrl);
  config = loadConfig({
    BILLING_DATABASE_URL: databaseUrl,
    BILLING_ENVIRONMENT: "sandbox",
    BILLING_INTERNAL_SECRET: INTERNAL_SECRET,
    BILLING_SNAPSHOT_SECRET: SNAPSHOT_SECRET,
    KASITEK_ADMIN_SERVICE_SECRET: ADMIN_SECRET,
    BILLING_RETURN_ORIGINS: "https://app.kasitek.test",
    BILLING_APP_URL: "https://app.kasitek.test",
    BILLING_ISSUER_NAME: "KasiTek Test Issuer",
    BILLING_ISSUER_ADDRESS: "1 Test Street|Cape Town|8001",
    BILLING_ISSUER_TAX_ID: "VAT-TEST-123",
    BILLING_ISSUER_EMAIL: "billing@kasitek.test",
    BILLING_ISSUER_WEBSITE: "https://kasitek.test",
    BILLING_LOW_BALANCE_MICRO_USD: "1500000",
    BILLING_NOTIFICATION_MAX_ATTEMPTS: "4",
    PAYSTACK_MODE: "test",
    PAYSTACK_TEST_SECRET_KEY: PAYSTACK_SECRET,
    PAYSTACK_API_BASE_URL: paystack.url,
    BILLING_FREE_PLAN_KEY: "kasitek-free",
    BILLING_TRIAL_PLAN_KEY: "kasitek-pro",
    BILLING_TRIAL_DAYS: "14",
    BILLING_TAX_RATE_BPS: "0",
    BILLING_PROMO_DAILY_MICRO_USD: "20000000",
    AUTH_RESEND_KEY: MAIL_API_KEY,
    RESEND_API_URL: mail.url,
    RESEND_FROM_EMAIL: "KasiTek Test <billing@kasitek.test>",
  });
  app = await buildApi(pool, config);
  await app.ready();
  await publishSeededPaidPlans();
});

after(async () => {
  await app?.close();
  await pool?.end();
  await paystack?.stop();
  await mail?.stop();
  if (admin && databaseName) {
    assert.match(databaseName, /^invoice_mail_[a-f0-9]{10}$/);
    await admin.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`).catch(() => undefined);
  }
  await admin?.end().catch(() => undefined);
});

test("invoice snapshot captures issuer, payer, tax, currency and remains immutable after contact edits", { skip }, async () => {
  await pool.query("DELETE FROM billing.notifications");
  const tenantId = `inv_${randomUUID()}`;
  const email = `invoice-${randomUUID()}@kasitek.test`;
  const accountId = await ensureOrg({
    tenantId,
    name: "Original Payer Org",
    email,
  });
  await pool.query(
    `UPDATE billing.accounts
        SET billing_address=$2::jsonb, vat_number=$3
      WHERE id=$1`,
    [
      accountId,
      JSON.stringify({
        line1: "12 Loop Street",
        city: "Cape Town",
        postalCode: "8001",
        country: "ZA",
      }),
      "CUSTOMER-VAT-999",
    ],
  );

  const checkout = await startCheckout(tenantId, "kasitek-starter", email);
  const invoice = await invoiceDetail("growth", tenantId, checkout.invoiceId);
  assert.match(invoice.invoiceNumber, /^KS-\d{4}-\d{6}$/);
  assert.equal(invoice.status, "paid");
  assert.ok(invoice.paidAt);
  assert.equal(invoice.currency, "ZAR");
  assert.equal(invoice.subtotalMinor, "49900");
  assert.equal(invoice.taxMinor, "0");
  assert.equal(invoice.totalMinor, "49900");
  assert.equal(invoice.taxRateBps, 0);
  assert.equal(invoice.taxInclusive, false);
  assert.equal(invoice.issuer?.name, "KasiTek Test Issuer");
  assert.deepEqual(invoice.issuer?.addressLines, ["1 Test Street", "Cape Town", "8001"]);
  assert.equal(invoice.issuer?.taxId, "VAT-TEST-123");
  assert.equal(invoice.payer?.name, "Original Payer Org");
  assert.equal(invoice.payer?.email, email);
  assert.equal(invoice.payer?.taxId, "CUSTOMER-VAT-999");
  assert.deepEqual(invoice.billingAddress, {
    line1: "12 Loop Street",
    city: "Cape Town",
    postalCode: "8001",
    country: "ZA",
  });
  assert.deepEqual(invoice.taxIdentifiers, {
    issuer: "VAT-TEST-123",
    customer: "CUSTOMER-VAT-999",
  });
  assert.equal(invoice.provider, "paystack");
  assert.ok(invoice.paymentReference);
  assert.ok(invoice.periodStart);
  assert.ok(invoice.periodEnd);
  assert.equal(invoice.lines.length, 1);
  assert.equal(invoice.lines[0]!.quantity, 1);
  assert.equal(invoice.lines[0]!.unitAmountMinor, "49900");
  assert.equal(invoice.lines[0]!.amountMinor, "49900");
  assert.equal(invoice.lines[0]!.planKey, "kasitek-starter");
  assert.match(invoice.lines[0]!.description, /Starter/);

  // Contact and catalog edits after issuance must not rewrite history.
  await pool.query(
    `UPDATE billing.accounts
        SET name='Renamed Payer Org', billing_email=$2,
            billing_address='{"line1":"99 New Road"}'::jsonb, vat_number='NEW-VAT'
      WHERE id=$1`,
    [accountId, `renamed-${randomUUID()}@kasitek.test`],
  );
  const afterEdit = await invoiceDetail("growth", tenantId, checkout.invoiceId);
  assert.deepEqual(afterEdit, invoice);
  await assert.rejects(
    pool.query(`UPDATE billing.invoices SET total_minor=1 WHERE id=$1`, [checkout.invoiceId]),
    /immutable/i,
  );
  await assert.rejects(
    pool.query(
      `UPDATE billing.invoice_lines SET description='rewritten' WHERE invoice_id=$1`,
      [checkout.invoiceId],
    ),
    /immutable/i,
  );

  // Historical VAT treatment stays on the old invoice; a new plan can use 15%.
  const vatPlan = await adminRequest("POST", "/admin/plans", {
    product: "kasitek",
    key: "kasitek-vat-mail-check",
    name: "VAT Mail Check",
    amountMinor: "10000",
    currency: "ZAR",
    taxInclusive: false,
    taxRateBps: 1500,
    creditsPerPeriod: "0",
    paystackPlanCode: "PLN_VAT_MAIL_CHECK",
  });
  assert.equal(vatPlan.statusCode, 200, vatPlan.body);
  const vatVersionId = (vatPlan.json() as { versionId: string }).versionId;
  assert.equal(
    (await adminRequest("POST", `/admin/plan-versions/${vatVersionId}/publish`, {})).statusCode,
    200,
  );
  const vatCheckout = await startCheckout(tenantId, "kasitek-vat-mail-check", email);
  const vatInvoice = await invoiceDetail("growth", tenantId, vatCheckout.invoiceId);
  assert.notEqual(vatInvoice.invoiceNumber, invoice.invoiceNumber);
  assert.equal(vatInvoice.subtotalMinor, "10000");
  assert.equal(vatInvoice.taxMinor, "1500");
  assert.equal(vatInvoice.totalMinor, "11500");
  assert.equal(vatInvoice.taxRateBps, 1500);
  assert.equal(vatInvoice.payer?.name, "Renamed Payer Org");
  const firstStill = await invoiceDetail("growth", tenantId, checkout.invoiceId);
  assert.equal(firstStill.totalMinor, "49900");
  assert.equal(firstStill.taxRateBps, 0);
  assert.equal(firstStill.payer?.name, "Original Payer Org");

  // Printable/downloadable PDFs use the snapshot, not current account data.
  const pdf = await invoicePdf("growth", tenantId, checkout.invoiceId);
  assert.match(pdf.file.filename, /^KS-\d{4}-\d{6}\.pdf$/);
  const pdfText = pdf.pdf.toString("latin1");
  assert.ok(pdfText.startsWith("%PDF-1.4"));
  assert.ok(pdfText.trimEnd().endsWith("%%EOF"));
  assert.ok(pdfText.includes(invoice.invoiceNumber));
  assert.ok(pdfText.includes("KasiTek Test Issuer"));
  assert.ok(pdfText.includes("Original Payer Org"));
  assert.ok(pdfText.includes("12 Loop Street"));
  assert.ok(pdfText.includes("ZAR 499.00"));
  const vatPdf = await invoicePdf("growth", tenantId, vatCheckout.invoiceId);
  const vatPdfText = vatPdf.pdf.toString("latin1");
  assert.ok(vatPdfText.includes("ZAR 115.00"));
  assert.ok(vatPdfText.includes("ZAR 15.00"));
  assert.ok(vatPdfText.includes("15.00%"));
  assert.ok(renderInvoicePdf(vatInvoice).toString("latin1").includes(vatInvoice.invoiceNumber));
});

test("signed product authority protects invoice lookup, PDF download and resend; cross-tenant and revoked links fail", { skip }, async () => {
  await pool.query("DELETE FROM billing.notifications");
  const tenantA = `autha_${randomUUID()}`;
  const emailA = `auth-a-${randomUUID()}@kasitek.test`;
  const accountA = await ensureOrg({ tenantId: tenantA, name: "Auth Org A", email: emailA });
  const checkout = await startCheckout(tenantA, "kasitek-starter", emailA);
  const invoiceId = checkout.invoiceId;
  const tenantB = `authb_${randomUUID()}`;
  await ensureOrg({ tenantId: tenantB, name: "Auth Org B", email: `auth-b-${randomUUID()}@kasitek.test` });

  const lookupPath = `/internal/invoices/${invoiceId}?product=growth&tenantId=${encodeURIComponent(tenantA)}`;
  const pdfPath = `/internal/invoices/${invoiceId}/pdf?product=growth&tenantId=${encodeURIComponent(tenantA)}`;
  const missing = await app.inject({ method: "GET", url: lookupPath });
  assert.equal(missing.statusCode, 401);
  const invalid = await app.inject({
    method: "GET",
    url: lookupPath,
    headers: { [BILLING_AUTHORITY_HEADER]: "invalid.authority" },
  });
  assert.equal(invalid.statusCode, 401);
  const wrongProduct = await app.inject({
    method: "GET",
    url: `/internal/invoices/${invoiceId}?product=agents&tenantId=${encodeURIComponent(tenantA)}`,
    headers: productHeaders("growth", "GET", lookupPath),
  });
  assert.equal(wrongProduct.statusCode, 400);

  const crossTenant = await app.inject({
    method: "GET",
    url: `/internal/invoices/${invoiceId}?product=growth&tenantId=${encodeURIComponent(tenantB)}`,
    headers: productHeaders(
      "growth",
      "GET",
      `/internal/invoices/${invoiceId}?product=growth&tenantId=${encodeURIComponent(tenantB)}`,
    ),
  });
  assert.equal(crossTenant.statusCode, 404);
  const crossPdf = await app.inject({
    method: "GET",
    url: `/internal/invoices/${invoiceId}/pdf?product=growth&tenantId=${encodeURIComponent(tenantB)}`,
    headers: productHeaders(
      "growth",
      "GET",
      `/internal/invoices/${invoiceId}/pdf?product=growth&tenantId=${encodeURIComponent(tenantB)}`,
    ),
  });
  assert.equal(crossPdf.statusCode, 404);

  // Reusing the exact signed authority token is rejected by the nonce store.
  const replayHeader = productHeaders("growth", "GET", lookupPath);
  const first = await app.inject({ method: "GET", url: lookupPath, headers: replayHeader });
  assert.equal(first.statusCode, 200, first.body);
  const replay = await app.inject({ method: "GET", url: lookupPath, headers: replayHeader });
  assert.equal(replay.statusCode, 401);

  // Revoking the product link removes invoice access.
  await pool.query(
    `UPDATE billing.account_links SET status='revoked'
      WHERE billing_account_id=$1 AND product='growth' AND tenant_id=$2`,
    [accountA, tenantA],
  );
  const revoked = await app.inject({
    method: "GET",
    url: lookupPath,
    headers: productHeaders("growth", "GET", lookupPath),
  });
  assert.equal(revoked.statusCode, 404);
  await pool.query(
    `UPDATE billing.account_links SET status='active'
      WHERE billing_account_id=$1 AND product='growth' AND tenant_id=$2`,
    [accountA, tenantA],
  );

  // PDF and resend require signed authority too.
  const pdfRes = await app.inject({
    method: "GET",
    url: pdfPath,
    headers: productHeaders("growth", "GET", pdfPath),
  });
  assert.equal(pdfRes.statusCode, 200, pdfRes.body);
  const resendPath = `/internal/invoices/${invoiceId}/resend`;
  const resendBody = JSON.stringify({ tenantId: tenantA, idempotencyKey: "resend-key-1" });
  const resendMissing = await app.inject({
    method: "POST",
    url: resendPath,
    payload: resendBody,
    headers: { "content-type": "application/json" },
  });
  assert.equal(resendMissing.statusCode, 401);
  const resendCross = await app.inject({
    method: "POST",
    url: resendPath,
    payload: JSON.stringify({ tenantId: tenantB, idempotencyKey: "resend-cross" }),
    headers: {
      ...productHeaders(
        "growth",
        "POST",
        resendPath,
        JSON.stringify({ tenantId: tenantB, idempotencyKey: "resend-cross" }),
      ),
    },
  });
  assert.equal(resendCross.statusCode, 404);
  const resend1 = await app.inject({
    method: "POST",
    url: resendPath,
    payload: resendBody,
    headers: productHeaders("growth", "POST", resendPath, resendBody),
  });
  assert.equal(resend1.statusCode, 200, resend1.body);
  const firstResend = resend1.json() as BillingInvoiceResendResult;
  assert.equal(firstResend.queued, true);
  assert.equal(firstResend.replayed, false);
  const resend2 = await app.inject({
    method: "POST",
    url: resendPath,
    payload: resendBody,
    headers: productHeaders("growth", "POST", resendPath, resendBody),
  });
  assert.equal(resend2.statusCode, 200, resend2.body);
  const replayResend = resend2.json() as BillingInvoiceResendResult;
  assert.equal(replayResend.replayed, true);
  assert.equal(replayResend.notificationId, firstResend.notificationId);
  const resendRows = await pool.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM billing.notifications
      WHERE event_key=$1`,
    [`invoice:${invoiceId}:resend:resend-key-1`],
  );
  assert.equal(resendRows.rows[0]!.count, "1");

  // Admin notification visibility is protected by admin authority.
  const adminPath = `/admin/notifications?accountId=${encodeURIComponent(accountA)}`;
  const adminMissing = await app.inject({ method: "GET", url: adminPath });
  assert.equal(adminMissing.statusCode, 401);
  const adminList = await adminRequest("GET", adminPath);
  assert.equal(adminList.statusCode, 200, adminList.body);
  const listed = (adminList.json() as { notifications: Array<{ eventKey: string; status: string }> }).notifications;
  assert.ok(listed.some((row) => row.eventKey === `invoice:${invoiceId}:receipt`));
  assert.ok(listed.some((row) => row.eventKey === `invoice:${invoiceId}:resend:resend-key-1`));
});

test("receipts for purchase, credit pack and renewal are delivered once through mail capture after an outage", { skip }, async () => {
  await pool.query("DELETE FROM billing.notifications");
  mail.reset();
  const tenantId = `mail_${randomUUID()}`;
  const email = `receipt-${randomUUID()}@kasitek.test`;
  const accountId = await ensureOrg({ tenantId, name: "Mail Receipt Org", email });
  mail.failuresRemaining = 2;
  const checkout = await startCheckout(tenantId, "kasitek-starter", email);

  // Payment completion is durable before any mail attempt, even with mail down.
  const invoice = await invoiceDetail("growth", tenantId, checkout.invoiceId);
  assert.equal(invoice.status, "paid");
  const initialRows = await notifications(accountId, "invoice_receipt");
  assert.equal(initialRows.length, 1);
  assert.equal(initialRows[0]!.status, "pending");
  assert.equal(initialRows[0]!.attempts, 0);
  assert.equal(initialRows[0]!.recipient, email);

  const t1 = new Date(Date.now() + 1000);
  const firstAttempt = await deliver(t1);
  assert.equal(firstAttempt.failed, 1);
  let row = (await notifications(accountId, "invoice_receipt"))[0]!;
  assert.equal(row.status, "pending");
  assert.equal(row.attempts, 1);
  assert.equal(row.last_error, "mail_http_503");
  assert.equal((await invoiceDetail("growth", tenantId, checkout.invoiceId)).status, "paid");
  const subAfterFailure = await pool.query<{ status: string }>(
    `SELECT status FROM billing.subscriptions WHERE id=$1`,
    [checkout.subscriptionId],
  );
  assert.equal(subAfterFailure.rows[0]!.status, "active");
  assert.equal(mail.deliveries.length, 0);

  const secondAttempt = await deliver(new Date(t1.getTime() + 5_000));
  assert.equal(secondAttempt.failed, 1);
  row = (await notifications(accountId, "invoice_receipt"))[0]!;
  assert.equal(row.attempts, 2);
  assert.equal(row.status, "pending");

  const thirdAttempt = await deliver(new Date(t1.getTime() + 60_000));
  assert.equal(thirdAttempt.sent, 1);
  row = (await notifications(accountId, "invoice_receipt"))[0]!;
  assert.equal(row.status, "sent");
  assert.equal(row.attempts, 3);
  assert.ok(row.sent_at);
  assert.equal(mail.deliveries.length, 1);
  assert.equal(mail.requests.length, 3);
  const delivery = mail.deliveries[0]!;
  assert.equal(delivery.authorization, `Bearer ${MAIL_API_KEY}`);
  assert.deepEqual(delivery.body.to, [email]);
  assert.match(String(delivery.body.subject), /Receipt KS-\d{4}-\d{6}/);
  const receiptText = textOf(delivery);
  assert.ok(receiptText.includes(invoice.invoiceNumber));
  assert.ok(receiptText.includes("Starter"));
  assert.ok(receiptText.includes("ZAR 499.00"));
  assert.ok(receiptText.includes(`Issued: ${invoice.issuedAt.slice(0, 10)}`));
  assert.ok(receiptText.includes(`https://app.kasitek.test/billing?invoice=${invoice.id}`));
  for (const secret of [
    INTERNAL_SECRET,
    SNAPSHOT_SECRET,
    PAYSTACK_SECRET,
    MAIL_API_KEY,
    "sk_test",
  ]) {
    assert.ok(!receiptText.includes(secret));
    assert.ok(!String(delivery.body.html).includes(secret));
  }

  // A later worker pass and a replayed provider success do not resend or double-bill.
  const noMore = await deliver(new Date(t1.getTime() + 120_000));
  assert.equal(noMore.sent, 0);
  assert.equal(mail.requests.length, 3);
  const replayWebhook = await sendWebhook("charge.success", {
    id: `replay-${randomUUID()}`,
    status: "success",
    reference: checkout.reference,
    amount: 49900,
    currency: "ZAR",
    customer: { customer_code: "CUS_TEST", id: 987654 },
    subscription_code: `SUB_${checkout.reference}`,
  });
  assert.equal(replayWebhook.statusCode, 200, replayWebhook.body);
  const invoices = await pool.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM billing.invoices WHERE billing_account_id=$1`,
    [accountId],
  );
  assert.equal(invoices.rows[0]!.count, "1");
  assert.equal((await notifications(accountId, "invoice_receipt")).length, 1);
  assert.equal(mail.requests.length, 3);

  // One-time pack purchase creates a receipt with its own amount.
  const pack = await startPackCheckout(tenantId, email);
  const packInvoice = await invoiceDetail("growth", tenantId, pack.invoiceId);
  assert.equal(packInvoice.totalMinor, "24900");
  const afterPack = await deliver(new Date(Date.now() + 2_000));
  assert.equal(afterPack.sent, 1);
  const packDelivery = mail.deliveries.at(-1)!;
  assert.ok(textOf(packDelivery).includes("ZAR 249.00"));
  assert.ok(textOf(packDelivery).includes("$10 AI credits"));
  assert.ok(textOf(packDelivery).includes(packInvoice.invoiceNumber));

  // Renewal success creates one invoice receipt and advances the period once.
  await pool.query(
    `UPDATE billing.subscriptions
        SET current_period_start = now() - interval '31 days',
            current_period_end = now() - interval '1 day'
      WHERE id=$1`,
    [checkout.subscriptionId],
  );
  const renewalRef = `renew_${randomUUID()}`;
  const renewalInvoiceCode = `INV_${randomUUID()}`;
  const renewal = await sendWebhook("charge.success", {
    id: `renew-event-${randomUUID()}`,
    status: "success",
    reference: renewalRef,
    amount: 49900,
    currency: "ZAR",
    customer: { customer_code: "CUS_TEST", id: 987654 },
    subscription_code: `SUB_${checkout.reference}`,
    invoice_code: renewalInvoiceCode,
  });
  assert.equal(renewal.statusCode, 200, renewal.body);
  const renewNotifications = await notifications(accountId, "invoice_receipt");
  assert.equal(renewNotifications.length, 3);
  const deliveredRenew = await deliver(new Date(Date.now() + 3_000));
  assert.equal(deliveredRenew.sent, 1);
  const renewalDelivery = mail.deliveries.at(-1)!;
  assert.ok(textOf(renewalDelivery).includes("ZAR 499.00"));
  assert.ok(textOf(renewalDelivery).includes("KasiTek invoice KS-"));
  const invoicesAfterRenew = await pool.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM billing.invoices WHERE billing_account_id=$1`,
    [accountId],
  );
  assert.equal(invoicesAfterRenew.rows[0]!.count, "3");
});

test("trial expiry, renewal failure and recovery send deduplicated notices with recovery links", { skip }, async () => {
  await pool.query("DELETE FROM billing.notifications");
  mail.reset();
  // Trial expiry notice.
  const trialTenant = `trial_${randomUUID()}`;
  const trialEmail = `trial-${randomUUID()}@kasitek.test`;
  const trialAccount = await ensureOrg({
    tenantId: trialTenant,
    name: "Trial Mail Org",
    email: trialEmail,
  });
  const trialStart = await productRequest("growth", "POST", "/internal/trials", {
    tenantId: trialTenant,
  });
  assert.equal(trialStart.statusCode, 200, trialStart.body);
  const trialId = (trialStart.json() as { subscription: { id: string } }).subscription.id;
  await pool.query(
    `UPDATE billing.subscriptions SET trial_ends_at = now() - interval '1 second' WHERE id=$1`,
    [trialId],
  );
  const expired = await expireTrialsAndGrace(pool, config);
  assert.equal(expired.trialsExpired, 1);
  const trialNotices = await notifications(trialAccount, "trial_expiry");
  assert.equal(trialNotices.length, 1);
  await deliver(new Date(Date.now() + 1_000));
  const trialDelivery = mail.deliveries.find((item) =>
    String(item.body.to).includes(trialEmail),
  )!;
  assert.match(String(trialDelivery.body.subject), /trial has ended/);
  assert.ok(textOf(trialDelivery).includes("Free"));
  assert.ok(textOf(trialDelivery).includes("https://app.kasitek.test/billing?notice=trial_expired"));

  // Renewal failure keeps grace, deduplicates repeat failures and notifies recovery once.
  const tenantId = `renew_${randomUUID()}`;
  const email = `renew-${randomUUID()}@kasitek.test`;
  const accountId = await ensureOrg({ tenantId, name: "Renew Mail Org", email });
  const checkout = await startCheckout(tenantId, "kasitek-starter", email);
  await deliver(new Date(Date.now() + 1_000));
  await pool.query(
    `UPDATE billing.subscriptions
        SET current_period_start = now() - interval '31 days',
            current_period_end = now() - interval '1 day'
      WHERE id=$1`,
    [checkout.subscriptionId],
  );
  const failed1 = await sendWebhook("invoice.payment_failed", {
    id: `fail-${randomUUID()}`,
    subscription_code: `SUB_${checkout.reference}`,
  });
  assert.equal(failed1.statusCode, 200, failed1.body);
  const failed2 = await sendWebhook("invoice.payment_failed", {
    id: `fail-${randomUUID()}`,
    subscription_code: `SUB_${checkout.reference}`,
  });
  assert.equal(failed2.statusCode, 200, failed2.body);
  const failureNotices = await notifications(accountId, "renewal_failure");
  assert.equal(failureNotices.length, 1);
  const graceRow = await pool.query<{ status: string; grace_ends_at: Date | null }>(
    `SELECT status, grace_ends_at FROM billing.subscriptions WHERE id=$1`,
    [checkout.subscriptionId],
  );
  assert.equal(graceRow.rows[0]!.status, "past_due");
  assert.ok(graceRow.rows[0]!.grace_ends_at);
  const graceSnap = await productRequest(
    "growth",
    "GET",
    `/internal/entitlements?product=growth&tenantId=${encodeURIComponent(tenantId)}`,
  );
  assert.equal(graceSnap.statusCode, 200);
  const { parseBillingSnapshotToken } = await import("@kasitek-labs/server-support/billing-authority");
  const snapshot = parseBillingSnapshotToken(
    (graceSnap.json() as { token: string }).token,
    SNAPSHOT_SECRET,
  );
  assert.equal(snapshot.access, "grace");
  assert.equal(snapshot.plan?.key, "kasitek-starter");
  assert.equal(snapshot.credits.balance, "11000000");
  await deliver(new Date(Date.now() + 2_000));
  const failureDelivery = mail.deliveries.find((item) =>
    String(item.body.subject).includes("Payment failed"),
  )!;
  assert.deepEqual(failureDelivery.body.to, [email]);
  assert.ok(textOf(failureDelivery).includes("ZAR 499.00"));
  assert.ok(textOf(failureDelivery).includes("recovery=1"));

  const recovered = await sendWebhook("charge.success", {
    id: `recover-${randomUUID()}`,
    status: "success",
    reference: `recover_${randomUUID()}`,
    amount: 49900,
    currency: "ZAR",
    customer: { customer_code: "CUS_TEST", id: 987654 },
    subscription_code: `SUB_${checkout.reference}`,
    invoice_code: `INV_REC_${randomUUID()}`,
  });
  assert.equal(recovered.statusCode, 200, recovered.body);
  const recoveryNotices = await notifications(accountId, "renewal_recovery");
  assert.equal(recoveryNotices.length, 1);
  const receipts = await notifications(accountId, "invoice_receipt");
  assert.equal(receipts.length, 2);
  const activeRow = await pool.query<{ status: string; grace_ends_at: Date | null }>(
    `SELECT status, grace_ends_at FROM billing.subscriptions WHERE id=$1`,
    [checkout.subscriptionId],
  );
  assert.equal(activeRow.rows[0]!.status, "active");
  assert.equal(activeRow.rows[0]!.grace_ends_at, null);
  await deliver(new Date(Date.now() + 3_000));
  const recoveryDelivery = mail.deliveries.find((item) =>
    String(item.body.subject).includes("active again"),
  )!;
  assert.ok(textOf(recoveryDelivery).includes("ZAR 499.00"));
  assert.ok(textOf(recoveryDelivery).includes("https://app.kasitek.test/billing?notice=renewal_recovered"));
  // Replaying the same recovery transaction does not create another invoice or notice.
  const recoveredReplay = await sendWebhook("charge.success", {
    id: `recover-replay-${randomUUID()}`,
    status: "success",
    reference: `recover_${randomUUID()}`,
    amount: 49900,
    currency: "ZAR",
    customer: { customer_code: "CUS_TEST", id: 987654 },
    subscription_code: `SUB_${checkout.reference}`,
    invoice_code: `INV_REC_${randomUUID()}`,
  });
  assert.equal(recoveredReplay.statusCode, 200, recoveredReplay.body);
  const invoiceCount = await pool.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM billing.invoices WHERE billing_account_id=$1`,
    [accountId],
  );
  assert.equal(invoiceCount.rows[0]!.count, "2");
});

test("cancel, reactivate, downgrade, refund and low/exhausted balance notices include actionable links", { skip }, async () => {
  await pool.query("DELETE FROM billing.notifications");
  mail.reset();
  const tenantId = `life_${randomUUID()}`;
  const email = `life-${randomUUID()}@kasitek.test`;
  const accountId = await ensureOrg({ tenantId, name: "Lifecycle Mail Org", email });
  const checkout = await startCheckout(tenantId, "kasitek-starter", email);
  await deliver(new Date(Date.now() + 1_000));

  const cancel = await productRequest(
    "growth",
    "POST",
    `/internal/subscriptions/${checkout.subscriptionId}/cancel`,
    { tenantId },
  );
  assert.equal(cancel.statusCode, 200, cancel.body);
  assert.equal((await notifications(accountId, "subscription_canceled")).length, 1);
  await deliver(new Date(Date.now() + 2_000));
  const cancelDelivery = mail.deliveries.find((item) =>
    String(item.body.subject).includes("canceled"),
  )!;
  assert.ok(textOf(cancelDelivery).includes("Access ends:"));
  assert.ok(textOf(cancelDelivery).includes("https://app.kasitek.test/billing?notice=canceled"));

  const reactivate = await productRequest(
    "growth",
    "POST",
    `/internal/subscriptions/${checkout.subscriptionId}/reactivate`,
    { tenantId },
  );
  assert.equal(reactivate.statusCode, 200, reactivate.body);
  assert.equal((await notifications(accountId, "subscription_reactivated")).length, 1);
  await deliver(new Date(Date.now() + 3_000));
  const reactivateDelivery = mail.deliveries.find((item) =>
    String(item.body.subject).includes("is active"),
  )!;
  assert.ok(textOf(reactivateDelivery).includes("https://app.kasitek.test/billing?notice=reactivated"));

  const downgrade = await productRequest(
    "growth",
    "POST",
    `/internal/subscriptions/${checkout.subscriptionId}/schedule-downgrade`,
    { tenantId, planKey: "kasitek-free" },
  );
  assert.equal(downgrade.statusCode, 200, downgrade.body);
  assert.equal((await notifications(accountId, "plan_change")).length, 1);
  await deliver(new Date(Date.now() + 4_000));
  const scheduledDelivery = mail.deliveries.find((item) =>
    String(item.body.subject).includes("scheduled"),
  )!;
  assert.ok(textOf(scheduledDelivery).includes("Starter"));
  assert.ok(textOf(scheduledDelivery).includes("Free"));
  assert.ok(textOf(scheduledDelivery).includes("https://app.kasitek.test/billing?notice=plan_scheduled"));

  await pool.query(
    `UPDATE billing.subscriptions SET current_period_end = now() - interval '1 minute' WHERE id=$1`,
    [checkout.subscriptionId],
  );
  const applied = await applyDueScheduledDowngrades(pool, config);
  assert.equal(applied, 1);
  assert.equal((await notifications(accountId, "plan_change")).length, 2);
  await deliver(new Date(Date.now() + 5_000));
  const appliedDelivery = mail.deliveries.find((item) =>
    String(item.body.subject).includes("changed to Free"),
  )!;
  assert.ok(textOf(appliedDelivery).includes("https://app.kasitek.test/billing?notice=plan_applied"));

  // Full refund marks the invoice and emits one notice.
  const refundTenant = `refund_${randomUUID()}`;
  const refundEmail = `refund-${randomUUID()}@kasitek.test`;
  const refundAccount = await ensureOrg({
    tenantId: refundTenant,
    name: "Refund Mail Org",
    email: refundEmail,
  });
  await enableCreditTopups(refundTenant, "Refund mail fixture credit-pack capability");
  const pack = await startPackCheckout(refundTenant, refundEmail);
  await deliver(new Date(Date.now() + 6_000));
  const refundPayload = {
    id: `refund-${randomUUID()}`,
    transaction_reference: pack.reference,
    amount: 24900,
  };
  const refund = await sendWebhook("refund.processed", refundPayload);
  assert.equal(refund.statusCode, 200, refund.body);
  const refundNotices = await notifications(refundAccount, "refund");
  assert.equal(refundNotices.length, 1);
  const refundedInvoice = await invoiceDetail("growth", refundTenant, pack.invoiceId);
  assert.equal(refundedInvoice.status, "refunded");
  await deliver(new Date(Date.now() + 7_000));
  const refundDelivery = mail.deliveries.find((item) =>
    String(item.body.subject).includes("Refund processed"),
  )!;
  assert.ok(textOf(refundDelivery).includes("ZAR 249.00"));
  assert.ok(textOf(refundDelivery).includes(`https://app.kasitek.test/billing?invoice=${pack.invoiceId}`));
  const refundReplay = await sendWebhook("refund.processed", refundPayload);
  assert.equal(refundReplay.statusCode, 200, refundReplay.body);
  assert.equal((await notifications(refundAccount, "refund")).length, 1);

  // Low then exhausted wallet crossings emit one actionable notice each.
  const balanceTenant = `bal_${randomUUID()}`;
  const balanceEmail = `balance-${randomUUID()}@kasitek.test`;
  const balanceAccount = await ensureOrg({
    tenantId: balanceTenant,
    name: "Balance Mail Org",
    email: balanceEmail,
  });
  await grantCredits(pool, {
    billingAccountId: balanceAccount,
    product: "kasitek",
    source: "ADJUSTMENT",
    amount: 1_000_000n,
    idempotencyKey: `extra-${balanceAccount}`,
    reference: "test extra",
  });
  await transaction(pool, async (client) => {
    await debitCreditsTx(client, {
      billingAccountId: balanceAccount,
      product: "kasitek",
      amount: 1_000_000n,
      reference: "debit-low",
      idempotencyKey: `debit-low-${balanceAccount}`,
    });
  });
  await enqueueBalanceNotifications(pool, config);
  const lowNotices = await notifications(balanceAccount, "balance_low");
  assert.equal(lowNotices.length, 1);
  await deliver(new Date(Date.now() + 8_000));
  const lowDelivery = mail.deliveries.find((item) =>
    String(item.body.subject).includes("balance is low"),
  )!;
  assert.ok(textOf(lowDelivery).includes("$1.00"));
  assert.ok(textOf(lowDelivery).includes("https://app.kasitek.test/billing?notice=low_balance"));

  await transaction(pool, async (client) => {
    await debitCreditsTx(client, {
      billingAccountId: balanceAccount,
      product: "kasitek",
      amount: 1_000_000n,
      reference: "debit-zero",
      idempotencyKey: `debit-zero-${balanceAccount}`,
    });
  });
  await enqueueBalanceNotifications(pool, config);
  assert.equal((await notifications(balanceAccount, "balance_exhausted")).length, 1);
  await enqueueBalanceNotifications(pool, config);
  assert.equal((await notifications(balanceAccount, "balance_exhausted")).length, 1);
  await deliver(new Date(Date.now() + 9_000));
  const exhaustedDelivery = mail.deliveries.find((item) =>
    String(item.body.subject).includes("credits are exhausted"),
  )!;
  assert.ok(textOf(exhaustedDelivery).includes("$0.00"));
  assert.ok(textOf(exhaustedDelivery).includes("notice=exhausted_balance"));
  assert.ok(textOf(exhaustedDelivery).includes("topup=1"));
});

test("concurrent outbox workers claim one notice and send one outbound attempt", { skip }, async () => {
  await pool.query("DELETE FROM billing.notifications");
  mail.reset();
  mail.delayMs = 80;
  const tenantId = `race_${randomUUID()}`;
  const email = `race-${randomUUID()}@kasitek.test`;
  const accountId = await ensureOrg({ tenantId, name: "Race Mail Org", email });
  const notificationId = await enqueueTestNotification(accountId);
  const now = new Date(Date.now() + 1_000);
  const [first, second] = await Promise.all([
    processNotificationOutbox(pool, config, { now, limit: 10 }),
    processNotificationOutbox(pool, config, { now, limit: 10 }),
  ]);
  assert.equal(first.attempted + second.attempted, 1);
  assert.equal(first.sent + second.sent, 1);
  assert.equal(first.failed + second.failed, 0);
  assert.equal(mail.requests.length, 1);
  assert.equal(mail.deliveries.length, 1);
  assert.equal(mail.requests[0]!.idempotencyKey, notificationId);
  const row = (await notifications(accountId, "invoice_receipt")).find(
    (item) => item.id === notificationId,
  )!;
  assert.equal(row.status, "sent");
  assert.equal(row.attempts, 1);
});

test("accepted delivery with a lost acknowledgement retries with the same idempotency key and captures one message", { skip }, async () => {
  await pool.query("DELETE FROM billing.notifications");
  mail.reset();
  const tenantId = `ack_${randomUUID()}`;
  const email = `ack-${randomUUID()}@kasitek.test`;
  const accountId = await ensureOrg({ tenantId, name: "Ack Mail Org", email });
  const notificationId = await enqueueTestNotification(accountId);
  mail.acceptThenDropRemaining = 1;
  const now = new Date(Date.now() + 1_000);
  const first = await processNotificationOutbox(pool, config, { now, limit: 10 });
  assert.equal(first.failed, 1);
  let row = (await notifications(accountId, "invoice_receipt")).find(
    (item) => item.id === notificationId,
  )!;
  assert.equal(row.status, "pending");
  assert.equal(row.attempts, 1);
  assert.equal(row.last_error, "mail_request_failed");
  assert.equal(mail.requests.length, 1);
  assert.equal(mail.deliveries.length, 1);
  assert.equal(mail.requests[0]!.idempotencyKey, notificationId);

  const second = await processNotificationOutbox(pool, config, {
    now: new Date(now.getTime() + 5_000),
    limit: 10,
  });
  assert.equal(second.sent, 1);
  row = (await notifications(accountId, "invoice_receipt")).find(
    (item) => item.id === notificationId,
  )!;
  assert.equal(row.status, "sent");
  assert.equal(row.attempts, 2);
  assert.equal(row.provider_message_id, "local-capture-1");
  assert.equal(mail.requests.length, 2);
  assert.equal(mail.deliveries.length, 1);
  assert.deepEqual(
    mail.requests.map((item) => item.idempotencyKey),
    [notificationId, notificationId],
  );
});

test("local capture bridge persists idempotency across a retried notification after lost ack", { skip }, async () => {
  await pool.query("DELETE FROM billing.notifications");
  mail.reset();
  const forwarded: Array<Record<string, unknown>> = [];
  const mailpit = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const url = new URL(request.url ?? "/", "http://localhost");
    if (url.pathname === "/api/v1/send") {
      forwarded.push(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ ID: `msg_${forwarded.length}` }));
      return;
    }
    response.writeHead(404);
    response.end();
  });
  await new Promise<void>((resolve) => mailpit.listen(0, "127.0.0.1", resolve));
  const mailpitAddress = mailpit.address();
  if (!mailpitAddress || typeof mailpitAddress === "string")
    throw new Error("Fake Mailpit failed");
  const mailpitUrl = `http://127.0.0.1:${mailpitAddress.port}`;
  const directory = mkdtempSync(join(tmpdir(), "billing-capture-bridge-"));
  const dedupFile = join(directory, "dedup.json");
  const { createMailBridgeServer } = await import(
    "../../../infra/subscription-sandbox/mail-capture/server.mjs"
  );
  const startBridge = async () => {
    const server = createMailBridgeServer({
      MAILPIT_URL: mailpitUrl,
      MAIL_ALLOWED_DOMAINS: "kasitek.test",
      MAIL_BRIDGE_DEDUP_FILE: dedupFile,
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Bridge failed");
    return { server, url: `http://127.0.0.1:${address.port}` };
  };
  let bridge = await startBridge();
  try {
    const tenantId = `bridge_${randomUUID()}`;
    const email = `bridge-${randomUUID()}@kasitek.test`;
    const accountId = await ensureOrg({ tenantId, name: "Bridge Mail Org", email });
    const notificationId = await enqueueTestNotification(accountId);
    const now = new Date(Date.now() + 1_000);
    const bridgeConfig = {
      ...config,
      mail: { ...config.mail!, endpoint: `${bridge.url}/emails` },
    };
    const first = await processNotificationOutbox(pool, bridgeConfig, { now, limit: 10 });
    assert.equal(first.sent, 1);
    assert.equal(forwarded.length, 1);
    let row = (await notifications(accountId, "invoice_receipt")).find(
      (item) => item.id === notificationId,
    )!;
    assert.equal(row.status, "sent");
    const providerMessageId = row.provider_message_id;
    assert.ok(providerMessageId);

    // Simulate the database acknowledgement being lost after the bridge accepted
    // and delivered the message.
    await pool.query(
      `UPDATE billing.notifications
          SET status='pending', attempts=0, sent_at=NULL,
              provider_message_id=NULL, last_error=NULL,
              next_attempt_at=$2, claim_token=NULL, claim_expires_at=NULL
        WHERE id=$1`,
      [notificationId, now],
    );
    await new Promise<void>((resolve) => bridge.server.close(() => resolve()));
    bridge = await startBridge();
    bridgeConfig.mail.endpoint = `${bridge.url}/emails`;

    const retry = await processNotificationOutbox(pool, bridgeConfig, {
      now: new Date(now.getTime() + 5_000),
      limit: 10,
    });
    assert.equal(retry.sent, 1);
    assert.equal(forwarded.length, 1);
    row = (await notifications(accountId, "invoice_receipt")).find(
      (item) => item.id === notificationId,
    )!;
    assert.equal(row.status, "sent");
    assert.equal(row.provider_message_id, providerMessageId);
  } finally {
    await new Promise<void>((resolve) => bridge.server.close(() => resolve()));
    await new Promise<void>((resolve) => mailpit.close(() => resolve()));
    rmSync(directory, { recursive: true, force: true });
  }
});

test("expired worker lease is reclaimed after a crashed worker without concurrent delivery", { skip }, async () => {
  await pool.query("DELETE FROM billing.notifications");
  mail.reset();
  const tenantId = `lease_${randomUUID()}`;
  const email = `lease-${randomUUID()}@kasitek.test`;
  const accountId = await ensureOrg({ tenantId, name: "Lease Mail Org", email });
  const notificationId = await enqueueTestNotification(accountId);
  const now = new Date(Date.now() + 1_000);
  await pool.query(
    `UPDATE billing.notifications
        SET claim_token='crashed-worker', claim_expires_at=$3, updated_at=$2
      WHERE id=$1`,
    [notificationId, now, new Date(now.getTime() + 60_000)],
  );
  const leased = await processNotificationOutbox(pool, config, {
    now: new Date(now.getTime() + 1_000),
    limit: 10,
  });
  assert.equal(leased.attempted, 0);
  assert.equal(mail.requests.length, 0);

  const recovered = await processNotificationOutbox(pool, config, {
    now: new Date(now.getTime() + 61_000),
    limit: 10,
  });
  assert.equal(recovered.sent, 1);
  assert.equal(mail.requests.length, 1);
  assert.equal(mail.requests[0]!.idempotencyKey, notificationId);
  const row = (await notifications(accountId, "invoice_receipt")).find(
    (item) => item.id === notificationId,
  )!;
  assert.equal(row.status, "sent");
  assert.equal(row.attempts, 1);
  const claim = await pool.query<{ claim_token: string | null; claim_expires_at: Date | null }>(
    `SELECT claim_token, claim_expires_at FROM billing.notifications WHERE id=$1`,
    [notificationId],
  );
  assert.equal(claim.rows[0]!.claim_token, null);
  assert.equal(claim.rows[0]!.claim_expires_at, null);
});

test("terminal notification failures stay visible, stop retrying and can be retried by an operator", { skip }, async () => {
  await pool.query("DELETE FROM billing.notifications");
  mail.reset();
  const tenantId = `terminal_${randomUUID()}`;
  const email = `terminal-${randomUUID()}@kasitek.test`;
  const accountId = await ensureOrg({ tenantId, name: "Terminal Mail Org", email });
  const notificationId = await enqueueTestNotification(accountId);
  mail.failuresRemaining = 20;
  let now = new Date(Date.now() + 1_000);
  for (let attempt = 1; attempt <= 4; attempt++) {
    const result = await processNotificationOutbox(pool, config, { now, limit: 10 });
    assert.equal(result.failed, 1);
    const row = (await notifications(accountId, "invoice_receipt")).find(
      (item) => item.id === notificationId,
    )!;
    assert.equal(row.attempts, attempt);
    if (attempt < 4) {
      assert.equal(row.status, "pending");
      now = new Date(now.getTime() + 4 * 3_600_000);
    } else {
      assert.equal(row.status, "failed");
      assert.equal(row.last_error, "mail_http_503");
      assert.equal(row.sent_at, null);
    }
  }
  const terminalRequests = mail.requests.length;
  const noMore = await processNotificationOutbox(pool, config, {
    now: new Date(now.getTime() + 86_400_000),
    limit: 10,
  });
  assert.equal(noMore.attempted, 0);
  assert.equal(mail.requests.length, terminalRequests);

  const adminPath = `/admin/notifications?status=failed&accountId=${encodeURIComponent(accountId)}`;
  const adminList = await adminRequest("GET", adminPath);
  assert.equal(adminList.statusCode, 200, adminList.body);
  const listed = (adminList.json() as {
    notifications: Array<{
      id: string;
      status: string;
      attempts: number;
      lastError: string | null;
    }>;
  }).notifications;
  assert.ok(
    listed.some(
      (row) =>
        row.id === notificationId &&
        row.status === "failed" &&
        row.attempts === 4 &&
        row.lastError === "mail_http_503",
    ),
  );

  mail.failuresRemaining = 0;
  const retry = await adminRequest(
    "POST",
    `/admin/notifications/${notificationId}/retry`,
    {},
  );
  assert.equal(retry.statusCode, 200, retry.body);
  const retried = (retry.json() as { notification: { status: string; attempts: number } }).notification;
  assert.equal(retried.status, "pending");
  assert.equal(retried.attempts, 0);
  const delivered = await processNotificationOutbox(pool, config, {
    now: new Date(now.getTime() + 86_400_000 + 1_000),
    limit: 10,
  });
  assert.equal(delivered.sent, 1);
  const row = (await notifications(accountId, "invoice_receipt")).find(
    (item) => item.id === notificationId,
  )!;
  assert.equal(row.status, "sent");
  assert.equal(row.attempts, 1);
  assert.equal(mail.deliveries.length, 1);
});

test("undoing a scheduled downgrade emits one canceled plan-change notice with the effective date", { skip }, async () => {
  await pool.query("DELETE FROM billing.notifications");
  mail.reset();
  const tenantId = `undo_${randomUUID()}`;
  const email = `undo-${randomUUID()}@kasitek.test`;
  const accountId = await ensureOrg({ tenantId, name: "Undo Mail Org", email });
  const checkout = await startCheckout(tenantId, "kasitek-starter", email);
  await deliver(new Date(Date.now() + 1_000));
  const scheduled = await productRequest(
    "growth",
    "POST",
    `/internal/subscriptions/${checkout.subscriptionId}/schedule-downgrade`,
    { tenantId, planKey: "kasitek-free" },
  );
  assert.equal(scheduled.statusCode, 200, scheduled.body);
  assert.equal((await notifications(accountId, "plan_change")).length, 1);
  await deliver(new Date(Date.now() + 2_000));

  const undo = await productRequest(
    "growth",
    "POST",
    `/internal/subscriptions/${checkout.subscriptionId}/cancel-downgrade`,
    { tenantId },
  );
  assert.equal(undo.statusCode, 200, undo.body);
  const planNotices = await notifications(accountId, "plan_change");
  assert.equal(planNotices.length, 2);
  const canceled = planNotices.find((item) => item.payload.action === "canceled");
  assert.ok(canceled);
  assert.equal(canceled.payload.fromPlanName, "Starter");
  assert.equal(canceled.payload.toPlanName, "Free");
  assert.ok(canceled.payload.effectiveAt);
  await deliver(new Date(Date.now() + 3_000));
  const undoDelivery = mail.deliveries.find((item) =>
    String(item.body.subject).includes("plan change was canceled"),
  )!;
  assert.ok(undoDelivery);
  assert.match(String(undoDelivery.body.subject), /scheduled KasiTek plan change was canceled/);
  const undoText = textOf(undoDelivery);
  assert.ok(undoText.includes("Starter"));
  assert.ok(undoText.includes("Free"));
  assert.ok(undoText.includes("Scheduled effective date:"));
  assert.ok(undoText.includes("notice=plan_canceled"));

  const repeat = await productRequest(
    "growth",
    "POST",
    `/internal/subscriptions/${checkout.subscriptionId}/cancel-downgrade`,
    { tenantId },
  );
  assert.equal(repeat.statusCode, 200, repeat.body);
  assert.equal((await notifications(accountId, "plan_change")).length, 2);
});
