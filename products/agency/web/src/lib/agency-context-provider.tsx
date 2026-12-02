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
    return normalizeAgencyContext(payload);
  } catch {
    return EMPTY_AGENCY_CONTEXT;
  }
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
