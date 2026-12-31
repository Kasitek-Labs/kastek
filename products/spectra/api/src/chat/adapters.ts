import { randomUUID } from "node:crypto";
import { redactValue } from "@kasitek/evals-core";
import { AgnoAgentOSError, AgnoAgentOSClient } from "@kasitek/evals-targets";
import { agnoAgentIdForProfile, requireAgnoProfileConfig } from "../agno.js";
import { decryptSecret } from "../crypto.js";
import {
  TargetExecutionError,
  assertNetworkAllowed,
  executeTarget,
  validateTargetUrl,
} from "../engine.js";
import { SpectraEvalStoreView } from "../environment-store.js";
import { SpectraError, badRequest, notFound } from "../errors.js";
import {
  listProfileInstallations,
  type ProfileInstallationRecord,
} from "../profile-installation-core.js";
import type { HttpTargetConfig, NexusTargetConfig, TargetRecord } from "../types.js";
import {
  probeAgentServer,
  publicAgentRow,
  resolveAgentConnectionCredentials,
} from "../workflows/connections.js";
import { type WorkflowDeps, asRecord, getData, listData, putData } from "../workflows/util.js";

/* ------------------------------------------------------------------ contract */

export type ChatRuntimeKind =
  | "nexus"
  | "agno"
  | "http-json"
  | "fixture"
  | "codex"
  | "opencode"
  | "unsupported";

export type ChatSubjectRef =
  | { kind: "target"; targetId: string }
  | { kind: "profile_installation"; installationId: string }
  | {
      kind: "profile";
      profileId: string;
      revision?: number;
      installationId?: string;
      environmentId?: string;
    }
  | {
      kind: "agent_server_agent";
      connectionId: string;
      agentId: string;
      versionId?: string;
      deploymentId?: string;
    };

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
  status:
    | "pending"
    | "running"
    | "success"
    | "error"
    | "denied"
    | "cancelled"
    | "awaiting-approval";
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

export type ChatSseEvent =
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

/* ----------------------------------------------------------- adapter interface */

export interface ChatAdapterSendInput {
  sessionId: string;
  turnId: string;
  message: string;
  history: ChatTurn[];
  upstreamSessionId?: string;
  model?: string;
  signal: AbortSignal;
  emit: (event: ChatSseEvent) => void;
  onUpstreamMeta?: (meta: { upstreamSessionId?: string; upstreamRunId?: string }) => void;
}

export interface ChatAdapterSendResult {
  content: string;
  reasoning?: string;
  status: "done" | "stopped" | "failed";
  error?: string;
  activitySteps: ChatActivityStep[];
  approvals: ChatApproval[];
  trace: ChatTurnTrace;
  upstreamSessionId?: string;
  upstreamRunId?: string;
}

export interface SpectraChatAdapter {
  readonly runtimeKind: ChatRuntimeKind;
  readonly capabilities: ChatCapabilities;
  sendTurn(input: ChatAdapterSendInput): Promise<ChatAdapterSendResult>;
  stopRun?(input: {
    upstreamSessionId?: string;
    upstreamRunId?: string;
    reason?: string;
  }): Promise<boolean>;
  decideApproval?(input: {
    requestId: string;
    upstreamSessionId?: string;
    upstreamRunId?: string;
    decision: "approve" | "deny";
    reason?: string;
  }): Promise<{ ok: boolean; decision: "approved" | "denied" }>;
}

export interface ResolvedChatSubject {
  subject: ChatSubject;
  createAdapter: () => Promise<SpectraChatAdapter>;
}

/* ------------------------------------------------------------------ constants */

const NO_CAPABILITIES: ChatCapabilities = {
  streaming: false,
  approvals: false,
  cancel: false,
  trace: false,
  multiTurn: false,
};

const NEXUS_CAPABILITIES: ChatCapabilities = {
  streaming: true,
  approvals: true,
  cancel: true,
  trace: true,
  multiTurn: true,
};

const AGNO_CAPABILITIES: ChatCapabilities = {
  streaming: false,
  approvals: false,
  cancel: true,
  trace: true,
  multiTurn: true,
};

const HTTP_JSON_CAPABILITIES: ChatCapabilities = {
  streaming: false,
  approvals: false,
  cancel: true,
  trace: true,
  multiTurn: true,
};

const NEXUS_TERMINAL_STATUSES = new Set([
  "completed",
  "done",
  "succeeded",
  "success",
  "failed",
  "error",
  "cancelled",
  "canceled",
  "stopped",
]);

/* -------------------------------------------------------------------- helpers */

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function collectSecrets(secrets: Array<string | undefined>): string[] {
  return [...new Set(secrets.filter((value): value is string => typeof value === "string" && value.length >= 4))];
}

function redactText(text: string, secrets: string[]): string {
  let out = text;
  for (const secret of secrets) {
    if (secret.length >= 4) out = out.split(secret).join("[REDACTED]");
  }
  return out;
}

function redactUnknown(value: unknown, secrets: string[]): unknown {
  if (value === undefined) return undefined;
  const options = secrets.length > 0 ? { extraSecrets: secrets } : {};
  try {
    return redactValue(value, options);
  } catch {
    return typeof value === "string" ? redactText(value, secrets) : "[UNSERIALIZABLE]";
  }
}

export function stripTracePayloads(trace: ChatTurnTrace): ChatTurnTrace {
  return {
    ...trace,
    steps: trace.steps.map(({ input: _input, output: _output, meta: _meta, ...safe }) => safe),
  };
}

function toPublicActivityStep(step: ChatTraceStep): ChatActivityStep {
  return {
    id: step.id,
    ...(step.parentId ? { parentId: step.parentId } : {}),
    ...(step.kind ? { kind: step.kind } : {}),
    name: step.name,
    ...(step.description ? { description: step.description } : {}),
    status: step.status,
    ...(step.durationMs !== undefined ? { durationMs: step.durationMs } : {}),
    ...(step.error ? { error: step.error } : {}),
  };
}

function safeUrlLabel(rawUrl: string | undefined): string | undefined {
  if (!rawUrl) return undefined;
  try {
    const parsed = new URL(rawUrl);
    return parsed.origin;
  } catch {
    return undefined;
  }
}

function parseJsonObject(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  if (typeof value === "string" && value.trim()) {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  return {};
}

function parseMaybeJson(value: unknown): unknown {
  if (value === undefined) return undefined;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as unknown;
    } catch {
      return value;
    }
  }
  return value;
}

async function resolveWorkspaceSecret(
  deps: WorkflowDeps,
  workspaceId: string,
  secretRef: string | undefined,
): Promise<string | undefined> {
  if (!secretRef) return undefined;
  const ciphertext = await deps.store.getSecretCiphertext(workspaceId, secretRef);
  if (!ciphertext) {
    throw new TargetExecutionError("secret_unavailable", `Workspace secret "${secretRef}" is missing`);
  }
  if (!deps.secretKey) {
    throw new TargetExecutionError("secret_unavailable", "Workspace secrets are not configured");
  }
  return decryptSecret(ciphertext, deps.secretKey);
}

async function assertOutboundUrl(deps: WorkflowDeps, rawUrl: string): Promise<URL> {
  let url: URL;
  try {
    url = validateTargetUrl(rawUrl, deps.policy);
  } catch (error) {
    throw new SpectraError(
      400,
      "DESTINATION_BLOCKED",
      error instanceof Error ? error.message : "Destination URL blocked by outbound policy",
    );
  }
  try {
    await assertNetworkAllowed(url, deps.policy, deps.lookupImpl);
  } catch (error) {
    throw new SpectraError(
      400,
      "DESTINATION_BLOCKED",
      error instanceof Error ? error.message : "Destination blocked by outbound policy",
    );
  }
  return url;
}

async function guardedFetch(
  deps: WorkflowDeps,
  rawUrl: string,
  init: RequestInit,
): Promise<Response> {
  await assertOutboundUrl(deps, rawUrl);
  const fetchImpl = deps.fetchImpl ?? fetch;
  return fetchImpl(rawUrl, {
    ...init,
    redirect: "error",
  });
}

async function readJsonRecord(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text().catch(() => "");
  if (!text) return {};
  try {
    const parsed = JSON.parse(text) as unknown;
    return asRecord(parsed);
  } catch {
    return {};
  }
}

function mapStepStatus(raw: unknown, fallback: ChatActivityStep["status"] = "running"): ChatActivityStep["status"] {
  const value = String(raw ?? "").toLowerCase();
  if (value === "pending" || value === "queued") return "pending";
  if (value === "running" || value === "in_progress" || value === "started") return "running";
  if (value === "completed" || value === "succeeded" || value === "success" || value === "done" || value === "ok") return "success";
  if (value === "failed" || value === "error") return "error";
  if (value === "denied" || value === "rejected") return "denied";
  if (value === "cancelled" || value === "canceled" || value === "stopped") return "cancelled";
  if (value === "awaiting-approval" || value === "awaiting_approval" || value === "waiting") return "awaiting-approval";
  return fallback;
}

function extractReplyText(payload: Record<string, unknown>): string | undefined {
  for (const key of ["reply", "content", "output", "text"]) {
    if (typeof payload[key] === "string") return payload[key] as string;
  }
  const message = asRecord(payload.message);
  if (typeof message.content === "string") return message.content;
  const assistantMessage = asRecord(payload.assistantMessage);
  if (typeof assistantMessage.content === "string") return assistantMessage.content;
  return undefined;
}

function formatHttpFollowupMessage(message: string, history: ChatTurn[]): string {
  if (history.length === 0) return message;
  const recent = history
    .filter((turn) => turn.content.trim().length > 0)
    .slice(-10)
    .map((turn) => `${turn.role === "user" ? "User" : "Assistant"}: ${turn.content}`);
  if (recent.length === 0) return message;
  return `${recent.join("\n")}\nUser: ${message}`;
}

/* ----------------------------------------------------- Nexus chat adapter */

export interface NexusAdapterConfig {
  deps: WorkflowDeps;
  workspaceId: string;
  connectionId: string;
  agentId: string;
  versionId?: string;
  deploymentId?: string;
  model?: string;
}

