import * as React from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import {
  LabPage,
  LabPageLayout,
  LabPill,
  LabSearch,
  LabStatStrip,
  LabDetailSheet,
} from "@/shared/components/lab-page";
import { useWorkStore } from "@/shared/store/work-store";
import {
  AlertTriangle,
  Bot,
  Check,
  Copy,
  FileText,
  Grid3X3,
  List,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Clock3,
  ArrowRight,
} from "@/shared/icons";

import { useAgentsStore } from "./agents-store";
import {
  AgentAvatar,
  AgentSectionHeader,
  AgentStatusPill,
  AiTeamPill,
  CategoryPill,
  RunOutputList,
  RunStatusPill,
  TemplateCard,
} from "./components";
import { AgentTestDialog } from "./agent-test-dialog";
import { ApprovalsPanel } from "./agent-approvals";
import { agentDetailPath, agentEditPath, agentNewPath, agentHubPath, contentStudioPath } from "./routes";
import { pendingApprovals, agentNeedsAttention, latestRun, agentRuns, formatSimulatedCost, runDurationLabel } from "./selectors";
import {
  AGENT_ACTION_GROUPS,
  AGENT_ACTION_META,
  AGENT_CATEGORY_LABELS,
  customerFacingTemplates,
  defaultGrants,
  templatesForCategory,
} from "./templates";
import { describeTrigger, summarizeAccess as summarizePolicyAccess } from "./policy";
import { describeTriggerKind } from "./run-engine";
import type { AgentCategory, AgentRecord, AgentRun, AgentTemplate } from "./types";

type HubTab = "my-agents" | "templates" | "activity" | "approvals";

const TABS: Array<{ id: HubTab; label: string }> = [
  { id: "my-agents", label: "My agents" },
  { id: "templates", label: "Templates" },
  { id: "activity", label: "Activity" },
  { id: "approvals", label: "Approvals" },
];

const fieldClass =
  "h-9 min-w-0 rounded-md border bg-background px-2.5 text-xs text-foreground outline-none focus-visible:border-ring disabled:opacity-50";

