import { Link } from "react-router";
import { AlertTriangle, CheckCircle2, ChevronRight, Clock, Link2Off } from "lucide-react";

import {
  LabPage,
  LabPageLayout,
  LabPill,
  LabStatCard,
  LabStatGrid,
} from "@/shared/components/lab-page";
import {
  evaluateCommitments,
  evaluateDeliveryExceptions,
} from "@/shared/marketing/agency-commitments";
import { readScopeSnapshot } from "@/shared/marketing/marketing-store";
import { readAgentsScope } from "@/shared/agents/persistence";
import { resolveTimeZone } from "@/shared/lib/timezone";

import { useDemoStore } from "@/shared/store/demo-store";
import { agencyClientStatusLabel } from "../data/clients";

type ExceptionItem = {
  id: string;
  severity: "danger" | "warning" | "info";
  clientName: string;
  category:
    | "Late approval"
    | "Publishing failure"
    | "Connection"
    | "Open approval"
    | "Agent approval";
  summary: string;
  href: string;
  actionLabel: string;
};

export function AgencyOverviewPage() {
  const store = useDemoStore();
  const agencyClients = store.sim.clients.filter(
    (client) => client.workspaceId === store.activeOrg.id,
  );
  const summaries = agencyClients.map((client) => {
    const scopeKey = `kasitek-lab:marketing:agency:${client.id}`;
    const state = readScopeSnapshot(scopeKey);
    const zone = resolveTimeZone(client.timezone ?? store.activeOrg.timezone);
    const commitments = evaluateCommitments(state, zone);
    const exceptions = evaluateDeliveryExceptions(state, zone);
    const primary = commitments[0];
    const agentsState = readAgentsScope(
      `kasitek-lab:agents:v1:agency:${store.activeOrg.id}:client:${client.id}`,
    );
    const agentPending = agentsState.runs.reduce(
      (count, run) =>
        count +
        run.actions.filter(
          (action) => action.status === "pending" && action.requiresApproval,
        ).length,
      0,
    );
    return {
      client,
      state,
      primary,
      commitments,
      exceptions,
      agentsState,
      agentPending,
    };
  });

  const totalPendingApprovals = summaries.reduce(
    (sum, s) => sum + s.exceptions.pendingReviews.length,
    0,
  );
  const totalOverdueApprovals = summaries.reduce(
    (sum, s) => sum + s.exceptions.overdueReviews.length,
    0,
  );
  const totalDeliveryIssues = summaries.reduce(
    (sum, s) => sum + s.exceptions.failedAttempts.length,
    0,
  );
  const totalConnectionIssues = summaries.reduce(
    (sum, s) => sum + s.exceptions.expiredOrDisconnected.filter((c) => c.status === "expired").length,
    0,
  );
  const totalOutstandingCreatives = summaries.reduce(
    (sum, s) => sum + (s.primary?.outstanding ?? 0),
    0,
  );
  const totalAgentApprovals = summaries.reduce((sum, s) => sum + s.agentPending, 0);

  const exceptionQueue: ExceptionItem[] = [];
  for (const s of summaries) {
    const base = `/agency/clients/${s.client.id}`;
    if (s.agentPending > 0) {
      exceptionQueue.push({
        id: `${s.client.id}:agent-pending`,
        severity: "warning",
        clientName: s.client.name,
        category: "Agent approval",
        summary: `${s.agentPending} agent action${s.agentPending === 1 ? "" : "s"} awaiting eligible approval in ${s.client.name}`,
        href: `${base}/agents?tab=approvals`,
        actionLabel: "Review",
      });
    }
    for (const attempt of s.exceptions.failedAttempts) {
      const item = s.state.deliverables.find((d) => d.id === attempt.deliverableId);
      exceptionQueue.push({
        id: `${s.client.id}:fail:${attempt.id}`,
        severity: "danger",
        clientName: s.client.name,
        category: "Publishing failure",
        summary: `${item?.title ?? "Deliverable"} (${attempt.destination}) is ${attempt.status}`,
        href: `${base}/content?view=publish`,
        actionLabel: "Recover",
      });
    }
    for (const conn of s.exceptions.expiredOrDisconnected.filter((c) => c.status === "expired")) {
      exceptionQueue.push({
        id: `${s.client.id}:conn:${conn.id}`,
        severity: "warning",
        clientName: s.client.name,
        category: "Connection",
        summary: `${conn.name} (${conn.selectedAccount}) access expired`,
        href: `${base}/settings`,
        actionLabel: "Reconnect",
      });
    }
    for (const item of s.exceptions.overdueReviews) {
      exceptionQueue.push({
        id: `${s.client.id}:overdue:${item.id}`,
        severity: "danger",
        clientName: s.client.name,
        category: "Late approval",
        summary: `${item.title} v${item.version} overdue since ${item.editorial?.due}`,
        href: `${base}/content?view=reviews`,
        actionLabel: "Review",
      });
    }
    const nonOverduePending = s.exceptions.pendingReviews.filter(
      (p) => !s.exceptions.overdueReviews.some((o) => o.id === p.id),
    );
    if (nonOverduePending.length > 0) {
      exceptionQueue.push({
        id: `${s.client.id}:pending`,
        severity: "info",
        clientName: s.client.name,
        category: "Open approval",
        summary: `${nonOverduePending.length} creative${nonOverduePending.length === 1 ? "" : "s"} awaiting review (${nonOverduePending[0].title})`,
        href: `${base}/content?view=reviews`,
        actionLabel: "Open reviews",
      });
    }
  }

  return (
    <LabPageLayout>
      <LabPage
        title="Agency Overview"
        description={`${store.activeOrg.name} · Cross-client approvals, commitments, publishing health, and account connections`}
      >
        <LabStatGrid>
          <LabStatCard
            label="Approvals waiting"
            value={totalPendingApprovals}
            hint={
              totalOverdueApprovals
                ? `${totalOverdueApprovals} overdue across clients`
                : "Across all client workspaces"
            }
          />
          <LabStatCard
            label="Outstanding creatives"
            value={totalOutstandingCreatives}
            hint="Current month commitments"
          />
          <LabStatCard
            label="Publishing exceptions"
            value={totalDeliveryIssues}
            hint="Failed, unknown, or held"
          />
          <LabStatCard
            label="Expired connections"
            value={totalConnectionIssues}
            hint="Needs reconnect per client"
          />
          <LabStatCard
            label="Agent approvals"
            value={totalAgentApprovals}
            hint="Across client agent workspaces"
          />
        </LabStatGrid>

        {/* Cross-client exceptions queue */}
        <section className="lab-section overflow-hidden" aria-label="Cross-client exceptions">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-[var(--lab-section-x)] py-3">
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                Exceptions requiring attention ({exceptionQueue.length})
              </h2>
              <p className="text-xs text-muted-foreground">
                Find blocked approvals, expired client accounts, and failed destinations without
                opening each workspace.
              </p>
            </div>
          </div>
          {exceptionQueue.length ? (
            <div className="divide-y">
              {exceptionQueue.map((ex) => (
                <div
                  key={ex.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-[var(--lab-section-x)] py-3 text-sm"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-2.5">
                    {ex.category === "Connection" ? (
                      <Link2Off className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    ) : ex.category === "Publishing failure" || ex.category === "Late approval" ? (
                      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" />
                    ) : (
                      <Clock className="mt-0.5 size-4 shrink-0 text-primary" />
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="font-medium text-foreground">{ex.clientName}</strong>
                        <LabPill tone={ex.severity}>{ex.category}</LabPill>
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">{ex.summary}</p>
                    </div>
                  </div>
                  <Link
                    to={ex.href}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                  >
                    {ex.actionLabel}
                    <ChevronRight className="size-3.5" />
                  </Link>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-2 px-[var(--lab-section-x)] py-6 text-sm text-muted-foreground">
              <CheckCircle2 className="size-4 text-emerald-600" />
              All client workspaces are clear of urgent exceptions.
            </div>
          )}
        </section>

        {/* Per-client retainer commitments & health */}
        <section className="lab-section overflow-hidden" aria-label="Client workspaces health">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-[var(--lab-section-x)] py-3">
            <h2 className="text-sm font-semibold text-foreground">
              Client retainer progress & connections ({summaries.length})
            </h2>
            <Link to="/agency/clients" className="text-xs font-medium text-primary hover:underline">
              All clients →
            </Link>
          </div>
          <div className="divide-y">
            {summaries.map(({ client, primary, exceptions, state }) => {
              const base = `/agency/clients/${client.id}`;
              const expiredCount = exceptions.expiredOrDisconnected.filter(
                (c) => c.status === "expired",
              ).length;
              const disconnectedCount = exceptions.expiredOrDisconnected.filter(
                (c) => c.status === "disconnected",
              ).length;
              const connectedCount = state.connections.filter(
                (c) => c.status === "connected",
              ).length;
              return (
                <div
                  key={client.id}
                  className="grid gap-3 px-[var(--lab-section-x)] py-3.5 text-xs md:grid-cols-[minmax(0,1.4fr)_150px_140px_150px_auto] md:items-center"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Link
                        to={`${base}/overview`}
                        className="text-sm font-semibold text-foreground hover:text-primary"
                      >
                        {client.name}
                      </Link>
                      <LabPill tone={client.status === "active" ? "success" : "neutral"}>
                        {agencyClientStatusLabel(client.status)}
                      </LabPill>
                    </div>
                    <div className="mt-0.5 text-muted-foreground">
                      {client.contactName} · {client.website}
                    </div>
                  </div>

                  <div>
                    <div className="font-medium text-foreground">
                      {primary ? `${primary.accepted} / ${primary.promised} accepted` : "No quota"}
                    </div>
                    <div className="text-muted-foreground">
                      {primary ? `${primary.outstanding} remaining` : "—"}
                    </div>
                  </div>

                  <div>
                    <div className="font-medium text-foreground">
                      {exceptions.pendingReviews.length} pending review
                    </div>
                    <div className="text-muted-foreground">
                      {exceptions.failedAttempts.length} publishing issues
                    </div>
                  </div>

                  <div>
                    <div className="font-medium text-foreground">
                      {connectedCount} connected
                    </div>
                    <div className="text-muted-foreground">
                      {expiredCount
                        ? `${expiredCount} expired`
                        : disconnectedCount
                          ? `${disconnectedCount} disconnected`
                          : "All active healthy"}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 md:justify-end">
                    <Link
                      to={`${base}/content?view=reviews`}
                      className="rounded-md border px-2.5 py-1 font-medium text-foreground hover:bg-muted/50"
                    >
                      Reviews
                    </Link>
                    <Link
                      to={`${base}/settings`}
                      className="rounded-md border px-2.5 py-1 font-medium text-foreground hover:bg-muted/50"
                    >
                      Connections
                    </Link>
                    <Link
                      to={`${base}/overview`}
                      className="rounded-md bg-primary/10 px-2.5 py-1 font-semibold text-primary hover:bg-primary/20"
                    >
                      Open
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </LabPage>
    </LabPageLayout>
  );
}
