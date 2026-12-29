import type { ExecutionStep } from "@kasitek-labs/ui/chat";
import type { TrialTrajectoryResponse, VerifierAssertionResult } from "./types";
import { normalizeVerifications } from "./verification";

export interface InspectionTrajectoryAction {
  actionId: string;
  name: string;
  type?: string;
  arguments: Record<string, unknown>;
  output?: unknown;
  status: "ok" | "error" | "pending";
  denied?: boolean;
  errorMessage?: string;
  eventIds: string[];
  startTime?: string;
  endTime?: string;
  extensions?: Record<string, unknown>;
}

export interface InspectionTrajectoryStep {
  stepId: number;
  source: "system" | "user" | "agent";
  timestamp?: string;
  text?: string;
  reasoning?: string;
  modelName?: string;
  modelProvider?: string;
  stopReason?: string;
  errorMessage?: string;
  metrics?: Record<string, unknown>;
  eventIds: string[];
  actions: InspectionTrajectoryAction[];
  extensions?: Record<string, unknown>;
  incomplete?: boolean;
}

export interface InspectionTrajectoryDocument {
  format?: string;
  schemaVersion?: string;
  recordCount?: number;
}

export interface InspectionTrajectory {
  available: boolean;
  reason?: string;
  sourceFormat: string;
  sourceKind: string;
  producer?: string;
  captureMode?: string | null;
  capturedAt?: string | null;
  coverage: Record<string, string>;
  warnings: string[];
  losses: string[];
  documents: InspectionTrajectoryDocument[];
  steps: InspectionTrajectoryStep[];
  childTrajectoryIds: string[];
  verifications: VerifierAssertionResult[];
  externalExecution?: Record<string, unknown> | null;
  metrics?: Record<string, unknown> | null;
  totalWork?: Record<string, unknown> | null;
  toolCallsAvailable?: boolean;
  toolCallsCount?: number | null;
  finalOutput?: string | null;
  emptyIsMeaningful: boolean;
}

function rec(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function parseLines(ndjson: string): Array<Record<string, unknown>> {
  const records: Array<Record<string, unknown>> = [];
  for (const line of ndjson.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) records.push(parsed as Record<string, unknown>);
    } catch {
      // Malformed lines are surfaced by capture warnings in production; skip here.
    }
  }
  return records;
}

function outputParts(value: unknown): unknown {
  const parts = arr(value);
  if (parts.length === 0) return value;
  const data = parts.map((part) => rec(part)).find((part) => part.data && typeof part.data === "object");
  if (data) return data.data;
  const texts = parts
    .map((part) => (typeof part === "string" ? part : str(rec(part).text)))
    .filter(Boolean);
  return texts.length > 0 ? texts.join("\n") : value;
}

function actionFromV2(raw: Record<string, unknown>, fallbackId: string): InspectionTrajectoryAction {
  const extensions = raw.extensions && typeof raw.extensions === "object" && !Array.isArray(raw.extensions)
    ? (raw.extensions as Record<string, unknown>)
    : undefined;
  const error = rec(raw.error);
  const denied =
    raw.denied === true ||
    rec(extensions?.["com.kasitek.nexus.run-event"]).denied === true ||
    str(error.code) === "TOOL_DENIED";
  const errored = raw.errored === true || error.code !== undefined || error.message !== undefined;
  return {
    actionId: str(raw.action_id, fallbackId),
    name: str(raw.name, "tool"),
    ...(typeof raw.type === "string" ? { type: raw.type } : {}),
    arguments: rec(raw.arguments),
    ...(raw.output !== undefined ? { output: outputParts(raw.output) } : {}),
    status: errored ? "error" : "ok",
    ...(denied ? { denied: true } : {}),
    ...(errored && typeof error.message === "string" ? { errorMessage: error.message } : {}),
    eventIds: arr(raw.event_ids).map(String),
    ...(typeof raw.start_time === "string" ? { startTime: raw.start_time } : {}),
    ...(typeof raw.end_time === "string" ? { endTime: raw.end_time } : {}),
    ...(extensions ? { extensions } : {}),
  };
}

