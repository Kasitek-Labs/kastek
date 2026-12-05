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
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/hooks/use-toast";
import { AssetThumbnail, formatDateTime, PageHeader, StatusBadge, statusLabel } from "@/components/engagement-ui";
import { useWorkspaceHref } from "@/lib/embedded-workspace";

function captionFromContent(content: Record<string, unknown>) {
  const caption = content.caption;
  if (typeof caption === "string") return caption;
  const text = content.text;
  return typeof text === "string" ? text : "";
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
        content: { ...(data?.deliverable.content ?? {}), caption },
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
        <div className="space-y-8 p-4 sm:p-8">
          <Link to={workspaceHref("/work")} className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" />
            Work
          </Link>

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
                description={[data.deliverable.campaignName, data.deliverable.channel, statusLabel(data.deliverable.type)].filter(Boolean).join(" · ")}
                action={<StatusBadge status={data.deliverable.status} />}
              />

              <div className="grid gap-6 xl:grid-cols-[1.4fr_0.6fr]">
                <section className="space-y-4 rounded-lg border border-border bg-card p-5">
                  <h2 className="text-sm font-semibold">Working content</h2>
                  <Textarea value={caption} onChange={(event) => setCaption(event.target.value)} className="min-h-56" placeholder="Write the caption, copy or brief for this deliverable." />
                  <div className="flex justify-end">
                    <Button type="button" onClick={() => void saveContent()} disabled={updateDeliverable.isPending}>
                      {updateDeliverable.isPending ? "Saving..." : "Save content"}
                    </Button>
                  </div>

                  <div className="border-t border-border pt-5">
                    <h2 className="text-sm font-semibold">Comments</h2>
                    <div className="mt-3 space-y-3">
                      {data.comments.length ? data.comments.map((entry) => (
                        <div key={entry.id} className={`rounded-md px-3 py-3 text-sm ${entry.resolvedAt ? "bg-muted/20 opacity-70" : "bg-muted/40"}`}>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-medium">{entry.author.name || entry.author.email || "Workspace user"}</p>
                            <div className="flex items-center gap-2">
                              {entry.resolvedAt ? <span className="text-xs text-muted-foreground">Resolved</span> : null}
                              <p className="text-xs text-muted-foreground">{formatDateTime(entry.createdAt)}</p>
                              <button type="button" className="text-xs underline underline-offset-2" onClick={() => void toggleComment(entry.id, !entry.resolvedAt)}>
                                {entry.resolvedAt ? "Reopen" : "Resolve"}
                              </button>
                            </div>
                          </div>
                          <p className="mt-2 whitespace-pre-wrap text-muted-foreground">{entry.body}</p>
                        </div>
                      )) : <p className="text-sm text-muted-foreground">No comments yet.</p>}
                    </div>
                    <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                      <Textarea value={comment} onChange={(event) => setComment(event.target.value)} className="min-h-10 flex-1" placeholder="Add a comment" />
                      <Button type="button" variant="outline" onClick={() => void addComment()} disabled={!comment.trim() || createComment.isPending}>Comment</Button>
                    </div>
                  </div>
                </section>

                <aside className="space-y-4">
                  <section className="rounded-lg border border-border bg-card p-5">
                    <h2 className="text-sm font-semibold">Details</h2>
                    <dl className="mt-3 space-y-3 text-sm">
                      <div><dt className="text-muted-foreground">Assignee</dt><dd className="mt-1 font-medium">{data.deliverable.assignee?.name || data.deliverable.assignee?.email || "Unassigned"}</dd></div>
                      <div><dt className="text-muted-foreground">Due</dt><dd className="mt-1 font-medium">{data.deliverable.dueAt ? formatDateTime(data.deliverable.dueAt) : "No date"}</dd></div>
                      <div><dt className="text-muted-foreground">Type</dt><dd className="mt-1 font-medium">{statusLabel(data.deliverable.type)}</dd></div>
                      <div><dt className="text-muted-foreground">Channel</dt><dd className="mt-1 font-medium">{data.deliverable.channel || "None"}</dd></div>
                    </dl>
                  </section>

                  <section className="space-y-3 rounded-lg border border-border bg-card p-5">
                    <h2 className="text-sm font-semibold">Approval</h2>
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
                    {data.approvals.length ? (
                      <div className="space-y-2 border-t border-border pt-3">
                        {data.approvals.map((entry) => (
                          <div key={entry.id} className="text-xs text-muted-foreground">
                            <span className="font-medium text-foreground">{statusLabel(entry.decision)}</span> · {formatDateTime(entry.created_at)}
                            {entry.note ? <p className="mt-1">{entry.note}</p> : null}
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </section>

                  <section className="space-y-3 rounded-lg border border-border bg-card p-5">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold">Assets</h2>
                      <input ref={assetInput} id="deliverable-asset" type="file" className="sr-only" onChange={(event) => void uploadDeliverableAsset(event.target.files?.[0])} />
                      <Button asChild type="button" variant="outline" size="sm" disabled={uploadAsset.isPending}>
                        <label htmlFor="deliverable-asset" className="cursor-pointer">{uploadAsset.isPending ? "Uploading..." : "Upload"}</label>
                      </Button>
                    </div>
                    {assets.data?.length ? (
                      <div className="grid grid-cols-2 gap-2">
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
                    ) : <p className="text-sm text-muted-foreground">No assets attached.</p>}
                  </section>

                  <section className="rounded-lg border border-border bg-card p-5">
                    <h2 className="text-sm font-semibold">Versions</h2>
                    <div className="mt-3 space-y-2">
                      {data.versions.map((version, index) => {
                        const previous = data.versions[index + 1];
                        return (
                          <div key={version.id} className="text-xs text-muted-foreground">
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
                  <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-md bg-muted/40 p-3 text-xs">{JSON.stringify(versionPreview?.content ?? {}, null, 2)}</pre>
                </DialogContent>
              </Dialog>

              <Dialog open={!!versionCompare} onOpenChange={(open) => { if (!open) setVersionCompare(null); }}>
                <DialogContent className="sm:max-w-4xl">
                  <DialogHeader>
                    <DialogTitle>Compare versions</DialogTitle>
                    <DialogDescription>Version {versionCompare?.left} against version {versionCompare?.right}.</DialogDescription>
                  </DialogHeader>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <p className="mb-2 text-xs font-semibold">Version {versionCompare?.left}</p>
                      <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-md bg-muted/40 p-3 text-xs">{JSON.stringify(versionCompare?.leftContent ?? {}, null, 2)}</pre>
                    </div>
                    <div>
                      <p className="mb-2 text-xs font-semibold">Version {versionCompare?.right}</p>
                      <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-md bg-muted/40 p-3 text-xs">{JSON.stringify(versionCompare?.rightContent ?? {}, null, 2)}</pre>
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
        </div>
      </Layout>
    </ProtectedRoute>
  );
}
