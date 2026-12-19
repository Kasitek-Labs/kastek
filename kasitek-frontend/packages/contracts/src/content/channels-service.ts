import { z } from "zod";
import { ChannelAppProviderSchema, ChannelPlatformSchema } from "./platforms.js";

export const ChannelProductScopeSchema = z.object({
  product: z.enum(["agency", "growth"]),
  tenantId: z.string().min(1).max(256),
});
export type ChannelProductScope = z.infer<typeof ChannelProductScopeSchema>;

export const ProviderAppUpsertRequestSchema = z.object({
  scope: ChannelProductScopeSchema,
  provider: ChannelAppProviderSchema,
  clientId: z.string().trim().min(1).max(512),
  clientSecret: z.string().min(1).max(4096),
  callbackUrl: z.string().url().max(2048).nullable().optional(),
  enabled: z.boolean().default(true),
  metadata: z.record(z.string(), z.unknown()).nullable().optional(),
});
export type ProviderAppUpsertRequest = z.infer<typeof ProviderAppUpsertRequestSchema>;

export const ChannelOAuthStartRequestSchema = z.object({
  scope: ChannelProductScopeSchema,
  provider: ChannelAppProviderSchema,
  appTenantId: z.string().min(1).max(256).optional(),
  returnUrl: z.string().max(2048),
  actorId: z.string().max(256).optional(),
  target: z.enum(["facebook", "instagram"]).optional(),
  connectionId: z.string().min(1).max(256).optional(),
  capabilities: z.array(z.string().min(1).max(128)).optional(),
  fallbackScopes: z.string().max(1024).nullable().optional(),
  handle: z.string().max(256).optional(),
});
export type ChannelOAuthStartRequest = z.infer<typeof ChannelOAuthStartRequestSchema>;

export const ChannelOAuthStartResponseSchema = z.object({
  authorizeUrl: z.string().url().max(4096),
  state: z.string().min(1).max(512),
  provider: ChannelAppProviderSchema,
  mode: z.enum(["byoa", "kasitek_default"]),
  expiresAt: z.string().datetime(),
});
export type ChannelOAuthStartResponse = z.infer<typeof ChannelOAuthStartResponseSchema>;

export const ChannelOAuthCallbackRequestSchema = z.object({
  scope: ChannelProductScopeSchema.optional(),
  provider: ChannelAppProviderSchema,
  state: z.string().min(1).max(512),
  code: z.string().max(2048).optional(),
  error: z.string().max(512).optional(),
  errorDescription: z.string().max(2048).optional(),
  iss: z.string().max(512).optional(),
  target: z.enum(["facebook", "instagram"]).optional(),
  actorId: z.string().max(256).optional(),
});
export type ChannelOAuthCallbackRequest = z.infer<typeof ChannelOAuthCallbackRequestSchema>;

export const ChannelPublishMediaInputSchema = z.object({
  kind: z.enum(["image", "video"]),
  mimeType: z.string().min(1).max(128),
  fileName: z.string().max(255).nullable().optional(),
  url: z.string().url().max(4096),
  byteSize: z.number().int().nonnegative().optional(),
  altText: z.string().max(4000).nullable().optional(),
});
export type ChannelPublishMediaInput = z.infer<typeof ChannelPublishMediaInputSchema>;

export const ChannelPublishTargetRequestSchema = z.object({
  scope: ChannelProductScopeSchema,
  connectionId: z.string().min(1).max(256),
  platform: ChannelPlatformSchema,
  idempotencyKey: z.string().min(1).max(256),
  text: z.string().max(65000),
  media: z.array(ChannelPublishMediaInputSchema).max(20).default([]),
  scheduledFor: z.string().datetime().nullable().optional(),
  externalSourceId: z.string().min(1).max(256),
  externalSourceType: z.enum(["deliverable", "social_post", "content_item"]),
  callbackUrl: z.string().url().max(2048).nullable().optional(),
  options: z.record(z.string(), z.unknown()).optional(),
});
export type ChannelPublishTargetRequest = z.infer<typeof ChannelPublishTargetRequestSchema>;

export const ChannelPublishBatchRequestSchema = z.object({
  scope: ChannelProductScopeSchema,
  batchId: z.string().min(1).max(256).optional(),
  externalSourceId: z.string().min(1).max(256),
  externalSourceType: z.enum(["deliverable", "social_post", "content_item"]),
  scheduledFor: z.string().datetime().nullable().optional(),
  executeImmediate: z.boolean().optional(),
  targets: z.array(ChannelPublishTargetRequestSchema).min(1).max(20),
});
export type ChannelPublishBatchRequest = z.infer<typeof ChannelPublishBatchRequestSchema>;

