"use client";

import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ExternalLink } from "lucide-react";
import {
  getAgencyAssignmentsQueryKey,
  getAgencyClientSummaryQueryKey,
  useGetAgencyAssignments,
  useGetAgencyClientSummary,
  useRemoveAgencyAssignment,
  useSaveAgencyAssignment,
} from "@workspace/api-client-react";
import { AgencyShell } from "@/components/agency-shell";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { openAgencyWorkspace } from "@/lib/api";
import { toast } from "@/hooks/use-toast";
import {
  EmptyPanel,
  formatBudget,
  formatDate,
  formatDateTime,
  PageHeader,
  StatCard,
  StatusBadge,
} from "@/components/engagement-ui";

export default function AgencyClientHubScreen() {
  const params = useParams();
  const businessId = params.id ?? "";
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useGetAgencyClientSummary(businessId, { enabled: !!businessId });
  const assignments = useGetAgencyAssignments(businessId, { enabled: !!businessId });
  const saveAssignment = useSaveAgencyAssignment();
  const removeAssignment = useRemoveAgencyAssignment();
  const [identityId, setIdentityId] = useState("");
  const [role, setRole] = useState("producer");

  async function addAssignment() {
    if (!identityId) return;
    try {
      await saveAssignment.mutateAsync({ id: businessId, identityId, role });
      await queryClient.invalidateQueries({ queryKey: getAgencyAssignmentsQueryKey(businessId) });
      setIdentityId("");
      setRole("producer");
      toast({ title: "Team updated" });
    } catch (reason) {
      toast({ title: "Could not update team", description: reason instanceof Error ? reason.message : undefined });
    }
  }

  async function remove(assignmentId: string) {
    try {
      await removeAssignment.mutateAsync({ id: businessId, identityId: assignmentId });
      await queryClient.invalidateQueries({ queryKey: getAgencyAssignmentsQueryKey(businessId) });
      await queryClient.invalidateQueries({ queryKey: getAgencyClientSummaryQueryKey(businessId) });
      toast({ title: "Assignment removed" });
    } catch (reason) {
      toast({ title: "Could not remove assignment", description: reason instanceof Error ? reason.message : undefined });
    }
  }

  if (error) {
    return (
      <AgencyShell mode="agency">
        <div className="p-4 sm:p-8">
          <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
            {error instanceof Error ? error.message : "Could not load the client."}
          </p>
        </div>
      </AgencyShell>
    );
  }

  if (isLoading || !data) {
    return (
      <AgencyShell mode="agency">
        <div className="space-y-4 p-4 sm:p-8">
          <Skeleton className="h-12 w-1/2" />
          <Skeleton className="h-40 w-full" />
        </div>
      </AgencyShell>
    );
  }

  return (
    <AgencyShell mode="agency">
      <div className="space-y-8 p-4 sm:p-8">
        <Link to="/app" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" />
          Overview
        </Link>
        <PageHeader
          title={data.client.displayName}
          description={data.client.primaryContact?.email || "No primary contact"}
          action={
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={() => openAgencyWorkspace(data.client.slug)}>
                Open workspace
                <ExternalLink className="ml-2 size-4" />
              </Button>
              <Button asChild variant="outline">
                <Link to={`/app/businesses/${encodeURIComponent(businessId)}/settings`}>Settings</Link>
              </Button>
            </div>
          }
        />

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Active campaigns" value={data.summary.activeCampaigns} />
          <StatCard label="Awaiting approval" value={data.summary.pendingApprovals} />
          <StatCard label="Changes requested" value={data.summary.changesRequested} />
          <StatCard label="Due this week" value={data.summary.dueSoon} />
        </div>

        <Tabs defaultValue="overview">
          <TabsList className="h-auto min-w-full justify-start gap-0 rounded-none bg-transparent p-0 sm:gap-3">
            {["overview", "brief", "campaigns", "reports", "approvals", "team", "portal"].map((tab) => (
              <TabsTrigger key={tab} value={tab} className="h-10 shrink-0 rounded-none border-x-0 border-t-0 border-b-2 border-transparent bg-transparent px-2 text-xs capitalize text-muted-foreground data-[state=active]:border-ring data-[state=active]:bg-transparent data-[state=active]:font-semibold data-[state=active]:text-foreground data-[state=active]:shadow-none sm:px-3 sm:text-sm">
                {tab}
              </TabsTrigger>
            ))}
          </TabsList>

          <TabsContent value="overview" className="space-y-6 pt-6">
            <div className="grid gap-6 xl:grid-cols-[1.15fr_0.85fr]">
              <section className="space-y-3">
                <h2 className="text-lg font-semibold">Campaigns</h2>
                {data.campaigns.length ? (
                  <div className="divide-y divide-border border-y border-border">
                    {data.campaigns.map((campaign) => (
                      <div key={campaign.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                        <div className="min-w-0">
                          <p className="font-medium">{campaign.name}</p>
                          <p className="mt-1 text-sm text-muted-foreground">{formatDate(campaign.startDate)} – {formatDate(campaign.endDate)} · {formatBudget(campaign.budgetMinor, campaign.currency)}</p>
                        </div>
                        <div className="flex items-center gap-2"><span className="text-sm text-muted-foreground">{campaign.pendingApprovalCount} waiting</span><StatusBadge status={campaign.status} /></div>
                      </div>
                    ))}
                  </div>
                ) : <EmptyPanel title="No campaigns yet" />}
              </section>
              <section className="space-y-3">
                <h2 className="text-lg font-semibold">Brief</h2>
                {data.brief.businessSummary ? (
                  <div className="rounded-lg border border-border bg-card p-5 text-sm">
                    <p className="whitespace-pre-wrap text-muted-foreground">{data.brief.businessSummary}</p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      {data.brief.channels.map((channel) => <Badge key={channel} variant="outline">{channel}</Badge>)}
                    </div>
                  </div>
                ) : <EmptyPanel title="Brief is empty" description="Add the client context before planning work." />}
              </section>
            </div>
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-semibold">Recent activity</h2>
                <button type="button" className="text-sm text-muted-foreground hover:text-foreground" onClick={() => openAgencyWorkspace(data.client.slug)}>Open workspace</button>
              </div>
              {data.activity.length ? (
                <div className="divide-y divide-border border-y border-border">
                  {data.activity.map((entry) => (
                    <div key={entry.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm">
                      <span>{entry.action.replaceAll(/[._]/g, " ")}</span>
                      <span className="text-xs text-muted-foreground">{formatDateTime(entry.createdAt)}</span>
                    </div>
                  ))}
                </div>
              ) : <p className="rounded-lg border border-border bg-card p-5 text-sm text-muted-foreground">No activity yet.</p>}
            </section>
          </TabsContent>

          <TabsContent value="brief" className="space-y-4 pt-6">
            <div className="grid gap-4 rounded-lg border border-border bg-card p-5 sm:grid-cols-2">
              <div className="sm:col-span-2"><p className="text-sm text-muted-foreground">Business summary</p><p className="mt-1 whitespace-pre-wrap text-sm">{data.brief.businessSummary || "Not set"}</p></div>
              <div><p className="text-sm text-muted-foreground">Audience</p><p className="mt-1 whitespace-pre-wrap text-sm">{data.brief.audience || "Not set"}</p></div>
              <div><p className="text-sm text-muted-foreground">Website</p><p className="mt-1 text-sm">{data.brief.website || "Not set"}</p></div>
              <div><p className="text-sm text-muted-foreground">Offers</p><p className="mt-1 text-sm">{data.brief.offers.join(", ") || "Not set"}</p></div>
              <div><p className="text-sm text-muted-foreground">Channels</p><p className="mt-1 text-sm">{data.brief.channels.join(", ") || "Not set"}</p></div>
              <div><p className="text-sm text-muted-foreground">Goals</p><p className="mt-1 text-sm">{data.brief.goals.join(", ") || "Not set"}</p></div>
              <div><p className="text-sm text-muted-foreground">Brand voice</p><p className="mt-1 whitespace-pre-wrap text-sm">{data.brief.brandVoice || "Not set"}</p></div>
            </div>
            <Button type="button" onClick={() => openAgencyWorkspace(data.client.slug, "/brief")}>Edit brief in workspace</Button>
          </TabsContent>

          <TabsContent value="campaigns" className="space-y-4 pt-6">
            <div className="flex justify-end"><Button type="button" onClick={() => openAgencyWorkspace(data.client.slug, "/campaigns")}>Open campaigns</Button></div>
            {data.campaigns.length ? (
              <div className="divide-y divide-border border-y border-border">
                {data.campaigns.map((campaign) => (
                  <div key={campaign.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                    <div><p className="font-medium">{campaign.name}</p><p className="mt-1 text-sm text-muted-foreground">{campaign.objective || "No objective"}</p></div>
                    <StatusBadge status={campaign.status} />
                  </div>
                ))}
              </div>
            ) : <EmptyPanel title="No campaigns yet" />}
          </TabsContent>

          <TabsContent value="reports" className="space-y-4 pt-6">
            <div className="flex justify-end"><Button type="button" onClick={() => openAgencyWorkspace(data.client.slug, "/reports")}>Open reports</Button></div>
            <p className="rounded-lg border border-border bg-card p-5 text-sm text-muted-foreground">Campaign results are recorded in the client workspace.</p>
          </TabsContent>

          <TabsContent value="portal" className="space-y-4 pt-6">
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline">
                <Link to={`/portal/${encodeURIComponent(data.client.slug)}`} target="_blank" rel="noreferrer">Open portal</Link>
              </Button>
              <Button asChild variant="outline">
                <Link to="/app/settings?tab=Brand">Portal settings</Link>
              </Button>
            </div>
            <p className="rounded-lg border border-border bg-card p-5 text-sm text-muted-foreground">The portal uses the agency identity and the client workspace name.</p>
          </TabsContent>

          <TabsContent value="approvals" className="space-y-4 pt-6">
            <div className="flex justify-end"><Button type="button" onClick={() => openAgencyWorkspace(data.client.slug, "/approvals")}>Open approvals</Button></div>
            {data.approvals.length ? (
              <div className="divide-y divide-border border-y border-border">
                {data.approvals.map((approval) => (
                  <div key={approval.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                    <div><p className="font-medium">{approval.title}</p><p className="mt-1 text-sm text-muted-foreground">{approval.campaignName}</p></div>
                    <StatusBadge status={approval.status} />
                  </div>
                ))}
              </div>
            ) : <EmptyPanel title="Nothing awaiting approval" />}
          </TabsContent>

          <TabsContent value="team" className="space-y-4 pt-6">
            <div className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-card p-4">
              <div className="grid min-w-48 flex-1 gap-2">
                <label htmlFor="assignment-member" className="text-sm font-medium">Agency member</label>
                <select id="assignment-member" value={identityId} onChange={(event) => setIdentityId(event.target.value)} className="h-10 rounded-md border border-input bg-card px-3 text-sm">
                  <option value="">Select a member</option>
                  {assignments.data?.members.map((member) => <option key={member.id} value={member.id}>{member.displayName || member.email}</option>)}
                </select>
              </div>
              <div className="grid gap-2">
                <label htmlFor="assignment-role" className="text-sm font-medium">Role</label>
                <select id="assignment-role" value={role} onChange={(event) => setRole(event.target.value)} className="h-10 rounded-md border border-input bg-card px-3 text-sm">
                  <option value="lead">Lead</option>
                  <option value="strategist">Strategist</option>
                  <option value="producer">Producer</option>
                </select>
              </div>
              <Button type="button" onClick={() => void addAssignment()} disabled={!identityId || saveAssignment.isPending}>Assign</Button>
            </div>
            {assignments.data?.assignments.length ? (
              <div className="divide-y divide-border border-y border-border">
                {assignments.data.assignments.map((assignment) => (
                  <div key={assignment.identityId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div><p className="font-medium">{assignment.displayName || assignment.email}</p><p className="mt-1 text-sm text-muted-foreground capitalize">{assignment.role}</p></div>
                    <Button type="button" variant="ghost" size="sm" onClick={() => void remove(assignment.identityId)}>Remove</Button>
                  </div>
                ))}
              </div>
            ) : <p className="rounded-lg border border-border bg-card p-5 text-sm text-muted-foreground">No agency members assigned.</p>}
          </TabsContent>
        </Tabs>
      </div>
    </AgencyShell>
  );
}
