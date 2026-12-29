/**
 * Nexus chat execution model (issue #145, Phase 1).
 *
 * One pure reducer turns run events from any source (live SSE, persisted
 * activity replay, timeline entries) into the same execution state. Response
 * text and transport state stay outside this module. Selectors derive labels,
 * ordering and timing so Chat, the inspection surfaces and tests share one
 * rendering story instead of per-screen label logic.
 */

export type RunActivityMode = "live" | "draft";
export type RunPhase = "queued" | "working" | "waiting" | "completed" | "failed" | "cancelled" | "paused";
export type StepState =
  | "running"
  | "waiting"
  | "done"
  | "failed"
  | "denied"
  | "timed_out"
  | "expired"
  | "cancelled"
  | "pending";
export type ActivitySource = "live" | "replay";

export interface RunScope {
  installation?: string;
  workspace?: string;
  project?: string;
  environment?: string;
  viewer?: string;
  runId: string;
}

export interface ApprovalView {
  requestId: string;
  callId?: string;
  toolName?: string;
  /** True only when the server explicitly allows this viewer to decide. */
  canDecide: boolean;
  summary?: string;
  expiresAt?: string;
  cannotDecideReason?: string;
}

export interface StepAttempt {
  attempt: number;
  startedAt?: number;
  endedAt?: number;
  outcome?: StepState;
  error?: string;
}

export interface ActivityStep {
  /** Stable logical identity: call kind + callId when the server supplies one. */
  id: string;
  kind: "tool" | "knowledge" | "model" | "child" | "run";
  callId?: string;
  /** Model turn that produced the action, when the server supplied it. */
  turn?: number;
  toolName?: string;
  mcpServerName?: string;
  mcpToolName?: string;
  label: string;
  state: StepState | "progress";
  attempt: number;
  attempts: StepAttempt[];
  firstSeenAt?: number;
  startedAt?: number;
  endedAt?: number;
  /** True when the server confirmed execution start (never inferred). */
  started: boolean;
  /** Approval was recorded, but execution is not confirmed yet. */
  approved?: boolean;
  error?: string;
  simulated: boolean;
  events: string[];
}

export interface ActivityGroup {
  /** Stable identity from the first message or action that opened this group. */
  id: string;
  messageId?: string;
  turn?: number;
  /** Public assistant commentary finalized by `message.completed`. */
  text?: string;
  /** Tool call IDs declared by the message and actions seen in this group. */
  toolCallIds: string[];
  /** Logical step IDs attached to this group, in first-seen order. */
  stepIds: string[];
}

export interface RunActivity {
  contextUsage?: { estimatedInputTokens: number; contextWindow: number };
  scope: RunScope;
  mode: RunActivityMode;
  phase: RunPhase;
  runStatus?: string;
  steps: ActivityStep[];
  /** Ordered public message/action groups built from safe activity events. */
  groups: ActivityGroup[];
  approvals: ApprovalView[];
  agentVersion?: number;
  draftRevision?: number;
  deploymentId?: string;
  startedAt?: number;
  finishedAt?: number;
  hasErrors: boolean;
  /** Terminal outcome the server has confirmed. */
  terminal: boolean;
  /** Last applied stream cursor. Source-scoped; never a timeline ID. */
  cursor?: string;
  seenEventIds: string[];
  /** Event IDs whose text deltas were applied, so replay can skip them. */
  textEventIds: string[];
  /** @deprecated Reasoning is private; never populated or rendered. */
  reasoningText?: string;
  /** @deprecated Reasoning deltas are ignored. */
  reasoningEventIds: string[];
  replayComplete: boolean;
  updatedAt: number;
  /** Compact summary returned with a transcript page. */
  summaryStepCount?: number;
  summaryDurationMs?: number;
  /** Server signalled a retry delay. */
  retrying?: { attempt: number; delayMs?: number };
}

export interface NormalizedRunEvent {
  id: string;
  type: string;
  timestampMs?: number;
  runId?: string;
  data: Record<string, unknown>;
  source: ActivitySource;
}

export interface ActivitySummary {
  stepCount?: number;
  durationMs?: number;
  status?: string;
  hasErrors?: boolean;
}

const TERMINAL_PHASES = new Set<RunPhase>(["completed", "failed", "cancelled"]);
const TERMINAL_STEP_STATES = new Set<string>([
  "done",
  "failed",
  "denied",
  "timed_out",
  "expired",
  "cancelled",
]);
const PINNED_STATES = new Set<string>(["failed", "denied", "timed_out", "expired", "waiting"]);

/** Whether an unresolved step outcome must remain visible in a folded trace. */
export function isPinnedStepState(state: string): boolean {
  return PINNED_STATES.has(state);
}
const PHASE_RANK: Record<RunPhase, number> = {
  queued: 0,
  working: 1,
  paused: 2,
  waiting: 3,
  cancelled: 4,
  failed: 4,
  completed: 4,
};

export function createRunActivity(scope: RunScope, mode: RunActivityMode = "live"): RunActivity {
  return {
    scope,
    mode,
    phase: "queued",
    steps: [],
    groups: [],
    approvals: [],
    hasErrors: false,
    terminal: false,
    seenEventIds: [],
    textEventIds: [],
    reasoningEventIds: [],
    replayComplete: false,
    updatedAt: 0,
  };
}

export function isActivityTerminal(activity: RunActivity): boolean {
  return activity.terminal || TERMINAL_PHASES.has(activity.phase);
}

export function isActivePhase(phase: RunPhase): boolean {
  return phase === "queued" || phase === "working" || phase === "waiting" || phase === "paused";
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}

function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function integer(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return Math.max(0, Math.trunc(value));
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) {
    return Math.max(0, Math.trunc(Number(value)));
  }
  return undefined;
}

function timeOf(value: unknown): number | undefined {
  const n = num(value);
  if (n !== undefined) {
    if (n <= 0) return undefined;
    return n > 1e12 ? n : n > 1e9 ? n * 1000 : n;
  }
  if (typeof value === "string" && value) {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return undefined;
}

function eventTimeMs(record: Record<string, unknown>): number | undefined {
  return (
    timeOf(record.timestampMs) ??
    timeOf(record.createdAt) ??
    timeOf(record.created_at) ??
    timeOf(record.timestamp)
  );
}

function isoOrUndefined(value: unknown): string | undefined {
  if (typeof value === "string" && value) {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? value : new Date(parsed).toISOString();
  }
  const ms = timeOf(value);
  return ms !== undefined ? new Date(ms).toISOString() : undefined;
}

/**
 * Fields the Nexus Chat client consumes. Everything else (tool arguments,
 * outputs, reasoning, prompts, credentials, policy internals) is stripped
 * before it can enter the execution model, even if an older server streams a
 * legacy payload.
 */
const CLIENT_ACTIVITY_DATA_KEYS = new Set([
  "runId",
  "turn",
  "messageId",
  "delta",
  "text",
  "content",
  "hasToolCalls",
  "toolCallIds",
  "callId",
  "opId",
  "toolName",
  "tool",
  "toolCallId",
  "toolSource",
  "mcpServerName",
  "mcpToolName",
  "attempt",
  "timestampMs",
  "isError",
  "latencyMs",
  "reason",
  "message",
  "timeoutMs",
  "delayMs",
  "requestId",
  "summary",
  "expiresAt",
  "expiresAtMs",
  "canDecide",
  "cannotDecideReason",
  "pendingApprovals",
  "approvals",
  "approvalCount",
  "toolNames",
  "knowledgeCount",
  "memoryCount",
  "passages",
  "count",
  "durationMs",
  "duration",
  "estimatedTokens",
  "prunedToolOutputs",
  "tokensBefore",
  "tokensAfter",
  "strategy",
  "finishReason",
  "code",
  "retryable",
  "approved",
  "scope",
  "autoReviewed",
  "revoked",
  "role",
  "requestedModel",
  "model",
  "actualModel",
  "connectionId",
  "presetId",
  "credentialVersion",
  "errorCode",
  "latencyMs",
  "agentId",
  "agentVersion",
  "agent_version",
  "draftRevision",
  "draft_revision",
  "deploymentId",
  "effect",
  "simulated",
  "status",
  "runStatus",
  "error",
  "required",
  "fromModel",
  "toModel",
  "fromAgentId",
  "toAgentId",
  "childRunId",
  "childAgentId",
  "parentRunId",
  "sessionId",
  "depth",
  "approvalsRequired",
  "approvalsCount",
  "risk",
  "source",
  "displayName",
  "originalLength",
  "previewLength",
  "turns",
  "toolCalls",
]);

const APPROVAL_ENTRY_KEYS = new Set([
  "requestId",
  "opId",
  "callId",
  "toolName",
  "canDecide",
  "summary",
  "reason",
  "expiresAt",
  "expiresAtMs",
  "cannotDecideReason",
  "displayName",
  "risk",
  "source",
  "scopes",
  "createdAt",
  "approvalsRequired",
  "approvalsCount",
]);

function sanitizeApprovalEntry(value: unknown): Record<string, unknown> | undefined {
  const entry = asRecord(value);
  if (!entry) return undefined;
  const sanitized: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(entry)) {
    if (!APPROVAL_ENTRY_KEYS.has(key)) continue;
    if (key === "scopes") {
      if (Array.isArray(field)) {
        sanitized[key] = field.filter((item): item is string => typeof item === "string").slice(0, 20);
      }
      continue;
    }
    if (
      typeof field === "string" ||
      typeof field === "number" ||
      typeof field === "boolean" ||
      field === null
    ) {
      sanitized[key] = field;
    }
  }
  return sanitized;
}

