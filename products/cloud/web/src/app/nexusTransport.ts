import type { CloudHostRoutingMode } from "@kasitek-labs/contracts";
import type { NexusTransport } from "@/nexus-ui/api";

const DEVICE_ID_KEY = "kasitek-cloud:device-id";
let memoryDeviceId: string | null = null;

/** Non-secret browser/device identifier used to scope local connections and selection. */
export function getDeviceId(): string {
  if (typeof window === "undefined") return "server";
  try {
    const stored = window.localStorage.getItem(DEVICE_ID_KEY);
    if (stored && stored.length <= 128) return stored;
  } catch {
    // Storage can be unavailable in private contexts; fall back to memory.
  }
  if (!memoryDeviceId) {
    memoryDeviceId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `device-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
  try {
    window.localStorage.setItem(DEVICE_ID_KEY, memoryDeviceId);
  } catch {
    // Keep the in-memory id for this tab.
  }
  return memoryDeviceId;
}

function credentialKey(workspaceId: string, hostId: string): string {
  return `${workspaceId}:${hostId}`;
}

const directCredentials = new Map<string, string>();

/** Browser-direct credentials stay in memory only and are never persisted or sent to the control plane. */
export function getDirectCredential(workspaceId: string, hostId: string): string | null {
  return directCredentials.get(credentialKey(workspaceId, hostId)) ?? null;
}

export function setDirectCredential(workspaceId: string, hostId: string, credential: string): void {
  const trimmed = credential.trim();
  if (trimmed) directCredentials.set(credentialKey(workspaceId, hostId), trimmed);
  else directCredentials.delete(credentialKey(workspaceId, hostId));
}

export function clearDirectCredential(workspaceId: string, hostId: string): void {
  directCredentials.delete(credentialKey(workspaceId, hostId));
}

export function clearAllDirectCredentials(): void {
  directCredentials.clear();
}

export interface ConnectionContext {
  workspaceId: string;
  hostId: string;
  endpointUrl: string;
  routingMode: CloudHostRoutingMode;
  credential?: string | null;
}

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

function normalizeApiPath(path: string): string {
  return path.startsWith("/v1/") ? path : `/v1${path.startsWith("/") ? path : `/${path}`}`;
}

function normalizeUiPath(path: string): string {
  if (path === "/ui") return "/ui";
  if (path.startsWith("/ui/")) return path;
  return `/ui${path.startsWith("/") ? path : `/${path}`}`;
}

/** Build one immutable transport for a single workspace connection. */
export function createNexusTransport(context: ConnectionContext): NexusTransport {
  const credential = context.credential?.trim() ?? "";
  if (context.routingMode === "direct") {
    const base = trimTrailingSlash(context.endpointUrl);
    return {
      apiUrl: (path) => `${base}${normalizeApiPath(path)}`,
      uiUrl: (path) => `${base}${normalizeUiPath(path)}`,
      headers: () => directRequestHeaders(credential),
      credentials: "omit",
    };
  }
  const serverBase = `/api/v1/workspaces/${encodeURIComponent(context.workspaceId)}/hosts/${encodeURIComponent(context.hostId)}/server`;
  return {
    apiUrl: (path) => `${serverBase}${normalizeApiPath(path)}`,
    uiUrl: (path) => `${serverBase}${normalizeUiPath(path)}`,
    credentials: "include",
  };
}

/** Direct browser calls used for connection checks and read-only host summaries. */
export function directRequestHeaders(credential?: string | null): Record<string, string> {
  const trimmed = credential?.trim();
  return trimmed ? { authorization: `Bearer ${trimmed}` } : {};
}

export function directApiUrl(endpointUrl: string, path: string): string {
  return `${trimTrailingSlash(endpointUrl)}${normalizeApiPath(path)}`;
}
