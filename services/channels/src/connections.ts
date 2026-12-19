import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import {
  getChannelAppProvider,
  type ChannelAppProvider,
  type ChannelConnectionStatus,
  type ChannelConnectionSummary,
  type ChannelPlatform,
  type ChannelProductScope,
} from "@kasitek-labs/contracts/content";
import {
  fetchLinkedinPages,
  fetchMetaPages,
  providerJson,
  refreshBlueskySession,
  refreshThreadsToken,
  refreshTiktokToken,
  refreshXToken,
  TIKTOK_CREATOR,
  type BlueskyTransport,
  type HttpFetch,
} from "@kasitek-labs/channel-providers";
import {
  decryptWithAes256Gcm,
  encryptWithAes256Gcm,
} from "@kasitek-labs/server-support/crypto";
import type { ChannelsConfig } from "./config.js";
import { resolveProviderApp } from "./provider-apps.js";
import { bad, iso, jsonObject, missing } from "./util.js";

export interface ConnectionRow {
  id: string;
  scope_product: "agency" | "growth";
  scope_tenant_id: string;
  platform: ChannelPlatform;
  app_provider: ChannelAppProvider;
  mode: "byoa" | "kasitek_default";
  status: ChannelConnectionStatus;
  display_name: string;
  handle: string | null;
  external_account_id: string | null;
  avatar_url: string | null;
  access_token_enc: string | null;
  refresh_token_enc: string | null;
  token_expires_at: Date | null;
  scopes: string[];
  granted_capabilities: string[];
  metadata: Record<string, unknown>;
  last_synced_at: Date | null;
  last_error: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface DecryptedConnection {
  row: ConnectionRow;
  accessToken: string | null;
  refreshToken: string | null;
  dpopPrivateKey: string | null;
}

export function toConnectionSummary(row: ConnectionRow): ChannelConnectionSummary {
  const meta = jsonObject(row.metadata);
  const {
    dpopPrivateKeyEnc: _omitKey,
    ...safeMeta
  } = meta;
  return {
    id: row.id,
    platform: row.platform,
    status: row.status,
    displayName: row.display_name,
    handle: row.handle,
    externalAccountId: row.external_account_id,
    avatarUrl: row.avatar_url,
    mode: row.mode,
    metadata: safeMeta,
    lastSyncedAt: iso(row.last_synced_at),
  };
}

export function encryptSecret(config: ChannelsConfig, value: string | null | undefined): string | null {
  if (!value) return null;
  return encryptWithAes256Gcm(config.encryptionKey, value);
}

export function decryptSecret(config: ChannelsConfig, value: string | null | undefined): string | null {
  if (!value) return null;
  return decryptWithAes256Gcm(config.encryptionKey, value);
}

export async function listConnections(
  pool: Pool,
  scope: ChannelProductScope,
  platform?: ChannelPlatform,
): Promise<ChannelConnectionSummary[]> {
  const result = await pool.query<ConnectionRow>(
    `SELECT * FROM channels.connections
      WHERE scope_product = $1 AND scope_tenant_id = $2
        AND ($3::text IS NULL OR platform = $3)
      ORDER BY created_at DESC`,
    [scope.product, scope.tenantId, platform ?? null],
  );
  return result.rows.map(toConnectionSummary);
}

export async function getConnectionRow(
  pool: Pool,
  scope: ChannelProductScope,
  connectionId: string,
): Promise<ConnectionRow> {
  const row = (
    await pool.query<ConnectionRow>(
      `SELECT * FROM channels.connections
        WHERE id = $1 AND scope_product = $2 AND scope_tenant_id = $3
        LIMIT 1`,
      [connectionId, scope.product, scope.tenantId],
    )
  ).rows[0];
  if (!row) missing("Channel connection not found");
  return row;
}

export async function getConnection(
  pool: Pool,
  scope: ChannelProductScope,
  connectionId: string,
): Promise<ChannelConnectionSummary> {
  return toConnectionSummary(await getConnectionRow(pool, scope, connectionId));
}

export async function upsertConnection(
  pool: Pool,
  config: ChannelsConfig,
  input: {
    id?: string;
    scope: ChannelProductScope;
    platform: ChannelPlatform;
    appProvider?: ChannelAppProvider;
    mode?: "byoa" | "kasitek_default";
    status?: ChannelConnectionStatus;
    displayName: string;
    handle?: string | null;
    externalAccountId?: string | null;
    avatarUrl?: string | null;
    accessToken?: string | null;
    refreshToken?: string | null;
    tokenExpiresAt?: string | Date | null;
    scopes?: string[];
    grantedCapabilities?: string[];
    metadata?: Record<string, unknown> | null;
  },
): Promise<ChannelConnectionSummary> {
  const appProvider = input.appProvider ?? getChannelAppProvider(input.platform);
  const expiresAt =
    input.tokenExpiresAt instanceof Date
      ? input.tokenExpiresAt
      : typeof input.tokenExpiresAt === "string"
        ? new Date(input.tokenExpiresAt)
        : null;
  const accessTokenEnc = encryptSecret(config, input.accessToken ?? undefined);
  const refreshTokenEnc = encryptSecret(config, input.refreshToken ?? undefined);

  if (input.id) {
    const existing = (
      await pool.query<ConnectionRow>(
        `SELECT * FROM channels.connections
          WHERE id = $1 AND scope_product = $2 AND scope_tenant_id = $3`,
        [input.id, input.scope.product, input.scope.tenantId],
      )
    ).rows[0];
    if (existing) {
      const updated = await pool.query<ConnectionRow>(
        `UPDATE channels.connections
            SET platform = $2,
                app_provider = $3,
                mode = $4,
                status = $5,
                display_name = $6,
                handle = $7,
                external_account_id = $8,
                avatar_url = $9,
                access_token_enc = COALESCE($10, access_token_enc),
                refresh_token_enc = COALESCE($11, refresh_token_enc),
                token_expires_at = COALESCE($12, token_expires_at),
                scopes = COALESCE($13, scopes),
                granted_capabilities = COALESCE($14, granted_capabilities),
                metadata = COALESCE(metadata, '{}'::jsonb) || $15::jsonb,
                last_synced_at = now(),
                last_error = NULL,
                updated_at = now()
          WHERE id = $1
          RETURNING *`,
        [
          existing.id,
          input.platform,
          appProvider,
          input.mode ?? existing.mode,
          input.status ?? "connected",
          input.displayName,
          input.handle ?? null,
          input.externalAccountId ?? existing.external_account_id,
          input.avatarUrl ?? null,
          accessTokenEnc,
          refreshTokenEnc,
          expiresAt,
          input.scopes ?? null,
          input.grantedCapabilities ?? null,
          JSON.stringify(input.metadata ?? {}),
        ],
      );
      return toConnectionSummary(updated.rows[0]!);
    }
  }

  const id = input.id ?? `ch_${randomUUID().replaceAll("-", "")}`;
  if (input.externalAccountId) {
    const updated = await pool.query<ConnectionRow>(
      `INSERT INTO channels.connections (
         id, scope_product, scope_tenant_id, platform, app_provider, mode, status,
         display_name, handle, external_account_id, avatar_url, access_token_enc,
         refresh_token_enc, token_expires_at, scopes, granted_capabilities, metadata,
         last_synced_at, created_at, updated_at
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16,
         $17::jsonb, now(), now(), now()
       )
       ON CONFLICT (scope_product, scope_tenant_id, platform, external_account_id)
       WHERE external_account_id IS NOT NULL
       DO UPDATE SET
         app_provider = EXCLUDED.app_provider,
         mode = EXCLUDED.mode,
         status = EXCLUDED.status,
         display_name = EXCLUDED.display_name,
         handle = EXCLUDED.handle,
         avatar_url = EXCLUDED.avatar_url,
         access_token_enc = COALESCE(EXCLUDED.access_token_enc, channels.connections.access_token_enc),
         refresh_token_enc = COALESCE(EXCLUDED.refresh_token_enc, channels.connections.refresh_token_enc),
         token_expires_at = COALESCE(EXCLUDED.token_expires_at, channels.connections.token_expires_at),
         scopes = EXCLUDED.scopes,
         granted_capabilities = EXCLUDED.granted_capabilities,
         metadata = COALESCE(channels.connections.metadata, '{}'::jsonb) || EXCLUDED.metadata,
         last_synced_at = now(),
         last_error = NULL,
         updated_at = now()
       RETURNING *`,
      [
        id,
        input.scope.product,
        input.scope.tenantId,
        input.platform,
        appProvider,
        input.mode ?? "byoa",
        input.status ?? "connected",
        input.displayName,
        input.handle ?? null,
        input.externalAccountId,
        input.avatarUrl ?? null,
        accessTokenEnc,
        refreshTokenEnc,
        expiresAt,
        input.scopes ?? [],
        input.grantedCapabilities ?? [],
        JSON.stringify(input.metadata ?? {}),
      ],
    );
    return toConnectionSummary(updated.rows[0]!);
  }

  const inserted = await pool.query<ConnectionRow>(
    `INSERT INTO channels.connections (
       id, scope_product, scope_tenant_id, platform, app_provider, mode, status,
       display_name, handle, external_account_id, avatar_url, access_token_enc,
       refresh_token_enc, token_expires_at, scopes, granted_capabilities, metadata,
       last_synced_at, created_at, updated_at
     ) VALUES (
       $1, $2, $3, $4, $5, $6, $7, $8, $9, NULL, $10, $11, $12, $13, $14, $15,
       $16::jsonb, now(), now(), now()
     ) RETURNING *`,
    [
      id,
      input.scope.product,
      input.scope.tenantId,
      input.platform,
      appProvider,
      input.mode ?? "byoa",
      input.status ?? "connected",
      input.displayName,
      input.handle ?? null,
      input.avatarUrl ?? null,
      accessTokenEnc,
      refreshTokenEnc,
      expiresAt,
      input.scopes ?? [],
      input.grantedCapabilities ?? [],
      JSON.stringify(input.metadata ?? {}),
    ],
  );
  return toConnectionSummary(inserted.rows[0]!);
}

export async function disconnectConnection(
  pool: Pool,
  scope: ChannelProductScope,
  connectionId: string,
): Promise<ChannelConnectionSummary> {
  const row = (
    await pool.query<ConnectionRow>(
      `UPDATE channels.connections
          SET status = 'disconnected',
              access_token_enc = NULL,
              refresh_token_enc = NULL,
              token_expires_at = NULL,
              updated_at = now()
        WHERE id = $1 AND scope_product = $2 AND scope_tenant_id = $3
        RETURNING *`,
      [connectionId, scope.product, scope.tenantId],
    )
  ).rows[0];
  if (!row) missing("Channel connection not found");
  return toConnectionSummary(row);
}

export function decryptConnectionTokens(
  config: ChannelsConfig,
  row: ConnectionRow,
): DecryptedConnection {
  const meta = jsonObject(row.metadata);
  const dpopEnc =
    typeof meta.dpopPrivateKeyEnc === "string" ? meta.dpopPrivateKeyEnc : null;
  return {
    row,
    accessToken: decryptSecret(config, row.access_token_enc),
    refreshToken: decryptSecret(config, row.refresh_token_enc),
    dpopPrivateKey: decryptSecret(config, dpopEnc),
  };
}

export async function saveRotatedTokens(
  pool: Pool,
  config: ChannelsConfig,
  connectionId: string,
  tokens: {
    accessToken: string;
    refreshToken?: string | null;
    expiresIn?: number | null;
    dpopNonce?: string | null;
  },
): Promise<void> {
  const expiresAt =
    tokens.expiresIn && Number.isFinite(tokens.expiresIn)
      ? new Date(Date.now() + tokens.expiresIn * 1000)
      : null;
  const metaPatch =
    tokens.dpopNonce !== undefined
      ? JSON.stringify({ dpopNonce: tokens.dpopNonce })
      : "{}";
  await pool.query(
    `UPDATE channels.connections
        SET access_token_enc = $2,
            refresh_token_enc = COALESCE($3, refresh_token_enc),
            token_expires_at = COALESCE($4, token_expires_at),
            metadata = COALESCE(metadata, '{}'::jsonb) || $5::jsonb,
            last_synced_at = now(),
            updated_at = now()
      WHERE id = $1`,
    [
      connectionId,
      encryptSecret(config, tokens.accessToken),
      encryptSecret(config, tokens.refreshToken),
      expiresAt,
      metaPatch,
    ],
  );
}

export async function ensureFreshConnection(
  pool: Pool,
  config: ChannelsConfig,
  connectionId: string,
  deps: { fetch?: HttpFetch; blueskyTransport?: BlueskyTransport } = {},
): Promise<DecryptedConnection> {
  const row = (
    await pool.query<ConnectionRow>(
      `SELECT * FROM channels.connections WHERE id = $1 LIMIT 1`,
      [connectionId],
    )
  ).rows[0];
  if (!row) missing("Channel connection not found");
  if (row.status !== "connected") {
    bad(`Channel connection (${row.platform}) is ${row.status}`, "connection_not_connected");
  }
  const current = decryptConnectionTokens(config, row);
  const needsRefresh =
    row.token_expires_at !== null &&
    row.token_expires_at.getTime() <= Date.now() + 5 * 60_000;
  if (!needsRefresh) return current;

  const scope: ChannelProductScope = {
    product: row.scope_product,
    tenantId: row.scope_tenant_id,
  };
  const rowMeta = jsonObject(row.metadata);
  const appTenantId = typeof rowMeta.appTenantId === "string" ? rowMeta.appTenantId : null;
  const http = deps.fetch ?? fetch;

  try {
    if (row.platform === "x" && current.refreshToken) {
      const app = await resolveProviderApp(pool, config, scope, "x", appTenantId);
      const rotated = await refreshXToken(
        {
          clientId: app.clientId,
          clientSecret: app.clientSecret,
          refreshToken: current.refreshToken,
        },
        http,
      );
      if (rotated.access_token) {
        await saveRotatedTokens(pool, config, row.id, {
          accessToken: rotated.access_token,
          refreshToken: rotated.refresh_token ?? current.refreshToken,
          expiresIn: rotated.expires_in ?? null,
        });
        const refreshedRow = (
          await pool.query<ConnectionRow>(`SELECT * FROM channels.connections WHERE id = $1`, [row.id])
        ).rows[0]!;
        return decryptConnectionTokens(config, refreshedRow);
      }
    }

    if (row.platform === "tiktok" && current.refreshToken) {
      const app = await resolveProviderApp(pool, config, scope, "tiktok", appTenantId);
      const rotated = await refreshTiktokToken(
        {
          clientKey: app.clientId,
          clientSecret: app.clientSecret ?? "",
          refreshToken: current.refreshToken,
        },
        http,
      );
      if (rotated.access_token) {
        await saveRotatedTokens(pool, config, row.id, {
          accessToken: rotated.access_token,
          refreshToken: rotated.refresh_token ?? current.refreshToken,
          expiresIn: rotated.expires_in ?? null,
        });
        const refreshedRow = (
          await pool.query<ConnectionRow>(`SELECT * FROM channels.connections WHERE id = $1`, [row.id])
        ).rows[0]!;
        return decryptConnectionTokens(config, refreshedRow);
      }
    }

    if (row.platform === "threads" && current.accessToken) {
      const rotated = await refreshThreadsToken(current.accessToken, http);
      if (rotated.access_token) {
        await saveRotatedTokens(pool, config, row.id, {
          accessToken: rotated.access_token,
          expiresIn: rotated.expires_in ?? null,
        });
        const refreshedRow = (
          await pool.query<ConnectionRow>(`SELECT * FROM channels.connections WHERE id = $1`, [row.id])
        ).rows[0]!;
        return decryptConnectionTokens(config, refreshedRow);
      }
    }

    if (row.platform === "bluesky" && current.refreshToken && current.dpopPrivateKey) {
      const meta = rowMeta;
      const app = await resolveProviderApp(pool, config, scope, "bluesky", appTenantId);
      const rotated = await refreshBlueskySession(
        {
          clientId: app.clientId,
          redirectUri: app.callbackUrl,
          clientPrivateKey: app.clientSecret ?? "",
          clientUri:
            typeof app.metadata.clientUri === "string"
              ? app.metadata.clientUri
              : config.publicUrl,
          clientName:
            typeof app.metadata.clientName === "string" ? app.metadata.clientName : "Kasitek",
          clientKeyId:
            typeof app.metadata.clientKeyId === "string" ? app.metadata.clientKeyId : undefined,
        },
        current.refreshToken,
        String(meta.authorizationUrl ?? ""),
        current.dpopPrivateKey,
        typeof meta.dpopNonce === "string" ? meta.dpopNonce : null,
        deps.blueskyTransport,
      );
      await saveRotatedTokens(pool, config, row.id, {
        accessToken: rotated.accessToken,
        refreshToken: rotated.refreshToken,
        expiresIn: rotated.expiresIn,
        dpopNonce: rotated.authorizationNonce,
      });
      const refreshedRow = (
        await pool.query<ConnectionRow>(`SELECT * FROM channels.connections WHERE id = $1`, [row.id])
      ).rows[0]!;
      return decryptConnectionTokens(config, refreshedRow);
    }
  } catch (error) {
    await pool.query(
      `UPDATE channels.connections
          SET status = 'needs_reauth',
              last_error = $2,
              updated_at = now()
        WHERE id = $1`,
      [row.id, error instanceof Error ? error.message.slice(0, 500) : "Token refresh failed"],
    );
    bad(
      `Channel token refresh failed for ${row.platform}; reconnect required`,
      "needs_reauth",
    );
  }

  return current;
}

export async function getTiktokCreatorInfo(
  pool: Pool,
  config: ChannelsConfig,
  scope: ChannelProductScope,
  connectionId: string,
  http: HttpFetch = fetch,
): Promise<Record<string, unknown>> {
  const row = await getConnectionRow(pool, scope, connectionId);
  if (row.platform !== "tiktok") bad("Connection is not a TikTok channel");
  const { accessToken } = await ensureFreshConnection(pool, config, row.id, { fetch: http });
  if (!accessToken) bad("TikTok connection is missing an access token");
  const result = await providerJson(
    TIKTOK_CREATOR,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: "{}",
    },
    "Failed to fetch TikTok creator info",
    { fetch: http },
  );
  return jsonObject(result.data ?? result);
}

