import { createContext, useContext, type ReactNode } from "react";
import type { CloudInferenceStatus } from "@kasitek-labs/contracts";

export interface PlatformInferenceContextValue {
  status: CloudInferenceStatus | null;
  loading: boolean;
  error: string | null;
  busy: boolean;
  actionError: string | null;
  serverTick: number;
  canManageCloud: boolean;
  hostKind: "managed" | "external" | null;
  refresh: () => Promise<void>;
  enableNexusDefault: (options?: { makeDefault?: boolean; label?: string }) => Promise<void>;
  revokeGrant: (grantId: string) => Promise<void>;
  setWorkspaceEnabled: (enabled: boolean) => Promise<void>;
  clearActionError: () => void;
  notifyServerChanged: () => void;
}

const PlatformInferenceContext = createContext<PlatformInferenceContextValue | null>(null);

export function PlatformInferenceProvider({
  value,
  children,
}: {
  value: PlatformInferenceContextValue;
  children: ReactNode;
}) {
  return <PlatformInferenceContext.Provider value={value}>{children}</PlatformInferenceContext.Provider>;
}

export function usePlatformInference(): PlatformInferenceContextValue | null {
  return useContext(PlatformInferenceContext);
}

export function inferenceFailureLabel(code: string | null | undefined): string {
  switch (code) {
    case "DAILY_REQUEST_QUOTA_EXCEEDED":
      return "Daily request allowance reached";
    case "DAILY_TOKEN_QUOTA_EXCEEDED":
      return "Daily token allowance reached";
    case "RATE_LIMITED":
      return "Request rate limit reached";
    case "CONCURRENCY_LIMIT":
      return "Concurrent request limit reached";
    case "GRANT_REVOKED":
      return "Workspace grant revoked";
    case "GRANT_EXPIRED":
      return "Workspace grant expired";
    case "INVALID_GRANT":
    case "AUTH_REQUIRED":
      return "Workspace grant is missing or invalid";
    case "INFERENCE_NOT_CONFIGURED":
      return "Nexus Default is unavailable";
    case "INFERENCE_DISABLED":
    case "INFERENCE_NOT_ENTITLED":
      return "Platform inference is unavailable for this workspace";
    case "UPSTREAM_RATE_LIMITED":
      return "Free model upstream is rate limited";
    case "INFERENCE_FREE_MODEL_UNAVAILABLE":
      return "Free model is temporarily unavailable; no paid fallback was used";
    case "INFERENCE_TIMEOUT":
      return "Free model request timed out";
    case "PLAN_REQUIRED":
      return "Upgrade your plan to use this model";
    case "INSUFFICIENT_CREDITS":
      return "Out of AI credits";
    case "BILLING_NOT_CONFIGURED":
    case "PAID_INFERENCE_NOT_CONFIGURED":
      return "Paid models are not configured";
    case "BILLING_UNAVAILABLE":
      return "Billing service is unavailable";
    case "CLIENT_CANCELLED":
      return "Request was cancelled";
    default:
      return "Request failed";
  }
}
