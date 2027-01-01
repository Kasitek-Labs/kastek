import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { CloudConfig } from "../config.js";
import { CloudHttpError } from "../http/errors.js";
import type { FetchLike } from "../hosts/verify.js";
import type { CloudStore } from "../store/types.js";
import type { CloudBillingClient } from "../billing/client.js";
import {
  billingHttpError,
  canUseManagedWebSearch,
  loadWorkspaceBilling,
  managedSearchQuota,
} from "../billing/service.js";
import {
  commitStoredCountIntent,
  releaseStoredCountIntent,
  releaseStoredSettlementIntent,
  settleStoredSettlementIntent,
  type SettlementIntentRecord,
} from "../billing/settlement.js";
import { authenticateInferenceGrant } from "../inference/grant-auth.js";
import { applyMarkupMicroUsd } from "../inference/model-catalog.js";

const searchRequestSchema = z
  .object({
    query: z.string().trim().min(1).max(500),
    maxResults: z.number().int().min(1).max(10).optional(),
    allowedDomains: z.array(z.string().trim().min(1).max(253)).max(20).optional(),
    blockedDomains: z.array(z.string().trim().min(1).max(253)).max(20).optional(),
    safeSearch: z.boolean().optional(),
  })
  .strict();

export interface ManagedSearchResult {
  title: string;
  url: string;
  snippet: string;
  publishedAt?: string;
  score?: number;
}

type SearchProviderId = "tavily" | "brave" | "exa";

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function boundedText(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function normalizeDomain(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/^[*.]+/, "")
    .replace(/\.+$/, "");
}

function domainMatches(hostname: string, domain: string): boolean {
  const host = hostname.toLowerCase();
  const target = normalizeDomain(domain);
  if (!target) return false;
  return host === target || host.endsWith(`.${target}`);
}

function filterResults(
  results: ManagedSearchResult[],
  input: {
    allowedDomains?: string[];
    blockedDomains?: string[];
    maxResults: number;
  },
): ManagedSearchResult[] {
  const allowed = (input.allowedDomains ?? []).map(normalizeDomain).filter(Boolean);
  const blocked = (input.blockedDomains ?? []).map(normalizeDomain).filter(Boolean);
  const filtered: ManagedSearchResult[] = [];
  for (const result of results) {
    let hostname = "";
    try {
      const url = new URL(result.url);
      if (!["http:", "https:"].includes(url.protocol)) continue;
      hostname = url.hostname;
    } catch {
      continue;
    }
    if (allowed.length > 0 && !allowed.some((domain) => domainMatches(hostname, domain)))
      continue;
    if (blocked.length > 0 && blocked.some((domain) => domainMatches(hostname, domain)))
      continue;
    filtered.push(result);
    if (filtered.length >= input.maxResults) break;
  }
  return filtered;
}

function normalizeResult(raw: Record<string, unknown>): ManagedSearchResult | null {
  const url = boundedText(raw.url, 2_000);
  if (!url) return null;
  const title = boundedText(raw.title, 300) || url;
  const snippet =
    boundedText(raw.snippet, 2_000) ||
    boundedText(raw.content, 2_000) ||
    boundedText(raw.description, 2_000) ||
    boundedText(raw.text, 2_000);
  const publishedAt =
    boundedText(raw.publishedAt, 64) ||
    boundedText(raw.published_date, 64) ||
    boundedText(raw.page_age, 64);
  const score =
    typeof raw.score === "number" && Number.isFinite(raw.score) ? raw.score : undefined;
  return {
    title,
    url,
    snippet,
    ...(publishedAt ? { publishedAt } : {}),
    ...(score !== undefined ? { score } : {}),
  };
}

