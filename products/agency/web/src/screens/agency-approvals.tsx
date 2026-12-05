"use client";

import { Link } from "react-router-dom";
import { useGetAgencyApprovals } from "@workspace/api-client-react";
import { AgencyShell } from "@/components/agency-shell";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyPanel, formatDate, PageHeader, StatusBadge } from "@/components/engagement-ui";

export default function AgencyApprovalsScreen() {
  const { data, isLoading, error } = useGetAgencyApprovals();

  return (
    <AgencyShell mode="agency">
      <div className="space-y-8 p-4 sm:p-8">
        <PageHeader title="Approvals" description="Client decisions waiting across all client workspaces." />
        {error ? (
          <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
            {error instanceof Error ? error.message : "Could not load approvals."}
          </p>
        ) : null}
        {isLoading ? (
          <div className="space-y-3"><Skeleton className="h-20 w-full" /><Skeleton className="h-20 w-full" /></div>
        ) : data?.length ? (
          <div className="divide-y divide-border border-y border-border">
            {data.map((approval) => (
              <Link key={approval.id} to={`/app/businesses/${encodeURIComponent(approval.clientId)}`} className="flex flex-wrap items-center justify-between gap-3 py-4 transition-colors hover:bg-muted/30">
                <div className="min-w-0">
                  <p className="font-medium">{approval.title}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{approval.clientName} · {approval.campaignName}</p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-sm text-muted-foreground">{formatDate(approval.dueAt)}</span>
                  <StatusBadge status={approval.status} />
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <EmptyPanel title="No approvals waiting" description="Work sent for client review will appear here." />
        )}
      </div>
    </AgencyShell>
  );
}
