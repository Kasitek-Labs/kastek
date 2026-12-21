import { z } from "zod";

const emptyToUndefined = (value: unknown) => (typeof value === "string" && value.trim() === "" ? undefined : value);

const configurationSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("127.0.0.1"),
  PORT: z.coerce.number().int().min(1).max(65_535).default(4160),
  CLOUD_STORE: z.enum(["postgres", "memory"]).optional(),
  CLOUD_DATABASE_URL: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  CLOUD_FRONTEND_URL: z.preprocess(emptyToUndefined, z.url().optional()),
  CLOUD_SESSION_SECRET: z.preprocess(emptyToUndefined, z.string().min(32).optional()),
  CLOUD_ORY_ISSUER: z.preprocess(emptyToUndefined, z.url().optional()),
  CLOUD_ORY_CLIENT_ID: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  CLOUD_ORY_CLIENT_SECRET: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  CLOUD_ORY_REDIRECT_URI: z.preprocess(emptyToUndefined, z.url().optional()),
  CLOUD_SECRET_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  CLOUD_TOKEN_SIGNING_KEY: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  CLOUD_TOKEN_PREVIOUS_PUBLIC_KEYS: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  CLOUD_BILLING_SERVICE_URL: z.preprocess(emptyToUndefined, z.url().optional()),
  CLOUD_BILLING_SERVICE_SECRET: z.preprocess(emptyToUndefined, z.string().min(32).optional()),
  CLOUD_BILLING_SNAPSHOT_SECRET: z.preprocess(emptyToUndefined, z.string().min(32).optional()),
  CLOUD_PUBLIC_URL: z.preprocess(emptyToUndefined, z.url().optional()),
  CLOUD_INFERENCE_ENABLED: z.enum(["true", "false"]).default("true"),
  CLOUD_OPENROUTER_API_KEY: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  CLOUD_INFERENCE_OPENROUTER_API_KEY: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  CLOUD_INFERENCE_GLOBAL_DAILY_REQUESTS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(1_000_000).default(1_000),
  ),
  CLOUD_INFERENCE_GLOBAL_DAILY_TOKENS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(1_000_000_000).default(2_000_000),
  ),
  CLOUD_INFERENCE_GLOBAL_REQUESTS_PER_MINUTE: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(100_000).default(120),
  ),
  CLOUD_INFERENCE_GLOBAL_MAX_CONCURRENT: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(1_000).default(20),
  ),
  CLOUD_INFERENCE_WORKSPACE_DAILY_REQUESTS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(1_000_000).default(50),
  ),
  CLOUD_INFERENCE_WORKSPACE_DAILY_TOKENS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(1_000_000_000).default(100_000),
  ),
  CLOUD_INFERENCE_WORKSPACE_REQUESTS_PER_MINUTE: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(100_000).default(10),
  ),
  CLOUD_INFERENCE_WORKSPACE_MAX_CONCURRENT: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(1_000).default(2),
  ),
  CLOUD_INFERENCE_MAX_WORKSPACE_DAILY_REQUESTS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(1_000_000).default(500),
  ),
  CLOUD_INFERENCE_MAX_WORKSPACE_DAILY_TOKENS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(1_000_000_000).default(1_000_000),
  ),
  CLOUD_INFERENCE_MAX_WORKSPACE_REQUESTS_PER_MINUTE: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(100_000).default(60),
  ),
  CLOUD_INFERENCE_MAX_WORKSPACE_MAX_CONCURRENT: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(1_000).default(10),
  ),
  CLOUD_INFERENCE_DEFAULT_MAX_OUTPUT_TOKENS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(32_768).default(512),
  ),
  CLOUD_INFERENCE_MAX_OUTPUT_TOKENS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(32_768).default(1_024),
  ),
  CLOUD_INFERENCE_REQUEST_TIMEOUT_MS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1_000).max(300_000).default(60_000),
  ),
  CLOUD_INFERENCE_MAX_REQUEST_BYTES: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(2_048).max(4_194_304).default(262_144),
  ),
  CLOUD_INFERENCE_MAX_INPUT_TOKENS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(256).max(500_000).default(16_000),
  ),
  CLOUD_INFERENCE_MAX_MESSAGES: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(2_000).default(200),
  ),
  CLOUD_INFERENCE_GRANT_TTL_DAYS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(365).default(90),
  ),
  CLOUD_INFERENCE_MAX_GRANTS_PER_WORKSPACE: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(100).default(10),
  ),
});

export interface CloudOryConfig {
  issuer: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  scopes: string;
}

export interface CloudInferenceLimitsConfig {
  dailyRequestLimit: number;
  dailyTokenLimit: number;
  requestsPerMinute: number;
  maxConcurrent: number;
}

