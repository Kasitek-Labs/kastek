import * as React from "react";

import { CalendarWeekView as UiCalendarWeekView } from "@kasitek-labs/ui/calendar/calendar-week-view";

import { useCalendarStore } from "./calendar-store";

/** Lab adapter: injects simulation accounts + the Lab's fixed "today". */
export function CalendarWeekView(
  props: React.ComponentProps<typeof UiCalendarWeekView>,
) {
  const { accounts } = useCalendarStore();
  return (
    <UiCalendarWeekView
      {...props}
      accounts={accounts}
      today={props.today ?? "2026-12-07"}
    />
  );
}
