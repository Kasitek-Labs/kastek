import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Button } from "@kasitek-labs/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@kasitek-labs/ui/tabs";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@kasitek-labs/ui/dropdown-menu";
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
  ReadinessResult,
  SuitePreviewResult,
  SuiteRequirement,
  SuiteRequirementKind,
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
import { ReadinessPanel } from "../components/suite-readiness";
import {
  blankCase,
  cloneCase,
  criterionText,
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
  readinessFromError,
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

function InlineError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <span role="alert" className="field-error">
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
        ...(suite.requirements !== undefined ? { requirements: suite.requirements } : {}),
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

const REQUIREMENT_KINDS: Array<{ value: SuiteRequirementKind; label: string; hint: string }> = [
  { value: "tool", label: "Tool", hint: "Tool or MCP operation the task needs" },
  { value: "knowledge", label: "Knowledge", hint: "Collection binding and ready index" },
  { value: "approval_policy", label: "Approval policy", hint: "Required approval behaviour for an operation" },
  { value: "evidence_capability", label: "Evidence capability", hint: "Observation needed by a grader" },
];

function requirementField(criteria: Record<string, unknown>, keys: string[]): string {
  return criterionText(criteria, keys);
}

function setRequirementField(criteria: Record<string, unknown>, keys: string[], value: unknown, preferred = keys[0]!): Record<string, unknown> {
  const next = { ...criteria };
  const existing = keys.find((key) => key in next);
  const key = existing ?? preferred;
  if (value === undefined || value === "" || (Array.isArray(value) && value.length === 0)) delete next[key];
  else next[key] = value as Record<string, unknown>[string];
  return next;
}

function requirementLabelForKind(kind: SuiteRequirementKind): { identityLabel: string; identityPlaceholder: string; identityKeys: string[]; behaviorLabel?: string; behaviorPlaceholder?: string; behaviorKeys?: string[] } {
  switch (kind) {
    case "tool":
      return { identityLabel: "Tool identity", identityPlaceholder: "Registered tool ID", identityKeys: ["toolId"] };
    case "knowledge":
      return { identityLabel: "Collection binding", identityPlaceholder: "Knowledge collection ID", identityKeys: ["knowledgeBaseId"] };
    case "approval_policy":
      return {
        identityLabel: "Operation",
        identityPlaceholder: "refund_order",
        identityKeys: ["toolId"],
        behaviorLabel: "Required approval behaviour",
        behaviorPlaceholder: "ask, deny or allow",
        behaviorKeys: ["action"],
      };
    default:
      return { identityLabel: "Evidence capability", identityPlaceholder: "tool_calls, approval_events or committed_effects", identityKeys: ["capability"] };
  }
}

const ALL_REQUIREMENT_IDENTITY_KEYS = [
  "toolId",
  "identity",
  "tool",
  "operation",
  "name",
  "collectionId",
  "bindingId",
  "collectionBindingId",
  "knowledgeBaseId",
  "collection",
  "capability",
  "evidence",
  "observation",
];
const ALL_REQUIREMENT_BEHAVIOR_KEYS = ["action"];
const KIND_SPECIFIC_KEYS = [
  "toolVersion",
  "requiredIndexVersion",
  "requiredContentRevision",
  "mcp",
  "requiresApproval",
  "content",
  "query",
  "requiredPermissions",
  "inputSchema",
  "required",
];
function criteriaForKindChange(criteria: Record<string, unknown>): Record<string, unknown> {
  const next = { ...criteria };
  for (const key of [
    ...ALL_REQUIREMENT_IDENTITY_KEYS,
    ...ALL_REQUIREMENT_BEHAVIOR_KEYS,
    ...KIND_SPECIFIC_KEYS,
  ]) {
    delete next[key];
  }
  return next;
}

function RequirementCard({
  requirement,
  index,
  readOnly,
  errors,
  onChange,
  onRemove,
  onTouch,
}: {
  requirement: SuiteRequirement;
  index: number;
  readOnly: boolean;
  errors: LocalIssue[];
  onChange: (next: SuiteRequirement) => void;
  onRemove: () => void;
  onTouch: (path: string) => void;
}) {
  const base = `requirements[${index}]`;
  const criteria = (requirement.criteria ?? {}) as Record<string, unknown>;
  const labels = requirementLabelForKind(requirement.kind);
  const errorFor = (path: string) => errors.find((issue) => issue.path === path)?.message;
  const initialSchema = criteria.inputSchema;
  const [schemaText, setSchemaText] = useState(() => {
    if (initialSchema === undefined || initialSchema === null) return "";
    return typeof initialSchema === "string" ? initialSchema : JSON.stringify(initialSchema, null, 2);
  });
  const [schemaErrorLocal, setSchemaErrorLocal] = useState<string | null>(null);
  const permissions = Array.isArray(criteria.requiredPermissions) ? criteria.requiredPermissions.map(String).join(", ") : "";
  const version = requirementField(criteria, ["toolVersion"]);
  const knowledgeRevision = requirementField(criteria, ["requiredIndexVersion"]);
  const knowledgeContent = requirementField(criteria, ["requiredContentRevision"]);

  const identity = requirementField(criteria, labels.identityKeys);
  const behavior = labels.behaviorKeys ? requirementField(criteria, labels.behaviorKeys) : "";
  const schemaIssue = errorFor(`${base}.criteria.inputSchema`) ?? schemaErrorLocal ?? undefined;
  const identityError = errorFor(`${base}.criteria.identity`);
  const behaviorError = labels.behaviorKeys ? errorFor(`${base}.criteria.behavior`) : undefined;

  const updateCriteria = (next: Record<string, unknown>) => onChange({ ...requirement, criteria: next });

  return (
    <article className="panel stack-sm">
      <div className="panel-head">
        <div>
          <strong>{requirement.label.trim() || "Untitled requirement"}</strong>{" "}
          <code className="muted small">{requirement.id || "id required"}</code>
        </div>
        {!readOnly ? (
          <Button type="button" variant="ghost" size="sm" onClick={onRemove}>
            Remove
          </Button>
        ) : null}
      </div>
      <div className="field-row">
        <div className="field">
          <Label htmlFor={`requirement-id-${index}`}>Requirement id</Label>
          <Input
            id={`requirement-id-${index}`}
            type="text"
            className="mono"
            value={requirement.id}
            disabled={readOnly}
            aria-invalid={errorFor(`${base}.id`) ? true : undefined}
            onChange={(event) => onChange({ ...requirement, id: event.target.value })}
            onBlur={() => onTouch(`${base}.id`)}
            placeholder="refund-tool"
          />
          <InlineError message={errorFor(`${base}.id`)} />
        </div>
        <div className="field">
          <Label htmlFor={`requirement-label-${index}`}>Label</Label>
          <Input
            id={`requirement-label-${index}`}
            type="text"
            value={requirement.label}
            disabled={readOnly}
            aria-invalid={errorFor(`${base}.label`) ? true : undefined}
            onChange={(event) => onChange({ ...requirement, label: event.target.value })}
            onBlur={() => onTouch(`${base}.label`)}
            placeholder="Refund tool"
          />
          <InlineError message={errorFor(`${base}.label`)} />
        </div>
        <div className="field">
          <Label htmlFor={`requirement-kind-${index}`}>Kind</Label>
          <Select
            value={requirement.kind}
            disabled={readOnly}
            onValueChange={(value) => {
              const kind = value as SuiteRequirementKind;
              if (kind === requirement.kind) return;
              onChange({ ...requirement, kind, criteria: criteriaForKindChange(criteria) });
              onTouch(`${base}.kind`);
            }}
          >
            <SelectTrigger id={`requirement-kind-${index}`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {REQUIREMENT_KINDS.map((entry) => (
                <SelectItem key={entry.value} value={entry.value}>
                  {entry.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="field-hint">{REQUIREMENT_KINDS.find((entry) => entry.value === requirement.kind)?.hint}</span>
        </div>
      </div>
      <div className="field-row">
        <div className="field">
          <Label htmlFor={`requirement-identity-${index}`}>{labels.identityLabel}</Label>
          <Input
            id={`requirement-identity-${index}`}
            type="text"
            className="mono"
            value={identity}
            disabled={readOnly}
            aria-invalid={identityError ? true : undefined}
            onChange={(event) => updateCriteria(setRequirementField(criteria, labels.identityKeys, event.target.value))}
            onBlur={() => onTouch(`${base}.criteria.identity`)}
            placeholder={labels.identityPlaceholder}
          />
          <InlineError message={identityError} />
        </div>
        {requirement.kind === "tool" ? (
          <div className="field">
            <Label htmlFor={`requirement-version-${index}`}>Required version (optional)</Label>
            <Input
              id={`requirement-version-${index}`}
              type="text"
              value={version}
              disabled={readOnly}
              onChange={(event) => updateCriteria(setRequirementField(criteria, ["toolVersion"], event.target.value === "" ? undefined : Number(event.target.value)))}
              placeholder="Any version"
              aria-invalid={errorFor(`${base}.criteria.toolVersion`) ? true : undefined}
            />
            <InlineError message={errorFor(`${base}.criteria.toolVersion`)} />
          </div>
        ) : null}
        {requirement.kind === "knowledge" ? (
          <>
            <div className="field">
              <Label htmlFor={`requirement-knowledge-content-${index}`}>Content revision (optional)</Label>
              <Input
                id={`requirement-knowledge-content-${index}`}
                type="text"
                value={knowledgeContent}
                disabled={readOnly}
                onChange={(event) =>
                  updateCriteria(setRequirementField(criteria, ["requiredContentRevision"], event.target.value, "requiredContentRevision"))
                }
                placeholder="Exact content revision"
              />
              <span className="field-hint"></span>
            </div>
            <div className="field">
              <Label htmlFor={`requirement-knowledge-revision-${index}`}>Index revision (optional)</Label>
              <Input
                id={`requirement-knowledge-revision-${index}`}
                type="text"
                value={knowledgeRevision}
                disabled={readOnly}
                onChange={(event) => updateCriteria(setRequirementField(criteria, ["requiredIndexVersion"], event.target.value === "" ? undefined : Number(event.target.value)))}
                placeholder="Any ready revision"
              />
            </div>
          </>
        ) : null}
        {requirement.kind === "approval_policy" ? (
          <div className="field">
            <Label htmlFor={`requirement-behavior-${index}`}>{labels.behaviorLabel}</Label>
            <Input
              id={`requirement-behavior-${index}`}
              type="text"
              className="mono"
              value={behavior}
              disabled={readOnly}
              aria-invalid={behaviorError ? true : undefined}
              onChange={(event) =>
                updateCriteria(setRequirementField(criteria, labels.behaviorKeys ?? ["action"], event.target.value, "action"))
              }
              onBlur={() => onTouch(`${base}.criteria.behavior`)}
              placeholder={labels.behaviorPlaceholder}
            />
            <InlineError message={behaviorError} />
          </div>
        ) : null}

      </div>
      {requirement.kind === "tool" ? (
        <>
          <div className="field">
            <Label htmlFor={`requirement-permissions-${index}`}>Required configured permissions</Label>
            <Input
              id={`requirement-permissions-${index}`}
              type="text"
              value={permissions}
              disabled={readOnly}
              aria-invalid={errorFor(`${base}.criteria.requiredPermissions`) ? true : undefined}
              onChange={(event) => {
                const list = event.target.value
                  .split(",")
                  .map((entry) => entry.trim())
                  .filter(Boolean);
                updateCriteria(setRequirementField(criteria, ["requiredPermissions"], list));
              }}
              onBlur={() => onTouch(`${base}.criteria.requiredPermissions`)}
              placeholder="orders:read, orders:refund"
            />
            <span className="field-hint">Comma-separated permission names. Leave blank when permissions are not constrained.</span>
            <InlineError message={errorFor(`${base}.criteria.requiredPermissions`)} />
          </div>
          <div className="field">
            <Label htmlFor={`requirement-schema-${index}`}>Relevant input schema (JSON, optional)</Label>
            <Textarea
              id={`requirement-schema-${index}`}
              className="mono"
              rows={2}
              value={schemaText}
              disabled={readOnly}
              aria-invalid={schemaIssue ? true : undefined}
              onChange={(event) => {
                const text = event.target.value;
                setSchemaText(text);
                if (!text.trim()) {
                  setSchemaErrorLocal(null);
                  updateCriteria(setRequirementField(criteria, ["inputSchema"], undefined));
                  return;
                }
                try {
                  const parsed = JSON.parse(text);
                  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
                    setSchemaErrorLocal("Input schema must be a JSON object");
                    updateCriteria(setRequirementField(criteria, ["inputSchema"], text));
                    return;
                  }
                  setSchemaErrorLocal(null);
                  updateCriteria(setRequirementField(criteria, ["inputSchema"], parsed));
                } catch (error) {
                  setSchemaErrorLocal(error instanceof Error ? error.message : "Invalid JSON");
                  updateCriteria(setRequirementField(criteria, ["inputSchema"], text));
                }
              }}
              onBlur={() => onTouch(`${base}.criteria.inputSchema`)}
              placeholder={'{"type":"object","properties":{"orderId":{"type":"string"}}}'}
            />
            <InlineError message={schemaIssue} />
          </div>
        </>
      ) : null}
    </article>
  );
}

function RequirementsTab({
  draft,
  canEdit,
  updateDraft,
  visibleIssues,
  onTouch,
}: {
  draft: DraftSuite;
  canEdit: boolean;
  updateDraft: (updater: (current: DraftSuite) => DraftSuite) => void;
  visibleIssues: LocalIssue[];
  onTouch: (path: string) => void;
}) {
  const { client, mode, sourceKey } = useWorkflow();
  const targetsQuery = useQuery(["suite-readiness-targets", mode, sourceKey], (signal) => client.listTargets(signal));
  const targets = targetsQuery.data ?? [];
  const [targetId, setTargetId] = useState("");
  const selectedTargetId = targetId || targets[0]?.id || "";
  const selectedTarget = targets.find((target) => target.id === selectedTargetId) ?? null;
  const resourcesQuery = useQuery(
    ["suite-readiness-resources", mode, sourceKey, selectedTargetId],
    (signal) => client.targetResources(selectedTargetId, signal),
    Boolean(selectedTargetId),
  );
  const [readiness, setReadiness] = useState<ReadinessResult | null>(null);
  const [readinessLoading, setReadinessLoading] = useState(false);
  const [readinessError, setReadinessError] = useState<unknown>(null);
  const readinessSeq = useRef(0);
  const draftInput = () => suiteInputFromDraft(draft, draft.id.trim() || undefined, mode);

  const checkReadiness = async (targetOverride?: string) => {
    const id = targetOverride ?? selectedTargetId;
    if (!id) return;
    const seq = ++readinessSeq.current;
    setReadinessLoading(true);
    setReadinessError(null);
    try {
      const result = await client.draftSuiteReadiness(draftInput(), id);
      if (seq === readinessSeq.current) setReadiness(result);
    } catch (caught) {
      if (seq === readinessSeq.current) {
        setReadiness(null);
        setReadinessError(caught);
      }
    } finally {
      if (seq === readinessSeq.current) setReadinessLoading(false);
    }
  };

  useEffect(() => {
    if (!selectedTargetId) {
      setReadiness(null);
      return;
    }
    void checkReadiness(selectedTargetId);
    // Check when the selected target changes; use the button to recheck after edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTargetId]);

  const updateRequirement = (index: number, next: SuiteRequirement) => {
    updateDraft((current) => ({
      ...current,
      requirements: current.requirements.map((entry, position) => (position === index ? next : entry)),
    }));
  };

  const addRequirement = () => {
    updateDraft((current) => {
      const existing = new Set(current.requirements.map((entry) => entry.id));
      let counter = current.requirements.length + 1;
      let id = `requirement-${counter}`;
      while (existing.has(id)) id = `requirement-${++counter}`;
      return {
        ...current,
        requirements: [
          ...current.requirements,
          {
            id,
            kind: "tool" as const,
            label: "",
            criteria: {},
          },
        ],
      };
    });
  };

  const removeRequirement = (index: number) => {
    updateDraft((current) => {
      const removed = current.requirements[index];
      return {
        ...current,
        requirements: current.requirements.filter((_, position) => position !== index),
        cases: removed
          ? current.cases.map((entry) =>
              entry.requirementIds?.includes(removed.id)
                ? { ...entry, requirementIds: entry.requirementIds.filter((id) => id !== removed.id) }
                : entry,
            )
          : current.cases,
      };
    });
  };

  const requirementErrors = visibleIssues.filter((issue) => issue.path.startsWith("requirements["));
  const resourceGroups: Array<{ label: string; entries: Array<Record<string, unknown>> }> = resourcesQuery.data
    ? [
        { label: "Tools", entries: resourcesQuery.data.resources.tools as Array<Record<string, unknown>> },
        { label: "Knowledge", entries: resourcesQuery.data.resources.knowledge as Array<Record<string, unknown>> },
        { label: "Approval policies", entries: resourcesQuery.data.resources.approvalPolicies as Array<Record<string, unknown>> },
        { label: "Evidence capabilities", entries: resourcesQuery.data.resources.evidenceCapabilities as Array<Record<string, unknown>> },
      ]
    : [];

  return (
    <div className="stack">
      <section className="panel stack-sm">
        <div className="panel-head">
          <div>
            <h2>Requirements</h2>
            <span className="muted small">Resources tasks may depend on</span>
          </div>
          {canEdit ? (
            <Button type="button" size="sm" onClick={addRequirement}>
              Add requirement
            </Button>
          ) : null}
        </div>
        {draft.requirements.length === 0 ? (
          <EmptyState title="No requirements yet">Add a tool, knowledge, approval policy or evidence requirement, then reference it from tasks.</EmptyState>
        ) : (
          <div className="stack-sm">
            {draft.requirements.map((requirement, index) => (
              <RequirementCard
                key={`${index}:${requirement.id}`}
                requirement={requirement}
                index={index}
                readOnly={!canEdit}
                errors={requirementErrors}
                onChange={(next) => updateRequirement(index, next)}
                onRemove={() => removeRequirement(index)}
                onTouch={onTouch}
              />
            ))}
          </div>
        )}
      </section>

      <section className="panel stack-sm">
        <div className="panel-head">
          <h2>Target resources and readiness</h2>
          <Button type="button" variant="outline" size="sm" onClick={() => void checkReadiness()} disabled={!selectedTargetId || readinessLoading}>
            {readinessLoading ? "Checking…" : "Check readiness"}
          </Button>
        </div>
        <ErrorBanner error={targetsQuery.error} onRetry={targetsQuery.reload} />
        <div className="field">
          <Label htmlFor="suite-readiness-target">Target</Label>
          <Select value={selectedTargetId} onValueChange={(value) => setTargetId(value)} disabled={targets.length === 0}>
            <SelectTrigger id="suite-readiness-target" aria-label="Readiness target" className="w-full">
              <SelectValue placeholder="Select a target" />
            </SelectTrigger>
            <SelectContent>
              {targets.map((target) => (
                <SelectItem key={target.id} value={target.id}>
                  {target.name} · {target.kind}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {selectedTarget ? (
            <span className="field-hint">Readiness checks the deployed configuration of {selectedTarget.name}; it never changes the agent.</span>
          ) : null}
        </div>
        {readinessError ? <ErrorBanner error={readinessError} onRetry={() => void checkReadiness()} /> : null}
        {resourcesQuery.error ? <ErrorBanner error={resourcesQuery.error} onRetry={resourcesQuery.reload} /> : null}
        {resourcesQuery.data ? (
          <div className="stack-sm">
            <h3>Selected deployment resources</h3>
            {resourcesQuery.data.deployment ? (
              <p className="muted small">
                {resourcesQuery.data.deployment.agentName ?? resourcesQuery.data.deployment.agentId ?? "Deployed agent"} ·{" "}
                {resourcesQuery.data.deployment.versionId ? `revision ${resourcesQuery.data.deployment.versionId.slice(0, 8)}` : ""}{" "}
                {resourcesQuery.data.deployment.deploymentId ? `· deployment ${resourcesQuery.data.deployment.deploymentId.slice(0, 8)}` : ""}
              </p>
            ) : null}
            {resourcesQuery.data.unverified.length > 0 ? (
              <Notice tone="warning">{resourcesQuery.data.unverified.join(" ")}</Notice>
            ) : null}
            <div className="card-grid">
              {resourceGroups.map((group) => (
                <div key={group.label} className="panel">
                  <strong>{group.label}</strong> <span className="muted small">{group.entries.length}</span>
                  {group.entries.length === 0 ? (
                    <p className="muted small">None reported.</p>
                  ) : (
                    <ul className="simple-list">
                      {group.entries.map((entry, entryIndex) => {
                        const label = String(entry.name ?? entry.label ?? entry.id ?? entry.capability ?? `Resource ${entryIndex + 1}`);
                        const detail = String(entry.id ?? entry.version ?? entry.status ?? "");
                        return (
                          <li key={`${label}-${entryIndex}`} className="small">
                            <span>{label}</span>
                            {detail && detail !== label ? <code className="muted small">{detail}</code> : null}
                            {canEdit && (group.label === "Tools" || group.label === "Knowledge") && Boolean(entry.toolId ?? entry.knowledgeBaseId ?? entry.id) ? (
                              <Button type="button" size="sm" variant="ghost" onClick={() => updateDraft((current) => {
                                const kind = group.label === "Tools" ? "tool" as const : "knowledge" as const;
                                const identity = String(entry.toolId ?? entry.knowledgeBaseId ?? entry.id);
                                const key = kind === "tool" ? "toolId" : "knowledgeBaseId";
                                if (current.requirements.some((requirement) => requirement.kind === kind && requirement.criteria[key] === identity)) return current;
                                let ordinal = current.requirements.length + 1;
                                while (current.requirements.some((requirement) => requirement.id === `requirement-${ordinal}`)) ordinal++;
                                const criteria: Record<string, unknown> = { [key]: identity };
                                if (kind === "tool" && typeof entry.version === "number") criteria.toolVersion = entry.version;
                                if (kind === "knowledge" && typeof entry.activeIndexVersion === "number") criteria.requiredIndexVersion = entry.activeIndexVersion;
                                return { ...current, requirements: [...current.requirements, { id: `requirement-${ordinal}`, kind, label, criteria }] };
                              })}>Add requirement</Button>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              ))}
            </div>
            {resourcesQuery.data.warnings.length > 0 ? (
              <Notice tone="warning">{resourcesQuery.data.warnings.join(" ")}</Notice>
            ) : null}
          </div>
        ) : null}
        <ReadinessPanel
          readiness={readiness}
          loading={readinessLoading}
          error={readinessError}
          onRetry={() => void checkReadiness()}
          taskTitles={Object.fromEntries(draft.cases.map((entry) => [entry.id, entry.title || entry.id]))}
          title="Draft readiness"
        />
      </section>
    </div>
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
  const [stagedCase, setStagedCase] = useState<DraftCase | null>(null);
  const [stagedNew, setStagedNew] = useState(false);
  const [pendingDelete, setPendingDelete] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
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
    setStagedCase(null);
    setStagedNew(false);
    setPendingDelete(false);
    setTaskEditorOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suiteKey]);

  const dirty = JSON.stringify(draft) !== initialSnapshot;
  useDirtyFlag(dirty && canEdit && !isNew);

  const activeIndex = Math.min(selectedIndex, Math.max(0, draft.cases.length - 1));
  const activeCase = taskEditorOpen ? stagedCase : draft.cases[activeIndex] ?? null;
  const modalIndex = stagedNew ? draft.cases.length : activeIndex;
  const modalDraft = useMemo<DraftSuite>(() => {
    if (!taskEditorOpen || !stagedCase) return draft;
    return {
      ...draft,
      cases: stagedNew
        ? [...draft.cases, stagedCase]
        : draft.cases.map((entry, index) => (index === activeIndex ? stagedCase : entry)),
    };
  }, [activeIndex, draft, stagedCase, stagedNew, taskEditorOpen]);
  const localIssues = useMemo(() => localSuiteIssues(draft, { canMultiTurn }), [draft, canMultiTurn]);
  const visibleIssues = useMemo(
    () => (submitted ? localIssues : localIssues.filter((issue) => touched.has(issue.path))),
    [localIssues, submitted, touched],
  );
  const modalAllIssues = useMemo(
    () =>
      taskEditorOpen && stagedCase
        ? localSuiteIssues(modalDraft, { canMultiTurn }).filter((issue) => issue.path.startsWith(`cases[${modalIndex}].`))
        : [],
    [canMultiTurn, modalDraft, modalIndex, stagedCase, taskEditorOpen],
  );
  const modalVisibleIssues = useMemo(
    () => (submitted ? modalAllIssues : modalAllIssues.filter((issue) => touched.has(issue.path))),
    [modalAllIssues, submitted, touched],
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
    setStagedCase(next);
    setPreview(null);
    setPreviewError(null);
    setError(null);
    setNotice(null);
  };

  const resetInteractionState = () => {
    setSubmitted(false);
    setTouched(new Set());
    setJsonErrors({});
    setResetKey((value) => value + 1);
  };

  const closeTaskEditor = () => {
    setTaskEditorOpen(false);
    setStagedCase(null);
    setStagedNew(false);
    resetInteractionState();
  };

  const openExistingCase = (index: number) => {
    const entry = draft.cases[index];
    if (!entry) return;
    setSelectedIndex(index);
    setStagedCase(cloneCase(entry));
    setStagedNew(false);
    setTaskEditorOpen(true);
    resetInteractionState();
  };

  const addCase = () => {
    const next = blankCase(draft.cases);
    setSelectedIndex(draft.cases.length);
    setStagedCase(next);
    setStagedNew(true);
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
    setSelectedIndex(draft.cases.length);
    setStagedCase(copy);
    setStagedNew(true);
    setTaskEditorOpen(true);
    resetInteractionState();
  };

  const saveStagedCase = () => {
    if (!stagedCase) return;
    const hasJson = Object.keys(jsonErrors).some((path) => path.startsWith(`cases[${modalIndex}]`));
    if (modalAllIssues.length > 0 || hasJson) {
      setSubmitted(true);
      return;
    }
    const saved = stagedCase;
    updateDraft((current) => ({
      ...current,
      cases: stagedNew
        ? [...current.cases, saved]
        : current.cases.map((entry, index) => (index === activeIndex ? saved : entry)),
    }));
    setSelectedIndex(modalIndex);
    setTaskEditorOpen(false);
    setStagedCase(null);
    setStagedNew(false);
    resetInteractionState();
  };

  const removeCase = () => {
    if (stagedNew) {
      closeTaskEditor();
      return;
    }
    setPendingDelete(true);
    closeTaskEditor();
  };

  const confirmDeleteCase = () => {
    const next = draft.cases.filter((_, index) => index !== activeIndex);
    updateDraft((current) => ({ ...current, cases: current.cases.filter((_, index) => index !== activeIndex) }));
    setSelectedIndex(Math.max(0, Math.min(activeIndex, next.length - 1)));
    setPendingDelete(false);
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
    if (draft.cases.length === 0) {
      setConfirmPublish({ ok: true, trialIds: [], blockers: [], warnings: [], issues: [] });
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
      requirements: draft.requirements,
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
    setStagedCase(null);
    setStagedNew(false);
    setTaskEditorOpen(false);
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

      {detailsOpen ? <Modal title="Suite details" onClose={() => setDetailsOpen(false)}>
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
        <div className="page-actions"><Button type="button" onClick={() => setDetailsOpen(false)}>Done</Button></div>
      </Modal> : null}
      <Tabs defaultValue="tasks">
      <div className="suite-toolbar">
        <TabsList aria-label="Suite sections">
          <TabsTrigger value="tasks">Tasks</TabsTrigger>
          <TabsTrigger value="requirements">
            Requirements{draft.requirements.length > 0 ? ` (${draft.requirements.length})` : ""}
          </TabsTrigger>
          <TabsTrigger value="versions">Versions</TabsTrigger>
        </TabsList>
        <div className="page-actions">
          {dirty ? (
            <span className="muted small" title="Local changes are staged and are not part of the published revision until you publish.">
              Staged changes · not published
            </span>
          ) : null}
          {canEdit && dirty ? <Button type="button" size="sm" onClick={() => void beginPublish()} disabled={busy !== null}>Publish revision</Button> : null}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="ghost" size="sm" aria-label="Suite actions">•••</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setDetailsOpen(true)}>{canEdit ? "Edit suite details" : "Suite details"}</DropdownMenuItem>
              <DropdownMenuItem onSelect={exportSuite}>Export</DropdownMenuItem>
              {canEdit ? <DropdownMenuItem onSelect={() => void validate()} disabled={busy !== null}>Validate</DropdownMenuItem> : null}
              {mode === "managed" ? <DropdownMenuItem onSelect={() => navigate("/baselines")}>Baselines</DropdownMenuItem> : null}
              {canEdit && dirty ? <DropdownMenuItem onSelect={discardEdits} disabled={busy !== null}>Discard edits</DropdownMenuItem> : null}
              {suite && client.capabilities.suiteDelete && canEdit ? <>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)} disabled={busy !== null}>Delete suite</DropdownMenuItem>
              </> : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <TabsContent value="tasks">


      <div>
        <aside className="suite-case-nav suite-task-list" aria-label="Tasks">
          <div className="suite-nav-head">
            <span className="muted small">{draft.cases.length} task{draft.cases.length === 1 ? "" : "s"}</span>
            {canEdit ? <Button type="button" size="sm" onClick={addCase}>Add task</Button> : null}
          </div>
          {draft.cases.length === 0 ? <EmptyState title="No tasks yet">Add a task to start building this suite.</EmptyState> : null}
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
                  onClick={() => openExistingCase(index)}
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

        </aside>
        {taskEditorOpen && activeCase ? (
          <Modal
            title={stagedNew ? "New task" : "Edit task"}
            onClose={closeTaskEditor}
            xl
          >
          <div className="suite-case-pane">
            <SuiteTaskEditor
              key={`${modalIndex}:${resetKey}`}
              item={activeCase}
              index={modalIndex}
              total={stagedNew ? draft.cases.length + 1 : draft.cases.length}
              readOnly={!canEdit}
              canMultiTurn={canMultiTurn}
              direct={direct}
              errors={modalVisibleIssues}
              otherIds={draft.cases.filter((_, index) => index !== modalIndex).map((entry) => entry.id)}
              requirements={draft.requirements}
              submitted={submitted}
              resetKey={resetKey}
              onChange={updateCase}
              onRemove={removeCase}
              onDuplicate={duplicateCase}
              onTouch={touch}
              onJsonError={handleJsonError}
            />
          </div>
          <div className="page-actions">
            <Button type="button" variant="outline" onClick={closeTaskEditor}>
              Cancel
            </Button>
            {canEdit ? (
              <Button type="button" onClick={saveStagedCase}>
                {stagedNew ? "Add task" : "Save task"}
              </Button>
            ) : null}
          </div>
          </Modal>
          ) : null}
      </div>



      </TabsContent>
      <TabsContent value="requirements">
        <RequirementsTab
          draft={draft}
          canEdit={canEdit}
          updateDraft={updateDraft}
          visibleIssues={visibleIssues}
          onTouch={touch}
        />
      </TabsContent>
      <TabsContent value="versions">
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
      </TabsContent>
      </Tabs>
      <ValidationFeedback
        localIssues={localIssues}
        jsonErrors={jsonErrors}
        preview={preview}
        previewError={previewError}
        showLocal={submitted}
      />

      {pendingDelete ? (
        <ConfirmDialog
          title="Delete this task?"
          confirmLabel="Delete task"
          danger
          onCancel={() => setPendingDelete(false)}
          onConfirm={confirmDeleteCase}
        >
          <p className="muted">
            Remove <strong>{draft.cases[activeIndex]?.title || draft.cases[activeIndex]?.id || "this task"}</strong> from the draft. This is
            staged locally until you publish the suite revision.
          </p>
        </ConfirmDialog>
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
  const { client, sourceKey } = useWorkflow();
  const workspaceId = activeWorkspace!.id;
  const canRun = hasRole(activeWorkspace!.role, "runner");
  const navigate = useNavigate();
  const targetsQuery = useQuery(["suite-run-targets", workspaceId], (signal) => managedApi.targets(workspaceId, signal), canRun);
  const targets: Target[] = targetsQuery.data?.targets ?? [];
  const [targetId, setTargetId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflictReadiness, setConflictReadiness] = useState<ReadinessResult | null>(null);
  const chosen = targets.find((target) => target.id === targetId) ?? targets[0] ?? null;
  const readinessQuery = useQuery(
    ["suite-run-readiness", sourceKey, suiteId, chosen?.id ?? ""],
    (signal) => client.suiteReadiness(suiteId, chosen!.id, undefined, signal),
    canRun && Boolean(chosen),
  );
  const readiness = readinessQuery.data ?? conflictReadiness;
  const compatibleTaskIds = readiness?.eligibleTaskIds ?? [];
  const canRunCompatible = readiness !== null && (readiness.blockedTaskIds.length > 0 || readiness.status !== "ready") && compatibleTaskIds.length > 0;
  useEffect(() => {
    if (readinessQuery.data) setConflictReadiness(null);
  }, [readinessQuery.data]);
  if (!canRun) return null;
  const run = async (allowPartial = false) => {
    if (!chosen) return;
    setBusy(true);
    setError(null);
    try {
      const result = await managedApi.submitRun(
        workspaceId,
        suiteId,
        chosen.id,
        newIdempotencyKey(),
        allowPartial ? { allowPartial: true } : {},
      );
      navigate(`/runs/${result.run.id}`);
    } catch (caught) {
      setError(errorMessage(caught));
      setBusy(false);
      const fromError = readinessFromError(caught);
      if (fromError) setConflictReadiness(fromError);
      else readinessQuery.reload();
    }
  };
  return (
    <section className="panel stack">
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
        <Button type="button" onClick={() => void run()} disabled={busy || !chosen || !readiness || readiness.status !== "ready"}>
          {busy ? "Submitting…" : "Run this suite"}
        </Button>
        {canRunCompatible ? (
          <Button type="button" variant="outline" onClick={() => void run(true)} disabled={busy || !chosen}>
            Run compatible tasks ({compatibleTaskIds.length})
          </Button>
        ) : null}
      </div>
      {readinessQuery.error ? <ErrorBanner error={readinessQuery.error} onRetry={readinessQuery.reload} /> : null}
      <ReadinessPanel
        readiness={readiness}
        loading={readinessQuery.loading}
        error={readinessQuery.error}
        onRetry={readinessQuery.reload}
        title="Target readiness"
      />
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
  const { activeWorkspace } = useSpectra();
  const [runOpen, setRunOpen] = useState(false);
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
          <h1>{suite.name}</h1>
          {suite.description ? <p className="muted">{suite.description}</p> : null}
        </div>
        <div className="page-actions">
          {mode === "managed" && hasRole(activeWorkspace!.role, "runner") ? (
            <Button type="button" onClick={() => setRunOpen(true)} disabled={suite.cases.length === 0}>Run suite</Button>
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
      {mode === "managed" && runOpen ? <Modal title="Run suite" onClose={() => setRunOpen(false)}><ManagedSuiteRunPanel suiteId={suite.id} /></Modal> : null}
    </div>
  );
}
