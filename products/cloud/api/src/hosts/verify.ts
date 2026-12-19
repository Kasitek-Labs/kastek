import type {
  CloudHostAgent,
  CloudHostCheckCategory,
  CloudHostRoutingMode,
  CloudHostServerIdentity,
  CloudHostStatus,
} from "@kasitek-labs/contracts";

export type FetchLike = typeof fetch;

export interface HostVerification {
  ok: boolean;
  status: CloudHostStatus;
  category: CloudHostCheckCategory;
  version: string | null;
  capabilities: string[];
  serverIdentity: CloudHostServerIdentity | null;
  checkedAt: string;
  message: string | null;
  /** Compatibility alias for message when the check failed. */
  error?: string;
}

export function normalizeEndpointUrl(value: string): string {
  const parsed = new URL(value);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Agent Server URL must use http or https");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Agent Server URL must not include credentials");
  }
  if (parsed.hash || parsed.search) {
    throw new Error("Agent Server URL must be an origin without query or fragment");
  }
  const hostname = parsed.hostname.toLowerCase();
  if (!hostname) throw new Error("Agent Server URL must include a host");
  if (parsed.pathname.includes("..")) throw new Error("Agent Server URL path is not allowed");
  parsed.pathname = parsed.pathname.replace(/\/+$/, "");
  return parsed.toString().replace(/\/$/, "");
}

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

function isPrivateHost(hostname: string): boolean {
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

export function isLoopbackEndpoint(endpointUrl: string): boolean {
  try {
    return isLoopbackHost(new URL(endpointUrl).hostname);
  } catch {
    return false;
  }
}

export function defaultRoutingMode(endpointUrl: string): CloudHostRoutingMode {
  // Prefer browser-direct for both local and reachable remote servers.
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

function sanitizeMessage(value: unknown): string {
  const raw = value instanceof Error ? value.message : typeof value === "string" ? value : "Server check failed";
  return raw
    .replace(/https?:\/\/[^\s)]+/gi, "[url]")
    .replace(/bearer\s+[a-z0-9._~+/=-]+/gi, "Bearer [redacted]")
    .slice(0, 240);
}

function failure(
  category: CloudHostCheckCategory,
  message: string,
  checkedAt: string,
): HostVerification {
  return {
    ok: false,
    status: "unreachable",
    category,
    version: null,
    capabilities: [],
    serverIdentity: null,
    checkedAt,
    message,
    error: message,
  };
}

function authHeaders(credential: string | null): Record<string, string> {
  return credential ? { authorization: `Bearer ${credential}` } : {};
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

export async function verifyHostEndpoint(
  endpointUrl: string,
  credential: string | null,
  fetchImpl: FetchLike = fetch,
): Promise<HostVerification> {
  const checkedAt = new Date().toISOString();
  let response: Response;
  try {
    response = await fetchImpl(`${endpointUrl}/v1/capabilities`, {
      method: "GET",
      headers: { accept: "application/json", ...authHeaders(credential) },
      redirect: "error",
      signal: AbortSignal.timeout(5_000),
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    if (name === "TimeoutError" || name === "AbortError") {
      return failure("timeout", "Server did not respond in time", checkedAt);
    }
    return failure("unavailable", sanitizeMessage(error), checkedAt);
  }
  if (response.status === 401) {
    return failure("unauthorized", "Server rejected the credential", checkedAt);
  }
  if (response.status === 403) {
    return failure("forbidden", "Credential is not permitted to inspect this server", checkedAt);
  }
  if (response.status === 404 || response.status === 405) {
    return failure("wrong_service", "Endpoint does not expose the Nexus Agent Server capabilities API", checkedAt);
  }
  if (response.status >= 500) {
    return failure("unavailable", `Server returned HTTP ${response.status}`, checkedAt);
  }
  if (!response.ok) {
    return failure("unavailable", `Server returned HTTP ${response.status}`, checkedAt);
  }
  let body: CapabilitiesPayload;
  try {
    const parsed = (await response.json()) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return failure("wrong_service", "Endpoint is not a compatible Nexus Agent Server", checkedAt);
    }
    body = parsed as CapabilitiesPayload;
  } catch {
    return failure("wrong_service", "Endpoint returned an invalid capabilities response", checkedAt);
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
    return failure("wrong_service", "Endpoint is not a compatible Nexus Agent Server", checkedAt);
  }
  if (typeof body.apiVersion === "string" && !body.apiVersion.startsWith("1.")) {
    return failure("incompatible", "Server API version is not supported by this hosted Nexus", checkedAt);
  }
  const capabilities = body.resourceKinds
    .filter((item): item is string => typeof item === "string")
    .slice(0, 100);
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
    status: "connected",
    category: "ok",
    version: serverVersion,
    capabilities,
    serverIdentity,
    checkedAt,
    message: null,
  };
}

export async function fetchHostAgents(
  endpointUrl: string,
  credential: string | null,
  fetchImpl: FetchLike = fetch,
): Promise<CloudHostAgent[]> {
  const response = await fetchImpl(`${endpointUrl}/v1/workspace/agents?limit=250`, {
    method: "GET",
    headers: { accept: "application/json", ...authHeaders(credential) },
    redirect: "error",
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error(`Agent Server returned HTTP ${response.status}`);
  const payload = (await response.json()) as unknown;
  const entries = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object" && Array.isArray((payload as { agents?: unknown }).agents)
      ? (payload as { agents: unknown[] }).agents
      : [];
  return entries
    .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object")
    .map((entry) => ({
      id: typeof entry.id === "string" ? entry.id : "",
      name: typeof entry.name === "string" ? entry.name : "Unnamed agent",
      state: typeof entry.state === "string" ? entry.state : null,
      latestVersion: typeof entry.latestVersion === "number" ? entry.latestVersion : null,
    }))
    .filter((entry) => entry.id.length > 0)
    .slice(0, 250);
}
