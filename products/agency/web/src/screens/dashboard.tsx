"use client";

import Link from "@/lib/link";
import { ArrowRight, CheckCircle2, Circle, ClipboardCheck, FileText, ListChecks, Megaphone } from "lucide-react";
import {
  useGetWorkspaceBrief,
  useGetWorkspaceEngagementSummary,
  useListWorkspaceCampaigns,
  useListWorkspaceDeliverables,
} from "@workspace/api-client-react";
import { ProtectedRoute } from "@/lib/auth";
import { Layout } from "@/components/layout";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@kasitek-labs/ui/card";
import { Skeleton } from "@kasitek-labs/ui/skeleton";
import { TENANT_ROUTE_ACCESS } from "@/lib/tenant-access";
import { EmptyPanel, formatDate, PageHeader, StatCard, StatusBadge } from "@/components/engagement-ui";

const QUICK_LINKS = [
  { href: "/brief", label: "Business profile", description: "Client context and brand", icon: FileText },
  { href: "/campaigns", label: "Campaigns", description: "Plan the work", icon: Megaphone },
  { href: "/work", label: "Work", description: "Deliverables and progress", icon: ListChecks },
  { href: "/approvals", label: "Approvals", description: "Decisions waiting", icon: ClipboardCheck },
];

export default function Dashboard() {
  const summary = useGetWorkspaceEngagementSummary();
  const deliverables = useListWorkspaceDeliverables();
  const brief = useGetWorkspaceBrief();
  const campaigns = useListWorkspaceCampaigns();

  const attention = (deliverables.data ?? []).filter((deliverable) =>
    ["client_review", "changes_requested"].includes(deliverable.status),
  );
  const recent = (deliverables.data ?? []).slice(0, 6);

  return (
    <ProtectedRoute allowedRoles={TENANT_ROUTE_ACCESS.dashboard}>
      <Layout>
        <div className="space-y-8 p-4 sm:p-8">
          <PageHeader
            title="Overview"
            description="What needs attention in this workspace."
            action={
              <Link href="/work" className="inline-flex h-9 items-center gap-2 rounded-md border border-border px-4 text-sm font-medium hover:bg-muted">
                Open work
                <ArrowRight className="size-4" />
              </Link>
            }
          />

          {summary.isLoading ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-28 w-full" />
            </div>
          ) : summary.data ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
              <StatCard label="Active campaigns" value={summary.data.activeCampaigns} />
              <StatCard label="Awaiting approval" value={summary.data.pendingApprovals} />
              <StatCard label="Changes requested" value={summary.data.changesRequested} />
              <StatCard label="Due this week" value={summary.data.dueSoon} />
              <StatCard label="Completed" value={summary.data.completed} />
            </div>
          ) : null}

          {(() => {
            const steps = [
              { label: "Complete the business profile", done: Boolean(brief.data?.businessSummary && brief.data?.audience && brief.data?.offers.length), href: "/brief" },
              { label: "Create a campaign", done: Boolean(campaigns.data?.length), href: "/campaigns" },
              { label: "Add a deliverable", done: Boolean(deliverables.data?.length), href: "/work" },
              { label: "Send work for approval", done: Boolean(summary.data && (summary.data.completed > 0 || summary.data.pendingApprovals > 0)), href: "/approvals" },
            ];
            if (steps.every((step) => step.done)) return null;
            return (
              <section className="rounded-lg border border-border bg-card p-5">
                <h2 className="text-sm font-semibold">Set up this workspace</h2>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {steps.map((step) => (
                    <Link key={step.label} href={step.href} className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
                      {step.done ? <CheckCircle2 className="size-4 text-primary" /> : <Circle className="size-4" />}
                      {step.label}
                    </Link>
                  ))}
                </div>
              </section>
            );
          })()}

          <div className="grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
            <Card>
              <CardHeader>
                <CardTitle>Needs attention</CardTitle>
                <CardDescription>Work waiting on a decision or a revision.</CardDescription>
              </CardHeader>
              <CardContent>
                {deliverables.isLoading ? (
                  <div className="space-y-3">
                    <Skeleton className="h-16 w-full" />
                    <Skeleton className="h-16 w-full" />
                  </div>
                ) : attention.length ? (
                  <div className="divide-y divide-border">
                    {attention.map((deliverable) => (
                      <Link key={deliverable.id} href={`/work/${deliverable.id}`} className="flex flex-wrap items-center justify-between gap-3 py-3 hover:text-primary">
                        <div className="min-w-0">
                          <p className="font-medium">{deliverable.title}</p>
                          <p className="mt-1 text-sm text-muted-foreground">
                            {deliverable.campaignName || "No campaign"}{deliverable.dueAt ? ` · ${formatDate(deliverable.dueAt)}` : ""}
                          </p>
                        </div>
                        <StatusBadge status={deliverable.status} />
                      </Link>
                    ))}
                  </div>
                ) : (
                  <p className="py-6 text-center text-sm text-muted-foreground">Nothing is waiting.</p>
                )}
              </CardContent>
            </Card>

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
              {QUICK_LINKS.map((item) => (
                <Link key={item.href} href={item.href} className="flex items-center gap-3 rounded-lg border border-border bg-card p-4 transition-colors hover:border-primary/40 hover:bg-muted/30">
                  <item.icon className="size-5 text-muted-foreground" />
                  <div>
                    <p className="font-medium">{item.label}</p>
                    <p className="text-sm text-muted-foreground">{item.description}</p>
                  </div>
                </Link>
              ))}
            </div>
          </div>

          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-xl font-semibold">Recent work</h2>
              <Link href="/work" className="text-sm text-muted-foreground hover:text-foreground">View all</Link>
            </div>
            {deliverables.isLoading ? (
              <Skeleton className="h-40 w-full" />
            ) : recent.length ? (
              <div className="divide-y divide-border border-y border-border">
                {recent.map((deliverable) => (
                  <Link key={deliverable.id} href={`/work/${deliverable.id}`} className="flex flex-wrap items-center justify-between gap-3 py-3 hover:bg-muted/30">
                    <div className="min-w-0">
                      <p className="font-medium">{deliverable.title}</p>
                      <p className="mt-1 text-sm text-muted-foreground">{deliverable.campaignName || "No campaign"}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-sm text-muted-foreground">{formatDate(deliverable.dueAt)}</span>
                      <StatusBadge status={deliverable.status} />
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <EmptyPanel title="No work yet" description="Create a campaign and add its first deliverable." action={<Link href="/campaigns" className="text-sm font-medium underline underline-offset-4">Go to campaigns</Link>} />
            )}
          </section>
        </div>
      </Layout>
    </ProtectedRoute>
  );
}
