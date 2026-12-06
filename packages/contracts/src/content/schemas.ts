import { z } from "zod";
import {
  CHANNEL_PLATFORMS,
  ChannelPlatformSchema,
  getChannelCapabilities,
  type ChannelPlatform,
} from "./platforms.js";

export const CONTENT_TYPES = ["social_post", "ad_creative", "email", "blog_post"] as const;
export const ContentTypeSchema = z.enum(CONTENT_TYPES);
export type ContentType = z.infer<typeof ContentTypeSchema>;

export const CONTENT_STATUSES = [
  "draft",
  "internal_review",
  "changes_requested",
  "client_review",
  "approved",
  "scheduled",
  "processing",
  "published",
  "failed",
  "archived",
] as const;
export const ContentStatusSchema = z.enum(CONTENT_STATUSES);
export type ContentStatus = z.infer<typeof ContentStatusSchema>;

export const CONTENT_VARIANT_STATUSES = ["draft", "approved", "needs_edits"] as const;
export const ContentVariantStatusSchema = z.enum(CONTENT_VARIANT_STATUSES);
export type ContentVariantStatus = z.infer<typeof ContentVariantStatusSchema>;

export const ContentMediaKindSchema = z.enum(["image", "video", "document"]);
export type ContentMediaKind = z.infer<typeof ContentMediaKindSchema>;

export const ContentMediaAttachmentSchema = z.object({
  id: z.string().min(1).max(256).nullable().optional(),
  assetId: z.string().min(1).max(256),
  kind: ContentMediaKindSchema,
  mimeType: z.string().min(1).max(128),
  fileName: z.string().max(255).nullable().optional(),
  url: z.string().max(2048).nullable().optional(),
  previewUrl: z.string().max(2048).nullable().optional(),
  byteSize: z.number().int().nonnegative().nullable().optional(),
  width: z.number().int().nonnegative().nullable().optional(),
  height: z.number().int().nonnegative().nullable().optional(),
  durationMs: z.number().int().nonnegative().nullable().optional(),
  sortOrder: z.number().int().nonnegative().default(0),
  altText: z.string().max(4000).nullable().optional(),
  isCover: z.boolean().optional(),
  processingStatus: z.enum(["pending", "processing", "ready", "failed"]).optional(),
  scanStatus: z.enum(["pending", "clean", "rejected", "failed"]).optional(),
  crop: z.record(z.string(), z.unknown()).nullable().optional(),
  metadata: z.record(z.string(), z.unknown()).nullable().optional(),
});
export type ContentMediaAttachment = z.infer<typeof ContentMediaAttachmentSchema>;

export const SocialPostVariantSchema = z.object({
  id: z.string().min(1).max(256).nullable().optional(),
  platform: ChannelPlatformSchema,
  content: z.string().max(65000),
  status: ContentVariantStatusSchema.default("draft"),
  aiGenerated: z.boolean().default(false),
  media: z.array(ContentMediaAttachmentSchema).max(20).optional(),
  metadata: z.record(z.string(), z.unknown()).nullable().optional(),
});
export type SocialPostVariant = z.infer<typeof SocialPostVariantSchema>;