export const ChannelPublishJobResultSchema = z.object({
  jobId: z.string().min(1).max(256),
  batchId: z.string().max(256).nullable().optional(),
  platform: ChannelPlatformSchema,
  connectionId: z.string().min(1).max(256),
  status: z.enum(["pending", "queued", "processing", "published", "failed", "canceled"]),
  scheduledFor: z.string().datetime().nullable().optional(),
  externalPostId: z.string().max(512).nullable().optional(),
  externalUrl: z.string().max(2048).nullable().optional(),
  publishedAt: z.string().datetime().nullable().optional(),
  errorCode: z.string().max(128).nullable().optional(),
  errorMessage: z.string().max(4000).nullable().optional(),
  metadata: z.record(z.string(), z.unknown()).nullable().optional(),
});
export type ChannelPublishJobResult = z.infer<typeof ChannelPublishJobResultSchema>;

export const ChannelPublishBatchResponseSchema = z.object({
  batchId: z.string().min(1).max(256),
  status: z.string().min(1).max(64),
  snapshotHash: z.string().max(128).optional(),
  jobs: z.array(ChannelPublishJobResultSchema),
});
export type ChannelPublishBatchResponse = z.infer<typeof ChannelPublishBatchResponseSchema>;

export const ChannelPreflightTargetInputSchema = z.object({
  connectionId: z.string().min(1).max(256).nullable().optional(),
  platform: ChannelPlatformSchema,
  text: z.string().max(65000),
  media: z.array(ChannelPublishMediaInputSchema).max(20).default([]),
  options: z.record(z.string(), z.unknown()).optional(),
});
export type ChannelPreflightTargetInput = z.infer<typeof ChannelPreflightTargetInputSchema>;

export const ChannelPreflightRequestSchema = z.object({
  scope: ChannelProductScopeSchema,
  externalSourceId: z.string().min(1).max(256),
  targets: z.array(ChannelPreflightTargetInputSchema).min(1).max(20),
});
export type ChannelPreflightRequest = z.infer<typeof ChannelPreflightRequestSchema>;

export const ChannelPublishJobActionRequestSchema = z.object({
  scope: ChannelProductScopeSchema,
  action: z.enum(["retry", "cancel", "run_now"]),
  actorId: z.string().max(256).optional(),
});
export type ChannelPublishJobActionRequest = z.infer<typeof ChannelPublishJobActionRequestSchema>;

export const ChannelPublishedUpdateRequestSchema = z.object({
  scope: ChannelProductScopeSchema,
  connectionId: z.string().min(1).max(256),
  platform: ChannelPlatformSchema,
  externalPostId: z.string().min(1).max(512),
  text: z.string().max(65000),
  removePhoto: z.boolean().optional(),
  metadata: z.record(z.string(), z.unknown()).nullable().optional(),
});
export type ChannelPublishedUpdateRequest = z.infer<typeof ChannelPublishedUpdateRequestSchema>;

export const ChannelPublishedDeleteRequestSchema = z.object({
  scope: ChannelProductScopeSchema,
  connectionId: z.string().min(1).max(256),
  platform: ChannelPlatformSchema,
  externalPostId: z.string().min(1).max(512),
  metadata: z.record(z.string(), z.unknown()).nullable().optional(),
});
export type ChannelPublishedDeleteRequest = z.infer<typeof ChannelPublishedDeleteRequestSchema>;

export const ChannelInsightsSyncTargetSchema = z.object({
  connectionId: z.string().min(1).max(256),
  platform: ChannelPlatformSchema,
  externalPostId: z.string().min(1).max(512),
  externalSourceId: z.string().max(256).optional(),
  metadata: z.record(z.string(), z.unknown()).nullable().optional(),
});
export type ChannelInsightsSyncTarget = z.infer<typeof ChannelInsightsSyncTargetSchema>;

export const ChannelInsightsSyncRequestSchema = z.object({
  scope: ChannelProductScopeSchema,
  targets: z.array(ChannelInsightsSyncTargetSchema).min(1).max(50),
});
export type ChannelInsightsSyncRequest = z.infer<typeof ChannelInsightsSyncRequestSchema>;

export const ChannelWebhookDeliverySchema = z.object({
  eventId: z.string().min(1).max(256),
  provider: ChannelAppProviderSchema,
  eventType: z.string().min(1).max(128),
  receivedAt: z.string().datetime(),
  payload: z.record(z.string(), z.unknown()),
});
export type ChannelWebhookDelivery = z.infer<typeof ChannelWebhookDeliverySchema>;

