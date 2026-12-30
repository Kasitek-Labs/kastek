import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Button } from "@kasitek-labs/ui/button";
import { Disclosure } from "@kasitek-labs/ui/disclosure";
import { DescriptionList, DescriptionListItem } from "@kasitek-labs/ui/description-list";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@kasitek-labs/ui/select";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { useSpectra } from "../state/session";
import { useDirtyFlag, useWorkflow } from "../state/workflow";
import { errorMessage, hasRole, managedApi } from "../lib/managed";
import { useQuery } from "../lib/useQuery";
import type {
  SuitePreviewResult,
  Target,
  WorkflowSuite,
  WorkflowSuiteRevision,
} from "../lib/types";
import { EmptyState, ErrorBanner, formatDate, Loading, Modal, Notice } from "../components/ui";
import {
  CapabilityBanner,
  ConfirmDialog,
  downloadTextFile,
  parseJsonObject,
  UnsupportedPanel,
} from "../components/workflow";
import { SuiteTaskEditor, StringListInput } from "../components/SuiteTaskEditor";
import {
  blankCase,
  cloneCase,
  draftFromSuite,
  emptyDraft,
  localSuiteIssues,
  suiteInputFromDraft,
  type DraftCase,
  type DraftSuite,
  type LocalIssue,
} from "../lib/suite-draft";
import {
  canonicalSuiteToWorkflowSuite,
  isUnsupportedError,
  managedInputFromCanonicalSuite,
  suiteSlug,
  workflowSuiteToCanonical,
} from "../lib/workflow";
import { newIdempotencyKey } from "./Overview";

function isStaleSuiteError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as { code?: string; status?: number; message?: string };
  if (record.code === "SUITE_STALE" || record.code === "STALE_EDIT") return true;
  if (record.status === 409) return true;
  return typeof record.message === "string" && /stale edit|changed since/i.test(record.message);
}

function graveInterruption(interrupt: unknown): { message: string; replacement?: string } {
  if (isUnsupportedError(interrupt)) return { message: interrupt.message, ...(interrupt.replacement ? { replacement: interrupt.replacement } : {}) };
  return { message: interrupt instanceof Error ? interrupt.message : String(interrupt) };
}

function FieldError({ id, message }: { id?: string; message?: string }) {
  if (!message) return null;
  return (
    <span id={id} role="alert" className="field-error">
      {message}
    </span>
  );
}

function suiteBasePath(mode: "managed" | "direct"): string {
  return mode === "direct" ? "/direct/suites" : "/suites";
}

/* ------------------------------------------------------------------ list */

