import { useQuery } from "@tanstack/react-query";
import type { PortalDesign } from "@kasitek-labs/contracts/agency-portal";
import { tenantFetch } from "@/lib/api";

export const publishedAgencyPortalQueryKey = ["agency", "published-portal"] as const;

export function loadPublishedAgencyPortal(workspace?: string, signal?: AbortSignal) {
  const query = workspace ? `?workspace=${encodeURIComponent(workspace)}` : "";
  return tenantFetch<{ design: PortalDesign }>(`/api/public/agency-portal${query}`, {
    signal,
    cache: "no-store",
  }).then(({ design }) => design);
}

export function usePublishedAgencyPortal(enabled = true, workspace?: string) {
  return useQuery({
    queryKey: [...publishedAgencyPortalQueryKey, workspace ?? null],
    queryFn: ({ signal }) => loadPublishedAgencyPortal(workspace, signal),
    enabled,
    retry: false,
  });
}
