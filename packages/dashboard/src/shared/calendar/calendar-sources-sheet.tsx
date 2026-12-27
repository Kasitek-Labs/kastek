import * as React from "react";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@kasitek-labs/ui/sheet";

import { CalendarDays, Check, Download, Link2, RefreshCw, ShieldCheck } from "@/shared/icons";

import { LabPill } from "@/shared/components/lab-page";

import { useCalendarStore } from "./calendar-store";
import { relativeSyncLabel } from "./calendar-utils";
import { ProviderMark, providerMeta } from "./calendar-ui";
import type { CalendarProvider } from "./types";

const providerOrder: CalendarProvider[] = ["google", "microsoft", "apple", "ics"];

const timeOptions = ["07:00", "08:00", "09:00", "10:00", "16:00", "17:00", "18:00", "19:00"];

export function CalendarSourcesSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { confirm } = useConfirmationDialog();
  const {
    accounts,
    settings,
    connectProvider,
    disconnectAccount,
    reconnectAccount,
    setAccountAccess,
    setBookingCalendar,
    toggleConflictCalendar,
    updateSettings,
    exportIcs,
  } = useCalendarStore();
  const [icsUrl, setIcsUrl] = React.useState("https://calendar.example.com/growth.ics");

  const connected = accounts.filter((account) => account.status === "connected").length;
  const attention = accounts.filter((account) => account.status === "needs_attention").length;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-[min(560px,96vw)] gap-0 overflow-y-auto p-6 sm:max-w-[560px]"
      >
        <SheetHeader className="p-0">
          <SheetTitle>Calendars</SheetTitle>
          <SheetDescription>
            Availability checks and booking writes for this workspace.
          </SheetDescription>
        </SheetHeader>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <LabPill tone="success">{connected} connected</LabPill>
          {attention ? <LabPill tone="warning">{attention} need attention</LabPill> : null}
          <span className="ml-auto text-[11px] text-muted-foreground">{settings.timezone}</span>
        </div>

        <div className="mt-5 space-y-3">
          {providerOrder.map((provider) => {
            const account = accounts.find((item) => item.provider === provider);
            if (!account) return null;
            const meta = providerMeta[provider];
            const isConnected = account.status === "connected";
            const needsAttention = account.status === "needs_attention";
            const writableCalendars = account.calendars.filter((calendar) => calendar.writable);

            return (
              <section className="lab-calendar-source" key={provider}>
                <div className="lab-calendar-source-head">
                  <ProviderMark provider={provider} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{meta.label}</p>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {isConnected || needsAttention
                        ? account.account || "Connected account"
                        : provider === "ics"
                          ? "Subscribe to a read-only feed"
                          : "Not connected"}
                    </p>
                  </div>
                  <LabPill tone={isConnected ? "success" : needsAttention ? "warning" : "neutral"}>
                    {isConnected
                      ? "Connected"
                      : needsAttention
                        ? "Needs attention"
                        : "Not connected"}
                  </LabPill>
                </div>

                {needsAttention ? (
                  <div className="mt-3 rounded-lg border border-[var(--kt-warning)]/30 bg-[var(--kt-warning)]/8 p-3 text-xs leading-5">
                    <p>{account.error ?? "Reconnect this calendar to resume syncing."}</p>
                    <Button
                      size="sm"
                      variant="outline"
                      className="mt-2"
                      onClick={() => {
                        reconnectAccount(account.id);
                        toast.success(`${meta.label} reconnected.`);
                      }}
                    >
                      <RefreshCw className="size-3.5" />
                      Reconnect
                    </Button>
                  </div>
                ) : null}

                {isConnected ? (
                  <>
                    <div className="mt-4">
                      <p className="lab-calendar-source-label">Check for conflicts</p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {account.calendars.map((calendar) => {
                          const checked = account.conflictCalendarIds.includes(calendar.id);
                          return (
                            <button
                              key={calendar.id}
                              type="button"
                              className="lab-calendar-toggle"
                              data-checked={checked}
                              onClick={() => toggleConflictCalendar(account.id, calendar.id)}
                              aria-pressed={checked}
                            >
                              <span
                                className="lab-calendar-color"
                                style={{ background: calendar.color }}
                              />
                              {calendar.name}
                              {checked ? <Check className="size-3" /> : null}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                      <label className="block">
                        <span className="lab-calendar-source-label">Write bookings to</span>
                        <select
                          className="lab-native-select mt-2 w-full"
                          value={account.bookingCalendarId ?? ""}
                          onChange={(event) => {
                            if (!event.target.value) return;
                            setBookingCalendar(account.id, event.target.value);
                            toast.success(`Bookings will write to ${meta.label}.`);
                          }}
                        >
                          <option value="">Not used for bookings</option>
                          {writableCalendars.map((calendar) => (
                            <option key={calendar.id} value={calendar.id}>
                              {calendar.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block">
                        <span className="lab-calendar-source-label">Event access</span>
                        <select
                          className="lab-native-select mt-2 w-full"
                          value={account.access}
                          onChange={(event) => {
                            setAccountAccess(account.id, event.target.value as "busy" | "details");
                            toast.success("Calendar access updated.");
                          }}
                        >
                          <option value="busy">Free/busy only</option>
                          <option value="details">Event details</option>
                        </select>
                      </label>
                    </div>

                    <p className="mt-2 flex items-center gap-1.5 text-[11px] leading-4 text-muted-foreground">
                      <ShieldCheck className="size-3.5" />
                      {account.access === "busy"
                        ? "Titles stay hidden; only busy blocks are used."
                        : "Event titles are used for conflict labels."}
                    </p>

                    <div className="lab-calendar-source-foot">
                      <span>{relativeSyncLabel(account.lastSyncedAt)}</span>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            toast.success(`${meta.label} synced.`);
                          }}
                        >
                          <RefreshCw className="size-3.5" />
                          Sync
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={async () => {
                            const confirmed = await confirm({
                              title: `Disconnect ${meta.label}?`,
                              description:
                                "Availability checks and booking writes using this calendar will stop.",
                              confirmLabel: "Disconnect",
                              variant: "destructive",
                            });
                            if (!confirmed) return;
                            disconnectAccount(account.id);
                            toast.success(`${meta.label} disconnected.`);
                          }}
                        >
                          Disconnect
                        </Button>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="mt-3">
                    {provider === "ics" ? (
                      <label className="block">
                        <span className="lab-calendar-source-label">Feed URL</span>
                        <input
                          className="lab-calendar-input mt-2"
                          value={icsUrl}
                          onChange={(event) => setIcsUrl(event.target.value)}
                          aria-label="ICS feed URL"
                        />
                      </label>
                    ) : null}
                    <div className="mt-3 flex items-center justify-between gap-3">
                      <p className="text-xs leading-5 text-muted-foreground">
                        {provider === "apple"
                          ? "Use an app-specific password to connect iCloud."
                          : provider === "ics"
                            ? "Read-only feed for content and booking deadlines."
                            : "Connect to check availability and write bookings."}
                      </p>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          connectProvider(provider);
                          toast.success(`${meta.label} connected.`);
                        }}
                      >
                        <Link2 className="size-3.5" />
                        Connect
                      </Button>
                    </div>
                  </div>
                )}
              </section>
            );
          })}
        </div>

        <section className="lab-calendar-source mt-3">
          <div className="lab-calendar-source-head">
            <span
              className="lab-provider-mark"
              style={{ "--provider-color": "var(--kt-accent)" } as React.CSSProperties}
            >
              <CalendarDays className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">Booking rules</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Used when suggesting available times.
              </p>
            </div>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="lab-calendar-source-label">Working hours</span>
              <div className="mt-2 flex items-center gap-2">
                <select
                  className="lab-native-select min-w-0 flex-1"
                  value={settings.startTime}
                  onChange={(event) => updateSettings({ startTime: event.target.value })}
                  aria-label="Working hours start"
                >
                  {timeOptions.map((time) => (
                    <option key={time} value={time}>
                      {time}
                    </option>
                  ))}
                </select>
                <span className="text-xs text-muted-foreground">to</span>
                <select
                  className="lab-native-select min-w-0 flex-1"
                  value={settings.endTime}
                  onChange={(event) => updateSettings({ endTime: event.target.value })}
                  aria-label="Working hours end"
                >
                  {timeOptions.map((time) => (
                    <option key={time} value={time}>
                      {time}
                    </option>
                  ))}
                </select>
              </div>
            </label>
            <label className="block">
              <span className="lab-calendar-source-label">Slot interval</span>
              <select
                className="lab-native-select mt-2 w-full"
                value={settings.slotMinutes}
                onChange={(event) => updateSettings({ slotMinutes: Number(event.target.value) })}
              >
                <option value={15}>15 minutes</option>
                <option value={30}>30 minutes</option>
                <option value={60}>60 minutes</option>
              </select>
            </label>
            <label className="block">
              <span className="lab-calendar-source-label">Buffer between bookings</span>
              <select
                className="lab-native-select mt-2 w-full"
                value={settings.bufferMinutes}
                onChange={(event) => updateSettings({ bufferMinutes: Number(event.target.value) })}
              >
                <option value={0}>None</option>
                <option value={15}>15 minutes</option>
                <option value={30}>30 minutes</option>
              </select>
            </label>
            <div className="flex items-end">
              <p className="text-[11px] leading-4 text-muted-foreground">
                Conflicts come from the calendars above and from existing Ripple bookings.
              </p>
            </div>
          </div>
        </section>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t pt-4">
          <Button variant="outline" onClick={exportIcs}>
            <Download className="size-4" />
            Export bookings
          </Button>
          <Button onClick={() => onOpenChange(false)}>Done</Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
