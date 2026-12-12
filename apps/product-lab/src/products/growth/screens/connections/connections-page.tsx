import * as React from "react";
import {
  Cable,
  CalendarDays,
  CheckCircle2,
  CircleAlert,
  CreditCard,
  Facebook,
  Instagram,
  MessageCircle,
  Music2,
  PlugZap,
  SearchX,
} from "@/shared/icons";
import { useNavigate } from "react-router";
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
import { Label } from "@kasitek-labs/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";

import { useCalendarStore } from "@/shared/calendar/calendar-store";
import { BrandIcon, type BrandKey } from "@/shared/components/brand-icon";
import {
  LabDetailSheet,
  LabEmptyState,
  LabPage,
  LabPageLayout,
  LabPill,
  LabStatStrip,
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
  if (connection.kind === "Messaging") return MessageCircle;
  if (connection.kind === "Calendar") return CalendarDays;
  if (connection.kind === "Payments") return CreditCard;
  if (connection.name === "Instagram") return Instagram;
  if (connection.name === "Facebook") return Facebook;
  if (connection.name === "TikTok") return Music2;
  return Cable;
}

export function ConnectionsPage() {
  const navigate = useNavigate();
  const { confirm } = useConfirmationDialog();
  const { accounts } = useCalendarStore();
  const [connections, setConnections] = React.useState<GrowthConnection[]>(growthConnections);
  const [filter, setFilter] = React.useState<ConnectionFilter>("ALL");
  const [selected, setSelected] = React.useState<GrowthConnection | null>(null);
  const [addOpen, setAddOpen] = React.useState(false);
  const [addId, setAddId] = React.useState(
    growthConnections.find((connection) => connection.status === "DISCONNECTED")?.id ?? "",
  );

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
        lastChecked: account.lastSyncedAt ? "Synced" : "—",
      })),
  ];
  const filtered = displayConnections.filter(
    (connection) => filter === "ALL" || connection.status === filter,
  );
  const connected = displayConnections.filter(
    (connection) => connection.status === "CONNECTED",
  ).length;
  const attention = displayConnections.filter(
    (connection) => connection.status === "NEEDS_ATTENTION",
  ).length;
  const disconnected = displayConnections.filter(
    (connection) => connection.status === "DISCONNECTED",
  ).length;
  const disconnectedOptions = displayConnections.filter(
    (connection) => connection.status === "DISCONNECTED" && connection.kind !== "Calendar",
  );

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

  function connectNew(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const connection = connections.find((item) => item.id === addId);
    if (!connection) return;
    setStatus(connection, "CONNECTED");
    setSelected(null);
    setAddOpen(false);
  }

  return (
    <LabPageLayout>
      <LabPage
        title="Connections"
        description="Channels and services connected to this workspace."
        actions={
          <Button
            onClick={() => {
              setAddId(disconnectedOptions[0]?.id ?? "");
              setAddOpen(true);
            }}
          >
            <PlugZap className="size-4" />
            Add connection
          </Button>
        }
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
                    ? connections.length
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
        summary={
          <LabStatStrip
            items={[
              { label: "Connected", value: connected },
              { label: "Needs attention", value: attention },
              { label: "Disconnected", value: disconnected },
              { label: "Total", value: displayConnections.length },
            ]}
          />
        }
      >
        {filtered.length ? (
          <div className="lab-card-grid">
            {filtered.map((connection) => {
              const Icon = connectionIcon(connection);
              const brand = connectionBrands[connection.id];
              return (
                <button
                  key={connection.id}
                  type="button"
                  className="lab-card text-left"
                  onClick={() => setSelected(connection)}
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="lab-connection-brand">
                      {brand ? (
                        <BrandIcon brand={brand} className="size-6" />
                      ) : (
                        <Icon className="size-5" />
                      )}
                    </span>
                    <LabPill tone={statusTone[connection.status]}>
                      {connection.status === "NEEDS_ATTENTION"
                        ? "Needs attention"
                        : connection.status.charAt(0) + connection.status.slice(1).toLowerCase()}
                    </LabPill>
                  </div>
                  <p className="mt-4 text-sm font-semibold text-foreground">{connection.name}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{connection.detail}</p>
                  <p className="mt-3 text-[11px] leading-4 text-muted-foreground">
                    {connection.meta}
                  </p>
                  <div className="mt-4 flex items-center justify-between border-t border-[var(--lab-line)] pt-3 text-[10px] text-muted-foreground">
                    <span>{connection.kind}</span>
                    <span>Checked {connection.lastChecked}</span>
                  </div>
                </button>
              );
            })}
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

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add connection</DialogTitle>
            <DialogDescription>Choose a channel or service to connect.</DialogDescription>
          </DialogHeader>
          {disconnectedOptions.length ? (
            <form onSubmit={connectNew} className="space-y-4">
              <div className="space-y-1.5">
                <Label>Connection</Label>
                <Select value={addId} onValueChange={setAddId}>
                  <SelectTrigger className="w-full" aria-label="New connection">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {disconnectedOptions.map((connection) => (
                      <SelectItem key={connection.id} value={connection.id}>
                        {connection.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit">Connect</Button>
              </DialogFooter>
            </form>
          ) : (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">
                All available channels are already connected.
              </p>
              <Button variant="outline" onClick={() => setAddOpen(false)}>
                Close
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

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
            {connectionBrands[selected.id] ? (
              <span className="lab-connection-brand size-12">
                <BrandIcon brand={connectionBrands[selected.id]} className="size-7" />
              </span>
            ) : null}
            <div className="flex items-center gap-2">
              <LabPill tone={statusTone[selected.status]}>
                {selected.status === "NEEDS_ATTENTION"
                  ? "Needs attention"
                  : selected.status.charAt(0) + selected.status.slice(1).toLowerCase()}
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
              {selected.status === "NEEDS_ATTENTION"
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
