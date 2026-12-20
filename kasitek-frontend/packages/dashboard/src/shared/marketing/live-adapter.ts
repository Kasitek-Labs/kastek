import {
  ApiClientError,
  LiveCapabilityUnavailableError,
  agencyApi,
  connectionsApi,
  marketingApi,
  type AnalyticsQueryInput,
  type AnalyticsQueryResultDto,
  type ConnectionDto,
  type MarketingAudienceSnapshotDto,
  type MarketingCampaignDto,
  type MarketingCampaignLinkDto,
  type MarketingCampaignTransitionDto,
  type MarketingContactDto,
  type MarketingDeliveryJobDto,
  type MarketingInsightsDto,
  type MarketingOccurrenceDto,
  type MarketingOutcomeDto,
  type MarketingReviewDto,
  type SocialChannelDto,
  type SocialInsightsDto,
  type SocialPostDto,
  type SocialPostMediaDto,
  type SocialPostUpsertInput,
  type SocialPublishBatchDto,
  type SocialPublishBatchPreflightDto,
  type SocialPublishJobAction,
  type SocialPublishJobDto,
  type WhatsappCampaignDto,
  type WhatsappTemplateDto,
} from "../api";
import type { GrowthTemplate } from "../../products/growth/data/growth-data";
import type { Attempt } from "./delivery-engine";
import { dayLabel, type CreativeTarget, type ReviewStage, type TargetApprovalRecord, type TargetOverride } from "./editorial";
import { blankBrief, buildPhases } from "./campaign-planning";
import type { Actor, LabState, Outcome } from "./lab-state";
import type { DemoRecipient } from "./delivery-audience";
import type {
  CampaignBrief,
  CampaignMode,
  CampaignPhase,
  CampaignPhaseKey,
  CampaignReviewCadence,
  CampaignSetupStep,
  CampaignStatus,
  ChannelFormat,
  ConnectionHealth,
  ContentMediaMeta,
  DeliverableStatus,
  MarketingCampaign,
  MarketingDeliverable,
  PublicationDestination,
  ReviewComment,
  SharedMediaAsset,
  SocialAccount,
  WorkspaceConnection,
} from "./marketing-types";

export type ConnectionRecord = WorkspaceConnection;

export type ReconciledInsightSummary = {
  postId: string;
  status: "confirmed" | "accepted" | "unknown" | "unavailable";
  metrics: Record<
    string,
    { value: number | null; availability: string; observedAt: string | null }
  >;
  stale: boolean;
  note?: string;
};

export type MarketingCampaignRecord = {
  campaign: MarketingCampaign;
  revision: number;
  raw: MarketingCampaignDto;
};

export type MarketingCampaignDetailRecord = MarketingCampaignRecord & {
  links: MarketingCampaignLinkDto[];
  transitions: MarketingCampaignTransitionDto[];
};

export type LiveWorkspaceSnapshot = {
  accounts: SocialAccount[];
  connections: ConnectionRecord[];
  deliverables: MarketingDeliverable[];
  attempts: Attempt[];
  templates: GrowthTemplate[];
  campaigns: MarketingCampaign[];
  campaignRevisions: Record<string, number>;
  whatsappCampaigns: WhatsappCampaignDto[];
  media: SharedMediaAsset[];
  mediaMeta: Record<string, ContentMediaMeta>;
  revisions: Record<string, string>;
  insights: Record<string, ReconciledInsightSummary>;
  marketingInsights: MarketingInsightsDto | null;
  occurrences: MarketingOccurrenceDto[];
  contacts: MarketingContactDto[];
  outcomes: MarketingOutcomeDto[];
  partialErrors: string[];
};

export type MarketingInsightFilters = {
  campaignId?: string;
  postId?: string;
  from?: string;
  to?: string;
  timezone?: string;
};

export interface MarketingBackendAdapter {
  product: "growth" | "agency";
  loadWorkspaceSnapshot(): Promise<LiveWorkspaceSnapshot>;
  listCampaigns(filters?: { clientId?: string; status?: string }): Promise<MarketingCampaign[]>;
  getCampaign(id: string): Promise<MarketingCampaignDetailRecord>;
  createCampaign(
    input: Record<string, unknown>,
    opts?: { idempotencyKey?: string | null },
  ): Promise<MarketingCampaignRecord>;
  updateCampaign(
    id: string,
    patch: Record<string, unknown>,
    opts?: { ifMatch?: number | null; idempotencyKey?: string | null },
  ): Promise<MarketingCampaignRecord>;
  deleteCampaign(id: string, opts?: { ifMatch?: number | null }): Promise<{ ok: boolean }>;
  campaignLifecycle(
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
  ): Promise<{
    campaign: MarketingCampaign;
    revision: number;
    transition?: MarketingCampaignTransitionDto;
    impact?: Record<string, unknown>;
  }>;
  linkContent(
    campaignId: string,
    input: { postId: string; phaseKey?: string | null; expectedRevision?: number },
    opts?: { idempotencyKey?: string | null },
  ): Promise<{
    campaign: MarketingCampaign;
    revision: number;
    link: MarketingCampaignLinkDto;
  }>;
  unlinkContent(
    campaignId: string,
    postId: string,
    opts?: { ifMatch?: number | null },
  ): Promise<{ campaign: MarketingCampaign; revision: number }>;
  copyContentToCampaign(
    campaignId: string,
    input: { postId: string; phaseKey?: string | null; expectedRevision?: number },
  ): Promise<{
    campaign: MarketingCampaign;
    revision: number;
    postId: string;
    sourcePostId: string;
  }>;
  listReviews(filters?: {
    postId?: string;
    status?: string;
    clientId?: string;
  }): Promise<MarketingReviewDto[]>;
  submitReview(postId: string, input?: Record<string, unknown>): Promise<MarketingReviewDto>;
  decideReview(
    reviewId: string,
    input: {
      decision: "approve" | "request_changes" | "resubmit";
      expectedRevision?: number;
      reason?: string;
    },
  ): Promise<MarketingReviewDto>;
  listContacts(filters?: { clientId?: string; list?: string }): Promise<MarketingContactDto[]>;
  createContact(input: Record<string, unknown>): Promise<MarketingContactDto>;
  updateContact(
    id: string,
    patch: Record<string, unknown>,
    opts?: { ifMatch?: number | null },
  ): Promise<MarketingContactDto>;
  createAudienceSnapshot(input: Record<string, unknown>): Promise<{
    snapshot: MarketingAudienceSnapshotDto;
    summary: Record<string, unknown>;
  }>;
  getAudienceSnapshot(id: string): Promise<{
    snapshot: MarketingAudienceSnapshotDto;
    summary: Record<string, unknown>;
  }>;
  recheckAudienceSnapshot(id: string, input?: { confirmDynamic?: boolean }): Promise<{
    snapshot: MarketingAudienceSnapshotDto;
    changed: Array<Record<string, unknown>>;
    outsideSnapshot: Array<Record<string, unknown>>;
    added: number;
    requiresConfirmation: boolean;
  }>;
  preflightPost(postId: string, input?: Record<string, unknown>): Promise<Record<string, unknown>>;
  schedulePost(
    postId: string,
    input: Record<string, unknown>,
    opts?: { idempotencyKey?: string | null },
  ): Promise<{
    occurrence: MarketingOccurrenceDto;
    preflight?: Record<string, unknown>;
    idempotent?: boolean;
  }>;
  listOccurrences(filters?: {
    campaignId?: string;
    postId?: string;
    status?: string;
  }): Promise<MarketingOccurrenceDto[]>;
  occurrenceAction(
    id: string,
    action: "hold" | "resume" | "cancel",
  ): Promise<{ occurrence: MarketingOccurrenceDto }>;
  dispatchOccurrence(id: string): Promise<{
    occurrence: MarketingOccurrenceDto;
    providerCalls?: Array<Record<string, unknown>>;
  }>;
  listJobs(filters?: {
    campaignId?: string;
    postId?: string;
    status?: string;
  }): Promise<MarketingDeliveryJobDto[]>;
  retryJob(id: string): Promise<{ job: MarketingDeliveryJobDto }>;
  reconcileJob(
    id: string,
    input: { outcome: "confirmed" | "failed"; externalId?: string },
  ): Promise<{ job: MarketingDeliveryJobDto; receipt?: Record<string, unknown> }>;
  listOutcomes(filters?: {
    campaignId?: string;
    postId?: string;
    from?: string;
    to?: string;
  }): Promise<MarketingOutcomeDto[]>;
  createOutcome(input: Record<string, unknown>): Promise<{ outcome: MarketingOutcomeDto }>;
  getInsights(filters?: MarketingInsightFilters): Promise<MarketingInsightsDto>;
  exportInsights(filters?: MarketingInsightFilters): Promise<string>;
  loadMarketingInsights(filters?: MarketingInsightFilters): Promise<MarketingInsightsDto>;
  savePostDraft(
    item: MarketingDeliverable,
    opts?: { idempotencyKey?: string; expectedRevision?: string; ifMatch?: string },
  ): Promise<{ deliverable: MarketingDeliverable; revision: string; post: SocialPostDto }>;
  uploadMedia(file: File): Promise<{ asset: SharedMediaAsset; meta: ContentMediaMeta; url: string }>;
  mediaPreviewUrl(assetId: string): string;
  preflightPublish(postId: string): Promise<SocialPublishBatchPreflightDto>;
  submitPublishBatch(
    postId: string,
    idempotencyKey: string,
  ): Promise<{ batch: SocialPublishBatchDto; post: SocialPostDto }>;
  retryPublishBatch(
    batchId: string,
    idempotencyKey: string,
  ): Promise<{ batch: SocialPublishBatchDto; post: SocialPostDto }>;
  publishJobAction(
    jobId: string,
    action: SocialPublishJobAction,
  ): Promise<{ post: SocialPostDto | null }>;
  loadPostInsights(postId: string): Promise<ReconciledInsightSummary>;
  loadWorkspaceInsights(): Promise<Record<string, ReconciledInsightSummary>>;
  preflightWhatsAppCampaign(input: Record<string, unknown>): Promise<Record<string, unknown>>;
  createWhatsAppCampaign(input: Record<string, unknown>): Promise<WhatsappCampaignDto>;
  launchWhatsAppCampaign(id: string): Promise<WhatsappCampaignDto>;
  updateWhatsAppCampaign(
    id: string,
    patch: Record<string, unknown>,
  ): Promise<WhatsappCampaignDto>;
  queryAnalytics(input: AnalyticsQueryInput): Promise<AnalyticsQueryResultDto>;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}