export interface CloudInferenceConfig {
  enabled: boolean;
  openRouterApiKey: string | null;
  publicUrl: string;
  endpoint: string;
  model: "openrouter/free";
  upstreamUrl: "https://openrouter.ai/api/v1/chat/completions";
  maxOutputTokens: number;
  defaultMaxOutputTokens: number;
  requestTimeoutMs: number;
  maxRequestBytes: number;
  maxInputTokens: number;
  maxMessages: number;
  grantTtlDays: number;
  maxGrantsPerWorkspace: number;
  global: CloudInferenceLimitsConfig;
  workspaceDefaults: CloudInferenceLimitsConfig;
  workspaceMax: CloudInferenceLimitsConfig;
}

export interface CloudConfig {
  nodeEnv: "development" | "test" | "production";
  host: string;
  port: number;
  store: "postgres" | "memory";
  databaseUrl: string | null;
  frontendUrl: string | null;
  sessionSecret: string;
  ory: CloudOryConfig;
  secretKey: string | null;
  /** ES256 private JWK used to sign short-lived Nexus pairing and delegated tokens. */
  tokenSigningKey: string | null;
  /** Optional JSON array of previous public JWKs kept in JWKS during key rotation. */
  tokenPreviousPublicKeys: string | null;
  publicUrl: string;
  billing: {
    configured: boolean;
    serviceUrl: string | null;
  };
  inference: CloudInferenceConfig;
}

