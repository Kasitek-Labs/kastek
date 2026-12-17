import * as React from "react";
import { useLocation } from "react-router";

import { resolveTimeZone } from "../lib/timezone";
import { isDemoLabMode } from "../lab-mode";
import { useDemoStore } from "../store/demo-store";
import { useMarketingStore } from "../marketing/marketing-store";
import {
  agentToTemplate,
  blankDraft,
  customTemplateToAgentDraft,
  defaultLimits,
  draftFromPrompt,
  draftFromTemplate,
  duplicateAgentDraft,
  newAgentId,
  newTriggerId,
  type AgentFactoryContext,
} from "./factory";
import { openAgentsScope } from "./persistence";
import {
  canManageAgent,
  knowledgeForKinds,
  knowledgeVisibility,
  limitCheck,
  normalizeGrants,
  ownerChangeError,
  scopePermissions,
  templateAndGrants,
  validateAgentConfig,
} from "./policy";
import {
  AGENT_ACTION_KEYS,
  CUSTOMER_SUPPORT_PROTOTYPE,
  defaultGrants,
  normalizeGrantLevel,
  templateById,
  workspaceTemplates,
} from "./templates";
import {
  cancelRun,
  expireRunApprovals,
  finalizeRun,
  findDuplicateRun,
  makeRunId,
  planRunForAgent,
} from "./run-engine";
import { monitorAlertTransition, monitorRecovered, type MonitorEvaluation } from "./monitors";
import { isAgentAutonomy } from "./tools";
import type {
  AgentActionKey,
  AgentActivityEvent,
  AgentActorRole,
  AgentChatMessage,
  AgentCreationPath,
  AgentEvidenceRef,
  AgentPermissionLevel,
  AgentRecord,
  AgentRun,
  AgentRunInput,
  AgentScopeInfo,
  AgentScopeKind,
  AgentStatus,
  AgentTemplate,
  AgentTrigger,
  AgentTriggerKind,
  AgentsState,
} from "./types";

const MAX_ACTIVITY = 500;
const MAX_RUNS = 300;
const MAX_CHATS = 400;

function activityId(at = Date.now(), suffix = Math.random().toString(36).slice(2, 8)) {
  return `activity_${at}_${suffix}`;
}

function pushActivity(
  draft: AgentsState,
  event: Omit<AgentActivityEvent, "id"> & { id?: string },
) {
  draft.activity.unshift({
    id: event.id ?? activityId(event.at),
    ...event,
  });
  if (draft.activity.length > MAX_ACTIVITY) draft.activity.length = MAX_ACTIVITY;
}

function scopeFromPath(pathname: string) {
  const match = pathname.match(/^\/agency\/clients\/([^/]+)/);
  return match ? decodeURIComponent(match[1]) : undefined;
}

function roleFromMembership(role: string | undefined, signedIn: boolean): AgentActorRole {
  if (!signedIn || !role) return "client";
  if (role === "reviewer") return "reviewer";
  if (role === "owner" || role === "admin") return "owner";
  return "editor";
}

function useAgentScope(): AgentScopeInfo {
  const { pathname } = useLocation();
  const demo = useDemoStore();
  const { session, account, activeOrg, activeMembership, sim } = demo;
  const agency = pathname === "/agency" || pathname.startsWith("/agency/");
  const clientId = agency ? scopeFromPath(pathname) : undefined;
  const clientRecord = clientId
    ? sim.clients.find((item) => item.id === clientId && item.workspaceId === activeOrg.id)
    : undefined;
  const product: "growth" | "agency" = agency ? "agency" : "growth";
  const signedIn = session.status === "signed-in" && Boolean(account);
  const actor = roleFromMembership(activeMembership?.role, signedIn);
  const kind: AgentScopeKind = agency
    ? clientId
      ? "agency_client"
      : "agency_portfolio"
    : activeOrg.kind === "personal"
      ? "personal"
      : "organization";
  const key = agency
    ? `kasitek-lab:agents:v1:agency:${activeOrg.id}:${clientId ? `client:${clientId}` : "portfolio"}`
    : `kasitek-lab:agents:v1:growth:${activeOrg.id}`;
  const timezone = resolveTimeZone(clientRecord?.timezone ?? activeOrg.timezone);
  const label =
    (kind === "agency_client" ? clientRecord?.name : undefined) ??
    activeOrg.name ??
    "Workspace";
  const isCurrentUserOwner = activeMembership?.role === "owner";
  const can = scopePermissions(actor, kind, isCurrentUserOwner);
  const accountName = account?.name ?? "Workspace owner";
  return React.useMemo(
    () => ({
      key,
      product,
      workspaceId: activeOrg.id,
      clientId,
      label,
      timezone,
      kind,
      actor,
      accountId: account?.id,
      accountName,
      canCreate: can.canCreate,
      canManage: can.canManage,
      canRun: can.canRun,
      canApprove: can.canApprove,
      isReviewer: can.isReviewer,
      isDemoLab: isDemoLabMode("demo"),
    }),
    [
      key,
      product,
      activeOrg.id,
      clientId,
      label,
      timezone,
      kind,
      actor,
      account?.id,
      accountName,
      can.canCreate,
      can.canManage,
      can.canRun,
      can.canApprove,
      can.isReviewer,
    ],
  );
}

type CommitResult = { ok: boolean; error?: string };

