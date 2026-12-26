import type { ProductId } from "../data/types";

// Never persist raw credentials in the local simulation. A short stable
// fingerprint is enough to distinguish demo passwords without storing them.
export function fingerprintPassword(password: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < password.length; index += 1) {
    hash ^= password.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `sim:${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

export function passwordProblem(password: string): string | null {
  if (password.length < 8) return "Use at least 8 characters.";
  if (password.trim().length < 8) return "Use at least 8 characters.";
  return null;
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function initialsFor(name: string, email: string): string {
  const source = name.trim() || email.trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "KT";
  if (source.includes("@") && parts.length === 1) return source.slice(0, 2).toUpperCase();
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export function maskEmail(email: string): string {
  const [local, domain] = normalizeEmail(email).split("@");
  if (!local || !domain) return email;
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}${"•".repeat(Math.max(2, local.length - visible.length))}@${domain}`;
}

const GROWTH_LEGACY_PREFIXES = [
  "/workspace",
  "/inbox",
  "/connections",
  "/billing",
  "/campaigns",
  "/content",
  "/contacts",
  "/bookings",
  "/calendar",
  "/calls",
  "/agents",
  "/developers",
  "/templates",
  "/analytics",
  "/oauth/consent",
  "/operations/reviews",
];

function isGrowthLegacyPath(raw: string): boolean {
  const pathname = raw.split(/[?#]/, 1)[0] ?? "";
  return GROWTH_LEGACY_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function safeReturnTo(
  raw: string | null | undefined,
  product: ProductId,
  fallback: string,
): string {
  if (!raw) return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\") || raw.includes("://")) {
    return fallback;
  }
  const base = `/${product}`;
  if (raw === base || raw.startsWith(`${base}/`)) {
    if (
      raw === `${base}/login` ||
      raw === `${base}/signup` ||
      raw === `${base}/verify` ||
      raw === `${base}/forgot-password` ||
      raw === `${base}/reset-password`
    ) {
      return fallback;
    }
    return raw;
  }
  if (product === "growth" && isGrowthLegacyPath(raw)) {
    return raw;
  }
  return fallback;
}

export function newId(prefix: string): string {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replaceAll("-", "").slice(0, 10)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${random}`;
}

export function newToken(prefix: string): string {
  return `${prefix}_${newId("tok")}`;
}

export function maskedName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "there";
  return trimmed.split(/\s+/)[0] ?? trimmed;
}
