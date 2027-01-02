import type { Pool, PoolClient } from "pg";
import type {
  BillingCheckoutResult,
  BillingCheckoutVerification,
  BillingCountAdmissionResult,
  BillingCountCommitResult,
  BillingCountReleaseResult,
  BillingEntitlementSnapshot,
  BillingInvoicePdf,
  BillingInvoiceResendResult,
  BillingInvoiceSummary,
  BillingPlanSummary,
  BillingProduct,
  BillingSeatAdmissionInput,
  BillingSeatAdmissionResult,
  BillingSeatReleaseInput,
  BillingSeatReleaseResult,
} from "@kasitek-labs/contracts";
import {
  BILLING_AUTHORITY_HEADER,
  createBillingAuthority,
  parseBillingSnapshotToken,
} from "@kasitek-labs/server-support/billing-authority";
import { ApiError } from "../error.js";

export interface BillingServiceConfig {
  url: string;
  secret: string;
  snapshotSecret: string;
  timeoutMs: number;
}

interface CacheEntry {
  snapshot: BillingEntitlementSnapshot;
  expiresAt: number;
}

const snapshots = new Map<string, CacheEntry>();

export function billingServiceConfig(
  env: Record<string, string | undefined>,
): BillingServiceConfig | null {
  const url = env.BILLING_SERVICE_URL?.trim().replace(/\/+$/, "");
  const secret = env.BILLING_SERVICE_SECRET?.trim();
  const snapshotSecret = env.BILLING_SNAPSHOT_SECRET?.trim();
  if (!url && !secret && !snapshotSecret) return null;
  if (!url || !secret || !snapshotSecret)
    throw new Error(
      "BILLING_SERVICE_URL, BILLING_SERVICE_SECRET and BILLING_SNAPSHOT_SECRET must be set together",
    );
  if (Buffer.byteLength(secret) < 32 || Buffer.byteLength(snapshotSecret) < 32)
    throw new Error("Billing service secrets require at least 32 bytes");
  return {
    url,
    secret,
    snapshotSecret,
    timeoutMs: Number(env.BILLING_SERVICE_TIMEOUT_MS ?? 3000),
  };
}

