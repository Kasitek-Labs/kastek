import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { CoreContext } from "../context.js";
import { extractUser, resolveActiveOrgId } from "../identity/session.js";
import { requireMember } from "../services/orgs.js";
import {
  billingEnforcementEnabled,
  countAdmissionMetadata,
  recordMeterUsage,
  releaseMeterCount,
  requireCapability,
  reserveMeterCount,
} from "../services/billing.js";
import { ApiError } from "../error.js";
import * as marketing from "../services/marketing/store.js";

type Body = Record<string, unknown>;
function bodyOf(request: FastifyRequest): Body {
  const value = request.body;
  if (value === undefined || value === null) return {};
  if (typeof value !== "object" || Array.isArray(value))
    throw new ApiError(400, "bad_request", "Invalid request body");
  return value as Body;
}
function param(request: FastifyRequest, key: string): string {
  const value = (request.params as Record<string, unknown>)[key];
  if (typeof value !== "string" || !value.trim())
    throw new ApiError(400, "bad_request", `Missing ${key}`);
  return value;
}
function queryString(request: FastifyRequest, key: string): string | undefined {
  const value = (request.query as Record<string, unknown>)[key];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
function idempotencyKey(request: FastifyRequest): string | undefined {
  const value = request.headers["idempotency-key"];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
async function scope(request: FastifyRequest, context: CoreContext, write = false, manage = false) {
  const user = await extractUser(request, context);
  const org = await resolveActiveOrgId(request, context, user.id);
  const role = await requireMember(context.pool, org, user.id);
  if (write && billingEnforcementEnabled()) {
    await requireCapability(context.pool, org, "feature.content.manage");
    if (manage) await requireCapability(context.pool, org, "feature.content.publish");
  }
  return { user, org, role };
}

export function registerMarketingRoutes(
  app: FastifyInstance,
  context: CoreContext,
): void {
  // Campaigns
  app.get("/api/marketing/campaigns", async (request) => {
    const { org } = await scope(request, context);
    return {
      campaigns: await marketing.listCampaigns(context.pool, org, {
        clientId: queryString(request, "clientId"),
        status: queryString(request, "status"),
      }),
    };
  });
  app.post("/api/marketing/campaigns", async (request, reply) => {
    const { user, org, role } = await scope(request, context, true);
    const result = await marketing.createCampaign(
      context.pool,
      org,
      user.id,
      role,
      bodyOf(request),
      idempotencyKey(request),
    );
    return reply.code(201).send(result);
  });
  app.get("/api/marketing/campaigns/:id", async (request) => {
    const { org } = await scope(request, context);
    return marketing.getCampaign(context.pool, org, param(request, "id"));
  });
  app.patch("/api/marketing/campaigns/:id", async (request) => {
    const { user, org, role } = await scope(request, context, true);
    return marketing.updateCampaign(
      context.pool,
      org,
      user.id,
      role,
      param(request, "id"),
      bodyOf(request),
      marketing.parseRevisionHeader(request.headers["if-match"]),
      idempotencyKey(request),
    );
  });
  app.delete("/api/marketing/campaigns/:id", async (request) => {
    const { user, org, role } = await scope(request, context, true, true);
    return marketing.deleteCampaign(
      context.pool,
      org,
      user.id,
      role,
      param(request, "id"),
      marketing.parseRevisionHeader(request.headers["if-match"]),
    );
  });
  app.post("/api/marketing/campaigns/:id/lifecycle", async (request) => {
    const { user, org, role } = await scope(request, context, true, true);
    return marketing.lifecycleCampaign(
      context.pool,
      org,
      user.id,
      role,
      param(request, "id"),
      bodyOf(request),
      idempotencyKey(request),
    );
  });
  app.post("/api/marketing/campaigns/:id/links", async (request, reply) => {
    const { user, org, role } = await scope(request, context, true);
    const result = await marketing.linkContent(
      context.pool,
      org,
      user.id,
      role,
      param(request, "id"),
      bodyOf(request),
      idempotencyKey(request),
    );
    return reply.code(201).send(result);
  });
  app.delete("/api/marketing/campaigns/:id/links/:postId", async (request) => {
    const { user, org, role } = await scope(request, context, true);
    return marketing.unlinkContent(
      context.pool,
      org,
      user.id,
      role,
      param(request, "id"),
      param(request, "postId"),
      marketing.parseRevisionHeader(request.headers["if-match"]),
    );
  });
  app.post("/api/marketing/campaigns/:id/links/copy", async (request, reply) => {
    const { user, org, role } = await scope(request, context, true);
    const result = await marketing.copyContentToCampaign(
      context.pool,
      org,
      user.id,
      role,
      param(request, "id"),
      bodyOf(request),
    );
    return reply.code(201).send(result);
  });

  // Reviews
  app.get("/api/marketing/reviews", async (request) => {
    const { org } = await scope(request, context);
    return {
      reviews: await marketing.listReviews(context.pool, org, {
        postId: queryString(request, "postId"),
        status: queryString(request, "status"),
        clientId: queryString(request, "clientId"),
      }),
    };
  });
  app.get("/api/marketing/reviews/:id", async (request) => {
    const { org } = await scope(request, context);
    return marketing.getReview(context.pool, org, param(request, "id"));
  });
  app.post("/api/marketing/posts/:id/reviews", async (request, reply) => {
    const { user, org, role } = await scope(request, context, true);
    const result = await marketing.submitReview(
      context.pool,
      org,
      user.id,
      role,
      param(request, "id"),
      bodyOf(request),
    );
    return reply.code(201).send(result);
  });
  app.post("/api/marketing/reviews/:id/decision", async (request) => {
    const { user, org, role } = await scope(request, context, true);
    const body = bodyOf(request);
    const expected =
      body.expectedRevision != null
        ? Number(body.expectedRevision)
        : marketing.parseRevisionHeader(request.headers["if-match"]);
    return marketing.decideReview(context.pool, org, user.id, role, param(request, "id"), {
      ...body,
      expectedRevision: expected,
    });
  });

  // Contacts and audience snapshots
  app.get("/api/marketing/contacts", async (request) => {
    const { org } = await scope(request, context);
    return {
      contacts: await marketing.listContacts(context.pool, org, {
        clientId: queryString(request, "clientId"),
        list: queryString(request, "list"),
      }),
    };
  });
  app.post("/api/marketing/contacts", async (request, reply) => {
    const { user, org, role } = await scope(request, context, true);
    const result = await marketing.createContact(context.pool, org, user.id, role, bodyOf(request));
    return reply.code(201).send(result);
  });
  app.patch("/api/marketing/contacts/:id", async (request) => {
    const { user, org, role } = await scope(request, context, true);
    return marketing.updateContact(
      context.pool,
      org,
      user.id,
      role,
      param(request, "id"),
      bodyOf(request),
      marketing.parseRevisionHeader(request.headers["if-match"]),
    );
  });
  app.get("/api/marketing/audience/snapshots/:id", async (request) => {
    const { org } = await scope(request, context);
    return marketing.getAudienceSnapshot(context.pool, org, param(request, "id"));
  });
  app.post("/api/marketing/audience/snapshots", async (request, reply) => {
    const { user, org, role } = await scope(request, context, true);
    const result = await marketing.createAudienceSnapshot(
      context.pool,
      org,
      user.id,
      role,
      bodyOf(request),
    );
    return reply.code(201).send(result);
  });
  app.post("/api/marketing/audience/snapshots/:id/recheck", async (request) => {
    const { user, org, role } = await scope(request, context, true);
    return marketing.recheckAudienceSnapshot(
      context.pool,
      org,
      user.id,
      role,
      param(request, "id"),
      bodyOf(request),
    );
  });

  // Preflight, scheduling and occurrences
  app.post("/api/marketing/posts/:id/preflight", async (request) => {
    const { org } = await scope(request, context);
    return marketing.preflightPost(context.pool, org, param(request, "id"), bodyOf(request));
  });
  app.post("/api/marketing/posts/:id/schedule", async (request, reply) => {
    const { user, org, role } = await scope(request, context, true, true);
    const result = await marketing.schedulePost(
      context.pool,
      org,
      user.id,
      role,
      param(request, "id"),
      bodyOf(request),
      idempotencyKey(request),
    );
    return reply.code((result as { idempotent?: boolean }).idempotent ? 200 : 201).send(result);
  });
  app.get("/api/marketing/occurrences", async (request) => {
    const { org } = await scope(request, context);
    return {
      occurrences: await marketing.listOccurrences(context.pool, org, {
        campaignId: queryString(request, "campaignId"),
        postId: queryString(request, "postId"),
        status: queryString(request, "status"),
      }),
    };
  });
  app.get("/api/marketing/occurrences/:id", async (request) => {
    const { org } = await scope(request, context);
    return marketing.getOccurrence(context.pool, org, param(request, "id"));
  });
  app.post("/api/marketing/occurrences/:id/hold", async (request) => {
    const { user, org, role } = await scope(request, context, true, true);
    return marketing.occurrenceAction(context.pool, org, user.id, role, param(request, "id"), "hold");
  });
  app.post("/api/marketing/occurrences/:id/resume", async (request) => {
    const { user, org, role } = await scope(request, context, true, true);
    return marketing.occurrenceAction(context.pool, org, user.id, role, param(request, "id"), "resume");
  });
  app.post("/api/marketing/occurrences/:id/cancel", async (request) => {
    const { user, org, role } = await scope(request, context, true, true);
    return marketing.occurrenceAction(context.pool, org, user.id, role, param(request, "id"), "cancel");
  });
  app.post("/api/marketing/occurrences/:id/dispatch", async (request) => {
    const { user, org, role } = await scope(request, context, true, true);
    const occurrenceId = param(request, "id");
    const reservationKey = `marketing-occurrence:${occurrenceId}:${randomUUID()}`;
    const usageKey = `marketing-occurrence-publish:${occurrenceId}`;
    const metadata = {
      product: "growth",
      orgId: org,
      workspaceId: org,
      source: "marketing_occurrence",
      occurrenceId,
      fundingSource: "managed",
      chargeOwner: "growth",
    };
    const reservation = await reserveMeterCount(
      context.pool,
      org,
      "social_publishes",
      1,
      { reservationKey, usageKey, metadata },
    );
    try {
      const result = await marketing.dispatchOccurrence(
        context.pool,
        org,
        user.id,
        role,
        occurrenceId,
      );
      const occurrence = (
        result as unknown as { occurrence?: { jobs?: unknown } }
      ).occurrence;
      const jobs = Array.isArray(occurrence?.jobs) ? occurrence.jobs : [];
      const published = jobs.some(
        (job) => (job as { status?: string }).status === "PUBLISHED",
      );
      if (published) {
        const inserted = await recordMeterUsage(
          context.pool,
          org,
          "social_publishes",
          1,
          "marketing_occurrence",
          occurrenceId,
          usageKey,
          reservation
            ? countAdmissionMetadata(metadata, reservationKey)
            : metadata,
        );
        if (!inserted && reservation?.status === "pending") {
          await releaseMeterCount(
            context.pool,
            org,
            "social_publishes",
            reservationKey,
            "already_recorded",
            request.log,
          );
        }
      } else if (reservation?.status === "pending") {
        await releaseMeterCount(
          context.pool,
          org,
          "social_publishes",
          reservationKey,
          "no_provider_effect",
          request.log,
        );
      }
      return result;
    } catch (error) {
      if (reservation?.status === "pending")
        await releaseMeterCount(
          context.pool,
          org,
          "social_publishes",
          reservationKey,
          "dispatch_failed",
          request.log,
        );
      throw error;
    }
  });

  // Delivery jobs
  app.get("/api/marketing/jobs", async (request) => {
    const { org } = await scope(request, context);
    return {
      jobs: await marketing.listDeliveryJobs(context.pool, org, {
        campaignId: queryString(request, "campaignId"),
        postId: queryString(request, "postId"),
        status: queryString(request, "status"),
      }),
    };
  });
  app.post("/api/marketing/jobs/:id/retry", async (request) => {
    const { user, org, role } = await scope(request, context, true, true);
    return marketing.retryDeliveryJob(context.pool, org, user.id, role, param(request, "id"));
  });
  app.post("/api/marketing/jobs/:id/reconcile", async (request) => {
    const { user, org, role } = await scope(request, context, true, true);
    return marketing.reconcileDeliveryJob(
      context.pool,
      org,
      user.id,
      role,
      param(request, "id"),
      bodyOf(request),
    );
  });

  // Outcomes and reconciled insights
  app.get("/api/marketing/outcomes", async (request) => {
    const { org } = await scope(request, context);
    return {
      outcomes: await marketing.listOutcomes(context.pool, org, {
        campaignId: queryString(request, "campaignId"),
        postId: queryString(request, "postId"),
        from: queryString(request, "from"),
        to: queryString(request, "to"),
      }),
    };
  });
  app.post("/api/marketing/outcomes", async (request, reply) => {
    const { user, org, role } = await scope(request, context, true);
    const result = await marketing.createOutcome(context.pool, org, user.id, role, bodyOf(request));
    return reply.code(result.idempotent ? 200 : 201).send(result);
  });
  app.get("/api/marketing/insights", async (request) => {
    const { org } = await scope(request, context);
    return marketing.marketingInsights(context.pool, org, {
      campaignId: queryString(request, "campaignId"),
      postId: queryString(request, "postId"),
      from: queryString(request, "from"),
      to: queryString(request, "to"),
      timezone: queryString(request, "timezone"),
    });
  });
  app.get("/api/marketing/insights/export", async (request, reply) => {
    const { org } = await scope(request, context);
    const result = await marketing.marketingInsights(context.pool, org, {
      campaignId: queryString(request, "campaignId"),
      postId: queryString(request, "postId"),
      from: queryString(request, "from"),
      to: queryString(request, "to"),
      timezone: queryString(request, "timezone"),
    });
    const header = [
      "periodFrom",
      "periodTo",
      "timezone",
      "scopeCampaignId",
      "scopePostId",
      "postId",
      "availability",
      "stale",
      "accepted",
      "confirmedDelivery",
      "failed",
      "held",
      "unknown",
      "netRevenueMinor",
      "inferredRevenueMinor",
    ];
    const lines = [header.join(",")];
    for (const entry of Object.values(result.byPostId) as Array<Record<string, unknown>>) {
      lines.push(
        [
          result.period.from,
          result.period.to,
          result.period.timezone,
          result.scope.campaignId ?? "",
          result.scope.postId ?? "",
          entry.postId ?? "",
          entry.availability ?? "",
          String(entry.stale ?? false),
          entry.accepted ?? "",
          entry.confirmedDelivery ?? "",
          entry.failed ?? "",
          entry.held ?? "",
          entry.unknown ?? "",
          entry.netRevenueMinor ?? "",
          entry.inferredRevenueMinor ?? "",
        ]
          .map((value) => {
            const text = String(value ?? "");
            return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
          })
          .join(","),
      );
    }
    return reply
      .header("content-type", "text/csv; charset=utf-8")
      .header("content-disposition", 'attachment; filename="marketing-insights.csv"')
      .send(lines.join("\n") + "\n");
  });
}
