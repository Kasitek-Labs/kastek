import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import type {
  ChannelConnectionSummary,
  ChannelOAuthCallbackRequest,
  ChannelOAuthStartRequest,
  ChannelOAuthStartResponse,
  ChannelProductScope,
} from "@kasitek-labs/contracts/content";
import {
  buildInstagramAuthorizeUrl,
  buildLinkedinAuthorizeUrl,
  buildMetaAuthorizeUrl,
  buildThreadsAuthorizeUrl,
  buildTiktokAuthorizeUrl,
  buildXAuthorizeUrl,
  completeBlueskyAuthorization,
  createOpaqueOAuthState,
  createPKCEOAuthState,
  exchangeInstagramCodeForToken,
  exchangeInstagramForLongLivedToken,
  exchangeLinkedinCodeForTokens,
  exchangeMetaCodeForTokens,
  exchangeMetaForLongLivedToken,
  exchangeThreadsCodeForToken,
  exchangeTiktokCodeForTokens,
  exchangeXCodeForTokens,
  fetchInstagramProfile,
  fetchLinkedinPages,
  fetchLinkedinProfile,
  fetchMetaPages,
  fetchMetaPermissions,
  fetchThreadsProfile,
  fetchTiktokProfile,
  fetchXMe,
  normalizeRequestedCapabilities,
  startBlueskyAuthorization,
  subscribeInstagramWebhooks,
  subscribeMetaPageWebhooks,
  type BlueskyTransport,
  type HttpFetch,
} from "@kasitek-labs/channel-providers";
import type { ChannelsConfig } from "./config.js";
import {
  decryptSecret,
  encryptSecret,
  upsertConnection,
} from "./connections.js";
import { resolveProviderApp } from "./provider-apps.js";
import { bad } from "./util.js";

interface OAuthStateRow {
  state: string;
  scope_product: "agency" | "growth";
  scope_tenant_id: string;
  app_tenant_id: string | null;
  provider: ChannelOAuthStartRequest["provider"];
  target: string | null;
  actor_id: string | null;
  connection_id: string | null;
  mode: "byoa" | "kasitek_default";
  redirect_uri: string;
  return_url: string;
  code_verifier: string | null;
  dpop_private_key_enc: string | null;
  dpop_nonce: string | null;
  pds_url: string | null;
  authorization_url: string | null;
  expected_did: string | null;
  requested_capabilities: string[];
  expires_at: Date;
  consumed_at: Date | null;
}

export interface OAuthDeps {
  fetch?: HttpFetch;
  blueskyTransport?: BlueskyTransport;
}

