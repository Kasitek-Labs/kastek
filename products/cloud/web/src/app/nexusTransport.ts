import type { CloudHostRoutingMode } from "@kasitek-labs/contracts";
import type { NexusTransport } from "@/nexus-ui/api";
import {
  clearAllPairedAccess,
  clearPairedAccess,
  directDpopFetch,
  purgeLegacyDirectCredentials,
} from "./nexusPairing";

const DEVICE_ID_KEY = "kasitek-cloud:device-id";
let memoryDeviceId: string | null = null;

// Upgrade safety: static Agent Server credentials from older builds are
// removed before any connection state is loaded.
purgeLegacyDirectCredentials();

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

/** Forget in-memory DPoP keys and access tokens for one connection. */
export function clearDirectCredential(workspaceId: string, hostId: string): void {
  clearPairedAccess(workspaceId, hostId);
}

/** Forget all in-memory DPoP keys/access tokens and purge legacy storage. */
export function clearAllDirectCredentials(): void {
  clearAllPairedAccess();
}

export interface ConnectionContext {
  workspaceId: string;
  hostId: string;
  endpointUrl: string;
  routingMode: CloudHostRoutingMode;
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
  if (context.routingMode === "direct") {
    const base = trimTrailingSlash(context.endpointUrl);
    return {
      apiUrl: (path) => `${base}${normalizeApiPath(path)}`,
      uiUrl: (path) => `${base}${normalizeUiPath(path)}`,
      // Each request gets a fresh DPoP proof and a short-lived token renewed
      // in memory through the Cloud session cookie. Nothing is persisted.
      headers: () => ({}),
      credentials: "omit",
      fetchImpl: (input, init) =>
        directDpopFetch(
          {
            workspaceId: context.workspaceId,
            hostId: context.hostId,
            endpointUrl: base,
          },
          input,
          init,
        ),
    };
  }
  const serverBase = `/api/v1/workspaces/${encodeURIComponent(context.workspaceId)}/hosts/${encodeURIComponent(context.hostId)}/server`;
  return {
    apiUrl: (path) => `${serverBase}${normalizeApiPath(path)}`,
    uiUrl: (path) => `${serverBase}${normalizeUiPath(path)}`,
    credentials: "include",
  };
}

export function directApiUrl(endpointUrl: string, path: string): string {
  return `${trimTrailingSlash(endpointUrl)}${normalizeApiPath(path)}`;
}
