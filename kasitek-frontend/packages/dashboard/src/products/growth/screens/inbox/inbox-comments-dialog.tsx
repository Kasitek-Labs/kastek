import * as React from "react";
import { MessageCircle } from "@/shared/icons";
import { toast } from "sonner";
import { useAgentsStore } from "@/shared/agents/agents-store";
import { useAgentController } from "@/shared/agents/agent-controller";
import {
  canAgentRespondToMention,
  extractAgentMentions,
  mentionInstruction,
} from "@/shared/agents/mentions";
import { grantLevel } from "@/shared/agents/templates";

import { Button } from "@kasitek-labs/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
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
  agentReplies?: Array<{ id: string; author: string; body: string }>;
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
  const agentsStore = useAgentsStore();
  const controller = useAgentController();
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
    const fallback =
      comment.provider === "instagram"
        ? `Hi ${firstName}, thanks for reaching out. We'll check this and send you the details shortly.`
        : `Hi ${firstName}, thanks for the message. We'll confirm and get back to you today.`;
    if (!agentsStore.scope.canRun || agentsStore.scope.isReviewer) {
      setEditing((current) => ({ ...current, [comment.id]: fallback }));
      return;
    }
    const agent = agentsStore.agents.find(
      (item) =>
        item.status === "active" &&
        canAgentRespondToMention(item) &&
        grantLevel(item.grants, "draft_reply") !== "denied",
    );
    if (!agent) {
      setEditing((current) => ({ ...current, [comment.id]: fallback }));
      toast.info("No active agent can draft replies. Inserted a local suggestion.");
      return;
    }
    const result = controller.requestRun(agent.id, {
      instruction: `Draft a public reply to ${comment.author}'s ${comment.provider} comment: ${comment.body}`,
      trigger: "mention",
      sourceEventId: `social_comment:${comment.id}:${agent.id}`,
      sourceRef: {
        kind: "manual",
        id: comment.id,
        label: `${comment.provider} comment · ${comment.author}`,
      },
      context: { workspaceName: agentsStore.scope.label },
    });
    const action = result.run?.actions.find((item) => item.kind === "draft_reply");
    const suggested =
      action?.payload?.reply?.text ??
      result.run?.outputs.find((output) => output.kind === "reply")?.detail;
    if (!result.ok || !suggested) {
      setEditing((current) => ({ ...current, [comment.id]: fallback }));
      toast.info("Inserted a local suggestion — review before sending.");
      return;
    }
    setEditing((current) => ({ ...current, [comment.id]: suggested }));
    toast.success(`Draft from ${agent.name} inserted — review before sending.`);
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
    if (agentsStore.scope.isReviewer) return;
    const mentions = extractAgentMentions(text, agentsStore.agents).filter(
      canAgentRespondToMention,
    );
    if (!mentions.length || !agentsStore.scope.canRun) return;
    for (const agent of mentions) {
      const result = controller.requestRun(agent.id, {
        instruction: mentionInstruction(agent, text, `${comment.provider} reply to ${comment.author}`),
        trigger: "mention",
        sourceEventId: `social_comment_reply:${comment.id}:${agent.id}`,
        sourceRef: {
          kind: "manual",
          id: comment.id,
          label: `${comment.provider} comment · ${comment.author}`,
        },
        context: { workspaceName: agentsStore.scope.label },
      });
      if (!result.ok || !result.run) continue;
      const pending = result.run.actions.filter(
        (action) => action.status === "pending" && action.requiresApproval,
      ).length;
      const body =
        result.run.status === "awaiting_approval" && pending > 0
          ? `Prepared work awaiting approval (${pending} action${pending === 1 ? "" : "s"}).`
          : result.run.outcome ?? result.run.summary ?? "Completed.";
      const replyId = `social_agent_${result.run.id}`;
      setComments((current) =>
        current.map((item) =>
          item.id === comment.id
            ? {
                ...item,
                agentReplies: item.agentReplies?.some((reply) => reply.id === replyId)
                  ? item.agentReplies
                  : [
                      ...(item.agentReplies ?? []),
                      { id: replyId, author: `${agent.name} · AI agent`, body },
                    ],
              }
            : item,
        ),
      );
    }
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
          <Select value={provider} onValueChange={setProvider}>
            <SelectTrigger
              aria-label="Filter comments by channel"
              className="lab-native-select min-h-0 shadow-none"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All channels</SelectItem>
              <SelectItem value="instagram">Instagram</SelectItem>
              <SelectItem value="facebook">Facebook</SelectItem>
            </SelectContent>
          </Select>
          <Select value={state} onValueChange={setState}>
            <SelectTrigger
              aria-label="Filter comments by state"
              className="lab-native-select min-h-0 shadow-none"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All states</SelectItem>
              <SelectItem value="new">New</SelectItem>
              <SelectItem value="needs_review">Needs review</SelectItem>
              <SelectItem value="replied">Replied</SelectItem>
            </SelectContent>
          </Select>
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
                {comment.agentReplies?.length ? (
                  <div className="space-y-1.5">
                    {comment.agentReplies.map((reply) => (
                      <div key={reply.id} className="rounded-lg border bg-card p-2.5 text-xs">
                        <strong className="block text-[10px] uppercase tracking-[0.04em] text-muted-foreground">
                          {reply.author}
                        </strong>
                        <p className="mt-1 leading-5">{reply.body}</p>
                      </div>
                    ))}
                  </div>
                ) : null}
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