export async function startOAuthFlow(
  pool: Pool,
  config: ChannelsConfig,
  input: ChannelOAuthStartRequest,
  deps: OAuthDeps = {},
): Promise<ChannelOAuthStartResponse> {
  const app = await resolveProviderApp(
    pool,
    config,
    input.scope,
    input.provider,
    input.appTenantId ?? null,
  );
  const capabilities = normalizeRequestedCapabilities(
    Array.isArray(input.capabilities) ? input.capabilities.join(",") : input.capabilities,
  );
  const expiresAt = new Date(Date.now() + 15 * 60_000);
  const http = deps.fetch ?? fetch;

  if (input.provider === "bluesky") {
    const handle = input.handle?.trim();
    if (!handle) bad("Bluesky handle is required");
    const started = await startBlueskyAuthorization(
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
      handle,
      null,
      capabilities,
      deps.blueskyTransport,
    );
    await pool.query(
      `INSERT INTO channels.oauth_states (
         state, scope_product, scope_tenant_id, app_tenant_id, provider, target, actor_id,
         connection_id, mode, redirect_uri, return_url, code_verifier,
         dpop_private_key_enc, dpop_nonce, pds_url, authorization_url,
         expected_did, requested_capabilities, expires_at
       ) VALUES (
         $1, $2, $3, $4, 'bluesky', NULL, $5, $6, $7, $8, $9, $10, $11, $12, $13,
         $14, $15, $16::jsonb, $17
       )`,
      [
        started.state,
        input.scope.product,
        input.scope.tenantId,
        input.appTenantId ?? null,
        input.actorId ?? null,
        input.connectionId ?? null,
        app.mode,
        app.callbackUrl,
        input.returnUrl,
        started.codeVerifier,
        encryptSecret(config, started.dpopPrivateKey),
        started.dpopNonce,
        started.pdsUrl,
        started.authorizationUrl,
        started.expectedDid,
        JSON.stringify(capabilities),
        expiresAt,
      ],
    );
    return {
      authorizeUrl: started.authorizeUrl,
      state: started.state,
      provider: "bluesky",
      mode: app.mode,
      expiresAt: expiresAt.toISOString(),
    };
  }

  let state: string;
  let verifier: string | null = null;
  let authorizeUrl: string;

  if (input.provider === "x") {
    const pkce = createPKCEOAuthState();
    state = pkce.state;
    verifier = pkce.verifier;
    authorizeUrl = buildXAuthorizeUrl({
      clientId: app.clientId,
      redirectUri: app.callbackUrl,
      state,
      codeChallenge: pkce.challenge,
      requestedCapabilities: capabilities,
      fallbackScopes: input.fallbackScopes,
    });
  } else {
    state = createOpaqueOAuthState();
    switch (input.provider) {
      case "meta":
        authorizeUrl = buildMetaAuthorizeUrl({
          appId: app.clientId,
          redirectUri: app.callbackUrl,
          state,
          target: input.target ?? "facebook",
          requestedCapabilities: capabilities,
          fallbackScopes: input.fallbackScopes,
        });
        break;
      case "instagram":
        authorizeUrl = buildInstagramAuthorizeUrl({
          appId: app.clientId,
          redirectUri: app.callbackUrl,
          state,
          requestedCapabilities: capabilities,
          fallbackScopes: input.fallbackScopes,
        });
        break;
      case "threads":
        authorizeUrl = buildThreadsAuthorizeUrl({
          appId: app.clientId,
          redirectUri: app.callbackUrl,
          state,
          requestedCapabilities: capabilities,
          fallbackScopes: input.fallbackScopes,
        });
        break;
      case "tiktok":
        authorizeUrl = buildTiktokAuthorizeUrl({
          clientKey: app.clientId,
          redirectUri: app.callbackUrl,
          state,
          requestedCapabilities: capabilities,
        });
        break;
      case "linkedin":
        authorizeUrl = buildLinkedinAuthorizeUrl({
          clientId: app.clientId,
          redirectUri: app.callbackUrl,
          state,
          requestedCapabilities: capabilities,
          configuredScopes: input.fallbackScopes,
        });
        break;
      default:
        bad(`Unsupported OAuth provider ${String(input.provider)}`);
    }
  }

  // Keep http referenced cleanly for symmetry
  void http;

  await pool.query(
    `INSERT INTO channels.oauth_states (
       state, scope_product, scope_tenant_id, app_tenant_id, provider, target, actor_id,
       connection_id, mode, redirect_uri, return_url, code_verifier,
       requested_capabilities, expires_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14)`,
    [
      state,
      input.scope.product,
      input.scope.tenantId,
      input.appTenantId ?? null,
      input.provider,
      input.target ?? null,
      input.actorId ?? null,
      input.connectionId ?? null,
      app.mode,
      app.callbackUrl,
      input.returnUrl,
      verifier,
      JSON.stringify(capabilities),
      expiresAt,
    ],
  );

  return {
    authorizeUrl,
    state,
    provider: input.provider,
    mode: app.mode,
    expiresAt: expiresAt.toISOString(),
  };
}

