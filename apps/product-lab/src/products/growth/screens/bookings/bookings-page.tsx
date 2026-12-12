import * as React from "react";
import {
  CalendarCheck,
  CalendarDays,
  Check,
  Clock3,
  Plus,
  SearchX,
  X,
} from "@/shared/icons";
import { Link, useSearchParams } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { Textarea } from "@kasitek-labs/ui/textarea";

import {
  LabDetailSheet,
  LabEmptyState,
  LabPage,
  LabPageLayout,
  LabPill,
  LabSearch,
  LabTableSurface,
  LabStatStrip,
} from "@/shared/components/lab-page";
import { formatWeekdayDateTime } from "@/shared/lib/format";
import {
  bookingServices,
  growthBookings,
  growthContacts,
  type BookingStatus,
  type GrowthBooking,
} from "../../data/growth-data";

type BookingFilter = "all" | BookingStatus;

const statusTone: Record<BookingStatus, "info" | "success" | "neutral" | "danger" | "warning"> = {
  SCHEDULED: "info",
  CONFIRMED: "success",
  COMPLETED: "neutral",
  CANCELLED: "danger",
  NO_SHOW: "warning",
};

function statusLabel(status: BookingStatus) {
  return status.replaceAll("_", " ").toLowerCase().replace(/^\w/, (value) => value.toUpperCase());
}

function formatMinutes(minutes: number) {
  return minutes >= 60
    ? `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ""}`
    : `${minutes} min`;
}

const defaultStart = "2026-12-09T10:00";

