import type { Pool } from "pg";
import { createId } from "@paralleldrive/cuid2";
import {
  buildUrl,
  exchangeInstagramCodeForToken as sharedExchangeInstagramCodeForToken,
  exchangeInstagramForLongLivedToken as sharedExchangeInstagramForLongLivedToken,
  exchangeLinkedinCodeForTokens as sharedExchangeLinkedinCodeForTokens,
  exchangeMetaCodeForTokens as sharedExchangeMetaCodeForTokens,
  exchangeMetaForLongLivedToken as sharedExchangeMetaForLongLivedToken,
  exchangeThreadsCodeForToken as sharedExchangeThreadsCodeForToken,
  exchangeTiktokCodeForTokens as sharedExchangeTiktokCodeForTokens,
  exchangeXCodeForTokens as sharedExchangeXCodeForTokens,
  fetchInstagramProfile as sharedFetchInstagramProfile,
  fetchJson as sharedFetchJson,
  fetchLinkedinPages as sharedFetchLinkedinPages,
  fetchLinkedinProfile as sharedFetchLinkedinProfile,
  fetchMetaPages as sharedFetchMetaPages,
  fetchMetaPermissions as sharedFetchMetaPermissions,
  fetchPageInstagramAccount as sharedFetchPageInstagramAccount,
  fetchThreadsProfile as sharedFetchThreadsProfile,
  fetchTiktokProfile as sharedFetchTiktokProfile,
  fetchXMe as sharedFetchXMe,
  INSTAGRAM_GRAPH,
  LINKEDIN_VERSION,
  META_GRAPH,
  object as sharedObject,
  profile as sharedProfile,
  refreshThreadsToken as sharedRefreshThreadsToken,
  refreshTiktokToken as sharedRefreshTiktokToken,
  subscribeInstagramWebhooks as sharedSubscribeInstagramWebhooks,
  subscribeMetaAppWebhooks as sharedSubscribeMetaAppWebhooks,
  subscribeMetaPageWebhooks as sharedSubscribeMetaPageWebhooks,
  THREADS_GRAPH,
  TIKTOK_TOKEN_URL,
  verifyThreadsSignedRequest as sharedVerifyThreadsSignedRequest,
} from "@kasitek-labs/channel-providers";
import type { CoreConfig } from "../config.js";
import { ApiError } from "../error.js";
import {
  requiredEnv,
  instagramAppId,
  instagramAppSecret,
  socialAppUrl,
} from "./social-oauth.js";
import {
  withProviderErrors,
  withProviderErrorsAsync,
} from "./provider-permissions.js";
import { encryptSocialSecret, decryptSocialSecret } from "./crypto.js";
import type {
  Tokens,
  Profile,
  MetaPageAccount,
  LinkedInPage,
} from "./social-provider-connections.js";
import type { HttpFetch } from "./email.js";
import type { SocialChannel } from "../services/social/types.js";
import {
  getSocialChannel,
  mergeChannelMetadataWithCapabilities,
} from "../services/social/channels.js";
import {
  recordProviderSyncOutcome,
  providerSyncFailureClass,
} from "../services/connections.js";

export const META_GRAPH_BASE = META_GRAPH;
export const INSTAGRAM_GRAPH_BASE = INSTAGRAM_GRAPH;
export const THREADS_GRAPH_BASE = THREADS_GRAPH;
export { TIKTOK_TOKEN_URL };
export const LINKEDIN_API_VERSION = LINKEDIN_VERSION;

let pageConfigured = false;
let instagramConfigured = false;

const bad = (message: string): never => {
  throw new ApiError(400, "bad_request", message);
};

export async function fetchJson(
  url: string,
  options: RequestInit,
  fallback: string,
  http: HttpFetch = fetch,
): Promise<unknown> {
  return withProviderErrorsAsync(() => sharedFetchJson(url, options, fallback, http));
}

export async function exchangeXCodeForTokens(
  config: CoreConfig,
  code: string,
  verifier: string,
  http: HttpFetch = fetch,
): Promise<Tokens> {
  return withProviderErrorsAsync(() =>
    sharedExchangeXCodeForTokens(
      {
        clientId: requiredEnv(config, "AUTH_X_CLIENT_ID"),
        clientSecret: config.rawEnv.AUTH_X_CLIENT_SECRET ?? "",
        redirectUri: `${socialAppUrl(config)}/api/social/oauth/x/callback`,
        code,
        codeVerifier: verifier,
      },
      http,
    ),
  );
}

export async function fetchXMe(
  token: string,
  http: HttpFetch = fetch,
): Promise<Profile & { id: string }> {
  return withProviderErrorsAsync(() => sharedFetchXMe(token, http));
}

