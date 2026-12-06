import { createId } from "@paralleldrive/cuid2";
import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  ChannelAppProviderSchema,
  ChannelPlatformSchema,
  ChannelWebhookDeliverySchema,
  type ChannelAppProvider,
  type ChannelConnectionSummary,
  type ChannelPlatform,
  type ChannelPublishJobResult,
  type ChannelPublishMediaInput,
} from "@kasitek-labs/contracts/content";
import {
  CHANNELS_WEBHOOK_SIGNATURE_HEADER,
  verifyChannelWebhookSignature,
} from "@kasitek-labs/server-support/channels-authority";
import type { ChannelsClient } from "@kasitek-labs/server-support/channels-client";
import type { TenantContext } from "../context.js";
import {
  requireAgencyRole,
  requireAgencySameOrigin,
  requireAgencySession,
} from "../agency-session.js";
import {
  agencyChannelsClient,
  agencyPublicBaseUrl,
  requireAgencyChannelsClient,
  rethrowChannelsError,
  signAgencyAssetUrl,
  verifyAgencyAssetSignature,
  workspaceAgencyPartnerId,
} from "../capabilities/channels.js";
import { agencyObjectStore, DEFAULT_S3_MEDIA_MAX_BYTES } from "../object-store.js";
import { bad, forbidden, missing, TenantError } from "../error.js";
import { WORKSPACE_READ_ROLES, access } from "./read-helpers.js";
import {
  audit,
  deliverableRow,
  deliverableView,
  ensureDeliverable,
  loadDeliverableAssetsMap,
  requireWorkspaceUser,
  WORKSPACE_EDIT_ROLES,
} from "./workspace-engagement.js";

function agencyPartnerTenantId(agencyId: string): string {
  return `agency:${agencyId}`;
}

function parseProvider(value: unknown): ChannelAppProvider {
  const parsed = ChannelAppProviderSchema.safeParse(value);
  if (!parsed.success) {
    throw bad("Invalid channel provider");
  }
  return parsed.data;
}

function parsePlatform(value: unknown): ChannelPlatform {
  const parsed = ChannelPlatformSchema.safeParse(value);
  if (!parsed.success) {
    throw bad("Invalid channel platform");
  }
  return parsed.data;
}

function requestOrigin(request: FastifyRequest): string | undefined {
  const protoHeader = request.headers["x-forwarded-proto"];
  const proto =
    typeof protoHeader === "string" && protoHeader.trim()
      ? protoHeader.split(",")[0]!.trim()
      : "http";
  const hostHeader =
    request.headers["x-kasitek-tenant-host"] ??
    request.headers["x-forwarded-host"] ??
    request.headers.host;
  if (typeof hostHeader === "string" && hostHeader.trim()) {
    return `${proto}://${hostHeader.split(",")[0]!.trim()}`;
  }
  if (typeof request.headers.origin === "string" && request.headers.origin.trim()) {
    return request.headers.origin.trim();
  }
  return undefined;
}

function jsonRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

type InsightMetrics =
  | Array<{ metricKey: string; value: number | null }>
  | Record<string, number | null>;

function insightMetricTotals(insights: {
  platforms?: Array<{ metrics?: InsightMetrics }>;
}): {
  impressions: number;
  engagements: number;
  clicks: number;
  likes: number;
  comments: number;
  shares: number;
} {
  const totals: {
    impressions: number;
    engagements: number;
    clicks: number;
    likes: number;
    comments: number;
    shares: number;
  } = {
    impressions: 0,
    engagements: 0,
    clicks: 0,
    likes: 0,
    comments: 0,
    shares: 0,
  };
  for (const platform of insights.platforms ?? []) {
    const metrics = Array.isArray(platform.metrics)
      ? platform.metrics
      : Object.entries(platform.metrics ?? {}).map(([metricKey, value]) => ({
          metricKey,
          value,
        }));
    for (const metric of metrics) {
      const value = metric.value;
      if (value === null || !Number.isFinite(value)) continue;
      const key = metric.metricKey.toLowerCase();
      if (key.includes("impression") || key === "views") totals.impressions += value;
      else if (key.includes("engagement")) totals.engagements += value;
      else if (key.includes("click")) totals.clicks += value;
      else if (key.includes("like") || key.includes("reaction")) totals.likes += value;
      else if (key.includes("comment") || key.includes("reply")) totals.comments += value;
      else if (key.includes("share") || key.includes("repost")) totals.shares += value;
    }
  }
  return totals;
}

async function recordChannelsCampaignMetrics(
  context: TenantContext,
  campaignId: string | null,
  insights: { platforms?: Array<{ metrics?: InsightMetrics }> },
): Promise<void> {
  if (!campaignId) return;
  const today = new Date().toISOString().slice(0, 10);
  const totals = insightMetricTotals(insights);
  const aggregate = {
    ...totals,
    engagements:
      totals.engagements ||
      totals.likes + totals.comments + totals.shares + totals.clicks,
    platforms: insights.platforms?.length ?? 0,
    lastSyncedAt: new Date().toISOString(),
  };
  const existing = (
    await context.pool.query(
      `SELECT id,metrics FROM workspace_campaign_metrics
        WHERE campaign_id=$1 AND source='integration' AND period_start=$2 AND period_end=$2
        LIMIT 1`,
      [campaignId, today],
    )
  ).rows[0];
  if (existing) {
    await context.pool.query(
      `UPDATE workspace_campaign_metrics SET metrics=$1::jsonb,updated_at=NOW() WHERE id=$2`,
      [JSON.stringify({ ...jsonRecord(existing.metrics), ...aggregate }), existing.id],
    );
    return;
  }
  await context.pool.query(
    `INSERT INTO workspace_campaign_metrics(id,campaign_id,period_start,period_end,source,metrics,created_at,updated_at)
     VALUES($1,$2,$3,$3,'integration',$4::jsonb,NOW(),NOW())`,
    [createId(), campaignId, today, JSON.stringify(aggregate)],
  );
}

