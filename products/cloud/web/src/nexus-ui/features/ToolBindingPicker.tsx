import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { Loading, Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Icon } from "@kasitek-labs/ui/icons";
import { Label } from "@kasitek-labs/ui/label";
import { useAgentsUi } from "../context";
import { apiV1, errorMessage } from "../api";
import { useTransportEpoch } from "../providerConnections";
import { ToolIcon } from "../ToolIcon";
import { WebSearchConfigModal } from "./WebSearchSection";
import {
  BUILTIN_TOOLS,
  LEGACY_TOOL_CAPABILITIES,
  buildWorkspaceToolChoices,
  builtinToolAvailability,
  createToolCatalogRequestGuard,
  isWebSearchBuiltinTool,
  normalizeBuiltinToolOptions,
  normalizeHttpConnections,
  normalizeMcpConnection,
  normalizeToolCapabilities,
  subscribeWorkspaceToolCatalog,
  toolCapabilitiesUpgradeLabel,
  toolRiskLabel,
  toolRiskTone,
  type BuiltinToolOption,
  type HttpConnectionRecord,
  type McpConnectionRecord,
  type ToolCapabilities,
  type WorkspaceAgentToolHolder,
  type WorkspaceToolRecord,
} from "../toolBindings";

export { isWebSearchBuiltinTool };

const FIXTURE_TOOLS: WorkspaceToolRecord[] = [
  {
    id: "crm.search_campaigns",
    name: "crm.search_campaigns",
    kind: "http",
    latest_version: 3,
    config: {
      displayName: "Search campaigns",
      description: "Search CRM campaigns",
      connectionId: "conn_crm_prod",
      risk: "read",
      httpAction: { method: "GET", pathTemplate: "/v1/campaigns", source: { kind: "openapi" } },
    },
  },
  {
    id: "analytics.read",
    name: "analytics.read",
    kind: "http",
    latest_version: 2,
    config: {
      displayName: "Read analytics",
      description: "Read analytics metrics",
      connectionId: "conn_analytics",
      risk: "read",
      httpAction: { method: "GET", pathTemplate: "/v1/metrics", source: { kind: "manual" } },
    },
  },
  {
    id: "analytics.search_queries",
    name: "analytics.search_queries",
    kind: "http",
    latest_version: 1,
    config: {
      displayName: "Search query analytics",
      description: "Search query analytics",
      connectionId: "conn_analytics",
      risk: "read",
      httpAction: { method: "GET", pathTemplate: "/v1/metrics/queries", source: { kind: "curl" } },
    },
  },
  {
    id: "approval.request",
    name: "approval.request",
    kind: "custom",
    latest_version: 1,
    config: { description: "Request human approval" },
  },
  {
    id: "content.draft",
    name: "content.draft",
    kind: "custom",
    latest_version: 1,
    config: { description: "Create a content draft" },
  },
  {
    id: "helpdesk.search",
    name: "helpdesk.search",
    kind: "http",
    latest_version: 4,
    config: {
      displayName: "Search tickets",
      description: "Search helpdesk tickets",
      connectionId: "conn_helpdesk",
      risk: "read",
      httpAction: { method: "GET", pathTemplate: "/v1/tickets", source: { kind: "openapi" } },
    },
  },
  {
    id: "helpdesk.apply_macro",
    name: "helpdesk.apply_macro",
    kind: "http",
    latest_version: 2,
    config: {
      displayName: "Apply macro",
      description: "Apply a helpdesk macro",
      connectionId: "conn_helpdesk",
      risk: "write",
      requiresApproval: true,
      retry: { mode: "manual" },
      httpAction: { method: "POST", pathTemplate: "/v1/tickets/macro", source: { kind: "manual" } },
    },
  },
];

const FIXTURE_HTTP_CONNECTIONS: HttpConnectionRecord[] = [
  {
    id: "conn_crm_prod",
    name: "Acme CRM — Production",
    baseUrl: "https://api.acme-crm.example",
    healthPath: "/v1/me",
    authType: "bearer",
    hasAuth: true,
    status: "available",
    verificationState: "verified",
    testProof: "authenticated",
    lastHealthAt: null,
    lastErrorCode: null,
    revision: 2,
  },
  {
    id: "conn_analytics",
    name: "Acme Analytics",
    baseUrl: "https://analytics.acme.example",
    healthPath: null,
    authType: "api_key",
    hasAuth: true,
    status: "available",
    verificationState: "verified",
    testProof: "authenticated",
    lastHealthAt: null,
    lastErrorCode: null,
    revision: 1,
  },
  {
    id: "conn_helpdesk",
    name: "Helpdesk — Support",
    baseUrl: "https://helpdesk.acme.example",
    healthPath: "/health",
    authType: "basic",
    hasAuth: true,
    status: "available",
    verificationState: "verified",
    testProof: "authenticated",
    lastHealthAt: null,
    lastErrorCode: null,
    revision: 3,
  },
];

