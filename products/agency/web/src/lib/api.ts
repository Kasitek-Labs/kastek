"use client";

export const DEFAULT_TENANT_API_BASE_URL = "/api/tenant";
const ACTIVE_WORKSPACE_KEY = "kasitek.agency.selected-workspace-slug";
const WORKSPACE_MODE_KEY = "kasitek.agency.workspace-mode";
export const AGENCY_BUSINESSES_CHANGED = "kasitek-agency-businesses-changed";

export class TenantApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = "TenantApiError";
  }
}

export function notifyAgencyBusinessesChanged() {
  window.dispatchEvent(new Event(AGENCY_BUSINESSES_CHANGED));
}

export function getTenantApiBaseUrl() {
  return DEFAULT_TENANT_API_BASE_URL;
}

export function tenantApiUrl(path: string) {
  return `${getTenantApiBaseUrl()}${path.startsWith("/") ? path : `/${path}`}`;
}

export function selectAgencyWorkspace(slug: string) {
  if (typeof window !== "undefined") {
    window.localStorage.setItem(ACTIVE_WORKSPACE_KEY, slug);
  }
}

export function setWorkspaceMode(enabled: boolean) {
  if (typeof window === "undefined") return;
  if (enabled) window.sessionStorage.setItem(WORKSPACE_MODE_KEY, "1");
  else window.sessionStorage.removeItem(WORKSPACE_MODE_KEY);
}

export function isWorkspaceMode() {
  if (typeof window === "undefined") return false;
  return window.sessionStorage.getItem(WORKSPACE_MODE_KEY) === "1";
}

export function openAgencyWorkspace(slug: string, path = "/") {
  selectAgencyWorkspace(slug);
  setWorkspaceMode(true);
  if (typeof window !== "undefined") window.location.assign(path);
}

function activeWorkspaceSlug() {
  if (typeof window === "undefined") return null;
  const pathSlug = window.location.pathname.match(/^\/portal\/([^/]+)/)?.[1];
  if (pathSlug) {
    const slug = decodeURIComponent(pathSlug);
    selectAgencyWorkspace(slug);
    return slug;
  }
  return window.localStorage.getItem(ACTIVE_WORKSPACE_KEY);
}

export function getAgencyWorkspaceSlug() {
  return activeWorkspaceSlug();
}

export async function tenantFetch<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set("Content-Type", "application/json");
  const workspaceSlug = activeWorkspaceSlug();
  if (workspaceSlug) headers.set("x-kasitek-tenant-slug", workspaceSlug);
  const response = await fetch(tenantApiUrl(path), {
    credentials: "include",
    ...init,
    headers,
  });

  const payload = (await response.json().catch(() => ({}))) as T & {
    error?: string;
  };
  if (!response.ok) {
    throw new TenantApiError(response.status,
      payload.error || `Request failed with status ${response.status}`,
    );
  }

  return payload;
}

export async function tenantDownload(path: string, signal?: AbortSignal): Promise<Blob> {
  const headers = new Headers();
  const workspaceSlug = activeWorkspaceSlug();
  if (workspaceSlug) headers.set("x-kasitek-tenant-slug", workspaceSlug);
  const response = await fetch(tenantApiUrl(path), { credentials: "include", headers, signal, cache: "no-store" });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({})) as { error?: string };
    throw new Error(payload.error || `Request failed with status ${response.status}`);
  }
  return response.blob();
}
