import { agencyApiRoutes } from "./routes";

export const AGENCY_SLUG_STORAGE_KEY = "kasitek.agency.selected-workspace-slug";

export type ApiClientErrorOptions = {
  status: number;
  code: string;
  message: string;
  retryable: boolean;
  details?: unknown;
};

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryable: boolean;
  readonly details?: unknown;

  constructor(options: ApiClientErrorOptions) {
    super(options.message);
    this.name = "ApiClientError";
    this.status = options.status;
    this.code = options.code;
    this.retryable = options.retryable;
    this.details = options.details;
  }
}

export class LiveCapabilityUnavailableError extends ApiClientError {
  constructor(message = "This capability is not available in the live API yet.", details?: unknown) {
    super({
      status: 501,
      code: "live_capability_unavailable",
      message,
      retryable: false,
      details,
    });
    this.name = "LiveCapabilityUnavailableError";
  }
}

let liveApiAllowed: boolean | null = null;

function readDemoLabFlag(): boolean {
  try {
    const flag = (globalThis as { __KASITEK_DEMO_LAB__?: unknown }).__KASITEK_DEMO_LAB__;
    return flag === true;
  } catch {
    return false;
  }
}

export function setLiveApiMode(allowed: boolean): void {
  liveApiAllowed = allowed;
}

export function isLiveApiAllowed(): boolean {
  if (liveApiAllowed === false) return false;
  if (liveApiAllowed === null && readDemoLabFlag()) return false;
  return true;
}

export function assertLiveApiAllowed(_path: string): void {
  if (!isLiveApiAllowed()) {
    throw new ApiClientError({
      status: 403,
      code: "demo_mode_blocked",
      message: "Live API calls are disabled in Demo/Lab mode.",
      retryable: false,
    });
  }
}

export function getActiveTenantSlug(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const pathSlug = window.location.pathname.match(/^\/portal\/([^/]+)/)?.[1];
    if (pathSlug) {
      const slug = decodeURIComponent(pathSlug);
      window.localStorage.setItem(AGENCY_SLUG_STORAGE_KEY, slug);
      return slug;
    }
    const stored = window.localStorage.getItem(AGENCY_SLUG_STORAGE_KEY);
    return stored && stored.trim() ? stored.trim() : null;
  } catch {
    return null;
  }
}

export function buildAgencyTenantUrl(path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (
    normalized === agencyApiRoutes.tenantBase ||
    normalized.startsWith(`${agencyApiRoutes.tenantBase}/`)
  ) {
    return normalized;
  }
  return `${agencyApiRoutes.tenantBase}${normalized}`;
}

export type ApiRequestOptions = Omit<RequestInit, "body"> & {
  body?: unknown;
  ifMatch?: string | null;
  idempotencyKey?: string | null;
  tenantSlug?: string | null;
};

const SENSITIVE_KEY_PATTERN = /token|secret|password|authorization|cookie|api[_-]?key|stack/i;
const SENSITIVE_VALUE_PATTERN =
  /\bBearer\s+\S+|\bsk_[a-zA-Z0-9_-]{8,}|\b(?:token|secret|password|api[_-]?key)\s*[:=]\s*\S+/i;
const STACK_OR_HTML_PATTERN = /\n\s*at\s+\S+|<!doctype|<html\b/i;

function defaultErrorCode(status: number): string {
  switch (status) {
    case 400:
      return "bad_request";
    case 401:
      return "unauthorized";
    case 403:
      return "forbidden";
    case 404:
      return "not_found";
    case 408:
      return "request_timeout";
    case 409:
      return "conflict";
    case 422:
      return "validation_error";
    case 429:
      return "rate_limited";
    case 501:
      return "not_implemented";
    default:
      return status >= 500 ? "server_error" : "request_failed";
  }
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 425 || status === 429 || (status >= 500 && status !== 501);
}

function sanitizeMessage(candidate: unknown, status: number): string {
  const fallback =
    status >= 500 ? "Server error. Please try again." : `Request failed with status ${status}`;
  if (typeof candidate !== "string") return fallback;
  const trimmed = candidate.trim();
  if (!trimmed) return fallback;
  if (STACK_OR_HTML_PATTERN.test(trimmed) || SENSITIVE_VALUE_PATTERN.test(trimmed)) {
    return fallback;
  }
  return trimmed.length > 500 ? `${trimmed.slice(0, 497)}...` : trimmed;
}

