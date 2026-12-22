import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleDashed,
  History,
  Menu,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Square,
  Trash2,
  WifiOff,
  Wrench,
  X,
} from "lucide-react";
import { useAgentsUi } from "../context";
import {
  ApiError,
  apiV1,
  errorMessage,
  notifyUnauthorized,
  subscribeNexusTransport,
} from "../api";
import { openConsoleStream, type ConsoleStreamHandle } from "../stream";
import type { AgentFixture, PlaygroundModelSelection } from "../types";
import { Badge, Button, Modal } from "../primitives";
import { MarkdownContent } from "./MarkdownContent";
import { PlaygroundModelPicker } from "./PlaygroundModelPicker";
import { chatHeaderVersion, chatVersionTransitions } from "../agentVersions";
import "../styles/playground-chat.css";

type ChatMode = "live" | "draft";
type MessageStatus = "pending" | "streaming" | "done" | "stopped" | "failed";

interface ChatSummary {
  id: string;
  sessionId?: string;
  title?: string | null;
  titleManual?: boolean;
  titlePending?: boolean;
  mode?: ChatMode;
  archivedAt?: string | null;
  revision?: number;
  lastActivityAt?: string | null;
  updatedAt?: string | null;
  createdAt?: string | null;
  preview?: string | null;
  messageCount?: number;
  model?: string | null;
  modelConnectionId?: string | null;
  draftId?: string | null;
  draftRevision?: number | null;
  draftConfigHash?: string | null;
  deploymentPinned?: boolean;
  deploymentVersion?: number | null;
  activeDeploymentId?: string | null;
  activeVersion?: number | null;
  effectiveDeploymentId?: string | null;
  effectiveVersion?: number | null;
  versionSource?: "pinned" | "active" | "draft" | null;
  agentName?: string | null;
  runState?: string | null;
  latestRunStatus?: string | null;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "tool";
  content: string;
  sequence?: number;
  createdAt?: string;
  metadata?: Record<string, unknown>;
  status?: MessageStatus;
  trace?: string;
  runId?: string | null;
  deploymentId?: string | null;
  version?: number | null;
  versionSource?: "pinned" | "active" | "draft" | null;
}

interface ChatDetail {
  session: ChatSummary & { revision?: number; deploymentId?: string | null; activeAgentId?: string | null };
  messages: ChatMessage[];
  latestRun?: Record<string, any> | null;
  context?: Record<string, any>;
  hasMore?: boolean;
  nextCursor?: string | null;
}

interface ChatErrorState {
  kind: "offline" | "unauthorized" | "not_found" | "error";
  message: string;
  retryKind?: "retry" | "resend" | "reconnect";
}

const ACTIVE_RUN_STATES = new Set(["accepted", "queued", "running", "waiting", "retrying", "paused"]);
let temporarySequence = 0;
function nextTemporaryId(prefix: string): string {
  temporarySequence += 1;
  return `${prefix}-${Date.now().toString(36)}-${temporarySequence.toString(36)}`;
}

