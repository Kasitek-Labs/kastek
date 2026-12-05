"use client";

import { useState } from "react";
import { Link } from "react-router-dom";
import { useListWorkspaceCampaigns, useListWorkspaceDeliverables, type EngagementDeliverable } from "@workspace/api-client-react";
import { Layout } from "@/components/layout";
import { ProtectedRoute } from "@/lib/auth";
import { TENANT_ROUTE_ACCESS } from "@/lib/tenant-access";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyPanel, formatDate, PageHeader, StatusBadge } from "@/components/engagement-ui";
import { useWorkspaceHref } from "@/lib/embedded-workspace";

const COLUMNS = [
  { key: "draft", label: "Draft" },
  { key: "internal_review", label: "Internal review" },
  { key: "client_review", label: "Awaiting approval" },
  { key: "changes_requested", label: "Changes requested" },
  { key: "approved", label: "Approved" },
  { key: "scheduled", label: "Scheduled" },
];

function DeliverableCard({ deliverable }: { deliverable: EngagementDeliverable }) {
  const workspaceHref = useWorkspaceHref();
  return (
    <Link
      to={workspaceHref(`/work/${deliverable.id}`)}
      className="block rounded-md border border-border bg-card p-3 transition-colors hover:border-primary/40 hover:bg-muted/30"
    >
      <p className="line-clamp-2 text-sm font-medium">{deliverable.title}</p>
      <p className="mt-1 text-xs text-muted-foreground">{deliverable.campaignName || "No campaign"}</p>
      <div className="mt-3 flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">{deliverable.dueAt ? formatDate(deliverable.dueAt) : "No due date"}</span>
        <StatusBadge status={deliverable.status} />
      </div>
    </Link>
  );
}

export default function WorkspaceWorkScreen() {
  const [campaignId, setCampaignId] = useState("");
  const workspaceHref = useWorkspaceHref();
  const { data: campaigns } = useListWorkspaceCampaigns();
  const { data: deliverables, isLoading, error } = useListWorkspaceDeliverables({
    campaignId: campaignId || undefined,
  });

  const grouped = new Map<string, EngagementDeliverable[]>();
  for (const deliverable of deliverables ?? []) {
    const list = grouped.get(deliverable.status) ?? [];
    list.push(deliverable);
    grouped.set(deliverable.status, list);
  }
  const published = grouped.get("published") ?? [];

  return (
    <ProtectedRoute allowedRoles={TENANT_ROUTE_ACCESS.work}>
      <Layout>
        <div className="space-y-8 p-4 sm:p-8">
          <PageHeader
            title="Work"
            description="Every deliverable in one board, from draft to approved."
            action={
              <select
                aria-label="Filter by campaign"
                value={campaignId}
                onChange={(event) => setCampaignId(event.target.value)}
                className="h-10 max-w-56 rounded-md border border-input bg-card px-3 text-sm"
              >
                <option value="">All campaigns</option>
                {campaigns?.map((campaign) => (
                  <option key={campaign.id} value={campaign.id}>{campaign.name}</option>
                ))}
              </select>
            }
          />

          {error ? (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {error instanceof Error ? error.message : "Could not load work."}
            </p>
          ) : null}

          {isLoading ? (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <Skeleton className="h-64 w-full" />
              <Skeleton className="h-64 w-full" />
              <Skeleton className="h-64 w-full" />
            </div>
          ) : !deliverables?.length ? (
            <EmptyPanel
              title="No deliverables yet"
              description="Create a campaign and add its first deliverable."
              action={<Link to={workspaceHref("/campaigns")} className="text-sm font-medium underline underline-offset-4">Go to campaigns</Link>}
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {COLUMNS.map((column) => {
                const items = grouped.get(column.key) ?? [];
                return (
                  <section key={column.key} className="flex min-h-40 flex-col rounded-lg border border-border bg-muted/20 p-3">
                    <header className="flex items-center justify-between gap-2 px-1 pb-3">
                      <h2 className="text-sm font-semibold">{column.label}</h2>
                      <span className="text-xs text-muted-foreground">{items.length}</span>
                    </header>
                    <div className="space-y-2">
                      {items.map((deliverable) => <DeliverableCard key={deliverable.id} deliverable={deliverable} />)}
                      {!items.length ? <p className="px-1 py-6 text-center text-xs text-muted-foreground">Nothing here.</p> : null}
                    </div>
                  </section>
                );
              })}
            </div>
          )}

          {published.length ? (
            <section className="space-y-3">
              <h2 className="text-lg font-semibold">Published</h2>
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {published.map((deliverable) => <DeliverableCard key={deliverable.id} deliverable={deliverable} />)}
              </div>
            </section>
          ) : null}
        </div>
      </Layout>
    </ProtectedRoute>
  );
}
