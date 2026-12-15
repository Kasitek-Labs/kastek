import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { RefreshCw } from "lucide-react";
import { apiUrl } from "@/lib/server-api";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { BookingsScreen, type BookingFormValues, type BookingServiceFormValues, type SharedBooking } from "@kasitek-labs/ui/screens/bookings";
import "@kasitek-labs/ui/page.css";

type BookingService = {
  id: string;
  name: string;
  description: string | null;
  durationMinutes: number;
  active: boolean;
};

type Booking = {
  id: string;
  serviceId: string;
  serviceName: string;
  customerId: string | null;
  customerName: string | null;
  contactName: string;
  contactPhone: string | null;
  scheduledStart: string;
  scheduledEnd: string;
  timezone: string;
  status: "SCHEDULED" | "CONFIRMED" | "COMPLETED" | "CANCELLED" | "NO_SHOW";
  notes: string | null;
};

type ContactOption = {
  id: string;
  customerId: string | null;
  phone: string;
  fullName: string | null;
};

/**
 * Production bookings: real booking APIs preserved verbatim; rendering
 * delegates to the shared @kasitek-labs/ui BookingsScreen that the Demo
 * apps also use (mock adapter there, this real adapter here).
 */
export function BookingsPageClient() {
  const [services, setServices] = useState<BookingService[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [contacts, setContacts] = useState<ContactOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const activeServices = useMemo(() => services.filter((service) => service.active), [services]);
  const upcomingBookings = useMemo(
    () => bookings.filter((booking) => !["COMPLETED", "CANCELLED", "NO_SHOW"].includes(booking.status)),
    [bookings],
  );

  async function load() {
    setLoading(true);
    setError("");
    try {
      const [servicesResponse, bookingsResponse, contactsResponse] = await Promise.all([
        fetch(apiUrl("/api/bookings/services"), { credentials: "include", cache: "no-store" }),
        fetch(apiUrl("/api/bookings"), { credentials: "include", cache: "no-store" }),
        fetch(apiUrl("/api/whatsapp/contacts"), { credentials: "include", cache: "no-store" }),
      ]);
      const servicesPayload = (await servicesResponse.json()) as { services?: BookingService[]; error?: string };
      const bookingsPayload = (await bookingsResponse.json()) as { bookings?: Booking[]; error?: string };
      const contactsPayload = (await contactsResponse.json()) as { contacts?: ContactOption[]; error?: string };
      if (!servicesResponse.ok) throw new Error(servicesPayload.error || "Failed to load booking services");
      if (!bookingsResponse.ok) throw new Error(bookingsPayload.error || "Failed to load bookings");
      setServices(servicesPayload.services || []);
      setBookings(bookingsPayload.bookings || []);
      setContacts(contactsPayload.contacts || []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Failed to load bookings");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  async function createService(values: BookingServiceFormValues) {
    const response = await fetch(apiUrl("/api/bookings/services"), {
      method: "POST", credentials: "include", headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: values.name, description: values.description, durationMinutes: values.durationMinutes }),
    });
    const payload = (await response.json()) as { service?: BookingService; error?: string };
    if (!response.ok || !payload.service) throw new Error(payload.error || "Failed to create service");
    setServices((current) => [...current, payload.service!].sort((a, b) => a.name.localeCompare(b.name)));
    toast.success("Service created");
  }

  async function createBooking(values: BookingFormValues) {
    const selectedContact = contacts.find((contact) => contact.id === values.contactId);
    const response = await fetch(apiUrl("/api/bookings"), {
      method: "POST", credentials: "include", headers: { "content-type": "application/json" },
      body: JSON.stringify({
        serviceId: values.serviceId,
        customerId: selectedContact?.customerId || undefined,
        contactName: values.contactName,
        contactPhone: values.phone,
        scheduledStart: new Date(values.scheduledStart).toISOString(),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Africa/Johannesburg",
        notes: values.notes,
      }),
    });
    const payload = (await response.json()) as { booking?: Booking; error?: string };
    if (!response.ok || !payload.booking) throw new Error(payload.error || "Failed to create booking");
    setBookings((current) => [...current, payload.booking!].sort((a, b) => a.scheduledStart.localeCompare(b.scheduledStart)));
    toast.success("Booking scheduled");
  }

  async function setStatus(booking: Booking, status: Booking["status"]) {
    setError("");
    try {
      const response = await fetch(apiUrl(`/api/bookings/${booking.id}`), {
        method: "PATCH", credentials: "include", headers: { "content-type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const payload = (await response.json()) as { booking?: Booking; error?: string };
      if (!response.ok || !payload.booking) throw new Error(payload.error || "Failed to update booking");
      setBookings((current) => current.map((item) => item.id === booking.id ? payload.booking! : item));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Failed to update booking");
    }
  }

  const sharedBookings: SharedBooking[] = bookings.map((booking) => ({
    id: booking.id,
    customerName: booking.contactName || booking.customerName || "—",
    phone: booking.contactPhone || "",
    serviceName: booking.serviceName,
    durationMinutes: services.find((s) => s.id === booking.serviceId)?.durationMinutes ?? 30,
    scheduledStart: booking.scheduledStart,
    status: booking.status,
    notes: booking.notes || "",
    timezone: booking.timezone,
  }));

  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    const bookingId = searchParams.get("booking");
    if (!bookingId) return;
    setSelectedId(bookingId);
    const next = new URLSearchParams(searchParams);
    next.delete("booking");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  return (
    <div className="px-4 py-6 lg:px-6">
      <div className="mx-auto max-w-[1440px] space-y-4">
        {error ? <div className="rounded-lg border border-destructive/30 bg-status-danger-soft px-4 py-3 text-sm text-destructive">{error}</div> : null}
        <BookingsScreen
          services={services.map((s) => ({ id: s.id, name: s.name, description: s.description ?? "", durationMinutes: s.durationMinutes, active: s.active }))}
          bookings={sharedBookings}
          contacts={contacts.map((c) => ({ id: c.id, name: c.fullName || c.phone, phone: c.phone }))}
          stats={[
            { label: "Upcoming", value: loading ? "–" : upcomingBookings.length, hint: "Appointments still needing an outcome" },
            { label: "Confirmed", value: loading ? "–" : bookings.filter((b) => b.status === "CONFIRMED").length, hint: "Ready to deliver" },
            { label: "Completed", value: loading ? "–" : bookings.filter((b) => b.status === "COMPLETED").length, hint: "Recorded service outcomes" },
            { label: "No shows", value: loading ? "–" : bookings.filter((b) => b.status === "NO_SHOW").length, hint: "Contacts to re-engage" },
          ]}
          calendarHref="/calendar"
          onCreateBooking={createBooking}
          onCreateService={createService}
          onSetStatus={(shared, status) => {
            const original = bookings.find((b) => b.id === shared.id);
            if (original) void setStatus(original, status);
          }}
          selectedId={selectedId}
          onSelectBooking={(booking) => setSelectedId(booking?.id ?? null)}
          actionsExtra={
            <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
              <RefreshCw className="h-4 w-4" /> Refresh
            </Button>
          }
        />
      </div>
    </div>
  );
}