export class NexusAgentServerChatAdapter implements SpectraChatAdapter {
  readonly runtimeKind: ChatRuntimeKind = "nexus";
  readonly capabilities: ChatCapabilities = { ...NEXUS_CAPABILITIES };

  constructor(private readonly config: NexusAdapterConfig) {}

  private async resolveCredentials(): Promise<{ baseUrl: string; token: string; secrets: string[] }> {
    const creds = await resolveAgentConnectionCredentials(
      this.config.deps,
      this.config.workspaceId,
      this.config.connectionId,
    );
    const baseUrl = creds.baseUrl.replace(/\/+$/, "");
    await assertOutboundUrl(this.config.deps, baseUrl);
    return { baseUrl, token: creds.token, secrets: collectSecrets([creds.token]) };
  }

  private authHeaders(token: string, extra: Record<string, string> = {}): Record<string, string> {
    return {
      accept: "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...extra,
    };
  }

  private requestSignal(signal: AbortSignal, timeoutMs?: number): AbortSignal {
    const limit = Math.min(timeoutMs ?? this.config.deps.policy.timeoutMs ?? 60_000, 120_000);
    return AbortSignal.any([signal, AbortSignal.timeout(limit)]);
  }

  async sendTurn(input: ChatAdapterSendInput): Promise<ChatAdapterSendResult> {
    const started = Date.now();
    const { baseUrl, token, secrets } = await this.resolveCredentials();
    const model = input.model ?? this.config.model;

    let upstreamSessionId = input.upstreamSessionId;
    let upstreamRunId: string | undefined;
    let content = "";
    let reasoning = "";
    let status: "done" | "stopped" | "failed" = "done";
    let errorMessage: string | undefined;
    let costUsd: number | undefined;
    let inputTokens: number | undefined;
    let outputTokens: number | undefined;
    let totalTokens: number | undefined;
    let reportedLatencyMs: number | undefined;

    const stepsMap = new Map<string, ChatTraceStep>();
    const approvalsMap = new Map<string, ChatApproval>();

    const upsertStep = (rawStep: ChatTraceStep, shouldEmit: boolean) => {
      const prev = stepsMap.get(rawStep.id);
      const merged: ChatTraceStep = {
        ...(prev ?? {}),
        ...rawStep,
        ...(rawStep.input !== undefined
          ? { input: redactUnknown(rawStep.input, secrets) }
          : prev?.input !== undefined
            ? { input: prev.input }
            : {}),
        ...(rawStep.output !== undefined
          ? { output: redactUnknown(rawStep.output, secrets) }
          : prev?.output !== undefined
            ? { output: prev.output }
            : {}),
        ...(rawStep.meta !== undefined
          ? { meta: redactText(rawStep.meta, secrets) }
          : prev?.meta !== undefined
            ? { meta: prev.meta }
            : {}),
        ...(rawStep.description !== undefined
          ? { description: redactText(rawStep.description, secrets) }
          : prev?.description !== undefined
            ? { description: prev.description }
            : {}),
        ...(rawStep.error !== undefined
          ? { error: redactText(rawStep.error, secrets) }
          : prev?.error !== undefined
            ? { error: prev.error }
            : {}),
      };
      stepsMap.set(merged.id, merged);
      if (shouldEmit) {
        input.emit({
          type: "activity.step",
          turnId: input.turnId,
          step: toPublicActivityStep(merged),
        });
      }
    };

    const upsertApproval = (raw: Record<string, unknown>, shouldEmit: boolean) => {
      const requestId =
        nonEmptyString(raw.requestId) ??
        nonEmptyString(raw.request_id) ??
        nonEmptyString(raw.id);
      if (!requestId) return;
      const toolName =
        nonEmptyString(raw.toolName) ??
        nonEmptyString(raw.tool_name) ??
        nonEmptyString(raw.tool) ??
        "tool";
      const summaryRaw = nonEmptyString(raw.summary) ?? nonEmptyString(raw.reason) ?? nonEmptyString(raw.description);
      const expiresAt = nonEmptyString(raw.expiresAt) ?? nonEmptyString(raw.expires_at);
      const statusRaw = String(raw.status ?? "pending").toLowerCase();
      const approvalStatus: ChatApproval["status"] =
        statusRaw === "approved" || statusRaw === "denied" || statusRaw === "expired"
          ? statusRaw
          : "pending";
      const approval: ChatApproval = {
        requestId,
        toolName,
        ...(summaryRaw ? { summary: redactText(summaryRaw, secrets) } : {}),
        ...(expiresAt ? { expiresAt } : {}),
        canDecide: approvalStatus === "pending",
        status: approvalStatus,
      };
      const existed = approvalsMap.has(requestId);
      const prevStatus = approvalsMap.get(requestId)?.status;
      approvalsMap.set(requestId, approval);
      if (shouldEmit && !existed) {
        input.emit({ type: "approval.requested", turnId: input.turnId, approval });
      } else if (shouldEmit && existed && prevStatus === "pending" && approval.status !== "pending") {
        input.emit({
          type: "approval.resolved",
          turnId: input.turnId,
          requestId,
          decision: approval.status as "approved" | "denied" | "expired",
        });
      }
    };

    const captureMetrics = (payload: Record<string, unknown>) => {
      const metrics = asRecord(payload.metrics ?? payload.usage);
      const latency = finiteNumber(metrics.latencyMs ?? metrics.latency_ms ?? payload.latencyMs);
      if (latency !== undefined) reportedLatencyMs = latency;
      const durationSec = finiteNumber(metrics.duration);
      if (durationSec !== undefined && reportedLatencyMs === undefined) {
        reportedLatencyMs = Math.round(durationSec * 1000);
      }
      const cost = finiteNumber(metrics.costUsd ?? metrics.cost_usd ?? metrics.cost);
      if (cost !== undefined) costUsd = cost;
      const inTok = finiteNumber(metrics.inputTokens ?? metrics.input_tokens);
      if (inTok !== undefined) inputTokens = inTok;
      const outTok = finiteNumber(metrics.outputTokens ?? metrics.output_tokens);
      if (outTok !== undefined) outputTokens = outTok;
      const totTok = finiteNumber(metrics.totalTokens ?? metrics.total_tokens);
      if (totTok !== undefined) totalTokens = totTok;
    };

    const appendDelta = (rawDelta: string) => {
      if (!rawDelta) return;
      const safe = redactText(rawDelta, secrets);
      content += safe;
      input.emit({ type: "text.delta", turnId: input.turnId, delta: safe });
    };

    const appendReasoning = (rawDelta: string) => {
      if (!rawDelta || reasoning.length >= 16_000) return;
      const safe = redactText(rawDelta, secrets).slice(0, 16_000 - reasoning.length);
      if (!safe) return;
      reasoning += safe;
      input.emit({ type: "reasoning.delta", turnId: input.turnId, delta: safe });
    };

    const buildResult = (): ChatAdapterSendResult => {
      const traceSteps = [...stepsMap.values()];
      const latencyMs = reportedLatencyMs ?? Math.max(0, Date.now() - started);
      const computedTotalTokens =
        totalTokens ??
        (inputTokens !== undefined || outputTokens !== undefined
          ? (inputTokens ?? 0) + (outputTokens ?? 0)
          : undefined);
      const trace: ChatTurnTrace = {
        runtimeKind: "nexus",
        latencyMs,
        ...(costUsd !== undefined ? { costUsd } : {}),
        ...(inputTokens !== undefined ? { inputTokens } : {}),
        ...(outputTokens !== undefined ? { outputTokens } : {}),
        ...(computedTotalTokens !== undefined ? { totalTokens: computedTotalTokens } : {}),
        ...(upstreamRunId ? { upstreamRunId } : {}),
        ...(upstreamSessionId ? { upstreamSessionId } : {}),
        steps: traceSteps,
      };
      return {
        content,
        ...(reasoning ? { reasoning } : {}),
        status,
        ...(errorMessage ? { error: redactText(errorMessage, secrets) } : {}),
        activitySteps: traceSteps.map(toPublicActivityStep),
        approvals: [...approvalsMap.values()],
        trace,
        ...(upstreamSessionId ? { upstreamSessionId } : {}),
        ...(upstreamRunId ? { upstreamRunId } : {}),
      };
    };

    try {
      const isFirstTurn = !upstreamSessionId;
      const postUrl = isFirstTurn
        ? `${baseUrl}/v1/sessions`
        : `${baseUrl}/v1/sessions/${encodeURIComponent(upstreamSessionId!)}/messages`;
      const postBody = isFirstTurn
        ? {
            agentId: this.config.agentId,
            mode: "live",
            message: input.message,
            async: true,
            ...(this.config.deploymentId ? { deploymentId: this.config.deploymentId } : {}),
            ...(this.config.versionId ? { versionId: this.config.versionId } : {}),
            ...(model ? { model } : {}),
          }
        : {
            content: input.message,
            async: true,
            ...(model ? { model } : {}),
          };

      const startResponse = await guardedFetch(this.config.deps, postUrl, {
        method: "POST",
        headers: this.authHeaders(token, { "content-type": "application/json" }),
        body: JSON.stringify(postBody),
        signal: this.requestSignal(input.signal),
      });

      const startPayload = await readJsonRecord(startResponse);
      if (!startResponse.ok) {
        const rawErr = asRecord(startPayload.error);
        const detail =
          nonEmptyString(rawErr.message) ??
          nonEmptyString(startPayload.detail) ??
          `Nexus returned HTTP ${startResponse.status}`;
        status = "failed";
        errorMessage = redactText(detail, secrets);
        return buildResult();
      }

      const sessionObj = asRecord(startPayload.session);
      const runObj = asRecord(startPayload.run);
      const returnedSessionId =
        nonEmptyString(startPayload.sessionId) ??
        nonEmptyString(sessionObj.sessionId) ??
        nonEmptyString(sessionObj.id) ??
        (isFirstTurn ? nonEmptyString(startPayload.id) : undefined);
      const returnedRunId =
        nonEmptyString(startPayload.runId) ??
        nonEmptyString(runObj.id) ??
        nonEmptyString(runObj.runId);

      if (returnedSessionId) upstreamSessionId = returnedSessionId;
      if (returnedRunId) upstreamRunId = returnedRunId;
      if (upstreamSessionId || upstreamRunId) {
        input.onUpstreamMeta?.({
          ...(upstreamSessionId ? { upstreamSessionId } : {}),
          ...(upstreamRunId ? { upstreamRunId } : {}),
        });
      }

      captureMetrics(startPayload);

      // Immediate synchronous reply (no async run pending).
      const immediateReply = extractReplyText(startPayload);
      const runStatus = String(startPayload.status ?? runObj.status ?? "").toLowerCase();
      const asyncPending =
        Boolean(upstreamRunId) && !NEXUS_TERMINAL_STATUSES.has(runStatus) && immediateReply === undefined;
      if (immediateReply !== undefined && !asyncPending) {
        appendDelta(immediateReply);
        const rawTools = Array.isArray(startPayload.tools)
          ? startPayload.tools
          : Array.isArray(startPayload.steps)
            ? startPayload.steps
            : [];
        rawTools.forEach((entry, idx) => {
          const item = asRecord(entry);
          upsertStep(
            {
              id: nonEmptyString(item.id) ?? nonEmptyString(item.callId) ?? `step-${idx + 1}`,
              kind: "tool",
              name: nonEmptyString(item.name) ?? nonEmptyString(item.toolName) ?? "tool",
              status: mapStepStatus(item.status, "success"),
              ...(item.input !== undefined || item.arguments !== undefined
                ? { input: item.input ?? item.arguments }
                : {}),
              ...(item.output !== undefined || item.result !== undefined
                ? { output: item.output ?? item.result }
                : {}),
            },
            true,
          );
        });
        return buildResult();
      }

      const handleEvent = (eventName: string, payload: Record<string, unknown>): "continue" | "done" | "failed" | "stopped" => {
        const data = Object.keys(asRecord(payload.data)).length > 0 ? asRecord(payload.data) : payload;
        const type = nonEmptyString(eventName) || nonEmptyString(payload.type) || "";

        if (type === "reasoning.delta") {
          const delta =
            typeof payload.delta === "string"
              ? payload.delta
              : typeof data.delta === "string"
                ? data.delta
                : "";
          appendReasoning(delta);
          return "continue";
        }

        if (type === "message.delta" || type === "assistant.delta" || type === "text.delta") {
          const delta =
            typeof payload.delta === "string"
              ? payload.delta
              : typeof data.delta === "string"
                ? data.delta
                : typeof payload.text === "string"
                  ? payload.text
                  : typeof data.text === "string"
                    ? data.text
                    : typeof data.content === "string"
                      ? data.content
                      : "";
          appendDelta(delta);
          return "continue";
        }

        if (type === "message.completed" || type === "assistant.message") {
          const finalText =
            typeof data.content === "string"
              ? data.content
              : typeof payload.content === "string"
                ? payload.content
                : "";
          if (finalText && !content) {
            appendDelta(finalText);
          } else if (finalText && finalText.startsWith(content) && finalText.length > content.length) {
            appendDelta(finalText.slice(content.length));
          }
          return "continue";
        }

        if (
          type === "tool.requested" ||
          type === "tool.started" ||
          type === "tool.completed" ||
          type === "tool.failed" ||
          type === "tool.denied" ||
          type === "tool.timed_out" ||
          type === "tool.retried" ||
          type === "tool.truncated"
        ) {
          const id =
            nonEmptyString(data.callId) ??
            nonEmptyString(data.id) ??
            nonEmptyString(data.toolCallId) ??
            nonEmptyString(payload.callId) ??
            `tool-${stepsMap.size + 1}`;
          const name =
            nonEmptyString(data.toolName) ??
            nonEmptyString(data.tool_name) ??
            nonEmptyString(data.name) ??
            stepsMap.get(id)?.name ??
            "tool";
          const stepStatus: ChatActivityStep["status"] =
            type === "tool.requested" || type === "tool.retried"
              ? "pending"
              : type === "tool.started"
                ? "running"
                : type === "tool.completed" || type === "tool.truncated"
                  ? data.isError === true
                    ? "error"
                    : "success"
                  : type === "tool.denied"
                    ? "denied"
                    : "error";
          const rawInput = data.input ?? data.arguments ?? data.args;
          const rawOutput = data.output ?? data.result;
          const metaVal = nonEmptyString(data.meta);
          const errVal =
            nonEmptyString(data.error) ??
            nonEmptyString(data.message) ??
            nonEmptyString(data.reason) ??
            (typeof data.isError === "boolean" && data.isError ? "Tool execution failed" : undefined);
          const durationMs = finiteNumber(data.durationMs ?? data.duration_ms ?? data.latencyMs);
          const description = nonEmptyString(data.description);
          const parentId = nonEmptyString(data.parentId ?? data.parent_id);
          upsertStep(
            {
              id,
              ...(parentId ? { parentId } : {}),
              kind: "tool",
              name,
              ...(description ? { description } : {}),
              status: stepStatus,
              ...(durationMs !== undefined ? { durationMs } : {}),
              ...(errVal ? { error: errVal } : {}),
              ...(rawInput !== undefined ? { input: rawInput } : {}),
              ...(rawOutput !== undefined ? { output: rawOutput } : {}),
              ...(metaVal ? { meta: metaVal } : {}),
            },
            true,
          );
          return "continue";
        }

        if (type === "context.retrieval" || type === "context.retrieval_failed") {
          const eventId = nonEmptyString(payload.id) ?? `knowledge-${stepsMap.size + 1}`;
          const knowledgeCount = finiteNumber(data.knowledgeCount ?? data.passages ?? data.count) ?? 0;
          const memoryCount = finiteNumber(data.memoryCount) ?? 0;
          const parts: string[] = [];
          if (knowledgeCount > 0) parts.push(`Retrieved ${knowledgeCount} passage${knowledgeCount === 1 ? "" : "s"}`);
          if (memoryCount > 0) parts.push(`Read ${memoryCount} memory item${memoryCount === 1 ? "" : "s"}`);
          const failed = type === "context.retrieval_failed";
          const reason = nonEmptyString(data.reason);
          upsertStep(
            {
              id: `knowledge:${eventId}`,
              kind: "tool",
              name: parts.join(" · ") || "Reading documents",
              status: failed ? "error" : "success",
              ...(failed && reason ? { error: reason } : {}),
            },
            true,
          );
          return "continue";
        }

        if (type === "model.started" || type === "model.completed" || type === "model.failed") {
          const callId = nonEmptyString(data.callId) ?? nonEmptyString(payload.id) ?? `model-${stepsMap.size + 1}`;
          const failed = type === "model.failed";
          const model = nonEmptyString(data.requestedModel);
          const durationMs = finiteNumber(data.latencyMs);
          upsertStep(
            {
              id: `model:${callId}`,
              kind: "step",
              name: model ? `Writing response · ${model}` : "Writing response",
              status: type === "model.started" ? "running" : failed ? "error" : "success",
              ...(durationMs !== undefined ? { durationMs } : {}),
              ...(failed && nonEmptyString(data.errorCode) ? { error: nonEmptyString(data.errorCode) } : {}),
            },
            true,
          );
          return "continue";
        }

        if (type === "approval.decided" || type === "approval.expired") {
          const requestId = nonEmptyString(data.requestId ?? payload.requestId);
          const decision: "approved" | "denied" | "expired" =
            type === "approval.expired"
              ? "expired"
              : data.approved === true || data.decision === "approved"
                ? "approved"
                : "denied";
          if (requestId) {
            const existing = approvalsMap.get(requestId);
            if (existing) {
              approvalsMap.set(requestId, { ...existing, status: decision, canDecide: false });
            }
            input.emit({ type: "approval.resolved", turnId: input.turnId, requestId, decision });
          }
          return "continue";
        }

        if (type === "approval.requested") {
          const approvalPayload = Object.keys(asRecord(payload.approval)).length > 0
            ? asRecord(payload.approval)
            : data;
          upsertApproval(approvalPayload, true);
          return "continue";
        }

        if (type === "approval.resolved") {
          const requestId = nonEmptyString(data.requestId ?? payload.requestId ?? data.id);
          const decisionRaw = String(data.decision ?? payload.decision ?? "expired").toLowerCase();
          const decision: "approved" | "denied" | "expired" =
            decisionRaw === "approved" || decisionRaw === "denied" ? decisionRaw : "expired";
          if (requestId) {
            const existing = approvalsMap.get(requestId);
            if (existing) {
              approvalsMap.set(requestId, { ...existing, status: decision, canDecide: false });
            }
            input.emit({ type: "approval.resolved", turnId: input.turnId, requestId, decision });
          }
          return "continue";
        }

        if (type === "run.completed") {
          captureMetrics(data);
          captureMetrics(payload);
          const finalText = extractReplyText(data) ?? extractReplyText(payload);
          if (finalText && !content) appendDelta(finalText);
          return "done";
        }

        if (type === "run.failed") {
          const rawErr = asRecord(data.error);
          errorMessage =
            nonEmptyString(rawErr.message) ??
            nonEmptyString(data.message) ??
            nonEmptyString(data.error) ??
            nonEmptyString(payload.message) ??
            "Nexus run failed";
          return "failed";
        }

        if (type === "run.cancelled" || type === "run.canceled") {
          return "stopped";
        }

        return "continue";
      };

      // Try upstream SSE stream first when we have a runId.
      let settled = false;
      if (upstreamRunId) {
        try {
          const streamResponse = await guardedFetch(
            this.config.deps,
            `${baseUrl}/v1/runs/${encodeURIComponent(upstreamRunId)}/events/stream?view=activity`,
            {
              method: "GET",
              headers: this.authHeaders(token, { accept: "text/event-stream" }),
              signal: AbortSignal.any([
                input.signal,
                AbortSignal.timeout(Math.max(this.config.deps.policy.timeoutMs ?? 60_000, 300_000)),
              ]),
            },
          );
          const contentType = streamResponse.headers.get("content-type") ?? "";
          if (streamResponse.ok && contentType.includes("text/event-stream") && streamResponse.body) {
            const reader = streamResponse.body.getReader();
            const decoder = new TextDecoder();
            let buffer = "";
            try {
              while (true) {
                const chunk = await reader.read();
                if (chunk.done) break;
                buffer += decoder.decode(chunk.value, { stream: true });
                const normalized = buffer.replace(/\r\n/g, "\n");
                const parts = normalized.split("\n\n");
                buffer = parts.pop() ?? "";
                for (const frame of parts) {
                  if (!frame.trim()) continue;
                  let eventName = "";
                  const dataLines: string[] = [];
                  for (const line of frame.split("\n")) {
                    if (line.startsWith(":")) continue;
                    if (line.startsWith("event:")) {
                      eventName = line.slice(6).trim();
                    } else if (line.startsWith("data:")) {
                      dataLines.push(line.slice(5).trimStart());
                    }
                  }
                  if (dataLines.length === 0) continue;
                  const parsed = parseJsonObject(dataLines.join("\n"));
                  const outcome = handleEvent(eventName || String(parsed.type ?? ""), parsed);
                  if (outcome === "done" || outcome === "failed" || outcome === "stopped") {
                    status = outcome;
                    settled = true;
                    break;
                  }
                }
                if (settled) break;
              }
              // Process trailing frame if stream ended without blank line.
              if (!settled && buffer.trim()) {
                let eventName = "";
                const dataLines: string[] = [];
                for (const line of buffer.replace(/\r\n/g, "\n").split("\n")) {
                  if (line.startsWith("event:")) eventName = line.slice(6).trim();
                  else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
                }
                if (dataLines.length > 0) {
                  const parsed = parseJsonObject(dataLines.join("\n"));
                  const outcome = handleEvent(eventName || String(parsed.type ?? ""), parsed);
                  if (outcome === "done" || outcome === "failed" || outcome === "stopped") {
                    status = outcome;
                    settled = true;
                  }
                }
              }
              if (!settled) {
                settled = true;
                status = input.signal.aborted ? "stopped" : "done";
              }
            } finally {
              await reader.cancel().catch(() => undefined);
            }
          } else {
            await streamResponse.body?.cancel().catch(() => undefined);
          }
        } catch (error) {
          if (input.signal.aborted) {
            status = "stopped";
            settled = true;
          } else if (error instanceof SpectraError && error.code === "DESTINATION_BLOCKED") {
            throw error;
          }
          // Fall back to bounded polling when SSE stream is unavailable.
        }
      }

      // Bounded polling fallback.
      if (!settled && (upstreamSessionId || upstreamRunId)) {
        const deadline = Date.now() + Math.max(this.config.deps.policy.timeoutMs ?? 60_000, 300_000);
        let delayMs = 150;
        let pollAttempts = 0;
        const maxAttempts = 200;

        while (!settled && pollAttempts < maxAttempts && Date.now() < deadline) {
          if (input.signal.aborted) {
            status = "stopped";
            settled = true;
            break;
          }
          pollAttempts += 1;
          let runStatusValue = "";
          if (upstreamSessionId) {
            const sessionRes = await guardedFetch(
              this.config.deps,
              `${baseUrl}/v1/sessions/${encodeURIComponent(upstreamSessionId)}`,
              {
                method: "GET",
                headers: this.authHeaders(token),
                signal: this.requestSignal(input.signal),
              },
            ).catch(() => null);
            if (sessionRes?.ok) {
              const payload = await readJsonRecord(sessionRes);
              const sObj = asRecord(payload.session);
              runStatusValue = String(payload.status ?? sObj.status ?? "").toLowerCase();
              captureMetrics(payload);
              captureMetrics(sObj);
              const messages = Array.isArray(payload.messages)
                ? payload.messages
                : Array.isArray(sObj.messages)
                  ? sObj.messages
                  : [];
              const lastAssistant = [...messages]
                .reverse()
                .map((m) => asRecord(m))
                .find((m) => String(m.role ?? "").toLowerCase() === "assistant");
              if (lastAssistant && typeof lastAssistant.content === "string") {
                const nextText = lastAssistant.content;
                if (nextText.startsWith(content) && nextText.length > content.length) {
                  appendDelta(nextText.slice(content.length));
                } else if (!content && nextText) {
                  appendDelta(nextText);
                }
              }
            }

            const activityRes = await guardedFetch(
              this.config.deps,
              `${baseUrl}/v1/sessions/${encodeURIComponent(upstreamSessionId)}/activity`,
              {
                method: "GET",
                headers: this.authHeaders(token),
                signal: this.requestSignal(input.signal),
              },
            ).catch(() => null);
            if (activityRes?.ok) {
              const payload = await readJsonRecord(activityRes);
              const entries = Array.isArray(payload.activity)
                ? payload.activity
                : Array.isArray(payload.steps)
                  ? payload.steps
                  : Array.isArray(payload.items)
                    ? payload.items
                    : [];
              entries.forEach((raw, idx) => {
                const item = asRecord(raw);
                const id = nonEmptyString(item.id) ?? nonEmptyString(item.callId) ?? `activity-${idx + 1}`;
                const nextStatus = mapStepStatus(item.status, "running");
                const prev = stepsMap.get(id);
                const changed = !prev || prev.status !== nextStatus;
                upsertStep(
                  {
                    id,
                    ...(nonEmptyString(item.parentId) ? { parentId: nonEmptyString(item.parentId) } : {}),
                    kind: item.kind === "subagent" || item.kind === "step" ? item.kind : "tool",
                    name: nonEmptyString(item.name) ?? nonEmptyString(item.toolName) ?? "step",
                    ...(nonEmptyString(item.description) ? { description: nonEmptyString(item.description) } : {}),
                    status: nextStatus,
                    ...(finiteNumber(item.durationMs) !== undefined ? { durationMs: finiteNumber(item.durationMs) } : {}),
                    ...(nonEmptyString(item.error) ? { error: nonEmptyString(item.error) } : {}),
                    ...(item.input !== undefined || item.arguments !== undefined
                      ? { input: item.input ?? item.arguments }
                      : {}),
                    ...(item.output !== undefined || item.result !== undefined
                      ? { output: item.output ?? item.result }
                      : {}),
                    ...(nonEmptyString(item.meta) ? { meta: nonEmptyString(item.meta) } : {}),
                  },
                  changed,
                );
              });
            }

            const approvalsRes = await guardedFetch(
              this.config.deps,
              `${baseUrl}/v1/approvals?sessionId=${encodeURIComponent(upstreamSessionId)}&status=pending`,
              {
                method: "GET",
                headers: this.authHeaders(token),
                signal: this.requestSignal(input.signal),
              },
            ).catch(() => null);
            if (approvalsRes?.ok) {
              const payload = await readJsonRecord(approvalsRes);
              const list = Array.isArray(payload.approvals) ? payload.approvals : [];
              for (const raw of list) {
                upsertApproval(asRecord(raw), true);
              }
            }
          }

          if (!runStatusValue && upstreamRunId) {
            const runRes = await guardedFetch(
              this.config.deps,
              `${baseUrl}/v1/runs/${encodeURIComponent(upstreamRunId)}`,
              {
                method: "GET",
                headers: this.authHeaders(token),
                signal: this.requestSignal(input.signal),
              },
            ).catch(() => null);
            if (runRes?.ok) {
              const payload = await readJsonRecord(runRes);
              const rObj = asRecord(payload.run);
              runStatusValue = String(rObj.status ?? payload.status ?? "").toLowerCase();
              captureMetrics(rObj);
              const replyText = extractReplyText(rObj) ?? extractReplyText(payload);
              if (replyText && !content) appendDelta(replyText);
              if (runStatusValue === "failed" || runStatusValue === "error") {
                errorMessage = nonEmptyString(rObj.error) ?? "Nexus run failed";
              }
            }
          }

          if (NEXUS_TERMINAL_STATUSES.has(runStatusValue)) {
            if (runStatusValue === "failed" || runStatusValue === "error") {
              status = "failed";
              errorMessage = errorMessage ?? "Nexus run failed";
            } else if (runStatusValue === "cancelled" || runStatusValue === "canceled" || runStatusValue === "stopped") {
              status = "stopped";
            } else {
              status = "done";
            }
            settled = true;
            break;
          }

          await sleep(delayMs, input.signal);
          delayMs = Math.min(Math.round(delayMs * 1.35), 1000);
        }

        if (!settled) {
          if (input.signal.aborted) {
            status = "stopped";
          } else {
            status = "failed";
            errorMessage = "Timed out waiting for Nexus run to complete";
          }
        }
      }
    } catch (error) {
      if (error instanceof SpectraError && error.code === "DESTINATION_BLOCKED") {
        throw error;
      }
      if (input.signal.aborted) {
        status = "stopped";
      } else {
        status = "failed";
        errorMessage = redactText(error instanceof Error ? error.message : String(error), secrets);
      }
    }

    return buildResult();
  }

