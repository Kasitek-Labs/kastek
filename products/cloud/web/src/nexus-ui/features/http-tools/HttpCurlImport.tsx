"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Field, TextField } from "@kasitek-labs/ui/fields";
import { Icon } from "@kasitek-labs/ui/icons";
import { Input } from "@kasitek-labs/ui/input";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { errorMessage } from "../../api";
import { cx } from "../../primitives";
import { ImportCommitControls } from "./ImportCommitControls";
import { useInlineConnectionForm } from "./InlineConnectionForm";
import { redactSensitiveText, suggestedConnectionFromCurl } from "./connectionHelpers";
import type { HttpToolsApi } from "./api";
import {
  buildCurlCommitOperation,
  buildCurlLiteralRows,
  curlCommandSummary,
  defaultCurlPromotionSelection,
  selectedCurlPromotions,
  type CurlLiteralRow,
} from "./importHelpers";
import type {
  CurlImportPreviewResponse,
  CurlPromotion,
  HttpActionDraft,
  HttpConnectionView,
  ImportCommitResponse,
} from "./types";

export interface HttpCurlImportProps {
  api: HttpToolsApi;
  connections: HttpConnectionView[];
  canManage: boolean;
  pushToast: (message: string, tone?: "success" | "info" | "danger") => void;
  onChanged: () => void | Promise<void>;
  onConnectionCreated?: (connection: HttpConnectionView) => void | Promise<void>;
  onOpenInEditor: (draft: HttpActionDraft, sourceLabel?: string) => void;
}

const LOCATION_LABELS: Record<CurlPromotion["location"], string> = {
  path: "Path segment",
  query: "Query parameter",
  header: "Header",
  body: "Body field",
};

