import type { ReactNode } from "react";
import type {
  ChannelConnectionSummary,
  ChannelPlatform,
  ContentDraft,
  ContentItem,
  ContentMediaAttachment,
  ContentStatus,
  ContentTemplateSummary,
  MediaAssetSummary,
  PublishJobStatus,
  PublishJobSummary,
} from "@kasitek-labs/contracts/content";
import type {
  ContentStudioAdapter,
  ContentStudioSection,
  ContentStudioSlots,
  DomainStudioQuery,
  ContentStudioFilters,
} from "@kasitek-labs/ui/content";
import { apiUrl } from "@/lib/server-api";
import {
  contentOperation,
  getEditablePost,
  mediaSource,
  uploadLibraryMedia,
  type ContentTemplate,
  type LibraryPage,
  type MediaAsset,
} from "@/lib/content-library";
import {
  type SocialChannelConnection,
  type SocialPlatform,
  type SocialPost,
  type SocialPostStatus,
  type SocialPublishJobStatus,
  getPlatformLabel,
} from "@/components/social/social-shared";

export const GROWTH_COMPOSER_DRAFT_STORAGE_KEY = "kasitek:content-studio-draft";

type PublishBatchPreflight = {
  postId: string;
  status: string;
  snapshotHash: string;
  mediaCount: number;
  targets: Array<{
    platform: string;
    accountName: string;
    handle?: string | null;
    state: string;
    status: string;
    reasonCode?: string | null;
    message?: string | null;
  }>;
};

type PostDeleteProviderResult = {
  platform: SocialPlatform;
  status: "DELETED" | "FAILED";
  message?: string | null;
};

export function toCanonicalPlatform(platform: string): ChannelPlatform {
  const normalized = platform.toLowerCase();
  switch (normalized) {
    case "facebook":
    case "instagram":
    case "threads":
    case "tiktok":
    case "bluesky":
    case "linkedin":
    case "x":
      return normalized;
    default:
      return "instagram";
  }
}

export function toGrowthPlatform(platform: ChannelPlatform): SocialPlatform {
  return platform.toUpperCase() as SocialPlatform;
}

function toCanonicalStatus(status: SocialPostStatus): ContentStatus {
  switch (status) {
    case "DRAFT":
      return "draft";
    case "SCHEDULED":
      return "scheduled";
    case "PROCESSING":
      return "processing";
    case "PUBLISHED":
      return "published";
    case "FAILED":
      return "failed";
  }
}

function toGrowthStatus(status: ContentStatus): SocialPostStatus {
  switch (status) {
    case "scheduled":
      return "SCHEDULED";
    case "processing":
      return "PROCESSING";
    case "published":
      return "PUBLISHED";
    case "failed":
      return "FAILED";
    default:
      return "DRAFT";
  }
}

function toCanonicalJobStatus(status: SocialPublishJobStatus): PublishJobStatus {
  switch (status) {
    case "PENDING":
      return "pending";
    case "QUEUED":
      return "queued";
    case "PROCESSING":
      return "processing";
    case "PUBLISHED":
      return "published";
    case "FAILED":
      return "failed";
    case "CANCELED":
      return "canceled";
  }
}

