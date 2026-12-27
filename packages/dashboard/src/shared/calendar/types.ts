export type CalendarProvider = "google" | "microsoft" | "apple" | "ics";

export type CalendarAccountStatus = "connected" | "needs_attention" | "disconnected";

export type CalendarAccess = "busy" | "details";

export type CalendarEventSource = "google" | "microsoft" | "apple" | "ics" | "booking" | "content";

export type BookingSyncState =
  "synced" | "pending" | "failed" | "external_missing" | "not_connected" | "cancelled";

export type CalendarBookingStatus =
  "SCHEDULED" | "CONFIRMED" | "COMPLETED" | "CANCELLED" | "NO_SHOW";

export type CalendarInfo = {
  id: string;
  name: string;
  color: string;
  writable: boolean;
  primary?: boolean;
};

export type CalendarAccount = {
  id: string;
  provider: CalendarProvider;
  name: string;
  account: string;
  status: CalendarAccountStatus;
  access: CalendarAccess;
  calendars: CalendarInfo[];
  bookingCalendarId: string | null;
  conflictCalendarIds: string[];
  lastSyncedAt: string | null;
  error?: string;
};

export type CalendarEvent = {
  id: string;
  source: CalendarEventSource;
  title: string;
  start: string;
  end: string;
  busy: boolean;
  private?: boolean;
  accountId?: string;
  calendarId?: string;
  htmlLink?: string;
  bookingId?: string;
  postId?: string;
};

export type BookingCalendarSync = {
  state: BookingSyncState;
  accountId: string | null;
  calendarId: string | null;
  externalEventId: string | null;
  htmlLink?: string;
  lastSyncedAt: string | null;
  lastChange?: "moved" | "deleted" | null;
  error?: string;
};

export type CalendarBooking = {
  id: string;
  serviceId: string;
  serviceName: string;
  durationMinutes: number;
  customerName: string;
  phone: string;
  scheduledStart: string;
  scheduledEnd: string;
  timezone: string;
  status: CalendarBookingStatus;
  notes: string;
  sync: BookingCalendarSync;
};

export type AvailabilitySettings = {
  startTime: string;
  endTime: string;
  slotMinutes: number;
  bufferMinutes: number;
  timezone: string;
};

export type CalendarConflict = {
  label: string;
  source: CalendarEventSource;
  start: string;
  end: string;
};

export type AvailabilitySlot = {
  start: string;
  end: string;
  available: boolean;
  checked: boolean;
  conflicts: CalendarConflict[];
};

export type NewBookingInput = {
  serviceId: string;
  serviceName: string;
  durationMinutes: number;
  customerName: string;
  phone: string;
  scheduledStart: string;
  notes: string;
};

export type NewBookingResult = {
  booking: CalendarBooking;
  syncState: BookingSyncState;
  calendarLabel: string | null;
};

export type PostCalendarLink = {
  accountId: string;
  calendarId: string;
  calendarLabel: string;
  eventId: string;
  htmlLink?: string;
};

export type CalendarState = {
  accounts: CalendarAccount[];
  events: CalendarEvent[];
  bookings: CalendarBooking[];
  settings: AvailabilitySettings;
  postLinks: Record<string, PostCalendarLink>;
  failNextSync: boolean;
};
