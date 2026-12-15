import * as React from "react";
import {
  MessageCircleIcon,
  PhoneCallIcon,
  PhoneIcon,
  PhoneIncomingIcon,
  PhoneOutgoingIcon,
  SearchXIcon,
} from "../shell/icons.js";

import { Button } from "../button.js";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../dialog.js";
import { Input } from "../input.js";
import { Label } from "../label.js";
import { DetailSheet, EmptyState, Page, PageLayout, PageSearch, Pill, StatStrip, TableSurface } from "../page.js";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../select.js";
import { cn } from "../utils.js";

/**
 * Shared Calls screen (Plan 03 C4).
 * One calls workspace for Lab/Demo and production: stats, status tabs,
 * search/direction/number filters, call table, detail sheet, and dial
 * flow. Adapters supply call records and mutations — simulated calls in
 * the Lab, real provider/WebRTC calls in production (the production
 * adapter keeps its browser-call session, registration, and readiness
 * dialogs behind slots/banner props).
 */

export type SharedCall = {
  id: string;
  customerName: string;
  phone: string;
  direction: "INBOUND" | "OUTBOUND";
  status: string;
  agent: string;
  connection: string;
  connectionId?: string;
  startedAt: string;
  durationSeconds: number | null;
  notes?: string;
  provider?: string;
  fromPhone?: string;
  toPhone?: string;
  answeredAt?: string | null;
  endedAt?: string | null;
  errorMessage?: string | null;
  conversationId?: string | null;
};

export type CallContactOption = { id: string; name: string; phone: string };
export type CallConnectionOption = { id: string; label: string };

export type CallDialValues = {
  contactId?: string;
  contactName: string;
  phone: string;
  connectionId: string;
  connectionLabel: string;
};

export type CallStat = { label: string; value: React.ReactNode; hint?: string };

type CallFilter = "all" | "live" | "missed" | "completed";

const FILTERS: { value: CallFilter; label: string }[] = [
  { value: "all", label: "All calls" },
  { value: "live", label: "Live" },
  { value: "missed", label: "Missed" },
  { value: "completed", label: "Completed" },
];

const LIVE_STATUSES = ["ACTIVE", "RINGING", "CONNECTING"];

export function isLiveCall(call: Pick<SharedCall, "status">): boolean {
  return LIVE_STATUSES.includes(call.status.toUpperCase());
}

