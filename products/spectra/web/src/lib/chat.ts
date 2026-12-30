import type { ExecutionStep } from "@kasitek-labs/ui/chat";
import { ApiError, managedFetch } from "./managed";
import type { WorkflowClient } from "./workflow";
import type { WorkflowProfile, WorkflowTarget } from "./types";

export type ChatRuntimeKind = "nexus" | "agno" | "http-json" | "fixture" | "codex" | "opencode" | "unsupported";

export type ChatSubjectRef =
  | { kind: "target"; targetId: string }
  | { kind: "profile_installation"; installationId: string }
  | { kind: "profile"; profileId: string; revision?: number; installationId?: string; environmentId?: string }
  | { kind: "agent_server_agent"; connectionId: string; agentId: string; versionId?: string; deploymentId?: string };

export interface ChatCapabilities {
  streaming: boolean;
  approvals: boolean;
  cancel: boolean;
  trace: boolean;
  multiTurn: boolean;
}

export interface ChatSubject {
  key: string;
  kind: "profile_installation" | "profile" | "target" | "agent_server_agent";
  label: string;
  subtitle?: string;
  runtimeKind: ChatRuntimeKind;
  supported: boolean;
  unavailableCode?: string;
  unavailableReason?: string;
  capabilities: ChatCapabilities;
  ref: ChatSubjectRef;
  profileId?: string;
  profileRevision?: number;
  installationId?: string;
  targetId?: string;
  connectionId?: string;
  agentId?: string;
  model?: string;
}

export interface ChatActivityStep {
  id: string;
  parentId?: string;
  kind?: "tool" | "subagent" | "step";
  name: string;
  description?: string;
  status: "pending" | "running" | "success" | "error" | "denied" | "cancelled" | "awaiting-approval";
  durationMs?: number;
  error?: string;
}

export interface ChatTraceStep extends ChatActivityStep {
  input?: unknown;
  output?: unknown;
  meta?: string;
}

export interface ChatApproval {
  requestId: string;
  toolName: string;
  summary?: string;
  expiresAt?: string;
  canDecide: boolean;
  status: "pending" | "approved" | "denied" | "expired";
}

export interface ChatTurnTrace {
  runtimeKind: ChatRuntimeKind;
  latencyMs?: number;
  costUsd?: number;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  upstreamRunId?: string;
  upstreamSessionId?: string;
  steps: ChatTraceStep[];
}

export interface ChatTurn {
  id: string;
  role: "user" | "assistant";
  content: string;
  reasoning?: string;
  status: "done" | "streaming" | "stopped" | "failed";
  createdAt: string;
  error?: string;
  activitySteps?: ChatActivityStep[];
  approvals?: ChatApproval[];
  trace?: ChatTurnTrace;
}

export interface ChatSessionSummary {
  id: string;
  workspaceId: string;
  subjectKey: string;
  subject: ChatSubject;
  model?: string;
  turnCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ChatSessionDetail extends ChatSessionSummary {
  turns: ChatTurn[];
}

export type ChatStreamEvent =
  | {
      type: "session.ready";
      sessionId: string;
      turnId: string;
      runtimeKind: ChatRuntimeKind;
      capabilities: ChatCapabilities;
    }
  | { type: "text.delta"; turnId: string; delta: string }
  | { type: "reasoning.delta"; turnId: string; delta: string }
  | { type: "activity.step"; turnId: string; step: ChatActivityStep }
  | { type: "approval.requested"; turnId: string; approval: ChatApproval }
  | {
      type: "approval.resolved";
      turnId: string;
      requestId: string;
      decision: "approved" | "denied" | "expired";
    }
  | { type: "turn.completed"; turnId: string; turn: ChatTurn }
  | { type: "turn.error"; turnId: string; code: string; message: string };

const KNOWN_CHAT_EVENT_TYPES = new Set<ChatStreamEvent["type"]>([
  "session.ready",
  "text.delta",
  "reasoning.delta",
  "activity.step",
  "approval.requested",
  "approval.resolved",
  "turn.completed",
  "turn.error",
]);

const DISABLED_CAPABILITIES: ChatCapabilities = {
  streaming: false,
  approvals: false,
  cancel: false,
  trace: false,
  multiTurn: false,
};

const DIRECT_UNAVAILABLE_REASON =
  "This self-hosted Direct server does not expose interactive chat routes yet. Use Jobs to evaluate this agent or connect through a Managed workspace.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function isAbortError(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && (error as { name?: string }).name === "AbortError");
}

function stripSseFieldSpace(value: string): string {
  return value.startsWith(" ") ? value.slice(1) : value;
}

