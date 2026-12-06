"use client";

import { useState } from "react";
import {
  useActOnWorkspaceDeliverablePublishJob,
  usePreflightWorkspaceDeliverable,
  usePublishWorkspaceDeliverable,
  useSyncWorkspaceDeliverableInsights,
  type WorkspaceDeliverableInsights,
  type WorkspaceDeliverablePreflight,
  type WorkspacePublishJob,
} from "@workspace/api-client-react";
import type { ContentItem } from "@kasitek-labs/contracts/content";
import { Badge } from "@kasitek-labs/ui/badge";
import { Button } from "@kasitek-labs/ui/button";
import { toast } from "@/hooks/use-toast";

export function DeliverablePublishPanel({
  item,
  onUpdated,
}: {
  item: ContentItem;
  onUpdated: () => void;
}) {
  const preflightMutation = usePreflightWorkspaceDeliverable();
  const publishMutation = usePublishWorkspaceDeliverable();
  const jobActionMutation = useActOnWorkspaceDeliverablePublishJob();
  const syncInsightsMutation = useSyncWorkspaceDeliverableInsights();

  const [preflight, setPreflight] = useState<WorkspaceDeliverablePreflight | null>(null);
  const [insightsOverride, setInsightsOverride] = useState<WorkspaceDeliverableInsights | null>(null);

  if (item.type !== "social_post") return null;

  const metadata = (item.metadata ?? {}) as Record<string, unknown>;
  const jobs = Array.isArray(metadata.publishJobs)
    ? (metadata.publishJobs as WorkspacePublishJob[])
    : [];
  const storedInsights =
    (insightsOverride ??
      (metadata.insights as WorkspaceDeliverableInsights | undefined)) ||
    null;

  async function runPreflight() {
    try {
      const res = await preflightMutation.mutateAsync({ id: item.id });
      setPreflight(res);
    } catch (reason) {
      toast({
        title: "Preflight failed",
        description: reason instanceof Error ? reason.message : undefined,
      });
    }
  }

  async function publishNow() {
    try {
      await publishMutation.mutateAsync({ id: item.id, executeImmediate: true });
      toast({ title: "Publishing started" });
      onUpdated();
    } catch (reason) {
      toast({
        title: "Publish failed",
        description: reason instanceof Error ? reason.message : undefined,
      });
    }
  }

  async function actOnJob(jobId: string, action: "retry" | "cancel" | "run_now") {
    try {
      await jobActionMutation.mutateAsync({ id: item.id, jobId, action });
      toast({ title: `Job ${action.replace("_", " ")}` });
      onUpdated();
    } catch (reason) {
      toast({
        title: "Job action failed",
        description: reason instanceof Error ? reason.message : undefined,
      });
    }
  }

  async function syncInsights() {
    try {
      const res = await syncInsightsMutation.mutateAsync(item.id);
      setInsightsOverride(res.insights);
      onUpdated();
      toast({ title: "Insights synced" });
    } catch (reason) {
      toast({
        title: "Insights sync failed",
        description: reason instanceof Error ? reason.message : undefined,
      });
    }
  }

  const hasPublished = jobs.some((job) => job.status === "published");

  return (
    <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-foreground">
          Publishing &amp; insights
        </span>
        <div className="flex flex-wrap gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={preflightMutation.isPending}
            onClick={() => void runPreflight()}
          >
            {preflightMutation.isPending ? "Checking…" : "Check readiness"}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={publishMutation.isPending}
            onClick={() => void publishNow()}
          >
            {publishMutation.isPending ? "Publishing…" : "Publish now"}
          </Button>
          {hasPublished ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={syncInsightsMutation.isPending}
              onClick={() => void syncInsights()}
            >
              {syncInsightsMutation.isPending ? "Syncing…" : "Sync insights"}
            </Button>
          ) : null}
        </div>
      </div>

      {preflight ? (
        <div className="space-y-1.5 rounded-lg border border-border bg-card p-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-medium">Preflight</span>
            <Badge variant={preflight.status === "READY" ? "default" : "destructive"}>
              {preflight.status}
            </Badge>
          </div>
          {preflight.targets.map((target) => (
            <div
              key={`${target.platform}-${target.accountName}`}
              className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground"
            >
              <span className="capitalize text-foreground">
                {target.platform} · {target.accountName}
              </span>
              <span>
                {target.status === "READY" ? "Ready" : target.message || target.state}
              </span>
            </div>
          ))}
        </div>
      ) : null}

      {jobs.length > 0 ? (
        <ul className="space-y-1.5 text-xs">
          {jobs.map((job) => (
            <li
              key={job.jobId}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-2.5 py-2"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className="font-medium capitalize">{job.platform}</span>
                  <Badge
                    variant={
                      job.status === "published"
                        ? "default"
                        : job.status === "failed"
                          ? "destructive"
                          : "outline"
                    }
                  >
                    {job.status}
                  </Badge>
                </div>
                {job.errorMessage ? (
                  <p className="text-destructive">{job.errorMessage}</p>
                ) : null}
                {job.externalUrl ? (
                  <a
                    href={job.externalUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-block text-primary underline underline-offset-2"
                  >
                    View live post
                  </a>
                ) : null}
              </div>
              <div className="flex items-center gap-1">
                {job.status === "failed" ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={jobActionMutation.isPending}
                    onClick={() => void actOnJob(job.jobId, "retry")}
                  >
                    Retry
                  </Button>
                ) : null}
                {job.status === "queued" || job.status === "pending" ? (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={jobActionMutation.isPending}
                      onClick={() => void actOnJob(job.jobId, "run_now")}
                    >
                      Run now
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={jobActionMutation.isPending}
                      onClick={() => void actOnJob(job.jobId, "cancel")}
                    >
                      Cancel
                    </Button>
                  </>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      {storedInsights && storedInsights.platforms.length > 0 ? (
        <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-card p-2.5 text-xs">
          <div>
            <span className="text-muted-foreground">Impressions</span>
            <p className="text-sm font-semibold tabular-nums">
              {storedInsights.totalImpressions.toLocaleString()}
            </p>
          </div>
          <div>
            <span className="text-muted-foreground">Engagements</span>
            <p className="text-sm font-semibold tabular-nums">
              {storedInsights.totalEngagements.toLocaleString()}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