  async stopRun(input: {
    upstreamSessionId?: string;
    upstreamRunId?: string;
    reason?: string;
  }): Promise<boolean> {
    const { baseUrl, token } = await this.resolveCredentials();
    const body = JSON.stringify({ reason: input.reason ?? "Stopped by user" });
    const headers = this.authHeaders(token, { "content-type": "application/json" });
    if (input.upstreamSessionId) {
      const encoded = encodeURIComponent(input.upstreamSessionId);
      const cancelRes = await guardedFetch(this.config.deps, `${baseUrl}/v1/sessions/${encoded}/cancel`, {
        method: "POST",
        headers,
        body,
        signal: AbortSignal.timeout(10_000),
      }).catch(() => null);
      if (cancelRes?.ok) return true;
      if (cancelRes && (cancelRes.status === 404 || cancelRes.status === 405)) {
        const stopRes = await guardedFetch(this.config.deps, `${baseUrl}/v1/sessions/${encoded}/stop`, {
          method: "POST",
          headers,
          body,
          signal: AbortSignal.timeout(10_000),
        }).catch(() => null);
        if (stopRes?.ok) return true;
      }
    }
    if (input.upstreamRunId) {
      const runRes = await guardedFetch(
        this.config.deps,
        `${baseUrl}/v1/runs/${encodeURIComponent(input.upstreamRunId)}/cancel`,
        {
          method: "POST",
          headers,
          body,
          signal: AbortSignal.timeout(10_000),
        },
      ).catch(() => null);
      if (runRes?.ok) return true;
    }
    return false;
  }

