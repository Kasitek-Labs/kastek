"use client";

import { Link } from "react-router-dom";
import { useGetAgencyContent, type AgencyContentItem } from "@workspace/api-client-react";
import { Badge } from "@kasitek-labs/ui/badge";
import { Skeleton } from "@kasitek-labs/ui/skeleton";
import { AgencyShell } from "@/components/agency-shell";
import {
  EmptyPanel,
  formatDate,
  PageHeader,
  StatCard,
  StatusBadge,
} from "@/components/engagement-ui";

function ContentRow({ item }: { item: AgencyContentItem }) {
  return (
    <Link
      to={`/clients/${encodeURIComponent(item.workspaceId)}/content`}
      className="flex flex-wrap items-center justify-between gap-3 py-3 transition-colors hover:bg-muted/30"
    >
      <div className="min-w-0">
        <p className="truncate font-medium">{item.title}</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {item.clientName}
          {item.campaignName ? ` · ${item.campaignName}` : ""}
          {item.publishAt ? ` · ${formatDate(item.publishAt)}` : ""}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <Badge variant="outline" className="capitalize">
          {item.type.replaceAll("_", " ")}
        </Badge>
        <StatusBadge status={item.status} />
      </div>
    </Link>
  );
}

export default function AgencyContentScreen() {
  const { data, isLoading, error } = useGetAgencyContent();

  return (
    <AgencyShell mode="agency">
      <div className="space-y-8 p-4 sm:p-8">
        <PageHeader
          title="Content"
          description="Upcoming content and approvals across clients."
        />

        {error ? (
          <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
            {error instanceof Error ? error.message : "Could not load content."}
          </p>
        ) : null}

        {isLoading || !data ? (
          <div className="space-y-4">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-3">
              <StatCard label="Awaiting approval" value={data.approvals.length} />
              <StatCard label="Scheduled" value={data.scheduled.length} />
              <StatCard
                label="Clients"
                value={new Set(data.items.map((item) => item.workspaceId)).size}
              />
            </div>

            <section className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-semibold">Awaiting approval</h2>
              </div>
              {data.approvals.length ? (
                <div className="divide-y divide-border border-y border-border">
                  {data.approvals.map((item) => (
                    <ContentRow key={item.id} item={item} />
                  ))}
                </div>
              ) : (
                <EmptyPanel title="No approvals waiting" />
              )}
            </section>

            <section className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-semibold">Upcoming</h2>
              </div>
              {data.scheduled.length ? (
                <div className="divide-y divide-border border-y border-border">
                  {data.scheduled.map((item) => (
                    <ContentRow key={item.id} item={item} />
                  ))}
                </div>
              ) : (
                <EmptyPanel title="No scheduled content" />
              )}
            </section>
          </>
        )}
      </div>
    </AgencyShell>
  );
}
