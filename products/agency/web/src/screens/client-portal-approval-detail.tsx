"use client";

import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import {
  getWorkspaceDeliverableQueryKey,
  getWorkspaceDeliverablesQueryKey,
  useApproveWorkspaceDeliverable,
  useCreateWorkspaceDeliverableComment,
  useGetWorkspaceDeliverable,
  useListWorkspaceAssets,
  useRequestWorkspaceDeliverableChanges,
} from "@workspace/api-client-react";
import { Button } from "@kasitek-labs/ui/button";
import { ChannelPreview } from "@kasitek-labs/ui/content";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@kasitek-labs/ui/dialog";
import { Skeleton } from "@kasitek-labs/ui/skeleton";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { AssetThumbnail, formatDateTime, PageHeader, PageSection, StatusBadge, statusLabel } from "@/components/engagement-ui";
import { ClientPortalPage } from "@/components/client-portal-shell";
import { toast } from "@/hooks/use-toast";
import {
  deliverableAssetToMediaAttachment,
  deliverableToContentPayload,
  isStudioContentType,
  workspaceAssetUrl,
} from "@/lib/content-adapter";
import { useRouter } from "@/lib/navigation";

function captionFromContent(content: Record<string, unknown>) {
  for (const key of ["caption", "bodyMarkdown", "primaryText", "text"] as const) {
    if (typeof content[key] === "string") return content[key];
  }
  return "";
}

