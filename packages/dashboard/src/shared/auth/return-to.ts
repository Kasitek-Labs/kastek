import type { ProductId } from "../data/types";
import { safeReturnTo } from "../simulation/auth";

const AUTH_ENTRY_SEGMENTS = new Set([
  "login",
  "signup",
  "register",
  "verify",
  "forgot-password",
  "reset-password",
  "auth-error",
]);

/**
 * Returns a safe, product-scoped path, rejecting auth entry routes so a
 * return path cannot bounce back into the sign-in flow.
 */
export function productReturnTo(
  raw: string | null | undefined,
  product: ProductId,
): string | null {
  const safe = safeReturnTo(raw, product, "");
  if (!safe) return null;
  const pathname = safe.split(/[?#]/, 1)[0] ?? "";
  const base = `/${product}`;
  if (pathname === base) return safe;
  if (!pathname.startsWith(`${base}/`)) {
    if (product === "growth") return safe;
    return null;
  }
  const segment = pathname.slice(base.length + 1).split("/")[0];
  if (segment && AUTH_ENTRY_SEGMENTS.has(segment)) return null;
  return safe;
}

export function productLoginPath(
  product: ProductId,
  rawReturnTo: string | null | undefined,
  params: Record<string, string | undefined> = {},
): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) query.set(key, value);
  }
  const returnTo = productReturnTo(rawReturnTo, product);
  if (returnTo) query.set("returnTo", returnTo);
  const search = query.toString();
  return `/${product}/login${search ? `?${search}` : ""}`;
}

export function productPathWithReturnTo(
  path: string,
  product: ProductId,
  rawReturnTo: string | null | undefined,
): string {
  const returnTo = productReturnTo(rawReturnTo, product);
  if (!returnTo) return path;
  const [base, existing = ""] = path.split("?", 2);
  const query = new URLSearchParams(existing);
  query.set("returnTo", returnTo);
  return `${base}?${query.toString()}`;
}
