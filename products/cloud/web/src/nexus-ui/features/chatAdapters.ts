import type {
  ExecutionStep,
  ExecutionStepStatus,
  ModelOption,
  ToolApprovalProps,
} from "@kasitek-labs/ui/chat";
import {
  attemptStateLabel,
  elapsedSince,
  formatDuration,
  formatToolLabel,
  isActivityTerminal,
  isPinnedStepState,
  isSubstantiveStep,
  simulatedLabel,
  stepAttemptHistory,
  stepDuration,
  stepStateLabel,
  visibleActivitySteps,
  type ActivityStep,
  type ApprovalView,
  type RunActivity,
} from "../runActivity";
import { endpointHost, type ProviderConnection, type ProviderConnectionModel } from "../providerConnections";
import { connectionName } from "../providerPicker";
import type { PlaygroundModelSelection } from "../types";
import {
  modelDisplay,
  modelOptionKey,
  resolveEffectiveModel,
  type PlaygroundModelGroup,
} from "./playgroundModels";

export interface RunActivityExecutionOptions {
  now?: number | undefined;
  startedAtMs?: number | undefined;
  bound?: number | undefined;
  showEarlier?: boolean | undefined;
  canDecide?: boolean | undefined;
  decidingRequestIds?: readonly string[] | undefined;
  decidingRequestId?: string | null | undefined;
  decideError?: string | null | undefined;
  onDecide?: ((requestId: string, approved: boolean) => void) | undefined;
}

export interface RunActivityApprovalItem {
  requestId: string;
  eligible: boolean;
  expired: boolean;
  busy: boolean;
  error: string | null;
  props: ToolApprovalProps;
}

export interface RunActivityExecutionGroup {
  id: string;
  /** Public assistant commentary associated with this group's actions. */
  text?: string;
  steps: ExecutionStep[];
}

export interface RunActivityExecutionProps {
  /** Legacy flat action list retained for compatibility. */
  steps: ExecutionStep[];
  hiddenCount: number;
  /** Ordered public message/action groups; groups never merge repeated tools. */
  groups: RunActivityExecutionGroup[];
  hiddenGroupCount: number;
  elapsedMs: number | undefined;
  simulated: boolean;
  approvals: RunActivityApprovalItem[];
}

function mapStepStatus(step: ActivityStep): ExecutionStepStatus {
  const effectiveState = step.state === "running" && !step.started ? "pending" : step.state;
  switch (effectiveState) {
    case "done":
      return "success";
    case "failed":
    case "timed_out":
      return "error";
    case "denied":
      return "denied";
    case "cancelled":
    case "expired":
      return "cancelled";
    case "waiting":
      return "awaiting-approval";
    case "progress":
    case "running":
      return "running";
    case "pending":
    default:
      return "pending";
  }
}

function mapStepKind(kind: ActivityStep["kind"]): NonNullable<ExecutionStep["kind"]> {
  if (kind === "child") return "subagent";
  if (kind === "tool") return "tool";
  return "step";
}

function fallbackStepForPhase(activity: RunActivity): ExecutionStep {
  switch (activity.phase) {
    case "queued":
      return { id: "phase:queued", name: "Queued", kind: "step", status: "pending" };
    case "waiting":
      return { id: "phase:waiting", name: "Waiting", kind: "step", status: "awaiting-approval" };
    case "paused":
      return { id: "phase:paused", name: "Paused", kind: "step", status: "awaiting-approval" };
    case "failed":
      return { id: "phase:failed", name: "Run failed", kind: "step", status: "error" };
    case "cancelled":
      return { id: "phase:cancelled", name: "Stopped", kind: "step", status: "cancelled" };
    case "completed":
      return { id: "phase:completed", name: "Completed", kind: "step", status: "success" };
    default:
      return {
        id: "phase:working",
        name: "Working",
        kind: "step",
        status: "running",
        ...(activity.approvals.length === 0 && activity.phase === "working"
          ? { description: "running" }
          : {}),
      };
  }
}

function stepAttemptSummary(step: ActivityStep): string | null {
  const attempts = stepAttemptHistory(step);
  if (attempts.length <= 1 && step.attempt <= 1) return null;
  const label = attempts.length > 1 ? `${attempts.length} attempts` : `attempt ${Math.max(step.attempt, 1)}`;
  const history = attempts.length > 0 ? attempts.map((attempt) => attemptStateLabel(attempt)).join(" → ") : "";
  return history ? `${label} · ${history}` : label;
}

