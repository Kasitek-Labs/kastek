import type { FastifyInstance, FastifyRequest } from "fastify";
import type { CoreContext } from "../context.js";
import { extractUser, resolveActiveOrgId } from "../identity/session.js";
import { requireAdmin, requireMember } from "../services/orgs.js";
import * as billing from "../services/billing.js";
import { getConsoleBillingSummary } from "../services/billing.js";
import { serviceSubscriptionManageLink } from "../services/console-billing.js";
import { ApiError } from "../error.js";
import { proxyAgencyPartnerBilling } from "../services/agency-console-bridge.js";
import {
  billingAccountCurrency,
  billingPlan,
  billingPlans,
  cancelServiceScheduledDowngrade,
  cancelServiceSubscription,
  createServiceCheckout,
  createServiceCreditPackCheckout,
  deleteServiceSpendCap,
  getBillingSnapshot,
  reactivateServiceSubscription,
  resendServiceInvoice,
  scheduleServiceDowngrade,
  serviceActivations,
  serviceCreditPacks,
  serviceCredits,
  serviceInvoice,
  serviceInvoicePdf,
  serviceInvoices,
  serviceSpendCaps,
  serviceTrialEligibility,
  serviceUsage,
  startServiceTrial,
  upsertServiceSpendCap,
  verifyServiceCheckout,
  type BillingServiceConfig,
} from "../services/billing-service.js";

function numberValue(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}



