import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { Loading, Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Label } from "@kasitek-labs/ui/label";
import { errorMessage, getNexusTransport } from "../api";
import { useAgentsUi } from "../context";
import { useTransportEpoch } from "../providerConnections";
import {
  actionForTool,
  BUILTIN_TOOLS,
  agentUsesTool,
  buildWorkspaceToolChoices,
  mergeToolIntoAgentConfig,
  nextAgentToolIds,
  toolRiskLabel,
  toolRiskTone,
  type ToolActionChoice,
} from "../toolBindings";
import { useWorkspaceToolCatalog } from "./ToolBindingPicker";

export interface ToolAssignmentAgent {
  id: string;
  name: string;
  tools: readonly string[];
  builtinTools?: readonly string[];
  canAuthor: boolean;
}

export interface ToolAssignmentFailure {
  agentId: string;
  agentName: string;
  message: string;
}

export interface ToolAssignmentResult {
  assignedAgentIds: string[];
  removedAgentIds: string[];
  unchangedAgentIds: string[];
  failed: ToolAssignmentFailure[];
}

export interface ToolAssignmentController {
  agents: ToolAssignmentAgent[];
  canAssign: boolean;
  assignTool: (
    toolId: string,
    selectedAgentIds: readonly string[],
  ) => Promise<ToolAssignmentResult>;
}

/**
 * Assign or remove a saved workspace tool on agent drafts. Every write reloads
 * the agent draft first so revisions and unrelated configuration stay intact.
 *
 * ApplicationsScreen hook usage:
 *   const assignment = useToolAssignment(runtimeMode);
 *   const result = await assignment.assignTool(savedToolId, [agentId]);
 *   notifyWorkspaceToolCatalogChanged();
 */
export function useToolAssignment(runtimeMode: "fixture" | "live"): ToolAssignmentController {
  const {
    allAgents,
    permissions,
    role,
    loadAgentDetail,
    saveAgentDraft,
  } = useAgentsUi();
  const canAssign = runtimeMode === "fixture" ? role !== "member" : permissions.author;

  const agents = useMemo<ToolAssignmentAgent[]>(
    () =>
      allAgents.map((agent) => ({
        id: agent.id,
        name: agent.name,
        tools: agent.tools,
        builtinTools: agent.builtinTools ?? [],
        canAuthor:
          runtimeMode === "fixture"
            ? role !== "member"
            : permissions.author && (agent.can?.author ?? true),
      })),
    [allAgents, permissions.author, role, runtimeMode],
  );

  const assignTool = useCallback(
    async (
      toolId: string,
      selectedAgentIds: readonly string[],
    ): Promise<ToolAssignmentResult> => {
      const result: ToolAssignmentResult = {
        assignedAgentIds: [],
        removedAgentIds: [],
        unchangedAgentIds: [],
        failed: [],
      };
      if (!toolId || !canAssign) {
        return {
          ...result,
          failed: [{ agentId: "", agentName: "", message: "Author access is required to assign tools." }],
        };
      }
      const transport = getNexusTransport();
      const checkScope = () => {
        if (getNexusTransport() !== transport) throw new Error("Server changed. Review the tool assignment again.");
      };
      const selected = new Set(selectedAgentIds.filter(Boolean));
      for (const agent of agents) {
        const shouldHave = selected.has(agent.id);
        const currentlyHas = agentUsesTool(agent, toolId);
        if (shouldHave === currentlyHas) {
          if (shouldHave) result.unchangedAgentIds.push(agent.id);
          continue;
        }
        if (!agent.canAuthor) {
          result.failed.push({
            agentId: agent.id,
            agentName: agent.name,
            message: "Author access is required to change this agent.",
          });
          continue;
        }
        try {
          checkScope();
          const detail = await loadAgentDetail(agent.id);
          checkScope();
          const builtin = BUILTIN_TOOLS.some(entry => entry.id === toolId);
          const nextTools = builtin ? [...detail.tools] : nextAgentToolIds(detail.tools, toolId, shouldHave);
          const nextBuiltins = builtin
            ? nextAgentToolIds(detail.builtinTools ?? [], toolId, shouldHave)
            : [...(detail.builtinTools ?? [])];
          const nextConfig = mergeToolIntoAgentConfig(detail.rawConfig ?? {}, toolId, shouldHave);
          const saved = await saveAgentDraft(
            detail.id,
            {
              instructions: detail.instructions,
              model: detail.model,
              connectionId: detail.connectionId ?? null,
              tools: nextTools,
              builtinTools: nextBuiltins,
              knowledge: [...(detail.knowledge ?? [])],
              memoryBindingId: detail.memoryBindingId ?? null,
            },
            {
              revision: detail.draftRevision ?? 1,
              expectedConfigHash: detail.configHash ?? null,
              config: nextConfig,
            },
          );
          checkScope();
          if (!saved.ok) {
            result.failed.push({
              agentId: agent.id,
              agentName: agent.name,
              message: saved.message,
            });
            continue;
          }
          if (shouldHave) result.assignedAgentIds.push(agent.id);
          else result.removedAgentIds.push(agent.id);
        } catch (error) {
          result.failed.push({
            agentId: agent.id,
            agentName: agent.name,
            message: errorMessage(error),
          });
          if (getNexusTransport() !== transport) break;
        }
      }
      return result;
    },
    [agents, canAssign, loadAgentDetail, saveAgentDraft],
  );

  return { agents, canAssign, assignTool };
}

