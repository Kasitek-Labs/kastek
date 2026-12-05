"use client";

import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Pencil, Plus } from "lucide-react";
import {
  getWorkspaceCampaignQueryKey,
  useCreateWorkspaceDeliverable,
  useGetWorkspaceCampaign,
  useListWorkspaceStaff,
  useUpdateWorkspaceCampaign,
} from "@workspace/api-client-react";
import { Layout } from "@/components/layout";
import { ProtectedRoute } from "@/lib/auth";
import { TENANT_ROUTE_ACCESS } from "@/lib/tenant-access";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/hooks/use-toast";
import { useWorkspaceHref } from "@/lib/embedded-workspace";
import {
  EmptyPanel,
  formatBudget,
  formatDate,
  PageHeader,
  StatusBadge,
  statusLabel,
} from "@/components/engagement-ui";

const TYPES = ["social_post", "ad_creative", "email", "landing_page", "blog_post", "report", "other"] as const;

export default function WorkspaceCampaignDetailScreen() {
  const params = useParams();
  const id = params.campaignId ?? params.id ?? "";
  const workspaceHref = useWorkspaceHref();
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useGetWorkspaceCampaign(id, { enabled: !!id });
  const { data: staff } = useListWorkspaceStaff();
  const createDeliverable = useCreateWorkspaceDeliverable();
  const updateCampaign = useUpdateWorkspaceCampaign();
  const [open, setOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState("");
  const [editObjective, setEditObjective] = useState("");
  const [editBrief, setEditBrief] = useState("");
  const [editStatus, setEditStatus] = useState("draft");
  const [editStart, setEditStart] = useState("");
  const [editEnd, setEditEnd] = useState("");
  const [editBudget, setEditBudget] = useState("");
  const [editCurrency, setEditCurrency] = useState("USD");
  const [editChannels, setEditChannels] = useState("");
  const [editError, setEditError] = useState("");
  const [title, setTitle] = useState("");
  const [type, setType] = useState<string>("social_post");
  const [channel, setChannel] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [caption, setCaption] = useState("");
  const [formError, setFormError] = useState("");

  function openEdit() {
    if (!data) return;
    setEditName(data.campaign.name);
    setEditObjective(data.campaign.objective);
    setEditBrief(data.campaign.brief);
    setEditStatus(data.campaign.status);
    setEditStart(data.campaign.startDate ?? "");
    setEditEnd(data.campaign.endDate ?? "");
    setEditBudget(data.campaign.budgetMinor ? String(Number(data.campaign.budgetMinor) / 100) : "");
    setEditCurrency(data.campaign.currency);
    setEditChannels(data.campaign.channels.join(", "));
    setEditError("");
    setEditOpen(true);
  }

  async function saveCampaign() {
    setEditError("");
    if (!editName.trim()) {
      setEditError("Campaign name is required.");
      return;
    }
    try {
      await updateCampaign.mutateAsync({
        id,
        name: editName.trim(),
        objective: editObjective.trim(),
        brief: editBrief.trim(),
        status: editStatus as "draft" | "active" | "paused" | "completed" | "archived",
        startDate: editStart || null,
        endDate: editEnd || null,
        budgetMinor: editBudget ? String(Math.round(Number(editBudget) * 100)) : null,
        currency: editCurrency.trim() || "USD",
        channels: editChannels.split(",").map((item) => item.trim()).filter(Boolean),
      });
      await queryClient.invalidateQueries({ queryKey: getWorkspaceCampaignQueryKey(id) });
      setEditOpen(false);
      toast({ title: "Campaign updated" });
    } catch (reason) {
      setEditError(reason instanceof Error ? reason.message : "Could not update the campaign.");
    }
  }

  async function addDeliverable() {
    setFormError("");
    if (!title.trim()) {
      setFormError("Title is required.");
      return;
    }
    try {
      await createDeliverable.mutateAsync({
        campaignId: id,
        title: title.trim(),
        type,
        channel: channel.trim() || null,
        assigneeId: assigneeId || null,
        dueAt: dueAt ? new Date(dueAt).toISOString() : null,
        content: caption.trim() ? { caption: caption.trim() } : {},
      });
      await queryClient.invalidateQueries({ queryKey: getWorkspaceCampaignQueryKey(id) });
      setOpen(false);
      setTitle("");
      setChannel("");
      setAssigneeId("");
      setDueAt("");
      setCaption("");
      toast({ title: "Deliverable added" });
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : "Could not add the deliverable.");
    }
  }

  return (
    <ProtectedRoute allowedRoles={TENANT_ROUTE_ACCESS.campaigns}>
      <Layout>
        <div className="space-y-8 p-4 sm:p-8">
          <Link to={workspaceHref("/campaigns")} className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" />
            Campaigns
          </Link>

          {error ? (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {error instanceof Error ? error.message : "Could not load the campaign."}
            </p>
          ) : null}
          {isLoading || !data ? (
            <div className="space-y-4">
              <Skeleton className="h-12 w-1/2" />
              <Skeleton className="h-40 w-full" />
            </div>
          ) : (
            <>
              <PageHeader
                title={data.campaign.name}
                description={data.campaign.objective || "No objective set."}
                action={
                  <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" onClick={openEdit}><Pencil className="mr-2 size-4" />Edit</Button>
                  <Dialog open={open} onOpenChange={setOpen}>
                    <DialogTrigger asChild>
                      <Button type="button"><Plus className="mr-2 size-4" />Add deliverable</Button>
                    </DialogTrigger>
                    <DialogContent className="sm:max-w-xl">
                      <DialogHeader>
                        <DialogTitle>New deliverable</DialogTitle>
                        <DialogDescription>Add the next piece of work to this campaign.</DialogDescription>
                      </DialogHeader>
                      <div className="space-y-4">
                        <div className="grid gap-2">
                          <Label htmlFor="deliverable-title">Title</Label>
                          <Input id="deliverable-title" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Implant offer social post" />
                        </div>
                        <div className="grid gap-4 sm:grid-cols-2">
                          <div className="grid gap-2">
                            <Label htmlFor="deliverable-type">Type</Label>
                            <select id="deliverable-type" value={type} onChange={(event) => setType(event.target.value)} className="h-10 rounded-md border border-input bg-card px-3 text-sm">
                              {TYPES.map((item) => <option key={item} value={item}>{statusLabel(item)}</option>)}
                            </select>
                          </div>
                          <div className="grid gap-2">
                            <Label htmlFor="deliverable-channel">Channel</Label>
                            <Input id="deliverable-channel" value={channel} onChange={(event) => setChannel(event.target.value)} placeholder="Meta" />
                          </div>
                        </div>
                        <div className="grid gap-4 sm:grid-cols-2">
                          <div className="grid gap-2">
                            <Label htmlFor="deliverable-assignee">Assignee</Label>
                            <select id="deliverable-assignee" value={assigneeId} onChange={(event) => setAssigneeId(event.target.value)} className="h-10 rounded-md border border-input bg-card px-3 text-sm">
                              <option value="">Unassigned</option>
                              {staff?.map((member) => <option key={member.id} value={member.id}>{member.name || member.email}</option>)}
                            </select>
                          </div>
                          <div className="grid gap-2">
                            <Label htmlFor="deliverable-due">Due</Label>
                            <Input id="deliverable-due" type="datetime-local" value={dueAt} onChange={(event) => setDueAt(event.target.value)} />
                          </div>
                        </div>
                        <div className="grid gap-2">
                          <Label htmlFor="deliverable-caption">Working content</Label>
                          <Textarea id="deliverable-caption" value={caption} onChange={(event) => setCaption(event.target.value)} className="min-h-24" placeholder="Caption or working copy." />
                        </div>
                        {formError ? <p role="alert" className="text-sm text-destructive">{formError}</p> : null}
                        <div className="flex justify-end gap-3 border-t border-border pt-4">
                          <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
                          <Button type="button" onClick={() => void addDeliverable()} disabled={createDeliverable.isPending}>
                            {createDeliverable.isPending ? "Adding..." : "Add deliverable"}
                          </Button>
                        </div>
                      </div>
                    </DialogContent>
                  </Dialog>
                  </div>
                }
              />

              <Dialog open={editOpen} onOpenChange={setEditOpen}>
                <DialogContent className="sm:max-w-xl">
                  <DialogHeader>
                    <DialogTitle>Edit campaign</DialogTitle>
                    <DialogDescription>Update the plan and move the campaign forward.</DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4">
                    <div className="grid gap-2"><Label htmlFor="edit-campaign-name">Name</Label><Input id="edit-campaign-name" value={editName} onChange={(event) => setEditName(event.target.value)} /></div>
                    <div className="grid gap-2"><Label htmlFor="edit-campaign-objective">Objective</Label><Input id="edit-campaign-objective" value={editObjective} onChange={(event) => setEditObjective(event.target.value)} /></div>
                    <div className="grid gap-2"><Label htmlFor="edit-campaign-brief">Brief</Label><Textarea id="edit-campaign-brief" value={editBrief} onChange={(event) => setEditBrief(event.target.value)} className="min-h-24" /></div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="grid gap-2"><Label htmlFor="edit-campaign-status">Status</Label><select id="edit-campaign-status" value={editStatus} onChange={(event) => setEditStatus(event.target.value)} className="h-10 rounded-md border border-input bg-card px-3 text-sm"><option value="draft">Draft</option><option value="active">Active</option><option value="paused">Paused</option><option value="completed">Completed</option></select></div>
                      <div className="grid gap-2"><Label htmlFor="edit-campaign-currency">Currency</Label><Input id="edit-campaign-currency" value={editCurrency} onChange={(event) => setEditCurrency(event.target.value.toUpperCase())} maxLength={3} /></div>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="grid gap-2"><Label htmlFor="edit-campaign-start">Start date</Label><Input id="edit-campaign-start" type="date" value={editStart} onChange={(event) => setEditStart(event.target.value)} /></div>
                      <div className="grid gap-2"><Label htmlFor="edit-campaign-end">End date</Label><Input id="edit-campaign-end" type="date" value={editEnd} onChange={(event) => setEditEnd(event.target.value)} /></div>
                    </div>
                    <div className="grid gap-2"><Label htmlFor="edit-campaign-budget">Budget</Label><Input id="edit-campaign-budget" type="number" min="0" step="0.01" value={editBudget} onChange={(event) => setEditBudget(event.target.value)} /></div>
                    <div className="grid gap-2"><Label htmlFor="edit-campaign-channels">Channels</Label><Input id="edit-campaign-channels" value={editChannels} onChange={(event) => setEditChannels(event.target.value)} /><p className="text-xs text-muted-foreground">Comma-separated.</p></div>
                    {editError ? <p role="alert" className="text-sm text-destructive">{editError}</p> : null}
                    <div className="flex justify-end gap-3 border-t border-border pt-4">
                      <Button type="button" variant="outline" onClick={() => setEditOpen(false)}>Cancel</Button>
                      <Button type="button" onClick={() => void saveCampaign()} disabled={updateCampaign.isPending}>{updateCampaign.isPending ? "Saving..." : "Save campaign"}</Button>
                    </div>
                  </div>
                </DialogContent>
              </Dialog>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border border-border bg-card p-4">
                  <p className="text-sm text-muted-foreground">Status</p>
                  <div className="mt-2"><StatusBadge status={data.campaign.status} /></div>
                </div>
                <div className="rounded-lg border border-border bg-card p-4">
                  <p className="text-sm text-muted-foreground">Dates</p>
                  <p className="mt-2 text-sm font-medium">{formatDate(data.campaign.startDate)} – {formatDate(data.campaign.endDate)}</p>
                </div>
                <div className="rounded-lg border border-border bg-card p-4">
                  <p className="text-sm text-muted-foreground">Budget</p>
                  <p className="mt-2 text-sm font-medium">{formatBudget(data.campaign.budgetMinor, data.campaign.currency)}</p>
                </div>
                <div className="rounded-lg border border-border bg-card p-4">
                  <p className="text-sm text-muted-foreground">Channels</p>
                  <p className="mt-2 text-sm font-medium">{data.campaign.channels.length ? data.campaign.channels.join(", ") : "None set"}</p>
                </div>
              </div>

              {data.campaign.brief ? (
                <section className="rounded-lg border border-border bg-card p-5">
                  <h2 className="text-sm font-semibold">Campaign brief</h2>
                  <p className="mt-3 whitespace-pre-wrap text-sm text-muted-foreground">{data.campaign.brief}</p>
                </section>
              ) : null}

              <section className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-xl font-semibold">Deliverables</h2>
                  <span className="text-sm text-muted-foreground">{data.deliverables.length} total</span>
                </div>
                {data.deliverables.length ? (
                  <div className="divide-y divide-border border-y border-border">
                    {data.deliverables.map((deliverable) => (
                      <Link key={deliverable.id} to={workspaceHref(`/work/${deliverable.id}`)} className="flex flex-wrap items-center justify-between gap-3 py-4 hover:text-primary">
                        <div className="min-w-0">
                          <p className="font-medium">{deliverable.title}</p>
                          <p className="mt-1 text-sm text-muted-foreground">{statusLabel(deliverable.type)}{deliverable.channel ? ` · ${deliverable.channel}` : ""}</p>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="text-sm text-muted-foreground">{formatDate(deliverable.dueAt)}</span>
                          <StatusBadge status={deliverable.status} />
                        </div>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <EmptyPanel title="No deliverables yet" description="Add the first piece of work for this campaign." action={<Button type="button" onClick={() => setOpen(true)}>Add deliverable</Button>} />
                )}
              </section>
            </>
          )}
        </div>
      </Layout>
    </ProtectedRoute>
  );
}
