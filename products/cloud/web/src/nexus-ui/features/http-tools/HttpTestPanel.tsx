"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { ConfirmDialog } from "@kasitek-labs/ui/confirm-dialog";
import { Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Icon } from "@kasitek-labs/ui/icons";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { errorMessage } from "../../api";
import { EmptyState, cx } from "../../primitives";
import {
  buildSelectedOutput,
  defaultRiskForMethod,
  flattenProjectedOutput,
  formatJson,
  sampleArgsFromInputFields,
} from "./actionHelpers";
import {
  redactSensitiveText,
  testOutcomeGuidance,
  type TestOutcomeGuidance,
} from "./connectionHelpers";
import type { HttpToolsApi } from "./api";
import type {
  HttpActionDraft,
  HttpActionTestResponse,
  HttpActionValidateResponse,
  HttpToolRisk,
} from "./types";

export interface HttpTestPanelProps {
  api: HttpToolsApi;
  draft: HttpActionDraft | null;
  canManage: boolean;
  pushToast: (message: string, tone?: "success" | "info" | "danger") => void;
  onOpenEditor?: () => void;
}

function copyToClipboard(
  text: string,
  label: string,
  pushToast: (message: string, tone?: "success" | "info" | "danger") => void,
) {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).then(
        () => pushToast(`${label} copied.`, "success"),
        () => pushToast("Clipboard is unavailable in this browser.", "danger"),
      );
      return;
    }
  } catch {
    // Fall through to unavailable toast.
  }
  pushToast("Clipboard is unavailable in this browser.", "danger");
}

