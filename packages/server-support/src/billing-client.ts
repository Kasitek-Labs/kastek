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
  BillingInvoicePdf,
  BillingInvoiceResendResult,
  BillingInvoiceSummary,
  BillingPlanSummary,
  BillingProduct,
  BillingProductActivation,
  BillingSeatAdmissionInput,
  BillingSeatAdmissionResult,
  BillingSeatReleaseInput,
  BillingSeatReleaseResult,
  BillingSeatSummary,
  BillingSpendCap,
  BillingUsageEventInput,
  BillingUsageEventResult,
} from "@kasitek-labs/contracts";
import {
  BILLING_AUTHORITY_HEADER,
  createBillingAuthority,
  parseBillingSnapshotToken,
} from "./billing-authority.js";

export interface BillingClientConfig {
  url: string;
  secret: string;
  snapshotSecret: string;
  product: BillingProduct;
  timeoutMs?: number;
}

interface CacheEntry {
  snapshot: BillingEntitlementSnapshot;
  token: string;
  expiresAt: number;
}

export class BillingRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "BillingRequestError";
  }
}

export class BillingClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly cache = new Map<string, CacheEntry>();

  constructor(private readonly config: BillingClientConfig) {
    if (Buffer.byteLength(config.secret) < 32)
      throw new Error("BILLING_SERVICE_SECRET requires at least 32 bytes");
    if (Buffer.byteLength(config.snapshotSecret) < 32)
      throw new Error("BILLING_SNAPSHOT_SECRET requires at least 32 bytes");
    this.baseUrl = config.url.replace(/\/+$/, "");
    this.timeoutMs = config.timeoutMs ?? 3_000;
  }

  static fromEnvironment(
    product: BillingProduct,
    env: NodeJS.ProcessEnv = process.env,
  ): BillingClient | null {
    const url = env.BILLING_SERVICE_URL?.trim();
    const secret = env.BILLING_SERVICE_SECRET?.trim();
    const snapshotSecret = env.BILLING_SNAPSHOT_SECRET?.trim();
    if (!url || !secret || !snapshotSecret) return null;
    return new BillingClient({
      url,
      secret,
      snapshotSecret,
      product,
      timeoutMs: Number(env.BILLING_SERVICE_TIMEOUT_MS ?? 3000),
    });
  }

  private async request(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<Response> {
    const raw = body === undefined ? "" : JSON.stringify(body);
    const authority = createBillingAuthority({
      secret: this.config.secret,
      product: this.config.product,
      method,
      path,
      body: raw,
    });
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          ...(body === undefined ? {} : { "content-type": "application/json" }),
          [BILLING_AUTHORITY_HEADER]: authority,
        },
        body: body === undefined ? undefined : raw,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      throw new Error("Billing service is unavailable");
    }
    return response;
  }

  private async json<T>(response: Response): Promise<T> {
    const payload = (await response.json().catch(() => null)) as
      | { error?: string }
      | null;
    if (!response.ok)
      throw new BillingRequestError(
        response.status,
        payload?.error ?? `Billing request failed (${response.status})`,
      );
    return payload as T;
  }

  async ensureAccount(
    input: Omit<BillingAccountEnsureInput, "product">,
  ): Promise<BillingAccountEnsureResult> {
    const result = await this.json<BillingAccountEnsureResult>(
      await this.request("POST", "/internal/accounts/ensure", {
        ...input,
        product: this.config.product,
      }),
    );
    this.cache.delete(input.tenantId);
    return result;
  }

  async signedSnapshot(
    tenantId: string,
    force = false,
  ): Promise<{ snapshot: BillingEntitlementSnapshot; token: string }> {
    const cached = this.cache.get(tenantId);
    if (!force && cached && cached.expiresAt > Date.now())
      return { snapshot: cached.snapshot, token: cached.token };
    let response = await this.request(
      "GET",
      `/internal/entitlements?product=${this.config.product}&tenantId=${encodeURIComponent(tenantId)}`,
    );
    if (response.status === 404) {
      throw new BillingRequestError(
        404,
        "Billing account is not linked for this tenant",
      );
    }
    const body = await this.json<{
      snapshot: BillingEntitlementSnapshot;
      token: string;
    }>(response);
    const snapshot = parseBillingSnapshotToken(
      body.token,
      this.config.snapshotSecret,
    );
    if (
      snapshot.accountId !== body.snapshot.accountId ||
      snapshot.tenantId !== tenantId ||
      snapshot.product !== this.config.product
    )
      throw new Error("Billing snapshot identity mismatch");
    this.cache.set(tenantId, {
      snapshot,
      token: body.token,
      expiresAt: Math.min(Date.parse(snapshot.expiresAt), Date.now() + 60_000),
    });
    return { snapshot, token: body.token };
  }

  async snapshot(tenantId: string, force = false): Promise<BillingEntitlementSnapshot> {
    return (await this.signedSnapshot(tenantId, force)).snapshot;
  }

  invalidate(tenantId: string): void {
    this.cache.delete(tenantId);
  }

  async usage(
    input: Omit<BillingUsageEventInput, "product">,
  ): Promise<BillingUsageEventResult> {
    const result = await this.json<BillingUsageEventResult>(
      await this.request("POST", "/internal/usage", {
        ...input,
        product: this.config.product,
      }),
    );
    this.cache.delete(input.tenantId);
    return result;
  }

  async reserveCount(
    input: Omit<BillingCountAdmissionInput, "product">,
  ): Promise<BillingCountAdmissionResult> {
    return this.json<BillingCountAdmissionResult>(
      await this.request("POST", "/internal/counts/reserve", {
        ...input,
        product: this.config.product,
      }),
    );
  }

  async commitCount(
    input: Omit<BillingCountCommitInput, "product">,
  ): Promise<BillingCountCommitResult> {
    const result = await this.json<BillingCountCommitResult>(
      await this.request("POST", "/internal/counts/commit", {
        ...input,
        product: this.config.product,
      }),
    );
    this.cache.delete(input.tenantId);
    return result;
  }

  async releaseCount(
    input: Omit<BillingCountReleaseInput, "product">,
  ): Promise<BillingCountReleaseResult> {
    return this.json<BillingCountReleaseResult>(
      await this.request("POST", "/internal/counts/release", {
        ...input,
        product: this.config.product,
      }),
    );
  }

  async admitSeat(
    input: Omit<BillingSeatAdmissionInput, "product">,
  ): Promise<BillingSeatAdmissionResult> {
    const result = await this.json<BillingSeatAdmissionResult>(
      await this.request("POST", "/internal/seats/admit", {
        ...input,
        product: this.config.product,
      }),
    );
    if (result.admitted) this.cache.delete(input.tenantId);
    return result;
  }

  async releaseSeat(
    input: Omit<BillingSeatReleaseInput, "product">,
  ): Promise<BillingSeatReleaseResult> {
    const result = await this.json<BillingSeatReleaseResult>(
      await this.request("POST", "/internal/seats/release", {
        ...input,
        product: this.config.product,
      }),
    );
    this.cache.delete(input.tenantId);
    return result;
  }

  async seats(tenantId: string): Promise<BillingSeatSummary> {
    return this.json<BillingSeatSummary>(
      await this.request(
        "GET",
        `/internal/seats?product=${encodeURIComponent(this.config.product)}&tenantId=${encodeURIComponent(tenantId)}`,
      ),
    );
  }

  async grantCredits(input: {
    tenantId: string;
    source: "TRIAL" | "PROMOTION" | "MIGRATION";
    amount: string;
    endsAt?: string | null;
    reference?: string | null;
    idempotencyKey: string;
    metadata?: Record<string, unknown>;
  }): Promise<{ grantId: string; balance: string; replayed: boolean }> {
    const result = await this.json<{
      grantId: string;
      balance: string;
      replayed: boolean;
    }>(
      await this.request("POST", "/internal/credits/grant", {
        ...input,
        product: this.config.product,
      }),
    );
    this.cache.delete(input.tenantId);
    return result;
  }

  async revokeCredits(input: {
    tenantId: string;
    grantId: string;
    reason: string;
    idempotencyKey: string;
  }): Promise<{ revoked: string; balance: string }> {
    const result = await this.json<{ revoked: string; balance: string }>(
      await this.request("POST", "/internal/credits/revoke", {
        ...input,
        product: this.config.product,
      }),
    );
    this.cache.delete(input.tenantId);
    return result;
  }

  async checkout(
    input: Omit<BillingCheckoutInput, "product">,
  ): Promise<BillingCheckoutResult> {
    return this.json<BillingCheckoutResult>(
      await this.request("POST", "/internal/checkout", {
        ...input,
        product: this.config.product,
      }),
    );
  }

  async verifyCheckout(
    tenantId: string,
    reference: string,
  ): Promise<BillingCheckoutVerification> {
    const result = await this.json<BillingCheckoutVerification>(
      await this.request(
        "POST",
        `/internal/checkout/${encodeURIComponent(reference)}/verify`,
        { tenantId },
      ),
    );
    this.cache.delete(tenantId);
    return result;
  }

  async usageSummary(
    tenantId: string,
    range?: { from?: Date; to?: Date },
  ): Promise<Record<string, unknown>> {
    const query = new URLSearchParams({
      product: this.config.product,
      tenantId,
    });
    if (range?.from) query.set("from", range.from.toISOString());
    if (range?.to) query.set("to", range.to.toISOString());
    return this.json<Record<string, unknown>>(
      await this.request("GET", `/internal/usage?${query}`),
    );
  }

  async cancelSubscription(
    tenantId: string,
    subscriptionId: string,
  ): Promise<{ canceled: boolean; cancelAtPeriodEnd: boolean }> {
    const result = await this.json<{
      canceled: boolean;
      cancelAtPeriodEnd: boolean;
    }>(
      await this.request(
        "POST",
        `/internal/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`,
        { tenantId },
      ),
    );
    this.cache.delete(tenantId);
    return result;
  }

  async reactivateSubscription(
    tenantId: string,
    subscriptionId: string,
  ): Promise<{ reactivated: boolean }> {
    const result = await this.json<{ reactivated: boolean }>(
      await this.request(
        "POST",
        `/internal/subscriptions/${encodeURIComponent(subscriptionId)}/reactivate`,
        { tenantId },
      ),
    );
    this.cache.delete(tenantId);
    return result;
  }

  async plans(currency?: string): Promise<BillingPlanSummary[]> {
    const query = currency
      ? `?currency=${encodeURIComponent(currency.toUpperCase())}`
      : "";
    return (
      await this.json<{ plans: BillingPlanSummary[] }>(
        await this.request("GET", `/internal/plans${query}`),
      )
    ).plans;
  }

  async plan(planKey: string, currency?: string): Promise<BillingPlanSummary> {
    const query = currency
      ? `?currency=${encodeURIComponent(currency.toUpperCase())}`
      : "";
    return this.json<BillingPlanSummary>(
      await this.request(
        "GET",
        `/internal/plans/${encodeURIComponent(planKey)}${query}`,
      ),
    );
  }

  async account(tenantId: string): Promise<Record<string, unknown>> {
    return this.json<Record<string, unknown>>(
      await this.request(
        "GET",
        `/internal/account?product=${this.config.product}&tenantId=${encodeURIComponent(tenantId)}`,
      ),
    );
  }

  async invoices(tenantId: string): Promise<BillingInvoiceSummary[]> {
    return (
      await this.json<{ invoices: BillingInvoiceSummary[] }>(
        await this.request(
          "GET",
          `/internal/invoices?product=${this.config.product}&tenantId=${encodeURIComponent(tenantId)}`,
        ),
      )
    ).invoices;
  }

  async credits(
    tenantId: string,
  ): Promise<{ credits: BillingCreditSummary; ledger: unknown[]; grants: unknown[] }> {
    return this.json<{
      credits: BillingCreditSummary;
      ledger: unknown[];
      grants: unknown[];
    }>(
      await this.request(
        "GET",
        `/internal/credits?product=${this.config.product}&tenantId=${encodeURIComponent(tenantId)}`,
      ),
    );
  }

  async creditPacks(currency?: string): Promise<BillingCreditPackSummary[]> {
    const query = currency
      ? `?currency=${encodeURIComponent(currency.toUpperCase())}`
      : "";
    return (
      await this.json<{ packs: BillingCreditPackSummary[] }>(
        await this.request("GET", `/internal/credit-packs${query}`),
      )
    ).packs;
  }

  async checkoutCreditPack(
    input: Omit<BillingCreditPackCheckoutInput, "product">,
  ): Promise<BillingCreditPackCheckoutResult> {
    return this.json<BillingCreditPackCheckoutResult>(
      await this.request("POST", "/internal/checkout/credit-pack", {
        ...input,
        product: this.config.product,
      }),
    );
  }

  async reserveCredits(
    input: BillingCreditReservationInput,
  ): Promise<BillingCreditReservationResult> {
    return this.json<BillingCreditReservationResult>(
      await this.request("POST", "/internal/credits/reserve", {
        ...input,
        product: this.config.product,
      }),
    );
  }

  async settleCreditReservation(
    reservationId: string,
    input: BillingCreditSettlementInput,
  ): Promise<BillingCreditSettlementResult> {
    const result = await this.json<BillingCreditSettlementResult>(
      await this.request(
        "POST",
        `/internal/credits/reservations/${encodeURIComponent(reservationId)}/settle`,
        { ...input, product: this.config.product },
      ),
    );
    this.cache.delete(input.tenantId);
    return result;
  }

  async releaseCreditReservation(
    reservationId: string,
    input: { tenantId: string; reason?: string },
  ): Promise<BillingCreditReleaseResult> {
    const result = await this.json<BillingCreditReleaseResult>(
      await this.request(
        "POST",
        `/internal/credits/reservations/${encodeURIComponent(reservationId)}/release`,
        { ...input, product: this.config.product },
      ),
    );
    this.cache.delete(input.tenantId);
    return result;
  }

  async activations(tenantId: string): Promise<BillingProductActivation[]> {
    return (
      await this.json<{ activations: BillingProductActivation[] }>(
        await this.request(
          "GET",
          `/internal/activations?product=${encodeURIComponent(this.config.product)}&tenantId=${encodeURIComponent(tenantId)}`,
        ),
      )
    ).activations;
  }

  async spendCaps(tenantId: string): Promise<BillingSpendCap[]> {
    return (
      await this.json<{ caps: BillingSpendCap[] }>(
        await this.request(
          "GET",
          `/internal/spend-caps?product=${encodeURIComponent(this.config.product)}&tenantId=${encodeURIComponent(tenantId)}`,
        ),
      )
    ).caps;
  }

  async upsertSpendCap(input: {
    tenantId: string;
    targetProduct: BillingProduct;
    workspaceId?: string | null;
    monthlyLimitMicroUsd: string;
    active?: boolean;
  }): Promise<BillingSpendCap> {
    return this.json<BillingSpendCap>(
      await this.request("PUT", "/internal/spend-caps", {
        ...input,
        product: this.config.product,
      }),
    );
  }

  async deleteSpendCap(
    tenantId: string,
    capId: string,
  ): Promise<{ deleted: boolean }> {
    return this.json<{ deleted: boolean }>(
      await this.request(
        "DELETE",
        `/internal/spend-caps/${encodeURIComponent(capId)}?product=${encodeURIComponent(this.config.product)}&tenantId=${encodeURIComponent(tenantId)}`,
      ),
    );
  }

  async scheduleDowngrade(
    tenantId: string,
    subscriptionId: string,
    planKey: string,
  ): Promise<{
    scheduled: boolean;
    planKey: string;
    planName?: string;
    effectiveAt: string | null;
    amountDueMinor?: string;
    currency?: string;
    requiresPayment?: boolean;
  }> {
    const result = await this.json<{
      scheduled: boolean;
      planKey: string;
      planName?: string;
      effectiveAt: string | null;
      amountDueMinor?: string;
      currency?: string;
      requiresPayment?: boolean;
    }>(
      await this.request(
        "POST",
        `/internal/subscriptions/${encodeURIComponent(subscriptionId)}/schedule-downgrade`,
        { tenantId, planKey, product: this.config.product },
      ),
    );
    this.cache.delete(tenantId);
    return result;
  }

  async cancelScheduledDowngrade(
    tenantId: string,
    subscriptionId: string,
  ): Promise<{ canceled: boolean }> {
    const result = await this.json<{ canceled: boolean }>(
      await this.request(
        "POST",
        `/internal/subscriptions/${encodeURIComponent(subscriptionId)}/cancel-downgrade`,
        { tenantId, product: this.config.product },
      ),
    );
    this.cache.delete(tenantId);
    return result;
  }

  async invoice(
    tenantId: string,
    invoiceId: string,
  ): Promise<BillingInvoiceSummary> {
    const result = await this.json<{ invoice: BillingInvoiceSummary }>(
      await this.request(
        "GET",
        `/internal/invoices/${encodeURIComponent(invoiceId)}?product=${encodeURIComponent(this.config.product)}&tenantId=${encodeURIComponent(tenantId)}`,
      ),
    );
    return result.invoice;
  }

  async invoicePdf(
    tenantId: string,
    invoiceId: string,
  ): Promise<BillingInvoicePdf> {
    return this.json<BillingInvoicePdf>(
      await this.request(
        "GET",
        `/internal/invoices/${encodeURIComponent(invoiceId)}/pdf?product=${encodeURIComponent(this.config.product)}&tenantId=${encodeURIComponent(tenantId)}`,
      ),
    );
  }

  async resendInvoice(
    tenantId: string,
    invoiceId: string,
    idempotencyKey: string,
  ): Promise<BillingInvoiceResendResult> {
    return this.json<BillingInvoiceResendResult>(
      await this.request(
        "POST",
        `/internal/invoices/${encodeURIComponent(invoiceId)}/resend`,
        { tenantId, idempotencyKey, product: this.config.product },
      ),
    );
  }

  async subscriptionManageLink(
    tenantId: string,
    subscriptionId: string,
  ): Promise<{ link: string; subscriptionId: string; provider: string }> {
    return this.json<{ link: string; subscriptionId: string; provider: string }>(
      await this.request(
        "POST",
        `/internal/subscriptions/${encodeURIComponent(subscriptionId)}/manage-link`,
        { tenantId, product: this.config.product },
      ),
    );
  }
}
