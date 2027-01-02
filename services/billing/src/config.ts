import { bad } from "./util.js";

export interface BillingIssuerConfig {
  name: string;
  addressLines: string[];
  taxId: string | null;
  email: string | null;
  website: string | null;
}

export interface BillingMailConfig {
  endpoint: string;
  apiKey: string;
  from: string;
  appUrl: string;
  maxAttempts: number;
  /** How long a worker holds a claimed notification before another worker may reclaim it. */
  leaseSeconds: number;
}

export interface BillingConfig {
  environment: string;
  sandbox: boolean;
  databaseUrl: string;
  host: string;
  port: number;
  publicUrl: string;
  internalSecret: string;
  snapshotSecret: string;
  adminSecret: string | null;
  adminAudience: string;
  issuer: BillingIssuerConfig;
  mail: BillingMailConfig | null;
  lowBalanceThresholdMicroUsd: number;
  paystack: {
    mode: "test" | "live";
    secret: string;
    baseUrl: string;
  } | null;
  defaultCurrency: string;
  taxRateBps: number;
  invoicePrefix: string;
  reconciliationIntervalSeconds: number;
  reconciliationBatchSize: number;
  returnOrigins: string[];
  freePlanKey: string | null;
  trialPlanKey: string | null;
  trialDays: number;
  snapshotTtlSeconds: number;
  /** Global daily ceiling for PROMOTION credit grants (micro-USD). 0 disables promo grants. */
  promoDailyLimitMicroUsd: number;
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function secret(env: NodeJS.ProcessEnv, name: string): string {
  const value = required(env, name);
  if (Buffer.byteLength(value) < 32)
    throw new Error(`${name} requires at least 32 bytes`);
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
  if (!/^\+?\d+$/.test(value.trim()))
    throw new Error(`${name} must be an integer`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max)
    throw new Error(`${name} is out of range`);
  return parsed;
}

function origin(value: string): string {
  const url = new URL(value);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw new Error("Configured URL must be an absolute HTTP(S) origin");
  return url.origin;
}

function optionalPlanKey(
  value: string | undefined,
  fallback: string | null,
  name: string,
): string | null {
  if (value === undefined) return fallback;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (!/^[a-z0-9._-]{1,80}$/.test(trimmed))
    throw new Error(`${name} must be a valid plan key`);
  return trimmed;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): BillingConfig {
  const environment = env.BILLING_ENVIRONMENT ?? env.ENVIRONMENT ?? env.NODE_ENV ?? "development";
  if (!/^[a-z][a-z0-9_-]{0,31}$/.test(environment))
    throw new Error("Invalid environment");
  const databaseUrl = env.BILLING_DATABASE_URL ?? env.DATABASE_URL;
  if (!databaseUrl) throw new Error("BILLING_DATABASE_URL is required");

  const mode = (env.PAYSTACK_MODE?.trim().toLowerCase() || "test") as "test" | "live";
  if (!["test", "live"].includes(mode))
    throw new Error("PAYSTACK_MODE must be test or live");
  const paystackKey =
    mode === "live" ? env.PAYSTACK_LIVE_SECRET_KEY?.trim() : env.PAYSTACK_TEST_SECRET_KEY?.trim();
  if (mode === "live" && !paystackKey)
    throw new Error("PAYSTACK_LIVE_SECRET_KEY is required in live mode");
  const sandbox =
    environment === "sandbox" || env.BILLING_SANDBOX?.trim().toLowerCase() === "true";
  if (sandbox) {
    if (mode !== "test")
      throw new Error("PAYSTACK_MODE=live is not allowed in sandbox");
    if (env.PAYSTACK_LIVE_SECRET_KEY?.trim())
      throw new Error("PAYSTACK_LIVE_SECRET_KEY must not be set in sandbox");
    if (paystackKey && !/^sk_test_/i.test(paystackKey))
      throw new Error("Sandbox requires a Paystack test secret key (sk_test_...)");
  }
  if (mode === "test" && paystackKey && /^(sk|pk)_live_/i.test(paystackKey))
    throw new Error("PAYSTACK_TEST_SECRET_KEY must not contain a live key");

  const port = integer(env.BILLING_PORT ?? env.PORT, 4500, 1, 65_535, "BILLING_PORT");
  const publicUrl = origin(env.BILLING_PUBLIC_URL ?? `http://localhost:${port}`);
  const returnOrigins = (env.BILLING_RETURN_ORIGINS ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .map(origin);
  if (!returnOrigins.length)
    throw new Error("BILLING_RETURN_ORIGINS must contain at least one origin");
  const appUrl = origin(env.BILLING_APP_URL?.trim() || returnOrigins[0]!);
  const issuerName = env.BILLING_ISSUER_NAME?.trim() || "KasiTek";
  if (issuerName.length > 200) throw new Error("BILLING_ISSUER_NAME is too long");
  const issuerAddressLines = (env.BILLING_ISSUER_ADDRESS ?? "")
    .split(/\r?\n|\|/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (issuerAddressLines.length > 10 || issuerAddressLines.some((line) => line.length > 200))
    throw new Error("BILLING_ISSUER_ADDRESS is invalid");
  const mailApiKey =
    env.AUTH_RESEND_KEY?.trim() || env.BILLING_MAIL_API_KEY?.trim() || "";
  const mailEndpoint = (
    env.BILLING_MAIL_URL?.trim() ||
    env.RESEND_API_URL?.trim() ||
    "https://api.resend.com/emails"
  );
  let mail: BillingMailConfig | null = null;
  if (mailApiKey) {
    let parsedMailUrl: URL;
    try {
      parsedMailUrl = new URL(mailEndpoint);
    } catch {
      throw new Error("Billing mail endpoint must be an absolute HTTP(S) URL");
    }
    if (!["http:", "https:"].includes(parsedMailUrl.protocol))
      throw new Error("Billing mail endpoint must be an absolute HTTP(S) URL");
    if (
      sandbox &&
      !["localhost", "127.0.0.1", "[::1]", "::1"].includes(parsedMailUrl.hostname)
    )
      throw new Error(
        "Sandbox mail delivery must use the local mail capture endpoint",
      );
    mail = {
      endpoint: parsedMailUrl.toString(),
      apiKey: mailApiKey,
      from: env.RESEND_FROM_EMAIL?.trim() || "KasiTek <noreply@kasitek.co.za>",
      appUrl,
      maxAttempts: integer(
        env.BILLING_NOTIFICATION_MAX_ATTEMPTS,
        8,
        1,
        50,
        "BILLING_NOTIFICATION_MAX_ATTEMPTS",
      ),
      leaseSeconds: integer(
        env.BILLING_NOTIFICATION_LEASE_SECONDS,
        60,
        10,
        3600,
        "BILLING_NOTIFICATION_LEASE_SECONDS",
      ),
    };
  }

  return {
    environment,
    sandbox,
    databaseUrl,
    host: env.BILLING_HOST ?? "127.0.0.1",
    port,
    publicUrl,
    internalSecret: secret(env, "BILLING_INTERNAL_SECRET"),
    snapshotSecret: secret(env, "BILLING_SNAPSHOT_SECRET"),
    adminSecret: env.KASITEK_ADMIN_SERVICE_SECRET?.trim() || null,
    adminAudience: env.BILLING_ADMIN_AUDIENCE ?? "billing",
    issuer: {
      name: issuerName,
      addressLines: issuerAddressLines,
      taxId: env.BILLING_ISSUER_TAX_ID?.trim() || null,
      email: env.BILLING_ISSUER_EMAIL?.trim() || null,
      website: env.BILLING_ISSUER_WEBSITE?.trim() || null,
    },
    mail,
    lowBalanceThresholdMicroUsd: integer(
      env.BILLING_LOW_BALANCE_MICRO_USD,
      1_000_000,
      0,
      9_000_000_000_000,
      "BILLING_LOW_BALANCE_MICRO_USD",
    ),
    paystack: paystackKey
      ? {
          mode,
          secret: paystackKey,
          baseUrl: (env.PAYSTACK_API_BASE_URL ?? "https://api.paystack.co").replace(/\/+$/, ""),
        }
      : null,
    defaultCurrency: (env.BILLING_DEFAULT_CURRENCY ?? "ZAR").trim().toUpperCase(),
    taxRateBps: integer(env.BILLING_TAX_RATE_BPS, 0, 0, 10_000, "BILLING_TAX_RATE_BPS"),
    invoicePrefix: (env.BILLING_INVOICE_PREFIX ?? "KS").trim().toUpperCase(),
    reconciliationIntervalSeconds: integer(
      env.BILLING_RECONCILIATION_INTERVAL_SECONDS,
      300,
      30,
      86_400,
      "BILLING_RECONCILIATION_INTERVAL_SECONDS",
    ),
    reconciliationBatchSize: integer(
      env.BILLING_RECONCILIATION_BATCH_SIZE,
      100,
      1,
      500,
      "BILLING_RECONCILIATION_BATCH_SIZE",
    ),
    returnOrigins,
    freePlanKey: optionalPlanKey(
      env.BILLING_FREE_PLAN_KEY,
      "kasitek-free",
      "BILLING_FREE_PLAN_KEY",
    ),
    trialPlanKey: optionalPlanKey(
      env.BILLING_TRIAL_PLAN_KEY,
      null,
      "BILLING_TRIAL_PLAN_KEY",
    ),
    trialDays: integer(env.BILLING_TRIAL_DAYS, 14, 1, 365, "BILLING_TRIAL_DAYS"),
    snapshotTtlSeconds: integer(
      env.BILLING_SNAPSHOT_TTL_SECONDS,
      300,
      30,
      3600,
      "BILLING_SNAPSHOT_TTL_SECONDS",
    ),
    promoDailyLimitMicroUsd: integer(
      env.BILLING_PROMO_DAILY_MICRO_USD,
      100_000_000,
      0,
      9_000_000_000_000,
      "BILLING_PROMO_DAILY_MICRO_USD",
    ),
  };
}

export function assertReturnUrl(url: string, origins: string[]): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    bad("Checkout return URL is invalid");
  }
  if (!["http:", "https:"].includes(parsed.protocol))
    bad("Checkout return URL must be HTTP(S)");
  if (!origins.includes(parsed.origin))
    bad("Checkout return URL origin is not allowed");
  return parsed.toString();
}
