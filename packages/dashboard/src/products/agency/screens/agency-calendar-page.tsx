import * as React from "react";
import { Link } from "react-router";
import { Button } from "@kasitek-labs/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { LabPage, LabPageLayout, LabPill, LabStatGrid, LabStatCard } from "@/shared/components/lab-page";
import { CalendarDays, ChevronLeft, ChevronRight } from "@/shared/icons";
import { readScopeSnapshot } from "@/shared/marketing/marketing-store";
import { currentReviewStage } from "@/shared/marketing/editorial";
import { dayAt } from "@/shared/marketing/lab-state";
import { resolveTimeZone } from "@/shared/lib/timezone";
import { useDemoStore } from "@/shared/store/demo-store";

function shiftMonth(month: string, delta: number) {
  const parsed = Date.parse(month + "-01T00:00:00Z");
  if (!Number.isFinite(parsed)) return month;
  const date = new Date(parsed);
  date.setUTCMonth(date.getUTCMonth() + delta);
  return date.toISOString().slice(0, 7);
}

export function AgencyCalendarPage() {
  const { activeOrg, activeClients, activeMembership } = useDemoStore();
  const zone = resolveTimeZone(activeOrg.timezone);
  const today = dayAt(Date.now(), zone);
  const [month, setMonth] = React.useState(today.slice(0, 7));
  const [selectedClient, setSelectedClient] = React.useState("all");
  const reviewerClientId = activeMembership?.role === "reviewer" ? activeMembership.clientId : undefined;
  const clients = activeClients.filter((client) => !reviewerClientId || client.id === reviewerClientId);
  const visibleClients = clients.filter((client) => selectedClient === "all" || client.id === selectedClient);

  const allRows = visibleClients.flatMap((client) => {
    const state = readScopeSnapshot(`kasitek-lab:marketing:agency:${client.id}`);
    const clientZone = resolveTimeZone(client.timezone ?? activeOrg.timezone);
    return state.deliverables
      .filter((item) => {
        if (!item.scheduledDate) return false;
        if (!reviewerClientId) return true;
        if (item.status === "draft") return false;
        if (item.status === "needs_review")
          return currentReviewStage(state.library.policy, item) === "client";
        return true;
      })
      .map((item) => ({
        id: `${client.id}:${item.id}`,
        clientId: client.id,
        clientName: client.name,
        date: item.scheduledDate,
        time: item.scheduledTime || "—",
        timezone: clientZone,
        title: item.title,
        channel: item.channelLabel,
        status: item.status,
        owner: item.owner,
        scheduleState: ["approved", "scheduled", "preloaded", "live", "published"].includes(
          item.status,
        )
          ? ("confirmed" as const)
          : ("tentative" as const),
        href: `/agency/clients/${client.id}/content?edit=${encodeURIComponent(item.id)}`,
      }));
  }).sort((left, right) => (left.date + left.time).localeCompare(right.date + right.time));
  const rows = allRows.filter((item) => item.date.startsWith(month));
  const nextItem = allRows.find((item) => item.date >= today);

  const grouped = new Map<string, typeof rows>();
  for (const row of rows) grouped.set(row.date, [...(grouped.get(row.date) ?? []), row]);

  return (
    <LabPageLayout>
      <LabPage
        title="Calendar"
        description={`Cross-client schedule for ${activeOrg.name} · ${month}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="icon" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}>
              <ChevronLeft className="size-4" />
            </Button>
            <Button variant="outline" size="sm" onClick={() => setMonth(today.slice(0, 7))}>
              This month
            </Button>
            <Button variant="outline" size="icon" aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}>
              <ChevronRight className="size-4" />
            </Button>
          </div>
        }
        toolbar={
          <div className="flex flex-wrap items-center gap-2">
            <Select value={selectedClient} onValueChange={setSelectedClient}>
              <SelectTrigger aria-label="Client filter" className="h-9 px-2 text-xs">
                <SelectValue placeholder="All clients" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All clients</SelectItem>
                {clients.map((client) => (
                  <SelectItem key={client.id} value={client.id}>
                    {client.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="text-xs text-muted-foreground">
              {rows.length} scheduled item{rows.length === 1 ? "" : "s"} in {month}
            </span>
          </div>
        }
        summary={
          <LabStatGrid>
            <LabStatCard label="Clients in view" value={visibleClients.length} hint={reviewerClientId ? "Assigned client only" : "Permission-scoped agency roster"} />
            <LabStatCard label="Scheduled" value={rows.length} hint={month} />
            <LabStatCard
              label="Next item"
              value={nextItem ? `${nextItem.date} · ${nextItem.time}` : "—"}
              hint={nextItem ? `${nextItem.title} · ${nextItem.clientName}` : "Nothing upcoming"}
            />
          </LabStatGrid>
        }
      >
        {clients.length === 0 ? (
          <div className="lab-glass-card text-sm text-muted-foreground">No clients yet.</div>
        ) : rows.length === 0 ? (
          <div className="lab-glass-card flex items-center gap-2 text-sm text-muted-foreground">
            <CalendarDays className="size-4" /> No scheduled content in {month}.
          </div>
        ) : (
          <div className="space-y-3">
            {[...grouped.entries()].map(([date, items]) => (
              <section key={date} className="lab-glass-card space-y-2">
                <h2 className="text-sm font-semibold">{date}</h2>
                <div className="divide-y rounded-lg border">
                  {items.map((item) => (
                    <Link
                      key={item.id}
                      to={item.href}
                      className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs hover:bg-secondary/40"
                    >
                      <span className="min-w-0">
                        <strong className="block truncate text-foreground">{item.title}</strong>
                        <span className="text-muted-foreground">
                          {item.clientName} · {item.channel} · {item.owner}
                        </span>
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="text-muted-foreground">{item.time} {item.timezone}</span>
                        <LabPill tone={item.scheduleState === "confirmed" ? "success" : "warning"}>
                          {item.scheduleState === "confirmed" ? "Confirmed" : "Tentative"}
                        </LabPill>
                        <LabPill tone={item.status === "published" || item.status === "live" ? "success" : item.status === "needs_review" ? "warning" : "neutral"}>
                          {item.status.replaceAll("_", " ")}
                        </LabPill>
                      </span>
                    </Link>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </LabPage>
    </LabPageLayout>
  );
}
