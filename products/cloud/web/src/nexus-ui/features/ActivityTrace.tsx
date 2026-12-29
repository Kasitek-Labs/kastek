import { useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@kasitek-labs/ui/badge";
import { Button } from "@kasitek-labs/ui/button";
import { ExecutionActivity, ToolApproval } from "@kasitek-labs/ui/chat";
import { Notice } from "@kasitek-labs/ui/feedback";
import { Icon } from "@kasitek-labs/ui/icons";
import { cn as cx } from "@kasitek-labs/ui/utils";
import {
  activityFromSummary,
  activityHeadline,
  elapsedSince,
  evaluateActivityDisclosure,
  formatDuration,
  isActivePhase,
  isActivityTerminal,
  type ActivityNotice,
  type ActivitySummary,
  type RunActivity,
  type RunActivityMode,
  type RunScope,
} from "../runActivity";
import { useRunDetail, type RunDetailState } from "../runDetail";
import {
  runActivityToExecutionProps,
  type RunActivityApprovalItem,
} from "./chatAdapters";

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

function renderApprovals(approvals: RunActivityApprovalItem[]) {
  if (approvals.length === 0) return undefined;
  return (
    <div className="nexus-activity-approvals" role="list" aria-label="Pending approvals">
      {approvals.map((item) => (
        <div key={item.error ? `${item.requestId}:retry:${item.error}` : item.requestId} role="listitem">
          <ToolApproval
            {...item.props}
            {...(item.error ? { context: <span role="alert">{item.error}</span> } : {})}
          />
        </div>
      ))}
    </div>
  );
}

function summaryHeadlineLabel(title: string, elapsedMs: number | undefined): string {
  if (elapsedMs === undefined) return title;
  const formatted = formatDuration(elapsedMs);
  return formatted ? `${title} · ${formatted}` : title;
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
 * and Activity read the same RunActivity; this component delegates rendering to
 * `@kasitek-labs/ui/chat` (`ExecutionActivity` + `ToolApproval`) without raw
 * tool payloads.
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
  const open = expanded ?? disclosure.defaultExpanded;

  const execution = useMemo(
    () =>
      runActivityToExecutionProps(activity, {
        now,
        startedAtMs,
        bound: disclosure.bound,
        showEarlier,
        canDecide,
        decidingRequestIds,
        decidingRequestId,
        decideError,
        onDecide,
      }),
    [
      activity,
      now,
      startedAtMs,
      disclosure.bound,
      showEarlier,
      canDecide,
      decidingRequestIds,
      decidingRequestId,
      decideError,
      onDecide,
    ],
  );

  if (disclosure.kind === "hidden") return null;

  const handleOpenChange = (next: boolean) => {
    setExpanded(next);
    storeExpansion(runId, activity.scope, next);
  };

  const showActions = execution.simulated || (canInspect && Boolean(onInspectRun));
  const actions = showActions ? (
    <>
      {execution.simulated ? <Badge>Simulated</Badge> : null}
      {canInspect && onInspectRun ? (
        <Button type="button" variant="ghost" size="sm" onClick={onInspectRun}>
          Inspect run <Icon name="ExternalLink" size={11} aria-hidden="true" />
        </Button>
      ) : null}
    </>
  ) : undefined;

  const showEarlierButton =
    execution.hiddenGroupCount > 0 && !showEarlier ? (
      <Button type="button" variant="ghost" size="sm" onClick={() => setShowEarlier(true)}>
        Show {execution.hiddenGroupCount} earlier group{execution.hiddenGroupCount === 1 ? "" : "s"}
      </Button>
    ) : null;

  const waitingNotice =
    activity.phase === "waiting" && activity.approvals.length === 0 ? (
      <div className="nexus-activity-wait">
        <span>{activity.hasErrors ? "Waiting." : "Waiting for the server."}</span>
        {onReload ? (
          <Button type="button" size="sm" variant="ghost" onClick={onReload}>
            Refresh
          </Button>
        ) : null}
      </div>
    ) : null;

  const retryingNotice = activity.retrying ? (
    <div className="nexus-activity-wait">
      <span>
        Retrying{activity.retrying.attempt > 1 ? ` (attempt ${activity.retrying.attempt})` : ""}
        {activity.retrying.delayMs !== undefined
          ? ` in ${formatDuration(activity.retrying.delayMs)}`
          : ""}
      </span>
    </div>
  ) : null;

  const summaryContent =
    showEarlierButton || waitingNotice || retryingNotice ? (
      <>
        {showEarlierButton}
        {waitingNotice}
        {retryingNotice}
      </>
    ) : undefined;

  // When collapsed with no substantive steps (e.g. slow text-only queued/failed run),
  // keep the fallback phase row tucked inside the disclosure summary.
  const displayedSteps =
    !open && activity.steps.length === 0 ? [] : execution.steps;

  return (
    <div
      className={cx("nexus-activity-trace", `phase-${activity.phase}`)}
      data-run-id={runId}
    >
      <div className="sr-only" aria-live="polite">{announcement}</div>
      <ExecutionActivity
        label="Run activity"
        steps={displayedSteps}
        groups={execution.groups.length ? execution.groups : undefined}
        title={active && activity.phase === "waiting" ? headline.title : undefined}
        pinErrors={activity.phase !== "completed"}
        live={active}
        actions={actions}
        open={open}
        onOpenChange={handleOpenChange}
        approval={renderApprovals(execution.approvals)}
        summaryContent={summaryContent}
        completedSummary={() => activity.phase === "completed" ? "Completed" : summaryHeadlineLabel(headline.title, execution.elapsedMs)}
      />
    </div>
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
  const detailActivity = detail?.source === "replay" ? detail.activity : null;
  const simulated =
    mode === "draft" ||
    Boolean(detailActivity?.steps.some((step) => step.simulated));

  const decide = (requestId: string, approved: boolean) => {
    if (!onDecide) return;
    void Promise.resolve(onDecide(runId, requestId, approved)).finally(() => reload());
  };

  const execution = detailActivity
    ? runActivityToExecutionProps(detailActivity, {
        now,
        bound: disclosure?.bound ?? 8,
        showEarlier,
        canDecide: canDecide && Boolean(onDecide),
        decidingRequestIds,
        decideError,
        onDecide: decide,
      })
    : null;

  const handleOpenChange = (next: boolean) => {
    setExpanded(next);
    storeExpansion(runId, scope, next);
  };

  const reloadDetail = () => {
    if (detail?.source === "unavailable") reload();
  };

  const actions = simulated ? <Badge>Simulated</Badge> : undefined;

  const summaryContent =
    open && !loading && detail?.source === "unavailable" ? (
      <Notice tone="warning" role="status" className="nexus-activity-wait">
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
      </Notice>
    ) : execution && execution.hiddenGroupCount > 0 && !showEarlier ? (
      <Button type="button" variant="ghost" size="sm" onClick={() => setShowEarlier(true)}>
        Show {execution.hiddenGroupCount} earlier group{execution.hiddenGroupCount === 1 ? "" : "s"}
      </Button>
    ) : undefined;

  return (
    <div
      className={cx(
        "nexus-activity-trace",
        "is-historical",
        headerActivity ? `phase-${headerActivity.phase}` : "phase-completed",
      )}
      data-run-id={runId}
    >
      <ExecutionActivity
        label="Run activity summary"
        steps={open && execution ? execution.steps : []}
        groups={open && execution ? execution.groups : undefined}
        pinErrors={headerActivity?.phase !== "completed"}
        actions={actions}
        open={open}
        onOpenChange={handleOpenChange}
        loading={open && (loading || !detail)}
        loadingText="Loading run details…"
        summaryContent={summaryContent}
        approval={open && execution ? renderApprovals(execution.approvals) : undefined}
        completedSummary={() => headerActivity?.phase === "completed" ? "Completed" : summaryHeadlineLabel(headline.title, elapsed)}
      />
    </div>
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
      className={cx("nexus-activity-notice", `tone-${notice.tone}`)}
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
