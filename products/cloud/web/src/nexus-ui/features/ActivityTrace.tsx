import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Notice } from "@kasitek-labs/ui/feedback";
import { Icon } from "@kasitek-labs/ui/icons";
import { cn as cx } from "@kasitek-labs/ui/utils";
import {
  activityFromSummary,
  activityHeadline,
  attemptStateLabel,
  elapsedSince,
  evaluateActivityDisclosure,
  formatDuration,
  groupActivitySteps,
  isActivePhase,
  isActivityTerminal,
  simulatedLabel,
  stepAttemptHistory,
  stepDuration,
  stepStateLabel,
  visibleActivitySteps,
  type ActivityNotice,
  type ActivityStep,
  type ActivitySummary,
  type ApprovalView,
  type RunActivity,
  type RunActivityMode,
  type RunScope,
} from "../runActivity";
import { useRunDetail, type RunDetailState } from "../runDetail";

function expansionStorageKey(runId: string, scope?: Partial<RunScope>): string {
  return [
    "nexus.activity.expansion",
    scope?.installation ?? "",
    scope?.workspace ?? "",
    scope?.project ?? "",
    scope?.environment ?? "",
    scope?.viewer ?? "",
    runId,
  ].join(".");
}

function readExpansion(runId: string, scope?: Partial<RunScope>): boolean | null {
  if (typeof window === "undefined") return null;
  try {
    const value = window.sessionStorage.getItem(expansionStorageKey(runId, scope));
    return value === "open" ? true : value === "closed" ? false : null;
  } catch {
    return null;
  }
}

function storeExpansion(runId: string, scope: Partial<RunScope> | undefined, open: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(expansionStorageKey(runId, scope), open ? "open" : "closed");
  } catch {
    // Storage can be unavailable in privacy modes.
  }
}

function useNow(active: boolean | undefined): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [active]);
  return now;
}

function elapsedForActivity(activity: RunActivity, now: number, startedAtMs?: number): number | undefined {
  const measured = elapsedSince(activity, now);
  if (measured !== undefined) return measured;
  if (startedAtMs === undefined) return undefined;
  if (isActivityTerminal(activity)) {
    if (activity.updatedAt > 0) return Math.max(0, activity.updatedAt - startedAtMs);
    return 0;
  }
  return Math.max(0, now - startedAtMs);
}

function StepIcon({ state }: { state: ActivityStep["state"] }) {
  if (state === "done") return <Icon name="Check" size={12} className="run-step-icon done" aria-hidden="true" />;
  if (state === "failed" || state === "timed_out" || state === "expired") {
    return <Icon name="X" size={12} className="run-step-icon failed" aria-hidden="true" />;
  }
  if (state === "denied" || state === "cancelled") {
    return <Icon name="X" size={12} className="run-step-icon denied" aria-hidden="true" />;
  }
  if (state === "waiting") return <Icon name="CircleHelp" size={12} className="run-step-icon waiting" aria-hidden="true" />;
  if (state === "progress") return <Icon name="Clock" size={12} className="run-step-icon" aria-hidden="true" />;
  if (state === "pending") return <Icon name="CircleDashed" size={12} className="run-step-icon pending" aria-hidden="true" />;
  return <Icon name="RefreshCw" size={12} className="run-step-icon running" aria-hidden="true" />;
}

function fallbackStepForPhase(activity: RunActivity): { label: string; state: ActivityStep["state"] } {
  switch (activity.phase) {
    case "queued":
      return { label: "Queued", state: "pending" };
    case "waiting":
      return { label: "Waiting", state: "waiting" };
    case "paused":
      return { label: "Paused", state: "waiting" };
    case "failed":
      return { label: "Run failed", state: "failed" };
    case "cancelled":
      return { label: "Stopped", state: "cancelled" };
    case "completed":
      return { label: "Completed", state: "done" };
    default:
      return { label: "Working", state: "running" };
  }
}

function StepAttemptLabel({ step }: { step: ActivityStep }) {
  const attempts = stepAttemptHistory(step);
  const showHistory = attempts.length > 1 || step.attempt > 1;
  if (!showHistory) return null;
  const history = attempts.length > 0 ? attempts.map((attempt) => attemptStateLabel(attempt)).join(" → ") : "";
  const label = attempts.length > 1 ? `${attempts.length} attempts` : `attempt ${Math.max(step.attempt, 1)}`;
  return (
    <span
      className="run-activity-retry"
      title={history ? `Attempts: ${history}` : label}
      aria-label={history ? `${label}: ${history}` : label}
    >
      {label}
      {history ? ` · ${history}` : ""}
    </span>
  );
}

