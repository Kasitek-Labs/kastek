import * as React from "react";
import {
  ArrowUpRight,
  CalendarCheck,
  CalendarDays,
  Check,
  Clock3,
  Plus,
  RefreshCw,
  RotateCcw,
  SearchX,
  Sparkles,
  X,
} from "@/shared/icons";
import { Link, useSearchParams } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@kasitek-labs/ui/table";
import { Textarea } from "@kasitek-labs/ui/textarea";

import { useCalendarStore } from "@/shared/calendar/calendar-store";
import {
  dateKeyOf,
  formatDateKey,
  formatDuration,
  formatTimeRange,
  timeOf,
} from "@/shared/calendar/calendar-utils";
import { CalendarSyncBadge } from "@/shared/calendar/calendar-ui";
import type { CalendarBooking, CalendarBookingStatus } from "@/shared/calendar/types";
import {
  LabDetailSheet,
  LabEmptyState,
  LabPage,
  LabPageLayout,
  LabPill,
  LabSearch,
  LabStatStrip,
  LabTableSurface,
} from "@/shared/components/lab-page";
import { formatShortDateTime, formatWeekdayDateTime } from "@/shared/lib/format";
import { useMarketingStore } from "@/shared/marketing/marketing-store";
import {
  BookingAgentDialog,
  LinkedAgentRuns,
} from "@/shared/agents/record-agent-dialogs";
import {
  findMarketingContact,
  followUpStatusLabel,
  linkCalendarBookingOutcome,
  linkedBookingOutcomes,
  reopenBookingReminders,
  type LinkedBooking,
} from "@/shared/marketing/linked-outcomes";
import { bookingServices, growthContacts } from "../../data/growth-data";

type BookingFilter = "all" | CalendarBookingStatus;

const statusTone: Record<
  CalendarBookingStatus,
  "info" | "success" | "neutral" | "danger" | "warning"
> = {
  SCHEDULED: "info",
  CONFIRMED: "success",
  COMPLETED: "neutral",
  CANCELLED: "danger",
  NO_SHOW: "warning",
};

function statusLabel(status: CalendarBookingStatus) {
  return status
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/^\w/, (value) => value.toUpperCase());
}

const defaultDate = "2026-12-08";

type BookingRow = {
  key: string;
  booking: CalendarBooking | null;
  linked: LinkedBooking | null;
  customerName: string;
  phone: string;
  serviceName: string;
  scheduledStart: string;
  status: CalendarBookingStatus;
};

function formatRand(minor: number) {
  return `R${(minor / 100).toFixed(2)}`;
}

function detailReminderLabel(state: LinkedBooking["reminderState"]) {
  if (state === "reopened") return "Reopened";
  if (state === "suppressed") return "Suppressed";
  return "Active";
}

function rowReminderLabel(state: LinkedBooking["reminderState"]) {
  if (state === "reopened") return "Reopened";
  if (state === "suppressed") return "Reminders suppressed";
  return "Reminders active";
}

function reminderTone(
  state: LinkedBooking["reminderState"],
): "success" | "warning" | "info" {
  if (state === "reopened") return "success";
  if (state === "suppressed") return "warning";
  return "info";
}

