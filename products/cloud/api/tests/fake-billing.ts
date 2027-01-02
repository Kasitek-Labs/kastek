import type {
  BillingAccountEnsureInput,
  BillingAccountEnsureResult,
  BillingCheckoutInput,
  BillingCheckoutResult,
  BillingCheckoutVerification,
  BillingCountAdmissionInput,
  BillingCountAdmissionResult,
  BillingCountCommitInput,
  BillingCountCommitResult,
  BillingCountReleaseInput,
  BillingCountReleaseResult,
  BillingCreditPackCheckoutInput,
  BillingCreditPackCheckoutResult,
  BillingCreditPackSummary,
  BillingCreditReleaseResult,
  BillingCreditReservationInput,
  BillingCreditReservationResult,
  BillingCreditSettlementInput,
  BillingCreditSettlementResult,
  BillingCreditSummary,
  BillingEntitlementSnapshot,
  BillingInvoiceSummary,
  BillingPlanSummary,
  BillingProduct,
  BillingSeatAdmissionInput,
  BillingSeatAdmissionResult,
  BillingSeatReleaseInput,
  BillingSeatReleaseResult,
  BillingUsageEventInput,
  BillingUsageEventResult,
} from "@kasitek-labs/contracts";
import { billingSnapshotToken } from "@kasitek-labs/server-support/billing-authority";
import type { CloudBillingClient } from "../src/billing/client.js";
import { BillingRequestError } from "../src/billing/client.js";

export interface FakeTenantConfig {
  planKey?: string;
  planName?: string;
  access?: BillingEntitlementSnapshot["access"];
  creditsMicroUsd?: string;
  purchasedAvailableMicroUsd?: string;
  features?: Record<string, boolean>;
  limits?: Record<string, string | number | null>;
  meters?: Record<string, { used: string; limit: string | null }>;
  invoices?: BillingInvoiceSummary[];
}

interface FakeReservation {
  id: string;
  tenantId: string;
  amount: bigint;
  status: "reserved" | "settled" | "released";
  actual?: bigint;
  idempotencyKey: string;
}

interface FakeCountReservation {
  id: string;
  tenantId: string;
  meterKey: string;
  quantity: bigint;
  workspaceId: string | null;
  idempotencyKey: string;
  usageIdempotencyKey: string;
  status: "pending" | "committed" | "released";
  usageEventId: string | null;
  periodStart: string;
  periodEnd: string | null;
  metadata: Record<string, unknown>;
}

interface FakeTenant {
  accountId: string;
  product: BillingProduct;
  access: BillingEntitlementSnapshot["access"];
  plan: BillingEntitlementSnapshot["plan"];
  subscription: BillingEntitlementSnapshot["subscription"];
  features: Record<string, boolean>;
  limits: Record<string, string | number | null>;
  meters: Record<string, { used: string; limit: string | null }>;
  balance: bigint;
  reserved: bigint;
  purchasedAvailable: bigint;
  grants: unknown[];
  ledger: unknown[];
  invoices: BillingInvoiceSummary[];
  reservations: Map<string, FakeReservation>;
  revision: number;
}

export const FREE_PLAN: FakeTenantConfig = {
  planKey: "kasitek-free",
  planName: "Free",
  access: "active",
  creditsMicroUsd: "1000000",
  purchasedAvailableMicroUsd: "0",
  features: { "agents.feature.manage": true, "agents.feature.web_search": false },
  limits: {
    "limit.agent_count": 1,
    "limit.web_search_monthly": 0,
  },
  meters: {
    web_search: { used: "0", limit: "0" },
    agent_ai_cost: { used: "0", limit: null },
    agent_web_search_cost: { used: "0", limit: null },
  },
};

export const PAID_PLAN: FakeTenantConfig = {
  planKey: "kasitek-starter",
  planName: "Starter",
  access: "active",
  creditsMicroUsd: "10000000",
  purchasedAvailableMicroUsd: "0",
  features: { "agents.feature.manage": true, "agents.feature.web_search": true },
  limits: {
    "limit.agent_count": 3,
    "limit.web_search_monthly": 250,
  },
  meters: {
    web_search: { used: "0", limit: "250" },
    agent_ai_cost: { used: "0", limit: null },
    agent_web_search_cost: { used: "0", limit: null },
  },
};