export function toolCallAvailability(
  executionRaw: unknown,
  explicit?: { available?: boolean; count?: number | null },
): { available: boolean; count: number | null } {
  if (typeof explicit?.available === "boolean") {
    return {
      available: explicit.available,
      count: typeof explicit.count === "number" && Number.isFinite(explicit.count) ? explicit.count : null,
    };
  }
  const execution = rec(executionRaw);
  if (Object.keys(execution).length === 0) return { available: false, count: null };
  const coverage = rec(rec(execution.atifV2).coverage);
  const coverageTools = str(coverage.tools);
  const calls = Array.isArray(execution.toolCalls) ? execution.toolCalls.map(rec) : null;
  const metricCount = typeof rec(execution.metrics).toolCalls === "number" && Number.isFinite(Number(rec(execution.metrics).toolCalls))
    ? Number(rec(execution.metrics).toolCalls)
    : null;
  if (calls && calls.length > 0) return { available: true, count: calls.length };
  if (coverageTools === "unavailable") return { available: false, count: null };
  if (calls) return { available: true, count: metricCount ?? 0 };
  if (metricCount !== null) return { available: true, count: metricCount };
  if (coverageTools === "reported" || coverageTools === "measured") return { available: true, count: 0 };
  return { available: false, count: null };
}