function deliverableTextForPlatform(
  row: Record<string, unknown>,
  platform: ChannelPlatform,
): string {
  const content = jsonRecord(row.content);
  const platformPayloads = jsonRecord(content.platformPayloads);
  const override = jsonRecord(platformPayloads[platform]);
  const candidates = [
    override.text,
    override.caption,
    override.body,
    content.body,
    content.text,
    content.caption,
    row.title,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate;
    }
  }
  return "";
}

function deliverablePlatforms(
  row: Record<string, unknown>,
  requested?: unknown,
): ChannelPlatform[] {
  const result: ChannelPlatform[] = [];
  const seen = new Set<ChannelPlatform>();

  if (Array.isArray(requested) && requested.length > 0) {
    for (const item of requested) {
      const parsed = ChannelPlatformSchema.safeParse(item);
      if (!parsed.success) throw bad(`Unsupported channel platform: ${String(item)}`);
      if (!seen.has(parsed.data)) {
        seen.add(parsed.data);
        result.push(parsed.data);
      }
    }
    return result;
  }

  const content = jsonRecord(row.content);
  if (Array.isArray(content.channels)) {
    for (const item of content.channels) {
      const parsed = ChannelPlatformSchema.safeParse(item);
      if (parsed.success && !seen.has(parsed.data)) {
        seen.add(parsed.data);
        result.push(parsed.data);
      }
    }
  }

  if (result.length === 0 && typeof row.channel === "string" && row.channel.trim()) {
    const parsed = ChannelPlatformSchema.safeParse(row.channel.trim().toLowerCase());
    if (parsed.success) {
      seen.add(parsed.data);
      result.push(parsed.data);
    }
  }

  if (result.length === 0) {
    throw bad("Select at least one social channel before preflight or publishing");
  }
  return result;
}

function deliverableMediaInputs(
  context: TenantContext,
  assets: Array<Record<string, unknown>>,
  baseUrl: string,
): ChannelPublishMediaInput[] {
  const media: ChannelPublishMediaInput[] = [];
  for (const asset of assets) {
    const kind = asset.kind === "video" ? "video" : asset.kind === "image" ? "image" : null;
    if (!kind || typeof asset.id !== "string") continue;
    media.push({
      kind,
      mimeType:
        typeof asset.contentType === "string" && asset.contentType.trim()
          ? asset.contentType
          : kind === "video"
            ? "video/mp4"
            : "image/jpeg",
      fileName: typeof asset.filename === "string" ? asset.filename : null,
      url: signAgencyAssetUrl(context, asset.id, baseUrl),
      byteSize: typeof asset.byteSize === "number" ? asset.byteSize : undefined,
      altText: typeof asset.altText === "string" ? asset.altText : null,
    });
  }
  return media;
}

function resolveConnectionForPlatform(
  connections: ChannelConnectionSummary[],
  platform: ChannelPlatform,
  explicitSelections: Record<string, unknown>,
  storedSelections: Record<string, unknown>,
): ChannelConnectionSummary | undefined {
  const preferredId =
    typeof explicitSelections[platform] === "string" && explicitSelections[platform]
      ? String(explicitSelections[platform])
      : typeof storedSelections[platform] === "string" && storedSelections[platform]
        ? String(storedSelections[platform])
        : undefined;
  if (preferredId) {
    const matched = connections.find(
      (c) => c.id === preferredId && c.platform === platform,
    );
    if (matched) return matched;
  }
  return (
    connections.find((c) => c.platform === platform && c.status === "connected") ??
    connections.find((c) => c.platform === platform)
  );
}

function deriveDeliverableStatusFromJobs(
  jobs: ChannelPublishJobResult[],
  fallbackStatus: string,
): { status: string; externalUrl: string | null; publishedNow: boolean } {
  if (jobs.length === 0) {
    return { status: fallbackStatus, externalUrl: null, publishedNow: false };
  }
  const published = jobs.filter((job) => job.status === "published");
  const failed = jobs.filter((job) => job.status === "failed");
  const active = jobs.filter((job) =>
    job.status === "processing" || job.status === "queued" || job.status === "pending",
  );
  const firstExternalUrl =
    published.find((job) => typeof job.externalUrl === "string" && job.externalUrl)?.externalUrl ??
    null;

  if (active.length > 0) {
    const anyFuture = jobs.some(
      (job) =>
        (job.status === "queued" || job.status === "pending") &&
        job.scheduledFor &&
        Date.parse(job.scheduledFor) > Date.now() + 5_000,
    );
    return {
      status: jobs.some((j) => j.status === "processing")
        ? "processing"
        : anyFuture
          ? "scheduled"
          : "processing",
      externalUrl: firstExternalUrl,
      publishedNow: false,
    };
  }
  if (published.length === jobs.length) {
    return { status: "published", externalUrl: firstExternalUrl, publishedNow: true };
  }
  if (published.length > 0) {
    return { status: "published", externalUrl: firstExternalUrl, publishedNow: true };
  }
  if (failed.length > 0) {
    return { status: "failed", externalUrl: null, publishedNow: false };
  }
  return { status: fallbackStatus, externalUrl: firstExternalUrl, publishedNow: false };
}

