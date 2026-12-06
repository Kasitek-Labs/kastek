"use client";

import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import {
  getWorkspaceAssetsQueryKey,
  getWorkspaceDeliverableQueryKey,
  getWorkspaceDeliverablesQueryKey,
  useApproveWorkspaceDeliverable,
  useCreateWorkspaceDeliverableComment,
  useDeleteWorkspaceAsset,
  useListWorkspaceAssets,
  useUploadWorkspaceAsset,
  useGetWorkspaceDeliverable,
  useRequestWorkspaceDeliverableChanges,
  useResolveWorkspaceDeliverableComment,
  useSubmitWorkspaceDeliverable,
  useUpdateWorkspaceDeliverable,
} from "@workspace/api-client-react";
import { Layout } from "@/components/layout";
import { ProtectedRoute } from "@/lib/auth";
import { TENANT_ROUTE_ACCESS } from "@/lib/tenant-access";
import { Button } from "@kasitek-labs/ui/button";
import { ChannelPreview } from "@kasitek-labs/ui/content";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { Skeleton } from "@kasitek-labs/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@kasitek-labs/ui/dialog";
import { toast } from "@/hooks/use-toast";
import { AssetThumbnail, DetailList, formatDateTime, PageHeader, PageSection, StatusBadge, statusLabel, WorkspacePage } from "@/components/engagement-ui";
import {
  deliverableAssetToMediaAttachment,
  deliverableToContentPayload,
  isStudioContentType,
  workspaceAssetUrl,
} from "@/lib/content-adapter";
import { useWorkspaceHref } from "@/lib/embedded-workspace";

function captionFromContent(content: Record<string, unknown>) {
  for (const key of ["caption", "bodyMarkdown", "primaryText", "text"] as const) {
    if (typeof content[key] === "string") return content[key];
  }
  return "";
}

function withUpdatedCopy(type: string, existing: Record<string, unknown>, copy: string): Record<string, unknown> {
  if (type === "email" || type === "blog_post" || typeof existing.bodyMarkdown === "string") {
    return { ...existing, bodyMarkdown: copy };
  }
  if (type === "ad_creative" || typeof existing.primaryText === "string") {
    return { ...existing, primaryText: copy };
  }
  return { ...existing, caption: copy };
}

