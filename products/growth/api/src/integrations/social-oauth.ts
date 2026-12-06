import {
  buildInstagramAuthorizeUrl as sharedBuildInstagramAuthorizeUrl,
  buildLinkedinAuthorizeUrl as sharedBuildLinkedinAuthorizeUrl,
  buildMetaAuthorizeUrl as sharedBuildMetaAuthorizeUrl,
  buildThreadsAuthorizeUrl as sharedBuildThreadsAuthorizeUrl,
  buildTiktokAuthorizeUrl as sharedBuildTiktokAuthorizeUrl,
  buildUrl,
  buildXAuthorizeUrl as sharedBuildXAuthorizeUrl,
  createOpaqueOAuthState,
  createPKCEOAuthState,
  threadsScopesForRequest as sharedThreadsScopesForRequest,
  tiktokScopesForRequest as sharedTiktokScopesForRequest,
} from "@kasitek-labs/channel-providers";
import type { CoreConfig } from "../config.js";
import { ApiError } from "../error.js";

export { buildUrl };

export function socialAppUrl(config: CoreConfig): string {
  return config.publicApiUrl.replace(/\/+$/, "");
}

export function requiredEnv(config: CoreConfig, name: string): string {
  const value = config.rawEnv[name];
  if (value === undefined) {
    throw new ApiError(500, "internal_error", `${name} is required`);
  }
  return value;
}

export function instagramAppId(config: CoreConfig): string {
  try {
    return requiredEnv(config, "AUTH_INSTAGRAM_APP_ID");
  } catch {
    throw new ApiError(
      500,
      "internal_error",
      "AUTH_INSTAGRAM_APP_ID is required for direct Instagram Login; use the Instagram App ID from the Instagram API setup, not the Meta App ID",
    );
  }
}

export function instagramAppSecret(config: CoreConfig): string {
  try {
    return requiredEnv(config, "AUTH_INSTAGRAM_APP_SECRET");
  } catch {
    throw new ApiError(
      500,
      "internal_error",
      "AUTH_INSTAGRAM_APP_SECRET is required for direct Instagram Login",
    );
  }
}

export function createXOAuthState() {
  return createPKCEOAuthState();
}

export const createLinkedinOAuthState = () => createOpaqueOAuthState();
export const createMetaOAuthState = createLinkedinOAuthState;
export const createInstagramOAuthState = createLinkedinOAuthState;
export const createThreadsOAuthState = createLinkedinOAuthState;
export const createTiktokOAuthState = createLinkedinOAuthState;

export function linkedinOrganizationScopesConfigured(config: CoreConfig): boolean {
  return (config.rawEnv.AUTH_LINKEDIN_SCOPES ?? "")
    .split(/\s+/)
    .some((v) => ["r_organization_admin", "w_organization_social"].includes(v));
}

export function threadsScopesForRequest(
  config: CoreConfig,
  requested: string[],
): string[] {
  return sharedThreadsScopesForRequest(requested, config.rawEnv.AUTH_THREADS_SCOPES ?? null);
}

export function tiktokScopesForRequest(requested: string[]): string[] {
  return sharedTiktokScopesForRequest(requested);
}

export function buildXAuthorizeUrl(
  config: CoreConfig,
  state: string,
  challenge: string,
  requested: string[] = [],
): string {
  return sharedBuildXAuthorizeUrl({
    clientId: requiredEnv(config, "AUTH_X_CLIENT_ID"),
    redirectUri: `${socialAppUrl(config)}/api/social/oauth/x/callback`,
    state,
    codeChallenge: challenge,
    requestedCapabilities: requested,
    fallbackScopes: config.rawEnv.AUTH_X_SCOPES ?? null,
  });
}

export function buildThreadsAuthorizeUrl(
  config: CoreConfig,
  state: string,
  requested: string[] = [],
): string {
  return sharedBuildThreadsAuthorizeUrl({
    appId: requiredEnv(config, "AUTH_THREADS_APP_ID"),
    redirectUri: `${socialAppUrl(config)}/api/social/oauth/threads/callback`,
    state,
    requestedCapabilities: requested,
    fallbackScopes: config.rawEnv.AUTH_THREADS_SCOPES ?? null,
  });
}

export function buildTiktokAuthorizeUrl(
  config: CoreConfig,
  state: string,
  requested: string[] = [],
): string {
  return sharedBuildTiktokAuthorizeUrl({
    clientKey: requiredEnv(config, "AUTH_TIKTOK_CLIENT_KEY"),
    redirectUri: `${socialAppUrl(config)}/api/social/oauth/tiktok/callback`,
    state,
    requestedCapabilities: requested,
  });
}

export function buildLinkedinAuthorizeUrl(
  config: CoreConfig,
  state: string,
  requested: string[] = [],
  organization = false,
): string {
  return sharedBuildLinkedinAuthorizeUrl({
    clientId: requiredEnv(config, "AUTH_LINKEDIN_CLIENT_ID"),
    redirectUri: `${socialAppUrl(config)}/api/social/oauth/linkedin/callback`,
    state,
    requestedCapabilities: requested,
    organization,
    configuredScopes: config.rawEnv.AUTH_LINKEDIN_SCOPES ?? null,
  });
}

export function buildMetaAuthorizeUrl(
  config: CoreConfig,
  state: string,
  target = "facebook",
  requested: string[] = [],
): string {
  return sharedBuildMetaAuthorizeUrl({
    appId: requiredEnv(config, "AUTH_META_APP_ID"),
    redirectUri: `${socialAppUrl(config)}/api/social/oauth/meta/callback`,
    state,
    target,
    requestedCapabilities: requested,
    fallbackScopes: config.rawEnv.AUTH_META_SCOPES ?? null,
  });
}

export function buildInstagramAuthorizeUrl(
  config: CoreConfig,
  state: string,
  requested: string[] = [],
): string {
  return sharedBuildInstagramAuthorizeUrl({
    appId: instagramAppId(config),
    redirectUri: `${socialAppUrl(config)}/api/social/oauth/instagram/callback`,
    state,
    requestedCapabilities: requested,
    fallbackScopes: config.rawEnv.AUTH_INSTAGRAM_SCOPES ?? null,
  });
}
