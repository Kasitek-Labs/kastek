import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@kasitek-labs/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@kasitek-labs/ui/tabs";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { useSpectra } from "../state/session";
import { useDirtyFlag, useWorkflow } from "../state/workflow";
import { errorMessage, hasRole, managedApi } from "../lib/managed";
import { useQuery } from "../lib/useQuery";
import type {
  Grader,
  JsonObject,
  SuiteInput,
  SuitePreviewResult,
  Target,
  WorkflowSuite,
  WorkflowSuiteCase,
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
import {
  canonicalSuiteToWorkflowSuite,
  isUnsupportedError,
  managedInputFromCanonicalSuite,
  suiteSlug,
  workflowSuiteToCanonical,
} from "../lib/workflow";
import { newIdempotencyKey } from "./Overview";

interface DraftSuite {
  id: string;
  name: string;
  description: string;
  suiteKind?: string;
  tags?: string[];
  raw?: JsonObject;
  cases: WorkflowSuiteCase[];
}

interface LocalIssue {
  path: string;
  message: string;
}

function cloneCase(entry: WorkflowSuiteCase): WorkflowSuiteCase {
  return {
    ...entry,
    turns: [...entry.turns],
    grader: { ...entry.grader },
    ...(entry.extraGraders ? { extraGraders: entry.extraGraders.map((grader) => ({ ...grader })) } : {}),
    ...(entry.rawTask ? { rawTask: entry.rawTask } : {}),
  };
}

function blankCase(existing: WorkflowSuiteCase[], title?: string): WorkflowSuiteCase {
  const base = `case-${Date.now().toString(36)}`;
  let id = base;
  let counter = 2;
  while (existing.some((entry) => entry.id === id)) id = `${base}-${counter++}`;
  return {
    id,
    title: title ?? "",
    turns: [""],
    expected: "",
    grader: { type: "equals", ignoreCase: true },
    primaryGraderEditable: true,
  };
}

function emptyDraft(): DraftSuite {
  return {
    id: "",
    name: "",
    description: "",
    cases: [blankCase([], "First case")],
  };
}

function draftFromSuite(suite: WorkflowSuite): DraftSuite {
  return {
    id: suite.id,
    name: suite.name,
    description: suite.description,
    ...(suite.suiteKind ? { suiteKind: suite.suiteKind } : {}),
    ...(suite.tags?.length ? { tags: [...suite.tags] } : {}),
    ...(suite.raw ? { raw: suite.raw } : {}),
    cases: suite.cases.map(cloneCase),
  };
}

function suiteBasePath(mode: "managed" | "direct"): string {
  return mode === "direct" ? "/direct/suites" : "/suites";
}

function suiteInputFromDraft(draft: DraftSuite, suiteId: string | undefined, mode: "managed" | "direct"): SuiteInput {
  const id = suiteId ?? (draft.id.trim() || (mode === "direct" ? suiteSlug(draft.name) : undefined));
  return {
    ...(id ? { id } : {}),
    name: draft.name.trim(),
    description: draft.description.trim(),
    ...(draft.suiteKind ? { suiteKind: draft.suiteKind } : {}),
    ...(draft.tags?.length ? { tags: draft.tags } : {}),
    ...(draft.raw ? { raw: draft.raw } : {}),
    cases: draft.cases.map((entry, index) => ({
      ...cloneCase(entry),
      id: entry.id.trim() || `case-${index + 1}`,
      title: entry.title.trim() || entry.id.trim() || `case-${index + 1}`,
    })),
  };
}

function localSuiteIssues(draft: DraftSuite, canMultiTurn: boolean): LocalIssue[] {
  const issues: LocalIssue[] = [];
  if (!draft.name.trim()) issues.push({ path: "name", message: "Suite name is required" });
  if (draft.cases.length === 0) issues.push({ path: "cases", message: "Suite requires at least one test case" });
  const seen = new Set<string>();
  draft.cases.forEach((entry, index) => {
    const base = `cases[${index}]`;
    const id = entry.id.trim();
    if (!id) issues.push({ path: `${base}.id`, message: "Case id is required" });
    else if (seen.has(id)) issues.push({ path: `${base}.id`, message: `Duplicate case id: ${id}` });
    else seen.add(id);
    if (!entry.title.trim()) issues.push({ path: `${base}.title`, message: "Test case title is required" });
    if (entry.turns.length === 0) issues.push({ path: `${base}.turns`, message: "Add at least one user prompt" });
    if (!canMultiTurn && entry.turns.length > 1) {
      issues.push({ path: `${base}.turns`, message: "Managed hosted workspaces run single-turn cases; remove extra turns or use a direct server" });
    }
    entry.turns.forEach((turn, turnIndex) => {
      if (!turn.trim()) issues.push({ path: `${base}.turns[${turnIndex}]`, message: `Turn ${turnIndex + 1} is empty` });
    });
    if (entry.primaryGraderEditable === false) {
      if (!entry.extraGraders || entry.extraGraders.length === 0) {
        issues.push({ path: `${base}.graders`, message: "Case has no grader binding" });
      }
    } else if (entry.grader.type === "equals") {
      if (!entry.expected.trim()) issues.push({ path: `${base}.expected`, message: "Expected reply is required for an exact-match grader" });
    } else if (entry.grader.type === "contains") {
      if (!(entry.grader.value ?? "").trim()) issues.push({ path: `${base}.grader.value`, message: "Contains grader requires a substring" });
    } else {
      const pattern = entry.grader.value ?? "";
      if (!pattern.trim()) issues.push({ path: `${base}.grader.value`, message: "Regex grader requires a pattern" });
      else {
        try {
          new RegExp(pattern);
        } catch (error) {
          issues.push({ path: `${base}.grader.value`, message: `Invalid regular expression: ${error instanceof Error ? error.message : String(error)}` });
        }
      }
    }
    for (const [extraIndex, extra] of (entry.extraGraders ?? []).entries()) {
      if (extra.type === "text" && extra.op === "contains") {
        const value = typeof extra.value === "string" || Array.isArray(extra.value) ? extra.value : "";
        if (!value || (Array.isArray(value) && value.length === 0)) {
          issues.push({ path: `${base}.extraGraders[${extraIndex}]`, message: "Text assertion requires a value" });
        }
      }
    }
  });
  return issues;
}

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
    let parsed: { ok: true; value: JsonObject } | { ok: false; error: string };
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
    const wrapped = body.suite && typeof body.suite === "object" && !Array.isArray(body.suite) ? (body.suite as JsonObject) : body;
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

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Catalog</span>
          <h1>Suites</h1>
          <p className="muted">
            {mode === "direct"
              ? "Author multi-turn test cases, bind text assertions and graders, validate with the shared plan compiler, and publish revisions to suite files on your server."
              : "Author single-turn test cases, bind deterministic text graders, validate with the shared plan compiler, and publish revisions. Every run pins the version it evaluated."}
          </p>
        </div>
        <div className="page-actions">
          <Button type="button" variant="outline" onClick={() => setImportOpen(true)} disabled={!canEdit}>
            Import
          </Button>
          {canEdit ? (
            <Button asChild>
              <Link to={`${base}/new`}>New suite</Link>
            </Button>
          ) : null}
        </div>
      </header>
      <CapabilityBanner />
      <ErrorBanner error={query.error} onRetry={query.reload} />
      {query.loading && !query.data ? (
        <Loading />
      ) : (query.data?.length ?? 0) === 0 ? (
        <EmptyState title="No suites yet">
          {mode === "direct"
            ? "Add a suite file under suites/ on the server, import a portable suite JSON, or create one here."
            : "Create a suite with your first test case or import a portable suite JSON."}
        </EmptyState>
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
                  {suite.cases.length || suite.caseCount || 0} case{(suite.cases.length || suite.caseCount || 0) === 1 ? "" : "s"}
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
    </div>
  );
}

/* --------------------------------------------------------------- editor */

function CaseEditor({
  item,
  index,
  readOnly,
  canMultiTurn,
  onChange,
  onRemove,
  onDuplicate,
}: {
  item: WorkflowSuiteCase;
  index: number;
  readOnly: boolean;
  canMultiTurn: boolean;
  onChange: (next: WorkflowSuiteCase) => void;
  onRemove: () => void;
  onDuplicate: () => void;
}) {
  const [assertionText, setAssertionText] = useState("");
  const turns = item.turns.length > 0 ? item.turns : [""];
  const [turnIndex, setTurnIndex] = useState(0);
  useEffect(() => {
    if (turnIndex >= turns.length) setTurnIndex(Math.max(0, turns.length - 1));
  }, [turnIndex, turns.length]);
  const activeTurn = Math.min(turnIndex, turns.length - 1);
  const grader = item.grader ?? { type: "equals", ignoreCase: true };
  const editable = item.primaryGraderEditable !== false;
  const extraGraders = item.extraGraders ?? [];
  const textAssertions = extraGraders
    .map((graderSpec, position) => ({ graderSpec, position }))
    .filter(({ graderSpec }) => graderSpec.type === "text" && graderSpec.op === "contains");
  const otherGraders = extraGraders.filter((graderSpec) => !(graderSpec.type === "text" && graderSpec.op === "contains"));

  const setTurn = (value: string) => {
    const nextTurns = [...turns];
    nextTurns[activeTurn] = value;
    onChange({ ...item, turns: nextTurns });
  };

  const addTurn = () => {
    if (turns.length >= 4) return;
    onChange({ ...item, turns: [...turns, ""] });
    setTurnIndex(turns.length);
  };

  const removeTurn = () => {
    if (turns.length <= 1) return;
    const nextTurns = turns.filter((_, position) => position !== activeTurn);
    onChange({ ...item, turns: nextTurns.length > 0 ? nextTurns : [""] });
    setTurnIndex(Math.max(0, activeTurn - 1));
  };

  const addAssertion = () => {
    const value = assertionText.trim();
    if (!value) return;
    onChange({
      ...item,
      extraGraders: [...extraGraders, { type: "text", op: "contains", value, caseSensitive: false }],
    });
    setAssertionText("");
  };

  const removeAssertion = (position: number) => {
    onChange({
      ...item,
      extraGraders: extraGraders.filter((_, idx) => idx !== position),
    });
  };

  return (
    <article className="case-editor">
      <header className="case-editor-head">
        <strong>Case {index + 1}</strong>
        {!readOnly ? (
          <div className="toolbar">
            <Button type="button" variant="ghost" size="sm" onClick={onDuplicate}>
              Duplicate case
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={onRemove}>
              Delete case
            </Button>
          </div>
        ) : null}
      </header>
      <div className="field-row">
        <div className="field">
          <Label htmlFor={`suite-case-id-${index}`}>Case id</Label>
          <Input
            id={`suite-case-id-${index}`}
            type="text"
            value={item.id}
            disabled={readOnly}
            onChange={(event) => onChange({ ...item, id: event.target.value })}
          />
        </div>
        <div className="field">
          <Label htmlFor={`suite-case-title-${index}`}>Test case title</Label>
          <Input
            id={`suite-case-title-${index}`}
            type="text"
            value={item.title}
            disabled={readOnly}
            onChange={(event) => onChange({ ...item, title: event.target.value })}
          />
        </div>
      </div>

      <div className="suite-turns">
        <Tabs value={String(activeTurn)} onValueChange={(value) => setTurnIndex(Number(value))}>
          <div className="toolbar">
            <TabsList aria-label="Case turns">
              {turns.map((_, position) => (
                <TabsTrigger key={position} value={String(position)}>
                  Turn {position + 1}
                </TabsTrigger>
              ))}
            </TabsList>
            {canMultiTurn && !readOnly ? (
              <Button type="button" variant="outline" size="sm" onClick={addTurn} disabled={turns.length >= 4}>
                Add turn
              </Button>
            ) : null}
            {canMultiTurn && turns.length > 1 && !readOnly ? (
              <Button type="button" variant="ghost" size="sm" onClick={removeTurn}>
                Remove turn
              </Button>
            ) : null}
            <span className="muted small">
              {canMultiTurn
                ? `${turns.length} turn${turns.length === 1 ? "" : "s"} · up to 4 user messages`
                : "Single-turn hosted case · connect to a direct server for multi-turn conversations"}
            </span>
          </div>
          <TabsContent value={String(activeTurn)}>
            <div className="field">
              <Label htmlFor={`suite-turn-message-${index}`}>User message · turn {activeTurn + 1}</Label>
              <Textarea
                id={`suite-turn-message-${index}`}
                rows={3}
                value={turns[activeTurn] ?? ""}
                disabled={readOnly}
                onChange={(event) => setTurn(event.target.value)}
                placeholder="Write the user message for this turn…"
              />
            </div>
          </TabsContent>
        </Tabs>
      </div>

      <div className="field-row field-row-grader">
        <div className="field">
          <Label htmlFor={`suite-case-expected-${index}`}>Expected reply / reference</Label>
          <Textarea
            id={`suite-case-expected-${index}`}
            rows={2}
            value={item.expected}
            disabled={readOnly || !editable}
            onChange={(event) => onChange({ ...item, expected: event.target.value })}
          />
        </div>
        {editable ? (
          <div className="field">
            <Label htmlFor={`suite-grader-binding-${index}`}>Grader binding</Label>
            <Select
              value={grader.type}
              disabled={readOnly}
              onValueChange={(value) => {
                const type = value as Grader["type"];
                onChange({
                  ...item,
                  grader:
                    type === "equals"
                      ? { type, ignoreCase: true }
                      : {
                          type,
                          value: type === "contains" ? item.expected : "",
                          ...(type === "regex" ? { ignoreCase: false } : {}),
                        },
                });
              }}
            >
              <SelectTrigger id={`suite-grader-binding-${index}`} aria-label="Grader binding" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="equals">Exact match (equals)</SelectItem>
                <SelectItem value="contains">Contains substring</SelectItem>
                <SelectItem value="regex">Matches regular expression</SelectItem>
              </SelectContent>
            </Select>
          </div>
        ) : (
          <div className="field">
            <span>Grader binding</span>
            <Notice tone="info">
              This task only has non-text graders; they are preserved verbatim.{" "}
              {!readOnly ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onChange({ ...item, primaryGraderEditable: true, grader: { type: "equals", ignoreCase: true } })}
                >
                  Bind a text grader
                </Button>
              ) : null}
            </Notice>
          </div>
        )}
        {editable && grader.type !== "equals" ? (
          <div className="field">
            <Label htmlFor={`suite-grader-value-${index}`}>
              {grader.type === "contains" ? "Required substring" : "Regular expression"}
            </Label>
            <Input
              id={`suite-grader-value-${index}`}
              type="text"
              className="mono"
              value={grader.value ?? ""}
              disabled={readOnly}
              onChange={(event) => onChange({ ...item, grader: { ...grader, value: event.target.value } })}
            />
          </div>
        ) : null}
      </div>
      {editable ? (
        <div className="field-check">
          <Checkbox
            id={`suite-ignore-case-${index}`}
            checked={grader.ignoreCase !== false}
            disabled={readOnly}
            onCheckedChange={(checked) => onChange({ ...item, grader: { ...grader, ignoreCase: checked === true } })}
          />
          <Label htmlFor={`suite-ignore-case-${index}`}>Ignore letter case</Label>
        </div>
      ) : null}

      <div className="assertions-block">
        <h3>Assertions · text contains graders {canMultiTurn ? "(direct suite tasks)" : ""}</h3>
        {textAssertions.length > 0 ? (
          <div className="assert-list">
            {textAssertions.map(({ graderSpec, position }) => (
              <span key={position} className="assert-pill">
                <span>{Array.isArray(graderSpec.value) ? graderSpec.value.map(String).join(", ") : String(graderSpec.value ?? "")}</span>
                {!readOnly ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => removeAssertion(position)}
                    aria-label="Remove assertion"
                  >
                    ✕
                  </Button>
                ) : null}
              </span>
            ))}
          </div>
        ) : (
          <span className="muted small">
            {canMultiTurn ? "No extra text assertions yet — add one or rely on the primary grader." : "Hosted cases bind one deterministic text grader; additional assertions are available on direct servers."}
          </span>
        )}
        {canMultiTurn && !readOnly ? (
          <div className="toolbar">
            <Input
              type="text"
              aria-label="Text assertion"
              placeholder="Add a text assertion, e.g. output contains 30 days"
              value={assertionText}
              onChange={(event) => setAssertionText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  addAssertion();
                }
              }}
            />
            <Button type="button" variant="outline" size="sm" onClick={addAssertion}>
              Add assertion
            </Button>
          </div>
        ) : null}
        {otherGraders.length > 0 ? (
          <div className="toolbar">
            <span className="muted small">Preserved non-text / advanced graders:</span>
            {otherGraders.map((graderSpec, position) => (
              <span key={position} className="chip">
                {String(graderSpec.type ?? "grader")}
                {graderSpec.op ? `:${String(graderSpec.op)}` : ""}
              </span>
            ))}
            <span className="muted small">Edit suite JSON or use the CLI for advanced grader options.</span>
          </div>
        ) : null}
      </div>
    </article>
  );
}

