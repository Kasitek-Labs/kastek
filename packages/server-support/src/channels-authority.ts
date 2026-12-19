import {
  createHash,
  createHmac,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import type { ChannelProductScope, ChannelWebhookDelivery } from "@kasitek-labs/contracts/content";

export const CHANNELS_AUTHORITY_HEADER = "x-kasitek-channels-authority";
export const CHANNELS_WEBHOOK_SIGNATURE_HEADER = "x-kasitek-channels-signature";
export const CHANNELS_AUTHORITY_AUDIENCE = "kasitek-channels";

export type ChannelProduct = ChannelProductScope["product"];

export interface ChannelsAuthority {
  issuer: "kasitek-product";
  product: ChannelProduct;
  audience: typeof CHANNELS_AUTHORITY_AUDIENCE;
  method: string;
  path: string;
  digest: string;
  issuedAt: number;
  expiresAt: number;
  nonce: string;
}

export interface ChannelsAuthorityInput {
  secret: string;
  product: ChannelProduct;
  method: string;
  path: string;
  body?: string;
  now?: number;
}

export interface ChannelsAuthorityVerification
  extends Omit<ChannelsAuthorityInput, "product"> {
  product?: ChannelProduct;
  nonceStore?: {
    remember(nonce: string, expiresAt: number): Promise<boolean>;
  };
}

function secretKey(secret: string): string {
  if (Buffer.byteLength(secret) < 32) {
    throw new Error("Channels secrets require at least 32 bytes");
  }
  return secret;
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`)
    .join(",")}}`;
}

export function channelsBodyDigest(body = ""): string {
  return createHash("sha256").update(body).digest("hex");
}

function signature(secret: string, payload: string): string {
  return createHmac("sha256", secretKey(secret))
    .update(payload)
    .digest("base64url");
}

export function createChannelsAuthority(input: ChannelsAuthorityInput): string {
  const now = input.now ?? Date.now();
  const claims: ChannelsAuthority = {
    issuer: "kasitek-product",
    product: input.product,
    audience: CHANNELS_AUTHORITY_AUDIENCE,
    method: input.method.toUpperCase(),
    path: input.path.split("?")[0]!,
    digest: channelsBodyDigest(input.body),
    issuedAt: now,
    expiresAt: now + 60_000,
    nonce: randomUUID(),
  };
  const payload = Buffer.from(stableJson(claims)).toString("base64url");
  return `${payload}.${signature(input.secret, payload)}`;
}

export async function verifyChannelsAuthority(
  token: string,
  input: ChannelsAuthorityVerification,
): Promise<ChannelsAuthority> {
  if (token.length > 8192) throw new Error("Invalid channels authority");
  const [payload, supplied, extra] = token.split(".");
  if (!payload || !supplied || extra) {
    throw new Error("Invalid channels authority");
  }
  const expected = signature(input.secret, payload);
  const actual = Buffer.from(supplied, "base64url");
  const wanted = Buffer.from(expected, "base64url");
  if (actual.length !== wanted.length || !timingSafeEqual(actual, wanted)) {
    throw new Error("Invalid channels authority");
  }
  const claims = JSON.parse(
    Buffer.from(payload, "base64url").toString("utf8"),
  ) as ChannelsAuthority;
  const now = input.now ?? Date.now();
  if (
    claims.issuer !== "kasitek-product" ||
    claims.audience !== CHANNELS_AUTHORITY_AUDIENCE ||
    !["agency", "growth"].includes(claims.product) ||
    (input.product != null && claims.product !== input.product) ||
    claims.method !== input.method.toUpperCase() ||
    claims.path !== input.path.split("?")[0] ||
    claims.digest !== channelsBodyDigest(input.body) ||
    !Number.isFinite(claims.issuedAt) ||
    !Number.isFinite(claims.expiresAt) ||
    claims.issuedAt > now + 5_000 ||
    claims.expiresAt <= now ||
    claims.expiresAt - claims.issuedAt > 60_000 ||
    typeof claims.nonce !== "string" ||
    claims.nonce.length < 8
  ) {
    throw new Error("Invalid channels authority");
  }
  if (input.nonceStore) {
    if (!(await input.nonceStore.remember(claims.nonce, claims.expiresAt))) {
      throw new Error("Channels authority replay");
    }
  }
  return claims;
}

export function createChannelWebhookSignature(
  rawBody: string,
  secret: string,
  timestamp = Math.floor(Date.now() / 1000),
): string {
  const mac = createHmac("sha256", secretKey(secret))
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");
  return `t=${timestamp},v1=${mac}`;
}

export function verifyChannelWebhookSignature(
  rawBody: string,
  header: string,
  secret: string,
  nowMs = Date.now(),
  maxAgeSeconds = 300,
): boolean {
  const parts = Object.fromEntries(
    header
      .split(",")
      .map((entry) => entry.trim().split("="))
      .filter(([key, val]) => Boolean(key && val)),
  ) as { t?: string; v1?: string };
  if (!parts.t || !parts.v1 || !/^\d+$/.test(parts.t)) return false;
  const timestamp = Number(parts.t);
  if (!Number.isSafeInteger(timestamp)) return false;
  if (Math.abs(Math.floor(nowMs / 1000) - timestamp) > maxAgeSeconds) return false;
  const expected = createHmac("sha256", secretKey(secret))
    .update(`${timestamp}.${rawBody}`)
    .digest();
  const actual = Buffer.from(parts.v1, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function serializeSignedWebhookDelivery(
  delivery: ChannelWebhookDelivery,
  secret: string,
  timestamp?: number,
): { body: string; signature: string } {
  const body = JSON.stringify(delivery);
  return {
    body,
    signature: createChannelWebhookSignature(body, secret, timestamp),
  };
}
