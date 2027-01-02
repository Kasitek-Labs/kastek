import { ApiError, apiV1, errorMessage } from "../api";

export function conversationErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 404) {
      return "Conversations are not available on this Agent Server. Upgrade the server to a version that supports conversations.";
    }
  }
  return errorMessage(error);
}

export type ConversationChannelKind = "website" | "whatsapp" | "facebook" | "instagram" | "telegram";
export type ConversationStatus = "active" | "paused_handoff";
export type ConversationRangePreset = "24h" | "7d" | "30d";
export type ConversationReviewFilter = "" | "reviewed" | "needs_review";
export type ConversationArchivedFilter = "active" | "archived" | "all";

export interface ConversationFilterState {
  agentId: string;
  channelKind: "" | ConversationChannelKind;
  channelId: string;
  range: ConversationRangePreset;
  status: "" | ConversationStatus;
  deliveryFailed: boolean;
  awaitingResponse: boolean;
  unanswered: boolean;
  flagged: boolean;
  review: ConversationReviewFilter;
  archived: ConversationArchivedFilter;
  search: string;
}

export interface ConversationCapabilities {
  canRead: boolean;
  canManage: boolean;
  canInspectRuns: boolean;
  canFlag: boolean;
  canReview: boolean;
  canArchive: boolean;
  canRestore: boolean;
}

export interface ConversationSummary {
  id: string;
  agentId: string;
  agentName: string;
  channelId: string;
  channelKind: ConversationChannelKind;
  channelName: string;
  participantLabel: string;
  lastMessagePreview: string | null;
  lastMessageRole: "user" | "assistant" | null;
  lastActivityAt: string;
  lastMessageAt: string | null;
  lastCustomerMessageAt: string | null;
  createdAt: string;
  messageCount: number;
  status: ConversationStatus;
  awaitingResponse: boolean;
  unanswered: boolean;
  flagged: boolean;
  flaggedAt: string | null;
  flaggedBy: string | null;
  reviewed: boolean;
  reviewedAt: string | null;
  reviewedBy: string | null;
  needsReview: boolean;
  archived: boolean;
  archivedAt: string | null;
  archivedBy: string | null;
  failedDeliveryCount: number;
  hasFailedDelivery: boolean;
}

export interface ConversationCostSummary {
  recordedUsd: number | null;
  complete: boolean;
  runCount: number;
  runsWithCost: number;
  periodLabel: string;
}

export interface ConversationDetail extends ConversationSummary {
  sessionId: string;
  firstCustomerMessageAt: string | null;
  latestRunId: string | null;
  cost: ConversationCostSummary;
  capabilities: ConversationCapabilities;
}

export interface ConversationListResult {
  conversations: ConversationSummary[];
  nextCursor: string | null;
  range: { from: string; to: string };
  evaluatedAt: string;
  unansweredThresholdMs: number;
  capabilities: ConversationCapabilities;
}

export interface ConversationAttachment {
  kind: "image" | "audio" | "video" | "document" | "unknown";
  mimeType: string | null;
  fileName: string | null;
  url: string | null;
  supported: boolean;
}

export type ConversationDeliveryStatus =
  | "generated"
  | "pending"
  | "sent"
  | "delivered"
  | "read"
  | "failed"
  | "partial"
  | "unknown";

export interface ConversationMessageDelivery {
  status: ConversationDeliveryStatus;
  evidence: "transcript" | "delivery_events" | "run_state" | "none";
  attempts: number;
  sentAt: string | null;
  deliveredAt: string | null;
  readAt: string | null;
  failedAt: string | null;
  errorCode: string | null;
}

export interface ConversationMessage {
  id: string;
  sequence: number;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  runId: string | null;
  agentVersion: number | null;
  versionSource: string | null;
  attachments: ConversationAttachment[];
  delivery: ConversationMessageDelivery | null;
}

export interface ConversationMessagesResult {
  messages: ConversationMessage[];
  hasMore: boolean;
  nextCursor: string | null;
  capabilities: ConversationCapabilities;
}

