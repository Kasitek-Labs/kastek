import { useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "../../lib/useQuery";
import { useWorkflow } from "../../state/workflow";
import type { CapturePreview, WorkflowCapture } from "../../lib/types";
import { EmptyState, ErrorBanner, formatDate, Loading, Modal, Notice, StatusPill } from "../../components/ui";
import {
  ActionFeedback,
  CapabilityBanner,
  ConfirmDialog,
  JsonPreview,
  MetaGrid,
  PageIntro,
  downloadTextFile,
  useAction,
} from "../../components/workflow";

function CapturePreviewPanel({ preview }: { preview: CapturePreview }) {
  return (
    <div className="stack">
      <MetaGrid
        entries={[
          ["Trial", preview.trialId ?? "—"],
          ["Provenance source", String(preview.provenance.source ?? (preview.provenance.runId ? "run" : "—"))],
          ["Run", String(preview.provenance.runId ?? "—")],
          ["Suite", String(preview.provenance.suiteId ?? preview.provenance.suitePath ?? "—")],
          ["Trial fingerprint", String(preview.provenance.trialFingerprint ?? "—")],
        ]}
      />
      {preview.redactions.length > 0 ? (
        <Notice tone="warning">
          <strong>Redactions applied ({preview.redactions.length}):</strong>{" "}
          {preview.redactions.map((item) => `${item.path} (${item.rule})`).join(", ")}
        </Notice>
      ) : (
        <Notice tone="info">No redactions were applied to the previewed fields.</Notice>
      )}
      <div className="actual-grid">
        <div>
          <small>Input</small>
          <pre className="code-block">{preview.input || "—"}</pre>
        </div>
        <div>
          <small>Expected</small>
          <pre className="code-block">{preview.expected || "—"}</pre>
        </div>
        <div>
          <small>Actual</small>
          <pre className="code-block">{preview.actual ?? "—"}</pre>
        </div>
      </div>
      {preview.error ? (
        <div>
          <small className="muted">Error</small>
          <pre className="code-block">{preview.error}</pre>
        </div>
      ) : null}
      <details className="events-panel">
        <summary className="small muted">Provenance details</summary>
        <JsonPreview value={preview.provenance} />
      </details>
    </div>
  );
}

/* ------------------------------------------------------------------ managed */

function ManagedCaptures() {
  const { client, sourceKey, epoch, canEdit, canRun } = useWorkflow();
  const [status, setStatus] = useState("");
  const query = useQuery(["captures", sourceKey, epoch, status], (signal) => client.listCaptures(status || undefined, signal));
  const action = useAction();
  const captures = query.data ?? [];

  const [runId, setRunId] = useState("");
  const [caseId, setCaseId] = useState("");
  const [preview, setPreview] = useState<CapturePreview | null>(null);
  const [title, setTitle] = useState("");
  const [destinationSuiteId, setDestinationSuiteId] = useState("");

  const [selected, setSelected] = useState<WorkflowCapture | null>(null);
  const [detailQuery, setDetailQuery] = useState<WorkflowCapture | null>(null);
  const [draftSuiteId, setDraftSuiteId] = useState("");
  const [draftCaseId, setDraftCaseId] = useState("");
  const [draftExpected, setDraftExpected] = useState("");
  const [publishConfirm, setPublishConfirm] = useState(false);
  const [rerunTargetId, setRerunTargetId] = useState("");
  const [rerunResult, setRerunResult] = useState<{ runId: string; created?: boolean } | null>(null);

  const openCapture = async (capture: WorkflowCapture) => {
    setSelected(capture);
    setDetailQuery(capture);
    setDraftSuiteId(capture.destinationSuiteId ?? "");
    setDraftCaseId("");
    setDraftExpected(capture.expected ?? "");
    setRerunTargetId("");
    setRerunResult(null);
    action.clear();
    const fresh = await action.run(() => client.getCapture(capture.id));
    if (fresh) setDetailQuery(fresh);
  };

  const doPreview = async (event: FormEvent) => {
    event.preventDefault();
    const result = await action.run(() => client.previewCapture(runId.trim(), caseId.trim()));
    if (result) {
      setPreview(result);
      const provCase = String(result.provenance.caseId ?? "");
      if (!title) setTitle(provCase || caseId.trim());
    }
  };

  const doCreateCapture = async () => {
    if (!preview) return;
    const result = await action.run(
      () =>
        client.createCapture({
          runId: runId.trim(),
          caseId: caseId.trim(),
          ...(title.trim() ? { title: title.trim() } : {}),
          ...(destinationSuiteId.trim() ? { destinationSuiteId: destinationSuiteId.trim() } : {}),
        }),
      "Capture recorded with redacted inputs and provenance.",
    );
    if (result) {
      setPreview(null);
      setRunId("");
      setCaseId("");
      setTitle("");
      setDestinationSuiteId("");
      query.reload();
      void openCapture(result);
    }
  };

  const doDraftCase = async () => {
    if (!detailQuery) return;
    const result = await action.run(
      () =>
        client.draftCaptureCase(detailQuery.id, {
          suiteId: draftSuiteId.trim(),
          ...(draftCaseId.trim() ? { caseId: draftCaseId.trim() } : {}),
          ...(draftExpected ? { expected: draftExpected } : {}),
        }),
      "Draft case created for review.",
    );
    if (result) {
      setDetailQuery(result);
      setSelected(result);
      query.reload();
    }
  };

  const doPublish = async () => {
    if (!detailQuery) return;
    const result = await action.run(
      () => client.publishCapture(detailQuery.id, { confirm: true }),
      "Captured case published to the destination suite.",
    );
    if (result) {
      setPublishConfirm(false);
      setDetailQuery(result);
      setSelected(result);
      query.reload();
    }
  };

  const doRerun = async () => {
    if (!detailQuery) return;
    const result = await action.run(
      () => client.rerunCapture(detailQuery.id, rerunTargetId.trim() ? { targetId: rerunTargetId.trim() } : {}),
      "Capture rerun queued.",
    );
    if (result?.run?.id) {
      setRerunResult({ runId: result.run.id, ...(result.created !== undefined ? { created: result.created } : {}) });
      query.reload();
    }
  };

  const exportCapture = (capture: WorkflowCapture) => {
    downloadTextFile(`capture-${capture.id}.json`, JSON.stringify(capture.raw, null, 2));
  };

  return (
    <div className="stack">
      <ActionFeedback error={action.error} notice={action.notice} />

      {canRun ? (
        <section className="panel stack">
          <div className="panel-head">
            <h2>Capture from a trial</h2>
            <span className="muted small">Preview redactions, capture provenance, then draft a case</span>
          </div>
          <form className="field-row" onSubmit={doPreview}>
            <label className="field field-grow">
              <span>Run ID</span>
              <input value={runId} onChange={(event) => { setRunId(event.target.value); setPreview(null); }} placeholder="run id" />
            </label>
            <label className="field field-grow">
              <span>Case ID</span>
              <input value={caseId} onChange={(event) => { setCaseId(event.target.value); setPreview(null); }} placeholder="case id" />
            </label>
            <button type="submit" className="btn" style={{ alignSelf: "end" }} disabled={action.busy || !runId.trim() || !caseId.trim()}>
              Preview capture
            </button>
          </form>
          {preview ? (
            <>
              <CapturePreviewPanel preview={preview} />
              <div className="field-row">
                <label className="field field-grow">
                  <span>Capture title (optional)</span>
                  <input value={title} onChange={(event) => setTitle(event.target.value)} />
                </label>
                <label className="field field-grow">
                  <span>Destination suite ID (optional)</span>
                  <input value={destinationSuiteId} onChange={(event) => setDestinationSuiteId(event.target.value)} placeholder="support-smoke" />
                </label>
              </div>
              <div>
                <button type="button" className="btn btn-primary" onClick={doCreateCapture} disabled={action.busy}>
                  Create capture record
                </button>
              </div>
            </>
          ) : null}
        </section>
      ) : (
        <Notice tone="info">Your role can review captures but cannot create capture records.</Notice>
      )}

      <section className="panel stack">
        <div className="toolbar">
          <h2 style={{ margin: 0 }}>Captured cases</h2>
          <label className="field" style={{ minWidth: 180 }}>
            <span>Status</span>
            <select value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Capture status filter">
              <option value="">Any</option>
              <option value="captured">captured</option>
              <option value="draft_ready">draft ready</option>
              <option value="published">published</option>
            </select>
          </label>
          <button type="button" className="btn btn-small" onClick={query.reload}>
            Refresh
          </button>
        </div>
        <ErrorBanner error={query.error} onRetry={query.reload} />
        {query.loading && captures.length === 0 ? <Loading label="Loading captures…" /> : null}
        {!query.loading && captures.length === 0 ? (
          <EmptyState title="No captures yet">Preview a failing trial above to produce a redacted capture with provenance.</EmptyState>
        ) : null}
        {captures.length > 0 ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Capture</th>
                  <th>Status</th>
                  <th>Run / case</th>
                  <th>Redactions</th>
                  <th>Destination</th>
                  <th>Updated</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {captures.map((capture) => (
                  <tr key={capture.id}>
                    <td>
                      <strong>{capture.title || capture.caseId}</strong>
                      <div className="muted small"><code>{capture.id}</code></div>
                    </td>
                    <td>
                      <StatusPill status={capture.status} />
                    </td>
                    <td>
                      <code className="small">{capture.runId.slice(0, 10)}</code>
                      <div className="muted small">{capture.caseId}</div>
                    </td>
                    <td>{capture.redactions.length}</td>
                    <td>{capture.destinationSuiteId ?? <span className="muted">—</span>}</td>
                    <td>{formatDate(capture.updatedAt)}</td>
                    <td>
                      <div className="chip-row" style={{ margin: 0 }}>
                        <button type="button" className="btn btn-small btn-ghost" onClick={() => void openCapture(capture)}>
                          View
                        </button>
                        <button type="button" className="btn btn-small btn-ghost" onClick={() => exportCapture(capture)}>
                          Export
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      {selected && detailQuery ? (
        <Modal title={`Capture ${selected.title || selected.id}`} onClose={() => { setSelected(null); setDetailQuery(null); }} wide>
          <div className="stack">
            <MetaGrid
              entries={[
                ["Capture ID", <code key="id">{detailQuery.id}</code>],
                ["Status", <StatusPill key="st" status={detailQuery.status} />],
                ["Run", <Link key="run" to={`/runs/${encodeURIComponent(detailQuery.runId)}`}>{detailQuery.runId}</Link>],
                ["Case", detailQuery.caseId],
                ["Destination suite", detailQuery.destinationSuiteId ?? "—"],
                ["Last rerun run", detailQuery.lastRerunRunId ? <Link key="rr" to={`/runs/${encodeURIComponent(detailQuery.lastRerunRunId)}`}>{detailQuery.lastRerunRunId}</Link> : "—"],
              ]}
            />
            {detailQuery.redactions.length > 0 ? (
              <Notice tone="warning">
                Redactions: {detailQuery.redactions.map((item) => `${item.path} (${item.rule})`).join(", ")}
              </Notice>
            ) : null}
            <div className="actual-grid">
              <div>
                <small>Input</small>
                <pre className="code-block">{detailQuery.input || "—"}</pre>
              </div>
              <div>
                <small>Expected</small>
                <pre className="code-block">{detailQuery.expected || "—"}</pre>
              </div>
              <div>
                <small>Actual</small>
                <pre className="code-block">{detailQuery.actual ?? "—"}</pre>
              </div>
            </div>
            <details className="events-panel">
              <summary className="small muted">Provenance</summary>
              <JsonPreview value={detailQuery.provenance} />
            </details>

            <div className="panel stack">
              <h3>Draft case</h3>
              {detailQuery.draftCase ? (
                <>
                  <JsonPreview value={detailQuery.draftCase} />
                  {canEdit && detailQuery.status !== "published" ? (
                    <div>
                      <button type="button" className="btn btn-primary" onClick={() => setPublishConfirm(true)} disabled={action.busy}>
                        Publish to suite…
                      </button>
                    </div>
                  ) : null}
                </>
              ) : canRun ? (
                <div className="stack">
                  {detailQuery.publishedCase ? (
                    <Notice tone="success">Capture already published to a suite.</Notice>
                  ) : (
                    <>
                      <div className="field-row">
                        <label className="field field-grow">
                          <span>Destination suite ID</span>
                          <input value={draftSuiteId} onChange={(event) => setDraftSuiteId(event.target.value)} placeholder="support-smoke" />
                        </label>
                        <label className="field field-grow">
                          <span>New case ID (optional)</span>
                          <input value={draftCaseId} onChange={(event) => setDraftCaseId(event.target.value)} placeholder="capture-xxxx" />
                        </label>
                      </div>
                      <label className="field">
                        <span>Expected output</span>
                        <textarea rows={3} value={draftExpected} onChange={(event) => setDraftExpected(event.target.value)} />
                      </label>
                      <div>
                        <button type="button" className="btn" onClick={doDraftCase} disabled={action.busy || !draftSuiteId.trim()}>
                          Create draft case
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <p className="muted small">Your role cannot create draft cases.</p>
              )}
            </div>

            {detailQuery.publishedCase ? (
              <div className="panel stack">
                <h3>Published case</h3>
                <JsonPreview value={detailQuery.publishedCase} />
                {canRun ? (
                  <div className="stack">
                    <div className="field-row">
                      <label className="field field-grow">
                        <span>Rerun target ID (optional; defaults to original run target)</span>
                        <input value={rerunTargetId} onChange={(event) => setRerunTargetId(event.target.value)} />
                      </label>
                      <button type="button" className="btn" style={{ alignSelf: "end" }} onClick={doRerun} disabled={action.busy}>
                        Rerun captured case
                      </button>
                    </div>
                    {rerunResult ? (
                      <Notice tone="success">
                        Rerun queued as <Link to={`/runs/${encodeURIComponent(rerunResult.runId)}`}>{rerunResult.runId}</Link>
                        {rerunResult.created === false ? " (existing idempotent run reused)" : ""}.
                      </Notice>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}

            <div>
              <button type="button" className="btn btn-small" onClick={() => exportCapture(detailQuery)}>
                Export capture JSON
              </button>
            </div>
          </div>
        </Modal>
      ) : null}

      {publishConfirm && detailQuery ? (
        <ConfirmDialog
          title="Publish captured case to suite?"
          confirmLabel="Publish case"
          busy={action.busy}
          onCancel={() => setPublishConfirm(false)}
          onConfirm={doPublish}
        >
          Publishing appends the drafted case <code>{String((detailQuery.draftCase as Record<string, unknown> | null | undefined)?.caseId ?? "")}</code> to
          suite <code>{draftSuiteId || detailQuery.destinationSuiteId}</code> as a new immutable suite revision. The capture provenance is
          carried into the published case.
        </ConfirmDialog>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------- direct */

function DirectCaptures() {
  const { client } = useWorkflow();
  const action = useAction();
  const [runId, setRunId] = useState("");
  const [taskId, setTaskId] = useState("");
  const [trial, setTrial] = useState("1");
  const [preview, setPreview] = useState<CapturePreview | null>(null);
  const [suitePath, setSuitePath] = useState("");
  const [newTaskId, setNewTaskId] = useState("");
  const [title, setTitle] = useState("");
  const [expected, setExpected] = useState("");
  const [captureResult, setCaptureResult] = useState<Record<string, unknown> | null>(null);

  const doPreview = async (event: FormEvent) => {
    event.preventDefault();
    const result = await action.run(() =>
      client.previewDirectCapture({ runId: runId.trim(), taskId: taskId.trim(), trial: Number(trial) || 1 }),
    );
    if (result) setPreview(result);
  };

  const doCreate = async (event: FormEvent) => {
    event.preventDefault();
    const result = await action.run(() =>
      client.createDirectCapture({
        runId: runId.trim(),
        taskId: taskId.trim(),
        trial: Number(trial) || 1,
        suitePath: suitePath.trim(),
        newTaskId: newTaskId.trim(),
        title: title.trim() || undefined,
        expected: expected.trim() || undefined,
      }),
    );
    if (result) setCaptureResult(result);
  };

  return (
    <div className="stack">
      <ActionFeedback error={action.error} notice={action.notice} />
      <Notice tone="info">
        <strong>Direct capture review is legacy.</strong> Direct self-hosted servers expose trial capture review and capture-from-trial
        endpoints, but do not store hosted capture records, draft-case lifecycle, publication confirmation, rerun tracking, or capture
        listings. Hosted workspaces provide the full capture record workflow; use the forms below on direct servers.
      </Notice>
      <section className="panel stack">
        <div className="panel-head">
          <h2>Review a trial capture</h2>
        </div>
        <form className="field-row" onSubmit={doPreview}>
          <label className="field field-grow">
            <span>Run ID</span>
            <input value={runId} onChange={(event) => { setRunId(event.target.value); setPreview(null); }} placeholder="run id" />
          </label>
          <label className="field field-grow">
            <span>Task / case ID</span>
            <input value={taskId} onChange={(event) => { setTaskId(event.target.value); setPreview(null); }} placeholder="task id" />
          </label>
          <label className="field" style={{ width: 100 }}>
            <span>Trial</span>
            <input value={trial} onChange={(event) => setTrial(event.target.value)} inputMode="numeric" />
          </label>
          <button type="submit" className="btn" style={{ alignSelf: "end" }} disabled={action.busy || !runId.trim() || !taskId.trim()}>
            Review capture
          </button>
        </form>
        {preview ? <CapturePreviewPanel preview={preview} /> : null}
      </section>

      <section className="panel stack">
        <div className="panel-head">
          <h2>Capture from trial into a suite</h2>
        </div>
        <form className="stack" onSubmit={doCreate}>
          <div className="field-row">
            <label className="field field-grow">
              <span>Suite path (relative to server workspace)</span>
              <input value={suitePath} onChange={(event) => setSuitePath(event.target.value)} placeholder="suites/support.yaml" />
            </label>
            <label className="field field-grow">
              <span>New task ID</span>
              <input value={newTaskId} onChange={(event) => setNewTaskId(event.target.value)} placeholder="captured-order-status" />
            </label>
          </div>
          <div className="field-row">
            <label className="field field-grow">
              <span>Title (optional)</span>
              <input value={title} onChange={(event) => setTitle(event.target.value)} />
            </label>
            <label className="field field-grow">
              <span>Expected output (optional)</span>
              <input value={expected} onChange={(event) => setExpected(event.target.value)} />
            </label>
          </div>
          <div>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={action.busy || !runId.trim() || !taskId.trim() || !suitePath.trim() || !newTaskId.trim()}
            >
              Capture into suite
            </button>
          </div>
        </form>
        {captureResult ? (
          <div className="stack">
            <Notice tone="success">Capture result returned by the direct server.</Notice>
            <JsonPreview value={captureResult} />
          </div>
        ) : null}
      </section>
    </div>
  );
}

export function CapturesPage() {
  const { mode } = useWorkflow();
  return (
    <div className="page">
      <PageIntro
        eyebrow="Evidence"
        title={mode === "managed" ? "Captures & evidence" : "Capture review"}
      >
        {mode === "managed"
          ? "Turn trial evidence into redacted captures with provenance, review draft cases, publish with explicit confirmation, and rerun captured cases."
          : "Review redacted trial captures and add captured tasks to suites on your direct server."}
      </PageIntro>
      <CapabilityBanner />
      {mode === "managed" ? <ManagedCaptures /> : <DirectCaptures />}
    </div>
  );
}
