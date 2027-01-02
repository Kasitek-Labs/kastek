import { timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { BillingProduct } from "@kasitek-labs/contracts";
import { BillingRequestError } from "@kasitek-labs/server-support/billing-client";
import type { TenantContext } from "../context.js";
import { TenantError, bad, forbidden, unauthorized } from "../error.js";
import {
  agencyBillingClient,
  agencyPartnerPayerOrganizationId,
} from "../capabilities/billing.js";

interface ConsolePartner {
  id: string;
  issuer: string;
  subject: string;
  email: string;
  display_name: string | null;
}

interface ConsoleIdentity {
  issuer: string;
  subject: string;
}

function bearerToken(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (typeof header !== "string") return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() || null;
}

function tokenMatches(provided: string | null, expected: string): boolean {
  if (!provided) return false;
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

function requireServiceToken(request: FastifyRequest, context: TenantContext): void {
  const expected = context.config.core_agency_service_token;
  if (!expected) {
    throw new TenantError(503, "Agency console billing service is not configured");
  }
  if (!tokenMatches(bearerToken(request), expected)) throw unauthorized();
}

function consoleIdentity(request: FastifyRequest): ConsoleIdentity {
  const raw = request.headers["x-kasitek-console-identity"];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== "string" || !value.trim()) throw unauthorized();
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(value.trim(), "base64url").toString("utf8"));
  } catch {
    throw unauthorized();
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw unauthorized();
  const record = parsed as Record<string, unknown>;
  const issuer = typeof record.issuer === "string" ? record.issuer.trim() : "";
  const subject = typeof record.subject === "string" ? record.subject.trim() : "";
  if (!issuer || !subject || issuer.length > 255 || subject.length > 255) {
    throw unauthorized();
  }
  return { issuer, subject };
}

async function findConsolePartner(
  context: TenantContext,
  identity: ConsoleIdentity,
): Promise<ConsolePartner | null> {
  const row = (
    await context.pool.query<ConsolePartner>(
      `SELECT id, issuer, subject, email, display_name
         FROM agency_partners
        WHERE issuer=$1 AND subject=$2
          AND status='active' AND email_verified=TRUE
        LIMIT 1`,
      [identity.issuer, identity.subject],
    )
  ).rows[0];
  return row ?? null;
}

async function requireConsolePartner(
  request: FastifyRequest,
  context: TenantContext,
): Promise<ConsolePartner> {
  requireServiceToken(request, context);
  const identity = consoleIdentity(request);
  const partner = await findConsolePartner(context, identity);
  if (!partner) throw forbidden();
  const rawContext = request.headers["x-kasitek-console-context"];
  const payerContext = Array.isArray(rawContext) ? rawContext[0] : rawContext;
  if (!payerContext || payerContext.trim() !== agencyPartnerPayerOrganizationId(partner.id)) {
    throw forbidden();
  }
  return partner;
}

function bodyRecord(request: FastifyRequest): Record<string, unknown> {
  const value = request.body;
  if (value === undefined || value === null) return {};
  if (typeof value !== "object" || Array.isArray(value)) throw bad("JSON body must be an object");
  return value as Record<string, unknown>;
}

function requireString(value: unknown, name: string, max = 240): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    throw bad(`${name} is required`);
  }
  return value.trim();
}

function numberValue(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

async function billingCall<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof TenantError) throw error;
    if (error instanceof BillingRequestError) {
      throw new TenantError(
        error.status >= 500 ? 503 : error.status,
        error.message || "Billing request failed",
      );
    }
    throw new TenantError(
      503,
      error instanceof Error && error.message
        ? error.message
        : "Billing service is unavailable",
    );
  }
}

function consolePartnerClient(context: TenantContext) {
  const client = agencyBillingClient(context);
  if (!client) throw new TenantError(503, "Customer billing is not configured");
  return client;
}

