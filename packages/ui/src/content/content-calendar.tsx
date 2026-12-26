"use client";

import * as React from "react";
import { PiArrowLeft, PiArrowRight, PiCalendarBlank, PiClock, PiPlus } from "react-icons/pi";
import {
  getChannelLabel,
  type ContentItem,
  type ContentStatus,
} from "@kasitek-labs/contracts/content";
import { Button } from "../button.js";
import { Badge } from "../badge.js";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../card.js";
import { Input } from "../input.js";
import { useDesignPilotKit } from "../pilot-kit.js";
import { cn } from "../utils.js";
import { ContentButton } from "./content-controls.js";
import {
  ChannelPlatformIcon,
  ContentTypeIcon,
  formatContentDateInput,
  formatContentDateTime,
  getContentStatusMeta,
  getContentTypeLabel,
} from "./content-icons.js";

const MONDAY_WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const SUNDAY_WEEK = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export type ContentCalendarMode = "month" | "week";

export type ContentCalendarProps = {
  items: ContentItem[];
  loading?: boolean;
  weekStartsMonday?: boolean;
  initialMode?: ContentCalendarMode;
  canCreate?: boolean;
  canReschedule?: boolean;
  onSelectItem: (item: ContentItem) => void;
  onCreateForDate?: (date: Date) => void;
  onReschedule?: (id: string, nextIso: string) => Promise<void> | void;
  className?: string;
};