export default function WorkspaceDeliverableScreen() {
  const params = useParams();
  const id = params.deliverableId ?? params.id ?? "";
  const workspaceHref = useWorkspaceHref();
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useGetWorkspaceDeliverable(id, { enabled: !!id });
  const updateDeliverable = useUpdateWorkspaceDeliverable();
  const submitDeliverable = useSubmitWorkspaceDeliverable();
  const approveDeliverable = useApproveWorkspaceDeliverable();
  const requestChanges = useRequestWorkspaceDeliverableChanges();
  const createComment = useCreateWorkspaceDeliverableComment();
  const resolveComment = useResolveWorkspaceDeliverableComment();
  const assets = useListWorkspaceAssets({ deliverableId: id });
  const uploadAsset = useUploadWorkspaceAsset();
  const deleteAsset = useDeleteWorkspaceAsset();
  const assetInput = useRef<HTMLInputElement>(null);
  const [caption, setCaption] = useState("");
  const [comment, setComment] = useState("");
  const [actionError, setActionError] = useState("");
  const [changesOpen, setChangesOpen] = useState(false);
  const [changeNote, setChangeNote] = useState("");
  const [versionPreview, setVersionPreview] = useState<{ version: number; content: Record<string, unknown> } | null>(null);
  const [versionCompare, setVersionCompare] = useState<{ left: number; right: number; leftContent: Record<string, unknown>; rightContent: Record<string, unknown> } | null>(null);

  useEffect(() => {
    if (data) setCaption(captionFromContent(data.deliverable.content));
  }, [data]);

  async function invalidate() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: getWorkspaceDeliverableQueryKey(id) }),
      queryClient.invalidateQueries({ queryKey: getWorkspaceDeliverablesQueryKey() }),
    ]);
  }

  async function saveContent() {
    setActionError("");
    try {
      await updateDeliverable.mutateAsync({
        id,
        content: withUpdatedCopy(data?.deliverable.type ?? "other", data?.deliverable.content ?? {}, caption),
      });
      await invalidate();
      toast({ title: "Deliverable saved" });
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : "Could not save the deliverable.");
    }
  }

  async function run(action: () => Promise<unknown>, message: string) {
    setActionError("");
    try {
      await action();
      await invalidate();
      toast({ title: message });
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : "Could not update the deliverable.");
    }
  }

  async function uploadDeliverableAsset(file: File | undefined) {
    if (!file) return;
    setActionError("");
    try {
      await uploadAsset.mutateAsync({ file, deliverableId: id });
      await queryClient.invalidateQueries({ queryKey: getWorkspaceAssetsQueryKey() });
      if (assetInput.current) assetInput.current.value = "";
      toast({ title: "Asset uploaded" });
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : "Could not upload the asset.");
    }
  }

  async function removeDeliverableAsset(assetId: string) {
    try {
      await deleteAsset.mutateAsync(assetId);
      await queryClient.invalidateQueries({ queryKey: getWorkspaceAssetsQueryKey() });
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : "Could not remove the asset.");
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

  async function toggleComment(commentId: string, resolved: boolean) {
    setActionError("");
    try {
      await resolveComment.mutateAsync({ id, commentId, resolved });
      await invalidate();
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : "Could not update the comment.");
    }
  }

  return (
    <ProtectedRoute allowedRoles={TENANT_ROUTE_ACCESS.work}>
      <Layout>
        <WorkspacePage>
          {error ? (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {error instanceof Error ? error.message : "Could not load the deliverable."}
            </p>
          ) : null}
          {actionError ? (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{actionError}</p>
          ) : null}
          {isLoading || !data ? (
            <div className="space-y-4">
              <Skeleton className="h-12 w-1/2" />
              <Skeleton className="h-96 w-full" />
            </div>
          ) : (
            <>
              <PageHeader
                title={data.deliverable.title}
                description={[data.deliverable.campaignName || "Standalone", data.deliverable.channel, statusLabel(data.deliverable.type)].filter(Boolean).join(" · ")}
                back={
                  <Link to={workspaceHref("/work")} className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
                    <ArrowLeft className="size-4" />
                    Work
                  </Link>
                }
                action={<StatusBadge status={data.deliverable.status} />}
              />

              <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_300px]">
                <div className="space-y-8">
                  {isStudioContentType(data.deliverable.type) ? (
                    <PageSection title="Channel preview">
                      {(() => {
                        const converted = deliverableToContentPayload({
                          ...data.deliverable,
                          content: withUpdatedCopy(data.deliverable.type, data.deliverable.content ?? {}, caption),
                        });
                        const media = (assets.data ?? []).map((asset, index) =>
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
                          <ChannelPreview
                            payload={converted.payload}
                            platform={converted.channels[0]}
                            media={media}
                            resolveMediaUrl={workspaceAssetUrl}
                          />
                        );
                      })()}
                    </PageSection>
                  ) : null}

                  <PageSection title="Working content">
                    <Textarea
                      value={caption}
                      onChange={(event) => setCaption(event.target.value)}
                      className="min-h-56"
                      placeholder="Write the caption, copy or brief for this deliverable."
                    />
                    <div className="flex justify-end">
                      <Button type="button" onClick={() => void saveContent()} disabled={updateDeliverable.isPending}>
                        {updateDeliverable.isPending ? "Saving..." : "Save content"}
                      </Button>
                    </div>
                  </PageSection>

                  <PageSection
                    title="Comments"
                    description={data.comments.length ? `${data.comments.length} ${data.comments.length === 1 ? "comment" : "comments"}` : undefined}
                  >
                    <div className="divide-y divide-border border-y border-border">
                      {data.comments.length ? data.comments.map((entry) => (
                        <div key={entry.id} className={`py-4 ${entry.resolvedAt ? "opacity-70" : ""}`}>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-sm font-medium">{entry.author.name || entry.author.email || "Workspace user"}</p>
                            <div className="flex items-center gap-3 text-xs text-muted-foreground">
                              {entry.resolvedAt ? <span>Resolved</span> : null}
                              <span>{formatDateTime(entry.createdAt)}</span>
                              <button type="button" className="underline underline-offset-2" onClick={() => void toggleComment(entry.id, !entry.resolvedAt)}>
                                {entry.resolvedAt ? "Reopen" : "Resolve"}
                              </button>
                            </div>
                          </div>
                          <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{entry.body}</p>
                        </div>
                      )) : <p className="py-6 text-sm text-muted-foreground">No comments yet.</p>}
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <Textarea value={comment} onChange={(event) => setComment(event.target.value)} className="min-h-10 flex-1" placeholder="Add a comment" />
                      <Button type="button" variant="outline" onClick={() => void addComment()} disabled={!comment.trim() || createComment.isPending}>Comment</Button>
                    </div>
                  </PageSection>
                </div>

                <aside className="space-y-6 xl:sticky xl:top-8 xl:self-start">
                  <section>
                    <h2 className="text-sm font-semibold">Details</h2>
                    <DetailList
                      className="mt-3"
                      items={[
                        { label: "Campaign", value: data.deliverable.campaignName || "Standalone" },
                        { label: "Assignee", value: data.deliverable.assignee?.name || data.deliverable.assignee?.email || "Unassigned" },
                        { label: "Due", value: data.deliverable.dueAt ? formatDateTime(data.deliverable.dueAt) : "No date" },
                        ...(data.deliverable.publishAt
                          ? [{ label: "Scheduled", value: formatDateTime(data.deliverable.publishAt) }]
                          : []),
                        { label: "Type", value: statusLabel(data.deliverable.type) },
                        { label: "Channel", value: data.deliverable.channel || "None" },
                      ]}
                    />
                  </section>

                  <section className="border-t border-border pt-6">
                    <h2 className="text-sm font-semibold">Approval</h2>
                    <div className="mt-3 space-y-2">
                      {data.deliverable.status === "draft" ? (
                        <Button type="button" className="w-full" variant="outline" onClick={() => void run(() => updateDeliverable.mutateAsync({ id, status: "internal_review" }), "Moved to internal review")} disabled={updateDeliverable.isPending}>
                          Move to internal review
                        </Button>
                      ) : null}
                      {["internal_review", "changes_requested"].includes(data.deliverable.status) ? (
                        <Button type="button" className="w-full" onClick={() => void run(() => submitDeliverable.mutateAsync({ id }), "Submitted for client review")} disabled={submitDeliverable.isPending}>
                          Submit for client review
                        </Button>
                      ) : null}
                      {data.deliverable.status === "client_review" ? (
                        <>
                          <Button type="button" className="w-full" onClick={() => void run(() => approveDeliverable.mutateAsync({ id }), "Deliverable approved")} disabled={approveDeliverable.isPending}>
                            Approve
                          </Button>
                          <Button type="button" variant="outline" className="w-full" onClick={() => setChangesOpen(true)}>
                            Request changes
                          </Button>
                        </>
                      ) : null}
                      {data.deliverable.status === "approved" ? (
                        <Button type="button" className="w-full" onClick={() => void run(() => updateDeliverable.mutateAsync({ id, status: "scheduled" }), "Marked as scheduled")} disabled={updateDeliverable.isPending}>
                          Mark as scheduled
                        </Button>
                      ) : null}
                      {data.deliverable.status === "scheduled" ? (
                        <Button type="button" className="w-full" onClick={() => void run(() => updateDeliverable.mutateAsync({ id, status: "published" }), "Marked as published")} disabled={updateDeliverable.isPending}>
                          Mark as published
                        </Button>
                      ) : null}
                    </div>
                    {data.approvals.length ? (
                      <div className="mt-4 space-y-2 border-t border-border pt-4">
                        {data.approvals.map((entry) => (
                          <div key={entry.id} className="text-xs text-muted-foreground">
                            <span className="font-medium text-foreground">{statusLabel(entry.decision)}</span> · {formatDateTime(entry.created_at)}
                            {entry.note ? <p className="mt-1">{entry.note}</p> : null}
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </section>

                  <section className="border-t border-border pt-6">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold">Assets</h2>
                      <input ref={assetInput} id="deliverable-asset" type="file" className="sr-only" onChange={(event) => void uploadDeliverableAsset(event.target.files?.[0])} />
                      <Button asChild type="button" variant="outline" size="sm" disabled={uploadAsset.isPending}>
                        <label htmlFor="deliverable-asset" className="cursor-pointer">{uploadAsset.isPending ? "Uploading..." : "Upload"}</label>
                      </Button>
                    </div>
                    {assets.data?.length ? (
                      <div className="mt-3 grid grid-cols-2 gap-2">
                        {assets.data.map((asset) => (
                          <div key={asset.id} className="space-y-1">
                            <AssetThumbnail url={asset.url} filename={asset.filename} className="h-24 w-full rounded-md" />
                            <div className="flex items-center justify-between gap-1">
                              <span className="truncate text-[10px] text-muted-foreground" title={asset.filename}>{asset.filename}</span>
                              <button type="button" className="text-[10px] text-destructive" onClick={() => void removeDeliverableAsset(asset.id)}>Remove</button>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : <p className="mt-3 text-sm text-muted-foreground">No assets attached.</p>}
                  </section>

                  <section className="border-t border-border pt-6">
                    <h2 className="text-sm font-semibold">Versions</h2>
                    <div className="mt-3 divide-y divide-border">
                      {data.versions.map((version, index) => {
                        const previous = data.versions[index + 1];
                        return (
                          <div key={version.id} className="py-2.5 text-xs text-muted-foreground first:pt-0 last:pb-0">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span><span className="font-medium text-foreground">Version {version.version}</span> · {formatDateTime(version.createdAt)}</span>
                              <span className="flex gap-2">
                                {previous ? <button type="button" className="underline underline-offset-2" onClick={() => setVersionCompare({ left: version.version, right: previous.version, leftContent: version.content, rightContent: previous.content })}>Compare</button> : null}
                                <button type="button" className="underline underline-offset-2" onClick={() => setVersionPreview({ version: version.version, content: version.content })}>View</button>
                              </span>
                            </div>
                            {version.note ? <p className="mt-1">{version.note}</p> : null}
                          </div>
                        );
                      })}
                      {!data.versions.length ? <p className="py-3 text-sm text-muted-foreground">No versions yet.</p> : null}
                    </div>
                  </section>
                </aside>
              </div>

              <Dialog open={!!versionPreview} onOpenChange={(open) => { if (!open) setVersionPreview(null); }}>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Version {versionPreview?.version}</DialogTitle>
                    <DialogDescription>Saved content for this version.</DialogDescription>
                  </DialogHeader>
                  <p className="whitespace-pre-wrap text-sm text-muted-foreground">
                    {captionFromContent(versionPreview?.content ?? {}) || "No content."}
                  </p>
                </DialogContent>
              </Dialog>

              <Dialog open={!!versionCompare} onOpenChange={(open) => { if (!open) setVersionCompare(null); }}>
                <DialogContent className="sm:max-w-4xl">
                  <DialogHeader>
                    <DialogTitle>Compare versions</DialogTitle>
                    <DialogDescription>Version {versionCompare?.left} against version {versionCompare?.right}.</DialogDescription>
                  </DialogHeader>
                  <div className="grid gap-6 sm:grid-cols-2">
                    <div>
                      <p className="mb-2 text-xs font-semibold">Version {versionCompare?.left}</p>
                      <p className="whitespace-pre-wrap rounded-md bg-muted/40 p-3 text-sm text-muted-foreground">
                        {captionFromContent(versionCompare?.leftContent ?? {}) || "No content."}
                      </p>
                    </div>
                    <div>
                      <p className="mb-2 text-xs font-semibold">Version {versionCompare?.right}</p>
                      <p className="whitespace-pre-wrap rounded-md bg-muted/40 p-3 text-sm text-muted-foreground">
                        {captionFromContent(versionCompare?.rightContent ?? {}) || "No content."}
                      </p>
                    </div>
                  </div>
                </DialogContent>
              </Dialog>

              <Dialog open={changesOpen} onOpenChange={setChangesOpen}>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Request changes</DialogTitle>
                    <DialogDescription>Tell the team what needs to change before approval.</DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4">
                    <Textarea value={changeNote} onChange={(event) => setChangeNote(event.target.value)} className="min-h-24" placeholder="Add the booking link and clarify the offer." />
                    <div className="flex justify-end gap-3">
                      <Button type="button" variant="outline" onClick={() => setChangesOpen(false)}>Cancel</Button>
                      <Button
                        type="button"
                        onClick={() => void run(async () => {
                          await requestChanges.mutateAsync({ id, note: changeNote.trim() });
                          setChangesOpen(false);
                          setChangeNote("");
                        }, "Changes requested")}
                        disabled={!changeNote.trim() || requestChanges.isPending}
                      >
                        {requestChanges.isPending ? "Sending..." : "Request changes"}
                      </Button>
                    </div>
                  </div>
                </DialogContent>
              </Dialog>
            </>
          )}
        </WorkspacePage>
      </Layout>
    </ProtectedRoute>
  );
}
