export interface ProductTelemetryConfig {
  host: string;
  port: number;
  store: "postgres" | "memory";
  databaseUrl: string | null;
  adminSecret: string | null;
  rateLimitPerMin: number;
  maxBatchSize: number;
  maxBodyBytes: number;
}

function parsePositiveInt(value: string | undefined, fallback: number, min: number, max: number): number {
  if (!value || !value.trim()) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) return fallback;
  return parsed;
}

export function loadProductTelemetryConfig(
  env: Record<string, string | undefined> = process.env,
): ProductTelemetryConfig {
  const databaseUrl = env.PRODUCT_TELEMETRY_DATABASE_URL?.trim() || null;
  const explicitStore = env.PRODUCT_TELEMETRY_STORE?.trim().toLowerCase();
  const store: "postgres" | "memory" =
    explicitStore === "postgres" || explicitStore === "memory"
      ? explicitStore
      : databaseUrl
        ? "postgres"
        : "memory";

  return {
    host: env.HOST?.trim() || "127.0.0.1",
    port: parsePositiveInt(env.PORT, 4190, 1, 65_535),
    store,
    databaseUrl,
    adminSecret: env.PRODUCT_TELEMETRY_ADMIN_SECRET?.trim() || null,
    rateLimitPerMin: parsePositiveInt(env.PRODUCT_TELEMETRY_RATE_LIMIT_PER_MIN, 120, 1, 100_000),
    maxBatchSize: parsePositiveInt(env.PRODUCT_TELEMETRY_MAX_BATCH, 50, 1, 500),
    maxBodyBytes: parsePositiveInt(env.PRODUCT_TELEMETRY_MAX_BODY_BYTES, 16_384, 512, 1_048_576),
  };
}
