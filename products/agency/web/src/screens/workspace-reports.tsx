"use client";

import { Link } from "react-router-dom";
import { useListWorkspaceReports } from "@workspace/api-client-react";
import { Layout } from "@/components/layout";
import { ProtectedRoute } from "@/lib/auth";
import { TENANT_ROUTE_ACCESS } from "@/lib/tenant-access";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyPanel, PageHeader, StatusBadge } from "@/components/engagement-ui";
import { useWorkspaceHref } from "@/lib/embedded-workspace";

export default function WorkspaceReportsScreen() {
  const { data, isLoading, error } = useListWorkspaceReports();
  const workspaceHref = useWorkspaceHref();

  return (
    <ProtectedRoute allowedRoles={TENANT_ROUTE_ACCESS.reports}>
      <Layout>
        <div className="space-y-8 p-4 sm:p-8">
          <PageHeader title="Reports" description="Campaign results and the numbers behind them." />
          {error ? (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {error instanceof Error ? error.message : "Could not load reports."}
            </p>
          ) : null}
          {isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
          ) : data?.length ? (
            <div className="divide-y divide-border border-y border-border">
              {data.map((campaign) => (
                <Link key={campaign.id} to={workspaceHref(`/reports/${campaign.id}`)} className="flex flex-wrap items-center justify-between gap-3 py-4 transition-colors hover:bg-muted/30">
                  <div className="min-w-0">
                    <p className="font-medium">{campaign.name}</p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {campaign.completedCount} of {campaign.deliverableCount} deliverables complete
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-sm text-muted-foreground">{campaign.metricCount} {campaign.metricCount === 1 ? "period" : "periods"}</span>
                    <StatusBadge status={campaign.status} />
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <EmptyPanel title="No reports yet" description="Create a campaign and record its results." action={<Link to="/campaigns" className="text-sm font-medium underline underline-offset-4">Go to campaigns</Link>} />
          )}
        </div>
      </Layout>
    </ProtectedRoute>
  );
}