function dispatchSseFrame(rawFrame: string, onEvent: (event: ChatStreamEvent) => void): void {
  const frame = rawFrame.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (!frame.trim()) return;
  let eventName = "";
  const dataLines: string[] = [];
  for (const line of frame.split("\n")) {
    if (!line || line.startsWith(":")) continue;
    if (line.startsWith("event:")) {
      eventName = stripSseFieldSpace(line.slice(6)).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(stripSseFieldSpace(line.slice(5)));
    }
  }
  if (dataLines.length === 0) return;
  let parsed: unknown;
  try {
    parsed = JSON.parse(dataLines.join("\n"));
  } catch {
    return;
  }
  if (!isRecord(parsed)) return;
  const candidateType = eventName && eventName !== "message" ? eventName : typeof parsed.type === "string" ? parsed.type : "";
  if (!KNOWN_CHAT_EVENT_TYPES.has(candidateType as ChatStreamEvent["type"])) return;
  onEvent({ ...parsed, type: candidateType } as ChatStreamEvent);
}

export interface SpectraSseParser {
  push(chunk: string): void;
  finish(): void;
}

/**
 * Incremental SSE parser that buffers incomplete frames across arbitrary chunk
 * boundaries (including split CRLF sequences and multi-line data fields).
 */
export function createSpectraSseParser(onEvent: (event: ChatStreamEvent) => void): SpectraSseParser {
  let buffer = "";
  let ended = false;

  const drain = (flush: boolean): void => {
    buffer = buffer.replace(/\r\n/g, "\n");
    if (flush) buffer = buffer.replace(/\r/g, "\n");
    // Convert standalone CR followed by non-EOF non-LF when not flushing.
    let boundary = buffer.indexOf("\n\n");
    while (boundary >= 0) {
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      dispatchSseFrame(frame, onEvent);
      boundary = buffer.indexOf("\n\n");
    }
    if (flush && buffer.trim()) {
      const remainder = buffer;
      buffer = "";
      dispatchSseFrame(remainder, onEvent);
    }
  };

  return {
    push(chunk: string): void {
      if (ended || !chunk) return;
      buffer += chunk;
      drain(false);
    },
    finish(): void {
      if (ended) return;
      ended = true;
      drain(true);
    },
  };
}

