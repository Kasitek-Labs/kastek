"use client";

import { useState } from "react";
import { Link } from "react-router-dom";
import { useListWorkspaceDeliverables } from "@workspace/api-client-react";
import { Layout } from "@/components/layout";
import { ProtectedRoute } from "@/lib/auth";
import { TENANT_ROUTE_ACCESS } from "@/lib/tenant-access";
import { Skeleton } from "@kasitek-labs/ui/skeleton";
import { EmptyPanel, FilterButton, formatDate, PageHeader, StatusBadge, WorkspacePage } from "@/components/engagement-ui";
import { useWorkspaceHref } from "@/lib/embedded-workspace";

const FILTERS = [
  ["client_review", "Awaiting approval"],
  ["changes_requested", "Changes requested"],
  ["approved", "Approved"],
] as const;

const EMPTY = {
  client_review: {
    title: "Nothing awaiting approval",
    description: "Submitted work will appear here.",
  },
  changes_requested: {
    title: "No changes requested",
    description: "Work the client sends back will appear here.",
  },
  approved: {
    title: "No approved work yet",
    description: "Approved work will appear here.",
  },
} as const;

export default function WorkspaceApprovalsScreen() {
  const [status, setStatus] = useState<string>("client_review");
  const workspaceHref = useWorkspaceHref();
  const { data, isLoading, error } = useListWorkspaceDeliverables();

  const counts = new Map<string, number>();
  for (const deliverable of data ?? []) {
    counts.set(deliverable.status, (counts.get(deliverable.status) ?? 0) + 1);
  }
  const visible = (data ?? []).filter((deliverable) => deliverable.status === status);
  const empty = EMPTY[status as keyof typeof EMPTY] ?? EMPTY.client_review;

  return (
    <ProtectedRoute allowedRoles={TENANT_ROUTE_ACCESS.approvals}>
      <Layout>
        <WorkspacePage>
          <PageHeader
            title="Approvals"
            description="Work waiting on a decision."
          />

          {error ? (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {error instanceof Error ? error.message : "Could not load approvals."}
            </p>
          ) : null}

          {isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2" role="group" aria-label="Filter approvals by status">
                {FILTERS.map(([value, label]) => (
                  <FilterButton key={value} active={status === value} onClick={() => setStatus(value)}>
                    {label}
                    <span className="ml-2 text-xs opacity-70">{counts.get(value) ?? 0}</span>
                  </FilterButton>
                ))}
              </div>
              {visible.length ? (
                <div className="divide-y divide-border border-y border-border">
                  {visible.map((deliverable) => (
                    <Link
                      key={deliverable.id}
                      to={workspaceHref(`/work/${deliverable.id}`)}
                      className="flex flex-col gap-2 py-4 transition-colors hover:bg-muted/30 md:flex-row md:items-center md:justify-between md:gap-6 md:px-2"
                    >
                      <div className="min-w-0">
                        <p className="font-medium">{deliverable.title}</p>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {deliverable.campaignName || "No campaign"}
                          {deliverable.channel ? ` · ${deliverable.channel}` : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-4">
                        <span className="text-sm text-muted-foreground">{formatDate(deliverable.dueAt)}</span>
                        <StatusBadge status={deliverable.status} />
                      </div>
                    </Link>
                  ))}
                </div>
              ) : (
                <EmptyPanel title={empty.title} description={empty.description} />
              )}
            </div>
          )}
        </WorkspacePage>
      </Layout>
    </ProtectedRoute>
  );
}