export async function exchangeLinkedinCodeForTokens(
  config: CoreConfig,
  code: string,
  http: HttpFetch = fetch,
): Promise<Tokens> {
  return withProviderErrorsAsync(() =>
    sharedExchangeLinkedinCodeForTokens(
      {
        clientId: requiredEnv(config, "AUTH_LINKEDIN_CLIENT_ID"),
        clientSecret: requiredEnv(config, "AUTH_LINKEDIN_CLIENT_SECRET"),
        redirectUri: `${socialAppUrl(config)}/api/social/oauth/linkedin/callback`,
        code,
      },
      http,
    ),
  );
}

export async function fetchLinkedinProfile(
  token: string,
  http: HttpFetch = fetch,
): Promise<Profile> {
  return withProviderErrorsAsync(() => sharedFetchLinkedinProfile(token, http));
}

export async function fetchLinkedinPages(
  token: string,
  http: HttpFetch = fetch,
): Promise<LinkedInPage[]> {
  return withProviderErrorsAsync(() => sharedFetchLinkedinPages(token, http));
}

export async function exchangeThreadsCodeForToken(
  config: CoreConfig,
  code: string,
  http: HttpFetch = fetch,
): Promise<Tokens> {
  return withProviderErrorsAsync(() =>
    sharedExchangeThreadsCodeForToken(
      {
        appId: requiredEnv(config, "AUTH_THREADS_APP_ID"),
        appSecret: requiredEnv(config, "AUTH_THREADS_APP_SECRET"),
        redirectUri: `${socialAppUrl(config)}/api/social/oauth/threads/callback`,
        code,
      },
      http,
    ),
  );
}

export async function fetchThreadsProfile(
  token: string,
  http: HttpFetch = fetch,
): Promise<Profile & { id: string }> {
  return withProviderErrorsAsync(() => sharedFetchThreadsProfile(token, http));
}

export async function exchangeTiktokCodeForTokens(
  config: CoreConfig,
  code: string,
  http: HttpFetch = fetch,
): Promise<Tokens> {
  return withProviderErrorsAsync(() =>
    sharedExchangeTiktokCodeForTokens(
      {
        clientKey: requiredEnv(config, "AUTH_TIKTOK_CLIENT_KEY"),
        clientSecret: requiredEnv(config, "AUTH_TIKTOK_CLIENT_SECRET"),
        redirectUri: `${socialAppUrl(config)}/api/social/oauth/tiktok/callback`,
        code,
      },
      http,
    ),
  );
}

export async function fetchTiktokProfile(
  token: string,
  http: HttpFetch = fetch,
): Promise<Profile> {
  return withProviderErrorsAsync(() => sharedFetchTiktokProfile(token, http));
}

export async function exchangeMetaCodeForTokens(
  config: CoreConfig,
  code: string,
  http: HttpFetch = fetch,
): Promise<Tokens> {
  return withProviderErrorsAsync(() =>
    sharedExchangeMetaCodeForTokens(
      {
        appId: requiredEnv(config, "AUTH_META_APP_ID"),
        appSecret: requiredEnv(config, "AUTH_META_APP_SECRET"),
        redirectUri: `${socialAppUrl(config)}/api/social/oauth/meta/callback`,
        code,
      },
      http,
    ),
  );
}

export async function exchangeMetaForLongLivedToken(
  config: CoreConfig,
  access: string,
  http: HttpFetch = fetch,
): Promise<Tokens> {
  return withProviderErrorsAsync(() =>
    sharedExchangeMetaForLongLivedToken(
      {
        appId: requiredEnv(config, "AUTH_META_APP_ID"),
        appSecret: requiredEnv(config, "AUTH_META_APP_SECRET"),
        accessToken: access,
      },
      http,
    ),
  );
}

export async function fetchMetaPermissions(
  config: CoreConfig,
  access: string,
  http: HttpFetch = fetch,
): Promise<string[]> {
  return withProviderErrorsAsync(() =>
    sharedFetchMetaPermissions(
      {
        accessToken: access,
        appId: config.rawEnv.AUTH_META_APP_ID ?? null,
        appSecret: config.rawEnv.AUTH_META_APP_SECRET ?? null,
      },
      http,
    ),
  );
}

export async function exchangeInstagramCodeForToken(
  config: CoreConfig,
  code: string,
  http: HttpFetch = fetch,
): Promise<Tokens> {
  return withProviderErrorsAsync(() =>
    sharedExchangeInstagramCodeForToken(
      {
        appId: instagramAppId(config),
        appSecret: instagramAppSecret(config),
        redirectUri: `${socialAppUrl(config)}/api/social/oauth/instagram/callback`,
        code,
      },
      http,
    ),
  );
}

