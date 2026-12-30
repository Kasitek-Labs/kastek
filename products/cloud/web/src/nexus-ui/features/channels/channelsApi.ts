import {
  ApiError,
  apiV1,
  errorMessage,
  getNexusTransport,
  type NexusTransport,
} from "../../api";
import type {
  AgentChannel,
  ChannelCatalogue,
  ChannelCreateInput,
  ChannelCreateResult,
  ChannelFieldError,
  ChannelUpdateInput,
  ChannelWebhookSecretRotation,
  DeleteChannelResponse,
  MetaChannelOAuthSession,
  MetaChannelOAuthStartResult,
} from "./types";

export interface ChannelRequestOptions {
  signal?: AbortSignal;
}

type RawChannel = AgentChannel & { webhookVerifyToken?: unknown };

interface RawChannelResponse {
  channel: RawChannel;
  webhookVerifyToken?: unknown;
}

/** Remove one-time tokens from any channel object before it enters UI state. */
export function sanitizeChannel(raw: RawChannel): AgentChannel {
  if (!("webhookVerifyToken" in raw)) return raw;
  const { webhookVerifyToken: _token, ...channel } = raw;
  return channel;
}

function oneTimeToken(topLevel: unknown, nested: unknown): string | undefined {
  if (typeof topLevel === "string" && topLevel) return topLevel;
  if (typeof nested === "string" && nested) return nested;
  return undefined;
}

export function channelCreateResult(response: RawChannelResponse): ChannelCreateResult {
  const token = oneTimeToken(response.webhookVerifyToken, response.channel.webhookVerifyToken);
  return {
    channel: sanitizeChannel(response.channel),
    ...(token ? { webhookVerifyToken: token } : {}),
  };
}

export function channelRotationResult(
  response: RawChannelResponse,
): ChannelWebhookSecretRotation {
  const token = oneTimeToken(response.webhookVerifyToken, response.channel.webhookVerifyToken);
  if (!token) {
    throw new ApiError(502, "WEBHOOK_SECRET_MISSING", "Server did not return a verify token.");
  }
  return {
    channel: sanitizeChannel(response.channel),
    webhookVerifyToken: token,
  };
}

export const channelsApi = {
  catalogue(signal?: AbortSignal): Promise<ChannelCatalogue> {
    return apiV1<ChannelCatalogue>("GET", "/v1/channels/catalogue", undefined, { signal });
  },

  async listAll(signal?: AbortSignal): Promise<AgentChannel[]> {
    const response = await apiV1<{ channels: RawChannel[] }>(
      "GET",
      "/v1/channels",
      undefined,
      { signal },
    );
    return Array.isArray(response.channels)
      ? response.channels.map(sanitizeChannel)
      : [];
  },

  async list(agentId: string, signal?: AbortSignal): Promise<AgentChannel[]> {
    const response = await apiV1<{ channels: RawChannel[] }>(
      "GET",
      `/v1/agents/${encodeURIComponent(agentId)}/channels`,
      undefined,
      { signal },
    );
    return Array.isArray(response.channels)
      ? response.channels.map(sanitizeChannel)
      : [];
  },

  async create(
    agentId: string,
    input: ChannelCreateInput,
    signal?: AbortSignal,
  ): Promise<ChannelCreateResult> {
    const response = await apiV1<RawChannelResponse>(
      "POST",
      `/v1/agents/${encodeURIComponent(agentId)}/channels`,
      input,
      { signal },
    );
    return channelCreateResult(response);
  },

  async completeWhatsappEmbeddedSignup(
    agentId: string,
    input: { code: string; wabaId?: string; phoneNumberId?: string; name?: string; apiVersion?: string },
    signal?: AbortSignal,
  ): Promise<ChannelCreateResult> {
    const response = await apiV1<RawChannelResponse>(
      "POST",
      `/v1/agents/${encodeURIComponent(agentId)}/channels/whatsapp/embedded-signup`,
      input,
      { signal },
    );
    return channelCreateResult(response);
  },

  startMetaOAuth(
    agentId: string,
    kind: "facebook" | "instagram",
    signal?: AbortSignal,
  ): Promise<MetaChannelOAuthStartResult> {
    return apiV1<MetaChannelOAuthStartResult>(
      "POST",
      `/v1/agents/${encodeURIComponent(agentId)}/channels/meta/oauth/start`,
      { kind },
      { signal },
    );
  },

  getMetaOAuthSession(
    state: string,
    signal?: AbortSignal,
  ): Promise<MetaChannelOAuthSession> {
    return apiV1<MetaChannelOAuthSession>(
      "GET",
      `/v1/channels/meta/oauth/sessions/${encodeURIComponent(state)}`,
      undefined,
      { signal },
    );
  },

  async selectMetaOAuthAsset(
    state: string,
    input: { assetId: string; name?: string },
    signal?: AbortSignal,
  ): Promise<ChannelCreateResult> {
    const response = await apiV1<RawChannelResponse>(
      "POST",
      `/v1/channels/meta/oauth/sessions/${encodeURIComponent(state)}/select`,
      input,
      { signal },
    );
    return channelCreateResult(response);
  },

  async get(channelId: string, signal?: AbortSignal): Promise<AgentChannel> {
    const response = await apiV1<{ channel: RawChannel }>(
      "GET",
      `/v1/channels/${encodeURIComponent(channelId)}`,
      undefined,
      { signal },
    );
    return sanitizeChannel(response.channel);
  },

  async update(
    channelId: string,
    input: ChannelUpdateInput,
    revision: number,
    signal?: AbortSignal,
  ): Promise<AgentChannel> {
    const response = await apiV1<{ channel: RawChannel }>(
      "PATCH",
      `/v1/channels/${encodeURIComponent(channelId)}`,
      input,
      { signal, headers: { "if-match": `"${revision}"` } },
    );
    return sanitizeChannel(response.channel);
  },

  async rotateWebhookSecret(
    channelId: string,
    revision: number,
    signal?: AbortSignal,
  ): Promise<ChannelWebhookSecretRotation> {
    const response = await apiV1<RawChannelResponse>(
      "POST",
      `/v1/channels/${encodeURIComponent(channelId)}/rotate-webhook-secret`,
      { revision },
      { signal, headers: { "if-match": `"${revision}"` } },
    );
    return channelRotationResult(response);
  },

  async delete(channelId: string, signal?: AbortSignal): Promise<DeleteChannelResponse> {
    return apiV1<DeleteChannelResponse>(
      "DELETE",
      `/v1/channels/${encodeURIComponent(channelId)}`,
      undefined,
      { signal },
    );
  },
};

