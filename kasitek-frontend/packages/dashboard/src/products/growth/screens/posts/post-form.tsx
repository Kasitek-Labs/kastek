import * as React from "react";

import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { Textarea } from "@kasitek-labs/ui/textarea";

import type { GrowthPost, PostStatus } from "../../data/growth-data";

export type PostFormValues = {
  content: string;
  channels: string[];
  status: PostStatus;
  scheduledAt: string | null;
};

const postChannels = ["Instagram", "Facebook", "LinkedIn"];

const postStatuses: { value: PostStatus; label: string }[] = [
  { value: "DRAFT", label: "Draft" },
  { value: "SCHEDULED", label: "Scheduled" },
  { value: "NEEDS_APPROVAL", label: "Needs review" },
  { value: "PUBLISHED", label: "Published" },
];

export function PostFormDialog({
  open,
  onOpenChange,
  post,
  initialContent,
  initialChannels,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  post?: GrowthPost | null;
  initialContent?: string;
  initialChannels?: string[];
  onSubmit: (values: PostFormValues) => void;
}) {
  const [content, setContent] = React.useState("");
  const [channels, setChannels] = React.useState<string[]>(["Instagram"]);
  const [status, setStatus] = React.useState<PostStatus>("DRAFT");
  const [scheduledAt, setScheduledAt] = React.useState("2026-12-09T09:00");
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    if (!open) return;
    setContent(post?.content ?? initialContent ?? "");
    setChannels(post?.channels ?? initialChannels ?? ["Instagram"]);
    setStatus(post?.status ?? "DRAFT");
    setScheduledAt(
      post?.scheduledAt
        ? new Date(post.scheduledAt).toISOString().slice(0, 16)
        : "2026-12-09T09:00",
    );
    setError("");
  }, [initialChannels, initialContent, open, post]);

  function toggleChannel(channel: string) {
    setChannels((current) =>
      current.includes(channel)
        ? current.filter((item) => item !== channel)
        : [...current, channel],
    );
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!content.trim()) {
      setError("Post content is required.");
      return;
    }
    if (!channels.length) {
      setError("Choose at least one channel.");
      return;
    }
    if (status === "SCHEDULED" && !scheduledAt) {
      setError("Choose a date and time to schedule this post.");
      return;
    }
    onSubmit({
      content: content.trim(),
      channels,
      status,
      scheduledAt:
        status === "SCHEDULED" && scheduledAt
          ? new Date(scheduledAt).toISOString()
          : post?.scheduledAt ?? null,
    });
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{post ? "Edit post" : "New post"}</DialogTitle>
          <DialogDescription>
            {post ? "Update the content and publishing state." : "Write a post for the demo workspace."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="post-content">Content</Label>
            <Textarea
              id="post-content"
              value={content}
              onChange={(event) => setContent(event.target.value)}
              placeholder="What do you want to say?"
              className="min-h-36"
              autoFocus
            />
            <p className="text-right text-[10px] text-muted-foreground">{content.length} characters</p>
          </div>

          <div className="space-y-2">
            <Label>Channels</Label>
            <div className="flex flex-wrap gap-4">
              {postChannels.map((channel) => (
                <label key={channel} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={channels.includes(channel)}
                    onCheckedChange={() => toggleChannel(channel)}
                  />
                  {channel}
                </label>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Status</Label>
              <Select value={status} onValueChange={(value) => setStatus(value as PostStatus)}>
                <SelectTrigger className="w-full" aria-label="Post status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {postStatuses.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {status === "SCHEDULED" ? (
              <div className="space-y-1.5">
                <Label htmlFor="post-schedule">Schedule</Label>
                <Input
                  id="post-schedule"
                  type="datetime-local"
                  value={scheduledAt}
                  onChange={(event) => setScheduledAt(event.target.value)}
                />
              </div>
            ) : null}
          </div>

          {error ? <p className="text-[11px] text-destructive">{error}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit">{post ? "Save changes" : "Create post"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
