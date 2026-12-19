import { z } from "zod";

const emptyToUndefined = (value: unknown) => (typeof value === "string" && value.trim() === "" ? undefined : value);

const configurationSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("127.0.0.1"),
  PORT: z.coerce.number().int().min(1).max(65_535).default(4160),
  CLOUD_STORE: z.enum(["postgres", "memory"]).optional(),
  CLOUD_DATABASE_URL: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  CLOUD_AUTH_MODE: z.enum(["development"]).default("development"),
  CLOUD_SECRET_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  CLOUD_BILLING_SERVICE_URL: z.preprocess(emptyToUndefined, z.url().optional()),
  CLOUD_BILLING_SERVICE_SECRET: z.preprocess(emptyToUndefined, z.string().min(32).optional()),
  CLOUD_BILLING_SNAPSHOT_SECRET: z.preprocess(emptyToUndefined, z.string().min(32).optional()),
});

export interface CloudConfig {
  nodeEnv: "development" | "test" | "production";
  host: string;
  port: number;
  store: "postgres" | "memory";
  databaseUrl: string | null;
  authMode: "development";
  secretKey: string | null;
  billing: {
    configured: boolean;
    serviceUrl: string | null;
  };
}

export function loadCloudConfig(environment: NodeJS.ProcessEnv = process.env): CloudConfig {
  const parsed = configurationSchema.parse(environment);
  if (parsed.NODE_ENV === "production" && parsed.CLOUD_AUTH_MODE === "development") {
    throw new Error("Development auth cannot be used in production; configure an identity provider first");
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
  return {
    nodeEnv: parsed.NODE_ENV,
    host: parsed.HOST,
    port: parsed.PORT,
    store,
    databaseUrl: parsed.CLOUD_DATABASE_URL ?? null,
    authMode: parsed.CLOUD_AUTH_MODE,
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