const FIXTURE_BUILTIN_TOOLS: BuiltinToolOption[] = BUILTIN_TOOLS.map((tool) => ({
  ...tool,
  configured: true,
  requiresSetup: false,
  risk: "read",
}));

const FIXTURE_TOOL_CAPABILITIES: ToolCapabilities = {
  detected: true,
  legacy: false,
  serverVersion: "fixture",
  apiVersion: "1.0",
  httpConnections: true,
  httpActionBuilder: true,
  httpImporters: ["openapi", "curl"],
  mcpCatalogueSearch: true,
  builtinMetadata: true,
};

export interface WorkspaceToolCatalogState {
  tools: WorkspaceToolRecord[];
  mcpConnections: McpConnectionRecord[];
  httpConnections: HttpConnectionRecord[];
  builtinTools: BuiltinToolOption[];
  capabilities: ToolCapabilities;
  builtinMetadataAvailable: boolean;
  loading: boolean;
  error: string | null;
  reload: () => void;
}

export function useWorkspaceToolCatalog(runtimeMode: "fixture" | "live"): WorkspaceToolCatalogState {
  const epoch = useTransportEpoch();
  const requestGuard = useRef(createToolCatalogRequestGuard());
  const lastScopeRef = useRef<string>("");
  const [reloadTick, setReloadTick] = useState(0);
  const [tools, setTools] = useState<WorkspaceToolRecord[]>(
    runtimeMode === "fixture" ? FIXTURE_TOOLS : [],
  );
  const [mcpConnections, setMcpConnections] = useState<McpConnectionRecord[]>([]);
  const [httpConnections, setHttpConnections] = useState<HttpConnectionRecord[]>(
    runtimeMode === "fixture" ? FIXTURE_HTTP_CONNECTIONS : [],
  );
  const [builtinTools, setBuiltinTools] = useState<BuiltinToolOption[]>(
    runtimeMode === "fixture" ? FIXTURE_BUILTIN_TOOLS : [...BUILTIN_TOOLS],
  );
  const [capabilities, setCapabilities] = useState<ToolCapabilities>(
    runtimeMode === "fixture" ? FIXTURE_TOOL_CAPABILITIES : LEGACY_TOOL_CAPABILITIES,
  );
  const [builtinMetadataAvailable, setBuiltinMetadataAvailable] = useState(
    runtimeMode === "fixture",
  );
  const [loading, setLoading] = useState(runtimeMode === "live");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const guard = requestGuard.current;
    if (runtimeMode === "fixture") {
      guard.invalidate();
      lastScopeRef.current = "fixture";
      setTools(FIXTURE_TOOLS);
      setMcpConnections([]);
      setHttpConnections(FIXTURE_HTTP_CONNECTIONS);
      setBuiltinTools(FIXTURE_BUILTIN_TOOLS);
      setCapabilities(FIXTURE_TOOL_CAPABILITIES);
      setBuiltinMetadataAvailable(true);
      setLoading(false);
      setError(null);
      return;
    }

    const scopeKey = `${runtimeMode}:${epoch}`;
    const token = guard.activate(scopeKey);
    const controller = new AbortController();
    if (lastScopeRef.current !== scopeKey) {
      lastScopeRef.current = scopeKey;
      // Discard cached results immediately when the active server changes.
      setTools([]);
      setMcpConnections([]);
      setHttpConnections([]);
      setBuiltinTools([...BUILTIN_TOOLS]);
      setCapabilities(LEGACY_TOOL_CAPABILITIES);
      setBuiltinMetadataAvailable(false);
      setError(null);
    }
    setLoading(true);
    setError(null);

    const fetchJson = <T,>(path: string): Promise<
      { ok: true; value: T } | { ok: false; error: unknown }
    > =>
      apiV1<T>("GET", path, undefined, { signal: controller.signal })
        .then((value) => ({ ok: true as const, value }))
        .catch((cause) => ({ ok: false as const, error: cause }));

    void Promise.all([
      fetchJson<{ tools?: WorkspaceToolRecord[] }>("/v1/tools"),
      fetchJson<unknown>("/v1/capabilities"),
      fetchJson<{ connections?: Array<Record<string, unknown>> }>("/v1/mcp/connections"),
      fetchJson<unknown>("/v1/http-connections?limit=100"),
      fetchJson<unknown>("/v1/tools/builtin"),
    ] as const)
      .then(([toolsResult, capabilitiesResult, mcpResult, httpResult, builtinResult]) => {
        if (controller.signal.aborted || !guard.isCurrent(token)) return;
        const capabilitiesValue = capabilitiesResult.ok
          ? normalizeToolCapabilities(capabilitiesResult.value)
          : { ...LEGACY_TOOL_CAPABILITIES };
        setCapabilities(capabilitiesValue);
        if (toolsResult.ok) {
          setTools(Array.isArray(toolsResult.value.tools) ? toolsResult.value.tools : []);
          setError(null);
        } else {
          setTools([]);
          setError(errorMessage(toolsResult.error));
        }
        setMcpConnections(
          mcpResult.ok
            ? (mcpResult.value.connections ?? []).map(normalizeMcpConnection)
            : [],
        );
        setHttpConnections(httpResult.ok ? normalizeHttpConnections(httpResult.value) : []);
        setBuiltinMetadataAvailable(capabilitiesValue.builtinMetadata && builtinResult.ok);
        setBuiltinTools(
          builtinResult.ok
            ? normalizeBuiltinToolOptions(builtinResult.value)
            : [...BUILTIN_TOOLS],
        );
        setLoading(false);
      })
      .catch((cause) => {
        if (controller.signal.aborted || !guard.isCurrent(token)) return;
        setError(errorMessage(cause));
        setLoading(false);
      });

    return () => {
      controller.abort();
      guard.invalidate();
    };
  }, [runtimeMode, epoch, reloadTick]);

  const reload = useCallback(() => setReloadTick((value) => value + 1), []);

  useEffect(() => subscribeWorkspaceToolCatalog(reload), [reload]);

  return {
    tools,
    mcpConnections,
    httpConnections,
    builtinTools,
    capabilities,
    builtinMetadataAvailable,
    loading,
    error,
    reload,
  };
}

