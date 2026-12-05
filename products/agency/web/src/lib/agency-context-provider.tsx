"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { tenantFetch } from "@/lib/api";
import {
  EMPTY_AGENCY_CONTEXT,
  buildAgencyThemeStyle,
  getAgencyDisplayName,
  normalizeAgencyContext,
  type AgencyContext,
} from "@/lib/agency-context";

type AgencyContextValue = {
  context: AgencyContext;
  isLoading: boolean;
  displayName: string;
  logoUrl: string | null;
  supportEmail: string | null;
  refresh: () => Promise<void>;
};

const AgencyContextState = createContext<AgencyContextValue | null>(null);

async function fetchAgencyContext() {
  try {
    const payload = await tenantFetch<unknown>("/api/public/agency-context", {
      method: "GET",
    });
    const context = normalizeAgencyContext(payload);
    if (context.agency) return context;
  } catch {}
  // On a local or shared host the public context can be empty while the
  // signed-in session still identifies the agency. Use the session agency so
  // the console keeps the correct brand.
  try {
    const session = await tenantFetch<{
      agency?: {
        agency_id?: string;
        agency_name?: string;
        agency_slug?: string;
        display_name?: string | null;
        logo_url?: string | null;
        favicon_url?: string | null;
        primary_color?: string | null;
        secondary_color?: string | null;
        support_email?: string | null;
        hosted_domain?: string | null;
        primary_domain?: string | null;
        features?: { engagement?: boolean } | null;
      } | null;
    }>("/api/agency/session");
    const agency = session.agency;
    if (agency?.agency_id) {
      return {
        agency: {
          id: agency.agency_id,
          name: agency.agency_name ?? "Agency",
          slug: agency.agency_slug ?? "",
          hostedDomain: agency.hosted_domain ?? null,
          primaryDomain: agency.primary_domain ?? null,
        },
        features: { engagement: agency.features?.engagement !== false },
        branding: {
          displayName:
            agency.display_name ?? agency.agency_name ?? "Agency",
          logoUrl: agency.logo_url ?? null,
          faviconUrl: agency.favicon_url ?? null,
          primaryColor: agency.primary_color ?? null,
          secondaryColor: agency.secondary_color ?? null,
          supportEmail: agency.support_email ?? null,
        },
      };
    }
  } catch {}
  return EMPTY_AGENCY_CONTEXT;
}

function applyFavicon(url: string | null) {
  const existing = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!url) {
    if (existing) existing.remove();
    return;
  }
  const link = existing ?? document.createElement("link");
  link.rel = "icon";
  link.href = url;
  if (!existing) document.head.appendChild(link);
}

export function AgencyContextProvider({ children }: { children: React.ReactNode }) {
  const [context, setContext] = useState<AgencyContext>(EMPTY_AGENCY_CONTEXT);
  const [isLoading, setIsLoading] = useState(true);

  const refresh = useCallback(async () => {
    setIsLoading(true);
    try {
      setContext(await fetchAgencyContext());
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!context.agency) return;
    const root = document.documentElement;
    const keys = [
      "--primary",
      "--ring",
      "--sidebar-primary",
      "--sidebar-ring",
      "--chart-1",
      "--secondary",
      "--accent",
      "--sidebar-accent",
      "--chart-2",
    ];
    keys.forEach((key) => root.style.removeProperty(key));
    Object.entries(buildAgencyThemeStyle(context)).forEach(([key, value]) =>
      root.style.setProperty(key, value),
    );
    document.title = getAgencyDisplayName(context);
    applyFavicon(context.branding?.faviconUrl ?? null);
  }, [context]);

  const value = useMemo<AgencyContextValue>(
    () => ({
      context,
      isLoading,
      displayName: getAgencyDisplayName(context),
      logoUrl: context.branding?.logoUrl ?? null,
      supportEmail: context.branding?.supportEmail ?? null,
      refresh,
    }),
    [context, isLoading, refresh],
  );

  return (
    <AgencyContextState.Provider value={value}>
      {children}
    </AgencyContextState.Provider>
  );
}

export function useAgencyContext() {
  const value = useContext(AgencyContextState);
  if (!value) throw new Error("useAgencyContext must be used within AgencyContextProvider");
  return value;
}
