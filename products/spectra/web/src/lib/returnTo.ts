/**
 * Only same-origin absolute paths are accepted as post-login destinations.
 * Anything else (protocol-relative URLs, backslashes, control characters,
 * absolute URLs) falls back to the workspace overview.
 */
export function safeReturnTo(value: string | null | undefined): string {
  if (!value) return "/overview";
  const trimmed = value.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\") || /[\u0000-\u001f]/.test(trimmed)) {
    return "/overview";
  }
  return trimmed;
}