function relativeTime(at: number | undefined, now: number) {
  if (!at) return "No activity yet";
  const diff = Math.max(0, now - at);
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.round(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.round(diff / 3_600_000)}h ago`;
  return `${Math.round(diff / 86_400_000)}d ago`;
}

function formatDate(at: number) {
  return new Intl.DateTimeFormat("en-ZA", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(at);
}

function TemplateDetails({
  template,
  onClose,
  onUse,
}: {
  template: AgentTemplate | null;
  onClose: () => void;
  onUse: (template: AgentTemplate) => void;
}) {
  if (!template) return null;
  const grants = defaultGrants(template.defaultGrants);
  const access = summarizePolicyAccess(grants);
  const category = AGENT_CATEGORY_LABELS[template.category];
  return (
    <LabDetailSheet
      open={Boolean(template)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={template.name}
      description={`${category} · ${template.role}`}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
          <Button size="sm" onClick={() => onUse(template)}>
            {template.customerFacing ? "Start prototype" : "Use template"}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        <p className="text-sm text-muted-foreground">{template.summary}</p>
        {template.customerFacing ? (
          <div className="rounded-lg border border-[var(--lab-line)] bg-secondary/30 p-3 text-muted-foreground">
            Customer-facing prototype. It is separate from workspace agents and stays in a test
            channel until tested and explicitly activated. No real connection or publication is
            used.
          </div>
        ) : null}
        <section>
          <h3 className="mb-1.5 text-sm font-semibold text-foreground">Responsibilities</h3>
          <ul className="agent-mini-list">
            {template.responsibilities.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
        <section>
          <h3 className="mb-1.5 text-sm font-semibold text-foreground">Example task &amp; result</h3>
          <div className="space-y-2">
            <p className="rounded-lg border border-[var(--lab-line)] p-2.5">
              <span className="block text-[11px] text-muted-foreground">Sample request</span>
              {template.sampleInput}
            </p>
            <p className="rounded-lg border border-[var(--lab-line)] p-2.5">
              <span className="block text-[11px] text-muted-foreground">Expected result</span>
              {template.sampleResult}
            </p>
          </div>
        </section>
        <section>
          <h3 className="mb-1.5 text-sm font-semibold text-foreground">Knowledge</h3>
          <div className="flex flex-wrap gap-1.5">
            {template.requiredKnowledge.map((kind) => (
              <LabPill key={`req_${kind}`} tone="warning">
                Required · {kind.replaceAll("_", " ")}
              </LabPill>
            ))}
            {template.recommendedKnowledge
              .filter((kind) => !template.requiredKnowledge.includes(kind))
              .map((kind) => (
                <LabPill key={`rec_${kind}`} tone="neutral">
                  Recommended · {kind.replaceAll("_", " ")}
                </LabPill>
              ))}
          </div>
        </section>
        <section>
          <h3 className="mb-1.5 text-sm font-semibold text-foreground">Actions &amp; approvals</h3>
          <p className="mb-2 text-muted-foreground">{access.approvalSentence}</p>
          <ul className="agent-mini-list">
            {access.allowed.map((item) => (
              <li key={item}>{item}</li>
            ))}
            {access.suggestionOnly.map((item) => (
              <li key={item}>{item} · suggestion only</li>
            ))}
          </ul>
        </section>
        <section>
          <h3 className="mb-1.5 text-sm font-semibold text-foreground">Triggers</h3>
          <ul className="agent-mini-list">
            {template.defaultTriggers.map((trigger, index) => (
              <li key={`${trigger.kind}_${index}`}>
                {describeTriggerKind(trigger.kind)} · {trigger.label}
                {trigger.kind === "schedule" && trigger.schedule
                  ? ` (${trigger.schedule.cadence} ${trigger.schedule.time})`
                  : ""}
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h3 className="mb-1.5 text-sm font-semibold text-foreground">Approval defaults</h3>
          <ul className="agent-mini-list">
            {template.approvalDefaults.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p className="mt-2 text-muted-foreground">Escalation: {template.escalation}</p>
        </section>
        {template.customerFacing && template.guidedSteps ? (
          <section>
            <h3 className="mb-1.5 text-sm font-semibold text-foreground">Guided prototype setup</h3>
            <ol className="agent-mini-list list-decimal">
              {template.guidedSteps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </section>
        ) : null}
        {template.custom ? (
          <p className="text-muted-foreground">Saved workspace template · edit or reuse without changing existing agents.</p>
        ) : null}
        <section>
          <h3 className="mb-1.5 text-sm font-semibold text-foreground">Actions reference</h3>
          <div className="grid gap-1.5 text-[11px] text-muted-foreground">
            {AGENT_ACTION_GROUPS.map((group) => (
              <p key={group}>
                <strong className="text-foreground">{group}:</strong>{" "}
                {Object.entries(AGENT_ACTION_META)
                  .filter(([, meta]) => meta.group === group)
                  .map(([, meta]) => meta.label)
                  .join(", ")}
              </p>
            ))}
          </div>
        </section>
      </div>
    </LabDetailSheet>
  );
}

function TemplatesTab({
  onUse,
  onOpen,
}: {
  onUse: (template: AgentTemplate) => void;
  onOpen: (template: AgentTemplate) => void;
}) {
  const store = useAgentsStore();
  const [category, setCategory] = React.useState<AgentCategory | "all">("all");
  const templates = templatesForCategory(category, store.customTemplates);
  const prototypes = customerFacingTemplates(store.customTemplates);
  return (
    <div className="lab-section-stack">
      <div className="lab-glass-card flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Templates</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Start from a working configuration, then edit responsibilities, knowledge and controls.
          </p>
        </div>
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Template categories">
          {(["all", "marketing", "sales", "customer_experience", "operations", "agency"] as const).map((item) => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={category === item}
              className={`lab-tab${category === item ? " is-active" : ""}`}
              onClick={() => setCategory(item)}
            >
              {item === "all" ? "All" : AGENT_CATEGORY_LABELS[item]}
            </button>
          ))}
        </div>
      </div>
      <div className="agent-grid">
        {templates.map((template) => (
          <TemplateCard
            key={template.id}
            template={template}
            onUse={() => onUse(template)}
            onOpen={() => onOpen(template)}
          />
        ))}
      </div>
      <section className="space-y-2" aria-label="Customer-facing prototype">
        <AgentSectionHeader
          title="Customer-facing prototype"
          detail="Separately scoped Agents product flow. Test channel only; no external connection or publication."
        />
        <div className="agent-grid">
          {prototypes.map((template) => (
            <TemplateCard
              key={template.id}
              template={template}
              onUse={() => onUse(template)}
              onOpen={() => onOpen(template)}
            />
          ))}
        </div>
      </section>
    </div>
  );
}

function MissingAgent() {
  return (
    <LabPageLayout>
      <LabPage title="Agent unavailable" description="This agent does not exist in the selected workspace." backHref="/" backLabel="Back" />
    </LabPageLayout>
  );
}

export function AgentsHubPage() {
  const store = useAgentsStore();
  const work = useWorkStore();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { confirm, prompt } = useConfirmationDialog();
  const [testAgent, setTestAgent] = React.useState<AgentRecord | null>(null);
  const [detailTemplate, setDetailTemplate] = React.useState<AgentTemplate | null>(null);
  const [activityAgent, setActivityAgent] = React.useState("all");
  const [activityStatus, setActivityStatus] = React.useState("all");
  const [activityRange, setActivityRange] = React.useState("all");
  const [activityRequester, setActivityRequester] = React.useState("all");
  const [activityQuery, setActivityQuery] = React.useState("");

  const reviewer = store.scope.isReviewer;
  const rawTab = params.get("tab");
  const allowedTabs: HubTab[] = reviewer
    ? ["approvals"]
    : ["my-agents", "templates", "activity", "approvals"];
  const tab: HubTab = allowedTabs.includes(rawTab as HubTab)
    ? (rawTab as HubTab)
    : reviewer
      ? "approvals"
      : "my-agents";
  const query = params.get("q") ?? "";
  const statusFilter = params.get("status") ?? "all";
  const view = params.get("view") === "list" ? "list" : "grid";

  function updateParams(patch: Record<string, string | null>, replace = false) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(patch)) {
      if (value === null || value === "") next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace });
  }

  const base = agentHubPath(store.scope);
  const pending = pendingApprovals(store.runs, store.agents, store.scope);
  const visibleAgents = reviewer
    ? []
    : store.agents.filter((agent) => {
        if (store.scope.kind === "agency_client") return agent.clientId === store.scope.clientId;
        if (store.scope.kind === "personal") return agent.scopeKind === "personal";
        if (store.scope.kind === "organization") return !agent.clientId;
        return true;
      });
  const filteredAgents = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    return visibleAgents.filter((agent) => {
      if (statusFilter !== "all" && agent.status !== statusFilter) return false;
      if (!needle) return true;
      return [agent.name, agent.role, agent.ownerName, ...agent.responsibilities]
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
  }, [visibleAgents, query, statusFilter]);

  const activeAgents = visibleAgents.filter((agent) => agent.status === "active").length;
  const runsThisPeriod = store.runs.filter(
    (run) => run.createdAt >= store.now - 7 * 86_400_000,
  );
  const completedRuns = runsThisPeriod.filter((run) => run.status === "completed").length;
  const failedRuns = runsThisPeriod.filter((run) => run.status === "failed" || run.status === "blocked").length;
  const simulatedCost = runsThisPeriod.reduce((sum, run) => sum + (run.costMinor || 0), 0);

  function openAgent(agentId: string) {
    navigate(agentDetailPath(store.scope, agentId));
  }

  function useTemplate(template: AgentTemplate) {
    if (!store.scope.canCreate || reviewer) {
      toast.error("Only a workspace owner or admin can create agents here.");
      return;
    }
    const result = store.createDraftFromTemplate(template.id);
    if (!result.ok || !result.id) {
      toast.error(result.error ?? "Could not create a draft from this template.");
      return;
    }
    setDetailTemplate(null);
    toast.success(`${template.name} draft created.`);
    navigate(`${agentEditPath(store.scope, result.id)}?step=identity&new=1`);
  }

  async function duplicate(agent: AgentRecord) {
    const result = store.duplicateAgent(agent.id);
    if (!result.ok || !result.id) {
      toast.error(result.error ?? "Could not duplicate the agent.");
      return;
    }
    toast.success("Draft copy created without prior activity or grants.");
    navigate(`${agentEditPath(store.scope, result.id)}?step=identity&new=1`);
  }

  async function saveTemplate(agent: AgentRecord) {
    const name = await prompt({
      title: "Save reusable template",
      label: "Template name",
      defaultValue: `${agent.name || "Agent"} template`,
      confirmLabel: "Save template",
    });
    if (name === null) return;
    const result = store.saveAgentAsTemplate(agent.id, name);
    if (!result.ok) {
      toast.error(result.error ?? "Could not save the template.");
      return;
    }
    toast.success("Workspace template saved.");
  }

  function obligationDescription(agent: AgentRecord, mode: "pause" | "archive") {
    const runs = agentRuns(store.runs, agent.id);
    const queued = runs.filter((run) => ["queued", "running"].includes(run.status)).length;
    const approvals = runs.reduce(
      (count, run) =>
        count +
        run.actions.filter((action) => action.status === "pending" && action.requiresApproval).length,
      0,
    );
    const triggers = agent.triggers.filter((trigger) => trigger.enabled);
    const tasks = work.tasks.filter((task) => task.agentId === agent.id && !task.done).length;
    const lines = [
      mode === "pause"
        ? `${queued} queued run${queued === 1 ? "" : "s"} will be cancelled.`
        : `${queued} queued run${queued === 1 ? "" : "s"} will be cancelled.`,
      `${approvals} pending approval${approvals === 1 ? "" : "s"} ${mode === "archive" ? "will expire" : "stay visible but cannot execute while paused"}.`,
      `${triggers.length} active schedule/trigger${triggers.length === 1 ? "" : "s"} will stop firing.`,
      `${tasks} open task${tasks === 1 ? "" : "s"} remain and need manual completion.`,
      "Completed outputs and history are retained.",
    ];
    return lines.join(" ");
  }

  async function pause(agent: AgentRecord) {
    const confirmed = await confirm({
      title: `Pause ${agent.name || "agent"}?`,
      description: obligationDescription(agent, "pause"),
      confirmLabel: "Pause agent",
    });
    if (!confirmed) return;
    const result = store.pauseAgent(agent.id);
    if (!result.ok) {
      toast.error(result.error ?? "Could not pause the agent.");
      return;
    }
    toast.success(
      `Paused · ${result.cancelledRuns} queued run${result.cancelledRuns === 1 ? "" : "s"} cancelled${result.pendingApprovals ? ` · ${result.pendingApprovals} approval${result.pendingApprovals === 1 ? "" : "s"} retained` : ""}.`,
    );
  }

  async function resume(agent: AgentRecord) {
    const enabledSchedules = agent.triggers.filter(
      (trigger) => trigger.enabled && trigger.kind === "schedule",
    );
    const cancelled = agentRuns(store.runs, agent.id).filter((run) => run.status === "cancelled").length;
    const confirmed = await confirm({
      title: `Resume ${agent.name || "agent"}?`,
      description: `${cancelled ? `${cancelled} stopped run${cancelled === 1 ? "" : "s"} will not be replayed automatically. ` : ""}${enabledSchedules.length ? `${enabledSchedules.length} schedule${enabledSchedules.length === 1 ? "" : "s"} restart from the next future slot: ${enabledSchedules.map((trigger) => describeTrigger(trigger, store.scope.timezone, store.now)).join(" · ")}.` : "No schedules are enabled. The agent will run on request only."}`,
      confirmLabel: "Resume agent",
    });
    if (!confirmed) return;
    const result = store.resumeAgent(agent.id);
    if (!result.ok) {
      toast.error(result.error ?? "Could not resume the agent.");
      return;
    }
    toast.success("Agent resumed. Missed work was not replayed.");
  }

  async function archive(agent: AgentRecord) {
    const confirmed = await confirm({
      title: `Archive ${agent.name || "agent"}?`,
      description: obligationDescription(agent, "archive"),
      confirmLabel: "Archive agent",
      variant: "destructive",
    });
    if (!confirmed) return;
    const result = store.archiveAgent(agent.id);
    if (!result.ok) {
      toast.error(result.error ?? "Could not archive the agent.");
      return;
    }
    toast.success("Agent archived. History and outputs are retained.");
  }

  const recentRuns = React.useMemo(() => {
    const needle = activityQuery.trim().toLowerCase();
    const ranges: Record<string, number> = { today: 86_400_000, week: 7 * 86_400_000, month: 30 * 86_400_000 };
    return store.runs
      .filter((run) => {
        if (activityAgent !== "all" && run.agentId !== activityAgent) return false;
        if (activityStatus !== "all" && run.status !== activityStatus) return false;
        if (activityRequester !== "all" && run.requester !== activityRequester) return false;
        if (activityRange !== "all" && run.createdAt < store.now - (ranges[activityRange] ?? Infinity)) {
          return false;
        }
        if (!needle) return true;
        return [run.title, run.instruction, run.agentName, run.requester, run.sourceRef?.label ?? ""]
          .join(" ")
          .toLowerCase()
          .includes(needle);
      })
      .sort((left, right) => right.createdAt - left.createdAt);
  }, [store.runs, store.now, activityAgent, activityStatus, activityRequester, activityRange, activityQuery]);
  const requesters = React.useMemo(
    () => [...new Set(store.runs.map((run) => run.requester))].sort(),
    [store.runs],
  );

  const activityEvents = React.useMemo(() => {
    const needle = activityQuery.trim().toLowerCase();
    return store.activity
      .filter((event) => {
        if (activityAgent !== "all" && event.agentId !== activityAgent) return false;
        if (!needle) return true;
        return [event.label, event.detail ?? "", event.actor, event.agentName ?? ""]
          .join(" ")
          .toLowerCase()
          .includes(needle);
      })
      .slice(0, 40);
  }, [store.activity, activityAgent, activityQuery]);

  return (
    <LabPageLayout>
      <LabPage
        title={reviewer ? "Agent reviews" : "Agents"}
        description={
          reviewer
            ? `Shared client review items for ${store.scope.label}.`
            : store.scope.kind === "personal"
              ? `AI teammates in your personal workspace · ${store.scope.label}`
              : `${store.scope.label} · AI teammates for content, campaign and customer work`
        }
        actions={
          !reviewer && store.scope.canCreate ? (
            <Button onClick={() => navigate(agentNewPath(store.scope))}>
              <Plus className="size-4" />
              Create agent
            </Button>
          ) : null
        }
        toolbar={
          reviewer ? null : (
            <div className="lab-toolbar">
              <div className="lab-tabs" role="tablist" aria-label="Agents sections" style={{ borderBottom: 0, padding: 0 }}>
                {TABS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={tab === item.id}
                    className={`lab-tab${tab === item.id ? " is-active" : ""}`}
                    onClick={() => updateParams({ tab: item.id === "my-agents" ? null : item.id })}
                  >
                    {item.label}
                    {item.id === "approvals" && pending.length > 0 ? (
                      <span className="agent-tab-count">{pending.length}</span>
                    ) : null}
                  </button>
                ))}
              </div>
              {tab === "my-agents" ? (
                <>
                  <LabSearch
                    value={query}
                    onChange={(value) => updateParams({ q: value }, true)}
                    placeholder="Search agents…"
                    ariaLabel="Search agents"
                  />
                  <select
                    aria-label="Agent status filter"
                    className={fieldClass}
                    value={statusFilter}
                    onChange={(event) => updateParams({ status: event.target.value }, true)}
                  >
                    <option value="all">All statuses</option>
                    <option value="draft">Draft</option>
                    <option value="active">Active</option>
                    <option value="paused">Paused</option>
                    <option value="archived">Archived</option>
                  </select>
                  <div className="ml-auto flex items-center gap-1" role="group" aria-label="Agent layout">
                    <Button
                      size="sm"
                      variant={view === "grid" ? "secondary" : "ghost"}
                      aria-pressed={view === "grid"}
                      onClick={() => updateParams({ view: null }, true)}
                    >
                      <Grid3X3 className="size-3.5" />
                      Grid
                    </Button>
                    <Button
                      size="sm"
                      variant={view === "list" ? "secondary" : "ghost"}
                      aria-pressed={view === "list"}
                      onClick={() => updateParams({ view: "list" }, true)}
                    >
                      <List className="size-3.5" />
                      List
                    </Button>
                  </div>
                </>
              ) : null}
            </div>
          )
        }
        summary={
          reviewer ? null : (
            <LabStatStrip
              items={[
                { label: "Active agents", value: activeAgents, hint: `${visibleAgents.length} total` },
                { label: "Awaiting approval", value: pending.length, hint: "Agent actions" },
                {
                  label: "Runs · 7 days",
                  value: runsThisPeriod.length,
                  hint: `${completedRuns} completed · ${failedRuns} failed/blocked`,
                },
                {
                  label: "Simulated usage",
                  value: formatSimulatedCost(simulatedCost),
                  hint: "No real charges",
                },
              ]}
            />
          )
        }
      >
        {store.problem ? (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs"
          >
            <span>{store.problem}</span>
            <Button size="sm" variant="outline" onClick={store.reload}>
              <RefreshCw className="size-3.5" />
              Reload agents
            </Button>
          </div>
        ) : null}

        {tab === "my-agents" ? (
          <div className="lab-section-stack">
            {!visibleAgents.length ? (
              <div className="lab-glass-card agent-empty">
                <span className="agent-empty-mark" aria-hidden="true">
                  <Bot className="size-5" />
                </span>
                <h2>No agents yet</h2>
                <p>Create an AI teammate for content, campaign or customer work. Everything starts as a draft.</p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {store.scope.canCreate ? (
                    <Button onClick={() => navigate(agentNewPath(store.scope))}>
                      <Plus className="size-4" />
                      Create agent
                    </Button>
                  ) : null}
                  <Button variant="outline" onClick={() => updateParams({ tab: "templates" })}>
                    Browse templates
                  </Button>
                </div>
              </div>
            ) : !filteredAgents.length ? (
              <div className="lab-glass-card agent-empty">
                <span className="agent-empty-mark" aria-hidden="true">
                  <FileText className="size-5" />
                </span>
                <h2>No agents match</h2>
                <p>Try another search or status filter.</p>
                <Button
                  variant="outline"
                  onClick={() => updateParams({ q: null, status: null }, true)}
                >
                  Clear filters
                </Button>
              </div>
            ) : view === "list" ? (
              <div className="lab-table-surface agent-list">
                {filteredAgents.map((agent) => {
                  const latest = latestRun(store.runs, agent.id);
                  const attention = agentNeedsAttention(agent, store.runs);
                  return (
                    <div key={agent.id} className="agent-card-list-row border-b border-[var(--lab-line)] last:border-0">
                      <AgentAvatar name={agent.name} initials={agent.initials} tone={agent.tone} size="sm" />
                      <span className="min-w-[150px] flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <Link
                            to={agentDetailPath(store.scope, agent.id)}
                            className="text-sm font-semibold text-foreground hover:underline"
                          >
                            {agent.name || "Untitled agent"}
                          </Link>
                          <AiTeamPill />
                          <AgentStatusPill status={agent.status} />
                          {attention.length ? (
                            <LabPill tone="warning">Needs attention</LabPill>
                          ) : null}
                        </span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          {agent.role} · owner {agent.ownerName}
                        </span>
                      </span>
                      <span className="hidden min-w-[180px] flex-1 text-xs text-muted-foreground lg:block">
                        {latest ? `${latest.title} · ${latest.outcome ?? latest.status}` : "No work yet"}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {relativeTime(agent.lastActivityAt, store.now)}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button size="sm" variant="outline" onClick={() => openAgent(agent.id)}>
                          Open
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setTestAgent(agent)}>
                          <Play className="size-3.5" />
                          Test
                        </Button>
                        {store.scope.canManage && agent.status === "active" ? (
                          <Button size="sm" variant="ghost" onClick={() => void pause(agent)}>
                            <Pause className="size-3.5" />
                            Pause
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="agent-grid">
                {filteredAgents.map((agent) => {
                  const latest = latestRun(store.runs, agent.id);
                  const attention = agentNeedsAttention(agent, store.runs);
                  const agentPending = pending.filter((item) => item.run.agentId === agent.id).length;
                  return (
                    <article key={agent.id} className="lab-glass-card agent-card" data-agent-id={agent.id}>
                      <div className="agent-card-head">
                        <div className="flex min-w-0 items-start gap-2.5">
                          <AgentAvatar name={agent.name} initials={agent.initials} tone={agent.tone} />
                          <div className="min-w-0">
                            <h3 className="truncate text-sm font-semibold text-foreground">
                              {agent.name || "Untitled agent"}
                            </h3>
                            <p className="mt-0.5 text-xs text-muted-foreground">{agent.role || "Role not set"}</p>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              <AiTeamPill />
                              <AgentStatusPill status={agent.status} />
                            </div>
                          </div>
                        </div>
                        {attention.length ? (
                          <LabPill tone="warning">Needs attention</LabPill>
                        ) : null}
                      </div>
                      <div className="agent-card-meta">
                        <span>{store.scope.label}</span>
                        <span>·</span>
                        <span>Owner {agent.ownerName}</span>
                        <span>·</span>
                        <span>{relativeTime(agent.lastActivityAt, store.now)}</span>
                      </div>
                      <div className="agent-card-outcome">
                        {latest ? (
                          <>
                            <span className="flex flex-wrap items-center gap-1.5">
                              <RunStatusPill status={latest.status} />
                              <span className="font-medium text-foreground">{latest.title}</span>
                            </span>
                            <span className="mt-1 block">{latest.outcome ?? latest.summary ?? "No outcome yet"}</span>
                          </>
                        ) : (
                          "No runs yet. Test it before activation or assign a request."
                        )}
                      </div>
                      {agentPending > 0 ? (
                        <p className="flex items-center gap-1.5 text-xs text-[color:var(--status-warning,#b27a1e)]">
                          <ShieldCheck className="size-3.5" />
                          {agentPending} pending approval{agentPending === 1 ? "" : "s"}
                        </p>
                      ) : null}
                      {attention.length ? (
                        <p className="text-[11px] text-muted-foreground">{attention.join(" · ")}</p>
                      ) : null}
                      <div className="agent-card-actions">
                        <Button size="sm" onClick={() => openAgent(agent.id)}>
                          Open
                          <ArrowRight className="size-3.5" />
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => setTestAgent(agent)}>
                          <Play className="size-3.5" />
                          Test
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => navigate(`${agentDetailPath(store.scope, agent.id)}?tab=chat`)}
                        >
                          <Sparkles className="size-3.5" />
                          Ask
                        </Button>
                        {store.scope.canManage ? (
                          <details className="agent-card-more relative ml-auto">
                            <summary className="lab-glass-btn inline-flex min-h-8 cursor-pointer list-none items-center rounded-md border border-border px-2 text-xs font-medium hover:bg-secondary">
                              More
                            </summary>
                            <div className="absolute right-0 z-20 mt-1 grid w-48 gap-1 rounded-lg border bg-popover p-1.5 text-xs shadow-lg">
                              <button
                                type="button"
                                className="flex items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-secondary"
                                onClick={() => {
                                  if (agent.status === "paused") void resume(agent);
                                  else if (agent.status === "active") void pause(agent);
                                  else if (agent.status === "archived") toast.info("Archived agents cannot be resumed.");
                                  else navigate(`${agentEditPath(store.scope, agent.id)}?step=test&new=1`);
                                }}
                              >
                                {agent.status === "paused" ? (
                                  <Play className="size-3.5" />
                                ) : agent.status === "active" ? (
                                  <Pause className="size-3.5" />
                                ) : (
                                  <Play className="size-3.5" />
                                )}
                                {agent.status === "paused"
                                  ? "Resume"
                                  : agent.status === "active"
                                    ? "Pause"
                                    : agent.status === "archived"
                                      ? "Archived"
                                      : "Test & activate"}
                              </button>
                              <button
                                type="button"
                                className="flex items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-secondary"
                                onClick={() => void duplicate(agent)}
                              >
                                <Copy className="size-3.5" />
                                Duplicate
                              </button>
                              <button
                                type="button"
                                className="flex items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-secondary"
                                onClick={() => void saveTemplate(agent)}
                              >
                                <FileText className="size-3.5" />
                                Save as template
                              </button>
                              <button
                                type="button"
                                className="flex items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-secondary"
                                onClick={() => navigate(`${agentEditPath(store.scope, agent.id)}?step=identity`)}
                              >
                                <Check className="size-3.5" />
                                Edit configuration
                              </button>
                              {agent.status !== "archived" ? (
                                <button
                                  type="button"
                                  className="flex items-center gap-2 rounded px-2 py-1.5 text-left text-destructive hover:bg-secondary"
                                  onClick={() => void archive(agent)}
                                >
                                  <AlertTriangle className="size-3.5" />
                                  Archive
                                </button>
                              ) : null}
                            </div>
                          </details>
                        ) : null}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}

        {tab === "templates" ? (
          <TemplatesTab onUse={useTemplate} onOpen={setDetailTemplate} />
        ) : null}

        {tab === "activity" ? (
          <div className="lab-section-stack">
            <div className="lab-glass-card space-y-3">
              <AgentSectionHeader
                title="Workspace activity"
                detail="Runs, outcomes, approvals, failures and simulated usage across agents."
              />
              <div className="flex flex-wrap items-end gap-2">
                <label className="agent-field">
                  Agent
                  <select
                    className={fieldClass}
                    value={activityAgent}
                    onChange={(event) => setActivityAgent(event.target.value)}
                  >
                    <option value="all">All agents</option>
                    {visibleAgents.map((agent) => (
                      <option key={agent.id} value={agent.id}>
                        {agent.name || "Draft"}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="agent-field">
                  Requester
                  <select
                    className={fieldClass}
                    value={activityRequester}
                    onChange={(event) => setActivityRequester(event.target.value)}
                  >
                    <option value="all">All requesters</option>
                    {requesters.map((requester) => (
                      <option key={requester} value={requester}>
                        {requester}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="agent-field">
                  Run status
                  <select
                    className={fieldClass}
                    value={activityStatus}
                    onChange={(event) => setActivityStatus(event.target.value)}
                  >
                    <option value="all">All statuses</option>
                    {["queued", "running", "awaiting_approval", "blocked", "completed", "failed", "cancelled", "handed_over"].map(
                      (status) => (
                        <option key={status} value={status}>
                          {status.replaceAll("_", " ")}
                        </option>
                      ),
                    )}
                  </select>
                </label>
                <label className="agent-field">
                  Date
                  <select
                    className={fieldClass}
                    value={activityRange}
                    onChange={(event) => setActivityRange(event.target.value)}
                  >
                    <option value="all">All time</option>
                    <option value="today">Today</option>
                    <option value="week">Last 7 days</option>
                    <option value="month">Last 30 days</option>
                  </select>
                </label>
                <LabSearch
                  value={activityQuery}
                  onChange={setActivityQuery}
                  placeholder="Search runs and activity…"
                  ariaLabel="Search activity"
                />
                <span className="ml-auto text-[11px] text-muted-foreground">
                  {recentRuns.length} run{recentRuns.length === 1 ? "" : "s"}
                </span>
              </div>
            </div>

            <section className="lab-glass-card space-y-3">
              <AgentSectionHeader title="Runs" detail="Each run links back to its source and output." />
              {recentRuns.length ? (
                <div className="divide-y">
                  {recentRuns.slice(0, 30).map((run) => (
                    <div key={run.id} className="flex flex-wrap items-start gap-3 py-3 text-xs">
                      <AgentAvatar name={run.agentName} size="sm" tone="slate" />
                      <div className="min-w-[200px] flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <strong className="text-sm text-foreground">{run.title}</strong>
                          <RunStatusPill status={run.status} />
                          <LabPill tone="neutral">{describeTriggerKind(run.trigger)}</LabPill>
                          {run.status === "awaiting_approval" ? (
                            <LabPill tone="warning">Needs review</LabPill>
                          ) : null}
                        </div>
                        <p className="mt-1 text-muted-foreground">
                          {run.agentName} · requested by {run.requester} · {formatDate(run.createdAt)}
                          {run.finishedAt ? ` · ${runDurationLabel(run)}` : ""}
                          {run.costMinor ? ` · ${formatSimulatedCost(run.costMinor)} simulated` : ""}
                        </p>
                        <p className="mt-1 text-muted-foreground">{run.outcome ?? run.summary ?? run.instruction}</p>
                        <RunOutputList outputs={run.outputs} />
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          {run.sourceRef?.href ? (
                            <Link to={run.sourceRef.href} className="font-medium text-primary hover:underline">
                              Open linked {run.sourceRef.kind} →
                            </Link>
                          ) : null}
                          <Link
                            to={`${agentDetailPath(store.scope, run.agentId)}?tab=activity&run=${encodeURIComponent(run.id)}`}
                            className="font-medium text-primary hover:underline"
                          >
                            Open run →
                          </Link>
                        </div>
                      </div>
                      <span className="text-right text-muted-foreground">
                        {run.status === "awaiting_approval"
                          ? `${run.actions.filter((action) => action.status === "pending" && action.requiresApproval).length} pending`
                          : ""}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="py-4 text-sm text-muted-foreground">No runs match these filters.</p>
              )}
            </section>

            <section className="lab-glass-card space-y-3">
              <AgentSectionHeader title="Activity history" detail="Attempts, changes, approvals, failures and costs." />
              {activityEvents.length ? (
                <div className="divide-y">
                  {activityEvents.map((event) => (
                    <div key={event.id} className="flex flex-wrap items-start gap-2 py-2.5 text-xs">
                      <Clock3 className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                      <span className="min-w-[180px] flex-1">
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
                        <span className="mt-0.5 block text-muted-foreground">
                          {event.detail ?? ""}
                        </span>
                        <span className="mt-0.5 block text-[11px] text-muted-foreground">
                          {event.actor} · {formatDate(event.at)}
                          {event.agentId
                            ? ` · ${store.agents.find((agent) => agent.id === event.agentId)?.name ?? event.agentName ?? "agent"}`
                            : ""}
                        </span>
                      </span>
                      {event.runId ? (
                        <Link
                          to={`${agentDetailPath(store.scope, event.agentId ?? activityAgent)}?tab=activity&run=${encodeURIComponent(event.runId)}`}
                          className="text-primary hover:underline"
                        >
                          View run →
                        </Link>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="py-4 text-sm text-muted-foreground">No activity matches these filters.</p>
              )}
            </section>
          </div>
        ) : null}

        {tab === "approvals" ? <ApprovalsPanel /> : null}
      </LabPage>

      <AgentTestDialog
        open={Boolean(testAgent)}
        onOpenChange={(open) => {
          if (!open) setTestAgent(null);
        }}
        agent={testAgent}
        customTemplates={store.customTemplates}
      />
      <TemplateDetails
        template={detailTemplate}
        onClose={() => setDetailTemplate(null)}
        onUse={useTemplate}
      />
    </LabPageLayout>
  );
}
