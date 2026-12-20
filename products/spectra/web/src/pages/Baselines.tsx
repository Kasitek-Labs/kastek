import { useState } from "react";
import { Link } from "react-router-dom";
import { useSpectra } from "../state/session";
import { errorMessage, hasRole, managedApi } from "../lib/managed";
import { useQuery } from "../lib/useQuery";
import type { AuditEvent, Baseline, Suite } from "../lib/types";
import { EmptyState, ErrorBanner, formatDate, Loading, Modal, Notice } from "../components/ui";

interface RollbackTarget {
  suite: Suite;
  baseline: Baseline;
}

function auditDetail(event: AuditEvent): string {
  const reason = typeof event.metadata.reason === "string" ? event.metadata.reason : "";
  return reason || event.action.replaceAll("_", " ");
}

export function BaselinesPage() {
  const { activeWorkspace, epoch } = useSpectra();
  const workspaceId = activeWorkspace!.id;
  const canEdit = hasRole(activeWorkspace!.role, "editor");
  const query = useQuery(["baselines", workspaceId, epoch], async (signal) => {
    const { suites } = await managedApi.suites(workspaceId, signal);
    return await Promise.all(
      suites.map(async (suite) => ({
        suite,
        ...(await managedApi.baselineHistory(workspaceId, suite.id, signal)),
      })),
    );
  });
  const [rollbackTarget, setRollbackTarget] = useState<RollbackTarget | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submitRollback = async () => {
    if (!rollbackTarget) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await managedApi.rollbackBaseline(
        workspaceId,
        rollbackTarget.suite.id,
        rollbackTarget.baseline.id,
        reason.trim(),
      );
      setNotice(
        `Rolled back “${rollbackTarget.suite.name}” to ${result.active.label || result.active.runId.slice(0, 8)}. Prior evidence was preserved.`,
      );
      setRollbackTarget(null);
      setReason("");
      query.reload();
    } catch (caught) {
      setError(errorMessage(caught));
      query.reload();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Regression evidence</span>
          <h1>Baselines</h1>
          <p className="muted">
            Each suite has one active baseline. Promotion is conflict-checked against the current baseline; rollback records
            an audit reason and keeps all prior evidence readable.
          </p>
        </div>
        <button type="button" className="btn btn-small" onClick={query.reload}>
          Refresh
        </button>
      </header>

      {notice ? <Notice tone="success">{notice}</Notice> : null}
      {error && !rollbackTarget ? <Notice tone="error">{error}</Notice> : null}
      <ErrorBanner error={query.error} onRetry={query.reload} />
      {query.loading && !query.data ? (
        <Loading />
      ) : (query.data?.length ?? 0) === 0 ? (
        <EmptyState title="No suites yet">Create a suite and complete a run before promoting a baseline.</EmptyState>
      ) : (
        <div className="stack">
          {query.data!.map(({ suite, active, baselines, audit }) => (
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
                        <strong>{baseline.label}</strong>{" "}
                        {baseline.active ? <span className="sample-badge">Active</span> : <span className="muted small">superseded</span>}
                        <div className="muted small">
                          Run{" "}
                          <Link to={`/runs/${baseline.runId}`} className="mono">
                            {baseline.runId.slice(0, 8)}
                          </Link>{" "}
                          · {formatDate(baseline.createdAt)}
                        </div>
                      </div>
                      {canEdit && !baseline.active ? (
                        <button
                          type="button"
                          className="btn btn-small"
                          onClick={() => {
                            setNotice(null);
                            setError(null);
                            setReason("");
                            setRollbackTarget({ suite, baseline });
                          }}
                        >
                          Roll back to this baseline
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : null}
              {audit.length > 0 ? (
                <div className="baseline-audit">
                  <h3>Baseline audit</h3>
                  <ul className="simple-list">
                    {audit.slice(0, 5).map((event) => (
                      <li key={event.id}>
                        <span>
                          <strong>{event.action.replaceAll("_", " ").replaceAll(".", " ")}</strong>{" "}
                          <span className="muted small">{auditDetail(event)}</span>
                        </span>
                        <span className="muted small">{formatDate(event.createdAt)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </section>
          ))}
        </div>
      )}

      {rollbackTarget ? (
        <Modal title="Roll back baseline?" onClose={() => { if (!busy) setRollbackTarget(null); }}>
          <div className="form-stack">
            <p className="muted">
              Restore <strong>{rollbackTarget.baseline.label || rollbackTarget.baseline.runId.slice(0, 8)}</strong> as the active
              baseline for <strong>{rollbackTarget.suite.name}</strong>. A new baseline record and audit event are written; earlier
              runs and evidence stay intact.
            </p>
            {error ? <Notice tone="error">{error}</Notice> : null}
            <label className="field">
              <span>Rollback reason</span>
              <textarea
                rows={3}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="Why is this baseline being restored?"
                maxLength={2000}
                autoFocus
              />
            </label>
            <div className="page-actions">
              <button type="button" className="btn" onClick={() => setRollbackTarget(null)} disabled={busy}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={submitRollback}
                disabled={busy || !reason.trim()}
              >
                {busy ? "Rolling back…" : "Roll back baseline"}
              </button>
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