type AgentsStoreValue = {
  scope: AgentScopeInfo;
  state: AgentsState;
  agents: AgentRecord[];
  runs: AgentRun[];
  activity: AgentActivityEvent[];
  chats: AgentChatMessage[];
  customTemplates: AgentTemplate[];
  problem: string;
  generation: number;
  now: number;
  reload: () => void;
  resetScope: () => CommitResult;
  setLabControls: (patch: NonNullable<AgentsState["lab"]>) => CommitResult;
  activeTemplates: AgentTemplate[];
  createDraftFromTemplate: (templateId: string) => { ok: boolean; id?: string; error?: string };
  createBlankDraft: (options?: { name?: string; role?: string }) => { ok: boolean; id?: string; error?: string };
  createDraftFromPrompt: (
    prompt: string,
  ) => { ok: boolean; id?: string; inference?: ReturnType<typeof draftFromPrompt>["inference"]; error?: string };
  duplicateAgent: (id: string) => { ok: boolean; id?: string; error?: string };
  updateAgent: (
    id: string,
    patch: Partial<AgentRecord>,
    options?: {
      silent?: boolean;
      activateRevision?: boolean;
      invalidateApprovals?: boolean;
      activityLabel?: string;
      bumpRevision?: boolean;
    },
  ) => CommitResult & { previous?: AgentRecord };
  activateAgent: (id: string) => CommitResult & { errors: string[]; warnings: string[] };
  pauseAgent: (id: string) => CommitResult & { cancelledRuns: number; pendingApprovals: number };
  resumeAgent: (id: string) => CommitResult & { missedSchedules: number };
  archiveAgent: (id: string) => CommitResult & { cancelledRuns: number; pendingApprovals: number };
  deleteDraft: (id: string) => CommitResult;
  saveAgentAsTemplate: (id: string, name: string) => CommitResult & { templateId?: string };
  setKnowledgeEnabled: (id: string, sourceId: string, enabled: boolean) => CommitResult;
  setKnowledgeState: (
    id: string,
    sourceId: string,
    state: AgentRecord["knowledge"][number]["state"],
  ) => CommitResult;
  updateGrant: (id: string, action: AgentActionKey, level: AgentPermissionLevel) => CommitResult;
  addTrigger: (id: string, kind: AgentTriggerKind) => CommitResult;
  updateTrigger: (id: string, triggerId: string, patch: Partial<AgentTrigger>) => CommitResult;
  toggleTrigger: (id: string, triggerId: string) => CommitResult;
  removeTrigger: (id: string, triggerId: string) => CommitResult;
  addChatMessage: (message: AgentChatMessage) => CommitResult;
  cancelAgentWorkForSource: (
    sourceKind: NonNullable<AgentRun["sourceRef"]>["kind"],
    sourceId: string,
    reason: string,
  ) => CommitResult & { cancelledRuns: number; retainedOutputs: number };
  recordMonitorEvaluation: (
    agentId: string,
    triggerId: string,
    evaluation: MonitorEvaluation,
    options?: { campaignHref?: string },
  ) => CommitResult & { alerted: boolean; recovered: boolean };
  markTriggerRun: (agentId: string, triggerId: string, instant: number) => CommitResult;
  markTriggerEvent: (
    agentId: string,
    triggerId: string,
    eventId: string,
    instant: number,
  ) => CommitResult;
  setPrototypeRuntime: (
    agentId: string,
    patch: Partial<NonNullable<AgentRecord["prototype"]>>,
    options?: { handover?: boolean },
  ) => CommitResult;
  replayEvent: (eventPrefix: string) => CommitResult & { removed: number };
  createRun: (
    agentId: string,
    input: AgentRunInput,
    options?: { contextEvidence?: AgentEvidenceRef[] },
  ) => { ok: boolean; run?: AgentRun; duplicate?: boolean; error?: string };
  recordRun: (
    run: AgentRun,
    options?: { activity?: Array<Omit<AgentActivityEvent, "id"> & { id?: string }>; touchAgent?: boolean },
  ) => CommitResult;
  replaceRun: (
    run: AgentRun,
    options?: { activity?: Array<Omit<AgentActivityEvent, "id"> & { id?: string }>; touchAgent?: boolean },
  ) => CommitResult;
  appendActivity: (event: Omit<AgentActivityEvent, "id"> & { id?: string }) => CommitResult;
  factoryContext: AgentFactoryContext;
};

const AgentsStoreContext = React.createContext<AgentsStoreValue | null>(null);

