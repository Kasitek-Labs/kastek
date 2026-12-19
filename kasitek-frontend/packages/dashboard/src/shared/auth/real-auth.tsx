import * as React from "react";

import type { MembershipRole } from "@/shared/simulation/identity";
import { buildTenantThemeStyle, TENANT_THEME_KEYS } from "./tenant-theme";

export type AuthMode = "simulation" | "real";
export type RealAuthProduct = "growth" | "agency" | "demo";

export type GrowthUserRow = {
  id: string;
  name: string | null;
  email: string;
  phone?: string | null;
  image?: string | null;
  emailVerified?: string | boolean | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export type GrowthOrgRow = {
  id: string;
  name: string;
  slug: string;
  logo: string | null;
  ownerId: string;
  reportingTimezone?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export type TenantUser = {
  id: string;
  workspaceId: string;
  workspaceSlug: string;
  email: string;
  name?: string | null;
  roles: string[];
  agencyPartner: boolean;
};

export type ClientUser = {
  id: string;
  workspaceId: string;
  workspaceSlug: string;
  tenantClientId: string;
  tenantClientName: string;
  email: string;
  name?: string | null;
  roles: string[];
};

export type AgencySessionPayload =
  | { audience: "tenant"; user: TenantUser }
  | { audience: "client"; clientUser: ClientUser };

export type AgencyContinueResponse = {
  audience?: "tenant" | "client" | "partner";
  availableAudiences?: Array<"tenant" | "client" | "partner">;
  nextStep:
    | "password"
    | "setup_link_sent"
    | "partner_login"
    | "choose_audience"
    | "not_found";
  email?: string;
  activationUrl?: string;
  portalUrl?: string;
  expiresAt?: string;
};

export type PublicWorkspaceContext = {
  id: string;
  slug: string;
  displayName: string;
};

export type PublicBrandingContext = {
  displayName?: string | null;
  primaryColor?: string | null;
  secondaryColor?: string | null;
  logoUrl?: string | null;
  widgetConfig?: Record<string, unknown> | null;
  customDomain?: string | null;
};

export type PublicTenantContext = {
  workspace: PublicWorkspaceContext | null;
  branding: PublicBrandingContext | null;
};

export type GrowthInvitationPreview = {
  id: string;
  orgId: string;
  orgName: string;
  orgLogo: string | null;
  email: string;
  role: string;
  expiresAt: string;
  acceptedAt: string | null;
  invitedByName: string | null;
};

export type AgencyAdminInvitePreview = {
  email: string;
  name: string | null;
  workspaceDisplayName: string;
  workspaceSlug: string;
  isValid: boolean;
  expiresAt: string;
};

export type AgencyClientInvitePreview = {
  workspaceId: string;
  workspaceSlug: string;
  workspaceDisplayName: string;
  tenantClientId: string;
  tenantClientName: string;
  tenantClientUserId: string;
  email: string;
  name: string | null;
  expiresAt: string;
  isValid: boolean;
  acceptedAt: string | null;
  revokedAt: string | null;
};

export type RealUser = {
  id: string;
  name: string;
  email: string;
  image: string | null;
  emailVerified: boolean;
  createdAt: string | null;
  audience?: "tenant" | "client";
  agencyPartner?: boolean;
  roles?: string[];
  tenantClientId?: string;
  tenantClientName?: string;
};

export type RealWorkspace = {
  id: string;
  name: string;
  slug: string;
  logo: string | null;
  ownerId: string | null;
  role: MembershipRole;
  clientId?: string;
  createdAt: string | null;
  timezone: string;
};

export type RealAuthSnapshot = {
  mode: AuthMode;
  product: RealAuthProduct;
  loading: boolean;
  error: string | null;
  user: RealUser | null;
  unverified: boolean;
  workspaces: RealWorkspace[];
  activeWorkspaceId: string | null;
  tenantContext: PublicTenantContext;
  tenantLoading: boolean;
  brandName: string;
};

export type RealAuthContextValue = RealAuthSnapshot & {
  refresh: () => Promise<void>;
  growthLoginUrl: (opts?: { signup?: boolean; returnTo?: string | null }) => string;
  growthSetActiveWorkspace: (orgId: string) => Promise<boolean>;
  growthCreateOrg: (input: { name: string; logo?: string | null }) => Promise<GrowthOrgRow>;
  agencyContinue: (input: {
    email: string;
    audience?: "tenant" | "client" | "partner";
  }) => Promise<AgencyContinueResponse>;
  agencyLogin: (
    email: string,
    password: string,
  ) => Promise<AgencySessionPayload>;
  agencyPartnerStartUrl: (opts?: {
    intent?: "login" | "register";
    provider?: "google";
    returnTo?: string | null;
  }) => string;
  logout: (opts?: { allDevices?: boolean }) => Promise<void>;
};

const TENANT_API_BASE = "/api/tenant";
const AGENCY_SLUG_KEY = "kasitek.agency.selected-workspace-slug";
export const DEFAULT_TENANT_NAME = "Portal";

const EMPTY_TENANT_CONTEXT: PublicTenantContext = {
  workspace: null,
  branding: null,
};

export class TenantApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "TenantApiError";
  }
}

