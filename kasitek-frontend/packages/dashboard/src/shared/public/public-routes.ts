export const PUBLIC_SITE_URL = "https://kasitek.co.za";
export const DOCS_URL = "https://docs.kasitek.co.za";

export function demoAppUrl(path = "/"): string {
  const configured = (import.meta.env.VITE_DEMO_APP_URL as string | undefined)?.trim();
  const fallback =
    typeof window !== "undefined"
      ? `${window.location.protocol}//${window.location.hostname}:3032`
      : "http://127.0.0.1:3032";
  const base = (configured || fallback).replace(/\/+$/, "");
  return new URL(path, `${base}/`).href;
}
