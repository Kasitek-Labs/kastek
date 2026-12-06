"use client";

import { Link, useParams } from "react-router-dom";
import { useGetAgencyClientSummary } from "@workspace/api-client-react";
import { Badge } from "@kasitek-labs/ui/badge";
import { Skeleton } from "@kasitek-labs/ui/skeleton";
import { useWorkspaceHref } from "@/lib/embedded-workspace";
import { EmptyPanel, formatBudget, formatDate, formatDateTime, PageHeader, StatCard, StatusBadge, WorkspacePage } from "@/components/engagement-ui";

export default function AgencyClientOverview() {
  const params = useParams();
  const businessId = params.id ?? "";
  const { data, isLoading } = useGetAgencyClientSummary(businessId, { enabled: !!businessId });
  const workspaceHref = useWorkspaceHref();

  if (isLoading || !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  return (
    <WorkspacePage>
      <PageHeader
        title="Overview"
        description="What needs attention for this client."
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Active campaigns" value={data.summary.activeCampaigns} />
        <StatCard label="Awaiting approval" value={data.summary.pendingApprovals} />
        <StatCard label="Changes requested" value={data.summary.changesRequested} />
        <StatCard label="Due this week" value={data.summary.dueSoon} />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.15fr_0.85fr]">
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Campaigns</h2>
            <Link to={workspaceHref("/campaigns")} className="text-sm text-muted-foreground hover:text-foreground">View all</Link>
          </div>
          {data.campaigns.length ? (
            <div className="divide-y divide-border border-y border-border">
              {data.campaigns.map((campaign) => (
                <Link key={campaign.id} to={workspaceHref(`/campaigns/${campaign.id}`)} className="flex flex-wrap items-center justify-between gap-3 py-3 hover:bg-muted/30">
                  <div className="min-w-0">
                    <p className="font-medium">{campaign.name}</p>
                    <p className="mt-1 text-sm text-muted-foreground">{formatDate(campaign.startDate)} – {formatDate(campaign.endDate)} · {formatBudget(campaign.budgetMinor, campaign.currency)}</p>
                  </div>
                  <div className="flex items-center gap-2"><span className="text-sm text-muted-foreground">{campaign.pendingApprovalCount} waiting</span><StatusBadge status={campaign.status} /></div>
                </Link>
              ))}
            </div>
          ) : <EmptyPanel title="No campaigns yet" action={<Link to={workspaceHref("/campaigns")} className="text-sm font-medium underline underline-offset-4">Create a campaign</Link>} />}
        </section>
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Business profile</h2>
            <Link to={workspaceHref("/brief")} className="text-sm text-muted-foreground hover:text-foreground">Open</Link>
          </div>
          {data.brief.businessSummary ? (
            <div className="rounded-lg border border-border bg-card p-5 text-sm">
              <p className="whitespace-pre-wrap text-muted-foreground">{data.brief.businessSummary}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {data.brief.channels.map((channel) => <Badge key={channel} variant="outline">{channel}</Badge>)}
              </div>
            </div>
          ) : <EmptyPanel title="Business profile is empty" description="Add the client context before planning work." action={<Link to={workspaceHref("/brief")} className="text-sm font-medium underline underline-offset-4">Open business profile</Link>} />}
        </section>
      </div>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Awaiting approval</h2>
          <Link to={workspaceHref("/approvals")} className="text-sm text-muted-foreground hover:text-foreground">View all</Link>
        </div>
        {data.approvals.length ? (
          <div className="divide-y divide-border border-y border-border">
            {data.approvals.map((approval) => (
              <Link key={approval.id} to={workspaceHref(`/work/${approval.id}`)} className="flex flex-wrap items-center justify-between gap-3 py-3 hover:bg-muted/30">
                <div><p className="font-medium">{approval.title}</p><p className="mt-1 text-sm text-muted-foreground">{approval.campaignName || "Standalone"}</p></div>
                <StatusBadge status={approval.status} />
              </Link>
            ))}
          </div>
        ) : <p className="rounded-lg border border-border bg-card p-5 text-sm text-muted-foreground">Nothing awaiting approval.</p>}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Recent activity</h2>
        {data.activity.length ? (
          <div className="divide-y divide-border border-y border-border">
            {data.activity.map((entry) => (
              <div key={entry.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm">
                <span>{entry.action.replaceAll(/[._]/g, " ")}</span>
                <span className="text-xs text-muted-foreground">{formatDateTime(entry.createdAt)}</span>
              </div>
            ))}
          </div>
        ) : <p className="rounded-lg border border-border bg-card p-5 text-sm text-muted-foreground">No activity yet.</p>}
      </section>
    </WorkspacePage>
  );
}
