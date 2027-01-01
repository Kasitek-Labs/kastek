import { z } from "zod";

const emptyToUndefined = (value: unknown) => (typeof value === "string" && value.trim() === "" ? undefined : value);

const configurationSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("127.0.0.1"),
  PORT: z.coerce.number().int().min(1).max(65_535).default(4180),
  SPECTRA_STORE: z.enum(["postgres", "memory"]).optional(),
  SPECTRA_DATABASE_URL: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  SPECTRA_FRONTEND_URL: z.preprocess(emptyToUndefined, z.url().optional()),
  SPECTRA_SESSION_SECRET: z.preprocess(emptyToUndefined, z.string().min(32).optional()),
  SPECTRA_ORY_ISSUER: z.preprocess(emptyToUndefined, z.url().optional()),
  SPECTRA_ORY_CLIENT_ID: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  SPECTRA_ORY_CLIENT_SECRET: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  SPECTRA_ORY_REDIRECT_URI: z.preprocess(emptyToUndefined, z.url().optional()),
  SPECTRA_PAIRING_ISSUER: z.preprocess(emptyToUndefined, z.url().optional()),
  SPECTRA_PAIRING_ACCESS_TTL_SECONDS: z.coerce.number().int().min(30).max(300).default(120),
  SPECTRA_PAIRING_PRIVATE_JWKS: z.preprocess(emptyToUndefined, z.string().min(2).optional()),
  SPECTRA_CORE_API_URL: z.preprocess(emptyToUndefined, z.url().optional()),
  SPECTRA_CORE_SERVICE_TOKEN: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  SPECTRA_SECRET_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  SPECTRA_ARTIFACT_DIR: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  SPECTRA_ALLOW_HTTP_TARGETS: z.enum(["true", "false"]).optional(),
  SPECTRA_ALLOW_PRIVATE_TARGETS: z.enum(["true", "false"]).optional(),
  SPECTRA_MAINTENANCE_MODE: z.enum(["off", "drain", "read_only"]).default("off"),
  SPECTRA_S3_ENDPOINT: z.preprocess(emptyToUndefined, z.url().optional()),
  SPECTRA_S3_REGION: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  SPECTRA_S3_BUCKET: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  SPECTRA_S3_ACCESS_KEY_ID: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  SPECTRA_S3_SECRET_ACCESS_KEY: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  SPECTRA_OTLP_PUBLIC_URL: z.preprocess(emptyToUndefined, z.url().optional()),
  SPECTRA_WORKER_CAPACITY: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(64).default(4)),
  SPECTRA_MANAGED_GRADER_API_URL: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  SPECTRA_MANAGED_GRADER_API_KEY: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  SPECTRA_MANAGED_GRADER_MODEL: z.preprocess(emptyToUndefined, z.string().min(1).max(200).optional()),
  SPECTRA_MANAGED_GRADER_INPUT_MICRO_USD_PER_MILLION: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(1_000_000_000).optional()),
  SPECTRA_MANAGED_GRADER_OUTPUT_MICRO_USD_PER_MILLION: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(1_000_000_000).optional()),
  SPECTRA_MANAGED_GRADER_MAX_INPUT_TOKENS: z.preprocess(emptyToUndefined, z.coerce.number().int().min(256).max(500_000).default(16_384)),
  SPECTRA_MANAGED_GRADER_INPUT_TOKEN_OVERHEAD: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(8192).default(256)),
  SPECTRA_MANAGED_GRADER_MAX_OUTPUT_TOKENS: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(8192).default(512)),
  SPECTRA_MANAGED_GRADER_MAX_PROMPT_CHARS: z.preprocess(emptyToUndefined, z.coerce.number().int().min(256).max(100_000).default(12_000)),
  SPECTRA_MANAGED_GRADER_TIMEOUT_MS: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1_000).max(120_000).default(30_000)),
});

export interface SpectraOryConfig {
  issuer: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  scopes: string;
}

export interface SpectraCoreConfig {
  apiUrl: string;
  serviceToken: string | null;
}

