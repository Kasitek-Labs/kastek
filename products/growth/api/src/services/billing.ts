import type { Pool, PoolClient } from "pg";
import { createId } from "@paralleldrive/cuid2";
import type {
  BillingEntitlementSnapshot,
  BillingInvoiceSummary,
  BillingProduct,
} from "@kasitek-labs/contracts";
import { ApiError } from "../error.js";
import {
  billingServiceConfig,
  commitServiceCount,
  ensureBillingAccount,
  getBillingSnapshot,
  invalidateBillingSnapshot,
  recordServiceUsage,
  releaseServiceCount,
  reserveServiceCount,
  serviceAccount,
  serviceActivations,
  serviceInvoices,
  type BillingServiceConfig,
} from "./billing-service.js";

export const CAPABILITIES = [
  { key: "feature.agents.manage", name: "AI agents", description: "Create, configure, and deploy workspace agents." },
  { key: "feature.campaigns.manage", name: "Campaigns", description: "Create and manage customer messaging campaigns." },
  { key: "feature.campaigns.send", name: "Campaign sending", description: "Launch campaigns and send messages to campaign recipients." },
  { key: "feature.bookings.access", name: "Bookings", description: "Manage workspace booking services and appointments." },
  { key: "feature.templates.manage", name: "Message templates", description: "Create and manage reusable provider message templates." },
  { key: "feature.contacts.access", name: "Contacts", description: "Access and manage workspace customer records." },
  { key: "feature.content.manage", name: "Content workspace", description: "Plan, create, schedule, and manage multi-platform content." },
  { key: "feature.content.publish", name: "Content publishing", description: "Publish approved content to connected social accounts." },
  { key: "feature.analytics.view", name: "Analytics", description: "View workspace, campaign, and connected-channel analytics." },
  { key: "feature.inbox.access", name: "Shared inbox", description: "Access connected customer conversations in one inbox." },
] as const;
export const METERS = [
  { key: "growth_ai_cost", name: "AI usage", description: "Managed model cost during the current month, in USD." },
  { key: "growth_agent_tokens", name: "AI tokens", description: "Accounted model tokens during the current month." },
  { key: "agent_deployments", name: "Agent deployments", description: "Agent deployment operations during the current month." },
  { key: "campaign_recipients", name: "Campaign recipients", description: "Recipients processed by campaigns during the current month." },
  { key: "social_publishes", name: "Published content", description: "Social publishing operations during the current month." },
  { key: "public_api_requests", name: "Public API requests", description: "Authenticated public API requests during the current month." },
] as const;
const WRITE_CAPABILITIES = new Set([
  "feature.agents.manage",
  "feature.campaigns.manage",
  "feature.campaigns.send",
  "feature.templates.manage",
  "feature.bookings.access",
  "feature.content.manage",
  "feature.content.publish",
]);

function serviceConfig(): BillingServiceConfig {
  const config = billingServiceConfig(process.env);
  if (!config)
    throw new ApiError(
      503,
      "service_unavailable",
      "Central billing is not configured",
    );
  return config;
}

export function billingEnforcementEnabled(): boolean {
  return billingServiceConfig(process.env) !== null;
}

export function isWriteMethod(method: string | undefined): boolean {
  return !["GET", "HEAD", "OPTIONS"].includes((method ?? "GET").toUpperCase());
}

export async function requireCapability(
  pool: Pool | PoolClient,
  orgId: string,
  key: string,
  force = false,
  write = false,
): Promise<void> {
  if (!billingEnforcementEnabled()) return;
  const definition = CAPABILITIES.find((item) => item.key === key);
  if (!definition) throw new ApiError(500, "internal_error", `Unknown capability: ${key}`);
  const snapshot = await getBillingSnapshot(pool, serviceConfig(), orgId, force);
  if (snapshot.access === "none")
    throw new ApiError(
      403,
      "forbidden",
      `${definition.name} requires an active billing plan`,
    );
  if (
    snapshot.access === "read_only" &&
    (WRITE_CAPABILITIES.has(definition.key) || write)
  )
    throw new ApiError(
      403,
      "forbidden",
      `${definition.name} is read-only while billing is past due`,
    );
  if (snapshot.features[definition.key] !== true)
    throw new ApiError(
      403,
      "forbidden",
      `${definition.name} is not included in this workspace's current plan`,
    );
}

