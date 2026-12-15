import { CalendarPageClient } from "@/components/dashboard/calendar-page-client";

export function meta() { return [{ title: "Calendar | KasiTek" }, { name: "robots", content: "noindex, nofollow" }]; }

export default function CalendarPage() {
  return <CalendarPageClient />;
}
