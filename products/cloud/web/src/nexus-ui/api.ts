export interface ApiErrorPayload {
  code?: string;
  message?: string;
  details?: Record<string, unknown>;
  requestId?: string;
}

export class ApiError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;
  requestId?: string;
  retryAfterSeconds?: number;

  constructor(
    status: number,
    code: string,
    message: string,
    options: {
      details?: Record<string, unknown>;
      requestId?: string;
      retryAfterSeconds?: number;
    } = {},
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = options.details;
    this.requestId = options.requestId;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

export interface NexusTransport {
  /** Resolve a public Agent Server `/v1/...` path. */
  apiUrl: (path: string) => string;
  /** Resolve a protocol `/ui/...` path. */
  uiUrl: (path: string) => string;
  /** Additional request headers, such as a browser-direct bearer credential. */
  headers?: () => Record<string, string>;
  credentials: RequestCredentials;
  fetchImpl?: typeof fetch;
}

export const CLOUD_SESSION_EXPIRED_CODE = "CLOUD_SESSION_EXPIRED";
export const CLOUD_SESSION_EXPIRED_EVENT = "kasitek:cloud-session-expired";

export interface CloudSessionExpiredDetail {
  status: number;
  code: string;
  message: string;
}

export type UnauthorizedHandler = (error?: ApiError) => void;

let activeTransport: NexusTransport | null = null;
let csrfToken = "";
let unauthorizedHandler: UnauthorizedHandler | null = null;
const transportListeners = new Set<() => void>();

/** Subscribe to connection changes so per-connection caches can be discarded. */
export function subscribeNexusTransport(listener: () => void): () => void {
  transportListeners.add(listener);
  return () => {
    transportListeners.delete(listener);
  };
}

/** Bind the active immutable connection transport. Called before rendering a workspace. */
export function setNexusTransport(transport: NexusTransport | null): void {
  activeTransport = transport;
  for (const listener of transportListeners) listener();
}

export function getNexusTransport(): NexusTransport | null {
  return activeTransport;
}

export function resolveUiUrl(path: string): string {
  if (activeTransport) return activeTransport.uiUrl(path);
  if (path === "/ui") return "/ui";
  if (path.startsWith("/ui/")) return path;
  return path;
}

export function apiUrl(path: string): string {
  const normalized = path.startsWith("/v1/") ? path : `/v1${path.startsWith("/") ? path : `/${path}`}`;
  if (activeTransport) return activeTransport.apiUrl(normalized);
  return normalized;
}

export function setCsrfToken(token: string): void {
  csrfToken = token;
}

export function getCsrfToken(): string {
  return csrfToken;
}

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler;
}

export function isCloudSessionExpiredError(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === "object" &&
      "code" in error &&
      (error as { code?: unknown }).code === CLOUD_SESSION_EXPIRED_CODE,
  );
}

export function isProviderCredentialError(error: unknown): boolean {
  if (!error || typeof error !== "object" || !("code" in error)) return false;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" && (code === "INVALID_CREDENTIALS" || code.startsWith("PROVIDER_"));
}

/** Notify listeners that a Cloud login expired without invalidating the host pairing. */
export function dispatchCloudSessionExpired(
  error?: { status?: number; code?: string; message?: string },
): void {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
  const detail: CloudSessionExpiredDetail = {
    status: typeof error?.status === "number" ? error.status : 401,
    code: typeof error?.code === "string" ? error.code : CLOUD_SESSION_EXPIRED_CODE,
    message:
      typeof error?.message === "string" && error.message
        ? error.message
        : "Your Nexus sign-in needs refreshing.",
  };
  const event =
    typeof CustomEvent === "function"
      ? new CustomEvent<CloudSessionExpiredDetail>(CLOUD_SESSION_EXPIRED_EVENT, { detail })
      : Object.assign(new Event(CLOUD_SESSION_EXPIRED_EVENT), { detail });
  window.dispatchEvent(event);
}

/** Called by long-lived stream transports when a session is revoked mid-stream. */
export function notifyUnauthorized(error?: ApiError): void {
  if (error && isCloudSessionExpiredError(error)) dispatchCloudSessionExpired(error);
  unauthorizedHandler?.(error);
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 0) return error.message;
    // Request IDs help support diagnose server failures; client errors (auth,
    // validation, rate limits) should stay readable and action-oriented.
    const suffix = error.requestId && error.status >= 500 ? ` (request ${error.requestId})` : "";
    return `${error.message}${suffix}`;
  }
  return error instanceof Error ? error.message : String(error);
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
  skipUnauthorizedHandler?: boolean;
  headers?: Record<string, string>;
}

function fetcher(): typeof fetch {
  return activeTransport?.fetchImpl ?? fetch;
}

