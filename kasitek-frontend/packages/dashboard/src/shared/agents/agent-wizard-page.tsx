import * as React from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import { Input } from "@kasitek-labs/ui/input";
import { Textarea } from "@kasitek-labs/ui/textarea";
import {
  LabPage,
  LabPageLayout,
  LabPill,
} from "@/shared/components/lab-page";
import { useDemoStore } from "@/shared/store/demo-store";
import {
  AlertTriangle,
  AnalyticsIcon,
  ArrowLeft,
  ArrowRight,
  BookingsIcon,
  Bot,
  CalendarDays,
  CampaignsIcon,
  Check,
  Clock3,
  ContactsIcon,
  ContentIcon,
  CreditCard,
  FileText,
  InboxIcon,
  Info,
  Play,
  Plus,
  ShieldCheck,
  Sparkles,
  Tag,
  TasksIcon,
  TemplatesIcon,
  Trash2,
} from "@/shared/icons";

import { useAgentsStore } from "./agents-store";
import { AgentAvatar } from "./components";
import { AgentTestDialog, buildPreviewForAgent } from "./agent-test-dialog";
import { agentDetailPath, agentEditPath, agentHubPath } from "./routes";
import {
  buildTestPreview,
  createKnowledgeCatalog,
  inferAgentFromPrompt,
  ownerChangeError,
  validateAgentConfig,
} from "./policy";
import {
  customerFacingTemplates,
  levelLabelFor,
  templateById,
  templatesForCategory,
} from "./templates";
import {
  AGENT_AUTONOMY_OPTIONS,
  AGENT_TOOL_GROUPS,
  autonomyFor,
  grantsWithToolToggled,
  isToolEnabled,
  knowledgeWithToolToggled,
  type AgentToolDefinition,
  type AgentToolId,
} from "./tools";
import {
  AGENT_CONDITION_LABELS,
  AGENT_EVENT_LABELS,
  describeTriggerKind,
  planPreviewActions,
} from "./run-engine";
import { describeTrigger, nextScheduleRun } from "./policy";
import { availableTimeZones } from "../lib/timezone";
import type {
  AgentAutonomy,
  AgentKnowledgeKind,
  AgentRecord,
  AgentTestPreview,
  AgentTrigger,
  AgentTriggerKind,
} from "./types";

const STEPS = [
  { id: "identity", label: "1 · Identity" },
  { id: "knowledge", label: "2 · Knowledge" },
  { id: "tools", label: "3 · Tools" },
  { id: "triggers", label: "4 · Triggers" },
  { id: "test", label: "5 · Test & activate" },
] as const;

type StepId = (typeof STEPS)[number]["id"];

const TOOL_ICONS: Record<AgentToolId, React.ComponentType<{ className?: string }>> = {
  campaigns: CampaignsIcon,
  content_studio: ContentIcon,
  templates: TemplatesIcon,
  analytics: AnalyticsIcon,
  inbox: InboxIcon,
  contacts: ContactsIcon,
  bookings: BookingsIcon,
  tasks: TasksIcon,
  calendar: CalendarDays,
  files: FileText,
  products: Tag,
  orders: CreditCard,
};

const fieldClass =
  "h-9 min-w-0 w-full rounded-md border bg-background px-2.5 text-xs text-foreground outline-none focus-visible:border-ring disabled:opacity-50";

function cleanAgentForStore(agent: AgentRecord): Partial<AgentRecord> {
  const {
    id: _id,
    schema: _schema,
    status: _status,
    configRevision: _configRevision,
    activeRevision: _activeRevision,
    createdAt: _createdAt,
    updatedAt: _updatedAt,
    activatedAt: _activatedAt,
    pausedAt: _pausedAt,
    archivedAt: _archivedAt,
    lastActivityAt: _lastActivityAt,
    lastTestedAt: _lastTestedAt,
    initials: _initials,
    tone: _tone,
    ...rest
  } = agent;
  return rest;
}

