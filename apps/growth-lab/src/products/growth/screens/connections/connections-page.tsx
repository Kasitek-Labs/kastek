import * as React from "react";
import { CalendarDays, CreditCard, RefreshCw } from "lucide-react";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import { ConnectionsScreen, type SharedConnection } from "@kasitek-labs/ui/screens/connections";
import "@kasitek-labs/ui/screens/connections.css";

import { useCalendarStore } from "@/shared/calendar/calendar-store";
import { ProviderMark } from "@/shared/calendar/calendar-ui";
import type { CalendarProvider } from "@/shared/calendar/types";
import { BrandIcon, type BrandKey } from "@/shared/components/brand-icon";
import { LabPill } from "@/shared/components/lab-page";
import { useMarketingStore } from "@/shared/marketing/marketing-store";
import type { MarketingConnectionFilter } from "@/shared/marketing/connections-workspace";
import type { WorkspaceConnection } from "@/shared/marketing/marketing-types";
import { useDemoStore } from "@/shared/store/demo-store";
import {
  growthConnections,
  type ConnectionStatus,
  type GrowthConnection,
} from "../../data/growth-data";

const filters: { value: MarketingConnectionFilter; label: string }[] = [
  { value: "ALL", label: "All connections" },
  { value: "connected", label: "Connected" },
  { value: "expired", label: "Expired access" },
  { value: "disconnected", label: "Disconnected" },
];

