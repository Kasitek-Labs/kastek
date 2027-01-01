import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  createHash,
  createHmac,
  generateKeyPairSync,
  randomUUID,
  sign,
} from "node:crypto";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdir, mkdtemp } from "node:fs/promises";
import { join } from "node:path";
import { Client, Pool } from "pg";
import { BillingClient } from "@kasitek-labs/server-support/billing-client";
import { createAdminAuthority } from "@kasitek-labs/server-support/admin-authority";
import { buildApi as buildBillingApi } from "../src/api.js";
import { loadConfig as loadBillingConfig } from "../src/config.js";
import { createPool as createBillingPool } from "../src/db.js";
import { migrate as migrateBilling } from "../src/migrate-main.js";
import { seed as seedBilling } from "../src/seed-main.js";
import { providerFromConfig } from "../src/paystack.js";
import {
  applyDueScheduledDowngrades,
  reconcileSubscription,
} from "../src/subscriptions.js";
import { expireCreditGrants } from "../src/credits.js";
import { addMonth } from "../src/money.js";
// Integration tests intentionally cross product boundaries to exercise the
// shared billing contract with real product HTTP handlers and workers.
import { buildCloudApp } from "../../../products/cloud/api/src/app.js";
import { loadCloudConfig } from "../../../products/cloud/api/src/config.js";
import { runMigrations as runCloudMigrations } from "../../../products/cloud/api/src/db/migrate.js";
import { schemaDirectory as cloudSchemaDirectory } from "../../../products/cloud/api/src/store/index.js";
import { PostgresCloudStore } from "../../../products/cloud/api/src/store/postgres.js";
import { buildApp as buildGrowthApp } from "../../../products/growth/api/src/app.js";
import { readConfig as readGrowthConfig } from "../../../products/growth/api/src/config.js";
import { registerIdentityOrganisationRoutes } from "../../../products/growth/api/src/routes/identity-organisations.js";
import { registerOrganizationRoutes } from "../../../products/growth/api/src/routes/orgs.js";
import { registerCaptionAssistRoutes } from "../../../products/growth/api/src/routes/caption-assist.js";
import { registerSocialRoutes } from "../../../products/growth/api/src/routes/social.js";
import { registerBillingRoutes as registerGrowthBillingRoutes } from "../../../products/growth/api/src/routes/billing.js";
import { invalidateBillingSnapshot } from "../../../products/growth/api/src/services/billing-service.js";
import { processDueSocialPublishJobs } from "../../../products/growth/api/src/services/social/publishing.js";
import { encryptSocialSecret } from "../../../products/growth/api/src/integrations/crypto.js";
import { buildSpectraApp } from "../../../products/spectra/api/src/app.js";
import {
  decodeSecretKey,
  loadSpectraConfig,
} from "../../../products/spectra/api/src/config.js";
import { runMigrations as runSpectraMigrations } from "../../../products/spectra/api/src/db/migrate.js";
import { schemaDirectory as spectraSchemaDirectory } from "../../../products/spectra/api/src/store/index.js";
import { PostgresSpectraStore } from "../../../products/spectra/api/src/store/postgres.js";
import { runWorkerOnce } from "../../../products/spectra/api/src/worker.js";
import { buildApp as buildAgencyApp } from "../../../products/agency/api/src/app.js";
import { readConfig as readAgencyConfig } from "../../../products/agency/api/src/config.js";
import { runMigrations as runAgencyMigrations } from "../../../products/agency/api/src/migrate.js";
import { registerPartnerBusinessRoutes } from "../../../products/agency/api/src/controllers/partner-businesses.js";
import { tokenHash as agencyTokenHash } from "../../../products/agency/api/src/middleware.js";

const adminDatabaseUrl = process.env.INTEGRATED_ACCEPTANCE_DATABASE_URL ?? "";
const skip = adminDatabaseUrl
  ? false
  : "Set INTEGRATED_ACCEPTANCE_DATABASE_URL to a loopback disposable PostgreSQL admin URL";

const ISSUER = "https://id.integrated-acceptance.test";
const FRONTEND_ORIGIN = "http://localhost:3000";
const PARTNER_ORIGIN = "http://partner.example";
const INTERNAL_SECRET = "integrated-acceptance-internal-secret-000000";
const SNAPSHOT_SECRET = "integrated-acceptance-snapshot-secret-000000";
const ADMIN_SECRET = "integrated-acceptance-admin-secret-00000000";
const PAYSTACK_SECRET = "sk_test_integrated_acceptance_fixture";
const CORE_TOKEN = "integrated-acceptance-core-token-00000000";
const CLOUD_SECRET_KEY = "c".repeat(64);
const CLOUD_SESSION_SECRET = "integrated-acceptance-cloud-session-secret";
const SPECTRA_SECRET_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const SPECTRA_SESSION_SECRET = "integrated-acceptance-spectra-session-secret";
const SOCIAL_TOKEN_KEY = "integrated-acceptance-social-token-encryption-key";

const FREE_MODEL = "openrouter/free";
const CREDIT_MODEL = "deepseek/deepseek-v4.1-flash-1214";
const PAID_MODEL = "fixture/nexus-paid-model";

const PROVIDER_USAGE = {
  cloudCostUsd: 0.000003,
  captionCostUsd: 0.000001,
  graderPromptTokens: 100,
  graderCompletionTokens: 20,
} as const;

const SMALL_PLAN_CREDITS =
  4n + 2n + 322n + 3n * 5750n; // Nexus + Ripple + Spectra grader + three searches = 17578

const CAPTION_PRICING = JSON.stringify({
  "openai/gpt-4o-mini": {
    inputMicroUsdPerMillion: 1000,
    outputMicroUsdPerMillion: 1000,
    imageInputTokens: 32,
    maxInputTokens: 12000,
    maxOutputTokens: 1800,
  },
});

function databaseUrlFor(base: string, name: string): string {
  const url = new URL(base);
  url.pathname = `/${name}`;
  return url.toString();
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") return reject(new Error("no port"));
      const port = address.port;
      server.close(() => resolve(port));
    });
  });
}

async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address() as AddressInfo;
  return address.port;
}

async function stopHttp(server: Server): Promise<void> {
  await new Promise<void>((resolve) => server.close(() => resolve()));
}

interface PaystackSubscriptionState {
  status: string;
  planCode: string;
  customerCode: string;
  authorizationCode: string;
  reusable: boolean;
  periodStart?: string;
  periodEnd?: string;
  invoiceCode?: string;
}

interface FixtureState {
  chatCalls: Array<Record<string, unknown>>;
  searchCalls: Array<Record<string, unknown>>;
  xPublishCalls: Array<Record<string, unknown>>;
  captionCalls: Array<Record<string, unknown>>;
  graderCalls: Array<Record<string, unknown>>;
  mailCalls: Array<Record<string, unknown>>;
  paystackTransactions: Map<
    string,
    {
      amount: number;
      currency: string;
      email: string;
      subscription: string;
      customerCode: string;
      status: string;
    }
  >;
  paystackSubscriptions: Map<string, PaystackSubscriptionState>;
  resumedCount: number;
}

const fixtureState: FixtureState = {
  chatCalls: [],
  searchCalls: [],
  xPublishCalls: [],
  captionCalls: [],
  graderCalls: [],
  mailCalls: [],
  paystackTransactions: new Map(),
  paystackSubscriptions: new Map(),
  resumedCount: 0,
};

let fixtureServer: Server;
let fixtureUrl = "";
let fixtureFetch: typeof fetch;

let adminClient: Client;
let billingPool: Pool;
let cloudPool: Pool;
let growthPool: Pool;
let spectraPool: Pool;
let agencyPool: Pool;

let billingUrl = "";
let cloudUrl = "";
let growthUrl = "";
let spectraUrl = "";
let agencyUrl = "";

let billingApp: Awaited<ReturnType<typeof buildBillingApi>>;
let cloudApp: Awaited<ReturnType<typeof buildCloudApp>>;
let growthApp: Awaited<ReturnType<typeof buildGrowthApp>>;
let spectraApp: Awaited<ReturnType<typeof buildSpectraApp>>;
let agencyApp: Awaited<ReturnType<typeof buildAgencyApp>>;

let billingConfig: ReturnType<typeof loadBillingConfig>;
let cloudConfig: ReturnType<typeof loadCloudConfig>;
let growthConfig: ReturnType<typeof readGrowthConfig>;
let spectraConfig: ReturnType<typeof loadSpectraConfig>;
let agencyConfig: ReturnType<typeof readAgencyConfig>;
let cloudStore: PostgresCloudStore;
let spectraStore: PostgresSpectraStore;

let growthBilling: BillingClient;
let spectraBilling: BillingClient;
let agentsBilling: BillingClient;
let agencyBilling: BillingClient;

let smallPlanKey = "";
let largePlanKey = "";
let emptyPlanKey = "";

const createdDatabases: string[] = [];
const tempDirectories: string[] = [];

let holdNextGrader:
  | {
      entered: () => void;
      released: Promise<void>;
    }
  | null = null;

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}

async function readRequestJson(request: import("node:http").IncomingMessage): Promise<Record<string, any>> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? (JSON.parse(raw) as Record<string, any>) : {};
}

async function startFixtureServer(): Promise<void> {
  fixtureServer = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const path = url.pathname;
    const send = (status: number, value: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(value));
    };
    try {
      // Paystack fake provider boundary (configured as PAYSTACK_API_BASE_URL).
      if (path.startsWith("/paystack/")) {
        const p = path.slice("/paystack".length);
        const body = request.method === "GET" ? {} : await readRequestJson(request);
        if (request.method === "POST" && p === "/transaction/initialize") {
          const reference = String(body.reference);
          const subscription = `SUB_${reference}`;
          fixtureState.paystackTransactions.set(reference, {
            amount: Number(body.amount),
            currency: String(body.currency ?? "ZAR"),
            email: String(body.email ?? ""),
            subscription,
            customerCode: "CUS_ACCEPT",
            status: "success",
          });
          if (body.plan) {
            fixtureState.paystackSubscriptions.set(subscription, {
              status: "active",
              planCode: String(body.plan),
              customerCode: "CUS_ACCEPT",
              authorizationCode: "AUTH_ACCEPT",
              reusable: true,
            });
          }
          return send(200, {
            status: true,
            data: {
              authorization_url: `https://pay.example/${reference}`,
              reference,
            },
          });
        }
        if (request.method === "GET" && p.startsWith("/transaction/verify/")) {
          const reference = decodeURIComponent(p.slice("/transaction/verify/".length));
          const value = fixtureState.paystackTransactions.get(reference);
          if (!value) return send(404, { status: false, message: "Transaction not found" });
          return send(200, {
            status: true,
            data: {
              id: 700_000 + (fixtureState.paystackTransactions.size % 1000),
              status: value.status,
              reference,
              amount: value.amount,
              currency: value.currency,
              customer: { customer_code: value.customerCode, id: 987654 },
              subscription: { subscription_code: value.subscription },
            },
          });
        }
        if (request.method === "POST" && p === "/subscription/disable") {
          const current = fixtureState.paystackSubscriptions.get(String(body.code));
          if (current) current.status = "non-renewing";
          return send(200, { status: true, data: {} });
        }
        if (request.method === "POST" && p === "/subscription/enable") {
          return send(200, { status: true, data: {} });
        }
        if (request.method === "POST" && p === "/subscription") {
          fixtureState.resumedCount += 1;
          const code = `SUB_RESUMED_${fixtureState.resumedCount}`;
          fixtureState.paystackSubscriptions.set(code, {
            status: "active",
            planCode: String(body.plan ?? "PLN_ACCEPT"),
            customerCode: String(body.customer ?? "CUS_ACCEPT"),
            authorizationCode: String(body.authorization ?? "AUTH_ACCEPT"),
            reusable: true,
            ...(body.start_date
              ? (
                  (() => {
                    const start = new Date(String(body.start_date));
                    const end = new Date(start);
                    end.setMonth(end.getMonth() + 1);
                    return { periodStart: start.toISOString(), periodEnd: end.toISOString() };
                  })()
                )
              : {}),
          });
          return send(200, {
            status: true,
            data: { subscription_code: code, status: "active" },
          });
        }
        if (request.method === "GET" && p.startsWith("/subscription/") && p.endsWith("/manage/link")) {
          const id = decodeURIComponent(p.slice("/subscription/".length, -"/manage/link".length));
          return send(200, {
            status: true,
            data: {
              link: `https://paystack.com/manage/subscriptions/${encodeURIComponent(id)}?subscription_token=fixture`,
            },
          });
        }
        if (request.method === "GET" && p.startsWith("/subscription/")) {
          const id = decodeURIComponent(p.slice("/subscription/".length));
          const configured = fixtureState.paystackSubscriptions.get(id) ?? {
            status: "active",
            planCode: "PLN_ACCEPT",
            customerCode: "CUS_ACCEPT",
            authorizationCode: "AUTH_ACCEPT",
            reusable: true,
          };
          const nextPayment =
            configured.periodEnd ?? new Date(Date.now() + 30 * 86_400_000).toISOString();
          return send(200, {
            status: true,
            data: {
              subscription_code: id,
              email_token: `TOK_${id}`,
              status: configured.status,
              customer: { customer_code: configured.customerCode, id: 987654 },
              plan: { plan_code: configured.planCode },
              authorization: {
                authorization_code: configured.authorizationCode,
                reusable: configured.reusable,
              },
              next_payment_date: nextPayment,
              ...(configured.periodStart || configured.periodEnd
                ? {
                    most_recent_invoice: {
                      invoice_code: configured.invoiceCode ?? `INV_${id}`,
                      period_start:
                        configured.periodStart ??
                        new Date(Date.now() - 30 * 86_400_000).toISOString(),
                      period_end:
                        configured.periodEnd ?? new Date().toISOString(),
                    },
                  }
                : {}),
            },
          });
        }
        if (request.method === "GET" && p === "/subscription") {
          return send(200, { status: true, data: [] });
        }
        return send(404, { status: false, message: `Unhandled Paystack ${request.method} ${p}` });
      }

      // Cloud/Nexus provider boundary.
      if (path === "/openrouter/api/v1/models") {
        return send(200, {
          data: [
            {
              id: FREE_MODEL,
              name: "Free Models Router",
              pricing: { prompt: "0", completion: "0" },
              architecture: { output_modalities: ["text"] },
              context_length: 200_000,
            },
            {
              id: CREDIT_MODEL,
              name: "Fixture Credit Model",
              pricing: { prompt: "0.00000002", completion: "0.0000001" },
              architecture: { output_modalities: ["text"] },
              context_length: 1_048_576,
            },
            {
              id: PAID_MODEL,
              name: "Fixture Paid Model",
              pricing: { prompt: "0.00000002", completion: "0.0000001" },
              architecture: { output_modalities: ["text"] },
              context_length: 1_048_576,
            },
          ],
        });
      }
      if (path === "/openrouter/api/v1/chat/completions" && request.method === "POST") {
        const body = await readRequestJson(request);
        fixtureState.chatCalls.push(body);
        return send(200, {
          id: `chatcmpl-fixture-${fixtureState.chatCalls.length}`,
          object: "chat.completion",
          model: "actual/fixture-model",
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: "Nexus fixture reply" },
              finish_reason: "stop",
            },
          ],
          usage: {
            prompt_tokens: 10,
            completion_tokens: 20,
            total_tokens: 30,
            cost: PROVIDER_USAGE.cloudCostUsd,
          },
        });
      }
      if (path === "/tavily/search" && request.method === "POST") {
        const body = await readRequestJson(request);
        fixtureState.searchCalls.push(body);
        return send(200, {
          results: [
            {
              title: "Fixture result",
              url: "https://fixture.example.test/item",
              content: "Fixture snippet",
              score: 0.9,
            },
          ],
        });
      }
      if (path.startsWith("/x/2/tweets") && request.method === "POST") {
        const body = await readRequestJson(request);
        fixtureState.xPublishCalls.push(body);
        return send(200, {
          data: {
            id: `x-fixture-${fixtureState.xPublishCalls.length}`,
            text: String(body.text ?? "fixture"),
          },
        });
      }

      // Ripple managed caption provider boundary.
      if (path === "/ripple/v1/chat/completions" && request.method === "POST") {
        const body = await readRequestJson(request);
        fixtureState.captionCalls.push(body);
        return send(200, {
          model: "openai/gpt-4o-mini",
          choices: [
            { message: { role: "assistant", content: "Fixture launch caption" } },
          ],
          usage: {
            prompt_tokens: 10,
            completion_tokens: 20,
            total_tokens: 30,
            cost: PROVIDER_USAGE.captionCostUsd,
          },
        });
      }

      // Spectra managed grader provider boundary.
      if (path === "/spectra/v1/chat/completions" && request.method === "POST") {
        const body = await readRequestJson(request);
        fixtureState.graderCalls.push(body);
        const hold = holdNextGrader;
        if (hold) {
          holdNextGrader = null;
          hold.entered();
          await hold.released;
        }
        return send(200, {
          id: `grader-fixture-${fixtureState.graderCalls.length}`,
          choices: [
            {
              message: {
                role: "assistant",
                content: JSON.stringify({
                  score: 0.95,
                  label: "pass",
                  reason: "fixture ok",
                }),
              },
            },
          ],
          usage: {
            prompt_tokens: PROVIDER_USAGE.graderPromptTokens,
            completion_tokens: PROVIDER_USAGE.graderCompletionTokens,
          },
        });
      }

      // Local mail sink for Growth organization invitations (no external mail).
      if (path === "/api/v1/send" && request.method === "POST") {
        const body = await readRequestJson(request);
        fixtureState.mailCalls.push(body);
        return send(200, { ID: `mail-fixture-${fixtureState.mailCalls.length}` });
      }
      return send(404, { error: `Unhandled fixture path ${request.method} ${path}` });
    } catch (error) {
      return send(500, {
        error: error instanceof Error ? error.message : "fixture error",
      });
    }
  });
  const port = await listen(fixtureServer);
  fixtureUrl = `http://127.0.0.1:${port}`;
  const originalFetch = globalThis.fetch.bind(globalThis);
  fixtureFetch = (async (input: any, init?: RequestInit) => {
    const raw =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const parsed = new URL(raw);
    let mapped: string | null = null;
    if (parsed.hostname === "openrouter.ai") {
      mapped = `${fixtureUrl}/openrouter${parsed.pathname}${parsed.search}`;
    } else if (parsed.hostname === "api.tavily.com") {
      mapped = `${fixtureUrl}/tavily${parsed.pathname}${parsed.search}`;
    } else if (parsed.hostname === "api.x.com") {
      mapped = `${fixtureUrl}/x${parsed.pathname}${parsed.search}`;
    }
    if (mapped) return originalFetch(mapped, init);
    return originalFetch(input, init);
  }) as typeof fetch;
}