export async function meterLimit(
  pool: Pool,
  orgId: string,
  key: string,
): Promise<bigint | null> {
  if (!billingEnforcementEnabled()) return null;
  const snapshot = await getBillingSnapshot(pool, serviceConfig(), orgId);
  const limit = snapshot.meters[key]?.limit;
  return limit == null ? null : BigInt(limit);
}


export async function resourceLimit(
  pool: Pool | PoolClient,
  orgId: string,
  key: string,
): Promise<number | null> {
  if (!billingEnforcementEnabled()) return null;
  const snapshot = await getBillingSnapshot(pool, serviceConfig(), orgId);
  const value = snapshot.limits[key];
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export async function requireAiCredit(
  pool: Pool,
  orgId: string,
): Promise<void> {
  if (!billingEnforcementEnabled()) return;
  const snapshot = await getBillingSnapshot(pool, serviceConfig(), orgId, true);
  if (BigInt(snapshot.credits.available) <= 0n)
    throw new ApiError(
      403,
      "ai_allowance_exhausted",
      "The monthly AI usage allowance is used up. Upgrade your plan or wait for the next billing period.",
    );
}

export async function requireResourceLimit(
  pool: Pool,
  orgId: string,
  key: string,
  current: number,
  increment = 1,
): Promise<void> {
  const limit = await resourceLimit(pool, orgId, key);
  if (limit != null && current + increment > limit)
    throw new ApiError(
      403,
      "forbidden",
      `This workspace has reached its ${key.replace("limit.", "").replaceAll("_", " ")} limit`,
    );
}

/**
 * Meter quantities are stored as numeric(20,6), so the billing snapshot returns
 * values such as "50.000000". Compare whole units and round any fraction up so
 * a partial unit still counts against the limit.
 */
function wholeUnits(value: string | number | bigint): bigint {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(String(value).trim());
  if (!match)
    throw new ApiError(500, "internal_error", "Billing meter usage is invalid");
  return BigInt(match[1]!) + (match[2] && /[1-9]/.test(match[2]) ? 1n : 0n);
}

export async function requireMeterAvailable(
  pool: Pool,
  orgId: string,
  key: string,
  quantity: number | bigint | string,
  force = false,
): Promise<void> {
  if (!billingEnforcementEnabled()) return;
  const snapshot = await getBillingSnapshot(pool, serviceConfig(), orgId, force);
  const meter = snapshot.meters[key];
  if (
    meter?.limit != null &&
    wholeUnits(meter.used) + wholeUnits(quantity) > wholeUnits(meter.limit)
  )
    throw new ApiError(
      403,
      "forbidden",
      `The ${key} monthly limit for this workspace has been reached`,
    );
}

export const BILLING_COUNT_ADMISSION_KEY = "billingCountAdmission";
export const BILLING_COUNT_RESERVATION_KEY = "countReservationKey";

export function countAdmissionMetadata(
  metadata: Record<string, unknown>,
  reservationKey: string | null | undefined,
): Record<string, unknown> {
  if (!reservationKey) return metadata;
  return {
    ...metadata,
    [BILLING_COUNT_ADMISSION_KEY]: true,
    [BILLING_COUNT_RESERVATION_KEY]: reservationKey,
  };
}

/** Reserve one atomic monthly count unit before provider I/O. */
export async function reserveMeterCount(
  _pool: Pool,
  orgId: string,
  key: string,
  quantity: number,
  input: {
    reservationKey: string;
    usageKey: string;
    metadata?: Record<string, unknown>;
  },
): Promise<{
  admitted: boolean;
  replayed: boolean;
  reservationId: string | null;
  status: string | null;
  limit: string | null;
  used: string;
  pending: string;
  remaining: string | null;
} | null> {
  if (!billingEnforcementEnabled()) return null;
  const result = await reserveServiceCount(serviceConfig(), {
    orgId,
    meterKey: key,
    quantity: String(quantity),
    workspaceId: orgId,
    reference: input.reservationKey,
    idempotencyKey: input.reservationKey,
    usageIdempotencyKey: input.usageKey,
    metadata: input.metadata,
  });
  if (!result.admitted)
    throw new ApiError(
      403,
      "forbidden",
      `The ${key} monthly limit for this workspace has been reached`,
    );
  return result;
}

/** Best-effort release of a definitively failed count admission. */
export async function releaseMeterCount(
  _pool: Pool | null,
  orgId: string,
  key: string,
  reservationKey: string,
  reason: string,
  log?: { error(fields: Record<string, unknown>, message?: string): void },
): Promise<void> {
  if (!billingEnforcementEnabled()) return;
  try {
    await releaseServiceCount(serviceConfig(), {
      orgId,
      meterKey: key,
      workspaceId: orgId,
      idempotencyKey: reservationKey,
      reason,
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return;
    log?.error(
      {
        event: "operation.failed",
        operation: "billing_count.release",
        org_id: orgId,
        meter_key: key,
        error_type: error instanceof Error ? error.name : "unknown",
      },
      "count reservation release failed",
    );
  }
}

/** Insert an idempotent usage intent using the caller's connection or transaction. */
export async function recordMeterUsageTx(
  db: Pool | PoolClient,
  orgId: string,
  key: string,
  quantity: number,
  sourceType: string,
  sourceId: string,
  idempotencyKey: string,
  metadata?: Record<string, unknown>,
): Promise<boolean> {
  const inserted = await db.query(
    `INSERT INTO "BillingUsageOutbox"(
       id, "orgId", "meterKey", quantity, "sourceType", "sourceId",
       "idempotencyKey", metadata, "updatedAt"
     ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,NOW())
     ON CONFLICT ("idempotencyKey") DO NOTHING`,
    [
      createId(),
      orgId,
      key,
      quantity,
      sourceType,
      sourceId,
      idempotencyKey,
      JSON.stringify(metadata ?? {}),
    ],
  );
  return (inserted.rowCount ?? 0) === 1;
}

/** Best-effort forwarding after the durable local state and outbox row commit. */
export async function forwardRecordedMeterUsage(
  pool: Pool,
  idempotencyKey: string,
  log?: { error(fields: Record<string, unknown>, message?: string): void },
): Promise<void> {
  if (!billingEnforcementEnabled()) return;
  try {
    const row = await pool.query<UsageOutboxRow>(
      `SELECT id, "orgId", "meterKey", quantity, "sourceType", "sourceId",
              "idempotencyKey", attempts, metadata
         FROM "BillingUsageOutbox"
        WHERE "idempotencyKey"=$1 AND "deliveredAt" IS NULL`,
      [idempotencyKey],
    );
    if (row.rows[0]) await forwardUsageRow(pool, serviceConfig(), row.rows[0]);
  } catch (error) {
    log?.error(
      {
        event: "operation.failed",
        operation: "billing_usage.forward",
        error_type: error instanceof Error ? error.name : "unknown",
      },
      "durable usage recorded but forwarding failed",
    );
  }
}

export async function recordMeterUsage(
  pool: Pool,
  orgId: string,
  key: string,
  quantity: number,
  sourceType: string,
  sourceId: string,
  idempotencyKey: string,
  metadata?: Record<string, unknown>,
): Promise<boolean> {
  const inserted = await recordMeterUsageTx(
    pool,
    orgId,
    key,
    quantity,
    sourceType,
    sourceId,
    idempotencyKey,
    metadata,
  );
  if (inserted && billingEnforcementEnabled()) {
    await forwardRecordedMeterUsage(pool, idempotencyKey);
  }
  return inserted;
}

export interface UsageOutboxRow {
  id: string;
  orgId: string;
  meterKey: string;
  quantity: number;
  sourceType: string;
  sourceId: string;
  idempotencyKey: string;
  attempts: number;
  metadata: Record<string, unknown>;
}

export async function forwardUsageRow(
  pool: Pool,
  config: BillingServiceConfig,
  row: UsageOutboxRow,
): Promise<void> {
  try {
    const reservationKey =
      typeof row.metadata?.[BILLING_COUNT_RESERVATION_KEY] === "string"
        ? (row.metadata[BILLING_COUNT_RESERVATION_KEY] as string)
        : null;
    if (
      row.metadata?.[BILLING_COUNT_ADMISSION_KEY] === true ||
      reservationKey !== null
    ) {
      await commitServiceCount(config, {
        orgId: row.orgId,
        meterKey: row.meterKey,
        quantity: String(row.quantity),
        idempotencyKey: reservationKey ?? row.idempotencyKey,
        workspaceId:
          typeof row.metadata?.workspaceId === "string"
            ? row.metadata.workspaceId
            : row.orgId,
        metadata: row.metadata,
      });
    } else {
      await recordServiceUsage(config, {
        orgId: row.orgId,
        meterKey: row.meterKey,
        quantity: row.quantity,
        sourceType: row.sourceType,
        sourceId: row.sourceId,
        idempotencyKey: row.idempotencyKey,
        metadata: row.metadata,
      });
    }
    await pool.query(
      `UPDATE "BillingUsageOutbox"
          SET "deliveredAt"=NOW(), "lastError"=NULL, "attempts"="attempts"+1, "updatedAt"=NOW()
        WHERE id=$1`,
      [row.id],
    );
    invalidateBillingSnapshot(row.orgId);
  } catch (error) {
    const attempts = row.attempts + 1;
    const delaySeconds = Math.min(300, 2 ** Math.min(attempts, 8));
    await pool.query(
      `UPDATE "BillingUsageOutbox"
          SET "attempts"=$2, "nextAttemptAt"=NOW()+make_interval(secs=>$3),
              "lastError"=$4, "updatedAt"=NOW()
        WHERE id=$1`,
      [
        row.id,
        attempts,
        delaySeconds,
        error instanceof Error ? error.message.slice(0, 500) : "usage forward failed",
      ],
    );
  }
}

export async function forwardPendingUsage(
  pool: Pool,
  config: BillingServiceConfig,
  limit = 100,
): Promise<number> {
  const rows = await pool.query<UsageOutboxRow>(
    `SELECT id, "orgId", "meterKey", quantity, "sourceType", "sourceId",
            "idempotencyKey", attempts, metadata
       FROM "BillingUsageOutbox"
      WHERE "deliveredAt" IS NULL AND "nextAttemptAt" <= NOW()
      ORDER BY "createdAt" LIMIT $1`,
    [Math.min(500, Math.max(1, limit))],
  );
  let forwarded = 0;
  for (const row of rows.rows) {
    await forwardUsageRow(pool, config, row);
    forwarded++;
  }
  return forwarded;
}

function numberValue(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function invoicePlanName(invoice: BillingInvoiceSummary): string {
  return invoice.lines[0]?.description ?? "KasiTek Growth";
}

export async function getBillingSummary(
  pool: Pool,
  orgId: string,
): Promise<Record<string, unknown>> {
  const config = serviceConfig();
  const load = () =>
    Promise.all([
      getBillingSnapshot(pool, config, orgId),
      serviceInvoices(config, orgId),
      serviceAccount(config, orgId),
    ]);
  let result: Awaited<ReturnType<typeof load>>;
  try {
    result = await load();
  } catch (error) {
    // A workspace's first summary creates the billing account lazily. The
    // account and invoice reads can lose that race, so retry once after the
    // account exists.
    if (!(error instanceof ApiError) || error.status !== 404) throw error;
    await ensureBillingAccount(pool, config, orgId);
    result = await load();
  }
  const [snapshot, invoices, account] = result;
  const features = CAPABILITIES.map((definition) => ({
    key: definition.key,
    name: definition.name,
    description: definition.description,
    enabled: snapshot.features[definition.key] === true,
  }));
  const meters = METERS.map((definition) => ({
    key: definition.key,
    name: definition.name,
    description: definition.description,
    used: numberValue(snapshot.meters[definition.key]?.used),
    limit:
      snapshot.meters[definition.key]?.limit == null
        ? null
        : numberValue(snapshot.meters[definition.key]!.limit),
  }));
  const usage: Record<string, number> = {};
  for (const [key, value] of Object.entries(snapshot.meters))
    usage[key] = numberValue(value.used);
  const limits: Record<string, number> = {};
  for (const [key, value] of Object.entries(snapshot.limits)) {
    if (typeof value === "number" || (typeof value === "string" && /^\d+$/.test(value)))
      limits[key] = numberValue(value);
  }
  const productDefinitions: Record<
    string,
    { name: string; description: string }
  > = {
    kasitek: {
      name: "KasiTek",
      description:
        "Unified subscription across Ripple, Nexus, Vessel, and Spectra.",
    },
    growth: {
      name: "Ripple",
      description:
        "Customer conversations, campaigns, content, bookings, and workspace agents.",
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
        const definition = productDefinitions[key] ?? {
          name: key,
          description: null,
        };
        const isPrimary = key === "kasitek" || key === "growth";
        return {
          key,
          name: definition.name,
          description: definition.description,
          hasAccess: isPrimary
            ? snapshot.access !== "none"
            : ["trialing", "active", "past_due", "grace"].includes(
                String(item.status ?? ""),
              ),
          state:
            isPrimary && snapshot.access === "none"
              ? "upgrade_required"
              : "enabled",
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
          usage: isPrimary ? usage : {},
          limits: isPrimary ? limits : {},
        };
      })
    : [
        {
          key: "kasitek",
          name: productDefinitions.kasitek!.name,
          description: productDefinitions.kasitek!.description,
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
          usage,
          limits,
        },
      ];
  const invoiceItems = invoices.map((invoice) => {
    const product = invoice.lines[0]?.product ?? "kasitek";
    return {
      id: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      productName: productDefinitions[product]?.name ?? product,
      planName: invoicePlanName(invoice),
      status: invoice.status,
      currency: invoice.currency,
      amountMinor: numberValue(invoice.totalMinor),
      taxMinor: numberValue(invoice.taxMinor),
      taxRateBps: invoice.taxRateBps,
      taxInclusive: invoice.taxInclusive,
      issuedAt: invoice.issuedAt,
      paidAt: invoice.paidAt,
    };
  });
  const payments = invoiceItems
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
    }));
  return {
    orgId,
    accountId: snapshot.accountId,
    features,
    effectiveFeatures: snapshot.effectiveFeatures ?? {},
    meters,
    products,
    manualGrants: [],
    payments,
    invoices: invoiceItems,
  };
}

export async function getConsoleBillingSummary(
  pool: Pool,
  orgId: string,
): Promise<Record<string, unknown>> {
  const config = serviceConfig();
  const summary = await getBillingSummary(pool, orgId);
  const meters = new Map<
    string,
    { key: string; product: string; name: string; used: number; limit: number | null }
  >();
  const addMeter = (
    product: string,
    key: string,
    used: number,
    limit: number | null,
  ) => {
    const id = `${product}:${key}`;
    const existing = meters.get(id);
    if (existing) {
      existing.used += used;
      if (existing.limit == null && limit != null) existing.limit = limit;
      return;
    }
    meters.set(id, { key, product, name: key, used, limit });
  };
  const growthMeters = Array.isArray(summary.meters)
    ? (summary.meters as Array<Record<string, unknown>>)
    : [];
  for (const meter of growthMeters) {
    addMeter(
      "growth",
      String(meter.key ?? ""),
      numberValue(meter.used),
      meter.limit == null ? null : numberValue(meter.limit),
    );
  }
  const meterErrors: Array<{ product: string; message: string }> = [];
  let activations: Array<Record<string, unknown>> = [];
  try {
    activations = await serviceActivations(config, orgId);
  } catch {
    meterErrors.push({ product: "products", message: "Product activations unavailable" });
  }
  for (const activation of activations) {
    const product = String(activation.product ?? "");
    if (!product || product === "growth" || activation.status !== "active") continue;
    const tenants = Array.isArray(activation.tenants)
      ? (activation.tenants as Array<Record<string, unknown>>)
      : [];
    for (const tenant of tenants) {
      const tenantId = typeof tenant.tenantId === "string" ? tenant.tenantId : "";
      if (!tenantId) continue;
      try {
        const snapshot = await getBillingSnapshot(
          pool,
          config,
          tenantId,
          false,
          product as BillingProduct,
        );
        for (const [key, value] of Object.entries(snapshot.meters)) {
          addMeter(
            product,
            key,
            numberValue(value.used),
            value.limit == null ? null : numberValue(value.limit),
          );
        }
      } catch {
        meterErrors.push({ product, message: "Product usage unavailable" });
      }
    }
  }
  return {
    ...summary,
    meters: [...meters.values()],
    meterErrors,
  };
}

export function mergeEntitlementValue(
  existing: unknown,
  next: unknown,
): unknown {
  if (typeof existing === "boolean" && typeof next === "boolean")
    return existing || next;
  if (typeof existing === "number" && typeof next === "number")
    return Math.max(existing, next);
  return next;
}

export function subscriptionGrantsAccess(status: string): boolean {
  return ["trialing", "active", "grace", "past_due"].includes(status);
}
