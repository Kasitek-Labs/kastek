import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useSpectra } from "../state/session";
import { useWorkflow } from "../state/workflow";
import { errorMessage, hasRole, managedApi, streamRunEvents } from "../lib/managed";
import { useQuery } from "../lib/useQuery";
import {
  countTrialOutcomes,
  filterRuns,
  filterTrialsByStatus,
  indexExecutionsByRunId,
  resolveRunOrigin,
  type CaseStatusFilter,
  type RunDetailTab,
  type RunOriginFilter,
} from "../lib/runs-ledger";
import type { Baseline, CaseComparison, Grader, RunComparison, RunEvent, Trial } from "../lib/types";
import {
  EmptyState,
  ErrorBanner,
  formatDate,
  formatPercent,
  formatUsd,
  Loading,
  Modal,
  Notice,
  StatusPill,
} from "../components/ui";
import { ConfirmDialog, downloadTextFile, JsonPreview } from "../components/workflow";
import { useNewRunModal } from "../components/NewRunModal";
import {
  ComparisonInspect,
  TrialInspectList,
  inspectionComparisonFromManaged,
  inspectionTrialFromManaged,
} from "../components/run-inspection";
import { newIdempotencyKey } from "./Overview";

function rec(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function graderSummary(grader: Grader | undefined): string {
  if (!grader) return "exact match (case-insensitive)";
  const suffix = grader.ignoreCase === false ? " (case-sensitive)" : " (case-insensitive)";
  if (grader.type === "contains") return `contains "${grader.value ?? grader.value ?? ""}"${suffix}`;
  if (grader.type === "regex") return `matches /${grader.value ?? ""}/${grader.ignoreCase === false ? "" : "i"}`;
  return `equals expected${suffix}`;
}

export function RunsPage() {
  const { activeWorkspace, epoch } = useSpectra();
  const { client, sourceKey } = useWorkflow();
  const { openNewRun, runsVersion } = useNewRunModal();
  const workspaceId = activeWorkspace!.id;
  const navigate = useNavigate();
  const canRun = hasRole(activeWorkspace!.role, "runner");

  const [tick, setTick] = useState(0);
  const runsQuery = useQuery(["runs", workspaceId, epoch, runsVersion, tick], (signal) => managedApi.runs(workspaceId, 100, signal));
  const executionsQuery = useQuery(
    ["runs-executions", sourceKey, epoch, runsVersion, tick],
    (signal) => client.listExecutions({ limit: 100 }, signal).catch(() => []),
    true,
  );

  const runs = runsQuery.data?.runs ?? [];
  const hasActive = runs.some((run) => run.status === "queued" || run.status === "running");
  useEffect(() => {
    if (!hasActive) return;
    const timer = setTimeout(() => setTick((value) => value + 1), 1500);
    return () => clearTimeout(timer);
  }, [hasActive, tick]);

  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTarget = searchParams.get("target") ?? "";
  const requestedSuite = searchParams.get("suite") ?? "";
  const openedForQueryRef = useRef<string>("");
  useEffect(() => {
    const queryKey = requestedTarget || requestedSuite ? `${requestedTarget}|${requestedSuite}` : "";
    if (!queryKey) {
      openedForQueryRef.current = "";
      return;
    }
    if (openedForQueryRef.current === queryKey) return;
    openedForQueryRef.current = queryKey;
    openNewRun({
      tab: "quick",
      targetId: requestedTarget || undefined,
      suiteId: requestedSuite || undefined,
      onClose: () => setSearchParams({}, { replace: true }),
    });
  }, [openNewRun, requestedSuite, requestedTarget, setSearchParams]);

  const needsStarterSample = canRun && runsQuery.data !== undefined && runs.length === 0;
  const suitesQuery = useQuery(
    ["runs-starter-suites", workspaceId, epoch],
    (signal) => managedApi.suites(workspaceId, signal),
    needsStarterSample,
  );
  const targetsQuery = useQuery(
    ["runs-starter-targets", workspaceId, epoch],
    (signal) => managedApi.targets(workspaceId, signal),
    needsStarterSample,
  );
  const sampleSuite = useMemo(
    () => (suitesQuery.data?.suites ?? []).find((suite) => suite.sample) ?? suitesQuery.data?.suites[0] ?? null,
    [suitesQuery.data],
  );
  const sampleTarget = useMemo(
    () =>
      (targetsQuery.data?.targets ?? []).find(
        (target) => target.sample && (target.config as { variant?: string }).variant === "good",
      ) ?? null,
    [targetsQuery.data],
  );

  const [statusFilter, setStatusFilter] = useState("all");
  const [originFilter, setOriginFilter] = useState<RunOriginFilter>("all");
  const [searchText, setSearchText] = useState("");
  const [sampleBusy, setSampleBusy] = useState(false);
  const [sampleError, setSampleError] = useState<string | null>(null);

  const executionByRunId = useMemo(
    () => indexExecutionsByRunId(executionsQuery.data ?? []),
    [executionsQuery.data],
  );
  const visibleRuns = useMemo(
    () => filterRuns(runs, executionByRunId, { status: statusFilter, origin: originFilter, query: searchText }),
    [runs, executionByRunId, statusFilter, originFilter, searchText],
  );

  const clearFilters = () => {
    setStatusFilter("all");
    setOriginFilter("all");
    setSearchText("");
  };

  const trySampleRun = async () => {
    if (!sampleSuite || !sampleTarget || !canRun) return;
    setSampleBusy(true);
    setSampleError(null);
    try {
      const result = await managedApi.submitRun(workspaceId, sampleSuite.id, sampleTarget.id, newIdempotencyKey());
      navigate(`/runs/${result.run.id}`);
    } catch (caught) {
      setSampleError(errorMessage(caught));
      setSampleBusy(false);
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Runs</h1>
          <p className="muted">Execution history across quick runs, regression plans, and CI.</p>
        </div>
      </header>

      {sampleError ? <Notice tone="error">{sampleError}</Notice> : null}

      <section className="panel">
        <div className="panel-head">
          <h2>Run history</h2>
        </div>
        <div className="runs-toolbar">
          <input
            type="search"
            className="runs-search"
            aria-label="Search runs"
            placeholder="Search suite, target, plan, or run ID…"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
          />
          <label className="inline-filter">
            <span className="muted small">Origin</span>
            <select
              aria-label="Filter by origin"
              value={originFilter}
              onChange={(event) => setOriginFilter(event.target.value as RunOriginFilter)}
            >
              <option value="all">All origins</option>
              <option value="plan">Regression plan</option>
              <option value="quick">Quick run</option>
            </select>
          </label>
          <label className="inline-filter">
            <span className="muted small">Status</span>
            <select aria-label="Filter by status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="all">All</option>
              <option value="queued">Queued</option>
              <option value="running">Running</option>
              <option value="completed">Completed</option>
              <option value="failed">Failed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </label>
        </div>
        <ErrorBanner error={runsQuery.error} onRetry={runsQuery.reload} />
        {runsQuery.loading && !runsQuery.data ? (
          <Loading />
        ) : runs.length === 0 ? (
          <EmptyState title="No runs yet">
            <span>Launch a regression plan or run a quick evaluation to start tracking results and baselines.</span>
            {canRun ? (
              <div className="empty-actions">
                <button type="button" className="btn btn-primary" onClick={() => openNewRun()}>
                  New run
                </button>
                {sampleSuite && sampleTarget ? (
                  <button type="button" className="btn" onClick={trySampleRun} disabled={sampleBusy}>
                    {sampleBusy ? "Starting…" : "Try sample run"}
                  </button>
                ) : null}
              </div>
            ) : null}
          </EmptyState>
        ) : visibleRuns.length === 0 ? (
          <EmptyState title="No matching runs">
            <span>No runs match your current search or filters.</span>
            <div className="empty-actions">
              <button type="button" className="btn" onClick={clearFilters}>
                Clear filters
              </button>
            </div>
          </EmptyState>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Run</th>
                  <th>Origin</th>
                  <th>Suite</th>
                  <th>Target</th>
                  <th>Status</th>
                  <th>Pass rate</th>
                  <th>Cost</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {visibleRuns.map((run) => {
                  const origin = resolveRunOrigin(run, executionByRunId);
                  return (
                    <tr key={run.id}>
                      <td>
                        <Link to={`/runs/${run.id}`} className="mono">
                          {run.id.slice(0, 8)}
                        </Link>
                      </td>
                      <td>
                        <span className="origin-cell">
                          {origin.kind === "plan" && origin.planId ? (
                            <Link
                              to={`/plans/${encodeURIComponent(origin.planId)}`}
                              className="chip origin-link"
                              title={`Regression plan r${origin.planRevision ?? 1}`}
                            >
                              Plan: {origin.planName}
                            </Link>
                          ) : (
                            <span className="chip">Quick run</span>
                          )}
                          {run.executionMode === "private" ? <span className="chip">Private</span> : null}
                        </span>
                      </td>
                      <td>
                        {run.suiteSnapshot.name} <span className="muted">v{run.suiteVersion}</span>
                      </td>
                      <td>
                        <span className={`kind-badge kind-${run.targetSnapshot.kind}`}>
                          {run.targetSnapshot.kind === "nexus" ? "Nexus" : run.targetSnapshot.kind === "http-json" ? "HTTP" : run.targetSnapshot.kind === "codex" ? "Codex" : run.targetSnapshot.kind === "opencode" ? "OpenCode" : "Fixture"}
                        </span>{" "}
                        {run.targetSnapshot.name}
                      </td>
                      <td>
                        <StatusPill status={run.status} />
                      </td>
                      <td>
                        {run.passRate === null
                          ? `${run.completedCases}/${run.totalCases}`
                          : `${formatPercent(run.passRate)} · ${run.passedCases}/${run.totalCases}`}
                      </td>
                      <td>{formatUsd(run.costUsd)}</td>
                      <td>{formatDate(run.createdAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export function RunDetailPage() {
  const { runId = "" } = useParams();
  const { activeWorkspace, epoch } = useSpectra();
  const workspaceId = activeWorkspace!.id;
  const navigate = useNavigate();
  const canRun = hasRole(activeWorkspace!.role, "runner");
  const canEdit = hasRole(activeWorkspace!.role, "editor");

  const [tick, setTick] = useState(0);
  const [compareTick, setCompareTick] = useState(0);
  const runQuery = useQuery(["run", workspaceId, epoch, runId, tick], (signal) => managedApi.run(workspaceId, runId, signal));
  const detail = runQuery.data;
  const run = detail?.run ?? null;
  const active = run ? run.status === "queued" || run.status === "running" : false;
  const pendingTrials = detail?.trials.some((trial) => trial.status === "queued" || trial.status === "running") ?? false;

  useEffect(() => {
    if (!active && !pendingTrials) return;
    const timer = setTimeout(() => setTick((value) => value + 1), 1000);
    return () => clearTimeout(timer);
  }, [active, pendingTrials, tick]);

  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);
  const [activeTab, setActiveTab] = useState<RunDetailTab>("cases");
  const [caseFilter, setCaseFilter] = useState<CaseStatusFilter>("all");
  const [rerunOpen, setRerunOpen] = useState(false);
  const [promoteOpen, setPromoteOpen] = useState(false);
  const [rerunTarget, setRerunTarget] = useState("");
  const [baselineRunId, setBaselineRunId] = useState("");
  const [confirmDeleteRun, setConfirmDeleteRun] = useState(false);
  const [evidencePreview, setEvidencePreview] = useState<Record<string, unknown> | null>(null);
  const [evidencePreviewError, setEvidencePreviewError] = useState<string | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);

  const baselineAvailable = Boolean(detail && (run?.baselineRunId || detail.activeBaseline));
  const terminal = Boolean(run && ["completed", "failed", "cancelled"].includes(run.status));
  const compareQuery = useQuery(
    ["compare", workspaceId, epoch, runId, compareTick, baselineRunId],
    (signal) => managedApi.compare(workspaceId, runId, baselineRunId || undefined, signal),
    terminal && baselineAvailable,
  );
  const eventsQuery = useQuery(
    ["run-events", workspaceId, epoch, runId, tick],
    (signal) => managedApi.runEvents(workspaceId, runId, 0, signal),
    Boolean(detail),
  );
  const [streamEvents, setStreamEvents] = useState<RunEvent[]>([]);
  const [streamStatus, setStreamStatus] = useState<"connecting" | "open" | "reconnecting" | "ended">("connecting");
  const [streamReconnects, setStreamReconnects] = useState(0);
  const lastEventSeqRef = useRef(0);
  const artifactsQuery = useQuery(
    ["run-artifacts", workspaceId, epoch, runId, compareTick],
    (signal) => managedApi.artifacts(workspaceId, runId, signal),
    terminal,
  );
  const runRegressionsQuery = useQuery(
    ["run-regressions", workspaceId, epoch, runId],
    (signal) => managedApi.regressions(workspaceId, { runId }, signal),
    terminal,
  );
  const targetsQuery = useQuery(["run-targets", workspaceId, epoch], (signal) => managedApi.targets(workspaceId, signal), canRun);

  const baselineHistoryQuery = useQuery(
    ["run-baseline-history", workspaceId, epoch, run?.suiteId ?? ""],
    (signal) => managedApi.baselineHistory(workspaceId, run!.suiteId, signal),
    Boolean(run),
  );

  // The component instance is reused when navigating between run ids (for
  // example after a rerun). Clear per-run interaction state so the new run does
  // not inherit a busy button or a stale notice from the previous one.
  useEffect(() => {
    setLabel("");
    setBusy(null);
    setNotice(null);
    setActiveTab("cases");
    setCaseFilter("all");
    setRerunOpen(false);
    setPromoteOpen(false);
    setRerunTarget("");
    setBaselineRunId("");
    setConfirmDeleteRun(false);
    setEvidencePreview(null);
    setEvidencePreviewError(null);
    setPreviewBusy(false);
    setCopyFeedback(null);
    setStreamEvents([]);
    setStreamReconnects(0);
    setStreamStatus("connecting");
    lastEventSeqRef.current = 0;
  }, [runId]);

  const hasDetail = Boolean(detail);
  useEffect(() => {
    if (!hasDetail) return;
    let cancelled = false;
    const controller = new AbortController();
    let attempt = 0;
    const connect = async () => {
      while (!cancelled) {
        setStreamStatus(attempt === 0 ? "connecting" : "reconnecting");
        try {
          const outcome = await streamRunEvents(workspaceId, runId, lastEventSeqRef.current, controller.signal, {
            onEvent: (event) => {
              if (cancelled) return;
              lastEventSeqRef.current = Math.max(lastEventSeqRef.current, event.seq);
              setStreamEvents((current) =>
                current.some((item) => item.seq === event.seq)
                  ? current
                  : [...current, event].sort((left, right) => left.seq - right.seq),
              );
              setStreamStatus("open");
              if (event.type.startsWith("run.") || event.type.startsWith("trial.")) setTick((value) => value + 1);
            },
            onEnd: () => {
              if (!cancelled) setStreamStatus("ended");
            },
          });
          if (cancelled || outcome === "ended") return;
          attempt += 1;
          setStreamReconnects(attempt);
          setStreamStatus("reconnecting");
        } catch (caught) {
          if (cancelled || (caught instanceof DOMException && caught.name === "AbortError")) return;
          attempt += 1;
          setStreamReconnects(attempt);
          setStreamStatus("reconnecting");
        }
        await new Promise((resolve) => setTimeout(resolve, Math.min(4000, 400 * attempt)));
        if (!cancelled) setTick((value) => value + 1);
      }
    };
    void connect();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [workspaceId, runId, epoch, hasDetail]);

  const mergedEvents = useMemo(() => {
    const bySeq = new Map<number, RunEvent>();
    for (const event of eventsQuery.data?.events ?? []) bySeq.set(event.seq, event);
    for (const event of streamEvents) bySeq.set(event.seq, event);
    return Array.from(bySeq.values()).sort((left, right) => left.seq - right.seq);
  }, [eventsQuery.data, streamEvents]);

  const comparison = compareQuery.data?.comparison ?? null;
  const inspectionComparison = useMemo(() => (comparison ? inspectionComparisonFromManaged(comparison) : null), [comparison]);
  const classificationByCase = useMemo(() => {
    const map = new Map<string, string>();
    for (const entry of comparison?.cases ?? []) map.set(entry.caseId, entry.classification);
    return map;
  }, [comparison]);

  const sortedTrials = useMemo(
    () => (detail?.trials ?? []).slice().sort((a, b) => a.position - b.position),
    [detail?.trials],
  );
  const trialCounts = useMemo(() => countTrialOutcomes(sortedTrials), [sortedTrials]);
  const filteredTrials = useMemo(
    () => filterTrialsByStatus(sortedTrials, caseFilter),
    [sortedTrials, caseFilter],
  );

  if (runQuery.loading && !detail) return <Loading label="Loading run…" />;
  if (runQuery.error && !detail) {
    return (
      <div className="page">
        <ErrorBanner error={runQuery.error} onRetry={runQuery.reload} />
        <Link to="/runs">Back to runs</Link>
      </div>
    );
  }
  if (!run || !detail) return <EmptyState title="Run not found">This run does not exist in this workspace.</EmptyState>;

  const promote = async () => {
    setBusy("promote");
    setNotice(null);
    try {
      const result = await managedApi.promoteRunBaseline(
        workspaceId,
        run.id,
        label.trim(),
        detail.activeBaseline?.id ?? null,
      );
      setNotice({ tone: "success", text: `Baseline saved: ${result.baseline.label}` });
      setLabel("");
      setCompareTick((value) => value + 1);
      runQuery.reload();
      baselineHistoryQuery.reload();
    } catch (caught) {
      setNotice({ tone: "error", text: errorMessage(caught) });
      // A conflict means another request moved the active baseline. Reload so
      // the user sees the new current baseline before retrying explicitly.
      if (/Active baseline changed/i.test(errorMessage(caught))) {
        setCompareTick((value) => value + 1);
        runQuery.reload();
        baselineHistoryQuery.reload();
      }
    } finally {
      setBusy(null);
      setPromoteOpen(false);
    }
  };

  const cancel = async () => {
    setBusy("cancel");
    setNotice(null);
    try {
      await managedApi.cancelRun(workspaceId, run.id);
      setNotice({ tone: "info", text: "Run cancelled. Queued and running trials were stopped." });
      runQuery.reload();
    } catch (caught) {
      setNotice({ tone: "error", text: errorMessage(caught) });
    } finally {
      setBusy(null);
    }
  };

  const downloadEvidence = async () => {
    setBusy("evidence");
    setNotice(null);
    try {
      await managedApi.downloadEvidence(workspaceId, run.id);
    } catch (caught) {
      setNotice({ tone: "error", text: errorMessage(caught) });
    } finally {
      setBusy(null);
    }
  };

  const persistEvidence = async () => {
    setBusy("artifact");
    setNotice(null);
    try {
      const result = await managedApi.createEvidence(workspaceId, run.id);
      setNotice({ tone: "success", text: `Evidence stored privately (sha256 ${result.artifact.sha256.slice(0, 12)}…).` });
      artifactsQuery.reload();
    } catch (caught) {
      setNotice({ tone: "error", text: errorMessage(caught) });
    } finally {
      setBusy(null);
    }
  };

  const deleteRun = async () => {
    setBusy("delete");
    setNotice(null);
    try {
      await managedApi.deleteRun(workspaceId, run.id);
      setConfirmDeleteRun(false);
      navigate("/runs");
    } catch (caught) {
      setNotice({ tone: "error", text: errorMessage(caught) });
      setConfirmDeleteRun(false);
    } finally {
      setBusy(null);
    }
  };

  const previewEvidence = async () => {
    setPreviewBusy(true);
    setEvidencePreviewError(null);
    try {
      setEvidencePreview(await managedApi.evidenceJson(workspaceId, run.id));
    } catch (caught) {
      setEvidencePreviewError(errorMessage(caught));
    } finally {
      setPreviewBusy(false);
    }
  };

  const environmentInfo = detail.environment ? rec(rec(detail.environment).environmentInfo ?? {}) : null;
  const environmentBacked = Boolean(environmentInfo && ["ephemeral", "persistent"].includes(String(environmentInfo.lifecycle ?? "")));
  const effectiveKindLabel = environmentBacked
    ? "Environment"
    : run.targetSnapshot.kind === "nexus" ? "Nexus" : run.targetSnapshot.kind === "http-json" ? "HTTP JSON" : run.targetSnapshot.kind === "codex" ? "Codex CLI" : run.targetSnapshot.kind === "opencode" ? "OpenCode CLI" : "Sample fixture";
  const cliCommand = `pnpm exec evals run <suite.yaml> --target <target.yaml> --baseline <baseline-bundle> --fail-on-regression --json`;
  const copyCiCommand = async () => {
    try {
      await navigator.clipboard.writeText(cliCommand);
      setCopyFeedback("CI command copied.");
      setNotice({ tone: "success", text: "Canonical CI command copied to the clipboard." });
    } catch {
      setCopyFeedback("Clipboard unavailable — select the command text manually.");
      setNotice({ tone: "error", text: "Clipboard access was unavailable in this browser." });
    }
  };

  const targets = targetsQuery.data?.targets ?? [];
  const selectedRerunTarget =
    rerunTarget || (targets.some((target) => target.id === run.targetId) ? run.targetId : targets[0]?.id || "");

  const rerun = async () => {
    if (!selectedRerunTarget) return;
    setBusy("rerun");
    setNotice(null);
    try {
      const result = await managedApi.submitRun(workspaceId, run.suiteId, selectedRerunTarget, newIdempotencyKey());
      setRerunOpen(false);
      navigate(`/runs/${result.run.id}`);
    } catch (caught) {
      setNotice({ tone: "error", text: errorMessage(caught) });
      setBusy(null);
    }
  };

  const regressedCount = comparison?.summary.regressed ?? 0;
  const linkedRegressions = runRegressionsQuery.data?.regressions ?? [];
  const artifactCount = artifactsQuery.data?.artifacts.length ?? 0;

  return (
    <div className="page">
      <div className="breadcrumb">
        <Link to="/runs">← Runs</Link>
      </div>
      <header className="page-head">
        <div>
          <h1>
            <span className="mono">{run.id.slice(0, 8)}</span> <StatusPill status={run.status} />
          </h1>
          <p className="muted">
            {run.suiteSnapshot.name} v{run.suiteVersion} · {run.targetSnapshot.name}{" "}
            <span className={`kind-badge kind-${environmentBacked ? (environmentInfo?.lifecycle === "persistent" ? "nexus" : "nexus") : run.targetSnapshot.kind}`}>
              {effectiveKindLabel}
            </span>
            {run.executionMode === "private" || run.privateRunnerId ? <span className="chip">private runner</span> : null}
          </p>
          {environmentBacked ? (
            <p className="muted small" data-testid="environment-run-identity">
              Environment-backed {String(environmentInfo?.lifecycle)} run · profile{" "}
              <strong>{String(environmentInfo?.profileId ?? "unknown")}</strong> r{String(environmentInfo?.profileRevision ?? "?")} deployed{" "}
              {environmentInfo?.deployedAgentId ? (
                <>as agent <span className="mono">{String(environmentInfo.deployedAgentId).slice(0, 8)}</span></>
              ) : (
                "for this trial"
              )}
            </p>
          ) : run.targetSnapshot.kind === "nexus" ? (() => {
            const config = rec(run.targetSnapshot.config);
            return (
              <p className="muted small" data-testid="nexus-run-identity">
                Agent <strong>{String(config.agentName ?? config.agentId ?? "Nexus agent")}</strong> ·{" "}
                {config.agentVersion !== undefined ? `revision v${String(config.agentVersion)}` : `revision ${String(config.versionId ?? "").slice(0, 8)}`} · deployment{" "}
                <span className="mono">{String(config.deploymentId ?? "").slice(0, 8)}</span> · server <span className="mono">{String(config.baseUrl ?? config.connectionId ?? "")}</span>
                {config.model ? ` · model ${String(config.model)}` : ""}
              </p>
            );
          })() : run.targetSnapshot.kind === "codex" || run.targetSnapshot.kind === "opencode" ? (() => {
            const config = rec(run.targetSnapshot.config);
            return (
              <p className="muted small" data-testid="runtime-run-identity">
                Runtime <strong>{run.targetSnapshot.kind === "codex" ? "Codex" : "OpenCode"}</strong> · command{" "}
                <span className="mono">{String(config.command ?? run.targetSnapshot.kind)}</span>
                {config.version ? ` · pinned version ${String(config.version)}` : " · version unpinned"}
                {config.model ? ` · model ${String(config.model)}` : ""} · credentials stay on the authorized runner host
              </p>
            );
          })() : (
            <p className="muted small">
              {environmentBacked ? "Runtime target is supplied by the evaluation environment and pinned profile." : run.targetSnapshot.kind === "fixture" ? "Scripted fixture target — no live model or tool calls." : "HTTP JSON target — internal model calls only known when reported."}
            </p>
          )}
          {detail.environment ? (() => {
            const info = rec(rec(detail.environment).environmentInfo ?? {});
            const environmentRecord = rec(detail.environment);
            const environmentId = String(environmentRecord.environmentId ?? "");
            const revision = environmentRecord.environmentRevision ?? rec(info).environmentRevision;
            return (
              <p className="muted small" data-testid="run-environment-provenance">
                Environment <strong>{environmentId}</strong>
                {revision !== undefined ? ` r${String(revision)}` : ""}
                {info.lifecycle ? ` · ${String(info.lifecycle)}` : ""}
                {info.runtimeRef ? ` · runtime ${String(info.runtimeRef)}` : ""}
                {info.runtimeDigest ? ` · digest ${String(info.runtimeDigest).slice(0, 18)}…` : ""}
                {info.profileId ? ` · profile ${String(info.profileId)} r${String(info.profileRevision ?? "?")}` : ""}
                {info.leaseId ? ` · lease ${String(info.leaseId).slice(0, 8)}` : ""}
                {info.cleanupStatus ? ` · cleanup ${String(info.cleanupStatus)}` : ""}
                {info.resetStatus ? ` · reset ${String(info.resetStatus)}` : ""}
              </p>
            );
          })() : null}
        </div>
        <div className="page-actions">
          {canRun && active ? (
            <button type="button" className="btn btn-danger btn-small" onClick={cancel} disabled={busy === "cancel"}>
              {busy === "cancel" ? "Cancelling…" : "Cancel run"}
            </button>
          ) : null}
          {canRun ? (
            <button type="button" className="btn btn-small" onClick={() => setRerunOpen(true)}>
              Rerun
            </button>
          ) : null}
          {canEdit && run.status === "completed" ? (
            <button
              type="button"
              className="btn btn-small btn-primary"
              onClick={() => setPromoteOpen(true)}
              disabled={busy === "promote"}
            >
              {detail.activeBaseline?.runId === run.id ? "Update baseline" : "Promote to baseline"}
            </button>
          ) : null}
          {canEdit && terminal ? (
            <button type="button" className="btn btn-danger btn-small" onClick={() => setConfirmDeleteRun(true)} disabled={busy === "delete"}>
              {busy === "delete" ? "Deleting…" : "Delete run"}
            </button>
          ) : null}
        </div>
      </header>

      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      {active ? (
        <Notice tone="info">
          Run is <strong>{run.status}</strong>. This page refreshes automatically as trials finish.
        </Notice>
      ) : null}
      {run.status === "cancelled" ? <Notice tone="warning">This run was cancelled. Partial results remain readable.</Notice> : null}
      {run.status === "failed" ? <Notice tone="error">Run failed: {run.error ?? "worker reported a failure"}</Notice> : null}
      {run.status === "completed" && (run.passRate ?? 0) < 1 ? (
        <Notice tone="warning">
          Completed with failures: {run.totalCases - run.passedCases} of {run.totalCases} case(s) did not pass.
        </Notice>
      ) : null}
      {run.status === "queued" && run.reservedCases > 0 ? (
        <p className="muted small">
          Reserved {run.reservedCases} case(s) and {formatUsd(run.reservedCostUsd)} while this run waits for a worker.
        </p>
      ) : null}
      {run.executionMode === "private" || run.privateRunnerId ? (
        <section className="panel stack" data-testid="private-runner-boundary">
          <div className="panel-head">
            <h2>Private runner boundary</h2>
            <span className="chip">runner {run.privateRunnerId ?? "unassigned"}</span>
          </div>
          <p className="muted small">
            <strong>Inputs leaving the workspace:</strong> suite case prompts/inputs, expected outputs, grader definitions, plan IDs, target
            name/kind/config and credential reference names for the {run.totalCases} trial(s) in this run.
          </p>
          <p className="muted small">
            <strong>Stays local to the runner:</strong> target credential values and runner environment variables (
            <code>SPECTRA_RUNNER_SECRET_*</code>). The hosted server never receives those values.
          </p>
          <p className="muted small">
            <strong>Results returning:</strong> actual outputs, latency, cost and bounded error text. The hosted server recomputes grades,
            pass/fail, verdicts and canonical trial fingerprints from those outputs.
          </p>
          <Notice tone="info">
            No managed fallback: queued trials stay on this private runner until it reconnects, is reassigned by an operator, or is cleared
            explicitly. Disconnecting or revoking a runner never sends these trials to managed workers.
          </Notice>
        </section>
      ) : null}

      <section className="stat-grid">
        <div className="stat-card">
          <span className="stat-label">Pass rate</span>
          <strong>{formatPercent(run.passRate)}</strong>
          <small>
            {run.passedCases}/{run.totalCases} cases passed
          </small>
        </div>
        <div className="stat-card">
          <span className="stat-label">Cost</span>
          <strong>{formatUsd(run.costUsd)}</strong>
          <small>
            {environmentBacked
              ? "Provider-incurred cost reported by live environment trials where available"
              : run.targetSnapshot.kind === "http-json"
              ? "HTTP trials metered at $0.001 platform fee (not inference spend)"
              : run.targetSnapshot.kind === "nexus" || run.targetSnapshot.kind === "codex" || run.targetSnapshot.kind === "opencode"
                ? "Provider-incurred cost reported by live trials where available"
                : "Sample fixture (no charge)"}
          </small>
        </div>
        <div className="stat-card">
          <span className="stat-label">Submitted</span>
          <strong className="stat-date">{formatDate(run.createdAt)}</strong>
          <small>{run.completedAt ? `completed ${formatDate(run.completedAt)}` : run.startedAt ? `started ${formatDate(run.startedAt)}` : "waiting for worker"}</small>
        </div>
        <div className="stat-card">
          <span className="stat-label">Baseline</span>
          <strong className="stat-date">
            {detail.activeBaseline ? (
              detail.activeBaseline.runId !== run.id ? (
                <Link to={`/runs/${detail.activeBaseline.runId}`}>{detail.activeBaseline.label}</Link>
              ) : (
                detail.activeBaseline.label
              )
            ) : run.baselineRunId ? (
              <Link to={`/runs/${run.baselineRunId}`} className="mono">
                {run.baselineRunId.slice(0, 8)}
              </Link>
            ) : (
              "None"
            )}
          </strong>
          <small>
            {detail.activeBaseline
              ? detail.activeBaseline.runId === run.id
                ? "Active baseline (this run)"
                : "Active baseline for suite"
              : "No active baseline for suite"}
          </small>
        </div>
      </section>

      <div className="run-tabs-bar">
        <div className="tabs" role="tablist" aria-label="Run details">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "cases"}
            className={`tab ${activeTab === "cases" ? "active" : ""}`}
            onClick={() => setActiveTab("cases")}
          >
            Cases <span className="tab-badge">{trialCounts.total}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "compare"}
            className={`tab ${activeTab === "compare" ? "active" : ""}`}
            onClick={() => setActiveTab("compare")}
          >
            Compare &amp; regressions
            {regressedCount > 0 ? (
              <span className="tab-badge tab-badge-danger">{regressedCount} regressed</span>
            ) : linkedRegressions.length > 0 ? (
              <span className="tab-badge">{linkedRegressions.length}</span>
            ) : null}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "evidence"}
            className={`tab ${activeTab === "evidence" ? "active" : ""}`}
            onClick={() => setActiveTab("evidence")}
          >
            Evidence &amp; CI{artifactCount > 0 ? <span className="tab-badge">{artifactCount}</span> : null}
          </button>
        </div>
      </div>

      {activeTab === "cases" ? (
        <section className="panel" role="tabpanel" aria-label="Cases">
          <div className="panel-head">
            <h2>Cases</h2>
            <div className="case-filter-row" role="group" aria-label="Filter cases by outcome">
              <button
                type="button"
                className={`case-filter-btn ${caseFilter === "all" ? "active" : ""}`}
                aria-pressed={caseFilter === "all"}
                onClick={() => setCaseFilter("all")}
              >
                All ({trialCounts.total})
              </button>
              <button
                type="button"
                className={`case-filter-btn ${caseFilter === "failed" ? "active" : ""}`}
                aria-pressed={caseFilter === "failed"}
                onClick={() => setCaseFilter("failed")}
              >
                Failed ({trialCounts.failed})
              </button>
              <button
                type="button"
                className={`case-filter-btn ${caseFilter === "passed" ? "active" : ""}`}
                aria-pressed={caseFilter === "passed"}
                onClick={() => setCaseFilter("passed")}
              >
                Passed ({trialCounts.passed})
              </button>
            </div>
          </div>
          {filteredTrials.length === 0 && sortedTrials.length > 0 ? (
            <EmptyState title="No matching cases">
              <span>No cases match the selected outcome filter.</span>
              <div className="empty-actions">
                <button type="button" className="btn btn-small" onClick={() => setCaseFilter("all")}>
                  Show all cases
                </button>
              </div>
            </EmptyState>
          ) : (
            <TrialInspectList
              trials={filteredTrials.map((trial) =>
                inspectionTrialFromManaged(trial, graderSummary(trial.grader), detail.trialRuntimes?.[trial.id]),
              )}
              classificationsByCase={classificationByCase}
              onDownloadTrajectory={(inspectionTrial) => {
                void managedApi
                  .downloadTrialTrajectory(workspaceId, run.id, inspectionTrial.id, "atif-v2")
                  .catch((caught) => setNotice({ tone: "error", text: errorMessage(caught) }));
              }}
            />
          )}
        </section>
      ) : null}

      {activeTab === "compare" ? (
        <div className="stack" role="tabpanel" aria-label="Compare & regressions">
          <section className="panel">
            <div className="panel-head">
              <h2>Baseline comparison</h2>
              {canEdit && run.status === "completed" ? (
                <div className="page-actions">
                  <button type="button" className="btn btn-small" onClick={() => setPromoteOpen(true)} disabled={busy === "promote"}>
                    {detail.activeBaseline?.runId === run.id ? "Update baseline" : "Promote to baseline"}
                  </button>
                </div>
              ) : null}
            </div>
            {detail.activeBaseline ? (
              <p className="muted small">
                Active baseline for this suite: <strong>{detail.activeBaseline.label}</strong>{" "}
                <Link to={`/runs/${detail.activeBaseline.runId}`} className="mono">
                  {detail.activeBaseline.runId.slice(0, 8)}
                </Link>
              </p>
            ) : null}
            <ErrorBanner error={compareQuery.error} onRetry={compareQuery.reload} />
            {baselineAvailable && (baselineHistoryQuery.data?.baselines.length ?? 0) > 1 ? (
              <label className="field" style={{ maxWidth: 420 }}>
                <span>Compare against baseline history</span>
                <select aria-label="Compare baseline run" value={baselineRunId} onChange={(event) => setBaselineRunId(event.target.value)}>
                  <option value="">Active baseline{detail.activeBaseline ? ` · ${detail.activeBaseline.label}` : ""}</option>
                  {(baselineHistoryQuery.data?.baselines ?? []).map((baseline: Baseline) => (
                    <option key={baseline.id} value={baseline.runId}>
                      {baseline.label || "Unlabelled"} · run {baseline.runId.slice(0, 8)} · {formatDate(baseline.createdAt)}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {!terminal ? (
              <EmptyState title="Comparison pending">Comparison becomes available once the run completes.</EmptyState>
            ) : !baselineAvailable ? (
              <EmptyState title="No baseline yet">
                <span>Promote this completed run to baseline to compare future candidates against it.</span>
                {canEdit && run.status === "completed" ? (
                  <div className="empty-actions">
                    <button type="button" className="btn btn-small btn-primary" onClick={() => setPromoteOpen(true)} disabled={busy === "promote"}>
                      Promote to baseline
                    </button>
                  </div>
                ) : null}
              </EmptyState>
            ) : comparison && inspectionComparison ? (
              <>
                <p className="muted small">
                  Comparing candidate <span className="mono">{comparison.runId.slice(0, 8)}</span> to baseline{" "}
                  {comparison.baselineRunId ? (
                    <Link to={`/runs/${comparison.baselineRunId}`} className="mono">
                      {comparison.baselineRunId.slice(0, 8)}
                    </Link>
                  ) : (
                    "none"
                  )}
                  .
                </p>
                <ComparisonInspect
                  comparison={inspectionComparison}
                  actions={
                    <>
                      {comparison.baselineRunId ? (
                        <button type="button" className="btn btn-small" onClick={() => navigate(`/runs/${comparison.baselineRunId}`)}>
                          Open baseline run
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="btn btn-small"
                        onClick={() => downloadTextFile(`${run.id}-comparison.json`, `${JSON.stringify(comparison, null, 2)}\n`)}
                      >
                        Export comparison JSON
                      </button>
                    </>
                  }
                />
              </>
            ) : compareQuery.loading ? (
              <Loading label="Comparing runs…" />
            ) : null}
          </section>

          <section className="panel">
            <div className="panel-head">
              <h2>Linked regressions</h2>
              <Link to="/triage" className="btn btn-small btn-ghost">
                Open triage
              </Link>
            </div>
            <ErrorBanner error={runRegressionsQuery.error} onRetry={runRegressionsQuery.reload} />
            {linkedRegressions.length === 0 ? (
              <p className="muted small">No regression records linked to this run yet. Sync from the run comparison on the regressions page.</p>
            ) : (
              <ul className="simple-list evidence-regressions">
                {linkedRegressions.map((regression) => (
                  <li key={String(regression.id)}>
                    <span>
                      <Link to={`/triage/${encodeURIComponent(String(regression.id))}`}>
                        <strong>{String(regression.title ?? regression.caseId ?? regression.id)}</strong>
                      </Link>{" "}
                      <StatusPill status={String(regression.status ?? "open")} />{" "}
                      <span className="muted small">
                        {String(regression.caseId ?? "")} {regression.ownerId ? `· owner ${String(regression.ownerId)}` : ""}
                      </span>
                    </span>
                    <span className="muted small">{formatDate(String(regression.updatedAt ?? regression.createdAt ?? ""))}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ) : null}

      {activeTab === "evidence" ? (
        <div className="stack" role="tabpanel" aria-label="Evidence & CI">
          <section className="panel">
            <div className="panel-head">
              <h2>Evidence &amp; artifacts</h2>
              <div className="page-actions">
                <button type="button" className="btn btn-small" onClick={previewEvidence} disabled={previewBusy}>
                  {previewBusy ? "Loading…" : "Preview evidence report"}
                </button>
                <button type="button" className="btn btn-small" onClick={downloadEvidence} disabled={busy === "evidence"}>
                  {busy === "evidence" ? "Exporting…" : "Download evidence"}
                </button>
                {canEdit && terminal ? (
                  <button type="button" className="btn btn-small" onClick={persistEvidence} disabled={busy === "artifact"}>
                    {busy === "artifact" ? "Storing…" : "Store evidence artifact"}
                  </button>
                ) : null}
              </div>
            </div>
            {artifactsQuery.data?.artifacts.length ? (
              <div className="artifact-list">
                {artifactsQuery.data.artifacts.map((artifact) => (
                  <div key={artifact.id} className="artifact-row">
                    <div>
                      <strong>{artifact.name}</strong>
                      <small className="muted">
                        {artifact.sizeBytes} bytes · sha256 <span className="mono">{artifact.sha256.slice(0, 16)}…</span> ·{" "}
                        {formatDate(artifact.createdAt)}
                      </small>
                    </div>
                    <button
                      type="button"
                      className="btn btn-small"
                      onClick={() => managedApi.downloadArtifact(workspaceId, artifact.id, artifact.name).catch((caught) => setNotice({ tone: "error", text: errorMessage(caught) }))}
                    >
                      Download
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted small">No stored artifacts yet.</p>
            )}
            <div className="policy-strip">
              <strong>Retention &amp; privacy</strong>
              <span>
                Evidence stays in the private workspace store and can be pruned by workspace owners; runs referenced by baseline history are
                retained. Comparisons and evidence exports never include workspace secret values.
              </span>
            </div>
          </section>

          <section className="panel">
            <div className="panel-head">
              <h2>Run in CI</h2>
            </div>
            <div className="ci-command">
              <code>{cliCommand}</code>
              <button type="button" className="btn btn-small" onClick={copyCiCommand}>
                Copy CI command
              </button>
              {copyFeedback ? <span className="muted small">{copyFeedback}</span> : null}
            </div>
          </section>
        </div>
      ) : null}

      <details className="panel events-panel" open={active}>
        <summary>
          <strong>Run events</strong> <span className="muted small">({mergedEvents.length})</span>{" "}
          <span className="chip" data-testid="run-stream-status">
            {streamStatus === "open"
              ? "live stream"
              : streamStatus === "reconnecting"
                ? `reconnecting (${streamReconnects})`
                : streamStatus === "ended"
                  ? "stream ended"
                  : "connecting"}
          </span>
          {streamReconnects > 0 ? (
            <span className="muted small">
              {" "}
              resumed after event {lastEventSeqRef.current} · {streamReconnects} reconnect(s)
            </span>
          ) : null}
        </summary>
        {mergedEvents.length ? (
          <ol className="event-list">
            {mergedEvents.map((event) => (
              <li key={event.seq} data-event-seq={event.seq}>
                <span className="mono muted">{formatDate(event.createdAt)}</span> <strong>{event.type}</strong>{" "}
                <span className="muted small">{JSON.stringify(event.payload)}</span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="muted small">No events recorded yet.</p>
        )}
      </details>

      {rerunOpen ? (
        <Modal title="Rerun suite" onClose={() => setRerunOpen(false)}>
          <div className="stack">
            <p className="muted small" style={{ margin: 0 }}>
              Run <strong>{run.suiteSnapshot.name}</strong> v{run.suiteVersion} against a selected target.
            </p>
            <label className="field">
              <span>Target</span>
              <select aria-label="Rerun target" value={selectedRerunTarget} onChange={(event) => setRerunTarget(event.target.value)}>
                {targets.map((target) => (
                  <option key={target.id} value={target.id}>
                    {target.name}
                  </option>
                ))}
              </select>
            </label>
            <div>
              <Link to="/targets/new" className="small" onClick={() => setRerunOpen(false)}>
                Connect an HTTP agent
              </Link>
            </div>
            <div className="modal-actions">
              <button type="button" className="btn" onClick={() => setRerunOpen(false)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void rerun()} disabled={!selectedRerunTarget || busy === "rerun"}>
                {busy === "rerun" ? "Submitting…" : "Rerun with selected target"}
              </button>
            </div>
          </div>
        </Modal>
      ) : null}

      {promoteOpen ? (
        <Modal title="Promote run to baseline?" onClose={() => setPromoteOpen(false)}>
          <div className="stack">
            <p className="muted small" style={{ margin: 0 }}>
              Make run <code>{run.id.slice(0, 8)}</code> the active baseline for <strong>{run.suiteSnapshot.name}</strong>. The current
              active baseline is conflict-checked; earlier baselines and evidence stay in history.
            </p>
            <label className="field">
              <span>Baseline label</span>
              <input
                type="text"
                placeholder={labelPlaceholder(run.targetSnapshot.name)}
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                maxLength={200}
              />
            </label>
            <div className="modal-actions">
              <button type="button" className="btn" onClick={() => setPromoteOpen(false)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void promote()} disabled={busy === "promote"}>
                {busy === "promote" ? "Saving…" : "Promote to baseline"}
              </button>
            </div>
          </div>
        </Modal>
      ) : null}

      {confirmDeleteRun ? (
        <ConfirmDialog
          title="Delete this run?"
          confirmLabel="Delete run"
          danger
          busy={busy === "delete"}
          onCancel={() => setConfirmDeleteRun(false)}
          onConfirm={() => void deleteRun()}
        >
          This permanently removes the run, its trials and artifacts. Runs referenced by baseline history cannot be deleted until the
          baseline is rolled back or removed.
        </ConfirmDialog>
      ) : null}

      {evidencePreview || evidencePreviewError ? (
        <Modal title="Evidence report preview" onClose={() => { setEvidencePreview(null); setEvidencePreviewError(null); }} wide>
          <div className="stack">
            {evidencePreviewError ? <Notice tone="error">{evidencePreviewError}</Notice> : null}
            {evidencePreview ? (
              <>
                <p className="muted small">
                  {String(evidencePreview.schemaVersion ?? "spectra.evidence")} · immutable run evidence with provenance and grader fingerprints.
                </p>
                <dl className="meta-grid">
                  <div>
                    <dt>Schema</dt>
                    <dd><code>{String(evidencePreview.schemaVersion ?? "—")}</code></dd>
                  </div>
                  <div>
                    <dt>Run</dt>
                    <dd>
                      <code>{String(rec(evidencePreview.run).id ?? run.id)}</code> · {String(rec(evidencePreview.run).status ?? run.status)}
                    </dd>
                  </div>
                  <div>
                    <dt>Trials</dt>
                    <dd>{Array.isArray(evidencePreview.trials) ? evidencePreview.trials.length : detail.trials.length}</dd>
                  </div>
                  <div>
                    <dt>Engine</dt>
                    <dd>
                      {String(rec(evidencePreview.engine).name ?? "canonical")} {String(rec(evidencePreview.engine).version ?? "")}
                    </dd>
                  </div>
                  <div>
                    <dt>Comparison</dt>
                    <dd>
                      {evidencePreview.comparison
                        ? `${String(rec(rec(evidencePreview.comparison).summary).regressed ?? 0)} regressed · compatible ${String(rec(evidencePreview.comparison).compatible ?? "—")}`
                        : "not included"}
                    </dd>
                  </div>
                  <div>
                    <dt>Stored artifacts</dt>
                    <dd>{artifactsQuery.data?.artifacts.length ?? 0} private object(s) with SHA-256 checksums</dd>
                  </div>
                </dl>
                <JsonPreview value={evidencePreview} />
                <div className="page-actions">
                  <button type="button" className="btn" onClick={() => { setEvidencePreview(null); setEvidencePreviewError(null); }}>
                    Close
                  </button>
                  <button type="button" className="btn btn-primary" onClick={() => void downloadEvidence()} disabled={busy === "evidence"}>
                    Download evidence
                  </button>
                </div>
              </>
            ) : null}
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

function labelPlaceholder(targetName: string): string {
  return `e.g. ${targetName} baseline`;
}
