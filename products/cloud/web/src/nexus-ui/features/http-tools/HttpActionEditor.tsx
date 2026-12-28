"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Field, TextField } from "@kasitek-labs/ui/fields";
import { Icon } from "@kasitek-labs/ui/icons";
import { Input } from "@kasitek-labs/ui/input";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { errorMessage, isApiError } from "../../api";
import { cx } from "../../primitives";
import {
  CONTEXT_FIELDS,
  HTTP_INPUT_TYPES,
  HTTP_METHODS,
  HTTP_RISK_OPTIONS,
  buildCreateToolPayload,
  buildNewVersionPayload,
  defaultRiskForMethod,
  draftFromSimpleActionForm,
  draftPreferredInitialMode,
  effectiveRiskForForm,
  emptyInputRow,
  emptyResponseFieldRow,
  emptySimpleActionForm,
  emptyValueRow,
  isWriteRisk,
  parseActionDraftText,
  serializeActionDraft,
  simpleActionFormFromDraft,
  validateSimpleActionForm,
  type SimpleActionForm,
  type SimpleInputRow,
  type SimpleValueRow,
  type ValueSourceKind,
} from "./actionHelpers";
import {
  CONTEXT_FIELD_LABELS,
  connectionAuthSummary,
  redactSensitiveText,
} from "./connectionHelpers";
import {
  HttpConnectionEditor,
  type ConnectionEditorSubmit,
} from "./HttpConnectionEditor";
import type { HttpToolsApi } from "./api";
import type {
  HttpActionDraft,
  HttpActionFieldType,
  HttpActionMethod,
  HttpActionValidationIssue,
  HttpActionValidateResponse,
  HttpConnectionView,
  HttpContextField,
  HttpToolRisk,
  SecretRefProvider,
  SecretRefView,
} from "./types";

const PATH_IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const UNSAFE_PATH_NAMES = new Set(["__proto__", "prototype", "constructor"]);

function pathTemplatePathPart(pathTemplate: string): string {
  let rest = pathTemplate;
  const schemeIndex = rest.indexOf("://");
  if (schemeIndex !== -1) {
    const pathStart = rest.indexOf("/", schemeIndex + 3);
    if (pathStart === -1) return "";
    rest = rest.slice(pathStart);
  }
  const hashIndex = rest.indexOf("#");
  if (hashIndex !== -1) rest = rest.slice(0, hashIndex);
  const queryIndex = rest.indexOf("?");
  if (queryIndex !== -1) rest = rest.slice(0, queryIndex);
  return rest;
}

export function extractPathPlaceholders(pathTemplate: string): string[] {
  const pathPart = pathTemplatePathPart(pathTemplate);
  const placeholders: string[] = [];
  const seen = new Set<string>();
  let index = 0;
  while (index < pathPart.length) {
    const char = pathPart[index];
    if (char !== "{") {
      index += 1;
      continue;
    }
    const closeIndex = pathPart.indexOf("}", index + 1);
    if (closeIndex === -1) break;
    const name = pathPart.slice(index + 1, closeIndex);
    if (
      name &&
      !name.includes("{") &&
      PATH_IDENTIFIER_RE.test(name) &&
      !UNSAFE_PATH_NAMES.has(name) &&
      !seen.has(name)
    ) {
      seen.add(name);
      placeholders.push(name);
    }
    index = closeIndex + 1;
  }
  return placeholders;
}

export function inferPathInputRows(
  inputs: SimpleInputRow[],
  pathTemplate: string,
  excludedNames?: ReadonlySet<string>,
): SimpleInputRow[] {
  const existing = new Set(
    inputs.map((row) => row.name.trim()).filter((name) => name.length > 0),
  );
  const additions: SimpleInputRow[] = [];
  for (const placeholder of extractPathPlaceholders(pathTemplate)) {
    if (existing.has(placeholder) || excludedNames?.has(placeholder)) continue;
    existing.add(placeholder);
    additions.push(emptyInputRow({ name: placeholder, type: "string", required: true }));
  }
  return additions.length === 0 ? inputs : [...inputs, ...additions];
}

function initialSimpleActionForm(initialDraft?: HttpActionDraft | null): SimpleActionForm {
  const form = initialDraft
    ? simpleActionFormFromDraft(initialDraft)
    : emptySimpleActionForm();
  return {
    ...form,
    inputs: inferPathInputRows(form.inputs, form.pathTemplate),
  };
}

export interface EditingToolRef {
  id: string;
  name: string;
  version?: number | null;
}

export interface HttpActionEditorProps {
  api: HttpToolsApi;
  connections: import("./types").HttpConnectionView[];
  canManage: boolean;
  initialDraft?: HttpActionDraft | null;
  editingTool?: EditingToolRef | null;
  initialMode?: "simple" | "advanced";
  sourceLabel?: string | null;
  pushToast: (message: string, tone?: "success" | "info" | "danger") => void;
  onChanged: () => void | Promise<void>;
  onSaved?: (tool: { id: string; name: string; version: number }) => void;
  onAssign?: (tool: { id: string; name: string; version: number | null }) => void;
  onClose?: () => void;
  onTestDraft?: (draft: HttpActionDraft) => void;
  onConnectionCreated?: (connection: HttpConnectionView) => void | Promise<void>;
}

