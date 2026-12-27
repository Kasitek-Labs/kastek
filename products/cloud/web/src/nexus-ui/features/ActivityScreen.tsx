import { contextBudgets } from "../contextBudgets";
import { useEffect, useMemo, useState } from "react";
import { Badge } from "@kasitek-labs/ui/badge";
import { Button } from "@kasitek-labs/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@kasitek-labs/ui/card";
import { CodeBlock } from "@kasitek-labs/ui/code";
import {
  DescriptionList,
  DescriptionListItem,
} from "@kasitek-labs/ui/description-list";
import { Disclosure } from "@kasitek-labs/ui/disclosure";
import { EmptyState, Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Icon } from "@kasitek-labs/ui/icons";
import { Input } from "@kasitek-labs/ui/input";
import { PageHeader, PageHeaderActions, PageHeaderContent, PageHeaderTitle } from "@kasitek-labs/ui/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@kasitek-labs/ui/table";
import { cn as cx } from "@kasitek-labs/ui/utils";
import { useAgentsUi } from "../context";
import { apiV1, errorMessage, notifyUnauthorized } from "../api";
import { openConsoleStream } from "../stream";
import type { RunFixture, RunStepFixture } from "../types";
import { useProviderConnectionNames } from "../providerConnections";
import { ModelBindingSummary } from "./ModelBindingPicker";