function sanitizeApprovalList(value: unknown): Record<string, unknown>[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const entries = value
    .map(sanitizeApprovalEntry)
    .filter((entry): entry is Record<string, unknown> => Boolean(entry));
  return entries;
}

function sanitizeActivityData(type: string, raw: unknown): Record<string, unknown> {
  const source = asRecord(raw) ?? {};
  const data: Record<string, unknown> = {};
  // Legacy runtime `approval.requested` nests the request. Flatten only the
  // safe review fields before applying the general allowlist.
  if (type === "approval.requested") {
    const nested = asRecord(source.request);
    if (nested) {
      const flattened: Record<string, unknown> = { ...source };
      delete flattened.request;
      flattened.requestId =
        source.requestId ?? nested.requestId ?? nested.opId;
      flattened.callId = source.callId ?? nested.callId;
      flattened.toolName = source.toolName ?? nested.toolName;
      flattened.summary = source.summary ?? nested.summary ?? nested.reason;
      flattened.expiresAt =
        isoOrUndefined(source.expiresAt ?? nested.expiresAt ?? nested.expiresAtMs) ??
        source.expiresAt ??
        nested.expiresAt;
      flattened.canDecide = source.canDecide ?? nested.canDecide;
      flattened.cannotDecideReason = source.cannotDecideReason ?? nested.cannotDecideReason;
      for (const [key, field] of Object.entries(flattened)) {
        if (!CLIENT_ACTIVITY_DATA_KEYS.has(key)) continue;
        if (key === "pendingApprovals" || key === "approvals") continue;
        if (
          typeof field === "string" ||
          typeof field === "number" ||
          typeof field === "boolean" ||
          field === null
        ) {
          data[key] = field;
        }
      }
      return data;
    }
  }
  for (const [key, field] of Object.entries(source)) {
    if (!CLIENT_ACTIVITY_DATA_KEYS.has(key)) continue;
    if (key === "pendingApprovals") {
      const list = sanitizeApprovalList(field);
      if (list) data.pendingApprovals = list;
      continue;
    }
    if (key === "approvals") {
      const list = sanitizeApprovalList(field);
      if (list) data.approvals = list;
      continue;
    }
    if (key === "toolNames") {
      if (Array.isArray(field)) {
        data.toolNames = field.filter((item): item is string => typeof item === "string").slice(0, 20);
      }
      continue;
    }
    if (key === "toolCallIds") {
      if (Array.isArray(field)) {
        data.toolCallIds = field
          .filter((item): item is string => typeof item === "string" && item.length > 0)
          .slice(0, 100);
      }
      continue;
    }
    if (
      typeof field === "string" ||
      typeof field === "number" ||
      typeof field === "boolean" ||
      field === null
    ) {
      data[key] = field;
    }
  }
  return data;
}

/**
 * Normalize the SSE run-event envelope, the persisted activity record
 * (`GET /v1/runs/:id/activity?view=activity`) or a run-timeline entry into one
 * shape. Only safe fields are copied into `data`.
 */
export function normalizeRunEvent(input: unknown, source: ActivitySource = "live"): NormalizedRunEvent | undefined {
  const frame = asRecord(input);
  if (!frame) return undefined;
  let row = frame;
  // Some adapters wrap an event envelope in `data`; unwrap only when the outer
  // object has no event type of its own.
  const outerType = str(frame.type) ?? str(frame.event);
  if (!outerType && !str(frame.kind)) {
    const nested = asRecord(frame.data);
    if (nested && (str(nested.type) || str(nested.kind) || str(nested.event))) row = nested;
  }
  const kind = str(row.kind);
  const titleType = kind === "run.event" ? str(row.title) ?? str(row.name) : undefined;
  const rawType = str(row.type) ?? titleType ?? str(row.event);
  if (!rawType) return undefined;

  let rawData: unknown = row.data;
  if (rawData === undefined && row === frame) {
    // Flattened legacy event payload.
    const rest: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(frame)) {
      if (key === "type" || key === "event" || key === "kind" || key === "id" || key === "created_at") continue;
      rest[key] = value;
    }
    rawData = rest;
  }
  const approvalArrayPayload =
    (rawType === "pendingApprovals" || rawType === "pending.approvals") && Array.isArray(rawData)
      ? rawData
      : undefined;
  const data = sanitizeActivityData(rawType, rawData);
  if (approvalArrayPayload) data.pendingApprovals = sanitizeApprovalList(approvalArrayPayload) ?? [];

  const idValue =
    str(row.id) ??
    (typeof row.id === "number" ? String(row.id) : undefined) ??
    str(frame.id) ??
    (typeof frame.id === "number" ? String(frame.id) : undefined);
  const timestampMs = eventTimeMs(data) ?? eventTimeMs(row) ?? eventTimeMs(frame);
  const fallbackKey = (() => {
    const hint =
      str(data.callId) ??
      str(data.requestId) ??
      str(data.messageId) ??
      (typeof data.delta === "string" ? data.delta.slice(0, 24) : undefined) ??
      str(data.toolName) ??
      "";
    return `${rawType}:${timestampMs ?? 0}:${hint}`;
  })();
  const id = idValue ?? fallbackKey;
  const runId = str(data.runId) ?? str(row.runId) ?? str(frame.runId);
  const normalized: NormalizedRunEvent = { id, type: rawType, data, source };
  if (timestampMs !== undefined) normalized.timestampMs = timestampMs;
  if (runId) normalized.runId = runId;
  return normalized;
}

/** Read the text delta carried by a `text.delta` event, if any. */
export function textDeltaOf(data: Record<string, unknown>): string | undefined {
  const delta = data.delta ?? data.text;
  return typeof delta === "string" ? delta : undefined;
}

function cloneSteps(steps: readonly ActivityStep[]): ActivityStep[] {
  return steps.map((step) => ({
    ...step,
    attempts: step.attempts.map((attempt) => ({ ...attempt })),
    events: [...step.events],
  }));
}

function cloneActivity(activity: RunActivity): RunActivity {
  return {
    ...activity,
    scope: { ...activity.scope },
    steps: cloneSteps(activity.steps),
    groups: (activity.groups ?? []).map((group) => ({
      ...group,
      toolCallIds: [...group.toolCallIds],
      stepIds: [...group.stepIds],
    })),
    approvals: activity.approvals.map((approval) => ({ ...approval })),
    seenEventIds: [...activity.seenEventIds],
    textEventIds: [...activity.textEventIds],
    reasoningEventIds: [...activity.reasoningEventIds],
    ...(activity.retrying ? { retrying: { ...activity.retrying } } : {}),
  };
}

function toolStepId(callId?: string, toolName?: string, fallbackId?: string): string {
  if (callId) return `tool:${callId}`;
  if (toolName) return `tool:name:${toolName}`;
  return `tool:approval:${fallbackId ?? "unknown"}`;
}

const INTERNAL_DISCOVERY_TOOLS = new Set([
  "search_tools",
  "list_tools",
  "describe_tools",
  "load_tools",
]);

const KNOWN_MCP_SERVERS: Readonly<Record<string, string>> = {
  linear: "Linear",
  github: "GitHub",
  gitlab: "GitLab",
  slack: "Slack",
  notion: "Notion",
  jira: "Jira",
  asana: "Asana",
  gmail: "Gmail",
  gdrive: "Google Drive",
  hubspot: "HubSpot",
  salesforce: "Salesforce",
  zendesk: "Zendesk",
  figma: "Figma",
  postgres: "Postgres",
  supabase: "Supabase",
  stripe: "Stripe",
  sentry: "Sentry",
  datadog: "Datadog",
};

const LABEL_ACRONYMS: Readonly<Record<string, string>> = {
  url: "URL",
  uri: "URI",
  id: "ID",
  ids: "IDs",
  api: "API",
  sql: "SQL",
  mcp: "MCP",
  http: "HTTP",
  json: "JSON",
  html: "HTML",
  pdf: "PDF",
  csv: "CSV",
  pr: "PR",
  prs: "PRs",
  ui: "UI",
};