function resetProviderCounters(): void {
  fixtureState.chatCalls.length = 0;
  fixtureState.searchCalls.length = 0;
  fixtureState.xPublishCalls.length = 0;
  fixtureState.captionCalls.length = 0;
  fixtureState.graderCalls.length = 0;
  fixtureState.mailCalls.length = 0;
}

function billingAdminHeaders(
  method: string,
  path: string,
  rawBody: string,
): Record<string, string> {
  return {
    "x-kasitek-admin-authority": createAdminAuthority({
      secret: ADMIN_SECRET,
      audience: "billing",
      method,
      path,
      body: rawBody,
      actor: { id: "integrated-acceptance-admin", role: "owner" },
    }),
    ...(rawBody ? { "content-type": "application/json" } : {}),
  };
}

async function billingAdmin(
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  body?: unknown,
): Promise<{ status: number; json: any }> {
  const raw = body === undefined ? "" : JSON.stringify(body);
  const response = await fetch(`${billingUrl}${path}`, {
    method,
    headers: billingAdminHeaders(method, path, raw),
    body: raw || undefined,
  });
  const text = await response.text();
  const json = text ? JSON.parse(text) : null;
  return { status: response.status, json };
}

async function sendWebhook(event: string, data: Record<string, unknown>) {
  const raw = JSON.stringify({ event, data });
  const signature = createHmac("sha512", PAYSTACK_SECRET).update(raw).digest("hex");
  const response = await fetch(`${billingUrl}/webhooks/paystack`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-paystack-signature": signature,
    },
    body: raw,
  });
  const text = await response.text();
  return { status: response.status, body: text, json: text ? JSON.parse(text) : null };
}

