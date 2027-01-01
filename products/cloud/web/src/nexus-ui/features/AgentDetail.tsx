import { useEffect, useRef, useState } from "react";
import { Badge } from "@kasitek-labs/ui/badge";
import { Button } from "@kasitek-labs/ui/button";
import { Card } from "@kasitek-labs/ui/card";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Disclosure } from "@kasitek-labs/ui/disclosure";
import { EmptyState, Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Field, FieldGroup } from "@kasitek-labs/ui/fields";
import { Icon, type IconName } from "@kasitek-labs/ui/icons";
import {
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderTitle,
} from "@kasitek-labs/ui/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@kasitek-labs/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@kasitek-labs/ui/tabs";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { useAgentsUi } from "../context";
import { ApiError, apiV1, errorMessage } from "../api";
import type { AgentFixture } from "../types";
import { ModelBindingPicker } from "./ModelBindingPicker";
import { ToolBindingPicker } from "./ToolBindingPicker";
import { AgentPublishReview } from "./AgentPublishReview";
import { agentStatusMeta, statusTone } from "./AgentsDirectory";
import { AgentChat } from "./AgentChat";
import { AgentChannelsTab } from "./channels/AgentChannelsTab";
import { ConversationsScreen } from "./conversations/ConversationsScreen";

type AgentTab = "chat" | "configure" | "channels" | "conversations" | "activity" | "versions";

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
        <div role="status">
          <EmptyState title="Loading agent…" />
        </div>
      );
    }
    return (
      <EmptyState
        title={detailError ? "Agent unavailable" : "Agent not found"}
        description={detailError ?? "It may have been removed or is unavailable."}
        actions={
          <Button type="button" variant="outline" onClick={() => navigate("/agents")}>
            <Icon name="ArrowLeft" size={15} /> Back to agents
          </Button>
        }
      />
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
  const activeTab: AgentTab = tab;
  const tabs: Array<{ id: AgentTab; label: string; icon: IconName }> = [
    { id: "chat", label: "Chat", icon: "MessageSquare" },
    { id: "configure", label: "Configure", icon: "Settings2" },
    { id: "channels", label: "Channels", icon: "MessagesSquare" },
    { id: "conversations", label: "Conversations", icon: "MessagesSquare" },
    { id: "activity", label: "Activity", icon: "History" },
    { id: "versions", label: "Versions", icon: "ShieldCheck" },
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
        <Button type="button" variant="ghost" size="sm" onClick={() => navigate("/agents")}>
          Agents
        </Button>
        <Icon name="ChevronRight" size={13} />
        <span>{agent.name}</span>
      </div>
      <PageHeader className="page-head" style={{ marginBottom: 14 }}>
        <PageHeaderContent>
          <PageHeaderTitle className="page-title">{agent.name}</PageHeaderTitle>
          <div className="agent-summary-bar">
            {meta.badge}
            {agent.project ? <Badge variant="secondary">{agent.project}</Badge> : null}
            <span className="muted" style={{ fontSize: 12.5 }}>
              Updated {agent.updatedAt}
            </span>
          </div>
        </PageHeaderContent>
        <PageHeaderActions className="page-actions">
          {agent.liveVersion !== null && runtimeMode === "live" ? (
            <Button
              type="button"
              variant="outline"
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
              type="button"
              onClick={() => {
                setDeployError(null);
                setDeployBlockers([]);
                setDeployOpen(true);
              }}
              disabled={!canDeploy || Boolean(agent.blocker)}
              title={!canDeploy ? "Deploy access is required to deploy changes" : undefined}
            >
              <Icon name="Upload" size={15} /> Deploy changes
            </Button>
          ) : (
            <StatusPill
              status="live"
              tone="success"
              label={<><Icon name="Check" size={12} /> Live is up to date</>}
            />
          )}
        </PageHeaderActions>
      </PageHeader>

      {agent.blocker ? (
        <Notice tone="error" style={{ marginBottom: 16 }}>
          <strong>Deploy blocked:</strong> {agent.blocker}{" "}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="chip-btn"
            style={{ marginLeft: 7 }}
            onClick={() => navigate("/applications/app_field_manager")}
          >
            Review connection
          </Button>
        </Notice>
      ) : null}

      {detailError ? (
        <Notice tone="warning" style={{ marginBottom: 16 }}>
          <strong>Could not refresh agent detail.</strong> {detailError}
        </Notice>
      ) : null}

      <Tabs value={activeTab} onValueChange={(value) => navigate(`/agents/${agent.id}/${value}`)}>
        <TabsList className="tabs" aria-label="Agent sections">
          {tabs.map((item) => (
            <TabsTrigger
              key={item.id}
              value={item.id}
              className={`tab ${activeTab === item.id ? "active" : ""}`}
            >
              <Icon name={item.icon} size={14} style={{ verticalAlign: -2, marginRight: 6 }} />
              {item.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {activeTab === "chat" && (
        <AgentChat
          key={`${runtimeMode}:${session?.tenantId ?? "anon"}:${session?.principalId ?? "anon"}:${agent.id}`}
          agent={agent}
          canTest={canTest}
          canInvoke={canInvoke}
          runtimeMode={runtimeMode}
        />
      )}
      {tab === "configure" && configDraft && (
        <>
          {conflict ? (
            <Notice tone="warning" role="alert" style={{ marginBottom: 14 }}>
              <strong>Draft conflict:</strong> {conflict.message}
              <div className="row wrap" style={{ marginTop: 9 }}>
                <Button type="button" size="sm" variant="outline" onClick={() => void reloadLatestDraft()}>
                  Reload latest draft
                </Button>
                <Button type="button" size="sm" onClick={() => void overwriteWithLocalEdits()}>
                  Overwrite with my edits
                </Button>
              </div>
            </Notice>
          ) : saveState === "error" && saveError ? (
            <Notice tone="error" style={{ marginBottom: 14 }}>
              <strong>Draft not saved.</strong> {saveError}
            </Notice>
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
      {tab === "channels" && (
        <AgentChannelsTab
          key={`${runtimeMode}:${session?.tenantId ?? "anon"}:${session?.principalId ?? "anon"}:${agent.id}`}
          agent={agent}
          canEdit={canEdit}
          runtimeMode={runtimeMode}
        />
      )}
      {tab === "conversations" && (
        <ConversationsScreen
          key={`${runtimeMode}:${session?.tenantId ?? "anon"}:${session?.principalId ?? "anon"}:${agent.id}`}
          agentScope={{ id: agent.id, name: agent.name }}
        />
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
        draftSelection={{
          tools: configDraft?.tools ?? agent.tools,
          builtinTools: configDraft?.builtinTools ?? agent.builtinTools ?? [],
        }}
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
              const blockers = Array.isArray(rawBlockers)
                ? rawBlockers
                    .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object")
                    .map((entry) => ({
                      ...(typeof entry.code === "string" ? { code: entry.code } : {}),
                      message: typeof entry.message === "string" ? entry.message : "Deployment requirement is not met.",
                      ...(typeof entry.remedy === "string" ? { remedy: entry.remedy } : {}),
                    }))
                : [];
              setDeployBlockers(blockers);
              setDeployError(
                blockers.length > 0 ? null : cleanDeploymentError(result.message),
              );
            }
          });
        }}
      />

      <Dialog
        open={rollbackVersion !== null}
        onOpenChange={(next) => {
          if (next) return;
          if (rollbackBusy) return;
          setRollbackVersion(null);
          setRollbackError(null);
        }}
      >
        <DialogContent showCloseButton={!rollbackBusy}>
          <DialogHeader>
            <DialogTitle>{`Roll back Live to v${rollbackVersion ?? ""}?`}</DialogTitle>
            <DialogDescription>Draft and history are unchanged.</DialogDescription>
          </DialogHeader>
          <p className="muted" style={{ fontSize: 13 }}>
            New messages will use v{rollbackVersion ?? ""} after rollback. Existing chats stay intact and follow the
            active deployment on their next message; pinned chats keep their pinned version.
          </p>
          {rollbackError ? (
            <Notice tone="error" style={{ marginTop: 12 }}>
              {rollbackError}
            </Notice>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setRollbackVersion(null)}
              disabled={rollbackBusy}
            >
              Cancel
            </Button>
            <Button
              type="button"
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
                    setRollbackError(cleanDeploymentError(result.message));
                  }
                });
              }}
            >
              {rollbackBusy ? "Rolling back…" : "Roll back Live"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={destructiveAction !== null}
        onOpenChange={(next) => {
          if (next) return;
          if (destructiveBusy) return;
          setDestructiveAction(null);
          setDestructiveError(null);
        }}
      >
        <DialogContent showCloseButton={!destructiveBusy}>
          <DialogHeader>
            <DialogTitle>
              {destructiveAction === "delete" ? `Delete ${agent.name}?` : `Discard draft for ${agent.name}?`}
            </DialogTitle>
            <DialogDescription>
              {destructiveAction === "delete"
                ? "Permanently removes this draft-only agent."
                : "Restores the current Live version. Live is unchanged."}
            </DialogDescription>
          </DialogHeader>
          {destructiveError ? (
            <Notice tone="error" style={{ marginBottom: 12 }}>
              {destructiveError}
            </Notice>
          ) : null}
          <p className="muted" style={{ fontSize: 13 }}>
            {destructiveAction === "delete"
              ? "Cannot be undone."
              : `Replaces Draft v${agent.draftVersion}.`}
          </p>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={destructiveBusy}
              onClick={() => {
                setDestructiveAction(null);
                setDestructiveError(null);
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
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
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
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
  const [instructionsOpen, setInstructionsOpen] = useState(false);
  const [instructionsDraft, setInstructionsDraft] = useState(draft.instructions);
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
          error instanceof ApiError && error.status === 403 ? null : errorMessage(error),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [runtimeMode]);
  useEffect(() => {
    setAdvancedText(JSON.stringify(agent.rawConfig ?? {}, null, 2));
    setDelegationText(JSON.stringify({ delegates: agent.rawConfig?.delegates ?? [], handoffs: agent.rawConfig?.handoffs ?? [] }, null, 2));
  }, [agent.rawConfig, agent.draftVersion, agent.draftRevision]);
  return (
    <div className="stack">
      <div className="row-between">
        <div>
          <h2 className="card-title">Configuration</h2>
          <p className="card-subtitle">Autosaves to Draft v{agent.draftVersion}</p>
        </div>
        <div className="row wrap">
          {canEdit && (agent.status === "live_with_changes" || agent.liveVersion === null) ? (
            <Button type="button" size="sm" variant="outline" onClick={onDiscard}>
              Discard draft
            </Button>
          ) : null}
          {canEdit && agent.liveVersion === null ? (
            <Button type="button" size="sm" variant="destructive" onClick={onDelete}>
              Delete agent
            </Button>
          ) : null}
          {saveState === "saving" ? (
            <StatusPill status="saving" tone="neutral" label={<><Icon name="CircleDashed" size={11} /> Saving…</>} />
          ) : saveState === "saved" ? (
            <StatusPill status="saved" tone="success" label={<><Icon name="Check" size={11} /> Saved to draft</>} />
          ) : saveState === "error" ? (
            <StatusPill status="error" tone="danger" label="Not saved" />
          ) : (
            <StatusPill status="revision" tone="neutral" label={`Revision ${agent.draftRevision ?? 1}`} />
          )}
        </div>
      </div>
      <div className="section-grid">
        <Card className="card card-pad">
          <h3 className="card-title" style={{ marginBottom: 12 }}>Role and model</h3>
          <Field
            label="Instructions"
            htmlFor="agent-instructions"
            error={!draft.instructions.trim() ? "Instructions cannot be empty." : undefined}
          >
            <button
              id="agent-instructions"
              type="button"
              className="instructions-preview"
              aria-label="Edit instructions"
              disabled={!canEdit}
              onClick={() => {
                setInstructionsDraft(draft.instructions);
                setInstructionsOpen(true);
              }}
            >
              <span
                className={`instructions-preview-text${draft.instructions.trim() ? "" : " instructions-preview-empty"}`}
              >
                {draft.instructions.trim() || "No instructions yet. Click to add instructions."}
              </span>
              <span className="instructions-preview-action" aria-hidden="true">
                <Icon name="PenLine" size={12} /> Edit instructions
              </span>
            </button>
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
          />
          <Field
            label="Project group"
            htmlFor="agent-project-group"
            hint="Agents with deployment history cannot be moved."
            error={moveError ?? undefined}
          >
            <div className="row wrap">
              <Select
                value={projectChoice || "__none__"}
                onValueChange={(value) => {
                  setProjectChoice(value === "__none__" ? "" : value);
                  if (moveError) setMoveError(null);
                }}
                disabled={!canEdit || moving}
              >
                <SelectTrigger
                  id="agent-project-group"
                  className="select-input"
                  aria-label="Project group"
                  style={{ flex: "1 1 180px" }}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">No project (ungrouped)</SelectItem>
                  {projects.map((project) => (
                    <SelectItem key={project.id} value={project.id}>{project.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                type="button"
                size="sm"
                variant="outline"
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
            htmlFor="agent-memory-binding"
            hint={memoryBindingsError ?? undefined}
          >
            <div className="row wrap">
              <Select
                value={draft.memoryBindingId || "__none__"}
                onValueChange={(value) => onChange({ memoryBindingId: value === "__none__" ? "" : value })}
                disabled={!canEdit}
              >
                <SelectTrigger
                  id="agent-memory-binding"
                  className="select-input"
                  aria-label="Memory binding"
                  style={{ flex: "1 1 220px" }}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">No managed memory</SelectItem>
                  {draft.memoryBindingId && !memoryBindings.some((binding) => binding.id === draft.memoryBindingId) ? (
                    <SelectItem value={draft.memoryBindingId}>{draft.memoryBindingId} (current)</SelectItem>
                  ) : null}
                  {memoryBindings.map((binding) => (
                    <SelectItem key={binding.id} value={binding.id}>
                      {binding.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </Field>
          <FieldGroup label="Knowledge binding" style={{ marginTop: 12 }}>
            {knowledgeOptions.length === 0 ? (
              <div className="row wrap">
                <span className="muted" style={{ fontSize: 12.5 }}>No collections yet.</span>
                <Button type="button" size="sm" variant="outline" onClick={() => onNavigate("/knowledge")}>
                  Open Knowledge
                </Button>
              </div>
            ) : (
              knowledgeOptions.map((collection, index) => {
                const checkboxId = `agent-knowledge-${index}`;
                return (
                  <label key={collection.id} className="checkbox-row" htmlFor={checkboxId}>
                    <Checkbox
                      id={checkboxId}
                      checked={draft.knowledge.includes(collection.id)}
                      onCheckedChange={() => {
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
                );
              })
            )}
          </FieldGroup>
        </Card>
        <div className="stack">
          <Card className="card card-pad">
            <h3 className="card-title" style={{ marginBottom: 10 }}>Tools</h3>
            <ToolBindingPicker
              toolIds={draft.tools}
              builtinTools={draft.builtinTools}
              onChange={({ toolIds, builtinTools }) => onChange({ tools: toolIds, builtinTools })}
              disabled={!canEdit}
              runtimeMode={runtimeMode}
              onNavigate={onNavigate}
            />
          </Card>
        </div>
      </div>
      <Disclosure className="muted-box" summary="Advanced definition (JSON)">
        <p className="field-hint" style={{ margin: "8px 0" }}>
          Saves to Draft only.
        </p>
        <Textarea
          className="textarea-input"
          aria-label="Advanced agent definition JSON"
          style={{ fontFamily: "var(--kt-mono)", fontSize: 12, minHeight: 220 }}
          value={advancedText}
          onChange={(event) => {
            setAdvancedText(event.target.value);
            if (advancedError) setAdvancedError(null);
          }}
          disabled={!canEdit || advancedBusy}
          spellCheck={false}
        />
        {advancedError ? (
          <Notice tone="error" style={{ marginTop: 8 }}>
            {advancedError}
          </Notice>
        ) : null}
        <div className="row wrap" style={{ marginTop: 10 }}>
          <Button
            type="button"
            size="sm"
            variant="outline"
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
      </Disclosure>
      <Disclosure className="muted-box" summary="Delegation (delegates & handoffs)">
        <p className="field-hint" style={{ margin: "8px 0" }}>
          Saves to Draft only.
        </p>
        <Textarea
          className="textarea-input"
          aria-label="Delegation JSON"
          style={{ fontFamily: "var(--kt-mono)", fontSize: 12, minHeight: 150 }}
          value={delegationText}
          onChange={(event) => {
            setDelegationText(event.target.value);
            if (delegationError) setDelegationError(null);
          }}
          disabled={!canEdit || delegationBusy}
          spellCheck={false}
        />
        {delegationError ? (
          <Notice tone="error" style={{ marginTop: 8 }}>
            {delegationError}
          </Notice>
        ) : null}
        <div className="row wrap" style={{ marginTop: 10 }}>
          <Button
            type="button"
            size="sm"
            variant="outline"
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
      </Disclosure>

      <Dialog
        open={instructionsOpen}
        onOpenChange={(next) => {
          if (!next) setInstructionsOpen(false);
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Edit instructions</DialogTitle>
            <DialogDescription>
              Instructions for {agent.name}. Changes save to Draft v{agent.draftVersion}.
            </DialogDescription>
          </DialogHeader>
          <Field
            label="Instructions"
            htmlFor="agent-instructions-editor"
            error={!instructionsDraft.trim() ? "Instructions cannot be empty." : undefined}
          >
            <Textarea
              id="agent-instructions-editor"
              className="textarea-input instructions-editor-textarea"
              aria-label="Instructions"
              value={instructionsDraft}
              onChange={(event) => setInstructionsDraft(event.target.value)}
              disabled={!canEdit}
              rows={16}
            />
          </Field>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setInstructionsOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={!canEdit || !instructionsDraft.trim()}
              onClick={() => {
                if (!canEdit || !instructionsDraft.trim()) return;
                onChange({ instructions: instructionsDraft });
                setInstructionsOpen(false);
              }}
            >
              Save instructions
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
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
    <Card className="card card-pad">
      <div className="card-head">
        <div>
          <h2 className="card-title">Agent activity</h2>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onOpenActivity}>Open activity inspector</Button>
      </div>
      {runs.length === 0 ? (
        <div className="muted-box muted" style={{ fontSize: 12.5 }}>No runs recorded for this agent yet.</div>
      ) : (
        <div className="table-wrap">
          <Table>
            <TableHeader>
              <TableRow><TableHead>Run</TableHead><TableHead>Status</TableHead><TableHead>Started</TableHead><TableHead>Duration</TableHead><TableHead /></TableRow>
            </TableHeader>
            <TableBody>
              {runs.map((run) => (
                <TableRow key={run.id} className="clickable" onClick={() => onOpenRun(run.id)}>
                  <TableCell>
                    <div className="cell-title">{run.title}</div>
                    <div className="cell-sub mono">{run.id}</div>
                  </TableCell>
                  <TableCell>
                    <StatusPill
                      status={run.status}
                      tone={run.status === "failed" ? "danger" : "success"}
                      label={run.status}
                    />
                  </TableCell>
                  <TableCell>{run.startedAt}</TableCell>
                  <TableCell>{run.duration}</TableCell>
                  <TableCell style={{ textAlign: "right" }}><Icon name="ExternalLink" size={14} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </Card>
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
        <Table>
          <TableHeader>
            <TableRow><TableHead>Version</TableHead><TableHead>State</TableHead><TableHead>Created</TableHead><TableHead>Summary</TableHead><TableHead>Evidence</TableHead><TableHead /></TableRow>
          </TableHeader>
          <TableBody>
            {agent.versions.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6}>
                  <span className="muted" style={{ fontSize: 12.5 }}>No versions recorded for this agent yet.</span>
                </TableCell>
              </TableRow>
            ) : null}
            {agent.versions.map((version) => (
              <TableRow key={version.version}>
                <TableCell><span className="mono">v{version.version}</span></TableCell>
                <TableCell>
                  {version.status === "live" ? (
                    <StatusPill status="live" tone="success" label="Live" />
                  ) : version.status === "candidate" ? (
                    <StatusPill status="candidate" tone="warning" label="Candidate" />
                  ) : (
                    <StatusPill status="superseded" tone="neutral" label="Superseded" />
                  )}
                </TableCell>
                <TableCell>
                  <div>{version.createdAt}</div>
                  <div className="cell-sub">{version.createdBy}</div>
                </TableCell>
                <TableCell>{version.summary}</TableCell>
                <TableCell>
                  <StatusPill
                    status={version.evidence.includes("passed") && !version.evidence.includes("stale") ? "passed" : "unverified"}
                    tone={version.evidence.includes("passed") && !version.evidence.includes("stale") ? "success" : "neutral"}
                    label={version.evidence}
                  />
                </TableCell>
                <TableCell style={{ textAlign: "right" }}>
                  {version.status !== "live" &&
                  (runtimeMode === "fixture" || version.status === "superseded") &&
                  agent.liveVersion !== null ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!canEdit}
                      title={!canEdit ? "Deploy access is required to roll back" : undefined}
                      onClick={() => onRollback(version.version)}
                    >
                      <Icon name="RefreshCw" size={13} /> Roll back
                    </Button>
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

function cleanDeploymentError(message: string): string {
  return message.replace(/;\s*(?:live|traffic) is unchanged\.?$/i, "").trim();
}

function DeployDialog({
  agent,
  open,
  canDeploy,
  submitting,
  error,
  blockers,
  runtimeMode,
  draftSelection,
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
  draftSelection: { tools: readonly string[]; builtinTools: readonly string[] };
  onClose: () => void;
  onConfirm: () => void;
}) {
  const changes = agent.draftChanges.filter((change) => change !== "Draft created");
  const isDraftOnly = agent.liveVersion === null;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) return;
        onClose();
      }}
    >
      <DialogContent showCloseButton={!submitting}>
        <DialogHeader>
          <DialogTitle>
            {isDraftOnly ? `Deploy ${agent.name}` : `Review & deploy v${agent.draftVersion}`}
          </DialogTitle>
          <DialogDescription>
            {isDraftOnly
              ? "Creates the first Live version."
              : `Activates v${agent.draftVersion}. Live v${agent.liveVersion} remains for rollback.`}
          </DialogDescription>
        </DialogHeader>
        {agent.blocker ? (
          <Notice tone="error" style={{ marginBottom: 12 }}>
            <strong>Blocked:</strong> {agent.blocker}
          </Notice>
        ) : null}
        {error || blockers.length > 0 ? (
          <Notice tone="error" role="alert" style={{ marginBottom: 12 }}>
            <strong>Deploy blocked.</strong> Live is unchanged.
            {blockers.length > 0 ? (
              <ul className="plain-list" style={{ marginTop: 6 }}>
                {blockers.map((blocker, index) => (
                  <li key={`${blocker.code ?? "blocker"}-${index}`}>
                    <div>{blocker.message}</div>
                    {blocker.remedy ? (
                      <div className="cell-sub" style={{ marginTop: 2 }}>{blocker.remedy}</div>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
            {blockers.length === 0 && error ? (
              <div style={{ marginTop: 6 }}>{error}</div>
            ) : null}
          </Notice>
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
                <StatusPill
                  status="passed"
                  tone="success"
                  label={<><Icon name="CheckCircle2" size={12} /> 6 / 6 smoke tests passed</>}
                />
              ) : agent.lastTestRun ? (
                <StatusPill
                  status={agent.lastTestRun.status}
                  tone={agent.lastTestRun.status === "completed" ? "success" : "warning"}
                  label={<><Icon name="CheckCircle2" size={12} /> Last draft test: {agent.lastTestRun.status}</>}
                />
              ) : (
                <StatusPill status="untested" tone="neutral" label="No draft test recorded yet" />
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
                {isDraftOnly ? "Initial draft published as the first Live version" : "No configuration changes"}
              </li>
            )}
          </ul>
        </div>
        <AgentPublishReview
          agent={agent}
          open={open}
          draftSelection={draftSelection}
          runtimeMode={runtimeMode}
        />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>Cancel</Button>
          <Button type="button" onClick={onConfirm} disabled={!canDeploy || submitting}>
            <Icon name="Upload" size={15} />{" "}
            {submitting ? "Deploying…" : isDraftOnly ? "Publish Live v1" : `Deploy v${agent.draftVersion}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
