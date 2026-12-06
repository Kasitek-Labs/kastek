import type {
  ChannelAppProvider,
  ChannelConnectionSummary,
  ChannelInsightsSyncRequest,
  ChannelOAuthCallbackRequest,
  ChannelOAuthStartRequest,
  ChannelOAuthStartResponse,
  ChannelPlatform,
  ChannelPreflightRequest,
  ChannelProductScope,
  ChannelProviderAppSummary,
  ChannelPublishBatchRequest,
  ChannelPublishBatchResponse,
  ChannelPublishJobActionRequest,
  ChannelPublishJobResult,
  ChannelPublishTargetRequest,
  ChannelPublishedDeleteRequest,
  ChannelPublishedUpdateRequest,
  ContentInsightsSummary,
  ProviderAppUpsertRequest,
  PublishPreflightSummary,
} from "@kasitek-labs/contracts/content";
import {
  CHANNELS_AUTHORITY_HEADER,
  type ChannelProduct,
  createChannelsAuthority,
} from "./channels-authority.js";

export interface ChannelsClientConfig {
  url: string;
  secret: string;
  product: ChannelProduct;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export class ChannelsRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = "ChannelsRequestError";
  }
}

export interface ChannelsUpsertConnectionInput {
  scope: ChannelProductScope;
  id?: string;
  platform: ChannelPlatform;
  appProvider?: ChannelAppProvider;
  mode?: "byoa" | "kasitek_default";
  status?: "connected" | "disconnected" | "needs_reauth";
  displayName: string;
  handle?: string | null;
  externalAccountId?: string | null;
  avatarUrl?: string | null;
  accessToken?: string | null;
  refreshToken?: string | null;
  tokenExpiresAt?: string | null;
  scopes?: string[];
  grantedCapabilities?: string[];
  metadata?: Record<string, unknown> | null;
}

export class ChannelsClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly config: ChannelsClientConfig) {
    if (Buffer.byteLength(config.secret) < 32) {
      throw new Error("CHANNELS_SERVICE_SECRET requires at least 32 bytes");
    }
    this.baseUrl = config.url.replace(/\/+$/, "");
    this.timeoutMs = config.timeoutMs ?? 10_000;
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  static fromEnvironment(
    product: ChannelProduct,
    env: NodeJS.ProcessEnv = process.env,
  ): ChannelsClient | null {
    const url = env.CHANNELS_SERVICE_URL?.trim();
    const secret = env.CHANNELS_SERVICE_SECRET?.trim();
    if (!url || !secret) return null;
    return new ChannelsClient({
      url,
      secret,
      product,
      timeoutMs: Number(env.CHANNELS_SERVICE_TIMEOUT_MS ?? 10_000),
    });
  }

  private scopeQuery(tenantId: string, extra?: Record<string, string | undefined>): string {
    const query = new URLSearchParams({
      product: this.config.product,
      tenantId,
    });
    for (const [key, value] of Object.entries(extra ?? {})) {
      if (value !== undefined && value !== "") query.set(key, value);
    }
    return query.toString();
  }