function ActivitySteps({
  activity,
  now,
  bound,
  showEarlier,
  onShowEarlier,
}: {
  activity: RunActivity;
  now: number;
  bound: number;
  showEarlier: boolean;
  onShowEarlier: () => void;
}) {
  const { steps, hiddenCount } = visibleActivitySteps(activity, { bound, showEarlier });
  if (activity.steps.length === 0) {
    if (activity.reasoningText) return null;
    const fallback = fallbackStepForPhase(activity);
    return (
      <ul className="run-activity-steps">
        <li className={cx("run-activity-step", `state-${fallback.state}`)}>
          <StepIcon state={fallback.state} />
          <span className="run-activity-step-label">{fallback.label}</span>
          {activity.approvals.length === 0 && activity.phase === "working" ? (
            <span className="run-activity-step-state">running</span>
          ) : null}
        </li>
      </ul>
    );
  }
  const grouped = groupActivitySteps(steps, now);
  return (
    <>
      {hiddenCount > 0 && !showEarlier ? (
        <Button type="button" variant="ghost" size="sm" className="run-activity-earlier" onClick={onShowEarlier}>
          Show {hiddenCount} earlier step{hiddenCount === 1 ? "" : "s"}
        </Button>
      ) : null}
      <ul className="run-activity-steps">
        {grouped.map(({ step, count, durationMs, rawToolName }) => {
          const iconState = step.state === "running" && !step.started ? "pending" : step.state;
          const sim = step.simulated || (activity.mode === "draft" && step.kind === "tool");
          return (
            <li key={step.id} className={cx("run-activity-step", `state-${step.state}`)}>
              <StepIcon state={iconState} />
              <span className="run-activity-step-label">{step.label}</span>
              {count > 1 ? <span className="run-activity-step-count">×{count}</span> : null}
              {rawToolName && rawToolName.toLowerCase() !== step.label.toLowerCase() ? (
                <span className="run-activity-step-tool">{rawToolName}</span>
              ) : null}
              <StepAttemptLabel step={step} />
              {sim ? <span className="run-activity-sim">simulated</span> : null}
              <span className="run-activity-step-state">{stepStateLabel(step)}</span>
              {durationMs !== undefined ? (
                <span className="run-activity-step-duration">{formatDuration(durationMs)}</span>
              ) : null}
              {step.error ? <span className="run-activity-step-error">{step.error}</span> : null}
            </li>
          );
        })}
      </ul>
    </>
  );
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

function ApprovalCard({
  approval,
  canDecide,
  busy,
  error,
  onDecide,
  now,
}: {
  approval: ApprovalView;
  canDecide: boolean;
  busy: boolean;
  error: string | null;
  onDecide: (requestId: string, approved: boolean) => void;
  now: number;
}) {
  const expiresAt = approval.expiresAt ? Date.parse(approval.expiresAt) : undefined;
  const remaining =
    expiresAt !== undefined && !Number.isNaN(expiresAt) ? expiresAt - now : undefined;
  const expired = remaining !== undefined && remaining <= 0;
  const eligible = canDecide && approval.canDecide && !expired;
  const hint = expired
    ? "This request is no longer pending."
    : !eligible
      ? approvalHint(approval)
      : null;
  return (
    <li
      className={cx("run-approval", expired && "is-expired")}
      aria-label={`Approval: ${approval.toolName ?? "action"}`}
    >
      <div className="run-approval-main">
        <span className="run-approval-title">
          {approval.toolName ? (
            <>
              <span className="run-approval-verb">Approve</span> {approval.toolName}
            </>
          ) : (
            "Approval requested"
          )}
        </span>
        {approval.summary ? <span className="run-approval-summary">{approval.summary}</span> : null}
        {expired ? (
          <span className="run-approval-expiry">Expired</span>
        ) : remaining !== undefined ? (
          <span className="run-approval-expiry">Expires in {formatDuration(remaining)}</span>
        ) : null}
        {hint ? <span className="run-approval-hint">{hint}</span> : null}
      </div>
      {eligible ? (
        <div className="run-approval-actions">
          <Button
            type="button"
            size="sm"
            variant="default"
            disabled={busy}
            onClick={() => onDecide(approval.requestId, true)}
          >
            {busy ? "Sending…" : "Approve once"}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => onDecide(approval.requestId, false)}
          >
            Deny
          </Button>
        </div>
      ) : null}
      {error ? <span className="run-approval-error" role="alert">{error}</span> : null}
    </li>
  );
}

