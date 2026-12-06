import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import type {
  ChannelInsightsSyncRequest,
  ChannelPlatform,
  ChannelProductScope,
  ContentInsightMetric,
  ContentInsightsSummary,
} from "@kasitek-labs/contracts/content";
import {
  fetchProviderMetrics,
  type HttpFetch,
} from "@kasitek-labs/channel-providers";
import type { ChannelsConfig } from "./config.js";
import { ensureFreshConnection, getConnectionRow } from "./connections.js";
import { iso, jsonObject, safeErrorMessage } from "./util.js";

interface PostInsightRow {
  id: string;
  scope_product: "agency" | "growth";
  scope_tenant_id: string;
  connection_id: string;
  platform: ChannelPlatform;
  external_post_id: string;
  external_source_id: string | null;
  metric_key: string;
  value: string | null;
  previous_value: string | null;
  availability: string;
  provider_metric_key: string | null;
  observed_at: Date;
}

function toMetric(row: PostInsightRow): ContentInsightMetric {
  const value = row.value === null ? null : Number(row.value);
  const previousValue = row.previous_value === null ? null : Number(row.previous_value);
  const absoluteChange =
    value !== null && previousValue !== null ? value - previousValue : null;
  const percentageChange =
    absoluteChange !== null && previousValue !== null && previousValue !== 0
      ? Number(((absoluteChange / previousValue) * 100).toFixed(2))
      : null;

  return {
    metricKey: row.metric_key,
    value,
    availability: row.availability,
    observedAt: iso(row.observed_at) ?? new Date().toISOString(),
    previousValue,
    absoluteChange,
    percentageChange,
  };
}

export async function syncInsights(
  pool: Pool,
  config: ChannelsConfig,
  input: ChannelInsightsSyncRequest,
  http: HttpFetch = fetch,
) {
  const results: Array<{
    platform: ChannelPlatform;
    externalPostId: string;
    syncStatus: string;
    observedAt: string;
    metrics: ContentInsightMetric[];
  }> = [];

  for (const target of input.targets) {
    const observedAt = new Date();
    try {
      await getConnectionRow(pool, input.scope, target.connectionId);
      const conn = await ensureFreshConnection(pool, config, target.connectionId, {
        fetch: http,
      });
      const mergedMeta = {
        ...jsonObject(conn.row.metadata),
        ...jsonObject(target.metadata),
      };
      const readings = await fetchProviderMetrics(
        target.platform,
        target.externalPostId,
        conn.accessToken,
        mergedMeta,
        { fetch: http },
      );

      const metrics: ContentInsightMetric[] = [];
      for (const [metricKey, reading] of readings.entries()) {
        const saved = (
          await pool.query<PostInsightRow>(
            `INSERT INTO channels.post_insights (
               id, scope_product, scope_tenant_id, connection_id, platform,
               external_post_id, external_source_id, metric_key, value,
               previous_value, availability, provider_metric_key, observed_at
             ) VALUES (
               $1, $2, $3, $4, $5, $6, $7, $8, $9, NULL, $10, $11, $12
             )
             ON CONFLICT (connection_id, external_post_id, metric_key)
             DO UPDATE SET
               previous_value = channels.post_insights.value,
               value = EXCLUDED.value,
               availability = EXCLUDED.availability,
               provider_metric_key = EXCLUDED.provider_metric_key,
               external_source_id = COALESCE(EXCLUDED.external_source_id, channels.post_insights.external_source_id),
               observed_at = EXCLUDED.observed_at
             RETURNING *`,
            [
              `pins_${randomUUID().replaceAll("-", "")}`,
              input.scope.product,
              input.scope.tenantId,
              target.connectionId,
              target.platform,
              target.externalPostId,
              target.externalSourceId ?? null,
              metricKey,
              reading.value === null ? null : reading.value.toString(),
              reading.availability,
              reading.providerMetricKey,
              observedAt,
            ],
          )
        ).rows[0]!;
        metrics.push(toMetric(saved));
      }

      results.push({
        platform: target.platform,
        externalPostId: target.externalPostId,
        syncStatus: "synced",
        observedAt: observedAt.toISOString(),
        metrics,
      });
    } catch (error) {
      results.push({
        platform: target.platform,
        externalPostId: target.externalPostId,
        syncStatus: `failed:${safeErrorMessage(error, "insights_sync_failed")}`,
        observedAt: observedAt.toISOString(),
        metrics: [],
      });
    }
  }

  return { results };
}

export async function listInsightsForSource(
  pool: Pool,
  scope: ChannelProductScope,
  externalSourceId: string,
): Promise<ContentInsightsSummary> {
  const rows = await pool.query<PostInsightRow>(
    `SELECT * FROM channels.post_insights
      WHERE scope_product = $1 AND scope_tenant_id = $2 AND external_source_id = $3
      ORDER BY platform ASC, metric_key ASC`,
    [scope.product, scope.tenantId, externalSourceId],
  );

  const byPlatform = new Map<ChannelPlatform, PostInsightRow[]>();
  for (const row of rows.rows) {
    const existing = byPlatform.get(row.platform) ?? [];
    existing.push(row);
    byPlatform.set(row.platform, existing);
  }

  return {
    itemId: externalSourceId,
    platforms: [...byPlatform.entries()].map(([platform, items]) => ({
      platform,
      publishedAt: null,
      syncStatus: "synced",
      lastSyncAt: iso(items[0]?.observed_at),
      metrics: items.map(toMetric),
    })),
  };
}
