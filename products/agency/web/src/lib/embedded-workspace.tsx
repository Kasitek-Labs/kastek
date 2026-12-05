"use client";

import { createContext, useContext, useLayoutEffect, type ReactNode } from "react";
import { selectAgencyWorkspace } from "@/lib/api";

type EmbeddedWorkspace = {
  clientId: string;
  clientSlug: string;
  basePath: string;
};

const EmbeddedWorkspaceContext = createContext<EmbeddedWorkspace | null>(null);

export function EmbeddedWorkspaceProvider({
  clientId,
  clientSlug,
  children,
}: {
  clientId: string;
  clientSlug: string;
  children: ReactNode;
}) {
  const basePath = `/app/businesses/${encodeURIComponent(clientId)}`;
  useLayoutEffect(() => {
    selectAgencyWorkspace(clientSlug);
  }, [clientSlug]);
  return (
    <EmbeddedWorkspaceContext.Provider value={{ clientId, clientSlug, basePath }}>
      {children}
    </EmbeddedWorkspaceContext.Provider>
  );
}

export function useEmbeddedWorkspace() {
  return useContext(EmbeddedWorkspaceContext);
}

export function useWorkspaceHref() {
  const embedded = useEmbeddedWorkspace();
  return (path: string) =>
    embedded ? `${embedded.basePath}${path.startsWith("/") ? path : `/${path}`}` : path;
}
