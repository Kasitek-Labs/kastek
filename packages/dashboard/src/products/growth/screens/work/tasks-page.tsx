import * as React from "react";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Input } from "@kasitek-labs/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";

import {
  LabPage,
  LabPageLayout,
  LabPill,
  LabSearch,
  LabTableSurface,
  LabStatStrip,
} from "@/shared/components/lab-page";
import { useWorkStore } from "@/shared/store/work-store";
import { useMarketingStore } from "@/shared/marketing/marketing-store";
import { useAgentsStore } from "@/shared/agents/agents-store";
import { useAgentController } from "@/shared/agents/agent-controller";
import { AiTeamPill } from "@/shared/agents/components";
import type { TaskPriority, WorkTask } from "@/shared/data/work";
import type { WorkCampaignGate } from "@/shared/marketing/work-bridge-gates";
import { Check, Plus, ShieldCheck, Sparkles, Trash2 } from "@/shared/icons";

type TaskFilter = "all" | "open" | "done";

const priorityTone: Record<TaskPriority, "danger" | "neutral" | "info"> = {
  high: "danger",
  normal: "neutral",
  low: "info",
};

const categoryTone: Record<
  WorkCampaignGate["category"],
  "danger" | "neutral" | "info" | "warning"
> = {
  qa: "info",
  approval: "warning",
  tracking: "info",
  audience: "neutral",
  rollback: "danger",
};

function gateStatusLabel(gate: WorkCampaignGate) {
  if (gate.done) return "Done";
  if (gate.status === "overdue") return "Overdue";
  if (gate.status === "blocked") return "Blocked";
  return "Open";
}

function gateStatusTone(gate: WorkCampaignGate) {
  if (gate.done) return "success" as const;
  if (gate.status === "overdue") return "danger" as const;
  if (gate.status === "blocked") return "warning" as const;
  return "neutral" as const;
}

