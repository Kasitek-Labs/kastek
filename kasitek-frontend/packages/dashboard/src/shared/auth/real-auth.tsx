import * as React from "react";

import type { MembershipRole } from "@/shared/simulation/identity";
import {
  ApiClientError,
  authApi,
  buildAgencyTenantUrl,
} from "../api";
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
  role?: string | null;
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

export const DEFAULT_TENANT_NAME = "Portal";

const EMPTY_TENANT_CONTEXT: PublicTenantContext = {
  workspace: null,
  branding: null,
};

export class TenantApiError extends ApiClientError {
  constructor(
    status: number,
    message: string,
    opts?: { code?: string; retryable?: boolean; details?: unknown },
  ) {
    super({
      status,
      code: opts?.code ?? (status === 401 ? "unauthorized" : "request_failed"),
      message,
      retryable: opts?.retryable ?? false,
      details: opts?.details,
    });
    this.name = "TenantApiError";
  }
}

async function wrapTenantError<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof TenantApiError) throw error;
    if (error instanceof ApiClientError) {
      throw new TenantApiError(error.status, error.message, {
        code: error.code,
        retryable: error.retryable,
        details: error.details,
      });
    }
    throw error;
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

export function tenantApiUrl(path: string): string {
  return buildAgencyTenantUrl(path);
}

async function fetchTenantContext(): Promise<PublicTenantContext> {
  try {
    const payload = await authApi.agency.tenantContext();
    return normalizeTenantContext(payload);
  } catch {
    return EMPTY_TENANT_CONTEXT;
  }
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
  return authApi.growth.loginUrl({ signup: opts?.signup, safeReturnTo: safe });
}

export async function growthFetchInvitation(
  token: string,
): Promise<GrowthInvitationPreview> {
  const payload = await authApi.growth.getInvitation(token);
  return payload.invitation;
}

export async function growthAcceptInvitation(token: string): Promise<GrowthOrgRow> {
  const payload = await authApi.growth.acceptInvitation(token);
  return payload.org;
}

export async function agencyFetchAdminInvite(
  token: string,
): Promise<AgencyAdminInvitePreview> {
  const payload = await wrapTenantError(() => authApi.agency.getAdminInvite(token));
  return payload.invite;
}

export async function agencyAcceptAdminInvite(
  token: string,
  input: { password: string; name?: string | null },
): Promise<void> {
  await wrapTenantError(() => authApi.agency.acceptAdminInvite(token, input));
}

export async function agencyFetchClientInvite(
  token: string,
): Promise<AgencyClientInvitePreview> {
  const payload = await wrapTenantError(() => authApi.agency.getClientInvite(token));
  return payload.invite;
}

export async function agencyAcceptClientInvite(
  token: string,
  input: { password: string; name?: string | null },
): Promise<void> {
  await wrapTenantError(() => authApi.agency.acceptClientInvite(token, input));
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

function mapGrowthOrgRole(org: GrowthOrgRow, userId: string): MembershipRole {
  if (org.ownerId === userId) return "owner";
  const role = (org.role ?? "").toUpperCase();
  if (role === "OWNER") return "owner";
  if (role === "ADMIN") return "admin";
  if (role === "MEMBER") return "member";
  return "reviewer";
}

function toRealGrowthWorkspace(org: GrowthOrgRow, userId: string): RealWorkspace {
  return {
    id: org.id,
    name: org.name,
    slug: org.slug,
    logo: org.logo ?? null,
    ownerId: org.ownerId ?? null,
    role: mapGrowthOrgRole(org, userId),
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
        await authApi.growth.activity();
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 401) {
          const returnTo = window.location.pathname + window.location.search;
          window.location.assign(`/login?returnTo=${encodeURIComponent(returnTo)}`);
        }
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
      let me: { user: GrowthUserRow };
      try {
        me = await authApi.growth.me();
      } catch (meError) {
        if (meError instanceof ApiClientError && meError.status === 401) {
          if (signal?.cancelled) return;
          setUser(null);
          setWorkspaces([]);
          setActiveWorkspaceId(null);
          setUnverified(false);
          return;
        }
        if (meError instanceof ApiClientError && meError.status === 403) {
          if (signal?.cancelled) return;
          setUser(null);
          setWorkspaces([]);
          setActiveWorkspaceId(null);
          setUnverified(true);
          return;
        }
        throw meError;
      }
      let orgs: { orgs: GrowthOrgRow[]; activeOrgId: string | null };
      try {
        orgs = await authApi.growth.listOrgs();
      } catch (orgError) {
        if (orgError instanceof ApiClientError && orgError.status === 401) {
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
        wrapTenantError(() => authApi.agency.session()),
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
        await authApi.growth.setActiveOrg(orgId);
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
      const created = await authApi.growth.createOrg(input);
      try {
        await authApi.growth.setActiveOrg(created.org.id);
        setActiveWorkspaceId(created.org.id);
      } catch {
        // The organisation still exists if selecting it fails.
      }
      try {
        const orgs = await authApi.growth.listOrgs();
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
      return wrapTenantError(() => authApi.agency.continue(input));
    },
    [mode, product],
  );

  const agencyLogin = React.useCallback(
    async (email: string, password: string) => {
      if (mode !== "real" || product !== "agency") {
        throw new Error("Real authentication is not enabled.");
      }
      const payload = await wrapTenantError(() => authApi.agency.login(email, password));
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
    (opts?: { intent?: "login" | "register"; provider?: "google"; returnTo?: string | null }) =>
      authApi.agency.partnerStartUrl(opts),
    [],
  );

  const logout = React.useCallback(
    async (opts?: { allDevices?: boolean }) => {
      if (mode !== "real") return;
      if (product === "growth") {
        let redirectUrl: string | null = null;
        try {
          const body = await authApi.growth.logout(Boolean(opts?.allDevices));
          if (typeof body.redirectUrl !== "string") {
            throw new Error("Could not sign out. Please try again.");
          }
          redirectUrl = body.redirectUrl;
        } catch (err) {
          if (err instanceof ApiClientError && err.status === 401) {
            setUser(null);
            setWorkspaces([]);
            setActiveWorkspaceId(null);
            setUnverified(false);
            setError(null);
            window.location.assign("/growth/login");
            return;
          }
          throw new Error("Could not sign out. Please try again.");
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
          const result = await wrapTenantError(() => authApi.agency.partnerLogout());
          logoutUrl = result.logoutUrl;
        } else {
          await wrapTenantError(() => authApi.agency.logout());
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