function controlId(prefix: string, toolId: string, agentId: string): string {
  return `${prefix}-${toolId}-${agentId}`.replace(/[^a-zA-Z0-9_-]/g, "-");
}

function ToolBindingSummary({ action }: { action: ToolActionChoice | undefined }) {
  if (!action) return null;
  return (
    <span className="row wrap" style={{ gap: 5 }}>
      <StatusPill
        status={action.sourceKind}
        tone="neutral"
        label={action.sourceLabel}
      />
      <StatusPill
        status={action.risk}
        tone={toolRiskTone(action.risk)}
        label={toolRiskLabel(action.risk)}
      />
      <StatusPill
        status={action.requiresApproval ? "approval" : "auto"}
        tone={action.requiresApproval ? "warning" : "neutral"}
        label={action.requiresApproval ? "Approval" : "No approval"}
      />
      <StatusPill
        status="version"
        tone="neutral"
        label={action.version !== null ? `v${action.version}` : "Version unknown"}
        title="Version bound when the agent is published"
      />
    </span>
  );
}

export function ToolAssignmentPanel({
  toolIds,
  runtimeMode,
  readOnly = false,
  title = "Agents",
  onAssigned,
}: {
  toolIds: readonly string[];
  runtimeMode: "fixture" | "live";
  readOnly?: boolean;
  title?: string;
  onAssigned?: (result: ToolAssignmentResult) => void;
}) {
  const { pushToast } = useAgentsUi();
  const epoch = useTransportEpoch();
  const assignment = useToolAssignment(runtimeMode);
  const catalog = useWorkspaceToolCatalog(runtimeMode);
  const [draftSelections, setDraftSelections] = useState<Record<string, string[]>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<ToolAssignmentResult | null>(null);
  useEffect(() => {
    setDraftSelections({});
    setError(null);
    setLastResult(null);
  }, [epoch, runtimeMode]);
  const choices = useMemo(
    () =>
      buildWorkspaceToolChoices(catalog.tools, catalog.mcpConnections, toolIds, {
        httpConnections: catalog.httpConnections,
      }),
    [catalog.tools, catalog.mcpConnections, catalog.httpConnections, toolIds],
  );

  const uniqueToolIds = useMemo(
    () => [...new Set(toolIds.filter(Boolean))],
    [toolIds],
  );
  const editable = !readOnly && assignment.canAssign;
  if (uniqueToolIds.length === 0) return null;

  const existingAgentIds = (toolId: string) =>
    assignment.agents.filter((agent) => agentUsesTool(agent, toolId)).map((agent) => agent.id);
  const selectedIdsFor = (toolId: string) =>
    draftSelections[toolId] ?? existingAgentIds(toolId);
  const isDirty = (toolId: string) => {
    if (!draftSelections[toolId]) return false;
    const before = [...existingAgentIds(toolId)].sort();
    const after = [...new Set(draftSelections[toolId])].sort();
    return before.length !== after.length || before.some((value, index) => value !== after[index]);
  };
  const dirtyToolIds = uniqueToolIds.filter(isDirty);

  const toggleAgent = (toolId: string, agentId: string, enabled: boolean) => {
    const current = new Set(selectedIdsFor(toolId));
    if (enabled) current.add(agentId);
    else current.delete(agentId);
    setDraftSelections((previous) => ({
      ...previous,
      [toolId]: [...current],
    }));
    setLastResult(null);
    if (error) setError(null);
  };

  const saveAssignments = async () => {
    if (!editable || saving || dirtyToolIds.length === 0) return;
    setSaving(true);
    setError(null);
    setLastResult(null);
    const combined: ToolAssignmentResult = {
      assignedAgentIds: [],
      removedAgentIds: [],
      unchangedAgentIds: [],
      failed: [],
    };
    try {
      for (const toolId of dirtyToolIds) {
        const result = await assignment.assignTool(toolId, selectedIdsFor(toolId));
        combined.assignedAgentIds.push(...result.assignedAgentIds);
        combined.removedAgentIds.push(...result.removedAgentIds);
        combined.unchangedAgentIds.push(...result.unchangedAgentIds);
        combined.failed.push(...result.failed);
      }
      setLastResult(combined);
      setDraftSelections((previous) => {
        const next = { ...previous };
        for (const toolId of dirtyToolIds) {
          if (!combined.failed.some((failure) => failure.agentId === "")) delete next[toolId];
        }
        return next;
      });
      if (combined.failed.length > 0) {
        setError(
          combined.failed
            .map((failure) => `${failure.agentName || "Assignment"}: ${failure.message}`)
            .join(" "),
        );
      } else {
        pushToast("Assignments saved to drafts.");
        onAssigned?.(combined);
      }
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  };

  if (catalog.loading && assignment.agents.length === 0) {
    return <Loading label="Loading agents…" />;
  }

  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="row-between wrap" style={{ gap: 8 }}>
        <span className="tool-picker-section-label">{title}</span>
        {editable ? (
          <span className="tool-picker-row-meta">
            {dirtyToolIds.length > 0 ? `${dirtyToolIds.length} changed` : "Draft assignments"}
          </span>
        ) : null}
      </div>

      {uniqueToolIds.map((toolId) => {
        const action = actionForTool(choices, toolId);
        const selected = new Set(selectedIdsFor(toolId));
        const selectedAgents = assignment.agents.filter((agent) => selected.has(agent.id));
        return (
          <div key={toolId} className="tool-picker-section">
            <div className="row-between wrap" style={{ gap: 6 }}>
              <span className="tool-picker-row-title" style={{ fontSize: 13 }}>
                {action?.name ?? toolId}
              </span>
              <ToolBindingSummary action={action} />
            </div>
            {!editable ? (
              <div className="tool-picker-list">
                {selectedAgents.length === 0 ? (
                  <div className="tool-picker-empty">
                    <span>No agents assigned.</span>
                  </div>
                ) : (
                  selectedAgents.map((agent) => (
                    <div key={agent.id} className="tool-picker-row">
                      <span className="tool-picker-row-main">
                        <span className="tool-picker-row-title">{agent.name}</span>
                      </span>
                      <StatusPill status="assigned" tone="success" label="Assigned" />
                    </div>
                  ))
                )}
              </div>
            ) : (
              <div className="tool-picker-list">
                {assignment.agents.map((agent) => {
                  const id = controlId("tool-assignment", toolId, agent.id);
                  const checked = selected.has(agent.id);
                  const rowDisabled = saving || !agent.canAuthor;
                  return (
                    <div
                      key={agent.id}
                      className={`tool-picker-row${rowDisabled && !checked ? " is-disabled" : ""}`}
                    >
                      <span className="tool-picker-row-main">
                        <Checkbox
                          id={id}
                          checked={checked}
                          onCheckedChange={(next) => toggleAgent(toolId, agent.id, next === true)}
                          disabled={rowDisabled}
                          title={!agent.canAuthor ? "Author access is required for this agent" : undefined}
                        />
                        <Label htmlFor={id} className="tool-picker-row-title">{agent.name}</Label>
                      </span>
                      {!agent.canAuthor ? (
                        <StatusPill status="readonly" tone="neutral" label="Read-only" />
                      ) : checked ? (
                        <StatusPill status="assigned" tone="success" label="Assigned" />
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}

      {editable ? (
        <div className="stack" style={{ gap: 8 }}>
          {error ? (
            <Notice tone="error" role="alert">{error}</Notice>
          ) : lastResult && lastResult.failed.length === 0 && dirtyToolIds.length === 0 ? (
            <Notice tone="success" role="status">Draft assignments saved.</Notice>
          ) : null}
          <div className="row wrap" style={{ gap: 8 }}>
            <Button
              type="button"
              size="sm"
              onClick={() => void saveAssignments()}
              disabled={saving || dirtyToolIds.length === 0}
            >
              {saving ? "Saving…" : "Save assignments"}
            </Button>
          </div>
        </div>
      ) : error ? (
        <Notice tone="error" role="alert">{error}</Notice>
      ) : null}
    </div>
  );
}
