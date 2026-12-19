import { z } from "zod";

const emptyToUndefined = (value: unknown) => (typeof value === "string" && value.trim() === "" ? undefined : value);

const configurationSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("127.0.0.1"),
  PORT: z.coerce.number().int().min(1).max(65_535).default(4160),
  CLOUD_STORE: z.enum(["postgres", "memory"]).optional(),
  CLOUD_DATABASE_URL: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  CLOUD_AUTH_MODE: z.enum(["development", "ory"]).default("development"),
  CLOUD_FRONTEND_URL: z.preprocess(emptyToUndefined, z.url().optional()),
  CLOUD_SESSION_SECRET: z.preprocess(emptyToUndefined, z.string().min(32).optional()),
  CLOUD_ORY_ISSUER: z.preprocess(emptyToUndefined, z.url().optional()),
  CLOUD_ORY_CLIENT_ID: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  CLOUD_ORY_CLIENT_SECRET: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  CLOUD_ORY_REDIRECT_URI: z.preprocess(emptyToUndefined, z.url().optional()),
  CLOUD_SECRET_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  CLOUD_BILLING_SERVICE_URL: z.preprocess(emptyToUndefined, z.url().optional()),
  CLOUD_BILLING_SERVICE_SECRET: z.preprocess(emptyToUndefined, z.string().min(32).optional()),
  CLOUD_BILLING_SNAPSHOT_SECRET: z.preprocess(emptyToUndefined, z.string().min(32).optional()),
});

export interface CloudOryConfig {
  issuer: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  scopes: string;
}

export interface CloudConfig {
  nodeEnv: "development" | "test" | "production";
  host: string;
  port: number;
  store: "postgres" | "memory";
  databaseUrl: string | null;
  authMode: "development" | "ory";
  frontendUrl: string | null;
  sessionSecret: string | null;
  ory: CloudOryConfig | null;
  secretKey: string | null;
  billing: {
    configured: boolean;
    serviceUrl: string | null;
  };
}

export function loadCloudConfig(environment: NodeJS.ProcessEnv = process.env): CloudConfig {
  const parsed = configurationSchema.parse(environment);
  if (parsed.NODE_ENV === "production" && parsed.CLOUD_AUTH_MODE === "development") {
    throw new Error("Development auth cannot be used in production; configure CLOUD_AUTH_MODE=ory");
  }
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
  let ory: CloudOryConfig | null = null;
  if (parsed.CLOUD_AUTH_MODE === "ory") {
    if (!parsed.CLOUD_ORY_ISSUER || !parsed.CLOUD_ORY_CLIENT_ID || !parsed.CLOUD_ORY_CLIENT_SECRET || !parsed.CLOUD_ORY_REDIRECT_URI) {
      throw new Error(
        "CLOUD_ORY_ISSUER, CLOUD_ORY_CLIENT_ID, CLOUD_ORY_CLIENT_SECRET and CLOUD_ORY_REDIRECT_URI are required for CLOUD_AUTH_MODE=ory",
      );
    }
    ory = {
      issuer: parsed.CLOUD_ORY_ISSUER.replace(/\/+$/, ""),
      clientId: parsed.CLOUD_ORY_CLIENT_ID,
      clientSecret: parsed.CLOUD_ORY_CLIENT_SECRET,
      redirectUri: parsed.CLOUD_ORY_REDIRECT_URI,
      scopes: "openid profile email",
    };
  }
  if (parsed.NODE_ENV === "production" && !parsed.CLOUD_FRONTEND_URL) {
    throw new Error("CLOUD_FRONTEND_URL is required in production");
  }
  const sessionSecret = parsed.CLOUD_SESSION_SECRET ?? (parsed.CLOUD_AUTH_MODE === "ory" ? parsed.CLOUD_SECRET_KEY : undefined) ?? null;
  if (parsed.CLOUD_AUTH_MODE === "ory" && (!sessionSecret || sessionSecret.length < 32)) {
    throw new Error("CLOUD_SESSION_SECRET (32+ characters) is required for CLOUD_AUTH_MODE=ory");
  }
  return {
    nodeEnv: parsed.NODE_ENV,
    host: parsed.HOST,
    port: parsed.PORT,
    store,
    databaseUrl: parsed.CLOUD_DATABASE_URL ?? null,
    authMode: parsed.CLOUD_AUTH_MODE,
    frontendUrl: parsed.CLOUD_FRONTEND_URL ? parsed.CLOUD_FRONTEND_URL.replace(/\/+$/, "") : null,
    sessionSecret,
    ory,
    secretKey: parsed.CLOUD_SECRET_KEY ?? null,
    billing: {
      configured: Boolean(
        parsed.CLOUD_BILLING_SERVICE_URL &&
        parsed.CLOUD_BILLING_SERVICE_SECRET &&
        parsed.CLOUD_BILLING_SNAPSHOT_SECRET,
      ),
      serviceUrl: parsed.CLOUD_BILLING_SERVICE_URL ?? null,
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