export function trajectoryFromExecution(executionRaw: unknown, finalOutput?: string | null): InspectionTrajectory {
  const execution = rec(executionRaw);
  const availability = toolCallAvailability(execution);
  const atif = rec(execution.atifV2);
  const resolvedFinalOutput =
    finalOutput ?? (typeof execution.finalOutput === "string" && execution.finalOutput.length > 0 ? execution.finalOutput : null);
  const coverage = Object.fromEntries(
    Object.entries(rec(atif.coverage)).map(([key, value]) => [key, String(value)]),
  );
  const warnings = [
    ...arr(atif.warnings).map(String),
    ...arr(execution.trajectory && rec(execution.trajectory).extra
      ? rec(rec(execution.trajectory).extra).warnings
      : []).map(String),
  ];
  const losses = arr(atif.losses).map(String);
  const runs = arr(atif.runs).map(rec);
  const documents = runs.flatMap((run) =>
    arr(run.documents)
      .map(rec)
      .map((document) => ({
        format: str(document.format),
        schemaVersion: str(document.schemaVersion),
        recordCount: typeof document.recordCount === "number" ? document.recordCount : undefined,
      })),
  );
  const trajectoryDocument = runs
    .flatMap((run) => arr(run.documents).map(rec))
    .find((document) => document.format === "trajectories" && typeof document.ndjson === "string");
  const metrics = execution.metrics && typeof execution.metrics === "object" ? (execution.metrics as Record<string, unknown>) : null;
  const externalExecution = execution.externalExecution && typeof execution.externalExecution === "object"
    ? (execution.externalExecution as Record<string, unknown>)
    : null;
  const totalWork = runs.reduce<Record<string, unknown>>((totals, run) => {
    const runMetrics = rec(run.metrics);
    for (const [key, value] of Object.entries(runMetrics)) {
      if (typeof value === "number") totals[key] = (typeof totals[key] === "number" ? (totals[key] as number) : 0) + value;
      else if (totals[key] === undefined) totals[key] = value;
    }
    return totals;
  }, {});

  if (typeof trajectoryDocument?.ndjson === "string") {
    const records = parseLines(trajectoryDocument.ndjson);
    const trajectoryRecords = records.filter((record) => record.type === "trajectory" && record.trajectory);
    const rootRecord =
      trajectoryRecords.find((record) => !str(rec(record.trajectory).parent_trajectory_id)) ?? trajectoryRecords[0];
    const trajectoryId = rootRecord ? str(rootRecord.trajectory_id) : "";
    const steps: InspectionTrajectoryStep[] = records
      .filter((record) => record.type === "step" && (!trajectoryId || str(record.trajectory_id) === trajectoryId))
      .map((record) => rec(record.step))
      .map((step, index) => {
        const content = arr(step.content).map(rec);
        const text = content.map((part) => (typeof part.text === "string" ? part.text : "")).filter(Boolean).join("");
        const reasoning = content
          .map((part) => (part.type === "reasoning" ? str(rec(part.reasoning).text) : ""))
          .filter(Boolean)
          .join("\n\n");
        const actions = arr(step.actions).map((rawAction, actionIndex) =>
          actionFromV2(rec(rawAction), `action-${index + 1}-${actionIndex + 1}`),
        );
        const model = rec(step.model);
        const extensions = step.extensions && typeof step.extensions === "object" && !Array.isArray(step.extensions)
          ? (step.extensions as Record<string, unknown>)
          : undefined;
        const error = rec(step.error);
        return {
          stepId: typeof step.step_id === "number" ? step.step_id : index + 1,
          source: step.source === "system" || step.source === "user" ? step.source : "agent" as const,
          ...(typeof step.start_time === "string" ? { timestamp: step.start_time } : {}),
          ...(text ? { text } : {}),
          ...(reasoning ? { reasoning } : {}),
          ...(typeof model.name === "string" ? { modelName: model.name } : {}),
          ...(typeof model.provider === "string" ? { modelProvider: model.provider } : {}),
          ...(typeof step.stop_reason === "string" ? { stopReason: step.stop_reason } : {}),
          ...(error.code || error.message ? { errorMessage: str(error.message, str(error.code)) } : {}),
          ...(step.metrics && typeof step.metrics === "object" ? { metrics: step.metrics as Record<string, unknown> } : {}),
          eventIds: arr(step.event_ids).map(String),
          actions,
          ...(extensions ? { extensions } : {}),
          ...(rec(extensions?.["com.dev.evals.capture"]).incomplete === true ? { incomplete: true } : {}),
        } satisfies InspectionTrajectoryStep;
      })
      .sort((left, right) => left.stepId - right.stepId);

    return {
      available: true,
      sourceFormat: "ATIF-v2.0",
      sourceKind: str(atif.source, "unavailable"),
      ...(typeof atif.producer === "string" ? { producer: atif.producer } : {}),
      ...(typeof atif.captureMode === "string" ? { captureMode: atif.captureMode } : {}),
      ...(typeof atif.capturedAt === "string" ? { capturedAt: atif.capturedAt } : {}),
      coverage,
      warnings,
      losses,
      documents,
      steps,
      childTrajectoryIds: trajectoryRecords
        .filter((record) => str(rec(record.trajectory).parent_trajectory_id))
        .map((record) => str(record.trajectory_id))
        .filter(Boolean),
      verifications: normalizeVerifications(execution.verifications),
      ...(externalExecution ? { externalExecution } : {}),
      metrics,
      ...(Object.keys(totalWork).length > 0 ? { totalWork } : {}),
      finalOutput: resolvedFinalOutput,
      toolCallsAvailable: availability.available,
      toolCallsCount: availability.count,
      emptyIsMeaningful: atif.source === "native" || atif.source === "converted",
    };
  }

  // Legacy ATIF v1.8 trajectory captured by a target.
  const legacy = rec(execution.trajectory);
  if (Array.isArray(legacy.steps)) {
    const steps: InspectionTrajectoryStep[] = legacy.steps.map((rawStep, index) => {
      const step = rec(rawStep);
      const calls = arr(step.tool_calls).map(rec);
      const observations = arr(rec(step.observation).results).map(rec);
      const observationByCall = new Map(observations.map((observation) => [str(observation.source_call_id), observation]));
      const actions: InspectionTrajectoryAction[] = calls.map((call, callIndex) => {
        const callId = str(call.tool_call_id, `call-${callIndex + 1}`);
        const observation = observationByCall.get(callId);
        const status = str(rec(observation?.extra).status, "ok");
        return {
          actionId: callId,
          name: str(call.function_name, "tool"),
          arguments: rec(call.arguments),
          ...(observation && observation.content !== undefined ? { output: observation.content } : {}),
          status: status === "error" ? "error" : status === "denied" ? "error" : "ok",
          ...(status === "denied" ? { denied: true } : {}),
          eventIds: [],
          ...(observation && typeof observation.content === "string" && status === "error" ? { errorMessage: observation.content } : {}),
        };
      });
      return {
        stepId: typeof step.step_id === "number" ? step.step_id : index + 1,
        source: step.source === "system" || step.source === "user" ? step.source : "agent" as const,
        ...(typeof step.timestamp === "string" ? { timestamp: step.timestamp } : {}),
        ...(typeof step.message === "string" && step.message ? { text: step.message } : {}),
        ...(typeof step.reasoning_content === "string" && step.reasoning_content ? { reasoning: step.reasoning_content } : {}),
        ...(typeof step.model_name === "string" ? { modelName: step.model_name } : {}),
        ...(step.metrics && typeof step.metrics === "object" ? { metrics: step.metrics as Record<string, unknown> } : {}),
        eventIds: [],
        actions,
        ...(step.extra && typeof step.extra === "object" ? { extensions: step.extra as Record<string, unknown> } : {}),
      } satisfies InspectionTrajectoryStep;
    });
    return {
      available: true,
      sourceFormat: str(legacy.schema_version, "ATIF-v1.8"),
      sourceKind: "legacy",
      coverage: {
        trajectory: "reported",
        ...coverage,
      },
      warnings,
      losses: [
        ...losses,
        ...(atif.source === "unavailable"
          ? ["native ATIF v2 evidence was unavailable; showing the immutable legacy ATIF trajectory"]
          : []),
      ],
      documents,
      steps,
      childTrajectoryIds: arr(legacy.subagent_trajectories)
        .map((entry) => str(rec(entry).trajectory_id))
        .filter(Boolean),
      verifications: normalizeVerifications(execution.verifications),
      ...(externalExecution ? { externalExecution } : {}),
      metrics,
      finalOutput: resolvedFinalOutput,
      toolCallsAvailable: availability.available,
      toolCallsCount: availability.count,
      emptyIsMeaningful: true,
    };
  }

  // Response-only/fixture targets: show normalized transcript/tool calls, but
  // explicitly mark that no immutable trajectory artifact was captured.
  const transcript = arr(execution.transcript).map(rec);
  const toolCalls = arr(execution.toolCalls).map(rec);
  const steps: InspectionTrajectoryStep[] = transcript.map((message, index) => ({
    stepId: index + 1,
    source: message.role === "system" || message.role === "user" ? message.role : "agent",
    text: str(message.content),
    eventIds: [],
    actions: [],
  }));
  if (toolCalls.length > 0) {
    steps.push({
      stepId: steps.length + 1,
      source: "agent",
      actions: toolCalls.map((call, index) => ({
        actionId: str(call.id, `call-${index + 1}`),
        name: str(call.name, "tool"),
        arguments: rec(call.arguments),
        ...(call.result !== undefined ? { output: call.result } : {}),
        status: call.status === "error" || call.status === "denied" ? "error" : call.status === "pending" ? "pending" : "ok",
        ...(call.status === "denied" ? { denied: true } : {}),
        eventIds: [],
      })),
      eventIds: [],
    });
  }
  const responseOnly = !Object.keys(rec(execution.atifV2)).length && !execution.trajectory;
  return {
    available: false,
    reason: responseOnly
      ? "No immutable trajectory artifact was captured for this trial (response-only/fixture target). Showing transcript evidence only."
      : "Trajectory evidence is unavailable for this trial.",
    sourceFormat: "derived",
    sourceKind: responseOnly ? "response-only" : "unavailable",
    coverage: {
      trajectory: "unavailable",
      ...coverage,
    },
    warnings,
    losses: [
      ...losses,
      ...(responseOnly ? ["target returned final output without ATIF trajectory evidence"] : []),
    ],
    documents,
    steps,
    childTrajectoryIds: [],
    verifications: normalizeVerifications(execution.verifications),
    ...(externalExecution ? { externalExecution } : {}),
    metrics,
    finalOutput: resolvedFinalOutput,
    toolCallsAvailable: availability.available,
    toolCallsCount: availability.count,
    emptyIsMeaningful: false,
  };
}

