import * as React from "react";

import { CalendarDaysIcon, Link2Icon } from "../shell/icons.js";


import type {
  BookingSyncState,
  CalendarBooking,
  CalendarEventSource,
  CalendarProvider,
} from "./types.js";

export const providerMeta: Record<
  CalendarProvider,
  { label: string; short: string; color: string }
> = {
  google: { label: "Google Calendar", short: "Google", color: "#4c8df6" },
  microsoft: { label: "Microsoft 365", short: "Outlook", color: "#8b5cf6" },
  apple: { label: "iCloud Calendar", short: "iCloud", color: "#94a3b8" },
  ics: { label: "ICS feed", short: "ICS", color: "#0891b2" },
};

export const sourceMeta: Record<CalendarEventSource, { label: string; color: string }> = {
  google: { label: "Google", color: "#4c8df6" },
  microsoft: { label: "Outlook", color: "#8b5cf6" },
  apple: { label: "iCloud", color: "#94a3b8" },
  ics: { label: "ICS", color: "#0891b2" },
  booking: { label: "Booking", color: "var(--brand)" },
  content: { label: "Content", color: "var(--success)" },
};

export const syncMeta: Record<
  BookingSyncState,
  { label: string; tone: "success" | "warning" | "danger" | "neutral" | "info" }
> = {
  synced: { label: "Synced", tone: "success" },
  pending: { label: "Syncing", tone: "info" },
  failed: { label: "Needs sync", tone: "warning" },
  external_missing: { label: "Event missing", tone: "danger" },
  not_connected: { label: "Not synced", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

export function ProviderMark({
  provider,
  size = "default",
  googleIcon,
}: {
  provider: CalendarProvider;
  size?: "default" | "large";
  /** Optional brand icon for Google Calendar (host apps own brand assets). */
  googleIcon?: React.ReactNode;
}) {
  const meta = providerMeta[provider];
  const iconClass = size === "large" ? "size-10" : "size-5";
  return (
    <span
      className={`lab-provider-mark${size === "large" ? " is-large" : ""}`}
      style={{ "--provider-color": meta.color } as React.CSSProperties}
    >
      {provider === "google" ? (
        googleIcon ?? <CalendarDaysIcon className={iconClass} />
      ) : provider === "ics" ? (
        <Link2Icon className={iconClass} />
      ) : (
        <CalendarDaysIcon className={iconClass} />
      )}
    </span>
  );
}