export async function completeOAuthCallback(
  pool: Pool,
  config: ChannelsConfig,
  input: ChannelOAuthCallbackRequest,
  deps: OAuthDeps = {},
): Promise<{
  scope: ChannelProductScope;
  actorId?: string;
  connections: ChannelConnectionSummary[];
  returnUrl: string;
  target?: string;
  metadata?: Record<string, unknown>;
}> {
  if (input.error) {
    bad(input.errorDescription?.trim() || `OAuth authorization denied: ${input.error}`, "oauth_denied");
  }
  const code = input.code?.trim();
  if (!code) bad("Authorization code is required");

  const stateRow = (
    await pool.query<OAuthStateRow>(
      `UPDATE channels.oauth_states
          SET consumed_at = now()
        WHERE state = $1
          AND provider = $2
          AND consumed_at IS NULL
          AND expires_at > now()
          AND ($3::text IS NULL OR scope_product = $3)
          AND ($4::text IS NULL OR scope_tenant_id = $4)
        RETURNING *`,
      [
        input.state,
        input.provider,
        input.scope?.product ?? null,
        input.scope?.tenantId ?? null,
      ],
    )
  ).rows[0];
  if (!stateRow) bad("OAuth state is invalid, expired, or already consumed", "invalid_oauth_state");

  const scope: ChannelProductScope = {
    product: stateRow.scope_product,
    tenantId: stateRow.scope_tenant_id,
  };
  const app = await resolveProviderApp(
    pool,
    config,
    scope,
    input.provider,
    stateRow.app_tenant_id ?? null,
  );
  const appMeta: Record<string, unknown> = stateRow.app_tenant_id
    ? { appTenantId: stateRow.app_tenant_id }
    : {};
  const http = deps.fetch ?? fetch;
  const created: ChannelConnectionSummary[] = [];

  if (input.provider === "x") {
    if (!stateRow.code_verifier) bad("Missing PKCE verifier");
    const tokenRes = await exchangeXCodeForTokens(
      {
        clientId: app.clientId,
        clientSecret: app.clientSecret,
        redirectUri: stateRow.redirect_uri,
        code,
        codeVerifier: stateRow.code_verifier,
      },
      http,
    );
    const me = await fetchXMe(tokenRes.access_token!, http);
    created.push(
      await upsertConnection(pool, config, {
        id: stateRow.connection_id ?? undefined,
        scope,
        platform: "x",
        appProvider: "x",
        mode: stateRow.mode,
        displayName: me.name || me.username || "X Account",
        handle: me.username ?? null,
        externalAccountId: me.id,
        avatarUrl: me.profile_image_url ?? null,
        accessToken: tokenRes.access_token,
        refreshToken: tokenRes.refresh_token,
        tokenExpiresAt: tokenRes.expires_in
          ? new Date(Date.now() + tokenRes.expires_in * 1000)
          : null,
        scopes: (tokenRes.scope ?? "").split(/\s+/).filter(Boolean),
        grantedCapabilities: stateRow.requested_capabilities,
        metadata: appMeta,
      }),
    );
  } else if (input.provider === "linkedin") {
    const tokenRes = await exchangeLinkedinCodeForTokens(
      {
        clientId: app.clientId,
        clientSecret: app.clientSecret ?? "",
        redirectUri: stateRow.redirect_uri,
        code,
      },
      http,
    );
    const profile = await fetchLinkedinProfile(tokenRes.access_token!, http);
    const pages = await fetchLinkedinPages(tokenRes.access_token!, http).catch(() => []);
    const memberId = String(profile.sub ?? randomUUID());
    created.push(
      await upsertConnection(pool, config, {
        id: stateRow.connection_id ?? undefined,
        scope,
        platform: "linkedin",
        appProvider: "linkedin",
        mode: stateRow.mode,
        displayName: profile.name || "LinkedIn Member",
        handle: profile.email ?? null,
        externalAccountId: memberId,
        avatarUrl: profile.picture ?? null,
        accessToken: tokenRes.access_token,
        refreshToken: tokenRes.refresh_token,
        tokenExpiresAt: tokenRes.expires_in
          ? new Date(Date.now() + tokenRes.expires_in * 1000)
          : null,
        scopes: (tokenRes.scope ?? "").split(/[\s,]+/).filter(Boolean),
        grantedCapabilities: stateRow.requested_capabilities,
        metadata: {
          ...appMeta,
          accountType: "member",
          memberId,
          memberName: profile.name || "LinkedIn Member",
          actorUrn: `urn:li:person:${memberId}`,
          pages,
        },
      }),
    );
  } else if (input.provider === "threads") {
    const tokenRes = await exchangeThreadsCodeForToken(
      {
        appId: app.clientId,
        appSecret: app.clientSecret ?? "",
        redirectUri: stateRow.redirect_uri,
        code,
      },
      http,
    );
    const me = await fetchThreadsProfile(tokenRes.access_token!, http);
    created.push(
      await upsertConnection(pool, config, {
        id: stateRow.connection_id ?? undefined,
        scope,
        platform: "threads",
        appProvider: "threads",
        mode: stateRow.mode,
        displayName: me.name || me.username || "Threads Account",
        handle: me.username ?? null,
        externalAccountId: me.id,
        avatarUrl: me.threads_profile_picture_url ?? null,
        accessToken: tokenRes.access_token,
        tokenExpiresAt: tokenRes.expires_in
          ? new Date(Date.now() + tokenRes.expires_in * 1000)
          : null,
        grantedCapabilities: stateRow.requested_capabilities,
        metadata: appMeta,
      }),
    );
  } else if (input.provider === "tiktok") {
    const tokenRes = await exchangeTiktokCodeForTokens(
      {
        clientKey: app.clientId,
        clientSecret: app.clientSecret ?? "",
        redirectUri: stateRow.redirect_uri,
        code,
      },
      http,
    );
    const me = await fetchTiktokProfile(tokenRes.access_token!, http);
    created.push(
      await upsertConnection(pool, config, {
        id: stateRow.connection_id ?? undefined,
        scope,
        platform: "tiktok",
        appProvider: "tiktok",
        mode: stateRow.mode,
        displayName: me.display_name || "TikTok Account",
        handle: me.display_name ?? null,
        externalAccountId: me.open_id ?? tokenRes.open_id ?? null,
        avatarUrl: me.avatar_url ?? null,
        accessToken: tokenRes.access_token,
        refreshToken: tokenRes.refresh_token,
        tokenExpiresAt: tokenRes.expires_in
          ? new Date(Date.now() + tokenRes.expires_in * 1000)
          : null,
        scopes: (tokenRes.scope ?? "").split(",").filter(Boolean),
        grantedCapabilities: stateRow.requested_capabilities,
        metadata: appMeta,
      }),
    );
  } else if (input.provider === "instagram") {
    const shortRes = await exchangeInstagramCodeForToken(
      {
        appId: app.clientId,
        appSecret: app.clientSecret ?? "",
        redirectUri: stateRow.redirect_uri,
        code,
      },
      http,
    );
    const longRes = await exchangeInstagramForLongLivedToken(
      {
        appSecret: app.clientSecret ?? "",
        accessToken: shortRes.access_token!,
      },
      http,
    ).catch(() => shortRes);
    const me = await fetchInstagramProfile(longRes.access_token!, http);
    const igId = String(me.user_id ?? me.id ?? "");
    await subscribeInstagramWebhooks(longRes.access_token!, igId, http).catch(() => {});
    created.push(
      await upsertConnection(pool, config, {
        id: stateRow.connection_id ?? undefined,
        scope,
        platform: "instagram",
        appProvider: "instagram",
        mode: stateRow.mode,
        displayName: me.name || me.username || "Instagram Account",
        handle: me.username ?? null,
        externalAccountId: igId,
        avatarUrl: me.profile_picture_url ?? null,
        accessToken: longRes.access_token,
        tokenExpiresAt: longRes.expires_in
          ? new Date(Date.now() + longRes.expires_in * 1000)
          : null,
        grantedCapabilities: stateRow.requested_capabilities,
        metadata: {
          ...appMeta,
          authMethod: "instagram_login",
          followersCount: me.followers_count ?? null,
        },
      }),
    );
  } else if (input.provider === "meta") {
    const shortRes = await exchangeMetaCodeForTokens(
      {
        appId: app.clientId,
        appSecret: app.clientSecret ?? "",
        redirectUri: stateRow.redirect_uri,
        code,
      },
      http,
    );
    const longRes = await exchangeMetaForLongLivedToken(
      {
        appId: app.clientId,
        appSecret: app.clientSecret ?? "",
        accessToken: shortRes.access_token!,
      },
      http,
    ).catch(() => shortRes);
    const permissions = await fetchMetaPermissions(
      {
        accessToken: longRes.access_token!,
        appId: app.clientId,
        appSecret: app.clientSecret,
      },
      http,
    ).catch(() => []);
    const pages = await fetchMetaPages(longRes.access_token!, http);
    for (const page of pages) {
      const pageToken = page.access_token ?? longRes.access_token!;
      await subscribeMetaPageWebhooks(pageToken, page.id, http).catch(() => {});
      if ((stateRow.target ?? "facebook") === "facebook" || !page.connected_instagram_account) {
        created.push(
          await upsertConnection(pool, config, {
            scope,
            platform: "facebook",
            appProvider: "meta",
            mode: stateRow.mode,
            displayName: page.name || page.username || `Facebook Page ${page.id}`,
            handle: page.username ?? null,
            externalAccountId: page.id,
            avatarUrl: page.picture?.data?.url ?? null,
            accessToken: pageToken,
            scopes: permissions,
            grantedCapabilities: stateRow.requested_capabilities,
            metadata: {
              ...appMeta,
              pageId: page.id,
              userAccessTokenEnc: encryptSecret(config, longRes.access_token),
            },
          }),
        );
      }
      const ig = page.connected_instagram_account ?? page.instagram_business_account;
      if (ig?.id) {
        created.push(
          await upsertConnection(pool, config, {
            scope,
            platform: "instagram",
            appProvider: "meta",
            mode: stateRow.mode,
            displayName: ig.name || ig.username || "Instagram Business",
            handle: ig.username ?? null,
            externalAccountId: ig.id,
            avatarUrl: ig.profile_picture_url ?? null,
            accessToken: pageToken,
            scopes: permissions,
            grantedCapabilities: stateRow.requested_capabilities,
            metadata: {
              ...appMeta,
              authMethod: "meta_login",
              pageId: page.id,
            },
          }),
        );
      }
    }
  } else if (input.provider === "bluesky") {
    if (!stateRow.code_verifier || !stateRow.expected_did || !stateRow.pds_url || !stateRow.authorization_url) {
      bad("Incomplete Bluesky OAuth state");
    }
    const dpopPrivateKey = decryptSecret(config, stateRow.dpop_private_key_enc);
    if (!dpopPrivateKey) bad("Missing Bluesky DPoP key");
    const completed = await completeBlueskyAuthorization(
      {
        clientId: app.clientId,
        redirectUri: stateRow.redirect_uri,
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
      {
        code,
        issuer: input.iss ?? stateRow.authorization_url,
        expectedDid: stateRow.expected_did,
        pdsUrl: stateRow.pds_url,
        authorizationUrl: stateRow.authorization_url,
        codeVerifier: stateRow.code_verifier,
        dpopPrivateKey,
        dpopNonce: stateRow.dpop_nonce,
      },
      deps.blueskyTransport,
    );
    created.push(
      await upsertConnection(pool, config, {
        id: stateRow.connection_id ?? undefined,
        scope,
        platform: "bluesky",
        appProvider: "bluesky",
        mode: stateRow.mode,
        displayName: completed.did,
        handle: completed.did,
        externalAccountId: completed.did,
        accessToken: completed.accessToken,
        refreshToken: completed.refreshToken,
        tokenExpiresAt: completed.expiresIn
          ? new Date(Date.now() + completed.expiresIn * 1000)
          : null,
        scopes: (completed.scope ?? "").split(/\s+/).filter(Boolean),
        grantedCapabilities: stateRow.requested_capabilities,
        metadata: {
          ...appMeta,
          did: completed.did,
          pdsUrl: stateRow.pds_url,
          authorizationUrl: stateRow.authorization_url,
          dpopPrivateKeyEnc: stateRow.dpop_private_key_enc,
          dpopNonce: completed.authorizationNonce,
        },
      }),
    );
  }

  return {
    scope,
    actorId: stateRow.actor_id ?? undefined,
    connections: created,
    returnUrl: stateRow.return_url,
    target: stateRow.target ?? undefined,
  };
}
