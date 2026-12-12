import * as React from "react";
import {
  BlueskyBrand,
  Cable,
  CalendarDays,
  CreditCard,
  Facebook,
  Instagram,
  LinkedinBrand,
  MessageCircle,
  MoreHorizontal,
  Music2,
  PinterestBrand,
  Plus,
  SearchX,
  TelegramBrand,
  ThreadsBrand,
  XBrand,
  YoutubeBrand,
} from "@/shared/icons";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";

import { useCalendarStore } from "@/shared/calendar/calendar-store";
import { ProviderMark } from "@/shared/calendar/calendar-ui";
import type { CalendarProvider } from "@/shared/calendar/types";
import { BrandIcon, type BrandKey } from "@/shared/components/brand-icon";
import {
  LabDetailSheet,
  LabEmptyState,
  LabPage,
  LabPageLayout,
  LabPill,
} from "@/shared/components/lab-page";
import {
  growthConnections,
  type ConnectionStatus,
  type GrowthConnection,
} from "../../data/growth-data";

type ConnectionFilter = "ALL" | ConnectionStatus;

const filters: { value: ConnectionFilter; label: string }[] = [
  { value: "ALL", label: "All connections" },
  { value: "CONNECTED", label: "Connected" },
  { value: "NEEDS_ATTENTION", label: "Needs attention" },
  { value: "DISCONNECTED", label: "Disconnected" },
];

const statusTone: Record<ConnectionStatus, "success" | "warning" | "neutral"> = {
  CONNECTED: "success",
  NEEDS_ATTENTION: "warning",
  DISCONNECTED: "neutral",
};

const connectionBrands: Record<string, BrandKey> = {
  connection_whatsapp: "whatsapp",
  connection_instagram: "instagram",
  connection_facebook: "facebook",
  connection_calendar: "google-calendar",
  connection_stripe: "stripe",
  connection_tiktok: "tiktok",
};

function connectionIcon(connection: GrowthConnection) {
  if (connection.name === "Instagram") return Instagram;
  if (connection.name === "Facebook") return Facebook;
  if (connection.name === "Threads") return ThreadsBrand;
  if (connection.name === "X") return XBrand;
  if (connection.name === "Bluesky") return BlueskyBrand;
  if (connection.name === "LinkedIn") return LinkedinBrand;
  if (connection.name === "YouTube") return YoutubeBrand;
  if (connection.name === "Pinterest") return PinterestBrand;
  if (connection.name === "Telegram") return TelegramBrand;
  if (connection.name === "TikTok") return Music2;
  if (connection.kind === "Calendar") return CalendarDays;
  if (connection.kind === "Payments") return CreditCard;
  if (connection.kind === "Messaging") return MessageCircle;
  return Cable;
}

const connectionIconColors: Record<string, string> = {
  connection_threads: "var(--ink-1)",
  connection_x: "var(--ink-1)",
  connection_bluesky: "#0285ff",
  connection_linkedin: "#0a66c2",
  connection_youtube: "#ff0033",
  connection_pinterest: "#e60023",
  connection_telegram: "#26a5e4",
};

const connectionStatusLabel: Record<ConnectionStatus, string> = {
  CONNECTED: "Connected",
  NEEDS_ATTENTION: "Needs attention",
  DISCONNECTED: "Not connected",
};

const calendarProviders: Record<string, CalendarProvider> = {
  connection_calendar: "google",
  calendar_microsoft: "microsoft",
  calendar_apple: "apple",
  calendar_ics: "ics",
};