async function request(
  config: BillingServiceConfig,
  product: BillingProduct,
  method: string,
  path: string,
  body?: unknown,
): Promise<Response> {
  const raw = body === undefined ? "" : JSON.stringify(body);
  const authority = createBillingAuthority({
    secret: config.secret,
    product,
    method,
    path,
    body: raw,
  });
  let response: Response;
  try {
    response = await fetch(`${config.url}${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        [BILLING_AUTHORITY_HEADER]: authority,
      },
      body: body === undefined ? undefined : raw,
      signal: AbortSignal.timeout(config.timeoutMs),
    });
  } catch {
    throw new ApiError(503, "service_unavailable", "Billing service is unavailable");
  }
  return response;
}

async function json<T>(response: Response): Promise<T> {
  const value = (await response.json().catch(() => null)) as
    | { error?: string }
    | null;
  if (!response.ok)
    throw new ApiError(
      response.status >= 500 ? 503 : response.status,
      response.status === 404 ? "not_found" : "billing_unavailable",
      value?.error ?? "Billing request failed",
    );
  return value as T;
}

export async function ensureBillingAccount(
  pool: Pool | PoolClient,
  config: BillingServiceConfig,
  orgId: string,
  product: BillingProduct = "growth",
): Promise<{ accountId: string; revision: string }> {
  const org = await pool.query<{
    name: string;
    email: string | null;
    issuer: string | null;
    subject: string | null;
  }>(
    `SELECT o.name, u.email, ei.issuer, ei.subject
       FROM "Organization" o
       JOIN "User" u ON u.id=o."ownerId"
       LEFT JOIN "ExternalIdentity" ei ON ei."userId"=u.id
      WHERE o.id=$1`,
    [orgId],
  );
  if (!org.rows[0]) throw new ApiError(404, "not_found", "Organization not found");
  const email = org.rows[0].email?.trim();
  if (!email)
    throw new ApiError(
      409,
      "conflict",
      "The organization owner needs an email before billing can start",
    );
  const response = await request(
    config,
    product,
    "POST",
    "/internal/accounts/ensure",
    {
      product,
      tenantId: orgId,
      name: org.rows[0].name,
      billingEmail: email,
      ownerIssuer: org.rows[0].issuer,
      ownerSubject: org.rows[0].subject,
      payerOrganizationId: orgId,
    },
  );
  const result = await json<{
    accountId: string;
    revision: string;
  }>(response);
  snapshots.delete(snapshotCacheKey(product, orgId));
  return result;
}

function snapshotCacheKey(product: BillingProduct, orgId: string): string {
  return `${product}:${orgId}`;
}

export async function getBillingSnapshot(
  pool: Pool | PoolClient,
  config: BillingServiceConfig,
  orgId: string,
  force = false,
  product: BillingProduct = "growth",
): Promise<BillingEntitlementSnapshot> {
  const cacheKey = snapshotCacheKey(product, orgId);
  const cached = snapshots.get(cacheKey);
  if (!force && cached && cached.expiresAt > Date.now()) return cached.snapshot;
  const path = `/internal/entitlements?product=${product}&tenantId=${encodeURIComponent(orgId)}`;
  let response = await request(config, product, "GET", path);
  if (response.status === 404) {
    await ensureBillingAccount(pool, config, orgId, product);
    response = await request(config, product, "GET", path);
  }
  const body = await json<{ snapshot: BillingEntitlementSnapshot; token: string }>(
    response,
  );
  const snapshot = parseBillingSnapshotToken(body.token, config.snapshotSecret);
  if (
    snapshot.accountId !== body.snapshot.accountId ||
    snapshot.tenantId !== orgId ||
    snapshot.product !== product
  )
    throw new ApiError(503, "service_unavailable", "Billing snapshot identity mismatch");
  snapshots.set(cacheKey, {
    snapshot,
    expiresAt: Math.min(Date.parse(snapshot.expiresAt), Date.now() + 60_000),
  });
  return snapshot;
}

export function invalidateBillingSnapshot(orgId: string): void {
  for (const key of snapshots.keys()) {
    if (key.endsWith(`:${orgId}`)) snapshots.delete(key);
  }
}

export async function billingPlans(
  config: BillingServiceConfig,
  currency?: string,
): Promise<BillingPlanSummary[]> {
  const query = currency
    ? `?currency=${encodeURIComponent(currency.toUpperCase())}`
    : "";
  const response = await request(config, "growth", "GET", `/internal/plans${query}`);
  return (await json<{ plans: BillingPlanSummary[] }>(response)).plans;
}

export async function billingPlan(
  config: BillingServiceConfig,
  planKey: string,
  currency?: string,
): Promise<BillingPlanSummary> {
  const query = currency
    ? `?currency=${encodeURIComponent(currency.toUpperCase())}`
    : "";
  return json<BillingPlanSummary>(
    await request(
      config,
      "growth",
      "GET",
      `/internal/plans/${encodeURIComponent(planKey)}${query}`,
    ),
  );
}

export async function billingAccountCurrency(
  config: BillingServiceConfig,
  orgId: string,
): Promise<string | null> {
  const summary = await serviceAccount(config, orgId);
  const account = summary.account;
  if (!account || typeof account !== "object" || Array.isArray(account)) return null;
  const currency = (account as Record<string, unknown>).currency;
  return typeof currency === "string" ? currency : null;
}

export async function serviceTrialEligibility(
  config: BillingServiceConfig,
  orgId: string,
): Promise<Record<string, unknown>> {
  return json<Record<string, unknown>>(
    await request(
      config,
      "growth",
      "GET",
      `/internal/trials/eligibility?product=growth&tenantId=${encodeURIComponent(orgId)}`,
    ),
  );
}

export async function startServiceTrial(
  config: BillingServiceConfig,
  orgId: string,
): Promise<Record<string, unknown>> {
  const result = await json<Record<string, unknown>>(
    await request(config, "growth", "POST", "/internal/trials", {
      product: "growth",
      tenantId: orgId,
    }),
  );
  snapshots.delete(snapshotCacheKey("growth", orgId));
  return result;
}

export async function createServiceCheckout(
  config: BillingServiceConfig,
  input: {
    orgId: string;
    planKey: string;
    email: string;
    idempotencyKey: string;
    returnUrl: string;
  },
): Promise<BillingCheckoutResult> {
  return json<BillingCheckoutResult>(
    await request(config, "growth", "POST", "/internal/checkout", {
      product: "growth",
      tenantId: input.orgId,
      planKey: input.planKey,
      email: input.email,
      idempotencyKey: input.idempotencyKey,
      returnUrl: input.returnUrl,
    }),
  );
}

export async function verifyServiceCheckout(
  config: BillingServiceConfig,
  orgId: string,
  reference: string,
): Promise<BillingCheckoutVerification> {
  const result = await json<BillingCheckoutVerification>(
    await request(
      config,
      "growth",
      "POST",
      `/internal/checkout/${encodeURIComponent(reference)}/verify`,
      { tenantId: orgId },
    ),
  );
  invalidateBillingSnapshot(orgId);
  return result;
}

export async function cancelServiceSubscription(
  config: BillingServiceConfig,
  orgId: string,
  subscriptionId: string,
): Promise<{ canceled: boolean; cancelAtPeriodEnd: boolean }> {
  const result = await json<{ canceled: boolean; cancelAtPeriodEnd: boolean }>(
    await request(
      config,
      "growth",
      "POST",
      `/internal/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`,
      { tenantId: orgId },
    ),
  );
  invalidateBillingSnapshot(orgId);
  return result;
}

export async function reactivateServiceSubscription(
  config: BillingServiceConfig,
  orgId: string,
  subscriptionId: string,
): Promise<{ reactivated: boolean }> {
  const result = await json<{ reactivated: boolean }>(
    await request(
      config,
      "growth",
      "POST",
      `/internal/subscriptions/${encodeURIComponent(subscriptionId)}/reactivate`,
      { tenantId: orgId },
    ),
  );
  invalidateBillingSnapshot(orgId);
  return result;
}

export async function serviceAccount(
  config: BillingServiceConfig,
  orgId: string,
): Promise<Record<string, unknown>> {
  return json<Record<string, unknown>>(
    await request(
      config,
      "growth",
      "GET",
      `/internal/account?product=growth&tenantId=${encodeURIComponent(orgId)}`,
    ),
  );
}

export async function serviceInvoices(
  config: BillingServiceConfig,
  orgId: string,
): Promise<BillingInvoiceSummary[]> {
  return (
    await json<{ invoices: BillingInvoiceSummary[] }>(
      await request(
        config,
        "growth",
        "GET",
        `/internal/invoices?product=growth&tenantId=${encodeURIComponent(orgId)}`,
      ),
    )
  ).invoices;
}

export async function serviceInvoice(
  config: BillingServiceConfig,
  orgId: string,
  invoiceId: string,
): Promise<BillingInvoiceSummary> {
  return (
    await json<{ invoice: BillingInvoiceSummary }>(
      await request(
        config,
        "growth",
        "GET",
        `/internal/invoices/${encodeURIComponent(invoiceId)}?product=growth&tenantId=${encodeURIComponent(orgId)}`,
      ),
    )
  ).invoice;
}

export async function serviceInvoicePdf(
  config: BillingServiceConfig,
  orgId: string,
  invoiceId: string,
): Promise<BillingInvoicePdf> {
  return json<BillingInvoicePdf>(
    await request(
      config,
      "growth",
      "GET",
      `/internal/invoices/${encodeURIComponent(invoiceId)}/pdf?product=growth&tenantId=${encodeURIComponent(orgId)}`,
    ),
  );
}

export async function resendServiceInvoice(
  config: BillingServiceConfig,
  orgId: string,
  invoiceId: string,
  idempotencyKey: string,
): Promise<BillingInvoiceResendResult> {
  return json<BillingInvoiceResendResult>(
    await request(
      config,
      "growth",
      "POST",
      `/internal/invoices/${encodeURIComponent(invoiceId)}/resend`,
      { product: "growth", tenantId: orgId, idempotencyKey },
    ),
  );
}

export async function serviceCredits(
  config: BillingServiceConfig,
  orgId: string,
): Promise<Record<string, unknown>> {
  return json<Record<string, unknown>>(
    await request(
      config,
      "growth",
      "GET",
      `/internal/credits?product=growth&tenantId=${encodeURIComponent(orgId)}`,
    ),
  );
}

export async function serviceUsage(
  config: BillingServiceConfig,
  orgId: string,
  from?: Date,
  to?: Date,
): Promise<Record<string, unknown>> {
  const query = new URLSearchParams({ product: "growth", tenantId: orgId });
  if (from) query.set("from", from.toISOString());
  if (to) query.set("to", to.toISOString());
  return json<Record<string, unknown>>(
    await request(config, "growth", "GET", `/internal/usage?${query}`),
  );
}

export async function recordServiceUsage(
  config: BillingServiceConfig,
  input: {
    orgId: string;
    meterKey: string;
    quantity: number;
    sourceType: string;
    sourceId: string;
    idempotencyKey: string;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  await json(
    await request(config, "growth", "POST", "/internal/usage", {
      product: "growth",
      tenantId: input.orgId,
      meterKey: input.meterKey,
      quantity: String(input.quantity),
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      idempotencyKey: input.idempotencyKey,
      metadata: input.metadata,
    }),
  );
}

export async function reserveServiceCount(
  config: BillingServiceConfig,
  input: {
    orgId: string;
    meterKey: string;
    quantity: string;
    workspaceId?: string | null;
    reference?: string | null;
    idempotencyKey: string;
    usageIdempotencyKey?: string;
    metadata?: Record<string, unknown>;
  },
): Promise<BillingCountAdmissionResult> {
  return json<BillingCountAdmissionResult>(
    await request(config, "growth", "POST", "/internal/counts/reserve", {
      product: "growth",
      tenantId: input.orgId,
      meterKey: input.meterKey,
      quantity: input.quantity,
      workspaceId: input.workspaceId ?? input.orgId,
      reference: input.reference ?? null,
      idempotencyKey: input.idempotencyKey,
      usageIdempotencyKey: input.usageIdempotencyKey,
      metadata: input.metadata,
    }),
  );
}

export async function commitServiceCount(
  config: BillingServiceConfig,
  input: {
    orgId: string;
    meterKey: string;
    quantity: string;
    idempotencyKey: string;
    workspaceId?: string | null;
    metadata?: Record<string, unknown>;
  },
): Promise<BillingCountCommitResult> {
  return json<BillingCountCommitResult>(
    await request(config, "growth", "POST", "/internal/counts/commit", {
      product: "growth",
      tenantId: input.orgId,
      meterKey: input.meterKey,
      quantity: input.quantity,
      workspaceId: input.workspaceId ?? input.orgId,
      idempotencyKey: input.idempotencyKey,
      metadata: input.metadata,
    }),
  );
}

export async function releaseServiceCount(
  config: BillingServiceConfig,
  input: {
    orgId: string;
    meterKey: string;
    idempotencyKey: string;
    workspaceId?: string | null;
    reason?: string | null;
  },
): Promise<BillingCountReleaseResult> {
  return json<BillingCountReleaseResult>(
    await request(config, "growth", "POST", "/internal/counts/release", {
      product: "growth",
      tenantId: input.orgId,
      meterKey: input.meterKey,
      workspaceId: input.workspaceId ?? input.orgId,
      idempotencyKey: input.idempotencyKey,
      reason: input.reason ?? null,
    }),
  );
}

export async function serviceCreditPacks(
  config: BillingServiceConfig,
  currency?: string,
): Promise<Array<Record<string, unknown>>> {
  const query = currency
    ? `?currency=${encodeURIComponent(currency.toUpperCase())}`
    : "";
  return (
    await json<{ packs: Array<Record<string, unknown>> }>(
      await request(config, "growth", "GET", `/internal/credit-packs${query}`),
    )
  ).packs;
}

export async function createServiceCreditPackCheckout(
  config: BillingServiceConfig,
  input: {
    orgId: string;
    packKey: string;
    email: string;
    idempotencyKey: string;
    returnUrl: string;
  },
): Promise<BillingCheckoutResult> {
  return json<BillingCheckoutResult>(
    await request(config, "growth", "POST", "/internal/checkout/credit-pack", {
      product: "growth",
      tenantId: input.orgId,
      packKey: input.packKey,
      email: input.email,
      idempotencyKey: input.idempotencyKey,
      returnUrl: input.returnUrl,
    }),
  );
}

export async function admitServiceSeat(
  pool: Pool | PoolClient,
  config: BillingServiceConfig,
  orgId: string,
  input: Omit<BillingSeatAdmissionInput, "tenantId">,
): Promise<BillingSeatAdmissionResult> {
  const body = {
    ...input,
    product: "growth",
    tenantId: orgId,
  };
  let response = await request(config, "growth", "POST", "/internal/seats/admit", body);
  if (response.status === 404) {
    await ensureBillingAccount(pool, config, orgId, "growth");
    response = await request(config, "growth", "POST", "/internal/seats/admit", body);
  }
  const result = await json<BillingSeatAdmissionResult>(response);
  snapshots.delete(snapshotCacheKey("growth", orgId));
  return result;
}

export async function releaseServiceSeat(
  config: BillingServiceConfig,
  orgId: string,
  input: Omit<BillingSeatReleaseInput, "tenantId">,
): Promise<BillingSeatReleaseResult | null> {
  const response = await request(config, "growth", "POST", "/internal/seats/release", {
    ...input,
    product: "growth",
    tenantId: orgId,
  });
  if (response.status === 404) return null;
  const result = await json<BillingSeatReleaseResult>(response);
  snapshots.delete(snapshotCacheKey("growth", orgId));
  return result;
}

export async function serviceActivations(
  config: BillingServiceConfig,
  orgId: string,
): Promise<Array<Record<string, unknown>>> {
  return (
    await json<{ activations: Array<Record<string, unknown>> }>(
      await request(
        config,
        "growth",
        "GET",
        `/internal/activations?product=growth&tenantId=${encodeURIComponent(orgId)}`,
      ),
    )
  ).activations;
}

export async function serviceSpendCaps(
  config: BillingServiceConfig,
  orgId: string,
): Promise<Array<Record<string, unknown>>> {
  return (
    await json<{ caps: Array<Record<string, unknown>> }>(
      await request(
        config,
        "growth",
        "GET",
        `/internal/spend-caps?product=growth&tenantId=${encodeURIComponent(orgId)}`,
      ),
    )
  ).caps;
}

export async function upsertServiceSpendCap(
  config: BillingServiceConfig,
  input: {
    orgId: string;
    targetProduct: BillingProduct;
    workspaceId?: string | null;
    monthlyLimitMicroUsd: string;
    active?: boolean;
  },
): Promise<Record<string, unknown>> {
  return json<Record<string, unknown>>(
    await request(config, "growth", "PUT", "/internal/spend-caps", {
      product: "growth",
      tenantId: input.orgId,
      targetProduct: input.targetProduct,
      workspaceId: input.workspaceId ?? null,
      monthlyLimitMicroUsd: input.monthlyLimitMicroUsd,
      active: input.active ?? true,
    }),
  );
}

export async function deleteServiceSpendCap(
  config: BillingServiceConfig,
  orgId: string,
  capId: string,
): Promise<{ deleted: boolean }> {
  return json<{ deleted: boolean }>(
    await request(
      config,
      "growth",
      "DELETE",
      `/internal/spend-caps/${encodeURIComponent(capId)}?product=growth&tenantId=${encodeURIComponent(orgId)}`,
    ),
  );
}

export async function scheduleServiceDowngrade(
  config: BillingServiceConfig,
  orgId: string,
  subscriptionId: string,
  planKey: string,
): Promise<Record<string, unknown>> {
  const result = await json<Record<string, unknown>>(
    await request(
      config,
      "growth",
      "POST",
      `/internal/subscriptions/${encodeURIComponent(subscriptionId)}/schedule-downgrade`,
      { tenantId: orgId, planKey },
    ),
  );
  invalidateBillingSnapshot(orgId);
  return result;
}

export async function cancelServiceScheduledDowngrade(
  config: BillingServiceConfig,
  orgId: string,
  subscriptionId: string,
): Promise<Record<string, unknown>> {
  const result = await json<Record<string, unknown>>(
    await request(
      config,
      "growth",
      "POST",
      `/internal/subscriptions/${encodeURIComponent(subscriptionId)}/cancel-downgrade`,
      { tenantId: orgId },
    ),
  );
  invalidateBillingSnapshot(orgId);
  return result;
}

export function planProduct(plan: BillingPlanSummary): BillingProduct {
  return plan.product;
}