export interface ConversationAnalytics {
  range: { from: string; to: string; timezone: "UTC"; groupBy: "day" | "hour" };
  evaluatedAt: string;
  unansweredThresholdMs: number;
  capabilities: ConversationCapabilities;
  filters: Record<string, unknown>;
  metrics: {
    conversations: number;
    newConversations: number;
    messages: { total: number; inbound: number; outbound: number };
    knownChannelParticipants: number;
    medianFirstResponseMs: number | null;
    firstResponseSamples: number;
    awaitingResponse: number;
    unanswered: number;
    failedDeliveries: number;
    flagged: number;
    needsReview: number;
    cost: {
      recordedUsd: number | null;
      averageUsd: number | null;
      applicableConversations: number;
      conversationsWithCost: number;
      runsInWindow: number;
      runsWithCostRecords: number;
      complete: boolean;
      windowLabel: string;
    };
  };
  trend: Array<{ bucketStart: string; newConversations: number; messages: number }>;
  channels: Array<{
    channelKind: ConversationChannelKind;
    conversations: number;
    messages: number;
    awaitingResponse: number;
    unanswered: number;
  }>;
  agents: Array<{
    agentId: string;
    agentName: string;
    conversations: number;
    messages: number;
    awaitingResponse: number;
    unanswered: number;
    failedDeliveries: number;
  }>;
  busyPeriods: {
    timezone: "UTC";
    byWeekday: Array<{ weekday: number; messages: number }>;
    byHour: Array<{ hour: number; messages: number }>;
  };
  attentionConversations: ConversationSummary[];
  coverage: {
    firstResponse: { samples: number; unavailableReason: string | null };
    cost: { complete: boolean; note: string };
    receipts: string;
  };
}

export interface ConversationMutationResult {
  flagged: boolean;
  flaggedAt: string | null;
  flaggedBy: string | null;
  reviewed: boolean;
  reviewedAt: string | null;
  reviewedBy: string | null;
  reviewedThroughMessageId: string | null;
  reviewedThroughSequence: number | null;
  needsReview: boolean;
  archived: boolean;
  archivedAt: string | null;
  archivedBy: string | null;
}

export const EMPTY_CONVERSATION_FILTERS: ConversationFilterState = {
  agentId: "",
  channelKind: "",
  channelId: "",
  range: "7d",
  status: "",
  deliveryFailed: false,
  awaitingResponse: false,
  unanswered: false,
  flagged: false,
  review: "",
  archived: "active",
  search: "",
};

const RANGE_MS: Record<ConversationRangePreset, number> = {
  "24h": 86_400_000,
  "7d": 7 * 86_400_000,
  "30d": 30 * 86_400_000,
};

export function conversationRangeWindow(
  preset: ConversationRangePreset,
  now: Date = new Date(),
): { from: string; to: string } {
  return {
    from: new Date(now.getTime() - RANGE_MS[preset]).toISOString(),
    to: now.toISOString(),
  };
}

export function parseConversationFilters(
  search: URLSearchParams,
  options: { fixedAgentId?: string; defaultArchived?: ConversationArchivedFilter } = {},
): ConversationFilterState {
  const rangeRaw = search.get("range");
  const range: ConversationRangePreset =
    rangeRaw === "24h" || rangeRaw === "30d" || rangeRaw === "7d" ? rangeRaw : "7d";
  const channelRaw = search.get("channel");
  const channelKind: ConversationFilterState["channelKind"] =
    channelRaw === "website" ||
    channelRaw === "whatsapp" ||
    channelRaw === "facebook" ||
    channelRaw === "instagram" ||
    channelRaw === "telegram"
      ? channelRaw
      : "";
  const statusRaw = search.get("status");
  const status: ConversationFilterState["status"] =
    statusRaw === "active" || statusRaw === "paused_handoff" ? statusRaw : "";
  const reviewRaw = search.get("review");
  const review: ConversationReviewFilter =
    reviewRaw === "reviewed" || reviewRaw === "needs_review" ? reviewRaw : "";
  const archivedRaw = search.get("archived");
  const archived: ConversationArchivedFilter =
    archivedRaw === "archived" || archivedRaw === "all"
      ? archivedRaw
      : archivedRaw === "active"
        ? "active"
        : (options.defaultArchived ?? "active");
  const flag = (key: string) => search.get(key) === "1" || search.get(key) === "true";
  return {
    agentId: options.fixedAgentId ?? search.get("agentId") ?? "",
    channelKind,
    channelId: search.get("channelId") ?? "",
    range,
    status,
    deliveryFailed: flag("deliveryFailed"),
    awaitingResponse: flag("awaiting"),
    unanswered: flag("unanswered"),
    flagged: flag("flagged"),
    review,
    archived,
    search: (search.get("q") ?? "").slice(0, 200),
  };
}

