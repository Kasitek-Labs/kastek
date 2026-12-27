import * as React from "react";
import {
  MessageCircle,
  Phone,
  PhoneCall,
  PhoneIncoming,
  PhoneOutgoing,
  Plus,
  SearchX,
} from "@/shared/icons";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@kasitek-labs/ui/table";

import {
  LabDetailSheet,
  LabEmptyState,
  LabPage,
  LabPageLayout,
  LabPill,
  LabSearch,
  LabTableSurface,
  LabStatStrip,
} from "@/shared/components/lab-page";
import {
  formatConversationTime,
  formatDuration,
} from "@/shared/lib/format";
import {
  growthCalls,
  growthContacts,
  type GrowthCall,
} from "../../data/growth-data";

type CallFilter = "all" | "live" | "missed" | "completed";

const filters: { value: CallFilter; label: string }[] = [
  { value: "all", label: "All calls" },
  { value: "live", label: "Live" },
  { value: "missed", label: "Missed" },
  { value: "completed", label: "Completed" },
];

function statusTone(status: GrowthCall["status"]) {
  if (status === "COMPLETED") return "success" as const;
  if (status === "ACTIVE" || status === "RINGING") return "info" as const;
  if (status === "MISSED" || status === "FAILED") return "danger" as const;
  return "neutral" as const;
}

function statusLabel(status: GrowthCall["status"]) {
  return status.charAt(0) + status.slice(1).toLowerCase();
}

