import {
  canReviewItem,
  currentReviewStage,
  reviewKey,
  reviewStagesForPolicy,
  submissionError,
} from "./editorial";
import type { LabState } from "./lab-state";
import { STATUS_META } from "./marketing-fixtures";
import type { MarketingDeliverable as Item } from "./marketing-types";

export function issue(s: LabState, item: Item) {
  if (item.status !== "needs_review") return "Submit a revision first.";
  const campaign = s.campaigns.find((entry) => entry.id === item.campaignId);
  if (item.editorial?.reviewKey && item.editorial.reviewKey !== reviewKey(item, campaign))
    return "Brief or content changed. Resubmit for review.";
  return submissionError(item, s.templates);
}

export function reviewContent(s: LabState, items: Item[], reason = "") {
  for (const expected of items) {
    const item = s.deliverables.find((entry) => entry.id === expected.id);
    if (!item || item.version !== expected.version || item.status !== "needs_review")
      throw Error("Review changed. Refresh the selection.");
    if (!canReviewItem(s.library.policy, s.actor, item))
      throw Error("Review permission required.");
    const blocked = issue(s, item);
    if (!reason && blocked) throw Error(blocked);
    const e = (item.editorial ??= {});
    if (!Array.isArray(e.reviewStages))
      e.reviewStages = reviewStagesForPolicy(s.library.policy);
    const stage = currentReviewStage(s.library.policy, item);
    e.reviewKey = reviewKey(
      item,
      s.campaigns.find((entry) => entry.id === item.campaignId),
    );
    (e.decisions ??= []).push({
      version: item.version,
      actor: s.actor,
      at: new Date(s.now).toISOString(),
      reason,
      result: reason ? STATUS_META.changes_requested.label : "Approved",
      stage: stage === "internal" || stage === "client" ? stage : undefined,
    });
    if (reason) {
      item.status = "changes_requested";
    } else {
      const remaining = currentReviewStage(s.library.policy, item);
      item.status = remaining ? "needs_review" : "approved";
    }
  }
}