function mergePublishJob(
  existingJobs: unknown,
  nextJob: ChannelPublishJobResult,
): ChannelPublishJobResult[] {
  const list = Array.isArray(existingJobs)
    ? (existingJobs as ChannelPublishJobResult[])
    : [];
  const idx = list.findIndex((j) => j.jobId === nextJob.jobId);
  if (idx >= 0) {
    const copy = [...list];
    copy[idx] = nextJob;
    return copy;
  }
  return [...list, nextJob];
}

function appendQueryParams(
  targetUrl: string,
  params: Record<string, string>,
): string {
  const isRelative = targetUrl.startsWith("/");
  const base = isRelative ? "http://agency.local" : undefined;
  const parsed = new URL(targetUrl, base);
  for (const [key, value] of Object.entries(params)) {
    parsed.searchParams.set(key, value);
  }
  return isRelative ? `${parsed.pathname}${parsed.search}${parsed.hash}` : parsed.toString();
}

export function registerAgencyChannelRoutes(
  app: FastifyInstance,
  context: TenantContext,
): void {
  // ---------------------------------------------------------------------------
  // Partner-level BYOA provider apps (Agency Console -> Channels)
  // ---------------------------------------------------------------------------

  app.get("/api/agency/channels/apps", async (request) => {
    const session = await requireAgencySession(request, context);
    const client = agencyChannelsClient(context);
    if (!client) {
      return { configured: false, providerApps: [] };
    }
    try {
      const providerApps = await client.listProviderApps(
        agencyPartnerTenantId(session.agency_id),
      );
      return { configured: true, providerApps };
    } catch (error) {
      rethrowChannelsError(error);
    }
  });

  app.put("/api/agency/channels/apps", async (request) => {
    requireAgencySameOrigin(request, context);
    const session = await requireAgencySession(request, context);
    requireAgencyRole(session, ["owner", "admin"]);
    const client = requireAgencyChannelsClient(context);

    const body = jsonRecord(request.body);
    const provider = parseProvider(body.provider);
    const clientId =
      typeof body.clientId === "string" ? body.clientId.trim() : "";
    const clientSecret =
      typeof body.clientSecret === "string" ? body.clientSecret.trim() : "";
    if (!clientId) throw bad("clientId is required");
    if (!clientSecret) throw bad("clientSecret is required");

    let callbackUrl: string | null = null;
    if (typeof body.callbackUrl === "string" && body.callbackUrl.trim()) {
      try {
        callbackUrl = new URL(body.callbackUrl.trim()).toString();
      } catch {
        throw bad("callbackUrl must be a valid URL");
      }
    }
    const enabled = body.enabled !== false;
    const metadata =
      body.metadata && typeof body.metadata === "object" && !Array.isArray(body.metadata)
        ? (body.metadata as Record<string, unknown>)
        : null;

    try {
      const providerApp = await client.upsertProviderApp({
        tenantId: agencyPartnerTenantId(session.agency_id),
        provider,
        clientId,
        clientSecret,
        callbackUrl,
        enabled,
        metadata,
      });
      return { providerApp };
    } catch (error) {
      rethrowChannelsError(error);
    }
  });

  app.delete<{ Params: { provider: string } }>(
    "/api/agency/channels/apps/:provider",
    async (request) => {
      requireAgencySameOrigin(request, context);
      const session = await requireAgencySession(request, context);
      requireAgencyRole(session, ["owner", "admin"]);
      const client = requireAgencyChannelsClient(context);
      const provider = parseProvider(request.params.provider);
      try {
        await client.deleteProviderApp(
          agencyPartnerTenantId(session.agency_id),
          provider,
        );
        return { deleted: true };
      } catch (error) {
        rethrowChannelsError(error);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Client workspace connected channels & OAuth
  // ---------------------------------------------------------------------------

  app.get("/api/workspace/channels", async (request) => {
    const session = await access(request, context, WORKSPACE_READ_ROLES);
    const client = agencyChannelsClient(context);
    if (!client) {
      return { configured: false, connections: [] };
    }
    const q = jsonRecord(request.query);
    const platform =
      typeof q.platform === "string" && q.platform.trim()
        ? parsePlatform(q.platform.trim())
        : undefined;
    try {
      const connections = await client.listConnections(
        session.workspace_id,
        platform,
      );
      return { configured: true, connections };
    } catch (error) {
      rethrowChannelsError(error);
    }
  });

  app.post("/api/workspace/channels/oauth/start", async (request) => {
    const { workspaceId, actor } = await requireWorkspaceUser(
      request,
      context,
      WORKSPACE_EDIT_ROLES,
    );
    const client = requireAgencyChannelsClient(context);
    const body = jsonRecord(request.body);
    const provider = parseProvider(body.provider);
    const appTenantId = await workspaceAgencyPartnerId(context, workspaceId);
    const returnUrl =
      typeof body.returnUrl === "string" && body.returnUrl.trim()
        ? body.returnUrl.trim()
        : "/settings";
    const target =
      body.target === "facebook" || body.target === "instagram"
        ? body.target
        : undefined;
    const connectionId =
      typeof body.connectionId === "string" && body.connectionId.trim()
        ? body.connectionId.trim()
        : undefined;
    const capabilities = Array.isArray(body.capabilities)
      ? body.capabilities.filter((item): item is string => typeof item === "string")
      : undefined;
    const fallbackScopes =
      typeof body.fallbackScopes === "string" ? body.fallbackScopes : undefined;
    const handle =
      typeof body.handle === "string" && body.handle.trim()
        ? body.handle.trim()
        : undefined;

    try {
      return await client.startOAuth({
        tenantId: workspaceId,
        appTenantId: appTenantId ?? undefined,
        provider,
        returnUrl,
        actorId: actor,
        target,
        connectionId,
        capabilities,
        fallbackScopes,
        handle,
      });
    } catch (error) {
      rethrowChannelsError(error);
    }
  });

  app.get<{ Params: { provider: string } }>(
    "/api/workspace/channels/oauth/:provider/callback",
    async (request, reply) => {
      reply
        .header("Cache-Control", "no-store")
        .header("Referrer-Policy", "no-referrer");
      const provider = parseProvider(request.params.provider);
      const q = jsonRecord(request.query);
      const state = typeof q.state === "string" ? q.state.trim() : "";
      if (!state) throw bad("Missing OAuth state");
      const client = requireAgencyChannelsClient(context);
      const target =
        q.target === "facebook" || q.target === "instagram" ? q.target : undefined;
      const wantsJson =
        q.format === "json" ||
        (typeof request.headers.accept === "string" &&
          request.headers.accept.includes("application/json") &&
          !request.headers.accept.includes("text/html"));

      try {
        const result = await client.completeOAuth({
          provider,
          state,
          code: typeof q.code === "string" ? q.code : undefined,
          error: typeof q.error === "string" ? q.error : undefined,
          errorDescription:
            typeof q.error_description === "string"
              ? q.error_description
              : undefined,
          iss: typeof q.iss === "string" ? q.iss : undefined,
          target,
        });
        if (wantsJson) {
          return {
            connections: result.connections,
            returnUrl: result.returnUrl,
          };
        }
        const location = appendQueryParams(result.returnUrl || "/settings", {
          channelConnected: "1",
          provider,
        });
        return reply.code(302).header("Location", location).send();
      } catch (error) {
        if (wantsJson) {
          rethrowChannelsError(error);
        }
        const message =
          error instanceof Error ? error.message : "Channel connection failed";
        const location = appendQueryParams("/settings", {
          channelError: message.slice(0, 200),
          provider,
        });
        return reply.code(302).header("Location", location).send();
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/workspace/channels/:id/disconnect",
    async (request) => {
      const { workspaceId, actor } = await requireWorkspaceUser(
        request,
        context,
        WORKSPACE_EDIT_ROLES,
      );
      const client = requireAgencyChannelsClient(context);
      try {
        const connection = await client.disconnectConnection(
          workspaceId,
          request.params.id,
        );
        await audit(
          context,
          workspaceId,
          actor,
          "channel.disconnected",
          "channel",
          request.params.id,
        );
        return { connection };
      } catch (error) {
        rethrowChannelsError(error);
      }
    },
  );

  app.delete<{ Params: { id: string } }>(
    "/api/workspace/channels/:id",
    async (request) => {
      const { workspaceId, actor } = await requireWorkspaceUser(
        request,
        context,
        WORKSPACE_EDIT_ROLES,
      );
      const client = requireAgencyChannelsClient(context);
      try {
        const connection = await client.disconnectConnection(
          workspaceId,
          request.params.id,
        );
        await audit(
          context,
          workspaceId,
          actor,
          "channel.removed",
          "channel",
          request.params.id,
        );
        return { deleted: true, connection };
      } catch (error) {
        rethrowChannelsError(error);
      }
    },
  );

  app.get<{ Params: { id: string } }>(
    "/api/workspace/channels/:id/meta-pages",
    async (request) => {
      const session = await access(request, context, WORKSPACE_READ_ROLES);
      const client = requireAgencyChannelsClient(context);
      try {
        return await client.listMetaPages(session.workspace_id, request.params.id);
      } catch (error) {
        rethrowChannelsError(error);
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/workspace/channels/:id/linkedin-page",
    async (request) => {
      const { workspaceId, actor } = await requireWorkspaceUser(
        request,
        context,
        WORKSPACE_EDIT_ROLES,
      );
      const client = requireAgencyChannelsClient(context);
      const body = jsonRecord(request.body);
      const organizationId =
        typeof body.organizationId === "string" && body.organizationId.trim()
          ? body.organizationId.trim()
          : null;
      try {
        const connection = await client.selectLinkedinPage(
          workspaceId,
          request.params.id,
          organizationId,
        );
        await audit(
          context,
          workspaceId,
          actor,
          "channel.linkedin_page_selected",
          "channel",
          request.params.id,
          { organizationId },
        );
        return { connection };
      } catch (error) {
        rethrowChannelsError(error);
      }
    },
  );

  app.get<{ Params: { id: string } }>(
    "/api/workspace/channels/:id/tiktok-creator-info",
    async (request) => {
      const session = await access(request, context, WORKSPACE_READ_ROLES);
      const client = requireAgencyChannelsClient(context);
      try {
        return await client.getTiktokCreatorInfo(
          session.workspace_id,
          request.params.id,
        );
      } catch (error) {
        rethrowChannelsError(error);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Signed public asset URL for channels worker media ingestion
  // ---------------------------------------------------------------------------

  app.get<{ Params: { id: string } }>(
    "/api/workspace/assets/:id/public",
    async (request, reply) => {
      const q = jsonRecord(request.query);
      const expires = Number(q.expires ?? "");
      const signature = typeof q.signature === "string" ? q.signature : "";
      if (!verifyAgencyAssetSignature(context, request.params.id, expires, signature)) {
        throw forbidden();
      }
      const row = (
        await context.pool.query(
          `SELECT filename, content_type, bytes, storage_key
           FROM workspace_assets
           WHERE id=$1 AND archived_at IS NULL
           LIMIT 1`,
          [request.params.id],
        )
      ).rows[0];
      if (!row) throw missing("asset not found");
      let assetBytes = row.bytes as Buffer | null;
      if (!assetBytes && row.storage_key) {
        const store = agencyObjectStore(context, DEFAULT_S3_MEDIA_MAX_BYTES);
        if (!store) throw missing("asset not found");
        assetBytes = await store.get(String(row.storage_key));
      }
      if (!assetBytes) throw missing("asset not found");
      const filename = String(row.filename).replace(/["\r\n]/g, "_");
      return reply
        .type(String(row.content_type || "application/octet-stream"))
        .header("Content-Disposition", `inline; filename="${filename}"`)
        .send(assetBytes);
    },
  );

  // ---------------------------------------------------------------------------
  // Deliverable preflight, live publish, job actions, published edits & insights
  // ---------------------------------------------------------------------------

  async function buildTargetsAndRunPreflight(
    client: ChannelsClient,
    workspaceId: string,
    row: Record<string, unknown>,
    assets: Array<Record<string, unknown>>,
    baseUrl: string,
    body: Record<string, unknown>,
  ) {
    const platforms = deliverablePlatforms(row, body.platforms);
    const connections = await client.listConnections(workspaceId);
    const explicitSelections = jsonRecord(body.channelSelections);
    const storedSelections = jsonRecord(jsonRecord(row.metadata).channelSelections);
    const content = jsonRecord(row.content);
    const contentOptions = jsonRecord(content.options);
    const platformPayloads = jsonRecord(content.platformPayloads);
    const bodyOptions = jsonRecord(body.options);
    const media = deliverableMediaInputs(context, assets, baseUrl);

    const targets = platforms.map((platform) => {
      const connection = resolveConnectionForPlatform(
        connections,
        platform,
        explicitSelections,
        storedSelections,
      );
      const override = jsonRecord(platformPayloads[platform]);
      const perPlatformOptions = {
        ...contentOptions,
        ...jsonRecord(override.options),
        ...jsonRecord(bodyOptions[platform]),
      };
      return {
        platform,
        connection,
        text: deliverableTextForPlatform(row, platform),
        media,
        options: perPlatformOptions,
      };
    });

    const preflight = await client.preflight({
      tenantId: workspaceId,
      externalSourceId: String(row.id),
      targets: targets.map((t) => ({
        connectionId: t.connection?.id ?? null,
        platform: t.platform,
        text: t.text,
        media: t.media,
        options: t.options,
      })),
    });

    return { targets, preflight, explicitSelections, storedSelections };
  }

  app.post<{ Params: { id: string } }>(
    "/api/workspace/deliverables/:id/preflight",
    async (request) => {
      const session = await access(request, context, WORKSPACE_READ_ROLES);
      const client = requireAgencyChannelsClient(context);
      const row = await ensureDeliverable(
        context,
        session.workspace_id,
        request.params.id,
      );
      const assets =
        (
          await loadDeliverableAssetsMap(context, session.workspace_id, [
            request.params.id,
          ])
        ).get(request.params.id) ?? [];
      const baseUrl = agencyPublicBaseUrl(context, requestOrigin(request));
      try {
        const { preflight } = await buildTargetsAndRunPreflight(
          client,
          session.workspace_id,
          row,
          assets,
          baseUrl,
          jsonRecord(request.body),
        );
        return { preflight };
      } catch (error) {
        rethrowChannelsError(error);
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/workspace/deliverables/:id/publish",
    async (request) => {
      const { workspaceId, actor } = await requireWorkspaceUser(
        request,
        context,
        WORKSPACE_EDIT_ROLES,
      );
      const client = requireAgencyChannelsClient(context);
      const current = await ensureDeliverable(
        context,
        workspaceId,
        request.params.id,
      );
      const assets =
        (
          await loadDeliverableAssetsMap(context, workspaceId, [
            request.params.id,
          ])
        ).get(request.params.id) ?? [];
      const body = jsonRecord(request.body);
      const baseUrl = agencyPublicBaseUrl(context, requestOrigin(request));
      const scheduledFor =
        typeof body.scheduledFor === "string" && body.scheduledFor.trim()
          ? new Date(body.scheduledFor).toISOString()
          : null;
      if (
        typeof body.scheduledFor === "string" &&
        body.scheduledFor.trim() &&
        Number.isNaN(Date.parse(body.scheduledFor))
      ) {
        throw bad("scheduledFor must be a valid ISO timestamp");
      }
      const executeImmediate =
        typeof body.executeImmediate === "boolean" ? body.executeImmediate : true;
      const force = body.force === true;

      try {
        const { targets, preflight, explicitSelections, storedSelections } =
          await buildTargetsAndRunPreflight(
            client,
            workspaceId,
            current,
            assets,
            baseUrl,
            body,
          );

        if (preflight.status === "BLOCKED" && !force) {
          const firstBlocker = preflight.targets.find(
            (target) => target.status === "BLOCKED",
          );
          throw bad(
            firstBlocker?.message ??
              "Deliverable failed publish preflight checks",
          );
        }

        const missingConnection = targets.find((t) => !t.connection);
        if (missingConnection) {
          throw bad(
            `Connect a ${missingConnection.platform} account before publishing`,
          );
        }

        const batchId = `pbat_${createId()}`;
        const callbackUrl = `${baseUrl}/api/webhooks/channels`;
        const batch = await client.publishBatch({
          tenantId: workspaceId,
          batchId,
          externalSourceId: String(current.id),
          externalSourceType: "deliverable",
          scheduledFor,
          executeImmediate,
          targets: targets.map((target) => ({
            connectionId: target.connection!.id,
            platform: target.platform,
            idempotencyKey: `${current.id}:${batchId}:${target.platform}`,
            text: target.text,
            media: target.media,
            scheduledFor,
            externalSourceId: String(current.id),
            externalSourceType: "deliverable",
            callbackUrl,
            options: target.options,
          })),
        });

        const nextSelections: Record<string, string> = {};
        for (const [k, v] of Object.entries({
          ...storedSelections,
          ...explicitSelections,
        })) {
          if (typeof v === "string" && v) nextSelections[k] = v;
        }
        for (const target of targets) {
          if (target.connection) {
            nextSelections[target.platform] = target.connection.id;
          }
        }

        const existingMetadata = jsonRecord(current.metadata);
        const derived = deriveDeliverableStatusFromJobs(
          batch.jobs,
          String(current.status),
        );
        const updatedMetadata = {
          ...existingMetadata,
          channelSelections: nextSelections,
          publishBatchId: batch.batchId,
          publishJobs: batch.jobs,
        };

        await context.pool.query(
          `UPDATE workspace_deliverables
              SET status = $1,
                  publish_at = COALESCE($2::timestamptz, publish_at),
                  published_at = CASE WHEN $3 THEN COALESCE(published_at, NOW()) ELSE published_at END,
                  external_url = COALESCE($4, external_url),
                  metadata = $5::jsonb,
                  updated_by_tenant_user_id = $6,
                  updated_at = NOW()
            WHERE workspace_id = $7 AND id = $8`,
          [
            derived.status,
            scheduledFor,
            derived.publishedNow,
            derived.externalUrl,
            JSON.stringify(updatedMetadata),
            actor,
            workspaceId,
            request.params.id,
          ],
        );

        await audit(
          context,
          workspaceId,
          actor,
          "deliverable.publish_started",
          "deliverable",
          request.params.id,
          { batchId: batch.batchId, batchStatus: batch.status },
        );

        const refreshed = await deliverableRow(
          context,
          workspaceId,
          request.params.id,
        );
        return {
          deliverable: deliverableView(refreshed ?? current, assets),
          batch,
        };
      } catch (error) {
        rethrowChannelsError(error);
      }
    },
  );

  app.post<{ Params: { id: string; jobId: string } }>(
    "/api/workspace/deliverables/:id/publish-jobs/:jobId/action",
    async (request) => {
      const { workspaceId, actor } = await requireWorkspaceUser(
        request,
        context,
        WORKSPACE_EDIT_ROLES,
      );
      const client = requireAgencyChannelsClient(context);
      const current = await ensureDeliverable(
        context,
        workspaceId,
        request.params.id,
      );
      const body = jsonRecord(request.body);
      const action = body.action;
      if (action !== "retry" && action !== "cancel" && action !== "run_now") {
        throw bad("action must be retry, cancel, or run_now");
      }

      try {
        const job = await client.actOnJob(
          workspaceId,
          request.params.jobId,
          action,
          actor,
        );
        const existingMetadata = jsonRecord(current.metadata);
        const mergedJobs = mergePublishJob(existingMetadata.publishJobs, job);
        const derived = deriveDeliverableStatusFromJobs(
          mergedJobs,
          String(current.status),
        );
        const updatedMetadata = {
          ...existingMetadata,
          publishJobs: mergedJobs,
        };
        await context.pool.query(
          `UPDATE workspace_deliverables
              SET status = $1,
                  published_at = CASE WHEN $2 THEN COALESCE(published_at, NOW()) ELSE published_at END,
                  external_url = COALESCE($3, external_url),
                  metadata = $4::jsonb,
                  updated_by_tenant_user_id = $5,
                  updated_at = NOW()
            WHERE workspace_id = $6 AND id = $7`,
          [
            derived.status,
            derived.publishedNow,
            derived.externalUrl,
            JSON.stringify(updatedMetadata),
            actor,
            workspaceId,
            request.params.id,
          ],
        );

        await audit(
          context,
          workspaceId,
          actor,
          `deliverable.publish_job_${action}`,
          "deliverable",
          request.params.id,
          { jobId: request.params.jobId, status: job.status },
        );

        const refreshed = await deliverableRow(
          context,
          workspaceId,
          request.params.id,
        );
        const assets =
          (
            await loadDeliverableAssetsMap(context, workspaceId, [
              request.params.id,
            ])
          ).get(request.params.id) ?? [];
        return {
          deliverable: deliverableView(refreshed ?? current, assets),
          job,
        };
      } catch (error) {
        rethrowChannelsError(error);
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/workspace/deliverables/:id/published/update",
    async (request) => {
      const { workspaceId, actor } = await requireWorkspaceUser(
        request,
        context,
        WORKSPACE_EDIT_ROLES,
      );
      const client = requireAgencyChannelsClient(context);
      const current = await ensureDeliverable(
        context,
        workspaceId,
        request.params.id,
      );
      const body = jsonRecord(request.body);
      const platform = parsePlatform(body.platform ?? "facebook");
      const text = typeof body.text === "string" ? body.text : "";
      if (!text.trim()) throw bad("text is required");

      const metadata = jsonRecord(current.metadata);
      const jobs = Array.isArray(metadata.publishJobs)
        ? (metadata.publishJobs as ChannelPublishJobResult[])
        : [];
      const matchingJob = jobs.find(
        (j) =>
          j.platform === platform &&
          j.status === "published" &&
          typeof j.externalPostId === "string" &&
          j.externalPostId.length > 0,
      );

      const connectionId =
        typeof body.connectionId === "string" && body.connectionId.trim()
          ? body.connectionId.trim()
          : matchingJob?.connectionId;
      const externalPostId =
        typeof body.externalPostId === "string" && body.externalPostId.trim()
          ? body.externalPostId.trim()
          : matchingJob?.externalPostId ?? undefined;

      if (!connectionId || !externalPostId) {
        throw bad(
          `No published ${platform} target post found on this deliverable`,
        );
      }

      try {
        const result = await client.updatePublishedPost({
          tenantId: workspaceId,
          connectionId,
          platform,
          externalPostId,
          text,
          removePhoto: body.removePhoto === true,
          metadata: matchingJob?.metadata ?? null,
        });

        const nextContent = { ...jsonRecord(current.content) };
        const platformPayloads = { ...jsonRecord(nextContent.platformPayloads) };
        platformPayloads[platform] = {
          ...jsonRecord(platformPayloads[platform]),
          text,
        };
        nextContent.platformPayloads = platformPayloads;

        await context.pool.query(
          `UPDATE workspace_deliverables
              SET content = $1::jsonb,
                  updated_by_tenant_user_id = $2,
                  updated_at = NOW()
            WHERE workspace_id = $3 AND id = $4`,
          [
            JSON.stringify(nextContent),
            actor,
            workspaceId,
            request.params.id,
          ],
        );

        await audit(
          context,
          workspaceId,
          actor,
          "deliverable.published_updated",
          "deliverable",
          request.params.id,
          { platform, externalPostId: result.externalPostId },
        );

        const refreshed = await deliverableRow(
          context,
          workspaceId,
          request.params.id,
        );
        const assets =
          (
            await loadDeliverableAssetsMap(context, workspaceId, [
              request.params.id,
            ])
          ).get(request.params.id) ?? [];
        return {
          ...result,
          deliverable: deliverableView(refreshed ?? current, assets),
        };
      } catch (error) {
        rethrowChannelsError(error);
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/workspace/deliverables/:id/published/delete",
    async (request) => {
      const { workspaceId, actor } = await requireWorkspaceUser(
        request,
        context,
        WORKSPACE_EDIT_ROLES,
      );
      const client = requireAgencyChannelsClient(context);
      const current = await ensureDeliverable(
        context,
        workspaceId,
        request.params.id,
      );
      const body = jsonRecord(request.body);
      const requestedPlatform = body.platform
        ? parsePlatform(body.platform)
        : undefined;
      const metadata = jsonRecord(current.metadata);
      const jobs = Array.isArray(metadata.publishJobs)
        ? (metadata.publishJobs as ChannelPublishJobResult[])
        : [];
      const targets = jobs.filter(
        (j) =>
          j.status === "published" &&
          typeof j.externalPostId === "string" &&
          j.externalPostId.length > 0 &&
          (!requestedPlatform || j.platform === requestedPlatform),
      );
      if (targets.length === 0) {
        throw bad("No published target posts found to delete");
      }

      try {
        const results: Array<{
          platform: ChannelPlatform;
          deleted: boolean;
          externalPostId: string;
        }> = [];
        let nextJobs = [...jobs];
        for (const target of targets) {
          const res = await client.deletePublishedPost({
            tenantId: workspaceId,
            connectionId: target.connectionId,
            platform: target.platform,
            externalPostId: target.externalPostId!,
            metadata: target.metadata ?? null,
          });
          results.push({ platform: target.platform, ...res });
          nextJobs = nextJobs.map((j) =>
            j.jobId === target.jobId ? { ...j, status: "canceled" } : j,
          );
        }

        const anyRemainingPublished = nextJobs.some(
          (j) => j.status === "published",
        );
        await context.pool.query(
          `UPDATE workspace_deliverables
              SET status = $1,
                  metadata = $2::jsonb,
                  updated_by_tenant_user_id = $3,
                  updated_at = NOW()
            WHERE workspace_id = $4 AND id = $5`,
          [
            anyRemainingPublished ? "published" : "draft",
            JSON.stringify({ ...metadata, publishJobs: nextJobs }),
            actor,
            workspaceId,
            request.params.id,
          ],
        );

        await audit(
          context,
          workspaceId,
          actor,
          "deliverable.published_deleted",
          "deliverable",
          request.params.id,
          { count: results.length, platform: requestedPlatform ?? "all" },
        );

        const refreshed = await deliverableRow(
          context,
          workspaceId,
          request.params.id,
        );
        const assets =
          (
            await loadDeliverableAssetsMap(context, workspaceId, [
              request.params.id,
            ])
          ).get(request.params.id) ?? [];
        return {
          deleted: true,
          results,
          deliverable: deliverableView(refreshed ?? current, assets),
        };
      } catch (error) {
        rethrowChannelsError(error);
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/workspace/deliverables/:id/insights/sync",
    async (request) => {
      const { workspaceId, actor } = await requireWorkspaceUser(
        request,
        context,
        WORKSPACE_EDIT_ROLES,
      );
      const client = requireAgencyChannelsClient(context);
      const current = await ensureDeliverable(
        context,
        workspaceId,
        request.params.id,
      );
      const metadata = jsonRecord(current.metadata);
      const jobs = Array.isArray(metadata.publishJobs)
        ? (metadata.publishJobs as ChannelPublishJobResult[])
        : [];
      const targets = jobs
        .filter(
          (j) =>
            j.status === "published" &&
            typeof j.externalPostId === "string" &&
            j.externalPostId.length > 0,
        )
        .map((j) => ({
          connectionId: j.connectionId,
          platform: j.platform,
          externalPostId: j.externalPostId!,
          externalSourceId: String(current.id),
          metadata: j.metadata ?? null,
        }));

      if (targets.length === 0) {
        return {
          results: [],
          insights: metadata.insights ?? {
            externalSourceId: request.params.id,
            totalImpressions: 0,
            totalEngagements: 0,
            platforms: [],
          },
        };
      }

      try {
        const synced = await client.syncInsights({
          tenantId: workspaceId,
          targets,
        });
        const insights = await client.listInsights(
          workspaceId,
          request.params.id,
        );
        await context.pool.query(
          `UPDATE workspace_deliverables
              SET metadata = $1::jsonb,
                  updated_by_tenant_user_id = $2,
                  updated_at = NOW()
            WHERE workspace_id = $3 AND id = $4`,
          [
            JSON.stringify({ ...metadata, insights }),
            actor,
            workspaceId,
            request.params.id,
          ],
        );
        await recordChannelsCampaignMetrics(
          context,
          (current.campaign_id as string | null) ?? null,
          insights,
        );
        return { results: synced.results, insights };
      } catch (error) {
        rethrowChannelsError(error);
      }
    },
  );

  app.get<{ Params: { id: string } }>(
    "/api/workspace/deliverables/:id/insights",
    async (request) => {
      const session = await access(request, context, WORKSPACE_READ_ROLES);
      const row = await ensureDeliverable(
        context,
        session.workspace_id,
        request.params.id,
      );
      const client = agencyChannelsClient(context);
      if (!client) {
        const cached = jsonRecord(row.metadata).insights;
        return {
          insights: cached ?? {
            externalSourceId: request.params.id,
            totalImpressions: 0,
            totalEngagements: 0,
            platforms: [],
          },
        };
      }
      try {
        const insights = await client.listInsights(
          session.workspace_id,
          request.params.id,
        );
        return { insights };
      } catch (error) {
        rethrowChannelsError(error);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Signed webhook callback from services/channels
  // ---------------------------------------------------------------------------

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
          done(new TenantError(400, "Invalid JSON payload"), undefined);
        }
      },
    );

    webhookScope.post("/api/webhooks/channels", async (request) => {
      const webhookSecret = context.config.channels_webhook_secret;
      if (!webhookSecret) {
        throw new TenantError(503, "Channels webhook secret is not configured");
      }
      const sigHeader = request.headers[CHANNELS_WEBHOOK_SIGNATURE_HEADER];
      const signature = typeof sigHeader === "string" ? sigHeader : "";
      const bodyWrapper = request.body as
        | { raw: string; parsed: unknown }
        | undefined;
      if (!bodyWrapper || typeof bodyWrapper.raw !== "string") {
        throw bad("Request body is required");
      }
      if (
        !verifyChannelWebhookSignature(bodyWrapper.raw, signature, webhookSecret)
      ) {
        throw new TenantError(401, "Invalid channels webhook signature");
      }

      const parsed = ChannelWebhookDeliverySchema.safeParse(bodyWrapper.parsed);
      if (!parsed.success) {
        throw bad("Invalid webhook delivery payload");
      }
      const delivery = parsed.data;
      const payload = jsonRecord(delivery.payload);

      if (
        delivery.eventType.startsWith("publish.") &&
        payload.externalSourceType === "deliverable" &&
        typeof payload.externalSourceId === "string" &&
        typeof payload.jobId === "string"
      ) {
        const row = (
          await context.pool.query(
            `SELECT * FROM workspace_deliverables WHERE id=$1 LIMIT 1`,
            [payload.externalSourceId],
          )
        ).rows[0];
        if (row) {
          const jobUpdate: ChannelPublishJobResult = {
            jobId: String(payload.jobId),
            batchId:
              typeof payload.batchId === "string" ? payload.batchId : null,
            platform: parsePlatform(payload.platform),
            connectionId: String(payload.connectionId ?? ""),
            status:
              payload.status === "published" ||
              payload.status === "failed" ||
              payload.status === "processing" ||
              payload.status === "queued" ||
              payload.status === "pending" ||
              payload.status === "canceled"
                ? payload.status
                : "processing",
            externalPostId:
              typeof payload.externalPostId === "string"
                ? payload.externalPostId
                : null,
            externalUrl:
              typeof payload.externalUrl === "string"
                ? payload.externalUrl
                : null,
            publishedAt:
              typeof payload.publishedAt === "string"
                ? payload.publishedAt
                : null,
            errorCode:
              typeof payload.errorCode === "string" ? payload.errorCode : null,
            errorMessage:
              typeof payload.errorMessage === "string"
                ? payload.errorMessage
                : null,
          };
          const metadata = jsonRecord(row.metadata);
          const mergedJobs = mergePublishJob(metadata.publishJobs, jobUpdate);
          const derived = deriveDeliverableStatusFromJobs(
            mergedJobs,
            String(row.status),
          );
          await context.pool.query(
            `UPDATE workspace_deliverables
                SET status = $1,
                    published_at = CASE WHEN $2 THEN COALESCE(published_at, COALESCE($3::timestamptz, NOW())) ELSE published_at END,
                    external_url = COALESCE($4, external_url),
                    metadata = $5::jsonb,
                    updated_at = NOW()
              WHERE id = $6`,
            [
              derived.status,
              derived.publishedNow,
              jobUpdate.publishedAt,
              derived.externalUrl,
              JSON.stringify({ ...metadata, publishJobs: mergedJobs }),
              row.id,
            ],
          );
        }
      }

      return { received: true, eventId: delivery.eventId };
    });
  });
}