  async decideApproval(input: {
    requestId: string;
    upstreamSessionId?: string;
    upstreamRunId?: string;
    decision: "approve" | "deny";
    reason?: string;
  }): Promise<{ ok: boolean; decision: "approved" | "denied" }> {
    const { baseUrl, token } = await this.resolveCredentials();
    const decisionWord: "approved" | "denied" = input.decision === "approve" ? "approved" : "denied";
    const headers = this.authHeaders(token, { "content-type": "application/json" });
    const primaryRes = await guardedFetch(
      this.config.deps,
      `${baseUrl}/v1/approvals/${encodeURIComponent(input.requestId)}/decision`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          decision: decisionWord,
          ...(input.reason ? { reason: input.reason } : {}),
        }),
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (primaryRes.ok) return { ok: true, decision: decisionWord };

    if ((primaryRes.status === 404 || primaryRes.status === 405) && input.upstreamRunId) {
      const fallbackRes = await guardedFetch(
        this.config.deps,
        `${baseUrl}/v1/runs/${encodeURIComponent(input.upstreamRunId)}/approve`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            requestId: input.requestId,
            decision: decisionWord,
            ...(input.reason ? { reason: input.reason } : {}),
          }),
          signal: AbortSignal.timeout(10_000),
        },
      );
      if (fallbackRes.ok) return { ok: true, decision: decisionWord };
      throw new SpectraError(502, "APPROVAL_DECISION_FAILED", `Agent server returned HTTP ${fallbackRes.status}`);
    }

    throw new SpectraError(502, "APPROVAL_DECISION_FAILED", `Agent server returned HTTP ${primaryRes.status}`);
  }
}