function cloudSessionHeaders(email: string, name: string): Record<string, string> {
  const payload = {
    iss: ISSUER,
    sub: email.trim().toLowerCase(),
    email: email.trim().toLowerCase(),
    name,
    exp: Math.floor(Date.now() / 1000) + 3600,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = createHmac("sha256", CLOUD_SESSION_SECRET)
    .update(encoded)
    .digest("base64url");
  return {
    cookie: `kasitek_cloud_session=${encodeURIComponent(`v1.${encoded}.${signature}`)}`,
    origin: FRONTEND_ORIGIN,
  };
}

function spectraHeaders(email: string, name: string): Record<string, string> {
  const payload = {
    iss: ISSUER,
    sub: email.trim().toLowerCase(),
    email: email.trim().toLowerCase(),
    name,
    exp: Math.floor(Date.now() / 1000) + 3600,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = createHmac("sha256", SPECTRA_SESSION_SECRET)
    .update(encoded)
    .digest("base64url");
  return { cookie: `kasitek_spectra_session=v1.${encoded}.${signature}` };
}

interface GrowthUserFixture {
  userId: string;
  orgId: string;
  email: string;
  sessionToken: string;
}

async function createGrowthOrgFixture(
  prefix: string,
  billingPlanKey: string | null,
): Promise<GrowthUserFixture> {
  const suffix = `${prefix}-${randomUUID().slice(0, 8)}`;
  const email = `${suffix}@kasitek.test`;
  const userId = `user_${suffix}`;
  const orgId = `org_${suffix}`;
  const sessionToken = `growth-session-${suffix}`;
  await growthPool.query(
    `INSERT INTO "User"(id,name,email,"emailVerified","createdAt","updatedAt")
     VALUES($1,$2,$3,NOW(),NOW(),NOW())`,
    [userId, `Owner ${prefix}`, email],
  );
  await growthPool.query(
    `INSERT INTO "ExternalIdentity"(issuer,subject,"userId") VALUES($1,$2,$3)`,
    [ISSUER, email, userId],
  );
  await growthPool.query(
    `INSERT INTO "Organization"(id,name,slug,"ownerId","createdAt","updatedAt")
     VALUES($1,$2,$3,$4,NOW(),NOW())`,
    [orgId, `Acceptance ${prefix}`, `acceptance-${suffix}`.slice(0, 60), userId],
  );
  await growthPool.query(
    `INSERT INTO "OrganizationMember"(id,"orgId","userId",role,"joinedAt","createdAt","updatedAt")
     VALUES($1,$2,$3,'OWNER',NOW(),NOW(),NOW())`,
    [`mem_${suffix}`, orgId, userId],
  );
  await growthPool.query(
    `INSERT INTO "Session"(id,"userId","refreshToken","identityCheckedAt","providerRefreshedAt","sessionToken",expires,"lastActivityAt","idToken")
     VALUES($1,$2,'console:fixture',NOW(),NOW(),$3,NOW()+INTERVAL '1 day',NOW(),'fixture')`,
    [`sess_${suffix}`, userId, sha256(sessionToken)],
  );
  if (billingPlanKey) {
    const ensured = await growthBilling.ensureAccount({
      tenantId: orgId,
      name: `Acceptance ${prefix}`,
      billingEmail: email,
      ownerIssuer: ISSUER,
      ownerSubject: email,
      payerOrganizationId: orgId,
    });
    const assigned = await billingAdmin(
      "POST",
      `/admin/accounts/${ensured.accountId}/subscriptions/assign`,
      { planKey: billingPlanKey, reason: "integrated acceptance fixture" },
    );
    assert.equal(assigned.status, 200, JSON.stringify(assigned.json));
  }
  return { userId, orgId, email, sessionToken };
}

function growthHeaders(fixture: GrowthUserFixture): Record<string, string> {
  return {
    cookie: `kasitek_session=${fixture.sessionToken}; kasitek_active_org=${fixture.orgId}`,
    origin: FRONTEND_ORIGIN,
    "x-kasitek-org-id": fixture.orgId,
  };
}

async function createAgencyFixture(prefix: string, billingPlanKey: string | null) {
  const suffix = `${prefix}-${randomUUID().slice(0, 8)}`;
  const partnerId = `partner_${suffix}`;
  const initialWorkspaceId = `workspace_${suffix}`;
  const ownerUserId = `tenant_user_${suffix}`;
  const partnerToken = `partner-session-${suffix}`;
  const email = `${suffix}@agency.test`;
  await agencyPool.query(
    `INSERT INTO workspaces(id,slug,display_name,status,created_at,updated_at)
     VALUES($1,$2,$3,'active',NOW(),NOW())`,
    [initialWorkspaceId, `agency-${suffix}`.slice(0, 60), `Agency ${prefix}`],
  );
  await agencyPool.query(
    `INSERT INTO workspace_branding(workspace_id,display_name,primary_color) VALUES($1,$2,'#123456')`,
    [initialWorkspaceId, `Agency ${prefix}`],
  );
  await agencyPool.query(
    `INSERT INTO tenant_users(id,workspace_id,email,password_hash,name,status,created_at,updated_at)
     VALUES($1,$2,$3,NULL,$4,'active',NOW(),NOW())`,
    [ownerUserId, initialWorkspaceId, email, `Agency ${prefix}`],
  );
  await agencyPool.query(
    `INSERT INTO tenant_user_roles(tenant_user_id,role,created_at) VALUES($1,'owner',NOW())`,
    [ownerUserId],
  );
  await agencyPool.query(
    `INSERT INTO agency_partners(id,issuer,subject,email,email_verified,display_name,status,created_at,updated_at)
     VALUES($1,$2,$3,$4,TRUE,$5,'active',NOW(),NOW())`,
    [partnerId, ISSUER, email, email, `Agency Partner ${prefix}`],
  );
  await agencyPool.query(
    `INSERT INTO agency_partner_memberships(partner_id,workspace_id,tenant_user_id,role,created_at)
     VALUES($1,$2,$3,'owner',NOW())`,
    [partnerId, initialWorkspaceId, ownerUserId],
  );
  await agencyPool.query(
    `INSERT INTO agency_partner_sessions(id,partner_id,token_hash,expires_at,last_used_at,created_at,updated_at)
     VALUES($1,$2,$3,NOW()+INTERVAL '30 days',NOW(),NOW(),NOW())`,
    [`psess_${suffix}`, partnerId, agencyTokenHash(partnerToken)],
  );
  let accountId: string | null = null;
  if (billingPlanKey) {
    // Vessel uses the partner as payer for covered client workspaces.
    const ensured = await agencyBilling.ensureAccount({
      tenantId: initialWorkspaceId,
      name: `Agency Partner ${prefix}`,
      billingEmail: email,
      ownerIssuer: ISSUER,
      ownerSubject: email,
      payerOrganizationId: `agency_partner:${partnerId}`,
    });
    accountId = ensured.accountId;
    const assigned = await billingAdmin(
      "POST",
      `/admin/accounts/${accountId}/subscriptions/assign`,
      { planKey: billingPlanKey, reason: "integrated acceptance Vessel fixture" },
    );
    assert.equal(assigned.status, 200, JSON.stringify(assigned.json));
  }
  return {
    partnerId,
    workspaceId: initialWorkspaceId,
    partnerToken,
    email,
    accountId,
    cookie: `${agencyConfig.partner_session_cookie_name}=${partnerToken}`,
  };
}

async function createSpectraWorkspaceFixture(
  prefix: string,
  growthFixture: GrowthUserFixture,
) {
  // Core organisation membership already exists in Growth for this user; the
  // Spectra session sync creates the Core-linked workspace with plan limits.
  const headers = spectraHeaders(growthFixture.email, `Spectra ${prefix}`);
  const response = await fetch(`${spectraUrl}/api/session`, { headers });
  const text = await response.text();
  assert.equal(response.status, 200, `Spectra session failed: ${text}`);
  const member = await spectraPool.query<{ workspace_id: string }>(
    `SELECT m.workspace_id
       FROM spectra.core_org_memberships m
       JOIN spectra.accounts a ON a.id=m.account_id
      WHERE m.org_id=$1 AND a.email=$2
      LIMIT 1`,
    [growthFixture.orgId, growthFixture.email],
  );
  assert.ok(member.rows[0]?.workspace_id, "Core-linked Spectra workspace missing");
  return { workspaceId: member.rows[0]!.workspace_id, headers };
}

async function creditSummaryFromBilling(product: BillingClient, tenantId: string) {
  const summary = await product.credits(tenantId);
  return summary as {
    credits: {
      balance: string;
      available: string;
      reserved: string;
      frozen: string;
      purchasedAvailable: string;
      expiringAvailable: string;
    };
    grants: Array<{
      source: string;
      amount: string;
      remainingAmount: string;
      frozen?: string;
      reference?: string | null;
    }>;
    ledger: Array<{
      type: string;
      amount: string;
      balanceAfter: string;
      reference?: string | null;
      idempotencyKey?: string;
    }>;
  };
}

async function setGraderHold(): Promise<{
  entered: Promise<void>;
  release: () => void;
}> {
  let resolveEntered!: () => void;
  const entered = new Promise<void>((resolve) => {
    resolveEntered = resolve;
  });
  let release!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  holdNextGrader = { entered: resolveEntered, released };
  return { entered, release };
}

async function createPlanFixtures(suffix: string): Promise<void> {
  const cloned = await billingAdmin(
    "POST",
    "/admin/plans/kasitek-starter/clone",
    { key: `accept-small-${suffix}`, name: "Acceptance Small" },
  );
  assert.equal(cloned.status, 200, JSON.stringify(cloned.json));
  smallPlanKey = `accept-small-${suffix}`;
  const versionId = cloned.json.versionId as string;
  const updatedVersion = await billingAdmin(
    "PUT",
    `/admin/plan-versions/${versionId}`,
    {
      amountMinor: "100",
      paystackPlanCode: `PLN_ACCEPT_${suffix}`,
      creditsPerPeriod: SMALL_PLAN_CREDITS.toString(),
    },
  );
  assert.equal(updatedVersion.status, 200, JSON.stringify(updatedVersion.json));
  const overrides: Record<string, unknown> = {
    "platform.limit.seats": 2,
    "platform.feature.credit_topups": true,
    "platform.feature.managed_models": true,
    "platform.feature.byok": true,
    "limit.connected_channels": 2,
    "limit.social_publishes": 3,
    "limit.campaign_recipients": 10,
    "limit.public_api_requests": 100,
    "limit.agent_deployments": 100,
    "limit.agent_count": 2,
    "limit.agent_channels": 2,
    "limit.crawl_pages": 10,
    "limit.web_search_monthly": 3,
    "limit.agency_workspaces": 2,
    "agency.feature.white_label": true,
    "limit.spectra.max_cases_per_run": 2,
    "limit.spectra.max_concurrent_runs": 4,
    "limit.spectra.max_runs_per_day": 3,
    "limit.spectra.max_cost_usd": 0.02,
    "feature.spectra.access": true,
  };
  const entitlements = (cloned.json.entitlements as Array<Record<string, any>>).map(
    (entry) => ({
      key: entry.key,
      value: overrides[entry.key] ?? entry.value,
      metadata: entry.metadata ?? {},
    }),
  );
  for (const [key, value] of Object.entries(overrides)) {
    if (!entitlements.some((entry) => entry.key === key)) {
      entitlements.push({ key, value, metadata: {} });
    }
  }
  const replaced = await billingAdmin(
    "PUT",
    `/admin/plan-versions/${versionId}/entitlements`,
    { entitlements },
  );
  assert.equal(replaced.status, 200, JSON.stringify(replaced.json));
  const published = await billingAdmin(
    "POST",
    `/admin/plan-versions/${versionId}/publish`,
    {},
  );
  assert.equal(published.status, 200, JSON.stringify(published.json));

  const largeCloned = await billingAdmin(
    "POST",
    "/admin/plans/kasitek-starter/clone",
    { key: `accept-large-${suffix}`, name: "Acceptance Large" },
  );
  assert.equal(largeCloned.status, 200, JSON.stringify(largeCloned.json));
  largePlanKey = `accept-large-${suffix}`;
  const largeVersionId = largeCloned.json.versionId as string;
  const largeUpdated = await billingAdmin(
    "PUT",
    `/admin/plan-versions/${largeVersionId}`,
    {
      amountMinor: "100",
      paystackPlanCode: `PLN_ACCEPT_LARGE_${suffix}`,
      creditsPerPeriod: "1000000",
    },
  );
  assert.equal(largeUpdated.status, 200, JSON.stringify(largeUpdated.json));
  const largeOverrides: Record<string, unknown> = {
    "platform.limit.seats": 5,
    "platform.feature.credit_topups": true,
    "platform.feature.managed_models": true,
    "platform.feature.byok": true,
    "limit.connected_channels": 10,
    "limit.social_publishes": 50,
    "limit.campaign_recipients": 100,
    "limit.public_api_requests": 1000,
    "limit.agent_deployments": 100,
    "limit.agent_count": 5,
    "limit.agent_channels": 5,
    "limit.crawl_pages": 100,
    "limit.web_search_monthly": 50,
    "limit.agency_workspaces": 10,
    "agency.feature.white_label": true,
    "limit.spectra.max_cases_per_run": 50,
    "limit.spectra.max_concurrent_runs": 10,
    "limit.spectra.max_runs_per_day": 50,
    "limit.spectra.max_cost_usd": 1,
    "feature.spectra.access": true,
  };
  const largeEntitlements = (
    largeCloned.json.entitlements as Array<Record<string, any>>
  ).map((entry) => ({
    key: entry.key,
    value: largeOverrides[entry.key] ?? entry.value,
    metadata: entry.metadata ?? {},
  }));
  for (const [key, value] of Object.entries(largeOverrides)) {
    if (!largeEntitlements.some((entry) => entry.key === key)) {
      largeEntitlements.push({ key, value, metadata: {} });
    }
  }
  const largeReplaced = await billingAdmin(
    "PUT",
    `/admin/plan-versions/${largeVersionId}/entitlements`,
    { entitlements: largeEntitlements },
  );
  assert.equal(largeReplaced.status, 200, JSON.stringify(largeReplaced.json));
  const largePublished = await billingAdmin(
    "POST",
    `/admin/plan-versions/${largeVersionId}/publish`,
    {},
  );
  assert.equal(largePublished.status, 200, JSON.stringify(largePublished.json));

  const empty = await billingAdmin(
    "POST",
    "/admin/plans/kasitek-free/clone",
    { key: `accept-empty-${suffix}`, name: "Acceptance Empty" },
  );
  assert.equal(empty.status, 200, JSON.stringify(empty.json));
  emptyPlanKey = `accept-empty-${suffix}`;
  const emptyVersionId = empty.json.versionId as string;
  const emptyUpdate = await billingAdmin(
    "PUT",
    `/admin/plan-versions/${emptyVersionId}`,
    { amountMinor: "0", creditsPerPeriod: "0" },
  );
  assert.equal(emptyUpdate.status, 200, JSON.stringify(emptyUpdate.json));
  const emptyEntitlements = await billingAdmin(
    "PUT",
    `/admin/plan-versions/${emptyVersionId}/entitlements`,
    {
      entitlements: [
        { key: "platform.feature.managed_models", value: true, metadata: {} },
      ],
    },
  );
  assert.equal(emptyEntitlements.status, 200, JSON.stringify(emptyEntitlements.json));
  const emptyPublished = await billingAdmin(
    "POST",
    `/admin/plan-versions/${emptyVersionId}/publish`,
    {},
  );
  assert.equal(emptyPublished.status, 200, JSON.stringify(emptyPublished.json));
}

async function startSharedStack(): Promise<void> {
  assert.ok(adminDatabaseUrl);
  const parsedAdmin = new URL(adminDatabaseUrl);
  assert.ok(
    ["127.0.0.1", "localhost", "[::1]", "::1"].includes(parsedAdmin.hostname),
    "INTEGRATED_ACCEPTANCE_DATABASE_URL must target a loopback test PostgreSQL",
  );
  await startFixtureServer();
  adminClient = new Client({ connectionString: adminDatabaseUrl });
  adminClient.on("error", () => undefined);
  await adminClient.connect();
  const suffix = randomUUID().slice(0, 8);
  const names = {
    billing: `accept_billing_${suffix}`,
    cloud: `accept_cloud_${suffix}`,
    growth: `accept_growth_${suffix}`,
    spectra: `accept_spectra_${suffix}`,
    agency: `accept_agency_${suffix}`,
  };
  for (const name of Object.values(names)) {
    await adminClient.query(`CREATE DATABASE "${name}"`);
    createdDatabases.push(name);
  }
  const urls = {
    billing: databaseUrlFor(adminDatabaseUrl, names.billing),
    cloud: databaseUrlFor(adminDatabaseUrl, names.cloud),
    growth: databaseUrlFor(adminDatabaseUrl, names.growth),
    spectra: databaseUrlFor(adminDatabaseUrl, names.spectra),
    agency: databaseUrlFor(adminDatabaseUrl, names.agency),
  };

  // Billing: real migrations and seed on its own disposable database.
  await migrateBilling(urls.billing);
  await seedBilling(urls.billing);
  billingPool = createBillingPool(urls.billing);
  billingPool.on("error", () => undefined);
  const billingPort = await freePort();
  billingUrl = `http://127.0.0.1:${billingPort}`;
  billingConfig = loadBillingConfig({
    NODE_ENV: "test",
    BILLING_DATABASE_URL: urls.billing,
    BILLING_HOST: "127.0.0.1",
    BILLING_PORT: String(billingPort),
    BILLING_PUBLIC_URL: billingUrl,
    BILLING_RETURN_ORIGINS: FRONTEND_ORIGIN,
    BILLING_APP_URL: FRONTEND_ORIGIN,
    BILLING_INTERNAL_SECRET: INTERNAL_SECRET,
    BILLING_SNAPSHOT_SECRET: SNAPSHOT_SECRET,
    KASITEK_ADMIN_SERVICE_SECRET: ADMIN_SECRET,
    BILLING_ADMIN_AUDIENCE: "billing",
    PAYSTACK_MODE: "test",
    PAYSTACK_TEST_SECRET_KEY: PAYSTACK_SECRET,
    PAYSTACK_API_BASE_URL: `${fixtureUrl}/paystack`,
    BILLING_FREE_PLAN_KEY: "kasitek-free",
    BILLING_TAX_RATE_BPS: "0",
    BILLING_PROMO_DAILY_MICRO_USD: "0",
  });
  billingApp = await buildBillingApi(billingPool, billingConfig);
  await billingApp.listen({ host: "127.0.0.1", port: billingPort });

  // Growth: full real schema and HTTP routes (Core orgs, caption, social, billing).
  const growthMigrate = spawnSync(
    process.execPath,
    ["infra/subscription-sandbox/scripts/migrate-growth.mjs"],
    {
      cwd: join(import.meta.dirname, "../../.."),
      env: { ...process.env, GROWTH_SANDBOX_DATABASE_URL: urls.growth },
      encoding: "utf8",
      timeout: 120_000,
    },
  );
  assert.equal(
    growthMigrate.status,
    0,
    `Growth migration failed: ${growthMigrate.stderr} ${growthMigrate.stdout}`,
  );
  growthPool = new Pool({ connectionString: urls.growth, max: 10 });
  growthPool.on("error", () => undefined);
  const growthPort = await freePort();
  growthUrl = `http://127.0.0.1:${growthPort}`;
  growthConfig = readGrowthConfig({
    ENVIRONMENT: "test",
    DATABASE_URL: urls.growth,
    FRONTEND_URL: FRONTEND_ORIGIN,
    KASITEK_CORE_PUBLIC_URL: "http://127.0.0.1:4000",
    LOG_LEVEL: "silent",
    CORE_IDENTITY_SERVICE_TOKEN: CORE_TOKEN,
    LOCAL_MAILPIT_URL: fixtureUrl,
    BILLING_SERVICE_URL: billingUrl,
    BILLING_SERVICE_SECRET: INTERNAL_SECRET,
    BILLING_SNAPSHOT_SECRET: SNAPSHOT_SECRET,
    OPENROUTER_API_KEY: "caption-fixture-key",
    CAPTION_ASSIST_API_URL: `${fixtureUrl}/ripple/v1`,
    CAPTION_ASSIST_MODEL: "openai/gpt-4o-mini",
    CAPTION_ASSIST_MODEL_PRICING_JSON: CAPTION_PRICING,
    CAPTION_ASSIST_MARKUP_BPS: "1500",
    SOCIAL_TOKEN_ENCRYPTION_KEY: SOCIAL_TOKEN_KEY,
  });
  // Billing helpers in Growth read process.env at call time.
  process.env.BILLING_SERVICE_URL = billingUrl;
  process.env.BILLING_SERVICE_SECRET = INTERNAL_SECRET;
  process.env.BILLING_SNAPSHOT_SECRET = SNAPSHOT_SECRET;
  growthApp = await buildGrowthApp(
    { pool: growthPool, config: growthConfig } as never,
    [
      registerIdentityOrganisationRoutes,
      registerOrganizationRoutes,
      registerCaptionAssistRoutes,
      registerSocialRoutes,
      registerGrowthBillingRoutes,
    ],
  );
  await growthApp.listen({ host: "127.0.0.1", port: growthPort });

  // Nexus Cloud: real Postgres store and HTTP app using the real Growth Core route.
  cloudPool = new Pool({ connectionString: urls.cloud, max: 10 });
  cloudPool.on("error", () => undefined);
  await runCloudMigrations(cloudPool, cloudSchemaDirectory);
  cloudStore = new PostgresCloudStore(cloudPool);
  const cloudPort = await freePort();
  cloudUrl = `http://127.0.0.1:${cloudPort}`;
  cloudConfig = loadCloudConfig({
    NODE_ENV: "test",
    CLOUD_STORE: "postgres",
    CLOUD_DATABASE_URL: urls.cloud,
    CLOUD_SECRET_KEY,
    CLOUD_ORY_ISSUER: ISSUER,
    CLOUD_ORY_CLIENT_ID: "cloud-acceptance",
    CLOUD_ORY_CLIENT_SECRET: "cloud-acceptance-secret",
    CLOUD_ORY_REDIRECT_URI: `${FRONTEND_ORIGIN}/api/auth/callback`,
    CLOUD_SESSION_SECRET,
    CLOUD_PUBLIC_URL: cloudUrl,
    CLOUD_FRONTEND_URL: FRONTEND_ORIGIN,
    CLOUD_CORE_API_URL: growthUrl,
    CLOUD_CORE_SERVICE_TOKEN: CORE_TOKEN,
    CLOUD_BILLING_SERVICE_URL: billingUrl,
    CLOUD_BILLING_SERVICE_SECRET: INTERNAL_SECRET,
    CLOUD_BILLING_SNAPSHOT_SECRET: SNAPSHOT_SECRET,
    CLOUD_OPENROUTER_API_KEY: "cloud-free-fixture-key",
    CLOUD_INFERENCE_PAID_OPENROUTER_API_KEY: "cloud-paid-fixture-key",
    CLOUD_INFERENCE_FREE_CREDIT_MODELS: JSON.stringify([CREDIT_MODEL]),
    CLOUD_INFERENCE_PAID_MODELS: JSON.stringify([PAID_MODEL]),
    CLOUD_INFERENCE_MARKUP_BPS: "1500",
    CLOUD_INFERENCE_MAX_RESERVATION_OUTPUT_TOKENS: "1",
    CLOUD_SEARCH_PROVIDER: "tavily",
    CLOUD_SEARCH_API_KEY: "tavily-fixture-key",
    CLOUD_SEARCH_BASE_COST_MICRO_USD: "5000",
    CLOUD_INFERENCE_WORKSPACE_DAILY_REQUESTS: "100",
    CLOUD_INFERENCE_MAX_WORKSPACE_DAILY_REQUESTS: "100",
    CLOUD_INFERENCE_WORKSPACE_DAILY_TOKENS: "1000000",
    CLOUD_INFERENCE_MAX_WORKSPACE_DAILY_TOKENS: "1000000",
    CLOUD_INFERENCE_WORKSPACE_REQUESTS_PER_MINUTE: "100",
    CLOUD_INFERENCE_MAX_WORKSPACE_REQUESTS_PER_MINUTE: "100",
    CLOUD_INFERENCE_GLOBAL_REQUESTS_PER_MINUTE: "1000",
    CLOUD_INFERENCE_WORKSPACE_MAX_CONCURRENT: "4",
    CLOUD_INFERENCE_MAX_WORKSPACE_MAX_CONCURRENT: "4",
  });
  cloudApp = await buildCloudApp({
    config: cloudConfig,
    store: cloudStore,
    fetchImpl: fixtureFetch as never,
  });
  await cloudApp.listen({ host: "127.0.0.1", port: cloudPort });

  // Spectra: real Postgres store, API app and worker with Core org sync.
  spectraPool = new Pool({ connectionString: urls.spectra, max: 10 });
  spectraPool.on("error", () => undefined);
  await runSpectraMigrations(spectraPool, spectraSchemaDirectory);
  spectraStore = new PostgresSpectraStore(spectraPool);
  const spectraPort = await freePort();
  spectraUrl = `http://127.0.0.1:${spectraPort}`;
  await mkdir("/tmp/opencode", { recursive: true });
  const artifactDir = await mkdtemp(join("/tmp/opencode", "accept-spectra-"));
  tempDirectories.push(artifactDir);
  spectraConfig = loadSpectraConfig({
    NODE_ENV: "test",
    SPECTRA_STORE: "postgres",
    SPECTRA_DATABASE_URL: urls.spectra,
    SPECTRA_SECRET_KEY,
    SPECTRA_FRONTEND_URL: FRONTEND_ORIGIN,
    SPECTRA_ORY_ISSUER: ISSUER,
    SPECTRA_ORY_CLIENT_ID: "spectra-acceptance",
    SPECTRA_ORY_CLIENT_SECRET: "spectra-acceptance-secret",
    SPECTRA_ORY_REDIRECT_URI: `${FRONTEND_ORIGIN}/api/auth/callback`,
    SPECTRA_SESSION_SECRET,
    SPECTRA_ARTIFACT_DIR: artifactDir,
    SPECTRA_ALLOW_HTTP_TARGETS: "true",
    SPECTRA_ALLOW_PRIVATE_TARGETS: "true",
    SPECTRA_CORE_API_URL: growthUrl,
    SPECTRA_CORE_SERVICE_TOKEN: CORE_TOKEN,
    BILLING_SERVICE_URL: billingUrl,
    BILLING_SERVICE_SECRET: INTERNAL_SECRET,
    BILLING_SNAPSHOT_SECRET: SNAPSHOT_SECRET,
    SPECTRA_MANAGED_GRADER_API_URL: `${fixtureUrl}/spectra/v1`,
    SPECTRA_MANAGED_GRADER_API_KEY: "spectra-grader-fixture-key",
    SPECTRA_MANAGED_GRADER_MODEL: "fixture-judge",
    SPECTRA_MANAGED_GRADER_INPUT_MICRO_USD_PER_MILLION: "2000000",
    SPECTRA_MANAGED_GRADER_OUTPUT_MICRO_USD_PER_MILLION: "4000000",
    SPECTRA_MANAGED_GRADER_MAX_INPUT_TOKENS: "2048",
    SPECTRA_MANAGED_GRADER_MAX_OUTPUT_TOKENS: "128",
    SPECTRA_MANAGED_GRADER_MAX_PROMPT_CHARS: "4000",
    SPECTRA_MANAGED_GRADER_TIMEOUT_MS: "5000",
  });
  spectraApp = await buildSpectraApp({
    config: spectraConfig,
    store: spectraStore,
  });
  await spectraApp.listen({ host: "127.0.0.1", port: spectraPort });

  // Vessel/Agency: real Postgres schema and partner business routes.
  agencyPool = new Pool({ connectionString: urls.agency, max: 10 });
  agencyPool.on("error", () => undefined);
  await runAgencyMigrations(agencyPool);
  const agencyPort = await freePort();
  agencyUrl = `http://127.0.0.1:${agencyPort}`;
  agencyConfig = readAgencyConfig({
    TENANT_DATABASE_URL: urls.agency,
    TENANT_SERVER_ENVIRONMENT: "test",
    TENANT_PLATFORM_BASE_DOMAIN: "agency.example",
    TENANT_PARTNER_OIDC_ISSUER_URL: "http://issuer.example",
    TENANT_PARTNER_APP_BASE_URL: PARTNER_ORIGIN,
    TENANT_APP_BASE_URL: "http://localhost:3010",
    LOG_LEVEL: "silent",
    AGENCY_BILLING_ENFORCEMENT: "true",
    BILLING_SERVICE_URL: billingUrl,
    BILLING_SERVICE_SECRET: INTERNAL_SECRET,
    BILLING_SNAPSHOT_SECRET: SNAPSHOT_SECRET,
  });
  agencyApp = await buildAgencyApp(
    { pool: agencyPool, config: agencyConfig },
    [registerPartnerBusinessRoutes],
  );
  await agencyApp.listen({ host: "127.0.0.1", port: agencyPort });

  growthBilling = new BillingClient({
    url: billingUrl,
    secret: INTERNAL_SECRET,
    snapshotSecret: SNAPSHOT_SECRET,
    product: "growth",
    timeoutMs: 10_000,
  });
  spectraBilling = new BillingClient({
    url: billingUrl,
    secret: INTERNAL_SECRET,
    snapshotSecret: SNAPSHOT_SECRET,
    product: "spectra",
    timeoutMs: 10_000,
  });
  agentsBilling = new BillingClient({
    url: billingUrl,
    secret: INTERNAL_SECRET,
    snapshotSecret: SNAPSHOT_SECRET,
    product: "agents",
    timeoutMs: 10_000,
  });
  agencyBilling = new BillingClient({
    url: billingUrl,
    secret: INTERNAL_SECRET,
    snapshotSecret: SNAPSHOT_SECRET,
    product: "agency",
    timeoutMs: 10_000,
  });

  await createPlanFixtures(suffix);
}

async function stopSharedStack(): Promise<void> {
  for (const server of [
    cloudApp,
    growthApp,
    spectraApp,
    agencyApp,
    billingApp,
  ]) {
    if (server) await server.close().catch(() => undefined);
  }
  await cloudStore?.close().catch(() => undefined);
  for (const pool of [cloudPool, growthPool, spectraPool, agencyPool, billingPool]) {
    await pool?.end().catch(() => undefined);
  }
  if (fixtureServer) await stopHttp(fixtureServer).catch(() => undefined);
  if (adminClient) {
    for (const name of createdDatabases) {
      await adminClient
        .query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)
        .catch(() => undefined);
    }
    await adminClient.end().catch(() => undefined);
  }
}

before(async () => {
  if (!adminDatabaseUrl) return;
  await startSharedStack();
}, { timeout: 180_000 });

after(async () => {
  if (!adminDatabaseUrl) return;
  await stopSharedStack();
}, { timeout: 60_000 });

async function runCloudChat(input: {
  workspaceId: string;
  token: string;
  model?: string;
}) {
  const response = await fetch(`${cloudUrl}/v1/inference/chat/completions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${input.token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: input.model ?? CREDIT_MODEL,
      messages: [{ role: "user", content: "Acceptance prompt" }],
    }),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: text,
    json: text ? JSON.parse(text) : null,
  };
}

async function cloudSearch(token: string) {
  const response = await fetch(`${cloudUrl}/v1/search`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ query: "acceptance search" }),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: text,
    json: text ? JSON.parse(text) : null,
  };
}

async function runCaption(
  fixture: GrowthUserFixture,
  operationKey: string,
) {
  const response = await fetch(`${growthUrl}/api/caption-assist/generate`, {
    method: "POST",
    headers: {
      ...growthHeaders(fixture),
      "content-type": "application/json",
      "idempotency-key": operationKey,
    },
    body: JSON.stringify({
      mode: "base",
      direction: "Acceptance launch post for the shared wallet",
    }),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: text,
    json: text ? JSON.parse(text) : null,
  };
}

async function createSpectraRun(input: {
  workspaceId: string;
  headers: Record<string, string>;
  cases?: number;
  rubric?: boolean;
  maxCostUsd?: number;
}) {
  const base = `${spectraUrl}/api/workspaces/${input.workspaceId}`;
  if (input.maxCostUsd !== undefined) {
    const patched = await fetch(base, {
      method: "PATCH",
      headers: { ...input.headers, "content-type": "application/json" },
      body: JSON.stringify({ limits: { maxCostUsd: input.maxCostUsd } }),
    });
    assert.equal(patched.status, 200, await patched.text());
  }
  const cases = input.cases ?? 1;
  const suiteBody = input.rubric
    ? {
        name: `Acceptance rubric suite ${randomUUID().slice(0, 6)}`,
        tasks: [
          {
            id: "case-0",
            title: "Case 0",
            turns: [{ content: "say hello" }],
            graders: [
              {
                type: "llm_rubric",
                rubric: "The output must be ok.",
                min: 0.8,
                label: "managed rubric",
              },
            ],
            requirementIds: [],
          },
        ],
      }
    : {
        name: `Acceptance suite ${randomUUID().slice(0, 6)}`,
        cases: Array.from({ length: cases }, (_, index) => ({
          id: `case-${index}`,
          title: `Case ${index}`,
          input: "hello",
          expected: "hello",
          grader: { type: "equals" },
        })),
      };
  const suiteResponse = await fetch(`${base}/suites`, {
    method: "POST",
    headers: { ...input.headers, "content-type": "application/json" },
    body: JSON.stringify(suiteBody),
  });
  const suiteText = await suiteResponse.text();
  assert.equal(suiteResponse.status, 201, suiteText);
  const suite = JSON.parse(suiteText).suite;
  const targetResponse = await fetch(`${base}/targets`, {
    method: "POST",
    headers: { ...input.headers, "content-type": "application/json" },
    body: JSON.stringify({
      name: `Fixture target ${randomUUID().slice(0, 6)}`,
      kind: "fixture",
      config: { variant: "good" },
    }),
  });
  const targetText = await targetResponse.text();
  assert.equal(targetResponse.status, 201, targetText);
  const target = JSON.parse(targetText).target;
  const runResponse = await fetch(`${base}/runs`, {
    method: "POST",
    headers: { ...input.headers, "content-type": "application/json" },
    body: JSON.stringify({ suiteId: suite.id, targetId: target.id }),
  });
  const runText = await runResponse.text();
  return {
    status: runResponse.status,
    body: runText,
    json: runText ? JSON.parse(runText) : null,
    suite,
    target,
  };
}

async function runSpectraWorkerOnce(workerId: string, markupBps = 1500) {
  return runWorkerOnce({
    store: spectraStore,
    workerId,
    policy: { allowHttpTargets: true, allowPrivateTargets: true, timeoutMs: 10_000 },
    billing: spectraBilling,
    markupBps,
    managedGrader: spectraConfig.managedGrader!,
    lookupImpl: async () => [{ address: "127.0.0.1", family: 4 }],
  });
}

async function createGrowthUserOnly(prefix: string) {
  const suffix = `${prefix}-${randomUUID().slice(0, 8)}`;
  const email = `${suffix}@kasitek.test`;
  const userId = `user_${suffix}`;
  const sessionToken = `growth-session-${suffix}`;
  await growthPool.query(
    `INSERT INTO "User"(id,name,email,"emailVerified","createdAt","updatedAt")
     VALUES($1,$2,$3,NOW(),NOW(),NOW())`,
    [userId, `Owner ${prefix}`, email],
  );
  await growthPool.query(
    `INSERT INTO "ExternalIdentity"(issuer,subject,"userId") VALUES($1,$2,$3)`,
    [ISSUER, email, userId],
  );
  await growthPool.query(
    `INSERT INTO "Session"(id,"userId","refreshToken","identityCheckedAt","providerRefreshedAt","sessionToken",expires,"lastActivityAt","idToken")
     VALUES($1,$2,'console:fixture',NOW(),NOW(),$3,NOW()+INTERVAL '1 day',NOW(),'fixture')`,
    [`sess_${suffix}`, userId, sha256(sessionToken)],
  );
  return { userId, email, sessionToken };
}

async function activateSmallSubscription(
  fixture: GrowthUserFixture,
  periodStart: Date,
  periodEnd: Date,
) {
  const checkout = await growthBilling.checkout({
    tenantId: fixture.orgId,
    planKey: smallPlanKey,
    email: fixture.email,
    idempotencyKey: `accept-sub-${fixture.orgId}-${randomUUID()}`,
    returnUrl: `${FRONTEND_ORIGIN}/billing`,
  });
  const subCode = `SUB_${checkout.reference}`;
  const invoiceCode = `INV_INITIAL_${checkout.reference}`;
  fixtureState.paystackSubscriptions.set(subCode, {
    status: "active",
    planCode: "PLN_ACCEPT",
    customerCode: "CUS_ACCEPT",
    authorizationCode: "AUTH_ACCEPT",
    reusable: true,
    periodStart: periodStart.toISOString(),
    periodEnd: periodEnd.toISOString(),
    invoiceCode,
  });
  const paid = await sendWebhook("charge.success", {
    id: `sub-paid-${randomUUID()}`,
    status: "success",
    reference: checkout.reference,
    amount: 100,
    currency: "ZAR",
    subscription_code: subCode,
    invoice_code: invoiceCode,
    customer: { customer_code: "CUS_ACCEPT", id: 987654 },
  });
  assert.equal(paid.status, 200, paid.body);
  assert.equal(paid.json.processed, true);
  const snapshot = await growthBilling.snapshot(fixture.orgId, true);
  assert.equal(snapshot.plan?.key, smallPlanKey);
  assert.equal(snapshot.access, "active");
  assert.ok(snapshot.subscription?.id);
  return {
    reference: checkout.reference,
    subCode,
    subscriptionId: snapshot.subscription!.id,
  };
}

async function purchaseCreditPack(fixture: GrowthUserFixture): Promise<string> {
  const checkout = await growthBilling.checkoutCreditPack({
    tenantId: fixture.orgId,
    packKey: "kasitek-credits-10usd",
    email: fixture.email,
    idempotencyKey: `accept-pack-${fixture.orgId}-${randomUUID()}`,
    returnUrl: `${FRONTEND_ORIGIN}/billing`,
  });
  const paid = await sendWebhook("charge.success", {
    id: `pack-paid-${randomUUID()}`,
    status: "success",
    reference: checkout.reference,
    amount: 24_900,
    currency: "ZAR",
    customer: { customer_code: "CUS_ACCEPT", id: 987654 },
  });
  assert.equal(paid.status, 200, paid.body);
  assert.equal(paid.json.processed, true);
  return checkout.reference;
}

async function createSocialChannelFixture(org: { userId: string; orgId: string }) {
  const id = `social_${randomUUID()}`;
  const encrypted = encryptSocialSecret(growthConfig, "fixture-x-access-token");
  await growthPool.query(
    `INSERT INTO "SocialChannelConnection"(
       id, "userId", "orgId", platform, status, "displayName",
       "externalAccountId", "accessToken", metadata, "updatedAt"
     ) VALUES($1,$2,$3,'X'::"SocialPlatform",'CONNECTED'::"SocialChannelStatus",
       'Fixture X',$4,$5,'{}'::jsonb,NOW())`,
    [id, org.userId, org.orgId, `fixture-x-${id}`, encrypted],
  );
  return id;
}

async function createScheduledPost(
  fixture: GrowthUserFixture,
  channelId: string,
  scheduledFor: Date,
) {
  const response = await fetch(`${growthUrl}/api/social/posts`, {
    method: "POST",
    headers: { ...growthHeaders(fixture), "content-type": "application/json" },
    body: JSON.stringify({
      content: `Scheduled acceptance post ${randomUUID().slice(0, 6)}`,
      channels: ["X"],
      channelSelections: { X: channelId },
      status: "SCHEDULED",
      scheduledFor: scheduledFor.toISOString(),
    }),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: text,
    json: text ? JSON.parse(text) : null,
  };
}

async function runSocialPublishWorker(limit = 10) {
  return processDueSocialPublishJobs(growthPool, limit, {
    config: growthConfig,
    fetch: fixtureFetch as never,
    log: { error: () => undefined },
  });
}

function sleepUntil(timestamp: number): Promise<void> {
  const delay = Math.max(0, timestamp - Date.now());
  return new Promise((resolve) => setTimeout(resolve, delay));
}

function base64url(value: string | Buffer): string {
  return Buffer.from(value).toString("base64url");
}

function createDpopKey() {
  const { publicKey, privateKey } = generateKeyPairSync("ec", {
    namedCurve: "P-256",
  });
  const exported = publicKey.export({ format: "jwk" }) as Record<string, unknown>;
  const publicJwk = {
    kty: exported.kty,
    crv: exported.crv,
    x: exported.x,
    y: exported.y,
  };
  const jkt = createHash("sha256")
    .update(JSON.stringify(publicJwk))
    .digest("base64url");
  return { privateKey, publicJwk, jkt };
}

function dpopProof(
  key: ReturnType<typeof createDpopKey>,
  input: { method: string; url: string; token?: string },
): string {
  const target = new URL(input.url);
  const header = { typ: "dpop+jwt", alg: "ES256", jwk: key.publicJwk };
  const payload: Record<string, unknown> = {
    htm: input.method.toUpperCase(),
    htu: `${target.origin}${target.pathname}`,
    iat: Math.floor(Date.now() / 1000),
    jti: `proof-${randomUUID()}`,
  };
  if (input.token)
    payload.ath = createHash("sha256").update(input.token).digest("base64url");
  const signingInput = `${base64url(JSON.stringify(header))}.${base64url(
    JSON.stringify(payload),
  )}`;
  const signature = sign("sha256", Buffer.from(signingInput), {
    key: key.privateKey,
    dsaEncoding: "ieee-p1363",
  });
  return `${signingInput}.${base64url(signature)}`;
}

async function waitForHttp(url: string, child: ChildProcess, logs: string[], timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = "";
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Child exited ${child.exitCode}\n${logs.join("").slice(-2000)}`);
    }
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (response.ok) return;
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
  throw new Error(`Process at ${url} did not become ready: ${lastError}`);
}

