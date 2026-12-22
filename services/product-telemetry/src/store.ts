import { Pool } from "pg";
import type { ProductTelemetryEvent } from "@kasitek-labs/contracts";
import type { ProductTelemetryConfig } from "./config.js";
import type {
  ProductTelemetryDailyBucket,
  ProductTelemetryErrorEntry,
  ProductTelemetryStore,
  ProductTelemetrySummary,
  StoredTelemetryEvent,
} from "./types.js";

const FEATURE_KEYS = [
  "usesMcp",
  "usesApprovals",
  "usesAtifV2",
  "usesOtlp",
  "usesGates",
  "usesPrivateRunner",
  "usesStreaming",
] as const;

function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function increment(map: Record<string, number>, key: string | undefined): void {
  if (!key) return;
  map[key] = (map[key] ?? 0) + 1;
}

function sortCounts(map: Record<string, number>): Record<string, number> {
  return Object.fromEntries(Object.entries(map).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
}

export class MemoryProductTelemetryStore implements ProductTelemetryStore {
  private readonly rows: StoredTelemetryEvent[] = [];

  async insertEvents(events: readonly ProductTelemetryEvent[]): Promise<number> {
    const now = new Date();
    const receivedAt = now.toISOString();
    const receivedDay = utcDay(now);
    for (const event of events) {
      this.rows.push({ ...event, properties: { ...event.properties }, runtime: { ...event.runtime }, receivedAt, receivedDay });
    }
    return events.length;
  }

  async querySummary(days: number, now = new Date()): Promise<ProductTelemetrySummary> {
    const cutoffMs = now.getTime() - days * 86_400_000;
    const filtered = this.rows.filter((row) => new Date(row.receivedAt).getTime() >= cutoffMs);

    const uniqueInstalls = new Set<string>();
    const dailyMap = new Map<string, { events: number; installs: Set<string> }>();
    const byProduct: Record<string, number> = {};
    const byVersion: Record<string, number> = {};
    const byDeployment: Record<string, number> = {};
    const byOs: Record<string, number> = {};
    const byNodeVersion: Record<string, number> = {};
    const byEvent: Record<string, number> = {};
    const byAdapter: Record<string, number> = {};
    const byModelFamily: Record<string, number> = {};
    const byProviderType: Record<string, number> = {};
    const featureAdoption: Record<string, number> = Object.fromEntries(FEATURE_KEYS.map((key) => [key, 0]));
    const errorMap = new Map<string, ProductTelemetryErrorEntry>();

    let inputTokens = 0;
    let outputTokens = 0;
    let totalTokens = 0;
    let costUsd = 0;
    let errorEvents = 0;

    for (const row of filtered) {
      uniqueInstalls.add(row.installId);
      const dayEntry = dailyMap.get(row.receivedDay) ?? { events: 0, installs: new Set<string>() };
      dayEntry.events += 1;
      dayEntry.installs.add(row.installId);
      dailyMap.set(row.receivedDay, dayEntry);

      increment(byProduct, row.product);
      increment(byVersion, row.version);
      increment(byDeployment, row.deployment);
      increment(byOs, row.runtime.os);
      increment(byNodeVersion, row.runtime.nodeVersion);
      increment(byEvent, row.event);

      const props = row.properties;
      if (typeof props.adapter === "string") increment(byAdapter, props.adapter);
      if (typeof props.modelFamily === "string") increment(byModelFamily, props.modelFamily);
      if (typeof props.providerType === "string") increment(byProviderType, props.providerType);
      for (const key of FEATURE_KEYS) {
        if (props[key] === true) featureAdoption[key] = (featureAdoption[key] ?? 0) + 1;
      }
      if (typeof props.inputTokens === "number" && Number.isFinite(props.inputTokens)) inputTokens += props.inputTokens;
      if (typeof props.outputTokens === "number" && Number.isFinite(props.outputTokens)) outputTokens += props.outputTokens;
      if (typeof props.totalTokens === "number" && Number.isFinite(props.totalTokens)) totalTokens += props.totalTokens;
      if (typeof props.costUsd === "number" && Number.isFinite(props.costUsd)) costUsd += props.costUsd;

      const isError = props.success === false || row.event === "error.unhandled" || typeof props.errorCode === "string";
      if (isError) {
        errorEvents += 1;
        const errorCode = typeof props.errorCode === "string" ? props.errorCode : "unknown";
        const errorName = typeof props.errorName === "string" ? props.errorName : "Error";
        const errorMessage = typeof props.errorMessage === "string" ? props.errorMessage : "";
        const errorKey = `${errorCode}\0${errorName}\0${errorMessage}`;
        const existing = errorMap.get(errorKey);
        if (existing) {
          existing.count += 1;
          if (row.receivedAt > existing.lastSeen) existing.lastSeen = row.receivedAt;
        } else {
          errorMap.set(errorKey, {
            errorCode,
            errorName,
            errorMessage,
            count: 1,
            lastSeen: row.receivedAt,
          });
        }
      }
    }

    const daily: ProductTelemetryDailyBucket[] = [...dailyMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([day, bucket]) => ({
        day,
        events: bucket.events,
        activeInstalls: bucket.installs.size,
      }));

    const topErrors = [...errorMap.values()]
      .sort((a, b) => b.count - a.count || b.lastSeen.localeCompare(a.lastSeen))
      .slice(0, 20);

    return {
      windowDays: days,
      generatedAt: now.toISOString(),
      totals: {
        events: filtered.length,
        activeInstalls: uniqueInstalls.size,
        inputTokens: Math.round(inputTokens),
        outputTokens: Math.round(outputTokens),
        totalTokens: Math.round(totalTokens),
        costUsd: Math.round(costUsd * 1_000_000) / 1_000_000,
        errorEvents,
      },
      daily,
      byProduct: sortCounts(byProduct),
      byVersion: sortCounts(byVersion),
      byDeployment: sortCounts(byDeployment),
      byOs: sortCounts(byOs),
      byNodeVersion: sortCounts(byNodeVersion),
      byEvent: sortCounts(byEvent),
      byAdapter: sortCounts(byAdapter),
      byModelFamily: sortCounts(byModelFamily),
      byProviderType: sortCounts(byProviderType),
      featureAdoption,
      topErrors,
    };
  }

  async close(): Promise<void> {
    // Nothing to close for in-memory store.
  }
}

export class PostgresProductTelemetryStore implements ProductTelemetryStore {
  private readonly pool: Pool;

  constructor(databaseUrl: string) {
    this.pool = new Pool({
      connectionString: databaseUrl,
      application_name: "kasitek-product-telemetry",
      connectionTimeoutMillis: 5_000,
      statement_timeout: 10_000,
      query_timeout: 15_000,
      max: 10,
    });
  }

  async insertEvents(events: readonly ProductTelemetryEvent[]): Promise<number> {
    if (events.length === 0) return 0;
    const values: unknown[] = [];
    const tuples: string[] = [];
    for (let i = 0; i < events.length; i += 1) {
      const e = events[i]!;
      const base = i * 10;
      tuples.push(
        `($${base + 1}, $${base + 2}, $${base + 3}::uuid, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10}::jsonb)`,
      );
      values.push(
        e.schemaVersion,
        e.event,
        e.installId,
        e.product,
        e.version,
        e.runtime.os,
        e.runtime.arch,
        e.runtime.nodeVersion,
        e.deployment,
        JSON.stringify(e.properties),
      );
    }
    await this.pool.query(
      `INSERT INTO product_telemetry_events (
        schema_version, event, install_id, product, version, os, arch, node_version, deployment, properties
      ) VALUES ${tuples.join(", ")}`,
      values,
    );
    return events.length;
  }

  async querySummary(days: number, now = new Date()): Promise<ProductTelemetrySummary> {
    const cutoff = new Date(now.getTime() - days * 86_400_000);
    const [totalsRes, dailyRes, breakdownsRes, featuresRes, errorsRes] = await Promise.all([
      this.pool.query<{
        events: string;
        active_installs: string;
        input_tokens: string;
        output_tokens: string;
        total_tokens: string;
        cost_usd: string;
        error_events: string;
      }>(
        `SELECT
           count(*)::text AS events,
           count(DISTINCT install_id)::text AS active_installs,
           coalesce(sum(CASE WHEN jsonb_typeof(properties->'inputTokens') = 'number' THEN (properties->>'inputTokens')::numeric ELSE 0 END), 0)::text AS input_tokens,
           coalesce(sum(CASE WHEN jsonb_typeof(properties->'outputTokens') = 'number' THEN (properties->>'outputTokens')::numeric ELSE 0 END), 0)::text AS output_tokens,
           coalesce(sum(CASE WHEN jsonb_typeof(properties->'totalTokens') = 'number' THEN (properties->>'totalTokens')::numeric ELSE 0 END), 0)::text AS total_tokens,
           coalesce(sum(CASE WHEN jsonb_typeof(properties->'costUsd') = 'number' THEN (properties->>'costUsd')::numeric ELSE 0 END), 0)::text AS cost_usd,
           count(*) FILTER (WHERE (properties->>'success') = 'false' OR event = 'error.unhandled' OR properties ? 'errorCode')::text AS error_events
         FROM product_telemetry_events
         WHERE received_at >= $1`,
        [cutoff],
      ),
      this.pool.query<{ day: string; events: string; active_installs: string }>(
        `SELECT
           received_day::text AS day,
           count(*)::text AS events,
           count(DISTINCT install_id)::text AS active_installs
         FROM product_telemetry_events
         WHERE received_at >= $1
         GROUP BY received_day
         ORDER BY received_day ASC`,
        [cutoff],
      ),
      this.pool.query<{ dim: string; key: string; count: string }>(
        `SELECT 'product' AS dim, product AS key, count(*)::text AS count FROM product_telemetry_events WHERE received_at >= $1 GROUP BY product
         UNION ALL SELECT 'version', version, count(*)::text FROM product_telemetry_events WHERE received_at >= $1 GROUP BY version
         UNION ALL SELECT 'deployment', deployment, count(*)::text FROM product_telemetry_events WHERE received_at >= $1 GROUP BY deployment
         UNION ALL SELECT 'os', os, count(*)::text FROM product_telemetry_events WHERE received_at >= $1 GROUP BY os
         UNION ALL SELECT 'nodeVersion', node_version, count(*)::text FROM product_telemetry_events WHERE received_at >= $1 GROUP BY node_version
         UNION ALL SELECT 'event', event, count(*)::text FROM product_telemetry_events WHERE received_at >= $1 GROUP BY event
         UNION ALL SELECT 'adapter', properties->>'adapter', count(*)::text FROM product_telemetry_events WHERE received_at >= $1 AND properties ? 'adapter' GROUP BY properties->>'adapter'
         UNION ALL SELECT 'modelFamily', properties->>'modelFamily', count(*)::text FROM product_telemetry_events WHERE received_at >= $1 AND properties ? 'modelFamily' GROUP BY properties->>'modelFamily'
         UNION ALL SELECT 'providerType', properties->>'providerType', count(*)::text FROM product_telemetry_events WHERE received_at >= $1 AND properties ? 'providerType' GROUP BY properties->>'providerType'`,
        [cutoff],
      ),
      this.pool.query<Record<string, string>>(
        `SELECT
           count(*) FILTER (WHERE (properties->>'usesMcp') = 'true')::text AS "usesMcp",
           count(*) FILTER (WHERE (properties->>'usesApprovals') = 'true')::text AS "usesApprovals",
           count(*) FILTER (WHERE (properties->>'usesAtifV2') = 'true')::text AS "usesAtifV2",
           count(*) FILTER (WHERE (properties->>'usesOtlp') = 'true')::text AS "usesOtlp",
           count(*) FILTER (WHERE (properties->>'usesGates') = 'true')::text AS "usesGates",
           count(*) FILTER (WHERE (properties->>'usesPrivateRunner') = 'true')::text AS "usesPrivateRunner",
           count(*) FILTER (WHERE (properties->>'usesStreaming') = 'true')::text AS "usesStreaming"
         FROM product_telemetry_events
         WHERE received_at >= $1`,
        [cutoff],
      ),
      this.pool.query<{
        error_code: string;
        error_name: string;
        error_message: string;
        count: string;
        last_seen: Date;
      }>(
        `SELECT
           coalesce(properties->>'errorCode', 'unknown') AS error_code,
           coalesce(properties->>'errorName', 'Error') AS error_name,
           coalesce(properties->>'errorMessage', '') AS error_message,
           count(*)::text AS count,
           max(received_at) AS last_seen
         FROM product_telemetry_events
         WHERE received_at >= $1
           AND ((properties->>'success') = 'false' OR event = 'error.unhandled' OR properties ? 'errorCode')
         GROUP BY 1, 2, 3
         ORDER BY count(*) DESC, max(received_at) DESC
         LIMIT 20`,
        [cutoff],
      ),
    ]);

    const t = totalsRes.rows[0];
    const dims: Record<string, Record<string, number>> = {
      product: {},
      version: {},
      deployment: {},
      os: {},
      nodeVersion: {},
      event: {},
      adapter: {},
      modelFamily: {},
      providerType: {},
    };
    for (const row of breakdownsRes.rows) {
      const target = dims[row.dim];
      if (target && row.key) target[row.key] = Number(row.count);
    }
    const f = featuresRes.rows[0] ?? {};
    const featureAdoption = Object.fromEntries(FEATURE_KEYS.map((key) => [key, Number(f[key] ?? 0)]));

    return {
      windowDays: days,
      generatedAt: now.toISOString(),
      totals: {
        events: Number(t?.events ?? 0),
        activeInstalls: Number(t?.active_installs ?? 0),
        inputTokens: Math.round(Number(t?.input_tokens ?? 0)),
        outputTokens: Math.round(Number(t?.output_tokens ?? 0)),
        totalTokens: Math.round(Number(t?.total_tokens ?? 0)),
        costUsd: Math.round(Number(t?.cost_usd ?? 0) * 1_000_000) / 1_000_000,
        errorEvents: Number(t?.error_events ?? 0),
      },
      daily: dailyRes.rows.map((row) => ({
        day: row.day,
        events: Number(row.events),
        activeInstalls: Number(row.active_installs),
      })),
      byProduct: sortCounts(dims.product ?? {}),
      byVersion: sortCounts(dims.version ?? {}),
      byDeployment: sortCounts(dims.deployment ?? {}),
      byOs: sortCounts(dims.os ?? {}),
      byNodeVersion: sortCounts(dims.nodeVersion ?? {}),
      byEvent: sortCounts(dims.event ?? {}),
      byAdapter: sortCounts(dims.adapter ?? {}),
      byModelFamily: sortCounts(dims.modelFamily ?? {}),
      byProviderType: sortCounts(dims.providerType ?? {}),
      featureAdoption,
      topErrors: errorsRes.rows.map((row) => ({
        errorCode: row.error_code,
        errorName: row.error_name,
        errorMessage: row.error_message,
        count: Number(row.count),
        lastSeen: row.last_seen instanceof Date ? row.last_seen.toISOString() : String(row.last_seen),
      })),
    };
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

export function createProductTelemetryStore(config: ProductTelemetryConfig): ProductTelemetryStore {
  if (config.store === "postgres") {
    if (!config.databaseUrl) {
      throw new Error("PRODUCT_TELEMETRY_DATABASE_URL is required when PRODUCT_TELEMETRY_STORE=postgres");
    }
    return new PostgresProductTelemetryStore(config.databaseUrl);
  }
  return new MemoryProductTelemetryStore();
}
