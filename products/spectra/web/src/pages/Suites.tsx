import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useSpectra } from "../state/session";
import { errorMessage, hasRole, managedApi } from "../lib/managed";
import { useQuery } from "../lib/useQuery";
import type { Grader, Suite, SuiteCase, Target } from "../lib/types";
import { EmptyState, ErrorBanner, formatDate, Loading, Notice } from "../components/ui";
import { ConfirmDialog } from "../components/workflow";
import { newIdempotencyKey } from "./Overview";

const blankCase = (index: number): SuiteCase => ({
  id: `case-${index}`,
  title: "",
  input: "",
  expected: "",
  grader: { type: "equals", ignoreCase: true },
});

export function SuitesPage() {
  const { activeWorkspace, epoch } = useSpectra();
  const workspaceId = activeWorkspace!.id;
  const canEdit = hasRole(activeWorkspace!.role, "editor");
  const navigate = useNavigate();
  const query = useQuery(["suites", workspaceId, epoch], (signal) => managedApi.suites(workspaceId, signal));

  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [cases, setCases] = useState<SuiteCase[]>([{ ...blankCase(1), title: "First case" }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await managedApi.createSuite(workspaceId, {
        name: name.trim(),
        description: description.trim(),
        cases: cases.map((item) => ({
          id: item.id.trim(),
          title: item.title.trim() || item.id.trim(),
          input: item.input,
          expected: item.expected,
          ...(item.grader ? { grader: cleanGrader(item.grader) } : {}),
        })),
      });
      navigate(`/suites/${result.suite.id}`);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Catalog</span>
          <h1>Suites</h1>
          <p className="muted">Suites are versioned when cases change; every run pins the version it evaluated.</p>
        </div>
        {canEdit ? (
          <button type="button" className="btn btn-primary" onClick={() => setCreating((value) => !value)}>
            {creating ? "Close editor" : "New suite"}
          </button>
        ) : null}
      </header>

      {creating && canEdit ? (
        <section className="panel">
          <div className="panel-head">
            <h2>New suite</h2>
          </div>
          {error ? <Notice tone="error">{error}</Notice> : null}
          <form className="form-stack" onSubmit={submit}>
            <div className="field-row">
              <label className="field">
                <span>Name</span>
                <input type="text" value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} placeholder="Refund policy replies" />
              </label>
              <label className="field">
                <span>Description</span>
                <input type="text" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={2000} placeholder="Optional context for your team" />
              </label>
            </div>
            <div className="case-draft">
              <label className="field">
                <span>Case id</span>
                <input type="text" value={cases[0]!.id} onChange={(event) => setCases([{ ...cases[0]!, id: event.target.value }])} required />
              </label>
              <label className="field">
                <span>Input</span>
                <textarea rows={2} value={cases[0]!.input} onChange={(event) => setCases([{ ...cases[0]!, input: event.target.value }])} required />
              </label>
              <label className="field">
                <span>Expected reply</span>
                <textarea rows={2} value={cases[0]!.expected} onChange={(event) => setCases([{ ...cases[0]!, expected: event.target.value }])} required />
              </label>
            </div>
            <div className="page-actions">
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? "Creating…" : "Create suite"}
              </button>
            </div>
          </form>
        </section>
      ) : null}

      <section className="panel">
        <div className="panel-head">
          <h2>All suites</h2>
          <span className="muted small">{query.data?.suites.length ?? 0} suite(s)</span>
        </div>
        <ErrorBanner error={query.error} onRetry={query.reload} />
        {query.loading && !query.data ? (
          <Loading />
        ) : (query.data?.suites.length ?? 0) === 0 ? (
          <EmptyState title="No suites yet">Create a suite with your first test case.</EmptyState>
        ) : (
          <div className="card-grid">
            {query.data!.suites.map((suite) => (
              <Link key={suite.id} to={`/suites/${suite.id}`} className="item-card">
                <div className="item-card-head">
                  <strong>{suite.name}</strong>
                  <span className="version-badge">v{suite.version}</span>
                </div>
                {suite.description ? <p className="muted small">{suite.description}</p> : null}
                <div className="item-card-meta">
                  <span>{suite.cases.length} case{suite.cases.length === 1 ? "" : "s"}</span>
                  {suite.sample ? <span className="sample-badge">Sample</span> : null}
                  <span className="muted small">Updated {formatDate(suite.updatedAt)}</span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function cleanGrader(grader: Grader): Grader {
  if (grader.type === "equals") return { type: "equals", ignoreCase: grader.ignoreCase !== false };
  return {
    type: grader.type,
    value: grader.value ?? "",
    ...(grader.ignoreCase === false ? { ignoreCase: false } : {}),
  };
}

function CaseEditor({
  item,
  index,
  readOnly,
  onChange,
  onRemove,
}: {
  item: SuiteCase;
  index: number;
  readOnly: boolean;
  onChange: (next: SuiteCase) => void;
  onRemove: () => void;
}) {
  const grader = item.grader ?? { type: "equals", ignoreCase: true };
  return (
    <article className="case-editor">
      <header className="case-editor-head">
        <strong>Case {index + 1}</strong>
        {!readOnly ? (
          <button type="button" className="btn btn-ghost btn-small" onClick={onRemove}>
            Remove
          </button>
        ) : null}
      </header>
      <div className="field-row">
        <label className="field">
          <span>Case id</span>
          <input type="text" value={item.id} disabled={readOnly} onChange={(event) => onChange({ ...item, id: event.target.value })} />
        </label>
        <label className="field">
          <span>Title</span>
          <input type="text" value={item.title} disabled={readOnly} onChange={(event) => onChange({ ...item, title: event.target.value })} />
        </label>
      </div>
      <div className="field-row">
        <label className="field">
          <span>Input</span>
          <textarea rows={2} value={item.input} disabled={readOnly} onChange={(event) => onChange({ ...item, input: event.target.value })} />
        </label>
        <label className="field">
          <span>Expected reply</span>
          <textarea rows={2} value={item.expected} disabled={readOnly} onChange={(event) => onChange({ ...item, expected: event.target.value })} />
        </label>
      </div>
      <div className="field-row field-row-grader">
        <label className="field">
          <span>Grader</span>
          <select
            value={grader.type}
            disabled={readOnly}
            onChange={(event) => {
              const type = event.target.value as Grader["type"];
              onChange({
                ...item,
                grader:
                  type === "equals"
                    ? { type, ignoreCase: true }
                    : { type, value: type === "contains" ? item.expected : "", ...(type === "regex" ? { ignoreCase: false } : {}) },
              });
            }}
          >
            <option value="equals">Exact match (expected)</option>
            <option value="contains">Contains substring</option>
            <option value="regex">Matches regular expression</option>
          </select>
        </label>
        {grader.type !== "equals" ? (
          <label className="field">
            <span>{grader.type === "contains" ? "Required substring" : "Regular expression"}</span>
            <input
              type="text"
              className="mono"
              value={grader.value ?? ""}
              disabled={readOnly}
              onChange={(event) => onChange({ ...item, grader: { ...grader, value: event.target.value } })}
            />
          </label>
        ) : null}
        <label className="field field-check">
          <span>Matching</span>
          <label className="check-label">
            <input
              type="checkbox"
              checked={grader.ignoreCase !== false}
              disabled={readOnly}
              onChange={(event) => onChange({ ...item, grader: { ...grader, ignoreCase: event.target.checked } })}
            />
            Ignore letter case
          </label>
        </label>
      </div>
    </article>
  );
}

function SuiteEditor({
  suite,
  workspaceId,
  canEdit,
  onSaved,
}: {
  suite: Suite;
  workspaceId: string;
  canEdit: boolean;
  onSaved: (message: string) => void;
}) {
  const [name, setName] = useState(suite.name);
  const [description, setDescription] = useState(suite.description);
  const [cases, setCases] = useState<SuiteCase[]>(suite.cases);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await managedApi.updateSuite(workspaceId, suite.id, {
        name: name.trim(),
        description: description.trim(),
        cases: cases.map((item, index) => ({
          id: item.id.trim() || `case-${index + 1}`,
          title: item.title.trim() || item.id.trim() || `case-${index + 1}`,
          input: item.input,
          expected: item.expected,
          ...(item.grader ? { grader: cleanGrader(item.grader) } : {}),
        })),
      });
      onSaved(`Suite saved at version ${result.suite.version}.`);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="form-stack">
      {error ? <Notice tone="error">{error}</Notice> : null}
      <div className="field-row">
        <label className="field">
          <span>Name</span>
          <input type="text" value={name} disabled={!canEdit} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="field">
          <span>Description</span>
          <input type="text" value={description} disabled={!canEdit} onChange={(event) => setDescription(event.target.value)} />
        </label>
      </div>
      <div className="case-list">
        {cases.map((item, index) => (
          <CaseEditor
            key={index}
            item={item}
            index={index}
            readOnly={!canEdit}
            onChange={(next) => setCases((current) => current.map((entry, position) => (position === index ? next : entry)))}
            onRemove={() => setCases((current) => current.filter((_, position) => position !== index))}
          />
        ))}
      </div>
      {canEdit ? (
        <div className="page-actions">
          <button
            type="button"
            className="btn"
            onClick={() => setCases((current) => [...current, { ...blankCase(current.length + 1), title: "" }])}
          >
            Add case
          </button>
          <button type="button" className="btn btn-primary" onClick={save} disabled={busy || cases.length === 0}>
            {busy ? "Saving…" : "Save suite"}
          </button>
        </div>
      ) : (
        <Notice tone="info">Your {suite.workspaceId ? "viewer or runner" : ""} role can read and run this suite but cannot edit it.</Notice>
      )}
    </div>
  );
}

function SuiteRunPanel({ suite, workspaceId, canRun }: { suite: Suite; workspaceId: string; canRun: boolean }) {
  const navigate = useNavigate();
  const targetsQuery = useQuery(["suite-run-targets", workspaceId], (signal) => managedApi.targets(workspaceId, signal), canRun);
  const targets: Target[] = targetsQuery.data?.targets ?? [];
  const [targetId, setTargetId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosen = targets.find((target) => target.id === targetId) ?? targets[0] ?? null;

  if (!canRun) return null;
  const run = async () => {
    if (!chosen) return;
    setBusy(true);
    setError(null);
    try {
      const result = await managedApi.submitRun(workspaceId, suite.id, chosen.id, newIdempotencyKey());
      navigate(`/runs/${result.run.id}`);
    } catch (caught) {
      setError(errorMessage(caught));
      setBusy(false);
    }
  };
  return (
    <div className="run-form run-form-inline">
      {error ? <Notice tone="error">{error}</Notice> : null}
      <label className="field">
        <span>Target</span>
        <select aria-label="Suite target" value={chosen?.id ?? ""} onChange={(event) => setTargetId(event.target.value)}>
          {targets.map((target) => (
            <option key={target.id} value={target.id}>
              {target.name}
            </option>
          ))}
        </select>
      </label>
      <button type="button" className="btn btn-primary" onClick={run} disabled={busy || !chosen}>
        {busy ? "Submitting…" : "Run this suite"}
      </button>
    </div>
  );
}

export function SuiteDetailPage() {
  const { suiteId = "" } = useParams();
  const { activeWorkspace, epoch } = useSpectra();
  const workspaceId = activeWorkspace!.id;
  const navigate = useNavigate();
  const canEdit = hasRole(activeWorkspace!.role, "editor");
  const canRun = hasRole(activeWorkspace!.role, "runner");
  const query = useQuery(["suite", workspaceId, epoch, suiteId], (signal) => managedApi.suite(workspaceId, suiteId, signal));
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  if (query.loading && !query.data) return <Loading label="Loading suite…" />;
  if (query.error && !query.data) {
    return (
      <div className="page">
        <ErrorBanner error={query.error} onRetry={query.reload} />
        <Link to="/suites">Back to suites</Link>
      </div>
    );
  }
  const data = query.data;
  if (!data) return <EmptyState title="Suite not found">This suite does not exist in the active workspace.</EmptyState>;
  const { suite, baselines } = data;

  const [confirmDelete, setConfirmDelete] = useState(false);

  const remove = async () => {
    setConfirmDelete(false);
    setBusy(true);
    setNotice(null);
    try {
      await managedApi.deleteSuite(workspaceId, suite.id);
      navigate("/suites");
    } catch (caught) {
      setNotice({ tone: "error", text: errorMessage(caught) });
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <div className="breadcrumb">
        <Link to="/suites">← Suites</Link>
      </div>
      <header className="page-head">
        <div>
          <span className="eyebrow">Suite</span>
          <h1>
            {suite.name} <span className="version-badge">v{suite.version}</span>
          </h1>
          <p className="muted">
            {suite.cases.length} case{suite.cases.length === 1 ? "" : "s"} · {suite.sample ? "Editable sample suite" : "Custom suite"} · updated{" "}
            {formatDate(suite.updatedAt)}
          </p>
        </div>
        <div className="page-actions">
          {canEdit ? (
            <button type="button" className="btn btn-danger btn-small" onClick={() => setConfirmDelete(true)} disabled={busy}>
              Delete suite
            </button>
          ) : null}
        </div>
      </header>
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      {confirmDelete ? (
        <ConfirmDialog
          title={`Delete suite "${suite.name}"?`}
          confirmLabel="Delete suite"
          danger
          busy={busy}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={remove}
        >
          Existing runs keep their pinned snapshot. This permanently removes the current suite definition.
        </ConfirmDialog>
      ) : null}

      <section className="panel">
        <div className="panel-head">
          <h2>Run</h2>
        </div>
        <SuiteRunPanel suite={suite} workspaceId={workspaceId} canRun={canRun} />
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Cases</h2>
          <span className="muted small">{canEdit ? "Editing cases bumps the suite version" : "Read-only for your role"}</span>
        </div>
        <SuiteEditor
          key={`${suite.id}:${suite.updatedAt}:${suite.version}`}
          suite={suite}
          workspaceId={workspaceId}
          canEdit={canEdit}
          onSaved={(message) => {
            setNotice({ tone: "success", text: message });
            query.reload();
          }}
        />
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Baselines</h2>
        </div>
        {baselines.length === 0 ? (
          <EmptyState title="No baselines for this suite">Complete a run and promote it to baseline from the run page.</EmptyState>
        ) : (
          <ul className="simple-list">
            {baselines.map((baseline) => (
              <li key={baseline.id}>
                <div>
                  <strong>{baseline.label}</strong> {baseline.active ? <span className="sample-badge">Active</span> : null}
                  <div className="muted small">
                    Run{" "}
                    <Link to={`/runs/${baseline.runId}`} className="mono">
                      {baseline.runId.slice(0, 8)}
                    </Link>{" "}
                    · promoted {formatDate(baseline.createdAt)}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
