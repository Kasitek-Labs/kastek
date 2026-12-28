"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Icon } from "@kasitek-labs/ui/icons";
import { errorMessage } from "../../api";
import { EmptyState } from "../../primitives";
import { notifyWorkspaceToolCatalogChanged } from "../../toolBindings";
import { ToolAssignmentPanel } from "../ToolAssignmentPanel";
import { createHttpToolsApi, defaultHttpToolsRequest, type HttpToolsApi } from "./api";
import { draftFromToolConfig } from "./actionHelpers";
import { redactSensitiveText } from "./connectionHelpers";
import { HttpActionEditor } from "./HttpActionEditor";
import { HttpConnectionsPanel } from "./HttpConnectionsPanel";
import { HttpCurlImport } from "./HttpCurlImport";
import { HttpOpenApiImport } from "./HttpOpenApiImport";
import { HttpTestPanel } from "./HttpTestPanel";
import type {
  HttpActionDraft,
  HttpConnectionView,
  HttpToolDetailResponse,
  HttpToolRecord,
  HttpToolsCapabilitiesState,
  HttpToolsRequest,
} from "./types";

export interface HttpToolsPanelProps {
  canManage: boolean;
  isAdmin?: boolean;
  canManageProviders?: boolean;
  runtimeMode: "fixture" | "live";
  role?: "owner" | "member";
  /** Connection epoch from useTransportEpoch; changing it discards drafts and aborts requests. */
  epoch?: number;
  navigate: (path: string) => void;
  pushToast: (message: string, tone?: "success" | "info" | "danger") => void;
  onChanged?: () => void | Promise<void>;
  initialConnectionId?: string | null;
  onOpenConnection?: (applicationId: string) => void;
  /** Optional transport override; defaults to the Nexus apiV1 transport. */
  request?: HttpToolsRequest;
  onAssignTool?: (tool: {
    id: string;
    name: string;
    version?: number;
    httpConnectionId?: string | null;
  }) => void | Promise<void>;
  onOpenAgent?: (agentId: string) => void;
}

type TabKey = "connections" | "actions" | "import" | "test";
type ImportSource = "openapi" | "curl";

type EditorState =
  | { kind: "new"; draft: HttpActionDraft | null; sourceLabel?: string | null; nonce: number }
  | {
      kind: "edit";
      toolId: string;
      toolName: string;
      version?: number | null;
      draft?: HttpActionDraft;
      loading: boolean;
      error?: string | null;
    }
  | null;

interface ToolSummary {
  description: string;
  method: string | null;
  risk: string | null;
  requiresApproval: boolean;
  connectionId: string | null;
  version: number | null;
}

interface AssignmentTarget {
  id: string;
  name: string;
  version?: number | null;
}

function summarizeTool(tool: HttpToolRecord): ToolSummary {
  const config =
    tool.config && typeof tool.config === "object" && !Array.isArray(tool.config)
      ? (tool.config as Record<string, unknown>)
      : {};
  const action =
    config.httpAction && typeof config.httpAction === "object" && !Array.isArray(config.httpAction)
      ? (config.httpAction as Record<string, unknown>)
      : null;
  const connectionId =
    typeof tool.httpConnectionId === "string" && tool.httpConnectionId
      ? tool.httpConnectionId
      : typeof config.connectionId === "string" && config.connectionId
        ? config.connectionId
        : null;
  return {
    description: typeof config.description === "string" ? config.description : "",
    method:
      typeof config.method === "string"
        ? config.method
        : action && typeof action.method === "string"
          ? action.method
          : null,
    risk: typeof config.risk === "string" ? config.risk : null,
    requiresApproval: config.requiresApproval === true,
    connectionId,
    version: typeof tool.latest_version === "number" ? tool.latest_version : null,
  };
}

