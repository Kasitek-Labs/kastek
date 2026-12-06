"use client";

import { useListClientReports } from "@workspace/api-client-react";
import { ProtectedRoute } from "@/lib/auth";
import { ClientLayout } from "@/components/client-layout";
import { Skeleton } from "@kasitek-labs/ui/skeleton";
import { EmptyPanel, PageHeader, StatusBadge } from "@/components/engagement-ui";

const METRICS = [
  ["impressions", "Impressions"],
  ["clicks", "Clicks"],
  ["leads", "Leads"],
  ["conversions", "Conversions"],
] as const;

export default function ClientReportsScreen() {
  const { data, isLoading, error } = useListClientReports();

  return (
    <ProtectedRoute audience="client">
      <ClientLayout>
        <div className="space-y-8">
          <PageHeader title="Reports" description="Campaign results shared with your workspace." />
          {error ? (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {error instanceof Error ? error.message : "Could not load reports."}
            </p>
          ) : null}
          {isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-32 w-full" />
              <Skeleton className="h-32 w-full" />
            </div>
          ) : data?.length ? (
            <div className="space-y-4">
              {data.map((campaign) => (
                <article key={campaign.id} className="rounded-lg border border-border bg-card p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="font-semibold">{campaign.name}</h2>
                      <p className="mt-1 text-sm text-muted-foreground">{campaign.objective || "No objective set."}</p>
                    </div>
                    <StatusBadge status={campaign.status} />
                  </div>
                  {campaign.metricCount ? (
                    <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                      {METRICS.map(([key, label]) => (
                        <div key={key}>
                          <dt className="text-sm text-muted-foreground">{label}</dt>
                          <dd className="mt-1 text-xl font-semibold">{String(campaign.latestMetrics[key] ?? 0)}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : (
                    <p className="mt-4 text-sm text-muted-foreground">No metrics recorded for this campaign.</p>
                  )}
                </article>
              ))}
            </div>
          ) : (
            <EmptyPanel title="No reports yet" description="Campaign reports will appear here." />
          )}
        </div>
      </ClientLayout>
    </ProtectedRoute>
  );
}