function splitToolWords(raw: string): string[] {
  return raw
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/[_.\-\/]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function formatServerName(raw: string): string {
  const lower = raw.trim().toLowerCase();
  if (KNOWN_MCP_SERVERS[lower]) return KNOWN_MCP_SERVERS[lower]!;
  return splitToolWords(raw)
    .map((word) => {
      const w = word.toLowerCase();
      return LABEL_ACRONYMS[w] ?? `${word.charAt(0).toUpperCase()}${word.slice(1).toLowerCase()}`;
    })
    .join(" ");
}

function formatSentenceWords(raw: string): string {
  const words = splitToolWords(raw);
  if (words.length === 0) return raw;
  return words
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (LABEL_ACRONYMS[lower]) return LABEL_ACRONYMS[lower]!;
      return index === 0
        ? `${lower.charAt(0).toUpperCase()}${lower.slice(1)}`
        : lower;
    })
    .join(" ");
}

export interface FormattedToolLabel {
  label: string;
  rawToolName?: string;
  internal?: boolean;
}

/**
 * Format a raw tool identifier into a concise, builder-friendly label while
 * retaining the raw identifier as subtle secondary metadata when it differs.
 */
export function formatToolLabel(
  toolName?: string,
  mcpServerName?: string,
  mcpToolName?: string,
): FormattedToolLabel {
  const raw = toolName?.trim() || "";
  if (raw && INTERNAL_DISCOVERY_TOOLS.has(raw.toLowerCase())) {
    return { label: "Loaded tools", rawToolName: raw, internal: true };
  }
  let server = mcpServerName?.trim();
  let action = mcpToolName?.trim();
  if ((!server || !action) && raw.startsWith("mcp_")) {
    const remainder = raw.slice(4);
    const sep = remainder.indexOf("__");
    if (sep > 0 && sep + 2 < remainder.length) {
      server = server || remainder.slice(0, sep);
      action = action || remainder.slice(sep + 2);
    }
  }
  if (server && action) {
    return {
      label: `${formatServerName(server)} · ${formatSentenceWords(action)}`,
      ...(raw ? { rawToolName: raw } : {}),
    };
  }
  if (!raw) return { label: "Tool" };
  const label = formatSentenceWords(raw);
  const differs = label.toLowerCase() !== raw.toLowerCase();
  return {
    label,
    ...(differs ? { rawToolName: raw } : {}),
  };
}

function toolActionLabel(
  toolName: string | undefined,
  state: string,
  provenance?: { mcpServerName?: string; mcpToolName?: string },
): string {
  const formatted = formatToolLabel(toolName, provenance?.mcpServerName, provenance?.mcpToolName);
  if (formatted.internal) {
    return state === "running" || state === "requested" || state === "pending" || state === "waiting"
      ? "Finding tools"
      : "Loaded tools";
  }
  return formatted.label;
}

interface StepMatch {
  id: string;
  kind: ActivityStep["kind"];
  callId?: string;
  turn?: number;
  toolName?: string;
  mcpServerName?: string;
  mcpToolName?: string;
  label?: string;
  simulated?: boolean;
}

function createStep(match: StepMatch): ActivityStep {
  return {
    id: match.id,
    kind: match.kind,
    ...(match.callId ? { callId: match.callId } : {}),
    ...(match.turn !== undefined ? { turn: match.turn } : {}),
    ...(match.toolName ? { toolName: match.toolName } : {}),
    ...(match.mcpServerName ? { mcpServerName: match.mcpServerName } : {}),
    ...(match.mcpToolName ? { mcpToolName: match.mcpToolName } : {}),
    label: match.label ?? "Working",
    state: "pending",
    attempt: 0,
    attempts: [],
    started: false,
    simulated: match.simulated ?? false,
    events: [],
  };
}

function upsertStep(steps: ActivityStep[], match: StepMatch, eventType?: string): ActivityStep {
  let step = steps.find((candidate) => candidate.id === match.id);
  if (!step) {
    step = createStep(match);
    steps.push(step);
  } else {
    if (match.callId && !step.callId) step.callId = match.callId;
    if (match.turn !== undefined && step.turn === undefined) step.turn = match.turn;
    if (match.toolName && !step.toolName) step.toolName = match.toolName;
    if (match.mcpServerName && !step.mcpServerName) step.mcpServerName = match.mcpServerName;
    if (match.mcpToolName && !step.mcpToolName) step.mcpToolName = match.mcpToolName;
    if (match.simulated) step.simulated = true;
    if (match.label && (step.label === "Working" || !step.label)) step.label = match.label;
  }
  if (eventType) step.events.push(eventType);
  return step;
}

function attemptRecord(step: ActivityStep, attempt: number): StepAttempt {
  let record = step.attempts.find((candidate) => candidate.attempt === attempt);
  if (!record) {
    record = { attempt };
    step.attempts.push(record);
  }
  return record;
}

function markAttemptStart(
  step: ActivityStep,
  attempt: number,
  timestampMs: number | undefined,
  resetEnd = true,
): StepAttempt {
  step.attempt = Math.max(step.attempt, attempt);
  const record = attemptRecord(step, attempt);
  if (timestampMs !== undefined) {
    if (record.startedAt === undefined) record.startedAt = timestampMs;
    if (step.firstSeenAt === undefined) step.firstSeenAt = timestampMs;
    if (resetEnd) delete record.endedAt;
  }
  return record;
}

function markAttemptEnd(
  step: ActivityStep,
  attempt: number,
  timestampMs: number | undefined,
  outcome: StepState,
  error?: string,
): StepAttempt {
  step.attempt = Math.max(step.attempt, attempt);
  const record = attemptRecord(step, attempt);
  if (timestampMs !== undefined) {
    if (record.startedAt === undefined) record.startedAt = timestampMs;
    record.endedAt = timestampMs;
    if (step.firstSeenAt === undefined) step.firstSeenAt = timestampMs;
  }
  record.outcome = outcome;
  if (error) record.error = error;
  return record;
}

function noteStepSeen(step: ActivityStep, timestampMs: number | undefined) {
  if (timestampMs !== undefined && step.firstSeenAt === undefined) step.firstSeenAt = timestampMs;
}

function parseApproval(entry: unknown, fallback?: ApprovalView): ApprovalView | undefined {
  const record = asRecord(entry);
  const requestId = str(record?.requestId) ?? str(record?.opId) ?? fallback?.requestId;
  if (!requestId) return undefined;
  const view: ApprovalView = {
    requestId,
    canDecide:
      typeof record?.canDecide === "boolean" ? record.canDecide : (fallback?.canDecide ?? false),
  };
  const callId = str(record?.callId) ?? fallback?.callId;
  if (callId) view.callId = callId;
  const toolName = str(record?.toolName) ?? fallback?.toolName;
  if (toolName) view.toolName = toolName;
  const summary = str(record?.summary) ?? str(record?.reason) ?? fallback?.summary;
  if (summary) view.summary = summary;
  const expiresAt =
    isoOrUndefined(record?.expiresAt) ?? isoOrUndefined(record?.expiresAtMs) ?? fallback?.expiresAt;
  if (expiresAt) view.expiresAt = expiresAt;
  const cannotDecideReason =
    str(record?.cannotDecideReason) ?? fallback?.cannotDecideReason;
  if (cannotDecideReason) view.cannotDecideReason = cannotDecideReason;
  return view;
}

/** Normalize the safe pending approval projection for one run. */
export function safeApprovals(value: unknown, current: readonly ApprovalView[] = []): ApprovalView[] {
  if (!Array.isArray(value)) return [];
  const byRequest = new Map(current.map((approval) => [approval.requestId, approval]));
  const result: ApprovalView[] = [];
  for (const entry of value) {
    const record = asRecord(entry);
    const requestId = str(record?.requestId) ?? str(record?.opId);
    if (!record || !requestId) continue;
    const existingIndex = result.findIndex((approval) => approval.requestId === requestId);
    const fallback =
      (existingIndex >= 0 ? result[existingIndex] : undefined) ?? byRequest.get(requestId);
    const view = parseApproval(record, fallback);
    if (!view) continue;
    if (existingIndex >= 0) result[existingIndex] = view;
    else result.push(view);
  }
  return result;
}

function mergeApprovalsInto(
  current: readonly ApprovalView[],
  incoming: readonly ApprovalView[],
  replace: boolean,
): ApprovalView[] {
  if (replace) {
    return incoming.map((approval) => ({ ...approval }));
  }
  const result = current.map((approval) => ({ ...approval }));
  for (const approval of incoming) {
    const index = result.findIndex((entry) => entry.requestId === approval.requestId);
    if (index >= 0) {
      const merged = parseApproval(approval, result[index]);
      if (merged) result[index] = merged;
    } else {
      result.push({ ...approval });
    }
  }
  return result;
}

function ensureApprovalStep(steps: ActivityStep[], approval: ApprovalView): ActivityStep {
  const step = upsertStep(steps, {
    id: toolStepId(approval.callId, approval.toolName, approval.requestId),
    kind: "tool",
    ...(approval.callId ? { callId: approval.callId } : {}),
    ...(approval.toolName ? { toolName: approval.toolName } : {}),
    label: toolActionLabel(approval.toolName, "requested"),
  });
  noteStepSeen(step, undefined);
  return step;
}