async function stopChild(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) return;
  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    child.once("exit", finish);
    child.kill("SIGTERM");
    setTimeout(() => {
      if (child.exitCode === null) child.kill("SIGKILL");
      finish();
    }, 3000).unref();
  });
}

async function createCanonicalFixture(prefix: string) {
  const growth = await createGrowthOrgFixture(prefix, null);
  const ensured = await growthBilling.ensureAccount({
    tenantId: growth.orgId,
    name: `Acceptance ${prefix}`,
    billingEmail: growth.email,
    ownerIssuer: ISSUER,
    ownerSubject: growth.email,
    payerOrganizationId: growth.orgId,
  });
  const assigned = await billingAdmin(
    "POST",
    `/admin/accounts/${ensured.accountId}/subscriptions/assign`,
    { planKey: smallPlanKey, reason: "integrated acceptance canonical payer" },
  );
  assert.equal(assigned.status, 200, JSON.stringify(assigned.json));
  const accountId = ensured.accountId as string;

  // Nexus Cloud workspace linked to the canonical Core organization.
  const cloudHeaders = cloudSessionHeaders(growth.email, `Nexus ${prefix}`);
  const sessionResponse = await fetch(`${cloudUrl}/api/v1/session`, {
    headers: cloudHeaders,
  });
  const sessionText = await sessionResponse.text();
  assert.equal(sessionResponse.status, 200, sessionText);
  const workspaceId = JSON.parse(sessionText).workspaces[0].id as string;
  const linkResponse = await fetch(`${cloudUrl}/api/v1/workspaces/${workspaceId}/organization`, {
    method: "POST",
    headers: { ...cloudHeaders, "content-type": "application/json" },
    body: JSON.stringify({ organizationId: growth.orgId }),
  });
  const linkText = await linkResponse.text();
  assert.equal(linkResponse.status, 200, linkText);
  const overviewResponse = await fetch(
    `${cloudUrl}/api/v1/workspaces/${workspaceId}/billing/overview`,
    { headers: cloudHeaders },
  );
  const overviewText = await overviewResponse.text();
  assert.equal(overviewResponse.status, 200, overviewText);
  const overview = JSON.parse(overviewText).billing;
  assert.equal(overview.accountId, accountId);
  assert.equal(overview.plan?.key, smallPlanKey);
  const grantResponse = await fetch(
    `${cloudUrl}/api/v1/workspaces/${workspaceId}/inference/grants`,
    {
      method: "POST",
      headers: { ...cloudHeaders, "content-type": "application/json" },
      body: JSON.stringify({ label: "acceptance-shared-wallet" }),
    },
  );
  const grantText = await grantResponse.text();
  assert.equal(grantResponse.status, 201, grantText);
  const token = JSON.parse(grantText).token as string;

  // Ripple Growth org is the same Core org id.
  const captionFixture = { ...growth };

  // Spectra Core-linked workspace syncs limits from Billing through Core.
  const spectra = await createSpectraWorkspaceFixture(prefix, growth);

  const accountLinks = await billingPool.query<{ product: string; tenant_id: string }>(
    `SELECT product, tenant_id FROM billing.account_links
      WHERE billing_account_id=$1 AND status='active' ORDER BY product`,
    [accountId],
  );
  assert.deepEqual(
    accountLinks.rows,
    [
      { product: "agents", tenant_id: workspaceId },
      { product: "growth", tenant_id: growth.orgId },
      { product: "spectra", tenant_id: growth.orgId },
    ],
  );
  return {
    growth,
    captionFixture,
    cloud: { workspaceId, headers: cloudHeaders, token },
    spectra,
    accountId,
  };
}

