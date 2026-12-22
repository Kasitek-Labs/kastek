import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type {
  CloudInferenceAllowance,
  CloudInferenceGrant,
  CloudInferencePolicy,
  CloudInferenceRequestSummary,
  CloudInferenceStatus,
} from "@kasitek-labs/contracts";
import type { CloudConfig } from "../config.js";
import type { CloudStore } from "../store/types.js";
import type { PrincipalResolver } from "../accounts/session.js";
import { requireWorkspace } from "../accounts/session.js";
import { CloudHttpError } from "../http/errors.js";
import { NotFoundError } from "../store/errors.js";
import type { FetchLike } from "../hosts/verify.js";
import type {
  InferenceAdmissionResult,
  InferenceFinalizationInput,
  InferenceGrantRecord,
  InferencePolicyOverrides,
  InferencePolicyRecord,
} from "./types.js";
import { createFreeModelCatalog } from "./free-models.js";
import { managedInferenceConstraints } from "./constraints.js";
import {
  MANAGED_INFERENCE_LABEL,
  MANAGED_INFERENCE_MODEL,
  InferenceStreamInspector,
  effectiveInferenceLimits,
  estimateResponseOutputChars,
  estimateTokens,
  extractActualModel,
  generateInferenceGrantToken,
  mapUpstreamStatus,
  parseUpstreamUsage,
  resolveTokenAccounting,
  sanitizeInferenceChatRequest,
  sha256Hex,
  upstreamInferenceHeaders,
} from "./upstream.js";

const createGrantSchema = z
  .object({
    label: z.string().trim().min(1).max(80).optional(),
    expiresInDays: z.number().int().min(1).max(365).optional(),
  })
  .strict();

const policyPatchSchema = z
  .object({
    enabled: z.boolean().optional(),
    dailyRequestLimit: z.number().int().min(1).max(1_000_000).nullable().optional(),
    dailyTokenLimit: z.number().int().min(1).max(1_000_000_000).nullable().optional(),
    requestsPerMinute: z.number().int().min(1).max(100_000).nullable().optional(),
    maxConcurrent: z.number().int().min(1).max(1_000).nullable().optional(),
  })
  .strict();

export function effectivePolicyView(
  config: CloudConfig,
  policy: InferencePolicyRecord | null,
): CloudInferencePolicy {
  const effective = effectiveInferenceLimits(config.inference, policy);
  return {
    enabled: policy?.enabled ?? true,
    overrides: {
      dailyRequestLimit: policy?.overrides.dailyRequestLimit ?? null,
      dailyTokenLimit: policy?.overrides.dailyTokenLimit ?? null,
      requestsPerMinute: policy?.overrides.requestsPerMinute ?? null,
      maxConcurrent: policy?.overrides.maxConcurrent ?? null,
    },
    effective: {
      dailyRequestLimit: effective.dailyRequestLimit,
      dailyTokenLimit: effective.dailyTokenLimit,
      requestsPerMinute: effective.requestsPerMinute,
      maxConcurrent: effective.maxConcurrent,
    },
  };
}

function grantStatus(grant: InferenceGrantRecord, now = Date.now()): CloudInferenceGrant["status"] {
  if (grant.revokedAt) return "revoked";
  if (Date.parse(grant.expiresAt) <= now) return "expired";
  return "active";
}

export function publicInferenceGrant(grant: InferenceGrantRecord, now = Date.now()): CloudInferenceGrant {
  return {
    id: grant.id,
    workspaceId: grant.workspaceId,
    label: grant.label,
    tokenPrefix: grant.tokenPrefix,
    scope: grant.scope,
    status: grantStatus(grant, now),
    createdAt: grant.createdAt,
    expiresAt: grant.expiresAt,
    lastUsedAt: grant.lastUsedAt,
    revokedAt: grant.revokedAt,
  };
}