export async function exchangeInstagramForLongLivedToken(
  config: CoreConfig,
  access: string,
  http: HttpFetch = fetch,
): Promise<Tokens> {
  return withProviderErrorsAsync(() =>
    sharedExchangeInstagramForLongLivedToken(
      {
        appSecret: instagramAppSecret(config),
        accessToken: access,
      },
      http,
    ),
  );
}

export async function fetchInstagramProfile(
  token: string,
  http: HttpFetch = fetch,
): Promise<Profile> {
  return withProviderErrorsAsync(() => sharedFetchInstagramProfile(token, http));
}

export async function fetchMetaPages(
  token: string,
  http: HttpFetch = fetch,
): Promise<MetaPageAccount[]> {
  return withProviderErrorsAsync(() => sharedFetchMetaPages(token, http));
}

export async function fetchPageInstagramAccount(
  token: string,
  id: string,
  http: HttpFetch = fetch,
): Promise<Profile | null> {
  return withProviderErrorsAsync(() => sharedFetchPageInstagramAccount(token, id, http));
}

export async function subscribeInstagramWebhooks(
  token: string,
  id: string,
  http: HttpFetch = fetch,
): Promise<void> {
  return withProviderErrorsAsync(() => sharedSubscribeInstagramWebhooks(token, id, http));
}

export async function subscribeMetaPageWebhooks(
  token: string,
  id: string,
  http: HttpFetch = fetch,
): Promise<void> {
  return withProviderErrorsAsync(() => sharedSubscribeMetaPageWebhooks(token, id, http));
}

async function subscribeApp(
  config: CoreConfig,
  instagram: boolean,
  http: HttpFetch,
): Promise<void> {
  const id = requiredEnv(config, "AUTH_META_APP_ID");
  const secret = requiredEnv(config, "AUTH_META_APP_SECRET");
  const verify =
    config.rawEnv.META_WEBHOOK_VERIFY_TOKEN ??
    config.rawEnv.AUTH_META_WEBHOOK_VERIFY_TOKEN;
  if (verify === undefined) {
    throw new ApiError(
      500,
      "internal_error",
      "META_WEBHOOK_VERIFY_TOKEN or AUTH_META_WEBHOOK_VERIFY_TOKEN is required",
    );
  }
  await withProviderErrorsAsync(() =>
    sharedSubscribeMetaAppWebhooks(
      {
        appId: id,
        appSecret: secret,
        callbackUrl: `${socialAppUrl(config)}/api/webhooks/meta`,
        verifyToken: verify,
        instagram,
      },
      http,
    ),
  );
  if (instagram) instagramConfigured = true;
  else pageConfigured = true;
}

export const subscribeMetaPageAppWebhooks = (
  config: CoreConfig,
  http: HttpFetch = fetch,
) => subscribeApp(config, false, http);

export const subscribeMetaInstagramAppWebhooks = (
  config: CoreConfig,
  http: HttpFetch = fetch,
) => subscribeApp(config, true, http);

async function ensureApp(
  pool: Pool,
  orgId: string,
  config: CoreConfig,
  instagram: boolean,
  http: HttpFetch,
): Promise<boolean> {
  if (instagram ? instagramConfigured : pageConfigured) return false;
  const platform = instagram ? "INSTAGRAM" : "FACEBOOK";
  const exists = (
    await pool.query<{ exists: boolean }>(
      `SELECT EXISTS(SELECT 1 FROM "SocialChannelConnection" WHERE "orgId"=$1 AND platform=$2::"SocialPlatform" AND status='CONNECTED'::"SocialChannelStatus" AND metadata->>'provider'='meta')`,
      [orgId, platform],
    )
  ).rows[0]!.exists;
  if (!exists) return false;
  await subscribeApp(config, instagram, http);
  return true;
}

export const ensureMetaPageAppWebhooks = (
  pool: Pool,
  orgId: string,
  config: CoreConfig,
  http: HttpFetch = fetch,
) => ensureApp(pool, orgId, config, false, http);

export const ensureMetaInstagramAppWebhooks = (
  pool: Pool,
  orgId: string,
  config: CoreConfig,
  http: HttpFetch = fetch,
) => ensureApp(pool, orgId, config, true, http);

