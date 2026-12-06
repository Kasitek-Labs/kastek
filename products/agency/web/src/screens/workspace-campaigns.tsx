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
import { Button } from "@kasitek-labs/ui/button";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@kasitek-labs/ui/dialog";
import { Skeleton } from "@kasitek-labs/ui/skeleton";
import { toast } from "@/hooks/use-toast";
import {
  EmptyPanel,
  FilterButton,
  formatBudget,
  formatDate,
  PageHeader,
  StatusBadge,
  WorkspacePage,
} from "@/components/engagement-ui";

const FILTERS = [
  ["all", "All"],
  ["draft", "Draft"],
  ["active", "Active"],
  ["paused", "Paused"],
  ["completed", "Completed"],
] as const;

function dateRange(start: string | null, end: string | null) {
  if (!start && !end) return "No dates";
  return `${formatDate(start)} – ${formatDate(end)}`;
}

function CampaignRow({ campaign }: { campaign: EngagementCampaign }) {
  const workspaceHref = useWorkspaceHref();
  return (
    <Link
      to={workspaceHref(`/campaigns/${campaign.id}`)}
      className="flex flex-col gap-3 py-4 transition-colors hover:bg-muted/30 md:flex-row md:items-center md:justify-between md:gap-6 md:px-2"
    >
      <div className="min-w-0 md:flex-1">
        <p className="truncate font-medium">{campaign.name}</p>
        <p className="mt-1 line-clamp-1 text-sm text-muted-foreground">{campaign.objective || "No objective set"}</p>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <span className="text-muted-foreground">
          {campaign.deliverableCount} {campaign.deliverableCount === 1 ? "deliverable" : "deliverables"}
        </span>
        <span className="text-muted-foreground">{campaign.pendingApprovalCount} waiting</span>
        <span className="text-muted-foreground">{dateRange(campaign.startDate, campaign.endDate)}</span>
        <span className="font-medium">{formatBudget(campaign.budgetMinor, campaign.currency)}</span>
        <StatusBadge status={campaign.status} />
      </div>
    </Link>
  );
}

export default function WorkspaceCampaignsScreen() {
  const router = useRouter();
  const workspaceHref = useWorkspaceHref();
  const queryClient = useQueryClient();
  const { data: campaigns, isLoading, error } = useListWorkspaceCampaigns();
  const createCampaign = useCreateWorkspaceCampaign();
  const [filter, setFilter] = useState("all");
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
      router.push(workspaceHref(`/campaigns/${campaign.id}`));
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : "Could not create the campaign.");
    }
  }

  const visible = (campaigns ?? []).filter((campaign) => filter === "all" || campaign.status === filter);

  const createDialog = (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button">
          <Plus />
          New campaign
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>New campaign</DialogTitle>
          <DialogDescription>Set the objective and the window. You can add deliverables next.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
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
          <DialogFooter className="border-t border-border pt-4">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={createCampaign.isPending} loadingLabel="Creating...">Create campaign</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );

  return (
    <ProtectedRoute allowedRoles={TENANT_ROUTE_ACCESS.campaigns}>
      <Layout>
        <WorkspacePage>
          <PageHeader
            title="Campaigns"
            description="Plan the work and track delivery."
            action={createDialog}
          />

          {error ? (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {error instanceof Error ? error.message : "Could not load campaigns."}
            </p>
          ) : null}

          {isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          ) : !campaigns?.length ? (
            <EmptyPanel
              title="No campaigns yet"
              description="Create a campaign to plan the work."
              action={<Button type="button" onClick={() => setOpen(true)}>New campaign</Button>}
            />
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter campaigns by status">
                {FILTERS.map(([value, label]) => (
                  <FilterButton key={value} active={filter === value} onClick={() => setFilter(value)}>
                    {label}
                  </FilterButton>
                ))}
              </div>
              {visible.length ? (
                <div className="divide-y divide-border border-y border-border">
                  {visible.map((campaign) => <CampaignRow key={campaign.id} campaign={campaign} />)}
                </div>
              ) : (
                <div className="border border-dashed border-border px-6 py-10 text-center">
                  <p className="font-medium">No campaigns with this status</p>
                  <Button type="button" variant="outline" className="mt-3" onClick={() => setFilter("all")}>Show all</Button>
                </div>
              )}
            </div>
          )}
        </WorkspacePage>
      </Layout>
    </ProtectedRoute>
  );
}