function publicRequestSummary(row: {
  id: string;
  status: string;
  requestedModel: string;
  actualModel: string | null;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  stream: boolean;
  upstreamStatus: number | null;
  errorCode: string | null;
  durationMs: number | null;
  createdAt: string;
  completedAt: string | null;
}): CloudInferenceRequestSummary | null {
  if (row.status === "reserved") return null;
  return {
    id: row.id,
    status: row.status as CloudInferenceRequestSummary["status"],
    requestedModel: row.requestedModel,
    actualModel: row.actualModel,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    totalTokens: row.totalTokens,
    stream: row.stream,
    upstreamStatus: row.upstreamStatus,
    errorCode: row.errorCode,
    durationMs: row.durationMs,
    createdAt: row.createdAt,
    completedAt: row.completedAt,
  };
}

async function buildStatus(
  config: CloudConfig,
  store: CloudStore,
  workspaceId: string,
  now = new Date(),
): Promise<CloudInferenceStatus> {
  const [policy, usage, grants] = await Promise.all([
    store.getInferencePolicy(workspaceId),
    store.inferenceUsage(workspaceId, now),
    store.listInferenceGrants(workspaceId),
  ]);
  const policyView = effectivePolicyView(config, policy);
  const entitled = policyView.enabled;
  const configured = Boolean(config.inference.openRouterApiKey);
  const enabled = config.inference.enabled;
  const available = enabled && configured && entitled;
  const error = !enabled
    ? { code: "INFERENCE_DISABLED", message: "Platform inference is disabled by the operator" }
    : !configured
      ? { code: "INFERENCE_NOT_CONFIGURED", message: "Platform inference is not configured: CLOUD_OPENROUTER_API_KEY is missing" }
      : !entitled
        ? { code: "INFERENCE_NOT_ENTITLED", message: "Platform inference is disabled for this workspace" }
        : null;
  const workspace = usage.workspace;
  const allowance: CloudInferenceAllowance = {
    day: workspace.day,
    windowStart: workspace.windowStart,
    windowEnd: workspace.windowEnd,
    requests: {
      used: workspace.dailyRequests,
      limit: policyView.effective.dailyRequestLimit,
      remaining: Math.max(0, policyView.effective.dailyRequestLimit - workspace.dailyRequests),
    },
    tokens: {
      used: workspace.dailyTokens,
      limit: policyView.effective.dailyTokenLimit,
      remaining: Math.max(0, policyView.effective.dailyTokenLimit - workspace.dailyTokens),
    },
    requestsPerMinute: {
      used: workspace.minuteRequests,
      limit: policyView.effective.requestsPerMinute,
    },
    concurrency: {
      active: workspace.activeConcurrent,
      limit: policyView.effective.maxConcurrent,
    },
  };
  const recent = usage.recent
    .map(publicRequestSummary)
    .filter((entry): entry is CloudInferenceRequestSummary => entry !== null);
  return {
    available,
    configured,
    enabled,
    label: MANAGED_INFERENCE_LABEL,
    model: {
      id: MANAGED_INFERENCE_MODEL,
      label: MANAGED_INFERENCE_LABEL,
      free: true,
      paidFallback: false,
    },
    endpoint: config.inference.endpoint,
    entitlement: { plan: "free", entitled },
    allowance,
    policy: policyView,
    grants: grants.map((grant) => publicInferenceGrant(grant, now.getTime())),
    lastRequest: recent[0] ?? null,
    error,
  };
}

function requireWorkspaceManager(role: string): void {
  if (role !== "owner" && role !== "admin") {
    throw new CloudHttpError(403, "FORBIDDEN", "Workspace owner or admin role required");
  }
}

function parseBearerToken(header: string | string[] | undefined): string {
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw || typeof raw !== "string") {
    throw new CloudHttpError(401, "AUTH_REQUIRED", "A workspace inference grant is required");
  }
  const match = /^Bearer\s+(\S+)$/i.exec(raw.trim());
  if (!match?.[1] || match[1].length > 512) {
    throw new CloudHttpError(401, "INVALID_GRANT", "The inference grant is invalid");
  }
  return match[1];
}

