import type { Pool } from "pg";
import { createId } from "@paralleldrive/cuid2";
import {
  canonicalJson,
  SerdeFloat,
  wireInteger,
  integer,
} from "@kasitek-labs/server-support/json";
import { readConfig, type CoreConfig } from "../../config.js";
import { decryptSocialSecret } from "../../integrations/crypto.js";
import { getSocialPost, listSocialPosts } from "./posts.js";
import { bad, parseOptionalDatetime, trimmed } from "./common.js";
import { epochMicros } from "../../analytics/facts.js";
import { facebookPublishedMutationTarget, type ProviderOptions } from "./provider-publishing.js";
import {
  NORMALIZED_INSIGHT_METRICS as SHARED_NORMALIZED_INSIGHT_METRICS,
  fetchProviderMetrics as sharedFetchProviderMetrics,
  numericValue,
} from "@kasitek-labs/channel-providers";
import { withProviderErrorsAsync } from "../../integrations/provider-permissions.js";
import { SQL } from "./insights-sql.js";
import type { SocialPost, SocialPublishJob } from "./types.js";
import {
  extractChannelsConnectionId,
  growthChannelsClient,
  toChannelsPlatform,
} from "../channels-client.js";
export const NORMALIZED_INSIGHT_METRICS: readonly string[] = [...SHARED_NORMALIZED_INSIGHT_METRICS];
export { numericValue };
export interface SocialPostInsightsFilters {
  platform: string | null;
  metricKeys: string[] | null;
  publishedFrom: Date | null;
  publishedTo: Date | null;
}
export interface InsightOptions extends ProviderOptions {
  config?: CoreConfig;
}
interface Observation {
  id: string;
  org_id: string;
  post_id: string;
  publish_job_id: string;
  platform: string;
  metric_key: string;
  value: string | number | bigint | null;
  availability: string;
  provider_metric_key: string | null;
  observation_key: string;
  observed_at: Date;
  fetched_at: Date;
  window_start: Date | null;
  window_end: Date | null;
  adapter_version: string;
  metadata: unknown;
}
interface SyncState {
  platform: string;
  status: string;
  retryable: boolean;
  consecutive_failures: number;
  last_attempt_at: Date | null;
  last_success_at: Date | null;
  next_retry_at: Date | null;
  last_error_code: string | null;
  last_error_message: string | null;
}
interface Metric {
  metricKey: string;
  value: number | bigint | null;
  availability: string;
  providerMetricKey: string | null;
  observedAt: Date;
  fetchedAt: Date;
  windowStart: Date | null;
  windowEnd: Date | null;
  previousValue: number | bigint | null;
  absoluteChange: number | bigint | null;
  percentageChange: SerdeFloat | null;
  history: {
    value: number | bigint | null;
    availability: string;
    observedAt: Date;
    fetchedAt: Date;
  }[];
}
interface PlatformInsights {
  platform: string;
  publishedAt: Date | null;
  dataStatus: string;
  syncStatus: string;
  syncRetryable: boolean;
  syncAttemptCount: number;
  lastSyncAt: Date | null;
  nextRetryAt: Date | null;
  syncErrorCode: string | null;
  metrics: Metric[];
}
export interface SocialPostInsights {
  postId: string;
  title: string | null;
  contentPreview: string;
  publishedAt: Date | null;
  platforms: PlatformInsights[];
  generatedAt: Date;
}
const exactTime = (value: Date | null) =>
  value === null ? -(1n << 100n) : epochMicros(value);
