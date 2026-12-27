import { useCallback, useEffect, useMemo, useState } from "react";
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

  const controlId = (prefix: string, value: string) =>
    `${prefix}-${value.replace(/[^a-zA-Z0-9_-]/g, "-")}`;

  return (
    <div className="stack" style={{ gap: compact ? 10 : 14 }}>
      <div className="tool-picker-section">
        <div className="row-between" style={{ gap: 8 }}>
          <span className="tool-picker-section-label">Connected tools</span>
          {onNavigate && hasAnyExternal ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => onNavigate("/tools")}
              disabled={disabled}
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
            {onNavigate ? (
              <Button type="button" size="sm" variant="outline" onClick={() => onNavigate("/tools")} disabled={disabled}>
                Connect tool
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="tool-picker-list">
            {choices.mcpReady.map((item) => {
              const id = controlId("tool-binding", item.toolId);
              return (
                <label
                  key={item.toolId}
                  htmlFor={id}
                  className={`tool-picker-row${disabled ? " is-disabled" : ""}`}
                >
                  <span className="tool-picker-row-main">
                    <Checkbox
                      id={id}
                      checked={toolIds.includes(item.toolId)}
                      onCheckedChange={() => toggleToolId(item.toolId)}
                      disabled={disabled}
                    />
                    <ToolIcon id={item.catalogueId} name={item.name} iconData={item.iconData} size={16} />
                    <span className="tool-picker-row-title">{item.name}</span>
                  </span>
                  <span className="tool-picker-row-meta">
                    {item.toolCount > 0 ? `${item.toolCount} tools` : item.host || "MCP"}
                  </span>
                </label>
              );
            })}

            {choices.otherTools.map((item) => {
              const id = controlId("tool-binding", item.toolId);
              return (
                <label
                  key={item.toolId}
                  htmlFor={id}
                  className={`tool-picker-row${disabled ? " is-disabled" : ""}`}
                >
                  <span className="tool-picker-row-main">
                    <Checkbox
                      id={id}
                      checked={toolIds.includes(item.toolId)}
                      onCheckedChange={() => toggleToolId(item.toolId)}
                      disabled={disabled}
                    />
                    <Icon name="Wrench" size={14} style={{ color: "var(--kt-muted)" }} aria-hidden="true" />
                    <span className="tool-picker-row-title">{item.name}</span>
                  </span>
                  <StatusPill status="kind" tone="neutral" label={item.kind} />
                </label>
              );
            })}

            {choices.mcpPending.map((connection) => {
              const id = controlId("tool-binding-pending", connection.id);
              return (
                <div key={connection.id} className="tool-picker-row is-disabled">
                  <span className="tool-picker-row-main">
                    <Checkbox id={id} checked={false} disabled />
                    <ToolIcon
                      id={connection.catalogueId}
                      name={connection.name}
                      iconData={connection.iconData}
                      size={16}
                    />
                    <Label htmlFor={id} className="tool-picker-row-title">{connection.name}</Label>
                  </span>
                  <span className="row" style={{ gap: 6 }}>
                    <StatusPill
                      status={connection.status}
                      tone="warning"
                      label={
                        connection.status === "needs_auth"
                          ? mcpStatusLabel(connection.status)
                          : "Discover tools"
                      }
                    />
                  </span>
                </div>
              );
            })}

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
        )}
      </div>

      <div className="tool-picker-section">
        <span className="tool-picker-section-label">Built-in tools</span>
        <div className="tool-picker-list">
          {catalog.builtinTools.map((item) => {
            const checked = builtinTools.includes(item.id);
            const unconfigured = item.configured === false;
            const rowDisabled = disabled || (unconfigured && !checked);
            const id = controlId("tool-binding-builtin", item.id);
            return (
              <div
                key={item.id}
                className={`tool-picker-row${rowDisabled ? " is-disabled" : ""}`}
              >
                <span className="tool-picker-row-main">
                  <Checkbox
                    id={id}
                    checked={checked}
                    onCheckedChange={() => toggleBuiltin(item.id)}
                    disabled={rowDisabled}
                  />
                  <Label htmlFor={id} className="tool-picker-row-title">{item.label}</Label>
                </span>
                {unconfigured ? (
                  <span className="row" style={{ gap: 6 }}>
                    <StatusPill status="not-configured" tone="warning" label="Not configured" />
                    {isWebSearchBuiltinTool(item.id) ? (
                      canSetupWebSearch ? (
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
                      ) : null
                    ) : onNavigate ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => onNavigate("/providers")}
                      >
                        Set up
                      </Button>
                    ) : null}
                  </span>
                ) : !compact ? (
                  <span className="tool-picker-row-meta">{item.description}</span>
                ) : null}
              </div>
            );
          })}
        </div>
        {catalog.builtinTools.some((item) => item.configured === false && builtinTools.includes(item.id)) ? (
          <Notice tone="warning" role="alert">
            <div className="stack" style={{ gap: 6 }}>
              <span>
                Web search is not configured on this server. Uncheck Web search / Web fetch or configure a web search
                provider before deploying.
              </span>
              {canSetupWebSearch ? (
                <div>
                  <Button type="button"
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
