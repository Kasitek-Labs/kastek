import { useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Button } from "@kasitek-labs/ui/button";
import { CodeBlock } from "@kasitek-labs/ui/code";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@kasitek-labs/ui/select";
import { Disclosure } from "@kasitek-labs/ui/disclosure";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@kasitek-labs/ui/table";
import { Textarea } from "@kasitek-labs/ui/textarea";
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

const ANY_FILTER = "__spectra_any__";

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
          <CodeBlock code={preview.input || "—"} copyable={false} />
        </div>
        <div>
          <small>Expected</small>
          <CodeBlock code={preview.expected || "—"} copyable={false} />
        </div>
        <div>
          <small>Actual</small>
          <CodeBlock code={preview.actual ?? "—"} copyable={false} />
        </div>
      </div>
      {preview.error ? (
        <div>
          <small className="muted">Error</small>
          <CodeBlock code={preview.error} copyable={false} />
        </div>
      ) : null}
      <Disclosure className="events-panel" summaryClassName="small muted" summary="Provenance details">
        <JsonPreview value={preview.provenance} />
      </Disclosure>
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
            <Label className="field field-grow">
              <span>Run ID</span>
              <Input value={runId} onChange={(event) => { setRunId(event.target.value); setPreview(null); }} placeholder="run id" />
            </Label>
            <Label className="field field-grow">
              <span>Case ID</span>
              <Input value={caseId} onChange={(event) => { setCaseId(event.target.value); setPreview(null); }} placeholder="case id" />
            </Label>
            <Button variant="outline" type="submit" style={{ alignSelf: "end" }} disabled={action.busy || !runId.trim() || !caseId.trim()}>
              Preview capture
            </Button>
          </form>
          {preview ? (
            <>
              <CapturePreviewPanel preview={preview} />
              <div className="field-row">
                <Label className="field field-grow">
                  <span>Capture title (optional)</span>
                  <Input value={title} onChange={(event) => setTitle(event.target.value)} />
                </Label>
                <Label className="field field-grow">
                  <span>Destination suite ID (optional)</span>
                  <Input value={destinationSuiteId} onChange={(event) => setDestinationSuiteId(event.target.value)} placeholder="support-smoke" />
                </Label>
              </div>
              <div>
                <Button variant="default" type="button" onClick={doCreateCapture} disabled={action.busy}>
                  Create capture record
                </Button>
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
          <div className="field" style={{ minWidth: 180 }}>
            <Label htmlFor="capture-status-filter">Status</Label>
            <Select
              value={status || ANY_FILTER}
              onValueChange={(value) => setStatus(value === ANY_FILTER ? "" : value)}
            >
              <SelectTrigger id="capture-status-filter" aria-label="Capture status filter">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY_FILTER}>Any</SelectItem>
                <SelectItem value="captured">captured</SelectItem>
                <SelectItem value="draft_ready">draft ready</SelectItem>
                <SelectItem value="published">published</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button variant="outline" size="sm" type="button" onClick={query.reload}>
            Refresh
          </Button>
        </div>
        <ErrorBanner error={query.error} onRetry={query.reload} />
        {query.loading && captures.length === 0 ? <Loading label="Loading captures…" /> : null}
        {!query.loading && captures.length === 0 ? (
          <EmptyState title="No captures yet">Preview a failing trial above to produce a redacted capture with provenance.</EmptyState>
        ) : null}
        {captures.length > 0 ? (
          <Table className="data-table">
              <TableHeader>
                <TableRow>
                  <TableHead>Capture</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Run / case</TableHead>
                  <TableHead>Redactions</TableHead>
                  <TableHead>Destination</TableHead>
                  <TableHead>Updated</TableHead>
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {captures.map((capture) => (
                  <TableRow key={capture.id}>
                    <TableCell>
                      <strong>{capture.title || capture.caseId}</strong>
                      <div className="muted small"><code>{capture.id}</code></div>
                    </TableCell>
                    <TableCell>
                      <StatusPill status={capture.status} />
                    </TableCell>
                    <TableCell>
                      <code className="small">{capture.runId.slice(0, 10)}</code>
                      <div className="muted small">{capture.caseId}</div>
                    </TableCell>
                    <TableCell>{capture.redactions.length}</TableCell>
                    <TableCell>{capture.destinationSuiteId ?? <span className="muted">—</span>}</TableCell>
                    <TableCell>{formatDate(capture.updatedAt)}</TableCell>
                    <TableCell>
                      <div className="chip-row" style={{ margin: 0 }}>
                        <Button variant="ghost" size="sm" type="button" onClick={() => void openCapture(capture)}>
                          View
                        </Button>
                        <Button variant="ghost" size="sm" type="button" onClick={() => exportCapture(capture)}>
                          Export
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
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
                <CodeBlock code={detailQuery.input || "—"} copyable={false} />
              </div>
              <div>
                <small>Expected</small>
                <CodeBlock code={detailQuery.expected || "—"} copyable={false} />
              </div>
              <div>
                <small>Actual</small>
                <CodeBlock code={detailQuery.actual ?? "—"} copyable={false} />
              </div>
            </div>
            <Disclosure className="events-panel" summaryClassName="small muted" summary="Provenance">
              <JsonPreview value={detailQuery.provenance} />
            </Disclosure>

            <div className="panel stack">
              <h3>Draft case</h3>
              {detailQuery.draftCase ? (
                <>
                  <JsonPreview value={detailQuery.draftCase} />
                  {canEdit && detailQuery.status !== "published" ? (
                    <div>
                      <Button variant="default" type="button" onClick={() => setPublishConfirm(true)} disabled={action.busy}>
                        Publish to suite…
                      </Button>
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
                        <Label className="field field-grow">
                          <span>Destination suite ID</span>
                          <Input value={draftSuiteId} onChange={(event) => setDraftSuiteId(event.target.value)} placeholder="support-smoke" />
                        </Label>
                        <Label className="field field-grow">
                          <span>New case ID (optional)</span>
                          <Input value={draftCaseId} onChange={(event) => setDraftCaseId(event.target.value)} placeholder="capture-xxxx" />
                        </Label>
                      </div>
                      <Label className="field">
                        <span>Expected output</span>
                        <Textarea rows={3} value={draftExpected} onChange={(event) => setDraftExpected(event.target.value)} />
                      </Label>
                      <div>
                        <Button variant="outline" type="button" onClick={doDraftCase} disabled={action.busy || !draftSuiteId.trim()}>
                          Create draft case
                        </Button>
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
                      <Label className="field field-grow">
                        <span>Rerun target ID (optional; defaults to original run target)</span>
                        <Input value={rerunTargetId} onChange={(event) => setRerunTargetId(event.target.value)} />
                      </Label>
                      <Button variant="outline" type="button" style={{ alignSelf: "end" }} onClick={doRerun} disabled={action.busy}>
                        Rerun captured case
                      </Button>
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
              <Button variant="outline" size="sm" type="button" onClick={() => exportCapture(detailQuery)}>
                Export capture JSON
              </Button>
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
          <Label className="field field-grow">
            <span>Run ID</span>
            <Input value={runId} onChange={(event) => { setRunId(event.target.value); setPreview(null); }} placeholder="run id" />
          </Label>
          <Label className="field field-grow">
            <span>Task / case ID</span>
            <Input value={taskId} onChange={(event) => { setTaskId(event.target.value); setPreview(null); }} placeholder="task id" />
          </Label>
          <Label className="field" style={{ width: 100 }}>
            <span>Trial</span>
            <Input value={trial} onChange={(event) => setTrial(event.target.value)} inputMode="numeric" />
          </Label>
          <Button variant="outline" type="submit" style={{ alignSelf: "end" }} disabled={action.busy || !runId.trim() || !taskId.trim()}>
            Review capture
          </Button>
        </form>
        {preview ? <CapturePreviewPanel preview={preview} /> : null}
      </section>

      <section className="panel stack">
        <div className="panel-head">
          <h2>Capture from trial into a suite</h2>
        </div>
        <form className="stack" onSubmit={doCreate}>
          <div className="field-row">
            <Label className="field field-grow">
              <span>Suite path (relative to server workspace)</span>
              <Input value={suitePath} onChange={(event) => setSuitePath(event.target.value)} placeholder="suites/support.yaml" />
            </Label>
            <Label className="field field-grow">
              <span>New task ID</span>
              <Input value={newTaskId} onChange={(event) => setNewTaskId(event.target.value)} placeholder="captured-order-status" />
            </Label>
          </div>
          <div className="field-row">
            <Label className="field field-grow">
              <span>Title (optional)</span>
              <Input value={title} onChange={(event) => setTitle(event.target.value)} />
            </Label>
            <Label className="field field-grow">
              <span>Expected output (optional)</span>
              <Input value={expected} onChange={(event) => setExpected(event.target.value)} />
            </Label>
          </div>
          <div>
            <Button variant="default"
              type="submit"
              disabled={action.busy || !runId.trim() || !taskId.trim() || !suitePath.trim() || !newTaskId.trim()}
            >
              Capture into suite
            </Button>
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
          ? "Redacted captures, published cases and reruns."
          : "Review redacted trial captures and add captured tasks to suites on your direct server."}
      </PageIntro>
      <CapabilityBanner />
      {mode === "managed" ? <ManagedCaptures /> : <DirectCaptures />}
    </div>
  );
}