function ValidationPanel({
  draft,
  canMultiTurn,
  preview,
  previewError,
  localIssues,
  showAll,
}: {
  draft: DraftSuite;
  canMultiTurn: boolean;
  preview: SuitePreviewResult | null;
  previewError: unknown;
  localIssues: LocalIssue[];
  showAll: boolean;
}) {
  const selectedIssues = showAll ? localIssues : [];
  const turns = draft.cases.reduce((total, entry) => total + entry.turns.length, 0);
  const serverOk = preview ? preview.ok && preview.issues.length === 0 : null;
  const checks = [
    {
      ok: Boolean(draft.name.trim()) && draft.cases.length > 0,
      label: "Suite schema valid",
      sub: `${draft.cases.length} test case${draft.cases.length === 1 ? "" : "s"} · ${turns} turn${turns === 1 ? "" : "s"}`,
    },
    {
      ok: draft.cases.every((entry) => entry.id.trim() && entry.title.trim() && entry.turns.length > 0 && entry.turns.every((turn) => turn.trim())),
      label: "Every case complete",
      sub: "Each case needs an id, title and non-empty user prompt(s)",
    },
    {
      ok: draft.cases.every((entry) => entry.primaryGraderEditable === false ? Boolean(entry.extraGraders?.length) : true),
      label: "Grader binding present",
      sub: canMultiTurn ? "Primary text grader plus any preserved assertions/graders" : "Each hosted case binds one deterministic text grader",
    },
    {
      ok: serverOk === true,
      label: "Shared plan compiler",
      sub: preview
        ? preview.ok
          ? `Validation passed · ${preview.trialIds.length} planned trial${preview.trialIds.length === 1 ? "" : "s"} · ${preview.warnings.length} warning${preview.warnings.length === 1 ? "" : "s"}`
          : `Validation failed · ${preview.blockers.length} blocker${preview.blockers.length === 1 ? "" : "s"}`
        : previewError
          ? `Validation failed: ${graveInterruption(previewError).message}`
          : "Not validated yet — click Validate to compile with the shared canonical engine",
    },
    {
      ok: true,
      label: "Digest",
      sub: preview?.suiteHash ? preview.suiteHash.slice(0, 16) : "Not validated yet",
    },
  ];

  return (
    <div className="stack">
      <div className="validation-list">
        {checks.map((check) => (
          <div key={check.label} className={`validation-row ${check.ok ? "ok" : "bad"}`}>
            <span aria-hidden="true">{check.ok ? "✓" : "✕"}</span>
            <span>
              <strong>{check.label}</strong>
              <span className="muted small"> {check.sub}</span>
            </span>
          </div>
        ))}
      </div>
      {selectedIssues.length > 0 ? (
        <Notice tone="error">
          <strong>Fix these issues before publishing:</strong>
          <ul className="simple-list">
            {selectedIssues.map((issue, index) => (
              <li key={index}>
                <code>{issue.path}</code> — {issue.message}
              </li>
            ))}
          </ul>
        </Notice>
      ) : null}
      {previewError ? <ErrorBanner error={previewError} /> : null}
      {preview && preview.issues.length > 0 ? (
        <Notice tone="error">
          <strong>Server validation issues:</strong>
          <ul className="simple-list">
            {preview.issues.map((issue, index) => (
              <li key={index}>
                {issue.path ? <code>{issue.path}</code> : null} {issue.message}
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
    </div>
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
}: {
  revisions: WorkflowSuiteRevision[];
  loading: boolean;
  error: unknown;
  canRevert: boolean;
  onRevert: (revision: WorkflowSuiteRevision) => void;
  onRetry: () => void;
  busy: boolean;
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
                    ? `recorded run${revision.runCount && revision.runCount > 1 ? `s (${revision.runCount})` : ""}`
                    : (revision.action ?? "revision").replaceAll("_", " ")}
                </span>
                <div className="muted small">
                  {formatDate(revision.createdAt)}
                  {revision.restoredFromVersion !== undefined ? ` · restored from v${revision.restoredFromVersion}` : ""}
                  {revision.lastRunAt ? ` · last run ${formatDate(revision.lastRunAt)}` : ""}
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
      {!canRevert ? (
        <p className="muted small">
          Direct server revisions are derived from recorded runs and do not store suite snapshots. Use Export and Import to restore an
          earlier definition.
        </p>
      ) : null}
    </section>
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
  const [showAllIssues, setShowAllIssues] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmPublish, setConfirmPublish] = useState<SuitePreviewResult | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [revertTarget, setRevertTarget] = useState<WorkflowSuiteRevision | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [staleConflict, setStaleConflict] = useState(false);

  useEffect(() => {
    setDraft(isNew ? emptyDraft() : draftFromSuite(suite!));
    setPreview(null);
    setPreviewError(null);
    setShowAllIssues(false);
    setStaleConflict(false);
    setSelectedIndex(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suiteKey]);

  const dirty = JSON.stringify(draft) !== initialSnapshot;
  useDirtyFlag(dirty && canEdit && !isNew);

  const activeIndex = Math.min(selectedIndex, Math.max(0, draft.cases.length - 1));
  const activeCase = draft.cases[activeIndex] ?? null;
  const localIssues = useMemo(() => localSuiteIssues(draft, canMultiTurn), [draft, canMultiTurn]);

  const updateDraft = (updater: (current: DraftSuite) => DraftSuite) => {
    setDraft((current) => updater(current));
    setPreview(null);
    setPreviewError(null);
    setShowAllIssues(false);
    setError(null);
    setNotice(null);
    setStaleConflict(false);
  };

  const updateCase = (next: WorkflowSuiteCase) => {
    updateDraft((current) => ({
      ...current,
      cases: current.cases.map((entry, index) => (index === activeIndex ? next : entry)),
    }));
  };

  const addCase = () => {
    const next = blankCase(draft.cases, `Case ${draft.cases.length + 1}`);
    updateDraft((current) => ({ ...current, cases: [...current.cases, next] }));
    setSelectedIndex(draft.cases.length);
  };

  const duplicateCase = () => {
    if (!activeCase) return;
    const copy = cloneCase(activeCase);
    let id = `${copy.id}-copy`;
    let counter = 2;
    while (draft.cases.some((entry) => entry.id === id)) id = `${copy.id}-copy-${counter++}`;
    copy.id = id;
    copy.title = `${copy.title || "Case"} copy`;
    updateDraft((current) => ({ ...current, cases: [...current.cases, copy] }));
    setSelectedIndex(draft.cases.length);
  };

  const removeCase = () => {
    if (draft.cases.length <= 1) {
      setError(new Error("A suite needs at least one case."));
      return;
    }
    const next = draft.cases.filter((_, index) => index !== activeIndex);
    updateDraft((current) => ({ ...current, cases: current.cases.filter((_, index) => index !== activeIndex) }));
    setSelectedIndex(Math.max(0, Math.min(activeIndex, next.length - 1)));
  };

  const currentInput = () => suiteInputFromDraft(draft, isNew ? undefined : suite?.id, mode);

  const validate = async () => {
    setBusy("validate");
    setPreviewError(null);
    setError(null);
    setNotice(null);
    try {
      const result = await client.previewSuite(currentInput());
      setPreview(result);
      if (!result.ok || result.issues.length > 0 || result.blockers.length > 0) {
        setShowAllIssues(true);
      }
      return result;
    } catch (caught) {
      setPreviewError(caught);
      return null;
    } finally {
      setBusy(null);
    }
  };

  const beginPublish = async () => {
    setNotice(null);
    setError(null);
    setStaleConflict(false);
    if (localIssues.length > 0) {
      setShowAllIssues(true);
      setNotice(null);
      return;
    }
    if (!isNew && mode === "direct" && !suite?.hash) {
      setError(new Error("Suite hash is missing. Reload the suite before publishing so stale-edit protection can verify the file."));
      return;
    }
    setBusy("validate");
    try {
      const result = await client.previewSuite(currentInput());
      setPreview(result);
      if (!result.ok || result.blockers.length > 0 || result.issues.length > 0) {
        setShowAllIssues(true);
        return;
      }
      setConfirmPublish(result);
    } catch (caught) {
      setPreviewError(caught);
      setShowAllIssues(true);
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
        setShowAllIssues(false);
        onCreated(result.id);
        return;
      }
      if (!suite) return;
      const result = await client.updateSuite(suite.id, input, {
        ...(typeof suite.version === "number" ? { expectedVersion: suite.version } : {}),
        ...(suite.hash ? { expectedHash: suite.hash } : {}),
      });
      setConfirmPublish(null);
      setShowAllIssues(false);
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
      setNotice(`Restored revision ${revertTarget.version !== undefined ? `v${String(revertTarget.version)}` : revertTarget.id.slice(0, 12)}. Earlier runs and evidence stay intact.`);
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
    const canonical = workflowSuiteToCanonical({
      ...suite,
      name: draft.name,
      description: draft.description,
      ...(draft.suiteKind ? { suiteKind: draft.suiteKind } : {}),
      ...(draft.tags?.length ? { tags: draft.tags } : {}),
      ...(draft.raw ? { raw: draft.raw } : {}),
      cases: draft.cases,
    });
    downloadTextFile(`${suite.id}.json`, `${JSON.stringify(canonical, null, 2)}\n`);
  };

  const discardEdits = () => {
    setDraft(isNew ? emptyDraft() : draftFromSuite(suite!));
    setPreview(null);
    setPreviewError(null);
    setShowAllIssues(false);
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
    <div className="stack">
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
              setShowAllIssues(false);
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

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>{isNew ? "New suite" : "Edit suite"}</h2>
            <span className="muted small">
              {isNew
                ? "Draft validation and publish confirmation run before anything is written."
                : `Suite id ${suite?.id ?? draft.id}${dirty ? " · Unsaved draft" : " · Saved"}`}
            </span>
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

        <div className="form-stack">
          <div className="field-row">
            {isNew && mode === "direct" ? (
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
                <small>Used as the suite id and file name on the direct server.</small>
              </div>
            ) : null}
            <div className="field">
              <Label htmlFor="suite-name">Suite name</Label>
              <Input
                id="suite-name"
                type="text"
                value={draft.name}
                disabled={!canEdit}
                onChange={(event) => updateDraft((current) => ({ ...current, name: event.target.value }))}
                placeholder="Refund policy replies"
                maxLength={120}
              />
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

          {client.capabilities.suiteMultiTurn ? (
            <Notice tone="info">
              Direct suite tasks keep their canonical <code>suiteKind</code> ({suite?.suiteKind ?? draft.suiteKind ?? "capability"}) and any
              non-text graders exactly as stored. Pages save through the server stale-edit hash check.
            </Notice>
          ) : (
            <Notice tone="info">
              Managed hosted workspaces run single-turn text-graded cases through the canonical engine. Use a direct self-hosted server
              for multi-turn conversations and advanced grader types.
            </Notice>
          )}

          <div className="suite-editor-grid">
            <div className="suite-case-nav">
              <div className="panel-head">
                <h3>Test cases</h3>
                <span className="muted small">{draft.cases.length}</span>
              </div>
              <div className="case-list">
                {draft.cases.map((entry, index) => {
                  const hasGrader = entry.primaryGraderEditable === false ? Boolean(entry.extraGraders?.length) : true;
                  return (
                    <Button
                      key={`${entry.id}:${index}`}
                      type="button"
                      variant="ghost"
                      className={`suite-case-button ${index === activeIndex ? "active" : ""}`}
                      onClick={() => setSelectedIndex(index)}
                    >
                      <span className="mono small">{String(index + 1).padStart(2, "0")}</span>
                      <span className="suite-case-button-main">
                        <strong>{entry.title || "Untitled case"}</strong>
                        <span className="muted small">
                          {entry.turns.length} turn{entry.turns.length === 1 ? "" : "s"} ·{" "}
                          {(entry.primaryGraderEditable === false ? 0 : 1) + (entry.extraGraders?.length ?? 0)} grader
                          {(entry.primaryGraderEditable === false ? 0 : 1) + (entry.extraGraders?.length ?? 0) === 1 ? "" : "s"}
                        </span>
                      </span>
                      <span className={`dot-status ${hasGrader ? "good" : "warn"}`} aria-label={hasGrader ? "Grader present" : "Missing grader"} />
                    </Button>
                  );
                })}
              </div>
              {canEdit ? (
                <Button type="button" variant="outline" size="sm" onClick={addCase}>
                  Add case
                </Button>
              ) : null}
              {!isNew && suite ? (
                <div className="muted small">
                  <div>File / path</div>
                  <code>{suite.path ?? suite.id}</code>
                  <div>Kind: {suite.suiteKind ?? "hosted"}</div>
                  {suite.hash ? (
                    <>
                      <div>Digest</div>
                      <code title={suite.hash}>{suite.hash.slice(0, 16)}</code>
                    </>
                  ) : null}
                </div>
              ) : null}
            </div>
            <div className="suite-case-pane">
              {activeCase ? (
                <CaseEditor
                  key={`${activeIndex}:${activeCase.id}`}
                  item={activeCase}
                  index={activeIndex}
                  readOnly={!canEdit}
                  canMultiTurn={canMultiTurn}
                  onChange={updateCase}
                  onRemove={removeCase}
                  onDuplicate={duplicateCase}
                />
              ) : (
                <EmptyState title="No case selected">Add a case to start editing.</EmptyState>
              )}
            </div>
          </div>
        </div>
      </section>

      <div className="grid2">
        <section className="panel">
          <div className="panel-head">
            <h2>Validation</h2>
            <span className="muted small">Shared canonical plan compiler</span>
          </div>
          <ValidationPanel
            draft={draft}
            canMultiTurn={canMultiTurn}
            preview={preview}
            previewError={previewError}
            localIssues={localIssues}
            showAll={showAllIssues}
          />
        </section>
        {isNew ? (
          <section className="panel">
            <div className="panel-head">
              <h2>Publish summary</h2>
            </div>
            <dl className="meta-grid">
              <div>
                <dt>Cases</dt>
                <dd>{draft.cases.length}</dd>
              </div>
              <div>
                <dt>Turns</dt>
                <dd>{totalTurns}</dd>
              </div>
              <div>
                <dt>Grader bindings</dt>
                <dd>{graderTypes.length > 0 ? graderTypes.join(", ") : "none"}</dd>
              </div>
              <div>
                <dt>Mode</dt>
                <dd>{mode === "direct" ? "Direct server file" : "Managed workspace revision"}</dd>
              </div>
            </dl>
          </section>
        ) : (
          <RevisionsPanel
            revisions={revisions}
            loading={revisionsLoading}
            error={revisionsError}
            canRevert={client.capabilities.suiteRevert && canEdit}
            onRevert={(revision) => setRevertTarget(revision)}
            onRetry={onReloadRevisions}
            busy={busy !== null}
          />
        )}
      </div>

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
              ? mode === "direct"
                ? "Write this validated suite to a file on your direct server."
                : "Create this validated suite in the managed workspace."
              : mode === "direct"
                ? "Write the current draft to the suite file on the direct server with a stale-edit hash check. Existing runs keep their recorded suite hash."
                : "Publish this validated draft as a new suite revision. Existing runs keep the pinned snapshot they evaluated."}
          </p>
          <dl className="meta-grid">
            <div>
              <dt>Suite</dt>
              <dd>{draft.name || "(unnamed)"}</dd>
            </div>
            <div>
              <dt>Cases / turns</dt>
              <dd>
                {draft.cases.length} / {totalTurns}
              </dd>
            </div>
            <div>
              <dt>Grader types</dt>
              <dd>{graderTypes.join(", ") || "none"}</dd>
            </div>
            <div>
              <dt>Current digest</dt>
              <dd>
                <code>{confirmPublish.suiteHash ? confirmPublish.suiteHash.slice(0, 16) : "—"}</code>
              </dd>
            </div>
          </dl>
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
          Existing runs keep their pinned snapshot. This permanently removes the current suite definition.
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
            as the current definition of <strong>{suite.name}</strong>. A new revision record and audit event are written; earlier runs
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
        <span className="muted small">Submit a run pinned to the saved suite revision</span>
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
            <p className="muted">Define cases, prompts, assertions and grader bindings, then validate before publishing.</p>
          </div>
        </header>
        <SuiteEditor
          isNew
          suite={null}
          revisions={[]}
          revisionsLoading={false}
          revisionsError={null}
          onReload={() => undefined}
          onReloadRevisions={() => undefined}
          onCreated={(id) => navigate(`${base}/${id}`)}
          onDeleted={() => navigate(base)}
        />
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
            {suite.cases.length} case{suite.cases.length === 1 ? "" : "s"} · {suite.suiteKind ?? (mode === "direct" ? "direct suite" : "hosted suite")}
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
