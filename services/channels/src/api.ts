import Fastify, { type FastifyInstance } from "fastify";
import type { Pool } from "pg";
import {
  ChannelAppProviderSchema,
  ChannelInsightsSyncRequestSchema,
  ChannelOAuthCallbackRequestSchema,
  ChannelOAuthStartRequestSchema,
  ChannelPlatformSchema,
  ChannelPreflightRequestSchema,
  ChannelProductScopeSchema,
  ChannelPublishBatchRequestSchema,
  ChannelPublishJobActionRequestSchema,
  ChannelPublishTargetRequestSchema,
  ChannelPublishedDeleteRequestSchema,
  ChannelPublishedUpdateRequestSchema,
  ProviderAppUpsertRequestSchema,
  type ChannelProductScope,
} from "@kasitek-labs/contracts/content";
import type { BlueskyTransport, HttpFetch } from "@kasitek-labs/channel-providers";
import { requireProductAuthority, type RawBodyRequest } from "./auth.js";
import type { ChannelsConfig } from "./config.js";
import {
  disconnectConnection,
  getConnection,
  getTiktokCreatorInfo,
  listConnections,
  listMetaPagesForConnection,
  selectLinkedinPageForConnection,
  upsertConnection,
} from "./connections.js";
import { listInsightsForSource, syncInsights } from "./insights.js";
import { completeOAuthCallback, startOAuthFlow } from "./oauth.js";
import {
  deleteProviderApp,
  listProviderApps,
  upsertProviderApp,
} from "./provider-apps.js";
import {
  actOnPublishJob,
  deletePublishedPost,
  enqueuePublishBatch,
  enqueuePublishTarget,
  getPublishJob,
  runPreflight,
  updatePublishedPost,
} from "./publishing.js";
import {
  dispatchWebhookEvent,
  recordWebhookEvent,
  verifyIncomingProviderWebhook,
} from "./webhooks.js";
import { bad, HttpError, jsonObject, unauthorized } from "./util.js";

export interface ChannelsApiDeps {
  fetch?: HttpFetch;
  blueskyTransport?: BlueskyTransport;
  sleep?: (ms: number) => Promise<void>;
}

function isZodError(error: unknown): error is Error & { issues: Array<{ message?: string }> } {
  return (
    error instanceof Error &&
    error.name === "ZodError" &&
    "issues" in error &&
    Array.isArray((error as { issues?: unknown }).issues)
  );
}