export function CallsPage() {
  const navigate = useNavigate();
  const [calls, setCalls] = React.useState<GrowthCall[]>(growthCalls);
  const [filter, setFilter] = React.useState<CallFilter>("all");
  const [direction, setDirection] = React.useState("all");
  const [query, setQuery] = React.useState("");
  const [selected, setSelected] = React.useState<GrowthCall | null>(null);
  const [dialOpen, setDialOpen] = React.useState(false);
  const [contactName, setContactName] = React.useState(growthContacts[0]?.name ?? "");
  const [connection, setConnection] = React.useState("Business phone");

  const filtered = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    return calls.filter((call) => {
      if (filter === "live" && !["ACTIVE", "RINGING"].includes(call.status)) return false;
      if (filter === "missed" && call.status !== "MISSED") return false;
      if (filter === "completed" && call.status !== "COMPLETED") return false;
      if (direction !== "all" && call.direction !== direction) return false;
      if (!needle) return true;
      return [call.customerName, call.phone, call.agent, call.connection]
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
  }, [calls, direction, filter, query]);

  const total = calls.length;
  const inbound = calls.filter((call) => call.direction === "INBOUND").length;
  const outbound = calls.filter((call) => call.direction === "OUTBOUND").length;
  const missed = calls.filter((call) => call.status === "MISSED").length;

  function startCall(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const contact = growthContacts.find((item) => item.name === contactName);
    if (!contact) return;
    const call: GrowthCall = {
      id: `call_${Date.now()}`,
      customerName: contact.name,
      phone: contact.phone,
      direction: "OUTBOUND",
      status: "ACTIVE",
      agent: "You",
      connection,
      startedAt: new Date().toISOString(),
      durationSeconds: 0,
      notes: "Call started from the lab.",
    };
    setCalls((current) => [call, ...current]);
    setDialOpen(false);
    setSelected(call);
    toast.success(`Calling ${contact.name}…`);
  }

  function endCall(call: GrowthCall) {
    const updated: GrowthCall = { ...call, status: "COMPLETED", durationSeconds: 64 };
    setCalls((current) =>
      current.map((item) => (item.id === call.id ? updated : item)),
    );
    setSelected(updated);
    toast.success("Call ended.");
  }

  return (
    <LabPageLayout>
      <LabPage
        title="Calls"
        description="Inbound and outbound calls across your connected numbers."
        actions={
          <Button onClick={() => setDialOpen(true)}>
            <PhoneCall className="size-4" />
            Start call
          </Button>
        }
        toolbar={
          <>
            <nav className="lab-tabs" aria-label="Call views">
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
                    {item.value === "all"
                      ? total
                      : item.value === "live"
                        ? calls.filter((call) => ["ACTIVE", "RINGING"].includes(call.status)).length
                        : item.value === "missed"
                          ? missed
                          : calls.filter((call) => call.status === "COMPLETED").length}
                  </span>
                </Button>
              ))}
            </nav>
            <div className="lab-toolbar">
              <LabSearch
                value={query}
                onChange={setQuery}
                placeholder="Search calls…"
                ariaLabel="Search calls"
              />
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
              <span className="ml-auto text-[11px] text-muted-foreground">
                {filtered.length} shown
              </span>
            </div>
          </>
        }
        summary={
          <LabStatStrip
          items={[
            { label: "Total calls", value: total },
            { label: "Inbound", value: inbound },
            { label: "Outbound", value: outbound },
            { label: "Missed", value: missed },
          ]}
        />
        }
      >
      <LabTableSurface footer={`${filtered.length} ${filtered.length === 1 ? "call" : "calls"}`}>
        {filtered.length ? (
          <div className="lab-data-table-wrap">
            <Table className="lab-data-table">
              <TableHeader>
                <TableRow>
                  <TableHead>Contact</TableHead>
                  <TableHead>Direction</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Connection</TableHead>
                  <TableHead>Duration</TableHead>
                  <TableHead>Started</TableHead>
                  <TableHead aria-label="Open" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((call) => (
                  <TableRow key={call.id} className="is-clickable" onClick={() => setSelected(call)}>
                    <TableCell className="whitespace-normal">
                      <Button
                        type="button"
                        variant="ghost"
                        className="lab-cell-title h-auto justify-start whitespace-normal rounded-none bg-transparent p-0 text-left text-[13px] leading-[20px] font-medium hover:bg-transparent hover:text-[var(--kt-accent)]"
                        onClick={(event) => {
                          event.stopPropagation();
                          setSelected(call);
                        }}
                      >
                        {call.customerName}
                      </Button>
                      <div className="lab-secondary">{call.phone}</div>
                    </TableCell>
                    <TableCell className="whitespace-normal text-xs text-muted-foreground">
                      {call.direction === "INBOUND" ? "Inbound" : "Outbound"}
                    </TableCell>
                    <TableCell>
                      <LabPill tone={statusTone(call.status)}>{statusLabel(call.status)}</LabPill>
                    </TableCell>
                    <TableCell className="whitespace-normal">{call.connection}</TableCell>
                    <TableCell className="lab-cell-num">{formatDuration(call.durationSeconds)}</TableCell>
                    <TableCell className="whitespace-normal text-xs text-muted-foreground">
                      {formatConversationTime(call.startedAt)}
                    </TableCell>
                    <TableCell className="lab-cell-actions text-muted-foreground">→</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          <LabEmptyState
            icon={SearchX}
            title="No matching calls"
            description="Try a different search or filter."
            action={
              <Button
                variant="outline"
                onClick={() => {
                  setQuery("");
                  setDirection("all");
                  setFilter("all");
                }}
              >
                Clear filters
              </Button>
            }
          />
        )}
      </LabTableSurface>
      </LabPage>

      <Dialog open={dialOpen} onOpenChange={setDialOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Start call</DialogTitle>
            <DialogDescription>Choose a contact and connection.</DialogDescription>
          </DialogHeader>
          <form onSubmit={startCall} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Contact</Label>
              <Select value={contactName} onValueChange={setContactName}>
                <SelectTrigger className="w-full" aria-label="Call contact">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {growthContacts.map((contact) => (
                    <SelectItem key={contact.id} value={contact.name}>
                      {contact.name} · {contact.phone}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Connection</Label>
              <Select value={connection} onValueChange={setConnection}>
                <SelectTrigger className="w-full" aria-label="Call connection">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Business phone">Business phone</SelectItem>
                  <SelectItem value="WhatsApp">WhatsApp</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">
                <PhoneCall className="size-4" />
                Start call
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <LabDetailSheet
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        title={selected?.customerName ?? "Call"}
        description={selected ? `${selected.direction.toLowerCase()} · ${selected.connection}` : undefined}
        footer={
          selected ? (
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  setSelected(null);
                  navigate("/growth/inbox");
                  toast.info("Opening conversations.");
                }}
              >
                <MessageCircle className="size-4" />
                Open conversation
              </Button>
              {["ACTIVE", "RINGING"].includes(selected.status) ? (
                <Button onClick={() => endCall(selected)}>
                  <Phone className="size-4" />
                  End call
                </Button>
              ) : (
                <Button
                  onClick={() => {
                    setDialOpen(true);
                    setContactName(selected.customerName);
                    setConnection(selected.connection);
                  }}
                >
                  <PhoneCall className="size-4" />
                  Call back
                </Button>
              )}
            </div>
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <LabPill tone={statusTone(selected.status)}>{statusLabel(selected.status)}</LabPill>
              <span className="text-xs text-muted-foreground">{selected.agent}</span>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
                  Phone
                </p>
                <p className="mt-1 text-sm">{selected.phone}</p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
                  Duration
                </p>
                <p className="mt-1 text-sm">{formatDuration(selected.durationSeconds)}</p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
                  Started
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {formatConversationTime(selected.startedAt)}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
                  Connection
                </p>
                <p className="mt-1 text-xs text-muted-foreground">{selected.connection}</p>
              </div>
            </div>
            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
                Notes
              </p>
              <p className="mt-1.5 text-sm leading-5 text-muted-foreground">
                {selected.notes || "No notes yet."}
              </p>
            </div>
          </div>
        ) : null}
      </LabDetailSheet>
    </LabPageLayout>
  );
}
