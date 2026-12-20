import {
  ApiClientError,
  LiveCapabilityUnavailableError,
  agencyApi,
  connectionsApi,
  marketingApi,
  type AnalyticsQueryInput,
  type AnalyticsQueryResultDto,
  type ConnectionDto,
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
import type { Actor, LabState } from "./lab-state";
import type {
  CampaignPhaseKey,
  ChannelFormat,
  ConnectionHealth,
  ContentMediaMeta,
  DeliverableStatus,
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

export type LiveWorkspaceSnapshot = {
  accounts: SocialAccount[];
  connections: ConnectionRecord[];
  deliverables: MarketingDeliverable[];
  attempts: Attempt[];
  templates: GrowthTemplate[];
  whatsappCampaigns: WhatsappCampaignDto[];
  media: SharedMediaAsset[];
  mediaMeta: Record<string, ContentMediaMeta>;
  revisions: Record<string, string>;
  insights: Record<string, ReconciledInsightSummary>;
  partialErrors: string[];
};

export interface MarketingBackendAdapter {
  product: "growth" | "agency";
  loadWorkspaceSnapshot(): Promise<LiveWorkspaceSnapshot>;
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
    case "needs_review":
      return "NEEDS_REVIEW";
    case "changes_requested":
      return "CHANGES_REQUESTED";
    case "approved":
      return "APPROVED";
    case "scheduled":
      return "SCHEDULED";
    case "published":
    case "live":
      return "PUBLISHED";
    case "paused":
      return "PAUSED";
    case "draft":
    case "preloaded":
    default:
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
    status: mapPostStatusToDeliverableStatus(post.status, post.publishJobs),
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

  return jobs.map((job) => {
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
      ] = await Promise.allSettled([
        marketingApi.social.listChannels(),
        connectionsApi.list(),
        marketingApi.social.listPosts(),
        marketingApi.whatsapp.listTemplates(),
        marketingApi.whatsapp.listCampaigns(),
        marketingApi.social.getWorkspaceInsights(),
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

      const accounts = mapConnectionsToSocialAccounts(rawChannels, rawConnections);
      cachedAccounts = accounts;
      const connections = mapConnectionDtosToWorkspaceConnections(rawConnections);
      const deliverables = rawPosts.map((post) => mapSocialPostToDeliverable(post, accounts));
      const attempts = rawPosts.flatMap((post) =>
        mapPublishJobsToAttempts(post.publishJobs ?? [], post),
      );

      const mediaMap = new Map<string, SharedMediaAsset>();
      const mediaMeta: Record<string, ContentMediaMeta> = {};
      const revisions: Record<string, string> = {};
      const insights: Record<string, ReconciledInsightSummary> = {};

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
        insights[post.id] = mapInsightsToReconciledSummary(
          post.id,
          insightEntries[post.id],
          post,
        );
      }

      return {
        accounts,
        connections,
        deliverables,
        attempts,
        templates,
        whatsappCampaigns,
        media: [...mediaMap.values()],
        mediaMeta,
        revisions,
        insights,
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
  };
}
