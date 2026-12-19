import { CalendarView } from "@/components/social/calendar-view";

export function meta() { return [{ title: "Content calendar | Ripple" }, { name: "robots", content: "noindex, nofollow" }]; }

export default function ContentCalendarPage() {
  return <CalendarView />;
}