function sanitizeDetails(value: unknown, depth = 0): unknown {
  if (depth > 3 || value === null || value === undefined) return undefined;
  if (typeof value === "string") {
    return SENSITIVE_VALUE_PATTERN.test(value) || STACK_OR_HTML_PATTERN.test(value)
      ? "[redacted]"
      : value;
  }
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeDetails(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) continue;
      const sanitized = sanitizeDetails(entry, depth + 1);
      if (sanitized !== undefined) out[key] = sanitized;
    }
    return Object.keys(out).length ? out : undefined;
  }
  return undefined;
}

function normalizeError(payload: unknown, status: number): ApiClientError {
  if (payload && typeof payload === "object") {
    const record = payload as {
      error?: unknown;
      message?: unknown;
      code?: unknown;
      details?: unknown;
    };
    const rawCode =
      typeof record.code === "string" && record.code.trim()
        ? record.code.trim()
        : defaultErrorCode(status);
    const message = sanitizeMessage(
      typeof record.error === "string"
        ? record.error
        : typeof record.message === "string"
          ? record.message
          : undefined,
      status,
    );
    const details = sanitizeDetails(record.details);
    return new ApiClientError({
      status,
      code: rawCode,
      message,
      retryable: isRetryableStatus(status),
      details,
    });
  }
  return new ApiClientError({
    status,
    code: defaultErrorCode(status),
    message: sanitizeMessage(payload, status),
    retryable: isRetryableStatus(status),
  });
}

function isRawBodyInit(body: unknown): body is BodyInit {
  if (typeof body === "string") return true;
  if (typeof FormData !== "undefined" && body instanceof FormData) return true;
  if (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) return true;
  if (typeof Blob !== "undefined" && body instanceof Blob) return true;
  if (typeof ArrayBuffer !== "undefined" && body instanceof ArrayBuffer) return true;
  if (ArrayBuffer.isView(body)) return true;
  return false;
}

async function parseResponseBody(response: Response): Promise<unknown> {
  if (response.status === 204) return {};
  const raw = await response.text();
  if (!raw || !raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

async function executeRequest<T>(
  url: string,
  options: ApiRequestOptions = {},
  extraHeaders?: Record<string, string>,
): Promise<T> {
  assertLiveApiAllowed(url);
  const { body, ifMatch, idempotencyKey, tenantSlug: _tenantSlug, headers: initHeaders, ...rest } =
    options;
  const headers = new Headers(initHeaders);
  if (extraHeaders) {
    for (const [key, value] of Object.entries(extraHeaders)) {
      if (!headers.has(key)) headers.set(key, value);
    }
  }
  if (ifMatch) headers.set("If-Match", ifMatch);
  if (idempotencyKey) headers.set("Idempotency-Key", idempotencyKey);

  let encodedBody: BodyInit | undefined;
  if (body !== undefined) {
    if (isRawBodyInit(body)) {
      encodedBody = body;
      if (typeof body === "string" && !headers.has("Content-Type")) {
        headers.set("Content-Type", "application/json");
      }
    } else {
      encodedBody = JSON.stringify(body);
      if (!headers.has("Content-Type")) {
        headers.set("Content-Type", "application/json");
      }
    }
  }

  const response = await fetch(url, {
    credentials: "include",
    cache: "no-store",
    ...rest,
    headers,
    ...(encodedBody !== undefined ? { body: encodedBody } : {}),
  });
  const payload = await parseResponseBody(response);
  if (!response.ok) {
    throw normalizeError(payload, response.status);
  }
  return payload as T;
}

export async function growthApiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  return executeRequest<T>(path, options, {
    "X-Requested-With": "XMLHttpRequest",
  });
}

export async function growthApiUpload<T>(
  path: string,
  formData: FormData,
  options: Omit<ApiRequestOptions, "body" | "method"> = {},
): Promise<T> {
  return executeRequest<T>(
    path,
    {
      ...options,
      method: "POST",
      body: formData,
    },
    {
      "X-Requested-With": "XMLHttpRequest",
    },
  );
}

export async function agencyApiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const url = buildAgencyTenantUrl(path);
  const headers: Record<string, string> = {};
  const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
  if (!isFormData) {
    headers["Content-Type"] = "application/json";
  }
  const slug = options.tenantSlug !== undefined ? options.tenantSlug : getActiveTenantSlug();
  if (slug && slug.trim()) {
    headers["x-kasitek-tenant-slug"] = slug.trim();
  }
  return executeRequest<T>(url, options, headers);
}
