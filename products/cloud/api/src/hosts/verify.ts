import type { CloudHostCheckCategory, CloudHostRoutingMode, CloudHostStatus } from "@kasitek-labs/contracts";

export type FetchLike = typeof fetch;

export interface HostVerification {
  ok: boolean;
  status: CloudHostStatus;
  category: CloudHostCheckCategory;
  version: string | null;
  capabilities: string[];
  serverIdentity: import("@kasitek-labs/contracts").CloudHostServerIdentity | null;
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

export function isLoopbackEndpoint(endpointUrl: string): boolean {
  try {
    return isLoopbackHost(new URL(endpointUrl).hostname);
  } catch {
    return false;
  }
}

export function defaultRoutingMode(_endpointUrl: string): CloudHostRoutingMode {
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