const connectionBrands: Record<string, BrandKey> = {
  connection_calendar: "google-calendar",
  connection_stripe: "stripe",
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

/**
 * Lab Connections adapter: marketing-store social/messaging accounts
 * (simulated) plus calendar/payment connections, mapped onto the
 * shared @kasitek-labs/ui ConnectionsScreen — the same screen
 * production renders through its real connection adapters.
 */
export function ConnectionsPage() {
  const navigate = useNavigate();
  const { confirm } = useConfirmationDialog();
  const { activeOrg } = useDemoStore();
  const { accounts } = useCalendarStore();
  const { connections: marketingConnections, updateConnection, deliverables, actor } = useMarketingStore();
  const readOnly = actor === "reviewer" || actor === "client";
  const [otherConnections, setOtherConnections] = React.useState<GrowthConnection[]>(() =>
    growthConnections.filter((c) => c.kind === "Calendar" || c.kind === "Payments"),
  );
  const [filter, setFilter] = React.useState<MarketingConnectionFilter>("ALL");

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

  const connectedCount =
    marketingConnections.filter((c) => c.status === "connected").length +
    extraConnections.filter((c) => c.status === "CONNECTED").length;
  const expiredCount =
    marketingConnections.filter((c) => c.status === "expired").length +
    extraConnections.filter((c) => c.status === "NEEDS_ATTENTION").length;
  const disconnectedCount =
    marketingConnections.filter((c) => c.status === "disconnected").length +
    extraConnections.filter((c) => c.status === "DISCONNECTED").length;

  function countImpactedItems(conn: WorkspaceConnection) {
    return deliverables.filter((d) => {
      if (conn.format === "whatsapp" || conn.format === "email") return d.format === conn.format;
      return d.destinations?.some((dest) => dest.provider === conn.provider);
    }).length;
  }

  function connectMarketing(conn: WorkspaceConnection) {
    if (readOnly) return;
    if (updateConnection(conn.id, { status: "connected" })) {
      toast.success(
        conn.status === "expired"
          ? `${conn.name} reconnected (${conn.selectedAccount}).`
          : `${conn.name} connected (${conn.selectedAccount}).`,
      );
    }
  }

  function simulateExpired(conn: WorkspaceConnection) {
    if (readOnly) return;
    if (updateConnection(conn.id, { status: "expired", reason: "Access expired · Reconnect to publish" })) {
      toast.warning(`${conn.name} marked as expired access.`);
    }
  }

  async function disconnectMarketing(conn: WorkspaceConnection) {
    if (readOnly) return;
    const impacted = countImpactedItems(conn);
    const confirmed = await confirm({
      title: `Disconnect ${conn.name} for ${activeOrg.name}?`,
      description: `${impacted ? `${impacted} content item${impacted === 1 ? "" : "s"} in this workspace use ${conn.name}. ` : ""}Scheduled publishing for ${conn.name} will pause until reconnected.`,
      confirmLabel: "Disconnect",
      variant: "destructive",
    });
    if (confirmed && updateConnection(conn.id, { status: "disconnected" })) {
      toast.success(`${conn.name} disconnected for ${activeOrg.name}.`);
    }
  }

  function setExtraStatus(connection: GrowthConnection, status: ConnectionStatus) {
    const updated = { ...connection, status };
    setOtherConnections((current) =>
      current.map((item) => (item.id === connection.id ? updated : item)),
    );
    toast.success(
      status === "CONNECTED" ? `${connection.name} connected.` : `${connection.name} disconnected.`,
    );
  }

  async function disconnectExtra(connection: GrowthConnection) {
    const confirmed = await confirm({
      title: `Disconnect ${connection.name}?`,
      description: "Automations using this connection will stop until reconnected.",
      confirmLabel: "Disconnect",
      variant: "destructive",
    });
    if (confirmed) setExtraStatus(connection, "DISCONNECTED");
  }

  const marketingById = new Map(marketingConnections.map((conn) => [conn.id, conn]));
  const extraById = new Map(extraConnections.map((conn) => [conn.id, conn]));

  function toMarketingItem(conn: WorkspaceConnection): SharedConnection {
    const impacted = countImpactedItems(conn);
    return {
      id: conn.id,
      name: conn.name,
      providerLabel: conn.provider,
      accountLabel: conn.selectedAccount,
      metaLabel: conn.reason
        ? conn.reason
        : impacted
          ? `Used by ${impacted} item${impacted === 1 ? "" : "s"} · ${conn.availableAccounts.length} page${conn.availableAccounts.length === 1 ? "" : "s"} available`
          : `${conn.availableAccounts.length} account${conn.availableAccounts.length === 1 ? "" : "s"} available`,
      status: conn.status === "connected" ? "CONNECTED" : conn.status === "expired" ? "EXPIRED" : "DISCONNECTED",
      statusLabel: conn.status === "expired" ? "Expired access" : undefined,
      lastCheckedLabel: conn.lastChecked,
      description:
        conn.status === "expired"
          ? `${conn.reason || "Access expired."} Publishing to ${conn.name} is paused until you reconnect.`
          : conn.status === "disconnected"
            ? `Connect ${conn.name} to select an account and enable scheduled publishing for ${activeOrg.name}.`
            : `${conn.selectedAccount} is healthy and ready for publishing in ${activeOrg.name}.`,
      accounts: {
        label: conn.kind === "Social" ? "Selected social account / page" : "Selected sender",
        options: conn.availableAccounts,
        value: conn.selectedAccount,
        onChange: (value) => {
          if (readOnly) return;
          if (updateConnection(conn.id, { selectedAccount: value })) {
            toast.success(`Switched ${conn.name} to ${value}.`);
          }
        },
      },
    };
  }

  function toExtraItem(connection: GrowthConnection): SharedConnection {
    const brand = connectionBrands[connection.id];
    const calendarProvider = calendarProviders[connection.id];
    const Icon = connection.kind === "Calendar" ? CalendarDays : CreditCard;
    return {
      id: connection.id,
      name: connection.name,
      providerLabel: connection.kind,
      accountLabel: connection.detail,
      metaLabel: connection.meta,
      status:
        connection.status === "CONNECTED"
          ? "CONNECTED"
          : connection.status === "NEEDS_ATTENTION"
            ? "EXPIRED"
            : "DISCONNECTED",
      statusLabel: connection.status === "NEEDS_ATTENTION" ? "Expired access" : undefined,
      lastCheckedLabel: connection.lastChecked,
      description: connection.meta,
      hideActions: connection.kind === "Calendar",
      icon: calendarProvider ? (
        <ProviderMark provider={calendarProvider} size="large" />
      ) : brand ? (
        <BrandIcon brand={brand} className="is-large" />
      ) : (
        <Icon className="size-8" />
      ),
    };
  }

  const filteredMarketing = marketingConnections.filter((c) => filter === "ALL" || c.status === filter);
  const filteredExtras = extraConnections.filter((c) => matchesFilter(c.status, filter));

  const groups = [
    { label: "Social accounts & pages", items: filteredMarketing.filter((c) => c.kind === "Social").map(toMarketingItem) },
    { label: "Messaging & email", items: filteredMarketing.filter((c) => c.kind === "Messaging").map(toMarketingItem) },
    { label: "Calendars", items: filteredExtras.filter((c) => c.kind === "Calendar").map(toExtraItem) },
    { label: "Payments", items: filteredExtras.filter((c) => c.kind === "Payments").map(toExtraItem) },
  ].filter((g) => g.items.length > 0);

  return (
    <ConnectionsScreen
      groups={groups}
      filter={{ options: filters, value: filter, onChange: (value) => setFilter(value as MarketingConnectionFilter), counts: { ALL: marketingConnections.length + extraConnections.length, connected: connectedCount, expired: expiredCount, disconnected: disconnectedCount } }}
      stats={[
        { label: "Connected", value: connectedCount },
        { label: "Expired access", value: expiredCount },
        { label: "Not connected", value: disconnectedCount },
      ]}
      onNavigateItem={(href) => navigate(href)}
      banner={
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-secondary/20 px-3 py-2 text-xs text-muted-foreground">
          <div className="flex flex-wrap items-center gap-2">
            <LabPill tone="neutral">Simulation · Local mock accounts</LabPill>
            <span>
              Select pages, test expired access, reconnect or disconnect accounts for{" "}
              <strong className="font-medium text-foreground">{activeOrg.name}</strong>.
            </span>
          </div>
        </div>
      }
      onConnect={(item) => {
        const marketing = marketingById.get(item.id);
        if (marketing) {
          connectMarketing(marketing);
          return;
        }
        const extra = extraById.get(item.id);
        if (extra) setExtraStatus(extra, "CONNECTED");
      }}
      onDisconnect={(item) => {
        const marketing = marketingById.get(item.id);
        if (marketing) {
          void disconnectMarketing(marketing);
          return;
        }
        const extra = extraById.get(item.id);
        if (extra) void disconnectExtra(extra);
      }}
      extraActions={(item) => {
        const marketing = marketingById.get(item.id);
        if (marketing && marketing.status === "connected") {
          return (
            <Button variant="outline" disabled={readOnly} onClick={() => simulateExpired(marketing)}>
              <RefreshCw className="size-3.5" />
              Simulate expired access
            </Button>
          );
        }
        const extra = extraById.get(item.id);
        if (extra?.kind === "Calendar") {
          return <Button onClick={() => navigate("/calendar?calendars=1")}>Manage calendars</Button>;
        }
        return null;
      }}
    />
  );
}