export function conversationFilterQuery(
  filters: ConversationFilterState,
  options: { fixedAgentId?: string; tab?: string; conversationId?: string; includeArchived?: boolean } = {},
): string {
  const params = new URLSearchParams();
  if (options.tab) params.set("tab", options.tab);
  if (options.conversationId) params.set("thread", options.conversationId);
  const agentId = options.fixedAgentId ?? filters.agentId;
  if (!options.fixedAgentId && agentId) params.set("agentId", agentId);
  if (filters.channelKind) params.set("channel", filters.channelKind);
  if (filters.channelId) params.set("channelId", filters.channelId);
  if (filters.range !== "7d") params.set("range", filters.range);
  if (filters.status) params.set("status", filters.status);
  if (filters.deliveryFailed) params.set("deliveryFailed", "1");
  if (filters.awaitingResponse) params.set("awaiting", "1");
  if (filters.unanswered) params.set("unanswered", "1");
  if (filters.flagged) params.set("flagged", "1");
  if (filters.review) params.set("review", filters.review);
  if (options.includeArchived || filters.archived !== "active") params.set("archived", filters.archived);
  if (filters.search.trim()) params.set("q", filters.search.trim());
  const query = params.toString();
  return query ? `?${query}` : "";
}

export interface ConversationRequestOptions {
  signal?: AbortSignal;
  now?: Date;
  limit?: number;
  cursor?: string | null;
}

function appendFilterParams(
  params: URLSearchParams,
  filters: ConversationFilterState,
  options: { fixedAgentId?: string; now?: Date; attention?: boolean; groupBy?: "day" | "hour" },
): void {
  const { from, to } = conversationRangeWindow(filters.range, options.now ?? new Date());
  params.set("from", from);
  params.set("to", to);
  const agentId = options.fixedAgentId ?? filters.agentId;
  if (agentId) params.set("agentId", agentId);
  if (filters.channelKind) params.set("channelKind", filters.channelKind);
  if (filters.channelId) params.set("channelId", filters.channelId);
  if (filters.status) params.set("status", filters.status);
  if (filters.deliveryFailed) params.set("deliveryFailed", "true");
  if (filters.awaitingResponse) params.set("awaitingResponse", "true");
  if (filters.unanswered) params.set("unanswered", "true");
  if (filters.flagged) params.set("flagged", "true");
  if (filters.review) params.set("review", filters.review);
  if (filters.archived !== "active") params.set("archived", filters.archived);
  if (filters.search.trim()) params.set("q", filters.search.trim());
  if (options.attention) params.set("attention", "true");
  if (options.groupBy) params.set("groupBy", options.groupBy);
}

export function conversationListPath(
  filters: ConversationFilterState,
  options: ConversationRequestOptions & { fixedAgentId?: string } = {},
): string {
  const params = new URLSearchParams();
  appendFilterParams(params, filters, options);
  if (options.limit) params.set("limit", String(options.limit));
  if (options.cursor) params.set("cursor", options.cursor);
  return `/v1/conversations?${params.toString()}`;
}

// Counts describe the whole active queue, even when one chip is selected.
export function conversationQueueScope(filters: ConversationFilterState): ConversationFilterState {
  return {
    ...filters, archived: "active", review: "", flagged: false,
    deliveryFailed: false, awaitingResponse: false, unanswered: false,
  };
}

export function conversationAnalyticsPath(
  filters: ConversationFilterState,
  options: { fixedAgentId?: string; now?: Date } = {},
): string {
  const params = new URLSearchParams();
  appendFilterParams(params, filters, {
    ...(options.fixedAgentId ? { fixedAgentId: options.fixedAgentId } : {}),
    ...(options.now ? { now: options.now } : {}),
    groupBy: filters.range === "24h" ? "hour" : "day",
  });
  return `/v1/conversations/analytics?${params.toString()}`;
}

export function formatUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "Unavailable";
  if (value === 0) return "$0.00";
  if (Math.abs(value) < 0.01) return `$${value.toFixed(4)}`;
  return `$${value.toFixed(2)}`;
}

