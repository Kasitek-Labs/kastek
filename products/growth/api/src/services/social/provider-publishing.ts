import {
  deletePostFromProvider as sharedDeletePostFromProvider,
  facebookPublishedMutationTarget as sharedFacebookPublishedMutationTarget,
  instagramDeleteGraphBase as sharedInstagramDeleteGraphBase,
  INSTAGRAM_GRAPH,
  LINKEDIN_POSTS,
  LINKEDIN_VERSION,
  META_GRAPH,
  providerJson as sharedProviderJson,
  providerResponse as sharedProviderResponse,
  publishPostToFacebook as sharedPublishPostToFacebook,
  publishPostToInstagram as sharedPublishPostToInstagram,
  publishPostToLinkedin as sharedPublishPostToLinkedin,
  publishPostToThreads as sharedPublishPostToThreads,
  publishPostToTiktok as sharedPublishPostToTiktok,
  publishPostToX as sharedPublishPostToX,
  readFacebookPostMessage as sharedReadFacebookPostMessage,
  resolveFacebookPostForUpdate as sharedResolveFacebookPostForUpdate,
  THREADS_GRAPH,
  TIKTOK_CREATOR,
  updateFacebookPostMessage as sharedUpdateFacebookPostMessage,
  type ProviderOptions,
  type PublishImage,
} from "@kasitek-labs/channel-providers";
import type { CoreConfig } from "../../config.js";
import { decryptSocialSecret } from "../../integrations/crypto.js";
import {
  withProviderErrors,
  withProviderErrorsAsync,
} from "../../integrations/provider-permissions.js";

export type { PublishImage, ProviderOptions };
export {
  META_GRAPH,
  INSTAGRAM_GRAPH,
  THREADS_GRAPH,
  LINKEDIN_POSTS,
  LINKEDIN_VERSION,
  TIKTOK_CREATOR,
};

export async function providerResponse(
  url: string,
  init: RequestInit,
  options: ProviderOptions = {},
): Promise<Response> {
  return withProviderErrorsAsync(() => sharedProviderResponse(url, init, options));
}

export async function providerJson(
  url: string,
  init: RequestInit,
  fallback: string,
  options: ProviderOptions = {},
): Promise<Record<string, any>> {
  return withProviderErrorsAsync(() => sharedProviderJson(url, init, fallback, options));
}

export async function publishPostToX(
  config: CoreConfig,
  encrypted: string,
  text: string,
  images: PublishImage[],
  options: ProviderOptions = {},
): Promise<[string, string]> {
  const token = decryptSocialSecret(config, encrypted);
  return withProviderErrorsAsync(() => sharedPublishPostToX(token, text, images, options));
}

export async function publishPostToFacebook(
  config: CoreConfig,
  encrypted: string,
  account: string | null,
  text: string,
  image: string | null,
  options: ProviderOptions = {},
): Promise<[string, string]> {
  const token = decryptSocialSecret(config, encrypted);
  return withProviderErrorsAsync(() =>
    sharedPublishPostToFacebook(token, account, text, image, options),
  );
}

export async function resolveFacebookPostForUpdate(
  config: CoreConfig,
  encrypted: string,
  accountId: string,
  externalId: string,
  photo: boolean,
  options: ProviderOptions = {},
): Promise<string> {
  const token = decryptSocialSecret(config, encrypted);
  return withProviderErrorsAsync(() =>
    sharedResolveFacebookPostForUpdate(token, accountId, externalId, photo, options),
  );
}

export async function readFacebookPostMessage(
  config: CoreConfig,
  encrypted: string,
  postId: string,
  options: ProviderOptions = {},
  requireNoPhoto = false,
): Promise<string> {
  const token = decryptSocialSecret(config, encrypted);
  return withProviderErrorsAsync(() =>
    sharedReadFacebookPostMessage(token, postId, options, requireNoPhoto),
  );
}

export async function updateFacebookPostMessage(
  config: CoreConfig,
  encrypted: string,
  postId: string,
  content: string,
  options: ProviderOptions = {},
  removePhoto = false,
): Promise<void> {
  const token = decryptSocialSecret(config, encrypted);
  return withProviderErrorsAsync(() =>
    sharedUpdateFacebookPostMessage(token, postId, content, options, removePhoto),
  );
}

export function facebookPublishedMutationTarget(
  externalId: string,
  metadata: unknown,
): string {
  return withProviderErrors(() =>
    sharedFacebookPublishedMutationTarget(externalId, metadata),
  );
}

export async function publishPostToThreads(
  config: CoreConfig,
  encrypted: string,
  account: string,
  text: string,
  image: string | null,
  options: ProviderOptions = {},
): Promise<[string, string]> {
  const token = decryptSocialSecret(config, encrypted);
  return withProviderErrorsAsync(() =>
    sharedPublishPostToThreads(token, account, text, image, options),
  );
}

export async function publishPostToInstagram(
  config: CoreConfig,
  encrypted: string,
  account: string | null,
  metadata: Record<string, unknown> | null,
  images: string | string[],
  caption: string,
  options: ProviderOptions = {},
): Promise<[string, string]> {
  const token = decryptSocialSecret(config, encrypted);
  return withProviderErrorsAsync(() =>
    sharedPublishPostToInstagram(token, account, metadata, images, caption, options),
  );
}

export async function publishPostToTiktok(
  token: string,
  metadata: Record<string, unknown> | null,
  text: string,
  options: ProviderOptions = {},
): Promise<[string, string]> {
  return withProviderErrorsAsync(() =>
    sharedPublishPostToTiktok(token, metadata, text, options),
  );
}

export async function publishPostToLinkedin(
  config: CoreConfig,
  encrypted: string,
  account: string | null,
  metadata: Record<string, unknown> | null,
  text: string,
  image: PublishImage | null,
  options: ProviderOptions = {},
): Promise<[string | null, string]> {
  const token = decryptSocialSecret(config, encrypted);
  return withProviderErrorsAsync(() =>
    sharedPublishPostToLinkedin(token, account, metadata, text, image, options),
  );
}

export function instagramDeleteGraphBase(
  metadata: Record<string, unknown> | null,
): string {
  return withProviderErrors(() => sharedInstagramDeleteGraphBase(metadata));
}

export async function deletePostFromProvider(
  config: CoreConfig,
  platform: string,
  encrypted: string,
  account: string | null,
  metadata: Record<string, unknown> | null,
  id: string,
  options: ProviderOptions = {},
): Promise<void> {
  const token = decryptSocialSecret(config, encrypted);
  return withProviderErrorsAsync(() =>
    sharedDeletePostFromProvider(platform, token, account, metadata, id, options),
  );
}
