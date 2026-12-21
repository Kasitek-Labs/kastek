/**
 * Deterministic local provider boundary for Phase 5 local acceptance.
 *
 * No network call is made here. The fake provider is the only outbound boundary used
 * by local tests and the local pilot artifact; real provider adapters are intentionally
 * absent until a separate owner-approved integration exists.
 */
export interface FakeProviderRequest {
  jobId: string;
  orgId: string;
  platform: string;
  accountId: string | null;
  operationKey: string;
  content: string;
  metadata: Record<string, unknown> | null;
}

export interface FakeProviderResult {
  status: "CONFIRMED" | "FAILED" | "UNCERTAIN" | "RATE_LIMITED";
  externalId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  payload: Record<string, unknown>;
}

export function dispatchFakeProvider(
  request: FakeProviderRequest,
): FakeProviderResult {
  const metadata = request.metadata ?? {};
  const mode = String(metadata.simulateOutcome ?? metadata._simulate ?? "").toUpperCase();
  const base = {
    provider: "local-fake",
    jobId: request.jobId,
    platform: request.platform,
    operationKey: request.operationKey,
    simulated: true,
  };
  if (mode === "FAIL" || mode === "FAILED") {
    return {
      status: "FAILED",
      externalId: null,
      errorCode: "FAKE_PROVIDER_REJECTED",
      errorMessage: "Local fake provider rejected this target",
      payload: { ...base, mode: "FAILED" },
    };
  }
  if (mode === "UNCERTAIN" || mode === "UNKNOWN" || mode === "TIMEOUT") {
    return {
      status: "UNCERTAIN",
      externalId: null,
      errorCode: "FAKE_PROVIDER_UNCERTAIN",
      errorMessage: "Local fake provider acknowledgement was uncertain",
      payload: { ...base, mode: "UNCERTAIN" },
    };
  }
  if (mode === "RATE_LIMIT" || mode === "RATE_LIMITED") {
    return {
      status: "RATE_LIMITED",
      externalId: null,
      errorCode: "FAKE_PROVIDER_RATE_LIMITED",
      errorMessage: "Local fake provider rate limited this target",
      payload: { ...base, mode: "RATE_LIMITED" },
    };
  }
  return {
    status: "CONFIRMED",
    externalId: `fake_${request.platform.toLowerCase()}_${request.jobId}`,
    errorCode: null,
    errorMessage: null,
    payload: { ...base, mode: "CONFIRMED" },
  };
}
