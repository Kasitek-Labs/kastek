import * as React from "react";
import { Link, useSearchParams } from "react-router";
import { toast } from "sonner";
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
import { LabPill } from "@/shared/components/lab-page";
import { awaitChange, useMarketingStore } from "./marketing-store";
import { Activity, Audience } from "./delivery";
import {
  batchPreview,
  completed,
  localInstant,
  recover,
  requireOwner,
  stoppable,
  wallTime,
  type Attempt,
  type Recovery,
} from "./delivery-engine";
import { CHANNEL_META } from "./marketing-fixtures";
import { dayAt, type LabState } from "./lab-state";
import { reviewKey } from "./editorial";
import { resolveTimeZone } from "../lib/timezone";
import type {
  ChannelFormat,
  MarketingDeliverable as Item,
  MarketingWorkspaceContext,
} from "./marketing-types";

import {
  QUEUE_STATE_META,
  queueRemediationFor,
  queueStateFor,
  type QueueState,
} from "./queue-state";
export { QUEUE_STATE_META, queueRemediationFor, queueStateFor };
export type { QueueState };

export const PUBLISH_FILTER_KEYS = [
  "source",
  "campaign",
  "channel",
  "account",
  "owner",
  "status",
  "from",
  "to",
  "timeFrom",
  "timeTo",
  "q",
  "attention",
] as const;

function sourceMatches(item: Item, source: string) {
  if (!source) return true;
  if (source === "standalone") return !item.campaignId && !item.seriesId;
  if (source === "series") return !!item.seriesId;
  if (source === "campaign") return !!item.campaignId;
  return true;
}

function itemAccounts(item: Item) {
  const accounts = new Set<string>();
  if (item.editorial?.account) accounts.add(item.editorial.account);
  for (const destination of item.destinations ?? []) {
    if (destination.account) accounts.add(destination.account);
  }
  if (!accounts.size) accounts.add(item.channelLabel);
  return [...accounts];
}

function eligibleAttempts(attempts: Attempt[], action: Recovery) {
  if (action === "Pause") return attempts.filter(stoppable);
  if (action === "Resume") return attempts.filter((a) => a.status === "held");
  if (action === "Retry failed") return attempts.filter((a) => a.status === "failed");
  if (action === "Reschedule")
    return attempts.filter((a) => ["held", "queued"].includes(a.status));
  if (action === "Cancel")
    return attempts.filter((a) => stoppable(a) || ["failed", "held"].includes(a.status));
  return [];
}

const field =
  "h-9 min-w-0 w-full rounded-md border bg-background px-2 text-sm text-foreground";

