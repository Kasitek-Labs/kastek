import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  type ChatApproval,
  type ChatSessionDetail,
  type ChatSessionSummary,
  type ChatSseEvent,
  type ChatSubject,
  type ChatSubjectRef,
  type ChatTurn,
  type ChatTurnTrace,
  type SpectraChatAdapter,
  listWorkspaceChatSubjects,
  resolveChatSubject,
  stripTracePayloads,
} from "../chat/adapters.js";
import { TargetExecutionError } from "../engine.js";
import { SpectraError, conflict, notFound } from "../errors.js";
import {
  type WorkflowDeps,
  delData,
  getData,
  getParams,
  getQuery,
  listData,
  newId,
  nowIso,
  putData,
  workspaceParam,
} from "./util.js";

const subjectRefSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("target"), targetId: z.string().trim().min(1).max(200) }),
  z.object({
    kind: z.literal("profile_installation"),
    installationId: z.string().trim().min(1).max(200),
  }),
  z.object({
    kind: z.literal("profile"),
    profileId: z.string().trim().min(1).max(200),
    revision: z.number().int().positive().optional(),
    installationId: z.string().trim().min(1).max(200).optional(),
    environmentId: z.string().trim().min(1).max(200).optional(),
  }),
  z.object({
    kind: z.literal("agent_server_agent"),
    connectionId: z.string().trim().min(1).max(200),
    agentId: z.string().trim().min(1).max(200),
    versionId: z.string().trim().min(1).max(200).optional(),
    deploymentId: z.string().trim().min(1).max(200).optional(),
  }),
]);

const createSessionSchema = z.object({
  subject: subjectRefSchema,
  model: z.string().trim().min(1).max(200).optional(),
});

const sendMessageSchema = z.object({
  content: z.string().trim().min(1).max(32_000),
  clientRequestId: z.string().trim().min(1).max(200).optional(),
});

const approvalDecisionSchema = z.object({
  decision: z.enum(["approve", "deny"]),
  reason: z.string().trim().max(1000).optional(),
});

