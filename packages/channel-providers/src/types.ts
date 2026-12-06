export class ChannelProviderError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ChannelProviderError";
  }
}

export type HttpFetch = typeof fetch;

export interface ProviderOptions {
  fetch?: HttpFetch;
  sleep?: (milliseconds: number) => Promise<void>;
}

export interface PublishImage {
  bytes: Buffer;
  mime_type: string;
  alt_text: string;
}

export interface Tokens {
  access_token?: string | null;
  refresh_token?: string | null;
  expires_in?: number | null;
  scope?: string | null;
  token_type?: string | null;
  permissions?: string[] | null;
  open_id?: string | null;
  refresh_expires_in?: number | null;
}

export interface Profile {
  id?: string | null;
  user_id?: unknown;
  username?: string | null;
  name?: string | null;
  profile_picture_url?: string | null;
  account_type?: string | null;
  followers_count?: number | null;
  follows_count?: number | null;
  media_count?: number | null;
  threads_profile_picture_url?: string | null;
  profile_image_url?: string | null;
  sub?: string | null;
  picture?: string | null;
  email?: string | null;
  open_id?: string | null;
  display_name?: string | null;
  avatar_url?: string | null;
}

export interface LinkedInPage {
  id: string;
  name: string;
  urn: string;
  role: string | null;
  vanity_name?: string | null;
}

export interface MetaPageAccount {
  id: string;
  name?: string | null;
  username?: string | null;
  access_token?: string | null;
  tasks?: string[] | null;
  picture?: {
    data?: {
      url?: string | null;
    } | null;
  } | null;
  connected_instagram_account?: Profile | null;
  instagram_business_account?: Profile | null;
}

export interface ProviderOAuthAppCredentials {
  clientId: string;
  clientSecret?: string | null;
  redirectUri: string;
  scopes?: string[];
  extra?: Record<string, unknown>;
}

export interface BlueskyOAuthCredentials {
  clientId: string;
  redirectUri: string;
  clientUri?: string;
  clientName?: string;
  clientPrivateKey: string;
  clientKeyId?: string;
}

export interface InsightReading {
  value: bigint | null;
  availability: string;
  providerMetricKey: string | null;
}

export type Metadata = Record<string, unknown> | null;
