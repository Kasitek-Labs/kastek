/** Typed surface for Agent Server Phase 1 channel management responses. */

export type ChannelKind = "website" | "whatsapp" | "facebook" | "instagram" | "telegram";
export type ImplementedChannelKind = "website";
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
}

export interface ChannelConfig {
  appearance?: WebsiteAppearance;
  allowedOrigins: string[];
  limits: ChannelUsageLimits;
}

export interface AgentChannel {
  id: string;
  tenantId: string;
  projectId: string | null;
  environmentId: string | null;
  agentId: string;
  kind: ChannelKind;
  name: string;
  status: ChannelStatus;
  publicKey: string;
  revision: number;
  config: ChannelConfig;
  credentialsConfigured: boolean;
  webhookSecretConfigured: boolean;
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
}

export interface ChannelUpdateInput {
  name?: string;
  status?: ChannelStatus;
  appearance?: WebsiteAppearance;
  allowedOrigins?: string[];
  limits?: ChannelUsageLimits;
}

export interface ChannelFieldError {
  fieldPath: string;
  message: string;
}

export interface DeleteChannelResponse {
  id: string;
  deleted: true;
}
