import type { FastifyInstance } from "fastify";
import { ChannelWebhookDeliverySchema } from "@kasitek-labs/contracts/content";
import {
  CHANNELS_WEBHOOK_SIGNATURE_HEADER,
  verifyChannelWebhookSignature,
} from "@kasitek-labs/server-support/channels-authority";
import { canonicalJson } from "@kasitek-labs/server-support/json";
import type { CoreContext } from "../context.js";
import { transaction } from "../db.js";
import { ApiError } from "../error.js";
import { refreshActiveBatches } from "../capabilities/content-batch.js";
import { recordMeterUsage } from "../services/billing.js";
import { mapChannelJobStatusToGrowth } from "../services/channels-client.js";
import { refreshSocialPostPublishState } from "../services/social/posts.js";

function jsonObject(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

export function registerGrowthChannelWebhookRoutes(
  app: FastifyInstance,
  context: CoreContext,
): void {
  app.register(async (webhookScope) => {
    webhookScope.removeAllContentTypeParsers();
    webhookScope.addContentTypeParser(
      /^application\/(?:[a-z0-9.-]+\+)?json$/i,
      { parseAs: "string" },
      (_request, body, done) => {
        const raw = typeof body === "string" ? body : body.toString("utf8");
        try {
          done(null, { raw, parsed: JSON.parse(raw) });
        } catch {
          done(new ApiError(400, "bad_request", "Invalid JSON payload"), undefined);
        }
      },
    );

    webhookScope.post("/api/webhooks/channels", async (request) => {
      const secret = context.config.channelsWebhookSecret?.trim();
      if (!secret) {
        throw new ApiError(
          503,
          "channels_webhook_unavailable",
          "Channels webhook secret is not configured",
        );
      }
      const sigHeader = request.headers[CHANNELS_WEBHOOK_SIGNATURE_HEADER];
      const signature = typeof sigHeader === "string" ? sigHeader : "";
      const wrapper = request.body as
        | { raw?: unknown; parsed?: unknown }
        | undefined;
      if (!wrapper || typeof wrapper.raw !== "string") {
        throw new ApiError(400, "bad_request", "Request body is required");
      }
      if (!verifyChannelWebhookSignature(wrapper.raw, signature, secret)) {
        throw new ApiError(401, "unauthorized", "Invalid channels webhook signature");
      }

      const parsed = ChannelWebhookDeliverySchema.safeParse(wrapper.parsed);
      if (!parsed.success) {
        throw new ApiError(400, "bad_request", "Invalid channels webhook payload");
      }

      const delivery = parsed.data;
      const payload = jsonObject(delivery.payload);

      if (
        delivery.eventType.startsWith("publish.") &&
        payload.externalSourceType === "social_post" &&
        typeof payload.externalSourceId === "string" &&
        typeof payload.jobId === "string"
      ) {
        const channelsJobId = payload.jobId;
        const postId = payload.externalSourceId;
        const rawStatus =
          payload.status === "published" ||
          payload.status === "failed" ||
          payload.status === "processing" ||
          payload.status === "queued" ||
          payload.status === "pending" ||
          payload.status === "canceled"
            ? payload.status
            : "processing";
        const growthStatus = mapChannelJobStatusToGrowth(rawStatus);
        const externalPostId =
          typeof payload.externalPostId === "string"
            ? payload.externalPostId
            : null;
        const externalUrl =
          typeof payload.externalUrl === "string" ? payload.externalUrl : null;
        const errorMessage =
          typeof payload.errorMessage === "string" ? payload.errorMessage : null;
        const publishedAt =
          typeof payload.publishedAt === "string" &&
          !Number.isNaN(Date.parse(payload.publishedAt))
            ? new Date(payload.publishedAt)
            : growthStatus === "PUBLISHED"
              ? new Date()
              : null;

        const applied = await transaction(context.pool, async (tx) => {
          const job = (
            await tx.query<{
              id: string;
              orgId: string;
              postId: string;
              platform: string;
              status: string;
            }>(
              `SELECT id, "orgId", "postId", platform::text AS platform, status::text AS status
                 FROM "SocialPublishJob"
                WHERE "postId" = $1
                  AND (id = $2 OR metadata->>'channelsJobId' = $2 OR UPPER(platform::text) = UPPER($3))
                ORDER BY CASE WHEN id = $2 OR metadata->>'channelsJobId' = $2 THEN 0 ELSE 1 END ASC
                LIMIT 1
                FOR UPDATE`,
              [
                postId,
                channelsJobId,
                typeof payload.platform === "string" ? payload.platform : "",
              ],
            )
          ).rows[0];
          if (!job) return null;

          if (job.status === "PUBLISHED" && growthStatus !== "PUBLISHED") {
            return null;
          }

          await tx.query(
            `UPDATE "SocialPublishJob"
                SET status = $2::"SocialPublishJobStatus",
                    "externalPostId" = COALESCE($3, "externalPostId"),
                    "publishedAt" = COALESCE($4, "publishedAt"),
                    "errorMessage" = $5,
                    metadata = COALESCE(metadata, '{}'::jsonb) || $6::jsonb,
                    "updatedAt" = NOW()
              WHERE id = $1`,
            [
              job.id,
              growthStatus,
              externalPostId,
              publishedAt,
              growthStatus === "PUBLISHED" ? null : errorMessage,
              canonicalJson({
                channelsJobId,
                externalUrl,
                channelsWebhookEventId: delivery.eventId,
                channelsWebhookStatus: rawStatus,
              }),
            ],
          );

          await refreshSocialPostPublishState(tx, job.postId);
          return job;
        });

        if (applied) {
          await refreshActiveBatches(context.pool, 20);
          if (growthStatus === "PUBLISHED") {
            try {
              await recordMeterUsage(
                context.pool,
                applied.orgId,
                "social_publishes",
                1,
                "social_publish_job",
                applied.id,
                `social-publish:${applied.id}`,
              );
            } catch (error) {
              request.log.warn(
                {
                  event: "operation.failed",
                  operation: "social_publish.billing_record",
                  org_id: applied.orgId,
                  job_id: applied.id,
                  error_type: error instanceof Error ? error.name : "unknown",
                },
                "webhook publish recorded but billing usage failed",
              );
            }
          }
        }
      }

      return { received: true, eventId: delivery.eventId };
    });
  });
}
