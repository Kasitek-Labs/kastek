import {
  CHANNEL_PLATFORMS,
  CONTENT_TYPES,
  ContentPayloadSchema,
  getChannelAppProvider,
  type ChannelConnectionSummary,
  type ChannelPlatform,
  type ContentDraft,
  type ContentItem,
  type ContentMediaAttachment,
  type ContentMediaKind,
  type ContentPayload,
  type ContentStatus,
  type ContentType,
  type MediaAssetSummary,
} from "@kasitek-labs/contracts/content";
import type { ContentStudioAdapter, ContentStudioSlots } from "@kasitek-labs/ui/content";
import {
  createWorkspaceDeliverable,
  deleteWorkspaceDeliverable,
  duplicateWorkspaceDeliverable,
  getWorkspaceChannelTiktokCreatorInfo,
  listWorkspaceAssets,
  listWorkspaceChannels,
  listWorkspaceDeliverables,
  publishWorkspaceDeliverable,
  repurposeWorkspaceDeliverable,
  rescheduleWorkspaceDeliverable,
  startWorkspaceChannelOAuth,
  updateWorkspaceAsset,
  updateWorkspaceDeliverable,
  uploadWorkspaceAsset,
  type ClientContentItem,
  type DeliverableAsset,
  type EngagementDeliverable,
  type WorkspaceAsset,
} from "@workspace/api-client-react";
import { getAgencyWorkspaceSlug } from "@/lib/api";

const CONTENT_TYPE_SET = new Set<string>(CONTENT_TYPES);
const CHANNEL_PLATFORM_SET = new Set<string>(CHANNEL_PLATFORMS);

export function workspaceAssetUrl(assetId: string): string {
  const slug = getAgencyWorkspaceSlug();
  const base = `/api/tenant/api/workspace/assets/${encodeURIComponent(assetId)}/content`;
  return slug ? `${base}?workspace=${encodeURIComponent(slug)}` : base;
}

export function clientAssetUrl(assetId: string): string {
  const slug = getAgencyWorkspaceSlug();
  const base = `/api/tenant/api/client/assets/${encodeURIComponent(assetId)}/content`;
  return slug ? `${base}?workspace=${encodeURIComponent(slug)}` : base;
}

function normalizeMediaKind(kind: string): ContentMediaKind {
  if (kind === "image" || kind === "video" || kind === "document") return kind;
  return "document";
}

function parsePlatformToken(value: string | null | undefined): ChannelPlatform[] {
  if (!value) return [];
  const normalized = value.trim().toLowerCase();
  if (CHANNEL_PLATFORM_SET.has(normalized)) return [normalized as ChannelPlatform];
  if (normalized === "meta") return ["facebook", "instagram"];
  if (normalized === "twitter") return ["x"];
  return [];
}

function extractLegacyCaption(raw: Record<string, unknown>): string {
  if (typeof raw.caption === "string") return raw.caption;
  if (typeof raw.text === "string") return raw.text;
  if (typeof raw.bodyMarkdown === "string") return raw.bodyMarkdown;
  if (typeof raw.primaryText === "string") return raw.primaryText;
  return "";
}

export function isStudioContentType(type: string): type is ContentType {
  return CONTENT_TYPE_SET.has(type);
}