interface StoredChatSession {
  id: string;
  workspaceId: string;
  subjectKey: string;
  subject: ChatSubject;
  model?: string;
  upstreamSessionId?: string;
  upstreamRunId?: string;
  turns: ChatTurn[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

interface ActiveChatRun {
  key: string;
  sessionId: string;
  workspaceId: string;
  turnId: string;
  abort: AbortController;
  adapter: SpectraChatAdapter;
  upstreamSessionId?: string;
  upstreamRunId?: string;
  approvals: Map<string, ChatApproval>;
  stopRequested: boolean;
  emit?: (event: ChatSseEvent) => void;
}

const activeRuns = new Map<string, ActiveChatRun>();

function activeKey(workspaceId: string, sessionId: string): string {
  return `${workspaceId}:${sessionId}`;
}

function toPublicTurn(turn: ChatTurn): ChatTurn {
  if (!turn.trace) return turn;
  return {
    ...turn,
    trace: stripTracePayloads(turn.trace),
  };
}

function toSummary(session: StoredChatSession): ChatSessionSummary {
  return {
    id: session.id,
    workspaceId: session.workspaceId,
    subjectKey: session.subjectKey,
    subject: session.subject,
    ...(session.model ? { model: session.model } : {}),
    turnCount: session.turns.length,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
  };
}

function toDetail(session: StoredChatSession): ChatSessionDetail {
  return {
    ...toSummary(session),
    turns: session.turns.map(toPublicTurn),
  };
}

function isStoredSession(raw: Record<string, unknown> | null, workspaceId: string): StoredChatSession | null {
  if (!raw || raw.workspaceId !== workspaceId) return null;
  if (typeof raw.id !== "string" || typeof raw.subjectKey !== "string") return null;
  return raw as unknown as StoredChatSession;
}

function shouldStream(request: FastifyRequest): boolean {
  const query = getQuery(request);
  if (query.stream === "false") return false;
  if (query.stream === "true") return true;
  const accept = String(request.headers.accept ?? "").toLowerCase();
  if (accept.includes("application/json") && !accept.includes("text/event-stream")) {
    return false;
  }
  return true;
}

function corsHeadersFor(request: FastifyRequest, deps: WorkflowDeps): Record<string, string> {
  const frontendUrl = deps.config.frontendUrl;
  if (!frontendUrl) return {};
  let frontendOrigin: string;
  try {
    frontendOrigin = new URL(frontendUrl).origin;
  } catch {
    return {};
  }
  if (request.headers.origin !== frontendOrigin) return {};
  return {
    "access-control-allow-origin": frontendOrigin,
    "access-control-allow-credentials": "true",
    vary: "Origin",
  };
}

async function loadSession(
  deps: WorkflowDeps,
  workspaceId: string,
  sessionId: string,
): Promise<StoredChatSession> {
  const record = await getData(deps, workspaceId, "chat_sessions", sessionId);
  const session = isStoredSession(record, workspaceId);
  if (!session) throw notFound("Chat session");
  return session;
}

async function persistSession(
  deps: WorkflowDeps,
  workspaceId: string,
  session: StoredChatSession,
): Promise<void> {
  await putData(deps, workspaceId, "chat_sessions", session.id, session as unknown as Record<string, unknown>);
}

export function registerChatRoutes(app: FastifyInstance, deps: WorkflowDeps): void {
  app.get("/api/workspaces/:workspaceId/chat/subjects", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const subjects = await listWorkspaceChatSubjects(deps, workspaceId);
    return { subjects };
  });

  app.get("/api/workspaces/:workspaceId/chat/sessions", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const query = getQuery(request);
    const subjectKeyFilter = typeof query.subjectKey === "string" && query.subjectKey.trim()
      ? query.subjectKey.trim()
      : undefined;
    const targetIdFilter = typeof query.targetId === "string" && query.targetId.trim()
      ? query.targetId.trim()
      : undefined;
    const profileIdFilter = typeof query.profileId === "string" && query.profileId.trim()
      ? query.profileId.trim()
      : undefined;
    const installationIdFilter = typeof query.installationId === "string" && query.installationId.trim()
      ? query.installationId.trim()
      : undefined;

    const records = await listData(deps, workspaceId, "chat_sessions");
    const sessions = records
      .map((raw) => isStoredSession(raw, workspaceId))
      .filter((item): item is StoredChatSession => item !== null)
      .filter((item) => {
        if (subjectKeyFilter && item.subjectKey !== subjectKeyFilter) return false;
        if (targetIdFilter && item.subject.targetId !== targetIdFilter) return false;
        if (profileIdFilter && item.subject.profileId !== profileIdFilter) return false;
        if (installationIdFilter && item.subject.installationId !== installationIdFilter) return false;
        return true;
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(toSummary);

    return { sessions };
  });

  app.post("/api/workspaces/:workspaceId/chat/sessions", async (request, reply) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canRun(request, workspaceId);
    const body = createSessionSchema.parse(request.body ?? {});
    const resolved = await resolveChatSubject(deps, workspaceId, body.subject as ChatSubjectRef);

    if (!resolved.subject.supported) {
      throw new SpectraError(
        422,
        resolved.subject.unavailableCode ?? "SUBJECT_UNSUPPORTED",
        resolved.subject.unavailableReason ?? "This subject does not support interactive chat.",
      );
    }

    const id = newId();
    const timestamp = nowIso();
    const model = body.model ?? resolved.subject.model;
    const stored: StoredChatSession = {
      id,
      workspaceId,
      subjectKey: resolved.subject.key,
      subject: resolved.subject,
      ...(model ? { model } : {}),
      turns: [],
      createdBy: ctx.account.id,
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    await persistSession(deps, workspaceId, stored);
    await deps.audit(ctx, "chat.session_created", "chat_session", id, {
      subjectKey: stored.subjectKey,
      runtimeKind: stored.subject.runtimeKind,
    });

    return reply.code(201).send({ session: toDetail(stored) });
  });

  app.get("/api/workspaces/:workspaceId/chat/sessions/:sessionId", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const sessionId = String(getParams(request).sessionId ?? "");
    const session = await loadSession(deps, workspaceId, sessionId);
    return { session: toDetail(session) };
  });

  app.delete("/api/workspaces/:workspaceId/chat/sessions/:sessionId", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canRun(request, workspaceId);
    const sessionId = String(getParams(request).sessionId ?? "");
    const key = activeKey(workspaceId, sessionId);
    const active = activeRuns.get(key);
    if (active) {
      active.stopRequested = true;
      active.abort.abort();
      await active.adapter
        .stopRun?.({
          ...(active.upstreamSessionId ? { upstreamSessionId: active.upstreamSessionId } : {}),
          ...(active.upstreamRunId ? { upstreamRunId: active.upstreamRunId } : {}),
          reason: "Session deleted",
        })
        .catch(() => undefined);
    }
    const deleted = await delData(deps, workspaceId, "chat_sessions", sessionId);
    if (!deleted) throw notFound("Chat session");
    await deps.audit(ctx, "chat.session_deleted", "chat_session", sessionId);
    return { ok: true };
  });

