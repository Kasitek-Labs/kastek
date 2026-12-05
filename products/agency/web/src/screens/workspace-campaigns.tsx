"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Plus } from "lucide-react";
import {
  getWorkspaceCampaignsQueryKey,
  useCreateWorkspaceCampaign,
  useListWorkspaceCampaigns,
  type EngagementCampaign,
} from "@workspace/api-client-react";
import { Layout } from "@/components/layout";
import { ProtectedRoute } from "@/lib/auth";
import { TENANT_ROUTE_ACCESS } from "@/lib/tenant-access";
import { useRouter } from "@/lib/navigation";
import { useWorkspaceHref } from "@/lib/embedded-workspace";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/hooks/use-toast";
import { EmptyPanel, formatBudget, formatDate, PageHeader, StatusBadge } from "@/components/engagement-ui";

function CampaignCard({ campaign }: { campaign: EngagementCampaign }) {
  const workspaceHref = useWorkspaceHref();
  return (
    <Link
      to={workspaceHref(`/campaigns/${campaign.id}`)}
      className="block rounded-lg border border-border bg-card p-5 transition-colors hover:border-primary/40 hover:bg-muted/30"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-lg font-semibold">{campaign.name}</h2>
          <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">
            {campaign.objective || "No objective set."}
          </p>
        </div>
        <StatusBadge status={campaign.status} />
      </div>
      <dl className="mt-5 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-muted-foreground">Deliverables</dt>
          <dd className="mt-1 font-medium">{campaign.deliverableCount}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Waiting</dt>
          <dd className="mt-1 font-medium">{campaign.pendingApprovalCount}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Dates</dt>
          <dd className="mt-1 font-medium">{formatDate(campaign.startDate)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Budget</dt>
          <dd className="mt-1 font-medium">{formatBudget(campaign.budgetMinor, campaign.currency)}</dd>
        </div>
      </dl>
    </Link>
  );
}

export default function WorkspaceCampaignsScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: campaigns, isLoading, error } = useListWorkspaceCampaigns();
  const createCampaign = useCreateWorkspaceCampaign();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [objective, setObjective] = useState("");
  const [brief, setBrief] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [budget, setBudget] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [channels, setChannels] = useState("");
  const [formError, setFormError] = useState("");

  async function submit() {
    setFormError("");
    if (!name.trim()) {
      setFormError("Campaign name is required.");
      return;
    }
    try {
      const campaign = await createCampaign.mutateAsync({
        name: name.trim(),
        objective: objective.trim(),
        brief: brief.trim(),
        status: "draft",
        startDate: startDate || null,
        endDate: endDate || null,
        budgetMinor: budget ? Math.round(Number(budget) * 100) : null,
        currency: currency.trim() || "USD",
        channels: channels.split(",").map((item) => item.trim()).filter(Boolean),
      });
      await queryClient.invalidateQueries({ queryKey: getWorkspaceCampaignsQueryKey() });
      setOpen(false);
      setName("");
      setObjective("");
      setBrief("");
      setStartDate("");
      setEndDate("");
      setBudget("");
      setChannels("");
      toast({ title: "Campaign created" });
      router.push(`/campaigns/${campaign.id}`);
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : "Could not create the campaign.");
    }
  }

  return (
    <ProtectedRoute allowedRoles={TENANT_ROUTE_ACCESS.campaigns}>
      <Layout>
        <div className="space-y-8 p-4 sm:p-8">
          <PageHeader
            title="Campaigns"
            description="Plan the work, then break it into deliverables."
            action={
              <Dialog open={open} onOpenChange={setOpen}>
                <DialogTrigger asChild>
                  <Button type="button">
                    <Plus className="mr-2 size-4" />
                    New campaign
                  </Button>
                </DialogTrigger>
                <DialogContent className="sm:max-w-xl">
                  <DialogHeader>
                    <DialogTitle>New campaign</DialogTitle>
                    <DialogDescription>Set the objective and the window. You can add deliverables next.</DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4">
                    <div className="grid gap-2">
                      <Label htmlFor="campaign-name">Name</Label>
                      <Input id="campaign-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Spring consultations" />
                    </div>
                    <div className="grid gap-2">
                      <Label htmlFor="campaign-objective">Objective</Label>
                      <Input id="campaign-objective" value={objective} onChange={(event) => setObjective(event.target.value)} placeholder="Book 30 consultations" />
                    </div>
                    <div className="grid gap-2">
                      <Label htmlFor="campaign-brief">Brief</Label>
                      <Textarea id="campaign-brief" value={brief} onChange={(event) => setBrief(event.target.value)} className="min-h-24" />
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="grid gap-2">
                        <Label htmlFor="campaign-start">Start date</Label>
                        <Input id="campaign-start" type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} />
                      </div>
                      <div className="grid gap-2">
                        <Label htmlFor="campaign-end">End date</Label>
                        <Input id="campaign-end" type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} />
                      </div>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="grid gap-2">
                        <Label htmlFor="campaign-budget">Budget</Label>
                        <Input id="campaign-budget" type="number" min="0" step="0.01" value={budget} onChange={(event) => setBudget(event.target.value)} placeholder="2500" />
                      </div>
                      <div className="grid gap-2">
                        <Label htmlFor="campaign-currency">Currency</Label>
                        <Input id="campaign-currency" value={currency} onChange={(event) => setCurrency(event.target.value.toUpperCase())} maxLength={3} />
                      </div>
                    </div>
                    <div className="grid gap-2">
                      <Label htmlFor="campaign-channels">Channels</Label>
                      <Input id="campaign-channels" value={channels} onChange={(event) => setChannels(event.target.value)} placeholder="Meta, Google" />
                      <p className="text-xs text-muted-foreground">Comma-separated.</p>
                    </div>
                    {formError ? <p role="alert" className="text-sm text-destructive">{formError}</p> : null}
                    <div className="flex justify-end gap-3 border-t border-border pt-4">
                      <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
                      <Button type="button" onClick={() => void submit()} disabled={createCampaign.isPending}>
                        {createCampaign.isPending ? "Creating..." : "Create campaign"}
                      </Button>
                    </div>
                  </div>
                </DialogContent>
              </Dialog>
            }
          />

          {error ? (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {error instanceof Error ? error.message : "Could not load campaigns."}
            </p>
          ) : null}

          {isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-36 w-full" />
              <Skeleton className="h-36 w-full" />
            </div>
          ) : campaigns?.length ? (
            <div className="grid gap-4 xl:grid-cols-2">
              {campaigns.map((campaign) => <CampaignCard key={campaign.id} campaign={campaign} />)}
            </div>
          ) : (
            <EmptyPanel
              title="No campaigns yet"
              description="Create a campaign to plan the work."
              action={<Button type="button" onClick={() => setOpen(true)}>New campaign</Button>}
            />
          )}
        </div>
      </Layout>
    </ProtectedRoute>
  );
}
