import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleDashed,
  ExternalLink,
  History,
  MessageSquare,
  Play,
  Plus,
  RotateCcw,
  Send,
  Settings2,
  ShieldCheck,
  Square,
  UploadCloud,
  Wrench,
} from "lucide-react";
import { useAgentsUi, type PlaygroundRunResult } from "../context";
import { ApiError, apiV1, errorMessage, getNexusTransport, notifyUnauthorized, subscribeNexusTransport } from "../api";
import { openConsoleStream, type ConsoleStreamHandle } from "../stream";
import type { AgentFixture, PlaygroundModelSelection } from "../types";
import { Badge, Button, Field, Modal } from "../primitives";
import { useProviderConnectionNames } from "../providerConnections";
import { ModelBindingPicker, ModelBindingSummary } from "./ModelBindingPicker";
import { ToolBindingPicker, useWorkspaceToolCatalog } from "./ToolBindingPicker";
import { resolveToolLabel } from "../toolBindings";
import { agentStatusMeta, statusTone } from "./AgentsDirectory";
import { MarkdownContent } from "./MarkdownContent";
import { PlaygroundModelPicker } from "./PlaygroundModelPicker";
import { AgentChat } from "./AgentChat";
import {
  activeThreadOf,
  addThread,
  buildDraftTestContent,
  clearPlaygroundState,
  createAgentState,
  createThread,
  deriveConversationTitle,
  getPlaygroundAgentState,
  isThreadPristine,
  nextPlaygroundId,
  sanitizeInterruptedAgentState,
  selectThread,
  setPlaygroundAgentState,
  subscribePlaygroundCleared,
  updateThread,
  type PlaygroundAgentState,
  type PlaygroundChatMessage,
  type PlaygroundMode,
  type PlaygroundProviderInfo,
  type PlaygroundThread,
} from "./playgroundChat";
import "../styles/playground-chat.css";

type AgentTab = "chat" | "playground" | "configure" | "activity" | "versions";

subscribeNexusTransport(clearPlaygroundState);
if (typeof window !== "undefined") {
  window.addEventListener("kasitek:logout", clearPlaygroundState);
}

const playgroundScopeIds = new WeakMap<object, number>();
let playgroundScopeSequence = 0;

function currentPlaygroundScopeId(): string {
  const transport = getNexusTransport();
  if (!transport) return "local";
  let id = playgroundScopeIds.get(transport);
  if (id === undefined) {
    playgroundScopeSequence += 1;
    id = playgroundScopeSequence;
    playgroundScopeIds.set(transport, id);
  }
  return `transport-${id}`;
}

function fixtureDraftThread(): PlaygroundThread {
  const now = Date.now();
  return createThread({
    id: nextPlaygroundId("fixture-thread"),
    createdAt: now - 1000,
    updatedAt: now,
    messages: [
      {
        id: nextPlaygroundId("fixture-user"),
        role: "user",
        content: "Draft a weekly plan for our returning-visitor campaign. Keep spend capped at the current level.",
        status: "done",
        createdAt: now - 1000,
      },
      {
        id: nextPlaygroundId("fixture-assistant"),
        role: "assistant",
        status: "done",
        createdAt: now,
        trace: "analytics.read · simulated · 420ms · 2 records",
        content:
          "Here's a **7-day plan** for returning visitors. It keeps the current `$160/week` cap and asks for approval before any budget change.\n\n" +
          "| Day | Focus |\n" +
          "| --- | --- |\n" +
          "| 1–2 | Reconnect the highest-intent segment with a short reminder |\n" +
          "| 3–4 | Refresh the pricing page highlight |\n" +
          "| 5–7 | Prepare one follow-up for visitors who didn't convert |\n\n" +
          "> No budget changes run without approval.",
      },
    ],
  });
}

interface PlaygroundActiveRun {
  runId: string | null;
  mode: PlaygroundMode;
  threadId: string;
  assistantId: string;
  requestId: number;
  stream: ConsoleStreamHandle | null;
  abort: AbortController;
}

function draftRunErrorText(error: PlaygroundRunResult["error"] | undefined): string {
  const raw = error?.message?.trim();
  if (!raw) return "The model request failed. Try another model or openrouter/free.";
  const jsonStart = raw.indexOf("{");
  if (jsonStart >= 0) {
    try {
      const parsed = JSON.parse(raw.slice(jsonStart)) as {
        error?: { code?: unknown; message?: unknown };
      };
      const code = typeof parsed.error?.code === "string" ? parsed.error.code : error?.code;
      const message = typeof parsed.error?.message === "string" ? parsed.error.message.trim() : "";
      if (code === "MODEL_NOT_ALLOWED") return "This model is not available for Nexus Default.";
      if (code === "INFERENCE_UPSTREAM_REJECTED" || code === "UPSTREAM_REJECTED") {
        return "OpenRouter could not serve this model right now. Try another free model or openrouter/free.";
      }
      if (message) return message;
    } catch {
      // Keep the raw message when the provider body is truncated.
    }
  }
  if (raw.includes("INFERENCE_UPSTREAM_REJECTED") || raw.includes("The free model could not complete this request")) {
    return "OpenRouter could not serve this model right now. Try another free model or openrouter/free.";
  }
  if (
    error?.code === "RETRYABLE_OPERATION_ERROR" ||
    /transient HTTP 50[234]/.test(raw)
  ) {
    return "The model is temporarily unavailable. Try again or switch to openrouter/free.";
  }
  return raw.length > 240 ? `${raw.slice(0, 240)}…` : raw;
}