export function formatDurationMs(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value) || value < 0) {
    return "Unavailable";
  }
  if (value < 1000) return `${Math.round(value)} ms`;
  if (value < 60_000) {
    const seconds = value / 1000;
    return `${seconds >= 10 ? seconds.toFixed(0) : seconds.toFixed(1)}s`;
  }
  const totalSeconds = Math.round(value / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) return `${minutes}m ${seconds}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

export function formatConversationTime(value: string | null | undefined, now: Date = new Date()): string {
  if (!value) return "Unknown";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown";
  const diff = now.getTime() - date.getTime();
  if (diff >= 0 && diff < 60_000) return "Just now";
  if (diff >= 0 && diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff >= 0 && diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatConversationDateTime(value: string | null | undefined): string {
  if (!value) return "Unavailable";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unavailable";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function channelKindLabel(kind: ConversationChannelKind): string {
  switch (kind) {
    case "website":
      return "Website";
    case "whatsapp":
      return "WhatsApp";
    case "facebook":
      return "Messenger";
    case "instagram":
      return "Instagram";
    case "telegram":
      return "Telegram";
  }
}

export function deliveryStatusLabel(status: ConversationDeliveryStatus | undefined): string {
  switch (status) {
    case "generated":
      return "Generated";
    case "pending":
      return "Pending";
    case "sent":
      return "Sent";
    case "delivered":
      return "Delivered";
    case "read":
      return "Read";
    case "failed":
      return "Failed";
    case "partial":
      return "Partially delivered";
    case "unknown":
      return "Unknown";
    default:
      return "Unknown";
  }
}

export async function fetchConversations(
  filters: ConversationFilterState,
  options: ConversationRequestOptions & { fixedAgentId?: string } = {},
): Promise<ConversationListResult> {
  return apiV1<ConversationListResult>(
    "GET",
    conversationListPath(filters, options),
    undefined,
    { ...(options.signal ? { signal: options.signal } : {}) },
  );
}

export async function fetchConversationAnalytics(
  filters: ConversationFilterState,
  options: { fixedAgentId?: string; signal?: AbortSignal; now?: Date } = {},
): Promise<ConversationAnalytics> {
  return apiV1<ConversationAnalytics>(
    "GET",
    conversationAnalyticsPath(filters, options),
    undefined,
    { ...(options.signal ? { signal: options.signal } : {}) },
  );
}

export async function fetchConversation(
  id: string,
  signal?: AbortSignal,
): Promise<{ conversation: ConversationDetail; capabilities: ConversationCapabilities }> {
  return apiV1(
    "GET",
    `/v1/conversations/${encodeURIComponent(id)}`,
    undefined,
    { ...(signal ? { signal } : {}) },
  );
}

export async function fetchConversationMessages(
  id: string,
  options: { before?: string | null; after?: string | null; limit?: number; signal?: AbortSignal } = {},
): Promise<ConversationMessagesResult> {
  const params = new URLSearchParams();
  if (options.limit) params.set("limit", String(options.limit));
  if (options.before) params.set("before", options.before);
  if (options.after) params.set("after", options.after);
  const suffix = params.toString() ? `?${params.toString()}` : "";
  return apiV1(
    "GET",
    `/v1/conversations/${encodeURIComponent(id)}/messages${suffix}`,
    undefined,
    { ...(options.signal ? { signal: options.signal } : {}) },
  );
}

export async function patchConversationReview(
  id: string,
  patch: { flagged?: boolean; reviewed?: boolean },
  signal?: AbortSignal,
): Promise<{ conversation: ConversationDetail; capabilities: ConversationCapabilities }> {
  return apiV1(
    "PATCH",
    `/v1/conversations/${encodeURIComponent(id)}/review`,
    patch,
    { ...(signal ? { signal } : {}) },
  );
}

export async function archiveConversation(
  id: string,
  signal?: AbortSignal,
): Promise<{ conversation: ConversationDetail; capabilities: ConversationCapabilities }> {
  return apiV1(
    "POST",
    `/v1/conversations/${encodeURIComponent(id)}/archive`,
    {},
    { ...(signal ? { signal } : {}) },
  );
}

export async function restoreConversation(
  id: string,
  signal?: AbortSignal,
): Promise<{ conversation: ConversationDetail; capabilities: ConversationCapabilities }> {
  return apiV1(
    "POST",
    `/v1/conversations/${encodeURIComponent(id)}/restore`,
    {},
    { ...(signal ? { signal } : {}) },
  );
}