  app.post("/api/workspaces/:workspaceId/chat/sessions/:sessionId/messages", async (request, reply) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canRun(request, workspaceId);
    const sessionId = String(getParams(request).sessionId ?? "");
    const body = sendMessageSchema.parse(request.body ?? {});
    const session = await loadSession(deps, workspaceId, sessionId);
    const key = activeKey(workspaceId, sessionId);

    if (activeRuns.has(key)) {
      throw conflict("CHAT_TURN_IN_PROGRESS", "A response is already streaming for this session.");
    }

    const resolved = await resolveChatSubject(deps, workspaceId, session.subject.ref);
    if (!resolved.subject.supported) {
      throw new SpectraError(
        422,
        resolved.subject.unavailableCode ?? "SUBJECT_UNSUPPORTED",
        resolved.subject.unavailableReason ?? "This subject does not support interactive chat.",
      );
    }

    const adapter = await resolved.createAdapter();
    const stream = shouldStream(request);
    const history = [...session.turns];
    const timestamp = nowIso();

    const userTurn: ChatTurn = {
      id: body.clientRequestId ? `u-${body.clientRequestId}` : newId(),
      role: "user",
      content: body.content,
      status: "done",
      createdAt: timestamp,
    };
    const turnId = newId();
    const assistantTurn: ChatTurn = {
      id: turnId,
      role: "assistant",
      content: "",
      status: "streaming",
      createdAt: timestamp,
      activitySteps: [],
      approvals: [],
    };

    session.subject = resolved.subject;
    session.turns = [...session.turns, userTurn, assistantTurn];
    session.updatedAt = timestamp;
    await persistSession(deps, workspaceId, session);

    const abort = new AbortController();
    const runState: ActiveChatRun = {
      key,
      sessionId,
      workspaceId,
      turnId,
      abort,
      adapter,
      ...(session.upstreamSessionId ? { upstreamSessionId: session.upstreamSessionId } : {}),
      ...(session.upstreamRunId ? { upstreamRunId: session.upstreamRunId } : {}),
      approvals: new Map(),
      stopRequested: false,
    };
    activeRuns.set(key, runState);

    const finalizeTurn = async (
      status: ChatTurn["status"],
      content: string,
      opts: {
        error?: string;
        reasoning?: string;
        activitySteps?: ChatTurn["activitySteps"];
        approvals?: ChatApproval[];
        trace?: ChatTurnTrace;
        upstreamSessionId?: string;
        upstreamRunId?: string;
      } = {},
    ): Promise<ChatTurn> => {
      const mergedApprovals = opts.approvals
        ? opts.approvals.map((approval) => runState.approvals.get(approval.requestId) ?? approval)
        : [...runState.approvals.values()];
      const updatedTurn: ChatTurn = {
        ...assistantTurn,
        content,
        ...(opts.reasoning ? { reasoning: opts.reasoning } : {}),
        status,
        ...(opts.error ? { error: opts.error } : {}),
        ...(opts.activitySteps ? { activitySteps: opts.activitySteps } : {}),
        ...(mergedApprovals.length > 0 ? { approvals: mergedApprovals } : { approvals: [] }),
        ...(opts.trace ? { trace: opts.trace } : {}),
      };
      if (opts.upstreamSessionId) session.upstreamSessionId = opts.upstreamSessionId;
      if (opts.upstreamRunId) session.upstreamRunId = opts.upstreamRunId;
      session.turns = session.turns.map((turn) => (turn.id === turnId ? updatedTurn : turn));
      session.updatedAt = nowIso();
      await persistSession(deps, workspaceId, session);
      return updatedTurn;
    };

    const handleUpstreamMeta = (meta: { upstreamSessionId?: string; upstreamRunId?: string }) => {
      let changed = false;
      if (meta.upstreamSessionId && meta.upstreamSessionId !== runState.upstreamSessionId) {
        runState.upstreamSessionId = meta.upstreamSessionId;
        session.upstreamSessionId = meta.upstreamSessionId;
        changed = true;
      }
      if (meta.upstreamRunId && meta.upstreamRunId !== runState.upstreamRunId) {
        runState.upstreamRunId = meta.upstreamRunId;
        session.upstreamRunId = meta.upstreamRunId;
        changed = true;
      }
      if (changed) {
        void persistSession(deps, workspaceId, session).catch(() => undefined);
      }
    };

    await deps.audit(ctx, "chat.message_sent", "chat_session", sessionId, {
      turnId,
      runtimeKind: adapter.runtimeKind,
      stream,
    });

    if (!stream) {
      try {
        const result = await adapter.sendTurn({
          sessionId,
          turnId,
          message: body.content,
          history,
          ...(session.upstreamSessionId ? { upstreamSessionId: session.upstreamSessionId } : {}),
          ...(session.model ? { model: session.model } : {}),
          signal: abort.signal,
          emit: (event) => {
            if (event.type === "approval.requested") {
              runState.approvals.set(event.approval.requestId, event.approval);
            } else if (event.type === "approval.resolved") {
              const prev = runState.approvals.get(event.requestId);
              if (prev) {
                runState.approvals.set(event.requestId, {
                  ...prev,
                  status: event.decision,
                  canDecide: false,
                });
              }
            }
          },
          onUpstreamMeta: handleUpstreamMeta,
        });

        const updatedTurn = await finalizeTurn(result.status, result.content, {
          ...(result.error ? { error: result.error } : {}),
          ...(result.reasoning ? { reasoning: result.reasoning } : {}),
          activitySteps: result.activitySteps,
          approvals: result.approvals,
          trace: result.trace,
          ...(result.upstreamSessionId ? { upstreamSessionId: result.upstreamSessionId } : {}),
          ...(result.upstreamRunId ? { upstreamRunId: result.upstreamRunId } : {}),
        });

        return reply.code(200).send({
          session: toDetail(session),
          turn: toPublicTurn(updatedTurn),
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await finalizeTurn("failed", "", {
          error: message,
          trace: { runtimeKind: adapter.runtimeKind, steps: [] },
        });
        throw error;
      } finally {
        activeRuns.delete(key);
      }
    }

    // SSE streaming mode via reply.hijack().
    reply.hijack();
    const raw = reply.raw;
    const headers: Record<string, string> = {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
      ...corsHeadersFor(request, deps),
    };
    raw.writeHead(200, headers);
    raw.flushHeaders();

    const writeEvent = (event: ChatSseEvent) => {
      if (raw.writableEnded || raw.destroyed) return;
      raw.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    };

    runState.emit = writeEvent;

    const onClose = () => {
      if (!raw.writableEnded && !abort.signal.aborted) {
        abort.abort();
      }
    };
    raw.on("close", onClose);

    try {
      writeEvent({
        type: "session.ready",
        sessionId,
        turnId,
        runtimeKind: adapter.runtimeKind,
        capabilities: adapter.capabilities,
      });

      const result = await adapter.sendTurn({
        sessionId,
        turnId,
        message: body.content,
        history,
        ...(session.upstreamSessionId ? { upstreamSessionId: session.upstreamSessionId } : {}),
        ...(session.model ? { model: session.model } : {}),
        signal: abort.signal,
        emit: (event) => {
          if (event.type === "approval.requested") {
            runState.approvals.set(event.approval.requestId, event.approval);
          } else if (event.type === "approval.resolved") {
            const prev = runState.approvals.get(event.requestId);
            if (prev) {
              runState.approvals.set(event.requestId, {
                ...prev,
                status: event.decision,
                canDecide: false,
              });
            }
          }
          writeEvent(event);
        },
        onUpstreamMeta: handleUpstreamMeta,
      });

      const finalStatus = runState.stopRequested ? "stopped" : result.status;
      const updatedTurn = await finalizeTurn(finalStatus, result.content, {
        ...(result.error ? { error: result.error } : {}),
        ...(result.reasoning ? { reasoning: result.reasoning } : {}),
        activitySteps: result.activitySteps,
        approvals: result.approvals,
        trace: result.trace,
        ...(result.upstreamSessionId ? { upstreamSessionId: result.upstreamSessionId } : {}),
        ...(result.upstreamRunId ? { upstreamRunId: result.upstreamRunId } : {}),
      });

      if (finalStatus === "failed") {
        writeEvent({
          type: "turn.error",
          turnId,
          code: "TURN_FAILED",
          message: result.error ?? "Turn failed",
        });
      } else {
        writeEvent({
          type: "turn.completed",
          turnId,
          turn: toPublicTurn(updatedTurn),
        });
      }
    } catch (error) {
      const code =
        error instanceof SpectraError || error instanceof TargetExecutionError
          ? error.code
          : "TURN_FAILED";
      const message = error instanceof Error ? error.message : String(error);
      await finalizeTurn("failed", "", {
        error: message,
        trace: { runtimeKind: adapter.runtimeKind, steps: [] },
      }).catch(() => undefined);
      writeEvent({ type: "turn.error", turnId, code, message });
    } finally {
      raw.off("close", onClose);
      activeRuns.delete(key);
      if (!raw.writableEnded && !raw.destroyed) {
        raw.end();
      }
    }
  });

  app.post("/api/workspaces/:workspaceId/chat/sessions/:sessionId/stop", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canRun(request, workspaceId);
    const sessionId = String(getParams(request).sessionId ?? "");
    const session = await loadSession(deps, workspaceId, sessionId);
    const active = activeRuns.get(activeKey(workspaceId, sessionId));

    if (!active) {
      return { ok: true, stopped: false };
    }

    active.stopRequested = true;
    active.abort.abort();
    await active.adapter
      .stopRun?.({
        ...(active.upstreamSessionId ?? session.upstreamSessionId
          ? { upstreamSessionId: active.upstreamSessionId ?? session.upstreamSessionId }
          : {}),
        ...(active.upstreamRunId ?? session.upstreamRunId
          ? { upstreamRunId: active.upstreamRunId ?? session.upstreamRunId }
          : {}),
        reason: "Stopped by user",
      })
      .catch(() => undefined);

    await deps.audit(ctx, "chat.session_stopped", "chat_session", sessionId, {
      turnId: active.turnId,
    });
    return { ok: true, stopped: true };
  });

