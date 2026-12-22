import type { PlaygroundModelSelection } from "../types";

export type PlaygroundMode = "draft" | "live";
export type PlaygroundChatRole = "user" | "assistant";
export type PlaygroundMessageStatus = "pending" | "streaming" | "done" | "stopped" | "failed";

export interface PlaygroundProviderInfo {
  model?: string;
  actualModel?: string;
  connectionId?: string | null;
  presetId?: string;
  credentialVersion?: number | null;
}

export interface PlaygroundChatMessage {
  id: string;
  role: PlaygroundChatRole;
  content: string;
  trace?: string;
  status?: PlaygroundMessageStatus;
  createdAt: number;
}

export interface PlaygroundMemorySettings {
  subjectType: string;
  subjectId: string;
  temporary: boolean;
}

export interface PlaygroundThread {
  id: string;
  messages: PlaygroundChatMessage[];
  input: string;
  error: string | null;
  lastPrompt: string | null;
  actualProvider: PlaygroundProviderInfo | null;
  /** Per-chat model selection. Null inherits the agent/deployed model. */
  modelOverride: PlaygroundModelSelection | null;
  memory: PlaygroundMemorySettings;
  /** Real Agent Server session ID for this Live conversation. */
  sessionId: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface PlaygroundTargetState {
  threads: PlaygroundThread[];
  activeThreadId: string;
}

export interface PlaygroundAgentState {
  mode: PlaygroundMode;
  draft: PlaygroundTargetState;
  live: PlaygroundTargetState;
}

let idSequence = 0;

export function nextPlaygroundId(prefix: string): string {
  idSequence += 1;
  return `${prefix}-${Date.now().toString(36)}-${idSequence.toString(36)}`;
}

export function createEmptyMemorySettings(): PlaygroundMemorySettings {
  return { subjectType: "", subjectId: "", temporary: false };
}

export function createThread(overrides: Partial<PlaygroundThread> = {}): PlaygroundThread {
  const now = Date.now();
  return {
    id: overrides.id ?? nextPlaygroundId("thread"),
    messages: overrides.messages ?? [],
    input: overrides.input ?? "",
    error: overrides.error ?? null,
    lastPrompt: overrides.lastPrompt ?? null,
    actualProvider: overrides.actualProvider ?? null,
    modelOverride: overrides.modelOverride ?? null,
    memory: { ...createEmptyMemorySettings(), ...(overrides.memory ?? {}) },
    sessionId: overrides.sessionId ?? null,
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
  };
}

export function createTargetState(initialThread?: PlaygroundThread): PlaygroundTargetState {
  const thread = initialThread ?? createThread();
  return { threads: [thread], activeThreadId: thread.id };
}

export function createAgentState(options: { draftThread?: PlaygroundThread; liveThread?: PlaygroundThread } = {}): PlaygroundAgentState {
  return {
    mode: "draft",
    draft: createTargetState(options.draftThread),
    live: createTargetState(options.liveThread),
  };
}

export function activeThreadOf(target: PlaygroundTargetState): PlaygroundThread {
  return target.threads.find((thread) => thread.id === target.activeThreadId) ?? target.threads[0]!;
}

export function updateThread(
  target: PlaygroundTargetState,
  threadId: string,
  updater: (thread: PlaygroundThread) => PlaygroundThread,
): PlaygroundTargetState {
  let changed = false;
  const threads = target.threads.map((thread) => {
    if (thread.id !== threadId) return thread;
    const next = updater(thread);
    if (next !== thread) changed = true;
    return next;
  });
  return changed ? { ...target, threads } : target;
}

export function updateActiveThread(
  target: PlaygroundTargetState,
  updater: (thread: PlaygroundThread) => PlaygroundThread,
): PlaygroundTargetState {
  return updateThread(target, activeThreadOf(target).id, updater);
}

export function selectThread(target: PlaygroundTargetState, threadId: string): PlaygroundTargetState {
  if (target.activeThreadId === threadId) return target;
  if (!target.threads.some((thread) => thread.id === threadId)) return target;
  return { ...target, activeThreadId: threadId };
}

export function addThread(target: PlaygroundTargetState, thread: PlaygroundThread): PlaygroundTargetState {
  return {
    threads: [thread, ...target.threads.filter((item) => item.id !== thread.id)],
    activeThreadId: thread.id,
  };
}

export function isThreadPristine(thread: PlaygroundThread): boolean {
  return (
    thread.messages.length === 0 &&
    thread.input.trim() === "" &&
    thread.error === null &&
    thread.lastPrompt === null &&
    thread.sessionId === null &&
    thread.actualProvider === null &&
    thread.modelOverride === null
  );
}

export function deriveConversationTitle(messages: readonly PlaygroundChatMessage[]): string {
  const firstUser = messages.find((message) => message.role === "user" && message.content.trim());
  if (!firstUser) return "New chat";
  const firstLine = firstUser.content.split(/\r?\n/).find((line) => line.trim()) ?? "";
  const plain = firstLine
    .replace(/!\[[^\]]*]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)]\([^)]*\)/g, "$1")
    .replace(/[#>*_`~|]+/g, " ")
    .replace(/^\s*(?:[-+*]|\d+[.)])\s+/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!plain) return "New chat";
  return plain.length > 48 ? `${plain.slice(0, 47).trimEnd()}…` : plain;
}