export const SocialPlatformOptionsSchema = z.object({
  instagramImageUrl: z.string().max(2048).nullable().optional(),
  tiktokMediaUrl: z.string().max(2048).nullable().optional(),
  tiktokMediaType: z.enum(["VIDEO", "PHOTO"]).optional(),
  tiktokPrivacyLevel: z
    .enum(["SELF_ONLY", "PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "FOLLOWER_OF_CREATOR"])
    .optional(),
  tiktokConsent: z.boolean().optional(),
  youtubeTitle: z.string().max(240).nullable().optional(),
  linkedinVisibility: z.enum(["PUBLIC", "CONNECTIONS"]).optional(),
});
export type SocialPlatformOptions = z.infer<typeof SocialPlatformOptionsSchema>;

export const SocialPostPayloadSchema = z.object({
  type: z.literal("social_post"),
  caption: z.string().max(65000).default(""),
  firstComment: z.string().max(8000).nullable().optional(),
  linkUrl: z.string().max(2048).nullable().optional(),
  hashtags: z.array(z.string().max(120)).max(50).optional(),
  channels: z.array(ChannelPlatformSchema).max(CHANNEL_PLATFORMS.length).default([]),
  channelSelections: z.partialRecord(ChannelPlatformSchema, z.string().min(1).max(256)).optional(),
  variants: z.array(SocialPostVariantSchema).max(CHANNEL_PLATFORMS.length).default([]),
  platformOptions: SocialPlatformOptionsSchema.optional(),
});
export type SocialPostPayload = z.infer<typeof SocialPostPayloadSchema>;

export const AdCreativeFormatSchema = z.enum(["single_image", "video", "carousel"]);
export type AdCreativeFormat = z.infer<typeof AdCreativeFormatSchema>;

export const AdPlatformTargetSchema = z.enum(["meta", "linkedin", "tiktok", "google", "other"]);
export type AdPlatformTarget = z.infer<typeof AdPlatformTargetSchema>;

export const AdCreativePayloadSchema = z.object({
  type: z.literal("ad_creative"),
  objective: z.string().max(240).nullable().optional(),
  format: AdCreativeFormatSchema.default("single_image"),
  adPlatform: AdPlatformTargetSchema.default("meta"),
  primaryText: z.string().max(10000).default(""),
  headline: z.string().max(500).default(""),
  description: z.string().max(2000).nullable().optional(),
  callToAction: z.string().max(120).nullable().optional(),
  destinationUrl: z.string().max(2048).nullable().optional(),
  displayLink: z.string().max(255).nullable().optional(),
  utmParams: z.record(z.string(), z.string().max(240)).optional(),
});
export type AdCreativePayload = z.infer<typeof AdCreativePayloadSchema>;

export const EmailPayloadSchema = z.object({
  type: z.literal("email"),
  subject: z.string().max(500).default(""),
  previewText: z.string().max(500).nullable().optional(),
  fromName: z.string().max(200).nullable().optional(),
  replyTo: z.string().max(320).nullable().optional(),
  bodyMarkdown: z.string().max(100000).default(""),
  bodyHtml: z.string().max(200000).nullable().optional(),
  ctaLabel: z.string().max(160).nullable().optional(),
  ctaUrl: z.string().max(2048).nullable().optional(),
  audienceSegment: z.string().max(240).nullable().optional(),
});
export type EmailPayload = z.infer<typeof EmailPayloadSchema>;

export const BlogPostPayloadSchema = z.object({
  type: z.literal("blog_post"),
  headline: z.string().max(500).default(""),
  slug: z.string().max(255).nullable().optional(),
  excerpt: z.string().max(2000).nullable().optional(),
  bodyMarkdown: z.string().max(200000).default(""),
  seoTitle: z.string().max(240).nullable().optional(),
  seoDescription: z.string().max(500).nullable().optional(),
  canonicalUrl: z.string().max(2048).nullable().optional(),
  tags: z.array(z.string().max(80)).max(30).optional(),
});
export type BlogPostPayload = z.infer<typeof BlogPostPayloadSchema>;

export const ContentPayloadSchema = z.discriminatedUnion("type", [
  SocialPostPayloadSchema,
  AdCreativePayloadSchema,
  EmailPayloadSchema,
  BlogPostPayloadSchema,
]);
export type ContentPayload = z.infer<typeof ContentPayloadSchema>;

export type ContentValidationIssue = {
  field?: string;
  platform?: ChannelPlatform;
  severity: "error" | "warning";
  code: string;
  message: string;
};

export type ContentValidationResult = {
  valid: boolean;
  readyToPublish: boolean;
  issues: ContentValidationIssue[];
};

export function createEmptyPayload(type: ContentType): ContentPayload {
  switch (type) {
    case "social_post":
      return {
        type: "social_post",
        caption: "",
        channels: [],
        variants: [],
      };
    case "ad_creative":
      return {
        type: "ad_creative",
        format: "single_image",
        adPlatform: "meta",
        primaryText: "",
        headline: "",
      };
    case "email":
      return {
        type: "email",
        subject: "",
        bodyMarkdown: "",
      };
    case "blog_post":
      return {
        type: "blog_post",
        headline: "",
        bodyMarkdown: "",
      };
  }
}

export function extractHashtags(text: string): string[] {
  const matches = text.match(/(^|\s)(#[A-Za-z0-9_]+)/g);
  if (!matches) return [];
  return [...new Set(matches.map((item) => item.trim()))];
}

export function validateContentDraft(input: {
  type: ContentType;
  title?: string | null;
  payload: ContentPayload;
  media?: ContentMediaAttachment[];
  channelSelections?: Partial<Record<ChannelPlatform, string>>;
}): ContentValidationResult {
  const issues: ContentValidationIssue[] = [];
  const media = input.media ?? [];

  if (input.payload.type !== input.type) {
    issues.push({
      field: "payload.type",
      severity: "error",
      code: "payload_type_mismatch",
      message: `Expected ${input.type} payload.`,
    });
  }

  if (input.payload.type === "social_post") {
    const payload = input.payload;
    if (!payload.channels.length) {
      issues.push({
        field: "channels",
        severity: "error",
        code: "no_channels_selected",
        message: "Select at least one destination channel.",
      });
    }

    const images = media.filter((item) => item.kind === "image").length;
    const videos = media.filter((item) => item.kind === "video").length;
    const hasGlobalText = Boolean(payload.caption.trim());

    for (const platform of payload.channels) {
      const capabilities = getChannelCapabilities(platform);
      const variant = payload.variants.find((item) => item.platform === platform);
      const text = (variant?.content?.trim() ? variant.content : payload.caption).trim();

      if (!text && media.length === 0) {
        issues.push({
          field: "caption",
          platform,
          severity: "error",
          code: "empty_content",
          message: `Add copy or media for ${capabilities.label}.`,
        });
      }

      if (text.length > capabilities.maxTextLength) {
        issues.push({
          field: "caption",
          platform,
          severity: "error",
          code: "text_too_long",
          message: `${capabilities.label} limits copy to ${capabilities.maxTextLength.toLocaleString()} characters (${text.length} used).`,
        });
      }

      if (capabilities.maxHashtags !== null) {
        const hashtagCount = extractHashtags(text).length;
        if (hashtagCount > capabilities.maxHashtags) {
          issues.push({
            field: "caption",
            platform,
            severity: "warning",
            code: "too_many_hashtags",
            message: `${capabilities.label} supports up to ${capabilities.maxHashtags} hashtags (${hashtagCount} found).`,
          });
        }
      }

      const hasExternalInstagramImage =
        platform === "instagram" && Boolean(payload.platformOptions?.instagramImageUrl?.trim());
      const hasExternalTikTokMedia =
        platform === "tiktok" && Boolean(payload.platformOptions?.tiktokMediaUrl?.trim());

      if (
        capabilities.requiresMedia &&
        media.length === 0 &&
        !hasExternalInstagramImage &&
        !hasExternalTikTokMedia
      ) {
        issues.push({
          field: "media",
          platform,
          severity: "error",
          code: "media_required",
          message: `${capabilities.label} requires an image or video attachment.`,
        });
      }

      if (images > 0) {
        if (!capabilities.media.images.supported) {
          issues.push({
            field: "media",
            platform,
            severity: "error",
            code: "images_unsupported",
            message: `${capabilities.label} does not support image attachments.`,
          });
        } else if (images > capabilities.media.images.maxCount) {
          issues.push({
            field: "media",
            platform,
            severity: "error",
            code: "too_many_images",
            message: `${capabilities.label} accepts at most ${capabilities.media.images.maxCount} image(s).`,
          });
        }
      }

      if (videos > 0) {
        if (!capabilities.media.videos.supported) {
          issues.push({
            field: "media",
            platform,
            severity: "error",
            code: "videos_unsupported",
            message: `${capabilities.label} does not support video attachments here.`,
          });
        } else if (videos > capabilities.media.videos.maxCount) {
          issues.push({
            field: "media",
            platform,
            severity: "error",
            code: "too_many_videos",
            message: `${capabilities.label} accepts at most ${capabilities.media.videos.maxCount} video(s).`,
          });
        }
      }

      if (platform === "tiktok" && payload.platformOptions?.tiktokConsent !== true) {
        issues.push({
          field: "platformOptions.tiktokConsent",
          platform: "tiktok",
          severity: "warning",
          code: "tiktok_consent_missing",
          message: "TikTok direct publishing requires explicit publishing consent.",
        });
      }
    }

    if (!hasGlobalText && media.length === 0 && payload.channels.length === 0) {
      issues.push({
        field: "caption",
        severity: "error",
        code: "empty_social_post",
        message: "Add post copy or attach media.",
      });
    }

    if (input.channelSelections) {
      for (const platform of payload.channels) {
        if (!input.channelSelections[platform]) {
          issues.push({
            field: "channelSelections",
            platform,
            severity: "warning",
            code: "channel_account_unselected",
            message: `Connect or select a ${getChannelCapabilities(platform).label} account before publishing.`,
          });
        }
      }
    }
  } else if (input.payload.type === "ad_creative") {
    if (!input.payload.headline.trim()) {
      issues.push({
        field: "headline",
        severity: "error",
        code: "missing_headline",
        message: "Enter an ad headline.",
      });
    }
    if (!input.payload.primaryText.trim()) {
      issues.push({
        field: "primaryText",
        severity: "error",
        code: "missing_primary_text",
        message: "Enter primary ad copy.",
      });
    }
    if (input.payload.destinationUrl?.trim()) {
      try {
        const parsed = new URL(input.payload.destinationUrl);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          issues.push({
            field: "destinationUrl",
            severity: "error",
            code: "invalid_destination_url",
            message: "Destination URL must use http or https.",
          });
        }
      } catch {
        issues.push({
          field: "destinationUrl",
          severity: "error",
          code: "invalid_destination_url",
          message: "Enter a valid destination URL.",
        });
      }
    }
  } else if (input.payload.type === "email") {
    if (!input.payload.subject.trim()) {
      issues.push({
        field: "subject",
        severity: "error",
        code: "missing_subject",
        message: "Enter an email subject line.",
      });
    }
    if (!input.payload.bodyMarkdown.trim() && !input.payload.bodyHtml?.trim()) {
      issues.push({
        field: "bodyMarkdown",
        severity: "error",
        code: "missing_email_body",
        message: "Enter email body copy.",
      });
    }
  } else if (input.payload.type === "blog_post") {
    if (!input.payload.headline.trim() && !input.title?.trim()) {
      issues.push({
        field: "headline",
        severity: "error",
        code: "missing_headline",
        message: "Enter a blog headline.",
      });
    }
    if (!input.payload.bodyMarkdown.trim()) {
      issues.push({
        field: "bodyMarkdown",
        severity: "error",
        code: "missing_blog_body",
        message: "Enter article content.",
      });
    }
  }

  const errors = issues.filter((issue) => issue.severity === "error");
  const blockingWarnings = issues.filter(
    (issue) =>
      issue.code === "tiktok_consent_missing" || issue.code === "channel_account_unselected",
  );

  return {
    valid: errors.length === 0,
    readyToPublish: errors.length === 0 && blockingWarnings.length === 0,
    issues,
  };
}
