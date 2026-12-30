import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@kasitek-labs/ui/button";
import {
  ChatMessageContent,
  ConversationComposer,
  ConversationLayout,
  ExecutionActivity,
  ExecutionTrace,
  MessageBubble,
  ToolApproval,
  useBrowserVoiceInput,
  type ApprovalStatus,
  type ConversationSuggestion,
  type MessageActivity,
} from "@kasitek-labs/ui/chat";
import { Icon } from "@kasitek-labs/ui/icons";
import {
  chatActivityToExecutionSteps,
  chatTraceToExecutionSteps,
  mergeActivityStep,
  runtimeKindLabel,
  spectraChatApi,
  type ChatApproval,
  type ChatSessionDetail,
  type ChatStreamEvent,
  type ChatSubject,
  type ChatTurn,
  type ChatTurnTrace,
} from "../lib/chat";
import { ApiError, errorMessage } from "../lib/managed";
import { formatUsd, Loading, Notice, StatusPill } from "./ui";

export interface SpectraChatPanelProps {
  subject: ChatSubject | null;
  mode: "managed" | "direct";
  sourceKey: string;
  epoch: number;
  workspaceId?: string | null;
  canRun: boolean;
}

const STARTER_SUGGESTIONS = [
  "Summarize your role and available tools",
  "Walk through a sample request step by step",
  "Explain what inputs you cannot handle",
] as const;

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException
    ? error.name === "AbortError"
    : Boolean(error && typeof error === "object" && (error as { name?: string }).name === "AbortError");
}

function turnStatusToActivity(status: ChatTurn["status"]): MessageActivity | undefined {
  if (status === "streaming") return "streaming";
  if (status === "stopped") return "cancelled";
  if (status === "failed") return "failed";
  return undefined;
}

function subjectFallbackLink(mode: "managed" | "direct", subject: ChatSubject): { to: string; label: string } {
  const base = mode === "direct" ? "/direct" : "";
  if (subject.profileId) {
    return {
      to: `${base}/profiles/${encodeURIComponent(subject.profileId)}`,
      label: "Open profile installations",
    };
  }
  if (subject.targetId) {
    return {
      to: `${base}/targets/${encodeURIComponent(subject.targetId)}`,
      label: "Open target editor",
    };
  }
  if (subject.kind === "agent_server_agent") {
    return {
      to: `${base}/connections`,
      label: "Open agent servers",
    };
  }
  return {
    to: `${base}/profiles`,
    label: "Browse agent profiles",
  };
}

function mergeApproval(approvals: readonly ChatApproval[], next: ChatApproval): ChatApproval[] {
  const index = approvals.findIndex((item) => item.requestId === next.requestId);
  if (index < 0) return [...approvals, next];
  const copy = approvals.slice();
  copy[index] = next;
  return copy;
}

function capabilityLabels(subject: ChatSubject): string[] {
  const labels: string[] = [];
  if (subject.capabilities.streaming) labels.push("Streaming");
  if (subject.capabilities.approvals) labels.push("Approvals");
  if (subject.capabilities.cancel) labels.push("Cancel");
  if (subject.capabilities.trace) labels.push("Trace");
  if (subject.capabilities.multiTurn) labels.push("Multi-turn");
  return labels;
}