function safeDurationMs(startedAt: number): number {
  return Math.max(0, Math.round(Date.now() - startedAt));
}

export function registerInferenceRoutes(
  app: FastifyInstance,
  options: {
    config: CloudConfig;
    store: CloudStore;
    principalFor: PrincipalResolver;
    fetchImpl: FetchLike;
  },
): void {
  const { config, store, principalFor, fetchImpl } = options;
  const inferenceConfig = config.inference;
  const freeModels = createFreeModelCatalog({ fetchImpl });

  const requireInferenceAccess = async (
    request: FastifyRequest,
  ): Promise<{ grant: InferenceGrantRecord; policy: InferencePolicyRecord | null; apiKey: string }> => {
    const token = parseBearerToken(request.headers.authorization);
    const grant = await store.findInferenceGrantByTokenHash(sha256Hex(token));
    if (!grant) {
      throw new CloudHttpError(401, "INVALID_GRANT", "The inference grant is invalid");
    }
    if (grant.scope !== "inference:invoke") {
      throw new CloudHttpError(403, "INVALID_GRANT_SCOPE", "The inference grant does not allow inference");
    }
    if (grant.revokedAt) {
      throw new CloudHttpError(403, "GRANT_REVOKED", "The inference grant has been revoked");
    }
    if (Date.parse(grant.expiresAt) <= Date.now()) {
      throw new CloudHttpError(401, "GRANT_EXPIRED", "The inference grant has expired");
    }
    if (!inferenceConfig.enabled) {
      throw new CloudHttpError(503, "INFERENCE_DISABLED", "Platform inference is disabled");
    }
    const apiKey = inferenceConfig.openRouterApiKey;
    if (!apiKey) {
      throw new CloudHttpError(
        503,
        "INFERENCE_NOT_CONFIGURED",
        "Platform inference is not configured: CLOUD_OPENROUTER_API_KEY is missing",
      );
    }
    const policy = await store.getInferencePolicy(grant.workspaceId);
    if (policy && policy.enabled === false) {
      throw new CloudHttpError(403, "INFERENCE_NOT_ENTITLED", "Platform inference is disabled for this workspace");
    }
    return { grant, policy, apiKey };
  };

  app.get("/v1/inference/models", async (request, reply) => {
    await requireInferenceAccess(request);
    const query = (request.query ?? {}) as Record<string, unknown>;
    let models: Array<{ id: string; name: string; contextLength?: number }>;
    try {
      models = await freeModels.list({ refresh: query.refresh === "true" || query.refresh === "1" });
    } catch {
      models = [{ id: MANAGED_INFERENCE_MODEL, name: "Nexus Default" }];
    }
    reply.header("cache-control", "no-store");
    // Versioned, additive constraints. Advertised from the same configuration
    // the request path enforces, so an Agent Server can plan each call
    // against the real gateway limits instead of guessing. Legacy clients
    // that ignore `constraints` keep using `contextLength` and receive the
    // same 413/400 shape as before.
    return {
      defaultModel: MANAGED_INFERENCE_MODEL,
      models: models.map((model) => ({
        id: model.id,
        name: model.name,
        free: true,
        ...(model.contextLength !== undefined ? { contextLength: model.contextLength } : {}),
      })),
      constraints: managedInferenceConstraints(inferenceConfig, models),
    };
  });

  app.get("/api/v1/workspaces/:workspaceId/inference", async (request): Promise<{ inference: CloudInferenceStatus }> => {
    const account = await principalFor(request);
    const { workspaceId } = request.params as { workspaceId: string };
    await requireWorkspace(store, account.id, workspaceId);
    return { inference: await buildStatus(config, store, workspaceId) };
  });

  app.post(
    "/api/v1/workspaces/:workspaceId/inference/grants",
    async (request, reply): Promise<{ grant: CloudInferenceGrant; token: string }> => {
      const account = await principalFor(request);
      const { workspaceId } = request.params as { workspaceId: string };
      const workspace = await requireWorkspace(store, account.id, workspaceId);
      requireWorkspaceManager(workspace.role);
      const input = createGrantSchema.parse(request.body ?? {});
      const now = new Date();
      const existing = await store.listInferenceGrants(workspaceId);
      const activeCount = existing.filter((grant) => grantStatus(grant, now.getTime()) === "active").length;
      if (activeCount >= inferenceConfig.maxGrantsPerWorkspace) {
        throw new CloudHttpError(
          409,
          "GRANT_LIMIT_REACHED",
          `at most ${inferenceConfig.maxGrantsPerWorkspace} active inference grants are allowed per workspace`,
        );
      }
      const ttlDays = Math.min(input.expiresInDays ?? inferenceConfig.grantTtlDays, inferenceConfig.grantTtlDays);
      const expiresAt = new Date(now.getTime() + ttlDays * 86_400_000).toISOString();
      const label = input.label ?? "Nexus inference";
      const generated = generateInferenceGrantToken();
      const grant = await store.createInferenceGrant({
        workspaceId,
        label,
        tokenHash: generated.tokenHash,
        tokenPrefix: generated.tokenPrefix,
        createdByAccountId: account.id,
        expiresAt,
      });
      await store.recordAudit({
        workspaceId,
        accountId: account.id,
        action: "inference.grant.create",
        targetType: "inference_grant",
        targetId: grant.id,
        metadata: { label, tokenPrefix: grant.tokenPrefix, expiresAt },
      });
      reply.header("cache-control", "no-store");
      reply.code(201);
      return { grant: publicInferenceGrant(grant, now.getTime()), token: generated.token };
    },
  );

  app.post(
    "/api/v1/workspaces/:workspaceId/inference/grants/:grantId/revoke",
    async (request): Promise<{ grant: CloudInferenceGrant }> => {
      const account = await principalFor(request);
      const { workspaceId, grantId } = request.params as { workspaceId: string; grantId: string };
      const workspace = await requireWorkspace(store, account.id, workspaceId);
      requireWorkspaceManager(workspace.role);
      const revoked = await store.revokeInferenceGrant(workspaceId, grantId, account.id);
      if (!revoked) throw new NotFoundError(`Inference grant ${grantId} was not found`);
      await store.recordAudit({
        workspaceId,
        accountId: account.id,
        action: "inference.grant.revoke",
        targetType: "inference_grant",
        targetId: revoked.id,
        metadata: { tokenPrefix: revoked.tokenPrefix },
      });
      return { grant: publicInferenceGrant(revoked) };
    },
  );

  app.put(
    "/api/v1/workspaces/:workspaceId/inference/policy",
    async (request): Promise<{ policy: CloudInferencePolicy }> => {
      const account = await principalFor(request);
      const { workspaceId } = request.params as { workspaceId: string };
      const workspace = await requireWorkspace(store, account.id, workspaceId);
      requireWorkspaceManager(workspace.role);
      const input = policyPatchSchema.parse(request.body ?? {});
      const bounds = inferenceConfig.workspaceMax;
      const checks: Array<[keyof typeof bounds, number | null | undefined, string]> = [
        ["dailyRequestLimit", input.dailyRequestLimit, "dailyRequestLimit"],
        ["dailyTokenLimit", input.dailyTokenLimit, "dailyTokenLimit"],
        ["requestsPerMinute", input.requestsPerMinute, "requestsPerMinute"],
        ["maxConcurrent", input.maxConcurrent, "maxConcurrent"],
      ];
      for (const [key, value, label] of checks) {
        if (value !== undefined && value !== null && value > bounds[key]) {
          throw new CloudHttpError(
            400,
            "QUOTA_LIMIT_OUT_OF_RANGE",
            `${label} cannot exceed the configured maximum (${bounds[key]})`,
            { details: { field: label, maximum: bounds[key] } },
          );
        }
      }
      const overrides: Partial<InferencePolicyOverrides> = {};
      if (input.dailyRequestLimit !== undefined) overrides.dailyRequestLimit = input.dailyRequestLimit;
      if (input.dailyTokenLimit !== undefined) overrides.dailyTokenLimit = input.dailyTokenLimit;
      if (input.requestsPerMinute !== undefined) overrides.requestsPerMinute = input.requestsPerMinute;
      if (input.maxConcurrent !== undefined) overrides.maxConcurrent = input.maxConcurrent;
      const policy = await store.setInferencePolicy(
        workspaceId,
        {
          ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
          ...(Object.keys(overrides).length > 0 ? { overrides } : {}),
        },
        account.id,
      );
      await store.recordAudit({
        workspaceId,
        accountId: account.id,
        action: "inference.policy.update",
        targetType: "workspace",
        targetId: workspaceId,
        metadata: {
          enabled: policy.enabled,
          overrides: policy.overrides,
        },
      });
      return { policy: effectivePolicyView(config, policy) };
    },
  );

  app.post(
    "/v1/inference/chat/completions",
    { bodyLimit: inferenceConfig.maxRequestBytes },
    async (request, reply) => {
      const requestId = randomUUID();
      const startedAt = Date.now();
      reply.header("x-kasitek-request-id", requestId);
      const { grant, policy, apiKey } = await requireInferenceAccess(request);
      const bodyRecord =
        request.body && typeof request.body === "object" && !Array.isArray(request.body)
          ? (request.body as Record<string, unknown>)
          : null;
      const rawRequestedModel =
        typeof bodyRecord?.model === "string" ? bodyRecord.model.trim() : "";
      let allowedFreeModels: ReadonlySet<string> | undefined;
      if (rawRequestedModel && rawRequestedModel !== MANAGED_INFERENCE_MODEL) {
        try {
          allowedFreeModels = await freeModels.allowedModelIds();
        } catch {
          allowedFreeModels = new Set();
        }
      }
      const sanitized = sanitizeInferenceChatRequest(
        request.body,
        inferenceConfig,
        allowedFreeModels,
      );
      if (!sanitized.ok) {
        throw new CloudHttpError(sanitized.status, sanitized.code, sanitized.message, {
          ...(sanitized.details ? { details: sanitized.details } : {}),
        });
      }
      const prepared = sanitized.request;
      const requestedModel = prepared.model;
      const workspaceLimits = effectiveInferenceLimits(inferenceConfig, policy);
      const now = new Date();
      const reservationExpiresAt = new Date(now.getTime() + inferenceConfig.requestTimeoutMs + 10_000);
      // Reserve the estimated input plus only an explicit caller output limit.
      // When no output limit is set we must not reserve a model's full output
      // capacity; the finalizer reconciles actual upstream usage instead, and
      // the per-workspace concurrency limit bounds in-flight work.
      const reservedTokens = Math.max(1, prepared.estimatedInputTokens + prepared.maxOutputTokens);
      const admission: InferenceAdmissionResult = await store.admitInferenceRequest({
        requestId,
        workspaceId: grant.workspaceId,
        grantId: grant.id,
        accountId: grant.createdByAccountId,
        requestedModel,
        stream: prepared.stream,
        estimatedInputTokens: prepared.estimatedInputTokens,
        maxOutputTokens: prepared.maxOutputTokens,
        reservedTokens,
        now,
        expiresAt: reservationExpiresAt,
        workspaceLimits,
        globalLimits: inferenceConfig.global,
      });
      if (!admission.admitted) {
        const code = admission.code ?? "RATE_LIMITED";
        const statusCode = code === "INFERENCE_NOT_ENTITLED" ? 403 : 429;
        throw new CloudHttpError(statusCode, code, admission.message ?? "Inference request was not admitted", {
          ...(admission.details ? { details: admission.details } : {}),
          ...(admission.retryAfterSeconds !== undefined
            ? { retryAfterSeconds: admission.retryAfterSeconds }
            : {}),
        });
      }

      const controller = new AbortController();
      let timedOut = false;
      let clientCancelled = false;
      let responseFinished = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort(new Error("inference request timed out"));
      }, inferenceConfig.requestTimeoutMs);
      const onClientAbort = () => {
        if (responseFinished) return;
        if (timedOut) return;
        clientCancelled = true;
        controller.abort(new Error("client cancelled inference request"));
      };
      const onClientClose = () => {
        if (!responseFinished && !reply.raw.writableEnded) onClientAbort();
      };
      request.raw.once("aborted", onClientAbort);
      reply.raw.once("close", onClientClose);
      const cleanup = () => {
        if (responseFinished) return;
        responseFinished = true;
        clearTimeout(timer);
        request.raw.off("aborted", onClientAbort);
        reply.raw.off("close", onClientClose);
      };

      let finalizePromise: Promise<void> | null = null;
      const finalizeOnce = (
        input: Omit<InferenceFinalizationInput, "requestId" | "workspaceId" | "now">,
      ): Promise<void> => {
        if (!finalizePromise) {
          finalizePromise = store.finalizeInferenceRequest({
            requestId,
            workspaceId: grant.workspaceId,
            now: new Date(),
            ...input,
          });
        }
        return finalizePromise;
      };

      let upstream: Response;
      try {
        upstream = await fetchImpl(inferenceConfig.upstreamUrl, {
          method: "POST",
          headers: upstreamInferenceHeaders(apiKey, prepared.stream),
          body: JSON.stringify(prepared.upstreamBody),
          signal: controller.signal,
          redirect: "manual",
        });
      } catch {
        cleanup();
        if (clientCancelled) {
          await finalizeOnce({
            status: "cancelled",
            inputTokens: 0,
            outputTokens: 0,
            totalTokens: 0,
            actualModel: null,
            upstreamStatus: null,
            errorCode: "CLIENT_CANCELLED",
            durationMs: safeDurationMs(startedAt),
          }).catch(() => undefined);
          return reply.code(499).send();
        }
        if (timedOut) {
          await finalizeOnce({
            status: "failed",
            inputTokens: 0,
            outputTokens: 0,
            totalTokens: 0,
            actualModel: null,
            upstreamStatus: null,
            errorCode: "UPSTREAM_TIMEOUT",
            durationMs: safeDurationMs(startedAt),
          });
          throw new CloudHttpError(504, "INFERENCE_TIMEOUT", "The free model timed out");
        }
        await finalizeOnce({
          status: "failed",
          inputTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
          actualModel: null,
          upstreamStatus: null,
          errorCode: "UPSTREAM_UNAVAILABLE",
          durationMs: safeDurationMs(startedAt),
        });
        throw new CloudHttpError(502, "INFERENCE_UPSTREAM_UNAVAILABLE", "The free model upstream is unavailable");
      }

      if (upstream.status >= 300 && upstream.status < 400) {
        cleanup();
        await upstream.body?.cancel().catch(() => undefined);
        await finalizeOnce({
          status: "failed",
          inputTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
          actualModel: null,
          upstreamStatus: upstream.status,
          errorCode: "UPSTREAM_REDIRECT_BLOCKED",
          durationMs: safeDurationMs(startedAt),
        });
        throw new CloudHttpError(502, "INFERENCE_UPSTREAM_REDIRECT_BLOCKED", "Upstream redirects are not followed");
      }
      if (!upstream.ok) {
        cleanup();
        await upstream.body?.cancel().catch(() => undefined);
        const mapped = mapUpstreamStatus(upstream.status);
        await finalizeOnce({
          status: "failed",
          inputTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
          actualModel: null,
          upstreamStatus: upstream.status,
          errorCode: mapped.errorCode,
          durationMs: safeDurationMs(startedAt),
        });
        const retryAfterHeader = Number(upstream.headers.get("retry-after"));
        const retryAfterSeconds =
          mapped.retryable && Number.isFinite(retryAfterHeader) && retryAfterHeader > 0
            ? Math.min(60, Math.max(1, Math.ceil(retryAfterHeader)))
            : undefined;
        throw new CloudHttpError(mapped.httpStatus, mapped.code, mapped.message, {
          ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
        });
      }

      if (!prepared.stream) {
        let payload: unknown;
        try {
          payload = await upstream.json();
        } catch {
          cleanup();
          await finalizeOnce({
            status: "failed",
            inputTokens: 0,
            outputTokens: 0,
            totalTokens: 0,
            actualModel: null,
            upstreamStatus: upstream.status,
            errorCode: "UPSTREAM_INVALID_RESPONSE",
            durationMs: safeDurationMs(startedAt),
          });
          throw new CloudHttpError(502, "INFERENCE_UPSTREAM_INVALID_RESPONSE", "The free model returned an invalid response");
        }
        cleanup();
        if (
          !payload ||
          typeof payload !== "object" ||
          Array.isArray(payload) ||
          !Array.isArray((payload as Record<string, unknown>).choices) ||
          (payload as Record<string, unknown>).error
        ) {
          await finalizeOnce({
            status: "failed",
            inputTokens: 0,
            outputTokens: 0,
            totalTokens: 0,
            actualModel: null,
            upstreamStatus: upstream.status,
            errorCode: "UPSTREAM_INVALID_RESPONSE",
            durationMs: safeDurationMs(startedAt),
          });
          throw new CloudHttpError(502, "INFERENCE_UPSTREAM_INVALID_RESPONSE", "The free model returned an invalid response");
        }
        const actualModel = extractActualModel(payload, requestedModel);
        const tokens = resolveTokenAccounting(
          parseUpstreamUsage((payload as Record<string, unknown>).usage),
          prepared.estimatedInputTokens,
          estimateResponseOutputChars(payload),
        );
        const responsePayload = payload as Record<string, unknown>;
        responsePayload.model = actualModel;
        try {
          await finalizeOnce({
            status: "completed",
            inputTokens: tokens.inputTokens,
            outputTokens: tokens.outputTokens,
            totalTokens: tokens.totalTokens,
            actualModel,
            upstreamStatus: upstream.status,
            errorCode: null,
            durationMs: safeDurationMs(startedAt),
          });
        } catch {
          request.log.error({ requestId }, "inference accounting finalization failed");
          throw new CloudHttpError(503, "ACCOUNTING_UNAVAILABLE", "Inference usage could not be recorded");
        }
        reply
          .code(200)
          .header("content-type", "application/json; charset=utf-8")
          .header("cache-control", "no-store")
          .header("x-kasitek-request-id", requestId)
          .header("x-kasitek-model", actualModel)
          .header("x-kasitek-requested-model", requestedModel);
        return reply.send(responsePayload);
      }

      if (!upstream.body) {
        cleanup();
        await finalizeOnce({
          status: "failed",
          inputTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
          actualModel: null,
          upstreamStatus: upstream.status,
          errorCode: "UPSTREAM_INVALID_RESPONSE",
          durationMs: safeDurationMs(startedAt),
        });
        throw new CloudHttpError(502, "INFERENCE_UPSTREAM_INVALID_RESPONSE", "The free model returned an empty stream");
      }

      const reader = upstream.body.getReader();
      const inspector = new InferenceStreamInspector();
      const buffered: Uint8Array[] = [];
      try {
        while (!inspector.model && !inspector.sawPayload) {
          if (controller.signal.aborted) throw new Error("inference aborted during stream priming");
          const { value, done } = await reader.read();
          if (done) break;
          if (value) {
            const chunk = new Uint8Array(value);
            buffered.push(chunk);
            inspector.push(chunk);
          }
        }
      } catch {
        cleanup();
        const cancelled = clientCancelled;
        const timeout = timedOut;
        await finalizeOnce({
          status: cancelled ? "cancelled" : "failed",
          inputTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
          actualModel: inspector.model ?? null,
          upstreamStatus: upstream.status,
          errorCode: cancelled ? "CLIENT_CANCELLED" : timeout ? "UPSTREAM_TIMEOUT" : "UPSTREAM_STREAM_FAILED",
          durationMs: safeDurationMs(startedAt),
        }).catch(() => undefined);
        try {
          await reader.cancel();
        } catch {
          // ignore
        }
        if (cancelled) return reply.code(499).send();
        if (timeout) throw new CloudHttpError(504, "INFERENCE_TIMEOUT", "The free model timed out");
        throw new CloudHttpError(502, "INFERENCE_UPSTREAM_UNAVAILABLE", "The free model stream could not be read");
      }

      const contentType = upstream.headers.get("content-type")?.includes("text/event-stream")
        ? upstream.headers.get("content-type")!
        : "text/event-stream; charset=utf-8";
      reply
        .code(200)
        .header("content-type", contentType)
        .header("cache-control", "no-store")
        .header("x-accel-buffering", "no")
        .header("x-kasitek-request-id", requestId)
        .header("x-kasitek-requested-model", requestedModel);
      if (inspector.model) reply.header("x-kasitek-model", inspector.model);

      const streamError = { status: "completed" as "completed" | "failed" | "cancelled", code: null as string | null };
      const stream = Readable.from(
        (async function* () {
          try {
            for (const chunk of buffered) yield chunk;
            while (true) {
              if (controller.signal.aborted) throw new Error("inference stream aborted");
              const { value, done } = await reader.read();
              if (done) break;
              if (value) {
                const chunk = new Uint8Array(value);
                inspector.push(chunk);
                yield chunk;
              }
            }
            inspector.finish();
            if (inspector.upstreamError) {
              streamError.status = "failed";
              streamError.code = "UPSTREAM_STREAM_ERROR";
            }
          } catch (error) {
            if (clientCancelled) {
              streamError.status = "cancelled";
              streamError.code = "CLIENT_CANCELLED";
            } else if (timedOut) {
              streamError.status = "failed";
              streamError.code = "UPSTREAM_TIMEOUT";
            } else {
              streamError.status = "failed";
              streamError.code = "UPSTREAM_STREAM_FAILED";
            }
            throw error instanceof Error ? error : new Error("inference stream failed");
          } finally {
            if (
              streamError.status === "completed" &&
              (clientCancelled || reply.raw.destroyed || (controller.signal.aborted && timedOut))
            ) {
              streamError.status = clientCancelled ? "cancelled" : "failed";
              streamError.code = clientCancelled
                ? "CLIENT_CANCELLED"
                : timedOut
                  ? "UPSTREAM_TIMEOUT"
                  : "UPSTREAM_STREAM_INTERRUPTED";
            }
            cleanup();
            if (!controller.signal.aborted) controller.abort();
            inspector.finish();
            const tokens = resolveTokenAccounting(
              inspector.usage,
              prepared.estimatedInputTokens,
              inspector.outputChars,
            );
            const actualModel = inspector.model ?? requestedModel;
            try {
              await finalizeOnce({
                status: streamError.status,
                inputTokens: tokens.inputTokens,
                outputTokens: tokens.outputTokens,
                totalTokens: tokens.totalTokens,
                actualModel,
                upstreamStatus: upstream.status,
                errorCode: streamError.code,
                durationMs: safeDurationMs(startedAt),
              });
            } catch {
              request.log.error({ requestId }, "inference accounting finalization failed");
            }
            try {
              await reader.cancel();
            } catch {
              // ignore
            }
            try {
              reader.releaseLock();
            } catch {
              // ignore
            }
          }
        })(),
        { objectMode: false },
      );
      return reply.send(stream);
    },
  );
}
