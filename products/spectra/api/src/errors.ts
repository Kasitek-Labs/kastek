export class SpectraError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "SpectraError";
  }
}

export const notFound = (what: string) => new SpectraError(404, "NOT_FOUND", `${what} not found`);
export const forbidden = (message = "You do not have permission to perform this action") => new SpectraError(403, "FORBIDDEN", message);
export const conflict = (code: string, message: string) => new SpectraError(409, code, message);
export const badRequest = (message: string, code = "INVALID_INPUT") => new SpectraError(400, code, message);
export const quotaExceeded = (message: string) => new SpectraError(429, "QUOTA_EXCEEDED", message);
