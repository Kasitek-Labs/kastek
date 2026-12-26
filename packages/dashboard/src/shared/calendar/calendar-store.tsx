import * as React from "react";
import { toast } from "sonner";

import { availabilitySlots } from "./availability";
import {
  seedAvailability,
  seedCalendarAccounts,
  seedCalendarBookings,
  seedCalendarEvents,
} from "./calendar-seed";
import { addMinutesToIso, dateKeyOf, endIso } from "./calendar-utils";
import { downloadIcs } from "./ics";
import { useMarketingStore } from "../marketing/marketing-store";
import type {
  AvailabilitySettings,
  AvailabilitySlot,
  BookingCalendarSync,
  BookingSyncState,
  CalendarAccount,
  CalendarAccess,
  CalendarAccountStatus,
  CalendarBooking,
  CalendarEvent,
  CalendarEventSource,
  CalendarProvider,
  CalendarState,
  NewBookingInput,
  NewBookingResult,
  PostCalendarLink,
} from "./types";

type CalendarStoreValue = {
  state: CalendarState;
  accounts: CalendarAccount[];
  bookings: CalendarBooking[];
  events: CalendarEvent[];
  settings: AvailabilitySettings;
  postLinks: Record<string, PostCalendarLink>;
  failNextSync: boolean;
  createBooking: (input: NewBookingInput) => NewBookingResult;
  rescheduleBooking: (id: string, start: string) => void;
  cancelBooking: (id: string) => void;
  setBookingStatus: (id: string, status: CalendarBooking["status"]) => void;
  retryBookingSync: (id: string) => void;
  getSlots: (dateKey: string, durationMinutes: number) => AvailabilitySlot[];
  connectProvider: (provider: CalendarProvider) => void;
  disconnectAccount: (id: string) => void;
  reconnectAccount: (id: string) => void;
  setAccountAccess: (id: string, access: CalendarAccess) => void;
  setBookingCalendar: (accountId: string, calendarId: string) => void;
  toggleConflictCalendar: (accountId: string, calendarId: string) => void;
  updateSettings: (patch: Partial<AvailabilitySettings>) => void;
  addPostToCalendar: (post: {
    id: string;
    title: string;
    start: string;
    end: string;
    description?: string;
  }) => PostCalendarLink | null;
  exportIcs: () => void;
  simulateExternalMove: () => string | null;
  simulateExternalDelete: () => string | null;
  simulateAccountIssue: (provider: CalendarProvider) => string | null;
  toggleNextSyncFailure: () => boolean;
  reset: () => void;
};

const CalendarStoreContext = React.createContext<CalendarStoreValue | null>(null);

function initialState(): CalendarState {
  return {
    accounts: seedCalendarAccounts.map((account) => ({
      ...account,
      calendars: [...account.calendars],
      conflictCalendarIds: [...account.conflictCalendarIds],
    })),
    events: seedCalendarEvents.map((event) => ({ ...event })),
    bookings: seedCalendarBookings.map((booking) => ({
      ...booking,
      sync: { ...booking.sync },
    })),
    settings: { ...seedAvailability },
    postLinks: {},
    failNextSync: false,
  };
}

const CALENDAR_STORAGE_PREFIX = "kasitek-lab:calendar:v1:";
const calendarProviders: CalendarProvider[] = ["google", "microsoft", "apple", "ics"];
const calendarAccountStatuses: CalendarAccountStatus[] = [
  "connected",
  "needs_attention",
  "disconnected",
];
const calendarBookingStatuses = [
  "SCHEDULED",
  "CONFIRMED",
  "COMPLETED",
  "CANCELLED",
  "NO_SHOW",
] as const;
const bookingSyncStates: BookingSyncState[] = [
  "synced",
  "pending",
  "failed",
  "external_missing",
  "not_connected",
  "cancelled",
];
const calendarEventSources: CalendarEventSource[] = [
  "google",
  "microsoft",
  "apple",
  "ics",
  "booking",
  "content",
];

