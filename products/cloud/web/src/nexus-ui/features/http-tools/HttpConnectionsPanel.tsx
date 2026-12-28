"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { ConfirmDialog } from "@kasitek-labs/ui/confirm-dialog";
import { Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Field, TextField } from "@kasitek-labs/ui/fields";
import { Icon } from "@kasitek-labs/ui/icons";
import { EmptyState, cx } from "../../primitives";
import { isApiError, errorMessage } from "../../api";
import type { HttpToolsApi } from "./api";
import {
  connectionAuthSummary,
  dependenciesSummary,
  proofLabel,
  redactSensitiveText,
  testResultSummary,
  validateConnectionTestPath,
  verificationLabel,
  verificationTone,
} from "./connectionHelpers";
import { HttpConnectionEditor, type ConnectionEditorSubmit } from "./HttpConnectionEditor";
import type {
  HttpConnectionDependencies,
  HttpConnectionTestResult,
  HttpConnectionView,
} from "./types";

export interface HttpConnectionsPanelProps {
  api: HttpToolsApi;
  connections: HttpConnectionView[];
  loading: boolean;
  error: string | null;
  canManage: boolean;
  initialConnectionId?: string | null;
  onOpenConnection?: (applicationId: string) => void;
  onOpenAgent?: (agentId: string) => void;
  pushToast: (message: string, tone?: "success" | "info" | "danger") => void;
  onChanged: () => void | Promise<void>;
  reloadConnections: () => void;
}

type EditorState =
  | { mode: "create" }
  | { mode: "edit"; connection: HttpConnectionView }
  | { mode: "rotate"; connection: HttpConnectionView; dependencies: HttpConnectionDependencies | null }
  | null;

interface ConfirmState {
  kind: "rotate" | "delete";
  connection: HttpConnectionView;
  dependencies: HttpConnectionDependencies;
}

function dependencyCountText(dependencies: HttpConnectionDependencies): string {
  const summary = dependenciesSummary(dependencies);
  const parts: string[] = [];
  if (summary.toolCount > 0) parts.push(`${summary.toolCount} tool${summary.toolCount === 1 ? "" : "s"}`);
  if (summary.agentCount > 0) parts.push(`${summary.agentCount} agent${summary.agentCount === 1 ? "" : "s"}`);
  if (summary.deploymentCount > 0) {
    parts.push(`${summary.deploymentCount} deployment${summary.deploymentCount === 1 ? "" : "s"}`);
  }
  return parts.length > 0 ? parts.join(" · ") : "No dependent resources";
}