function ActivityApprovals({
  approvals,
  canDecide,
  onDecide,
  decidingRequestIds,
  decidingRequestId,
  decideError,
  now,
}: {
  approvals: readonly ApprovalView[];
  canDecide: boolean;
  onDecide: (requestId: string, approved: boolean) => void;
  decidingRequestIds?: readonly string[];
  decidingRequestId?: string | null;
  decideError?: string | null;
  now: number;
}) {
  if (approvals.length === 0) return null;
  const busyIds = new Set([...(decidingRequestIds ?? []), ...(decidingRequestId ? [decidingRequestId] : [])]);
  return (
    <ul className="run-approvals" aria-label="Pending approvals">
      {approvals.map((approval) => (
        <ApprovalCard
          key={approval.requestId}
          approval={approval}
          canDecide={canDecide}
          busy={busyIds.has(approval.requestId)}
          error={busyIds.has(approval.requestId) || busyIds.size === 0 ? decideError ?? null : null}
          onDecide={onDecide}
          now={now}
        />
      ))}
    </ul>
  );
}

function useAnnouncement(activity: RunActivity): string {
  const [announcement, setAnnouncement] = useState("");
  const announcedRef = useRef("");
  useEffect(() => {
    const approvals = activity.approvals.length;
    const message =
      activity.runStatus === "handoff"
        ? "Run handed off."
        : activity.phase === "waiting"
          ? approvals > 0
            ? approvals === 1
              ? "Waiting for approval."
              : `Waiting for ${approvals} approvals.`
            : "Waiting."
          : activity.phase === "failed"
            ? "Run failed."
            : activity.phase === "cancelled"
              ? "Run stopped."
              : activity.phase === "completed"
                ? "Run completed."
                : activity.retrying
                  ? "Retrying."
                  : activity.phase === "paused"
                    ? "Run paused."
                    : "";
    const key = `${activity.phase}:${approvals}:${activity.runStatus ?? ""}:${activity.retrying?.attempt ?? ""}`;
    if (!message || announcedRef.current === key) return;
    announcedRef.current = key;
    setAnnouncement(message);
  }, [activity.phase, activity.approvals.length, activity.runStatus, activity.retrying?.attempt, activity.hasErrors]);
  return announcement;
}

export interface ActivityTraceProps {
  activity: RunActivity;
  /** Delay the detailed rail so fast text-only replies stay uncluttered. */
  deferUntilMs?: number | undefined;
  canDecide: boolean;
  onDecide: (requestId: string, approved: boolean) => void;
  decidingRequestIds?: readonly string[] | undefined;
  decidingRequestId?: string | null | undefined;
  decideError?: string | null | undefined;
  canInspect?: boolean | undefined;
  onInspectRun?: (() => void) | undefined;
  startedAtMs?: number | undefined;
  onReload?: (() => void) | undefined;
}

/**
 * Compact execution block above the assistant reply. Chat, the inspect drawer
 * and Activity read the same RunActivity; this component owns no label or
 * timing rules of its own.
 */
