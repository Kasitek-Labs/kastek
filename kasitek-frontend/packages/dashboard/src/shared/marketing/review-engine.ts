import type { Attempt } from "./delivery-engine";
import {
  canReviewItem,
  currentReviewStage,
  reviewKey,
  reviewStagesForPolicy,
  submissionError,
  targetDestinationId,
  targetReviewKey,
} from "./editorial";
import type { LabState } from "./lab-state";
import { STATUS_META } from "./marketing-fixtures";
import type {
  MarketingCampaign,
  MarketingDeliverable as Item,
} from "./marketing-types";

const TERMINAL_OR_COMMITTED_ATTEMPT_STATUSES = new Set([
  "published",
  "delivered",
  "accepted",
  "completed",
]);
const HOLDABLE_ATTEMPT_STATUSES = new Set(["pending", "queued"]);

export function reconcileTargetApprovals(
  item: Item,
  campaign: MarketingCampaign | undefined,
  actor: string,
  nowIso: string,
  reason: string,
  attempts?: Attempt[],
): {
  reopenedAccountIds: string[];
  intactAccountIds: string[];
  heldAttemptIds: string[];
} {
  const reopenedAccountIds: string[] = [];
  const intactAccountIds: string[] = [];
  const heldAttemptIds: string[] = [];
  const targets = item.editorial?.targets ?? [];
  const approvals = item.editorial?.targetApprovals;
  if (!approvals || !targets.length) {
    return { reopenedAccountIds, intactAccountIds, heldAttemptIds };
  }

  const parsedAt = Date.parse(nowIso);
  const historyAt = Number.isFinite(parsedAt) ? parsedAt : Date.now();

  for (const target of targets) {
    const record = approvals[target.accountId];
    if (!record) continue;
    const currentKey = targetReviewKey(item, target, campaign);
    if (record.key !== currentKey) {
      approvals[target.accountId] = {
        ...record,
        version: item.version,
        actor,
        at: nowIso,
        reason,
        status: "reopened",
      };
      reopenedAccountIds.push(target.accountId);

      if (Array.isArray(attempts)) {
        const expectedDestinationId = targetDestinationId(target.accountId);
        for (const attempt of attempts) {
          if (attempt.deliverableId !== item.id) continue;
          const matchesTarget =
            attempt.destinationId === expectedDestinationId ||
            attempt.destinationId === target.accountId;
          if (!matchesTarget) continue;
          const status = attempt.status as string;
          if (TERMINAL_OR_COMMITTED_ATTEMPT_STATUSES.has(status)) continue;
          if (!HOLDABLE_ATTEMPT_STATUSES.has(status)) continue;
          attempt.status = "held";
          attempt.history = [
            ...(attempt.history ?? []),
            { at: historyAt, actor, status: "held", reason },
          ];
          heldAttemptIds.push(attempt.id);
        }
      }
    } else if (record.status === "reopened") {
      reopenedAccountIds.push(target.accountId);
    } else {
      intactAccountIds.push(target.accountId);
    }
  }

  return { reopenedAccountIds, intactAccountIds, heldAttemptIds };
}

export function issue(s: LabState, item: Item) {
  if (item.status !== "needs_review") return "Submit a revision first.";
  const campaign = s.campaigns.find((entry) => entry.id === item.campaignId);
  if (item.editorial?.reviewKey && item.editorial.reviewKey !== reviewKey(item, campaign))
    return "Brief or content changed. Resubmit for review.";
  if (item.editorial?.targets?.length && item.editorial?.targetApprovals) {
    for (const target of item.editorial.targets) {
      const record = item.editorial.targetApprovals[target.accountId];
      if (!record) continue;
      if (record.status === "reopened") {
        return `Target ${target.boundHandle} approval reopened. Resubmit for review.`;
      }
      if (record.key !== targetReviewKey(item, target, campaign)) {
        return `Target ${target.boundHandle} changed. Resubmit for review.`;
      }
    }
  }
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
    const campaign = s.campaigns.find((entry) => entry.id === item.campaignId);
    const atIso = new Date(s.now).toISOString();
    const stageValue = stage === "internal" || stage === "client" ? stage : undefined;
    e.reviewKey = reviewKey(item, campaign);
    if (item.format === "social" && Array.isArray(item.editorial?.targets)) {
      if (!reason) {
        const approvals = (e.targetApprovals ??= {});
        for (const target of item.editorial.targets) {
          approvals[target.accountId] = {
            version: item.version,
            key: targetReviewKey(item, target, campaign),
            actor: s.actor,
            at: atIso,
            reason,
            status: "approved",
            stage: stageValue,
          };
        }
      } else if (e.targetApprovals) {
        for (const target of item.editorial.targets) {
          const existing = e.targetApprovals[target.accountId];
          if (!existing) continue;
          e.targetApprovals[target.accountId] = {
            ...existing,
            version: item.version,
            actor: s.actor,
            at: atIso,
            reason,
            status: "reopened",
            stage: stageValue,
          };
        }
      }
    }
    (e.decisions ??= []).push({
      version: item.version,
      actor: s.actor,
      at: atIso,
      reason,
      result: reason ? STATUS_META.changes_requested.label : "Approved",
      stage: stageValue,
    });
    if (reason) {
      item.status = "changes_requested";
    } else {
      const remaining = currentReviewStage(s.library.policy, item);
      item.status = remaining ? "needs_review" : "approved";
    }
  }
}
