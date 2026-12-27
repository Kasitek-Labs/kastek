import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@kasitek-labs/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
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

export type TimeZoneShiftPreview = {
  timeZone: string;
  sourceOffsetMinutes: number | null;
  destOffsetMinutes: number | null;
  sourceOffsetLabel: string;
  destOffsetLabel: string;
  deltaMinutes: number;
  hasShift: boolean;
  direction: "none" | "spring-forward" | "fall-back";
  invalidDestination: boolean;
  summary: string;
};

export function getTimeZoneOffsetMinutes(instantMs: number, timeZone: string): number {
  const tz = resolveTimeZone(timeZone, "UTC");
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(instantMs));
  const value = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(
    value("year"),
    value("month") - 1,
    value("day"),
    value("hour"),
    value("minute"),
    value("second"),
  );
  return Math.round((asUtc - instantMs) / 60000);
}

function formatOffsetLabel(minutes: number): string {
  const sign = minutes >= 0 ? "+" : "-";
  const abs = Math.abs(minutes);
  const hours = String(Math.floor(abs / 60)).padStart(2, "0");
  const mins = String(abs % 60).padStart(2, "0");
  return `UTC${sign}${hours}:${mins}`;
}

export function describeTimezoneShift(
  sourceDate: string,
  sourceTime: string,
  destDate: string,
  destTime: string,
  timeZone: string,
): TimeZoneShiftPreview {
  const tz = resolveTimeZone(timeZone, "UTC");
  const cleanSourceTime = sourceTime && sourceTime.length === 5 ? sourceTime : "09:00";
  const cleanDestTime = destTime && destTime.length === 5 ? destTime : cleanSourceTime;
  const sourceInstant = sourceDate ? localInstant(`${sourceDate}T${cleanSourceTime}`, tz) : NaN;
  const sourceOffsetMinutes = Number.isFinite(sourceInstant)
    ? getTimeZoneOffsetMinutes(sourceInstant, tz)
    : sourceDate
      ? getTimeZoneOffsetMinutes(Date.parse(`${sourceDate}T12:00:00Z`), tz)
      : null;
  const destInstant = destDate ? localInstant(`${destDate}T${cleanDestTime}`, tz) : NaN;
  const invalidDestination = Boolean(destDate && !Number.isFinite(destInstant));
  const destOffsetMinutes = Number.isFinite(destInstant)
    ? getTimeZoneOffsetMinutes(destInstant, tz)
    : destDate
      ? getTimeZoneOffsetMinutes(Date.parse(`${destDate}T12:00:00Z`), tz)
      : null;
  const sourceOffsetLabel =
    sourceOffsetMinutes === null ? "Unscheduled" : formatOffsetLabel(sourceOffsetMinutes);
  const destOffsetLabel =
    destOffsetMinutes === null ? "Unscheduled" : formatOffsetLabel(destOffsetMinutes);

  if (invalidDestination) {
    return {
      timeZone: tz,
      sourceOffsetMinutes,
      destOffsetMinutes,
      sourceOffsetLabel,
      destOffsetLabel,
      deltaMinutes: 0,
      hasShift: true,
      direction: "spring-forward",
      invalidDestination: true,
      summary: `Selected local time (${destDate} ${cleanDestTime}) does not exist in ${tz} due to a DST spring-forward gap. Choose another time.`,
    };
  }

  if (sourceOffsetMinutes === null || destOffsetMinutes === null) {
    return {
      timeZone: tz,
      sourceOffsetMinutes,
      destOffsetMinutes,
      sourceOffsetLabel,
      destOffsetLabel,
      deltaMinutes: 0,
      hasShift: false,
      direction: "none",
      invalidDestination: false,
      summary: `Destination offset: ${tz} (${destOffsetLabel}).`,
    };
  }

  const deltaMinutes = destOffsetMinutes - sourceOffsetMinutes;
  if (deltaMinutes === 0) {
    return {
      timeZone: tz,
      sourceOffsetMinutes,
      destOffsetMinutes,
      sourceOffsetLabel,
      destOffsetLabel,
      deltaMinutes: 0,
      hasShift: false,
      direction: "none",
      invalidDestination: false,
      summary: `No DST offset shift (${tz} · ${destOffsetLabel}).`,
    };
  }

  const direction = deltaMinutes > 0 ? "spring-forward" : "fall-back";
  const sign = deltaMinutes > 0 ? "+" : "";
  return {
    timeZone: tz,
    sourceOffsetMinutes,
    destOffsetMinutes,
    sourceOffsetLabel,
    destOffsetLabel,
    deltaMinutes,
    hasShift: true,
    direction,
    invalidDestination: false,
    summary: `DST ${direction} (${sign}${deltaMinutes} min): ${tz} shifts from ${sourceOffsetLabel} to ${destOffsetLabel}.`,
  };
}