export function normalizeTenantContext(payload: unknown): PublicTenantContext {
  if (!payload || typeof payload !== "object") return { workspace: null, branding: null };
  const data = payload as {
    workspace?: { id?: string; slug?: string; displayName?: string } | null;
    branding?: {
      displayName?: string | null;
      primaryColor?: string | null;
      secondaryColor?: string | null;
      logoUrl?: string | null;
      widgetConfig?: Record<string, unknown> | null;
      customDomain?: string | null;
    } | null;
  };
  const workspace =
    data.workspace && data.workspace.id && data.workspace.slug && data.workspace.displayName
      ? {
          id: data.workspace.id,
          slug: data.workspace.slug,
          displayName: data.workspace.displayName,
        }
      : null;
  const branding = data.branding
    ? {
        displayName: data.branding.displayName ?? null,
        primaryColor: data.branding.primaryColor ?? null,
        secondaryColor: data.branding.secondaryColor ?? null,
        logoUrl: data.branding.logoUrl ?? null,
        widgetConfig: data.branding.widgetConfig ?? null,
        customDomain: data.branding.customDomain ?? null,
      }
    : null;
  return { workspace, branding };
}

export function getTenantDisplayName(context: PublicTenantContext | null | undefined): string {
  return (
    context?.branding?.displayName ||
    context?.workspace?.displayName ||
    DEFAULT_TENANT_NAME
  );
}

function activeTenantSlug(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const pathSlug = window.location.pathname.match(/^\/portal\/([^/]+)/)?.[1];
    if (pathSlug) {
      const slug = decodeURIComponent(pathSlug);
      window.localStorage.setItem(AGENCY_SLUG_KEY, slug);
      return slug;
    }
    const stored = window.localStorage.getItem(AGENCY_SLUG_KEY);
    return stored && stored.trim() ? stored.trim() : null;
  } catch {
    return null;
  }
}

export function tenantApiUrl(path: string): string {
  return `${TENANT_API_BASE}${path.startsWith("/") ? path : `/${path}`}`;
}

async function tenantFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set("Content-Type", "application/json");
  const slug = activeTenantSlug();
  if (slug) headers.set("x-kasitek-tenant-slug", slug);
  const response = await fetch(tenantApiUrl(path), {
    credentials: "include",
    cache: "no-store",
    ...init,
    headers,
  });
  const payload = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) {
    throw new TenantApiError(
      response.status,
      payload.error || `Request failed with status ${response.status}`,
    );
  }
  return payload;
}

async function fetchTenantContext(): Promise<PublicTenantContext> {
  try {
    const payload = await tenantFetch<unknown>("/api/public/tenant-context", {
      method: "GET",
    });
    return normalizeTenantContext(payload);
  } catch {
    return EMPTY_TENANT_CONTEXT;
  }
}