const DESCRIPTIVE_STATE_LABELS = new Set([
  "running",
  "requested",
  "queued",
  "approved",
  "waiting for approval",
  "timed out",
  "expired",
  "working",
]);

const SETTLED_STEP_STATUSES = new Set<ExecutionStepStatus>([
  "success",
  "error",
  "denied",
  "cancelled",
]);

function stepDescription(
  step: ActivityStep,
  activity: RunActivity,
  count = 1,
  includeRawToolId = true,
): string | undefined {
  const parts: string[] = [];
  if (includeRawToolId && step.kind === "tool" && step.toolName) {
    const formatted = formatToolLabel(step.toolName, step.mcpServerName, step.mcpToolName);
    if (formatted.rawToolName && formatted.rawToolName.toLowerCase() !== step.label.toLowerCase()) {
      parts.push(formatted.rawToolName);
    }
  }
  if (count > 1) {
    parts.push(`×${count}`);
  }
  const attemptSummary = stepAttemptSummary(step);
  if (attemptSummary) parts.push(attemptSummary);
  if (step.simulated || (activity.mode === "draft" && step.kind === "tool")) {
    parts.push("simulated");
  }
  const stateLabel = stepStateLabel(step);
  if (DESCRIPTIVE_STATE_LABELS.has(stateLabel)) {
    parts.push(stateLabel);
  }
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

function projectVisibleSteps(
  visibleSteps: readonly ActivityStep[],
  activity: RunActivity,
  now: number,
): ExecutionStep[] {
  const result: ExecutionStep[] = [];
  const groupedIndex = new Map<string, { index: number; count: number; totalDurationMs: number; hasDuration: boolean; step: ActivityStep; status: ExecutionStepStatus; isInternal: boolean }>();

  for (const step of visibleSteps) {
    const status = mapStepStatus(step);
    const durationMs = stepDuration(step, now);
    const formatted =
      step.kind === "tool"
        ? formatToolLabel(step.toolName, step.mcpServerName, step.mcpToolName)
        : undefined;
    const isInternal = Boolean(formatted?.internal);
    const canGroup = step.kind === "tool" && SETTLED_STEP_STATUSES.has(status) && (isInternal || Boolean(step.toolName));
    const groupKey = canGroup
      ? isInternal
        ? `internal:${step.label}:${status}`
        : `tool:${step.toolName}:${status}`
      : null;

    if (groupKey && groupedIndex.has(groupKey)) {
      const entry = groupedIndex.get(groupKey)!;
      entry.count += 1;
      if (durationMs !== undefined) {
        entry.totalDurationMs += durationMs;
        entry.hasDuration = true;
      }
      const description = stepDescription(entry.step, activity, entry.count, !entry.isInternal);
      const existing = result[entry.index]!;
      const nextStep: ExecutionStep = {
        ...existing,
        ...(description ? { description } : {}),
        ...(entry.hasDuration
          ? {
              durationMs: entry.totalDurationMs,
              duration: formatDuration(entry.totalDurationMs),
            }
          : {}),
      };
      if (!description) delete nextStep.description;
      if (!existing.error && step.error) nextStep.error = step.error;
      result[entry.index] = nextStep;
      continue;
    }

    const description = stepDescription(step, activity, 1, !isInternal);
    const projected: ExecutionStep = {
      id: step.id,
      name: step.label,
      kind: mapStepKind(step.kind),
      status,
      ...(description ? { description } : {}),
      ...(durationMs !== undefined ? { durationMs, duration: formatDuration(durationMs) } : {}),
      ...(step.error ? { error: step.error } : {}),
    };
    const index = result.length;
    result.push(projected);
    if (groupKey) {
      groupedIndex.set(groupKey, {
        index,
        count: 1,
        totalDurationMs: durationMs ?? 0,
        hasDuration: durationMs !== undefined,
        step,
        status,
        isInternal,
      });
    }
  }

  return result;
}

function projectGroupStep(
  step: ActivityStep,
  activity: RunActivity,
  now: number,
): ExecutionStep {
  const status = mapStepStatus(step);
  const durationMs = stepDuration(step, now);
  const formatted =
    step.kind === "tool"
      ? formatToolLabel(step.toolName, step.mcpServerName, step.mcpToolName)
      : undefined;
  const isInternal = Boolean(formatted?.internal);
  const description = stepDescription(step, activity, 1, !isInternal);
  return {
    id: step.id,
    name: step.label,
    kind: mapStepKind(step.kind),
    status,
    ...(description ? { description } : {}),
    ...(durationMs !== undefined ? { durationMs, duration: formatDuration(durationMs) } : {}),
    ...(step.error ? { error: step.error } : {}),
  };
}

interface ResolvedActivityGroup {
  id: string;
  text?: string;
  steps: ActivityStep[];
}

function resolveActivityGroups(activity: RunActivity): ResolvedActivityGroup[] {
  const stored = activity.groups ?? [];
  const stepById = new Map(activity.steps.map((step) => [step.id, step]));
  const assigned = new Set<string>();
  const resolved: ResolvedActivityGroup[] = [];
  for (const group of stored) {
    const steps: ActivityStep[] = [];
    for (const stepId of group.stepIds) {
      if (assigned.has(stepId)) continue;
      assigned.add(stepId);
      const step = stepById.get(stepId);
      if (step) steps.push(step);
    }
    resolved.push({
      id: group.id,
      ...(group.text ? { text: group.text } : {}),
      steps,
    });
  }
  // Synthetic/legacy states without stored group metadata become action-only groups.
  for (const step of activity.steps) {
    if (assigned.has(step.id)) continue;
    assigned.add(step.id);
    resolved.push({
      id: `action:${step.callId ?? step.id}`,
      steps: [step],
    });
  }
  return resolved;
}

function projectActivityGroups(
  activity: RunActivity,
  now: number,
  options: { bound: number; showEarlier: boolean },
): { groups: RunActivityExecutionGroup[]; hiddenGroupCount: number } {
  const prepared = resolveActivityGroups(activity)
    .map((group) => {
      const substantive = group.steps.filter(isSubstantiveStep);
      return {
        id: group.id,
        ...(group.text ? { text: group.text } : {}),
        substantive,
        steps: substantive.map((step) => projectGroupStep(step, activity, now)),
      };
    })
    .filter((group) => group.text !== undefined || group.steps.length > 0);

  const strip = (group: (typeof prepared)[number]): RunActivityExecutionGroup => ({
    id: group.id,
    ...(group.text ? { text: group.text } : {}),
    steps: group.steps,
  });

  const bound = Math.max(1, options.bound);
  if (options.showEarlier || prepared.length <= bound) {
    return { groups: prepared.map(strip), hiddenGroupCount: 0 };
  }

  const selected = new Set<number>();
  for (let index = prepared.length - bound; index < prepared.length; index += 1) {
    selected.add(index);
  }
  if (activity.phase !== "completed") {
    prepared.forEach((group, index) => {
      if (group.substantive.some((step) => isPinnedStepState(step.state))) {
        selected.add(index);
      }
    });
  }
  const indexes = [...selected].sort((a, b) => a - b);
  return {
    groups: indexes.map((index) => strip(prepared[index]!)).filter(Boolean),
    hiddenGroupCount: prepared.length - indexes.length,
  };
}

function elapsedForRun(activity: RunActivity, now: number, startedAtMs?: number): number | undefined {
  const measured = elapsedSince(activity, now);
  if (measured !== undefined) return measured;
  if (startedAtMs === undefined) return undefined;
  if (isActivityTerminal(activity)) {
    if (activity.updatedAt > 0) return Math.max(0, activity.updatedAt - startedAtMs);
    return 0;
  }
  return Math.max(0, now - startedAtMs);
}

function approvalHint(approval: ApprovalView): string {
  switch (approval.cannotDecideReason) {
    case "not_run_owner":
      return "Only the run owner can decide this request.";
    case "missing_approval_grant":
    case "escalation_role_required":
      return "A different approver can decide this request.";
    case "not_pending":
    case "expired":
    case "run_terminal":
      return "This request is no longer pending.";
    default:
      return "Only an eligible approver can decide this request.";
  }
}

/**
 * Project a Nexus `RunActivity` into conversational `@kasitek-labs/ui/chat`
 * `ExecutionActivity` and `ToolApproval` props. Raw tool payloads (`input`,
 * `output`, `details`) are intentionally omitted and must never enter chat.
 */
export function runActivityToExecutionProps(
  activity: RunActivity,
  opts: RunActivityExecutionOptions = {},
): RunActivityExecutionProps {
  const now = opts.now ?? Date.now();
  const canDecide = opts.canDecide ?? false;
  const bound = opts.bound ?? 8;
  const showEarlier = opts.showEarlier ?? false;
  const visible = visibleActivitySteps(activity, { bound, showEarlier });
  const groupProjection = projectActivityGroups(activity, now, { bound, showEarlier });

  const steps: ExecutionStep[] =
    activity.steps.length === 0
      ? [fallbackStepForPhase(activity)]
      : projectVisibleSteps(visible.steps, activity, now);

  const busyIds = new Set([
    ...(opts.decidingRequestIds ?? []),
    ...(opts.decidingRequestId ? [opts.decidingRequestId] : []),
  ]);

  const approvals: RunActivityApprovalItem[] = activity.approvals.map((approval) => {
    const expiresAt = approval.expiresAt ? Date.parse(approval.expiresAt) : undefined;
    const remaining =
      expiresAt !== undefined && !Number.isNaN(expiresAt) ? expiresAt - now : undefined;
    const expired = remaining !== undefined && remaining <= 0;
    const eligible = canDecide && approval.canDecide && !expired;
    const busy = busyIds.has(approval.requestId);
    const error = busy || busyIds.size === 0 ? opts.decideError ?? null : null;
    const readOnlyReason = !expired && !eligible ? approvalHint(approval) : undefined;
    const meta = expired
      ? "This request is no longer pending."
      : remaining !== undefined
        ? `Expires in ${formatDuration(remaining)}`
        : undefined;

    const props: ToolApprovalProps = {
      title: approval.toolName ? `Approve ${approval.toolName}` : "Approval requested",
      ...(approval.summary ? { detail: approval.summary } : {}),
      ...(meta ? { meta } : {}),
      ...(readOnlyReason ? { readOnlyReason } : {}),
      status: expired ? "expired" : "pending",
      expiredText: "Expired",
      approveLabel: busy ? "Sending…" : "Approve once",
      denyLabel: "Deny",
      ...(eligible && !busy && opts.onDecide
        ? {
            onApprove: () => opts.onDecide?.(approval.requestId, true),
            onDeny: () => opts.onDecide?.(approval.requestId, false),
          }
        : {}),
    };

    return {
      requestId: approval.requestId,
      eligible,
      expired,
      busy,
      error,
      props,
    };
  });

  return {
    steps,
    hiddenCount: activity.steps.length === 0 ? 0 : visible.hiddenCount,
    groups: groupProjection.groups,
    hiddenGroupCount: groupProjection.hiddenGroupCount,
    elapsedMs: elapsedForRun(activity, now, opts.startedAtMs),
    simulated: simulatedLabel(activity) || activity.steps.some((step) => step.simulated),
    approvals,
  };
}

export interface PlaygroundModelListStateLike {
  connectionId: string;
  models: ProviderConnectionModel[];
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  errorCode?: string | undefined;
  unsupported: boolean;
  nextCursor: string | null;
  loadMoreError: string | null;
  initialized: boolean;
}

export interface PlaygroundModelsToPickerOptions {
  mode: "draft" | "live";
  groups: PlaygroundModelGroup[];
  selectableConnections: ProviderConnection[];
  selection: PlaygroundModelSelection | null;
  fallbackBinding: { connectionId: string | null; model: string };
  modelStates: Record<string, PlaygroundModelListStateLike>;
  catalogueState: "loading" | "ready" | "error" | "unsupported";
  catalogueError: string | null;
  connectionsLoading: boolean;
  readOnly: boolean;
}

export interface PlaygroundModelPickerMappedProps {
  models: ModelOption[];
  value: string;
  triggerLabel: string;
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  error: string | undefined;
  readOnly: boolean;
  readOnlyLabel: string;
  loadedCount: number;
  optionCount: number;
}

function tierDisplayLabel(tier: "free" | "free_credit" | "paid" | null): string | null {
  if (tier === "free") return "Free";
  if (tier === "free_credit") return "Starter credit";
  if (tier === "paid") return "Starter+";
  return null;
}

function buildModelMeta(model: ProviderConnectionModel): string | undefined {
  const display = modelDisplay(model);
  const parts = [
    display.secondaryName,
    tierDisplayLabel(display.tier),
    display.priceLabel,
    display.context,
  ].filter((part): part is string => Boolean(part));
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

function buildModelKeywords(
  model: ProviderConnectionModel,
  connection: ProviderConnection,
  group: PlaygroundModelGroup,
): string | undefined {
  const terms = [
    model.id,
    model.name,
    connection.id,
    connection.name,
    connection.brandId,
    connection.brandName,
    connection.variantName,
    connection.displayName,
    connection.presetId,
    connection.protocol,
    connectionName(connection),
    group.brandId,
    group.brandName,
    endpointHost(connection.baseUrl),
    connection.isDefault ? "default" : "",
  ]
    .map((part) => (typeof part === "string" ? part.trim() : ""))
    .filter(Boolean);
  return terms.length > 0 ? Array.from(new Set(terms)).join(" ") : undefined;
}

function firstConnectionError(
  selectableConnections: ProviderConnection[],
  modelStates: Record<string, PlaygroundModelListStateLike>,
): string | undefined {
  for (const connection of selectableConnections) {
    const state = modelStates[connection.id];
    if (!state) continue;
    if (state.error) {
      return state.unsupported
        ? "Model list unavailable."
        : `Model list unavailable${state.errorCode ? ` (${state.errorCode})` : ""}: ${state.error}`;
    }
    if (state.loadMoreError) {
      return state.loadMoreError;
    }
    if (state.unsupported && state.models.length === 0) {
      return "Model list unavailable.";
    }
  }
  return undefined;
}

/** Parse a `modelOptionKey` (`${connectionId}:${modelId}`) back into a selection. */
export function parseModelOptionKey(optionId: string): PlaygroundModelSelection | null {
  const separator = optionId.indexOf(":");
  if (separator <= 0 || separator >= optionId.length - 1) return null;
  const connectionId = optionId.slice(0, separator);
  const model = optionId.slice(separator + 1);
  if (!connectionId || !model) return null;
  return { connectionId, model };
}

/** Map grouped Nexus playground provider/model state into `@kasitek-labs/ui/chat` `ModelPicker` props. */
export function playgroundModelsToPickerProps(
  opts: PlaygroundModelsToPickerOptions,
): PlaygroundModelPickerMappedProps {
  const {
    groups,
    selectableConnections,
    selection,
    fallbackBinding,
    modelStates,
    catalogueState,
    catalogueError,
    connectionsLoading,
    readOnly,
  } = opts;

  const effective = resolveEffectiveModel(selection, fallbackBinding);
  const models: ModelOption[] = [];

  for (const group of groups) {
    for (const account of group.accounts) {
      const accountLabel = connectionName(account.connection);
      const showAccountHead = group.accounts.length > 1 || accountLabel !== group.brandName;
      const accountText = showAccountHead
        ? account.connection.isDefault
          ? `${accountLabel} · Default`
          : accountLabel
        : undefined;
      for (const model of account.models) {
        const meta = buildModelMeta(model);
        const keywords = buildModelKeywords(model, account.connection, group);
        models.push({
          id: modelOptionKey(account.connection.id, model.id),
          name: model.id,
          provider: group.brandId,
          providerName: group.brandName,
          ...(model.available === false ? { unavailable: true, unavailableReason: "Unavailable on this connection" } : {}),
          ...(model.reasoningEfforts?.length ? {
            efforts: [
              { id: "auto", label: "Auto" },
              ...model.reasoningEfforts.map((id) => ({ id, label: id.charAt(0).toUpperCase() + id.slice(1) })),
            ],
            defaultEffort: "auto",
          } : {}),
          ...(accountText ? { account: accountText } : {}),
          ...(meta ? { meta } : {}),
          ...(keywords ? { keywords } : {}),
        });
      }
    }
  }

  const value =
    selection?.connectionId && selection.model
      ? modelOptionKey(selection.connectionId, selection.model)
      : fallbackBinding.connectionId && fallbackBinding.model
        ? modelOptionKey(fallbackBinding.connectionId, fallbackBinding.model)
        : "";

  const loadedCount = selectableConnections.reduce(
    (total, connection) => total + (modelStates[connection.id]?.models.length ?? 0),
    0,
  );
  const loading =
    catalogueState === "loading" ||
    connectionsLoading ||
    selectableConnections.some((connection) => Boolean(modelStates[connection.id]?.loading));
  const loadingMore = selectableConnections.some((connection) =>
    Boolean(modelStates[connection.id]?.loadingMore),
  );
  const hasMore = selectableConnections.some((connection) =>
    Boolean(modelStates[connection.id]?.nextCursor),
  );
  const error =
    catalogueState === "error"
      ? `Couldn’t load providers${catalogueError ? `: ${catalogueError}` : ""}`
      : catalogueState === "ready"
        ? firstConnectionError(selectableConnections, modelStates)
        : undefined;

  return {
    models,
    value,
    triggerLabel: effective?.model || "Select model",
    loading,
    loadingMore,
    hasMore,
    error,
    readOnly,
    readOnlyLabel: effective?.model || "Not recorded",
    loadedCount,
    optionCount: models.length,
  };
}