export function loadCloudConfig(environment: NodeJS.ProcessEnv = process.env): CloudConfig {
  const parsed = configurationSchema.parse(environment);
  if (parsed.NODE_ENV === "production" && parsed.CLOUD_STORE === "memory") {
    throw new Error("CLOUD_STORE=memory cannot be used in production");
  }
  const store = parsed.CLOUD_STORE ?? (parsed.NODE_ENV === "production" ? "postgres" : "memory");
  if (store === "postgres" && !parsed.CLOUD_DATABASE_URL) {
    throw new Error("CLOUD_DATABASE_URL is required when CLOUD_STORE=postgres");
  }
  if (parsed.CLOUD_SECRET_KEY) {
    const bytes = decodeSecretKey(parsed.CLOUD_SECRET_KEY);
    if (bytes.length !== 32) throw new Error("CLOUD_SECRET_KEY must decode to 32 bytes");
  }
  if (!parsed.CLOUD_ORY_ISSUER || !parsed.CLOUD_ORY_CLIENT_ID || !parsed.CLOUD_ORY_CLIENT_SECRET || !parsed.CLOUD_ORY_REDIRECT_URI) {
    throw new Error(
      "Shared KasiTek Ory login is required: set CLOUD_ORY_ISSUER, CLOUD_ORY_CLIENT_ID, CLOUD_ORY_CLIENT_SECRET and CLOUD_ORY_REDIRECT_URI",
    );
  }
  const ory: CloudOryConfig = {
    issuer: parsed.CLOUD_ORY_ISSUER.replace(/\/+$/, ""),
    clientId: parsed.CLOUD_ORY_CLIENT_ID,
    clientSecret: parsed.CLOUD_ORY_CLIENT_SECRET,
    redirectUri: parsed.CLOUD_ORY_REDIRECT_URI,
    scopes: "openid profile email",
  };
  if (parsed.NODE_ENV === "production" && !parsed.CLOUD_FRONTEND_URL) {
    throw new Error("CLOUD_FRONTEND_URL is required in production");
  }
  if (parsed.NODE_ENV === "production" && !parsed.CLOUD_TOKEN_SIGNING_KEY) {
    throw new Error(
      "CLOUD_TOKEN_SIGNING_KEY is required in production for Nexus server pairing (ES256 private JWK JSON)",
    );
  }
  const sessionSecret = parsed.CLOUD_SESSION_SECRET ?? parsed.CLOUD_SECRET_KEY ?? null;
  if (!sessionSecret || sessionSecret.length < 32) {
    throw new Error("CLOUD_SESSION_SECRET (32+ characters) is required for shared KasiTek Ory login");
  }
  const publicUrl = (parsed.CLOUD_PUBLIC_URL ?? `http://${parsed.HOST}:${parsed.PORT}`).replace(/\/+$/, "");
  const openRouterApiKey = parsed.CLOUD_INFERENCE_OPENROUTER_API_KEY ?? parsed.CLOUD_OPENROUTER_API_KEY ?? null;
  if (parsed.NODE_ENV === "production" && openRouterApiKey && !parsed.CLOUD_PUBLIC_URL) {
    throw new Error("CLOUD_PUBLIC_URL is required in production when platform inference is configured");
  }
  const globalLimits: CloudInferenceLimitsConfig = {
    dailyRequestLimit: parsed.CLOUD_INFERENCE_GLOBAL_DAILY_REQUESTS,
    dailyTokenLimit: parsed.CLOUD_INFERENCE_GLOBAL_DAILY_TOKENS,
    requestsPerMinute: parsed.CLOUD_INFERENCE_GLOBAL_REQUESTS_PER_MINUTE,
    maxConcurrent: parsed.CLOUD_INFERENCE_GLOBAL_MAX_CONCURRENT,
  };
  const workspaceDefaults: CloudInferenceLimitsConfig = {
    dailyRequestLimit: parsed.CLOUD_INFERENCE_WORKSPACE_DAILY_REQUESTS,
    dailyTokenLimit: parsed.CLOUD_INFERENCE_WORKSPACE_DAILY_TOKENS,
    requestsPerMinute: parsed.CLOUD_INFERENCE_WORKSPACE_REQUESTS_PER_MINUTE,
    maxConcurrent: parsed.CLOUD_INFERENCE_WORKSPACE_MAX_CONCURRENT,
  };
  const workspaceMax: CloudInferenceLimitsConfig = {
    dailyRequestLimit: parsed.CLOUD_INFERENCE_MAX_WORKSPACE_DAILY_REQUESTS,
    dailyTokenLimit: parsed.CLOUD_INFERENCE_MAX_WORKSPACE_DAILY_TOKENS,
    requestsPerMinute: parsed.CLOUD_INFERENCE_MAX_WORKSPACE_REQUESTS_PER_MINUTE,
    maxConcurrent: parsed.CLOUD_INFERENCE_MAX_WORKSPACE_MAX_CONCURRENT,
  };
  if (parsed.CLOUD_INFERENCE_DEFAULT_MAX_OUTPUT_TOKENS > parsed.CLOUD_INFERENCE_MAX_OUTPUT_TOKENS) {
    throw new Error("CLOUD_INFERENCE_DEFAULT_MAX_OUTPUT_TOKENS cannot exceed CLOUD_INFERENCE_MAX_OUTPUT_TOKENS");
  }
  for (const key of ["dailyRequestLimit", "dailyTokenLimit", "requestsPerMinute", "maxConcurrent"] as const) {
    if (workspaceDefaults[key] > workspaceMax[key]) {
      throw new Error(`CLOUD_INFERENCE workspace default ${key} cannot exceed the configured per-workspace max`);
    }
    if (workspaceMax[key] > globalLimits[key]) {
      throw new Error(`CLOUD_INFERENCE per-workspace max ${key} cannot exceed the global limit`);
    }
  }
  return {
    nodeEnv: parsed.NODE_ENV,
    host: parsed.HOST,
    port: parsed.PORT,
    store,
    databaseUrl: parsed.CLOUD_DATABASE_URL ?? null,
    frontendUrl: parsed.CLOUD_FRONTEND_URL ? parsed.CLOUD_FRONTEND_URL.replace(/\/+$/, "") : null,
    sessionSecret,
    ory,
    secretKey: parsed.CLOUD_SECRET_KEY ?? null,
    tokenSigningKey: parsed.CLOUD_TOKEN_SIGNING_KEY ?? null,
    tokenPreviousPublicKeys: parsed.CLOUD_TOKEN_PREVIOUS_PUBLIC_KEYS ?? null,
    publicUrl,
    billing: {
      configured: Boolean(
        parsed.CLOUD_BILLING_SERVICE_URL &&
        parsed.CLOUD_BILLING_SERVICE_SECRET &&
        parsed.CLOUD_BILLING_SNAPSHOT_SECRET,
      ),
      serviceUrl: parsed.CLOUD_BILLING_SERVICE_URL ?? null,
    },
    inference: {
      enabled: parsed.CLOUD_INFERENCE_ENABLED === "true",
      openRouterApiKey,
      publicUrl,
      endpoint: `${publicUrl}/v1/inference`,
      model: "openrouter/free",
      upstreamUrl: "https://openrouter.ai/api/v1/chat/completions",
      maxOutputTokens: parsed.CLOUD_INFERENCE_MAX_OUTPUT_TOKENS,
      defaultMaxOutputTokens: parsed.CLOUD_INFERENCE_DEFAULT_MAX_OUTPUT_TOKENS,
      requestTimeoutMs: parsed.CLOUD_INFERENCE_REQUEST_TIMEOUT_MS,
      maxRequestBytes: parsed.CLOUD_INFERENCE_MAX_REQUEST_BYTES,
      maxInputTokens: parsed.CLOUD_INFERENCE_MAX_INPUT_TOKENS,
      maxMessages: parsed.CLOUD_INFERENCE_MAX_MESSAGES,
      grantTtlDays: parsed.CLOUD_INFERENCE_GRANT_TTL_DAYS,
      maxGrantsPerWorkspace: parsed.CLOUD_INFERENCE_MAX_GRANTS_PER_WORKSPACE,
      global: globalLimits,
      workspaceDefaults,
      workspaceMax,
    },
  };
}

export function decodeSecretKey(value: string): Buffer {
  const trimmed = value.trim();
  if (/^[0-9a-f]{64}$/i.test(trimmed)) return Buffer.from(trimmed, "hex");
  const decoded = Buffer.from(trimmed, "base64");
  if (decoded.length > 0) return decoded;
  throw new Error("CLOUD_SECRET_KEY is not a valid hex or base64 key");
}
