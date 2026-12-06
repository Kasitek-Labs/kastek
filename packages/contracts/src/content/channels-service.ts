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
  returnUrl: z.string().max(2048),
  actorId: z.string().max(256).optional(),
  target: z.enum(["facebook", "instagram"]).optional(),
});
export type ChannelOAuthStartRequest = z.infer<typeof ChannelOAuthStartRequestSchema>;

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

export const ChannelPublishJobResultSchema = z.object({
  jobId: z.string().min(1).max(256),
  platform: ChannelPlatformSchema,
  connectionId: z.string().min(1).max(256),
  status: z.enum(["pending", "queued", "processing", "published", "failed", "canceled"]),
  externalPostId: z.string().max(512).nullable().optional(),
  externalUrl: z.string().max(2048).nullable().optional(),
  publishedAt: z.string().datetime().nullable().optional(),
  errorCode: z.string().max(128).nullable().optional(),
  errorMessage: z.string().max(4000).nullable().optional(),
});
export type ChannelPublishJobResult = z.infer<typeof ChannelPublishJobResultSchema>;

export const ChannelWebhookDeliverySchema = z.object({
  eventId: z.string().min(1).max(256),
  provider: ChannelAppProviderSchema,
  eventType: z.string().min(1).max(128),
  receivedAt: z.string().datetime(),
  payload: z.record(z.string(), z.unknown()),
});
export type ChannelWebhookDelivery = z.infer<typeof ChannelWebhookDeliverySchema>;
