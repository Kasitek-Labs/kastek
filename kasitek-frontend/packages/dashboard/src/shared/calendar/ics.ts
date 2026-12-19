export type IcsItem = {
  id: string;
  title: string;
  description?: string;
  start: string;
  end: string;
  location?: string;
};

function icsDate(iso: string) {
  return iso.slice(0, 19).replaceAll("-", "").replaceAll(":", "");
}

function escapeIcs(value: string) {
  return value
    .replaceAll("\\", "\\\\")
    .replaceAll("\n", "\\n")
    .replaceAll(",", "\\,")
    .replaceAll(";", "\\;");
}

export function buildIcs(items: IcsItem[]) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//KasiTek Ripple//Calendar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ];

  for (const item of items) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${escapeIcs(item.id)}@growth.kasitek.local`,
      `DTSTAMP:${icsDate(new Date().toISOString())}Z`,
      `DTSTART;TZID=Africa/Johannesburg:${icsDate(item.start)}`,
      `DTEND;TZID=Africa/Johannesburg:${icsDate(item.end)}`,
      `SUMMARY:${escapeIcs(item.title)}`,
    );
    if (item.description) lines.push(`DESCRIPTION:${escapeIcs(item.description)}`);
    if (item.location) lines.push(`LOCATION:${escapeIcs(item.location)}`);
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
}

export function downloadIcs(items: IcsItem[], filename = "growth-calendar.ics") {
  const blob = new Blob([buildIcs(items)], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