export function AgentNewPage() {
  const store = useAgentsStore();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const initialPath = params.get("path");
  const [path, setPath] = React.useState<"template" | "describe" | "blank" | null>(
    initialPath === "template" || initialPath === "describe" || initialPath === "blank"
      ? initialPath
      : null,
  );
  const [prompt, setPrompt] = React.useState("");
  const [category, setCategory] = React.useState<"all" | "marketing" | "sales" | "customer_experience" | "operations" | "agency">("all");

  const base = agentHubPath(store.scope);
  const canCreate = store.scope.canCreate && !store.scope.isReviewer;
  const inference = React.useMemo(() => {
    if (!prompt.trim()) return null;
    return inferAgentFromPrompt(prompt, {
      timezone: store.scope.timezone,
      scopeKind: store.scope.kind,
      customTemplates: store.customTemplates,
    });
  }, [prompt, store.scope.timezone, store.scope.kind, store.customTemplates]);

  function startTemplate(templateId: string) {
    const result = store.createDraftFromTemplate(templateId);
    if (!result.ok || !result.id) {
      toast.error(result.error ?? "Could not start from this template.");
      return;
    }
    navigate(`${agentEditPath(store.scope, result.id)}?step=identity&new=1`);
  }

  function startDescribe() {
    if (!prompt.trim()) {
      toast.error("Describe the job this agent should do.");
      return;
    }
    const result = store.createDraftFromPrompt(prompt.trim());
    if (!result.ok || !result.id) {
      toast.error(result.error ?? "Could not create the draft.");
      return;
    }
    toast.success(
      result.inference?.supported
        ? `Draft prepared from ${result.inference.templateId ? "a matching template" : "your description"}.`
        : "Draft created with your description. Continue with manual configuration.",
    );
    navigate(`${agentEditPath(store.scope, result.id)}?step=identity&new=1`);
  }

  function startBlank() {
    const result = store.createBlankDraft();
    if (!result.ok || !result.id) {
      toast.error(result.error ?? "Could not create a blank draft.");
      return;
    }
    navigate(`${agentEditPath(store.scope, result.id)}?step=identity&new=1`);
  }

  if (!canCreate) {
    return (
      <LabPageLayout>
        <LabPage
          className="agent-wizard"
          title="Create agent"
          description="Only a workspace owner or admin can create and configure agents."
          backHref={base}
          backLabel="Agents"
        >
          <div className="lab-glass-card flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
            <span>You can still run active agents and review assigned work.</span>
            <Button variant="outline" asChild>
              <Link to={base}>Back to agents</Link>
            </Button>
          </div>
        </LabPage>
      </LabPageLayout>
    );
  }

  return (
    <LabPageLayout>
      <LabPage
        className="agent-wizard"
        title="Create agent"
        description={`${store.scope.label} · choose a starting point, then edit one shared draft.`}
        backHref={base}
        backLabel="Agents"
      >
        {!path ? (
          <div className="grid gap-3 md:grid-cols-3">
            <button
              type="button"
              className="lab-glass-card agent-card text-left"
              onClick={() => setPath("template")}
            >
              <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <FileText className="size-4 text-primary" />
                Start from a template
              </span>
              <span className="text-xs text-muted-foreground">
                Use a working preset for content, campaigns, sales, customer experience, operations
                or agency work.
              </span>
              <span className="text-xs font-medium text-primary">Browse templates →</span>
            </button>
            <button
              type="button"
              className="lab-glass-card agent-card text-left"
              onClick={() => setPath("describe")}
            >
              <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Sparkles className="size-4 text-primary" />
                Describe the job
              </span>
              <span className="text-xs text-muted-foreground">
                Write what the agent should do in plain language. We’ll infer responsibilities,
                schedule and missing details.
              </span>
              <span className="text-xs font-medium text-primary">Describe the job →</span>
            </button>
            <button
              type="button"
              className="lab-glass-card agent-card text-left"
              onClick={() => setPath("blank")}
            >
              <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Bot className="size-4 text-primary" />
                Start blank
              </span>
              <span className="text-xs text-muted-foreground">
                Configure identity, knowledge, access and triggers manually with least privilege.
              </span>
              <span className="text-xs font-medium text-primary">Start blank →</span>
            </button>
          </div>
        ) : null}

        {path === "template" ? (
          <div className="lab-section-stack">
            <div className="lab-glass-card flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Template categories">
                {(["all", "marketing", "sales", "customer_experience", "operations", "agency"] as const).map(
                  (item) => (
                    <button
                      key={item}
                      type="button"
                      role="tab"
                      aria-selected={category === item}
                      className={`lab-tab${category === item ? " is-active" : ""}`}
                      onClick={() => setCategory(item)}
                    >
                      {item === "all" ? "All" : item.replace("_", " ")}
                    </button>
                  ),
                )}
              </div>
              <Button variant="ghost" size="sm" onClick={() => setPath(null)}>
                <ArrowLeft className="size-3.5" />
                All starting points
              </Button>
            </div>
            <div className="agent-grid">
              {templatesForCategory(category, store.customTemplates).map((template) => (
                <article className="lab-glass-card agent-template-card" key={template.id}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2">
                      <AgentAvatar name={template.name} tone="slate" size="sm" />
                      <div>
                        <strong className="block text-sm text-foreground">{template.name}</strong>
                        <span className="text-xs text-muted-foreground">{template.role}</span>
                      </div>
                    </div>
                    {template.custom ? <LabPill tone="info">Workspace</LabPill> : null}
                  </div>
                  <p className="text-xs text-muted-foreground">{template.summary}</p>
                  <Button size="sm" className="mt-auto self-start" onClick={() => startTemplate(template.id)}>
                    Use template
                  </Button>
                </article>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              Customer-facing agents use a separate test-channel prototype on the Templates tab.
            </p>
            <div className="agent-grid">
              {customerFacingTemplates(store.customTemplates).map((template) => (
                <article className="lab-glass-card agent-template-card" key={template.id}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2">
                      <AgentAvatar name={template.name} tone="violet" size="sm" />
                      <div>
                        <strong className="block text-sm text-foreground">{template.name}</strong>
                        <span className="text-xs text-muted-foreground">{template.role}</span>
                      </div>
                    </div>
                    <LabPill tone="warning">Prototype</LabPill>
                  </div>
                  <p className="text-xs text-muted-foreground">{template.summary}</p>
                  <Button size="sm" variant="outline" className="mt-auto self-start" onClick={() => startTemplate(template.id)}>
                    Start prototype
                  </Button>
                </article>
              ))}
            </div>
          </div>
        ) : null}

        {path === "describe" ? (
          <div className="lab-section-stack">
            <div className="lab-glass-card space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">Describe the job</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Example: “Prepare three Instagram and Facebook posts every Monday using our
                    brand kit and send them to me for approval.”
                  </p>
                </div>
                <Button variant="ghost" size="sm" onClick={() => setPath(null)}>
                  <ArrowLeft className="size-3.5" />
                  All starting points
                </Button>
              </div>
              <Textarea
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                placeholder="What should this agent do, when, and what needs your approval?"
                className="min-h-24"
                aria-label="Describe the agent job"
              />
              <div className="flex flex-wrap items-center gap-2">
                <Button onClick={startDescribe} disabled={!prompt.trim()}>
                  Create draft
                </Button>
                <Button variant="outline" onClick={() => setPath("blank")}>
                  Start blank instead
                </Button>
              </div>
            </div>
            {inference ? (
              <section className="lab-glass-card space-y-2" aria-label="Inferred setup">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-foreground">
                    {inference.supported ? "Inferred setup" : "Manual configuration needed"}
                  </h3>
                  <LabPill tone={inference.supported ? "success" : "warning"}>
                    {inference.supported ? "Supported prompt" : "Prompt kept as brief"}
                  </LabPill>
                </div>
                {inference.supported ? (
                  <>
                    <p className="text-xs text-muted-foreground">
                      Suggested role: <strong className="text-foreground">{inference.name}</strong> · {inference.role}
                    </p>
                    <ul className="agent-mini-list">
                      {inference.responsibilities.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                    {inference.triggers
                      .filter((trigger) => trigger.kind !== "on_request")
                      .map((trigger, index) => (
                        <p key={`${trigger.kind}_${index}`} className="text-xs text-muted-foreground">
                          Proposed trigger: {trigger.label}
                          {trigger.schedule
                            ? ` · ${trigger.schedule.cadence} at ${trigger.schedule.time} (${trigger.schedule.timezone})`
                            : ""}
                        </p>
                      ))}
                  </>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Your description is kept as the agent brief. After creating the draft you can
                    add responsibilities, knowledge, permissions and triggers manually. No inert
                    template will be created.
                  </p>
                )}
                {inference.notes.map((note) => (
                  <p key={note} className="text-xs text-muted-foreground">
                    • {note}
                  </p>
                ))}
                {inference.missingInformation.length ? (
                  <div className="rounded-lg border border-[color-mix(in_srgb,#c2902f_40%,var(--lab-line))] bg-[color-mix(in_srgb,#c2902f_8%,transparent)] p-2.5 text-xs">
                    <strong className="flex items-center gap-1.5 text-foreground">
                      <AlertTriangle className="size-3.5" /> Missing information
                    </strong>
                    <ul className="agent-mini-list mt-1">
                      {inference.missingInformation.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </section>
            ) : null}
          </div>
        ) : null}

        {path === "blank" ? (
          <div className="lab-glass-card space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-foreground">Start blank</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Starts as a draft with least privilege. No read, draft or external action is
                  suggested until you configure it.
                </p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setPath(null)}>
                <ArrowLeft className="size-3.5" />
                All starting points
              </Button>
            </div>
            <Button onClick={startBlank}>
              <Plus className="size-4" />
              Create blank draft
            </Button>
          </div>
        ) : null}
      </LabPage>
    </LabPageLayout>
  );
}

function DraftKeyLabel({ kind }: { kind: AgentRecord["knowledge"][number]["visibility"] }) {
  return (
    <LabPill tone="neutral">
      {kind === "client" ? "Client-scoped" : kind === "personal" ? "Personal" : "Workspace"}
    </LabPill>
  );
}

export function AgentEditPage() {
  const store = useAgentsStore();
  const navigate = useNavigate();
  const { agentId } = useParams();
  const [params, setParams] = useSearchParams();
  const { confirm } = useConfirmationDialog();
  const demo = useDemoStore();
  const agent = store.agents.find((item) => item.id === agentId);
  const draftKey = agent
    ? `kasitek:sim-draft:agent-config:${store.scope.key}:${agent.id}`
    : "";
  const stepParam = params.get("step");
  const resolvedStepParam = stepParam === "access" ? "tools" : stepParam;
  const step: StepId = STEPS.some((item) => item.id === resolvedStepParam)
    ? (resolvedStepParam as StepId)
    : "identity";
  const isDraft = agent?.status === "draft";

  const [working, setWorking] = React.useState<AgentRecord | null>(() => {
    if (!agent) return null;
    if (agent.status === "draft") return structuredClone(agent);
    try {
      const raw = window.localStorage.getItem(draftKey);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<AgentRecord>;
        if (saved && saved.id === agent.id) {
          return {
            ...structuredClone(agent),
            ...saved,
            id: agent.id,
            status: agent.status,
            product: agent.product,
            workspaceId: agent.workspaceId,
            scopeKind: agent.scopeKind,
          } as AgentRecord;
        }
      }
    } catch {
      // Ignore damaged local draft copies.
    }
    return structuredClone(agent);
  });
  const [preview, setPreview] = React.useState<AgentTestPreview | null>(null);
  const [testInput, setTestInput] = React.useState(
    () => templateById(agent?.templateId, store.customTemplates)?.sampleInput ?? "",
  );
  const [previewSource, setPreviewSource] = React.useState<string | null>(null);
  const [savedAt, setSavedAt] = React.useState<number | null>(null);
  const [workingError, setWorkingError] = React.useState("");

  React.useEffect(() => {
    if (!agent) return;
    setWorking((current) => {
      if (!current) return structuredClone(agent);
      if (agent.status === "draft") return structuredClone(agent);
      return current;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agent?.id]);

  React.useEffect(() => {
    if (!agent || agent.status !== "draft" || !working) return;
    if (
      JSON.stringify(cleanAgentForStore(working)) !==
      JSON.stringify(cleanAgentForStore(agent))
    ) {
      setWorking(structuredClone(agent));
    }
  }, [agent, working]);

  React.useEffect(() => {
    if (!agent || !working || agent.status === "draft") return;
    try {
      if (JSON.stringify(working) === JSON.stringify(agent)) {
        window.localStorage.removeItem(draftKey);
      } else {
        window.localStorage.setItem(
          draftKey,
          JSON.stringify({ ...cleanAgentForStore(working), id: agent.id }),
        );
      }
    } catch {
      // Local working copy stays in memory.
    }
  }, [working, agent, draftKey]);

  if (!agent || !working) {
    return (
      <LabPageLayout>
        <LabPage
          className="agent-wizard"
          title="Agent unavailable"
          description="This agent does not exist in the selected workspace."
          backHref={agentHubPath(store.scope)}
          backLabel="Agents"
        />
      </LabPageLayout>
    );
  }

  if (!store.scope.canManage || store.scope.isReviewer) {
    return (
      <LabPageLayout>
        <LabPage
          className="agent-wizard"
          title={`Edit ${agent.name || "agent"}`}
          description="Only a workspace owner or admin can edit agent configuration."
          backHref={agentDetailPath(store.scope, agent.id)}
          backLabel={agent.name || "Agent"}
        >
          <div className="lab-glass-card flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
            <span>You can view the agent and run permitted work.</span>
            <Button variant="outline" asChild>
              <Link to={agentDetailPath(store.scope, agent.id)}>Back to agent</Link>
            </Button>
          </div>
        </LabPage>
      </LabPageLayout>
    );
  }

  const template = templateById(working.templateId, store.customTemplates);
  const inference =
    working.creationPath === "describe" && working.promptSeed
      ? inferAgentFromPrompt(working.promptSeed, {
          timezone: store.scope.timezone,
          scopeKind: store.scope.kind,
          customTemplates: store.customTemplates,
        })
      : null;
  const validation = validateAgentConfig(working, {
    customTemplates: store.customTemplates,
    scopeTimezone: store.scope.timezone,
    currentStatus: agent.status,
  });
  const ownerError = ownerChangeError(agent, working.ownerName, store.runs);
  const autonomy = autonomyFor(working);
  const ownerOptions = Array.from(
    new Set([
      store.scope.accountName,
      ...demo.activeMembers.map((member) => member.account.name),
      working.ownerName,
    ]),
  );

  function setStep(next: StepId) {
    const nextParams = new URLSearchParams(params);
    nextParams.set("step", next);
    setParams(nextParams);
  }

  function patchWorking(patch: Partial<AgentRecord>, options?: { localOnly?: boolean }) {
    if (!working) return;
    const next = { ...working, ...patch } as AgentRecord;
    setWorking(next);
    setWorkingError("");
    if (agent?.status === "draft" && !options?.localOnly) {
      const result = store.updateAgent(agent.id, patch, {
        silent: true,
        bumpRevision: false,
        invalidateApprovals: false,
      });
      if (!result.ok) {
        toast.error(result.error ?? "Could not save the draft.");
      } else {
        setSavedAt(Date.now());
      }
    }
  }

  function updateResponsibilities(next: string[]) {
    patchWorking({ responsibilities: next });
  }

  function updateAutonomy(next: AgentAutonomy) {
    patchWorking({ autonomy: next });
  }

  function toggleTool(tool: AgentToolDefinition, enabled: boolean) {
    if (!working) return;
    const patch: Partial<AgentRecord> = {};
    if (tool.actions.length) {
      patch.grants = grantsWithToolToggled(working.grants, tool, enabled, {
        template,
        autonomy,
      });
    }
    if (tool.knowledgeKinds.length) {
      let nextKnowledge = knowledgeWithToolToggled(working.knowledge, tool, enabled);
      if (enabled) {
        const missingKinds = tool.knowledgeKinds.filter(
          (kind) => !nextKnowledge.some((source) => source.kind === kind),
        );
        if (missingKinds.length) {
          const catalog = createKnowledgeCatalog({
            scopeKind: store.scope.kind,
            workspaceLabel: store.scope.label,
            workspaceId: store.scope.workspaceId,
            clientId: store.scope.clientId,
            timezone: store.scope.timezone,
          });
          nextKnowledge = [
            ...nextKnowledge,
            ...catalog
              .filter((source) => missingKinds.includes(source.kind))
              .map((source) => ({ ...source, enabled: true })),
          ];
        }
      }
      patch.knowledge = nextKnowledge;
    }
    patchWorking(patch);
  }

  function updateTrigger(triggerId: string, patch: Partial<AgentTrigger>) {
    if (!working) return;
    patchWorking({
      triggers: working.triggers.map((trigger) =>
        trigger.id === triggerId
          ? {
              ...trigger,
              ...patch,
              schedule:
                (patch.schedule ?? trigger.schedule) !== undefined
                  ? {
                      ...(patch.schedule ?? trigger.schedule)!,
                      timezone: store.scope.timezone,
                    }
                  : undefined,
            }
          : trigger,
      ),
    });
  }

  function addTrigger(kind: AgentTriggerKind) {
    if (!working) return;
    if (kind === "on_request" && working.triggers.some((trigger) => trigger.kind === "on_request")) {
      toast.info("On request is already enabled.");
      return;
    }
    const trigger: AgentTrigger = {
      id: `trigger_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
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
              timezone: store.scope.timezone,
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
    patchWorking({ triggers: [...working.triggers, trigger] });
  }

  function removeTrigger(triggerId: string) {
    if (!working) return;
    const remaining = working.triggers.filter((trigger) => trigger.id !== triggerId);
    if (!remaining.some((trigger) => trigger.enabled)) {
      toast.error("Keep at least one trigger enabled.");
      return;
    }
    patchWorking({ triggers: remaining });
  }

  function runTest() {
    if (!working) return;
    if (!testInput.trim()) {
      toast.error("Add a test request first.");
      return;
    }
    const result = buildPreviewForAgent(working, testInput.trim(), store.customTemplates);
    setPreview(result);
    if (template?.customerFacing) {
      patchWorking({
        prototype: {
          supportDays: working.prototype?.supportDays ?? [1, 2, 3, 4, 5],
          supportStart: working.prototype?.supportStart ?? "09:00",
          supportEnd: working.prototype?.supportEnd ?? "17:00",
          timezone: working.prototype?.timezone ?? store.scope.timezone,
          ...working.prototype,
          channelTestedAt: store.now,
        },
      });
    }
  }

  async function saveDraftOnly() {
    if (!working || !agent) return;
    if (agent.status === "draft") {
      const result = store.updateAgent(agent.id, cleanAgentForStore(working), {
        silent: true,
        bumpRevision: false,
        invalidateApprovals: false,
      });
      if (!result.ok) {
        toast.error(result.error ?? "Could not save the draft.");
        return;
      }
      setSavedAt(Date.now());
      toast.success("Draft saved.");
    } else {
      try {
        window.localStorage.setItem(
          draftKey,
          JSON.stringify({ ...cleanAgentForStore(working), id: agent.id }),
        );
        setSavedAt(Date.now());
        toast.success("Working copy saved in this browser. Activate or save the revision to publish it.");
      } catch {
        toast.error("Could not save the working copy in this browser.");
      }
    }
  }

  async function discardWorkingCopy() {
    if (!agent) return;
    const confirmed = await confirm({
      title: "Discard unsaved changes?",
      description: "The active configuration and existing approvals remain unchanged.",
      confirmLabel: "Discard",
      variant: "destructive",
    });
    if (!confirmed) return;
    try {
      window.localStorage.removeItem(draftKey);
    } catch {
      // ignore
    }
    setWorking(structuredClone(agent));
    setPreview(null);
    setWorkingError("");
    toast.info("Changes discarded.");
  }

  async function activateOrSaveRevision() {
    if (!working || !agent) return;
    if (!validation.valid || ownerError) {
      const messages = [...validation.errors, ...(ownerError ? [ownerError] : [])];
      setWorkingError(messages[0] ?? "Resolve the validation errors first.");
      toast.error(messages[0] ?? "Resolve the validation errors first.");
      return;
    }
    if (agent.status === "archived") {
      toast.error("Archived agents cannot be activated. Duplicate it into a new draft instead.");
      return;
    }
    if (agent.status === "draft") {
      const patch = cleanAgentForStore(working);
      const saved = store.updateAgent(agent.id, patch, {
        silent: true,
        bumpRevision: false,
        invalidateApprovals: false,
      });
      if (!saved.ok) {
        toast.error(saved.error ?? "Could not save the draft before activation.");
        return;
      }
      const activated = store.activateAgent(agent.id);
      if (!activated.ok) {
        const message = activated.errors[0] ?? "Could not activate the agent.";
        setWorkingError(message);
        toast.error(message);
        return;
      }
      toast.success(`${working.name || "Agent"} activated.`);
      navigate(agentDetailPath(store.scope, agent.id));
      return;
    }
    const savingActive = agent.status === "active";
    const confirmed = await confirm({
      title: savingActive
        ? `Save revision v${agent.configRevision + 1}?`
        : "Save agent changes?",
      description: savingActive
        ? `${working.name} · ${store.scope.label}. Existing pending approvals for this agent will be invalidated.`
        : `${working.name} · ${store.scope.label}. The agent stays paused and pending approvals are invalidated.`,
      confirmLabel: savingActive ? "Save revision" : "Save changes",
    });
    if (!confirmed) return;
    const result = store.updateAgent(agent.id, cleanAgentForStore(working), {
      invalidateApprovals: true,
      activateRevision: true,
      activityLabel: `Saved configuration revision · ${working.name || "agent"}`,
    });
    if (!result.ok) {
      setWorkingError(result.error ?? "Could not save the revision.");
      toast.error(result.error ?? "Could not save the revision.");
      return;
    }
    try {
      window.localStorage.removeItem(draftKey);
    } catch {
      // ignore
    }
    toast.success(savingActive ? "Configuration revision saved." : "Agent saved.");
    navigate(agentDetailPath(store.scope, agent.id));
  }

  const nextStep = () => {
    const index = STEPS.findIndex((item) => item.id === step);
    if (index >= 0 && index < STEPS.length - 1) setStep(STEPS[index + 1].id);
  };
  const previousStep = () => {
    const index = STEPS.findIndex((item) => item.id === step);
    if (index > 0) setStep(STEPS[index - 1].id);
  };
  const showingErrors = step === "test";

  return (
    <LabPageLayout>
      <LabPage
        className="agent-wizard"
        title={agent.status === "draft" ? `Configure ${working.name || "new agent"}` : `Edit ${working.name}`}
        description={`${store.scope.label} · ${template?.name ?? (working.templateId ? "Template" : "Custom configuration")} · ${
          agent.status === "draft"
            ? "Draft · saved automatically"
            : `Active configuration v${agent.activeRevision ?? agent.configRevision} · editing v${working.configRevision + 1}`
        }`}
        backHref={agentDetailPath(store.scope, agent.id)}
        backLabel={working.name || "Agent"}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <LabPill tone={validation.valid && !ownerError ? "success" : "warning"}>
              {validation.valid && !ownerError ? "Valid configuration" : `${validation.errors.length + (ownerError ? 1 : 0)} issue${validation.errors.length + (ownerError ? 1 : 0) === 1 ? "" : "s"}`}
            </LabPill>
            {savedAt || agent.status === "draft" ? (
              <span className="text-[11px] text-muted-foreground">
                {agent.status === "draft" ? "Draft saved" : "Working copy saved locally"}
              </span>
            ) : (
              <span className="text-[11px] text-muted-foreground">Unsaved revision</span>
            )}
          </div>
        }
        toolbar={
          <div className="agent-wizard-steps" role="tablist" aria-label="Agent setup steps">
            {STEPS.map((item) => {
              const active = item.id === step;
              const index = STEPS.findIndex((entry) => entry.id === item.id);
              const currentIndex = STEPS.findIndex((entry) => entry.id === step);
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`agent-wizard-step${active ? " is-active" : ""}${index < currentIndex ? " is-done" : ""}`}
                  onClick={() => setStep(item.id)}
                >
                  {index < currentIndex ? <Check className="size-3" /> : null}
                  {item.label}
                </button>
              );
            })}
          </div>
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

        {workingError ? (
          <div role="alert" className="mb-4 flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            <span>{workingError}</span>
          </div>
        ) : null}

        {template?.customerFacing && step !== "test" ? (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-[var(--lab-line)] bg-secondary/30 p-3 text-xs text-muted-foreground">
            <Info className="mt-0.5 size-3.5 shrink-0" />
            <span>
              Customer-facing prototype. Replies and bookings stay in a simulated test channel and
              stay inactive until tested and explicitly activated on the final step.
            </span>
          </div>
        ) : null}

        {step === "identity" ? (
          <div className="lab-section-stack">
            {inference ? (
              <div className="lab-glass-card space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-sm text-foreground">Your original description</strong>
                  <LabPill tone={inference.supported ? "info" : "warning"}>
                    {inference.supported ? "Mapped to a preset" : "Manual configuration"}
                  </LabPill>
                </div>
                <p className="text-xs text-muted-foreground">“{working.promptSeed}”</p>
                {inference.notes.map((note) => (
                  <p key={note} className="text-xs text-muted-foreground">• {note}</p>
                ))}
                {inference.missingInformation.length ? (
                  <p className="text-xs text-[color:var(--status-warning,#b27a1e)]">
                    Missing: {inference.missingInformation.join(" ")}
                  </p>
                ) : null}
              </div>
            ) : null}
            <div className="lab-glass-card space-y-4">
              <div className="agent-form-grid">
                <label className="agent-field">
                  Agent name
                  <Input
                    value={working.name}
                    onChange={(event) => patchWorking({ name: event.target.value, initials: agentInitialsSafe(event.target.value) })}
                    placeholder="e.g. Maya"
                    aria-label="Agent name"
                  />
                </label>
                <label className="agent-field">
                  Role
                  <Input
                    value={working.role}
                    onChange={(event) => patchWorking({ role: event.target.value })}
                    placeholder="e.g. Content Creator"
                    aria-label="Agent role"
                  />
                </label>
                <label className="agent-field">
                  Owner
                  <select
                    className={fieldClass}
                    value={working.ownerName}
                    onChange={(event) => patchWorking({ ownerName: event.target.value })}
                    aria-label="Agent owner"
                  >
                    {ownerOptions.map((name) => (
                      <option key={name} value={name}>{name}</option>
                    ))}
                  </select>
                  {ownerError ? (
                    <span className="text-[11px] text-destructive">{ownerError}</span>
                  ) : activeOwnerHint(agent, working.ownerName) ? (
                    <span className="text-[11px] text-muted-foreground">{activeOwnerHint(agent, working.ownerName)}</span>
                  ) : null}
                </label>
                <div className="agent-field">
                  Scope
                  <div className="flex min-h-9 min-w-0 items-center gap-1.5 rounded-md border bg-secondary/25 px-2.5 py-1.5 text-xs text-foreground">
                    <LockIcon />
                    <span className="min-w-0 break-words">{scopeLabel(store.scope)}</span>
                  </div>
                </div>
              </div>
              <fieldset className="agent-autonomy">
                <legend>Autonomy</legend>
                <div className="agent-autonomy-options">
                  {AGENT_AUTONOMY_OPTIONS.map((option) => {
                    const checked = autonomy === option.id;
                    return (
                      <label
                        key={option.id}
                        className={`agent-autonomy-option${checked ? " is-selected" : ""}`}
                      >
                        <input
                          type="radio"
                          name="agent-autonomy"
                          value={option.id}
                          checked={checked}
                          onChange={() => updateAutonomy(option.id)}
                          aria-label={option.label}
                        />
                        <span className="min-w-0">
                          <strong>{option.label}</strong>
                          <span className="agent-autonomy-description">{option.description}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
              <div className="space-y-2">
                <span className="text-xs font-medium text-foreground">Responsibilities</span>
                <div className="space-y-2">
                  {working.responsibilities.map((item, index) => (
                    <div key={`resp_${index}`} className="flex items-center gap-2">
                      <Input
                        value={item}
                        aria-label={`Responsibility ${index + 1}`}
                        onChange={(event) => {
                          const next = [...working.responsibilities];
                          next[index] = event.target.value;
                          updateResponsibilities(next);
                        }}
                      />
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Remove responsibility ${index + 1}`}
                        onClick={() =>
                          updateResponsibilities(working.responsibilities.filter((_, i) => i !== index))
                        }
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => updateResponsibilities([...working.responsibilities, ""])}
                >
                  <Plus className="size-3.5" />
                  Add responsibility
                </Button>
              </div>
              <label className="agent-field">
                Instructions
                <Textarea
                  value={working.instructions}
                  onChange={(event) => patchWorking({ instructions: event.target.value })}
                  placeholder="What should the agent always do, and what must it never do?"
                  className="min-h-24"
                  aria-label="Agent instructions"
                />
              </label>
            </div>
          </div>
        ) : null}

        {step === "knowledge" ? (
          <div className="lab-section-stack">
            <div className="lab-glass-card space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">Knowledge sources</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Knowledge is scoped to {store.scope.label}. No live fetching and no records from
                    other clients.
                  </p>
                </div>
                {template ? (
                  <LabPill tone="neutral">Template: {template.name}</LabPill>
                ) : null}
              </div>
              <div className="space-y-2">
                {working.knowledge.map((source) => {
                  const required = template?.requiredKnowledge.includes(
                    source.kind as AgentKnowledgeKind,
                  );
                  const stateTone =
                    source.state === "connected"
                      ? "success"
                      : source.state === "revoked"
                        ? "danger"
                        : "warning";
                  return (
                    <div
                      key={source.id}
                      className="rounded-lg border border-[var(--lab-line)] p-3"
                      data-knowledge-kind={source.kind}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <label className="flex min-w-0 cursor-pointer items-start gap-2.5 text-xs">
                          <input
                            type="checkbox"
                            className="mt-0.5 size-4"
                            checked={source.enabled}
                            onChange={(event) =>
                              patchWorking({
                                knowledge: working.knowledge.map((item) =>
                                  item.id === source.id
                                    ? { ...item, enabled: event.target.checked }
                                    : item,
                                ),
                              })
                            }
                            aria-label={`Enable ${source.label}`}
                          />
                          <span className="min-w-0">
                            <span className="flex flex-wrap items-center gap-1.5">
                              <strong className="text-sm text-foreground">{source.label}</strong>
                              {required ? <LabPill tone="warning">Required</LabPill> : null}
                              <LabPill tone={stateTone}>{source.state}</LabPill>
                              <DraftKeyLabel kind={source.visibility} />
                            </span>
                            <span className="mt-0.5 block text-muted-foreground">{source.detail}</span>
                            <span className="mt-0.5 block text-[11px] text-muted-foreground">
                              Freshness: {source.freshness}
                            </span>
                          </span>
                        </label>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setPreviewSource((current) => (current === source.id ? null : source.id))
                          }
                        >
                          {previewSource === source.id ? "Hide preview" : "Preview"}
                        </Button>
                      </div>
                      {previewSource === source.id ? (
                        <div className="mt-3 rounded-md border border-[var(--lab-line)] bg-secondary/25 p-2.5 text-[11px] text-muted-foreground">
                          {source.state === "connected" && source.preview.length ? (
                            <>
                              <strong className="block text-foreground">Available information preview</strong>
                              <ul className="agent-mini-list mt-1">
                                {source.preview.map((line) => (
                                  <li key={line}>{line}</li>
                                ))}
                              </ul>
                              <p className="mt-1">
                                Preview limited to {store.scope.label}. Forbidden records and other
                                clients are not exposed.
                              </p>
                            </>
                          ) : (
                            <span>
                              No information is available while this source is {source.state}. No
                              live fetch is attempted.
                            </span>
                          )}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : null}

        {step === "tools" ? (
          <section className="lab-glass-card agent-tools-card" aria-label="Tools">
            <h2 className="text-sm font-semibold text-foreground">Tools</h2>
            <div className="agent-tool-groups">
              {AGENT_TOOL_GROUPS.map((group) => (
                <section
                  key={group.id}
                  className="agent-tool-group"
                  aria-labelledby={`agent-tool-group-${group.id}`}
                >
                  <h3
                    id={`agent-tool-group-${group.id}`}
                    className="agent-tool-group-title"
                  >
                    {group.label}
                  </h3>
                  <div className="agent-tool-rows">
                    {group.tools.map((tool) => {
                      const ToolIcon = TOOL_ICONS[tool.id];
                      const enabled = isToolEnabled(tool, working);
                      return (
                        <label key={tool.id} className="agent-tool-row" data-tool={tool.id}>
                          <span className="agent-tool-icon" aria-hidden="true">
                            <ToolIcon className="size-4" />
                          </span>
                          <span className="agent-tool-name">{tool.label}</span>
                          <span className="agent-switch">
                            <input
                              type="checkbox"
                              role="switch"
                              checked={enabled}
                              onChange={(event) => toggleTool(tool, event.target.checked)}
                              aria-label={tool.label}
                            />
                            <span className="agent-switch-track" aria-hidden="true" />
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          </section>
        ) : null}

        {step === "triggers" ? (
          <div className="lab-section-stack">
            <div className="lab-glass-card space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">Triggers</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Saved workspace timezone: {store.scope.timezone}. Schedule previews use this
                    zone. Duplicate events match by stable event ID.
                  </p>
                </div>
              </div>
              <div className="space-y-3">
                {working.triggers.map((trigger) => (
                  <div key={trigger.id} className="agent-trigger-row">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <label className="flex items-center gap-2 text-xs font-medium text-foreground">
                        <input
                          type="checkbox"
                          className="size-4"
                          checked={trigger.enabled}
                          onChange={(event) =>
                            updateTrigger(trigger.id, { enabled: event.target.checked })
                          }
                          aria-label={`Enable ${trigger.label}`}
                        />
                        <span>{trigger.label}</span>
                        <LabPill tone="neutral">{describeTriggerKind(trigger.kind)}</LabPill>
                      </label>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-muted-foreground">
                          {trigger.enabled
                            ? describeTrigger(trigger, store.scope.timezone, store.now)
                            : "Disabled"}
                        </span>
                        {trigger.kind !== "on_request" ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => removeTrigger(trigger.id)}
                            aria-label={`Remove ${trigger.label}`}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        ) : null}
                      </div>
                    </div>
                    <label className="agent-field">
                      Label
                      <Input
                        value={trigger.label}
                        onChange={(event) => updateTrigger(trigger.id, { label: event.target.value })}
                      />
                    </label>
                    {trigger.kind === "schedule" && trigger.schedule ? (
                      <div className="agent-form-grid">
                        <label className="agent-field">
                          Frequency
                          <select
                            className={fieldClass}
                            value={trigger.schedule.cadence}
                            onChange={(event) =>
                              updateTrigger(trigger.id, {
                                schedule: {
                                  ...trigger.schedule!,
                                  cadence: event.target.value as NonNullable<AgentTrigger["schedule"]>["cadence"],
                                },
                              })
                            }
                          >
                            <option value="daily">Every day</option>
                            <option value="weekdays">Weekdays</option>
                            <option value="weekly">Weekly</option>
                            <option value="monthly">Monthly</option>
                          </select>
                        </label>
                        {trigger.schedule.cadence === "weekly" ? (
                          <label className="agent-field">
                            Day
                            <select
                              className={fieldClass}
                              value={trigger.schedule.weekday ?? 1}
                              onChange={(event) =>
                                updateTrigger(trigger.id, {
                                  schedule: { ...trigger.schedule!, weekday: Number(event.target.value) },
                                })
                              }
                            >
                              {["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map(
                                (day, index) => (
                                  <option key={day} value={index}>{day}</option>
                                ),
                              )}
                            </select>
                          </label>
                        ) : null}
                        {trigger.schedule.cadence === "monthly" ? (
                          <label className="agent-field">
                            Day of month
                            <Input
                              type="number"
                              min={1}
                              max={31}
                              value={trigger.schedule.dayOfMonth ?? 1}
                              onChange={(event) =>
                                updateTrigger(trigger.id, {
                                  schedule: {
                                    ...trigger.schedule!,
                                    dayOfMonth: Math.min(31, Math.max(1, Number(event.target.value) || 1)),
                                  },
                                })
                              }
                            />
                          </label>
                        ) : null}
                        <label className="agent-field">
                          Time ({store.scope.timezone})
                          <Input
                            type="time"
                            value={trigger.schedule.time}
                            onChange={(event) =>
                              updateTrigger(trigger.id, {
                                schedule: {
                                  ...trigger.schedule!,
                                  time: event.target.value,
                                  timezone: store.scope.timezone,
                                },
                              })
                            }
                          />
                        </label>
                        <label className="agent-field">
                          End date (optional)
                          <Input
                            type="date"
                            value={trigger.schedule.endDate ?? ""}
                            onChange={(event) =>
                              updateTrigger(trigger.id, {
                                schedule: {
                                  ...trigger.schedule!,
                                  endDate: event.target.value || undefined,
                                },
                              })
                            }
                          />
                        </label>
                        <label className="agent-field">
                          Missed run policy
                          <select
                            className={fieldClass}
                            value={trigger.schedule.missedRunPolicy}
                            onChange={(event) =>
                              updateTrigger(trigger.id, {
                                schedule: {
                                  ...trigger.schedule!,
                                  missedRunPolicy: event.target.value as "skip" | "run_once",
                                },
                              })
                            }
                          >
                            <option value="skip">Skip missed run</option>
                            <option value="run_once">Run once on return</option>
                          </select>
                        </label>
                        <div className="agent-field">
                          Next run
                          <div className="flex min-h-9 items-center gap-1.5 rounded-md border bg-background px-2.5 text-xs text-foreground">
                            <Clock3 className="size-3.5 text-muted-foreground" />
                            {(() => {
                              const next = nextScheduleRun(
                                trigger.schedule!,
                                store.now,
                                store.scope.timezone,
                              );
                              return next
                                ? new Intl.DateTimeFormat("en-ZA", {
                                    timeZone: store.scope.timezone,
                                    dateStyle: "medium",
                                    timeStyle: "short",
                                  }).format(next)
                                : "No future run";
                            })()}
                          </div>
                        </div>
                      </div>
                    ) : null}
                    {trigger.kind === "event" ? (
                      <label className="agent-field">
                        Event
                        <select
                          className={fieldClass}
                          value={trigger.event ?? "lead_created"}
                          onChange={(event) =>
                            updateTrigger(trigger.id, {
                              event: event.target.value as AgentTrigger["event"],
                            })
                          }
                        >
                          {(Object.keys(AGENT_EVENT_LABELS) as Array<keyof typeof AGENT_EVENT_LABELS>).map(
                            (key) => (
                              <option key={key} value={key}>{AGENT_EVENT_LABELS[key]}</option>
                            ),
                          )}
                        </select>
                      </label>
                    ) : null}
                    {trigger.kind === "condition" ? (
                      <div className="agent-form-grid">
                        <label className="agent-field">
                          Condition
                          <select
                            className={fieldClass}
                            value={trigger.condition ?? "campaign_cost_per_lead"}
                            onChange={(event) =>
                              updateTrigger(trigger.id, {
                                condition: event.target.value as AgentTrigger["condition"],
                              })
                            }
                          >
                            {(Object.keys(AGENT_CONDITION_LABELS) as Array<keyof typeof AGENT_CONDITION_LABELS>).map(
                              (key) => (
                                <option key={key} value={key}>{AGENT_CONDITION_LABELS[key]}</option>
                              ),
                            )}
                          </select>
                        </label>
                        <label className="agent-field">
                          Threshold (R)
                          <Input
                            type="number"
                            min={0}
                            step="0.01"
                            value={((trigger.conditionConfig?.thresholdMinor ?? 5000) / 100).toFixed(2)}
                            onChange={(event) =>
                              updateTrigger(trigger.id, {
                                conditionConfig: {
                                  ...trigger.conditionConfig,
                                  thresholdMinor: Math.max(
                                    0,
                                    Math.round((Number(event.target.value) || 0) * 100),
                                  ),
                                },
                              })
                            }
                          />
                        </label>
                        <label className="agent-field">
                          Check frequency
                          <select
                            className={fieldClass}
                            value={trigger.conditionConfig?.frequency ?? "daily"}
                            onChange={(event) =>
                              updateTrigger(trigger.id, {
                                conditionConfig: {
                                  ...trigger.conditionConfig,
                                  frequency: event.target.value as "hourly" | "daily" | "weekly",
                                },
                              })
                            }
                          >
                            <option value="hourly">Hourly</option>
                            <option value="daily">Daily</option>
                            <option value="weekly">Weekly</option>
                          </select>
                        </label>
                        <label className="agent-field">
                          Escalate to
                          <Input
                            value={trigger.conditionConfig?.escalation ?? "Campaign owner"}
                            onChange={(event) =>
                              updateTrigger(trigger.id, {
                                conditionConfig: {
                                  ...trigger.conditionConfig,
                                  escalation: event.target.value,
                                },
                              })
                            }
                          />
                        </label>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap gap-2 border-t pt-3">
                {(["schedule", "event", "condition", "assignment", "mention"] as AgentTriggerKind[]).map(
                  (kind) => (
                    <Button key={kind} size="sm" variant="outline" onClick={() => addTrigger(kind)}>
                      <Plus className="size-3.5" />
                      Add {describeTriggerKind(kind).toLowerCase()}
                    </Button>
                  ),
                )}
              </div>
            </div>
          </div>
        ) : null}

        {step === "test" ? (
          <div className="lab-section-stack">
            {validation.errors.length || validation.warnings.length || ownerError ? (
              <section className="lab-glass-card space-y-2" aria-label="Configuration validation">
                <h2 className="text-sm font-semibold text-foreground">Before activation</h2>
                {ownerError ? (
                  <p className="flex items-start gap-1.5 text-xs text-destructive">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {ownerError}
                  </p>
                ) : null}
                {validation.errors.map((error) => (
                  <p key={error} className="flex items-start gap-1.5 text-xs text-destructive">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {error}
                  </p>
                ))}
                {validation.warnings.map((warning) => (
                  <p key={warning} className="flex items-start gap-1.5 text-xs text-muted-foreground">
                    <Info className="mt-0.5 size-3.5 shrink-0" /> {warning}
                  </p>
                ))}
              </section>
            ) : (
              <section className="lab-glass-card flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Check className="size-3.5 text-[var(--status-success,#2f855a)]" />
                Configuration is ready. Testing creates no business effects.
              </section>
            )}

            {template?.customerFacing ? (
              <section className="lab-glass-card space-y-3" aria-label="Customer-facing prototype setup">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">Prototype test channel</h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Guided customer journey. A channel stays inactive until tested and explicitly
                      activated. No real connection or publication is used.
                    </p>
                  </div>
                  <LabPill
                    tone={
                      working.prototype?.channelActiveAt
                        ? "success"
                        : working.prototype?.channelTestedAt
                          ? "info"
                          : "neutral"
                    }
                  >
                    {working.prototype?.channelActiveAt
                      ? "Test channel active"
                      : working.prototype?.channelTestedAt
                        ? "Tested · inactive"
                        : "Inactive · not tested"}
                  </LabPill>
                </div>
                <div className="agent-form-grid">
                  <div className="agent-field">
                    Support days
                    <div className="flex flex-wrap gap-2 rounded-md border bg-background p-2">
                      {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day, index) => {
                        const days = working.prototype?.supportDays ?? [1, 2, 3, 4, 5];
                        const checked = days.includes(index);
                        return (
                          <label key={day} className="flex items-center gap-1 text-xs">
                            <input
                              type="checkbox"
                              className="size-3.5"
                              checked={checked}
                              onChange={() => {
                                const next = checked
                                  ? days.filter((value) => value !== index)
                                  : [...days, index].sort();
                                patchWorking({
                                  prototype: {
                                    supportDays: next,
                                    supportStart: working.prototype?.supportStart ?? "09:00",
                                    supportEnd: working.prototype?.supportEnd ?? "17:00",
                                    timezone: working.prototype?.timezone ?? store.scope.timezone,
                                    ...working.prototype,
                                  },
                                });
                              }}
                            />
                            {day}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                  <label className="agent-field">
                    Hours start
                    <Input
                      type="time"
                      value={working.prototype?.supportStart ?? "09:00"}
                      onChange={(event) =>
                        patchWorking({
                          prototype: {
                            supportDays: working.prototype?.supportDays ?? [1, 2, 3, 4, 5],
                            supportEnd: working.prototype?.supportEnd ?? "17:00",
                            timezone: working.prototype?.timezone ?? store.scope.timezone,
                            ...working.prototype,
                            supportStart: event.target.value,
                          },
                        })
                      }
                    />
                  </label>
                  <label className="agent-field">
                    Hours end
                    <Input
                      type="time"
                      value={working.prototype?.supportEnd ?? "17:00"}
                      onChange={(event) =>
                        patchWorking({
                          prototype: {
                            supportDays: working.prototype?.supportDays ?? [1, 2, 3, 4, 5],
                            supportStart: working.prototype?.supportStart ?? "09:00",
                            timezone: working.prototype?.timezone ?? store.scope.timezone,
                            ...working.prototype,
                            supportEnd: event.target.value,
                          },
                        })
                      }
                    />
                  </label>
                  <label className="agent-field">
                    Support timezone (editable)
                    <select
                      className={fieldClass}
                      value={working.prototype?.timezone ?? store.scope.timezone}
                      onChange={(event) =>
                        patchWorking({
                          prototype: {
                            supportDays: working.prototype?.supportDays ?? [1, 2, 3, 4, 5],
                            supportStart: working.prototype?.supportStart ?? "09:00",
                            supportEnd: working.prototype?.supportEnd ?? "17:00",
                            ...working.prototype,
                            timezone: event.target.value,
                          },
                        })
                      }
                    >
                      {availableTimeZones(store.scope.timezone, working.prototype?.timezone).map((zone) => (
                        <option key={zone} value={zone}>{zone}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {working.prototype?.channelActiveAt ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        patchWorking({
                          prototype: {
                            supportDays: working.prototype?.supportDays ?? [1, 2, 3, 4, 5],
                            supportStart: working.prototype?.supportStart ?? "09:00",
                            supportEnd: working.prototype?.supportEnd ?? "17:00",
                            timezone: working.prototype?.timezone ?? store.scope.timezone,
                            ...working.prototype,
                            channelActiveAt: undefined,
                          },
                        })
                      }
                    >
                      Deactivate test channel
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!working.prototype?.channelTestedAt}
                      onClick={async () => {
                        const confirmed = await confirm({
                          title: "Activate simulated test channel?",
                          description:
                            "No real connection or publication is used. Every reply and booking still requires explicit confirmation and handover stays available.",
                          confirmLabel: "Activate test channel",
                        });
                        if (!confirmed) return;
                        patchWorking({
                          prototype: {
                            supportDays: working.prototype?.supportDays ?? [1, 2, 3, 4, 5],
                            supportStart: working.prototype?.supportStart ?? "09:00",
                            supportEnd: working.prototype?.supportEnd ?? "17:00",
                            timezone: working.prototype?.timezone ?? store.scope.timezone,
                            ...working.prototype,
                            channelActiveAt: store.now,
                          },
                        });
                        toast.success("Simulated test channel activated.");
                      }}
                    >
                      Activate test channel
                    </Button>
                  )}
                  <span className="text-[11px] text-muted-foreground">
                    Run a test below before activating the channel.
                  </span>
                </div>
              </section>
            ) : null}

            <section className="lab-glass-card space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-foreground">Test &amp; preview</h2>
                <LabPill tone="info">No business effects</LabPill>
              </div>
              <label className="agent-field">
                Test request
                <Textarea
                  value={testInput}
                  onChange={(event) => {
                    setTestInput(event.target.value);
                    setPreview(null);
                  }}
                  placeholder={template?.sampleInput ?? "Describe a request to preview…"}
                  className="min-h-20"
                  aria-label="Test request"
                />
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" onClick={runTest} disabled={!testInput.trim()}>
                  <Play className="size-3.5" />
                  Run test
                </Button>
                {preview ? (
                  <Button size="sm" variant="outline" onClick={() => setPreview(null)}>
                    Edit &amp; retest
                  </Button>
                ) : null}
              </div>
              {preview ? (
                <div className="space-y-3 rounded-xl border border-[var(--lab-line)] p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <LabPill tone="neutral">Est. R{(preview.estimatedCostMinor / 100).toFixed(2)} simulated</LabPill>
                    <LabPill tone="neutral">{preview.estimatedUnits} usage units</LabPill>
                    <LabPill tone={preview.valid ? "success" : "warning"}>
                      {preview.valid ? "Test preview ready" : "Needs configuration"}
                    </LabPill>
                  </div>
                  {preview.errors.length ? (
                    <ul className="agent-mini-list text-destructive">
                      {preview.errors.map((error) => (
                        <li key={error}>{error}</li>
                      ))}
                    </ul>
                  ) : null}
                  <div>
                    <h3 className="mb-1 text-xs font-semibold text-foreground">Evidence</h3>
                    {preview.evidence.length ? (
                      <ul className="agent-evidence-list">
                        {preview.evidence.map((item) => (
                          <li key={item.id}>
                            <strong className="text-foreground">{item.label}</strong>
                            <span className="text-muted-foreground"> · {item.source}</span>
                            <span className="block text-[11px] text-muted-foreground">{item.detail}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-muted-foreground">No connected sources enabled.</p>
                    )}
                  </div>
                  <div>
                    <h3 className="mb-1 text-xs font-semibold text-foreground">Proposed actions</h3>
                    {preview.actions.length ? (
                      <div className="grid gap-2">
                        {preview.actions.map((action) => (
                          <div key={action.kind} className="agent-action-block">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <strong className="text-xs text-foreground">{action.label}</strong>
                              <LabPill
                                tone={
                                  action.permission === "denied"
                                    ? "neutral"
                                    : action.permission === "approval"
                                      ? "warning"
                                      : "success"
                                }
                              >
                                {levelLabelFor(action.kind, action.permission)}
                              </LabPill>
                            </div>
                            <p className="text-[11px] text-muted-foreground">{action.effect}</p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        Advice only · no business action proposed.
                      </p>
                    )}
                  </div>
                  {preview.restrictions.length ? (
                    <div>
                      <h3 className="mb-1 text-xs font-semibold text-foreground">Restrictions</h3>
                      <ul className="agent-mini-list">
                        {preview.restrictions.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  <p className="text-xs text-muted-foreground">Escalation: {preview.escalation}</p>
                </div>
              ) : null}
            </section>
            <section className="lab-glass-card space-y-3" aria-label="Limits and stop conditions">
              <h2 className="text-sm font-semibold text-foreground">Limits</h2>
              <div className="agent-form-grid">
                <label className="agent-field">
                  Daily run limit
                  <Input
                    type="number"
                    min={1}
                    value={working.limits.dailyRunLimit}
                    onChange={(event) =>
                      patchWorking({
                        limits: {
                          ...working.limits,
                          dailyRunLimit: Math.max(1, Math.round(Number(event.target.value) || 0)),
                        },
                      })
                    }
                    aria-label="Daily run limit"
                  />
                </label>
                <label className="agent-field">
                  Monthly usage ceiling (R, simulated)
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    value={(working.limits.monthlyCostCeilingMinor / 100).toFixed(2)}
                    onChange={(event) =>
                      patchWorking({
                        limits: {
                          ...working.limits,
                          monthlyCostCeilingMinor: Math.max(
                            0,
                            Math.round((Number(event.target.value) || 0) * 100),
                          ),
                        },
                      })
                    }
                    aria-label="Monthly simulated usage ceiling"
                  />
                </label>
                <label className="agent-field">
                  Stop after consecutive failures
                  <Input
                    type="number"
                    min={0}
                    value={working.limits.stopAfterFailures}
                    onChange={(event) =>
                      patchWorking({
                        limits: {
                          ...working.limits,
                          stopAfterFailures: Math.max(0, Math.round(Number(event.target.value) || 0)),
                        },
                      })
                    }
                    aria-label="Failure stop threshold"
                  />
                </label>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Over-limit work is held before execution. No real charges are made.
              </p>
            </section>
          </div>
        ) : null}

        <footer className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={previousStep} disabled={step === STEPS[0].id}>
              <ArrowLeft className="size-3.5" />
              Back
            </Button>
            <Button variant="ghost" onClick={() => navigate(agentDetailPath(store.scope, agent.id))}>
              Cancel
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={() => void saveDraftOnly()}>
              {agent.status === "draft" ? "Save draft" : "Save working copy"}
            </Button>
            {agent.status !== "draft" ? (
              <Button variant="ghost" onClick={() => void discardWorkingCopy()}>
                Discard changes
              </Button>
            ) : null}
            {step !== STEPS[STEPS.length - 1].id ? (
              <Button onClick={nextStep}>
                Next
                <ArrowRight className="size-3.5" />
              </Button>
            ) : (
              <Button
                onClick={() => void activateOrSaveRevision()}
                disabled={!validation.valid || Boolean(ownerError) || agent.status === "archived"}
              >
                <ShieldCheck className="size-3.5" />
                {agent.status === "draft"
                  ? template?.customerFacing
                    ? "Activate agent"
                    : "Activate agent"
                  : agent.status === "active"
                    ? `Save revision v${agent.configRevision + 1}`
                    : "Save changes"}
              </Button>
            )}
          </div>
        </footer>
      </LabPage>
    </LabPageLayout>
  );
}

function LockIcon() {
  return <ShieldCheck className="size-3.5 shrink-0 text-muted-foreground" />;
}

function scopeLabel(scope: ReturnType<typeof useAgentsStore>["scope"]) {
  if (scope.kind === "personal") return `Personal workspace · ${scope.label}`;
  if (scope.kind === "agency_client") return `Client workspace · ${scope.label}`;
  if (scope.kind === "agency_portfolio") return `Agency portfolio · ${scope.label}`;
  return `Workspace · ${scope.label}`;
}

function agentInitialsSafe(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "AI";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function activeOwnerHint(agent: AgentRecord, owner: string) {
  if (agent.ownerName === owner) return undefined;
  if (agent.status === "active") return "Owner changes on active agents require no pending obligations.";
  return undefined;
}
