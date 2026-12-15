import * as React from "react";
import {
  CalendarDaysIcon,
  CheckIcon,
  PlusIcon,
  SearchXIcon,
  XIcon,
} from "../shell/icons.js";

import { Button } from "../button.js";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../dialog.js";
import { Input } from "../input.js";
import { Label } from "../label.js";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../select.js";
import { Textarea } from "../textarea.js";
import { useConfirmationDialog } from "../confirmation-provider.js";
import type { AvailabilitySlot } from "../calendar/types.js";
import { DetailSheet, EmptyState, Page, PageLayout, PageSearch, Pill, StatStrip, TableSurface } from "../page.js";
import { cn } from "../utils.js";

/**
 * Shared Bookings screen (Plan 02 whole-frontend extraction).
 * One bookings workspace for Lab/Demo and production: services grid,
 * bookings table, detail sheet, and create/reschedule flows. Adapters
 * supply services, bookings, contacts, availability slots, and mutations
 * (browser simulation in Lab, real booking APIs in production).
 */

export type SharedBookingStatus = "SCHEDULED" | "CONFIRMED" | "COMPLETED" | "CANCELLED" | "NO_SHOW";

export type SharedBookingService = {
  id: string;
  name: string;
  description: string;
  durationMinutes: number;
  active: boolean;
};

export type SharedBooking = {
  id: string;
  customerName: string;
  phone: string;
  serviceName: string;
  durationMinutes: number;
  scheduledStart: string;
  status: SharedBookingStatus;
  notes: string;
  timezone?: string;
};

export type BookingFormValues = {
  contactId?: string;
  contactName: string;
  phone: string;
  serviceId: string;
  /** ISO start (slot mode) or datetime-local value (datetime mode). */
  scheduledStart: string;
  notes: string;
};

export type BookingServiceFormValues = {
  name: string;
  description: string;
  durationMinutes: number;
};

const STATUS_LABELS: Record<SharedBookingStatus, string> = {
  SCHEDULED: "Scheduled",
  CONFIRMED: "Confirmed",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  NO_SHOW: "No show",
};

const STATUS_TONES: Record<SharedBookingStatus, "info" | "success" | "neutral" | "danger" | "warning"> = {
  SCHEDULED: "info",
  CONFIRMED: "success",
  COMPLETED: "neutral",
  CANCELLED: "danger",
  NO_SHOW: "warning",
};

function formatDuration(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}

