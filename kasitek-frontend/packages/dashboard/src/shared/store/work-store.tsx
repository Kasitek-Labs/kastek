import * as React from "react";
import { useLocation } from "react-router";

import {
  seedNotifications,
  seedTasks,
  seedWorkItems,
  type WorkNotification,
  type WorkTask,
} from "@/shared/data/work";
import { useMarketingStore } from "@/shared/marketing/marketing-store";
import { useAgentsStore } from "@/shared/agents/agents-store";
import { agentDetailPath, agentHubPath } from "@/shared/agents/routes";
import { pendingApprovals } from "@/shared/agents/selectors";
import { useDemoStore } from "@/shared/store/demo-store";
import {
  buildWorkCampaignGates,
  type WorkCampaignGate,
} from "@/shared/marketing/work-bridge-gates";
import { deriveMarketingNotifications } from "@/shared/marketing/work-bridge-notifications";
import {
  localizeWorkHref,
  resolveWorkRouteContext,
  type WorkRouteContext,
} from "@/shared/marketing/work-bridge-route";

type WorkStoreValue = {
  tasks: WorkTask[];
  notifications: WorkNotification[];
  workItems: typeof seedWorkItems;
  unreadCount: number;
  addTask: (input: {
    id?: string;
    title: string;
    dueKey: WorkTask["dueKey"];
    priority: WorkTask["priority"];
    linkedTo?: string;
    href?: string;
    assignee?: string;
    assigneeType?: "human" | "agent";
    agentId?: string;
    agentRunId?: string;
    requester?: string;
    progress?: number;
    deliverableHref?: string;
    reviewStatus?: WorkTask["reviewStatus"];
    createdBy?: WorkTask["createdBy"];
    dueLabel?: string;
  }) => WorkTask;
  updateTask: (id: string, patch: Partial<WorkTask>) => void;
  toggleTask: (id: string) => void;
  deleteTask: (id: string) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  campaignGates: WorkCampaignGate[];
  toggleCampaignGate: (id: string) => boolean;
  canEditCampaignGates: boolean;
  route: WorkRouteContext;
  scopeKey: string;
  storageKey: string;
};

type StoredWorkState = {
  version: 1;
  tasks: WorkTask[];
  readIds: string[];
};

type WorkState = StoredWorkState & {
  scopeKey: string;
  storageKey: string;
};

const WORK_STORAGE_VERSION = 1 as const;
const WORK_STORAGE_PREFIX = "kasitek-lab:work:v1:";

const WorkContext = React.createContext<WorkStoreValue | null>(null);

const dueLabels: Record<WorkTask["dueKey"], string> = {
  today: "Today",
  tomorrow: "Tomorrow",
  week: "This week",
  later: "Later",
};

function isWorkTask(value: unknown): value is WorkTask {
  if (!value || typeof value !== "object") return false;
  const task = value as Record<string, unknown>;
  return (
    typeof task.id === "string" &&
    typeof task.title === "string" &&
    typeof task.due === "string" &&
    ["today", "tomorrow", "week", "later"].includes(String(task.dueKey)) &&
    ["high", "normal", "low"].includes(String(task.priority)) &&
    typeof task.done === "boolean" &&
    ["you", "agent"].includes(String(task.createdBy)) &&
    (task.linkedTo === undefined || typeof task.linkedTo === "string") &&
    (task.href === undefined || typeof task.href === "string") &&
    (task.assignee === undefined || typeof task.assignee === "string") &&
    (task.assigneeType === undefined || ["human", "agent"].includes(String(task.assigneeType))) &&
    (task.agentId === undefined || typeof task.agentId === "string") &&
    (task.agentRunId === undefined || typeof task.agentRunId === "string") &&
    (task.requester === undefined || typeof task.requester === "string") &&
    (task.progress === undefined || typeof task.progress === "number") &&
    (task.deliverableHref === undefined || typeof task.deliverableHref === "string") &&
    (task.reviewStatus === undefined || typeof task.reviewStatus === "string") &&
    (task.sourceAgentRunId === undefined || typeof task.sourceAgentRunId === "string")
  );
}

function isStoredWorkState(value: unknown): value is StoredWorkState {
  if (!value || typeof value !== "object") return false;
  const state = value as Record<string, unknown>;
  return (
    state.version === WORK_STORAGE_VERSION &&
    Array.isArray(state.tasks) &&
    state.tasks.every(isWorkTask) &&
    Array.isArray(state.readIds) &&
    state.readIds.every((id) => typeof id === "string")
  );
}

function defaultWorkState(route: WorkRouteContext): StoredWorkState {
  return {
    version: WORK_STORAGE_VERSION,
    tasks: seedTasks.map((task) => ({
      ...task,
      href: task.href ? localizeWorkHref(task.href, route) : undefined,
    })),
    readIds: seedNotifications
      .filter((notification) => notification.read)
      .map((notification) => notification.id),
  };
}

