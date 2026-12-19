import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { Pool } from "pg";
import type { ChannelAppProvider, ChannelWebhookDelivery } from "@kasitek-labs/contracts/content";
import { verifyThreadsSignedRequest } from "@kasitek-labs/channel-providers";
import {
  CHANNELS_WEBHOOK_SIGNATURE_HEADER,
  serializeSignedWebhookDelivery,
} from "@kasitek-labs/server-support/channels-authority";
import type { ChannelsConfig } from "./config.js";
import { findProviderWebhookSecrets } from "./provider-apps.js";
import { iso, jsonObject, safeErrorMessage } from "./util.js";

export interface WebhookEventRow {
  id: string;
  provider: ChannelAppProvider;
  event_type: string;
  scope_product: "agency" | "growth" | null;
  scope_tenant_id: string | null;
  connection_id: string | null;
  callback_url: string | null;
  payload: Record<string, unknown>;
  status: "received" | "dispatched" | "failed";
  attempts: number;
  last_error: string | null;
  received_at: Date;
  dispatched_at: Date | null;
}

export function verifyMetaHubSignature(
  rawBody: string,
  signatureHeader: string | undefined,
  appSecret: string,
): boolean {
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) return false;
  const suppliedHex = signatureHeader.slice("sha256=".length).trim();
  if (!/^[a-fA-F0-9]{64}$/.test(suppliedHex)) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody).digest();
  const actual = Buffer.from(suppliedHex, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export async function verifyIncomingProviderWebhook(
  pool: Pool,
  config: ChannelsConfig,
  provider: ChannelAppProvider,
  rawBody: string,
  headers: Record<string, string | string[] | undefined>,
): Promise<boolean> {
  const secrets = await findProviderWebhookSecrets(pool, config, provider);
  if (!secrets.length) return false;

  if (provider === "meta" || provider === "instagram") {
    const header = headers["x-hub-signature-256"];
    const sig = typeof header === "string" ? header : undefined;
    return secrets.some((secret) => verifyMetaHubSignature(rawBody, sig, secret));
  }

  if (provider === "threads") {
    try {
      const parsed = jsonObject(JSON.parse(rawBody));
      if (typeof parsed.signed_request === "string") {
        return secrets.some((secret) => {
          try {
            verifyThreadsSignedRequest(parsed.signed_request as string, secret);
            return true;
          } catch {
            return false;
          }
        });
      }
    } catch {
      return false;
    }
    const header = headers["x-hub-signature-256"];
    const sig = typeof header === "string" ? header : undefined;
    return secrets.some((secret) => verifyMetaHubSignature(rawBody, sig, secret));
  }

  const header = headers["x-hub-signature-256"] ?? headers["tiktok-signature"];
  const sig = typeof header === "string" ? header : undefined;
  return Boolean(sig && secrets.some((secret) => verifyMetaHubSignature(rawBody, sig, secret)));
}

export async function recordWebhookEvent(
  pool: Pool,
  input: {
    provider: ChannelAppProvider;
    eventType: string;
    scopeProduct?: "agency" | "growth" | null;
    scopeTenantId?: string | null;
    connectionId?: string | null;
    callbackUrl?: string | null;
    payload: Record<string, unknown>;
  },
): Promise<WebhookEventRow> {
  const id = `wevt_${randomUUID().replaceAll("-", "")}`;
  const row = (
    await pool.query<WebhookEventRow>(
      `INSERT INTO channels.webhook_events (
         id, provider, event_type, scope_product, scope_tenant_id,
         connection_id, callback_url, payload, status, attempts
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, 'received', 0)
       RETURNING *`,
      [
        id,
        input.provider,
        input.eventType,
        input.scopeProduct ?? null,
        input.scopeTenantId ?? null,
        input.connectionId ?? null,
        input.callbackUrl ?? null,
        JSON.stringify(input.payload),
      ],
    )
  ).rows[0]!;
  return row;
}

export async function dispatchWebhookEvent(
  pool: Pool,
  config: ChannelsConfig,
  event: WebhookEventRow,
  http: typeof fetch = fetch,
): Promise<boolean> {
  if (!event.callback_url) {
    await pool.query(
      `UPDATE channels.webhook_events
          SET status = 'dispatched', dispatched_at = now()
        WHERE id = $1`,
      [event.id],
    );
    return true;
  }

  const delivery: ChannelWebhookDelivery = {
    eventId: event.id,
    provider: event.provider,
    eventType: event.event_type,
    receivedAt: iso(event.received_at) ?? new Date().toISOString(),
    payload: jsonObject(event.payload),
  };
  const signed = serializeSignedWebhookDelivery(delivery, config.webhookSecret);

  try {
    const response = await http(event.callback_url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [CHANNELS_WEBHOOK_SIGNATURE_HEADER]: signed.signature,
      },
      body: signed.body,
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      throw new Error(`Callback rejected (${response.status})`);
    }
    await pool.query(
      `UPDATE channels.webhook_events
          SET status = 'dispatched',
              attempts = attempts + 1,
              last_error = NULL,
              dispatched_at = now()
        WHERE id = $1`,
      [event.id],
    );
    return true;
  } catch (error) {
    await pool.query(
      `UPDATE channels.webhook_events
          SET status = 'failed',
              attempts = attempts + 1,
              last_error = $2
        WHERE id = $1`,
      [event.id, safeErrorMessage(error, "Webhook callback failed")],
    );
    return false;
  }
}

export async function processPendingWebhookEvents(
  pool: Pool,
  config: ChannelsConfig,
  limit: number,
  http: typeof fetch = fetch,
): Promise<number> {
  const rows = await pool.query<WebhookEventRow>(
    `SELECT * FROM channels.webhook_events
      WHERE status IN ('received', 'failed') AND attempts < 5
      ORDER BY received_at ASC
      LIMIT $1`,
    [Math.max(1, Math.min(200, limit))],
  );
  let delivered = 0;
  for (const row of rows.rows) {
    if (await dispatchWebhookEvent(pool, config, row, http)) delivered++;
  }
  return delivered;
}
