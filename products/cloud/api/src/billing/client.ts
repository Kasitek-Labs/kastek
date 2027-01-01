import {
  BillingClient,
  BillingRequestError,
} from "@kasitek-labs/server-support/billing-client";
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
  BillingSeatAdmissionInput,
  BillingSeatAdmissionResult,
  BillingSeatReleaseInput,
  BillingSeatReleaseResult,
  BillingUsageEventInput,
  BillingUsageEventResult,
} from "@kasitek-labs/contracts";
import type { CloudConfig } from "../config.js";

/**
 * Subset of the billing service client used by Nexus Cloud. Keeping this as a
 * structural interface lets tests supply an in-memory implementation while
 * production wires the real signed BillingClient for the `agents` product.
 */
export interface CloudBillingClient {
  snapshot(tenantId: string, force?: boolean): Promise<BillingEntitlementSnapshot>;
  signedSnapshot(
    tenantId: string,
    force?: boolean,
  ): Promise<{ snapshot: BillingEntitlementSnapshot; token: string }>;
  invalidate(tenantId: string): void;
  ensureAccount(
    input: Omit<BillingAccountEnsureInput, "product">,
  ): Promise<BillingAccountEnsureResult>;
  checkout(input: Omit<BillingCheckoutInput, "product">): Promise<BillingCheckoutResult>;
  verifyCheckout(
    tenantId: string,
    reference: string,
  ): Promise<BillingCheckoutVerification>;
  cancelSubscription(
    tenantId: string,
    subscriptionId: string,
  ): Promise<{ canceled: boolean; cancelAtPeriodEnd: boolean }>;
  reactivateSubscription(
    tenantId: string,
    subscriptionId: string,
  ): Promise<{ reactivated: boolean }>;
  plans(currency?: string): Promise<BillingPlanSummary[]>;
  invoices(tenantId: string): Promise<BillingInvoiceSummary[]>;
  credits(tenantId: string): Promise<{
    credits: BillingCreditSummary;
    ledger: unknown[];
    grants: unknown[];
  }>;
  usageSummary(
    tenantId: string,
    range?: { from?: Date; to?: Date },
  ): Promise<Record<string, unknown>>;
  usage(
    input: Omit<BillingUsageEventInput, "product">,
  ): Promise<BillingUsageEventResult>;
  creditPacks(currency?: string): Promise<BillingCreditPackSummary[]>;
  checkoutCreditPack(
    input: Omit<BillingCreditPackCheckoutInput, "product">,
  ): Promise<BillingCreditPackCheckoutResult>;
  reserveCredits(
    input: BillingCreditReservationInput,
  ): Promise<BillingCreditReservationResult>;
  settleCreditReservation(
    reservationId: string,
    input: BillingCreditSettlementInput,
  ): Promise<BillingCreditSettlementResult>;
  releaseCreditReservation(
    reservationId: string,
    input: { tenantId: string; reason?: string },
  ): Promise<BillingCreditReleaseResult>;
  reserveCount(
    input: Omit<BillingCountAdmissionInput, "product">,
  ): Promise<BillingCountAdmissionResult>;
  commitCount(
    input: Omit<BillingCountCommitInput, "product">,
  ): Promise<BillingCountCommitResult>;
  releaseCount(
    input: Omit<BillingCountReleaseInput, "product">,
  ): Promise<BillingCountReleaseResult>;
  admitSeat(
    input: Omit<BillingSeatAdmissionInput, "product">,
  ): Promise<BillingSeatAdmissionResult>;
  releaseSeat(
    input: Omit<BillingSeatReleaseInput, "product">,
  ): Promise<BillingSeatReleaseResult>;
}

export function createCloudBillingClient(
  config: CloudConfig,
): CloudBillingClient | null {
  if (
    !config.billing.configured ||
    !config.billing.serviceUrl ||
    !config.billing.serviceSecret ||
    !config.billing.snapshotSecret
  )
    return null;
  return new BillingClient({
    url: config.billing.serviceUrl,
    secret: config.billing.serviceSecret,
    snapshotSecret: config.billing.snapshotSecret,
    product: "agents",
    timeoutMs: 5_000,
  });
}

export { BillingRequestError };
