import * as React from "react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import {
  BookingsScreen,
  type BookingFormValues,
  type SharedBooking,
  type SharedBookingStatus,
} from "@kasitek-labs/ui/screens/bookings";

import { ArrowUpRight, RefreshCw } from "@/shared/icons";
import { CalendarSyncBadge } from "@/shared/calendar/calendar-ui";
import { formatWeekdayDateTime } from "@/shared/lib/format";
import { useCalendarStore } from "@/shared/calendar/calendar-store";
import type { CalendarBooking } from "@/shared/calendar/types";
import { bookingServices, growthContacts } from "../../data/growth-data";

/**
 * Lab Bookings adapter: calendar-store bookings/services into the shared
 * @kasitek-labs/ui BookingsScreen that production Growth also renders.
 * Calendar sync simulation (badges, retry, external event) stays Lab-side
 * and is injected through the sync/detail slots.
 */
export function BookingsPage() {
  const { confirm } = useConfirmationDialog();
  const {
    accounts,
    bookings,
    settings,
    createBooking,
    cancelBooking,
    setBookingStatus,
    retryBookingSync,
    getSlots,
    rescheduleBooking,
  } = useCalendarStore();
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [newSignal, setNewSignal] = React.useState(0);
  const [searchParams, setSearchParams] = useSearchParams();

  React.useEffect(() => {
    if (searchParams.get("new") !== "1") return;
    setNewSignal((value) => value + 1);
    const next = new URLSearchParams(searchParams);
    next.delete("new");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  React.useEffect(() => {
    const bookingId = searchParams.get("booking");
    if (!bookingId) return;
    setSelectedId(bookingId);
    const next = new URLSearchParams(searchParams);
    next.delete("booking");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const byId = React.useMemo(
    () => new Map(bookings.map((b) => [b.id, b] as const)),
    [bookings],
  );

  const sharedBookings: SharedBooking[] = bookings.map((b) => ({
    id: b.id,
    customerName: b.customerName,
    phone: b.phone,
    serviceName: b.serviceName,
    durationMinutes: b.durationMinutes,
    scheduledStart: b.scheduledStart,
    status: b.status,
    notes: b.notes,
    timezone: b.timezone,
  }));

  const upcoming = bookings.filter((b) => ["SCHEDULED", "CONFIRMED"].includes(b.status)).length;
  const confirmed = bookings.filter((b) => b.status === "CONFIRMED").length;
  const completed = bookings.filter((b) => b.status === "COMPLETED").length;
  const unsynced = bookings.filter((b) =>
    ["failed", "external_missing"].includes(b.sync.state),
  ).length;

  async function handleCreate(values: BookingFormValues) {
    const contact = values.contactId
      ? growthContacts.find((c) => c.id === values.contactId)
      : growthContacts.find((c) => c.name === values.contactName);
    const service = bookingServices.find((s) => s.id === values.serviceId);
    if (!service) throw new Error("Choose a service.");
    if (!contact) throw new Error("Choose a contact.");
    const result = createBooking({
      serviceId: service.id,
      serviceName: service.name,
      durationMinutes: service.durationMinutes,
      customerName: contact.name,
      phone: contact.phone,
      scheduledStart: values.scheduledStart,
      notes: values.notes,
    });
    if (result.syncState === "synced") {
      toast.success(`Booking scheduled and added to ${result.calendarLabel}.`);
    } else if (result.syncState === "failed") {
      toast.warning("Booking scheduled. Calendar sync failed — retry from the booking.");
    } else {
      toast.info("Booking scheduled without calendar sync.");
    }
    setSelectedId(result.booking.id);
  }

  function handleSetStatus(booking: SharedBooking, status: SharedBookingStatus) {
    setBookingStatus(booking.id, status);
    toast.success(status === "CONFIRMED" ? "Booking confirmed." : "Booking completed.");
  }

  async function handleCancel(booking: SharedBooking) {
    const original = byId.get(booking.id);
    const confirmed = await confirm({
      title: "Cancel booking?",
      description: "The booking will be cancelled and the linked calendar event removed.",
      confirmLabel: "Cancel booking",
      variant: "destructive",
    });
    if (!confirmed) return;
    cancelBooking(booking.id);
    toast.success(
      original?.sync.accountId
        ? "Booking cancelled and external event removed."
        : "Booking cancelled.",
    );
  }

  function handleReschedule(booking: SharedBooking, scheduledStart: string) {
    const original = byId.get(booking.id);
    rescheduleBooking(booking.id, scheduledStart);
    toast.success(
      original?.sync.accountId
        ? "Booking rescheduled and calendar event updated."
        : "Booking rescheduled.",
    );
  }

  function syncDetailExtras(shared: SharedBooking) {
    const original: CalendarBooking | undefined = byId.get(shared.id);
    if (!original) return null;
    const syncAccount = accounts.find((a) => a.id === original.sync.accountId) ?? null;
    const syncCalendar = syncAccount?.calendars.find(
      (calendar) => calendar.id === original.sync.calendarId,
    );
    return (
      <div className="lab-calendar-sync">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-medium">Calendar sync</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {syncAccount
                ? `${syncAccount.name}${syncCalendar ? ` · ${syncCalendar.name}` : ""}`
                : "No calendar connected"}
            </p>
          </div>
          <CalendarSyncBadge booking={original} />
        </div>
        {original.sync.error ? (
          <p className="mt-2 text-[11px] leading-5 text-[var(--warning)]">{original.sync.error}</p>
        ) : null}
        <div className="mt-3 flex flex-wrap gap-2">
          {original.sync.htmlLink && original.sync.state !== "external_missing" ? (
            <Button variant="outline" size="sm" asChild>
              <a href={original.sync.htmlLink} target="_blank" rel="noreferrer">
                <ArrowUpRight className="size-3.5" />
                Open in calendar
              </a>
            </Button>
          ) : null}
          {original.sync.state === "failed" || original.sync.state === "external_missing" ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                retryBookingSync(original.id);
                toast.success("Calendar sync retried.");
              }}
            >
              <RefreshCw className="size-3.5" />
              {original.sync.state === "external_missing" ? "Re-create event" : "Retry sync"}
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <BookingsScreen
      services={bookingServices}
      bookings={sharedBookings}
      contacts={growthContacts.map((c) => ({ id: c.id, name: c.name, phone: c.phone }))}
      stats={[
        { label: "Upcoming", value: upcoming, hint: "Scheduled or confirmed" },
        { label: "Confirmed", value: confirmed, hint: "Client confirmed" },
        { label: "Completed", value: completed, hint: "This workspace" },
        { label: "Needs sync", value: unsynced, hint: "External calendar" },
      ]}
      calendarHref="/calendar"
      onManageServices={() => toast.info("Service management is next.")}
      onCreateBooking={handleCreate}
      onSetStatus={handleSetStatus}
      onCancelBooking={handleCancel}
      onReschedule={handleReschedule}
      slotsFor={(_serviceId, dateKey, durationMinutes) => getSlots(dateKey, durationMinutes)}
      syncBadge={(shared) => {
        const original = byId.get(shared.id);
        return original ? <CalendarSyncBadge booking={original} /> : null;
      }}
      detailExtra={syncDetailExtras}
      selectedId={selectedId}
      onSelectBooking={(booking) => setSelectedId(booking?.id ?? null)}
      formatDateTime={formatWeekdayDateTime}
      openNewSignal={newSignal}
    />
  );
}
