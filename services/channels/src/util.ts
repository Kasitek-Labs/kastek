export class HttpError extends Error {
  constructor(
    public statusCode: number,
    message: string,
    public code = "request_failed",
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export function bad(message = "Check request fields", code = "bad_request"): never {
  throw new HttpError(400, message, code);
}

export function missing(message = "Not found", code = "not_found"): never {
  throw new HttpError(404, message, code);
}

export function conflict(message = "State conflict", code = "conflict"): never {
  throw new HttpError(409, message, code);
}

export function unauthorized(message = "Unauthorized"): never {
  throw new HttpError(401, message, "unauthorized");
}

export function iso(value: Date | string | null | undefined): string | null {
  if (value == null) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

export function jsonObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function safeErrorMessage(value: unknown, fallback = "Provider request failed"): string {
  const raw = value instanceof Error ? value.message : typeof value === "string" ? value : "";
  const message = raw.trim();
  if (!message) return fallback;
  const lower = message.toLowerCase();
  if (
    ["access_token", "refresh_token", "bearer ", "client_secret", "private_key"].some((k) =>
      lower.includes(k),
    )
  ) {
    return fallback;
  }
  return Array.from(message).slice(0, 500).join("");
}
