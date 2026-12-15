import * as React from "react";

import { ProviderMark as UiProviderMark } from "@kasitek-labs/ui/calendar/calendar-ui";
import { syncMeta } from "@kasitek-labs/ui/calendar/calendar-ui";

import { Check, CircleAlert } from "@/shared/icons";
import { BrandIcon } from "@/shared/components/brand-icon";
import { LabPill } from "@/shared/components/lab-page";

import type { CalendarBooking, CalendarProvider } from "./types";

export { providerMeta, sourceMeta, syncMeta } from "@kasitek-labs/ui/calendar/calendar-ui";

export function ProviderMark({
  provider,
  size = "default",
}: {
  provider: CalendarProvider;
  size?: "default" | "large";
}) {
  return (
    <UiProviderMark
      provider={provider}
      size={size}
      googleIcon={
        <BrandIcon brand="google-calendar" className={size === "large" ? "is-large" : undefined} />
      }
    />
  );
}

export function CalendarSyncBadge({ booking }: { booking: CalendarBooking }) {
  const meta = syncMeta[booking.sync.state];
  return (
    <LabPill tone={meta.tone}>
      {booking.sync.state === "synced" ? <Check className="size-3" /> : null}
      {booking.sync.state === "failed" || booking.sync.state === "external_missing" ? (
        <CircleAlert className="size-3" />
      ) : null}
      {meta.label}
    </LabPill>
  );
}
