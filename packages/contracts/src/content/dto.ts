import { z } from "zod";
import { ChannelAppProviderSchema, ChannelPlatformSchema } from "./platforms.js";
import {
  ContentMediaAttachmentSchema,
  ContentMediaKindSchema,
  ContentPayloadSchema,
  ContentStatusSchema,
  ContentTypeSchema,
} from "./schemas.js";

export const ChannelConnectionStatusSchema = z.enum(["connected", "disconnected", "needs_reauth"]);
export type ChannelConnectionStatus = z.infer<typeof ChannelConnectionStatusSchema>;

export const ChannelConnectionSummarySchema = z.object({
  id: z.string().min(1).max(256),
  platform: ChannelPlatformSchema,
  status: ChannelConnectionStatusSchema,
  displayName: z.string().min(1).max(256),
  handle: z.string().max(256).nullable().optional(),
  externalAccountId: z.string().max(256).nullable().optional(),
  avatarUrl: z.string().max(2048).nullable().optional(),
  mode: z.enum(["byoa", "kasitek_default"]).optional(),
  metadata: z.record(z.string(), z.unknown()).nullable().optional(),
  lastSyncedAt: z.string().nullable().optional(),
});
export type ChannelConnectionSummary = z.infer<typeof ChannelConnectionSummarySchema>;

export const ChannelProviderAppSummarySchema = z.object({
  id: z.string().min(1).max(256),
  provider: ChannelAppProviderSchema,
  scopeProduct: z.enum(["agency", "growth"]),
  scopeTenantId: z.string().min(1).max(256),
  clientId: z.string().min(1).max(512),
  callbackUrl: z.string().max(2048).nullable().optional(),
  enabled: z.boolean(),
  hasClientSecret: z.boolean(),
  updatedAt: z.string(),
});
export type ChannelProviderAppSummary = z.infer<typeof ChannelProviderAppSummarySchema>;

export const PublishJobStatusSchema = z.enum([
  "pending",
  "queued",
  "processing",
  "published",
  "failed",
  "canceled",
]);
export type PublishJobStatus = z.infer<typeof PublishJobStatusSchema>;

export const PublishJobSummarySchema = z.object({
  id: z.string().min(1).max(256),
  platform: ChannelPlatformSchema,
  channelConnectionId: z.string().max(256).nullable().optional(),
  status: PublishJobStatusSchema,
  scheduledFor: z.string().nullable().optional(),
  publishedAt: z.string().nullable().optional(),
  externalPostId: z.string().max(512).nullable().optional(),
  externalUrl: z.string().max(2048).nullable().optional(),
  errorMessage: z.string().max(4000).nullable().optional(),
  metadata: z.record(z.string(), z.unknown()).nullable().optional(),
});
export type PublishJobSummary = z.infer<typeof PublishJobSummarySchema>;

