import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { useSpectra } from "../state/session";
import { DirectError, directApi, downloadDirectFile } from "../lib/direct";
import { useQuery } from "../lib/useQuery";
import type {
  DirectBaseline,
  DirectCompareOutput,
  DirectConnection,
  DirectResultDetail,
  DirectResultEntry,
  DirectSuiteDetail,
} from "../lib/types";
import { EmptyState, ErrorBanner, errorText, formatDate, formatUsd, Loading, Notice, StatusPill } from "../components/ui";
import { ConfirmDialog, downloadTextFile } from "../components/workflow";
import {
  ComparisonInspect,
  TrialInspectList,
  inspectionComparisonFromDirect,
  inspectionTrialFromRaw,
} from "../components/run-inspection";

interface DirectContextProps {
  connection: DirectConnection;
  token: string;
}

function useDirectSession() {
  const { revokeDirect } = useSpectra();
  const navigate = useNavigate();
  return (caught: unknown) => {
    if (caught instanceof DirectError && ["unauthorized", "revoked", "reauth_required"].includes(caught.code)) {
      revokeDirect();
      navigate("/servers?revoked=1");
    }
    return caught;
  };
}

function DirectSummary({
  summary,
}: {
  summary: Record<string, unknown> | null | undefined;
}) {
  if (!summary) return null;
  const totalTasks = Number(summary.totalTasks ?? 0);
  const totalTrials = Number(summary.totalTrials ?? 0);
  const passAt1 = Number(summary.passAt1 ?? 0);
  const passAtK = Number(summary.passAtK ?? passAt1);
  const cost = Number(summary.costUsd ?? 0);
  const tasks = Array.isArray(summary.tasks) ? (summary.tasks as Array<Record<string, unknown>>) : [];
  return (
    <div className="direct-summary">
      <div className="stat-grid stat-grid-tight">
        <div className="stat-card">
          <span className="stat-label">Status</span>
          <strong className="stat-date">{String(summary.status ?? "—")}</strong>
          <small>{String(summary.runId ?? "").slice(0, 8)}</small>
        </div>
        <div className="stat-card">
          <span className="stat-label">Pass@1</span>
          <strong>{`${Math.round(passAt1 * 1000) / 10}%`}</strong>
          <small>
            pass@k {Math.round(passAtK * 1000) / 10}% · {totalTasks} task(s) · {totalTrials} trial(s)
          </small>
        </div>
        <div className="stat-card">
          <span className="stat-label">Cost</span>
          <strong>{formatUsd(cost)}</strong>
          <small>{summary.targetId ? `target ${String(summary.targetId)}` : ""}</small>
        </div>
      </div>
      {tasks.length > 0 ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Case</th>
                <th>Attempts</th>
                <th>Passed</th>
                <th>Pass@k</th>
              </tr>
            </thead>
            <tbody>
              {tasks.map((task) => (
                <tr key={String(task.taskId)}>
                  <td>
                    <strong>{String(task.title ?? task.taskId)}</strong> <code className="muted">{String(task.taskId)}</code>
                  </td>
                  <td>{String(task.attempts ?? "—")}</td>
                  <td>{String(task.passed ?? "—")}</td>
                  <td>{task.passAtK !== undefined ? `${Math.round(Number(task.passAtK) * 1000) / 10}%` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

/* ---------------------------------------------------------------- workspace */

function DirectWorkspace({ connection, token }: DirectContextProps) {
  const { activeDirectPermissions } = useSpectra();
  const canRun = activeDirectPermissions.includes("run");
  const canWrite = activeDirectPermissions.includes("write");
  const handle = useDirectSession();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const requestedTarget = searchParams.get("target") ?? "";
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);

  const suitesQuery = useQuery(["direct-suites", connection.id], async (signal) => {
    try {
      return await directApi.suites(connection, token, { signal });
    } catch (caught) {
      throw handle(caught);
    }
  });
  const targetsQuery = useQuery(["direct-targets", connection.id], async (signal) => {
    try {
      return await directApi.targets(connection, token, { signal });
    } catch (caught) {
      throw handle(caught);
    }
  });

  const suites = useMemo(() => suitesQuery.data?.suites ?? [], [suitesQuery.data]);
  const targets = useMemo(() => targetsQuery.data?.targets ?? [], [targetsQuery.data]);
  const [selectedSuiteId, setSelectedSuiteId] = useState("");
  const selectedSuite = suites.find((suite) => suite.id === selectedSuiteId) ?? suites[0] ?? null;
  const selectedSuiteKey = selectedSuite?.id ?? "";

  const detailQuery = useQuery(
    ["direct-suite-detail", connection.id, selectedSuiteKey, selectedSuite?.path ?? ""],
    async (signal) => {
      try {
        return await directApi.suite(connection, token, selectedSuiteKey, { signal });
      } catch (caught) {
        throw handle(caught);
      }
    },
    Boolean(selectedSuite),
  );
  const baselinesQuery = useQuery(
    ["direct-baselines", connection.id, selectedSuiteKey],
    async (signal) => {
      try {
        return await directApi.baselines(connection, token, selectedSuiteKey, { signal });
      } catch (caught) {
        throw handle(caught);
      }
    },
    Boolean(selectedSuite),
  );

  const [targetPath, setTargetPath] = useState(requestedTarget);
  useEffect(() => {
    if (requestedTarget) setTargetPath(requestedTarget);
  }, [requestedTarget]);
  const chosenTarget =
    targets.find((target) => target.path === targetPath || target.id === targetPath) ?? targets[0] ?? null;
  const planPreviewQuery = useQuery(
    ["direct-plan-preview", connection.id, selectedSuiteKey, detailQuery.data?.hash ?? ""],
    async (signal) => {
      const detail = detailQuery.data;
      if (!detail) return null;
      try {
        const result = await directApi.planSuite(connection, token, {
          suite: detail.suite,
          targetId: chosenTarget?.id,
          signal,
        } as Record<string, unknown>);
        const plan = (result.plan && typeof result.plan === "object" ? result.plan : result) as Record<string, unknown>;
        const manifest = Array.isArray(plan.manifest) ? plan.manifest : [];
        return {
          ok: Boolean(result.ok ?? plan.ok ?? true),
          planned: manifest.length,
          blockers: Array.isArray(plan.blockers)
            ? plan.blockers.map((entry) => String((entry as Record<string, unknown>)?.message ?? (entry as Record<string, unknown>)?.code ?? entry))
            : [],
          warnings: Array.isArray(plan.warnings)
            ? plan.warnings.map((entry) => String((entry as Record<string, unknown>)?.message ?? (entry as Record<string, unknown>)?.code ?? entry))
            : [],
          digest: typeof plan.digest === "string" ? plan.digest : null,
        };
      } catch (caught) {
        if (caught instanceof DirectError && caught.payload && typeof caught.payload.plan === "object" && caught.payload.plan) {
          const plan = caught.payload.plan as Record<string, unknown>;
          const manifest = Array.isArray(plan.manifest) ? plan.manifest : [];
          return {
            ok: false,
            planned: manifest.length,
            blockers: Array.isArray(plan.blockers)
              ? plan.blockers.map((entry) => String((entry as Record<string, unknown>)?.message ?? (entry as Record<string, unknown>)?.code ?? entry))
              : [caught.message],
            warnings: Array.isArray(plan.warnings)
              ? plan.warnings.map((entry) => String((entry as Record<string, unknown>)?.message ?? (entry as Record<string, unknown>)?.code ?? entry))
              : [],
            digest: typeof plan.digest === "string" ? plan.digest : null,
          };
        }
        throw handle(caught);
      }
    },
    Boolean(detailQuery.data && chosenTarget),
  );
  const [trials, setTrials] = useState("1");
  const [starting, setStarting] = useState(false);
  const [runId, setRunId] = useState<string | null>(null);
  const [runStatus, setRunStatus] = useState<{
    id: string;
    status: string;
    summary?: Record<string, unknown> | null;
    bundle?: string | null;
    log?: string[];
  } | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [promoting, setPromoting] = useState(false);
  const [confirmPromote, setConfirmPromote] = useState(false);

  useEffect(() => {
    if (!runId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const status = await directApi.runStatus(connection, token, runId);
        if (cancelled) return;
        setRunStatus(status);
        if (!["completed", "failed", "cancelled"].includes(status.status)) {
          timer = setTimeout(poll, 1000);
        }
      } catch (caught) {
        if (cancelled) return;
        const handled = handle(caught);
        setRunError(errorText(handled));
      }
    };
    void poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId, connection.id, token]);

  const startRun = async (event: FormEvent) => {
    event.preventDefault();
    const detail = detailQuery.data;
    if (!detail || !chosenTarget) return;
    if (!canRun) {
      setRunError("This pairing does not include the run permission.");
      return;
    }
    setStarting(true);
    setNotice(null);
    setRunError(null);
    setRunStatus(null);
    setRunId(null);
    try {
      const result = await directApi.startRun(connection, token, {
        suite: detail.path,
        target: chosenTarget.path,
        trials: Math.max(1, Math.min(10, Number(trials) || 1)),
      });
      setRunId(result.id);
      setRunStatus({ id: result.id, status: "running" });
    } catch (caught) {
      const handled = handle(caught);
      setRunError(errorText(handled));
    } finally {
      setStarting(false);
    }
  };

  const stopRun = async () => {
    if (!runId) return;
    try {
      await directApi.stopRun(connection, token, runId);
      setRunError("Stop requested. The server will report the final state shortly.");
    } catch (caught) {
      const handled = handle(caught);
      setRunError(errorText(handled));
    }
  };

  const summaryRunId = typeof runStatus?.summary?.runId === "string" ? runStatus.summary.runId : null;
  const summaryBundle = runStatus?.bundle ?? null;

  const promote = async () => {
    const detail = detailQuery.data;
    if (!detail || !summaryRunId) return;
    setPromoting(true);
    setNotice(null);
    try {
      const result = await directApi.promoteBaseline(connection, token, {
        suiteId: detail.suite.id,
        runId: summaryRunId,
        label: label.trim() || undefined,
      });
      setNotice({ tone: "success", text: `Baseline saved on your server for run ${summaryRunId.slice(0, 8)}.` });
      setLabel("");
      baselinesQuery.reload();
      void result;
    } catch (caught) {
      const handled = handle(caught);
      setNotice({ tone: "error", text: errorText(handled) });
    } finally {
      setPromoting(false);
      setConfirmPromote(false);
    }
  };

  const detail: DirectSuiteDetail | null = detailQuery.data ?? null;
  const suiteError = suitesQuery.error ?? targetsQuery.error;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Direct workspace</span>
          <h1>{connection.workspaceName}</h1>
          <p className="muted">
            {connection.name} · <code>{connection.baseUrl}</code> · suites, runs and results are read from and written to this server only.
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-small" onClick={() => { suitesQuery.reload(); targetsQuery.reload(); detailQuery.reload(); baselinesQuery.reload(); }}>
            Refresh
          </button>
          <Link to="/direct/results" className="btn btn-small">
            Results &amp; compare
          </Link>
        </div>
      </header>

      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
      <ErrorBanner error={suiteError} onRetry={() => { suitesQuery.reload(); targetsQuery.reload(); }} />

      <div className="direct-grid">
        <section className="panel">
          <div className="panel-head">
            <h2>Suites on this server</h2>
            <span className="muted small">{suites.length} suite(s)</span>
          </div>
          {suitesQuery.loading && !suitesQuery.data ? (
            <Loading />
          ) : suites.length === 0 ? (
            <EmptyState title="No suites in this workspace">
              Add a suite file under <code>suites/</code> in your server’s data root, or create one with the evals CLI, then refresh.
            </EmptyState>
          ) : (
            <ul className="suite-picker">
              {suites.map((suite) => (
                <li key={suite.path}>
                  <button
                    type="button"
                    className={`suite-pick ${suite.id === selectedSuite?.id && suite.path === selectedSuite?.path ? "active" : ""}`}
                    onClick={() => setSelectedSuiteId(suite.id)}
                  >
                    <strong>{suite.title || suite.id}</strong>
                    <span className="muted small">
                      {suite.id} · {suite.taskCount} task{suite.taskCount === 1 ? "" : "s"}
                      {suite.updatedAt ? ` · updated ${formatDate(suite.updatedAt)}` : ""}
                    </span>
                    {suite.error ? <span className="grade fail">{suite.error}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {selectedSuite && detailQuery.loading && !detail ? <Loading label="Reading suite…" /> : null}
          <ErrorBanner error={detailQuery.error} onRetry={detailQuery.reload} />
          {detail ? (
            <div className="suite-detail">
              <div className="panel-head">
                <h3>{detail.suite.title || detail.suite.id}</h3>
                <span className="muted small mono">{detail.path}</span>
              </div>
              {detail.suite.description ? <p className="muted">{detail.suite.description}</p> : null}
              <div className="task-list">
                {(detail.suite.tasks ?? []).map((task) => (
                  <article key={task.id} className="task-card">
                    <header>
                      <strong>{task.title || task.id}</strong> <code className="muted">{task.id}</code>
                    </header>
                    {task.description ? <p className="muted small">{task.description}</p> : null}
                    <footer className="muted small">
                      {task.turns?.length ?? 0} turn(s) · graders:{" "}
                      {(task.graders ?? []).map((grader) => grader.type).filter(Boolean).join(", ") || "none listed"}
                    </footer>
                  </article>
                ))}
                {(detail.suite.tasks ?? []).length === 0 ? <p className="muted small">This suite does not expose task previews over the API.</p> : null}
              </div>
              {baselinesQuery.data?.active ? (
                <p className="muted small">
                  Active baseline: <strong>{baselinesQuery.data.active.label ?? baselinesQuery.data.active.runId.slice(0, 8)}</strong> · run{" "}
                  <code>{baselinesQuery.data.active.runId.slice(0, 8)}</code>
                </p>
              ) : (
                <p className="muted small">No active baseline for this suite yet.</p>
              )}
            </div>
          ) : null}
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Run on your server</h2>
          </div>
          {targetsQuery.loading && !targetsQuery.data ? (
            <Loading />
          ) : targets.length === 0 ? (
            <EmptyState title="No targets on this server">Add a target file under <code>targets/</code> in the server workspace, then refresh.</EmptyState>
          ) : (
            <form className="form-stack" onSubmit={startRun}>
              <label className="field">
                <span>Suite</span>
                <input type="text" value={selectedSuite ? selectedSuite.title || selectedSuite.id : "No suite selected"} disabled />
              </label>
              <label className="field">
                <span>Target</span>
                <select aria-label="Direct target" value={chosenTarget?.path ?? ""} onChange={(event) => setTargetPath(event.target.value)}>
                  {targets.map((target) => (
                    <option key={target.path} value={target.path}>
                      {target.title || target.id} · {target.adapter} · {target.path}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Trials per case</span>
                <input type="number" min={1} max={10} value={trials} onChange={(event) => setTrials(event.target.value)} />
              </label>
              <div className="page-actions">
                <button type="submit" className="btn btn-primary" disabled={starting || !detail || !chosenTarget || !canRun}>
                  {starting ? "Starting run on server…" : canRun ? "Run suite on this server" : "Read-only pairing"}
                </button>
                {runId && runStatus && !["completed", "failed", "cancelled"].includes(runStatus.status) ? (
                  <button type="button" className="btn btn-danger" onClick={stopRun}>
                    Stop run
                  </button>
                ) : null}
              </div>
            </form>
          )}
          <div className="run-plan-preview">
            <h3>Compiled plan preview</h3>
            {planPreviewQuery.loading && !planPreviewQuery.data ? <Loading label="Compiling plan preview on server…" /> : null}
            {planPreviewQuery.error ? <ErrorBanner error={planPreviewQuery.error} onRetry={planPreviewQuery.reload} /> : null}
            {planPreviewQuery.data ? (
              <>
                <p className="muted small">
                  {planPreviewQuery.data.ok
                    ? `Ready: ${planPreviewQuery.data.planned} planned trial(s)${planPreviewQuery.data.digest ? ` · plan digest ${planPreviewQuery.data.digest.slice(0, 16)}…` : ""}`
                    : "Plan compilation found blockers on your server."}
                </p>
                {planPreviewQuery.data.blockers.length > 0 ? (
                  <Notice tone="error">
                    <strong>Blockers:</strong> {planPreviewQuery.data.blockers.join(" ")}
                  </Notice>
                ) : null}
                {planPreviewQuery.data.warnings.length > 0 ? (
                  <Notice tone="warning">
                    <strong>Warnings:</strong> {planPreviewQuery.data.warnings.join(" ")}
                  </Notice>
                ) : null}
              </>
            ) : null}
          </div>
          {runError ? <Notice tone="error">{runError}</Notice> : null}
          {runStatus ? (
            <div className="direct-run-result">
              <div className="panel-head">
                <h3>
                  Run <span className="mono">{runStatus.id.slice(0, 8)}</span> <StatusPill status={runStatus.status} />
                </h3>
                {summaryBundle ? (
                  <Link className="btn btn-small" to={`/direct/results?bundle=${encodeURIComponent(summaryBundle)}`}>
                    Open result bundle
                  </Link>
                ) : null}
              </div>
              {runStatus.status === "completed" ? <DirectSummary summary={runStatus.summary} /> : null}
              {runStatus.status === "failed" ? (
                <Notice tone="error">
                  Run failed on the server. {runStatus.log?.length ? `Last line: ${runStatus.log[runStatus.log.length - 1]}` : "Check the server log."}
                </Notice>
              ) : null}
              {runStatus.status === "running" || runStatus.status === "queued" ? (
                <p className="muted small">The run executes inside your server process. This panel refreshes automatically.</p>
              ) : null}
              {runStatus.status === "completed" && summaryRunId ? (
                <div className="promote-row">
                  <label className="field">
                    <span>Baseline label on your server</span>
                    <input type="text" value={label} onChange={(event) => setLabel(event.target.value)} placeholder="e.g. good sample baseline" maxLength={200} />
                  </label>
                  <button type="button" className="btn" onClick={() => setConfirmPromote(true)} disabled={promoting || !canWrite}>
                    {promoting ? "Saving…" : canWrite ? "Promote to baseline" : "Read-only pairing"}
                  </button>
                </div>
              ) : null}
              {runStatus.log && runStatus.log.length > 0 ? (
                <details className="run-log">
                  <summary className="muted small">Server output ({runStatus.log.length} lines)</summary>
                  <pre className="code-block">{runStatus.log.slice(-60).join("\n")}</pre>
                </details>
              ) : null}
            </div>
          ) : null}
        </section>
      </div>
      {confirmPromote && detail && summaryRunId ? (
        <ConfirmDialog
          title="Promote run to active baseline?"
          confirmLabel="Promote to baseline"
          busy={promoting}
          onCancel={() => setConfirmPromote(false)}
          onConfirm={() => void promote()}
        >
          <p className="muted">
            Save run <code>{summaryRunId.slice(0, 8)}</code> as the active baseline for <strong>{detail.suite.title || detail.suite.id}</strong>{" "}
            on your self-hosted server{label.trim() ? ` with label “${label.trim()}”` : ""}. Prior baseline records stay in history and nothing is
            uploaded.
          </p>
        </ConfirmDialog>
      ) : null}
    </div>
  );
}

export function DirectPage() {
  const { activeDirect, activeDirectToken } = useSpectra();
  if (!activeDirect || !activeDirectToken) return <Navigate to="/servers" replace />;
  return <DirectWorkspace key={activeDirect.id} connection={activeDirect} token={activeDirectToken} />;
}

/* ------------------------------------------------------------------ results */

function recLocal(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function arrLocal(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function strLocal(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function DirectResults({ connection, token }: DirectContextProps) {
  const handle = useDirectSession();
  const [searchParams] = useSearchParams();
  const resultsQuery = useQuery(["direct-results", connection.id], async (signal) => {
    try {
      return await directApi.results(connection, token, { signal });
    } catch (caught) {
      throw handle(caught);
    }
  });
  const results: DirectResultEntry[] = resultsQuery.data?.results ?? [];
  const [selectedBundle, setSelectedBundle] = useState(searchParams.get("bundle") ?? "");
  const effectiveBundle = selectedBundle || results[0]?.bundle || "";
  const detailQuery = useQuery(
    ["direct-result-detail", connection.id, effectiveBundle],
    async (signal) => {
      try {
        return await directApi.result(connection, token, effectiveBundle, { signal });
      } catch (caught) {
        throw handle(caught);
      }
    },
    Boolean(effectiveBundle),
  );
  const checksumFile = detailQuery.data?.files.find((file) => file.path === "checksums.sha256" || file.path.endsWith("/checksums.sha256"));
  const checksumQuery = useQuery(
    ["direct-result-checksums", connection.id, effectiveBundle],
    async () => {
      if (!checksumFile) return null;
      const blob = await downloadDirectFile(connection, token, effectiveBundle, checksumFile.path);
      return await blob.text();
    },
    Boolean(detailQuery.data && checksumFile),
  );
  const detailRunId = strLocal(recLocal(detailQuery.data?.summary).runId);
  const bundleRegressionsQuery = useQuery(
    ["direct-result-regressions", connection.id, detailRunId],
    async (signal) => {
      try {
        const result = await directApi.regressions(connection, token, { signal });
        return arrLocal(result.regressions).map(recLocal).filter((item) => {
          const linkedRun = strLocal(item.candidateRunId ?? item.runId);
          return linkedRun === detailRunId;
        });
      } catch (caught) {
        throw handle(caught);
      }
    },
    Boolean(detailRunId),
  );
  const [baselineBundle, setBaselineBundle] = useState("");
  const [candidateBundle, setCandidateBundle] = useState("");
  const effectiveBaseline = baselineBundle || results.find((entry) => entry.bundle !== effectiveBundle)?.bundle || "";
  const effectiveCandidate = candidateBundle || effectiveBundle;
  const [comparing, setComparing] = useState(false);
  const [compareOutput, setCompareOutput] = useState<DirectCompareOutput | null>(null);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmBundlePromote, setConfirmBundlePromote] = useState(false);

  useEffect(() => {
    const bundle = searchParams.get("bundle");
    if (bundle) setSelectedBundle(bundle);
  }, [searchParams]);

  const compareBaselineQuery = useQuery(
    ["direct-compare-baseline", connection.id, effectiveBaseline],
    async (signal) => {
      try {
        return await directApi.result(connection, token, effectiveBaseline, { signal });
      } catch (caught) {
        throw handle(caught);
      }
    },
    Boolean(compareOutput && effectiveBaseline),
  );
  const compareCandidateQuery = useQuery(
    ["direct-compare-candidate", connection.id, effectiveCandidate],
    async (signal) => {
      try {
        return await directApi.result(connection, token, effectiveCandidate, { signal });
      } catch (caught) {
        throw handle(caught);
      }
    },
    Boolean(compareOutput && effectiveCandidate),
  );

  const runCompare = async () => {
    if (!effectiveBaseline || !effectiveCandidate) return;
    setComparing(true);
    setCompareError(null);
    setCompareOutput(null);
    try {
      const output = await directApi.compare(connection, token, [effectiveBaseline, effectiveCandidate]);
      setCompareOutput(output);
    } catch (caught) {
      const handled = handle(caught);
      setCompareError(errorText(handled));
    } finally {
      setComparing(false);
    }
  };

  const promote = async () => {
    const detail = detailQuery.data;
    const summary = detail?.summary as Record<string, unknown> | null | undefined;
    const suiteId = typeof summary?.suiteId === "string" ? summary.suiteId : null;
    const runId = typeof summary?.runId === "string" ? summary.runId : null;
    if (!suiteId || !runId) {
      setNotice({ tone: "error", text: "This bundle has no suiteId/runId in its summary and cannot be promoted." });
      return;
    }
    setBusy("promote");
    setNotice(null);
    try {
      await directApi.promoteBaseline(connection, token, { suiteId, runId, label: label.trim() || undefined });
      setNotice({ tone: "success", text: `Run ${runId.slice(0, 8)} is now the active baseline for ${suiteId} on your server.` });
      setLabel("");
    } catch (caught) {
      const handled = handle(caught);
      setNotice({ tone: "error", text: errorText(handled) });
    } finally {
      setBusy(null);
      setConfirmBundlePromote(false);
    }
  };

  const download = async (path: string) => {
    try {
      const blob = await downloadDirectFile(connection, token, effectiveBundle, path);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${effectiveBundle}-${path.replace(/[\\/]/g, "_")}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (caught) {
      const handled = handle(caught);
      setNotice({ tone: "error", text: errorText(handled) });
    }
  };

  const report = compareOutput?.data?.report ?? null;
  const compareBaselineTrials = compareBaselineQuery.data?.trials ?? [];
  const compareCandidateTrials = compareCandidateQuery.data?.trials ?? detailQuery.data?.trials ?? [];
  const directInspection = inspectionComparisonFromDirect(report, compareBaselineTrials, compareCandidateTrials);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Direct results</span>
          <h1>Results &amp; compare</h1>
          <p className="muted">
            Result bundles on <code>{connection.baseUrl}</code>. Comparison and evidence downloads happen entirely between this browser and your
            server.
          </p>
        </div>
        <button type="button" className="btn btn-small" onClick={() => { resultsQuery.reload(); detailQuery.reload(); }}>
          Refresh
        </button>
      </header>

      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      <ErrorBanner error={resultsQuery.error} onRetry={resultsQuery.reload} />
      {resultsQuery.loading && !resultsQuery.data ? (
        <Loading />
      ) : results.length === 0 ? (
        <EmptyState title="No result bundles yet">Run a suite from the direct workspace tab to produce your first result bundle.</EmptyState>
      ) : (
        <>
          <section className="panel">
            <div className="panel-head">
              <h2>Compare a candidate against a baseline</h2>
              <span className="muted small">Runs the evals compare engine inside your server</span>
            </div>
            <div className="run-form run-form-inline">
              <label className="field field-grow">
                <span>Baseline bundle</span>
                <select aria-label="Baseline bundle" value={effectiveBaseline} onChange={(event) => setBaselineBundle(event.target.value)}>
                  {results.map((entry) => (
                    <option key={entry.bundle} value={entry.bundle}>
                      {entry.bundle} · {entry.suiteTitle ?? entry.summary.suiteId ?? "suite"} · {entry.targetTitle ?? entry.summary.targetId ?? "target"}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field field-grow">
                <span>Candidate bundle</span>
                <select aria-label="Candidate bundle" value={effectiveCandidate} onChange={(event) => setCandidateBundle(event.target.value)}>
                  {results.map((entry) => (
                    <option key={entry.bundle} value={entry.bundle}>
                      {entry.bundle} · {entry.suiteTitle ?? entry.summary.suiteId ?? "suite"} · {entry.targetTitle ?? entry.summary.targetId ?? "target"}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" className="btn btn-primary" onClick={runCompare} disabled={comparing || !effectiveBaseline || !effectiveCandidate}>
                {comparing ? "Comparing…" : "Compare on server"}
              </button>
            </div>
            {effectiveBaseline === effectiveCandidate ? (
              <p className="muted small">Select two different bundles for a meaningful comparison.</p>
            ) : null}
            {compareError ? (
              <Notice tone="error">
                {compareError}{" "}
                <button type="button" className="btn btn-small" onClick={() => void runCompare()} disabled={comparing}>
                  Retry comparison
                </button>
              </Notice>
            ) : null}
            {compareOutput && directInspection ? (
              <ComparisonInspect
                comparison={directInspection}
                actions={
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() =>
                      downloadTextFile(
                        `${effectiveBaseline}-vs-${effectiveCandidate}-compare.json`,
                        `${JSON.stringify(compareOutput, null, 2)}\n`,
                      )
                    }
                  >
                    Export comparison JSON
                  </button>
                }
              />
            ) : compareOutput ? (
              <details>
                <summary>Comparison output</summary>
                <pre className="code-block">{JSON.stringify(compareOutput, null, 2)}</pre>
              </details>
            ) : null}
          </section>

          <div className="direct-grid">
            <section className="panel">
              <div className="panel-head">
                <h2>Result bundles</h2>
                <span className="muted small">{results.length} bundle(s)</span>
              </div>
              <ul className="suite-picker">
                {results.map((entry) => (
                  <li key={entry.bundle}>
                    <button
                      type="button"
                      className={`suite-pick ${entry.bundle === effectiveBundle ? "active" : ""}`}
                      onClick={() => setSelectedBundle(entry.bundle)}
                    >
                      <strong>{entry.suiteTitle ?? entry.summary.suiteId ?? entry.bundle}</strong>
                      <span className="muted small">
                        {entry.targetTitle ?? entry.summary.targetId ?? "target"} · {formatDate(entry.summary.completedAt ?? entry.summary.startedAt)} · pass@1{" "}
                        {typeof entry.summary.passAt1 === "number" ? `${Math.round(entry.summary.passAt1 * 1000) / 10}%` : "—"}
                      </span>
                      <code className="muted small">{entry.bundle}</code>
                    </button>
                  </li>
                ))}
              </ul>
            </section>

            <section className="panel">
              <div className="panel-head">
                <h2>Bundle detail</h2>
                {effectiveBundle ? <code className="muted small">{effectiveBundle}</code> : null}
              </div>
              <ErrorBanner error={detailQuery.error} onRetry={detailQuery.reload} />
              {detailQuery.loading && !detailQuery.data ? <Loading label="Reading bundle…" /> : null}
              {detailQuery.data ? (
                <DirectBundleDetail
                  detail={detailQuery.data}
                  label={label}
                  onLabelChange={setLabel}
                  onPromote={() => setConfirmBundlePromote(true)}
                  promoting={busy === "promote"}
                  onDownload={download}
                  checksums={checksumQuery.data ?? null}
                  checksumError={checksumQuery.error}
                  onRetryChecksums={checksumQuery.reload}
                  linkedRegressions={bundleRegressionsQuery.data ?? []}
                />
              ) : null}
            </section>
          </div>
        </>
      )}
      {confirmBundlePromote ? (
        <ConfirmDialog
          title="Promote bundle to active baseline?"
          confirmLabel="Promote to baseline"
          busy={busy === "promote"}
          onCancel={() => setConfirmBundlePromote(false)}
          onConfirm={() => void promote()}
        >
          <p className="muted">
            Make bundle <code>{effectiveBundle || "(selected bundle)"}</code> the active baseline on your self-hosted server
            {label.trim() ? ` with label “${label.trim()}”` : ""}. Existing baseline history stays on the server and nothing is uploaded.
          </p>
        </ConfirmDialog>
      ) : null}
    </div>
  );
}

function DirectBundleDetail({
  detail,
  label,
  onLabelChange,
  onPromote,
  promoting,
  onDownload,
  checksums,
  checksumError,
  onRetryChecksums,
  linkedRegressions,
}: {
  detail: DirectResultDetail;
  label: string;
  onLabelChange: (value: string) => void;
  onPromote: () => void;
  promoting: boolean;
  onDownload: (path: string) => void;
  checksums: string | null;
  checksumError: unknown;
  onRetryChecksums: () => void;
  linkedRegressions: Array<Record<string, unknown>>;
}) {
  const summary = detail.summary as Record<string, unknown> | null;
  const canPromote = Boolean(summary && typeof summary.suiteId === "string" && typeof summary.runId === "string");
  return (
    <div className="stack">
      <DirectSummary summary={summary} />
      {canPromote ? (
        <div className="promote-row">
          <label className="field">
            <span>Promote this bundle to the active baseline on your server</span>
            <input type="text" value={label} onChange={(event) => onLabelChange(event.target.value)} placeholder="e.g. good agent baseline" maxLength={200} />
          </label>
          <button type="button" className="btn" onClick={onPromote} disabled={promoting}>
            {promoting ? "Saving…" : "Promote to baseline"}
          </button>
        </div>
      ) : null}
      <div>
        <h3>Trials ({detail.trials.length})</h3>
        {detail.trials.length === 0 ? <p className="muted small">No trial records in this bundle.</p> : null}
        <TrialInspectList trials={detail.trials.map((trial, index) => inspectionTrialFromRaw(trial, index))} />
      </div>
      <div>
        <h3>Manifest &amp; checksums</h3>
        <div className="stack">
          <details className="run-log" open>
            <summary className="muted small">Bundle manifest</summary>
            <pre className="code-block">{JSON.stringify(detail.manifest ?? {}, null, 2)}</pre>
          </details>
          <ErrorBanner error={checksumError} onRetry={onRetryChecksums} />
          {checksums ? (
            <pre className="code-block">{checksums}</pre>
          ) : (
            <p className="muted small">No checksums.sha256 file is listed in this bundle.</p>
          )}
        </div>
      </div>
      <div>
        <h3>Linked regressions</h3>
        {linkedRegressions.length === 0 ? (
          <p className="muted small">No regression records reference this bundle yet.</p>
        ) : (
          <ul className="simple-list">
            {linkedRegressions.map((regression) => (
              <li key={String(regression.id ?? regression.taskId ?? "")}>
                <Link to={`/direct/triage/${encodeURIComponent(String(regression.id ?? ""))}`}>
                  <strong>{String(regression.title ?? regression.taskId ?? regression.id ?? "Regression")}</strong>
                </Link>{" "}
                <StatusPill status={String(regression.status ?? "open")} />
                <span className="muted small"> · {String(regression.taskId ?? regression.caseId ?? "")}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <h3>Export bundle files</h3>
        <p className="muted small">Files are downloaded straight from your server. Nothing is uploaded to hosted storage.</p>
        <div className="file-list">
          {detail.files.map((file) => (
            <div key={file.path} className="artifact-row">
              <div>
                <code>{file.path}</code>
                <small className="muted"> · {file.size} bytes</small>
              </div>
              <button type="button" className="btn btn-small" onClick={() => onDownload(file.path)}>
                Download
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function DirectResultsPage() {
  const { activeDirect, activeDirectToken } = useSpectra();
  if (!activeDirect || !activeDirectToken) return <Navigate to="/servers" replace />;
  return <DirectResults key={activeDirect.id} connection={activeDirect} token={activeDirectToken} />;
}

/* ---------------------------------------------------------------- baselines */

function DirectBaselines({ connection, token }: DirectContextProps) {
  const handle = useDirectSession();
  const suitesQuery = useQuery(["direct-baseline-suites", connection.id], async (signal) => {
    try {
      return await directApi.suites(connection, token, { signal });
    } catch (caught) {
      throw handle(caught);
    }
  });
  const suites = suitesQuery.data?.suites ?? [];
  const [suiteId, setSuiteId] = useState("");
  const effectiveSuite = suites.find((suite) => suite.id === suiteId) ?? suites[0] ?? null;
  const baselinesQuery = useQuery(
    ["direct-baselines-page", connection.id, effectiveSuite?.id ?? ""],
    async (signal) => {
      try {
        return await directApi.baselines(connection, token, effectiveSuite!.id, { signal });
      } catch (caught) {
        throw handle(caught);
      }
    },
    Boolean(effectiveSuite),
  );
  const active = baselinesQuery.data?.active ?? null;
  const history: DirectBaseline[] = baselinesQuery.data?.baselines ?? [];

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Direct baselines</span>
          <h1>Baselines on your server</h1>
          <p className="muted">Baseline history is stored in your server’s local store. Promote a completed result bundle from the Results tab.</p>
        </div>
        <button type="button" className="btn btn-small" onClick={() => baselinesQuery.reload()}>
          Refresh
        </button>
      </header>

      {suitesQuery.loading && !suitesQuery.data ? (
        <Loading />
      ) : suites.length === 0 ? (
        <EmptyState title="No suites on this server">Add a suite to the server workspace first.</EmptyState>
      ) : (
        <div className="stack">
          <section className="panel">
            <div className="run-form run-form-inline">
              <label className="field field-grow">
                <span>Suite</span>
                <select aria-label="Baseline suite" value={effectiveSuite?.id ?? ""} onChange={(event) => setSuiteId(event.target.value)}>
                  {suites.map((suite) => (
                    <option key={suite.path} value={suite.id}>
                      {suite.title || suite.id} · {suite.taskCount} task(s)
                    </option>
                  ))}
                </select>
              </label>
              <Link to="/direct/results" className="btn">
                Go to Results &amp; compare
              </Link>
            </div>
          </section>
          <ErrorBanner error={baselinesQuery.error} onRetry={baselinesQuery.reload} />
          <section className="panel">
            <div className="panel-head">
              <h2>Active baseline</h2>
            </div>
            {baselinesQuery.loading && !baselinesQuery.data ? (
              <Loading />
            ) : active ? (
              <div className="baseline-active">
                <div>
                  <strong>{active.label ?? active.runId.slice(0, 8)}</strong>
                  <p className="muted small">
                    Run <code>{active.runId}</code> · scope <code>{active.scopeKey ?? `suite:${effectiveSuite?.id ?? ""}`}</code>
                    {active.createdAt ? ` · promoted ${formatDate(active.createdAt)}` : ""}
                  </p>
                </div>
              </div>
            ) : (
              <p className="muted">No active baseline for this suite yet.</p>
            )}
          </section>
          <section className="panel">
            <div className="panel-head">
              <h2>History</h2>
              <span className="muted small">{history.length} record(s)</span>
            </div>
            {history.length === 0 ? (
              <EmptyState title="No baseline records">Open a completed bundle under Results &amp; compare and promote it to baseline.</EmptyState>
            ) : (
              <ul className="simple-list">
                {history.map((baseline, index) => (
                  <li key={baseline.id ?? `${baseline.runId}-${index}`}>
                    <div>
                      <strong>{baseline.label ?? baseline.runId.slice(0, 8)}</strong>{" "}
                      {baseline.isActive || baseline.active ? <span className="sample-badge">Active</span> : <span className="muted small">superseded</span>}
                      <div className="muted small">
                        Run <code>{baseline.runId}</code>
                        {baseline.createdAt ? ` · ${formatDate(baseline.createdAt)}` : ""}
                        {baseline.note ? ` · ${baseline.note}` : ""}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

export function DirectBaselinesPage() {
  const { activeDirect, activeDirectToken } = useSpectra();
  if (!activeDirect || !activeDirectToken) return <Navigate to="/servers" replace />;
  return <DirectBaselines key={activeDirect.id} connection={activeDirect} token={activeDirectToken} />;
}

/* --------------------------------------------------------------- connection */

function DirectConnectionView({ connection, token }: DirectContextProps) {
  const { activeDirectPermissions, disconnectDirect, revokePairing, rotateBrowserKey } = useSpectra();
  const handle = useDirectSession();
  const navigate = useNavigate();
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);

  const test = async () => {
    setBusy("test");
    setNotice(null);
    try {
      const caps = await directApi.capabilities(connection, token);
      setNotice({
        tone: "success",
        text: `Connection OK · server ${(caps.serverVersion ?? connection.serverVersion) || "unknown"} · API ${caps.apiVersion} · ${caps.capabilities.length} capabilities`,
      });
    } catch (caught) {
      const handled = handle(caught);
      setNotice({ tone: "error", text: errorText(handled) });
    } finally {
      setBusy(null);
    }
  };

  const rotate = async () => {
    setBusy("rotate");
    setNotice(null);
    try {
      await rotateBrowserKey(connection.id);
      setNotice({ tone: "success", text: "Browser DPoP key rotated. The next request uses the new key." });
    } catch (caught) {
      const handled = handle(caught);
      setNotice({ tone: "error", text: errorText(handled) });
    } finally {
      setBusy(null);
    }
  };

  const revoke = async () => {
    setBusy("revoke");
    setNotice(null);
    try {
      await revokePairing(connection.id);
      setConfirmRevoke(false);
    } catch (caught) {
      const handled = handle(caught);
      setNotice({ tone: "error", text: errorText(handled) });
    } finally {
      setBusy(null);
    }
  };

  const permissions = activeDirectPermissions.length ? activeDirectPermissions : connection.permissions;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Direct connection</span>
          <h1>{connection.name}</h1>
          <p className="muted">
            <code>{connection.baseUrl}</code>
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-small" onClick={test} disabled={busy !== null}>
            {busy === "test" ? "Testing…" : "Test connection"}
          </button>
          <button type="button" className="btn btn-small" onClick={() => void rotate()} disabled={busy !== null}>
            {busy === "rotate" ? "Rotating…" : "Rotate browser key"}
          </button>
        </div>
      </header>
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      <section className="panel">
        <div className="panel-head">
          <h2>Saved pairing metadata</h2>
        </div>
        <dl className="meta-grid">
          <div>
            <dt>Display name</dt>
            <dd>{connection.name}</dd>
          </div>
          <div>
            <dt>Base URL</dt>
            <dd className="mono">{connection.baseUrl}</dd>
          </div>
          <div>
            <dt>Workspace</dt>
            <dd>{connection.workspaceName}</dd>
          </div>
          <div>
            <dt>Spectra workspace</dt>
            <dd className="mono">{connection.workspaceId}</dd>
          </div>
          <div>
            <dt>Server identity</dt>
            <dd className="mono">{connection.serverId}</dd>
          </div>
          <div>
            <dt>Server key thumbprint</dt>
            <dd className="mono">{connection.serverKeyThumbprint}</dd>
          </div>
          <div>
            <dt>Permissions</dt>
            <dd>{permissions.join(", ") || "read"}</dd>
          </div>
          <div>
            <dt>API version</dt>
            <dd>{connection.apiVersion}</dd>
          </div>
          <div>
            <dt>Server version</dt>
            <dd>{connection.serverVersion || "not reported"}</dd>
          </div>
          <div>
            <dt>Last connected</dt>
            <dd>{formatDate(connection.lastConnectedAt)}</dd>
          </div>
        </dl>
        <h3>Reported capabilities</h3>
        <div className="chip-row">
          {connection.capabilities.map((capability) => (
            <span key={capability} className="chip">
              {capability}
            </span>
          ))}
        </div>
        <p className="muted small">
          Access tokens are held in memory only and renew from Spectra with this browser&apos;s non-extractable DPoP key. Neither tokens nor raw keys are stored in browser storage or cookies.
        </p>
      </section>
      <section className="panel">
        <div className="panel-head">
          <h2>End direct session</h2>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className="btn"
            onClick={() => {
              disconnectDirect();
              navigate("/servers");
            }}
          >
            Disconnect
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => setConfirmRevoke(true)}
            disabled={busy !== null}
          >
            Revoke pairing
          </button>
        </div>
        <p className="muted small">Disconnect clears memory and keeps the saved pairing for reconnect. Revoke pairing deletes it on both sides.</p>
      </section>
      {confirmRevoke ? (
        <ConfirmDialog
          title={`Revoke pairing "${connection.name}"?`}
          confirmLabel="Revoke pairing"
          danger
          busy={busy === "revoke"}
          onCancel={() => setConfirmRevoke(false)}
          onConfirm={() => void revoke()}
        >
          This removes the pairing on the evaluation server and in this Spectra workspace, and deletes the saved connection and browser key. Pair again with a new one-time code.
        </ConfirmDialog>
      ) : null}
    </div>
  );
}

export function DirectConnectionPage() {
  const { activeDirect, activeDirectToken } = useSpectra();
  if (!activeDirect || !activeDirectToken) return <Navigate to="/servers" replace />;
  return <DirectConnectionView key={activeDirect.id} connection={activeDirect} token={activeDirectToken} />;
}
