import * as React from "react";

import { CalendarDaysIcon, Clock3Icon, LockIcon } from "../shell/icons.js";

import { dateKeyOf, formatDateKey, formatTimeRange, minutesOf, timeOf } from "./calendar-utils.js";
import { sourceMeta } from "./calendar-ui.js";
import type { CalendarAccount, CalendarEvent } from "./types.js";

const START_HOUR = 8;
const END_HOUR = 18;
const ROW_HEIGHT = 56;

function displayTitle(event: CalendarEvent, access: "busy" | "details") {
  if (event.source === "booking" || event.source === "content") return event.title;
  if (event.private || access === "busy") return "Busy";
  return event.title;
}

export function CalendarWeekView({
  days,
  events,
  accounts = [],
  today,
  onSelect,
}: {
  days: string[];
  events: CalendarEvent[];
  /** Connected calendars whose access level decides event masking. */
  accounts?: Pick<CalendarAccount, "id" | "access">[];
  /** Date key (YYYY-MM-DD) highlighted as today; omit for no highlight. */
  today?: string;
  onSelect: (event: CalendarEvent) => void;
}) {
  const hours = React.useMemo(
    () => Array.from({ length: END_HOUR - START_HOUR }, (_, index) => START_HOUR + index),
    [],
  );
  const eventsByDay = React.useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const event of events) {
      const key = dateKeyOf(event.start);
      map.set(key, [...(map.get(key) ?? []), event]);
    }
    return map;
  }, [events]);

  function accessFor(event: CalendarEvent) {
    if (!event.accountId) return "details" as const;
    return accounts.find((account) => account.id === event.accountId)?.access ?? "busy";
  }

  return (
    <>
      <div className="lab-week-scroll">
        <div className="lab-week">
          <div className="lab-week-head">
            <div className="lab-week-gutter" />
            {days.map((day) => {
              const date = Number(day.slice(8));
              const isToday = day === today;
              return (
                <div className={`lab-week-day${isToday ? " is-today" : ""}`} key={day}>
                  <span>{formatDateKey(day, { weekday: "short" })}</span>
                  <strong>{date}</strong>
                </div>
              );
            })}
          </div>
          <div className="lab-week-body">
            <div className="lab-week-times">
              {hours.map((hour) => (
                <span
                  className="lab-week-time"
                  key={hour}
                  style={{ top: `${(hour - START_HOUR) * ROW_HEIGHT + 4}px` }}
                >
                  {String(hour).padStart(2, "0")}:00
                </span>
              ))}
            </div>
            {days.map((day) => {
              const dayEvents = (eventsByDay.get(day) ?? []).sort((left, right) =>
                left.start.localeCompare(right.start),
              );
              return (
                <div className="lab-week-column" key={day}>
                  {dayEvents.map((event) => {
                    const start = Math.max(minutesOf(event.start), START_HOUR * 60);
                    const end = Math.min(minutesOf(event.end), END_HOUR * 60);
                    const top = ((start - START_HOUR * 60) / 60) * ROW_HEIGHT;
                    const height = Math.max(((end - start) / 60) * ROW_HEIGHT, 24);
                    const access = accessFor(event);
                    const masked = displayTitle(event, access) === "Busy";
                    const meta = sourceMeta[event.source];
                    return (
                      <button
                        type="button"
                        key={event.id}
                        className={`lab-week-event${masked ? " is-busy" : ""}`}
                        style={
                          {
                            top: `${top}px`,
                            height: `${height}px`,
                            "--source-color": meta.color,
                          } as React.CSSProperties
                        }
                        data-source={event.source}
                        onClick={() => onSelect(event)}
                        aria-label={`${masked ? "Busy" : event.title}, ${formatTimeRange(event.start, event.end)}`}
                      >
                        <span className="lab-week-event-title">
                          {masked ? <LockIcon className="size-3 shrink-0" /> : null}
                          <span>{displayTitle(event, access)}</span>
                        </span>
                        <span className="lab-week-event-time">
                          {formatTimeRange(event.start, event.end)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="lab-week-agenda">
        {days.map((day) => {
          const dayEvents = (eventsByDay.get(day) ?? []).sort((left, right) =>
            left.start.localeCompare(right.start),
          );
          return (
            <section className="lab-agenda-day" key={day}>
              <header>
                <span>{formatDateKey(day, { weekday: "long" })}</span>
                <strong>{formatDateKey(day, { day: "numeric", month: "short" })}</strong>
              </header>
              {dayEvents.length ? (
                <div className="lab-agenda-events">
                  {dayEvents.map((event) => {
                    const access = accessFor(event);
                    const masked = displayTitle(event, access) === "Busy";
                    const meta = sourceMeta[event.source];
                    return (
                      <button
                        type="button"
                        key={event.id}
                        className="lab-agenda-event"
                        onClick={() => onSelect(event)}
                        data-source={event.source}
                        style={{ "--source-color": meta.color } as React.CSSProperties}
                      >
                        <span className="lab-agenda-time">
                          <Clock3Icon className="size-3" />
                          {timeOf(event.start)}
                        </span>
                        <span className="min-w-0 flex-1 text-left">
                          <span className="lab-agenda-title">
                            {masked ? <LockIcon className="size-3 shrink-0" /> : null}
                            {displayTitle(event, access)}
                          </span>
                          <span className="lab-agenda-source">{meta.label}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="lab-agenda-empty">
                  <CalendarDaysIcon className="size-3.5" />
                  No events
                </p>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}