export const SAMPLE_PLAN: BillingPlanSummary = {
  key: "kasitek-starter",
  name: "Starter",
  description: "Small teams launching agents, campaigns, client portals and evaluations.",
  product: "kasitek",
  version: 1,
  versionId: "plv_test_starter",
  status: "active",
  interval: "monthly",
  currency: "ZAR",
  amountMinor: "49900",
  taxInclusive: false,
  taxRateBps: 0,
  grossAmountMinor: "49900",
  creditsPerPeriod: "10000000",
  checkoutReady: true,
  effectiveFrom: new Date("2026-01-01T00:00:00.000Z").toISOString(),
  effectiveTo: null,
  notes: null,
  entitlements: [],
};

export const SAMPLE_PACKS: BillingCreditPackSummary[] = [
  {
    key: "kasitek-credits-10usd",
    product: "kasitek",
    name: "$10 AI credits",
    description: "Top up $10 of non-expiring AI credits usable across all KasiTek products.",
    currency: "ZAR",
    amountMinor: "24900",
    taxInclusive: false,
    taxRateBps: 0,
    grossAmountMinor: "24900",
    creditsMicroUsd: "10000000",
    expiresInDays: null,
    displayOrder: 10,
    active: true,
  },
];

export class FakeBillingClient implements CloudBillingClient {
  defaults: FakeTenantConfig = { ...FREE_PLAN };
  readonly tenants = new Map<string, FakeTenant>();
  readonly reservations = new Map<string, FakeReservation>();
  readonly idempotency = new Map<string, string>();
  readonly countReservations = new Map<string, FakeCountReservation>();
  private readonly snapshotSecret: string;
  private readonly seatHolders = new Map<
    string,
    { id: string; tenantId: string; identityKey: string; email: string | null; status: "active" | "released" }
  >();
  private readonly seatMemberships = new Map<
    string,
    {
      id: string;
      tenantId: string;
      membershipRef: string;
      seatHolderId: string;
      status: "active" | "pending" | "released";
      role: string | null;
    }
  >();
  readonly countUsageEvents: Array<{
    id: string;
    tenantId: string;
    meterKey: string;
    quantity: string;
    idempotencyKey: string;
    metadata: Record<string, unknown>;
  }> = [];
  readonly calls: Array<{ method: string; args: unknown }> = [];
  readonly usageCalls: Array<Omit<BillingUsageEventInput, "product">> = [];
  readonly usageSummaryValue: Record<string, unknown> = {
    creditsUsed: "0",
    breakdown: [
      { meterKey: "agent_ai_cost", creditsUsed: "0", operations: "0" },
      { meterKey: "agent_web_search_cost", creditsUsed: "0", operations: "0" },
    ],
  };
  plansList: BillingPlanSummary[] = [SAMPLE_PLAN];
  packsList: BillingCreditPackSummary[] = [...SAMPLE_PACKS];
  failNext: Error | null = null;
  private counter = 0;

  constructor(snapshotSecret = "c".repeat(64)) {
    this.snapshotSecret = snapshotSecret;
  }

