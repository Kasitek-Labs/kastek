import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Button } from "@kasitek-labs/ui/button";
import { DescriptionList, DescriptionListItem } from "@kasitek-labs/ui/description-list";
import { Disclosure } from "@kasitek-labs/ui/disclosure";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@kasitek-labs/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@kasitek-labs/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@kasitek-labs/ui/tabs";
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
  RunCoveragePanel,
  TrialInspectList,
  inspectionComparisonFromManaged,
  inspectionTrialFromManaged,
} from "../components/run-inspection";
import { newIdempotencyKey } from "./Overview";

const ACTIVE_BASELINE_VALUE = "__active_baseline__";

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
          <h1>Jobs</h1>
          <p className="muted">Job history across quick jobs, regression plans, and CI.</p>
        </div>
      </header>

      {sampleError ? <Notice tone="error">{sampleError}</Notice> : null}

      <section className="panel">
        <div className="panel-head">
          <h2>Job history</h2>
        </div>
        <div className="runs-toolbar">
          <Input
            type="search"
            className="runs-search"
            aria-label="Search jobs"
            placeholder="Search suite, target, plan, or job ID…"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
          />
          <div className="inline-filter">
            <span className="muted small">Origin</span>
            <Select value={originFilter} onValueChange={(value) => setOriginFilter(value as RunOriginFilter)}>
              <SelectTrigger aria-label="Filter by origin" size="sm" className="w-[160px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All origins</SelectItem>
                <SelectItem value="plan">Regression plan</SelectItem>
                <SelectItem value="quick">Quick job</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="inline-filter">
            <span className="muted small">Status</span>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger aria-label="Filter by status" size="sm" className="w-[150px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All</SelectItem>
                <SelectItem value="queued">Queued</SelectItem>
                <SelectItem value="running">Running</SelectItem>
                <SelectItem value="completed">Completed</SelectItem>
                <SelectItem value="failed">Failed</SelectItem>
                <SelectItem value="cancelled">Cancelled</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <ErrorBanner error={runsQuery.error} onRetry={runsQuery.reload} />
        {runsQuery.loading && !runsQuery.data ? (
          <Loading />
        ) : runs.length === 0 ? (
          <EmptyState title="No jobs yet">
            <span>Launch a regression plan or run a quick evaluation to start tracking results and baselines.</span>
            {canRun ? (
              <div className="empty-actions">
                <Button type="button" onClick={() => openNewRun()}>
                  New job
                </Button>
                {sampleSuite && sampleTarget ? (
                  <Button type="button" variant="outline" onClick={trySampleRun} disabled={sampleBusy}>
                    {sampleBusy ? "Starting…" : "Try sample job"}
                  </Button>
                ) : null}
              </div>
            ) : null}
          </EmptyState>
        ) : visibleRuns.length === 0 ? (
          <EmptyState title="No matching jobs">
            <span>No jobs match your current search or filters.</span>
            <div className="empty-actions">
              <Button type="button" variant="outline" onClick={clearFilters}>
                Clear filters
              </Button>
            </div>
          </EmptyState>
        ) : (
          <div className="table-wrap">
            <Table className="data-table">
              <TableHeader>
                <TableRow>
                  <TableHead>Job</TableHead>
                  <TableHead>Origin</TableHead>
                  <TableHead>Suite</TableHead>
                  <TableHead>Target</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Pass rate</TableHead>
                  <TableHead>Cost</TableHead>
                  <TableHead>Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleRuns.map((run) => {
                  const origin = resolveRunOrigin(run, executionByRunId);
                  return (
                    <TableRow key={run.id}>
                      <TableCell>
                        <Link to={`/runs/${run.id}`} className="mono">
                          {run.id.slice(0, 8)}
                        </Link>
                      </TableCell>
                      <TableCell>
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
                            <span className="chip">Quick job</span>
                          )}
                          {run.executionMode === "private" ? <span className="chip">Private</span> : null}
                        </span>
                      </TableCell>
                      <TableCell>
                        {run.suiteSnapshot.name} <span className="muted">v{run.suiteVersion}</span>
                      </TableCell>
                      <TableCell>
                        <span className={`kind-badge kind-${run.targetSnapshot.kind}`}>
                          {run.targetSnapshot.kind === "nexus" ? "Nexus" : run.targetSnapshot.kind === "http-json" ? "HTTP" : run.targetSnapshot.kind === "codex" ? "Codex" : run.targetSnapshot.kind === "opencode" ? "OpenCode" : "Fixture"}
                        </span>{" "}
                        {run.targetSnapshot.name}
                      </TableCell>
                      <TableCell>
                        <StatusPill status={run.status} />
                      </TableCell>
                      <TableCell>
                        {run.passRate === null
                          ? `${run.completedCases}/${run.totalCases}`
                          : `${formatPercent(run.passRate)} · ${run.passedCases}/${run.totalCases}`}
                      </TableCell>
                      <TableCell>{formatUsd(run.costUsd)}</TableCell>
                      <TableCell>{formatDate(run.createdAt)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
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

  if (runQuery.loading && !detail) return <Loading label="Loading job…" />;
  if (runQuery.error && !detail) {
    return (
      <div className="page">
        <ErrorBanner error={runQuery.error} onRetry={runQuery.reload} />
        <Link to="/runs">Back to jobs</Link>
      </div>
    );
  }
  if (!run || !detail) return <EmptyState title="Job not found">This job does not exist in this workspace.</EmptyState>;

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
      setNotice({ tone: "info", text: "Job cancelled. Queued and running trials were stopped." });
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
  const runEnvironmentRecord = detail.environment ? rec(detail.environment) : {};
  const runInstallation = runEnvironmentRecord.installation ? rec(runEnvironmentRecord.installation) : {};
  const runInstallationId = String(runEnvironmentRecord.installationId ?? runInstallation.id ?? "");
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
        <Link to="/runs">← Jobs</Link>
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
              Environment-backed {String(environmentInfo?.lifecycle)} job · profile{" "}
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
          {runInstallationId ? (
            <p className="muted small" data-testid="run-installation-identity">
              Pinned installation <strong>{runInstallationId}</strong>
              {runEnvironmentRecord.profileRevision !== undefined || runInstallation.profileRevision !== undefined
                ? ` · profile r${String(runEnvironmentRecord.profileRevision ?? runInstallation.profileRevision)}`
                : ""}
              {runEnvironmentRecord.agentId || runInstallation.agentId ? (
                <> · agent <span className="mono">{String(runEnvironmentRecord.agentId ?? runInstallation.agentId)}</span></>
              ) : null}
              {runEnvironmentRecord.deploymentId || runInstallation.deploymentId ? (
                <> · deployment <span className="mono">{String(runEnvironmentRecord.deploymentId ?? runInstallation.deploymentId)}</span></>
              ) : null}
              {runEnvironmentRecord.connectionId || runInstallation.connectionId ? (
                <> · server <span className="mono">{String(runEnvironmentRecord.connectionId ?? runInstallation.connectionId)}</span></>
              ) : null}
            </p>
          ) : null}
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
            <Button type="button" variant="destructive" size="sm" onClick={cancel} disabled={busy === "cancel"}>
              {busy === "cancel" ? "Cancelling…" : "Cancel job"}
            </Button>
          ) : null}
          {canRun ? (
            <Button type="button" variant="outline" size="sm" onClick={() => setRerunOpen(true)}>
              Rerun
            </Button>
          ) : null}
          {canEdit && run.status === "completed" ? (
            <Button
              type="button"
              size="sm"
              onClick={() => setPromoteOpen(true)}
              disabled={busy === "promote"}
            >
              {detail.activeBaseline?.runId === run.id ? "Update baseline" : "Promote to baseline"}
            </Button>
          ) : null}
          {canEdit && terminal ? (
            <Button type="button" variant="destructive" size="sm" onClick={() => setConfirmDeleteRun(true)} disabled={busy === "delete"}>
              {busy === "delete" ? "Deleting…" : "Delete job"}
            </Button>
          ) : null}
        </div>
      </header>

      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      {active ? (
        <Notice tone="info">
          Job is <strong>{run.status}</strong>. This page refreshes automatically as trials finish.
        </Notice>
      ) : null}
      <RunCoveragePanel
        coverage={run.coverage}
        skippedTasks={run.skippedTasks}
        admission={run.admission}
        executionRecheck={run.executionRecheck}
      />
      {run.status === "cancelled" ? <Notice tone="warning">This job was cancelled. Partial results remain readable.</Notice> : null}
      {run.status === "failed" ? <Notice tone="error">Job failed: {run.error ?? "worker reported a failure"}</Notice> : null}
      {run.status === "completed" && (run.passRate ?? 0) < 1 ? (
        <Notice tone="warning">
          Completed with failures: {run.totalCases - run.passedCases} of {run.totalCases} task(s) did not pass.
        </Notice>
      ) : null}
      {run.status === "queued" && run.reservedCases > 0 ? (
        <p className="muted small">
          Reserved {run.reservedCases} task(s) and {formatUsd(run.reservedCostUsd)} while this job waits for a worker.
        </p>
      ) : null}
      {run.executionMode === "private" || run.privateRunnerId ? (
        <section className="panel stack" data-testid="private-runner-boundary">
          <div className="panel-head">
            <h2>Private runner boundary</h2>
            <span className="chip">runner {run.privateRunnerId ?? "unassigned"}</span>
          </div>
          <p className="muted small">
            <strong>Inputs leaving the workspace:</strong> suite task prompts/inputs, expected outputs, grader definitions, plan IDs, target
            name/kind/config and credential reference names for the {run.totalCases} trial(s) in this job.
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
            {run.passedCases}/{run.totalCases} tasks passed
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
                ? "Active baseline (this job)"
                : "Active baseline for suite"
              : "No active baseline for suite"}
          </small>
        </div>
      </section>

      <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as RunDetailTab)}>
        <div className="run-tabs-bar">
          <TabsList aria-label="Job details">
            <TabsTrigger value="cases">
              Tasks <span className="tab-badge">{trialCounts.total}</span>
            </TabsTrigger>
            <TabsTrigger value="compare">
              Compare &amp; regressions
              {regressedCount > 0 ? (
                <span className="tab-badge tab-badge-danger">{regressedCount} regressed</span>
              ) : linkedRegressions.length > 0 ? (
                <span className="tab-badge">{linkedRegressions.length}</span>
              ) : null}
            </TabsTrigger>
            <TabsTrigger value="evidence">
              Evidence &amp; CI{artifactCount > 0 ? <span className="tab-badge">{artifactCount}</span> : null}
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="cases" aria-label="Tasks">
        <section className="panel">
          <div className="panel-head">
            <h2>Tasks</h2>
            <div className="case-filter-row" role="group" aria-label="Filter tasks by outcome">
              <Button
                type="button"
                variant={caseFilter === "all" ? "default" : "outline"}
                size="sm"
                className={`case-filter-btn ${caseFilter === "all" ? "active" : ""}`}
                aria-pressed={caseFilter === "all"}
                onClick={() => setCaseFilter("all")}
              >
                All ({trialCounts.total})
              </Button>
              <Button
                type="button"
                variant={caseFilter === "failed" ? "default" : "outline"}
                size="sm"
                className={`case-filter-btn ${caseFilter === "failed" ? "active" : ""}`}
                aria-pressed={caseFilter === "failed"}
                onClick={() => setCaseFilter("failed")}
              >
                Failed ({trialCounts.failed})
              </Button>
              <Button
                type="button"
                variant={caseFilter === "passed" ? "default" : "outline"}
                size="sm"
                className={`case-filter-btn ${caseFilter === "passed" ? "active" : ""}`}
                aria-pressed={caseFilter === "passed"}
                onClick={() => setCaseFilter("passed")}
              >
                Passed ({trialCounts.passed})
              </Button>
            </div>
          </div>
          {filteredTrials.length === 0 && sortedTrials.length > 0 ? (
            <EmptyState title="No matching tasks">
              <span>No tasks match the selected outcome filter.</span>
              <div className="empty-actions">
                <Button type="button" variant="outline" size="sm" onClick={() => setCaseFilter("all")}>
                  Show all tasks
                </Button>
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
        </TabsContent>

        <TabsContent value="compare" aria-label="Compare & regressions">
        <div className="stack">
          <section className="panel">
            <div className="panel-head">
              <h2>Baseline comparison</h2>
              {canEdit && run.status === "completed" ? (
                <div className="page-actions">
                  <Button type="button" variant="outline" size="sm" onClick={() => setPromoteOpen(true)} disabled={busy === "promote"}>
                    {detail.activeBaseline?.runId === run.id ? "Update baseline" : "Promote to baseline"}
                  </Button>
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
              <div className="field" style={{ maxWidth: 420 }}>
                <Label htmlFor="run-compare-baseline">Compare against baseline history</Label>
                <Select
                  value={baselineRunId === "" ? ACTIVE_BASELINE_VALUE : baselineRunId}
                  onValueChange={(value) => setBaselineRunId(value === ACTIVE_BASELINE_VALUE ? "" : value)}
                >
                  <SelectTrigger id="run-compare-baseline" aria-label="Compare baseline job" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ACTIVE_BASELINE_VALUE}>
                      Active baseline{detail.activeBaseline ? ` · ${detail.activeBaseline.label}` : ""}
                    </SelectItem>
                    {(baselineHistoryQuery.data?.baselines ?? []).map((baseline: Baseline) => (
                      <SelectItem key={baseline.id} value={baseline.runId}>
                        {baseline.label || "Unlabelled"} · job {baseline.runId.slice(0, 8)} · {formatDate(baseline.createdAt)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            {!terminal ? (
              <EmptyState title="Comparison pending">Comparison becomes available once the job completes.</EmptyState>
            ) : !baselineAvailable ? (
              <EmptyState title="No baseline yet">
                <span>Promote this completed job to baseline to compare future candidates against it.</span>
                {canEdit && run.status === "completed" ? (
                  <div className="empty-actions">
                    <Button type="button" size="sm" onClick={() => setPromoteOpen(true)} disabled={busy === "promote"}>
                      Promote to baseline
                    </Button>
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
                        <Button type="button" variant="outline" size="sm" onClick={() => navigate(`/runs/${comparison.baselineRunId}`)}>
                          Open baseline job
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => downloadTextFile(`${run.id}-comparison.json`, `${JSON.stringify(comparison, null, 2)}\n`)}
                      >
                        Export comparison JSON
                      </Button>
                    </>
                  }
                />
              </>
            ) : compareQuery.loading ? (
              <Loading label="Comparing jobs…" />
            ) : null}
          </section>

          <section className="panel">
            <div className="panel-head">
              <h2>Linked regressions</h2>
              <Button asChild variant="ghost" size="sm">
                <Link to="/triage">Open triage</Link>
              </Button>
            </div>
            <ErrorBanner error={runRegressionsQuery.error} onRetry={runRegressionsQuery.reload} />
            {linkedRegressions.length === 0 ? (
              <p className="muted small">No regression records linked to this job yet. Sync from the job comparison on the regressions page.</p>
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
        </TabsContent>

        <TabsContent value="evidence" aria-label="Evidence & CI">
        <div className="stack">
          <section className="panel">
            <div className="panel-head">
              <h2>Evidence &amp; artifacts</h2>
              <div className="page-actions">
                <Button type="button" variant="outline" size="sm" onClick={previewEvidence} disabled={previewBusy}>
                  {previewBusy ? "Loading…" : "Preview evidence report"}
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={downloadEvidence} disabled={busy === "evidence"}>
                  {busy === "evidence" ? "Exporting…" : "Download evidence"}
                </Button>
                {canEdit && terminal ? (
                  <Button type="button" variant="outline" size="sm" onClick={persistEvidence} disabled={busy === "artifact"}>
                    {busy === "artifact" ? "Storing…" : "Store evidence artifact"}
                  </Button>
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
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => managedApi.downloadArtifact(workspaceId, artifact.id, artifact.name).catch((caught) => setNotice({ tone: "error", text: errorMessage(caught) }))}
                    >
                      Download
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted small">No stored artifacts yet.</p>
            )}
            <div className="policy-strip">
              <strong>Retention &amp; privacy</strong>
              <span>
                Evidence stays in the private workspace store and can be pruned by workspace owners; jobs referenced by baseline history are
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
              <Button type="button" variant="outline" size="sm" onClick={copyCiCommand}>
                Copy CI command
              </Button>
              {copyFeedback ? <span className="muted small">{copyFeedback}</span> : null}
            </div>
          </section>
        </div>
        </TabsContent>
      </Tabs>

      <Disclosure
        className="panel events-panel"
        open={active}
        summary={
          <>
            <strong>Job events</strong> <span className="muted small">({mergedEvents.length})</span>{" "}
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
          </>
        }
      >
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
      </Disclosure>

      {rerunOpen ? (
        <Modal title="Rerun suite" onClose={() => setRerunOpen(false)}>
          <div className="stack">
            <p className="muted small" style={{ margin: 0 }}>
              Run <strong>{run.suiteSnapshot.name}</strong> v{run.suiteVersion} against a selected target.
            </p>
            <div className="field">
              <Label htmlFor="run-rerun-target">Target</Label>
              <Select value={selectedRerunTarget} onValueChange={setRerunTarget}>
                <SelectTrigger id="run-rerun-target" aria-label="Rerun target" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {targets.map((target) => (
                    <SelectItem key={target.id} value={target.id}>
                      {target.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Link to="/targets/new" className="small" onClick={() => setRerunOpen(false)}>
                Connect an HTTP agent
              </Link>
            </div>
            <div className="modal-actions">
              <Button type="button" variant="outline" onClick={() => setRerunOpen(false)}>
                Cancel
              </Button>
              <Button type="button" onClick={() => void rerun()} disabled={!selectedRerunTarget || busy === "rerun"}>
                {busy === "rerun" ? "Submitting…" : "Rerun with selected target"}
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}

      {promoteOpen ? (
        <Modal title="Promote job to baseline?" onClose={() => setPromoteOpen(false)}>
          <div className="stack">
            <p className="muted small" style={{ margin: 0 }}>
              Make job <code>{run.id.slice(0, 8)}</code> the active baseline for <strong>{run.suiteSnapshot.name}</strong>. The current
              active baseline is conflict-checked; earlier baselines and evidence stay in history.
            </p>
            <div className="field">
              <Label htmlFor="run-promote-label">Baseline label</Label>
              <Input
                id="run-promote-label"
                type="text"
                placeholder={labelPlaceholder(run.targetSnapshot.name)}
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                maxLength={200}
              />
            </div>
            <div className="modal-actions">
              <Button type="button" variant="outline" onClick={() => setPromoteOpen(false)}>
                Cancel
              </Button>
              <Button type="button" onClick={() => void promote()} disabled={busy === "promote"}>
                {busy === "promote" ? "Saving…" : "Promote to baseline"}
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}

      {confirmDeleteRun ? (
        <ConfirmDialog
          title="Delete this job?"
          confirmLabel="Delete job"
          danger
          busy={busy === "delete"}
          onCancel={() => setConfirmDeleteRun(false)}
          onConfirm={() => void deleteRun()}
        >
          This permanently removes the job, its trials and artifacts. Jobs referenced by baseline history cannot be deleted until the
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
                  {String(evidencePreview.schemaVersion ?? "spectra.evidence")} · immutable job evidence with provenance and grader fingerprints.
                </p>
                <DescriptionList>
                  <DescriptionListItem term="Schema">
                    <code>{String(evidencePreview.schemaVersion ?? "—")}</code>
                  </DescriptionListItem>
                  <DescriptionListItem term="Job">
                    <code>{String(rec(evidencePreview.run).id ?? run.id)}</code> · {String(rec(evidencePreview.run).status ?? run.status)}
                  </DescriptionListItem>
                  <DescriptionListItem term="Trials">
                    {Array.isArray(evidencePreview.trials) ? evidencePreview.trials.length : detail.trials.length}
                  </DescriptionListItem>
                  <DescriptionListItem term="Engine">
                    {String(rec(evidencePreview.engine).name ?? "canonical")} {String(rec(evidencePreview.engine).version ?? "")}
                  </DescriptionListItem>
                  <DescriptionListItem term="Comparison">
                    {evidencePreview.comparison
                      ? `${String(rec(rec(evidencePreview.comparison).summary).regressed ?? 0)} regressed · compatible ${String(rec(evidencePreview.comparison).compatible ?? "—")}`
                      : "not included"}
                  </DescriptionListItem>
                  <DescriptionListItem term="Stored artifacts">
                    {artifactsQuery.data?.artifacts.length ?? 0} private object(s) with SHA-256 checksums
                  </DescriptionListItem>
                </DescriptionList>
                <JsonPreview value={evidencePreview} />
                <div className="page-actions">
                  <Button type="button" variant="outline" onClick={() => { setEvidencePreview(null); setEvidencePreviewError(null); }}>
                    Close
                  </Button>
                  <Button type="button" onClick={() => void downloadEvidence()} disabled={busy === "evidence"}>
                    Download evidence
                  </Button>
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