export function deliverableToContentPayload(
  deliverable: Pick<EngagementDeliverable | ClientContentItem, "type" | "title" | "channel" | "content">,
): { type: ContentType; payload: ContentPayload; channels: ChannelPlatform[] } {
  const type: ContentType = isStudioContentType(deliverable.type) ? deliverable.type : "blog_post";
  const raw = deliverable.content ?? {};
  const parsed = ContentPayloadSchema.safeParse({ ...raw, type });
  if (parsed.success) {
    const channels =
      parsed.data.type === "social_post"
        ? parsed.data.channels.length
          ? parsed.data.channels
          : parsePlatformToken(deliverable.channel)
        : [];
    return { type, payload: parsed.data, channels };
  }

  const legacyText = extractLegacyCaption(raw);
  switch (type) {
    case "social_post": {
      const channels = Array.isArray(raw.channels)
        ? raw.channels.filter((entry): entry is ChannelPlatform => typeof entry === "string" && CHANNEL_PLATFORM_SET.has(entry))
        : parsePlatformToken(deliverable.channel);
      return {
        type,
        channels,
        payload: {
          type: "social_post",
          caption: legacyText,
          channels,
          variants: [],
        },
      };
    }
    case "ad_creative":
      return {
        type,
        channels: [],
        payload: {
          type: "ad_creative",
          format: "single_image",
          adPlatform: "meta",
          primaryText: legacyText,
          headline: deliverable.title,
        },
      };
    case "email":
      return {
        type,
        channels: [],
        payload: {
          type: "email",
          subject: deliverable.title,
          bodyMarkdown: legacyText,
        },
      };
    case "blog_post":
      return {
        type,
        channels: [],
        payload: {
          type: "blog_post",
          headline: deliverable.title,
          bodyMarkdown: legacyText,
        },
      };
  }
}

export function deliverableAssetToMediaAttachment(
  asset: DeliverableAsset,
  index: number,
  mediaUrl: (assetId: string) => string,
): ContentMediaAttachment {
  const url = mediaUrl(asset.id) || asset.url;
  return {
    id: asset.id,
    assetId: asset.id,
    kind: normalizeMediaKind(asset.kind),
    mimeType: asset.contentType,
    fileName: asset.displayName || asset.filename,
    url,
    previewUrl: url,
    byteSize: asset.byteSize,
    sortOrder: asset.position ?? index,
    altText: asset.altText ?? null,
    isCover: index === 0,
  };
}

export function deliverableToContentItem(
  deliverable: EngagementDeliverable | ClientContentItem,
  mediaUrl: (assetId: string) => string = workspaceAssetUrl,
): ContentItem {
  const { type, payload, channels } = deliverableToContentPayload(deliverable);
  return {
    id: deliverable.id,
    title: deliverable.title,
    type,
    status: deliverable.status as ContentStatus,
    channel: deliverable.channel ?? null,
    channels,
    contentGroupId: deliverable.contentGroupId ?? null,
    campaignId: deliverable.campaignId ?? null,
    campaignName: deliverable.campaignName ?? null,
    workspaceId: deliverable.workspaceId,
    dueAt: deliverable.dueAt ?? null,
    publishAt: deliverable.publishAt ?? null,
    publishedAt: deliverable.publishedAt ?? null,
    timezone: deliverable.timezone ?? "UTC",
    externalUrl: deliverable.externalUrl ?? null,
    payload,
    media: (deliverable.assets ?? []).map((asset, index) =>
      deliverableAssetToMediaAttachment(asset, index, mediaUrl),
    ),
    metadata: deliverable.metadata ?? null,
    createdAt: deliverable.createdAt,
    updatedAt: deliverable.updatedAt,
  };
}

export function workspaceAssetToMediaSummary(
  asset: WorkspaceAsset,
  mediaUrl: (assetId: string) => string = workspaceAssetUrl,
): MediaAssetSummary {
  const url = mediaUrl(asset.id);
  return {
    id: asset.id,
    kind: normalizeMediaKind(asset.kind),
    mimeType: asset.contentType,
    fileName: asset.filename,
    displayName: asset.displayName ?? null,
    url,
    previewUrl: url,
    byteSize: asset.byteSize,
    tags: asset.tags ?? [],
    defaultAltText: asset.defaultAltText ?? null,
    processingStatus: "ready",
    scanStatus: "clean",
    revision: 1,
    archivedAt: asset.archivedAt ?? null,
    createdAt: asset.createdAt,
  };
}

function inferDraftTitle(draft: ContentDraft): string {
  if (draft.title.trim()) return draft.title.trim().slice(0, 160);
  if (draft.payload.type === "social_post" && draft.payload.caption.trim()) {
    return draft.payload.caption.trim().slice(0, 160);
  }
  if (draft.payload.type === "email" && draft.payload.subject.trim()) {
    return draft.payload.subject.trim().slice(0, 160);
  }
  if (draft.payload.type === "blog_post" && draft.payload.headline.trim()) {
    return draft.payload.headline.trim().slice(0, 160);
  }
  if (draft.payload.type === "ad_creative" && draft.payload.headline.trim()) {
    return draft.payload.headline.trim().slice(0, 160);
  }
  return "Untitled content";
}