function defaultFormatDateTime(iso: string) {
  return new Date(iso).toLocaleString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function BookingsScreen({
  services,
  bookings,
  contacts,
  stats,
  calendarHref,
  onManageServices,
  actionsExtra,
  onCreateBooking,
  onCreateService,
  onSetStatus,
  onCancelBooking,
  onReschedule,
  slotsFor,
  syncBadge,
  detailExtra,
  selectedId,
  onSelectBooking,
  formatDateTime = defaultFormatDateTime,
  openNewSignal = 0,
}: {
  services: SharedBookingService[];
  bookings: SharedBooking[];
  contacts?: Array<{ id: string; name: string; phone: string }>;
  stats?: Array<{ label: string; value: React.ReactNode; hint?: string }>;
  calendarHref?: string;
  onManageServices?: () => void;
  actionsExtra?: React.ReactNode;
  onCreateBooking: (values: BookingFormValues) => void | Promise<void>;
  onCreateService?: (values: BookingServiceFormValues) => void | Promise<void>;
  onSetStatus?: (booking: SharedBooking, status: SharedBookingStatus) => void;
  onCancelBooking?: (booking: SharedBooking) => void | Promise<void>;
  onReschedule?: (booking: SharedBooking, scheduledStart: string) => void | Promise<void>;
  slotsFor?: (serviceId: string, dateKey: string, durationMinutes: number) => AvailabilitySlot[];
  syncBadge?: (booking: SharedBooking) => React.ReactNode;
  detailExtra?: (booking: SharedBooking) => React.ReactNode;
  selectedId: string | null;
  onSelectBooking: (booking: SharedBooking | null) => void;
  formatDateTime?: (iso: string) => string;
  /** Increment to open the new-booking form externally (e.g. ?new=1 deep links). */
  openNewSignal?: number;
}) {
  const { confirm } = useConfirmationDialog();
  const [query, setQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<string>("all");
  const [newOpen, setNewOpen] = React.useState(false);
  const [contactId, setContactId] = React.useState("");
  const [contactName, setContactName] = React.useState("");
  const [contactPhone, setContactPhone] = React.useState("");
  const [serviceId, setServiceId] = React.useState("");
  const [date, setDate] = React.useState("");
  const [time, setTime] = React.useState("");
  const [slotStart, setSlotStart] = React.useState<string | null>(null);
  const [notes, setNotes] = React.useState("");
  const [error, setError] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [rescheduleOpen, setRescheduleOpen] = React.useState(false);
  const [rescheduleDate, setRescheduleDate] = React.useState("");
  const [rescheduleTime, setRescheduleTime] = React.useState("");
  const [rescheduleSlot, setRescheduleSlot] = React.useState<string | null>(null);
  const [serviceFormOpen, setServiceFormOpen] = React.useState(false);
  const [serviceName, setServiceName] = React.useState("");
  const [serviceDescription, setServiceDescription] = React.useState("");
  const [serviceDuration, setServiceDuration] = React.useState("30");

  const activeServices = services;
  const selected = selectedId ? bookings.find((b) => b.id === selectedId) ?? null : null;

  const filtered = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    return bookings
      .filter((booking) => {
        if (statusFilter !== "all" && booking.status !== statusFilter) return false;
        if (!needle) return true;
        return [booking.customerName, booking.phone, booking.serviceName]
          .join(" ")
          .toLowerCase()
          .includes(needle);
      })
      .sort((left, right) => {
        const rank = (s: SharedBookingStatus) => (s === "SCHEDULED" || s === "CONFIRMED" ? 0 : 1);
        const byGroup = rank(left.status) - rank(right.status);
        if (byGroup !== 0) return byGroup;
        return new Date(left.scheduledStart).getTime() - new Date(right.scheduledStart).getTime();
      });
  }, [bookings, query, statusFilter]);

  const selectedService = activeServices.find((s) => s.id === serviceId) ?? activeServices[0];
  const slots = React.useMemo(
    () => (slotsFor && date && selectedService ? slotsFor(selectedService.id, date, selectedService.durationMinutes) : []),
    [slotsFor, date, selectedService],
  );
  const rescheduleSlots = React.useMemo(
    () =>
      slotsFor && selected && rescheduleDate
        ? slotsFor(services.find((s) => s.name === selected.serviceName)?.id ?? "", rescheduleDate, selected.durationMinutes)
        : [],
    [slotsFor, rescheduleDate, selected],
  );

  const signalSeen = React.useRef(0);
  React.useEffect(() => {
    if (openNewSignal > signalSeen.current) {
      signalSeen.current = openNewSignal;
      openNewBooking();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openNewSignal]);

  function openNewBooking(preselectServiceId?: string) {
    setContactId(contacts?.[0]?.id ?? "");
    setContactName(contacts?.[0]?.name ?? "");
    setContactPhone(contacts?.[0]?.phone ?? "");
    setServiceId(preselectServiceId ?? activeServices[0]?.id ?? "");
    setDate(new Date().toISOString().slice(0, 10));
    setTime("09:00");
    setSlotStart(null);
    setNotes("");
    setError("");
    setNewOpen(true);
  }

  async function submitBooking(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedService) {
      setError("Choose a service.");
      return;
    }
    const scheduledStart = slotsFor ? slotStart : time ? `${date}T${time}` : "";
    if (!scheduledStart) {
      setError(slotsFor ? "Choose an available time." : "Choose a date and time.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onCreateBooking({
        contactId: contactId || undefined,
        contactName: contacts?.length ? contactName : contactName,
        phone: contactPhone,
        serviceId: selectedService.id,
        scheduledStart,
        notes: notes.trim(),
      });
      setNewOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create booking.");
    } finally {
      setSaving(false);
    }
  }

  async function submitReschedule(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !onReschedule) return;
    const scheduledStart = slotsFor ? rescheduleSlot : rescheduleTime ? `${rescheduleDate}T${rescheduleTime}` : "";
    if (!scheduledStart) {
      setError(slotsFor ? "Choose an available time." : "Choose a date and time.");
      return;
    }
    setSaving(true);
    try {
      await onReschedule(selected, scheduledStart);
      setRescheduleOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not reschedule booking.");
    } finally {
      setSaving(false);
    }
  }

  async function submitService(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!onCreateService) return;
    setSaving(true);
    try {
      await onCreateService({
        name: serviceName.trim(),
        description: serviceDescription.trim(),
        durationMinutes: Number(serviceDuration) || 30,
      });
      setServiceName("");
      setServiceDescription("");
      setServiceDuration("30");
      setServiceFormOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create service.");
    } finally {
      setSaving(false);
    }
  }

  async function cancelSelected() {
    if (!selected || !onCancelBooking) return;
    const confirmed = await confirm({
      title: "Cancel booking?",
      description: "The booking will be cancelled and the linked calendar event removed.",
      confirmLabel: "Cancel booking",
      variant: "destructive",
    });
    if (!confirmed) return;
    await onCancelBooking(selected);
  }

  const slotPicker = (
    slots: AvailabilitySlot[],
    value: string | null,
    onPick: (start: string) => void,
  ) =>
    slots.length ? (
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {slots.map((slot) => (
          <Button
            key={slot.start}
            type="button"
            variant={value === slot.start ? "default" : "outline"}
            disabled={!slot.available}
            onClick={() => onPick(slot.start)}
            className="justify-center"
          >
            {slot.start.slice(11, 16)}
          </Button>
        ))}
      </div>
    ) : (
      <p className="text-xs text-muted-foreground">No slots for this date.</p>
    );

  return (
    <PageLayout>
      <Page
        title="Bookings"
        description="Services, availability and client appointments."
        actions={
          <div className="flex flex-wrap gap-2">
            {calendarHref ? (
              <Button variant="outline" asChild>
                <a href={calendarHref}>
                  <CalendarDaysIcon className="size-4" />
                  Calendar
                </a>
              </Button>
            ) : null}
            {onManageServices ? (
              <Button variant="outline" onClick={onManageServices}>
                Manage services
              </Button>
            ) : null}
            {actionsExtra}
            <Button onClick={() => openNewBooking()} disabled={!activeServices.length}>
              <PlusIcon className="size-4" />
              New booking
            </Button>
          </div>
        }
        toolbar={
          <div className="lab-toolbar">
            <PageSearch
              value={query}
              onChange={setQuery}
              placeholder="Search bookings…"
              ariaLabel="Search bookings"
            />
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="lab-select" aria-label="Booking status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                {(Object.keys(STATUS_LABELS) as SharedBookingStatus[]).map((status) => (
                  <SelectItem key={status} value={status}>
                    {STATUS_LABELS[status]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="ml-auto text-[11px] text-muted-foreground">{filtered.length} shown</span>
          </div>
        }
        summary={stats ? <StatStrip items={stats} /> : undefined}
      >
        <div className="lab-card-grid">
          {activeServices.map((service) => (
            <div key={service.id} className="lab-card">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-foreground">{service.name}</p>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">{service.description}</p>
                </div>
                <Pill>{formatDuration(service.durationMinutes)}</Pill>
              </div>
              {!service.active ? <Pill tone="neutral">Inactive</Pill> : null}
              <button
                type="button"
                className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-[var(--brand)]"
                onClick={() => openNewBooking(service.id)}
              >
                <PlusIcon className="size-3.5" />
                Book this service
              </button>
            </div>
          ))}
        </div>

        {onCreateService ? (
          <div className="mt-3">
            {serviceFormOpen ? (
              <form onSubmit={submitService} className="lab-card space-y-3">
                <p className="text-sm font-semibold text-foreground">Add service</p>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Input value={serviceName} onChange={(e) => setServiceName(e.target.value)} placeholder="Service name" aria-label="Service name" required />
                  <Input value={serviceDuration} onChange={(e) => setServiceDuration(e.target.value)} placeholder="Duration (minutes)" aria-label="Duration in minutes" type="number" min={5} step={5} required />
                  <Input value={serviceDescription} onChange={(e) => setServiceDescription(e.target.value)} placeholder="Description" aria-label="Service description" />
                </div>
                <div className="flex gap-2">
                  <Button type="submit" size="sm" disabled={saving}>Save service</Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => setServiceFormOpen(false)}>Cancel</Button>
                </div>
              </form>
            ) : (
              <Button variant="outline" size="sm" onClick={() => setServiceFormOpen(true)}>
                <PlusIcon className="size-4" />
                Add service
              </Button>
            )}
          </div>
        ) : null}

        <TableSurface footer={`${filtered.length} ${filtered.length === 1 ? "booking" : "bookings"}`}>
          {filtered.length ? (
            <div className="lab-data-table-wrap">
              <table className="lab-data-table">
                <thead>
                  <tr>
                    <th>Client</th>
                    <th>Service</th>
                    <th>When</th>
                    <th>Status</th>
                    {syncBadge ? <th>Calendar</th> : null}
                    <th aria-label="Open" />
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((booking) => (
                    <tr key={booking.id} className="is-clickable" onClick={() => onSelectBooking(booking)}>
                      <td>
                        <button
                          type="button"
                          className="lab-cell-title text-left hover:text-[var(--brand)]"
                          onClick={(event) => {
                            event.stopPropagation();
                            onSelectBooking(booking);
                          }}
                        >
                          {booking.customerName}
                        </button>
                        <div className="lab-secondary">{booking.phone}</div>
                      </td>
                      <td>{booking.serviceName}</td>
                      <td className="whitespace-nowrap text-xs text-muted-foreground">
                        {formatDateTime(booking.scheduledStart)}
                      </td>
                      <td>
                        <Pill tone={STATUS_TONES[booking.status]}>{STATUS_LABELS[booking.status]}</Pill>
                      </td>
                      {syncBadge ? <td>{syncBadge(booking)}</td> : null}
                      <td className="lab-cell-actions text-muted-foreground">→</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              icon={SearchXIcon}
              title="No matching bookings"
              description="Try a different search or status."
              action={
                <Button
                  variant="outline"
                  onClick={() => {
                    setQuery("");
                    setStatusFilter("all");
                  }}
                >
                  Clear filters
                </Button>
              }
            />
          )}
        </TableSurface>
      </Page>

      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>New booking</DialogTitle>
            <DialogDescription>Book a client into a service slot.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submitBooking} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Contact</Label>
                {contacts?.length ? (
                  <Select
                    value={contactId}
                    onValueChange={(value) => {
                      setContactId(value);
                      const found = contacts.find((c) => c.id === value);
                      setContactName(found?.name ?? "");
                      setContactPhone(found?.phone ?? "");
                    }}
                  >
                    <SelectTrigger className="w-full" aria-label="Contact">
                      <SelectValue placeholder="Choose a contact" />
                    </SelectTrigger>
                    <SelectContent>
                      {contacts.map((contact) => (
                        <SelectItem key={contact.id} value={contact.id}>
                          {contact.name} · {contact.phone}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <div className="grid gap-2">
                    <Input value={contactName} onChange={(e) => setContactName(e.target.value)} placeholder="Customer name" aria-label="Customer name" />
                    <Input value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} placeholder="Phone" aria-label="Phone" />
                  </div>
                )}
              </div>
              <div className="space-y-1.5">
                <Label>Service</Label>
                <Select value={serviceId} onValueChange={(value) => { setServiceId(value); setSlotStart(null); }}>
                  <SelectTrigger className="w-full" aria-label="Service">
                    <SelectValue placeholder="Choose a service" />
                  </SelectTrigger>
                  <SelectContent>
                    {activeServices.map((service) => (
                      <SelectItem key={service.id} value={service.id}>
                        {service.name} · {formatDuration(service.durationMinutes)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {slotsFor ? (
              <div className="space-y-2">
                <Label htmlFor="booking-date">Date</Label>
                <Input
                  id="booking-date"
                  type="date"
                  value={date}
                  onChange={(event) => {
                    setDate(event.target.value);
                    setSlotStart(null);
                  }}
                />
                {slotPicker(slots, slotStart, setSlotStart)}
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="booking-start">Start</Label>
                <Input
                  id="booking-start"
                  type="datetime-local"
                  value={`${date}T${time}`}
                  onChange={(event) => {
                    const [d, t] = event.target.value.split("T");
                    setDate(d ?? "");
                    setTime(t ?? "");
                  }}
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="booking-notes">Notes</Label>
              <Textarea id="booking-notes" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Anything useful for the appointment." />
            </div>
            {error ? <p className="text-[11px] text-destructive">{error}</p> : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setNewOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? "Saving…" : "Schedule booking"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={rescheduleOpen} onOpenChange={setRescheduleOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Reschedule booking</DialogTitle>
            <DialogDescription>
              {selected ? `${selected.customerName} · ${selected.serviceName}` : ""}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitReschedule} className="space-y-4">
            {slotsFor ? (
              <div className="space-y-2">
                <Label htmlFor="reschedule-date">New date</Label>
                <Input
                  id="reschedule-date"
                  type="date"
                  value={rescheduleDate}
                  onChange={(event) => {
                    setRescheduleDate(event.target.value);
                    setRescheduleSlot(null);
                  }}
                />
                {slotPicker(rescheduleSlots, rescheduleSlot, setRescheduleSlot)}
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="reschedule-start">New start</Label>
                <Input
                  id="reschedule-start"
                  type="datetime-local"
                  value={`${rescheduleDate}T${rescheduleTime}`}
                  onChange={(event) => {
                    const [d, t] = event.target.value.split("T");
                    setRescheduleDate(d ?? "");
                    setRescheduleTime(t ?? "");
                  }}
                />
              </div>
            )}
            {error ? <p className="text-[11px] text-destructive">{error}</p> : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRescheduleOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                Update booking
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <DetailSheet
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) onSelectBooking(null);
        }}
        title={selected?.customerName ?? "Booking"}
        description={selected ? selected.serviceName : undefined}
        footer={
          selected && ["SCHEDULED", "CONFIRMED"].includes(selected.status) ? (
            <div className="flex flex-wrap justify-end gap-2">
              {onCancelBooking ? (
                <Button variant="ghost" className="text-destructive" onClick={() => void cancelSelected()}>
                  <XIcon className="size-4" />
                  Cancel
                </Button>
              ) : null}
              {onReschedule ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    setRescheduleDate(selected.scheduledStart.slice(0, 10));
                    setRescheduleTime(selected.scheduledStart.slice(11, 16));
                    setRescheduleSlot(null);
                    setError("");
                    setRescheduleOpen(true);
                  }}
                >
                  <CalendarDaysIcon className="size-4" />
                  Reschedule
                </Button>
              ) : null}
              {onSetStatus && selected.status === "SCHEDULED" ? (
                <Button variant="outline" onClick={() => onSetStatus(selected, "CONFIRMED")}>
                  <CheckIcon className="size-4" />
                  Confirm
                </Button>
              ) : null}
              {onSetStatus ? (
                <Button onClick={() => onSetStatus(selected, "COMPLETED")}>
                  <CheckIcon className="size-4" />
                  Mark complete
                </Button>
              ) : null}
            </div>
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone={STATUS_TONES[selected.status]}>{STATUS_LABELS[selected.status]}</Pill>
              {selected.timezone ? <span className="text-xs text-muted-foreground">{selected.timezone}</span> : null}
              {syncBadge?.(selected)}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="lab-calendar-source-label">When</p>
                <p className="mt-1 text-sm">{formatDateTime(selected.scheduledStart)}</p>
                <p className="mt-1 text-xs text-muted-foreground">{formatDuration(selected.durationMinutes)}</p>
              </div>
              <div>
                <p className="lab-calendar-source-label">Phone</p>
                <p className="mt-1 text-sm">{selected.phone}</p>
              </div>
            </div>
            {detailExtra?.(selected)}
            <div>
              <p className="lab-calendar-source-label">Notes</p>
              <p className="mt-1.5 text-sm leading-5 text-muted-foreground">{selected.notes || "No notes yet."}</p>
            </div>
          </div>
        ) : null}
      </DetailSheet>
    </PageLayout>
  );
}
