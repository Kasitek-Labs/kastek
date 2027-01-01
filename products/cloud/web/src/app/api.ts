import type {
  CloudBillingCheckoutResponse,
  CloudBillingCreditPackCheckoutResponse,
  CloudBillingInvoicesResponse,
  CloudBillingLedgerResponse,
  CloudBillingOverview,
  CloudBillingSubscriptionActionResponse,
  CloudBillingVerificationResponse,
  CloudDeployment,
  CloudEntitlementSummary,
  CloudHost,
  CloudHostAgent,
  CloudHostCheckCategory,
  CloudInferenceGrant,
  CloudInferencePolicy,
  CloudInferenceStatus,
  CloudSessionResponse,
  CloudUsageSummary,
  CloudWorkspace,
  CloudWorkspaceOrganizationResponse,
  ClientHostVerification,
  CreateExternalHostInput,
  TestExternalHostInput,
  UpdateExternalHostInput,
} from "@kasitek-labs/contracts";
import { getDeviceId } from "./nexusTransport";
import type {
  ConfirmHostEnrollmentResponse,
  CreateHostEnrollmentResponse,
  DiscoverHostResponse,
  FinalizeHostEnrollmentResponse,
  FinalizeHostPairingResponse,
  HostEnrollmentPreset,
  HostEnrollmentView,
  HostRevokeTokenResponse,
  StartHostPairingResponse,
} from "./pairingTypes";

export class CloudApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "CloudApiError";
  }
}

export interface CloudHostVerificationResponse {
  ok: boolean;
  category: CloudHostCheckCategory;
  error?: string;
  message?: string;
}

export interface ProductTelemetryStatus {
  enabled: boolean;
  active: boolean;
  reason?: string;
  endpointConfigured: boolean;
  debug: boolean;
  docsUrl: string;
  optOutEnvVars: string[];
}

const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
const baseUrl = (env?.VITE_CLOUD_API_BASE ?? "").replace(/\/$/, "");

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has("content-type")) headers.set("content-type", "application/json");
  headers.set("x-cloud-device-id", getDeviceId());
  const response = await fetch(`${baseUrl}${path}`, { ...init, headers, credentials: "include" });
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    // Non-JSON error bodies fall through to the HTTP status message.
  }
  if (!response.ok) {
    const error = payload as {
      error?: { code?: string; message?: string; details?: Record<string, unknown> };
    } | null;
    const retryAfter = Number(response.headers.get("retry-after"));
    throw new CloudApiError(
      response.status,
      error?.error?.code ?? "REQUEST_FAILED",
      error?.error?.message ?? `Request failed (HTTP ${response.status})`,
      error?.error?.details,
      Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined,
    );
  }
  return payload as T;
}

const workspacePath = (workspaceId: string) => `/api/v1/workspaces/${encodeURIComponent(workspaceId)}`;
const hostPath = (workspaceId: string, hostId: string) =>
  `${workspacePath(workspaceId)}/hosts/${encodeURIComponent(hostId)}`;

