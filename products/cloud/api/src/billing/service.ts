import type { BillingEntitlementSnapshot } from "@kasitek-labs/contracts";
import type { CloudConfig } from "../config.js";
import { CloudHttpError } from "../http/errors.js";
import type { CloudStore } from "../store/types.js";
import { BillingRequestError, type CloudBillingClient } from "./client.js";
import { assertNexusManagedAdmission } from "../organizations/membership-policy.js";

export function billingHttpError(error: unknown): CloudHttpError {
  if (error instanceof CloudHttpError) return error;
  if (error instanceof BillingRequestError) {
    const message = error.message;
    switch (error.status) {
      case 400:
        return new CloudHttpError(400, "BILLING_REQUEST_INVALID", message);
      case 402:
        return new CloudHttpError(402, "INSUFFICIENT_CREDITS", message);
      case 403:
        return new CloudHttpError(403, "BILLING_FORBIDDEN", message);
      case 404:
        return new CloudHttpError(404, "BILLING_NOT_FOUND", message);
      case 409:
        return new CloudHttpError(409, "BILLING_CONFLICT", message);
      default:
        return new CloudHttpError(503, "BILLING_UNAVAILABLE", "Billing service is unavailable");
    }
  }
  return new CloudHttpError(503, "BILLING_UNAVAILABLE", "Billing service is unavailable");
}

async function ensureWorkspaceBillingAccountSigned(
  store: CloudStore,
  billing: CloudBillingClient,
  workspaceId: string,
  payerOrganizationId?: string,
): Promise<{ snapshot: BillingEntitlementSnapshot; token: string }> {
  const contact = await store.getWorkspaceBillingContact(workspaceId);
  if (!contact)
    throw new CloudHttpError(
      409,
      "BILLING_CONTACT_UNAVAILABLE",
      "Workspace billing contact is unavailable",
    );
  try {
    await billing.ensureAccount({
      tenantId: workspaceId,
      name: contact.billingName || contact.workspaceName,
      billingEmail: contact.billingEmail,
      ...(contact.ownerIssuer ? { ownerIssuer: contact.ownerIssuer } : {}),
      ...(contact.ownerSubject ? { ownerSubject: contact.ownerSubject } : {}),
      ...(payerOrganizationId ? { payerOrganizationId } : {}),
    });
    return await billing.signedSnapshot(workspaceId, true);
  } catch (error) {
    throw billingHttpError(error);
  }
}

/**
 * Resolves the workspace's signed billing snapshot, creating and linking the
 * billing account (using the workspace owner's verified identity) on first use.
 *
 * When Core organization linking is configured, the workspace must already be
 * mapped to a verified organization; its canonical id is sent as
 * payerOrganizationId while the Nexus workspace id stays the product tenant.
 * ensureAccount is replayed on each load so legacy unmapped workspace accounts
 * bind once and conflicting payer links surface instead of being merged.
 */
export async function loadWorkspaceBilling(
  store: CloudStore,
  billing: CloudBillingClient,
  workspaceId: string,
  options: { forceFresh?: boolean; config?: CloudConfig } = {},
): Promise<BillingEntitlementSnapshot> {
  return (
    await loadWorkspaceBillingSigned(store, billing, workspaceId, options)
  ).snapshot;
}

/**
 * Same resolution as loadWorkspaceBilling, returning the raw signed snapshot
 * token for server-to-server consumers that need the signed product snapshot.
 */
export async function loadWorkspaceBillingSigned(
  store: CloudStore,
  billing: CloudBillingClient,
  workspaceId: string,
  options: { forceFresh?: boolean; config?: CloudConfig } = {},
): Promise<{ snapshot: BillingEntitlementSnapshot; token: string }> {
  if (options.config?.core) {
    const link = await store.getWorkspaceOrganization(workspaceId);
    assertNexusManagedAdmission(options.config, link);
    return ensureWorkspaceBillingAccountSigned(
      store,
      billing,
      workspaceId,
      link!.organizationId,
    );
  }
  try {
    return await billing.signedSnapshot(workspaceId, options.forceFresh ?? false);
  } catch (error) {
    if (!(error instanceof BillingRequestError) || error.status !== 404)
      throw billingHttpError(error);
  }
  return ensureWorkspaceBillingAccountSigned(store, billing, workspaceId);
}

export function isPaidPlanSnapshot(snapshot: BillingEntitlementSnapshot): boolean {
  if (!snapshot.plan) return false;
  if (snapshot.plan.key === "kasitek-free" || snapshot.plan.key.endsWith("-free"))
    return false;
  return (
    snapshot.access === "active" ||
    snapshot.access === "trialing" ||
    snapshot.access === "grace"
  );
}

export function creditAvailableMicroUsd(snapshot: BillingEntitlementSnapshot): bigint {
  try {
    return BigInt(snapshot.credits.available ?? snapshot.credits.balance ?? "0");
  } catch {
    return 0n;
  }
}

export function canUseManagedWebSearch(snapshot: BillingEntitlementSnapshot): boolean {
  // Paid features remain available during the seven-day grace period, while
  // expired/read-only states lose managed search even though plan flags remain
  // in the signed snapshot.
  return (
    isPaidPlanSnapshot(snapshot) &&
    snapshot.features["agents.feature.web_search"] === true
  );
}

export interface ManagedSearchQuota {
  limit: number | null;
  used: number;
  exceeded: boolean;
}

/**
 * Reads the catalog's monthly search limit (`limit.web_search_monthly`) and
 * the `web_search` meter usage. `null` means unlimited; `0` explicitly denies
 * every search; any positive limit denies once used reaches the limit.
 */
export function managedSearchQuota(snapshot: BillingEntitlementSnapshot): ManagedSearchQuota {
  const rawLimit = snapshot.limits["limit.web_search_monthly"];
  let limit: number | null = null;
  if (rawLimit !== null && rawLimit !== undefined) {
    const parsed = typeof rawLimit === "number" ? rawLimit : Number(String(rawLimit).trim());
    limit = Number.isFinite(parsed) && parsed >= 0 ? Math.trunc(parsed) : 0;
  }
  const rawUsed = snapshot.meters.web_search?.used;
  const parsedUsed = rawUsed === undefined || rawUsed === null ? 0 : Number(rawUsed);
  const used = Number.isFinite(parsedUsed) && parsedUsed > 0 ? Math.trunc(parsedUsed) : 0;
  return {
    limit,
    used,
    exceeded: limit !== null && used >= limit,
  };
}
