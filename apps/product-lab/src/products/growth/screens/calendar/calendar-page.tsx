import * as React from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Plus } from "@/shared/icons";
import { useNavigate } from "react-router";

import { Button } from "@kasitek-labs/ui/button";

import {
  LabPage,
  LabPageLayout,
  LabPill,
  LabTableSurface,
  LabStatStrip,
} from "@/shared/components/lab-page";
import {
  bookingServices,
  growthBookings,
  growthPosts,
  type BookingStatus,
  type PostStatus,
} from "../../data/growth-data";

const weekDays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const postStatusColor: Record<PostStatus, string> = {
  DRAFT: "var(--ink-3)",
  SCHEDULED: "var(--info)",
  NEEDS_APPROVAL: "var(--warning)",
  PUBLISHED: "var(--success)",
};

const monthFormatter = new Intl.DateTimeFormat("en-ZA", {
  month: "long",
  year: "numeric",
});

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

function bookingStatusLabel(status: BookingStatus) {
  return status
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/^\w/, (value) => value.toUpperCase());
}

function formatBookingTime(value: string) {
  return new Intl.DateTimeFormat("en-ZA", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

type CalendarEvent = {
  id: string;
  type: "post" | "booking";
  label: string;
  color: string;
};

function buildMonthGrid(month: Date) {
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const first = new Date(year, monthIndex, 1);
  const offset = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const cells: Array<{ date: Date; inMonth: boolean }> = [];
  for (let index = 0; index < offset; index += 1) {
    cells.push({ date: new Date(year, monthIndex, index - offset + 1), inMonth: false });
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push({ date: new Date(year, monthIndex, day), inMonth: true });
  }
  while (cells.length % 7 !== 0) {
    const next = cells.length - offset - daysInMonth + 1;
    cells.push({ date: new Date(year, monthIndex + 1, next), inMonth: false });
  }
  return cells;
}

export function GrowthCalendarPage() {
  const navigate = useNavigate();
  const [month, setMonth] = React.useState(() => new Date(2026, 11, 1));
  const [view, setView] = React.useState<"bookings" | "content">("bookings");
  const cells = React.useMemo(() => buildMonthGrid(month), [month]);

  const eventsByDay = React.useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const post of growthPosts) {
      if (!post.scheduledAt) continue;
      const key = post.scheduledAt.slice(0, 10);
      map.set(key, [
        ...(map.get(key) ?? []),
        {
          id: post.id,
          type: "post",
          label: post.content,
          color: postStatusColor[post.status],
        },
      ]);
    }
    for (const booking of growthBookings) {
      const key = booking.scheduledStart.slice(0, 10);
      map.set(key, [
        ...(map.get(key) ?? []),
        {
          id: booking.id,
          type: "booking",
          label: booking.customerName,
          color: "var(--brand)",
        },
      ]);
    }
    return map;
  }, []);

  const upcomingBookings = React.useMemo(
    () =>
      [...growthBookings]
        .filter(
          (booking) =>
            booking.status === "SCHEDULED" || booking.status === "CONFIRMED",
        )
        .sort((a, b) => a.scheduledStart.localeCompare(b.scheduledStart))
        .slice(0, 6),
    [],
  );
  const activeServices = bookingServices.length;

  function shiftMonth(delta: number) {
    setMonth((current) => new Date(current.getFullYear(), current.getMonth() + delta, 1));
  }

  return (
    <LabPageLayout>
      <LabPage
        title="Calendar"
        description="Bookings and content in one calendar."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => navigate("/growth/bookings?new=1")}>
              <CalendarDays className="size-4" />
              New booking
            </Button>
            {view === "content" ? (
              <Button onClick={() => navigate("/growth/content?new=1")}>
                <Plus className="size-4" />
                New post
              </Button>
            ) : null}
          </div>
        }
        toolbar={
          <div className="lab-toolbar">
            <div className="lab-tabs" role="tablist" aria-label="Schedule view" style={{ borderBottom: 0, padding: 0 }}>
              <button
                type="button"
                role="tab"
                aria-selected={view === "bookings"}
                className={`lab-tab${view === "bookings" ? " is-active" : ""}`}
                onClick={() => setView("bookings")}
              >
                Bookings
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={view === "content"}
                className={`lab-tab${view === "content" ? " is-active" : ""}`}
                onClick={() => setView("content")}
              >
                Content
              </button>
            </div>
            {view === "content" ? (
            <>
            <div className="flex items-center gap-1">
              <Button variant="outline" size="icon" aria-label="Previous month" onClick={() => shiftMonth(-1)}>
                <ChevronLeft className="size-4" />
              </Button>
              <Button variant="outline" size="icon" aria-label="Next month" onClick={() => shiftMonth(1)}>
                <ChevronRight className="size-4" />
              </Button>
              <Button variant="outline" size="sm" onClick={() => setMonth(new Date(2026, 11, 1))}>
                Today
              </Button>
            </div>
            <h2 className="text-sm font-semibold">{monthFormatter.format(month)}</h2>
            <div className="ml-auto flex items-center gap-3 text-[10px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-[var(--brand)]" />
                Booking
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-[var(--info)]" />
                Post
              </span>
            </div>
            </>
            ) : null}
          </div>
        }
        summary={
          view === "bookings" ? (
            <LabStatStrip
              items={[
                { label: "Upcoming", value: upcomingBookings.length, hint: "Scheduled or confirmed" },
                { label: "Confirmed", value: growthBookings.filter((b) => b.status === "CONFIRMED").length, hint: "Client confirmed" },
                { label: "Services", value: activeServices, hint: "Available to book" },
              ]}
            />
          ) : null
        }
      >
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
              <table className="lab-data-table">
                <thead>
                  <tr>
                    <th>Client</th>
                    <th>Service</th>
                    <th>When</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {upcomingBookings.map((booking) => (
                    <tr key={booking.id}>
                      <td>{booking.customerName}</td>
                      <td>{booking.serviceName}</td>
                      <td className="tabular-nums">
                        {formatBookingTime(booking.scheduledStart)}
                      </td>
                      <td>
                        <LabPill tone={bookingStatusTone[booking.status]}>
                          {bookingStatusLabel(booking.status)}
                        </LabPill>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </LabTableSurface>
        ) : (
          <div className="lab-section lab-calendar-scroll">
            <div className="lab-calendar-grid">
              {weekDays.map((day) => (
                <div key={day} className="lab-calendar-weekday">
                  {day}
                </div>
              ))}
              {cells.map(({ date, inMonth }) => {
                const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
                const events = eventsByDay.get(key) ?? [];
                const isToday = key === "2026-12-07";
                return (
                  <div
                    key={key}
                    className={`lab-calendar-day${inMonth ? "" : " is-outside"}${isToday ? " is-today" : ""}`}
                  >
                    <span className="lab-calendar-date">{date.getDate()}</span>
                    <div className="space-y-1">
                      {events.slice(0, 3).map((event) => (
                        <button
                          key={`${event.type}-${event.id}`}
                          type="button"
                          className="lab-calendar-chip"
                          onClick={() =>
                            navigate(
                              event.type === "post"
                                ? `/growth/content?edit=${event.id}`
                                : "/growth/bookings",
                            )
                          }
                        >
                          <span
                            className="size-1.5 shrink-0 rounded-full"
                            style={{ background: event.color }}
                          />
                          <span className="truncate">
                            {event.type === "booking" ? "Booking · " : ""}
                            {event.label}
                          </span>
                        </button>
                      ))}
                      {events.length > 3 ? (
                        <span className="pl-1 text-[10px] text-muted-foreground">
                          +{events.length - 3} more
                        </span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </LabPage>
    </LabPageLayout>
  );
}
