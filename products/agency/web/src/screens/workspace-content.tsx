"use client";

import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight } from "lucide-react";
import {
  getWorkspaceCampaignsQueryKey,
  getWorkspaceDeliverablesQueryKey,
  useApproveWorkspaceDeliverable,
  useListWorkspaceCampaigns,
  useListWorkspaceChannels,
  useRequestWorkspaceDeliverableChanges,
  useSubmitWorkspaceDeliverable,
  useUpdateWorkspaceDeliverable,
} from "@workspace/api-client-react";
import { DeliverablePublishPanel } from "@/components/deliverable-publish-panel";
import { Button } from "@kasitek-labs/ui/button";
import { ContentStudio, getContentStatusMeta } from "@kasitek-labs/ui/content";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Label } from "@kasitek-labs/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { WorkspacePage } from "@/components/engagement-ui";
import { Layout } from "@/components/layout";
import { toast } from "@/hooks/use-toast";
import { ProtectedRoute } from "@/lib/auth";
import { createAgencyContentStudioAdapter } from "@/lib/content-adapter";
import { useWorkspaceHref } from "@/lib/embedded-workspace";
import { TENANT_ROUTE_ACCESS } from "@/lib/tenant-access";

export default function WorkspaceContentScreen() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialCampaign = searchParams.get("campaignId") || "";
  const [campaignFilter, setCampaignFilter] = useState(initialCampaign);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [changesTargetId, setChangesTargetId] = useState<string | null>(null);
  const [changesNote, setChangesNote] = useState("");
  const workspaceHref = useWorkspaceHref();
  const queryClient = useQueryClient();

  const { data: campaigns } = useListWorkspaceCampaigns();
  const { data: channelsData } = useListWorkspaceChannels();
  const updateDeliverable = useUpdateWorkspaceDeliverable();
  const submitDeliverable = useSubmitWorkspaceDeliverable();
  const approveDeliverable = useApproveWorkspaceDeliverable();
  const requestChanges = useRequestWorkspaceDeliverableChanges();

  const invalidateWorkspaceData = () => {
    void queryClient.invalidateQueries({ queryKey: getWorkspaceDeliverablesQueryKey() });
    void queryClient.invalidateQueries({ queryKey: getWorkspaceCampaignsQueryKey() });
  };

  const triggerRefresh = () => {
    setRefreshNonce((n) => n + 1);
    invalidateWorkspaceData();
  };

  async function runWorkflowAction(action: () => Promise<unknown>, successTitle: string) {
    try {
      await action();
      triggerRefresh();
      toast({ title: successTitle });
    } catch (reason) {
      toast({
        title: "Action failed",
        description: reason instanceof Error ? reason.message : "Could not update deliverable.",
      });
    }
  }

  async function submitChangesRequest() {
    if (!changesTargetId || !changesNote.trim()) return;
    try {
      await requestChanges.mutateAsync({
        id: changesTargetId,
        note: changesNote.trim(),
      });
      setChangesTargetId(null);
      setChangesNote("");
      triggerRefresh();
      toast({ title: "Changes requested" });
    } catch (reason) {
      toast({
        title: "Could not request changes",
        description: reason instanceof Error ? reason.message : undefined,
      });
    }
  }

  const adapter = useMemo(
    () =>
      createAgencyContentStudioAdapter({
        campaignId: campaignFilter || undefined,
        channels: (channelsData?.connections ?? []) as unknown as import("@kasitek-labs/contracts/content").ChannelConnectionSummary[],
        publishEnabled: channelsData?.configured !== false,
        onDataChanged: invalidateWorkspaceData,
        slots: {
          headerActions: {
            id: "agency-campaign-filter",
            render: () => (
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  value={campaignFilter || "all"}
                  onValueChange={(value) => {
                    const next = value === "all" ? "" : value;
                    setCampaignFilter(next);
                    const params = new URLSearchParams(searchParams);
                    if (next) params.set("campaignId", next);
                    else params.delete("campaignId");
                    setSearchParams(params, { replace: true });
                  }}
                >
                  <SelectTrigger aria-label="Filter by campaign" className="w-48">
                    <SelectValue placeholder="All campaigns" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All campaigns</SelectItem>
                    <SelectItem value="none">Standalone (no campaign)</SelectItem>
                    {(campaigns ?? []).map((campaign) => (
                      <SelectItem key={campaign.id} value={campaign.id}>
                        {campaign.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ),
          },
          campaignField: {
            id: "agency-campaign-field",
            render: ({ draft, onChangeDraft }) => (
              <div className="grid gap-1.5">
                <Label htmlFor="studio-campaign-select" className="text-xs font-medium">
                  Campaign (optional)
                </Label>
                <Select
                  value={draft.campaignId || "none"}
                  onValueChange={(value) =>
                    onChangeDraft((current) => ({
                      ...current,
                      campaignId: value === "none" ? null : value,
                    }))
                  }
                >
                  <SelectTrigger id="studio-campaign-select" aria-label="Campaign">
                    <SelectValue placeholder="Standalone (no campaign)" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Standalone (no campaign)</SelectItem>
                    {(campaigns ?? []).map((campaign) => (
                      <SelectItem key={campaign.id} value={campaign.id}>
                        {campaign.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ),
          },
          publishPanel: {
            id: "agency-publish-panel",
            render: ({ item }) =>
              channelsData?.configured === false ? null : (
                <DeliverablePublishPanel item={item} onUpdated={triggerRefresh} />
              ),
          },
          approvalBar: {
            id: "agency-approval-bar",
            render: ({ item }) => {
              const statusMeta = getContentStatusMeta(item.status);
              return (
                <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground">
                      Workflow · {statusMeta.label}
                    </span>
                    <Link
                      to={workspaceHref(`/work/${item.id}`)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                    >
                      Comments & versions
                      <ArrowUpRight className="size-3.5" />
                    </Link>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {item.status === "draft" ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={updateDeliverable.isPending}
                          onClick={() =>
                            void runWorkflowAction(
                              () =>
                                updateDeliverable.mutateAsync({
                                  id: item.id,
                                  status: "internal_review",
                                }),
                              "Moved to internal review",
                            )
                          }
                        >
                          Internal review
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={submitDeliverable.isPending}
                          onClick={() =>
                            void runWorkflowAction(
                              () => submitDeliverable.mutateAsync({ id: item.id }),
                              "Submitted for client review",
                            )
                          }
                        >
                          Submit to client
                        </Button>
                      </>
                    ) : null}
                    {item.status === "internal_review" || item.status === "changes_requested" ? (
                      <Button
                        type="button"
                        size="sm"
                        disabled={submitDeliverable.isPending}
                        onClick={() =>
                          void runWorkflowAction(
                            () => submitDeliverable.mutateAsync({ id: item.id }),
                            "Submitted for client review",
                          )
                        }
                      >
                        Submit for client review
                      </Button>
                    ) : null}
                    {item.status === "client_review" ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          disabled={approveDeliverable.isPending}
                          onClick={() =>
                            void runWorkflowAction(
                              () => approveDeliverable.mutateAsync({ id: item.id }),
                              "Content approved",
                            )
                          }
                        >
                          Approve
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setChangesTargetId(item.id)}
                        >
                          Request changes
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>
              );
            },
          },
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [campaignFilter, campaigns, channelsData, refreshNonce],
  );

  return (
    <ProtectedRoute allowedRoles={TENANT_ROUTE_ACCESS.content}>
      <Layout>
        <WorkspacePage className="max-w-7xl">
          <ContentStudio
            adapter={adapter}
            onError={(reason) =>
              toast({
                title: "Content studio error",
                description: reason instanceof Error ? reason.message : undefined,
              })
            }
          />

          <Dialog
            open={Boolean(changesTargetId)}
            onOpenChange={(open) => {
              if (!open) {
                setChangesTargetId(null);
                setChangesNote("");
              }
            }}
          >
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Request changes</DialogTitle>
                <DialogDescription>
                  Describe what needs to be updated before approval.
                </DialogDescription>
              </DialogHeader>
              <Textarea
                value={changesNote}
                onChange={(event) => setChangesNote(event.target.value)}
                className="min-h-24"
                placeholder="Clarify the headline and attach final creative."
              />
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setChangesTargetId(null);
                    setChangesNote("");
                  }}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  disabled={!changesNote.trim() || requestChanges.isPending}
                  onClick={() => void submitChangesRequest()}
                >
                  {requestChanges.isPending ? "Sending..." : "Request changes"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </WorkspacePage>
      </Layout>
    </ProtectedRoute>
  );
}