function MappingRowsEditor({
  title,
  hint,
  keyLabel,
  keyPlaceholder,
  rows,
  error,
  disabled,
  allowDots,
  onChange,
}: {
  title: string;
  hint: string;
  keyLabel: string;
  keyPlaceholder: string;
  rows: SimpleValueRow[];
  error?: string;
  disabled: boolean;
  allowDots?: boolean;
  onChange: (rows: SimpleValueRow[]) => void;
}) {
  const updateRow = (id: string, patch: Partial<SimpleValueRow>) =>
    onChange(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  const addRow = () => onChange([...rows, emptyValueRow({ key: "", source: "input" })]);
  const removeRow = (id: string) => onChange(rows.filter((row) => row.id !== id));
  return (
    <div className="http-tools-mapping-section">
      <div className="http-tools-section-head">
        <div>
          <div className="http-tools-section-title">{title}</div>
          <div className="http-tools-hint">{hint}</div>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={addRow}
        >
          <Icon name="Plus" size={13} /> Add
        </Button>
      </div>
      {error ? (
        <div role="alert" className="http-tools-field-error">
          {error}
        </div>
      ) : null}
      {rows.length === 0 ? (
        <div className="http-tools-mapping-empty">No mappings yet.</div>
      ) : (
        <div className="http-tools-row-list">
          {rows.map((row) => (
            <div className="http-tools-row-card" key={row.id}>
              <div className="http-tools-mapping-grid">
                <Field label={keyLabel} className="http-tools-field">
                  <Input
                    value={row.key}
                    disabled={disabled}
                    placeholder={keyPlaceholder}
                    aria-label={`${title} key`}
                    onChange={(event) => updateRow(row.id, { key: event.target.value })}
                  />
                </Field>
                <Field label="Value source" className="http-tools-field">
                  <select
                    className="http-tools-select"
                    value={row.source}
                    disabled={disabled}
                    aria-label={`${title} value source`}
                    onChange={(event) =>
                      updateRow(row.id, { source: event.target.value as ValueSourceKind })
                    }
                  >
                    <option value="input">Input</option>
                    <option value="fixed">Fixed value</option>
                    <option value="context">Context</option>
                  </select>
                </Field>
                {row.source === "input" ? (
                  <Field label="Input name" className="http-tools-field">
                    <Input
                      value={row.input}
                      list="http-tools-input-names"
                      disabled={disabled}
                      placeholder="id"
                      aria-label={`${title} input`}
                      onChange={(event) => updateRow(row.id, { input: event.target.value })}
                    />
                  </Field>
                ) : row.source === "fixed" ? (
                  <Field label="Fixed value" className="http-tools-field">
                    <Input
                      value={row.fixed}
                      disabled={disabled}
                      placeholder={allowDots ? "value or JSON" : "value"}
                      aria-label={`${title} fixed value`}
                      onChange={(event) => updateRow(row.id, { fixed: event.target.value })}
                    />
                  </Field>
                ) : (
                  <Field label="Context field" className="http-tools-field">
                    <select
                      className="http-tools-select"
                      value={row.context}
                      disabled={disabled}
                      aria-label={`${title} context field`}
                      onChange={(event) =>
                        updateRow(row.id, { context: event.target.value as HttpContextField })
                      }
                    >
                      {CONTEXT_FIELDS.map((field) => (
                        <option key={field} value={field}>
                          {CONTEXT_FIELD_LABELS[field] ?? field}
                        </option>
                      ))}
                    </select>
                  </Field>
                )}
              </div>
              <div className="http-tools-row-actions">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={disabled}
                  onClick={() => removeRow(row.id)}
                >
                  <Icon name="Trash2" size={13} /> Remove
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
      {allowDots ? (
        <div className="http-tools-hint">
          Use dot paths for nested JSON, e.g. <span className="mono">customer.email</span>.
        </div>
      ) : null}
    </div>
  );
}

function ValidationIssues({ issues }: { issues: HttpActionValidationIssue[] }) {
  if (issues.length === 0) return null;
  return (
    <ul className="http-tools-error-list">
      {issues.map((issue, index) => (
        <li key={`${issue.fieldPath}-${issue.code}-${index}`}>
          <span className="mono">{issue.fieldPath || "httpAction"}</span>{" "}
          <span className="http-tools-chip is-muted">{issue.code}</span> {issue.message}
        </li>
      ))}
    </ul>
  );
}

export function HttpActionEditor({
  api,
  connections,
  canManage,
  initialDraft,
  editingTool,
  initialMode,
  sourceLabel,
  pushToast,
  onChanged,
  onSaved,
  onAssign,
  onClose,
  onTestDraft,
  onConnectionCreated,
}: HttpActionEditorProps) {
  const [form, setForm] = useState<SimpleActionForm>(() =>
    initialSimpleActionForm(initialDraft),
  );
  const knownPathPlaceholdersRef = useRef<Set<string>>(
    new Set(extractPathPlaceholders(initialDraft?.httpAction.pathTemplate ?? "/")),
  );
  const [mode, setMode] = useState<"simple" | "advanced">(() =>
    initialMode ??
    (initialDraft ? draftPreferredInitialMode(initialDraft) : "simple"),
  );
  const [advancedText, setAdvancedText] = useState(() =>
    initialDraft
      ? serializeActionDraft(initialDraft)
      : serializeActionDraft(draftFromSimpleActionForm(emptySimpleActionForm())),
  );
  const [advancedError, setAdvancedError] = useState<string | null>(null);
  const [clientErrors, setClientErrors] = useState<Record<string, string>>({});
  const [serverValidation, setServerValidation] = useState<HttpActionValidateResponse | null>(
    null,
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [saveErrorIssues, setSaveErrorIssues] = useState<HttpActionValidationIssue[]>([]);
  const [busy, setBusy] = useState<"validate" | "save" | null>(null);
  const [dirty, setDirty] = useState(false);
  const [localSavedTool, setLocalSavedTool] = useState<EditingToolRef | null>(null);
  const [localConnections, setLocalConnections] = useState<HttpConnectionView[]>([]);
  const [connectionModalOpen, setConnectionModalOpen] = useState(false);
  const [connectionModalKey, setConnectionModalKey] = useState(0);
  const [connectionBusy, setConnectionBusy] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [secretRefs, setSecretRefs] = useState<SecretRefView[]>([]);
  const [secretRefsLoaded, setSecretRefsLoaded] = useState(false);
  const [secretRefsLoading, setSecretRefsLoading] = useState(false);
  const [secretRefsError, setSecretRefsError] = useState<string | null>(null);
  const [secretModalOpen, setSecretModalOpen] = useState(false);
  const [secretName, setSecretName] = useState("");
  const [secretProvider, setSecretProvider] = useState<SecretRefProvider>("env");
  const [secretReference, setSecretReference] = useState("");
  const [secretCreateBusy, setSecretCreateBusy] = useState(false);
  const [secretCreateError, setSecretCreateError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const propIds = new Set(connections.map((connection) => connection.id));
    setLocalConnections((current) => {
      const next = current.filter((connection) => !propIds.has(connection.id));
      return next.length === current.length ? current : next;
    });
  }, [connections]);

  const effectiveTool = localSavedTool ?? editingTool;
  const disabled = !canManage || busy !== null;
  const riskForForm = effectiveRiskForForm(form);
  const write = isWriteRisk(riskForForm);
  const availableConnections: HttpConnectionView[] = [];
  const seenConnectionIds = new Set<string>();
  for (const connection of [...connections, ...localConnections]) {
    if (seenConnectionIds.has(connection.id)) continue;
    seenConnectionIds.add(connection.id);
    availableConnections.push(connection);
  }
  const selectedConnection = availableConnections.find(
    (connection) => connection.id === form.connectionId,
  );
  const selectedSecretRef = secretRefs.find(
    (secretRef) => secretRef.id === form.signingSecretRef,
  );
  const selectedConnectionDisabled =
    selectedConnection != null &&
    (selectedConnection.status === "disabled" ||
      selectedConnection.verificationState === "disabled");

  const updateForm = (patch: Partial<SimpleActionForm>) => {
    setForm((current) => ({ ...current, ...patch }));
    setDirty(true);
    setClientErrors({});
    setActionError(null);
    setSaveErrorIssues([]);
  };

  const updatePathTemplate = (pathTemplate: string) => {
    const previousPlaceholders = knownPathPlaceholdersRef.current;
    knownPathPlaceholdersRef.current = new Set(extractPathPlaceholders(pathTemplate));
    setForm((current) => ({
      ...current,
      pathTemplate,
      inputs: inferPathInputRows(current.inputs, pathTemplate, previousPlaceholders),
    }));
    setDirty(true);
    setClientErrors({});
    setActionError(null);
    setSaveErrorIssues([]);
  };

  const updateMethod = (method: HttpActionMethod) => {
    setForm((current) => ({
      ...current,
      method,
      ...(method === "GET" && current.bodyMode !== "none" ? { bodyMode: "none" } : {}),
    }));
    setDirty(true);
    setClientErrors({});
    setActionError(null);
  };

  const buildDraft = (): {
    ok: boolean;
    draft: HttpActionDraft | null;
    errors: Record<string, string>;
  } => {
    if (mode === "advanced") {
      const parsed = parseActionDraftText(advancedText);
      if (!parsed.ok) {
        setAdvancedError(parsed.error);
        return { ok: false, draft: null, errors: { advanced: parsed.error } };
      }
      setAdvancedError(null);
      const draft = effectiveTool
        ? { ...parsed.draft, name: effectiveTool.name }
        : parsed.draft;
      return { ok: true, draft, errors: {} };
    }
    const errors = validateSimpleActionForm(form);
    setClientErrors(errors);
    const draft = draftFromSimpleActionForm(form);
    if (effectiveTool) draft.name = effectiveTool.name;
    return { ok: Object.keys(errors).length === 0, draft, errors };
  };

  const switchToAdvanced = () => {
    const draft = draftFromSimpleActionForm(form);
    if (effectiveTool) draft.name = effectiveTool.name;
    setAdvancedText(serializeActionDraft(draft));
    setAdvancedError(null);
    setClientErrors({});
    setMode("advanced");
  };

  const switchToSimple = () => {
    const parsed = parseActionDraftText(advancedText);
    if (!parsed.ok) {
      setAdvancedError(parsed.error);
      return;
    }
    setAdvancedError(null);
    const nextForm = simpleActionFormFromDraft(parsed.draft);
    knownPathPlaceholdersRef.current = new Set(
      extractPathPlaceholders(nextForm.pathTemplate),
    );
    setForm({
      ...nextForm,
      inputs: inferPathInputRows(nextForm.inputs, nextForm.pathTemplate),
    });
    setClientErrors({});
    setMode("simple");
  };

  const openConnectionModal = () => {
    setConnectionError(null);
    setConnectionModalKey((value) => value + 1);
    setConnectionModalOpen(true);
  };

  const closeConnectionModal = () => {
    if (connectionBusy) return;
    setConnectionModalOpen(false);
    setConnectionError(null);
  };

  const applyCreatedConnection = (connectionId: string) => {
    setForm((current) => ({ ...current, connectionId }));
    setDirty(true);
    setClientErrors((current) => {
      if (!current.connectionId) return current;
      const next = { ...current };
      delete next.connectionId;
      return next;
    });
    setActionError(null);
    setSaveErrorIssues([]);
    if (mode === "advanced") {
      const parsed = parseActionDraftText(advancedText);
      if (parsed.ok) {
        setAdvancedText(serializeActionDraft({ ...parsed.draft, connectionId }));
        setAdvancedError(null);
      }
    }
  };

  const handleCreateConnection = async (
    submit: ConnectionEditorSubmit,
  ): Promise<boolean> => {
    if (!submit.payload) return false;
    setConnectionBusy(true);
    setConnectionError(null);
    let created: HttpConnectionView;
    try {
      created = await api.createConnection(submit.payload);
    } catch (cause) {
      setConnectionError(redactSensitiveText(errorMessage(cause)));
      setConnectionBusy(false);
      return false;
    }
    setLocalConnections((current) => [
      ...current.filter((connection) => connection.id !== created.id),
      created,
    ]);
    applyCreatedConnection(created.id);
    setConnectionModalOpen(false);
    setConnectionBusy(false);
    pushToast(`HTTP connection “${created.name}” created.`, "success");
    try {
      await onConnectionCreated?.(created);
    } catch (cause) {
      pushToast(redactSensitiveText(errorMessage(cause)), "danger");
    }
    return true;
  };

  const loadSecretRefs = async () => {
    if (secretRefsLoading) return;
    setSecretRefsLoading(true);
    setSecretRefsError(null);
    try {
      const refs = await api.listSecretRefs();
      setSecretRefs([...refs].sort((left, right) => left.name.localeCompare(right.name)));
      setSecretRefsLoaded(true);
    } catch (cause) {
      setSecretRefsError(redactSensitiveText(errorMessage(cause)));
    } finally {
      setSecretRefsLoading(false);
    }
  };

  const openSecretModal = () => {
    setSecretName("");
    setSecretProvider("env");
    setSecretReference("");
    setSecretCreateError(null);
    setSecretModalOpen(true);
  };

  const closeSecretModal = () => {
    if (secretCreateBusy) return;
    setSecretModalOpen(false);
    setSecretCreateError(null);
  };

  const handleCreateSecretRef = async () => {
    const name = secretName.trim();
    const reference = secretReference.trim();
    if (!name || !reference) {
      setSecretCreateError("Name and reference are required.");
      return;
    }
    setSecretCreateBusy(true);
    setSecretCreateError(null);
    try {
      const created = await api.createSecretRef({
        name,
        provider: secretProvider,
        reference,
      });
      setSecretRefs((current) =>
        [...current.filter((entry) => entry.id !== created.id), created].sort((left, right) =>
          left.name.localeCompare(right.name),
        ),
      );
      setSecretRefsLoaded(true);
      updateForm({ signingSecretRef: created.id });
      setSecretModalOpen(false);
      setSecretName("");
      setSecretReference("");
      pushToast(`Secret reference “${created.name}” created.`, "success");
    } catch (cause) {
      setSecretCreateError(redactSensitiveText(errorMessage(cause)));
    } finally {
      setSecretCreateBusy(false);
    }
  };

  const handleValidate = async () => {
    const built = buildDraft();
    if (!built.draft) return;
    if (mode === "simple" && !built.ok) {
      setServerValidation(null);
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = seqRef.current + 1;
    seqRef.current = seq;
    setBusy("validate");
    setActionError(null);
    try {
      const response = await api.validateAction(built.draft, controller.signal);
      if (controller.signal.aborted || seqRef.current !== seq) return;
      setServerValidation(response);
    } catch (cause) {
      if (controller.signal.aborted) return;
      setActionError(redactSensitiveText(errorMessage(cause)));
    } finally {
      if (seqRef.current === seq) setBusy(null);
    }
  };

  const handleSave = async () => {
    const built = buildDraft();
    if (!built.draft) return;
    if (mode === "simple" && !built.ok) {
      setServerValidation(null);
      return;
    }
    const draft = built.draft;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = seqRef.current + 1;
    seqRef.current = seq;
    setBusy("save");
    setActionError(null);
    setSaveErrorIssues([]);
    try {
      const validation = await api.validateAction(draft, controller.signal);
      if (controller.signal.aborted || seqRef.current !== seq) return;
      setServerValidation(validation);
      if (!validation.valid || !validation.compiled) {
        if (validation.errors.length === 0) {
          setActionError("The server could not compile this HTTP action.");
        }
        return;
      }
      const compiled = {
        inputSchema: validation.compiled.inputSchema,
        config: validation.compiled.config,
        httpAction: validation.compiled.httpAction,
      };
      if (effectiveTool) {
        const result = await api.createToolVersion(
          effectiveTool.id,
          buildNewVersionPayload(draft, compiled),
        );
        if (controller.signal.aborted || seqRef.current !== seq) return;
        const saved = {
          id: result.toolId,
          name: effectiveTool.name,
          version: result.version,
        };
        setLocalSavedTool({ id: saved.id, name: saved.name, version: saved.version });
        setDirty(false);
        pushToast(
          `“${saved.name}” published as version ${saved.version}.`,
          "success",
        );
        onSaved?.(saved);
        await onChanged();
      } else {
        const result = await api.createTool(buildCreateToolPayload(draft, compiled));
        if (controller.signal.aborted || seqRef.current !== seq) return;
        const saved = {
          id: result.id,
          name: result.name || draft.name,
          version: result.version ?? 1,
        };
        setLocalSavedTool({
          id: saved.id,
          name: saved.name,
          version: saved.version,
        });
        setForm((current) => ({ ...current, name: saved.name }));
        setDirty(false);
        pushToast(
          `HTTP tool “${saved.name}” saved and published (version ${saved.version}).`,
          "success",
        );
        onSaved?.(saved);
        await onChanged();
      }
    } catch (cause) {
      if (controller.signal.aborted) return;
      const message = redactSensitiveText(errorMessage(cause));
      setActionError(message);
      if (isApiError(cause) && cause.details && Array.isArray(cause.details.errors)) {
        const issues = (cause.details.errors as unknown[]).filter(
          (entry): entry is HttpActionValidationIssue =>
            Boolean(entry) &&
            typeof entry === "object" &&
            typeof (entry as HttpActionValidationIssue).message === "string",
        );
        setSaveErrorIssues(issues);
      }
      pushToast(message, "danger");
    } finally {
      if (seqRef.current === seq) setBusy(null);
    }
  };

  const handleSendToTest = () => {
    const built = buildDraft();
    if (!built.draft) return;
    onTestDraft?.(built.draft);
    pushToast("Draft sent to the test panel.", "info");
  };

  const setRows = <K extends "inputs" | "pathParams" | "queryParams" | "headers" | "bodyFields" | "responseFields">(
    key: K,
    value: SimpleActionForm[K],
  ) => updateForm({ [key]: value } as Partial<SimpleActionForm>);

  const validationIssues = serverValidation?.errors ?? [];
  const allErrors = Object.entries(clientErrors);
  const advancedIssues = saveErrorIssues;

  return (
    <div className="stack http-tools-action-editor">
      <form
        className="card card-pad http-tools-editor"
        onSubmit={(event) => {
          event.preventDefault();
          void handleSave();
        }}
      >
        <div className="http-tools-editor-head">
          <div>
            <div className="http-tools-editor-title">
              {effectiveTool ? (
                <>
                  Edit HTTP tool · <span className="mono">{effectiveTool.name}</span>
                  {effectiveTool.version ? (
                    <span className="http-tools-chip is-muted">v{effectiveTool.version}</span>
                  ) : null}
                </>
              ) : (
                "New HTTP action"
              )}
            </div>
            <div className="http-tools-hint">
              {effectiveTool
                ? "Publishes a new version; agent grants stay attached."
                : "Validates and publishes version 1."}
              {sourceLabel ? (
                <span className="http-tools-chip is-accent">{sourceLabel}</span>
              ) : null}
              {form.sourceMeta ? (
                <span className="http-tools-chip is-muted">Source: {form.sourceMeta.kind}</span>
              ) : null}
            </div>
          </div>
          <div className="http-tools-row wrap">
            {dirty ? <span className="http-tools-chip is-warning">Unsaved changes</span> : null}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={disabled || !onTestDraft}
              onClick={handleSendToTest}
            >
              <Icon name="FlaskConical" size={14} /> Send to test
            </Button>
            {effectiveTool && onAssign ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={disabled || dirty}
                title={dirty ? "Save changes before assigning" : undefined}
                onClick={() =>
                  onAssign({
                    id: effectiveTool.id,
                    name: effectiveTool.name,
                    version: effectiveTool.version ?? null,
                  })
                }
              >
                <Icon name="User" size={14} /> Assign
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={disabled}
              onClick={() => void handleValidate()}
            >
              <Icon name="ShieldCheck" size={14} />
              {busy === "validate" ? "Validating…" : "Validate"}
            </Button>
            <Button type="submit" size="sm" variant="default" disabled={disabled}>
              <Icon name="Upload" size={14} />
              {busy === "save"
                ? "Validating & saving…"
                : effectiveTool
                  ? "Publish new version"
                  : "Save & publish tool"}
            </Button>
            {onClose ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy !== null}
                onClick={onClose}
              >
                Close
              </Button>
            ) : null}
          </div>
        </div>

        {!canManage ? (
          <Notice tone="info">
            Read-only: saving HTTP tools requires the workspace tools write permission or admin
            role. You can inspect the action and use the test preview if enabled.
          </Notice>
        ) : null}

        <div className="http-tools-mode-row">
          <div className="http-tools-segmented" role="group" aria-label="Action editor mode">
            <button
              type="button"
              className={cx("http-tools-segment", mode === "simple" && "is-active")}
              aria-pressed={mode === "simple"}
              disabled={disabled}
              onClick={() => {
                if (mode === "advanced") switchToSimple();
              }}
            >
              Builder
            </button>
            <button
              type="button"
              className={cx("http-tools-segment", mode === "advanced" && "is-active")}
              aria-pressed={mode === "advanced"}
              disabled={disabled}
              onClick={() => {
                if (mode === "simple") switchToAdvanced();
              }}
            >
              Advanced JSON
            </button>
          </div>
          <div className="http-tools-hint">
            {mode === "simple"
              ? "Typed builder with explicit path, query, header, body, response, and retry mapping."
              : "Edit the raw HttpActionDraft JSON document. Switching back converts supported fields into the builder."}
          </div>
        </div>

        {actionError ? (
          <Notice tone="error" role="alert">
            {actionError}
          </Notice>
        ) : null}
        {advancedIssues.length > 0 ? (
          <Notice tone="error" role="alert">
            <ValidationIssues issues={advancedIssues} />
          </Notice>
        ) : null}

        {mode === "advanced" ? (
          <div className="http-tools-advanced">
            <label className="http-tools-field-label" htmlFor="http-tools-advanced-json">
              HttpActionDraft JSON
            </label>
            <Textarea
              id="http-tools-advanced-json"
              className="http-tools-json-input mono"
              rows={22}
              spellCheck={false}
              value={advancedText}
              disabled={disabled}
              aria-invalid={advancedError ? true : undefined}
              onChange={(event) => {
                setAdvancedText(event.target.value);
                setAdvancedError(null);
                setClientErrors({});
                setActionError(null);
                setSaveErrorIssues([]);
                setDirty(true);
              }}
            />
            {advancedError ? (
              <div role="alert" className="http-tools-field-error">
                {advancedError}
              </div>
            ) : null}
            <div className="http-tools-row wrap">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={disabled}
                onClick={() => {
                  const parsed = parseActionDraftText(advancedText);
                  if (!parsed.ok) setAdvancedError(parsed.error);
                  else {
                    setAdvancedError(null);
                    setAdvancedText(JSON.stringify(parsed.draft, null, 2));
                  }
                }}
              >
                Format JSON
              </Button>
            </div>
          </div>
        ) : (
          <>
            <datalist id="http-tools-input-names">
              {form.inputs
                .filter((row) => row.name.trim())
                .map((row) => (
                  <option key={row.id} value={row.name.trim()} />
                ))}
            </datalist>

            <div className="http-tools-grid-2">
              <TextField
                label="Action name"
                value={form.name}
                disabled={disabled || Boolean(effectiveTool)}
                placeholder="get_customer"
                autoComplete="off"
                hint={
                  effectiveTool
                    ? "Tool names cannot change between versions."
                    : "Lowercase letters, numbers, and underscores are recommended."
                }
                error={clientErrors.name}
                onChange={(event) => updateForm({ name: event.target.value })}
              />
              <TextField
                label="Description (optional)"
                value={form.description}
                disabled={disabled}
                placeholder="Fetch a customer profile"
                autoComplete="off"
                onChange={(event) => updateForm({ description: event.target.value })}
              />
            </div>

            <div className="http-tools-grid-2">
              <Field label="Named HTTP connection" className="http-tools-field" error={clientErrors.connectionId}>
                <div className="http-tools-row wrap">
                  <div style={{ flex: 1, minWidth: 160 }}>
                    <select
                      className="http-tools-select"
                      value={form.connectionId}
                      disabled={disabled}
                      aria-label="Named HTTP connection"
                      onChange={(event) => updateForm({ connectionId: event.target.value })}
                    >
                      <option value="">No named connection (use absolute URL)</option>
                      {availableConnections.map((connection) => {
                        const disabledConnection =
                          connection.status === "disabled" ||
                          connection.verificationState === "disabled";
                        return (
                          <option
                            key={connection.id}
                            value={connection.id}
                            disabled={disabledConnection && connection.id !== form.connectionId}
                          >
                            {connection.name}
                            {disabledConnection ? " (disabled)" : ""}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={disabled}
                    onClick={openConnectionModal}
                  >
                    <Icon name="Plus" size={13} /> New connection
                  </Button>
                </div>
              </Field>
              <Field label="HTTP method" className="http-tools-field">
                <select
                  className="http-tools-select"
                  value={form.method}
                  disabled={disabled}
                  aria-label="HTTP method"
                  onChange={(event) => updateMethod(event.target.value as HttpActionMethod)}
                >
                  {HTTP_METHODS.map((method) => (
                    <option key={method} value={method}>
                      {method}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            {selectedConnection ? (
              <div className="http-tools-connection-hint">
                <span className="http-tools-chip">{selectedConnection.baseUrl}</span>
                <span className="http-tools-chip is-muted">
                  {connectionAuthSummary(selectedConnection)}
                </span>
                {selectedConnectionDisabled ? (
                  <span className="http-tools-chip is-danger">Connection disabled</span>
                ) : null}
              </div>
            ) : (
              <div className="http-tools-hint">
                {availableConnections.length === 0
                  ? "Create a connection or enter a full https:// URL."
                  : "Enter a full https:// URL."}
              </div>
            )}

            <TextField
              label="Path or URL template"
              value={form.pathTemplate}
              disabled={disabled}
              placeholder="/v1/customers/{id}"
              autoComplete="off"
              hint="Use {placeholders} for path parameters."
              error={clientErrors.pathTemplate}
              onChange={(event) => updatePathTemplate(event.target.value)}
            />

            <div className="http-tools-grid-3">
              <Field label="Risk" className="http-tools-field">
                <select
                  className="http-tools-select"
                  value={form.risk}
                  disabled={disabled}
                  aria-label="Tool risk"
                  onChange={(event) =>
                    updateForm({ risk: event.target.value as "" | HttpToolRisk })
                  }
                >
                  <option value="">Auto ({defaultRiskForMethod(form.method)})</option>
                  {HTTP_RISK_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Retry behavior" className="http-tools-field" error={clientErrors.retry}>
                <select
                  className="http-tools-select"
                  value={form.retryMode}
                  disabled={disabled}
                  aria-label="Retry behavior"
                  onChange={(event) =>
                    updateForm({
                      retryMode: event.target.value as SimpleActionForm["retryMode"],
                    })
                  }
                >
                  <option value="">
                    {write ? "Select retry behavior (required)" : "Server default"}
                  </option>
                  {!write ? <option value="none">No retries</option> : null}
                  <option value="manual">Manual reconciliation (requires approval)</option>
                  <option value="deduplicated">Deduplicated (needs idempotency header)</option>
                </select>
              </Field>
              <Field
                label="Idempotency header"
                className="http-tools-field"
                error={clientErrors.idempotencyHeader}
              >
                <Input
                  value={form.idempotencyHeader}
                  disabled={disabled}
                  placeholder="Idempotency-Key"
                  aria-label="Idempotency header"
                  onChange={(event) => updateForm({ idempotencyHeader: event.target.value })}
                />
              </Field>
            </div>
            {write ? (
              <div className="http-tools-hint">
                Non-read actions must declare either manual reconciliation (which sets approval
                required) or deduplicated retries with an idempotency header.
              </div>
            ) : null}
            <div className="http-tools-checkbox-row">
              <Checkbox
                id="http-tools-requires-approval"
                checked={form.requiresApproval}
                disabled={disabled}
                onCheckedChange={(checked) =>
                  updateForm({ requiresApproval: checked === true })
                }
              />
              <label htmlFor="http-tools-requires-approval">
                Require approval before agents can execute this tool
              </label>
            </div>

            <div className="http-tools-section-block">
              <div className="http-tools-section-head">
                <div>
                  <div className="http-tools-section-title">Inputs</div>
                  <div className="http-tools-hint">
                    Typed arguments accepted by the tool. Mappings reference these names.
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={disabled}
                  onClick={() =>
                    setRows("inputs", [
                      ...form.inputs,
                      emptyInputRow({
                        name: `input_${form.inputs.length + 1}`,
                      }),
                    ])
                  }
                >
                  <Icon name="Plus" size={13} /> Add input
                </Button>
              </div>
              {clientErrors.inputs ? (
                <div role="alert" className="http-tools-field-error">
                  {clientErrors.inputs}
                </div>
              ) : null}
              {form.inputs.length === 0 ? (
                <div className="http-tools-mapping-empty">
                  No inputs declared. Add typed inputs for dynamic values.
                </div>
              ) : (
                <div className="http-tools-row-list">
                  {form.inputs.map((row) => (
                    <div className="http-tools-row-card" key={row.id}>
                      <div className="http-tools-input-row-grid">
                        <Field label="Name" className="http-tools-field">
                          <Input
                            value={row.name}
                            disabled={disabled}
                            aria-label="Input name"
                            placeholder="id"
                            onChange={(event) =>
                              setRows(
                                "inputs",
                                form.inputs.map((entry) =>
                                  entry.id === row.id
                                    ? { ...entry, name: event.target.value }
                                    : entry,
                                ),
                              )
                            }
                          />
                        </Field>
                        <Field label="Type" className="http-tools-field">
                          <select
                            className="http-tools-select"
                            value={row.type}
                            disabled={disabled}
                            aria-label="Input type"
                            onChange={(event) =>
                              setRows(
                                "inputs",
                                form.inputs.map((entry) =>
                                  entry.id === row.id
                                    ? { ...entry, type: event.target.value as HttpActionFieldType }
                                    : entry,
                                ),
                              )
                            }
                          >
                            {HTTP_INPUT_TYPES.map((type) => (
                              <option key={type} value={type}>
                                {type}
                              </option>
                            ))}
                          </select>
                        </Field>
                        <Field label="Description" className="http-tools-field">
                          <Input
                            value={row.description}
                            disabled={disabled}
                            aria-label="Input description"
                            placeholder="Customer identifier"
                            onChange={(event) =>
                              setRows(
                                "inputs",
                                form.inputs.map((entry) =>
                                  entry.id === row.id
                                    ? { ...entry, description: event.target.value }
                                    : entry,
                                ),
                              )
                            }
                          />
                        </Field>
                        <div className="http-tools-row-end">
                          <div className="http-tools-checkbox-row">
                            <Checkbox
                              aria-label={`Input ${row.name || "row"} required`}
                              checked={row.required}
                              disabled={disabled}
                              onCheckedChange={(checked) =>
                                setRows(
                                  "inputs",
                                  form.inputs.map((entry) =>
                                    entry.id === row.id
                                      ? { ...entry, required: checked === true }
                                      : entry,
                                  ),
                                )
                              }
                            />
                            <span>Required</span>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={disabled}
                            onClick={() =>
                              setRows(
                                "inputs",
                                form.inputs.filter((entry) => entry.id !== row.id),
                              )
                            }
                          >
                            <Icon name="Trash2" size={13} />
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="http-tools-section-block">
              <div className="http-tools-section-title">Request mapping</div>
              <div className="http-tools-hint">
                Choose an input, fixed literal, or server context value for each path parameter,
                query parameter, header, and body field. Secrets belong on named connections, not
                in fixed literals.
              </div>
              <MappingRowsEditor
                title="Path parameters"
                hint="Placeholders in the path template, mapped from an input."
                keyLabel="Parameter name"
                keyPlaceholder="id"
                rows={form.pathParams}
                error={clientErrors.pathParams}
                disabled={disabled}
                onChange={(rows) => setRows("pathParams", rows)}
              />
              <MappingRowsEditor
                title="Query parameters"
                hint="Appended to the request URL. Fixed values accept plain text or JSON literals."
                keyLabel="Parameter name"
                keyPlaceholder="limit"
                rows={form.queryParams}
                error={clientErrors.queryParams}
                disabled={disabled}
                onChange={(rows) => setRows("queryParams", rows)}
              />
              <MappingRowsEditor
                title="Headers"
                hint="Custom request headers. Authorization and transport headers are protected."
                keyLabel="Header name"
                keyPlaceholder="X-Request-Id"
                rows={form.headers}
                error={clientErrors.headers}
                disabled={disabled}
                onChange={(rows) => setRows("headers", rows)}
              />
            </div>

            <div className="http-tools-section-block">
              <div className="http-tools-section-head">
                <div>
                  <div className="http-tools-section-title">Request body</div>
                  <div className="http-tools-hint">
                    JSON and form bodies map field paths to inputs, fixed values, or context.
                  </div>
                </div>
                <Field label="Body mode" className="http-tools-field http-tools-inline-field">
                  <select
                    className="http-tools-select"
                    value={form.bodyMode}
                    disabled={disabled || form.method === "GET"}
                    aria-label="Body mode"
                    onChange={(event) =>
                      updateForm({
                        bodyMode: event.target.value as SimpleActionForm["bodyMode"],
                      })
                    }
                  >
                    <option value="none">None</option>
                    <option value="json">JSON</option>
                    <option value="form">Form</option>
                  </select>
                </Field>
              </div>
              {form.method === "GET" ? (
                <div className="http-tools-hint">GET actions cannot define a request body.</div>
              ) : form.bodyMode === "none" ? null : (
                <MappingRowsEditor
                  title={form.bodyMode === "json" ? "JSON body fields" : "Form body fields"}
                  hint={
                    form.bodyMode === "json"
                      ? "Dot paths create nested JSON objects. Fixed values use JSON when valid, otherwise plain text."
                      : "Form fields are URL-encoded key/value pairs."
                  }
                  keyLabel={form.bodyMode === "json" ? "Field path" : "Form field"}
                  keyPlaceholder={form.bodyMode === "json" ? "customer.email" : "email"}
                  rows={form.bodyFields}
                  error={clientErrors.bodyFields}
                  disabled={disabled}
                  allowDots={form.bodyMode === "json"}
                  onChange={(rows) => setRows("bodyFields", rows)}
                />
              )}
            </div>

            <div className="http-tools-details-grid">
              <details className="http-tools-details">
                <summary>Response projection</summary>
                <div className="http-tools-details-body">
                  <div className="http-tools-grid-2">
                    <TextField
                      label="Root path (optional)"
                      value={form.responseRootPath}
                      disabled={disabled}
                      placeholder="data"
                      autoComplete="off"
                      hint="Select a subtree of the response before projecting fields."
                      onChange={(event) =>
                        updateForm({ responseRootPath: event.target.value })
                      }
                    />
                    <TextField
                      label="Preview max bytes (optional)"
                      value={form.responsePreviewMaxBytes}
                      disabled={disabled}
                      placeholder="4096"
                      autoComplete="off"
                      onChange={(event) =>
                        updateForm({ responsePreviewMaxBytes: event.target.value })
                      }
                    />
                  </div>
                  <div className="http-tools-section-head">
                    <div className="http-tools-section-title">Projected output fields</div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={disabled}
                      onClick={() =>
                        setRows("responseFields", [
                          ...form.responseFields,
                          emptyResponseFieldRow(),
                        ])
                      }
                    >
                      <Icon name="Plus" size={13} /> Add field
                    </Button>
                  </div>
                  <div className="http-tools-hint">
                    Map output field names to response JSON paths. Use <span className="mono">[]</span>{" "}
                    for array wildcards.
                  </div>
                  {form.responseFields.length === 0 ? (
                    <div className="http-tools-mapping-empty">No projected output fields.</div>
                  ) : (
                    <div className="http-tools-row-list">
                      {form.responseFields.map((row) => (
                        <div className="http-tools-response-row" key={row.id}>
                          <Input
                            value={row.key}
                            disabled={disabled}
                            aria-label="Output field key"
                            placeholder="customer_id"
                            onChange={(event) =>
                              setRows(
                                "responseFields",
                                form.responseFields.map((entry) =>
                                  entry.id === row.id
                                    ? { ...entry, key: event.target.value }
                                    : entry,
                                ),
                              )
                            }
                          />
                          <Input
                            value={row.path}
                            disabled={disabled}
                            aria-label="Output source path"
                            placeholder="data.customer.id"
                            onChange={(event) =>
                              setRows(
                                "responseFields",
                                form.responseFields.map((entry) =>
                                  entry.id === row.id
                                    ? { ...entry, path: event.target.value }
                                    : entry,
                                ),
                              )
                            }
                          />
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={disabled}
                            onClick={() =>
                              setRows(
                                "responseFields",
                                form.responseFields.filter((entry) => entry.id !== row.id),
                              )
                            }
                          >
                            <Icon name="Trash2" size={13} />
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                  <label className="http-tools-field-label" htmlFor="http-tools-output-schema">
                    Output JSON Schema (optional)
                  </label>
                  <Textarea
                    id="http-tools-output-schema"
                    className="http-tools-json-input mono"
                    rows={5}
                    spellCheck={false}
                    disabled={disabled}
                    value={form.responseOutputSchemaText}
                    placeholder={'{ "type": "object", "properties": {} }'}
                    onChange={(event) =>
                      updateForm({ responseOutputSchemaText: event.target.value })
                    }
                  />
                  {clientErrors.responseOutputSchemaText ? (
                    <div role="alert" className="http-tools-field-error">
                      {clientErrors.responseOutputSchemaText}
                    </div>
                  ) : null}
                </div>
              </details>

              <details className="http-tools-details">
                <summary>Pagination (cursor)</summary>
                <div className="http-tools-details-body">
                  <div className="http-tools-checkbox-row">
                    <Checkbox
                      id="http-tools-pagination-enabled"
                      checked={form.paginationEnabled}
                      disabled={disabled}
                      onCheckedChange={(checked) =>
                        updateForm({ paginationEnabled: checked === true })
                      }
                    />
                    <label htmlFor="http-tools-pagination-enabled">
                      Enable cursor pagination (GET only)
                    </label>
                  </div>
                  {form.paginationEnabled ? (
                    <>
                      <div className="http-tools-grid-3">
                        <TextField
                          label="Cursor parameter"
                          value={form.paginationCursorParam}
                          disabled={disabled}
                          placeholder="cursor"
                          autoComplete="off"
                          error={clientErrors.pagination}
                          onChange={(event) =>
                            updateForm({ paginationCursorParam: event.target.value })
                          }
                        />
                        <Field label="Cursor location" className="http-tools-field">
                          <select
                            className="http-tools-select"
                            value={form.paginationCursorLocation}
                            disabled={disabled}
                            aria-label="Cursor location"
                            onChange={(event) =>
                              updateForm({
                                paginationCursorLocation: event.target.value as "query" | "header",
                              })
                            }
                          >
                            <option value="query">Query parameter</option>
                            <option value="header">Header</option>
                          </select>
                        </Field>
                        <TextField
                          label="Next cursor path"
                          value={form.paginationNextCursorPath}
                          disabled={disabled}
                          placeholder="meta.next_cursor"
                          autoComplete="off"
                          onChange={(event) =>
                            updateForm({ paginationNextCursorPath: event.target.value })
                          }
                        />
                      </div>
                      <div className="http-tools-grid-2">
                        <TextField
                          label="Items path (optional)"
                          value={form.paginationItemsPath}
                          disabled={disabled}
                          placeholder="data.items"
                          autoComplete="off"
                          onChange={(event) =>
                            updateForm({ paginationItemsPath: event.target.value })
                          }
                        />
                        <TextField
                          label="Max pages (optional)"
                          value={form.paginationMaxPages}
                          disabled={disabled}
                          placeholder="5"
                          autoComplete="off"
                          onChange={(event) =>
                            updateForm({ paginationMaxPages: event.target.value })
                          }
                        />
                      </div>
                    </>
                  ) : (
                    <div className="http-tools-hint">
                      Enable for GET actions that page with a cursor.
                    </div>
                  )}
                </div>
              </details>

              <details className="http-tools-details">
                <summary>Limits &amp; destination controls</summary>
                <div className="http-tools-details-body">
                  <div className="http-tools-grid-3">
                    <TextField
                      label="Timeout (ms)"
                      value={form.timeoutMs}
                      disabled={disabled}
                      placeholder="15000"
                      autoComplete="off"
                      onChange={(event) => updateForm({ timeoutMs: event.target.value })}
                    />
                    <TextField
                      label="Max response bytes"
                      value={form.maxResponseBytes}
                      disabled={disabled}
                      placeholder="262144"
                      autoComplete="off"
                      onChange={(event) =>
                        updateForm({ maxResponseBytes: event.target.value })
                      }
                    />
                    <TextField
                      label="Total deadline (ms)"
                      value={form.totalDeadlineMs}
                      disabled={disabled}
                      placeholder="30000"
                      autoComplete="off"
                      onChange={(event) =>
                        updateForm({ totalDeadlineMs: event.target.value })
                      }
                    />
                  </div>
                  <TextField
                    label="Allowed hosts (optional)"
                    value={form.allowedHosts}
                    disabled={disabled}
                    placeholder="api.example.com, uploads.example.com"
                    autoComplete="off"
                    hint="Comma-separated hostnames. Leave blank to use the connection host."
                    onChange={(event) => updateForm({ allowedHosts: event.target.value })}
                  />
                  <TextField
                    label="Explicit URL override (optional)"
                    value={form.url}
                    disabled={disabled}
                    placeholder="https://api.example.com/v1/customers"
                    autoComplete="off"
                    hint="Overrides config.url."
                    error={clientErrors.url}
                    onChange={(event) => updateForm({ url: event.target.value })}
                  />
                </div>
              </details>

              <details
                className="http-tools-details"
                onToggle={(event) => {
                  if (
                    event.currentTarget.open &&
                    !secretRefsLoaded &&
                    !secretRefsLoading
                  ) {
                    void loadSecretRefs();
                  }
                }}
              >
                <summary>Request signing</summary>
                <div className="http-tools-details-body">
                  <div className="http-tools-grid-2">
                    <Field
                      label="Signing secret reference"
                      className="http-tools-field"
                      error={clientErrors.signingSecretRef}
                    >
                      <select
                        className="http-tools-select"
                        value={form.signingSecretRef}
                        disabled={disabled}
                        aria-label="Signing secret reference"
                        onChange={(event) =>
                          updateForm({ signingSecretRef: event.target.value })
                        }
                      >
                        <option value="">No request signing</option>
                        {form.signingSecretRef && !selectedSecretRef ? (
                          <option value={form.signingSecretRef}>
                            {secretRefsLoaded
                              ? "Saved secret reference (not listed)"
                              : secretRefsError
                                ? "Saved secret reference"
                                : "Loading secret reference…"}
                          </option>
                        ) : null}
                        {secretRefs.map((secretRef) => (
                          <option key={secretRef.id} value={secretRef.id}>
                            {secretRef.name} ({secretRef.provider})
                          </option>
                        ))}
                      </select>
                    </Field>
                    <div className="http-tools-row wrap" style={{ alignItems: "flex-end" }}>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={disabled}
                        onClick={openSecretModal}
                      >
                        <Icon name="Plus" size={13} /> New secret reference
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={disabled || secretRefsLoading}
                        onClick={() => void loadSecretRefs()}
                      >
                        Refresh
                      </Button>
                    </div>
                  </div>
                  {secretRefsLoading ? (
                    <div className="http-tools-hint">Loading secret references…</div>
                  ) : null}
                  {secretRefsError ? (
                    <Notice tone="error" role="alert">
                      {secretRefsError}
                    </Notice>
                  ) : null}
                  <div className="http-tools-hint">
                    Signs requests with HMAC-SHA256 <span className="mono">x-signature</span> and{" "}
                    <span className="mono">x-timestamp</span>. Only a secret reference ID is stored in
                    the action draft; the secret value is resolved by the Agent Server at execution.
                    Connection authentication is unchanged.
                  </div>
                </div>
              </details>
            </div>
          </>
        )}

        {allErrors.length > 0 ? (
          <Notice tone="error" role="alert">
            <div className="http-tools-section-title">Fix these fields before saving</div>
            <ul className="http-tools-error-list">
              {allErrors.map(([key, message]) => (
                <li key={key}>
                  <span className="mono">{key}</span> {message}
                </li>
              ))}
            </ul>
          </Notice>
        ) : null}

        {serverValidation ? (
          <div className="http-tools-validation-result">
            {serverValidation.valid ? (
              <Notice tone="success">
                <div className="http-tools-row wrap">
                  <StatusPill status="valid" tone="success" label="Server validation passed" />
                  {serverValidation.compiled ? (
                    <>
                      <span className="http-tools-chip">
                        Risk: {serverValidation.compiled.risk}
                      </span>
                      <span className="http-tools-chip">
                        {serverValidation.compiled.requiresApproval
                          ? "Approval required"
                          : "Approval not required"}
                      </span>
                    </>
                  ) : null}
                  {serverValidation.inferredPathParams.length > 0 ? (
                    <span className="http-tools-chip is-muted">
                      Inferred path params: {serverValidation.inferredPathParams.join(", ")}
                    </span>
                  ) : null}
                </div>
              </Notice>
            ) : (
              <Notice tone="error" role="alert">
                <div className="http-tools-section-title">
                  Server validation found {serverValidation.errors.length} issue
                  {serverValidation.errors.length === 1 ? "" : "s"}
                </div>
                <ValidationIssues issues={validationIssues} />
              </Notice>
            )}
            {serverValidation.compiled ? (
              <details className="http-tools-details">
                <summary>Compiled server configuration</summary>
                <pre className="http-tools-pre">
                  {JSON.stringify(
                    {
                      risk: serverValidation.compiled.risk,
                      requiresApproval: serverValidation.compiled.requiresApproval,
                      inputSchema: serverValidation.compiled.inputSchema,
                      config: serverValidation.compiled.config,
                    },
                    null,
                    2,
                  )}
                </pre>
              </details>
            ) : null}
          </div>
        ) : null}
      </form>
      <Dialog
        open={connectionModalOpen}
        onOpenChange={(open) => {
          if (open) {
            setConnectionModalOpen(true);
            return;
          }
          closeConnectionModal();
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="sr-only">New HTTP connection</DialogTitle>
            <DialogDescription className="sr-only">
              Create a named connection for this HTTP action.
            </DialogDescription>
          </DialogHeader>
          <HttpConnectionEditor
            key={connectionModalKey}
            mode="create"
            connection={null}
            busy={connectionBusy}
            error={connectionError}
            onCancel={closeConnectionModal}
            onSubmit={handleCreateConnection}
          />
        </DialogContent>
      </Dialog>
      <Dialog
        open={secretModalOpen}
        onOpenChange={(open) => {
          if (open) {
            setSecretModalOpen(true);
            return;
          }
          closeSecretModal();
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>New secret reference</DialogTitle>
            <DialogDescription>
              Store a provider reference. The secret value stays in the provider and is never sent
              to Nexus.
            </DialogDescription>
          </DialogHeader>
          {secretCreateError ? (
            <Notice tone="error" role="alert">
              {secretCreateError}
            </Notice>
          ) : null}
          <div className="stack">
            <TextField
              label="Name"
              value={secretName}
              disabled={secretCreateBusy}
              placeholder="billing-hmac"
              autoComplete="off"
              onChange={(event) => setSecretName(event.target.value)}
            />
            <Field label="Provider" className="http-tools-field">
              <select
                className="http-tools-select"
                aria-label="Secret provider"
                value={secretProvider}
                disabled={secretCreateBusy}
                onChange={(event) =>
                  setSecretProvider(event.target.value as SecretRefProvider)
                }
              >
                <option value="env">Environment variable</option>
                <option value="file">File</option>
                <option value="vault">Vault</option>
              </select>
            </Field>
            <TextField
              label="Reference"
              value={secretReference}
              disabled={secretCreateBusy}
              placeholder={
                secretProvider === "env"
                  ? "SIGNING_SECRET"
                  : secretProvider === "file"
                    ? "/run/secrets/signing-key"
                    : "secret/data/signing"
              }
              autoComplete="off"
              hint="Provider lookup path; not the secret value."
              onChange={(event) => setSecretReference(event.target.value)}
            />
          </div>
          <div className="http-tools-row wrap" style={{ justifyContent: "flex-end" }}>
            <Button
              type="button"
              variant="outline"
              disabled={secretCreateBusy}
              onClick={closeSecretModal}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="default"
              disabled={secretCreateBusy}
              onClick={() => void handleCreateSecretRef()}
            >
              {secretCreateBusy ? "Creating…" : "Create secret reference"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
