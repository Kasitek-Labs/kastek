"use client";

import { Link } from "react-router-dom";
import { CheckCircle2, Circle } from "lucide-react";
import { useGetAgencyApprovals, useGetAgencyOverview } from "@workspace/api-client-react";
import { AgencyShell } from "@/components/agency-shell";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyPanel, formatDate, formatDateTime, PageHeader, StatCard, StatusBadge } from "@/components/engagement-ui";

export default function AgencyOverviewScreen() {
  const overview = useGetAgencyOverview();
  const approvals = useGetAgencyApprovals();

  return (
    <AgencyShell mode="agency">
      <div className="space-y-8 p-4 sm:p-8">
        <PageHeader
          title="Overview"
          description="What needs attention across your clients."
          action={<Link to="/app/businesses" className="inline-flex h-9 items-center rounded-md border border-border px-4 text-sm font-medium hover:bg-muted">Clients</Link>}
        />

        {overview.error ? (
          <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
            {overview.error instanceof Error ? overview.error.message : "Could not load the overview."}
          </p>
        ) : null}

        {overview.isLoading ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
          </div>
        ) : overview.data ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard label="Clients" value={overview.data.overview.clients} />
              <StatCard label="Active campaigns" value={overview.data.overview.activeCampaigns} />
              <StatCard label="Awaiting approval" value={overview.data.overview.pendingApprovals} hint="Work blocked on a client decision" />
              <StatCard label="Due this week" value={overview.data.overview.dueSoon} />
            </div>

            {(() => {
              const steps = [
                { label: "Add your first client", done: overview.data!.overview.clients > 0, href: "/onboarding" },
                { label: "Create a campaign", done: overview.data!.overview.totalCampaigns > 0, href: "/app/businesses" },
                { label: "Add a deliverable", done: overview.data!.overview.totalDeliverables > 0, href: "/app/businesses" },
                { label: "Send work for approval", done: overview.data!.overview.completed > 0 || overview.data!.overview.pendingApprovals > 0, href: "/app/approvals" },
              ];
              if (steps.every((step) => step.done)) return null;
              return (
                <section className="rounded-lg border border-border bg-card p-5">
                  <h2 className="text-sm font-semibold">Get started</h2>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {steps.map((step) => (
                      <Link key={step.label} to={step.href} className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
                        {step.done ? <CheckCircle2 className="size-4 text-primary" /> : <Circle className="size-4" />}
                        {step.label}
                      </Link>
                    ))}
                  </div>
                </section>
              );
            })()}

            <div className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
              <section className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-xl font-semibold">Clients</h2>
                  <Link to="/app/businesses" className="text-sm text-muted-foreground hover:text-foreground">View all</Link>
                </div>
                {overview.data.clients.length ? (
                  <div className="divide-y divide-border border-y border-border">
                    {overview.data.clients.map((client) => (
                      <Link key={client.id} to={`/app/businesses/${encodeURIComponent(client.id)}`} className="flex flex-wrap items-center justify-between gap-3 py-4 transition-colors hover:bg-muted/30">
                        <div className="min-w-0">
                          <p className="font-medium">{client.displayName}</p>
                          <p className="mt-1 text-sm text-muted-foreground">
                            {client.activeCampaigns} active · {client.pendingApprovals} waiting · {client.dueSoon} due soon
                          </p>
                        </div>
                        <span className="text-sm text-muted-foreground">{client.lastActivityAt ? formatDate(client.lastActivityAt) : "No activity yet"}</span>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <EmptyPanel title="No clients yet" description="Create the first client workspace." action={<Link to="/onboarding" className="text-sm font-medium underline underline-offset-4">Create client</Link>} />
                )}
              </section>

              <section className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-xl font-semibold">Awaiting approval</h2>
                  <Link to="/app/approvals" className="text-sm text-muted-foreground hover:text-foreground">View all</Link>
                </div>
                {approvals.isLoading ? (
                  <Skeleton className="h-40 w-full" />
                ) : approvals.data?.length ? (
                  <div className="divide-y divide-border border-y border-border">
                    {approvals.data.slice(0, 6).map((approval) => (
                      <Link key={approval.id} to={`/app/businesses/${encodeURIComponent(approval.clientId)}`} className="block py-3 transition-colors hover:bg-muted/30">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium">{approval.title}</p>
                            <p className="mt-1 text-xs text-muted-foreground">{approval.clientName} · {approval.campaignName}</p>
                          </div>
                          <StatusBadge status={approval.status} />
                        </div>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <p className="rounded-lg border border-border bg-card p-5 text-sm text-muted-foreground">Nothing is waiting on a client decision.</p>
                )}
              </section>
            </div>

            <section className="space-y-4">
              <h2 className="text-xl font-semibold">Recent activity</h2>
              {overview.data.recentActivity.length ? (
                <div className="divide-y divide-border border-y border-border">
                  {overview.data.recentActivity.map((activity) => (
                    <div key={activity.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                      <div>
                        <p className="font-medium">{activity.clientName || "Client"}</p>
                        <p className="mt-1 text-muted-foreground">{activity.action.replaceAll(/[._]/g, " ")}</p>
                      </div>
                      <span className="text-xs text-muted-foreground">{formatDateTime(activity.createdAt)}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="rounded-lg border border-border bg-card p-5 text-sm text-muted-foreground">No activity yet.</p>
              )}
            </section>
          </>
        ) : null}
      </div>
    </AgencyShell>
  );
}