function latestDraftFromDetail(detail: HttpToolDetailResponse): {
  draft: HttpActionDraft;
  version: number | null;
  config: Record<string, unknown>;
} {
  const versions = Array.isArray(detail.versions) ? [...detail.versions] : [];
  versions.sort((left, right) => right.version - left.version);
  const latest = versions[0];
  const config =
    latest?.config && typeof latest.config === "object"
      ? latest.config
      : detail.tool.config ?? {};
  return {
    draft: draftFromToolConfig(detail.tool.name, config),
    version: latest?.version ?? null,
    config,
  };
}

function FixtureModeNotice() {
  return (
    <div className="stack http-tools-root">
      <div className="http-tools-header">
        <div>
          <div className="http-tools-title">HTTP tools</div>
          <div className="http-tools-subtitle">Connections, actions, imports, and tests.</div>
        </div>
        <span className="http-tools-chip is-muted">Fixture runtime</span>
      </div>
      <div className="card http-tools-empty">
        <EmptyState
          icon={<Icon name="Plug" size={20} />}
          title="Live server required"
          description="HTTP tools are unavailable in fixture runtime."
        />
      </div>
    </div>
  );
}

export function HttpToolsPanel(props: HttpToolsPanelProps) {
  if (props.runtimeMode !== "live") {
    return <FixtureModeNotice />;
  }
  return (
    <HttpToolsPanelLive
      key={`${props.epoch ?? 0}:${props.runtimeMode}`}
      {...props}
    />
  );
}