function normalizeSocialProvider(
  raw?: string | null,
): "instagram" | "facebook" | "linkedin" | null {
  if (!raw) return null;
  const value = raw.trim().toLowerCase();
  if (value === "instagram" || value === "ig" || value === "instagram_business") return "instagram";
  if (value === "facebook" || value === "fb" || value === "facebook_page") return "facebook";
  if (value === "linkedin" || value === "li" || value === "linkedin_page") return "linkedin";
  return null;
}

function providerLabelFor(provider: SocialAccount["provider"]): string {
  if (provider === "linkedin") return "LinkedIn";
  if (provider === "facebook") return "Facebook Page";
  return "Instagram";
}

function channelNameFor(provider: CreativeTarget["provider"]): string {
  if (provider === "linkedin") return "LinkedIn";
  if (provider === "facebook") return "Facebook";
  return "Instagram";
}

function initialsFor(value: string): string {
  const parts = value
    .replace(/^@/, "")
    .split(/[\s._-]+/)
    .filter(Boolean);
  const first = parts[0]?.[0] ?? "W";
  const second = parts[1]?.[0] ?? parts[0]?.[1] ?? "";
  return (first + second).toUpperCase();
}

function mapConnectionHealth(
  rawStatus?: string | null,
  connection?: ConnectionDto,
): ConnectionHealth {
  const statuses = [
    rawStatus,
    connection?.status,
    connection?.healthStatus,
    connection?.credentialStatus,
  ]
    .filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
    .map((entry) => entry.trim().toUpperCase());

  if (
    statuses.some(
      (s) =>
        s === "DISCONNECTED" ||
        s === "REVOKED" ||
        s === "DISABLED" ||
        s === "INACTIVE",
    )
  ) {
    return "disconnected";
  }

  if (
    statuses.some(
      (s) =>
        s === "NEEDS_REAUTH" ||
        s === "NEEDS_ATTENTION" ||
        s === "EXPIRED" ||
        s === "TOKEN_EXPIRED" ||
        s === "ERROR" ||
        s === "DEGRADED",
    )
  ) {
    return "expired";
  }

  if (
    statuses.some(
      (s) => s === "CONNECTED" || s === "ACTIVE" || s === "HEALTHY" || s === "OK",
    )
  ) {
    return "connected";
  }

  return "disconnected";
}

