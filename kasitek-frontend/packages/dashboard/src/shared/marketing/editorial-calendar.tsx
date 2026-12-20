import { useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Input } from "@kasitek-labs/ui/input";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import { LabPill } from "@/shared/components/lab-page";
import { useMarketingStore } from "./marketing-store";
import { canEdit, editPatch, dayLabel } from "./editorial";
import { dayAt } from "./lab-state";
import { assessAudience, isDirect } from "./delivery-audience";
import { localInstant, zoneFor } from "./delivery-engine";
import { resolveTimeZone } from "../lib/timezone";
import { CHANNEL_META, STATUS_META } from "./marketing-fixtures";
import type {
  ChannelFormat,
  DeliverableStatus,
  MarketingDeliverable as Item,
} from "./marketing-types";

const step = 86400000;
const iso = (n: number) => new Date(n).toISOString().slice(0, 10);

function shiftIsoDay(day: string, deltaDays: number) {
  const parsed = Date.parse(day + "T00:00:00Z");
  if (!Number.isFinite(parsed)) return day;
  return iso(parsed + deltaDays * step);
}

function shortZone(tz: string) {
  if (tz === "Africa/Johannesburg") return "SAST";
  if (tz === "UTC") return "UTC";
  return tz.split("/").pop()?.replaceAll("_", " ") ?? tz;
}