async function ensureConsolePartnerAccount(
  context: TenantContext,
  partner: ConsolePartner,
) {
  const client = consolePartnerClient(context);
  const email = partner.email.trim();
  if (!email) {
    throw new TenantError(409, "The Agency partner needs an email before billing can start");
  }
  const payerOrganizationId = agencyPartnerPayerOrganizationId(partner.id);
  await billingCall(() =>
    client.ensureAccount({
      tenantId: payerOrganizationId,
      name: partner.display_name?.trim() || email,
      billingEmail: email,
      ownerIssuer: partner.issuer,
      ownerSubject: partner.subject,
      payerOrganizationId,
    }),
  );
  return { client, payerOrganizationId, email };
}

function returnUrl(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || value.length > 2048) {
    throw bad("Return URL is invalid");
  }
  let parsed: URL;
  try {
    parsed = new URL(value.trim());
  } catch {
    throw bad("Return URL is invalid");
  }
  if (
    !["http:", "https:"].includes(parsed.protocol) ||
    !parsed.hostname ||
    parsed.username ||
    parsed.password
  ) {
    throw bad("Return URL is invalid");
  }
  return parsed.toString();
}

function parseTargetProduct(value: unknown): BillingProduct {
  if (typeof value !== "string") throw bad("targetProduct is required");
  const product = value.trim();
  if (!["growth", "agents", "spectra", "agency"].includes(product)) {
    throw bad("targetProduct is invalid");
  }
  return product as BillingProduct;
}

function publicPlan(plan: {
  key: string;
  product: BillingProduct;
  name: string;
  description: string | null;
  currency: string;
  amountMinor: string;
  taxRateBps: number;
  taxInclusive: boolean;
  grossAmountMinor: string;
  creditsPerPeriod: string | null;
  checkoutReady: boolean;
  entitlements: Array<{
    key: string;
    product?: BillingProduct;
    name: string;
    description: string | null;
    kind: "feature" | "limit" | "meter";
    value: unknown;
    unit: string | null;
    displayGroup: string | null;
    displayOrder: number;
    implementationStatus: "implemented" | "product_pending" | "display_only";
    visibleToCustomer: boolean;
  }>;
}) {
  return {
    key: plan.key,
    productKey: plan.product,
    name: plan.name,
    description: plan.description ?? null,
    interval: "MONTHLY" as const,
    currency: plan.currency,
    amountMinor: numberValue(plan.amountMinor),
    taxRateBps: plan.taxRateBps,
    taxInclusive: plan.taxInclusive,
    grossAmountMinor: numberValue(plan.grossAmountMinor),
    creditsPerPeriod:
      plan.creditsPerPeriod == null ? null : numberValue(plan.creditsPerPeriod),
    checkoutReady: plan.checkoutReady,
    highlights: plan.entitlements
      .filter(
        (item) =>
          item.visibleToCustomer &&
          item.kind === "feature" &&
          item.value === true,
      )
      .slice(0, 6)
      .map((item) => item.name),
    entitlements: plan.entitlements
      .filter((item) => item.visibleToCustomer)
      .map((item) => ({
        key: item.key,
        product: item.product ?? plan.product,
        name: item.name,
        description: item.description,
        kind: item.kind === "meter" ? "limit" : item.kind,
        value: item.value,
        unit: item.unit,
        displayGroup: item.displayGroup,
        displayOrder: item.displayOrder,
        available: item.implementationStatus === "implemented",
      })),
  };
}

const PRODUCT_DEFINITIONS: Record<string, { name: string; description: string }> = {
  kasitek: {
    name: "KasiTek",
    description: "Unified subscription across Ripple, Nexus, Vessel, and Spectra.",
  },
  growth: {
    name: "Ripple",
    description: "Customer conversations, campaigns, content, bookings, and workspace agents.",
  },
  agents: {
    name: "Nexus",
    description: "Autonomous customer-service agents and channels.",
  },
  agency: {
    name: "Vessel",
    description: "Client workspaces, agent portals, and reporting.",
  },
  spectra: {
    name: "Spectra",
    description: "Evaluations, suites, and regression runs.",
  },
};

function invoicePlanName(invoice: { lines?: Array<{ description?: string }> }): string {
  return invoice.lines?.[0]?.description ?? "KasiTek";
}

