import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import type {
  ChannelAppProvider,
  ChannelProductScope,
  ChannelProviderAppSummary,
  ProviderAppUpsertRequest,
} from "@kasitek-labs/contracts/content";
import {
  decryptWithAes256Gcm,
  encryptWithAes256Gcm,
} from "@kasitek-labs/server-support/crypto";
import type { ChannelsConfig } from "./config.js";
import { bad, iso, jsonObject, missing } from "./util.js";

export interface ProviderAppRow {
  id: string;
  scope_product: "agency" | "growth";
  scope_tenant_id: string;
  provider: ChannelAppProvider;
  client_id: string;
  client_secret_enc: string;
  callback_url: string | null;
  enabled: boolean;
  metadata: Record<string, unknown>;
  created_at: Date;
  updated_at: Date;
}

export interface ResolvedProviderApp {
  mode: "byoa" | "kasitek_default";
  provider: ChannelAppProvider;
  clientId: string;
  clientSecret: string | null;
  callbackUrl: string;
  metadata: Record<string, unknown>;
}

function summarizeProviderApp(row: ProviderAppRow): ChannelProviderAppSummary {
  return {
    id: row.id,
    provider: row.provider,
    scopeProduct: row.scope_product,
    scopeTenantId: row.scope_tenant_id,
    clientId: row.client_id,
    callbackUrl: row.callback_url,
    enabled: row.enabled,
    hasClientSecret: Boolean(row.client_secret_enc),
    updatedAt: iso(row.updated_at) ?? new Date().toISOString(),
  };
}

export async function listProviderApps(
  pool: Pool,
  scope: ChannelProductScope,
): Promise<ChannelProviderAppSummary[]> {
  const result = await pool.query<ProviderAppRow>(
    `SELECT id, scope_product, scope_tenant_id, provider, client_id, client_secret_enc,
            callback_url, enabled, metadata, created_at, updated_at
       FROM channels.provider_apps
      WHERE scope_product = $1 AND scope_tenant_id = $2
      ORDER BY provider ASC`,
    [scope.product, scope.tenantId],
  );
  return result.rows.map(summarizeProviderApp);
}

export async function upsertProviderApp(
  pool: Pool,
  config: ChannelsConfig,
  input: ProviderAppUpsertRequest,
): Promise<ChannelProviderAppSummary> {
  const encryptedSecret = encryptWithAes256Gcm(config.encryptionKey, input.clientSecret);
  const id = `capp_${randomUUID().replaceAll("-", "")}`;
  const result = await pool.query<ProviderAppRow>(
    `INSERT INTO channels.provider_apps (
       id, scope_product, scope_tenant_id, provider, client_id,
       client_secret_enc, callback_url, enabled, metadata, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, now(), now())
     ON CONFLICT (scope_product, scope_tenant_id, provider)
     DO UPDATE SET
       client_id = EXCLUDED.client_id,
       client_secret_enc = EXCLUDED.client_secret_enc,
       callback_url = EXCLUDED.callback_url,
       enabled = EXCLUDED.enabled,
       metadata = EXCLUDED.metadata,
       updated_at = now()
     RETURNING id, scope_product, scope_tenant_id, provider, client_id, client_secret_enc,
               callback_url, enabled, metadata, created_at, updated_at`,
    [
      id,
      input.scope.product,
      input.scope.tenantId,
      input.provider,
      input.clientId.trim(),
      encryptedSecret,
      input.callbackUrl ?? null,
      input.enabled ?? true,
      JSON.stringify(input.metadata ?? {}),
    ],
  );
  return summarizeProviderApp(result.rows[0]!);
}

export async function deleteProviderApp(
  pool: Pool,
  scope: ChannelProductScope,
  provider: ChannelAppProvider,
): Promise<boolean> {
  const result = await pool.query(
    `DELETE FROM channels.provider_apps
      WHERE scope_product = $1 AND scope_tenant_id = $2 AND provider = $3`,
    [scope.product, scope.tenantId, provider],
  );
  return (result.rowCount ?? 0) > 0;
}

export async function resolveProviderApp(
  pool: Pool,
  config: ChannelsConfig,
  scope: ChannelProductScope,
  provider: ChannelAppProvider,
  appTenantId?: string | null,
): Promise<ResolvedProviderApp> {
  const candidates =
    appTenantId && appTenantId !== scope.tenantId
      ? [scope.tenantId, appTenantId]
      : [scope.tenantId];

  for (const tenantId of candidates) {
    const result = await pool.query<ProviderAppRow>(
      `SELECT id, scope_product, scope_tenant_id, provider, client_id, client_secret_enc,
              callback_url, enabled, metadata, created_at, updated_at
         FROM channels.provider_apps
        WHERE scope_product = $1 AND scope_tenant_id = $2 AND provider = $3
        LIMIT 1`,
      [scope.product, tenantId, provider],
    );
    const byoa = result.rows[0];
    if (byoa) {
      if (!byoa.enabled) {
        bad(`${provider} app integration is disabled for this workspace`, "provider_app_disabled");
      }
      const clientSecret = decryptWithAes256Gcm(config.encryptionKey, byoa.client_secret_enc);
      return {
        mode: "byoa",
        provider,
        clientId: byoa.client_id,
        clientSecret,
        callbackUrl: byoa.callback_url ?? `${config.publicUrl}/webhooks/${provider}/oauth`,
        metadata: jsonObject(byoa.metadata),
      };
    }
  }

  const platformDefault = config.defaultApps[provider];
  if (platformDefault) {
    return {
      mode: "kasitek_default",
      provider,
      clientId: platformDefault.clientId,
      clientSecret: platformDefault.clientSecret,
      callbackUrl: platformDefault.callbackUrl ?? `${config.publicUrl}/webhooks/${provider}/oauth`,
      metadata: jsonObject(platformDefault.metadata),
    };
  }

  bad(
    `No configured OAuth app found for ${provider}. Configure BYOA credentials or platform defaults.`,
    "provider_not_configured",
  );
}

export async function findProviderWebhookSecrets(
  pool: Pool,
  config: ChannelsConfig,
  provider: ChannelAppProvider,
): Promise<string[]> {
  const secrets = new Set<string>();
  const defaultApp = config.defaultApps[provider];
  if (defaultApp?.clientSecret) secrets.add(defaultApp.clientSecret);
  const rows = await pool.query<{ client_secret_enc: string }>(
    `SELECT client_secret_enc
       FROM channels.provider_apps
      WHERE provider = $1 AND enabled = true`,
    [provider],
  );
  for (const row of rows.rows) {
    try {
      secrets.add(decryptWithAes256Gcm(config.encryptionKey, row.client_secret_enc));
    } catch {
      // Ignore unreadable rows
    }
  }
  return [...secrets];
}

export async function requireProviderAppRow(
  pool: Pool,
  scope: ChannelProductScope,
  provider: ChannelAppProvider,
): Promise<ChannelProviderAppSummary> {
  const row = (
    await pool.query<ProviderAppRow>(
      `SELECT id, scope_product, scope_tenant_id, provider, client_id, client_secret_enc,
              callback_url, enabled, metadata, created_at, updated_at
         FROM channels.provider_apps
        WHERE scope_product = $1 AND scope_tenant_id = $2 AND provider = $3`,
      [scope.product, scope.tenantId, provider],
    )
  ).rows[0];
  if (!row) missing("Provider app not found");
  return summarizeProviderApp(row);
}