test(
  "2.5 / 5.9 / 7.2 canonical payer shares one wallet across Nexus, Ripple and Spectra grader with independent 15% rounding, holds, freeze, zero-wallet denial and pack recovery",
  { skip, timeout: 120_000 },
  async () => {
    if (!adminDatabaseUrl) return;
    resetProviderCounters();
    const fx = await createCanonicalFixture("wallet");
    const initial = await creditSummaryFromBilling(agentsBilling, fx.cloud.workspaceId);
    assert.equal(initial.credits.balance, SMALL_PLAN_CREDITS.toString());
    assert.equal(initial.credits.available, SMALL_PLAN_CREDITS.toString());
    assert.equal(initial.credits.reserved, "0");
    assert.equal(initial.credits.frozen, "0");
    assert.equal(initial.credits.purchasedAvailable, "0");
    assert.deepEqual(
      initial.grants.map((grant) => [grant.source, String(grant.amount)]),
      [["PLAN", SMALL_PLAN_CREDITS.toString()]],
    );

    // Nexus inference: 3 micro base * 1.15 rounded up = 4 micro.
    const nexus = await runCloudChat({
      workspaceId: fx.cloud.workspaceId,
      token: fx.cloud.token,
      model: CREDIT_MODEL,
    });
    assert.equal(nexus.status, 200, nexus.body);
    assert.equal(fixtureState.chatCalls.length, 1);
    const expectedNexus = 4n;

    // Ripple caption: 1 micro base * 1.15 rounded up = 2 micro.
    const caption = await runCaption(fx.captionFixture, "accept-caption-wallet-01");
    assert.equal(caption.status, 200, caption.body);
    assert.equal(caption.json.captions[0].caption, "Fixture launch caption");
    assert.equal(fixtureState.captionCalls.length, 1);
    const expectedRipple = 2n;

    // Spectra managed grader: 280 micro base * 1.15 = 322 micro; hold visible while provider is in flight.
    const run = await createSpectraRun({
      workspaceId: fx.spectra.workspaceId,
      headers: fx.spectra.headers,
      rubric: true,
    });
    assert.equal(run.status, 201, run.body);
    const hold = await setGraderHold();
    const worker = runSpectraWorkerOnce("accept-wallet-grader");
    await hold.entered;
    const duringHold = await creditSummaryFromBilling(agentsBilling, fx.cloud.workspaceId);
    assert.ok(BigInt(duringHold.credits.reserved) > 0n, "grader reservation must be held");
    assert.equal(
      BigInt(duringHold.credits.available),
      BigInt(duringHold.credits.balance) -
        BigInt(duringHold.credits.reserved) -
        BigInt(duringHold.credits.frozen),
    );
    const balanceDuringHold = BigInt(duringHold.credits.balance);
    hold.release();
    assert.equal(await worker, true);
    assert.equal(fixtureState.graderCalls.length, 1);
    const afterGrader = await creditSummaryFromBilling(agentsBilling, fx.cloud.workspaceId);
    assert.equal(afterGrader.credits.reserved, "0");
    const expectedGrader = 322n;
    assert.equal(
      BigInt(afterGrader.credits.balance),
      balanceDuringHold - expectedGrader,
    );
    assert.equal(
      BigInt(afterGrader.credits.balance),
      SMALL_PLAN_CREDITS - expectedNexus - expectedRipple - expectedGrader,
    );

    // Three searches: fixed 5000 micro base * 1.15 = 5750 micro each.
    for (let index = 0; index < 3; index += 1) {
      const search = await cloudSearch(fx.cloud.token);
      assert.equal(search.status, 200, search.body);
      assert.equal(search.json.costMicroUsd, "5750");
    }
    assert.equal(fixtureState.searchCalls.length, 3);
    const zero = await creditSummaryFromBilling(agentsBilling, fx.cloud.workspaceId);
    assert.equal(zero.credits.balance, "0");
    assert.equal(zero.credits.available, "0");
    assert.equal(zero.credits.reserved, "0");
    assert.equal(zero.credits.frozen, "0");
    assert.equal(zero.credits.purchasedAvailable, "0");

    // Ledger reconciles exactly once per operation; no Nexus/Spectra double debit.
    const debits = zero.ledger.filter((entry) => entry.type === "debit");
    // There are 3 searches + Nexus + Ripple + Spectra = 6 debits.
    assert.equal(debits.length, 6, "expected exactly six posted debits");
    assert.deepEqual(
      debits.map((entry) => entry.amount).sort(),
      ["-2", "-4", "-322", "-5750", "-5750", "-5750"].sort(),
    );
    const totalDebited = debits.reduce((sum, entry) => sum + BigInt(entry.amount), 0n);
    assert.equal(-totalDebited, SMALL_PLAN_CREDITS);
    assert.equal(
      BigInt(zero.credits.balance),
      SMALL_PLAN_CREDITS + totalDebited,
    );

    // Last affordable operation already reached zero; next paid operations are denied before provider I/O.
    const chatCountBeforeDenied = fixtureState.chatCalls.length;
    const deniedNexus = await runCloudChat({
      workspaceId: fx.cloud.workspaceId,
      token: fx.cloud.token,
      model: CREDIT_MODEL,
    });
    assert.equal(deniedNexus.status, 402, deniedNexus.body);
    assert.equal(fixtureState.chatCalls.length, chatCountBeforeDenied);

    const deniedSearch = await cloudSearch(fx.cloud.token);
    assert.equal(deniedSearch.status, 429, deniedSearch.body);
    assert.equal(deniedSearch.json.error.code, "SEARCH_QUOTA_EXCEEDED");
    assert.equal(fixtureState.searchCalls.length, 3);
    const afterDenied = await creditSummaryFromBilling(agentsBilling, fx.cloud.workspaceId);
    assert.equal(afterDenied.credits.balance, "0");
    assert.equal(afterDenied.credits.reserved, "0");

    const deniedRun = await createSpectraRun({
      workspaceId: fx.spectra.workspaceId,
      headers: fx.spectra.headers,
      rubric: true,
    });
    assert.equal(deniedRun.status, 201, deniedRun.body);
    const deniedGraderWorker = await runSpectraWorkerOnce("accept-wallet-grader-denied");
    assert.equal(deniedGraderWorker, true);
    assert.equal(fixtureState.graderCalls.length, 1, "provider must not be called at zero balance");
    const deniedSummary = await creditSummaryFromBilling(agentsBilling, fx.cloud.workspaceId);
    assert.equal(deniedSummary.credits.balance, "0");
    assert.equal(deniedSummary.credits.reserved, "0");

    // Top-up through the normal product checkout + authenticated provider webhook.
    const checkout = await growthBilling.checkoutCreditPack({
      tenantId: fx.growth.orgId,
      packKey: "kasitek-credits-10usd",
      email: fx.growth.email,
      idempotencyKey: `accept-pack-${randomUUID()}`,
      returnUrl: `${FRONTEND_ORIGIN}/billing`,
    });
    const packPaid = await sendWebhook("charge.success", {
      id: `pack-event-${randomUUID()}`,
      status: "success",
      reference: checkout.reference,
      amount: 24_900,
      currency: "ZAR",
      customer: { customer_code: "CUS_ACCEPT", id: 987654 },
    });
    assert.equal(packPaid.status, 200, packPaid.body);
    assert.equal(packPaid.json.processed, true);
    const replayPack = await sendWebhook("charge.success", {
      id: `pack-event-${randomUUID()}`,
      status: "success",
      reference: checkout.reference,
      amount: 24_900,
      currency: "ZAR",
      customer: { customer_code: "CUS_ACCEPT", id: 987654 },
    });
    assert.equal(replayPack.status, 200, replayPack.body);
    const afterPack = await creditSummaryFromBilling(agentsBilling, fx.cloud.workspaceId);
    assert.equal(afterPack.credits.balance, "10000000");
    assert.equal(afterPack.credits.available, "10000000");
    assert.equal(afterPack.credits.purchasedAvailable, "10000000");
    assert.equal(
      afterPack.grants.filter((grant) => grant.source === "PURCHASE").length,
      1,
    );

    // Dispute freeze isolates the purchased credits from available spending; resolve releases them.
    const dispute = await sendWebhook("charge.dispute.create", {
      id: 91001,
      refund_amount: 24_900,
      currency: "ZAR",
      status: "awaiting-merchant-feedback",
      resolution: null,
      transaction: {
        id: 91001001,
        reference: checkout.reference,
        amount: 24_900,
        currency: "ZAR",
      },
      transaction_reference: null,
    });
    assert.equal(dispute.status, 200, dispute.body);
    const frozen = await creditSummaryFromBilling(agentsBilling, fx.cloud.workspaceId);
    assert.equal(frozen.credits.balance, "10000000");
    assert.equal(frozen.credits.frozen, "10000000");
    assert.equal(frozen.credits.available, "0");
    const resolved = await sendWebhook("charge.dispute.resolve", {
      id: 91001,
      refund_amount: 0,
      currency: "ZAR",
      status: "resolved",
      resolution: "declined",
      transaction: {
        id: 91001001,
        reference: checkout.reference,
        amount: 24_900,
        currency: "ZAR",
      },
      transaction_reference: null,
    });
    assert.equal(resolved.status, 200, resolved.body);
    const unfrozen = await creditSummaryFromBilling(agentsBilling, fx.cloud.workspaceId);
    assert.equal(unfrozen.credits.frozen, "0");
    assert.equal(unfrozen.credits.available, "10000000");

    // Top-up does not override the exhausted monthly search count (3).
    const searchCount = await cloudSearch(fx.cloud.token);
    assert.equal(searchCount.status, 429, searchCount.body);
    assert.equal(searchCount.json.error.code, "SEARCH_QUOTA_EXCEEDED");
    assert.equal(fixtureState.searchCalls.length, 3, "count denial must not call provider");

    // Top-up does not override an active spend cap.
    // Nexus reserves against the product-wide cap (null workspaceId is the
    // current Cloud attribution path; workspace-scoped Nexus caps are reported
    // separately as a release gap because Cloud omits workspaceId).
    const cap = await agentsBilling.upsertSpendCap({
      tenantId: fx.cloud.workspaceId,
      targetProduct: "agents",
      workspaceId: null,
      monthlyLimitMicroUsd: "0",
      active: true,
    });
    assert.equal(cap.active, true);
    const chatCallsBeforeCap = fixtureState.chatCalls.length;
    const capped = await runCloudChat({
      workspaceId: fx.cloud.workspaceId,
      token: fx.cloud.token,
      model: CREDIT_MODEL,
    });
    assert.equal(capped.status, 402, capped.body);
    assert.match(capped.body, /Insufficient AI credits/i);
    assert.equal(fixtureState.chatCalls.length, chatCallsBeforeCap);
    const cappedSummary = await creditSummaryFromBilling(agentsBilling, fx.cloud.workspaceId);
    assert.equal(cappedSummary.credits.balance, "10000000");
    assert.equal(cappedSummary.credits.reserved, "0");

    // Ripple enforces a workspace-scoped spend cap and never calls the provider.
    const growthCap = await agentsBilling.upsertSpendCap({
      tenantId: fx.cloud.workspaceId,
      targetProduct: "growth",
      workspaceId: fx.growth.orgId,
      monthlyLimitMicroUsd: "0",
      active: true,
    });
    assert.equal(growthCap.active, true);
    const captionCallsBeforeCap = fixtureState.captionCalls.length;
    const cappedCaption = await runCaption(
      fx.captionFixture,
      "accept-caption-spend-cap-01",
    );
    assert.equal(cappedCaption.status, 403, cappedCaption.body);
    assert.equal(cappedCaption.json.code, "spend_cap_exceeded");
    assert.equal(fixtureState.captionCalls.length, captionCallsBeforeCap);
  },
);