async function ensureAccount(
  pool: Pool,
  orgId: string,
  config: CoreConfig,
  instagram: boolean,
  http: HttpFetch,
): Promise<number> {
  const key = instagram
    ? "instagramWebhookSubscriptionVersion"
    : "metaWebhookSubscriptionVersion";
  const version = instagram ? 1 : 2;
  const platform = instagram ? "INSTAGRAM" : "FACEBOOK";
  const rows = (
    await pool.query<{
      id: string;
      externalAccountId: string;
      accessToken: string;
    }>(
      `SELECT id,"externalAccountId","accessToken" FROM "SocialChannelConnection" WHERE "orgId"=$1 AND platform=$2::"SocialPlatform" AND status='CONNECTED'::"SocialChannelStatus" AND "externalAccountId" IS NOT NULL AND "accessToken" IS NOT NULL ${instagram ? "AND metadata->>'authMethod'='instagram_login'" : ""} AND COALESCE(metadata->>$3,'0')<>$4`,
      [orgId, platform, key, String(version)],
    )
  ).rows;
  let count = 0;
  for (const row of rows) {
    try {
      const token = decryptSocialSecret(config, row.accessToken);
      if (instagram) await subscribeInstagramWebhooks(token, row.externalAccountId, http);
      else await subscribeMetaPageWebhooks(token, row.externalAccountId, http);
    } catch {
      continue;
    }
    await pool.query(
      `UPDATE "SocialChannelConnection" SET metadata=COALESCE(metadata,'{}'::jsonb)||jsonb_build_object($1::text,$2::int),"lastSyncedAt"=NOW(),"updatedAt"=NOW() WHERE id=$3 AND "orgId"=$4`,
      [key, version, row.id, orgId],
    );
    count++;
  }
  return count;
}

export const ensureInstagramAccountWebhookSubscriptions = (
  pool: Pool,
  orgId: string,
  config: CoreConfig,
  http: HttpFetch = fetch,
) => ensureAccount(pool, orgId, config, true, http);

export const ensureMetaPageWebhookSubscriptions = (
  pool: Pool,
  orgId: string,
  config: CoreConfig,
  http: HttpFetch = fetch,
) => ensureAccount(pool, orgId, config, false, http);

export async function refreshThreadsToken(
  config: CoreConfig,
  encrypted: string,
  http: HttpFetch = fetch,
): Promise<Tokens> {
  return withProviderErrorsAsync(() =>
    sharedRefreshThreadsToken(decryptSocialSecret(config, encrypted), http),
  );
}

export async function refreshTiktokToken(
  config: CoreConfig,
  encrypted: string,
  http: HttpFetch = fetch,
): Promise<Tokens> {
  return withProviderErrorsAsync(() =>
    sharedRefreshTiktokToken(
      {
        clientKey: requiredEnv(config, "AUTH_TIKTOK_CLIENT_KEY"),
        clientSecret: requiredEnv(config, "AUTH_TIKTOK_CLIENT_SECRET"),
        refreshToken: decryptSocialSecret(config, encrypted),
      },
      http,
    ),
  );
}

export async function saveRotatedTokens(
  pool: Pool,
  config: CoreConfig,
  id: string,
  access: string,
  refresh: string | null,
  expiresIn: number | null,
): Promise<void> {
  await pool.query(
    `UPDATE "SocialChannelConnection" SET "accessToken"=$1,"refreshToken"=COALESCE($2,"refreshToken"),metadata=COALESCE(metadata,'{}'::jsonb)||$3,"lastSyncedAt"=NOW(),"updatedAt"=NOW() WHERE id=$4`,
    [
      encryptSocialSecret(config, access),
      refresh === null ? null : encryptSocialSecret(config, refresh),
      JSON.stringify({
        expiresAt:
          expiresIn === null
            ? null
            : new Date(Date.now() + expiresIn * 1000).toISOString(),
      }),
      id,
    ],
  );
}

export function verifyThreadsSignedRequest(
  config: CoreConfig,
  signed: string,
): string {
  return withProviderErrors(() =>
    sharedVerifyThreadsSignedRequest(
      signed,
      requiredEnv(config, "AUTH_THREADS_APP_SECRET"),
    ),
  );
}

export function threadsDataDeletionStatusUrl(
  config: CoreConfig,
  confirmation: string,
): string {
  return `${socialAppUrl(config)}/api/social/oauth/threads/data-deletion/status/${encodeURIComponent(confirmation)}`;
}