/* ------------------------------------------------------ Agno chat adapter */

export interface AgnoAdapterConfig {
  deps: WorkflowDeps;
  workspaceId: string;
  baseUrl: string;
  agentId: string;
  secretRef?: string;
  connectionId?: string;
}

export class AgnoChatAdapter implements SpectraChatAdapter {
  readonly runtimeKind: ChatRuntimeKind = "agno";
  readonly capabilities: ChatCapabilities = { ...AGNO_CAPABILITIES };

  constructor(private readonly config: AgnoAdapterConfig) {}

  private async resolveApiKey(): Promise<string | undefined> {
    if (this.config.connectionId) {
      const creds = await resolveAgentConnectionCredentials(
        this.config.deps,
        this.config.workspaceId,
        this.config.connectionId,
      ).catch(() => null);
      if (creds?.token) return creds.token;
    }
    if (this.config.secretRef) {
      return resolveWorkspaceSecret(this.config.deps, this.config.workspaceId, this.config.secretRef);
    }
    return undefined;
  }

  async sendTurn(input: ChatAdapterSendInput): Promise<ChatAdapterSendResult> {
    const started = Date.now();
    await assertOutboundUrl(this.config.deps, this.config.baseUrl);
    const apiKey = await this.resolveApiKey();
    const secrets = collectSecrets([apiKey]);

    const wrappedFetch: typeof fetch = async (reqUrl, init) => {
      const targetUrl = typeof reqUrl === "string" ? reqUrl : reqUrl instanceof URL ? reqUrl.toString() : reqUrl.url;
      await assertOutboundUrl(this.config.deps, targetUrl);
      const fetchImpl = this.config.deps.fetchImpl ?? fetch;
      return fetchImpl(reqUrl, {
        ...init,
        redirect: "error",
      });
    };

    const client = new AgnoAgentOSClient({
      baseUrl: this.config.baseUrl.replace(/\/+$/, ""),
      ...(apiKey ? { apiKey } : {}),
      fetchImpl: wrappedFetch,
      timeoutMs: Math.min(this.config.deps.policy.timeoutMs ?? 60_000, 120_000),
    });

    try {
      const result = await client.runAgent({
        agentId: this.config.agentId,
        message: input.message,
        ...(input.upstreamSessionId ? { sessionId: input.upstreamSessionId } : {}),
        signal: input.signal,
      });

      const upstreamSessionId = result.sessionId ?? input.upstreamSessionId;
      const upstreamRunId = result.runId;
      if (upstreamSessionId || upstreamRunId) {
        input.onUpstreamMeta?.({
          ...(upstreamSessionId ? { upstreamSessionId } : {}),
          ...(upstreamRunId ? { upstreamRunId } : {}),
        });
      }

      const traceSteps = extractAgnoTraceSteps(result.tools, result.messages, secrets);
      for (const step of traceSteps) {
        input.emit({
          type: "activity.step",
          turnId: input.turnId,
          step: toPublicActivityStep(step),
        });
      }

      const safeContent = redactText(result.content, secrets);
      if (safeContent) {
        input.emit({ type: "text.delta", turnId: input.turnId, delta: safeContent });
      }

      const metrics = asRecord(result.metrics);
      const durationSec = finiteNumber(metrics.duration);
      const latencyMs =
        durationSec !== undefined && durationSec >= 0
          ? Math.round(durationSec * 1000)
          : Math.max(0, Date.now() - started);
      const inputTokens = finiteNumber(metrics.input_tokens);
      const outputTokens = finiteNumber(metrics.output_tokens);
      const totalTokens =
        finiteNumber(metrics.total_tokens) ??
        (inputTokens !== undefined || outputTokens !== undefined
          ? (inputTokens ?? 0) + (outputTokens ?? 0)
          : undefined);
      const costUsd = finiteNumber(metrics.cost);
      const statusUpper = result.status.toUpperCase();
      const status: "done" | "stopped" | "failed" =
        statusUpper === "CANCELLED" || statusUpper === "CANCELED"
          ? "stopped"
          : statusUpper === "COMPLETED" || statusUpper === "SUCCESS"
            ? "done"
            : "failed";

      return {
        content: safeContent,
        status,
        ...(status === "failed" ? { error: `Agno run ended with status ${result.status}` } : {}),
        activitySteps: traceSteps.map(toPublicActivityStep),
        approvals: [],
        trace: {
          runtimeKind: "agno",
          latencyMs,
          ...(costUsd !== undefined ? { costUsd } : {}),
          ...(inputTokens !== undefined ? { inputTokens } : {}),
          ...(outputTokens !== undefined ? { outputTokens } : {}),
          ...(totalTokens !== undefined ? { totalTokens } : {}),
          ...(upstreamRunId ? { upstreamRunId } : {}),
          ...(upstreamSessionId ? { upstreamSessionId } : {}),
          steps: traceSteps,
        },
        ...(upstreamSessionId ? { upstreamSessionId } : {}),
        ...(upstreamRunId ? { upstreamRunId } : {}),
      };
    } catch (error) {
      if (error instanceof SpectraError && error.code === "DESTINATION_BLOCKED") {
        throw error;
      }
      if (input.signal.aborted) {
        return {
          content: "",
          status: "stopped",
          activitySteps: [],
          approvals: [],
          trace: {
            runtimeKind: "agno",
            latencyMs: Math.max(0, Date.now() - started),
            ...(input.upstreamSessionId ? { upstreamSessionId: input.upstreamSessionId } : {}),
            steps: [],
          },
          ...(input.upstreamSessionId ? { upstreamSessionId: input.upstreamSessionId } : {}),
        };
      }
      const message =
        error instanceof AgnoAgentOSError
          ? error.message
          : error instanceof Error
            ? error.message
            : String(error);
      return {
        content: "",
        status: "failed",
        error: redactText(message, secrets),
        activitySteps: [],
        approvals: [],
        trace: {
          runtimeKind: "agno",
          latencyMs: Math.max(0, Date.now() - started),
          ...(input.upstreamSessionId ? { upstreamSessionId: input.upstreamSessionId } : {}),
          steps: [],
        },
        ...(input.upstreamSessionId ? { upstreamSessionId: input.upstreamSessionId } : {}),
      };
    }
  }

  async stopRun(): Promise<boolean> {
    return true;
  }
}

function extractAgnoTraceSteps(
  tools: Array<Record<string, unknown>>,
  messages: Array<Record<string, unknown>>,
  secrets: string[],
): ChatTraceStep[] {
  if (tools.length > 0) {
    return tools.map((entry, idx) => {
      const id = nonEmptyString(entry.tool_call_id) ?? nonEmptyString(entry.id) ?? `call-${idx + 1}`;
      const name = nonEmptyString(entry.tool_name) ?? nonEmptyString(entry.name) ?? "tool";
      const parsedInput = parseMaybeJson(entry.tool_args ?? entry.arguments ?? entry.input);
      const parsedOutput = parseMaybeJson(entry.result ?? entry.output);
      const isError = entry.tool_call_error === true || entry.error === true;
      return {
        id,
        kind: "tool" as const,
        name,
        status: isError ? ("error" as const) : ("success" as const),
        ...(parsedInput !== undefined ? { input: redactUnknown(parsedInput, secrets) } : {}),
        ...(parsedOutput !== undefined ? { output: redactUnknown(parsedOutput, secrets) } : {}),
        ...(isError && nonEmptyString(entry.error_message)
          ? { error: redactText(nonEmptyString(entry.error_message)!, secrets) }
          : {}),
      };
    });
  }

  const toolResults = new Map<string, { content: unknown; error: boolean }>();
  for (const message of messages) {
    if (String(message.role ?? "").toLowerCase() === "tool") {
      const id = nonEmptyString(message.tool_call_id);
      if (id) {
        toolResults.set(id, {
          content: parseMaybeJson(message.content),
          error: message.tool_call_error === true,
        });
      }
    }
  }

  const steps: ChatTraceStep[] = [];
  for (const message of messages) {
    if (!Array.isArray(message.tool_calls)) continue;
    for (const raw of message.tool_calls) {
      const item = asRecord(raw);
      const fn = asRecord(item.function);
      const id = nonEmptyString(item.id) ?? `call-${steps.length + 1}`;
      const name = nonEmptyString(fn.name) ?? nonEmptyString(item.name) ?? "tool";
      const resultEntry = toolResults.get(id);
      const parsedInput = parseMaybeJson(fn.arguments ?? item.arguments);
      const isError = resultEntry?.error === true || item.error === true;
      steps.push({
        id,
        kind: "tool",
        name,
        status: isError ? "error" : "success",
        ...(parsedInput !== undefined ? { input: redactUnknown(parsedInput, secrets) } : {}),
        ...(resultEntry?.content !== undefined
          ? { output: redactUnknown(resultEntry.content, secrets) }
          : {}),
      });
    }
  }
  return steps;
}

