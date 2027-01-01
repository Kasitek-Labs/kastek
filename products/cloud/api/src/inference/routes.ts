import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import type {
  CloudInferenceAllowance,
  CloudInferenceBillingStatus,
  CloudInferenceGrant,
  CloudInferenceModelSummary,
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
import type { CloudBillingClient } from "../billing/client.js";
import {
  billingHttpError,
  canUseManagedWebSearch,
  creditAvailableMicroUsd,
  isPaidPlanSnapshot,
  loadWorkspaceBilling,
} from "../billing/service.js";
import {
  releaseStoredSettlementIntent,
  settleStoredSettlementIntent,
  type SettlementIntentRecord,
} from "../billing/settlement.js";
import type {
  InferenceAdmissionResult,
  InferenceFinalizationInput,
  InferenceGrantRecord,
  InferencePolicyOverrides,
  InferencePolicyRecord,
} from "./types.js";
import { authenticateInferenceGrant } from "./grant-auth.js";
import {
  createWorkspaceInferenceGrant,
  publicInferenceGrant,
} from "./grants.js";
import { managedInferenceConstraints } from "./constraints.js";
import {
  catalogPricingConfig,
  computeActualChargeMicroUsd,
  createModelCatalog,
  customerRatePerMillionMicroUsd,
  defaultCatalogModel,
  estimateReservationMicroUsd,
  type CatalogModel,
} from "./model-catalog.js";
import {
  MANAGED_INFERENCE_LABEL,
  MANAGED_INFERENCE_MODEL,
  InferenceStreamInspector,
  effectiveInferenceLimits,
  estimateResponseOutputChars,
  estimateTokens,
  extractActualModel,
  mapUpstreamStatus,
  parseUpstreamCostUsd,
  parseUpstreamUsage,
  resolveTokenAccounting,
  sanitizeInferenceChatRequest,
  type InferenceModelCapabilities,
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
  billing?: CloudInferenceBillingStatus,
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
    search: {
      configured: Boolean(config.search.enabled && config.search.provider && config.search.apiKey),
      endpoint: `${config.inference.publicUrl}/v1/search`,
    },
    ...(billing ? { billing } : {}),
  };
}