function loadWorkState(
  storageKey: string,
  fallback: () => StoredWorkState,
): StoredWorkState {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw === null) return fallback();
    const parsed: unknown = JSON.parse(raw);
    if (!isStoredWorkState(parsed)) return fallback();
    return {
      version: WORK_STORAGE_VERSION,
      tasks: parsed.tasks,
      readIds: parsed.readIds,
    };
  } catch {
    return fallback();
  }
}

function saveWorkState(storageKey: string, state: StoredWorkState) {
  try {
    const payload: StoredWorkState = {
      version: WORK_STORAGE_VERSION,
      tasks: state.tasks,
      readIds: state.readIds,
    };
    window.localStorage.setItem(storageKey, JSON.stringify(payload));
  } catch {
    // Storage is blocked or full. Keep working from in-memory state.
  }
}

export function WorkStoreProvider({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation();
  const marketing = useMarketingStore();
  const agents = useAgentsStore();
  const demo = useDemoStore();
  const scopeKey = marketing.scopeKey || "kasitek-lab:marketing:growth:labs";
  const accountKey = demo.account?.id ?? "guest";
  const marketingState = marketing.state;
  const workspaceTimeZone = marketing.workspaceTimeZone || "Africa/Johannesburg";
  const storageKey = `${WORK_STORAGE_PREFIX}${scopeKey}:${accountKey}`;
  const route = React.useMemo(
    () => resolveWorkRouteContext(scopeKey, pathname),
    [scopeKey, pathname],
  );

  const [work, setWork] = React.useState<WorkState>(() => ({
    scopeKey,
    storageKey,
    ...loadWorkState(storageKey, () => defaultWorkState(route)),
  }));

  React.useEffect(() => {
    setWork((current) => {
      if (current.scopeKey === scopeKey && current.storageKey === storageKey) {
        return current;
      }
      return {
        scopeKey,
        storageKey,
        ...loadWorkState(storageKey, () => defaultWorkState(route)),
      };
    });
  }, [scopeKey, storageKey, route]);

  React.useEffect(() => {
    if (work.scopeKey !== scopeKey || work.storageKey !== storageKey) return;
    saveWorkState(storageKey, work);
  }, [work, scopeKey, storageKey]);

  const localizedSeedNotifications = React.useMemo<WorkNotification[]>(
    () =>
      seedNotifications.map((notification) => ({
        ...notification,
        href: localizeWorkHref(notification.href, route),
        source: "seed",
      })),
    [route],
  );

  const generatedNotifications = React.useMemo(
    () =>
      deriveMarketingNotifications({
        state: marketingState,
        route,
        workspaceTimeZone,
      }),
    [marketingState, route, workspaceTimeZone],
  );

  const generatedAgentNotifications = React.useMemo<WorkNotification[]>(() => {
    const list: WorkNotification[] = [];
    for (const { run, action } of pendingApprovals(
      agents.runs,
      agents.agents,
      agents.scope,
    )) {
      list.push({
        id: `agent_approval:${action.id}`,
        title: "Agent approval needed",
        description: `${run.agentName} · ${action.label} · ${run.title}`,
        time: "Needs review",
        href: `${agentDetailPath(agents.scope, run.agentId)}?tab=approvals`,
        tone: "warning",
        group: "Agents",
        read: false,
        source: "agent",
      });
    }
    const failures = [...agents.runs]
      .filter((run) => run.status === "failed" || run.status === "blocked")
      .sort((left, right) => right.updatedAt - left.updatedAt)
      .slice(0, 5);
    for (const run of failures) {
      list.push({
        id: `agent_run:${run.id}:${run.status}`,
        title: run.status === "failed" ? "Agent run failed" : "Agent run blocked",
        description: `${run.agentName} · ${run.title} · ${run.error ?? "Open the run for details."}`,
        time: "Open run",
        href: `${agentDetailPath(agents.scope, run.agentId)}?tab=activity&run=${encodeURIComponent(run.id)}`,
        tone: run.status === "failed" ? "danger" : "warning",
        group: "Agents",
        read: false,
        source: "agent",
      });
    }
    for (const agent of agents.agents) {
      if (agent.status !== "active") continue;
      for (const trigger of agent.triggers) {
        if (
          !trigger.enabled ||
          trigger.kind !== "condition" ||
          trigger.lastMonitorState !== "above_threshold" ||
          !trigger.lastAlertAt
        ) {
          continue;
        }
        const campaignId = trigger.conditionConfig?.campaignId;
        const campaignHref =
          campaignId &&
          (agents.scope.product === "agency" && agents.scope.clientId
            ? `/agency/clients/${agents.scope.clientId}/campaigns/${campaignId}`
            : agents.scope.product === "growth"
              ? `/growth/campaigns/${campaignId}`
              : undefined);
        list.push({
          id: `agent_monitor:${agent.id}:${trigger.id}:${trigger.lastAlertAt}`,
          title: "Campaign monitor alert",
          description: `${agent.name} · ${trigger.label} · threshold crossed once`,
          time: "Threshold crossed",
          href: campaignHref ?? `${agentDetailPath(agents.scope, agent.id)}?tab=overview`,
          tone: "danger",
          group: "Agents",
          read: false,
          source: "agent",
        });
      }
    }
    return list;
  }, [agents.runs, agents.agents, agents.scope]);

  const notifications = React.useMemo<WorkNotification[]>(() => {
    const readIds = new Set(work.readIds);
    const generated = [...generatedAgentNotifications, ...generatedNotifications].map(
      (notification) => ({
        ...notification,
        read: readIds.has(notification.id),
      }),
    );
    const seeds = localizedSeedNotifications.map((notification) => ({
      ...notification,
      read: notification.read || readIds.has(notification.id),
    }));
    return [...generated, ...seeds];
  }, [generatedAgentNotifications, generatedNotifications, localizedSeedNotifications, work.readIds]);

  const campaignGates = React.useMemo(
    () =>
      buildWorkCampaignGates({
        state: marketingState,
        route,
        workspaceTimeZone,
      }),
    [marketingState, route, workspaceTimeZone],
  );

  const canEditCampaignGates =
    marketing.actor === "owner" || marketing.actor === "editor";
  const toggleGate = marketing.toggleGate;

  const toggleCampaignGate = React.useCallback(
    (id: string) => {
      if (!marketingState.gates?.some((gate) => gate.id === id)) return false;
      try {
        return Boolean(toggleGate(id));
      } catch {
        return false;
      }
    },
    [marketingState.gates, toggleGate],
  );

  const value = React.useMemo<WorkStoreValue>(() => {
    return {
      tasks: work.tasks,
      notifications,
      workItems: seedWorkItems,
      unreadCount: notifications.filter((notification) => !notification.read).length,
      addTask: ({
        id,
        title,
        dueKey,
        priority,
        linkedTo,
        href,
        assignee,
        assigneeType,
        agentId,
        agentRunId,
        requester,
        progress,
        deliverableHref,
        reviewStatus,
        createdBy,
        dueLabel,
      }) => {
        const created: WorkTask = {
          id: id ?? `task_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          title,
          due: dueLabel ?? dueLabels[dueKey],
          dueKey,
          priority,
          linkedTo,
          href: href ? localizeWorkHref(href, route) : undefined,
          done: false,
          createdBy: createdBy ?? "you",
          assignee,
          assigneeType,
          agentId,
          agentRunId,
          requester,
          progress,
          deliverableHref,
          reviewStatus,
          createdAt: Date.now(),
        };
        setWork((current) => ({
          ...current,
          tasks: current.tasks.some((task) => task.id === created.id)
            ? current.tasks.map((task) =>
                task.id === created.id ? { ...task, ...created } : task,
              )
            : [created, ...current.tasks],
        }));
        return created;
      },
      updateTask: (id, patch) => {
        setWork((current) => ({
          ...current,
          tasks: current.tasks.map((task) =>
            task.id === id ? { ...task, ...patch, id: task.id } : task,
          ),
        }));
      },
      toggleTask: (id) => {
        setWork((current) => ({
          ...current,
          tasks: current.tasks.map((task) =>
            task.id === id ? { ...task, done: !task.done } : task,
          ),
        }));
      },
      deleteTask: (id) => {
        setWork((current) => ({
          ...current,
          tasks: current.tasks.filter((task) => task.id !== id),
        }));
      },
      markNotificationRead: (id) => {
        setWork((current) =>
          current.readIds.includes(id)
            ? current
            : { ...current, readIds: [...current.readIds, id] },
        );
      },
      markAllNotificationsRead: () => {
        const ids = notifications.map((notification) => notification.id);
        setWork((current) => {
          const next = new Set(current.readIds);
          for (const id of ids) next.add(id);
          return { ...current, readIds: [...next] };
        });
      },
      campaignGates,
      toggleCampaignGate,
      canEditCampaignGates,
      route,
      scopeKey,
      storageKey,
    };
  }, [
    work.tasks,
    notifications,
    campaignGates,
    toggleCampaignGate,
    canEditCampaignGates,
    route,
    scopeKey,
    storageKey,
  ]);

  return <WorkContext.Provider value={value}>{children}</WorkContext.Provider>;
}

export function useWorkStore() {
  const value = React.useContext(WorkContext);
  if (!value) {
    throw new Error("useWorkStore must be used inside WorkStoreProvider");
  }
  return value;
}