/* -------------------------------------------------- HTTP JSON chat adapter */

export interface HttpJsonAdapterConfig {
  deps: WorkflowDeps;
  workspaceId: string;
  target: TargetRecord;
}

export class HttpJsonChatAdapter implements SpectraChatAdapter {
  readonly runtimeKind: ChatRuntimeKind = "http-json";
  readonly capabilities: ChatCapabilities = { ...HTTP_JSON_CAPABILITIES };

  constructor(private readonly config: HttpJsonAdapterConfig) {}

  async sendTurn(input: ChatAdapterSendInput): Promise<ChatAdapterSendResult> {
    const started = Date.now();
    const httpConfig = this.config.target.config as HttpTargetConfig;
    const secret = await resolveWorkspaceSecret(
      this.config.deps,
      this.config.workspaceId,
      httpConfig.secretRef,
    );
    const secrets = collectSecrets([secret]);
    const payloadInput = formatHttpFollowupMessage(input.message, input.history);
    const stepId = `http-${randomUUID().slice(0, 8)}`;
    const method = httpConfig.method ?? "POST";
    const safeOrigin = safeUrlLabel(httpConfig.url) ?? "endpoint";
    const description = `${method} ${safeOrigin}`;

    const runningStep: ChatActivityStep = {
      id: stepId,
      kind: "step",
      name: "HTTP request",
      description,
      status: "running",
    };
    input.emit({ type: "activity.step", turnId: input.turnId, step: runningStep });

    if (input.signal.aborted) {
      const cancelledStep: ChatTraceStep = {
        ...runningStep,
        status: "cancelled",
        durationMs: Math.max(0, Date.now() - started),
      };
      input.emit({
        type: "activity.step",
        turnId: input.turnId,
        step: toPublicActivityStep(cancelledStep),
      });
      return {
        content: "",
        status: "stopped",
        activitySteps: [toPublicActivityStep(cancelledStep)],
        approvals: [],
        trace: {
          runtimeKind: "http-json",
          latencyMs: cancelledStep.durationMs,
          steps: [cancelledStep],
        },
      };
    }

    // Fail closed with explicit SSRF/policy validation before calling executeTarget.
    await assertOutboundUrl(this.config.deps, httpConfig.url);

    let abortListener: (() => void) | undefined;
    try {
      const abortPromise = new Promise<never>((_, reject) => {
        abortListener = () => reject(new Error("Request aborted"));
        input.signal.addEventListener("abort", abortListener, { once: true });
      });
      const result = await Promise.race([
        executeTarget(
          {
            id: this.config.target.id,
            name: this.config.target.name,
            kind: this.config.target.kind,
            config: this.config.target.config,
          },
          payloadInput,
          {
            policy: this.config.deps.policy,
            ...(secret ? { secret } : {}),
            ...(this.config.deps.fetchImpl ? { fetchImpl: this.config.deps.fetchImpl } : {}),
            ...(this.config.deps.lookupImpl ? { lookupImpl: this.config.deps.lookupImpl } : {}),
          },
        ),
        abortPromise,
      ]);

      const safeActual = redactText(result.actual, secrets);
      const doneStep: ChatTraceStep = {
        ...runningStep,
        status: "success",
        durationMs: result.latencyMs,
        input: redactUnknown({ method, url: safeOrigin, input: payloadInput }, secrets),
        output: redactUnknown(safeActual, secrets),
      };
      input.emit({
        type: "activity.step",
        turnId: input.turnId,
        step: toPublicActivityStep(doneStep),
      });
      if (safeActual) {
        input.emit({ type: "text.delta", turnId: input.turnId, delta: safeActual });
      }
      return {
        content: safeActual,
        status: "done",
        activitySteps: [toPublicActivityStep(doneStep)],
        approvals: [],
        trace: {
          runtimeKind: "http-json",
          latencyMs: result.latencyMs,
          costUsd: result.costUsd,
          steps: [doneStep],
        },
      };
    } catch (error) {
      const elapsed = Math.max(0, Date.now() - started);
      if (input.signal.aborted) {
        const cancelledStep: ChatTraceStep = {
          ...runningStep,
          status: "cancelled",
          durationMs: elapsed,
        };
        input.emit({
          type: "activity.step",
          turnId: input.turnId,
          step: toPublicActivityStep(cancelledStep),
        });
        return {
          content: "",
          status: "stopped",
          activitySteps: [toPublicActivityStep(cancelledStep)],
          approvals: [],
          trace: { runtimeKind: "http-json", latencyMs: elapsed, steps: [cancelledStep] },
        };
      }
      if (error instanceof TargetExecutionError) {
        const errorStep: ChatTraceStep = {
          ...runningStep,
          status: "error",
          durationMs: elapsed,
          error: redactText(error.message, secrets),
        };
        input.emit({
          type: "activity.step",
          turnId: input.turnId,
          step: toPublicActivityStep(errorStep),
        });
        if (
          error.code === "private_target_blocked" ||
          error.code === "invalid_url" ||
          error.code === "http_disabled" ||
          error.code === "DESTINATION_BLOCKED"
        ) {
          throw new SpectraError(400, "DESTINATION_BLOCKED", redactText(error.message, secrets));
        }
        return {
          content: "",
          status: "failed",
          error: redactText(error.message, secrets),
          activitySteps: [toPublicActivityStep(errorStep)],
          approvals: [],
          trace: { runtimeKind: "http-json", latencyMs: elapsed, steps: [errorStep] },
        };
      }
      const message = redactText(error instanceof Error ? error.message : String(error), secrets);
      const errorStep: ChatTraceStep = {
        ...runningStep,
        status: "error",
        durationMs: elapsed,
        error: message,
      };
      input.emit({
        type: "activity.step",
        turnId: input.turnId,
        step: toPublicActivityStep(errorStep),
      });
      return {
        content: "",
        status: "failed",
        error: message,
        activitySteps: [toPublicActivityStep(errorStep)],
        approvals: [],
        trace: { runtimeKind: "http-json", latencyMs: elapsed, steps: [errorStep] },
      };
    } finally {
      if (abortListener) {
        input.signal.removeEventListener("abort", abortListener);
      }
    }
  }

  async stopRun(): Promise<boolean> {
    return true;
  }
}

/* ------------------------------------------- subject discovery & resolution */

interface AgnoEnvironmentBinding {
  environmentId: string;
  baseUrl: string;
  secretRef?: string;
  connectionId?: string;
  label?: string;
  agentId?: string;
}

function isAgnoEnvironment(env: Record<string, unknown>): boolean {
  const def = asRecord(env.definition);
  const adapter = asRecord(def.adapter);
  return (
    String(adapter.id ?? "").toLowerCase() === "agno" ||
    String(env.runtimeKind ?? "").toLowerCase() === "agno" ||
    String(def.runtimeKind ?? "").toLowerCase() === "agno"
  );
}

function extractEnvBaseUrl(
  env: Record<string, unknown>,
  agentConnections: Map<string, Record<string, unknown>>,
  providerConnections: Map<string, Record<string, unknown>>,
): { baseUrl?: string; secretRef?: string; connectionId?: string } {
  const def = asRecord(env.definition);
  const endpoint = asRecord(def.endpoint ?? env.endpoint);
  const options = asRecord(def.options ?? env.options);
  const config = asRecord(def.config ?? env.config);
  const adapter = asRecord(def.adapter);
  const metadata = asRecord(def.metadata ?? env.metadata);
  const directBaseUrl =
    nonEmptyString(env.baseUrl) ??
    nonEmptyString(def.baseUrl) ??
    nonEmptyString(endpoint.baseUrl) ??
    nonEmptyString(options.baseUrl) ??
    nonEmptyString(config.baseUrl) ??
    nonEmptyString(adapter.baseUrl) ??
    nonEmptyString(metadata.baseUrl);
  const directSecretRef =
    nonEmptyString(env.secretRef) ??
    nonEmptyString(def.secretRef) ??
    nonEmptyString(adapter.secretRef) ??
    nonEmptyString(options.secretRef);

  const connectionRef = nonEmptyString(def.connectionRef ?? env.connectionRef);
  if (connectionRef) {
    const agentConn = agentConnections.get(connectionRef);
    if (agentConn) {
      return {
        ...(nonEmptyString(agentConn.baseUrl) ? { baseUrl: nonEmptyString(agentConn.baseUrl) } : directBaseUrl ? { baseUrl: directBaseUrl } : {}),
        connectionId: connectionRef,
        ...(directSecretRef ? { secretRef: directSecretRef } : {}),
      };
    }
    const providerConn = providerConnections.get(connectionRef);
    if (providerConn) {
      return {
        ...(directBaseUrl ? { baseUrl: directBaseUrl } : nonEmptyString(providerConn.baseUrl) ? { baseUrl: nonEmptyString(providerConn.baseUrl) } : {}),
        ...(nonEmptyString(providerConn.secretRef) ? { secretRef: nonEmptyString(providerConn.secretRef) } : directSecretRef ? { secretRef: directSecretRef } : {}),
      };
    }
  }

  return {
    ...(directBaseUrl ? { baseUrl: directBaseUrl } : {}),
    ...(directSecretRef ? { secretRef: directSecretRef } : {}),
  };
}

