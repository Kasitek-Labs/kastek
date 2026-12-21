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

export type MarketingCampaignDto = {
  id: string;
  orgId?: string;
  clientId?: string | null;
  name: string;
  subtitle?: string;
  mode: string;
  status: string;
  duration?: string | null;
  setupComplete?: boolean;
  setupStep?: string | null;
  nextActionLabel?: string;
  startMonth?: string;
  dateRange?: string;
  nextReviewAt?: string | null;
  reviewCadence?: string | null;
  carryOverPolicy?: string;
  closedAt?: string | null;
  closureNote?: string | null;
  emergencyPaused?: boolean;
  channels?: string[];
  brief?: Record<string, unknown>;
  plan?: Record<string, unknown> | null;
  phases?: Array<Record<string, unknown>>;
  settings?: Record<string, unknown> | null;
  revision: number;
  createdBy?: string;
  updatedBy?: string;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export type MarketingCampaignLinkDto = {
  id: string;
  campaignId: string;
  postId: string;
  phaseKey?: string | null;
  linkedBy?: string;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export type MarketingCampaignTransitionDto = {
  id: string;
  campaignId: string;
  action: string;
  actorId: string;
  reason?: string | null;
  revisionBefore: number;
  revisionAfter: number;
  impact?: Record<string, unknown> | null;
  createdAt?: string | null;
};

export type MarketingReviewDecisionDto = {
  id: string;
  decision: string;
  actorId: string;
  reason?: string | null;
  metadata?: Record<string, unknown> | null;
  createdAt?: string | null;
};

export type MarketingReviewDto = {
  id: string;
  postId: string;
  campaignId?: string | null;
  clientId?: string | null;
  creativeVersion: number;
  snapshotHash: string;
  destinations?: Array<Record<string, unknown>>;
  policy: string;
  status: string;
  submittedBy: string;
  submittedAt?: string | null;
  decidedBy?: string | null;
  decidedAt?: string | null;
  decisionReason?: string | null;
  staleAt?: string | null;
  staleReason?: string | null;
  revision: number;
  decisions?: MarketingReviewDecisionDto[];
  createdAt?: string | null;
  updatedAt?: string | null;
};

export type MarketingContactDto = {
  id: string;
  clientId?: string | null;
  email?: string | null;
  phone?: string | null;
  fullName?: string | null;
  lists?: string[];
  consentStatus: string;
  excluded: boolean;
  metadata?: Record<string, unknown> | null;
  revision: number;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export type MarketingAudienceSnapshotDto = {
  id: string;
  clientId?: string | null;
  channel: string;
  mode: string;
  criteria?: Record<string, unknown> | null;
  revision: number;
  members?: Array<{
    id: string;
    contactId: string;
    eligible: boolean;
    reasons?: string[];
    channels?: Record<string, unknown> | null;
  }>;
  createdAt?: string | null;
};

export type MarketingOccurrenceDto = {
  id: string;
  postId: string;
  campaignId?: string | null;
  reviewId?: string | null;
  creativeVersion: number;
  scheduledFor?: string | null;
  timezone: string;
  status: string;
  operationKey: string;
  targets?: Record<string, unknown>;
  revision: number;
  jobs?: MarketingDeliveryJobDto[];
  createdAt?: string | null;
  updatedAt?: string | null;
};

export type MarketingDeliveryJobDto = {
  id: string;
  occurrenceId: string;
  postId: string;
  campaignId?: string | null;
  targetAccountId?: string | null;
  platform: string;
  status: string;
  operationKey: string;
  attemptCount: number;
  scheduledFor?: string | null;
  externalPostId?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  receipt?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export type MarketingOutcomeDto = {
  id: string;
  dedupeKey: string;
  type: string;
  status: string;
  campaignId?: string | null;
  postId?: string | null;
  occurrenceId?: string | null;
  jobId?: string | null;
  amountMinor: number;
  currency: string;
  occurredAt?: string | null;
  metadata?: Record<string, unknown> | null;
};

export type MarketingPostInsightDto = {
  postId: string;
  availability: "available" | "unavailable" | string;
  stale: boolean;
  accepted?: number | null;
  confirmedDelivery?: number | null;
  published?: number | null;
  failed?: number | null;
  held?: number | null;
  unknown?: number | null;
  queued?: number | null;
  grossRevenueMinor?: number | null;
  refundsMinor?: number | null;
  netRevenueMinor?: number | null;
  inferredRevenueMinor?: number | null;
  confirmedOrders?: number | null;
  lastObservedAt?: string | null;
  note?: string;
};

export type MarketingInsightsDto = {
  period: { from: string; to: string; timezone: string };
  scope: { campaignId: string | null; postId: string | null };
  availability: "available" | "unavailable" | string;
  stale: boolean;
  totals: {
    postsWithData: number;
    accepted: number;
    confirmedDelivery: number;
    failed: number;
    held: number;
    unknown: number;
    netRevenueMinor: number;
    inferredRevenueMinor: number;
    confirmedRevenueMinor: number;
  };
  byPostId: Record<string, MarketingPostInsightDto>;
  outcomes: MarketingOutcomeDto[];
  generatedAt?: string;
};

function marketingQuery(
  params: Record<string, string | number | boolean | null | undefined>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === "") continue;
    search.set(key, String(value));
  }
  return search.toString();
}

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
  marketing: {
    listCampaigns: (
      filters: { clientId?: string; status?: string } = {},
      signal?: AbortSignal,
    ) =>
      growthApiRequest<{ campaigns: MarketingCampaignDto[] }>(
        growthApiRoutes.marketing.campaigns(
          marketingQuery({ clientId: filters.clientId, status: filters.status }),
        ),
        { method: "GET", signal },
      ),
    getCampaign: (id: string, signal?: AbortSignal) =>
      growthApiRequest<{
        campaign: MarketingCampaignDto;
        links: MarketingCampaignLinkDto[];
        transitions: MarketingCampaignTransitionDto[];
      }>(growthApiRoutes.marketing.campaign(id), { method: "GET", signal }),
    createCampaign: (
      input: Record<string, unknown>,
      opts?: { idempotencyKey?: string | null },
    ) =>
      growthApiRequest<{ campaign: MarketingCampaignDto }>(
        growthApiRoutes.marketing.campaigns(),
        { method: "POST", body: input, idempotencyKey: opts?.idempotencyKey },
      ),
    updateCampaign: (
      id: string,
      input: Record<string, unknown>,
      opts?: { ifMatch?: string | number | null; idempotencyKey?: string | null },
    ) =>
      growthApiRequest<{ campaign: MarketingCampaignDto }>(
        growthApiRoutes.marketing.campaign(id),
        {
          method: "PATCH",
          body: input,
          ifMatch: opts?.ifMatch != null ? String(opts.ifMatch) : undefined,
          idempotencyKey: opts?.idempotencyKey,
        },
      ),
    deleteCampaign: (id: string, opts?: { ifMatch?: string | number | null }) =>
      growthApiRequest<{ success: boolean; id: string }>(
        growthApiRoutes.marketing.campaign(id),
        {
          method: "DELETE",
          ifMatch: opts?.ifMatch != null ? String(opts.ifMatch) : undefined,
        },
      ),
    campaignLifecycle: (
      id: string,
      input: {
        action: "pause" | "resume" | "close";
        expectedRevision?: number;
        reason?: string;
        note?: string;
        skipMissed?: boolean;
        reschedules?: Record<string, number>;
      },
      opts?: { idempotencyKey?: string | null },
    ) =>
      growthApiRequest<{
        campaign: MarketingCampaignDto;
        transition?: MarketingCampaignTransitionDto;
        impact?: Record<string, unknown>;
        replayed?: boolean;
      }>(growthApiRoutes.marketing.campaignLifecycle(id), {
        method: "POST",
        body: input,
        idempotencyKey: opts?.idempotencyKey,
      }),
    linkContent: (
      campaignId: string,
      input: { postId: string; phaseKey?: string | null; expectedRevision?: number },
      opts?: { idempotencyKey?: string | null },
    ) =>
      growthApiRequest<{
        link: MarketingCampaignLinkDto;
        campaign: MarketingCampaignDto;
        idempotent?: boolean;
      }>(growthApiRoutes.marketing.campaignLinks(campaignId), {
        method: "POST",
        body: input,
        idempotencyKey: opts?.idempotencyKey,
      }),
    unlinkContent: (
      campaignId: string,
      postId: string,
      opts?: { ifMatch?: string | number | null },
    ) =>
      growthApiRequest<{ success: boolean; postId: string; campaign: MarketingCampaignDto }>(
        growthApiRoutes.marketing.campaignLink(campaignId, postId),
        {
          method: "DELETE",
          ifMatch: opts?.ifMatch != null ? String(opts.ifMatch) : undefined,
        },
      ),
    copyContentToCampaign: (
      campaignId: string,
      input: { postId: string; phaseKey?: string | null; expectedRevision?: number },
    ) =>
      growthApiRequest<{
        postId: string;
        sourcePostId: string;
        link: MarketingCampaignLinkDto;
        campaign: MarketingCampaignDto;
        post: { id: string };
      }>(growthApiRoutes.marketing.campaignLinksCopy(campaignId), {
        method: "POST",
        body: input,
      }),
    listReviews: (
      filters: { postId?: string; status?: string; clientId?: string } = {},
      signal?: AbortSignal,
    ) =>
      growthApiRequest<{ reviews: MarketingReviewDto[] }>(
        growthApiRoutes.marketing.reviews(
          marketingQuery({
            postId: filters.postId,
            status: filters.status,
            clientId: filters.clientId,
          }),
        ),
        { method: "GET", signal },
      ),
    getReview: (id: string, signal?: AbortSignal) =>
      growthApiRequest<{ review: MarketingReviewDto }>(
        growthApiRoutes.marketing.review(id),
        { method: "GET", signal },
      ),
    submitReview: (
      postId: string,
      input: Record<string, unknown> = {},
    ) =>
      growthApiRequest<{ review: MarketingReviewDto; idempotent?: boolean }>(
        growthApiRoutes.marketing.postReviews(postId),
        { method: "POST", body: input },
      ),
    decideReview: (
      reviewId: string,
      input: {
        decision: "approve" | "request_changes" | "resubmit";
        expectedRevision?: number;
        reason?: string;
      },
    ) =>
      growthApiRequest<{ review: MarketingReviewDto }>(
        growthApiRoutes.marketing.reviewDecision(reviewId),
        { method: "POST", body: input },
      ),
    listContacts: (
      filters: { clientId?: string; list?: string } = {},
      signal?: AbortSignal,
    ) =>
      growthApiRequest<{ contacts: MarketingContactDto[] }>(
        growthApiRoutes.marketing.contacts(
          marketingQuery({ clientId: filters.clientId, list: filters.list }),
        ),
        { method: "GET", signal },
      ),
    createContact: (input: Record<string, unknown>) =>
      growthApiRequest<{ contact: MarketingContactDto }>(
        growthApiRoutes.marketing.contacts(),
        { method: "POST", body: input },
      ),
    updateContact: (
      id: string,
      input: Record<string, unknown>,
      opts?: { ifMatch?: string | number | null },
    ) =>
      growthApiRequest<{ contact: MarketingContactDto }>(
        growthApiRoutes.marketing.contact(id),
        {
          method: "PATCH",
          body: input,
          ifMatch: opts?.ifMatch != null ? String(opts.ifMatch) : undefined,
        },
      ),
    createAudienceSnapshot: (input: Record<string, unknown>) =>
      growthApiRequest<{
        snapshot: MarketingAudienceSnapshotDto;
        summary: Record<string, unknown>;
      }>(growthApiRoutes.marketing.audienceSnapshots, { method: "POST", body: input }),
    getAudienceSnapshot: (id: string, signal?: AbortSignal) =>
      growthApiRequest<{
        snapshot: MarketingAudienceSnapshotDto;
        summary: Record<string, unknown>;
      }>(growthApiRoutes.marketing.audienceSnapshot(id), { method: "GET", signal }),
    recheckAudienceSnapshot: (
      id: string,
      input: { confirmDynamic?: boolean } = {},
    ) =>
      growthApiRequest<{
        snapshot: MarketingAudienceSnapshotDto;
        changed: Array<Record<string, unknown>>;
        outsideSnapshot: Array<Record<string, unknown>>;
        added: number;
        requiresConfirmation: boolean;
      }>(growthApiRoutes.marketing.audienceSnapshotRecheck(id), {
        method: "POST",
        body: input,
      }),
    preflightPost: (postId: string, input: Record<string, unknown> = {}) =>
      growthApiRequest<{
        ok: boolean;
        blockers: Array<{ code: string; message: string; field?: string }>;
        targets: Array<Record<string, unknown>>;
        reviewId: string | null;
        snapshotHash: string;
        creativeVersion: number;
        scheduledFor: string | null;
        audienceSnapshotId: string | null;
        postStatus: string;
      }>(growthApiRoutes.marketing.postPreflight(postId), {
        method: "POST",
        body: input,
      }),
    schedulePost: (
      postId: string,
      input: Record<string, unknown>,
      opts?: { idempotencyKey?: string | null },
    ) =>
      growthApiRequest<{
        occurrence: MarketingOccurrenceDto;
        preflight?: Record<string, unknown>;
        idempotent?: boolean;
      }>(growthApiRoutes.marketing.postSchedule(postId), {
        method: "POST",
        body: input,
        idempotencyKey: opts?.idempotencyKey,
      }),
    listOccurrences: (
      filters: { campaignId?: string; postId?: string; status?: string } = {},
      signal?: AbortSignal,
    ) =>
      growthApiRequest<{ occurrences: MarketingOccurrenceDto[] }>(
        growthApiRoutes.marketing.occurrences(
          marketingQuery({
            campaignId: filters.campaignId,
            postId: filters.postId,
            status: filters.status,
          }),
        ),
        { method: "GET", signal },
      ),
    getOccurrence: (id: string, signal?: AbortSignal) =>
      growthApiRequest<{ occurrence: MarketingOccurrenceDto }>(
        growthApiRoutes.marketing.occurrence(id),
        { method: "GET", signal },
      ),
    occurrenceAction: (id: string, action: "hold" | "resume" | "cancel") =>
      growthApiRequest<{ occurrence: MarketingOccurrenceDto; actorId?: string }>(
        growthApiRoutes.marketing.occurrenceAction(id, action),
        { method: "POST", body: {} },
      ),
    dispatchOccurrence: (id: string) =>
      growthApiRequest<{
        occurrence: MarketingOccurrenceDto;
        providerCalls?: Array<Record<string, unknown>>;
      }>(growthApiRoutes.marketing.occurrenceDispatch(id), { method: "POST", body: {} }),
    listJobs: (
      filters: { campaignId?: string; postId?: string; status?: string } = {},
      signal?: AbortSignal,
    ) =>
      growthApiRequest<{ jobs: MarketingDeliveryJobDto[] }>(
        growthApiRoutes.marketing.jobs(
          marketingQuery({
            campaignId: filters.campaignId,
            postId: filters.postId,
            status: filters.status,
          }),
        ),
        { method: "GET", signal },
      ),
    retryJob: (id: string) =>
      growthApiRequest<{ job: MarketingDeliveryJobDto; actorId?: string }>(
        growthApiRoutes.marketing.jobRetry(id),
        { method: "POST", body: {} },
      ),
    reconcileJob: (id: string, input: { outcome: "confirmed" | "failed"; externalId?: string }) =>
      growthApiRequest<{
        job: MarketingDeliveryJobDto;
        receipt?: Record<string, unknown>;
      }>(growthApiRoutes.marketing.jobReconcile(id), { method: "POST", body: input }),
    listOutcomes: (
      filters: { campaignId?: string; postId?: string; from?: string; to?: string } = {},
      signal?: AbortSignal,
    ) =>
      growthApiRequest<{ outcomes: MarketingOutcomeDto[] }>(
        growthApiRoutes.marketing.outcomes(
          marketingQuery({
            campaignId: filters.campaignId,
            postId: filters.postId,
            from: filters.from,
            to: filters.to,
          }),
        ),
        { method: "GET", signal },
      ),
    createOutcome: (input: Record<string, unknown>) =>
      growthApiRequest<{ outcome: MarketingOutcomeDto; idempotent?: boolean }>(
        growthApiRoutes.marketing.outcomes(),
        { method: "POST", body: input },
      ),
    getInsights: (
      filters: {
        campaignId?: string;
        postId?: string;
        from?: string;
        to?: string;
        timezone?: string;
      } = {},
      signal?: AbortSignal,
    ) =>
      growthApiRequest<MarketingInsightsDto>(
        growthApiRoutes.marketing.insights(
          marketingQuery({
            campaignId: filters.campaignId,
            postId: filters.postId,
            from: filters.from,
            to: filters.to,
            timezone: filters.timezone,
          }),
        ),
        { method: "GET", signal },
      ),
    exportInsights: (
      filters: {
        campaignId?: string;
        postId?: string;
        from?: string;
        to?: string;
        timezone?: string;
      } = {},
      signal?: AbortSignal,
    ) =>
      growthApiRequest<string>(
        growthApiRoutes.marketing.insightsExport(
          marketingQuery({
            campaignId: filters.campaignId,
            postId: filters.postId,
            from: filters.from,
            to: filters.to,
            timezone: filters.timezone,
          }),
        ),
        { method: "GET", signal },
      ),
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