export async function refreshSocialChannelIdentity(
  pool: Pool,
  orgId: string,
  config: CoreConfig,
  id: string,
  http: HttpFetch = fetch,
): Promise<SocialChannel> {
  let provider: string | null = null;
  try {
    provider =
      (
        await pool.query<{ platform: string }>(
          'SELECT platform::text AS platform FROM "SocialChannelConnection" WHERE id=$1 AND "orgId"=$2',
          [id, orgId],
        )
      ).rows[0]?.platform ?? null;
  } catch {}
  const attempt = createId();
  const start = performance.now();
  let failure: unknown;
  try {
    return await refreshIdentity(pool, orgId, config, id, http);
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    if (provider) {
      try {
        await recordProviderSyncOutcome(
          pool,
          orgId,
          id,
          provider,
          "identity_refresh",
          attempt,
          failure ? "failed" : "succeeded",
          failure instanceof ApiError
            ? providerSyncFailureClass(failure)
            : failure
              ? "internal"
              : "none",
          Math.floor(performance.now() - start),
        );
      } catch {}
    }
  }
}

async function refreshIdentity(
  pool: Pool,
  orgId: string,
  config: CoreConfig,
  id: string,
  http: HttpFetch,
): Promise<SocialChannel> {
  const channel = (
    await pool.query<{
      platform: string;
      displayName: string;
      handle: string | null;
      externalAccountId: string | null;
      accessToken: string | null;
      metadata: unknown;
    }>(
      'SELECT platform::text AS platform,"displayName",handle,"externalAccountId","accessToken",metadata FROM "SocialChannelConnection" WHERE id=$1 AND "orgId"=$2 LIMIT 1',
      [id, orgId],
    )
  ).rows[0];
  if (!channel) throw new ApiError(404, "not_found", "Channel not found");
  if (channel.accessToken === null) bad("Reconnect this account to refresh its profile image");
  if (channel.externalAccountId === null) {
    bad("This account does not have a provider identity to refresh");
  }
  const token = decryptSocialSecret(config, channel.accessToken!);
  const metadata =
    channel.metadata &&
    typeof channel.metadata === "object" &&
    !Array.isArray(channel.metadata)
      ? { ...(channel.metadata as Record<string, unknown>) }
      : {};
  const platform = channel.platform;
  let result: Profile;
  let avatar: string;
  let image: string | null | undefined;
  let accountHandle = channel.handle;
  let name = channel.displayName;
  if (platform === "FACEBOOK") {
    const raw = await fetchJson(
      buildUrl(`${META_GRAPH_BASE}/${channel.externalAccountId}`, [
        ["fields", "id,name,username,picture{url}"],
      ]),
      { headers: { Authorization: `Bearer ${token}` } },
      "Failed to load Facebook Page profile",
      http,
    );
    const page = withProviderErrors(() => sharedObject(raw)) as unknown as MetaPageAccount;
    if (typeof page.id !== "string") {
      throw new ApiError(500, "internal_error", "Failed to decode provider response");
    }
    result = { name: page.name, username: page.username };
    avatar = "pictureUrl";
    image = page.picture?.data?.url;
  } else if (platform === "INSTAGRAM") {
    if (metadata.authMethod === "instagram_login") {
      result = await fetchInstagramProfile(token, http);
    } else {
      const raw = await fetchJson(
        buildUrl(`${META_GRAPH_BASE}/${channel.externalAccountId}`, [
          ["fields", "id,username,name,profile_picture_url"],
        ]),
        { headers: { Authorization: `Bearer ${token}` } },
        "Failed to load Instagram profile",
        http,
      );
      result = withProviderErrors(() => sharedProfile(raw, true));
    }
    avatar = "profilePictureUrl";
    image = result.profile_picture_url;
  } else if (platform === "X") {
    result = await fetchXMe(token, http);
    avatar = "avatarUrl";
    image = result.profile_image_url;
  } else if (platform === "LINKEDIN") {
    result = await fetchLinkedinProfile(token, http);
    avatar = "picture";
    image = result.picture;
  } else {
    bad("This connection does not provide a profile image");
  }
  if (result!.name?.trim()) name = result!.name!;
  if (platform !== "LINKEDIN") {
    accountHandle = result!.username?.trim() ? `@${result!.username}` : null;
  }
  if (image!?.trim()) metadata[avatar!] = image;
  await pool.query(
    'UPDATE "SocialChannelConnection" SET "displayName"=$1,handle=$2,metadata=$3,"lastSyncedAt"=NOW(),"updatedAt"=NOW() WHERE id=$4 AND "orgId"=$5',
    [
      name,
      accountHandle,
      JSON.stringify(mergeChannelMetadataWithCapabilities(platform, metadata)),
      id,
      orgId,
    ],
  );
  const saved = await getSocialChannel(pool, orgId, id);
  if (!saved) {
    throw new ApiError(500, "internal_error", "Failed to load refreshed social account");
  }
  return saved;
}