function calendarStorageKey(scopeKey: string) {
  return `${CALENDAR_STORAGE_PREFIX}${scopeKey}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeCalendarState(raw: unknown): CalendarState | null {
  if (!isRecord(raw)) return null;
  if (
    !["accounts", "events", "bookings", "settings", "postLinks", "failNextSync"].some(
      (key) => key in raw,
    )
  ) {
    return null;
  }
  const base = initialState();

  let accounts = base.accounts;
  if (Array.isArray(raw.accounts)) {
    const normalized: CalendarAccount[] = [];
    for (const item of raw.accounts) {
      if (!isRecord(item) || typeof item.id !== "string" || !item.id) continue;
      const seedById = base.accounts.find((account) => account.id === item.id);
      const provider = calendarProviders.includes(item.provider as CalendarProvider)
        ? (item.provider as CalendarProvider)
        : (seedById?.provider ?? "google");
      const seedAccount =
        seedById ?? base.accounts.find((account) => account.provider === provider);
      const calendars = Array.isArray(item.calendars)
        ? item.calendars
            .filter(isRecord)
            .flatMap((calendar) => {
              if (typeof calendar.id !== "string" || !calendar.id) return [];
              return [
                {
                  id: calendar.id,
                  name:
                    typeof calendar.name === "string"
                      ? calendar.name
                      : (seedAccount?.calendars.find((row) => row.id === calendar.id)?.name ??
                        "Calendar"),
                  color:
                    typeof calendar.color === "string"
                      ? calendar.color
                      : (seedAccount?.calendars.find((row) => row.id === calendar.id)?.color ??
                        "#4c8df6"),
                  writable:
                    typeof calendar.writable === "boolean"
                      ? calendar.writable
                      : Boolean(seedAccount?.calendars.find((row) => row.id === calendar.id)?.writable),
                  ...(calendar.primary === true ? { primary: true } : {}),
                },
              ];
            })
        : (seedAccount?.calendars ?? []);
      const status = calendarAccountStatuses.includes(item.status as CalendarAccountStatus)
        ? (item.status as CalendarAccountStatus)
        : (seedAccount?.status ?? "connected");
      const access: CalendarAccess =
        item.access === "details" || item.access === "busy"
          ? item.access
          : (seedAccount?.access ?? "busy");
      normalized.push({
        id: item.id,
        provider,
        name:
          typeof item.name === "string" ? item.name : (seedAccount?.name ?? provider),
        account:
          typeof item.account === "string" ? item.account : (seedAccount?.account ?? ""),
        status,
        access,
        calendars,
        bookingCalendarId:
          item.bookingCalendarId === null
            ? null
            : typeof item.bookingCalendarId === "string"
              ? item.bookingCalendarId
              : (seedAccount?.bookingCalendarId ?? null),
        conflictCalendarIds: Array.isArray(item.conflictCalendarIds)
          ? item.conflictCalendarIds.filter((id): id is string => typeof id === "string")
          : (seedAccount?.conflictCalendarIds ?? []),
        lastSyncedAt:
          typeof item.lastSyncedAt === "string" || item.lastSyncedAt === null
            ? item.lastSyncedAt
            : null,
        ...(typeof item.error === "string" ? { error: item.error } : {}),
      });
    }
    if (normalized.length) accounts = normalized;
  }

  let events = base.events;
  if (Array.isArray(raw.events)) {
    events = raw.events.filter(isRecord).flatMap((item) => {
      if (
        typeof item.id !== "string" ||
        !item.id ||
        typeof item.title !== "string" ||
        typeof item.start !== "string" ||
        typeof item.end !== "string"
      ) {
        return [];
      }
      const source = calendarEventSources.includes(item.source as CalendarEventSource)
        ? (item.source as CalendarEventSource)
        : "google";
      const event: CalendarEvent = {
        id: item.id,
        source,
        title: item.title,
        start: item.start,
        end: item.end,
        busy: typeof item.busy === "boolean" ? item.busy : false,
      };
      if (typeof item.private === "boolean") event.private = item.private;
      if (typeof item.accountId === "string") event.accountId = item.accountId;
      if (typeof item.calendarId === "string") event.calendarId = item.calendarId;
      if (typeof item.htmlLink === "string") event.htmlLink = item.htmlLink;
      if (typeof item.bookingId === "string") event.bookingId = item.bookingId;
      if (typeof item.postId === "string") event.postId = item.postId;
      return [event];
    });
  }

  let bookings = base.bookings;
  if (Array.isArray(raw.bookings)) {
    bookings = raw.bookings.filter(isRecord).flatMap((item) => {
      if (
        typeof item.id !== "string" ||
        !item.id ||
        typeof item.customerName !== "string" ||
        typeof item.scheduledStart !== "string" ||
        typeof item.scheduledEnd !== "string"
      ) {
        return [];
      }
      const status = (calendarBookingStatuses as readonly string[]).includes(
        item.status as string,
      )
        ? (item.status as CalendarBooking["status"])
        : "SCHEDULED";
      const rawSync = isRecord(item.sync) ? item.sync : {};
      const syncState = bookingSyncStates.includes(rawSync.state as BookingSyncState)
        ? (rawSync.state as BookingSyncState)
        : "not_connected";
      const booking: CalendarBooking = {
        id: item.id,
        serviceId: typeof item.serviceId === "string" ? item.serviceId : "",
        serviceName:
          typeof item.serviceName === "string" ? item.serviceName : "Appointment",
        durationMinutes:
          typeof item.durationMinutes === "number" &&
          Number.isFinite(item.durationMinutes) &&
          item.durationMinutes > 0
            ? item.durationMinutes
            : 30,
        customerName: item.customerName,
        phone: typeof item.phone === "string" ? item.phone : "",
        scheduledStart: item.scheduledStart,
        scheduledEnd: item.scheduledEnd,
        timezone:
          typeof item.timezone === "string" ? item.timezone : seedAvailability.timezone,
        status,
        notes: typeof item.notes === "string" ? item.notes : "",
        sync: {
          state: syncState,
          accountId: typeof rawSync.accountId === "string" ? rawSync.accountId : null,
          calendarId:
            typeof rawSync.calendarId === "string" ? rawSync.calendarId : null,
          externalEventId:
            typeof rawSync.externalEventId === "string"
              ? rawSync.externalEventId
              : null,
          ...(typeof rawSync.htmlLink === "string" ? { htmlLink: rawSync.htmlLink } : {}),
          lastSyncedAt:
            typeof rawSync.lastSyncedAt === "string" || rawSync.lastSyncedAt === null
              ? rawSync.lastSyncedAt
              : null,
          ...(rawSync.lastChange === "moved" || rawSync.lastChange === "deleted"
            ? { lastChange: rawSync.lastChange }
            : {}),
          ...(typeof rawSync.error === "string" ? { error: rawSync.error } : {}),
        },
      };
      return [booking];
    });
  }

  let settings = base.settings;
  if (isRecord(raw.settings)) {
    settings = {
      startTime:
        typeof raw.settings.startTime === "string"
          ? raw.settings.startTime
          : base.settings.startTime,
      endTime:
        typeof raw.settings.endTime === "string"
          ? raw.settings.endTime
          : base.settings.endTime,
      slotMinutes:
        typeof raw.settings.slotMinutes === "number" &&
        Number.isFinite(raw.settings.slotMinutes)
          ? raw.settings.slotMinutes
          : base.settings.slotMinutes,
      bufferMinutes:
        typeof raw.settings.bufferMinutes === "number" &&
        Number.isFinite(raw.settings.bufferMinutes)
          ? raw.settings.bufferMinutes
          : base.settings.bufferMinutes,
      timezone:
        typeof raw.settings.timezone === "string"
          ? raw.settings.timezone
          : base.settings.timezone,
    };
  }

  const postLinks: Record<string, PostCalendarLink> = {};
  if (isRecord(raw.postLinks)) {
    for (const [id, link] of Object.entries(raw.postLinks)) {
      if (
        !isRecord(link) ||
        typeof link.accountId !== "string" ||
        typeof link.calendarId !== "string" ||
        typeof link.calendarLabel !== "string" ||
        typeof link.eventId !== "string"
      ) {
        continue;
      }
      postLinks[id] = {
        accountId: link.accountId,
        calendarId: link.calendarId,
        calendarLabel: link.calendarLabel,
        eventId: link.eventId,
        ...(typeof link.htmlLink === "string" ? { htmlLink: link.htmlLink } : {}),
      };
    }
  }

  return {
    accounts,
    events,
    bookings,
    settings,
    postLinks,
    failNextSync:
      typeof raw.failNextSync === "boolean" ? raw.failNextSync : false,
  };
}

function readCalendarState(scopeKey: string): {
  state: CalendarState;
  problem: "corrupt" | "storage" | null;
} {
  const key = calendarStorageKey(scopeKey);
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(key);
  } catch {
    return { state: initialState(), problem: "storage" };
  }
  if (raw === null) return { state: initialState(), problem: null };
  try {
    const parsed: unknown = JSON.parse(raw);
    const state = normalizeCalendarState(parsed);
    if (!state) return { state: initialState(), problem: "corrupt" };
    return { state, problem: null };
  } catch {
    return { state: initialState(), problem: "corrupt" };
  }
}

function writeCalendarState(scopeKey: string, state: CalendarState) {
  try {
    localStorage.setItem(calendarStorageKey(scopeKey), JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

function clearCalendarState(scopeKey: string) {
  try {
    localStorage.removeItem(calendarStorageKey(scopeKey));
  } catch {
    // Ignore storage failures; the reset still applies in memory.
  }
}

function providerDefaults(provider: CalendarProvider): CalendarAccount {
  const id = `cal_${provider}`;
  if (provider === "google") {
    return {
      id,
      provider,
      name: "Google Calendar",
      account: "enoch@labsorg.co.za",
      status: "connected",
      access: "details",
      calendars: [
        { id: "g_work", name: "Work", color: "#4c8df6", writable: true, primary: true },
        { id: "g_bookings", name: "Bookings", color: "#1a73e8", writable: true },
        { id: "g_content", name: "Content", color: "#34a853", writable: true },
        { id: "g_personal", name: "Personal", color: "#34a853", writable: false },
      ],
      bookingCalendarId: "g_bookings",
      conflictCalendarIds: ["g_work", "g_bookings", "g_personal"],
      lastSyncedAt: new Date().toISOString(),
    };
  }
  if (provider === "microsoft") {
    return {
      id,
      provider,
      name: "Microsoft 365",
      account: "enoch@labsorg.co.za",
      status: "connected",
      access: "busy",
      calendars: [
        { id: "m_work", name: "Work", color: "#8b5cf6", writable: true, primary: true },
        { id: "m_calendar", name: "Calendar", color: "#6366f1", writable: true },
      ],
      bookingCalendarId: null,
      conflictCalendarIds: ["m_work"],
      lastSyncedAt: new Date().toISOString(),
    };
  }
  if (provider === "apple") {
    return {
      id,
      provider,
      name: "iCloud Calendar",
      account: "enoch@icloud.com",
      status: "connected",
      access: "busy",
      calendars: [
        { id: "a_personal", name: "Personal", color: "#94a3b8", writable: true, primary: true },
      ],
      bookingCalendarId: null,
      conflictCalendarIds: ["a_personal"],
      lastSyncedAt: new Date().toISOString(),
    };
  }
  return {
    id,
    provider,
    name: "ICS feed",
    account: "content-feed.ics",
    status: "connected",
    access: "busy",
    calendars: [{ id: "ics_main", name: "Subscribed feed", color: "#0891b2", writable: false }],
    bookingCalendarId: null,
    conflictCalendarIds: [],
    lastSyncedAt: new Date().toISOString(),
  };
}

function providerEventLink(account: CalendarAccount, eventId: string) {
  return account.provider === "microsoft"
    ? `https://outlook.office.com/calendar/item/${eventId}`
    : `https://calendar.google.com/calendar/event?eid=${eventId}`;
}