export function HttpCurlImport({
  api,
  connections,
  canManage,
  pushToast,
  onChanged,
  onConnectionCreated,
  onOpenInEditor,
}: HttpCurlImportProps) {
  const [command, setCommand] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [preview, setPreview] = useState<CurlImportPreviewResponse | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState<"analyze" | "promote" | null>(null);
  const [promotedCount, setPromotedCount] = useState(0);
  const [literalRows, setLiteralRows] = useState<CurlLiteralRow[]>([]);
  const [selectedLiterals, setSelectedLiterals] = useState<Set<string>>(new Set());
  const [inputNameOverrides, setInputNameOverrides] = useState<Record<string, string>>({});
  const [connectionId, setConnectionId] = useState("");
  const [connectionMode, setConnectionMode] = useState<"existing" | "inline">("existing");
  const inlineDraft = useInlineConnectionForm();
  const [writeRetry, setWriteRetry] = useState<"manual" | "deduplicated">("manual");
  const [idempotencyHeader, setIdempotencyHeader] = useState("Idempotency-Key");
  const [commitBusy, setCommitBusy] = useState(false);
  const [commitError, setCommitError] = useState<string | null>(null);
  const [commitResult, setCommitResult] = useState<ImportCommitResponse | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const runPreview = async (promotions: CurlPromotion[] | null) => {
    const trimmed = command.trim();
    if (!trimmed) {
      setPreviewError("Paste a cURL command to analyze.");
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = seqRef.current + 1;
    seqRef.current = seq;
    setPreviewing(promotions === null ? "analyze" : "promote");
    setPreviewError(null);
    setCommitError(null);
    setCommitResult(null);
    try {
      const response = await api.previewCurl(
        {
          command: trimmed,
          ...(promotions && promotions.length > 0 ? { promoteInputs: promotions } : {}),
          ...(name.trim() ? { name: name.trim() } : {}),
          ...(description.trim() ? { description: description.trim() } : {}),
        },
        controller.signal,
      );
      if (controller.signal.aborted || seqRef.current !== seq) return;
      const rows = buildCurlLiteralRows(response);
      setPreview(response);
      setLiteralRows(rows);
      if (promotions === null) {
        setSelectedLiterals(defaultCurlPromotionSelection(response));
        setInputNameOverrides(
          Object.fromEntries(
            rows.map((row) => [row.id, row.promotion.inputName ?? row.suggestedName]),
          ),
        );
        setPromotedCount(0);
      } else {
        setPromotedCount(promotions.length);
        setSelectedLiterals(new Set());
        setInputNameOverrides(
          Object.fromEntries(
            rows.map((row) => [row.id, row.promotion.inputName ?? row.suggestedName]),
          ),
        );
        setName(response.name);
        if (response.description && !description.trim()) {
          setDescription(response.description);
        }
        pushToast(
          `Promoted ${promotions.length} literal${promotions.length === 1 ? "" : "s"} to typed inputs.`,
          "success",
        );
      }
      if (connectionMode === "existing" && !connectionId) {
        try {
          const origin = new URL(response.url).origin;
          const matches = connections.filter((connection) => {
            try {
              return new URL(connection.baseUrl).origin === origin;
            } catch {
              return false;
            }
          });
          if (matches.length === 1) setConnectionId(matches[0]!.id);
        } catch {
          // Leave connection unset for malformed URLs; the editor/test flow will surface it.
        }
      }
    } catch (cause) {
      if (controller.signal.aborted) return;
      setPreviewError(redactSensitiveText(errorMessage(cause)));
    } finally {
      if (seqRef.current === seq) setPreviewing(null);
    }
  };

  const handlePromote = () => {
    const promotions = selectedCurlPromotions(
      literalRows.map((row) => ({
        ...row,
        promotion: {
          ...row.promotion,
          ...(inputNameOverrides[row.id]?.trim()
            ? { inputName: inputNameOverrides[row.id]!.trim() }
            : {}),
        },
      })),
      selectedLiterals,
    );
    if (promotions.length === 0) return;
    void runPreview(promotions);
  };

  const handleConnectionModeChange = (mode: "existing" | "inline") => {
    setCommitError(null);
    if (mode === "existing") {
      inlineDraft.clearSecrets();
      setConnectionMode("existing");
      return;
    }
    setConnectionMode("inline");
    if (preview) {
      inlineDraft.setForm((current) => {
        if (current.baseUrl.trim()) return current;
        try {
          return { ...current, baseUrl: new URL(preview.url).origin };
        } catch {
          return current;
        }
      });
    }
  };

  const applyDetectedAuthSuggestion = () => {
    if (!preview) return;
    inlineDraft.setForm((current) =>
      suggestedConnectionFromCurl(current, preview.detectedAuth, preview.url),
    );
    setConnectionMode("inline");
    setCommitError(null);
  };

  const handleCommit = async () => {
    if (!preview) return;
    const inlineMode = connectionMode === "inline";
    const inlinePayload = inlineMode ? inlineDraft.validate() : null;
    if (inlineMode && !inlinePayload) {
      setCommitError("Fix the inline connection fields before importing.");
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setCommitBusy(true);
    setCommitError(null);
    setCommitResult(null);
    try {
      const operation = buildCurlCommitOperation(preview, {
        writeRetry,
        idempotencyHeader,
        hasConnection: inlineMode || connectionId.trim().length > 0,
      });
      const result = await api.commitImport(
        {
          ...(inlinePayload
            ? { connection: inlinePayload }
            : connectionId.trim()
              ? { connectionId: connectionId.trim() }
              : {}),
          operations: [operation],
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
        `Imported cURL action as “${preview.name}” (${result.created.length > 0 ? `version ${result.created[0]?.version ?? 1}` : `version ${result.updated[0]?.version ?? "new"}`})${result.connection ? ` and created connection “${result.connection.name}”` : ""}.`,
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

  const handleOpenInEditor = () => {
    if (!preview) return;
    const draft: HttpActionDraft = {
      name: preview.name,
      description: preview.description,
      risk: preview.risk,
      requiresApproval: preview.requiresApproval,
      httpAction: preview.draft,
      ...(connectionMode === "existing" && connectionId.trim()
        ? { connectionId: connectionId.trim() }
        : { url: preview.url }),
    };
    onOpenInEditor(draft, "cURL import");
  };

  const busy = previewing !== null || commitBusy;

  return (
    <div className="stack http-tools-import">
      <div className="card card-pad">
        <div className="http-tools-panel-title">Import from cURL</div>
        <div className="http-tools-hint">
          Paste a cURL command. The server parser safely detects method, URL, headers, body, and
          auth metadata, masks secrets before returning the preview, and lets you promote example
          literals into typed inputs.
        </div>
        {!canManage ? (
          <Notice tone="info">
            Read-only: analyzing and importing cURL commands requires the workspace tools write
            permission or admin role.
          </Notice>
        ) : null}
        <div className="http-tools-import-source">
          <label className="http-tools-field-label" htmlFor="http-tools-curl-command">
            cURL command
          </label>
          <Textarea
            id="http-tools-curl-command"
            className="http-tools-json-input mono"
            rows={6}
            spellCheck={false}
            value={command}
            disabled={busy || !canManage}
            placeholder={'curl -X POST https://api.example.com/v1/tickets \\\n  -H "Authorization: Bearer $TOKEN" \\\n  -H "Content-Type: application/json" \\\n  -d \'{"title":"Example"}\''}
            onChange={(event) => {
              setCommand(event.target.value);
              setPreviewError(null);
            }}
          />
          <div className="http-tools-hint">
            Raw cURL may contain credentials: it is sent only to the parser preview endpoint and is
            never echoed back in diagnostics or stored in browser storage.
          </div>
        </div>
        <div className="http-tools-grid-2">
          <TextField
            label="Action name (optional override)"
            value={name}
            disabled={busy || !canManage}
            placeholder="create_ticket"
            autoComplete="off"
            onChange={(event) => setName(event.target.value)}
          />
          <TextField
            label="Description (optional)"
            value={description}
            disabled={busy || !canManage}
            placeholder="Create a support ticket"
            autoComplete="off"
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>
        {previewError ? (
          <Notice tone="error" role="alert">
            {previewError}
          </Notice>
        ) : null}
        <div className="http-tools-row wrap http-tools-form-actions">
          <Button
            type="button"
            variant="default"
            disabled={busy || !canManage}
            onClick={() => void runPreview(null)}
          >
            <Icon name="Terminal" size={14} />
            {previewing === "analyze" ? "Analyzing…" : preview ? "Analyze again" : "Analyze command"}
          </Button>
          {preview ? (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setPreview(null);
                setLiteralRows([]);
                setSelectedLiterals(new Set());
                setPromotedCount(0);
                setCommitError(null);
                setCommitResult(null);
                inlineDraft.reset();
                setConnectionMode("existing");
              }}
            >
              Clear preview
            </Button>
          ) : null}
        </div>
      </div>

      {preview ? (
        <>
          <div className="card card-pad">
            <div className="http-tools-section-head">
              <div>
                <div className="http-tools-panel-title">
                  <span className={cx("http-tools-method", `is-${preview.maskedRequest.method.toLowerCase()}`)}>
                    {preview.maskedRequest.method}
                  </span>{" "}
                  <span className="mono">{preview.name}</span>
                </div>
                <div className="http-tools-hint">
                  {curlCommandSummary(preview)} ·{" "}
                  <span className="mono">{preview.url}</span>
                </div>
              </div>
              <div className="http-tools-row wrap">
                <StatusPill
                  status={preview.risk}
                  tone={preview.risk === "read" ? "info" : "warning"}
                  label={`Risk: ${preview.risk}`}
                />
                {preview.requiresApproval ? (
                  <span className="http-tools-chip is-warning">Approval required</span>
                ) : (
                  <span className="http-tools-chip is-muted">No approval</span>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy || !canManage}
                  onClick={handleOpenInEditor}
                >
                  <Icon name="CodeXml" size={13} /> Open in editor
                </Button>
              </div>
            </div>

            {preview.detectedAuth.length > 0 ? (
              <Notice tone="warning">
                <div className="http-tools-section-title">Detected credentials (redacted)</div>
                <div className="http-tools-detect-auth">
                  {preview.detectedAuth.map((auth, index) => (
                    <span className="http-tools-chip" key={`${auth.type}-${auth.name}-${index}`}>
                      {auth.type} · {auth.location} · {auth.name}
                      {auth.username ? ` · user ${auth.username}` : ""}
                    </span>
                  ))}
                </div>
                <div className="http-tools-hint">
                  Secrets are not shown and were removed from the preview. Enter the detected
                  credential in a write-only named connection: it is sent only when committing and
                  is never shown again or stored in browser storage. Importing without credentials
                  leaves the action unauthenticated; a named connection also supports rotation.
                </div>
                {canManage ? (
                  <div className="http-tools-row wrap" style={{ marginTop: 8 }}>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={applyDetectedAuthSuggestion}
                    >
                      <Icon name="KeyRound" size={13} /> Set up named connection
                    </Button>
                  </div>
                ) : null}
              </Notice>
            ) : null}

            {preview.warnings.length > 0 ? (
              <Notice tone="warning">
                <ul className="http-tools-error-list">
                  {preview.warnings.map((warning, index) => (
                    <li key={`${warning.code}-${index}`}>
                      <span className="http-tools-chip is-muted">{warning.code}</span>{" "}
                      {redactSensitiveText(warning.message)}
                    </li>
                  ))}
                </ul>
              </Notice>
            ) : null}

            <div className="http-tools-section-block">
              <div className="http-tools-section-title">Masked request</div>
              <div className="http-tools-masked">
                <div className="http-tools-request-line">
                  <span className="http-tools-method">{preview.maskedRequest.method}</span>
                  <span className="mono http-tools-request-url">{preview.maskedRequest.url}</span>
                </div>
                {Object.keys(preview.maskedRequest.queryParams).length > 0 ? (
                  <div className="http-tools-kv">
                    <div className="http-tools-kv-label">Query parameters</div>
                    <div className="http-tools-kv-rows">
                      {Object.entries(preview.maskedRequest.queryParams).map(([key, value]) => (
                        <div className="http-tools-kv-row" key={key}>
                          <span className="mono http-tools-kv-key">{key}</span>
                          <span className="mono http-tools-kv-value">{redactSensitiveText(value)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
                {Object.keys(preview.maskedRequest.headers).length > 0 ? (
                  <div className="http-tools-kv">
                    <div className="http-tools-kv-label">Headers</div>
                    <div className="http-tools-kv-rows">
                      {Object.entries(preview.maskedRequest.headers).map(([key, value]) => (
                        <div className="http-tools-kv-row" key={key}>
                          <span className="mono http-tools-kv-key">{key}</span>
                          <span className="mono http-tools-kv-value">{redactSensitiveText(value)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
                {preview.maskedRequest.body !== undefined ? (
                  <div className="http-tools-kv">
                    <div className="http-tools-kv-label">
                      Body ({preview.maskedRequest.bodyMode})
                    </div>
                    <pre className="http-tools-pre">
                      {redactSensitiveText(
                        typeof preview.maskedRequest.body === "string"
                          ? preview.maskedRequest.body
                          : JSON.stringify(preview.maskedRequest.body, null, 2),
                      )}
                    </pre>
                  </div>
                ) : null}
              </div>
            </div>
          </div>

          <div className="card card-pad">
            <div className="http-tools-section-head">
              <div>
                <div className="http-tools-panel-title">Example literals → inputs</div>
                <div className="http-tools-hint">
                  Promote path segments, query parameters, headers, and body fields into typed
                  inputs instead of baking example values into fixed literals.
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="default"
                disabled={busy || !canManage || selectedLiterals.size === 0}
                onClick={handlePromote}
              >
                <Icon name="Upload" size={13} />
                {previewing === "promote"
                  ? "Promoting…"
                  : `Promote selected ${selectedLiterals.size} to inputs`}
              </Button>
            </div>
            {promotedCount > 0 && previewing !== "promote" ? (
              <Notice tone="success">
                Promoted {promotedCount} literal{promotedCount === 1 ? "" : "s"} into declared
                inputs on the action draft.
              </Notice>
            ) : null}
            {literalRows.length === 0 ? (
              <Notice tone="info">
                No remaining example literals. All request values are mapped to inputs or resolved
                from the request template.
              </Notice>
            ) : (
              <div className="http-tools-literal-list">
                {literalRows.map((row) => {
                  const checked = selectedLiterals.has(row.id);
                  return (
                    <div
                      className={cx("http-tools-literal-row", checked && "is-selected")}
                      key={row.id}
                    >
                      <Checkbox
                        aria-label={`Promote ${LOCATION_LABELS[row.location]} ${row.key}`}
                        checked={checked}
                        disabled={busy || !canManage}
                        onCheckedChange={(next) => {
                          setSelectedLiterals((current) => {
                            const updated = new Set(current);
                            if (next === true) updated.add(row.id);
                            else updated.delete(row.id);
                            return updated;
                          });
                        }}
                      />
                      <span className="http-tools-chip is-muted">{LOCATION_LABELS[row.location]}</span>
                      <span className="mono http-tools-literal-key">{row.key}</span>
                      <span className="mono http-tools-literal-value">{row.valueText}</span>
                      {checked ? (
                        <Field label="Input name" className="http-tools-field http-tools-literal-name">
                          <Input
                            value={inputNameOverrides[row.id] ?? row.promotion.inputName ?? row.suggestedName}
                            disabled={busy || !canManage}
                            aria-label={`Input name for ${row.key}`}
                            placeholder={row.suggestedName}
                            onChange={(event) =>
                              setInputNameOverrides((current) => ({
                                ...current,
                                [row.id]: event.target.value,
                              }))
                            }
                          />
                        </Field>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="card card-pad http-tools-commit-card">
            <div className="http-tools-section-head">
              <div>
                <div className="http-tools-panel-title">Commit cURL import</div>
                <div className="http-tools-hint">
                  Saves one HTTP tool from the analyzed command. Existing tool names receive a new
                  draft version.
                </div>
              </div>
              <Button
                type="button"
                variant="default"
                disabled={busy || !canManage}
                onClick={() => void handleCommit()}
              >
                <Icon name="Upload" size={14} />
                {commitBusy ? "Importing…" : `Import “${preview.name}”`}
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
              writeCount={preview.risk !== "read" ? 1 : 0}
              disabled={busy || !canManage}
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
                    Connection: {commitResult.connection.name} —{" "}
                    {commitResult.connection.baseUrl}
                  </div>
                ) : null}
                {commitResult.created.length > 0 ? (
                  <div className="http-tools-result-list">
                    Created:{" "}
                    {commitResult.created
                      .map((entry) => `${entry.name} (v${entry.version})`)
                      .join(", ")}
                  </div>
                ) : null}
                {commitResult.updated.length > 0 ? (
                  <div className="http-tools-result-list">
                    Updated:{" "}
                    {commitResult.updated
                      .map((entry) => `${entry.name} (v${entry.version})`)
                      .join(", ")}
                  </div>
                ) : null}
              </Notice>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}
