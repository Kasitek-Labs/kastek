import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, RefreshCw, Wrench } from "lucide-react";
import { useAgentsUi } from "../context";
import { apiV1, errorMessage } from "../api";
import { Badge, Button } from "../primitives";
import { useTransportEpoch } from "../providerConnections";
import { ToolIcon } from "../ToolIcon";
import { WebSearchConfigModal } from "./WebSearchSection";
import {
  BUILTIN_TOOLS,
  buildWorkspaceToolChoices,
  isWebSearchBuiltinTool,
  mcpStatusLabel,
  normalizeBuiltinToolOptions,
  normalizeMcpConnection,
  subscribeWorkspaceToolCatalog,
  type BuiltinToolOption,
  type McpConnectionRecord,
  type WorkspaceToolRecord,
} from "../toolBindings";

export { isWebSearchBuiltinTool };

const FIXTURE_TOOLS: WorkspaceToolRecord[] = [
  { id: "crm.search_campaigns", name: "crm.search_campaigns", kind: "http", config: { description: "Search CRM campaigns" } },
  { id: "analytics.read", name: "analytics.read", kind: "http", config: { description: "Read analytics metrics" } },
  { id: "analytics.search_queries", name: "analytics.search_queries", kind: "http", config: { description: "Search query analytics" } },
  { id: "approval.request", name: "approval.request", kind: "custom", config: { description: "Request human approval" } },
  { id: "content.draft", name: "content.draft", kind: "custom", config: { description: "Create a content draft" } },
  { id: "helpdesk.search", name: "helpdesk.search", kind: "http", config: { description: "Search helpdesk tickets" } },
  { id: "helpdesk.apply_macro", name: "helpdesk.apply_macro", kind: "http", config: { description: "Apply a helpdesk macro" } },
];

export interface WorkspaceToolCatalogState {
  tools: WorkspaceToolRecord[];
  mcpConnections: McpConnectionRecord[];
  builtinTools: BuiltinToolOption[];
  loading: boolean;
  error: string | null;
  reload: () => void;
}