  seed(tenantId: string, config: FakeTenantConfig = FREE_PLAN): void {
    const merged: FakeTenantConfig = { ...this.defaults, ...config };
    const planKey = merged.planKey ?? "kasitek-free";
    const access = merged.access ?? "active";
    const balance = BigInt(merged.creditsMicroUsd ?? "1000000");
    const purchased = BigInt(merged.purchasedAvailableMicroUsd ?? "0");
    const features = {
      "agents.feature.manage": true,
      "agents.feature.web_search": false,
      ...(merged.features ?? {}),
    };
    const limits = { ...(merged.limits ?? {}) };
    const meters = {
      web_search: { used: "0", limit: "0" },
      ...(merged.meters ?? {}),
    };
    const subscription =
      planKey === "kasitek-free"
        ? null
        : {
            id: `sub_${this.counter++}`,
            product: "kasitek" as const,
            planKey,
            planName: merged.planName ?? "Starter",
            planVersion: 1,
            status: "active" as const,
            currentPeriodStart: new Date().toISOString(),
            currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000).toISOString(),
            trialEndsAt: null,
            graceEndsAt: null,
            cancelAtPeriodEnd: false,
            provider: "paystack",
          };
    const tenant: FakeTenant = {
      accountId: `acct_${tenantId}`,
      product: "agents",
      access,
      plan: { key: planKey, name: merged.planName ?? (planKey === "kasitek-free" ? "Free" : "Starter"), version: 1 },
      subscription,
      features,
      limits,
      meters,
      balance,
      reserved: 0n,
      purchasedAvailable: purchased,
      grants: [
        {
          id: `grt_${tenantId}`,
          source: purchased > 0n ? "PURCHASE" : planKey === "kasitek-free" ? "PROMOTION" : "PLAN",
          amount: balance.toString(),
          remainingAmount: balance.toString(),
        },
      ],
      ledger: [],
      invoices: merged.invoices ?? [],
      reservations: new Map(),
      revision: 1,
    };
    this.tenants.set(tenantId, tenant);
  }

  configure(tenantId: string, config: FakeTenantConfig): void {
    this.seed(tenantId, config);
  }

  /** Forces an account (and default plan) to exist without requiring a 404 retry. */
  ensureTenant(tenantId: string): FakeTenant {
    let tenant = this.tenants.get(tenantId);
    if (!tenant) {
      this.seed(tenantId, this.defaults);
      tenant = this.tenants.get(tenantId)!;
    }
    return tenant;
  }

  private creditSummary(tenant: FakeTenant): BillingCreditSummary {
    const available = tenant.balance - tenant.reserved > 0n ? tenant.balance - tenant.reserved : 0n;
    return {
      balance: tenant.balance.toString(),
      reserved: tenant.reserved.toString(),
      available: available.toString(),
      currency: "USD",
      expiringAvailable: tenant.purchasedAvailable >= available ? available.toString() : (available - tenant.purchasedAvailable).toString(),
      purchasedAvailable:
        tenant.purchasedAvailable > available ? available.toString() : tenant.purchasedAvailable.toString(),
      totalAvailable: available.toString(),
    };
  }

  private snapshotFor(tenantId: string, tenant: FakeTenant): BillingEntitlementSnapshot {
    const issuedAt = new Date();
    return {
      version: 1,
      accountId: tenant.accountId,
      product: "agents",
      tenantId,
      revision: String(tenant.revision),
      access: tenant.access,
      plan: tenant.plan,
      subscription: tenant.subscription,
      features: { ...tenant.features },
      limits: { ...tenant.limits },
      meters: structuredClone(tenant.meters),
      credits: this.creditSummary(tenant),
      issuedAt: issuedAt.toISOString(),
      expiresAt: new Date(issuedAt.getTime() + 60_000).toISOString(),
    };
  }

  private maybeFail(): void {
    if (this.failNext) {
      const error = this.failNext;
      this.failNext = null;
      throw error;
    }
  }

  async snapshot(tenantId: string): Promise<BillingEntitlementSnapshot> {
    return (await this.signedSnapshot(tenantId)).snapshot;
  }

  async signedSnapshot(
    tenantId: string,
  ): Promise<{ snapshot: BillingEntitlementSnapshot; token: string }> {
    this.calls.push({ method: "snapshot", args: { tenantId } });
    this.maybeFail();
    const tenant = this.tenants.get(tenantId);
    if (!tenant)
      throw new BillingRequestError(404, "Billing account is not linked for this tenant");
    const snapshot = this.snapshotFor(tenantId, tenant);
    return {
      snapshot,
      token: billingSnapshotToken(snapshot, this.snapshotSecret),
    };
  }

  invalidate(): void {}

  async admitSeat(
    input: Omit<BillingSeatAdmissionInput, "product">,
  ): Promise<BillingSeatAdmissionResult> {
    this.calls.push({ method: "admitSeat", args: input });
    this.maybeFail();
    const tenant = this.tenants.get(input.tenantId);
    if (!tenant)
      throw new BillingRequestError(404, "Billing account is not linked for this tenant");
    const identityKey = input.identity.issuer && input.identity.subject
      ? `ory:${input.identity.issuer}:${input.identity.subject}`
      : `email:${String(input.identity.email ?? "").trim().toLowerCase()}`;
    const membershipKey = `${input.tenantId}:${input.membershipRef}`;
    const existingMembership = this.seatMemberships.get(membershipKey);
    let holder = [...this.seatHolders.values()].find(
      (entry) => entry.tenantId === input.tenantId && entry.identityKey === identityKey,
    );
    const used = () =>
      [...this.seatHolders.values()].filter(
        (entry) => entry.tenantId === input.tenantId && entry.status === "active",
      ).length;
    const rawLimit = tenant.limits["platform.limit.seats"];
    const limit =
      rawLimit == null
        ? null
        : (() => {
            const parsed = Number(rawLimit);
            return Number.isFinite(parsed) && parsed >= 0 ? Math.trunc(parsed) : 0;
          })();
    if (!holder) {
      if (limit !== null && used() >= limit) {
        return {
          admitted: false,
          replayed: false,
          seatId: null,
          identityKey,
          membershipId: null,
          status: null,
          limit: String(limit),
          used: String(used()),
          remaining: "0",
          rejectionReason: "limit_exceeded",
        };
      }
      holder = {
        id: `seat_fake_${++this.counter}`,
        tenantId: input.tenantId,
        identityKey,
        email: input.identity.email ?? null,
        status: "active",
      };
      this.seatHolders.set(holder.id, holder);
    } else if (holder.status === "released") {
      if (limit !== null && used() >= limit) {
        return {
          admitted: false,
          replayed: false,
          seatId: null,
          identityKey,
          membershipId: null,
          status: null,
          limit: String(limit),
          used: String(used()),
          remaining: "0",
          rejectionReason: "limit_exceeded",
        };
      }
      holder.status = "active";
    }
    const membership = existingMembership ?? {
      id: `smem_fake_${++this.counter}`,
      tenantId: input.tenantId,
      membershipRef: input.membershipRef,
      seatHolderId: holder.id,
      status: input.status,
      role: input.role ?? null,
    };
    membership.status = input.status;
    membership.role = input.role ?? null;
    this.seatMemberships.set(membershipKey, membership);
    return {
      admitted: true,
      replayed: Boolean(existingMembership && existingMembership.status === input.status),
      seatId: holder.id,
      identityKey,
      membershipId: membership.id,
      status: membership.status,
      limit: limit === null ? null : String(limit),
      used: String(used()),
      remaining: limit === null ? null : String(Math.max(0, limit - used())),
      rejectionReason: null,
    };
  }

  async releaseSeat(
    input: Omit<BillingSeatReleaseInput, "product">,
  ): Promise<BillingSeatReleaseResult> {
    this.calls.push({ method: "releaseSeat", args: input });
    this.maybeFail();
    const tenant = this.tenants.get(input.tenantId);
    if (!tenant)
      throw new BillingRequestError(404, "Billing account is not linked for this tenant");
    const membershipKey = `${input.tenantId}:${input.membershipRef}`;
    const membership = this.seatMemberships.get(membershipKey);
    const rawLimit = tenant.limits["platform.limit.seats"];
    const limit =
      rawLimit == null
        ? null
        : (() => {
            const parsed = Number(rawLimit);
            return Number.isFinite(parsed) && parsed >= 0 ? Math.trunc(parsed) : 0;
          })();
    const used = () =>
      [...this.seatHolders.values()].filter(
        (entry) => entry.tenantId === input.tenantId && entry.status === "active",
      ).length;
    if (!membership || membership.status === "released") {
      return {
        released: false,
        replayed: true,
        seatId: membership?.seatHolderId ?? null,
        membershipId: membership?.id ?? null,
        membershipStatus: "released",
        seatReleased: false,
        limit: limit === null ? null : String(limit),
        used: String(used()),
        remaining: limit === null ? null : String(Math.max(0, limit - used())),
      };
    }
    membership.status = "released";
    const holder = this.seatHolders.get(membership.seatHolderId);
    const stillActive = [...this.seatMemberships.values()].some(
      (entry) =>
        entry.seatHolderId === membership.seatHolderId &&
        entry.status !== "released",
    );
    let seatReleased = false;
    if (holder && !stillActive) {
      holder.status = "released";
      seatReleased = true;
    }
    return {
      released: true,
      replayed: false,
      seatId: membership.seatHolderId,
      membershipId: membership.id,
      membershipStatus: "released",
      seatReleased,
      limit: limit === null ? null : String(limit),
      used: String(used()),
      remaining: limit === null ? null : String(Math.max(0, limit - used())),
    };
  }

  async ensureAccount(
    input: Omit<BillingAccountEnsureInput, "product">,
  ): Promise<BillingAccountEnsureResult> {
    this.calls.push({ method: "ensureAccount", args: input });
    this.maybeFail();
    const existing = this.tenants.get(input.tenantId);
    if (!existing) this.seed(input.tenantId, this.defaults);
    const tenant = this.tenants.get(input.tenantId)!;
    return {
      accountId: tenant.accountId,
      product: "agents",
      tenantId: input.tenantId,
      revision: String(tenant.revision),
    };
  }

  async checkout(input: Omit<BillingCheckoutInput, "product">): Promise<BillingCheckoutResult> {
    this.calls.push({ method: "checkout", args: input });
    this.maybeFail();
    this.ensureTenant(input.tenantId);
    const reference = `ks_test_sub_${++this.counter}`;
    return {
      reference,
      authorizationUrl: `https://pay.example/subscription/${reference}`,
      planKey: input.planKey,
      reused: false,
    };
  }

  async checkoutCreditPack(
    input: Omit<BillingCreditPackCheckoutInput, "product">,
  ): Promise<BillingCreditPackCheckoutResult> {
    this.calls.push({ method: "checkoutCreditPack", args: input });
    this.maybeFail();
    this.ensureTenant(input.tenantId);
    const reference = `ks_test_pack_${++this.counter}`;
    return {
      reference,
      authorizationUrl: `https://pay.example/pack/${reference}`,
      packKey: input.packKey,
      reused: false,
    };
  }

  async verifyCheckout(tenantId: string, reference: string): Promise<BillingCheckoutVerification> {
    this.calls.push({ method: "verifyCheckout", args: { tenantId, reference } });
    this.maybeFail();
    this.ensureTenant(tenantId);
    return {
      reference,
      status: "completed",
      subscriptionId: null,
      invoiceId: "inv_test_pack",
      kind: "credit_pack",
      creditPackKey: "kasitek-credits-10usd",
      creditsGrantedMicroUsd: "10000000",
    };
  }

  async cancelSubscription(
    tenantId: string,
    subscriptionId: string,
  ): Promise<{ canceled: boolean; cancelAtPeriodEnd: boolean }> {
    this.calls.push({ method: "cancelSubscription", args: { tenantId, subscriptionId } });
    this.maybeFail();
    return { canceled: true, cancelAtPeriodEnd: true };
  }

  async reactivateSubscription(
    tenantId: string,
    subscriptionId: string,
  ): Promise<{ reactivated: boolean }> {
    this.calls.push({ method: "reactivateSubscription", args: { tenantId, subscriptionId } });
    this.maybeFail();
    return { reactivated: true };
  }

  async plans(): Promise<BillingPlanSummary[]> {
    this.calls.push({ method: "plans", args: {} });
    this.maybeFail();
    return structuredClone(this.plansList);
  }

  async invoices(tenantId: string): Promise<BillingInvoiceSummary[]> {
    this.calls.push({ method: "invoices", args: { tenantId } });
    this.maybeFail();
    return structuredClone(this.tenants.get(tenantId)?.invoices ?? []);
  }

  async credits(tenantId: string): Promise<{
    credits: BillingCreditSummary;
    ledger: unknown[];
    grants: unknown[];
  }> {
    this.calls.push({ method: "credits", args: { tenantId } });
    this.maybeFail();
    const tenant = this.tenants.get(tenantId);
    if (!tenant) throw new BillingRequestError(404, "Billing account is not linked for this tenant");
    return {
      credits: this.creditSummary(tenant),
      ledger: structuredClone(tenant.ledger),
      grants: structuredClone(tenant.grants),
    };
  }

  async usageSummary(tenantId: string): Promise<Record<string, unknown>> {
    this.calls.push({ method: "usageSummary", args: { tenantId } });
    this.maybeFail();
    return structuredClone(this.usageSummaryValue);
  }

  async usage(
    input: Omit<BillingUsageEventInput, "product">,
  ): Promise<BillingUsageEventResult> {
    this.usageCalls.push(input);
    this.calls.push({ method: "usage", args: input });
    this.maybeFail();
    const tenant = this.ensureTenant(input.tenantId);
    return {
      accepted: true,
      duplicate: false,
      creditsCharged: "0",
      balance: this.creditSummary(tenant).balance,
      shortfall: "0",
    };
  }

  async creditPacks(): Promise<BillingCreditPackSummary[]> {
    this.calls.push({ method: "creditPacks", args: {} });
    this.maybeFail();
    return structuredClone(this.packsList);
  }

  async reserveCredits(
    input: BillingCreditReservationInput,
  ): Promise<BillingCreditReservationResult> {
    this.calls.push({ method: "reserveCredits", args: input });
    this.maybeFail();
    const tenant = this.tenants.get(input.tenantId);
    if (!tenant) throw new BillingRequestError(404, "Billing account is not linked for this tenant");
    const existingId = this.idempotency.get(input.idempotencyKey);
    if (existingId) {
      const existing = this.reservations.get(existingId)!;
      return {
        reserved: existing.status === "reserved",
        replayed: true,
        reservationId: existing.id,
        status: existing.status,
        reservedMicroUsd: existing.amount.toString(),
        availableMicroUsd: this.creditSummary(tenant).available,
        requiredMicroUsd: input.amountMicroUsd,
      };
    }
    const amount = BigInt(input.amountMicroUsd);
    const available = tenant.balance - tenant.reserved > 0n ? tenant.balance - tenant.reserved : 0n;
    if (amount > available) {
      return {
        reserved: false,
        replayed: false,
        reservationId: null,
        status: null,
        reservedMicroUsd: "0",
        availableMicroUsd: available.toString(),
        requiredMicroUsd: amount.toString(),
      };
    }
    const id = `crr_fake_${++this.counter}`;
    const reservation: FakeReservation = {
      id,
      tenantId: input.tenantId,
      amount,
      status: "reserved",
      idempotencyKey: input.idempotencyKey,
    };
    tenant.reservations.set(id, reservation);
    this.reservations.set(id, reservation);
    this.idempotency.set(input.idempotencyKey, id);
    tenant.reserved += amount;
    tenant.revision += 1;
    return {
      reserved: true,
      replayed: false,
      reservationId: id,
      status: "reserved",
      reservedMicroUsd: amount.toString(),
      availableMicroUsd: this.creditSummary(tenant).available,
      requiredMicroUsd: amount.toString(),
    };
  }

  async settleCreditReservation(
    reservationId: string,
    input: BillingCreditSettlementInput,
  ): Promise<BillingCreditSettlementResult> {
    this.calls.push({ method: "settleCreditReservation", args: { reservationId, ...input } });
    this.maybeFail();
    const reservation = this.reservations.get(reservationId);
    if (!reservation) throw new BillingRequestError(404, "Credit reservation not found");
    const tenant = this.tenants.get(reservation.tenantId)!;
    if (reservation.status === "settled") {
      return {
        settled: true,
        replayed: true,
        reservationId,
        status: "settled",
        chargedMicroUsd: (reservation.actual ?? 0n).toString(),
        shortfallMicroUsd: "0",
        balance: tenant.balance.toString(),
        ledgerId: `crl_${reservationId}`,
      };
    }
    if (reservation.status !== "reserved")
      throw new BillingRequestError(409, "Reservation is no longer active");
    reservation.status = "settled";
    const actual = BigInt(input.actualMicroUsd);
    reservation.actual = actual;
    tenant.reserved -= reservation.amount;
    const available = tenant.balance > 0n ? tenant.balance : 0n;
    const charged = actual < available ? actual : available;
    const shortfall = actual - charged;
    tenant.balance -= charged;
    tenant.revision += 1;
    tenant.ledger.push({
      id: `crl_${reservationId}`,
      type: "debit",
      amount: (-charged).toString(),
      meterKey: input.meterKey ?? null,
      reference: input.reference ?? null,
    });
    if (input.meterKey) {
      tenant.meters[input.meterKey] = {
        used: (BigInt(tenant.meters[input.meterKey]?.used ?? "0") + actual).toString(),
        limit: tenant.meters[input.meterKey]?.limit ?? null,
      };
    }
    return {
      settled: true,
      replayed: false,
      reservationId,
      status: "settled",
      chargedMicroUsd: charged.toString(),
      shortfallMicroUsd: shortfall.toString(),
      balance: tenant.balance.toString(),
      ledgerId: `crl_${reservationId}`,
    };
  }

  async releaseCreditReservation(
    reservationId: string,
    input: { tenantId: string; reason?: string },
  ): Promise<BillingCreditReleaseResult> {
    this.calls.push({ method: "releaseCreditReservation", args: { reservationId, ...input } });
    this.maybeFail();
    const reservation = this.reservations.get(reservationId);
    if (!reservation) throw new BillingRequestError(404, "Credit reservation not found");
    const tenant = this.tenants.get(reservation.tenantId)!;
    if (reservation.status === "released") {
      return { released: true, replayed: true, reservationId, status: "released" };
    }
    if (reservation.status !== "reserved")
      throw new BillingRequestError(409, "Reservation is no longer active");
    reservation.status = "released";
    tenant.reserved -= reservation.amount;
    tenant.revision += 1;
    return { released: true, replayed: false, reservationId, status: "released" };
  }

  private countLimit(tenant: FakeTenant, meterKey: string): bigint | null {
    const limitKey =
      meterKey === "web_search" ? "limit.web_search_monthly" : `limit.${meterKey}`;
    const raw = tenant.limits[limitKey];
    if (raw === null || raw === undefined) return null;
    const parsed = typeof raw === "number" ? raw : Number(String(raw).trim());
    if (!Number.isFinite(parsed) || parsed < 0) return 0n;
    return BigInt(Math.trunc(parsed));
  }

  private countTotals(
    tenantId: string,
    tenant: FakeTenant,
    meterKey: string,
  ): { used: bigint; pending: bigint; limit: bigint | null } {
    const used = BigInt(tenant.meters[meterKey]?.used ?? "0");
    let pending = 0n;
    for (const reservation of this.countReservations.values()) {
      if (
        reservation.tenantId === tenantId &&
        reservation.meterKey === meterKey &&
        reservation.status === "pending"
      ) {
        pending += reservation.quantity;
      }
    }
    return { used, pending, limit: this.countLimit(tenant, meterKey) };
  }

  private countAdmissionResult(
    reservation: FakeCountReservation,
    tenant: FakeTenant,
    replayed: boolean,
  ): BillingCountAdmissionResult {
    const totals = this.countTotals(reservation.tenantId, tenant, reservation.meterKey);
    const remaining =
      totals.limit === null
        ? null
        : totals.limit > totals.used + totals.pending
          ? (totals.limit - totals.used - totals.pending).toString()
          : "0";
    return {
      admitted: reservation.status !== "released",
      replayed,
      reservationId: reservation.id,
      status: reservation.status,
      meterKey: reservation.meterKey,
      quantity: reservation.quantity.toString(),
      limit: totals.limit === null ? null : totals.limit.toString(),
      used: totals.used.toString(),
      pending: totals.pending.toString(),
      remaining,
      periodStart: reservation.periodStart,
      periodEnd: reservation.periodEnd,
      rejectionReason: null,
    };
  }

  async reserveCount(
    input: Omit<BillingCountAdmissionInput, "product">,
  ): Promise<BillingCountAdmissionResult> {
    this.calls.push({ method: "reserveCount", args: input });
    this.maybeFail();
    const tenant = this.ensureTenant(input.tenantId);
    const existing = this.countReservations.get(input.idempotencyKey);
    if (existing) {
      const usageIdempotencyKey = input.usageIdempotencyKey ?? input.idempotencyKey;
      if (
        existing.tenantId !== input.tenantId ||
        existing.meterKey !== input.meterKey ||
        existing.quantity !== BigInt(input.quantity) ||
        existing.workspaceId !== (input.workspaceId ?? null) ||
        existing.usageIdempotencyKey !== usageIdempotencyKey
      ) {
        throw new BillingRequestError(
          409,
          "Count reservation idempotency key is already used with different details",
        );
      }
      return this.countAdmissionResult(existing, tenant, true);
    }
    const quantity = BigInt(input.quantity);
    const totals = this.countTotals(input.tenantId, tenant, input.meterKey);
    if (totals.limit !== null && totals.used + totals.pending + quantity > totals.limit) {
      return {
        admitted: false,
        replayed: false,
        reservationId: null,
        status: null,
        meterKey: input.meterKey,
        quantity: quantity.toString(),
        limit: totals.limit.toString(),
        used: totals.used.toString(),
        pending: totals.pending.toString(),
        remaining:
          totals.limit > totals.used + totals.pending
            ? (totals.limit - totals.used - totals.pending).toString()
            : "0",
        periodStart: new Date().toISOString(),
        periodEnd: null,
        rejectionReason: "limit_exceeded",
      };
    }
    const periodStart = new Date().toISOString();
    const reservation: FakeCountReservation = {
      id: `cnt_fake_${++this.counter}`,
      tenantId: input.tenantId,
      meterKey: input.meterKey,
      quantity,
      workspaceId: input.workspaceId ?? null,
      idempotencyKey: input.idempotencyKey,
      usageIdempotencyKey: input.usageIdempotencyKey ?? input.idempotencyKey,
      status: "pending",
      usageEventId: null,
      periodStart,
      periodEnd: null,
      metadata: structuredClone(input.metadata ?? {}),
    };
    this.countReservations.set(input.idempotencyKey, reservation);
    return this.countAdmissionResult(reservation, tenant, false);
  }

  async commitCount(
    input: Omit<BillingCountCommitInput, "product">,
  ): Promise<BillingCountCommitResult> {
    this.calls.push({ method: "commitCount", args: input });
    this.maybeFail();
    const reservation = this.countReservations.get(input.idempotencyKey);
    if (!reservation) throw new BillingRequestError(404, "Count reservation not found");
    if (reservation.tenantId !== input.tenantId) {
      throw new BillingRequestError(409, "Count reservation belongs to another tenant");
    }
    if (input.meterKey && reservation.meterKey !== input.meterKey) {
      throw new BillingRequestError(409, "Count reservation belongs to another meter");
    }
    if (input.workspaceId != null && reservation.workspaceId !== input.workspaceId) {
      throw new BillingRequestError(409, "Count reservation belongs to another workspace");
    }
    if (input.quantity != null && reservation.quantity !== BigInt(input.quantity)) {
      throw new BillingRequestError(409, "Count reservation was admitted for another quantity");
    }
    const tenant = this.ensureTenant(input.tenantId);
    if (reservation.status === "released") {
      throw new BillingRequestError(409, "Count reservation was released and cannot be committed");
    }
    const replayed = reservation.status === "committed";
    if (!replayed) {
      const usageEventId = `use_fake_${++this.counter}`;
      reservation.status = "committed";
      reservation.usageEventId = usageEventId;
      this.countUsageEvents.push({
        id: usageEventId,
        tenantId: reservation.tenantId,
        meterKey: reservation.meterKey,
        quantity: reservation.quantity.toString(),
        idempotencyKey: reservation.usageIdempotencyKey,
        metadata: {
          ...reservation.metadata,
          ...(input.metadata ?? {}),
        },
      });
      const current = tenant.meters[reservation.meterKey];
      tenant.meters[reservation.meterKey] = {
        used: (BigInt(current?.used ?? "0") + reservation.quantity).toString(),
        limit: current?.limit ?? null,
      };
      tenant.revision += 1;
    }
    const totals = this.countTotals(reservation.tenantId, tenant, reservation.meterKey);
    return {
      committed: true,
      replayed,
      reservationId: reservation.id,
      status: "committed",
      meterKey: reservation.meterKey,
      quantity: reservation.quantity.toString(),
      usageEventId: reservation.usageEventId,
      usageIdempotencyKey: reservation.usageIdempotencyKey,
      limit: totals.limit === null ? null : totals.limit.toString(),
      used: totals.used.toString(),
      pending: totals.pending.toString(),
      remaining:
        totals.limit === null
          ? null
          : totals.limit > totals.used + totals.pending
            ? (totals.limit - totals.used - totals.pending).toString()
            : "0",
      periodStart: reservation.periodStart,
      periodEnd: reservation.periodEnd,
    };
  }

  async releaseCount(
    input: Omit<BillingCountReleaseInput, "product">,
  ): Promise<BillingCountReleaseResult> {
    this.calls.push({ method: "releaseCount", args: input });
    this.maybeFail();
    const reservation = this.countReservations.get(input.idempotencyKey);
    if (!reservation) throw new BillingRequestError(404, "Count reservation not found");
    if (reservation.tenantId !== input.tenantId) {
      throw new BillingRequestError(409, "Count reservation belongs to another tenant");
    }
    if (reservation.status === "released") {
      return {
        released: true,
        replayed: true,
        reservationId: reservation.id,
        status: "released",
      };
    }
    if (reservation.status === "committed") {
      throw new BillingRequestError(409, "Count reservation is committed and cannot be released");
    }
    reservation.status = "released";
    return {
      released: true,
      replayed: false,
      reservationId: reservation.id,
      status: "released",
    };
  }

  /** Returns all reservations for a tenant in creation order. */
  reservationsFor(tenantId: string): FakeReservation[] {
    const map = this.tenants.get(tenantId)?.reservations;
    return map ? [...map.values()] : [];
  }

  callsOf(method: string): Array<Record<string, unknown>> {
    return this.calls
      .filter((entry) => entry.method === method)
      .map((entry) => entry.args as Record<string, unknown>);
  }
}
