import type { ChannelAppProvider } from "@kasitek-labs/contracts/content";

export interface PlatformProviderAppDefaults {
  clientId: string;
  clientSecret: string | null;
  callbackUrl: string | null;
  metadata?: Record<string, unknown>;
}

export interface ChannelsConfig {
  environment: string;
  databaseUrl: string;
  host: string;
  port: number;
  publicUrl: string;
  internalSecret: string;
  encryptionKey: string;
  webhookSecret: string;
  metaWebhookVerifyToken: string | null;
  workerIntervalSeconds: number;
  workerBatchSize: number;
  defaultApps: Partial<Record<ChannelAppProvider, PlatformProviderAppDefaults>>;
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function secret(env: NodeJS.ProcessEnv, name: string): string {
  const value = required(env, name);
  if (Buffer.byteLength(value) < 32) {
    throw new Error(`${name} requires at least 32 bytes`);
  }
  return value;
}

function integer(
  value: string | undefined,
  fallback: number,
  min: number,
  max: number,
  name: string,
): number {
  if (value == null || value.trim() === "") return fallback;
  if (!/^\+?\d+$/.test(value.trim())) throw new Error(`${name} must be an integer`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${name} is out of range`);
  }
  return parsed;
}

function origin(value: string): string {
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("Configured URL must be an HTTP(S) origin");
  }
  return url.origin;
}

function loadDefaultApps(
  env: NodeJS.ProcessEnv,
  publicUrl: string,
): Partial<Record<ChannelAppProvider, PlatformProviderAppDefaults>> {
  const defaults: Partial<Record<ChannelAppProvider, PlatformProviderAppDefaults>> = {};
  const cb = (provider: ChannelAppProvider) =>
    `${publicUrl}/webhooks/${provider}/oauth`;

  const metaId = env.AUTH_META_APP_ID?.trim();
  const metaSecret = env.AUTH_META_APP_SECRET?.trim();
  if (metaId && metaSecret) {
    defaults.meta = { clientId: metaId, clientSecret: metaSecret, callbackUrl: cb("meta") };
  }

  const igId = env.AUTH_INSTAGRAM_APP_ID?.trim();
  const igSecret = env.AUTH_INSTAGRAM_APP_SECRET?.trim();
  if (igId && igSecret) {
    defaults.instagram = { clientId: igId, clientSecret: igSecret, callbackUrl: cb("instagram") };
  }

  const threadsId = env.AUTH_THREADS_APP_ID?.trim();
  const threadsSecret = env.AUTH_THREADS_APP_SECRET?.trim();
  if (threadsId && threadsSecret) {
    defaults.threads = { clientId: threadsId, clientSecret: threadsSecret, callbackUrl: cb("threads") };
  }

  const tiktokId = env.AUTH_TIKTOK_CLIENT_KEY?.trim();
  const tiktokSecret = env.AUTH_TIKTOK_CLIENT_SECRET?.trim();
  if (tiktokId && tiktokSecret) {
    defaults.tiktok = { clientId: tiktokId, clientSecret: tiktokSecret, callbackUrl: cb("tiktok") };
  }

  const linkedinId = env.AUTH_LINKEDIN_CLIENT_ID?.trim();
  const linkedinSecret = env.AUTH_LINKEDIN_CLIENT_SECRET?.trim();
  if (linkedinId && linkedinSecret) {
    defaults.linkedin = { clientId: linkedinId, clientSecret: linkedinSecret, callbackUrl: cb("linkedin") };
  }

  const xId = env.AUTH_X_CLIENT_ID?.trim();
  if (xId) {
    defaults.x = {
      clientId: xId,
      clientSecret: env.AUTH_X_CLIENT_SECRET?.trim() ?? null,
      callbackUrl: cb("x"),
    };
  }

  const bskyClientId = env.AUTH_BLUESKY_OAUTH_CLIENT_ID?.trim();
  const bskyPrivateKey = env.AUTH_BLUESKY_OAUTH_CLIENT_PRIVATE_KEY?.trim();
  if (bskyClientId && bskyPrivateKey) {
    defaults.bluesky = {
      clientId: bskyClientId,
      clientSecret: bskyPrivateKey,
      callbackUrl: cb("bluesky"),
      metadata: {
        clientUri: env.AUTH_BLUESKY_OAUTH_CLIENT_URI?.trim() || publicUrl,
        clientName: env.AUTH_BLUESKY_OAUTH_CLIENT_NAME?.trim() || "Kasitek",
        clientKeyId: env.AUTH_BLUESKY_OAUTH_CLIENT_KEY_ID?.trim() || undefined,
      },
    };
  }

  return defaults;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ChannelsConfig {
  const environment =
    env.CHANNELS_ENVIRONMENT ?? env.ENVIRONMENT ?? env.NODE_ENV ?? "development";
  if (!/^[a-z][a-z0-9_-]{0,31}$/.test(environment)) {
    throw new Error("Invalid environment");
  }
  const databaseUrl = env.CHANNELS_DATABASE_URL ?? env.DATABASE_URL;
  if (!databaseUrl) throw new Error("CHANNELS_DATABASE_URL is required");

  const port = integer(env.CHANNELS_PORT ?? env.PORT, 4600, 1, 65_535, "CHANNELS_PORT");
  const publicUrl = origin(env.CHANNELS_PUBLIC_URL ?? `http://localhost:${port}`);
  const internalSecret = secret(env, "CHANNELS_INTERNAL_SECRET");
  const encryptionKey = secret(env, "CHANNELS_ENCRYPTION_KEY");
  const webhookSecret = env.CHANNELS_WEBHOOK_SECRET?.trim()
    ? secret(env, "CHANNELS_WEBHOOK_SECRET")
    : internalSecret;

  return {
    environment,
    databaseUrl,
    host: env.CHANNELS_HOST ?? "127.0.0.1",
    port,
    publicUrl,
    internalSecret,
    encryptionKey,
    webhookSecret,
    metaWebhookVerifyToken: env.CHANNELS_META_WEBHOOK_VERIFY_TOKEN?.trim() || null,
    workerIntervalSeconds: integer(
      env.CHANNELS_WORKER_INTERVAL_SECONDS,
      15,
      1,
      3600,
      "CHANNELS_WORKER_INTERVAL_SECONDS",
    ),
    workerBatchSize: integer(
      env.CHANNELS_WORKER_BATCH_SIZE,
      50,
      1,
      500,
      "CHANNELS_WORKER_BATCH_SIZE",
    ),
    defaultApps: loadDefaultApps(env, publicUrl),
  };
}