export function SpectraChatPanel({
  subject,
  mode,
  sourceKey,
  epoch,
  workspaceId,
  canRun,
}: SpectraChatPanelProps) {
  const [session, setSession] = useState<ChatSessionDetail | null>(null);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [loadingSession, setLoadingSession] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [traces, setTraces] = useState<Record<string, ChatTurnTrace>>({});
  const [openTraces, setOpenTraces] = useState<Record<string, boolean>>({});
  const [traceLoading, setTraceLoading] = useState<Record<string, boolean>>({});
  const [traceErrors, setTraceErrors] = useState<Record<string, string>>({});
  const [approvalBusy, setApprovalBusy] = useState<Record<string, boolean>>({});
  const [approvalErrors, setApprovalErrors] = useState<Record<string, string>>({});

  const sessionRef = useRef<ChatSessionDetail | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const loadAbortRef = useRef<AbortController | null>(null);
  const activeAssistantIdRef = useRef<string | null>(null);
  const generationRef = useRef(0);

  sessionRef.current = session;

  const subjectKey = subject?.key ?? null;
  const isManagedSupported = Boolean(subject?.supported && mode === "managed" && workspaceId);

  const abortActiveStream = useCallback(() => {
    const controller = streamAbortRef.current;
    streamAbortRef.current = null;
    if (controller) controller.abort();
  }, []);

  const resetLocalState = useCallback(() => {
    setSession(null);
    sessionRef.current = null;
    setTurns([]);
    setLoadingSession(false);
    setSessionError(null);
    setDraft("");
    setSending(false);
    setStreaming(false);
    setStopping(false);
    setResetting(false);
    setStreamError(null);
    setTraces({});
    setOpenTraces({});
    setTraceLoading({});
    setTraceErrors({});
    setApprovalBusy({});
    setApprovalErrors({});
    activeAssistantIdRef.current = null;
  }, []);

  useEffect(() => {
    generationRef.current += 1;
    const generation = generationRef.current;
    abortActiveStream();
    loadAbortRef.current?.abort();
    loadAbortRef.current = null;
    resetLocalState();

    if (!subject || !subject.supported || mode !== "managed" || !workspaceId) {
      return;
    }

    const controller = new AbortController();
    loadAbortRef.current = controller;
    setLoadingSession(true);

    (async () => {
      try {
        const sessions = await spectraChatApi.listChatSessions(
          workspaceId,
          { subjectKey: subject.key },
          controller.signal,
        );
        if (generation !== generationRef.current || controller.signal.aborted) return;
        const latest = [...sessions].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0];
        if (!latest) {
          setLoadingSession(false);
          return;
        }
        const detail = await spectraChatApi.getChatSession(workspaceId, latest.id, controller.signal);
        if (generation !== generationRef.current || controller.signal.aborted) return;
        setSession(detail);
        sessionRef.current = detail;
        setTurns(Array.isArray(detail.turns) ? detail.turns : []);
      } catch (error) {
        if (isAbortError(error) || generation !== generationRef.current) return;
        setSessionError(errorMessage(error));
      } finally {
        if (generation === generationRef.current) setLoadingSession(false);
      }
    })();

    return () => {
      controller.abort();
      if (loadAbortRef.current === controller) loadAbortRef.current = null;
      abortActiveStream();
    };
  }, [sourceKey, epoch, workspaceId, mode, subjectKey, abortActiveStream, resetLocalState]);

  const applyStreamEvent = useCallback((event: ChatStreamEvent, generation: number) => {
    if (generation !== generationRef.current) return;

    if (event.type === "session.ready") {
      const previousId = activeAssistantIdRef.current;
      activeAssistantIdRef.current = event.turnId;
      setSending(false);
      setStreaming(true);
      setTurns((current) =>
        current.map((turn) =>
          turn.id === previousId || turn.id === event.turnId
            ? { ...turn, id: event.turnId, status: "streaming" }
            : turn,
        ),
      );
      return;
    }

    if (event.type === "reasoning.delta") {
      const previousId = activeAssistantIdRef.current;
      const targetId = event.turnId || previousId;
      if (!targetId) return;
      setSending(false);
      setStreaming(true);
      setTurns((current) =>
        current.map((turn) => {
          if (turn.id !== targetId && (previousId === null || turn.id !== previousId)) return turn;
          const combined = (turn.reasoning ?? "") + event.delta;
          return {
            ...turn,
            reasoning: combined.length <= 16_000 ? combined : combined.slice(0, 16_000),
            status: "streaming",
          };
        }),
      );
      return;
    }

    if (event.type === "text.delta") {
      const previousId = activeAssistantIdRef.current;
      const targetId = event.turnId || previousId;
      if (!targetId) return;
      setSending(false);
      setStreaming(true);
      setTurns((current) =>
        current.map((turn) =>
          turn.id === targetId || (previousId !== null && turn.id === previousId)
            ? { ...turn, content: turn.content + event.delta, status: "streaming" }
            : turn,
        ),
      );
      return;
    }

    if (event.type === "activity.step") {
      const previousId = activeAssistantIdRef.current;
      const targetId = event.turnId || previousId;
      if (!targetId) return;
      setTurns((current) =>
        current.map((turn) =>
          turn.id === targetId || (previousId !== null && turn.id === previousId)
            ? { ...turn, activitySteps: mergeActivityStep(turn.activitySteps ?? [], event.step) }
            : turn,
        ),
      );
      return;
    }

    if (event.type === "approval.requested") {
      const previousId = activeAssistantIdRef.current;
      const targetId = event.turnId || previousId;
      if (!targetId) return;
      setTurns((current) =>
        current.map((turn) =>
          turn.id === targetId || (previousId !== null && turn.id === previousId)
            ? { ...turn, approvals: mergeApproval(turn.approvals ?? [], event.approval) }
            : turn,
        ),
      );
      return;
    }

    if (event.type === "approval.resolved") {
      const previousId = activeAssistantIdRef.current;
      setTurns((current) =>
        current.map((turn) => {
          if (turn.id !== event.turnId && (previousId === null || turn.id !== previousId)) return turn;
          const approvals = turn.approvals ?? [];
          if (!approvals.some((item) => item.requestId === event.requestId)) return turn;
          return {
            ...turn,
            approvals: approvals.map((item) =>
              item.requestId === event.requestId
                ? { ...item, status: event.decision, canDecide: false }
                : item,
            ),
          };
        }),
      );
      return;
    }

    if (event.type === "turn.completed") {
      const previousId = activeAssistantIdRef.current;
      activeAssistantIdRef.current = null;
      setSending(false);
      setStreaming(false);
      setStopping(false);
      setTurns((current) => {
        const idx = current.findIndex((turn) => turn.id === event.turnId || turn.id === previousId);
        if (idx < 0) return [...current, event.turn];
        const copy = current.slice();
        copy[idx] = event.turn;
        return copy;
      });
      setSession((current) =>
        current
          ? {
              ...current,
              turnCount: current.turnCount + 2,
              updatedAt: event.turn.createdAt || new Date().toISOString(),
            }
          : current,
      );
      return;
    }

    if (event.type === "turn.error") {
      const previousId = activeAssistantIdRef.current;
      const targetId = event.turnId || previousId;
      activeAssistantIdRef.current = null;
      setSending(false);
      setStreaming(false);
      setStopping(false);
      setStreamError(event.message);
      setTurns((current) =>
        current.map((turn) =>
          turn.id === targetId || (previousId !== null && turn.id === previousId)
            ? { ...turn, status: "failed", error: event.message }
            : turn,
        ),
      );
    }
  }, []);

  const sendMessage = useCallback(
    async (rawContent: string) => {
      const content = rawContent.trim();
      if (!content || !subject || !isManagedSupported || !workspaceId || !canRun || sending || streaming) {
        return;
      }

      const generation = generationRef.current;
      setStreamError(null);
      setSessionError(null);
      setSending(true);
      setDraft("");

      const clientRequestId =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

      let activeSession = sessionRef.current;
      const controller = new AbortController();
      streamAbortRef.current = controller;

      try {
        if (!activeSession) {
          activeSession = await spectraChatApi.createChatSession(
            workspaceId,
            {
              subject: subject.ref,
              ...(subject.model ? { model: subject.model } : {}),
            },
            controller.signal,
          );
          if (generation !== generationRef.current || controller.signal.aborted) return;
          sessionRef.current = activeSession;
          setSession(activeSession);
        }
      } catch (error) {
        if (generation !== generationRef.current) return;
        if (streamAbortRef.current === controller) streamAbortRef.current = null;
        setSending(false);
        if (!isAbortError(error)) {
          setStreamError(errorMessage(error));
          setDraft(content);
        }
        return;
      }

      const now = new Date().toISOString();
      const userTurnId = `local-user-${clientRequestId}`;
      const assistantPlaceholderId = `local-assistant-${clientRequestId}`;
      activeAssistantIdRef.current = assistantPlaceholderId;

      setTurns((current) => [
        ...current,
        { id: userTurnId, role: "user", content, status: "done", createdAt: now },
        { id: assistantPlaceholderId, role: "assistant", content: "", status: "streaming", createdAt: now },
      ]);

      try {
        await spectraChatApi.streamChatMessage(
          workspaceId,
          activeSession.id,
          { content, clientRequestId },
          (event) => applyStreamEvent(event, generation),
          controller.signal,
        );
        if (generation !== generationRef.current) return;
        const leftoverId = activeAssistantIdRef.current;
        if (leftoverId) {
          activeAssistantIdRef.current = null;
          setTurns((current) =>
            current.map((turn) =>
              turn.id === leftoverId && turn.status === "streaming" ? { ...turn, status: "done" } : turn,
            ),
          );
        }
      } catch (error) {
        if (generation !== generationRef.current) return;
        const failedId = activeAssistantIdRef.current;
        activeAssistantIdRef.current = null;
        if (isAbortError(error)) {
          setTurns((current) =>
            current.map((turn) =>
              turn.id === failedId && turn.status === "streaming" ? { ...turn, status: "stopped" } : turn,
            ),
          );
        } else {
          const message = errorMessage(error);
          setStreamError(message);
          setTurns((current) =>
            current.map((turn) =>
              turn.id === failedId ? { ...turn, status: "failed", error: message } : turn,
            ),
          );
        }
      } finally {
        if (streamAbortRef.current === controller) streamAbortRef.current = null;
        if (generation === generationRef.current) {
          setSending(false);
          setStreaming(false);
          setStopping(false);
        }
      }
    },
    [subject, isManagedSupported, workspaceId, canRun, sending, streaming, applyStreamEvent],
  );

  const handleStop = useCallback(async () => {
    if (!isManagedSupported || !workspaceId) return;
    setStopping(true);
    const generation = generationRef.current;
    const activeSession = sessionRef.current;
    abortActiveStream();
    if (activeSession && subject?.capabilities.cancel) {
      try {
        await spectraChatApi.stopChatSession(workspaceId, activeSession.id);
      } catch {
        // Stream is already aborted; surface no spurious error if cancel raced completion.
      }
    }
    if (generation === generationRef.current) {
      const targetId = activeAssistantIdRef.current;
      activeAssistantIdRef.current = null;
      if (targetId) {
        setTurns((current) =>
          current.map((turn) =>
            turn.id === targetId && turn.status === "streaming" ? { ...turn, status: "stopped" } : turn,
          ),
        );
      }
      setSending(false);
      setStreaming(false);
      setStopping(false);
    }
  }, [isManagedSupported, workspaceId, subject, abortActiveStream]);

  const handleNewChat = useCallback(async () => {
    if (!canRun || !subject || !isManagedSupported || !workspaceId || resetting) return;
    const generation = generationRef.current;
    const existingSession = sessionRef.current;
    setResetting(true);
    abortActiveStream();
    if (existingSession) {
      try {
        if (streaming && subject.capabilities.cancel) {
          await spectraChatApi.stopChatSession(workspaceId, existingSession.id).catch(() => {});
        }
        await spectraChatApi.deleteChatSession(workspaceId, existingSession.id);
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 404)) {
          if (generation === generationRef.current) {
            setResetting(false);
            setStreamError(errorMessage(error));
          }
          return;
        }
      }
    }
    if (generation !== generationRef.current) return;
    resetLocalState();
  }, [canRun, subject, isManagedSupported, workspaceId, resetting, streaming, abortActiveStream, resetLocalState]);

  const handleApprovalDecision = useCallback(
    async (turnId: string, requestId: string, decision: "approve" | "deny") => {
      const activeSession = sessionRef.current;
      if (!activeSession || !workspaceId || !canRun || approvalBusy[requestId]) return;
      const generation = generationRef.current;
      setApprovalBusy((current) => ({ ...current, [requestId]: true }));
      setApprovalErrors((current) => {
        const next = { ...current };
        delete next[requestId];
        return next;
      });
      try {
        const result = await spectraChatApi.decideChatApproval(
          workspaceId,
          activeSession.id,
          requestId,
          { decision },
        );
        if (generation !== generationRef.current) return;
        setTurns((current) =>
          current.map((turn) =>
            turn.id !== turnId
              ? turn
              : {
                  ...turn,
                  approvals: (turn.approvals ?? []).map((item) =>
                    item.requestId === requestId
                      ? { ...item, status: result.decision, canDecide: false }
                      : item,
                  ),
                },
          ),
        );
      } catch (error) {
        if (generation !== generationRef.current) return;
        setApprovalErrors((current) => ({ ...current, [requestId]: errorMessage(error) }));
      } finally {
        if (generation === generationRef.current) {
          setApprovalBusy((current) => {
            const next = { ...current };
            delete next[requestId];
            return next;
          });
        }
      }
    },
    [workspaceId, canRun, approvalBusy],
  );

  const toggleTrace = useCallback(
    async (turn: ChatTurn) => {
      const currentlyOpen = Boolean(openTraces[turn.id]);
      if (currentlyOpen) {
        setOpenTraces((current) => ({ ...current, [turn.id]: false }));
        return;
      }
      setOpenTraces((current) => ({ ...current, [turn.id]: true }));
      if (traces[turn.id] || !workspaceId || !sessionRef.current || !subject?.capabilities.trace) {
        return;
      }
      const generation = generationRef.current;
      setTraceLoading((current) => ({ ...current, [turn.id]: true }));
      setTraceErrors((current) => {
        const next = { ...current };
        delete next[turn.id];
        return next;
      });
      try {
        const result = await spectraChatApi.getChatTurnTrace(
          workspaceId,
          sessionRef.current.id,
          turn.id,
        );
        if (generation !== generationRef.current) return;
        setTraces((current) => ({ ...current, [turn.id]: result.trace }));
      } catch (error) {
        if (generation !== generationRef.current) return;
        setTraceErrors((current) => ({ ...current, [turn.id]: errorMessage(error) }));
      } finally {
        if (generation === generationRef.current) {
          setTraceLoading((current) => {
            const next = { ...current };
            delete next[turn.id];
            return next;
          });
        }
      }
    },
    [openTraces, traces, workspaceId, subject],
  );

  const suggestions = useMemo<ConversationSuggestion[]>(
    () =>
      STARTER_SUGGESTIONS.map((label, index) => ({
        id: `starter-${index}`,
        label,
        icon: <Icon name="MessageSquare" size={14} aria-hidden="true" />,
        onSelect: () => {
          if (canRun && !sending && !streaming) void sendMessage(label);
        },
      })),
    [canRun, sending, streaming, sendMessage],
  );

  const appendVoiceTranscript = useCallback((transcript: string) => {
    setDraft((current) => (current.trim() ? `${current.trimEnd()} ${transcript}` : transcript));
  }, []);
  const voice = useBrowserVoiceInput({
    onTranscript: appendVoiceTranscript,
    disabled: !canRun || loadingSession || resetting || streaming,
  });

  const resetKey = `${sourceKey}:${subject?.key ?? "none"}:${session?.id ?? "new"}`;

  if (!subject) {
    return (
      <ConversationLayout
        resetKey={resetKey}
        active={false}
        embedded
        label="Interactive agent chat"
        icon={<Icon name="MessageSquare" size={22} aria-hidden="true" />}
        heading="Select an agent"
      />
    );
  }

  if (!subject.supported || !isManagedSupported) {
    const link = subjectFallbackLink(mode, subject);
    return (
      <div className="stack">
        <div className="panel stack">
          <div className="panel-head">
            <div className="stack" style={{ gap: 4 }}>
              <h2>{subject.label}</h2>
              {subject.subtitle ? <p className="muted small">{subject.subtitle}</p> : null}
            </div>
            <div className="chip-row" style={{ margin: 0 }}>
              <span className={`kind-badge kind-${subject.runtimeKind}`}>{runtimeKindLabel(subject.runtimeKind)}</span>
              <StatusPill status="read_only" />
            </div>
          </div>
          <Notice tone="warning">
            <span>{subject.unavailableReason ?? "Chat isn't available for this target."}</span>
          </Notice>
          <div className="toolbar">
            <Button asChild variant="outline" size="sm">
              <Link to={link.to}>{link.label}</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const capabilities = capabilityLabels(subject);
  const header = (
    <div className="toolbar" style={{ width: "100%", justifyContent: "space-between", alignItems: "center" }}>
      <div className="stack" style={{ gap: 4, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <strong>{subject.label}</strong>
          <span className={`kind-badge kind-${subject.runtimeKind}`}>{runtimeKindLabel(subject.runtimeKind)}</span>
          {subject.model ? <code className="small muted">{subject.model}</code> : null}
        </div>
        {capabilities.length > 0 ? (
          <div className="chip-row" style={{ margin: 0 }}>
            {capabilities.map((label) => (
              <span key={label} className="chip">
                {label}
              </span>
            ))}
          </div>
        ) : null}
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!canRun || resetting || (!session && turns.length === 0)}
        onClick={() => void handleNewChat()}
      >
        {resetting ? "Starting…" : "New chat"}
      </Button>
    </div>
  );

  return (
    <ConversationLayout
      resetKey={resetKey}
      active={turns.length > 0 || loadingSession || Boolean(sessionError)}
      embedded
      scrollAnchor
      label={`Chat with ${subject.label}`}
      header={header}
      icon={<Icon name="Bot" size={22} aria-hidden="true" />}
      heading={subject.label}
      description={subject.subtitle}
      suggestions={canRun ? suggestions : undefined}
      loading={loadingSession}
      loadingContent={<Loading label="Loading conversation…" />}
      composer={
        <ConversationComposer
          value={draft}
          onChange={setDraft}
          onSend={(message) => void sendMessage(message)}
          onStop={() => void handleStop()}
          streaming={streaming}
          sending={sending}
          stopping={stopping}
          disabled={!canRun || loadingSession || resetting}
          voice={voice}
          placeholder={canRun ? `Message ${subject.label}…` : "Read-only role"}
          readOnlyModelLabel={`${subject.runtimeKind}${subject.model ? ` · ${subject.model}` : ""}`}
          error={streamError}
          onDismissError={() => setStreamError(null)}
        />
      }
    >
      {sessionError ? <Notice tone="error">{sessionError}</Notice> : null}
      {!canRun ? (
        <Notice tone="info">Read-only access.</Notice>
      ) : null}
      {turns.map((turn) => {
        if (turn.role === "user") {
          return (
            <MessageBubble key={turn.id} role="user">
              <ChatMessageContent content={turn.content} format="plain" />
            </MessageBubble>
          );
        }

        const activitySteps = turn.activitySteps ?? [];
        const approvals = turn.approvals ?? [];
        const hasReasoning = Boolean(turn.reasoning);
        const hasTools = activitySteps.length > 0 || approvals.length > 0 || hasReasoning;
        const turnActivity =
          turn.status === "streaming"
            ? !turn.content && activitySteps.length === 0 && !hasReasoning
              ? "streaming"
              : undefined
            : turnStatusToActivity(turn.status);
        const trace = traces[turn.id] ?? turn.trace ?? null;
        const canInspectTrace = turn.status !== "streaming" && (subject.capabilities.trace || Boolean(trace));
        const traceOpen = Boolean(openTraces[turn.id]);

        return (
          <div key={turn.id} className="stack" style={{ gap: 8 }}>
            <MessageBubble
              role="assistant"
              activity={turnActivity}
              error={turn.status === "failed" ? turn.error : undefined}
            >
              {hasTools ? (
                <div className="stack" style={{ gap: 8 }}>
                  {activitySteps.length > 0 || hasReasoning ? (
                    <ExecutionActivity
                      title="Activity"
                      live={turn.status === "streaming"}
                      thinking={turn.reasoning || undefined}
                      steps={chatActivityToExecutionSteps(activitySteps)}
                    />
                  ) : null}
                  {approvals.map((approval) => {
                    const isPending = approval.status === "pending";
                    const canApprove = Boolean(isPending && approval.canDecide && canRun && session);
                    const busy = Boolean(approvalBusy[approval.requestId]);
                    const err = approvalErrors[approval.requestId];
                    return (
                      <div key={approval.requestId} className="stack" style={{ gap: 4 }}>
                        <ToolApproval
                          title={approval.toolName}
                          detail={approval.summary}
                          meta={approval.expiresAt ? `Expires ${approval.expiresAt}` : undefined}
                          status={approval.status as ApprovalStatus}
                          readOnlyReason={
                            isPending && !canApprove
                              ? !canRun
                                ? "Your workspace role cannot approve or deny tool calls."
                                : "Approval is read-only for this session."
                              : undefined
                          }
                          pendingText={busy ? "Submitting decision…" : undefined}
                          onApprove={
                            canApprove
                              ? () => void handleApprovalDecision(turn.id, approval.requestId, "approve")
                              : undefined
                          }
                          onDeny={
                            canApprove
                              ? () => void handleApprovalDecision(turn.id, approval.requestId, "deny")
                              : undefined
                          }
                        />
                        {err ? <Notice tone="error">{err}</Notice> : null}
                      </div>
                    );
                  })}
                </div>
              ) : null}
              <ChatMessageContent content={turn.content} format="markdown" />
            </MessageBubble>
            {canInspectTrace ? (
              <div className="stack" style={{ gap: 8 }}>
                <div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void toggleTrace(turn)}
                  >
                    {traceOpen ? "Hide trace" : "Inspect trace"}
                  </Button>
                </div>
                {traceOpen ? (
                  <div className="stack" style={{ gap: 8 }}>
                    {traceLoading[turn.id] ? <Loading label="Loading execution trace…" /> : null}
                    {traceErrors[turn.id] ? <Notice tone="error">{traceErrors[turn.id]}</Notice> : null}
                    {trace ? (
                      <>
                        <div className="chip-row" style={{ margin: 0 }}>
                          {trace.latencyMs !== undefined ? (
                            <span className="chip">{Math.round(trace.latencyMs).toLocaleString()} ms</span>
                          ) : null}
                          {trace.totalTokens !== undefined ? (
                            <span className="chip">{trace.totalTokens.toLocaleString()} tokens</span>
                          ) : trace.inputTokens !== undefined || trace.outputTokens !== undefined ? (
                            <span className="chip">
                              in {(trace.inputTokens ?? 0).toLocaleString()} / out {(trace.outputTokens ?? 0).toLocaleString()} tokens
                            </span>
                          ) : null}
                          {trace.costUsd !== undefined ? (
                            <span className="chip">{formatUsd(trace.costUsd)}</span>
                          ) : null}
                        </div>
                        <ExecutionTrace
                          label="Turn execution trace"
                          steps={chatTraceToExecutionSteps(trace)}
                          inputLabel="Arguments / input"
                          outputLabel="Observation / output"
                        />
                      </>
                    ) : !traceLoading[turn.id] && !traceErrors[turn.id] ? (
                      <p className="muted small">No trace steps recorded for this turn.</p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
    </ConversationLayout>
  );
}