export function BookingsPage() {
  const [bookings, setBookings] = React.useState<GrowthBooking[]>(growthBookings);
  const [statusFilter, setStatusFilter] = React.useState<BookingFilter>("all");
  const [query, setQuery] = React.useState("");
  const [selected, setSelected] = React.useState<GrowthBooking | null>(null);
  const [newOpen, setNewOpen] = React.useState(false);
  const [contactName, setContactName] = React.useState(growthContacts[0]?.name ?? "");
  const [serviceId, setServiceId] = React.useState(bookingServices[0]?.id ?? "");
  const [scheduledStart, setScheduledStart] = React.useState(defaultStart);
  const [notes, setNotes] = React.useState("");
  const [error, setError] = React.useState("");
  const [searchParams, setSearchParams] = useSearchParams();

  React.useEffect(() => {
    if (searchParams.get("new") !== "1") return;
    setNewOpen(true);
    setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams]);

  const activeServices = bookingServices.filter((service) => service.active);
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
        const rank = (status: BookingStatus) =>
          status === "SCHEDULED" || status === "CONFIRMED" ? 0 : 1;
        const byGroup = rank(left.status) - rank(right.status);
        if (byGroup !== 0) return byGroup;
        return new Date(left.scheduledStart).getTime() - new Date(right.scheduledStart).getTime();
      });
  }, [bookings, query, statusFilter]);

  const upcoming = bookings.filter((booking) =>
    ["SCHEDULED", "CONFIRMED"].includes(booking.status),
  ).length;
  const confirmed = bookings.filter((booking) => booking.status === "CONFIRMED").length;
  const completed = bookings.filter((booking) => booking.status === "COMPLETED").length;

  function createBooking(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const service = activeServices.find((item) => item.id === serviceId);
    const contact = growthContacts.find((item) => item.name === contactName);
    if (!service) {
      setError("Choose a service.");
      return;
    }
    if (!contact) {
      setError("Choose a contact.");
      return;
    }
    if (!scheduledStart) {
      setError("Choose a date and time.");
      return;
    }
    const booking: GrowthBooking = {
      id: `booking_${Date.now()}`,
      serviceId: service.id,
      serviceName: service.name,
      customerName: contact.name,
      phone: contact.phone,
      scheduledStart: new Date(scheduledStart).toISOString(),
      timezone: "Africa/Johannesburg",
      status: "SCHEDULED",
      notes: notes.trim(),
    };
    setBookings((current) => [...current, booking]);
    setNewOpen(false);
    setNotes("");
    setError("");
    toast.success("Booking scheduled.");
  }

  function updateStatus(booking: GrowthBooking, status: BookingStatus) {
    setBookings((current) =>
      current.map((item) => (item.id === booking.id ? { ...item, status } : item)),
    );
    setSelected((current) => (current ? { ...current, status } : current));
    toast.success(`Booking marked ${statusLabel(status).toLowerCase()}.`);
  }

  return (
    <LabPageLayout>
      <LabPage
        title="Bookings"
        description="Services, upcoming appointments and client schedules."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" asChild>
              <Link to="/growth/calendar">
                <CalendarDays className="size-4" />
                Calendar
              </Link>
            </Button>
            <Button variant="outline" onClick={() => toast.info("Service management is next.")}>
              Manage services
            </Button>
            <Button onClick={() => setNewOpen(true)}>
              <Plus className="size-4" />
              New booking
            </Button>
          </div>
        }
        toolbar={
          <div className="lab-toolbar">
            <LabSearch
              value={query}
              onChange={setQuery}
              placeholder="Search bookings…"
              ariaLabel="Search bookings"
            />
            <Select
              value={statusFilter}
              onValueChange={(value) => setStatusFilter(value as BookingFilter)}
            >
              <SelectTrigger className="lab-select" aria-label="Booking status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                {(["SCHEDULED", "CONFIRMED", "COMPLETED", "CANCELLED", "NO_SHOW"] as BookingStatus[]).map(
                  (status) => (
                    <SelectItem key={status} value={status}>
                      {statusLabel(status)}
                    </SelectItem>
                  ),
                )}
              </SelectContent>
            </Select>
            <span className="ml-auto text-[11px] text-muted-foreground">
              {filtered.length} shown
            </span>
          </div>
        }
        summary={
          <LabStatStrip
          items={[
            { label: "Upcoming", value: upcoming, hint: "Scheduled or confirmed" },
            { label: "Confirmed", value: confirmed, hint: "Client confirmed" },
            { label: "Completed", value: completed, hint: "This workspace" },
            { label: "Active services", value: activeServices.length, hint: "Available to book" },
          ]}
        />
        }
      >

        <div className="lab-card-grid">
          {activeServices.map((service) => (
            <div key={service.id} className="lab-card">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-foreground">{service.name}</p>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">{service.description}</p>
                </div>
                <LabPill>{formatMinutes(service.durationMinutes)}</LabPill>
              </div>
              <button
                type="button"
                className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-[var(--brand)]"
                onClick={() => {
                  setServiceId(service.id);
                  setNewOpen(true);
                }}
              >
                <Plus className="size-3.5" />
                Book this service
              </button>
            </div>
          ))}
        </div>
      <LabTableSurface footer={`${filtered.length} ${filtered.length === 1 ? "booking" : "bookings"}`}>
        {filtered.length ? (
          <div className="lab-data-table-wrap">
            <table className="lab-data-table">
              <thead>
                <tr>
                  <th>Client</th>
                  <th>Service</th>
                  <th>When</th>
                  <th>Status</th>
                  <th aria-label="Open" />
                </tr>
              </thead>
              <tbody>
                {filtered.map((booking) => (
                  <tr key={booking.id} className="is-clickable" onClick={() => setSelected(booking)}>
                    <td>
                      <button
                        type="button"
                        className="lab-cell-title text-left hover:text-[var(--brand)]"
                        onClick={(event) => {
                          event.stopPropagation();
                          setSelected(booking);
                        }}
                      >
                        {booking.customerName}
                      </button>
                      <div className="lab-secondary">{booking.phone}</div>
                    </td>
                    <td>{booking.serviceName}</td>
                    <td className="text-xs text-muted-foreground">
                      {formatWeekdayDateTime(booking.scheduledStart)}
                    </td>
                    <td>
                      <LabPill tone={statusTone[booking.status]}>
                        {statusLabel(booking.status)}
                      </LabPill>
                    </td>
                    <td className="lab-cell-actions text-muted-foreground">→</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <LabEmptyState
            icon={SearchX}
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
      </LabTableSurface>
      </LabPage>

      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>New booking</DialogTitle>
            <DialogDescription>Schedule a service for a contact.</DialogDescription>
          </DialogHeader>
          <form onSubmit={createBooking} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Contact</Label>
                <Select value={contactName} onValueChange={setContactName}>
                  <SelectTrigger className="w-full" aria-label="Booking contact">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {growthContacts.map((contact) => (
                      <SelectItem key={contact.id} value={contact.name}>
                        {contact.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Service</Label>
                <Select value={serviceId} onValueChange={setServiceId}>
                  <SelectTrigger className="w-full" aria-label="Booking service">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {activeServices.map((service) => (
                      <SelectItem key={service.id} value={service.id}>
                        {service.name} · {formatMinutes(service.durationMinutes)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="booking-start">Date and time</Label>
              <Input
                id="booking-start"
                type="datetime-local"
                value={scheduledStart}
                onChange={(event) => setScheduledStart(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="booking-notes">Notes</Label>
              <Textarea
                id="booking-notes"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Anything the team should know."
                className="min-h-20"
              />
            </div>
            {error ? <p className="text-[11px] text-destructive">{error}</p> : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setNewOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Schedule booking</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <LabDetailSheet
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        title={selected?.customerName ?? "Booking"}
        description={selected ? selected.serviceName : undefined}
        footer={
          selected && ["SCHEDULED", "CONFIRMED"].includes(selected.status) ? (
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="ghost"
                className="text-destructive"
                onClick={() => updateStatus(selected, "CANCELLED")}
              >
                <X className="size-4" />
                Cancel
              </Button>
              {selected.status === "SCHEDULED" ? (
                <Button variant="outline" onClick={() => updateStatus(selected, "CONFIRMED")}>
                  <Check className="size-4" />
                  Confirm
                </Button>
              ) : null}
              <Button onClick={() => updateStatus(selected, "COMPLETED")}>
                <Check className="size-4" />
                Mark complete
              </Button>
            </div>
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-5">
            <div className="flex items-center gap-2">
              <LabPill tone={statusTone[selected.status]}>
                {statusLabel(selected.status)}
              </LabPill>
              <span className="text-xs text-muted-foreground">{selected.timezone}</span>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
                  When
                </p>
                <p className="mt-1 text-sm">{formatWeekdayDateTime(selected.scheduledStart)}</p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
                  Phone
                </p>
                <p className="mt-1 text-sm">{selected.phone}</p>
              </div>
            </div>
            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
                Notes
              </p>
              <p className="mt-1.5 text-sm leading-5 text-muted-foreground">
                {selected.notes || "No notes yet."}
              </p>
            </div>
          </div>
        ) : null}
      </LabDetailSheet>
    </LabPageLayout>
  );
}
