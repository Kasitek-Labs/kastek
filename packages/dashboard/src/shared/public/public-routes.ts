export const PUBLIC_SITE_URL = "https://kasitek.co.za";
export const DOCS_URL = "https://docs.kasitek.co.za";

export const PUBLIC_PAGES = [
  "pricing",
  "login",
  "signup",
  "register",
  "verify",
  "forgot-password",
  "reset-password",
  "auth-error",
  "invite",
  "onboarding",
  "setup",
  "activate",
] as const;

export const PUBLIC_ALIASES = new Set([
  "/pricing",
  "/login",
  "/signup",
  "/register",
  "/verify",
  "/forgot-password",
  "/reset-password",
  "/auth-error",
  "/invite",
  "/onboarding",
  "/setup",
  "/activate",
]);

export function isAliasPathname(pathname: string) {
  return PUBLIC_ALIASES.has(pathname) || pathname.startsWith("/invite/");
}

export function isPortalSlugPathname(pathname: string) {
  return /^\/portal\/[^/]+\/?$/.test(pathname);
}

export function isPublicPathname(pathname: string) {
  if (pathname === "/" || pathname === "/catalog") return true;
  if (isAliasPathname(pathname) || isPortalSlugPathname(pathname)) return true;
  return ["/growth", "/agency"].some(
    (base) =>
      pathname === base ||
      PUBLIC_PAGES.some((page) => pathname === `${base}/${page}`) ||
      pathname.startsWith(`${base}/invite/`),
  );
}

export function demoAppUrl(path = "/"): string {
  const configured = (import.meta.env.VITE_DEMO_APP_URL as string | undefined)?.trim();
  const fallback =
    typeof window !== "undefined"
      ? `${window.location.protocol}//${window.location.hostname}:3032`
      : "http://127.0.0.1:3032";
  const base = (configured || fallback).replace(/\/+$/, "");
  return new URL(path, `${base}/`).href;
}
