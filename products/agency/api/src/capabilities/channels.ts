import { createHmac, timingSafeEqual } from "node:crypto";
import {
  ChannelsClient,
  ChannelsRequestError,
} from "@kasitek-labs/server-support/channels-client";
import type { TenantContext } from "../context.js";
import { TenantError } from "../error.js";

export function agencyChannelsClient(
  context: TenantContext,
): ChannelsClient | null {
  const url = context.config.channels_service_url;
  const secret = context.config.channels_service_secret;
  if (!url || !secret) return null;
  return new ChannelsClient({ url, secret, product: "agency" });
}

export function requireAgencyChannelsClient(
  context: TenantContext,
): ChannelsClient {
  const client = agencyChannelsClient(context);
  if (!client) {
    throw new TenantError(503, "Channels service is not configured");
  }
  return client;
}

export function rethrowChannelsError(error: unknown): never {
  if (error instanceof TenantError) throw error;
  if (error instanceof ChannelsRequestError) {
    throw new TenantError(error.status, error.message);
  }
  throw new TenantError(
    503,
    error instanceof Error ? error.message : "Channels service is unavailable",
  );
}

export async function workspaceAgencyPartnerId(
  context: TenantContext,
  workspaceId: string,
): Promise<string | null> {
  const row = (
    await context.pool.query<{ agency_id: string }>(
      `SELECT agency_id FROM agency_businesses WHERE workspace_id = $1 LIMIT 1`,
      [workspaceId],
    )
  ).rows[0];
  return row?.agency_id ? `agency:${row.agency_id}` : null;
}

export function agencyPublicBaseUrl(
  context: TenantContext,
  requestOrigin?: string,
): string {
  const configured = context.config.app_base_url?.trim().replace(/\/+$/, "");
  if (configured) return configured;
  if (requestOrigin) return requestOrigin.replace(/\/+$/, "");
  return `http://127.0.0.1:${context.config.port}`;
}

function mediaSigningKey(context: TenantContext): string {
  return (
    context.config.channels_service_secret ||
    context.config.proxy_secret ||
    context.config.database_url
  );
}

export function signAgencyAssetUrl(
  context: TenantContext,
  assetId: string,
  baseUrl: string,
  ttlSeconds = 3600,
): string {
  const expires = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = createHmac("sha256", mediaSigningKey(context))
    .update(`${assetId}:${expires}`)
    .digest("hex");
  return `${baseUrl.replace(/\/+$/, "")}/api/workspace/assets/${encodeURIComponent(assetId)}/public?expires=${expires}&signature=${sig}`;
}

export function verifyAgencyAssetSignature(
  context: TenantContext,
  assetId: string,
  expires: number,
  signature: string,
): boolean {
  if (!Number.isSafeInteger(expires) || expires < Math.floor(Date.now() / 1000)) {
    return false;
  }
  if (!/^[a-fA-F0-9]{64}$/.test(signature)) return false;
  const expected = createHmac("sha256", mediaSigningKey(context))
    .update(`${assetId}:${expires}`)
    .digest();
  const actual = Buffer.from(signature, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
