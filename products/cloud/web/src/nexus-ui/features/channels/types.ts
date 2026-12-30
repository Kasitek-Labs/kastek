/** Typed surface for Agent Server channel management responses. */

export type ChannelKind = "website" | "whatsapp" | "facebook" | "instagram" | "telegram";
export type ImplementedChannelKind = ChannelKind;
export type MessagingChannelKind = "whatsapp" | "facebook" | "instagram" | "telegram";
export type ChannelStatus = "active" | "paused";

export type ChannelReadinessReason =
  | "AGENT_NOT_DEPLOYED"
  | "CHANNEL_PAUSED"
  | "MISSING_CREDENTIALS"
  | "MISSING_ORIGINS"
  | "PUBLIC_URL_UNSET";

export interface ChannelReadiness {
  ready: boolean;
  reason: ChannelReadinessReason | null;
  credentialsConfigured: boolean;
  lastEventAt: string | null;
}

export interface WebsiteAppearance {
  accent: string;
  title: string;
  subtitle: string;
  theme: "light" | "dark";
  greeting: string;
  launcherLabel: string;
  position: "bottom-right" | "bottom-left";
  quickReplies: string[];
  avatarUrl: string;
  launcherSize: number;
  windowWidth: number;
  windowHeight: number;
  borderRadius: number;
  launcherOffset: number;
  showBranding: boolean;
}

export interface ChannelUsageLimits {
  requestsPerMinutePerIp: number;
  requestsPerMinutePerKey: number;
  maxVisitorMessagesPerConversation: number;
  maxMessageChars: number;
  maxConcurrentRuns: number;
  monthlySpendCapUsd: number | null;
}

export interface ChannelUsageLimitBound {
  min: number;
  max: number;
  default: number | null;
  nullable?: boolean;
}

export interface ChannelCapabilities {
  inboundText: boolean;
  inboundAttachments: string[];
  outboundText: boolean;
  outboundAttachments: string[];
  receipts: string[];
  templates: boolean;
  callbacks: boolean;
}

export interface MessagingCredentialField {
  key: string;
  label: string;
  required: boolean;
  secret: boolean;
  aliases?: string[];
}

export type MessagingRoutingConfig =
  | { kind: "whatsapp"; phoneNumberId: string; apiVersion?: string }
  | { kind: "facebook"; pageId: string; mode?: "meta"; apiVersion?: string }
  | {
      kind: "instagram";
      accountId: string;
      mode?: "meta" | "instagram_login";
      pageId?: string;
      apiVersion?: string;
    }
  | { kind: "telegram"; botId: string };

export interface ChannelCatalogueEntry {
  kind: ImplementedChannelKind;
  name: string;
  label: string;
  description: string;
  implemented: true;
  setup: string;
  assetLabel: string;
  requiresCredentials: boolean;
  requiresOrigins: boolean;
  supportsAppearance: boolean;
  capabilities: ChannelCapabilities;
  restrictions: string[];
  configurableLimits: Record<keyof ChannelUsageLimits, ChannelUsageLimitBound>;
  credentialFields: MessagingCredentialField[];
  requiresRouting: boolean;
}

export interface ChannelMetaOAuthStatus {
  configured: boolean;
  source: "workspace" | "deployment" | "none";
  appId: string | null;
  embeddedSignupConfigId: string | null;
  embeddedSignupReady: boolean;
  oauthReady?: boolean;
  oauthCallbackUrl?: string | null;
  webhookUrl: string | null;
}

export interface MetaChannelOAuthStartResult {
  state: string;
  authorizationUrl: string;
  kind: "facebook" | "instagram";
  expiresAt: string;
}

export interface MetaChannelOAuthAsset {
  assetId: string;
  pageId: string;
  name: string;
  subtitle?: string | null;
  alreadyConnected: boolean;
}

export interface MetaChannelOAuthSession {
  state: string;
  kind: "facebook" | "instagram";
  agentId: string;
  status: "pending" | "ready" | "completed" | "failed";
  assets: MetaChannelOAuthAsset[];
  errorMessage: string | null;
  expiresAt: string;
}

export interface ChannelCatalogue {
  kinds: ChannelCatalogueEntry[];
  defaultWebsiteAppearance: WebsiteAppearance;
  defaultAppearance: WebsiteAppearance;
  defaultLimits: ChannelUsageLimits;
  limits: {
    defaults: ChannelUsageLimits;
    bounds: Record<keyof ChannelUsageLimits, ChannelUsageLimitBound>;
  };
  allowedOrigins: {
    max: number;
    exactOnly: true;
    schemes: string[];
  };
  oauthApps?: {
    meta: ChannelMetaOAuthStatus;
  };
}

export interface ChannelConfig {
  appearance?: WebsiteAppearance;
  allowedOrigins: string[];
  limits: ChannelUsageLimits;
  routing?: MessagingRoutingConfig;
}

export interface AgentChannel {
  id: string;
  tenantId: string;
  projectId: string | null;
  environmentId: string | null;
  agentId: string;
  agentName?: string;
  kind: ChannelKind;
  name: string;
  status: ChannelStatus;
  publicKey: string;
  revision: number;
  config: ChannelConfig;
  oauthAppSource?: "deployment" | "workspace" | null;
  credentialsConfigured: boolean;
  webhookSecretConfigured: boolean;
  /** Masked hints for stored credentials; raw values never reach the client. */
  credentialHints: Record<string, string>;
  lastEventAt: string | null;
  readiness: ChannelReadiness;
  scriptUrl?: string;
  embedSnippet?: string;
  webhookUrl?: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface ChannelCreateInput {
  kind: ImplementedChannelKind;
  name?: string;
  status?: ChannelStatus;
  appearance?: WebsiteAppearance;
  allowedOrigins?: string[];
  limits?: ChannelUsageLimits;
  routing?: MessagingRoutingConfig;
  credentials?: Record<string, string>;
}

export interface ChannelUpdateInput {
  name?: string;
  status?: ChannelStatus;
  appearance?: WebsiteAppearance;
  allowedOrigins?: string[];
  limits?: ChannelUsageLimits;
  routing?: MessagingRoutingConfig;
  credentials?: Record<string, string | null> | null;
  rotateWebhookSecret?: boolean;
}

export interface ChannelCreateResult {
  channel: AgentChannel;
  /** Present only when the server generated a new verify token. Never persisted. */
  webhookVerifyToken?: string;
}

export interface ChannelWebhookSecretRotation {
  channel: AgentChannel;
  /** Present only in the rotation response. Never persisted. */
  webhookVerifyToken: string;
}

export interface ChannelFieldError {
  fieldPath: string;
  message: string;
}

export interface DeleteChannelResponse {
  id: string;
  deleted: true;
}