export const ContentItemSchema = z.object({
  id: z.string().min(1).max(256),
  title: z.string().max(500),
  type: ContentTypeSchema,
  status: ContentStatusSchema,
  channel: z.string().max(120).nullable().optional(),
  channels: z.array(ChannelPlatformSchema).default([]),
  contentGroupId: z.string().max(256).nullable().optional(),
  campaignId: z.string().max(256).nullable().optional(),
  campaignName: z.string().max(256).nullable().optional(),
  workspaceId: z.string().max(256).nullable().optional(),
  workspaceName: z.string().max(256).nullable().optional(),
  dueAt: z.string().nullable().optional(),
  publishAt: z.string().nullable().optional(),
  publishedAt: z.string().nullable().optional(),
  timezone: z.string().max(120).nullable().optional(),
  revision: z.union([z.string(), z.number()]).nullable().optional(),
  externalUrl: z.string().max(2048).nullable().optional(),
  prompt: z.string().max(32000).nullable().optional(),
  payload: ContentPayloadSchema,
  media: z.array(ContentMediaAttachmentSchema).default([]),
  publishJobs: z.array(PublishJobSummarySchema).optional(),
  metadata: z.record(z.string(), z.unknown()).nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ContentItem = z.infer<typeof ContentItemSchema>;

export const ContentDraftSchema = z.object({
  id: z.string().max(256).nullable().optional(),
  title: z.string().max(500).default(""),
  type: ContentTypeSchema,
  status: ContentStatusSchema.default("draft"),
  channels: z.array(ChannelPlatformSchema).default([]),
  channelSelections: z.partialRecord(ChannelPlatformSchema, z.string().min(1).max(256)).optional(),
  contentGroupId: z.string().max(256).nullable().optional(),
  campaignId: z.string().max(256).nullable().optional(),
  dueAt: z.string().nullable().optional(),
  publishAt: z.string().nullable().optional(),
  timezone: z.string().max(120).nullable().optional(),
  revision: z.union([z.string(), z.number()]).nullable().optional(),
  prompt: z.string().max(32000).nullable().optional(),
  payload: ContentPayloadSchema,
  media: z.array(ContentMediaAttachmentSchema).default([]),
  metadata: z.record(z.string(), z.unknown()).nullable().optional(),
});
export type ContentDraft = z.infer<typeof ContentDraftSchema>;

export const MediaAssetSummarySchema = z.object({
  id: z.string().min(1).max(256),
  kind: ContentMediaKindSchema,
  mimeType: z.string().min(1).max(128),
  fileName: z.string().max(255).nullable().optional(),
  displayName: z.string().max(240).nullable().optional(),
  url: z.string().max(2048).nullable().optional(),
  previewUrl: z.string().max(2048).nullable().optional(),
  byteSize: z.union([z.number(), z.string()]),
  width: z.number().int().nonnegative().nullable().optional(),
  height: z.number().int().nonnegative().nullable().optional(),
  durationMs: z.number().int().nonnegative().nullable().optional(),
  tags: z.array(z.string().max(64)).default([]),
  defaultAltText: z.string().max(2000).nullable().optional(),
  processingStatus: z.enum(["pending", "processing", "ready", "failed"]).default("ready"),
  scanStatus: z.enum(["pending", "clean", "rejected", "failed"]).default("clean"),
  revision: z.number().int().nonnegative().default(1),
  archivedAt: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string().optional(),
});
export type MediaAssetSummary = z.infer<typeof MediaAssetSummarySchema>;

export const ContentTemplateFieldSchema = z.object({
  key: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/),
  label: z.string().min(1).max(120),
  required: z.boolean().default(true),
  defaultValue: z.string().max(8192).optional(),
});
export type ContentTemplateField = z.infer<typeof ContentTemplateFieldSchema>;

export const ContentTemplateVariantSchema = z.object({
  platform: ChannelPlatformSchema,
  content: z.string().max(32768),
  media: z.array(ContentMediaAttachmentSchema).max(20).optional(),
});
export type ContentTemplateVariant = z.infer<typeof ContentTemplateVariantSchema>;

export const ContentTemplateSummarySchema = z.object({
  id: z.string().min(1).max(256),
  name: z.string().min(1).max(240),
  description: z.string().max(2000).nullable().optional(),
  category: z.string().max(120).nullable().optional(),
  contentType: ContentTypeSchema.default("social_post"),
  content: z.string().max(32768),
  channels: z.array(ChannelPlatformSchema).default([]),
  variants: z.array(ContentTemplateVariantSchema).default([]),
  fields: z.array(ContentTemplateFieldSchema).default([]),
  media: z.array(ContentMediaAttachmentSchema).default([]),
  revision: z.number().int().nonnegative().default(1),
  archivedAt: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ContentTemplateSummary = z.infer<typeof ContentTemplateSummarySchema>;

export const PublishPreflightTargetSchema = z.object({
  platform: ChannelPlatformSchema,
  accountName: z.string(),
  handle: z.string().nullable().optional(),
  state: z.string(),
  status: z.string(),
  reasonCode: z.string().nullable().optional(),
  message: z.string().nullable().optional(),
});
export type PublishPreflightTarget = z.infer<typeof PublishPreflightTargetSchema>;

export const PublishPreflightSummarySchema = z.object({
  itemId: z.string(),
  status: z.string(),
  snapshotHash: z.string(),
  mediaCount: z.number().int().nonnegative(),
  targets: z.array(PublishPreflightTargetSchema),
});
export type PublishPreflightSummary = z.infer<typeof PublishPreflightSummarySchema>;

export const ContentInsightMetricSchema = z.object({
  metricKey: z.string(),
  value: z.number().nullable(),
  availability: z.string(),
  observedAt: z.string(),
  previousValue: z.number().nullable().optional(),
  absoluteChange: z.number().nullable().optional(),
  percentageChange: z.number().nullable().optional(),
});
export type ContentInsightMetric = z.infer<typeof ContentInsightMetricSchema>;

export const ContentInsightsSummarySchema = z.object({
  itemId: z.string(),
  platforms: z.array(
    z.object({
      platform: ChannelPlatformSchema,
      publishedAt: z.string().nullable().optional(),
      syncStatus: z.string(),
      lastSyncAt: z.string().nullable().optional(),
      metrics: z.array(ContentInsightMetricSchema),
    }),
  ),
});
export type ContentInsightsSummary = z.infer<typeof ContentInsightsSummarySchema>;