function findApprovalStep(activity: RunActivity, approval: ApprovalView | undefined): ActivityStep | undefined {
  if (!approval) return undefined;
  const id = toolStepId(approval.callId, approval.toolName, approval.requestId);
  return (
    activity.steps.find((step) => step.id === id) ??
    activity.steps.find((step) => approval.callId && step.callId === approval.callId) ??
    activity.steps.find(
      (step) => approval.toolName && step.toolName === approval.toolName && step.kind === "tool",
    )
  );
}

function setPhase(activity: RunActivity, phase: RunPhase) {
  // Never regress a terminal phase when late or duplicated frames arrive.
  if (TERMINAL_PHASES.has(activity.phase)) return;
  if (activity.phase === phase) return;
  // An authoritative resume returns from waiting/paused to working.
  if (phase === "working" || phase === "paused") {
    activity.phase = phase;
    return;
  }
  if (PHASE_RANK[phase] >= PHASE_RANK[activity.phase]) activity.phase = phase;
}

function closeOpenSteps(activity: RunActivity, outcome: StepState, at: number | undefined) {
  for (const step of activity.steps) {
    if (step.state === "running" || step.state === "progress") {
      step.state = outcome;
      if (at !== undefined) step.endedAt = at;
      const lastAttempt = step.attempts.find((attempt) => attempt.attempt === step.attempt);
      if (lastAttempt && !lastAttempt.outcome) {
        lastAttempt.outcome = outcome;
        if (at !== undefined) lastAttempt.endedAt = at;
      }
    } else if (outcome !== "done" && step.state === "waiting") {
      step.state = outcome;
      if (at !== undefined) step.endedAt = at;
    } else if (outcome === "cancelled" && step.state === "pending") {
      step.state = "cancelled";
      if (at !== undefined) step.endedAt = at;
    }
  }
}

function markTextEvent(activity: RunActivity, event: NormalizedRunEvent) {
  if (event.type !== "text.delta") return;
  if (textDeltaOf(event.data) === undefined) return;
  if (!activity.textEventIds.includes(event.id)) activity.textEventIds.push(event.id);
}

function uniqueGroupId(groups: readonly ActivityGroup[], base: string): string {
  if (!groups.some((group) => group.id === base)) return base;
  let suffix = 2;
  while (groups.some((group) => group.id === `${base}:${suffix}`)) suffix += 1;
  return `${base}:${suffix}`;
}

function addUniqueStrings(target: string[], values: readonly string[]) {
  for (const value of values) {
    if (value && !target.includes(value)) target.push(value);
  }
}

function mergeGroupIndexes(groups: ActivityGroup[], indexes: readonly number[]): ActivityGroup | undefined {
  const ordered = [...new Set(indexes)].sort((a, b) => a - b);
  if (ordered.length === 0) return undefined;
  const primaryIndex = ordered[0]!;
  const primary = groups[primaryIndex]!;
  for (const index of ordered.slice(1)) {
    const other = groups[index]!;
    if (!primary.messageId && other.messageId) primary.messageId = other.messageId;
    if (primary.turn === undefined && other.turn !== undefined) primary.turn = other.turn;
    if (!primary.text && other.text) primary.text = other.text;
    addUniqueStrings(primary.toolCallIds, other.toolCallIds);
    addUniqueStrings(primary.stepIds, other.stepIds);
  }
  const remove = new Set(ordered.slice(1));
  for (let index = groups.length - 1; index >= 0; index -= 1) {
    if (remove.has(index)) groups.splice(index, 1);
  }
  return primary;
}

function attachStepToGroup(groups: ActivityGroup[], step: ActivityStep) {
  let group: ActivityGroup | undefined;
  if (step.callId) {
    group = groups.find((candidate) => candidate.toolCallIds.includes(step.callId!));
  }
  if (!group && step.turn !== undefined) {
    for (let index = groups.length - 1; index >= 0; index -= 1) {
      if (groups[index]!.turn === step.turn) {
        group = groups[index];
        break;
      }
    }
  }
  if (!group) {
    const base =
      step.turn !== undefined
        ? `actions:turn:${step.turn}`
        : step.callId
          ? `action:${step.callId}`
          : `action:${step.id}`;
    group = {
      id: uniqueGroupId(groups, base),
      ...(step.turn !== undefined ? { turn: step.turn } : {}),
      toolCallIds: [],
      stepIds: [],
    };
    groups.push(group);
  }
  if (step.turn !== undefined && group.turn === undefined) group.turn = step.turn;
  if (step.callId) addUniqueStrings(group.toolCallIds, [step.callId]);
  if (!group.stepIds.includes(step.id)) group.stepIds.push(step.id);
}

function syncStepGroups(activity: RunActivity) {
  const groups = activity.groups;
  const assigned = new Set<string>();
  for (const group of groups) {
    for (const stepId of group.stepIds) assigned.add(stepId);
  }
  for (const step of activity.steps) {
    if (assigned.has(step.id)) continue;
    attachStepToGroup(groups, step);
    assigned.add(step.id);
  }
}

function applyMessageCompleted(next: RunActivity, data: Record<string, unknown>, eventId: string) {
  const content = typeof data.content === "string" ? data.content : "";
  const messageId = str(data.messageId);
  const turn = integer(data.turn);
  const toolCallIds = Array.isArray(data.toolCallIds)
    ? data.toolCallIds.filter((entry): entry is string => typeof entry === "string" && entry.length > 0)
    : [];
  const hasToolCalls =
    data.hasToolCalls === true ||
    (data.hasToolCalls === undefined && toolCallIds.length > 0);
  // A completed message without tool calls is the final answer, not trace commentary.
  if (!hasToolCalls) return;

  const groups = next.groups;
  const matches = new Set<number>();
  if (messageId) {
    groups.forEach((group, index) => {
      if (group.messageId === messageId) matches.add(index);
    });
  }
  if (toolCallIds.length > 0) {
    groups.forEach((group, index) => {
      if (group.toolCallIds.some((id) => toolCallIds.includes(id))) matches.add(index);
    });
  }
  if (matches.size === 0 && turn !== undefined) {
    for (let index = groups.length - 1; index >= 0; index -= 1) {
      const candidate = groups[index]!;
      if (candidate.turn !== turn) continue;
      if (candidate.messageId && messageId && candidate.messageId !== messageId) continue;
      matches.add(index);
      break;
    }
  }

  let group: ActivityGroup | undefined;
  if (matches.size > 0) {
    const primaryIndex = Math.min(...matches);
    const primary = groups[primaryIndex]!;
    const merged = mergeGroupIndexes(groups, [...matches]);
    group = merged ?? primary;
  }
  if (!group) {
    const base = messageId
      ? `message:${messageId}`
      : turn !== undefined
        ? `message:turn:${turn}`
        : `message:${eventId}`;
    group = {
      id: uniqueGroupId(groups, base),
      toolCallIds: [],
      stepIds: [],
      ...(messageId ? { messageId } : {}),
      ...(turn !== undefined ? { turn } : {}),
    };
    groups.push(group);
  }
  if (messageId && !group.messageId) group.messageId = messageId;
  if (turn !== undefined && group.turn === undefined) group.turn = turn;
  addUniqueStrings(group.toolCallIds, toolCallIds);
  if (content.trim().length > 0) group.text = content;
  else delete group.text;
  syncStepGroups(next);
}

/** Apply the server's authoritative run status without regressing live terminal state. */
export function applyRunStatus(activity: RunActivity, rawStatus: string | undefined): RunActivity {
  const status = rawStatus?.trim().toLowerCase();
  if (!status) return activity;
  const next = cloneActivity(activity);
  next.runStatus = rawStatus;
  switch (status) {
    case "accepted":
    case "queued":
      if (!isActivityTerminal(next)) setPhase(next, "queued");
      break;
    case "running":
      if (!isActivityTerminal(next)) {
        setPhase(next, "working");
        delete next.retrying;
      }
      break;
    case "waiting":
      if (!isActivityTerminal(next)) setPhase(next, "waiting");
      break;
    case "paused":
      if (!isActivityTerminal(next)) setPhase(next, "paused");
      break;
    case "retrying":
      if (!isActivityTerminal(next)) {
        setPhase(next, "working");
        next.retrying = next.retrying ?? { attempt: 1 };
      }
      break;
    case "completed":
      next.terminal = true;
      next.phase = "completed";
      next.finishedAt = next.finishedAt ?? (next.updatedAt > 0 ? next.updatedAt : undefined);
      next.approvals = [];
      delete next.retrying;
      closeOpenSteps(next, "done", next.finishedAt);
      break;
    case "failed":
      next.terminal = true;
      next.phase = "failed";
      next.hasErrors = true;
      next.finishedAt = next.finishedAt ?? (next.updatedAt > 0 ? next.updatedAt : undefined);
      next.approvals = [];
      delete next.retrying;
      closeOpenSteps(next, "failed", next.finishedAt);
      break;
    case "cancelled":
    case "canceled":
      next.terminal = true;
      next.phase = "cancelled";
      next.finishedAt = next.finishedAt ?? (next.updatedAt > 0 ? next.updatedAt : undefined);
      next.approvals = [];
      delete next.retrying;
      closeOpenSteps(next, "cancelled", next.finishedAt);
      break;
    case "handoff":
      next.terminal = true;
      next.runStatus = "handoff";
      next.finishedAt = next.finishedAt ?? (next.updatedAt > 0 ? next.updatedAt : undefined);
      next.approvals = [];
      delete next.retrying;
      closeOpenSteps(next, "done", next.finishedAt);
      break;
    default:
      break;
  }
  return next;
}

