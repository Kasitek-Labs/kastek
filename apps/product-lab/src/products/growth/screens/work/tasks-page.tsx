import * as React from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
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
import type { TaskPriority, WorkTask } from "@/shared/data/work";
import { Check, Plus, Sparkles, Trash2 } from "@/shared/icons";

type TaskFilter = "all" | "open" | "done";

const priorityTone: Record<TaskPriority, "danger" | "neutral" | "info"> = {
  high: "danger",
  normal: "neutral",
  low: "info",
};

export function TasksPage() {
  const navigate = useNavigate();
  const { tasks, addTask, toggleTask, deleteTask } = useWorkStore();
  const [filter, setFilter] = React.useState<TaskFilter>("open");
  const [query, setQuery] = React.useState("");
  const [open, setOpen] = React.useState(false);
  const [title, setTitle] = React.useState("");
  const [dueKey, setDueKey] = React.useState<WorkTask["dueKey"]>("today");
  const [priority, setPriority] = React.useState<TaskPriority>("normal");
  const [error, setError] = React.useState("");

  const filtered = tasks.filter((task) => {
    if (filter === "open" && task.done) return false;
    if (filter === "done" && !task.done) return false;
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    return `${task.title} ${task.linkedTo ?? ""}`.toLowerCase().includes(needle);
  });

  const openCount = tasks.filter((task) => !task.done).length;
  const dueToday = tasks.filter((task) => !task.done && task.dueKey === "today").length;
  const doneCount = tasks.filter((task) => task.done).length;

  function submit() {
    if (!title.trim()) {
      setError("Give the task a title.");
      return;
    }
    addTask({ title: title.trim(), dueKey, priority });
    setTitle("");
    setError("");
    setOpen(false);
    toast.success("Task created.");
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
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={filter === value}
                  className={`lab-tab${filter === value ? " is-active" : ""}`}
                  onClick={() => setFilter(value)}
                >
                  {value === "open" ? "Open" : value === "all" ? "All" : "Done"}
                </button>
              ))}
            </div>
            <LabSearch
              value={query}
              onChange={setQuery}
              placeholder="Search tasks…"
              ariaLabel="Search tasks"
            />
            <span className="ml-auto text-[11px] text-muted-foreground">
              {filtered.length} shown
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
      <LabTableSurface footer={`${filtered.length} ${filtered.length === 1 ? "task" : "tasks"}`}>
        {filtered.length ? (
          <div className="divide-y">
            {filtered.map((task) => (
              <div key={task.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <button
                  type="button"
                  onClick={() => toggleTask(task.id)}
                  aria-label={task.done ? `Reopen ${task.title}` : `Complete ${task.title}`}
                  className={`grid size-5 shrink-0 place-items-center rounded border transition-colors ${
                    task.done
                      ? "border-[var(--brand)] bg-[var(--brand)] text-white"
                      : "text-transparent hover:border-[var(--brand)] hover:text-[var(--brand)]"
                  }`}
                >
                  <Check className="size-3.5" />
                </button>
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
                <button
                  type="button"
                  onClick={() => {
                    deleteTask(task.id);
                    toast.success("Task deleted.");
                  }}
                  aria-label={`Delete ${task.title}`}
                  className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                >
                  <Trash2 className="size-4" />
                </button>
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
              <input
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
