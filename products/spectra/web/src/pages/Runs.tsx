import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useSpectra } from "../state/session";
import { errorMessage, hasRole, managedApi } from "../lib/managed";
import { useQuery } from "../lib/useQuery";
import type { Baseline, CaseComparison, Grader, RunComparison, SuitePreviewResult, Trial } from "../lib/types";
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
  const workspaceId = activeWorkspace!.id;
  const navigate = useNavigate();
  const canRun = hasRole(activeWorkspace!.role, "runner");

  const [tick, setTick] = useState(0);
  const runsQuery = useQuery(["runs", workspaceId, epoch, tick], (signal) => managedApi.runs(workspaceId, 100, signal));
  const suitesQuery = useQuery(["runs-suites", workspaceId, epoch], (signal) => managedApi.suites(workspaceId, signal));
  const targetsQuery = useQuery(["runs-targets", workspaceId, epoch], (signal) => managedApi.targets(workspaceId, signal));

  const runs = runsQuery.data?.runs ?? [];
  const hasActive = runs.some((run) => run.status === "queued" || run.status === "running");
  useEffect(() => {
    if (!hasActive) return;
    const timer = setTimeout(() => setTick((value) => value + 1), 1500);
    return () => clearTimeout(timer);
  }, [hasActive, tick]);

  const [searchParams] = useSearchParams();
  const requestedTarget = searchParams.get("target") ?? "";
  const suites = suitesQuery.data?.suites ?? [];
  const targets = targetsQuery.data?.targets ?? [];
  const [suiteId, setSuiteId] = useState("");
  const [targetId, setTargetId] = useState(requestedTarget);
  useEffect(() => {
    if (requestedTarget) setTargetId(requestedTarget);
  }, [requestedTarget]);
  const [statusFilter, setStatusFilter] = useState("all");
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const chosenSuite = suites.find((suite) => suite.id === suiteId) ?? suites[0] ?? null;
  const chosenTarget = targets.find((target) => target.id === targetId) ?? targets[0] ?? null;
  const visibleRuns = useMemo(
    () => (statusFilter === "all" ? runs : runs.filter((run) => run.status === statusFilter)),
    [runs, statusFilter],
  );
  const previewQuery = useQuery(
    ["run-plan-preview", workspaceId, chosenSuite?.id ?? "", chosenSuite?.version ?? 0],
    (signal) =>
      managedApi.previewSuite(
        workspaceId,
        { name: chosenSuite!.name, description: chosenSuite!.description, cases: chosenSuite!.cases },
        signal,
      ),
    canRun && Boolean(chosenSuite),
  );

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!chosenSuite || !chosenTarget) return;
    setBusy(true);
    setSubmitError(null);
    try {
      const result = await managedApi.submitRun(workspaceId, chosenSuite.id, chosenTarget.id, newIdempotencyKey());
      navigate(`/runs/${result.run.id}`);
    } catch (caught) {
      setSubmitError(errorMessage(caught));
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Runs</span>
          <h1>Evaluations</h1>
          <p className="muted">Every submission pins its suite version, target snapshot and policy at queue time.</p>
        </div>
        <button type="button" className="btn btn-small" onClick={runsQuery.reload}>
          Refresh
        </button>
      </header>

      {canRun ? (
        <section className="panel">
          <div className="panel-head">
            <h2>Submit a run</h2>
          </div>
          {submitError ? <Notice tone="error">{submitError}</Notice> : null}
          <form className="run-form run-form-inline" onSubmit={submit}>
            <label className="field">
              <span>Suite</span>
              <select aria-label="Run suite" value={chosenSuite?.id ?? ""} onChange={(event) => setSuiteId(event.target.value)}>
                {suites.map((suite) => (
                  <option key={suite.id} value={suite.id}>
                    {suite.name} · v{suite.version}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Target</span>
              <select aria-label="Run target" value={chosenTarget?.id ?? ""} onChange={(event) => setTargetId(event.target.value)}>
                {targets.map((target) => (
                  <option key={target.id} value={target.id}>
                    {target.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || !chosenSuite || !chosenTarget || (previewQuery.data ? !previewQuery.data.ok : false)}
            >
              {busy ? "Submitting…" : "Run evaluation"}
            </button>
          </form>
          <div className="run-plan-preview">
            <h3>Compiled plan preview</h3>
            {previewQuery.loading && !previewQuery.data ? <Loading label="Compiling canonical plan preview…" /> : null}
            {previewQuery.error ? <ErrorBanner error={previewQuery.error} onRetry={previewQuery.reload} /> : null}
            {previewQuery.data ? (
              <>
                <p className={previewQuery.data.ok ? "muted small" : "muted small"}>
                  {previewQuery.data.ok
                    ? `Ready: ${previewQuery.data.trialIds.length} planned trial(s)${previewQuery.data.digest ? ` · plan digest ${previewQuery.data.digest.slice(0, 16)}…` : ""}`
                    : "Plan compilation found blockers. Resolve them in the suite before submitting."}
                </p>
                {previewQuery.data.blockers.length > 0 ? (
                  <Notice tone="error">
                    <strong>Blockers:</strong> {previewQuery.data.blockers.map((blocker) => blocker.message).join(" ")}
                  </Notice>
                ) : null}
                {previewQuery.data.warnings.length > 0 ? (
                  <Notice tone="warning">
                    <strong>Warnings:</strong> {previewQuery.data.warnings.map((warning) => warning.message).join(" ")}
                  </Notice>
                ) : null}
              </>
            ) : null}
          </div>
        </section>
      ) : null}

      <section className="panel">
        <div className="panel-head">
          <h2>Run history</h2>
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
        ) : visibleRuns.length === 0 ? (
          <EmptyState title="No runs match">Submit a run above or clear the status filter.</EmptyState>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Run</th>
                  <th>Suite</th>
                  <th>Target</th>
                  <th>Status</th>
                  <th>Cases</th>
                  <th>Pass rate</th>
                  <th>Cost</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {visibleRuns.map((run) => (
                  <tr key={run.id}>
                    <td>
                      <Link to={`/runs/${run.id}`} className="mono">
                        {run.id.slice(0, 8)}
                      </Link>
                    </td>
                    <td>
                      {run.suiteSnapshot.name} <span className="muted">v{run.suiteVersion}</span>
                    </td>
                    <td>{run.targetSnapshot.name}</td>
                    <td>
                      <StatusPill status={run.status} />
                    </td>
                    <td>
                      {run.completedCases}/{run.totalCases}
                    </td>
                    <td>{run.passRate === null ? "—" : `${run.passedCases}/${run.totalCases} · ${formatPercent(run.passRate)}`}</td>
                    <td>{formatUsd(run.costUsd)}</td>
                    <td>{formatDate(run.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function comparisonTone(classification: string): string {
  if (classification === "regressed") return "cmp-regressed";
  if (classification === "improved") return "cmp-improved";
  if (classification === "unchanged_pass") return "cmp-pass";
  if (classification === "unchanged_fail") return "cmp-fail";
  return "cmp-neutral";
}

function ComparisonView({
  comparison,
  onBaselineRun,
}: {
  comparison: RunComparison;
  onBaselineRun?: (runId: string) => void;
}) {
  return (
    <div className="comparison">
      <div className="comparison-summary">
        <span className="chip">total {comparison.summary.total}</span>
        <span className="chip chip-regressed">{comparison.summary.regressed} regressed</span>
        <span className="chip chip-improved">{comparison.summary.improved} improved</span>
        <span className="chip">{comparison.summary.unchangedPass} unchanged pass</span>
        <span className="chip">{comparison.summary.unchangedFail} unchanged fail</span>
        {comparison.summary.added > 0 ? <span className="chip">{comparison.summary.added} added</span> : null}
        {comparison.summary.removed > 0 ? <span className="chip">{comparison.summary.removed} removed</span> : null}
      </div>
      {!comparison.compatible ? (
        <Notice tone="warning">
          <strong>Incompatible comparison.</strong> {comparison.reasons.join(" ")}
        </Notice>
      ) : null}
      {comparison.reasons.length > 0 && comparison.compatible ? (
        <p className="muted small">Notes: {comparison.reasons.join(" ")}</p>
      ) : null}
      <div className="comparison-cases">
        {comparison.cases.map((entry: CaseComparison) => (
          <article key={entry.caseId} className={`compare-case ${comparisonTone(entry.classification)}`}>
            <header>
              <div>
                <strong>{entry.title}</strong> <code className="muted">{entry.caseId}</code>
              </div>
              <span className={`classification ${comparisonTone(entry.classification)}`}>{entry.classification.replaceAll("_", " ")}</span>
            </header>
            <p className="compare-explanation">{entry.explanation}</p>
            {entry.classification === "regressed" || entry.classification === "improved" ? (
              <div className="actual-grid">
                <div>
                  <small>baseline reply ({entry.baselineStatus})</small>
                  <pre>{entry.baselineActual ?? "(no reply)"}</pre>
                </div>
                <div>
                  <small>candidate reply ({entry.candidateStatus})</small>
                  <pre>{entry.candidateActual ?? "(no reply)"}</pre>
                </div>
              </div>
            ) : null}
            {entry.classification === "incompatible" && (entry.baselineActual || entry.candidateActual) ? (
              <div className="actual-grid">
                <div>
                  <small>baseline reply</small>
                  <pre>{entry.baselineActual ?? "(no reply)"}</pre>
                </div>
                <div>
                  <small>candidate reply</small>
                  <pre>{entry.candidateActual ?? "(no reply)"}</pre>
                </div>
              </div>
            ) : null}
            <footer className="compare-footer">
              <span className="muted small">expected: {entry.expected}</span>
              {onBaselineRun && entry.baselineStatus !== "missing" ? null : null}
            </footer>
          </article>
        ))}
      </div>
      {onBaselineRun && comparison.baselineRunId ? (
        <button type="button" className="btn btn-small" onClick={() => onBaselineRun(comparison.baselineRunId!)}>
          Open baseline run
        </button>
      ) : null}
    </div>
  );
}

export { ComparisonView };

function TrialCard({ trial, classification }: { trial: Trial; classification?: string }) {
  const failed = trial.status === "failed" || trial.status === "error";
  return (
    <article className={`trial-card ${failed ? "trial-failed" : trial.status === "passed" ? "trial-passed" : ""}`}>
      <header className="trial-head">
        <div>
          <strong>{trial.caseTitle}</strong> <code className="muted">{trial.caseId}</code>
        </div>
        <div className="trial-pills">
          {classification === "regressed" ? <span className="classification cmp-regressed">regressed</span> : null}
          {classification === "improved" ? <span className="classification cmp-improved">improved</span> : null}
          <StatusPill status={trial.status} />
        </div>
      </header>
      <dl className="trial-fields">
        <div>
          <dt>Input</dt>
          <dd>{trial.input}</dd>
        </div>
        <div>
          <dt>Expected</dt>
          <dd>{trial.expected}</dd>
        </div>
        <div>
          <dt>Actual</dt>
          <dd>{trial.actual !== null ? trial.actual : trial.status === "error" ? "(execution error)" : "(no reply yet)"}</dd>
        </div>
      </dl>
      {trial.grades.length > 0 ? (
        <ul className="grade-list">
          {trial.grades.map((grade, index) => (
            <li key={index} className={grade.passed ? "grade pass" : "grade fail"}>
              {grade.passed ? "Pass" : "Fail"} · {grade.message}
            </li>
          ))}
        </ul>
      ) : null}
      {trial.error ? <Notice tone="error">{trial.error}</Notice> : null}
      <footer className="trial-meta muted small">
        <span>Grader: {graderSummary(trial.grader)}</span>
        <span>Attempt {trial.attempt}</span>
        <span>Latency {trial.latencyMs !== null ? `${trial.latencyMs} ms` : "—"}</span>
        <span>Cost {trial.costUsd !== null ? formatUsd(trial.costUsd) : "—"}</span>
      </footer>
    </article>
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
  const [rerunTarget, setRerunTarget] = useState("");
  const [baselineRunId, setBaselineRunId] = useState("");
  const [confirmPromote, setConfirmPromote] = useState(false);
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
    setRerunTarget("");
    setBaselineRunId("");
    setConfirmPromote(false);
    setConfirmDeleteRun(false);
    setEvidencePreview(null);
    setEvidencePreviewError(null);
    setPreviewBusy(false);
    setCopyFeedback(null);
  }, [runId]);

  const comparison = compareQuery.data?.comparison ?? null;
  const classificationByCase = useMemo(() => {
    const map = new Map<string, string>();
    for (const entry of comparison?.cases ?? []) map.set(entry.caseId, entry.classification);
    return map;
  }, [comparison]);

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
    } catch (caught) {
      setNotice({ tone: "error", text: errorMessage(caught) });
      // A conflict means another request moved the active baseline. Reload so
      // the user sees the new current baseline before retrying explicitly.
      if (/Active baseline changed/i.test(errorMessage(caught))) {
        setCompareTick((value) => value + 1);
        runQuery.reload();
      }
    } finally {
      setBusy(null);
      setConfirmPromote(false);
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

  const rerun = async () => {
    if (!rerunTarget) return;
    setBusy("rerun");
    setNotice(null);
    try {
      const result = await managedApi.submitRun(workspaceId, run.suiteId, rerunTarget, newIdempotencyKey());
      navigate(`/runs/${result.run.id}`);
    } catch (caught) {
      setNotice({ tone: "error", text: errorMessage(caught) });
      setBusy(null);
    }
  };

  const targets = targetsQuery.data?.targets ?? [];
  const selectedRerunTarget = rerunTarget || targets[0]?.id || "";

  return (
    <div className="page">
      <div className="breadcrumb">
        <Link to="/runs">← Runs</Link>
      </div>
      <header className="page-head">
        <div>
          <span className="eyebrow">Run</span>
          <h1>
            <span className="mono">{run.id.slice(0, 8)}</span> <StatusPill status={run.status} />
          </h1>
          <p className="muted">
            {run.suiteSnapshot.name} v{run.suiteVersion} against {run.targetSnapshot.name}
            {run.targetSnapshot.kind === "http-json" ? " (HTTP JSON)" : " (sample fixture)"}
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-small" onClick={() => setTick((value) => value + 1)}>
            Refresh
          </button>
          {canRun && active ? (
            <button type="button" className="btn btn-danger btn-small" onClick={cancel} disabled={busy === "cancel"}>
              {busy === "cancel" ? "Cancelling…" : "Cancel run"}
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
          <small>HTTP trials metered at $0.001</small>
        </div>
        <div className="stat-card">
          <span className="stat-label">Submitted</span>
          <strong className="stat-date">{formatDate(run.createdAt)}</strong>
          <small>{run.completedAt ? `completed ${formatDate(run.completedAt)}` : run.startedAt ? `started ${formatDate(run.startedAt)}` : "waiting for worker"}</small>
        </div>
        <div className="stat-card">
          <span className="stat-label">Baseline at submission</span>
          <strong className="stat-date">{run.baselineRunId ? <Link to={`/runs/${run.baselineRunId}`} className="mono">{run.baselineRunId.slice(0, 8)}</Link> : "None"}</strong>
          <small>{detail.activeBaseline ? `Active: ${detail.activeBaseline.label}` : "No active baseline for suite"}</small>
        </div>
      </section>

      {terminal ? (
        <section className="panel">
          <div className="panel-head">
            <h2>Baseline &amp; comparison</h2>
            <div className="page-actions">
              <button type="button" className="btn btn-small" onClick={previewEvidence} disabled={previewBusy}>
                {previewBusy ? "Loading…" : "Preview evidence report"}
              </button>
              <button type="button" className="btn btn-small" onClick={downloadEvidence} disabled={busy === "evidence"}>
                {busy === "evidence" ? "Exporting…" : "Download evidence"}
              </button>
              {canEdit ? (
                <button type="button" className="btn btn-small btn-primary" onClick={persistEvidence} disabled={busy === "artifact"}>
                  {busy === "artifact" ? "Storing…" : "Store evidence artifact"}
                </button>
              ) : null}
            </div>
          </div>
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
          {!baselineAvailable ? (
            <EmptyState title="No baseline yet">
              Promote this completed run to baseline to compare future candidates against it.
            </EmptyState>
          ) : comparison ? (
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
              <ComparisonView comparison={comparison} onBaselineRun={(id) => navigate(`/runs/${id}`)} />
              <div className="page-actions">
                <button
                  type="button"
                  className="btn btn-small"
                  onClick={() => downloadTextFile(`${run.id}-comparison.json`, `${JSON.stringify(comparison, null, 2)}\n`)}
                >
                  Export comparison JSON
                </button>
              </div>
            </>
          ) : compareQuery.loading ? (
            <Loading label="Comparing runs…" />
          ) : null}

          {canEdit && run.status === "completed" ? (
            <div className="promote-row">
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
              <button type="button" className="btn btn-primary" onClick={() => setConfirmPromote(true)} disabled={busy === "promote"}>
                {busy === "promote" ? "Saving…" : detail.activeBaseline?.runId === run.id ? "Update active baseline label" : "Promote run to baseline"}
              </button>
            </div>
          ) : null}
          {detail.activeBaseline ? (
            <p className="muted small">
              Active baseline for this suite: <strong>{detail.activeBaseline.label}</strong>{" "}
              <Link to={`/runs/${detail.activeBaseline.runId}`} className="mono">
                {detail.activeBaseline.runId.slice(0, 8)}
              </Link>
            </p>
          ) : null}

          {artifactsQuery.data?.artifacts.length ? (
            <div className="artifact-list">
              <h3>Private evidence artifacts</h3>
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
          ) : null}
          <div className="evidence-regressions">
            <h3>Linked regressions</h3>
            <ErrorBanner error={runRegressionsQuery.error} onRetry={runRegressionsQuery.reload} />
            {(runRegressionsQuery.data?.regressions.length ?? 0) === 0 ? (
              <p className="muted small">No regression records linked to this run yet. Sync from the run comparison on the regressions page.</p>
            ) : (
              <ul className="simple-list">
                {runRegressionsQuery.data!.regressions.map((regression) => (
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
          </div>
          <div className="policy-strip">
            <strong>Retention &amp; privacy</strong>
            <span>
              Evidence stays in the private workspace store and can be pruned by workspace owners; runs referenced by baseline history are
              retained. Comparisons and evidence exports never include workspace secret values.
            </span>
          </div>
          <div className="ci-command">
            <code>{cliCommand}</code>
            <button type="button" className="btn btn-small" onClick={copyCiCommand}>
              Copy CI command
            </button>
            {copyFeedback ? <span className="muted small">{copyFeedback}</span> : null}
          </div>
        </section>
      ) : null}

      {canRun ? (
        <section className="panel">
          <div className="panel-head">
            <h2>Rerun this suite</h2>
          </div>
          <p className="muted small">Change the agent under test and rerun the same suite to see regressions against the active baseline.</p>
          <div className="run-form run-form-inline">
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
            <button type="button" className="btn" onClick={rerun} disabled={!selectedRerunTarget || busy === "rerun"}>
              {busy === "rerun" ? "Submitting…" : "Rerun with selected target"}
            </button>
            <Link to="/targets/new" className="btn btn-ghost">
              Connect an HTTP agent
            </Link>
          </div>
        </section>
      ) : null}

      <section className="panel">
        <div className="panel-head">
          <h2>Per-case evidence</h2>
          <span className="muted small">
            {detail.trials.filter((trial) => trial.status === "passed").length}/{detail.trials.length} passing
          </span>
        </div>
        <div className="trial-list">
          {detail.trials
            .slice()
            .sort((a, b) => a.position - b.position)
            .map((trial) => (
              <TrialCard key={trial.id} trial={trial} classification={classificationByCase.get(trial.caseId)} />
            ))}
        </div>
      </section>

      <details className="panel events-panel">
        <summary>
          <strong>Run events</strong> <span className="muted small">({eventsQuery.data?.events.length ?? 0})</span>
        </summary>
        {eventsQuery.data?.events.length ? (
          <ol className="event-list">
            {eventsQuery.data.events.map((event) => (
              <li key={event.id}>
                <span className="mono muted">{formatDate(event.createdAt)}</span> <strong>{event.type}</strong>{" "}
                <span className="muted small">{JSON.stringify(event.payload)}</span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="muted small">No events recorded yet.</p>
        )}
      </details>

      {confirmPromote ? (
        <ConfirmDialog
          title="Promote run to baseline?"
          confirmLabel="Promote to baseline"
          busy={busy === "promote"}
          onCancel={() => setConfirmPromote(false)}
          onConfirm={() => void promote()}
        >
          <p className="muted">
            Make run <code>{run.id.slice(0, 8)}</code> the active baseline for <strong>{run.suiteSnapshot.name}</strong>
            {label.trim() ? (
              <>
                {" "}
                with label <strong>{label.trim()}</strong>
              </>
            ) : null}
            . The current active baseline is conflict-checked; earlier baselines and evidence stay in history.
          </p>
        </ConfirmDialog>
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
