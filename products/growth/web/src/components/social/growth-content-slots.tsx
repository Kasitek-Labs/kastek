import { useState } from "react";
import { Link } from "react-router";
import { Activity, Clock3, ExternalLink, FileText, RotateCcw, Sparkles } from "lucide-react";
import type { ContentDraft, ContentItem, ChannelPlatform } from "@kasitek-labs/contracts/content";
import type { ContentStudioSlots } from "@kasitek-labs/ui/content";
import { getChannelLabel } from "@kasitek-labs/contracts/content";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AskGrowthAgent } from "@/components/dashboard/agents/agent-context";
import { useGrowthAgents } from "@/components/dashboard/agents/agent-provider";
import { ContentSourceLinks } from "@/components/social/content-source-links";
import {
  formatDateTime,
  getPlatformLabel,
  getPublishJobStatusMeta,
  type SocialPlatform,
  type SocialPublishJobStatus,
} from "@/components/social/social-shared";
import { toGrowthPlatform } from "@/lib/content-studio-adapter";
import { apiUrl } from "@/lib/server-api";

type SocialPostActivityEvent = {
  id: string;
  type: string;
  status?: string;
  platform?: SocialPlatform;
  message?: string;
  occurredAt: string;
  source: "content" | "provider";
};

function toGrowthJobStatus(status: string): SocialPublishJobStatus {
  const upper = status.toUpperCase();
  if (
    upper === "PENDING" ||
    upper === "QUEUED" ||
    upper === "PROCESSING" ||
    upper === "PUBLISHED" ||
    upper === "FAILED" ||
    upper === "CANCELED"
  ) {
    return upper;
  }
  return "PENDING";
}

