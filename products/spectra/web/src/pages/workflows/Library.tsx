import { useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "../../lib/useQuery";
import { useWorkflow } from "../../state/workflow";
import type { DatasetPreview, TrustCheckResult, WorkflowDataset, WorkflowGrader } from "../../lib/types";
import { EmptyState, ErrorBanner, formatDate, Loading, Modal, Notice, StatusPill } from "../../components/ui";
import {
  ActionFeedback,
  CapabilityBanner,
  ConfirmDialog,
  JsonEditor,
  JsonPreview,
  MetaGrid,
  PageIntro,
  downloadBlob,
  useAction,
  useTabQuery,
} from "../../components/workflow";

function pretty(value: unknown): string {
  return JSON.stringify(value ?? {}, null, 2);
}

/* ---------------------------------------------------------------- datasets */

function DatasetsTab() {
  const { client, sourceKey, epoch, canEdit } = useWorkflow();
  const listQuery = useQuery(["datasets", sourceKey, epoch], (signal) => client.listDatasets(signal));
  const revisionsQuery = useQuery(["dataset-revisions", sourceKey, epoch], (signal) => client.datasetRevisions(signal));
  const action = useAction();
  const [name, setName] = useState("");
  const [version, setVersion] = useState("1");
  const [format, setFormat] = useState("jsonl");
  const [content, setContent] = useState("");
  const [pinned, setPinned] = useState(false);
  const [preview, setPreview] = useState<DatasetPreview | null>(null);
  const [confirmPin, setConfirmPin] = useState<{ dataset: WorkflowDataset; pinned: boolean } | null>(null);

  const datasets = listQuery.data ?? [];
  const revisions = revisionsQuery.data ?? [];
  const canPin = client.capabilities.datasetPin;

  const doPreview = async (event?: FormEvent) => {
    event?.preventDefault();
    const result = await action.run(() => client.previewDataset({ format, content }));
    if (result) setPreview(result);
  };

  const doCreate = async () => {
    const result = await action.run(
      () =>
        client.createDataset({
          name: name.trim(),
          version: version.trim() || "1",
          format,
          content,
          ...(canPin && pinned ? { pinned } : {}),
        }),
      "Dataset revision published.",
    );
    if (result) {
      setPreview(null);
      setContent("");
      setName("");
      setVersion("1");
      setPinned(false);
      listQuery.reload();
      revisionsQuery.reload();
    }
  };

  const download = async (dataset: WorkflowDataset) => {
    const result = await action.run(() => client.downloadDataset(dataset.id, `${dataset.name}-${dataset.version}.${dataset.format}`));
    if (result) downloadBlob(result.blob, result.name);
  };

  const doPin = async () => {
    if (!confirmPin) return;
    const ok = await action.run(async () => {
      await client.pinDataset(confirmPin.dataset.id, confirmPin.pinned);
      return true;
    }, confirmPin.pinned ? "Dataset pinned." : "Dataset unpinned.");
    if (ok !== undefined) {
      setConfirmPin(null);
      listQuery.reload();
      revisionsQuery.reload();
    }
  };

  return (
    <div className="stack">
      <ActionFeedback error={action.error} notice={action.notice} />
      {canEdit ? (
        <section className="panel stack">
          <div className="panel-head">
            <h2>Import dataset revision</h2>
            <span className="muted small">jsonl · json · csv · yaml</span>
          </div>
          <form className="stack" onSubmit={doPreview}>
            <div className="field-row">
              <label className="field field-grow">
                <span>Dataset name</span>
                <input value={name} onChange={(event) => setName(event.target.value)} placeholder="support-tickets" />
              </label>
              <label className="field" style={{ width: 140 }}>
                <span>Version</span>
                <input value={version} onChange={(event) => setVersion(event.target.value)} />
              </label>
              <label className="field" style={{ width: 140 }}>
                <span>Format</span>
                <select value={format} onChange={(event) => setFormat(event.target.value)}>
                  <option value="jsonl">JSONL</option>
                  <option value="json">JSON</option>
                  <option value="csv">CSV</option>
                  <option value="yaml">YAML</option>
                </select>
              </label>
              {canPin ? (
                <label className="field-check" style={{ alignSelf: "end", paddingBottom: 10 }}>
                  <input type="checkbox" checked={pinned} onChange={(event) => setPinned(event.target.checked)} />
                  Pin revision
                </label>
              ) : null}
            </div>
            <label className="field">
              <span>Dataset content</span>
              <textarea
                className="mono"
                rows={8}
                spellCheck={false}
                value={content}
                onChange={(event) => {
                  setContent(event.target.value);
                  setPreview(null);
                }}
                placeholder={'{"id":"t1","input":"Where is my order?","expected":"Look up order status"}'}
              />
              <small>Published dataset revisions are immutable. Use a new version to publish changes.</small>
            </label>
            <div className="toolbar">
              <button type="submit" className="btn" disabled={action.busy || !content.trim()}>
                Preview
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={doCreate}
                disabled={action.busy || !name.trim() || !content.trim() || !preview?.valid}
              >
                Publish revision
              </button>
            </div>
          </form>
          {preview ? (
            <div className="stack">
              <Notice tone={preview.valid ? "success" : "error"}>
                {preview.valid ? `Preview valid: ${preview.rowCount} rows, ${preview.columns.length} columns.` : "Preview found errors."}
              </Notice>
              {preview.errors.length > 0 ? (
                <ul className="simple-list">
                  {preview.errors.map((error, index) => (
                    <li key={index}>{error}</li>
                  ))}
                </ul>
              ) : null}
              {preview.columns.length > 0 ? (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        {preview.columns.map((column) => (
                          <th key={column}>{column}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {preview.sample.map((row, index) => (
                        <tr key={index}>
                          {preview.columns.map((column) => (
                            <td key={column}>
                              {typeof row === "object" && row !== null
                                ? String((row as Record<string, unknown>)[column] ?? "")
                                : String(row)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      <section className="panel stack">
        <div className="panel-head">
          <h2>Datasets</h2>
          <button type="button" className="btn btn-small" onClick={() => { listQuery.reload(); revisionsQuery.reload(); }}>
            Refresh
          </button>
        </div>
        <ErrorBanner error={listQuery.error} onRetry={listQuery.reload} />
        {listQuery.loading && datasets.length === 0 ? <Loading label="Loading datasets…" /> : null}
        {!listQuery.loading && datasets.length === 0 ? <EmptyState title="No datasets yet">Import a dataset revision to pin it into regression plans.</EmptyState> : null}
        {datasets.length > 0 ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Dataset</th>
                  <th>Format</th>
                  <th>Rows</th>
                  <th>Digest</th>
                  <th>Pinned</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {datasets.map((dataset) => (
                  <tr key={dataset.id}>
                    <td>
                      <strong>{dataset.name}</strong> <span className="version-badge">v{dataset.version}</span>
                      <div className="muted small">
                        <code>{dataset.id}</code>
                      </div>
                    </td>
                    <td>{dataset.format}</td>
                    <td>{dataset.rowCount}</td>
                    <td>
                      <code className="small">{dataset.sha256.slice(0, 16) || "—"}</code>
                    </td>
                    <td>{dataset.pinned ? <span className="chip chip-improved">pinned</span> : <span className="muted">—</span>}</td>
                    <td>{formatDate(dataset.createdAt)}</td>
                    <td>
                      <div className="chip-row" style={{ margin: 0 }}>
                        <button type="button" className="btn btn-small btn-ghost" onClick={() => download(dataset)} disabled={action.busy}>
                          Download
                        </button>
                        {canPin && canEdit ? (
                          <button
                            type="button"
                            className="btn btn-small"
                            onClick={() => setConfirmPin({ dataset, pinned: !dataset.pinned })}
                            disabled={action.busy}
                          >
                            {dataset.pinned ? "Unpin" : "Pin"}
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        {!canPin ? (
          <p className="muted small">Direct servers do not support dataset pinning; dataset revisions stay immutable and are referenced by digest.</p>
        ) : null}
      </section>

      <section className="panel stack">
        <div className="panel-head">
          <h2>Revision history</h2>
        </div>
        <ErrorBanner error={revisionsQuery.error} onRetry={revisionsQuery.reload} />
        {revisions.length === 0 ? <p className="muted small">No revision groups recorded.</p> : null}
        {revisions.map((group) => (
          <div key={group.name} className="stack">
            <strong>{group.name}</strong>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Version</th>
                    <th>Rows</th>
                    <th>Digest</th>
                    <th>Pinned</th>
                    <th>Created</th>
                  </tr>
                </thead>
                <tbody>
                  {group.versions.map((item) => (
                    <tr key={item.id}>
                      <td>{item.version}</td>
                      <td>{item.rowCount ?? "—"}</td>
                      <td><code className="small">{item.digest?.slice(0, 16) ?? "—"}</code></td>
                      <td>{item.pinned ? "yes" : "—"}</td>
                      <td>{formatDate(item.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </section>

      {confirmPin ? (
        <ConfirmDialog
          title={confirmPin.pinned ? "Pin dataset revision?" : "Unpin dataset revision?"}
          confirmLabel={confirmPin.pinned ? "Pin" : "Unpin"}
          busy={action.busy}
          onCancel={() => setConfirmPin(null)}
          onConfirm={doPin}
        >
          {confirmPin.pinned
            ? `Pin ${confirmPin.dataset.name} v${confirmPin.dataset.version} so plans retain this exact digest.`
            : `Unpin ${confirmPin.dataset.name} v${confirmPin.dataset.version}?`}
        </ConfirmDialog>
      ) : null}
    </div>
  );
}

/* ----------------------------------------------------------------- graders */

function GradersTab() {
  const { client, sourceKey, epoch, canEdit } = useWorkflow();
  const supported = client.capabilities.graders;
  const listQuery = useQuery(["graders", sourceKey, epoch], (signal) => client.listGraders(signal), supported);
  const action = useAction();
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<WorkflowGrader | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [type, setType] = useState<"contains" | "equals" | "regex">("equals");
  const [value, setValue] = useState("");
  const [ignoreCase, setIgnoreCase] = useState(true);
  const [trim, setTrim] = useState(false);
  const [samplesText, setSamplesText] = useState("[]");
  const [samplesError, setSamplesError] = useState<string | null>(null);
  const [qualifyTarget, setQualifyTarget] = useState<{ grader: WorkflowGrader; mode: "qualify" | "recalibrate" } | null>(null);
  const [qualifySamples, setQualifySamples] = useState("[]");
  const [invalidateTarget, setInvalidateTarget] = useState<WorkflowGrader | null>(null);
  const [invalidateReason, setInvalidateReason] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<WorkflowGrader | null>(null);

  const graders = listQuery.data ?? [];

  if (!supported) {
    return (
      <div className="stack">
        <Notice tone="info">
          <strong>Grader library is hosted-only.</strong> Direct self-hosted servers do not expose grader CRUD, qualification, invalidation,
          or recalibration endpoints. The old direct console's grader creation was local-only and never persisted.
          <div className="small" style={{ marginTop: 4 }}>
            Replacement: deterministic graders on direct servers are defined per case in suite files (<code>grader.type</code>:
            <code> equals</code>, <code>contains</code>, or <code>regex</code>). Hosted workspaces additionally support library graders
            with qualification history.
          </div>
        </Notice>
        <div className="panel stack">
          <h2>Deterministic grader types</h2>
          <ul className="simple-list">
            <li><code>equals</code> — exact string match; optional value, ignoreCase, trim.</li>
            <li><code>contains</code> — substring match; requires value; optional ignoreCase.</li>
            <li><code>regex</code> — regular expression tested against actual output; optional ignoreCase.</li>
          </ul>
          <p className="muted small">LLM judge graders are not part of the hosted deterministic library; hosted APIs reject judge definitions explicitly.</p>
        </div>
      </div>
    );
  }

  const openCreate = () => {
    setEditing(null);
    setName("");
    setDescription("");
    setType("equals");
    setValue("");
    setIgnoreCase(true);
    setTrim(false);
    setSamplesText("[]");
    setSamplesError(null);
    setEditorOpen(true);
  };

  const openEdit = (grader: WorkflowGrader) => {
    setEditing(grader);
    setName(grader.name);
    setDescription(grader.description);
    setType((["contains", "equals", "regex"].includes(grader.grader.type) ? grader.grader.type : "equals") as "contains" | "equals" | "regex");
    setValue(grader.grader.value ?? "");
    setIgnoreCase(Boolean(grader.grader.ignoreCase));
    setTrim(Boolean(grader.grader.trim));
    setSamplesText(pretty(grader.qualificationSamples));
    setSamplesError(null);
    setEditorOpen(true);
  };

  const parseSamples = (text: string): unknown[] | null => {
    try {
      const parsed = JSON.parse(text) as unknown;
      if (!Array.isArray(parsed)) throw new Error("Samples must be a JSON array.");
      return parsed;
    } catch (caught) {
      setSamplesError(caught instanceof Error ? caught.message : "Invalid JSON");
      return null;
    }
  };

  const saveGrader = async (event: FormEvent) => {
    event.preventDefault();
    const samples = parseSamples(samplesText);
    if (!samples) return;
    const input = {
      name: name.trim(),
      description,
      grader: {
        type,
        ...(value !== "" || type !== "equals" ? { value } : {}),
        ignoreCase,
        trim,
      },
      samples,
    };
    const result = editing
      ? await action.run(() => client.updateGrader(editing.id, input), "Grader updated.")
      : await action.run(() => client.createGrader(input), "Grader created.");
    if (result) {
      setEditorOpen(false);
      listQuery.reload();
    }
  };

  const openQualify = (grader: WorkflowGrader, mode: "qualify" | "recalibrate") => {
    setQualifyTarget({ grader, mode });
    setQualifySamples(pretty(grader.qualificationSamples));
    setSamplesError(null);
  };

  const runQualify = async () => {
    if (!qualifyTarget) return;
    const samples = parseSamples(qualifySamples);
    if (!samples) return;
    const result = await action.run(
      () =>
        qualifyTarget.mode === "qualify"
          ? client.qualifyGrader(qualifyTarget.grader.id, samples)
          : client.recalibrateGrader(qualifyTarget.grader.id, samples),
      qualifyTarget.mode === "qualify" ? "Grader qualified." : "Grader recalibrated.",
    );
    if (result) {
      setQualifyTarget(null);
      listQuery.reload();
    }
  };

  const runInvalidate = async () => {
    if (!invalidateTarget || !invalidateReason.trim()) return;
    const result = await action.run(() => client.invalidateGrader(invalidateTarget.id, invalidateReason.trim()), "Grader invalidated.");
    if (result) {
      setInvalidateTarget(null);
      setInvalidateReason("");
      listQuery.reload();
    }
  };

  const runDelete = async () => {
    if (!deleteTarget) return;
    const ok = await action.run(async () => {
      await client.deleteGrader(deleteTarget.id);
      return true;
    }, "Grader deleted.");
    if (ok) {
      setDeleteTarget(null);
      listQuery.reload();
    }
  };

  return (
    <div className="stack">
      <ActionFeedback error={action.error} notice={action.notice} />
      <section className="panel stack">
        <div className="panel-head">
          <h2>Deterministic graders</h2>
          <div className="chip-row" style={{ margin: 0 }}>
            {canEdit ? (
              <button type="button" className="btn btn-primary btn-small" onClick={openCreate}>
                New grader
              </button>
            ) : null}
            <button type="button" className="btn btn-small" onClick={listQuery.reload}>
              Refresh
            </button>
          </div>
        </div>
        <p className="muted small">
          Hosted library graders support <code>contains</code>, <code>equals</code>, and <code>regex</code> only. Qualification samples
          validate the deterministic definition; invalidation keeps the definition and history for audit.
        </p>
        <ErrorBanner error={listQuery.error} onRetry={listQuery.reload} />
        {listQuery.loading && graders.length === 0 ? <Loading label="Loading graders…" /> : null}
        {!listQuery.loading && graders.length === 0 ? <EmptyState title="No graders yet">Create a deterministic grader, then qualify it with samples.</EmptyState> : null}
        {graders.length > 0 ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Grader</th>
                  <th>Definition</th>
                  <th>Qualification</th>
                  <th>Samples</th>
                  <th>Updated</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {graders.map((grader) => (
                  <tr key={grader.id}>
                    <td>
                      <strong>{grader.name}</strong>
                      <div className="muted small"><code>{grader.id}</code> {grader.description ? `· ${grader.description}` : ""}</div>
                    </td>
                    <td>
                      <span className="chip">{grader.grader.type}</span>
                      {grader.grader.value !== undefined ? <code className="small" style={{ marginLeft: 6 }}>{grader.grader.value}</code> : null}
                      <div className="muted small">
                        {grader.grader.ignoreCase ? "ignore case" : "case sensitive"}
                        {grader.grader.trim ? " · trim" : ""}
                      </div>
                    </td>
                    <td>
                      <StatusPill status={grader.qualification.status} />
                      {grader.qualification.reason ? <div className="muted small">{grader.qualification.reason}</div> : null}
                      {grader.qualification.invalidatedAt ? <div className="muted small">invalidated {formatDate(grader.qualification.invalidatedAt)}</div> : null}
                    </td>
                    <td>{grader.qualification.sampleCount ?? grader.qualificationSamples.length}</td>
                    <td>{formatDate(grader.updatedAt)}</td>
                    <td>
                      <div className="chip-row" style={{ margin: 0 }}>
                        {canEdit ? (
                          <>
                            <button type="button" className="btn btn-small btn-ghost" onClick={() => openEdit(grader)}>
                              Edit
                            </button>
                            <button type="button" className="btn btn-small" onClick={() => openQualify(grader, "qualify")} disabled={action.busy}>
                              Qualify
                            </button>
                            <button type="button" className="btn btn-small" onClick={() => openQualify(grader, "recalibrate")} disabled={action.busy}>
                              Recalibrate
                            </button>
                            <button type="button" className="btn btn-small btn-danger" onClick={() => { setInvalidateTarget(grader); setInvalidateReason(""); }}>
                              Invalidate
                            </button>
                            <button type="button" className="btn btn-small btn-ghost" onClick={() => setDeleteTarget(grader)}>
                              Delete
                            </button>
                          </>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      {editorOpen ? (
        <Modal title={editing ? `Edit grader ${editing.id}` : "New grader"} onClose={() => setEditorOpen(false)} wide>
          <form className="stack" onSubmit={saveGrader}>
            <div className="field-row">
              <label className="field field-grow">
                <span>Name</span>
                <input value={name} onChange={(event) => setName(event.target.value)} required />
              </label>
              <label className="field" style={{ width: 170 }}>
                <span>Type</span>
                <select value={type} onChange={(event) => setType(event.target.value as "contains" | "equals" | "regex")}>
                  <option value="equals">equals</option>
                  <option value="contains">contains</option>
                  <option value="regex">regex</option>
                </select>
              </label>
            </div>
            <label className="field">
              <span>Description</span>
              <input value={description} onChange={(event) => setDescription(event.target.value)} />
            </label>
            <label className="field">
              <span>{type === "equals" ? "Value (optional; defaults to expected)" : "Value"}</span>
              <input value={value} onChange={(event) => setValue(event.target.value)} required={type !== "equals"} />
            </label>
            <div className="field-row">
              <label className="field-check">
                <input type="checkbox" checked={ignoreCase} onChange={(event) => setIgnoreCase(event.target.checked)} />
                Ignore case
              </label>
              <label className="field-check">
                <input type="checkbox" checked={trim} onChange={(event) => setTrim(event.target.checked)} />
                Trim whitespace
              </label>
            </div>
            <label className="field">
              <span>Qualification samples (JSON array)</span>
              <textarea
                className="mono"
                rows={6}
                spellCheck={false}
                value={samplesText}
                onChange={(event) => {
                  setSamplesText(event.target.value);
                  setSamplesError(null);
                }}
              />
              <small>Each sample: {'{"actual": "...", "expected": "...", "shouldPass": true}'}. Optional; use Qualify to validate.</small>
              {samplesError ? <small style={{ color: "#ffb3ab" }}>{samplesError}</small> : null}
            </label>
            <ActionFeedback error={action.error} />
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="btn" onClick={() => setEditorOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={action.busy || !name.trim()}>
                {editing ? "Save changes" : "Create grader"}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {qualifyTarget ? (
        <Modal
          title={`${qualifyTarget.mode === "qualify" ? "Qualify" : "Recalibrate"} ${qualifyTarget.grader.name}`}
          onClose={() => setQualifyTarget(null)}
          wide
        >
          <div className="stack">
            <p className="muted small">
              The grader runs each sample against its deterministic definition. If any sample's outcome differs from{" "}
              <code>shouldPass</code>, qualification fails and the previous qualification state is left intact.
            </p>
            <label className="field">
              <span>Samples (JSON array)</span>
              <textarea
                className="mono"
                rows={10}
                spellCheck={false}
                value={qualifySamples}
                onChange={(event) => {
                  setQualifySamples(event.target.value);
                  setSamplesError(null);
                }}
              />
              {samplesError ? <small style={{ color: "#ffb3ab" }}>{samplesError}</small> : null}
            </label>
            <ActionFeedback error={action.error} />
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="btn" onClick={() => setQualifyTarget(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={runQualify}
                disabled={action.busy}
              >
                {qualifyTarget.mode === "qualify" ? "Qualify grader" : "Recalibrate grader"}
              </button>
            </div>
          </div>
        </Modal>
      ) : null}

      {invalidateTarget ? (
        <Modal title={`Invalidate ${invalidateTarget.name}`} onClose={() => setInvalidateTarget(null)}>
          <div className="stack">
            <p className="muted small">Invalidation preserves the grader definition and history; a reason is required for audit.</p>
            <label className="field">
              <span>Reason</span>
              <textarea rows={3} value={invalidateReason} onChange={(event) => setInvalidateReason(event.target.value)} required />
            </label>
            <ActionFeedback error={action.error} />
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="btn" onClick={() => setInvalidateTarget(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-danger" onClick={runInvalidate} disabled={action.busy || !invalidateReason.trim()}>
                Invalidate
              </button>
            </div>
          </div>
        </Modal>
      ) : null}

      {deleteTarget ? (
        <ConfirmDialog
          title={`Delete grader ${deleteTarget.name}?`}
          confirmLabel="Delete grader"
          danger
          busy={action.busy}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={runDelete}
        >
          Plans referencing this grader will need to be updated. This removes the grader record from the workspace library.
        </ConfirmDialog>
      ) : null}
    </div>
  );
}

/* ----------------------------------------------------------------- targets */

function TargetsTab() {
  const { client, mode, sourceKey, epoch } = useWorkflow();
  const base = mode === "direct" ? "/direct" : "";
  const targetsQuery = useQuery(["library-targets", sourceKey, epoch], (signal) => client.listTargets(signal));
  const suitesQuery = useQuery(["library-trust-suites", sourceKey, epoch], (signal) => client.listSuites(signal), mode === "direct");
  const action = useAction();
  const [checks, setChecks] = useState<Record<string, TrustCheckResult>>({});
  const [suiteId, setSuiteId] = useState("");
  const targets = targetsQuery.data ?? [];
  const suites = suitesQuery.data ?? [];
  const chosenSuiteId = suiteId || suites[0]?.id || "";
  const trustSupported = client.capabilities.targetTrust;

  const runTrust = async (targetId: string) => {
    const result = await action.run(() => client.trustCheck(targetId, chosenSuiteId ? { suiteId: chosenSuiteId } : undefined));
    if (result) setChecks((current) => ({ ...current, [targetId]: result }));
  };

  return (
    <div className="stack">
      <ActionFeedback error={action.error} notice={action.notice} />
      <section className="panel stack">
        <div className="panel-head">
          <h2>Targets & trust</h2>
          <div className="chip-row" style={{ margin: 0 }}>
            <Link to={`${base}/targets`} className="btn btn-small">
              Open target setup
            </Link>
            <button type="button" className="btn btn-small" onClick={targetsQuery.reload}>
              Refresh
            </button>
          </div>
        </div>
        {mode === "direct" ? (
          <Notice tone="info">
            Direct capability checks compile the selected suite against the target's declared capabilities on your self-hosted server. Target
            credentials and network access remain local to that server; hosted target trust checks are not involved.
          </Notice>
        ) : null}
        {mode === "direct" ? (
          <label className="field" style={{ maxWidth: 360 }}>
            <span>Suite for capability check</span>
            <select value={chosenSuiteId} onChange={(event) => setSuiteId(event.target.value)} aria-label="Suite for target capability check">
              {suites.length === 0 ? <option value="">No suites available</option> : null}
              {suites.map((suite) => (
                <option key={suite.id} value={suite.id}>
                  {suite.name} · {suite.cases.length} case(s)
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <ErrorBanner error={targetsQuery.error} onRetry={targetsQuery.reload} />
        {targetsQuery.loading && targets.length === 0 ? <Loading label="Loading targets…" /> : null}
        {!targetsQuery.loading && targets.length === 0 ? <EmptyState title="No targets yet">Add a fixture or HTTP JSON target to evaluate agents against.</EmptyState> : null}
        {targets.map((target) => {
          const id = String(target.id ?? "");
          const config = (target.config ?? {}) as Record<string, unknown>;
          const check = checks[id];
          return (
            <div className="panel stack" key={id} style={{ background: "var(--bg-elevated)" }}>
              <div className="panel-head">
                <div>
                  <strong>{String(target.name ?? id)}</strong>{" "}
                  <span className="kind-badge">{String(target.kind ?? "target")}</span>
                  <div className="muted small">
                    <code>{id}</code>{" "}
                    {config.url
                      ? `· ${String(config.url)}`
                      : config.baseUrl
                        ? `· ${String(config.baseUrl)}`
                        : config.variant
                          ? `· sample ${String(config.variant)}`
                          : target.path
                            ? `· ${String(target.path)}`
                            : ""}
                  </div>
                </div>
                {trustSupported ? (
                  <button type="button" className="btn btn-small" onClick={() => runTrust(id)} disabled={action.busy}>
                    {mode === "direct" ? "Capability check" : "Trust check"}
                  </button>
                ) : null}
              </div>
              {config.secretRef ? (
                <p className="muted small">
                  Credential reference <code>{String(config.secretRef)}</code> is resolved by the execution worker, never displayed here.
                </p>
              ) : null}
              {check ? (
                <div className="stack">
                  <div className="chip-row" style={{ margin: 0 }}>
                    <StatusPill status={check.status} />
                    {check.checkedAt ? <span className="muted small">checked {formatDate(check.checkedAt)}</span> : null}
                  </div>
                  {check.blockers.length > 0 ? (
                    <Notice tone="warning">
                      <strong>Blockers:</strong> {check.blockers.join("; ")}
                    </Notice>
                  ) : null}
                  {check.capability ? <JsonPreview value={check.capability} /> : null}
                  {check.checks.length > 0 ? (
                    <ul className="simple-list">
                      {check.checks.map((item, index) => (
                        <li key={index}>
                          {item.ok === true ? "✓ " : item.ok === false ? "✗ " : "• "}
                          {item.name ? <strong>{item.name}: </strong> : null}
                          {item.message ?? ""}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        })}
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------- page */

const TABS = ["datasets", "graders", "targets"] as const;

export function LibraryPage() {
  const { mode, client } = useWorkflow();
  const base = mode === "direct" ? "/direct" : "";
  void base;
  const available = useMemo(() => TABS.filter((tab) => tab !== "graders" || true), []);
  const [tab, setTab] = useTabQuery("datasets", [...available]);
  return (
    <div className="page">
      <PageIntro
        eyebrow="Library"
        title={mode === "managed" ? "Datasets, graders & target trust" : "Datasets & target capabilities"}
      >
        {mode === "managed"
          ? "Versioned datasets, qualified deterministic graders, and target trust checks shared across regression plans."
          : "Direct server datasets and target metadata. Grader CRUD and hosted target trust checks are not available in direct mode."}
      </PageIntro>
      <CapabilityBanner />
      {client.capabilities.graders ? (
        <p className="muted small">Hosted deterministic grader library active.</p>
      ) : (
        <p className="muted small">Direct mode: deterministic graders live per case in suite files.</p>
      )}
      <div className="tabs" role="tablist" aria-label="Library sections">
        <button type="button" role="tab" aria-selected={tab === "datasets"} className={`tab ${tab === "datasets" ? "active" : ""}`} onClick={() => setTab("datasets")}>
          Datasets
        </button>
        <button type="button" role="tab" aria-selected={tab === "graders"} className={`tab ${tab === "graders" ? "active" : ""}`} onClick={() => setTab("graders")}>
          Graders {client.capabilities.graders ? "" : "(hosted only)"}
        </button>
        <button type="button" role="tab" aria-selected={tab === "targets"} className={`tab ${tab === "targets" ? "active" : ""}`} onClick={() => setTab("targets")}>
          Targets & trust
        </button>
      </div>
      {tab === "datasets" ? <DatasetsTab /> : null}
      {tab === "graders" ? <GradersTab /> : null}
      {tab === "targets" ? <TargetsTab /> : null}
    </div>
  );
}
