import * as React from "react";
import { Link, useNavigate } from "react-router";

import { Button } from "@kasitek-labs/ui/button";

import {
  LabPage,
  LabPageLayout,
  LabPill,
  LabStatStrip,
} from "@/shared/components/lab-page";
import { queueMeta, type WorkQueue } from "@/shared/data/work";
import type { WorkCampaignGate } from "@/shared/marketing/work-bridge-gates";
import { useWorkStore } from "@/shared/store/work-store";
import {
  ArrowRight,
  CalendarDays,
  Check,
  CheckCircle2,
  PhoneIncoming,
  ShieldCheck,
  Sparkles,
  WorkIcon,
} from "@/shared/icons";

const queueIcon: Record<WorkQueue, React.ComponentType<{ className?: string }>> = {
  reply: WorkIcon,
  request: CalendarDays,
  callback: PhoneIncoming,
  approval: ShieldCheck,
  handoff: Sparkles,
};

const queueOrder: WorkQueue[] = ["handoff", "reply", "callback", "request", "approval"];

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
  if (gate.overdue) return "Overdue";
  if (gate.status === "blocked") return "Blocked";
  return "Open";
}

function gateStatusTone(gate: WorkCampaignGate) {
  if (gate.done) return "success" as const;
  if (gate.overdue) return "danger" as const;
  if (gate.status === "blocked") return "warning" as const;
  return "neutral" as const;
}

export function MyWorkPage() {
  const navigate = useNavigate();
  const {
    tasks,
    workItems,
    toggleTask,
    campaignGates,
    toggleCampaignGate,
    canEditCampaignGates,
  } = useWorkStore();
  const [done, setDone] = React.useState<string[]>([]);

  const openTasks = tasks.filter((task) => !task.done && !done.includes(task.id));
  const dueToday = openTasks.filter((task) => task.dueKey === "today");
  const counts = queueOrder.reduce<Record<WorkQueue, number>>(
    (acc, queue) => {
      acc[queue] = workItems.filter((item) => item.queue === queue).length;
      return acc;
    },
    { reply: 0, request: 0, callback: 0, approval: 0, handoff: 0 },
  );

  function completeTask(id: string) {
    toggleTask(id);
    setDone((current) => [...current, id]);
  }

  return (
    <LabPageLayout>
      <LabPage
        title="My work"
        description="Assigned conversations, requests and follow-ups in one queue."
        actions={
          <Button variant="outline" onClick={() => navigate("/growth/tasks")}>
            <Check className="size-4" />
            Open tasks
          </Button>
        }
        summary={
          <LabStatStrip
          items={[
            { label: "Needs reply", value: counts.reply, hint: "Assigned to you" },
            { label: "Callbacks due", value: counts.callback, hint: "Missed calls and voicemail" },
            { label: "Requests due", value: counts.request, hint: "With a deadline" },
            { label: "Waiting on you", value: counts.approval + counts.handoff, hint: "Approvals and handoffs" },
          ]}
        />
        }
      >

      {queueOrder.map((queue) => {
        const items = workItems.filter((item) => item.queue === queue);
        if (!items.length) return null;
        const Icon = queueIcon[queue];
        return (
          <section className="lab-glass-card lab-work-card" key={queue} aria-label={queueMeta[queue].label}>
            <header className="flex items-center gap-3 border-b px-4 py-3">
              <span className="grid size-8 place-items-center rounded-lg bg-secondary text-muted-foreground">
                <Icon className="size-4" />
              </span>
              <div className="min-w-0">
                <h2 className="text-sm font-semibold">{queueMeta[queue].label}</h2>
                <p className="text-xs text-muted-foreground">{queueMeta[queue].description}</p>
              </div>
              <span className="ml-auto text-xs tabular-nums text-muted-foreground">
                {items.length}
              </span>
            </header>
            <div className="divide-y">
              {items.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center gap-3 px-4 py-3 transition-colors hover:bg-secondary/40"
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium">{item.title}</span>
                      {item.tone ? (
                        <LabPill tone={item.tone}>
                          {queue === "handoff" ? "Escalated" : item.when}
                        </LabPill>
                      ) : null}
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                      {item.meta}
                    </span>
                  </span>
                  <span className="text-xs text-muted-foreground">{item.owner}</span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => navigate(item.href)}
                  >
                    Open
                    <ArrowRight className="size-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          </section>
        );
      })}

      {campaignGates.length ? (
        <section className="lab-glass-card lab-work-card" aria-label="Campaign tasks">
          <header className="flex items-center gap-3 border-b px-4 py-3">
            <span className="grid size-8 place-items-center rounded-lg bg-secondary text-muted-foreground">
              <ShieldCheck className="size-4" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold">Campaign tasks</h2>
              <p className="text-xs text-muted-foreground">Checkpoints from campaign plans</p>
            </div>
            <span className="ml-auto text-xs tabular-nums text-muted-foreground">
              {campaignGates.filter((gate) => !gate.done).length} open
            </span>
          </header>
          <div className="divide-y">
            {campaignGates.map((gate) => (
              <div key={`gate:${gate.id}`} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <button
                  type="button"
                  onClick={() => toggleCampaignGate(gate.id)}
                  disabled={!canEditCampaignGates}
                  aria-label={gate.done ? `Reopen ${gate.title}` : `Complete ${gate.title}`}
                  className={`grid size-5 shrink-0 place-items-center rounded border transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                    gate.done
                      ? "border-[var(--brand)] bg-[var(--brand)] text-white"
                      : "text-transparent hover:border-[var(--brand)] hover:text-[var(--brand)]"
                  }`}
                >
                  <Check className="size-3.5" />
                </button>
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
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {gate.campaignName} · {gate.owner} · Due {gate.dueLabel || "not set"}
                  </span>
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
                <LabPill tone={gateStatusTone(gate)}>{gateStatusLabel(gate)}</LabPill>
                <Button variant="ghost" size="sm" asChild>
                  <Link to={gate.planHref}>Open plan</Link>
                </Button>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="lab-glass-card lab-work-card" aria-label="Tasks due today">
        <header className="flex items-center gap-3 border-b px-4 py-3">
          <span className="grid size-8 place-items-center rounded-lg bg-secondary text-muted-foreground">
            <CheckCircle2 className="size-4" />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold">Tasks due today</h2>
            <p className="text-xs text-muted-foreground">Commitments you made or the agent created</p>
          </div>
          <span className="ml-auto text-xs tabular-nums text-muted-foreground">
            {dueToday.length}
          </span>
        </header>
        {dueToday.length ? (
          <div className="divide-y">
            {dueToday.map((task) => (
              <div key={task.id} className="flex items-center gap-3 px-4 py-3">
                <button
                  type="button"
                  onClick={() => completeTask(task.id)}
                  aria-label={`Complete ${task.title}`}
                  className="grid size-5 shrink-0 place-items-center rounded border text-transparent transition-colors hover:border-[var(--brand)] hover:text-[var(--brand)]"
                >
                  <Check className="size-3.5" />
                </button>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{task.title}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {task.linkedTo ? `${task.linkedTo} · ` : ""}
                    {task.due}
                  </span>
                </span>
                {task.createdBy === "agent" ? (
                  <LabPill tone="info">
                    <Sparkles className="size-3" /> Agent
                  </LabPill>
                ) : null}
                <Button variant="ghost" size="sm" onClick={() => navigate(task.href ?? "/growth/tasks")}>
                  Open
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">
            Nothing due today. Good place to be.
          </p>
        )}
      </section>
      </LabPage>
    </LabPageLayout>
  );
}
