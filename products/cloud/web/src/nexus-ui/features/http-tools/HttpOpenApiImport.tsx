"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Icon } from "@kasitek-labs/ui/icons";
import { Input } from "@kasitek-labs/ui/input";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { errorMessage } from "../../api";
import { cx } from "../../primitives";
import { ImportCommitControls } from "./ImportCommitControls";
import { useInlineConnectionForm } from "./InlineConnectionForm";
import { redactSensitiveText } from "./connectionHelpers";
import type { HttpToolsApi } from "./api";
import {
  buildOpenApiCommitOperations,
  buildOpenApiPreviewRequest,
  defaultOpenApiSelection,
  filterOpenApiOperations,
  flattenOpenApiDiff,
  groupOpenApiOperations,
  openApiLikelyWriteCount,
  openApiTagOptions,
  reconcileOpenApiSelection,
  summarizeOpenApiDiff,
  type OpenApiFilters,
} from "./importHelpers";
import type {
  HttpActionDraft,
  HttpActionMethod,
  HttpConnectionView,
  ImportCommitResponse,
  OpenApiImportPreviewResponse,
  OpenApiImportedOperation,
} from "./types";

export interface HttpOpenApiImportProps {
  api: HttpToolsApi;
  connections: HttpConnectionView[];
  canManage: boolean;
  pushToast: (message: string, tone?: "success" | "info" | "danger") => void;
  onChanged: () => void | Promise<void>;
  onConnectionCreated?: (connection: HttpConnectionView) => void | Promise<void>;
  onOpenInEditor: (draft: HttpActionDraft, sourceLabel?: string) => void;
}

const IMPORT_METHODS: readonly HttpActionMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];

function matchConnectionForUrl(
  connections: readonly HttpConnectionView[],
  url: string | undefined,
): string | null {
  if (!url) return null;
  let origin: string;
  try {
    origin = new URL(url).origin;
  } catch {
    return null;
  }
  const matches = connections.filter((connection) => {
    try {
      return new URL(connection.baseUrl).origin === origin;
    } catch {
      return false;
    }
  });
  return matches.length === 1 ? matches[0]!.id : null;
}

