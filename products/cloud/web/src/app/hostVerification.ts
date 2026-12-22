import type {
  ClientHostVerification,
  CloudHost,
  CloudHostCheckCategory,
  CloudHostRoutingMode,
  CloudHostServerIdentity,
} from "@kasitek-labs/contracts";
import type { CloudHostView } from "./pairingTypes";
import { cloudApi } from "./api";
import { directApiUrl } from "./nexusTransport";
import { directDpopFetch } from "./nexusPairing";

function bareHostname(hostname: string): string {
  return hostname.toLowerCase().replace(/^\[|\]$/g, "");
}

export function isLoopbackHost(hostname: string): boolean {
  const host = bareHostname(hostname);
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host === "::1" || host === "0:0:0:0:0:0:0:1") return true;
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  return false;
}

export function isPrivateHost(hostname: string): boolean {
  const host = bareHostname(hostname);
  if (isLoopbackHost(host)) return true;
  if (host.endsWith(".local") || host.endsWith(".internal")) return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^169\.254\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (host === "::1" || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80:")) return true;
  return false;
}

export function normalizeEndpointInput(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new Error("Enter a valid Agent Server URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Agent Server URL must use http or https");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Agent Server URL must not include credentials");
  }
  if (parsed.hash || parsed.search) {
    throw new Error("Agent Server URL must be an origin without query or fragment");
  }
  if (!parsed.hostname) throw new Error("Agent Server URL must include a host");
  if (parsed.pathname !== "/" && parsed.pathname !== "") {
    throw new Error("Agent Server URL must be an origin without a path");
  }
  return parsed.origin;
}

/** Local/private servers use browser-direct DPoP; public remote servers use the Cloud gateway. */
export function routingModeForEndpoint(endpointUrl: string): CloudHostRoutingMode {
  const parsed = new URL(endpointUrl);
  return isPrivateHost(parsed.hostname) ? "direct" : "proxy";
}

export function validateEndpointForRouting(endpointUrl: string, routingMode: CloudHostRoutingMode): void {
  const parsed = new URL(endpointUrl);
  const host = parsed.hostname;
  if (routingMode === "proxy") {
    if (isLoopbackHost(host) || isPrivateHost(host)) {
      throw new Error("Local and private network servers must use a direct browser connection");
    }
    if (parsed.protocol !== "https:") {
      throw new Error("TLS (https) is required for proxied remote servers");
    }
    return;
  }
  if (parsed.protocol === "http:" && !isLoopbackHost(host)) {
    throw new Error("Plain HTTP is only allowed for loopback development servers");
  }
}

function failed(category: CloudHostCheckCategory, message: string, checkedAt: string): ClientHostVerification {
  return { ok: false, category, message, checkedAt };
}

interface CapabilitiesPayload {
  tenantId?: unknown;
  principalId?: unknown;
  role?: unknown;
  resourceKinds?: unknown;
  defaultScope?: unknown;
  serverVersion?: unknown;
  version?: unknown;
  apiVersion?: unknown;
}