/** Replace pending approvals from an authoritative snapshot (or side-channel event). */
export function applyPendingApprovals(activity: RunActivity, raw: unknown): RunActivity {
  if (!Array.isArray(raw)) return activity;
  const incoming = safeApprovals(raw, activity.approvals);
  const next = cloneActivity(activity);
  next.approvals = mergeApprovalsInto([], incoming, true);
  for (const approval of next.approvals) {
    const step = ensureApprovalStep(next.steps, approval);
    if (!TERMINAL_STEP_STATES.has(step.state)) {
      step.state = "waiting";
      step.label = toolActionLabel(approval.toolName, "waiting");
    }
  }
  syncStepGroups(next);
  return next;
}

/**
 * Merge authoritative approval eligibility fields from a replay snapshot into
 * a live state whose event cursor has already moved ahead. Never removes live
 * approvals, resurrects decided cards, or rewinds steps/cursor/phase.
 */
export function reconcileSnapshotApprovals(
  current: RunActivity,
  snapshotApprovals: readonly ApprovalView[],
): RunActivity {
  if (isActivityTerminal(current) || current.approvals.length === 0 || snapshotApprovals.length === 0) {
    return current;
  }
  const byRequest = new Map(snapshotApprovals.map((approval) => [approval.requestId, approval]));
  let changed = false;
  const approvals = current.approvals.map((existing) => {
    const auth = byRequest.get(existing.requestId);
    if (!auth) return existing;
    const nextApproval: ApprovalView = {
      ...existing,
      canDecide: auth.canDecide,
      ...(auth.expiresAt !== undefined ? { expiresAt: auth.expiresAt } : {}),
      ...(auth.summary !== undefined ? { summary: auth.summary } : {}),
      ...(auth.cannotDecideReason !== undefined ? { cannotDecideReason: auth.cannotDecideReason } : {}),
    };
    if (
      nextApproval.canDecide === existing.canDecide &&
      nextApproval.expiresAt === existing.expiresAt &&
      nextApproval.summary === existing.summary &&
      nextApproval.cannotDecideReason === existing.cannotDecideReason
    ) {
      return existing;
    }
    changed = true;
    return nextApproval;
  });
  return changed ? { ...current, approvals } : current;
}

/**
 * Apply one event. Returns the same object when the event was already seen,
 * so callers can skip re-rendering duplicate or overlapping deliveries.
 */