export function trajectoryFromResponse(response: TrialTrajectoryResponse): InspectionTrajectory {
  const atif = rec(response.atifV2);
  const explicitAvailable =
    typeof response.toolCallsAvailable === "boolean"
      ? response.toolCallsAvailable
      : typeof response.toolEvidence?.available === "boolean"
        ? response.toolEvidence.available
        : undefined;
  const explicitCount =
    typeof response.toolCallsCount === "number" || response.toolCallsCount === null
      ? response.toolCallsCount
      : typeof response.toolEvidence?.count === "number" || response.toolEvidence?.count === null
        ? response.toolEvidence.count
        : undefined;
  const availability =
    explicitAvailable !== undefined
      ? { available: explicitAvailable, count: explicitCount ?? null }
      : toolCallAvailability({ atifV2: response.atifV2 });
  const trajectory = rec(response.trajectory);
  const steps: InspectionTrajectoryStep[] = arr(trajectory.steps).map((rawStep, index) => {
    const step = rec(rawStep);
    const calls = arr(step.tool_calls).map(rec);
    const observations = arr(rec(step.observation).results).map(rec);
    const observationByCall = new Map(observations.map((observation) => [str(observation.source_call_id), observation]));
    const actions: InspectionTrajectoryAction[] = calls.map((call, callIndex) => {
      const callId = str(call.tool_call_id, `call-${callIndex + 1}`);
      const observation = observationByCall.get(callId);
      const status = str(rec(observation?.extra).status, "ok");
      return {
        actionId: callId,
        name: str(call.function_name, "tool"),
        arguments: rec(call.arguments),
        ...(observation && observation.content !== undefined ? { output: observation.content } : {}),
        status: status === "error" || status === "denied" ? "error" : "ok",
        ...(status === "denied" ? { denied: true } : {}),
        eventIds: arr(observation?.extra && rec(observation.extra).event_ids).map(String),
        ...(observation && typeof observation.content === "string" && status === "error" ? { errorMessage: observation.content } : {}),
      };
    });
    const extra = rec(step.extra);
    const error = rec(step.error);
    return {
      stepId: typeof step.step_id === "number" ? step.step_id : index + 1,
      source: step.source === "system" || step.source === "user" ? step.source : "agent" as const,
      ...(typeof step.timestamp === "string" ? { timestamp: step.timestamp } : {}),
      ...(typeof step.message === "string" && step.message ? { text: step.message } : {}),
      ...(typeof step.reasoning_content === "string" && step.reasoning_content ? { reasoning: step.reasoning_content } : {}),
      ...(typeof step.model_name === "string" ? { modelName: step.model_name } : {}),
      ...(step.metrics && typeof step.metrics === "object" ? { metrics: step.metrics as Record<string, unknown> } : {}),
      eventIds: arr(extra.event_ids).map(String),
      actions,
      ...(Object.keys(extra).length > 0 ? { extensions: extra } : {}),
      ...(error.code || error.message ? { errorMessage: str(error.message, str(error.code)) } : {}),
    } satisfies InspectionTrajectoryStep;
  });
  return {
    available: response.available,
    ...(response.reason ? { reason: response.reason } : {}),
    sourceFormat: response.sourceFormat ?? "derived",
    sourceKind: response.sourceKind ?? "unavailable",
    ...(response.atifV2?.producer ? { producer: response.atifV2.producer } : {}),
    captureMode: response.atifV2?.captureMode ?? null,
    capturedAt: response.atifV2?.capturedAt ?? null,
    coverage: { ...(response.atifV2?.coverage ?? {}) },
    warnings: [...(response.warnings ?? []), ...(response.atifV2?.warnings ?? [])],
    losses: [...(response.losses ?? []), ...(response.atifV2?.losses ?? [])],
    documents: response.atifV2?.documents ?? [],
    steps,
    childTrajectoryIds: response.childTrajectoryIds ?? [],
    verifications: normalizeVerifications(response.verifications ?? response.trajectory?.extra?.verifications),
    ...(response.externalExecution ? { externalExecution: response.externalExecution } : {}),
    metrics: response.metrics ?? null,
    totalWork: response.totalWork ?? null,
    toolCallsAvailable: availability.available,
    toolCallsCount: availability.count,
    finalOutput: null,
    emptyIsMeaningful: response.sourceFormat === "ATIF-v2.0" || response.sourceFormat === "ATIF-v1.8",
  };
}