function readSessionFilter(key: string, fallback: string): string {
  try {
    return window.sessionStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

function saveSessionFilter(key: string, value: string) {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // Session storage is an enhancement only.
  }
}

function ActivityOperationsTabs({ active }: { active: "runs" | "operations" }) {
  const { navigate } = useAgentsUi();
  return (
    <div className="subtabs" role="navigation" aria-label="Activity sections">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className={cx("pill-filter", active === "runs" && "active")}
        aria-current={active === "runs" ? "page" : undefined}
        onClick={() => navigate("/activity")}
      >
        Runs
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className={cx("pill-filter", active === "operations" && "active")}
        aria-current={active === "operations" ? "page" : undefined}
        onClick={() => navigate("/operations")}
      >
        Operations
      </Button>
    </div>
  );
}

export function ActivityScreen() {
  const { runs, allAgents, navigate, fixtureMode } = useAgentsUi();
  const [statusFilter, setStatusFilter] = useState<"all" | "failed" | "completed">(
    () => readSessionFilter("kasitek-activity-status", "all") as "all" | "failed" | "completed",
  );
  const [agentFilter, setAgentFilter] = useState(() => readSessionFilter("kasitek-activity-agent", "all"));

  const updateStatusFilter = (value: "all" | "failed" | "completed") => {
    setStatusFilter(value);
    saveSessionFilter("kasitek-activity-status", value);
  };
  const updateAgentFilter = (value: string) => {
    setAgentFilter(value);
    saveSessionFilter("kasitek-activity-agent", value);
  };

  const agentsWithRuns = useMemo(
    () =>
      allAgents.filter((agent) => runs.some((run) => run.agentId === agent.id)),
    [allAgents, runs],
  );

  const filtered = useMemo(
    () =>
      runs.filter((run) => {
        if (statusFilter !== "all" && run.status !== statusFilter) return false;
        if (agentFilter !== "all" && run.agentId !== agentFilter) return false;
        return true;
      }),
    [agentFilter, runs, statusFilter],
  );

  const failedCount = runs.filter((run) => run.status === "failed").length;
  const completedCount = runs.filter((run) => run.status === "completed").length;

  return (
    <>
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>Activity</PageHeaderTitle>
        </PageHeaderContent>
      </PageHeader>

      <ActivityOperationsTabs active="runs" />

      {fixtureMode === "empty" || runs.length === 0 ? (
        <EmptyState
          icon={<Icon name="Activity" size={20} />}
          title="No runs yet"
          description="Run traces appear here."
          actions={
            <Button type="button" onClick={() => navigate("/agents")}>
              Open Agents
            </Button>
          }
        />
      ) : (
        <>
          <div className="filters-bar">
            <div className="subtabs" style={{ marginBottom: 0 }} aria-label="Filter runs by status">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className={cx("pill-filter", statusFilter === "all" && "active")}
                onClick={() => updateStatusFilter("all")}
              >
                All <span className="faint">{runs.length}</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className={cx("pill-filter", statusFilter === "failed" && "active")}
                onClick={() => updateStatusFilter("failed")}
              >
                Failed <span className="faint">{failedCount}</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className={cx("pill-filter", statusFilter === "completed" && "active")}
                onClick={() => updateStatusFilter("completed")}
              >
                Completed <span className="faint">{completedCount}</span>
              </Button>
            </div>
            <Select value={agentFilter} onValueChange={updateAgentFilter}>
              <SelectTrigger className="select-input" aria-label="Filter runs by agent">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All agents</SelectItem>
                {agentsWithRuns.map((agent) => (
                  <SelectItem key={agent.id} value={agent.id}>
                    {agent.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {failedCount > 0 ? (
            <Notice tone="warning" style={{ marginBottom: 14 }}>
              <strong>
                {failedCount} failed run{failedCount === 1 ? "" : "s"}
              </strong>
            </Notice>
          ) : null}

          {filtered.length === 0 ? (
            <EmptyState
              icon={<Icon name="Activity" size={20} />}
              title="No runs match these filters"
              description="Try another filter."
              actions={
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    updateStatusFilter("all");
                    updateAgentFilter("all");
                  }}
                >
                  Clear filters
                </Button>
              }
            />
          ) : (
            <div className="table-wrap">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Run</TableHead>
                    <TableHead className="hide-mobile">Agent</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="hide-mobile">Model</TableHead>
                    <TableHead className="hide-mobile">Started</TableHead>
                    <TableHead className="hide-mobile">Duration</TableHead>
                    <TableHead className="hide-mobile" aria-label="Inspect" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((run) => {
                    const agent = allAgents.find((item) => item.id === run.agentId);
                    return (
                      <TableRow key={run.id} className="clickable" onClick={() => navigate(`/activity/${run.id}`)}>
                        <TableCell>
                          <div className="cell-title">{run.title}</div>
                          <div className="cell-sub mono">{run.id}</div>
                        </TableCell>
                        <TableCell className="hide-mobile">
                          <div>{agent?.name ?? "Unknown agent"}</div>
                          <div className="cell-sub">{agent?.project ?? "Ungrouped"}</div>
                        </TableCell>
                        <TableCell>
                          <StatusPill
                            status={run.status === "failed" ? "failed" : "completed"}
                            tone={run.status === "failed" ? "danger" : "success"}
                            label={run.status === "failed" ? "Failed" : "Completed"}
                          />
                        </TableCell>
                        <TableCell className="hide-mobile">
                          <span className="mono cell-sub">
                            {run.model ?? (agent?.liveVersion ? agent?.liveModel : agent?.model) ?? "—"}
                          </span>
                        </TableCell>
                        <TableCell className="hide-mobile">{run.startedAt}</TableCell>
                        <TableCell className="hide-mobile mono">{run.duration}</TableCell>
                        <TableCell className="hide-mobile" style={{ textAlign: "right" }}>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={(event) => {
                              event.stopPropagation();
                              navigate(`/activity/${run.id}`);
                            }}
                          >
                            Inspect <Icon name="ChevronRight" size={14} />
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </>
      )}
    </>
  );
}

function stepBadge(step: RunStepFixture) {
  if (step.status === "failed") return <StatusPill status="failed" tone="danger" label="Failed" />;
  if (step.status === "completed" && step.kind === "approval") return <StatusPill status="approved" tone="warning" label="Approved" />;
  if (step.status === "completed") return <StatusPill status="completed" tone="success" label="Completed" />;
  if (step.status === "waiting") return <StatusPill status="waiting" tone="warning" label="Waiting" />;
  return <StatusPill status="skipped" tone="neutral" label="Skipped" />;
}

function stepIcon(step: RunStepFixture) {
  if (step.status === "failed") return <Icon name="X" size={13} />;
  if (step.status === "completed" && step.kind === "approval") return <Icon name="ShieldCheck" size={13} />;
  if (step.status === "completed") return <Icon name="Check" size={13} />;
  if (step.kind === "wait") return <Icon name="Clock3" size={13} />;
  return <Icon name="CircleDashed" size={13} />;
}

export function RunInspector({ runId }: { runId: string }) {
  const { runs, allAgents, allApplications, navigate, pushToast, runtimeMode, refresh } = useAgentsUi();
  const connectionInfo = useProviderConnectionNames(runtimeMode);
  const [retryQueued, setRetryQueued] = useState(false);
  const [streamState, setStreamState] = useState<"idle" | "connecting" | "open" | "reconnecting" | "closed">("idle");
  const runStatus = runs.find(item => item.id === runId)?.status;
  const [runDiagnostics, setRunDiagnostics] = useState<{
    model?: string;
    connectionId?: string | null;
    presetId?: string;
    credentialVersion?: number | null;
    budgets?: string[];
    failureCategory?: string | null;
  }>({});

  useEffect(() => {
    setRunDiagnostics({});
    if (runtimeMode !== "live") return;
    const controller = new AbortController();
    let active = true;
    void apiV1<{ events?: Array<Record<string, unknown>> }>(
      "GET",
      `/v1/runs/${encodeURIComponent(runId)}/events`,
      undefined,
      { signal: controller.signal },
    )
      .then((payload) => {
        if (!active) return;
        const events = payload.events ?? [];
        const resolved = events.find((event) => String(event.type ?? "") === "provider.resolved");
        const resolvedData =
          resolved && resolved.data && typeof resolved.data === "object" && !Array.isArray(resolved.data)
            ? (resolved.data as Record<string, unknown>)
            : {};
        const failed = [...events].reverse().find((event) => String(event.type ?? "") === "run.failed");
        const failedData =
          failed && failed.data && typeof failed.data === "object" && !Array.isArray(failed.data)
            ? (failed.data as Record<string, unknown>)
            : {};
        const next: typeof runDiagnostics = { budgets: contextBudgets(events) };
        if (typeof resolvedData.model === "string") next.model = resolvedData.model;
        if (typeof resolvedData.connectionId === "string" || resolvedData.connectionId === null) {
          next.connectionId = (resolvedData.connectionId as string | null) ?? null;
        }
        if (typeof resolvedData.presetId === "string") next.presetId = resolvedData.presetId;
        if (typeof resolvedData.credentialVersion === "number") next.credentialVersion = resolvedData.credentialVersion;
        if (typeof failedData.failureCategory === "string") next.failureCategory = failedData.failureCategory;
        setRunDiagnostics(next);
      })
      .catch(() => undefined);
    return () => {
      active = false;
      controller.abort();
    };
  }, [runId, runtimeMode, runStatus]);

  useEffect(() => {
    if (runtimeMode !== "live") return;
    const controller = new AbortController();
    let refreshTimer: number | null = null;
    const handle = openConsoleStream({
      url: `/ui/run-timelines/${encodeURIComponent(runId)}/stream`,
      signal: controller.signal,
      maxRetries: 3,
      baseDelayMs: 800,
      onStateChange: (state) => setStreamState(state),
      onUnauthorized: () => notifyUnauthorized(),
      onEvent: (event) => {
        const type = event.event ?? (event.parsed && typeof event.parsed === "object" ? String((event.parsed as { type?: string }).type ?? "") : "");
        if (/completed|failed|cancelled|terminal/i.test(type)) {
          if (refreshTimer) window.clearTimeout(refreshTimer);
          refreshTimer = window.setTimeout(() => void refresh(), 150);
        }
      },
    });
    return () => {
      controller.abort();
      handle.close();
      if (refreshTimer) window.clearTimeout(refreshTimer);
    };
  }, [refresh, runId, runtimeMode]);

  const run = runs.find((item) => item.id === runId);

  if (!run) {
    return (
      <EmptyState
        icon={<Icon name="Activity" size={20} />}
        title="Run not found"
        description="It may have been removed."
        actions={
          <Button type="button" variant="outline" onClick={() => navigate("/activity")}>
            <Icon name="ArrowLeft" size={15} /> Back to Activity
          </Button>
        }
      />
    );
  }

  const agent = allAgents.find((item) => item.id === run.agentId);
  const blockingApp = allApplications.find(
    (application) =>
      application.credentialStatus !== "connected" && application.usedBy.includes(agent?.name ?? ""),
  );
  const approvalStep = run.steps.find((step) => step.kind === "approval");
  const failedStep = run.steps.find((step) => step.status === "failed");

  const copyDetails = async () => {
    const payload = {
      runId: run.id,
      agent: agent?.name ?? "Unknown agent",
      status: run.status,
      startedAt: run.startedAt,
      duration: run.duration,
      steps: run.steps.map((step) => ({
        label: step.label,
        kind: step.kind,
        status: step.status,
        timing: step.timing,
        detail: step.detail,
        ...(step.redacted ? { redactedToolCall: step.redacted } : {}),
      })),
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      pushToast("Redacted run details copied.");
    } catch {
      pushToast("Clipboard is unavailable in this browser context.", "danger");
    }
  };

  return (
    <>
      <div className="breadcrumbs">
        <Button type="button" variant="ghost" size="sm" onClick={() => navigate("/activity")}>
          Activity
        </Button>
        <Icon name="ChevronRight" size={13} />
        <span className="mono">{run.id}</span>
      </div>
      <PageHeader>
        <PageHeaderContent>
          <div className="row wrap" style={{ gap: 9 }}>
            <PageHeaderTitle>{run.title}</PageHeaderTitle>
            <StatusPill
              status={run.status === "failed" ? "failed" : "completed"}
              tone={run.status === "failed" ? "danger" : "success"}
              label={run.status === "failed" ? "Failed" : "Completed"}
            />
          </div>
          <p className="page-subtitle">
            {run.id} · started {run.startedAt} · {run.duration}
            {agent ? (
              <>
                {" "}·{" "}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="chip-btn"
                  onClick={() => navigate(`/agents/${agent.id}/chat`)}
                >
                  {agent.name}
                </Button>
              </>
            ) : null}
          </p>
        </PageHeaderContent>
        <PageHeaderActions>
          {runtimeMode === "live" ? (
            <StatusPill
              status={streamState}
              tone={streamState === "open" ? "success" : streamState === "reconnecting" ? "warning" : "neutral"}
              label={`Stream: ${streamState === "idle" || streamState === "connecting" ? "connecting" : streamState}`}
            />
          ) : null}
          <Button type="button" variant="outline" onClick={copyDetails}>
            <Icon name="Copy" size={14} /> Copy details
          </Button>
          <Button type="button" variant="outline" onClick={() => navigate("/activity")}>
            <Icon name="ArrowLeft" size={14} /> Back to Activity
          </Button>
        </PageHeaderActions>
      </PageHeader>

      {run.status === "failed" ? (
        <Notice tone="warning" style={{ marginBottom: 16 }}>
          <strong>
            Failed at “{failedStep?.label ?? "a step"}”.
          </strong>{" "}
          {run.summary}
          {blockingApp ? (
            <>
              {" "}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="chip-btn"
                style={{ marginLeft: 6 }}
                onClick={() => navigate(`/applications/${blockingApp.id}`)}
              >
                Review {blockingApp.name}
              </Button>
            </>
          ) : null}
        </Notice>
      ) : null}

      <div className="split-view">
        <Card className="card card-pad">
          <CardHeader className="card-head">
            <CardTitle className="card-title" role="heading" aria-level={2}>Run timeline</CardTitle>
            <Badge variant="secondary">{run.steps.length} steps</Badge>
          </CardHeader>
          <CardContent>
          {runDiagnostics.budgets?.length ? (
            <Disclosure summary="Context budget" style={{ marginBottom: 12 }}>
              {runDiagnostics.budgets.map((line, index) => <p className="muted" key={index}>{line}</p>)}
            </Disclosure>
          ) : null}
          <ol className="timeline">
            {run.steps.map((step) => {
              const markerClass =
                step.status === "failed"
                  ? "failed"
                  : step.status === "completed" && step.kind === "approval"
                    ? "approval"
                    : step.status === "completed"
                      ? "completed"
                      : "";
              return (
                <li key={step.id} className="timeline-item">
                  <span className={cx("timeline-marker", markerClass)} aria-hidden="true">
                    {stepIcon(step)}
                  </span>
                  <div className="timeline-card">
                    <h4>
                      {step.label}
                      {stepBadge(step)}
                      <span className="muted mono" style={{ marginLeft: "auto", fontWeight: 500 }}>
                        {step.timing}
                      </span>
                    </h4>
                    <p>{step.detail}</p>
                    {step.redacted ? (
                      <div>
                        <div className="cell-sub" style={{ marginTop: 8 }}>
                          Redacted tool call
                        </div>
                        <CodeBlock code={step.redacted} title="Redacted tool call payload" className="code-block" />
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>
          </CardContent>
        </Card>

        <div className="stack">
          <Card className="card card-pad">
            <CardHeader className="card-head">
              <CardTitle className="card-title" role="heading" aria-level={2}>What happened</CardTitle>
              <StatusPill
                status={run.status === "failed" ? "failed" : "completed"}
                tone={run.status === "failed" ? "danger" : "success"}
                label={run.status === "failed" ? "Failed" : "Completed"}
              />
            </CardHeader>
            <CardContent>
            <p style={{ fontSize: 13, color: "var(--kt-muted)" }}>{run.summary}</p>
            <DescriptionList className="kv-list" style={{ marginTop: 14 }}>
              <DescriptionListItem className="kv-row" termClassName="kv-key" detailsClassName="kv-val" term="Agent">
                {agent ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="chip-btn"
                    onClick={() => navigate(`/agents/${agent.id}/chat`)}
                  >
                    {agent.name}
                  </Button>
                ) : (
                  "Unknown agent"
                )}
              </DescriptionListItem>
              <DescriptionListItem className="kv-row" termClassName="kv-key" detailsClassName="kv-val" term="Version">
                {agent?.liveVersion ? `Live v${agent.liveVersion}` : "Draft"}
              </DescriptionListItem>
              <DescriptionListItem className="kv-row" termClassName="kv-key" detailsClassName="kv-val" term="Actual model">
                {run.model || runDiagnostics.model ? (
                  <ModelBindingSummary
                    model={run.model ?? runDiagnostics.model}
                    connectionId={
                      runDiagnostics.connectionId !== undefined
                        ? runDiagnostics.connectionId
                        : run.connectionId
                    }
                    names={connectionInfo.names}
                    fallback="—"
                  />
                ) : runtimeMode === "fixture" ? (
                  <span className="mono">{agent?.model ?? "—"}</span>
                ) : (
                  <span className="muted">Not reported for this run</span>
                )}
              </DescriptionListItem>
              {runDiagnostics.presetId || runDiagnostics.credentialVersion !== undefined ? (
                <DescriptionListItem className="kv-row" termClassName="kv-key" detailsClassName="kv-val" term="Provider">
                  {runDiagnostics.presetId ? <span className="mono">{runDiagnostics.presetId}</span> : null}
                  {runDiagnostics.credentialVersion !== undefined && runDiagnostics.credentialVersion !== null ? (
                    <span className="cell-sub">
                      {runDiagnostics.presetId ? " · " : ""}credential v{runDiagnostics.credentialVersion}
                    </span>
                  ) : null}
                </DescriptionListItem>
              ) : null}
              {runDiagnostics.failureCategory || run.failureCategory ? (
                <DescriptionListItem
                  className="kv-row"
                  termClassName="kv-key"
                  detailsClassName="kv-val mono"
                  term="Failure category"
                >
                  {runDiagnostics.failureCategory ?? run.failureCategory}
                </DescriptionListItem>
              ) : null}
              <DescriptionListItem className="kv-row" termClassName="kv-key" detailsClassName="kv-val mono" term="Run ID">
                {run.id}
              </DescriptionListItem>
              <DescriptionListItem className="kv-row" termClassName="kv-key" detailsClassName="kv-val" term="Started">
                {run.startedAt}
              </DescriptionListItem>
              <DescriptionListItem className="kv-row" termClassName="kv-key" detailsClassName="kv-val mono" term="Duration">
                {run.duration}
              </DescriptionListItem>
            </DescriptionList>
            </CardContent>
          </Card>

          {approvalStep ? (
            <Card className="card card-pad">
              <CardHeader className="card-head" style={{ marginBottom: 8 }}>
                <CardTitle className="card-title" role="heading" aria-level={2}>Approval wait</CardTitle>
                <StatusPill status="waiting" tone="warning" label={<><Icon name="Clock3" size={11} /> {approvalStep.timing}</>} />
              </CardHeader>
              <CardContent>
                <p style={{ fontSize: 12.5, color: "var(--kt-muted)" }}>{approvalStep.detail}</p>
                <div style={{ marginTop: 10 }}>
                  <Button type="button" size="sm" variant="outline" onClick={() => navigate("/approvals")}>
                    <Icon name="ShieldCheck" size={14} /> Open Approvals
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : null}

          {run.status === "failed" && runtimeMode === "live" ? (
            <Card className="card card-pad">
              <CardHeader><CardTitle className="card-title" role="heading" aria-level={2}>Recovery</CardTitle></CardHeader>
              <CardContent>
              <div className="row wrap">
                <Button type="button" variant="outline" onClick={() => navigate("/approvals")}>
                  <Icon name="ShieldCheck" size={14} /> Open Approvals
                </Button>
                <Button type="button" variant="outline" onClick={() => navigate(`/agents/${run.agentId}/chat`)}>
                  <Icon name="Play" size={14} /> Test in Playground
                </Button>
                <Button type="button" variant="ghost" onClick={() => navigate("/operations")}>
                  Operations
                </Button>
              </div>
              </CardContent>
            </Card>
          ) : run.status === "failed" ? (
            <Card className="card card-pad">
              <CardHeader><CardTitle className="card-title" role="heading" aria-level={2}>Recovery</CardTitle></CardHeader>
              <CardContent>
              {blockingApp ? (
                <Notice tone="error" style={{ marginBottom: 12 }}>
                  <strong>{blockingApp.name} credential expired.</strong> Reconnect to retry.
                </Notice>
              ) : (
                <Notice tone="success" style={{ marginBottom: 12 }}>
                  <strong>Connection ready.</strong>
                </Notice>
              )}
              <div className="row wrap">
                {blockingApp ? (
                  <Button type="button" onClick={() => navigate(`/applications/${blockingApp.id}`)}>
                    <Icon name="Wrench" size={14} /> Review {blockingApp.name}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    disabled={retryQueued}
                    onClick={() => {
                      setRetryQueued(true);
                      pushToast(
                        `${run.id} queued for retry.`,
                      );
                    }}
                  >
                    <Icon name="RefreshCw" size={14} /> {retryQueued ? "Retry queued" : "Retry run"}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => navigate(`/agents/${run.agentId}/chat`)}
                >
                  <Icon name="Play" size={14} /> Test in Playground
                </Button>
              </div>
              </CardContent>
            </Card>
          ) : (
            <Card className="card card-pad">
              <CardHeader><CardTitle className="card-title" role="heading" aria-level={2}>Next steps</CardTitle></CardHeader>
              <CardContent>
              <div className="row wrap">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => navigate(`/agents/${run.agentId}/chat`)}
                >
                  <Icon name="Play" size={14} /> Open Playground
                </Button>
                <Button type="button" variant="ghost" onClick={() => navigate(`/agents/${run.agentId}/activity`)}>
                  Agent activity <Icon name="ExternalLink" size={13} />
                </Button>
              </div>
              </CardContent>
            </Card>
          )}

          <Notice tone="info">
            <strong>Tool arguments are redacted.</strong> Review policy in Settings → Governance.
          </Notice>
        </div>
      </div>
    </>
  );
}

interface DeadJobFixture {
  id: string;
  kind: string;
  attempts: number;
  lastError: string;
  runId: string;
}

const initialDeadJobs: DeadJobFixture[] = [
  {
    id: "job_5521",
    kind: "run.followup_email",
    attempts: 3,
    lastError: "Google Workspace credential expired",
    runId: "run_8492",
  },
];

export function OperationsScreen() {
  const { runtimeMode } = useAgentsUi();
  return runtimeMode === "live" ? <LiveOperationsScreen /> : <FixtureOperationsScreen />;
}

function LiveOperationsScreen() {
  const { navigate, pushToast } = useAgentsUi();
  const [health, setHealth] = useState<Record<string, unknown> | null>(null);
  const [incidents, setIncidents] = useState<Array<Record<string, unknown>>>([]);
  const [deadJobs, setDeadJobs] = useState<Array<Record<string, unknown>>>([]);
  const [error, setError] = useState<string | null>(null);
  const [correlation, setCorrelation] = useState("");
  const [lookupResult, setLookupResult] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    void Promise.allSettled([
      apiV1<{ health?: Record<string, unknown> }>("GET", "/v1/operations/health"),
      apiV1<{ incidents?: Array<Record<string, unknown>> }>("GET", "/v1/operations/incidents"),
      apiV1<{ jobs?: Array<Record<string, unknown>> }>("GET", "/v1/outbox?status=dead"),
    ]).then(([healthResult, incidentsResult, jobsResult]) => {
      if (healthResult.status === "fulfilled") setHealth(healthResult.value.health ?? null);
      if (incidentsResult.status === "fulfilled") setIncidents(incidentsResult.value.incidents ?? []);
      if (jobsResult.status === "fulfilled") setDeadJobs(jobsResult.value.jobs ?? []);
      const failed = [healthResult, incidentsResult, jobsResult].find((entry) => entry.status === "rejected");
      setError(failed && failed.status === "rejected" ? errorMessage(failed.reason) : null);
      setLoading(false);
    });
  };

  useEffect(() => {
    load();
  }, []);

  const lookup = async () => {
    const query = correlation.trim();
    if (!query) {
      pushToast("Enter a run ID, session ID or correlation ID to look up.", "info");
      return;
    }
    try {
      const result = await apiV1<unknown>("GET", `/v1/operations/incidents/lookup?q=${encodeURIComponent(query)}`);
      setLookupResult(result);
      const first = Array.isArray((result as { incidents?: unknown[] })?.incidents)
        ? ((result as { incidents?: Array<Record<string, unknown>> }).incidents ?? [])[0]
        : undefined;
      if (first && typeof first.runId === "string") {
        navigate(`/activity/${first.runId}`);
      }
    } catch (cause) {
      pushToast(errorMessage(cause), "danger");
    }
  };

  const queues = (health?.queues ?? {}) as Record<string, Record<string, unknown>>;
  const agentRuns = queues.agentRuns ?? {};
  const outbox = queues.outbox ?? {};

  return (
    <>
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>Operations</PageHeaderTitle>
        </PageHeaderContent>
        <PageHeaderActions>
          <Button type="button" variant="outline" onClick={() => navigate("/activity")}>Open runs</Button>
          <Button type="button" variant="outline" onClick={load}>Refresh</Button>
        </PageHeaderActions>
      </PageHeader>
      <ActivityOperationsTabs active="operations" />
      {error ? (
        <Notice tone="warning" style={{ marginBottom: 14 }}>
          Operations data could not be fully loaded: {error}
        </Notice>
      ) : null}
      {loading && !health ? (
        <div role="status"><EmptyState title="Loading operations…" /></div>
      ) : (
        <div className="stack">
          <div className="stat-row">
            <div className="stat-card">
              <div className="stat-label">Agent runs</div>
              <div className="stat-value">{String(agentRuns.total ?? 0)}</div>
              <div className="stat-sub">
                {String(agentRuns.running ?? 0)} running · {String(agentRuns.failed ?? 0)} failed
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Outbox queue</div>
              <div className="stat-value">{String(outbox.pending ?? 0)}</div>
              <div className="stat-sub">{String(outbox.dead ?? 0)} dead · {String(outbox.running ?? 0)} running</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Dead jobs</div>
              <div className="stat-value">{deadJobs.length}</div>
              <div className="stat-sub">Requires explicit recovery</div>
            </div>
          </div>

          <Card className="card card-pad">
            <div className="card-head">
              <div>
                <h2 className="card-title">Dead jobs</h2>
              </div>
              <StatusPill
                status={deadJobs.length > 0 ? "warning" : "success"}
                tone={deadJobs.length > 0 ? "warning" : "success"}
                label={deadJobs.length > 0 ? `${deadJobs.length} waiting` : "Queue clear"}
              />
            </div>
            {deadJobs.length === 0 ? (
              <div className="muted-box"><p className="muted" style={{ fontSize: 12.5 }}>No dead jobs need attention.</p></div>
            ) : (
              <div className="table-wrap">
                <Table>
                  <TableHeader>
                    <TableRow><TableHead>Job</TableHead><TableHead>Attempts</TableHead><TableHead>Last error</TableHead><TableHead aria-label="Retry" /></TableRow>
                  </TableHeader>
                  <TableBody>
                    {deadJobs.map((job) => {
                      const id = String(job.id ?? "");
                      return (
                        <TableRow key={id}>
                          <TableCell><div className="cell-title mono">{id}</div><div className="cell-sub mono">{String(job.kind ?? job.job_type ?? "job")}</div></TableCell>
                          <TableCell>{String(job.attempts ?? 0)}</TableCell>
                          <TableCell>{String(job.last_error ?? job.lastError ?? "—")}</TableCell>
                          <TableCell style={{ textAlign: "right" }}>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                void apiV1("POST", `/v1/outbox/${encodeURIComponent(id)}/replay`, {})
                                  .then(() => {
                                    pushToast(`${id} queued for replay. Audit entry recorded.`);
                                    load();
                                  })
                                  .catch((cause) => pushToast(errorMessage(cause), "danger"));
                              }}
                            >
                              <Icon name="RefreshCw" size={13} /> Replay job
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </Card>

          <div className="section-grid">
            <Card className="card card-pad">
              <div className="card-head">
                <div>
                  <h2 className="card-title">Correlation lookup</h2>
                </div>
              </div>
              <form
                className="row wrap"
                onSubmit={(event) => {
                  event.preventDefault();
                  void lookup();
                }}
              >
                <div className="search-field" style={{ maxWidth: "none", flex: "1 1 220px" }}>
                  <Input
                    className="search-input"
                    aria-label="Correlation ID"
                    placeholder="Run, session or request ID"
                    value={correlation}
                    onChange={(event) => setCorrelation(event.target.value)}
                  />
                </div>
                <Button type="submit" variant="outline">Look up</Button>
              </form>
              {lookupResult ? (
                <div className="muted-box" style={{ marginTop: 10 }}>
                  <div className="field-label" style={{ marginBottom: 4 }}>Lookup result</div>
                  <CodeBlock code={JSON.stringify(lookupResult, null, 2)} className="code-block" />
                </div>
              ) : null}
            </Card>

            <Card className="card card-pad">
              <div className="card-head">
                <div>
                  <h2 className="card-title">Incidents</h2>
                </div>
              </div>
              {incidents.length === 0 ? (
                <div className="muted-box"><p className="muted" style={{ fontSize: 12.5 }}>No open incidents.</p></div>
              ) : (
                <div className="stack" style={{ gap: 8 }}>
                  {incidents.slice(0, 5).map((incident, index) => (
                    <div key={String(incident.id ?? index)} className="muted-box">
                      <div className="cell-title">
                        {String(incident.summary ?? incident.title ?? incident.kind ?? "Incident")}
                      </div>
                      <div className="cell-sub">
                        {String(incident.status ?? "open")}
                        {typeof incident.runId === "string" ? (
                          <>
                            {" "}·{" "}
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="chip-btn"
                              onClick={() => navigate(`/activity/${incident.runId as string}`)}
                            >
                              Open run
                            </Button>
                          </>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </div>
      )}
    </>
  );
}

function FixtureOperationsScreen() {
  const { fixtureMode, allApplications, runs, navigate, pushToast } = useAgentsUi();
  const [deadJobs, setDeadJobs] = useState<DeadJobFixture[]>(initialDeadJobs);
  const [correlation, setCorrelation] = useState("");
  const googleWorkspace = allApplications.find((application) => application.id === "app_google_workspace");
  const incidentOpen = (googleWorkspace?.credentialStatus ?? "connected") !== "connected";

  const lookupCorrelation = () => {
    const value = correlation.trim();
    if (!value) {
      pushToast("Enter a run ID, session ID or correlation ID to look up.", "info");
      return;
    }
    const match = runs.find((run: RunFixture) => run.id === value);
    if (match) {
      navigate(`/activity/${match.id}`);
    } else {
      pushToast(`No run matches “${value}” in this fixture data.`, "info");
    }
  };

  return (
    <>
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>Operations</PageHeaderTitle>
        </PageHeaderContent>
      </PageHeader>

      <ActivityOperationsTabs active="operations" />

      {fixtureMode === "empty" ? (
        <EmptyState
          icon={<Icon name="Server" size={20} />}
          title="No operations data"
          description="Connect the backend to see queue health."
          actions={
            <Button type="button" variant="outline" onClick={() => navigate("/activity")}>
              Open runs
            </Button>
          }
        />
      ) : (
        <div className="stack">
          <div className="stat-row">
            <div className="stat-card">
              <div className="stat-label">API</div>
              <div className="stat-value" style={{ fontSize: 16 }}>
                <StatusPill status="healthy" tone="success" label="Healthy" />
              </div>
              <div className="stat-sub">Responding · fixture preview</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Worker queue</div>
              <div className="stat-value" style={{ fontSize: 16 }}>
                <StatusPill status="online" tone="success" label="2 online" />
              </div>
              <div className="stat-sub">Last heartbeat 8s ago · 3 queued</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Dead jobs</div>
              <div className="stat-value">{deadJobs.length}</div>
              <div className="stat-sub">Requires manual retry</div>
            </div>
          </div>

          <Card className="card card-pad">
            <div className="card-head">
              <div>
                <h2 className="card-title">Dead jobs</h2>
              </div>
              <StatusPill
                status={deadJobs.length > 0 ? "warning" : "success"}
                tone={deadJobs.length > 0 ? "warning" : "success"}
                label={deadJobs.length > 0 ? `${deadJobs.length} waiting` : "Queue clear"}
              />
            </div>
            {deadJobs.length === 0 ? (
              <div className="muted-box">
                <p className="muted" style={{ fontSize: 12.5 }}>No dead jobs need attention.</p>
              </div>
            ) : (
              <div className="table-wrap">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Job</TableHead>
                      <TableHead>Attempts</TableHead>
                      <TableHead>Last error</TableHead>
                      <TableHead>Related run</TableHead>
                      <TableHead aria-label="Retry" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {deadJobs.map((job) => (
                      <TableRow key={job.id}>
                        <TableCell>
                          <div className="cell-title mono">{job.id}</div>
                          <div className="cell-sub mono">{job.kind}</div>
                        </TableCell>
                        <TableCell>{job.attempts}</TableCell>
                        <TableCell>{job.lastError}</TableCell>
                        <TableCell>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="chip-btn mono"
                            onClick={() => navigate(`/activity/${job.runId}`)}
                          >
                            {job.runId}
                          </Button>
                        </TableCell>
                        <TableCell style={{ textAlign: "right" }}>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setDeadJobs((current) => current.filter((item) => item.id !== job.id));
                              pushToast(`${job.id} requeued. An audit entry recorded the manual retry.`);
                            }}
                          >
                            <Icon name="RefreshCw" size={13} /> Retry job
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </Card>

          <div className="section-grid">
            <Card className="card card-pad">
              <div className="card-head">
                <div>
                  <h2 className="card-title">Correlation lookup</h2>
                </div>
              </div>
              <form
                className="row wrap"
                onSubmit={(event) => {
                  event.preventDefault();
                  lookupCorrelation();
                }}
              >
                <div className="search-field" style={{ maxWidth: "none", flex: "1 1 220px" }}>
                  <Input
                    className="search-input"
                    aria-label="Correlation ID"
                    placeholder="run_8492"
                    value={correlation}
                    onChange={(event) => setCorrelation(event.target.value)}
                  />
                </div>
                <Button type="submit" variant="outline">
                  Find run
                </Button>
              </form>
            </Card>

            <Card className="card card-pad">
              <div className="card-head">
                <div>
                  <h2 className="card-title">Incidents</h2>
                </div>
              </div>
              <div className="muted-box row-between" style={{ alignItems: "flex-start" }}>
                <div>
                  <div className="cell-title">Google Workspace credential interrupted run_8492</div>
                  <div className="cell-sub">
                    {incidentOpen ? "Open · reconnect credential, then retry." : "Resolved · credential reconnected."}
                  </div>
                </div>
                <StatusPill
                  status={incidentOpen ? "open" : "resolved"}
                  tone={incidentOpen ? "warning" : "success"}
                  label={incidentOpen ? "Open" : "Resolved"}
                />
              </div>
              <div className="row wrap" style={{ marginTop: 12 }}>
                <Button type="button" size="sm" variant="outline" onClick={() => navigate("/activity/run_8492")}>
                  View failing run
                </Button>
                {incidentOpen ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => navigate("/applications/app_google_workspace")}
                  >
                    Review Google Workspace
                  </Button>
                ) : null}
              </div>
            </Card>
          </div>

        </div>
      )}
    </>
  );
}