export function applyRunEvent(
  activity: RunActivity,
  event: NormalizedRunEvent,
  options: { frameId?: string } = {},
): RunActivity {
  const frameId = options.frameId ?? event.id;
  if (frameId && activity.seenEventIds.includes(frameId)) return activity;
  const data = event.data;
  const type = event.type;
  const seenEventIds = frameId ? [...activity.seenEventIds, frameId] : activity.seenEventIds;
  const next = cloneActivity(activity);
  next.seenEventIds = seenEventIds;
  next.updatedAt = Math.max(activity.updatedAt, event.timestampMs ?? 0);
  if (frameId) next.cursor = frameId;

  const agentVersion = num(data.agentVersion) ?? num(data.agent_version);
  if (agentVersion !== undefined) next.agentVersion = agentVersion;
  const draftRevision = num(data.draftRevision) ?? num(data.draft_revision);
  if (draftRevision !== undefined) next.draftRevision = draftRevision;
  if (str(data.deploymentId)) next.deploymentId = str(data.deploymentId);
  if (next.startedAt === undefined && event.timestampMs !== undefined) next.startedAt = event.timestampMs;

  // A terminal run never applies late or contradictory work, including a
  // second terminal status from an overlapping replay source.
  if (activity.terminal) {
    return next;
  }

  const toolName = str(data.toolName) ?? str(data.tool) ?? "tool";
  const mcpServerName = str(data.mcpServerName);
  const mcpToolName = str(data.mcpToolName);
  const provenance = {
    ...(mcpServerName ? { mcpServerName } : {}),
    ...(mcpToolName ? { mcpToolName } : {}),
  };
  const callId = str(data.callId) ?? str(data.opId) ?? str(data.toolCallId);
  const turn = integer(data.turn);
  const simulated =
    /simulat|sandbox/i.test(str(data.effect) ?? "") || data.simulated === true;
  const toolMatch = (label: string): StepMatch => ({
    id: toolStepId(callId, toolName),
    kind: "tool",
    ...(callId ? { callId } : {}),
    ...(turn !== undefined ? { turn } : {}),
    toolName,
    ...provenance,
    label,
    simulated,
  });

  switch (type) {
    case "context.usage":
      if (typeof data.estimatedInputTokens === "number" && Number.isFinite(data.estimatedInputTokens) &&
          typeof data.contextWindow === "number" && Number.isFinite(data.contextWindow) && data.contextWindow > 0) {
        next.contextUsage = { estimatedInputTokens: Math.max(0, data.estimatedInputTokens), contextWindow: data.contextWindow };
      }
      break;
    case "reasoning.delta":
      // Private provider reasoning is never accumulated or rendered.
      break;
    case "message.completed": {
      next.phase = next.phase === "queued" || next.phase === "waiting" ? "working" : next.phase;
      delete next.retrying;
      applyMessageCompleted(next, data, event.id);
      break;
    }
    case "text.delta":
      next.phase =
        next.phase === "queued" || next.phase === "waiting" ? "working" : next.phase;
      delete next.retrying;
      markTextEvent(next, event);
      break;
    case "run.accepted":
    case "run.created":
    case "run.queued":
      setPhase(next, "queued");
      break;
    case "run.started":
    case "run.started.working":
      setPhase(next, "working");
      next.runStatus = "running";
      delete next.retrying;
      break;
    case "turn.started":
    case "message.started":
      setPhase(next, "working");
      delete next.retrying;
      break;
    case "run.retry_scheduled":
    case "run.retrying":
    case "run.retried": {
      if (!isActivityTerminal(next)) {
        setPhase(next, "working");
        const attempt = integer(data.attempt) ?? next.retrying?.attempt ?? 1;
        const delayMs = integer(data.delayMs);
        next.retrying = {
          attempt: Math.max(1, attempt),
          ...(delayMs !== undefined ? { delayMs } : {}),
        };
        next.runStatus = "retrying";
      }
      break;
    }
    case "run.waiting": {
      setPhase(next, "waiting");
      next.runStatus = "waiting";
      delete next.retrying;
      const approvalPayload = data.pendingApprovals ?? data.approvals;
      if (Array.isArray(approvalPayload)) {
        const incoming = safeApprovals(approvalPayload, next.approvals);
        next.approvals = mergeApprovalsInto([], incoming, true);
        for (const approval of next.approvals) {
          const step = ensureApprovalStep(next.steps, approval);
          if (!TERMINAL_STEP_STATES.has(step.state) && step.state !== "running") {
            step.state = "waiting";
            step.label = toolActionLabel(approval.toolName, "waiting");
          }
          step.events.push(`approval:${approval.requestId}`);
        }
      }
      break;
    }
    case "approval.requested": {
      const requestId = str(data.requestId);
      if (!requestId) break;
      const approval = parseApproval(
        {
          ...data,
          requestId,
          callId: str(data.callId),
          toolName: str(data.toolName),
        },
        next.approvals.find((entry) => entry.requestId === requestId),
      );
      if (approval) {
        const existingIndex = next.approvals.findIndex((entry) => entry.requestId === requestId);
        if (existingIndex >= 0) next.approvals[existingIndex] = approval;
        else next.approvals.push(approval);
        const step = ensureApprovalStep(next.steps, approval);
        if (!TERMINAL_STEP_STATES.has(step.state) && step.state !== "running") {
          step.state = "waiting";
          step.label = toolActionLabel(approval.toolName, "waiting");
        }
        step.events.push(type);
        if (approval.callId) step.callId = approval.callId;
        if (approval.toolName) step.toolName = approval.toolName;
      }
      break;
    }
    case "pendingApprovals":
    case "pending.approvals": {
      const payload = Array.isArray(data.pendingApprovals)
        ? data.pendingApprovals
        : Array.isArray(data.approvals)
          ? data.approvals
          : undefined;
      if (payload) {
        const incoming = safeApprovals(payload, next.approvals);
        next.approvals = mergeApprovalsInto([], incoming, true);
        for (const approval of next.approvals) {
          const step = ensureApprovalStep(next.steps, approval);
          if (!TERMINAL_STEP_STATES.has(step.state) && step.state !== "running") {
            step.state = "waiting";
            step.label = toolActionLabel(approval.toolName, "waiting");
          }
        }
        if (next.approvals.length > 0) setPhase(next, "waiting");
      }
      break;
    }
    case "approval.decided": {
      const requestId = str(data.requestId);
      if (!requestId) break;
      const approval = next.approvals.find((entry) => entry.requestId === requestId);
      next.approvals = next.approvals.filter((entry) => entry.requestId !== requestId);
      const approved = data.approved === true;
      const step = findApprovalStep(next, approval);
      if (step) {
        step.events.push(type);
        if (approved) {
          step.approved = true;
          if (!TERMINAL_STEP_STATES.has(step.state) && step.state !== "running") {
            step.state = "pending";
            step.label = toolActionLabel(step.toolName, "waiting");
          }
        } else {
          step.state = "denied";
          step.approved = false;
          step.label = toolActionLabel(step.toolName, "denied");
          step.error = str(data.reason) ?? "Denied";
          if (event.timestampMs !== undefined) step.endedAt = event.timestampMs;
          next.hasErrors = true;
        }
      }
      if (next.approvals.length === 0 && next.phase === "waiting") setPhase(next, "working");
      break;
    }
    case "approval.expired": {
      const requestId = str(data.requestId);
      if (!requestId) break;
      const approval = next.approvals.find((entry) => entry.requestId === requestId);
      next.approvals = next.approvals.filter((entry) => entry.requestId !== requestId);
      const step =
        findApprovalStep(next, approval) ??
        next.steps.find((candidate) => candidate.events.includes(`approval:${requestId}`));
      if (step) {
        step.state = "expired";
        step.error = step.error ?? "Approval expired";
        step.label = toolActionLabel(step.toolName, "expired");
        step.events.push(type);
        if (event.timestampMs !== undefined) step.endedAt = event.timestampMs;
      }
      next.hasErrors = true;
      break;
    }
    case "approval.escalated": {
      break;
    }
    case "run.handoff":
      next.terminal = true;
      next.runStatus = "handoff";
      next.finishedAt = event.timestampMs ?? next.finishedAt;
      next.approvals = [];
      delete next.retrying;
      closeOpenSteps(next, "done", next.finishedAt);
      break;
    case "run.paused":
      setPhase(next, "paused");
      next.runStatus = "paused";
      break;
    case "run.followup_queued":
    case "run.steered":
      setPhase(next, "working");
      delete next.retrying;
      break;
    case "run.completed":
      setPhase(next, "completed");
      next.terminal = true;
      next.finishedAt = event.timestampMs ?? next.finishedAt ?? (next.updatedAt > 0 ? next.updatedAt : undefined);
      next.runStatus = "completed";
      next.approvals = [];
      delete next.retrying;
      closeOpenSteps(next, "done", next.finishedAt);
      break;
    case "run.failed":
      setPhase(next, "failed");
      next.terminal = true;
      next.hasErrors = true;
      next.finishedAt = event.timestampMs ?? next.finishedAt ?? (next.updatedAt > 0 ? next.updatedAt : undefined);
      next.runStatus = "failed";
      next.approvals = [];
      delete next.retrying;
      closeOpenSteps(next, "failed", next.finishedAt);
      break;
    case "run.cancelled":
      setPhase(next, "cancelled");
      next.terminal = true;
      next.finishedAt = event.timestampMs ?? next.finishedAt ?? (next.updatedAt > 0 ? next.updatedAt : undefined);
      next.runStatus = "cancelled";
      next.approvals = [];
      delete next.retrying;
      closeOpenSteps(next, "cancelled", next.finishedAt);
      break;
    case "provider.resolved":
    case "provider.served":
      break;
    case "tool.requested": {
      const step = upsertStep(next.steps, toolMatch(toolActionLabel(toolName, "requested", provenance)), type);
      noteStepSeen(step, event.timestampMs);
      if (!TERMINAL_STEP_STATES.has(step.state)) {
        if (step.state !== "running" && step.state !== "waiting" && step.state !== "pending") {
          step.state = "pending";
          step.label = toolActionLabel(toolName, "requested", {
            mcpServerName: step.mcpServerName,
            mcpToolName: step.mcpToolName,
          });
        } else if (step.state === "pending") {
          step.label = toolActionLabel(toolName, "requested", {
            mcpServerName: step.mcpServerName,
            mcpToolName: step.mcpToolName,
          });
        }
      }
      if (next.phase === "queued") setPhase(next, "working");
      break;
    }
    case "tool.started": {
      const explicitAttempt = integer(data.attempt);
      const previousAttempt = next.steps.find(
        (candidate) => candidate.id === toolStepId(callId, toolName),
      )?.attempt;
      const attempt = Math.max(1, explicitAttempt ?? Math.max(1, previousAttempt ?? 0));
      const step = upsertStep(next.steps, toolMatch(toolActionLabel(toolName, "running", provenance)), type);
      // Out-of-order or overlapping deliveries must not regress a terminal
      // outcome; only a newer server-confirmed attempt may start again.
      const existingTerminal =
        TERMINAL_STEP_STATES.has(step.state) && attempt <= Math.max(step.attempt, 1);
      if (!existingTerminal) {
        step.started = true;
        step.state = "running";
        delete step.approved;
        delete step.error;
        step.label = toolActionLabel(toolName, "running", {
          mcpServerName: step.mcpServerName,
          mcpToolName: step.mcpToolName,
        });
        if (event.timestampMs !== undefined) {
          if (step.startedAt === undefined || attempt > 1) step.startedAt = event.timestampMs;
        }
        step.endedAt = undefined;
        const record = markAttemptStart(step, attempt, event.timestampMs);
        delete record.outcome;
        delete record.error;
      }
      setPhase(next, "working");
      delete next.retrying;
      break;
    }
    case "tool.retried": {
      const explicitAttempt = integer(data.attempt);
      const step = upsertStep(next.steps, toolMatch(toolActionLabel(toolName, "requested", provenance)), type);
      if (TERMINAL_STEP_STATES.has(step.state) && step.attempt > (explicitAttempt ?? 0)) break;
      const attempt = Math.max(1, explicitAttempt ?? step.attempt ?? 1);
      step.approved = false;
      step.state = "pending";
      step.label = toolActionLabel(toolName, "requested", {
        mcpServerName: step.mcpServerName,
        mcpToolName: step.mcpToolName,
      });
      step.error = undefined;
      const reason = str(data.reason);
      markAttemptEnd(step, attempt, event.timestampMs, "failed", reason);
      noteStepSeen(step, event.timestampMs);
      break;
    }
    case "tool.completed":
    case "tool.failed": {
      const step = upsertStep(next.steps, toolMatch(toolActionLabel(toolName, "done", provenance)), type);
      const failed = type === "tool.failed" || data.isError === true;
      const specific =
        step.state === "denied" ||
        step.state === "timed_out" ||
        step.state === "expired" ||
        step.state === "cancelled";
      const newerAttempt =
        integer(data.attempt) !== undefined && integer(data.attempt)! > step.attempt;
      const regressive =
        TERMINAL_STEP_STATES.has(step.state) &&
        !newerAttempt &&
        step.endedAt !== undefined &&
        event.timestampMs !== undefined &&
        event.timestampMs < step.endedAt;
      if (!specific && !regressive) {
        if (!TERMINAL_STEP_STATES.has(step.state) || newerAttempt) {
          step.state = failed ? "failed" : "done";
          step.label = toolActionLabel(toolName, failed ? "failed" : "done", {
            mcpServerName: step.mcpServerName,
            mcpToolName: step.mcpToolName,
          });
          delete step.approved;
          if (failed) {
            next.hasErrors = true;
            const message = str(data.message) ?? str(data.error) ?? str(data.reason);
            if (message) step.error = message;
          } else {
            delete step.error;
          }
          if (event.timestampMs !== undefined) step.endedAt = event.timestampMs;
          markAttemptEnd(
            step,
            Math.max(1, integer(data.attempt) ?? step.attempt),
            event.timestampMs,
            step.state,
            failed ? step.error : undefined,
          );
        }
      }
      break;
    }
    case "tool.denied": {
      const step = upsertStep(next.steps, toolMatch(toolActionLabel(toolName, "denied", provenance)), type);
      step.started = false;
      step.approved = false;
      step.state = "denied";
      step.label = toolActionLabel(toolName, "denied", {
        mcpServerName: step.mcpServerName,
        mcpToolName: step.mcpToolName,
      });
      step.error = str(data.reason);
      next.hasErrors = true;
      if (event.timestampMs !== undefined) step.endedAt = event.timestampMs;
      markAttemptEnd(step, Math.max(1, integer(data.attempt) ?? step.attempt), event.timestampMs, "denied", step.error);
      break;
    }
    case "tool.timed_out": {
      const step = upsertStep(next.steps, toolMatch(toolActionLabel(toolName, "timed_out", provenance)), type);
      step.state = "timed_out";
      step.label = toolActionLabel(toolName, "timed_out", {
        mcpServerName: step.mcpServerName,
        mcpToolName: step.mcpToolName,
      });
      step.error = str(data.reason) ?? str(data.message) ?? "Timed out";
      next.hasErrors = true;
      if (event.timestampMs !== undefined) step.endedAt = event.timestampMs;
      markAttemptEnd(step, Math.max(1, integer(data.attempt) ?? step.attempt), event.timestampMs, "timed_out", step.error);
      break;
    }
    case "context.retrieval": {
      const knowledge = integer(data.knowledgeCount) ?? integer(data.passages) ?? integer(data.count) ?? 0;
      const memory = integer(data.memoryCount) ?? 0;
      const parts: string[] = [];
      if (knowledge > 0) parts.push(`Retrieved ${knowledge} passage${knowledge === 1 ? "" : "s"}`);
      if (memory > 0) parts.push(`Read ${memory} memory item${memory === 1 ? "" : "s"}`);
      const label = parts.join(" · ") || "Reading documents";
      const step = upsertStep(
        next.steps,
        {
          id: `knowledge:${event.id}`,
          kind: "knowledge",
          ...(turn !== undefined ? { turn } : {}),
          label,
        },
        type,
      );
      step.state = "done";
      noteStepSeen(step, event.timestampMs);
      if (event.timestampMs !== undefined) step.endedAt = event.timestampMs;
      break;
    }
    case "context.retrieval_failed": {
      const reason = str(data.reason);
      const step = upsertStep(
        next.steps,
        {
          id: `knowledge:failed:${event.id}`,
          kind: "knowledge",
          ...(turn !== undefined ? { turn } : {}),
          label: "Reading documents",
        },
        type,
      );
      step.state = "failed";
      if (reason) step.error = reason;
      noteStepSeen(step, event.timestampMs);
      next.hasErrors = true;
      break;
    }
    case "model.started": {
      const modelCallId = str(data.callId);
      if (!modelCallId) break;
      setPhase(next, "working");
      delete next.retrying;
      const step = upsertStep(
        next.steps,
        {
          id: `model:${modelCallId}`,
          kind: "model",
          callId: modelCallId,
          ...(turn !== undefined ? { turn } : {}),
          label: "Writing response",
        },
        type,
      );
      const attempt = Math.max(1, integer(data.attempt) ?? (step.attempt || 1));
      step.started = true;
      step.state = "running";
      step.label = "Writing response";
      if (event.timestampMs !== undefined) {
        if (step.startedAt === undefined || attempt > 1) step.startedAt = event.timestampMs;
        step.endedAt = undefined;
      }
      markAttemptStart(step, attempt, event.timestampMs);
      break;
    }
    case "model.completed":
    case "model.failed": {
      const modelCallId = str(data.callId);
      if (!modelCallId) break;
      const failed = type === "model.failed";
      const step = upsertStep(
        next.steps,
        {
          id: `model:${modelCallId}`,
          kind: "model",
          callId: modelCallId,
          ...(turn !== undefined ? { turn } : {}),
          label: "Writing response",
        },
        type,
      );
      if (!TERMINAL_STEP_STATES.has(step.state)) {
        step.state = failed ? "failed" : "done";
        step.label = "Writing response";
        if (event.timestampMs !== undefined) step.endedAt = event.timestampMs;
        markAttemptEnd(
          step,
          Math.max(1, integer(data.attempt) ?? step.attempt),
          event.timestampMs,
          step.state,
        );
        if (failed) next.hasErrors = true;
      }
      break;
    }
    case "run.delegated": {
      const childRunId = str(data.childRunId);
      const childAgentId = str(data.childAgentId);
      const step = upsertStep(
        next.steps,
        {
          id: childRunId ? `child:${childRunId}` : `child:${event.id}`,
          kind: "child",
          ...(childRunId ? { callId: childRunId } : {}),
          label: childAgentId ? `Delegated to ${childAgentId}` : "Delegated task",
        },
        type,
      );
      noteStepSeen(step, event.timestampMs);
      if (!TERMINAL_STEP_STATES.has(step.state)) {
        step.state = "progress";
      }
      if (next.phase === "queued") setPhase(next, "working");
      break;
    }
    case "closed":
      // Authorization loss or stream close is transport state, not an outcome.
      break;
    default:
      // Unknown future events stay ignored; they must never fabricate success.
      break;
  }

  syncStepGroups(next);
  if (event.timestampMs !== undefined) next.updatedAt = Math.max(next.updatedAt, event.timestampMs);
  return next;
}