export function useWorkspaceToolCatalog(runtimeMode: "fixture" | "live"): WorkspaceToolCatalogState {
  const epoch = useTransportEpoch();
  const [reloadTick, setReloadTick] = useState(0);
  const [tools, setTools] = useState<WorkspaceToolRecord[]>(runtimeMode === "fixture" ? FIXTURE_TOOLS : []);
  const [mcpConnections, setMcpConnections] = useState<McpConnectionRecord[]>([]);
  const [builtinTools, setBuiltinTools] = useState<BuiltinToolOption[]>([...BUILTIN_TOOLS]);
  const [loading, setLoading] = useState(runtimeMode === "live");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (runtimeMode === "fixture") {
      setTools(FIXTURE_TOOLS);
      setMcpConnections([]);
      setBuiltinTools([...BUILTIN_TOOLS]);
      setLoading(false);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    void Promise.all([
      apiV1<{ tools?: WorkspaceToolRecord[] }>("GET", "/v1/tools"),
      apiV1<{ connections?: Array<Record<string, unknown>> }>("GET", "/v1/mcp/connections").catch(() => ({
        connections: [],
      })),
      apiV1<unknown>("GET", "/v1/tools/builtin").catch(() => ({ tools: [...BUILTIN_TOOLS] })),
    ])
      .then(([toolsRes, mcpRes, builtinRes]) => {
        if (cancelled) return;
        setTools(Array.isArray(toolsRes.tools) ? toolsRes.tools : []);
        setMcpConnections((mcpRes.connections ?? []).map(normalizeMcpConnection));
        setBuiltinTools(normalizeBuiltinToolOptions(builtinRes));
        setError(null);
      })
      .catch((cause) => {
        if (cancelled) return;
        setError(errorMessage(cause));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [runtimeMode, epoch, reloadTick]);

  const reload = useCallback(() => setReloadTick((value) => value + 1), []);

  useEffect(() => subscribeWorkspaceToolCatalog(reload), [reload]);

  return { tools, mcpConnections, builtinTools, loading, error, reload };
}

export function ToolBindingPicker({
  toolIds,
  builtinTools,
  onChange,
  disabled = false,
  runtimeMode,
  onNavigate,
  compact = false,
}: {
  toolIds: readonly string[];
  builtinTools: readonly string[];
  onChange: (next: { toolIds: string[]; builtinTools: string[] }) => void;
  disabled?: boolean;
  runtimeMode: "fixture" | "live";
  onNavigate?: (path: string) => void;
  compact?: boolean;
}) {
  const { permissions } = useAgentsUi();
  const canSetupWebSearch = runtimeMode === "live" && permissions.manageWebSearch;
  const [webSearchModalOpen, setWebSearchModalOpen] = useState(false);
  const [pendingWebToolId, setPendingWebToolId] = useState<string | null>(null);
  const catalog = useWorkspaceToolCatalog(runtimeMode);
  const choices = useMemo(
    () => buildWorkspaceToolChoices(catalog.tools, catalog.mcpConnections, toolIds),
    [catalog.tools, catalog.mcpConnections, toolIds],
  );

  const toggleToolId = (id: string) => {
    if (disabled) return;
    const next = toolIds.includes(id)
      ? toolIds.filter((item) => item !== id)
      : [...toolIds, id];
    onChange({ toolIds: next, builtinTools: [...builtinTools] });
  };

  const toggleBuiltin = (id: string) => {
    if (disabled) return;
    const next = builtinTools.includes(id)
      ? builtinTools.filter((item) => item !== id)
      : [...builtinTools, id];
    onChange({ toolIds: [...toolIds], builtinTools: next });
  };

  const hasAnyExternal =
    choices.mcpReady.length > 0 ||
    choices.mcpPending.length > 0 ||
    choices.otherTools.length > 0 ||
    choices.unknownAttachedIds.length > 0;

  return (
    <div className="stack" style={{ gap: compact ? 10 : 14 }}>
      <div className="tool-picker-section">
        <div className="row-between" style={{ gap: 8 }}>
          <span className="tool-picker-section-label">Connected tools</span>
          {onNavigate && hasAnyExternal ? (
            <button
              type="button"
              className="chip-btn"
              onClick={() => onNavigate("/tools")}
              disabled={disabled}
            >
              Manage tools
            </button>
          ) : null}
        </div>

        {catalog.loading ? (
          <div className="muted" style={{ fontSize: 12.5 }}>Loading tools…</div>
        ) : catalog.error ? (
          <div className="callout callout-warning" role="alert">
            <AlertTriangle size={15} />
            <div className="row-between wrap" style={{ gap: 8, width: "100%" }}>
              <span>{catalog.error}</span>
              <Button size="sm" variant="secondary" onClick={catalog.reload}>
                <RefreshCw size={12} /> Retry
              </Button>
            </div>
          </div>
        ) : !hasAnyExternal ? (
          <div className="tool-picker-empty">
            <span>No external tools connected.</span>
            {onNavigate ? (
              <Button size="sm" variant="secondary" onClick={() => onNavigate("/tools")} disabled={disabled}>
                Connect tool
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="tool-picker-list">
            {choices.mcpReady.map((item) => (
              <label
                key={item.toolId}
                className={`tool-picker-row${disabled ? " is-disabled" : ""}`}
              >
                <span className="tool-picker-row-main">
                  <input
                    type="checkbox"
                    checked={toolIds.includes(item.toolId)}
                    onChange={() => toggleToolId(item.toolId)}
                    disabled={disabled}
                  />
                  <ToolIcon id={item.catalogueId} name={item.name} iconData={item.iconData} size={16} />
                  <span className="tool-picker-row-title">{item.name}</span>
                </span>
                <span className="tool-picker-row-meta">
                  {item.toolCount > 0 ? `${item.toolCount} tools` : item.host || "MCP"}
                </span>
              </label>
            ))}

            {choices.otherTools.map((item) => (
              <label
                key={item.toolId}
                className={`tool-picker-row${disabled ? " is-disabled" : ""}`}
              >
                <span className="tool-picker-row-main">
                  <input
                    type="checkbox"
                    checked={toolIds.includes(item.toolId)}
                    onChange={() => toggleToolId(item.toolId)}
                    disabled={disabled}
                  />
                  <Wrench size={14} color="var(--muted)" aria-hidden="true" />
                  <span className="tool-picker-row-title">{item.name}</span>
                </span>
                <Badge tone="neutral">{item.kind}</Badge>
              </label>
            ))}

            {choices.mcpPending.map((connection) => (
              <div key={connection.id} className="tool-picker-row is-disabled">
                <span className="tool-picker-row-main">
                  <input type="checkbox" checked={false} disabled readOnly />
                  <ToolIcon
                    id={connection.catalogueId}
                    name={connection.name}
                    iconData={connection.iconData}
                    size={16}
                  />
                  <span className="tool-picker-row-title">{connection.name}</span>
                </span>
                <span className="row" style={{ gap: 6 }}>
                  <Badge tone="warning">
                    {connection.status === "needs_auth"
                      ? mcpStatusLabel(connection.status)
                      : "Discover tools"}
                  </Badge>
                </span>
              </div>
            ))}

            {choices.unknownAttachedIds.map((id) => (
              <label
                key={id}
                className={`tool-picker-row${disabled ? " is-disabled" : ""}`}
              >
                <span className="tool-picker-row-main">
                  <input
                    type="checkbox"
                    checked={toolIds.includes(id)}
                    onChange={() => toggleToolId(id)}
                    disabled={disabled}
                  />
                  <span className="tool-picker-row-title mono">{id}</span>
                </span>
                <Badge tone="warning">Unavailable</Badge>
              </label>
            ))}
          </div>
        )}
      </div>

      <div className="tool-picker-section">
        <span className="tool-picker-section-label">Built-in tools</span>
        <div className="tool-picker-list">
          {catalog.builtinTools.map((item) => {
            const checked = builtinTools.includes(item.id);
            const unconfigured = item.configured === false;
            const rowDisabled = disabled || (unconfigured && !checked);
            return (
              <label
                key={item.id}
                className={`tool-picker-row${rowDisabled ? " is-disabled" : ""}`}
              >
                <span className="tool-picker-row-main">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleBuiltin(item.id)}
                    disabled={rowDisabled}
                  />
                  <span className="tool-picker-row-title">{item.label}</span>
                </span>
                {unconfigured ? (
                  <span className="row" style={{ gap: 6 }}>
                    <Badge tone="warning">Not configured</Badge>
                    {isWebSearchBuiltinTool(item.id) ? (
                      canSetupWebSearch ? (
                        <button
                          type="button"
                          className="chip-btn"
                          onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            setPendingWebToolId(item.id);
                            setWebSearchModalOpen(true);
                          }}
                        >
                          Set up
                        </button>
                      ) : null
                    ) : onNavigate ? (
                      <button
                        type="button"
                        className="chip-btn"
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          onNavigate("/providers");
                        }}
                      >
                        Set up
                      </button>
                    ) : null}
                  </span>
                ) : !compact ? (
                  <span className="tool-picker-row-meta">{item.description}</span>
                ) : null}
              </label>
            );
          })}
        </div>
        {catalog.builtinTools.some((item) => item.configured === false && builtinTools.includes(item.id)) ? (
          <div className="callout callout-warning" role="alert" style={{ marginTop: 8 }}>
            <AlertTriangle size={15} />
            <div className="stack" style={{ gap: 6 }}>
              <span>
                Web search is not configured on this server. Uncheck Web search / Web fetch or configure a web search
                provider before deploying.
              </span>
              {canSetupWebSearch ? (
                <div>
                  <Button
                    size="sm"
                    variant="secondary"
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
          </div>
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
