"use client";

import { useState } from "react";
import { Link } from "react-router-dom";
import { useListWorkspaceDeliverables } from "@workspace/api-client-react";
import { Layout } from "@/components/layout";
import { ProtectedRoute } from "@/lib/auth";
import { TENANT_ROUTE_ACCESS } from "@/lib/tenant-access";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyPanel, formatDate, PageHeader, StatusBadge } from "@/components/engagement-ui";
import { useWorkspaceHref } from "@/lib/embedded-workspace";

const FILTERS = [
  ["client_review", "Awaiting approval"],
  ["changes_requested", "Changes requested"],
  ["approved", "Approved"],
] as const;

export default function WorkspaceApprovalsScreen() {
  const [status, setStatus] = useState<string>("client_review");
  const workspaceHref = useWorkspaceHref();
  const { data, isLoading, error } = useListWorkspaceDeliverables({ status });

  return (
    <ProtectedRoute allowedRoles={TENANT_ROUTE_ACCESS.approvals}>
      <Layout>
        <div className="space-y-8 p-4 sm:p-8">
          <PageHeader
            title="Approvals"
            description="Review the work waiting on a decision."
            action={
              <div className="flex flex-wrap gap-2">
                {FILTERS.map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setStatus(value)}
                    className={`h-9 rounded-md border px-3 text-sm ${status === value ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground hover:text-foreground"}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            }
          />

          {error ? (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {error instanceof Error ? error.message : "Could not load approvals."}
            </p>
          ) : null}

          {isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-20 w-full" />
            </div>
          ) : data?.length ? (
            <div className="divide-y divide-border border-y border-border">
              {data.map((deliverable) => (
                <Link key={deliverable.id} to={workspaceHref(`/work/${deliverable.id}`)} className="flex flex-wrap items-center justify-between gap-3 py-4 transition-colors hover:bg-muted/30">
                  <div className="min-w-0">
                    <p className="font-medium">{deliverable.title}</p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {deliverable.campaignName || "No campaign"}
                      {deliverable.channel ? ` · ${deliverable.channel}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-sm text-muted-foreground">{formatDate(deliverable.dueAt)}</span>
                    <StatusBadge status={deliverable.status} />
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <EmptyPanel title="Nothing to review" description="Approved or submitted work will appear here." />
          )}
        </div>
      </Layout>
    </ProtectedRoute>
  );
}
