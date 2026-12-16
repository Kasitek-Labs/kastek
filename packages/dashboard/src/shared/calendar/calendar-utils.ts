const SAST_OFFSET = "+02:00";

export function dateKeyOf(iso: string) {
  return iso.slice(0, 10);
}

export function timeOf(iso: string) {
  return iso.slice(11, 16);
}

export function minutesOf(iso: string) {
  const [hours, minutes] = timeOf(iso).split(":").map(Number);
  return hours * 60 + minutes;
}

export function isoAt(dateKey: string, minutes: number) {
  const hours = String(Math.floor(minutes / 60)).padStart(2, "0");
  const mins = String(minutes % 60).padStart(2, "0");
  return `${dateKey}T${hours}:${mins}:00${SAST_OFFSET}`;
}

export function addDays(dateKey: string, days: number) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + days));
  return next.toISOString().slice(0, 10);
}

export function addMinutesToIso(iso: string, minutes: number) {
  const [year, month, day] = dateKeyOf(iso).split("-").map(Number);
  const [hours, mins] = timeOf(iso).split(":").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day, hours, mins) + minutes * 60_000);
  const nextDate = next.toISOString().slice(0, 10);
  const nextHours = String(next.getUTCHours()).padStart(2, "0");
  const nextMins = String(next.getUTCMinutes()).padStart(2, "0");
  return `${nextDate}T${nextHours}:${nextMins}:00${SAST_OFFSET}`;
}

export function endIso(start: string, durationMinutes: number) {
  return addMinutesToIso(start, durationMinutes);
}

export function overlap(
  startA: string,
  endA: string,
  startB: string,
  endB: string,
  bufferMinutes = 0,
) {
  if (dateKeyOf(startA) !== dateKeyOf(startB)) return false;
  return (
    minutesOf(startA) < minutesOf(endB) + bufferMinutes &&
    minutesOf(endA) > minutesOf(startB) - bufferMinutes
  );
}

export function weekStart(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return addDays(dateKey, -((weekday + 6) % 7));
}

export function weekDays(startKey: string) {
  return Array.from({ length: 7 }, (_, index) => addDays(startKey, index));
}

export function monthKeyOf(dateKey: string) {
  return dateKey.slice(0, 7);
}

export function shiftMonth(monthKey: string, delta: number) {
  const [year, month] = monthKey.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1 + delta, 1));
  return next.toISOString().slice(0, 7);
}

export function monthCells(monthKey: string) {
  const [year, month] = monthKey.split("-").map(Number);
  const first = new Date(Date.UTC(year, month - 1, 1));
  const offset = (first.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells: Array<{ dateKey: string; inMonth: boolean }> = [];

  for (let index = 0; index < offset; index += 1) {
    const date = new Date(Date.UTC(year, month - 1, index - offset + 1));
    cells.push({ dateKey: date.toISOString().slice(0, 10), inMonth: false });
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = new Date(Date.UTC(year, month - 1, day));
    cells.push({ dateKey: date.toISOString().slice(0, 10), inMonth: true });
  }
  let next = 1;
  while (cells.length % 7 !== 0) {
    const date = new Date(Date.UTC(year, month, next));
    cells.push({ dateKey: date.toISOString().slice(0, 10), inMonth: false });
    next += 1;
  }
  return cells;
}

export function formatDateKey(
  dateKey: string,
  options: Intl.DateTimeFormatOptions,
  locale = "en-ZA",
) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return "—";
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(
    new Date(`${dateKey}T12:00:00Z`),
  );
}

export function formatMonthLabel(monthKey: string) {
  return formatDateKey(`${monthKey}-01`, { month: "long", year: "numeric" });
}

export function formatDayLabel(dateKey: string) {
  return formatDateKey(dateKey, { weekday: "short", day: "numeric", month: "short" });
}

export function formatWeekLabel(startKey: string) {
  const endKey = addDays(startKey, 6);
  const start = formatDateKey(startKey, { day: "numeric", month: "short" });
  const end = formatDateKey(endKey, { day: "numeric", month: "short", year: "numeric" });
  return `${start} – ${end}`;
}

export function formatTimeRange(start: string, end: string) {
  return `${timeOf(start)}–${timeOf(end)}`;
}

export function formatDuration(minutes: number) {
  return minutes >= 60
    ? `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ""}`
    : `${minutes} min`;
}

export function relativeSyncLabel(iso: string | null) {
  if (!iso) return "Not synced yet";
  return `Synced ${formatDateKey(dateKeyOf(iso), { day: "numeric", month: "short" })} · ${timeOf(iso)}`;
}
