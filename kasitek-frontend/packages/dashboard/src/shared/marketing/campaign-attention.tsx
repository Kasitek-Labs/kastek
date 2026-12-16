import * as React from "react";
import { Link } from "react-router";
import { AlertTriangle, ChevronRight } from "@/shared/icons";
import { LabPill } from "@/shared/components/lab-page";
import type { Attempt } from "./delivery-engine";
import type { AttentionItem } from "./campaign-insights";
import type { MarketingDeliverable } from "./marketing-types";

const toneClass = {
  danger: "border-red-500/35 bg-red-500/[0.06]",
  warning: "border-amber-500/35 bg-amber-500/[0.06]",
  info: "border-primary/25 bg-primary/[0.04]",
} as const;

export function CampaignAttentionList({
  items,
  emptyText = "Nothing needs attention right now.",
  compact = false,
}: {
  items: AttentionItem[];
  emptyText?: string;
  compact?: boolean;
}) {
  if (!items.length) {
    return <p className="text-xs text-muted-foreground">{emptyText}</p>;
  }
  return (
    <div className="grid gap-2">
      {items.map((item) => (
        <Link
          key={item.id}
          to={item.href}
          className={`flex flex-wrap items-start justify-between gap-2 rounded-lg border p-3 text-xs transition-colors hover:border-primary/45 ${toneClass[item.tone]}`}
        >
          <div className="flex min-w-0 flex-1 items-start gap-2">
            {item.tone === "danger" ? (
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-red-600 dark:text-red-400" />
            ) : (
              <span
                className={`mt-1 size-2 shrink-0 rounded-full ${
                  item.tone === "warning" ? "bg-amber-500" : "bg-primary"
                }`}
              />
            )}
            <div className="min-w-0">
              <div className="break-words font-medium text-foreground">{item.title}</div>
              {!compact || item.tone === "danger" ? (
                <div className="mt-0.5 break-words text-muted-foreground">{item.detail}</div>
              ) : null}
            </div>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 font-medium text-foreground">
            {item.actionLabel}
            <ChevronRight className="size-3.5" />
          </span>
        </Link>
      ))}
    </div>
  );
}

export function AttentionCountPill({ items }: { items: AttentionItem[] }) {
  if (!items.length) return <span className="text-xs text-muted-foreground">—</span>;
  const hasDanger = items.some((item) => item.tone === "danger");
  return (
    <LabPill tone={hasDanger ? "danger" : "warning"}>
      {items.length} attention
    </LabPill>
  );
}

function countAttempts(attempts: Attempt[]) {
  return {
    accepted: attempts.filter((attempt) =>
      ["delivered", "published", "completed", "exported", "accepted"].includes(attempt.status),
    ).length,
    stoppable: attempts.filter((attempt) =>
      ["queued", "processing"].includes(attempt.status),
    ).length,
    held: attempts.filter((attempt) => attempt.status === "held").length,
    stopped: attempts.filter((attempt) =>
      ["skipped", "cancelled"].includes(attempt.status),
    ).length,
    review: attempts.filter((attempt) =>
      ["failed", "unknown", "manual"].includes(attempt.status),
    ).length,
  };
}

export function ImpactSummary({
  action,
  attempts,
  deliverables = [],
  affectedIds = [],
}: {
  action: "pause" | "resume" | "close" | "offer";
  attempts: Attempt[];
  deliverables?: MarketingDeliverable[];
  affectedIds?: string[];
}) {
  const counts = countAttempts(attempts);
  if (action === "offer") {
    const affected = deliverables.filter((item) => affectedIds.includes(item.id));
    const published = affected.filter((item) =>
      ["published", "live"].includes(item.status),
    ).length;
    const reset = affected.length - published;
    return (
      <div className="grid gap-2 rounded-lg border bg-secondary/15 p-3 text-xs sm:grid-cols-2">
        <div>
          <div className="font-medium text-foreground">Accepted or complete deliveries</div>
          <div className="text-muted-foreground">
            {counts.accepted} · cannot be recalled
          </div>
        </div>
        <div>
          <div className="font-medium text-foreground">Queued or held work</div>
          <div className="text-muted-foreground">
            {counts.stoppable + counts.held} · held for review
          </div>
        </div>
        <div>
          <div className="font-medium text-foreground">Published content needing correction</div>
          <div className="text-muted-foreground">{published}</div>
        </div>
        <div>
          <div className="font-medium text-foreground">Unpublished affected content reset</div>
          <div className="text-muted-foreground">{reset}</div>
        </div>
      </div>
    );
  }
  const rows =
    action === "pause"
      ? [
          ["Accepted or complete · cannot be recalled", counts.accepted],
          ["Stoppable · held while paused", counts.stoppable],
          ["Already held", counts.held],
          ["Skipped or stopped", counts.stopped],
          ["Failed or unknown · keep for recovery", counts.review],
        ]
      : action === "resume"
        ? [
            ["Accepted or complete · kept", counts.accepted],
            ["Held or missed · resolve each item", counts.held],
            ["Queued work", counts.stoppable],
            ["Skipped or stopped", counts.stopped],
          ]
        : [
            ["Accepted or complete · cannot be recalled", counts.accepted],
            ["Pending or held · stopped on close", counts.stoppable + counts.held],
            ["Skipped or stopped", counts.stopped],
            ["Failed or unknown · manual review", counts.review],
          ];
  return (
    <div className="grid gap-2 rounded-lg border bg-secondary/15 p-3 text-xs sm:grid-cols-2">
      {rows.map(([label, value]) => (
        <div key={label} className="flex items-baseline justify-between gap-2">
          <span className="text-muted-foreground">{label}</span>
          <strong className="font-semibold tabular-nums text-foreground">{value}</strong>
        </div>
      ))}
    </div>
  );
}
