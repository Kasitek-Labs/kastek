"use client";

import { Link } from "react-router-dom";
import { useListWorkspaceDeliverables, type EngagementDeliverable } from "@workspace/api-client-react";
import { Skeleton } from "@kasitek-labs/ui/skeleton";
import { EmptyPanel, formatDate, PageHeader, StatusBadge } from "@/components/engagement-ui";
import { ClientPortalPage } from "@/components/client-portal-shell";

function ApprovalRow({ item }: { item: EngagementDeliverable }) {
  return (
    <Link
      to={`/approvals/${item.id}`}
      className="flex flex-col gap-2 py-4 transition-colors hover:bg-muted/30 md:flex-row md:items-center md:justify-between md:gap-6 md:px-2"
    >
      <div className="min-w-0">
        <p className="font-medium">{item.title}</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {item.campaignName || "No campaign"}
          {item.channel ? ` · ${item.channel}` : ""}
        </p>
      </div>
      <div className="flex items-center gap-4">
        <span className="text-sm text-muted-foreground">{formatDate(item.dueAt)}</span>
        <StatusBadge status={item.status} />
      </div>
    </Link>
  );
}

export default function ClientPortalApprovals() {
  const { data, isLoading, error } = useListWorkspaceDeliverables();
  const pending = (data ?? [])
    .filter((item) => item.status === "client_review")
    .sort((left, right) => {
      const leftDue = left.dueAt ? new Date(left.dueAt).getTime() : Number.POSITIVE_INFINITY;
      const rightDue = right.dueAt ? new Date(right.dueAt).getTime() : Number.POSITIVE_INFINITY;
      return leftDue - rightDue;
    });

  return (
    <ClientPortalPage>
      <PageHeader
        title="Approvals"
        description="Work waiting for your decision."
      />

      {error ? (
        <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          {error instanceof Error ? error.message : "Could not load your approvals."}
        </p>
      ) : null}

      {isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : pending.length ? (
        <div className="divide-y divide-border border-y border-border">
          {pending.map((item) => <ApprovalRow key={item.id} item={item} />)}
        </div>
      ) : (
        <EmptyPanel
          title="Nothing waiting for you"
          description="New work will appear here."
        />
      )}
    </ClientPortalPage>
  );
}