async function consoleAccountCurrency(
  context: TenantContext,
  partner: ConsolePartner,
): Promise<string | null> {
  const { client, payerOrganizationId } = await ensureConsolePartnerAccount(context, partner);
  const account = await billingCall(() => client.account(payerOrganizationId));
  const raw = account.account;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const currency = (raw as Record<string, unknown>).currency;
  return typeof currency === "string" ? currency : null;
}

async function consoleSummary(context: TenantContext, partner: ConsolePartner) {
  const { client, payerOrganizationId } = await ensureConsolePartnerAccount(context, partner);
  const [snapshot, invoices, account] = await billingCall(() =>
    Promise.all([
      client.snapshot(payerOrganizationId),
      client.invoices(payerOrganizationId),
      client.account(payerOrganizationId),
    ]),
  );
  const accountSubscriptions = Array.isArray(account.subscriptions)
    ? (account.subscriptions as Array<Record<string, unknown>>).filter((item) =>
        ["trialing", "active", "past_due", "grace"].includes(
          String(item.status ?? ""),
        ),
      )
    : [];
  const products = accountSubscriptions.length
    ? accountSubscriptions.map((item) => {
        const key = String(item.product ?? "kasitek");
        const definition = PRODUCT_DEFINITIONS[key] ?? { name: key, description: null };
        const isPrimary = key === "kasitek" || key === "growth" || key === "agency";
        return {
          key,
          name: definition.name,
          description: definition.description,
          hasAccess: isPrimary
            ? snapshot.access !== "none"
            : ["trialing", "active", "past_due", "grace"].includes(String(item.status ?? "")),
          state:
            isPrimary && snapshot.access === "none" ? "upgrade_required" : "enabled",
          planKey: item.planKey ? String(item.planKey) : null,
          planName: String(item.planName ?? ""),
          subscriptionStatus: item.status ? String(item.status) : null,
          subscriptionId: String(item.id),
          provider: item.provider ? String(item.provider) : null,
          currentPeriodStart: item.currentPeriodStart ?? null,
          currentPeriodEnd: item.currentPeriodEnd ?? null,
          trialEndsAt: item.trialEndsAt ?? null,
          cancelAtPeriodEnd: item.cancelAtPeriodEnd === true,
          scheduledPlanKey: item.scheduledPlanKey ? String(item.scheduledPlanKey) : null,
          scheduledPlanName: item.scheduledPlanName ? String(item.scheduledPlanName) : null,
          usage: {},
          limits: {},
        };
      })
    : [
        {
          key: "kasitek",
          name: PRODUCT_DEFINITIONS.kasitek!.name,
          description: PRODUCT_DEFINITIONS.kasitek!.description,
          hasAccess: snapshot.access !== "none",
          state: snapshot.access === "none" ? "upgrade_required" : "enabled",
          planKey: snapshot.plan?.key ?? null,
          planName: snapshot.plan?.name ?? null,
          subscriptionStatus: snapshot.subscription?.status ?? null,
          subscriptionId: snapshot.subscription?.id ?? null,
          provider: snapshot.subscription?.provider ?? null,
          currentPeriodStart: snapshot.subscription?.currentPeriodStart ?? null,
          currentPeriodEnd: snapshot.subscription?.currentPeriodEnd ?? null,
          trialEndsAt: snapshot.subscription?.trialEndsAt ?? null,
          cancelAtPeriodEnd: snapshot.subscription?.cancelAtPeriodEnd ?? false,
          scheduledPlanKey: snapshot.subscription?.scheduledPlanKey ?? null,
          scheduledPlanName: snapshot.subscription?.scheduledPlanName ?? null,
          usage: {},
          limits: {},
        },
      ];
  const invoiceItems = invoices.map((invoice) => {
    const product = invoice.lines[0]?.product ?? "kasitek";
    return {
      id: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      productName: PRODUCT_DEFINITIONS[product]?.name ?? product,
      planName: invoicePlanName(invoice),
      status: invoice.status,
      currency: invoice.currency,
      amountMinor: numberValue(invoice.totalMinor),
      taxMinor: numberValue(invoice.taxMinor),
      taxRateBps: invoice.taxRateBps,
      taxInclusive: invoice.taxInclusive,
      issuedAt: invoice.issuedAt,
      paidAt: invoice.paidAt,
      description: invoicePlanName(invoice),
    };
  });
  const meters = Object.entries(snapshot.meters ?? {}).map(([key, value]) => ({
    key,
    product: "agency",
    name: key,
    used: numberValue(value.used),
    limit: value.limit == null ? null : numberValue(value.limit),
  }));
  return {
    orgId: payerOrganizationId,
    accountId: snapshot.accountId,
    features: [],
    effectiveFeatures: snapshot.effectiveFeatures ?? {},
    meters,
    meterErrors: [],
    products,
    manualGrants: [],
    payments: invoiceItems
      .filter((invoice) => invoice.status === "paid")
      .map((invoice) => ({
        reference: invoice.invoiceNumber,
        productName: invoice.productName,
        planName: invoice.planName,
        status: invoice.status,
        currency: invoice.currency,
        amountMinor: invoice.amountMinor,
        completedAt: invoice.paidAt,
        createdAt: invoice.issuedAt,
      })),
    invoices: invoiceItems,
  };
}