async function callUpstream(
  provider: SearchProviderId,
  apiKey: string,
  input: z.infer<typeof searchRequestSchema>,
  fetchImpl: FetchLike,
  timeoutMs: number,
): Promise<ManagedSearchResult[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const maxResults = input.maxResults ?? 5;
  try {
    let response: Response;
    if (provider === "tavily") {
      response = await fetchImpl("https://api.tavily.com/search", {
        method: "POST",
        headers: {
          authorization: `Bearer ${apiKey}`,
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify({
          query: input.query,
          max_results: maxResults,
          search_depth: "basic",
          include_answer: false,
          ...(input.allowedDomains?.length ? { include_domains: input.allowedDomains } : {}),
          ...(input.blockedDomains?.length ? { exclude_domains: input.blockedDomains } : {}),
        }),
        signal: controller.signal,
        redirect: "manual",
      });
    } else if (provider === "brave") {
      const url = new URL("https://api.search.brave.com/res/v1/web/search");
      url.searchParams.set("q", input.query);
      url.searchParams.set("count", String(maxResults));
      url.searchParams.set("safesearch", input.safeSearch === false ? "off" : "strict");
      response = await fetchImpl(url.toString(), {
        method: "GET",
        headers: {
          "x-subscription-token": apiKey,
          accept: "application/json",
        },
        signal: controller.signal,
        redirect: "manual",
      });
    } else {
      response = await fetchImpl("https://api.exa.ai/search", {
        method: "POST",
        headers: {
          "x-api-key": apiKey,
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify({
          query: input.query,
          numResults: maxResults,
          type: "auto",
          ...(input.allowedDomains?.length ? { includeDomains: input.allowedDomains } : {}),
          ...(input.blockedDomains?.length ? { excludeDomains: input.blockedDomains } : {}),
        }),
        signal: controller.signal,
        redirect: "manual",
      });
    }
    if (response.status >= 300 && response.status < 400)
      throw new CloudHttpError(502, "SEARCH_UPSTREAM_REDIRECT_BLOCKED", "Search upstream redirects are not followed");
    if (!response.ok)
      throw new CloudHttpError(502, "SEARCH_UPSTREAM_UNAVAILABLE", "Managed web search upstream is unavailable");
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new CloudHttpError(502, "SEARCH_UPSTREAM_INVALID_RESPONSE", "Managed web search returned an invalid response");
    }
    const rows =
      provider === "tavily"
        ? isRecord(payload) && Array.isArray(payload.results)
          ? payload.results
          : null
        : provider === "brave"
          ? isRecord(payload) &&
            isRecord(payload.web) &&
            Array.isArray(payload.web.results)
            ? payload.web.results
            : null
          : isRecord(payload) && Array.isArray(payload.results)
            ? payload.results
            : null;
    if (!rows)
      throw new CloudHttpError(502, "SEARCH_UPSTREAM_INVALID_RESPONSE", "Managed web search returned an invalid response");
    const normalized: ManagedSearchResult[] = [];
    for (const row of rows) {
      if (!isRecord(row)) continue;
      const item = normalizeResult(row);
      if (item) normalized.push(item);
    }
    return filterResults(normalized, {
      allowedDomains: input.allowedDomains,
      blockedDomains: input.blockedDomains,
      maxResults,
    });
  } catch (error) {
    if (error instanceof CloudHttpError) throw error;
    if (controller.signal.aborted)
      throw new CloudHttpError(504, "SEARCH_TIMEOUT", "Managed web search timed out");
    throw new CloudHttpError(502, "SEARCH_UPSTREAM_UNAVAILABLE", "Managed web search upstream is unavailable");
  } finally {
    clearTimeout(timer);
  }
}

export function registerSearchRoutes(
  app: FastifyInstance,
  options: {
    config: CloudConfig;
    store: CloudStore;
    fetchImpl: FetchLike;
    billing?: CloudBillingClient | null;
  },
): void {
  const { config, store, fetchImpl, billing } = options;

  app.post("/v1/search", async (request, reply) => {
    const requestId = randomUUID();
    reply.header("x-kasitek-request-id", requestId);
    const { grant } = await authenticateInferenceGrant(store, config, request);
    const input = searchRequestSchema.parse(request.body ?? {});
    const search = config.search;
    if (!search.enabled || !search.provider || !search.apiKey) {
      throw new CloudHttpError(
        503,
        "SEARCH_NOT_CONFIGURED",
        "Managed web search is not configured for this gateway",
      );
    }
    if (!billing) {
      throw new CloudHttpError(
        503,
        "BILLING_NOT_CONFIGURED",
        "Managed web search requires the billing service to be configured",
      );
    }
    const snapshot = await loadWorkspaceBilling(store, billing, grant.workspaceId, { config });
    if (!canUseManagedWebSearch(snapshot)) {
      throw new CloudHttpError(
        402,
        "PLAN_REQUIRED",
        "Managed web search requires a Starter plan or higher",
        { details: { feature: "agents.feature.web_search", requiredPlan: "kasitek-starter" } },
      );
    }
    const quota = managedSearchQuota(snapshot);
    if (quota.exceeded) {
      throw new CloudHttpError(429, "SEARCH_QUOTA_EXCEEDED", "Monthly managed web search limit reached", {
        details: { used: quota.used, limit: quota.limit },
      });
    }

    const reservedMicroUsd = Math.max(
      1,
      applyMarkupMicroUsd(search.baseCostMicroUsd, config.inference.markupBps),
    );
    let reservation;
    try {
      reservation = await billing.reserveCredits({
        tenantId: grant.workspaceId,
        workspaceId: grant.workspaceId,
        amountMicroUsd: reservedMicroUsd.toString(),
        reference: requestId,
        idempotencyKey: `search:${requestId}`,
        ttlSeconds: Math.max(30, Math.ceil(search.timeoutMs / 1000) + 10),
        metadata: {
          kind: "web_search",
          provider: search.provider,
          queryCount: 1,
          requestId,
        },
      });
    } catch (error) {
      throw billingHttpError(error);
    }
    if (!reservation.reserved || !reservation.reservationId) {
      throw new CloudHttpError(402, "INSUFFICIENT_CREDITS", "Insufficient AI credits for web search", {
        details: {
          availableMicroUsd: reservation.availableMicroUsd,
          requiredMicroUsd: reservation.requiredMicroUsd,
          topUpRequired: true,
        },
      });
    }
    const reservationId = reservation.reservationId;
    const countIdempotencyKey = `search-count:${requestId}`;
    let settlementRecord: SettlementIntentRecord;
    try {
      settlementRecord = await store.createSettlementIntent({
        workspaceId: grant.workspaceId,
        kind: "search",
        reference: requestId,
        reservationId,
        reservedMicroUsd: reservation.reservedMicroUsd || reservedMicroUsd.toString(),
        pricingBasis: {
          version: "nexus-search-v1",
          meterKey: "agent_web_search_cost",
          markupBps: config.inference.markupBps,
          provider: search.provider,
          baseCostMicroUsd: search.baseCostMicroUsd,
        },
        metadata: {
          provider: search.provider,
          queryCount: 1,
          requestId,
          workspaceId: grant.workspaceId,
        },
        countIdempotencyKey,
        countUsageIdempotencyKey: countIdempotencyKey,
      });
    } catch (error) {
      await billing
        .releaseCreditReservation(reservationId, {
          tenantId: grant.workspaceId,
          reason: "settlement_intent_unavailable",
        })
        .catch(() => undefined);
      request.log.error(
        { requestId, message: error instanceof Error ? error.message.slice(0, 200) : "intent create failed" },
        "search settlement intent could not be created",
      );
      throw new CloudHttpError(503, "ACCOUNTING_UNAVAILABLE", "Search usage could not be recorded");
    }
    let billingFinalized = false;
    const settlementLog = {
      error: (fields: Record<string, unknown>, message?: string) =>
        request.log.error({ requestId, ...fields }, message),
    };
    const release = async (
      reason: string,
      options: { releaseCount?: boolean } = {},
    ) => {
      if (billingFinalized) return;
      billingFinalized = true;
      let pendingRecord: SettlementIntentRecord | null = null;
      try {
        pendingRecord = await store.markSettlementReleasePending({
          workspaceId: grant.workspaceId,
          reference: requestId,
          reason,
          ...(options.releaseCount ? { releaseCount: true } : {}),
        });
      } catch (error) {
        request.log.error(
          { requestId, message: error instanceof Error ? error.message.slice(0, 200) : "intent persist failed" },
          "search release intent could not be persisted",
        );
      }
      const observed = pendingRecord ?? settlementRecord;
      const countReleaseEligible =
        options.releaseCount === true &&
        Boolean(settlementRecord.countIdempotencyKey) &&
        (observed.countStatus === "none" ||
          observed.countStatus === "reserve_pending" ||
          observed.countStatus === "held" ||
          observed.countStatus === "provider_active" ||
          observed.countStatus === "commit_pending" ||
          observed.countStatus === "release_pending");
      const record: SettlementIntentRecord = pendingRecord ?? {
        ...settlementRecord,
        status: "release_pending",
        releaseReason: reason,
        ...(countReleaseEligible
          ? {
              countStatus: "release_pending" as const,
              countReleaseReason: reason,
              countNextAttemptAt: settlementRecord.countNextAttemptAt,
            }
          : {}),
      };
      await releaseStoredSettlementIntent({
        store,
        billing,
        record,
        log: settlementLog,
      });
      if (record.countStatus === "release_pending") {
        await releaseStoredCountIntent({
          store,
          billing,
          record,
          log: settlementLog,
        });
      }
    };

    // Reserve the monthly search slot atomically before any provider call.
    // The durable intent already carries the stable count key; the credit
    // reservation is released if the count cannot be held.
    try {
      const admission = await billing.reserveCount({
        tenantId: grant.workspaceId,
        meterKey: "web_search",
        quantity: "1",
        workspaceId: grant.workspaceId,
        reference: requestId,
        idempotencyKey: countIdempotencyKey,
        usageIdempotencyKey: countIdempotencyKey,
        metadata: {
          provider: search.provider,
          queryCount: 1,
          requestId,
          workspaceId: grant.workspaceId,
        },
      });
      if (!admission.admitted || !admission.reservationId) {
        await release("search_quota_exceeded", { releaseCount: true });
        throw new CloudHttpError(
          429,
          "SEARCH_QUOTA_EXCEEDED",
          "Monthly managed web search limit reached",
          {
            details: {
              used: Number(admission.used),
              limit: admission.limit === null ? null : Number(admission.limit),
              pending: Number(admission.pending),
              remaining:
                admission.remaining === null ? null : Number(admission.remaining),
            },
          },
        );
      }
      const recorded = await store.recordSettlementCountReservation({
        workspaceId: grant.workspaceId,
        reference: requestId,
        countReservationId: admission.reservationId,
        countIdempotencyKey,
        countUsageIdempotencyKey: countIdempotencyKey,
      });
      if (!recorded || recorded.countStatus !== "held") {
        throw new Error("Search count reservation could not be persisted");
      }
      settlementRecord = recorded;
    } catch (error) {
      if (error instanceof CloudHttpError) throw error;
      await release("search_count_unavailable", { releaseCount: true });
      throw billingHttpError(error);
    }

    // Persist that provider work may start before issuing the upstream call so
    // a later crash with no priced result is treated as ambiguous rather than
    // releasing a count hold that may have been consumed.
    try {
      const providerStarted = await store.markSettlementCountProviderStarted(
        grant.workspaceId,
        requestId,
      );
      if (!providerStarted || providerStarted.countStatus !== "provider_active") {
        throw new Error("Search provider start could not be persisted");
      }
      settlementRecord = providerStarted;
    } catch (error) {
      await release("search_provider_not_started", { releaseCount: true });
      request.log.error(
        { requestId, message: error instanceof Error ? error.message.slice(0, 200) : "intent persist failed" },
        "search provider start could not be persisted",
      );
      throw new CloudHttpError(503, "ACCOUNTING_UNAVAILABLE", "Search usage could not be recorded");
    }

    let results: ManagedSearchResult[];
    try {
      results = await callUpstream(search.provider, search.apiKey, input, fetchImpl, search.timeoutMs);
    } catch (error) {
      await release("search_upstream_failed", { releaseCount: true });
      throw error;
    }

    if (!billingFinalized) {
      billingFinalized = true;
      const metadata = {
        provider: search.provider,
        resultCount: results.length,
        queryCount: 1,
      };
      let pendingRecord: SettlementIntentRecord | null = null;
      try {
        pendingRecord = await store.markSettlementPending({
          workspaceId: grant.workspaceId,
          reference: requestId,
          actualMicroUsd: reservedMicroUsd.toString(),
          meterKey: "agent_web_search_cost",
          usage: { ...metadata },
          metadata,
          commitCount: true,
        });
      } catch (error) {
        request.log.error(
          { requestId, message: error instanceof Error ? error.message.slice(0, 200) : "intent persist failed" },
          "search settlement intent could not be persisted",
        );
      }
      const record =
        pendingRecord ?? {
          ...settlementRecord,
          actualMicroUsd: reservedMicroUsd.toString(),
          meterKey: "agent_web_search_cost",
          usage: { ...metadata },
          metadata: { ...settlementRecord.metadata, ...metadata },
          countStatus: "commit_pending" as const,
        };
      await settleStoredSettlementIntent({
        store,
        billing,
        record,
        log: settlementLog,
      });
      if (record.countStatus === "commit_pending") {
        await commitStoredCountIntent({
          store,
          billing,
          record,
          log: settlementLog,
        });
      }
    }

    reply.header("x-kasitek-cost-micro-usd", String(reservedMicroUsd));
    reply.header("x-kasitek-search-provider", search.provider);
    reply.header("cache-control", "no-store");
    return {
      provider: search.provider,
      query: input.query,
      results,
      costMicroUsd: reservedMicroUsd.toString(),
    };
  });
}
