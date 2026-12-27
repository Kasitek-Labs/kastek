import { growthApiRequest } from "../http";
import { growthApiRoutes } from "../routes";

export type ConnectionPermissionDto = {
  key: string;
  group?: string | null;
  label?: string | null;
  description?: string | null;
  state?: string | null;
  requestable?: boolean | null;
  reasonCode?: string | null;
  authMode?: string | null;
  verificationSource?: string | null;
};

export type ConnectionCapabilityDto = {
  key: string;
  enabled?: boolean | null;
  entitlementKey?: string | null;
};

export type ConnectionDto = {
  id: string;
  provider: string;
  externalAccountId?: string | null;
  displayName?: string | null;
  handle?: string | null;
  status?: string | null;
  credentialStatus?: string | null;
  healthStatus?: string | null;
  webhookStatus?: string | null;
  lastCheckedAt?: string | null;
  lastError?: string | null;
  metadata?: Record<string, unknown> | null;
  capabilities?: ConnectionCapabilityDto[] | null;
  permissions?: ConnectionPermissionDto[] | null;
  consumers?: string[] | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export const connectionsApi = {
  list: (signal?: AbortSignal) =>
    growthApiRequest<{ connections?: ConnectionDto[] }>(growthApiRoutes.connections.list, {
      method: "GET",
      signal,
    }),
  setStatus: (id: string, status: "CONNECTED" | "DISCONNECTED" | "REVOKED") =>
    growthApiRequest<{ connection?: ConnectionDto }>(growthApiRoutes.connections.status(id), {
      method: "PATCH",
      body: { status },
    }),
  getAccess: (id: string, signal?: AbortSignal) =>
    growthApiRequest<{ permissions?: ConnectionPermissionDto[] }>(
      growthApiRoutes.connections.access(id),
      { method: "GET", signal },
    ),
  accessRequestUrl: (id: string, capabilities: string[]) =>
    growthApiRoutes.connections.accessRequest(id, capabilities),
  socialOAuthStartUrl: {
    facebook: () => growthApiRoutes.oauth.socialStart.facebook(),
    instagram: (authMode?: string | null) => growthApiRoutes.oauth.socialStart.instagram(authMode),
    threads: () => growthApiRoutes.oauth.socialStart.threads(),
    tiktok: () => growthApiRoutes.oauth.socialStart.tiktok(),
    linkedin: () => growthApiRoutes.oauth.socialStart.linkedin(),
    x: () => growthApiRoutes.oauth.socialStart.x(),
    bluesky: (handle: string) => growthApiRoutes.oauth.socialStart.bluesky(handle),
  },
  startEmailOAuth: (provider: "google" | "microsoft", returnTo = "/growth/connections") =>
    growthApiRequest<{ authorizationUrl?: string; error?: string }>(
      growthApiRoutes.oauth.emailStart(provider, returnTo),
      { method: "GET" },
    ),
};
