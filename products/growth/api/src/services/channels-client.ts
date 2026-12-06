import type { Pool } from "pg";
import {
  ChannelAppProviderSchema,
  ChannelPlatformSchema,
  type ChannelAppProvider,
  type ChannelConnectionStatus,
  type ChannelConnectionSummary,
  type ChannelPlatform,
  type ChannelPublishJobResult,
} from "@kasitek-labs/contracts/content";
import {
  ChannelsClient,
  ChannelsRequestError,
} from "@kasitek-labs/server-support/channels-client";
import { canonicalJson } from "@kasitek-labs/server-support/json";
import type { CoreConfig } from "../config.js";
import { ApiError } from "../error.js";
import { syncOrgConnections } from "./connections.js";
import { mergeChannelMetadataWithCapabilities } from "./social/channels.js";

export function growthChannelsClient(config: CoreConfig): ChannelsClient | null {
  const url = config.channelsServiceUrl?.trim();
  const secret = config.channelsServiceSecret?.trim();
  if (!url || !secret || Buffer.byteLength(secret) < 32) {
    return null;
  }
  return new ChannelsClient({
    url,
    secret,
    product: "growth",
  });
}

export function requireGrowthChannelsClient(config: CoreConfig): ChannelsClient {
  const client = growthChannelsClient(config);
  if (!client) {
    throw new ApiError(
      503,
      "channels_service_unavailable",
      "Channels service is not configured",
    );
  }
  return client;
}

export function rethrowGrowthChannelsError(error: unknown): never {
  if (error instanceof ChannelsRequestError) {
    throw new ApiError(
      error.status,
      error.code ?? "channels_request_failed",
      error.message,
    );
  }
  if (error instanceof ApiError) throw error;
  throw new ApiError(
    502,
    "channels_service_unavailable",
    error instanceof Error ? error.message : "Channels service request failed",
  );
}

export function channelsWebhookCallbackUrl(config: CoreConfig): string {
  return `${config.publicApiUrl.replace(/\/+$/, "")}/api/webhooks/channels`;
}

export function toChannelsPlatform(platform: string): ChannelPlatform {
  return ChannelPlatformSchema.parse(platform.trim().toLowerCase());
}

export function toChannelsAppProvider(provider: string): ChannelAppProvider {
  return ChannelAppProviderSchema.parse(provider.trim().toLowerCase());
}

export function fromChannelsPlatform(platform: ChannelPlatform): string {
  return platform.toUpperCase();
}

export function fromChannelsConnectionStatus(
  status: ChannelConnectionStatus,
): "CONNECTED" | "DISCONNECTED" | "NEEDS_REAUTH" {
  switch (status) {
    case "connected":
      return "CONNECTED";
    case "needs_reauth":
      return "NEEDS_REAUTH";
    case "disconnected":
    default:
      return "DISCONNECTED";
  }
}

export function extractChannelsConnectionId(
  channelId: string,
  metadata: unknown,
): string {
  if (metadata && typeof metadata === "object" && !Array.isArray(metadata)) {
    const id = (metadata as Record<string, unknown>).channelsConnectionId;
    if (typeof id === "string" && id.trim()) {
      return id.trim();
    }
  }
  return channelId;
}

export async function resolveGrowthChannelsConnectionId(
  pool: Pool,
  orgId: string,
  localChannelId: string | null,
): Promise<string | null> {
  if (!localChannelId) return null;
  const row = (
    await pool.query<{ id: string; metadata: unknown }>(
      `SELECT id, metadata FROM "SocialChannelConnection" WHERE id = $1 AND "orgId" = $2 LIMIT 1`,
      [localChannelId, orgId],
    )
  ).rows[0];
  if (!row) return localChannelId;
  return extractChannelsConnectionId(row.id, row.metadata);
}

/**
 * Mirrors channel summaries owned by services/channels into Growth's
 * SocialChannelConnection projection so ExternalConnection, Inbox, Agent Channel Links,
 * and SocialPost foreign keys stay intact while credentials stay strictly in services/channels.
 */
