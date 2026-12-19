import type { CloudHostAgent, CloudHostStatus } from "@kasitek-labs/contracts";

export type FetchLike = typeof fetch;

export interface HostVerification {
  status: CloudHostStatus;
  version: string | null;
  capabilities: string[];
  checkedAt: string;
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
  parsed.pathname = parsed.pathname.replace(/\/+$/, "");
  return parsed.toString().replace(/\/$/, "");
}

function authHeaders(credential: string | null): Record<string, string> {
  return credential ? { authorization: `Bearer ${credential}` } : {};
}

export async function verifyHostEndpoint(
  endpointUrl: string,
  credential: string | null,
  fetchImpl: FetchLike = fetch,
): Promise<HostVerification> {
  const checkedAt = new Date().toISOString();
  try {
    const response = await fetchImpl(`${endpointUrl}/health`, {
      method: "GET",
      headers: { accept: "application/json", ...authHeaders(credential) },
      redirect: "error",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) {
      return { status: "unreachable", version: null, capabilities: [], checkedAt, error: `Health check returned HTTP ${response.status}` };
    }
    let body: Record<string, unknown> = {};
    try {
      const parsed = (await response.json()) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed as Record<string, unknown>;
    } catch {
      // A 2xx response without JSON is still reachable; capability metadata stays empty.
    }
    const version = typeof body.version === "string" ? body.version.slice(0, 120) : null;
    const capabilities = Array.isArray(body.capabilities)
      ? body.capabilities.filter((item): item is string => typeof item === "string").slice(0, 100)
      : [];
    return { status: "connected", version, capabilities, checkedAt };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Health check failed";
    return { status: "unreachable", version: null, capabilities: [], checkedAt, error: message.slice(0, 300) };
  }
}

export async function fetchHostAgents(
  endpointUrl: string,
  credential: string | null,
  fetchImpl: FetchLike = fetch,
): Promise<CloudHostAgent[]> {
  const response = await fetchImpl(`${endpointUrl}/v1/agents`, {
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