function publicPlan(plan: Awaited<ReturnType<typeof billingPlans>>[number]) {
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
        product: item.product,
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

export function registerBillingServiceRoutes(
  app: FastifyInstance,
  context: CoreContext,
  service: BillingServiceConfig,
): void {
  app.addHook("preHandler", async (request, reply) => {
    const path = request.url.split("?")[0] ?? "";
    if (!path.startsWith("/api/billing/")) return;
    const raw = request.headers["x-kasitek-org-id"];
    const orgId = (Array.isArray(raw) ? raw[0] : raw)?.trim();
    if (!orgId?.startsWith("agency_partner:")) return;
    await proxyAgencyPartnerBilling(request, reply, context, orgId);
  });

  async function access(request: FastifyRequest) {
    const user = await extractUser(request, context);
    const org = await resolveActiveOrgId(request, context, user.id);
    await requireMember(context.pool, org, user.id);
    return { user, org };
  }

  async function accessAdmin(request: FastifyRequest) {
    const user = await extractUser(request, context);
    const org = await resolveActiveOrgId(request, context, user.id);
    await requireAdmin(context.pool, org, user.id);
    return { user, org };
  }

  function returnUrl(value: unknown, fallback: string): string {
    if (value === undefined || value === null) return fallback;
    if (typeof value !== "string" || !value.trim() || value.length > 2048)
      throw new ApiError(400, "bad_request", "Return URL is invalid");
    let parsed: URL;
    try {
      parsed = new URL(value.trim());
    } catch {
      throw new ApiError(400, "bad_request", "Return URL is invalid");
    }
    if (
      !["http:", "https:"].includes(parsed.protocol) ||
      !parsed.hostname ||
      parsed.username ||
      parsed.password
    )
      throw new ApiError(400, "bad_request", "Return URL is invalid");
    const allowedOrigins = new Set<string>([new URL(context.config.frontendUrl).origin]);
    if (context.config.consoleFrontendUrl)
      allowedOrigins.add(new URL(context.config.consoleFrontendUrl).origin);
    const local = ["development", "dev", "local", "test"].includes(
      context.config.environment.toLowerCase(),
    );
    const loopback =
      parsed.hostname === "localhost" ||
      parsed.hostname === "::1" ||
      parsed.hostname.startsWith("127.");
    if (!allowedOrigins.has(parsed.origin) && !(local && loopback))
      throw new ApiError(400, "bad_request", "Return URL origin is not allowed");
    return parsed.toString();
  }

  app.get("/api/billing/summary", async (request) => {
    const { org } = await access(request);
    return billing.getBillingSummary(context.pool, org);
  });

  app.get("/api/billing/console-summary", async (request) => {
    const { org } = await access(request);
    return getConsoleBillingSummary(context.pool, org);
  });

  app.get("/api/billing/usage", async (request) => {
    const { org } = await access(request);
    const query = request.query as { range?: string };
    const range = query.range ?? "30d";
    const days = range === "7d" ? 7 : range === "30d" ? 30 : range === "90d" ? 90 : null;
    if (days == null)
      throw new ApiError(400, "bad_request", "Usage range must be 7d, 30d, or 90d");
    const now = new Date();
    const start = new Date(now.getTime() - days * 86_400_000);
    const [snapshot, usage] = await Promise.all([
      getBillingSnapshot(context.pool, service, org),
      serviceUsage(service, org, start, now),
    ]);
    const recent = Array.isArray(usage.recent)
      ? (usage.recent as Array<Record<string, unknown>>).slice(0, 20).map((item) => ({
          id: String(item.id ?? ""),
          actionKey: String(item.meterKey ?? ""),
          quantity: numberValue(item.quantity),
          creditsCharged: numberValue(item.creditsCharged),
          status: "COMPLETED",
          provider: null,
          model: null,
          fundingSource: null,
          inputTokens: null,
          outputTokens: null,
          pricingVersion: null,
          createdAt: String(item.occurredAt ?? now.toISOString()),
        }))
      : [];
    const daily = Array.isArray(usage.daily)
      ? (usage.daily as Array<Record<string, unknown>>).map((item) => ({
          date: String(item.date ?? ""),
          creditsUsed: numberValue(item.creditsUsed),
          operations: numberValue(item.operations),
        }))
      : [];
    const previousDaily = Array.isArray(usage.previousDaily)
      ? (usage.previousDaily as Array<Record<string, unknown>>).map((item) => ({
          date: String(item.date ?? ""),
          creditsUsed: numberValue(item.creditsUsed),
          operations: numberValue(item.operations),
        }))
      : [];
    const breakdown = Array.isArray(usage.breakdown)
      ? (usage.breakdown as Array<Record<string, unknown>>).map((item) => ({
          key: String(item.meterKey ?? ""),
          creditsUsed: numberValue(item.creditsUsed),
          operations: numberValue(item.operations),
        }))
      : [];
    const models = Array.isArray(usage.models)
      ? (usage.models as Array<Record<string, unknown>>).map((item) => ({
          provider: String(item.provider ?? "Unknown"),
          model: String(item.model ?? "Unknown"),
          requests: numberValue(item.requests),
          inputTokens: numberValue(item.inputTokens),
          outputTokens: numberValue(item.outputTokens),
          creditsUsed: numberValue(item.creditsUsed),
        }))
      : [];
    const creditSummary = (usage.credits ?? {}) as Record<string, unknown>;
    return {
      rangeStart: String(usage.from ?? start.toISOString()),
      rangeEnd: String(usage.to ?? now.toISOString()),
      timezone: "UTC",
      granularity: "day",
      daily,
      previousDaily,
      credits: {
        used: numberValue(usage.creditsUsed),
        balance: numberValue(creditSummary.balance ?? snapshot.credits.balance),
        reserved: numberValue(creditSummary.reserved ?? snapshot.credits.reserved),
        available: numberValue(creditSummary.available ?? snapshot.credits.available),
      },
      operations: numberValue(usage.operations),
      breakdown,
      models,
      meters: billing.METERS.map((definition) => ({
        key: definition.key,
        name: definition.name,
        description: definition.description,
        used: numberValue(snapshot.meters[definition.key]?.used),
        limit:
          snapshot.meters[definition.key]?.limit == null
            ? null
            : numberValue(snapshot.meters[definition.key]!.limit),
      })),
      recent,
    };
  });

  app.get("/api/billing/credits", async (request) => {
    const { org } = await access(request);
    const [snapshot, credits] = await Promise.all([
      getBillingSnapshot(context.pool, service, org),
      serviceCredits(service, org),
    ]);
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
        orgId: org,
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

  app.get("/api/billing/trial", async (request) => {
    const { org } = await access(request);
    return serviceTrialEligibility(service, org);
  });

  app.post("/api/billing/trial", async (request) => {
    const { user, org } = await access(request);
    await requireAdmin(context.pool, org, user.id);
    return startServiceTrial(service, org);
  });

  app.get("/api/public/plans", async (_request, reply) => {
    reply.header(
      "cache-control",
      "public, max-age=60, s-maxage=60, stale-while-revalidate=300",
    );
    try {
      const plans = await billingPlans(service, "ZAR");
      return { configured: true, plans: plans.map(publicPlan) };
    } catch {
      return { configured: false, plans: [] };
    }
  });

  app.get("/api/billing/plans", async (request) => {
    const { org } = await access(request);
    const currency = await billingAccountCurrency(service, org).catch(() => null);
    const plans = await billingPlans(service, currency ?? undefined);
    return { plans: plans.map(publicPlan) };
  });

  app.get("/api/billing/plans/:planKey", async (request) => {
    const { org } = await access(request);
    const currency = await billingAccountCurrency(service, org).catch(() => null);
    const plan = await billingPlan(
      service,
      (request.params as { planKey: string }).planKey,
      currency ?? undefined,
    );
    return publicPlan(plan);
  });

  app.post("/api/billing/checkout", async (request) => {
    const { user, org } = await accessAdmin(request);
    const body = request.body as
      | { planKey?: unknown; idempotencyKey?: unknown; returnUrl?: unknown }
      | null;
    if (
      typeof body?.planKey !== "string" ||
      typeof body.idempotencyKey !== "string"
    )
      throw new ApiError(
        400,
        "bad_request",
        "Plan key and checkout idempotency key are required",
      );
    if (!user.email?.trim())
      throw new ApiError(
        400,
        "bad_request",
        "An account email is required for checkout",
      );
    const result = await createServiceCheckout(service, {
      orgId: org,
      planKey: body.planKey,
      email: user.email,
      idempotencyKey: body.idempotencyKey,
      returnUrl: returnUrl(
        body.returnUrl,
        `${context.config.frontendUrl.replace(/\/+$/, "")}/billing?payment=complete`,
      ),
    });
    return {
      authorizationUrl: result.authorizationUrl,
      reference: result.reference,
      planName: body.planKey,
      reused: result.reused,
    };
  });

  app.post("/api/billing/checkout/:reference/verify", async (request) => {
    const { org } = await accessAdmin(request);
    const result = await verifyServiceCheckout(
      service,
      org,
      (request.params as { reference: string }).reference,
    );
    return {
      reference: result.reference,
      status: result.status,
      activated: result.status === "completed",
    };
  });

  app.get("/api/billing/credit-packs", async (request) => {
    const { org } = await access(request);
    const currency = await billingAccountCurrency(service, org).catch(() => null);
    const packs = await serviceCreditPacks(service, currency ?? undefined);
    return { packs };
  });

  app.post("/api/billing/checkout/credit-pack", async (request) => {
    const { user, org } = await access(request);
    await requireAdmin(context.pool, org, user.id);
    const body = request.body as
      | { packKey?: unknown; idempotencyKey?: unknown; returnUrl?: unknown }
      | null;
    if (
      typeof body?.packKey !== "string" ||
      typeof body.idempotencyKey !== "string"
    )
      throw new ApiError(
        400,
        "bad_request",
        "Pack key and checkout idempotency key are required",
      );
    if (!user.email?.trim())
      throw new ApiError(
        400,
        "bad_request",
        "An account email is required for checkout",
      );
    const defaultReturn = `${context.config.frontendUrl.replace(/\/+$/, "")}/workspace/settings?section=billing&payment=complete`;
    const result = await createServiceCreditPackCheckout(service, {
      orgId: org,
      packKey: body.packKey,
      email: user.email,
      idempotencyKey: body.idempotencyKey,
      returnUrl: returnUrl(body.returnUrl, defaultReturn),
    });
    return {
      authorizationUrl: result.authorizationUrl,
      reference: result.reference,
      packKey: body.packKey,
      reused: result.reused,
    };
  });

  app.get("/api/billing/activations", async (request) => {
    const { org } = await access(request);
    return { activations: await serviceActivations(service, org) };
  });

  app.get("/api/billing/spend-caps", async (request) => {
    const { org } = await access(request);
    return { caps: await serviceSpendCaps(service, org) };
  });

  app.put("/api/billing/spend-caps", async (request) => {
    const { user, org } = await access(request);
    await requireAdmin(context.pool, org, user.id);
    const body = request.body as {
      targetProduct?: unknown;
      workspaceId?: unknown;
      monthlyLimitMicroUsd?: unknown;
      active?: unknown;
    } | null;
    if (
      typeof body?.targetProduct !== "string" ||
      (typeof body.monthlyLimitMicroUsd !== "string" && typeof body.monthlyLimitMicroUsd !== "number")
    )
      throw new ApiError(400, "bad_request", "targetProduct and monthlyLimitMicroUsd are required");
    return upsertServiceSpendCap(service, {
      orgId: org,
      targetProduct: body.targetProduct,
      workspaceId: typeof body.workspaceId === "string" ? body.workspaceId : null,
      monthlyLimitMicroUsd: String(body.monthlyLimitMicroUsd),
      active: typeof body.active === "boolean" ? body.active : true,
    });
  });

  app.delete("/api/billing/spend-caps/:id", async (request) => {
    const { user, org } = await access(request);
    await requireAdmin(context.pool, org, user.id);
    const { id } = request.params as { id: string };
    return deleteServiceSpendCap(service, org, id);
  });

  app.post("/api/billing/subscriptions/:id/schedule-downgrade", async (request) => {
    const { user, org } = await access(request);
    await requireAdmin(context.pool, org, user.id);
    const { id } = request.params as { id: string };
    const body = request.body as { planKey?: unknown } | null;
    if (typeof body?.planKey !== "string" || !body.planKey.trim())
      throw new ApiError(400, "bad_request", "Target plan key is required");
    return scheduleServiceDowngrade(service, org, id, body.planKey.trim());
  });

  app.post("/api/billing/subscriptions/:id/cancel-downgrade", async (request) => {
    const { user, org } = await access(request);
    await requireAdmin(context.pool, org, user.id);
    const { id } = request.params as { id: string };
    return cancelServiceScheduledDowngrade(service, org, id);
  });

  app.post("/api/billing/subscriptions/:id/manage-link", async (request) => {
    const { org } = await accessAdmin(request);
    const { id } = request.params as { id: string };
    return serviceSubscriptionManageLink(service, org, id);
  });

  app.post("/api/billing/subscriptions/:id/:action", async (request) => {
    const { org } = await accessAdmin(request);
    const { id, action } = request.params as { id: string; action: string };
    if (action === "cancel") {
      const result = await cancelServiceSubscription(service, org, id);
      return {
        updated: true,
        cancelAtPeriodEnd: result.cancelAtPeriodEnd,
      };
    }
    if (action === "reactivate") {
      await reactivateServiceSubscription(service, org, id);
      return { updated: true, cancelAtPeriodEnd: false };
    }
    throw new ApiError(400, "bad_request", "Unsupported subscription action");
  });

  app.get("/api/billing/invoices/:id", async (request) => {
    const { org } = await access(request);
    const invoiceId = (request.params as { id: string }).id?.trim();
    if (!invoiceId || invoiceId.length > 120)
      throw new ApiError(400, "bad_request", "Invoice id is invalid");
    return { invoice: await serviceInvoice(service, org, invoiceId) };
  });

  app.get("/api/billing/invoices/:id/pdf", async (request, reply) => {
    const { org } = await access(request);
    const invoiceId = (request.params as { id: string }).id?.trim();
    if (!invoiceId || invoiceId.length > 120)
      throw new ApiError(400, "bad_request", "Invoice id is invalid");
    const file = await serviceInvoicePdf(service, org, invoiceId);
    const filename = file.filename.replace(/[^A-Za-z0-9._-]+/g, "_");
    return reply
      .header("content-type", "application/pdf")
      .header("content-disposition", `attachment; filename="${filename}"`)
      .header("cache-control", "no-store")
      .send(Buffer.from(file.base64, "base64"));
  });

  app.post("/api/billing/invoices/:id/resend", async (request) => {
    const { user, org } = await access(request);
    await requireAdmin(context.pool, org, user.id);
    const invoiceId = (request.params as { id: string }).id?.trim();
    if (!invoiceId || invoiceId.length > 120)
      throw new ApiError(400, "bad_request", "Invoice id is invalid");
    const body = request.body as { idempotencyKey?: unknown } | null;
    if (
      typeof body?.idempotencyKey !== "string" ||
      !body.idempotencyKey.trim() ||
      body.idempotencyKey.length > 200
    )
      throw new ApiError(
        400,
        "bad_request",
        "Resend idempotency key is required",
      );
    return resendServiceInvoice(
      service,
      org,
      invoiceId,
      body.idempotencyKey.trim(),
    );
  });
}
