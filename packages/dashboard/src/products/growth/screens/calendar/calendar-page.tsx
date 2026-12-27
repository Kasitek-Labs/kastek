import * as React from "react";
import {
  ArrowUpRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Download,
  Plus,
  RefreshCw,
} from "@/shared/icons";
import { useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@kasitek-labs/ui/table";

import {
  LabDetailSheet,
  LabPage,
  LabPageLayout,
  LabPill,
  LabStatStrip,
  LabTableSurface,
} from "@/shared/components/lab-page";
import { useCalendarStore } from "@/shared/calendar/calendar-store";
import { CalendarSourcesSheet } from "@/shared/calendar/calendar-sources-sheet";
import {
  addDays,
  addMinutesToIso,
  dateKeyOf,
  formatDateKey,
  formatDayLabel,
  formatMonthLabel,
  formatTimeRange,
  formatWeekLabel,
  monthCells,
  monthKeyOf,
  shiftMonth,
  timeOf,
  weekDays,
  weekStart,
} from "@/shared/calendar/calendar-utils";
import { CalendarSyncBadge, sourceMeta } from "@/shared/calendar/calendar-ui";
import { CalendarWeekView } from "@/shared/calendar/calendar-week-view";
import { downloadIcs } from "@/shared/calendar/ics";
import type { CalendarEvent, CalendarEventSource } from "@/shared/calendar/types";
import { growthPosts, type BookingStatus, type PostStatus } from "../../data/growth-data";

const weekDaysShort = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const sourceOrder: CalendarEventSource[] = ["google", "microsoft", "booking", "content"];

const bookingStatusTone: Record<
  BookingStatus,
  "info" | "success" | "neutral" | "danger" | "warning"
> = {
  SCHEDULED: "info",
  CONFIRMED: "success",
  COMPLETED: "neutral",
  CANCELLED: "danger",
  NO_SHOW: "warning",
};

const postStatusColor: Record<PostStatus, string> = {
  DRAFT: "color-mix(in srgb, var(--kt-muted) 78%, transparent)",
  SCHEDULED: "var(--kt-green)",
  NEEDS_APPROVAL: "var(--kt-warning)",
  PUBLISHED: "var(--kt-green)",
};

function bookingStatusLabel(status: BookingStatus) {
  return status
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/^\w/, (value) => value.toUpperCase());
}

type CalendarView = "schedule" | "bookings" | "content";