function AgentsScopeProvider({
  scope,
  children,
}: {
  scope: AgentScopeInfo;
  children: React.ReactNode;
}) {
  const marketing = useMarketingStore();
  const now = marketing.now;
  const initial = React.useRef<ReturnType<typeof openAgentsScope> | null>(null);
  if (!initial.current) initial.current = openAgentsScope(scope.key);
  const [snapshot, setSnapshot] = React.useState(initial.current);
  const ref = React.useRef(snapshot);
  const [problem, setProblem] = React.useState(snapshot.problem);
  const [generation, setGeneration] = React.useState(0);

  React.useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.key === scope.key || event.key === null) {
        setProblem("Agent data changed in another tab. Reload before continuing.");
      }
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [scope.key]);

  const reload = React.useCallback(() => {
    const next = openAgentsScope(scope.key);
    ref.current = next;
    setSnapshot(next);
    setProblem(next.problem);
    setGeneration((value) => value + 1);
  }, [scope.key]);

  const commit = React.useCallback(
    (change: (draft: AgentsState) => void): CommitResult => {
      const current = ref.current;
      try {
        if (current.problem) throw new Error(current.problem);
        const rawNow = window.localStorage.getItem(scope.key);
        if (rawNow !== current.raw) {
          const message = "Another tab changed this workspace. Reload to continue.";
          setProblem(message);
          return { ok: false, error: message };
        }
        const draft = structuredClone(current.state);
        change(draft);
        if (draft.agents.length > 200) draft.agents.length = 200;
        if (draft.runs.length > MAX_RUNS) draft.runs.length = MAX_RUNS;
        if (draft.activity.length > MAX_ACTIVITY) draft.activity.length = MAX_ACTIVITY;
        if (draft.chats.length > MAX_CHATS) draft.chats.length = MAX_CHATS;
        draft.schema = 1;
        draft.revision = current.state.revision + 1;
        const raw = JSON.stringify(draft);
        window.localStorage.setItem(scope.key, raw);
        const next = { state: draft, raw: raw as string | null, problem: "" };
        ref.current = next;
        setSnapshot(next);
        setProblem("");
        return { ok: true };
      } catch (error) {
        const message =
          error instanceof DOMException
            ? "Agent storage is unavailable or full. Changes were not saved."
            : error instanceof Error
              ? error.message
              : "Could not save agent changes.";
        if (error instanceof DOMException) setProblem(message);
        return { ok: false, error: message };
      }
    },
    [scope.key],
  );

  const factoryContext = React.useMemo<AgentFactoryContext>(
    () => ({
      product: scope.product,
      workspaceId: scope.workspaceId,
      clientId: scope.clientId,
      workspaceLabel: scope.label,
      timezone: scope.timezone,
      scopeKind: scope.kind,
      ownerName: scope.accountName,
      ownerId: scope.accountId,
      actorName: scope.accountName,
    }),
    [scope],
  );

  const value = React.useMemo<AgentsStoreValue>(() => {
    const { state } = snapshot;
    const agentById = (draft: AgentsState, id: string) => draft.agents.find((agent) => agent.id === id);

    function createWith(
      builder: (existing: Set<string>) => { agent: AgentRecord; extra?: (draft: AgentsState) => void },
      activityLabel: string,
      kind: AgentActivityEvent["kind"] = "created",
    ): { ok: boolean; id?: string; error?: string } {
      let createdId: string | undefined;
      const result = commit((draft) => {
        if (!scope.canCreate || scope.isReviewer) {
          throw new Error("Only a workspace owner or admin can create agents here.");
        }
        if (draft.lab?.agentsDisabled) {
          throw new Error("Agents are unavailable in this lab condition. Use the manual workflow.");
        }
        const existing = new Set(draft.agents.map((agent) => agent.id));
        const { agent, extra } = builder(existing);
        extra?.(draft);
        draft.agents.unshift(agent);
        createdId = agent.id;
        pushActivity(draft, {
          id: activityId(now, `${agent.id}_created`),
          at: now,
          actor: scope.accountName,
          actorKind: "human",
          kind,
          label: activityLabel,
          detail: `${agent.name || "Draft"} · ${scope.label}`,
          agentId: agent.id,
          agentName: agent.name || "Draft",
          tone: "info",
          clientId: scope.clientId,
        });
      });
      return result.ok ? { ok: true, id: createdId } : { ok: false, error: result.error };
    }

    function createDraftFromTemplate(templateId: string) {
      const template = templateById(templateId, state.customTemplates);
      if (!template) return { ok: false, error: "Template is unavailable." };
      return createWith((existing) => {
        const id = newAgentId(existing, now);
        const agent =
          template.id === CUSTOMER_SUPPORT_PROTOTYPE.id || template.custom
            ? template.custom
              ? customTemplateToAgentDraft(template, factoryContext, { id, now })
              : draftFromTemplate(template, factoryContext, { id, now })
            : draftFromTemplate(template, factoryContext, { id, now });
        return { agent };
      }, `Started from template · ${template.name}`);
    }

    function createBlankDraft(options?: { name?: string; role?: string }) {
      return createWith((existing) => {
        const id = newAgentId(existing, now);
        return {
          agent: blankDraft(factoryContext, {
            id,
            now,
            name: options?.name,
            role: options?.role,
            creationPath: "blank",
          }),
        };
      }, "Created blank agent draft");
    }

    function createDraftFromPrompt(prompt: string) {
      let inference: ReturnType<typeof draftFromPrompt>["inference"] | undefined;
      const result = createWith((existing) => {
        const id = newAgentId(existing, now);
        const draft = draftFromPrompt(prompt, factoryContext, {
          id,
          now,
          customTemplates: state.customTemplates,
        });
        inference = draft.inference;
        return { agent: draft.agent };
      }, "Created agent draft from description");
      return { ...result, inference };
    }

    function duplicateAgent(id: string) {
      const source = state.agents.find((agent) => agent.id === id);
      if (!source) return { ok: false, error: "Agent no longer exists." };
      const result = createWith(
        (existing) => {
          const draftId = newAgentId(existing, now);
          return { agent: duplicateAgentDraft(source, factoryContext, { id: draftId, now }) };
        },
        `Duplicated ${source.name} into a draft`,
        "duplicated",
      );
      return result;
    }

    function updateAgent(
      id: string,
      patch: Partial<AgentRecord>,
      options?: {
        silent?: boolean;
        activateRevision?: boolean;
        invalidateApprovals?: boolean;
        activityLabel?: string;
        bumpRevision?: boolean;
      },
    ): CommitResult & { previous?: AgentRecord } {
      let previous: AgentRecord | undefined;
      const result = commit((draft) => {
        const agent = agentById(draft, id);
        if (!agent) throw new Error("Agent no longer exists.");
        if (!scope.canManage || scope.isReviewer) {
          throw new Error("You do not have permission to edit this agent.");
        }
        previous = structuredClone(agent);
        if (patch.ownerName !== undefined && patch.ownerName !== agent.ownerName) {
          const error = ownerChangeError(agent, patch.ownerName, draft.runs);
          if (error) throw new Error(error);
        }
        if (patch.autonomy !== undefined && !isAgentAutonomy(patch.autonomy)) {
          throw new Error("Choose a valid autonomy level.");
        }
        if (patch.grants) {
          const normalized = normalizeGrants(patch.grants);
          const hasAuto = normalized.some(
            (grant) =>
              grant.level === "auto" &&
              grant.action !== "read_workspace" &&
              grant.action !== "read_client_records" &&
              grant.action !== "read_conversations" &&
              grant.action !== "check_availability",
          );
          if (hasAuto) throw new Error("Automatic execution is not enabled for consequential actions.");
          patch = { ...patch, grants: normalized };
        }
        const configKeys: Array<keyof AgentRecord> = [
          "name",
          "role",
          "ownerName",
          "responsibilities",
          "instructions",
          "knowledge",
          "grants",
          "autonomy",
          "triggers",
          "limits",
          "templateId",
          "prototype",
        ];
        const touchesConfig = configKeys.some(
          (key) =>
            key in patch &&
            JSON.stringify(patch[key] ?? null) !== JSON.stringify(agent[key] ?? null),
        );
        const wasActive = agent.status === "active";
        Object.assign(agent, patch, {
          updatedAt: now,
          initials: agentInitialsSafe((patch.name ?? agent.name) || "AI"),
          tone: agentToneSafe((patch.name ?? agent.name) || agent.id),
        });
        if (touchesConfig && options?.bumpRevision !== false) {
          agent.configRevision = (agent.configRevision ?? 1) + 1;
          if (options?.activateRevision) agent.activeRevision = agent.configRevision;
        }
        if (wasActive && touchesConfig && options?.invalidateApprovals !== false) {
          for (const run of draft.runs) {
            if (run.agentId !== id) continue;
            const expired = expireRunApprovals(
              run,
              "Agent configuration changed. Review the latest setup and prepare the action again.",
              now,
            );
            if (expired !== run) Object.assign(run, expired);
          }
        }
        if (!options?.silent) {
          agent.lastActivityAt = now;
          pushActivity(draft, {
            id: activityId(now, `${agent.id}_updated`),
            at: now,
            actor: scope.accountName,
            actorKind: "human",
            kind: "updated",
            label: options?.activityLabel ?? `Updated ${agent.name || "draft"}`,
            detail: `${agent.name || "Draft"} · v${agent.configRevision}`,
            agentId: agent.id,
            agentName: agent.name || "Draft",
            tone: "neutral",
            clientId: scope.clientId,
          });
        }
      });
      return { ...result, previous };
    }

    function activateAgent(id: string): CommitResult & { errors: string[]; warnings: string[] } {
      const agent = state.agents.find((item) => item.id === id);
      if (!agent) return { ok: false, errors: ["Agent no longer exists."], warnings: [] };
      const validation = validateAgentConfig(agent, {
        customTemplates: state.customTemplates,
        scopeTimezone: scope.timezone,
      });
      if (!validation.valid) return { ok: false, errors: validation.errors, warnings: validation.warnings };
      const result = commit((draft) => {
        const row = agentById(draft, id);
        if (!row) throw new Error("Agent no longer exists.");
        if (!scope.canManage || scope.isReviewer) throw new Error("Only an owner or admin can activate agents.");
        row.status = "active";
        row.activeRevision = row.configRevision;
        row.activatedAt = now;
        row.pausedAt = undefined;
        row.updatedAt = now;
        row.lastActivityAt = now;
        row.triggers = row.triggers.map((trigger) => ({
          ...trigger,
          lastRunAt: trigger.kind === "schedule" ? now : trigger.lastRunAt,
          schedule:
            trigger.kind === "schedule" && trigger.schedule
              ? { ...trigger.schedule, timezone: scope.timezone }
              : trigger.schedule,
        }));
        pushActivity(draft, {
          id: activityId(now, `${row.id}_activated`),
          at: now,
          actor: scope.accountName,
          actorKind: "human",
          kind: "activated",
          label: `Activated ${row.name}`,
          detail: `Version ${row.configRevision} · ${scope.label}`,
          agentId: row.id,
          agentName: row.name,
          tone: "success",
          clientId: scope.clientId,
        });
      });
      return { ...result, errors: result.ok ? [] : [result.error ?? "Could not activate agent."], warnings: validation.warnings };
    }

    function pauseAgent(id: string) {
      let cancelledRuns = 0;
      let pendingApprovals = 0;
      const result = commit((draft) => {
        const agent = agentById(draft, id);
        if (!agent) throw new Error("Agent no longer exists.");
        if (!scope.canManage || scope.isReviewer) throw new Error("Only an owner or admin can pause agents.");
        if (agent.status !== "active") throw new Error("Only active agents can be paused.");
        agent.status = "paused";
        agent.pausedAt = now;
        agent.updatedAt = now;
        agent.lastActivityAt = now;
        for (const run of draft.runs) {
          if (run.agentId !== id) continue;
          if (run.status === "queued" || run.status === "running") {
            Object.assign(run, cancelRun(run, scope.accountName, "Agent paused · queued work was not started", now));
            cancelledRuns += 1;
          }
          pendingApprovals += run.actions.filter(
            (action) => action.status === "pending" && action.requiresApproval,
          ).length;
        }
        pushActivity(draft, {
          id: activityId(now, `${agent.id}_paused`),
          at: now,
          actor: scope.accountName,
          actorKind: "human",
          kind: "paused",
          label: `Paused ${agent.name}`,
          detail: `${cancelledRuns} queued run${cancelledRuns === 1 ? "" : "s"} cancelled · ${pendingApprovals} pending approval${pendingApprovals === 1 ? "" : "s"} retained`,
          agentId: agent.id,
          agentName: agent.name,
          tone: "warning",
          clientId: scope.clientId,
        });
      });
      return { ...result, cancelledRuns, pendingApprovals };
    }

    function resumeAgent(id: string) {
      let missedSchedules = 0;
      const result = commit((draft) => {
        const agent = agentById(draft, id);
        if (!agent) throw new Error("Agent no longer exists.");
        if (!scope.canManage || scope.isReviewer) throw new Error("Only an owner or admin can resume agents.");
        if (agent.status !== "paused") throw new Error("Only paused agents can be resumed.");
        const validation = validateAgentConfig(agent, {
          customTemplates: draft.customTemplates,
          scopeTimezone: scope.timezone,
        });
        if (!validation.valid) throw new Error(validation.errors[0]);
        missedSchedules = agent.triggers
          .filter((trigger) => trigger.enabled && trigger.kind === "schedule" && trigger.schedule)
          .length;
        agent.status = "active";
        agent.pausedAt = undefined;
        agent.activeRevision = agent.configRevision;
        agent.triggers = agent.triggers.map((trigger) => ({
          ...trigger,
          lastRunAt: trigger.kind === "schedule" ? now : trigger.lastRunAt,
        }));
        agent.updatedAt = now;
        agent.lastActivityAt = now;
        pushActivity(draft, {
          id: activityId(now, `${agent.id}_resumed`),
          at: now,
          actor: scope.accountName,
          actorKind: "human",
          kind: "resumed",
          label: `Resumed ${agent.name}`,
          detail: `${missedSchedules} missed schedule${missedSchedules === 1 ? "" : "s"} will not be replayed automatically`,
          agentId: agent.id,
          agentName: agent.name,
          tone: "info",
          clientId: scope.clientId,
        });
      });
      return { ...result, missedSchedules };
    }

    function archiveAgent(id: string) {
      let cancelledRuns = 0;
      let pendingApprovals = 0;
      const result = commit((draft) => {
        const agent = agentById(draft, id);
        if (!agent) throw new Error("Agent no longer exists.");
        if (!scope.canManage || scope.isReviewer) throw new Error("Only an owner or admin can archive agents.");
        if (agent.status === "archived") throw new Error("Agent is already archived.");
        agent.status = "archived";
        agent.archivedAt = now;
        agent.updatedAt = now;
        agent.lastActivityAt = now;
        for (const run of draft.runs) {
          if (run.agentId !== id) continue;
          if (run.status === "queued" || run.status === "running") {
            Object.assign(run, cancelRun(run, scope.accountName, "Agent archived", now));
            cancelledRuns += 1;
          }
          const expired = expireRunApprovals(run, "Agent archived. Action cancelled.", now);
          if (expired !== run) {
            Object.assign(run, expired);
            pendingApprovals += run.actions.filter((action) => action.status === "expired").length;
          }
        }
        pushActivity(draft, {
          id: activityId(now, `${agent.id}_archived`),
          at: now,
          actor: scope.accountName,
          actorKind: "human",
          kind: "archived",
          label: `Archived ${agent.name}`,
          detail: `${cancelledRuns} queued run${cancelledRuns === 1 ? "" : "s"} cancelled · ${agent.triggers.filter((trigger) => trigger.enabled).length} trigger${agent.triggers.filter((trigger) => trigger.enabled).length === 1 ? "" : "s"} stopped`,
          agentId: agent.id,
          agentName: agent.name,
          tone: "warning",
          clientId: scope.clientId,
        });
      });
      return { ...result, cancelledRuns, pendingApprovals };
    }

    function deleteDraft(id: string) {
      return commit((draft) => {
        const agent = agentById(draft, id);
        if (!agent) throw new Error("Agent no longer exists.");
        if (!scope.canManage || scope.isReviewer) throw new Error("You do not have permission to delete this draft.");
        if (agent.status !== "draft") throw new Error("Only drafts can be deleted.");
        draft.agents = draft.agents.filter((item) => item.id !== id);
        draft.chats = draft.chats.filter((message) => message.agentId !== id);
        pushActivity(draft, {
          at: now,
          actor: scope.accountName,
          actorKind: "human",
          kind: "updated",
          label: `Deleted draft · ${agent.name || "Untitled"}`,
          detail: "Draft removed before activation",
          tone: "neutral",
          clientId: scope.clientId,
        });
      });
    }

    function saveAgentAsTemplate(id: string, name: string) {
      const trimmed = name.trim();
      if (!trimmed) return { ok: false, error: "Enter a template name." };
      let templateId: string | undefined;
      const result = commit((draft) => {
        const agent = agentById(draft, id);
        if (!agent) throw new Error("Agent no longer exists.");
        if (!scope.canManage || scope.isReviewer) throw new Error("Only an owner or admin can save templates.");
        const template = agentToTemplate(agent, trimmed);
        templateId = template.id;
        draft.customTemplates.unshift(template);
        pushActivity(draft, {
          at: now,
          actor: scope.accountName,
          actorKind: "human",
          kind: "template_saved",
          label: `Saved template · ${trimmed}`,
          detail: `From ${agent.name}`,
          agentId: agent.id,
          agentName: agent.name,
          tone: "info",
          clientId: scope.clientId,
        });
      });
      return { ...result, templateId };
    }

    function setKnowledgeEnabled(id: string, sourceId: string, enabled: boolean) {
      const agent = state.agents.find((item) => item.id === id);
      if (!agent) return { ok: false, error: "Agent no longer exists." };
      const nextKnowledge = agent.knowledge.map((source) =>
        source.id === sourceId ? { ...source, enabled } : source,
      );
      return updateAgent(
        id,
        { knowledge: nextKnowledge },
        {
          silent: true,
          invalidateApprovals: true,
          activateRevision: true,
          activityLabel: `${enabled ? "Enabled" : "Disabled"} ${
            agent.knowledge.find((source) => source.id === sourceId)?.label ?? "knowledge source"
          }`,
        },
      );
    }

    function setKnowledgeState(
      id: string,
      sourceId: string,
      sourceState: AgentRecord["knowledge"][number]["state"],
    ) {
      const agent = state.agents.find((item) => item.id === id);
      if (!agent) return { ok: false, error: "Agent no longer exists." };
      const nextKnowledge = agent.knowledge.map((source) =>
        source.id === sourceId ? { ...source, state: sourceState } : source,
      );
      return updateAgent(
        id,
        { knowledge: nextKnowledge },
        {
          silent: true,
          invalidateApprovals: true,
          activateRevision: true,
          activityLabel: `Knowledge source state · ${sourceState}`,
        },
      );
    }

    function updateGrant(id: string, action: AgentActionKey, level: AgentPermissionLevel) {
      const agent = state.agents.find((item) => item.id === id);
      if (!agent) return { ok: false, error: "Agent no longer exists." };
      const normalized = normalizeGrantLevel(action, level);
      if (normalized !== level) {
        return { ok: false, error: "That permission level is not available for this action." };
      }
      const nextGrants = agent.grants.map((grant) =>
        grant.action === action ? { ...grant, level: normalized } : grant,
      );
      return updateAgent(
        id,
        { grants: normalizeGrants(nextGrants) },
        { activityLabel: `Changed access · ${action}`, activateRevision: true },
      );
    }

    function defaultTrigger(kind: AgentTriggerKind): AgentTrigger {
      return {
        id: newTriggerId(),
        kind,
        label:
          kind === "schedule"
            ? "Scheduled run"
            : kind === "event"
              ? "Event trigger"
              : kind === "condition"
                ? "Condition monitor"
                : kind === "assignment"
                  ? "Assignment"
                  : kind === "mention"
                    ? "Mention"
                    : "On request",
        enabled: true,
        schedule:
          kind === "schedule"
            ? {
                cadence: "weekly",
                weekday: 1,
                time: "09:00",
                timezone: scope.timezone,
                missedRunPolicy: "skip",
              }
            : undefined,
        event: kind === "event" ? "lead_created" : undefined,
        condition: kind === "condition" ? "campaign_cost_per_lead" : undefined,
        conditionConfig:
          kind === "condition"
            ? {
                metric: "cost_per_qualified_lead",
                thresholdMinor: 5000,
                period: "week",
                frequency: "daily",
                escalation: "Campaign owner",
              }
            : undefined,
      };
    }

    function addTrigger(id: string, kind: AgentTriggerKind) {
      const agent = state.agents.find((item) => item.id === id);
      if (!agent) return { ok: false, error: "Agent no longer exists." };
      if (agent.triggers.some((trigger) => trigger.kind === kind && kind === "on_request")) {
        return { ok: false, error: "On request is already enabled." };
      }
      return updateAgent(
        id,
        { triggers: [...agent.triggers, defaultTrigger(kind)] },
        { activityLabel: `Added trigger · ${kind}`, activateRevision: true },
      );
    }

    function updateTrigger(id: string, triggerId: string, patch: Partial<AgentTrigger>) {
      const agent = state.agents.find((item) => item.id === id);
      if (!agent) return { ok: false, error: "Agent no longer exists." };
      return updateAgent(
        id,
        {
          triggers: agent.triggers.map((trigger) =>
            trigger.id === triggerId
              ? {
                  ...trigger,
                  ...patch,
                  schedule:
                    (patch.schedule ?? trigger.schedule)
                      ? {
                          ...(patch.schedule ?? trigger.schedule)!,
                          timezone:
                            (patch.schedule ?? trigger.schedule)?.timezone || scope.timezone,
                        }
                      : undefined,
                }
              : trigger,
          ),
        },
        { activityLabel: "Updated trigger", activateRevision: true },
      );
    }

    function toggleTrigger(id: string, triggerId: string) {
      const agent = state.agents.find((item) => item.id === id);
      if (!agent) return { ok: false, error: "Agent no longer exists." };
      const target = agent.triggers.find((trigger) => trigger.id === triggerId);
      if (!target) return { ok: false, error: "Trigger no longer exists." };
      return updateTrigger(id, triggerId, { enabled: !target.enabled });
    }

    function removeTrigger(id: string, triggerId: string) {
      const agent = state.agents.find((item) => item.id === id);
      if (!agent) return { ok: false, error: "Agent no longer exists." };
      const remaining = agent.triggers.filter((trigger) => trigger.id !== triggerId);
      if (!remaining.some((trigger) => trigger.enabled)) {
        return { ok: false, error: "Keep at least one trigger enabled." };
      }
      return updateAgent(id, { triggers: remaining }, { activityLabel: "Removed trigger", activateRevision: true });
    }

    function cancelAgentWorkForSource(
      sourceKind: NonNullable<AgentRun["sourceRef"]>["kind"],
      sourceId: string,
      reason: string,
    ) {
      let cancelledRuns = 0;
      let retainedOutputs = 0;
      const result = commit((draft) => {
        for (const run of draft.runs) {
          if (run.sourceRef?.kind !== sourceKind || run.sourceRef.id !== sourceId) continue;
          retainedOutputs += run.outputs.length;
          if (["queued", "running", "awaiting_approval", "blocked"].includes(run.status)) {
            Object.assign(run, cancelRun(run, scope.accountName, reason, now));
            cancelledRuns += 1;
          }
        }
        if (cancelledRuns > 0) {
          pushActivity(draft, {
            id: activityId(now, `${sourceKind}_${sourceId}_reassigned`),
            at: now,
            actor: scope.accountName,
            actorKind: "human",
            kind: "handoff",
            label: `Cancelled ${cancelledRuns} future agent run${cancelledRuns === 1 ? "" : "s"}`,
            detail: reason,
            tone: "info",
            clientId: scope.clientId,
          });
        }
      });
      return { ...result, cancelledRuns, retainedOutputs };
    }

    function recordMonitorEvaluation(
      agentId: string,
      triggerId: string,
      evaluation: MonitorEvaluation,
      options?: { campaignHref?: string },
    ) {
      let alerted = false;
      let recovered = false;
      const result = commit((draft) => {
        const agent = agentById(draft, agentId);
        if (!agent) throw new Error("Agent no longer exists.");
        const trigger = agent.triggers.find((item) => item.id === triggerId);
        if (!trigger) throw new Error("Trigger no longer exists.");
        alerted = monitorAlertTransition(trigger, evaluation);
        recovered = monitorRecovered(trigger, evaluation);
        trigger.lastMonitorState = evaluation.status;
        trigger.lastMonitorAt = now;
        trigger.lastMonitorPeriod = evaluation.periodKey;
        if (alerted) {
          trigger.lastAlertAt = now;
          trigger.lastAlertPeriod = evaluation.periodKey;
          agent.lastActivityAt = now;
          pushActivity(draft, {
            id: activityId(now, `${agent.id}_${trigger.id}_alert`),
            at: now,
            actor: agent.name,
            actorKind: "agent",
            kind: "monitor_alert",
            label: `Threshold alert · ${trigger.label}`,
            detail: evaluation.reason,
            agentId: agent.id,
            agentName: agent.name,
            href: options?.campaignHref,
            tone: "warning",
            clientId: scope.clientId,
            costMinor: 5,
          });
        } else if (recovered) {
          agent.lastActivityAt = now;
          pushActivity(draft, {
            id: activityId(now, `${agent.id}_${trigger.id}_recovered`),
            at: now,
            actor: agent.name,
            actorKind: "agent",
            kind: "monitor_recovered",
            label: `Monitor recovered · ${trigger.label}`,
            detail: evaluation.reason,
            agentId: agent.id,
            agentName: agent.name,
            href: options?.campaignHref,
            tone: "success",
            clientId: scope.clientId,
          });
        }
      });
      return { ...result, alerted, recovered };
    }

    function markTriggerRun(agentId: string, triggerId: string, instant: number) {
      return commit((draft) => {
        const agent = agentById(draft, agentId);
        if (!agent) throw new Error("Agent no longer exists.");
        const trigger = agent.triggers.find((item) => item.id === triggerId);
        if (!trigger) throw new Error("Trigger no longer exists.");
        trigger.lastRunAt = instant;
        trigger.lastRunPeriod = new Date(instant).toISOString().slice(0, 10);
        agent.lastActivityAt = now;
        pushActivity(draft, {
          id: activityId(now, `${agent.id}_${trigger.id}_scheduled`),
          at: now,
          actor: agent.name,
          actorKind: "agent",
          kind: "scheduled_run",
          label: `Scheduled run · ${trigger.label}`,
          detail: `${agent.name} · ${new Date(instant).toISOString()}`,
          agentId: agent.id,
          agentName: agent.name,
          tone: "info",
          clientId: scope.clientId,
        });
      });
    }

    function markTriggerEvent(
      agentId: string,
      triggerId: string,
      eventId: string,
      instant: number,
    ) {
      return commit((draft) => {
        const agent = agentById(draft, agentId);
        if (!agent) throw new Error("Agent no longer exists.");
        const trigger = agent.triggers.find((item) => item.id === triggerId);
        if (!trigger) throw new Error("Trigger no longer exists.");
        trigger.dedupeKey = eventId;
        trigger.lastRunAt = instant;
        draft.processedEvents ??= {};
        draft.processedEvents[`${agentId}:${triggerId}:${eventId}`] = instant;
        const keys = Object.keys(draft.processedEvents);
        if (keys.length > 500) {
          const sorted = keys.sort(
            (left, right) =>
              (draft.processedEvents?.[left] ?? 0) - (draft.processedEvents?.[right] ?? 0),
          );
          for (const key of sorted.slice(0, keys.length - 500)) {
            delete draft.processedEvents[key];
          }
        }
        agent.lastActivityAt = instant;
      });
    }

    function setPrototypeRuntime(
      agentId: string,
      patch: Partial<NonNullable<AgentRecord["prototype"]>>,
      options?: { handover?: boolean },
    ) {
      return commit((draft) => {
        const agent = agentById(draft, agentId);
        if (!agent) throw new Error("Agent no longer exists.");
        if (!scope.canManage || scope.isReviewer) {
          throw new Error("Only an owner or admin can change prototype runtime.");
        }
        agent.prototype = {
          supportDays: [1, 2, 3, 4, 5],
          supportStart: "09:00",
          supportEnd: "17:00",
          timezone: scope.timezone,
          ...agent.prototype,
          ...patch,
        };
        agent.updatedAt = now;
        if (options?.handover) {
          agent.lastActivityAt = now;
          if (patch.handedOverAt) {
            for (const run of draft.runs) {
              if (run.agentId === agentId && ["queued", "running", "awaiting_approval", "blocked"].includes(run.status)) {
                Object.assign(run, cancelRun(run, scope.accountName, "Prototype handed over to a human", now));
              }
            }
            pushActivity(draft, {
              id: activityId(now, `${agent.id}_prototype_handover`),
              at: now,
              actor: scope.accountName,
              actorKind: "human",
              kind: "handoff",
              label: "Prototype conversation handed over to a human",
              detail: "Automated replies paused until an explicit restart.",
              agentId: agent.id,
              agentName: agent.name,
              tone: "info",
              clientId: scope.clientId,
            });
          } else {
            pushActivity(draft, {
              id: activityId(now, `${agent.id}_prototype_restart`),
              at: now,
              actor: scope.accountName,
              actorKind: "human",
              kind: "handoff",
              label: "Prototype test conversation restarted",
              detail: "Handover cleared; existing history retained.",
              agentId: agent.id,
              agentName: agent.name,
              tone: "neutral",
              clientId: scope.clientId,
            });
          }
        }
      });
    }

    function replayEvent(eventPrefix: string) {
      let removed = 0;
      const result = commit((draft) => {
        if (!draft.processedEvents) return;
        for (const key of Object.keys(draft.processedEvents)) {
          if (key.includes(eventPrefix)) {
            delete draft.processedEvents[key];
            removed += 1;
          }
        }
        for (const agent of draft.agents) {
          for (const trigger of agent.triggers) {
            if (trigger.dedupeKey?.includes(eventPrefix)) trigger.dedupeKey = undefined;
          }
        }
      });
      return { ...result, removed };
    }

    function createRun(
      agentId: string,
      input: AgentRunInput,
      options?: { contextEvidence?: AgentEvidenceRef[] },
    ) {
      let created: AgentRun | undefined;
      let duplicateRun: AgentRun | undefined;
      let failure: string | undefined;
      const result = commit((draft) => {
        const agent = agentById(draft, agentId);
        if (!agent) throw new Error("Agent no longer exists.");
        if (scope.kind === "agency_portfolio") {
          throw new Error("Open a client workspace to run agents.");
        }
        if (!scope.canRun && !scope.canManage) {
          throw new Error("You do not have permission to run this agent.");
        }
        if (draft.lab?.agentsDisabled) {
          throw new Error("Agents are unavailable in this lab condition. Continue with the manual workflow.");
        }
        const existing = findDuplicateRun(draft.runs, agentId, input.sourceEventId);
        if (existing) {
          duplicateRun = existing;
          return;
        }
        if (agent.status !== "active") {
          throw new Error(
            agent.status === "paused"
              ? "Agent is paused and cannot start new work. Resume it first."
              : agent.status === "draft"
                ? "Activate this draft before running work."
                : "Archived agents cannot start new work.",
          );
        }
        const limit = limitCheck(agent, draft.runs, now, scope.timezone, 40);
        if (!limit.allowed) {
          failure = limit.reason ?? "Agent is over its current limit.";
          pushActivity(draft, {
            id: activityId(now, `${agent.id}_limit`),
            at: now,
            actor: agent.name,
            actorKind: "agent",
            kind: "run_blocked",
            label: "Held over limit",
            detail: `${input.instruction.slice(0, 100)} · ${failure}`,
            agentId: agent.id,
            agentName: agent.name,
            tone: "warning",
            clientId: scope.clientId,
          });
          return;
        }
        const runId = makeRunId(new Set(draft.runs.map((run) => run.id)), now);
        const planned = planRunForAgent(
          agent,
          input,
          {
            key: scope.key,
            product: scope.product,
            workspaceId: scope.workspaceId,
            clientId: scope.clientId,
            label: scope.label,
            timezone: scope.timezone,
            kind: scope.kind,
          },
          {
            now,
            timezone: scope.timezone,
            workspaceLabel: scope.label,
            runId,
            requestedBy: scope.accountName,
            contextEvidence: options?.contextEvidence,
          },
        );
        const run = planned.run;
        created = run;
        draft.runs.unshift(run);
        agent.lastActivityAt = now;
        pushActivity(draft, {
          id: activityId(now, `${run.id}_started`),
          at: now,
          actor: scope.accountName,
          actorKind: "human",
          kind: "run_started",
          label: `${agent.name} started · ${run.title}`,
          detail: run.instruction.slice(0, 140),
          agentId: agent.id,
          agentName: agent.name,
          runId: run.id,
          href: run.sourceRef?.href,
          tone: "info",
          clientId: scope.clientId,
        });
        if (run.status === "awaiting_approval") {
          const pending = run.actions.filter(
            (action) => action.status === "pending" && action.requiresApproval,
          ).length;
          pushActivity(draft, {
            id: activityId(now, `${run.id}_approval_requested`),
            at: now,
            actor: agent.name,
            actorKind: "agent",
            kind: "approval_requested",
            label: `${agent.name} requested ${pending} approval${pending === 1 ? "" : "s"}`,
            detail: run.title,
            agentId: agent.id,
            agentName: agent.name,
            runId: run.id,
            href: run.sourceRef?.href,
            tone: "warning",
            clientId: scope.clientId,
          });
        } else if (run.status === "blocked") {
          pushActivity(draft, {
            id: activityId(now, `${run.id}_blocked`),
            at: now,
            actor: agent.name,
            actorKind: "agent",
            kind: "run_blocked",
            label: `${agent.name} blocked · ${run.title}`,
            detail: run.error ?? "Blocked",
            agentId: agent.id,
            agentName: agent.name,
            runId: run.id,
            tone: "warning",
            clientId: scope.clientId,
          });
        }
      });
      if (duplicateRun) return { ok: true, run: duplicateRun, duplicate: true };
      if (!result.ok) return { ok: false, error: result.error };
      if (failure) return { ok: false, error: failure };
      return { ok: true, run: created };
    }

    function addChatMessage(message: AgentChatMessage) {
      return commit((draft) => {
        if (!draft.agents.some((agent) => agent.id === message.agentId)) {
          throw new Error("Agent no longer exists.");
        }
        draft.chats.push(message);
        if (draft.chats.length > MAX_CHATS) draft.chats = draft.chats.slice(-MAX_CHATS);
      });
    }

    function recordRun(
      run: AgentRun,
      options?: { activity?: Array<Omit<AgentActivityEvent, "id"> & { id?: string }>; touchAgent?: boolean },
    ) {
      return commit((draft) => {
        if (draft.runs.some((item) => item.id === run.id)) {
          throw new Error("Run already exists.");
        }
        draft.runs.unshift(run);
        const agent = agentById(draft, run.agentId);
        if (agent && options?.touchAgent !== false) {
          agent.lastActivityAt = run.createdAt;
        }
        for (const event of options?.activity ?? []) pushActivity(draft, event);
        if (run.status === "awaiting_approval") {
          const pending = run.actions.filter(
            (action) => action.status === "pending" && action.requiresApproval,
          ).length;
          if (pending > 0) {
            pushActivity(draft, {
              id: activityId(now, `${run.id}_approval_requested`),
              at: now,
              actor: run.agentName,
              actorKind: "agent",
              kind: "approval_requested",
              label: `${run.agentName} requested ${pending} approval${pending === 1 ? "" : "s"}`,
              detail: run.title,
              agentId: run.agentId,
              agentName: run.agentName,
              runId: run.id,
              href: run.sourceRef?.href,
              tone: "warning",
              clientId: run.clientId,
            });
          }
        }
      });
    }

    function replaceRun(
      run: AgentRun,
      options?: { activity?: Array<Omit<AgentActivityEvent, "id"> & { id?: string }>; touchAgent?: boolean },
    ) {
      return commit((draft) => {
        const index = draft.runs.findIndex((item) => item.id === run.id);
        if (index < 0) throw new Error("Run no longer exists.");
        draft.runs[index] = run;
        const agent = agentById(draft, run.agentId);
        if (agent && options?.touchAgent !== false) agent.lastActivityAt = run.updatedAt;
        for (const event of options?.activity ?? []) pushActivity(draft, event);
        if (run.status === "handed_over" && agent) {
          agent.lastActivityAt = run.updatedAt;
        }
      });
    }

    function appendActivity(event: Omit<AgentActivityEvent, "id"> & { id?: string }) {
      return commit((draft) => {
        pushActivity(draft, event);
      });
    }

    function resetScope() {
      return commit((draft) => {
        const nextRevision = draft.revision;
        Object.assign(draft, {
          schema: 1 as const,
          revision: nextRevision,
          agents: [],
          runs: [],
          activity: [],
          chats: [],
          customTemplates: [],
          processedEvents: {},
          lab: undefined,
        });
      });
    }

    function setLabControls(patch: NonNullable<AgentsState["lab"]>) {
      if (!scope.isDemoLab) return { ok: false, error: "Lab controls are only available in Demo Lab." };
      return commit((draft) => {
        draft.lab = { ...draft.lab, ...patch };
      });
    }

    return {
      scope,
      state,
      agents: state.agents,
      runs: state.runs,
      activity: state.activity,
      chats: state.chats,
      customTemplates: state.customTemplates,
      activeTemplates: workspaceTemplates(state.customTemplates),
      problem,
      generation,
      now,
      reload,
      resetScope,
      setLabControls,
      createDraftFromTemplate,
      createBlankDraft,
      createDraftFromPrompt,
      duplicateAgent,
      updateAgent,
      activateAgent,
      pauseAgent,
      resumeAgent,
      archiveAgent,
      deleteDraft,
      saveAgentAsTemplate,
      setKnowledgeEnabled,
      setKnowledgeState,
      updateGrant,
      addTrigger,
      updateTrigger,
      toggleTrigger,
      removeTrigger,
      createRun,
      cancelAgentWorkForSource,
      recordMonitorEvaluation,
      markTriggerRun,
      markTriggerEvent,
      setPrototypeRuntime,
      replayEvent,
      addChatMessage,
      recordRun,
      replaceRun,
      appendActivity,
      factoryContext,
    };
  }, [scope, snapshot, problem, generation, now, commit, reload, factoryContext]);

  return <AgentsStoreContext.Provider value={value}>{children}</AgentsStoreContext.Provider>;
}

export function AgentsStoreProvider({ children }: { children: React.ReactNode }) {
  const scope = useAgentScope();
  return (
    <AgentsScopeProvider key={scope.key} scope={scope}>
      {children}
    </AgentsScopeProvider>
  );
}

export function useAgentsStore() {
  const value = React.useContext(AgentsStoreContext);
  if (!value) throw new Error("useAgentsStore must be used inside AgentsStoreProvider");
  return value;
}

function agentInitialsSafe(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "AI";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function agentToneSafe(name: string) {
  const tones = ["amber", "emerald", "slate", "rose", "violet"];
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return tones[Math.abs(hash) % tones.length];
}