export const DRAFT_CONTEXT_MAX_MESSAGES = 8;
export const DRAFT_CONTEXT_MAX_CHARS = 6000;
export const DRAFT_CONTEXT_MESSAGE_MAX_CHARS = 1600;

export interface DraftContextOptions {
  maxMessages?: number;
  maxChars?: number;
  maxMessageChars?: number;
  /** Exclude the message currently being retried so it is not duplicated as history. */
  excludeMessageId?: string;
}

/**
 * Draft test runs execute in a fresh sandbox session per request. To let a
 * follow-up in the same thread continue naturally, recent completed turns from
 * that thread are included as bounded user-visible context. A thread's first
 * prompt is sent verbatim with no context wrapper.
 */
export function buildDraftTestContent(
  messages: readonly PlaygroundChatMessage[],
  prompt: string,
  options: DraftContextOptions = {},
): string {
  const maxMessages = Math.max(0, options.maxMessages ?? DRAFT_CONTEXT_MAX_MESSAGES);
  const maxChars = Math.max(0, options.maxChars ?? DRAFT_CONTEXT_MAX_CHARS);
  const maxMessageChars = Math.max(1, options.maxMessageChars ?? DRAFT_CONTEXT_MESSAGE_MAX_CHARS);
  const history = messages.filter((message) => {
    if (message.id === options.excludeMessageId) return false;
    if (!message.content.trim()) return false;
    if (message.role === "user") return true;
    return message.status !== "pending" && message.status !== "streaming" && message.status !== "failed";
  });
  if (history.length === 0 || maxMessages === 0 || maxChars === 0) return prompt;

  const selected: string[] = [];
  let used = 0;
  for (let index = history.length - 1; index >= 0 && selected.length < maxMessages; index -= 1) {
    const message = history[index]!;
    const speaker = message.role === "user" ? "User" : "Assistant";
    let body = message.content.trim();
    if (body.length > maxMessageChars) {
      body = `${body.slice(0, maxMessageChars - 1).trimEnd()}…`;
    }
    const line = `${speaker}: ${body}`;
    if (used + line.length > maxChars) {
      const remaining = maxChars - used;
      if (selected.length === 0 && remaining > speaker.length + 3) {
        const clipped = `${line.slice(0, remaining - 1).trimEnd()}…`;
        selected.unshift(clipped);
        used += clipped.length;
      }
      break;
    }
    selected.unshift(line);
    used += line.length;
  }
  if (selected.length === 0) return prompt;

  return [
    "Continue this draft test conversation. Use the bounded recent transcript only as context for the latest user message.",
    "",
    "<conversation_context>",
    ...selected,
    "</conversation_context>",
    "",
    "<latest_user_message>",
    prompt,
    "</latest_user_message>",
  ].join("\n");
}

const playgroundAgentStates = new Map<string, PlaygroundAgentState>();
const clearedListeners = new Set<() => void>();

export function getPlaygroundAgentState(key: string): PlaygroundAgentState | undefined {
  return playgroundAgentStates.get(key);
}

export function setPlaygroundAgentState(key: string, state: PlaygroundAgentState): void {
  playgroundAgentStates.set(key, state);
}

export function clearPlaygroundState(): void {
  playgroundAgentStates.clear();
  for (const listener of [...clearedListeners]) listener();
}

export function subscribePlaygroundCleared(listener: () => void): () => void {
  clearedListeners.add(listener);
  return () => {
    clearedListeners.delete(listener);
  };
}

function sanitizeTarget(target: PlaygroundTargetState): { target: PlaygroundTargetState; changed: boolean } {
  let changed = false;
  const threads = target.threads.map((thread) => {
    if (!thread.messages.some((message) => message.status === "pending" || message.status === "streaming")) {
      return thread;
    }
    changed = true;
    return {
      ...thread,
      messages: thread.messages.map((message) =>
        message.status === "pending" || message.status === "streaming"
          ? {
              ...message,
              status: "stopped" as const,
              trace: message.trace ? `${message.trace} · interrupted` : "Stream interrupted",
            }
          : message,
      ),
    };
  });
  return { target: changed ? { ...target, threads } : target, changed };
}

/** Mark any leftover in-flight messages as stopped when a cached view is restored. */
export function sanitizeInterruptedAgentState(state: PlaygroundAgentState): PlaygroundAgentState {
  const draft = sanitizeTarget(state.draft);
  const live = sanitizeTarget(state.live);
  if (!draft.changed && !live.changed) return state;
  return { ...state, draft: draft.target, live: live.target };
}
