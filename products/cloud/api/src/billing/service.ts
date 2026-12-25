import type { BillingEntitlementSnapshot } from "@kasitek-labs/contracts";
import { CloudHttpError } from "../http/errors.js";
import type { CloudStore } from "../store/types.js";
import { BillingRequestError, type CloudBillingClient } from "./client.js";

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

/**
 * Resolves the workspace's signed billing snapshot, creating and linking the
 * billing account (using the workspace owner's verified identity) on first use.
 */
export async function loadWorkspaceBilling(
  store: CloudStore,
  billing: CloudBillingClient,
  workspaceId: string,
  options: { forceFresh?: boolean } = {},
): Promise<BillingEntitlementSnapshot> {
  try {
    return await billing.snapshot(workspaceId, options.forceFresh ?? false);
  } catch (error) {
    if (!(error instanceof BillingRequestError) || error.status !== 404)
      throw billingHttpError(error);
  }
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
    });
    return await billing.snapshot(workspaceId, true);
  } catch (error) {
    throw billingHttpError(error);
  }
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
  return snapshot.features["agents.feature.web_search"] === true;
}