export function HttpOpenApiImport({
  api,
  connections,
  canManage,
  pushToast,
  onChanged,
  onConnectionCreated,
  onOpenInEditor,
}: HttpOpenApiImportProps) {
  const [sourceMode, setSourceMode] = useState<"paste" | "file" | "url">("paste");
  const [specText, setSpecText] = useState("");
  const [specUrl, setSpecUrl] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [preview, setPreview] = useState<OpenApiImportPreviewResponse | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [reimported, setReimported] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [filters, setFilters] = useState<OpenApiFilters>({ search: "", method: "", tag: "" });
  const [connectionId, setConnectionId] = useState("");
  const [connectionMode, setConnectionMode] = useState<"existing" | "inline">("existing");
  const inlineDraft = useInlineConnectionForm();
  const [writeRetry, setWriteRetry] = useState<"manual" | "deduplicated">("manual");
  const [idempotencyHeader, setIdempotencyHeader] = useState("Idempotency-Key");
  const [commitBusy, setCommitBusy] = useState(false);
  const [commitError, setCommitError] = useState<string | null>(null);
  const [commitResult, setCommitResult] = useState<ImportCommitResponse | null>(null);
  const previewAbortRef = useRef<AbortController | null>(null);
  const commitAbortRef = useRef<AbortController | null>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    return () => {
      previewAbortRef.current?.abort();
      commitAbortRef.current?.abort();
    };
  }, []);

  const visibleOperations = useMemo(
    () => (preview ? filterOpenApiOperations(preview.operations, filters) : []),
    [preview, filters],
  );
  const visibleGroups = useMemo(
    () => groupOpenApiOperations(visibleOperations),
    [visibleOperations],
  );
  const tagOptions = useMemo(
    () => (preview ? openApiTagOptions(preview) : []),
    [preview],
  );
  const selectedOperations = useMemo(
    () => (preview ? preview.operations.filter((op) => selected.has(op.name)) : []),
    [preview, selected],
  );
  const selectedWriteCount = useMemo(
    () => openApiLikelyWriteCount(selectedOperations),
    [selectedOperations],
  );
  const diffSummary = preview ? summarizeOpenApiDiff(preview.diff) : null;

  const handleFile = async (file: File | undefined) => {
    setFileError(null);
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setFileError("Choose an OpenAPI file under 5 MB.");
      return;
    }
    try {
      const text = await file.text();
      setSpecText(text);
      setFileName(file.name);
    } catch (cause) {
      setFileError(
        `Could not read the selected file: ${cause instanceof Error ? cause.message : "unknown error"}`,
      );
    }
  };

  const runPreview = async (isReimport: boolean) => {
    const requestBody = buildOpenApiPreviewRequest({ mode: sourceMode, specText, specUrl });
    if (!requestBody.ok) {
      setPreviewError(requestBody.error);
      return;
    }
    previewAbortRef.current?.abort();
    const controller = new AbortController();
    previewAbortRef.current = controller;
    const seq = seqRef.current + 1;
    seqRef.current = seq;
    const hadPreview = preview !== null;
    const previousSelected = new Set(selected);
    const previousNames = new Set(preview?.operations.map((operation) => operation.name) ?? []);
    setPreviewing(true);
    setPreviewError(null);
    setCommitError(null);
    setCommitResult(null);
    try {
      const response = await api.previewOpenApi(requestBody.body, controller.signal);
      if (controller.signal.aborted || seqRef.current !== seq) return;
      setPreview(response);
      setReimported(isReimport || hadPreview);
      setSelected(
        hadPreview
          ? reconcileOpenApiSelection(previousSelected, previousNames, response)
          : defaultOpenApiSelection(response),
      );
      setFilters((current) => ({
        ...current,
        tag: current.tag && current.tag !== "__all__" && !openApiTagOptions(response).includes(current.tag)
          ? ""
          : current.tag,
      }));
      if (connectionMode === "existing" && !connectionId) {
        const matched = matchConnectionForUrl(connections, response.servers[0]?.url);
        if (matched) setConnectionId(matched);
      }
    } catch (cause) {
      if (controller.signal.aborted) return;
      setPreviewError(redactSensitiveText(errorMessage(cause)));
    } finally {
      if (seqRef.current === seq) setPreviewing(false);
    }
  };

  const toggleOperation = (name: string, checked: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(name);
      else next.delete(name);
      return next;
    });
  };

  const toggleVisible = (checked: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      for (const operation of visibleOperations) {
        if (checked) next.add(operation.name);
        else next.delete(operation.name);
      }
      return next;
    });
  };

  const toggleGroup = (operations: readonly OpenApiImportedOperation[], checked: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      for (const operation of operations) {
        if (checked) next.add(operation.name);
        else next.delete(operation.name);
      }
      return next;
    });
  };

  const handleConnectionModeChange = (mode: "existing" | "inline") => {
    setCommitError(null);
    if (mode === "existing") {
      inlineDraft.clearSecrets();
      setConnectionMode("existing");
      return;
    }
    setConnectionMode("inline");
    inlineDraft.setForm((current) => {
      if (current.name.trim() || current.baseUrl.trim()) return current;
      const serverUrl = preview?.servers[0]?.url;
      let baseUrl = "";
      if (serverUrl) {
        try {
          baseUrl = new URL(serverUrl).toString().replace(/\/$/, "");
        } catch {
          baseUrl = "";
        }
      }
      const suggestedName = preview?.title?.trim() ?? "";
      if (!baseUrl && !suggestedName) return current;
      return {
        ...current,
        ...(baseUrl ? { baseUrl } : {}),
        ...(!current.name.trim() && suggestedName ? { name: suggestedName } : {}),
      };
    });
  };

  const handleCommit = async () => {
    if (!preview) return;
    const inlineMode = connectionMode === "inline";
    const inlinePayload = inlineMode ? inlineDraft.validate() : null;
    if (inlineMode && !inlinePayload) {
      setCommitError("Fix the inline connection fields before importing.");
      return;
    }
    const operations = buildOpenApiCommitOperations(preview.operations, selected, {
      writeRetry,
      idempotencyHeader,
      hasConnection: inlineMode || connectionId.trim().length > 0,
    });
    if (operations.length === 0) {
      setCommitError("Select at least one operation to import.");
      return;
    }
    commitAbortRef.current?.abort();
    const controller = new AbortController();
    commitAbortRef.current = controller;
    setCommitBusy(true);
    setCommitError(null);
    setCommitResult(null);
    try {
      const result = await api.commitImport(
        {
          ...(inlinePayload
            ? { connection: inlinePayload }
            : connectionId.trim()
              ? { connectionId: connectionId.trim() }
              : {}),
          operations,
        },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setCommitResult(result);
      if (result.connection) {
        inlineDraft.reset();
        setConnectionMode("existing");
        if (result.connectionId) setConnectionId(result.connectionId);
        await onConnectionCreated?.(result.connection);
      }
      pushToast(
        `Imported ${result.created.length} new tool${result.created.length === 1 ? "" : "s"} and updated ${result.updated.length} existing tool${result.updated.length === 1 ? "" : "s"}${result.connection ? ` and created connection “${result.connection.name}”` : ""}.`,
        "success",
      );
      await onChanged();
    } catch (cause) {
      if (controller.signal.aborted) return;
      const message = redactSensitiveText(errorMessage(cause));
      setCommitError(message);
      pushToast(message, "danger");
    } finally {
      if (!controller.signal.aborted) setCommitBusy(false);
    }
  };

  const visibleAllSelected =
    visibleOperations.length > 0 &&
    visibleOperations.every((operation) => selected.has(operation.name));
  const visibleSomeSelected = visibleOperations.some((operation) => selected.has(operation.name));

  return (
    <div className="stack http-tools-import">
      <div className="card card-pad">
        <div className="http-tools-panel-title">Import from OpenAPI</div>
        <div className="http-tools-hint">
          Paste, upload, or fetch an OpenAPI document. The server previews operations, detects
          name collisions and security schemes, and diffs them against existing HTTP tools.
          Re-importing updates existing tools with new draft versions.
        </div>
        {!canManage ? (
          <Notice tone="info">
            Read-only: previewing and importing OpenAPI operations requires the workspace tools
            write permission or admin role.
          </Notice>
        ) : null}

        <div className="http-tools-segmented" role="group" aria-label="OpenAPI source">
          {(
            [
              { value: "paste", label: "Paste JSON / YAML" },
              { value: "file", label: "Upload file" },
              { value: "url", label: "Fetch URL" },
            ] as const
          ).map((option) => (
            <button
              key={option.value}
              type="button"
              className={cx("http-tools-segment", sourceMode === option.value && "is-active")}
              aria-pressed={sourceMode === option.value}
              disabled={previewing || commitBusy || !canManage}
              onClick={() => {
                setSourceMode(option.value);
                setPreviewError(null);
              }}
            >
              {option.label}
            </button>
          ))}
        </div>

        {sourceMode === "paste" ? (
          <div className="http-tools-import-source">
            <label className="http-tools-field-label" htmlFor="http-tools-openapi-text">
              OpenAPI document (JSON or YAML)
            </label>
            <Textarea
              id="http-tools-openapi-text"
              className="http-tools-json-input mono"
              rows={10}
              spellCheck={false}
              value={specText}
              disabled={previewing || commitBusy || !canManage}
              placeholder={'openapi: 3.0.3\ninfo:\n  title: Billing API\npaths: {}'}
              onChange={(event) => setSpecText(event.target.value)}
            />
          </div>
        ) : sourceMode === "file" ? (
          <div className="http-tools-import-source">
            <label className="http-tools-field-label" htmlFor="http-tools-openapi-file">
              OpenAPI file (.json, .yaml, .yml)
            </label>
            <div className="http-tools-file-row">
              <input
                id="http-tools-openapi-file"
                type="file"
                accept=".json,.yaml,.yml,application/json,text/yaml,application/yaml"
                className="http-tools-file-input"
                disabled={previewing || commitBusy || !canManage}
                onChange={(event) => void handleFile(event.target.files?.[0])}
              />
              {fileName ? (
                <span className="http-tools-chip">
                  <Icon name="File" size={13} /> {fileName} · {specText.length.toLocaleString()}{" "}
                  characters
                </span>
              ) : null}
            </div>
            {fileError ? (
              <div role="alert" className="http-tools-field-error">
                {fileError}
              </div>
            ) : null}
            <div className="http-tools-hint">
              The selected file is read in the browser and sent only to the preview endpoint. It is
              not stored.
            </div>
          </div>
        ) : (
          <div className="http-tools-import-source">
            <label className="http-tools-field-label" htmlFor="http-tools-openapi-url">
              OpenAPI document URL
            </label>
            <Input
              id="http-tools-openapi-url"
              value={specUrl}
              disabled={previewing || commitBusy || !canManage}
              autoComplete="off"
              placeholder="https://api.example.com/openapi.json"
              onChange={(event) => setSpecUrl(event.target.value)}
            />
            <div className="http-tools-hint">
              The server fetches the URL through its SSRF-protected importer. Public http(s) URLs
              only.
            </div>
          </div>
        )}

        {previewError ? (
          <Notice tone="error" role="alert">
            {previewError}
          </Notice>
        ) : null}

        <div className="http-tools-row wrap http-tools-form-actions">
          <Button
            type="button"
            variant="default"
            disabled={previewing || commitBusy || !canManage}
            onClick={() => void runPreview(preview !== null)}
          >
            <Icon name={preview ? "RefreshCw" : "Eye"} size={14} />
            {previewing
              ? "Previewing…"
              : preview
                ? "Re-import preview"
                : "Preview operations"}
          </Button>
          {preview ? (
            <Button
              type="button"
              variant="outline"
              disabled={previewing || commitBusy || !canManage}
              onClick={() => {
                setPreview(null);
                setSelected(new Set());
                setReimported(false);
                setCommitError(null);
                setCommitResult(null);
              }}
            >
              Clear preview
            </Button>
          ) : null}
        </div>
      </div>

      {preview ? (
        <>
          <div className="card card-pad http-tools-import-preview">
            <div className="http-tools-import-preview-head">
              <div>
                <div className="http-tools-panel-title">
                  {preview.title ?? "Untitled OpenAPI document"}{" "}
                  <span className="http-tools-chip is-muted">
                    OpenAPI {preview.openapiVersion}
                  </span>
                  {preview.specVersion ? (
                    <span className="http-tools-chip is-muted">v{preview.specVersion}</span>
                  ) : null}
                </div>
                <div className="http-tools-hint">
                  {preview.totalOperations} operation{preview.totalOperations === 1 ? "" : "s"} ·{" "}
                  {preview.operations.length} previewed · digest{" "}
                  <span className="mono">{preview.specDigest.slice(0, 12)}</span>
                  {reimported ? " · re-imported preview" : ""}
                </div>
              </div>
              <div className="http-tools-row wrap">
                {preview.servers.map((server) => (
                  <span className="http-tools-chip" key={server.rawUrl}>
                    <Icon name="Server" size={12} />
                    <span className="mono">{server.url}</span>
                  </span>
                ))}
                {preview.servers.length === 0 ? (
                  <span className="http-tools-chip is-warning">No servers declared</span>
                ) : null}
              </div>
            </div>

            {preview.supportedSecuritySchemes.length > 0 ? (
              <div className="http-tools-scheme-row">
                <span className="http-tools-meta-label">Supported security schemes</span>
                {preview.supportedSecuritySchemes.map((scheme) => (
                  <span className="http-tools-chip" key={scheme.name}>
                    {scheme.name} · {scheme.scheme ?? scheme.type}
                  </span>
                ))}
              </div>
            ) : null}

            {preview.unsupportedSecuritySchemes.length > 0 ? (
              <Notice tone="warning">
                <div className="http-tools-section-title">Unsupported security schemes</div>
                <ul className="http-tools-error-list">
                  {preview.unsupportedSecuritySchemes.map((scheme) => (
                    <li key={scheme.name}>
                      <strong>{scheme.name}</strong> ({scheme.type}): {scheme.reason}
                    </li>
                  ))}
                </ul>
              </Notice>
            ) : null}

            {preview.nameCollisions.length > 0 ? (
              <Notice tone="warning">
                <div className="http-tools-section-title">Name collisions</div>
                <ul className="http-tools-error-list">
                  {preview.nameCollisions.map((collision, index) => (
                    <li key={`${collision.name}-${index}`}>
                      <span className="mono">{collision.name}</span>:{" "}
                      {collision.reason === "existing_tool"
                        ? `matches existing tool${collision.existingToolName ? ` “${collision.existingToolName}”` : ""}; importing updates it with a new version`
                        : `collides within the spec (${collision.count ?? collision.operationIds?.length ?? 0} operations); names were disambiguated`}
                    </li>
                  ))}
                </ul>
              </Notice>
            ) : null}

            {preview.warnings.length > 0 ? (
              <Notice tone="warning">
                <div className="http-tools-section-title">
                  {preview.warnings.length} spec warning{preview.warnings.length === 1 ? "" : "s"}
                </div>
                <ul className="http-tools-error-list">
                  {preview.warnings.slice(0, 8).map((warning, index) => (
                    <li key={`${warning.code}-${index}`}>
                      <span className="http-tools-chip is-muted">{warning.code}</span>{" "}
                      {warning.message}
                    </li>
                  ))}
                </ul>
                {preview.warnings.length > 8 ? (
                  <div className="http-tools-hint">
                    …and {preview.warnings.length - 8} more warning(s).
                  </div>
                ) : null}
              </Notice>
            ) : null}

            {preview.diff && diffSummary ? (
              <div className="http-tools-diff">
                <div className="http-tools-section-head">
                  <div>
                    <div className="http-tools-section-title">Re-import diff</div>
                    <div className="http-tools-hint">
                      Compared against existing HTTP tools in this workspace.
                    </div>
                  </div>
                  <div className="http-tools-row wrap">
                    <span className="http-tools-chip is-success">
                      +{diffSummary.additions} additions
                    </span>
                    <span className="http-tools-chip is-warning">
                      ~{diffSummary.edits} edits
                    </span>
                    <span className="http-tools-chip is-danger">
                      −{diffSummary.removals} removals
                    </span>
                    <span className="http-tools-chip is-muted">
                      {diffSummary.unchanged} unchanged
                    </span>
                  </div>
                </div>
                {!diffSummary.hasChanges ? (
                  <div className="http-tools-hint">No tool changes detected.</div>
                ) : (
                  <details className="http-tools-details" open>
                    <summary>Show diff details</summary>
                    <div className="http-tools-diff-rows">
                      {flattenOpenApiDiff(preview.diff).map((row, index) => (
                        <div
                          className={cx("http-tools-diff-row", `is-${row.kind}`)}
                          key={`${row.kind}-${row.name}-${index}`}
                        >
                          <span className="http-tools-diff-kind">{row.kind}</span>
                          <span className="mono">{row.name}</span>
                          <span className="http-tools-hint">{row.detail}</span>
                        </div>
                      ))}
                    </div>
                  </details>
                )}
              </div>
            ) : null}
          </div>

          <div className="card card-pad">
            <div className="http-tools-section-head">
              <div>
                <div className="http-tools-panel-title">Operations</div>
                <div className="http-tools-hint">
                  {selected.size} selected · {visibleOperations.length} shown of{" "}
                  {preview.operations.length}
                </div>
              </div>
              <div className="http-tools-row wrap">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!canManage || visibleOperations.length === 0}
                  onClick={() => toggleVisible(true)}
                >
                  Select shown
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!canManage || visibleOperations.length === 0}
                  onClick={() => toggleVisible(false)}
                >
                  Clear shown
                </Button>
              </div>
            </div>

            <div className="http-tools-filter-row">
              <Input
                value={filters.search}
                disabled={!canManage}
                aria-label="Filter operations"
                placeholder="Search name, path, operation id…"
                onChange={(event) =>
                  setFilters((current) => ({ ...current, search: event.target.value }))
                }
              />
              <select
                className="http-tools-select"
                value={filters.method}
                disabled={!canManage}
                aria-label="Filter by method"
                onChange={(event) =>
                  setFilters((current) => ({
                    ...current,
                    method: event.target.value as "" | HttpActionMethod,
                  }))
                }
              >
                <option value="">All methods</option>
                {IMPORT_METHODS.map((method) => (
                  <option key={method} value={method}>
                    {method}
                  </option>
                ))}
              </select>
              <select
                className="http-tools-select"
                value={filters.tag}
                disabled={!canManage}
                aria-label="Filter by tag"
                onChange={(event) =>
                  setFilters((current) => ({ ...current, tag: event.target.value }))
                }
              >
                <option value="">All tags</option>
                {tagOptions.map((tag) => (
                  <option key={tag} value={tag}>
                    {tag}
                  </option>
                ))}
              </select>
            </div>

            {visibleOperations.length === 0 ? (
              <Notice tone="info">
                No operations match these filters.
                {selected.size > 0 ? ` ${selected.size} hidden operation(s) remain selected.` : ""}
              </Notice>
            ) : (
              <div className="http-tools-op-groups">
                {visibleGroups.map((group) => {
                  const groupSelectedCount = group.operations.filter((op) =>
                    selected.has(op.name),
                  ).length;
                  const groupAll = groupSelectedCount === group.operations.length;
                  return (
                    <div className="http-tools-op-group" key={group.tag}>
                      <div className="http-tools-op-group-head">
                        <div className="http-tools-row">
                          <Checkbox
                            aria-label={`Select tag ${group.tag}`}
                            checked={
                              groupAll ? true : groupSelectedCount > 0 ? "indeterminate" : false
                            }
                            disabled={!canManage}
                            onCheckedChange={(checked) => toggleGroup(group.operations, checked === true)}
                          />
                          <span className="http-tools-op-tag">{group.tag}</span>
                          <span className="http-tools-hint">
                            {groupSelectedCount}/{group.operations.length} selected
                          </span>
                        </div>
                      </div>
                      <div className="http-tools-op-list">
                        {group.operations.map((operation) => {
                          const checked = selected.has(operation.name);
                          return (
                            <div
                              className={cx("http-tools-op-row", checked && "is-selected")}
                              key={operation.name}
                            >
                              <Checkbox
                                aria-label={`Select operation ${operation.name}`}
                                checked={checked}
                                disabled={!canManage}
                                onCheckedChange={(next) =>
                                  toggleOperation(operation.name, next === true)
                                }
                              />
                              <div className="http-tools-op-main">
                                <div className="http-tools-op-title-row">
                                  <span className={cx("http-tools-method", `is-${operation.method.toLowerCase()}`)}>
                                    {operation.method}
                                  </span>
                                  <span className="mono http-tools-op-name">{operation.name}</span>
                                  {operation.baseName !== operation.name ? (
                                    <span className="http-tools-chip is-muted">
                                      from {operation.baseName}
                                    </span>
                                  ) : null}
                                  <span className="http-tools-op-path mono">{operation.path}</span>
                                  <StatusPill
                                    status={operation.risk}
                                    tone={operation.risk === "read" ? "info" : "warning"}
                                    label={operation.risk}
                                  />
                                  {operation.requiresApproval ? (
                                    <span className="http-tools-chip is-warning">Approval</span>
                                  ) : null}
                                  {operation.deprecated ? (
                                    <span className="http-tools-chip is-danger">Deprecated</span>
                                  ) : null}
                                </div>
                                <div className="http-tools-hint">
                                  {operation.summary || operation.description}
                                </div>
                                {operation.unresolvedMappings.length > 0 ||
                                operation.warnings.length > 0 ? (
                                  <details className="http-tools-details http-tools-op-details">
                                    <summary>
                                      {operation.unresolvedMappings.length} unresolved mapping
                                      {operation.unresolvedMappings.length === 1 ? "" : "s"} ·{" "}
                                      {operation.warnings.length} warning
                                      {operation.warnings.length === 1 ? "" : "s"}
                                    </summary>
                                    <ul className="http-tools-error-list">
                                      {operation.unresolvedMappings.map((mapping, index) => (
                                        <li key={`unresolved-${mapping.location}-${mapping.name}-${index}`}>
                                          <span className="http-tools-chip is-muted">
                                            {mapping.location}:{mapping.name}
                                          </span>{" "}
                                          {mapping.message}
                                        </li>
                                      ))}
                                      {operation.warnings.map((warning, index) => (
                                        <li key={`warning-${warning.code}-${index}`}>
                                          <span className="http-tools-chip is-muted">
                                            {warning.code}
                                          </span>{" "}
                                          {warning.message}
                                        </li>
                                      ))}
                                    </ul>
                                  </details>
                                ) : null}
                              </div>
                              <div className="http-tools-op-actions">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  disabled={!canManage}
                                  onClick={() =>
                                    onOpenInEditor(
                                      {
                                        name: operation.name,
                                        description: operation.description,
                                        risk: operation.risk,
                                        requiresApproval: operation.requiresApproval,
                                        httpAction: operation.draft,
                                        ...(connectionMode === "existing" && connectionId.trim()
                                          ? { connectionId: connectionId.trim() }
                                          : { url: operation.url }),
                                      },
                                      `OpenAPI ${operation.method} ${operation.path}`,
                                    )
                                  }
                                >
                                  <Icon name="CodeXml" size={13} /> Open in editor
                                </Button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="card card-pad http-tools-commit-card">
            <div className="http-tools-section-head">
              <div>
                <div className="http-tools-panel-title">Commit import</div>
                <div className="http-tools-hint">
                  {selected.size} operation{selected.size === 1 ? "" : "s"} selected
                  {selectedWriteCount > 0
                    ? ` · ${selectedWriteCount} non-read (approval and retry rules apply)`
                    : ""}
                  . New tools are published as version 1; existing names receive a new draft
                  version.
                </div>
              </div>
              <Button
                type="button"
                variant="default"
                disabled={!canManage || commitBusy || previewing || selected.size === 0}
                onClick={() => void handleCommit()}
              >
                <Icon name="Upload" size={14} />
                {commitBusy
                  ? "Importing…"
                  : `Commit selected ${selected.size} tool${selected.size === 1 ? "" : "s"}`}
              </Button>
            </div>
            <ImportCommitControls
              connections={connections}
              connectionId={connectionId}
              onConnectionChange={setConnectionId}
              connectionMode={connectionMode}
              onConnectionModeChange={handleConnectionModeChange}
              inlineConnection={{
                form: inlineDraft.form,
                errors: inlineDraft.errors,
                onChange: inlineDraft.setForm,
              }}
              writeRetry={writeRetry}
              onWriteRetryChange={setWriteRetry}
              idempotencyHeader={idempotencyHeader}
              onIdempotencyHeaderChange={setIdempotencyHeader}
              writeCount={selectedWriteCount}
              disabled={!canManage || commitBusy || previewing}
            />
            {commitError ? (
              <Notice tone="error" role="alert">
                {commitError}
              </Notice>
            ) : null}
            {commitResult ? (
              <Notice tone="success">
                <div className="http-tools-section-title">Import complete</div>
                {commitResult.connection ? (
                  <div className="http-tools-result-list">
                    <strong>Connection:</strong> {commitResult.connection.name} —{" "}
                    {commitResult.connection.baseUrl}
                  </div>
                ) : null}
                {commitResult.created.length > 0 ? (
                  <div className="http-tools-result-list">
                    <strong>Created:</strong>{" "}
                    {commitResult.created
                      .map((entry) => `${entry.name} (v${entry.version})`)
                      .join(", ")}
                  </div>
                ) : null}
                {commitResult.updated.length > 0 ? (
                  <div className="http-tools-result-list">
                    <strong>Updated:</strong>{" "}
                    {commitResult.updated
                      .map((entry) => `${entry.name} (v${entry.version})`)
                      .join(", ")}
                  </div>
                ) : null}
                {commitResult.created.length === 0 && commitResult.updated.length === 0 ? (
                  <div>No tools were changed.</div>
                ) : null}
              </Notice>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}