export function TasksPage() {
  const navigate = useNavigate();
  const marketing = useMarketingStore();
  const agents = useAgentsStore();
  const controller = useAgentController();
  const {
    tasks,
    addTask,
    updateTask,
    toggleTask,
    deleteTask,
    campaignGates,
    toggleCampaignGate,
    canEditCampaignGates,
  } = useWorkStore();
  const [filter, setFilter] = React.useState<TaskFilter>("open");
  const [query, setQuery] = React.useState("");
  const [open, setOpen] = React.useState(false);
  const [title, setTitle] = React.useState("");
  const [dueKey, setDueKey] = React.useState<WorkTask["dueKey"]>("today");
  const [priority, setPriority] = React.useState<TaskPriority>("normal");
  const [assigneeId, setAssigneeId] = React.useState("me");
  const [error, setError] = React.useState("");
  const assignableAgents = agents.agents.filter((agent) => agent.status === "active");

  function liveReview(task: WorkTask) {
    const deliverable = task.agentRunId
      ? marketing.deliverables.find((item) => item.sourceAgent?.runId === task.agentRunId)
      : undefined;
    const status = deliverable?.status ?? task.reviewStatus;
    if (!status) return undefined;
    const tone =
      status === "needs_review" || status === "changes_requested"
        ? "warning"
        : status === "approved" || status === "published" || status === "scheduled"
          ? "success"
          : "neutral";
    return { label: status.replaceAll("_", " "), tone } as const;
  }

  function reassignTask(task: WorkTask, nextId: string) {
    if (task.agentId === nextId) return;
    if (task.agentId) {
      const cancelled = agents.cancelAgentWorkForSource(
        "task",
        task.id,
        `Reassigned from ${task.assignee ?? "agent"} · future agent work cancelled; prior outputs retained.`,
      );
      if (cancelled.cancelledRuns > 0) {
        toast.info(`${cancelled.cancelledRuns} future agent run${cancelled.cancelledRuns === 1 ? "" : "s"} cancelled; prior output retained.`);
      }
    }
    const nextAgent = assignableAgents.find((agent) => agent.id === nextId);
    updateTask(task.id, {
      assignee: nextAgent?.name ?? agents.scope.accountName,
      assigneeType: nextAgent ? "agent" : "human",
      agentId: nextAgent?.id,
      agentRunId: nextAgent ? undefined : task.agentRunId,
      requester: task.requester ?? agents.scope.accountName,
    });
    if (nextAgent) {
      const result = controller.requestRun(nextAgent.id, {
        instruction: `Complete the assigned task: ${task.title}`,
        trigger: "assignment",
        sourceEventId: `task:${task.id}:assign:${nextAgent.id}:${Date.now()}`,
        sourceRef: { kind: "task", id: task.id, label: task.title, href: "/growth/tasks" },
        context: { taskId: task.id, workspaceName: agents.scope.label },
      });
      if (!result.ok) toast.warning(result.error ?? "Task reassigned, but the agent could not start.");
      else toast.success(`Reassigned to ${nextAgent.name}.`);
    } else {
      toast.success("Assigned back to you. Prior output stays linked.");
    }
  }

  const needle = query.trim().toLowerCase();
  const filtered = tasks.filter((task) => {
    if (filter === "open" && task.done) return false;
    if (filter === "done" && !task.done) return false;
    if (!needle) return true;
    return `${task.title} ${task.linkedTo ?? ""}`.toLowerCase().includes(needle);
  });
  const filteredGates = campaignGates.filter((gate) => {
    if (filter === "open" && gate.done) return false;
    if (filter === "done" && !gate.done) return false;
    if (!needle) return true;
    return `${gate.title} ${gate.detail} ${gate.campaignName} ${gate.owner} ${gate.categoryLabel} ${gate.dueLabel} ${gate.dependencies.map((dependency) => dependency.title).join(" ")}`
      .toLowerCase()
      .includes(needle);
  });

  const shownCount = filtered.length + filteredGates.length;
  const openCount =
    tasks.filter((task) => !task.done).length +
    campaignGates.filter((gate) => !gate.done).length;
  const dueToday =
    tasks.filter((task) => !task.done && task.dueKey === "today").length +
    campaignGates.filter((gate) => !gate.done && gate.dueToday).length;
  const doneCount =
    tasks.filter((task) => task.done).length +
    campaignGates.filter((gate) => gate.done).length;

  function submit() {
    if (!title.trim()) {
      setError("Give the task a title.");
      return;
    }
    const trimmed = title.trim();
    const assigneeAgent = assignableAgents.find((agent) => agent.id === assigneeId);
    const created = addTask({
      title: trimmed,
      dueKey,
      priority,
      assignee: assigneeAgent?.name ?? agents.scope.accountName,
      assigneeType: assigneeAgent ? "agent" : "human",
      agentId: assigneeAgent?.id,
      requester: agents.scope.accountName,
      createdBy: "you",
    });
    if (assigneeAgent) {
      const result = controller.requestRun(assigneeAgent.id, {
        instruction: `Complete the assigned task: ${trimmed}`,
        trigger: "assignment",
        sourceEventId: `task:${created.id}:assign:${assigneeAgent.id}`,
        sourceRef: { kind: "task", id: created.id, label: trimmed, href: "/growth/tasks" },
        context: { taskId: created.id, workspaceName: agents.scope.label },
      });
      if (!result.ok) {
        toast.warning(result.error ?? "Task created, but the agent could not start.");
      } else if (result.run?.status === "awaiting_approval") {
        toast.success(`Task assigned to ${assigneeAgent.name}. Work is waiting for approval.`);
      } else {
        toast.success(`Task assigned to ${assigneeAgent.name}.`);
      }
    } else {
      toast.success("Task created.");
    }
    setTitle("");
    setAssigneeId("me");
    setError("");
    setOpen(false);
  }

  return (
    <LabPageLayout>
      <LabPage
        title="Tasks"
        description="Follow-ups you owe someone — linked to the conversation, request or campaign."
        actions={
          <Button onClick={() => setOpen(true)}>
            <Plus className="size-4" />
            New task
          </Button>
        }
        toolbar={
          <div className="lab-toolbar">
            <div className="lab-tabs" role="tablist" aria-label="Task filters" style={{ borderBottom: 0, padding: 0 }}>
              {(["open", "all", "done"] as TaskFilter[]).map((value) => (
                <Button
                  key={value}
                  type="button"
                  role="tab"
                  variant="ghost"
                  aria-selected={filter === value}
                  className={`lab-tab h-auto justify-start rounded-none font-normal hover:bg-transparent${filter === value ? " is-active" : ""}`}
                  onClick={() => setFilter(value)}
                >
                  {value === "open" ? "Open" : value === "all" ? "All" : "Done"}
                </Button>
              ))}
            </div>
            <LabSearch
              value={query}
              onChange={setQuery}
              placeholder="Search tasks…"
              ariaLabel="Search tasks"
            />
            <span className="ml-auto text-[11px] text-muted-foreground">
              {shownCount} shown
            </span>
          </div>
        }
        summary={
          <LabStatStrip
          items={[
            { label: "Open", value: openCount, hint: "Across all work" },
            { label: "Due today", value: dueToday, hint: "Needs finishing today" },
            { label: "Done", value: doneCount, hint: "Completed in this workspace" },
          ]}
        />
        }
      >
      <LabTableSurface footer={`${shownCount} ${shownCount === 1 ? "task" : "tasks"}`}>
        {shownCount ? (
          <div className="divide-y">
            {filtered.map((task) => (
              <div key={task.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <Checkbox
                  checked={task.done}
                  onCheckedChange={() => toggleTask(task.id)}
                  aria-label={task.done ? `Reopen ${task.title}` : `Complete ${task.title}`}
                  className={`size-5 shrink-0 rounded border transition-colors ${
                    task.done
                      ? "border-[var(--kt-accent)] bg-[var(--kt-accent)] text-white"
                      : "text-transparent hover:border-[var(--kt-accent)] hover:text-[var(--kt-accent)]"
                  }`}
                />
                <span className="min-w-0 flex-1">
                  <span
                    className={`block text-sm font-medium ${task.done ? "text-muted-foreground line-through" : ""}`}
                  >
                    {task.title}
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                    {task.linkedTo ? `${task.linkedTo} · ` : ""}
                    {task.due}
                  </span>
                </span>
                {task.assigneeType === "agent" || task.agentId ? (
                  <AiTeamPill>{task.assignee ?? agents.agents.find((agent) => agent.id === task.agentId)?.name ?? "AI agent"}</AiTeamPill>
                ) : task.assignee ? (
                  <span className="text-[11px] text-muted-foreground">{task.assignee}</span>
                ) : null}
                {typeof task.progress === "number" || liveReview(task) || task.deliverableHref ? (
                  <div className="flex min-w-[170px] flex-col items-start gap-1">
                    {typeof task.progress === "number" ? (
                      <span className="w-full max-w-[170px]">
                        <span className="mb-0.5 flex items-center justify-between text-[10px] text-muted-foreground">
                          <span>Progress</span>
                          <span>{task.progress}%</span>
                        </span>
                        <span className="agent-progress block">
                          <span style={{ width: `${Math.min(100, Math.max(0, task.progress))}%` }} />
                        </span>
                      </span>
                    ) : null}
                    {liveReview(task) ? (
                      <LabPill tone={liveReview(task)!.tone}>Review · {liveReview(task)!.label}</LabPill>
                    ) : null}
                    {task.deliverableHref ? (
                      <Link to={task.deliverableHref} className="text-[11px] font-medium text-primary hover:underline">
                        Open draft
                      </Link>
                    ) : null}
                  </div>
                ) : null}
                {task.agentId || task.agentRunId ? (
                  <Select
                    value={task.agentId ?? "me"}
                    onValueChange={(value) => reassignTask(task, value)}
                  >
                    <SelectTrigger
                      aria-label={`Assignee for ${task.title}`}
                      title="Reassign task"
                      className="h-8 max-w-[140px] rounded-md border bg-background px-2 text-xs"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {assignableAgents.map((agent) => (
                        <SelectItem key={agent.id} value={agent.id}>
                          AI · {agent.name}
                        </SelectItem>
                      ))}
                      <SelectItem value="me">Assign to me</SelectItem>
                    </SelectContent>
                  </Select>
                ) : null}
                {task.createdBy === "agent" ? (
                  <LabPill tone="info">
                    <Sparkles className="size-3" /> Agent
                  </LabPill>
                ) : null}
                <LabPill tone={priorityTone[task.priority]}>
                  {task.priority === "high" ? "High" : task.priority === "low" ? "Low" : "Normal"}
                </LabPill>
                {task.href ? (
                  <Button variant="ghost" size="sm" onClick={() => navigate(task.href!)}>
                    Open
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => {
                    deleteTask(task.id);
                    toast.success("Task deleted.");
                  }}
                  aria-label={`Delete ${task.title}`}
                  className="size-7 rounded-md p-0 text-muted-foreground hover:text-foreground"
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            ))}
            {filteredGates.map((gate) => (
              <div key={`gate:${gate.id}`} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <Checkbox
                  checked={gate.done}
                  onCheckedChange={() => toggleCampaignGate(gate.id)}
                  disabled={!canEditCampaignGates}
                  aria-label={gate.done ? `Reopen ${gate.title}` : `Complete ${gate.title}`}
                  className={`size-5 shrink-0 rounded border transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                    gate.done
                      ? "border-[var(--kt-accent)] bg-[var(--kt-accent)] text-white"
                      : "text-transparent hover:border-[var(--kt-accent)] hover:text-[var(--kt-accent)]"
                  }`}
                />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span
                      className={`text-sm font-medium ${gate.done ? "text-muted-foreground line-through" : ""}`}
                    >
                      {gate.title}
                    </span>
                    <LabPill tone="info">
                      <ShieldCheck className="size-3" /> Campaign task
                    </LabPill>
                    {gate.blocking ? <LabPill tone="warning">Blocking</LabPill> : null}
                    <LabPill tone={gateStatusTone(gate)}>{gateStatusLabel(gate)}</LabPill>
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                    {gate.campaignName} · {gate.owner} · Due {gate.dueLabel || "not set"}
                  </span>
                  {gate.detail ? (
                    <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                      {gate.detail}
                    </span>
                  ) : null}
                  {gate.dependencies.length ? (
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      Depends on{" "}
                      {gate.dependencies
                        .map(
                          (dependency) =>
                            `${dependency.title} (${dependency.done ? "done" : "open"})`,
                        )
                        .join(", ")}
                    </span>
                  ) : null}
                </span>
                <LabPill tone={categoryTone[gate.category]}>{gate.categoryLabel}</LabPill>
                <Button variant="ghost" size="sm" asChild>
                  <Link to={gate.planHref}>Open plan</Link>
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground">
            No tasks here. Create one to track a follow-up.
          </p>
        )}
      </LabTableSurface>
      </LabPage>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>New task</DialogTitle>
            <DialogDescription>
              Track a follow-up without leaving the workspace.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <label className="block text-sm">
              <span className="mb-1 block text-xs font-medium text-muted-foreground">Title</span>
              <Input
                value={title}
                onChange={(event) => {
                  setTitle(event.target.value);
                  setError("");
                }}
                placeholder="e.g. Send the wholesale price list"
                className="h-9 w-full rounded-md border bg-background px-3 text-sm outline-none focus-visible:border-ring"
              />
              {error ? <span className="mt-1 block text-xs text-destructive">{error}</span> : null}
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm">
                <span className="mb-1 block text-xs font-medium text-muted-foreground">Due</span>
                <Select value={dueKey} onValueChange={(value) => setDueKey(value as WorkTask["dueKey"])}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="today">Today</SelectItem>
                    <SelectItem value="tomorrow">Tomorrow</SelectItem>
                    <SelectItem value="week">This week</SelectItem>
                    <SelectItem value="later">Later</SelectItem>
                  </SelectContent>
                </Select>
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-xs font-medium text-muted-foreground">Priority</span>
                <Select value={priority} onValueChange={(value) => setPriority(value as TaskPriority)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="high">High</SelectItem>
                    <SelectItem value="normal">Normal</SelectItem>
                    <SelectItem value="low">Low</SelectItem>
                  </SelectContent>
                </Select>
              </label>
            </div>
            <label className="block text-sm">
              <span className="mb-1 block text-xs font-medium text-muted-foreground">Assignee</span>
              <Select value={assigneeId} onValueChange={setAssigneeId}>
                <SelectTrigger
                  aria-label="Assignee"
                  className="h-9 w-full rounded-md border bg-background px-2.5 text-sm"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectLabel>People</SelectLabel>
                    <SelectItem value="me">{agents.scope.accountName} (you)</SelectItem>
                  </SelectGroup>
                  {assignableAgents.length ? (
                    <SelectGroup>
                      <SelectLabel>AI agents</SelectLabel>
                      {assignableAgents.map((agent) => (
                        <SelectItem key={agent.id} value={agent.id}>
                          {agent.name || "Untitled agent"} · {agent.role}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ) : null}
                </SelectContent>
              </Select>
              <span className="mt-1 block text-[11px] text-muted-foreground">
                Assigning an AI teammate starts one linked agent run. You can reassign later; future
                agent work is cancelled while earlier outputs stay.
              </span>
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={submit}>Create task</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </LabPageLayout>
  );
}