async function usageResponse(
  context: TenantContext,
  partner: ConsolePartner,
  request: FastifyRequest,
) {
  const query = request.query as { range?: string };
  const range = query.range ?? "30d";
  const days = range === "7d" ? 7 : range === "30d" ? 30 : range === "90d" ? 90 : null;
  if (days == null) throw bad("Usage range must be 7d, 30d, or 90d");
  const { client, payerOrganizationId } = await ensureConsolePartnerAccount(context, partner);
  const now = new Date();
  const start = new Date(now.getTime() - days * 86_400_000);
  const [snapshot, usage] = await billingCall(() =>
    Promise.all([
      client.snapshot(payerOrganizationId),
      client.usageSummary(payerOrganizationId, { from: start, to: now }),
    ]),
  );
  const creditSummary = (usage.credits ?? {}) as Record<string, unknown>;
  return {
    rangeStart: String(usage.from ?? start.toISOString()),
    rangeEnd: String(usage.to ?? now.toISOString()),
    timezone: "UTC",
    granularity: "day",
    daily: Array.isArray(usage.daily) ? usage.daily : [],
    previousDaily: Array.isArray(usage.previousDaily) ? usage.previousDaily : [],
    credits: {
      used: numberValue(usage.creditsUsed),
      balance: numberValue(creditSummary.balance ?? snapshot.credits.balance),
      reserved: numberValue(creditSummary.reserved ?? snapshot.credits.reserved),
      available: numberValue(creditSummary.available ?? snapshot.credits.available),
    },
    operations: numberValue(usage.operations),
    breakdown: Array.isArray(usage.breakdown) ? usage.breakdown : [],
    models: Array.isArray(usage.models) ? usage.models : [],
    meters: Object.entries(snapshot.meters ?? {}).map(([key, value]) => ({
      key,
      name: key,
      used: numberValue(value.used),
      limit: value.limit == null ? null : numberValue(value.limit),
    })),
    recent: Array.isArray(usage.recent)
      ? (usage.recent as Array<Record<string, unknown>>).slice(0, 20)
      : [],
  };
}

