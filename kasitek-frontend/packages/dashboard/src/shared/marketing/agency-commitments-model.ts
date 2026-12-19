import { dayAt, type LabState } from "./lab-state";
import type { AgencyCommitment } from "./marketing-types";

const ACCEPTED_STATUSES = new Set(["approved", "scheduled", "live", "published", "preloaded"]);
const SUBMITTED_STATUSES = new Set([
  "needs_review",
  "changes_requested",
  "approved",
  "scheduled",
  "live",
  "published",
  "preloaded",
]);

export type CommitmentProgress = {
  commitment: AgencyCommitment;
  promised: number;
  submitted: number;
  accepted: number;
  outstanding: number;
  overdue: boolean;
  distinctMultiDestCount: number;
};

export function evaluateCommitments(state: LabState, zone?: string): CommitmentProgress[] {
  const today = dayAt(state.now, zone);
  return state.commitments.map((commitment) => {
    const promised = commitment.promised + (commitment.carryOver ?? 0);
    if (/report/i.test(commitment.unit)) {
      const signed = state.clientReports.filter((r) => r.period === commitment.period).length;
      const accepted = Math.min(promised, signed);
      const outstanding = Math.max(0, promised - accepted);
      return {
        commitment,
        promised,
        submitted: signed,
        accepted,
        outstanding,
        overdue: outstanding > 0 && today > commitment.dueDate,
        distinctMultiDestCount: 0,
      };
    }
    // Distinct approved creatives: one creative counts ONCE regardless of destination count or retries
    const matching = state.deliverables.filter(
      (d) => !commitment.campaignId || d.campaignId === commitment.campaignId,
    );
    const submittedItems = matching.filter((d) => SUBMITTED_STATUSES.has(d.status));
    const acceptedItems = matching.filter((d) => ACCEPTED_STATUSES.has(d.status));
    const distinctMultiDestCount = acceptedItems.filter(
      (d) => (d.destinations?.length ?? 0) > 1,
    ).length;
    const accepted = acceptedItems.length;
    const outstanding = Math.max(0, promised - accepted);
    return {
      commitment,
      promised,
      submitted: submittedItems.length,
      accepted,
      outstanding,
      overdue: outstanding > 0 && today > commitment.dueDate,
      distinctMultiDestCount,
    };
  });
}

export function evaluateDeliveryExceptions(state: LabState, zone?: string) {
  const today = dayAt(state.now, zone);
  const failedAttempts = state.delivery.attempts.filter((a) =>
    ["failed", "unknown", "held"].includes(a.status),
  );
  const expiredOrDisconnected = state.connections.filter((c) => c.status !== "connected");
  const pendingReviews = state.deliverables.filter((d) => d.status === "needs_review");
  const overdueReviews = pendingReviews.filter(
    (d) => d.editorial?.due && d.editorial.due < today,
  );
  const changesRequested = state.deliverables.filter((d) => d.status === "changes_requested");
  return {
    failedAttempts,
    expiredOrDisconnected,
    pendingReviews,
    overdueReviews,
    changesRequested,
  };
}
