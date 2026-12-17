import * as React from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Input } from "@kasitek-labs/ui/input";
import { Textarea } from "@kasitek-labs/ui/textarea";
import {
  LabPage,
  LabPageLayout,
  LabPill,
  LabStatStrip,
} from "@/shared/components/lab-page";
import { useDemoStore } from "@/shared/store/demo-store";
import { useMarketingStore } from "@/shared/marketing/marketing-store";
import { useWorkStore } from "@/shared/store/work-store";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronRight,
  Clock3,
  Copy,
  FileText,
  Info,
  MessageCircle,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "@/shared/icons";

import { useAgentController } from "./agent-controller";
import { useAgentsStore } from "./agents-store";
import {
  ActionStatusPill,
  AgentAvatar,
  AgentSectionHeader,
  AgentStatusPill,
  AiTeamPill,
  EvidenceList,
  RunOutputList,
  RunStatusPill,
} from "./components";
import { AgentTestDialog, buildPreviewForAgent } from "./agent-test-dialog";
import { ApprovalsPanel } from "./agent-approvals";
import {
  agentDetailPath,
  agentEditPath,
  agentHubPath,
  contentStudioPath,
} from "./routes";
import {
  AGENT_ACTION_GROUPS,
  AGENT_ACTION_KEYS,
  AGENT_ACTION_META,
  levelLabelFor,
  templateById,
} from "./templates";
import {
  describeTrigger,
  limitCheck,
  summarizeAccess,
  usageSummary,
  validateAgentConfig,
} from "./policy";
import { AGENT_AUTONOMY_OPTIONS, autonomyFor } from "./tools";
import {
  AGENT_CONDITION_LABELS,
  AGENT_EVENT_LABELS,
  describeTriggerKind,
} from "./run-engine";
import {
  agentRuns,
  formatSimulatedCost,
  latestRun,
  pendingApprovals,
  runDurationLabel,
} from "./selectors";
import {
  PROTOTYPE_SCENARIOS,
  missingPrototypeSources,
  prototypeSendGate,
  prototypeSupportState,
  runPrototypeScenario,
  type PrototypeScenarioResult,
} from "./prototype";
import type { AgentKnowledgeSource, AgentRecord, AgentRun, AgentRunAction } from "./types";

type DetailTab =
  | "overview"
  | "chat"
  | "tasks"
  | "activity"
  | "knowledge"
  | "settings"
  | "approvals";

const ALL_TABS: Array<{ id: DetailTab; label: string; manageOnly?: boolean }> = [
  { id: "overview", label: "Overview" },
  { id: "chat", label: "Chat" },
  { id: "tasks", label: "Tasks" },
  { id: "activity", label: "Activity" },
  { id: "approvals", label: "Approvals" },
  { id: "knowledge", label: "Knowledge" },
  { id: "settings", label: "Settings", manageOnly: true },
];

const fieldClass =
  "h-9 min-w-0 w-full rounded-md border bg-background px-2.5 text-xs text-foreground outline-none focus-visible:border-ring disabled:opacity-50";