function findAgnoEnvironmentForProfile(
  profile: Record<string, unknown>,
  environments: Array<Record<string, unknown>>,
  agentConnections: Map<string, Record<string, unknown>>,
  providerConnections: Map<string, Record<string, unknown>>,
  explicitEnvironmentId?: string,
): AgnoEnvironmentBinding | null {
  const activeEnvs = environments.filter((env) => env.status !== "archived" && isAgnoEnvironment(env));
  const draft = asRecord(profile.draft);
  const profileMeta = asRecord(profile.metadata);
  const draftMeta = asRecord(draft.metadata);
  const profileId = String(profile.id ?? "");

  const preferredEnvId =
    explicitEnvironmentId ??
    nonEmptyString(profile.environmentId) ??
    nonEmptyString(draft.environmentId) ??
    nonEmptyString(profileMeta.environmentId) ??
    nonEmptyString(draftMeta.environmentId);

  let matched: Record<string, unknown> | undefined;
  if (preferredEnvId) {
    matched = activeEnvs.find((env) => String(env.id ?? "") === preferredEnvId);
  } else {
    matched = activeEnvs.find((env) => {
      const def = asRecord(env.definition);
      const defMeta = asRecord(def.metadata);
      return (
        String(env.profileId ?? "") === profileId ||
        String(def.profileId ?? "") === profileId ||
        String(defMeta.profileId ?? "") === profileId
      );
    });
  }
  if (!matched) return null;

  const resolved = extractEnvBaseUrl(matched, agentConnections, providerConnections);
  if (!resolved.baseUrl) return null;

  let agentId =
    nonEmptyString(matched.agentId) ??
    nonEmptyString(asRecord(matched.definition).agentId) ??
    nonEmptyString(draftMeta.agentId) ??
    nonEmptyString(profileMeta.agentId);
  if (!agentId) {
    try {
      const agnoCfg = requireAgnoProfileConfig({ ...draft, runtimeKind: "agno" });
      agentId = agnoAgentIdForProfile(agnoCfg);
    } catch {
      const name = nonEmptyString(profile.name) ?? nonEmptyString(draft.name) ?? profileId;
      agentId = name.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || profileId;
    }
  }

  return {
    environmentId: String(matched.id ?? ""),
    baseUrl: resolved.baseUrl.replace(/\/+$/, ""),
    ...(resolved.secretRef ? { secretRef: resolved.secretRef } : {}),
    ...(resolved.connectionId ? { connectionId: resolved.connectionId } : {}),
    ...(nonEmptyString(matched.name) ? { label: nonEmptyString(matched.name) } : {}),
    agentId,
  };
}

function buildInstallationSubject(
  deps: WorkflowDeps,
  workspaceId: string,
  installation: ProfileInstallationRecord,
  profileMap: Map<string, Record<string, unknown>>,
  agentConnections: Map<string, Record<string, unknown>>,
): ResolvedChatSubject {
  const profile = profileMap.get(installation.profileId);
  const label =
    nonEmptyString(profile?.name) ??
    nonEmptyString(installation.deployedAgentName) ??
    installation.agentId;
  const subtitle = `${installation.destinationLabel} · r${installation.profileRevision}`;
  const connection = agentConnections.get(installation.connectionId);
  const connectionBaseUrl = nonEmptyString(connection?.baseUrl);

  if (!connection || !connectionBaseUrl) {
    const subject: ChatSubject = {
      key: `installation:${installation.id}`,
      kind: "profile_installation",
      label,
      subtitle,
      runtimeKind: "nexus",
      supported: false,
      unavailableCode: "CONNECTION_UNAVAILABLE",
      unavailableReason: "The agent-server connection for this installation is missing or invalid.",
      capabilities: { ...NO_CAPABILITIES },
      ref: { kind: "profile_installation", installationId: installation.id },
      profileId: installation.profileId,
      profileRevision: installation.profileRevision,
      installationId: installation.id,
      connectionId: installation.connectionId,
      agentId: installation.agentId,
    };
    return {
      subject,
      createAdapter: async () => {
        throw new SpectraError(422, subject.unavailableCode!, subject.unavailableReason!);
      },
    };
  }

  const subject: ChatSubject = {
    key: `installation:${installation.id}`,
    kind: "profile_installation",
    label,
    subtitle,
    runtimeKind: "nexus",
    supported: true,
    capabilities: { ...NEXUS_CAPABILITIES },
    ref: { kind: "profile_installation", installationId: installation.id },
    profileId: installation.profileId,
    profileRevision: installation.profileRevision,
    installationId: installation.id,
    connectionId: installation.connectionId,
    agentId: installation.agentId,
  };
  return {
    subject,
    createAdapter: async () =>
      new NexusAgentServerChatAdapter({
        deps,
        workspaceId,
        connectionId: installation.connectionId,
        agentId: installation.agentId,
        ...(installation.versionId ? { versionId: installation.versionId } : {}),
        ...(installation.deploymentId ? { deploymentId: installation.deploymentId } : {}),
      }),
  };
}

function buildAgentServerAgentSubject(
  deps: WorkflowDeps,
  workspaceId: string,
  connection: Record<string, unknown>,
  agent: Record<string, unknown>,
): ResolvedChatSubject {
  const connectionId = String(connection.id ?? "");
  const agentId = String(agent.id ?? "");
  const connectionName = nonEmptyString(connection.label) ?? nonEmptyString(connection.name) ?? nonEmptyString(connection.baseUrl) ?? connectionId;
  const label = nonEmptyString(agent.name) ?? agentId;
  const versionId = nonEmptyString(agent.latestVersionId) ?? nonEmptyString(agent.latest_version_id);
  const deploymentId = nonEmptyString(agent.deploymentId) ?? nonEmptyString(agent.deployment_id);
  const latestVersion = typeof agent.latestVersion === "number"
    ? agent.latestVersion
    : typeof agent.latest_version === "number"
      ? agent.latest_version
      : undefined;
  const model = nonEmptyString(agent.model);
  const ref: ChatSubjectRef = {
    kind: "agent_server_agent",
    connectionId,
    agentId,
    ...(versionId ? { versionId } : {}),
    ...(deploymentId ? { deploymentId } : {}),
  };
  const subject: ChatSubject = {
    key: `agent_server:${connectionId}:${agentId}`,
    kind: "agent_server_agent",
    label,
    subtitle: [connectionName, latestVersion !== undefined ? `v${latestVersion}` : "connected agent"].join(" · "),
    runtimeKind: "nexus",
    supported: true,
    capabilities: { ...NEXUS_CAPABILITIES },
    ref,
    connectionId,
    agentId,
    ...(model ? { model } : {}),
  };
  return {
    subject,
    createAdapter: async () =>
      new NexusAgentServerChatAdapter({
        deps,
        workspaceId,
        connectionId,
        agentId,
        ...(versionId ? { versionId } : {}),
        ...(deploymentId ? { deploymentId } : {}),
        ...(model ? { model } : {}),
      }),
  };
}

async function chatAgentsForConnection(
  deps: WorkflowDeps,
  workspaceId: string,
  connection: Record<string, unknown>,
): Promise<Array<Record<string, unknown>>> {
  const connectionId = String(connection.id ?? "");
  if (!connectionId) return [];
  if (Array.isArray(connection.agents)) {
    return connection.agents
      .map((agent) => asRecord(agent))
      .filter((agent) => typeof agent.id === "string" && agent.id.length > 0);
  }
  try {
    const credentials = await resolveAgentConnectionCredentials(deps, workspaceId, connectionId);
    const probe = await probeAgentServer(deps, credentials.baseUrl, credentials.token);
    const agents = probe.agents.slice(0, 50).map(publicAgentRow).filter((agent) => typeof agent.id === "string" && agent.id.length > 0);
    await putData(deps, workspaceId, "agent_connections", connectionId, {
      ...connection,
      agents,
      updatedAt: new Date().toISOString(),
    });
    return agents;
  } catch {
    return [];
  }
}

function buildTargetSubject(
  deps: WorkflowDeps,
  workspaceId: string,
  target: TargetRecord,
  agentConnections: Map<string, Record<string, unknown>>,
): ResolvedChatSubject {
  const ref: ChatSubjectRef = { kind: "target", targetId: target.id };

  if (target.kind === "nexus") {
    const config = target.config as NexusTargetConfig;
    const connection = agentConnections.get(config.connectionId);
    const connectionBaseUrl = nonEmptyString(connection?.baseUrl);
    const label = target.name || config.agentName || config.agentId;
    const subtitle = config.agentVersion !== undefined
      ? `Nexus · v${config.agentVersion}`
      : "Nexus agent";
    if (!connection || !connectionBaseUrl) {
      const subject: ChatSubject = {
        key: `target:${target.id}`,
        kind: "target",
        label,
        subtitle,
        runtimeKind: "nexus",
        supported: false,
        unavailableCode: "CONNECTION_UNAVAILABLE",
        unavailableReason: "The agent-server connection referenced by this target is missing or invalid.",
        capabilities: { ...NO_CAPABILITIES },
        ref,
        targetId: target.id,
        connectionId: config.connectionId,
        agentId: config.agentId,
        ...(config.model ? { model: config.model } : {}),
      };
      return {
        subject,
        createAdapter: async () => {
          throw new SpectraError(422, subject.unavailableCode!, subject.unavailableReason!);
        },
      };
    }

    const subject: ChatSubject = {
      key: `target:${target.id}`,
      kind: "target",
      label,
      subtitle,
      runtimeKind: "nexus",
      supported: true,
      capabilities: { ...NEXUS_CAPABILITIES },
      ref,
      targetId: target.id,
      connectionId: config.connectionId,
      agentId: config.agentId,
      ...(config.model ? { model: config.model } : {}),
    };
    return {
      subject,
      createAdapter: async () =>
        new NexusAgentServerChatAdapter({
          deps,
          workspaceId,
          connectionId: config.connectionId,
          agentId: config.agentId,
          ...(config.versionId ? { versionId: config.versionId } : {}),
          ...(config.deploymentId ? { deploymentId: config.deploymentId } : {}),
          ...(config.model ? { model: config.model } : {}),
        }),
    };
  }

  if (target.kind === "http-json") {
    const config = target.config as HttpTargetConfig;
    const subject: ChatSubject = {
      key: `target:${target.id}`,
      kind: "target",
      label: target.name,
      subtitle: safeUrlLabel(config.url) ?? "HTTP JSON target",
      runtimeKind: "http-json",
      supported: true,
      capabilities: { ...HTTP_JSON_CAPABILITIES },
      ref,
      targetId: target.id,
    };
    return {
      subject,
      createAdapter: async () => new HttpJsonChatAdapter({ deps, workspaceId, target }),
    };
  }

  if (target.kind === "fixture") {
    const subject: ChatSubject = {
      key: `target:${target.id}`,
      kind: "target",
      label: target.name,
      subtitle: "Fixture target",
      runtimeKind: "fixture",
      supported: false,
      unavailableCode: "FIXTURE_TARGET_NON_INTERACTIVE",
      unavailableReason: "Fixture targets are deterministic evaluation doubles and do not support live chat.",
      capabilities: { ...NO_CAPABILITIES },
      ref,
      targetId: target.id,
    };
    return {
      subject,
      createAdapter: async () => {
        throw new SpectraError(422, subject.unavailableCode!, subject.unavailableReason!);
      },
    };
  }

  const subject: ChatSubject = {
    key: `target:${target.id}`,
    kind: "target",
    label: target.name,
    subtitle: `${target.kind} CLI target`,
    runtimeKind: target.kind,
    supported: false,
    unavailableCode: "CLI_TARGET_NON_INTERACTIVE",
    unavailableReason: "Local CLI targets run inside isolated evaluation sandboxes and do not support hosted interactive chat.",
    capabilities: { ...NO_CAPABILITIES },
    ref,
    targetId: target.id,
  };
  return {
    subject,
    createAdapter: async () => {
      throw new SpectraError(422, subject.unavailableCode!, subject.unavailableReason!);
    },
  };
}

