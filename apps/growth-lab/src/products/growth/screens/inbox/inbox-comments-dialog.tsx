import * as React from "react";
import { MessageCircle } from "@/shared/icons";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Textarea } from "@kasitek-labs/ui/textarea";

type CommentState = "new" | "needs_review" | "replied";

type SocialComment = {
  id: string;
  provider: "instagram" | "facebook";
  connection: string;
  author: string;
  body: string;
  time: string;
  state: CommentState;
  reply?: string;
};

const initialComments: SocialComment[] = [
  {
    id: "comment_1",
    provider: "instagram",
    connection: "@kasi.studio",
    author: "Naledi Sithole",
    body: "Do you ship the spring boxes nationwide? I'm in Cape Town.",
    time: "Today 10:12",
    state: "new",
  },
  {
    id: "comment_2",
    provider: "instagram",
    connection: "@kasi.workshops",
    author: "Thabo Khumalo",
    body: "Is there still space in Saturday's content workshop?",
    time: "Today 09:44",
    state: "needs_review",
  },
  {
    id: "comment_3",
    provider: "facebook",
    connection: "KasiTek Studio Page",
    author: "Mpho Radebe",
    body: "Love the new menu. Is the winter special coming back?",
    time: "Yesterday 16:08",
    state: "replied",
    reply: "Thanks Mpho — it returns on 1 June. We'll share the full menu next week.",
  },
  {
    id: "comment_4",
    provider: "instagram",
    connection: "@kasi.studio",
    author: "Carla Mendes",
    body: "Sent a DM about my order — can you check?",
    time: "Yesterday 14:21",
    state: "new",
  },
];

const stateLabels: Record<CommentState, string> = {
  new: "New",
  needs_review: "Needs review",
  replied: "Replied",
};

export function InboxCommentsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [comments, setComments] = React.useState(initialComments);
  const [provider, setProvider] = React.useState("all");
  const [state, setState] = React.useState("all");
  const [editing, setEditing] = React.useState<Record<string, string>>({});

  const filtered = comments.filter((comment) => {
    if (provider !== "all" && comment.provider !== provider) return false;
    if (state !== "all" && comment.state !== state) return false;
    return true;
  });

  function draftWithAgent(comment: SocialComment) {
    const firstName = comment.author.split(" ")[0];
    const suggested =
      comment.provider === "instagram"
        ? `Hi ${firstName}, thanks for reaching out. We'll check this and send you the details shortly.`
        : `Hi ${firstName}, thanks for the message. We'll confirm and get back to you today.`;
    setEditing((current) => ({ ...current, [comment.id]: suggested }));
  }

  function sendReply(comment: SocialComment) {
    const text = (editing[comment.id] ?? "").trim();
    if (!text) return;
    setComments((current) =>
      current.map((item) =>
        item.id === comment.id
          ? { ...item, state: "replied", reply: text }
          : item,
      ),
    );
    setEditing((current) => ({ ...current, [comment.id]: "" }));
    toast.success("Reply sent.");
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Comments</DialogTitle>
          <DialogDescription className="sr-only">
            Public comments handled by the connected social agent.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter comments by channel"
            className="lab-native-select"
            value={provider}
            onChange={(event) => setProvider(event.target.value)}
          >
            <option value="all">All channels</option>
            <option value="instagram">Instagram</option>
            <option value="facebook">Facebook</option>
          </select>
          <select
            aria-label="Filter comments by state"
            className="lab-native-select"
            value={state}
            onChange={(event) => setState(event.target.value)}
          >
            <option value="all">All states</option>
            <option value="new">New</option>
            <option value="needs_review">Needs review</option>
            <option value="replied">Replied</option>
          </select>
          <span className="ml-auto text-xs tabular-nums text-muted-foreground">
            {filtered.length} {filtered.length === 1 ? "comment" : "comments"}
          </span>
        </div>

        {filtered.length ? (
          <ul className="divide-y rounded-lg border">
            {filtered.map((comment) => (
              <li key={comment.id} className="space-y-2 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="lab-pill capitalize">{comment.provider}</span>
                  <span className="text-sm font-medium">{comment.author}</span>
                  <span className="ml-auto text-xs text-muted-foreground">
                    {comment.time}
                  </span>
                  <span
                    className="lab-comment-state"
                    data-state={comment.state}
                  >
                    {stateLabels[comment.state]}
                  </span>
                </div>
                <p className="whitespace-pre-wrap break-words text-sm leading-6">
                  {comment.body}
                </p>
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <MessageCircle className="size-3.5" />
                  {comment.connection}
                </div>

                {comment.reply ? (
                  <div className="rounded-lg border bg-secondary/30 p-3">
                    <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
                      Your reply
                    </p>
                    <p className="mt-1 text-xs leading-5">{comment.reply}</p>
                  </div>
                ) : (
                  <div className="space-y-2 border-t pt-3">
                    <Textarea
                      aria-label={`Reply to ${comment.author}`}
                      rows={2}
                      value={editing[comment.id] ?? ""}
                      placeholder="Write a public reply…"
                      onChange={(event) =>
                        setEditing((current) => ({
                          ...current,
                          [comment.id]: event.target.value,
                        }))
                      }
                    />
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => draftWithAgent(comment)}
                      >
                        Draft with agent
                      </Button>
                      <Button
                        size="sm"
                        disabled={!(editing[comment.id] ?? "").trim()}
                        onClick={() => sendReply(comment)}
                      >
                        Send reply
                      </Button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-10 text-center text-sm text-muted-foreground">
            No matching comments
          </p>
        )}

        <p className="text-xs text-muted-foreground">
          Replies are posted from the selected social account.
        </p>
      </DialogContent>
    </Dialog>
  );
}
