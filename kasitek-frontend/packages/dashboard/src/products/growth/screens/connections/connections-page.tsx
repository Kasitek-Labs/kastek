import * as React from "react";
import { CalendarDays, CreditCard, MoreHorizontal, Plus } from "lucide-react";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";

import { useRealAuth } from "@/shared/auth/real-auth";
import { useCalendarStore } from "@/shared/calendar/calendar-store";
import { ProviderMark } from "@/shared/calendar/calendar-ui";
import type { CalendarProvider } from "@/shared/calendar/types";
import { BrandIcon, type BrandKey } from "@/shared/components/brand-icon";
import {
  LabDetailSheet,
  LabPage,
  LabPageLayout,
  LabPill,
} from "@/shared/components/lab-page";
import {
  MarketingConnectionsList,
  type MarketingConnectionFilter,
} from "@/shared/marketing/connections-workspace";
import { useMarketingStore } from "@/shared/marketing/marketing-store";
import { useDemoStore } from "@/shared/store/demo-store";
import {
  growthConnections,
  type ConnectionStatus,
  type GrowthConnection,
} from "../../data/growth-data";
import { RealConnectionsPage } from "./real-connections-page";

const filters: { value: MarketingConnectionFilter; label: string }[] = [
  { value: "ALL", label: "All connections" },
  { value: "connected", label: "Connected" },
  { value: "expired", label: "Expired access" },
  { value: "disconnected", label: "Disconnected" },
];

const statusTone: Record<ConnectionStatus, "success" | "warning" | "neutral"> = {
  CONNECTED: "success",
  NEEDS_ATTENTION: "warning",
  DISCONNECTED: "neutral",
};

const connectionBrands: Record<string, BrandKey> = {
  connection_calendar: "google-calendar",
  connection_stripe: "stripe",
};

const connectionStatusLabel: Record<ConnectionStatus, string> = {
  CONNECTED: "Connected",
  NEEDS_ATTENTION: "Expired access",
  DISCONNECTED: "Not connected",
};

const calendarProviders: Record<string, CalendarProvider> = {
  connection_calendar: "google",
  calendar_microsoft: "microsoft",
  calendar_apple: "apple",
  calendar_ics: "ics",
};

function matchesFilter(status: ConnectionStatus, filter: MarketingConnectionFilter) {
  if (filter === "ALL") return true;
  if (filter === "connected") return status === "CONNECTED";
  if (filter === "expired") return status === "NEEDS_ATTENTION";
  return status === "DISCONNECTED";
}

export function ConnectionsPage() {
  const realAuth = useRealAuth();
  if (realAuth.mode === "real" && realAuth.product === "growth") {
    return <RealConnectionsPage workspaceId={realAuth.activeWorkspaceId} />;
  }
  return <SimulationConnectionsPage />;
}

function SimulationConnectionsPage() {
  const navigate = useNavigate();
  const { confirm } = useConfirmationDialog();
  const { activeOrg } = useDemoStore();
  const { accounts } = useCalendarStore();
  const { connections: marketingConnections } = useMarketingStore();
  const [otherConnections, setOtherConnections] = React.useState<GrowthConnection[]>(() =>
    growthConnections.filter((c) => c.kind === "Calendar" || c.kind === "Payments"),
  );
  const [filter, setFilter] = React.useState<MarketingConnectionFilter>("ALL");
  const [selected, setSelected] = React.useState<GrowthConnection | null>(null);

  const toConnectionStatus = (status: string): ConnectionStatus =>
    status === "connected"
      ? "CONNECTED"
      : status === "needs_attention"
        ? "NEEDS_ATTENTION"
        : "DISCONNECTED";

  const extraConnections: GrowthConnection[] = [
    ...otherConnections.map((connection) => {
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

  const totalCount = marketingConnections.length + extraConnections.length;
  const connectedCount =
    marketingConnections.filter((c) => c.status === "connected").length +
    extraConnections.filter((c) => c.status === "CONNECTED").length;
  const expiredCount =
    marketingConnections.filter((c) => c.status === "expired").length +
    extraConnections.filter((c) => c.status === "NEEDS_ATTENTION").length;
  const disconnectedCount =
    marketingConnections.filter((c) => c.status === "disconnected").length +
    extraConnections.filter((c) => c.status === "DISCONNECTED").length;

  const filteredExtras = extraConnections.filter((c) => matchesFilter(c.status, filter));
  const extraGroups = [
    { label: "Calendars", items: filteredExtras.filter((c) => c.kind === "Calendar") },
    { label: "Payments", items: filteredExtras.filter((c) => c.kind === "Payments") },
  ].filter((g) => g.items.length > 0);

  function setStatus(connection: GrowthConnection, status: ConnectionStatus) {
    const updated = { ...connection, status };
    setOtherConnections((current) =>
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
      description: "Automations using this connection will stop until reconnected.",
      confirmLabel: "Disconnect",
      variant: "destructive",
    });
    if (confirmed) setStatus(connection, "DISCONNECTED");
  }

  return (
    <LabPageLayout>
      <LabPage
        title="Connections"
        description="Social accounts, messaging channels, calendars and services in this workspace."
        toolbar={
          <nav className="lab-tabs" aria-label="Connection views">
            {filters.map((item) => (
              <Button
                key={item.value}
                type="button"
                variant="ghost"
                className={`lab-tab h-auto justify-start rounded-none font-normal hover:bg-transparent${filter === item.value ? " is-active" : ""}`}
                aria-current={filter === item.value ? "page" : undefined}
                onClick={() => setFilter(item.value)}
              >
                {item.label}
                <span className="lab-tab-count">
                  {item.value === "ALL"
                    ? totalCount
                    : item.value === "connected"
                      ? connectedCount
                      : item.value === "expired"
                        ? expiredCount
                        : disconnectedCount}
                </span>
              </Button>
            ))}
          </nav>
        }
      >
        <MarketingConnectionsList
          filter={filter}
          workspaceLabel={activeOrg.name}
          onClearFilter={extraGroups.length === 0 ? () => setFilter("ALL") : undefined}
        />

        {extraGroups.map((group) => (
          <section className="lab-section lab-connection-group" key={group.label}>
            <header className="lab-connection-group-head">
              <h2>{group.label}</h2>
              <span>{group.items.length}</span>
            </header>
            <div className="lab-connection-list">
              {group.items.map((connection) => {
                const Icon = connection.kind === "Calendar" ? CalendarDays : CreditCard;
                const brand = connectionBrands[connection.id];
                const calendarProvider = calendarProviders[connection.id];
                return (
                  <Button
                    key={connection.id}
                    type="button"
                    variant="ghost"
                    className="lab-connection-row h-auto justify-start whitespace-normal rounded-none bg-transparent p-0 text-left font-normal hover:bg-transparent"
                    onClick={() => setSelected(connection)}
                  >
                    {calendarProvider ? (
                      <ProviderMark provider={calendarProvider} size="large" />
                    ) : (
                      <span className="lab-connection-brand is-large">
                        {brand ? (
                          <BrandIcon brand={brand} className="is-large" />
                        ) : (
                          <Icon className="size-8" />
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
                  </Button>
                );
              })}
            </div>
          </section>
        ))}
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
                <Button
                  variant="ghost"
                  className="text-destructive"
                  onClick={() => void disconnect(selected)}
                >
                  Disconnect
                </Button>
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
          </div>
        ) : null}
      </LabDetailSheet>
    </LabPageLayout>
  );
}