export function ToolBindingPicker({
  toolIds,
  builtinTools,
  onChange,
  disabled = false,
  runtimeMode,
  onNavigate,
  compact = false,
  agents,
  selectedAgentsByTool,
}: {
  toolIds: readonly string[];
  builtinTools: readonly string[];
  onChange: (next: { toolIds: string[]; builtinTools: string[] }) => void;
  disabled?: boolean;
  runtimeMode: "fixture" | "live";
  onNavigate?: (path: string) => void;
  compact?: boolean;
  agents?: readonly WorkspaceAgentToolHolder[];
  selectedAgentsByTool?: Readonly<Record<string, readonly string[]>>;
}) {
  const { permissions, allAgents } = useAgentsUi();
  const canSetupWebSearch = runtimeMode === "live" && permissions.manageWebSearch && !disabled;
  const [webSearchModalOpen, setWebSearchModalOpen] = useState(false);
  const [pendingWebToolId, setPendingWebToolId] = useState<string | null>(null);
  const epoch = useTransportEpoch();
  useEffect(() => {
    setWebSearchModalOpen(false);
    setPendingWebToolId(null);
  }, [epoch, runtimeMode]);
  const catalog = useWorkspaceToolCatalog(runtimeMode);
  const agentHolders = useMemo<readonly WorkspaceAgentToolHolder[]>(
    () =>
      agents ??
      allAgents.map((agent) => ({
        id: agent.id,
        name: agent.name,
        tools: agent.tools,
        builtinTools: agent.builtinTools ?? [],
      })),
    [agents, allAgents],
  );
  const choices = useMemo(
    () =>
      buildWorkspaceToolChoices(catalog.tools, catalog.mcpConnections, toolIds, {
        httpConnections: catalog.httpConnections,
        agents: agentHolders,
        ...(selectedAgentsByTool ? { selectedAgentsByTool } : {}),
      }),
    [
      catalog.tools,
      catalog.mcpConnections,
      catalog.httpConnections,
      toolIds,
      agentHolders,
      selectedAgentsByTool,
    ],
  );

  const toggleToolId = (id: string) => {
    if (disabled) return;
    const action = choices.actions.find((entry) => entry.toolId === id);
    if (action && !action.available && !toolIds.includes(id)) return;
    const next = toolIds.includes(id)
      ? toolIds.filter((item) => item !== id)
      : [...toolIds, id];
    onChange({ toolIds: next, builtinTools: [...builtinTools] });
  };

  const toggleBuiltin = (id: string) => {
    if (disabled) return;
    const option = catalog.builtinTools.find((entry) => entry.id === id);
    if (option && builtinToolAvailability(option).available === false && !builtinTools.includes(id)) {
      return;
    }
    const next = builtinTools.includes(id)
      ? builtinTools.filter((item) => item !== id)
      : [...builtinTools, id];
    onChange({ toolIds: [...toolIds], builtinTools: next });
  };

  const hasAnyExternal =
    choices.connectionGroups.length > 0 || choices.unknownAttachedIds.length > 0;
  const upgradeMessage = toolCapabilitiesUpgradeLabel(catalog.capabilities);
  const selectedUnavailableBuiltins = catalog.builtinTools.filter(
    (item) => builtinToolAvailability(item).available === false && builtinTools.includes(item.id),
  );

  const controlId = (prefix: string, value: string) =>
    `${prefix}-${value.replace(/[^a-zA-Z0-9_-]/g, "-")}`;

  return (
    <div className="stack" style={{ gap: compact ? 10 : 14 }}>
      <div className="tool-picker-section">
        <div className="row-between" style={{ gap: 8 }}>
          <span className="tool-picker-section-label">Connected tools</span>
          {!disabled && onNavigate && hasAnyExternal ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => onNavigate("/tools")}
            >
              Manage tools
            </Button>
          ) : null}
        </div>

        {catalog.loading ? (
          <Loading label="Loading tools…" />
        ) : catalog.error ? (
          <Notice tone="warning" role="alert">
            <div className="row-between wrap" style={{ gap: 8, width: "100%" }}>
              <span>{catalog.error}</span>
              <Button type="button" size="sm" variant="outline" onClick={catalog.reload}>
                <Icon name="RefreshCw" size={12} /> Retry
              </Button>
            </div>
          </Notice>
        ) : !hasAnyExternal ? (
          <div className="tool-picker-empty">
            <span>No external tools connected.</span>
            {!disabled && onNavigate ? (
              <Button type="button" size="sm" variant="outline" onClick={() => onNavigate("/tools")}>
                Connect tool
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="stack" style={{ gap: 10 }}>
            {upgradeMessage ? (
              <Notice tone="info">
                <div className="row-between wrap" style={{ gap: 8 }}>
                  <span>{upgradeMessage}</span>
                  {!disabled && onNavigate ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => onNavigate("/tools")}
                    >
                      View tools
                    </Button>
                  ) : null}
                </div>
              </Notice>
            ) : null}
            {choices.connectionGroups.map((group) => {
              const first = group.tools[0];
              return (
                <div key={group.key} className="tool-picker-section">
                  <div className="row-between wrap" style={{ gap: 6 }}>
                    <span className="tool-picker-row-main" style={{ flex: "0 1 auto", width: "auto" }}>
                      {group.kind === "http" ? (
                        <ToolIcon id="http" name={group.name} size={16} />
                      ) : group.kind === "mcp" ? (
                        <ToolIcon
                          id={first?.catalogueId ?? "custom-mcp"}
                          name={group.name}
                          iconData={first?.iconData}
                          size={16}
                        />
                      ) : (
                        <Icon name="Wrench" size={14} style={{ color: "var(--kt-muted)" }} aria-hidden="true" />
                      )}
                      <span className="tool-picker-row-title" style={{ fontSize: 12.5 }}>
                        {group.name}
                      </span>
                    </span>
                    <span className="row wrap" style={{ gap: 5, justifyContent: "flex-end" }}>
                      {group.kind !== "custom" ? (
                        <StatusPill
                          status={group.status}
                          tone={group.statusTone}
                          label={group.statusLabel}
                        />
                      ) : null}
                      {group.risk ? (
                        <StatusPill
                          status={group.risk}
                          tone={toolRiskTone(group.risk)}
                          label={`${toolRiskLabel(group.risk)} risk`}
                        />
                      ) : null}
                      {group.accountLabel ? (
                        <span className="tool-picker-row-meta">{group.accountLabel}</span>
                      ) : null}
                      {group.host ? (
                        <span className="tool-picker-row-meta mono">{group.host}</span>
                      ) : null}
                    </span>
                  </div>

                  {group.tools.length > 0 ? (
                    <div className="tool-picker-list">
                      {group.tools.map((item) => {
                        const id = controlId("tool-binding", item.toolId);
                        const checked = toolIds.includes(item.toolId);
                        const selectable = item.available || checked;
                        const rowDisabled = disabled || !selectable;
                        return (
                          <label
                            key={item.toolId}
                            htmlFor={id}
                            className={`tool-picker-row${rowDisabled ? " is-disabled" : ""}`}
                            style={{ flexWrap: "wrap" }}
                          >
                            <span className="tool-picker-row-main">
                              <Checkbox
                                id={id}
                                checked={checked}
                                onCheckedChange={() => toggleToolId(item.toolId)}
                                disabled={rowDisabled}
                              />
                              {item.sourceKind === "http" ? (
                                <ToolIcon id="http" name={item.name} size={16} />
                              ) : item.sourceKind === "mcp" ? (
                                <ToolIcon
                                  id={item.catalogueId ?? "custom-mcp"}
                                  name={item.name}
                                  iconData={item.iconData}
                                  size={16}
                                />
                              ) : (
                                <Icon
                                  name="Wrench"
                                  size={14}
                                  style={{ color: "var(--kt-muted)" }}
                                  aria-hidden="true"
                                />
                              )}
                              <span className="stack" style={{ gap: 2, minWidth: 0 }}>
                                <span className="tool-picker-row-title">{item.name}</span>
                                <span className="cell-sub" style={{ fontSize: 11.5 }}>
                                  {item.sourceLabel}
                                  {item.method ? ` · ${item.method}${item.path ? ` ${item.path}` : ""}` : ""}
                                  {" · "}
                                  <span title="Version bound when the agent is published">
                                    {item.version !== null ? `v${item.version}` : "Version unknown"}
                                  </span>
                                  {" · "}
                                  {item.requiresApproval ? "Approval required" : "No approval"}
                                </span>
                                {item.selectedAgents.length > 0 ? (
                                  <span className="cell-sub" style={{ fontSize: 11.5 }}>
                                    Used by {item.selectedAgents.join(", ")}
                                  </span>
                                ) : null}
                                {!compact && item.description ? (
                                  <span className="cell-sub" style={{ fontSize: 11.5 }}>
                                    {item.description}
                                  </span>
                                ) : null}
                                {!item.available && item.unavailableReason ? (
                                  <span className="cell-sub" style={{ fontSize: 11.5, color: "var(--kt-warning)" }}>
                                    {item.unavailableReason}
                                  </span>
                                ) : null}
                              </span>
                            </span>
                            <span className="row wrap" style={{ gap: 5, justifyContent: "flex-end" }}>
                              <StatusPill
                                status={item.risk}
                                tone={toolRiskTone(item.risk)}
                                label={toolRiskLabel(item.risk)}
                              />
                              <StatusPill
                                status={item.requiresApproval ? "approval" : "auto"}
                                tone={item.requiresApproval ? "warning" : "neutral"}
                                label={item.requiresApproval ? "Approval" : "No approval"}
                              />
                              {!item.available ? (
                                <StatusPill status="unavailable" tone="warning" label="Unavailable" />
                              ) : null}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  ) : group.pending ? (
                    <div className="tool-picker-row is-disabled" style={{ flexWrap: "wrap" }}>
                      <span className="tool-picker-row-main">
                        <Checkbox
                          id={controlId("tool-binding-pending", group.connectionId ?? group.key)}
                          checked={false}
                          disabled
                        />
                        <span className="tool-picker-row-title">
                          {group.status === "needs_auth" ? "Reconnect to discover tools" : "Discover tools"}
                        </span>
                      </span>
                      <span className="row wrap" style={{ gap: 6, justifyContent: "flex-end" }}>
                        <StatusPill
                          status={group.status}
                          tone={group.statusTone}
                          label={group.statusLabel}
                        />
                      </span>
                    </div>
                  ) : null}
                </div>
              );
            })}

            {choices.unknownAttachedIds.length > 0 ? (
              <div className="tool-picker-section">
                <span className="tool-picker-section-label">Unavailable tools</span>
                <div className="tool-picker-list">
                  {choices.unknownAttachedIds.map((id) => {
                    const control = controlId("tool-binding-unknown", id);
                    return (
                      <label
                        key={id}
                        htmlFor={control}
                        className={`tool-picker-row${disabled ? " is-disabled" : ""}`}
                      >
                        <span className="tool-picker-row-main">
                          <Checkbox
                            id={control}
                            checked={toolIds.includes(id)}
                            onCheckedChange={() => toggleToolId(id)}
                            disabled={disabled}
                          />
                          <span className="tool-picker-row-title mono">{id}</span>
                        </span>
                        <StatusPill status="unavailable" tone="warning" label="Unavailable" />
                      </label>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
        )}
      </div>

      <div className="tool-picker-section">
        <span className="tool-picker-section-label">Built-in tools</span>
        {!catalog.builtinMetadataAvailable && !catalog.loading ? (
          <Notice tone="info">
            Built-in tool availability is not reported by this server. Upgrade Agent Server to verify prerequisites.
          </Notice>
        ) : null}
        <div className="tool-picker-list">
          {catalog.builtinTools.map((item) => {
            const checked = builtinTools.includes(item.id);
            const availability = builtinToolAvailability(item);
            const unconfigured = availability.available === false;
            const rowDisabled =
              disabled || (unconfigured ? !checked : !availability.selectableWhenUnchecked && !checked);
            const id = controlId("tool-binding-builtin", item.id);
            const risk = item.risk ?? "read";
            return (
              <div
                key={item.id}
                className={`tool-picker-row${rowDisabled ? " is-disabled" : ""}`}
                style={{ flexWrap: "wrap" }}
              >
                <span className="tool-picker-row-main">
                  <Checkbox
                    id={id}
                    checked={checked}
                    onCheckedChange={() => toggleBuiltin(item.id)}
                    disabled={rowDisabled}
                  />
                  <span className="stack" style={{ gap: 2, minWidth: 0 }}>
                    <Label htmlFor={id} className="tool-picker-row-title">{item.label}</Label>
                    {!compact && (item.description || availability.reason) ? (
                      <span className="cell-sub" style={{ fontSize: 11.5 }}>
                        {[item.description, availability.reason].filter(Boolean).join(" · ")}
                      </span>
                    ) : null}
                  </span>
                </span>
                <span className="row wrap" style={{ gap: 6, justifyContent: "flex-end" }}>
                  <StatusPill
                    status={risk}
                    tone={toolRiskTone(risk)}
                    label={toolRiskLabel(risk)}
                  />
                  {unconfigured ? (
                    <>
                      <StatusPill status="not-configured" tone="warning" label={availability.statusLabel} />
                      {!disabled && isWebSearchBuiltinTool(item.id) && canSetupWebSearch ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setPendingWebToolId(item.id);
                            setWebSearchModalOpen(true);
                          }}
                        >
                          Set up
                        </Button>
                      ) : !disabled && !isWebSearchBuiltinTool(item.id) && onNavigate ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => onNavigate("/providers")}
                        >
                          Set up
                        </Button>
                      ) : null}
                    </>
                  ) : availability.available === null ? (
                    <StatusPill status="unknown" tone="warning" label={availability.statusLabel} />
                  ) : !compact ? (
                    <span className="tool-picker-row-meta">{item.description}</span>
                  ) : null}
                </span>
              </div>
            );
          })}
        </div>
        {selectedUnavailableBuiltins.length > 0 ? (
          <Notice tone="warning" role="alert">
            <div className="stack" style={{ gap: 6 }}>
              <span>
                {selectedUnavailableBuiltins.map((item) => item.label).join(" / ")} not configured on this server.
                Uncheck before deploying or configure the prerequisite.
              </span>
              {!disabled && canSetupWebSearch ? (
                <div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setPendingWebToolId(null);
                      setWebSearchModalOpen(true);
                    }}
                  >
                    Configure web search
                  </Button>
                </div>
              ) : null}
            </div>
          </Notice>
        ) : null}
      </div>
      {canSetupWebSearch ? (
        <WebSearchConfigModal
          open={webSearchModalOpen}
          defaultEnabled
          onClose={() => {
            setWebSearchModalOpen(false);
            setPendingWebToolId(null);
          }}
          onSaved={(next) => {
            const autoSelectId = pendingWebToolId;
            setWebSearchModalOpen(false);
            setPendingWebToolId(null);
            catalog.reload();
            if (next.enabled && autoSelectId && !builtinTools.includes(autoSelectId)) {
              onChange({ toolIds: [...toolIds], builtinTools: [...builtinTools, autoSelectId] });
            }
          }}
        />
      ) : null}
    </div>
  );
}