export function registerConsoleBillingRoutes(
  app: FastifyInstance,
  context: TenantContext,
): void {
  app.get("/internal/console/partner-contexts", async (request) => {
    requireServiceToken(request, context);
    const identity = consoleIdentity(request);
    const partner = await findConsolePartner(context, identity);
    if (!partner) return { contexts: [] };
    return {
      contexts: [
        {
          id: agencyPartnerPayerOrganizationId(partner.id),
          name: partner.display_name?.trim() || partner.email,
          email: partner.email,
          role: "OWNER",
          product: "agency",
          kind: "agency_partner",
        },
      ],
    };
  });

  app.get("/internal/console/api/billing/console-summary", async (request) => {
    const partner = await requireConsolePartner(request, context);
    return consoleSummary(context, partner);
  });

  app.get("/internal/console/api/billing/summary", async (request) => {
    const partner = await requireConsolePartner(request, context);
    return consoleSummary(context, partner);
  });

  app.get("/internal/console/api/billing/usage", async (request) => {
    const partner = await requireConsolePartner(request, context);
    return usageResponse(context, partner, request);
  });

  app.get("/internal/console/api/billing/plans", async (request) => {
    const partner = await requireConsolePartner(request, context);
    const { client } = await ensureConsolePartnerAccount(context, partner);
    const currency = await consoleAccountCurrency(context, partner).catch(() => null);
    const plans = await billingCall(() => client.plans(currency ?? undefined));
    return { plans: plans.map(publicPlan) };
  });

  app.get<{ Params: { planKey: string } }>(
    "/internal/console/api/billing/plans/:planKey",
    async (request) => {
      const partner = await requireConsolePartner(request, context);
      const { client } = await ensureConsolePartnerAccount(context, partner);
      const currency = await consoleAccountCurrency(context, partner).catch(() => null);
      const plan = await billingCall(() =>
        client.plan(request.params.planKey, currency ?? undefined),
      );
      return publicPlan(plan);
    },
  );

  app.get("/internal/console/api/billing/credits", async (request) => {
    const partner = await requireConsolePartner(request, context);
    const { client, payerOrganizationId } = await ensureConsolePartnerAccount(context, partner);
    const [snapshot, credits] = await billingCall(() =>
      Promise.all([
        client.snapshot(payerOrganizationId),
        client.credits(payerOrganizationId),
      ]),
    );
    const grants = Array.isArray(credits.grants)
      ? (credits.grants as Array<Record<string, unknown>>).map((grant) => ({
          id: String(grant.id ?? ""),
          source: String(grant.source ?? ""),
          amount: numberValue(grant.amount),
          remainingAmount: numberValue(grant.remainingAmount ?? grant.remaining),
          startsAt: String(grant.startsAt ?? new Date().toISOString()),
          endsAt: grant.endsAt ? String(grant.endsAt) : null,
          reason: null,
          reference: grant.reference ? String(grant.reference) : null,
        }))
      : [];
    const ledger = Array.isArray(credits.ledger)
      ? (credits.ledger as Array<Record<string, unknown>>).map((entry) => ({
          id: String(entry.id ?? ""),
          entryType: String(entry.type ?? ""),
          amount: numberValue(entry.amount),
          balanceAfter: numberValue(entry.balanceAfter),
          actionKey: null,
          sourceType: null,
          sourceId: null,
          pricingVersion: null,
          createdByAdminId: null,
          createdAt: String(entry.createdAt ?? new Date().toISOString()),
        }))
      : [];
    return {
      credits: credits.credits ?? null,
      account: {
        orgId: payerOrganizationId,
        balance: numberValue(snapshot.credits.balance),
        reservedBalance: numberValue(snapshot.credits.reserved),
        frozenBalance: numberValue(snapshot.credits.frozen),
        availableBalance: numberValue(snapshot.credits.available),
        grants,
        ledger,
      },
      usage: [],
    };
  });

  app.get("/internal/console/api/billing/credit-packs", async (request) => {
    const partner = await requireConsolePartner(request, context);
    const { client } = await ensureConsolePartnerAccount(context, partner);
    const currency = await consoleAccountCurrency(context, partner).catch(() => null);
    const packs = await billingCall(() => client.creditPacks(currency ?? undefined));
    return { packs };
  });

  app.get("/internal/console/api/billing/activations", async (request) => {
    const partner = await requireConsolePartner(request, context);
    const { client, payerOrganizationId } = await ensureConsolePartnerAccount(context, partner);
    return {
      activations: await billingCall(() => client.activations(payerOrganizationId)),
    };
  });

  app.get("/internal/console/api/billing/spend-caps", async (request) => {
    const partner = await requireConsolePartner(request, context);
    const { client, payerOrganizationId } = await ensureConsolePartnerAccount(context, partner);
    return {
      caps: await billingCall(() => client.spendCaps(payerOrganizationId)),
    };
  });

  app.put("/internal/console/api/billing/spend-caps", async (request) => {
    const partner = await requireConsolePartner(request, context);
    const { client, payerOrganizationId } = await ensureConsolePartnerAccount(context, partner);
    const body = bodyRecord(request);
    const targetProduct = parseTargetProduct(body.targetProduct);
    if (
      (typeof body.monthlyLimitMicroUsd !== "string" &&
        typeof body.monthlyLimitMicroUsd !== "number") ||
      !/^\d+$/.test(String(body.monthlyLimitMicroUsd).trim())
    ) {
      throw bad("monthlyLimitMicroUsd must be a non-negative integer");
    }
    return billingCall(() =>
      client.upsertSpendCap({
        tenantId: payerOrganizationId,
        targetProduct,
        workspaceId:
          typeof body.workspaceId === "string" && body.workspaceId.trim()
            ? body.workspaceId.trim()
            : null,
        monthlyLimitMicroUsd: String(body.monthlyLimitMicroUsd).trim(),
        active: typeof body.active === "boolean" ? body.active : true,
      }),
    );
  });

  app.delete<{ Params: { id: string } }>(
    "/internal/console/api/billing/spend-caps/:id",
    async (request) => {
      const partner = await requireConsolePartner(request, context);
      const { client, payerOrganizationId } = await ensureConsolePartnerAccount(context, partner);
      const id = request.params.id?.trim();
      if (!id) throw bad("Spend cap id is required");
      return billingCall(() => client.deleteSpendCap(payerOrganizationId, id));
    },
  );

  app.post("/internal/console/api/billing/checkout", async (request) => {
    const partner = await requireConsolePartner(request, context);
    const { client, payerOrganizationId, email } = await ensureConsolePartnerAccount(
      context,
      partner,
    );
    const body = bodyRecord(request);
    const planKey = requireString(body.planKey, "Plan key", 80);
    const idempotencyKey = requireString(body.idempotencyKey, "Checkout idempotency key", 128);
    const result = await billingCall(() =>
      client.checkout({
        tenantId: payerOrganizationId,
        planKey,
        email,
        idempotencyKey,
        returnUrl: returnUrl(body.returnUrl),
      }),
    );
    return {
      authorizationUrl: result.authorizationUrl,
      reference: result.reference,
      planName: planKey,
      reused: result.reused,
    };
  });

  app.post("/internal/console/api/billing/checkout/credit-pack", async (request) => {
    const partner = await requireConsolePartner(request, context);
    const { client, payerOrganizationId, email } = await ensureConsolePartnerAccount(
      context,
      partner,
    );
    const body = bodyRecord(request);
    const packKey = requireString(body.packKey, "Pack key", 120);
    const idempotencyKey = requireString(body.idempotencyKey, "Checkout idempotency key", 128);
    const result = await billingCall(() =>
      client.checkoutCreditPack({
        tenantId: payerOrganizationId,
        packKey,
        email,
        idempotencyKey,
        returnUrl: returnUrl(body.returnUrl),
      }),
    );
    return {
      authorizationUrl: result.authorizationUrl,
      reference: result.reference,
      packKey,
      reused: result.reused,
    };
  });

  app.post<{ Params: { reference: string } }>(
    "/internal/console/api/billing/checkout/:reference/verify",
    async (request) => {
      const partner = await requireConsolePartner(request, context);
      const { client, payerOrganizationId } = await ensureConsolePartnerAccount(context, partner);
      const reference = request.params.reference?.trim();
      if (!reference) throw bad("Checkout reference is required");
      const result = await billingCall(() =>
        client.verifyCheckout(payerOrganizationId, reference),
      );
      return {
        reference: result.reference,
        status: result.status,
        activated: result.status === "completed",
      };
    },
  );

  app.post<{ Params: { id: string } }>(
    "/internal/console/api/billing/subscriptions/:id/schedule-downgrade",
    async (request) => {
      const partner = await requireConsolePartner(request, context);
      const { client, payerOrganizationId } = await ensureConsolePartnerAccount(context, partner);
      const body = bodyRecord(request);
      const planKey = requireString(body.planKey, "Target plan key", 80);
      const id = request.params.id?.trim();
      if (!id) throw bad("Subscription id is required");
      return billingCall(() =>
        client.scheduleDowngrade(payerOrganizationId, id, planKey),
      );
    },
  );

  app.post<{ Params: { id: string } }>(
    "/internal/console/api/billing/subscriptions/:id/cancel-downgrade",
    async (request) => {
      const partner = await requireConsolePartner(request, context);
      const { client, payerOrganizationId } = await ensureConsolePartnerAccount(context, partner);
      const id = request.params.id?.trim();
      if (!id) throw bad("Subscription id is required");
      return billingCall(() =>
        client.cancelScheduledDowngrade(payerOrganizationId, id),
      );
    },
  );

  app.post<{ Params: { id: string } }>(
    "/internal/console/api/billing/subscriptions/:id/cancel",
    async (request) => {
      const partner = await requireConsolePartner(request, context);
      const { client, payerOrganizationId } = await ensureConsolePartnerAccount(context, partner);
      const id = request.params.id?.trim();
      if (!id) throw bad("Subscription id is required");
      const result = await billingCall(() =>
        client.cancelSubscription(payerOrganizationId, id),
      );
      return {
        updated: true,
        cancelAtPeriodEnd: result.cancelAtPeriodEnd,
      };
    },
  );

  app.post<{ Params: { id: string } }>(
    "/internal/console/api/billing/subscriptions/:id/reactivate",
    async (request) => {
      const partner = await requireConsolePartner(request, context);
      const { client, payerOrganizationId } = await ensureConsolePartnerAccount(context, partner);
      const id = request.params.id?.trim();
      if (!id) throw bad("Subscription id is required");
      await billingCall(() =>
        client.reactivateSubscription(payerOrganizationId, id),
      );
      return { updated: true, cancelAtPeriodEnd: false };
    },
  );

  app.post<{ Params: { id: string } }>(
    "/internal/console/api/billing/subscriptions/:id/manage-link",
    async (request) => {
      const partner = await requireConsolePartner(request, context);
      const { client, payerOrganizationId } = await ensureConsolePartnerAccount(context, partner);
      const id = request.params.id?.trim();
      if (!id) throw bad("Subscription id is required");
      return billingCall(() =>
        client.subscriptionManageLink(payerOrganizationId, id),
      );
    },
  );

  app.get<{ Params: { id: string } }>(
    "/internal/console/api/billing/invoices/:id",
    async (request) => {
      const partner = await requireConsolePartner(request, context);
      const { client, payerOrganizationId } = await ensureConsolePartnerAccount(context, partner);
      const invoiceId = request.params.id?.trim();
      if (!invoiceId || invoiceId.length > 120) throw bad("Invoice id is invalid");
      return {
        invoice: await billingCall(() => client.invoice(payerOrganizationId, invoiceId)),
      };
    },
  );

  app.get<{ Params: { id: string } }>(
    "/internal/console/api/billing/invoices/:id/pdf",
    async (request, reply) => {
      const partner = await requireConsolePartner(request, context);
      const { client, payerOrganizationId } = await ensureConsolePartnerAccount(context, partner);
      const invoiceId = request.params.id?.trim();
      if (!invoiceId || invoiceId.length > 120) throw bad("Invoice id is invalid");
      const file = await billingCall(() =>
        client.invoicePdf(payerOrganizationId, invoiceId),
      );
      const filename = file.filename.replace(/[^A-Za-z0-9._-]+/g, "_");
      return reply
        .header("content-type", "application/pdf")
        .header("content-disposition", `attachment; filename="${filename}"`)
        .header("cache-control", "no-store")
        .send(Buffer.from(file.base64, "base64"));
    },
  );

  app.post<{ Params: { id: string } }>(
    "/internal/console/api/billing/invoices/:id/resend",
    async (request) => {
      const partner = await requireConsolePartner(request, context);
      const { client, payerOrganizationId } = await ensureConsolePartnerAccount(context, partner);
      const invoiceId = request.params.id?.trim();
      if (!invoiceId || invoiceId.length > 120) throw bad("Invoice id is invalid");
      const body = bodyRecord(request);
      const idempotencyKey = requireString(body.idempotencyKey, "Resend idempotency key", 200);
      return billingCall(() =>
        client.resendInvoice(payerOrganizationId, invoiceId, idempotencyKey),
      );
    },
  );
}