/** Merge persisted replay records into an existing live state. */
export function applyReplay(activity: RunActivity, events: readonly unknown[]): RunActivity {
  let next = activity;
  for (const event of events) {
    const normalized = normalizeRunEvent(event, "replay");
    if (!normalized) continue;
    next = applyRunEvent(next, normalized, { frameId: normalized.id });
  }
  return { ...next, replayComplete: true };
}

export function isSubstantiveStep(step: ActivityStep): boolean {
  return (
    step.kind !== "model" ||
    step.state === "failed" ||
    step.state === "timed_out" ||
    step.attempts.length > 1
  );
}

/** Count user-visible actions only: routine model calls, deltas, statuses and repeat attempts excluded. */
export function activityStepCount(activity: RunActivity): number {
  const substantive = activity.steps.filter(isSubstantiveStep).length;
  return substantive > 0
    ? substantive
    : activity.steps.length > 0 && activity.steps.every((step) => step.kind === "model")
      ? 0
      : Math.max(0, activity.summaryStepCount ?? 0);
}

/** Apply a compact transcript summary without inventing detailed steps. */
export function applyActivitySummary(activity: RunActivity, summary: ActivitySummary | null | undefined): RunActivity {
  if (!summary) return activity;
  let next = cloneActivity(activity);
  if (typeof summary.stepCount === "number" && Number.isFinite(summary.stepCount)) {
    next.summaryStepCount = Math.max(0, Math.trunc(summary.stepCount));
  }
  if (typeof summary.durationMs === "number" && Number.isFinite(summary.durationMs)) {
    next.summaryDurationMs = Math.max(0, Math.trunc(summary.durationMs));
  }
  if (summary.hasErrors) next.hasErrors = true;
  if (summary.status) next = applyRunStatus(next, summary.status);
  return next;
}

export function mergeSummary(activity: RunActivity, summary: ActivitySummary | undefined | null): RunActivity {
  return applyActivitySummary(activity, summary);
}

export function activityFromSummary(
  runId: string,
  mode: RunActivityMode,
  summary?: ActivitySummary | null,
  scope?: Partial<RunScope>,
): RunActivity {
  return applyActivitySummary(createRunActivity({ ...(scope ?? {}), runId }, mode), summary);
}