test(
  "3.7 / 7.3 purchased top-up credits survive worker renewal and period-end downgrade with explicit provider times; replay is inert and the recovery link remains usable",
  { skip, timeout: 120_000 },
  async () => {
    if (!adminDatabaseUrl) return;
    resetProviderCounters();
    const day = 86_400_000;
    const oldStart = new Date(Date.now() - 40 * day);
    // Explicit test time: provider fixture reports a first period that ends
    // shortly in the future; waiting past its boundary makes the existing
    // worker entry points due without editing subscription dates.
    const oldEnd = new Date(Date.now() + 1500);
    const nextEnd = addMonth(oldEnd);
    assert.ok(nextEnd.getTime() > Date.now());

    // Renewal path: the provider fixture reports an already-ended first period.
    const renewal = await createGrowthOrgFixture("renewal-topup", null);
    await growthBilling.ensureAccount({
      tenantId: renewal.orgId,
      name: "Renewal Topup",
      billingEmail: renewal.email,
      ownerIssuer: ISSUER,
      ownerSubject: renewal.email,
      payerOrganizationId: renewal.orgId,
    });
    const renewalSub = await activateSmallSubscription(renewal, oldStart, oldEnd);
    const renewalPackRef = await purchaseCreditPack(renewal);
    const beforeExpiry = await creditSummaryFromBilling(growthBilling, renewal.orgId);
    assert.equal(BigInt(beforeExpiry.credits.balance), SMALL_PLAN_CREDITS + 10_000_000n);
    assert.equal(beforeExpiry.credits.purchasedAvailable, "10000000");
    await sleepUntil(oldEnd.getTime() + 100);
    assert.equal(await expireCreditGrants(billingPool, 100), 1);
    const afterPlanExpiry = await creditSummaryFromBilling(growthBilling, renewal.orgId);
    assert.equal(afterPlanExpiry.credits.balance, "10000000");
    assert.equal(afterPlanExpiry.credits.available, "10000000");
    assert.equal(afterPlanExpiry.credits.purchasedAvailable, "10000000");
    assert.equal(
      afterPlanExpiry.grants.find((grant) => grant.source === "PLAN")?.remainingAmount,
      0,
    );
    assert.equal(
      afterPlanExpiry.grants.find((grant) => grant.source === "PURCHASE")?.remainingAmount,
      10_000_000,
    );

    // Existing Billing worker reconciliation advances the provider's next period.
    fixtureState.paystackSubscriptions.set(renewalSub.subCode, {
      status: "active",
      planCode: "PLN_ACCEPT",
      customerCode: "CUS_ACCEPT",
      authorizationCode: "AUTH_ACCEPT",
      reusable: true,
      periodStart: oldEnd.toISOString(),
      periodEnd: nextEnd.toISOString(),
      invoiceCode: `INV_RENEW_${renewalSub.subscriptionId}`,
    });
    const provider = providerFromConfig(billingConfig);
    const renewed = await reconcileSubscription(
      billingPool,
      provider,
      renewalSub.subscriptionId,
      billingConfig,
    );
    assert.equal(renewed.updated, true);
    assert.equal(renewed.status, "active");
    const renewalSnapshot = await growthBilling.snapshot(renewal.orgId, true);
    assert.equal(renewalSnapshot.plan?.key, smallPlanKey);
    assert.equal(renewalSnapshot.access, "active");
    assert.equal(
      renewalSnapshot.subscription?.currentPeriodEnd,
      nextEnd.toISOString(),
    );
    const afterRenewal = await creditSummaryFromBilling(growthBilling, renewal.orgId);
    assert.equal(BigInt(afterRenewal.credits.balance), SMALL_PLAN_CREDITS + 10_000_000n);
    assert.equal(afterRenewal.credits.purchasedAvailable, "10000000");
    assert.equal(afterRenewal.credits.expiringAvailable, SMALL_PLAN_CREDITS.toString());
    assert.equal(afterRenewal.credits.available, (SMALL_PLAN_CREDITS + 10_000_000n).toString());
    const renewalPlanGrant = afterRenewal.grants.find(
      (grant) =>
        grant.source === "PLAN" &&
        BigInt(grant.remainingAmount) === SMALL_PLAN_CREDITS,
    );
    assert.ok(renewalPlanGrant, "renewal must issue one new PLAN grant");
    const purchaseGrant = afterRenewal.grants.find((grant) => grant.source === "PURCHASE");
    assert.equal(purchaseGrant?.remainingAmount, 10_000_000);
    const renewalInvoices = await growthBilling.invoices(renewal.orgId);
    assert.equal(renewalInvoices.length, 3);
    const renewalInvoice = renewalInvoices.find(
      (invoice) =>
        invoice.periodStart === oldEnd.toISOString() &&
        invoice.periodEnd === nextEnd.toISOString(),
    );
    assert.ok(renewalInvoice, "renewal invoice must cover the provider period");
    assert.equal(renewalInvoice!.totalMinor, "100");

    // A replay of worker reconciliation and a late semantic duplicate charge
    // event do not add another invoice or allowance.
    const replayReconcile = await reconcileSubscription(
      billingPool,
      provider,
      renewalSub.subscriptionId,
      billingConfig,
    );
    assert.equal(replayReconcile.updated, true);
    const lateWebhook = await sendWebhook("charge.success", {
      id: `late-renewal-${randomUUID()}`,
      status: "success",
      reference: `late-renewal-${randomUUID()}`,
      amount: 100,
      currency: "ZAR",
      subscription_code: renewalSub.subCode,
      invoice_code: `INV_RENEW_${renewalSub.subscriptionId}`,
      customer: { customer_code: "CUS_ACCEPT", id: 987654 },
    });
    assert.equal(lateWebhook.status, 200, lateWebhook.body);
    assert.equal(lateWebhook.json.processed, true);
    assert.equal((await growthBilling.invoices(renewal.orgId)).length, 3);
    const afterReplay = await creditSummaryFromBilling(growthBilling, renewal.orgId);
    assert.equal(afterReplay.grants.filter((grant) => grant.source === "PLAN").length, 2);
    assert.equal(afterReplay.grants.filter((grant) => grant.source === "PURCHASE").length, 1);
    assert.equal(afterReplay.credits.purchasedAvailable, "10000000");

    // A paid operation drains the expiring PLAN grant before PURCHASE credits.
    const caption = await runCaption(renewal, "accept-renewal-caption-01");
    assert.equal(caption.status, 200, caption.body);
    const afterCaption = await creditSummaryFromBilling(growthBilling, renewal.orgId);
    assert.equal(afterCaption.credits.purchasedAvailable, "10000000");
    assert.equal(
      BigInt(afterCaption.credits.expiringAvailable),
      SMALL_PLAN_CREDITS - 2n,
    );
    const activePlanGrant = afterCaption.grants.find(
      (grant) => grant.source === "PLAN" && BigInt(grant.remainingAmount) > 0n,
    );
    assert.equal(
      BigInt(activePlanGrant!.remainingAmount),
      SMALL_PLAN_CREDITS - 2n,
    );

    // Downgrade path: period end is already due in the provider fixture.
    const downgrade = await createGrowthOrgFixture("downgrade-topup", null);
    await growthBilling.ensureAccount({
      tenantId: downgrade.orgId,
      name: "Downgrade Topup",
      billingEmail: downgrade.email,
      ownerIssuer: ISSUER,
      ownerSubject: downgrade.email,
      payerOrganizationId: downgrade.orgId,
    });
    const downgradeEnd = new Date(Date.now() + 1500);
    const downgradeSub = await activateSmallSubscription(
      downgrade,
      oldStart,
      downgradeEnd,
    );
    await purchaseCreditPack(downgrade);
    const scheduled = await growthBilling.scheduleDowngrade(
      downgrade.orgId,
      downgradeSub.subscriptionId,
      "kasitek-free",
    );
    assert.equal(scheduled.scheduled, true);
    assert.equal(scheduled.planKey, "kasitek-free");
    await sleepUntil(downgradeEnd.getTime() + 100);
    assert.equal(
      await applyDueScheduledDowngrades(billingPool, billingConfig),
      1,
    );
    assert.equal(await applyDueScheduledDowngrades(billingPool, billingConfig), 0);
    const downgradedSnapshot = await growthBilling.snapshot(downgrade.orgId, true);
    assert.equal(downgradedSnapshot.plan?.key, "kasitek-free");
    assert.equal(downgradedSnapshot.access, "active");
    const afterDowngrade = await creditSummaryFromBilling(growthBilling, downgrade.orgId);
    assert.equal(afterDowngrade.credits.balance, "10000000");
    assert.equal(afterDowngrade.credits.available, "10000000");
    assert.equal(afterDowngrade.credits.purchasedAvailable, "10000000");
    assert.equal(afterDowngrade.credits.expiringAvailable, "0");
    assert.equal(
      afterDowngrade.grants.find((grant) => grant.source === "PLAN")?.remainingAmount,
      0,
    );
    assert.equal(
      afterDowngrade.grants.find((grant) => grant.source === "PURCHASE")?.remainingAmount,
      10_000_000,
    );

    // The product billing recovery link remains usable after paid access ends.
    const recovery = await fetch(
      `${growthUrl}/api/billing/subscriptions/${downgradeSub.subscriptionId}/manage-link`,
      {
        method: "POST",
        headers: {
          ...growthHeaders(downgrade),
          "content-type": "application/json",
        },
        body: "{}",
      },
    );
    const recoveryText = await recovery.text();
    assert.equal(recovery.status, 200, recoveryText);
    assert.match(JSON.parse(recoveryText).link, /^https:\/\/paystack\.com\/manage\/subscriptions\//);
    void renewalPackRef;
  },
);

test(
  "5.9 paid action, denial and restored access after current entitlement refresh for Nexus, Ripple (API and job), Spectra and Vessel on the shared billing state",
  { skip, timeout: 120_000 },
  async () => {
    if (!adminDatabaseUrl) return;
    resetProviderCounters();
    const fx = await createCanonicalFixture("enforce");
    const assignAccountPlan = async (accountId: string, planKey: string) => {
      const assigned = await billingAdmin(
        "POST",
        `/admin/accounts/${accountId}/subscriptions/assign`,
        { planKey, reason: "5.9 entitlement state fixture" },
      );
      assert.equal(assigned.status, 200, JSON.stringify(assigned.json));
    };

    // Nexus: a paid model tier is allowed on the paid fixture plan, denied on
    // Free after the current signed entitlement refresh, then restored.
    const nexusAllowed = await runCloudChat({
      workspaceId: fx.cloud.workspaceId,
      token: fx.cloud.token,
      model: PAID_MODEL,
    });
    assert.equal(nexusAllowed.status, 200, nexusAllowed.body);
    assert.equal(fixtureState.chatCalls.length, 1);
    await assignAccountPlan(fx.accountId, "kasitek-free");
    const cloudFreeEntitlements = await fetch(
      `${cloudUrl}/api/v1/workspaces/${fx.cloud.workspaceId}/entitlements`,
      { headers: fx.cloud.headers },
    );
    const cloudFreeText = await cloudFreeEntitlements.text();
    assert.equal(cloudFreeEntitlements.status, 200, cloudFreeText);
    assert.equal(JSON.parse(cloudFreeText).entitlements.planKey, "kasitek-free");
    const nexusDenied = await runCloudChat({
      workspaceId: fx.cloud.workspaceId,
      token: fx.cloud.token,
      model: PAID_MODEL,
    });
    assert.equal(nexusDenied.status, 402, nexusDenied.body);
    assert.equal(nexusDenied.json.error.code, "PLAN_REQUIRED");
    assert.equal(fixtureState.chatCalls.length, 1);
    const searchDenied = await cloudSearch(fx.cloud.token);
    assert.equal(searchDenied.status, 402, searchDenied.body);
    assert.equal(searchDenied.json.error.code, "PLAN_REQUIRED");
    assert.equal(fixtureState.searchCalls.length, 0);
    await assignAccountPlan(fx.accountId, smallPlanKey);
    const cloudRestoredEntitlements = await fetch(
      `${cloudUrl}/api/v1/workspaces/${fx.cloud.workspaceId}/entitlements`,
      { headers: fx.cloud.headers },
    );
    const cloudRestoredText = await cloudRestoredEntitlements.text();
    assert.equal(cloudRestoredEntitlements.status, 200, cloudRestoredText);
    assert.equal(JSON.parse(cloudRestoredText).entitlements.planKey, smallPlanKey);
    const nexusRestored = await runCloudChat({
      workspaceId: fx.cloud.workspaceId,
      token: fx.cloud.token,
      model: PAID_MODEL,
    });
    assert.equal(nexusRestored.status, 200, nexusRestored.body);
    assert.equal(fixtureState.chatCalls.length, 2);

    // Ripple direct API: caption generation paid, denied after downgrade,
    // restored after plan/entitlement refresh.
    const captionAllowed = await runCaption(fx.growth, "accept-enforce-caption-1");
    assert.equal(captionAllowed.status, 200, captionAllowed.body);
    assert.equal(fixtureState.captionCalls.length, 1);
    await assignAccountPlan(fx.accountId, "kasitek-free");
    invalidateBillingSnapshot(fx.growth.orgId);
    const captionDenied = await runCaption(fx.growth, "accept-enforce-caption-2");
    assert.equal(captionDenied.status, 403, captionDenied.body);
    assert.equal(fixtureState.captionCalls.length, 1);
    await assignAccountPlan(fx.accountId, smallPlanKey);
    invalidateBillingSnapshot(fx.growth.orgId);
    const captionRestored = await runCaption(fx.growth, "accept-enforce-caption-3");
    assert.equal(captionRestored.status, 200, captionRestored.body);
    assert.equal(fixtureState.captionCalls.length, 2);

    // Ripple scheduled job: queued under the paid plan, downgraded before the
    // worker runs, denied before provider I/O, then a new job succeeds after
    // restore and refresh.
    const socialChannelId = await createSocialChannelFixture(fx.growth);
    const firstDue = new Date(Date.now() + 500);
    const scheduledFirst = await createScheduledPost(
      fx.growth,
      socialChannelId,
      firstDue,
    );
    assert.equal(scheduledFirst.status, 201, scheduledFirst.body);
    await assignAccountPlan(fx.accountId, "kasitek-free");
    invalidateBillingSnapshot(fx.growth.orgId);
    await sleepUntil(firstDue.getTime() + 120);
    const xBeforeDeniedJob = fixtureState.xPublishCalls.length;
    await runSocialPublishWorker(5);
    assert.equal(
      fixtureState.xPublishCalls.length,
      xBeforeDeniedJob,
      "downgraded scheduled job must not call provider",
    );
    const deniedJob = await growthPool.query<{
      status: string;
      error_message: string | null;
      metadata: Record<string, unknown> | null;
    }>(
      `SELECT j.status::text AS status, j."errorMessage" AS error_message, j.metadata
         FROM "SocialPublishJob" j
         JOIN "SocialPost" p ON p.id=j."postId"
        WHERE p.id=$1 ORDER BY j.id LIMIT 1`,
      [scheduledFirst.json.post.id],
    );
    assert.equal(deniedJob.rows[0]?.status, "FAILED");
    assert.notEqual(deniedJob.rows[0]?.metadata?._kasitek_outcome, "UNKNOWN");
    await assignAccountPlan(fx.accountId, smallPlanKey);
    invalidateBillingSnapshot(fx.growth.orgId);
    const secondDue = new Date(Date.now() + 500);
    const scheduledSecond = await createScheduledPost(
      fx.growth,
      socialChannelId,
      secondDue,
    );
    assert.equal(scheduledSecond.status, 201, scheduledSecond.body);
    await sleepUntil(secondDue.getTime() + 120);
    await runSocialPublishWorker(5);
    assert.equal(
      fixtureState.xPublishCalls.length,
      xBeforeDeniedJob + 1,
      "restored scheduled job must reach provider once",
    );
    const restoredJob = await growthPool.query<{ status: string; external_post_id: string | null }>(
      `SELECT j.status::text AS status, j."externalPostId" AS external_post_id
         FROM "SocialPublishJob" j
         JOIN "SocialPost" p ON p.id=j."postId"
        WHERE p.id=$1 ORDER BY j.id LIMIT 1`,
      [scheduledSecond.json.post.id],
    );
    assert.equal(restoredJob.rows[0]?.status, "PUBLISHED");
    assert.ok(restoredJob.rows[0]?.external_post_id);

    // Spectra: managed grader run paid; empty entitlement removes the Core
    // workspace membership on refresh so no run/provider call is admitted;
    // restoring the plan syncs the workspace and admits a new run.
    const paidRun = await createSpectraRun({
      workspaceId: fx.spectra.workspaceId,
      headers: fx.spectra.headers,
      rubric: true,
    });
    assert.equal(paidRun.status, 201, paidRun.body);
    assert.equal(await runSpectraWorkerOnce("accept-enforce-spectra-paid"), true);
    assert.equal(fixtureState.graderCalls.length, 1);
    await assignAccountPlan(fx.accountId, emptyPlanKey);
    invalidateBillingSnapshot(fx.growth.orgId);
    const sessionAfterEmpty = await fetch(`${spectraUrl}/api/session`, {
      headers: fx.spectra.headers,
    });
    const sessionAfterEmptyText = await sessionAfterEmpty.text();
    assert.equal(sessionAfterEmpty.status, 200, sessionAfterEmptyText);
    assert.equal(
      JSON.stringify(JSON.parse(sessionAfterEmptyText).workspaces).includes(
        fx.spectra.workspaceId,
      ),
      false,
      "empty plan must remove the Spectra workspace entitlement on refresh",
    );
    const deniedRun = await fetch(
      `${spectraUrl}/api/workspaces/${fx.spectra.workspaceId}/runs`,
      {
        method: "POST",
        headers: { ...fx.spectra.headers, "content-type": "application/json" },
        body: JSON.stringify({
          suiteId: paidRun.suite.id,
          targetId: paidRun.target.id,
        }),
      },
    );
    assert.ok(
      [403, 404].includes(deniedRun.status),
      `expected entitlement denial, got ${deniedRun.status} ${await deniedRun.text()}`,
    );
    assert.equal(fixtureState.graderCalls.length, 1);
    await assignAccountPlan(fx.accountId, smallPlanKey);
    invalidateBillingSnapshot(fx.growth.orgId);
    const sessionAfterRestore = await fetch(`${spectraUrl}/api/session`, {
      headers: fx.spectra.headers,
    });
    const sessionAfterRestoreText = await sessionAfterRestore.text();
    assert.equal(sessionAfterRestore.status, 200, sessionAfterRestoreText);
    assert.ok(
      JSON.stringify(JSON.parse(sessionAfterRestoreText).workspaces).includes(
        fx.spectra.workspaceId,
      ),
      "restored plan must restore the Spectra workspace membership",
    );
    const restoredRun = await createSpectraRun({
      workspaceId: fx.spectra.workspaceId,
      headers: fx.spectra.headers,
      rubric: true,
    });
    assert.equal(restoredRun.status, 201, restoredRun.body);
    assert.equal(await runSpectraWorkerOnce("accept-enforce-spectra-restored"), true);
    assert.equal(fixtureState.graderCalls.length, 2);

    // Vessel: partner white-label update is allowed only while the shared plan
    // includes the capability, denied after downgrade, restored after upgrade.
    const vessel = await createAgencyFixture("enforce-vessel", smallPlanKey);
    const patchBranding = (displayName: string) =>
      fetch(
        `${agencyUrl}/api/partner/businesses/${vessel.workspaceId}/branding`,
        {
          method: "PATCH",
          headers: {
            cookie: vessel.cookie,
            origin: PARTNER_ORIGIN,
            "content-type": "application/json",
            host: "alpha.agency.example",
          },
          body: JSON.stringify({ displayName }),
        },
      );
    const brandName = async () =>
      (
        await agencyPool.query<{ display_name: string }>(
          `SELECT display_name FROM workspace_branding WHERE workspace_id=$1`,
          [vessel.workspaceId],
        )
      ).rows[0]?.display_name;
    const paidBranding = await patchBranding("Vessel Paid Brand");
    assert.equal(paidBranding.status, 200, await paidBranding.text());
    assert.equal(await brandName(), "Vessel Paid Brand");
    await assignAccountPlan(vessel.accountId!, "kasitek-free");
    const deniedBranding = await patchBranding("Vessel Denied Brand");
    assert.equal(deniedBranding.status, 403, await deniedBranding.text());
    assert.equal(await brandName(), "Vessel Paid Brand");
    await assignAccountPlan(vessel.accountId!, smallPlanKey);
    const restoredBranding = await patchBranding("Vessel Restored Brand");
    assert.equal(restoredBranding.status, 200, await restoredBranding.text());
    assert.equal(await brandName(), "Vessel Restored Brand");

    // Shared subscription state is the same canonical account across products.
    const [agentsSnap, growthSnap, spectraSnap] = await Promise.all([
      agentsBilling.snapshot(fx.cloud.workspaceId, true),
      growthBilling.snapshot(fx.growth.orgId, true),
      spectraBilling.snapshot(fx.growth.orgId, true),
    ]);
    assert.equal(agentsSnap.accountId, fx.accountId);
    assert.equal(growthSnap.accountId, fx.accountId);
    assert.equal(spectraSnap.accountId, fx.accountId);
    assert.equal(agentsSnap.plan?.key, smallPlanKey);
    assert.equal(growthSnap.plan?.key, smallPlanKey);
    assert.equal(spectraSnap.plan?.key, smallPlanKey);
  },
);

test(
  "7.1 exhaustion: three Nexus searches through normal routes deny the fourth before provider I/O without a hold and recover after plan upgrade",
  { skip, timeout: 60_000 },
  async () => {
    if (!adminDatabaseUrl) return;
    resetProviderCounters();
    const fx = await createCanonicalFixture("exhaust-search");
    for (let index = 0; index < 3; index += 1) {
      const response = await cloudSearch(fx.cloud.token);
      assert.equal(response.status, 200, response.body);
      assert.equal(response.json.costMicroUsd, "5750");
    }
    assert.equal(fixtureState.searchCalls.length, 3);
    const denied = await cloudSearch(fx.cloud.token);
    assert.equal(denied.status, 429, denied.body);
    assert.equal(denied.json.error.code, "SEARCH_QUOTA_EXCEEDED");
    assert.equal(fixtureState.searchCalls.length, 3);
    const pendingCount = await billingPool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM billing.count_reservations
        WHERE meter_key='web_search' AND status='pending'`,
    );
    assert.equal(pendingCount.rows[0]?.count, "0");
    const summary = await creditSummaryFromBilling(agentsBilling, fx.cloud.workspaceId);
    assert.equal(summary.credits.reserved, "0");
    const snap = await agentsBilling.snapshot(fx.cloud.workspaceId, true);
    assert.equal(Number(snap.meters.web_search?.used), 3);
    // The snapshot maps plan limit.web_search_monthly separately from the
    // web_search meter display alias; enforcement uses the declared limit.
    assert.equal(Number(snap.limits["limit.web_search_monthly"]), 3);

    const upgraded = await billingAdmin(
      "POST",
      `/admin/accounts/${fx.accountId}/subscriptions/assign`,
      { planKey: largePlanKey, reason: "7.1 search limit upgrade recovery" },
    );
    assert.equal(upgraded.status, 200, JSON.stringify(upgraded.json));
    const refresh = await fetch(
      `${cloudUrl}/api/v1/workspaces/${fx.cloud.workspaceId}/entitlements`,
      { headers: fx.cloud.headers },
    );
    const refreshText = await refresh.text();
    assert.equal(refresh.status, 200, refreshText);
    assert.equal(JSON.parse(refreshText).entitlements.planKey, largePlanKey);
    const restored = await cloudSearch(fx.cloud.token);
    assert.equal(restored.status, 200, restored.body);
    assert.equal(fixtureState.searchCalls.length, 4);
    const after = await agentsBilling.snapshot(fx.cloud.workspaceId, true);
    assert.equal(Number(after.limits["limit.web_search_monthly"]), 50);
    assert.equal(Number(after.meters.web_search?.used), 4);
  },
);

test(
  "7.1 exhaustion: two Growth organization seats allow one invitation, reject the next before mail, release on revoke and recover",
  { skip, timeout: 60_000 },
  async () => {
    if (!adminDatabaseUrl) return;
    resetProviderCounters();
    const user = await createGrowthUserOnly("exhaust-seats");
    const headers = {
      cookie: `kasitek_session=${user.sessionToken}`,
      origin: FRONTEND_ORIGIN,
      "content-type": "application/json",
    };
    const created = await fetch(`${growthUrl}/api/orgs`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: "Seat Boundary Org",
        slug: `seat-boundary-${randomUUID().slice(0, 8)}`,
      }),
    });
    const createdText = await created.text();
    assert.equal(created.status, 201, createdText);
    const orgId = JSON.parse(createdText).org.id as string;
    const ensured = await growthBilling.ensureAccount({
      tenantId: orgId,
      name: "Seat Boundary Org",
      billingEmail: user.email,
      ownerIssuer: ISSUER,
      ownerSubject: user.email,
      payerOrganizationId: orgId,
    });
    const assigned = await billingAdmin(
      "POST",
      `/admin/accounts/${ensured.accountId}/subscriptions/assign`,
      { planKey: smallPlanKey, reason: "7.1 seat boundary fixture" },
    );
    assert.equal(assigned.status, 200, JSON.stringify(assigned.json));
    invalidateBillingSnapshot(orgId);
    const orgHeaders = { ...headers, "x-kasitek-org-id": orgId };
    const invite = (email: string) =>
      fetch(`${growthUrl}/api/orgs/${orgId}/invitations`, {
        method: "POST",
        headers: orgHeaders,
        body: JSON.stringify({ email, role: "MEMBER" }),
      });
    const mailBefore = fixtureState.mailCalls.length;
    const first = await invite("seat-first@kasitek.test");
    const firstText = await first.text();
    assert.equal(first.status, 201, firstText);
    const firstInvitationId = JSON.parse(firstText).invitation.id as string;
    assert.equal(fixtureState.mailCalls.length, mailBefore + 1);
    const second = await invite("seat-second@kasitek.test");
    const secondText = await second.text();
    assert.equal(second.status, 403, secondText);
    assert.match(secondText, /seats limit/i);
    assert.equal(
      fixtureState.mailCalls.length,
      mailBefore + 1,
      "seat-denied invitation must not send mail",
    );
    const rows = await growthPool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM "OrganizationInvitation"
        WHERE "orgId"=$1 AND "revokedAt" IS NULL`,
      [orgId],
    );
    assert.equal(rows.rows[0]?.count, "1");
    const revoked = await fetch(
      `${growthUrl}/api/orgs/${orgId}/invitations/${firstInvitationId}`,
      {
        method: "DELETE",
        headers: {
          cookie: orgHeaders.cookie,
          origin: orgHeaders.origin,
          "x-kasitek-org-id": orgId,
        },
      },
    );
    assert.equal(revoked.status, 200, await revoked.text());
    const third = await invite("seat-third@kasitek.test");
    const thirdText = await third.text();
    assert.equal(third.status, 201, thirdText);
    assert.equal(fixtureState.mailCalls.length, mailBefore + 2);
    const activeRows = await growthPool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM "OrganizationInvitation"
        WHERE "orgId"=$1 AND "revokedAt" IS NULL`,
      [orgId],
    );
    assert.equal(activeRows.rows[0]?.count, "1");
  },
);

test(
  "7.1 exhaustion: three Ripple social publishes through normal posts and worker allow three, reject the fourth before provider I/O and recover after upgrade",
  { skip, timeout: 60_000 },
  async () => {
    if (!adminDatabaseUrl) return;
    resetProviderCounters();
    const fx = await createCanonicalFixture("exhaust-posts");
    const channelId = await createSocialChannelFixture(fx.growth);
    const due = new Date(Date.now() + 1000);
    const postIds: string[] = [];
    for (let index = 0; index < 4; index += 1) {
      const created = await createScheduledPost(fx.growth, channelId, due);
      assert.equal(created.status, 201, created.body);
      postIds.push(created.json.post.id);
    }
    await sleepUntil(due.getTime() + 120);
    await runSocialPublishWorker(10);
    assert.equal(fixtureState.xPublishCalls.length, 3);
    const jobs = await growthPool.query<{
      post_id: string;
      status: string;
      error_message: string | null;
      metadata: Record<string, unknown> | null;
    }>(
      `SELECT j."postId" AS post_id, j.status::text AS status,
              j."errorMessage" AS error_message, j.metadata
         FROM "SocialPublishJob" j
        WHERE j."postId"=ANY($1::text[])
        ORDER BY j."createdAt"`,
      [postIds],
    );
    assert.equal(jobs.rows.filter((row) => row.status === "PUBLISHED").length, 3);
    const rejected = jobs.rows.filter((row) => row.status === "FAILED");
    assert.equal(rejected.length, 1);
    assert.match(rejected[0]!.error_message ?? "", /social_publishes|limit/i);
    assert.notEqual(rejected[0]!.metadata?._kasitek_outcome, "UNKNOWN");
    const snap = await growthBilling.snapshot(fx.growth.orgId, true);
    assert.equal(Number(snap.meters.social_publishes?.used), 3);
    assert.equal(Number(snap.meters.social_publishes?.limit), 3);
    const credits = await creditSummaryFromBilling(growthBilling, fx.growth.orgId);
    assert.equal(credits.credits.reserved, "0");

    const upgraded = await billingAdmin(
      "POST",
      `/admin/accounts/${fx.accountId}/subscriptions/assign`,
      { planKey: largePlanKey, reason: "7.1 social count upgrade recovery" },
    );
    assert.equal(upgraded.status, 200, JSON.stringify(upgraded.json));
    invalidateBillingSnapshot(fx.growth.orgId);
    const dueAfterUpgrade = new Date(Date.now() + 500);
    const fifth = await createScheduledPost(fx.growth, channelId, dueAfterUpgrade);
    assert.equal(fifth.status, 201, fifth.body);
    await sleepUntil(dueAfterUpgrade.getTime() + 120);
    await runSocialPublishWorker(10);
    assert.equal(fixtureState.xPublishCalls.length, 4);
    const fifthJob = await growthPool.query<{ status: string }>(
      `SELECT status::text AS status FROM "SocialPublishJob" WHERE "postId"=$1 LIMIT 1`,
      [fifth.json.post.id],
    );
    assert.equal(fifthJob.rows[0]?.status, "PUBLISHED");
    const after = await growthBilling.snapshot(fx.growth.orgId, true);
    assert.equal(Number(after.meters.social_publishes?.limit), 50);
    assert.equal(Number(after.meters.social_publishes?.used), 4);
  },
);

test(
  "7.1 exhaustion: Spectra case and daily evaluation run limits reject before a run is created and recover after plan upgrade",
  { skip, timeout: 60_000 },
  async () => {
    if (!adminDatabaseUrl) return;
    resetProviderCounters();
    const fx = await createCanonicalFixture("exhaust-evals");
    const base = `${spectraUrl}/api/workspaces/${fx.spectra.workspaceId}`;
    const postJson = (path: string, body: unknown) =>
      fetch(`${base}${path}`, {
        method: "POST",
        headers: { ...fx.spectra.headers, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const targetResponse = await postJson("/targets", {
      name: "Acceptance eval target",
      kind: "fixture",
      config: { variant: "good" },
    });
    const targetText = await targetResponse.text();
    assert.equal(targetResponse.status, 201, targetText);
    const targetId = JSON.parse(targetText).target.id as string;
    const threeCaseSuite = await postJson("/suites", {
      name: "Three case suite",
      cases: [0, 1, 2].map((index) => ({
        id: `case-${index}`,
        title: `Case ${index}`,
        input: "hello",
        expected: "hello",
        grader: { type: "equals" },
      })),
    });
    const threeCaseText = await threeCaseSuite.text();
    assert.equal(threeCaseSuite.status, 201, threeCaseText);
    const tooLargeRun = await postJson("/runs", {
      suiteId: JSON.parse(threeCaseText).suite.id,
      targetId,
    });
    const tooLargeText = await tooLargeRun.text();
    assert.equal(tooLargeRun.status, 429, tooLargeText);
    assert.match(tooLargeText, /2-case limit per run/i);
    const twoCaseSuite = await postJson("/suites", {
      name: "Two case suite",
      cases: [0, 1].map((index) => ({
        id: `case-${index}`,
        title: `Case ${index}`,
        input: "hello",
        expected: "hello",
        grader: { type: "equals" },
      })),
    });
    const twoCaseText = await twoCaseSuite.text();
    assert.equal(twoCaseSuite.status, 201, twoCaseText);
    const twoCaseSuiteId = JSON.parse(twoCaseText).suite.id as string;
    for (let index = 0; index < 3; index += 1) {
      const createdRun = await postJson("/runs", {
        suiteId: twoCaseSuiteId,
        targetId,
        idempotencyKey: `accept-eval-run-${index}-${randomUUID()}`,
      });
      assert.equal(createdRun.status, 201, await createdRun.text());
    }
    const fourthRun = await postJson("/runs", {
      suiteId: twoCaseSuiteId,
      targetId,
      idempotencyKey: `accept-eval-run-4-${randomUUID()}`,
    });
    const fourthText = await fourthRun.text();
    assert.equal(fourthRun.status, 429, fourthText);
    assert.match(fourthText, /daily run limit/i);
    const runCount = await spectraPool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM spectra.runs WHERE workspace_id=$1`,
      [fx.spectra.workspaceId],
    );
    assert.equal(runCount.rows[0]?.count, "3");
    assert.equal(fixtureState.graderCalls.length, 0);

    const upgraded = await billingAdmin(
      "POST",
      `/admin/accounts/${fx.accountId}/subscriptions/assign`,
      { planKey: largePlanKey, reason: "7.1 evaluation run limit upgrade recovery" },
    );
    assert.equal(upgraded.status, 200, JSON.stringify(upgraded.json));
    invalidateBillingSnapshot(fx.growth.orgId);
    const synced = await fetch(`${spectraUrl}/api/session`, {
      headers: fx.spectra.headers,
    });
    const syncedText = await synced.text();
    assert.equal(synced.status, 200, syncedText);
    const workspace = await fetch(base, { headers: fx.spectra.headers });
    const workspaceText = await workspace.text();
    assert.equal(workspace.status, 200, workspaceText);
    assert.equal(
      JSON.parse(workspaceText).workspace.limits.maxRunsPerDay,
      50,
    );
    const fifthRun = await postJson("/runs", {
      suiteId: twoCaseSuiteId,
      targetId,
      idempotencyKey: `accept-eval-run-5-${randomUUID()}`,
    });
    assert.equal(fifthRun.status, 201, await fifthRun.text());
    const afterCount = await spectraPool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM spectra.runs WHERE workspace_id=$1`,
      [fx.spectra.workspaceId],
    );
    assert.equal(afterCount.rows[0]?.count, "4");
  },
);

test(
  "7.1 exhaustion: Vessel allows two client workspaces, rejects the third before insert and recovers after upgrade",
  { skip, timeout: 60_000 },
  async () => {
    if (!adminDatabaseUrl) return;
    resetProviderCounters();
    const vessel = await createAgencyFixture("exhaust-clients", smallPlanKey);
    const createBusiness = (name: string, key: string) =>
      fetch(`${agencyUrl}/api/partner/businesses`, {
        method: "POST",
        headers: {
          cookie: vessel.cookie,
          origin: PARTNER_ORIGIN,
          "content-type": "application/json",
          host: "alpha.agency.example",
          "idempotency-key": key,
        },
        body: JSON.stringify({ name }),
      });
    const second = await createBusiness(
      "Second Client Workspace",
      `accept-second-client-${randomUUID()}`,
    );
    const secondText = await second.text();
    assert.equal(second.status, 201, secondText);
    const third = await createBusiness(
      "Third Client Workspace",
      `accept-third-client-${randomUUID()}`,
    );
    const thirdText = await third.text();
    assert.equal(third.status, 403, thirdText);
    assert.match(thirdText, /allows up to 2 client workspaces/i);
    const count = await agencyPool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM agency_partner_memberships WHERE partner_id=$1`,
      [vessel.partnerId],
    );
    assert.equal(count.rows[0]?.count, "2");
    const absent = await agencyPool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM workspaces WHERE display_name=$1`,
      ["Third Client Workspace"],
    );
    assert.equal(absent.rows[0]?.count, "0");

    const upgraded = await billingAdmin(
      "POST",
      `/admin/accounts/${vessel.accountId}/subscriptions/assign`,
      { planKey: largePlanKey, reason: "7.1 client workspace limit upgrade recovery" },
    );
    assert.equal(upgraded.status, 200, JSON.stringify(upgraded.json));
    const retried = await createBusiness(
      "Third Client Workspace",
      `accept-third-retry-${randomUUID()}`,
    );
    const retriedText = await retried.text();
    assert.equal(retried.status, 201, retriedText);
    const afterCount = await agencyPool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM agency_partner_memberships WHERE partner_id=$1`,
      [vessel.partnerId],
    );
    assert.equal(afterCount.rows[0]?.count, "3");
  },
);

