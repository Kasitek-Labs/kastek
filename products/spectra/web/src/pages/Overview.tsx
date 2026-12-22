import { useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useSpectra } from "../state/session";
import { managedApi, errorMessage, hasRole } from "../lib/managed";
import { useQuery } from "../lib/useQuery";
import { EmptyState, ErrorBanner, formatDate, formatPercent, formatUsd, Loading, Notice, StatusPill } from "../components/ui";
import { Icon } from "../components/Icon";
import { defaultSuite, defaultTarget, targetOptionLabel } from "../lib/targets";

export function newIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `run-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function OverviewPage() {
  const { activeWorkspace, epoch } = useSpectra();
  const workspaceId = activeWorkspace!.id;
  const navigate = useNavigate();

  const usageQuery = useQuery(["overview-usage", workspaceId, epoch], (signal) => managedApi.usage(workspaceId, signal));
  const runsQuery = useQuery(["overview-runs", workspaceId, epoch], (signal) => managedApi.runs(workspaceId, 8, signal));
  const suitesQuery = useQuery(["overview-suites", workspaceId, epoch], (signal) => managedApi.suites(workspaceId, signal));
  const targetsQuery = useQuery(["overview-targets", workspaceId, epoch], (signal) => managedApi.targets(workspaceId, signal));

  const suites = suitesQuery.data?.suites ?? [];
  const targets = targetsQuery.data?.targets ?? [];
  const defaultSuiteChoice = useMemo(() => defaultSuite(suites), [suites]);
  const defaultTargetChoice = useMemo(() => defaultTarget(targets), [targets]);

  const [suiteId, setSuiteId] = useState("");
  const [targetId, setTargetId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosenSuite = suites.find((suite) => suite.id === suiteId) ?? defaultSuiteChoice;
  const chosenTarget = targets.find((target) => target.id === targetId) ?? defaultTargetChoice;
  const usage = usageQuery.data?.usage;
  const canRun = hasRole(activeWorkspace!.role, "runner");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!chosenSuite || !chosenTarget) return;
    setBusy(true);
    setError(null);
    try {
      const result = await managedApi.submitRun(workspaceId, chosenSuite.id, chosenTarget.id, newIdempotencyKey());
      navigate(`/runs/${result.run.id}`);
    } catch (caught) {
      setError(errorMessage(caught));
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>{activeWorkspace!.name}</h1>
          <p className="muted">Workspace health across recent runs, baselines and regressions.</p>
        </div>
        <div className="page-actions">
          <Link to="/runs" className="btn btn-small btn-ghost">
            View all runs
          </Link>
        </div>
      </header>

      {error ? <Notice tone="error">{error}</Notice> : null}

      <section className="hero-panel overview-run">
        <div className="panel-head">
          <h2>Run an evaluation</h2>
          <span className="muted small">
            {chosenSuite
              ? `${chosenSuite.name} · ${chosenSuite.cases.length} case${chosenSuite.cases.length === 1 ? "" : "s"}`
              : "No suite yet"}
          </span>
        </div>
        <form className="run-form" onSubmit={submit}>
          <label className="field">
            <span>Suite</span>
            <select
              aria-label="Suite"
              value={chosenSuite?.id ?? ""}
              onChange={(event) => setSuiteId(event.target.value)}
              disabled={suites.length === 0}
            >
              {suites.map((suite) => (
                <option key={suite.id} value={suite.id}>
                  {suite.name} · v{suite.version} · {suite.cases.length} case{suite.cases.length === 1 ? "" : "s"}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Target</span>
            <select
              aria-label="Target"
              value={chosenTarget?.id ?? ""}
              onChange={(event) => setTargetId(event.target.value)}
              disabled={targets.length === 0}
            >
              {targets.map((target) => (
                <option key={target.id} value={target.id}>
                  {targetOptionLabel(target)}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="btn btn-primary" disabled={busy || !chosenSuite || !chosenTarget || !canRun}>
            {busy ? "Submitting…" : "Run evaluation"}
          </button>
          {!canRun ? <span className="muted small">Your {activeWorkspace!.role} role can read results but cannot start runs.</span> : null}
        </form>
        {chosenTarget?.kind === "fixture" ? (
          <p className="muted small">Sample fixture — no live model or tool calls.</p>
        ) : null}
        <div className="hero-panel-links">
          <Link to="/targets/new">Connect an agent</Link>
          <span aria-hidden="true">·</span>
          <Link to="/suites">Edit the suite</Link>
          <span aria-hidden="true">·</span>
          <Link to="/servers">Run on a self-hosted server</Link>
        </div>
      </section>

      <ErrorBanner error={usageQuery.error} onRetry={usageQuery.reload} />
      <section className="stat-grid" aria-label="Workspace usage">
        <Link to="/runs" className="stat-card stat-link">
          <span className="stat-label">
            Runs <Icon name="ArrowUpRight" />
          </span>
          <strong>{usage ? usage.runCount : "—"}</strong>
          <small>{usage ? `${usage.runsToday} today` : " "}</small>
        </Link>
        <div className="stat-card">
          <span className="stat-label">Active now</span>
          <strong>{usage ? usage.activeRuns : "—"}</strong>
          <small>{usage ? `limit ${usage.limits.maxConcurrentRuns} concurrent` : " "}</small>
        </div>
        <div className="stat-card">
          <span className="stat-label">Trials executed</span>
          <strong>{usage ? usage.trialCount : "—"}</strong>
          <small>{usage ? `limit ${usage.limits.maxRunsPerDay} runs / day` : " "}</small>
        </div>
        <Link to="/runs" className="stat-card stat-link">
          <span className="stat-label">
            Cost <Icon name="ArrowUpRight" />
          </span>
          <strong>{usage ? formatUsd(usage.costUsd) : "—"}</strong>
          <small>{usage ? `${formatUsd(usage.reservedCostUsd)} reserved · limit ${formatUsd(usage.limits.maxCostUsd)}` : " "}</small>
        </Link>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Recent runs</h2>
          <Link to="/runs" className="btn btn-small btn-ghost">
            All runs
          </Link>
        </div>
        {runsQuery.loading && !runsQuery.data ? (
          <Loading />
        ) : runsQuery.error ? (
          <ErrorBanner error={runsQuery.error} onRetry={runsQuery.reload} />
        ) : (runsQuery.data?.runs.length ?? 0) === 0 ? (
          <EmptyState title="No runs yet">Pick a suite and target above to start your first evaluation.</EmptyState>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Run</th>
                  <th>Suite</th>
                  <th>Target</th>
                  <th>Status</th>
                  <th>Pass rate</th>
                  <th>Cost</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {runsQuery.data!.runs.map((run) => (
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
                      {run.completedCases}/{run.totalCases} passed · {formatPercent(run.passRate)}
                    </td>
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