async function growthJson<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set("X-Requested-With", "XMLHttpRequest");
  if (init?.body !== undefined) headers.set("Content-Type", "application/json");
  const response = await fetch(path, {
    credentials: "include",
    cache: "no-store",
    ...init,
    headers,
  });
  const payload = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) {
    const message =
      typeof payload.error === "string"
        ? payload.error
        : `Request failed with status ${response.status}`;
    const error = new Error(message) as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  return payload;
}

export function growthLoginUrl(opts?: {
  signup?: boolean;
  returnTo?: string | null;
}): string {
  const raw = opts?.returnTo;
  const safe =
    raw &&
    raw.startsWith("/") &&
    !raw.startsWith("//") &&
    !raw.includes("\\") &&
    !/[\x00-\x1f\x7f]/.test(raw) &&
    !/^\/(growth|agency)?\/?(login|signup|register|verify|forgot-password|reset-password|auth-error)(\/|$|\?)/.test(
      raw,
    )
      ? raw
      : "/growth/campaigns";
  const params = new URLSearchParams({ returnTo: safe });
  if (opts?.signup) params.set("screen", "signup");
  return `/api/auth/login?${params.toString()}`;
}

export async function growthFetchInvitation(
  token: string,
): Promise<GrowthInvitationPreview> {
  const payload = await growthJson<{ invitation: GrowthInvitationPreview }>(
    `/api/invitations/${encodeURIComponent(token)}`,
  );
  return payload.invitation;
}

export async function growthAcceptInvitation(token: string): Promise<GrowthOrgRow> {
  const payload = await growthJson<{ org: GrowthOrgRow }>(
    `/api/invitations/${encodeURIComponent(token)}/accept`,
    { method: "POST", body: "{}" },
  );
  return payload.org;
}

export async function agencyFetchAdminInvite(
  token: string,
): Promise<AgencyAdminInvitePreview> {
  const payload = await tenantFetch<{ invite: AgencyAdminInvitePreview }>(
    `/api/auth/admin-invite?token=${encodeURIComponent(token)}`,
    { method: "GET" },
  );
  return payload.invite;
}

export async function agencyAcceptAdminInvite(
  token: string,
  input: { password: string; name?: string | null },
): Promise<void> {
  await tenantFetch("/api/auth/accept-admin-invite", {
    method: "POST",
    body: JSON.stringify({
      token,
      password: input.password,
      ...(input.name ? { name: input.name } : {}),
    }),
  });
}

export async function agencyFetchClientInvite(
  token: string,
): Promise<AgencyClientInvitePreview> {
  const payload = await tenantFetch<{ invite: AgencyClientInvitePreview }>(
    `/api/client-auth/invite?token=${encodeURIComponent(token)}`,
    { method: "GET" },
  );
  return payload.invite;
}

export async function agencyAcceptClientInvite(
  token: string,
  input: { password: string; name?: string | null },
): Promise<void> {
  await tenantFetch("/api/client-auth/accept-invite", {
    method: "POST",
    body: JSON.stringify({
      token,
      password: input.password,
      ...(input.name ? { name: input.name } : {}),
    }),
  });
}

function toRealGrowthUser(row: GrowthUserRow): RealUser {
  const name = (row.name ?? "").trim() || row.email;
  return {
    id: row.id,
    name,
    email: row.email,
    image: row.image ?? null,
    emailVerified: true,
    createdAt: row.createdAt ?? null,
    audience: "tenant",
  };
}

function toRealGrowthWorkspace(org: GrowthOrgRow, userId: string): RealWorkspace {
  return {
    id: org.id,
    name: org.name,
    slug: org.slug,
    logo: org.logo ?? null,
    ownerId: org.ownerId ?? null,
    role: org.ownerId === userId ? "owner" : "admin",
    createdAt: org.createdAt ?? null,
    timezone: org.reportingTimezone || "Africa/Johannesburg",
  };
}

function mapTenantRole(roles: string[]): MembershipRole {
  if (roles.includes("owner")) return "owner";
  if (roles.includes("admin")) return "admin";
  if (roles.includes("billing")) return "billing";
  return "member";
}