function primaryChannelFromDraft(draft: ContentDraft): string | null {
  if (draft.payload.type === "social_post") {
    return draft.payload.channels[0] ?? draft.channels?.[0] ?? null;
  }
  if (draft.payload.type === "ad_creative") {
    return draft.payload.adPlatform;
  }
  if (draft.payload.type === "email") {
    return "email";
  }
  if (draft.payload.type === "blog_post") {
    return "blog";
  }
  return null;
}

export function createAgencyContentStudioAdapter(options: {
  campaignId?: string;
  timezone?: string;
  channels?: ChannelConnectionSummary[];
  publishEnabled?: boolean;
  slots?: ContentStudioSlots;
  onDataChanged?: () => void;
}): ContentStudioAdapter {
  const defaultTimezone =
    options.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

  return {
    config: {
      title: "Content studio",
      views: ["list", "calendar"],
      sections: ["content", "calendar", "media"],
      defaultSection: "content",
      defaultView: "list",
      weekStartsMonday: true,
      timezone: defaultTimezone,
      labels: {
        create: "New content",
        searchPlaceholder: "Search posts, ads, emails, or blogs...",
      },
    },
    capabilities: {
      create: true,
      update: true,
      remove: true,
      move: false,
      approve: false,
      duplicate: true,
      schedule: true,
      reschedule: true,
      mediaLibrary: true,
      templates: false,
      repurpose: true,
      publish: options.publishEnabled ?? true,
      multiFormat: true,
      supportedTypes: CONTENT_TYPES,
    },
    slots: options.slots,
    channels: {
      list: async () => {
        if (options.channels) return options.channels;
        const result = await listWorkspaceChannels().catch(() => ({
          configured: false,
          connections: [],
        }));
        return result.connections as unknown as ChannelConnectionSummary[];
      },
      beginConnect: async (platform) => {
        if (platform === "bluesky") {
          const settingsUrl = window.location.pathname.replace(/\/content$/, "/settings");
          window.location.assign(settingsUrl);
          return;
        }
        const provider = getChannelAppProvider(platform);
        const started = await startWorkspaceChannelOAuth({
          provider,
          target:
            platform === "facebook"
              ? "facebook"
              : platform === "instagram" && provider === "meta"
                ? "instagram"
                : undefined,
          returnUrl: window.location.pathname + window.location.search,
        });
        window.location.assign(started.authorizeUrl);
      },
      loadTikTokPrivacyOptions: async (connectionId) => {
        const info = await getWorkspaceChannelTiktokCreatorInfo(connectionId);
        const opts = info.privacy_level_options ?? info.privacyLevelOptions;
        return Array.isArray(opts)
          ? opts.filter((item): item is string => typeof item === "string")
          : [];
      },
    },
    media: {
      mediaUrl: workspaceAssetUrl,
      list: async (query) => {
        const assets = await listWorkspaceAssets({
          campaignId:
            options.campaignId && options.campaignId !== "none"
              ? options.campaignId
              : undefined,
          search: query?.search,
          kind: query?.kind && query.kind !== "all" ? query.kind : undefined,
          archived: query?.archived,
        });
        return {
          items: assets.map((asset) => workspaceAssetToMediaSummary(asset, workspaceAssetUrl)),
        };
      },
      upload: async (file) => {
        const asset = await uploadWorkspaceAsset({
          file,
          campaignId:
            options.campaignId && options.campaignId !== "none"
              ? options.campaignId
              : undefined,
        });
        options.onDataChanged?.();
        return workspaceAssetToMediaSummary(asset, workspaceAssetUrl);
      },
      update: async (id, patch) => {
        const asset = await updateWorkspaceAsset({
          id,
          displayName: patch.displayName,
          defaultAltText: patch.defaultAltText,
          tags: patch.tags,
          archived: patch.archived,
        });
        options.onDataChanged?.();
        return workspaceAssetToMediaSummary(asset, workspaceAssetUrl);
      },
    },
    list: async (query) => {
      const filters = query?.filters;
      const deliverables = await listWorkspaceDeliverables({
        campaignId: filters?.campaignId || options.campaignId,
        status: filters?.status && filters.status !== "all" ? filters.status : undefined,
        type: filters?.type && filters.type !== "all" ? filters.type : undefined,
        channel: filters?.platform && filters.platform !== "all" ? filters.platform : undefined,
        search: query?.search?.trim() || undefined,
      });
      const items = deliverables
        .filter((deliverable) => isStudioContentType(deliverable.type))
        .map((deliverable) => deliverableToContentItem(deliverable, workspaceAssetUrl));
      return { items };
    },
    create: async (draft) => {
      const fallbackCampaignId =
        options.campaignId && options.campaignId !== "none" ? options.campaignId : null;
      const deliverable = await createWorkspaceDeliverable({
        campaignId: draft.campaignId ?? fallbackCampaignId,
        title: inferDraftTitle(draft),
        type: draft.type,
        channel: primaryChannelFromDraft(draft),
        contentGroupId: draft.contentGroupId ?? null,
        status: draft.status ?? (draft.publishAt ? "scheduled" : "draft"),
        dueAt: draft.dueAt ?? null,
        publishAt: draft.publishAt ?? null,
        timezone: draft.timezone || defaultTimezone,
        content: draft.payload as unknown as Record<string, unknown>,
        metadata: {
          ...((draft.metadata ?? {}) as Record<string, unknown>),
          ...(draft.channelSelections ? { channelSelections: draft.channelSelections } : {}),
        },
        assetIds: draft.media.map((item) => ({
          assetId: item.assetId,
          altText: item.altText ?? null,
        })),
      });
      options.onDataChanged?.();
      return deliverableToContentItem(deliverable, workspaceAssetUrl);
    },
    update: async (id, draft) => {
      const deliverable = await updateWorkspaceDeliverable({
        id,
        campaignId: draft.campaignId ?? null,
        title: inferDraftTitle(draft),
        type: draft.type,
        channel: primaryChannelFromDraft(draft),
        contentGroupId: draft.contentGroupId ?? null,
        status: draft.status,
        dueAt: draft.dueAt ?? null,
        publishAt: draft.publishAt ?? null,
        timezone: draft.timezone || defaultTimezone,
        content: draft.payload as unknown as Record<string, unknown>,
        metadata: {
          ...((draft.metadata ?? {}) as Record<string, unknown>),
          ...(draft.channelSelections ? { channelSelections: draft.channelSelections } : {}),
        },
        assetIds: draft.media.map((item) => ({
          assetId: item.assetId,
          altText: item.altText ?? null,
        })),
      });
      options.onDataChanged?.();
      return deliverableToContentItem(deliverable, workspaceAssetUrl);
    },
    remove: async (id) => {
      await deleteWorkspaceDeliverable(id);
      options.onDataChanged?.();
    },
    duplicate: async (id) => {
      const deliverable = await duplicateWorkspaceDeliverable(id);
      options.onDataChanged?.();
      return deliverableToContentItem(deliverable, workspaceAssetUrl);
    },
    repurpose: async (id, targets) => {
      const deliverables = await repurposeWorkspaceDeliverable({
        id,
        targets: targets.map((target) => ({
          type: target.type,
          platform: target.platform,
        })),
      });
      options.onDataChanged?.();
      return deliverables.map((deliverable) =>
        deliverableToContentItem(deliverable, workspaceAssetUrl),
      );
    },
    reschedule: async (id, publishAt) => {
      const deliverable = await rescheduleWorkspaceDeliverable({
        id,
        publishAt,
        timezone: defaultTimezone,
      });
      options.onDataChanged?.();
      return deliverableToContentItem(deliverable, workspaceAssetUrl);
    },
    publishNow: async (id, targetPlatforms) => {
      const result = await publishWorkspaceDeliverable({
        id,
        platforms: targetPlatforms,
        executeImmediate: true,
      });
      options.onDataChanged?.();
      return deliverableToContentItem(result.deliverable, workspaceAssetUrl);
    },
  };
}