export async function buildApi(
  pool: Pool,
  config: ChannelsConfig,
  deps: ChannelsApiDeps = {},
): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      serializers: {
        req(request) {
          return {
            method: request.method,
            url: request.url?.split("?")[0],
          };
        },
      },
      redact: [
        "req.headers.authorization",
        "req.headers.cookie",
        "req.headers.x-kasitek-channels-authority",
        "req.headers.x-hub-signature-256",
      ],
    },
    bodyLimit: 524_288,
    trustProxy: false,
  });

  app.setErrorHandler((error, request, reply) => {
    if (isZodError(error)) {
      reply.code(400).send({
        error: error.issues.map((i) => i.message ?? "Invalid field").join("; ") || "Validation failed",
        code: "bad_request",
      });
      return;
    }
    const status =
      error instanceof HttpError
        ? error.statusCode
        : (error as { statusCode?: number; status?: number }).statusCode ??
          (error as { status?: number }).status ??
          500;
    const code =
      error instanceof HttpError
        ? error.code
        : error && typeof error === "object" && "code" in error && typeof error.code === "string"
          ? error.code
          : status >= 500
            ? "internal_error"
            : "bad_request";
    if (status >= 500) {
      request.log.error(
        { event: "request.failed", route: request.url.split("?")[0], status, code },
        error instanceof Error ? error.message : "unknown",
      );
    }
    reply.code(status).send({
      error:
        status >= 500
          ? "Channels service unavailable"
          : error instanceof Error
            ? error.message
            : "Request failed",
      code,
    });
  });

  app.addContentTypeParser(
    "application/json",
    { parseAs: "string", bodyLimit: 524_288 },
    (request, body, done) => {
      const raw = String(body);
      (request as RawBodyRequest).rawBody = raw;
      try {
        done(null, raw ? JSON.parse(raw) : {});
      } catch {
        done(new HttpError(400, "Invalid JSON", "bad_request"), undefined);
      }
    },
  );

  function assertScopeMatchesAuthority(
    authorityProduct: "agency" | "growth",
    scope: ChannelProductScope,
  ): ChannelProductScope {
    if (scope.product !== authorityProduct) {
      bad("Request scope product does not match channels authority");
    }
    return scope;
  }

  function queryScope(
    request: RawBodyRequest,
    authorityProduct: "agency" | "growth",
  ): ChannelProductScope {
    const query = jsonObject(request.query);
    const parsed = ChannelProductScopeSchema.parse({
      product: query.product ?? authorityProduct,
      tenantId: query.tenantId,
    });
    return assertScopeMatchesAuthority(authorityProduct, parsed);
  }

  app.get("/health", async () => {
    await pool.query("SELECT 1");
    return { ok: true, service: "kasitek-channels" };
  });

  // ---------------------------------------------------------------------------
  // Internal Provider Apps (BYOA)
  // ---------------------------------------------------------------------------

  app.get("/internal/provider-apps", async (request: RawBodyRequest) => {
    const auth = await requireProductAuthority(request, pool, config);
    const scope = queryScope(request, auth.product);
    const providerApps = await listProviderApps(pool, scope);
    return { providerApps };
  });

  app.put("/internal/provider-apps", async (request: RawBodyRequest) => {
    const auth = await requireProductAuthority(request, pool, config);
    const body = ProviderAppUpsertRequestSchema.parse(request.body);
    assertScopeMatchesAuthority(auth.product, body.scope);
    return upsertProviderApp(pool, config, body);
  });

  app.delete("/internal/provider-apps/:provider", async (request: RawBodyRequest) => {
    const auth = await requireProductAuthority(request, pool, config);
    const scope = queryScope(request, auth.product);
    const provider = ChannelAppProviderSchema.parse(
      (request.params as { provider: string }).provider,
    );
    const deleted = await deleteProviderApp(pool, scope, provider);
    return { deleted };
  });

  // ---------------------------------------------------------------------------
  // Internal Connections
  // ---------------------------------------------------------------------------

  app.get("/internal/connections", async (request: RawBodyRequest) => {
    const auth = await requireProductAuthority(request, pool, config);
    const scope = queryScope(request, auth.product);
    const rawPlatform = jsonObject(request.query).platform;
    const platform =
      typeof rawPlatform === "string" && rawPlatform
        ? ChannelPlatformSchema.parse(rawPlatform)
        : undefined;
    const connections = await listConnections(pool, scope, platform);
    return { connections };
  });

  app.get("/internal/connections/:id", async (request: RawBodyRequest) => {
    const auth = await requireProductAuthority(request, pool, config);
    const scope = queryScope(request, auth.product);
    const { id } = request.params as { id: string };
    return getConnection(pool, scope, id);
  });

  app.post("/internal/connections", async (request: RawBodyRequest) => {
    const auth = await requireProductAuthority(request, pool, config);
    const body = jsonObject(request.body);
    const scope = assertScopeMatchesAuthority(
      auth.product,
      ChannelProductScopeSchema.parse(body.scope),
    );
    const platform = ChannelPlatformSchema.parse(body.platform);
    const displayName =
      typeof body.displayName === "string" && body.displayName.trim()
        ? body.displayName.trim()
        : bad("displayName is required");
    return upsertConnection(pool, config, {
      id: typeof body.id === "string" ? body.id : undefined,
      scope,
      platform,
      appProvider:
        typeof body.appProvider === "string"
          ? ChannelAppProviderSchema.parse(body.appProvider)
          : undefined,
      mode:
        body.mode === "kasitek_default" || body.mode === "byoa" ? body.mode : "byoa",
      status:
        body.status === "connected" ||
        body.status === "disconnected" ||
        body.status === "needs_reauth"
          ? body.status
          : "connected",
      displayName,
      handle: typeof body.handle === "string" ? body.handle : null,
      externalAccountId:
        typeof body.externalAccountId === "string" ? body.externalAccountId : null,
      avatarUrl: typeof body.avatarUrl === "string" ? body.avatarUrl : null,
      accessToken: typeof body.accessToken === "string" ? body.accessToken : null,
      refreshToken: typeof body.refreshToken === "string" ? body.refreshToken : null,
      tokenExpiresAt: typeof body.tokenExpiresAt === "string" ? body.tokenExpiresAt : null,
      scopes: Array.isArray(body.scopes)
        ? body.scopes.filter((v): v is string => typeof v === "string")
        : [],
      grantedCapabilities: Array.isArray(body.grantedCapabilities)
        ? body.grantedCapabilities.filter((v): v is string => typeof v === "string")
        : [],
      metadata:
        body.metadata && typeof body.metadata === "object" && !Array.isArray(body.metadata)
          ? (body.metadata as Record<string, unknown>)
          : {},
    });
  });

  app.post("/internal/connections/:id/disconnect", async (request: RawBodyRequest) => {
    const auth = await requireProductAuthority(request, pool, config);
    const body = jsonObject(request.body);
    const scope = assertScopeMatchesAuthority(
      auth.product,
      ChannelProductScopeSchema.parse(body.scope),
    );
    const { id } = request.params as { id: string };
    return disconnectConnection(pool, scope, id);
  });

  app.get(
    "/internal/connections/:id/tiktok-creator-info",
    async (request: RawBodyRequest) => {
      const auth = await requireProductAuthority(request, pool, config);
      const scope = queryScope(request, auth.product);
      const { id } = request.params as { id: string };
      return getTiktokCreatorInfo(pool, config, scope, id, deps.fetch);
    },
  );

  app.get("/internal/connections/:id/meta-pages", async (request: RawBodyRequest) => {
    const auth = await requireProductAuthority(request, pool, config);
    const scope = queryScope(request, auth.product);
    const { id } = request.params as { id: string };
    const pages = await listMetaPagesForConnection(pool, config, scope, id, deps.fetch);
    return { pages };
  });

  app.post("/internal/connections/:id/linkedin-page", async (request: RawBodyRequest) => {
    const auth = await requireProductAuthority(request, pool, config);
    const body = jsonObject(request.body);
    const scope = assertScopeMatchesAuthority(
      auth.product,
      ChannelProductScopeSchema.parse(body.scope),
    );
    const { id } = request.params as { id: string };
    const organizationId =
      typeof body.organizationId === "string" && body.organizationId.trim()
        ? body.organizationId.trim()
        : null;
    return selectLinkedinPageForConnection(
      pool,
      config,
      scope,
      id,
      organizationId,
      deps.fetch,
    );
  });

  // ---------------------------------------------------------------------------
  // Internal OAuth Flows
  // ---------------------------------------------------------------------------

  app.post("/internal/oauth/start", async (request: RawBodyRequest) => {
    const auth = await requireProductAuthority(request, pool, config);
    const body = ChannelOAuthStartRequestSchema.parse(request.body);
    assertScopeMatchesAuthority(auth.product, body.scope);
    return startOAuthFlow(pool, config, body, deps);
  });

  app.post("/internal/oauth/callback", async (request: RawBodyRequest) => {
    const auth = await requireProductAuthority(request, pool, config);
    const body = ChannelOAuthCallbackRequestSchema.parse(request.body);
    if (body.scope) {
      assertScopeMatchesAuthority(auth.product, body.scope);
    }
    return completeOAuthCallback(pool, config, body, deps);
  });

  // ---------------------------------------------------------------------------
  // Internal Preflight, Publishing & Published Mutations
  // ---------------------------------------------------------------------------

  app.post("/internal/publish/preflight", async (request: RawBodyRequest) => {
    const auth = await requireProductAuthority(request, pool, config);
    const body = ChannelPreflightRequestSchema.parse(request.body);
    assertScopeMatchesAuthority(auth.product, body.scope);
    return runPreflight(pool, body);
  });

  app.post("/internal/publish/targets", async (request: RawBodyRequest) => {
    const auth = await requireProductAuthority(request, pool, config);
    const body = ChannelPublishTargetRequestSchema.parse(request.body);
    assertScopeMatchesAuthority(auth.product, body.scope);
    return enqueuePublishTarget(pool, config, body, true, deps);
  });

  app.post("/internal/publish/batches", async (request: RawBodyRequest) => {
    const auth = await requireProductAuthority(request, pool, config);
    const body = ChannelPublishBatchRequestSchema.parse(request.body);
    assertScopeMatchesAuthority(auth.product, body.scope);
    for (const target of body.targets) {
      if (target.scope.product !== body.scope.product || target.scope.tenantId !== body.scope.tenantId) {
        bad("Publish target scope must match batch scope");
      }
    }
    return enqueuePublishBatch(pool, config, body, deps);
  });

  app.get("/internal/publish/jobs/:id", async (request: RawBodyRequest) => {
    const auth = await requireProductAuthority(request, pool, config);
    const scope = queryScope(request, auth.product);
    const { id } = request.params as { id: string };
    return getPublishJob(pool, scope, id);
  });

  app.post("/internal/publish/jobs/:id/action", async (request: RawBodyRequest) => {
    const auth = await requireProductAuthority(request, pool, config);
    const body = ChannelPublishJobActionRequestSchema.parse(request.body);
    assertScopeMatchesAuthority(auth.product, body.scope);
    const { id } = request.params as { id: string };
    return actOnPublishJob(pool, config, id, body, deps);
  });

  app.post("/internal/published/update", async (request: RawBodyRequest) => {
    const auth = await requireProductAuthority(request, pool, config);
    const body = ChannelPublishedUpdateRequestSchema.parse(request.body);
    assertScopeMatchesAuthority(auth.product, body.scope);
    return updatePublishedPost(pool, config, body, deps);
  });

  app.post("/internal/published/delete", async (request: RawBodyRequest) => {
    const auth = await requireProductAuthority(request, pool, config);
    const body = ChannelPublishedDeleteRequestSchema.parse(request.body);
    assertScopeMatchesAuthority(auth.product, body.scope);
    return deletePublishedPost(pool, config, body, deps);
  });

  // ---------------------------------------------------------------------------
  // Internal Insights
  // ---------------------------------------------------------------------------

  app.post("/internal/insights/sync", async (request: RawBodyRequest) => {
    const auth = await requireProductAuthority(request, pool, config);
    const body = ChannelInsightsSyncRequestSchema.parse(request.body);
    assertScopeMatchesAuthority(auth.product, body.scope);
    return syncInsights(pool, config, body, deps.fetch);
  });

  app.get("/internal/insights", async (request: RawBodyRequest) => {
    const auth = await requireProductAuthority(request, pool, config);
    const scope = queryScope(request, auth.product);
    const externalSourceId = jsonObject(request.query).externalSourceId;
    if (typeof externalSourceId !== "string" || !externalSourceId.trim()) {
      bad("externalSourceId is required");
    }
    return listInsightsForSource(pool, scope, externalSourceId.trim());
  });

  // ---------------------------------------------------------------------------
  // Public Provider Webhooks
  // ---------------------------------------------------------------------------

  app.get("/webhooks/meta", async (request, reply) => {
    const query = jsonObject(request.query);
    if (
      config.metaWebhookVerifyToken &&
      query["hub.mode"] === "subscribe" &&
      query["hub.verify_token"] === config.metaWebhookVerifyToken &&
      typeof query["hub.challenge"] === "string"
    ) {
      return reply.type("text/plain").send(query["hub.challenge"]);
    }
    throw unauthorized("Webhook verification failed");
  });

  app.post("/webhooks/:provider", async (request: RawBodyRequest) => {
    const provider = ChannelAppProviderSchema.parse(
      (request.params as { provider: string }).provider,
    );
    const rawBody = request.rawBody ?? "";
    const verified = await verifyIncomingProviderWebhook(
      pool,
      config,
      provider,
      rawBody,
      request.headers,
    );
    if (!verified) throw unauthorized("Invalid provider webhook signature");
    const payload = jsonObject(request.body);
    const event = await recordWebhookEvent(pool, {
      provider,
      eventType:
        typeof payload.event === "string"
          ? payload.event
          : typeof payload.object === "string"
            ? payload.object
            : "provider_event",
      payload,
    });
    await dispatchWebhookEvent(pool, config, event, deps.fetch ?? fetch);
    return { received: true, eventId: event.id };
  });

  return app;
}