export function GrowthCalendarPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    accounts,
    bookings,
    events,
    postLinks,
    addPostToCalendar,
    retryBookingSync,
    reconnectAccount,
  } = useCalendarStore();
  const [view, setView] = React.useState<CalendarView>("schedule");
  const [anchor, setAnchor] = React.useState("2026-12-07");
  const [sourcesOpen, setSourcesOpen] = React.useState(false);
  const [selected, setSelected] = React.useState<CalendarEvent | null>(null);
  const [activeSources, setActiveSources] = React.useState<Set<CalendarEventSource>>(
    () => new Set(sourceOrder),
  );

  React.useEffect(() => {
    if (searchParams.get("calendars") !== "1") return;
    setSourcesOpen(true);
    const next = new URLSearchParams(searchParams);
    next.delete("calendars");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const weekStartKey = weekStart(anchor);
  const days = weekDays(weekStartKey);
  const monthKey = monthKeyOf(anchor);
  const cells = React.useMemo(() => monthCells(monthKey), [monthKey]);

  const connectedAccounts = accounts.filter((account) => account.status === "connected");
  const attentionAccounts = accounts.filter((account) => account.status === "needs_attention");
  const visibleSources = sourceOrder.filter(
    (source) =>
      source === "booking" ||
      source === "content" ||
      accounts.some((account) => account.provider === source && account.status === "connected"),
  );

  const allEvents = React.useMemo<CalendarEvent[]>(() => {
    const external = events.filter((event) => {
      const account = accounts.find((item) => item.id === event.accountId);
      return account?.status === "connected";
    });

    const bookingEvents: CalendarEvent[] = bookings
      .filter((booking) => ["SCHEDULED", "CONFIRMED"].includes(booking.status))
      .map((booking) => ({
        id: `booking_event_${booking.id}`,
        source: "booking",
        title: `${booking.customerName} · ${booking.serviceName}`,
        start: booking.scheduledStart,
        end: booking.scheduledEnd,
        busy: true,
        bookingId: booking.id,
      }));

    const contentEvents: CalendarEvent[] = growthPosts
      .filter((post) => post.scheduledAt)
      .map((post) => ({
        id: `content_event_${post.id}`,
        source: "content",
        title: post.content,
        start: post.scheduledAt!,
        end: addMinutesToIso(post.scheduledAt!, 30),
        busy: false,
        postId: post.id,
      }));

    return [...external, ...bookingEvents, ...contentEvents];
  }, [accounts, bookings, events]);

  const visibleEvents = React.useMemo(
    () => allEvents.filter((event) => activeSources.has(event.source)),
    [activeSources, allEvents],
  );

  const eventsByDay = React.useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const event of visibleEvents) {
      const key = dateKeyOf(event.start);
      map.set(key, [...(map.get(key) ?? []), event]);
    }
    return map;
  }, [visibleEvents]);

  const upcomingBookings = bookings
    .filter((booking) => ["SCHEDULED", "CONFIRMED"].includes(booking.status))
    .sort((left, right) => left.scheduledStart.localeCompare(right.scheduledStart));
  const weekEventCount = visibleEvents.filter((event) =>
    days.includes(dateKeyOf(event.start)),
  ).length;

  const selectedBooking = selected?.bookingId
    ? (bookings.find((booking) => booking.id === selected.bookingId) ?? null)
    : null;
  const selectedPost = selected?.postId
    ? (growthPosts.find((post) => post.id === selected.postId) ?? null)
    : null;
  const selectedAccount = selected?.accountId
    ? (accounts.find((account) => account.id === selected.accountId) ?? null)
    : null;
  const selectedMasked = selected
    ? selected.source !== "booking" &&
      selected.source !== "content" &&
      (selected.private || selectedAccount?.access === "busy")
    : false;

  function shift(delta: number) {
    if (view === "content") {
      setAnchor(`${shiftMonth(monthKey, delta)}-01`);
      return;
    }
    setAnchor(addDays(anchor, delta * 7));
  }

  function goToday() {
    setAnchor("2026-12-07");
  }

  function toggleSource(source: CalendarEventSource) {
    setActiveSources((current) => {
      const next = new Set(current);
      if (next.has(source)) next.delete(source);
      else next.add(source);
      return next;
    });
  }

  function eventCalendarLabel(event: CalendarEvent) {
    if (!event.accountId || !event.calendarId) return "Ripple";
    const account = accounts.find((item) => item.id === event.accountId);
    const calendar = account?.calendars.find((item) => item.id === event.calendarId);
    return [account?.name, calendar?.name].filter(Boolean).join(" · ");
  }

  function exportContentCalendar() {
    const items = growthPosts
      .filter((post) => post.scheduledAt)
      .map((post) => ({
        id: `content_${post.id}`,
        title: post.content.slice(0, 80),
        description: `Content · ${post.status.toLowerCase().replaceAll("_", " ")}`,
        start: post.scheduledAt!,
        end: addMinutesToIso(post.scheduledAt!, 30),
      }));
    downloadIcs(items, "growth-content-calendar.ics");
    toast.success("Content calendar exported.");
  }

  return (
    <LabPageLayout>
      <LabPage
        title="Calendar"
        description="Bookings, content and connected calendars."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setSourcesOpen(true)}>
              <CalendarDays className="size-4" />
              Calendars
            </Button>
            <Button onClick={() => navigate("/growth/bookings?new=1")}>
              <Plus className="size-4" />
              New booking
            </Button>
          </div>
        }
        toolbar={
          <div className="lab-toolbar">
            <div
              className="lab-tabs"
              role="tablist"
              aria-label="Calendar view"
              style={{ borderBottom: 0, padding: 0 }}
            >
              {(
                [
                  ["schedule", "Schedule"],
                  ["bookings", "Bookings"],
                  ["content", "Content"],
                ] as const
              ).map(([value, label]) => (
                <Button
                  key={value}
                  type="button"
                  role="tab"
                  variant="ghost"
                  aria-selected={view === value}
                  className={`lab-tab h-auto justify-start rounded-none font-normal hover:bg-transparent${view === value ? " is-active" : ""}`}
                  onClick={() => setView(value)}
                >
                  {label}
                </Button>
              ))}
            </div>

            {view !== "bookings" ? (
              <div className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="icon"
                  aria-label={view === "content" ? "Previous month" : "Previous week"}
                  onClick={() => shift(-1)}
                >
                  <ChevronLeft className="size-4" />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label={view === "content" ? "Next month" : "Next week"}
                  onClick={() => shift(1)}
                >
                  <ChevronRight className="size-4" />
                </Button>
                <Button variant="outline" size="sm" onClick={goToday}>
                  Today
                </Button>
              </div>
            ) : null}

            <h2 className="text-sm font-semibold">
              {view === "content" ? formatMonthLabel(monthKey) : formatWeekLabel(weekStartKey)}
            </h2>

            {view === "content" ? (
              <Button variant="ghost" size="sm" className="ml-auto" onClick={exportContentCalendar}>
                <Download className="size-3.5" />
                Export .ics
              </Button>
            ) : null}

            {view === "schedule" ? (
              <div className="lab-source-filters">
                <Button
                  type="button"
                  variant="ghost"
                  className="lab-source-chip h-auto justify-start rounded-none font-normal hover:bg-transparent"
                  data-active={visibleSources.every((source) => activeSources.has(source))}
                  onClick={() => setActiveSources(new Set(sourceOrder))}
                >
                  All
                </Button>
                {visibleSources.map((source) => {
                  const meta = sourceMeta[source];
                  const count = allEvents.filter((event) => event.source === source).length;
                  return (
                    <Button
                      key={source}
                      type="button"
                      variant="ghost"
                      className="lab-source-chip h-auto justify-start rounded-none font-normal hover:bg-transparent"
                      data-active={activeSources.has(source)}
                      onClick={() => toggleSource(source)}
                      aria-pressed={activeSources.has(source)}
                      style={{ "--source-color": meta.color } as React.CSSProperties}
                    >
                      <span className="lab-source-dot" />
                      {meta.label}
                      <span className="lab-source-count">{count}</span>
                    </Button>
                  );
                })}
              </div>
            ) : null}
          </div>
        }
        summary={
          <LabStatStrip
            items={[
              {
                label: "Upcoming",
                value: upcomingBookings.length,
                hint: "Scheduled or confirmed",
              },
              {
                label: "Connected",
                value: connectedAccounts.length,
                hint: "Calendars checked",
              },
              {
                label: "Needs attention",
                value: attentionAccounts.length,
                hint: "Reconnect to resume sync",
              },
              { label: "This week", value: weekEventCount, hint: "Visible events" },
            ]}
          />
        }
      >
        {attentionAccounts.length ? (
          <div className="lab-section flex flex-wrap items-center gap-3 px-[var(--lab-section-x)] py-3">
            <span className="lab-status-dot" data-tone="warning">
              {attentionAccounts.map((account) => account.name).join(", ")} needs reconnecting.
            </span>
            <span className="text-xs text-muted-foreground">
              Availability may be stale until the account reconnects.
            </span>
            <Button
              variant="outline"
              size="sm"
              className="ml-auto"
              onClick={() => {
                attentionAccounts.forEach((account) => reconnectAccount(account.id));
                toast.success("Calendar reconnected.");
              }}
            >
              <RefreshCw className="size-3.5" />
              Reconnect
            </Button>
          </div>
        ) : null}

        {view === "schedule" ? (
          <section className="lab-section overflow-hidden" aria-label="Week schedule">
            <CalendarWeekView
              days={days}
              events={visibleEvents}
              onSelect={(event) => setSelected(event)}
            />
          </section>
        ) : null}

        {view === "bookings" ? (
          <LabTableSurface
            footer={
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>{upcomingBookings.length} upcoming bookings</span>
                <Button variant="outline" size="sm" onClick={() => navigate("/growth/bookings")}>
                  Manage bookings
                </Button>
              </div>
            }
          >
            <div className="lab-data-table-wrap">
              <Table className="lab-data-table">
                <TableHeader>
                  <TableRow>
                    <TableHead>Client</TableHead>
                    <TableHead>Service</TableHead>
                    <TableHead>When</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Calendar</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {upcomingBookings.map((booking) => (
                    <TableRow
                      key={booking.id}
                      className="is-clickable"
                      onClick={() => navigate(`/growth/bookings?booking=${booking.id}`)}
                    >
                      <TableCell>{booking.customerName}</TableCell>
                      <TableCell>{booking.serviceName}</TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums">
                        {formatDayLabel(dateKeyOf(booking.scheduledStart))} ·{" "}
                        {timeOf(booking.scheduledStart)}
                      </TableCell>
                      <TableCell>
                        <LabPill tone={bookingStatusTone[booking.status]}>
                          {bookingStatusLabel(booking.status)}
                        </LabPill>
                      </TableCell>
                      <TableCell>
                        <CalendarSyncBadge booking={booking} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </LabTableSurface>
        ) : null}

        {view === "content" ? (
          <section className="lab-section lab-calendar-scroll" aria-label="Content calendar">
            <div className="lab-calendar-grid">
              {weekDaysShort.map((day) => (
                <div key={day} className="lab-calendar-weekday">
                  {day}
                </div>
              ))}
              {cells.map(({ dateKey, inMonth }) => {
                const posts = growthPosts.filter(
                  (post) => post.scheduledAt && dateKeyOf(post.scheduledAt) === dateKey,
                );
                const isToday = dateKey === "2026-12-07";
                return (
                  <div
                    key={dateKey}
                    className={`lab-calendar-day${inMonth ? "" : " is-outside"}${isToday ? " is-today" : ""}`}
                  >
                    <span className="lab-calendar-date">{Number(dateKey.slice(8))}</span>
                    <div className="space-y-1">
                      {posts.map((post) => (
                        <Button
                          key={post.id}
                          type="button"
                          variant="ghost"
                          className="lab-calendar-chip h-auto justify-start whitespace-normal rounded-none bg-transparent p-0 text-left font-normal hover:bg-transparent"
                          onClick={() => {
                            setSelected({
                              id: `content_event_${post.id}`,
                              source: "content",
                              title: post.content,
                              start: post.scheduledAt!,
                              end: addMinutesToIso(post.scheduledAt!, 30),
                              busy: false,
                              postId: post.id,
                            });
                          }}
                        >
                          <span
                            className="size-1.5 shrink-0 rounded-full"
                            style={{ background: postStatusColor[post.status] }}
                          />
                          <span className="truncate">{post.content}</span>
                        </Button>
                      ))}
                    </div>
                    {!posts.length ? <span className="lab-calendar-empty-mark">—</span> : null}
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}
      </LabPage>

      <CalendarSourcesSheet open={sourcesOpen} onOpenChange={setSourcesOpen} />

      <LabDetailSheet
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        title={
          selected?.source === "content"
            ? "Content"
            : selected?.source === "booking"
              ? selected.title.split(" · ")[0]
              : selectedMasked
                ? "Busy"
                : (selected?.title ?? "Event")
        }
        description={
          selected
            ? selected.source === "content"
              ? "Scheduled content"
              : selected.source === "booking"
                ? selected.title.split(" · ")[1]
                : eventCalendarLabel(selected)
            : undefined
        }
        footer={
          selected ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              {selected.source === "content" && selectedPost ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    setSelected(null);
                    navigate(`/growth/content?edit=${selectedPost.id}`);
                  }}
                >
                  Open content
                </Button>
              ) : selected.source === "booking" && selectedBooking ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    setSelected(null);
                    navigate(`/growth/bookings?booking=${selectedBooking.id}`);
                  }}
                >
                  Open booking
                </Button>
              ) : selected.htmlLink && !selectedMasked ? (
                <Button variant="outline" asChild>
                  <a href={selected.htmlLink} target="_blank" rel="noreferrer">
                    <ArrowUpRight className="size-4" />
                    Open in calendar
                  </a>
                </Button>
              ) : (
                <span />
              )}

              {selected.source === "content" && selectedPost ? (
                postLinks[selectedPost.id] ? (
                  <LabPill tone="success">Added to Google Calendar</LabPill>
                ) : (
                  <Button
                    onClick={() => {
                      const link = addPostToCalendar({
                        id: selectedPost.id,
                        title: selectedPost.content.slice(0, 80),
                        start: selectedPost.scheduledAt!,
                        end: addMinutesToIso(selectedPost.scheduledAt!, 30),
                        description: `Content · ${selectedPost.channels.join(", ")}`,
                      });
                      if (link) {
                        toast.success(`Added to ${link.calendarLabel}.`);
                      } else {
                        toast.error("Connect Google Calendar first.");
                      }
                    }}
                  >
                    <Plus className="size-4" />
                    Add to my calendar
                  </Button>
                )
              ) : null}
            </div>
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <LabPill tone={selected.source === "content" ? "success" : "info"}>
                {sourceMeta[selected.source].label}
              </LabPill>
              <span className="text-xs tabular-nums text-muted-foreground">
                {formatDateKey(dateKeyOf(selected.start), {
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                })}{" "}
                · {formatTimeRange(selected.start, selected.end)}
              </span>
            </div>

            {selectedMasked ? (
              <div className="lab-detail-note">
                This calendar shares free/busy only. Event details are hidden.
              </div>
            ) : null}

            {selected.source === "booking" && selectedBooking ? (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <p className="lab-calendar-source-label">Service</p>
                    <p className="mt-1 text-sm">{selectedBooking.serviceName}</p>
                  </div>
                  <div>
                    <p className="lab-calendar-source-label">Phone</p>
                    <p className="mt-1 text-sm">{selectedBooking.phone}</p>
                  </div>
                </div>
                <div>
                  <p className="lab-calendar-source-label">Calendar</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <CalendarSyncBadge booking={selectedBooking} />
                    {selectedBooking.sync.state === "external_missing" ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          retryBookingSync(selectedBooking.id);
                          toast.success("Event re-created.");
                        }}
                      >
                        <RefreshCw className="size-3.5" />
                        Re-create event
                      </Button>
                    ) : null}
                  </div>
                  {selectedBooking.sync.error ? (
                    <p className="mt-2 text-xs text-[var(--kt-warning)]">
                      {selectedBooking.sync.error}
                    </p>
                  ) : null}
                </div>
                <div>
                  <p className="lab-calendar-source-label">Notes</p>
                  <p className="mt-1.5 text-sm leading-5 text-muted-foreground">
                    {selectedBooking.notes || "No notes yet."}
                  </p>
                </div>
              </>
            ) : selected.source === "content" && selectedPost ? (
              <>
                <p className="text-sm leading-6">{selectedPost.content}</p>
                <div className="flex flex-wrap gap-2">
                  {selectedPost.channels.map((channel) => (
                    <LabPill key={channel}>{channel}</LabPill>
                  ))}
                  <LabPill tone="info">{selectedPost.status.replaceAll("_", " ")}</LabPill>
                </div>
                {postLinks[selectedPost.id] ? (
                  <div className="lab-detail-note">
                    Added to {postLinks[selectedPost.id].calendarLabel}. This is a one-way content
                    event; edits stay in Growth.
                  </div>
                ) : null}
              </>
            ) : (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <p className="lab-calendar-source-label">Calendar</p>
                    <p className="mt-1 text-sm">{eventCalendarLabel(selected)}</p>
                  </div>
                  <div>
                    <p className="lab-calendar-source-label">Access</p>
                    <p className="mt-1 text-sm">
                      {selectedMasked ? "Free/busy only" : "Event details"}
                    </p>
                  </div>
                </div>
                {selectedAccount ? (
                  <div className="lab-detail-note">
                    {selectedAccount.name} ·{" "}
                    {selectedAccount.status === "connected" ? "Synced" : "Needs attention"}
                    {selectedAccount.status === "connected"
                      ? " · changes stay in the source calendar."
                      : " · reconnect to resume availability checks."}
                  </div>
                ) : null}
              </>
            )}
          </div>
        ) : null}
      </LabDetailSheet>
    </LabPageLayout>
  );
}