function formatDurationMs(durationMs: number): string {
  const totalSeconds = Math.max(0, Math.round(durationMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function parseTimestamp(value?: string | null, fallback = 0): number {
  if (!value) return fallback;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function formatProviderDisplay(raw: string): string {
  const lower = raw.trim().toLowerCase();
  if (lower === "instagram") return "Instagram";
  if (lower === "facebook" || lower === "facebook_page") return "Facebook";
  if (lower === "linkedin") return "LinkedIn";
  if (lower === "whatsapp") return "WhatsApp";
  if (lower === "email" || lower === "gmail" || lower === "outlook") return "Email";
  if (lower === "tiktok") return "TikTok";
  if (lower === "threads") return "Threads";
  if (lower === "bluesky") return "Bluesky";
  if (lower === "x" || lower === "twitter") return "X";
  return raw
    .split(/[_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");
}

function connectionFormatFor(provider: string): ChannelFormat {
  const lower = provider.trim().toLowerCase();
  if (lower === "whatsapp") return "whatsapp";
  if (
    lower === "email" ||
    lower === "gmail" ||
    lower === "outlook" ||
    lower === "google" ||
    lower === "microsoft"
  ) {
    return "email";
  }
  return "social";
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiClientError) return error.message;
  if (error instanceof Error && error.message.trim()) return error.message;
  return fallback;
}

function isObjectArray(value: unknown): value is Record<string, unknown>[] {
  return Array.isArray(value);
}

export function mapConnectionsToSocialAccounts(
  channels: SocialChannelDto[],
  connections?: ConnectionDto[],
): SocialAccount[] {
  const connList = connections ?? [];
  const connById = new Map<string, ConnectionDto>();
  for (const conn of connList) {
    connById.set(conn.id, conn);
  }

  const accounts: SocialAccount[] = [];
  for (const channel of channels) {
    const provider = normalizeSocialProvider(channel.platform);
    if (!provider) continue;

    const meta = asRecord(channel.metadata);
    const metaConnId = asString(meta.connectionId);
    const matchedConn =
      (metaConnId ? connById.get(metaConnId) : undefined) ??
      connById.get(channel.id) ??
      connList.find((conn) => {
        if (normalizeSocialProvider(conn.provider) !== provider) return false;
        if (channel.externalAccountId && conn.externalAccountId) {
          return conn.externalAccountId === channel.externalAccountId;
        }
        if (channel.handle && conn.handle) {
          return conn.handle === channel.handle;
        }
        return false;
      });

    const status = mapConnectionHealth(channel.status, matchedConn);
    const externalId = channel.externalAccountId ?? matchedConn?.externalAccountId ?? "";
    const handle =
      channel.handle ??
      matchedConn?.handle ??
      channel.displayName ??
      matchedConn?.displayName ??
      channel.id;
    const displayName = channel.displayName ?? matchedConn?.displayName ?? handle;
    const statusReason =
      status === "expired"
        ? matchedConn?.lastError ?? "Access expired · Reconnect to publish"
        : status === "disconnected"
          ? "Account disconnected"
          : undefined;

    accounts.push({
      id: channel.id,
      connectionId: matchedConn?.id ?? metaConnId ?? channel.id,
      workspaceId: channel.userId ?? asString(meta.workspaceId) ?? "",
      clientId: asString(meta.clientId),
      clientName: asString(meta.clientName),
      provider,
      providerLabel: providerLabelFor(provider),
      externalId,
      handle,
      displayName,
      status,
      statusReason,
      initials: initialsFor(handle || displayName),
      reconnectable: true,
    });
  }
  return accounts;
}

export function mapConnectionDtosToWorkspaceConnections(
  connections: ConnectionDto[],
): ConnectionRecord[] {
  return connections.map((conn) => {
    const format = connectionFormatFor(conn.provider);
    const status = mapConnectionHealth(conn.status, conn);
    const selectedAccount =
      conn.handle || conn.displayName || conn.externalAccountId || conn.provider;
    return {
      id: conn.id,
      provider: conn.provider.trim().toLowerCase(),
      name: conn.displayName || formatProviderDisplay(conn.provider),
      kind: format === "social" ? "Social" : "Messaging",
      format,
      status,
      selectedAccount,
      availableAccounts: selectedAccount ? [selectedAccount] : [],
      lastChecked: conn.lastCheckedAt ?? "—",
      reason:
        conn.lastError ??
        (status === "expired"
          ? "Access expired · Reconnect to publish"
          : status === "disconnected"
            ? "Account disconnected"
            : undefined),
    };
  });
}

function mapPostStatusToDeliverableStatus(
  rawStatus?: string | null,
  publishJobs: SocialPublishJobDto[] = [],
): DeliverableStatus {
  const status = (rawStatus ?? "DRAFT").trim().toUpperCase();
  if (status === "DRAFT" || status === "CANCELED" || status === "CANCELLED") return "draft";
  if (status === "NEEDS_REVIEW" || status === "PENDING_REVIEW" || status === "IN_REVIEW") {
    return "needs_review";
  }
  if (status === "CHANGES_REQUESTED") return "changes_requested";
  if (status === "APPROVED") return "approved";
  if (status === "SCHEDULED" || status === "QUEUED" || status === "PROCESSING") return "scheduled";
  if (status === "PUBLISHED" || status === "LIVE") return "published";
  if (status === "PAUSED") return "paused";
  if (status === "FAILED" || status === "PARTIAL" || status === "PARTIALLY_PUBLISHED") {
    const hasPublished = publishJobs.some(
      (job) =>
        job.status.trim().toUpperCase() === "PUBLISHED" &&
        Boolean(job.externalPostId && job.externalPostId.trim()),
    );
    return hasPublished ? "published" : "paused";
  }
  return "draft";
}

function mapDeliverableStatusToPostStatus(status: DeliverableStatus): string {
  switch (status) {
    case "scheduled":
    case "paused":
      return "SCHEDULED";
    case "published":
    case "live":
      return "PUBLISHED";
    case "draft":
    case "preloaded":
    case "needs_review":
    case "changes_requested":
    case "approved":
    default:
      // Review state is authoritative in MarketingReview/_marketingReviewStatus;
      // the social post itself stays editable until the marketing schedule runs.
      return "DRAFT";
  }
}

export function mapSocialPostToDeliverable(
  post: SocialPostDto,
  accounts?: SocialAccount[],
): MarketingDeliverable {
  const meta = asRecord(post.metadata);
  const accountsList = accounts ?? [];
  const accountById = new Map<string, SocialAccount>();
  const accountByConnectionId = new Map<string, SocialAccount>();
  for (const account of accountsList) {
    accountById.set(account.id, account);
    if (account.connectionId && !accountByConnectionId.has(account.connectionId)) {
      accountByConnectionId.set(account.connectionId, account);
    }
  }

  const rawChannels = Array.isArray(post.channels) ? post.channels : [];
  const rawVariants = Array.isArray(post.variants) ? post.variants : [];

  const targets: CreativeTarget[] = [];
  if (rawChannels.length > 0 || rawVariants.length > 0) {
    for (const variant of rawVariants) {
      const vMeta = asRecord(variant.metadata);
      const rawAccountId = variant.channelConnectionId ?? asString(vMeta.accountId);
      const matchedAccount = rawAccountId
        ? accountById.get(rawAccountId) ?? accountByConnectionId.get(rawAccountId)
        : undefined;
      const provider = normalizeSocialProvider(variant.platform) ?? matchedAccount?.provider;
      if (!provider) continue;

      const accountId = rawAccountId ?? matchedAccount?.id ?? "";
      const connectionId =
        matchedAccount?.connectionId ?? asString(vMeta.connectionId) ?? accountId;
      const boundExternalId =
        asString(vMeta.boundExternalId) ?? matchedAccount?.externalId ?? "";
      const boundHandle = asString(vMeta.boundHandle) ?? matchedAccount?.handle ?? "";

      const overrides: TargetOverride = {};
      if (typeof vMeta.captionOverride === "string") {
        overrides.caption = vMeta.captionOverride;
      } else if (typeof variant.content === "string" && variant.content !== post.content) {
        overrides.caption = variant.content;
      }
      if (typeof variant.format === "string" && variant.format.trim().length > 0) {
        overrides.format = variant.format;
      }
      if (typeof vMeta.crop === "string") overrides.crop = vMeta.crop;
      if (typeof vMeta.link === "string") overrides.link = vMeta.link;
      if (typeof vMeta.time === "string") overrides.time = vMeta.time;
      if (Array.isArray(vMeta.mediaIds)) {
        overrides.mediaIds = vMeta.mediaIds.filter(
          (id): id is string => typeof id === "string" && id.trim().length > 0,
        );
      }

      targets.push({
        accountId,
        connectionId,
        provider,
        boundExternalId,
        boundHandle,
        overrides,
      });
    }
  }

  const destinations: PublicationDestination[] = targets.map((target) => {
    const account =
      accountById.get(target.accountId) ?? accountByConnectionId.get(target.connectionId);
    const identityChanged =
      Boolean(account) &&
      ((target.boundExternalId && account!.externalId !== target.boundExternalId) ||
        (target.boundHandle && account!.handle !== target.boundHandle));
    const health: PublicationDestination["health"] = !account
      ? "disconnected"
      : account.status === "disconnected"
        ? "disconnected"
        : account.status === "expired" || identityChanged
          ? "attention"
          : "connected";
    return {
      id: "acct:" + target.accountId,
      provider: target.provider,
      label: channelNameFor(target.provider),
      account: account?.handle ?? target.boundHandle,
      accountId: target.accountId,
      health,
    };
  });

  const channelLabel = targets.length
    ? [...new Set(targets.map((target) => channelNameFor(target.provider)))].join(" · ")
    : rawChannels.length
      ? [...new Set(rawChannels.map((ch) => formatProviderDisplay(ch)))].join(" · ")
      : "No accounts selected";

  const sortedMedia = (Array.isArray(post.media) ? post.media : [])
    .slice()
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  const mediaIdsFromPost = sortedMedia
    .map((m) => m.assetId ?? m.id)
    .filter((id): id is string => typeof id === "string" && id.trim().length > 0);
  const mediaIds = mediaIdsFromPost.length
    ? mediaIdsFromPost
    : Array.isArray(meta.mediaIds)
      ? meta.mediaIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
      : [];

  let scheduledDate = asString(meta.scheduledDate) ?? "";
  let scheduledTime = asString(meta.scheduledTime) ?? "";
  if (post.scheduledFor && (!scheduledDate || !scheduledTime)) {
    const match = post.scheduledFor.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
    if (match) {
      if (!scheduledDate) scheduledDate = match[1];
      if (!scheduledTime) scheduledTime = match[2];
    }
  }

  const reviewMeta = asRecord(meta.review);
  const comments: ReviewComment[] = Array.isArray(meta.comments)
    ? meta.comments.filter((c): c is ReviewComment => {
        const rec = asRecord(c);
        return typeof rec.id === "string" && typeof rec.body === "string";
      })
    : [];

  const rawPostStatus = (post.status ?? "").trim().toUpperCase();
  const reviewStatus = asString(meta._marketingReviewStatus)?.trim().toUpperCase();
  const effectiveStatus =
    reviewStatus === "STALE"
      ? "STALE"
      : (rawPostStatus === "DRAFT" || rawPostStatus === "SCHEDULED") &&
          (reviewStatus === "NEEDS_REVIEW" || reviewStatus === "CHANGES_REQUESTED")
        ? reviewStatus
        : rawPostStatus === "DRAFT" && reviewStatus
          ? reviewStatus
          : post.status;

  return {
    id: post.id,
    campaignId: typeof meta.campaignId === "string" && meta.campaignId.trim() ? meta.campaignId : null,
    phaseKey: asString(meta.phaseKey) as CampaignPhaseKey | undefined,
    seriesId: asString(meta.seriesId),
    title: post.title ?? "",
    format: "social",
    channelLabel,
    body: post.content ?? "",
    headline: asString(meta.headline),
    ctaLabel: asString(meta.ctaLabel),
    destinationUrl: asString(meta.destinationUrl),
    utmTag: asString(meta.utmTag),
    status: mapPostStatusToDeliverableStatus(effectiveStatus, post.publishJobs),
    scheduledDate,
    scheduledDayLabel: dayLabel(scheduledDate),
    scheduledTime,
    owner: asString(meta.owner) ?? "",
    version: typeof meta.version === "number" && Number.isFinite(meta.version) ? meta.version : 1,
    comments,
    destinations,
    editorial: {
      mediaIds,
      targets,
      account: post.primaryChannel?.handle ?? post.primaryChannel?.displayName ?? undefined,
      placement: asString(meta.placement),
      reviewer: asString(reviewMeta.reviewer),
      due: asString(reviewMeta.due),
      reviewKey: asString(reviewMeta.reviewKey),
      reviewStages: Array.isArray(reviewMeta.reviewStages)
        ? (reviewMeta.reviewStages as ReviewStage[])
        : undefined,
      targetApprovals:
        reviewMeta.targetApprovals &&
        typeof reviewMeta.targetApprovals === "object" &&
        !Array.isArray(reviewMeta.targetApprovals)
          ? (reviewMeta.targetApprovals as Record<string, TargetApprovalRecord>)
          : undefined,
      decisions: Array.isArray(reviewMeta.decisions)
        ? (reviewMeta.decisions as NonNullable<MarketingDeliverable["editorial"]>["decisions"])
        : undefined,
    },
  };
}

export function mapDeliverableToSocialPostPayload(
  item: MarketingDeliverable,
): SocialPostUpsertInput {
  const targets = item.editorial?.targets ?? [];
  const channels = targets.length
    ? [...new Set(targets.map((target) => target.provider.toUpperCase()))]
    : [];

  const variants = targets.map((target) => {
    const variantMeta: Record<string, unknown> = {
      accountId: target.accountId,
      connectionId: target.connectionId,
      boundExternalId: target.boundExternalId,
      boundHandle: target.boundHandle,
    };
    if (target.overrides.caption !== undefined) variantMeta.captionOverride = target.overrides.caption;
    if (target.overrides.crop !== undefined) variantMeta.crop = target.overrides.crop;
    if (target.overrides.link !== undefined) variantMeta.link = target.overrides.link;
    if (target.overrides.time !== undefined) variantMeta.time = target.overrides.time;
    if (target.overrides.mediaIds !== undefined) variantMeta.mediaIds = target.overrides.mediaIds;

    return {
      channelConnectionId: target.accountId || target.connectionId || null,
      format: target.overrides.format ?? null,
      platform: target.provider.toUpperCase(),
      content: target.overrides.caption ?? item.body,
      metadata: variantMeta,
    };
  });

  const reviewMeta: Record<string, unknown> = {};
  if (item.editorial?.reviewKey !== undefined) reviewMeta.reviewKey = item.editorial.reviewKey;
  if (item.editorial?.reviewStages !== undefined) reviewMeta.reviewStages = item.editorial.reviewStages;
  if (item.editorial?.targetApprovals !== undefined) {
    reviewMeta.targetApprovals = item.editorial.targetApprovals;
  }
  if (item.editorial?.decisions !== undefined) reviewMeta.decisions = item.editorial.decisions;
  if (item.editorial?.reviewer !== undefined) reviewMeta.reviewer = item.editorial.reviewer;
  if (item.editorial?.due !== undefined) reviewMeta.due = item.editorial.due;

  const metadata: Record<string, unknown> = {
    campaignId: item.campaignId ?? null,
    version: item.version,
  };
  if (item.phaseKey) metadata.phaseKey = item.phaseKey;
  if (item.seriesId) metadata.seriesId = item.seriesId;
  if (item.editorial?.placement) metadata.placement = item.editorial.placement;
  if (item.destinationUrl) metadata.destinationUrl = item.destinationUrl;
  if (item.headline) metadata.headline = item.headline;
  if (item.ctaLabel) metadata.ctaLabel = item.ctaLabel;
  if (item.utmTag) metadata.utmTag = item.utmTag;
  if (item.owner) metadata.owner = item.owner;
  if (item.scheduledDate) metadata.scheduledDate = item.scheduledDate;
  if (item.scheduledTime) metadata.scheduledTime = item.scheduledTime;
  if (Object.keys(reviewMeta).length > 0) metadata.review = reviewMeta;

  const mediaIds = (item.editorial?.mediaIds ?? []).filter(
    (id): id is string => typeof id === "string" && id.trim().length > 0,
  );
  const scheduledFor =
    item.scheduledDate && /^([01]\d|2[0-3]):[0-5]\d$/.test(item.scheduledTime)
      ? `${item.scheduledDate}T${item.scheduledTime}:00.000Z`
      : null;

  return {
    title: item.title || null,
    content: item.body,
    channels,
    primaryChannelId: targets[0]?.accountId || targets[0]?.connectionId || null,
    status: targets.length === 0 ? "DRAFT" : mapDeliverableStatusToPostStatus(item.status),
    scheduledFor,
    metadata,
    variants,
    ...(mediaIds.length
      ? {
          mediaAssetIds: mediaIds,
          media: mediaIds.map((assetId, sortOrder) => ({ assetId, sortOrder })),
        }
      : {}),
  };
}

export function mapPublishJobsToAttempts(
  jobs: SocialPublishJobDto[],
  post: SocialPostDto,
): Attempt[] {
  const postMeta = asRecord(post.metadata);
  const campaignId =
    typeof postMeta.campaignId === "string" && postMeta.campaignId.trim()
      ? postMeta.campaignId
      : null;
  const version =
    typeof postMeta.version === "number" && Number.isFinite(postMeta.version)
      ? postMeta.version
      : 1;
  const variantById = new Map((post.variants ?? []).filter((v) => v.id).map((v) => [v.id!, v]));
  const variantByConnection = new Map(
    (post.variants ?? [])
      .filter((v) => v.channelConnectionId)
      .map((v) => [v.channelConnectionId!, v]),
  );

  // PENDING jobs are editable draft placeholders until an explicit publish batch queues them.
  return jobs
    .filter((job) => (job.status ?? "").trim().toUpperCase() !== "PENDING")
    .map((job) => {
    const jobMeta = asRecord(job.metadata);
    const rawStatus = (job.status ?? "").trim().toUpperCase();
    const isUnknownOutcome = jobMeta._kasitek_outcome === "UNKNOWN";

    let status: Attempt["status"];
    if (isUnknownOutcome) {
      status = "unknown";
    } else if (rawStatus === "PENDING" || rawStatus === "QUEUED") {
      status = "queued";
    } else if (rawStatus === "PROCESSING") {
      status = "processing";
    } else if (rawStatus === "PUBLISHED") {
      status = job.externalPostId && job.externalPostId.trim() ? "published" : "unknown";
    } else if (rawStatus === "FAILED") {
      status = "failed";
    } else if (rawStatus === "CANCELED" || rawStatus === "CANCELLED") {
      status = "cancelled";
    } else {
      status = "unknown";
    }

    const matchedVariant =
      (job.variantId ? variantById.get(job.variantId) : undefined) ??
      (job.channelConnectionId ? variantByConnection.get(job.channelConnectionId) : undefined);
    const vMeta = asRecord(matchedVariant?.metadata);
    const at = parseTimestamp(job.publishedAt ?? job.updatedAt ?? job.createdAt, 0);
    const due = parseTimestamp(job.scheduledFor ?? post.scheduledFor ?? job.createdAt, at);
    const destination =
      asString(vMeta.boundHandle) ??
      job.channelConnectionId ??
      job.platform;

    return {
      id: job.id,
      deliverableId: job.postId ?? post.id,
      campaignId,
      occurrence: "once",
      destinationId: job.channelConnectionId ? "acct:" + job.channelConnectionId : undefined,
      provider: job.platform.trim().toLowerCase(),
      providerRef: job.externalPostId ?? undefined,
      destination,
      at,
      due,
      status,
      costMinor: 0,
      version,
      fingerprint: "",
      message: matchedVariant?.content ?? post.content ?? "",
      history: [
        {
          at,
          actor: "System",
          status,
          reason:
            job.errorMessage ??
            (status === "unknown"
              ? "Outcome unknown · reconcile before retrying"
              : rawStatus || status),
        },
      ],
    };
  });
}

function parseInsightMetrics(
  raw: Record<string, unknown>,
): Record<string, { value: number | null; availability: string; observedAt: string | null }> {
  const out: Record<
    string,
    { value: number | null; availability: string; observedAt: string | null }
  > = {};

  const recordMetric = (
    key: string,
    value: unknown,
    availability?: unknown,
    observedAt?: unknown,
  ) => {
    const cleanKey = key.trim();
    if (!cleanKey) return;
    if (typeof value === "number" && Number.isFinite(value)) {
      out[cleanKey] = {
        value,
        availability: asString(availability) ?? "available",
        observedAt: asString(observedAt) ?? null,
      };
      return;
    }
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const entry = value as Record<string, unknown>;
      const numVal =
        typeof entry.value === "number" && Number.isFinite(entry.value) ? entry.value : null;
      out[cleanKey] = {
        value: numVal,
        availability: asString(entry.availability) ?? (numVal !== null ? "available" : "unavailable"),
        observedAt: asString(entry.observedAt) ?? asString(observedAt) ?? null,
      };
      return;
    }
    if (value === null) {
      out[cleanKey] = {
        value: null,
        availability: asString(availability) ?? "unavailable",
        observedAt: asString(observedAt) ?? null,
      };
    }
  };

  if (raw.metrics && typeof raw.metrics === "object" && !Array.isArray(raw.metrics)) {
    for (const [key, entry] of Object.entries(raw.metrics as Record<string, unknown>)) {
      recordMetric(key, entry);
    }
  }

  if (isObjectArray(raw.observations)) {
    for (const obs of raw.observations) {
      const key = asString(obs.metric) ?? asString(obs.key) ?? asString(obs.name);
      if (!key) continue;
      recordMetric(key, obs.value, obs.availability, obs.observedAt ?? obs.timestamp);
    }
  }

  if (
    Object.keys(out).length === 0 &&
    raw.summary &&
    typeof raw.summary === "object" &&
    !Array.isArray(raw.summary)
  ) {
    for (const [key, entry] of Object.entries(raw.summary as Record<string, unknown>)) {
      recordMetric(key, entry);
    }
  }

  return out;
}

export function mapInsightsToReconciledSummary(
  postId: string,
  raw: SocialInsightsDto | null | undefined,
  post?: SocialPostDto,
): ReconciledInsightSummary {
  const rec = asRecord(raw);
  const postMeta = asRecord(post?.metadata);
  const jobs = post?.publishJobs ?? [];

  const hasUnknownOutcome =
    postMeta._kasitek_outcome === "UNKNOWN" ||
    rec._kasitek_outcome === "UNKNOWN" ||
    rec.outcome === "UNKNOWN" ||
    jobs.some((job) => {
      const jobMeta = asRecord(job.metadata);
      return (
        jobMeta._kasitek_outcome === "UNKNOWN" ||
        (job.status.trim().toUpperCase() === "PUBLISHED" &&
          !(job.externalPostId && job.externalPostId.trim()))
      );
    });

  const hasPublishedExternalId =
    jobs.some(
      (job) =>
        job.status.trim().toUpperCase() === "PUBLISHED" &&
        Boolean(job.externalPostId && job.externalPostId.trim()),
    ) || Boolean(asString(rec.externalPostId));

  const isPostPublished =
    hasPublishedExternalId || (post?.status ?? "").trim().toUpperCase() === "PUBLISHED";

  const metrics = parseInsightMetrics(rec);
  const hasNumericObservation = Object.values(metrics).some(
    (entry) => typeof entry.value === "number" && Number.isFinite(entry.value),
  );
  const stale = rec.stale === true;
  const note = asString(rec.note) ?? asString(rec.reason);
  const explicitlyUnavailable =
    asString(rec.status)?.toLowerCase() === "unavailable" ||
    asString(rec.availability)?.toLowerCase() === "unavailable";

  if (hasUnknownOutcome) {
    return {
      postId,
      status: "unknown",
      metrics,
      stale,
      note: note ?? "Publish outcome is unknown; metrics cannot be confirmed.",
    };
  }

  if (hasNumericObservation && hasPublishedExternalId) {
    return {
      postId,
      status: "confirmed",
      metrics,
      stale,
      ...(note ? { note } : {}),
    };
  }

  if (explicitlyUnavailable) {
    return {
      postId,
      status: "unavailable",
      metrics,
      stale,
      ...(note ? { note } : {}),
    };
  }

  if (isPostPublished || rec.status === "accepted") {
    return {
      postId,
      status: "accepted",
      metrics,
      stale,
      ...(note ? { note } : {}),
    };
  }

  if (!raw || Object.keys(rec).length === 0 || !hasNumericObservation) {
    return {
      postId,
      status: "unavailable",
      metrics,
      stale,
      ...(note ? { note } : {}),
    };
  }

  return {
    postId,
    status: "accepted",
    metrics,
    stale,
    ...(note ? { note } : {}),
  };
}

function mapPostMediaToSharedAsset(
  media: SocialPostMediaDto,
  postId?: string,
): { asset: SharedMediaAsset; meta: ContentMediaMeta } {
  const id = media.assetId ?? media.id;
  const isVideo =
    (media.kind ?? "").toLowerCase().includes("video") ||
    (media.mimeType ?? "").toLowerCase().startsWith("video/");
  const url = marketingApi.social.mediaPreviewUrl(id);
  const dimensions =
    media.width && media.height ? `${media.width}×${media.height}` : "";
  return {
    asset: {
      id,
      name: media.fileName ?? id,
      kind: isVideo ? "Video" : "Image",
      dimensions,
      tone: "stone",
      usedIn: postId ? [postId] : media.postId ? [media.postId] : [],
      updatedAt: "",
    },
    meta: {
      url,
      alt: media.altText ?? media.fileName ?? undefined,
      tag: isVideo ? "video" : "photo",
      duration:
        typeof media.durationMs === "number" && media.durationMs > 0
          ? formatDurationMs(media.durationMs)
          : undefined,
    },
  };
}

function mapWhatsappTemplateDto(raw: WhatsappTemplateDto, index: number): GrowthTemplate {
  const rec = asRecord(raw);
  const rawCategory = (asString(rec.category) ?? "MARKETING").toUpperCase();
  const rawStatus = (asString(rec.status) ?? "PENDING").toUpperCase();
  const status: GrowthTemplate["status"] =
    rawStatus === "APPROVED"
      ? "APPROVED"
      : rawStatus === "REJECTED"
        ? "REJECTED"
        : "PENDING";
  return {
    id: asString(rec.id) ?? asString(rec.name) ?? `tpl_${index}`,
    name: asString(rec.name) ?? "",
    category: rawCategory === "UTILITY" ? "UTILITY" : "MARKETING",
    language: asString(rec.language) ?? "",
    status,
    body: asString(rec.body) ?? "",
    updatedAt: asString(rec.updatedAt) ?? "",
    usageCount: typeof rec.usageCount === "number" && Number.isFinite(rec.usageCount)
      ? rec.usageCount
      : 0,
  };
}

function extractWorkspaceInsightEntries(
  raw: SocialInsightsDto | null | undefined,
): Record<string, SocialInsightsDto> {
  const rec = asRecord(raw);
  const out: Record<string, SocialInsightsDto> = {};

  if (rec.byPostId && typeof rec.byPostId === "object" && !Array.isArray(rec.byPostId)) {
    for (const [postId, entry] of Object.entries(rec.byPostId as Record<string, unknown>)) {
      if (entry && typeof entry === "object") out[postId] = entry as SocialInsightsDto;
    }
    return out;
  }

  for (const key of ["posts", "items", "insights"] as const) {
    const candidate = rec[key];
    if (Array.isArray(candidate)) {
      for (const entry of candidate) {
        const item = asRecord(entry);
        const postId = asString(item.postId) ?? asString(item.id);
        if (postId) out[postId] = item;
      }
      return out;
    }
    if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) {
      for (const [postId, entry] of Object.entries(candidate as Record<string, unknown>)) {
        if (entry && typeof entry === "object") out[postId] = entry as SocialInsightsDto;
      }
      return out;
    }
  }

  return out;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

const CAMPAIGN_MODES: CampaignMode[] = ["ongoing", "multi_phase", "quick_send"];
const CAMPAIGN_STATUSES: CampaignStatus[] = [
  "ongoing",
  "scheduled",
  "planning",
  "paused",
  "completed",
];
const CAMPAIGN_CHANNELS: ChannelFormat[] = [
  "social",
  "ad",
  "email",
  "whatsapp",
  "blog",
  "landing_page",
];
const CAMPAIGN_SETUP_STEPS: CampaignSetupStep[] = ["type", "goal", "channels", "details", "review"];
const CAMPAIGN_CADENCES: CampaignReviewCadence[] = ["weekly", "fortnightly", "monthly"];

function mapCampaignMode(value: unknown): CampaignMode {
  return CAMPAIGN_MODES.includes(value as CampaignMode) ? (value as CampaignMode) : "quick_send";
}

function mapCampaignStatus(value: unknown): CampaignStatus {
  return CAMPAIGN_STATUSES.includes(value as CampaignStatus)
    ? (value as CampaignStatus)
    : "planning";
}

function mapCampaignBrief(raw: unknown, timezone = "UTC"): CampaignBrief {
  const rec = asRecord(raw);
  const base = blankBrief(asString(rec.timezone) ?? timezone);
  const segments = Array.isArray(rec.segments)
    ? rec.segments
        .map((entry) => asRecord(entry))
        .filter((entry) => typeof entry.name === "string")
        .map((entry) => ({
          name: String(entry.name),
          count: typeof entry.count === "number" && Number.isFinite(entry.count) ? entry.count : 0,
          channel: typeof entry.channel === "string" ? entry.channel : "",
        }))
    : base.segments;
  const budgetSplit = Array.isArray(rec.budgetSplit)
    ? rec.budgetSplit
        .map((entry) => asRecord(entry))
        .filter((entry) => typeof entry.channel === "string")
        .map((entry) => ({
          channel: String(entry.channel),
          amount: typeof entry.amount === "string" ? entry.amount : String(entry.amount ?? ""),
          share: typeof entry.share === "number" && Number.isFinite(entry.share) ? entry.share : 0,
        }))
    : base.budgetSplit;
  const targetRevenue = typeof rec.targetRevenue === "string" ? rec.targetRevenue : base.targetRevenue;
  return {
    ...base,
    goal: typeof rec.goal === "string" ? rec.goal : base.goal,
    intendedAudience:
      typeof rec.intendedAudience === "string" ? rec.intendedAudience : base.intendedAudience,
    measurement:
      typeof rec.measurement === "string" ? rec.measurement : targetRevenue || base.measurement,
    targetRevenue,
    windowLabel: typeof rec.windowLabel === "string" ? rec.windowLabel : base.windowLabel,
    timezone: asString(rec.timezone) ?? base.timezone,
    offerSummary: typeof rec.offerSummary === "string" ? rec.offerSummary : base.offerSummary,
    promoCode: typeof rec.promoCode === "string" ? rec.promoCode : base.promoCode,
    exclusions: typeof rec.exclusions === "string" ? rec.exclusions : base.exclusions,
    landingUrl: typeof rec.landingUrl === "string" ? rec.landingUrl : base.landingUrl,
    utmCampaign: typeof rec.utmCampaign === "string" ? rec.utmCampaign : base.utmCampaign,
    segments,
    budgetTotal: typeof rec.budgetTotal === "string" ? rec.budgetTotal : base.budgetTotal,
    budgetSplit,
  };
}

function mapCampaignPhases(raw: unknown, mode: CampaignMode): CampaignPhase[] {
  if (!Array.isArray(raw) || raw.length === 0) return buildPhases(mode);
  const out: CampaignPhase[] = [];
  for (const [index, entry] of raw.entries()) {
    const rec = asRecord(entry);
    const key = (asString(rec.key) ?? `phase_${index}`) as CampaignPhaseKey;
    out.push({
      id: asString(rec.id) ?? `phase_${index}_${key}`,
      key,
      title: asString(rec.title) ?? key,
      window: asString(rec.window) ?? "Undated",
      leadTimeNote: asString(rec.leadTimeNote) ?? "",
      objective: asString(rec.objective) ?? "",
      ...(asString(rec.start) ? { start: asString(rec.start) } : {}),
      ...(asString(rec.end) ? { end: asString(rec.end) } : {}),
    });
  }
  return out;
}

export function mapCampaignDtoToDomain(
  dto: MarketingCampaignDto,
  timezone = "UTC",
): MarketingCampaign {
  const mode = mapCampaignMode(dto.mode);
  const status = mapCampaignStatus(dto.status);
  const duration =
    dto.duration === "open" || dto.duration === "fixed"
      ? dto.duration
      : mode === "ongoing"
        ? "open"
        : "fixed";
  const channels = Array.isArray(dto.channels)
    ? dto.channels.filter((entry): entry is ChannelFormat =>
        CAMPAIGN_CHANNELS.includes(entry as ChannelFormat),
      )
    : [];
  const setupStep = CAMPAIGN_SETUP_STEPS.includes(dto.setupStep as CampaignSetupStep)
    ? (dto.setupStep as CampaignSetupStep)
    : undefined;
  const reviewCadence = CAMPAIGN_CADENCES.includes(dto.reviewCadence as CampaignReviewCadence)
    ? (dto.reviewCadence as CampaignReviewCadence)
    : undefined;
  const nextReviewAt = parseTimestamp(dto.nextReviewAt, NaN);
  const closedAt = parseTimestamp(dto.closedAt, NaN);
  return {
    id: dto.id,
    name: dto.name ?? "",
    subtitle: dto.subtitle ?? "",
    mode,
    status,
    duration,
    setupComplete: dto.setupComplete === true,
    ...(setupStep ? { setupStep } : {}),
    nextActionLabel: dto.nextActionLabel ?? "Plan campaign",
    startMonth: dto.startMonth ?? "",
    dateRange: dto.dateRange ?? "Undated",
    ...(Number.isFinite(nextReviewAt) ? { nextReviewAt } : {}),
    ...(reviewCadence ? { reviewCadence } : {}),
    ...(dto.carryOverPolicy === "carry_over" ? { carryOverPolicy: "carry_over" as const } : { carryOverPolicy: "reset" as const }),
    ...(Number.isFinite(closedAt) ? { closedAt } : {}),
    ...(dto.closureNote ? { closureNote: dto.closureNote } : {}),
    channels,
    brief: mapCampaignBrief(dto.brief, timezone),
    ...(dto.plan && typeof dto.plan === "object" && !Array.isArray(dto.plan)
      ? { plan: dto.plan as unknown as NonNullable<MarketingCampaign["plan"]> }
      : {}),
    phases: mapCampaignPhases(dto.phases, mode),
    suppressRecentBuyers: false,
    emergencyPaused: Boolean(dto.emergencyPaused),
    reviewDecisions: Array.isArray((dto.settings as Record<string, unknown> | null)?.reviewDecisions)
      ? ((dto.settings as Record<string, unknown>).reviewDecisions as MarketingCampaign["reviewDecisions"])
      : [],
  };
}

export function mapCampaignToApiInput(campaign: MarketingCampaign): Record<string, unknown> {
  const input: Record<string, unknown> = {
    id: campaign.id,
    name: campaign.name,
    subtitle: campaign.subtitle ?? "",
    mode: campaign.mode,
    status: campaign.status,
    duration: campaign.duration ?? (campaign.mode === "ongoing" ? "open" : "fixed"),
    setupComplete: campaign.setupComplete === true,
    setupStep: campaign.setupStep ?? null,
    nextActionLabel: campaign.nextActionLabel ?? "Plan campaign",
    startMonth: campaign.startMonth ?? "",
    dateRange: campaign.dateRange ?? "Undated",
    nextReviewAt:
      typeof campaign.nextReviewAt === "number" && Number.isFinite(campaign.nextReviewAt)
        ? new Date(campaign.nextReviewAt).toISOString()
        : null,
    reviewCadence: campaign.reviewCadence ?? null,
    carryOverPolicy: campaign.carryOverPolicy ?? "reset",
    emergencyPaused: Boolean(campaign.emergencyPaused),
    channels: campaign.channels ?? [],
    brief: campaign.brief ?? {},
    plan: campaign.plan ?? null,
    phases: campaign.phases ?? [],
  };
  return input;
}

const CAMPAIGN_PATCH_KEYS = [
  "name",
  "subtitle",
  "mode",
  "status",
  "duration",
  "setupComplete",
  "setupStep",
  "nextActionLabel",
  "startMonth",
  "dateRange",
  "reviewCadence",
  "carryOverPolicy",
  "emergencyPaused",
  "channels",
  "brief",
  "plan",
  "phases",
  "settings",
  "clientId",
] as const;

export function mapCampaignPatchToApi(
  fields: Partial<MarketingCampaign> & Record<string, unknown>,
): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const key of CAMPAIGN_PATCH_KEYS) {
    if (fields[key] !== undefined) patch[key] = fields[key];
  }
  if (fields.nextReviewAt !== undefined) {
    patch.nextReviewAt =
      typeof fields.nextReviewAt === "number" && Number.isFinite(fields.nextReviewAt)
        ? new Date(fields.nextReviewAt).toISOString()
        : fields.nextReviewAt === null
          ? null
          : undefined;
  }
  if (fields.closedAt !== undefined) {
    patch.closedAt =
      typeof fields.closedAt === "number" && Number.isFinite(fields.closedAt)
        ? new Date(fields.closedAt).toISOString()
        : fields.closedAt === null
          ? null
          : undefined;
  }
  if (fields.brief !== undefined && fields.brief && typeof fields.brief === "object") {
    patch.brief = fields.brief;
  }
  return patch;
}

export function mapMarketingInsightsToSummaries(
  insights: MarketingInsightsDto | null | undefined,
): Record<string, ReconciledInsightSummary> {
  const out: Record<string, ReconciledInsightSummary> = {};
  if (!insights?.byPostId) return out;
  for (const [postId, entry] of Object.entries(insights.byPostId)) {
    const available = entry.availability === "available";
    const metricKeys: Array<[string, number | null | undefined]> = [
      ["accepted", entry.accepted],
      ["confirmedDelivery", entry.confirmedDelivery],
      ["published", entry.published],
      ["failed", entry.failed],
      ["held", entry.held],
      ["unknown", entry.unknown],
      ["queued", entry.queued],
      ["grossRevenueMinor", entry.grossRevenueMinor],
      ["refundsMinor", entry.refundsMinor],
      ["netRevenueMinor", entry.netRevenueMinor],
      ["inferredRevenueMinor", entry.inferredRevenueMinor],
      ["confirmedOrders", entry.confirmedOrders],
    ];
    const metrics: ReconciledInsightSummary["metrics"] = {};
    for (const [key, value] of metricKeys) {
      metrics[key] = {
        value: available && typeof value === "number" && Number.isFinite(value) ? value : null,
        availability: available && typeof value === "number" ? "available" : "unavailable",
        observedAt: entry.lastObservedAt ?? null,
      };
    }
    const hasUnknown = available && (entry.unknown ?? 0) > 0;
    const status: ReconciledInsightSummary["status"] = !available
      ? "unavailable"
      : hasUnknown
        ? "unknown"
        : (entry.confirmedDelivery ?? 0) > 0 || (entry.published ?? 0) > 0
          ? "confirmed"
          : "accepted";
    out[postId] = {
      postId,
      status,
      metrics,
      stale: Boolean(entry.stale || insights.stale),
      ...(entry.note ? { note: entry.note } : {}),
    };
  }
  return out;
}

function mapMarketingJobStatus(rawStatus?: string | null, errorCode?: string | null, externalId?: string | null): Attempt["status"] {
  const status = (rawStatus ?? "").trim().toUpperCase();
  if (errorCode === "UNCERTAIN_ACK" || status === "UNKNOWN") return "unknown";
  if (status === "PENDING" || status === "QUEUED") return "queued";
  if (status === "PROCESSING") return "processing";
  if (status === "PUBLISHED" || status === "ACCEPTED") {
    return externalId && externalId.trim() ? "published" : "unknown";
  }
  if (status === "FAILED") return "failed";
  if (status === "HELD") return "held";
  if (status === "CANCELED" || status === "CANCELLED") return "cancelled";
  return "unknown";
}

export function mapMarketingContactToRecipient(dto: MarketingContactDto): DemoRecipient {
  const consent = String(dto.consentStatus ?? "").trim().toUpperCase() === "OPTED_IN";
  return {
    id: dto.id,
    name: dto.fullName ?? dto.email ?? dto.phone ?? "Contact",
    phone: dto.phone ?? "",
    email: dto.email ?? "",
    consent,
    tags: Array.isArray(dto.lists) ? dto.lists.map(String) : [],
    city: "",
    stage: "",
    booked: false,
    purchased: false,
    ...(dto.excluded ? { excluded: true } : {}),
  };
}

export function mapMarketingOutcomeToDomain(dto: MarketingOutcomeDto): Outcome {
  const rawType = String(dto.type ?? "").trim().toLowerCase();
  const status = String(dto.status ?? "").trim().toUpperCase();
  const meta = asRecord(dto.metadata);
  const inferred = status === "INFERRED" || meta.inferred === true;
  const isRefund = rawType === "refund" || status === "REFUNDED" || meta.refunded === true;
  const kind: Outcome["kind"] =
    rawType === "booking" || rawType === "purchase" || rawType === "lead" || rawType === "reply" || rawType === "click"
      ? rawType
      : rawType === "order" || rawType === "sale" || rawType === "refund"
        ? "purchase"
        : "click";
  const occurred = dto.occurredAt ? Date.parse(dto.occurredAt) : NaN;
  const at = Number.isFinite(occurred) ? occurred : Date.now();
  return {
    id: dto.id,
    kind,
    contactId: asString(meta.contactId) ?? "",
    deliverableId: dto.postId ?? "",
    at,
    amountMinor: Number(dto.amountMinor ?? 0),
    ...(inferred ? {} : { reference: dto.dedupeKey }),
    note: asString(meta.note),
    productId: asString(meta.productId),
    promoCode: asString(meta.promoCode),
    ...(isRefund ? { refundedAt: at } : {}),
  };
}

export function mapMarketingJobsToAttempts(
  jobs: MarketingDeliveryJobDto[],
  deliverables: MarketingDeliverable[],
): Attempt[] {
  const deliverableById = new Map(deliverables.map((item) => [item.id, item]));
  return jobs.map((job) => {
    const deliverable = deliverableById.get(job.postId);
    const status = mapMarketingJobStatus(job.status, job.errorCode, job.externalPostId);
    const at = parseTimestamp(job.updatedAt ?? job.createdAt, 0);
    const due = parseTimestamp(job.scheduledFor ?? job.createdAt, at);
    const destination = job.targetAccountId ?? job.platform;
    const reason =
      job.errorMessage ??
      (status === "unknown"
        ? "Outcome unknown · reconcile before retrying"
        : job.errorCode ?? job.status ?? status);
    return {
      id: job.id,
      deliverableId: job.postId,
      campaignId: job.campaignId ?? deliverable?.campaignId ?? null,
      occurrence: "once",
      occurrenceId: job.occurrenceId,
      destinationId: job.targetAccountId ? "acct:" + job.targetAccountId : undefined,
      provider: job.platform.trim().toLowerCase(),
      providerRef: job.externalPostId ?? undefined,
      destination,
      at,
      due,
      status,
      costMinor: 0,
      version: deliverable?.version ?? 1,
      fingerprint: "",
      message: deliverable?.body ?? "",
      history: [
        {
          at,
          actor: "System",
          status,
          reason,
        },
      ],
    };
  });
}

export function emptyLiveLabState(
  scopeKey: string,
  workspaceTimeZone: string,
  actor: Actor,
): LabState {
  const now = Date.now();
  return {
    contacts: [],
    templates: [],
    schema: 1,
    revision: 0,
    now,
    offset: 0,
    actor,
    campaigns: [],
    deliverables: [],
    gates: [],
    whatsappCampaigns: [],
    schedules: [],
    media: [],
    library: {
      policy: scopeKey.includes("agency:") ? "internal_client" : "internal",
      brand: {},
      files: {},
      archived: [],
      notes: [],
      templates: [],
    },
    delivery: {
      contacts: [],
      audiences: {},
      config: {},
      attempts: [],
      tests: [],
      failures: {},
      destinationFailures: {},
      soldOut: false,
      brokenCode: false,
    },
    series: [],
    commitments: [],
    connections: [],
    socialAccounts: [],
    mediaMeta: {},
    itemMeta: {},
    workspaceMeta: {
      reviewerName: "",
      reviewerEmail: "",
      timezone: workspaceTimeZone,
    },
    actorOverride: false,
    insightsDisconnected: true,
    insightsRefreshedAt: 0,
    clientReports: [],
    offline: [],
    outcomes: [],
    capacity: 0,
    segments: [],
    rules: [],
    ruleRuns: [],
    followUps: [],
    inboxAssignments: [],
    products: [],
    promoCodes: [],
    orders: [],
    activity: [],
    proposals: [],
  };
}

export function createGrowthLiveMarketingAdapter(): MarketingBackendAdapter {
  let cachedAccounts: SocialAccount[] = [];

  return {
    product: "growth",

    async loadWorkspaceSnapshot(): Promise<LiveWorkspaceSnapshot> {
      const [
        channelsResult,
        connectionsResult,
        postsResult,
        templatesResult,
        campaignsResult,
        workspaceInsightsResult,
        marketingCampaignsResult,
        marketingJobsResult,
        marketingInsightsResult,
        occurrencesResult,
        contactsResult,
        outcomesResult,
      ] = await Promise.allSettled([
        marketingApi.social.listChannels(),
        connectionsApi.list(),
        marketingApi.social.listPosts(),
        marketingApi.whatsapp.listTemplates(),
        marketingApi.whatsapp.listCampaigns(),
        marketingApi.social.getWorkspaceInsights(),
        marketingApi.marketing.listCampaigns(),
        marketingApi.marketing.listJobs(),
        marketingApi.marketing.getInsights(),
        marketingApi.marketing.listOccurrences(),
        marketingApi.marketing.listContacts(),
        marketingApi.marketing.listOutcomes(),
      ]);

      // Core social reads fail closed so live mode never hides auth/server failures.
      if (channelsResult.status === "rejected") throw channelsResult.reason;
      if (postsResult.status === "rejected") throw postsResult.reason;

      const partialErrors: string[] = [];

      const rawChannels = Array.isArray(channelsResult.value.channels)
        ? channelsResult.value.channels
        : [];
      const rawPosts = Array.isArray(postsResult.value.posts) ? postsResult.value.posts : [];

      let rawConnections: ConnectionDto[] = [];
      if (connectionsResult.status === "fulfilled") {
        rawConnections = Array.isArray(connectionsResult.value.connections)
          ? connectionsResult.value.connections
          : [];
      } else {
        partialErrors.push(
          `Connections: ${errorMessage(connectionsResult.reason, "Failed to load connections.")}`,
        );
      }

      let templates: GrowthTemplate[] = [];
      if (templatesResult.status === "fulfilled") {
        const list = Array.isArray(templatesResult.value.templates)
          ? templatesResult.value.templates
          : [];
        templates = list.map(mapWhatsappTemplateDto);
      } else {
        partialErrors.push(
          `WhatsApp templates: ${errorMessage(templatesResult.reason, "Failed to load templates.")}`,
        );
      }

      let whatsappCampaigns: WhatsappCampaignDto[] = [];
      if (campaignsResult.status === "fulfilled") {
        whatsappCampaigns = Array.isArray(campaignsResult.value.campaigns)
          ? campaignsResult.value.campaigns
          : [];
      } else {
        partialErrors.push(
          `WhatsApp campaigns: ${errorMessage(campaignsResult.reason, "Failed to load campaigns.")}`,
        );
      }

      let insightEntries: Record<string, SocialInsightsDto> = {};
      if (workspaceInsightsResult.status === "fulfilled") {
        insightEntries = extractWorkspaceInsightEntries(workspaceInsightsResult.value);
      } else {
        partialErrors.push(
          `Insights: ${errorMessage(workspaceInsightsResult.reason, "Failed to load insights.")}`,
        );
      }

      let campaigns: MarketingCampaign[] = [];
      const campaignRevisions: Record<string, number> = {};
      if (marketingCampaignsResult.status === "fulfilled") {
        const list = Array.isArray(marketingCampaignsResult.value.campaigns)
          ? marketingCampaignsResult.value.campaigns
          : [];
        campaigns = list.map((dto) => mapCampaignDtoToDomain(dto));
        for (const dto of list) campaignRevisions[dto.id] = dto.revision;
      } else {
        partialErrors.push(
          `Campaigns: ${errorMessage(marketingCampaignsResult.reason, "Failed to load campaigns.")}`,
        );
      }

      let marketingJobs: MarketingDeliveryJobDto[] = [];
      if (marketingJobsResult.status === "fulfilled") {
        marketingJobs = Array.isArray(marketingJobsResult.value.jobs)
          ? marketingJobsResult.value.jobs
          : [];
      } else {
        partialErrors.push(
          `Marketing jobs: ${errorMessage(marketingJobsResult.reason, "Failed to load delivery jobs.")}`,
        );
      }

      let marketingInsights: MarketingInsightsDto | null = null;
      if (marketingInsightsResult.status === "fulfilled") {
        marketingInsights = marketingInsightsResult.value;
      } else {
        partialErrors.push(
          `Marketing insights: ${errorMessage(marketingInsightsResult.reason, "Failed to load marketing insights.")}`,
        );
      }

      let occurrences: MarketingOccurrenceDto[] = [];
      if (occurrencesResult.status === "fulfilled") {
        occurrences = Array.isArray(occurrencesResult.value.occurrences)
          ? occurrencesResult.value.occurrences
          : [];
      } else {
        partialErrors.push(
          `Occurrences: ${errorMessage(occurrencesResult.reason, "Failed to load occurrences.")}`,
        );
      }

      let contacts: MarketingContactDto[] = [];
      if (contactsResult.status === "fulfilled") {
        contacts = Array.isArray(contactsResult.value.contacts)
          ? contactsResult.value.contacts
          : [];
      } else {
        partialErrors.push(
          `Contacts: ${errorMessage(contactsResult.reason, "Failed to load contacts.")}`,
        );
      }

      let outcomes: MarketingOutcomeDto[] = [];
      if (outcomesResult.status === "fulfilled") {
        outcomes = Array.isArray(outcomesResult.value.outcomes)
          ? outcomesResult.value.outcomes
          : [];
      } else {
        partialErrors.push(
          `Outcomes: ${errorMessage(outcomesResult.reason, "Failed to load outcomes.")}`,
        );
      }

      const accounts = mapConnectionsToSocialAccounts(rawChannels, rawConnections);
      cachedAccounts = accounts;
      const connections = mapConnectionDtosToWorkspaceConnections(rawConnections);
      const deliverables = rawPosts.map((post) => mapSocialPostToDeliverable(post, accounts));
      const marketingAttempts = mapMarketingJobsToAttempts(marketingJobs, deliverables);
      const marketingAttemptIds = new Set(marketingAttempts.map((attempt) => attempt.id));
      const attempts = [
        ...rawPosts.flatMap((post) => mapPublishJobsToAttempts(post.publishJobs ?? [], post)),
        ...marketingAttempts,
      ].filter(
        (attempt, index, list) =>
          !marketingAttemptIds.has(attempt.id) ||
          list.findIndex((entry) => entry.id === attempt.id) === index,
      );

      const mediaMap = new Map<string, SharedMediaAsset>();
      const mediaMeta: Record<string, ContentMediaMeta> = {};
      const revisions: Record<string, string> = {};
      const insights: Record<string, ReconciledInsightSummary> = {};
      const marketingInsightSummaries = mapMarketingInsightsToSummaries(marketingInsights);

      for (const post of rawPosts) {
        if (typeof post.updatedAt === "string" && post.updatedAt.trim()) {
          revisions[post.id] = post.updatedAt;
        }
        for (const item of post.media ?? []) {
          const mapped = mapPostMediaToSharedAsset(item, post.id);
          const existing = mediaMap.get(mapped.asset.id);
          if (existing) {
            if (!existing.usedIn.includes(post.id)) existing.usedIn.push(post.id);
          } else {
            mediaMap.set(mapped.asset.id, mapped.asset);
            mediaMeta[mapped.asset.id] = mapped.meta;
          }
        }
        insights[post.id] =
          marketingInsightSummaries[post.id] ??
          mapInsightsToReconciledSummary(post.id, insightEntries[post.id], post);
      }
      for (const [postId, summary] of Object.entries(marketingInsightSummaries)) {
        if (!insights[postId]) insights[postId] = summary;
      }

      return {
        accounts,
        connections,
        deliverables,
        attempts,
        templates,
        campaigns,
        campaignRevisions,
        whatsappCampaigns,
        media: [...mediaMap.values()],
        mediaMeta,
        revisions,
        insights,
        marketingInsights,
        occurrences,
        contacts,
        outcomes,
        partialErrors,
      };
    },

    async savePostDraft(item, opts) {
      const payload = mapDeliverableToSocialPostPayload(item);
      const ifMatch = opts?.ifMatch ?? opts?.expectedRevision;
      const response = ifMatch
        ? await marketingApi.social.updatePost(item.id, payload, { ifMatch })
        : await marketingApi.social.createPost(payload, {
            idempotencyKey: opts?.idempotencyKey,
          });
      const post = response.post;
      return {
        deliverable: mapSocialPostToDeliverable(post, cachedAccounts),
        revision: post.updatedAt ?? "",
        post,
      };
    },

    async uploadMedia(file: File) {
      const formData = new FormData();
      formData.append("file", file);
      const response = await marketingApi.social.uploadMedia(formData);
      const uploaded = (response.asset ??
        response.media ??
        response) as Partial<SocialPostMediaDto> & { id?: string; assetId?: string };
      const mediaId = asString(uploaded.assetId) ?? asString(uploaded.id) ?? asString(response.id);
      if (!mediaId) {
        throw new ApiClientError({
          status: 502,
          code: "invalid_media_response",
          message: "Media upload did not return an asset identifier.",
          retryable: false,
        });
      }
      const mapped = mapPostMediaToSharedAsset({
        id: mediaId,
        assetId: mediaId,
        kind: uploaded.kind ?? (file.type.startsWith("video/") ? "VIDEO" : "IMAGE"),
        mimeType: uploaded.mimeType ?? file.type,
        fileName: uploaded.fileName ?? file.name,
        byteSize: uploaded.byteSize ?? file.size,
        width: uploaded.width ?? null,
        height: uploaded.height ?? null,
        durationMs: uploaded.durationMs ?? null,
        altText: uploaded.altText ?? null,
      });
      return {
        asset: mapped.asset,
        meta: mapped.meta,
        url: mapped.meta.url ?? marketingApi.social.mediaPreviewUrl(mediaId),
      };
    },

    mediaPreviewUrl(assetId: string) {
      return marketingApi.social.mediaPreviewUrl(assetId);
    },

    async preflightPublish(postId: string) {
      return marketingApi.social.preflightPublishBatch(postId);
    },

    async submitPublishBatch(postId: string, idempotencyKey: string) {
      const res = await marketingApi.social.submitPublishBatch(postId, { idempotencyKey });
      return {
        batch: res.batch ?? { id: "", postId },
        post: res.post,
      };
    },

    async retryPublishBatch(batchId: string, idempotencyKey: string) {
      const res = await marketingApi.social.retryPublishBatch(batchId, { idempotencyKey });
      return {
        batch: res.batch ?? { id: batchId },
        post: res.post,
      };
    },

    async publishJobAction(jobId: string, action: SocialPublishJobAction) {
      return marketingApi.social.actOnPublishJob(jobId, action);
    },

    async loadPostInsights(postId: string) {
      const raw = await marketingApi.social.getPostInsights(postId);
      return mapInsightsToReconciledSummary(postId, raw);
    },

    async loadWorkspaceInsights() {
      const raw = await marketingApi.social.getWorkspaceInsights();
      const entries = extractWorkspaceInsightEntries(raw);
      const out: Record<string, ReconciledInsightSummary> = {};
      for (const [postId, entry] of Object.entries(entries)) {
        out[postId] = mapInsightsToReconciledSummary(postId, entry);
      }
      return out;
    },

    async preflightWhatsAppCampaign(input: Record<string, unknown>) {
      const res = await marketingApi.whatsapp.preflightCampaign(input);
      if (!res || typeof res !== "object" || Object.keys(res).length === 0) {
        throw new ApiClientError({
          status: 502,
          code: "empty_preflight",
          message: "WhatsApp campaign preflight returned no result.",
          retryable: true,
        });
      }
      return res;
    },

    async createWhatsAppCampaign(input: Record<string, unknown>) {
      return marketingApi.whatsapp.createCampaign(input);
    },

    async launchWhatsAppCampaign(id: string) {
      return marketingApi.whatsapp.launchCampaign(id);
    },

    async updateWhatsAppCampaign(id: string, patch: Record<string, unknown>) {
      return marketingApi.whatsapp.updateCampaign(id, patch);
    },

    async queryAnalytics(input: AnalyticsQueryInput) {
      return marketingApi.analytics.query(input);
    },

    async listCampaigns(filters = {}) {
      const res = await marketingApi.marketing.listCampaigns(filters);
      return (res.campaigns ?? []).map((dto) => mapCampaignDtoToDomain(dto));
    },

    async getCampaign(id) {
      const res = await marketingApi.marketing.getCampaign(id);
      return {
        campaign: mapCampaignDtoToDomain(res.campaign),
        revision: res.campaign.revision,
        raw: res.campaign,
        links: res.links ?? [],
        transitions: res.transitions ?? [],
      };
    },

    async createCampaign(input, opts) {
      const res = await marketingApi.marketing.createCampaign(input, opts);
      return {
        campaign: mapCampaignDtoToDomain(res.campaign),
        revision: res.campaign.revision,
        raw: res.campaign,
      };
    },

    async updateCampaign(id, patch, opts) {
      const res = await marketingApi.marketing.updateCampaign(id, patch, opts);
      return {
        campaign: mapCampaignDtoToDomain(res.campaign),
        revision: res.campaign.revision,
        raw: res.campaign,
      };
    },

    async deleteCampaign(id, opts) {
      const res = await marketingApi.marketing.deleteCampaign(id, opts);
      return { ok: Boolean(res.success) };
    },

    async campaignLifecycle(id, input, opts) {
      const res = await marketingApi.marketing.campaignLifecycle(id, input, opts);
      return {
        campaign: mapCampaignDtoToDomain(res.campaign),
        revision: res.campaign.revision,
        transition: res.transition,
        impact: res.impact,
      };
    },

    async linkContent(campaignId, input, opts) {
      const res = await marketingApi.marketing.linkContent(campaignId, input, opts);
      return {
        campaign: mapCampaignDtoToDomain(res.campaign),
        revision: res.campaign.revision,
        link: res.link,
      };
    },

    async unlinkContent(campaignId, postId, opts) {
      const res = await marketingApi.marketing.unlinkContent(campaignId, postId, opts);
      return {
        campaign: mapCampaignDtoToDomain(res.campaign),
        revision: res.campaign.revision,
      };
    },

    async copyContentToCampaign(campaignId, input) {
      const res = await marketingApi.marketing.copyContentToCampaign(campaignId, input);
      return {
        campaign: mapCampaignDtoToDomain(res.campaign),
        revision: res.campaign.revision,
        postId: res.postId,
        sourcePostId: res.sourcePostId,
      };
    },

    async listReviews(filters = {}) {
      const res = await marketingApi.marketing.listReviews(filters);
      return res.reviews ?? [];
    },

    async submitReview(postId, input = {}) {
      const res = await marketingApi.marketing.submitReview(postId, input);
      return res.review;
    },

    async decideReview(reviewId, input) {
      const res = await marketingApi.marketing.decideReview(reviewId, input);
      return res.review;
    },

    async listContacts(filters = {}) {
      const res = await marketingApi.marketing.listContacts(filters);
      return res.contacts ?? [];
    },

    async createContact(input) {
      const res = await marketingApi.marketing.createContact(input);
      return res.contact;
    },

    async updateContact(id, patch, opts) {
      const res = await marketingApi.marketing.updateContact(id, patch, opts);
      return res.contact;
    },

    async createAudienceSnapshot(input) {
      return marketingApi.marketing.createAudienceSnapshot(input);
    },

    async getAudienceSnapshot(id) {
      return marketingApi.marketing.getAudienceSnapshot(id);
    },

    async recheckAudienceSnapshot(id, input = {}) {
      return marketingApi.marketing.recheckAudienceSnapshot(id, input);
    },

    async preflightPost(postId, input = {}) {
      return marketingApi.marketing.preflightPost(postId, input);
    },

    async schedulePost(postId, input, opts) {
      return marketingApi.marketing.schedulePost(postId, input, opts);
    },

    async listOccurrences(filters = {}) {
      const res = await marketingApi.marketing.listOccurrences(filters);
      return res.occurrences ?? [];
    },

    async occurrenceAction(id, action) {
      const res = await marketingApi.marketing.occurrenceAction(id, action);
      return { occurrence: res.occurrence };
    },

    async dispatchOccurrence(id) {
      return marketingApi.marketing.dispatchOccurrence(id);
    },

    async listJobs(filters = {}) {
      const res = await marketingApi.marketing.listJobs(filters);
      return res.jobs ?? [];
    },

    async retryJob(id) {
      return marketingApi.marketing.retryJob(id);
    },

    async reconcileJob(id, input) {
      return marketingApi.marketing.reconcileJob(id, input);
    },

    async listOutcomes(filters = {}) {
      const res = await marketingApi.marketing.listOutcomes(filters);
      return res.outcomes ?? [];
    },

    async createOutcome(input) {
      return marketingApi.marketing.createOutcome(input);
    },

    async getInsights(filters = {}) {
      return marketingApi.marketing.getInsights(filters);
    },

    async exportInsights(filters = {}) {
      return marketingApi.marketing.exportInsights(filters);
    },

    async loadMarketingInsights(filters = {}) {
      return marketingApi.marketing.getInsights(filters);
    },
  };
}

function agencyUnavailable(operation: string): never {
  throw new LiveCapabilityUnavailableError(
    `Agency live API does not support ${operation} yet.`,
    { product: "agency", operation },
  );
}

export function createAgencyLiveMarketingAdapter(): MarketingBackendAdapter {
  return {
    product: "agency",

    async loadWorkspaceSnapshot(): Promise<LiveWorkspaceSnapshot> {
      agencyUnavailable("loading marketing workspace snapshot");
    },

    async savePostDraft() {
      return agencyApi.marketing.createSocialPost();
    },

    async uploadMedia() {
      agencyUnavailable("uploading media");
    },

    mediaPreviewUrl() {
      return "";
    },

    async preflightPublish() {
      agencyUnavailable("preflighting social publishes");
    },

    async submitPublishBatch() {
      return agencyApi.marketing.publishSocialPost();
    },

    async retryPublishBatch() {
      agencyUnavailable("retrying social publish batches");
    },

    async publishJobAction() {
      agencyUnavailable("acting on social publish jobs");
    },

    async loadPostInsights() {
      agencyUnavailable("loading post insights");
    },

    async loadWorkspaceInsights() {
      agencyUnavailable("loading workspace insights");
    },

    async preflightWhatsAppCampaign() {
      agencyUnavailable("preflighting WhatsApp campaigns");
    },

    async createWhatsAppCampaign() {
      return agencyApi.marketing.createCampaign();
    },

    async launchWhatsAppCampaign() {
      return agencyApi.marketing.launchCampaign();
    },

    async updateWhatsAppCampaign() {
      agencyUnavailable("updating WhatsApp campaigns");
    },

    async queryAnalytics(input: AnalyticsQueryInput) {
      return agencyApi.analytics.query(input);
    },

    async listCampaigns() {
      agencyUnavailable("listing campaigns");
    },
    async getCampaign() {
      agencyUnavailable("reading campaigns");
    },
    async createCampaign() {
      agencyUnavailable("creating campaigns");
    },
    async updateCampaign() {
      agencyUnavailable("updating campaigns");
    },
    async deleteCampaign() {
      agencyUnavailable("deleting campaigns");
    },
    async campaignLifecycle() {
      agencyUnavailable("campaign lifecycle actions");
    },
    async linkContent() {
      agencyUnavailable("linking campaign content");
    },
    async unlinkContent() {
      agencyUnavailable("unlinking campaign content");
    },
    async copyContentToCampaign() {
      agencyUnavailable("copying campaign content");
    },
    async listReviews() {
      agencyUnavailable("listing reviews");
    },
    async submitReview() {
      agencyUnavailable("submitting reviews");
    },
    async decideReview() {
      agencyUnavailable("deciding reviews");
    },
    async listContacts() {
      agencyUnavailable("listing contacts");
    },
    async createContact() {
      agencyUnavailable("creating contacts");
    },
    async updateContact() {
      agencyUnavailable("updating contacts");
    },
    async createAudienceSnapshot() {
      agencyUnavailable("creating audience snapshots");
    },
    async getAudienceSnapshot() {
      agencyUnavailable("reading audience snapshots");
    },
    async recheckAudienceSnapshot() {
      agencyUnavailable("rechecking audience snapshots");
    },
    async preflightPost() {
      agencyUnavailable("preflighting content");
    },
    async schedulePost() {
      agencyUnavailable("scheduling content");
    },
    async listOccurrences() {
      agencyUnavailable("listing occurrences");
    },
    async occurrenceAction() {
      agencyUnavailable("occurrence actions");
    },
    async dispatchOccurrence() {
      agencyUnavailable("dispatching occurrences");
    },
    async listJobs() {
      agencyUnavailable("listing delivery jobs");
    },
    async retryJob() {
      agencyUnavailable("retrying delivery jobs");
    },
    async reconcileJob() {
      agencyUnavailable("reconciling delivery jobs");
    },
    async listOutcomes() {
      agencyUnavailable("listing outcomes");
    },
    async createOutcome() {
      agencyUnavailable("creating outcomes");
    },
    async getInsights() {
      agencyUnavailable("loading insights");
    },
    async exportInsights() {
      agencyUnavailable("exporting insights");
    },
    async loadMarketingInsights() {
      agencyUnavailable("loading insights");
    },
  };
}
