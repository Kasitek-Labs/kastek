import { ApiError } from "../error.js";
import {
  BILLING_AUTHORITY_HEADER,
  createBillingAuthority,
} from "@kasitek-labs/server-support/billing-authority";
import type { BillingServiceConfig } from "./billing-service.js";

/**
 * Signed Core -> Billing calls that are Console-specific and do not touch the
 * shared billing service client used by product enforcement paths.
 */
export async function serviceSubscriptionManageLink(
  config: BillingServiceConfig,
  orgId: string,
  subscriptionId: string,
): Promise<{ link: string; subscriptionId: string; provider: string }> {
  const path = `/internal/subscriptions/${encodeURIComponent(subscriptionId)}/manage-link`;
  const raw = JSON.stringify({ product: "growth", tenantId: orgId });
  const authority = createBillingAuthority({
    secret: config.secret,
    product: "growth",
    method: "POST",
    path,
    body: raw,
  });
  let response: Response;
  try {
    response = await fetch(`${config.url}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [BILLING_AUTHORITY_HEADER]: authority,
      },
      body: raw,
      signal: AbortSignal.timeout(config.timeoutMs),
    });
  } catch {
    throw new ApiError(503, "service_unavailable", "Billing service is unavailable");
  }
  const payload = (await response.json().catch(() => null)) as
    | { error?: string; link?: unknown; subscriptionId?: unknown; provider?: unknown }
    | null;
  if (!response.ok) {
    throw new ApiError(
      response.status >= 500 ? 503 : response.status,
      response.status === 404 ? "not_found" : "billing_unavailable",
      payload?.error ?? "Billing request failed",
    );
  }
  if (
    typeof payload?.link !== "string" ||
    !payload.link ||
    typeof payload.subscriptionId !== "string" ||
    typeof payload.provider !== "string"
  )
    throw new ApiError(503, "service_unavailable", "Billing service returned an invalid response");
  return {
    link: payload.link,
    subscriptionId: payload.subscriptionId,
    provider: payload.provider,
  };
}