function LinkedBookingDetails({
  linked,
  capacity,
  onReopen,
}: {
  linked: LinkedBooking;
  capacity: number;
  onReopen: () => void;
}) {
  const followUp =
    linked.followUps.find((task) => task.status === "pending") ??
    linked.followUps[0];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <LabPill tone="info">Campaign booking</LabPill>
        <LabPill tone="success">Confirmed</LabPill>
        <LabPill tone={reminderTone(linked.reminderState)}>
          {detailReminderLabel(linked.reminderState)}
        </LabPill>
        {linked.reference ? (
          <span className="text-xs text-muted-foreground">Ref {linked.reference}</span>
        ) : null}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <p className="lab-calendar-source-label">Source</p>
          <p className="mt-1 text-sm">{linked.sourceTitle}</p>
          {linked.campaignName ? (
            <p className="mt-1 text-xs text-muted-foreground">{linked.campaignName}</p>
          ) : null}
        </div>
        <div>
          <p className="lab-calendar-source-label">Contact</p>
          <p className="mt-1 text-sm">{linked.contactName}</p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {[linked.contactPhone, linked.contactEmail].filter(Boolean).join(" · ") ||
              "No contact details"}
          </p>
        </div>
        <div>
          <p className="lab-calendar-source-label">Recorded</p>
          <p className="mt-1 text-sm">
            {formatWeekdayDateTime(new Date(linked.recordedAt).toISOString())}
          </p>
        </div>
        {linked.amountMinor > 0 ? (
          <div>
            <p className="lab-calendar-source-label">Amount</p>
            <p className="mt-1 text-sm">{formatRand(linked.amountMinor)}</p>
          </div>
        ) : null}
      </div>
      {linked.notes ? (
        <div>
          <p className="lab-calendar-source-label">Notes</p>
          <p className="mt-1.5 text-sm leading-5 text-muted-foreground">{linked.notes}</p>
        </div>
      ) : null}
      <div className="lab-calendar-sync">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm font-medium">Reminders</p>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              {linked.reminderState === "suppressed"
                ? linked.contactBooked
                  ? "Contact booked"
                  : "Reminder messages paused"
                : linked.reminderState === "reopened"
                  ? "Reminders reopened"
                  : "Reminders active"}
            </p>
          </div>
          <LabPill tone={reminderTone(linked.reminderState)}>
            {detailReminderLabel(linked.reminderState)}
          </LabPill>
        </div>
        {linked.suppressionRuns.length ? (
          <ul className="mt-2 space-y-1 text-[11px] leading-5 text-muted-foreground">
            {linked.suppressionRuns.map((run) => (
              <li key={run.id}>
                {run.ruleName}
                {run.effect ? ` · ${run.effect}` : ""}
              </li>
            ))}
          </ul>
        ) : null}
        {followUp ? (
          <p className="mt-2 text-[11px] leading-5 text-muted-foreground">
            {followUpStatusLabel(followUp)}
            {followUp.status === "pending"
              ? ` · due ${formatShortDateTime(new Date(followUp.dueAt).toISOString())}`
              : ""}
          </p>
        ) : null}
        {linked.pendingFollowUps > 0 ? (
          <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
            {linked.pendingFollowUps} pending{" "}
            {linked.pendingFollowUps === 1 ? "follow-up" : "follow-ups"}
          </p>
        ) : null}
        {capacity <= 0 ? (
          <p className="mt-2 text-[11px] leading-5 text-[var(--kt-warning)]">No open slots</p>
        ) : null}
        {linked.reminderState === "suppressed" ? (
          <div className="mt-3">
            <Button variant="outline" size="sm" onClick={onReopen}>
              <RotateCcw className="size-3.5" />
              Reopen reminders
            </Button>
          </div>
        ) : null}
        {linked.reminderState === "reopened" ? (
          <div className="mt-2 space-y-0.5 text-[11px] leading-5 text-muted-foreground">
            <p className="font-medium text-foreground">Notification sent</p>
            {linked.reminderReopenedAt ? (
              <p>{formatShortDateTime(new Date(linked.reminderReopenedAt).toISOString())}</p>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" asChild>
          <Link to={`/growth/contacts?contact=${encodeURIComponent(linked.contactId)}`}>
            Open contact
          </Link>
        </Button>
        {linked.campaignId ? (
          <Button variant="outline" size="sm" asChild>
            <Link to={`/growth/campaigns/${linked.campaignId}?stage=Content`}>
              Open campaign
            </Link>
          </Button>
        ) : linked.deliverableId ? (
          <Button variant="outline" size="sm" asChild>
            <Link to={`/growth/content?edit=${encodeURIComponent(linked.deliverableId)}`}>
              Open content
            </Link>
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export function BookingsPage() {
  const { confirm } = useConfirmationDialog();
  const { state: marketingState, mutate: mutateMarketing } = useMarketingStore();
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
  const [statusFilter, setStatusFilter] = React.useState<BookingFilter>("all");
  const [query, setQuery] = React.useState("");
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [selectedOutcomeId, setSelectedOutcomeId] = React.useState<string | null>(null);
  const [agentOpen, setAgentOpen] = React.useState(false);
  const [newOpen, setNewOpen] = React.useState(false);
  const [contactName, setContactName] = React.useState(growthContacts[0]?.name ?? "");
  const [serviceId, setServiceId] = React.useState(bookingServices[0]?.id ?? "");
  const [date, setDate] = React.useState(defaultDate);
  const [slotStart, setSlotStart] = React.useState<string | null>(null);
  const [notes, setNotes] = React.useState("");
  const [error, setError] = React.useState("");
  const [rescheduleOpen, setRescheduleOpen] = React.useState(false);
  const [rescheduleDate, setRescheduleDate] = React.useState("");
  const [rescheduleSlot, setRescheduleSlot] = React.useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();

  const activeServices = bookingServices.filter((service) => service.active);
  const selectedService =
    activeServices.find((service) => service.id === serviceId) ?? activeServices[0];
  const slots = React.useMemo(
    () => getSlots(date, selectedService?.durationMinutes ?? 30),
    [date, getSlots, selectedService],
  );

  const linkedBookings = React.useMemo(
    () => linkedBookingOutcomes(marketingState),
    [marketingState],
  );
  const bookingRows = React.useMemo<BookingRow[]>(() => {
    const bookingsById = new Map(bookings.map((booking) => [booking.id, booking]));
    const linkedByBookingId = new Map<string, LinkedBooking>();
    const marketingOnly: LinkedBooking[] = [];
    for (const linked of linkedBookings) {
      const booking = linked.reference ? bookingsById.get(linked.reference) : undefined;
      if (booking) {
        if (!linkedByBookingId.has(booking.id)) linkedByBookingId.set(booking.id, linked);
      } else {
        marketingOnly.push(linked);
      }
    }
    const rows: BookingRow[] = bookings.map((booking) => ({
      key: `booking_${booking.id}`,
      booking,
      linked: linkedByBookingId.get(booking.id) ?? null,
      customerName: booking.customerName,
      phone: booking.phone,
      serviceName: booking.serviceName,
      scheduledStart: booking.scheduledStart,
      status: booking.status,
    }));
    for (const linked of marketingOnly) {
      rows.push({
        key: `outcome_${linked.outcomeId}`,
        booking: null,
        linked,
        customerName: linked.contactName,
        phone: linked.contactPhone || linked.contactEmail,
        serviceName: "Campaign booking",
        scheduledStart: new Date(linked.recordedAt).toISOString(),
        status: "CONFIRMED",
      });
    }
    return rows;
  }, [bookings, linkedBookings]);

  const selected = selectedId
    ? (bookings.find((booking) => booking.id === selectedId) ?? null)
    : null;
  const selectedLinkedForCalendar = selected
    ? (bookingRows.find((row) => row.booking?.id === selected.id)?.linked ?? null)
    : null;
  const selectedOutcomeBooking = selectedOutcomeId
    ? (bookingRows.find(
        (row) => !row.booking && row.linked?.outcomeId === selectedOutcomeId,
      )?.linked ?? null)
    : null;
  const selectedSyncAccount = selected
    ? (accounts.find((account) => account.id === selected.sync.accountId) ?? null)
    : null;
  const selectedSyncCalendar = selectedSyncAccount?.calendars.find(
    (calendar) => calendar.id === selected?.sync.calendarId,
  );
  const rescheduleSlots = React.useMemo(
    () => (selected && rescheduleDate ? getSlots(rescheduleDate, selected.durationMinutes) : []),
    [getSlots, rescheduleDate, selected],
  );

  const connectedConflictAccounts = accounts.filter(
    (account) => account.status === "connected" && account.conflictCalendarIds.length > 0,
  );
  const bookingAccount = accounts.find(
    (account) => account.status === "connected" && account.bookingCalendarId,
  );
  const bookingCalendar = bookingAccount?.calendars.find(
    (calendar) => calendar.id === bookingAccount.bookingCalendarId,
  );

  React.useEffect(() => {
    if (searchParams.get("new") !== "1") return;
    setDate(defaultDate);
    setSlotStart(null);
    setNotes("");
    setError("");
    setNewOpen(true);
    const next = new URLSearchParams(searchParams);
    next.delete("new");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  React.useEffect(() => {
    const bookingId = searchParams.get("booking");
    if (!bookingId) return;
    setSelectedOutcomeId(null);
    setSelectedId(bookingId);
    const next = new URLSearchParams(searchParams);
    next.delete("booking");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  React.useEffect(() => {
    const outcomeId = searchParams.get("outcome");
    if (!outcomeId) return;
    const row = bookingRows.find((item) => item.linked?.outcomeId === outcomeId);
    if (!row) return;
    if (row.booking) {
      setSelectedOutcomeId(null);
      setSelectedId(row.booking.id);
    } else if (row.linked) {
      setSelectedId(null);
      setSelectedOutcomeId(row.linked.outcomeId);
    }
    const next = new URLSearchParams(searchParams);
    next.delete("outcome");
    setSearchParams(next, { replace: true });
  }, [bookingRows, searchParams, setSearchParams]);

  function openNewBooking() {
    setDate(defaultDate);
    setSlotStart(null);
    setNotes("");
    setError("");
    setNewOpen(true);
  }

  function openBookingRow(row: BookingRow) {
    if (row.booking) {
      setSelectedOutcomeId(null);
      setSelectedId(row.booking.id);
    } else if (row.linked) {
      setSelectedId(null);
      setSelectedOutcomeId(row.linked.outcomeId);
    }
  }

  function reopenReminders(linked: LinkedBooking) {
    const changed = mutateMarketing(
      `Reopened booking reminders · ${linked.contactName}`,
      (draft) => {
        if (!reopenBookingReminders(draft, linked.outcomeId)) {
          throw Error("Booking reminders are already open.");
        }
      },
    );
    if (changed) toast.success("Reminders reopened.");
  }

  const filtered = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    return bookingRows
      .filter((row) => {
        if (statusFilter !== "all" && row.status !== statusFilter) return false;
        if (!needle) return true;
        return [
          row.customerName,
          row.phone,
          row.serviceName,
          row.linked?.reference ?? "",
          row.linked?.sourceTitle ?? "",
          row.linked?.campaignName ?? "",
          row.linked?.contactEmail ?? "",
        ]
          .join(" ")
          .toLowerCase()
          .includes(needle);
      })
      .sort((left, right) => {
        const rank = (status: CalendarBookingStatus) =>
          status === "SCHEDULED" || status === "CONFIRMED" ? 0 : 1;
        const byGroup = rank(left.status) - rank(right.status);
        if (byGroup !== 0) return byGroup;
        return new Date(left.scheduledStart).getTime() - new Date(right.scheduledStart).getTime();
      });
  }, [bookingRows, query, statusFilter]);

  const upcoming = bookingRows.filter((row) =>
    ["SCHEDULED", "CONFIRMED"].includes(row.status),
  ).length;
  const confirmed = bookingRows.filter((row) => row.status === "CONFIRMED").length;
  const completed = bookingRows.filter((row) => row.status === "COMPLETED").length;
  const unsynced = bookingRows.filter(
    (row) =>
      row.booking && ["failed", "external_missing"].includes(row.booking.sync.state),
  ).length;
  const campaignBookingCount = bookingRows.filter((row) => row.linked).length;

  function submitBooking(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const contact = growthContacts.find((item) => item.name === contactName);
    if (!selectedService) {
      setError("Choose a service.");
      return;
    }
    if (!contact) {
      setError("Choose a contact.");
      return;
    }
    if (!slotStart) {
      setError("Choose an available time.");
      return;
    }

    const result = createBooking({
      serviceId: selectedService.id,
      serviceName: selectedService.name,
      durationMinutes: selectedService.durationMinutes,
      customerName: contact.name,
      phone: contact.phone,
      scheduledStart: slotStart,
      notes: notes.trim(),
    });

    if (result.syncState === "synced") {
      toast.success(`Booking scheduled and added to ${result.calendarLabel}.`);
    } else if (result.syncState === "failed") {
      toast.warning("Booking scheduled. Calendar sync failed — retry from the booking.");
    } else {
      toast.info("Booking scheduled without calendar sync.");
    }

    if (
      ["owner", "editor"].includes(marketingState.actor) &&
      findMarketingContact(marketingState, contact.name, contact.phone)
    ) {
      mutateMarketing(`Linked booking · ${contact.name}`, (draft) => {
        linkCalendarBookingOutcome(draft, {
          bookingId: result.booking.id,
          customerName: contact.name,
          phone: contact.phone,
          serviceName: selectedService.name,
          notes: notes.trim(),
        });
      });
    }

    setNewOpen(false);
    setSelectedOutcomeId(null);
    setSelectedId(result.booking.id);
  }

  return (
    <LabPageLayout>
      <LabPage
        title="Bookings"
        description="Services, availability and client appointments."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" asChild>
              <Link to="/growth/calendar">
                <CalendarDays className="size-4" />
                Calendar
              </Link>
            </Button>
            <Button variant="outline" onClick={() => setAgentOpen(true)}>
              <Sparkles className="size-4" />
              Check with agent
            </Button>
            <Button variant="outline" onClick={() => toast.info("Service management is next.")}>
              Manage services
            </Button>
            <Button onClick={openNewBooking}>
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
                {(
                  [
                    "SCHEDULED",
                    "CONFIRMED",
                    "COMPLETED",
                    "CANCELLED",
                    "NO_SHOW",
                  ] as CalendarBookingStatus[]
                ).map((status) => (
                  <SelectItem key={status} value={status}>
                    {statusLabel(status)}
                  </SelectItem>
                ))}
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
              { label: "Needs sync", value: unsynced, hint: "External calendar" },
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
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">
                    {service.description}
                  </p>
                </div>
                <LabPill>{formatDuration(service.durationMinutes)}</LabPill>
              </div>
              <Button
                type="button"
                variant="ghost"
                className="mt-4 h-auto justify-start gap-1.5 rounded-none bg-transparent p-0 text-xs font-medium text-[var(--kt-accent)] hover:bg-transparent"
                onClick={() => {
                  setServiceId(service.id);
                  setSlotStart(null);
                  openNewBooking();
                }}
              >
                <Plus className="size-3.5" />
                Book this service
              </Button>
            </div>
          ))}
        </div>

        {campaignBookingCount > 0 ? (
          <section className="lab-card" aria-label="Simulated campaign bookings">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">
                  Simulated campaign bookings
                </p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  {campaignBookingCount}{" "}
                  {campaignBookingCount === 1 ? "booking" : "bookings"}
                </p>
              </div>
              <LabPill tone="info">{campaignBookingCount}</LabPill>
            </div>
          </section>
        ) : null}

        <LabTableSurface
          footer={`${filtered.length} ${filtered.length === 1 ? "booking" : "bookings"}`}
        >
          {filtered.length ? (
            <div className="lab-data-table-wrap">
              <Table className="lab-data-table">
                <TableHeader>
                  <TableRow>
                    <TableHead>Client</TableHead>
                    <TableHead>Service</TableHead>
                    <TableHead>When</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Calendar</TableHead>
                    <TableHead aria-label="Open" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((row) => {
                    const sourceText = row.linked
                      ? [
                          ...new Set(
                            [row.linked.sourceTitle, row.linked.campaignName].filter(
                              Boolean,
                            ) as string[],
                          ),
                        ].join(" · ")
                      : "";
                    return (
                      <TableRow
                        key={row.key}
                        className="is-clickable"
                        onClick={() => openBookingRow(row)}
                      >
                        <TableCell>
                          <Button
                            type="button"
                            variant="ghost"
                            className="lab-cell-title h-auto justify-start whitespace-normal rounded-none bg-transparent p-0 text-[13px] leading-[20px] font-medium hover:bg-transparent"
                            onClick={(event) => {
                              event.stopPropagation();
                              openBookingRow(row);
                            }}
                          >
                            {row.customerName}
                          </Button>
                          <div className="lab-secondary">{row.phone}</div>
                        </TableCell>
                        <TableCell>
                          {row.serviceName}
                          {sourceText ? (
                            <div className="lab-secondary">{sourceText}</div>
                          ) : null}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                          {formatWeekdayDateTime(row.scheduledStart)}
                          {row.linked?.reference ? (
                            <div className="lab-secondary">
                              Ref {row.linked.reference}
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <LabPill tone={statusTone[row.status]}>
                            {statusLabel(row.status)}
                          </LabPill>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {row.booking ? (
                              <CalendarSyncBadge booking={row.booking} />
                            ) : null}
                            {row.linked ? (
                              <LabPill tone={reminderTone(row.linked.reminderState)}>
                                {rowReminderLabel(row.linked.reminderState)}
                              </LabPill>
                            ) : null}
                            {row.linked && marketingState.capacity <= 0 ? (
                              <LabPill tone="warning">No open slots</LabPill>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell className="lab-cell-actions text-muted-foreground">→</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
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
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>New booking</DialogTitle>
            <DialogDescription>
              {connectedConflictAccounts.length
                ? `Checking ${connectedConflictAccounts.map((account) => account.name).join(" and ")} for conflicts.`
                : "Connect a calendar to check availability before booking."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitBooking} className="space-y-4">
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
                <Select
                  value={serviceId}
                  onValueChange={(value) => {
                    setServiceId(value);
                    setSlotStart(null);
                  }}
                >
                  <SelectTrigger className="w-full" aria-label="Booking service">
                    <SelectValue />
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

            <div className="grid gap-4 sm:grid-cols-[200px_minmax(0,1fr)]">
              <div className="space-y-1.5">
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
                <p className="text-[11px] leading-4 text-muted-foreground">
                  {formatDateKey(date, { weekday: "long", day: "numeric", month: "long" })} ·{" "}
                  {settings.timezone}
                </p>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label>Available times</Label>
                  <span className="flex items-center gap-3 text-[10px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <span className="size-1.5 rounded-full bg-[var(--kt-accent)]" />
                      Free
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="size-1.5 rounded-full bg-[var(--kt-muted)] opacity-50" />
                      Busy
                    </span>
                  </span>
                </div>
                <div className="lab-slot-grid">
                  {slots.map((slot) => {
                    const disabled = !slot.available;
                    const active = slotStart === slot.start;
                    return (
                      <Button
                        key={slot.start}
                        type="button"
                        variant="ghost"
                        className="lab-slot h-auto w-full justify-center rounded-none font-normal hover:bg-transparent"
                        data-active={active}
                        data-busy={disabled}
                        disabled={disabled}
                        title={
                          disabled
                            ? slot.conflicts.map((conflict) => conflict.label).join(", ")
                            : `Select ${timeOf(slot.start)}`
                        }
                        onClick={() => setSlotStart(slot.start)}
                      >
                        {timeOf(slot.start)}
                      </Button>
                    );
                  })}
                </div>
                {!connectedConflictAccounts.length ? (
                  <p className="text-[11px] leading-4 text-[var(--kt-warning)]">
                    No calendar is connected for conflict checks.
                  </p>
                ) : null}
              </div>
            </div>

            {slotStart ? (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--lab-line)] bg-[var(--lab-control-bg)] px-3 py-2 text-xs">
                <Clock3 className="size-3.5 text-muted-foreground" />
                <span className="font-medium">
                  {formatDateKey(date, { weekday: "short", day: "numeric", month: "short" })} ·{" "}
                  {formatTimeRange(
                    slotStart,
                    slots.find((slot) => slot.start === slotStart)?.end ?? slotStart,
                  )}
                </span>
                <span className="text-muted-foreground">
                  {bookingCalendar
                    ? `Writes to ${bookingAccount?.name} · ${bookingCalendar.name}`
                    : "No calendar connected for writes"}
                </span>
              </div>
            ) : null}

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
              <Button type="submit" disabled={!slotStart}>
                <CalendarCheck className="size-4" />
                Schedule booking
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
              {selected
                ? `${selected.customerName} · ${selected.serviceName}. Availability is checked before the external event is updated.`
                : "Choose a new time."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="reschedule-date">Date</Label>
              <Input
                id="reschedule-date"
                type="date"
                value={rescheduleDate}
                onChange={(event) => {
                  setRescheduleDate(event.target.value);
                  setRescheduleSlot(null);
                }}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Available times</Label>
              <div className="lab-slot-grid">
                {rescheduleSlots.map((slot) => {
                  const disabled = !slot.available;
                  return (
                    <Button
                      key={slot.start}
                      type="button"
                      variant="ghost"
                      className="lab-slot h-auto w-full justify-center rounded-none font-normal hover:bg-transparent"
                      data-active={rescheduleSlot === slot.start}
                      data-busy={disabled}
                      disabled={disabled}
                      title={
                        disabled
                          ? slot.conflicts.map((conflict) => conflict.label).join(", ")
                          : `Select ${timeOf(slot.start)}`
                      }
                      onClick={() => setRescheduleSlot(slot.start)}
                    >
                      {timeOf(slot.start)}
                    </Button>
                  );
                })}
              </div>
            </div>
            {rescheduleSlot ? (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--lab-line)] bg-[var(--lab-control-bg)] px-3 py-2 text-xs">
                <Clock3 className="size-3.5 text-muted-foreground" />
                <span className="font-medium">
                  {formatDateKey(rescheduleDate, {
                    weekday: "short",
                    day: "numeric",
                    month: "short",
                  })}{" "}
                  · {timeOf(rescheduleSlot)}
                </span>
              </div>
            ) : null}
            <DialogFooter>
              <Button variant="outline" onClick={() => setRescheduleOpen(false)}>
                Cancel
              </Button>
              <Button
                disabled={!rescheduleSlot}
                onClick={() => {
                  if (!selected || !rescheduleSlot) return;
                  rescheduleBooking(selected.id, rescheduleSlot);
                  setRescheduleOpen(false);
                  toast.success(
                    selected.sync.accountId
                      ? "Booking rescheduled and calendar event updated."
                      : "Booking rescheduled.",
                  );
                }}
              >
                Update booking
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      <LabDetailSheet
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setSelectedId(null);
        }}
        title={selected?.customerName ?? "Booking"}
        description={selected ? selected.serviceName : undefined}
        footer={
          selected && ["SCHEDULED", "CONFIRMED"].includes(selected.status) ? (
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => setAgentOpen(true)}
              >
                <Sparkles className="size-4" />
                Check with agent
              </Button>
              <Button
                variant="ghost"
                className="text-destructive"
                onClick={async () => {
                  const confirmed = await confirm({
                    title: "Cancel booking?",
                    description:
                      "The booking will be cancelled and the linked calendar event removed.",
                    confirmLabel: "Cancel booking",
                    variant: "destructive",
                  });
                  if (!confirmed) return;
                  cancelBooking(selected.id);
                  toast.success(
                    selected.sync.accountId
                      ? "Booking cancelled and external event removed."
                      : "Booking cancelled.",
                  );
                }}
              >
                <X className="size-4" />
                Cancel
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  setRescheduleDate(dateKeyOf(selected.scheduledStart));
                  setRescheduleSlot(null);
                  setRescheduleOpen(true);
                }}
              >
                <CalendarDays className="size-4" />
                Reschedule
              </Button>
              {selected.status === "SCHEDULED" ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    setBookingStatus(selected.id, "CONFIRMED");
                    toast.success("Booking confirmed.");
                  }}
                >
                  <Check className="size-4" />
                  Confirm
                </Button>
              ) : null}
              <Button
                onClick={() => {
                  setBookingStatus(selected.id, "COMPLETED");
                  toast.success("Booking completed.");
                }}
              >
                <Check className="size-4" />
                Mark complete
              </Button>
            </div>
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <LabPill tone={statusTone[selected.status]}>{statusLabel(selected.status)}</LabPill>
              <span className="text-xs text-muted-foreground">{selected.timezone}</span>
              <CalendarSyncBadge booking={selected} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="lab-calendar-source-label">When</p>
                <p className="mt-1 text-sm">{formatWeekdayDateTime(selected.scheduledStart)}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {formatDuration(selected.durationMinutes)}
                </p>
              </div>
              <div>
                <p className="lab-calendar-source-label">Phone</p>
                <p className="mt-1 text-sm">{selected.phone}</p>
              </div>
            </div>

            <div className="lab-calendar-sync">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-medium">Calendar sync</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {selectedSyncAccount
                      ? `${selectedSyncAccount.name}${selectedSyncCalendar ? ` · ${selectedSyncCalendar.name}` : ""}`
                      : "No calendar connected"}
                  </p>
                </div>
                <CalendarSyncBadge booking={selected} />
              </div>
              {selected.sync.error ? (
                <p className="mt-2 text-[11px] leading-5 text-[var(--kt-warning)]">
                  {selected.sync.error}
                </p>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-2">
                {selected.sync.htmlLink && selected.sync.state !== "external_missing" ? (
                  <Button variant="outline" size="sm" asChild>
                    <a href={selected.sync.htmlLink} target="_blank" rel="noreferrer">
                      <ArrowUpRight className="size-3.5" />
                      Open in calendar
                    </a>
                  </Button>
                ) : null}
                {selected.sync.state === "failed" || selected.sync.state === "external_missing" ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      retryBookingSync(selected.id);
                      toast.success("Calendar sync retried.");
                    }}
                  >
                    <RefreshCw className="size-3.5" />
                    {selected.sync.state === "external_missing" ? "Re-create event" : "Retry sync"}
                  </Button>
                ) : null}
              </div>
            </div>

            <div>
              <p className="lab-calendar-source-label">Notes</p>
              <p className="mt-1.5 text-sm leading-5 text-muted-foreground">
                {selected.notes || "No notes yet."}
              </p>
            </div>

            {selectedLinkedForCalendar ? (
              <div>
                <p className="lab-calendar-source-label">Campaign booking</p>
                <div className="mt-2">
                  <LinkedBookingDetails
                    linked={selectedLinkedForCalendar}
                    capacity={marketingState.capacity}
                    onReopen={() => reopenReminders(selectedLinkedForCalendar)}
                  />
                </div>
              </div>
            ) : null}

            <div>
              <p className="lab-calendar-source-label">Agent activity</p>
              <div className="mt-2">
                <LinkedAgentRuns sourceKind="booking" sourceId={selected.id} />
              </div>
            </div>
          </div>
        ) : null}
      </LabDetailSheet>

      <LabDetailSheet
        open={Boolean(selectedOutcomeBooking)}
        onOpenChange={(open) => {
          if (!open) setSelectedOutcomeId(null);
        }}
        title={selectedOutcomeBooking?.contactName ?? "Booking"}
        description={
          selectedOutcomeBooking
            ? `Campaign booking · Ref ${selectedOutcomeBooking.reference || "—"}`
            : undefined
        }
      >
        {selectedOutcomeBooking ? (
          <LinkedBookingDetails
            linked={selectedOutcomeBooking}
            capacity={marketingState.capacity}
            onReopen={() => reopenReminders(selectedOutcomeBooking)}
          />
        ) : null}
      </LabDetailSheet>

      <BookingAgentDialog
        open={agentOpen}
        onOpenChange={setAgentOpen}
        context={
          selected
            ? {
                bookingId: selected.id,
                contactName: selected.customerName,
                serviceName: selected.serviceName,
                eventKey: selected.id,
              }
            : {
                contactName: growthContacts[0]?.name,
                serviceName: activeServices[0]?.name,
                eventKey: "bookings-page",
              }
        }
      />
    </LabPageLayout>
  );
}