export function EditorialCalendar({
  items,
  open,
  create,
  draftSeries,
}: {
  items: Item[];
  open: (item: Item) => void;
  create: (day: string) => void;
  draftSeries?: (seriesId: string, day?: string) => void;
}) {
  const { state, actor, mutate, now, campaigns, schedules, series, workspaceTimeZone } =
    useMarketingStore();
  const { confirm } = useConfirmationDialog();
  const today = dayAt(now, workspaceTimeZone);
  const [date, setDate] = useState(today);
  const [mode, setMode] = useState("Month");
  const [selected, setSelected] = useState<string[]>([]);
  const [target, setTarget] = useState(today);
  const [time, setTime] = useState("09:00");

  // Calendar filters
  const [scopeFilter, setScopeFilter] = useState<"all" | "standalone" | "series" | "campaign">("all");
  const [seriesFilter, setSeriesFilter] = useState("");
  const [campaignFilter, setCampaignFilter] = useState("");
  const [channelFilter, setChannelFilter] = useState<ChannelFormat | "">("");
  const [statusFilter, setStatusFilter] = useState<DeliverableStatus | "">("");
  const [ownerFilter, setOwnerFilter] = useState("");

  // Series move modal state
  const [seriesMove, setSeriesMove] = useState<{
    rows: Item[];
    day: string;
    at?: string;
    scope: "single" | "future";
  } | null>(null);

  const editable = actor === "owner" || actor === "editor";
  const start = Date.parse(mode === "Month" ? date.slice(0, 7) + "-01" : date);
  const monday = start - ((new Date(start).getUTCDay() + 6) % 7) * step;
  const days = Array.from({ length: mode === "Week" ? 7 : 42 }, (_, i) => iso(monday + i * step));
  const campaign = (item: Item) => campaigns.find((c) => c.id === item.campaignId);
  const seriesFor = (item: Item) => series.find((s) => s.id === item.seriesId);
  const zone = (item: Item) => {
    const seriesItem = seriesFor(item);
    if (seriesItem) return resolveTimeZone(seriesItem.timezone, workspaceTimeZone);
    const linkedCampaign = campaign(item);
    return linkedCampaign ? zoneFor(linkedCampaign) : workspaceTimeZone;
  };
  const coords = (item: Item) => item.scheduledDate + "T" + item.scheduledTime;
  const instant = (item: Item) => localInstant(coords(item), zone(item));

  const visibleItems = items.filter((item) => {
    if (scopeFilter === "standalone" && (item.campaignId || item.seriesId)) return false;
    if (scopeFilter === "series" && !item.seriesId) return false;
    if (scopeFilter === "campaign" && !item.campaignId) return false;
    if (seriesFilter && item.seriesId !== seriesFilter) return false;
    if (campaignFilter && item.campaignId !== campaignFilter) return false;
    if (channelFilter && item.format !== channelFilter) return false;
    if (statusFilter && item.status !== statusFilter) return false;
    if (ownerFilter && item.owner !== ownerFilter) return false;
    return true;
  });

  function overlap(a: Item, b: Item) {
    if (
      a.id === b.id ||
      !a.scheduledDate ||
      !b.scheduledDate ||
      a.format !== b.format ||
      (a.editorial?.account ?? "") !== (b.editorial?.account ?? "") ||
      a.scheduledTime.length !== 5 ||
      b.scheduledTime.length !== 5
    )
      return false;
    if (!isDirect(a.format) && a.channelLabel !== b.channelLabel) return false;
    if (instant(a) !== instant(b)) return false;
    if (!isDirect(a.format)) return true;
    const contacts = (i: Item) =>
      assessAudience(state, i.campaignId, a.format === "email" ? "email" : "whatsapp", undefined, i)
        .filter((r) => !r.reason)
        .map((r) => r.contact.id);
    const ids = new Set(contacts(a));
    return contacts(b).some((id) => ids.has(id));
  }

  const scheduleConfirmed = (item: Item) =>
    !!item.scheduledDate &&
    ["approved", "scheduled", "preloaded", "live", "published"].includes(item.status);
  const ownerOptions = [...new Set(items.map((item) => item.owner))].sort();
  const movable = visibleItems.filter((i) => canEdit(i) && selected.includes(i.id));

  function computeSeriesImpact(rows: Item[], day: string, at: string | undefined, scope: "single" | "future") {
    const primary = rows[0];
    const deltaDays =
      day && primary?.scheduledDate
        ? Math.round(
            (Date.parse(day + "T00:00:00Z") - Date.parse(primary.scheduledDate + "T00:00:00Z")) /
              step,
          )
        : 0;
    const affected: { item: Item; nextDay: string; nextTime: string }[] = [];
    const untouched: Item[] = [];
    if (scope === "single" || !day) {
      for (const r of rows) {
        affected.push({
          item: r,
          nextDay: day,
          nextTime: at || r.scheduledTime || "09:00",
        });
      }
    } else {
      const seriesIds = new Set(rows.map((r) => r.seriesId).filter(Boolean));
      for (const item of state.deliverables) {
        const inRows = rows.some((r) => r.id === item.id);
        const isFutureInSeries =
          item.seriesId &&
          seriesIds.has(item.seriesId) &&
          item.scheduledDate &&
          primary?.scheduledDate &&
          item.scheduledDate >= primary.scheduledDate;
        if (!inRows && !isFutureInSeries) continue;
        if (item.fixedDate || !canEdit(item)) {
          untouched.push(item);
          continue;
        }
        affected.push({
          item,
          nextDay: inRows ? day : shiftIsoDay(item.scheduledDate, deltaDays),
          nextTime: inRows ? at || item.scheduledTime || "09:00" : item.scheduledTime || "09:00",
        });
      }
    }
    const proposed = affected.map(({ item, nextDay, nextTime }) => ({
      ...item,
      scheduledDate: nextDay,
      scheduledTime: nextTime,
    }));
    const others = state.deliverables.filter((i) => !proposed.some((p) => p.id === i.id));
    const collisions = proposed.filter((a) => [...others, ...proposed].some((b) => overlap(a, b)));
    return { affected, untouched, collisions, deltaDays };
  }

  function applySeriesMove() {
    if (!seriesMove) return;
    const { rows, day, at, scope } = seriesMove;
    const { affected, deltaDays } = computeSeriesImpact(rows, day, at, scope);
    if (
      mutate(
        scope === "future"
          ? `Moved ${affected.length} series edition${affected.length === 1 ? "" : "s"}`
          : `Moved ${affected.length} edition${affected.length === 1 ? "" : "s"}`,
        (d) => {
          for (const { item, nextDay, nextTime } of affected) {
            const found = d.deliverables.find((x) => x.id === item.id);
            if (!found || found.version !== item.version || !canEdit(found))
              throw Error("Content changed. Try again.");
            Object.assign(found, editPatch(found), {
              scheduledDate: nextDay,
              scheduledDayLabel: dayLabel(nextDay),
              scheduledTime: nextTime,
            });
          }
          if (scope === "future" && deltaDays !== 0) {
            const sIds = new Set(rows.map((r) => r.seriesId).filter(Boolean));
            for (const s of d.series) {
              if (sIds.has(s.id) && s.nextDate) {
                s.nextDate = shiftIsoDay(s.nextDate, deltaDays);
              }
            }
          }
        },
      )
    ) {
      setSelected([]);
      setSeriesMove(null);
    }
  }

  async function move(rows: Item[], day: string, at?: string) {
    if (!editable || !rows.length) return;
    if (day && rows.some((r) => r.seriesId)) {
      setSeriesMove({ rows, day, at, scope: "single" });
      return;
    }
    const proposed = rows.map((i) => ({
      ...i,
      scheduledDate: day,
      scheduledTime: at || i.scheduledTime || "09:00",
    }));
    const others = state.deliverables.filter((i) => !rows.some((r) => i.id === r.id));
    const collisions = proposed.filter((a) => [...others, ...proposed].some((b) => overlap(a, b)));
    if (
      !(await confirm({
        title: day ? "Move content?" : "Remove planned date?",
        description:
          rows.map((i) => i.title).join(", ") +
          " · " +
          dayLabel(day) +
          ". Changes return to draft." +
          (collisions.length
            ? " Timing conflict: " + collisions.map((i) => i.title).join(", ")
            : ""),
        confirmLabel: "Move",
      }))
    )
      return;
    if (
      mutate("Moved " + rows.length + " content items", (d) => {
        for (const row of proposed) {
          const i = d.deliverables.find((i) => i.id === row.id);
          if (!i || i.version !== row.version || !canEdit(i))
            throw Error("Content changed. Try again.");
          Object.assign(i, editPatch(i), {
            scheduledDate: day,
            scheduledDayLabel: dayLabel(day),
            scheduledTime: row.scheduledTime,
          });
        }
      })
    )
      setSelected([]);
  }

  function scopeTag(item: Item) {
    const c = campaign(item);
    const s = seriesFor(item);
    if (c && s) return `${s.name} · ${c.name}`;
    if (c) return `Campaign · ${c.name}`;
    if (s) return `Series · ${s.name}`;
    return "Standalone";
  }

  function chip(item: Item) {
    const picked = selected.includes(item.id);
    const st = STATUS_META[item.status];
    return (
      <button
        key={item.id}
        type="button"
        title={`${item.title} · ${item.channelLabel} · ${item.scheduledTime || "Unscheduled"} ${shortZone(zone(item))} · ${st.label} · ${scopeTag(item)}`}
        draggable={editable && canEdit(item)}
        onDragStart={(e) => e.dataTransfer.setData("text/plain", item.id)}
        onClick={() => open(item)}
      >
        <span className="block font-medium text-foreground">
          {picked ? "✓ " : ""}
          {item.title}
        </span>
        <span className="mt-0.5 block text-[10.5px] text-muted-foreground">
          {item.scheduledDate ? `${item.scheduledTime} ${shortZone(zone(item))} · ` : ""}
          {item.channelLabel}
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px]">
          <span className="lab-status-dot" data-tone={st.tone}>
            {st.label}
          </span>
          <span className="text-muted-foreground">· {scopeTag(item)}</span>
          {item.scheduledDate ? (
            <span
              data-schedule-state={scheduleConfirmed(item) ? "confirmed" : "tentative"}
              className={
                "rounded px-1 text-[9.5px] font-medium " +
                (scheduleConfirmed(item)
                  ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300"
                  : "bg-amber-500/15 text-amber-800 dark:text-amber-300")
              }
            >
              {scheduleConfirmed(item) ? "Confirmed" : "Tentative"}
            </span>
          ) : null}
        </span>
      </button>
    );
  }

  const sorted = visibleItems.slice().sort((a, b) => coords(a).localeCompare(coords(b)));
  const agenda = sorted.filter(
    (i) => mode === "List" || !i.scheduledDate || days.includes(i.scheduledDate),
  );
  const movePreview = seriesMove
    ? computeSeriesImpact(seriesMove.rows, seriesMove.day, seriesMove.at, seriesMove.scope)
    : null;

  return (
    <div className="lab-glass-card editorial-panel space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {["Month", "Week", "List"].map((m) => (
          <Button
            key={m}
            variant={m === mode ? "default" : "outline"}
            size="sm"
            onClick={() => setMode(m)}
          >
            {m}
          </Button>
        ))}
        {mode !== "List" && (
          <>
            <Button
              variant="ghost"
              aria-label="Previous period"
              onClick={() => setDate(mode === "Week" ? iso(start - 7 * step) : iso(start - step))}
            >
              ‹
            </Button>
            <Input
              type="date"
              className="w-auto"
              aria-label="Calendar date"
              value={date}
              onChange={(e) => setDate(e.target.value || today)}
            />
            <Button
              variant="ghost"
              aria-label="Next period"
              onClick={() =>
                setDate(mode === "Week" ? iso(start + 7 * step) : iso(start + 32 * step))
              }
            >
              ›
            </Button>
            <Button size="sm" variant="outline" onClick={() => setDate(today)}>
              Today
            </Button>
          </>
        )}
      </div>

      {/* Calendar filters */}
      <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-secondary/15 p-2.5 text-xs">
        <select
          aria-label="Filter by scope"
          className="h-8 rounded-md border bg-background px-2 text-xs"
          value={scopeFilter}
          onChange={(e) =>
            setScopeFilter(e.target.value as "all" | "standalone" | "series" | "campaign")
          }
        >
          <option value="all">All scopes</option>
          <option value="standalone">Standalone only</option>
          <option value="series">Series editions</option>
          <option value="campaign">Campaign linked</option>
        </select>
        <select
          aria-label="Filter by series"
          className="h-8 rounded-md border bg-background px-2 text-xs"
          value={seriesFilter}
          onChange={(e) => setSeriesFilter(e.target.value)}
        >
          <option value="">All series</option>
          {series.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by campaign"
          className="h-8 rounded-md border bg-background px-2 text-xs"
          value={campaignFilter}
          onChange={(e) => setCampaignFilter(e.target.value)}
        >
          <option value="">All campaigns</option>
          {campaigns.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by channel"
          className="h-8 rounded-md border bg-background px-2 text-xs"
          value={channelFilter}
          onChange={(e) => setChannelFilter(e.target.value as ChannelFormat | "")}
        >
          <option value="">All channels</option>
          {(Object.keys(CHANNEL_META) as ChannelFormat[]).map((f) => (
            <option key={f} value={f}>
              {CHANNEL_META[f].shortLabel}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by review state"
          className="h-8 rounded-md border bg-background px-2 text-xs"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as DeliverableStatus | "")}
        >
          <option value="">All states</option>
          {(Object.keys(STATUS_META) as DeliverableStatus[]).map((st) => (
            <option key={st} value={st}>
              {STATUS_META[st].label}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by owner"
          className="h-8 rounded-md border bg-background px-2 text-xs"
          value={ownerFilter}
          onChange={(e) => setOwnerFilter(e.target.value)}
        >
          <option value="">All owners</option>
          {ownerOptions.map((owner) => (
            <option key={owner} value={owner}>
              {owner}
            </option>
          ))}
        </select>
        {(scopeFilter !== "all" ||
          seriesFilter ||
          campaignFilter ||
          channelFilter ||
          statusFilter ||
          ownerFilter) && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setScopeFilter("all");
              setSeriesFilter("");
              setCampaignFilter("");
              setChannelFilter("");
              setStatusFilter("");
              setOwnerFilter("");
            }}
          >
            Reset filters
          </Button>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        Local campaign & series times · Standalone items in {workspaceTimeZone}
      </p>

      {editable && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border p-3">
          <strong className="text-xs">{movable.length} selected</strong>
          <Input
            type="date"
            aria-label="Move to date"
            className="w-auto"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          />
          <Input
            type="time"
            aria-label="Move to time"
            className="w-auto"
            value={time}
            onChange={(e) => setTime(e.target.value)}
          />
          <Button
            size="sm"
            disabled={!movable.length || !target || !time}
            onClick={() => move(movable, target, time)}
          >
            Move selected
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!movable.length}
            onClick={() => move(movable, "")}
          >
            Clear dates
          </Button>
        </div>
      )}

      {mode !== "List" && (
        <>
          <details className="editorial-day" open>
            <summary className="cursor-pointer text-xs font-semibold">
              Unscheduled ({visibleItems.filter((i) => !i.scheduledDate).length})
            </summary>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {visibleItems.filter((i) => !i.scheduledDate).map(chip)}
              {!visibleItems.some((i) => !i.scheduledDate) ? (
                <span className="text-[11px] text-muted-foreground">None unscheduled</span>
              ) : null}
            </div>
          </details>
          <div className="editorial-grid cs-calendar">
            {days.map((day) => (
              <div
                className={"editorial-day " + (day === today ? "ring-1 ring-primary" : "")}
                key={day}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const item = visibleItems.find(
                    (i) => i.id === e.dataTransfer.getData("text/plain"),
                  );
                  if (item && canEdit(item)) void move([item], day);
                }}
              >
                <span className="text-xs font-medium">
                  {new Date(day).toLocaleDateString("en-GB", {
                    day: "numeric",
                    weekday: "short",
                    month: "short",
                    timeZone: "UTC",
                  })}
                </span>
                {sorted.filter((i) => i.scheduledDate === day).map(chip)}
                {scopeFilter !== "standalone" &&
                  series
                    .filter(
                      (s) =>
                        s.active &&
                        s.nextDate === day &&
                        (!seriesFilter || s.id === seriesFilter) &&
                        (!channelFilter || s.format === channelFilter),
                    )
                    .map((s) => (
                      <div
                        key={s.id}
                        className="mt-1 rounded border border-dashed bg-background/60 p-1.5 text-[11px]"
                      >
                        <div className="font-medium text-foreground">↻ {s.name}</div>
                        <div className="text-[10px] text-muted-foreground">
                          {s.scheduledTime} {shortZone(s.timezone)} · {s.channelLabel}
                        </div>
                        {editable && draftSeries && (
                          <button
                            type="button"
                            className="editorial-add-btn mt-1 text-[10.5px]"
                            onClick={() => draftSeries(s.id, day)}
                          >
                            Draft edition
                          </button>
                        )}
                      </div>
                    ))}
                {schedules
                  .filter(
                    (s) =>
                      s.active &&
                      s.nextAt &&
                      dayAt(s.nextAt, resolveTimeZone(s.timezone, workspaceTimeZone)) === day,
                  )
                  .map((s) => (
                    <p className="mt-1 text-[11px] text-muted-foreground break-words" key={s.id}>
                      ↻ {s.title}
                    </p>
                  ))}
                {editable && (
                  <button
                    type="button"
                    className="editorial-add-btn"
                    aria-label={"Add content on " + day}
                    onClick={() => create(day)}
                  >
                    +
                  </button>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      <h3 className="text-sm font-semibold">Agenda ({agenda.length})</h3>
      <div className="divide-y">
        {agenda.map((item) => (
          <div className="editorial-row text-sm" key={item.id}>
            {editable && canEdit(item) && (
              <input
                type="checkbox"
                className="size-4"
                checked={selected.includes(item.id)}
                aria-label={"Move " + item.title}
                onChange={(e) =>
                  setSelected(
                    e.target.checked
                      ? [...selected, item.id]
                      : selected.filter((id) => id !== item.id),
                  )
                }
              />
            )}
            <button type="button" className="min-w-0 flex-1 text-left" onClick={() => open(item)}>
              <span className="font-medium text-foreground">{item.title}</span>
              <span className="block text-xs text-muted-foreground">
                {item.channelLabel} · {dayLabel(item.scheduledDate)}{" "}
                {item.scheduledDate && item.scheduledTime} · {shortZone(zone(item))} ·{" "}
                {scopeTag(item)}
              </span>
            </button>
            <LabPill tone={STATUS_META[item.status].tone}>
              {STATUS_META[item.status].label}
            </LabPill>
            {item.scheduledDate ? (
              <span
                data-schedule-state={scheduleConfirmed(item) ? "confirmed" : "tentative"}
                className="text-[10px] font-medium text-muted-foreground"
              >
                {scheduleConfirmed(item) ? "Confirmed" : "Tentative"}
              </span>
            ) : null}
            {state.deliverables.some((other) => overlap(item, other)) && (
              <strong className="text-xs text-amber-700 dark:text-amber-300">
                Timing conflict
              </strong>
            )}
          </div>
        ))}
        {!agenda.length && (
          <p className="py-4 text-xs text-muted-foreground">
            No content matches the selected calendar filters.
          </p>
        )}
      </div>

      {/* Series Edition Move Dialog */}
      <Dialog
        open={Boolean(seriesMove)}
        onOpenChange={(isOpen) => {
          if (!isOpen) setSeriesMove(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Move series edition</DialogTitle>
            <DialogDescription>
              Choose whether to move only this edition or shift this and future editions in the
              series.
            </DialogDescription>
          </DialogHeader>
          {seriesMove && movePreview && (
            <div className="space-y-4 text-xs">
              <div className="grid gap-2">
                <label className="flex items-start gap-2 rounded-lg border p-3">
                  <input
                    type="radio"
                    name="series-move-scope"
                    checked={seriesMove.scope === "single"}
                    onChange={() => setSeriesMove({ ...seriesMove, scope: "single" })}
                    className="mt-0.5"
                  />
                  <span>
                    <strong className="block text-foreground">Move this edition only</strong>
                    <span className="text-muted-foreground">
                      Future editions keep their current cadence and dates.
                    </span>
                  </span>
                </label>
                <label className="flex items-start gap-2 rounded-lg border p-3">
                  <input
                    type="radio"
                    name="series-move-scope"
                    checked={seriesMove.scope === "future"}
                    onChange={() => setSeriesMove({ ...seriesMove, scope: "future" })}
                    className="mt-0.5"
                  />
                  <span>
                    <strong className="block text-foreground">
                      Move this and future editions ({movePreview.deltaDays >= 0 ? "+" : ""}
                      {movePreview.deltaDays}d)
                    </strong>
                    <span className="text-muted-foreground">
                      Shifts unpublished upcoming editions and the next series date. Published or
                      fixed-date editions stay untouched.
                    </span>
                  </span>
                </label>
              </div>

              <div className="space-y-2 rounded-lg border bg-secondary/15 p-3">
                <strong className="text-foreground">
                  Impact preview · {movePreview.affected.length} item
                  {movePreview.affected.length === 1 ? "" : "s"} affected
                </strong>
                <ul className="space-y-1 text-muted-foreground">
                  {movePreview.affected.map(({ item, nextDay, nextTime }) => (
                    <li key={item.id}>
                      • <strong className="text-foreground">{item.title}</strong>:{" "}
                      {dayLabel(item.scheduledDate)} → {dayLabel(nextDay)} {nextTime} (returns to
                      draft for review)
                    </li>
                  ))}
                </ul>
                {movePreview.untouched.length > 0 && (
                  <p className="text-muted-foreground">
                    Untouched (published/fixed):{" "}
                    {movePreview.untouched.map((i) => i.title).join(", ")}
                  </p>
                )}
                {movePreview.collisions.length > 0 && (
                  <p className="font-medium text-amber-700 dark:text-amber-300">
                    Timing conflict with:{" "}
                    {movePreview.collisions.map((i) => i.title).join(", ")}
                  </p>
                )}
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setSeriesMove(null)}>
              Cancel
            </Button>
            <Button onClick={applySeriesMove}>Move</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
