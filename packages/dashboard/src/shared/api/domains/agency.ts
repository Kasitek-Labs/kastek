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

export type PartnerMeDto = {
  partner: { id: string; email: string; display_name: string | null };
  accountUrl?: string;
};

export type PartnerBusinessDto = {
  id: string;
  slug: string;
  portalPath: string;
  displayName: string;
  status: string;
  createdAt?: string | null;
  branding?: {
    primaryColor?: string | null;
    secondaryColor?: string | null;
    logoUrl?: string | null;
  };
  staffCount?: number;
  clientCount?: number;
};

function unavailable(operation: string): never {
  throw new LiveCapabilityUnavailableError(
    `Agency live API does not support ${operation} yet.`,
    { product: "agency", operation },
  );
}

export const agencyApi = {
  auth: authApi.agency,
  partner: {
    me: (signal?: AbortSignal) =>
      agencyApiRequest<PartnerMeDto>(agencyApiRoutes.partner.me, {
        method: "GET",
        signal,
      }),
    activity: () =>
      agencyApiRequest<void>(agencyApiRoutes.partner.activity, {
        method: "POST",
        body: {},
      }),
    listBusinesses: (signal?: AbortSignal) =>
      agencyApiRequest<{ businesses: PartnerBusinessDto[] }>(agencyApiRoutes.partner.businesses, {
        method: "GET",
        signal,
      }),
    createBusiness: (input: {
      name: string;
      reportingTimezone?: string;
      primaryColor?: string | null;
    }) =>
      agencyApiRequest<{ business: PartnerBusinessDto }>(agencyApiRoutes.partner.businesses, {
        method: "POST",
        body: input,
      }),
    updateBusinessBranding: (
      id: string,
      input: {
        displayName?: string;
        primaryColor?: string | null;
        secondaryColor?: string | null;
        logoUrl?: string | null;
      },
    ) =>
      agencyApiRequest<{ business: PartnerBusinessDto }>(
        agencyApiRoutes.partner.updateBusinessBranding(id),
        {
          method: "PATCH",
          body: input,
        },
      ),
  },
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
    getCampaign: async (): Promise<never> => unavailable("reading campaigns"),
    createCampaign: async (): Promise<never> => unavailable("creating campaigns"),
    updateCampaign: async (): Promise<never> => unavailable("updating campaigns"),
    deleteCampaign: async (): Promise<never> => unavailable("deleting campaigns"),
    campaignLifecycle: async (): Promise<never> => unavailable("campaign lifecycle actions"),
    linkContent: async (): Promise<never> => unavailable("linking campaign content"),
    unlinkContent: async (): Promise<never> => unavailable("unlinking campaign content"),
    copyContentToCampaign: async (): Promise<never> => unavailable("copying campaign content"),
    listReviews: async (): Promise<never> => unavailable("listing reviews"),
    getReview: async (): Promise<never> => unavailable("reading reviews"),
    submitReview: async (): Promise<never> => unavailable("submitting reviews"),
    decideReview: async (): Promise<never> => unavailable("deciding reviews"),
    listContacts: async (): Promise<never> => unavailable("listing contacts"),
    createContact: async (): Promise<never> => unavailable("creating contacts"),
    updateContact: async (): Promise<never> => unavailable("updating contacts"),
    createAudienceSnapshot: async (): Promise<never> => unavailable("creating audience snapshots"),
    getAudienceSnapshot: async (): Promise<never> => unavailable("reading audience snapshots"),
    recheckAudienceSnapshot: async (): Promise<never> => unavailable("rechecking audience snapshots"),
    preflightPost: async (): Promise<never> => unavailable("preflighting content"),
    schedulePost: async (): Promise<never> => unavailable("scheduling content"),
    listOccurrences: async (): Promise<never> => unavailable("listing occurrences"),
    getOccurrence: async (): Promise<never> => unavailable("reading occurrences"),
    occurrenceAction: async (): Promise<never> => unavailable("occurrence actions"),
    dispatchOccurrence: async (): Promise<never> => unavailable("dispatching occurrences"),
    listJobs: async (): Promise<never> => unavailable("listing delivery jobs"),
    retryJob: async (): Promise<never> => unavailable("retrying delivery jobs"),
    reconcileJob: async (): Promise<never> => unavailable("reconciling delivery jobs"),
    listOutcomes: async (): Promise<never> => unavailable("listing outcomes"),
    createOutcome: async (): Promise<never> => unavailable("creating outcomes"),
    getInsights: async (): Promise<never> => unavailable("loading insights"),
    exportInsights: async (): Promise<never> => unavailable("exporting insights"),
    launchCampaign: async (): Promise<never> => unavailable("launching campaigns"),
  },
};
