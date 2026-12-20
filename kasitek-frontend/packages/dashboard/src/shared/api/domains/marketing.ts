import { growthApiRequest, growthApiUpload } from "../http";
import { growthApiRoutes } from "../routes";

export type SocialChannelDto = {
  id: string;
  userId?: string;
  platform: string;
  status: string;
  displayName?: string | null;
  handle?: string | null;
  externalAccountId?: string | null;
  metadata?: Record<string, unknown> | null;
  lastSyncedAt?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export type SocialPostVariantDto = {
  id?: string;
  postId?: string;
  channelConnectionId?: string | null;
  format?: string | null;
  platform: string;
  content: string;
  status?: string;
  aiGenerated?: boolean;
  metadata?: Record<string, unknown> | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export type SocialPostMediaDto = {
  id: string;
  postId?: string;
  assetId?: string;
  kind: string;
  mimeType?: string | null;
  fileName?: string | null;
  byteSize?: number | null;
  width?: number | null;
  height?: number | null;
  durationMs?: number | null;
  sortOrder?: number;
  altText?: string | null;
  processingStatus?: string | null;
  scanStatus?: string | null;
  metadata?: Record<string, unknown> | null;
};

export type SocialPublishJobDto = {
  id: string;
  userId?: string;
  postId?: string;
  variantId?: string | null;
  channelConnectionId?: string | null;
  platform: string;
  status: string;
  scheduledFor?: string | null;
  publishedAt?: string | null;
  externalPostId?: string | null;
  errorMessage?: string | null;
  metadata?: Record<string, unknown> | null;
  deliverySnapshot?: Record<string, unknown> | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export type SocialPostDto = {
  id: string;
  userId?: string;
  primaryChannelId?: string | null;
  title?: string | null;
  prompt?: string | null;
  content: string;
  channels: string[];
  status: string;
  scheduledFor?: string | null;
  publishedAt?: string | null;
  metadata?: Record<string, unknown> | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  primaryChannel?: SocialChannelDto | null;
  variants: SocialPostVariantDto[];
  media: SocialPostMediaDto[];
  publishJobs: SocialPublishJobDto[];
};

export type SocialPostUpsertInput = {
  title?: string | null;
  prompt?: string | null;
  content: string;
  channels: string[];
  primaryChannelId?: string | null;
  status?: string;
  scheduledFor?: string | null;
  metadata?: Record<string, unknown> | null;
  variants?: Array<{
    channelConnectionId?: string | null;
    format?: string | null;
    platform: string;
    content: string;
    aiGenerated?: boolean;
    metadata?: Record<string, unknown> | null;
  }>;
  mediaAssetIds?: string[];
  media?: Array<{
    assetId?: string;
    altText?: string | null;
    sortOrder?: number;
  }>;
};

export type SocialPublishBatchDto = {
  id: string;
  postId?: string;
  status?: string;
  items?: Array<Record<string, unknown>>;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export type SocialPublishBatchPreflightDto = Record<string, unknown>;
export type SocialInsightsDto = Record<string, unknown>;
export type SocialPostActivityDto = Record<string, unknown>;
export type SocialPublishJobAction = "retry" | "cancel" | "run_now";

export type SocialMediaUploadDto = {
  asset?: SocialPostMediaDto;
  media?: SocialPostMediaDto;
  id?: string;
  [key: string]: unknown;
};

export type WhatsappTemplateDto = Record<string, unknown>;
export type WhatsappContactDto = Record<string, unknown>;
export type WhatsappCampaignDto = Record<string, unknown>;
export type AnalyticsQueryInput = Record<string, unknown>;
export type AnalyticsQueryResultDto = Record<string, unknown>;

export const marketingApi = {
  social: {
    listChannels: (signal?: AbortSignal) =>
      growthApiRequest<{ channels?: SocialChannelDto[] }>(growthApiRoutes.social.channels, {
        method: "GET",
        signal,
      }),
    listPosts: (signal?: AbortSignal) =>
      growthApiRequest<{ posts: SocialPostDto[] }>(growthApiRoutes.social.posts, {
        method: "GET",
        signal,
      }),
    getPost: (id: string, signal?: AbortSignal) =>
      growthApiRequest<{ post: SocialPostDto }>(growthApiRoutes.social.post(id), {
        method: "GET",
        signal,
      }),
    createPost: (input: SocialPostUpsertInput, opts?: { idempotencyKey?: string | null }) =>
      growthApiRequest<{ post: SocialPostDto }>(growthApiRoutes.social.posts, {
        method: "POST",
        body: input,
        idempotencyKey: opts?.idempotencyKey,
      }),
    updatePost: (
      id: string,
      input: Partial<SocialPostUpsertInput>,
      opts?: { ifMatch?: string | null },
    ) =>
      growthApiRequest<{ post: SocialPostDto }>(growthApiRoutes.social.post(id), {
        method: "PATCH",
        body: input,
        ifMatch: opts?.ifMatch,
      }),
    deletePost: (id: string, opts?: { deleteFromPlatforms?: boolean }) =>
      growthApiRequest<{ success: boolean; localDeleted?: boolean; providerResults?: unknown[] }>(
        growthApiRoutes.social.post(id),
        {
          method: "DELETE",
          ...(opts?.deleteFromPlatforms !== undefined
            ? { body: { deleteFromPlatforms: opts.deleteFromPlatforms } }
            : {}),
        },
      ),
    getPostActivity: (id: string, signal?: AbortSignal) =>
      growthApiRequest<SocialPostActivityDto>(growthApiRoutes.social.postActivity(id), {
        method: "GET",
        signal,
      }),
    uploadMedia: (formData: FormData, opts?: { idempotencyKey?: string | null; signal?: AbortSignal }) =>
      growthApiUpload<SocialMediaUploadDto>(growthApiRoutes.media.upload, formData, opts),
    mediaPreviewUrl: (mediaId: string) => growthApiRoutes.media.get(mediaId),
    mediaPublicUrl: (mediaId: string) => growthApiRoutes.media.public(mediaId),
    preflightPublishBatch: (postId: string, signal?: AbortSignal) =>
      growthApiRequest<SocialPublishBatchPreflightDto>(
        growthApiRoutes.social.publishBatchPreflight(postId),
        { method: "GET", signal },
      ),
    getPublishBatch: (postId: string, signal?: AbortSignal) =>
      growthApiRequest<{ batch: SocialPublishBatchDto | null }>(
        growthApiRoutes.social.publishBatch(postId),
        { method: "GET", signal },
      ),
    submitPublishBatch: (postId: string, opts?: { idempotencyKey?: string | null }) =>
      growthApiRequest<{ batch?: SocialPublishBatchDto; post: SocialPostDto; [key: string]: unknown }>(
        growthApiRoutes.social.publishBatch(postId),
        {
          method: "POST",
          body: {},
          idempotencyKey: opts?.idempotencyKey,
        },
      ),
    retryPublishBatch: (batchId: string, opts?: { idempotencyKey?: string | null }) =>
      growthApiRequest<{ batch?: SocialPublishBatchDto; post: SocialPostDto; [key: string]: unknown }>(
        growthApiRoutes.social.publishBatchRetry(batchId),
        {
          method: "POST",
          body: {},
          idempotencyKey: opts?.idempotencyKey,
        },
      ),
    actOnPublishJob: (jobId: string, action: SocialPublishJobAction) =>
      growthApiRequest<{ post: SocialPostDto | null }>(growthApiRoutes.social.publishJob(jobId), {
        method: "PATCH",
        body: { action },
      }),
    getPostInsights: (
      postId: string,
      query?: string | URLSearchParams | null,
      signal?: AbortSignal,
    ) =>
      growthApiRequest<SocialInsightsDto>(growthApiRoutes.social.postInsights(postId, query), {
        method: "GET",
        signal,
      }),
    refreshPostInsights: (postId: string, query?: string | URLSearchParams | null) =>
      growthApiRequest<SocialInsightsDto>(
        growthApiRoutes.social.postInsightsRefresh(postId, query),
        { method: "POST", body: {} },
      ),
    getWorkspaceInsights: (query?: string | URLSearchParams | null, signal?: AbortSignal) =>
      growthApiRequest<SocialInsightsDto>(growthApiRoutes.social.workspaceInsights(query), {
        method: "GET",
        signal,
      }),
  },
  whatsapp: {
    listTemplates: (query?: string | URLSearchParams | null, signal?: AbortSignal) =>
      growthApiRequest<{ templates?: WhatsappTemplateDto[]; [key: string]: unknown }>(
        growthApiRoutes.whatsappMarketing.templates(query),
        { method: "GET", signal },
      ),
    listContacts: (query?: string | URLSearchParams | null, signal?: AbortSignal) =>
      growthApiRequest<{ contacts?: WhatsappContactDto[]; [key: string]: unknown }>(
        growthApiRoutes.whatsappMarketing.contacts(query),
        { method: "GET", signal },
      ),
    listCampaigns: (signal?: AbortSignal) =>
      growthApiRequest<{ campaigns?: WhatsappCampaignDto[]; [key: string]: unknown }>(
        growthApiRoutes.whatsappMarketing.campaigns,
        { method: "GET", signal },
      ),
    getCampaign: (id: string, signal?: AbortSignal) =>
      growthApiRequest<WhatsappCampaignDto>(growthApiRoutes.whatsappMarketing.campaign(id), {
        method: "GET",
        signal,
      }),
    getCampaignSummary: (id: string, signal?: AbortSignal) =>
      growthApiRequest<Record<string, unknown>>(
        growthApiRoutes.whatsappMarketing.campaignSummary(id),
        { method: "GET", signal },
      ),
    preflightCampaign: (input: Record<string, unknown>) =>
      growthApiRequest<Record<string, unknown>>(
        growthApiRoutes.whatsappMarketing.campaignPreflight,
        { method: "POST", body: input },
      ),
    createCampaign: (input: Record<string, unknown>, opts?: { idempotencyKey?: string | null }) =>
      growthApiRequest<WhatsappCampaignDto>(growthApiRoutes.whatsappMarketing.campaigns, {
        method: "POST",
        body: input,
        idempotencyKey: opts?.idempotencyKey,
      }),
    launchCampaign: (
      id: string,
      input: { scheduledAt?: string | null; batchSize?: number } = {},
      opts?: { idempotencyKey?: string | null },
    ) =>
      growthApiRequest<Record<string, unknown>>(
        growthApiRoutes.whatsappMarketing.campaignLaunch(id),
        {
          method: "POST",
          body: input,
          idempotencyKey: opts?.idempotencyKey,
        },
      ),
    updateCampaign: (id: string, input: Record<string, unknown>) =>
      growthApiRequest<WhatsappCampaignDto>(growthApiRoutes.whatsappMarketing.campaign(id), {
        method: "PATCH",
        body: input,
      }),
  },
  analytics: {
    getCatalog: (signal?: AbortSignal) =>
      growthApiRequest<Record<string, unknown>>(growthApiRoutes.analytics.catalog, {
        method: "GET",
        signal,
      }),
    query: (input: AnalyticsQueryInput, signal?: AbortSignal) =>
      growthApiRequest<AnalyticsQueryResultDto>(growthApiRoutes.analytics.query, {
        method: "POST",
        body: input,
        signal,
      }),
  },
};
