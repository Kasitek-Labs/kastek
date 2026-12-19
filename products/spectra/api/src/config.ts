import { z } from "zod";

const emptyToUndefined = (value: unknown) => (typeof value === "string" && value.trim() === "" ? undefined : value);

const configurationSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("127.0.0.1"),
  PORT: z.coerce.number().int().min(1).max(65_535).default(4180),
  SPECTRA_STORE: z.enum(["postgres", "memory"]).optional(),
  SPECTRA_DATABASE_URL: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  SPECTRA_AUTH_MODE: z.enum(["development", "ory"]).default("development"),
  SPECTRA_FRONTEND_URL: z.preprocess(emptyToUndefined, z.url().optional()),
  SPECTRA_SESSION_SECRET: z.preprocess(emptyToUndefined, z.string().min(32).optional()),
  SPECTRA_ORY_ISSUER: z.preprocess(emptyToUndefined, z.url().optional()),
  SPECTRA_ORY_CLIENT_ID: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  SPECTRA_ORY_CLIENT_SECRET: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  SPECTRA_ORY_REDIRECT_URI: z.preprocess(emptyToUndefined, z.url().optional()),
  SPECTRA_CORE_API_URL: z.preprocess(emptyToUndefined, z.url().optional()),
  SPECTRA_CORE_SERVICE_TOKEN: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  SPECTRA_SECRET_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  SPECTRA_ARTIFACT_DIR: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  SPECTRA_ALLOW_HTTP_TARGETS: z.enum(["true", "false"]).optional(),
  SPECTRA_ALLOW_PRIVATE_TARGETS: z.enum(["true", "false"]).optional(),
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

export interface SpectraConfig {
  nodeEnv: "development" | "test" | "production";
  host: string;
  port: number;
  store: "postgres" | "memory";
  databaseUrl: string | null;
  authMode: "development" | "ory";
  frontendUrl: string | null;
  sessionSecret: string | null;
  ory: SpectraOryConfig | null;
  core: SpectraCoreConfig | null;
  secretKey: string | null;
  artifactDir: string;
  allowHttpTargets: boolean;
  allowPrivateTargets: boolean;
}

export function decodeSecretKey(value: string): Buffer {
  const trimmed = value.trim();
  if (/^[0-9a-f]{64}$/i.test(trimmed)) return Buffer.from(trimmed, "hex");
  const decoded = Buffer.from(trimmed, "base64");
  if (decoded.length !== 32) throw new Error("SPECTRA_SECRET_KEY must decode to 32 bytes");
  return decoded;
}

export function loadSpectraConfig(environment: NodeJS.ProcessEnv = process.env): SpectraConfig {
  const parsed = configurationSchema.parse(environment);
  if (parsed.NODE_ENV === "production" && parsed.SPECTRA_AUTH_MODE === "development") {
    throw new Error("Development auth cannot be used in production; configure SPECTRA_AUTH_MODE=ory");
  }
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
  if (parsed.SPECTRA_AUTH_MODE === "ory") {
    if (!parsed.SPECTRA_ORY_ISSUER || !parsed.SPECTRA_ORY_CLIENT_ID || !parsed.SPECTRA_ORY_CLIENT_SECRET || !parsed.SPECTRA_ORY_REDIRECT_URI) {
      throw new Error(
        "SPECTRA_ORY_ISSUER, SPECTRA_ORY_CLIENT_ID, SPECTRA_ORY_CLIENT_SECRET and SPECTRA_ORY_REDIRECT_URI are required for SPECTRA_AUTH_MODE=ory",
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
  if (core && parsed.SPECTRA_AUTH_MODE !== "ory") {
    throw new Error("SPECTRA_CORE_API_URL requires SPECTRA_AUTH_MODE=ory");
  }
  if (parsed.NODE_ENV === "production" && !parsed.SPECTRA_FRONTEND_URL) {
    throw new Error("SPECTRA_FRONTEND_URL is required in production");
  }
  const sessionSecret = parsed.SPECTRA_SESSION_SECRET ?? parsed.SPECTRA_SECRET_KEY ?? null;
  if (parsed.SPECTRA_AUTH_MODE === "ory" && (!sessionSecret || sessionSecret.length < 32)) {
    throw new Error("SPECTRA_SESSION_SECRET (32+ characters) is required for SPECTRA_AUTH_MODE=ory");
  }
  if (parsed.NODE_ENV === "production" && parsed.SPECTRA_ALLOW_HTTP_TARGETS === "true") {
    throw new Error("SPECTRA_ALLOW_HTTP_TARGETS cannot be enabled in production");
  }
  if (parsed.NODE_ENV === "production" && parsed.SPECTRA_ALLOW_PRIVATE_TARGETS === "true") {
    throw new Error("SPECTRA_ALLOW_PRIVATE_TARGETS cannot be enabled in production");
  }
  const isProduction = parsed.NODE_ENV === "production";
  return {
    nodeEnv: parsed.NODE_ENV,
    host: parsed.HOST,
    port: parsed.PORT,
    store,
    databaseUrl: parsed.SPECTRA_DATABASE_URL ?? null,
    authMode: parsed.SPECTRA_AUTH_MODE,
    frontendUrl: parsed.SPECTRA_FRONTEND_URL ? parsed.SPECTRA_FRONTEND_URL.replace(/\/+$/, "") : null,
    sessionSecret,
    ory,
    core,
    secretKey: parsed.SPECTRA_SECRET_KEY ?? null,
    artifactDir: parsed.SPECTRA_ARTIFACT_DIR ?? ".runtime/spectra/artifacts",
    allowHttpTargets: parsed.SPECTRA_ALLOW_HTTP_TARGETS === "true",
    allowPrivateTargets: parsed.SPECTRA_ALLOW_PRIVATE_TARGETS === "true",
  };
}
