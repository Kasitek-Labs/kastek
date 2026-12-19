import type {
  CloudDeployment,
  CloudEntitlementSummary,
  CloudHost,
  CloudHostAgent,
  CloudSessionResponse,
  CloudUsageSummary,
  CloudWorkspace,
} from "@kasitek-labs/contracts";

export class CloudApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "CloudApiError";
  }
}

const baseUrl = ((import.meta.env.VITE_CLOUD_API_BASE as string | undefined) ?? "").replace(/\/$/, "");
const devAccountEmail = import.meta.env.VITE_CLOUD_ACCOUNT_EMAIL as string | undefined;
const DEV_ACCOUNT_KEY = "kasitek-cloud:dev-account";

export interface DevAccountIdentity {
  name: string;
  email: string;
}

export function readDevAccount(): DevAccountIdentity | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(DEV_ACCOUNT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DevAccountIdentity>;
    if (typeof parsed.email !== "string" || typeof parsed.name !== "string") return null;
    return { name: parsed.name, email: parsed.email };
  } catch {
    return null;
  }
}

export function saveDevAccount(identity: DevAccountIdentity): void {
  window.localStorage.setItem(DEV_ACCOUNT_KEY, JSON.stringify(identity));
}

export function clearDevAccount(): void {
  window.localStorage.removeItem(DEV_ACCOUNT_KEY);
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has("content-type")) headers.set("content-type", "application/json");
  const storedAccount = readDevAccount();
  const accountEmail = storedAccount?.email ?? devAccountEmail;
  if (accountEmail && !headers.has("x-cloud-account-email")) headers.set("x-cloud-account-email", accountEmail);
  if (storedAccount?.name && !headers.has("x-cloud-account-name")) headers.set("x-cloud-account-name", storedAccount.name);
  const response = await fetch(`${baseUrl}${path}`, { ...init, headers, credentials: "include" });
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    // Non-JSON error bodies fall through to the HTTP status message.
  }
  if (!response.ok) {
    const error = payload as { error?: { code?: string; message?: string } } | null;
    throw new CloudApiError(
      response.status,
      error?.error?.code ?? "REQUEST_FAILED",
      error?.error?.message ?? `Request failed (HTTP ${response.status})`,
    );
  }
  return payload as T;
}

const workspacePath = (workspaceId: string) => `/api/v1/workspaces/${encodeURIComponent(workspaceId)}`;

export const cloudApi = {
  session: () => request<CloudSessionResponse>("/api/v1/session"),
  listWorkspaces: () => request<{ workspaces: CloudWorkspace[] }>("/api/v1/workspaces"),
  createWorkspace: (name: string) =>
    request<{ workspace: CloudWorkspace }>("/api/v1/workspaces", {
      method: "POST",
      body: JSON.stringify({ name }),
    }),
  listHosts: (workspaceId: string) => request<{ hosts: CloudHost[] }>(`${workspacePath(workspaceId)}/hosts`),
  getHost: (workspaceId: string, hostId: string) =>
    request<{ host: CloudHost }>(`${workspacePath(workspaceId)}/hosts/${encodeURIComponent(hostId)}`),
  connectExternalHost: (
    workspaceId: string,
    input: { name: string; endpointUrl: string; credential?: string },
  ) =>
    request<{ host: CloudHost; verification: { ok: boolean; error?: string } }>(
      `${workspacePath(workspaceId)}/hosts/external`,
      { method: "POST", body: JSON.stringify(input) },
    ),
  checkHost: (workspaceId: string, hostId: string) =>
    request<{ host: CloudHost; verification: { ok: boolean; error?: string } }>(
      `${workspacePath(workspaceId)}/hosts/${encodeURIComponent(hostId)}/check`,
      { method: "POST", body: "{}" },
    ),
  hostAgents: (workspaceId: string, hostId: string) =>
    request<{ agents: CloudHostAgent[] }>(
      `${workspacePath(workspaceId)}/hosts/${encodeURIComponent(hostId)}/agents`,
    ),
  /** Fetches a JSON resource from the connected Agent Server's public /v1 API through the Cloud host proxy. */
  hostGateway: <T = unknown>(workspaceId: string, hostId: string, path: string): Promise<T> => {
    const suffix = path.startsWith("/") ? path : `/${path}`;
    return request<T>(
      `${workspacePath(workspaceId)}/hosts/${encodeURIComponent(hostId)}/server/ui/api/v1${suffix}`,
    );
  },
  deleteHost: (workspaceId: string, hostId: string) =>
    request<{ ok: true }>(`${workspacePath(workspaceId)}/hosts/${encodeURIComponent(hostId)}`, {
      method: "DELETE",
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
};

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return "Something went wrong";
}