function itemScheduleDate(item: ContentItem): Date | null {
  const raw = item.publishAt || item.dueAt || item.publishedAt;
  if (!raw) return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function sameCalendarDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function statusPillTone(status: ContentStatus): string {
  switch (status) {
    case "published":
      return "border-status-success/40 bg-status-success-soft text-status-success";
    case "failed":
    case "changes_requested":
      return "border-destructive/40 bg-status-danger-soft text-destructive";
    case "processing":
      return "border-status-info/40 bg-status-info-soft text-status-info";
    case "client_review":
    case "internal_review":
      return "border-status-attention/40 bg-status-attention-soft text-status-attention";
    case "scheduled":
    case "approved":
      return "border-primary/35 bg-primary/10 text-primary";
    default:
      return "border-border bg-muted text-foreground";
  }
}

function itemLabel(item: ContentItem): string {
  if (item.title.trim()) return item.title.trim();
  if (item.payload.type === "social_post" && item.payload.caption.trim()) {
    return item.payload.caption.trim().slice(0, 48);
  }
  if (item.payload.type === "email" && item.payload.subject.trim()) {
    return item.payload.subject.trim();
  }
  if (item.payload.type === "blog_post" && item.payload.headline.trim()) {
    return item.payload.headline.trim();
  }
  if (item.payload.type === "ad_creative" && item.payload.headline.trim()) {
    return item.payload.headline.trim();
  }
  return "Untitled content";
}

function itemChannels(item: ContentItem) {
  if (Array.isArray(item.channels) && item.channels.length > 0) return item.channels;
  return item.payload.type === "social_post" ? item.payload.channels ?? [] : [];
}

function buildIsoForTargetDay(targetDay: Date, existing: Date | null): string {
  const result = new Date(targetDay);
  result.setHours(
    existing ? existing.getHours() : 9,
    existing ? existing.getMinutes() : 0,
    0,
    0,
  );
  return result.toISOString();
}

export function ContentCalendar({
  items,
  loading = false,
  weekStartsMonday = true,
  initialMode = "month",
  canCreate = true,
  canReschedule = true,
  onSelectItem,
  onCreateForDate,
  onReschedule,
  className,
}: ContentCalendarProps) {
  const kit = useDesignPilotKit();
  const [mode, setMode] = React.useState<ContentCalendarMode>(initialMode);
  const [anchorDate, setAnchorDate] = React.useState<Date>(() => new Date());
  const [draggedItemId, setDraggedItemId] = React.useState<string | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = React.useState<ContentItem | null>(null);
  const [rescheduleValue, setRescheduleValue] = React.useState("");
  const [rescheduleBusy, setRescheduleBusy] = React.useState(false);

  const week = weekStartsMonday ? MONDAY_WEEK : SUNDAY_WEEK;

  const calendarDays = React.useMemo(() => {
    const year = anchorDate.getFullYear();
    const month = anchorDate.getMonth();

    if (mode === "week") {
      const startOffset = weekStartsMonday
        ? (anchorDate.getDay() + 6) % 7
        : anchorDate.getDay();
      const weekStart = new Date(year, month, anchorDate.getDate() - startOffset);
      return Array.from({ length: 7 }, (_, index) => {
        const date = new Date(
          weekStart.getFullYear(),
          weekStart.getMonth(),
          weekStart.getDate() + index,
        );
        return { date, inMonth: date.getMonth() === month };
      });
    }

    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const firstOffset = weekStartsMonday
      ? (firstDay.getDay() + 6) % 7
      : firstDay.getDay();
    const lastOffset = weekStartsMonday
      ? (lastDay.getDay() + 6) % 7
      : lastDay.getDay();

    const days: { date: Date; inMonth: boolean }[] = [];
    for (let index = firstOffset; index > 0; index -= 1) {
      days.push({ date: new Date(year, month, 1 - index), inMonth: false });
    }
    for (let day = 1; day <= lastDay.getDate(); day += 1) {
      days.push({ date: new Date(year, month, day), inMonth: true });
    }
    for (let day = 1; day <= 6 - lastOffset; day += 1) {
      days.push({ date: new Date(year, month + 1, day), inMonth: false });
    }
    return days;
  }, [anchorDate, mode, weekStartsMonday]);

  const scheduledItems = React.useMemo(
    () => items.filter((item) => itemScheduleDate(item) !== null),
    [items],
  );
  const upcomingItems = React.useMemo(
    () =>
      scheduledItems
        .filter((item) => {
          const dt = itemScheduleDate(item);
          return dt && dt.getTime() >= Date.now() && item.status !== "published";
        })
        .sort(
          (a, b) =>
            (itemScheduleDate(a)?.getTime() ?? 0) -
            (itemScheduleDate(b)?.getTime() ?? 0),
        ),
    [scheduledItems],
  );
  const unscheduledDrafts = React.useMemo(
    () => items.filter((item) => !itemScheduleDate(item) && item.status === "draft"),
    [items],
  );

  function shiftPeriod(delta: number) {
    setAnchorDate((current) =>
      mode === "week"
        ? new Date(current.getFullYear(), current.getMonth(), current.getDate() + delta * 7)
        : new Date(current.getFullYear(), current.getMonth() + delta, 1),
    );
  }

  async function handleDropOnDate(targetDay: Date, itemId: string) {
    setDraggedItemId(null);
    if (!canReschedule || !onReschedule) return;
    const item = items.find((candidate) => candidate.id === itemId);
    if (!item) return;
    const existing = itemScheduleDate(item);
    if (existing && sameCalendarDay(existing, targetDay)) return;
    await onReschedule(item.id, buildIsoForTargetDay(targetDay, existing));
  }

  async function submitManualReschedule(event: React.FormEvent) {
    event.preventDefault();
    if (!rescheduleTarget || !onReschedule || !rescheduleValue) return;
    const parsed = new Date(rescheduleValue);
    if (Number.isNaN(parsed.getTime())) return;
    setRescheduleBusy(true);
    try {
      await onReschedule(rescheduleTarget.id, parsed.toISOString());
      setRescheduleTarget(null);
    } finally {
      setRescheduleBusy(false);
    }
  }

  const periodHeading =
    mode === "week"
      ? `${calendarDays[0]?.date.toLocaleDateString(undefined, { month: "short", day: "numeric" })} – ${calendarDays[6]?.date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`
      : anchorDate.toLocaleDateString(undefined, { month: "long", year: "numeric" });

  const today = new Date();

  return (
    <div className={cn("grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]", className)}>
      <section className="min-w-0 rounded-xl border border-border bg-card p-4 shadow-xs sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-foreground sm:text-xl">{periodHeading}</h2>
            <p className="text-xs text-muted-foreground">
              {canReschedule && onReschedule
                ? "Drag items between dates or click a day to schedule."
                : "Content scheduled by publish date."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Calendar range" className="inline-flex rounded-md border border-border p-0.5">
              <Button
                type="button"
                variant={mode === "month" ? "secondary" : "ghost"}
                size="sm"
                className="h-7 px-2.5 text-xs"
                aria-pressed={mode === "month"}
                onClick={() => setMode("month")}
              >
                Month
              </Button>
              <Button
                type="button"
                variant={mode === "week" ? "secondary" : "ghost"}
                size="sm"
                className="h-7 px-2.5 text-xs"
                aria-pressed={mode === "week"}
                onClick={() => setMode("week")}
              >
                Week
              </Button>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setAnchorDate(new Date())}
            >
              Today
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label={mode === "week" ? "Previous week" : "Previous month"}
              onClick={() => shiftPeriod(-1)}
            >
              <PiArrowLeft className="size-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label={mode === "week" ? "Next week" : "Next month"}
              onClick={() => shiftPeriod(1)}
            >
              <PiArrowRight className="size-4" />
            </Button>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <div className="min-w-[640px] overflow-hidden rounded-lg border-l border-t border-border">
            <div className="grid grid-cols-7">
              {week.map((day) => (
                <div
                  key={day}
                  className="border-b border-r border-border bg-muted/40 px-2.5 py-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
                >
                  {day}
                </div>
              ))}
              {calendarDays.map(({ date, inMonth }) => {
                const dayItems = scheduledItems.filter((item) => {
                  const dt = itemScheduleDate(item);
                  return dt ? sameCalendarDay(dt, date) : false;
                });
                const isToday = sameCalendarDay(date, today);
                return (
                  <div
                    key={date.toISOString()}
                    data-calendar-day={date.toISOString().slice(0, 10)}
                    onDragOver={(event) => {
                      if (canReschedule && onReschedule && draggedItemId) {
                        event.preventDefault();
                      }
                    }}
                    onDrop={(event) => {
                      if (!canReschedule || !onReschedule) return;
                      event.preventDefault();
                      const itemId = event.dataTransfer.getData("text/plain") || draggedItemId;
                      if (itemId) void handleDropOnDate(date, itemId);
                    }}
                    className={cn(
                      "flex flex-col border-b border-r border-border p-2 transition-colors",
                      mode === "week" ? "min-h-[220px]" : "min-h-[112px]",
                      inMonth ? "bg-card" : "bg-muted/20",
                    )}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={cn(
                          "inline-flex size-6 items-center justify-center rounded-full text-xs font-semibold",
                          isToday
                            ? "bg-primary text-primary-foreground"
                            : inMonth
                              ? "text-foreground"
                              : "text-muted-foreground/60",
                        )}
                      >
                        {date.getDate()}
                      </span>
                      {canCreate && onCreateForDate ? (
                        <ContentButton
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => onCreateForDate(date)}
                          aria-label={`Add content for ${date.toLocaleDateString()}`}
                          className={cn(
                            "h-auto rounded p-1 text-muted-foreground opacity-70 transition-opacity hover:bg-muted hover:text-foreground hover:opacity-100",
                          )}
                          legacyClassName="rounded p-1 text-muted-foreground opacity-70 transition-opacity hover:bg-muted hover:text-foreground hover:opacity-100"
                        >
                          <PiPlus className="size-3.5" />
                        </ContentButton>
                      ) : null}
                    </div>

                    <div className="mt-2 space-y-1.5">
                      {(loading ? [] : dayItems).slice(0, mode === "week" ? 8 : 3).map((item) => {
                        const statusMeta = getContentStatusMeta(item.status);
                        return (
                          <div
                            key={item.id}
                            draggable={Boolean(canReschedule && onReschedule)}
                            onDragStart={(event) => {
                              setDraggedItemId(item.id);
                              event.dataTransfer.setData("text/plain", item.id);
                            }}
                            onDragEnd={() => setDraggedItemId(null)}
                            className="group relative"
                          >
                            <ContentButton
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => onSelectItem(item)}
                              title={`${itemLabel(item)} · ${statusMeta.label}`}
                              className={cn(
                                "flex w-full items-center justify-start gap-1.5 rounded-md border px-2 py-1 text-left text-[11px] font-medium transition-colors hover:brightness-95",
                                kit && "h-auto",
                                statusPillTone(item.status),
                              )}
                              legacyClassName={cn(
                                "flex w-full items-center gap-1.5 rounded-md border px-2 py-1 text-left text-[11px] font-medium transition-colors hover:brightness-95",
                                statusPillTone(item.status),
                              )}
                            >
                              {(() => {
                                const platforms = itemChannels(item);
                                return platforms[0] ? (
                                  <ChannelPlatformIcon platform={platforms[0]} className="size-3 shrink-0" />
                                ) : (
                                  <ContentTypeIcon type={item.type} className="size-3 shrink-0" />
                                );
                              })()}
                              <span className="min-w-0 flex-1 truncate">{itemLabel(item)}</span>
                            </ContentButton>
                          </div>
                        );
                      })}
                      {dayItems.length > (mode === "week" ? 8 : 3) ? (
                        <span className="block px-1 text-[10px] font-medium text-muted-foreground">
                          +{dayItems.length - (mode === "week" ? 8 : 3)} more
                        </span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      <aside className="space-y-5">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <PiCalendarBlank className="size-4 text-primary" />
              Upcoming queue
            </CardTitle>
            <CardDescription>Next scheduled items.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {upcomingItems.slice(0, 6).map((item) => {
              const statusMeta = getContentStatusMeta(item.status);
              const platforms = itemChannels(item);
              return (
                <div
                  key={item.id}
                  className="rounded-lg border border-border bg-muted/20 p-3 transition-colors hover:bg-muted/40"
                >
                  <div className="flex items-start justify-between gap-2">
                    <ContentButton
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => onSelectItem(item)}
                      className="h-auto min-w-0 flex-1 justify-start whitespace-normal rounded-md p-0 text-left text-sm font-medium text-foreground hover:underline"
                      legacyClassName="min-w-0 flex-1 text-left text-sm font-medium text-foreground hover:underline"
                    >
                      <span className="block truncate">{itemLabel(item)}</span>
                    </ContentButton>
                    <Badge className={cn("shrink-0 text-[10px]", statusMeta.className)}>
                      {statusMeta.label}
                    </Badge>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>{formatContentDateTime(item.publishAt || item.dueAt)}</span>
                    {canReschedule && onReschedule ? (
                      <ContentButton
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setRescheduleTarget(item);
                          setRescheduleValue(formatContentDateInput(item.publishAt || item.dueAt));
                        }}
                        className="h-auto gap-1 p-0 text-[11px] font-medium text-primary hover:underline"
                        legacyClassName="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                      >
                        <PiClock className="size-3" />
                        Move
                      </ContentButton>
                    ) : null}
                  </div>
                  {platforms.length ? (
                    <p className="mt-1.5 text-[11px] text-muted-foreground">
                      {platforms.map(getChannelLabel).join(" · ")}
                    </p>
                  ) : (
                    <p className="mt-1.5 text-[11px] text-muted-foreground">
                      {getContentTypeLabel(item.type)}
                    </p>
                  )}
                </div>
              );
            })}
            {!loading && upcomingItems.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border p-4 text-xs text-muted-foreground">
                No upcoming scheduled content.
              </p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Unscheduled drafts</CardTitle>
            <CardDescription>Ready for a publish date.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {unscheduledDrafts.slice(0, 5).map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 p-3"
              >
                <ContentButton
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => onSelectItem(item)}
                  className="h-auto min-w-0 flex-1 flex-col items-start justify-start gap-0 whitespace-normal p-0 text-left"
                  legacyClassName="min-w-0 flex-1 text-left"
                >
                  <p className="truncate text-sm font-medium text-foreground">{itemLabel(item)}</p>
                  <p className="text-[11px] text-muted-foreground">{getContentTypeLabel(item.type)}</p>
                </ContentButton>
                {canReschedule && onReschedule ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setRescheduleTarget(item);
                      setRescheduleValue(formatContentDateInput(new Date(Date.now() + 86400_000).toISOString()));
                    }}
                  >
                    Schedule
                  </Button>
                ) : null}
              </div>
            ))}
            {!loading && unscheduledDrafts.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border p-4 text-xs text-muted-foreground">
                No unscheduled drafts.
              </p>
            ) : null}
          </CardContent>
        </Card>

        {rescheduleTarget ? (
          <form
            onSubmit={submitManualReschedule}
            className="space-y-3 rounded-xl border border-primary/30 bg-card p-4 shadow-xs"
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-foreground">
                Reschedule: {itemLabel(rescheduleTarget)}
              </p>
              <ContentButton
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setRescheduleTarget(null)}
                className="h-auto p-0 text-xs font-normal text-muted-foreground hover:text-foreground"
                legacyClassName="text-xs text-muted-foreground hover:text-foreground"
              >
                Cancel
              </ContentButton>
            </div>
            <Input
              type="datetime-local"
              aria-label="New publish date and time"
              value={rescheduleValue}
              onChange={(event) => setRescheduleValue(event.target.value)}
              required
            />
            <Button type="submit" size="sm" className="w-full" disabled={rescheduleBusy}>
              {rescheduleBusy ? "Saving..." : "Save schedule"}
            </Button>
          </form>
        ) : null}
      </aside>
    </div>
  );
}
