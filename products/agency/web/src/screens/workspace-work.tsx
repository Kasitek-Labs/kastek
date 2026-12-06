"use client";

import { useState } from "react";
import { Link } from "react-router-dom";
import { useListWorkspaceCampaigns, useListWorkspaceDeliverables, type EngagementDeliverable } from "@workspace/api-client-react";
import { Layout } from "@/components/layout";
import { ProtectedRoute } from "@/lib/auth";
import { TENANT_ROUTE_ACCESS } from "@/lib/tenant-access";
import { Skeleton } from "@kasitek-labs/ui/skeleton";
import { EmptyPanel, formatDate, PageHeader, WorkspacePage } from "@/components/engagement-ui";
import { useWorkspaceHref } from "@/lib/embedded-workspace";

const COLUMNS = [
  { key: "draft", label: "Draft" },
  { key: "internal_review", label: "Internal review" },
  { key: "client_review", label: "Awaiting approval" },
  { key: "changes_requested", label: "Changes requested" },
  { key: "approved", label: "Approved" },
  { key: "scheduled", label: "Scheduled" },
  { key: "published", label: "Published" },
] as const;

function DeliverableCard({ deliverable }: { deliverable: EngagementDeliverable }) {
  const workspaceHref = useWorkspaceHref();
  return (
    <Link
      to={workspaceHref(`/work/${deliverable.id}`)}
      className="block rounded-md border border-border bg-card p-3 transition-colors hover:border-primary/40 hover:bg-muted/30"
    >
      <p className="line-clamp-2 text-sm font-medium">{deliverable.title}</p>
      <p className="mt-1 truncate text-xs text-muted-foreground">{deliverable.campaignName || "No campaign"}</p>
      <div className="mt-2 flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>{deliverable.dueAt ? formatDate(deliverable.dueAt) : "No due date"}</span>
        {deliverable.channel ? <span className="truncate">{deliverable.channel}</span> : null}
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

  return (
    <ProtectedRoute allowedRoles={TENANT_ROUTE_ACCESS.work}>
      <Layout>
        <WorkspacePage>
          <PageHeader
            title="Work"
            description="Every deliverable, from draft to published."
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
            <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
              <Skeleton className="h-40 w-full" />
              <Skeleton className="h-40 w-full" />
              <Skeleton className="h-40 w-full" />
            </div>
          ) : !deliverables?.length ? (
            <EmptyPanel
              title={campaignId ? "No deliverables in this campaign" : "No deliverables yet"}
              description={campaignId ? "Add work from the campaign." : "Create a campaign and add its first deliverable."}
              action={
                campaignId ? (
                  <button type="button" className="text-sm font-medium underline underline-offset-4" onClick={() => setCampaignId("")}>
                    Show all work
                  </button>
                ) : (
                  <Link to={workspaceHref("/campaigns")} className="text-sm font-medium underline underline-offset-4">
                    Go to campaigns
                  </Link>
                )
              }
            />
          ) : (
            <div className="grid gap-x-8 gap-y-10 md:grid-cols-2 xl:grid-cols-3">
              {COLUMNS.map((column) => {
                const items = grouped.get(column.key) ?? [];
                return (
                  <section key={column.key} aria-labelledby={`work-${column.key}`}>
                    <header className="flex items-center justify-between gap-2 border-b border-border pb-2">
                      <h2 id={`work-${column.key}`} className="text-sm font-semibold">{column.label}</h2>
                      <span className="text-xs text-muted-foreground">{items.length}</span>
                    </header>
                    <div className="mt-3 space-y-2">
                      {items.map((deliverable) => <DeliverableCard key={deliverable.id} deliverable={deliverable} />)}
                      {!items.length ? (
                        <p className="px-1 py-4 text-xs text-muted-foreground">None</p>
                      ) : null}
                    </div>
                  </section>
                );
              })}
            </div>
          )}
        </WorkspacePage>
      </Layout>
    </ProtectedRoute>
  );
}
