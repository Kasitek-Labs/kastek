export interface ProductTelemetryDailyBucket {
  day: string;
  events: number;
  activeInstalls: number;
}

export interface ProductTelemetryErrorEntry {
  errorCode: string;
  errorName: string;
  errorMessage: string;
  count: number;
  lastSeen: string;
}

export interface ProductTelemetrySummary {
  windowDays: number;
  generatedAt: string;
  totals: {
    events: number;
    activeInstalls: number;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    costUsd: number;
    errorEvents: number;
  };
  daily: ProductTelemetryDailyBucket[];
  byProduct: Record<string, number>;
  byVersion: Record<string, number>;
  byDeployment: Record<string, number>;
  byOs: Record<string, number>;
  byNodeVersion: Record<string, number>;
  byEvent: Record<string, number>;
  byAdapter: Record<string, number>;
  byModelFamily: Record<string, number>;
  byProviderType: Record<string, number>;
  featureAdoption: Record<string, number>;
  topErrors: ProductTelemetryErrorEntry[];
}

export type ProductTelemetrySummaryResult =
  | { status: "unconfigured" }
  | { status: "ok"; data: ProductTelemetrySummary }
  | { status: "error"; message: string };

export async function fetchProductTelemetrySummary(days: number): Promise<ProductTelemetrySummaryResult> {
  const baseUrl = process.env.PRODUCT_TELEMETRY_URL?.trim().replace(/\/+$/, "");
  const adminSecret = process.env.PRODUCT_TELEMETRY_ADMIN_SECRET?.trim();
  if (!baseUrl || !adminSecret) {
    return { status: "unconfigured" };
  }

  const clampedDays = Math.max(1, Math.min(365, Math.floor(Number.isFinite(days) ? days : 30)));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5_000);
  try {
    const response = await fetch(`${baseUrl}/v1/admin/summary?days=${clampedDays}`, {
      headers: { authorization: `Bearer ${adminSecret}` },
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) {
      return { status: "error", message: `Upstream telemetry service returned HTTP ${response.status}` };
    }
    const data = (await response.json()) as ProductTelemetrySummary;
    return { status: "ok", data };
  } catch (error) {
    return {
      status: "error",
      message: error instanceof Error ? error.message : "Failed to reach product telemetry service",
    };
  } finally {
    clearTimeout(timer);
  }
}