/** Parse structured Agent Server field errors from an API failure. */
export function channelFieldErrors(error: unknown): ChannelFieldError[] {
  if (!(error instanceof ApiError)) return [];
  const raw = error.details?.fieldErrors;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const fieldPath = (entry as { fieldPath?: unknown }).fieldPath;
    const message = (entry as { message?: unknown }).message;
    return typeof fieldPath === "string" && typeof message === "string"
      ? [{ fieldPath, message }]
      : [];
  });
}

export function channelFieldErrorMap(error: unknown): Record<string, string> {
  const map: Record<string, string> = {};
  for (const entry of channelFieldErrors(error)) {
    if (!(entry.fieldPath in map)) map[entry.fieldPath] = entry.message;
  }
  return map;
}

export function isChannelRevisionConflict(error: unknown): boolean {
  return error instanceof ApiError && error.code === "REVISION_CONFLICT";
}

export function channelConflictRevision(error: unknown): number | null {
  if (!isChannelRevisionConflict(error) || !(error instanceof ApiError)) return null;
  const value = error.details?.currentRevision;
  return typeof value === "number" ? value : null;
}

export function channelErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "REVISION_CONFLICT") return "Channel changed since it was loaded.";
    return error.message;
  }
  return errorMessage(error);
}

let previewScriptCache: {
  transport: NexusTransport | null;
  promise: Promise<string>;
} | null = null;

/**
 * Fetch the authenticated preview renderer from Agent Server. The response is
 * the same standalone widget shell in isolated preview mode, served as an
 * asset by the management API. Cache per bound Nexus connection.
 */
export function fetchPreviewWidgetScript(): Promise<string> {
  const transport = getNexusTransport();
  if (previewScriptCache && previewScriptCache.transport === transport) {
    return previewScriptCache.promise;
  }
  const promise = apiV1<string>("GET", "/v1/channels/preview/widget.js", undefined, {
    headers: { accept: "application/javascript" },
  });
  previewScriptCache = { transport, promise };
  promise.catch(() => {
    if (previewScriptCache?.promise === promise) previewScriptCache = null;
  });
  return promise;
}

/** Drop cached preview assets when transport changes (primarily for tests). */
export function clearPreviewWidgetScriptCache(): void {
  previewScriptCache = null;
}