export function HttpTestPanel({
  api,
  draft,
  canManage,
  pushToast,
  onOpenEditor,
}: HttpTestPanelProps) {
  const [sampleArgsText, setSampleArgsText] = useState("{}");
  const [argsError, setArgsError] = useState<string | null>(null);
  const [validation, setValidation] = useState<HttpActionValidateResponse | null>(null);
  const [validating, setValidating] = useState(false);
  const [validateError, setValidateError] = useState<string | null>(null);
  const [result, setResult] = useState<HttpActionTestResponse | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [outcomeGuidance, setOutcomeGuidance] = useState<TestOutcomeGuidance | null>(null);
  const [reconcileConfirmed, setReconcileConfirmed] = useState(false);
  const [testBusy, setTestBusy] = useState<"preview" | "live" | null>(null);
  const [confirmLiveOpen, setConfirmLiveOpen] = useState(false);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const abortRef = useRef<AbortController | null>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    abortRef.current?.abort();
    seqRef.current += 1;
    setResult(null);
    setTestError(null);
    setOutcomeGuidance(null);
    setReconcileConfirmed(false);
    setValidation(null);
    setValidateError(null);
    setArgsError(null);
    setTestBusy(null);
    setValidating(false);
    setConfirmLiveOpen(false);
    setSelectedPaths(new Set());
    if (draft) {
      setSampleArgsText(
        JSON.stringify(sampleArgsFromInputFields(draft.httpAction.inputs ?? []), null, 2),
      );
    } else {
      setSampleArgsText("{}");
    }
  }, [draft]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const effectiveRisk: HttpToolRisk = validation?.compiled?.risk
    ? validation.compiled.risk
    : draft
      ? draft.risk ?? defaultRiskForMethod(draft.httpAction.method)
      : "read";
  const requiresApproval =
    validation?.compiled?.requiresApproval ??
    draft?.requiresApproval ??
    effectiveRisk !== "read";
  const isWrite = effectiveRisk !== "read";
  const liveWriteBlocked =
    isWrite && outcomeGuidance?.uncertainWrite === true && !reconcileConfirmed;

  const parseSampleArgs = useCallback((): Record<string, unknown> | null => {
    if (!sampleArgsText.trim()) {
      setArgsError(null);
      return {};
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(sampleArgsText);
    } catch (cause) {
      setArgsError(
        `Sample arguments are not valid JSON: ${cause instanceof Error ? cause.message : "parse error"}`,
      );
      return null;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      setArgsError("Sample arguments must be a JSON object.");
      return null;
    }
    setArgsError(null);
    return parsed as Record<string, unknown>;
  }, [sampleArgsText]);

  const runValidate = async () => {
    if (!draft) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = seqRef.current + 1;
    seqRef.current = seq;
    setValidating(true);
    setValidateError(null);
    try {
      const response = await api.validateAction(draft, controller.signal);
      if (controller.signal.aborted || seqRef.current !== seq) return;
      setValidation(response);
    } catch (cause) {
      if (controller.signal.aborted) return;
      setValidateError(redactSensitiveText(errorMessage(cause)));
    } finally {
      if (seqRef.current === seq) setValidating(false);
    }
  };

  const runTest = async (executeLive: boolean, confirmWrite: boolean) => {
    if (!draft) return;
    const sampleArgs = parseSampleArgs();
    if (!sampleArgs) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = seqRef.current + 1;
    seqRef.current = seq;
    setTestBusy(executeLive ? "live" : "preview");
    setTestError(null);
    setResult(null);
    setSelectedPaths(new Set());
    if (executeLive) {
      setOutcomeGuidance(null);
      setReconcileConfirmed(false);
    }
    try {
      const response = await api.testAction(
        draft,
        { sampleArgs, executeLive, confirmWrite },
        controller.signal,
      );
      if (controller.signal.aborted || seqRef.current !== seq) return;
      setResult(response);
      if (executeLive) {
        const guidance = testOutcomeGuidance({
          mode: response.mode,
          ok: response.ok,
          risk: effectiveRisk,
          errorCode: response.error?.code ?? null,
          statusCode: response.statusCode,
        });
        setOutcomeGuidance(guidance);
        if (guidance?.uncertainWrite) setReconcileConfirmed(false);
      }
      if (response.mode === "live") {
        pushToast(
          response.ok
            ? `Live request completed${response.statusCode !== null ? ` (HTTP ${response.statusCode})` : ""}.`
            : "Live request failed.",
          response.ok ? "success" : "danger",
        );
      }
    } catch (cause) {
      if (controller.signal.aborted) return;
      setTestError(redactSensitiveText(errorMessage(cause)));
      if (executeLive) {
        const guidance = testOutcomeGuidance({
          mode: "live",
          ok: false,
          risk: effectiveRisk,
          errorCode: "HTTP_NETWORK_ERROR",
        });
        setOutcomeGuidance(guidance);
        if (guidance?.uncertainWrite) setReconcileConfirmed(false);
      }
    } finally {
      if (seqRef.current === seq) setTestBusy(null);
    }
  };

  const cancelTest = () => {
    abortRef.current?.abort();
    seqRef.current += 1;
    setValidating(false);
    setTestBusy(null);
    setTestError("Test cancelled.");
    const guidance = testOutcomeGuidance({
      mode: testBusy === "live" ? "live" : "preview",
      ok: false, risk: effectiveRisk, errorCode: "HTTP_ABORTED",
    });
    setOutcomeGuidance(guidance);
    if (guidance?.uncertainWrite) setReconcileConfirmed(false);
  };

  const requestLive = () => {
    if (!draft || liveWriteBlocked) return;
    if (!parseSampleArgs()) return;
    if (isWrite) {
      setConfirmLiveOpen(true);
      return;
    }
    void runTest(true, false);
  };

  const projectedRows = useMemo(
    () => flattenProjectedOutput(result?.projectedOutput),
    [result],
  );

  if (!draft) {
    return (
      <div className="http-tools-empty card">
        <EmptyState
          icon={<Icon name="FlaskConical" size={20} />}
          title="Nothing to test yet"
          description="Open a saved HTTP tool or create an action draft, then return here to validate, preview the masked request, and run an explicitly confirmed live request."
          action={
            onOpenEditor ? (
              <Button type="button" variant="outline" onClick={onOpenEditor}>
                <Icon name="CodeXml" size={14} /> Go to actions
              </Button>
            ) : undefined
          }
        />
      </div>
    );
  }

  const masked = result?.maskedRequest;
  const selectedOutput =
    result && selectedPaths.size > 0
      ? buildSelectedOutput(projectedRows, selectedPaths)
      : result
        ? result.projectedOutput
        : null;

  return (
    <div className="stack http-tools-test-panel">
      <div className="card card-pad http-tools-test-head">
        <div className="http-tools-test-head-row">
          <div>
            <div className="http-tools-panel-title">
              Test <span className="mono">{draft.name || "http_action"}</span>
            </div>
            <div className="http-tools-hint">
              {draft.httpAction.method} <span className="mono">{draft.httpAction.pathTemplate}</span>
              {draft.connectionId ? " · via named connection" : " · direct URL (no named connection)"}
            </div>
          </div>
          <div className="http-tools-row wrap">
            <StatusPill
              status={effectiveRisk}
              tone={isWrite ? "warning" : "info"}
              label={`Risk: ${effectiveRisk}`}
            />
            {requiresApproval ? (
              <StatusPill status="requires_approval" tone="warning" label="Approval required" />
            ) : (
              <StatusPill status="no_approval" tone="success" label="No approval required" />
            )}
          </div>
        </div>
        {!canManage ? (
          <Notice tone="info">
            Read-only: validating and testing HTTP actions requires the workspace tools write
            permission or admin role.
          </Notice>
        ) : null}
        {isWrite ? (
          <Notice tone="warning">
            Live testing this action sends a real <strong>{draft.httpAction.method}</strong> request
            with side effects. You must confirm each live write explicitly, this panel never retries
            a write automatically, and the saved tool still requires server-side approval when
            approval is enforced.
          </Notice>
        ) : null}
      </div>

      <div className="http-tools-test-grid">
        <form
          className="card card-pad http-tools-test-form"
          onSubmit={(event) => {
            event.preventDefault();
            void runValidate();
          }}
        >
          <div className="http-tools-section-title">Validate &amp; sample arguments</div>
          <div className="http-tools-hint">
            Validate the draft with the server before saving. Sample arguments are used for the
            masked preview and live test; they are never stored.
          </div>
          {(draft.httpAction.inputs ?? []).length > 0 ? (
            <div className="http-tools-input-chips">
              {(draft.httpAction.inputs ?? []).map((input) => (
                <span className="http-tools-chip" key={input.name}>
                  <span className="mono">{input.name}</span>
                  <span className="http-tools-chip-meta">
                    {input.type}
                    {input.required ? " · required" : ""}
                  </span>
                </span>
              ))}
            </div>
          ) : (
            <div className="http-tools-hint">This action declares no inputs.</div>
          )}
          <label className="http-tools-field-label" htmlFor="http-tools-sample-args">
            Sample arguments (JSON)
          </label>
          <Textarea
            id="http-tools-sample-args"
            className="http-tools-json-input mono"
            rows={8}
            value={sampleArgsText}
            spellCheck={false}
            onChange={(event) => setSampleArgsText(event.target.value)}
            aria-invalid={argsError ? true : undefined}
          />
          {argsError ? (
            <div role="alert" className="http-tools-field-error">
              {argsError}
            </div>
          ) : null}
          <div className="http-tools-row wrap http-tools-form-actions">
            <Button
              type="submit"
              variant="outline"
              disabled={!canManage || validating || testBusy !== null}
            >
              <Icon name="ShieldCheck" size={14} />
              {validating ? "Validating…" : "Validate draft"}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={!canManage || testBusy !== null}
              onClick={() => setSampleArgsText(
                JSON.stringify(sampleArgsFromInputFields(draft.httpAction.inputs ?? []), null, 2),
              )}
            >
              Reset sample args
            </Button>
          </div>

          {validateError ? (
            <Notice tone="error" role="alert">
              {validateError}
            </Notice>
          ) : null}
          {validation ? (
            <div className="http-tools-validation-result">
              {validation.valid ? (
                <Notice tone="success">
                  Draft is valid.
                  {validation.compiled ? (
                    <>
                      {" "}
                      Compiled risk <strong>{validation.compiled.risk}</strong>
                      {validation.compiled.requiresApproval ? ", approval required" : ", no approval required"}.
                    </>
                  ) : null}
                </Notice>
              ) : (
                <Notice tone="error" role="alert">
                  Draft has {validation.errors.length} validation error
                  {validation.errors.length === 1 ? "" : "s"}.
                </Notice>
              )}
              {validation.inferredPathParams.length > 0 ? (
                <div className="http-tools-inline-note">
                  Inferred path parameters:{" "}
                  {validation.inferredPathParams.map((name) => (
                    <span className="http-tools-chip" key={name}>
                      <span className="mono">{name}</span>
                    </span>
                  ))}
                </div>
              ) : null}
              {validation.errors.length > 0 ? (
                <ul className="http-tools-error-list">
                  {validation.errors.map((issue, index) => (
                    <li key={`${issue.fieldPath}-${issue.code}-${index}`}>
                      <span className="mono">{issue.fieldPath || "httpAction"}</span>{" "}
                      <span className="http-tools-chip is-muted">{issue.code}</span> {issue.message}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </form>

        <div className="card card-pad http-tools-test-run">
          <div className="http-tools-section-title">Preview &amp; live test</div>
          <div className="http-tools-hint">
            Preview compiles the request and shows the masked request without sending network
            traffic. Live test sends the request to the approved destination.
          </div>
          <div className="http-tools-row wrap http-tools-form-actions">
            <Button
              type="button"
              variant="outline"
              disabled={!canManage || testBusy !== null}
              onClick={() => void runTest(false, false)}
            >
              <Icon name="Eye" size={14} />
              {testBusy === "preview" ? "Previewing…" : "Preview request"}
            </Button>
            <Button
              type="button"
              variant={isWrite ? "destructive" : "default"}
              disabled={!canManage || testBusy !== null || liveWriteBlocked}
              title={
                liveWriteBlocked
                  ? "Verify the destination and confirm reconciliation before sending another live write"
                  : undefined
              }
              onClick={requestLive}
            >
              <Icon name="Play" size={14} />
              {testBusy === "live" ? "Running live…" : isWrite ? "Run live write…" : "Run live test"}
            </Button>
          </div>
          {testBusy !== null || validating ? (
            <Button type="button" variant="outline" onClick={cancelTest}>Cancel test</Button>
          ) : null}
          {testBusy === "live" && isWrite ? (
            <div className="http-tools-hint">Waiting for explicit confirmation…</div>
          ) : null}
          {testError ? (
            <Notice tone="error" role="alert">
              {testError}
            </Notice>
          ) : null}
          {outcomeGuidance ? (
            <Notice tone="warning" title={outcomeGuidance.title}>
              <div>{outcomeGuidance.message}</div>
              {outcomeGuidance.uncertainWrite ? (
                <div className="http-tools-checkbox-row" style={{ marginTop: 8 }}>
                  <Checkbox
                    id="http-tools-reconcile-write"
                    checked={reconcileConfirmed}
                    onCheckedChange={(checked) => setReconcileConfirmed(checked === true)}
                  />
                  <label htmlFor="http-tools-reconcile-write">
                    I verified the destination state and want to explicitly send another live write.
                  </label>
                </div>
              ) : null}
            </Notice>
          ) : null}
          {!result ? (
            <div className="http-tools-hint">No test result yet for this draft.</div>
          ) : (
            <div className="http-tools-test-result-wrap">
              <div className="http-tools-row wrap">
                <StatusPill
                  status={result.ok ? "passed" : "failed"}
                  tone={result.ok ? "success" : "danger"}
                  label={result.ok ? "Test passed" : "Test failed"}
                />
                <span className="http-tools-chip">Mode: {result.mode}</span>
                {result.confirmationRequired ? (
                  <span className="http-tools-chip is-warning">Confirmation required</span>
                ) : null}
                {result.statusCode !== null ? (
                  <span className="http-tools-chip">HTTP {result.statusCode}</span>
                ) : (
                  <span className="http-tools-chip is-muted">No network call</span>
                )}
                <span className="http-tools-chip">{Math.round(result.durationMs)} ms</span>
              </div>
              {result.error ? (
                <Notice tone="error" role="alert">
                  <span className="mono">{result.error.code}</span>{" "}
                  {redactSensitiveText(result.error.message)}
                </Notice>
              ) : null}
              {result.confirmationRequired ? (
                <Notice tone="warning">
                  The server refused to execute a live write without explicit confirmation. Use
                  “Run live write…” and confirm to continue.
                </Notice>
              ) : null}
              {result.errors && result.errors.length > 0 ? (
                <Notice tone="error" role="alert">
                  <ul className="http-tools-error-list">
                    {result.errors.map((issue, index) => (
                      <li key={`${issue.fieldPath}-${issue.code}-${index}`}>
                        <span className="mono">{issue.fieldPath || "httpAction"}</span>{" "}
                        {issue.message}
                      </li>
                    ))}
                  </ul>
                </Notice>
              ) : null}

              <div className="http-tools-result-section">
                <div className="http-tools-section-head">
                  <div className="http-tools-section-title">Masked request</div>
                  {masked ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        copyToClipboard(
                          JSON.stringify(masked, null, 2),
                          "Masked request",
                          pushToast,
                        )
                      }
                    >
                      <Icon name="Copy" size={13} /> Copy
                    </Button>
                  ) : null}
                </div>
                {masked ? (
                  <div className="http-tools-masked">
                    <div className="http-tools-request-line">
                      <span className="http-tools-method">{masked.method}</span>
                      <span className="mono http-tools-request-url">{masked.url}</span>
                    </div>
                    <div className="http-tools-inline-note">
                      Risk: <strong>{masked.risk}</strong>
                      {masked.sideEffectWarning ? ` · ${masked.sideEffectWarning}` : ""}
                    </div>
                    {Object.keys(masked.headers).length > 0 ? (
                      <div className="http-tools-kv">
                        <div className="http-tools-kv-label">Headers</div>
                        <div className="http-tools-kv-rows">
                          {Object.entries(masked.headers).map(([key, value]) => (
                            <div className="http-tools-kv-row" key={key}>
                              <span className="mono http-tools-kv-key">{key}</span>
                              <span className="mono http-tools-kv-value">
                                {redactSensitiveText(value)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : null}
                    {masked.body !== null ? (
                      <div className="http-tools-kv">
                        <div className="http-tools-kv-label">Body</div>
                        <pre className="http-tools-pre">
                          {redactSensitiveText(formatJson(masked.body))}
                        </pre>
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="http-tools-hint">No masked request was produced.</div>
                )}
              </div>

              <div className="http-tools-result-section">
                <div className="http-tools-section-title">Diagnostics</div>
                <div className="http-tools-diagnostics">
                  <div>
                    <span className="http-tools-meta-label">Mode</span>
                    <span className="http-tools-meta-value">{result.mode}</span>
                  </div>
                  <div>
                    <span className="http-tools-meta-label">Status</span>
                    <span className="http-tools-meta-value">
                      {result.statusCode ?? "—"}
                    </span>
                  </div>
                  <div>
                    <span className="http-tools-meta-label">Duration</span>
                    <span className="http-tools-meta-value">{Math.round(result.durationMs)} ms</span>
                  </div>
                  <div>
                    <span className="http-tools-meta-label">Output validation</span>
                    <span className="http-tools-meta-value">
                      {result.outputValid === null
                        ? "Not evaluated"
                        : result.outputValid
                          ? "Valid"
                          : "Invalid"}
                    </span>
                  </div>
                </div>
                {result.outputErrors.length > 0 ? (
                  <Notice tone="error" role="alert">
                    <ul className="http-tools-error-list">
                      {result.outputErrors.map((message, index) => (
                        <li key={`${message}-${index}`}>{redactSensitiveText(message)}</li>
                      ))}
                    </ul>
                  </Notice>
                ) : null}
                {result.rawPreview !== null ? (
                  <details className="http-tools-details">
                    <summary>Raw response preview (redacted)</summary>
                    <pre className="http-tools-pre">
                      {redactSensitiveText(result.rawPreview)}
                    </pre>
                  </details>
                ) : null}
              </div>

              <div className="http-tools-result-section">
                <div className="http-tools-section-head">
                  <div className="http-tools-section-title">Projected output fields</div>
                  <div className="http-tools-row wrap">
                    {projectedRows.length > 0 ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={projectedRows.length === 0}
                          onClick={() =>
                            setSelectedPaths(
                              selectedPaths.size === projectedRows.length
                                ? new Set()
                                : new Set(projectedRows.map((row) => row.path)),
                            )
                          }
                        >
                          {selectedPaths.size === projectedRows.length ? "Clear" : "Select all"}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={selectedPaths.size === 0}
                          onClick={() => {
                            const selected = buildSelectedOutput(projectedRows, selectedPaths);
                            if (selected) {
                              copyToClipboard(
                                JSON.stringify(selected, null, 2),
                                "Selected output fields",
                                pushToast,
                              );
                            }
                          }}
                        >
                          <Icon name="Copy" size={13} /> Copy selected
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>
                {result.projectedOutput === null || result.projectedOutput === undefined ? (
                  <div className="http-tools-hint">No projected output was produced.</div>
                ) : projectedRows.length === 0 ? (
                  <div className="http-tools-hint">Projected output is empty.</div>
                ) : (
                  <div className="http-tools-output-fields">
                    {projectedRows.map((row) => {
                      const checked = selectedPaths.has(row.path);
                      return (
                        <div
                          className={cx("http-tools-output-row", checked && "is-selected")}
                          key={row.path}
                        >
                          <Checkbox
                            aria-label={`Select output field ${row.path}`}
                            checked={checked}
                            onCheckedChange={(next) => {
                              setSelectedPaths((current) => {
                                const updated = new Set(current);
                                if (next === true) updated.add(row.path);
                                else updated.delete(row.path);
                                return updated;
                              });
                            }}
                          />
                          <div className="http-tools-output-main">
                            <div className="http-tools-output-path-row">
                              <code className="http-tools-output-path">{row.path}</code>
                              <span className="http-tools-chip is-muted">{row.type}</span>
                            </div>
                            <div className="http-tools-output-value">{row.valueText}</div>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              copyToClipboard(row.valueText, `Value for ${row.path}`, pushToast)
                            }
                            title="Copy value"
                          >
                            <Icon name="Copy" size={13} />
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                )}
                {result.projectedOutput !== null &&
                result.projectedOutput !== undefined &&
                projectedRows.length > 0 ? (
                  <details className="http-tools-details">
                    <summary>
                      Selected projection preview
                      {selectedPaths.size > 0 ? ` (${selectedPaths.size} field${selectedPaths.size === 1 ? "" : "s"})` : " (all fields)"}
                    </summary>
                    <pre className="http-tools-pre">
                      {JSON.stringify(selectedOutput, null, 2)}
                    </pre>
                  </details>
                ) : null}
              </div>
            </div>
          )}
        </div>
      </div>

      {confirmLiveOpen ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open) setConfirmLiveOpen(false);
          }}
          title="Send live write request?"
          description={
            <>
              This will send a real <strong>{draft.httpAction.method}</strong> request to{" "}
              <span className="mono">{draft.httpAction.pathTemplate}</span>. Live write requests can
              create or change data at the destination.
            </>
          }
          confirmLabel="Send live request"
          cancelLabel="Cancel"
          danger
          busy={testBusy === "live"}
          busyLabel="Running live…"
          onConfirm={async () => {
            setConfirmLiveOpen(false);
            await runTest(true, true);
          }}
        >
          <div className="http-tools-dialog-body">
            <Notice tone="warning">
              Compiled risk is <strong>{effectiveRisk}</strong>.{" "}
              {requiresApproval
                ? "This tool requires approval before agents can call it; saving a tool version keeps that approval requirement."
                : "This tool does not require approval."}
            </Notice>
            <div className="http-tools-hint">
              The server validates the request, masks credentials in the response, and records an
              audit entry for the test. If the request times out or the connection drops, do not
              assume it failed: this panel will show reconciliation guidance and will not retry the
              write automatically.
            </div>
          </div>
        </ConfirmDialog>
      ) : null}
    </div>
  );
}
