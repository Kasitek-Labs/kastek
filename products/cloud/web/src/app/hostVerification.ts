import type {
  ClientHostVerification,
  CloudHost,
  CloudHostCheckCategory,
  CloudHostRoutingMode,
  CloudHostServerIdentity,
} from "@kasitek-labs/contracts";
import { cloudApi } from "./api";
import {
  directApiUrl,
  directRequestHeaders,
  getDirectCredential,
} from "./nexusTransport";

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
  if (parsed.pathname.includes("..")) throw new Error("Agent Server URL path is not allowed");
  parsed.pathname = parsed.pathname.replace(/\/+$/, "");
  return parsed.toString().replace(/\/$/, "");
}

export function defaultRoutingModeForUrl(endpointUrl: string): CloudHostRoutingMode {
  return "direct";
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
  rawEndpointUrl: string,
  credential: string | null,
  fetchImpl: typeof fetch = fetch,
): Promise<ClientHostVerification> {
  const checkedAt = new Date().toISOString();
  let endpointUrl: string;
  try {
    endpointUrl = normalizeEndpointInput(rawEndpointUrl);
    validateEndpointForRouting(endpointUrl, "direct");
  } catch (error) {
    return failed("invalid_config", error instanceof Error ? error.message : "Invalid server URL", checkedAt);
  }
  let response: Response;
  try {
    response = await fetchImpl(`${endpointUrl}/v1/capabilities`, {
      method: "GET",
      headers: { accept: "application/json", ...directRequestHeaders(credential) },
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(5_000),
    });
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
  if (response.status === 401) return failed("unauthorized", "Server rejected the credential", checkedAt);
  if (response.status === 403) return failed("forbidden", "Credential is not permitted to inspect this server", checkedAt);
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

export async function testHostConnection(
  workspaceId: string,
  input: {
    endpointUrl: string;
    routingMode: CloudHostRoutingMode;
    credential?: string | null;
  },
): Promise<ClientHostVerification> {
  if (input.routingMode === "direct") {
    return verifyDirectHost(input.endpointUrl, input.credential ?? null);
  }
  try {
    const result = await cloudApi.testHost(workspaceId, {
      endpointUrl: input.endpointUrl,
      routingMode: "proxy",
      ...(input.credential ? { credential: input.credential } : {}),
    });
    return {
      ok: result.verification.ok,
      category: result.verification.category,
      message: result.verification.message ?? result.verification.error ?? null,
      checkedAt: new Date().toISOString(),
    };
  } catch (error) {
    return failed("invalid_config", error instanceof Error ? error.message : "Could not test connection", new Date().toISOString());
  }
}

export function directCredentialForHost(host: CloudHost): string | null {
  if (host.routingMode !== "direct") return null;
  return getDirectCredential(host.workspaceId, host.id);
}

export async function fetchDirectJson<T>(
  endpointUrl: string,
  credential: string | null,
  path: string,
  signal?: AbortSignal,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(directApiUrl(endpointUrl, path), {
      method: "GET",
      headers: { accept: "application/json", ...directRequestHeaders(credential) },
      credentials: "omit",
      redirect: "error",
      signal: signal ?? AbortSignal.timeout(15_000),
    });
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
    if (response.status === 401) throw new Error("Server rejected the credential. Re-enter it to reconnect.");
    if (response.status === 403) throw new Error(envelope?.message ?? "This credential is not permitted to access the server.");
    throw new Error(envelope?.message ?? `Server returned HTTP ${response.status}`);
  }
  return payload as T;
}

/** Read a public /v1 resource from either transport, using the selected host record. */
export async function fetchHostJson<T>(host: CloudHost, path: string, signal?: AbortSignal): Promise<T> {
  if (host.routingMode === "direct") {
    if (!host.endpointUrl) throw new Error("Host has no endpoint URL");
    const credential = getDirectCredential(host.workspaceId, host.id);
    if (!credential) throw new Error("Re-enter the server API credential to reconnect.");
    return fetchDirectJson<T>(host.endpointUrl, credential, path, signal);
  }
  return cloudApi.hostGateway<T>(host.workspaceId, host.id, path);
}