const AGENT_ADMIN_KEY = "agent-acceptance-admin-key";

test(
  "7.1 exhaustion: two Nexus agents through the real paired Agent Server allow two, reject the third before provider work and recover after plan upgrade",
  { skip, timeout: 120_000 },
  async () => {
    if (!adminDatabaseUrl) return;
    resetProviderCounters();
    const fx = await createCanonicalFixture("exhaust-agents");
    const suffix = randomUUID().slice(0, 8);
    const agentDbName = `accept_agents_${suffix}`;
    await adminClient.query(`CREATE DATABASE "${agentDbName}"`);
    const agentPort = await freePort();
    const agentUrl = `http://127.0.0.1:${agentPort}`;
    const logs: string[] = [];
    let child: ChildProcess | null = null;
    try {
      child = spawn(
        process.execPath,
        ["--import", "tsx", "apps/api/src/api-main.ts"],
        {
          cwd: new URL("../../../../agents/", import.meta.url).pathname,
          env: {
            ...process.env,
            NODE_ENV: "test",
            CI: "true",
            KASITEK_TELEMETRY: "0",
            PORT: String(agentPort),
            DATABASE_URL: databaseUrlFor(adminDatabaseUrl, agentDbName),
            SERVER_API_KEY: AGENT_ADMIN_KEY,
            SERVER_TENANT_ID: "tenant-accept-agents",
            SERVER_PRINCIPAL_ID: "principal-admin",
            SERVER_PRINCIPAL_ROLE: "admin",
            EXECUTION_MODE: "inline",
            MODEL_MODE: "provider",
            OPENAI_API_KEY: "fixture-key",
            OPENAI_BASE_URL: `${fixtureUrl}/openrouter/v1`,
            OPENAI_MODEL: "fixture-model",
            PROVIDER_ALLOW_LOCAL_ENDPOINTS: "true",
            WORKER_ID: "accept-agents-worker",
            WORKER_INLINE: "false",
            KNOWLEDGE_WORKER_INLINE: "false",
            REGISTRATION_MODE: "invite",
            PUBLIC_BASE_URL: agentUrl,
            SECRETS_KEY: "accept-agent-secrets-key-0123456789abcdef",
            KASITEK_ENTITLEMENTS_URL: cloudUrl,
            KASITEK_INFERENCE_URL: `${cloudUrl}/v1/inference`,
            RATE_LIMIT_PER_MINUTE: "100000",
          },
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
      child.stdout?.on("data", (chunk) => logs.push(String(chunk)));
      child.stderr?.on("data", (chunk) => logs.push(String(chunk)));
      await waitForHttp(`${agentUrl}/health`, child, logs, 30_000);

      const pairingRequest = await fetch(`${agentUrl}/v1/pairing/requests`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${AGENT_ADMIN_KEY}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          cloudIssuer: cloudUrl,
          cloudWorkspaceId: fx.cloud.workspaceId,
          serverUrl: agentUrl,
          product: "nexus",
          permissions: [
            "agents:read",
            "runs:read",
            "sessions:write",
            "providers:manage",
          ],
        }),
      });
      const pairingText = await pairingRequest.text();
      assert.equal(pairingRequest.status, 201, pairingText);
      const code = JSON.parse(pairingText).code as string;
      const inspectResponse = await fetch(`${agentUrl}/v1/pairing/inspect`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const inspectText = await inspectResponse.text();
      assert.equal(inspectResponse.status, 200, inspectText);
      const serverInfo = JSON.parse(inspectText).serverInfo as string;

      const browser = createDpopKey();
      const startPath = `/api/v1/workspaces/${fx.cloud.workspaceId}/hosts/pairing/start`;
      const start = await fetch(`${cloudUrl}${startPath}`, {
        method: "POST",
        headers: {
          ...fx.cloud.headers,
          "content-type": "application/json",
          "x-cloud-device-id": "device-1",
          dpop: dpopProof(browser, {
            method: "POST",
            url: `${cloudUrl}${startPath}`,
          }),
        },
        body: JSON.stringify({
          name: "Acceptance Nexus Agents",
          endpointUrl: agentUrl,
          routingMode: "direct",
          code,
          deviceId: "device-1",
          serverInfo,
        }),
      });
      const startText = await start.text();
      assert.equal(start.status, 200, startText);
      const started = JSON.parse(startText) as {
        pendingId: string;
        grantToken: string;
      };
      const completePath = "/v1/pairing/complete";
      const complete = await fetch(`${agentUrl}${completePath}`, {
        method: "POST",
        headers: {
          authorization: `DPoP ${started.grantToken}`,
          dpop: dpopProof(browser, {
            method: "POST",
            url: `${agentUrl}${completePath}`,
            token: started.grantToken,
          }),
          "content-type": "application/json",
        },
        body: JSON.stringify({ code }),
      });
      const completeText = await complete.text();
      assert.equal(complete.status, 200, completeText);
      const receipt = JSON.parse(completeText).receipt as string;
      const finalize = await fetch(
        `${cloudUrl}/api/v1/workspaces/${fx.cloud.workspaceId}/hosts/pairing/finalize`,
        {
          method: "POST",
          headers: {
            ...fx.cloud.headers,
            "content-type": "application/json",
          },
          body: JSON.stringify({ pendingId: started.pendingId, receipt }),
        },
      );
      const finalizeText = await finalize.text();
      assert.equal(finalize.status, 200, finalizeText);

      const agentApi = async (
        method: "GET" | "POST",
        path: string,
        payload?: unknown,
      ) => {
        const response = await fetch(`${agentUrl}${path}`, {
          method,
          headers: {
            authorization: `Bearer ${AGENT_ADMIN_KEY}`,
            ...(payload === undefined
              ? {}
              : { "content-type": "application/json" }),
          },
          ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
        });
        const text = await response.text();
        return {
          status: response.status,
          body: text,
          json: text ? JSON.parse(text) : null,
        };
      };
      const agentBody = (name: string) => ({
        name,
        config: {
          instructions: "Reply briefly.",
          model: { model: "fixture-model" },
        },
      });
      const first = await agentApi("POST", "/v1/agents", agentBody("Accept agent one"));
      assert.equal(first.status, 200, first.body);
      const second = await agentApi("POST", "/v1/agents", agentBody("Accept agent two"));
      assert.equal(second.status, 200, second.body);
      const third = await agentApi("POST", "/v1/agents", agentBody("Accept agent three"));
      assert.equal(third.status, 403, third.body);
      assert.equal(third.json.error.code, "BILLING_LIMIT_REACHED");
      const listed = await agentApi("GET", "/v1/agents");
      assert.equal(listed.status, 200, listed.body);
      assert.equal(listed.json.agents.length, 2);
      assert.equal(fixtureState.chatCalls.length, 0);

      const upgraded = await billingAdmin(
        "POST",
        `/admin/accounts/${fx.accountId}/subscriptions/assign`,
        { planKey: largePlanKey, reason: "7.1 agent count upgrade recovery" },
      );
      assert.equal(upgraded.status, 200, JSON.stringify(upgraded.json));
      const refresh = await fetch(
        `${cloudUrl}/api/v1/workspaces/${fx.cloud.workspaceId}/entitlements`,
        { headers: fx.cloud.headers },
      );
      assert.equal(refresh.status, 200, await refresh.text());
      const thirdRetry = await agentApi(
        "POST",
        "/v1/agents",
        agentBody("Accept agent three"),
      );
      assert.equal(thirdRetry.status, 200, thirdRetry.body);
      const listedAfter = await agentApi("GET", "/v1/agents");
      assert.equal(listedAfter.status, 200, listedAfter.body);
      assert.equal(listedAfter.json.agents.length, 3);
    } finally {
      if (child) await stopChild(child).catch(() => undefined);
      await adminClient
        .query(`DROP DATABASE IF EXISTS "${agentDbName}" WITH (FORCE)`)
        .catch(() => undefined);
    }
  },
);
