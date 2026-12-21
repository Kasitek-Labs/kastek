import {
  CONNECTION_LOST_REASON,
  MISSED_APPROVAL_REASON,
  completed,
  type Attempt,
} from "./delivery-engine";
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

export type HoldReasonKind = "missed_approval" | "connection_lost" | "other";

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

export function classifyHoldReason(reason?: string): HoldReasonKind {
  if (!reason) return "other";
  if (/missed approval|approval required|approval expired/i.test(reason)) return "missed_approval";
  if (/connection lost|reconnect|disconnect|connect /i.test(reason)) return "connection_lost";
  return "other";
}

export function queueRemediationFor(attempts: Attempt[]): {
  kind: HoldReasonKind | "uncertain" | "failed" | "none";
  label: string;
  remediation: string;
} {
  if (attempts.some((a) => a.status === "unknown")) {
    return {
      kind: "uncertain",
      label: "Uncertain · Reconcile",
      remediation: "Reconcile the provider receipt before retrying",
    };
  }
  const held = attempts.filter((a) => a.status === "held");
  if (held.length) {
    const reasons = held.map((a) => a.history.at(-1)?.reason ?? "");
    if (reasons.some((r) => classifyHoldReason(r) === "missed_approval")) {
      return {
        kind: "missed_approval",
        label: "Held · Missed approval",
        remediation: MISSED_APPROVAL_REASON,
      };
    }
    if (reasons.some((r) => classifyHoldReason(r) === "connection_lost")) {
      return {
        kind: "connection_lost",
        label: "Held · Connection lost",
        remediation: CONNECTION_LOST_REASON,
      };
    }
    return {
      kind: "other",
      label: "Held",
      remediation: reasons.find(Boolean) || "Resolve the blocker, then resume",
    };
  }
  if (attempts.some((a) => a.status === "failed")) {
    return {
      kind: "failed",
      label: "Failed · Retry",
      remediation: "Review the failure and retry confirmed failed targets",
    };
  }
  return { kind: "none", label: "", remediation: "" };
}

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