export async function syncChannelSummariesToGrowthDb(
  pool: Pool,
  orgId: string,
  fallbackUserId: string,
  summaries: ChannelConnectionSummary[],
): Promise<string[]> {
  const ids: string[] = [];
  for (const summary of summaries) {
    const upperPlatform = fromChannelsPlatform(summary.platform);
    const status = fromChannelsConnectionStatus(summary.status);
    const meta = mergeChannelMetadataWithCapabilities(upperPlatform, {
      ...(summary.metadata ?? {}),
      channelsConnectionId: summary.id,
      mode: summary.mode,
      avatarUrl: summary.avatarUrl ?? null,
      managedByChannelsService: true,
    });

    const existing = summary.externalAccountId
      ? (
          await pool.query<{ id: string }>(
            `SELECT id FROM "SocialChannelConnection"
              WHERE "orgId" = $1
                AND (id = $2 OR (platform = $3::"SocialPlatform" AND "externalAccountId" = $4))
              LIMIT 1`,
            [orgId, summary.id, upperPlatform, summary.externalAccountId],
          )
        ).rows[0]
      : (
          await pool.query<{ id: string }>(
            `SELECT id FROM "SocialChannelConnection"
              WHERE "orgId" = $1 AND id = $2
              LIMIT 1`,
            [orgId, summary.id],
          )
        ).rows[0];

    if (existing) {
      await pool.query(
        `UPDATE "SocialChannelConnection"
            SET status = $2::"SocialChannelStatus",
                "displayName" = $3,
                handle = $4,
                "externalAccountId" = COALESCE($5, "externalAccountId"),
                "accessToken" = NULL,
                "refreshToken" = NULL,
                metadata = COALESCE(metadata, '{}'::jsonb) || $6::jsonb,
                "lastSyncedAt" = NOW(),
                "updatedAt" = NOW()
          WHERE id = $1 AND "orgId" = $7`,
        [
          existing.id,
          status,
          summary.displayName,
          summary.handle ?? null,
          summary.externalAccountId ?? null,
          canonicalJson(meta),
          orgId,
        ],
      );
      ids.push(existing.id);
    } else {
      await pool.query(
        `INSERT INTO "SocialChannelConnection" (
           id, "userId", "orgId", platform, status, "displayName", handle,
           "externalAccountId", "accessToken", "refreshToken", metadata,
           "lastSyncedAt", "createdAt", "updatedAt"
         ) VALUES (
           $1, $2, $3, $4::"SocialPlatform", $5::"SocialChannelStatus", $6, $7,
           $8, NULL, NULL, $9::jsonb, NOW(), NOW(), NOW()
         )
         ON CONFLICT ("orgId", platform, "externalAccountId") DO UPDATE SET
           status = EXCLUDED.status,
           "displayName" = EXCLUDED."displayName",
           handle = EXCLUDED.handle,
           "accessToken" = NULL,
           "refreshToken" = NULL,
           metadata = COALESCE("SocialChannelConnection".metadata, '{}'::jsonb) || EXCLUDED.metadata,
           "lastSyncedAt" = NOW(),
           "updatedAt" = NOW()`,
        [
          summary.id,
          fallbackUserId,
          orgId,
          upperPlatform,
          status,
          summary.displayName,
          summary.handle ?? null,
          summary.externalAccountId ?? null,
          canonicalJson(meta),
        ],
      );
      ids.push(summary.id);
    }
  }
  await syncOrgConnections(pool, orgId);
  return ids;
}

export function mapChannelJobStatusToGrowth(
  status: ChannelPublishJobResult["status"],
): "PENDING" | "QUEUED" | "PROCESSING" | "PUBLISHED" | "FAILED" | "CANCELED" {
  switch (status) {
    case "pending":
      return "PENDING";
    case "queued":
      return "QUEUED";
    case "processing":
      return "PROCESSING";
    case "published":
      return "PUBLISHED";
    case "failed":
      return "FAILED";
    case "canceled":
      return "CANCELED";
  }
}
