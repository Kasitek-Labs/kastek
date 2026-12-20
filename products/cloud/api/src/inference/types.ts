export interface InferencePolicyOverrides {
  dailyRequestLimit: number | null;
  dailyTokenLimit: number | null;
  requestsPerMinute: number | null;
  maxConcurrent: number | null;
}

export interface InferencePolicyRecord {
  workspaceId: string;
  enabled: boolean;
  overrides: InferencePolicyOverrides;
  updatedAt: string;
}

export interface InferencePolicyPatch {
  enabled?: boolean;
  overrides?: Partial<InferencePolicyOverrides>;
}

export interface InferenceGrantRecord {
  id: string;
  workspaceId: string;
  label: string;
  tokenHash: string;
  tokenPrefix: string;
  scope: "inference:invoke";
  createdByAccountId: string | null;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  revokedByAccountId: string | null;
  lastUsedAt: string | null;
}

export interface CreateInferenceGrantInput {
  workspaceId: string;
  label: string;
  tokenHash: string;
  tokenPrefix: string;
  createdByAccountId: string | null;
  expiresAt: string;
}

export interface InferenceLimits {
  dailyRequestLimit: number;
  dailyTokenLimit: number;
  requestsPerMinute: number;
  maxConcurrent: number;
}

export type InferenceAdmissionDenialCode =
  | "INFERENCE_NOT_ENTITLED"
  | "DAILY_REQUEST_QUOTA_EXCEEDED"
  | "DAILY_TOKEN_QUOTA_EXCEEDED"
  | "RATE_LIMITED"
  | "CONCURRENCY_LIMIT";

export interface InferenceAdmissionInput {
  requestId: string;
  workspaceId: string;
  grantId: string | null;
  accountId: string | null;
  requestedModel: string;
  stream: boolean;
  estimatedInputTokens: number;
  maxOutputTokens: number;
  reservedTokens: number;
  now: Date;
  expiresAt: Date;
  workspaceLimits: InferenceLimits;
  globalLimits: InferenceLimits;
}

export interface InferenceAdmissionResult {
  admitted: boolean;
  code?: InferenceAdmissionDenialCode;
  message?: string;
  retryAfterSeconds?: number;
  details?: Record<string, number | string>;
}

export interface InferenceFinalizationInput {
  requestId: string;
  workspaceId: string;
  status: "completed" | "failed" | "cancelled";
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  actualModel: string | null;
  upstreamStatus: number | null;
  errorCode: string | null;
  durationMs: number;
  now: Date;
}

export interface InferenceRequestRecord {
  id: string;
  workspaceId: string;
  grantId: string | null;
  status: "reserved" | "completed" | "failed" | "cancelled";
  requestedModel: string;
  actualModel: string | null;
  stream: boolean;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  upstreamStatus: number | null;
  errorCode: string | null;
  durationMs: number | null;
  createdAt: string;
  completedAt: string | null;
}

export interface InferenceUsageCounters {
  day: string;
  windowStart: string;
  windowEnd: string;
  dailyRequests: number;
  dailyTokens: number;
  minuteRequests: number;
  activeConcurrent: number;
}

export interface InferenceUsageSnapshot {
  workspace: InferenceUsageCounters;
  global: InferenceUsageCounters;
  recent: InferenceRequestRecord[];
}