async function requestJson<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? "GET";
  const headers: Record<string, string> = {
    accept: "application/json",
    ...(activeTransport?.headers?.() ?? {}),
    ...(options.headers ?? {}),
  };
  if (options.body !== undefined) headers["content-type"] = "application/json";
  let response: Response;
  try {
    response = await fetcher()(path, {
      method,
      headers,
      credentials: activeTransport?.credentials ?? "same-origin",
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
    });
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === "AbortError") throw cause;
    throw new ApiError(0, "NETWORK_ERROR", "Unable to reach the Nexus server. Check your connection and retry.");
  }
  const text = await response.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = text;
    }
  }
  if (!response.ok) {
    const envelope =
      payload && typeof payload === "object" && "error" in payload
        ? (payload as { error?: ApiErrorPayload }).error
        : undefined;
    const retryAfter = Number(response.headers.get("retry-after"));
    const code = envelope?.code ?? `HTTP_${response.status}`;
    const error = new ApiError(response.status, code, envelope?.message ?? `Request failed with HTTP ${response.status}`, {
      ...(envelope?.details ? { details: envelope.details } : {}),
      ...(envelope?.requestId ? { requestId: envelope.requestId } : {}),
      ...(Number.isFinite(retryAfter) && retryAfter > 0 ? { retryAfterSeconds: retryAfter } : {}),
    });
    if (response.status === 401) {
      if (isCloudSessionExpiredError(error)) {
        // Cloud login expiry is recovered by signing in again; it must not be
        // mistaken for Agent Server pairing revocation.
        dispatchCloudSessionExpired(error);
        if (!options.skipUnauthorizedHandler) unauthorizedHandler?.(error);
      } else if (!isProviderCredentialError(error) && !options.skipUnauthorizedHandler) {
        // A provider rejecting its own API key is a provider error, not an
        // expired Nexus session. Keep the user signed in so the picker can show guidance.
        unauthorizedHandler?.(error);
      }
    }
    throw error;
  }
  return payload as T;
}

export function uiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  return requestJson<T>(resolveUiUrl(path), options);
}

/** Calls the public /v1 API through the configured same-origin session adapter. */
export function apiV1<T>(
  method: RequestOptions["method"],
  path: string,
  body?: unknown,
  options: {
    signal?: AbortSignal;
    skipUnauthorizedHandler?: boolean;
    headers?: Record<string, string>;
  } = {},
): Promise<T> {
  return requestJson<T>(apiUrl(path), {
    method,
    ...(body !== undefined ? { body } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
    ...(options.skipUnauthorizedHandler ? { skipUnauthorizedHandler: true } : {}),
    ...(options.headers ? { headers: options.headers } : {}),
  });
}

/** Binary uploads through the configured API adapter (knowledge upload parts). */
export async function apiV1Binary(
  method: "PUT" | "POST",
  path: string,
  body: Blob | ArrayBuffer | string,
  contentType = "application/octet-stream",
): Promise<unknown> {
  const headers: Record<string, string> = {
    accept: "application/json",
    ...(activeTransport?.headers?.() ?? {}),
    "content-type": contentType,
  };
  let response: Response;
  try {
    response = await fetcher()(apiUrl(path), {
      method,
      headers,
      credentials: activeTransport?.credentials ?? "same-origin",
      body,
    });
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "Unable to reach the Nexus server. Check your connection and retry.");
  }
  const text = await response.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = text;
    }
  }
  if (!response.ok) {
    const envelope =
      payload && typeof payload === "object" && "error" in payload
        ? (payload as { error?: ApiErrorPayload }).error
        : undefined;
    throw new ApiError(response.status, envelope?.code ?? `HTTP_${response.status}`, envelope?.message ?? `Request failed with HTTP ${response.status}`, {
      ...(envelope?.details ? { details: envelope.details } : {}),
      ...(envelope?.requestId ? { requestId: envelope.requestId } : {}),
    });
  }
  return payload;
}

/** Binary downloads through the configured API adapter (knowledge document viewer). */
export async function apiV1Blob(path: string): Promise<{ blob: Blob; contentType: string }> {
  const headers: Record<string, string> = {
    ...(activeTransport?.headers?.() ?? {}),
  };
  let response: Response;
  try {
    response = await fetcher()(apiUrl(path), {
      method: "GET",
      headers,
      credentials: activeTransport?.credentials ?? "same-origin",
    });
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "Unable to reach the Nexus server. Check your connection and retry.");
  }
  if (!response.ok) {
    const text = await response.text();
    let payload: unknown = null;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = text;
      }
    }
    const envelope =
      payload && typeof payload === "object" && "error" in payload
        ? (payload as { error?: ApiErrorPayload }).error
        : undefined;
    throw new ApiError(response.status, envelope?.code ?? `HTTP_${response.status}`, envelope?.message ?? `Request failed with HTTP ${response.status}`, {
      ...(envelope?.details ? { details: envelope.details } : {}),
      ...(envelope?.requestId ? { requestId: envelope.requestId } : {}),
    });
  }
  return {
    blob: await response.blob(),
    contentType: response.headers.get("content-type") ?? "application/octet-stream",
  };
}

export function uiEndpoint<T>(
  method: RequestOptions["method"],
  path: string,
  body?: unknown,
  options: { signal?: AbortSignal; skipUnauthorizedHandler?: boolean } = {},
): Promise<T> {
  return uiRequest<T>(path, {
    method,
    ...(body !== undefined ? { body } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
    ...(options.skipUnauthorizedHandler ? { skipUnauthorizedHandler: true } : {}),
  });
}