function buildProfileSubject(
  deps: WorkflowDeps,
  workspaceId: string,
  profile: Record<string, unknown>,
  environments: Array<Record<string, unknown>>,
  agentConnections: Map<string, Record<string, unknown>>,
  providerConnections: Map<string, Record<string, unknown>>,
  options: { revision?: number; environmentId?: string } = {},
): ResolvedChatSubject {
  const profileId = String(profile.id ?? "");
  const draft = asRecord(profile.draft);
  const runtimeKind =
    profile.runtimeKind === "agno" || draft.runtimeKind === "agno" ? "agno" : "nexus";
  const label = nonEmptyString(profile.name) ?? nonEmptyString(draft.name) ?? profileId;
  const modelObj = asRecord(draft.model);
  const model = nonEmptyString(modelObj.model) ?? (typeof draft.model === "string" ? nonEmptyString(draft.model) : undefined);
  const ref: ChatSubjectRef = {
    kind: "profile",
    profileId,
    ...(options.revision !== undefined ? { revision: options.revision } : {}),
    ...(options.environmentId ? { environmentId: options.environmentId } : {}),
  };

  if (runtimeKind === "agno") {
    const binding = findAgnoEnvironmentForProfile(
      profile,
      environments,
      agentConnections,
      providerConnections,
      options.environmentId,
    );
    if (binding) {
      const subject: ChatSubject = {
        key: `profile:${profileId}`,
        kind: "profile",
        label,
        subtitle: binding.label ? `Agno · ${binding.label}` : "Agno AgentOS",
        runtimeKind: "agno",
        supported: true,
        capabilities: { ...AGNO_CAPABILITIES },
        ref,
        profileId,
        ...(typeof profile.currentRevision === "number" && profile.currentRevision > 0
          ? { profileRevision: profile.currentRevision }
          : {}),
        ...(binding.connectionId ? { connectionId: binding.connectionId } : {}),
        agentId: binding.agentId,
        ...(model ? { model } : {}),
      };
      return {
        subject,
        createAdapter: async () =>
          new AgnoChatAdapter({
            deps,
            workspaceId,
            baseUrl: binding.baseUrl,
            agentId: binding.agentId!,
            ...(binding.secretRef ? { secretRef: binding.secretRef } : {}),
            ...(binding.connectionId ? { connectionId: binding.connectionId } : {}),
          }),
      };
    }
  }

  const subject: ChatSubject = {
    key: `profile:${profileId}`,
    kind: "profile",
    label,
    subtitle: runtimeKind === "agno" ? "Agno profile · not installed" : "Nexus profile · not installed",
    runtimeKind,
    supported: false,
    unavailableCode: "PROFILE_NOT_INSTALLED",
    unavailableReason: "Install a published revision of this profile on a Nexus or Agno server before chatting with it.",
    capabilities: { ...NO_CAPABILITIES },
    ref,
    profileId,
    ...(typeof profile.currentRevision === "number" && profile.currentRevision > 0
      ? { profileRevision: profile.currentRevision }
      : {}),
    ...(model ? { model } : {}),
  };
  return {
    subject,
    createAdapter: async () => {
      throw new SpectraError(422, subject.unavailableCode!, subject.unavailableReason!);
    },
  };
}

async function loadWorkspaceContext(deps: WorkflowDeps, workspaceId: string) {
  const view = new SpectraEvalStoreView(deps.store, workspaceId);
  const [targets, profiles, installations, environments, agentConnList, providerConnList] =
    await Promise.all([
      deps.store.listTargets(workspaceId),
      listData(deps, workspaceId, "profiles"),
      listProfileInstallations(view),
      listData(deps, workspaceId, "environments"),
      listData(deps, workspaceId, "agent_connections"),
      listData(deps, workspaceId, "connections"),
    ]);

  const profileMap = new Map(profiles.map((p) => [String(p.id ?? ""), p]));
  const agentConnections = new Map(agentConnList.map((c) => [String(c.id ?? ""), c]));
  const providerConnections = new Map(providerConnList.map((c) => [String(c.id ?? ""), c]));

  return { targets, profiles, installations, environments, profileMap, agentConnections, providerConnections };
}

export async function listWorkspaceChatSubjects(
  deps: WorkflowDeps,
  workspaceId: string,
): Promise<ChatSubject[]> {
  const { targets, profiles, installations, environments, profileMap, agentConnections, providerConnections } =
    await loadWorkspaceContext(deps, workspaceId);

  const subjects: ChatSubject[] = [];
  const installedProfileIds = new Set<string>();

  for (const installation of installations) {
    installedProfileIds.add(installation.profileId);
    subjects.push(
      buildInstallationSubject(deps, workspaceId, installation, profileMap, agentConnections).subject,
    );
  }

  for (const profile of profiles) {
    if (profile.lifecycle === "archived") continue;
    const profileId = String(profile.id ?? "");
    if (!profileId || installedProfileIds.has(profileId)) continue;
    subjects.push(
      buildProfileSubject(
        deps,
        workspaceId,
        profile,
        environments,
        agentConnections,
        providerConnections,
      ).subject,
    );
  }

  const coveredAgents = new Set<string>();
  for (const target of targets) {
    if (target.kind !== "nexus") continue;
    const config = target.config as NexusTargetConfig;
    coveredAgents.add(`${config.connectionId}:${config.agentId}`);
  }
  const connectedAgentGroups = await Promise.all(
    [...agentConnections.values()].map(async (connection) => {
      const agents = await chatAgentsForConnection(deps, workspaceId, connection);
      const connectionId = String(connection.id ?? "");
      return agents
        .filter((agent) => !coveredAgents.has(`${connectionId}:${String(agent.id ?? "")}`))
        .map((agent) => buildAgentServerAgentSubject(deps, workspaceId, connection, agent).subject);
    }),
  );
  for (const group of connectedAgentGroups) {
    for (const subject of group) subjects.push(subject);
  }

  for (const target of targets) {
    subjects.push(buildTargetSubject(deps, workspaceId, target, agentConnections).subject);
  }

  return subjects;
}

export async function resolveChatSubject(
  deps: WorkflowDeps,
  workspaceId: string,
  ref: ChatSubjectRef,
): Promise<ResolvedChatSubject> {
  if (ref.kind === "target") {
    const target = await deps.store.getTarget(workspaceId, ref.targetId);
    if (!target) throw notFound("Target");
    const agentConnList = await listData(deps, workspaceId, "agent_connections");
    const agentConnections = new Map(agentConnList.map((c) => [String(c.id ?? ""), c]));
    return buildTargetSubject(deps, workspaceId, target, agentConnections);
  }

  if (ref.kind === "agent_server_agent") {
    const connection = await getData(deps, workspaceId, "agent_connections", ref.connectionId);
    if (!connection) throw notFound("Connection");
    const storedAgents = Array.isArray(connection.agents)
      ? connection.agents.map((agent) => asRecord(agent))
      : [];
    const stored = storedAgents.find((agent) => String(agent.id ?? "") === ref.agentId) ?? {};
    return buildAgentServerAgentSubject(deps, workspaceId, connection, {
      ...stored,
      id: ref.agentId,
      ...(ref.versionId ? { latestVersionId: ref.versionId } : {}),
      ...(ref.deploymentId ? { deploymentId: ref.deploymentId } : {}),
    });
  }

  const { installations, environments, profileMap, agentConnections, providerConnections } =
    await loadWorkspaceContext(deps, workspaceId);

  if (ref.kind === "profile_installation") {
    const installation = installations.find((item) => item.id === ref.installationId);
    if (!installation) throw notFound("Profile installation");
    return buildInstallationSubject(deps, workspaceId, installation, profileMap, agentConnections);
  }

  if (ref.kind === "profile") {
    const profile = await getData(deps, workspaceId, "profiles", ref.profileId);
    if (!profile) throw notFound("Profile");
    if (ref.installationId) {
      const installation = installations.find(
        (item) => item.id === ref.installationId && item.profileId === ref.profileId,
      );
      if (!installation) throw notFound("Profile installation");
      return buildInstallationSubject(deps, workspaceId, installation, profileMap, agentConnections);
    }
    const runtimeKind =
      profile.runtimeKind === "agno" || asRecord(profile.draft).runtimeKind === "agno"
        ? "agno"
        : "nexus";
    if (runtimeKind === "nexus") {
      const matching = installations
        .filter(
          (item) =>
            item.profileId === ref.profileId &&
            (ref.revision === undefined || item.profileRevision === ref.revision),
        )
        .sort((a, b) => String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")));
      if (matching[0]) {
        return buildInstallationSubject(deps, workspaceId, matching[0], profileMap, agentConnections);
      }
    }
    return buildProfileSubject(
      deps,
      workspaceId,
      profile,
      environments,
      agentConnections,
      providerConnections,
      {
        ...(ref.revision !== undefined ? { revision: ref.revision } : {}),
        ...(ref.environmentId ? { environmentId: ref.environmentId } : {}),
      },
    );
  }

  throw badRequest("Unsupported chat subject reference");
}
