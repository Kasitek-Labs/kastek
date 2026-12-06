import type { Pool } from "pg";
import { createId } from "@paralleldrive/cuid2";
import {
  blueskyClientMetadata,
  blueskyScopeForRequest as sharedBlueskyScopeForRequest,
  completeBlueskyAuthorization,
  createBlueskyAuthorizationState,
  createBlueskyPost,
  deleteBlueskyPost,
  didDocumentUrl as sharedDidDocumentUrl,
  dpopProof as sharedDpopProof,
  isPublicIp as sharedIsPublicIp,
  normalizeHandle as sharedNormalizeHandle,
  refreshBlueskySession,
  startBlueskyAuthorization,
  validatePublicHttps as sharedValidatePublicHttps,
  validatePublicNetworkUrl as sharedValidatePublicNetworkUrl,
  verifyPublicClientMetadata as sharedVerifyPublicClientMetadata,
  type BlueskyOAuthCredentials,
  type BlueskyPostImage,
  type BlueskyRefreshedSession,
  type BlueskyTransport,
} from "@kasitek-labs/channel-providers";
import type { CoreConfig } from "../config.js";
import { ApiError } from "../error.js";
import { encryptSocialSecret, decryptSocialSecret } from "./crypto.js";
import { withProviderErrors, withProviderErrorsAsync } from "./provider-permissions.js";

export type { BlueskyPostImage, BlueskyTransport };
export type RefreshedSession = BlueskyRefreshedSession;

export interface CompletedAuthorization {
  userId: string;
  orgId: string;
  did: string;
  handle: string;
  accessToken: string;
  refreshToken: string;
  pdsUrl: string;
  authorizationUrl: string;
  dpopPrivateKey: string;
  authorizationNonce: string | null;
  expiresIn: number | null;
  scope: string | null;
}

interface AuthorizationRow {
  state: string;
  userId: string;
  orgId: string;
  handle: string | null;
  expectedDid: string;
  pdsUrl: string;
  authorizationUrl: string;
  codeVerifier: string;
  dpopPrivateKey: string;
  dpopNonce: string | null;
}

const bad = (message: string): never => {
  throw new ApiError(400, "bad_request", message);
};

const appUrl = (config: CoreConfig) => config.publicApiUrl.replace(/\/+$/, "");

export const clientId = (config: CoreConfig) =>
  `${appUrl(config)}/api/social/oauth/bluesky/client-metadata`;

export const callbackUrl = (config: CoreConfig) =>
  `${appUrl(config)}/api/social/oauth/bluesky/callback`;

function blueskyCredentials(config: CoreConfig): BlueskyOAuthCredentials {
  const privateKey = config.rawEnv.AUTH_BLUESKY_OAUTH_CLIENT_PRIVATE_KEY;
  if (privateKey === undefined) {
    throw new ApiError(
      500,
      "internal_error",
      "AUTH_BLUESKY_OAUTH_CLIENT_PRIVATE_KEY is required",
    );
  }
  return {
    clientId: clientId(config),
    redirectUri: callbackUrl(config),
    clientUri: appUrl(config),
    clientName: "KasiTek",
    clientPrivateKey: privateKey,
    clientKeyId: config.rawEnv.AUTH_BLUESKY_OAUTH_CLIENT_KEY_ID ?? "kasitek-bluesky-oauth-1",
  };
}

export const normalizeHandle = sharedNormalizeHandle;
export const isPublicIp = sharedIsPublicIp;
export const didDocumentUrl = (did: string) =>
  withProviderErrors(() => sharedDidDocumentUrl(did));
export const validatePublicHttps = (value: string, label: string) =>
  withProviderErrors(() => sharedValidatePublicHttps(value, label));
export const validatePublicNetworkUrl = (
  value: string,
  label: string,
  transport?: BlueskyTransport,
) => withProviderErrorsAsync(() => sharedValidatePublicNetworkUrl(value, label, transport));

export const dpopProof = (
  encoded: string,
  method: string,
  url: string,
  nonce: string | null,
  accessToken: string | null,
) => withProviderErrors(() => sharedDpopProof(encoded, method, url, nonce, accessToken));

export function clientMetadata(config: CoreConfig): Record<string, unknown> {
  return withProviderErrors(() => blueskyClientMetadata(blueskyCredentials(config)));
}

export async function verifyPublicClientMetadata(
  config: CoreConfig,
  transport?: BlueskyTransport,
): Promise<void> {
  return withProviderErrorsAsync(() =>
    sharedVerifyPublicClientMetadata(blueskyCredentials(config), transport),
  );
}

export function blueskyScopeForRequest(requested: string[]): string {
  return sharedBlueskyScopeForRequest(requested);
}

export const createAuthorizationState = createBlueskyAuthorizationState;