const RealAuthContext = React.createContext<RealAuthContextValue | null>(null);

function GrowthSessionActivity() {
  React.useEffect(() => {
    let lastSent = 0;
    let pending = false;
    async function record(event: Event) {
      if (
        !event.isTrusted ||
        document.visibilityState !== "visible" ||
        pending ||
        Date.now() - lastSent < 60_000
      ) {
        return;
      }
      pending = true;
      lastSent = Date.now();
      try {
        const response = await fetch("/api/auth/activity", {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            "X-Requested-With": "XMLHttpRequest",
          },
          body: "{}",
        });
        if (response.status === 401) {
          const returnTo = window.location.pathname + window.location.search;
          window.location.assign(`/login?returnTo=${encodeURIComponent(returnTo)}`);
        }
      } catch {
        // A temporary network failure does not claim the server renewed the session.
      } finally {
        pending = false;
      }
    }
    document.addEventListener("pointerdown", record, { passive: true });
    document.addEventListener("keydown", record);
    document.addEventListener("wheel", record, { passive: true });
    return () => {
      document.removeEventListener("pointerdown", record);
      document.removeEventListener("keydown", record);
      document.removeEventListener("wheel", record);
    };
  }, []);
  return null;
}

export function RealAuthProvider({
  product = "demo",
  children,
}: {
  product?: RealAuthProduct;
  children: React.ReactNode;
}) {
  const mode: AuthMode = product === "growth" || product === "agency" ? "real" : "simulation";
  const [loading, setLoading] = React.useState(mode === "real");
  const [tenantLoading, setTenantLoading] = React.useState(
    mode === "real" && product === "agency",
  );
  const [error, setError] = React.useState<string | null>(null);
  const [user, setUser] = React.useState<RealUser | null>(null);
  const [unverified, setUnverified] = React.useState(false);
  const [workspaces, setWorkspaces] = React.useState<RealWorkspace[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = React.useState<string | null>(null);
  const [tenantContext, setTenantContext] = React.useState<PublicTenantContext>(
    EMPTY_TENANT_CONTEXT,
  );

  const userRef = React.useRef(user);
  userRef.current = user;
  const tenantContextRef = React.useRef(tenantContext);
  tenantContextRef.current = tenantContext;

  const applyAgencyPayload = React.useCallback(
    (payload: AgencySessionPayload, context: PublicTenantContext) => {
      if (payload.audience === "tenant") {
        const tenant = payload.user;
        const workspace = context.workspace ?? {
          id: tenant.workspaceId,
          slug: tenant.workspaceSlug,
          displayName:
            context.branding?.displayName || tenant.workspaceSlug || "Workspace",
        };
        const role = mapTenantRole(tenant.roles ?? []);
        setUser({
          id: tenant.id,
          name: (tenant.name ?? "").trim() || tenant.email,
          email: tenant.email,
          image: null,
          emailVerified: true,
          createdAt: null,
          audience: "tenant",
          roles: tenant.roles ?? [],
          agencyPartner: tenant.agencyPartner,
        });
        setWorkspaces([
          {
            id: workspace.id,
            name: workspace.displayName,
            slug: workspace.slug,
            logo: context.branding?.logoUrl ?? null,
            ownerId: role === "owner" ? tenant.id : null,
            role,
            createdAt: null,
            timezone: "Africa/Johannesburg",
          },
        ]);
        setActiveWorkspaceId(workspace.id);
        setUnverified(false);
        return;
      }
      const client = payload.clientUser;
      const workspace = context.workspace ?? {
        id: client.workspaceId,
        slug: client.workspaceSlug,
        displayName: client.tenantClientName || client.workspaceSlug || "Workspace",
      };
      setUser({
        id: client.id,
        name: (client.name ?? "").trim() || client.email,
        email: client.email,
        image: null,
        emailVerified: true,
        createdAt: null,
        audience: "client",
        roles: client.roles ?? [],
        tenantClientId: client.tenantClientId,
        tenantClientName: client.tenantClientName,
      });
      setWorkspaces([
        {
          id: workspace.id,
          name: workspace.displayName,
          slug: workspace.slug,
          logo: context.branding?.logoUrl ?? null,
          ownerId: null,
          role: "reviewer",
          clientId: client.tenantClientId,
          createdAt: null,
          timezone: "Africa/Johannesburg",
        },
      ]);
      setActiveWorkspaceId(workspace.id);
      setUnverified(false);
    },
    [],
  );

  const bootstrapGrowth = React.useCallback(async (signal?: { cancelled: boolean }) => {
    setLoading(true);
    setError(null);
    try {
      const meRes = await fetch("/api/auth/me", {
        credentials: "include",
        cache: "no-store",
      });
      if (meRes.status === 401) {
        if (signal?.cancelled) return;
        setUser(null);
        setWorkspaces([]);
        setActiveWorkspaceId(null);
        setUnverified(false);
        return;
      }
      if (meRes.status === 403) {
        if (signal?.cancelled) return;
        setUser(null);
        setWorkspaces([]);
        setActiveWorkspaceId(null);
        setUnverified(true);
        return;
      }
      if (!meRes.ok) throw new Error(`Request failed with status ${meRes.status}`);
      const me = (await meRes.json()) as { user: GrowthUserRow };
      let orgs: { orgs: GrowthOrgRow[]; activeOrgId: string | null };
      try {
        orgs = await growthJson<{ orgs: GrowthOrgRow[]; activeOrgId: string | null }>(
          "/api/orgs",
        );
      } catch (orgError) {
        if ((orgError as { status?: number }).status === 401) {
          if (signal?.cancelled) return;
          setUser(null);
          setWorkspaces([]);
          setActiveWorkspaceId(null);
          setUnverified(false);
          return;
        }
        throw orgError;
      }
      if (signal?.cancelled) return;
      const nextUser = toRealGrowthUser(me.user);
      const nextWorkspaces = orgs.orgs.map((org) => toRealGrowthWorkspace(org, nextUser.id));
      setUser(nextUser);
      setWorkspaces(nextWorkspaces);
      setActiveWorkspaceId(
        orgs.activeOrgId && nextWorkspaces.some((item) => item.id === orgs.activeOrgId)
          ? orgs.activeOrgId
          : nextWorkspaces[0]?.id ?? null,
      );
      setUnverified(false);
    } catch (err) {
      if (signal?.cancelled) return;
      setError(err instanceof Error ? err.message : "Could not load your session.");
      setUser(null);
      setWorkspaces([]);
      setActiveWorkspaceId(null);
      setUnverified(false);
    } finally {
      if (!signal?.cancelled) setLoading(false);
    }
  }, []);

  const bootstrapAgency = React.useCallback(
    async (signal?: { cancelled: boolean }) => {
      setLoading(true);
      setTenantLoading(true);
      setError(null);
      const [contextResult, sessionResult] = await Promise.allSettled([
        fetchTenantContext(),
        tenantFetch<AgencySessionPayload>("/api/auth/session", { method: "GET" }),
      ]);
      if (signal?.cancelled) return;
      const nextContext =
        contextResult.status === "fulfilled" ? contextResult.value : EMPTY_TENANT_CONTEXT;
      setTenantContext(nextContext);
      tenantContextRef.current = nextContext;
      setTenantLoading(false);
      if (sessionResult.status === "fulfilled") {
        applyAgencyPayload(sessionResult.value, nextContext);
      } else {
        setUser(null);
        setWorkspaces([]);
        setActiveWorkspaceId(null);
        setUnverified(false);
      }
      setLoading(false);
    },
    [applyAgencyPayload],
  );

  React.useEffect(() => {
    if (mode !== "real") return;
    const signal = { cancelled: false };
    if (product === "growth") void bootstrapGrowth(signal);
    else if (product === "agency") void bootstrapAgency(signal);
    return () => {
      signal.cancelled = true;
    };
  }, [bootstrapAgency, bootstrapGrowth, mode, product]);

  React.useEffect(() => {
    if (mode !== "real" || product !== "agency") return;
    const root = document.documentElement;
    for (const key of TENANT_THEME_KEYS) root.style.removeProperty(key);
    const style = buildTenantThemeStyle(tenantContext);
    for (const [key, value] of Object.entries(style)) root.style.setProperty(key, value);
  }, [mode, product, tenantContext]);

  React.useEffect(() => {
    if (mode !== "real" || product !== "agency") return;
    if (tenantContext.workspace || tenantContext.branding) {
      document.title = getTenantDisplayName(tenantContext);
    }
  }, [mode, product, tenantContext]);

  const refresh = React.useCallback(async () => {
    if (mode !== "real") return;
    if (product === "growth") await bootstrapGrowth();
    else if (product === "agency") await bootstrapAgency();
  }, [bootstrapAgency, bootstrapGrowth, mode, product]);

  const growthSetActiveWorkspace = React.useCallback(
    async (orgId: string) => {
      if (mode !== "real" || product !== "growth") return false;
      try {
        await growthJson<{ ok: boolean }>("/api/orgs/set-active", {
          method: "POST",
          body: JSON.stringify({ orgId }),
        });
        setActiveWorkspaceId(orgId);
        return true;
      } catch {
        return false;
      }
    },
    [mode, product],
  );

  const growthCreateOrg = React.useCallback(
    async (input: { name: string; logo?: string | null }) => {
      if (mode !== "real" || product !== "growth") {
        throw new Error("Real authentication is not enabled.");
      }
      const body: Record<string, unknown> = { name: input.name };
      if (input.logo !== undefined) body.logo = input.logo;
      const created = await growthJson<{ org: GrowthOrgRow }>("/api/orgs", {
        method: "POST",
        body: JSON.stringify(body),
      });
      try {
        await growthJson<{ ok: boolean }>("/api/orgs/set-active", {
          method: "POST",
          body: JSON.stringify({ orgId: created.org.id }),
        });
        setActiveWorkspaceId(created.org.id);
      } catch {
        // The organisation still exists if selecting it fails.
      }
      try {
        const orgs = await growthJson<{ orgs: GrowthOrgRow[]; activeOrgId: string | null }>(
          "/api/orgs",
        );
        const currentUser = userRef.current;
        if (currentUser) {
          const nextWorkspaces = orgs.orgs.map((org) =>
            toRealGrowthWorkspace(org, currentUser.id),
          );
          setWorkspaces(nextWorkspaces);
          setActiveWorkspaceId(
            orgs.activeOrgId && nextWorkspaces.some((item) => item.id === orgs.activeOrgId)
              ? orgs.activeOrgId
              : created.org.id,
          );
        }
      } catch {
        // Keep the created organisation as the active workspace.
      }
      return created.org;
    },
    [mode, product],
  );

  const agencyContinue = React.useCallback(
    async (input: { email: string; audience?: "tenant" | "client" | "partner" }) => {
      if (mode !== "real" || product !== "agency") {
        throw new Error("Real authentication is not enabled.");
      }
      const body: Record<string, unknown> = { email: input.email };
      if (input.audience) body.audience = input.audience;
      return tenantFetch<AgencyContinueResponse>("/api/auth/session/continue", {
        method: "POST",
        body: JSON.stringify(body),
      });
    },
    [mode, product],
  );

  const agencyLogin = React.useCallback(
    async (email: string, password: string) => {
      if (mode !== "real" || product !== "agency") {
        throw new Error("Real authentication is not enabled.");
      }
      const payload = await tenantFetch<AgencySessionPayload>("/api/auth/session/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      let context = tenantContextRef.current;
      if (!context.workspace && !context.branding) {
        context = await fetchTenantContext();
        setTenantContext(context);
        tenantContextRef.current = context;
      }
      applyAgencyPayload(payload, context);
      return payload;
    },
    [applyAgencyPayload, mode, product],
  );

  const agencyPartnerStartUrl = React.useCallback(
    (opts?: { intent?: "login" | "register"; provider?: "google"; returnTo?: string | null }) => {
      const params = new URLSearchParams();
      if (opts?.intent === "register") params.set("intent", "register");
      if (opts?.provider === "google") params.set("provider", "google");
      if (opts?.returnTo) params.set("returnTo", opts.returnTo);
      const query = params.toString();
      return `/api/tenant/api/partner/auth/start${query ? `?${query}` : ""}`;
    },
    [],
  );

  const logout = React.useCallback(
    async (opts?: { allDevices?: boolean }) => {
      if (mode !== "real") return;
      if (product === "growth") {
        let redirectUrl: string | null = null;
        try {
          const response = await fetch(
            opts?.allDevices ? "/api/auth/logout-all" : "/api/auth/logout",
            {
              method: "POST",
              credentials: "include",
              headers: {
                "Content-Type": "application/json",
                "X-Requested-With": "XMLHttpRequest",
              },
              body: "{}",
            },
          );
          if (response.status === 401) {
            setUser(null);
            setWorkspaces([]);
            setActiveWorkspaceId(null);
            setUnverified(false);
            setError(null);
            window.location.assign("/growth/login");
            return;
          }
          const body = (await response.json().catch(() => ({}))) as {
            redirectUrl?: string;
          };
          if (!response.ok || typeof body.redirectUrl !== "string") {
            throw new Error("Could not sign out. Please try again.");
          }
          redirectUrl = body.redirectUrl;
        } finally {
          setUser(null);
          setWorkspaces([]);
          setActiveWorkspaceId(null);
          setUnverified(false);
          setError(null);
        }
        if (redirectUrl) {
          const target = new URL(redirectUrl, window.location.origin);
          if (!["http:", "https:"].includes(target.protocol)) {
            throw new Error("Could not sign out. Please try again.");
          }
          window.location.assign(target.href);
        }
        return;
      }

      let logoutUrl: string | null = null;
      try {
        if (userRef.current?.agencyPartner) {
          const result = await tenantFetch<{ logoutUrl: string }>(
            "/api/partner/auth/logout",
            { method: "POST" },
          );
          logoutUrl = result.logoutUrl;
        } else {
          await tenantFetch<{ message: string }>("/api/auth/session/logout", {
            method: "POST",
          });
        }
      } finally {
        setUser(null);
        setWorkspaces([]);
        setActiveWorkspaceId(null);
        setUnverified(false);
        setError(null);
      }
      if (logoutUrl) {
        const target = new URL(logoutUrl, window.location.origin);
        if (!["http:", "https:"].includes(target.protocol)) {
          throw new Error("Could not sign out. Please try again.");
        }
        window.location.assign(target.href);
      } else {
        window.location.assign("/agency/login");
      }
    },
    [mode, product],
  );

  const value = React.useMemo<RealAuthContextValue>(
    () => ({
      mode,
      product,
      loading,
      error,
      user,
      unverified,
      workspaces,
      activeWorkspaceId,
      tenantContext,
      tenantLoading,
      brandName: getTenantDisplayName(tenantContext),
      refresh,
      growthLoginUrl,
      growthSetActiveWorkspace,
      growthCreateOrg,
      agencyContinue,
      agencyLogin,
      agencyPartnerStartUrl,
      logout,
    }),
    [
      activeWorkspaceId,
      agencyContinue,
      agencyLogin,
      agencyPartnerStartUrl,
      error,
      growthCreateOrg,
      growthSetActiveWorkspace,
      loading,
      logout,
      mode,
      product,
      refresh,
      tenantContext,
      tenantLoading,
      unverified,
      user,
      workspaces,
    ],
  );

  return (
    <RealAuthContext.Provider value={value}>
      {mode === "real" && product === "growth" && user ? <GrowthSessionActivity /> : null}
      {children}
    </RealAuthContext.Provider>
  );
}

export function useRealAuth(): RealAuthContextValue {
  const value = React.useContext(RealAuthContext);
  if (!value) {
    throw new Error("useRealAuth must be used inside RealAuthProvider");
  }
  return value;
}

export function useOptionalRealAuth(): RealAuthContextValue | null {
  return React.useContext(RealAuthContext);
}
