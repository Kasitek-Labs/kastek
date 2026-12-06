"use client";

import { Link } from "react-router-dom";
import { useListWorkspaceReports } from "@workspace/api-client-react";
import { Layout } from "@/components/layout";
import { ProtectedRoute } from "@/lib/auth";
import { TENANT_ROUTE_ACCESS } from "@/lib/tenant-access";
import { Progress } from "@kasitek-labs/ui/progress";
import { Skeleton } from "@kasitek-labs/ui/skeleton";
import { EmptyPanel, PageHeader, StatusBadge, WorkspacePage } from "@/components/engagement-ui";
import { useWorkspaceHref } from "@/lib/embedded-workspace";

function completion(completed: number, total: number) {
  if (!total) return 0;
  return Math.round((completed / total) * 100);
}

export default function WorkspaceReportsScreen() {
  const { data, isLoading, error } = useListWorkspaceReports();
  const workspaceHref = useWorkspaceHref();
  const totalPeriods = (data ?? []).reduce((sum, campaign) => sum + campaign.metricCount, 0);

  return (
    <ProtectedRoute allowedRoles={TENANT_ROUTE_ACCESS.reports}>
      <Layout>
        <WorkspacePage>
          <PageHeader title="Reports" description="Campaign performance by period." />
          {error ? (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {error instanceof Error ? error.message : "Could not load reports."}
            </p>
          ) : null}
          {isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          ) : data?.length ? (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">
                {data.length} {data.length === 1 ? "campaign" : "campaigns"} · {totalPeriods} reporting {totalPeriods === 1 ? "period" : "periods"}
              </p>
              <div className="divide-y divide-border border-y border-border">
                {data.map((campaign) => {
                  const percent = completion(campaign.completedCount, campaign.deliverableCount);
                  return (
                    <Link
                      key={campaign.id}
                      to={workspaceHref(`/reports/${campaign.id}`)}
                      className="flex flex-col gap-3 py-4 transition-colors hover:bg-muted/30 md:flex-row md:items-center md:justify-between md:gap-6 md:px-2"
                    >
                      <div className="min-w-0 md:flex-1">
                        <p className="font-medium">{campaign.name}</p>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {campaign.completedCount} of {campaign.deliverableCount} deliverables complete
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-5">
                        <div className="w-32">
                          <Progress value={percent} className="h-1.5" />
                          <p className="mt-1 text-xs text-muted-foreground">{percent}%</p>
                        </div>
                        <span className="text-sm text-muted-foreground">
                          {campaign.metricCount} {campaign.metricCount === 1 ? "period" : "periods"}
                        </span>
                        <StatusBadge status={campaign.status} />
                      </div>
                    </Link>
                  );
                })}
              </div>
            </div>
          ) : (
            <EmptyPanel
              title="No reports yet"
              description="Create a campaign and record its results."
              action={<Link to={workspaceHref("/campaigns")} className="text-sm font-medium underline underline-offset-4">Go to campaigns</Link>}
            />
          )}
        </WorkspacePage>
      </Layout>
    </ProtectedRoute>
  );
}
