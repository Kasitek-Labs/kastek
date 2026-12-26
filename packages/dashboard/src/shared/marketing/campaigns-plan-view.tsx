import * as React from "react";
import { Link } from "react-router";
import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { Input } from "@kasitek-labs/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogHeader,
  DialogFooter,
} from "@kasitek-labs/ui/dialog";
import { CampaignBriefDialog, Field, fieldStyle } from "./campaign-brief";
import { Recurrence } from "./campaign-recurrence";
import { campaignPhaseReadiness, dateRange, shiftDate, planFor, createsCycle } from "./campaign-planning";
import { zoneFor } from "./delivery-engine";
import { awaitChange, useMarketingStore } from "./marketing-store";
import { dayLabel, editPatch } from "./editorial";
import { STATUS_META } from "./marketing-fixtures";
import type {
  CampaignDetailStage,
  CampaignPhase,
  CampaignPhaseKey,
  MarketingCampaign,
  MarketingDeliverable,
  MarketingWorkspaceContext,
  OperationalGate,
} from "./marketing-types";

type Props = {
  campaign: MarketingCampaign;
  context: MarketingWorkspaceContext;
  onJumpToStage: (s: CampaignDetailStage) => void;
};

function deadline(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  return new Date(value + "T12:00:00Z").toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}
type Editor =
  | { kind: "task"; row: OperationalGate }
  | { kind: "phase"; row: CampaignPhase }
  | { kind: "work"; row: MarketingDeliverable }
  | { kind: "shift"; phase?: CampaignPhaseKey; days: number };
function toggle(ids: string[] = [], id: string) {
  return ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id];
}
function published(d: MarketingDeliverable) {
  return ["published", "live"].includes(d.status);
}

