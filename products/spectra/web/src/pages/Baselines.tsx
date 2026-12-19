import { Link } from "react-router-dom";
import { useSpectra } from "../state/session";
import { managedApi } from "../lib/managed";
import { useQuery } from "../lib/useQuery";
import { EmptyState, ErrorBanner, formatDate, Loading } from "../components/ui";

export function BaselinesPage() {
  const { activeWorkspace, epoch } = useSpectra();
  const workspaceId = activeWorkspace!.id;
  const query = useQuery(["baselines", workspaceId, epoch], async (signal) => {
    const { suites } = await managedApi.suites(workspaceId, signal);
    return await Promise.all(
      suites.map(async (suite) => ({
        suite,
        ...(await managedApi.baselines(workspaceId, suite.id, signal)),
      })),
    );
  });

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Regression evidence</span>
          <h1>Baselines</h1>
          <p className="muted">Each suite has one active baseline. Runs submitted while a baseline is active compare against it automatically.</p>
        </div>
        <button type="button" className="btn btn-small" onClick={query.reload}>
          Refresh
        </button>
      </header>

      <ErrorBanner error={query.error} onRetry={query.reload} />
      {query.loading && !query.data ? (
        <Loading />
      ) : (query.data?.length ?? 0) === 0 ? (
        <EmptyState title="No suites yet">Create a suite and complete a run before promoting a baseline.</EmptyState>
      ) : (
        <div className="stack">
          {query.data!.map(({ suite, active, baselines }) => (
            <section key={suite.id} className="panel">
              <div className="panel-head">
                <h2>
                  <Link to={`/suites/${suite.id}`}>{suite.name}</Link> <span className="version-badge">v{suite.version}</span>
                </h2>
                <span className="muted small">{baselines.length} baseline(s)</span>
              </div>
              {active ? (
                <div className="baseline-active">
                  <div>
                    <span className="eyebrow">Active baseline</span>
                    <strong>{active.label}</strong>
                    <p className="muted small">
                      From run{" "}
                      <Link to={`/runs/${active.runId}`} className="mono">
                        {active.runId.slice(0, 8)}
                      </Link>{" "}
                      · promoted {formatDate(active.createdAt)}
                    </p>
                  </div>
                  <Link to={`/runs/${active.runId}`} className="btn btn-small">
                    Open baseline run
                  </Link>
                </div>
              ) : (
                <p className="muted">No active baseline for this suite yet. Promote a completed run from its run page.</p>
              )}
              {baselines.length > 0 ? (
                <ul className="simple-list">
                  {baselines.map((baseline) => (
                    <li key={baseline.id}>
                      <div>
                        <strong>{baseline.label}</strong> {baseline.active ? <span className="sample-badge">Active</span> : <span className="muted small">superseded</span>}
                        <div className="muted small">
                          Run{" "}
                          <Link to={`/runs/${baseline.runId}`} className="mono">
                            {baseline.runId.slice(0, 8)}
                          </Link>{" "}
                          · {formatDate(baseline.createdAt)}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