export async function listMetaPagesForConnection(
  pool: Pool,
  config: ChannelsConfig,
  scope: ChannelProductScope,
  connectionId: string,
  http: HttpFetch = fetch,
) {
  const row = await getConnectionRow(pool, scope, connectionId);
  if (row.platform !== "facebook" && row.platform !== "instagram") {
    bad("Connection is not a Meta channel");
  }
  const meta = jsonObject(row.metadata);
  const userToken =
    typeof meta.userAccessTokenEnc === "string"
      ? decryptSecret(config, meta.userAccessTokenEnc)
      : decryptSecret(config, row.access_token_enc);
  if (!userToken) bad("Meta connection is missing an access token");
  return fetchMetaPages(userToken, http);
}

export async function selectLinkedinPageForConnection(
  pool: Pool,
  config: ChannelsConfig,
  scope: ChannelProductScope,
  connectionId: string,
  organizationId: string | null,
  http: HttpFetch = fetch,
): Promise<ChannelConnectionSummary> {
  const row = await getConnectionRow(pool, scope, connectionId);
  if (row.platform !== "linkedin") bad("Connection is not a LinkedIn channel");
  const accessToken = decryptSecret(config, row.access_token_enc);
  if (!accessToken) bad("LinkedIn connection is missing an access token");

  const meta = jsonObject(row.metadata);
  if (!organizationId) {
    const memberId = typeof meta.memberId === "string" ? meta.memberId : row.external_account_id;
    const memberName =
      typeof meta.memberName === "string" ? meta.memberName : row.display_name;
    const updated = await pool.query<ConnectionRow>(
      `UPDATE channels.connections
          SET display_name = $2,
              external_account_id = $3,
              metadata = COALESCE(metadata, '{}'::jsonb) || $4::jsonb,
              updated_at = now()
        WHERE id = $1
        RETURNING *`,
      [
        row.id,
        memberName,
        memberId,
        JSON.stringify({
          accountType: "member",
          actorUrn: memberId ? `urn:li:person:${memberId}` : null,
          selectedPageId: null,
        }),
      ],
    );
    return toConnectionSummary(updated.rows[0]!);
  }

  const pages = await fetchLinkedinPages(accessToken, http);
  const target = pages.find((page) => page.id === organizationId || page.urn === organizationId);
  if (!target) missing("Requested LinkedIn Page is not available on this connection");

  const updated = await pool.query<ConnectionRow>(
    `UPDATE channels.connections
        SET display_name = $2,
            handle = $3,
            external_account_id = $4,
            metadata = COALESCE(metadata, '{}'::jsonb) || $5::jsonb,
            updated_at = now()
      WHERE id = $1
      RETURNING *`,
    [
      row.id,
      target.name,
      target.vanity_name ?? target.id,
      target.id,
      JSON.stringify({
        accountType: "organization",
        actorUrn: target.urn,
        selectedPageId: target.id,
        pages,
      }),
    ],
  );
  return toConnectionSummary(updated.rows[0]!);
}
