import * as React from "react";

export type RealConnectionStatus = "CONNECTED" | "NEEDS_ATTENTION" | "DISCONNECTED";

export type RealConnectionPermission = {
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

export type ApiConnectionCapability = {
  key: string;
  enabled?: boolean | null;
  entitlementKey?: string | null;
};

export type ApiConnection = {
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
  capabilities?: ApiConnectionCapability[] | null;
  permissions?: RealConnectionPermission[] | null;
  consumers?: string[] | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export type RealConnection = {
  id: string;
  provider: string;
  providerKey: string;
  providerLabel: string;
  kind: "Social" | "Messaging";
  status: RealConnectionStatus;
  displayName: string;
  detail: string;
  meta: string;
  handle: string | null;
  externalAccountId: string | null;
  authMode: string | null;
  credentialStatus: string;
  healthStatus: string;
  webhookStatus: string;
  lastCheckedAt: string | null;
  lastChecked: string;
  lastError: string | null;
  metadata: Record<string, unknown> | null;
  permissions: RealConnectionPermission[];
  consumers: string[];
  capabilities: ApiConnectionCapability[];
  createdAt: string | null;
  updatedAt: string | null;
};

const PROVIDER_LABELS: Record<string, string> = {
  FACEBOOK: "Facebook",
  INSTAGRAM: "Instagram",
  THREADS: "Threads",
  TIKTOK: "TikTok",
  LINKEDIN: "LinkedIn",
  X: "X",
  BLUESKY: "Bluesky",
  WHATSAPP: "WhatsApp",
  TELEGRAM: "Telegram",
  GOOGLE: "Gmail",
  MICROSOFT: "Outlook",
  TWILIO: "Twilio",
};

const SOCIAL_PROVIDERS = new Set([
  "FACEBOOK",
  "INSTAGRAM",
  "THREADS",
  "TIKTOK",
  "LINKEDIN",
  "X",
  "BLUESKY",
]);

const ACCESS_REQUEST_PROVIDERS = new Set([
  "FACEBOOK",
  "INSTAGRAM",
  "THREADS",
  "TIKTOK",
  "LINKEDIN",
  "X",
  "BLUESKY",
]);

// Mirrors the old Ripple manager: LinkedIn Community Management permissions stay visible
// but are not requested until the application has provider approval for that product.
const PROVIDER_UNAVAILABLE_ACCESS_KEYS: Record<string, string[]> = {
  LINKEDIN: ["SOCIAL_ANALYTICS", "COMMENTS_MANAGE"],
};

const PRODUCT_LABELS: Record<string, string> = {
  agents: "Agents",
  inbox: "Inbox",
  content: "Content",
  campaigns: "Campaigns",
  reach: "Campaigns",
};

const CALLBACK_QUERY_KEYS = [
  "connected",
  "facebook_count",
  "instagram_count",
  "pages_count",
  "pages_status",
  "error",
  "access",
  "provider",
  "connectionId",
  "capabilities",
  "email",
  "code",
];

const checkedDateFormatter = new Intl.DateTimeFormat("en-ZA", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Africa/Johannesburg",
});

function normalizeProvider(provider: string) {
  return provider.trim().toUpperCase();
}

function readableStatus(value: string | null | undefined) {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return "—";
  return trimmed.toLowerCase().replaceAll("_", " ");
}

function metadataString(metadata: Record<string, unknown> | null | undefined, key: string) {
  const value = metadata?.[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function connectionProviderLabel(provider: string) {
  const key = normalizeProvider(provider);
  if (PROVIDER_LABELS[key]) return PROVIDER_LABELS[key];
  if (!key) return "Connection";
  return key.charAt(0) + key.slice(1).toLowerCase();
}

export function connectionKind(provider: string): "Social" | "Messaging" {
  return SOCIAL_PROVIDERS.has(normalizeProvider(provider)) ? "Social" : "Messaging";
}

export function connectionProviderKey(provider: string) {
  return provider.trim().toLowerCase();
}

export function mapConnectionStatus(
  connection: Pick<ApiConnection, "status" | "healthStatus" | "credentialStatus">,
): RealConnectionStatus {
  const status = (connection.status ?? "").trim().toUpperCase();
  const health = (connection.healthStatus ?? "").trim().toUpperCase();
  const credential = (connection.credentialStatus ?? "").trim().toUpperCase();
  if (status === "CONNECTED") {
    if (
      health === "NEEDS_ATTENTION" ||
      health === "FAILED" ||
      credential === "EXPIRED" ||
      credential === "NEEDS_REAUTH"
    ) {
      return "NEEDS_ATTENTION";
    }
    return "CONNECTED";
  }
  if (
    status === "NEEDS_ATTENTION" ||
    status === "REVOKED" ||
    status === "CONNECTING" ||
    status === "NEEDS_REAUTH"
  ) {
    return "NEEDS_ATTENTION";
  }
  return "DISCONNECTED";
}

export function formatConnectionChecked(value: string | null | undefined, now = Date.now()) {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  const minutes = Math.max(0, Math.floor((now - date.getTime()) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return checkedDateFormatter.format(date).replace(/^0(\d)/, "$1");
}

function grantedAccessLabels(permissions: RealConnectionPermission[]) {
  const labels: string[] = [];
  for (const permission of permissions) {
    if ((permission.state ?? "").toUpperCase() !== "GRANTED") continue;
    const group = (permission.group ?? "").toUpperCase();
    const label =
      group === "MESSAGING"
        ? "Messages"
        : group === "PUBLISHING"
          ? "Publishing"
          : group === "MEDIA"
            ? "Media"
            : group === "ANALYTICS"
              ? "Analytics"
              : group === "COMMUNITY"
                ? "Community"
                : group === "CONTENT_MANAGEMENT"
                  ? "Content management"
                  : group === "EMAIL"
                    ? "Email"
                    : permission.label || permission.key;
    if (!labels.includes(label)) labels.push(label);
  }
  return labels;
}

function connectionMeta(
  connection: Pick<
    ApiConnection,
    "status" | "credentialStatus" | "healthStatus" | "lastError" | "metadata" | "permissions" | "consumers"
  >,
  providerLabel: string,
  status: RealConnectionStatus,
) {
  const lastError = connection.lastError?.trim();
  if (lastError) return lastError;
  if (status === "DISCONNECTED") return "Not connected";
  const parts: string[] = [];
  const quality = metadataString(connection.metadata, "qualityRating");
  if (quality) parts.push(`Quality rating: ${quality}`);
  const access = grantedAccessLabels(connection.permissions ?? []);
  if (access.length) parts.push(`Access: ${access.join(", ")}`);
  else if ((connection.permissions ?? []).length) parts.push("Access not verified");
  const consumers = (connection.consumers ?? []).filter(Boolean);
  if (consumers.length) {
    parts.push(`Used in ${consumers.map((item) => PRODUCT_LABELS[item] ?? item).join(", ")}`);
  }
  if (parts.length) return parts.join(" · ");
  return `${providerLabel} · ${readableStatus(connection.credentialStatus)}`;
}

export function mapRealConnection(raw: ApiConnection, now = Date.now()): RealConnection {
  const provider = normalizeProvider(raw.provider);
  const providerLabel = connectionProviderLabel(provider);
  const permissions = raw.permissions ?? [];
  const status = mapConnectionStatus(raw);
  const handle = raw.handle?.trim() || null;
  const displayName = raw.displayName?.trim() || handle || providerLabel;
  const detail = handle || providerLabel;
  const lastError = raw.lastError?.trim() || null;
  const authMode =
    permissions.find((permission) => permission.authMode)?.authMode ??
    metadataString(raw.metadata, "authMethod") ??
    null;
  return {
    id: raw.id,
    provider,
    providerKey: connectionProviderKey(provider),
    providerLabel,
    kind: connectionKind(provider),
    status,
    displayName,
    detail,
    meta: connectionMeta(raw, providerLabel, status),
    handle,
    externalAccountId: raw.externalAccountId?.trim() || null,
    authMode,
    credentialStatus: raw.credentialStatus ?? "",
    healthStatus: raw.healthStatus ?? "",
    webhookStatus: raw.webhookStatus ?? "",
    lastCheckedAt: raw.lastCheckedAt ?? null,
    lastChecked: formatConnectionChecked(raw.lastCheckedAt, now),
    lastError,
    metadata: raw.metadata ?? null,
    permissions,
    consumers: (raw.consumers ?? []).filter(Boolean),
    capabilities: raw.capabilities ?? [],
    createdAt: raw.createdAt ?? null,
    updatedAt: raw.updatedAt ?? null,
  };
}

export function mapRealConnections(connections: ApiConnection[], now = Date.now()) {
  return connections.map((connection) => mapRealConnection(connection, now));
}

export function normalizeBlueskyHandle(value: string) {
  const handle = value.trim().replace(/^@/, "");
  return handle && !handle.includes(".") ? `${handle}.bsky.social` : handle;
}

export function emailProviderSlug(provider: string): "google" | "microsoft" | null {
  const key = normalizeProvider(provider);
  if (key === "GOOGLE") return "google";
  if (key === "MICROSOFT") return "microsoft";
  return null;
}

export function providerStartPath(
  connection: Pick<RealConnection, "provider" | "authMode" | "handle">,
) {
  const provider = normalizeProvider(connection.provider);
  switch (provider) {
    case "FACEBOOK":
      return "/api/social/oauth/meta/start?target=facebook";
    case "INSTAGRAM":
      return connection.authMode === "instagram_login"
        ? "/api/social/oauth/instagram/start"
        : "/api/social/oauth/meta/start?target=instagram";
    case "THREADS":
      return "/api/social/oauth/threads/start";
    case "TIKTOK":
      return "/api/social/oauth/tiktok/start";
    case "LINKEDIN":
      return "/api/social/oauth/linkedin/start";
    case "X":
      return "/api/social/oauth/x/start";
    case "BLUESKY": {
      const handle = normalizeBlueskyHandle(connection.handle ?? "");
      return handle
        ? `/api/social/oauth/bluesky/start?handle=${encodeURIComponent(handle)}`
        : null;
    }
    default:
      return null;
  }
}

export function canRequestConnectionAccess(provider: string) {
  return ACCESS_REQUEST_PROVIDERS.has(normalizeProvider(provider));
}

export function providerPermissionAvailable(provider: string, key: string) {
  return !(PROVIDER_UNAVAILABLE_ACCESS_KEYS[normalizeProvider(provider)] ?? []).includes(
    key.trim().toUpperCase(),
  );
}

export function isRequestablePermission(
  connection: Pick<RealConnection, "provider">,
  permission: RealConnectionPermission,
) {
  return Boolean(
    permission.requestable &&
      (permission.state ?? "").toUpperCase() !== "GRANTED" &&
      canRequestConnectionAccess(connection.provider) &&
      providerPermissionAvailable(connection.provider, permission.key),
  );
}

export function accessRequestPath(connectionId: string, capabilities: string[]) {
  const params = new URLSearchParams({
    capabilities: capabilities.join(","),
  });
  return `/api/connections/${encodeURIComponent(connectionId)}/access/request?${params.toString()}`;
}

export function connectionCallbackMessage(params: URLSearchParams): {
  tone: "success" | "warning" | "danger";
  message: string;
} | null {
  const error = params.get("error");
  if (error) {
    return {
      tone: "danger",
      message: `Connection could not be completed: ${error}`,
    };
  }
  const email = params.get("email");
  if (email === "error") {
    return {
      tone: "danger",
      message: `Email connection could not be completed: ${params.get("code") ?? "error"}`,
    };
  }
  if (email === "connected") {
    const provider = params.get("provider");
    const label =
      provider === "google" ? "Gmail" : provider === "microsoft" ? "Outlook" : "Email";
    return { tone: "success", message: `${label} connected.` };
  }
  const access = params.get("access");
  if (access === "granted") {
    return { tone: "success", message: "Connection access updated." };
  }
  if (access === "required") {
    const provider = params.get("provider") ?? "";
    const label = provider ? connectionProviderLabel(provider) : "Connection";
    return { tone: "warning", message: `${label} setup is required to grant access.` };
  }
  const connected = params.get("connected");
  if (connected === "meta") {
    const facebookCount = params.get("facebook_count") ?? "0";
    const instagramCount = params.get("instagram_count") ?? "0";
    if (instagramCount === "0") {
      return {
        tone: "warning",
        message: `Facebook connected successfully${facebookCount !== "0" ? ` (${facebookCount} Page${facebookCount === "1" ? "" : "s"})` : ""}, but Meta did not return a linked Instagram Professional account. Link the Instagram Business or Creator account to the selected Facebook Page, then reconnect.`,
      };
    }
    return {
      tone: "success",
      message: `Meta connected successfully: ${facebookCount} Facebook Page${facebookCount === "1" ? "" : "s"} and ${instagramCount} Instagram account${instagramCount === "1" ? "" : "s"}.`,
    };
  }
  if (connected === "linkedin") {
    const pages = params.get("pages_count");
    if (pages) {
      if (params.get("pages_status") === "unavailable") {
        return {
          tone: "success",
          message:
            "LinkedIn profile connected. Company Pages are unavailable until organization access is enabled.",
        };
      }
      if (pages === "0") {
        return {
          tone: "success",
          message: "LinkedIn profile connected. No Company Pages were found for this account.",
        };
      }
      return {
        tone: "success",
        message: `LinkedIn connected successfully: profile and ${pages} Company Page${pages === "1" ? "" : "s"} ready to use in this workspace.`,
      };
    }
    return {
      tone: "success",
      message: "Your LinkedIn profile was connected and is ready to use in this workspace.",
    };
  }
  if (connected) {
    const label = connectionProviderLabel(connected);
    return {
      tone: "success",
      message: `Your ${label} account was connected and is ready to use in this workspace.`,
    };
  }
  return null;
}

export function callbackParamKeys() {
  return CALLBACK_QUERY_KEYS;
}

function errorMessage(payload: unknown, status: number) {
  if (typeof payload === "string" && payload.trim()) return payload.trim();
  if (payload && typeof payload === "object") {
    const record = payload as { error?: unknown; message?: unknown };
    if (typeof record.error === "string" && record.error.trim()) return record.error;
    if (typeof record.message === "string" && record.message.trim()) return record.message;
  }
  return `Request failed with status ${status}`;
}

export async function realConnectionsRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set("X-Requested-With", "XMLHttpRequest");
  if (init?.body !== undefined && !(init.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  const response = await fetch(path, {
    credentials: "include",
    cache: "no-store",
    ...init,
    headers,
  });
  const raw = await response.text();
  let payload: unknown = {};
  if (raw) {
    try {
      payload = JSON.parse(raw);
    } catch {
      payload = raw;
    }
  }
  if (!response.ok) {
    throw new Error(errorMessage(payload, response.status));
  }
  return payload as T;
}

export async function startEmailOAuth(provider: "google" | "microsoft") {
  const payload = await realConnectionsRequest<{
    authorizationUrl?: string;
    error?: string;
  }>(
    `/api/email/oauth/${provider}/start?returnTo=${encodeURIComponent("/growth/connections")}`,
  );
  if (!payload.authorizationUrl) {
    throw new Error(payload.error || "Unable to connect email");
  }
  window.location.assign(payload.authorizationUrl);
}

export type RealConnectionsState = {
  connections: RealConnection[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  setStatus: (id: string, status: "CONNECTED" | "DISCONNECTED" | "REVOKED") => Promise<RealConnection | null>;
};

export function useRealConnections(enabled: boolean, workspaceId: string | null): RealConnectionsState {
  const [connections, setConnections] = React.useState<RealConnection[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const requestRef = React.useRef(0);

  const load = React.useCallback(async () => {
    if (!enabled) return;
    const requestId = ++requestRef.current;
    try {
      const payload = await realConnectionsRequest<{ connections?: ApiConnection[] }>(
        "/api/connections",
      );
      if (requestId !== requestRef.current) return;
      setConnections(mapRealConnections(payload.connections ?? []));
      setError(null);
    } catch (caught) {
      if (requestId !== requestRef.current) return;
      setError(caught instanceof Error ? caught.message : "Could not load connections.");
    }
  }, [enabled]);

  React.useEffect(() => {
    if (!enabled) {
      requestRef.current += 1;
      setConnections([]);
      setLoading(false);
      setError(null);
      return;
    }
    setConnections([]);
    setError(null);
    setLoading(true);
    void load().finally(() => setLoading(false));
    const refresh = () => {
      if (document.visibilityState === "visible") void load();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      requestRef.current += 1;
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [enabled, workspaceId, load]);

  const setStatus = React.useCallback(
    async (
      id: string,
      status: "CONNECTED" | "DISCONNECTED" | "REVOKED",
    ): Promise<RealConnection | null> => {
      if (!enabled) throw new Error("Real connections are not enabled.");
      const payload = await realConnectionsRequest<{ connection?: ApiConnection }>(
        `/api/connections/${encodeURIComponent(id)}/status`,
        {
          method: "PATCH",
          body: JSON.stringify({ status }),
        },
      );
      if (payload.connection) {
        const mapped = mapRealConnection(payload.connection);
        setConnections((current) =>
          current.map((connection) => (connection.id === mapped.id ? mapped : connection)),
        );
        setError(null);
        return mapped;
      }
      await load();
      return null;
    },
    [enabled, load],
  );

  return { connections, loading, error, refresh: load, setStatus };
}