function HttpToolsPanelLive({
  canManage,
  epoch,
  pushToast,
  onChanged,
  initialConnectionId,
  onOpenConnection,
  request,
  onAssignTool,
  onOpenAgent,
}: HttpToolsPanelProps) {
  const requestRef = useRef<HttpToolsRequest>(request ?? defaultHttpToolsRequest);
  requestRef.current = request ?? defaultHttpToolsRequest;
  const api = useMemo<HttpToolsApi>(
    () =>
      createHttpToolsApi((method, path, body, options) =>
        requestRef.current(method, path, body, options),
      ),
    [],
  );

  const [capabilities, setCapabilities] = useState<HttpToolsCapabilitiesState | null>(null);
  const [capsLoading, setCapsLoading] = useState(true);
  const [capsError, setCapsError] = useState<string | null>(null);
  const [capsTick, setCapsTick] = useState(0);

  const [connections, setConnections] = useState<HttpConnectionView[]>([]);
  const [connectionsLoading, setConnectionsLoading] = useState(false);
  const [connectionsError, setConnectionsError] = useState<string | null>(null);
  const connAbortRef = useRef<AbortController | null>(null);
  const connSeqRef = useRef(0);

  const [tools, setTools] = useState<HttpToolRecord[]>([]);
  const [toolsLoading, setToolsLoading] = useState(false);
  const [toolsError, setToolsError] = useState<string | null>(null);
  const toolsAbortRef = useRef<AbortController | null>(null);
  const toolsSeqRef = useRef(0);

  const [activeTab, setActiveTab] = useState<TabKey>("connections");
  const [importSource, setImportSource] = useState<ImportSource>("openapi");
  const [editor, setEditor] = useState<EditorState>(null);
  const [testDraft, setTestDraft] = useState<HttpActionDraft | null>(null);
  const [testSourceLabel, setTestSourceLabel] = useState<string | null>(null);
  const [toolBusyId, setToolBusyId] = useState<string | null>(null);
  const [assignTarget, setAssignTarget] = useState<AssignmentTarget | null>(null);
  const nonceRef = useRef(0);
  const editAbortRef = useRef<AbortController | null>(null);
  const testAbortRef = useRef<AbortController | null>(null);
  const editSeqRef = useRef(0);

  useEffect(() => {
    return () => {
      connAbortRef.current?.abort();
      toolsAbortRef.current?.abort();
      editAbortRef.current?.abort();
      testAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    setCapsLoading(true);
    setCapsError(null);
    api
      .capabilities(controller.signal)
      .then((next) => {
        if (cancelled) return;
        setCapabilities(next);
      })
      .catch((cause) => {
        if (cancelled || controller.signal.aborted) return;
        setCapabilities(null);
        setCapsError(redactSensitiveText(errorMessage(cause)));
      })
      .finally(() => {
        if (!cancelled) setCapsLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [api, capsTick, epoch]);

  const reloadConnections = useCallback(() => {
    connAbortRef.current?.abort();
    const controller = new AbortController();
    connAbortRef.current = controller;
    const seq = connSeqRef.current + 1;
    connSeqRef.current = seq;
    setConnectionsLoading(true);
    setConnectionsError(null);
    api
      .listConnections(controller.signal)
      .then((list) => {
        if (controller.signal.aborted || connSeqRef.current !== seq) return;
        setConnections(list);
        setConnectionsError(null);
      })
      .catch((cause) => {
        if (controller.signal.aborted || connSeqRef.current !== seq) return;
        setConnectionsError(redactSensitiveText(errorMessage(cause)));
      })
      .finally(() => {
        if (connSeqRef.current === seq) setConnectionsLoading(false);
      });
  }, [api]);

  const reloadTools = useCallback(() => {
    toolsAbortRef.current?.abort();
    const controller = new AbortController();
    toolsAbortRef.current = controller;
    const seq = toolsSeqRef.current + 1;
    toolsSeqRef.current = seq;
    setToolsLoading(true);
    setToolsError(null);
    api
      .listTools(controller.signal)
      .then((list) => {
        if (controller.signal.aborted || toolsSeqRef.current !== seq) return;
        setTools(list);
        setToolsError(null);
      })
      .catch((cause) => {
        if (controller.signal.aborted || toolsSeqRef.current !== seq) return;
        setToolsError(redactSensitiveText(errorMessage(cause)));
      })
      .finally(() => {
        if (toolsSeqRef.current === seq) setToolsLoading(false);
      });
  }, [api]);

  const supported = Boolean(
    capabilities?.httpConnections && capabilities?.httpActionBuilder,
  );

  useEffect(() => {
    if (!supported) return;
    reloadConnections();
    reloadTools();
  }, [supported, reloadConnections, reloadTools]);

  const refreshAll = () => {
    setCapsTick((value) => value + 1);
    if (supported) {
      reloadConnections();
      reloadTools();
    }
  };

  const httpTools = useMemo(
    () => tools.filter((tool) => tool.kind === "http"),
    [tools],
  );
  const connectionNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const connection of connections) map.set(connection.id, connection.name);
    return map;
  }, [connections]);

  const mergeConnectionIntoList = useCallback((connection: HttpConnectionView) => {
    setConnections((current) => {
      const index = current.findIndex((item) => item.id === connection.id);
      if (index === -1) return [...current, connection];
      const next = [...current];
      next[index] = connection;
      return next;
    });
  }, []);

  const handleActionEditorConnectionCreated = useCallback(
    async (connection: HttpConnectionView) => {
      mergeConnectionIntoList(connection);
      reloadConnections();
      notifyWorkspaceToolCatalogChanged();
      await onChanged?.();
    },
    [mergeConnectionIntoList, reloadConnections, onChanged],
  );

  const handleConnectionsChanged = useCallback(async () => {
    notifyWorkspaceToolCatalogChanged();
    await onChanged?.();
  }, [onChanged]);

  const handleToolsChanged = useCallback(async () => {
    reloadTools();
    notifyWorkspaceToolCatalogChanged();
    await onChanged?.();
  }, [reloadTools, onChanged]);

  const handleImportChanged = useCallback(async () => {
    reloadTools();
    reloadConnections();
    notifyWorkspaceToolCatalogChanged();
    await onChanged?.();
  }, [reloadTools, reloadConnections, onChanged]);

  const openNewEditor = (draft?: HttpActionDraft | null, sourceLabel?: string) => {
    nonceRef.current += 1;
    setEditor({
      kind: "new",
      draft: draft ?? null,
      sourceLabel: sourceLabel ?? null,
      nonce: nonceRef.current,
    });
    setActiveTab("actions");
  };

  const openEditTool = async (tool: HttpToolRecord) => {
    editAbortRef.current?.abort();
    const controller = new AbortController();
    editAbortRef.current = controller;
    const seq = editSeqRef.current + 1;
    editSeqRef.current = seq;
    setActiveTab("actions");
    setEditor({
      kind: "edit",
      toolId: tool.id,
      toolName: tool.name,
      version: tool.latest_version ?? null,
      loading: true,
    });
    try {
      const detail = await api.getTool(tool.id, controller.signal);
      if (controller.signal.aborted || editSeqRef.current !== seq) return;
      const { draft, version } = latestDraftFromDetail(detail);
      setEditor({
        kind: "edit",
        toolId: detail.tool.id,
        toolName: detail.tool.name,
        version,
        draft,
        loading: false,
      });
    } catch (cause) {
      if (controller.signal.aborted || editSeqRef.current !== seq) return;
      const message = redactSensitiveText(errorMessage(cause));
      setEditor({
        kind: "edit",
        toolId: tool.id,
        toolName: tool.name,
        version: tool.latest_version ?? null,
        loading: false,
        error: message,
      });
      pushToast(message, "danger");
    }
  };

  const sendToolToTest = async (tool: HttpToolRecord) => {
    testAbortRef.current?.abort();
    const controller = new AbortController();
    testAbortRef.current = controller;
    setToolBusyId(tool.id);
    try {
      const detail = await api.getTool(tool.id, controller.signal);
      if (controller.signal.aborted) return;
      const { draft } = latestDraftFromDetail(detail);
      setTestDraft(draft);
      setTestSourceLabel(`saved tool ${detail.tool.name}`);
      setActiveTab("test");
    } catch (cause) {
      if (controller.signal.aborted) return;
      pushToast(redactSensitiveText(errorMessage(cause)), "danger");
    } finally {
      if (!controller.signal.aborted) {
        setToolBusyId((current) => (current === tool.id ? null : current));
      }
    }
  };

  const handleTestDraft = (draft: HttpActionDraft) => {
    setTestDraft(draft);
    setTestSourceLabel("editor draft");
    setActiveTab("test");
  };

  const handleAssign = async (tool: HttpToolRecord) => {
    const summary = summarizeTool(tool);
    if (onAssignTool) {
      try {
        await onAssignTool({
          id: tool.id,
          name: tool.name,
          ...(summary.version !== null ? { version: summary.version } : {}),
          httpConnectionId: summary.connectionId,
        });
      } catch (cause) {
        pushToast(redactSensitiveText(errorMessage(cause)), "danger");
      }
      return;
    }
    setAssignTarget({ id: tool.id, name: tool.name, version: summary.version });
  };

  const handleAssignEditorTool = (tool: { id: string; name: string; version: number | null }) => {
    if (onAssignTool) {
      void Promise.resolve(
        onAssignTool({
          id: tool.id,
          name: tool.name,
          ...(tool.version !== null ? { version: tool.version } : {}),
        }),
      ).catch((cause) => {
        pushToast(redactSensitiveText(errorMessage(cause)), "danger");
      });
      return;
    }
    setAssignTarget({ id: tool.id, name: tool.name, version: tool.version });
  };

  const resolvedImportSource: ImportSource =
    importSource === "openapi" && !capabilities?.openapiImporter && capabilities?.curlImporter
      ? "curl"
      : importSource;

  const tabs: Array<{ key: TabKey; label: string; icon: Parameters<typeof Icon>[0]["name"] }> = [
    { key: "connections", label: "Connections", icon: "Plug" },
    { key: "actions", label: "Actions", icon: "Wrench" },
    { key: "import", label: "Import", icon: "Import" },
    { key: "test", label: "Test", icon: "FlaskConical" },
  ];

  return (
    <div className="stack http-tools-root">
      <div className="http-tools-header">
        <div>
          <div className="http-tools-title">HTTP tools</div>
          <div className="http-tools-subtitle">Connections, actions, imports, and tests.</div>
        </div>
        <div className="http-tools-row wrap">
          {capabilities?.serverVersion ? (
            <span className="http-tools-chip is-muted">
              <Icon name="Server" size={12} /> Server {capabilities.serverVersion}
            </span>
          ) : null}
          {!canManage ? (
            <StatusPill status="read_only" tone="neutral" label="Read-only" />
          ) : (
            <StatusPill status="can_manage" tone="info" label="Can manage" />
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={refreshAll}
            disabled={capsLoading}
          >
            <Icon name="RefreshCw" size={14} /> Refresh
          </Button>
        </div>
      </div>

      {capsLoading && !capabilities ? (
        <div className="card card-pad http-tools-loading">Loading…</div>
      ) : capsError ? (
        <Notice tone="error" role="alert">
          <div className="http-tools-row wrap">
            <span>Failed to load capabilities: {capsError}</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setCapsTick((value) => value + 1)}
            >
              Retry
            </Button>
          </div>
        </Notice>
      ) : capabilities && !supported ? (
        <Notice tone="warning">
          <div className="http-tools-section-title">HTTP tools unavailable</div>
          <div>Server does not advertise HTTP tools support.</div>
          <div className="http-tools-row" style={{ marginTop: 8 }}>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setCapsTick((value) => value + 1)}
            >
              Recheck
            </Button>
          </div>
        </Notice>
      ) : capabilities ? (
        <>
          <div className="http-tools-tabs" role="tablist" aria-label="HTTP tools sections">
            {tabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                id={`http-tools-tab-${tab.key}`}
                aria-selected={activeTab === tab.key}
                aria-controls={`http-tools-panel-${tab.key}`}
                className={`http-tools-tab${activeTab === tab.key ? " is-active" : ""}`}
                onClick={() => setActiveTab(tab.key)}
              >
                <Icon name={tab.icon} size={14} /> {tab.label}
                {tab.key === "actions" && httpTools.length > 0 ? (
                  <span className="http-tools-tab-count">{httpTools.length}</span>
                ) : null}
              </button>
            ))}
          </div>

          <div
            role="tabpanel"
            id="http-tools-panel-connections"
            aria-labelledby="http-tools-tab-connections"
            hidden={activeTab !== "connections"}
          >
            <HttpConnectionsPanel
              api={api}
              connections={connections}
              loading={connectionsLoading}
              error={connectionsError}
              canManage={canManage}
              initialConnectionId={initialConnectionId}
              onOpenConnection={onOpenConnection}
              onOpenAgent={onOpenAgent}
              pushToast={pushToast}
              onChanged={handleConnectionsChanged}
              reloadConnections={reloadConnections}
            />
          </div>

          <div
            role="tabpanel"
            id="http-tools-panel-actions"
            aria-labelledby="http-tools-tab-actions"
            hidden={activeTab !== "actions"}
            className="stack"
          >
            {editor ? (
              editor.kind === "edit" ? (
                editor.loading ? (
                  <div className="card card-pad http-tools-loading">
                    Loading “{editor.toolName}”…
                  </div>
                ) : editor.draft ? (
                  <HttpActionEditor
                    key={`edit:${editor.toolId}`}
                    api={api}
                    connections={connections}
                    canManage={canManage}
                    initialDraft={editor.draft}
                    editingTool={{
                      id: editor.toolId,
                      name: editor.toolName,
                      version: editor.version ?? null,
                    }}
                    pushToast={pushToast}
                    onChanged={handleToolsChanged}
                    onSaved={() => reloadTools()}
                    onAssign={handleAssignEditorTool}
                    onClose={() => setEditor(null)}
                    onTestDraft={handleTestDraft}
                    onConnectionCreated={handleActionEditorConnectionCreated}
                  />
                ) : (
                  <div className="card card-pad">
                    <Notice tone="error" role="alert">
                      Could not load “{editor.toolName}”: {editor.error ?? "Unknown error"}
                    </Notice>
                    <div className="http-tools-row" style={{ marginTop: 10 }}>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setEditor(null)}
                      >
                        Close
                      </Button>
                    </div>
                  </div>
                )
              ) : (
                <HttpActionEditor
                  key={`new:${editor.nonce}`}
                  api={api}
                  connections={connections}
                  canManage={canManage}
                  initialDraft={editor.draft}
                  sourceLabel={editor.sourceLabel}
                  pushToast={pushToast}
                  onChanged={handleToolsChanged}
                  onSaved={() => reloadTools()}
                  onAssign={handleAssignEditorTool}
                  onClose={() => setEditor(null)}
                  onTestDraft={handleTestDraft}
                  onConnectionCreated={handleActionEditorConnectionCreated}
                />
              )
            ) : null}

            <div className="card card-pad">
              <div className="http-tools-section-head">
                <div>
                  <div className="http-tools-panel-title">Saved HTTP tools</div>
                  <div className="http-tools-hint">Published versions.</div>
                </div>
                <div className="http-tools-row wrap">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={toolsLoading}
                    onClick={reloadTools}
                  >
                    <Icon name="RefreshCw" size={14} /> Refresh
                  </Button>
                  {canManage ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="default"
                      onClick={() => openNewEditor()}
                    >
                      <Icon name="Plus" size={14} /> New action
                    </Button>
                  ) : null}
                </div>
              </div>

              {toolsError ? (
                <Notice tone="error" role="alert">
                  {toolsError}
                </Notice>
              ) : null}

              {toolsLoading && httpTools.length === 0 ? (
                <div className="http-tools-loading">Loading…</div>
              ) : httpTools.length === 0 ? (
                <EmptyState
                  icon={<Icon name="Wrench" size={20} />}
                  title="No HTTP tools yet"
                  description="Create an action or import OpenAPI or cURL."
                  action={
                    canManage ? (
                      <div className="http-tools-row wrap">
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => openNewEditor()}
                        >
                          <Icon name="Plus" size={14} /> New action
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => setActiveTab("import")}
                        >
                          <Icon name="Import" size={14} /> Import
                        </Button>
                      </div>
                    ) : undefined
                  }
                />
              ) : (
                <div className="http-tools-tool-list">
                  {httpTools.map((tool) => {
                    const summary = summarizeTool(tool);
                    const connectionName = summary.connectionId
                      ? connectionNames.get(summary.connectionId) ?? "Unknown connection"
                      : null;
                    return (
                      <div className="http-tools-tool-row" key={tool.id}>
                        <div className="http-tools-tool-main">
                          <div className="http-tools-tool-title-row">
                            <span className="mono http-tools-tool-name">{tool.name}</span>
                            {summary.version !== null ? (
                              <span className="http-tools-chip is-muted">
                                v{summary.version}
                              </span>
                            ) : null}
                            {summary.method ? (
                              <span
                                className={`http-tools-method is-${summary.method.toLowerCase()}`}
                              >
                                {summary.method}
                              </span>
                            ) : null}
                            {summary.risk ? (
                              <span className="http-tools-chip">Risk: {summary.risk}</span>
                            ) : null}
                            {summary.requiresApproval ? (
                              <span className="http-tools-chip is-warning">Approval required</span>
                            ) : null}
                            {connectionName ? (
                              <span className="http-tools-chip is-muted">
                                <Icon name="Link2" size={12} /> {connectionName}
                              </span>
                            ) : (
                              <span className="http-tools-chip is-muted">Direct URL</span>
                            )}
                          </div>
                          {summary.description ? (
                            <div className="http-tools-hint">{summary.description}</div>
                          ) : null}
                        </div>
                        <div className="http-tools-row wrap http-tools-tool-actions">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={toolBusyId === tool.id}
                            onClick={() => void sendToolToTest(tool)}
                          >
                            <Icon name="FlaskConical" size={13} />
                            {toolBusyId === tool.id ? "Loading…" : "Test"}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={!canManage}
                            title={
                              !canManage
                                ? "tools:write permission is required to edit HTTP tools"
                                : undefined
                            }
                            onClick={() => void openEditTool(tool)}
                          >
                            <Icon name="Pencil" size={13} /> Edit
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => void handleAssign(tool)}
                          >
                            <Icon name="User" size={13} /> Assign
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div
            role="tabpanel"
            id="http-tools-panel-import"
            aria-labelledby="http-tools-tab-import"
            hidden={activeTab !== "import"}
            className="stack"
          >
            <div className="http-tools-import-head">
              <div>
                <div className="http-tools-panel-title">Import HTTP tools</div>
                <div className="http-tools-hint">OpenAPI documents or cURL commands.</div>
              </div>
              <div className="http-tools-segmented" role="group" aria-label="Import source">
                <button
                  type="button"
                  className={`http-tools-segment${resolvedImportSource === "openapi" ? " is-active" : ""}`}
                  aria-pressed={resolvedImportSource === "openapi"}
                  disabled={!capabilities?.openapiImporter}
                  title={
                    !capabilities?.openapiImporter ? "OpenAPI importer unavailable" : undefined
                  }
                  onClick={() => setImportSource("openapi")}
                >
                  OpenAPI
                </button>
                <button
                  type="button"
                  className={`http-tools-segment${resolvedImportSource === "curl" ? " is-active" : ""}`}
                  aria-pressed={resolvedImportSource === "curl"}
                  disabled={!capabilities?.curlImporter}
                  title={!capabilities?.curlImporter ? "cURL importer unavailable" : undefined}
                  onClick={() => setImportSource("curl")}
                >
                  cURL
                </button>
              </div>
            </div>
            {!capabilities?.openapiImporter && !capabilities?.curlImporter ? (
              <Notice tone="warning">Importers unavailable. Build actions manually.</Notice>
            ) : null}
            {capabilities?.openapiImporter ? (
              <div hidden={resolvedImportSource !== "openapi"}>
                <HttpOpenApiImport
                  api={api}
                  connections={connections}
                  canManage={canManage}
                  pushToast={pushToast}
                  onChanged={handleImportChanged}
                  onConnectionCreated={mergeConnectionIntoList}
                  onOpenInEditor={openNewEditor}
                />
              </div>
            ) : null}
            {capabilities?.curlImporter ? (
              <div hidden={resolvedImportSource !== "curl"}>
                <HttpCurlImport
                  api={api}
                  connections={connections}
                  canManage={canManage}
                  pushToast={pushToast}
                  onChanged={handleImportChanged}
                  onConnectionCreated={mergeConnectionIntoList}
                  onOpenInEditor={openNewEditor}
                />
              </div>
            ) : null}
          </div>

          <div
            role="tabpanel"
            id="http-tools-panel-test"
            aria-labelledby="http-tools-tab-test"
            hidden={activeTab !== "test"}
          >
            {testSourceLabel ? (
              <div className="http-tools-hint" style={{ marginBottom: 8 }}>
                Draft: <strong>{testSourceLabel}</strong>
              </div>
            ) : null}
            <HttpTestPanel
              api={api}
              draft={testDraft}
              canManage={canManage}
              pushToast={pushToast}
              onOpenEditor={() => setActiveTab("actions")}
            />
          </div>
        </>
      ) : null}

      <Dialog
        open={assignTarget !== null}
        onOpenChange={(open) => {
          if (!open) setAssignTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {assignTarget ? `Assign ${assignTarget.name}` : "Assign tool"}
            </DialogTitle>
            <DialogDescription>Save the tool to agent drafts.</DialogDescription>
          </DialogHeader>
          {assignTarget ? (
            <ToolAssignmentPanel
              key={assignTarget.id}
              toolIds={[assignTarget.id]}
              runtimeMode="live"
              readOnly={!canManage}
              title="Agents"
              onAssigned={() => {
                notifyWorkspaceToolCatalogChanged();
                void onChanged?.();
              }}
            />
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setAssignTarget(null)}
            >
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