export function AgentDetail({ agentId, tab }: { agentId: string; tab: AgentTab }) {
  const {
    allAgents,
    runs,
    knowledgeBases,
    navigate,
    loadAgentDetail,
    saveAgentDraft,
    deployAgent,
    rollbackAgent,
    pauseAgent,
    resumeAgent,
    discardDraft,
    deleteAgent,
    moveAgent,
    projects,
    runDraftTest,
    role,
    runtimeMode,
    permissions,
    pushToast,
    session,
  } = useAgentsUi();
  const agent = allAgents.find((item) => item.id === agentId);
  const [detailLoading, setDetailLoading] = useState(true);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [deployOpen, setDeployOpen] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [deployError, setDeployError] = useState<string | null>(null);
  const [deployBlockers, setDeployBlockers] = useState<
    Array<{ code?: string; message: string; remedy?: string }>
  >([]);
  const [rollbackVersion, setRollbackVersion] = useState<number | null>(null);
  const [rollbackBusy, setRollbackBusy] = useState(false);
  const [rollbackError, setRollbackError] = useState<string | null>(null);
  const [destructiveAction, setDestructiveAction] = useState<"discard" | "delete" | null>(null);
  const [destructiveBusy, setDestructiveBusy] = useState(false);
  const [destructiveError, setDestructiveError] = useState<string | null>(null);
  const [configDraft, setConfigDraft] = useState<{
    instructions: string;
    model: string;
    connectionId: string;
    tools: string[];
    builtinTools: string[];
    knowledge: string[];
    memoryBindingId: string;
  } | null>(null);
  const configDraftRef = useRef<typeof configDraft>(null);
  configDraftRef.current = configDraft;
  const pendingSaveRef = useRef(false);
  const runSaveRef = useRef<
    | ((
        merged: NonNullable<typeof configDraft>,
        options?: { revision?: number; expectedConfigHash?: string | null; config?: Record<string, unknown> },
      ) => Promise<void>)
    | null
  >(null);
  useEffect(
    () => () => {
      if (saveTimer.current) {
        window.clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
      const pendingDraft = configDraftRef.current;
      if (pendingSaveRef.current && pendingDraft && runSaveRef.current) {
        pendingSaveRef.current = false;
        void runSaveRef.current(pendingDraft);
      }
    },
    [],
  );
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{
    message: string;
    currentRevision?: number;
    currentConfigHash?: string;
  } | null>(null);
  const saveTimer = useRef<number | null>(null);
  const initializedFor = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setDetailError(null);
    setDetailLoading(true);
    void loadAgentDetail(agentId)
      .then((mapped) => {
        if (cancelled) return;
        initializedFor.current = agentId;
        setConfigDraft({
          instructions: mapped.instructions,
          model: mapped.model,
          connectionId: mapped.connectionId ?? "",
          tools: [...mapped.tools],
          builtinTools: [...(mapped.builtinTools ?? [])],
          knowledge: [...mapped.knowledge],
          memoryBindingId: mapped.memoryBindingId ?? "",
        });
        setSaveState("idle");
        setSaveError(null);
        setConflict(null);
      })
      .catch((error) => {
        if (!cancelled) setDetailError(errorMessage(error));
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    };
  }, [agentId, loadAgentDetail]);

  useEffect(() => {
    if (!agent || initializedFor.current === agentId) return;
    initializedFor.current = agentId;
    setConfigDraft({
      instructions: agent.instructions,
      model: agent.model,
      connectionId: agent.connectionId ?? "",
      tools: [...agent.tools],
      builtinTools: [...(agent.builtinTools ?? [])],
      knowledge: [...agent.knowledge],
      memoryBindingId: agent.memoryBindingId ?? "",
    });
  }, [agent, agentId]);

  useEffect(() => {
    if (saveState !== "saving") return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [saveState]);

  if (!agent) {
    if (detailLoading) {
      return (
        <div className="empty-state" role="status">
          <h3>Loading agent…</h3>
        </div>
      );
    }
    return (
      <div className="empty-state">
        <h3>{detailError ? "Agent unavailable" : "Agent not found"}</h3>
        <p>{detailError ?? "It may have been removed or is unavailable."}</p>
        <div className="empty-actions">
          <Button variant="secondary" onClick={() => navigate("/agents")}>
            <ArrowLeft size={15} /> Back to agents
          </Button>
        </div>
      </div>
    );
  }

  const meta = agentStatusMeta(agent, role);
  const relatedRuns = runs.filter((run) => run.agentId === agent.id);
  const hasPendingChanges = agent.status === "live_with_changes" || agent.status === "blocked";
  const canEdit =
    runtimeMode === "fixture" ? role !== "member" : permissions.author && (agent.can?.author ?? true);
  const canDeploy =
    runtimeMode === "fixture" ? canEdit : permissions.deploy && (agent.can?.deploy ?? true);
  const canTest = runtimeMode === "fixture" ? canEdit : permissions.test && (agent.can?.test ?? true);
  const canInvoke = runtimeMode === "fixture" ? canEdit : permissions.invoke && (agent.can?.invoke ?? true);
  const activeTab: AgentTab = tab === "playground" ? "chat" : tab;
  const legacyChatUi =
    typeof window !== "undefined" &&
    (new URLSearchParams(window.location.search).get("legacyChat") === "1" ||
      (() => {
        try {
          return window.localStorage.getItem("nexus.chat.ui") === "off";
        } catch {
          return false;
        }
      })());
  const tabs: Array<{ id: AgentTab; label: string; icon: typeof Play }> = [
    { id: "chat", label: "Chat", icon: MessageSquare },
    { id: "configure", label: "Configure", icon: Settings2 },
    { id: "activity", label: "Activity", icon: History },
    { id: "versions", label: "Versions", icon: ShieldCheck },
  ];

  const applySaveResult = (result: Awaited<ReturnType<typeof saveAgentDraft>>) => {
    if (result.ok) {
      setSaveState("saved");
      setSaveError(null);
      setConflict(null);
      return;
    }
    setSaveState("error");
    setSaveError(result.message);
    if (result.conflict) {
      setConflict({
        message: result.message,
        ...(result.conflict.currentRevision !== undefined
          ? { currentRevision: result.conflict.currentRevision }
          : {}),
        ...(result.conflict.currentConfigHash !== undefined
          ? { currentConfigHash: result.conflict.currentConfigHash }
          : {}),
      });
    }
  };

  const runSave = async (
    merged: NonNullable<typeof configDraft>,
    options?: { revision?: number; expectedConfigHash?: string | null; config?: Record<string, unknown> },
  ) => {
    setSaveState("saving");
    try {
      const result = await saveAgentDraft(agent.id, merged, options);
      pendingSaveRef.current = false;
      applySaveResult(result);
    } catch (error) {
      pendingSaveRef.current = false;
      setSaveState("error");
      setSaveError(errorMessage(error));
    }
  };
  runSaveRef.current = runSave;

  const updateConfig = (next: Partial<NonNullable<typeof configDraft>>) => {
    if (!configDraft || !canEdit) return;
    const merged = { ...configDraft, ...next };
    setConfigDraft(merged);
    pendingSaveRef.current = true;
    setSaveState("saving");
    setSaveError(null);
    setConflict(null);
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      void runSave(merged);
    }, 650);
  };

  const reloadLatestDraft = async () => {
    setSaveState("saving");
    setSaveError(null);
    try {
      const mapped = await loadAgentDetail(agentId);
      setConfigDraft({
        instructions: mapped.instructions,
        model: mapped.model,
        connectionId: mapped.connectionId ?? "",
        tools: [...mapped.tools],
        builtinTools: [...(mapped.builtinTools ?? [])],
        knowledge: [...mapped.knowledge],
        memoryBindingId: mapped.memoryBindingId ?? "",
      });
      setConflict(null);
      setSaveState("idle");
      pushToast("Draft reloaded.");
    } catch (error) {
      setSaveState("error");
      setSaveError(errorMessage(error));
    }
  };

  const overwriteWithLocalEdits = async () => {
    if (!configDraft || !conflict) return;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    await runSave(configDraft, {
      ...(conflict.currentRevision !== undefined ? { revision: conflict.currentRevision } : {}),
      ...(conflict.currentConfigHash !== undefined ? { expectedConfigHash: conflict.currentConfigHash } : {}),
    });
  };

  const saveAdvancedDefinition = async (text: string): Promise<string | null> => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return "Definition must be valid JSON.";
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return "Definition must be a JSON object.";
    }
    const config = parsed as Record<string, unknown>;
    const nextFields = mapRawConfigFields(config);
    setConfigDraft(nextFields);
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    const result = await saveAgentDraft(agent.id, nextFields, { config });
    applySaveResult(result);
    if (result.ok) {
      pushToast("Saved to draft.");
      return null;
    }
    return result.message;
  };

  const knowledgeOptions =
    runtimeMode === "fixture"
      ? [
          { id: "Growth playbooks", label: "Growth playbooks" },
          { id: "Brand voice", label: "Brand voice" },
          { id: "Support macros", label: "Support macros" },
          { id: "Appointment policy", label: "Appointment policy" },
        ]
      : knowledgeBases.map((kb) => ({ id: kb.id, label: kb.name }));

  return (
    <>
      <div className="breadcrumbs">
        <button type="button" onClick={() => navigate("/agents")}>Agents</button>
        <ChevronRight size={13} />
        <span>{agent.name}</span>
      </div>
      <div className="page-head" style={{ marginBottom: 14 }}>
        <div className="page-title-block">
          <h1 className="page-title">{agent.name}</h1>
          <div className="agent-summary-bar">
            {meta.badge}
            {agent.project ? <Badge tone="neutral">{agent.project}</Badge> : null}
            <span className="muted" style={{ fontSize: 12.5 }}>
              Updated {agent.updatedAt}
            </span>
          </div>
        </div>
        <div className="page-actions">
          {agent.liveVersion !== null && runtimeMode === "live" ? (
            <Button
              variant="secondary"
              disabled={!canDeploy}
              title={!canDeploy ? "Deploy access is required to pause or resume Live" : undefined}
              onClick={() => {
                const action = agent.paused ? resumeAgent(agent.id) : pauseAgent(agent.id);
                void action.then((result) => {
                  if (result.ok) {
                    pushToast(agent.paused ? "Live resumed." : "Live paused.");
                  } else {
                    pushToast(result.message, "danger");
                  }
                });
              }}
            >
              {agent.paused ? "Resume Live" : "Pause Live"}
            </Button>
          ) : null}
          {hasPendingChanges || agent.liveVersion === null ? (
            <Button
              variant="primary"
              onClick={() => {
                setDeployError(null);
                setDeployBlockers([]);
                setDeployOpen(true);
              }}
              disabled={!canDeploy || Boolean(agent.blocker)}
              title={!canDeploy ? "Deploy access is required to deploy changes" : undefined}
            >
              <UploadCloud size={15} /> Deploy changes
            </Button>
          ) : (
            <Badge tone="success"><Check size={12} /> Live is up to date</Badge>
          )}
        </div>
      </div>

      {agent.blocker ? (
        <div className="callout callout-danger" style={{ marginBottom: 16 }}>
          <AlertTriangle size={16} />
          <div>
            <strong>Deploy blocked:</strong> {agent.blocker}{" "}
            <button
              type="button"
              className="chip-btn"
              style={{ marginLeft: 7 }}
              onClick={() => navigate("/applications/app_field_manager")}
            >
              Review connection
            </button>
          </div>
        </div>
      ) : null}

      {detailError ? (
        <div className="callout callout-warning" style={{ marginBottom: 16 }}>
          <AlertTriangle size={16} />
          <div>
            <strong>Could not refresh agent detail.</strong> {detailError}
          </div>
        </div>
      ) : null}

      <div className="tabs" role="tablist" aria-label="Agent sections">
        {tabs.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={activeTab === item.id}
              className={`tab ${activeTab === item.id ? "active" : ""}`}
              onClick={() => navigate(`/agents/${agent.id}/${item.id}`)}
            >
              <Icon size={14} style={{ verticalAlign: -2, marginRight: 6 }} />
              {item.label}
            </button>
          );
        })}
      </div>

      {activeTab === "chat" &&
        (legacyChatUi ? (
          <AgentPlayground
            key={`${runtimeMode}:${session?.tenantId ?? "anon"}:${session?.principalId ?? "anon"}:${agent.id}`}
            agent={agent}
            canTest={canTest}
            canInvoke={canInvoke}
            runtimeMode={runtimeMode}
            runDraftTest={runDraftTest}
          />
        ) : (
          <AgentChat
            key={`${runtimeMode}:${session?.tenantId ?? "anon"}:${session?.principalId ?? "anon"}:${agent.id}`}
            agent={agent}
            canTest={canTest}
            canInvoke={canInvoke}
            runtimeMode={runtimeMode}
          />
        ))}
      {tab === "configure" && configDraft && (
        <>
          {conflict ? (
            <div className="callout callout-warning" role="alert" style={{ marginBottom: 14 }}>
              <AlertTriangle size={16} />
              <div>
                <strong>Draft conflict:</strong> {conflict.message}
                <div className="row wrap" style={{ marginTop: 9 }}>
                  <Button size="sm" variant="secondary" onClick={() => void reloadLatestDraft()}>
                    Reload latest draft
                  </Button>
                  <Button size="sm" variant="primary" onClick={() => void overwriteWithLocalEdits()}>
                    Overwrite with my edits
                  </Button>
                </div>
              </div>
            </div>
          ) : saveState === "error" && saveError ? (
            <div className="callout callout-danger" role="alert" style={{ marginBottom: 14 }}>
              <AlertTriangle size={16} />
              <div>
                <strong>Draft not saved.</strong> {saveError}
              </div>
            </div>
          ) : null}
          <AgentConfigure
            agent={agent}
            draft={configDraft}
            saveState={saveState}
            canEdit={canEdit}
            runtimeMode={runtimeMode}
            knowledgeOptions={knowledgeOptions}
            onChange={updateConfig}
            onNavigate={navigate}
            onDiscard={() => {
              setDestructiveError(null);
              setDestructiveAction("discard");
            }}
            onDelete={() => {
              setDestructiveError(null);
              setDestructiveAction("delete");
            }}
            onSaveAdvanced={saveAdvancedDefinition}
            projects={projects}
            onMoveProject={async (projectId) => {
              const result = await moveAgent(agent.id, projectId);
              if (result.ok) {
                pushToast(projectId ? "Agent moved to the selected project group." : "Agent ungrouped.");
                return null;
              }
              return `${result.message}${result.code ? ` (${result.code})` : ""}`;
            }}
          />
        </>
      )}
      {tab === "activity" && (
        <AgentActivity
          runs={relatedRuns}
          onOpenRun={(runId) => navigate(`/activity/${runId}`)}
          onOpenActivity={() => navigate("/activity")}
        />
      )}
      {tab === "versions" && (
        <AgentVersions
          agent={agent}
          canEdit={canDeploy}
          runtimeMode={runtimeMode}
          onRollback={(version) => {
            if (!canDeploy) {
              pushToast("Deploy access is required to roll back an agent.", "info");
              return;
            }
            setRollbackError(null);
            setRollbackVersion(version);
          }}
        />
      )}

      <DeployDialog
        agent={agent}
        open={deployOpen}
        canDeploy={
          runtimeMode === "fixture" ? canEdit && !agent.blocker : canDeploy && !deploying
        }
        submitting={deploying}
        error={deployError}
        runtimeMode={runtimeMode}
        blockers={deployBlockers}
        onClose={() => {
          if (deploying) return;
          setDeployOpen(false);
          setDeployError(null);
          setDeployBlockers([]);
        }}
        onConfirm={() => {
          if (!canDeploy || deploying) return;
          setDeploying(true);
          setDeployError(null);
          setDeployBlockers([]);
          setDeployOpen(true);
          void deployAgent(agent.id).then((result) => {
            setDeploying(false);
            if (result.ok) {
              setDeployOpen(false);
              pushToast(`${agent.name} Live is now v${result.version}.`);
            } else {
              const rawBlockers = result.details?.blockers;
              setDeployBlockers(
                Array.isArray(rawBlockers)
                  ? rawBlockers
                      .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object")
                      .map((entry) => ({
                        ...(typeof entry.code === "string" ? { code: entry.code } : {}),
                        message: typeof entry.message === "string" ? entry.message : "Deployment requirement is not met.",
                        ...(typeof entry.remedy === "string" ? { remedy: entry.remedy } : {}),
                      }))
                  : [],
              );
              setDeployError(
                `${result.message}${result.code ? ` (${result.code})` : ""}${result.requestId ? ` · request ${result.requestId}` : ""}`,
              );
            }
          });
        }}
      />

      <Modal
        open={rollbackVersion !== null}
        title={`Roll back Live to v${rollbackVersion ?? ""}?`}
        description="Draft and history are unchanged."
        onClose={() => {
          if (rollbackBusy) return;
          setRollbackVersion(null);
          setRollbackError(null);
        }}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setRollbackVersion(null)} disabled={rollbackBusy}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={rollbackBusy || rollbackVersion === null}
              onClick={() => {
                if (rollbackVersion === null) return;
                setRollbackBusy(true);
                setRollbackError(null);
                void rollbackAgent(agent.id, rollbackVersion).then((result) => {
                  setRollbackBusy(false);
                  if (result.ok) {
                    setRollbackVersion(null);
                    pushToast(`${agent.name} Live is now v${result.version}.`);
                  } else {
                    setRollbackError(
                      `${result.message}${result.code ? ` (${result.code})` : ""}${result.requestId ? ` · request ${result.requestId}` : ""}`,
                    );
                  }
                });
              }}
            >
              {rollbackBusy ? "Rolling back…" : "Roll back Live"}
            </Button>
          </>
        }
      >
        <p className="muted" style={{ fontSize: 13 }}>
          New sessions will use v{rollbackVersion ?? ""} after activation. Existing sessions remain pinned to their
          original deployment.
        </p>
        {rollbackError ? (
          <div className="callout callout-danger" role="alert" style={{ marginTop: 12 }}>
            <AlertTriangle size={16} />
            <div>{rollbackError}</div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={destructiveAction !== null}
        title={destructiveAction === "delete" ? `Delete ${agent.name}?` : `Discard draft for ${agent.name}?`}
        description={
          destructiveAction === "delete"
            ? "Permanently removes this draft-only agent."
            : "Restores the current Live version. Live is unchanged."
        }
        onClose={() => {
          if (destructiveBusy) return;
          setDestructiveAction(null);
          setDestructiveError(null);
        }}
        size="sm"
        footer={
          <>
            <Button
              variant="secondary"
              disabled={destructiveBusy}
              onClick={() => {
                setDestructiveAction(null);
                setDestructiveError(null);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={destructiveBusy}
              onClick={() => {
                if (!destructiveAction || destructiveBusy) return;
                const action = destructiveAction;
                setDestructiveBusy(true);
                setDestructiveError(null);
                void (action === "delete" ? deleteAgent(agent.id) : discardDraft(agent.id)).then(async (result) => {
                  setDestructiveBusy(false);
                  if (!result.ok) {
                    setDestructiveError(result.message);
                    return;
                  }
                  setDestructiveAction(null);
                  if (action === "delete") {
                    pushToast(`${agent.name} deleted.`);
                    navigate("/agents");
                    return;
                  }
                  try {
                    const mapped = await loadAgentDetail(agentId);
                    setConfigDraft({
                      instructions: mapped.instructions,
                      model: mapped.model,
                      connectionId: mapped.connectionId ?? "",
                      tools: [...mapped.tools],
                      builtinTools: [...(mapped.builtinTools ?? [])],
                      knowledge: [...mapped.knowledge],
                      memoryBindingId: mapped.memoryBindingId ?? "",
                    });
                  } catch {
                    // Store already refreshed from discard response.
                  }
                  setSaveState("idle");
                  setSaveError(null);
                  setConflict(null);
                  pushToast("Draft discarded. Live is unchanged.");
                });
              }}
            >
              {destructiveBusy
                ? "Working…"
                : destructiveAction === "delete"
                  ? "Delete agent"
                  : "Discard draft"}
            </Button>
          </>
        }
      >
        {destructiveError ? (
          <div className="callout callout-danger" role="alert" style={{ marginBottom: 12 }}>
            <AlertTriangle size={16} />
            <div>{destructiveError}</div>
          </div>
        ) : null}
        <p className="muted" style={{ fontSize: 13 }}>
          {destructiveAction === "delete"
            ? "Cannot be undone."
            : `Replaces Draft v${agent.draftVersion}.`}
        </p>
      </Modal>
    </>
  );
}

function AgentPlayground({
  agent,
  canTest,
  canInvoke,
  runtimeMode,
  runDraftTest,
}: {
  agent: AgentFixture;
  canTest: boolean;
  canInvoke: boolean;
  runtimeMode: "fixture" | "live";
  runDraftTest: (
    agentId: string,
    draftId: string | null,
    content: string,
    options?: { model?: PlaygroundModelSelection | null },
  ) => Promise<PlaygroundRunResult>;
}) {
  const { pushToast, session } = useAgentsUi();
  const connectionInfo = useProviderConnectionNames(runtimeMode);
  const toolCatalog = useWorkspaceToolCatalog(runtimeMode);
  const attachedToolIds = [...agent.tools, ...(agent.builtinTools ?? [])];
  const connectionNames = connectionInfo.names;
  const storeKey = `${currentPlaygroundScopeId()}:${runtimeMode}:${session?.tenantId ?? "anon"}:${session?.principalId ?? "anon"}:${agent.id}`;
  const [agentState, setAgentState] = useState<PlaygroundAgentState>(() => {
    const existing = getPlaygroundAgentState(storeKey);
    const initial = existing
      ? sanitizeInterruptedAgentState(existing)
      : createAgentState(runtimeMode === "fixture" ? { draftThread: fixtureDraftThread() } : {});
    setPlaygroundAgentState(storeKey, initial);
    return initial;
  });
  const stateRef = useRef(agentState);
  const storeKeyRef = useRef(storeKey);
  storeKeyRef.current = storeKey;
  const loadedStoreKeyRef = useRef(storeKey);

  const commitState = (updater: (state: PlaygroundAgentState) => PlaygroundAgentState) => {
    const current = stateRef.current;
    const next = updater(current);
    if (next === current) return;
    stateRef.current = next;
    setPlaygroundAgentState(storeKeyRef.current, next);
    setAgentState(next);
  };

  const mode = agentState.mode;
  const activeTarget = agentState[mode];
  const activeThread = activeThreadOf(activeTarget);
  const activeProvider = activeThread.actualProvider;
  const activeThreadTitle = deriveConversationTitle(activeThread.messages);
  const orderedThreads = [...activeTarget.threads].sort(
    (a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt,
  );

  const [running, setRunning] = useState(false);
  const runningRef = useRef(false);
  const setRunState = (value: boolean) => {
    runningRef.current = value;
    setRunning(value);
  };
  const [historyOpen, setHistoryOpen] = useState(false);
  const [showJump, setShowJump] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const historyRef = useRef<HTMLDivElement>(null);
  const activeRunRef = useRef<PlaygroundActiveRun | null>(null);
  const requestSeqRef = useRef(0);
  const pinnedToBottomRef = useRef(true);
  const lastViewThreadRef = useRef<string | null>(null);
  const lastScrollKeyRef = useRef<string>("");

  useEffect(() => {
    if (loadedStoreKeyRef.current === storeKey) return;
    loadedStoreKeyRef.current = storeKey;
    const existing = getPlaygroundAgentState(storeKey);
    const next = existing
      ? sanitizeInterruptedAgentState(existing)
      : createAgentState(runtimeMode === "fixture" ? { draftThread: fixtureDraftThread() } : {});
    setPlaygroundAgentState(storeKey, next);
    stateRef.current = next;
    setAgentState(next);
  }, [runtimeMode, storeKey]);

  useEffect(
    () =>
      subscribePlaygroundCleared(() => {
        requestSeqRef.current += 1;
        const active = activeRunRef.current;
        activeRunRef.current = null;
        active?.stream?.close();
        active?.abort.abort();
        if (active?.runId) {
          void apiV1("POST", `/v1/runs/${encodeURIComponent(active.runId)}/cancel`, {}).catch(() => undefined);
        }
        if (runningRef.current) setRunState(false);
        setHistoryOpen(false);
        const fresh = createAgentState(runtimeMode === "fixture" ? { draftThread: fixtureDraftThread() } : {});
        stateRef.current = fresh;
        setPlaygroundAgentState(storeKeyRef.current, fresh);
        setAgentState(fresh);
      }),
    [runtimeMode],
  );

  useEffect(
    () => () => {
      requestSeqRef.current += 1;
      const active = activeRunRef.current;
      activeRunRef.current = null;
      active?.stream?.close();
      active?.abort.abort();
      if (active?.runId) {
        void apiV1("POST", `/v1/runs/${encodeURIComponent(active.runId)}/cancel`, {}).catch(() => undefined);
      }
    },
    [],
  );

  useEffect(() => {
    if (!historyOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (historyRef.current && event.target instanceof Node && !historyRef.current.contains(event.target)) {
        setHistoryOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setHistoryOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [historyOpen]);

  useEffect(() => {
    if (running) setHistoryOpen(false);
  }, [running]);

  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [activeThread.input, activeThread.id, mode]);

  const messagesContentLength = activeThread.messages.reduce(
    (total, message) => total + message.content.length + (message.trace?.length ?? 0),
    0,
  );
  const scrollKey = `${activeThread.id}:${activeThread.messages.length}:${messagesContentLength}:${activeThread.error ?? ""}`;
  useLayoutEffect(() => {
    const el = logRef.current;
    if (!el) return;
    const threadChanged = lastViewThreadRef.current !== activeThread.id;
    lastViewThreadRef.current = activeThread.id;
    if (threadChanged) {
      pinnedToBottomRef.current = true;
      setShowJump(false);
    } else if (lastScrollKeyRef.current === scrollKey) {
      return;
    }
    lastScrollKeyRef.current = scrollKey;
    if (pinnedToBottomRef.current) {
      el.scrollTop = el.scrollHeight;
      setShowJump(false);
    } else {
      setShowJump(true);
    }
  }, [scrollKey, activeThread.id]);

  const handleLogScroll = () => {
    const el = logRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    pinnedToBottomRef.current = atBottom;
    if (atBottom) setShowJump(false);
  };

  const jumpToLatest = () => {
    const el = logRef.current;
    if (!el) return;
    pinnedToBottomRef.current = true;
    setShowJump(false);
    el.scrollTop = el.scrollHeight;
  };

  const updateThreadState = (
    targetMode: PlaygroundMode,
    threadId: string,
    updater: (thread: PlaygroundThread) => PlaygroundThread,
  ) => {
    commitState((state) => {
      const target = state[targetMode];
      const nextTarget = updateThread(target, threadId, updater);
      return nextTarget === target ? state : { ...state, [targetMode]: nextTarget };
    });
  };

  const updateActive = (updater: (thread: PlaygroundThread) => PlaygroundThread) => {
    commitState((state) => {
      const target = state[state.mode];
      const nextTarget = updateThread(target, activeThreadOf(target).id, updater);
      return nextTarget === target ? state : { ...state, [state.mode]: nextTarget };
    });
  };

  const patchMessage = (
    targetMode: PlaygroundMode,
    threadId: string,
    messageId: string,
    updater: (message: PlaygroundChatMessage) => PlaygroundChatMessage | null,
  ) => {
    updateThreadState(targetMode, threadId, (thread) => {
      let changed = false;
      const messages: PlaygroundChatMessage[] = [];
      for (const message of thread.messages) {
        if (message.id !== messageId) {
          messages.push(message);
          continue;
        }
        changed = true;
        const next = updater(message);
        if (next) messages.push(next);
      }
      return changed ? { ...thread, messages, updatedAt: Date.now() } : thread;
    });
  };

  const liveTrace = (provider: PlaygroundProviderInfo | null | undefined, suffix?: string): string => {
    const base = `Live v${agent.liveVersion ?? "—"}`;
    const served = provider?.actualModel ?? provider?.model;
    const requested = provider?.model;
    const modelPart =
      provider?.actualModel && requested && provider.actualModel !== requested
        ? `served ${provider.actualModel} · requested ${requested}`
        : served ?? "";
    return [base, modelPart, suffix].filter(Boolean).join(" · ");
  };

  const liveOverrideFor = (thread: PlaygroundThread): string | null => {
    const override = thread.modelOverride;
    if (!override?.model) return null;
    if (!agent.liveConnectionId || override.connectionId !== agent.liveConnectionId) return null;
    return override.model;
  };

  const stopActiveRun = () => {
    const active = activeRunRef.current;
    if (!active) return;
    activeRunRef.current = null;
    requestSeqRef.current += 1;
    active.stream?.close();
    active.abort.abort();
    setRunState(false);
    if (active.runId) {
      void apiV1("POST", `/v1/runs/${encodeURIComponent(active.runId)}/cancel`, {}).catch(() => undefined);
    }
    patchMessage(active.mode, active.threadId, active.assistantId, (message) => ({
      ...message,
      status: "stopped",
      trace: `${message.trace ?? (active.mode === "live" ? `Live v${agent.liveVersion ?? "—"}` : `Draft v${agent.draftVersion}`)} · stopped`,
    }));
  };

  const runPrompt = async (rawText: string, options: { appendUser: boolean }) => {
    if (runningRef.current) return;
    const text = rawText.trim();
    if (!text) return;
    const currentState = stateRef.current;
    const promptMode = currentState.mode;
    if (promptMode === "live") {
      if (!canInvoke || runtimeMode === "fixture") return;
    } else if (!canTest) {
      return;
    }
    const target = currentState[promptMode];
    const thread = activeThreadOf(target);
    const threadId = thread.id;
    const previousMessages = thread.messages;
    const existingUser = !options.appendUser
      ? [...previousMessages].reverse().find((message) => message.role === "user")
      : undefined;
    const userId = existingUser?.id ?? nextPlaygroundId("user");
    const assistantId = nextPlaygroundId("assistant");
    const now = Date.now();
    const userMessage: PlaygroundChatMessage | null = options.appendUser
      ? { id: userId, role: "user", content: text, status: "done", createdAt: now }
      : null;
    const assistantMessage: PlaygroundChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      status: "pending",
      createdAt: now,
    };
    const draftContent =
      promptMode === "draft"
        ? buildDraftTestContent(previousMessages, text, { excludeMessageId: existingUser?.id })
        : text;
    const memory = { ...thread.memory };
    const existingSessionId = thread.sessionId;
    const liveModelOverride = promptMode === "live" ? liveOverrideFor(thread) : null;
    requestSeqRef.current += 1;
    const requestId = requestSeqRef.current;
    setRunState(true);
    setHistoryOpen(false);
    pinnedToBottomRef.current = true;
    setShowJump(false);
    updateThreadState(promptMode, threadId, (current) => ({
      ...current,
      input: "",
      error: null,
      lastPrompt: text,
      messages: [...current.messages, ...(userMessage ? [userMessage] : []), assistantMessage],
      updatedAt: Date.now(),
    }));

    try {
      if (promptMode === "live") {
        let sessionId = existingSessionId;
        let createdSession = false;
        if (!sessionId) {
          const trimmedType = memory.subjectType.trim();
          const trimmedId = memory.subjectId.trim();
          if ((trimmedType && !trimmedId) || (!trimmedType && trimmedId)) {
            throw new Error("Enter both memory subject type and subject ID, or leave both empty.");
          }
          const session = await apiV1<{ sessionId?: string; id?: string; session?: { sessionId?: string } }>(
            "POST",
            "/v1/sessions",
            {
              agentId: agent.id,
              title: "Playground Live conversation",
              ...(liveModelOverride ? { model: liveModelOverride } : {}),
              ...(trimmedType && trimmedId
                ? { memorySubject: { type: trimmedType, id: trimmedId } }
                : {}),
              ...(memory.temporary ? { memoryTemporary: true } : {}),
            },
          );
          if (requestSeqRef.current !== requestId) return;
          const returnedSessionId = session.sessionId ?? session.session?.sessionId ?? session.id;
          if (!returnedSessionId) throw new Error("The server did not return a session ID.");
          sessionId = returnedSessionId;
          createdSession = true;
          const createdSessionId = returnedSessionId;
          updateThreadState("live", threadId, (current) => ({
            ...current,
            sessionId: createdSessionId,
            updatedAt: Date.now(),
          }));
        }
        if (!createdSession && sessionId) {
          await apiV1(
            "PATCH",
            `/v1/sessions/${encodeURIComponent(sessionId)}`,
            { model: liveModelOverride },
          );
          if (requestSeqRef.current !== requestId) return;
        }
        const sent = await apiV1<{ runId?: string }>(
          "POST",
          `/v1/sessions/${encodeURIComponent(sessionId)}/messages`,
          { content: text, ...(liveModelOverride ? { model: liveModelOverride } : {}) },
        );
        if (requestSeqRef.current !== requestId) return;
        const runId = sent.runId;
        if (!runId) throw new Error("The server did not return a run ID for this message.");
        const abortController = new AbortController();
        const activeRun: PlaygroundActiveRun = {
          runId,
          mode: "live",
          threadId,
          assistantId,
          requestId,
          stream: null,
          abort: abortController,
        };
        activeRunRef.current = activeRun;
        patchMessage("live", threadId, assistantId, (message) => ({
          ...message,
          status: "streaming",
          trace: `Live v${agent.liveVersion ?? "—"} · streaming · run ${runId.slice(0, 8)}`,
        }));
        const isCurrentRun = () => {
          const active = activeRunRef.current;
          return Boolean(
            active && active.runId === runId && active.threadId === threadId && active.requestId === requestId,
          );
        };
        const stream = openConsoleStream({
          url: `/ui/run-events/stream?runId=${encodeURIComponent(runId)}`,
          signal: abortController.signal,
          maxRetries: 2,
          baseDelayMs: 500,
          onUnauthorized: () => notifyUnauthorized(),
          onStateChange: (streamState) => {
            if (streamState !== "closed" || !isCurrentRun()) return;
            const active = activeRunRef.current;
            activeRunRef.current = null;
            active?.abort.abort();
            setRunState(false);
            updateThreadState("live", threadId, (current) => {
              const targetMessage = current.messages.find((message) => message.id === assistantId);
              const messages =
                targetMessage && !targetMessage.content
                  ? current.messages.filter((message) => message.id !== assistantId)
                  : current.messages.map((message) =>
                      message.id === assistantId
                        ? {
                            ...message,
                            status: "failed" as const,
                            trace: `${message.trace ?? `Live v${agent.liveVersion ?? "—"}`} · disconnected`,
                          }
                        : message,
                    );
              return { ...current, messages, error: "Live stream disconnected.", updatedAt: Date.now() };
            });
          },
          onEvent: (event) => {
            if (!isCurrentRun()) return;
            const frame = (event.parsed ?? {}) as Record<string, unknown>;
            const frameData =
              frame && typeof frame.data === "object" && frame.data !== null
                ? (frame.data as Record<string, unknown>)
                : frame;
            const type = event.event ?? String(frame.type ?? frameData.type ?? "");
            if (frameData.runId && String(frameData.runId) !== runId) return;
            if (type === "text.delta" && typeof frameData.delta === "string") {
              const delta = frameData.delta;
              patchMessage("live", threadId, assistantId, (message) => ({
                ...message,
                content: message.content + delta,
                status: "streaming",
              }));
            } else if (type.startsWith("tool.")) {
              const toolName =
                (typeof frameData.toolName === "string" && frameData.toolName) ||
                (typeof frameData.tool === "string" && frameData.tool) ||
                "tool";
              const toolState = type.split(".")[1] ?? "event";
              patchMessage("live", threadId, assistantId, (message) => ({
                ...message,
                trace: `${message.trace ?? `Live v${agent.liveVersion ?? "—"}`} · ${toolName} ${toolState}`,
              }));
            } else if (type.includes("approval") || type.includes("interaction")) {
              patchMessage("live", threadId, assistantId, (message) => ({
                ...message,
                trace: `${message.trace ?? ""} · waiting for human input (open Approvals)`,
              }));
            } else if (type === "provider.resolved") {
              const provider: PlaygroundProviderInfo = {
                ...(typeof frameData.model === "string" ? { model: frameData.model } : {}),
                connectionId:
                  typeof frameData.connectionId === "string" || frameData.connectionId === null
                    ? (frameData.connectionId as string | null)
                    : null,
                ...(typeof frameData.presetId === "string" ? { presetId: frameData.presetId } : {}),
                ...(typeof frameData.credentialVersion === "number"
                  ? { credentialVersion: frameData.credentialVersion }
                  : {}),
              };
              updateThreadState("live", threadId, (current) => {
                const mergedProvider = { ...(current.actualProvider ?? {}), ...provider };
                return {
                  ...current,
                  actualProvider: mergedProvider,
                  messages: provider.model
                    ? current.messages.map((message) =>
                        message.id === assistantId
                          ? {
                              ...message,
                              trace: liveTrace(mergedProvider, `streaming · run ${runId.slice(0, 8)}`),
                            }
                          : message,
                      )
                    : current.messages,
                  updatedAt: Date.now(),
                };
              });
            } else if (type === "provider.served") {
              const servedModel =
                typeof frameData.actualModel === "string"
                  ? frameData.actualModel
                  : typeof frameData.model === "string"
                    ? frameData.model
                    : undefined;
              if (servedModel) {
                updateThreadState("live", threadId, (current) => {
                  const previous = current.actualProvider ?? {};
                  const mergedProvider: PlaygroundProviderInfo = {
                    ...previous,
                    model: previous.model ?? servedModel,
                    actualModel: servedModel,
                  };
                  return {
                    ...current,
                    actualProvider: mergedProvider,
                    messages: current.messages.map((message) =>
                      message.id === assistantId
                        ? {
                            ...message,
                            trace: liveTrace(mergedProvider, `streaming · run ${runId.slice(0, 8)}`),
                          }
                        : message,
                    ),
                    updatedAt: Date.now(),
                  };
                });
              }
            } else if (type === "run.completed") {
              const active = activeRunRef.current;
              activeRunRef.current = null;
              active?.stream?.close();
              active?.abort.abort();
              setRunState(false);
              updateThreadState("live", threadId, (current) => ({
                ...current,
                messages: current.messages.map((message) =>
                  message.id === assistantId
                    ? {
                        ...message,
                        status: "done",
                        trace: liveTrace(current.actualProvider, `completed · run ${runId.slice(0, 8)}`),
                      }
                    : message,
                ),
                updatedAt: Date.now(),
              }));
            } else if (type === "run.failed" || type === "run.cancelled") {
              const active = activeRunRef.current;
              activeRunRef.current = null;
              active?.stream?.close();
              active?.abort.abort();
              setRunState(false);
              const failed = type === "run.failed";
              updateThreadState("live", threadId, (current) => {
                const targetMessage = current.messages.find((message) => message.id === assistantId);
                const messages =
                  failed && targetMessage && !targetMessage.content
                    ? current.messages.filter((message) => message.id !== assistantId)
                    : current.messages.map((message) =>
                        message.id === assistantId
                          ? {
                              ...message,
                              status: (failed ? "failed" : "stopped") as "failed" | "stopped",
                              trace: liveTrace(
                                current.actualProvider,
                                `${type.replace("run.", "")} · run ${runId.slice(0, 8)}`,
                              ),
                            }
                          : message,
                      );
                return {
                  ...current,
                  messages,
                  error: failed ? "The run ended before completing." : "The run was cancelled.",
                  updatedAt: Date.now(),
                };
              });
            }
          },
        });
        if (activeRunRef.current === activeRun && requestSeqRef.current === requestId) {
          activeRun.stream = stream;
        } else {
          stream.close();
        }
      } else {
        let output: string;
        let status: string;
        let resultProvider: PlaygroundProviderInfo | undefined;
        let runId: string | undefined;
        let runError: PlaygroundRunResult["error"];
        if (runtimeMode === "fixture") {
          await new Promise((resolve) => window.setTimeout(resolve, 550));
          if (requestSeqRef.current !== requestId) return;
          output =
            "I can prepare that against the current draft. Any write action is simulated in this test conversation and will ask for approval first.";
          status = "completed";
        } else {
          const result = await runDraftTest(agent.id, agent.draftId ?? null, draftContent, {
            model: thread.modelOverride,
          });
          if (requestSeqRef.current !== requestId) return;
          output = result.output;
          status = result.status;
          resultProvider = result.provider;
          runId = result.runId;
          runError = result.error;
        }
        setRunState(false);
        const failed = status === "failed";
        updateThreadState("draft", threadId, (current) => ({
          ...current,
          ...(resultProvider ? { actualProvider: resultProvider } : {}),
          ...(failed ? { error: draftRunErrorText(runError) } : { error: null }),
          messages: current.messages.map((message) =>
            message.id === assistantId
              ? {
                  ...message,
                  content: output,
                  status: failed ? "failed" : "done",
                  trace: `Draft v${agent.draftVersion}${resultProvider?.actualModel ? ` · ${resultProvider.actualModel}` : resultProvider?.model ? ` · ${resultProvider.model}` : thread.modelOverride?.model ? ` · ${thread.modelOverride.model}` : ` · ${agent.model}`}${runId ? ` · run ${runId.slice(0, 8)}` : ""} · ${status}`,
                }
              : message,
          ),
          updatedAt: Date.now(),
        }));
      }
    } catch (error) {
      if (requestSeqRef.current !== requestId) return;
      const active = activeRunRef.current;
      if (active && active.requestId === requestId) {
        activeRunRef.current = null;
        active.stream?.close();
        active.abort.abort();
      }
      setRunState(false);
      updateThreadState(promptMode, threadId, (current) => {
        const assistant = current.messages.find((message) => message.id === assistantId);
        const messages =
          !assistant || !assistant.content
            ? current.messages.filter((message) => message.id !== assistantId)
            : current.messages.map((message) =>
                message.id === assistantId ? { ...message, status: "failed" as const } : message,
              );
        return { ...current, messages, error: errorMessage(error), updatedAt: Date.now() };
      });
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        pushToast(errorMessage(error), "danger");
      }
    }
  };

  const send = () => {
    if (runningRef.current) return;
    const currentState = stateRef.current;
    const currentThread = activeThreadOf(currentState[currentState.mode]);
    const text = currentThread.input.trim();
    if (!text) return;
    void runPrompt(text, { appendUser: true });
  };

  const retryLastPrompt = () => {
    if (runningRef.current) return;
    const currentState = stateRef.current;
    const currentThread = activeThreadOf(currentState[currentState.mode]);
    const prompt =
      currentThread.lastPrompt ??
      [...currentThread.messages].reverse().find((message) => message.role === "user")?.content ??
      "";
    if (!prompt.trim()) return;
    void runPrompt(prompt, { appendUser: false });
  };

  const startNewChat = () => {
    if (runningRef.current) return;
    setHistoryOpen(false);
    commitState((state) => {
      const currentMode = state.mode;
      const target = state[currentMode];
      const current = activeThreadOf(target);
      if (isThreadPristine(current)) return state;
      return { ...state, [currentMode]: addThread(target, createThread()) };
    });
    window.requestAnimationFrame(() => composerRef.current?.focus());
  };

  const switchThread = (threadId: string) => {
    if (runningRef.current) return;
    setHistoryOpen(false);
    commitState((state) => {
      const target = state[state.mode];
      const nextTarget = selectThread(target, threadId);
      return nextTarget === target ? state : { ...state, [state.mode]: nextTarget };
    });
  };

  const changeMode = (nextMode: PlaygroundMode) => {
    if (runningRef.current || nextMode === stateRef.current.mode) return;
    setHistoryOpen(false);
    commitState((state) => (state.mode === nextMode ? state : { ...state, mode: nextMode }));
  };

  const composerDisabled = mode === "live" ? !canInvoke || runtimeMode === "fixture" : !canTest;
  const retryAllowed = mode === "live" ? canInvoke && runtimeMode === "live" : canTest;
  const placeholder =
    mode === "live"
      ? !canInvoke
        ? "Invoke access is required for Live conversations"
        : runtimeMode === "fixture"
          ? "Switch to Draft for fixture Playground tests"
          : "Send a message…"
      : !canTest
        ? "Test access is required to run prompts"
        : "Send a message…";
  const liveMemoryLocked = Boolean(activeThread.sessionId) || running;

  return (
    <div className="stack">
      {mode === "live" ? (
        <div className="callout callout-danger">
          <AlertTriangle size={16} />
          <div>
            <strong>Live v{agent.liveVersion} session.</strong> Uses the real deployment and policies.
          </div>
        </div>
      ) : agent.blocker ? (
        <div className="callout callout-warning">
          <AlertTriangle size={16} />
          <div>{agent.blocker}</div>
        </div>
      ) : null}

      {!canTest ? (
        <div className="callout callout-info">
          <ShieldCheck size={16} />
          <div>Test access required to run prompts.</div>
        </div>
      ) : null}

      <div className="pg-layout">
        <section className="pg-chat" aria-label="Playground chat">
          <div className="pg-chat-head">
            <div className="pg-head-main">
              <h2 className="pg-chat-title" title={activeThreadTitle}>
                {activeThreadTitle}
              </h2>
              <div className="pg-chat-sub">
                <span>{mode === "live" ? `Live v${agent.liveVersion ?? "—"}` : `Draft v${agent.draftVersion}`}</span>
                {mode === "live" ? (
                  <Badge tone="danger">Live</Badge>
                ) : (
                  <Badge tone="accent">
                    <CircleDashed size={10} /> Sandboxed
                  </Badge>
                )}
              </div>
            </div>
            <div className="pg-head-actions" ref={historyRef}>
              <Button
                size="sm"
                variant="primary"
                className="pg-new-chat"
                onClick={startNewChat}
                disabled={running}
                title={running ? "Stop the response before starting a new chat" : undefined}
              >
                <Plus size={14} />
                <span className="pg-btn-label">New chat</span>
              </Button>
              <Button
                size="sm"
                variant="secondary"
                className="pg-history-btn"
                onClick={() => setHistoryOpen((value) => !value)}
                disabled={running}
                aria-haspopup="menu"
                aria-expanded={historyOpen}
                aria-label="Conversation history"
                title={running ? "Stop the response before switching conversations" : "Conversation history"}
              >
                <History size={14} />
                <span className="pg-btn-label">History</span>
                <span className="pg-history-count">{activeTarget.threads.length}</span>
                <ChevronDown size={13} />
              </Button>
              {historyOpen ? (
                <div className="pg-history-menu" role="menu" aria-label="Conversation history">
                  <div className="pg-history-heading">
                    <span>Conversations</span>
                    <span>{orderedThreads.length}</span>
                  </div>
                  {orderedThreads.map((thread) => {
                    const isActive = thread.id === activeThread.id;
                    const title = deriveConversationTitle(thread.messages);
                    const count = thread.messages.length;
                    return (
                      <button
                        key={thread.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={isActive}
                        className={`pg-history-item${isActive ? " active" : ""}`}
                        disabled={running}
                        onClick={() => switchThread(thread.id)}
                      >
                        <span className="pg-history-item-text">
                          <span className="pg-history-item-title">{title}</span>
                          <span className="pg-history-item-meta">
                            {count === 0 ? "New" : `${count} message${count === 1 ? "" : "s"}`}
                            {thread.sessionId ? " · Live session" : ""}
                          </span>
                        </span>
                        {isActive ? <Check size={14} className="pg-history-check" aria-hidden="true" /> : null}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          </div>
          <div className="pg-chat-body">
            <div
              className="pg-chat-log"
              ref={logRef}
              onScroll={handleLogScroll}
              role="log"
              aria-live="polite"
              aria-busy={running}
            >
              {activeThread.messages.length === 0 && !activeThread.error ? (
                <div className="pg-empty">
                  <div className="pg-empty-icon" aria-hidden="true">
                    <MessageSquare size={17} />
                  </div>
                  <p>No messages yet</p>
                </div>
              ) : null}
              {activeThread.messages.map((message) => (
                <article
                  key={message.id}
                  className={`pg-msg ${message.role}`}
                  aria-label={message.role === "assistant" ? "Assistant" : "You"}
                >
                  {message.role === "user" ? (
                    <div className="pg-user-bubble">{message.content}</div>
                  ) : (
                    <div className="pg-assistant-body">
                      {message.content ? (
                        <MarkdownContent content={message.content} />
                      ) : message.status === "pending" || message.status === "streaming" ? (
                        <div className="pg-typing" aria-label="Assistant is responding">
                          <span />
                          <span />
                          <span />
                        </div>
                      ) : message.status === "stopped" ? (
                        <div className="pg-msg-note">Stopped</div>
                      ) : null}
                      {message.trace ? (
                        <details className="pg-trace">
                          <summary>
                            <Wrench size={12} aria-hidden="true" />
                            <span>Trace</span>
                          </summary>
                          <div className="pg-trace-body">{message.trace}</div>
                        </details>
                      ) : null}
                    </div>
                  )}
                </article>
              ))}
              {activeThread.error ? (
                <div className="pg-error" role="alert">
                  <AlertTriangle size={15} aria-hidden="true" />
                  <div className="pg-error-body">
                    <div>
                      <span className="pg-error-title">{mode === "live" ? "Live run failed." : "Test run failed."}</span>{" "}
                      {activeThread.error}
                    </div>
                    {activeThread.lastPrompt && !running && retryAllowed ? (
                      <div className="pg-error-actions">
                        <Button size="sm" variant="secondary" onClick={retryLastPrompt} aria-label="Retry last message">
                          <RotateCcw size={13} /> Retry
                        </Button>
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
            {showJump ? (
              <button type="button" className="pg-jump" onClick={jumpToLatest} aria-label="Jump to latest message">
                <ArrowDown size={13} aria-hidden="true" />
                <span>Latest</span>
              </button>
            ) : null}
          </div>
          <div className="pg-composer">
            <textarea
              ref={composerRef}
              aria-label="Test message"
              rows={1}
              placeholder={placeholder}
              value={activeThread.input}
              disabled={composerDisabled}
              onChange={(event) => {
                const value = event.target.value;
                updateActive((thread) => ({ ...thread, input: value }));
              }}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.shiftKey) return;
                const nativeIsComposing =
                  Boolean((event.nativeEvent as KeyboardEvent).isComposing) ||
                  (event as unknown as { keyCode?: number }).keyCode === 229;
                if (nativeIsComposing) return;
                event.preventDefault();
                if (!runningRef.current) send();
              }}
            />
            <PlaygroundModelPicker
              mode={mode}
              runtimeMode={runtimeMode}
              agentModel={{ connectionId: agent.connectionId ?? null, model: agent.model }}
              liveModel={
                agent.liveVersion
                  ? { connectionId: agent.liveConnectionId ?? null, model: agent.liveModel ?? null }
                  : null
              }
              selection={activeThread.modelOverride}
              onChange={(next) => {
                updateActive((thread) => ({ ...thread, modelOverride: next }));
                window.requestAnimationFrame(() => composerRef.current?.focus());
              }}
              disabled={
                running ||
                composerDisabled ||
                (mode === "live" && runtimeMode === "fixture")
              }
            />
            {running && mode === "live" ? (
              <Button variant="secondary" onClick={stopActiveRun}>
                <Square size={13} /> Stop
              </Button>
            ) : (
              <Button
                variant="primary"
                onClick={() => void send()}
                disabled={composerDisabled || running || !activeThread.input.trim()}
              >
                <Send size={15} /> Send
              </Button>
            )}
          </div>
        </section>

        <aside className="pg-aside">
          <section className="card card-pad">
            <div className="card-head">
              <div>
                <h2 className="card-title">Test target</h2>
              </div>
            </div>
            <div className="segmented" role="group" aria-label="Test mode">
              <button
                type="button"
                className={mode === "draft" ? "active" : ""}
                onClick={() => changeMode("draft")}
                disabled={running}
              >
                Draft v{agent.draftVersion}
              </button>
              <button
                type="button"
                className={mode === "live" ? "active" : ""}
                onClick={() => changeMode("live")}
                disabled={running || !agent.liveVersion || (runtimeMode === "live" && !canInvoke)}
                title={
                  !agent.liveVersion
                    ? "Deploy this agent first"
                    : runtimeMode === "live" && !canInvoke
                      ? "Invoke access required"
                      : running
                        ? "Stop the response before switching mode"
                        : undefined
                }
              >
                {agent.liveVersion ? `Live v${agent.liveVersion}` : "Live"}
              </button>
            </div>
            {mode === "live" && runtimeMode === "live" ? (
              <div className="muted-box" style={{ marginTop: 10 }}>
                <div className="field-label" style={{ marginBottom: 6 }}>Managed memory session</div>
                <div className="section-grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
                  <Field label="Subject type" optional>
                    <input
                      className="text-input"
                      aria-label="Memory subject type"
                      value={activeThread.memory.subjectType}
                      onChange={(event) => {
                        const value = event.target.value;
                        updateActive((thread) => ({ ...thread, memory: { ...thread.memory, subjectType: value } }));
                      }}
                      placeholder="customer"
                      disabled={liveMemoryLocked}
                    />
                  </Field>
                  <Field label="Subject ID" optional>
                    <input
                      className="text-input"
                      aria-label="Memory subject ID"
                      value={activeThread.memory.subjectId}
                      onChange={(event) => {
                        const value = event.target.value;
                        updateActive((thread) => ({ ...thread, memory: { ...thread.memory, subjectId: value } }));
                      }}
                      placeholder="c42"
                      disabled={liveMemoryLocked}
                    />
                  </Field>
                </div>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={activeThread.memory.temporary}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      updateActive((thread) => ({ ...thread, memory: { ...thread.memory, temporary: checked } }));
                    }}
                    disabled={liveMemoryLocked}
                  />
                  <span>Temporary session · no memory reads or writes</span>
                </label>
                {activeThread.sessionId ? (
                  <div className="field-hint" style={{ marginTop: 6 }}>
                    Session {activeThread.sessionId.slice(0, 8)}
                  </div>
                ) : (
                  <div className="field-hint" style={{ marginTop: 6 }}>
                    Leave empty for agents without managed memory.
                  </div>
                )}
              </div>
            ) : null}
            <div className="kv-list" style={{ marginTop: 12 }}>
              <div className="kv-row">
                <span className="kv-key">Draft model</span>
                <span className="kv-val">
                  <ModelBindingSummary
                    model={agent.model}
                    connectionId={agent.connectionId}
                    names={connectionNames}
                    fallback="—"
                  />
                </span>
              </div>
              {agent.liveVersion ? (
                <div className="kv-row">
                  <span className="kv-key">Live model</span>
                  <span className="kv-val">
                    <ModelBindingSummary
                      model={agent.liveModel}
                      connectionId={agent.liveConnectionId}
                      names={connectionNames}
                      fallback="Not recorded"
                    />
                  </span>
                </div>
              ) : null}
              {activeProvider?.model ? (
                <div className="kv-row">
                  <span className="kv-key">Actual model</span>
                  <span className="kv-val">
                    <ModelBindingSummary
                      model={activeProvider.actualModel ?? activeProvider.model}
                      connectionId={activeProvider.connectionId}
                      names={connectionNames}
                      fallback="—"
                    />
                    {activeProvider.actualModel &&
                    activeProvider.model &&
                    activeProvider.actualModel !== activeProvider.model ? (
                      <span className="cell-sub"> · requested {activeProvider.model}</span>
                    ) : null}
                    {typeof activeProvider.credentialVersion === "number" ? (
                      <span className="cell-sub"> · credential v{activeProvider.credentialVersion}</span>
                    ) : null}
                  </span>
                </div>
              ) : null}
              {agent.knowledge.length > 0 ? (
                <div className="kv-row">
                  <span className="kv-key">Knowledge</span>
                  <span className="kv-val">{agent.knowledge.length} collections</span>
                </div>
              ) : null}
            </div>
          </section>
          {attachedToolIds.length > 0 ? (
            <section className="card card-pad">
              <h2 className="card-title" style={{ marginBottom: 8 }}>Attached tools</h2>
              <ul className="plain-list">
                {attachedToolIds.map((toolId) => (
                  <li key={toolId} className="row" style={{ fontSize: 12.5 }}>
                    <Wrench size={13} color="var(--muted)" />
                    <span>{resolveToolLabel(toolId, toolCatalog.tools, toolCatalog.mcpConnections)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

function AgentConfigure({
  agent,
  draft,
  saveState,
  canEdit,
  runtimeMode,
  knowledgeOptions,
  onChange,
  onNavigate,
  onDiscard,
  onDelete,
  onSaveAdvanced,
  projects,
  onMoveProject,
}: {
  agent: AgentFixture;
  draft: { instructions: string; model: string; connectionId: string; tools: string[]; builtinTools: string[]; knowledge: string[]; memoryBindingId: string };
  saveState: "idle" | "saving" | "saved" | "error";
  canEdit: boolean;
  runtimeMode: "fixture" | "live";
  knowledgeOptions: Array<{ id: string; label: string }>;
  onChange: (
    next: Partial<{ instructions: string; model: string; connectionId: string; tools: string[]; builtinTools: string[]; knowledge: string[]; memoryBindingId: string }>,
  ) => void;
  onNavigate: (path: string) => void;
  onDiscard: () => void;
  onDelete: () => void;
  onSaveAdvanced: (text: string) => Promise<string | null>;
  projects: Array<{ id: string; name: string; description: string }>;
  onMoveProject: (projectId: string | null) => Promise<string | null>;
}) {
  const [advancedText, setAdvancedText] = useState(() => JSON.stringify(agent.rawConfig ?? {}, null, 2));
  const [advancedError, setAdvancedError] = useState<string | null>(null);
  const [advancedBusy, setAdvancedBusy] = useState(false);
  const [delegationText, setDelegationText] = useState(() => JSON.stringify({ delegates: agent.rawConfig?.delegates ?? [], handoffs: agent.rawConfig?.handoffs ?? [] }, null, 2));
  const [delegationError, setDelegationError] = useState<string | null>(null);
  const [delegationBusy, setDelegationBusy] = useState(false);
  const [projectChoice, setProjectChoice] = useState(agent.projectId ?? "");
  const [moveError, setMoveError] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const [memoryBindings, setMemoryBindings] = useState<Array<{ id: string; name: string }>>([]);
  const [memoryBindingsError, setMemoryBindingsError] = useState<string | null>(null);
  useEffect(() => {
    setProjectChoice(agent.projectId ?? "");
  }, [agent.projectId]);
  useEffect(() => {
    if (runtimeMode === "fixture") {
      setMemoryBindings([
        { id: "membind_dispatch", name: "Dispatch memory" },
        { id: "membind_support", name: "Support memory (optional)" },
      ]);
      setMemoryBindingsError(null);
      return;
    }
    let cancelled = false;
    void apiV1<{ bindings?: Array<Record<string, unknown>> }>("GET", "/v1/memory/bindings")
      .then((response) => {
        if (cancelled) return;
        setMemoryBindings(
          (response.bindings ?? [])
            .map((entry) => ({
              id: String(entry.id ?? ""),
              name: String(entry.name ?? "Memory binding"),
            }))
            .filter((entry) => entry.id),
        );
        setMemoryBindingsError(null);
      })
      .catch((error) => {
        if (cancelled) return;
        setMemoryBindings([]);
        setMemoryBindingsError(
          error instanceof ApiError && error.status === 403
            ? "Memory bindings are managed by a role with memory:manage permission."
            : errorMessage(error),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [runtimeMode]);
  useEffect(() => {
    setAdvancedText(JSON.stringify(agent.rawConfig ?? {}, null, 2));
    setDelegationText(JSON.stringify({ delegates: agent.rawConfig?.delegates ?? [], handoffs: agent.rawConfig?.handoffs ?? [] }, null, 2));
  }, [agent.rawConfig, agent.draftVersion]);
  return (
    <div className="stack">
      <div className="row-between">
        <div>
          <h2 className="card-title">Configuration</h2>
          <p className="card-subtitle">Autosaves to Draft v{agent.draftVersion}</p>
        </div>
        <div className="row wrap">
          {canEdit && (agent.status === "live_with_changes" || agent.liveVersion === null) ? (
            <Button size="sm" variant="secondary" onClick={onDiscard}>
              Discard draft
            </Button>
          ) : null}
          {canEdit && agent.liveVersion === null ? (
            <Button size="sm" variant="danger" onClick={onDelete}>
              Delete agent
            </Button>
          ) : null}
          {saveState === "saving" ? (
            <Badge tone="neutral"><CircleDashed size={11} /> Saving…</Badge>
          ) : saveState === "saved" ? (
            <Badge tone="success"><Check size={11} /> Saved to draft</Badge>
          ) : saveState === "error" ? (
            <Badge tone="danger">Not saved</Badge>
          ) : (
            <Badge tone="neutral">Revision {agent.draftVersion}</Badge>
          )}
        </div>
      </div>
      {!canEdit ? (
        <div className="callout callout-info">
          <ShieldCheck size={16} />
          <div>View only.</div>
        </div>
      ) : null}
      <div className="section-grid" style={{ gridTemplateColumns: "minmax(0, 1.15fr) minmax(0, 0.85fr)" }}>
        <section className="card card-pad">
          <h3 className="card-title" style={{ marginBottom: 12 }}>Role and model</h3>
          <Field
            label="Instructions"
            error={!draft.instructions.trim() ? "Instructions cannot be empty." : undefined}
          >
            <textarea
              className="textarea-input"
              aria-label="Instructions"
              value={draft.instructions}
              onChange={(event) => onChange({ instructions: event.target.value })}
              disabled={!canEdit}
              rows={7}
            />
          </Field>
          <ModelBindingPicker
            value={{ connectionId: draft.connectionId || null, model: draft.model }}
            onChange={(next) => onChange({ connectionId: next.connectionId ?? "", model: next.model })}
            disabled={!canEdit}
            runtimeMode={runtimeMode}
            allowUnbound={
              runtimeMode === "live" &&
              (agent.model === "deterministic" || agent.model === "scripted" || !agent.connectionId)
            }
            onNavigate={onNavigate}
          />
          <Field
            label="Project group"
            optional
            hint="Agents with deployment history cannot be moved."
            error={moveError ?? undefined}
          >
            <div className="row wrap">
              <select
                className="select-input"
                style={{ flex: "1 1 180px" }}
                value={projectChoice}
                onChange={(event) => {
                  setProjectChoice(event.target.value);
                  if (moveError) setMoveError(null);
                }}
                disabled={!canEdit || moving}
              >
                <option value="">No project (ungrouped)</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>{project.name}</option>
                ))}
              </select>
              <Button
                size="sm"
                variant="secondary"
                disabled={!canEdit || moving || projectChoice === (agent.projectId ?? "")}
                onClick={() => {
                  setMoving(true);
                  setMoveError(null);
                  void onMoveProject(projectChoice || null)
                    .then((error) => {
                      if (error) setMoveError(error);
                    })
                    .finally(() => setMoving(false));
                }}
              >
                {moving ? "Moving…" : "Move agent"}
              </Button>
            </div>
          </Field>
          <Field
            label="Memory binding"
            optional
            hint={memoryBindingsError ?? undefined}
          >
            <div className="row wrap">
              <select
                className="select-input"
                aria-label="Memory binding"
                style={{ flex: "1 1 220px" }}
                value={draft.memoryBindingId}
                onChange={(event) => onChange({ memoryBindingId: event.target.value })}
                disabled={!canEdit}
              >
                <option value="">No managed memory</option>
                {draft.memoryBindingId && !memoryBindings.some((binding) => binding.id === draft.memoryBindingId) ? (
                  <option value={draft.memoryBindingId}>{draft.memoryBindingId} (current)</option>
                ) : null}
                {memoryBindings.map((binding) => (
                  <option key={binding.id} value={binding.id}>
                    {binding.name}
                  </option>
                ))}
              </select>
            </div>
          </Field>
        </section>
        <div className="stack">
          <section className="card card-pad">
            <h3 className="card-title" style={{ marginBottom: 10 }}>Tools</h3>
            <ToolBindingPicker
              toolIds={draft.tools}
              builtinTools={draft.builtinTools}
              onChange={({ toolIds, builtinTools }) => onChange({ tools: toolIds, builtinTools })}
              disabled={!canEdit}
              runtimeMode={runtimeMode}
              onNavigate={onNavigate}
            />
          </section>
          <section className="card card-pad">
            <h3 className="card-title" style={{ marginBottom: 10 }}>Knowledge</h3>
            {knowledgeOptions.length === 0 ? (
              <p className="muted" style={{ fontSize: 12.5 }}>
                No collections yet.
              </p>
            ) : (
              knowledgeOptions.map((collection) => (
                <label key={collection.id} className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={draft.knowledge.includes(collection.id)}
                    onChange={() => {
                      if (!canEdit) return;
                      onChange({
                        knowledge: draft.knowledge.includes(collection.id)
                          ? draft.knowledge.filter((item) => item !== collection.id)
                          : [...draft.knowledge, collection.id],
                      });
                    }}
                    disabled={!canEdit}
                  />
                  <span>{collection.label}</span>
                </label>
              ))
            )}
          </section>
        </div>
      </div>
      <details className="muted-box">
        <summary style={{ cursor: "pointer", fontWeight: 600, fontSize: 13 }}>
          Advanced definition (JSON)
        </summary>
        <p className="field-hint" style={{ margin: "8px 0" }}>
          Saves to Draft only.
        </p>
        <textarea
          className="textarea-input"
          aria-label="Advanced agent definition JSON"
          style={{ fontFamily: "var(--font-mono)", fontSize: 12, minHeight: 220 }}
          value={advancedText}
          onChange={(event) => {
            setAdvancedText(event.target.value);
            if (advancedError) setAdvancedError(null);
          }}
          disabled={!canEdit || advancedBusy}
          spellCheck={false}
        />
        {advancedError ? (
          <div className="callout callout-danger" role="alert" style={{ marginTop: 8 }}>
            <AlertTriangle size={16} />
            <div>{advancedError}</div>
          </div>
        ) : null}
        <div className="row wrap" style={{ marginTop: 10 }}>
          <Button
            size="sm"
            variant="secondary"
            disabled={!canEdit || advancedBusy}
            onClick={() => {
              setAdvancedBusy(true);
              setAdvancedError(null);
              void onSaveAdvanced(advancedText)
                .then((error) => {
                  if (error) setAdvancedError(error);
                })
                .finally(() => setAdvancedBusy(false));
            }}
          >
            {advancedBusy ? "Saving…" : "Save advanced definition"}
          </Button>
        </div>
      </details>
      <details className="muted-box">
        <summary style={{ cursor: "pointer", fontWeight: 600, fontSize: 13 }}>
          Delegation (delegates &amp; handoffs)
        </summary>
        <p className="field-hint" style={{ margin: "8px 0" }}>
          Saves to Draft only.
        </p>
        <textarea
          className="textarea-input"
          aria-label="Delegation JSON"
          style={{ fontFamily: "var(--font-mono)", fontSize: 12, minHeight: 150 }}
          value={delegationText}
          onChange={(event) => {
            setDelegationText(event.target.value);
            if (delegationError) setDelegationError(null);
          }}
          disabled={!canEdit || delegationBusy}
          spellCheck={false}
        />
        {delegationError ? (
          <div className="callout callout-danger" role="alert" style={{ marginTop: 8 }}>
            <AlertTriangle size={16} />
            <div>{delegationError}</div>
          </div>
        ) : null}
        <div className="row wrap" style={{ marginTop: 10 }}>
          <Button
            size="sm"
            variant="secondary"
            disabled={!canEdit || delegationBusy}
            onClick={() => {
              let parsed: unknown;
              try {
                parsed = JSON.parse(delegationText);
              } catch {
                setDelegationError("Delegation JSON must be valid JSON.");
                return;
              }
              if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
                setDelegationError("Delegation JSON must be an object with delegates and/or handoffs arrays.");
                return;
              }
              const object = parsed as Record<string, unknown>;
              if (object.delegates !== undefined && !Array.isArray(object.delegates)) {
                setDelegationError("delegates must be an array.");
                return;
              }
              if (object.handoffs !== undefined && !Array.isArray(object.handoffs)) {
                setDelegationError("handoffs must be an array.");
                return;
              }
              const nextConfig: Record<string, unknown> = { ...(agent.rawConfig ?? {}) };
              if (Array.isArray(object.delegates)) nextConfig.delegates = object.delegates;
              else delete nextConfig.delegates;
              if (Array.isArray(object.handoffs)) nextConfig.handoffs = object.handoffs;
              else delete nextConfig.handoffs;
              setDelegationBusy(true);
              setDelegationError(null);
              void onSaveAdvanced(JSON.stringify(nextConfig, null, 2))
                .then((error) => {
                  if (error) setDelegationError(error);
                })
                .finally(() => setDelegationBusy(false));
            }}
          >
            {delegationBusy ? "Saving…" : "Save delegation"}
          </Button>
        </div>
      </details>
    </div>
  );
}

function AgentActivity({
  runs,
  onOpenRun,
  onOpenActivity,
}: {
  runs: Array<{ id: string; status: string; title: string; startedAt: string; duration: string; summary: string }>;
  onOpenRun: (id: string) => void;
  onOpenActivity: () => void;
}) {
  return (
    <section className="card card-pad">
      <div className="card-head">
        <div>
          <h2 className="card-title">Agent activity</h2>
        </div>
        <Button variant="secondary" size="sm" onClick={onOpenActivity}>Open activity inspector</Button>
      </div>
      {runs.length === 0 ? (
        <div className="muted-box muted" style={{ fontSize: 12.5 }}>No runs recorded for this agent yet.</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Run</th><th>Status</th><th>Started</th><th>Duration</th><th /></tr>
            </thead>
            <tbody>
              {runs.map((run) => (
                <tr key={run.id} className="clickable" onClick={() => onOpenRun(run.id)}>
                  <td>
                    <div className="cell-title">{run.title}</div>
                    <div className="cell-sub mono">{run.id}</div>
                  </td>
                  <td><Badge tone={run.status === "failed" ? "danger" : "success"}>{run.status}</Badge></td>
                  <td>{run.startedAt}</td>
                  <td>{run.duration}</td>
                  <td style={{ textAlign: "right" }}><ExternalLink size={14} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function AgentVersions({
  agent,
  canEdit,
  runtimeMode,
  onRollback,
}: {
  agent: AgentFixture;
  canEdit: boolean;
  runtimeMode: "fixture" | "live";
  onRollback: (version: number) => void;
}) {
  return (
    <div className="stack">
      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>Version</th><th>State</th><th>Created</th><th>Summary</th><th>Evidence</th><th /></tr>
          </thead>
          <tbody>
            {agent.versions.length === 0 ? (
              <tr>
                <td colSpan={6}>
                  <span className="muted" style={{ fontSize: 12.5 }}>No versions recorded for this agent yet.</span>
                </td>
              </tr>
            ) : null}
            {agent.versions.map((version) => (
              <tr key={version.version}>
                <td><span className="mono">v{version.version}</span></td>
                <td>
                  {version.status === "live" ? (
                    <Badge tone="success">Live</Badge>
                  ) : version.status === "candidate" ? (
                    <Badge tone="warning">Candidate</Badge>
                  ) : (
                    <Badge tone="neutral">Superseded</Badge>
                  )}
                </td>
                <td>
                  <div>{version.createdAt}</div>
                  <div className="cell-sub">{version.createdBy}</div>
                </td>
                <td>{version.summary}</td>
                <td><Badge tone={version.evidence.includes("passed") && !version.evidence.includes("stale") ? "success" : "neutral"}>{version.evidence}</Badge></td>
                <td style={{ textAlign: "right" }}>
                  {version.status !== "live" &&
                  (runtimeMode === "fixture" || version.status === "superseded") &&
                  agent.liveVersion !== null ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!canEdit}
                      title={!canEdit ? "Deploy access is required to roll back" : undefined}
                      onClick={() => onRollback(version.version)}
                    >
                      <RotateCcw size={13} /> Roll back
                    </Button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function DeployDialog({
  agent,
  open,
  canDeploy,
  submitting,
  error,
  blockers,
  runtimeMode,
  onClose,
  onConfirm,
}: {
  agent: AgentFixture;
  open: boolean;
  canDeploy: boolean;
  submitting: boolean;
  error: string | null;
  blockers: Array<{ code?: string; message: string; remedy?: string }>;
  runtimeMode: "fixture" | "live";
  onClose: () => void;
  onConfirm: () => void;
}) {
  const changes = agent.draftChanges.filter((change) => change !== "Draft created");
  const isDraftOnly = agent.liveVersion === null;
  return (
    <Modal
      open={open}
      title={isDraftOnly ? `Deploy ${agent.name}` : `Review & deploy v${agent.draftVersion}`}
      description={
        isDraftOnly
          ? "Creates the first Live version."
          : `Activates v${agent.draftVersion}. Live v${agent.liveVersion} remains for rollback.`
      }
      onClose={onClose}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>Cancel</Button>
          <Button variant="primary" onClick={onConfirm} disabled={!canDeploy || submitting}>
            <UploadCloud size={15} />{" "}
            {submitting ? "Deploying…" : isDraftOnly ? "Publish Live v1" : `Deploy v${agent.draftVersion}`}
          </Button>
        </>
      }
    >
      {agent.blocker ? (
        <div className="callout callout-danger" style={{ marginBottom: 12 }}>
          <AlertTriangle size={16} />
          <div><strong>Blocked:</strong> {agent.blocker}</div>
        </div>
      ) : null}
      {error ? (
        <div className="callout callout-danger" role="alert" style={{ marginBottom: 12 }}>
          <AlertTriangle size={16} />
          <div>
            <strong>Deploy rejected. Live is unchanged.</strong> {error}
            {blockers.length > 0 ? (
              <ul className="plain-list" style={{ marginTop: 8 }}>
                {blockers.map((blocker, index) => (
                  <li key={`${blocker.code ?? "blocker"}-${index}`}>
                    {blocker.message}
                    {blocker.remedy ? <span className="cell-sub"> {blocker.remedy}</span> : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      ) : null}
      <div className="section-grid" style={{ marginBottom: 12 }}>
        <div className="muted-box">
          <div className="field-label">Candidate</div>
          <div style={{ marginTop: 6, fontWeight: 650 }}>
            Draft v{agent.draftVersion} → {isDraftOnly ? "Live v1" : `Live v${agent.draftVersion}`}
          </div>
          <div className="cell-sub">Model: {agent.model}</div>
        </div>
        <div className="muted-box">
          <div className="field-label">Evaluation evidence</div>
          <div style={{ marginTop: 6 }}>
            {runtimeMode === "fixture" ? (
              <Badge tone="success"><CheckCircle2 size={12} /> 6 / 6 smoke tests passed</Badge>
            ) : agent.lastTestRun ? (
              <Badge tone={agent.lastTestRun.status === "completed" ? "success" : "warning"}>
                <CheckCircle2 size={12} /> Last draft test: {agent.lastTestRun.status}
              </Badge>
            ) : (
              <Badge tone="neutral">No draft test recorded yet</Badge>
            )}
          </div>
          <div className="cell-sub">
            {runtimeMode === "fixture"
              ? "Deterministic suite"
              : agent.testStale
                ? "Draft changed since last test."
                : "Server rechecks release gates at deploy."}
          </div>
        </div>
      </div>
      <div style={{ marginBottom: 12 }}>
        <div className="field-label" style={{ marginBottom: 7 }}>What changes</div>
        <ul className="diff-list">
          {changes.length > 0 ? (
            changes.map((change) => <li key={change} className="changed">{change}</li>)
          ) : (
            <li className="changed">
              {isDraftOnly ? "Initial draft published as the first Live version" : `Draft v${agent.draftVersion} becomes Live`}
            </li>
          )}
          <li className="added">Tools: {agent.tools.length} attached · permissions unchanged</li>
          <li className="added">Knowledge: {agent.knowledge.length} collections · unchanged</li>
        </ul>
      </div>
      <div className="callout callout-info">
        <ShieldCheck size={16} />
        <div>
          <strong>Only {agent.name} changes.</strong> Existing conversations stay pinned.
        </div>
      </div>
    </Modal>
  );
}

function mapRawConfigFields(config: Record<string, unknown>): {
  instructions: string;
  model: string;
  connectionId: string;
  tools: string[];
  builtinTools: string[];
  knowledge: string[];
  memoryBindingId: string;
} {
  const modelValue = config.model;
  const model =
    typeof modelValue === "string"
      ? modelValue
      : modelValue && typeof modelValue === "object" && typeof (modelValue as Record<string, unknown>).model === "string"
        ? String((modelValue as Record<string, unknown>).model)
        : "";
  const connectionId =
    modelValue &&
    typeof modelValue === "object" &&
    typeof (modelValue as Record<string, unknown>).connectionId === "string"
      ? String((modelValue as Record<string, unknown>).connectionId)
      : "";
  const toolsRaw = Array.isArray(config.toolIds) ? config.toolIds : Array.isArray(config.tools) ? config.tools : [];
  const tools = toolsRaw
    .map((entry) => {
      if (typeof entry === "string") return entry;
      if (entry && typeof entry === "object") {
        const object = entry as Record<string, unknown>;
        return typeof object.name === "string" ? object.name : typeof object.id === "string" ? object.id : "";
      }
      return "";
    })
    .filter(Boolean);
  const builtinTools = Array.isArray(config.builtinTools)
    ? config.builtinTools.filter((entry): entry is string => typeof entry === "string")
    : [];
  const knowledge = Array.isArray(config.knowledgeBaseIds)
    ? config.knowledgeBaseIds.filter((entry): entry is string => typeof entry === "string")
    : [];
  return {
    instructions: typeof config.instructions === "string" ? config.instructions : "",
    model,
    connectionId,
    tools,
    builtinTools,
    knowledge,
    memoryBindingId: typeof config.memoryBindingId === "string" ? config.memoryBindingId : "",
  };
}

export function agentStatusTone(agent: AgentFixture) {
  return statusTone(agent.status);
}