  private async request(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<Response> {
    const raw = body === undefined ? "" : JSON.stringify(body);
    const authority = createChannelsAuthority({
      secret: this.config.secret,
      product: this.config.product,
      method,
      path,
      body: raw,
    });
    try {
      return await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers: {
          ...(body === undefined ? {} : { "content-type": "application/json" }),
          [CHANNELS_AUTHORITY_HEADER]: authority,
        },
        body: body === undefined ? undefined : raw,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      throw new Error("Channels service is unavailable");
    }
  }

  private async json<T>(response: Response): Promise<T> {
    const payload = (await response.json().catch(() => null)) as
      | { error?: string; code?: string }
      | null;
    if (!response.ok) {
      throw new ChannelsRequestError(
        response.status,
        payload?.error ?? `Channels request failed (${response.status})`,
        payload?.code,
      );
    }
    return payload as T;
  }

  async listProviderApps(tenantId: string): Promise<ChannelProviderAppSummary[]> {
    const res = await this.json<{ providerApps: ChannelProviderAppSummary[] }>(
      await this.request("GET", `/internal/provider-apps?${this.scopeQuery(tenantId)}`),
    );
    return res.providerApps;
  }

  async upsertProviderApp(
    input: Omit<ProviderAppUpsertRequest, "scope"> & { tenantId: string },
  ): Promise<ChannelProviderAppSummary> {
    const { tenantId, ...rest } = input;
    return this.json<ChannelProviderAppSummary>(
      await this.request("PUT", "/internal/provider-apps", {
        ...rest,
        scope: { product: this.config.product, tenantId },
      }),
    );
  }

  async deleteProviderApp(
    tenantId: string,
    provider: ChannelAppProvider,
  ): Promise<{ deleted: boolean }> {
    return this.json<{ deleted: boolean }>(
      await this.request(
        "DELETE",
        `/internal/provider-apps/${encodeURIComponent(provider)}?${this.scopeQuery(tenantId)}`,
      ),
    );
  }

  async listConnections(
    tenantId: string,
    platform?: ChannelPlatform,
  ): Promise<ChannelConnectionSummary[]> {
    const res = await this.json<{ connections: ChannelConnectionSummary[] }>(
      await this.request(
        "GET",
        `/internal/connections?${this.scopeQuery(tenantId, { platform })}`,
      ),
    );
    return res.connections;
  }

  async getConnection(
    tenantId: string,
    connectionId: string,
  ): Promise<ChannelConnectionSummary> {
    return this.json<ChannelConnectionSummary>(
      await this.request(
        "GET",
        `/internal/connections/${encodeURIComponent(connectionId)}?${this.scopeQuery(tenantId)}`,
      ),
    );
  }

  async upsertConnection(
    input: Omit<ChannelsUpsertConnectionInput, "scope"> & { tenantId: string },
  ): Promise<ChannelConnectionSummary> {
    const { tenantId, ...rest } = input;
    return this.json<ChannelConnectionSummary>(
      await this.request("POST", "/internal/connections", {
        ...rest,
        scope: { product: this.config.product, tenantId },
      }),
    );
  }

  async disconnectConnection(
    tenantId: string,
    connectionId: string,
  ): Promise<ChannelConnectionSummary> {
    return this.json<ChannelConnectionSummary>(
      await this.request(
        "POST",
        `/internal/connections/${encodeURIComponent(connectionId)}/disconnect`,
        { scope: { product: this.config.product, tenantId } },
      ),
    );
  }

  async getTiktokCreatorInfo(
    tenantId: string,
    connectionId: string,
  ): Promise<Record<string, unknown>> {
    return this.json<Record<string, unknown>>(
      await this.request(
        "GET",
        `/internal/connections/${encodeURIComponent(connectionId)}/tiktok-creator-info?${this.scopeQuery(tenantId)}`,
      ),
    );
  }

  async listMetaPages(
    tenantId: string,
    connectionId: string,
  ): Promise<{ pages: Array<Record<string, unknown>> }> {
    return this.json<{ pages: Array<Record<string, unknown>> }>(
      await this.request(
        "GET",
        `/internal/connections/${encodeURIComponent(connectionId)}/meta-pages?${this.scopeQuery(tenantId)}`,
      ),
    );
  }

  async selectLinkedinPage(
    tenantId: string,
    connectionId: string,
    organizationId: string | null,
  ): Promise<ChannelConnectionSummary> {
    return this.json<ChannelConnectionSummary>(
      await this.request(
        "POST",
        `/internal/connections/${encodeURIComponent(connectionId)}/linkedin-page`,
        {
          scope: { product: this.config.product, tenantId },
          organizationId,
        },
      ),
    );
  }

  async startOAuth(
    input: Omit<ChannelOAuthStartRequest, "scope"> & { tenantId: string },
  ): Promise<ChannelOAuthStartResponse> {
    const { tenantId, ...rest } = input;
    return this.json<ChannelOAuthStartResponse>(
      await this.request("POST", "/internal/oauth/start", {
        ...rest,
        scope: { product: this.config.product, tenantId },
      }),
    );
  }

  async completeOAuth(
    input: Omit<ChannelOAuthCallbackRequest, "scope"> & { tenantId?: string },
  ): Promise<{
    scope?: ChannelProductScope;
    actorId?: string;
    connections: ChannelConnectionSummary[];
    returnUrl: string;
    target?: string;
    metadata?: Record<string, unknown>;
  }> {
    const { tenantId, ...rest } = input;
    return this.json<{
      scope?: ChannelProductScope;
      actorId?: string;
      connections: ChannelConnectionSummary[];
      returnUrl: string;
      target?: string;
      metadata?: Record<string, unknown>;
    }>(
      await this.request("POST", "/internal/oauth/callback", {
        ...rest,
        ...(tenantId
          ? { scope: { product: this.config.product, tenantId } }
          : {}),
      }),
    );
  }

  async preflight(
    input: Omit<ChannelPreflightRequest, "scope"> & { tenantId: string },
  ): Promise<PublishPreflightSummary> {
    const { tenantId, ...rest } = input;
    return this.json<PublishPreflightSummary>(
      await this.request("POST", "/internal/publish/preflight", {
        ...rest,
        scope: { product: this.config.product, tenantId },
      }),
    );
  }

  async publishTarget(
    input: Omit<ChannelPublishTargetRequest, "scope"> & { tenantId: string },
  ): Promise<ChannelPublishJobResult> {
    const { tenantId, ...rest } = input;
    return this.json<ChannelPublishJobResult>(
      await this.request("POST", "/internal/publish/targets", {
        ...rest,
        scope: { product: this.config.product, tenantId },
      }),
    );
  }

  async publishBatch(
    input: {
      tenantId: string;
      batchId?: string;
      externalSourceId: string;
      externalSourceType: "deliverable" | "social_post" | "content_item";
      scheduledFor?: string | null;
      executeImmediate?: boolean;
      targets: Array<Omit<ChannelPublishTargetRequest, "scope">>;
    },
  ): Promise<ChannelPublishBatchResponse> {
    const scope = { product: this.config.product, tenantId: input.tenantId };
    const payload: ChannelPublishBatchRequest = {
      scope,
      batchId: input.batchId,
      externalSourceId: input.externalSourceId,
      externalSourceType: input.externalSourceType,
      scheduledFor: input.scheduledFor ?? null,
      executeImmediate: input.executeImmediate,
      targets: input.targets.map((target) => ({ ...target, scope })),
    };
    return this.json<ChannelPublishBatchResponse>(
      await this.request("POST", "/internal/publish/batches", payload),
    );
  }

  async getJob(
    tenantId: string,
    jobId: string,
  ): Promise<ChannelPublishJobResult> {
    return this.json<ChannelPublishJobResult>(
      await this.request(
        "GET",
        `/internal/publish/jobs/${encodeURIComponent(jobId)}?${this.scopeQuery(tenantId)}`,
      ),
    );
  }

  async actOnJob(
    tenantId: string,
    jobId: string,
    action: ChannelPublishJobActionRequest["action"],
    actorId?: string,
  ): Promise<ChannelPublishJobResult> {
    return this.json<ChannelPublishJobResult>(
      await this.request(
        "POST",
        `/internal/publish/jobs/${encodeURIComponent(jobId)}/action`,
        {
          scope: { product: this.config.product, tenantId },
          action,
          actorId,
        },
      ),
    );
  }

  async updatePublishedPost(
    input: Omit<ChannelPublishedUpdateRequest, "scope"> & { tenantId: string },
  ): Promise<{ updated: boolean; externalPostId: string }> {
    const { tenantId, ...rest } = input;
    return this.json<{ updated: boolean; externalPostId: string }>(
      await this.request("POST", "/internal/published/update", {
        ...rest,
        scope: { product: this.config.product, tenantId },
      }),
    );
  }

  async deletePublishedPost(
    input: Omit<ChannelPublishedDeleteRequest, "scope"> & { tenantId: string },
  ): Promise<{ deleted: boolean; externalPostId: string }> {
    const { tenantId, ...rest } = input;
    return this.json<{ deleted: boolean; externalPostId: string }>(
      await this.request("POST", "/internal/published/delete", {
        ...rest,
        scope: { product: this.config.product, tenantId },
      }),
    );
  }

  async syncInsights(
    input: Omit<ChannelInsightsSyncRequest, "scope"> & { tenantId: string },
  ): Promise<{
    results: Array<{
      platform: ChannelPlatform;
      externalPostId: string;
      syncStatus: string;
      observedAt: string;
      metrics: ContentInsightsSummary["platforms"][number]["metrics"];
    }>;
  }> {
    const { tenantId, ...rest } = input;
    return this.json(
      await this.request("POST", "/internal/insights/sync", {
        ...rest,
        scope: { product: this.config.product, tenantId },
      }),
    );
  }

  async listInsights(
    tenantId: string,
    externalSourceId: string,
  ): Promise<ContentInsightsSummary> {
    return this.json<ContentInsightsSummary>(
      await this.request(
        "GET",
        `/internal/insights?${this.scopeQuery(tenantId, { externalSourceId })}`,
      ),
    );
  }
}