export function CampaignsPlanView({ campaign: c, context, onJumpToStage }: Props) {
  const { confirm } = useConfirmationDialog();
  const {
    gates,
    deliverables,
    actor,
    mutate,
    updateCampaign,
    toggleGate,
    removeGate,
    isLiveMode,
    savePostDraftLive,
    now,
  } = useMarketingStore();
  const plan = planFor(c);
  const canEdit = actor === "owner" || actor === "editor";
  const tasks = gates.filter((g) => g.campaignId === c.id);
  const work = deliverables.filter((d) => d.campaignId === c.id);
  const readiness = campaignPhaseReadiness(c, deliverables, gates);
  const [editBrief, setEditBrief] = React.useState(false);
  const [error, setError] = React.useState("");
  const [editor, setEditor] = React.useState<Editor>();
  function open(e?: Editor) {
    setError("");
    setEditor(e);
  }
  async function move(index: number, by: number) {
    const list = c.phases.slice();
    const [row] = list.splice(index, 1);
    list.splice(index + by, 0, row);
    const result = await awaitChange(updateCampaign(c.id, { phases: list }));
    if (!result.ok) setError(result.error ?? "Could not reorder phases.");
  }
  async function remove(p: CampaignPhase) {
    if (
      await confirm({
        title: "Remove phase?",
        description: p.title,
        variant: "destructive",
        confirmLabel: "Remove",
      })
    ) {
      if (
        c.phases.length === 1 ||
        [...gates, ...deliverables].some((d) => d.campaignId === c.id && d.phaseKey === p.key)
      ) {
        setError("Move all tasks and content first.");
        return;
      }
      if (isLiveMode) {
        const result = await awaitChange(
          updateCampaign(c.id, { phases: c.phases.filter((i) => i.id !== p.id) }),
        );
        if (!result.ok) setError(result.error ?? "Could not remove phase.");
        return;
      }
      mutate("Removed phase · " + p.title, (s) => {
        const row = s.campaigns.find((campaign) => campaign.id === c.id);
        if (
          !row ||
          row.phases.length === 1 ||
          [...s.gates, ...s.deliverables].some((d) => d.campaignId === c.id && d.phaseKey === p.key)
        )
          throw Error("Move all tasks and content first.");
        row.phases = row.phases.filter((i) => i.id !== p.id);
      });
    }
  }
  const days = editor?.kind === "shift" ? editor.days : 0;
  const phase = editor?.kind === "shift" ? editor.phase : undefined;
  const shifts = work.filter((d) => (!phase || d.phaseKey === phase) && d.scheduledDate);
  const fixed = (i: MarketingDeliverable) => i.fixedDate || published(i);
  const moved = (i: MarketingDeliverable) =>
    fixed(i) ? i.scheduledDate : shiftDate(i.scheduledDate, days);
  function collision(i: MarketingDeliverable) {
    return deliverables.some(
      (d) =>
        d.id !== i.id &&
        d.channelLabel === i.channelLabel &&
        d.scheduledTime === i.scheduledTime &&
        (shifts.includes(d) ? moved(d) : d.scheduledDate) === moved(i),
    );
  }
  async function save() {
    if (!editor) return;
    if (editor.kind !== "shift" && !editor.row.title.trim()) return setError("Enter a title.");
    if (
      editor.kind === "phase" &&
      editor.row.end &&
      editor.row.start &&
      editor.row.end < editor.row.start
    )
      return setError("The end date must follow the start.");
    if (editor.kind === "shift" && (!days || !Number.isInteger(days) || Math.abs(days) > 3650))
      return setError("Choose a non-zero whole number within 3,650 days.");
    if (editor.kind === "work" || editor.kind === "task") {
      const list = editor.kind === "task" ? tasks : work;
      if (!editor.row.owner.trim()) return setError("Enter an owner.");
      if (createsCycle(list, editor.row.id, editor.row.dependsOn ?? []))
        return setError("This would create a circular dependency.");
    }
    if (isLiveMode) {
      if (editor.kind === "phase") {
        const row = { ...editor.row, window: dateRange(editor.row.start, editor.row.end) };
        const previous = c.phases.find((p) => p.id === row.id);
        const nextPhases = previous
          ? c.phases.map((p) => (p.id === row.id ? row : p))
          : [...c.phases, row];
        const result = await awaitChange(updateCampaign(c.id, { phases: nextPhases }));
        if (!result.ok) return setError(result.error ?? "Could not save phase.");
        open();
        return;
      }
      if (editor.kind === "work") {
        if (!savePostDraftLive) return setError("Saving content is unavailable.");
        const previous = deliverables.find((i) => i.id === editor.row.id);
        if (!previous || published(previous) || previous.version !== editor.row.version)
          return setError("Content changed. Reopen this item.");
        const { phaseKey, owner, fixedDate, dependsOn, scheduledDate, scheduledTime } =
          editor.row;
        const updated = {
          ...previous,
          ...editPatch(previous),
          phaseKey,
          owner,
          fixedDate,
          dependsOn,
          scheduledDate,
          scheduledTime,
          scheduledDayLabel: dayLabel(scheduledDate),
        };
        const result = await savePostDraftLive(updated);
        if (!result.ok) return setError(result.error ?? "Could not save content.");
        open();
        return;
      }
      if (editor.kind === "shift") {
        if (!savePostDraftLive) return setError("Saving content is unavailable.");
        const nextPlan = plan
          ? {
              ...plan,
              start: shiftDate(plan.start, days),
              end: shiftDate(plan.end, days),
              revision: plan.revision + 1,
              history: [
                ...plan.history,
                { at: now, actor, revision: plan.revision, brief: { ...c.brief } },
              ],
            }
          : undefined;
        const nextPhases = c.phases.map((p) =>
          !phase || p.key === phase
            ? {
                ...p,
                start: p.start ? shiftDate(p.start, days) : p.start,
                end: p.end ? shiftDate(p.end, days) : p.end,
                window: dateRange(
                  p.start ? shiftDate(p.start, days) : p.start,
                  p.end ? shiftDate(p.end, days) : p.end,
                ),
              }
            : p,
        );
        const result = await awaitChange(
          updateCampaign(c.id, {
            ...(nextPlan
              ? {
                  plan: nextPlan,
                  dateRange: dateRange(nextPlan.start, nextPlan.end),
                  startMonth: nextPlan.start.slice(0, 7),
                  brief: { ...c.brief, windowLabel: dateRange(nextPlan.start, nextPlan.end) },
                }
              : {}),
            phases: nextPhases,
          }),
        );
        if (!result.ok) return setError(result.error ?? "Could not shift dates.");
        for (const item of deliverables.filter(
          (i) => i.campaignId === c.id && (!phase || i.phaseKey === phase) && !published(i),
        )) {
          const date = moved(item);
          if (date === item.scheduledDate) continue;
          await savePostDraftLive({
            ...item,
            ...editPatch(item),
            scheduledDate: date,
            scheduledDayLabel: dayLabel(date),
          });
        }
        open();
        return;
      }
      setError("Tasks are not available in live mode yet.");
      return;
    }
    const success = mutate(
      editor.kind === "shift"
        ? "Shifted timeline · " + c.name
        : "Edited " + editor.kind + " · " + editor.row.title,
      (s) => {
        const current = s.campaigns.find((row) => row.id === c.id);
        if (!current) throw Error("Campaign unavailable.");
        switch (editor.kind) {
          case "phase": {
            const row = { ...editor.row, window: dateRange(editor.row.start, editor.row.end) };
            const previous = current.phases.find((p) => p.id === row.id);
            if (previous) {
              if (previous.start !== row.start || previous.end !== row.end) {
                for (const i of s.deliverables.filter(
                  (i) => i.campaignId === c.id && i.phaseKey === row.key && !published(i),
                ))
                  Object.assign(i, editPatch(i));
              }
              Object.assign(previous, row);
            } else current.phases.push(row);
            break;
          }
          case "task": {
            const previous = s.gates.find((g) => g.id === editor.row.id);
            if (previous) Object.assign(previous, editor.row, { done: false });
            else s.gates.push(editor.row);
            break;
          }
          case "work": {
            const previous = s.deliverables.find((i) => i.id === editor.row.id);
            if (!previous || published(previous) || previous.version !== editor.row.version)
              throw Error("Content changed. Reopen this item.");
            const { phaseKey, owner, fixedDate, dependsOn, scheduledDate, scheduledTime } =
              editor.row;
            Object.assign(previous, editPatch(previous), {
              phaseKey,
              owner,
              fixedDate,
              dependsOn,
              scheduledDate,
              scheduledTime,
              scheduledDayLabel: dayLabel(scheduledDate),
            });
            break;
          }
          case "shift": {
            if (!phase && current.plan) {
              current.plan.start = shiftDate(plan.start, days);
              current.plan.end = shiftDate(plan.end, days);
              current.plan.history.push({
                at: s.now,
                actor,
                revision: plan.revision,
                brief: { ...current.brief },
              });
              current.plan.revision++;
              current.dateRange = dateRange(current.plan.start, current.plan.end);
              current.startMonth = current.plan.start.slice(0, 7);
              current.brief.windowLabel = current.dateRange;
            }
            for (const p of current.phases.filter((p) => !phase || p.key === phase)) {
              if (p.start) p.start = shiftDate(p.start, days);
              if (p.end) p.end = shiftDate(p.end, days);
              if (p.start || p.end) p.window = dateRange(p.start, p.end);
            }
            for (const task of s.gates.filter(
              (g) => g.campaignId === c.id && !g.done && (!phase || g.phaseKey === phase),
            )) {
              if (/^\d{4}-\d{2}-\d{2}$/.test(task.dueLabel))
                task.dueLabel = shiftDate(task.dueLabel, days);
            }
            for (const i of s.deliverables.filter(
              (i) => i.campaignId === c.id && (!phase || i.phaseKey === phase) && !published(i),
            )) {
              const date = moved(i);
              Object.assign(i, editPatch(i), {
                scheduledDate: date,
                scheduledDayLabel: dayLabel(date),
              });
            }
          }
        }
      },
    );
    if (success) open();
  }
  const preview = editor?.kind === "shift";
  return (
    <>
      <div className="lab-glass-card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">Campaign brief</h2>
          {canEdit && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => open({ kind: "shift", days: 7 })}>
                Shift dates
              </Button>
              <Button size="sm" variant="outline" onClick={() => setEditBrief(true)}>
                Edit brief
              </Button>
            </div>
          )}
        </div>
        <dl className="grid grid-cols-2 gap-4 text-sm lg:grid-cols-4">
          {[
            ["Goal", c.brief.goal || plan.objective],
            ["Target", c.brief.targetRevenue || plan.metric],
            [
              "Window",
              c.brief.windowLabel && c.brief.windowLabel !== "Undated"
                ? c.brief.windowLabel
                : dateRange(plan.start, plan.end),
            ],
            ["Spend cap", c.brief.budgetTotal],
            ["Offer", c.brief.offerSummary],
            ["Code", c.brief.promoCode],
            ["Destination", plan.bookingUrl || c.brief.landingUrl],
            ["Tracking", c.brief.utmCampaign],
            ["Audience", c.brief.intendedAudience ?? ""],
          ].map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="mb-1 text-xs text-muted-foreground">{label}</dt>
              <dd className="break-words">{value || "—"}</dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
          <div className="text-xs text-muted-foreground">
            {zoneFor(c)} · v{plan.revision} · {plan.owner}
          </div>
          <Button size="sm" variant="outline" onClick={() => onJumpToStage("Audience")}>
            View audience
          </Button>
        </div>
        {plan.history.length > 0 && (
          <details>
            <summary className="cursor-pointer text-sm">Brief history</summary>
            {plan.history
              .slice()
              .reverse()
              .map((h) => (
                <p className="mt-2 text-xs" key={h.revision}>
                  v{h.revision} · {h.actor} · {new Date(h.at).toLocaleString()} ·{" "}
                  {h.brief.offerSummary} {h.brief.promoCode} · {h.brief.windowLabel}
                </p>
              ))}
          </details>
        )}
      </div>
      <section className="lab-section divide-y">
        <div className="flex flex-wrap items-center justify-between gap-2 p-4">
          <h2 className="font-semibold">Timeline</h2>
          {canEdit && (
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  open({
                    kind: "phase",
                    row: {
                      id: crypto.randomUUID(),
                      title: "",
                      objective: "",
                      window: "",
                      leadTimeNote: "",
                      key: ("phase_" + crypto.randomUUID()) as CampaignPhaseKey,
                    },
                  })
                }
              >
                Add phase
              </Button>
              <Button size="sm" onClick={() => onJumpToStage("Content")}>
                Manage content
              </Button>
            </div>
          )}
        </div>
        {c.phases.map((p, index) => {
          const items = work.filter((i) => i.phaseKey === p.key || (!i.phaseKey && index === 0));
          const rows = tasks.filter((g) => g.phaseKey === p.key);
          const phaseReady = readiness[index];
          return (
            <div key={p.id} className="space-y-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-semibold">{p.title}</h3>
                  <p className="text-xs text-muted-foreground">
                    {p.window} {p.objective}
                  </p>
                </div>
                {canEdit && (
                  <div className="flex flex-wrap items-center gap-1">
                    {c.phases.length > 1 && (
                      <>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={"Move up " + p.title}
                          disabled={!index}
                          onClick={() => move(index, -1)}
                        >
                          ↑
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={"Move down " + p.title}
                          disabled={index === c.phases.length - 1}
                          onClick={() => move(index, 1)}
                        >
                          ↓
                        </Button>
                      </>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => open({ kind: "phase", row: p })}
                    >
                      Edit phase
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => open({ kind: "shift", phase: p.key, days: 7 })}
                    >
                      Shift
                    </Button>
                    {c.phases.length > 1 && (
                      <Button
                        size="sm"
                        variant="ghost"
                        title={
                          rows.length || items.length
                            ? "Move all tasks and content first"
                            : "Remove phase"
                        }
                        disabled={!!(rows.length || items.length)}
                        onClick={() => remove(p)}
                      >
                        Remove
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        open({
                          kind: "task",
                          row: {
                            id: crypto.randomUUID(),
                            campaignId: c.id,
                            title: "",
                            phaseKey: p.key,
                            detail: "",
                            owner: plan.owner,
                            dueLabel: "",
                            category: p.key === "rollback" ? "rollback" : "qa",
                            blocking: p.key !== "rollback",
                            done: false,
                          },
                        })
                      }
                    >
                      Add task
                    </Button>
                  </div>
                )}
              </div>
              {phaseReady &&
              (phaseReady.missingAssets.length ||
                phaseReady.missingApprovals.length ||
                phaseReady.waitingDependencies.length) ? (
                <div className="grid gap-2 rounded-lg border border-amber-500/30 bg-amber-500/[0.05] p-3 text-xs sm:grid-cols-2">
                  {phaseReady.missingAssets.length ? (
                    <div>
                      <strong className="block text-foreground">
                        Missing assets ({phaseReady.missingAssets.length})
                      </strong>
                      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                        {phaseReady.missingAssets.map(({ item, issue }) => (
                          <Link
                            key={item.id}
                            className="text-primary underline-offset-2 hover:underline"
                            to={context.contentHref + "?edit=" + encodeURIComponent(item.id)}
                          >
                            {item.title || "Untitled draft"} · {issue}
                          </Link>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  {phaseReady.missingApprovals.length ? (
                    <div>
                      <strong className="block text-foreground">
                        Missing approvals ({phaseReady.missingApprovals.length})
                      </strong>
                      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                        {phaseReady.missingApprovals.map((item) => (
                          <Link
                            key={item.id}
                            className="text-primary underline-offset-2 hover:underline"
                            to={context.contentHref + "?edit=" + encodeURIComponent(item.id)}
                          >
                            {item.title || "Untitled draft"} ·{" "}
                            {STATUS_META[item.status]?.label ?? item.status}
                          </Link>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  {phaseReady.waitingDependencies.length ? (
                    <div className="sm:col-span-2">
                      <strong className="block text-foreground">Waiting on dependencies</strong>
                      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                        {phaseReady.waitingDependencies.map((item) => (
                          <Link
                            key={item.id}
                            className="text-primary underline-offset-2 hover:underline"
                            to={context.contentHref + "?edit=" + encodeURIComponent(item.id)}
                          >
                            {item.title || "Untitled draft"} ·{" "}
                            {(item.dependsOn ?? [])
                              .map(
                                (id) =>
                                  work.find((entry) => entry.id === id)?.title ?? "missing item",
                              )
                              .join(", ")}
                          </Link>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
              {rows.map((g) => {
                const waiting = tasks.filter((t) => g.dependsOn?.includes(t.id) && !t.done);
                return (
                  <div
                    key={g.id}
                    className="flex flex-wrap items-center gap-2 rounded-md bg-muted/40 p-3 text-sm"
                  >
                    <label className="flex min-w-0 flex-1 items-center gap-3">
                      <Checkbox
                        checked={g.done}
                        disabled={!canEdit || !!waiting.length}
                        onCheckedChange={() => toggleGate(g.id)}
                      />
                      <span className="break-words">
                        {g.title}
                        <span className="block text-xs text-muted-foreground">
                          {g.owner} · {deadline(g.dueLabel) || "No deadline"} ·{" "}
                          {g.category === "rollback"
                            ? "Cleanup"
                            : g.blocking
                              ? "Launch blocker"
                              : "Task"}{" "}
                          {waiting.length
                            ? "· Waiting for " + waiting.map((t) => t.title).join(", ")
                            : ""}
                        </span>
                      </span>
                    </label>
                    {canEdit && (
                      <>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => open({ kind: "task", row: g })}
                        >
                          Edit task
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={tasks.some((t) => t.dependsOn?.includes(g.id))}
                          onClick={async () => {
                            if (
                              await confirm({
                                title: "Remove task?",
                                description: g.title,
                                confirmLabel: "Remove",
                                variant: "destructive",
                              })
                            )
                              removeGate(g.id);
                          }}
                        >
                          Remove
                        </Button>
                      </>
                    )}
                  </div>
                );
              })}
              {items.map((i) => (
                <div
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm"
                  key={i.id}
                >
                  <Link
                    className="min-w-0 flex-1 break-words hover:underline"
                    to={context.contentHref + "?edit=" + encodeURIComponent(i.id)}
                  >
                    {i.title}
                    <span className="block text-xs text-muted-foreground">
                      {i.channelLabel} · {i.owner} · {i.scheduledDate || "Unscheduled"}{" "}
                      {i.scheduledTime} · {STATUS_META[i.status].label}
                    </span>
                  </Link>
                  {canEdit && !published(i) && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => open({ kind: "work", row: i })}
                    >
                      Plan item
                    </Button>
                  )}
                </div>
              ))}
              {!rows.length && !items.length && (
                <p className="text-xs text-muted-foreground">No tasks or content</p>
              )}
            </div>
          );
        })}
      </section>
      {c.mode !== "quick_send" && <Recurrence campaign={c} />}
      {editBrief && (
        <CampaignBriefDialog
          campaign={c}
          initialStep={c.setupStep && c.setupStep !== "type" ? c.setupStep : undefined}
          onClose={() => setEditBrief(false)}
        />
      )}
      {editor && (
        <Dialog
          open
          onOpenChange={(o) => {
            if (!o) open();
          }}
        >
          <DialogContent className="max-h-[90dvh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>
                {preview
                  ? "Shift dates"
                  : editor.kind === "work"
                    ? "Plan item"
                    : editor.kind === "phase"
                      ? "Campaign phase"
                      : "Operational task"}
              </DialogTitle>
              <DialogDescription>{c.name}</DialogDescription>
            </DialogHeader>
            {!preview && editor.kind !== "work" && (
              <Field title="Title">
                <Input
                  value={editor.row.title}
                  onChange={(e) => {
                    if (editor.kind === "phase")
                      open({ ...editor, row: { ...editor.row, title: e.target.value } });
                    else open({ ...editor, row: { ...editor.row, title: e.target.value } });
                  }}
                />
              </Field>
            )}
            {editor.kind === "phase" && (
              <>
                <Field title="Objective">
                  <Input
                    value={editor.row.objective}
                    onChange={(e) =>
                      open({ ...editor, row: { ...editor.row, objective: e.target.value } })
                    }
                  />
                </Field>
                <Field title="Phase start">
                  <Input
                    type="date"
                    value={editor.row.start ?? ""}
                    onChange={(e) =>
                      open({ ...editor, row: { ...editor.row, start: e.target.value } })
                    }
                  />
                </Field>
                <Field title="Phase end">
                  <Input
                    type="date"
                    value={editor.row.end ?? ""}
                    onChange={(e) =>
                      open({ ...editor, row: { ...editor.row, end: e.target.value } })
                    }
                  />
                </Field>
                <p className="text-xs text-muted-foreground">
                  Changing dates returns unpublished phase content to draft.
                </p>
              </>
            )}
            {(editor.kind === "task" || editor.kind === "work") && (
              <>
                <Field title="Phase">
                  <Select
                    value={editor.row.phaseKey ?? c.phases[0].key}
                    onValueChange={(value) => {
                      const phaseKey = value as CampaignPhaseKey;
                      if (editor.kind === "task")
                        open({ ...editor, row: { ...editor.row, phaseKey } });
                      else open({ ...editor, row: { ...editor.row, phaseKey } });
                    }}
                  >
                    <SelectTrigger aria-label="Phase" className={fieldStyle}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {c.phases.map((p) => (
                        <SelectItem key={p.key} value={p.key}>
                          {p.title}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field title="Owner">
                  <Input
                    value={editor.row.owner}
                    onChange={(e) => {
                      if (editor.kind === "task")
                        open({ ...editor, row: { ...editor.row, owner: e.target.value } });
                      else open({ ...editor, row: { ...editor.row, owner: e.target.value } });
                    }}
                  />
                </Field>
                {editor.kind === "task" ? (
                  <>
                    <Field title="Deadline">
                      <Input
                        type="date"
                        value={editor.row.dueLabel}
                        onChange={(e) =>
                          open({ ...editor, row: { ...editor.row, dueLabel: e.target.value } })
                        }
                      />
                    </Field>
                    <Field title="Category">
                      <Select
                        value={editor.row.category}
                        onValueChange={(value) =>
                          open({
                            ...editor,
                            row: {
                              ...editor.row,
                              category: value as OperationalGate["category"],
                            },
                          })
                        }
                      >
                        <SelectTrigger aria-label="Category" className={fieldStyle}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {["qa", "approval", "tracking", "audience", "rollback"].map((k) => (
                            <SelectItem key={k} value={k}>
                              {k === "rollback" ? "Cleanup" : k.toUpperCase()}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                    <label>
                      <Checkbox
                        checked={editor.row.blocking}
                        onCheckedChange={(checked) =>
                          open({
                            ...editor,
                            row: { ...editor.row, blocking: checked === true },
                          })
                        }
                      />{" "}
                      Blocks phase launch
                    </label>
                  </>
                ) : (
                  <>
                    <Field title="Delivery date">
                      <Input
                        type="date"
                        value={editor.row.scheduledDate}
                        onChange={(e) =>
                          open({
                            ...editor,
                            row: {
                              ...editor.row,
                              scheduledDate: e.target.value,
                              scheduledTime: e.target.value
                                ? editor.row.scheduledTime || "09:00"
                                : "",
                            },
                          })
                        }
                      />
                    </Field>
                    <Field title="Time">
                      <Input
                        type="time"
                        value={editor.row.scheduledTime}
                        onChange={(e) =>
                          open({ ...editor, row: { ...editor.row, scheduledTime: e.target.value } })
                        }
                      />
                    </Field>
                    <label>
                      <Checkbox
                        checked={!!editor.row.fixedDate}
                        onCheckedChange={(checked) =>
                          open({
                            ...editor,
                            row: { ...editor.row, fixedDate: checked === true },
                          })
                        }
                      />{" "}
                      Keep date when shifting
                    </label>
                    <p className="text-xs text-muted-foreground">
                      Changes return this item to draft.
                    </p>
                  </>
                )}
                <fieldset className="grid gap-2 text-sm">
                  <legend className="mb-2 text-xs text-muted-foreground">Depends on</legend>
                  {(editor.kind === "task" ? tasks : work)
                    .filter((item) => item.id !== editor.row.id)
                    .map((i) => (
                      <label key={i.id}>
                        <Checkbox
                          checked={editor.row.dependsOn?.includes(i.id) ?? false}
                          onCheckedChange={() => {
                            const dependsOn = toggle(editor.row.dependsOn, i.id);
                            if (editor.kind === "task")
                              open({ ...editor, row: { ...editor.row, dependsOn } });
                            else open({ ...editor, row: { ...editor.row, dependsOn } });
                          }}
                        />{" "}
                        {i.title}
                      </label>
                    ))}
                </fieldset>
              </>
            )}
            {preview && (
              <>
                <Field title="Shift by days">
                  <Input
                    type="number"
                    min={-3650}
                    max={3650}
                    value={days || ""}
                    onChange={(e) => open({ ...editor, days: e.target.valueAsNumber })}
                  />
                </Field>
                <p className="text-xs text-muted-foreground">
                  Unpublished items return to draft. Fixed dates stay in place. Recurrences keep
                  their own schedules.
                </p>
                {!phase && (
                  <p>{dateRange(shiftDate(plan.start, days), shiftDate(plan.end, days))}</p>
                )}
                {c.phases
                  .filter((p) => !phase || phase === p.key)
                  .map((p) => (
                    <p className="text-sm" key={p.key}>
                      {p.title} ·{" "}
                      {dateRange(shiftDate(p.start || "", days), shiftDate(p.end || "", days))}
                    </p>
                  ))}
                {tasks
                  .filter((t) => !t.done && t.dueLabel && (!phase || t.phaseKey === phase))
                  .map((t) => (
                    <p key={t.id} className="text-xs">
                      {t.title} · {deadline(shiftDate(t.dueLabel, days))}
                    </p>
                  ))}
                {shifts.map((i) => (
                  <p key={i.id} className="text-xs">
                    {i.title} · {i.scheduledDate} → {moved(i)} {fixed(i) ? "· Fixed" : ""}{" "}
                    {collision(i) ? "· Conflict" : ""} · {i.status}
                  </p>
                ))}
              </>
            )}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => open()}>
                Cancel
              </Button>
              <Button onClick={save}>{preview ? "Apply shift" : "Save"}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