function ImportSuiteModal({
  onClose,
  onImported,
}: {
  onClose: () => void;
  onImported: (id: string) => void;
}) {
  const { client, mode } = useWorkflow();
  const [text, setText] = useState("");
  const [issues, setIssues] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setIssues([]);
    const trimmed = text.trim();
    if (!trimmed) {
      setIssues(["Paste suite JSON first."]);
      return;
    }
    let parsed: { ok: true; value: Record<string, unknown> } | { ok: false; error: string };
    try {
      parsed = parseJsonObject(trimmed);
    } catch (error) {
      parsed = { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
    if (!parsed.ok) {
      setIssues([`Invalid JSON: ${parsed.error}`]);
      return;
    }
    const body = parsed.value;
    const wrapped = body.suite && typeof body.suite === "object" && !Array.isArray(body.suite) ? (body.suite as Record<string, unknown>) : body;
    if (!Array.isArray(wrapped.tasks)) {
      setIssues(["Expected a portable canonical suite with schemaVersion \"1.0\" and a tasks array."]);
      return;
    }
    setBusy(true);
    try {
      if (mode === "managed") {
        const converted = managedInputFromCanonicalSuite(wrapped);
        if (converted.issues.length > 0) {
          setIssues(converted.issues.map((issue) => `${issue.path}: ${issue.message}`));
          return;
        }
        const result = await client.createSuite(converted.input);
        onImported(result.id);
        return;
      }
      const suite = canonicalSuiteToWorkflowSuite(wrapped);
      const result = await client.createSuite({
        id: suite.id,
        name: suite.name,
        description: suite.description,
        ...(suite.suiteKind ? { suiteKind: suite.suiteKind } : {}),
        ...(suite.tags?.length ? { tags: suite.tags } : {}),
        ...(suite.raw ? { raw: suite.raw } : {}),
        cases: suite.cases,
      });
      onImported(result.id);
    } catch (error) {
      setIssues([graveInterruption(error).message]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Import suite" onClose={onClose} wide>
      <div className="form-stack">
        <Notice tone="warning">
          Imported definitions are validated before writing. Commands and executable code are never accepted from suite imports.
          Portable exports use the canonical <code>schemaVersion: "1.0"</code> suite JSON format.
        </Notice>
        {issues.length > 0 ? (
          <Notice tone="error">
            <ul className="simple-list">
              {issues.map((issue, index) => (
                <li key={index}>{issue}</li>
              ))}
            </ul>
          </Notice>
        ) : null}
        <div className="field">
          <Label htmlFor="suite-import-json">Suite JSON</Label>
          <Textarea
            id="suite-import-json"
            className="mono"
            rows={14}
            spellCheck={false}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={'{"schemaVersion":"1.0","id":"my-suite","title":"My suite","suiteKind":"capability","tasks":[...]}'}
          />
        </div>
        <div className="page-actions">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="button" onClick={submit} disabled={busy}>
            {busy ? "Importing…" : "Import suite"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function SuitesPage() {
  const { client, mode, sourceKey, epoch, canEdit } = useWorkflow();
  const navigate = useNavigate();
  const base = suiteBasePath(mode);
  const query = useQuery(["suites", sourceKey, epoch], (signal) => client.listSuites(signal));
  const [importOpen, setImportOpen] = useState(false);
  const [newSuiteOpen, setNewSuiteOpen] = useState(false);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Catalog</span>
          <h1>Suites</h1>
          <p className="muted">Author tasks, bind graders, and publish revisions.</p>
        </div>
        <div className="page-actions">
          <Button type="button" variant="outline" onClick={() => setImportOpen(true)} disabled={!canEdit}>
            Import
          </Button>
          {canEdit ? (
            <Button type="button" onClick={() => setNewSuiteOpen(true)}>
              New suite
            </Button>
          ) : null}
        </div>
      </header>
      <CapabilityBanner />
      <ErrorBanner error={query.error} onRetry={query.reload} />
      {query.loading && !query.data ? (
        <Loading />
      ) : (query.data?.length ?? 0) === 0 ? (
        <EmptyState title="No suites yet">Create a suite or import a portable JSON.</EmptyState>
      ) : (
        <div className="card-grid">
          {query.data!.map((suite) => (
            <Link key={suite.id} to={`${base}/${suite.id}`} className="item-card">
              <div className="item-card-head">
                <strong>{suite.name}</strong>
                {mode === "managed" ? (
                  <span className="version-badge">v{String(suite.version)}</span>
                ) : (
                  <span className="version-badge">{suite.hash ? suite.hash.slice(0, 8) : suite.suiteKind || "file"}</span>
                )}
              </div>
              {suite.description ? <p className="muted small">{suite.description}</p> : null}
              <div className="item-card-meta">
                <span>
                  {suite.cases.length || suite.caseCount || 0} task{(suite.cases.length || suite.caseCount || 0) === 1 ? "" : "s"}
                </span>
                {suite.suiteKind ? <span className="muted small">{suite.suiteKind}</span> : null}
                {suite.path ? <code className="small">{suite.path}</code> : null}
                {suite.sample ? <span className="sample-badge">Sample</span> : null}
                <span className="muted small">Updated {formatDate(suite.updatedAt)}</span>
              </div>
            </Link>
          ))}
        </div>
      )}
      {importOpen ? (
        <ImportSuiteModal
          onClose={() => setImportOpen(false)}
          onImported={(id) => {
            setImportOpen(false);
            navigate(`${base}/${id}`);
          }}
        />
      ) : null}
      {newSuiteOpen ? (
        <NewSuiteModal
          onClose={() => setNewSuiteOpen(false)}
          onCreated={(id) => {
            setNewSuiteOpen(false);
            navigate(`${base}/${id}`);
          }}
        />
      ) : null}
    </div>
  );
}

/* --------------------------------------------------------------- editor */

function ValidationFeedback({
  localIssues,
  jsonErrors,
  preview,
  previewError,
  showLocal,
}: {
  localIssues: LocalIssue[];
  jsonErrors: Record<string, string>;
  preview: SuitePreviewResult | null;
  previewError: unknown;
  showLocal: boolean;
}) {
  const jsonEntries = Object.entries(jsonErrors);
  const hasLocal = showLocal && (localIssues.length > 0 || jsonEntries.length > 0);
  if (!preview && !previewError && !hasLocal) return null;
  const passed = preview ? preview.ok && preview.issues.length === 0 && preview.blockers.length === 0 : false;

  return (
    <section className="suite-validation" aria-live="polite" aria-label="Validation results">
      {preview ? (
        <div className={`validation-row ${passed ? "ok" : "bad"}`}>
          <span aria-hidden="true">{passed ? "✓" : "✕"}</span>
          <span>
            {passed ? (
              <>
                <strong>
                  Validation passed · {preview.trialIds.length} planned trial{preview.trialIds.length === 1 ? "" : "s"}
                </strong>
                {preview.warnings.length > 0 ? (
                  <span className="muted small">
                    {" "}
                    · {preview.warnings.length} warning{preview.warnings.length === 1 ? "" : "s"}
                  </span>
                ) : null}
              </>
            ) : (
              <strong>
                Validation failed · {preview.blockers.length} blocker{preview.blockers.length === 1 ? "" : "s"} ·{" "}
                {preview.issues.length} issue{preview.issues.length === 1 ? "" : "s"}
              </strong>
            )}
          </span>
        </div>
      ) : null}
      {previewError ? <ErrorBanner error={previewError} /> : null}
      {preview && preview.issues.length > 0 ? (
        <Notice tone="error">
          <strong>Server validation issues:</strong>
          <ul className="simple-list">
            {preview.issues.map((issue, index) => (
              <li key={index} className="validation-row bad">
                <span aria-hidden="true">✕</span>
                <span>
                  {issue.path ? (
                    <>
                      <code>{issue.path}</code> —{" "}
                    </>
                  ) : null}
                  {issue.message}
                </span>
              </li>
            ))}
          </ul>
        </Notice>
      ) : null}
      {preview && preview.blockers.length > 0 ? (
        <Notice tone="error">
          <strong>Plan blockers:</strong>
          <ul className="simple-list">
            {preview.blockers.map((blocker, index) => (
              <li key={index}>
                {blocker.code ? <code>{blocker.code}</code> : null} {blocker.message}
              </li>
            ))}
          </ul>
        </Notice>
      ) : null}
      {preview && preview.warnings.length > 0 ? (
        <Notice tone="warning">
          <strong>Warnings:</strong>
          <ul className="simple-list">
            {preview.warnings.map((warning, index) => (
              <li key={index}>
                {warning.code ? <code>{warning.code}</code> : null} {warning.message}
              </li>
            ))}
          </ul>
        </Notice>
      ) : null}
      {hasLocal ? (
        <Notice tone="error">
          <strong>Fix these issues before publishing:</strong>
          <ul className="simple-list">
            {localIssues.map((issue, index) => (
              <li key={`local-${index}`} className="validation-row bad">
                <span aria-hidden="true">✕</span>
                <span>
                  <code>{issue.path}</code> — {issue.message}
                </span>
              </li>
            ))}
            {jsonEntries.map(([path, message]) => (
              <li key={`json-${path}`} className="validation-row bad">
                <span aria-hidden="true">✕</span>
                <span>
                  <code>{path}</code> — {message}
                </span>
              </li>
            ))}
          </ul>
        </Notice>
      ) : null}
    </section>
  );
}

function RevisionsPanel({
  revisions,
  loading,
  error,
  canRevert,
  onRevert,
  onRetry,
  busy,
  directServer,
}: {
  revisions: WorkflowSuiteRevision[];
  loading: boolean;
  error: unknown;
  canRevert: boolean;
  onRevert: (revision: WorkflowSuiteRevision) => void;
  onRetry: () => void;
  busy: boolean;
  directServer: boolean;
}) {
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Revision history</h2>
        <span className="muted small">{revisions.length} revision{revisions.length === 1 ? "" : "s"}</span>
      </div>
      <ErrorBanner error={error} onRetry={onRetry} />
      {loading && revisions.length === 0 ? (
        <Loading label="Loading revisions…" />
      ) : revisions.length === 0 ? (
        <EmptyState title="No revisions yet">Revisions are recorded when a suite is created, updated or reverted.</EmptyState>
      ) : (
        <ul className="simple-list">
          {revisions.map((revision, index) => (
            <li key={revision.id}>
              <div>
                <strong>
                  {revision.version !== undefined ? `v${String(revision.version)}` : revision.hash ? revision.hash.slice(0, 12) : revision.id}
                </strong>{" "}
                {index === 0 && revision.action !== "run" ? <span className="sample-badge">Current</span> : null}{" "}
                <span className="muted small">
                  {revision.action === "run"
                    ? `recorded job${revision.runCount && revision.runCount > 1 ? `s (${revision.runCount})` : ""}`
                    : (revision.action ?? "revision").replaceAll("_", " ")}
                </span>
                <div className="muted small">
                  {formatDate(revision.createdAt)}
                  {revision.restoredFromVersion !== undefined ? ` · restored from v${revision.restoredFromVersion}` : ""}
                  {revision.lastRunAt ? ` · last job ${formatDate(revision.lastRunAt)}` : ""}
                  {revision.hash ? (
                    <>
                      {" "}
                      · <code>{revision.hash.slice(0, 16)}</code>
                    </>
                  ) : null}
                </div>
              </div>
              {canRevert && revision.action !== "run" && revision.id !== "current" && index !== 0 ? (
                <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => onRevert(revision)}>
                  Restore this revision
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {directServer && !canRevert ? (
        <p className="muted small">
          Direct server revisions are derived from recorded jobs and do not store suite snapshots. Use Export and Import to restore an
          earlier definition.
        </p>
      ) : null}
    </section>
  );
}

function NewSuiteModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const { client } = useWorkflow();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await client.createSuite({ name: name.trim(), description: description.trim(), cases: [] });
      onCreated(result.id);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="New suite" onClose={onClose}>
      <form className="form-stack" onSubmit={create}>
        <ErrorBanner error={error} />
        <div className="field">
          <Label htmlFor="new-suite-name">Name</Label>
          <Input id="new-suite-name" autoFocus required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} />
        </div>
        <div className="field">
          <Label htmlFor="new-suite-description">Description (optional)</Label>
          <Textarea id="new-suite-description" maxLength={2000} rows={3} value={description} onChange={(event) => setDescription(event.target.value)} />
        </div>
        <div className="page-actions">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" disabled={busy || !name.trim()}>{busy ? "Creating…" : "Create suite"}</Button>
        </div>
      </form>
    </Modal>
  );
}

function SuiteEditor({
  isNew,
  suite,
  revisions,
  revisionsLoading,
  revisionsError,
  onReload,
  onReloadRevisions,
  onCreated,
  onDeleted,
}: {
  isNew: boolean;
  suite: WorkflowSuite | null;
  revisions: WorkflowSuiteRevision[];
  revisionsLoading: boolean;
  revisionsError: unknown;
  onReload: () => void;
  onReloadRevisions: () => void;
  onCreated: (id: string) => void;
  onDeleted: () => void;
}) {
  const { client, mode, canEdit } = useWorkflow();
  const navigate = useNavigate();
  const base = suiteBasePath(mode);
  const direct = mode === "direct";
  const canMultiTurn = client.capabilities.suiteMultiTurn;
  const suiteKey = isNew ? "new" : suite ? `${suite.id}:${String(suite.version)}:${suite.hash ?? ""}:${suite.updatedAt ?? ""}` : "loading";
  const [draft, setDraft] = useState<DraftSuite>(() => (isNew ? emptyDraft() : draftFromSuite(suite!)));
  const initialSnapshot = useMemo(
    () => JSON.stringify(isNew ? emptyDraft() : draftFromSuite(suite!)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [suiteKey, isNew],
  );
  const [preview, setPreview] = useState<SuitePreviewResult | null>(null);
  const [previewError, setPreviewError] = useState<unknown>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmPublish, setConfirmPublish] = useState<SuitePreviewResult | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [revertTarget, setRevertTarget] = useState<WorkflowSuiteRevision | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [taskEditorOpen, setTaskEditorOpen] = useState(false);
  const [staleConflict, setStaleConflict] = useState(false);
  const [touched, setTouched] = useState<Set<string>>(() => new Set());
  const [submitted, setSubmitted] = useState(false);
  const [jsonErrors, setJsonErrors] = useState<Record<string, string>>({});
  const [resetKey, setResetKey] = useState(0);

  useEffect(() => {
    setDraft(isNew ? emptyDraft() : draftFromSuite(suite!));
    setPreview(null);
    setPreviewError(null);
    setSubmitted(false);
    setTouched(new Set());
    setJsonErrors({});
    setResetKey((value) => value + 1);
    setStaleConflict(false);
    setSelectedIndex(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suiteKey]);

  const dirty = JSON.stringify(draft) !== initialSnapshot;
  useDirtyFlag(dirty && canEdit && !isNew);

  const activeIndex = Math.min(selectedIndex, Math.max(0, draft.cases.length - 1));
  const activeCase = draft.cases[activeIndex] ?? null;
  const localIssues = useMemo(() => localSuiteIssues(draft, { canMultiTurn }), [draft, canMultiTurn]);
  const visibleIssues = useMemo(
    () => (submitted ? localIssues : localIssues.filter((issue) => touched.has(issue.path))),
    [localIssues, submitted, touched],
  );
  const nameError = visibleIssues.find((issue) => issue.path === "name")?.message;

  const touch = (path: string) => {
    setTouched((current) => {
      if (current.has(path)) return current;
      const next = new Set(current);
      next.add(path);
      return next;
    });
  };

  const handleJsonError = (path: string, message: string | null) => {
    setJsonErrors((current) => {
      if (message === null) {
        if (!(path in current)) return current;
        const next = { ...current };
        delete next[path];
        return next;
      }
      if (current[path] === message) return current;
      return { ...current, [path]: message };
    });
  };

  const updateDraft = (updater: (current: DraftSuite) => DraftSuite) => {
    setDraft((current) => updater(current));
    setPreview(null);
    setPreviewError(null);
    setError(null);
    setNotice(null);
    setStaleConflict(false);
  };

  const updateCase = (next: DraftCase) => {
    updateDraft((current) => ({
      ...current,
      cases: current.cases.map((entry, index) => (index === activeIndex ? next : entry)),
    }));
  };

  const resetInteractionState = () => {
    setSubmitted(false);
    setTouched(new Set());
    setJsonErrors({});
    setResetKey((value) => value + 1);
  };

  const addCase = () => {
    const next = blankCase(draft.cases);
    updateDraft((current) => ({ ...current, cases: [...current.cases, next] }));
    setSelectedIndex(draft.cases.length);
    setTaskEditorOpen(true);
    resetInteractionState();
  };

  const duplicateCase = () => {
    if (!activeCase) return;
    const copy = cloneCase(activeCase);
    const baseId = `${copy.id}-copy`.slice(0, 120);
    let id = baseId;
    let counter = 2;
    while (draft.cases.some((entry) => entry.id === id)) {
      id = `${baseId}-${counter++}`.slice(0, 120);
    }
    copy.id = id;
    copy.autoId = false;
    copy.title = `${copy.title || "Task"} copy`;
    updateDraft((current) => ({ ...current, cases: [...current.cases, copy] }));
    setSelectedIndex(draft.cases.length);
    setTaskEditorOpen(true);
    resetInteractionState();
  };

  const removeCase = () => {
    if (draft.cases.length <= 1) {
      setError(new Error("A suite needs at least one task."));
      return;
    }
    const next = draft.cases.filter((_, index) => index !== activeIndex);
    updateDraft((current) => ({ ...current, cases: current.cases.filter((_, index) => index !== activeIndex) }));
    setSelectedIndex(Math.max(0, Math.min(activeIndex, next.length - 1)));
    resetInteractionState();
  };

  const currentInput = () => suiteInputFromDraft(draft, isNew ? undefined : suite?.id, mode);

  const hasJsonErrors = Object.keys(jsonErrors).length > 0;

  const validate = async () => {
    setBusy("validate");
    setPreviewError(null);
    setError(null);
    setNotice(null);
    try {
      const result = await client.previewSuite(currentInput());
      setPreview(result);
      if (!result.ok || result.issues.length > 0 || result.blockers.length > 0) {
        setSubmitted(true);
      }
      return result;
    } catch (caught) {
      setPreviewError(caught);
      setSubmitted(true);
      return null;
    } finally {
      setBusy(null);
    }
  };

  const beginPublish = async () => {
    setNotice(null);
    setError(null);
    setStaleConflict(false);
    setSubmitted(true);
    if (localIssues.length > 0 || hasJsonErrors) {
      return;
    }
    if (!isNew && direct && !suite?.hash) {
      setError(new Error("Suite hash is missing. Reload the suite before publishing so stale-edit protection can verify the file."));
      return;
    }
    setBusy("validate");
    try {
      const result = await client.previewSuite(currentInput());
      setPreview(result);
      if (!result.ok || result.blockers.length > 0 || result.issues.length > 0) {
        setSubmitted(true);
        return;
      }
      setConfirmPublish(result);
    } catch (caught) {
      setPreviewError(caught);
      setSubmitted(true);
    } finally {
      setBusy(null);
    }
  };

  const doSave = async () => {
    if (!confirmPublish) return;
    setBusy("save");
    setError(null);
    setNotice(null);
    try {
      const input = currentInput();
      if (isNew) {
        const result = await client.createSuite(input);
        setConfirmPublish(null);
        setSubmitted(false);
        onCreated(result.id);
        return;
      }
      if (!suite) return;
      const result = await client.updateSuite(suite.id, input, {
        ...(typeof suite.version === "number" ? { expectedVersion: suite.version } : {}),
        ...(suite.hash ? { expectedHash: suite.hash } : {}),
      });
      setConfirmPublish(null);
      setSubmitted(false);
      setTouched(new Set());
      setJsonErrors({});
      setNotice(`Suite published${result.version !== undefined ? ` at version ${String(result.version)}` : result.hash ? ` · digest ${result.hash.slice(0, 12)}` : ""}.`);
      onReload();
      onReloadRevisions();
    } catch (caught) {
      setConfirmPublish(null);
      setError(caught);
      if (isStaleSuiteError(caught)) setStaleConflict(true);
    } finally {
      setBusy(null);
    }
  };

  const removeSuite = async () => {
    if (!suite) return;
    setConfirmDelete(false);
    setBusy("delete");
    setError(null);
    try {
      await client.deleteSuite(suite.id);
      onDeleted();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(null);
    }
  };

  const revertTo = async () => {
    if (!suite || !revertTarget) return;
    setBusy("revert");
    setError(null);
    setNotice(null);
    try {
      const result = await client.revertSuite(suite.id, revertTarget.id);
      setRevertTarget(null);
      setNotice(`Restored revision ${revertTarget.version !== undefined ? `v${String(revertTarget.version)}` : revertTarget.id.slice(0, 12)}. Earlier jobs and evidence stay intact.`);
      onReload();
      onReloadRevisions();
      void result;
    } catch (caught) {
      setRevertTarget(null);
      setError(caught);
      if (isStaleSuiteError(caught)) setStaleConflict(true);
    } finally {
      setBusy(null);
    }
  };

  const exportSuite = () => {
    if (!suite) return;
    const includeTags = draft.tags.length > 0 || (suite.tags?.length ?? 0) > 0;
    const canonical = workflowSuiteToCanonical({
      ...suite,
      name: draft.name,
      description: draft.description,
      ...(draft.suiteKind ? { suiteKind: draft.suiteKind } : {}),
      ...(includeTags ? { tags: draft.tags } : {}),
      ...(draft.raw ? { raw: draft.raw } : {}),
      cases: draft.cases,
    });
    downloadTextFile(`${suite.id}.json`, `${JSON.stringify(canonical, null, 2)}\n`);
  };

  const discardEdits = () => {
    setDraft(isNew ? emptyDraft() : draftFromSuite(suite!));
    setPreview(null);
    setPreviewError(null);
    setSubmitted(false);
    setTouched(new Set());
    setJsonErrors({});
    setResetKey((value) => value + 1);
    setStaleConflict(false);
    setError(null);
    setNotice("Draft discarded; showing the last loaded suite.");
  };

  const totalTurns = draft.cases.reduce((total, entry) => total + entry.turns.length, 0);
  const graderTypes = [
    ...new Set(
      draft.cases.flatMap((entry) => {
        const types: string[] = entry.primaryGraderEditable === false ? [] : [entry.grader.type];
        for (const extra of entry.extraGraders ?? []) types.push(String(extra.op ?? extra.type ?? "grader"));
        return types;
      }),
    ),
  ];

  return (
    <div className="suite-editor">
      <CapabilityBanner />
      {notice ? <Notice tone="success">{notice}</Notice> : null}
      {staleConflict ? (
        <Notice tone="error">
          {error instanceof Error ? error.message : "This suite changed since it was loaded. Reload the latest revision before publishing."}{" "}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setStaleConflict(false);
              setError(null);
              setNotice(null);
              setPreview(null);
              setPreviewError(null);
              setSubmitted(false);
              setTouched(new Set());
              setJsonErrors({});
              onReload();
              onReloadRevisions();
            }}
          >
            Reload latest revision
          </Button>
        </Notice>
      ) : error ? (
        <ErrorBanner error={error} />
      ) : null}
      {error && isUnsupportedError(error) ? <UnsupportedPanel error={error} /> : null}

      <div className="suite-toolbar">
        <div className="suite-toolbar-status">
          <span className="muted small">
            {isNew ? "New suite draft" : dirty ? "Unsaved changes" : "All changes saved"}
          </span>
          {!isNew && suite ? (
            <span className="muted small">
              {" "}
              · {draft.cases.length} task{draft.cases.length === 1 ? "" : "s"} · {draft.suiteKind ?? (direct ? "direct suite" : "hosted suite")}
            </span>
          ) : null}
        </div>
        <div className="page-actions">
          {!isNew && suite ? (
            <Button type="button" variant="outline" size="sm" onClick={exportSuite}>
              Export
            </Button>
          ) : null}
          {canEdit && !isNew && dirty ? (
            <Button type="button" variant="ghost" size="sm" onClick={discardEdits} disabled={busy !== null}>
              Discard edits
            </Button>
          ) : null}
          {canEdit ? (
            <>
              <Button type="button" variant="outline" size="sm" onClick={() => void validate()} disabled={busy !== null}>
                {busy === "validate" ? "Validating…" : "Validate"}
              </Button>
              <Button type="button" size="sm" onClick={() => void beginPublish()} disabled={busy !== null}>
                {busy === "validate" ? "Checking…" : isNew ? "Create suite" : "Publish revision"}
              </Button>
            </>
          ) : null}
          {!isNew && suite && client.capabilities.suiteDelete && canEdit ? (
            <Button type="button" variant="destructive" size="sm" onClick={() => setConfirmDelete(true)} disabled={busy !== null}>
              Delete suite
            </Button>
          ) : null}
        </div>
      </div>

      <div className="suite-meta">
        <div className="suite-meta-fields">
          <div className="field">
            <Label htmlFor="suite-name">Suite name</Label>
            <Input
              id="suite-name"
              type="text"
              value={draft.name}
              disabled={!canEdit}
              aria-invalid={nameError ? true : undefined}
              onChange={(event) => updateDraft((current) => ({ ...current, name: event.target.value }))}
              onBlur={() => touch("name")}
              placeholder="Refund policy replies"
              maxLength={120}
            />
            <FieldError message={nameError} />
          </div>
          <div className="field">
            <Label htmlFor="suite-description">Description</Label>
            <Input
              id="suite-description"
              type="text"
              value={draft.description}
              disabled={!canEdit}
              onChange={(event) => updateDraft((current) => ({ ...current, description: event.target.value }))}
              placeholder="Optional context for your team"
              maxLength={2000}
            />
          </div>
        </div>
        {direct ? (
          <Disclosure className="task-disclosure suite-options" summary="Suite options">
            <div className="task-disclosure-body">
              <div className="field-row">
                {isNew ? (
                  <div className="field">
                    <Label htmlFor="suite-id">Suite id</Label>
                    <Input
                      id="suite-id"
                      type="text"
                      value={draft.id}
                      disabled={!canEdit}
                      placeholder={suiteSlug(draft.name || "my-suite")}
                      onChange={(event) => updateDraft((current) => ({ ...current, id: event.target.value }))}
                    />
                    <span className="field-hint">Generated from the suite name unless set.</span>
                  </div>
                ) : null}
                <div className="field">
                  <Label htmlFor="suite-kind">Kind</Label>
                  <Select
                    value={draft.suiteKind || "capability"}
                    disabled={!canEdit}
                    onValueChange={(value) => updateDraft((current) => ({ ...current, suiteKind: value }))}
                  >
                    <SelectTrigger id="suite-kind" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="capability">Capability</SelectItem>
                      <SelectItem value="regression">Regression</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="field">
                <Label htmlFor="suite-tags">Suite tags</Label>
                <StringListInput
                  key={`suite-tags-${resetKey}`}
                  id="suite-tags"
                  value={draft.tags}
                  disabled={!canEdit}
                  placeholder="billing, support"
                  onChange={(next) => updateDraft((current) => ({ ...current, tags: next }))}
                />
              </div>
              {!isNew && suite ? (
                <div className="field">
                  <span className="field-label">File</span>
                  <span className="muted small">
                    <code>{suite.path ?? suite.id}</code>
                    {suite.hash ? (
                      <>
                        {" "}
                        · digest <code title={suite.hash}>{suite.hash.slice(0, 16)}</code>
                      </>
                    ) : null}
                  </span>
                </div>
              ) : null}
            </div>
          </Disclosure>
        ) : null}
      </div>

      <div>
        <aside className="suite-case-nav" aria-label="Tasks">
          <div className="suite-nav-head">
            <h2>Tasks</h2>
            <span className="muted small">{draft.cases.length}</span>
          </div>
          <div className="case-list">
            {draft.cases.map((entry, index) => {
              const taskIssues = visibleIssues.filter((issue) => issue.path.startsWith(`cases[${index}].`));
              const graderCount = (entry.primaryGraderEditable === false ? 0 : 1) + (entry.extraGraders?.length ?? 0);
              return (
                <Button
                  key={`${entry.id}:${index}`}
                  type="button"
                  variant="ghost"
                  className={`suite-case-button ${index === activeIndex ? "active" : ""}`}
                  aria-current={index === activeIndex ? "true" : undefined}
                  onClick={() => { setSelectedIndex(index); setTaskEditorOpen(true); }}
                >
                  <span className="mono small">{String(index + 1).padStart(2, "0")}</span>
                  <span className="suite-case-button-main">
                    <strong>{entry.title.trim() || "Untitled task"}</strong>
                    <span className="muted small">
                      {entry.turns.length} turn{entry.turns.length === 1 ? "" : "s"} · {graderCount} grader{graderCount === 1 ? "" : "s"}
                    </span>
                  </span>
                  <span
                    className={`dot-status ${taskIssues.length > 0 ? "warn" : "good"}`}
                    aria-label={taskIssues.length > 0 ? "Task has validation issues" : "Task has no visible issues"}
                  />
                </Button>
              );
            })}
          </div>
          {canEdit ? (
            <Button type="button" variant="outline" size="sm" onClick={addCase}>
              Add task
            </Button>
          ) : null}
        </aside>
        {taskEditorOpen && activeCase ? (
          <Modal title="Edit task" onClose={() => setTaskEditorOpen(false)} xl>
          <div className="suite-case-pane">
            <SuiteTaskEditor
              key={`${activeIndex}:${resetKey}`}
              item={activeCase}
              index={activeIndex}
              total={draft.cases.length}
              readOnly={!canEdit}
              canMultiTurn={canMultiTurn}
              direct={direct}
              errors={visibleIssues}
              otherIds={draft.cases.filter((_, index) => index !== activeIndex).map((entry) => entry.id)}
              submitted={submitted}
              resetKey={resetKey}
              onChange={updateCase}
              onRemove={removeCase}
              onDuplicate={duplicateCase}
              onTouch={touch}
              onJsonError={handleJsonError}
            />
          </div>
          <div className="page-actions"><Button type="button" onClick={() => setTaskEditorOpen(false)}>Done</Button></div>
          </Modal>
          ) : null}
      </div>

      <ValidationFeedback
        localIssues={localIssues}
        jsonErrors={jsonErrors}
        preview={preview}
        previewError={previewError}
        showLocal={submitted}
      />

      {!isNew ? (
        <RevisionsPanel
          revisions={revisions}
          loading={revisionsLoading}
          error={revisionsError}
          canRevert={client.capabilities.suiteRevert && canEdit}
          onRevert={(revision) => setRevertTarget(revision)}
          onRetry={onReloadRevisions}
          busy={busy !== null}
          directServer={direct}
        />
      ) : null}

      {confirmPublish ? (
        <ConfirmDialog
          title={isNew ? "Create suite?" : "Publish suite revision?"}
          confirmLabel={isNew ? "Create suite" : "Publish revision"}
          busy={busy === "save"}
          onCancel={() => {
            if (busy !== "save") setConfirmPublish(null);
          }}
          onConfirm={() => void doSave()}
        >
          <p className="muted">
            {isNew
              ? direct
                ? "Write this validated suite to a file on your direct server."
                : "Create this validated suite in the managed workspace."
              : direct
                ? "Write the current draft to the suite file on the direct server with a stale-edit hash check. Existing jobs keep their recorded suite hash."
                : "Publish this validated draft as a new suite revision. Existing jobs keep the pinned snapshot they evaluated."}
          </p>
          <DescriptionList>
            <DescriptionListItem term="Suite">{draft.name || "(unnamed)"}</DescriptionListItem>
            <DescriptionListItem term="Tasks / turns">
              {draft.cases.length} / {totalTurns}
            </DescriptionListItem>
            <DescriptionListItem term="Grader types">
              {graderTypes.join(", ") || "none"}
            </DescriptionListItem>
            <DescriptionListItem term="Current digest">
              <code>{confirmPublish.suiteHash ? confirmPublish.suiteHash.slice(0, 16) : "—"}</code>
            </DescriptionListItem>
          </DescriptionList>
        </ConfirmDialog>
      ) : null}

      {confirmDelete && suite ? (
        <ConfirmDialog
          title={`Delete suite "${suite.name}"?`}
          confirmLabel="Delete suite"
          danger
          busy={busy === "delete"}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => void removeSuite()}
        >
          Existing jobs keep their pinned snapshot. This permanently removes the current suite definition.
        </ConfirmDialog>
      ) : null}

      {revertTarget && suite ? (
        <ConfirmDialog
          title="Restore this revision?"
          confirmLabel="Restore revision"
          busy={busy === "revert"}
          onCancel={() => setRevertTarget(null)}
          onConfirm={() => void revertTo()}
        >
          <p className="muted">
            Restore{" "}
            <strong>{revertTarget.version !== undefined ? `version ${String(revertTarget.version)}` : revertTarget.id.slice(0, 12)}</strong>{" "}
            as the current definition of <strong>{suite.name}</strong>. A new revision record and audit event are written; earlier jobs
            and evidence stay intact.
          </p>
        </ConfirmDialog>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------- managed run */

function ManagedSuiteRunPanel({ suiteId }: { suiteId: string }) {
  const { activeWorkspace } = useSpectra();
  const workspaceId = activeWorkspace!.id;
  const canRun = hasRole(activeWorkspace!.role, "runner");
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
      const result = await managedApi.submitRun(workspaceId, suiteId, chosen.id, newIdempotencyKey());
      navigate(`/runs/${result.run.id}`);
    } catch (caught) {
      setError(errorMessage(caught));
      setBusy(false);
    }
  };
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Run suite</h2>
        <span className="muted small">Submit a job pinned to the saved suite revision</span>
      </div>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <div className="run-form run-form-inline">
        <div className="field">
          <Label htmlFor="suite-run-target">Target</Label>
          <Select value={chosen?.id ?? ""} onValueChange={setTargetId}>
            <SelectTrigger id="suite-run-target" aria-label="Suite target" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {targets.map((target) => (
                <SelectItem key={target.id} value={target.id}>
                  {target.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button type="button" onClick={run} disabled={busy || !chosen}>
          {busy ? "Submitting…" : "Run this suite"}
        </Button>
      </div>
    </section>
  );
}

/* --------------------------------------------------------- detail wrapper */

export function SuiteDetailPage() {
  const { suiteId = "" } = useParams();
  const { client, mode, sourceKey, epoch, canEdit } = useWorkflow();
  const navigate = useNavigate();
  const base = suiteBasePath(mode);
  const isNew = suiteId === "new";
  const [newSuiteOpen, setNewSuiteOpen] = useState(false);
  const suiteQuery = useQuery(
    ["suite", sourceKey, epoch, suiteId],
    (signal) => client.getSuite(suiteId, signal),
    !isNew,
  );
  const revisionsQuery = useQuery(
    ["suite-revisions", sourceKey, epoch, suiteId],
    (signal) => client.suiteRevisions(suiteId, signal),
    !isNew,
  );

  if (isNew) {
    return (
      <div className="page">
        <div className="breadcrumb">
          <Link to={base}>← Suites</Link>
        </div>
        <header className="page-head">
          <div>
            <span className="eyebrow">Suite authoring</span>
            <h1>New suite</h1>
            <p className="muted">Create a suite, then add tasks.</p>
          </div>
        </header>
        {canEdit ? (
          <EmptyState
            title="No draft open"
            actions={
              <Button type="button" onClick={() => setNewSuiteOpen(true)}>
                New suite
              </Button>
            }
          >
            Open the editor to create a suite.
          </EmptyState>
        ) : (
          <EmptyState title="Read only">Editing suites requires author access.</EmptyState>
        )}
        {newSuiteOpen ? (
          <NewSuiteModal
            onClose={() => setNewSuiteOpen(false)}
            onCreated={(id) => {
              setNewSuiteOpen(false);
              navigate(`${base}/${id}`);
            }}
          />
        ) : null}
      </div>
    );
  }

  if (suiteQuery.loading && !suiteQuery.data) return <Loading label="Loading suite…" />;
  if (suiteQuery.error && !suiteQuery.data) {
    return (
      <div className="page">
        <div className="breadcrumb">
          <Link to={base}>← Suites</Link>
        </div>
        <ErrorBanner error={suiteQuery.error} onRetry={suiteQuery.reload} />
      </div>
    );
  }
  const suite = suiteQuery.data;
  if (!suite) {
    return (
      <div className="page">
        <div className="breadcrumb">
          <Link to={base}>← Suites</Link>
        </div>
        <EmptyState title="Suite not found">This suite does not exist on the active server or workspace.</EmptyState>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="breadcrumb">
        <Link to={base}>← Suites</Link>
      </div>
      <header className="page-head">
        <div>
          <span className="eyebrow">Suite</span>
          <h1>
            {suite.name}{" "}
            {mode === "managed" ? (
              <span className="version-badge">v{String(suite.version)}</span>
            ) : suite.hash ? (
              <span className="version-badge">{suite.hash.slice(0, 8)}</span>
            ) : null}
          </h1>
          <p className="muted">
            {suite.cases.length} task{suite.cases.length === 1 ? "" : "s"} · {suite.suiteKind ?? (mode === "direct" ? "direct suite" : "hosted suite")}
            {suite.path ? (
              <>
                {" "}
                · <code>{suite.path}</code>
              </>
            ) : null}{" "}
            · updated {formatDate(suite.updatedAt)}
          </p>
        </div>
        <div className="page-actions">
          {mode === "managed" && canEdit ? (
            <Button asChild variant="outline" size="sm">
              <Link to="/baselines">Baselines</Link>
            </Button>
          ) : null}
        </div>
      </header>
      <SuiteEditor
        isNew={false}
        suite={suite}
        revisions={revisionsQuery.data ?? []}
        revisionsLoading={revisionsQuery.loading}
        revisionsError={revisionsQuery.error}
        onReload={suiteQuery.reload}
        onReloadRevisions={revisionsQuery.reload}
        onCreated={(id) => navigate(`${base}/${id}`)}
        onDeleted={() => navigate(base)}
      />
      {mode === "managed" ? <ManagedSuiteRunPanel suiteId={suite.id} /> : null}
    </div>
  );
}
