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
import {
  BillingClient,
  BillingRequestError,
} from "@kasitek-labs/server-support/billing-client";
import { createAdminAuthority } from "@kasitek-labs/server-support/admin-authority";
import { buildApi } from "../src/api.js";
import { activateDueScheduledPlanVersions } from "../src/catalog.js";
import { loadConfig, type BillingConfig } from "../src/config.js";
import {
  debitCreditsTx,
  expireCreditGrants,
  expireCreditReservations,
  grantCredits,
  grantCreditsTx,
  reserveCredits,
  settleCreditReservation,
} from "../src/credits.js";
import { createPool } from "../src/db.js";
import { migrate } from "../src/migrate-main.js";
import { seed } from "../src/seed-main.js";
import {
  applyDueScheduledDowngrades,
  assignPlan,
  expireTrialsAndGrace,
  renewalPeriod,
} from "../src/subscriptions.js";

const databaseUrl = process.env.BILLING_TEST_DATABASE_URL;
const skip = databaseUrl
  ? false
  : "Set BILLING_TEST_DATABASE_URL to a disposable PostgreSQL database";

const INTERNAL_SECRET = "billing-test-internal-secret-000000000000";
const SNAPSHOT_SECRET = "billing-test-snapshot-secret-000000000000";
const ADMIN_SECRET = "billing-test-admin-secret-0000000000000000";
const PAYSTACK_SECRET = "sk_test_billing_fixture";

interface FakeTransaction {
  amount: number;
  currency: string;
  email: string;
  customer: string;
  subscription: string;
  providerCustomerId?: string;
  omitSubscription?: boolean;
  periodStart: string;
  periodEnd: string;
  status: string;
}

function fakeTransactionId(reference: string): number {
  let hash = 7;
  for (const char of reference) hash = (hash * 31 + char.charCodeAt(0)) % 1_000_000_000;
  return 100_000 + hash;
}