export function formatDuration(ms: number | undefined): string {
  if (ms === undefined || !Number.isFinite(ms) || ms < 0) return "";
  if (ms < 1000) return `${Math.max(0, Math.round(ms))}ms`;
  if (ms < 10_000) return `${(ms / 1000).toFixed(1)}s`;
  if (ms < 60_000) return `${Math.round(ms / 1000)}s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1000);
  return `${minutes}m ${seconds}s`;
}

/** Classify the start boundary a run event proves. An absent start stays "Requested". */
export function startBoundary(type: string): "requested" | "started" | "outcome" | undefined {
  if (type === "tool.requested" || type === "tool.preflight") return "requested";
  if (type === "tool.started") return "started";
  if (
    type === "tool.completed" ||
    type === "tool.failed" ||
    type === "tool.denied" ||
    type === "tool.timed_out"
  ) {
    return "outcome";
  }
  return undefined;
}

/** Frozen elapsed time for terminal runs, otherwise wall time to `now`. */
export function elapsedSince(activity: RunActivity, now: number): number | undefined {
  if (activity.startedAt !== undefined) {
    const end =
      activity.finishedAt ??
      (isActivityTerminal(activity) ? activity.updatedAt || activity.startedAt : now);
    return Math.max(0, end - activity.startedAt);
  }
  if (activity.summaryDurationMs !== undefined) return Math.max(0, activity.summaryDurationMs);
  return undefined;
}

/** Duration of one user-visible step; never invented before a confirmed start. */
export function stepDuration(step: ActivityStep, now: number): number | undefined {
  const start = step.startedAt;
  if (start === undefined) return undefined;
  if (step.endedAt !== undefined) return Math.max(0, step.endedAt - start);
  if (step.state === "running" || step.state === "waiting") return Math.max(0, now - start);
  return undefined;
}

/** A single shared status label for one step row. */
export function stepStateLabel(step: ActivityStep): string {
  switch (step.state) {
    case "done":
      return "done";
    case "failed":
      return "failed";
    case "denied":
      return "denied";
    case "timed_out":
      return "timed out";
    case "expired":
      return "expired";
    case "cancelled":
      return "stopped";
    case "waiting":
      return "waiting for approval";
    case "pending":
      if (step.approved) return "approved";
      return step.events.includes("tool.requested") || step.toolName ? "requested" : "queued";
    case "progress":
      return "working";
    default:
      return "running";
  }
}

export interface ActivityHeadline {
  title: string;
  tone: "neutral" | "success" | "warning" | "danger";
}

/** The single source of truth for the compact Chat headline. */
export function activityHeadline(activity: RunActivity): ActivityHeadline {
  const approvals = activity.approvals.length;
  if (activity.runStatus === "handoff") return { title: "Handed off", tone: "neutral" };
  if (activity.phase === "waiting") {
    return {
      title:
        approvals > 0
          ? approvals === 1
            ? "Waiting for approval"
            : `Waiting for ${approvals} approvals`
          : "Waiting",
      tone: "warning",
    };
  }
  if (activity.phase === "paused") return { title: "Paused", tone: "warning" };
  if (activity.phase === "failed") return { title: "Run failed", tone: "danger" };
  if (activity.phase === "cancelled") return { title: "Stopped", tone: "neutral" };
  if (activity.phase === "completed") {
    const count = activityStepCount(activity);
    return {
      title: count > 0 ? `Completed · ${count} step${count === 1 ? "" : "s"}` : "Completed",
      tone: "success",
    };
  }
  if (activity.retrying) {
    return { title: "Retrying", tone: "warning" };
  }
  const running = activity.steps.filter((step) => step.state === "running");
  if (running.length > 1) {
    return { title: `Working on ${running.length} tasks`, tone: "neutral" };
  }
  if (running.length === 1 && running[0]) {
    return { title: running[0].label, tone: "neutral" };
  }
  const waiting = activity.steps.find((step) => step.state === "waiting");
  if (waiting) return { title: waiting.label, tone: "warning" };
  if (activity.phase === "queued") return { title: "Queued", tone: "neutral" };
  return { title: "Working", tone: "neutral" };
}

export type NoticeKind =
  | "stream_interrupted"
  | "stream_closed"
  | "approval_expired"
  | "approval_stale"
  | "approval_forbidden"
  | "offline"
  | "recovered";

export interface ActivityNotice {
  kind: NoticeKind;
  message: string;
  tone: "warning" | "danger" | "neutral";
}

/**
 * A dropped stream is transport state: it never implies cancellation or
 * completion, so it is never rendered as a run outcome.
 */
export function streamNotice(state: string | null | undefined, running: boolean): ActivityNotice | null {
  if (!running) return null;
  if (state === "reconnecting") {
    return {
      kind: "stream_interrupted",
      message: "Reconnecting… the run continues on the server.",
      tone: "warning",
    };
  }
  if (state === "disconnected" || state === "closed") {
    return {
      kind: "stream_closed",
      message: "Live updates stopped. The run may still be active.",
      tone: "warning",
    };
  }
  return null;
}

export function approvalNotice(outcome: "expired" | "stale" | "forbidden" | "error"): ActivityNotice {
  if (outcome === "expired") {
    return { kind: "approval_expired", message: "This request expired.", tone: "neutral" };
  }
  if (outcome === "forbidden") {
    return {
      kind: "approval_forbidden",
      message: "You do not have access to decide this request.",
      tone: "danger",
    };
  }
  if (outcome === "stale") {
    return { kind: "approval_stale", message: "This request is no longer pending.", tone: "neutral" };
  }
  return {
    kind: "approval_stale",
    message: "Could not confirm the decision. Check the request state and retry.",
    tone: "danger",
  };
}

/** Classify a decision failure so the UI re-reads state instead of retrying. */
export function decisionFailureKind(status: number | undefined): "expired" | "stale" | "forbidden" | "error" {
  if (status === 409 || status === 404) return "stale";
  if (status === 403 || status === 401) return "forbidden";
  if (status === 410) return "expired";
  return "error";
}

/** Delay the detailed rail so fast text-only replies stay uncluttered. */
export function shouldDeferActivity(activity: RunActivity, ageMs: number): boolean {
  if (isActivityTerminal(activity)) return false;
  if (activity.steps.length > 0 || activity.approvals.length > 0) return false;
  return ageMs < 350;
}

export interface ActivityDisclosure {
  kind: "hidden" | "compact" | "full";
  defaultExpanded: boolean;
  /** Maximum retained rows until the reader asks for earlier steps. */
  bound: number;
  /** Keep unresolved failures, denials, timeouts, expiries and approvals visible. */
  pinnedStepIds: string[];
}

const RAIL_DEFER_MS = 350;
const RAIL_BOUND = 8;

/**
 * Decide whether this run shows an activity rail at all. A short text-only
 * reply stays uncluttered, a fast reply is deferred briefly to avoid flicker,
 * and unresolved outcomes are never hidden behind the collapse default.
 */
export function evaluateActivityDisclosure(
  activity: RunActivity,
  options: { deferUntilMs?: number; now: number; startedAtMs?: number },
): ActivityDisclosure {
  const completedRun = activity.phase === "completed";
  const pinnedStepIds = completedRun
    ? []
    : activity.steps
        .filter((step) => PINNED_STATES.has(step.state))
        .map((step) => step.id);
  const summaryCount = Math.max(0, activity.summaryStepCount ?? 0);
  const hasSubstantiveDetail =
    activity.steps.some(isSubstantiveStep) || activity.approvals.length > 0;
  const hasActivity = hasSubstantiveDetail || summaryCount > 0;
  const summaryOnly =
    !activity.steps.some(isSubstantiveStep) &&
    activity.approvals.length === 0 &&
    summaryCount > 0;
  const terminal = isActivityTerminal(activity);
  const hasPinned = pinnedStepIds.length > 0 || activity.approvals.length > 0;

  if (terminal && !hasActivity && (completedRun || !activity.hasErrors)) {
    return { kind: "hidden", defaultExpanded: false, bound: RAIL_BOUND, pinnedStepIds };
  }
  const startedAt = activity.startedAt ?? options.startedAtMs;
  const age =
    startedAt !== undefined ? Math.max(0, options.now - startedAt) : Number.POSITIVE_INFINITY;
  if (
    !terminal &&
    !hasActivity &&
    age < Math.max(RAIL_DEFER_MS, options.deferUntilMs ?? 0)
  ) {
    return { kind: "hidden", defaultExpanded: false, bound: RAIL_BOUND, pinnedStepIds };
  }
  if (!hasActivity) {
    // Failed/cancelled runs with no tool detail still keep their outcome visible.
    return { kind: "compact", defaultExpanded: false, bound: RAIL_BOUND, pinnedStepIds };
  }
  if (summaryOnly) {
    // Historical summaries stay collapsed until the reader asks for detail.
    return { kind: "full", defaultExpanded: false, bound: RAIL_BOUND, pinnedStepIds };
  }
  if (!terminal) {
    return { kind: "full", defaultExpanded: true, bound: RAIL_BOUND, pinnedStepIds };
  }
  return {
    kind: "full",
    defaultExpanded: completedRun ? false : hasPinned || activity.hasErrors,
    bound: RAIL_BOUND,
    pinnedStepIds,
  };
}

/** Bound long lists while always retaining pinned failures/waits on non-completed runs. Routine model calls stay out of Chat rows. */
export function visibleActivitySteps(
  activity: RunActivity,
  options: { bound?: number; showEarlier?: boolean } = {},
): { steps: ActivityStep[]; hiddenCount: number; hiddenIds: string[] } {
  const bound = Math.max(1, options.bound ?? RAIL_BOUND);
  const steps = activity.steps.filter(isSubstantiveStep);
  if (steps.length === 0) {
    return { steps: [], hiddenCount: 0, hiddenIds: [] };
  }
  if (options.showEarlier || steps.length <= bound) {
    return { steps: [...steps], hiddenCount: 0, hiddenIds: [] };
  }
  const pinFailures = activity.phase !== "completed";
  const selected = new Set<number>();
  for (let index = steps.length - bound; index < steps.length; index += 1) selected.add(index);
  if (pinFailures) {
    steps.forEach((step, index) => {
      if (PINNED_STATES.has(step.state)) selected.add(index);
    });
  }
  const indexes = [...selected].sort((a, b) => a - b);
  const hiddenIds: string[] = [];
  steps.forEach((step, index) => {
    if (!selected.has(index)) hiddenIds.push(step.id);
  });
  return {
    steps: indexes.map((index) => steps[index]!).filter(Boolean),
    hiddenCount: hiddenIds.length,
    hiddenIds,
  };
}

/** Attempt history for one logical step, oldest first. */
export function stepAttemptHistory(step: ActivityStep): StepAttempt[] {
  return [...step.attempts].sort((a, b) => a.attempt - b.attempt);
}

export function attemptStateLabel(attempt: StepAttempt): string {
  if (attempt.outcome === "done") return "done";
  if (attempt.outcome === "failed") return "failed";
  if (attempt.outcome === "denied") return "denied";
  if (attempt.outcome === "timed_out") return "timed out";
  if (attempt.outcome === "cancelled") return "stopped";
  if (attempt.outcome === "expired") return "expired";
  return attempt.startedAt !== undefined ? "interrupted" : "pending";
}

export function simulatedLabel(activity: RunActivity): boolean {
  return activity.mode === "draft";
}