type PersistedCalendarFilters = {
  mode?: string;
  date?: string;
  scopeFilter?: "all" | "standalone" | "series" | "campaign";
  seriesFilter?: string;
  campaignFilter?: string;
  channelFilter?: ChannelFormat | "";
  statusFilter?: DeliverableStatus | "";
  ownerFilter?: string;
};

function readPersistedFilters(key: string): PersistedCalendarFilters {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as PersistedCalendarFilters;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writePersistedFilters(key: string, value: PersistedCalendarFilters) {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private browsing errors.
  }
}

function clearPersistedFilters(key: string) {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // Ignore storage errors.
  }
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
  const { state, actor, mutate, now, campaigns, schedules, series, workspaceTimeZone, scopeKey } =
    useMarketingStore();
  const [params, setParams] = useSearchParams();
  const { confirm } = useConfirmationDialog();
  const today = dayAt(now, workspaceTimeZone);
  const filterStorageKey = `${scopeKey}:calendar-filters`;
  const [initialFilters] = useState<PersistedCalendarFilters>(() => {
    const stored = readPersistedFilters(filterStorageKey);
    const urlMode = params.get("calView");
    const urlScope = params.get("scope");
    const urlSeries = params.get("series");
    const urlCampaign = params.get("campaign");
    const urlChannel = params.get("channel");
    const urlStatus = params.get("status");
    const urlOwner = params.get("owner");
    return {
      mode:
        urlMode && ["Month", "Week", "List"].includes(urlMode)
          ? urlMode
          : stored.mode && ["Month", "Week", "List"].includes(stored.mode)
            ? stored.mode
            : "Month",
      date: stored.date || today,
      scopeFilter:
        urlScope && ["all", "standalone", "series", "campaign"].includes(urlScope)
          ? (urlScope as "all" | "standalone" | "series" | "campaign")
          : stored.scopeFilter ?? "all",
      seriesFilter: urlSeries ?? stored.seriesFilter ?? "",
      campaignFilter: urlCampaign ?? stored.campaignFilter ?? "",
      channelFilter: ((urlChannel ?? stored.channelFilter ?? "") as ChannelFormat | ""),
      statusFilter: ((urlStatus ?? stored.statusFilter ?? "") as DeliverableStatus | ""),
      ownerFilter: urlOwner ?? stored.ownerFilter ?? "",
    };
  });
  const [date, setDate] = useState(initialFilters.date ?? today);
  const [mode, setMode] = useState(initialFilters.mode ?? "Month");
  const [selected, setSelected] = useState<string[]>([]);
  const [target, setTarget] = useState(today);
  const [time, setTime] = useState("09:00");

  // Calendar filters
  const [scopeFilter, setScopeFilter] = useState<"all" | "standalone" | "series" | "campaign">(
    initialFilters.scopeFilter ?? "all",
  );
  const [seriesFilter, setSeriesFilter] = useState(initialFilters.seriesFilter ?? "");
  const [campaignFilter, setCampaignFilter] = useState(initialFilters.campaignFilter ?? "");
  const [channelFilter, setChannelFilter] = useState<ChannelFormat | "">(
    initialFilters.channelFilter ?? "",
  );
  const [statusFilter, setStatusFilter] = useState<DeliverableStatus | "">(
    initialFilters.statusFilter ?? "",
  );
  const [ownerFilter, setOwnerFilter] = useState(initialFilters.ownerFilter ?? "");

  // Unified move preview modal state (used by drag-and-drop, keyboard, Move date button, and bulk move)
  const [pendingMove, setPendingMove] = useState<{
    rows: Item[];
    day: string;
    at: string;
    scope: "single" | "future";
  } | null>(null);

  useEffect(() => {
    const nextStored: PersistedCalendarFilters = {
      mode,
      date,
      scopeFilter,
      seriesFilter,
      campaignFilter,
      channelFilter,
      statusFilter,
      ownerFilter,
    };
    writePersistedFilters(filterStorageKey, nextStored);
    const next = new URLSearchParams(params);
    let changed = false;
    const syncParam = (k: string, v: string) => {
      const cur = next.get(k) ?? "";
      if (v) {
        if (cur !== v) {
          next.set(k, v);
          changed = true;
        }
      } else if (next.has(k)) {
        next.delete(k);
        changed = true;
      }
    };
    if (params.get("view") === "calendar") {
      syncParam("calView", mode !== "Month" ? mode : "");
      syncParam("scope", scopeFilter !== "all" ? scopeFilter : "");
      syncParam("series", seriesFilter);
      syncParam("campaign", campaignFilter);
      syncParam("channel", channelFilter);
      syncParam("status", statusFilter);
      syncParam("owner", ownerFilter);
      if (changed) setParams(next, { replace: true });
    }
  }, [
    mode,
    date,
    scopeFilter,
    seriesFilter,
    campaignFilter,
    channelFilter,
    statusFilter,
    ownerFilter,
    filterStorageKey,
    params,
    setParams,
  ]);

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

  function applyPendingMove() {
    if (!pendingMove || !pendingMove.day) return;
    const { rows, day, at, scope } = pendingMove;
    const hasSeries = rows.some((r) => r.seriesId);
    const effectiveScope = hasSeries ? scope : "single";
    const { affected, deltaDays } = computeSeriesImpact(rows, day, at, effectiveScope);
    if (
      mutate(
        hasSeries && effectiveScope === "future"
          ? `Moved ${affected.length} series edition${affected.length === 1 ? "" : "s"}`
          : `Moved ${affected.length} content item${affected.length === 1 ? "" : "s"}`,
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
          if (hasSeries && effectiveScope === "future" && deltaDays !== 0) {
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
      setPendingMove(null);
    }
  }

  async function move(rows: Item[], day: string, at?: string) {
    if (!editable || !rows.length) return;
    if (day) {
      const primary = rows[0];
      setPendingMove({
        rows,
        day,
        at: at || primary?.scheduledTime || "09:00",
        scope: "single",
      });
      return;
    }
    if (
      !(await confirm({
        title: "Remove planned date?",
        description:
          rows.map((i) => i.title).join(", ") + " · Unscheduled. Changes return to draft.",
        confirmLabel: "Clear dates",
      }))
    )
      return;
    if (
      mutate("Cleared dates for " + rows.length + " content items", (d) => {
        for (const row of rows) {
          const i = d.deliverables.find((i) => i.id === row.id);
          if (!i || i.version !== row.version || !canEdit(i))
            throw Error("Content changed. Try again.");
          Object.assign(i, editPatch(i), {
            scheduledDate: "",
            scheduledDayLabel: dayLabel(""),
            scheduledTime: "",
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

  function openMovePicker(item: Item, deltaDays = 0) {
    if (!editable || !canEdit(item)) return;
    const baseDay = item.scheduledDate || today;
    const nextDay = deltaDays ? shiftIsoDay(baseDay, deltaDays) : baseDay;
    void move([item], nextDay, item.scheduledTime || "09:00");
  }

  function chip(item: Item) {
    const picked = selected.includes(item.id);
    const st = STATUS_META[item.status];
    const itemCanEdit = editable && canEdit(item);
    return (
      <div
        key={item.id}
        data-calendar-card={item.id}
        style={{ gridColumn: 2 }}
        className="mt-1 min-w-0 rounded-[7px] border border-[color:color-mix(in_srgb,var(--kt-accent)_18%,transparent)] bg-[var(--kt-soft)] p-[6px_7px] text-[11.5px] leading-[1.35] text-[var(--kt-ink)]"
        draggable={itemCanEdit}
        onDragStart={(e) => e.dataTransfer.setData("text/plain", item.id)}
      >
        <Button
          type="button"
          variant="ghost"
          className="!m-0 !block !h-auto !w-full !border-0 !bg-transparent !p-0 text-left font-normal whitespace-normal focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          title={`${item.title} · ${item.channelLabel} · ${item.scheduledTime || "Unscheduled"} ${shortZone(zone(item))} · ${st.label} · ${scopeTag(item)}`}
          onKeyDown={(e) => {
            if (!itemCanEdit) return;
            if (e.key === "ArrowLeft") {
              e.preventDefault();
              e.stopPropagation();
              openMovePicker(item, -1);
            } else if (e.key === "ArrowRight") {
              e.preventDefault();
              e.stopPropagation();
              openMovePicker(item, 1);
            }
          }}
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
        </Button>
        {itemCanEdit && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={`Move date for ${item.title}`}
            className="!mt-1 !inline-block !h-auto !w-auto !rounded !border !border-border/70 !bg-background/85 !px-1.5 !py-0.5 !text-[10px] font-medium text-foreground hover:!bg-background"
            onClick={(e) => {
              e.stopPropagation();
              openMovePicker(item);
            }}
          >
            Move date
          </Button>
        )}
      </div>
    );
  }

  const sorted = visibleItems.slice().sort((a, b) => coords(a).localeCompare(coords(b)));
  const agenda = sorted.filter(
    (i) => mode === "List" || !i.scheduledDate || days.includes(i.scheduledDate),
  );
  const movePreview = pendingMove
    ? computeSeriesImpact(
        pendingMove.rows,
        pendingMove.day,
        pendingMove.at,
        pendingMove.rows.some((r) => r.seriesId) ? pendingMove.scope : "single",
      )
    : null;
  const moveIsSeries = Boolean(pendingMove?.rows.some((r) => r.seriesId));
  const primaryMoveItem = pendingMove?.rows[0];
  const shiftPreview =
    pendingMove && primaryMoveItem
      ? describeTimezoneShift(
          primaryMoveItem.scheduledDate,
          primaryMoveItem.scheduledTime || "09:00",
          pendingMove.day,
          pendingMove.at || primaryMoveItem.scheduledTime || "09:00",
          zone(primaryMoveItem),
        )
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
        <Select
          value={scopeFilter}
          onValueChange={(value) =>
            setScopeFilter(value as "all" | "standalone" | "series" | "campaign")
          }
        >
          <SelectTrigger
            className="h-8 rounded-md border bg-background px-2 text-xs"
            aria-label="Filter by scope"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All scopes</SelectItem>
            <SelectItem value="standalone">Standalone only</SelectItem>
            <SelectItem value="series">Series editions</SelectItem>
            <SelectItem value="campaign">Campaign linked</SelectItem>
          </SelectContent>
        </Select>
        <Select
          value={seriesFilter || "all"}
          onValueChange={(value) => setSeriesFilter(value === "all" ? "" : value)}
        >
          <SelectTrigger
            className="h-8 rounded-md border bg-background px-2 text-xs"
            aria-label="Filter by series"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All series</SelectItem>
            {series.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={campaignFilter || "all"}
          onValueChange={(value) => setCampaignFilter(value === "all" ? "" : value)}
        >
          <SelectTrigger
            className="h-8 rounded-md border bg-background px-2 text-xs"
            aria-label="Filter by campaign"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All campaigns</SelectItem>
            {campaigns.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={channelFilter || "all"}
          onValueChange={(value) =>
            setChannelFilter(value === "all" ? "" : (value as ChannelFormat))
          }
        >
          <SelectTrigger
            className="h-8 rounded-md border bg-background px-2 text-xs"
            aria-label="Filter by channel"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All channels</SelectItem>
            {(Object.keys(CHANNEL_META) as ChannelFormat[]).map((f) => (
              <SelectItem key={f} value={f}>
                {CHANNEL_META[f].shortLabel}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={statusFilter || "all"}
          onValueChange={(value) =>
            setStatusFilter(value === "all" ? "" : (value as DeliverableStatus))
          }
        >
          <SelectTrigger
            className="h-8 rounded-md border bg-background px-2 text-xs"
            aria-label="Filter by review state"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All states</SelectItem>
            {(Object.keys(STATUS_META) as DeliverableStatus[]).map((st) => (
              <SelectItem key={st} value={st}>
                {STATUS_META[st].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={ownerFilter || "all"}
          onValueChange={(value) => setOwnerFilter(value === "all" ? "" : value)}
        >
          <SelectTrigger
            className="h-8 rounded-md border bg-background px-2 text-xs"
            aria-label="Filter by owner"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All owners</SelectItem>
            {ownerOptions.map((owner) => (
              <SelectItem key={owner} value={owner}>
                {owner}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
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
              clearPersistedFilters(filterStorageKey);
            }}
          >
            Reset filters
          </Button>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        Local campaign & series times · Standalone items in {workspaceTimeZone} · Arrow keys or Move
        date to reschedule
      </p>

      {editable && selected.length > 0 && (
        <div
          className="flex flex-wrap items-center gap-2 rounded-lg border p-3"
          aria-label="Bulk calendar actions"
        >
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
          <Button size="sm" variant="ghost" onClick={() => setSelected([])}>
            Clear selection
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
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="editorial-add-btn mt-1 h-auto text-[10.5px]"
                            onClick={() => draftSeries(s.id, day)}
                          >
                            Draft edition
                          </Button>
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
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="editorial-add-btn h-auto"
                    aria-label={"Add content on " + day}
                    onClick={() => create(day)}
                  >
                    +
                  </Button>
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
              <Checkbox
                className="size-4"
                checked={selected.includes(item.id)}
                aria-label={"Move " + item.title}
                onCheckedChange={(checked) =>
                  setSelected(
                    checked === true
                      ? [...selected, item.id]
                      : selected.filter((id) => id !== item.id),
                  )
                }
              />
            )}
            <Button
              type="button"
              variant="ghost"
              className="h-auto min-w-0 flex-1 justify-start whitespace-normal p-0 text-left font-normal"
              onClick={() => open(item)}
            >
              <span className="font-medium text-foreground">{item.title}</span>
              <span className="block text-xs text-muted-foreground">
                {item.channelLabel} · {dayLabel(item.scheduledDate)}{" "}
                {item.scheduledDate && item.scheduledTime} · {shortZone(zone(item))} ·{" "}
                {scopeTag(item)}
              </span>
            </Button>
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
            {editable && canEdit(item) && (
              <Button
                size="sm"
                variant="outline"
                aria-label={`Move date for ${item.title}`}
                onClick={() => openMovePicker(item)}
              >
                Move date
              </Button>
            )}
          </div>
        ))}
        {!agenda.length && (
          <p className="py-4 text-xs text-muted-foreground">
            No content matches the selected calendar filters.
          </p>
        )}
      </div>

      {/* Unified Move & DST Preview Dialog */}
      <Dialog
        open={Boolean(pendingMove)}
        onOpenChange={(isOpen) => {
          if (!isOpen) setPendingMove(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{moveIsSeries ? "Move series edition" : "Move content"}</DialogTitle>
            <DialogDescription>
              {moveIsSeries
                ? "Choose whether to move only this edition or shift this and future editions in the series."
                : "Adjust the target date and time, review timezone shifts and conflicts, then confirm."}
            </DialogDescription>
          </DialogHeader>
          {pendingMove && movePreview && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="grid gap-1 font-medium text-foreground">
                  New date
                  <Input
                    type="date"
                    aria-label="New date"
                    value={pendingMove.day}
                    onChange={(e) => setPendingMove({ ...pendingMove, day: e.target.value })}
                  />
                </label>
                <label className="grid gap-1 font-medium text-foreground">
                  New time
                  <Input
                    type="time"
                    aria-label="New time"
                    value={pendingMove.at}
                    onChange={(e) => setPendingMove({ ...pendingMove, at: e.target.value })}
                  />
                </label>
              </div>

              {moveIsSeries && (
                <RadioGroup
                  name="series-move-scope"
                  className="grid gap-2"
                  value={pendingMove.scope}
                  onValueChange={(value) =>
                    setPendingMove({
                      ...pendingMove,
                      scope: value as "single" | "future",
                    })
                  }
                >
                  <label className="flex items-start gap-2 rounded-lg border p-3">
                    <RadioGroupItem
                      value="single"
                      aria-label="Move this edition only"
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
                    <RadioGroupItem
                      value="future"
                      aria-label={`Move this and future editions (${movePreview.deltaDays >= 0 ? "+" : ""}${movePreview.deltaDays}d)`}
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
                </RadioGroup>
              )}

              {shiftPreview && (
                <div
                  data-testid="timezone-shift-preview"
                  className={
                    "rounded-lg border p-3 " +
                    (shiftPreview.hasShift
                      ? "border-amber-500/50 bg-amber-500/10 text-amber-900 dark:text-amber-200"
                      : "bg-secondary/15 text-muted-foreground")
                  }
                >
                  <strong className="block text-foreground">
                    Timezone &amp; DST check · {shiftPreview.timeZone}
                  </strong>
                  <p className="mt-1">
                    {shiftPreview.sourceOffsetLabel} → {shiftPreview.destOffsetLabel} ·{" "}
                    {shiftPreview.summary}
                  </p>
                </div>
              )}

              <div className="space-y-2 rounded-lg border bg-secondary/15 p-3">
                <strong className="text-foreground">
                  Impact preview · {movePreview.affected.length} item
                  {movePreview.affected.length === 1 ? "" : "s"} affected
                </strong>
                <ul className="space-y-1 text-muted-foreground">
                  {movePreview.affected.map(({ item, nextDay, nextTime }) => (
                    <li key={item.id}>
                      • <strong className="text-foreground">{item.title}</strong>:{" "}
                      {dayLabel(item.scheduledDate)} {item.scheduledTime} → {dayLabel(nextDay)}{" "}
                      {nextTime} (returns to draft for review)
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
            <Button variant="ghost" onClick={() => setPendingMove(null)}>
              Cancel
            </Button>
            <Button
              disabled={!pendingMove?.day || Boolean(shiftPreview?.invalidDestination)}
              onClick={applyPendingMove}
            >
              Move
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