export function ActivityTrace({
  activity,
  deferUntilMs = 0,
  canDecide,
  onDecide,
  decidingRequestIds,
  decidingRequestId,
  decideError,
  canInspect = false,
  onInspectRun,
  startedAtMs,
  onReload,
}: ActivityTraceProps) {
  const active = !isActivityTerminal(activity) && isActivePhase(activity.phase);
  const now = useNow(active);
  const runId = activity.scope.runId;
  const [expanded, setExpanded] = useState<boolean | null>(() => readExpansion(runId, activity.scope));
  const [showEarlier, setShowEarlier] = useState(false);
  const announcement = useAnnouncement(activity);

  useEffect(() => {
    setExpanded(readExpansion(runId, activity.scope));
    setShowEarlier(false);
    // Scope fields are stable for a run; refresh when the run changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId]);

  const disclosure = evaluateActivityDisclosure(activity, {
    deferUntilMs,
    now,
    startedAtMs,
  });
  const headline = activityHeadline(activity);
  const elapsed = elapsedForActivity(activity, now, startedAtMs);
  const open = expanded ?? disclosure.defaultExpanded;
  const simulated = simulatedLabel(activity) || activity.steps.some((step) => step.simulated);
  const approvals = activity.approvals;
  const bodyId = `run-activity-steps-${runId}`;

  if (disclosure.kind === "hidden") return null;

  const toggle = () => {
    const next = !open;
    setExpanded(next);
    storeExpansion(runId, activity.scope, next);
  };

  return (
    <section
      className={cx("run-activity", `phase-${activity.phase}`, open ? "is-open" : "is-collapsed")}
      aria-label="Run activity"
      data-run-id={runId}
    >
      <div className="sr-only" aria-live="polite">{announcement}</div>
      <div className="run-activity-head">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="run-activity-toggle"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={toggle}
        >
          <Icon name="ChevronRight" size={13} className="run-activity-chevron" aria-hidden="true" />
          <span className="run-activity-summary-text">
            <span className={cx("run-activity-title", `tone-${headline.tone}`)}>{headline.title}</span>
            {elapsed !== undefined ? <span className="run-activity-elapsed">{formatDuration(elapsed)}</span> : null}
          </span>
        </Button>
        <div className="run-activity-actions">
          {simulated ? <span className="run-activity-sim">Simulated</span> : null}
          {canInspect && onInspectRun ? (
            <Button type="button" variant="ghost" size="sm" className="run-activity-inspect" onClick={onInspectRun}>
              Inspect run <Icon name="ExternalLink" size={11} aria-hidden="true" />
            </Button>
          ) : null}
        </div>
      </div>
      {open ? (
        <div className="run-activity-body" id={bodyId}>
          {activity.reasoningText ? (
            <div className="run-activity-thinking">{activity.reasoningText}</div>
          ) : null}
          <ActivitySteps
            activity={activity}
            now={now}
            bound={disclosure.bound}
            showEarlier={showEarlier}
            onShowEarlier={() => setShowEarlier(true)}
          />
          <ActivityApprovals
            approvals={approvals}
            canDecide={canDecide}
            onDecide={onDecide}
            decidingRequestIds={decidingRequestIds}
            decidingRequestId={decidingRequestId}
            decideError={decideError}
            now={now}
          />
          {activity.phase === "waiting" && approvals.length === 0 ? (
            <div className="run-activity-wait">
              <span>{activity.hasErrors ? "Waiting." : "Waiting for the server."}</span>
              {onReload ? (
                <Button type="button" size="sm" variant="ghost" onClick={onReload}>
                  Refresh
                </Button>
              ) : null}
            </div>
          ) : null}
          {activity.retrying ? (
            <div className="run-activity-wait">
              <span>
                Retrying{activity.retrying.attempt > 1 ? ` (attempt ${activity.retrying.attempt})` : ""}
                {activity.retrying.delayMs !== undefined
                  ? ` in ${formatDuration(activity.retrying.delayMs)}`
                  : ""}
              </span>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

export interface HistoricalActivityTraceProps {
  runId: string;
  mode: RunActivityMode;
  summary?: ActivitySummary | null;
  scope?: Partial<RunScope>;
  canDecide?: boolean;
  onDecide?: (runId: string, requestId: string, approved: boolean) => Promise<void> | void;
  decidingRequestIds?: readonly string[];
  decideError?: string | null;
}

/**
 * Completed-history activity block. Uses the compact transcript summary until
 * the reader expands it, then lazy-loads the allowlisted detail by run ID.
 */
export function HistoricalActivityTrace({
  runId,
  mode,
  summary,
  scope,
  canDecide = false,
  onDecide,
  decidingRequestIds,
  decideError,
}: HistoricalActivityTraceProps) {
  const now = Date.now();
  const [expanded, setExpanded] = useState<boolean | null>(() => readExpansion(runId, scope));
  const [showEarlier, setShowEarlier] = useState(false);
  const summaryActivity = useMemo(
    () => activityFromSummary(runId, mode, summary, scope),
    // Scope fields are primitive pieces of the run identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      runId,
      mode,
      scope?.installation,
      scope?.workspace,
      scope?.project,
      scope?.environment,
      scope?.viewer,
      summary?.stepCount,
      summary?.durationMs,
      summary?.status,
      summary?.hasErrors,
    ],
  );
  const disclosure = summary
    ? evaluateActivityDisclosure(summaryActivity, { now, deferUntilMs: 0 })
    : null;
  const hidden = Boolean(disclosure && disclosure.kind === "hidden");
  const open = expanded ?? false;
  const { detail, loading, reload } = useRunDetail(runId, {
    enabled: !hidden && open,
    mode,
    scope,
    includeDeltas: false,
  });
  useEffect(() => {
    setExpanded(readExpansion(runId, scope));
    setShowEarlier(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId]);

  if (hidden) return null;

  const headerActivity =
    summary !== undefined && summary !== null
      ? summaryActivity
      : detail?.source === "replay"
        ? detail.activity
        : null;
  const headline = headerActivity ? activityHeadline(headerActivity) : { title: "Activity", tone: "neutral" as const };
  const elapsed = headerActivity ? elapsedForActivity(headerActivity, now) : undefined;
  const simulated =
    mode === "draft" ||
    Boolean(detail?.source === "replay" && detail.activity.steps.some((step) => step.simulated));
  const bodyId = `run-activity-detail-${runId}`;
  const toggle = () => {
    const next = !open;
    setExpanded(next);
    storeExpansion(runId, scope, next);
  };
  const detailActivity = detail?.source === "replay" ? detail.activity : null;
  const reloadDetail = () => {
    if (detail?.source === "unavailable") reload();
  };
  const decide = (requestId: string, approved: boolean) => {
    if (!onDecide) return;
    void Promise.resolve(onDecide(runId, requestId, approved)).finally(() => reload());
  };

  return (
    <section
      className={cx(
        "run-activity",
        "is-historical",
        headerActivity ? `phase-${headerActivity.phase}` : "phase-completed",
        open ? "is-open" : "is-collapsed",
      )}
      aria-label="Run activity summary"
      data-run-id={runId}
    >
      <div className="run-activity-head">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="run-activity-toggle"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={toggle}
        >
          <Icon name="ChevronRight" size={13} className="run-activity-chevron" aria-hidden="true" />
          <span className="run-activity-summary-text">
            <span className={cx("run-activity-title", `tone-${headline.tone}`)}>{headline.title}</span>
            {elapsed !== undefined ? <span className="run-activity-elapsed">{formatDuration(elapsed)}</span> : null}
          </span>
        </Button>
        <div className="run-activity-actions">
          {simulated ? <span className="run-activity-sim">Simulated</span> : null}
        </div>
      </div>
      {open ? (
        <div className="run-activity-body" id={bodyId}>
          {loading || !detail ? (
            <div className="run-activity-wait" role="status">
              Loading run details…
            </div>
          ) : detail.source === "unavailable" ? (
            <div className="run-activity-wait" role="status">
              <span>
                {detail.unavailableReason === "offline"
                  ? "Activity unavailable while offline."
                  : detail.unavailableReason === "forbidden"
                    ? "You do not have access to this activity."
                    : detail.unavailableReason === "unsupported"
                      ? "Activity unavailable on this server."
                      : "Activity unavailable."}
              </span>
              <Button type="button" size="sm" variant="ghost" onClick={reloadDetail}>
                Retry
              </Button>
            </div>
          ) : detailActivity ? (
            <>
              {detailActivity.reasoningText ? (
                <div className="run-activity-thinking">{detailActivity.reasoningText}</div>
              ) : null}
              <ActivitySteps
                activity={detailActivity}
                now={now}
                bound={disclosure?.bound ?? 8}
                showEarlier={showEarlier}
                onShowEarlier={() => setShowEarlier(true)}
              />
              <ActivityApprovals
                approvals={detailActivity.approvals}
                canDecide={canDecide && Boolean(onDecide)}
                onDecide={decide}
                decidingRequestIds={decidingRequestIds}
                decideError={decideError}
                now={now}
              />
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

export function ActivityNoticeBanner({
  notice,
  onRetry,
  retryLabel = "Reconnect",
}: {
  notice: ActivityNotice | Pick<ActivityNotice, "message" | "tone">;
  onRetry?: (() => void) | undefined;
  retryLabel?: string;
}) {
  return (
    <Notice
      tone={notice.tone === "danger" ? "error" : notice.tone === "warning" ? "warning" : "info"}
      className={cx("run-activity-notice", `tone-${notice.tone}`)}
      role={notice.tone === "danger" ? "alert" : "status"}
    >
      <span>{notice.message}</span>
      {onRetry ? (
        <Button type="button" size="sm" variant="outline" onClick={onRetry}>
          {retryLabel}
        </Button>
      ) : null}
    </Notice>
  );
}

/** Exposed for tests and future debug surfaces without duplicating logic. */
export function runActivityElapsed(activity: RunActivity, now: number, startedAtMs?: number): number | undefined {
  return elapsedForActivity(activity, now, startedAtMs);
}

/** Exposed for tests: whether a detail state carries renderable steps. */
export function hasRenderableDetail(detail: RunDetailState | null): boolean {
  return Boolean(detail && detail.source === "replay");
}
