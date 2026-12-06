"use client";

import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "@/lib/navigation";
import { isWorkspaceMode, setWorkspaceMode, tenantFetch } from "@/lib/api";
import { useEmbeddedWorkspace } from "@/lib/embedded-workspace";

type TenantUser = {
  id: string;
  workspaceId: string;
  workspaceSlug: string;
  email: string;
  name?: string | null;
  roles: string[];
  agencyOwner: boolean;
};

type ClientUser = {
  id: string;
  workspaceId: string;
  workspaceSlug: string;
  tenantClientId: string;
  tenantClientName: string;
  email: string;
  name?: string | null;
  roles: string[];
};

export type AgencySession = {
  agency: {
    id: string;
    name: string;
    slug: string;
    hostedDomain: string | null;
    primaryDomain: string | null;
  };
  identity: {
    id: string;
    email: string;
    displayName: string | null;
    role: "owner" | "admin" | "member";
    authMethod: "password" | "magic_link" | "passkey";
    passkeyCount: number;
  };
};

type AuthAudience = "tenant" | "client" | "agency";

type PortalSessionResponse =
  | { audience: "tenant"; user: TenantUser }
  | { audience: "client"; clientUser: ClientUser };

type AuthContextValue = {
  isAuthenticated: boolean;
  isLoading: boolean;
  audience: AuthAudience | null;
  user: TenantUser | null;
  clientUser: ClientUser | null;
  agency: AgencySession | null;
  login: (email: string, password: string) => Promise<AuthAudience>;
  agencyLogin: (email: string, password: string) => Promise<void>;
  agencyMagicLink: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  defaultRoute: string;
};

const AuthContext = createContext<AuthContextValue | null>(null);

async function fetchPortalSession() {
  try {
    return await tenantFetch<PortalSessionResponse>("/api/auth/session", {
      method: "GET",
    });
  } catch {
    return null;
  }
}

async function fetchAgencySession() {
  try {
    return await tenantFetch<AgencySession>("/api/agency/session", {
      method: "GET",
    });
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<TenantUser | null>(null);
  const [clientUser, setClientUser] = useState<ClientUser | null>(null);
  const [agency, setAgency] = useState<AgencySession | null>(null);
  const [preferredAudience, setPreferredAudience] = useState<AuthAudience | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const refresh = async () => {
    try {
      const pathname = typeof window !== "undefined" ? window.location.pathname : "";
      const agencyPath =
        pathname.startsWith("/app/") ||
        pathname === "/clients" ||
        pathname.startsWith("/clients/") ||
        ["/onboarding", "/register", "/verify-email", "/accept-invite", "/auth/magic"].includes(pathname);
      if (agencyPath) setWorkspaceMode(false);
      if (!agencyPath && isWorkspaceMode()) {
        const session = await fetchPortalSession();
        if (session) {
          const agencySession = await fetchAgencySession();
          setAgency(agencySession);
          setPreferredAudience(session.audience === "tenant" ? "tenant" : "client");
          setUser(session.audience === "tenant" ? session.user : null);
          setClientUser(session.audience === "client" ? session.clientUser : null);
          return;
        }
      }
      const agencySession = await fetchAgencySession();
      if (agencySession) {
        setAgency(agencySession);
        setPreferredAudience("agency");
        setUser(null);
        setClientUser(null);
        return;
      }
      const session = await fetchPortalSession();
      setAgency(null);
      setPreferredAudience(
        session?.audience === "tenant" ? "tenant" : session?.audience === "client" ? "client" : null,
      );
      setUser(session?.audience === "tenant" ? session.user : null);
      setClientUser(session?.audience === "client" ? session.clientUser : null);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const login = async (email: string, password: string) => {
    setIsLoading(true);
    try {
      const payload = await tenantFetch<PortalSessionResponse>(
        "/api/auth/session/login",
        {
          method: "POST",
          body: JSON.stringify({ email, password }),
        },
      );
      setAgency(null);
      setPreferredAudience(payload.audience);
      if (payload.audience === "tenant") {
        setUser(payload.user);
        setClientUser(null);
        return "tenant" as const;
      }
      setClientUser(payload.clientUser);
      setUser(null);
      return "client" as const;
    } finally {
      setIsLoading(false);
    }
  };

  const agencyLogin = async (email: string, password: string) => {
    setIsLoading(true);
    try {
      const payload = await tenantFetch<AgencySession>("/api/agency/auth/password", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      setAgency(payload);
      setPreferredAudience("agency");
      setUser(null);
      setClientUser(null);
    } finally {
      setIsLoading(false);
    }
  };

  const agencyMagicLink = async (email: string) => {
    await tenantFetch<{ message: string }>("/api/agency/auth/magic-link", {
      method: "POST",
      body: JSON.stringify({ email }),
    });
  };

  const logout = async () => {
    setIsLoading(true);
    try {
      const activeAudience = preferredAudience ?? (agency ? "agency" : user ? "tenant" : clientUser ? "client" : null);
      if (activeAudience === "agency") {
        await tenantFetch<{ message: string }>("/api/agency/auth/logout", {
          method: "POST",
        });
      } else {
        await tenantFetch<{ message: string }>("/api/auth/session/logout", {
          method: "POST",
        });
      }
    } finally {
      setAgency(null);
      setPreferredAudience(null);
      setUser(null);
      setClientUser(null);
      setWorkspaceMode(false);
      setIsLoading(false);
      router.replace("/login");
    }
  };

  const audience: AuthAudience | null =
    preferredAudience ??
    (agency ? "agency" : user ? "tenant" : clientUser ? "client" : null);
  const defaultRoute =
    audience === "agency"
      ? "/clients"
      : audience === "client"
        ? "/client"
        : "/";

  const value = useMemo<AuthContextValue>(
    () => ({
      isAuthenticated: !!audience,
      isLoading,
      audience,
      user,
      clientUser,
      agency,
      login,
      agencyLogin,
      agencyMagicLink,
      logout,
      refresh,
      defaultRoute,
    }),
    [agency, audience, clientUser, isLoading, preferredAudience, user],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return context;
}

export function ProtectedRoute({
  children,
  audience = "tenant",
  allowedRoles,
}: {
  children: React.ReactNode;
  audience?: AuthAudience;
  allowedRoles?: string[];
}) {
  const auth = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const embedded = useEmbeddedWorkspace();
  const requiredAudience = embedded ? "agency" : audience;
  const activeRoles =
    auth.audience === "agency"
      ? auth.agency
        ? [auth.agency.identity.role]
        : []
      : auth.audience === "tenant"
        ? auth.user?.roles
        : auth.clientUser?.roles;
  const hasAllowedRole = embedded
    ? auth.audience === "agency"
    : !allowedRoles?.length || allowedRoles.some((role) => activeRoles?.includes(role));

  useEffect(() => {
    if (auth.isLoading) return;
    if (!auth.isAuthenticated && pathname !== "/login") {
      router.replace("/login");
      return;
    }
    if (auth.isAuthenticated && auth.audience !== requiredAudience) {
      router.replace(auth.defaultRoute);
      return;
    }
    if (auth.isAuthenticated && auth.audience === requiredAudience && !hasAllowedRole) {
      router.replace(auth.defaultRoute);
    }
  }, [auth, hasAllowedRole, pathname, requiredAudience, router]);

  if (auth.isLoading || !auth.isAuthenticated || auth.audience !== requiredAudience || !hasAllowedRole) {
    return null;
  }
  return <>{children}</>;
}
