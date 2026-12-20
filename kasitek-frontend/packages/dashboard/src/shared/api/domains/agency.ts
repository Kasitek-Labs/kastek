import { agencyApiRequest, LiveCapabilityUnavailableError } from "../http";
import { agencyApiRoutes } from "../routes";
import { authApi } from "./auth";

export type AgencyClientDto = {
  id: string;
  name: string;
  slug: string;
  status: string;
  user_count?: string | number | bigint;
  external_ref?: string | null;
  metadata?: Record<string, unknown> | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type AgencyAnalyticsSummaryDto = Record<string, unknown>;

function unavailable(operation: string): never {
  throw new LiveCapabilityUnavailableError(
    `Agency live API does not support ${operation} yet.`,
    { product: "agency", operation },
  );
}

export const agencyApi = {
  auth: authApi.agency,
  clients: {
    list: (signal?: AbortSignal) =>
      agencyApiRequest<{ workspaceId: string; clients: AgencyClientDto[] }>(
        agencyApiRoutes.clients.list,
        { method: "GET", signal },
      ),
    get: (id: string, signal?: AbortSignal) =>
      agencyApiRequest<AgencyClientDto>(agencyApiRoutes.clients.client(id), {
        method: "GET",
        signal,
      }),
  },
  portal: {
    overview: (signal?: AbortSignal) =>
      agencyApiRequest<Record<string, unknown>>(agencyApiRoutes.portal.overview, {
        method: "GET",
        signal,
      }),
  },
  analytics: {
    summary: (signal?: AbortSignal) =>
      agencyApiRequest<AgencyAnalyticsSummaryDto>(agencyApiRoutes.analytics.summary, {
        method: "GET",
        signal,
      }),
    catalog: (signal?: AbortSignal) =>
      agencyApiRequest<Record<string, unknown>>(agencyApiRoutes.analytics.catalog, {
        method: "GET",
        signal,
      }),
    query: (input: Record<string, unknown>, signal?: AbortSignal) =>
      agencyApiRequest<Record<string, unknown>>(agencyApiRoutes.analytics.query, {
        method: "POST",
        body: input,
        signal,
      }),
  },
  marketing: {
    listSocialPosts: async (): Promise<never> => unavailable("listing social posts"),
    createSocialPost: async (): Promise<never> => unavailable("creating social posts"),
    updateSocialPost: async (): Promise<never> => unavailable("updating social posts"),
    deleteSocialPost: async (): Promise<never> => unavailable("deleting social posts"),
    publishSocialPost: async (): Promise<never> => unavailable("publishing social posts"),
    listCampaigns: async (): Promise<never> => unavailable("listing campaigns"),
    createCampaign: async (): Promise<never> => unavailable("creating campaigns"),
    launchCampaign: async (): Promise<never> => unavailable("launching campaigns"),
  },
};
