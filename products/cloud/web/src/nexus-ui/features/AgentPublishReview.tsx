import { useEffect, useMemo, useState } from "react";
import { Loading, Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { apiV1, errorMessage } from "../api";
import { useTransportEpoch } from "../providerConnections";
import type { AgentFixture } from "../types";
import {
  applyPinnedToolRecordsToContext,
  applyToolSelectionToConfig,
  diffAgentPermissions,
  loadAgentPublishBaseline,
  summarizeAgentPermissions,
  toolRiskLabel,
  toolRiskTone,
  type AgentBoundToolSummary,
  type AgentPermissionContext,
  type AgentPermissionDiff,
  type AgentPermissionSummary,
  type WorkspaceToolRecord,
} from "../toolBindings";
import { useWorkspaceToolCatalog } from "./ToolBindingPicker";

function baselineEmptyConfig(): Record<string, unknown> {
  return {};
}

function ToolMeta({ tool }: { tool: AgentBoundToolSummary }) {
  return (
    <span className="row wrap" style={{ gap: 5 }}>
      <StatusPill status={tool.sourceKind} tone="neutral" label={tool.sourceLabel} />
      {tool.risk ? (
        <StatusPill
          status={tool.risk}
          tone={toolRiskTone(tool.risk)}
          label={`${toolRiskLabel(tool.risk)} risk`}
        />
      ) : null}
      <StatusPill
        status={tool.requiresApproval ? "approval" : "auto"}
        tone={tool.requiresApproval ? "warning" : "neutral"}
        label={tool.requiresApproval ? "Approval" : "No approval"}
      />
      <StatusPill
        status="version"
        tone="neutral"
        label={tool.kind === "builtin" ? "Built-in" : tool.version !== null ? `Bound v${tool.version}` : "Version unknown"}
      />
    </span>
  );
}

function PermissionSummaryView({ summary }: { summary: AgentPermissionSummary }) {
  const toolsById = new Map<string, AgentBoundToolSummary>();
  for (const tool of [...summary.tools, ...summary.builtins]) {
    toolsById.set(tool.id, tool);
  }
  const hasBindings = summary.tools.length > 0 || summary.builtins.length > 0;
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="row wrap" style={{ gap: 5 }}>
        {summary.grants.length > 0 ? (
          summary.grants.map((grant) => (
            <StatusPill key={grant} status="grant" tone="info" label={grant} />
          ))
        ) : (
          <span className="cell-sub">No tool permissions</span>
        )}
      </div>
      {!hasBindings ? (
        <span className="cell-sub">No tools bound.</span>
      ) : (
        <div className="stack" style={{ gap: 6 }}>
          {summary.accounts.map((account) => (
            <div key={account.key} className="muted-box" style={{ padding: "8px 10px" }}>
              <div className="row-between wrap" style={{ gap: 6 }}>
                <span style={{ fontSize: 12.5, fontWeight: 600 }}>{account.name}</span>
                <span className="cell-sub">{account.toolIds.length} tools</span>
              </div>
              <div className="stack" style={{ gap: 5, marginTop: 6 }}>
                {account.toolIds.map((toolId) => {
                  const tool = toolsById.get(toolId);
                  return (
                    <div key={toolId} className="row-between wrap" style={{ gap: 6 }}>
                      <span style={{ fontSize: 12.5, minWidth: 0 }}>
                        {tool?.name ?? toolId}
                        {tool?.connectionMissing ? " · Connection unavailable" : ""}
                      </span>
                      {tool ? <ToolMeta tool={tool} /> : null}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
          {summary.builtins.length > 0 ? (
            <div className="muted-box" style={{ padding: "8px 10px" }}>
              <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Built-in tools</div>
              <div className="stack" style={{ gap: 5 }}>
                {summary.builtins.map((tool) => (
                  <div key={tool.id} className="row-between wrap" style={{ gap: 6 }}>
                    <span style={{ fontSize: 12.5 }}>
                      {tool.name}
                      {tool.available === false && tool.unavailableReason ? ` · ${tool.unavailableReason}` : ""}
                    </span>
                    <ToolMeta tool={tool} />
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

function PermissionDiffView({ diff }: { diff: AgentPermissionDiff }) {
  const rows: Array<{ tone: "added" | "changed" | "warning"; text: string }> = [];
  for (const grant of diff.addedGrants) {
    rows.push({ tone: "warning", text: `Added permission ${grant}` });
  }
  for (const grant of diff.removedGrants) {
    rows.push({ tone: "changed", text: `Removed permission ${grant}` });
  }
  for (const tool of diff.addedTools) {
    rows.push({
      tone: "added",
      text: `Added ${tool.name} · ${tool.sourceLabel} · ${toolRiskLabel(tool.risk)} · ${
        tool.requiresApproval ? "approval required" : "no approval"
      } · ${tool.version !== null ? `bound v${tool.version}` : "version unknown"}`,
    });
  }
  for (const tool of diff.removedTools) {
    rows.push({ tone: "changed", text: `Removed ${tool.name}` });
  }
  for (const tool of diff.addedBuiltins) {
    rows.push({ tone: "added", text: `Added built-in ${tool.name}` });
  }
  for (const tool of diff.removedBuiltins) {
    rows.push({ tone: "changed", text: `Removed built-in ${tool.name}` });
  }
  for (const change of diff.changedTools) {
    rows.push({ tone: "warning", text: `Changed ${change.name}: ${change.changes.join("; ")}` });
  }
  return (
    <div className="stack" style={{ gap: 8 }}>
      {diff.expandsPermissions ? (
        <Notice tone="warning">
          This publish expands tool access.
        </Notice>
      ) : null}
      <ul className="diff-list">
        {rows.length > 0 ? (
          rows.map((row, index) => (
            <li key={`${row.tone}-${index}`} className={row.tone}>
              {row.text}
            </li>
          ))
        ) : (
          <li className="changed">No tool or permission changes</li>
        )}
      </ul>
    </div>
  );
}

export function AgentPublishReview({
  agent,
  open,
  draftSelection,
  runtimeMode,
}: {
  agent: AgentFixture;
  open: boolean;
  draftSelection: { tools: readonly string[]; builtinTools: readonly string[] };
  runtimeMode: "fixture" | "live";
}) {
  const epoch = useTransportEpoch();
  const catalog = useWorkspaceToolCatalog(runtimeMode);
  const [liveState, setLiveState] = useState<{
    status: "idle" | "loading" | "ready" | "unavailable";
    config: Record<string, unknown> | null;
    pinnedTools: Record<string, WorkspaceToolRecord> | null;
    error: string | null;
  }>({ status: "idle", config: null, pinnedTools: null, error: null });

  useEffect(() => {
    if (!open) {
      setLiveState({ status: "idle", config: null, pinnedTools: null, error: null });
      return;
    }
    if (agent.liveVersion === null) {
      setLiveState({ status: "ready", config: null, pinnedTools: null, error: null });
      return;
    }
    if (runtimeMode !== "live") {
      setLiveState({
        status: "unavailable",
        config: null,
        pinnedTools: null,
        error: "Live permissions baseline is unavailable in fixture mode.",
      });
      return;
    }
    const controller = new AbortController();
    let active = true;
    setLiveState({ status: "loading", config: null, pinnedTools: null, error: null });
    void loadAgentPublishBaseline({
      agentId: agent.id,
      liveVersion: agent.liveVersion,
      signal: controller.signal,
      getJson: (path, signal) =>
        apiV1<unknown>("GET", path, undefined, {
          signal: signal ?? controller.signal,
        }),
    })
      .then((result) => {
        if (!active || controller.signal.aborted) return;
        if (result.status === "ready") {
          setLiveState({
            status: "ready",
            config: result.baseline.config,
            pinnedTools: result.baseline.pinnedTools,
            error: null,
          });
        } else {
          setLiveState({
            status: "unavailable",
            config: null,
            pinnedTools: null,
            error: result.error,
          });
        }
      })
      .catch((cause) => {
        if (!active || controller.signal.aborted) return;
        setLiveState({
          status: "unavailable",
          config: null,
          pinnedTools: null,
          error: errorMessage(cause),
        });
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [open, runtimeMode, epoch, agent.id, agent.liveVersion]);

  const context = useMemo<AgentPermissionContext>(
    () => ({
      tools: catalog.tools,
      mcpConnections: catalog.mcpConnections,
      httpConnections: catalog.httpConnections,
      builtinTools: catalog.builtinTools,
    }),
    [catalog.tools, catalog.mcpConnections, catalog.httpConnections, catalog.builtinTools],
  );

  const liveContext = useMemo(
    () =>
      liveState.pinnedTools
        ? applyPinnedToolRecordsToContext(context, liveState.pinnedTools)
        : null,
    [context, liveState.pinnedTools],
  );

  const draftConfig = useMemo(
    () =>
      applyToolSelectionToConfig(agent.rawConfig ?? {}, {
        toolIds: [...draftSelection.tools],
        builtinTools: [...draftSelection.builtinTools],
      }),
    [agent.rawConfig, draftSelection.tools, draftSelection.builtinTools],
  );

  const draftSummary = useMemo(
    () => summarizeAgentPermissions(draftConfig, context),
    [draftConfig, context],
  );

  const initialPublish = agent.liveVersion === null;
  const diff = useMemo(() => {
    if (initialPublish) {
      return diffAgentPermissions(baselineEmptyConfig(), draftConfig, context);
    }
    if (liveState.status === "ready" && liveState.config && liveContext) {
      return diffAgentPermissions(liveState.config, draftConfig, liveContext, context);
    }
    return null;
  }, [context, draftConfig, initialPublish, liveContext, liveState.config, liveState.status]);

  return (
    <div style={{ marginBottom: 12 }}>
      <div className="field-label" style={{ marginBottom: 7 }}>Tool permissions</div>
      {catalog.loading || (liveState.status === "loading" && !initialPublish) ? (
        <Loading label="Loading permissions…" />
      ) : initialPublish ? (
        <div className="stack" style={{ gap: 8 }}>
          {diff ? <PermissionDiffView diff={diff} /> : null}
          <PermissionSummaryView summary={draftSummary} />
        </div>
      ) : diff ? (
        <div className="stack" style={{ gap: 8 }}>
          <PermissionDiffView diff={diff} />
          <PermissionSummaryView summary={draftSummary} />
        </div>
      ) : (
        <div className="stack" style={{ gap: 8 }}>
          <Notice tone="warning">
            {liveState.error ? `Live permissions baseline unavailable: ${liveState.error}` : "Live permissions baseline unavailable."}
          </Notice>
          <PermissionSummaryView summary={draftSummary} />
        </div>
      )}
    </div>
  );
}