  app.post(
    "/api/workspaces/:workspaceId/chat/sessions/:sessionId/approvals/:requestId",
    async (request) => {
      const workspaceId = workspaceParam(request);
      const ctx = await deps.canRun(request, workspaceId);
      const params = getParams(request);
      const sessionId = String(params.sessionId ?? "");
      const requestId = String(params.requestId ?? "");
      const body = approvalDecisionSchema.parse(request.body ?? {});
      const session = await loadSession(deps, workspaceId, sessionId);
      const active = activeRuns.get(activeKey(workspaceId, sessionId));

      let adapter: SpectraChatAdapter;
      if (active) {
        adapter = active.adapter;
      } else {
        const resolved = await resolveChatSubject(deps, workspaceId, session.subject.ref);
        adapter = await resolved.createAdapter();
      }

      if (!adapter.decideApproval) {
        throw new SpectraError(
          422,
          "APPROVALS_UNSUPPORTED",
          "This chat runtime does not support approval decisions.",
        );
      }

      const result = await adapter.decideApproval({
        requestId,
        ...(active?.upstreamSessionId ?? session.upstreamSessionId
          ? { upstreamSessionId: active?.upstreamSessionId ?? session.upstreamSessionId }
          : {}),
        ...(active?.upstreamRunId ?? session.upstreamRunId
          ? { upstreamRunId: active?.upstreamRunId ?? session.upstreamRunId }
          : {}),
        decision: body.decision,
        ...(body.reason ? { reason: body.reason } : {}),
      });

      if (active) {
        const prev = active.approvals.get(requestId);
        active.approvals.set(requestId, {
          requestId,
          toolName: prev?.toolName ?? "tool",
          ...(prev?.summary ? { summary: prev.summary } : {}),
          ...(prev?.expiresAt ? { expiresAt: prev.expiresAt } : {}),
          canDecide: false,
          status: result.decision,
        });
        active.emit?.({
          type: "approval.resolved",
          turnId: active.turnId,
          requestId,
          decision: result.decision,
        });
      }

      // Persist updated approval state on any matching turn.
      let touched = false;
      session.turns = session.turns.map((turn) => {
        if (!turn.approvals?.some((approval) => approval.requestId === requestId)) return turn;
        touched = true;
        return {
          ...turn,
          approvals: turn.approvals.map((approval) =>
            approval.requestId === requestId
              ? { ...approval, status: result.decision, canDecide: false }
              : approval,
          ),
        };
      });
      if (touched) {
        session.updatedAt = nowIso();
        await persistSession(deps, workspaceId, session);
      }

      await deps.audit(ctx, "chat.approval_decided", "chat_session", sessionId, {
        requestId,
        decision: result.decision,
      });

      return { ok: true, decision: result.decision };
    },
  );

  app.get(
    "/api/workspaces/:workspaceId/chat/sessions/:sessionId/turns/:turnId/trace",
    async (request) => {
      const workspaceId = workspaceParam(request);
      await deps.canRead(request, workspaceId);
      const params = getParams(request);
      const sessionId = String(params.sessionId ?? "");
      const turnId = String(params.turnId ?? "");
      const session = await loadSession(deps, workspaceId, sessionId);
      const turn = session.turns.find((item) => item.id === turnId);
      if (!turn || !turn.trace) throw notFound("Turn trace");
      return { turnId: turn.id, trace: turn.trace };
    },
  );
}