export const cloudApi = {
  logout: () => request<{ ok: true }>("/api/auth/logout", { method: "POST", body: "{}" }),
  session: () => request<CloudSessionResponse>("/api/v1/session"),
  listWorkspaces: () => request<{ workspaces: CloudWorkspace[] }>("/api/v1/workspaces"),
  createWorkspace: (name: string) =>
    request<{ workspace: CloudWorkspace }>("/api/v1/workspaces", {
      method: "POST",
      body: JSON.stringify({ name }),
    }),
  listHosts: (workspaceId: string) => request<{ hosts: CloudHost[] }>(`${workspacePath(workspaceId)}/hosts`),
  getHost: (workspaceId: string, hostId: string) => request<{ host: CloudHost }>(hostPath(workspaceId, hostId)),
  testHost: (workspaceId: string, input: TestExternalHostInput) =>
    request<{ verification: CloudHostVerificationResponse; routingMode: "direct" | "proxy" }>(
      `${workspacePath(workspaceId)}/hosts/test`,
      { method: "POST", body: JSON.stringify(input) },
    ),
  connectExternalHost: (workspaceId: string, input: CreateExternalHostInput) =>
    request<{ host: CloudHost; verification: CloudHostVerificationResponse }>(
      `${workspacePath(workspaceId)}/hosts/external`,
      { method: "POST", body: JSON.stringify(input) },
    ),
  startHostPairing: (
    workspaceId: string,
    input: {
      name: string;
      endpointUrl: string;
      routingMode?: "direct" | "proxy";
      code: string;
      deviceId?: string;
      serverInfo?: string;
    },
    dpopProof?: string,
  ) =>
    request<StartHostPairingResponse>(`${workspacePath(workspaceId)}/hosts/pairing/start`, {
      method: "POST",
      headers: dpopProof ? { dpop: dpopProof } : {},
      body: JSON.stringify(input),
    }),
  finalizeHostPairing: (
    workspaceId: string,
    input: { pendingId: string; receipt: string },
  ) =>
    request<FinalizeHostPairingResponse>(`${workspacePath(workspaceId)}/hosts/pairing/finalize`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  discoverHost: (workspaceId: string, serverUrl: string) =>
    request<DiscoverHostResponse>(`${workspacePath(workspaceId)}/hosts/discover`, {
      method: "POST",
      body: JSON.stringify({ serverUrl }),
    }),
  createHostEnrollment: (
    workspaceId: string,
    input: {
      name?: string;
      expectedServerUrl?: string;
      routingMode?: "direct" | "proxy";
      preset?: HostEnrollmentPreset;
      requestedPermissions?: string[];
      deviceId?: string;
    },
  ) =>
    request<CreateHostEnrollmentResponse>(`${workspacePath(workspaceId)}/hosts/enrollments`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  getHostEnrollment: (workspaceId: string, enrollmentId: string) =>
    request<{ enrollment: HostEnrollmentView }>(
      `${workspacePath(workspaceId)}/hosts/enrollments/${encodeURIComponent(enrollmentId)}`,
    ),
  confirmHostEnrollment: (
    workspaceId: string,
    enrollmentId: string,
    input: {
      name?: string;
      selectedPermissions?: string[];
      deviceId?: string;
    },
    dpopProof?: string,
  ) =>
    request<ConfirmHostEnrollmentResponse>(
      `${workspacePath(workspaceId)}/hosts/enrollments/${encodeURIComponent(enrollmentId)}/confirm`,
      {
        method: "POST",
        headers: dpopProof ? { dpop: dpopProof } : {},
        body: JSON.stringify(input),
      },
    ),
  finalizeHostEnrollment: (
    workspaceId: string,
    enrollmentId: string,
    input: { receipt: string },
    dpopProof: string,
  ) =>
    request<FinalizeHostEnrollmentResponse>(
      `${workspacePath(workspaceId)}/hosts/enrollments/${encodeURIComponent(enrollmentId)}/finalize`,
      {
        method: "POST",
        headers: { dpop: dpopProof },
        body: JSON.stringify(input),
      },
    ),
  cancelHostEnrollment: (workspaceId: string, enrollmentId: string) =>
    request<{ enrollment: HostEnrollmentView }>(
      `${workspacePath(workspaceId)}/hosts/enrollments/${encodeURIComponent(enrollmentId)}/cancel`,
      { method: "POST", body: "{}" },
    ),
  hostRevokeToken: (workspaceId: string, hostId: string, dpopProof: string) =>
    request<HostRevokeTokenResponse>(`${hostPath(workspaceId, hostId)}/revoke-token`, {
      method: "POST",
      headers: { dpop: dpopProof },
      body: "{}",
    }),
  updateHost: (workspaceId: string, hostId: string, input: UpdateExternalHostInput) =>
    request<{ host: CloudHost; verification?: CloudHostVerificationResponse }>(hostPath(workspaceId, hostId), {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  checkHost: (workspaceId: string, hostId: string, clientVerification?: ClientHostVerification) =>
    request<{ host: CloudHost; verification: CloudHostVerificationResponse }>(
      `${hostPath(workspaceId, hostId)}/check`,
      {
        method: "POST",
        body: JSON.stringify(clientVerification ? { clientVerification } : {}),
      },
    ),
  hostAgents: (workspaceId: string, hostId: string) =>
    request<{ agents: CloudHostAgent[] }>(`${hostPath(workspaceId, hostId)}/agents`),
  /** Fetches a JSON resource from the connected Agent Server's public /v1 API through the Cloud host proxy. */
  hostGateway: <T = unknown>(workspaceId: string, hostId: string, path: string): Promise<T> => {
    const suffix = path.startsWith("/v1/") ? path : `/v1${path.startsWith("/") ? path : `/${path}`}`;
    return request<T>(`${hostPath(workspaceId, hostId)}/server${suffix}`);
  },
  deleteHost: (workspaceId: string, hostId: string) =>
    request<{ ok: true; remoteRevoked?: boolean }>(hostPath(workspaceId, hostId), { method: "DELETE" }),
  getSelection: (workspaceId: string) =>
    request<{ hostId: string | null; deviceId: string }>(`${workspacePath(workspaceId)}/connections/selection`),
  setSelection: (workspaceId: string, hostId: string | null) =>
    request<{ hostId: string | null; deviceId: string }>(`${workspacePath(workspaceId)}/connections/selection`, {
      method: "PUT",
      body: JSON.stringify({ hostId, deviceId: getDeviceId() }),
    }),
  listDeployments: (workspaceId: string) =>
    request<{ deployments: CloudDeployment[] }>(`${workspacePath(workspaceId)}/deployments`),
  createDeployment: (workspaceId: string, input: { name: string; region?: string }) =>
    request<{ deployment: CloudDeployment }>(`${workspacePath(workspaceId)}/deployments`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  usage: (workspaceId: string) => request<{ usage: CloudUsageSummary }>(`${workspacePath(workspaceId)}/usage`),
  entitlements: (workspaceId: string) =>
    request<{ entitlements: CloudEntitlementSummary }>(`${workspacePath(workspaceId)}/entitlements`),
  billingOverview: (workspaceId: string) =>
    request<{ billing: CloudBillingOverview }>(`${workspacePath(workspaceId)}/billing/overview`),
  checkoutCreditPack: (
    workspaceId: string,
    input: { packKey: string; idempotencyKey: string; returnUrl?: string },
  ) =>
    request<CloudBillingCreditPackCheckoutResponse>(
      `${workspacePath(workspaceId)}/billing/checkout/credit-pack`,
      { method: "POST", body: JSON.stringify(input) },
    ),
  verifyBillingCheckout: (workspaceId: string, reference: string) =>
    request<CloudBillingVerificationResponse>(
      `${workspacePath(workspaceId)}/billing/checkout/${encodeURIComponent(reference)}/verify`,
      { method: "POST", body: "{}" },
    ),
  billingLedger: (workspaceId: string) =>
    request<CloudBillingLedgerResponse>(`${workspacePath(workspaceId)}/billing/ledger`),
  billingInvoices: (workspaceId: string) =>
    request<CloudBillingInvoicesResponse>(`${workspacePath(workspaceId)}/billing/invoices`),
  workspaceOrganization: (workspaceId: string) =>
    request<CloudWorkspaceOrganizationResponse>(`${workspacePath(workspaceId)}/organization`),
  linkWorkspaceOrganization: (workspaceId: string, organizationId: string) =>
    request<CloudWorkspaceOrganizationResponse>(`${workspacePath(workspaceId)}/organization`, {
      method: "POST",
      body: JSON.stringify({ organizationId }),
    }),
  inferenceStatus: (workspaceId: string) =>
    request<{ inference: CloudInferenceStatus }>(`${workspacePath(workspaceId)}/inference`),
  createInferenceGrant: (
    workspaceId: string,
    input: { label?: string; expiresInDays?: number } = {},
  ) =>
    request<{ grant: CloudInferenceGrant; token: string }>(`${workspacePath(workspaceId)}/inference/grants`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  revokeInferenceGrant: (workspaceId: string, grantId: string) =>
    request<{ grant: CloudInferenceGrant }>(
      `${workspacePath(workspaceId)}/inference/grants/${encodeURIComponent(grantId)}/revoke`,
      { method: "POST", body: "{}" },
    ),
  updateInferencePolicy: (
    workspaceId: string,
    input: {
      enabled?: boolean;
      dailyRequestLimit?: number | null;
      dailyTokenLimit?: number | null;
      requestsPerMinute?: number | null;
      maxConcurrent?: number | null;
    },
  ) =>
    request<{ policy: CloudInferencePolicy }>(`${workspacePath(workspaceId)}/inference/policy`, {
      method: "PUT",
      body: JSON.stringify(input),
    }),
  getTelemetryStatus: (signal?: AbortSignal) => request<ProductTelemetryStatus>("/api/v1/telemetry", { signal }),
};

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return "Something went wrong";
}
