import { addMinutesToIso, endIso, isoAt, overlap } from "./calendar-utils.js";
import type {
  AvailabilitySlot,
  CalendarBooking,
  CalendarConflict,
  CalendarEvent,
  CalendarState,
} from "./types.js";

function accountFor(state: CalendarState, accountId: string | undefined) {
  return state.accounts.find((account) => account.id === accountId);
}

function isCheckedCalendar(state: CalendarState, event: CalendarEvent) {
  if (!event.accountId || !event.calendarId) return false;
  const account = accountFor(state, event.accountId);
  if (!account || account.status !== "connected") return false;
  return account.conflictCalendarIds.includes(event.calendarId);
}

function eventLabel(state: CalendarState, event: CalendarEvent) {
  if (!event.accountId) return "Busy";
  const account = accountFor(state, event.accountId);
  if (!account) return "Busy";
  if (account.access === "details" && !event.private) return event.title;
  return account.provider === "google" ? "Busy · Google" : "Busy · Outlook";
}

function bookingLabel(booking: CalendarBooking) {
  return `${booking.customerName} · ${booking.serviceName}`;
}

export function calendarConflicts(
  state: CalendarState,
  start: string,
  end: string,
  options: { excludeBookingId?: string; bufferMinutes?: number } = {},
) {
  const buffer = options.bufferMinutes ?? state.settings.bufferMinutes;
  const conflicts: CalendarConflict[] = [];

  for (const event of state.events) {
    if (!event.busy) continue;
    if (!isCheckedCalendar(state, event)) continue;
    if (overlap(start, end, event.start, event.end, buffer)) {
      conflicts.push({
        label: eventLabel(state, event),
        source: event.source,
        start: event.start,
        end: event.end,
      });
    }
  }

  for (const booking of state.bookings) {
    if (booking.id === options.excludeBookingId) continue;
    if (!["SCHEDULED", "CONFIRMED"].includes(booking.status)) continue;
    if (overlap(start, end, booking.scheduledStart, booking.scheduledEnd, buffer)) {
      conflicts.push({
        label: bookingLabel(booking),
        source: "booking",
        start: booking.scheduledStart,
        end: booking.scheduledEnd,
      });
    }
  }

  return conflicts;
}

export function availabilitySlots(
  state: CalendarState,
  dateKey: string,
  durationMinutes: number,
): AvailabilitySlot[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return [];
  const [startHour, startMinute] = state.settings.startTime.split(":").map(Number);
  const [endHour, endMinute] = state.settings.endTime.split(":").map(Number);
  const open = startHour * 60 + startMinute;
  const close = endHour * 60 + endMinute;
  const checked = state.accounts.some(
    (account) => account.status === "connected" && account.conflictCalendarIds.length > 0,
  );
  const slots: AvailabilitySlot[] = [];

  for (let minute = open; minute + durationMinutes <= close; minute += state.settings.slotMinutes) {
    const start = isoAt(dateKey, minute);
    const end = endIso(start, durationMinutes);
    const conflicts = calendarConflicts(state, start, end);
    slots.push({
      start,
      end,
      available: conflicts.length === 0,
      checked,
      conflicts,
    });
  }

  return slots;
}