export function parseInsightsFilters(
  platform?: string | null,
  metrics?: string | null,
  from?: string | null,
  to?: string | null,
): SocialPostInsightsFilters {
  const normalized =
    trimmed(platform)?.replace(/[a-z]/g, (char) => char.toUpperCase()) ?? null;
  const keys =
    metrics
      ?.split(",")
      .map((value) =>
        value.trim().replace(/[A-Z]/g, (char) => char.toLowerCase()),
      )
      .filter(Boolean) ?? [];
  for (const key of keys)
    if (!NORMALIZED_INSIGHT_METRICS.includes(key))
      throw bad(`Invalid insight metric: ${key}`);
  const parse = (value: string | null | undefined, label: string) => {
    try {
      return parseOptionalDatetime(value);
    } catch {
      throw bad(`Invalid ${label} date`);
    }
  };
  const publishedFrom = parse(from, "publishedFrom"),
    publishedTo = parse(to, "publishedTo");
  if (
    publishedFrom &&
    publishedTo &&
    exactTime(publishedFrom) > exactTime(publishedTo)
  )
    throw bad("publishedFrom must be before publishedTo");
  return {
    platform: normalized,
    metricKeys: keys.length ? keys : null,
    publishedFrom,
    publishedTo,
  };
}
async function latestObservations(
  pool: Pool,
  org: string,
  post: string,
  filters: SocialPostInsightsFilters,
): Promise<Observation[]> {
  const params: unknown[] = [org, post];
  let query = SQL[0] + "$1" + SQL[1] + "$2";
  if (filters.platform) {
    params.push(filters.platform);
    query += SQL[2] + `$${params.length}` + SQL[3];
  }
  if (filters.metricKeys) {
    query +=
      SQL[4] +
      filters.metricKeys
        .map((key) => {
          params.push(key);
          return `$${params.length}`;
        })
        .join(", ") +
      ")";
  }
  query += SQL[5];
  return (await pool.query<Observation>(query, params)).rows;
}
async function loadSyncStates(
  pool: Pool,
  org: string,
): Promise<Map<string, SyncState>> {
  const rows = (await pool.query<SyncState>(SQL[6], [org])).rows;
  return new Map(rows.map((row) => [row.platform, row]));
}
function buildPostInsights(
  post: SocialPost,
  rows: Observation[],
  filters: SocialPostInsightsFilters,
  states: Map<string, SyncState>,
): SocialPostInsights {
  const grouped = new Map<string, Observation[]>();
  for (const row of rows) {
    const key = `${row.publish_job_id}\0${row.metric_key}`;
    grouped.set(key, [...(grouped.get(key) ?? []), row]);
  }
  const byJob = new Map<string, Metric[]>();
  for (const [, items] of [...grouped].sort(([a], [b]) => a.localeCompare(b))) {
    items.sort((a, b) =>
      exactTime(a.observed_at) > exactTime(b.observed_at)
        ? -1
        : exactTime(a.observed_at) < exactTime(b.observed_at)
          ? 1
          : 0,
    );
    const latest = items[0]!,
      previous = items[1];
    const value = latest.value === null ? null : wireInteger(latest.value),
      previousValue =
        previous?.value == null ? null : wireInteger(previous.value);
    const difference =
      value !== null && previousValue !== null
        ? integer(value) - integer(previousValue)
        : null;
    const metric: Metric = {
      metricKey: latest.metric_key,
      value,
      availability: latest.availability,
      providerMetricKey: latest.provider_metric_key,
      observedAt: latest.observed_at,
      fetchedAt: latest.fetched_at,
      windowStart: latest.window_start,
      windowEnd: latest.window_end,
      previousValue,
      absoluteChange: difference === null ? null : wireInteger(difference),
      percentageChange:
        difference === null || integer(previousValue!) === 0n
          ? null
          : new SerdeFloat(
              (Number(difference) / Number(integer(previousValue!))) * 100,
            ),
      history: items.map((item) => ({
        value: item.value === null ? null : wireInteger(item.value),
        availability: item.availability,
        observedAt: item.observed_at,
        fetchedAt: item.fetched_at,
      })),
    };
    byJob.set(latest.publish_job_id, [
      ...(byJob.get(latest.publish_job_id) ?? []),
      metric,
    ]);
  }
  const jobs = post.publishJobs
    .filter(
      (job) =>
        job.status === "PUBLISHED" &&
        job.external_post_id !== null &&
        (!filters.platform || job.platform === filters.platform),
    )
    .sort((a, b) =>
      exactTime(a.published_at) > exactTime(b.published_at)
        ? -1
        : exactTime(a.published_at) < exactTime(b.published_at)
          ? 1
          : 0,
    );
  const selected = new Map<string, SocialPublishJob>();
  for (const job of jobs)
    if (!selected.has(job.platform)) selected.set(job.platform, job);
  const platforms = [...selected]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([platform, job]) => {
      const metrics = (byJob.get(job.id) ?? [])
        .filter(
          (metric) =>
            !filters.metricKeys ||
            filters.metricKeys.includes(metric.metricKey),
        )
        .sort((a, b) => a.metricKey.localeCompare(b.metricKey));
      const state = states.get(platform);
      return {
        platform,
        publishedAt: job.published_at,
        dataStatus: !metrics.length
          ? "not_synced"
          : metrics.some((metric) => metric.value !== null)
            ? "available"
            : metrics[0]!.availability,
        syncStatus: state?.status ?? "IDLE",
        syncRetryable: state?.retryable ?? false,
        syncAttemptCount: state?.consecutive_failures ?? 0,
        lastSyncAt: state?.last_attempt_at ?? null,
        nextRetryAt: state?.next_retry_at ?? null,
        syncErrorCode: state?.last_error_code ?? null,
        metrics,
      };
    });
  const chars = Array.from(post.content.trim());
  return {
    postId: post.id,
    title: post.title,
    contentPreview:
      chars.slice(0, 240).join("") + (chars.length > 240 ? "…" : ""),
    publishedAt: post.published_at,
    platforms,
    generatedAt: new Date(),
  };
}
export async function getSocialPostInsights(
  pool: Pool,
  org: string,
  id: string,
  filters: SocialPostInsightsFilters,
): Promise<SocialPostInsights | undefined> {
  const post = await getSocialPost(pool, org, id);
  if (!post) return undefined;
  return buildPostInsights(
    post,
    await latestObservations(pool, org, id, filters),
    filters,
    await loadSyncStates(pool, org),
  );
}
export async function listSocialPostInsights(
  pool: Pool,
  org: string,
  filters: SocialPostInsightsFilters,
  limit: number,
) {
  let posts = (await listSocialPosts(pool, org)).filter(
    (post) =>
      post.status === "PUBLISHED" &&
      (!filters.platform ||
        post.publishJobs.some(
          (job) =>
            job.status === "PUBLISHED" &&
            job.platform.toUpperCase() === filters.platform,
        )) &&
      (!filters.publishedFrom ||
        (post.published_at !== null &&
          exactTime(post.published_at) >= exactTime(filters.publishedFrom))) &&
      (!filters.publishedTo ||
        (post.published_at !== null &&
          exactTime(post.published_at) <= exactTime(filters.publishedTo))),
  );
  posts.sort((a, b) =>
    exactTime(a.published_at) > exactTime(b.published_at)
      ? -1
      : exactTime(a.published_at) < exactTime(b.published_at)
        ? 1
        : 0,
  );
  const totalPosts = posts.length,
    hasMore = posts.length > Math.max(1, Math.min(100, limit));
  posts = posts.slice(0, Math.max(1, Math.min(100, limit)));
  const states = await loadSyncStates(pool, org);
  const result: SocialPostInsights[] = [];
  for (const post of posts)
    result.push(
      buildPostInsights(
        post,
        await latestObservations(pool, org, post.id, filters),
        filters,
        states,
      ),
    );
  const sums = new Map<
      string,
      {
        platform: string;
        metricKey: string;
        totalValue: bigint;
        postsWithValue: number;
      }
    >(),
    coverage = new Map<
      string,
      {
        platform: string;
        postCount: number;
        syncedPostCount: number;
        reportedMetricCount: number;
        availableMetricCount: number;
      }
    >();
  for (const post of result)
    for (const platform of post.platforms) {
      const item = coverage.get(platform.platform) ?? {
        platform: platform.platform,
        postCount: 0,
        syncedPostCount: 0,
        reportedMetricCount: 0,
        availableMetricCount: 0,
      };
      item.postCount++;
      if (platform.dataStatus !== "not_synced") item.syncedPostCount++;
      for (const metric of platform.metrics) {
        item.reportedMetricCount++;
        if (metric.value !== null) {
          item.availableMetricCount++;
          const key = `${platform.platform}\0${metric.metricKey}`,
            aggregate = sums.get(key) ?? {
              platform: platform.platform,
              metricKey: metric.metricKey,
              totalValue: 0n,
              postsWithValue: 0,
            };
          aggregate.totalValue += integer(metric.value);
          aggregate.postsWithValue++;
          sums.set(key, aggregate);
        }
      }
      coverage.set(platform.platform, item);
    }
  return {
    posts: result,
    totalPosts,
    hasMore,
    aggregates: [...sums]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, row]) => ({ ...row, totalValue: wireInteger(row.totalValue) })),
    coverage: [...coverage]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, row]) => row),
    generatedAt: new Date(),
  };
}
export async function insertObservation(
  pool: Pool,
  row: Observation,
): Promise<void> {
  await pool.query(SQL[7], [
    row.id,
    row.org_id,
    row.post_id,
    row.publish_job_id,
    row.platform,
    row.metric_key,
    row.value,
    row.availability,
    row.provider_metric_key,
    row.observation_key,
    row.observed_at.toISOString(),
    row.fetched_at.toISOString(),
    row.window_start?.toISOString() ?? null,
    row.window_end?.toISOString() ?? null,
    row.adapter_version,
    row.metadata == null ? null : canonicalJson(row.metadata),
  ]);
}
interface Reading {
  value: bigint | null;
  availability: string;
  providerMetricKey: string | null;
}
function emptyReadings(availability: string): Map<string, Reading> {
  return new Map(
    NORMALIZED_INSIGHT_METRICS.map((metric) => [
      metric,
      { value: null, availability, providerMetricKey: null },
    ]),
  );
}
export async function fetchProviderMetrics(
  platform: string,
  id: string,
  token: string | null,
  metadata: Record<string, unknown> | null,
  options: ProviderOptions = {},
): Promise<Map<string, Reading>> {
  return withProviderErrorsAsync(() =>
    sharedFetchProviderMetrics(platform, id, token, metadata, options),
  );
}
interface Outcome {
  status: string;
  retryable: boolean;
  errorCode: string | null;
}
const success = (): Outcome => ({
  status: "SUCCESS",
  retryable: false,
  errorCode: null,
});
const notAuthorized = (): Outcome => ({
  status: "NOT_AUTHORIZED",
  retryable: false,
  errorCode: "token_unavailable",
});
async function writeJobObservations(
  pool: Pool,
  org: string,
  post: SocialPost,
  job: SocialPublishJob,
  config: CoreConfig,
  options: ProviderOptions,
): Promise<Outcome> {
  const observed = new Date(),
    bucket = Math.trunc(observed.getTime() / 300000);
  const credentials =
    job.channel_connection_id === null
      ? undefined
      : (await pool.query(SQL[8], [job.channel_connection_id, org])).rows[0];
  const channelsClient = growthChannelsClient(config);
  const managedByChannels = Boolean(
    channelsClient &&
    credentials &&
    (credentials.metadata?.managedByChannelsService === true ||
      typeof credentials.metadata?.channelsConnectionId === "string" ||
      credentials.access_token === null),
  );
  let readings: Map<string, Reading>, outcome: Outcome;
  if (!credentials) {
    readings = emptyReadings("not_configured");
    outcome = {
      status: "NOT_CONFIGURED",
      retryable: false,
      errorCode: "connection_unavailable",
    };
  } else if (managedByChannels && channelsClient) {
    try {
      const targetId =
        credentials.platform === "FACEBOOK"
          ? facebookPublishedMutationTarget(job.external_post_id ?? "", job.metadata)
          : job.external_post_id ?? "";
      const response = await channelsClient.syncInsights({
        tenantId: org,
        targets: [
          {
            connectionId: extractChannelsConnectionId(
              job.channel_connection_id!,
              credentials.metadata,
            ),
            platform: toChannelsPlatform(credentials.platform),
            externalPostId: targetId,
            externalSourceId: post.id,
            metadata:
              job.metadata && typeof job.metadata === "object" && !Array.isArray(job.metadata)
                ? (job.metadata as Record<string, unknown>)
                : null,
          },
        ],
      });
      const first = response.results[0];
      if (!first || first.syncStatus.startsWith("failed:")) {
        readings = emptyReadings("temporarily_unavailable");
        const message = first?.syncStatus.toLowerCase() ?? "";
        outcome = /401|403|unauthorized|forbidden|reauth/.test(message)
          ? notAuthorized()
          : {
              status: "RETRYABLE_FAILURE",
              retryable: true,
              errorCode: "provider_fetch_failed",
            };
      } else {
        readings = emptyReadings("unsupported");
        for (const metric of first.metrics) {
          readings.set(metric.metricKey, {
            value:
              metric.value === null ? null : BigInt(Math.trunc(metric.value)),
            availability: metric.availability,
            providerMetricKey: null,
          });
        }
        outcome = success();
      }
    } catch (error) {
      readings = emptyReadings("temporarily_unavailable");
      const message = error instanceof Error ? error.message.toLowerCase() : "";
      outcome = /401|403|unauthorized|forbidden/.test(message)
        ? notAuthorized()
        : {
            status: "RETRYABLE_FAILURE",
            retryable: true,
            errorCode: "provider_fetch_failed",
          };
    }
  } else {
    let token: string | null;
    try {
      token =
        credentials.access_token === null
          ? null
          : decryptSocialSecret(config, credentials.access_token);
    } catch {
      token = null;
      readings = emptyReadings("not_authorized");
      outcome = notAuthorized();
      await persist(readings, outcome);
      return outcome;
    }
    try {
      readings = await fetchProviderMetrics(
        credentials.platform,
        credentials.platform === "FACEBOOK"
          ? facebookPublishedMutationTarget(job.external_post_id ?? "", job.metadata)
          : job.external_post_id ?? "",
        token,
        credentials.metadata,
        options,
      );
      outcome = success();
    } catch (error) {
      readings = emptyReadings("temporarily_unavailable");
      const message = error instanceof Error ? error.message.toLowerCase() : "";
      outcome = /401|403|unauthorized|forbidden/.test(message)
        ? notAuthorized()
        : {
            status: "RETRYABLE_FAILURE",
            retryable: true,
            errorCode: "provider_fetch_failed",
          };
    }
  }
  async function persist(values: Map<string, Reading>, result: Outcome) {
    for (const metric of NORMALIZED_INSIGHT_METRICS) {
      const current = values.get(metric) ?? {
        value: null,
        availability: "unsupported",
        providerMetricKey: null,
      };
      await insertObservation(pool, {
        id: createId(),
        org_id: org,
        post_id: post.id,
        publish_job_id: job.id,
        platform: job.platform,
        metric_key: metric,
        value: current.value,
        availability: current.availability,
        provider_metric_key: current.providerMetricKey,
        observation_key: `${job.id}:${metric}:${bucket}`,
        observed_at: observed,
        fetched_at: new Date(),
        window_start: null,
        window_end: null,
        adapter_version: "social-insights-v1",
        metadata:
          result.errorCode === null ? null : { status: result.errorCode },
      });
    }
  }
  await persist(readings, outcome);
  return outcome;
}
async function recordSyncState(
  pool: Pool,
  org: string,
  platform: string,
  outcome: Outcome,
) {
  const now = new Date();
  await pool.query(SQL[9], [
    createId(),
    org,
    platform,
    outcome.status,
    outcome.retryable,
    now.toISOString(),
    outcome.status === "SUCCESS"
      ? null
      : new Date(now.getTime() + 900000).toISOString(),
    outcome.errorCode,
    now.toISOString(),
  ]);
}
async function syncInsights(
  pool: Pool,
  org: string,
  postId: string | null,
  limit: number,
  force: boolean,
  options: InsightOptions,
): Promise<number> {
  const config = options.config ?? readConfig();
  const posts = (await listSocialPosts(pool, org))
    .filter(
      (post) =>
        post.status === "PUBLISHED" && (postId === null || post.id === postId),
    )
    .sort((a, b) =>
      exactTime(a.published_at) > exactTime(b.published_at)
        ? -1
        : exactTime(a.published_at) < exactTime(b.published_at)
          ? 1
          : 0,
    )
    .slice(0, Math.max(1, Math.min(100, limit)));
  const states = await loadSyncStates(pool, org),
    now = new Date();
  let count = 0;
  for (const post of posts)
    for (const job of post.publishJobs.filter(
      (job) =>
        job.status === "PUBLISHED" &&
        job.external_post_id !== null &&
        (force ||
          !states.get(job.platform)?.next_retry_at ||
          exactTime(states.get(job.platform)!.next_retry_at) <= exactTime(now)),
    )) {
      const outcome = await writeJobObservations(
        pool,
        org,
        post,
        job,
        config,
        options,
      );
      await recordSyncState(pool, org, job.platform, outcome);
      count++;
    }
  return count;
}
export function syncSocialPostInsights(
  pool: Pool,
  org: string,
  postId: string | null,
  limit: number,
  options: InsightOptions = {},
) {
  return syncInsights(pool, org, postId, limit, false, options);
}
export function forceSyncSocialPostInsights(
  pool: Pool,
  org: string,
  postId: string | null,
  limit: number,
  options: InsightOptions = {},
) {
  return syncInsights(pool, org, postId, limit, true, options);
}
export async function syncAllSocialPostInsights(
  pool: Pool,
  limit: number,
  options: InsightOptions = {},
): Promise<number> {
  const orgs = (await pool.query<{ id: string }>(SQL[10])).rows;
  let synced = 0;
  for (const org of orgs)
    synced += await syncSocialPostInsights(pool, org.id, null, limit, options);
  return synced;
}
