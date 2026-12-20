import { completed, type Attempt } from "./delivery-engine";
import type { MarketingDeliverable as Item } from "./marketing-types";

export type QueueState =
  | "draft"
  | "scheduled"
  | "processing"
  | "accepted"
  | "confirmed"
  | "failed"
  | "uncertain"
  | "held"
  | "cancelled";

export const QUEUE_STATE_META: Record<
  QueueState,
  { label: string; tone: "neutral" | "info" | "success" | "warning" | "danger" }
> = {
  draft: { label: "Draft", tone: "neutral" },
  scheduled: { label: "Scheduled", tone: "info" },
  processing: { label: "Processing", tone: "warning" },
  accepted: { label: "Accepted", tone: "info" },
  confirmed: { label: "Confirmed", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  uncertain: { label: "Uncertain", tone: "danger" },
  held: { label: "Held", tone: "warning" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

export function queueStateFor(item: Item, attempts: Attempt[]): QueueState {
  if (attempts.length) {
    if (attempts.some((a) => a.status === "failed")) return "failed";
    if (attempts.some((a) => a.status === "unknown")) return "uncertain";
    if (attempts.some((a) => a.status === "held")) return "held";
    if (attempts.some((a) => a.status === "processing")) return "processing";
    if (attempts.some((a) => ["accepted", "manual"].includes(a.status))) return "accepted";
    if (attempts.some((a) => a.status === "queued")) return "scheduled";
    if (attempts.some((a) => completed(a))) return "confirmed";
    if (attempts.every((a) => ["cancelled", "skipped"].includes(a.status))) return "cancelled";
  }
  if (["published", "live"].includes(item.status)) return "confirmed";
  if (item.status === "paused") return "held";
  if (["approved", "preloaded", "scheduled"].includes(item.status)) return "scheduled";
  return "draft";
}
