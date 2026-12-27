import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Button } from "@kasitek-labs/ui/button";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { useWorkflow } from "../state/workflow";
import { useQuery } from "../lib/useQuery";
import type { BaselineResolution, WorkflowBaseline, WorkflowBaselineHistory, WorkflowSuite } from "../lib/types";
import { EmptyState, ErrorBanner, formatDate, Loading, Modal, Notice } from "../components/ui";
import { CapabilityBanner, ConfirmDialog, PageIntro, useAction } from "../components/workflow";

function runLink(mode: "managed" | "direct", runId: string): string {
  return mode === "direct" ? `/direct/results?bundle=${encodeURIComponent(runId)}` : `/runs/${encodeURIComponent(runId)}`;
}

function ResolutionPanel({
  suite,
  history,
  canEdit,
  onChanged,
}: {
  suite: WorkflowSuite;
  history: WorkflowBaselineHistory;
  canEdit: boolean;
  onChanged: () => void;
}) {
  const { client } = useWorkflow();
  const [runId, setRunId] = useState("");
  const [resolution, setResolution] = useState<BaselineResolution | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [approveOpen, setApproveOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [reason, setReason] = useState("");
  const [approveError, setApproveError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const resolve = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!runId.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    setResolution(null);
    try {
      setResolution(await client.resolveBaseline({ suiteId: suite.id, runId: runId.trim() }));
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  };

  const approve = async () => {
    const targetRunId = resolution?.runId || runId.trim();
    if (!targetRunId || !reason.trim()) return;
    setBusy(true);
    setApproveError(null);
    try {
      const result = await client.approveBaseline({
        suiteId: suite.id,
        runId: targetRunId,
        reason: reason.trim(),
        ...(label.trim() ? { label: label.trim() } : {}),
        expectedActiveId: history.active?.id ?? null,
      });
      setApproveOpen(false);
      setReason("");
      setLabel("");
      setNotice(`Approved ${result.baseline.label} as the active baseline for ${suite.name}.`);
      onChanged();
      setResolution(await client.resolveBaseline({ suiteId: suite.id, runId: targetRunId }));
    } catch (caught) {
      setApproveError(caught);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel stack" style={{ background: "var(--bg-elevated)" }}>
      <div className="panel-head">
        <h3>Resolve baseline for a run</h3>
        <span className="muted small">Check conflicts and blockers before approval</span>
      </div>
      <form className="run-form run-form-inline" onSubmit={resolve}>
        <div className="field field-grow">
          <Label htmlFor="baseline-resolve-run-id">Run ID</Label>
          <Input
            id="baseline-resolve-run-id"
            value={runId}
            onChange={(event) => setRunId(event.target.value)}
            placeholder="run id"
            aria-label={`Resolve run ID for ${suite.name}`}
          />
        </div>
        <Button type="submit" variant="outline" disabled={busy || !runId.trim()}>
          {busy && !approveOpen ? "Resolving…" : "Resolve baseline"}
        </Button>
      </form>
      <ErrorBanner error={error} />
      {notice ? <Notice tone="success">{notice}</Notice> : null}
      {resolution ? (
        <>
          <Notice
            tone={resolution.status === "resolved" ? "success" : resolution.status === "missing" ? "warning" : "error"}
          >
            <strong>Resolution: {resolution.status}</strong>
            {resolution.reason ? ` · ${resolution.reason}` : ""}
            {resolution.blockers.length > 0 ? ` · blockers: ${resolution.blockers.join(", ")}` : ""}
          </Notice>
          {resolution.suggestions && resolution.suggestions.length > 0 ? (
            <div className="muted small">
              Suggested completed runs: {resolution.suggestions.map((item) => String(item.runId ?? "")).filter(Boolean).join(", ")}
            </div>
          ) : null}
          {canEdit ? (
            <div className="toolbar">
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setApproveError(null);
                  setApproveOpen(true);
                }}
                disabled={busy || !(resolution.runId || runId.trim())}
              >
                Approve run as baseline
              </Button>
            </div>
          ) : null}
        </>
      ) : null}
      {approveOpen ? (
        <Modal title="Approve run as baseline?" onClose={() => { if (!busy) setApproveOpen(false); }}>
          <div className="form-stack">
            <p className="muted">
              Approve run <code>{resolution?.runId || runId.trim()}</code> as the active baseline for <strong>{suite.name}</strong>. Promotion is
              conflict-checked against the current active baseline and records an audit event.
            </p>
            {approveError ? <ErrorBanner error={approveError} /> : null}
            <div className="field">
              <Label htmlFor="baseline-approve-label">Baseline label (optional)</Label>
              <Input
                id="baseline-approve-label"
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                maxLength={200}
                placeholder="Known-good baseline"
              />
            </div>
            <div className="field">
              <Label htmlFor="baseline-approval-reason">Approval reason</Label>
              <Textarea
                id="baseline-approval-reason"
                rows={3}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                maxLength={2000}
                required
              />
            </div>
            <div className="page-actions">
              <Button type="button" variant="outline" onClick={() => setApproveOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button type="button" onClick={() => void approve()} disabled={busy || !reason.trim()}>
                {busy ? "Approving…" : "Approve baseline"}
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

function SuiteBaselinePanel({
  suite,
  canEdit,
  canRun,
}: {
  suite: WorkflowSuite;
  canEdit: boolean;
  canRun: boolean;
}) {
  const { client, mode, sourceKey, epoch } = useWorkflow();
  const [historyTick, setHistoryTick] = useState(0);
  const historyQuery = useQuery(
    ["baseline-history", sourceKey, suite.id, epoch, historyTick],
    (signal) => client.baselineHistory(suite.id, signal),
  );
  const action = useAction();
  const [rollbackTarget, setRollbackTarget] = useState<WorkflowBaseline | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [rollbackError, setRollbackError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const history = historyQuery.data;
  const active = history?.active ?? null;
  const baselines = history?.baselines ?? [];
  const events = history?.events ?? [];

  const submitRollback = async () => {
    if (!rollbackTarget || !reason.trim()) return;
    setBusy(true);
    setRollbackError(null);
    setNotice(null);
    try {
      await client.rollbackBaseline({
        suiteId: suite.id,
        baselineId: rollbackTarget.id,
        reason: reason.trim(),
        expectedActiveId: active?.id ?? null,
      });
      setNotice(
        `Rolled back “${suite.name}” to ${rollbackTarget.label}. Prior evidence was preserved.`,
      );
      setRollbackTarget(null);
      setReason("");
      historyQuery.reload();
    } catch (caught) {
      setRollbackError(caught);
      historyQuery.reload();
    } finally {
      setBusy(false);
    }
  };

  if (historyQuery.loading && !history) return <Loading label={`Loading baselines for ${suite.name}…`} />;

  return (
    <section className="panel stack">
      <div className="panel-head">
        <h2>
          <Link to={mode === "direct" ? `/direct/suites/${encodeURIComponent(suite.id)}` : `/suites/${encodeURIComponent(suite.id)}`}>
            {suite.name}
          </Link>{" "}
          <span className="version-badge">{mode === "managed" ? `v${String(suite.version)}` : suite.hash ? suite.hash.slice(0, 8) : "direct"}</span>
        </h2>
        <div className="page-actions">
          <span className="muted small">{baselines.length} baseline(s)</span>
          <Button type="button" variant="outline" size="sm" onClick={historyQuery.reload}>
            Refresh
          </Button>
        </div>
      </div>
      <ErrorBanner error={historyQuery.error} onRetry={historyQuery.reload} />
      {action.error ? <ErrorBanner error={action.error} /> : null}
      {notice ? <Notice tone="success">{notice}</Notice> : null}

      {active ? (
        <div className="baseline-active">
          <div>
            <span className="eyebrow">Active baseline</span>
            <strong>{active.label}</strong>
            <p className="muted small">
              From run{" "}
              {mode === "direct" ? (
                <code>{active.runId}</code>
              ) : (
                <Link to={runLink(mode, active.runId)} className="mono">
                  {active.runId.slice(0, 8)}
                </Link>
              )}{" "}
              · promoted {formatDate(active.createdAt)}
              {active.approvedBy ? ` · approved by ${active.approvedBy}` : ""}
            </p>
          </div>
          {mode === "managed" ? (
            <Button asChild variant="outline" size="sm">
              <Link to={runLink(mode, active.runId)}>Open baseline run</Link>
            </Button>
          ) : null}
        </div>
      ) : (
        <p className="muted">No active baseline for this suite yet. Approve a completed run or promote one from its run page.</p>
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
                  {mode === "direct" ? (
                    <code>{baseline.runId}</code>
                  ) : (
                    <Link to={runLink(mode, baseline.runId)} className="mono">
                      {baseline.runId.slice(0, 8)}
                    </Link>
                  )}{" "}
                  · {formatDate(baseline.createdAt)}
                  {baseline.approvedBy ? ` · ${baseline.approvedBy}` : ""}
                  {baseline.reason ? ` · ${baseline.reason}` : ""}
                </div>
              </div>
              {canEdit && !baseline.active ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setRollbackError(null);
                    setNotice(null);
                    setReason("");
                    setRollbackTarget(baseline);
                  }}
                >
                  Roll back to this baseline
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {events.length > 0 ? (
        <div className="baseline-audit">
          <h3>Baseline audit</h3>
          <ul className="event-list">
            {events.slice(0, 8).map((event) => (
              <li key={event.id}>
                <span>
                  <strong>{event.action.replaceAll("_", " ").replaceAll(".", " ")}</strong>{" "}
                  <span className="muted small">
                    {event.reason ? `${event.reason} · ` : ""}
                    {event.actor ?? ""}
                  </span>
                </span>
                <span className="muted small">{formatDate(event.createdAt)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {canRun || canEdit ? (
        <ResolutionPanel
          key={suite.id}
          suite={suite}
          history={history ?? { active: null, baselines: [], events: [], audit: [] }}
          canEdit={canEdit}
          onChanged={historyQuery.reload}
        />
      ) : null}

      {rollbackTarget ? (
        <Modal title="Roll back baseline?" onClose={() => { if (!busy) setRollbackTarget(null); }}>
          <div className="form-stack">
            <p className="muted">
              Restore <strong>{rollbackTarget.label || rollbackTarget.runId.slice(0, 8)}</strong> as the active baseline for{" "}
              <strong>{suite.name}</strong>. A new baseline record and audit event are written; earlier runs and evidence stay intact.
            </p>
            {rollbackError ? <ErrorBanner error={rollbackError} /> : null}
            <div className="field">
              <Label htmlFor={`baseline-rollback-reason-${suite.id}`}>Rollback reason</Label>
              <Textarea
                id={`baseline-rollback-reason-${suite.id}`}
                rows={3}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="Why is this baseline being restored?"
                maxLength={2000}
                autoFocus
              />
            </div>
            <div className="page-actions">
              <Button type="button" variant="outline" onClick={() => setRollbackTarget(null)} disabled={busy}>
                Cancel
              </Button>
              <Button type="button" onClick={() => void submitRollback()} disabled={busy || !reason.trim()}>
                {busy ? "Rolling back…" : "Roll back baseline"}
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}
    </section>
  );
}

export function BaselinesPage() {
  const { client, mode, sourceKey, epoch, canEdit, canRun } = useWorkflow();
  const suitesQuery = useQuery(["baseline-suites", sourceKey, epoch], (signal) => client.listSuites(signal));
  const suites = suitesQuery.data ?? [];

  return (
    <div className="page">
      <PageIntro
        eyebrow="Regression evidence"
        title="Baselines"
        actions={
          <Button type="button" variant="outline" size="sm" onClick={suitesQuery.reload}>
            Refresh suites
          </Button>
        }
      >
        Each suite has one active baseline. Promotion is conflict-checked and requires confirmation; rollback records a reason and keeps all prior
        evidence readable. {mode === "direct" ? "All baseline records stay on your self-hosted server." : "All baseline records stay in this workspace."}
      </PageIntro>
      <CapabilityBanner />
      <ErrorBanner error={suitesQuery.error} onRetry={suitesQuery.reload} />
      {suitesQuery.loading && !suitesQuery.data ? (
        <Loading />
      ) : suites.length === 0 ? (
        <EmptyState title="No suites yet">Create a suite and complete a run before promoting or approving a baseline.</EmptyState>
      ) : (
        <div className="stack">
          {suites.map((suite) => (
            <SuiteBaselinePanel key={suite.id} suite={suite} canEdit={canEdit} canRun={canRun} />
          ))}
        </div>
      )}
    </div>
  );
}
