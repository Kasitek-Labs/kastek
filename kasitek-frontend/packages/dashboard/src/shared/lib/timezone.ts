export const FALLBACK_TIME_ZONE = "UTC";

const FALLBACK_ZONES = [
  "Africa/Abidjan",
  "Africa/Cairo",
  "Africa/Johannesburg",
  "Africa/Lagos",
  "Africa/Nairobi",
  "America/Anchorage",
  "America/Argentina/Buenos_Aires",
  "America/Chicago",
  "America/Denver",
  "America/Halifax",
  "America/Los_Angeles",
  "America/Mexico_City",
  "America/New_York",
  "America/Phoenix",
  "America/Sao_Paulo",
  "America/Toronto",
  "America/Vancouver",
  "Asia/Bangkok",
  "Asia/Dubai",
  "Asia/Hong_Kong",
  "Asia/Jakarta",
  "Asia/Kolkata",
  "Asia/Manila",
  "Asia/Seoul",
  "Asia/Shanghai",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Atlantic/Azores",
  "Australia/Adelaide",
  "Australia/Brisbane",
  "Australia/Melbourne",
  "Australia/Perth",
  "Australia/Sydney",
  "Europe/Amsterdam",
  "Europe/Athens",
  "Europe/Berlin",
  "Europe/Dublin",
  "Europe/Istanbul",
  "Europe/Lisbon",
  "Europe/London",
  "Europe/Madrid",
  "Europe/Moscow",
  "Europe/Paris",
  "Europe/Rome",
  "Europe/Stockholm",
  "Europe/Warsaw",
  "Europe/Zurich",
  "Pacific/Auckland",
  "Pacific/Fiji",
  "Pacific/Honolulu",
  "UTC",
];

export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format(0);
    return true;
  } catch {
    return false;
  }
}

export function detectBrowserTimeZone(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return isValidTimeZone(zone) ? zone : FALLBACK_TIME_ZONE;
  } catch {
    return FALLBACK_TIME_ZONE;
  }
}

export function resolveCreationTimeZone(explicit?: string | null): string {
  if (typeof explicit === "string" && isValidTimeZone(explicit.trim())) {
    return explicit.trim();
  }
  return detectBrowserTimeZone();
}

export function resolveTimeZone(
  value: string | null | undefined,
  fallback: string = FALLBACK_TIME_ZONE,
): string {
  if (typeof value === "string" && isValidTimeZone(value.trim())) return value.trim();
  return isValidTimeZone(fallback) ? fallback : FALLBACK_TIME_ZONE;
}

export function availableTimeZones(...current: Array<string | null | undefined>): string[] {
  let supported: string[] = [];
  try {
    const values = (
      Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] }
    ).supportedValuesOf?.("timeZone");
    if (Array.isArray(values) && values.length) supported = values;
  } catch {
    supported = [];
  }
  const zones = new Set<string>([FALLBACK_TIME_ZONE, ...(supported.length ? supported : FALLBACK_ZONES)]);
  for (const zone of current) {
    if (typeof zone === "string" && zone.trim() && isValidTimeZone(zone.trim())) {
      zones.add(zone.trim());
    }
  }
  return [...zones].sort((a, b) => a.localeCompare(b));
}

export function wallTimeInZone(at: number, timeZone: string): string {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: resolveTimeZone(timeZone),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .format(at)
    .replace(" ", "T");
}

export function localInstantInZone(wall: string, timeZone: string): number {
  const zone = resolveTimeZone(timeZone);
  const utc = Date.parse(wall + "Z");
  if (!Number.isFinite(utc)) return NaN;
  let result = utc;
  for (let i = 0; i < 3; i++) {
    result += utc - Date.parse(wallTimeInZone(result, zone) + "Z");
  }
  return wallTimeInZone(result, zone) === wall ? result : NaN;
}

export function zonedDateKey(ms: number, timeZone: string): string {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: resolveTimeZone(timeZone),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(ms);
}

export function formatZonedDateTime(
  ms: number,
  timeZone: string,
  options: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" },
  locale = "en-ZA",
): string {
  return new Intl.DateTimeFormat(locale, {
    ...options,
    timeZone: resolveTimeZone(timeZone),
  }).format(ms);
}