export async function start(
  pool: Pool,
  config: CoreConfig,
  userId: string,
  orgId: string,
  handle: string,
  transport?: BlueskyTransport,
): Promise<string> {
  return startWithState(pool, config, userId, orgId, handle, null, [], transport);
}

export async function startWithState(
  pool: Pool,
  config: CoreConfig,
  userId: string,
  orgId: string,
  input: string,
  stateOverride: string | null,
  requested: string[],
  transport?: BlueskyTransport,
): Promise<string> {
  const started = await withProviderErrorsAsync(() =>
    startBlueskyAuthorization(
      blueskyCredentials(config),
      input,
      stateOverride,
      requested,
      transport,
    ),
  );
  await pool.query(
    `DELETE FROM "SocialOAuthAuthorization" WHERE provider='BLUESKY' AND "expiresAt"<NOW()`,
  );
  await pool.query(
    `INSERT INTO "SocialOAuthAuthorization" (id,provider,state,"userId","orgId",handle,"expectedDid","pdsUrl","authorizationUrl","codeVerifier","dpopPrivateKey","dpopNonce","createdAt","expiresAt") VALUES ($1,'BLUESKY',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,NOW(),$12)`,
    [
      createId(),
      started.state,
      userId,
      orgId,
      started.handle,
      started.expectedDid,
      started.pdsUrl,
      started.authorizationUrl,
      encryptSocialSecret(config, started.codeVerifier),
      encryptSocialSecret(config, started.dpopPrivateKey),
      started.dpopNonce,
      new Date(Date.now() + 600000),
    ],
  );
  return started.authorizeUrl;
}

export async function complete(
  pool: Pool,
  config: CoreConfig,
  state: string,
  code: string,
  issuer: string,
  transport?: BlueskyTransport,
): Promise<CompletedAuthorization> {
  const row = (
    await pool.query<AuthorizationRow>(
      `SELECT state,"userId","orgId",handle,"expectedDid","pdsUrl","authorizationUrl","codeVerifier","dpopPrivateKey","dpopNonce" FROM "SocialOAuthAuthorization" WHERE provider='BLUESKY' AND state=$1 AND "expiresAt">NOW() LIMIT 1`,
      [state],
    )
  ).rows[0];
  if (!row) bad("Invalid or expired Bluesky OAuth state");
  const dpopKey = decryptSocialSecret(config, row!.dpopPrivateKey);
  const verifier = decryptSocialSecret(config, row!.codeVerifier);
  const completed = await withProviderErrorsAsync(() =>
    completeBlueskyAuthorization(
      blueskyCredentials(config),
      {
        code,
        issuer,
        expectedDid: row!.expectedDid,
        pdsUrl: row!.pdsUrl,
        authorizationUrl: row!.authorizationUrl,
        codeVerifier: verifier,
        dpopPrivateKey: dpopKey,
        dpopNonce: row!.dpopNonce,
      },
      transport,
    ),
  );
  await pool.query('DELETE FROM "SocialOAuthAuthorization" WHERE state=$1', [row!.state]);
  return {
    userId: row!.userId,
    orgId: row!.orgId,
    did: completed.did,
    handle: row!.handle ?? "Bluesky account",
    accessToken: completed.accessToken,
    refreshToken: completed.refreshToken,
    pdsUrl: row!.pdsUrl,
    authorizationUrl: row!.authorizationUrl,
    dpopPrivateKey: dpopKey,
    authorizationNonce: completed.authorizationNonce,
    expiresIn: completed.expiresIn,
    scope: completed.scope,
  };
}

export async function refresh(
  config: CoreConfig,
  refreshToken: string,
  authorizationUrl: string,
  key: string,
  nonce: string | null,
  transport?: BlueskyTransport,
): Promise<RefreshedSession> {
  return withProviderErrorsAsync(() =>
    refreshBlueskySession(
      blueskyCredentials(config),
      refreshToken,
      authorizationUrl,
      key,
      nonce,
      transport,
    ),
  );
}

export async function createPost(
  pdsUrl: string,
  did: string,
  text: string,
  images: BlueskyPostImage[],
  token: string,
  key: string,
  nonce: string | null,
  transport?: BlueskyTransport,
): Promise<[string, string | null]> {
  return withProviderErrorsAsync(() =>
    createBlueskyPost(pdsUrl, did, text, images, token, key, nonce, transport),
  );
}

export async function deletePost(
  pdsUrl: string,
  did: string,
  uri: string,
  token: string,
  key: string,
  nonce: string | null,
  transport?: BlueskyTransport,
): Promise<string | null> {
  return withProviderErrorsAsync(() =>
    deleteBlueskyPost(pdsUrl, did, uri, token, key, nonce, transport),
  );
}
