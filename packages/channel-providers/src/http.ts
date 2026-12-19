import { parseSerdeValueJson, SerdeFloat } from "@kasitek-labs/server-support/json";
import {
  ChannelProviderError,
  type HttpFetch,
  type Profile,
  type ProviderOptions,
  type Tokens,
} from "./types.js";

export const META_GRAPH = "https://graph.facebook.com/v23.0";
export const INSTAGRAM_GRAPH = "https://graph.instagram.com/v23.0";
export const THREADS_GRAPH = "https://graph.threads.com/v1.0";
export const LINKEDIN_POSTS = "https://api.linkedin.com/rest/posts";
export const LINKEDIN_VERSION = "202606";
export const TIKTOK_TOKEN_URL = "https://open.tiktokapis.com/v2/oauth/token/";
export const TIKTOK_CREATOR = "https://open.tiktokapis.com/v2/post/publish/creator_info/query/";

export function bad(message: string): never {
  throw new ChannelProviderError(400, "bad_request", message);
}

const encode = (v: string) =>
  encodeURIComponent(v).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

export function buildUrl(base: string, params: [string, string][]): string {
  return `${base}?${params.map(([k, v]) => `${encode(k)}=${encode(v)}`).join("&")}`;
}

export const bearerHeaders = (token: string) => ({ Authorization: `Bearer ${token}` });

export const formRequest = (value: Record<string, string>): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams(value),
});

export function httpsUrl(value: string, label: string): void {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    bad(`${label} image URL is invalid`);
  }
  if (parsed!.protocol !== "https:") {
    bad(`${label} requires a public HTTPS image URL`);
  }
}

export function requireId(value: unknown, message: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new ChannelProviderError(502, "provider_confirmation_missing", message);
  }
  return value;
}

export function valueAsIdentifier(value: unknown): string | null {
  return typeof value === "string" && value.trim()
    ? value
    : typeof value === "number" && Number.isFinite(value)
      ? String(value)
      : null;
}

export async function providerResponse(
  url: string,
  init: RequestInit,
  options: ProviderOptions = {},
): Promise<Response> {
  try {
    return await (options.fetch ?? fetch)(url, init);
  } catch (error) {
    const timeout =
      error instanceof Error &&
      (error.name === "TimeoutError" ||
        error.name === "AbortError" ||
        /timeout|timed out/i.test(error.message));
    throw new ChannelProviderError(
      timeout ? 504 : 502,
      timeout ? "gateway_timeout" : "bad_gateway",
      timeout ? "Provider request timed out" : "Provider request failed",
    );
  }
}

export async function providerJson(
  url: string,
  init: RequestInit,
  fallback: string,
  options: ProviderOptions = {},
): Promise<Record<string, any>> {
  const response = await providerResponse(url, init, options);
  const body = await response.text().catch(() => {
    throw new ChannelProviderError(
      502,
      "provider_confirmation_unreadable",
      "Provider response could not be read",
    );
  });
  let parsed: Record<string, any> | null;
  try {
    parsed = parseSerdeValueJson(body) as Record<string, any>;
  } catch {
    parsed = null;
  }
  if (!response.ok) {
    if (response.status === 429) {
      throw new ChannelProviderError(429, "rate_limited", "Provider rate limit exceeded");
    }
    if (response.status >= 500) {
      throw new ChannelProviderError(502, "bad_gateway", "Provider request failed");
    }
    const message = [
      parsed?.detail,
      parsed?.message,
      parsed?.error,
      parsed?.error?.message,
    ].find((value) => typeof value === "string");
    bad(message ?? fallback);
  }
  if (parsed === null) {
    throw new ChannelProviderError(
      502,
      "provider_confirmation_unreadable",
      "Failed to decode provider response",
    );
  }
  return parsed;
}

export async function fetchJson(
  url: string,
  options: RequestInit,
  fallback: string,
  http: HttpFetch = fetch,
): Promise<unknown> {
  let response: Response;
  let body: string;
  try {
    response = await http(url, options);
    body = await response.text();
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new ChannelProviderError(504, "gateway_timeout", "Provider request timed out");
    }
    throw new ChannelProviderError(500, "internal_error", "External request failed");
  }
  if (!response.ok) {
    if (response.status === 429) {
      throw new ChannelProviderError(429, "rate_limited", "Provider rate limit exceeded");
    }
    if (response.status >= 500) {
      throw new ChannelProviderError(502, "bad_gateway", "Provider request failed");
    }
    let parsed: unknown;
    try {
      parsed = parseSerdeValueJson(body);
    } catch {}
    const data =
      parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
    const nested =
      data.error && typeof data.error === "object"
        ? (data.error as Record<string, unknown>).message
        : null;
    const message =
      [data.detail, data.message, data.error, nested].find((v) => typeof v === "string") ?? fallback;
    bad(message as string);
  }
  try {
    return parseSerdeValueJson(body);
  } catch {
    throw new ChannelProviderError(500, "internal_error", "Failed to decode provider response");
  }
}

export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || value instanceof SerdeFloat || Array.isArray(value)) {
    throw new ChannelProviderError(500, "internal_error", "Failed to decode provider response");
  }
  return value as Record<string, unknown>;
}

export function optionalStrings(value: Record<string, unknown>, keys: string[]): void {
  for (const key of keys) {
    if (value[key] != null && typeof value[key] !== "string") {
      throw new ChannelProviderError(500, "internal_error", "Failed to decode provider response");
    }
  }
}

export function profile(value: unknown, requiredId = false): Profile {
  const p = object(value);
  optionalStrings(p, [
    "id",
    "username",
    "name",
    "profile_picture_url",
    "account_type",
    "threads_profile_picture_url",
    "profile_image_url",
    "sub",
    "picture",
    "email",
    "open_id",
    "display_name",
    "avatar_url",
  ]);
  for (const key of ["followers_count", "follows_count", "media_count"]) {
    if (p[key] != null && (typeof p[key] !== "number" || !Number.isSafeInteger(p[key]))) {
      throw new ChannelProviderError(500, "internal_error", "Failed to decode provider response");
    }
  }
  if (requiredId && typeof p.id !== "string") {
    throw new ChannelProviderError(500, "internal_error", "Failed to decode provider response");
  }
  return p as Profile;
}

export function tokens(value: unknown): Tokens {
  const t = object(value);
  optionalStrings(t, ["access_token", "refresh_token", "scope", "token_type", "open_id"]);
  for (const key of ["expires_in", "refresh_expires_in"]) {
    const raw = t[key];
    if (raw == null) continue;
    if (!((typeof raw === "number" && Number.isSafeInteger(raw)) || typeof raw === "bigint")) {
      throw new ChannelProviderError(500, "internal_error", "Failed to decode provider response");
    }
    const integer = BigInt(raw);
    if (integer < -(1n << 63n) || integer >= 1n << 63n) {
      throw new ChannelProviderError(500, "internal_error", "Failed to decode provider response");
    }
    t[key] = Number(integer);
  }
  if (
    t.permissions != null &&
    (!Array.isArray(t.permissions) || t.permissions.some((v) => typeof v !== "string"))
  ) {
    throw new ChannelProviderError(500, "internal_error", "Failed to decode provider response");
  }
  return t as Tokens;
}