export interface SpectraManagedGraderConfig {
  /** OpenAI-compatible chat-completions base URL (server-side only). */
  apiUrl: string;
  apiKey: string;
  model: string;
  inputMicroUsdPerMillion: number;
  outputMicroUsdPerMillion: number;
  maxInputTokens: number;
  /** Conservative token allowance for chat message framing and model special tokens. */
  inputTokenOverhead: number;
  maxOutputTokens: number;
  maxPromptChars: number;
  timeoutMs: number;
}

export interface SpectraObjectStorageConfig {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export type SpectraMaintenanceMode = "off" | "drain" | "read_only";

export const DEFAULT_WORKER_CAPACITY = 4;
export const MAX_WORKER_CAPACITY = 64;

export interface SpectraConfig {
  nodeEnv: "development" | "test" | "production";
  host: string;
  port: number;
  store: "postgres" | "memory";
  databaseUrl: string | null;
  frontendUrl: string | null;
  sessionSecret: string | null;
  ory: SpectraOryConfig | null;
  core: SpectraCoreConfig | null;
  secretKey: string | null;
  pairingIssuer: string;
  pairingAccessTokenTtlSeconds: number;
  pairingPrivateJwks: Array<Record<string, unknown>> | null;
  artifactDir: string;
  allowHttpTargets: boolean;
  allowPrivateTargets: boolean;
  maintenanceMode: SpectraMaintenanceMode;
  objectStorage: SpectraObjectStorageConfig | null;
  otlpPublicUrl: string | null;
  workerCapacity: number;
  managedGrader: SpectraManagedGraderConfig | null;
}

export function decodeSecretKey(value: string): Buffer {
  const trimmed = value.trim();
  if (/^[0-9a-f]{64}$/i.test(trimmed)) return Buffer.from(trimmed, "hex");
  const decoded = Buffer.from(trimmed, "base64");
  if (decoded.length !== 32) throw new Error("SPECTRA_SECRET_KEY must decode to 32 bytes");
  return decoded;
}

export interface SpectraConfigOptions {
  /** API and web builds require the shared KasiTek Ory identity client. Workers only need store and engine settings. */
  requireOry?: boolean;
}

export function loadSpectraConfig(environment: NodeJS.ProcessEnv = process.env, options: SpectraConfigOptions = {}): SpectraConfig {
  const parsed = configurationSchema.parse(environment);
  const requireOry = options.requireOry !== false;
  if (parsed.NODE_ENV === "production" && parsed.SPECTRA_STORE === "memory") {
    throw new Error("SPECTRA_STORE=memory cannot be used in production");
  }
  const store = parsed.SPECTRA_STORE ?? (parsed.NODE_ENV === "production" ? "postgres" : "memory");
  if (store === "postgres" && !parsed.SPECTRA_DATABASE_URL) {
    throw new Error("SPECTRA_DATABASE_URL is required when SPECTRA_STORE=postgres");
  }
  if (parsed.SPECTRA_SECRET_KEY) decodeSecretKey(parsed.SPECTRA_SECRET_KEY);
  if (parsed.NODE_ENV === "production" && !parsed.SPECTRA_SECRET_KEY) {
    throw new Error("SPECTRA_SECRET_KEY is required in production");
  }
  let ory: SpectraOryConfig | null = null;
  if (requireOry) {
    if (!parsed.SPECTRA_ORY_ISSUER || !parsed.SPECTRA_ORY_CLIENT_ID || !parsed.SPECTRA_ORY_CLIENT_SECRET || !parsed.SPECTRA_ORY_REDIRECT_URI) {
      throw new Error(
        "Shared KasiTek Ory login is required: set SPECTRA_ORY_ISSUER, SPECTRA_ORY_CLIENT_ID, SPECTRA_ORY_CLIENT_SECRET and SPECTRA_ORY_REDIRECT_URI",
      );
    }
    ory = {
      issuer: parsed.SPECTRA_ORY_ISSUER.replace(/\/+$/, ""),
      clientId: parsed.SPECTRA_ORY_CLIENT_ID,
      clientSecret: parsed.SPECTRA_ORY_CLIENT_SECRET,
      redirectUri: parsed.SPECTRA_ORY_REDIRECT_URI,
      scopes: "openid profile email",
    };
  }
  const core = parsed.SPECTRA_CORE_API_URL
    ? { apiUrl: parsed.SPECTRA_CORE_API_URL.replace(/\/+$/, ""), serviceToken: parsed.SPECTRA_CORE_SERVICE_TOKEN ?? null }
    : null;
  if (parsed.NODE_ENV === "production" && !parsed.SPECTRA_FRONTEND_URL) {
    throw new Error("SPECTRA_FRONTEND_URL is required in production");
  }
  let pairingPrivateJwks: Array<Record<string, unknown>> | null = null;
  if (parsed.SPECTRA_PAIRING_PRIVATE_JWKS) {
    let decoded: unknown;
    try {
      decoded = JSON.parse(parsed.SPECTRA_PAIRING_PRIVATE_JWKS);
    } catch {
      throw new Error("SPECTRA_PAIRING_PRIVATE_JWKS must be a JSON array of ES256 private JWKs");
    }
    if (!Array.isArray(decoded) || decoded.length === 0 || decoded.some((entry) => !entry || typeof entry !== "object" || Array.isArray(entry))) {
      throw new Error("SPECTRA_PAIRING_PRIVATE_JWKS must contain at least one ES256 private JWK");
    }
    pairingPrivateJwks = decoded as Array<Record<string, unknown>>;
  }
  const pairingIssuerRaw =
    parsed.SPECTRA_PAIRING_ISSUER
    ?? (parsed.SPECTRA_FRONTEND_URL ? new URL(parsed.SPECTRA_FRONTEND_URL).origin : `http://127.0.0.1:${parsed.PORT}`);
  let pairingIssuerUrl: URL;
  try {
    pairingIssuerUrl = new URL(pairingIssuerRaw);
  } catch {
    throw new Error("SPECTRA_PAIRING_ISSUER must be a valid URL");
  }
  if (pairingIssuerUrl.username || pairingIssuerUrl.password || pairingIssuerUrl.search || pairingIssuerUrl.hash) {
    throw new Error("SPECTRA_PAIRING_ISSUER must be a plain origin URL without credentials, query or fragment");
  }
  if (pairingIssuerUrl.protocol !== "https:" && pairingIssuerUrl.protocol !== "http:") {
    throw new Error("SPECTRA_PAIRING_ISSUER must use HTTP or HTTPS");
  }
  const pairingLoopback = ["localhost", "127.0.0.1", "[::1]", "::1"].includes(pairingIssuerUrl.hostname);
  if (parsed.NODE_ENV === "production" && pairingIssuerUrl.protocol !== "https:") {
    throw new Error("SPECTRA_PAIRING_ISSUER must use HTTPS in production");
  }
  if (pairingIssuerUrl.protocol === "http:" && !pairingLoopback) {
    throw new Error("SPECTRA_PAIRING_ISSUER must use HTTPS except on loopback development origins");
  }
  const pairingIssuer = `${pairingIssuerUrl.origin}${pairingIssuerUrl.pathname.replace(/\/+$/, "")}`;
  const sessionSecret = parsed.SPECTRA_SESSION_SECRET ?? parsed.SPECTRA_SECRET_KEY ?? null;
  if (requireOry && (!sessionSecret || sessionSecret.length < 32)) {
    throw new Error("SPECTRA_SESSION_SECRET (32+ characters) is required for shared KasiTek Ory login");
  }
  if (parsed.NODE_ENV === "production" && parsed.SPECTRA_ALLOW_HTTP_TARGETS === "true") {
    throw new Error("SPECTRA_ALLOW_HTTP_TARGETS cannot be enabled in production");
  }
  if (parsed.NODE_ENV === "production" && parsed.SPECTRA_ALLOW_PRIVATE_TARGETS === "true") {
    throw new Error("SPECTRA_ALLOW_PRIVATE_TARGETS cannot be enabled in production");
  }
  const s3Keys = ["SPECTRA_S3_ENDPOINT", "SPECTRA_S3_REGION", "SPECTRA_S3_BUCKET", "SPECTRA_S3_ACCESS_KEY_ID", "SPECTRA_S3_SECRET_ACCESS_KEY"] as const;
  const s3Provided = s3Keys.filter((key) => parsed[key]);
  if (s3Provided.length > 0 && s3Provided.length !== s3Keys.length) {
    throw new Error("Spectra private object storage configuration is incomplete; set all SPECTRA_S3_* variables or none");
  }
  let objectStorage: SpectraObjectStorageConfig | null = null;
  if (s3Provided.length === s3Keys.length) {
    const endpoint = new URL(parsed.SPECTRA_S3_ENDPOINT!);
    if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash || endpoint.pathname !== "/") {
      throw new Error("SPECTRA_S3_ENDPOINT must be an origin without credentials, path, query or fragment");
    }
    if (endpoint.protocol !== "https:" && !(endpoint.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname))) {
      throw new Error("SPECTRA_S3_ENDPOINT requires HTTPS (HTTP is allowed only for loopback development)");
    }
    if (parsed.NODE_ENV === "production" && endpoint.protocol !== "https:") {
      throw new Error("SPECTRA_S3_ENDPOINT requires HTTPS in production");
    }
    if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(parsed.SPECTRA_S3_BUCKET!)) {
      throw new Error("SPECTRA_S3_BUCKET is not a valid bucket name");
    }
    if (!/^[a-z0-9-]{1,32}$/.test(parsed.SPECTRA_S3_REGION!)) {
      throw new Error("SPECTRA_S3_REGION is not a valid region");
    }
    objectStorage = {
      endpoint: endpoint.origin,
      region: parsed.SPECTRA_S3_REGION!,
      bucket: parsed.SPECTRA_S3_BUCKET!,
      accessKeyId: parsed.SPECTRA_S3_ACCESS_KEY_ID!,
      secretAccessKey: parsed.SPECTRA_S3_SECRET_ACCESS_KEY!,
    };
  }
  const isProduction = parsed.NODE_ENV === "production";
  const managedGraderCore = [
    parsed.SPECTRA_MANAGED_GRADER_API_URL,
    parsed.SPECTRA_MANAGED_GRADER_API_KEY,
    parsed.SPECTRA_MANAGED_GRADER_MODEL,
    parsed.SPECTRA_MANAGED_GRADER_INPUT_MICRO_USD_PER_MILLION,
    parsed.SPECTRA_MANAGED_GRADER_OUTPUT_MICRO_USD_PER_MILLION,
  ];
  const managedGraderProvided = managedGraderCore.some((value) => value !== undefined);
  if (managedGraderProvided && managedGraderCore.some((value) => value === undefined)) {
    throw new Error(
      "SPECTRA_MANAGED_GRADER_API_URL, SPECTRA_MANAGED_GRADER_API_KEY, SPECTRA_MANAGED_GRADER_MODEL, SPECTRA_MANAGED_GRADER_INPUT_MICRO_USD_PER_MILLION and SPECTRA_MANAGED_GRADER_OUTPUT_MICRO_USD_PER_MILLION must be set together",
    );
  }
  let managedGrader: SpectraManagedGraderConfig | null = null;
  if (managedGraderProvided) {
    let endpoint: URL;
    try {
      endpoint = new URL(parsed.SPECTRA_MANAGED_GRADER_API_URL!);
    } catch {
      throw new Error("SPECTRA_MANAGED_GRADER_API_URL must be a valid URL");
    }
    if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
      throw new Error("SPECTRA_MANAGED_GRADER_API_URL must not contain credentials, query or fragment");
    }
    const loopback = ["localhost", "127.0.0.1", "[::1]", "::1"].includes(endpoint.hostname);
    if (endpoint.protocol !== "https:" && !(endpoint.protocol === "http:" && loopback && !isProduction)) {
      throw new Error("SPECTRA_MANAGED_GRADER_API_URL requires HTTPS (HTTP loopback is allowed only outside production)");
    }
    const managedGraderModel = parsed.SPECTRA_MANAGED_GRADER_MODEL!.trim();
    const managedGraderApiKey = parsed.SPECTRA_MANAGED_GRADER_API_KEY!.trim();
    if (!managedGraderModel) throw new Error("SPECTRA_MANAGED_GRADER_MODEL must not be blank");
    if (!managedGraderApiKey) throw new Error("SPECTRA_MANAGED_GRADER_API_KEY must not be blank");
    managedGrader = {
      apiUrl: `${endpoint.origin}${endpoint.pathname.replace(/\/+$/, "")}`,
      apiKey: managedGraderApiKey,
      model: managedGraderModel,
      inputMicroUsdPerMillion: parsed.SPECTRA_MANAGED_GRADER_INPUT_MICRO_USD_PER_MILLION!,
      outputMicroUsdPerMillion: parsed.SPECTRA_MANAGED_GRADER_OUTPUT_MICRO_USD_PER_MILLION!,
      maxInputTokens: parsed.SPECTRA_MANAGED_GRADER_MAX_INPUT_TOKENS,
      inputTokenOverhead: parsed.SPECTRA_MANAGED_GRADER_INPUT_TOKEN_OVERHEAD,
      maxOutputTokens: parsed.SPECTRA_MANAGED_GRADER_MAX_OUTPUT_TOKENS,
      maxPromptChars: parsed.SPECTRA_MANAGED_GRADER_MAX_PROMPT_CHARS,
      timeoutMs: parsed.SPECTRA_MANAGED_GRADER_TIMEOUT_MS,
    };
  }
  const billingValues = [
    environment.BILLING_SERVICE_URL?.trim(),
    environment.BILLING_SERVICE_SECRET?.trim(),
    environment.BILLING_SNAPSHOT_SECRET?.trim(),
  ];
  const billingConfigured = billingValues.every(Boolean);
  if (billingValues.some(Boolean) && !billingConfigured) {
    throw new Error("BILLING_SERVICE_URL, BILLING_SERVICE_SECRET and BILLING_SNAPSHOT_SECRET must be set together");
  }
  if (
    isProduction &&
    !billingConfigured &&
    environment.SPECTRA_ALLOW_UNBILLED?.trim().toLowerCase() !== "true"
  ) {
    throw new Error("Production Spectra requires billing service configuration or explicit SPECTRA_ALLOW_UNBILLED=true");
  }
  if (isProduction && managedGrader && !billingConfigured) {
    throw new Error("SPECTRA_MANAGED_GRADER_* requires Billing service configuration; refusing unmetered managed grading");
  }
  return {
    nodeEnv: parsed.NODE_ENV,
    host: parsed.HOST,
    port: parsed.PORT,
    store,
    databaseUrl: parsed.SPECTRA_DATABASE_URL ?? null,
    frontendUrl: parsed.SPECTRA_FRONTEND_URL ? parsed.SPECTRA_FRONTEND_URL.replace(/\/+$/, "") : null,
    sessionSecret,
    ory,
    core,
    secretKey: parsed.SPECTRA_SECRET_KEY ?? null,
    pairingIssuer,
    pairingAccessTokenTtlSeconds: parsed.SPECTRA_PAIRING_ACCESS_TTL_SECONDS,
    pairingPrivateJwks,
    artifactDir: parsed.SPECTRA_ARTIFACT_DIR ?? ".runtime/spectra/artifacts",
    allowHttpTargets: parsed.SPECTRA_ALLOW_HTTP_TARGETS === "true",
    allowPrivateTargets: parsed.SPECTRA_ALLOW_PRIVATE_TARGETS === "true",
    maintenanceMode: parsed.SPECTRA_MAINTENANCE_MODE,
    objectStorage,
    otlpPublicUrl: parsed.SPECTRA_OTLP_PUBLIC_URL ? parsed.SPECTRA_OTLP_PUBLIC_URL.replace(/\/+$/, "") : null,
    workerCapacity: parsed.SPECTRA_WORKER_CAPACITY,
    managedGrader,
  };
}
