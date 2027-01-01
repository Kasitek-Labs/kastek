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
} from "../billing/service.js";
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
    const monthlyLimit = snapshot.meters.web_search?.limit;
    const monthlyUsed = snapshot.meters.web_search?.used;
    if (
      monthlyLimit != null &&
      Number(monthlyLimit) > 0 &&
      monthlyUsed != null &&
      Number(monthlyUsed) >= Number(monthlyLimit)
    ) {
      throw new CloudHttpError(429, "SEARCH_QUOTA_EXCEEDED", "Monthly managed web search limit reached", {
        details: { used: monthlyUsed, limit: monthlyLimit },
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
    let settled = false;
    const release = async (reason: string) => {
      if (settled) return;
      settled = true;
      try {
        await billing.releaseCreditReservation(reservationId, {
          tenantId: grant.workspaceId,
          reason,
        });
      } catch (error) {
        request.log.error(
          { requestId, message: error instanceof Error ? error.message.slice(0, 200) : "release failed" },
          "search credit release failed",
        );
      }
    };

    let results: ManagedSearchResult[];
    try {
      results = await callUpstream(search.provider, search.apiKey, input, fetchImpl, search.timeoutMs);
    } catch (error) {
      await release("search_upstream_failed");
      throw error;
    }

    settled = true;
    try {
      await billing.settleCreditReservation(reservationId, {
        tenantId: grant.workspaceId,
        actualMicroUsd: reservedMicroUsd.toString(),
        meterKey: "agent_web_search_cost",
        reference: requestId,
        metadata: {
          provider: search.provider,
          resultCount: results.length,
          queryCount: 1,
        },
      });
    } catch (error) {
      request.log.error(
        { requestId, message: error instanceof Error ? error.message.slice(0, 200) : "settlement failed" },
        "search credit settlement failed",
      );
    }
    try {
      await billing.usage({
        tenantId: grant.workspaceId,
        meterKey: "web_search",
        quantity: "1",
        occurredAt: new Date().toISOString(),
        sourceType: "managed_search",
        sourceId: requestId,
        idempotencyKey: `search-count:${requestId}`,
        metadata: { provider: search.provider },
      });
    } catch (error) {
      request.log.error(
        { requestId, message: error instanceof Error ? error.message.slice(0, 200) : "usage failed" },
        "search usage meter record failed",
      );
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