function requireWorkspaceManager(role: string): void {
  if (role !== "owner" && role !== "admin") {
    throw new CloudHttpError(403, "FORBIDDEN", "Workspace owner or admin role required");
  }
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
    billing?: CloudBillingClient | null;
  },
): void {
  const { config, store, principalFor, fetchImpl, billing } = options;
  const inferenceConfig = config.inference;
  const modelCatalog = createModelCatalog({
    fetchImpl,
    config: catalogPricingConfig(inferenceConfig),
  });

  app.get("/v1/inference/models", async (request, reply) => {
    const { grant } = await authenticateInferenceGrant(store, config, request, {
      requireFreeApiKey: true,
    });
    const query = (request.query ?? {}) as Record<string, unknown>;
    let catalogModels: CatalogModel[];
    try {
      catalogModels = await modelCatalog.list({
        refresh: query.refresh === "true" || query.refresh === "1",
      });
    } catch {
      catalogModels = [defaultCatalogModel(inferenceConfig.model)];
    }
    const visibleModels = billing
      ? catalogModels
      : catalogModels.filter((model) => model.tier === "free");
    let snapshot = null;
    if (billing) {
      try {
        snapshot = await loadWorkspaceBilling(store, billing, grant.workspaceId, { config });
      } catch {
        snapshot = null;
      }
    }
    const paidPlan = snapshot ? isPaidPlanSnapshot(snapshot) : false;
    const hasCredits = snapshot ? creditAvailableMicroUsd(snapshot) > 0n : false;
    const models: CloudInferenceModelSummary[] = visibleModels.map((model) => {
      const available =
        model.tier === "free"
          ? true
          : model.tier === "free_credit"
            ? hasCredits
            : paidPlan && hasCredits;
      return {
        id: model.id,
        name: model.name,
        free: model.tier === "free",
        ...(model.contextLength !== undefined
          ? { contextLength: model.contextLength }
          : {}),
        ...(model.reasoningEfforts?.length
          ? { reasoningEfforts: model.reasoningEfforts }
          : {}),
        tier: model.tier,
        available,
        requiresCredits: model.tier !== "free",
        requiresUpgrade: model.tier === "paid",
        pricing: {
          inputMicroUsdPerMillion: customerRatePerMillionMicroUsd(
            model.inputMicroUsdPerMillion,
            inferenceConfig.markupBps,
          ),
          outputMicroUsdPerMillion: customerRatePerMillionMicroUsd(
            model.outputMicroUsdPerMillion,
            inferenceConfig.markupBps,
          ),
        },
      };
    });
    reply.header("cache-control", "no-store");
    return {
      defaultModel: inferenceConfig.model,
      models,
      constraints: managedInferenceConstraints(inferenceConfig, visibleModels),
    };
  });

  app.get("/api/v1/workspaces/:workspaceId/inference", async (request): Promise<{ inference: CloudInferenceStatus }> => {
    const account = await principalFor(request);
    const { workspaceId } = request.params as { workspaceId: string };
    await requireWorkspace(store, account.id, workspaceId);
    let billingStatus: CloudInferenceBillingStatus | undefined;
    if (billing) {
      try {
        const snapshot = config.core
          ? await loadWorkspaceBilling(store, billing, workspaceId, { config })
          : await billing.snapshot(workspaceId);
        billingStatus = {
          configured: true,
          linked: true,
          planKey: snapshot.plan?.key ?? null,
          planName: snapshot.plan?.name ?? null,
          access: snapshot.access,
          canUsePaidModels: isPaidPlanSnapshot(snapshot),
          canUseManagedSearch: canUseManagedWebSearch(snapshot),
          credits: snapshot.credits,
        };
      } catch {
        billingStatus = {
          configured: true,
          linked: false,
          planKey: null,
          planName: null,
          access: null,
          canUsePaidModels: false,
          canUseManagedSearch: false,
          credits: null,
        };
      }
    }
    return {
      inference: await buildStatus(config, store, workspaceId, new Date(), billingStatus),
    };
  });

  app.post(
    "/api/v1/workspaces/:workspaceId/inference/grants",
    async (request, reply): Promise<{ grant: CloudInferenceGrant; token: string }> => {
      const account = await principalFor(request);
      const { workspaceId } = request.params as { workspaceId: string };
      const workspace = await requireWorkspace(store, account.id, workspaceId);
      requireWorkspaceManager(workspace.role);
      const input = createGrantSchema.parse(request.body ?? {});
      const label = input.label ?? "Nexus inference";
      const created = await createWorkspaceInferenceGrant({
        store,
        config,
        workspaceId,
        accountId: account.id,
        label,
        ...(input.expiresInDays !== undefined ? { expiresInDays: input.expiresInDays } : {}),
      });
      reply.header("cache-control", "no-store");
      reply.code(201);
      return { grant: publicInferenceGrant(created.grant), token: created.token };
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
      const { grant, policy, apiKey: freeApiKey } = await authenticateInferenceGrant(
        store,
        config,
        request,
      );
      const bodyRecord =
        request.body && typeof request.body === "object" && !Array.isArray(request.body)
          ? (request.body as Record<string, unknown>)
          : null;
      const rawRequestedModel =
        typeof bodyRecord?.model === "string" ? bodyRecord.model.trim() : "";
      const rawReasoningEffort =
        typeof bodyRecord?.reasoning_effort === "string"
          ? bodyRecord.reasoning_effort.trim()
          : "";
      const selectsNonDefaultModel =
        Boolean(rawRequestedModel) && rawRequestedModel !== inferenceConfig.model;
      const requestsExplicitReasoningEffort =
        rawReasoningEffort !== "" && rawReasoningEffort.toLowerCase() !== "auto";
      let allowedModelIds: ReadonlySet<string> | undefined;
      let selectedCatalogModel: CatalogModel | null = null;
      let modelCapabilities: Map<string, InferenceModelCapabilities> | undefined;
      if (selectsNonDefaultModel || requestsExplicitReasoningEffort) {
        let catalogModels: CatalogModel[] = [];
        try {
          catalogModels = await modelCatalog.list();
        } catch {
          catalogModels = [];
        }
        const selectableModels = billing
          ? catalogModels
          : catalogModels.filter((entry) => entry.tier === "free");
        if (selectsNonDefaultModel) {
          allowedModelIds = new Set(selectableModels.map((entry) => entry.id));
          selectedCatalogModel =
            selectableModels.find((entry) => entry.id === rawRequestedModel) ?? null;
        }
        modelCapabilities = new Map<string, InferenceModelCapabilities>();
        for (const entry of selectableModels) {
          if (entry.reasoningEfforts?.length) {
            modelCapabilities.set(entry.id, { reasoningEfforts: entry.reasoningEfforts });
          }
        }
      }
      const sanitized = sanitizeInferenceChatRequest(
        request.body,
        inferenceConfig,
        allowedModelIds,
        modelCapabilities,
      );
      if (!sanitized.ok) {
        throw new CloudHttpError(sanitized.status, sanitized.code, sanitized.message, {
          ...(sanitized.details ? { details: sanitized.details } : {}),
        });
      }
      const prepared = sanitized.request;
      const requestedModel = prepared.model;
      const model =
        requestedModel === inferenceConfig.model
          ? defaultCatalogModel(inferenceConfig.model)
          : selectedCatalogModel ?? defaultCatalogModel(inferenceConfig.model);
      reply.header("x-kasitek-model-tier", model.tier);

      let upstreamApiKey: string;
      let upstreamBody = prepared.upstreamBody;
      let billingReservation: {
        reservationId: string;
        tenantId: string;
        reservedMicroUsd: string;
        model: CatalogModel;
      } | null = null;
      let settlementRecord: SettlementIntentRecord | null = null;
      let billingFinalized = false;
      const settlementLog = {
        error: (fields: Record<string, unknown>, message?: string) =>
          request.log.error({ requestId, ...fields }, message),
      };
      const settleBilling = async (
        actualMicroUsd: number,
        detail: Record<string, unknown>,
      ): Promise<void> => {
        if (!billing || !billingReservation || !settlementRecord || billingFinalized) return;
        billingFinalized = true;
        const metadata = {
          model: billingReservation.model.id,
          tier: billingReservation.model.tier,
          ...detail,
        };
        let pendingRecord: SettlementIntentRecord | null = null;
        try {
          pendingRecord = await store.markSettlementPending({
            workspaceId: grant.workspaceId,
            reference: requestId,
            actualMicroUsd: actualMicroUsd.toString(),
            meterKey: "agent_ai_cost",
            usage: { ...detail },
            metadata,
          });
        } catch (error) {
          request.log.error(
            {
              requestId,
              message: error instanceof Error ? error.message.slice(0, 200) : "intent persist failed",
            },
            "inference settlement intent could not be persisted",
          );
        }
        const record: SettlementIntentRecord =
          pendingRecord ?? {
            ...settlementRecord,
            actualMicroUsd: actualMicroUsd.toString(),
            meterKey: "agent_ai_cost",
            usage: { ...detail },
            metadata: { ...settlementRecord.metadata, ...metadata },
          };
        await settleStoredSettlementIntent({
          store,
          billing,
          record,
          log: settlementLog,
        });
      };
      const releaseBilling = async (reason: string): Promise<void> => {
        if (!billing || !billingReservation || !settlementRecord || billingFinalized) return;
        billingFinalized = true;
        let pendingRecord: SettlementIntentRecord | null = null;
        try {
          pendingRecord = await store.markSettlementReleasePending({
            workspaceId: grant.workspaceId,
            reference: requestId,
            reason,
          });
        } catch (error) {
          request.log.error(
            {
              requestId,
              message: error instanceof Error ? error.message.slice(0, 200) : "intent persist failed",
            },
            "inference release intent could not be persisted",
          );
        }
        const record: SettlementIntentRecord =
          pendingRecord ?? {
            ...settlementRecord,
            status: "release_pending",
            releaseReason: reason,
          };
        await releaseStoredSettlementIntent({
          store,
          billing,
          record,
          log: settlementLog,
        });
      };

      if (model.tier === "free") {
        if (!freeApiKey) {
          throw new CloudHttpError(
            503,
            "INFERENCE_NOT_CONFIGURED",
            "Platform inference is not configured: CLOUD_OPENROUTER_API_KEY is missing",
          );
        }
        upstreamApiKey = freeApiKey;
      } else {
        if (!billing) {
          throw new CloudHttpError(
            503,
            "BILLING_NOT_CONFIGURED",
            "Managed paid inference requires the billing service to be configured",
          );
        }
        const paidApiKey = inferenceConfig.paidOpenRouterApiKey;
        if (!paidApiKey) {
          throw new CloudHttpError(
            503,
            "PAID_INFERENCE_NOT_CONFIGURED",
            "Managed paid inference is not configured: CLOUD_INFERENCE_PAID_OPENROUTER_API_KEY is missing",
          );
        }
        const snapshot = await loadWorkspaceBilling(store, billing, grant.workspaceId, { config });
        if (model.tier === "paid" && !isPaidPlanSnapshot(snapshot)) {
          throw new CloudHttpError(402, "PLAN_REQUIRED", "Upgrade to a paid plan to use this model", {
            details: { model: model.id, tier: "paid", requiredPlan: "kasitek-starter" },
          });
        }
        const effectiveMaxOutputTokens =
          prepared.maxOutputTokens > 0
            ? prepared.maxOutputTokens
            : inferenceConfig.maxReservationOutputTokens;
        if (prepared.maxOutputTokens === 0) {
          upstreamBody = { ...prepared.upstreamBody, max_tokens: effectiveMaxOutputTokens };
        }
        const reservationMicroUsd = estimateReservationMicroUsd({
          model,
          inputTokens: prepared.estimatedInputTokens,
          maxOutputTokens: effectiveMaxOutputTokens,
          markupBps: inferenceConfig.markupBps,
        });
        let reservation;
        try {
          reservation = await billing.reserveCredits({
            tenantId: grant.workspaceId,
            workspaceId: grant.workspaceId,
            amountMicroUsd: reservationMicroUsd.toString(),
            reference: requestId,
            idempotencyKey: `inference:${requestId}`,
            ttlSeconds: Math.max(30, Math.ceil(inferenceConfig.requestTimeoutMs / 1000) + 15),
            metadata: {
              model: model.id,
              tier: model.tier,
              requestId,
              estimatedInputTokens: prepared.estimatedInputTokens,
              maxOutputTokens: effectiveMaxOutputTokens,
            },
          });
        } catch (error) {
          throw billingHttpError(error);
        }
        if (!reservation.reserved || !reservation.reservationId) {
          throw new CloudHttpError(402, "INSUFFICIENT_CREDITS", "Insufficient AI credits for this model", {
            details: {
              availableMicroUsd: reservation.availableMicroUsd,
              requiredMicroUsd: reservation.requiredMicroUsd,
              fallbackModel: inferenceConfig.model,
              topUpRequired: true,
            },
          });
        }
        billingReservation = {
          reservationId: reservation.reservationId,
          tenantId: grant.workspaceId,
          reservedMicroUsd: reservation.reservedMicroUsd,
          model,
        };
        try {
          settlementRecord = await store.createSettlementIntent({
            workspaceId: grant.workspaceId,
            kind: "inference",
            reference: requestId,
            reservationId: reservation.reservationId,
            reservedMicroUsd: reservation.reservedMicroUsd,
            pricingBasis: {
              version: "nexus-inference-v1",
              meterKey: "agent_ai_cost",
              markupBps: inferenceConfig.markupBps,
              model: model.id,
              tier: model.tier,
              inputMicroUsdPerMillion: model.inputMicroUsdPerMillion,
              outputMicroUsdPerMillion: model.outputMicroUsdPerMillion,
            },
            metadata: {
              model: model.id,
              tier: model.tier,
              requestId,
              estimatedInputTokens: prepared.estimatedInputTokens,
              maxOutputTokens: effectiveMaxOutputTokens,
            },
          });
        } catch (error) {
          await billing
            .releaseCreditReservation(reservation.reservationId, {
              tenantId: grant.workspaceId,
              reason: "settlement_intent_unavailable",
            })
            .catch(() => undefined);
          request.log.error(
            {
              requestId,
              message: error instanceof Error ? error.message.slice(0, 200) : "intent create failed",
            },
            "inference settlement intent could not be created",
          );
          throw new CloudHttpError(503, "ACCOUNTING_UNAVAILABLE", "Inference usage could not be recorded");
        }
        upstreamApiKey = paidApiKey;
      }

      const workspaceLimits = effectiveInferenceLimits(inferenceConfig, policy);
      const now = new Date();
      const reservationExpiresAt = new Date(now.getTime() + inferenceConfig.requestTimeoutMs + 10_000);
      // Reserve the estimated input plus only an explicit caller output limit.
      // When no output limit is set we must not reserve a model's full output
      // capacity; the finalizer reconciles actual upstream usage instead, and
      // the per-workspace concurrency limit bounds in-flight work.
      const reservedTokens = Math.max(1, prepared.estimatedInputTokens + prepared.maxOutputTokens);
      let admission: InferenceAdmissionResult;
      try {
        admission = await store.admitInferenceRequest({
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
      } catch (error) {
        await releaseBilling("admission_error");
        throw error;
      }
      if (!admission.admitted) {
        await releaseBilling("inference_not_admitted");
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
          headers: upstreamInferenceHeaders(upstreamApiKey, prepared.stream),
          body: JSON.stringify(upstreamBody),
          signal: controller.signal,
          redirect: "manual",
        });
      } catch {
        cleanup();
        if (clientCancelled) {
          await releaseBilling("client_cancelled");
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
          await releaseBilling("upstream_timeout");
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
        await releaseBilling("upstream_unavailable");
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
        await releaseBilling("upstream_redirect_blocked");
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
        await releaseBilling("upstream_error");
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
          await releaseBilling("upstream_invalid_response");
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
          await releaseBilling("upstream_invalid_response");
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
        if (billingReservation) {
          const actualCost = computeActualChargeMicroUsd({
            model: billingReservation.model,
            inputTokens: tokens.inputTokens,
            outputTokens: tokens.outputTokens,
            upstreamCostUsd: parseUpstreamCostUsd(responsePayload.usage),
            markupBps: inferenceConfig.markupBps,
          });
          await settleBilling(actualCost, {
            status: "completed",
            inputTokens: tokens.inputTokens,
            outputTokens: tokens.outputTokens,
            totalTokens: tokens.totalTokens,
          });
          reply.header("x-kasitek-cost-micro-usd", String(actualCost));
        }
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
        await releaseBilling("upstream_empty_stream");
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
        await releaseBilling(
          cancelled ? "client_cancelled" : timeout ? "upstream_timeout" : "upstream_stream_failed",
        );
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
      if (billingReservation)
        reply.header("x-kasitek-reserved-micro-usd", billingReservation.reservedMicroUsd);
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
            if (billingReservation) {
              const hasMeteredOutput =
                inspector.usage !== null ||
                inspector.costUsd !== null ||
                inspector.outputChars > 0;
              if (hasMeteredOutput) {
                const actualCost = computeActualChargeMicroUsd({
                  model: billingReservation.model,
                  inputTokens: tokens.inputTokens,
                  outputTokens: tokens.outputTokens,
                  upstreamCostUsd: inspector.costUsd,
                  markupBps: inferenceConfig.markupBps,
                });
                await settleBilling(actualCost, {
                  status: streamError.status,
                  stream: true,
                  inputTokens: tokens.inputTokens,
                  outputTokens: tokens.outputTokens,
                  totalTokens: tokens.totalTokens,
                });
              } else {
                await releaseBilling(
                  streamError.code ??
                    (streamError.status === "cancelled" ? "client_cancelled" : "upstream_stream_failed"),
                );
              }
            }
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