export function CalendarStoreProvider({ children }: { children: React.ReactNode }) {
  const { scopeKey } = useMarketingStore();
  const [initial] = React.useState(() => readCalendarState(scopeKey));
  const [state, setState] = React.useState<CalendarState>(initial.state);
  const stateRef = React.useRef(state);
  stateRef.current = state;
  const scopeRef = React.useRef(scopeKey);
  const saveFailedRef = React.useRef(false);
  const initialProblemShownRef = React.useRef(false);

  React.useEffect(() => {
    if (initial.problem === "corrupt" && !initialProblemShownRef.current) {
      initialProblemShownRef.current = true;
      toast.warning("Calendar data couldn't be read. Showing defaults.");
    }
  }, [initial.problem]);

  React.useEffect(() => {
    if (scopeRef.current === scopeKey) return;
    scopeRef.current = scopeKey;
    saveFailedRef.current = false;
    const next = readCalendarState(scopeKey);
    stateRef.current = next.state;
    setState(next.state);
    if (next.problem === "corrupt") {
      toast.warning("Calendar data couldn't be read. Showing defaults.");
    }
  }, [scopeKey]);

  const update = React.useCallback(
    (updater: (current: CalendarState) => CalendarState) => {
      const next = updater(stateRef.current);
      stateRef.current = next;
      setState(next);
      if (!writeCalendarState(scopeKey, next) && !saveFailedRef.current) {
        saveFailedRef.current = true;
        toast.error("Calendar changes could not be saved locally.");
      }
    },
    [scopeKey],
  );

  const createBooking = React.useCallback(
    (input: NewBookingInput): NewBookingResult => {
      const current = stateRef.current;
      const account = current.accounts.find(
        (item) => item.status === "connected" && item.bookingCalendarId,
      );
      const calendar = account?.calendars.find((item) => item.id === account.bookingCalendarId);
      const shouldFail = current.failNextSync;
      const sync: BookingCalendarSync = account
        ? shouldFail
          ? {
              state: "failed",
              accountId: account.id,
              calendarId: account.bookingCalendarId,
              externalEventId: null,
              lastSyncedAt: null,
              error: "Google Calendar rejected the write (simulated).",
            }
          : {
              state: "synced",
              accountId: account.id,
              calendarId: account.bookingCalendarId,
              externalEventId: `ext_${Date.now()}`,
              htmlLink: providerEventLink(account, `ext_${Date.now()}`),
              lastSyncedAt: new Date().toISOString(),
            }
        : {
            state: "not_connected",
            accountId: null,
            calendarId: null,
            externalEventId: null,
            lastSyncedAt: null,
          };

      const booking: CalendarBooking = {
        id: `booking_${Date.now()}`,
        serviceId: input.serviceId,
        serviceName: input.serviceName,
        durationMinutes: input.durationMinutes,
        customerName: input.customerName,
        phone: input.phone,
        scheduledStart: input.scheduledStart,
        scheduledEnd: endIso(input.scheduledStart, input.durationMinutes),
        timezone: current.settings.timezone,
        status: "SCHEDULED",
        notes: input.notes,
        sync,
      };

      update((currentState) => ({
        ...currentState,
        failNextSync: false,
        bookings: [booking, ...currentState.bookings],
      }));

      return {
        booking,
        syncState: sync.state,
        calendarLabel: account && calendar ? `${account.name} · ${calendar.name}` : null,
      };
    },
    [update],
  );

  const rescheduleBooking = React.useCallback(
    (id: string, start: string) => {
      update((current) => ({
        ...current,
        bookings: current.bookings.map((booking) =>
          booking.id === id
            ? {
                ...booking,
                scheduledStart: start,
                scheduledEnd: endIso(start, booking.durationMinutes),
                sync: {
                  ...booking.sync,
                  state: booking.sync.accountId ? "synced" : "not_connected",
                  lastSyncedAt: booking.sync.accountId ? new Date().toISOString() : null,
                  lastChange: null,
                  error: undefined,
                },
              }
            : booking,
        ),
      }));
    },
    [update],
  );

  const cancelBooking = React.useCallback(
    (id: string) => {
      update((current) => ({
        ...current,
        bookings: current.bookings.map((booking) =>
          booking.id === id
            ? {
                ...booking,
                status: "CANCELLED",
                sync: {
                  ...booking.sync,
                  state: "cancelled",
                  lastSyncedAt: new Date().toISOString(),
                  lastChange: null,
                  error: undefined,
                },
              }
            : booking,
        ),
      }));
    },
    [update],
  );

  const setBookingStatus = React.useCallback(
    (id: string, status: CalendarBooking["status"]) => {
      update((current) => ({
        ...current,
        bookings: current.bookings.map((booking) =>
          booking.id === id ? { ...booking, status } : booking,
        ),
      }));
    },
    [update],
  );

  const retryBookingSync = React.useCallback(
    (id: string) => {
      update((current) => ({
        ...current,
        failNextSync: false,
        bookings: current.bookings.map((booking) => {
          if (booking.id !== id) return booking;
          const account = current.accounts.find((item) => item.id === booking.sync.accountId);
          const calendar = account?.calendars.find((item) => item.id === booking.sync.calendarId);
          if (!account || !calendar) {
            return {
              ...booking,
              sync: {
                ...booking.sync,
                state: "not_connected",
                error: "Connect a calendar to sync this booking.",
              },
            };
          }
          const recreated = booking.sync.state === "external_missing";
          return {
            ...booking,
            sync: {
              ...booking.sync,
              state: "synced",
              externalEventId: recreated
                ? `ext_${Date.now()}`
                : (booking.sync.externalEventId ?? `ext_${Date.now()}`),
              htmlLink: recreated
                ? `https://calendar.google.com/calendar/event?eid=${Date.now()}`
                : (booking.sync.htmlLink ??
                  `https://calendar.google.com/calendar/event?eid=${Date.now()}`),
              lastSyncedAt: new Date().toISOString(),
              lastChange: null,
              error: undefined,
            },
          };
        }),
      }));
    },
    [update],
  );

  const getSlots = React.useCallback(
    (dateKey: string, durationMinutes: number) =>
      availabilitySlots(state, dateKey, durationMinutes),
    [state],
  );

  const connectProvider = React.useCallback(
    (provider: CalendarProvider) => {
      update((current) => {
        const existing = current.accounts.find((item) => item.provider === provider);
        if (existing) {
          const defaults = providerDefaults(provider);
          const bookingCalendarId = existing.bookingCalendarId ?? defaults.bookingCalendarId;
          return {
            ...current,
            accounts: current.accounts.map((item) =>
              item.id === existing.id
                ? {
                    ...item,
                    account: item.account || defaults.account,
                    status: "connected",
                    calendars: item.calendars.length ? item.calendars : defaults.calendars,
                    conflictCalendarIds: item.conflictCalendarIds.length
                      ? item.conflictCalendarIds
                      : defaults.conflictCalendarIds,
                    bookingCalendarId,
                    error: undefined,
                    lastSyncedAt: new Date().toISOString(),
                  }
                : bookingCalendarId
                  ? { ...item, bookingCalendarId: null }
                  : item,
            ),
          };
        }
        const defaults = providerDefaults(provider);
        return {
          ...current,
          accounts: [
            ...current.accounts.map((account) =>
              defaults.bookingCalendarId ? { ...account, bookingCalendarId: null } : account,
            ),
            defaults,
          ],
        };
      });
    },
    [update],
  );

  const disconnectAccount = React.useCallback(
    (id: string) => {
      update((current) => ({
        ...current,
        accounts: current.accounts.map((account) =>
          account.id === id ? { ...account, status: "disconnected", error: undefined } : account,
        ),
        bookings: current.bookings.map((booking) =>
          booking.sync.accountId === id
            ? {
                ...booking,
                sync: { ...booking.sync, state: "not_connected" },
              }
            : booking,
        ),
      }));
    },
    [update],
  );

  const reconnectAccount = React.useCallback(
    (id: string) => {
      update((current) => ({
        ...current,
        accounts: current.accounts.map((account) =>
          account.id === id
            ? {
                ...account,
                status: "connected",
                error: undefined,
                lastSyncedAt: new Date().toISOString(),
              }
            : account,
        ),
      }));
    },
    [update],
  );

  const setAccountAccess = React.useCallback(
    (id: string, access: CalendarAccess) => {
      update((current) => ({
        ...current,
        accounts: current.accounts.map((account) =>
          account.id === id ? { ...account, access } : account,
        ),
      }));
    },
    [update],
  );

  const setBookingCalendar = React.useCallback(
    (accountId: string, calendarId: string) => {
      update((current) => ({
        ...current,
        accounts: current.accounts.map((account) =>
          account.id === accountId
            ? { ...account, bookingCalendarId: calendarId }
            : { ...account, bookingCalendarId: null },
        ),
      }));
    },
    [update],
  );

  const toggleConflictCalendar = React.useCallback(
    (accountId: string, calendarId: string) => {
      update((current) => ({
        ...current,
        accounts: current.accounts.map((account) => {
          if (account.id !== accountId) return account;
          const active = account.conflictCalendarIds.includes(calendarId);
          return {
            ...account,
            conflictCalendarIds: active
              ? account.conflictCalendarIds.filter((id) => id !== calendarId)
              : [...account.conflictCalendarIds, calendarId],
          };
        }),
      }));
    },
    [update],
  );

  const updateSettings = React.useCallback(
    (patch: Partial<AvailabilitySettings>) => {
      update((current) => ({
        ...current,
        settings: { ...current.settings, ...patch },
      }));
    },
    [update],
  );

  const addPostToCalendar = React.useCallback(
    (post: { id: string; title: string; start: string; end: string; description?: string }) => {
      const current = stateRef.current;
      const account = current.accounts.find(
        (item) => item.status === "connected" && item.provider === "google",
      );
      const calendar =
        account?.calendars.find((item) => item.id === "g_content") ??
        account?.calendars.find((item) => item.writable);
      if (!account || !calendar) return null;
      const link: PostCalendarLink = {
        accountId: account.id,
        calendarId: calendar.id,
        calendarLabel: `${account.name} · ${calendar.name}`,
        eventId: `content_${post.id}`,
        htmlLink: `https://calendar.google.com/calendar/event?eid=content_${post.id}`,
      };
      update((currentState) => ({
        ...currentState,
        postLinks: { ...currentState.postLinks, [post.id]: link },
      }));
      return link;
    },
    [update],
  );

  const exportIcs = React.useCallback(() => {
    const current = stateRef.current;
    const items = current.bookings
      .filter((booking) => booking.status === "SCHEDULED" || booking.status === "CONFIRMED")
      .map((booking) => ({
        id: booking.id,
        title: `${booking.customerName} · ${booking.serviceName}`,
        description: booking.notes,
        start: booking.scheduledStart,
        end: booking.scheduledEnd,
        location: "Ripple booking",
      }));
    downloadIcs(items, "growth-bookings.ics");
    toast.success("Calendar exported.");
  }, []);

  const simulateExternalMove = React.useCallback(() => {
    const current = stateRef.current;
    const booking = current.bookings.find(
      (item) => item.sync.state === "synced" && item.sync.accountId,
    );
    if (!booking) return null;
    const start = addMinutesToIso(booking.scheduledStart, 60);
    update((currentState) => ({
      ...currentState,
      bookings: currentState.bookings.map((item) =>
        item.id === booking.id
          ? {
              ...item,
              scheduledStart: start,
              scheduledEnd: endIso(start, item.durationMinutes),
              sync: {
                ...item.sync,
                lastSyncedAt: new Date().toISOString(),
                lastChange: "moved",
              },
            }
          : item,
      ),
    }));
    return booking.customerName;
  }, [update]);

  const simulateExternalDelete = React.useCallback(() => {
    const current = stateRef.current;
    const booking = current.bookings.find(
      (item) => item.sync.state === "synced" && item.sync.accountId,
    );
    if (!booking) return null;
    update((currentState) => ({
      ...currentState,
      bookings: currentState.bookings.map((item) =>
        item.id === booking.id
          ? {
              ...item,
              sync: {
                ...item.sync,
                state: "external_missing",
                externalEventId: null,
                lastChange: "deleted",
                error: "The event was removed in Google Calendar.",
              },
            }
          : item,
      ),
    }));
    return booking.customerName;
  }, [update]);

  const simulateAccountIssue = React.useCallback(
    (provider: CalendarProvider) => {
      update((current) => {
        const account = current.accounts.find((item) => item.provider === provider);
        if (!account) return current;
        return {
          ...current,
          accounts: current.accounts.map((item) =>
            item.id === account.id
              ? {
                  ...item,
                  status: "needs_attention",
                  error: "The provider token expired (simulated).",
                }
              : item,
          ),
        };
      });
      return provider;
    },
    [update],
  );

  const toggleNextSyncFailure = React.useCallback(() => {
    const next = !stateRef.current.failNextSync;
    update((current) => ({ ...current, failNextSync: next }));
    return next;
  }, [update]);

  const reset = React.useCallback(() => {
    const next = initialState();
    stateRef.current = next;
    setState(next);
    saveFailedRef.current = false;
    clearCalendarState(scopeKey);
    if (!writeCalendarState(scopeKey, next) && !saveFailedRef.current) {
      saveFailedRef.current = true;
      toast.error("Calendar changes could not be saved locally.");
    }
  }, [scopeKey]);

  const value = React.useMemo<CalendarStoreValue>(
    () => ({
      state,
      accounts: state.accounts,
      bookings: state.bookings,
      events: state.events,
      settings: state.settings,
      postLinks: state.postLinks,
      failNextSync: state.failNextSync,
      createBooking,
      rescheduleBooking,
      cancelBooking,
      setBookingStatus,
      retryBookingSync,
      getSlots,
      connectProvider,
      disconnectAccount,
      reconnectAccount,
      setAccountAccess,
      setBookingCalendar,
      toggleConflictCalendar,
      updateSettings,
      addPostToCalendar,
      exportIcs,
      simulateExternalMove,
      simulateExternalDelete,
      simulateAccountIssue,
      toggleNextSyncFailure,
      reset,
    }),
    [
      state,
      createBooking,
      rescheduleBooking,
      cancelBooking,
      setBookingStatus,
      retryBookingSync,
      getSlots,
      connectProvider,
      disconnectAccount,
      reconnectAccount,
      setAccountAccess,
      setBookingCalendar,
      toggleConflictCalendar,
      updateSettings,
      addPostToCalendar,
      exportIcs,
      simulateExternalMove,
      simulateExternalDelete,
      simulateAccountIssue,
      toggleNextSyncFailure,
      reset,
    ],
  );

  return <CalendarStoreContext.Provider value={value}>{children}</CalendarStoreContext.Provider>;
}

export function useCalendarStore() {
  const value = React.useContext(CalendarStoreContext);
  if (!value) throw new Error("useCalendarStore must be used inside CalendarStoreProvider");
  return value;
}