/** Only display recognized, numeric counters from untrusted trace extensions. */
export function budgetMetrics(extensions: unknown): string[] {
  const context = rec(rec(rec(extensions)["com.kasitek.nexus"]).context);
  const budget = arr(context.contextEvents).map(rec).reverse()
    .find(event => event.type === "context.budget" && event.version === 1 && !event.auxiliary);
  if (!budget) return [];
  const { estimatedInputTokens, limit, toolTokens, activeTools, evictedTools } = budget;
  if (![estimatedInputTokens, limit, toolTokens, activeTools, evictedTools]
    .every(value => typeof value === "number" && Number.isSafeInteger(value) && value >= 0)) return [];
  return [
    `estimated input ${estimatedInputTokens} / ${limit}`,
    `${activeTools} tools · ${toolTokens} tokens · ${evictedTools} evicted`,
  ];
}

export function formatJson(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function numberLabel(value: unknown): string {
  return typeof value === "number" && Number.isFinite(value) ? value.toLocaleString() : "unknown";
}

export interface TrajectoryExecutionStepOptions {
  renderStepDetails?: (step: InspectionTrajectoryStep) => ExecutionStep["details"];
  renderActionDetails?: (action: InspectionTrajectoryAction) => ExecutionStep["details"];
}

export function trajectoryToExecutionSteps(
  steps: readonly InspectionTrajectoryStep[],
  options?: TrajectoryExecutionStepOptions,
): ExecutionStep[] {
  const mapped: ExecutionStep[] = [];
  for (const step of steps) {
    const stepId = `step-${step.stepId}`;
    const metrics = step.metrics ?? {};
    const nexus = rec(step.extensions?.["com.kasitek.nexus.run-event"]);
    const otlp = rec(step.extensions?.["com.evals.otlp"]);
    const child = rec(step.extensions?.["com.kasitek.evals.codex.child"]);

    const descriptionBits: string[] = [];
    if (step.modelName) {
      descriptionBits.push(`${step.modelName}${step.modelProvider ? ` (${step.modelProvider})` : ""}`);
    }
    if (step.stopReason) descriptionBits.push(`stop ${step.stopReason}`);
    if (step.incomplete) descriptionBits.push("incomplete");
    if (step.actions.length > 1) descriptionBits.push(`parallel · ${step.actions.length} actions`);

    const durationMs =
      typeof metrics.duration_ms === "number" && Number.isFinite(metrics.duration_ms)
        ? metrics.duration_ms
        : undefined;

    const metaBits = budgetMetrics(step.extensions);
    if (metrics.prompt_tokens !== undefined || metrics.input_tokens !== undefined) {
      metaBits.push(`in ${numberLabel(metrics.prompt_tokens ?? metrics.input_tokens)}`);
    }
    if (metrics.completion_tokens !== undefined || metrics.output_tokens !== undefined) {
      metaBits.push(`out ${numberLabel(metrics.completion_tokens ?? metrics.output_tokens)}`);
    }
    if (metrics.cached_tokens !== undefined || metrics.cache_read_tokens !== undefined) {
      metaBits.push(`cached ${numberLabel(metrics.cached_tokens ?? metrics.cache_read_tokens)}`);
    }
    if (metrics.cost_usd !== undefined) {
      const cost = Number(metrics.cost_usd);
      metaBits.push(Number.isFinite(cost) ? `$${cost.toFixed(4)}` : "cost unknown");
    }
    if (metrics.retry_count !== undefined) {
      metaBits.push(`retries ${numberLabel(metrics.retry_count)}`);
    }
    if (step.timestamp) metaBits.push(step.timestamp);
    if (nexus.modelProvider) metaBits.push(`provider ${String(nexus.modelProvider)}`);
    if (child.childSessionId) metaBits.push(`child session ${String(child.childSessionId).slice(0, 8)}`);
    if (otlp.spanId) metaBits.push(`span ${String(otlp.spanId).slice(0, 8)}`);

    const stepDetails = options?.renderStepDetails?.(step);
    mapped.push({
      id: stepId,
      kind: "step",
      name: `Step ${step.stepId} · ${step.source}`,
      ...(descriptionBits.length > 0 ? { description: descriptionBits.join(" · ") } : {}),
      status: step.errorMessage || step.incomplete ? "error" : "success",
      ...(durationMs !== undefined ? { durationMs } : {}),
      ...(step.errorMessage ? { error: step.errorMessage } : {}),
      ...(metaBits.length > 0 ? { meta: metaBits.join(" · ") } : {}),
      ...(stepDetails !== undefined && stepDetails !== null ? { details: stepDetails } : {}),
    });

    step.actions.forEach((action, index) => {
      const actionOtlp = rec(action.extensions?.["com.evals.otlp"]);
      const actionNexus = rec(action.extensions?.["com.kasitek.nexus.run-event"]);
      const mcpServer = actionNexus.mcpServerName ?? actionOtlp.mcpServerName;

      const actionDescriptionBits: string[] = [action.actionId];
      if (mcpServer) actionDescriptionBits.push(`MCP ${String(mcpServer)}`);
      if (action.type && action.type !== "tool") actionDescriptionBits.push(action.type);

      const actionMetaBits: string[] = [];
      if (action.startTime && action.endTime) {
        actionMetaBits.push(`${action.startTime} → ${action.endTime}`);
      } else if (action.startTime) {
        actionMetaBits.push(action.startTime);
      } else if (action.endTime) {
        actionMetaBits.push(action.endTime);
      }
      if (action.eventIds.length > 0) {
        actionMetaBits.push(`events: ${action.eventIds.join(", ")}`);
      }

      const actionStatus = action.denied
        ? "denied"
        : action.status === "error"
          ? "error"
          : action.status === "pending"
            ? "pending"
            : "success";

      const actionDetails = options?.renderActionDetails?.(action);
      mapped.push({
        id: `${stepId}-action-${index}-${action.actionId}`,
        parentId: stepId,
        kind: "tool",
        name: action.name,
        ...(actionDescriptionBits.length > 0 ? { description: actionDescriptionBits.join(" · ") } : {}),
        status: actionStatus,
        input: formatJson(action.arguments),
        ...(action.output !== undefined ? { output: formatJson(action.output) } : {}),
        ...(action.errorMessage ? { error: action.errorMessage } : {}),
        ...(actionMetaBits.length > 0 ? { meta: actionMetaBits.join(" · ") } : {}),
        ...(actionDetails !== undefined && actionDetails !== null ? { details: actionDetails } : {}),
      });
    });
  }
  return mapped;
}