function extractAvatarUrl(metadata: Record<string, unknown> | null): string | null {
  if (!metadata) return null;
  for (const key of ["profilePictureUrl", "pictureUrl", "avatarUrl", "picture"]) {
    const val = metadata[key];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return null;
}

export function channelConnectionToSummary(
  channel: SocialChannelConnection,
): ChannelConnectionSummary {
  return {
    id: channel.id,
    platform: toCanonicalPlatform(channel.platform),
    status:
      channel.status === "CONNECTED"
        ? "connected"
        : channel.status === "NEEDS_REAUTH"
          ? "needs_reauth"
          : "disconnected",
    displayName: channel.displayName,
    handle: channel.handle,
    externalAccountId: channel.externalAccountId,
    avatarUrl: extractAvatarUrl(channel.metadata),
    metadata: channel.metadata,
    lastSyncedAt: channel.lastSyncedAt,
  };
}

export function socialPostToContentItem(post: SocialPost): ContentItem {
  const channels = (post.channels ?? []).map(toCanonicalPlatform);
  const channelSelections: Partial<Record<ChannelPlatform, string>> = {};
  for (const job of post.publishJobs ?? []) {
    if (job.channelConnectionId) {
      channelSelections[toCanonicalPlatform(job.platform)] = job.channelConnectionId;
    }
  }
  if (post.primaryChannelId && channels.length === 1 && channels[0] && !channelSelections[channels[0]]) {
    channelSelections[channels[0]] = post.primaryChannelId;
  }

  const media: ContentMediaAttachment[] = (post.media ?? []).map((item, idx) => ({
    id: item.id,
    assetId: item.assetId,
    kind: item.kind === "VIDEO" ? "video" : "image",
    mimeType: item.mimeType,
    fileName: item.fileName,
    url: mediaSource(item.assetId),
    previewUrl: mediaSource(item.assetId),
    byteSize: item.byteSize,
    width: item.width,
    height: item.height,
    durationMs: item.durationMs,
    sortOrder: item.sortOrder ?? idx,
    altText: item.altText,
    isCover: idx === 0,
    processingStatus:
      item.processingStatus === "READY"
        ? "ready"
        : item.processingStatus === "PROCESSING"
          ? "processing"
          : item.processingStatus === "FAILED"
            ? "failed"
            : "pending",
    scanStatus:
      item.scanStatus === "CLEAN"
        ? "clean"
        : item.scanStatus === "REJECTED"
          ? "rejected"
          : item.scanStatus === "FAILED"
            ? "failed"
            : "pending",
    metadata: item.metadata,
  }));

  const metadata = post.metadata ?? {};
  const instagramImageUrl =
    typeof metadata.instagramImageUrl === "string" ? metadata.instagramImageUrl : null;
  const tiktokMediaUrl =
    typeof metadata.tiktokMediaUrl === "string" ? metadata.tiktokMediaUrl : null;
  const tiktokMediaType =
    metadata.tiktokMediaType === "PHOTO" ? ("PHOTO" as const) : ("VIDEO" as const);
  const tiktokPrivacyLevel =
    typeof metadata.tiktokPrivacyLevel === "string"
      ? (metadata.tiktokPrivacyLevel as
          | "SELF_ONLY"
          | "PUBLIC_TO_EVERYONE"
          | "MUTUAL_FOLLOW_FRIENDS"
          | "FOLLOWER_OF_CREATOR")
      : undefined;
  const tiktokConsent = metadata.tiktokConsent === true;

  const publishJobs: PublishJobSummary[] = (post.publishJobs ?? []).map((job) => ({
    id: job.id,
    platform: toCanonicalPlatform(job.platform),
    channelConnectionId: job.channelConnectionId,
    status: toCanonicalJobStatus(job.status),
    scheduledFor: job.scheduledFor,
    publishedAt: job.publishedAt,
    externalPostId: job.externalPostId,
    errorMessage: job.errorMessage,
    metadata: job.metadata,
  }));

  return {
    id: post.id,
    title: post.title || "",
    type: "social_post",
    status: toCanonicalStatus(post.status),
    channels,
    contentGroupId:
      typeof metadata.contentGroupId === "string" ? metadata.contentGroupId : null,
    publishAt: post.scheduledFor,
    publishedAt: post.publishedAt,
    revision: post.updatedAt,
    prompt: post.prompt,
    payload: {
      type: "social_post",
      caption: post.content || "",
      channels,
      channelSelections: Object.keys(channelSelections).length ? channelSelections : undefined,
      variants: (post.variants ?? []).map((variant) => ({
        id: variant.id,
        platform: toCanonicalPlatform(variant.platform),
        content: variant.content,
        status:
          variant.status === "APPROVED"
            ? "approved"
            : variant.status === "NEEDS_EDITS"
              ? "needs_edits"
              : "draft",
        aiGenerated: variant.aiGenerated,
        metadata: variant.metadata,
      })),
      platformOptions: {
        instagramImageUrl,
        tiktokMediaUrl,
        tiktokMediaType,
        tiktokPrivacyLevel,
        tiktokConsent,
      },
    },
    media,
    publishJobs,
    metadata: post.metadata,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt,
  };
}

export function mediaAssetToSummary(asset: MediaAsset): MediaAssetSummary {
  const now = new Date().toISOString();
  return {
    id: asset.id,
    kind: asset.kind === "VIDEO" ? "video" : "image",
    mimeType: asset.mimeType,
    fileName: asset.fileName,
    displayName: asset.displayName,
    url: mediaSource(asset.id),
    previewUrl: mediaSource(asset.id),
    byteSize: asset.byteSize,
    width: asset.width,
    height: asset.height,
    durationMs: asset.durationMs,
    tags: asset.tags ?? [],
    defaultAltText: asset.defaultAltText,
    processingStatus:
      asset.processingStatus === "READY"
        ? "ready"
        : asset.processingStatus === "PROCESSING"
          ? "processing"
          : asset.processingStatus === "FAILED"
            ? "failed"
            : "pending",
    scanStatus:
      asset.scanStatus === "CLEAN"
        ? "clean"
        : asset.scanStatus === "REJECTED"
          ? "rejected"
          : asset.scanStatus === "FAILED"
            ? "failed"
            : "pending",
    revision: asset.revision,
    archivedAt: asset.archivedAt,
    createdAt: now,
    updatedAt: now,
  };
}

export function contentTemplateToSummary(
  template: ContentTemplate,
): ContentTemplateSummary {
  const now = new Date().toISOString();
  return {
    id: template.id,
    name: template.name,
    description: template.description ?? null,
    category: template.category ?? null,
    contentType: "social_post",
    content: template.content,
    channels: (template.channels ?? []).map(toCanonicalPlatform),
    variants: (template.variants ?? []).map((variant) => ({
      platform: toCanonicalPlatform(variant.platform),
      content: variant.content,
    })),
    fields: (template.fields ?? []).map((field) => ({
      key: field.key,
      label: field.label,
      required: field.required ?? true,
      defaultValue: field.defaultValue,
    })),
    media: [],
    revision: template.revision,
    archivedAt: template.archivedAt ?? null,
    createdAt: now,
    updatedAt: now,
  };
}

function formatBatchPreflightError(preflight: PublishBatchPreflight) {
  const blocked = preflight.targets
    .filter((target) => !["READY", "ALREADY_PUBLISHED"].includes(target.state))
    .map((target) => {
      const platform = getPlatformLabel(target.platform.toUpperCase() as SocialPlatform);
      return `${platform}${target.accountName ? ` (${target.accountName})` : ""}${target.message ? `: ${target.message}` : ""}`;
    });
  return blocked.length
    ? `Publishing is blocked for ${blocked.join("; ")}. The post is saved; resolve these destinations before retrying.`
    : "Publishing is blocked for one or more destinations. The post is saved; resolve the destination issues before retrying.";
}

function filterItems(
  items: ContentItem[],
  query: DomainStudioQuery<ContentStudioFilters>,
  defaultStatuses?: ContentStatus[],
): ContentItem[] {
  const search = (query.search ?? "").trim().toLowerCase();
  const statusFilter = query.filters?.status ?? "all";
  const platformFilter = query.filters?.platform ?? "all";
  const typeFilter = query.filters?.type ?? "all";

  return items.filter((item) => {
    if (defaultStatuses && statusFilter === "all" && !defaultStatuses.includes(item.status)) {
      return false;
    }
    if (statusFilter !== "all" && item.status !== statusFilter) return false;
    if (typeFilter !== "all" && item.type !== typeFilter) return false;
    if (platformFilter !== "all" && !item.channels.includes(platformFilter)) return false;
    if (search) {
      const caption =
        item.payload.type === "social_post" ? item.payload.caption : "";
      const haystack = `${item.title} ${caption}`.toLowerCase();
      if (!haystack.includes(search)) return false;
    }
    return true;
  });
}

function buildGrowthPostBody(
  draft: ContentDraft,
  postStatus: SocialPostStatus,
  scheduledFor: string,
) {
  const socialPayload = draft.payload.type === "social_post" ? draft.payload : null;
  const channels = (
    socialPayload?.channels?.length ? socialPayload.channels : draft.channels ?? []
  ).map(toGrowthPlatform);
  const caption = socialPayload?.caption ?? "";

  const channelSelections: Partial<Record<SocialPlatform, string>> = {};
  const rawSelections = socialPayload?.channelSelections ?? draft.channelSelections ?? {};
  for (const [key, value] of Object.entries(rawSelections)) {
    if (value) channelSelections[toGrowthPlatform(toCanonicalPlatform(key))] = value;
  }

  const variants = channels.map((platform) => {
    const canonical = toCanonicalPlatform(platform);
    const existing = socialPayload?.variants.find((v) => v.platform === canonical);
    return {
      platform,
      content: existing?.content?.trim() ? existing.content : caption,
      status: existing?.status === "approved"
        ? "APPROVED"
        : existing?.status === "needs_edits"
          ? "NEEDS_EDITS"
          : "DRAFT",
      aiGenerated: Boolean(existing?.aiGenerated),
    };
  });

  const options = socialPayload?.platformOptions;

  return {
    title: draft.title?.trim() || null,
    prompt: draft.prompt || null,
    content: caption,
    channels,
    status: postStatus,
    scheduledFor,
    primaryChannelId: Object.values(channelSelections).find(Boolean) || null,
    channelSelections,
    variants,
    media: draft.media.map((item, idx) => ({
      assetId: item.assetId,
      sortOrder: item.sortOrder ?? idx,
      altText: item.altText ?? null,
    })),
    metadata: {
      ...(draft.metadata ?? {}),
      createdFrom: "social-posts-workspace",
      aiAssistUsed: variants.some((v) => v.aiGenerated),
      instagramImageUrl: options?.instagramImageUrl?.trim() || null,
      tiktokMediaUrl: options?.tiktokMediaUrl?.trim() || null,
      tiktokMediaType: options?.tiktokMediaType ?? "VIDEO",
      tiktokPrivacyLevel: options?.tiktokPrivacyLevel ?? "SELF_ONLY",
      tiktokConsent: Boolean(options?.tiktokConsent),
    },
  };
}

export type CreateGrowthContentStudioAdapterOptions = {
  title?: string;
  defaultSection?: ContentStudioSection;
  weekStartsMonday?: boolean;
  defaultStatuses?: ContentStatus[];
  slots?: ContentStudioSlots;
  renderSectionNav?: (active: ContentStudioSection) => ReactNode;
  onBeforeConnect?: (platform: ChannelPlatform, draft?: ContentDraft) => void;
};

export function createGrowthContentStudioAdapter(
  options: CreateGrowthContentStudioAdapterOptions = {},
): ContentStudioAdapter {
  const postCache = new Map<string, SocialPost>();

  return {
    config: {
      title: options.title ?? "Posts",
      defaultSection: options.defaultSection ?? "content",
      sections: ["content", "calendar", "media", "templates"],
      views: ["list", "calendar"],
      defaultView: options.defaultSection === "calendar" ? "calendar" : "list",
      weekStartsMonday: options.weekStartsMonday ?? true,
      labels: {
        create: "New post",
        searchPlaceholder: "Search posts...",
      },
    },
    capabilities: {
      create: true,
      update: true,
      remove: true,
      move: true,
      approve: false,
      publish: true,
      schedule: true,
      reschedule: true,
      duplicate: true,
      mediaLibrary: true,
      templates: true,
      repurpose: true,
      multiFormat: false,
      supportedTypes: ["social_post"],
    },
    slots: options.slots,
    renderSectionNav: options.renderSectionNav,

    async list(query) {
      const response = await fetch(apiUrl("/api/social/posts"), {
        cache: "no-store",
        credentials: "include",
      });
      const payload = (await response.json()) as {
        posts?: SocialPost[];
        error?: string;
      };
      if (!response.ok) {
        throw new Error(payload.error || "Failed to load posts");
      }
      const rawPosts = payload.posts ?? [];
      postCache.clear();
      for (const post of rawPosts) {
        postCache.set(post.id, post);
      }
      const mapped = rawPosts.map(socialPostToContentItem);
      const filtered = filterItems(mapped, query, options.defaultStatuses);
      return { items: filtered };
    },

    async get(id) {
      const post = await getEditablePost(id);
      postCache.set(post.id, post);
      return socialPostToContentItem(post);
    },

    async create(draft) {
      const socialPayload = draft.payload.type === "social_post" ? draft.payload : null;
      const channels = socialPayload?.channels?.length ? socialPayload.channels : draft.channels;
      if (!channels.length) {
        throw new Error("Choose at least one platform.");
      }
      const caption = socialPayload?.caption ?? "";
      if (!caption.trim() && !draft.media.length) {
        throw new Error("Add post text or attach at least one image or video before saving.");
      }

      const postStatus = toGrowthStatus(draft.status ?? "draft");
      let scheduledFor = "";
      if (postStatus === "SCHEDULED") {
        if (!draft.publishAt || new Date(draft.publishAt).getTime() <= Date.now()) {
          throw new Error("Choose a scheduled time in the future");
        }
        scheduledFor = draft.publishAt;
      }

      const selections = socialPayload?.channelSelections ?? draft.channelSelections ?? {};
      if (postStatus === "SCHEDULED" && channels.some((p) => !selections[p])) {
        throw new Error("Choose an account for every selected destination.");
      }

      const body = JSON.stringify(buildGrowthPostBody(draft, postStatus, scheduledFor));
      const response = await fetch(apiUrl("/api/social/posts"), {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": `manual-content-save:${crypto.randomUUID()}`,
        },
        body,
      });
      const payload = (await response.json()) as { post?: SocialPost; error?: string };
      if (!response.ok || !payload.post) {
        throw new Error(payload.error || "Failed to save post");
      }
      postCache.set(payload.post.id, payload.post);
      return socialPostToContentItem(payload.post);
    },

    async update(id, draft) {
      const existing = postCache.get(id) ?? (await getEditablePost(id));
      postCache.set(existing.id, existing);

      if (existing.status === "PUBLISHED") {
        const isFacebookOnly =
          existing.channels.length === 1 &&
          existing.channels[0] === "FACEBOOK" &&
          Boolean(
            existing.publishJobs?.some(
              (job) => job.platform === "FACEBOOK" && job.status === "PUBLISHED" && job.externalPostId,
            ),
          );
        if (!isFacebookOnly) {
          throw new Error("Published editing is available for confirmed Facebook posts only.");
        }
        const caption =
          draft.payload.type === "social_post" ? draft.payload.caption : "";
        if (!caption.trim()) {
          throw new Error("Add post text.");
        }
        const response = await fetch(
          apiUrl(`/api/social/posts/${encodeURIComponent(id)}/update-published`),
          {
            method: "POST",
            credentials: "include",
            headers: {
              "Content-Type": "application/json",
              "Idempotency-Key": `manual-content-update-published:${crypto.randomUUID()}`,
            },
            body: JSON.stringify({
              content: caption,
              expectedUpdatedAt: existing.updatedAt,
            }),
          },
        );
        const payload = (await response.json()) as { post?: SocialPost; error?: string };
        if (!response.ok || !payload.post) {
          throw new Error(payload.error || "Failed to update Facebook post");
        }
        postCache.set(payload.post.id, payload.post);
        return socialPostToContentItem(payload.post);
      }

      if (!["DRAFT", "SCHEDULED"].includes(existing.status)) {
        throw new Error("This post cannot be edited while delivery is unresolved.");
      }

      const socialPayload = draft.payload.type === "social_post" ? draft.payload : null;
      const channels = socialPayload?.channels?.length ? socialPayload.channels : draft.channels;
      if (!channels.length) {
        throw new Error("Choose at least one platform.");
      }
      const caption = socialPayload?.caption ?? "";
      if (!caption.trim() && !draft.media.length) {
        throw new Error("Add post text or attach at least one image or video before saving.");
      }

      const postStatus = toGrowthStatus(draft.status ?? "draft");
      let scheduledFor = "";
      if (postStatus === "SCHEDULED") {
        if (!draft.publishAt || new Date(draft.publishAt).getTime() <= Date.now()) {
          throw new Error("Choose a scheduled time in the future");
        }
        scheduledFor = draft.publishAt;
      }

      const selections = socialPayload?.channelSelections ?? draft.channelSelections ?? {};
      if (postStatus === "SCHEDULED" && channels.some((p) => !selections[p])) {
        throw new Error("Choose an account for every selected destination.");
      }

      const body = JSON.stringify(buildGrowthPostBody(draft, postStatus, scheduledFor));
      const response = await fetch(
        apiUrl(`/api/social/posts/${encodeURIComponent(id)}`),
        {
          method: "PATCH",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": `manual-content-save:${crypto.randomUUID()}`,
            "If-Match": existing.updatedAt,
          },
          body,
        },
      );
      const payload = (await response.json()) as { post?: SocialPost; error?: string };
      if (!response.ok || !payload.post) {
        throw new Error(payload.error || "Failed to update post");
      }
      postCache.set(payload.post.id, payload.post);
      return socialPostToContentItem(payload.post);
    },

    async remove(id, removeOptions) {
      const response = await fetch(
        apiUrl(`/api/social/posts/${encodeURIComponent(id)}`),
        {
          method: "DELETE",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            deleteFromPlatforms: Boolean(removeOptions?.deleteFromPlatforms),
          }),
        },
      );
      const payload = (await response.json()) as {
        error?: string;
        providerResults?: PostDeleteProviderResult[];
      };
      if (!response.ok) {
        const failed = (payload.providerResults ?? [])
          .filter((r) => r.status === "FAILED")
          .map((r) => `${getPlatformLabel(r.platform)}${r.message ? ` (${r.message})` : ""}`);
        if (failed.length) {
          throw new Error(
            `${payload.error || "Failed to delete post"}: ${failed.join(", ")}`,
          );
        }
        throw new Error(payload.error || "Failed to delete post");
      }
      postCache.delete(id);
    },

    async duplicate(id) {
      const result = await contentOperation<{ post?: { id: string }; postId?: string }>(
        "content.posts.duplicate",
        { postId: id },
        crypto.randomUUID(),
      );
      const duplicatedId = result.post?.id || result.postId;
      if (!duplicatedId) {
        throw new Error("Could not read duplicated draft.");
      }
      const post = await getEditablePost(duplicatedId);
      postCache.set(post.id, post);
      return socialPostToContentItem(post);
    },

    async repurpose(id, targets) {
      const sourcePost = postCache.get(id) ?? (await getEditablePost(id));
      const source = socialPostToContentItem(sourcePost);
      if (source.payload.type !== "social_post") {
        throw new Error("Only social posts can be repurposed in Growth.");
      }
      const groupId = source.contentGroupId || crypto.randomUUID();
      const created: ContentItem[] = [];
      for (const target of targets) {
        if (target.type !== "social_post") continue;
        const platform = target.platform ?? source.channels[0] ?? "facebook";
        const variant = source.payload.variants.find((entry) => entry.platform === platform);
        const caption =
          variant?.content?.trim() ||
          source.payload.caption ||
          source.title ||
          "Untitled post";
        const draft: ContentDraft = {
          id: null,
          title: `${source.title || caption.slice(0, 80)} (${getPlatformLabel(platform.toUpperCase() as SocialPlatform)})`,
          type: "social_post",
          status: "draft",
          channels: [platform],
          channelSelections: {},
          contentGroupId: groupId,
          campaignId: source.campaignId ?? null,
          dueAt: null,
          publishAt: null,
          timezone: source.timezone ?? null,
          payload: {
            type: "social_post",
            caption,
            channels: [platform],
            variants: [],
            platformOptions: {},
          },
          media: source.media.map((item, index) => ({
            ...item,
            id: null,
            sortOrder: index,
            isCover: index === 0,
          })),
          metadata: {
            ...(source.metadata ?? {}),
            contentGroupId: groupId,
            repurposedFrom: source.id,
          },
        };
        created.push(await this.create!(draft));
      }
      return created;
    },

    async reschedule(id, publishAt) {
      const existing = postCache.get(id) ?? (await getEditablePost(id));
      if (publishAt && new Date(publishAt).getTime() <= Date.now()) {
        throw new Error("Choose a scheduled time in the future");
      }
      const response = await fetch(
        apiUrl(`/api/social/posts/${encodeURIComponent(id)}`),
        {
          method: "PATCH",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": `manual-content-reschedule:${crypto.randomUUID()}`,
            "If-Match": existing.updatedAt,
          },
          body: JSON.stringify({
            status: publishAt ? "SCHEDULED" : "DRAFT",
            scheduledFor: publishAt ?? "",
          }),
        },
      );
      const payload = (await response.json()) as { post?: SocialPost; error?: string };
      if (!response.ok || !payload.post) {
        throw new Error(payload.error || "Failed to reschedule post");
      }
      postCache.set(payload.post.id, payload.post);
      return socialPostToContentItem(payload.post);
    },

    async publishNow(id) {
      const preflightResponse = await fetch(
        apiUrl(`/api/social/posts/${encodeURIComponent(id)}/publish-batch/preflight`),
        {
          method: "GET",
          credentials: "include",
          cache: "no-store",
        },
      );
      const preflightPayload = (await preflightResponse.json()) as PublishBatchPreflight & {
        error?: string;
      };
      if (!preflightResponse.ok || !preflightPayload.postId) {
        throw new Error(preflightPayload.error || "Failed to check publishing destinations");
      }
      if (preflightPayload.status !== "READY") {
        throw new Error(formatBatchPreflightError(preflightPayload));
      }

      const publishResponse = await fetch(
        apiUrl(`/api/social/posts/${encodeURIComponent(id)}/publish-batch`),
        {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": `manual-content-publish-batch:${id}:${crypto.randomUUID()}`,
          },
          body: JSON.stringify({}),
        },
      );
      const publishPayload = (await publishResponse.json().catch(() => ({
        error: "Unable to read the publishing response. Check the post status before retrying",
      }))) as { post?: SocialPost; batch?: unknown; error?: string };
      if (!publishResponse.ok || !publishPayload.post || !publishPayload.batch) {
        throw new Error(publishPayload.error || "Failed to start batch publish");
      }
      postCache.set(publishPayload.post.id, publishPayload.post);
      return socialPostToContentItem(publishPayload.post);
    },

    channels: {
      async list() {
        const response = await fetch(apiUrl("/api/social/channels"), {
          cache: "no-store",
          credentials: "include",
        });
        const payload = (await response.json()) as {
          channels?: SocialChannelConnection[];
          error?: string;
        };
        if (!response.ok) {
          throw new Error(payload.error || "Failed to load channels");
        }
        return (payload.channels ?? []).map(channelConnectionToSummary);
      },
      beginConnect(platform, draft) {
        options.onBeforeConnect?.(platform, draft);
        const endpoint: Partial<Record<ChannelPlatform, string>> = {
          facebook: "/api/social/oauth/meta/start?target=facebook",
          instagram: "/api/social/oauth/instagram/start",
          threads: "/api/social/oauth/threads/start",
          tiktok: "/api/social/oauth/tiktok/start",
          bluesky: "/connections",
          linkedin: "/api/social/oauth/linkedin/start",
          x: "/api/social/oauth/x/start",
        };
        const href = endpoint[platform];
        if (!href) return;
        window.location.assign(platform === "bluesky" ? href : apiUrl(href));
      },
      async loadTikTokPrivacyOptions(connectionId) {
        const response = await fetch(
          apiUrl(`/api/social/channels/${encodeURIComponent(connectionId)}/tiktok-creator-info`),
          { credentials: "include", cache: "no-store" },
        );
        const payload = (await response.json()) as {
          creator?: { privacy_level_options?: string[] };
          error?: string;
        };
        if (!response.ok) {
          throw new Error(payload.error || "Failed to load TikTok creator settings");
        }
        return payload.creator?.privacy_level_options ?? [];
      },
    },

    media: {
      async list(query) {
        const result = await contentOperation<LibraryPage<{ assets: MediaAsset[] }>>(
          "content.media.list",
          {
            limit: 48,
            ...(query?.search ? { search: query.search } : {}),
            archived: Boolean(query?.archived),
            ...(query?.kind ? { kind: query.kind.toUpperCase() } : {}),
            ...(query?.tags?.length ? { tags: query.tags } : {}),
            ...(query?.cursor ? { cursor: query.cursor } : {}),
          },
        );
        return {
          items: result.assets.map(mediaAssetToSummary),
          nextCursor: result.pagination.nextCursor,
        };
      },
      async upload(file) {
        const uploaded = await uploadLibraryMedia(file);
        return mediaAssetToSummary(uploaded);
      },
      async update(id, patch) {
        const current = await contentOperation<{ asset: MediaAsset }>(
          "content.media.get",
          { assetId: id },
        );
        if (patch.archived !== undefined) {
          const result = await contentOperation<{ asset: MediaAsset }>(
            patch.archived ? "content.media.archive" : "content.media.restore",
            {
              assetId: id,
              expectedRevision: current.asset.revision,
            },
            crypto.randomUUID(),
          );
          return mediaAssetToSummary(result.asset);
        }
        const result = await contentOperation<{ asset: MediaAsset }>(
          "content.media.update",
          {
            assetId: id,
            expectedRevision: current.asset.revision,
            displayName: patch.displayName,
            defaultAltText: patch.defaultAltText,
            tags: patch.tags,
          },
          crypto.randomUUID(),
        );
        return mediaAssetToSummary(result.asset);
      },
      mediaUrl(assetId) {
        return mediaSource(assetId);
      },
    },

    templates: {
      async list(query) {
        const result = await contentOperation<
          LibraryPage<{ templates: ContentTemplate[] }>
        >("content.templates.list", {
          limit: 48,
          ...(query?.search ? { search: query.search } : {}),
          ...(query?.category ? { category: query.category } : {}),
          archived: Boolean(query?.archived),
          ...(query?.cursor ? { cursor: query.cursor } : {}),
        });
        return {
          items: result.templates.map(contentTemplateToSummary),
          nextCursor: result.pagination.nextCursor,
        };
      },
      async get(id) {
        const result = await contentOperation<{ template: ContentTemplate }>(
          "content.templates.get",
          { templateId: id },
        );
        return contentTemplateToSummary(result.template);
      },
      async create(input) {
        const result = await contentOperation<{ template: ContentTemplate }>(
          "content.templates.create",
          {
            name: input.name,
            description: input.description ?? "",
            category: input.category ?? "",
            content: input.content,
            channels: input.channels.map(toGrowthPlatform),
            variants: input.variants.map((v) => ({
              platform: toGrowthPlatform(v.platform),
              content: v.content,
            })),
            fields: input.fields,
            media: input.media.map((m, idx) => ({
              assetId: m.assetId,
              sortOrder: m.sortOrder ?? idx,
              altText: m.altText ?? null,
            })),
          },
          crypto.randomUUID(),
        );
        return contentTemplateToSummary(result.template);
      },
      async update(id, input) {
        const current = await contentOperation<{ template: ContentTemplate }>(
          "content.templates.get",
          { templateId: id },
        );
        const result = await contentOperation<{ template: ContentTemplate }>(
          "content.templates.update",
          {
            templateId: id,
            expectedRevision: current.template.revision,
            name: input.name ?? current.template.name,
            description: input.description ?? current.template.description ?? "",
            category: input.category ?? current.template.category ?? "",
            content: input.content ?? current.template.content,
            channels: input.channels
              ? input.channels.map(toGrowthPlatform)
              : current.template.channels,
            variants: input.variants
              ? input.variants.map((v) => ({
                  platform: toGrowthPlatform(v.platform),
                  content: v.content,
                }))
              : current.template.variants,
            fields: input.fields ?? current.template.fields,
            media: current.template.media,
          },
          crypto.randomUUID(),
        );
        return contentTemplateToSummary(result.template);
      },
      async render(templateId, values) {
        const result = await contentOperation<{
          rendered?: {
            content: string;
            channels: string[];
            variants: ContentTemplate["variants"];
          };
          ready?: boolean;
          errors?: string[];
        }>("content.templates.render", { templateId, values });
        return {
          content: result.rendered?.content ?? "",
          channels: (result.rendered?.channels ?? []).map(toCanonicalPlatform),
          variants: (result.rendered?.variants ?? []).map((v) => ({
            platform: toCanonicalPlatform(v.platform),
            content: v.content,
          })),
          media: [],
          ready: Boolean(result.ready),
          errors: result.errors ?? [],
        };
      },
      async instantiate(templateId, values) {
        const result = await contentOperation<{ post?: { id: string }; postId?: string }>(
          "content.templates.instantiate",
          { templateId, values },
          crypto.randomUUID(),
        );
        const postId = result.post?.id || result.postId;
        if (!postId) {
          throw new Error("Could not create post from template.");
        }
        const post = await getEditablePost(postId);
        postCache.set(post.id, post);
        return socialPostToContentItem(post);
      },
      async archive(id, archived) {
        const current = await contentOperation<{ template: ContentTemplate }>(
          "content.templates.get",
          { templateId: id },
        );
        const result = await contentOperation<{ template: ContentTemplate }>(
          archived ? "content.templates.archive" : "content.templates.restore",
          { templateId: id, expectedRevision: current.template.revision },
          crypto.randomUUID(),
        );
        return contentTemplateToSummary(result.template);
      },
    },
  };
}