export function ConnectionsPage() {
  const navigate = useNavigate();
  const { confirm } = useConfirmationDialog();
  const { accounts } = useCalendarStore();
  const [connections, setConnections] = React.useState<GrowthConnection[]>(growthConnections);
  const [filter, setFilter] = React.useState<ConnectionFilter>("ALL");
  const [selected, setSelected] = React.useState<GrowthConnection | null>(null);

  const toConnectionStatus = (status: string): ConnectionStatus =>
    status === "connected"
      ? "CONNECTED"
      : status === "needs_attention"
        ? "NEEDS_ATTENTION"
        : "DISCONNECTED";
  const displayConnections: GrowthConnection[] = [
    ...connections.map((connection) => {
      if (connection.kind !== "Calendar") return connection;
      const calendar = accounts.find((account) => account.provider === "google");
      if (!calendar) return connection;
      return {
        ...connection,
        status: toConnectionStatus(calendar.status),
        detail: calendar.account || "Not connected",
        meta: calendar.calendars.length
          ? `${calendar.calendars.length} calendars · ${calendar.bookingCalendarId ? "Booking writes on" : "No booking calendar"}`
          : "Calendar sources are managed in Calendar.",
      };
    }),
    ...accounts
      .filter((account) => account.provider !== "google")
      .map((account) => ({
        id: `calendar_${account.provider}`,
        name: account.name,
        kind: "Calendar",
        status: toConnectionStatus(account.status),
        detail: account.account || "Not connected",
        meta: account.calendars.length
          ? `${account.calendars.length} calendar${account.calendars.length === 1 ? "" : "s"} · ${account.bookingCalendarId ? "Booking writes on" : "Manage in Calendar"}`
          : "Connect in Calendar sources.",
        lastChecked: account.lastSyncedAt ? "just now" : "—",
      })),
  ];
  const filtered = displayConnections.filter(
    (connection) => filter === "ALL" || connection.status === filter,
  );
  const groups = [
    {
      label: "Messaging",
      items: filtered.filter((connection) => connection.kind === "Messaging"),
    },
    {
      label: "Social",
      items: filtered.filter((connection) => connection.kind === "Social"),
    },
    {
      label: "Calendars",
      items: filtered.filter((connection) => connection.kind === "Calendar"),
    },
    {
      label: "Payments",
      items: filtered.filter((connection) => connection.kind === "Payments"),
    },
  ].filter((group) => group.items.length > 0);
  const connected = displayConnections.filter(
    (connection) => connection.status === "CONNECTED",
  ).length;
  const attention = displayConnections.filter(
    (connection) => connection.status === "NEEDS_ATTENTION",
  ).length;
  const disconnected = displayConnections.filter(
    (connection) => connection.status === "DISCONNECTED",
  ).length;
  function setStatus(connection: GrowthConnection, status: ConnectionStatus) {
    const updated = { ...connection, status };
    setConnections((current) =>
      current.map((item) => (item.id === connection.id ? updated : item)),
    );
    setSelected(updated);
    toast.success(
      status === "CONNECTED" ? `${connection.name} connected.` : `${connection.name} disconnected.`,
    );
  }

  async function disconnect(connection: GrowthConnection) {
    const confirmed = await confirm({
      title: `Disconnect ${connection.name}?`,
      description: "Campaigns and automations using this connection will stop.",
      confirmLabel: "Disconnect",
      variant: "destructive",
    });
    if (confirmed) setStatus(connection, "DISCONNECTED");
  }

  return (
    <LabPageLayout>
      <LabPage
        title="Connections"
        description="Channels, calendars and services in this workspace."
        toolbar={
          <nav className="lab-tabs" aria-label="Connection views">
            {filters.map((item) => (
              <button
                key={item.value}
                type="button"
                className={`lab-tab${filter === item.value ? " is-active" : ""}`}
                aria-current={filter === item.value ? "page" : undefined}
                onClick={() => setFilter(item.value)}
              >
                {item.label}
                <span className="lab-tab-count">
                  {item.value === "ALL"
                    ? displayConnections.length
                    : item.value === "CONNECTED"
                      ? connected
                      : item.value === "NEEDS_ATTENTION"
                        ? attention
                        : disconnected}
                </span>
              </button>
            ))}
          </nav>
        }
      >
        {filtered.length ? (
          <div className="lab-section lab-connection-directory">
            {groups.map((group) => (
              <section className="lab-connection-group" key={group.label}>
                <header className="lab-connection-group-head">
                  <h2>{group.label}</h2>
                  <span>{group.items.length}</span>
                </header>
                <div className="lab-connection-list">
                  {group.items.map((connection) => {
                    const Icon = connectionIcon(connection);
                    const brand = connectionBrands[connection.id];
                    const calendarProvider = calendarProviders[connection.id];
                    return (
                      <button
                        key={connection.id}
                        type="button"
                        className="lab-connection-row"
                        onClick={() => setSelected(connection)}
                      >
                        {calendarProvider ? (
                          <ProviderMark provider={calendarProvider} size="large" />
                        ) : (
                          <span className="lab-connection-brand is-large">
                            {brand ? (
                              <BrandIcon brand={brand} className="is-large" />
                            ) : (
                              <Icon
                                className="size-10"
                                style={{ color: connectionIconColors[connection.id] }}
                              />
                            )}
                          </span>
                        )}
                        <span className="lab-connection-copy">
                          <span className="lab-connection-name">{connection.name}</span>
                          <span className="lab-connection-detail">{connection.detail}</span>
                          <span className="lab-connection-meta">{connection.meta}</span>
                        </span>
                        <span className="lab-connection-side">
                          <span
                            className="lab-connection-status"
                            data-tone={statusTone[connection.status]}
                          >
                            {connectionStatusLabel[connection.status]}
                          </span>
                          <span className="lab-connection-checked">
                            Checked {connection.lastChecked}
                          </span>
                        </span>
                        <span className="lab-connection-action" aria-hidden="true">
                          {connection.status === "DISCONNECTED" ? (
                            <Plus className="size-4" />
                          ) : (
                            <MoreHorizontal className="size-4" />
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        ) : (
          <LabEmptyState
            icon={SearchX}
            title="No connections in this view"
            description="Try a different connection status."
            action={
              <Button variant="outline" onClick={() => setFilter("ALL")}>
                Show all
              </Button>
            }
          />
        )}
      </LabPage>

      <LabDetailSheet
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        title={selected?.name ?? "Connection"}
        description={selected ? `${selected.kind} · ${selected.detail}` : undefined}
        footer={
          selected ? (
            <div className="flex flex-wrap justify-between gap-2">
              {selected.kind === "Calendar" ? (
                <Button
                  onClick={() => {
                    setSelected(null);
                    navigate("/growth/calendar?calendars=1");
                  }}
                >
                  Manage calendars
                </Button>
              ) : selected.status === "CONNECTED" ? (
                <>
                  <Button
                    variant="outline"
                    onClick={() => toast.info("Connection settings are next.")}
                  >
                    Configure
                  </Button>
                  <Button
                    variant="ghost"
                    className="text-destructive"
                    onClick={() => void disconnect(selected)}
                  >
                    Disconnect
                  </Button>
                </>
              ) : (
                <Button onClick={() => setStatus(selected, "CONNECTED")}>
                  {selected.status === "NEEDS_ATTENTION" ? "Reconnect" : "Connect"}
                </Button>
              )}
            </div>
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-5">
            {calendarProviders[selected.id] ? (
              <ProviderMark provider={calendarProviders[selected.id]} size="large" />
            ) : connectionBrands[selected.id] ? (
              <span className="lab-connection-brand size-12">
                <BrandIcon brand={connectionBrands[selected.id]} className="is-large" />
              </span>
            ) : connectionIconColors[selected.id] ? (
              <span
                className="lab-connection-brand size-12"
                style={{ color: connectionIconColors[selected.id] }}
              >
                {React.createElement(connectionIcon(selected), { className: "size-10" })}
              </span>
            ) : null}
            <div className="flex items-center gap-2">
              <LabPill tone={statusTone[selected.status]}>
                {connectionStatusLabel[selected.status]}
              </LabPill>
              <span className="text-xs text-muted-foreground">Checked {selected.lastChecked}</span>
            </div>
            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
                Details
              </p>
              <p className="mt-1 text-sm">{selected.detail}</p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">{selected.meta}</p>
            </div>
            <div className="rounded-lg border bg-secondary/20 p-3 text-xs leading-5 text-muted-foreground">
              {selected.kind === "Calendar"
                ? selected.status === "CONNECTED"
                  ? "This calendar is available for availability checks and booking writes."
                  : "Open Calendar sources to reconnect or manage this calendar."
                : selected.status === "NEEDS_ATTENTION"
                  ? "This connection needs attention before it can be used for new campaigns."
                  : selected.status === "DISCONNECTED"
                    ? "Connect this channel to publish content and receive messages."
                    : "This connection is healthy and ready for use."}
            </div>
          </div>
        ) : null}
      </LabDetailSheet>
    </LabPageLayout>
  );
}