function ConnectionDependenciesView({
  dependencies,
  onOpenAgent,
  compact = false,
}: {
  dependencies: HttpConnectionDependencies;
  onOpenAgent?: (agentId: string) => void;
  compact?: boolean;
}) {
  const summary = dependenciesSummary(dependencies);
  if (!summary.hasReferences) {
    return (
      <div className="http-tools-deps-empty">
        No tools, agents, or deployments currently reference this connection.
      </div>
    );
  }
  return (
    <div className={cx("http-tools-deps", compact && "is-compact")}>
      <div className="http-tools-deps-summary">
        <Icon name="Workflow" size={15} />
        <span>
          {summary.toolCount} tool{summary.toolCount === 1 ? "" : "s"} · {summary.agentCount} agent
          {summary.agentCount === 1 ? "" : "s"} · {summary.deploymentCount} deployment
          {summary.deploymentCount === 1 ? "" : "s"}
        </span>
      </div>
      {dependencies.tools.length > 0 ? (
        <div className="http-tools-deps-group">
          <div className="http-tools-deps-label">Tools</div>
          <div className="http-tools-deps-chips">
            {dependencies.tools.map((tool) => (
              <span className="http-tools-chip" key={tool.id}>
                {tool.name}
              </span>
            ))}
          </div>
        </div>
      ) : null}
      {dependencies.agents.length > 0 ? (
        <div className="http-tools-deps-group">
          <div className="http-tools-deps-label">Agents</div>
          <div className="http-tools-deps-chips">
            {dependencies.agents.map((agent) =>
              onOpenAgent ? (
                <button
                  type="button"
                  className="http-tools-chip is-link"
                  key={agent.id}
                  onClick={() => onOpenAgent(agent.id)}
                >
                  {agent.name}
                </button>
              ) : (
                <span className="http-tools-chip" key={agent.id}>
                  {agent.name}
                </span>
              ),
            )}
          </div>
        </div>
      ) : null}
      {dependencies.deployments.length > 0 ? (
        <div className="http-tools-deps-group">
          <div className="http-tools-deps-label">Deployments</div>
          <div className="http-tools-deps-chips">
            {dependencies.deployments.map((deployment) =>
              onOpenAgent ? (
                <button
                  type="button"
                  className="http-tools-chip is-link"
                  key={deployment.id}
                  onClick={() => onOpenAgent(deployment.agentId)}
                >
                  {deployment.name}
                </button>
              ) : (
                <span className="http-tools-chip" key={deployment.id}>
                  {deployment.name}
                </span>
              ),
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function HttpConnectionsPanel({
  api,
  connections,
  loading,
  error,
  canManage,
  initialConnectionId,
  onOpenConnection,
  onOpenAgent,
  pushToast,
  onChanged,
  reloadConnections,
}: HttpConnectionsPanelProps) {
  const [editor, setEditor] = useState<EditorState>(null);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [editorBusy, setEditorBusy] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [depsBusyId, setDepsBusyId] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, HttpConnectionTestResult>>({});
  const [testInputs, setTestInputs] = useState<
    Record<string, { path?: string; method?: "GET" | "HEAD" }>
  >({});
  const [testErrors, setTestErrors] = useState<Record<string, string>>({});
  const abortRef = useRef<AbortController | null>(null);
  const requestSeq = useRef(0);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const loadDependencies = useCallback(
    async (connection: HttpConnectionView): Promise<HttpConnectionDependencies | null> => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setDepsBusyId(connection.id);
      try {
        return await api.connectionDependencies(connection.id, controller.signal);
      } catch (cause) {
        if (controller.signal.aborted) return null;
        pushToast(redactSensitiveText(errorMessage(cause)), "danger");
        return null;
      } finally {
        setDepsBusyId((current) => (current === connection.id ? null : current));
      }
    },
    [api, pushToast],
  );

  const requestRotate = async (connection: HttpConnectionView) => {
    if (connection.authType === "none") {
      pushToast("This connection has no credentials configured to rotate.", "info");
      return;
    }
    const dependencies = await loadDependencies(connection);
    if (!dependencies) return;
    setConfirm({ kind: "rotate", connection, dependencies });
  };

  const requestDelete = async (connection: HttpConnectionView) => {
    const dependencies = await loadDependencies(connection);
    if (!dependencies) return;
    setConfirm({ kind: "delete", connection, dependencies });
  };

  const testInputFor = (connection: HttpConnectionView): {
    path: string;
    method: "GET" | "HEAD";
  } => {
    const current = testInputs[connection.id];
    return {
      path: current?.path ?? connection.healthPath ?? "",
      method: current?.method ?? "GET",
    };
  };

  const runTest = async (connection: HttpConnectionView) => {
    const input = testInputFor(connection);
    const pathError = validateConnectionTestPath(input.path);
    if (pathError) {
      setTestErrors((current) => ({ ...current, [connection.id]: pathError }));
      return;
    }
    setTestErrors((current) => {
      if (!current[connection.id]) return current;
      const next = { ...current };
      delete next[connection.id];
      return next;
    });
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = requestSeq.current + 1;
    requestSeq.current = seq;
    setTestingId(connection.id);
    try {
      const result = await api.testConnection(
        connection.id,
        {
          ...(input.path.trim() ? { path: input.path.trim() } : {}),
          method: input.method,
        },
        controller.signal,
      );
      if (controller.signal.aborted || requestSeq.current !== seq) return;
      setTestResults((current) => ({ ...current, [connection.id]: result }));
      const summary = testResultSummary(result);
      pushToast(
        `${connection.name}: ${summary.label}${result.latencyMs >= 0 ? ` (${Math.round(result.latencyMs)} ms)` : ""}.`,
        summary.tone === "danger" ? "danger" : summary.tone === "neutral" ? "info" : "success",
      );
      reloadConnections();
      await onChanged();
    } catch (cause) {
      if (controller.signal.aborted) return;
      const message = redactSensitiveText(errorMessage(cause));
      setTestResults((current) => ({
        ...current,
        [connection.id]: {
          ok: false,
          status: "error",
          verificationState: "unverified",
          proof: "none",
          latencyMs: -1,
          message,
        },
      }));
      pushToast(message, "danger");
    } finally {
      if (requestSeq.current === seq) setTestingId(null);
    }
  };

  const handleEditorSubmit = async (submit: ConnectionEditorSubmit): Promise<boolean> => {
    if (!editor) return false;
    setEditorBusy(true);
    setEditorError(null);
    try {
      if (editor.mode === "create") {
        if (!submit.payload) return false;
        const created = await api.createConnection(submit.payload);
        pushToast(`HTTP connection “${created.name}” created.`, "success");
        setEditor(null);
        reloadConnections();
        await onChanged();
        return true;
      }
      if (editor.mode === "edit") {
        if (!submit.payload) return false;
        const updated = await api.updateConnection(
          editor.connection.id,
          submit.payload,
          editor.connection.revision,
        );
        pushToast(`HTTP connection “${updated.name}” updated.`, "success");
        setEditor(null);
        reloadConnections();
        await onChanged();
        return true;
      }
      // rotate
      if (!submit.rotateAuth) return false;
      const rotated = await api.rotateConnection(
        editor.connection.id,
        {
          auth: submit.rotateAuth,
          ...(submit.rotateTestPath ? { testPath: submit.rotateTestPath } : {}),
        },
        editor.connection.revision,
      );
      const proofText = proofLabel(rotated.proof);
      pushToast(
        `Credentials rotated for “${rotated.connection.name}” (credential v${rotated.credentialVersion}, ${proofText.toLowerCase()}).`,
        "success",
      );
      setEditor(null);
      reloadConnections();
      await onChanged();
      return true;
    } catch (cause) {
      const conflict = isApiError(cause) && cause.code === "REVISION_CONFLICT";
      const message = redactSensitiveText(errorMessage(cause));
      setEditorError(
        conflict
          ? `${message} The connection list was refreshed — reopen the editor with the latest revision and retry.`
          : message,
      );
      if (conflict) reloadConnections();
      return false;
    } finally {
      setEditorBusy(false);
    }
  };

  const confirmDialog =
    confirm && confirm.kind === "rotate" ? (
      <ConfirmDialog
        open
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
        title={`Rotate credentials for “${confirm.connection.name}”?`}
        description="Review every dependent resource before replacing credentials. New credentials are encrypted server-side and probed after rotation."
        confirmLabel="Continue to rotation"
        cancelLabel="Cancel"
        onConfirm={() => {
          const next = confirm;
          setConfirm(null);
          setEditor({
            mode: "rotate",
            connection: next.connection,
            dependencies: next.dependencies,
          });
          setEditorError(null);
        }}
      >
        <div className="http-tools-dialog-body">
          <div className="http-tools-dialog-meta">
            <span className="http-tools-chip">{confirm.connection.baseUrl}</span>
            <span className="http-tools-chip">{connectionAuthSummary(confirm.connection)}</span>
            <span className="http-tools-chip">Revision {confirm.connection.revision}</span>
          </div>
          <ConnectionDependenciesView
            dependencies={confirm.dependencies}
            onOpenAgent={onOpenAgent}
          />
          {dependenciesSummary(confirm.dependencies).toolCount > 0 ? (
            <Notice tone="warning">
              Dependent tools keep calling the same connection. Rotating credentials takes effect
              immediately for every agent and deployment that uses those tools.
            </Notice>
          ) : null}
        </div>
      </ConfirmDialog>
    ) : confirm && confirm.kind === "delete" ? (
      <ConfirmDialog
        open
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
        title={
          dependenciesSummary(confirm.dependencies).disableInsteadOfDelete
            ? `Disable “${confirm.connection.name}”?`
            : `Delete “${confirm.connection.name}”?`
        }
        description={
          dependenciesSummary(confirm.dependencies).disableInsteadOfDelete
            ? "This connection is referenced by tools. Deleting it on the server disables it instead of removing the record so existing references remain traceable."
            : "This connection has no dependent tools. Deleting it permanently removes the connection and its stored credentials."
        }
        confirmLabel={
          dependenciesSummary(confirm.dependencies).disableInsteadOfDelete
            ? "Disable connection"
            : "Delete connection"
        }
        cancelLabel="Cancel"
        danger
        onConfirm={async () => {
          const target = confirm.connection;
          try {
            const result = await api.deleteConnection(target.id);
            if (result.deleted) {
              pushToast(`HTTP connection “${target.name}” deleted.`, "success");
            } else if (result.disabled) {
              pushToast(
                `HTTP connection “${target.name}” disabled (${result.references} referencing tool${result.references === 1 ? "" : "s"}).`,
                "success",
              );
            } else {
              pushToast(`HTTP connection “${target.name}” removed.`, "success");
            }
            setConfirm(null);
            reloadConnections();
            await onChanged();
          } catch (cause) {
            const message = redactSensitiveText(errorMessage(cause));
            pushToast(message, "danger");
            throw new Error(message);
          }
        }}
      >
        <div className="http-tools-dialog-body">
          <div className="http-tools-dialog-meta">
            <span className="http-tools-chip">{dependencyCountText(confirm.dependencies)}</span>
            <span className="http-tools-chip">{connectionAuthSummary(confirm.connection)}</span>
          </div>
          <ConnectionDependenciesView
            dependencies={confirm.dependencies}
            onOpenAgent={onOpenAgent}
          />
        </div>
      </ConfirmDialog>
    ) : null;

  return (
    <div className="stack http-tools-panel">
      <div className="row-between wrap">
        <div>
          <div className="http-tools-panel-title">Named HTTP connections</div>
          <div className="http-tools-hint">
            Base URLs and authentication shared by HTTP tools. Credentials are write-only and can
            only be replaced through rotation.
          </div>
        </div>
        <div className="http-tools-row">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={reloadConnections}
            disabled={loading}
          >
            <Icon name="RefreshCw" size={14} /> Refresh
          </Button>
          {canManage && !editor ? (
            <Button
              type="button"
              size="sm"
              variant="default"
              onClick={() => {
                setEditorError(null);
                setEditor({ mode: "create" });
              }}
            >
              <Icon name="Plus" size={14} /> New connection
            </Button>
          ) : null}
        </div>
      </div>

      {!canManage ? (
        <Notice tone="info">
          Read-only: managing connections requires the workspace tools write permission or admin
          role. You can still review connection status and dependencies.
        </Notice>
      ) : null}

      {editor ? (
        <div className="http-tools-editor-wrap">
          {editor.mode === "rotate" ? (
            <div className="http-tools-rotate-deps card card-pad">
              <div className="http-tools-section-title">Dependents affected by this rotation</div>
              <ConnectionDependenciesView
                dependencies={
                  editor.dependencies ?? { tools: [], agents: [], deployments: [] }
                }
                onOpenAgent={onOpenAgent}
                compact
              />
            </div>
          ) : null}
          <HttpConnectionEditor
            key={
              editor.mode === "create"
                ? "create"
                : `${editor.mode}:${editor.connection.id}:${editor.connection.revision}`
            }
            mode={editor.mode}
            connection={editor.mode === "create" ? null : editor.connection}
            busy={editorBusy}
            error={editorError}
            onCancel={() => {
              setEditor(null);
              setEditorError(null);
            }}
            onSubmit={handleEditorSubmit}
          />
        </div>
      ) : null}

      {error ? (
        <Notice tone="error" role="alert">
          {error}
        </Notice>
      ) : null}

      {loading && connections.length === 0 ? (
        <div className="http-tools-loading">Loading HTTP connections…</div>
      ) : connections.length === 0 ? (
        <EmptyState
          icon={<Icon name="Plug" size={20} />}
          title="No HTTP connections yet"
          description="Create a named connection to define a base URL and authentication for HTTP tools."
          action={
            canManage && !editor ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setEditorError(null);
                  setEditor({ mode: "create" });
                }}
              >
                <Icon name="Plus" size={15} /> New connection
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="http-tools-connection-list">
          {connections.map((connection) => {
            const result = testResults[connection.id];
            const resultSummary = result ? testResultSummary(result) : null;
            const isFocused = initialConnectionId === connection.id;
            const isDisabled =
              connection.status === "disabled" || connection.verificationState === "disabled";
            return (
              <div
                className={cx(
                  "http-tools-connection-card card card-pad",
                  isFocused && "is-focused",
                  isDisabled && "is-disabled",
                )}
                key={connection.id}
                data-connection-id={connection.id}
              >
                <div className="http-tools-connection-head">
                  <div className="http-tools-connection-title-wrap">
                    <div className="http-tools-connection-title-row">
                      <div className="http-tools-connection-title">{connection.name}</div>
                      <StatusPill
                        status={connection.status}
                        tone={verificationTone(connection)}
                        label={verificationLabel(connection)}
                      />
                      {isFocused ? (
                        <span className="http-tools-chip is-accent">Selected</span>
                      ) : null}
                    </div>
                    <div className="http-tools-connection-url mono">{connection.baseUrl}</div>
                  </div>
                  <div className="http-tools-row wrap http-tools-connection-actions">
                    {onOpenConnection ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => onOpenConnection(`http:${connection.id}`)}
                      >
                        <Icon name="ExternalLink" size={14} /> Details
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!canManage || testingId === connection.id || isDisabled}
                      title={
                        !canManage
                          ? "tools:write permission is required to test connections"
                          : isDisabled
                            ? "Disabled connections cannot be tested"
                            : undefined
                      }
                      onClick={() => void runTest(connection)}
                    >
                      <Icon name="Activity" size={14} />
                      {testingId === connection.id ? "Testing…" : "Test"}
                    </Button>
                    {canManage ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isDisabled}
                          onClick={() => {
                            setEditorError(null);
                            setEditor({ mode: "edit", connection });
                          }}
                        >
                          <Icon name="Pencil" size={14} /> Edit
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={depsBusyId === connection.id || isDisabled}
                          onClick={() => void requestRotate(connection)}
                        >
                          <Icon name="KeyRound" size={14} />
                          {depsBusyId === connection.id ? "Loading…" : "Rotate"}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          disabled={depsBusyId === connection.id}
                          onClick={() => void requestDelete(connection)}
                        >
                          <Icon name="Trash2" size={14} /> Disable / delete
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>

                <div className="http-tools-meta-grid">
                  <div>
                    <span className="http-tools-meta-label">Auth</span>
                    <span className="http-tools-meta-value">
                      {connectionAuthSummary(connection)}
                      {connection.hasAuth ? (
                        <span className="http-tools-chip is-muted">Credentials stored</span>
                      ) : null}
                    </span>
                  </div>
                  <div>
                    <span className="http-tools-meta-label">Verification</span>
                    <span className="http-tools-meta-value">
                      {proofLabel(connection.testProof)}
                      {connection.verificationState === "unverified"
                        ? " · authentication not verified"
                        : connection.verificationState === "saved"
                          ? " · not tested"
                          : ""}
                    </span>
                  </div>
                  <div>
                    <span className="http-tools-meta-label">Health path</span>
                    <span className="http-tools-meta-value mono">
                      {connection.healthPath ?? "—"}
                    </span>
                  </div>
                  <div>
                    <span className="http-tools-meta-label">Revision</span>
                    <span className="http-tools-meta-value">{connection.revision}</span>
                  </div>
                  <div>
                    <span className="http-tools-meta-label">Last health</span>
                    <span className="http-tools-meta-value">
                      {connection.lastHealthAt
                        ? new Date(connection.lastHealthAt).toLocaleString()
                        : "Never"}
                    </span>
                  </div>
                </div>

                {canManage ? (
                  <div className="http-tools-connection-test-row">
                    <TextField
                      label="Ad-hoc test path (optional)"
                      aria-label={`Test path for ${connection.name}`}
                      value={testInputFor(connection).path}
                      disabled={testingId === connection.id || isDisabled}
                      placeholder={
                        connection.healthPath
                          ? connection.healthPath
                          : "Read-only path, e.g. /status"
                      }
                      autoComplete="off"
                      hint="Only GET and HEAD are allowed. Leave blank to use the saved health path."
                      error={testErrors[connection.id]}
                      onChange={(event) => {
                        const path = event.target.value;
                        setTestInputs((current) => ({
                          ...current,
                          [connection.id]: {
                            ...current[connection.id],
                            method: current[connection.id]?.method ?? "GET",
                            path,
                          },
                        }));
                        setTestErrors((current) => {
                          if (!current[connection.id]) return current;
                          const next = { ...current };
                          delete next[connection.id];
                          return next;
                        });
                      }}
                    />
                    <Field label="Test method" className="http-tools-field">
                      <select
                        className="http-tools-select"
                        aria-label={`Test method for ${connection.name}`}
                        value={testInputFor(connection).method}
                        disabled={testingId === connection.id || isDisabled}
                        onChange={(event) => {
                          const method = event.target.value as "GET" | "HEAD";
                          setTestInputs((current) => ({
                            ...current,
                            [connection.id]: {
                              ...current[connection.id],
                              method,
                            },
                          }));
                        }}
                      >
                        <option value="GET">GET</option>
                        <option value="HEAD">HEAD</option>
                      </select>
                    </Field>
                  </div>
                ) : null}

                {connection.lastErrorCode ? (
                  <Notice tone="error" role="status">
                    Last error: <span className="mono">{connection.lastErrorCode}</span>
                  </Notice>
                ) : null}

                {result && resultSummary ? (
                  <Notice
                    tone={
                      resultSummary.tone === "danger"
                        ? "error"
                        : resultSummary.tone === "success"
                          ? "success"
                          : resultSummary.tone === "warning"
                            ? "warning"
                            : "info"
                    }
                  >
                    <div className="http-tools-test-result">
                      <strong>{resultSummary.label}</strong>
                      {result.latencyMs >= 0 ? (
                        <span className="http-tools-chip">
                          {Math.round(result.latencyMs)} ms
                        </span>
                      ) : null}
                      <span>{redactSensitiveText(resultSummary.message)}</span>
                    </div>
                  </Notice>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {confirmDialog}
    </div>
  );
}