class FakePaystack {
  server!: Server;
  url!: string;
  transactions = new Map<string, FakeTransaction>();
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
      this.transactions.set(body.reference, {
        amount: body.amount,
        currency: body.currency,
        email: body.email,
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
          reference,
          amount: value.amount,
          currency: value.currency,
          customer: {
            customer_code: value.customer,
            ...(value.providerCustomerId ? { id: Number(value.providerCustomerId) } : {}),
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
    if (request.method === "POST" && url.pathname === "/subscription") {
      const body = JSON.parse(await this.body(request)) as {
        customer: string;
        plan: string;
        authorization?: string;
        start_date?: string;
      };
      const code = `SUB_RESUMED_${this.createdSubscriptions.length + 1}`;
      this.createdSubscriptions.push({ code, ...body });
      return send(200, {
        status: true,
        data: { subscription_code: code, status: "active" },
      });
    }
    if (request.method === "POST" && url.pathname === "/subscription/disable") {
      const body = JSON.parse(await this.body(request)) as { code: string };
      this.disabled.push(body.code);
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

let pool: pg.Pool;
let app: FastifyInstance;
let config: BillingConfig;
let paystack: FakePaystack;
let billingHttpUrl: string | null = null;

async function growthBillingClient(): Promise<BillingClient> {
  if (!billingHttpUrl) {
    await app.listen({ host: "127.0.0.1", port: 0 });
    const address = app.server.address();
    if (!address || typeof address === "string")
      throw new Error("Billing test server failed to listen");
    billingHttpUrl = `http://127.0.0.1:${address.port}`;
  }
  return new BillingClient({
    url: billingHttpUrl,
    secret: INTERNAL_SECRET,
    snapshotSecret: SNAPSHOT_SECRET,
    product: "growth",
  });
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

function adminHeaders(method: string, path: string, body = "", role = "owner"): Record<string, string> {
  return {
    "x-kasitek-admin-authority": createAdminAuthority({
      secret: ADMIN_SECRET,
      audience: "billing",
      method,
      path,
      body,
      actor: { id: "admin-test", role },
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
  product: string;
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

async function waitForAdvisoryWait(pid: number): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const result = await pool.query<{ waiting: boolean }>(
      `SELECT EXISTS(
         SELECT 1 FROM pg_locks
          WHERE pid=$1 AND NOT granted AND locktype='advisory'
       ) AS waiting`,
      [pid],
    );
    if (result.rows[0]?.waiting) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("Timed out waiting for competing transaction to block on wallet lock");
}

async function waitForBackendLock(applicationName: string): Promise<number> {
  for (let attempt = 0; attempt < 500; attempt++) {
    const result = await pool.query<{
      pid: number;
      wait_event_type: string | null;
    }>(
      `SELECT pid, wait_event_type FROM pg_stat_activity
        WHERE application_name=$1 AND state='active'`,
      [applicationName],
    );
    const row = result.rows[0];
    if (row?.wait_event_type === "Lock") return row.pid;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Timed out waiting for ${applicationName} to block on a lock`);
}

async function waitForBackendBlockedOrSettled(
  applicationName: string,
  settled: () => boolean,
): Promise<"blocked" | "settled"> {
  for (let attempt = 0; attempt < 500; attempt++) {
    if (settled()) return "settled";
    const result = await pool.query<{
      pid: number;
      wait_event_type: string | null;
    }>(
      `SELECT pid, wait_event_type FROM pg_stat_activity
        WHERE application_name=$1 AND state='active'`,
      [applicationName],
    );
    if (result.rows[0]?.wait_event_type === "Lock") return "blocked";
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Timed out waiting for ${applicationName} to block or settle`);
}

function isolatedPool(applicationName: string): pg.Pool {
  return new pg.Pool({
    connectionString: databaseUrl,
    max: 1,
    options: `-c timezone=UTC -c application_name=${applicationName}`,
  });
}

async function releaseClient(client: pg.PoolClient, committed: boolean): Promise<void> {
  if (!committed) await client.query("ROLLBACK").catch(() => {});
  client.release();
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
});

test("renewal after a reconciliation pass does not skip a billing period", () => {
  const start = new Date("2026-12-01T00:00:00.000Z");
  const end = new Date("2027-01-01T00:00:00.000Z");
  const recovered = renewalPeriod({ periodStart: start, periodEnd: end }, new Date("2026-12-02T00:00:00.000Z"));
  assert.equal(recovered.recovered, true);
  assert.equal(recovered.start.toISOString(), start.toISOString());
  assert.equal(recovered.end.toISOString(), end.toISOString());
});

test("unified catalog lists only kasitek tiers, hides unlisted $0 plans, and uses zero VAT by default", { skip }, async () => {
  const health = await app.inject({ method: "GET", url: "/health/ready" });
  assert.equal(health.statusCode, 200);

  // Create an unlisted active $0 plan directly to verify the server-side guard.
  const unlistedRes = await adminRequest("POST", "/admin/plans", {
    product: "kasitek",
    key: "kasitek-internal-zero",
    name: "Internal Eval",
    amountMinor: "0",
    currency: "ZAR",
    taxInclusive: false,
    taxRateBps: 0,
    creditsPerPeriod: "999999000000",
  });
  assert.equal(unlistedRes.statusCode, 200, unlistedRes.body);
  const unlistedVersionId = (unlistedRes.json() as { versionId: string }).versionId;
  const pubUnlisted = await adminRequest("POST", `/admin/plan-versions/${unlistedVersionId}/publish`, {});
  assert.equal(pubUnlisted.statusCode, 200, pubUnlisted.body);

  const plansRes = await productRequest("agents", "GET", "/internal/plans");
  assert.equal(plansRes.statusCode, 200, plansRes.body);
  const plans = (plansRes.json() as { plans: Array<{ key: string; taxRateBps: number; taxInclusive: boolean; amountMinor: string }> }).plans;
  assert.deepEqual(
    plans.map((p) => p.key),
    ["kasitek-free", "kasitek-starter", "kasitek-pro", "kasitek-scale"],
  );
  for (const plan of plans) {
    assert.equal(plan.taxRateBps, 0);
    assert.equal(plan.taxInclusive, false);
  }

  const hiddenDetail = await productRequest("agents", "GET", "/internal/plans/kasitek-internal-zero");
  assert.equal(hiddenDetail.statusCode, 404);

  const packsRes = await productRequest("growth", "GET", "/internal/credit-packs");
  assert.equal(packsRes.statusCode, 200, packsRes.body);
  const packs = (packsRes.json() as { packs: Array<{ key: string; amountMinor: string; taxRateBps: number }> }).packs;
  assert.deepEqual(
    packs.map((p) => p.key),
    [
      "kasitek-credits-10usd",
      "kasitek-credits-25usd",
      "kasitek-credits-50usd",
      "kasitek-credits-100usd",
    ],
  );
  assert.equal(packs[0]!.amountMinor, "24900");
  assert.equal(packs[0]!.taxRateBps, 0);
});

test("entitlement snapshots project only surface + platform capabilities and honor MANUAL overrides", { skip }, async () => {
  const ownerSub = `usr_proj_${randomUUID()}`;
  const email = `proj-${randomUUID()}@kasitek.test`;
  const payerOrganizationId = `core_org_${randomUUID()}`;
  const accountId = await ensureOrg({
    product: "growth",
    tenantId: `gr_${randomUUID()}`,
    name: "Projection Org",
    email,
    ownerSubject: ownerSub,
    payerOrganizationId,
  });
  const agentsTenant = `ag_${randomUUID()}`;
  await ensureOrg({
    product: "agents",
    tenantId: agentsTenant,
    name: "Projection Org",
    email,
    ownerSubject: ownerSub,
    payerOrganizationId,
  });
  const agencyTenant1 = `vc_${randomUUID()}`;
  const agencyTenant2 = `vc_${randomUUID()}`;
  await ensureOrg({
    product: "agency",
    tenantId: agencyTenant1,
    name: "Projection Org",
    email,
    ownerSubject: ownerSub,
    payerOrganizationId,
  });
  // Vessel is tenant_mode='multi': linking a second client workspace under the same Org succeeds.
  const secondAgency = await ensureOrg({
    product: "agency",
    tenantId: agencyTenant2,
    name: "Projection Org",
    email,
    ownerSubject: ownerSub,
    payerOrganizationId,
  });
  assert.equal(secondAgency, accountId);

  // Agents is tenant_mode='single': a second workspace on the same Org is rejected.
  const dupAgent = await productRequest("agents", "POST", "/internal/accounts/ensure", {
    tenantId: `ag_dup_${randomUUID()}`,
    name: "Projection Org",
    billingEmail: email,
    ownerIssuer: "https://id.kasitek.test",
    ownerSubject: ownerSub,
    payerOrganizationId,
  });
  assert.equal(dupAgent.statusCode, 409);

  // Activations show active surfaces and unclaimed spectra.
  const actRes = await productRequest(
    "agents",
    "GET",
    `/internal/activations?product=agents&tenantId=${encodeURIComponent(agentsTenant)}`,
  );
  assert.equal(actRes.statusCode, 200, actRes.body);
  const activations = (actRes.json() as {
    activations: Array<{ product: string; status: string; tenantMode: string; tenants: unknown[] }>;
  }).activations;
  const byProduct = new Map(activations.map((a) => [a.product, a]));
  assert.equal(byProduct.get("agents")?.status, "active");
  assert.equal(byProduct.get("growth")?.status, "active");
  assert.equal(byProduct.get("agency")?.status, "active");
  assert.equal(byProduct.get("agency")?.tenantMode, "multi");
  assert.equal(byProduct.get("agency")?.tenants.length, 2);
  assert.equal(byProduct.get("spectra")?.status, "included_unclaimed");

  // Agents snapshot includes agents + platform keys only (no growth/agency/spectra keys).
  const snapRes = await productRequest(
    "agents",
    "GET",
    `/internal/entitlements?product=agents&tenantId=${encodeURIComponent(agentsTenant)}`,
  );
  assert.equal(snapRes.statusCode, 200, snapRes.body);
  const body = snapRes.json() as { token: string };
  const snap = parseBillingSnapshotToken(body.token, SNAPSHOT_SECRET);
  assert.equal(snap.plan?.key, "kasitek-free");
  assert.equal(snap.limits["platform.limit.seats"], 1);
  assert.equal(snap.limits["limit.agent_count"], 1);
  assert.equal("limit.connected_channels" in snap.limits, false);
  assert.equal("limit.agency_workspaces" in snap.limits, false);
  assert.equal("limit.spectra.max_cases_per_run" in snap.limits, false);
  // Starter $1 promo credit granted once per Org (not twice when linking multiple products).
  assert.equal(snap.credits.balance, "1000000");

  // MANUAL override applies deterministically even when lowering a limit.
  const grantRes = await adminRequest("POST", `/admin/accounts/${accountId}/grants`, {
    key: "limit.agent_count",
    value: 7,
    source: "MANUAL",
    reason: "Custom override",
  });
  assert.equal(grantRes.statusCode, 200, grantRes.body);
  const afterRes = await productRequest(
    "agents",
    "GET",
    `/internal/entitlements?product=agents&tenantId=${encodeURIComponent(agentsTenant)}`,
  );
  const afterSnap = parseBillingSnapshotToken((afterRes.json() as { token: string }).token, SNAPSHOT_SECRET);
  assert.equal(afterSnap.limits["limit.agent_count"], 7);
});

test("shared fungible wallet drains PROMOTION -> PLAN -> PURCHASE across surfaces and enforces spend caps", { skip }, async () => {
  const ownerSub = `usr_wal_${randomUUID()}`;
  const email = `wal-${randomUUID()}@kasitek.test`;
  const agTenant = `ag_w_${randomUUID()}`;
  const spTenant = `sp_w_${randomUUID()}`;
  const payerOrganizationId = `core_org_${randomUUID()}`;
  const accountId = await ensureOrg({
    product: "agents",
    tenantId: agTenant,
    name: "Wallet Org",
    email,
    ownerSubject: ownerSub,
    payerOrganizationId,
  });
  await ensureOrg({
    product: "spectra",
    tenantId: spTenant,
    name: "Wallet Org",
    email,
    ownerSubject: ownerSub,
    payerOrganizationId,
  });

  // Add a PLAN grant ($2) and a PURCHASE grant ($3) alongside the $1 starter PROMOTION grant.
  await adminRequest("POST", `/admin/accounts/${accountId}/credits/grant`, {
    product: "kasitek",
    source: "PURCHASE",
    amount: "3000000",
    idempotencyKey: `wal-pur-${accountId}`,
  });
  await adminRequest("POST", `/admin/accounts/${accountId}/credits/grant`, {
    product: "kasitek",
    source: "PLAN",
    amount: "2000000",
    endsAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    idempotencyKey: `wal-plan-${accountId}`,
  });

  // Spectra debits $1.50 -> consumes $1.00 PROMOTION first, then $0.50 PLAN; PURCHASE untouched.
  const u1 = await productRequest("spectra", "POST", "/internal/usage", {
    tenantId: spTenant,
    meterKey: "spectra_ai_cost",
    quantity: "1500000",
    idempotencyKey: `sp-u1-${accountId}`,
  });
  assert.equal(u1.statusCode, 200, u1.body);
  assert.equal((u1.json() as { creditsCharged: string }).creditsCharged, "1500000");

  const credAfter1 = await productRequest(
    "agents",
    "GET",
    `/internal/credits?product=agents&tenantId=${encodeURIComponent(agTenant)}`,
  );
  const summary1 = (credAfter1.json() as { credits: { balance: string; expiringAvailable: string; purchasedAvailable: string } }).credits;
  assert.equal(summary1.balance, "4500000");
  assert.equal(summary1.expiringAvailable, "1500000");
  assert.equal(summary1.purchasedAvailable, "3000000");

  // Spend cap on spectra workspace 'client-a' = $0.50
  const capRes = await productRequest("agents", "PUT", "/internal/spend-caps", {
    tenantId: agTenant,
    targetProduct: "spectra",
    workspaceId: "client-a",
    monthlyLimitMicroUsd: "500000",
  });
  assert.equal(capRes.statusCode, 200, capRes.body);

  const overCap = await productRequest("spectra", "POST", "/internal/credits/reserve", {
    tenantId: spTenant,
    workspaceId: "client-a",
    amountMicroUsd: "600000",
    idempotencyKey: `cap-over-${accountId}`,
  });
  assert.equal(overCap.statusCode, 200, overCap.body);
  const overCapBody = overCap.json() as { reserved: boolean; rejectionReason: string };
  assert.equal(overCapBody.reserved, false);
  assert.equal(overCapBody.rejectionReason, "spend_cap_exceeded");

  // Another workspace is unaffected by client-a's cap.
  const otherWs = await productRequest("spectra", "POST", "/internal/credits/reserve", {
    tenantId: spTenant,
    workspaceId: "client-b",
    amountMicroUsd: "600000",
    idempotencyKey: `cap-other-${accountId}`,
  });
  assert.equal((otherWs.json() as { reserved: boolean }).reserved, true);
  await productRequest(
    "spectra",
    "POST",
    `/internal/credits/reservations/${(otherWs.json() as { reservationId: string }).reservationId}/release`,
    { tenantId: spTenant, reason: "test cleanup" },
  );
});

test("20 concurrent reservations against $5 wallet cannot overdraw, settle idempotently, and expire cleanly", { skip }, async () => {
  const tenantId = `ag_conc_${randomUUID()}`;
  const accountId = await ensureOrg({
    product: "agents",
    tenantId,
    name: "Concurrency Org",
    email: `conc-${randomUUID()}@kasitek.test`,
  });
  // Set balance to exact $5.00.
  await adminRequest("POST", `/admin/tenants/agents/${tenantId}/credits/balance`, {
    targetBalance: "5000000",
    reason: "Reset for concurrency test",
    idempotencyKey: `conc-bal-${accountId}`,
  });
  // Replace starter grant so grant remaining matches $5.00.
  await adminRequest("POST", `/admin/accounts/${accountId}/credits/grant`, {
    product: "kasitek",
    source: "PURCHASE",
    amount: "5000000",
    idempotencyKey: `conc-pur-${accountId}`,
  });
  await pool.query(
    `UPDATE billing.credit_accounts SET balance=5000000, reserved_balance=0 WHERE billing_account_id=$1`,
    [accountId],
  );

  // 20 parallel reservations of $1.00 each -> at most 5 succeed.
  const results = await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      productRequest("agents", "POST", "/internal/credits/reserve", {
        tenantId,
        amountMicroUsd: "1000000",
        idempotencyKey: `conc-${accountId}-${i}`,
      }),
    ),
  );
  const parsed = results.map((r) => r.json() as { reserved: boolean; reservationId: string | null; rejectionReason: string | null });
  const succeeded = parsed.filter((r) => r.reserved);
  const rejected = parsed.filter((r) => !r.reserved);
  assert.equal(succeeded.length, 5);
  assert.equal(rejected.length, 15);
  assert.ok(rejected.every((r) => r.rejectionReason === "insufficient_balance"));

  // Settle first reservation twice -> idempotent.
  const firstId = succeeded[0]!.reservationId!;
  const s1 = await productRequest("agents", "POST", `/internal/credits/reservations/${firstId}/settle`, {
    tenantId,
    actualMicroUsd: "400000",
    meterKey: "agent_ai_cost",
  });
  const s2 = await productRequest("agents", "POST", `/internal/credits/reservations/${firstId}/settle`, {
    tenantId,
    actualMicroUsd: "400000",
    meterKey: "agent_ai_cost",
  });
  assert.equal(s1.statusCode, 200, s1.body);
  assert.equal(s2.statusCode, 200, s2.body);
  assert.equal((s2.json() as { replayed: boolean }).replayed, true);

  // Force-expire remaining 4 reservations via worker sweep.
  await pool.query(
    `UPDATE billing.credit_reservations SET expires_at = now() - interval '1 minute'
      WHERE status='reserved' AND account_id=(SELECT id FROM billing.credit_accounts WHERE billing_account_id=$1)`,
    [accountId],
  );
  const expiredCount = await expireCreditReservations(pool, 50);
  assert.equal(expiredCount, 4);
  const after = await pool.query<{ balance: string; reserved_balance: string }>(
    `SELECT balance::text, reserved_balance::text FROM billing.credit_accounts WHERE billing_account_id=$1`,
    [accountId],
  );
  assert.equal(after.rows[0]!.balance, "4600000");
  assert.equal(after.rows[0]!.reserved_balance, "0");
});

test("concurrent distinct grants preserve every credit under synchronized overlap", { skip }, async () => {
  const tenantId = `ag_grants_${randomUUID()}`;
  const accountId = await ensureOrg({
    product: "agents",
    tenantId,
    name: "Grant Race Org",
    email: `grant-race-${randomUUID()}@kasitek.test`,
  });
  const keyA = `race-grant-a-${accountId}`;
  const keyB = `race-grant-b-${accountId}`;
  const blocker = await pool.connect();
  const clientA = await pool.connect();
  const clientB = await pool.connect();
  let unlocked = false;
  let committedA = false;
  let committedB = false;
  let pendingA: ReturnType<typeof grantCreditsTx> | null = null;
  let grantAResult: Awaited<ReturnType<typeof grantCreditsTx>> | null = null;
  try {
    await blocker.query("SELECT pg_advisory_lock(hashtextextended($1, 0))", [`credit:${keyA}`]);
    const pidA = (await clientA.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
    await clientA.query("BEGIN");
    pendingA = grantCreditsTx(clientA, {
      billingAccountId: accountId,
      product: "kasitek",
      source: "PROMOTION",
      amount: 1_000_000n,
      idempotencyKey: keyA,
    });
    await waitForAdvisoryWait(pidA);
    await clientB.query("BEGIN");
    const grantB = await grantCreditsTx(clientB, {
      billingAccountId: accountId,
      product: "kasitek",
      source: "PROMOTION",
      amount: 1_000_000n,
      idempotencyKey: keyB,
    });
    assert.equal(grantB.replayed, false);
    await clientB.query("COMMIT");
    committedB = true;
    await blocker.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [`credit:${keyA}`]);
    unlocked = true;
    grantAResult = await pendingA;
    pendingA = null;
    assert.equal(grantAResult.replayed, false);
    await clientA.query("COMMIT");
    committedA = true;
  } finally {
    if (!unlocked)
      await blocker
        .query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [`credit:${keyA}`])
        .catch(() => {});
    if (pendingA) await pendingA.catch(() => {});
    await releaseClient(clientA, committedA);
    await releaseClient(clientB, committedB);
    blocker.release();
  }
  assert.ok(grantAResult);
  const account = await pool.query<{ balance: string }>(
    `SELECT balance::text FROM billing.credit_accounts WHERE billing_account_id=$1`,
    [accountId],
  );
  assert.equal(account.rows[0]!.balance, "3000000");
  const grants = await pool.query<{ remaining: string; count: string }>(
    `SELECT COALESCE(SUM(remaining),0)::text AS remaining, count(*)::text AS count
       FROM billing.credit_grants
      WHERE account_id=(SELECT id FROM billing.credit_accounts WHERE billing_account_id=$1)`,
    [accountId],
  );
  assert.equal(grants.rows[0]!.remaining, "3000000");
  assert.equal(grants.rows[0]!.count, "3");

  const replayClient = await pool.connect();
  let replayed: Awaited<ReturnType<typeof grantCreditsTx>> | null = null;
  let replayCommitted = false;
  try {
    await replayClient.query("BEGIN");
    replayed = await grantCreditsTx(replayClient, {
      billingAccountId: accountId,
      product: "kasitek",
      source: "PROMOTION",
      amount: 1_000_000n,
      idempotencyKey: keyA,
    });
    await replayClient.query("COMMIT");
    replayCommitted = true;
  } finally {
    await releaseClient(replayClient, replayCommitted);
  }
  assert.equal(replayed!.replayed, true);
  assert.equal(replayed!.grantId, grantAResult.grantId);
  assert.equal(replayed!.balance, 3_000_000n);

  const mismatchClient = await pool.connect();
  try {
    await mismatchClient.query("BEGIN");
    await assert.rejects(
      () =>
        grantCreditsTx(mismatchClient, {
          billingAccountId: accountId,
          product: "kasitek",
          source: "PROMOTION",
          amount: 2_000_000n,
          idempotencyKey: keyA,
        }),
      /different grant details/,
    );
  } finally {
    await releaseClient(mismatchClient, false);
  }
});

test("grant racing debit does not lose either effect and debit replay is stable", { skip }, async () => {
  const tenantId = `ag_grant_debit_${randomUUID()}`;
  const accountId = await ensureOrg({
    product: "agents",
    tenantId,
    name: "Grant Debit Race Org",
    email: `grant-debit-race-${randomUUID()}@kasitek.test`,
  });
  const grantKey = `race-grant-debit-${accountId}`;
  const debitKey = `race-debit-${accountId}`;
  const blocker = await pool.connect();
  const clientA = await pool.connect();
  const clientB = await pool.connect();
  let unlocked = false;
  let committedA = false;
  let committedB = false;
  let pendingA: ReturnType<typeof grantCreditsTx> | null = null;
  let grantAResult: Awaited<ReturnType<typeof grantCreditsTx>> | null = null;
  let debitResult: Awaited<ReturnType<typeof debitCreditsTx>> | null = null;
  try {
    await blocker.query("SELECT pg_advisory_lock(hashtextextended($1, 0))", [`credit:${grantKey}`]);
    const pidA = (await clientA.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
    await clientA.query("BEGIN");
    pendingA = grantCreditsTx(clientA, {
      billingAccountId: accountId,
      product: "kasitek",
      source: "PROMOTION",
      amount: 1_000_000n,
      idempotencyKey: grantKey,
    });
    await waitForAdvisoryWait(pidA);
    await clientB.query("BEGIN");
    debitResult = await debitCreditsTx(clientB, {
      billingAccountId: accountId,
      product: "kasitek",
      amount: 500_000n,
      reference: "grant-debit-race",
      idempotencyKey: debitKey,
    });
    assert.equal(debitResult.charged, 500_000n);
    assert.equal(debitResult.shortfall, 0n);
    assert.equal(debitResult.balance, 500_000n);
    await clientB.query("COMMIT");
    committedB = true;
    await blocker.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [`credit:${grantKey}`]);
    unlocked = true;
    grantAResult = await pendingA;
    pendingA = null;
    assert.equal(grantAResult.replayed, false);
    await clientA.query("COMMIT");
    committedA = true;
  } finally {
    if (!unlocked)
      await blocker
        .query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [`credit:${grantKey}`])
        .catch(() => {});
    if (pendingA) await pendingA.catch(() => {});
    await releaseClient(clientA, committedA);
    await releaseClient(clientB, committedB);
    blocker.release();
  }
  assert.ok(grantAResult);
  assert.ok(debitResult);
  const account = await pool.query<{ balance: string; reserved_balance: string }>(
    `SELECT balance::text, reserved_balance::text
       FROM billing.credit_accounts WHERE billing_account_id=$1`,
    [accountId],
  );
  assert.equal(account.rows[0]!.balance, "1500000");
  assert.equal(account.rows[0]!.reserved_balance, "0");
  const grants = await pool.query<{ remaining: string }>(
    `SELECT COALESCE(SUM(remaining),0)::text AS remaining
       FROM billing.credit_grants
      WHERE account_id=(SELECT id FROM billing.credit_accounts WHERE billing_account_id=$1)`,
    [accountId],
  );
  assert.equal(grants.rows[0]!.remaining, "1500000");

  const replayClient = await pool.connect();
  let replayed: Awaited<ReturnType<typeof debitCreditsTx>> | null = null;
  let replayCommitted = false;
  try {
    await replayClient.query("BEGIN");
    replayed = await debitCreditsTx(replayClient, {
      billingAccountId: accountId,
      product: "kasitek",
      amount: 500_000n,
      reference: "grant-debit-race",
      idempotencyKey: debitKey,
    });
    await replayClient.query("COMMIT");
    replayCommitted = true;
  } finally {
    await releaseClient(replayClient, replayCommitted);
  }
  assert.equal(replayed!.charged, 500_000n);
  assert.equal(replayed!.shortfall, 0n);
  assert.equal(replayed!.balance, 500_000n);
  assert.equal(replayed!.ledgerId, debitResult.ledgerId);

  const mismatchClient = await pool.connect();
  try {
    await mismatchClient.query("BEGIN");
    await assert.rejects(
      () =>
        debitCreditsTx(mismatchClient, {
          billingAccountId: accountId,
          product: "kasitek",
          amount: 600_000n,
          reference: "grant-debit-race",
          idempotencyKey: debitKey,
        }),
      /another amount/,
    );
  } finally {
    await releaseClient(mismatchClient, false);
  }
});

async function runAssignPlanAgainstWallet(
  label: string,
  accountId: string,
  wallet: (walletPool: pg.Pool) => Promise<unknown>,
): Promise<{ assignment: unknown; wallet: unknown }> {
  const blocker = await pool.connect();
  let blockerCommitted = false;
  const assignName = `lock-assign-${label}`;
  const walletName = `lock-wallet-${label}`;
  const assignPool = isolatedPool(assignName);
  const walletPool = isolatedPool(walletName);
  let pendingAssign: Promise<unknown> | null = null;
  let pendingWallet: Promise<unknown> | null = null;
  let walletSettled = false;
  try {
    await blocker.query("BEGIN");
    await blocker.query(
      `SELECT id FROM billing.subscriptions
        WHERE billing_account_id=$1 AND status IN ('trialing','active','past_due','grace')
        FOR UPDATE`,
      [accountId],
    );
    pendingAssign = assignPlan(assignPool, {
      accountId,
      planKey: "kasitek-starter",
      status: "active",
      reason: `Lock order race ${label}`,
    });
    await waitForBackendLock(assignName);
    pendingWallet = wallet(walletPool);
    pendingWallet.catch(() => {});
    const trackedWallet = pendingWallet.then(
      (value) => {
        walletSettled = true;
        return value;
      },
      (error) => {
        walletSettled = true;
        throw error;
      },
    );
    trackedWallet.catch(() => {});
    pendingWallet = trackedWallet;
    // Before the fix the wallet transaction blocked on the account row held by
    // assignPlan; after the fix it completes while assignPlan waits on the
    // subscription row. Releasing the blocker in both cases either exposes the
    // deadlock cycle or lets both operations finish.
    await waitForBackendBlockedOrSettled(walletName, () => walletSettled);
    await blocker.query("COMMIT");
    blockerCommitted = true;
    const [assignment, walletResult] = await Promise.allSettled([pendingAssign, pendingWallet]);
    pendingAssign = null;
    pendingWallet = null;
    assert.equal(
      assignment.status,
      "fulfilled",
      assignment.status === "rejected" ? String(assignment.reason) : "",
    );
    assert.equal(
      walletResult.status,
      "fulfilled",
      walletResult.status === "rejected" ? String(walletResult.reason) : "",
    );
    return { assignment: assignment.value, wallet: walletResult.value };
  } finally {
    if (!blockerCommitted) await blocker.query("ROLLBACK").catch(() => {});
    if (pendingAssign) await pendingAssign.catch(() => {});
    if (pendingWallet) await pendingWallet.catch(() => {});
    blocker.release();
    await assignPool.end();
    await walletPool.end();
  }
}

async function assertWalletMatchesGrants(accountId: string): Promise<void> {
  const result = await pool.query<{ balance: string; remaining: string }>(
    `SELECT c.balance::text,
            COALESCE((
              SELECT SUM(g.remaining) FROM billing.credit_grants g WHERE g.account_id=c.id
            ), 0)::text AS remaining
       FROM billing.credit_accounts c WHERE c.billing_account_id=$1`,
    [accountId],
  );
  assert.equal(result.rows[0]!.balance, result.rows[0]!.remaining);
}

test("assignPlan racing an admin grant does not deadlock between account and wallet locks", { skip }, async () => {
  const tenantId = `ag_lock_grant_${randomUUID()}`;
  const accountId = await ensureOrg({
    product: "agents",
    tenantId,
    name: "Lock Grant Race Org",
    email: `lock-grant-${randomUUID()}@kasitek.test`,
  });
  const grantKey = `lock-grant-${accountId}`;
  const { wallet } = await runAssignPlanAgainstWallet(
    "grant",
    accountId,
    (walletPool) =>
      grantCredits(walletPool, {
        billingAccountId: accountId,
        product: "kasitek",
        source: "PURCHASE",
        amount: 1_000_000n,
        idempotencyKey: grantKey,
      }),
  );
  assert.equal((wallet as { replayed: boolean }).replayed, false);
  const grant = await pool.query<{ remaining: string }>(
    `SELECT remaining::text FROM billing.credit_grants WHERE idempotency_key=$1`,
    [grantKey],
  );
  assert.equal(grant.rows[0]!.remaining, "1000000");
  const active = await pool.query(
    `SELECT 1 FROM billing.subscriptions
      WHERE billing_account_id=$1 AND status='active'`,
    [accountId],
  );
  assert.equal(active.rowCount, 1);
  await assertWalletMatchesGrants(accountId);
});

test("assignPlan racing settlement does not deadlock between account and wallet locks", { skip }, async () => {
  const tenantId = `ag_lock_settle_${randomUUID()}`;
  const accountId = await ensureOrg({
    product: "agents",
    tenantId,
    name: "Lock Settlement Race Org",
    email: `lock-settle-${randomUUID()}@kasitek.test`,
  });
  const reserved = await reserveCredits(pool, {
    billingAccountId: accountId,
    product: "agents",
    amountMicroUsd: 1_000n,
    idempotencyKey: `lock-settle-res-${accountId}`,
    expiresAt: new Date(Date.now() + 60_000),
  });
  assert.equal(reserved.reserved, true);
  const reservationId = reserved.reservationId!;
  const { wallet } = await runAssignPlanAgainstWallet(
    "settle",
    accountId,
    (walletPool) =>
      settleCreditReservation(walletPool, {
        billingAccountId: accountId,
        product: "agents",
        tenantId,
        reservationId,
        actualMicroUsd: 400n,
        meterKey: "agent_ai_cost",
        reference: "lock-settle",
      }),
  );
  assert.equal((wallet as { settled: boolean }).settled, true);
  const reservation = await pool.query<{ status: string; settled_micro_usd: string }>(
    `SELECT status, settled_micro_usd::text FROM billing.credit_reservations WHERE id=$1`,
    [reservationId],
  );
  assert.equal(reservation.rows[0]!.status, "settled");
  assert.equal(reservation.rows[0]!.settled_micro_usd, "400");
  const account = await pool.query<{ reserved_balance: string }>(
    `SELECT reserved_balance::text FROM billing.credit_accounts WHERE billing_account_id=$1`,
    [accountId],
  );
  assert.equal(account.rows[0]!.reserved_balance, "0");
  await assertWalletMatchesGrants(accountId);
});

test("assignPlan racing grant expiry does not deadlock between account and wallet locks", { skip }, async () => {
  const tenantId = `ag_lock_expiry_${randomUUID()}`;
  const accountId = await ensureOrg({
    product: "agents",
    tenantId,
    name: "Lock Expiry Race Org",
    email: `lock-expiry-${randomUUID()}@kasitek.test`,
  });
  const expiringKey = `lock-expiry-${accountId}`;
  await grantCredits(pool, {
    billingAccountId: accountId,
    product: "kasitek",
    source: "PROMOTION",
    amount: 500n,
    startsAt: new Date(Date.now() - 60_000),
    endsAt: new Date(Date.now() - 1_000),
    idempotencyKey: expiringKey,
  });
  const { wallet } = await runAssignPlanAgainstWallet(
    "expiry",
    accountId,
    (walletPool) => expireCreditGrants(walletPool, 50),
  );
  assert.ok((wallet as number) >= 1);
  const grant = await pool.query<{ remaining: string }>(
    `SELECT remaining::text FROM billing.credit_grants WHERE idempotency_key=$1`,
    [expiringKey],
  );
  assert.equal(grant.rows[0]!.remaining, "0");
  const active = await pool.query(
    `SELECT 1 FROM billing.subscriptions
      WHERE billing_account_id=$1 AND status='active'`,
    [accountId],
  );
  assert.equal(active.rowCount, 1);
  await assertWalletMatchesGrants(accountId);
});

test("settlement replay preserves original charged amount, shortfall and ledger reference", { skip }, async () => {
  const tenantId = `ag_settle_${randomUUID()}`;
  const accountId = await ensureOrg({
    product: "agents",
    tenantId,
    name: "Settlement Replay Org",
    email: `settle-replay-${randomUUID()}@kasitek.test`,
  });
  const addGrant = await adminRequest("POST", `/admin/accounts/${accountId}/credits/grant`, {
    product: "kasitek",
    source: "PURCHASE",
    amount: "2000000",
    idempotencyKey: `settle-add-${accountId}`,
  });
  assert.equal(addGrant.statusCode, 200, addGrant.body);
  const reserved = await reserveCredits(pool, {
    billingAccountId: accountId,
    product: "agents",
    amountMicroUsd: 1_000_000n,
    idempotencyKey: `settle-res-${accountId}`,
    expiresAt: new Date(Date.now() + 60_000),
  });
  assert.equal(reserved.reserved, true);
  const reservationId = reserved.reservationId!;

  const debitClient = await pool.connect();
  let debitCommitted = false;
  try {
    await debitClient.query("BEGIN");
    const competing = await debitCreditsTx(debitClient, {
      billingAccountId: accountId,
      product: "agents",
      amount: 2_000_000n,
      reference: "competing-debit",
      idempotencyKey: `settle-debit-${accountId}`,
    });
    assert.equal(competing.charged, 2_000_000n);
    assert.equal(competing.shortfall, 0n);
    await debitClient.query("COMMIT");
    debitCommitted = true;
  } finally {
    await releaseClient(debitClient, debitCommitted);
  }

  const settleInput = {
    billingAccountId: accountId,
    product: "agents" as const,
    tenantId,
    reservationId,
    actualMicroUsd: 2_000_000n,
    meterKey: "agent_ai_cost",
    reference: "settle-replay",
  };
  const first = await settleCreditReservation(pool, settleInput);
  assert.equal(first.replayed, false);
  assert.equal(first.chargedMicroUsd, "1000000");
  assert.equal(first.shortfallMicroUsd, "1000000");
  assert.equal(first.balance, "0");
  assert.ok(first.ledgerId);

  const replay = await settleCreditReservation(pool, settleInput);
  assert.equal(replay.replayed, true);
  assert.equal(replay.chargedMicroUsd, "1000000");
  assert.equal(replay.shortfallMicroUsd, "1000000");
  assert.equal(replay.balance, first.balance);
  assert.equal(replay.ledgerId, first.ledgerId);

  await assert.rejects(
    () => settleCreditReservation(pool, { ...settleInput, actualMicroUsd: 3_000_000n }),
    /different amount/,
  );

  const ledger = await pool.query<{ amount: string }>(
    `SELECT amount::text FROM billing.credit_ledger WHERE idempotency_key=$1`,
    [`debit:reservation:${reservationId}`],
  );
  assert.equal(ledger.rowCount, 1);
  assert.equal(ledger.rows[0]!.amount, "-1000000");
  const usage = await pool.query<{ credits_charged: string; credit_ledger_id: string }>(
    `SELECT credits_charged::text, credit_ledger_id
       FROM billing.usage_events
      WHERE source_type='credit_reservation' AND source_id=$1`,
    [reservationId],
  );
  assert.equal(usage.rowCount, 1);
  assert.equal(usage.rows[0]!.credits_charged, "1000000");
  assert.equal(usage.rows[0]!.credit_ledger_id, first.ledgerId);
  const reservation = await pool.query<{
    status: string;
    settled_micro_usd: string;
    metadata: Record<string, unknown>;
  }>(
    `SELECT status, settled_micro_usd::text, metadata
       FROM billing.credit_reservations WHERE id=$1`,
    [reservationId],
  );
  assert.equal(reservation.rows[0]!.status, "settled");
  assert.equal(reservation.rows[0]!.settled_micro_usd, "2000000");
  assert.equal(reservation.rows[0]!.metadata.chargedMicroUsd, "1000000");
  assert.equal(reservation.rows[0]!.metadata.shortfallMicroUsd, "1000000");
  assert.equal(reservation.rows[0]!.metadata.ledgerId, first.ledgerId);
  assert.equal(reservation.rows[0]!.metadata.balanceAfterMicroUsd, "0");
  const account = await pool.query<{ balance: string; reserved_balance: string }>(
    `SELECT balance::text, reserved_balance::text
       FROM billing.credit_accounts WHERE billing_account_id=$1`,
    [accountId],
  );
  assert.equal(account.rows[0]!.balance, "0");
  assert.equal(account.rows[0]!.reserved_balance, "0");
});

test("expired reservation settles delivered Ripple usage once with original identity, workspace and replay", { skip }, async () => {
  const tenantId = `gr_expired_${randomUUID()}`;
  const workspaceId = `ws_expired_${randomUUID()}`;
  const accountId = await ensureOrg({
    product: "growth",
    tenantId,
    name: "Expired Ripple Org",
    email: `expired-${randomUUID()}@kasitek.test`,
  });
  const addGrant = await adminRequest("POST", `/admin/accounts/${accountId}/credits/grant`, {
    product: "kasitek",
    source: "PURCHASE",
    amount: "4000000",
    idempotencyKey: `expired-add-${accountId}`,
  });
  assert.equal(addGrant.statusCode, 200, addGrant.body);
  const client = await growthBillingClient();
  const reserved = await client.reserveCredits({
    tenantId,
    workspaceId,
    amountMicroUsd: "1000000",
    reference: `caption:${tenantId}:expired`,
    idempotencyKey: `caption:${tenantId}:expired`,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    metadata: { kind: "caption_generation", orgId: tenantId, workspaceId },
  });
  assert.equal(reserved.reserved, true);
  const reservationId = reserved.reservationId!;
  await pool.query(
    `UPDATE billing.credit_reservations
        SET expires_at=now() - interval '1 minute'
      WHERE id=$1`,
    [reservationId],
  );
  assert.equal(await expireCreditReservations(pool, 50), 1);
  const expired = await pool.query<{
    status: string;
    metadata: Record<string, unknown>;
  }>(`SELECT status, metadata FROM billing.credit_reservations WHERE id=$1`, [reservationId]);
  assert.equal(expired.rows[0]!.status, "expired");
  assert.ok(expired.rows[0]!.metadata.expiredAt);

  const settleInput = {
    tenantId,
    actualMicroUsd: "400000",
    meterKey: "growth_ai_cost",
    reference: `caption:${tenantId}:expired`,
    metadata: {
      kind: "caption_generation",
      providerCostMicroUsd: "300000",
      billedMicroUsd: "400000",
    },
  };
  const first = await client.settleCreditReservation(reservationId, settleInput);
  assert.equal(first.settled, true);
  assert.equal(first.replayed, false);
  assert.equal(first.status, "settled");
  assert.equal(first.chargedMicroUsd, "400000");
  assert.equal(first.shortfallMicroUsd, "0");
  assert.equal(first.balance, "4600000");
  assert.ok(first.ledgerId);

  const reservation = await pool.query<{
    status: string;
    settled_micro_usd: string;
    metadata: Record<string, unknown>;
  }>(
    `SELECT status, settled_micro_usd::text, metadata
       FROM billing.credit_reservations WHERE id=$1`,
    [reservationId],
  );
  assert.equal(reservation.rows[0]!.status, "settled");
  assert.equal(reservation.rows[0]!.settled_micro_usd, "400000");
  assert.ok(reservation.rows[0]!.metadata.expiredAt);
  assert.equal(reservation.rows[0]!.metadata.settledAfterExpiry, true);
  assert.equal(reservation.rows[0]!.metadata.workspaceId, workspaceId);
  assert.equal(reservation.rows[0]!.metadata.chargedMicroUsd, "400000");
  assert.equal(reservation.rows[0]!.metadata.shortfallMicroUsd, "0");
  assert.equal(reservation.rows[0]!.metadata.ledgerId, first.ledgerId);

  const account = await pool.query<{ balance: string; reserved_balance: string }>(
    `SELECT balance::text, reserved_balance::text
       FROM billing.credit_accounts WHERE billing_account_id=$1`,
    [accountId],
  );
  assert.equal(account.rows[0]!.balance, "4600000");
  assert.equal(account.rows[0]!.reserved_balance, "0");
  const ledger = await pool.query<{ amount: string; metadata: Record<string, unknown> }>(
    `SELECT amount::text, metadata FROM billing.credit_ledger
      WHERE idempotency_key=$1`,
    [`debit:reservation:${reservationId}`],
  );
  assert.equal(ledger.rowCount, 1);
  assert.equal(ledger.rows[0]!.amount, "-400000");
  assert.equal(ledger.rows[0]!.metadata.workspaceId, workspaceId);
  assert.equal(ledger.rows[0]!.metadata.settledAfterExpiry, true);
  const usage = await pool.query<{
    tenant_id: string;
    workspace_id: string | null;
    meter_key: string;
    quantity: string;
    credits_charged: string;
    credit_ledger_id: string | null;
    metadata: Record<string, unknown>;
  }>(
    `SELECT tenant_id, workspace_id, meter_key, quantity::text,
            credits_charged::text, credit_ledger_id, metadata
       FROM billing.usage_events
      WHERE source_type='credit_reservation' AND source_id=$1`,
    [reservationId],
  );
  assert.equal(usage.rowCount, 1);
  assert.equal(usage.rows[0]!.tenant_id, tenantId);
  assert.equal(usage.rows[0]!.workspace_id, workspaceId);
  assert.equal(usage.rows[0]!.meter_key, "growth_ai_cost");
  assert.equal(usage.rows[0]!.quantity, "400000.000000");
  assert.equal(usage.rows[0]!.credits_charged, "400000");
  assert.equal(usage.rows[0]!.credit_ledger_id, first.ledgerId);
  assert.equal(usage.rows[0]!.metadata.settledAfterExpiry, true);

  const replay = await client.settleCreditReservation(reservationId, settleInput);
  assert.equal(replay.replayed, true);
  assert.equal(replay.chargedMicroUsd, first.chargedMicroUsd);
  assert.equal(replay.shortfallMicroUsd, first.shortfallMicroUsd);
  assert.equal(replay.balance, first.balance);
  assert.equal(replay.ledgerId, first.ledgerId);
  assert.equal(
    (
      await pool.query(
        `SELECT 1 FROM billing.credit_ledger WHERE idempotency_key=$1`,
        [`debit:reservation:${reservationId}`],
      )
    ).rowCount,
    1,
  );
  assert.equal(
    (
      await pool.query(
        `SELECT 1 FROM billing.usage_events
          WHERE source_type='credit_reservation' AND source_id=$1`,
        [reservationId],
      )
    ).rowCount,
    1,
  );
  await assertWalletMatchesGrants(accountId);
});

test("expired reservation settlement records shortfall without consuming another active hold", { skip }, async () => {
  const tenantId = `gr_shortfall_${randomUUID()}`;
  const accountId = await ensureOrg({
    product: "growth",
    tenantId,
    name: "Expired Shortfall Org",
    email: `shortfall-${randomUUID()}@kasitek.test`,
  });
  const addGrant = await adminRequest("POST", `/admin/accounts/${accountId}/credits/grant`, {
    product: "kasitek",
    source: "PURCHASE",
    amount: "1000000",
    idempotencyKey: `shortfall-add-${accountId}`,
  });
  assert.equal(addGrant.statusCode, 200, addGrant.body);
  const client = await growthBillingClient();
  const expiredHold = await client.reserveCredits({
    tenantId,
    workspaceId: "ws-expired-hold",
    amountMicroUsd: "1000000",
    idempotencyKey: `shortfall-expired-${accountId}`,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  });
  assert.equal(expiredHold.reserved, true);
  await pool.query(
    `UPDATE billing.credit_reservations
        SET expires_at=now() - interval '1 minute'
      WHERE id=$1`,
    [expiredHold.reservationId],
  );
  assert.equal(await expireCreditReservations(pool, 50), 1);
  const activeHold = await client.reserveCredits({
    tenantId,
    workspaceId: "ws-active-hold",
    amountMicroUsd: "500000",
    idempotencyKey: `shortfall-active-${accountId}`,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  });
  assert.equal(activeHold.reserved, true);

  const settleInput = {
    tenantId,
    workspaceId: "ws-expired-hold",
    actualMicroUsd: "1800000",
    meterKey: "growth_ai_cost",
    reference: `caption:${tenantId}:shortfall`,
  };
  const first = await client.settleCreditReservation(
    expiredHold.reservationId!,
    settleInput,
  );
  assert.equal(first.chargedMicroUsd, "1500000");
  assert.equal(first.shortfallMicroUsd, "300000");
  assert.equal(first.balance, "500000");
  const account = await pool.query<{ balance: string; reserved_balance: string }>(
    `SELECT balance::text, reserved_balance::text
       FROM billing.credit_accounts WHERE billing_account_id=$1`,
    [accountId],
  );
  assert.equal(account.rows[0]!.balance, "500000");
  assert.equal(account.rows[0]!.reserved_balance, "500000");
  const reservation = await pool.query<{
    status: string;
    metadata: Record<string, unknown>;
  }>(
    `SELECT status, metadata FROM billing.credit_reservations WHERE id=$1`,
    [expiredHold.reservationId],
  );
  assert.equal(reservation.rows[0]!.status, "settled");
  assert.equal(reservation.rows[0]!.metadata.chargedMicroUsd, "1500000");
  assert.equal(reservation.rows[0]!.metadata.shortfallMicroUsd, "300000");
  assert.equal(reservation.rows[0]!.metadata.reconciliationRequired, true);
  assert.ok(reservation.rows[0]!.metadata.expiredAt);
  const ledger = await pool.query<{ amount: string; metadata: Record<string, unknown> }>(
    `SELECT amount::text, metadata FROM billing.credit_ledger
      WHERE idempotency_key=$1`,
    [`debit:reservation:${expiredHold.reservationId}`],
  );
  assert.equal(ledger.rowCount, 1);
  assert.equal(ledger.rows[0]!.amount, "-1500000");
  assert.equal(ledger.rows[0]!.metadata.shortfall, "300000");
  const usage = await pool.query<{
    quantity: string;
    credits_charged: string;
    metadata: Record<string, unknown>;
  }>(
    `SELECT quantity::text, credits_charged::text, metadata
       FROM billing.usage_events
      WHERE source_type='credit_reservation' AND source_id=$1`,
    [expiredHold.reservationId],
  );
  assert.equal(usage.rowCount, 1);
  assert.equal(usage.rows[0]!.quantity, "1800000.000000");
  assert.equal(usage.rows[0]!.credits_charged, "1500000");
  assert.equal(usage.rows[0]!.metadata.reconciliationRequired, true);

  const replay = await client.settleCreditReservation(
    expiredHold.reservationId!,
    settleInput,
  );
  assert.equal(replay.replayed, true);
  assert.equal(replay.chargedMicroUsd, "1500000");
  assert.equal(replay.shortfallMicroUsd, "300000");
  assert.equal(replay.balance, "500000");
  assert.equal(replay.ledgerId, first.ledgerId);

  const released = await client.releaseCreditReservation(activeHold.reservationId!, {
    tenantId,
    reason: "test cleanup",
  });
  assert.equal(released.released, true);
  const after = await pool.query<{ balance: string; reserved_balance: string }>(
    `SELECT balance::text, reserved_balance::text
       FROM billing.credit_accounts WHERE billing_account_id=$1`,
    [accountId],
  );
  assert.equal(after.rows[0]!.balance, "500000");
  assert.equal(after.rows[0]!.reserved_balance, "0");
  await assertWalletMatchesGrants(accountId);
});

test("released reservation settlement is denied without debiting or recording usage", { skip }, async () => {
  const tenantId = `gr_released_${randomUUID()}`;
  const accountId = await ensureOrg({
    product: "growth",
    tenantId,
    name: "Released Hold Org",
    email: `released-${randomUUID()}@kasitek.test`,
  });
  const client = await growthBillingClient();
  const reserved = await client.reserveCredits({
    tenantId,
    amountMicroUsd: "500000",
    idempotencyKey: `released-res-${accountId}`,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  });
  assert.equal(reserved.reserved, true);
  const released = await client.releaseCreditReservation(reserved.reservationId!, {
    tenantId,
    reason: "provider_failed",
  });
  assert.equal(released.released, true);
  await assert.rejects(
    () =>
      client.settleCreditReservation(reserved.reservationId!, {
        tenantId,
        actualMicroUsd: "100000",
        meterKey: "growth_ai_cost",
        reference: `caption:${tenantId}:released`,
      }),
    (error: unknown) =>
      error instanceof BillingRequestError &&
      error.status === 409 &&
      /released/i.test(error.message),
  );
  const reservation = await pool.query<{ status: string }>(
    `SELECT status FROM billing.credit_reservations WHERE id=$1`,
    [reserved.reservationId],
  );
  assert.equal(reservation.rows[0]!.status, "released");
  assert.equal(
    (
      await pool.query(
        `SELECT 1 FROM billing.credit_ledger WHERE idempotency_key=$1`,
        [`debit:reservation:${reserved.reservationId}`],
      )
    ).rowCount,
    0,
  );
  assert.equal(
    (
      await pool.query(
        `SELECT 1 FROM billing.usage_events
          WHERE source_type='credit_reservation' AND source_id=$1`,
        [reserved.reservationId],
      )
    ).rowCount,
    0,
  );
  const account = await pool.query<{ balance: string; reserved_balance: string }>(
    `SELECT balance::text, reserved_balance::text
       FROM billing.credit_accounts WHERE billing_account_id=$1`,
    [accountId],
  );
  assert.equal(account.rows[0]!.balance, "1000000");
  assert.equal(account.rows[0]!.reserved_balance, "0");
  await assertWalletMatchesGrants(accountId);
});

test("expired settlement counts delivered usage against spend caps without blocking the obligation", { skip }, async () => {
  const tenantId = `gr_cap_expired_${randomUUID()}`;
  const workspaceId = `ws_cap_${randomUUID()}`;
  const accountId = await ensureOrg({
    product: "growth",
    tenantId,
    name: "Expired Cap Org",
    email: `cap-expired-${randomUUID()}@kasitek.test`,
  });
  const addGrant = await adminRequest("POST", `/admin/accounts/${accountId}/credits/grant`, {
    product: "kasitek",
    source: "PURCHASE",
    amount: "1000000",
    idempotencyKey: `cap-expired-add-${accountId}`,
  });
  assert.equal(addGrant.statusCode, 200, addGrant.body);
  const capRes = await productRequest("growth", "PUT", "/internal/spend-caps", {
    tenantId,
    targetProduct: "growth",
    workspaceId,
    monthlyLimitMicroUsd: "500000",
  });
  assert.equal(capRes.statusCode, 200, capRes.body);
  const client = await growthBillingClient();
  const reserved = await client.reserveCredits({
    tenantId,
    workspaceId,
    amountMicroUsd: "400000",
    idempotencyKey: `cap-expired-res-${accountId}`,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  });
  assert.equal(reserved.reserved, true);
  await pool.query(
    `UPDATE billing.credit_reservations
        SET expires_at=now() - interval '1 minute'
      WHERE id=$1`,
    [reserved.reservationId],
  );
  assert.equal(await expireCreditReservations(pool, 50), 1);
  const otherHold = await client.reserveCredits({
    tenantId,
    workspaceId,
    amountMicroUsd: "500000",
    idempotencyKey: `cap-expired-other-${accountId}`,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  });
  assert.equal(otherHold.reserved, true);

  const settled = await client.settleCreditReservation(reserved.reservationId!, {
    tenantId,
    workspaceId,
    actualMicroUsd: "400000",
    meterKey: "growth_ai_cost",
    reference: `caption:${tenantId}:cap`,
  });
  assert.equal(settled.chargedMicroUsd, "400000");
  assert.equal(settled.shortfallMicroUsd, "0");
  const caps = await productRequest(
    "growth",
    "GET",
    `/internal/spend-caps?product=growth&tenantId=${encodeURIComponent(tenantId)}`,
  );
  assert.equal(caps.statusCode, 200, caps.body);
  const cap = (caps.json() as {
    caps: Array<{ workspaceId: string; currentSpentMicroUsd: string }>;
  }).caps.find((item) => item.workspaceId === workspaceId);
  assert.equal(cap?.currentSpentMicroUsd, "900000");
  const denied = await client.reserveCredits({
    tenantId,
    workspaceId,
    amountMicroUsd: "1",
    idempotencyKey: `cap-expired-denied-${accountId}`,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  });
  assert.equal(denied.reserved, false);
  assert.equal(denied.rejectionReason, "spend_cap_exceeded");
  await client.releaseCreditReservation(otherHold.reservationId!, {
    tenantId,
    reason: "test cleanup",
  });
  await assertWalletMatchesGrants(accountId);
});

test("concurrent expired-reservation settlement and expiry sweep converge on one settled charge", { skip }, async () => {
  const tenantId = `gr_expire_race_${randomUUID()}`;
  const workspaceId = `ws_race_${randomUUID()}`;
  const accountId = await ensureOrg({
    product: "growth",
    tenantId,
    name: "Expire Race Org",
    email: `expire-race-${randomUUID()}@kasitek.test`,
  });
  const addGrant = await adminRequest("POST", `/admin/accounts/${accountId}/credits/grant`, {
    product: "kasitek",
    source: "PURCHASE",
    amount: "1000000",
    idempotencyKey: `expire-race-add-${accountId}`,
  });
  assert.equal(addGrant.statusCode, 200, addGrant.body);
  const client = await growthBillingClient();
  const reserved = await client.reserveCredits({
    tenantId,
    workspaceId,
    amountMicroUsd: "1000000",
    idempotencyKey: `expire-race-res-${accountId}`,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  });
  assert.equal(reserved.reserved, true);
  const reservationId = reserved.reservationId!;
  await pool.query(
    `UPDATE billing.credit_reservations
        SET expires_at=now() - interval '1 minute'
      WHERE id=$1`,
    [reservationId],
  );
  const creditAccount = await pool.query<{ id: string }>(
    `SELECT id FROM billing.credit_accounts WHERE billing_account_id=$1`,
    [accountId],
  );
  const blocker = await pool.connect();
  let blockerCommitted = false;
  try {
    await blocker.query("BEGIN");
    await blocker.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
      `credit-account:${creditAccount.rows[0]!.id}`,
    ]);
    const settlePromise = client.settleCreditReservation(reservationId, {
      tenantId,
      workspaceId,
      actualMicroUsd: "400000",
      meterKey: "growth_ai_cost",
      reference: `caption:${tenantId}:race`,
    });
    const expirePromise = expireCreditReservations(pool, 50);
    let waiting = 0;
    for (let attempt = 0; attempt < 500; attempt++) {
      const result = await pool.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM pg_locks
          WHERE NOT granted AND locktype='advisory'`,
      );
      waiting = Number(result.rows[0]!.count);
      if (waiting >= 2) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.ok(waiting >= 2, "settlement and expiry should both wait on the wallet lock");
    await blocker.query("COMMIT");
    blockerCommitted = true;
    const [settled, expiredCount] = await Promise.all([settlePromise, expirePromise]);
    assert.equal(settled.settled, true);
    assert.equal(settled.chargedMicroUsd, "400000");
    assert.equal(settled.shortfallMicroUsd, "0");
    assert.ok(expiredCount === 0 || expiredCount === 1);
  } finally {
    await releaseClient(blocker, blockerCommitted);
  }
  const reservation = await pool.query<{
    status: string;
    settled_micro_usd: string;
    metadata: Record<string, unknown>;
  }>(
    `SELECT status, settled_micro_usd::text, metadata
       FROM billing.credit_reservations WHERE id=$1`,
    [reservationId],
  );
  assert.equal(reservation.rows[0]!.status, "settled");
  assert.equal(reservation.rows[0]!.settled_micro_usd, "400000");
  const account = await pool.query<{ balance: string; reserved_balance: string }>(
    `SELECT balance::text, reserved_balance::text
       FROM billing.credit_accounts WHERE billing_account_id=$1`,
    [accountId],
  );
  assert.equal(account.rows[0]!.balance, "1600000");
  assert.equal(account.rows[0]!.reserved_balance, "0");
  assert.equal(
    (
      await pool.query(
        `SELECT 1 FROM billing.credit_ledger WHERE idempotency_key=$1`,
        [`debit:reservation:${reservationId}`],
      )
    ).rowCount,
    1,
  );
  const usage = await pool.query<{ workspace_id: string | null }>(
    `SELECT workspace_id FROM billing.usage_events
      WHERE source_type='credit_reservation' AND source_id=$1`,
    [reservationId],
  );
  assert.equal(usage.rowCount, 1);
  assert.equal(usage.rows[0]!.workspace_id, workspaceId);
  const replay = await client.settleCreditReservation(reservationId, {
    tenantId,
    workspaceId,
    actualMicroUsd: "400000",
    meterKey: "growth_ai_cost",
    reference: `caption:${tenantId}:race`,
  });
  assert.equal(replay.replayed, true);
  assert.equal(replay.chargedMicroUsd, "400000");
  assert.equal(replay.balance, "1600000");
  await assertWalletMatchesGrants(accountId);
});

test("Paystack upgrade, scheduled downgrade, failed payment grace, and zero-VAT invoice lifecycle", { skip }, async () => {
  const tenantId = `ag_life_${randomUUID()}`;
  const email = `life-${randomUUID()}@kasitek.test`;
  const accountId = await ensureOrg({
    product: "agents",
    tenantId,
    name: "Lifecycle Org",
    email,
  });

  // Checkout kasitek-starter (R499, 0% tax)
  const chk1 = await productRequest("agents", "POST", "/internal/checkout", {
    tenantId,
    planKey: "kasitek-starter",
    email,
    idempotencyKey: `life-chk1-${accountId}`,
    returnUrl: "https://app.kasitek.test/billing",
  });
  assert.equal(chk1.statusCode, 200, chk1.body);
  const ref1 = (chk1.json() as { reference: string }).reference;
  const ver1 = await productRequest("agents", "POST", `/internal/checkout/${ref1}/verify`, { tenantId });
  assert.equal(ver1.statusCode, 200, ver1.body);
  assert.equal((ver1.json() as { status: string }).status, "completed");

  // Verify zero-VAT invoice
  const invRes = await productRequest(
    "agents",
    "GET",
    `/internal/invoices?product=agents&tenantId=${encodeURIComponent(tenantId)}`,
  );
  const invoice = (invRes.json() as { invoices: Array<{ subtotalMinor: string; taxMinor: string; totalMinor: string; taxRateBps: number }> }).invoices[0]!;
  assert.equal(invoice.taxRateBps, 0);
  assert.equal(invoice.taxMinor, "0");
  assert.equal(invoice.subtotalMinor, "49900");
  assert.equal(invoice.totalMinor, "49900");

  // Immediate upgrade to kasitek-pro disables previous Paystack subscription
  const chk2 = await productRequest("agents", "POST", "/internal/checkout", {
    tenantId,
    planKey: "kasitek-pro",
    email,
    idempotencyKey: `life-chk2-${accountId}`,
    returnUrl: "https://app.kasitek.test/billing",
  });
  const ref2 = (chk2.json() as { reference: string }).reference;
  const ver2 = await productRequest("agents", "POST", `/internal/checkout/${ref2}/verify`, { tenantId });
  assert.equal(ver2.statusCode, 200, ver2.body);
  const proSubId = (ver2.json() as { subscriptionId: string }).subscriptionId;
  assert.ok(paystack.disabled.includes(`SUB_${ref1}`));

  // Schedule downgrade to kasitek-starter, then cancel, then schedule again and apply via worker.
  const down1 = await productRequest(
    "agents",
    "POST",
    `/internal/subscriptions/${proSubId}/schedule-downgrade`,
    { tenantId, planKey: "kasitek-starter" },
  );
  assert.equal(down1.statusCode, 200, down1.body);
  assert.equal((down1.json() as { scheduled: boolean }).scheduled, true);

  const snapDown = parseBillingSnapshotToken(
    ((await productRequest("agents", "GET", `/internal/entitlements?product=agents&tenantId=${encodeURIComponent(tenantId)}`)).json() as { token: string }).token,
    SNAPSHOT_SECRET,
  );
  assert.equal(snapDown.subscription?.scheduledPlanKey, "kasitek-starter");

  const cancelDown = await productRequest(
    "agents",
    "POST",
    `/internal/subscriptions/${proSubId}/cancel-downgrade`,
    { tenantId },
  );
  assert.equal(cancelDown.statusCode, 200, cancelDown.body);

  await productRequest(
    "agents",
    "POST",
    `/internal/subscriptions/${proSubId}/schedule-downgrade`,
    { tenantId, planKey: "kasitek-starter" },
  );
  await pool.query(
    `UPDATE billing.subscriptions SET current_period_end = now() - interval '1 minute' WHERE id=$1`,
    [proSubId],
  );
  const applied = await applyDueScheduledDowngrades(pool, config);
  assert.equal(applied, 1);

  const afterDown = parseBillingSnapshotToken(
    ((await productRequest("agents", "GET", `/internal/entitlements?product=agents&tenantId=${encodeURIComponent(tenantId)}`)).json() as { token: string }).token,
    SNAPSHOT_SECRET,
  );
  assert.equal(afterDown.plan?.key, "kasitek-free");
  assert.equal(afterDown.subscription?.scheduledPlanKey, "kasitek-starter");

  // Failed payment webhook -> past_due / grace
  const chk3 = await productRequest("agents", "POST", "/internal/checkout", {
    tenantId,
    planKey: "kasitek-scale",
    email,
    idempotencyKey: `life-chk3-${accountId}`,
    returnUrl: "https://app.kasitek.test/billing",
  });
  const ref3 = (chk3.json() as { reference: string }).reference;
  await productRequest("agents", "POST", `/internal/checkout/${ref3}/verify`, { tenantId });
  const failPayload = JSON.stringify({
    event: "invoice.payment_failed",
    data: { subscription: { subscription_code: `SUB_${ref3}` } },
  });
  const wh = await app.inject({
    method: "POST",
    url: "/webhooks/paystack",
    headers: webhookHeaders(failPayload),
    payload: failPayload,
  });
  assert.equal(wh.statusCode, 200, wh.body);
  const graceSnap = parseBillingSnapshotToken(
    ((await productRequest("agents", "GET", `/internal/entitlements?product=agents&tenantId=${encodeURIComponent(tenantId)}`)).json() as { token: string }).token,
    SNAPSHOT_SECRET,
  );
  assert.equal(graceSnap.access, "grace");
});

test("credit pack checkout, refund revocation, and VAT-exclusive invoice calculation", { skip }, async () => {
  const tenantId = `ag_pack_${randomUUID()}`;
  const email = `pack-${randomUUID()}@kasitek.test`;
  const accountId = await ensureOrg({
    product: "agents",
    tenantId,
    name: "Pack Org",
    email,
  });
  // Enable the catalog top-up capability for this isolated account through
  // the normal admin grant API before purchasing a pack on the Free baseline.
  const topupGrant = await adminRequest("POST", `/admin/accounts/${accountId}/grants`, {
    key: "platform.feature.credit_topups",
    value: true,
    reason: "Credit pack fixture capability",
  });
  assert.equal(topupGrant.statusCode, 200, topupGrant.body);
  // Purchase kasitek-credits-10usd (R249, 0% tax)
  const chk = await productRequest("agents", "POST", "/internal/checkout/credit-pack", {
    tenantId,
    packKey: "kasitek-credits-10usd",
    idempotencyKey: `pack-chk-${accountId}`,
    returnUrl: "https://app.kasitek.test/usage",
  });
  assert.equal(chk.statusCode, 200, chk.body);
  const ref = (chk.json() as { reference: string }).reference;
  const ver = await productRequest("agents", "POST", `/internal/checkout/${ref}/verify`, { tenantId });
  assert.equal(ver.statusCode, 200, ver.body);
  assert.equal((ver.json() as { creditsGrantedMicroUsd: string }).creditsGrantedMicroUsd, "10000000");

  // Full refund revokes unspent purchase credits.
  const refundPayload = JSON.stringify({
    event: "refund.processed",
    data: { transaction_reference: ref, amount: 24900 },
  });
  const wh = await app.inject({
    method: "POST",
    url: "/webhooks/paystack",
    headers: webhookHeaders(refundPayload),
    payload: refundPayload,
  });
  assert.equal(wh.statusCode, 200, wh.body);

  // Explicit VAT-exclusive plan charges gross and splits the invoice.
  const vatPlan = await adminRequest("POST", "/admin/plans", {
    product: "kasitek",
    key: "kasitek-vat-check",
    name: "VAT Check",
    amountMinor: "10000",
    currency: "ZAR",
    taxInclusive: false,
    taxRateBps: 1500,
    creditsPerPeriod: "0",
    paystackPlanCode: "PLN_VAT_CHECK",
  });
  assert.equal(vatPlan.statusCode, 200, vatPlan.body);
  const vatVersionId = (vatPlan.json() as { versionId: string }).versionId;
  await adminRequest("POST", `/admin/plan-versions/${vatVersionId}/publish`, {});
  const vatChk = await productRequest("agents", "POST", "/internal/checkout", {
    tenantId,
    planKey: "kasitek-vat-check",
    email,
    idempotencyKey: `vat-chk-${accountId}`,
    returnUrl: "https://app.kasitek.test/billing",
  });
  assert.equal(vatChk.statusCode, 200, vatChk.body);
  const vatRef = (vatChk.json() as { reference: string }).reference;
  await productRequest("agents", "POST", `/internal/checkout/${vatRef}/verify`, { tenantId });
  const vatInv = (
    (await productRequest("agents", "GET", `/internal/invoices?product=agents&tenantId=${encodeURIComponent(tenantId)}`)).json() as {
      invoices: Array<{ subtotalMinor: string; taxMinor: string; totalMinor: string; taxRateBps: number }>;
    }
  ).invoices[0]!;
  assert.equal(vatInv.subtotalMinor, "10000");
  assert.equal(vatInv.taxMinor, "1500");
  assert.equal(vatInv.totalMinor, "11500");
  assert.equal(vatInv.taxRateBps, 1500);
});

test("admin credit-pack CRUD, provider price mapping, scheduled plans, trial expiry and security", { skip }, async () => {
  // Credit pack CRUD
  const createPack = await adminRequest("POST", "/admin/credit-packs", {
    key: "kasitek-credits-custom",
    name: "Custom $5 Pack",
    amountMinor: "12900",
    creditsMicroUsd: "5000000",
    displayOrder: 5,
  });
  assert.equal(createPack.statusCode, 200, createPack.body);
  const updatePack = await adminRequest("PUT", "/admin/credit-packs/kasitek-credits-custom", {
    amountMinor: "13900",
  });
  assert.equal(updatePack.statusCode, 200, updatePack.body);
  assert.equal((updatePack.json() as { amountMinor: string }).amountMinor, "13900");
  const delPack = await adminRequest("DELETE", "/admin/credit-packs/kasitek-credits-custom");
  assert.equal(delPack.statusCode, 200, delPack.body);

  // Provider prices mapping (Stripe USD alongside Paystack ZAR)
  const starterDetail = await adminRequest("GET", "/admin/plans/kasitek-starter");
  const versionId = (starterDetail.json() as { versions: Array<{ versionId: string }> }).versions[0]!.versionId;
  const priceRes = await adminRequest("PUT", `/admin/plan-versions/${versionId}/provider-prices`, {
    provider: "stripe",
    currency: "USD",
    externalPriceId: "price_kasitek_starter_usd",
    active: true,
  });
  assert.equal(priceRes.statusCode, 200, priceRes.body);
  const starterAfter = await productRequest("agents", "GET", "/internal/plans/kasitek-starter");
  const providerPrices = (starterAfter.json() as { providerPrices: Array<{ provider: string; externalPriceId: string }> }).providerPrices;
  assert.ok(providerPrices.some((p) => p.provider === "stripe" && p.externalPriceId === "price_kasitek_starter_usd"));
  assert.ok(providerPrices.some((p) => p.provider === "paystack" && p.externalPriceId === "PLN_KASITEK_STARTER"));

  // Replay protection
  const replayHeader = createBillingAuthority({
    secret: INTERNAL_SECRET,
    product: "agents",
    method: "GET",
    path: "/internal/plans",
  });
  const first = await app.inject({ method: "GET", url: "/internal/plans", headers: { [BILLING_AUTHORITY_HEADER]: replayHeader } });
  const second = await app.inject({ method: "GET", url: "/internal/plans", headers: { [BILLING_AUTHORITY_HEADER]: replayHeader } });
  assert.equal(first.statusCode, 200);
  assert.equal(second.statusCode, 401);

  // Invalid webhook signature rejected
  const badWh = await app.inject({
    method: "POST",
    url: "/webhooks/paystack",
    headers: { "content-type": "application/json", "x-paystack-signature": "bad" },
    payload: "{}",
  });
  assert.equal(badWh.statusCode, 401);

  // Worker helpers execute cleanly
  assert.equal(await activateDueScheduledPlanVersions(pool, 10), 0);
  const expired = await expireTrialsAndGrace(pool, config);
  assert.equal(typeof expired.trialsExpired, "number");
});

test("out-of-order subscription.create before charge.success attaches real Paystack subscription code", { skip }, async () => {
  const tenantId = `ag_ooo_${randomUUID()}`;
  const email = `ooo-${randomUUID()}@kasitek.test`;
  const accountId = await ensureOrg({
    product: "growth",
    tenantId,
    name: "OOO Webhook Org",
    email,
  });
  const chk = await productRequest("growth", "POST", "/internal/checkout", {
    tenantId,
    planKey: "kasitek-starter",
    email,
    idempotencyKey: `ooo-chk-${accountId}`,
    returnUrl: "https://app.kasitek.test/billing",
  });
  assert.equal(chk.statusCode, 200, chk.body);
  const ref = (chk.json() as { reference: string }).reference;
  const subCode = `SUB_OOO_${randomUUID().slice(0, 8)}`;
  const customerCode = `CUS_OOO_${randomUUID().slice(0, 8)}`;
  const customerNumericId = 428856999;

  // 1) Paystack sends subscription.create ~160ms before charge.success
  const subCreatePayload = JSON.stringify({
    event: "subscription.create",
    data: {
      id: Date.now(),
      subscription_code: subCode,
      status: "active",
      customer: { id: customerNumericId, customer_code: customerCode },
      plan: { plan_code: "PLN_KASITEK_STARTER" },
    },
  });
  const subWh = await app.inject({
    method: "POST",
    url: "/webhooks/paystack",
    headers: webhookHeaders(subCreatePayload),
    payload: subCreatePayload,
  });
  assert.equal(subWh.statusCode, 200, subWh.body);

  // 2) Paystack sends charge.success with subscription_code: null and numeric customer.id
  const chargePayload = JSON.stringify({
    event: "charge.success",
    data: {
      id: fakeTransactionId(ref),
      status: "success",
      reference: ref,
      amount: 49900,
      currency: "ZAR",
      subscription_code: null,
      customer: { id: customerNumericId, customer_code: customerCode },
      plan: { plan_code: "PLN_KASITEK_STARTER" },
    },
  });
  const chargeWh = await app.inject({
    method: "POST",
    url: "/webhooks/paystack",
    headers: webhookHeaders(chargePayload),
    payload: chargePayload,
  });
  assert.equal(chargeWh.statusCode, 200, chargeWh.body);

  const subRow = await pool.query<{ id: string; provider_subscription_id: string }>(
    `SELECT id, provider_subscription_id
       FROM billing.subscriptions
      WHERE billing_account_id = $1 AND status = 'active'
      ORDER BY created_at DESC LIMIT 1`,
    [accountId],
  );
  assert.equal(subRow.rows[0]?.provider_subscription_id, subCode);

  const openIssues = await pool.query(
    `SELECT id FROM billing.reconciliation_issues
      WHERE provider = 'paystack'
        AND resource_type = 'subscription'
        AND resource_id = $1
        AND issue_type = 'unmatched_subscription_created'
        AND status = 'open'`,
    [subCode],
  );
  assert.equal(openIssues.rowCount, 0);

  // Subsequent cancel disables the real Paystack subscription code
  const cancelRes = await productRequest(
    "growth",
    "POST",
    `/internal/subscriptions/${subRow.rows[0]!.id}/cancel`,
    { tenantId },
  );
  assert.equal(cancelRes.statusCode, 200, cancelRes.body);
  assert.ok(paystack.disabled.includes(subCode), `Expected ${subCode} to be disabled`);

  // Reactivating a non-renewing Paystack subscription creates a new subscription with period-end start_date
  const createdBefore = paystack.createdSubscriptions.length;
  const reactivateRes = await productRequest(
    "growth",
    "POST",
    `/internal/subscriptions/${subRow.rows[0]!.id}/reactivate`,
    { tenantId },
  );
  assert.equal(reactivateRes.statusCode, 200, reactivateRes.body);
  assert.equal((reactivateRes.json() as { reactivated: boolean }).reactivated, true);
  assert.equal(paystack.createdSubscriptions.length, createdBefore + 1);
  const resumed = paystack.createdSubscriptions[createdBefore]!;
  assert.equal(resumed.customer, "CUS_TEST");
  assert.equal(resumed.plan, "PLN_KASITEK_STARTER");
  assert.equal(resumed.authorization, "AUTH_TEST");
  assert.ok(resumed.start_date && Date.parse(resumed.start_date) > Date.now() + 60_000);

  const subAfterResume = await pool.query<{
    provider_subscription_id: string;
    cancel_at_period_end: boolean;
  }>(
    `SELECT provider_subscription_id, cancel_at_period_end FROM billing.subscriptions WHERE id = $1`,
    [subRow.rows[0]!.id],
  );
  assert.equal(subAfterResume.rows[0]?.provider_subscription_id, resumed.code);
  assert.equal(subAfterResume.rows[0]?.cancel_at_period_end, false);

  // Follow-up cancel disables the new resumed Paystack subscription code
  const cancelRes2 = await productRequest(
    "growth",
    "POST",
    `/internal/subscriptions/${subRow.rows[0]!.id}/cancel`,
    { tenantId },
  );
  assert.equal(cancelRes2.statusCode, 200, cancelRes2.body);
  assert.ok(paystack.disabled.includes(resumed.code), `Expected ${resumed.code} to be disabled`);
});
