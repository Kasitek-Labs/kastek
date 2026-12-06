"use client";

import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, MessageSquareWarning } from "lucide-react";
import {
  getClientContentQueryKey,
  getClientDeliverableQueryKey,
  listClientContent,
  useCommentClientDeliverable,
  useDecideClientDeliverable,
  useGetClientDeliverable,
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
import { ClientLayout } from "@/components/client-layout";
import { EmptyPanel, formatDateTime } from "@/components/engagement-ui";
import { toast } from "@/hooks/use-toast";
import { ProtectedRoute } from "@/lib/auth";
import {
  clientAssetUrl,
  deliverableToContentItem,
  isStudioContentType,
} from "@/lib/content-adapter";

function ClientReviewWorkflowBar({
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
  const detail = useGetClientDeliverable(itemId, { enabled: Boolean(itemId) });
  const decide = useDecideClientDeliverable();
  const addComment = useCommentClientDeliverable();
  const [comment, setComment] = useState("");

  async function handleApprove() {
    try {
      await decide.mutateAsync({ id: itemId, decision: "approved" });
      await queryClient.invalidateQueries({ queryKey: getClientDeliverableQueryKey(itemId) });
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
      await queryClient.invalidateQueries({ queryKey: getClientDeliverableQueryKey(itemId) });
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
      {status === "client_review" ? (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            disabled={decide.isPending}
            onClick={() => void handleApprove()}
          >
            <Check className="size-3.5" />
            {decide.isPending ? "Approving..." : "Approve"}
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

export default function ClientContentScreen() {
  const queryClient = useQueryClient();
  const decide = useDecideClientDeliverable();
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [changesTargetId, setChangesTargetId] = useState<string | null>(null);
  const [changesNote, setChangesNote] = useState("");

  const triggerRefresh = () => {
    setRefreshNonce((n) => n + 1);
    void queryClient.invalidateQueries({ queryKey: getClientContentQueryKey() });
  };

  async function submitChanges() {
    if (!changesTargetId || !changesNote.trim()) return;
    try {
      await decide.mutateAsync({
        id: changesTargetId,
        decision: "changes_requested",
        note: changesNote.trim(),
      });
      await queryClient.invalidateQueries({
        queryKey: getClientDeliverableQueryKey(changesTargetId),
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
          searchPlaceholder: "Search content...",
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
        mediaUrl: clientAssetUrl,
        list: async () => ({ items: [] }),
        upload: async () => {
          throw new Error("Uploads are managed by your agency team.");
        },
      },
      list: async (query) => {
        const rows = await listClientContent();
        const search = query?.search?.trim().toLowerCase() ?? "";
        const typeFilter = query?.filters?.type;
        const statusFilter = query?.filters?.status;
        const platformFilter = query?.filters?.platform;

        const mapped = rows
          .filter((item) => isStudioContentType(item.type))
          .map((item) => deliverableToContentItem(item, clientAssetUrl))
          .filter((item) => {
            if (typeFilter && typeFilter !== "all" && item.type !== typeFilter) return false;
            if (statusFilter && statusFilter !== "all" && item.status !== statusFilter) return false;
            if (
              platformFilter &&
              platformFilter !== "all" &&
              !item.channels.includes(platformFilter) &&
              item.channel !== platformFilter
            ) {
              return false;
            }
            if (search) {
              const haystack = `${item.title} ${JSON.stringify(item.payload)}`.toLowerCase();
              if (!haystack.includes(search)) return false;
            }
            return true;
          });
        return { items: mapped };
      },
      slots: {
        empty: {
          id: "client-content-empty",
          render: () => (
            <EmptyPanel
              title="No content yet"
              description="Work ready for your review or published on your calendar will appear here."
            />
          ),
        },
        approvalBar: {
          id: "client-approval-bar",
          render: ({ item }) => (
            <ClientReviewWorkflowBar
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
    <ProtectedRoute audience="client">
      <ClientLayout>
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
              <DialogDescription>Describe what should be updated before approval.</DialogDescription>
            </DialogHeader>
            <Textarea
              value={changesNote}
              onChange={(event) => setChangesNote(event.target.value)}
              className="min-h-24"
              placeholder="Update the call to action before scheduling."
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
                disabled={!changesNote.trim() || decide.isPending}
                onClick={() => void submitChanges()}
              >
                {decide.isPending ? "Sending..." : "Request changes"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </ClientLayout>
    </ProtectedRoute>
  );
}
