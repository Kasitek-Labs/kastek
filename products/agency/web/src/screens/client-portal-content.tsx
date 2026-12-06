"use client";

import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, Check, MessageSquareWarning } from "lucide-react";
import {
  getWorkspaceDeliverableQueryKey,
  getWorkspaceDeliverablesQueryKey,
  listWorkspaceDeliverables,
  useApproveWorkspaceDeliverable,
  useCreateWorkspaceDeliverableComment,
  useGetWorkspaceDeliverable,
  useRequestWorkspaceDeliverableChanges,
} from "@workspace/api-client-react";
import { Button } from "@kasitek-labs/ui/button";
import { ContentStudio, type ContentStudioAdapter } from "@kasitek-labs/ui/content";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { ClientPortalPage } from "@/components/client-portal-shell";
import { EmptyPanel, formatDateTime } from "@/components/engagement-ui";
import { toast } from "@/hooks/use-toast";
import {
  deliverableToContentItem,
  isStudioContentType,
  workspaceAssetUrl,
} from "@/lib/content-adapter";

function PortalItemWorkflowBar({
  itemId,
  status,
  onChanged,
  onOpenChanges,
}: {
  itemId: string;
  status: string;
  onChanged: () => void;
  onOpenChanges: (id: string) => void;
}) {
  const queryClient = useQueryClient();
  const detail = useGetWorkspaceDeliverable(itemId, { enabled: Boolean(itemId) });
  const approve = useApproveWorkspaceDeliverable();
  const addComment = useCreateWorkspaceDeliverableComment();
  const [comment, setComment] = useState("");

  async function handleApprove() {
    try {
      await approve.mutateAsync({ id: itemId });
      await queryClient.invalidateQueries({ queryKey: getWorkspaceDeliverableQueryKey(itemId) });
      onChanged();
      toast({ title: "Approved" });
    } catch (reason) {
      toast({
        title: "Could not approve",
        description: reason instanceof Error ? reason.message : undefined,
      });
    }
  }

  async function handleComment() {
    if (!comment.trim()) return;
    try {
      await addComment.mutateAsync({ id: itemId, body: comment.trim() });
      setComment("");
      await queryClient.invalidateQueries({ queryKey: getWorkspaceDeliverableQueryKey(itemId) });
      toast({ title: "Comment added" });
    } catch (reason) {
      toast({
        title: "Could not add comment",
        description: reason instanceof Error ? reason.message : undefined,
      });
    }
  }

  return (
    <div className="space-y-4 border-t border-border pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {status === "client_review" ? (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              disabled={approve.isPending}
              onClick={() => void handleApprove()}
            >
              <Check className="size-3.5" />
              {approve.isPending ? "Approving..." : "Approve"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onOpenChanges(itemId)}
            >
              <MessageSquareWarning className="size-3.5" />
              Request changes
            </Button>
          </div>
        ) : null}
        <Link
          to={`/approvals/${itemId}`}
          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          Full details
          <ArrowUpRight className="size-3.5" />
        </Link>
      </div>

      <div className="space-y-2">
        <p className="text-xs font-semibold text-foreground">
          Comments {detail.data?.comments.length ? `(${detail.data.comments.length})` : ""}
        </p>
        {detail.data?.comments.length ? (
          <div className="max-h-44 space-y-2 overflow-y-auto pr-1">
            {detail.data.comments.map((entry) => (
              <div key={entry.id} className="rounded-lg border border-border bg-muted/20 p-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-foreground">
                    {entry.author.name || entry.author.email || "Reviewer"}
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    {formatDateTime(entry.createdAt)}
                  </span>
                </div>
                <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{entry.body}</p>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">No comments yet.</p>
        )}
        <div className="flex gap-2">
          <Textarea
            rows={2}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            placeholder="Leave feedback..."
            className="min-h-14 text-xs"
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!comment.trim() || addComment.isPending}
            onClick={() => void handleComment()}
          >
            Post
          </Button>
        </div>
      </div>
    </div>
  );
}

export default function ClientPortalContentScreen() {
  const queryClient = useQueryClient();
  const requestChanges = useRequestWorkspaceDeliverableChanges();
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [changesTargetId, setChangesTargetId] = useState<string | null>(null);
  const [changesNote, setChangesNote] = useState("");

  const triggerRefresh = () => {
    setRefreshNonce((n) => n + 1);
    void queryClient.invalidateQueries({ queryKey: getWorkspaceDeliverablesQueryKey() });
  };

  async function submitChanges() {
    if (!changesTargetId || !changesNote.trim()) return;
    try {
      await requestChanges.mutateAsync({
        id: changesTargetId,
        note: changesNote.trim(),
      });
      await queryClient.invalidateQueries({
        queryKey: getWorkspaceDeliverableQueryKey(changesTargetId),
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

  const adapter = useMemo<ContentStudioAdapter>(
    () => ({
      config: {
        title: "Content calendar",
        views: ["list", "calendar"],
        sections: ["content", "calendar"],
        defaultSection: "content",
        defaultView: "list",
        weekStartsMonday: true,
        labels: {
          searchPlaceholder: "Search shared content...",
        },
      },
      capabilities: {
        create: false,
        update: false,
        remove: false,
        move: false,
        approve: false,
        duplicate: false,
        reschedule: false,
        schedule: false,
        publish: false,
        mediaLibrary: false,
        templates: false,
        repurpose: false,
      },
      media: {
        mediaUrl: workspaceAssetUrl,
        list: async () => ({ items: [] }),
        upload: async () => {
          throw new Error("Uploads are managed by the agency team.");
        },
      },
      list: async (query) => {
        const filters = query?.filters;
        const rows = await listWorkspaceDeliverables({
          status: filters?.status && filters.status !== "all" ? filters.status : undefined,
          type: filters?.type && filters.type !== "all" ? filters.type : undefined,
          channel: filters?.platform && filters.platform !== "all" ? filters.platform : undefined,
          search: query?.search?.trim() || undefined,
        });
        return {
          items: rows
            .filter((item) => isStudioContentType(item.type) && item.status !== "draft" && item.status !== "internal_review")
            .map((item) => deliverableToContentItem(item, workspaceAssetUrl)),
        };
      },
      slots: {
        empty: {
          id: "portal-content-empty",
          render: () => (
            <EmptyPanel
              title="No content shared yet"
              description="Content ready for your review or scheduled on your calendar will appear here."
            />
          ),
        },
        approvalBar: {
          id: "portal-approval-bar",
          render: ({ item }) => (
            <PortalItemWorkflowBar
              itemId={item.id}
              status={item.status}
              onChanged={triggerRefresh}
              onOpenChanges={(id) => setChangesTargetId(id)}
            />
          ),
        },
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [refreshNonce],
  );

  return (
    <ClientPortalPage className="max-w-7xl">
      <ContentStudio
        adapter={adapter}
        onError={(reason) =>
          toast({
            title: "Could not load content",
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
            <DialogDescription>Tell your team what needs to be adjusted.</DialogDescription>
          </DialogHeader>
          <Textarea
            value={changesNote}
            onChange={(event) => setChangesNote(event.target.value)}
            className="min-h-24"
            placeholder="Clarify the headline or swap the first image."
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
              onClick={() => void submitChanges()}
            >
              {requestChanges.isPending ? "Sending..." : "Request changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </ClientPortalPage>
  );
}