export async function verifyDirectHost(
  workspaceId: string,
  host: CloudHostView,
): Promise<ClientHostVerification> {
  const checkedAt = new Date().toISOString();
  if (!host.endpointUrl) return failed("invalid_config", "Host has no endpoint URL", checkedAt);
  let endpointUrl: string;
  try {
    endpointUrl = normalizeEndpointInput(host.endpointUrl);
    validateEndpointForRouting(endpointUrl, "direct");
  } catch (error) {
    return failed("invalid_config", error instanceof Error ? error.message : "Invalid server URL", checkedAt);
  }
  let response: Response;
  try {
    response = await directDpopFetch(
      { workspaceId, hostId: host.id, endpointUrl },
      `${endpointUrl}/v1/capabilities`,
      {
        method: "GET",
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(5_000),
      },
    );
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    if (name === "TimeoutError" || name === "AbortError") {
      return failed("timeout", "Server did not respond in time", checkedAt);
    }
    return failed(
      "unavailable",
      "Unable to reach the server from this browser. Check that it is running and allows this origin.",
      checkedAt,
    );
  }
  if (response.status === 401) return failed("unauthorized", "Pairing expired or was revoked. Reconnect this server.", checkedAt);
  if (response.status === 403) return failed("forbidden", "This account is not permitted to access the server.", checkedAt);
  if (response.status === 404 || response.status === 405) {
    return failed("wrong_service", "Endpoint does not expose the Nexus Agent Server capabilities API", checkedAt);
  }
  if (response.status >= 500) return failed("unavailable", `Server returned HTTP ${response.status}`, checkedAt);
  if (!response.ok) return failed("unavailable", `Server returned HTTP ${response.status}`, checkedAt);
  let body: CapabilitiesPayload;
  try {
    const parsed = (await response.json()) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return failed("wrong_service", "Endpoint is not a compatible Nexus Agent Server", checkedAt);
    }
    body = parsed as CapabilitiesPayload;
  } catch {
    return failed("wrong_service", "Endpoint returned an invalid capabilities response", checkedAt);
  }
  if (
    typeof body.tenantId !== "string" ||
    typeof body.principalId !== "string" ||
    typeof body.role !== "string" ||
    !Array.isArray(body.resourceKinds) ||
    !body.defaultScope ||
    typeof body.defaultScope !== "object" ||
    Array.isArray(body.defaultScope)
  ) {
    return failed("wrong_service", "Endpoint is not a compatible Nexus Agent Server", checkedAt);
  }
  if (typeof body.apiVersion === "string" && !body.apiVersion.startsWith("1.")) {
    return failed("incompatible", "Server API version is not supported by this hosted Nexus", checkedAt);
  }
  const capabilities = body.resourceKinds.filter((item): item is string => typeof item === "string").slice(0, 100);
  const serverVersion =
    typeof body.serverVersion === "string"
      ? body.serverVersion.slice(0, 120)
      : typeof body.version === "string"
        ? body.version.slice(0, 120)
        : null;
  const serverIdentity: CloudHostServerIdentity = {
    tenantId: body.tenantId.slice(0, 200),
    principalId: body.principalId.slice(0, 200),
    role: body.role.slice(0, 80),
    serverVersion,
  };
  return {
    ok: true,
    category: "ok",
    message: null,
    version: serverVersion,
    capabilities,
    serverIdentity,
    checkedAt,
  };
}

/** Direct host links are usable only when the Cloud pairing is active. */
export function isDirectHostPaired(host: CloudHostView): boolean {
  if (host.routingMode !== "direct" || !host.endpointUrl) return false;
  return host.pairingStatus === "active";
}

/** Compatibility readiness check for callers that only test whether a direct link can connect. */
export function directCredentialForHost(host: CloudHostView): boolean {
  return isDirectHostPaired(host);
}

export async function fetchDirectJson<T>(
  workspaceId: string,
  host: CloudHostView,
  path: string,
  signal?: AbortSignal,
): Promise<T> {
  if (!host.endpointUrl) throw new Error("Host has no endpoint URL");
  if (!isDirectHostPaired(host)) {
    throw new Error("Re-pair this server with a new single-use code to reconnect.");
  }
  let response: Response;
  try {
    response = await directDpopFetch(
      { workspaceId, hostId: host.id, endpointUrl: host.endpointUrl },
      directApiUrl(host.endpointUrl, path),
      {
        method: "GET",
        headers: { accept: "application/json" },
        signal: signal ?? AbortSignal.timeout(15_000),
      },
    );
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new Error("Unable to reach the server from this browser.");
  }
  let payload: unknown = null;
  const text = await response.text();
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }
  if (!response.ok) {
    const envelope =
      payload && typeof payload === "object" && "error" in payload
        ? (payload as { error?: { message?: string; code?: string } }).error
        : undefined;
    if (response.status === 401) throw new Error("Session expired or pairing revoked. Reconnect to continue.");
    if (response.status === 403) throw new Error(envelope?.message ?? "This account is not permitted to access the server.");
    throw new Error(envelope?.message ?? `Server returned HTTP ${response.status}`);
  }
  return payload as T;
}

/** Read a public /v1 resource from either transport, using the selected host record. */
export async function fetchHostJson<T>(
  host: CloudHost,
  path: string,
  signal?: AbortSignal,
): Promise<T> {
  if (host.routingMode === "direct") {
    if (!host.endpointUrl) throw new Error("Host has no endpoint URL");
    return fetchDirectJson<T>(host.workspaceId, host as CloudHostView, path, signal);
  }
  return cloudApi.hostGateway<T>(host.workspaceId, host.id, path);
}