function newClientRequestId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  } catch {
    // Fall back below.
  }
  return `chat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function readStoredMode(key: string): ChatMode | null {
  try {
    const value = window.localStorage.getItem(key);
    return value === "live" || value === "draft" ? value : null;
  } catch {
    return null;
  }
}
function storeMode(key: string, mode: ChatMode): void {
  try {
    window.localStorage.setItem(key, mode);
  } catch {
    // Storage can be unavailable in privacy modes.
  }
}
function readCursor(runId: string): string | undefined {
  try {
    return window.sessionStorage.getItem(`nexus.chat.cursor.${runId}`) ?? undefined;
  } catch {
    return undefined;
  }
}
function storeCursor(runId: string, cursor: string): void {
  try {
    window.sessionStorage.setItem(`nexus.chat.cursor.${runId}`, cursor);
  } catch {
    // Ignore storage failures.
  }
}
function clearCursor(runId: string): void {
  try {
    window.sessionStorage.removeItem(`nexus.chat.cursor.${runId}`);
  } catch {
    // Ignore.
  }
}

/**
 * A continuation is only offered for a completed assistant turn the provider
 * stopped for output length, with visible text and no pending tool call. The
 * server persists the same flags, so the affordance survives reload.
 */
function isResumableTruncation(message: ChatMessage | undefined): boolean {
  if (!message || message.role !== "assistant" || !message.content.trim()) return false;
  const metadata = message.metadata;
  if (!metadata) return false;
  if (metadata.truncated !== true || metadata.resumable === false) return false;
  return metadata.finishReason === "max_tokens" || metadata.finishReason === "length";
}

function formatActivity(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const diff = Date.now() - date.getTime();
  if (diff < 60_000) return "Just now";
  if (diff < 3_600_000) return `${Math.round(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.round(diff / 3_600_000)}h ago`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function recencyGroup(value: string | null | undefined): string {
  const date = value ? new Date(value) : new Date(0);
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const time = date.getTime();
  if (time >= startToday) return "Today";
  if (time >= startToday - 86_400_000) return "Yesterday";
  if (time >= startToday - 7 * 86_400_000) return "Previous 7 days";
  return "Older";
}

function groupChats(chats: readonly ChatSummary[]): Array<{ label: string; items: ChatSummary[] }> {
  const groups = new Map<string, ChatSummary[]>();
  for (const chat of chats) {
    const label = recencyGroup(chat.lastActivityAt ?? chat.updatedAt ?? chat.createdAt);
    const items = groups.get(label) ?? [];
    items.push(chat);
    groups.set(label, items);
  }
  return ["Today", "Yesterday", "Previous 7 days", "Older"]
    .map((label) => ({ label, items: groups.get(label) ?? [] }))
    .filter((group) => group.items.length > 0);
}

function chatTitle(chat: ChatSummary | null | undefined, messages?: readonly ChatMessage[]): string {
  if (chat?.title) return chat.title;
  const firstUser = messages?.find((message) => message.role === "user" && message.content.trim());
  if (firstUser) return firstUser.content.trim().slice(0, 48);
  return "New chat";
}

function errorKind(error: unknown): ChatErrorState {
  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 403) {
      return {
        kind: "unauthorized",
        message:
          error.status === 401
            ? "Your session is no longer authorized. Sign in again to view saved chats."
            : error.message || "You do not have access to this chat.",
      };
    }
    if (error.status === 404) return { kind: "not_found", message: error.message || "Chat not found." };
    if (error.status === 0) {
      return { kind: "offline", message: "Unable to reach the Nexus server. Check your connection and retry." };
    }
    return { kind: "error", message: error.message };
  }
  return { kind: "error", message: errorMessage(error) };
}

function isActiveStatus(status: string | null | undefined): boolean {
  return Boolean(status && ACTIVE_RUN_STATES.has(status));
}

function providerTrace(run: Record<string, any> | null | undefined): string | undefined {
  if (!run) return undefined;
  const provider = (run.provider ?? {}) as Record<string, any>;
  const actual =
    (typeof provider.actualModel === "string" && provider.actualModel) ||
    (typeof provider.model === "string" && provider.model) ||
    (typeof run.resolved_model === "string" && run.resolved_model) ||
    undefined;
  const requested = typeof provider.requestedModel === "string" ? provider.requestedModel : undefined;
  const modelText = actual
    ? requested && requested !== actual
      ? `served ${actual} · requested ${requested}`
      : actual
    : "";
  const parts = [
    run.mode === "draft" ? `Draft${run.draft_revision ? ` v${run.draft_revision}` : ""}` : "Live",
    modelText,
    typeof run.status === "string" ? run.status : "",
    typeof run.attempt === "number" && run.attempt > 1 ? `attempt ${run.attempt}` : "",
    typeof run.id === "string" ? `run ${run.id.slice(0, 8)}` : "",
  ].filter(Boolean);
  return parts.join(" · ");
}

export function AgentChat({
  agent,
  canTest,
  canInvoke,
  runtimeMode,
}: {
  agent: AgentFixture;
  canTest: boolean;
  canInvoke: boolean;
  runtimeMode: "fixture" | "live";
}) {
  const { session, runtimeMode: storeRuntimeMode, route, navigate, pushToast } = useAgentsUi();
  const routeSearch = useMemo(() => {
    const query = (route ?? "").split("?")[1] ?? "";
    return new URLSearchParams(query);
  }, [route]);
  const routeChatId = routeSearch.get("chat");
  const routeModeValue = routeSearch.get("mode");
  const routeMode: ChatMode | null =
    routeModeValue === "live" || routeModeValue === "draft" ? routeModeValue : null;
  const identityKey = `${storeRuntimeMode ?? runtimeMode}:${session?.tenantId ?? "anon"}:${session?.principalId ?? "anon"}:${agent.id}`;
  const modeStorageKey = `nexus.chat.mode.${identityKey}`;
  const initialMode: ChatMode =
    routeMode ?? readStoredMode(modeStorageKey) ?? (agent.liveVersion !== null ? "live" : "draft");

  const [mode, setMode] = useState<ChatMode>(initialMode);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [archivedView, setArchivedView] = useState(false);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<ChatErrorState | null>(null);
  const [persistenceAvailable, setPersistenceAvailable] = useState(true);
  const [selectedChatId, setSelectedChatId] = useState<string | null>(routeChatId);
  const selectedChatIdRef = useRef<string | null>(selectedChatId);
  selectedChatIdRef.current = selectedChatId;
  const [detail, setDetail] = useState<ChatDetail | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [latestRun, setLatestRun] = useState<Record<string, any> | null>(null);
  const [contextInfo, setContextInfo] = useState<Record<string, any> | null>(null);
  const [loadingChat, setLoadingChat] = useState(false);
  const [chatError, setChatError] = useState<ChatErrorState | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [running, setRunning] = useState(false);
  const runningRef = useRef(running);
  runningRef.current = running;
  const [streamState, setStreamState] = useState<"connecting" | "open" | "reconnecting" | "disconnected" | null>(null);
  const [input, setInput] = useState("");
  const [pendingModel, setPendingModel] = useState<PlaygroundModelSelection | null>(null);
  const [pendingProvider, setPendingProvider] = useState<Record<string, any> | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [openMenuChatId, setOpenMenuChatId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ChatSummary | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [historyDrawerOpen, setHistoryDrawerOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [offline, setOffline] = useState(typeof navigator !== "undefined" ? navigator.onLine === false : false);
  const [unauthorized, setUnauthorized] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [reloadTick, setReloadTick] = useState(0);
  const [reconnectNonce, setReconnectNonce] = useState(0);
  const [lastAttempt, setLastAttempt] = useState<{
    text: string;
    clientRequestId: string;
    chatId: string | null;
  } | null>(null);
  const [sending, setSending] = useState(false);

  const streamRef = useRef<ConsoleStreamHandle | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const streamRunIdRef = useRef<string | null>(null);
  const activeAssistantIdRef = useRef<string | null>(null);
  const requestSeqRef = useRef(0);
  const logRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const pinnedToBottomRef = useRef(true);
  const lastScrollKeyRef = useRef("");
  const lastViewChatRef = useRef<string | null>(null);
  const olderScrollRef = useRef<{ height: number; top: number } | null>(null);
  const autoSelectedRef = useRef(false);
  const transportEpochRef = useRef(0);

  const closeStream = useCallback(() => {
    streamRunIdRef.current = null;
    activeAssistantIdRef.current = null;
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;
    streamRef.current?.close();
    streamRef.current = null;
    setStreamState(null);
  }, []);

  const rememberMode = useCallback(
    (next: ChatMode) => {
      setMode(next);
      storeMode(modeStorageKey, next);
    },
    [modeStorageKey],
  );

  useEffect(() => {
    if (!openMenuChatId) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest(".chat-history-actions")) return;
      setOpenMenuChatId(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenMenuChatId(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openMenuChatId]);

  const chatPath = useCallback(
    (chatId: string | null, nextMode: ChatMode) => {
      const query = new URLSearchParams();
      if (chatId) query.set("chat", chatId);
      query.set("mode", nextMode);
      return `/agents/${encodeURIComponent(agent.id)}/chat?${query.toString()}`;
    },
    [agent.id],
  );

  const selectChat = useCallback(
    (chatId: string | null, nextMode: ChatMode, options: { replace?: boolean } = {}) => {
      setSelectedChatId(chatId);
      selectedChatIdRef.current = chatId;
      rememberMode(nextMode);
      setHistoryDrawerOpen(false);
      const target = chatPath(chatId, nextMode);
      if (options.replace) {
        try {
          const currentRoute = (route ?? "").split("?")[0];
          if (window.location.hash.startsWith("#/") || !window.location.pathname.endsWith(currentRoute)) {
            const nextUrl = `${window.location.pathname}${window.location.search}#${target}`;
            window.history.replaceState({ ...(window.history.state ?? {}) }, "", nextUrl);
            window.dispatchEvent(new HashChangeEvent("hashchange"));
          } else {
            const basePath = window.location.pathname.slice(
              0,
              window.location.pathname.length - currentRoute.length,
            );
            window.history.replaceState({ ...(window.history.state ?? {}) }, "", `${basePath}${target}`);
            window.dispatchEvent(new PopStateEvent("popstate", { state: window.history.state }));
          }
        } catch {
          navigate(target);
        }
      } else {
        navigate(target);
      }
    },
    [chatPath, navigate, rememberMode, route],
  );

  // Identity and transport changes clear all visible chat state immediately.
  useEffect(() => {
    const reset = () => {
      closeStream();
      requestSeqRef.current += 1;
      setChats([]);
      setSelectedChatId(null);
      selectedChatIdRef.current = null;
      setDetail(null);
      setMessages([]);
      setLatestRun(null);
      setContextInfo(null);
      setChatError(null);
      setListError(null);
      setInput("");
      setPendingModel(null);
      setPendingProvider(null);
      setRunning(false);
      setUnauthorized(false);
      setOffline(typeof navigator !== "undefined" ? navigator.onLine === false : false);
      setHistoryDrawerOpen(false);
      setSearch("");
      autoSelectedRef.current = false;
      transportEpochRef.current += 1;
      setReloadTick((value) => value + 1);
    };
    const unsubscribe = subscribeNexusTransport(reset);
    return () => unsubscribe();
  }, [closeStream]);

  useEffect(() => {
    const goOnline = () => setOffline(false);
    const goOffline = () => setOffline(true);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  // Load history list for the selected mode.
  useEffect(() => {
    const controller = new AbortController();
    const epoch = transportEpochRef.current;
    setListLoading(true);
    setListError(null);
    const query = new URLSearchParams({
      agentId: agent.id,
      mode,
      limit: "50",
      ...(archivedView ? { archived: "true" } : {}),
      ...(debouncedSearch ? { q: debouncedSearch } : {}),
    });
    apiV1<{ sessions: ChatSummary[]; nextCursor?: string | null }>(
      "GET",
      `/v1/sessions?${query.toString()}`,
      undefined,
      { signal: controller.signal, skipUnauthorizedHandler: true },
    )
      .then((payload) => {
        if (controller.signal.aborted || epoch !== transportEpochRef.current) return;
        setPersistenceAvailable(true);
        setChats(payload.sessions ?? []);
        setListLoading(false);
        if (
          !autoSelectedRef.current &&
          !selectedChatIdRef.current &&
          !routeChatId &&
          !archivedView &&
          !debouncedSearch &&
          (payload.sessions?.length ?? 0) > 0
        ) {
          autoSelectedRef.current = true;
          const newest = payload.sessions[0]!;
          selectChat(newest.id, (newest.mode as ChatMode) ?? mode, { replace: true });
        }
      })
      .catch((error) => {
        if (controller.signal.aborted || epoch !== transportEpochRef.current) return;
        setListLoading(false);
        if (error instanceof ApiError && (error.status === 404 || error.status === 405)) {
          setPersistenceAvailable(false);
          setChats([]);
          return;
        }
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
          setUnauthorized(true);
          setListError(errorKind(error));
          return;
        }
        const state = errorKind(error);
        if (state.kind === "offline") setOffline(true);
        setListError(state);
      });
    return () => controller.abort();
  }, [agent.id, mode, debouncedSearch, archivedView, reloadTick, routeChatId, selectChat]);

  // Route changes (back/forward or direct links) update the selected chat.
  useEffect(() => {
    if (routeChatId === selectedChatIdRef.current) return;
    setSelectedChatId(routeChatId);
    selectedChatIdRef.current = routeChatId;
    if (routeMode) setMode(routeMode);
    if (routeChatId) autoSelectedRef.current = true;
  }, [routeChatId, routeMode]);

  const refreshList = useCallback(() => {
    setReloadTick((value) => value + 1);
  }, []);

  const loadChatDetail = useCallback(
    async (
      chatId: string,
      options: { initial?: boolean; signal?: AbortSignal } = {},
    ): Promise<ChatDetail | null> => {
      const response = await apiV1<ChatDetail>(
        "GET",
        `/v1/sessions/${encodeURIComponent(chatId)}`,
        undefined,
        { signal: options.signal, skipUnauthorizedHandler: true },
      );
      if (selectedChatIdRef.current !== chatId) return null;
      setDetail(response);
      setMessages(
        (response.messages ?? []).map((message) => ({
          ...message,
          status: (message.status as MessageStatus | undefined) ?? "done",
        })),
      );
      setLatestRun(response.latestRun ?? null);
      setContextInfo(response.context ?? null);
      setHasMore(response.hasMore === true);
      setNextCursor(response.nextCursor ?? null);
      setPendingModel(null);
      setPendingProvider(null);
      if (response.session?.mode === "live" || response.session?.mode === "draft") {
        if (response.session.mode !== modeRef.current) rememberMode(response.session.mode);
      }
      if (options.initial) setInput("");
      return response;
    },
    [rememberMode],
  );

  const titleRefreshTimers = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const titleRefreshToken = useRef(0);
  const clearTitleRefresh = useCallback(() => {
    titleRefreshToken.current += 1;
    for (const timer of titleRefreshTimers.current) clearTimeout(timer);
    titleRefreshTimers.current = [];
  }, []);
  useEffect(() => () => clearTitleRefresh(), [clearTitleRefresh]);
  const scheduleTitleRefresh = useCallback(
    (chatId: string) => {
      clearTitleRefresh();
      const token = titleRefreshToken.current;
      const delays = [600, 1500, 3000, 5000, 8000, 12000, 15000, 18000];
      const check = async (index: number) => {
        if (titleRefreshToken.current !== token) return;
        try {
          const response = await apiV1<ChatDetail>(
            "GET",
            `/v1/sessions/${encodeURIComponent(chatId)}`,
            undefined,
            { skipUnauthorizedHandler: true },
          );
          if (titleRefreshToken.current !== token) return;
          if (response.session?.titlePending !== true) {
            refreshList();
            if (selectedChatIdRef.current === chatId && !runningRef.current) {
              void loadChatDetail(chatId).catch(() => undefined);
            }
            return;
          }
        } catch {
          // Transient errors: try again on the next delayed poll.
        }
        if (index + 1 < delays.length) {
          const timer = setTimeout(() => {
            void check(index + 1);
          }, delays[index + 1]!);
          titleRefreshTimers.current.push(timer);
        }
      };
      const timer = setTimeout(() => {
        void check(0);
      }, delays[0]!);
      titleRefreshTimers.current.push(timer);
    },
    [clearTitleRefresh, loadChatDetail, refreshList],
  );

  // Attach SSE stream for a run, resuming from the last stored cursor.
  const attachRunStream = useCallback(
    (runId: string, chatId: string, assistantId: string) => {
      closeStream();
      streamRunIdRef.current = runId;
      activeAssistantIdRef.current = assistantId;
      const abort = new AbortController();
      streamAbortRef.current = abort;
      setStreamState("connecting");
      const cursor = readCursor(runId);
      const handle = openConsoleStream({
        url: `/ui/run-events/stream?runId=${encodeURIComponent(runId)}`,
        signal: abort.signal,
        ...(cursor ? { lastEventId: cursor } : {}),
        maxRetries: 4,
        baseDelayMs: 500,
        onUnauthorized: () => {
          setUnauthorized(true);
          setRunning(false);
          runningRef.current = false;
          setChatError({
            kind: "unauthorized",
            message: "Your access changed while this reply was running.",
          });
          notifyUnauthorized();
        },
        onStateChange: (state) => {
          if (streamRunIdRef.current !== runId) return;
          if (state === "connecting") setStreamState("connecting");
          else if (state === "open") setStreamState("open");
          else if (state === "reconnecting") setStreamState("reconnecting");
          else if (state === "closed") {
            if (streamRunIdRef.current === runId && runningRef.current) {
              setStreamState("disconnected");
              setChatError({
                kind: offline ? "offline" : "error",
                message: "The live connection was interrupted. Reconnect to reconcile the run.",
                retryKind: "reconnect",
              });
            }
          }
        },
        onEvent: (event) => {
          if (streamRunIdRef.current !== runId) return;
          if (event.id) storeCursor(runId, event.id);
          const frame = (event.parsed ?? {}) as Record<string, any>;
          const data =
            frame && typeof frame.data === "object" && frame.data !== null
              ? (frame.data as Record<string, any>)
              : frame;
          const type = event.event ?? String(frame.type ?? data.type ?? "");
          if (data.runId && String(data.runId) !== runId) return;
          if (type === "text.delta" && typeof data.delta === "string") {
            const delta = data.delta;
            setMessages((current) =>
              current.map((message) =>
                message.id === assistantId
                  ? {
                      ...message,
                      content: message.content + delta,
                      status: "streaming",
                    }
                  : message,
              ),
            );
            setAnnouncement("");
          } else if (type.startsWith("tool.")) {
            const toolName =
              (typeof data.toolName === "string" && data.toolName) ||
              (typeof data.tool === "string" && data.tool) ||
              "tool";
            const toolState = type.split(".")[1] ?? "event";
            setMessages((current) =>
              current.map((message) =>
                message.id === assistantId
                  ? { ...message, trace: `${message.trace ? `${message.trace} · ` : ""}${toolName} ${toolState}` }
                  : message,
              ),
            );
          } else if (type === "provider.resolved" || type === "provider.served") {
            setPendingProvider((previous) => ({
              ...(previous ?? {}),
              ...(typeof data.model === "string" ? { model: data.model } : {}),
              ...(typeof data.actualModel === "string" ? { actualModel: data.actualModel } : {}),
              ...(typeof data.connectionId === "string" || data.connectionId === null
                ? { connectionId: data.connectionId }
                : {}),
              ...(typeof data.presetId === "string" ? { presetId: data.presetId } : {}),
            }));
          } else if (type === "run.completed") {
            if (streamRunIdRef.current !== runId) return;
            clearCursor(runId);
            closeStream();
            setRunning(false);
            runningRef.current = false;
            setSending(false);
            setLastAttempt(null);
            const finishReason = typeof data.finishReason === "string" ? data.finishReason : null;
            if (finishReason) {
              setMessages((current) =>
                current.map((message) =>
                  message.id === assistantId
                    ? {
                        ...message,
                        metadata: {
                          ...message.metadata,
                          finishReason,
                          ...(finishReason === "max_tokens" ? { truncated: true, resumable: true } : {}),
                        },
                      }
                    : message,
                ),
              );
            }
            setAnnouncement("Assistant replied.");
            void loadChatDetail(chatId).catch(() => undefined);
            refreshList();
            scheduleTitleRefresh(chatId);
          } else if (type === "run.failed") {
            if (streamRunIdRef.current !== runId) return;
            clearCursor(runId);
            closeStream();
            setRunning(false);
            runningRef.current = false;
            setSending(false);
            const message = typeof data.message === "string" ? data.message : "The run ended before completing.";
            setMessages((current) =>
              current.map((message) =>
                message.id === assistantId
                  ? { ...message, status: "failed", trace: message.trace ?? "failed" }
                  : message,
              ),
            );
            setChatError({ kind: "error", message, retryKind: "retry" });
            void loadChatDetail(chatId).catch(() => undefined);
            refreshList();
          } else if (type === "run.cancelled") {
            if (streamRunIdRef.current !== runId) return;
            clearCursor(runId);
            closeStream();
            setRunning(false);
            runningRef.current = false;
            setSending(false);
            setMessages((current) =>
              current.map((message) =>
                message.id === assistantId && !message.content
                  ? { ...message, status: "stopped", trace: "stopped" }
                  : message.id === assistantId
                    ? { ...message, status: "stopped" }
                    : message,
              ),
            );
            setAnnouncement("Run stopped.");
            void loadChatDetail(chatId).catch(() => undefined);
            refreshList();
          }
        },
      });
      streamRef.current = handle;
    },
    [closeStream, loadChatDetail, offline, refreshList, scheduleTitleRefresh],
  );

  // Load the selected chat whenever selection changes.
  useEffect(() => {
    requestSeqRef.current += 1;
    const seq = requestSeqRef.current;
    closeStream();
    setChatError(null);
    setContextInfo(null);
    setHasMore(false);
    setNextCursor(null);
    setPendingProvider(null);
    if (!selectedChatId) {
      setDetail(null);
      setMessages([]);
      setLatestRun(null);
      setLoadingChat(false);
      setRunning(false);
      runningRef.current = false;
      setSending(false);
      setInput("");
      return;
    }
    setLoadingChat(true);
    setMessages([]);
    setDetail(null);
    const controller = new AbortController();
    (async () => {
      try {
        const response = await loadChatDetail(selectedChatId, { initial: true, signal: controller.signal });
        if (!response || seq !== requestSeqRef.current) return;
        const active = isActiveStatus(response.latestRun?.status);
        if (active && typeof response.latestRun?.id === "string") {
          const assistantId = `pending-assistant-${response.latestRun.id}`;
          setMessages((current) => [
            ...current,
            ...(current.some((message) => message.id === assistantId)
              ? []
              : [
                  {
                    id: assistantId,
                    role: "assistant" as const,
                    content: "",
                    status: "streaming" as const,
                    trace: providerTrace(response.latestRun),
                    createdAt: new Date().toISOString(),
                  },
                ]),
          ]);
          setRunning(true);
          runningRef.current = true;
          attachRunStream(response.latestRun.id, selectedChatId, assistantId);
        } else {
          setRunning(false);
          runningRef.current = false;
          if (response.latestRun?.status === "failed" && response.latestRun?.error) {
            const error = response.latestRun.error as Record<string, unknown>;
            const message =
              typeof error.message === "string" ? error.message : "The last run failed.";
            setChatError({ kind: "error", message, retryKind: "retry" });
          }
        }
        setLoadingChat(false);
      } catch (error) {
        if (controller.signal.aborted || seq !== requestSeqRef.current) return;
        setLoadingChat(false);
        const state = errorKind(error);
        if (state.kind === "unauthorized") setUnauthorized(true);
        if (state.kind === "offline") setOffline(true);
        setChatError(state);
      }
    })();
    return () => controller.abort();
  }, [selectedChatId, closeStream, loadChatDetail, attachRunStream]);

  // Explicit reconnect (from banner or reconnect button) after load.
  useEffect(() => {
    if (!reconnectNonce) return;
    const chatId = selectedChatIdRef.current;
    if (!chatId) return;
    const run = latestRun;
    if (!run || typeof run.id !== "string" || !isActiveStatus(run.status)) return;
    const assistantId = activeAssistantIdRef.current ?? `pending-assistant-${run.id}`;
    setChatError(null);
    setRunning(true);
    runningRef.current = true;
    attachRunStream(run.id, chatId, assistantId);
  }, [reconnectNonce, latestRun, attachRunStream]);

  // Preserve scroll when prepending older messages or following new replies.
  const messagesKey = `${selectedChatId ?? "new"}:${messages.length}:${messages.reduce((total, message) => total + message.content.length, 0)}:${chatError?.message ?? ""}`;
  useLayoutEffect(() => {
    const el = logRef.current;
    if (!el) return;
    const chatChanged = lastViewChatRef.current !== selectedChatId;
    if (chatChanged) {
      lastViewChatRef.current = selectedChatId;
      pinnedToBottomRef.current = true;
    }
    if (olderScrollRef.current) {
      const previous = olderScrollRef.current;
      olderScrollRef.current = null;
      el.scrollTop = el.scrollHeight - previous.height + previous.top;
      lastScrollKeyRef.current = messagesKey;
      return;
    }
    if (!chatChanged && lastScrollKeyRef.current === messagesKey) return;
    lastScrollKeyRef.current = messagesKey;
    if (pinnedToBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messagesKey, selectedChatId]);

  // Clear any in-flight stream when unmounting.
  useEffect(
    () => () => {
      requestSeqRef.current += 1;
      closeStream();
    },
    [closeStream],
  );

  const handleScroll = () => {
    const el = logRef.current;
    if (!el) return;
    pinnedToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
  };

  const jumpToLatest = () => {
    const el = logRef.current;
    if (!el) return;
    pinnedToBottomRef.current = true;
    el.scrollTop = el.scrollHeight;
  };

  const loadOlderMessages = async () => {
    const chatId = selectedChatIdRef.current;
    const cursor = nextCursor;
    if (!chatId || !cursor || loadingOlder) return;
    const el = logRef.current;
    olderScrollRef.current = el ? { height: el.scrollHeight, top: el.scrollTop } : null;
    setLoadingOlder(true);
    try {
      const response = await apiV1<ChatDetail>(
        "GET",
        `/v1/sessions/${encodeURIComponent(chatId)}?before=${encodeURIComponent(cursor)}&limit=100`,
      );
      if (selectedChatIdRef.current !== chatId) return;
      const older = (response.messages ?? []).map((message) => ({
        ...message,
        status: (message.status as MessageStatus | undefined) ?? "done",
      }));
      setMessages((current) => {
        const seen = new Set(current.map((message) => message.id));
        return [...older.filter((message) => !seen.has(message.id)), ...current];
      });
      setHasMore(response.hasMore === true);
      setNextCursor(response.nextCursor ?? null);
      if (response.context) setContextInfo(response.context);
    } catch (error) {
      const state = errorKind(error);
      if (state.kind === "unauthorized") setUnauthorized(true);
      setChatError(state);
    } finally {
      setLoadingOlder(false);
    }
  };

  const activeChat = detail?.session ?? chats.find((chat) => chat.id === selectedChatId) ?? null;
  const liveChatVersion = chatHeaderVersion(
    activeChat,
    typeof latestRun?.agent_version === "number" ? latestRun.agent_version : null,
    agent.liveVersion,
  );
  const versionTransitions = useMemo(() => chatVersionTransitions(messages), [messages]);
  const activeModelSelection: PlaygroundModelSelection | null = activeChat
    ? activeChat.model && activeChat.modelConnectionId
      ? { connectionId: activeChat.modelConnectionId, model: activeChat.model }
      : pendingModel
    : pendingModel;
  const effectiveProvider = pendingProvider
    ? {
        model: typeof pendingProvider.model === "string" ? pendingProvider.model : undefined,
        actualModel: typeof pendingProvider.actualModel === "string" ? pendingProvider.actualModel : undefined,
        connectionId:
          typeof pendingProvider.connectionId === "string" || pendingProvider.connectionId === null
            ? pendingProvider.connectionId
            : null,
        presetId: typeof pendingProvider.presetId === "string" ? pendingProvider.presetId : undefined,
      }
    : latestRun?.provider && typeof latestRun.provider === "object"
      ? {
          model: typeof latestRun.provider.model === "string" ? latestRun.provider.model : undefined,
          actualModel:
            typeof latestRun.provider.actualModel === "string" ? latestRun.provider.actualModel : undefined,
          connectionId:
            typeof latestRun.provider.connectionId === "string" || latestRun.provider.connectionId === null
              ? latestRun.provider.connectionId
              : null,
          presetId: typeof latestRun.provider.presetId === "string" ? latestRun.provider.presetId : undefined,
        }
      : latestRun?.resolved_model
        ? { model: String(latestRun.resolved_model) }
        : null;
  const activeTitle = chatTitle(activeChat, messages);
  const composerDisabled =
    mode === "live"
      ? !canInvoke
      : !canTest;
  const retryAllowed = mode === "live" ? canInvoke : canTest;
  const resumableMessageId = useMemo(() => {
    if (running || sending || loadingChat || composerDisabled) return null;
    const last = messages[messages.length - 1];
    return isResumableTruncation(last) ? last.id : null;
  }, [messages, running, sending, loadingChat, composerDisabled]);
  const streamStatusLabel =
    streamState === "reconnecting"
      ? "Reconnecting…"
      : streamState === "connecting"
        ? "Connecting…"
        : streamState === "disconnected"
          ? "Connection interrupted"
          : null;

  const modelSelectionForSend = activeChat
    ? activeChat.model
      ? { connectionId: activeChat.modelConnectionId ?? "", model: activeChat.model }
      : pendingModel
    : pendingModel;

  const refreshChatAndList = useCallback(
    async (chatId: string) => {
      try {
        await loadChatDetail(chatId);
      } catch {
        // Keep optimistic or streamed content if refresh fails.
      }
      refreshList();
    },
    [loadChatDetail, refreshList],
  );

  const sendPrompt = async (
    rawText: string,
    options: { appendUser?: boolean; clientRequestId?: string; existingRunId?: string } = {},
  ) => {
    const text = rawText.trim();
    if (!text || runningRef.current || sending) return;
    if (composerDisabled) return;
    clearTitleRefresh();
    const chatIdAtStart = selectedChatIdRef.current;
    const clientRequestId = options.clientRequestId ?? newClientRequestId();
    const appendUser = options.appendUser !== false;
    const userId = nextTemporaryId("user");
    const assistantId = nextTemporaryId("assistant");
    const now = new Date().toISOString();
    if (appendUser) {
      setMessages((current) => [
        ...current,
        { id: userId, role: "user", content: text, status: "done", createdAt: now },
        { id: assistantId, role: "assistant", content: "", status: "pending", createdAt: now },
      ]);
    } else {
      setMessages((current) => [
        ...current.filter((message) => !(message.id === assistantId)),
        { id: assistantId, role: "assistant", content: "", status: "pending", createdAt: now },
      ]);
    }
    setInput("");
    setChatError(null);
    setPendingProvider(null);
    setRunning(true);
    runningRef.current = true;
    setSending(true);
    setLastAttempt({ text, clientRequestId, chatId: chatIdAtStart });
    pinnedToBottomRef.current = true;
    setAnnouncement("");
    const model = modelSelectionForSend;
    try {
      let response: Record<string, any>;
      if (!chatIdAtStart) {
        if (mode === "draft" && !agent.draftId) {
          throw new ApiError(409, "NO_ACTIVE_DRAFT", "This agent has no editable draft to test.");
        }
        response = await apiV1<Record<string, any>>("POST", "/v1/sessions", {
          agentId: agent.id,
          mode,
          ...(mode === "draft" && agent.draftId ? { draftId: agent.draftId } : {}),
          message: text,
          clientRequestId,
          ...(model ? { model } : {}),
        }, { skipUnauthorizedHandler: true });
        const createdId = String(response.sessionId ?? response.id ?? "");
        if (!createdId) throw new Error("The server did not return a chat id.");
        setSelectedChatId(createdId);
        selectedChatIdRef.current = createdId;
        autoSelectedRef.current = true;
        rememberMode(mode);
        navigate(chatPath(createdId, mode));
      } else {
        response = await apiV1<Record<string, any>>(
          "POST",
          `/v1/sessions/${encodeURIComponent(chatIdAtStart)}/messages`,
          { content: text, clientRequestId },
          { skipUnauthorizedHandler: true },
        );
      }
      const chatId = selectedChatIdRef.current ?? chatIdAtStart;
      if (!chatId) throw new Error("The chat was not created.");
      const responseVersion = typeof response.version === "number" ? response.version : null;
      const responseDeploymentId =
        typeof response.deploymentId === "string" ? response.deploymentId : null;
      const responseVersionSource =
        response.versionSource === "pinned" ||
        response.versionSource === "active" ||
        response.versionSource === "draft"
          ? response.versionSource
          : null;
      if (responseVersion !== null) {
        setMessages((current) =>
          current.map((message) =>
            message.id === userId || message.id === assistantId
              ? {
                  ...message,
                  version: responseVersion,
                  deploymentId: responseDeploymentId,
                  versionSource: responseVersionSource,
                }
              : message,
          ),
        );
      }
      const runId = typeof response.runId === "string" ? response.runId : undefined;
      const status = typeof response.status === "string" ? response.status : undefined;
      if (runId && status && !["completed", "failed", "cancelled"].includes(status) && isActiveStatus(status)) {
        attachRunStream(runId, chatId, assistantId);
      } else if (runId && status === undefined) {
        // Legacy/older test fixtures stream run events without an initial status.
        attachRunStream(runId, chatId, assistantId);
      } else {
        setRunning(false);
        runningRef.current = false;
        setSending(false);
        if (status === "failed") {
          setChatError({
            kind: "error",
            message: response.error?.message ? String(response.error.message) : "The run failed.",
            retryKind: "retry",
          });
        }
        setAnnouncement(status === "failed" ? "" : "Assistant replied.");
        await refreshChatAndList(chatId);
        setLastAttempt(null);
        if (status !== "failed") scheduleTitleRefresh(chatId);
      }
    } catch (error) {
      setRunning(false);
      runningRef.current = false;
      setSending(false);
      setMessages((current) =>
        current.filter((message) => message.id !== assistantId),
      );
      const state = errorKind(error);
      if (state.kind === "unauthorized") setUnauthorized(true);
      if (state.kind === "offline") setOffline(true);
      if (error instanceof ApiError && error.code === "CHAT_BUSY") {
        setChatError({
          kind: "error",
          message: "This chat is still responding. Stop the current run or wait for it to finish.",
          retryKind: "reconnect",
        });
        void refreshChatAndList(chatIdAtStart ?? selectedChatIdRef.current ?? "");
        return;
      }
      setChatError({ ...state, retryKind: "resend" });
      if (options.appendUser === false) {
        setMessages((current) => [
          ...current,
          { id: nextTemporaryId("user"), role: "user", content: text, status: "done", createdAt: now },
        ]);
      }
      if (state.kind !== "unauthorized" && state.kind !== "offline") {
        pushToast(state.message, "danger");
      }
    }
  };

  const retryLast = async () => {
    if (runningRef.current || sending) return;
    const chatId = selectedChatIdRef.current;
    const retryKind = chatError?.retryKind;
    if (!chatId) return;
    if (retryKind === "reconnect") {
      setReconnectNonce((value) => value + 1);
      refreshList();
      return;
    }
    if (retryKind === "resend" && lastAttempt) {
      await sendPrompt(lastAttempt.text, {
        appendUser: false,
        clientRequestId: lastAttempt.clientRequestId,
      });
      return;
    }
    const assistantId = nextTemporaryId("assistant");
    setChatError(null);
    setRunning(true);
    runningRef.current = true;
    setSending(true);
    setMessages((current) => [
      ...current,
      { id: assistantId, role: "assistant", content: "", status: "pending", createdAt: new Date().toISOString() },
    ]);
    try {
      const response = await apiV1<Record<string, any>>(
        "POST",
        `/v1/sessions/${encodeURIComponent(chatId)}/retry`,
        { clientRequestId: newClientRequestId() },
        { skipUnauthorizedHandler: true },
      );
      if (typeof response.version === "number") {
        setMessages((current) =>
          current.map((message) =>
            message.id === assistantId
              ? {
                  ...message,
                  version: response.version as number,
                  deploymentId:
                    typeof response.deploymentId === "string" ? response.deploymentId : null,
                  versionSource:
                    response.versionSource === "pinned" ||
                    response.versionSource === "active" ||
                    response.versionSource === "draft"
                      ? response.versionSource
                      : null,
                }
              : message,
          ),
        );
      }
      const runId = typeof response.runId === "string" ? response.runId : undefined;
      const status = typeof response.status === "string" ? response.status : undefined;
      if (runId && (status === undefined || isActiveStatus(status))) {
        attachRunStream(runId, chatId, assistantId);
      } else {
        setRunning(false);
        runningRef.current = false;
        setSending(false);
        await refreshChatAndList(chatId);
        if (status !== "failed") scheduleTitleRefresh(chatId);
      }
    } catch (error) {
      setRunning(false);
      runningRef.current = false;
      setSending(false);
      setMessages((current) => current.filter((message) => message.id !== assistantId));
      const state = errorKind(error);
      if (state.kind === "unauthorized") setUnauthorized(true);
      setChatError(state);
    }
  };

  const continueGenerating = async () => {
    if (runningRef.current || sending) return;
    const chatId = selectedChatIdRef.current;
    if (!chatId || composerDisabled) return;
    const assistantId = nextTemporaryId("assistant");
    setChatError(null);
    setAnnouncement("");
    setMessages((current) => [
      ...current,
      { id: assistantId, role: "assistant", content: "", status: "pending", createdAt: new Date().toISOString() },
    ]);
    setRunning(true);
    runningRef.current = true;
    setSending(true);
    try {
      const response = await apiV1<Record<string, any>>(
        "POST",
        `/v1/sessions/${encodeURIComponent(chatId)}/continue`,
        { clientRequestId: newClientRequestId() },
        { skipUnauthorizedHandler: true },
      );
      const runId = typeof response.runId === "string" ? response.runId : undefined;
      const status = typeof response.status === "string" ? response.status : undefined;
      if (runId && (status === undefined || isActiveStatus(status))) {
        attachRunStream(runId, chatId, assistantId);
      } else {
        setRunning(false);
        runningRef.current = false;
        setSending(false);
        await refreshChatAndList(chatId);
      }
    } catch (error) {
      setRunning(false);
      runningRef.current = false;
      setSending(false);
      setMessages((current) => current.filter((message) => message.id !== assistantId));
      if (error instanceof ApiError && error.code === "NOTHING_TO_CONTINUE") {
        await refreshChatAndList(chatId);
        return;
      }
      const state = errorKind(error);
      if (state.kind === "unauthorized") setUnauthorized(true);
      if (state.kind === "offline") setOffline(true);
      setChatError(state);
      if (state.kind !== "unauthorized" && state.kind !== "offline") {
        pushToast(state.message, "danger");
      }
    }
  };

  const stopRun = async () => {
    const chatId = selectedChatIdRef.current;
    if (!chatId || !runningRef.current) return;
    closeStream();
    setRunning(false);
    runningRef.current = false;
    setSending(false);
    setMessages((current) =>
      current.map((message) =>
        message.role === "assistant" && (message.status === "streaming" || message.status === "pending")
          ? { ...message, status: "stopped", trace: message.trace ? `${message.trace} · stopped` : "stopped" }
          : message,
      ),
    );
    setAnnouncement("Run stopped.");
    try {
      await apiV1("POST", `/v1/sessions/${encodeURIComponent(chatId)}/stop`, { reason: "Stopped by user" });
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        // Run already finished; reconcile below.
      } else {
        pushToast(errorMessage(error), "danger");
      }
    }
    refreshList();
  };

  const changeMode = (nextMode: ChatMode) => {
    if (nextMode === mode) return;
    if (runningRef.current) return;
    rememberMode(nextMode);
    autoSelectedRef.current = false;
    setSelectedChatId(null);
    selectedChatIdRef.current = null;
    setDetail(null);
    setMessages([]);
    setLatestRun(null);
    setChatError(null);
    setInput("");
    setPendingModel(null);
    navigate(chatPath(null, nextMode));
  };

  const startNewChat = () => {
    if (runningRef.current) {
      // Leave the server-side run running while the user starts another chat.
      closeStream();
      setRunning(false);
      runningRef.current = false;
      setSending(false);
    }
    autoSelectedRef.current = true;
    setSelectedChatId(null);
    selectedChatIdRef.current = null;
    setDetail(null);
    setMessages([]);
    setLatestRun(null);
    setChatError(null);
    setInput("");
    setPendingModel(null);
    setPendingProvider(null);
    setHistoryDrawerOpen(false);
    navigate(chatPath(null, mode));
    window.requestAnimationFrame(() => composerRef.current?.focus());
  };

  const onPickChat = (chat: ChatSummary) => {
    if (runningRef.current) {
      // Switching is allowed; the active run continues server-side.
      closeStream();
      setRunning(false);
      runningRef.current = false;
      setSending(false);
    }
    autoSelectedRef.current = true;
    selectChat(chat.id, (chat.mode as ChatMode) ?? mode);
  };

  const onModelChange = async (next: PlaygroundModelSelection | null) => {
    if (!activeChat) {
      setPendingModel(next);
      return;
    }
    const previous = activeModelSelection;
    setPendingModel(next);
    try {
      await apiV1("PATCH", `/v1/sessions/${encodeURIComponent(activeChat.id)}`, {
        model: next ? { connectionId: next.connectionId, model: next.model } : null,
        ...(activeChat.revision !== undefined ? { expectedRevision: activeChat.revision } : {}),
      });
      setDetail((current) =>
        current
          ? {
              ...current,
              session: {
                ...current.session,
                model: next?.model ?? null,
                modelConnectionId: next?.connectionId ?? null,
                revision: current.session.revision !== undefined ? current.session.revision + 1 : undefined,
              },
            }
          : current,
      );
      setPendingModel(null);
    } catch (error) {
      setPendingModel(previous);
      pushToast(errorMessage(error), "danger");
    } finally {
      window.requestAnimationFrame(() => composerRef.current?.focus());
    }
  };

  const saveRename = async (chat: ChatSummary) => {
    const title = renameValue.trim();
    if (!title) return;
    try {
      const response = await apiV1<{ session: ChatSummary; revision?: number }>(
        "PATCH",
        `/v1/sessions/${encodeURIComponent(chat.id)}`,
        { title, ...(chat.revision !== undefined ? { expectedRevision: chat.revision } : {}) },
      );
      setChats((current) =>
        current.map((item) =>
          item.id === chat.id
            ? { ...item, title: response.session?.title ?? title, titleManual: true }
            : item,
        ),
      );
      if (detail?.session.id === chat.id) {
        setDetail((current) =>
          current
            ? { ...current, session: { ...current.session, title: response.session?.title ?? title, titleManual: true } }
            : current,
        );
      }
      setRenamingId(null);
    } catch (error) {
      pushToast(errorMessage(error), "danger");
    }
  };

  const archiveChat = async (chat: ChatSummary) => {
    try {
      await apiV1("POST", `/v1/sessions/${encodeURIComponent(chat.id)}/archive`, {});
      setChats((current) => current.filter((item) => item.id !== chat.id));
      if (selectedChatIdRef.current === chat.id) {
        startNewChat();
      }
      refreshList();
      pushToast("Chat archived.");
    } catch (error) {
      pushToast(errorMessage(error), "danger");
    }
  };

  const restoreChat = async (chat: ChatSummary) => {
    try {
      await apiV1("POST", `/v1/sessions/${encodeURIComponent(chat.id)}/restore`, {});
      setChats((current) => current.filter((item) => item.id !== chat.id));
      refreshList();
      pushToast("Chat restored.");
    } catch (error) {
      pushToast(errorMessage(error), "danger");
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    try {
      await apiV1("DELETE", `/v1/sessions/${encodeURIComponent(deleteTarget.id)}`, undefined, {
        skipUnauthorizedHandler: true,
      });
      setChats((current) => current.filter((item) => item.id !== deleteTarget.id));
      if (selectedChatIdRef.current === deleteTarget.id) {
        closeStream();
        setRunning(false);
        runningRef.current = false;
        startNewChat();
      }
      refreshList();
      setDeleteTarget(null);
      pushToast("Chat deleted.");
    } catch (error) {
      pushToast(errorMessage(error), "danger");
    } finally {
      setDeleteBusy(false);
    }
  };
  const orderedChats = useMemo(
    () =>
      [...chats].sort((a, b) => {
        const aTime = new Date(a.lastActivityAt ?? a.updatedAt ?? a.createdAt ?? 0).getTime();
        const bTime = new Date(b.lastActivityAt ?? b.updatedAt ?? b.createdAt ?? 0).getTime();
        return bTime - aTime || b.id.localeCompare(a.id);
      }),
    [chats],
  );
  const chatGroups = useMemo(() => groupChats(orderedChats), [orderedChats]);
  const requestReconnect = () => {
    setChatError({ kind: "error", message: "Reconnecting to active run…", retryKind: "reconnect" });
    setReconnectNonce((value) => value + 1);
  };

  const retryLabel =
    chatError?.retryKind === "resend"
      ? "Retry send"
      : chatError?.retryKind === "reconnect"
        ? "Reconnect"
        : "Retry";

  const historyPanel = (
    <aside
      className={`chat-sidebar${sidebarCollapsed ? " collapsed" : ""}${historyDrawerOpen ? " open" : ""}`}
      aria-label="Chat history"
    >
      <div className="chat-sidebar-head">
        <div className="chat-sidebar-title">
          <History size={15} aria-hidden="true" />
          <span>History</span>
        </div>
        <div className="chat-sidebar-actions">
          <Button
            size="sm"
            variant="primary"
            className="chat-new-btn"
            onClick={startNewChat}
            aria-label="New chat"
          >
            <Plus size={14} />
            <span className="chat-btn-label">New chat</span>
          </Button>
          <button
            type="button"
            className="chat-icon-btn chat-mobile-close"
            aria-label="Close chat history"
            onClick={() => setHistoryDrawerOpen(false)}
          >
            <X size={15} />
          </button>
        </div>
      </div>
      <div className="chat-sidebar-search">
        <Search size={14} aria-hidden="true" />
        <input
          type="search"
          aria-label="Search chats"
          placeholder="Search chats"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      <div className="chat-sidebar-tabs" role="tablist" aria-label="Chat archive filter">
        <button
          type="button"
          role="tab"
          aria-selected={!archivedView}
          className={!archivedView ? "active" : ""}
          onClick={() => setArchivedView(false)}
        >
          Active
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={archivedView}
          className={archivedView ? "active" : ""}
          onClick={() => setArchivedView(true)}
        >
          Archived
        </button>
      </div>
      <div className="chat-sidebar-list">
        {listLoading ? (
          <div className="chat-sidebar-state" role="status">Loading chats…</div>
        ) : listError ? (
          <div className="chat-sidebar-state chat-sidebar-error" role="alert">
            {listError.kind === "offline"
              ? "You are offline."
              : listError.kind === "unauthorized"
                ? "Access expired."
                : listError.message}
            <Button size="sm" variant="secondary" onClick={() => setReloadTick((value) => value + 1)}>
              Retry
            </Button>
          </div>
        ) : orderedChats.length === 0 ? (
          <div className="chat-sidebar-state">
            {debouncedSearch
              ? "No chats match this search."
              : archivedView
                ? "No archived chats."
                : "No conversations yet. Start a new chat."}
          </div>
        ) : (
          chatGroups.map((group) => (
            <section key={group.label} className="chat-group" aria-label={group.label}>
              <h3 className="chat-group-label">{group.label}</h3>
              {group.items.map((chat) => {
                const active = chat.id === selectedChatId;
                const isRenaming = renamingId === chat.id;
                const menuOpen = openMenuChatId === chat.id;
                return (
                  <div
                    key={chat.id}
                    className={`chat-history-row${active ? " active" : ""}${menuOpen ? " menu-open" : ""}`}
                  >
                    {isRenaming ? (
                      <form
                        className="chat-rename-form"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void saveRename(chat);
                        }}
                      >
                        <input
                          aria-label="Chat title"
                          value={renameValue}
                          autoFocus
                          onChange={(event) => setRenameValue(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Escape") {
                              event.preventDefault();
                              setRenamingId(null);
                            }
                          }}
                        />
                        <button type="submit" aria-label="Save title" className="chat-icon-btn">
                          <Check size={14} />
                        </button>
                      </form>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="chat-history-select"
                          aria-current={active ? "true" : undefined}
                          onClick={() => onPickChat(chat)}
                        >
                          <span className="chat-history-title">{chat.title || "New chat"}</span>
                          <span className="chat-history-meta">
                            {chat.mode === "draft" ? "Draft sandbox" : "Live"}
                            {chat.messageCount ? ` · ${chat.messageCount} message${chat.messageCount === 1 ? "" : "s"}` : ""}
                            {chat.lastActivityAt ? ` · ${formatActivity(chat.lastActivityAt)}` : ""}
                          </span>
                        </button>
                        <div className="chat-history-actions">
                          <button
                            type="button"
                            className="chat-icon-btn"
                            aria-label="Chat actions"
                            aria-haspopup="menu"
                            aria-expanded={menuOpen}
                            title="More actions"
                            onClick={(event) => {
                              event.stopPropagation();
                              setOpenMenuChatId((current) => (current === chat.id ? null : chat.id));
                            }}
                          >
                            <MoreHorizontal size={14} />
                          </button>
                          {menuOpen ? (
                            <div className="chat-history-menu" role="menu">
                              {archivedView ? (
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="chat-history-menu-item"
                                  aria-label="Restore chat"
                                  onClick={() => {
                                    setOpenMenuChatId(null);
                                    void restoreChat(chat);
                                  }}
                                >
                                  <ArchiveRestore size={13} />
                                  <span>Restore</span>
                                </button>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="chat-history-menu-item"
                                    aria-label="Rename chat"
                                    onClick={() => {
                                      setOpenMenuChatId(null);
                                      setRenamingId(chat.id);
                                      setRenameValue(chat.title ?? "");
                                    }}
                                  >
                                    <Pencil size={13} />
                                    <span>Rename</span>
                                  </button>
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="chat-history-menu-item"
                                    aria-label="Archive chat"
                                    onClick={() => {
                                      setOpenMenuChatId(null);
                                      void archiveChat(chat);
                                    }}
                                  >
                                    <Archive size={13} />
                                    <span>Archive</span>
                                  </button>
                                </>
                              )}
                              <div className="chat-history-menu-divider" role="separator" />
                              <button
                                type="button"
                                role="menuitem"
                                className="chat-history-menu-item is-danger"
                                aria-label="Delete chat"
                                onClick={() => {
                                  setOpenMenuChatId(null);
                                  setDeleteTarget(chat);
                                }}
                              >
                                <Trash2 size={13} />
                                <span>Delete</span>
                              </button>
                            </div>
                          ) : null}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </section>
          ))
        )}
      </div>
    </aside>
  );

  const showTemporaryBanner = !persistenceAvailable;

  return (
    <div className="stack chat-shell">
      {showTemporaryBanner ? (
        <div className="callout callout-warning" role="status">
          <AlertTriangle size={16} />
          <div>
            <strong>Temporary chat.</strong> This server does not support saved chat history yet. Messages stay in this browser tab only.
          </div>
        </div>
      ) : null}
      {offline ? (
        <div className="callout callout-warning" role="status">
          <WifiOff size={16} />
          <div>
            <strong>You are offline.</strong> Saved chats will load and new messages can be sent when the connection returns.
          </div>
        </div>
      ) : null}
      {unauthorized || chatError?.kind === "unauthorized" ? (
        <div className="callout callout-warning" role="alert">
          <AlertTriangle size={16} />
          <div>
            <strong>Access unavailable.</strong> {chatError?.message ?? "Your session expired or access to this chat was revoked."}
            <div className="row wrap" style={{ marginTop: 8 }}>
              <Button size="sm" variant="secondary" onClick={() => setReloadTick((value) => value + 1)}>
                <RefreshCw size={13} /> Reload
              </Button>
            </div>
          </div>
        </div>
      ) : null}
      {mode === "draft" ? (
        <div className="callout callout-warning">
          <CircleDashed size={16} />
          <div>
            <strong>Draft sandbox.</strong> Runs against the current draft with simulated tools; nothing is deployed or written to production.
          </div>
        </div>
      ) : null}

      <div className={`chat-layout${sidebarCollapsed ? " sidebar-collapsed" : ""}`}>
        {historyPanel}
        {historyDrawerOpen ? (
          <button
            type="button"
            className="chat-drawer-backdrop"
            aria-label="Close chat history"
            onClick={() => setHistoryDrawerOpen(false)}
          />
        ) : null}

        <section className="pg-chat chat-main" aria-label="Chat">
          <div className="pg-chat-head">
            <div className="pg-head-main">
              <div className="chat-title-row">
                <button
                  type="button"
                  className="chat-icon-btn chat-mobile-menu"
                  aria-label="Toggle chat history"
                  onClick={() => setHistoryDrawerOpen(true)}
                >
                  <Menu size={16} />
                </button>
                <button
                  type="button"
                  className="chat-icon-btn chat-collapse-btn"
                  aria-label={sidebarCollapsed ? "Show chat history" : "Collapse chat history"}
                  title={sidebarCollapsed ? "Show chat history" : "Collapse chat history"}
                  onClick={() => setSidebarCollapsed((value) => !value)}
                >
                  {sidebarCollapsed ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}
                </button>
                <h2 className="pg-chat-title" title={activeTitle}>
                  {activeTitle}
                </h2>
              </div>
              <div className="pg-chat-sub">
                <span>
                  {mode === "live"
                    ? `Live v${liveChatVersion ?? "—"}`
                    : `Draft v${agent.draftVersion}`}
                </span>
                {mode === "live" ? <Badge tone="danger">Live</Badge> : <Badge tone="accent">Sandbox</Badge>}
                {mode === "live" && activeChat?.deploymentPinned ? (
                  <span
                    className="cell-sub chat-pinned-badge"
                    title="Pinned chat: stays on this deployment for tests or evaluation."
                  >
                    Pinned
                  </span>
                ) : null}
                {activeChat?.draftRevision ? (
                  <span className="cell-sub">Draft rev {activeChat.draftRevision}</span>
                ) : null}
                {streamStatusLabel ? (
                  <span className="chat-stream-state" role="status">
                    {streamStatusLabel}
                  </span>
                ) : null}
              </div>
            </div>
            <div className="pg-head-actions">
              {activeChat?.id ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => navigate(`/agents/${encodeURIComponent(agent.id)}/activity`)}
                  title="Open Activity for debugging"
                >
                  Activity
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="primary"
                className="pg-new-chat"
                onClick={startNewChat}
              >
                <Plus size={14} />
                <span className="pg-btn-label">New chat</span>
              </Button>
            </div>
          </div>

          <div className="pg-chat-body">
            <div
              className="pg-chat-log"
              ref={logRef}
              onScroll={handleScroll}
              role="log"
              aria-live="polite"
              aria-busy={running}
              aria-label="Chat transcript"
            >
              <div className="sr-only" aria-live="polite">{announcement}</div>
              {loadingChat ? (
                <div className="pg-empty" role="status">
                  <div className="pg-empty-icon" aria-hidden="true">
                    <MessageSquare size={17} />
                  </div>
                  <p>Loading chat history…</p>
                </div>
              ) : unauthorized || listError?.kind === "unauthorized" ? (
                <div className="pg-empty" role="alert">
                  <div className="pg-empty-icon" aria-hidden="true">
                    <AlertTriangle size={17} />
                  </div>
                  <p>You do not have access to saved chats.</p>
                </div>
              ) : listError?.kind === "offline" && !selectedChatId ? (
                <div className="pg-empty" role="status">
                  <div className="pg-empty-icon" aria-hidden="true">
                    <WifiOff size={17} />
                  </div>
                  <p>Offline. Saved chats will load when the connection returns.</p>
                </div>
              ) : chatError?.kind === "not_found" ? (
                <div className="pg-empty" role="alert">
                  <div className="pg-empty-icon" aria-hidden="true">
                    <AlertTriangle size={17} />
                  </div>
                  <p>This chat is unavailable or you no longer have access.</p>
                  <Button size="sm" variant="secondary" onClick={startNewChat}>
                    Start a new chat
                  </Button>
                </div>
              ) : chatError?.kind === "unauthorized" ? (
                <div className="pg-empty" role="alert">
                  <div className="pg-empty-icon" aria-hidden="true">
                    <AlertTriangle size={17} />
                  </div>
                  <p>Access to this chat was revoked or your session expired.</p>
                </div>
              ) : chatError?.kind === "offline" ? (
                <div className="pg-empty" role="status">
                  <div className="pg-empty-icon" aria-hidden="true">
                    <WifiOff size={17} />
                  </div>
                  <p>Offline. Unable to load this chat right now.</p>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setChatError(null);
                      if (selectedChatIdRef.current) {
                        setSelectedChatId(selectedChatIdRef.current);
                        setReloadTick((value) => value + 1);
                      }
                    }}
                  >
                    Retry
                  </Button>
                </div>
              ) : (
                <>
                  {hasMore ? (
                    <div className="chat-load-older">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void loadOlderMessages()}
                        disabled={loadingOlder}
                      >
                        {loadingOlder ? "Loading older messages…" : "Load older messages"}
                      </Button>
                    </div>
                  ) : null}
                  {contextInfo?.truncated || contextInfo?.compacted ? (
                    <div className="chat-context-notice" role="status">
                      Earlier history is outside the model context window. Older messages remain saved in this transcript.
                    </div>
                  ) : null}
                  {messages.length === 0 && !chatError ? (
                    <div className="pg-empty">
                      <div className="pg-empty-icon" aria-hidden="true">
                        <MessageSquare size={17} />
                      </div>
                      <p>
                        {selectedChatId
                          ? "No messages yet"
                          : mode === "draft"
                            ? "Start a draft chat. Draft runs use simulated tools in a sandbox."
                            : `Start a chat with ${agent.name}.`}
                      </p>
                    </div>
                  ) : null}
                  {messages.map((message, index) => {
                    const transition = versionTransitions[index];
                    return (
                      <Fragment key={message.id}>
                        {mode === "live" && transition?.change ? (
                          <div className="chat-version-transition" role="note">
                            <span>
                              {transition.change === "rolled_back" ? "Rolled back to" : "Updated to"} Live v
                              {transition.version}
                            </span>
                          </div>
                        ) : null}
                        <article
                          className={`pg-msg ${message.role === "user" ? "user" : "assistant"}`}
                          aria-label={message.role === "assistant" ? "Assistant" : "You"}
                        >
                          {message.role === "user" ? (
                            <div className="pg-user-bubble">{message.content}</div>
                          ) : (
                            <div className="pg-assistant-body">
                              {message.content ? (
                                <MarkdownContent content={message.content} />
                              ) : message.status === "pending" || message.status === "streaming" ? (
                                <div className="pg-typing" aria-label="Assistant is responding">
                                  <span />
                                  <span />
                                  <span />
                                </div>
                              ) : null}
                              {message.status === "stopped" ? (
                                <div className="pg-msg-note">Stopped</div>
                              ) : message.status === "failed" ? (
                                <div className="pg-msg-note">Reply failed</div>
                              ) : null}
                              {message.trace ? (
                                <details className="pg-trace">
                                  <summary>
                                    <Wrench size={12} aria-hidden="true" />
                                    <span>Trace</span>
                                  </summary>
                                  <div className="pg-trace-body">{message.trace}</div>
                                </details>
                              ) : null}
                              {message.id === resumableMessageId ? (
                                <div className="pg-msg-actions">
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    onClick={() => void continueGenerating()}
                                    title="Continue this response from where it stopped"
                                  >
                                    <ArrowRight size={13} aria-hidden="true" /> Continue generating
                                  </Button>
                                </div>
                              ) : null}
                            </div>
                          )}
                        </article>
                      </Fragment>
                    );
                  })}
                  {chatError && chatError.kind === "error" ? (
                    <div className="pg-error" role="alert">
                      <AlertTriangle size={15} aria-hidden="true" />
                      <div className="pg-error-body">
                        <div>
                          <span className="pg-error-title">
                            {mode === "live" ? "Live run failed." : "Draft run failed."}
                          </span>{" "}
                          {chatError.message}
                        </div>
                        {retryAllowed && (chatError.retryKind === "retry" || chatError.retryKind === "resend" || chatError.retryKind === "reconnect") ? (
                          <div className="pg-error-actions">
                            <Button size="sm" variant="secondary" onClick={() => void retryLast()}>
                              <RotateCcw size={13} /> {retryLabel}
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </>
              )}
            </div>
            {running && streamState === "disconnected" ? (
              <button type="button" className="pg-jump" onClick={requestReconnect}>
                <RefreshCw size={13} aria-hidden="true" />
                <span>Reconnect</span>
              </button>
            ) : pinnedToBottomRef.current ? null : (
              <button type="button" className="pg-jump" onClick={jumpToLatest} aria-label="Jump to latest message">
                <ArrowDown size={13} aria-hidden="true" />
                <span>Latest</span>
              </button>
            )}
          </div>

          <div className="pg-composer">
            <textarea
              ref={composerRef}
              aria-label="Message"
              rows={1}
              placeholder={
                composerDisabled
                  ? mode === "live"
                    ? "Invoke access is required for Live chat"
                    : "Test access is required for Draft chat"
                  : "Send a message…"
              }
              value={input}
              disabled={composerDisabled || running || loadingChat}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.shiftKey) return;
                const nativeIsComposing =
                  Boolean((event.nativeEvent as KeyboardEvent).isComposing) ||
                  (event as unknown as { keyCode?: number }).keyCode === 229;
                if (nativeIsComposing) return;
                event.preventDefault();
                if (!runningRef.current) void sendPrompt(input);
              }}
            />
            <PlaygroundModelPicker
              mode={mode}
              runtimeMode={runtimeMode}
              agentModel={{ connectionId: agent.connectionId ?? null, model: agent.model }}
              liveModel={
                agent.liveVersion
                  ? { connectionId: agent.liveConnectionId ?? null, model: agent.liveModel ?? null }
                  : null
              }
              selection={activeModelSelection}
              onChange={(next) => void onModelChange(next)}
              disabled={running || composerDisabled}
            />
            {running ? (
              <Button variant="secondary" onClick={() => void stopRun()} disabled={sending && !streamState}>
                <Square size={13} /> Stop
              </Button>
            ) : (
              <Button
                variant="primary"
                onClick={() => void sendPrompt(input)}
                disabled={composerDisabled || sending || loadingChat || !input.trim()}
              >
                <Send size={15} /> Send
              </Button>
            )}
          </div>
        </section>

        <aside className="pg-aside">
          <section className="card card-pad">
            <div className="card-head">
              <div>
                <h2 className="card-title">Chat target</h2>
              </div>
            </div>
            <div className="segmented" role="group" aria-label="Chat mode">
              <button
                type="button"
                className={mode === "draft" ? "active" : ""}
                onClick={() => changeMode("draft")}
                disabled={running}
                aria-label={`Draft v${agent.draftVersion}`}
              >
                Draft v{agent.draftVersion}
              </button>
              <button
                type="button"
                className={mode === "live" ? "active" : ""}
                onClick={() => changeMode("live")}
                disabled={running || !agent.liveVersion || (runtimeMode === "live" && !canInvoke)}
                title={
                  !agent.liveVersion
                    ? "Deploy this agent first"
                    : runtimeMode === "live" && !canInvoke
                      ? "Invoke access required"
                      : running
                        ? "Stop the response before switching mode"
                        : undefined
                }
              >
                {agent.liveVersion ? `Live v${agent.liveVersion}` : "Live"}
              </button>
            </div>
            <div className="kv-list" style={{ marginTop: 12 }}>
              <div className="kv-row">
                <span className="kv-key">Mode</span>
                <span className="kv-val">
                  {mode === "live" ? "Live deployment" : "Draft sandbox"}
                </span>
              </div>
              {mode === "live" ? (
                <div className="kv-row">
                  <span className="kv-key">Version</span>
                  <span className="kv-val">
                    {liveChatVersion !== null ? `Live v${liveChatVersion}` : "—"}
                    {activeChat?.deploymentPinned ? " · pinned" : ""}
                  </span>
                </div>
              ) : null}
              <div className="kv-row">
                <span className="kv-key">Chat</span>
                <span className="kv-val">
                  {activeChat?.id ? `${activeChat.id.slice(0, 8)}${activeChat.revision ? ` · rev ${activeChat.revision}` : ""}` : "New chat"}
                </span>
              </div>
              {activeChat?.draftConfigHash ? (
                <div className="kv-row">
                  <span className="kv-key">Draft config</span>
                  <span className="kv-val">{activeChat.draftConfigHash.slice(0, 10)}</span>
                </div>
              ) : null}
              {effectiveProvider?.model || effectiveProvider?.actualModel ? (
                <div className="kv-row">
                  <span className="kv-key">Actual model</span>
                  <span className="kv-val">
                    {effectiveProvider.actualModel ?? effectiveProvider.model}
                    {effectiveProvider.actualModel &&
                    effectiveProvider.model &&
                    effectiveProvider.actualModel !== effectiveProvider.model ? (
                      <span className="cell-sub"> · requested {effectiveProvider.model}</span>
                    ) : null}
                  </span>
                </div>
              ) : null}
              {latestRun?.status ? (
                <div className="kv-row">
                  <span className="kv-key">Latest run</span>
                  <span className="kv-val">
                    {String(latestRun.status)}
                    {typeof latestRun.agent_version === "number"
                      ? ` · v${latestRun.agent_version}`
                      : ""}
                    {typeof latestRun.attempt === "number" && latestRun.attempt > 1
                      ? ` · attempt ${latestRun.attempt}`
                      : ""}
                  </span>
                </div>
              ) : null}
              {latestRun?.draft_revision ? (
                <div className="kv-row">
                  <span className="kv-key">Turn draft</span>
                  <span className="kv-val">rev {latestRun.draft_revision}</span>
                </div>
              ) : null}
            </div>
            {activeChat?.id ? (
              <div className="row wrap" style={{ marginTop: 12 }}>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => navigate(`/agents/${encodeURIComponent(agent.id)}/activity`)}
                >
                  Open Activity
                </Button>
              </div>
            ) : null}
          </section>
          <section className="card card-pad">
            <h2 className="card-title" style={{ marginBottom: 8 }}>Behaviour</h2>
            <p className="muted" style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5 }}>
              {mode === "live"
                ? "Live chats use the agent's currently deployed version on each new message. A running message keeps the version it started with."
                : "Draft chats use the latest saved draft on each turn and keep sandbox resources temporary. Publishing never moves draft messages into Live."}
            </p>
          </section>
        </aside>
      </div>

      <Modal
        open={deleteTarget !== null}
        title={deleteTarget ? `Delete “${deleteTarget.title || "New chat"}”?` : "Delete chat?"}
        description="This stops any active run and removes the chat from history, search and context. It cannot be undone."
        onClose={() => {
          if (!deleteBusy) setDeleteTarget(null);
        }}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteTarget(null)} disabled={deleteBusy}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void confirmDelete()} disabled={deleteBusy}>
              {deleteBusy ? "Deleting…" : "Delete chat"}
            </Button>
          </>
        }
      >
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          {mode === "live" ? "Live" : "Draft"} history will be removed immediately from history, search,
          context and connected devices. Deleted rows remain recoverable only for the server&apos;s retention
          window before permanent purge; backups follow the backup retention policy.
        </p>
      </Modal>
    </div>
  );
}