export function ContentPublishQueue({ context }: { context: MarketingWorkspaceContext }) {
  const store = useMarketingStore();
  const {
    state,
    campaigns,
    deliverables,
    delivery,
    actor,
    now,
    mutate,
    workspaceTimeZone,
    isLiveMode,
    liveOccurrences,
    liveOccurrenceAction,
    liveRetryDeliveryJob,
    pauseCampaign,
  } = store;
  const [params, setParams] = useSearchParams();
  const { confirm } = useConfirmationDialog();
  const [selected, setSelected] = React.useState<string[]>([]);
  const [bulkResult, setBulkResult] = React.useState<{
    action: Recovery;
    changed: number;
    skipped: number;
    failed: { id: string; title: string; error: string }[];
  } | null>(null);
  const [rescheduleAt, setRescheduleAt] = React.useState(() =>
    wallTime(now + 60 * 60 * 1000, workspaceTimeZone),
  );
  const rescheduleZone = resolveTimeZone(workspaceTimeZone);
  const owner = actor === "owner";
  const canOpen = actor !== "client" && actor !== "reviewer";

  const param = (key: string) => params.get(key) ?? "";
  function updateParam(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    next.set("view", "publish");
    setParams(next, { replace: true });
  }
  function clearFilters() {
    const next = new URLSearchParams(params);
    for (const key of PUBLISH_FILTER_KEYS) next.delete(key);
    next.delete("item");
    next.set("view", "publish");
    setParams(next, { replace: true });
  }
  function openEditor(item: Item) {
    const next = new URLSearchParams(params);
    next.set("edit", item.id);
    setParams(next);
  }
  const filters = {
    source: param("source"),
    campaign: param("campaign"),
    channel: param("channel"),
    account: param("account"),
    owner: param("owner"),
    status: param("status"),
    from: param("from"),
    to: param("to"),
    timeFrom: param("timeFrom"),
    timeTo: param("timeTo"),
    q: param("q"),
  };
  const activeFilter = Object.values(filters).some(Boolean);
  const attemptsFor = (item: Item) =>
    delivery.attempts.filter((a) => a.deliverableId === item.id);
  const scopedItems = deliverables.filter((item) => actor !== "client" || item.status !== "draft");
  const filtered = scopedItems.filter((item) => {
    const attempts = attemptsFor(item);
    const stateKey = queueStateFor(item, attempts);
    const accounts = itemAccounts(item);
    return (
      sourceMatches(item, filters.source) &&
      (!filters.campaign || item.campaignId === filters.campaign) &&
      (!filters.channel || item.format === filters.channel) &&
      (!filters.account || accounts.includes(filters.account)) &&
      (!filters.owner || item.owner === filters.owner) &&
      (!filters.status || stateKey === filters.status) &&
      (!filters.from || (!!item.scheduledDate && item.scheduledDate >= filters.from)) &&
      (!filters.to || (!!item.scheduledDate && item.scheduledDate <= filters.to)) &&
      (!filters.timeFrom || item.scheduledTime >= filters.timeFrom) &&
      (!filters.timeTo || item.scheduledTime <= filters.timeTo) &&
      (!filters.q ||
        [item.title, item.body, item.headline, item.channelLabel, item.owner, ...accounts]
          .join(" ")
          .toLowerCase()
          .includes(filters.q.toLowerCase()))
    );
  });
  const focusId = param("item");
  const focusItem = focusId
    ? scopedItems.find((item) => item.id === focusId)
    : undefined;
  function queuePriority(item: Item) {
    const attempts = attemptsFor(item);
    const stateKey = queueStateFor(item, attempts);
    if (stateKey === "failed" || stateKey === "uncertain") return 0;
    if (stateKey === "held") return 1;
    if (["draft", "needs_review", "changes_requested"].includes(item.status)) return 7;
    const issues = batchPreview(state, item).issues.filter(
      (issue) => issue !== "Already published" && issue !== "Approval expired",
    );
    if (issues.length) return 1;
    if (stateKey === "processing") return 2;
    if (stateKey === "scheduled") return 3;
    if (stateKey === "accepted") return 4;
    if (stateKey === "confirmed") return 5;
    if (stateKey === "cancelled") return 6;
    return 7;
  }
  const displayed = focusItem
    ? [focusItem]
    : focusId
      ? filtered
      : filtered.slice().sort((a, b) => {
          const priority = queuePriority(a) - queuePriority(b);
          if (priority) return priority;
          const aKey = a.scheduledDate ? a.scheduledDate + "T" + a.scheduledTime : "9999";
          const bKey = b.scheduledDate ? b.scheduledDate + "T" + b.scheduledTime : "9999";
          return aKey.localeCompare(bKey) || a.title.localeCompare(b.title);
        });
  const visibleIds = displayed.map((item) => item.id);
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selected.includes(id));
  const sourceOptions = [
    ["standalone", "Standalone"],
    ["series", "Series"],
    ["campaign", "Campaign"],
  ];
  const channelOptions = Object.keys(CHANNEL_META) as ChannelFormat[];
  const accountOptions = [
    ...new Set(scopedItems.flatMap((item) => itemAccounts(item))),
  ].sort();
  const ownerOptions = [...new Set(scopedItems.map((item) => item.owner))].sort();
  const statusOptions = (Object.keys(QUEUE_STATE_META) as QueueState[]).filter(
    (key) => key !== "draft" || scopedItems.some((item) => queueStateFor(item, attemptsFor(item)) === "draft"),
  );
  const selectedItems = deliverables.filter((item) => selected.includes(item.id));
  const selectedAttempts = selectedItems.flatMap((item) =>
    attemptsFor(item).map((attempt) => ({ item, attempt })),
  );
  const bulkCounts = {
    Pause: selectedAttempts.filter(({ attempt }) => stoppable(attempt)).length,
    Resume: selectedAttempts.filter(({ attempt }) => attempt.status === "held").length,
    "Retry failed": selectedAttempts.filter(({ attempt }) => attempt.status === "failed").length,
    Reschedule: selectedAttempts.filter(({ attempt }) =>
      ["held", "queued"].includes(attempt.status),
    ).length,
    Cancel: selectedAttempts.filter(
      ({ attempt }) =>
        stoppable(attempt) || ["failed", "held"].includes(attempt.status),
    ).length,
  };

  function toggleSelected(id: string, checked: boolean) {
    setSelected((current) =>
      checked ? (current.includes(id) ? current : [...current, id]) : current.filter((x) => x !== id),
    );
  }

  const activeStoppableAttempts = delivery.attempts.filter(stoppable);
  const activeCampaigns = campaigns.filter(
    (c) => !c.cancelled && !c.emergencyPaused && c.status !== "paused" && c.status !== "completed",
  );
  const activeSchedules = state.schedules.filter((s) => s.active);
  const canEmergencyPause =
    owner &&
    (activeStoppableAttempts.length > 0 ||
      activeCampaigns.length > 0 ||
      activeSchedules.length > 0);

  async function runEmergencyPause() {
    if (!owner) return;
    const irreversibleCount = delivery.attempts.filter(
      (a) => a.status === "accepted" || completed(a) || a.status === "manual",
    ).length;
    if (
      !(await confirm({
        title: "Emergency pause all publishing?",
        description: [
          `${activeStoppableAttempts.length} active/queued target${activeStoppableAttempts.length === 1 ? "" : "s"} will be held`,
          `${activeCampaigns.length} campaign${activeCampaigns.length === 1 ? "" : "s"} paused`,
          `${activeSchedules.length} recurring schedule${activeSchedules.length === 1 ? "" : "s"} paused`,
          `${irreversibleCount} irreversible (accepted or completed) cannot be recalled`,
        ].join(" · "),
        confirmLabel: "Emergency pause",
        variant: "destructive",
      }))
    )
      return;
    if (isLiveMode) {
      const errors: string[] = [];
      let heldOccurrences = 0;
      let pausedCampaignsLive = 0;
      const occurrenceIds = [
        ...new Set(
          liveOccurrences
            .filter((occurrence) => ["SCHEDULED", "PROCESSING"].includes(occurrence.status))
            .map((occurrence) => occurrence.id),
        ),
      ];
      for (const occurrenceId of occurrenceIds) {
        if (!liveOccurrenceAction) break;
        const result = await liveOccurrenceAction(occurrenceId, "hold");
        if (result.ok) heldOccurrences += 1;
        else errors.push(result.error ?? "Could not hold occurrence.");
      }
      for (const campaign of activeCampaigns) {
        const result = await awaitChange(pauseCampaign(campaign.id));
        if (result.ok) pausedCampaignsLive += 1;
        else errors.push(result.error ?? "Could not pause campaign.");
      }
      if (errors.length) toast.error([...new Set(errors)].join(" · "));
      else {
        toast.warning(
          `Emergency pause active · ${heldOccurrences} held · ${pausedCampaignsLive} campaign${pausedCampaignsLive === 1 ? "" : "s"} paused`,
        );
      }
      return;
    }
    let pausedAttempts = 0;
    let pausedCampaigns = 0;
    let pausedSchedules = 0;
    const ok = mutate("Emergency pause all publishing", (draft) => {
      requireOwner(draft);
      const stopIds = draft.delivery.attempts.filter(stoppable).map((a) => a.id);
      if (stopIds.length) {
        recover(draft, stopIds, "Pause");
        pausedAttempts = stopIds.length;
      }
      for (const c of draft.campaigns) {
        if (!c.cancelled && !c.emergencyPaused && c.status !== "paused" && c.status !== "completed") {
          c.emergencyPaused = true;
          c.status = "paused";
          pausedCampaigns++;
        }
      }
      for (const sch of draft.schedules) {
        if (sch.active) {
          sch.active = false;
          pausedSchedules++;
        }
      }
      for (const item of draft.deliverables) {
        if (
          item.status === "scheduled" &&
          !draft.delivery.attempts.some(
            (a) => a.deliverableId === item.id && (stoppable(a) || a.status === "accepted"),
          )
        ) {
          item.status = "paused";
        }
      }
    });
    if (!ok) return;
    toast.warning(
      `Emergency pause active · ${pausedAttempts} held · ${pausedCampaigns} campaign${pausedCampaigns === 1 ? "" : "s"} paused · ${pausedSchedules} schedule${pausedSchedules === 1 ? "" : "s"} paused`,
    );
  }

  function focusQueueItem(id: string) {
    const next = new URLSearchParams(params);
    for (const key of PUBLISH_FILTER_KEYS) next.delete(key);
    next.set("view", "publish");
    next.set("item", id);
    setParams(next, { replace: true });
    requestAnimationFrame(() => {
      const el = document.getElementById(`queue-item-${id}`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.focus({ preventScroll: true });
      }
    });
  }

  async function runBulk(action: Recovery) {
    if (!owner || !selectedItems.length) return;
    const due = action === "Reschedule" ? localInstant(rescheduleAt, rescheduleZone) : undefined;
    if (action === "Reschedule" && (!Number.isFinite(due) || (due ?? 0) <= now)) {
      toast.error("Choose a future date to reschedule.");
      return;
    }
    const targets = selectedItems.flatMap((item) =>
      eligibleAttempts(attemptsFor(item), action).map((attempt) => ({ item, attempt })),
    );
    if (!targets.length) {
      toast.info(`No eligible work to ${action.toLowerCase()}.`);
      return;
    }
    const skipped = selectedAttempts.length - targets.length;
    const irreversible = selectedAttempts.filter(
      ({ attempt }) =>
        attempt.status === "accepted" || completed(attempt) || attempt.status === "manual",
    ).length;
    const uncertain = selectedAttempts.filter(({ attempt }) => attempt.status === "unknown").length;
    const affectedByItem = selectedItems.flatMap((item) => {
      const count = eligibleAttempts(attemptsFor(item), action).length;
      return count ? [`${item.title} (${count})`] : [];
    });
    if (
      !(await confirm({
        title: `${action}?`,
        description: [
          affectedByItem.join(", "),
          `${targets.length} eligible · ${skipped} skipped · ${irreversible} irreversible`,
          action === "Retry failed" && uncertain > 0
            ? `${uncertain} uncertain (reconcile before retrying)`
            : null,
          action === "Reschedule"
            ? `${rescheduleAt.replace("T", " ")} ${rescheduleZone}`
            : null,
          "Accepted or completed work cannot be recalled.",
        ]
          .filter(Boolean)
          .join(" · "),
        confirmLabel: action,
        ...(action === "Cancel" ? { variant: "destructive" as const } : {}),
      }))
    )
      return;
    const result = {
      changed: 0,
      skipped: 0,
      failed: [] as { id: string; title: string; error: string }[],
    };
    if (isLiveMode) {
      for (const { item, attempt } of targets) {
        try {
          if (action === "Reschedule") {
            result.failed.push({
              id: item.id,
              title: item.title,
              error: "Reschedule is not available for scheduled occurrences.",
            });
            continue;
          }
          if (action === "Pause" || action === "Resume" || action === "Cancel") {
            const occurrenceId =
              attempt.occurrenceId ??
              liveOccurrences.find((occurrence) =>
                (occurrence.jobs ?? []).some((job) => job.id === attempt.id),
              )?.id;
            if (!occurrenceId || !liveOccurrenceAction) {
              result.failed.push({
                id: item.id,
                title: item.title,
                error: "Scheduled occurrence unavailable.",
              });
              continue;
            }
            const outcome = await liveOccurrenceAction(
              occurrenceId,
              action === "Pause" ? "hold" : action === "Resume" ? "resume" : "cancel",
            );
            if (outcome.ok) result.changed += 1;
            else
              result.failed.push({
                id: item.id,
                title: item.title,
                error: outcome.error ?? "Could not update occurrence.",
              });
            continue;
          }
          if (action === "Retry failed") {
            if (!liveRetryDeliveryJob) {
              result.failed.push({
                id: item.id,
                title: item.title,
                error: "Retry unavailable.",
              });
              continue;
            }
            const outcome = await liveRetryDeliveryJob(attempt.id);
            if (outcome.ok) result.changed += 1;
            else
              result.failed.push({
                id: item.id,
                title: item.title,
                error: outcome.error ?? "Retry failed.",
              });
            continue;
          }
          result.failed.push({
            id: item.id,
            title: item.title,
            error: `${action} is not available in live mode.`,
          });
        } catch (error) {
          result.failed.push({
            id: item.id,
            title: item.title,
            error: error instanceof Error ? error.message : "Could not update",
          });
        }
      }
      setSelected([]);
      const skippedTotal = Math.max(0, skipped + result.skipped);
      setBulkResult({
        action,
        changed: result.changed,
        skipped: skippedTotal,
        failed: result.failed,
      });
      if (result.failed.length) {
        toast.warning(
          `${result.changed} updated · ${skippedTotal} skipped · ${result.failed.length} unresolved`,
        );
      } else if (skippedTotal) {
        toast.success(`${result.changed} updated · ${skippedTotal} skipped`);
      } else {
        toast.success(`${result.changed} updated`);
      }
      return;
    }
    const ok = mutate(`${action} selected publishing work`, (draft) => {
      requireOwner(draft);
      if (draft.revision !== state.revision) throw Error("Queue changed. Review again.");
      for (const { item, attempt } of targets) {
        const current = draft.delivery.attempts.find((a) => a.id === attempt.id);
        if (!current) {
          result.failed.push({ id: item.id, title: item.title, error: "target unavailable" });
          continue;
        }
        const beforeStatus = current.status;
        const beforeDue = current.due;
        try {
          recover(draft, [attempt.id], action, due);
          if (current.status !== beforeStatus || current.due !== beforeDue) result.changed++;
          else result.skipped++;
        } catch (error) {
          result.failed.push({
            id: item.id,
            title: item.title,
            error: error instanceof Error ? error.message : "Could not update",
          });
        }
      }
      if (!result.changed) {
        throw Error(result.failed[0]?.error ?? "No eligible work could be updated.");
      }
    });
    if (!ok) return;
    setSelected([]);
    const skippedTotal = Math.max(0, skipped + result.skipped);
    setBulkResult({
      action,
      changed: result.changed,
      skipped: skippedTotal,
      failed: result.failed,
    });
    if (result.failed.length) {
      toast.warning(
        `${result.changed} updated · ${skippedTotal} skipped · ${result.failed.length} unresolved`,
      );
    } else if (skippedTotal) {
      toast.success(`${result.changed} updated · ${skippedTotal} skipped`);
    } else {
      toast.success(`${result.changed} updated`);
    }
  }

  function selectFilter(
    key: string,
    label: string,
    options: { value: string; label: string }[],
  ) {
    return (
      <label className="grid min-w-0 gap-1 text-xs">
        {label}
        <Select
          value={filters[key as keyof typeof filters] || "all"}
          onValueChange={(value) => updateParam(key, value === "all" ? "" : value)}
        >
          <SelectTrigger
            className={field}
            aria-label={"Filter by " + label.toLowerCase()}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All</SelectItem>
            {options.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </label>
    );
  }

  return (
    <div className="lab-section-stack">
      <ContentNeedsAttention context={context} collapsible />
      {scopedItems.some((item) => ["whatsapp", "email"].includes(item.format) && !item.campaignId) && (
        <details className="lab-glass-card space-y-4 text-sm [overflow-wrap:anywhere]">
          <summary className="cursor-pointer font-semibold">Standalone audience</summary>
          <Audience />
        </details>
      )}

      {owner && (
        <section className="lab-glass-card space-y-3">
          <div className="sticky top-0 z-10 -mx-1 flex flex-wrap items-start justify-between gap-2 rounded-lg bg-background/95 px-1 py-2 backdrop-blur-sm">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold">Publishing queue</h2>
              <p className="text-xs text-muted-foreground">
                Standalone, series and campaign content in one place.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {focusItem && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => updateParam("item", "")}
                >
                  Show all queue
                </Button>
              )}
              {activeFilter && (
                <Button size="sm" variant="ghost" onClick={clearFilters}>
                  Clear filters
                </Button>
              )}
              <Button
                size="sm"
                variant="destructive"
                disabled={!canEmergencyPause}
                onClick={() => void runEmergencyPause()}
              >
                Emergency pause
              </Button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              className="min-w-0 flex-1 basis-48"
              type="search"
              aria-label="Search publishing queue"
              placeholder="Search queue"
              value={filters.q}
              onChange={(e) => updateParam("q", e.target.value)}
            />
            <label className="flex items-center gap-2 text-xs">
              <Checkbox
                className="size-4"
                aria-label="Select all visible activities"
                checked={allVisibleSelected}
                onCheckedChange={(checked) =>
                  setSelected((current) => {
                    if (checked === true)
                      return [...new Set([...current, ...visibleIds])];
                    return current.filter((id) => !visibleIds.includes(id));
                  })
                }
              />
              Select visible
            </label>
            <span className="text-xs text-muted-foreground">
              {displayed.length} activit{displayed.length === 1 ? "y" : "ies"}
              {focusItem ? " · focused item" : ""}
            </span>
          </div>
          {focusItem && (
            <p className="rounded-md border bg-secondary/15 px-3 py-2 text-xs text-muted-foreground">
              Focused on {focusItem.title} · current state{" "}
              <strong className="text-foreground">
                {QUEUE_STATE_META[queueStateFor(focusItem, attemptsFor(focusItem))].label}
              </strong>
            </p>
          )}
          {focusId && !focusItem && (
            <p role="status" className="text-xs text-muted-foreground">
              That activity is no longer available in this workspace.
            </p>
          )}
          <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr))]">
            {selectFilter("source", "Source", sourceOptions.map(([value, label]) => ({ value, label })))}
            {selectFilter("status", "Status", statusOptions.map((value) => ({
              value,
              label: QUEUE_STATE_META[value].label,
            })))}
            {selectFilter(
              "channel",
              "Channel",
              channelOptions.map((value) => ({ value, label: CHANNEL_META[value].shortLabel })),
            )}
            {selectFilter(
              "account",
              "Account",
              accountOptions.map((value) => ({ value, label: value })),
            )}
            {selectFilter(
              "owner",
              "Owner",
              ownerOptions.map((value) => ({ value, label: value })),
            )}
            {selectFilter(
              "campaign",
              "Campaign",
              campaigns.map((c) => ({ value: c.id, label: c.name })),
            )}
            {(["from", "to"] as const).map((key) => (
              <label key={key} className="grid min-w-0 gap-1 text-xs">
                {key === "from" ? "From date" : "To date"}
                <Input
                  type="date"
                  className="min-w-0"
                  aria-label={key === "from" ? "Filter from date" : "Filter to date"}
                  value={filters[key]}
                  onChange={(e) => updateParam(key, e.target.value)}
                />
              </label>
            ))}
            {(["timeFrom", "timeTo"] as const).map((key) => (
              <label key={key} className="grid min-w-0 gap-1 text-xs">
                {key === "timeFrom" ? "From time" : "To time"}
                <Input
                  type="time"
                  className="min-w-0"
                  aria-label={key === "timeFrom" ? "Filter from time" : "Filter to time"}
                  value={filters[key]}
                  onChange={(e) => updateParam(key, e.target.value)}
                />
              </label>
            ))}
          </div>
        </section>
      )}

      {!owner && (
        <section className="lab-glass-card space-y-2">
          <h2 className="text-sm font-semibold">Publishing queue</h2>
          <p className="text-xs text-muted-foreground">
            View-only access. Ask an owner to pause, resume, retry or reschedule work.
          </p>
        </section>
      )}

      {owner && selected.length > 0 && (
        <section className="lab-glass-card space-y-3" aria-label="Bulk publishing actions">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="text-sm">{selected.length} selected</strong>
            <Button size="sm" variant="ghost" onClick={() => setSelected([])}>
              Clear selection
            </Button>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            {(["Pause", "Resume", "Retry failed", "Cancel"] as Recovery[]).map((action) => (
              <Button
                key={action}
                size="sm"
                variant={action === "Cancel" ? "ghost" : "outline"}
                disabled={!bulkCounts[action as keyof typeof bulkCounts]}
                onClick={() => void runBulk(action)}
              >
                {action}
              </Button>
            ))}
            <label className="grid min-w-0 gap-1 text-xs">
              Reschedule · {rescheduleZone}
              <Input
                type="datetime-local"
                className="min-w-0"
                aria-label="Reschedule time"
                value={rescheduleAt}
                onChange={(e) => setRescheduleAt(e.target.value)}
              />
            </label>
            <Button
              size="sm"
              variant="outline"
              disabled={!bulkCounts.Reschedule}
              onClick={() => void runBulk("Reschedule")}
            >
              Reschedule
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {selectedAttempts.length} target{selectedAttempts.length === 1 ? "" : "s"} selected ·
            accepted or completed work is skipped and cannot be recalled.
          </p>
        </section>
      )}

      {bulkResult ? (
        <section className="lab-glass-card space-y-2 text-xs" role="status" aria-label="Bulk action result">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="text-foreground">
              {bulkResult.action} result · {bulkResult.changed} updated · {bulkResult.skipped} skipped ·{" "}
              {bulkResult.failed.length} unresolved
            </strong>
            <Button size="sm" variant="ghost" onClick={() => setBulkResult(null)}>
              Dismiss
            </Button>
          </div>
          {bulkResult.failed.length ? (
            <div className="space-y-1">
              {bulkResult.failed.map((failure, index) => {
                const failedItem = deliverables.find((d) => d.id === failure.id);
                return (
                  <div
                    key={`${failure.id}-${index}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/30 p-2"
                  >
                    <span className="min-w-0 flex-1 break-words">
                      <strong className="text-foreground">{failure.title}</strong> · {failure.error}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        className="font-medium text-primary underline"
                        to={`${context.contentHref}?view=publish&item=${encodeURIComponent(failure.id)}`}
                        onClick={(e) => {
                          e.preventDefault();
                          focusQueueItem(failure.id);
                        }}
                      >
                        Open unresolved item
                      </Link>
                      {canOpen && failedItem && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openEditor(failedItem)}
                        >
                          Open editor
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-muted-foreground">All eligible selected work updated once.</p>
          )}
        </section>
      ) : null}

      {displayed.map((item) => {
        const itemAttempts = attemptsFor(item);
        const remediation = queueRemediationFor(itemAttempts);
        return (
          <div
            key={item.id}
            id={`queue-item-${item.id}`}
            tabIndex={-1}
            className="space-y-2 focus:outline-none"
          >
            {remediation.kind === "missed_approval" || remediation.kind === "connection_lost" ? (
              <div
                role="status"
                data-hold-reason={remediation.kind}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200"
              >
                <span className="min-w-0 flex-1 break-words">
                  <strong className="font-semibold">{remediation.label}:</strong>{" "}
                  {remediation.remediation}
                </span>
                {remediation.kind === "missed_approval" && canOpen ? (
                  <Button size="sm" variant="outline" onClick={() => openEditor(item)}>
                    Review &amp; approve
                  </Button>
                ) : remediation.kind === "connection_lost" && context.settingsHref ? (
                  <Button asChild size="sm" variant="outline">
                    <Link to={context.settingsHref}>Reconnect</Link>
                  </Button>
                ) : null}
              </div>
            ) : null}
            <Activity
              item={item}
              coordinated={false}
              selectable={owner}
              selected={selected.includes(item.id)}
              onSelect={(checked) => toggleSelected(item.id, checked)}
              onOpen={canOpen ? () => openEditor(item) : undefined}
              highlight={item.id === focusId}
            />
          </div>
        );
      })}

      {!displayed.length && (
        <div className="lab-glass-card space-y-2">
          <p className="text-sm text-muted-foreground">No activities match these filters.</p>
          {activeFilter && (
            <Button size="sm" variant="outline" onClick={clearFilters}>
              Clear filters
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

type AttentionCategory = "blocked" | "approvals" | "delivery" | "accounts";
type AttentionItem = {
  id: string;
  category: AttentionCategory;
  title: string;
  detail: string;
  href: string;
  tone: "neutral" | "info" | "success" | "warning" | "danger";
};

const CATEGORY_LABELS: Record<AttentionCategory | "all", string> = {
  all: "All",
  blocked: "Blocked",
  approvals: "Approvals",
  delivery: "Delivery",
  accounts: "Accounts",
};

function attentionItems(
  state: LabState,
  context: MarketingWorkspaceContext,
  params: URLSearchParams,
  workspaceTimeZone: string,
): AttentionItem[] {
  const items: AttentionItem[] = [];
  const today = dayAt(state.now, workspaceTimeZone);
  const contentHref = context.contentHref;
  const queueLink = (
    target: "publish" | "reviews",
    options: { item?: string; status?: string } = {},
  ) => {
    const next = new URLSearchParams();
    for (const key of PUBLISH_FILTER_KEYS) {
      const value = params.get(key);
      if (value) next.set(key, value);
    }
    next.set("view", target);
    if (options.item) next.set("item", options.item);
    if (options.status) next.set("status", options.status);
    return contentHref + "?" + next.toString();
  };
  const attemptsByItem = new Map<string, Attempt[]>();
  for (const attempt of state.delivery.attempts) {
    const list = attemptsByItem.get(attempt.deliverableId) ?? [];
    list.push(attempt);
    attemptsByItem.set(attempt.deliverableId, list);
  }
  const deliverableById = new Map(state.deliverables.map((item) => [item.id, item]));

  // Failed, unknown and held publications.
  const publicationIssues = new Map<
    string,
    { item: Item; attempts: Attempt[]; failed: boolean }
  >();
  for (const attempt of state.delivery.attempts) {
    if (!["failed", "unknown", "held"].includes(attempt.status)) continue;
    const item = deliverableById.get(attempt.deliverableId);
    if (!item) continue;
    const existing = publicationIssues.get(item.id);
    const failed = attempt.status !== "held";
    if (existing) {
      existing.attempts.push(attempt);
      existing.failed = existing.failed || failed;
    } else {
      publicationIssues.set(item.id, { item, attempts: [attempt], failed });
    }
  }
  for (const { item, attempts, failed } of publicationIssues.values()) {
    const remediation = queueRemediationFor(attempts);
    const states = [...new Set(attempts.map((a) => a.status))];
    const destinations = [...new Set(attempts.map((a) => a.destination))].slice(0, 3);
    items.push({
      id: "delivery-" + item.id,
      category: "delivery",
      title: `${item.title} · ${failed ? "Failed or unknown publication" : remediation.label || "Held publication"}`,
      detail: `${remediation.remediation ? remediation.remediation + " · " : ""}${states.join(", ")} · ${destinations.join(", ")}${attempts.length > destinations.length ? " …" : ""}`,
      href: queueLink("publish", { item: item.id, status: failed ? "failed" : "held" }),
      tone: failed ? "danger" : "warning",
    });
  }

  // Outstanding and overdue approvals.
  for (const item of state.deliverables) {
    if (item.status === "needs_review") {
      const overdue = !!item.editorial?.due && item.editorial.due < today;
      items.push({
        id: "review-" + item.id,
        category: "approvals",
        title: `${item.title} · ${overdue ? "Overdue approval" : "Awaiting approval"}`,
        detail: `${item.channelLabel} · ${item.editorial?.reviewer || state.library.policy}${item.editorial?.due ? ` · due ${item.editorial.due}` : ""}`,
        href: queueLink("reviews", { item: item.id }),
        tone: overdue ? "danger" : "warning",
      });
    } else if (item.status === "changes_requested") {
      items.push({
        id: "changes-" + item.id,
        category: "approvals",
        title: `${item.title} · Changes requested`,
        detail: `${item.channelLabel} · revision needed before approval`,
        href: queueLink("reviews", { item: item.id }),
        tone: "warning",
      });
    } else {
      const campaign = state.campaigns.find((c) => c.id === item.campaignId);
      const stale =
        !!item.editorial?.reviewKey &&
        item.editorial.reviewKey !== reviewKey(item, campaign) &&
        !["draft", "needs_review", "changes_requested"].includes(item.status);
      if (stale) {
        items.push({
          id: "stale-" + item.id,
          category: "approvals",
          title: `${item.title} · Approval expired`,
          detail: `${item.channelLabel} · resubmit for approval`,
          href: queueLink("publish", {
            item: item.id,
            status: queueStateFor(item, attemptsByItem.get(item.id) ?? []),
          }),
          tone: "danger",
        });
      }
    }
  }

  // Expired or disconnected accounts.
  for (const connection of state.connections) {
    if (connection.status === "connected") continue;
    const expired = connection.status === "expired";
    const settingsHref = context.settingsHref ?? context.contentHref;
    items.push({
      id: "connection-" + connection.id,
      category: "accounts",
      title: `${connection.name} · ${expired ? "Expired access" : "Disconnected"}`,
      detail: `${connection.selectedAccount || "No account selected"}${connection.reason ? " · " + connection.reason : ""}`,
      href: `${settingsHref}?connection=${encodeURIComponent(connection.id)}`,
      tone: expired ? "warning" : "neutral",
    });
  }

  // Blocked work and missing prerequisites from shared records.
  for (const item of state.deliverables) {
    if (
      ["published", "live", "draft", "needs_review", "changes_requested"].includes(item.status)
    )
      continue;
    const issues = batchPreview(state, item).issues.filter(
      (issue) => issue !== "Already published" && issue !== "Approval expired",
    );
    if (!issues.length) continue;
    items.push({
      id: "blocked-" + item.id,
      category: "blocked",
      title: `${item.title} · Blocked`,
      detail: [...new Set(issues)].join(" · "),
      href: queueLink("publish", {
        item: item.id,
        status: queueStateFor(item, attemptsByItem.get(item.id) ?? []),
      }),
      tone: "warning",
    });
  }
  return items;
}

export function ContentNeedsAttention({
  context,
  collapsible = false,
}: {
  context: MarketingWorkspaceContext;
  collapsible?: boolean;
}) {
  const { state, workspaceTimeZone } = useMarketingStore();
  const [params, setParams] = useSearchParams();
  const items = attentionItems(state, context, params, workspaceTimeZone);
  const activeCategory = (params.get("attention") ?? "all") as AttentionCategory | "all";
  const filtered =
    activeCategory === "all"
      ? items
      : items.filter((item) => item.category === activeCategory);
  const counts = {
    all: items.length,
    blocked: items.filter((item) => item.category === "blocked").length,
    approvals: items.filter((item) => item.category === "approvals").length,
    delivery: items.filter((item) => item.category === "delivery").length,
    accounts: items.filter((item) => item.category === "accounts").length,
  };
  function setCategory(category: AttentionCategory | "all") {
    const next = new URLSearchParams(params);
    if (category === "all") next.delete("attention");
    else next.set("attention", category);
    setParams(next, { replace: true });
  }
  const body = (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1.5">
        {(Object.keys(CATEGORY_LABELS) as Array<AttentionCategory | "all">).map((category) => (
          <Button
            key={category}
            size="sm"
            variant={activeCategory === category ? "default" : "outline"}
            aria-pressed={activeCategory === category}
            onClick={() => setCategory(category)}
          >
            {CATEGORY_LABELS[category]} · {counts[category]}
          </Button>
        ))}
      </div>
      {filtered.length ? (
        <div className="max-h-96 divide-y overflow-auto rounded-lg border">
          {filtered.map((item) => (
            <div key={item.id} className="editorial-row text-sm">
              <LabPill tone={item.tone}>{CATEGORY_LABELS[item.category]}</LabPill>
              <div className="min-w-0 flex-1">
                <strong className="block text-foreground">{item.title}</strong>
                <p className="mt-0.5 break-words text-xs text-muted-foreground">{item.detail}</p>
              </div>
              <Button asChild size="sm" variant="outline">
                <Link to={item.href}>Open</Link>
              </Button>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          {items.length ? "Nothing matches this filter." : "Nothing needs attention."}
        </p>
      )}
    </div>
  );
  if (collapsible) {
    return (
      <details className="lab-glass-card">
        <summary className="cursor-pointer text-sm font-semibold">
          Needs attention · {items.length}
        </summary>
        <div className="mt-3">{body}</div>
      </details>
    );
  }
  return (
    <section className="lab-glass-card space-y-3" aria-label="Needs attention">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Needs attention</h2>
          <p className="text-xs text-muted-foreground">
            Blocked work, approvals, delivery issues and account access.
          </p>
        </div>
        <LabPill tone={items.length ? "warning" : "success"}>
          {items.length ? `${items.length} open` : "Clear"}
        </LabPill>
      </div>
      {body}
    </section>
  );
}
