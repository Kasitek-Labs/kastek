import test from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  billingSnapshotToken,
  verifyBillingAuthority,
} from "@kasitek-labs/server-support/billing-authority";
import { analyticsFixture } from "./analytics-fixture.js";
import { buildApp } from "../src/app.js";
import { readConfig } from "../src/config.js";
import { registerBillingRoutes } from "../src/controllers/billing.js";
import { registerConsoleBillingRoutes } from "../src/controllers/console-billing.js";
import { tokenHash } from "../src/middleware.js";

const BILLING_SECRET = "agency-console-billing-secret-000000000000000";
const SNAPSHOT_SECRET = "agency-console-snapshot-secret-0000000000000";
const SERVICE_TOKEN = "core-agency-service-token-0000000000000000";
const ISSUER = "https://id.agency.test";

interface BillingRequest {
  method: string;
  path: string;
  product: string;
  tenantId: string | null;
  body: Record<string, unknown>;
  hasAuthority: boolean;
}

function snapshot(product: string, tenantId: string) {
  const now = new Date();
  return {
    version: 1,
    accountId: `acct_${tenantId}`,
    product,
    tenantId,
    revision: "1",
    access: "active",
    plan: { key: "kasitek-pro", name: "Pro", version: 1 },
    subscription: {
      id: "sub_shared",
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
    features: {
      "agency.feature.agents": true,
      "agency.feature.client_portal": true,
      "agency.feature.white_label": true,
      "platform.feature.credit_topups": true,
    },
    effectiveFeatures: {
      "platform.feature.credit_topups": true,
    },
    limits: { "limit.agency_workspaces": "2" },
    meters: { agency_agent_commands: { used: "0", limit: "100" } },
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
  const requests: BillingRequest[] = [];
  const server: Server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString("utf8");
    const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    const tenantId =
      typeof body.tenantId === "string"
        ? body.tenantId
        : url.searchParams.get("tenantId");
    let product = "";
    let authorityValid = false;
    try {
      const authority = await verifyBillingAuthority(
        String(request.headers["x-kasitek-billing-authority"] ?? ""),
        {
          secret: BILLING_SECRET,
          product: "agency",
          method: request.method ?? "",
          path: url.pathname,
          body: raw,
        },
      );
      product = authority.product;
      authorityValid = true;
    } catch {
      authorityValid = false;
    }
    requests.push({
      method: request.method ?? "",
      path: url.pathname,
      product,
      tenantId,
      body,
      hasAuthority: authorityValid,
    });
    const send = (status: number, value: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(value));
    };
    if (request.method === "POST" && url.pathname === "/internal/accounts/ensure") {
      return send(200, {
        accountId: `acct_${String(body.tenantId)}`,
        product: "agency",
        tenantId: body.tenantId,
        revision: "1",
      });
    }
    if (request.method === "GET" && url.pathname === "/internal/entitlements") {
      const tenant = tenantId ?? "";
      const value = snapshot("agency", tenant);
      return send(200, {
        snapshot: value,
        token: billingSnapshotToken(value as never, SNAPSHOT_SECRET),
      });
    }
    if (request.method === "GET" && url.pathname === "/internal/account") {
      const tenant = tenantId ?? "";
      return send(200, {
        account: {
          id: `acct_${tenant}`,
          name: "Partner A",
          currency: "ZAR",
          payerOrganizationId: tenant,
        },
        links: [{ product: "agency", tenantId: tenant, role: "payer", status: "active" }],
        subscriptions: [
          {
            id: "sub_shared",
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
    if (request.method === "GET" && url.pathname === "/internal/invoices") {
      const invoiceId =
        tenantId === "agency_partner:prt_a"
          ? "inv_a"
          : tenantId === "agency_partner:prt_b"
            ? "inv_b"
            : "inv_other";
      return send(200, {
        invoices: [
          {
            id: invoiceId,
            invoiceNumber: invoiceId === "inv_a" ? "KS-2027-000001" : "KS-2027-000002",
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
            lines: [
              {
                id: "line_1",
                description: "Pro — one billing period",
                quantity: 1,
                unitAmountMinor: "49900",
                amountMinor: "49900",
                product: "kasitek",
                planKey: "kasitek-pro",
              },
            ],
          },
        ],
      });
    }
    if (request.method === "GET" && url.pathname === "/internal/plans") {
      return send(200, {
        plans: [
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
            entitlements: [
              {
                key: "agency.feature.white_label",
                value: true,
                product: "agency",
                kind: "feature",
                name: "White-label",
                description: null,
                unit: null,
                metadata: {},
                implementationStatus: "implemented",
                visibleToCustomer: true,
                displayGroup: "Vessel",
                displayOrder: 1,
              },
              {
                key: "agency.feature.bulk_templates",
                value: true,
                product: "agency",
                kind: "feature",
                name: "Bulk templates",
                description: null,
                unit: null,
                metadata: {},
                implementationStatus: "product_pending",
                visibleToCustomer: false,
                displayGroup: "Vessel",
                displayOrder: 2,
              },
            ],
          },
        ],
      });
    }
    if (request.method === "GET" && url.pathname === "/internal/credit-packs") {
      return send(200, {
        packs: [
          {
            key: "kasitek-credits-10usd",
            product: "kasitek",
            name: "$10 credits",
            description: null,
            currency: "ZAR",
            amountMinor: "24900",
            taxInclusive: false,
            taxRateBps: 0,
            grossAmountMinor: "24900",
            creditsMicroUsd: "10000000",
            expiresInDays: null,
            displayOrder: 1,
            active: true,
          },
        ],
      });
    }
    if (request.method === "GET" && url.pathname === "/internal/credits") {
      const tenant = tenantId ?? "";
      const value = snapshot("agency", tenant);
      return send(200, {
        credits: value.credits,
        grants: [
          {
            id: "grant_1",
            source: "PURCHASE",
            amount: 10000000,
            remainingAmount: 9000000,
            startsAt: new Date().toISOString(),
            endsAt: null,
            reference: "ref_initial",
          },
        ],
        ledger: [],
      });
    }
    if (request.method === "GET" && url.pathname === "/internal/activations") {
      return send(200, {
        activations: [
          {
            product: "agency",
            name: "KasiTek Agency",
            description: null,
            tenantMode: "multi",
            status: "active",
            tenants: [{ tenantId: tenantId ?? "", role: "payer", status: "active" }],
          },
        ],
      });
    }
    if (request.method === "GET" && url.pathname === "/internal/spend-caps") {
      return send(200, { caps: [] });
    }
    if (request.method === "PUT" && url.pathname === "/internal/spend-caps") {
      return send(200, {
        id: "cap_1",
        product: body.targetProduct,
        workspaceId: body.workspaceId ?? null,
        monthlyLimitMicroUsd: String(body.monthlyLimitMicroUsd),
        active: body.active !== false,
      });
    }
    if (request.method === "DELETE" && url.pathname.startsWith("/internal/spend-caps/")) {
      return send(200, { deleted: true });
    }
    if (request.method === "POST" && url.pathname === "/internal/checkout") {
      return send(200, {
        reference: "ref_plan",
        authorizationUrl: "https://paystack.test/checkout/plan",
        planKey: String(body.planKey),
        reused: false,
      });
    }
    if (request.method === "POST" && url.pathname === "/internal/checkout/credit-pack") {
      return send(200, {
        reference: "ref_pack",
        authorizationUrl: "https://paystack.test/checkout/pack",
        packKey: String(body.packKey),
        reused: false,
      });
    }
    if (request.method === "POST" && url.pathname.endsWith("/verify")) {
      return send(200, {
        reference: "ref_plan",
        status: "completed",
        subscriptionId: "sub_shared",
        invoiceId: "inv_a",
      });
    }
    if (request.method === "POST" && url.pathname.endsWith("/manage-link")) {
      return send(200, {
        link: "https://paystack.com/manage/subscriptions/SUB_test?subscription_token=fixture",
        subscriptionId: "sub_shared",
        provider: "paystack",
      });
    }
    if (request.method === "POST" && url.pathname.startsWith("/internal/subscriptions/")) {
      if (url.pathname.endsWith("/schedule-downgrade")) {
        return send(200, {
          scheduled: true,
          planKey: String(body.planKey),
          planName: "Starter",
          effectiveAt: null,
          amountDueMinor: "0",
          currency: "ZAR",
          requiresPayment: false,
        });
      }
      if (url.pathname.endsWith("/cancel-downgrade")) {
        return send(200, { canceled: true });
      }
      if (url.pathname.endsWith("/cancel")) {
        return send(200, { canceled: true, cancelAtPeriodEnd: true });
      }
      if (url.pathname.endsWith("/reactivate")) {
        return send(200, { reactivated: true });
      }
      return send(404, { error: "not found" });
    }
    if (request.method === "GET" && url.pathname === "/internal/usage") {
      return send(200, {
        from: new Date().toISOString(),
        to: new Date().toISOString(),
        daily: [],
        previousDaily: [],
        breakdown: [],
        models: [],
        creditsUsed: "0",
        operations: "0",
        credits: snapshot("agency", tenantId ?? "").credits,
        recent: [],
      });
    }
    const detail = /^\/internal\/invoices\/([^/]+)(?:\/(pdf|resend))?$/.exec(url.pathname);
    if (detail) {
      const invoiceId = decodeURIComponent(detail[1]!);
      const action = detail[2] ?? null;
      const owner =
        invoiceId === "inv_a"
          ? "agency_partner:prt_a"
          : invoiceId === "inv_b"
            ? "agency_partner:prt_b"
            : null;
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
        paymentReference: "ref_initial",
        lines: [
          {
            id: "line_1",
            description: "Pro — one billing period",
            quantity: 1,
            unitAmountMinor: "49900",
            amountMinor: "49900",
            product: "kasitek",
            planKey: "kasitek-pro",
          },
        ],
        creditNotes: [
          {
            id: `cn_${invoiceId}`,
            creditNoteNumber: "CN-2027-000001",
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
        return send(200, {
          filename: `${invoice.invoiceNumber}.pdf`,
          contentType: "application/pdf",
          base64: Buffer.from(`%PDF-1.4 ${invoice.invoiceNumber}`).toString("base64"),
        });
      }
      if (action === "resend" && request.method === "POST") {
        if (typeof body.idempotencyKey !== "string" || !body.idempotencyKey) {
          return send(400, { error: "Resend idempotency key is required" });
        }
        return send(200, {
          queued: true,
          notificationId: `ntf_${invoiceId}_${body.idempotencyKey}`,
          replayed: false,
        });
      }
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

function identity(issuer: string, subject: string) {
  return Buffer.from(JSON.stringify({ issuer, subject }), "utf8").toString("base64url");
}

function headersFor(
  subject: string,
  context?: string,
  options: { token?: string; issuer?: string; extra?: Record<string, string> } = {},
) {
  return {
    authorization: `Bearer ${options.token ?? SERVICE_TOKEN}`,
    "x-kasitek-console-identity": identity(options.issuer ?? ISSUER, subject),
    ...(context ? { "x-kasitek-console-context": context } : {}),
    ...(options.extra ?? {}),
  };
}

test(
  "Agency partner console billing authorizes verified Ory members and isolates partners, wallet, caps and invoices",
  { skip: !process.env.TENANT_TEST_DATABASE_URL },
  async () => {
    const fixture = await analyticsFixture();
    const billing = await startBillingFixture();
    const config = readConfig({
      TENANT_DATABASE_URL: process.env.TENANT_TEST_DATABASE_URL!,
      TENANT_PLATFORM_BASE_DOMAIN: "agency.example",
      TENANT_APP_BASE_URL: "http://localhost:3010",
      LOG_LEVEL: "silent",
      CORE_AGENCY_SERVICE_TOKEN: SERVICE_TOKEN,
      BILLING_SERVICE_URL: billing.url,
      BILLING_SERVICE_SECRET: BILLING_SECRET,
      BILLING_SNAPSHOT_SECRET: SNAPSHOT_SECRET,
    });
    const app = await buildApp(
      { pool: fixture.pool, config },
      [registerConsoleBillingRoutes, registerBillingRoutes],
    );
    try {
      await fixture.pool.query(
        `INSERT INTO agency_partners(id,issuer,subject,email,email_verified,display_name,status)
         VALUES
           ('prt_a',$1,'sub_partner_a','shared@agency.test',TRUE,'Partner A','active'),
           ('prt_b',$1,'sub_partner_b','shared@agency.test',TRUE,'Partner B','active'),
           ('prt_suspended',$1,'sub_suspended','suspended@agency.test',TRUE,'Suspended','suspended'),
           ('prt_unverified',$1,'sub_unverified','unverified@agency.test',FALSE,'Unverified','active')`,
        [ISSUER],
      );
      const portalToken = "portal-session-token";
      await fixture.pool.query(
        `INSERT INTO tenant_client_users(id,workspace_id,tenant_client_id,email,status)
         VALUES ('portal-user','w','client','shared@agency.test','active')`,
      );
      await fixture.pool.query(
        `INSERT INTO tenant_client_user_roles(tenant_client_user_id,role)
         VALUES ('portal-user','client')`,
      );
      await fixture.pool.query(
        `INSERT INTO tenant_client_sessions(id,workspace_id,tenant_client_id,tenant_client_user_id,token_hash,expires_at)
         VALUES ('portal-session','w','client','portal-user',$1,NOW()+INTERVAL '1 hour')`,
        [tokenHash(portalToken)],
      );

      // Service token and identity headers are mandatory and exact.
      const missingToken = await app.inject({
        method: "GET",
        url: "/internal/console/partner-contexts",
        headers: { "x-kasitek-console-identity": identity(ISSUER, "sub_partner_a") },
      });
      assert.equal(missingToken.statusCode, 401, missingToken.body);
      for (const token of ["wrong", `${SERVICE_TOKEN}x`]) {
        const badToken = await app.inject({
          method: "GET",
          url: "/internal/console/partner-contexts",
          headers: headersFor("sub_partner_a", undefined, { token }),
        });
        assert.equal(badToken.statusCode, 401, badToken.body);
      }
      const malformedIdentity = await app.inject({
        method: "GET",
        url: "/internal/console/partner-contexts",
        headers: {
          authorization: `Bearer ${SERVICE_TOKEN}`,
          "x-kasitek-console-identity": "not-base64-json",
        },
      });
      assert.equal(malformedIdentity.statusCode, 401, malformedIdentity.body);

      // Verified partner contexts match issuer+subject, never email.
      const contextsA = await app.inject({
        method: "GET",
        url: "/internal/console/partner-contexts",
        headers: headersFor("sub_partner_a"),
      });
      assert.equal(contextsA.statusCode, 200, contextsA.body);
      assert.deepEqual(
        contextsA.json().contexts.map((entry: { id: string; role: string }) => [entry.id, entry.role]),
        [["agency_partner:prt_a", "OWNER"]],
      );
      const contextsB = await app.inject({
        method: "GET",
        url: "/internal/console/partner-contexts",
        headers: headersFor("sub_partner_b"),
      });
      assert.equal(contextsB.statusCode, 200, contextsB.body);
      assert.deepEqual(
        contextsB.json().contexts.map((entry: { id: string }) => entry.id),
        ["agency_partner:prt_b"],
      );
      // Same email but unrelated portal / suspended / unverified identities never get a payer context.
      for (const subject of ["sub_portal_same_email", "sub_suspended", "sub_unverified", "sub_unknown"]) {
        const contexts = await app.inject({
          method: "GET",
          url: "/internal/console/partner-contexts",
          headers: headersFor(subject),
        });
        assert.equal(contexts.statusCode, 200, contexts.body);
        assert.deepEqual(contexts.json().contexts, []);
      }

      // The existing tenant billing route still rejects client portal sessions with 401.
      const portalBilling = await app.inject({
        method: "GET",
        url: "/api/billing",
        headers: {
          host: "workspace.agency.example",
          cookie: `${config.client_session_cookie_name}=${portalToken}`,
        },
      });
      assert.equal(portalBilling.statusCode, 401, portalBilling.body);

      // Wrong partner namespace and unrelated identities are denied before any Billing call.
      const beforeDenied = billing.requests.length;
      for (const [subject, context, expected] of [
        ["sub_partner_a", "agency_partner:prt_b", 403],
        ["sub_partner_b", "agency_partner:prt_a", 403],
        ["sub_unknown", "agency_partner:prt_a", 403],
        ["sub_partner_a", undefined, 403],
        ["sub_partner_a", "client-workspace-id", 403],
      ] as const) {
        const response = await app.inject({
          method: "GET",
          url: "/internal/console/api/billing/console-summary",
          headers: headersFor(subject, context),
        });
        assert.equal(response.statusCode, expected, response.body);
      }
      assert.equal(billing.requests.length, beforeDenied);

      // Partner A owner journey through the Console-compatible billing endpoints.
      const authA = headersFor("sub_partner_a", "agency_partner:prt_a");
      const summary = await app.inject({
        method: "GET",
        url: "/internal/console/api/billing/console-summary",
        headers: authA,
      });
      assert.equal(summary.statusCode, 200, summary.body);
      assert.equal(summary.json().orgId, "agency_partner:prt_a");
      assert.equal(
        summary.json().effectiveFeatures["platform.feature.credit_topups"],
        true,
      );
      assert.equal(summary.json().invoices[0].invoiceNumber, "KS-2027-000001");
      assert.equal(summary.json().products[0].planKey, "kasitek-pro");
      assert.equal(summary.json().meters[0].key, "agency_agent_commands");
      const accountEnsure = billing.requests.find((r) => r.path === "/internal/accounts/ensure");
      assert.ok(accountEnsure);
      assert.equal(accountEnsure.tenantId, "agency_partner:prt_a");
      assert.equal(accountEnsure.body.payerOrganizationId, "agency_partner:prt_a");
      assert.equal(accountEnsure.body.ownerIssuer, ISSUER);
      assert.equal(accountEnsure.body.ownerSubject, "sub_partner_a");
      assert.equal(accountEnsure.body.billingEmail, "shared@agency.test");

      const plans = await app.inject({
        method: "GET",
        url: "/internal/console/api/billing/plans",
        headers: authA,
      });
      assert.equal(plans.statusCode, 200, plans.body);
      assert.equal(plans.json().plans[0].key, "kasitek-pro");
      assert.equal(
        plans.json().plans[0].entitlements.some(
          (item: { key: string }) => item.key === "agency.feature.bulk_templates",
        ),
        false,
      );

      const credits = await app.inject({
        method: "GET",
        url: "/internal/console/api/billing/credits",
        headers: authA,
      });
      assert.equal(credits.statusCode, 200, credits.body);
      assert.equal(credits.json().credits.frozen, "1000000");
      assert.equal(credits.json().account.frozenBalance, 1000000);
      assert.equal(credits.json().account.orgId, "agency_partner:prt_a");

      const packs = await app.inject({
        method: "GET",
        url: "/internal/console/api/billing/credit-packs",
        headers: authA,
      });
      assert.equal(packs.statusCode, 200, packs.body);
      assert.equal(packs.json().packs[0].key, "kasitek-credits-10usd");

      const activations = await app.inject({
        method: "GET",
        url: "/internal/console/api/billing/activations",
        headers: authA,
      });
      assert.equal(activations.statusCode, 200, activations.body);

      const caps = await app.inject({
        method: "PUT",
        url: "/internal/console/api/billing/spend-caps",
        headers: authA,
        payload: {
          targetProduct: "agency",
          workspaceId: "ws_client_1",
          monthlyLimitMicroUsd: "25000000",
          active: true,
        },
      });
      assert.equal(caps.statusCode, 200, caps.body);
      assert.equal(caps.json().monthlyLimitMicroUsd, "25000000");
      const capRequest = billing.requests.at(-1)!;
      assert.equal(capRequest.tenantId, "agency_partner:prt_a");
      assert.equal(capRequest.body.targetProduct, "agency");
      const deleteCap = await app.inject({
        method: "DELETE",
        url: "/internal/console/api/billing/spend-caps/cap_1",
        headers: authA,
      });
      assert.equal(deleteCap.statusCode, 200, deleteCap.body);

      const checkout = await app.inject({
        method: "POST",
        url: "/internal/console/api/billing/checkout",
        headers: authA,
        payload: {
          planKey: "kasitek-pro",
          idempotencyKey: "checkout-1",
          returnUrl: "http://127.0.0.1:5180/?org=agency_partner%3Aprt_a&payment=complete",
        },
      });
      assert.equal(checkout.statusCode, 200, checkout.body);
      assert.equal(checkout.json().authorizationUrl, "https://paystack.test/checkout/plan");
      const checkoutRequest = billing.requests.at(-1)!;
      assert.equal(checkoutRequest.tenantId, "agency_partner:prt_a");
      assert.equal(checkoutRequest.body.email, "shared@agency.test");
      assert.equal(checkoutRequest.body.product, "agency");

      const packCheckout = await app.inject({
        method: "POST",
        url: "/internal/console/api/billing/checkout/credit-pack",
        headers: authA,
        payload: {
          packKey: "kasitek-credits-10usd",
          idempotencyKey: "pack-1",
          returnUrl: "http://127.0.0.1:5180/?org=agency_partner%3Aprt_a&payment=complete",
        },
      });
      assert.equal(packCheckout.statusCode, 200, packCheckout.body);
      assert.equal(billing.requests.at(-1)!.tenantId, "agency_partner:prt_a");

      const verify = await app.inject({
        method: "POST",
        url: "/internal/console/api/billing/checkout/ref_plan/verify",
        headers: authA,
        payload: {},
      });
      assert.equal(verify.statusCode, 200, verify.body);
      assert.equal(verify.json().activated, true);

      for (const [path, payload, expected] of [
        [
          "/internal/console/api/billing/subscriptions/sub_shared/schedule-downgrade",
          { planKey: "kasitek-starter" },
          { scheduled: true },
        ],
        [
          "/internal/console/api/billing/subscriptions/sub_shared/cancel-downgrade",
          {},
          { canceled: true },
        ],
        [
          "/internal/console/api/billing/subscriptions/sub_shared/cancel",
          {},
          { updated: true, cancelAtPeriodEnd: true },
        ],
        [
          "/internal/console/api/billing/subscriptions/sub_shared/reactivate",
          {},
          { updated: true, cancelAtPeriodEnd: false },
        ],
        [
          "/internal/console/api/billing/subscriptions/sub_shared/manage-link",
          {},
          { provider: "paystack" },
        ],
      ] as const) {
        const response = await app.inject({
          method: "POST",
          url: path,
          headers: authA,
          payload,
        });
        assert.equal(response.statusCode, 200, `${path}: ${response.body}`);
        for (const [key, value] of Object.entries(expected)) {
          assert.equal((response.json() as Record<string, unknown>)[key], value, path);
        }
      }

      const invoice = await app.inject({
        method: "GET",
        url: "/internal/console/api/billing/invoices/inv_a",
        headers: authA,
      });
      assert.equal(invoice.statusCode, 200, invoice.body);
      assert.equal(invoice.json().invoice.invoiceNumber, "KS-2027-000001");
      assert.equal(invoice.json().invoice.creditNotes[0].creditNoteNumber, "CN-2027-000001");
      assert.equal(invoice.json().invoice.creditNotes[0].kind, "refund");

      const pdf = await app.inject({
        method: "GET",
        url: "/internal/console/api/billing/invoices/inv_a/pdf",
        headers: authA,
      });
      assert.equal(pdf.statusCode, 200, pdf.body);
      assert.match(pdf.headers["content-type"] as string, /^application\/pdf/);
      assert.match(pdf.headers["content-disposition"] as string, /KS-2027-000001\.pdf/);
      assert.match(pdf.body, /^%PDF-1\.4 KS-2027-000001/);

      const resend = await app.inject({
        method: "POST",
        url: "/internal/console/api/billing/invoices/inv_a/resend",
        headers: authA,
        payload: { idempotencyKey: "resend-1" },
      });
      assert.equal(resend.statusCode, 200, resend.body);
      assert.equal(resend.json().queued, true);

      // Partner B cannot read Partner A's invoice through its own authorized context.
      const crossInvoice = await app.inject({
        method: "GET",
        url: "/internal/console/api/billing/invoices/inv_a",
        headers: headersFor("sub_partner_b", "agency_partner:prt_b"),
      });
      assert.equal(crossInvoice.statusCode, 404, crossInvoice.body);

      const usage = await app.inject({
        method: "GET",
        url: "/internal/console/api/billing/usage?range=7d",
        headers: authA,
      });
      assert.equal(usage.statusCode, 200, usage.body);
      assert.equal(usage.json().credits.balance, 28400000);

      // Every Billing call was signed for the Agency product and canonical partner tenant.
      assert.ok(billing.requests.length > 10);
      for (const request of billing.requests) {
        assert.equal(request.hasAuthority, true, `${request.method} ${request.path}`);
        assert.equal(request.product, "agency", `${request.method} ${request.path}`);
        if (request.path === "/internal/plans" || request.path === "/internal/credit-packs") {
          assert.equal(request.tenantId, null, `${request.method} ${request.path}`);
          continue;
        }
        assert.match(String(request.tenantId), /^agency_partner:prt_[ab]$/);
      }
      assert.ok(
        billing.requests.filter((request) => request.tenantId === "agency_partner:prt_a").length > 10,
      );
      assert.ok(
        billing.requests.every(
          (request) =>
            request.tenantId === "agency_partner:prt_a" ||
            (request.tenantId === null &&
              (request.path === "/internal/plans" ||
                request.path === "/internal/credit-packs")) ||
            (request.tenantId === "agency_partner:prt_b" &&
              (request.path === "/internal/accounts/ensure" ||
                request.path === "/internal/invoices/inv_a")),
        ),
      );
    } finally {
      await app.close();
      await billing.close();
      await fixture.close();
    }
  },
);