export function callStatusLabel(status: string): string {
  const lower = status.toLowerCase().replace(/_/g, " ");
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function statusTone(status: string): "success" | "info" | "danger" | "neutral" | "warning" {
  const upper = status.toUpperCase();
  if (upper === "COMPLETED") return "success";
  if (LIVE_STATUSES.includes(upper)) return "info";
  if (["MISSED", "FAILED", "REJECTED"].includes(upper)) return "danger";
  return "neutral";
}

export function formatCallDuration(seconds: number | null): string {
  if (seconds === null || seconds === undefined) return "—";
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${minutes}m ${remainder}s`;
}

function formatCallTime(value: string | null | undefined, full = false): string {
  if (!value || !Number.isFinite(Date.parse(value))) return value || "—";
  return new Date(value).toLocaleString("en-ZA", {
    ...(full
      ? { day: "numeric" as const, month: "short" as const, year: "numeric" as const }
      : { day: "2-digit" as const, month: "2-digit" as const }),
    hour: "2-digit",
    minute: "2-digit",
    ...(full ? { timeZoneName: "short" as const } : {}),
  });
}

export type CallsScreenProps = {
  calls: SharedCall[];
  contacts?: CallContactOption[];
  connections?: CallConnectionOption[];
  stats?: CallStat[];
  /** Start a call from the shared dial dialog (close handled by screen). */
  onStartCall?: (values: CallDialValues) => void | Promise<void>;
  /** Overrides opening the shared dial dialog (prod options flow). */
  onNewCallRequest?: (initial?: Partial<CallDialValues>) => void;
  /** End a live call shown in the detail sheet. */
  onEndCall?: (call: SharedCall) => void | Promise<void>;
  /** Overrides the default conversation deep-link. */
  onOpenConversation?: (call: SharedCall) => void;
  onNavigateItem?: (href: string) => void;
  /** Rendered at the top of the page body (active-call banner, errors). */
  banner?: React.ReactNode;
  footerNote?: React.ReactNode;
  slots?: {
    /** Extra dialogs owned by the adapter (registration, confirm, …). */
    extraDialogs?: React.ReactNode;
    detailExtra?: (call: SharedCall) => React.ReactNode;
  };
};

export function CallsScreen({
  calls,
  contacts,
  connections,
  stats,
  onStartCall,
  onNewCallRequest,
  onEndCall,
  onOpenConversation,
  onNavigateItem,
  banner,
  footerNote,
  slots,
}: CallsScreenProps) {
  const [filter, setFilter] = React.useState<CallFilter>("all");
  const [direction, setDirection] = React.useState("all");
  const [connectionFilter, setConnectionFilter] = React.useState("all");
  const [query, setQuery] = React.useState("");
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [dialOpen, setDialOpen] = React.useState(false);
  const [contactId, setContactId] = React.useState(contacts?.[0]?.id ?? "");
  const [phone, setPhone] = React.useState(contacts?.[0]?.phone ?? "");
  const [connectionId, setConnectionId] = React.useState(connections?.[0]?.id ?? "");

  const selected = calls.find((call) => call.id === selectedId) ?? null;

  const numberOptions = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const call of calls) {
      const id = call.connectionId ?? call.connection;
      if (id) map.set(id, call.connection || id);
    }
    return [...map.entries()];
  }, [calls]);

  const scoped = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    return calls.filter((call) => {
      if (direction !== "all" && call.direction !== direction) return false;
      if (connectionFilter !== "all" && (call.connectionId ?? call.connection) !== connectionFilter) return false;
      if (!needle) return true;
      return [call.customerName, call.phone, call.agent, call.connection, call.fromPhone ?? "", call.toPhone ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
  }, [calls, connectionFilter, direction, query]);

  const filtered = React.useMemo(
    () =>
      scoped.filter((call) => {
        if (filter === "live") return isLiveCall(call);
        if (filter === "missed") return call.status.toUpperCase() === "MISSED";
        if (filter === "completed") return call.status.toUpperCase() === "COMPLETED";
        return true;
      }),
    [filter, scoped],
  );

  const total = calls.length;
  const inbound = calls.filter((call) => call.direction === "INBOUND").length;
  const outbound = calls.filter((call) => call.direction === "OUTBOUND").length;
  const missed = calls.filter((call) => call.status.toUpperCase() === "MISSED").length;

  const computedStats: CallStat[] = [
    { label: "Total calls", value: total },
    { label: "Inbound", value: inbound },
    { label: "Outbound", value: outbound },
    { label: "Missed", value: missed },
  ];

  const canStart = Boolean(onStartCall || onNewCallRequest);

  function openDial(initial?: Partial<CallDialValues>) {
    if (initial?.phone) setPhone(initial.phone);
    if (initial?.connectionId) setConnectionId(initial.connectionId);
    else if (initial?.connectionLabel) {
      const found = connections?.find((c) => c.label === initial.connectionLabel);
      if (found) setConnectionId(found.id);
    }
    if (initial?.contactId) {
      setContactId(initial.contactId);
      const found = contacts?.find((c) => c.id === initial.contactId);
      if (found && !initial.phone) setPhone(found.phone);
    } else if (initial?.contactName) {
      const found = contacts?.find((c) => c.name === initial.contactName);
      if (found) {
        setContactId(found.id);
        if (!initial.phone) setPhone(found.phone);
      }
    }
    if (onNewCallRequest) {
      onNewCallRequest(initial);
      return;
    }
    setDialOpen(true);
  }

  async function submitDial(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const contact = contacts?.find((c) => c.id === contactId);
    const connection = connections?.find((c) => c.id === connectionId);
    await onStartCall?.({
      contactId: contactId || undefined,
      contactName: contact?.name ?? "",
      phone: phone.trim() || contact?.phone || "",
      connectionId: connection?.id ?? connectionId,
      connectionLabel: connection?.label ?? connectionId ?? "Business phone",
    });
    setDialOpen(false);
  }

  function openConversation(call: SharedCall) {
    if (onOpenConversation) {
      onOpenConversation(call);
      return;
    }
    const href = call.conversationId ? `/inbox?conversation=${encodeURIComponent(call.conversationId)}` : "/inbox";
    if (onNavigateItem) onNavigateItem(href);
  }

  const showConversation = (call: SharedCall) =>
    Boolean(onOpenConversation || call.conversationId || onNavigateItem);

  return (
    <PageLayout>
      <Page
        title="Calls"
        description="Inbound and outbound calls across your connected numbers."
        actions={
          canStart ? (
            <Button onClick={() => openDial()}>
              <PhoneCallIcon className="size-4" />
              Start call
            </Button>
          ) : undefined
        }
        toolbar={
          <>
            <nav className="lab-tabs" aria-label="Call views">
              {FILTERS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  className={cn("lab-tab", filter === item.value && "is-active")}
                  aria-current={filter === item.value ? "page" : undefined}
                  aria-pressed={filter === item.value}
                  onClick={() => setFilter(item.value)}
                >
                  {item.label}
                  <span className="lab-tab-count">
                    {item.value === "all"
                      ? scoped.length
                      : item.value === "live"
                        ? scoped.filter(isLiveCall).length
                        : item.value === "missed"
                          ? scoped.filter((call) => call.status.toUpperCase() === "MISSED").length
                          : scoped.filter((call) => call.status.toUpperCase() === "COMPLETED").length}
                  </span>
                </button>
              ))}
            </nav>
            <div className="lab-toolbar">
              <PageSearch value={query} onChange={setQuery} placeholder="Search calls…" ariaLabel="Search calls" />
              <Select value={direction} onValueChange={setDirection}>
                <SelectTrigger className="lab-select" aria-label="Call direction">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All directions</SelectItem>
                  <SelectItem value="INBOUND">Inbound</SelectItem>
                  <SelectItem value="OUTBOUND">Outbound</SelectItem>
                </SelectContent>
              </Select>
              {numberOptions.length > 1 ? (
                <Select value={connectionFilter} onValueChange={setConnectionFilter}>
                  <SelectTrigger className="lab-select" aria-label="Connected number">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All numbers</SelectItem>
                    {numberOptions.map(([id, label]) => (
                      <SelectItem key={id} value={id}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : null}
              <span className="ml-auto text-[11px] text-muted-foreground">{filtered.length} shown</span>
            </div>
          </>
        }
        summary={<StatStrip items={stats ?? computedStats} />}
      >
        {banner}
        <TableSurface footer={`${filtered.length} ${filtered.length === 1 ? "call" : "calls"}`}>
          {filtered.length ? (
            <div className="lab-data-table-wrap">
              <table className="lab-data-table">
                <thead>
                  <tr>
                    <th>Contact</th>
                    <th>Direction</th>
                    <th>Status</th>
                    <th>Connection</th>
                    <th>Duration</th>
                    <th>Started</th>
                    <th>Handled by</th>
                    <th aria-label="Open" />
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((call) => (
                    <tr
                      key={call.id}
                      className={cn("is-clickable", selectedId === call.id && "is-selected")}
                      onClick={() => setSelectedId(call.id)}
                    >
                      <td>
                        <button
                          type="button"
                          className="lab-cell-title text-left hover:text-[var(--brand)]"
                          onClick={(event) => {
                            event.stopPropagation();
                            setSelectedId(call.id);
                          }}
                        >
                          {call.customerName}
                        </button>
                        <div className="lab-secondary">{call.phone}</div>
                      </td>
                      <td className="text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1.5 capitalize">
                          {call.direction === "INBOUND" ? (
                            <PhoneIncomingIcon className="size-3.5 text-primary" />
                          ) : (
                            <PhoneOutgoingIcon className="size-3.5 text-muted-foreground" />
                          )}
                          {call.direction.toLowerCase()}
                        </span>
                      </td>
                      <td>
                        <Pill tone={statusTone(call.status)}>{callStatusLabel(call.status)}</Pill>
                      </td>
                      <td>{call.connection}</td>
                      <td className="lab-cell-num">{formatCallDuration(call.durationSeconds)}</td>
                      <td className="text-xs text-muted-foreground">{formatCallTime(call.startedAt)}</td>
                      <td className="max-w-32 truncate text-muted-foreground">{call.agent || "—"}</td>
                      <td className="lab-cell-actions text-muted-foreground">→</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              icon={SearchXIcon}
              title={calls.length ? "No matching calls" : "No calls yet"}
              description={calls.length ? "Try a different search or filter." : undefined}
              action={
                calls.length ? (
                  <Button
                    variant="outline"
                    onClick={() => {
                      setQuery("");
                      setDirection("all");
                      setConnectionFilter("all");
                      setFilter("all");
                    }}
                  >
                    Clear filters
                  </Button>
                ) : canStart ? (
                  <Button onClick={() => openDial()}>
                    <PhoneCallIcon className="size-4" />
                    Start call
                  </Button>
                ) : undefined
              }
            />
          )}
        </TableSurface>
        {footerNote ? <p className="mt-3 text-xs text-muted-foreground">{footerNote}</p> : null}
      </Page>

      <Dialog open={dialOpen && !onNewCallRequest} onOpenChange={setDialOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Start call</DialogTitle>
            <DialogDescription>Choose a contact and connection.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submitDial} className="space-y-4">
            {contacts?.length ? (
              <div className="space-y-1.5">
                <Label>Contact</Label>
                <Select
                  value={contactId}
                  onValueChange={(value) => {
                    setContactId(value);
                    const found = contacts.find((c) => c.id === value);
                    if (found) setPhone(found.phone);
                  }}
                >
                  <SelectTrigger className="w-full" aria-label="Call contact">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {contacts.map((contact) => (
                      <SelectItem key={contact.id} value={contact.id}>
                        {contact.name} · {contact.phone}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor="call-phone">Phone number</Label>
              <Input
                id="call-phone"
                type="tel"
                autoComplete="tel"
                placeholder="+27115550123"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                required={!contacts?.length}
              />
            </div>
            {connections?.length ? (
              <div className="space-y-1.5">
                <Label>Connection</Label>
                <Select value={connectionId} onValueChange={setConnectionId}>
                  <SelectTrigger className="w-full" aria-label="Call connection">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {connections.map((connection) => (
                      <SelectItem key={connection.id} value={connection.id}>
                        {connection.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">
                <PhoneCallIcon className="size-4" />
                Start call
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <DetailSheet
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setSelectedId(null);
        }}
        title={selected?.customerName ?? "Call"}
        description={selected ? `${selected.direction.toLowerCase()} · ${selected.connection}` : undefined}
        footer={
          selected ? (
            <div className="flex flex-wrap justify-end gap-2">
              {showConversation(selected) ? (
                <Button variant="outline" onClick={() => openConversation(selected)}>
                  <MessageCircleIcon className="size-4" />
                  Open conversation
                </Button>
              ) : null}
              {isLiveCall(selected) && onEndCall ? (
                <Button onClick={() => void onEndCall(selected)}>
                  <PhoneIcon className="size-4" />
                  End call
                </Button>
              ) : canStart ? (
                <Button
                  onClick={() =>
                    openDial({
                      contactName: selected.customerName,
                      phone: selected.phone,
                      connectionLabel: selected.connection,
                      connectionId: selected.connectionId,
                    })
                  }
                >
                  <PhoneCallIcon className="size-4" />
                  Call back
                </Button>
              ) : null}
            </div>
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone={statusTone(selected.status)}>{callStatusLabel(selected.status)}</Pill>
              {selected.agent ? <span className="text-xs text-muted-foreground">{selected.agent}</span> : null}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Phone</p>
                <p className="mt-1 text-sm">{selected.phone}</p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Duration</p>
                <p className="mt-1 text-sm">{formatCallDuration(selected.durationSeconds)}</p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Started</p>
                <p className="mt-1 text-xs text-muted-foreground">{formatCallTime(selected.startedAt, true)}</p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Connection</p>
                <p className="mt-1 break-words text-xs text-muted-foreground">{selected.connection}</p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Direction</p>
                <p className="mt-1 text-sm capitalize">{selected.direction.toLowerCase()}</p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Handled by</p>
                <p className="mt-1 text-sm">{selected.agent || "Unassigned"}</p>
              </div>
              {selected.provider ? (
                <div>
                  <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Provider</p>
                  <p className="mt-1 text-sm capitalize">{selected.provider.toLowerCase().replace(/_/g, " ")}</p>
                </div>
              ) : null}
              {selected.fromPhone ? (
                <div>
                  <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">From</p>
                  <p className="mt-1 text-sm">{selected.fromPhone}</p>
                </div>
              ) : null}
              {selected.toPhone ? (
                <div>
                  <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">To</p>
                  <p className="mt-1 text-sm">{selected.toPhone}</p>
                </div>
              ) : null}
              {selected.answeredAt ? (
                <div>
                  <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Answered</p>
                  <p className="mt-1 text-xs text-muted-foreground">{formatCallTime(selected.answeredAt, true)}</p>
                </div>
              ) : null}
              {selected.endedAt ? (
                <div>
                  <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Ended</p>
                  <p className="mt-1 text-xs text-muted-foreground">{formatCallTime(selected.endedAt, true)}</p>
                </div>
              ) : null}
            </div>
            {selected.notes ? (
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Notes</p>
                <p className="mt-1.5 text-sm leading-5 text-muted-foreground">{selected.notes}</p>
              </div>
            ) : null}
            {selected.errorMessage ? (
              <p className="break-words rounded-md bg-status-danger-soft p-3 text-xs text-destructive">
                {selected.errorMessage}
              </p>
            ) : null}
            {slots?.detailExtra?.(selected)}
          </div>
        ) : null}
      </DetailSheet>

      {slots?.extraDialogs}
    </PageLayout>
  );
}
