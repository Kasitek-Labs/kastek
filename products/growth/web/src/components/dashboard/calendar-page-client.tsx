import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAppearance } from "@/lib/appearance";
import { createGrowthContentStudioAdapter } from "@/lib/content-studio-adapter";
import { apiUrl } from "@/lib/server-api";
import { Page, PageLayout } from "@kasitek-labs/ui/page";
import "@kasitek-labs/ui/page.css";
import "@kasitek-labs/ui/calendar.css";
import { CalendarWeekView } from "@kasitek-labs/ui/calendar/calendar-week-view";
import { addDays, addMinutesToIso } from "@kasitek-labs/ui/calendar/calendar-utils";
import type { CalendarEvent } from "@kasitek-labs/ui/calendar/types";

type BookingLike = {
  id: string;
  contactName: string;
  customerName: string | null;
  scheduledStart: string;
  scheduledEnd: string;
};

function todayKey() {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Africa/Johannesburg",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function weekDays(anchor: string, monday: boolean) {
  const date = new Date(`${anchor}T12:00:00Z`);
  const dow = date.getUTCDay();
  const diff = monday ? (dow + 6) % 7 : dow;
  const start = addDays(anchor, -diff);
  return Array.from({ length: 7 }, (_, index) => addDays(start, index));
}

/**
 * Production calendar: shared week-view (same component the Labs render)
 * fed by real bookings + scheduled content from the Growth APIs.
 * Content scheduling depth (compose/reschedule) stays in Content Studio
 * at /content; selecting an event deep-links to its booking/post.
 */
export function CalendarPageClient() {
  const navigate = useNavigate();
  const { interface: interfacePreferences } = useAppearance();
  const weekStartsMonday = interfacePreferences.weekStartsMonday;
  const [anchor, setAnchor] = useState(todayKey());
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);

  const days = useMemo(() => weekDays(anchor, weekStartsMonday), [anchor, weekStartsMonday]);
  const daysKey = days.join(",");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const adapter = createGrowthContentStudioAdapter({ title: "Calendar" });
        const [bookingsResult, contentResult] = await Promise.all([
          fetch(apiUrl("/api/bookings"), { credentials: "include", cache: "no-store" })
            .then(async (res) => (res.ok ? ((await res.json()) as { bookings?: BookingLike[] }) : { bookings: [] }))
            .catch(() => ({ bookings: [] as BookingLike[] })),
          adapter
            .list({
              from: `${days[0]}T00:00:00+02:00`,
              to: `${addDays(days[6]!, 1)}T00:00:00+02:00`,
              limit: 200,
            })
            .catch(() => ({ items: [] })),
        ]);
        if (cancelled) return;
        const bookingEvents: CalendarEvent[] = (bookingsResult.bookings ?? []).map((b) => ({
          id: `booking:${b.id}`,
          source: "booking",
          title: b.contactName || b.customerName || "Booking",
          start: b.scheduledStart,
          end: b.scheduledEnd,
          busy: false,
          bookingId: b.id,
        }));
        const contentEvents: CalendarEvent[] = (contentResult.items ?? [])
          .filter((item) => Boolean(item.publishAt))
          .map((item) => ({
            id: `content:${item.id}`,
            source: "content",
            title: item.title || "Untitled",
            start: item.publishAt!,
            end: addMinutesToIso(item.publishAt!, 30),
            busy: false,
            postId: item.id,
          }));
        setEvents([...bookingEvents, ...contentEvents]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [daysKey]);

  return (
    <PageLayout>
      <Page
        title="Calendar"
        description="Appointments and scheduled content."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setAnchor(addDays(anchor, -7))} aria-label="Previous week">
              <ChevronLeft className="size-4" />
            </Button>
            <Button variant="outline" size="sm" onClick={() => setAnchor(todayKey())}>
              Today
            </Button>
            <Button variant="outline" size="sm" onClick={() => setAnchor(addDays(anchor, 7))} aria-label="Next week">
              <ChevronRight className="size-4" />
            </Button>
          </div>
        }
      >
        {loading ? (
          <p className="py-10 text-center text-sm text-muted-foreground">Loading calendar…</p>
        ) : (
          <CalendarWeekView
            days={days}
            events={events}
            accounts={[]}
            today={todayKey()}
            onSelect={(event) => {
              if (event.bookingId) navigate(`/bookings?booking=${event.bookingId}`);
              else if (event.postId) navigate(`/content?edit=${event.postId}`);
            }}
          />
        )}
      </Page>
    </PageLayout>
  );
}