function formatDateTime(at: number | undefined) {
  if (!at) return "—";
  return new Intl.DateTimeFormat("en-ZA", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(at);
}

function formatRelative(at: number | undefined, now: number) {
  if (!at) return "No activity yet";
  const diff = Math.max(0, now - at);
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.round(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.round(diff / 3_600_000)}h ago`;
  return `${Math.round(diff / 86_400_000)}d ago`;
}

function sourceHref(scope: ReturnType<typeof useAgentsStore>["scope"], kind: string, id?: string) {
  if (kind === "campaign" && id) {
    return scope.product === "agency" && scope.clientId
      ? `/agency/clients/${scope.clientId}/campaigns/${id}`
      : scope.product === "growth"
        ? `/growth/campaigns/${id}`
        : undefined;
  }
  if (kind === "contact" && id && scope.product === "growth") {
    return `/growth/contacts?contact=${encodeURIComponent(id)}`;
  }
  if (kind === "conversation" && scope.product === "growth") return "/growth/inbox";
  if (kind === "content" && id) {
    return `${contentStudioPath(scope)}?edit=${encodeURIComponent(id)}`;
  }
  if (kind === "booking" && id && scope.product === "growth") {
    return `/growth/bookings?booking=${encodeURIComponent(id)}`;
  }
  return undefined;
}

function ActionCard({
  run,
  action,
  canRetry,
  onRetry,
}: {
  run: AgentRun;
  action: AgentRunAction;
  canRetry: boolean;
  onRetry: () => void;
}) {
  return (
    <div className="agent-action-block" data-action-status={action.status}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <strong className="text-xs text-foreground">{action.label}</strong>
          <p className="mt-0.5 text-[11px] text-muted-foreground">{action.detail}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <LabPill tone="neutral">{levelLabelFor(action.kind, action.grantLevel)}</LabPill>
          <ActionStatusPill status={action.status} />
          {action.requiresApproval ? <LabPill tone="warning">Approval</LabPill> : null}
        </div>
      </div>
      {action.blockReason ? (
        <p className="rounded border border-[color-mix(in_srgb,#c2902f_35%,var(--lab-line))] bg-[color-mix(in_srgb,#c2902f_8%,transparent)] px-2 py-1.5 text-[11px]">
          {action.blockReason}
        </p>
      ) : null}
      {action.resultSummary ? (
        <p className="text-[11px] text-muted-foreground">{action.resultSummary}</p>
      ) : null}
      {action.decidedBy ? (
        <p className="text-[11px] text-muted-foreground">
          {action.status === "rejected" || action.status === "changes_requested" ? "Reviewed" : "Decided"} by{" "}
          {action.decidedBy} · {formatDateTime(action.decidedAt)}
          {action.feedback ? ` · ${action.feedback}` : ""}
        </p>
      ) : null}
      {action.effectRef ? (
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          {action.effectRef.href ? (
            <Link to={action.effectRef.href} className="font-medium text-primary hover:underline">
              Open {action.effectRef.type} · {action.effectRef.label ?? action.effectRef.id} →
            </Link>
          ) : (
            <span className="text-muted-foreground">
              {action.effectRef.type}: {action.effectRef.label ?? action.effectRef.id}
            </span>
          )}
        </div>
      ) : null}
      {canRetry && action.status === "failed" ? (
        <Button size="sm" variant="outline" onClick={onRetry}>
          <RotateCcw className="size-3.5" />
          Retry failed action
        </Button>
      ) : null}
      {action.payload?.drafts?.length ? (
        <ul className="agent-mini-list">
          {action.payload.drafts.map((draft) => (
            <li key={draft.title}>
              {draft.title} · {draft.channelLabel} · due {draft.scheduledDate}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function RunDetail({
  run,
  onRetry,
  canRetry,
}: {
  run: AgentRun;
  onRetry: (runId: string, actionId: string) => void;
  canRetry: boolean;
}) {
  return (
    <article className="lab-glass-card space-y-3" data-run-id={run.id} aria-label={`Run · ${run.title}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-foreground">{run.title}</h3>
            <RunStatusPill status={run.status} />
            <LabPill tone="neutral">{describeTriggerKind(run.trigger)}</LabPill>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">{run.instruction}</p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {run.agentName} v{run.agentVersion} · requested by {run.requester} · owner {run.owner} ·{" "}
            {formatDateTime(run.createdAt)}
            {run.finishedAt ? ` → ${formatDateTime(run.finishedAt)} (${runDurationLabel(run)})` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <LabPill tone="neutral">{formatSimulatedCost(run.costMinor)} simulated</LabPill>
          <LabPill tone="neutral">{run.usageUnits} usage units</LabPill>
          {run.status === "handed_over" ? <LabPill tone="info">Human takeover</LabPill> : null}
        </div>
      </div>
      {(run.outcome || run.error) && (
        <p className="rounded-lg border border-[var(--lab-line)] bg-secondary/25 px-3 py-2 text-xs text-foreground">
          {run.error ?? run.outcome}
          {run.reviewNote ? <span className="mt-1 block text-muted-foreground">{run.reviewNote}</span> : null}
        </p>
      )}
      {run.sourceRef?.href ? (
        <Link to={run.sourceRef.href} className="text-xs font-medium text-primary hover:underline">
          Linked {run.sourceRef.kind} · {run.sourceRef.label ?? run.sourceRef.id} →
        </Link>
      ) : null}
      <div className="agent-detail-grid">
        <section className="space-y-2">
          <h4 className="text-xs font-semibold text-foreground">Evidence</h4>
          <EvidenceList evidence={run.evidence} />
        </section>
        <section className="space-y-2">
          <h4 className="text-xs font-semibold text-foreground">Actions</h4>
          {run.actions.length ? (
            <div className="grid gap-2">
              {run.actions.map((action) => (
                <ActionCard
                  key={action.id}
                  run={run}
                  action={action}
                  canRetry={canRetry}
                  onRetry={() => onRetry(run.id, action.id)}
                />
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">No business actions were proposed.</p>
          )}
        </section>
      </div>
      {run.outputs.length ? (
        <section className="space-y-2">
          <h4 className="text-xs font-semibold text-foreground">Outputs</h4>
          <RunOutputList outputs={run.outputs} />
        </section>
      ) : null}
      {run.restrictionNotes.length ? (
        <section className="space-y-1">
          <h4 className="text-xs font-semibold text-foreground">Restrictions &amp; escalation</h4>
          <ul className="agent-mini-list">
            {run.restrictionNotes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
          {run.escalation ? <p className="text-[11px] text-muted-foreground">{run.escalation}</p> : null}
        </section>
      ) : null}
    </article>
  );
}

function KnowledgeStatePill({ state }: { state: AgentKnowledgeSource["state"] }) {
  return (
    <LabPill
      tone={
        state === "connected" ? "success" : state === "revoked" ? "danger" : "warning"
      }
    >
      {state}
    </LabPill>
  );
}

export function AgentDetailPage() {
  const store = useAgentsStore();
  const controller = useAgentController();
  const marketing = useMarketingStore();
  const work = useWorkStore();
  const demo = useDemoStore();
  const navigate = useNavigate();
  const { agentId } = useParams();
  const [params, setParams] = useSearchParams();
  const { confirm, prompt } = useConfirmationDialog();
  const agent = store.agents.find((item) => item.id === agentId);
  const [testOpen, setTestOpen] = React.useState(false);
  const [chatText, setChatText] = React.useState("");
  const [chatContext, setChatContext] = React.useState("none");
  const [assignOpen, setAssignOpen] = React.useState(false);
  const [assignTitle, setAssignTitle] = React.useState("");
  const [assignDue, setAssignDue] = React.useState<"today" | "tomorrow" | "week" | "later">("today");
  const [assignPriority, setAssignPriority] = React.useState<"high" | "normal" | "low">("normal");
  const [assignError, setAssignError] = React.useState("");
  const [knowledgePreview, setKnowledgePreview] = React.useState<string | null>(null);
  const [testPrototypeInput, setTestPrototypeInput] = React.useState("");
  const [prototypeScenario, setPrototypeScenario] =
    React.useState<PrototypeScenarioResult | null>(null);

  const reviewer = store.scope.isReviewer;
  const rawTab = params.get("tab");
  const availableTabs = reviewer
    ? [{ id: "approvals" as const, label: "Reviews" }]
    : ALL_TABS.filter((item) => !item.manageOnly || store.scope.canManage);
  const tab: DetailTab = availableTabs.some((item) => item.id === rawTab)
    ? (rawTab as DetailTab)
    : "overview";
  const focusRunId = params.get("run");

  function setTab(next: DetailTab) {
    const nextParams = new URLSearchParams(params);
    if (next === "overview") nextParams.delete("tab");
    else nextParams.set("tab", next);
    nextParams.delete("run");
    setParams(nextParams);
  }

  if (!agent) {
    return (
      <LabPageLayout>
        <LabPage
          title="Agent unavailable"
          description="This agent does not exist in the selected workspace or may have been removed."
          backHref={agentHubPath(store.scope)}
          backLabel="Agents"
        />
      </LabPageLayout>
    );
  }

  if (reviewer) {
    return (
      <LabPageLayout>
        <LabPage
          title="Agent reviews"
          description={`Shared client-safe review items for ${store.scope.label}.`}
          backHref={agentHubPath(store.scope)}
          backLabel="Reviews"
        >
          <ApprovalsPanel agentId={agent.id} />
        </LabPage>
      </LabPageLayout>
    );
  }

  const current = agent;
  const template = templateById(current.templateId, store.customTemplates);
  const runs = agentRuns(store.runs, current.id);
  const latest = runs[0];
  const pending = pendingApprovals([...runs], store.agents, store.scope);
  const usage = usageSummary(store.runs, agent.id, store.now, store.scope.timezone);
  const limits = limitCheck(agent, store.runs, store.now, store.scope.timezone);
  const access = summarizeAccess(agent.grants, autonomyFor(agent));
  const validation = validateAgentConfig(agent, {
    customTemplates: store.customTemplates,
    scopeTimezone: store.scope.timezone,
  });
  const enabledKnowledge = agent.knowledge.filter((source) => source.enabled);
  const activeTriggers = agent.triggers.filter((trigger) => trigger.enabled);
  const assignedTasks = work.tasks.filter((task) => task.agentId === agent.id);
  const canRun = store.scope.canRun && agent.status === "active";
  const agentsUnavailable = Boolean(store.state.lab?.agentsDisabled);
  const chatMessages = store.chats.filter((message) => message.agentId === agent.id);
  const prototypeSupport = template?.customerFacing
    ? prototypeSupportState(agent, store.now, store.scope.timezone)
    : null;
  const prototypeMissing = template?.customerFacing ? missingPrototypeSources(agent) : [];
  const prototypeHandedOver = Boolean(agent.prototype?.handedOverAt);
  const prototypeGate = template?.customerFacing
    ? prototypeSendGate(agent, store.now, store.scope.timezone)
    : null;
  const taskHref =
    store.scope.product === "growth" ? "/growth/tasks" : `${agentDetailPath(store.scope, agent.id)}?tab=tasks`;

  async function duplicateAgent() {
    const result = store.duplicateAgent(current.id);
    if (!result.ok || !result.id) {
      toast.error(result.error ?? "Could not duplicate the agent.");
      return;
    }
    toast.success("Draft copy created without prior activity or grants.");
    navigate(`${agentEditPath(store.scope, result.id)}?step=identity&new=1`);
  }

  async function pauseAgent() {
    const active = runs.filter((run) => ["queued", "running"].includes(run.status)).length;
    const confirmed = await confirm({
      title: `Pause ${current.name || "agent"}?`,
      description: `Pausing stops new work. ${active} queued run${active === 1 ? "" : "s"} will be cancelled; ${pending.length} pending approval${pending.length === 1 ? "" : "s"} stay visible but cannot execute while paused; ${activeTriggers.length} enabled trigger${activeTriggers.length === 1 ? "" : "s"} stop firing. Completed outputs stay available.`,
      confirmLabel: "Pause agent",
    });
    if (!confirmed) return;
    const result = store.pauseAgent(current.id);
    if (!result.ok) {
      toast.error(result.error ?? "Could not pause the agent.");
      return;
    }
    toast.success("Agent paused. Queued work was cancelled; history retained.");
  }

  async function resumeAgent() {
    const enabledSchedules = current.triggers.filter(
      (trigger) => trigger.enabled && trigger.kind === "schedule",
    );
    const confirmed = await confirm({
      title: `Resume ${current.name || "agent"}?`,
      description: `Missed schedules are not replayed automatically. ${enabledSchedules.length ? `${enabledSchedules.length} schedule${enabledSchedules.length === 1 ? "" : "s"} resume at the next future slot: ${enabledSchedules.map((trigger) => describeTrigger(trigger, store.scope.timezone, store.now)).join(" · ")}.` : "No recurring schedule is enabled."}`,
      confirmLabel: "Resume agent",
    });
    if (!confirmed) return;
    const result = store.resumeAgent(current.id);
    if (!result.ok) {
      toast.error(result.error ?? "Could not resume the agent.");
      return;
    }
    toast.success("Agent resumed. Missed work was not replayed.");
  }

  async function archiveAgent() {
    const confirmed = await confirm({
      title: `Archive ${current.name || "agent"}?`,
      description: `${activeTriggers.length} enabled trigger${activeTriggers.length === 1 ? "" : "s"} stop firing. Queued runs are cancelled and pending approvals expire. Outputs and activity are retained. Active obligations should be reassigned before archiving an owner.`,
      confirmLabel: "Archive agent",
      variant: "destructive",
    });
    if (!confirmed) return;
    const result = store.archiveAgent(current.id);
    if (!result.ok) {
      toast.error(result.error ?? "Could not archive the agent.");
      return;
    }
    toast.success("Agent archived. History retained.");
  }

  async function saveTemplate() {
    const name = await prompt({
      title: "Save reusable template",
      label: "Template name",
      defaultValue: `${current.name || "Agent"} template`,
      confirmLabel: "Save template",
    });
    if (name === null) return;
    const result = store.saveAgentAsTemplate(current.id, name);
    if (!result.ok) {
      toast.error(result.error ?? "Could not save the template.");
      return;
    }
    toast.success("Workspace template saved. Existing agents are unchanged.");
  }

  function buildContext() {
    const campaign = chatContext.startsWith("campaign:")
      ? marketing.campaigns.find((item) => item.id === chatContext.slice(9))
      : undefined;
    if (campaign) {
      return {
        input: {
          context: { campaignId: campaign.id, workspaceName: store.scope.label },
          sourceRef: {
            kind: "campaign" as const,
            id: campaign.id,
            label: campaign.name,
            href: sourceHref(store.scope, "campaign", campaign.id),
          },
        },
      };
    }
    const contact = chatContext.startsWith("contact:")
      ? marketing.state.contacts.find((item) => item.id === chatContext.slice(8))
      : undefined;
    if (contact) {
      return {
        input: {
          context: { contactId: contact.id, workspaceName: store.scope.label },
          sourceRef: {
            kind: "contact" as const,
            id: contact.id,
            label: contact.name,
            href: sourceHref(store.scope, "contact", contact.id),
          },
        },
      };
    }
    const conversation = chatContext.startsWith("conversation:")
      ? demo.state.conversations.find((item) => item.id === chatContext.slice(13))
      : undefined;
    if (conversation) {
      return {
        input: {
          context: { conversationId: conversation.id, workspaceName: store.scope.label },
          sourceRef: {
            kind: "conversation" as const,
            id: conversation.id,
            label: conversation.customerName,
            href: sourceHref(store.scope, "conversation", conversation.id),
          },
        },
      };
    }
    return { input: { context: { workspaceName: store.scope.label } } };
  }

  function sendChat() {
    if (!chatText.trim()) return;
    if (!canRun) {
      toast.error(
        current.status === "draft"
          ? "Activate this draft before running work."
          : current.status === "paused"
            ? "Resume the agent before sending a request."
            : "This agent cannot run right now.",
      );
      return;
    }
    if (template?.customerFacing) {
      if (!current.prototype?.channelActiveAt) {
        toast.error("Test channel is inactive. Test and explicitly activate it in setup first.");
        return;
      }
      const gate = prototypeSendGate(current, store.now, store.scope.timezone);
      if (!gate.allowed) {
        const messageText = chatText.trim();
        const baseAt = store.now;
        store.addChatMessage({
          id: `chat_${baseAt}_${Math.random().toString(36).slice(2, 8)}`,
          agentId: current.id,
          role: "user",
          text: messageText,
          at: baseAt,
        });
        if (gate.kind === "out_of_hours" || gate.kind === "missing_source") {
          const task = work.addTask({
            title:
              gate.kind === "out_of_hours"
                ? `Out-of-hours enquiry · ${current.name}`
                : `Missing source enquiry · ${current.name}`,
            dueKey: "today",
            priority: "high",
            linkedTo: current.name,
            assignee: store.scope.accountName,
            assigneeType: "human",
            requester: current.name,
            agentId: current.id,
            createdBy: "agent",
          });
          store.addChatMessage({
            id: `chat_${baseAt}_${Math.random().toString(36).slice(2, 8)}`,
            agentId: current.id,
            role: "agent",
            text: `${gate.reason} Escalated to ${gate.escalation} as task “${task.title}”.`,
            at: baseAt,
            status: "blocked",
          });
          toast.warning(gate.reason ?? "Escalated to a human.");
        } else {
          store.addChatMessage({
            id: `chat_${baseAt}_${Math.random().toString(36).slice(2, 8)}`,
            agentId: current.id,
            role: "agent",
            text: gate.reason ?? "This conversation was handed over to a human.",
            at: baseAt,
            status: "blocked",
          });
          toast.info(gate.reason ?? "Conversation handed over to a human.");
        }
        setChatText("");
        setPrototypeScenario(
          runPrototypeScenario(
            gate.kind === "out_of_hours"
              ? "out_of_hours"
              : gate.kind === "missing_source"
                ? "missing_source"
                : "handover",
            {
              agent: current,
              now: store.now,
              capacity: marketing.state.capacity,
              timezone: store.scope.timezone,
            },
          ),
        );
        return;
      }
    }
    const selected = buildContext().input;
    const result = controller.chatWithAgent(
      current.id,
      chatText.trim(),
      selected.context,
      selected.sourceRef,
    );
    if (!result.ok) {
      toast.error(result.error ?? "Could not run the agent.");
      return;
    }
    setChatText("");
    if (result.duplicate) toast.info("That source event was already handled.");
    else if (result.run?.status === "awaiting_approval") toast.info("Work prepared · waiting for approval.");
    else if (result.run?.status === "blocked") toast.warning(result.run.error ?? "Run blocked.");
    else toast.success("Agent finished.");
  }

  function showPrototypeScenario(id: (typeof PROTOTYPE_SCENARIOS)[number]["id"]) {
    setPrototypeScenario(
      runPrototypeScenario(id, {
        agent: current,
        now: store.now,
        capacity: marketing.state.capacity,
        timezone: store.scope.timezone,
      }),
    );
  }

  async function handoverPrototype() {
    const confirmed = await confirm({
      title: "Hand over prototype conversation?",
      description:
        "Pending prototype actions are cancelled and automated replies stay paused until an explicit restart. Existing history is retained.",
      confirmLabel: "Hand over",
    });
    if (!confirmed) return;
    const result = store.setPrototypeRuntime(
      current.id,
      { handedOverAt: store.now },
      { handover: true },
    );
    if (!result.ok) {
      toast.error(result.error ?? "Could not hand over the conversation.");
      return;
    }
    const updatedAgent = {
      ...current,
      prototype: {
        supportDays: current.prototype?.supportDays ?? [1, 2, 3, 4, 5],
        supportStart: current.prototype?.supportStart ?? "09:00",
        supportEnd: current.prototype?.supportEnd ?? "17:00",
        timezone: current.prototype?.timezone ?? store.scope.timezone,
        ...current.prototype,
        handedOverAt: store.now,
      },
    };
    setPrototypeScenario(
      runPrototypeScenario("handover", {
        agent: updatedAgent,
        now: store.now,
        capacity: marketing.state.capacity,
        timezone: store.scope.timezone,
      }),
    );
    toast.success("Conversation handed over. Automated replies are paused.");
  }

  async function restartPrototype() {
    const confirmed = await confirm({
      title: "Restart simulated test conversation?",
      description:
        "Clears the handover for this prototype so test questions can run again. Existing history is retained.",
      confirmLabel: "Restart conversation",
    });
    if (!confirmed) return;
    const result = store.setPrototypeRuntime(
      current.id,
      { handedOverAt: undefined },
      { handover: true },
    );
    if (!result.ok) {
      toast.error(result.error ?? "Could not restart the test conversation.");
      return;
    }
    const updatedAgent = {
      ...current,
      prototype: {
        supportDays: current.prototype?.supportDays ?? [1, 2, 3, 4, 5],
        supportStart: current.prototype?.supportStart ?? "09:00",
        supportEnd: current.prototype?.supportEnd ?? "17:00",
        timezone: current.prototype?.timezone ?? store.scope.timezone,
        ...current.prototype,
        handedOverAt: undefined,
      },
    };
    setPrototypeScenario(
      runPrototypeScenario("out_of_hours", {
        agent: updatedAgent,
        now: store.now,
        capacity: marketing.state.capacity,
        timezone: store.scope.timezone,
      }),
    );
    toast.success("Test conversation restarted.");
  }

  function submitAssignTask() {
    if (!assignTitle.trim()) {
      setAssignError("Give the task a title.");
      return;
    }
    const created = work.addTask({
      title: assignTitle.trim(),
      dueKey: assignDue,
      priority: assignPriority,
      assignee: current.name || "Agent",
      assigneeType: "agent",
      agentId: current.id,
      requester: store.scope.accountName,
      createdBy: "you",
    });
    const result = controller.requestRun(current.id, {
      instruction: `Complete the assigned task: ${assignTitle.trim()}`,
      trigger: "assignment",
      sourceEventId: `task:${created.id}:assign:${current.id}`,
      sourceRef: {
        kind: "task",
        id: created.id,
        label: created.title,
        href: taskHref,
      },
      context: { taskId: created.id, workspaceName: store.scope.label },
    });
    if (!result.ok) {
      toast.warning(result.error ?? "Task assigned, but the agent could not start.");
    } else {
      toast.success("Task assigned to agent.");
    }
    setAssignOpen(false);
    setAssignTitle("");
    setAssignError("");
    setTab("tasks");
  }

  const agentIdForRunLink = (runId: string) => {
    const next = new URLSearchParams(params);
    next.set("tab", "activity");
    next.set("run", runId);
    return `${agentDetailPath(store.scope, current.id)}?${next.toString()}`;
  };

  return (
    <LabPageLayout>
      <LabPage
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            <AgentAvatar name={agent.name} initials={agent.initials} tone={agent.tone} size="lg" />
            <span className="min-w-0">
              <span className="flex flex-wrap items-center gap-2">
                {agent.name || "Untitled agent"}
                <AiTeamPill />
                <AgentStatusPill status={agent.status} />
                {agent.status === "active" &&
                (agent.activeRevision ?? agent.configRevision) < agent.configRevision ? (
                  <LabPill tone="warning">Revision pending confirmation</LabPill>
                ) : null}
              </span>
              <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                {agent.role || "Role not set"} · Owner {agent.ownerName} · v
                {agent.activeRevision ?? agent.configRevision}
                {template ? ` · ${template.name}` : ""}
              </span>
            </span>
          </span>
        }
        description={`${store.scope.label} · ${
          agent.status === "draft"
            ? "Draft · activate after testing"
            : agent.status === "paused"
              ? "Paused · no new work starts"
              : agent.status === "archived"
                ? "Archived · history retained"
                : "Active teammate"
        }`}
        backHref={agentHubPath(store.scope)}
        backLabel="Agents"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {agent.status === "active" ? (
              <Button size="sm" variant="outline" onClick={() => setTab("chat")}>
                <Sparkles className="size-3.5" />
                Ask
              </Button>
            ) : null}
            <Button size="sm" variant="outline" onClick={() => setTestOpen(true)}>
              <Play className="size-3.5" />
              Test
            </Button>
            {store.scope.canManage ? (
              <>
                <Button size="sm" variant="outline" asChild>
                  <Link to={`${agentEditPath(store.scope, agent.id)}?step=identity`}>
                    Edit configuration
                  </Link>
                </Button>
                {agent.status === "active" ? (
                  <Button size="sm" variant="outline" onClick={() => void pauseAgent()}>
                    <Pause className="size-3.5" />
                    Pause
                  </Button>
                ) : agent.status === "paused" ? (
                  <Button size="sm" variant="outline" onClick={() => void resumeAgent()}>
                    <Play className="size-3.5" />
                    Resume
                  </Button>
                ) : agent.status === "draft" ? (
                  <Button size="sm" asChild>
                    <Link to={`${agentEditPath(store.scope, agent.id)}?step=test&new=1`}>
                      Test &amp; activate
                    </Link>
                  </Button>
                ) : null}
              </>
            ) : null}
          </div>
        }
        toolbar={
          <div className="lab-tabs" role="tablist" aria-label="Agent sections" style={{ borderBottom: 0, padding: 0 }}>
            {availableTabs.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                className={`lab-tab${tab === item.id ? " is-active" : ""}`}
                onClick={() => setTab(item.id)}
              >
                {item.label}
                {item.id === "approvals" && pending.length > 0 ? (
                  <span className="agent-tab-count">{pending.length}</span>
                ) : null}
              </button>
            ))}
          </div>
        }
        summary={
          <LabStatStrip
            items={[
              { label: "Pending approvals", value: pending.length, hint: "Needs human decision" },
              {
                label: "Runs this period",
                value: usage.runsThisPeriod,
                hint: `${usage.completedRuns} completed · ${usage.failedRuns} failed`,
              },
              {
                label: "Simulated usage",
                value: formatSimulatedCost(usage.costThisPeriodMinor),
                hint: `Limits ${usage.runsToday}/${agent.limits.dailyRunLimit} daily`,
              },
              {
                label: "Knowledge",
                value: enabledKnowledge.length,
                hint: `${enabledKnowledge.filter((item) => item.state === "connected").length} connected`,
              },
            ]}
          />
        }
      >
        {store.problem ? (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs"
          >
            <span>{store.problem}</span>
            <Button size="sm" variant="outline" onClick={store.reload}>
              Reload agents
            </Button>
          </div>
        ) : null}

        {agentsUnavailable ? (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[color-mix(in_srgb,#c2902f_40%,var(--lab-line))] bg-[color-mix(in_srgb,#c2902f_8%,transparent)] p-3 text-xs">
            <span className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              Agent functionality is unavailable in this lab condition. Continue with normal tasks,
              content editing, campaigns and Inbox replies; nothing is lost.
            </span>
            <Button size="sm" variant="outline" asChild>
              <Link to={contentStudioPath(store.scope)}>Open Content Studio</Link>
            </Button>
          </div>
        ) : null}

        {tab === "overview" ? (
          <div className="lab-section-stack">
            {agent.status === "draft" ? (
              <div className="lab-glass-card flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-muted-foreground">
                  This agent is still a draft. Test it and activate to start accepting work.
                </span>
                {store.scope.canManage ? (
                  <Button size="sm" asChild>
                    <Link to={`${agentEditPath(store.scope, agent.id)}?step=test&new=1`}>
                      Continue setup
                    </Link>
                  </Button>
                ) : null}
              </div>
            ) : null}
            {agent.status === "paused" ? (
              <div className="lab-glass-card flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-muted-foreground">
                  Paused. New work will not start. Pending approvals stay visible but cannot
                  execute while paused.
                </span>
                {store.scope.canManage ? (
                  <Button size="sm" variant="outline" onClick={() => void resumeAgent()}>
                    Resume
                  </Button>
                ) : null}
              </div>
            ) : null}
            {template?.customerFacing ? (
              <div className="lab-glass-card flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <strong className="flex items-center gap-1.5 text-foreground">
                    <ShieldCheck className="size-3.5" /> Customer-facing prototype
                  </strong>
                  <p className="mt-1 text-muted-foreground">
                    Test channel:{" "}
                    <strong className="text-foreground">
                      {agent.prototype?.channelActiveAt
                        ? "Active (simulated)"
                        : agent.prototype?.channelTestedAt
                          ? "Tested · inactive"
                          : "Inactive · not tested"}
                    </strong>
                    {" · "}
                    {prototypeSupport
                      ? `${prototypeSupport.scheduleLabel} · ${prototypeSupport.open ? "Open now" : "Closed now"}`
                      : "Hours not set"}
                    {" · "}
                    {prototypeHandedOver ? "Handed over to human" : "No handover"}
                    {" · No real connection or publication."}
                  </p>
                  {prototypeMissing.length ? (
                    <p className="mt-1 text-[11px] text-destructive">
                      Missing required sources:{" "}
                      {prototypeMissing
                        .map(
                          (kind) =>
                            agent.knowledge.find((source) => source.kind === kind)?.label ?? kind,
                        )
                        .join(", ")}
                    </p>
                  ) : null}
                </div>
                {store.scope.canManage ? (
                  <Button size="sm" variant="outline" asChild>
                    <Link to={`${agentEditPath(store.scope, agent.id)}?step=test`}>
                      Configure test channel
                    </Link>
                  </Button>
                ) : null}
              </div>
            ) : null}

            <div className="agent-detail-grid">
              <section className="lab-glass-card space-y-3">
                <AgentSectionHeader
                  title="Responsibilities"
                  detail={`${agent.responsibilities.length} configured`}
                />
                {agent.responsibilities.filter(Boolean).length ? (
                  <ul className="agent-mini-list">
                    {agent.responsibilities.filter(Boolean).map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-muted-foreground">No responsibilities yet.</p>
                )}
                {agent.instructions ? (
                  <div className="rounded-lg border border-[var(--lab-line)] p-2.5 text-xs">
                    <strong className="block text-foreground">Instructions</strong>
                    <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{agent.instructions}</p>
                  </div>
                ) : null}
              </section>

              <section className="lab-glass-card space-y-3">
                <AgentSectionHeader
                  title="Limits & blockers"
                  detail={limits.allowed ? "Within current limits" : limits.reason}
                />
                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">Daily runs</span>
                    <strong className="text-foreground">
                      {usage.runsToday} / {agent.limits.dailyRunLimit}
                    </strong>
                  </div>
                  <div className="agent-progress">
                    <span
                      style={{
                        width: `${Math.min(100, (usage.runsToday / Math.max(1, agent.limits.dailyRunLimit)) * 100)}%`,
                      }}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">Monthly simulated ceiling</span>
                    <strong className="text-foreground">
                      {formatSimulatedCost(usage.costThisPeriodMinor)} /{" "}
                      {agent.limits.monthlyCostCeilingMinor > 0
                        ? formatSimulatedCost(agent.limits.monthlyCostCeilingMinor)
                        : "No ceiling"}
                    </strong>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Stop after {agent.limits.stopAfterFailures} consecutive failure
                    {agent.limits.stopAfterFailures === 1 ? "" : "s"} · no real charges.
                  </p>
                </div>
                {validation.errors.length ? (
                  <ul className="agent-mini-list text-destructive">
                    {validation.errors.map((error) => (
                      <li key={error}>{error}</li>
                    ))}
                  </ul>
                ) : null}
                {validation.warnings.length ? (
                  <ul className="agent-mini-list text-muted-foreground">
                    {validation.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                ) : null}
                <div className="rounded-lg border border-[var(--lab-line)] p-2.5 text-xs">
                  <strong className="block text-foreground">Access summary</strong>
                  <p className="mt-1 text-muted-foreground">{access.approvalSentence}</p>
                  <p className="mt-1 text-muted-foreground">
                    Can draft: {access.allowed.length} · approval-gated: {access.approvalRequired.length} · suggestion only:{" "}
                    {access.suggestionOnly.length} · denied: {access.denied.length}
                  </p>
                </div>
              </section>
            </div>

            <div className="agent-detail-grid">
              <section className="lab-glass-card space-y-3">
                <AgentSectionHeader
                  title="Current jobs"
                  detail="Queued, running and awaiting approval"
                  action={
                    runs.length ? (
                      <Button size="sm" variant="ghost" onClick={() => setTab("activity")}>
                        All activity
                      </Button>
                    ) : null
                  }
                />
                {runs.filter((run) => ["queued", "running", "awaiting_approval", "blocked"].includes(run.status)).length ? (
                  <div className="divide-y">
                    {runs
                      .filter((run) => ["queued", "running", "awaiting_approval", "blocked"].includes(run.status))
                      .slice(0, 5)
                      .map((run) => (
                        <Link
                          key={run.id}
                          to={agentIdForRunLink(run.id)}
                          className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs hover:underline"
                        >
                          <span className="min-w-0">
                            <strong className="block text-foreground">{run.title}</strong>
                            <span className="text-muted-foreground">
                              {run.outcome ?? run.summary ?? run.instruction}
                            </span>
                          </span>
                          <span className="flex items-center gap-1.5">
                            <RunStatusPill status={run.status} />
                            <ChevronRight className="size-3.5 text-muted-foreground" />
                          </span>
                        </Link>
                      ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">No active jobs right now.</p>
                )}
                {activeTriggers.length ? (
                  <div className="space-y-1.5 border-t pt-3">
                    <strong className="text-xs text-foreground">Next scheduled or watched work</strong>
                    <ul className="agent-mini-list">
                      {activeTriggers.map((trigger) => (
                        <li key={trigger.id}>{describeTrigger(trigger, store.scope.timezone, store.now)}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </section>

              <section className="lab-glass-card space-y-3">
                <AgentSectionHeader
                  title="Recent outcomes"
                  detail="Latest completed, failed or approved work"
                  action={
                    latest ? (
                      <Button size="sm" variant="ghost" asChild>
                        <Link to={agentIdForRunLink(latest.id)}>Open latest run</Link>
                      </Button>
                    ) : null
                  }
                />
                {runs.length ? (
                  <div className="divide-y">
                    {runs.slice(0, 5).map((run) => (
                      <div key={run.id} className="py-2.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <strong className="text-foreground">{run.title}</strong>
                          <RunStatusPill status={run.status} />
                        </div>
                        <p className="mt-1 text-muted-foreground">{run.outcome ?? run.summary ?? run.instruction}</p>
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          {formatRelative(run.createdAt, store.now)} ·{" "}
                          {run.costMinor ? `${formatSimulatedCost(run.costMinor)} simulated` : "no simulated cost"}
                          {run.status === "awaiting_approval"
                            ? ` · ${run.actions.filter((action) => action.status === "pending" && action.requiresApproval).length} pending`
                            : ""}
                        </p>
                        <RunOutputList outputs={run.outputs.slice(0, 2)} />
                        <Link
                          to={agentIdForRunLink(run.id)}
                          className="mt-1 inline-block font-medium text-primary hover:underline"
                        >
                          Inspect run →
                        </Link>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    No runs yet. Ask the agent in Chat or assign it a task.
                  </p>
                )}
              </section>
            </div>

            {activeTriggers.some((trigger) => trigger.kind === "condition") ? (
              <section className="lab-glass-card space-y-2">
                <AgentSectionHeader
                  title="Campaign monitors"
                  detail="Thresholds create alerts and tasks; no budget or spend is changed."
                />
                <div className="divide-y text-xs">
                  {activeTriggers
                    .filter((trigger) => trigger.kind === "condition")
                    .map((trigger) => (
                      <div key={trigger.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                        <span>
                          <strong className="text-foreground">{trigger.label}</strong>
                          <span className="block text-muted-foreground">
                            {trigger.condition
                              ? AGENT_CONDITION_LABELS[trigger.condition as keyof typeof AGENT_CONDITION_LABELS]
                              : describeTriggerKind("condition")}{" "}
                            · threshold R
                            {((trigger.conditionConfig?.thresholdMinor ?? 5000) / 100).toFixed(2)} ·{" "}
                            {trigger.conditionConfig?.frequency ?? "daily"} check ·{" "}
                            {trigger.conditionConfig?.period ?? "week"} period · escalate to{" "}
                            {trigger.conditionConfig?.escalation ?? "Campaign owner"}
                          </span>
                        </span>
                        <LabPill tone="info">Monitoring</LabPill>
                      </div>
                    ))}
                </div>
              </section>
            ) : null}
          </div>
        ) : null}

        {tab === "chat" ? (
          <div className="lab-section-stack">
            {store.state.lab?.agentsDisabled ? (
              <div className="lab-glass-card text-xs text-muted-foreground">
                Chat is blocked while agent functionality is unavailable in Lab mode. You can still
                finish this work manually in Tasks, Content Studio and Inbox.
              </div>
            ) : agent.status !== "active" ? (
              <div className="lab-glass-card flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  {agent.status === "draft"
                    ? "This agent is a draft. Activate it to accept requests."
                    : agent.status === "paused"
                      ? "Agent is paused. Resume it to accept new requests."
                      : "Archived agents cannot accept new work."}
                </span>
                {store.scope.canManage && agent.status !== "archived" ? (
                  <Button size="sm" asChild>
                    <Link
                      to={
                        agent.status === "draft"
                          ? `${agentEditPath(store.scope, agent.id)}?step=test&new=1`
                          : `${agentDetailPath(store.scope, agent.id)}?tab=overview`
                      }
                    >
                      {agent.status === "draft" ? "Test & activate" : "Back to overview"}
                    </Link>
                  </Button>
                ) : null}
              </div>
            ) : null}

            <div className="lab-glass-card space-y-3">
              <AgentSectionHeader
                title="Chat"
                detail={
                  template?.customerFacing
                    ? `Simulated test channel · ${agent.prototype?.channelActiveAt ? "active" : "inactive · test only"}. Replies and bookings need explicit confirmation.`
                    : "Requests use selected context and enabled knowledge. Outcomes link back to records."
                }
              />
              {chatMessages.length ? (
                <div className="agent-chat">
                  {chatMessages.map((message) => (
                    <div
                      key={message.id}
                      className={`agent-chat-message ${message.role === "user" ? "is-user" : "is-agent"}`}
                    >
                      <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                        <strong className="text-foreground">
                          {message.role === "user" ? store.scope.accountName : agent.name}
                        </strong>
                        {message.role === "agent" ? <AiTeamPill>{agent.name}</AiTeamPill> : null}
                        <span>{formatDateTime(message.at)}</span>
                        {message.status === "awaiting_approval" ? (
                          <LabPill tone="warning">Awaiting approval</LabPill>
                        ) : null}
                        {message.status === "blocked" ? <LabPill tone="warning">Blocked</LabPill> : null}
                      </div>
                      <p className="whitespace-pre-wrap">{message.text}</p>
                      {message.evidence?.length ? (
                        <p className="agent-assistant-sources">
                          Sources: {message.evidence.join(", ")}
                        </p>
                      ) : null}
                      {message.runId ? (
                        <Link
                          to={agentIdForRunLink(message.runId)}
                          className="mt-1 inline-block text-[11px] font-medium text-primary hover:underline"
                        >
                          Inspect run →
                        </Link>
                      ) : null}
                      <RunOutputList outputs={message.outputRefs ?? []} />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-xs text-muted-foreground">
                    No messages yet. Try a starter request:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {[template?.sampleInput, template?.exampleTask]
                      .filter((item): item is string => Boolean(item))
                      .map((item) => (
                        <button
                          key={item}
                          type="button"
                          className="rounded-md border border-[var(--lab-line)] px-2.5 py-1.5 text-left text-xs text-muted-foreground hover:border-[var(--brand)] hover:text-foreground"
                          onClick={() => setChatText(item)}
                        >
                          {item}
                        </button>
                      ))}
                  </div>
                </div>
              )}
              {template?.customerFacing ? (
                <div className="space-y-3 rounded-lg border border-[var(--lab-line)] bg-secondary/25 p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="text-foreground">Simulated customer question</strong>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <LabPill tone={prototypeSupport?.open ? "success" : "warning"}>
                        {prototypeSupport?.open ? "Open now" : "Closed now"}
                      </LabPill>
                      <LabPill tone={agent.prototype?.channelActiveAt ? "success" : "neutral"}>
                        {agent.prototype?.channelActiveAt ? "Test channel active" : "Test channel inactive"}
                      </LabPill>
                      {prototypeHandedOver ? (
                        <LabPill tone="info">Handed over to human</LabPill>
                      ) : null}
                    </div>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Support hours:{" "}
                    {prototypeSupport?.scheduleLabel ?? "not set"} ·{" "}
                    {prototypeSupport?.reason ?? "Hours unavailable"} ·{" "}
                    {prototypeHandedOver
                      ? "automated replies paused until explicit restart."
                      : prototypeGate?.allowed
                        ? "ready for test questions."
                        : prototypeGate?.reason}
                  </p>
                  {prototypeMissing.length ? (
                    <p role="alert" className="text-[11px] text-destructive">
                      Missing or disconnected required sources:{" "}
                      {prototypeMissing
                        .map(
                          (kind) =>
                            agent.knowledge.find((source) => source.kind === kind)?.label ?? kind,
                        )
                        .join(", ")}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    <Input
                      className="min-w-0 flex-1"
                      value={testPrototypeInput}
                      onChange={(event) => setTestPrototypeInput(event.target.value)}
                      placeholder="Hi, are you open on Saturdays and can I book a workshop for two?"
                      aria-label="Simulated customer question"
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const question = testPrototypeInput.trim();
                        if (!question) return;
                        const preview = buildPreviewForAgent(current, question, store.customTemplates);
                        setTestOpen(true);
                        setTestPrototypeInput("");
                        if (preview.valid) toast.info("Test preview ready in the dialog.");
                        else toast.warning(preview.errors[0] ?? "Add required knowledge first.");
                      }}
                    >
                      Preview answer
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => {
                        const question = testPrototypeInput.trim();
                        if (!question) return;
                        setChatText(`Customer asks: ${question}\nAnswer from approved knowledge and hand over if uncertain.`);
                        setTestPrototypeInput("");
                      }}
                    >
                      Draft answer
                    </Button>
                  </div>
                  <div className="space-y-2 border-t pt-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <strong className="text-foreground">Guided prototype checks</strong>
                      <span className="text-[11px] text-muted-foreground">
                        Preview behavior; no external effects
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {PROTOTYPE_SCENARIOS.map((scenario) => (
                        <Button
                          key={scenario.id}
                          size="sm"
                          variant="outline"
                          onClick={() => showPrototypeScenario(scenario.id)}
                        >
                          {scenario.label}
                        </Button>
                      ))}
                      {prototypeHandedOver ? (
                        <Button size="sm" onClick={() => void restartPrototype()}>
                          Restart test conversation
                        </Button>
                      ) : (
                        <Button size="sm" variant="ghost" onClick={() => void handoverPrototype()}>
                          Hand over conversation
                        </Button>
                      )}
                    </div>
                    {prototypeScenario ? (
                      <div
                        role="status"
                        className="space-y-1.5 rounded-lg border border-[var(--lab-line)] bg-card p-2.5"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <strong className="text-foreground">{prototypeScenario.title}</strong>
                          <LabPill
                            tone={
                              prototypeScenario.status === "attention"
                                ? "warning"
                                : prototypeScenario.status === "pass"
                                  ? "success"
                                  : "info"
                            }
                          >
                            {prototypeScenario.status === "attention"
                              ? "Needs attention"
                              : prototypeScenario.status === "pass"
                                ? "Verified"
                                : "Info"}
                          </LabPill>
                        </div>
                        <p className="text-[11px] leading-5 text-muted-foreground">
                          {prototypeScenario.behavior}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Escalation: {prototypeScenario.escalation}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Sources: {prototypeScenario.sources.join(" · ")}
                        </p>
                      </div>
                    ) : null}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Test questions never send messages. Channel activation is explicit and no real
                    connection is used.
                  </p>
                </div>
              ) : null}
              <div className="space-y-2 border-t pt-3">
                <label className="agent-field">
                  Context
                  <select
                    className={fieldClass}
                    value={chatContext}
                    onChange={(event) => setChatContext(event.target.value)}
                    aria-label="Selected chat context"
                  >
                    <option value="none">No linked record · workspace context only</option>
                    {marketing.campaigns.map((campaign) => (
                      <option key={campaign.id} value={`campaign:${campaign.id}`}>
                        Campaign · {campaign.name}
                      </option>
                    ))}
                    {marketing.state.contacts.slice(0, 20).map((contact) => (
                      <option key={contact.id} value={`contact:${contact.id}`}>
                        Contact · {contact.name}
                      </option>
                    ))}
                    {demo.state.conversations.slice(0, 20).map((conversation) => (
                      <option key={conversation.id} value={`conversation:${conversation.id}`}>
                        Conversation · {conversation.customerName}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="agent-field">
                  Request
                  <Textarea
                    value={chatText}
                    onChange={(event) => setChatText(event.target.value)}
                    placeholder="Ask the agent to draft, explain, monitor or prepare work…"
                    className="min-h-20"
                    aria-label="Agent request"
                    disabled={!canRun || agentsUnavailable || (Boolean(template?.customerFacing) && prototypeHandedOver)}
                  />
                </label>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-muted-foreground">
                    {template?.customerFacing && prototypeHandedOver
                      ? "Handed over to a human. Automated replies are paused until an explicit restart."
                      : canRun
                        ? "Requests run immediately for draft/create actions. Approval-required actions wait for an eligible human."
                        : "This agent cannot accept new requests right now."}
                  </span>
                  <Button
                    onClick={sendChat}
                    disabled={
                      !canRun ||
                      agentsUnavailable ||
                      !chatText.trim() ||
                      (Boolean(template?.customerFacing) && prototypeHandedOver)
                    }
                  >
                    <Send className="size-3.5" />
                    Send request
                  </Button>
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {tab === "tasks" ? (
          <div className="lab-section-stack">
            <div className="lab-glass-card space-y-3">
              <AgentSectionHeader
                title="Assigned & recurring work"
                detail="Tasks assigned to this agent plus its schedules and recurring responsibilities."
                action={
                  store.scope.canRun && agent.status === "active" ? (
                    <Button size="sm" onClick={() => setAssignOpen(true)}>
                      <Plus className="size-3.5" />
                      Assign task
                    </Button>
                  ) : null
                }
              />
              {assignedTasks.length ? (
                <div className="divide-y">
                  {assignedTasks.map((task) => (
                    <div key={task.id} className="flex flex-wrap items-start gap-3 py-2.5 text-xs">
                      <button
                        type="button"
                        onClick={() => work.toggleTask(task.id)}
                        aria-label={task.done ? `Reopen ${task.title}` : `Complete ${task.title}`}
                        className={`mt-0.5 grid size-4.5 shrink-0 place-items-center rounded border ${
                          task.done
                            ? "border-[var(--brand)] bg-[var(--brand)] text-white"
                            : "text-transparent hover:border-[var(--brand)]"
                        }`}
                      >
                        <Check className="size-3" />
                      </button>
                      <span className="min-w-0 flex-1">
                        <span className={`block font-medium text-foreground ${task.done ? "line-through opacity-60" : ""}`}>
                          {task.title}
                        </span>
                        <span className="mt-0.5 block text-muted-foreground">
                          Due {task.due} · requester {task.requester ?? task.linkedTo ?? "You"} · assignee{" "}
                          {task.assignee ?? agent.name}
                        </span>
                        {typeof task.progress === "number" ? (
                          <span className="mt-1.5 block">
                            <span className="mb-0.5 flex items-center justify-between text-[10px] text-muted-foreground">
                              <span>Progress</span>
                              <span>{task.progress}%</span>
                            </span>
                            <span className="agent-progress block">
                              <span style={{ width: `${Math.min(100, Math.max(0, task.progress))}%` }} />
                            </span>
                          </span>
                        ) : null}
                        <span className="mt-1.5 flex flex-wrap items-center gap-2">
                          {task.reviewStatus ? (
                            <LabPill
                              tone={
                                task.reviewStatus === "needs_review"
                                  ? "warning"
                                  : task.reviewStatus === "approved" || task.reviewStatus === "published"
                                    ? "success"
                                    : "neutral"
                              }
                            >
                              Review · {task.reviewStatus.replaceAll("_", " ")}
                            </LabPill>
                          ) : null}
                          {task.agentRunId ? (
                            <Link
                              to={agentIdForRunLink(task.agentRunId)}
                              className="font-medium text-primary hover:underline"
                            >
                              Open linked run →
                            </Link>
                          ) : null}
                          {task.deliverableHref ? (
                            <Link
                              to={task.deliverableHref}
                              className="font-medium text-primary hover:underline"
                            >
                              Open draft in Content Studio →
                            </Link>
                          ) : null}
                          {store.scope.product === "growth" ? (
                            <Link to="/growth/tasks" className="text-muted-foreground hover:text-foreground hover:underline">
                              Open in Tasks
                            </Link>
                          ) : null}
                        </span>
                      </span>
                      {task.done ? <LabPill tone="success">Done</LabPill> : <LabPill tone="info">Active</LabPill>}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">No tasks are assigned to this agent.</p>
              )}
            </div>

            <div className="agent-detail-grid">
              <section className="lab-glass-card space-y-3">
                <AgentSectionHeader title="Recurring triggers" detail="Schedules and event work" />
                {activeTriggers.length ? (
                  <ul className="space-y-2 text-xs">
                    {activeTriggers.map((trigger) => (
                      <li key={trigger.id} className="rounded-lg border border-[var(--lab-line)] p-2.5">
                        <strong className="block text-foreground">{trigger.label}</strong>
                        <span className="mt-0.5 block text-muted-foreground">
                          {describeTrigger(trigger, store.scope.timezone, store.now)}
                        </span>
                        {trigger.kind === "event" && trigger.event ? (
                          <span className="mt-0.5 block text-muted-foreground">
                            Event: {AGENT_EVENT_LABELS[trigger.event]}
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-muted-foreground">No triggers enabled.</p>
                )}
              </section>
              <section className="lab-glass-card space-y-3">
                <AgentSectionHeader title="Completed work" detail={`${runs.filter((run) => run.status === "completed").length} completed runs`} />
                {runs.filter((run) => run.status === "completed").length ? (
                  <div className="divide-y">
                    {runs
                      .filter((run) => run.status === "completed")
                      .slice(0, 5)
                      .map((run) => (
                        <Link
                          key={run.id}
                          to={agentIdForRunLink(run.id)}
                          className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs hover:underline"
                        >
                          <span className="min-w-0">
                            <strong className="block text-foreground">{run.title}</strong>
                            <span className="text-muted-foreground">{run.outcome ?? run.summary}</span>
                          </span>
                          <RunStatusPill status={run.status} />
                        </Link>
                      ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">No completed runs yet.</p>
                )}
                <Link to={taskHref} className="inline-block text-xs font-medium text-primary hover:underline">
                  Open task workspace →
                </Link>
              </section>
            </div>
          </div>
        ) : null}

        {tab === "activity" ? (
          <div className="lab-section-stack">
            <div className="lab-glass-card flex flex-wrap items-center justify-between gap-2">
              <AgentSectionHeader
                title="Activity"
                detail={`${runs.length} run${runs.length === 1 ? "" : "s"} · filter by run state on the Agents Activity tab`}
              />
              <Button size="sm" variant="ghost" asChild>
                <Link to={`${agentHubPath(store.scope)}?tab=activity`}>Workspace activity</Link>
              </Button>
            </div>
            {focusRunId ? (
              (() => {
                const focused = runs.find((run) => run.id === focusRunId);
                if (!focused) return null;
                return (
                  <RunDetail
                    run={focused}
                    canRetry={store.scope.canRun && agent.status === "active"}
                    onRetry={(runId, actionId) => {
                      const result = controller.retryRunAction(runId, actionId);
                      if (!result.ok) toast.error(result.error ?? "Could not retry the action.");
                      else toast.success("Action retried.");
                    }}
                  />
                );
              })()
            ) : null}
            {runs.length ? (
              <div className="space-y-3">
                {runs.map((run) => (
                  <RunDetail
                    key={run.id}
                    run={run}
                    canRetry={store.scope.canRun && agent.status === "active"}
                    onRetry={(runId, actionId) => {
                      const result = controller.retryRunAction(runId, actionId);
                      if (!result.ok) toast.error(result.error ?? "Could not retry the action.");
                      else toast.success("Action retried.");
                    }}
                  />
                ))}
              </div>
            ) : (
              <div className="lab-glass-card text-sm text-muted-foreground">
                No runs yet. Start a request in Chat or assign a task.
              </div>
            )}
            <section className="lab-glass-card space-y-3">
              <AgentSectionHeader title="Activity history" detail="Changes, approvals, failures, handovers and costs" />
              {store.activity.filter((event) => event.agentId === agent.id).length ? (
                <div className="divide-y">
                  {store.activity
                    .filter((event) => event.agentId === agent.id)
                    .slice(0, 30)
                    .map((event) => (
                      <div key={event.id} className="flex flex-wrap items-start gap-2 py-2.5 text-xs">
                        <Clock3 className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-2">
                            <strong className="text-foreground">{event.label}</strong>
                            <LabPill
                              tone={
                                event.tone === "danger"
                                  ? "danger"
                                  : event.tone === "warning"
                                    ? "warning"
                                    : event.tone === "success"
                                      ? "success"
                                      : event.tone === "info"
                                        ? "info"
                                        : "neutral"
                              }
                            >
                              {event.kind.replaceAll("_", " ")}
                            </LabPill>
                            {event.costMinor ? (
                              <LabPill tone="neutral">{formatSimulatedCost(event.costMinor)} simulated</LabPill>
                            ) : null}
                          </span>
                          <span className="mt-0.5 block text-muted-foreground">{event.detail ?? ""}</span>
                          <span className="mt-0.5 block text-[11px] text-muted-foreground">
                            {event.actor} · {formatDateTime(event.at)}
                          </span>
                        </span>
                        {event.runId ? (
                          <Link
                            to={agentIdForRunLink(event.runId)}
                            className="text-primary hover:underline"
                          >
                            Open run →
                          </Link>
                        ) : null}
                      </div>
                    ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">No activity history yet.</p>
              )}
            </section>
          </div>
        ) : null}

        {tab === "knowledge" ? (
          <div className="lab-section-stack">
            <div className="lab-glass-card space-y-3">
              <AgentSectionHeader
                title="Knowledge sources"
                detail={`Scoped to ${store.scope.label}. No live fetching.${store.scope.canManage ? "" : " View only — an owner or admin can change access."}`}
              />
              {agent.knowledge.map((source) => {
                const required = template?.requiredKnowledge.includes(source.kind);
                return (
                  <div key={source.id} className="rounded-lg border border-[var(--lab-line)] p-3" data-knowledge-kind={source.kind}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <strong className="text-sm text-foreground">{source.label}</strong>
                          {required ? <LabPill tone="warning">Required</LabPill> : null}
                          <KnowledgeStatePill state={source.state} />
                          <LabPill tone="neutral">{source.visibility}</LabPill>
                          {source.enabled ? <LabPill tone="success">Enabled</LabPill> : <LabPill tone="neutral">Off</LabPill>}
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">{source.detail}</p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">Freshness: {source.freshness}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setKnowledgePreview((current) => (current === source.id ? null : source.id))
                          }
                        >
                          {knowledgePreview === source.id ? "Hide preview" : "Preview"}
                        </Button>
                        {store.scope.canManage ? (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              aria-pressed={source.enabled}
                              onClick={() => {
                                const result = store.setKnowledgeEnabled(agent.id, source.id, !source.enabled);
                                if (!result.ok) toast.error(result.error ?? "Could not update knowledge.");
                                else toast.success(`${source.label} ${source.enabled ? "disabled" : "enabled"}.`);
                              }}
                            >
                              {source.enabled ? "Disable" : "Enable"}
                            </Button>
                            {source.state === "connected" ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  const result = store.updateAgent(
                                    agent.id,
                                    {
                                      knowledge: agent.knowledge.map((item) =>
                                        item.id === source.id
                                          ? { ...item, enabled: false, state: "disconnected" }
                                          : item,
                                      ),
                                    },
                                    { activityLabel: `Disconnected ${source.label}`, activateRevision: true },
                                  );
                                  if (!result.ok) toast.error(result.error ?? "Could not disconnect the source.");
                                  else toast.warning(`${source.label} disconnected from this agent.`);
                                }}
                              >
                                Disconnect
                              </Button>
                            ) : source.state === "disconnected" ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  const result = store.updateAgent(
                                    agent.id,
                                    {
                                      knowledge: agent.knowledge.map((item) =>
                                        item.id === source.id ? { ...item, state: "connected" } : item,
                                      ),
                                    },
                                    { activityLabel: `Reconnected ${source.label} snapshot`, activateRevision: true },
                                  );
                                  if (!result.ok) toast.error(result.error ?? "Could not reconnect the source.");
                                  else toast.success(`${source.label} snapshot reconnected. No live fetch was made.`);
                                }}
                              >
                                Reconnect snapshot
                              </Button>
                            ) : source.state === "revoked" ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  const result = store.updateAgent(
                                    agent.id,
                                    {
                                      knowledge: agent.knowledge.map((item) =>
                                        item.id === source.id ? { ...item, state: "connected" } : item,
                                      ),
                                    },
                                    { activityLabel: `Restored ${source.label}`, activateRevision: true },
                                  );
                                  if (!result.ok) toast.error(result.error ?? "Could not restore the source.");
                                  else toast.success(`${source.label} access restored.`);
                                }}
                              >
                                Restore access
                              </Button>
                            ) : null}
                          </>
                        ) : null}
                      </div>
                    </div>
                    {knowledgePreview === source.id ? (
                      <div className="mt-3 rounded-md border border-[var(--lab-line)] bg-secondary/25 p-2.5 text-[11px] text-muted-foreground">
                        {source.state === "connected" && source.enabled && source.preview.length ? (
                          <>
                            <strong className="block text-foreground">Preview available information</strong>
                            <ul className="agent-mini-list mt-1">
                              {source.preview.map((line) => (
                                <li key={line}>{line}</li>
                              ))}
                            </ul>
                            <p className="mt-1">
                              Scoped to {store.scope.label}; forbidden records and other clients are
                              not exposed.
                            </p>
                          </>
                        ) : (
                          <span>
                            {source.state !== "connected"
                              ? `Source is ${source.state}. Reconnect the snapshot or restore access to use it.`
                              : !source.enabled
                                ? "Enable this source to include it in evidence."
                                : "No preview available."}
                          </span>
                        )}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {tab === "settings" && store.scope.canManage ? (
          <div className="lab-section-stack">
            {!validation.valid ? (
              <div className="lab-glass-card space-y-1 text-xs text-destructive">
                <strong className="flex items-center gap-1.5 text-foreground">
                  <AlertTriangle className="size-3.5" /> Configuration needs attention
                </strong>
                {validation.errors.map((error) => (
                  <p key={error}>{error}</p>
                ))}
              </div>
            ) : null}
            <div className="agent-detail-grid">
              <section className="lab-glass-card space-y-3">
                <AgentSectionHeader
                  title="Identity & version"
                  action={
                    <Button size="sm" variant="outline" asChild>
                      <Link to={`${agentEditPath(store.scope, agent.id)}?step=identity`}>Edit identity</Link>
                    </Button>
                  }
                />
                <dl className="grid gap-2 text-xs">
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Name / role</dt>
                    <dd className="text-right text-foreground">{agent.name || "—"} · {agent.role || "—"}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Owner</dt>
                    <dd className="text-right text-foreground">{agent.ownerName}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Scope</dt>
                    <dd className="text-right text-foreground">{store.scope.label}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Autonomy</dt>
                    <dd className="text-right text-foreground">
                      {AGENT_AUTONOMY_OPTIONS.find((option) => option.id === autonomyFor(agent))?.label}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Configuration revisions</dt>
                    <dd className="text-right text-foreground">
                      v{agent.configRevision}
                      {agent.activeRevision ? ` · active v${agent.activeRevision}` : " · not activated"}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Last updated</dt>
                    <dd className="text-right text-foreground">{formatDateTime(agent.updatedAt)}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Template</dt>
                    <dd className="text-right text-foreground">{template?.name ?? "Custom"}</dd>
                  </div>
                </dl>
                <div className="flex flex-wrap gap-2 border-t pt-3">
                  <Button size="sm" variant="outline" asChild>
                    <Link to={`${agentEditPath(store.scope, agent.id)}?step=test`}>
                      Save revision via test step
                    </Link>
                  </Button>
                  <Button size="sm" variant="outline" asChild>
                    <Link to={`${agentEditPath(store.scope, agent.id)}?step=knowledge`}>
                      Edit knowledge
                    </Link>
                  </Button>
                  <Button size="sm" variant="outline" asChild>
                    <Link to={`${agentEditPath(store.scope, agent.id)}?step=tools`}>
                      Edit tools &amp; limits
                    </Link>
                  </Button>
                  <Button size="sm" variant="outline" asChild>
                    <Link to={`${agentEditPath(store.scope, agent.id)}?step=triggers`}>
                      Edit triggers
                    </Link>
                  </Button>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Changes to an active configuration create a revision and invalidate affected
                  approvals. Reassign active obligations before changing the owner.
                </p>
              </section>

              <section className="lab-glass-card space-y-3">
                <AgentSectionHeader title="Permissions & limits" />
                <div className="space-y-2 text-xs">
                  <p className="text-muted-foreground">{access.approvalSentence}</p>
                  <div className="grid gap-1">
                    {AGENT_ACTION_GROUPS.map((group) => {
                      const entries = agent.grants.filter(
                        (grant) => AGENT_ACTION_META[grant.action].group === group && grant.level !== "denied",
                      );
                      if (!entries.length) return null;
                      return (
                        <p key={group} className="text-muted-foreground">
                          <strong className="text-foreground">{group}:</strong>{" "}
                          {entries
                            .map(
                              (grant) =>
                                `${AGENT_ACTION_META[grant.action].label} (${levelLabelFor(grant.action, grant.level)})`,
                            )
                            .join(", ")}
                        </p>
                      );
                    })}
                  </div>
                  <p className="text-muted-foreground">
                    Limits: {agent.limits.dailyRunLimit} runs/day ·{" "}
                    {formatSimulatedCost(agent.limits.monthlyCostCeilingMinor)} monthly simulated
                    ceiling · stop after {agent.limits.stopAfterFailures} failures.
                  </p>
                </div>
              </section>
            </div>

            <section className="lab-glass-card space-y-3">
              <AgentSectionHeader
                title="Triggers"
                detail="Enable or pause quick triggers; edit schedules in configuration."
                action={
                  <Button size="sm" variant="outline" asChild>
                    <Link to={`${agentEditPath(store.scope, agent.id)}?step=triggers`}>
                      Edit triggers
                    </Link>
                  </Button>
                }
              />
              <div className="divide-y text-xs">
                {agent.triggers.map((trigger) => (
                  <div key={trigger.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <span className="min-w-0">
                      <strong className="text-foreground">{trigger.label}</strong>
                      <span className="mt-0.5 block text-muted-foreground">
                        {describeTrigger(trigger, store.scope.timezone, store.now)}
                      </span>
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      aria-pressed={trigger.enabled}
                      onClick={() => {
                        const result = store.toggleTrigger(agent.id, trigger.id);
                        if (!result.ok) toast.error(result.error ?? "Could not update the trigger.");
                        else toast.success(`${trigger.label} ${trigger.enabled ? "paused" : "enabled"}.`);
                      }}
                    >
                      {trigger.enabled ? "Pause" : "Enable"}
                    </Button>
                  </div>
                ))}
              </div>
            </section>

            <section className="lab-glass-card space-y-3">
              <AgentSectionHeader title="Agent controls" detail="Pause, duplicate, save as template or archive." />
              <div className="flex flex-wrap gap-2">
                {agent.status === "active" ? (
                  <Button size="sm" variant="outline" onClick={() => void pauseAgent()}>
                    <Pause className="size-3.5" />
                    Pause agent
                  </Button>
                ) : agent.status === "paused" ? (
                  <Button size="sm" variant="outline" onClick={() => void resumeAgent()}>
                    <Play className="size-3.5" />
                    Resume agent
                  </Button>
                ) : null}
                <Button size="sm" variant="outline" onClick={() => void duplicateAgent()}>
                  <Copy className="size-3.5" />
                  Duplicate as draft
                </Button>
                <Button size="sm" variant="outline" onClick={() => void saveTemplate()}>
                  <FileText className="size-3.5" />
                  Save as workspace template
                </Button>
                {agent.status !== "archived" ? (
                  <Button size="sm" variant="outline" onClick={() => void archiveAgent()}>
                    <Trash2 className="size-3.5" />
                    Archive agent
                  </Button>
                ) : null}
              </div>
            </section>
          </div>
        ) : null}

        {tab === "approvals" ? <ApprovalsPanel agentId={agent.id} /> : null}
      </LabPage>

      <AgentTestDialog
        open={testOpen}
        onOpenChange={setTestOpen}
        agent={agent}
        customTemplates={store.customTemplates}
      />

      <Dialog open={assignOpen} onOpenChange={setAssignOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Assign task to {agent.name}</DialogTitle>
            <DialogDescription>
              Creates an ordinary workspace task and starts one linked agent run.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <label className="agent-field">
              Task title
              <Input
                value={assignTitle}
                onChange={(event) => {
                  setAssignTitle(event.target.value);
                  setAssignError("");
                }}
                placeholder="e.g. Prepare three captions due Friday"
                aria-label="Task title"
              />
              {assignError ? <span className="text-xs text-destructive">{assignError}</span> : null}
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="agent-field">
                Due
                <select
                  className={fieldClass}
                  value={assignDue}
                  onChange={(event) => setAssignDue(event.target.value as typeof assignDue)}
                >
                  <option value="today">Today</option>
                  <option value="tomorrow">Tomorrow</option>
                  <option value="week">This week</option>
                  <option value="later">Later</option>
                </select>
              </label>
              <label className="agent-field">
                Priority
                <select
                  className={fieldClass}
                  value={assignPriority}
                  onChange={(event) => setAssignPriority(event.target.value as typeof assignPriority)}
                >
                  <option value="high">High</option>
                  <option value="normal">Normal</option>
                  <option value="low">Low</option>
                </select>
              </label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAssignOpen(false)}>
              Cancel
            </Button>
            <Button onClick={submitAssignTask}>Assign task</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </LabPageLayout>
  );
}