export async function readSpectraChatStream(
  response: Response,
  onEvent: (event: ChatStreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const reader = response.body?.getReader();
  if (!reader) {
    throw new ApiError(0, "STREAM_UNAVAILABLE", "The chat event stream is not available in this browser.");
  }
  const decoder = new TextDecoder();
  const parser = createSpectraSseParser(onEvent);

  const onAbort = () => {
    void reader.cancel().catch(() => {});
  };
  if (signal) {
    if (signal.aborted) {
      onAbort();
      reader.releaseLock();
      throw new DOMException("Aborted", "AbortError");
    }
    signal.addEventListener("abort", onAbort, { once: true });
  }

  try {
    for (;;) {
      if (signal?.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }
      const { value, done } = await reader.read();
      if (done) break;
      parser.push(decoder.decode(value, { stream: true }));
    }
    if (signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    parser.push(decoder.decode());
    parser.finish();
  } finally {
    if (signal) signal.removeEventListener("abort", onAbort);
    reader.releaseLock();
  }
}

async function managedJson<T>(
  path: string,
  options: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  const response = await managedFetch(path, options);
  return (await response.json()) as T;
}

export interface ListChatSessionsFilters {
  subjectKey?: string;
  targetId?: string;
  profileId?: string;
  installationId?: string;
}

export const spectraChatApi = {
  async listChatSubjects(workspaceId: string, signal?: AbortSignal): Promise<ChatSubject[]> {
    const result = await managedJson<{ subjects: ChatSubject[] }>(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/chat/subjects`,
      { signal },
    );
    return Array.isArray(result.subjects) ? result.subjects : [];
  },

  async listChatSessions(
    workspaceId: string,
    filters: ListChatSessionsFilters = {},
    signal?: AbortSignal,
  ): Promise<ChatSessionSummary[]> {
    const params = new URLSearchParams();
    if (filters.subjectKey) params.set("subjectKey", filters.subjectKey);
    if (filters.targetId) params.set("targetId", filters.targetId);
    if (filters.profileId) params.set("profileId", filters.profileId);
    if (filters.installationId) params.set("installationId", filters.installationId);
    const query = params.toString();
    const result = await managedJson<{ sessions: ChatSessionSummary[] }>(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/chat/sessions${query ? `?${query}` : ""}`,
      { signal },
    );
    return Array.isArray(result.sessions) ? result.sessions : [];
  },

  async createChatSession(
    workspaceId: string,
    body: { subject: ChatSubjectRef; model?: string },
    signal?: AbortSignal,
  ): Promise<ChatSessionDetail> {
    const result = await managedJson<{ session: ChatSessionDetail }>(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/chat/sessions`,
      { method: "POST", body, signal },
    );
    return result.session;
  },

  async getChatSession(
    workspaceId: string,
    sessionId: string,
    signal?: AbortSignal,
  ): Promise<ChatSessionDetail> {
    const result = await managedJson<{ session: ChatSessionDetail }>(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/chat/sessions/${encodeURIComponent(sessionId)}`,
      { signal },
    );
    return result.session;
  },

  async deleteChatSession(
    workspaceId: string,
    sessionId: string,
    signal?: AbortSignal,
  ): Promise<{ ok: true }> {
    return await managedJson<{ ok: true }>(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/chat/sessions/${encodeURIComponent(sessionId)}`,
      { method: "DELETE", signal },
    );
  },

  async streamChatMessage(
    workspaceId: string,
    sessionId: string,
    body: { content: string; clientRequestId?: string },
    onEvent: (event: ChatStreamEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const response = await managedFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/chat/sessions/${encodeURIComponent(sessionId)}/messages`,
      {
        method: "POST",
        headers: { accept: "text/event-stream" },
        body,
        signal,
      },
    );
    await readSpectraChatStream(response, onEvent, signal);
  },

  async stopChatSession(
    workspaceId: string,
    sessionId: string,
    signal?: AbortSignal,
  ): Promise<{ ok: true; stopped: boolean }> {
    return await managedJson<{ ok: true; stopped: boolean }>(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/chat/sessions/${encodeURIComponent(sessionId)}/stop`,
      { method: "POST", body: {}, signal },
    );
  },

  async decideChatApproval(
    workspaceId: string,
    sessionId: string,
    requestId: string,
    body: { decision: "approve" | "deny"; reason?: string },
    signal?: AbortSignal,
  ): Promise<{ ok: true; decision: "approved" | "denied" }> {
    return await managedJson<{ ok: true; decision: "approved" | "denied" }>(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/chat/sessions/${encodeURIComponent(sessionId)}/approvals/${encodeURIComponent(requestId)}`,
      { method: "POST", body, signal },
    );
  },

  async getChatTurnTrace(
    workspaceId: string,
    sessionId: string,
    turnId: string,
    signal?: AbortSignal,
  ): Promise<{ turnId: string; trace: ChatTurnTrace }> {
    return await managedJson<{ turnId: string; trace: ChatTurnTrace }>(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/chat/sessions/${encodeURIComponent(sessionId)}/turns/${encodeURIComponent(turnId)}/trace`,
      { signal },
    );
  },
};

function targetKindToChatRuntime(kind: string): ChatRuntimeKind {
  if (kind === "nexus" || kind === "agno" || kind === "http-json" || kind === "fixture" || kind === "codex" || kind === "opencode") {
    return kind;
  }
  return "unsupported";
}

function readTargetModel(target: WorkflowTarget): string | undefined {
  const model = target.config.model;
  return typeof model === "string" && model.trim() ? model.trim() : undefined;
}

function readTargetSubtitle(target: WorkflowTarget): string {
  const model = readTargetModel(target);
  const url = typeof target.config.url === "string"
    ? target.config.url
    : typeof target.config.baseUrl === "string"
      ? target.config.baseUrl
      : undefined;
  const parts: string[] = [runtimeKindLabel(targetKindToChatRuntime(target.kind))];
  if (model) parts.push(model);
  else if (url) parts.push(url);
  return parts.join(" · ");
}

function profileToDirectSubject(profile: WorkflowProfile, unavailableReason: string): ChatSubject {
  const runtimeKind: ChatRuntimeKind = profile.runtimeKind === "agno" ? "agno" : "nexus";
  const revision = profile.currentRevision > 0 ? profile.currentRevision : undefined;
  return {
    key: `profile:${profile.id}${revision !== undefined ? `@r${revision}` : ""}`,
    kind: "profile",
    label: profile.name || profile.id,
    subtitle: [runtimeKindLabel(runtimeKind), revision !== undefined ? `r${revision}` : "draft"].join(" · "),
    runtimeKind,
    supported: false,
    unavailableCode: "DIRECT_CHAT_UNSUPPORTED",
    unavailableReason,
    capabilities: { ...DISABLED_CAPABILITIES },
    ref: {
      kind: "profile",
      profileId: profile.id,
      ...(revision !== undefined ? { revision } : {}),
    },
    profileId: profile.id,
    ...(revision !== undefined ? { profileRevision: revision } : {}),
  };
}

function targetToDirectSubject(target: WorkflowTarget, unavailableReason: string): ChatSubject {
  const runtimeKind = targetKindToChatRuntime(target.kind);
  const model = readTargetModel(target);
  return {
    key: `target:${target.id}`,
    kind: "target",
    label: target.name || target.id,
    subtitle: readTargetSubtitle(target),
    runtimeKind,
    supported: false,
    unavailableCode: "DIRECT_CHAT_UNSUPPORTED",
    unavailableReason,
    capabilities: { ...DISABLED_CAPABILITIES },
    ref: { kind: "target", targetId: target.id },
    targetId: target.id,
    ...(model ? { model } : {}),
  };
}

export interface DirectListChatSubjectsOptions {
  /** Optional honest probe against the Direct server's `/api/capabilities`. */
  checkChatCapability?: (signal?: AbortSignal) => Promise<boolean>;
}

/**
 * Lists chat subjects from a Direct server connection using its targets and
 * profiles. Direct servers do not expose Spectra interactive chat routes yet,
 * so every subject is marked honestly with `DIRECT_CHAT_UNSUPPORTED`.
 */
export async function directListChatSubjects(
  client: Pick<WorkflowClient, "listTargets" | "listProfiles" | "capabilities">,
  signal?: AbortSignal,
  options: DirectListChatSubjectsOptions = {},
): Promise<ChatSubject[]> {
  let serverAdvertisesChat = false;
  if (options.checkChatCapability) {
    try {
      serverAdvertisesChat = await options.checkChatCapability(signal);
    } catch (error) {
      if (isAbortError(error)) throw error;
      serverAdvertisesChat = false;
    }
  }

  const [profilesResult, targetsResult] = await Promise.allSettled([
    client.capabilities.profiles ? client.listProfiles({}, signal) : Promise.resolve([] as WorkflowProfile[]),
    client.listTargets(signal),
  ]);

  if (profilesResult.status === "rejected" && isAbortError(profilesResult.reason)) {
    throw profilesResult.reason;
  }
  if (targetsResult.status === "rejected" && isAbortError(targetsResult.reason)) {
    throw targetsResult.reason;
  }
  if (profilesResult.status === "rejected" && targetsResult.status === "rejected") {
    throw targetsResult.reason;
  }

  const unavailableReason = serverAdvertisesChat
    ? "This Direct server advertises chat capability, but direct interactive chat transport is not available in this console yet. Use a Managed workspace for live chat."
    : DIRECT_UNAVAILABLE_REASON;

  const profiles = profilesResult.status === "fulfilled" ? profilesResult.value : [];
  const targets = targetsResult.status === "fulfilled" ? targetsResult.value : [];

  return [
    ...profiles.map((profile) => profileToDirectSubject(profile, unavailableReason)),
    ...targets.map((target) => targetToDirectSubject(target, unavailableReason)),
  ];
}

function formatTracePayload(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

/**
 * Projects live activity steps for `ExecutionActivity`. Strictly omits raw
 * `input`, `output`, and `details` payloads (even if present on untrusted objects).
 */
export function chatActivityToExecutionSteps(steps: readonly ChatActivityStep[]): ExecutionStep[] {
  return steps.map((step) => {
    const mapped: ExecutionStep = {
      id: step.id,
      name: step.name,
      status: step.status,
    };
    if (step.parentId !== undefined) mapped.parentId = step.parentId;
    if (step.kind !== undefined) mapped.kind = step.kind;
    if (step.description !== undefined) mapped.description = step.description;
    if (typeof step.durationMs === "number" && Number.isFinite(step.durationMs)) {
      mapped.durationMs = step.durationMs;
    }
    if (step.error !== undefined) mapped.error = step.error;
    return mapped;
  });
}

/**
 * Projects full trace steps (including formatted raw arguments and outputs)
 * exclusively for `ExecutionTrace` when the user opts into inspecting trace.
 */
export function chatTraceToExecutionSteps(trace: ChatTurnTrace): ExecutionStep[] {
  return trace.steps.map((step) => {
    const mapped: ExecutionStep = {
      id: step.id,
      name: step.name,
      status: step.status,
    };
    if (step.parentId !== undefined) mapped.parentId = step.parentId;
    if (step.kind !== undefined) mapped.kind = step.kind;
    if (step.description !== undefined) mapped.description = step.description;
    if (typeof step.durationMs === "number" && Number.isFinite(step.durationMs)) {
      mapped.durationMs = step.durationMs;
    }
    if (step.input !== undefined) mapped.input = formatTracePayload(step.input);
    if (step.output !== undefined) mapped.output = formatTracePayload(step.output);
    if (step.error !== undefined) mapped.error = step.error;
    if (step.meta !== undefined) mapped.meta = step.meta;
    return mapped;
  });
}

export interface ChatSubjectQueryParams {
  installation?: string | null;
  target?: string | null;
  profile?: string | null;
  revision?: string | number | null;
  connection?: string | null;
  agent?: string | null;
}

/**
 * Selects the initial chat subject from URL query params, falling back to the
 * first supported subject or finally the first available subject.
 */
export function selectInitialChatSubject(
  subjects: readonly ChatSubject[],
  params: ChatSubjectQueryParams,
): ChatSubject | null {
  if (subjects.length === 0) return null;

  const installation = params.installation?.trim() || "";
  if (installation) {
    const matched = subjects.find(
      (subject) =>
        subject.installationId === installation ||
        (subject.ref.kind === "profile_installation" && subject.ref.installationId === installation),
    );
    if (matched) return matched;
  }

  const connection = params.connection?.trim() || "";
  const agent = params.agent?.trim() || "";
  if (connection && agent) {
    const matched = subjects.find(
      (subject) =>
        subject.kind === "agent_server_agent" &&
        subject.connectionId === connection &&
        subject.agentId === agent,
    );
    if (matched) return matched;
  }

  const target = params.target?.trim() || "";
  if (target) {
    const matched = subjects.find(
      (subject) =>
        subject.targetId === target ||
        (subject.ref.kind === "target" && subject.ref.targetId === target),
    );
    if (matched) return matched;
  }

  const profile = params.profile?.trim() || "";
  if (profile) {
    const rawRev = params.revision;
    const hasRev = rawRev !== null && rawRev !== undefined && String(rawRev).trim() !== "";
    const revNum = hasRev ? Number(rawRev) : Number.NaN;
    if (Number.isFinite(revNum)) {
      const exactInstalled = subjects.find(
        (subject) => subject.kind === "profile_installation" && subject.profileId === profile && subject.profileRevision === revNum,
      );
      if (exactInstalled) return exactInstalled;
      const exactAny = subjects.find(
        (subject) => subject.profileId === profile && subject.profileRevision === revNum,
      );
      if (exactAny) return exactAny;
    }
    const supportedInstalled = subjects.find(
      (subject) => subject.kind === "profile_installation" && subject.profileId === profile && subject.supported,
    );
    if (supportedInstalled) return supportedInstalled;
    const installed = subjects.find(
      (subject) => subject.kind === "profile_installation" && subject.profileId === profile,
    );
    if (installed) return installed;
    const directProfile = subjects.find((subject) => subject.kind === "profile" && subject.profileId === profile);
    if (directProfile) return directProfile;
    const anyProfile = subjects.find((subject) => subject.profileId === profile);
    if (anyProfile) return anyProfile;
  }

  return subjects.find((subject) => subject.supported) ?? subjects[0] ?? null;
}

export function chatSubjectToQueryParams(subject: ChatSubject): Record<string, string> {
  if (subject.installationId) {
    return {
      ...(subject.profileId ? { profile: subject.profileId } : {}),
      installation: subject.installationId,
    };
  }
  if (subject.targetId) {
    return { target: subject.targetId };
  }
  if (subject.profileId) {
    return {
      profile: subject.profileId,
      ...(subject.profileRevision !== undefined ? { revision: String(subject.profileRevision) } : {}),
    };
  }
  if (subject.kind === "agent_server_agent" && subject.connectionId && subject.agentId) {
    return { connection: subject.connectionId, agent: subject.agentId };
  }
  return {};
}

export function runtimeKindLabel(kind: ChatRuntimeKind): string {
  switch (kind) {
    case "nexus":
      return "Nexus";
    case "agno":
      return "Agno";
    case "http-json":
      return "HTTP JSON";
    case "fixture":
      return "Fixture";
    case "codex":
      return "Codex";
    case "opencode":
      return "OpenCode";
    default:
      return "Read-only";
  }
}

export function mergeActivityStep(
  steps: readonly ChatActivityStep[],
  next: ChatActivityStep,
): ChatActivityStep[] {
  const index = steps.findIndex((item) => item.id === next.id);
  if (index < 0) return [...steps, next];
  const copy = steps.slice();
  copy[index] = next;
  return copy;
}