export default function ClientPortalApprovalDetail() {
  const params = useParams();
  const id = params.id ?? "";
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useGetWorkspaceDeliverable(id, { enabled: !!id });
  const assets = useListWorkspaceAssets({ deliverableId: id });
  const approve = useApproveWorkspaceDeliverable();
  const requestChanges = useRequestWorkspaceDeliverableChanges();
  const createComment = useCreateWorkspaceDeliverableComment();
  const [comment, setComment] = useState("");
  const [changesOpen, setChangesOpen] = useState(false);
  const [changeNote, setChangeNote] = useState("");
  const [actionError, setActionError] = useState("");

  async function invalidate() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: getWorkspaceDeliverableQueryKey(id) }),
      queryClient.invalidateQueries({ queryKey: getWorkspaceDeliverablesQueryKey() }),
    ]);
  }

  async function approveWork() {
    setActionError("");
    try {
      await approve.mutateAsync({ id });
      await invalidate();
      toast({ title: "Work approved" });
      router.push("/approvals");
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : "Could not approve the work.");
    }
  }

  async function submitChanges() {
    setActionError("");
    if (!changeNote.trim()) return;
    try {
      await requestChanges.mutateAsync({ id, note: changeNote.trim() });
      await invalidate();
      setChangesOpen(false);
      setChangeNote("");
      toast({ title: "Changes requested" });
      router.push("/approvals");
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : "Could not request changes.");
    }
  }

  async function addComment() {
    if (!comment.trim()) return;
    setActionError("");
    try {
      await createComment.mutateAsync({ id, body: comment.trim() });
      setComment("");
      await invalidate();
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : "Could not add the comment.");
    }
  }

  const deliverable = data?.deliverable;
  const content = deliverable ? captionFromContent(deliverable.content) : "";
  const canDecide = deliverable?.status === "client_review";
  const converted = deliverable && isStudioContentType(deliverable.type)
    ? deliverableToContentPayload(deliverable)
    : null;
  const previewMedia = (assets.data ?? []).map((asset, index) =>
    deliverableAssetToMediaAttachment(
      {
        id: asset.id,
        kind: asset.kind,
        filename: asset.filename,
        displayName: asset.displayName,
        altText: asset.defaultAltText,
        contentType: asset.contentType,
        byteSize: asset.byteSize,
        url: asset.url,
        position: index,
      },
      index,
      workspaceAssetUrl,
    ),
  );

  return (
    <ClientPortalPage>
      {error ? (
        <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          {error instanceof Error ? error.message : "Could not load the approval."}
        </p>
      ) : null}
      {actionError ? (
        <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{actionError}</p>
      ) : null}

      {isLoading || !data || !deliverable ? (
        <div className="space-y-4">
          <Skeleton className="h-12 w-1/2" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : (
        <>
          <PageHeader
            back={
              <Link to="/approvals" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
                <ArrowLeft className="size-4" />
                Approvals
              </Link>
            }
            title={deliverable.title}
            description={[deliverable.campaignName || "Standalone", deliverable.channel, statusLabel(deliverable.type)].filter(Boolean).join(" · ")}
            action={<StatusBadge status={deliverable.status} />}
          />

          <PageSection title="Content">
            {converted ? (
              <ChannelPreview
                payload={converted.payload}
                platform={converted.channels[0]}
                media={previewMedia}
                resolveMediaUrl={workspaceAssetUrl}
              />
            ) : content ? (
              <p className="whitespace-pre-wrap text-[15px] leading-7">{content}</p>
            ) : (
              <p className="text-sm text-muted-foreground">No content added.</p>
            )}
            {deliverable.externalUrl ? (
              <a
                href={deliverable.externalUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-3 inline-block text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
              >
                Open item
              </a>
            ) : null}
            {!converted && assets.data?.length ? (
              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                {assets.data.map((asset) => (
                  <AssetThumbnail
                    key={asset.id}
                    url={asset.url}
                    filename={asset.filename}
                    className="h-40 w-full rounded-md"
                  />
                ))}
              </div>
            ) : null}
          </PageSection>

          <PageSection
            title="Comments"
            description={data.comments.length ? `${data.comments.length} ${data.comments.length === 1 ? "comment" : "comments"}` : undefined}
          >
            <div className="divide-y divide-border border-y border-border">
              {data.comments.length ? data.comments.map((entry) => (
                <div key={entry.id} className="py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-medium">{entry.author.name || entry.author.email || "Workspace user"}</p>
                    <p className="text-xs text-muted-foreground">{formatDateTime(entry.createdAt)}</p>
                  </div>
                  <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{entry.body}</p>
                </div>
              )) : <p className="py-6 text-sm text-muted-foreground">No comments yet.</p>}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Textarea
                value={comment}
                onChange={(event) => setComment(event.target.value)}
                className="min-h-10 flex-1"
                placeholder="Add a comment"
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => void addComment()}
                disabled={!comment.trim() || createComment.isPending}
              >
                Comment
              </Button>
            </div>
          </PageSection>

          <PageSection title="Decision">
            {canDecide ? (
              <div className="flex flex-wrap gap-2">
                <Button type="button" onClick={() => void approveWork()} loading={approve.isPending} loadingLabel="Approving...">
                  Approve
                </Button>
                <Button type="button" variant="outline" onClick={() => setChangesOpen(true)}>
                  Request changes
                </Button>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                This item is {statusLabel(deliverable.status).toLowerCase()}.
              </p>
            )}
            {data.approvals.length ? (
              <div className="mt-5 space-y-2 border-t border-border pt-4">
                {data.approvals.map((entry) => (
                  <div key={entry.id} className="text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">{statusLabel(entry.decision)}</span> · {formatDateTime(entry.created_at)}
                    {entry.note ? <p className="mt-1">{entry.note}</p> : null}
                  </div>
                ))}
              </div>
            ) : null}
          </PageSection>

          <Dialog open={changesOpen} onOpenChange={setChangesOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Request changes</DialogTitle>
                <DialogDescription>Tell the agency what needs to change.</DialogDescription>
              </DialogHeader>
              <div className="space-y-4">
                <Textarea
                  value={changeNote}
                  onChange={(event) => setChangeNote(event.target.value)}
                  className="min-h-24"
                  placeholder="Add the booking link and clarify the offer."
                />
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => setChangesOpen(false)}>Cancel</Button>
                  <Button
                    type="button"
                    onClick={() => void submitChanges()}
                    loading={requestChanges.isPending}
                    loadingLabel="Sending..."
                    disabled={!changeNote.trim()}
                  >
                    Request changes
                  </Button>
                </DialogFooter>
              </div>
            </DialogContent>
          </Dialog>
        </>
      )}
    </ClientPortalPage>
  );
}