function formatEventLabel(event: SocialPostActivityEvent) {
  return event.type
    .replace(/[._]/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

export function GrowthHeaderAgentAction() {
  return (
    <AskGrowthAgent featureId="content" context={{ kind: "workspace" }}>
      Draft with AI
    </AskGrowthAgent>
  );
}

export function GrowthComposerAiAssist({
  draft,
  platform,
}: {
  draft: ContentDraft;
  platform?: ChannelPlatform;
}) {
  const agents = useGrowthAgents();
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={agents.loading}
      onClick={() => {
        const caption =
          draft.payload.type === "social_post"
            ? (platform
                ? draft.payload.variants.find((v) => v.platform === platform)?.content ||
                  draft.payload.caption
                : draft.payload.caption)
            : "";
        const brief = [
          platform
            ? `Improve this ${getChannelLabel(platform)} draft.`
            : "Help me draft content.",
          draft.title,
          caption,
          draft.prompt,
        ]
          .filter(Boolean)
          .join("\n\n");
        void agents.start(
          "content",
          draft.id ? { kind: "content_post", resourceId: draft.id } : { kind: "workspace" },
          brief,
        );
      }}
    >
      <Sparkles className="mr-1.5 size-3.5" aria-hidden="true" />
      Ask agent
    </Button>
  );
}

export function GrowthPublishPanel({
  item,
  onMutated,
}: {
  item: ContentItem;
  onMutated?: () => void;
}) {
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const jobs = item.publishJobs ?? [];

  async function runJobAction(jobId: string, action: "retry" | "cancel" | "run_now") {
    setBusyJobId(jobId);
    setError("");
    try {
      const response = await fetch(apiUrl(`/api/social/publish-jobs/${encodeURIComponent(jobId)}`), {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(payload.error || "Failed to update publish job");
      }
      onMutated?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Failed to update publish job");
    } finally {
      setBusyJobId(null);
    }
  }

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Delivery</h3>
          <p className="text-xs text-muted-foreground">
            Per-destination publish jobs and batch controls.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" asChild>
          <Link to={`/content/posts/${encodeURIComponent(item.id)}`}>
            <ExternalLink className="mr-1.5 size-3.5" />
            Details & insights
          </Link>
        </Button>
      </div>

      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}

      {jobs.length > 0 ? (
        <div className="space-y-2">
          {jobs.map((job) => {
            const growthPlatform = toGrowthPlatform(job.platform);
            const meta = getPublishJobStatusMeta(toGrowthJobStatus(job.status));
            const JobIcon = meta.icon;
            const busy = busyJobId === job.id;
            return (
              <div
                key={job.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 px-3 py-2 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 font-medium text-foreground">
                    <span>{getPlatformLabel(growthPlatform)}</span>
                    <Badge variant="outline" className={meta.className}>
                      <JobIcon className="mr-1 size-3" />
                      {meta.label}
                    </Badge>
                  </div>
                  {job.errorMessage ? (
                    <p className="text-destructive">{job.errorMessage}</p>
                  ) : job.publishedAt ? (
                    <p className="text-muted-foreground">
                      Published {formatDateTime(job.publishedAt)}
                    </p>
                  ) : job.scheduledFor ? (
                    <p className="text-muted-foreground">
                      Scheduled {formatDateTime(job.scheduledFor)}
                    </p>
                  ) : null}
                </div>

                {job.status !== "published" && job.status !== "canceled" ? (
                  <div className="flex flex-wrap gap-1.5">
                    {job.status === "failed" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => void runJobAction(job.id, "retry")}
                      >
                        <RotateCcw className="mr-1 size-3" />
                        Retry
                      </Button>
                    ) : null}
                    {(job.status === "pending" || job.status === "queued") ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => void runJobAction(job.id, "run_now")}
                      >
                        <Clock3 className="mr-1 size-3" />
                        Run now
                      </Button>
                    ) : null}
                    {(job.status === "pending" || job.status === "queued" || job.status === "failed") ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => void runJobAction(job.id, "cancel")}
                      >
                        Cancel
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          No delivery jobs recorded yet.
        </p>
      )}
    </section>
  );
}

export function GrowthDetailAside({ item }: { item: ContentItem }) {
  const [activityOpen, setActivityOpen] = useState(false);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityError, setActivityError] = useState("");
  const [events, setEvents] = useState<SocialPostActivityEvent[]>([]);

  async function openActivity() {
    setActivityOpen(true);
    setActivityLoading(true);
    setActivityError("");
    try {
      const response = await fetch(
        apiUrl(`/api/social/posts/${encodeURIComponent(item.id)}/activity`),
        { credentials: "include", cache: "no-store" },
      );
      const payload = (await response.json()) as {
        events?: SocialPostActivityEvent[];
        error?: string;
      };
      if (!response.ok) {
        throw new Error(payload.error || "Failed to load post activity");
      }
      setEvents(payload.events ?? []);
    } catch (reason) {
      setActivityError(
        reason instanceof Error ? reason.message : "Failed to load post activity",
      );
    } finally {
      setActivityLoading(false);
    }
  }

  return (
    <div className="space-y-3 border-t border-border pt-3">
      <ContentSourceLinks metadata={item.metadata} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" asChild>
          <Link to={`/content/posts/${encodeURIComponent(item.id)}`}>
            <ExternalLink className="mr-1.5 size-3.5" />
            Post details
          </Link>
        </Button>
        <Button type="button" size="sm" variant="outline" asChild>
          <Link to={`/content/templates?sourcePostId=${encodeURIComponent(item.id)}`}>
            <FileText className="mr-1.5 size-3.5" />
            Save as template
          </Link>
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => void openActivity()}>
          <Activity className="mr-1.5 size-3.5" />
          Activity
        </Button>
      </div>

      <Dialog open={activityOpen} onOpenChange={setActivityOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Post activity</DialogTitle>
            <DialogDescription>
              Durable delivery and provider events for this post.
            </DialogDescription>
          </DialogHeader>
          {activityLoading ? (
            <p className="text-sm text-muted-foreground">Loading activity...</p>
          ) : activityError ? (
            <p role="alert" className="text-sm text-destructive">
              {activityError}
            </p>
          ) : events.length ? (
            <div className="max-h-80 space-y-2 overflow-y-auto">
              {events.map((event) => (
                <div key={event.id} className="rounded-lg border border-border p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-foreground">{formatEventLabel(event)}</span>
                    <time className="text-muted-foreground">
                      {formatDateTime(event.occurredAt)}
                    </time>
                  </div>
                  <p className="mt-1 text-muted-foreground">
                    {event.platform
                      ? getPlatformLabel(event.platform)
                      : event.source === "provider"
                        ? "Provider"
                        : "Content"}
                    {event.message ? ` · ${event.message}` : ""}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No activity recorded yet.</p>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function GrowthEmptyPostsState({
  onCreatePost,
  context,
}: {
  onCreatePost?: () => void;
  context: { query?: { filters?: { status?: string } } };
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-14 text-center">
      <h2 className="text-base font-semibold text-foreground">No posts yet</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {context.query?.filters?.status === "published"
          ? "No published posts match the current filter."
          : "Draft or schedule a post across your connected channels."}
      </p>
      {onCreatePost ? (
        <Button type="button" className="mt-4" onClick={onCreatePost}>
          Create post
        </Button>
      ) : null}
    </div>
  );
}

export function buildGrowthContentSlots(options: {
  onMutated: () => void;
  onCreatePost?: () => void;
}): ContentStudioSlots {
  return {
    headerActions: {
      id: "growth-header-actions",
      render: () => <GrowthHeaderAgentAction />,
    },
    aiAssist: {
      id: "growth-ai-assist",
      render: ({ draft, platform }) => (
        <GrowthComposerAiAssist draft={draft} platform={platform} />
      ),
    },
    publishPanel: {
      id: "growth-publish-panel",
      render: ({ item }) => (
        <GrowthPublishPanel item={item} onMutated={options.onMutated} />
      ),
    },
    detailAside: {
      id: "growth-detail-aside",
      render: ({ item }) => <GrowthDetailAside item={item} />,
    },
    ...(options.onCreatePost
      ? {
          empty: {
            id: "growth-empty",
            render: (context) => (
              <GrowthEmptyPostsState
                context={context}
                onCreatePost={options.onCreatePost}
              />
            ),
          },
        }
      : {}),
  };
}
