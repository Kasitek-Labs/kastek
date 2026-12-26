import type { LabState } from "./lab-state";
import { automationActionLabel } from "./automation";

export type ContactTimelineKind =
  | "delivery"
  | "click"
  | "reply"
  | "purchase"
  | "booking"
  | "lead"
  | "suppression"
  | "follow-up"
  | "note";

export type ContactTimelineEvent = {
  id: string;
  at: number;
  kind: ContactTimelineKind;
  title: string;
  detail: string;
  status?: string;
  deliverableId?: string;
  campaignId?: string | null;
  outcomeId?: string;
  attemptId?: string;
  ruleRunId?: string;
  href?: string;
};

export function contactTimeline(
  state: LabState,
  contactId: string,
  basePath = "/growth",
): ContactTimelineEvent[] {
  const events: ContactTimelineEvent[] = [];
  const contact = state.delivery.contacts.find((item) => item.id === contactId);
  const campaignIdForDeliverable = (deliverableId: string) =>
    state.deliverables.find((item) => item.id === deliverableId)?.campaignId ?? null;
  const contentHref = (deliverableId: string) => {
    const item = state.deliverables.find((entry) => entry.id === deliverableId);
    if (!item) return undefined;
    if (item.campaignId) return `${basePath}/campaigns/${item.campaignId}?stage=Content`;
    return `${basePath}/content?edit=${encodeURIComponent(item.id)}`;
  };

  const seenDeliveries = new Set<string>();
  for (const attempt of state.delivery.attempts) {
    if (attempt.contactId !== contactId) continue;
    const item = state.deliverables.find((entry) => entry.id === attempt.deliverableId);
    const key = `${attempt.deliverableId}:${attempt.status}:${attempt.destination}`;
    if (
      ["delivered", "failed", "unknown", "cancelled", "skipped", "held"].includes(
        attempt.status,
      ) &&
      seenDeliveries.has(key)
    )
      continue;
    seenDeliveries.add(key);
    const kind: ContactTimelineKind =
      attempt.status === "cancelled" || attempt.status === "skipped" || attempt.status === "held"
        ? "suppression"
        : "delivery";
    events.push({
      id: `attempt_${attempt.id}`,
      at: attempt.at || attempt.due,
      kind,
      title:
        kind === "suppression"
          ? `Message ${attempt.status} · ${item?.title ?? "Content"}`
          : `${attempt.status === "delivered" ? "Delivered" : "Delivery " + attempt.status} · ${item?.title ?? "Content"}`,
      detail: [
        attempt.destination,
        attempt.providerRef ? `Receipt ${attempt.providerRef}` : "",
        attempt.history.at(-1)?.reason ?? "",
      ]
        .filter(Boolean)
        .join(" · "),
      status: attempt.status,
      deliverableId: attempt.deliverableId,
      campaignId: attempt.campaignId,
      attemptId: attempt.id,
      href: contentHref(attempt.deliverableId),
    });
  }

  for (const outcome of state.outcomes) {
    if (outcome.contactId !== contactId) continue;
    const item = state.deliverables.find((entry) => entry.id === outcome.deliverableId);
    const campaignId = campaignIdForDeliverable(outcome.deliverableId);
    const order = state.orders.find((entry) => entry.outcomeId === outcome.id);
    const product = state.products.find((entry) => entry.id === outcome.productId);
    let href = contentHref(outcome.deliverableId);
    if (outcome.kind === "purchase")
      href = `${basePath}/sales${order ? `?order=${encodeURIComponent(order.id)}` : ""}`;
    else if (outcome.kind === "booking") href = `${basePath}/bookings?outcome=${outcome.id}`;
    else if (outcome.kind === "reply") href = `${basePath}/inbox?conversation=reply_${outcome.id}`;
    events.push({
      id: `outcome_${outcome.id}`,
      at: outcome.at,
      kind:
        outcome.kind === "lead"
          ? "lead"
          : outcome.kind === "purchase"
            ? "purchase"
            : outcome.kind === "booking"
              ? "booking"
              : outcome.kind === "reply"
                ? "reply"
                : "click",
      title: {
        click: "Link clicked",
        reply: "Reply received",
        purchase: order?.status === "refunded" ? "Purchase refunded" : "Purchase recorded",
        booking: "Booking recorded",
        lead: "Qualified lead",
      }[outcome.kind],
      detail: [
        item?.title ?? "Content",
        outcome.reference ? `Ref ${outcome.reference}` : "",
        product ? product.name : "",
        outcome.amountMinor ? `R${(outcome.amountMinor / 100).toFixed(2)}` : "",
        outcome.refundedAt ? "Refunded" : "",
        outcome.note ?? "",
      ]
        .filter(Boolean)
        .join(" · "),
      status: outcome.refundedAt ? "refunded" : undefined,
      deliverableId: outcome.deliverableId,
      campaignId,
      outcomeId: outcome.id,
      href,
    });
  }

  for (const run of state.ruleRuns ?? []) {
    if (run.contactId !== contactId) continue;
    const rule = state.rules.find((entry) => entry.id === run.ruleId);
    const kind: ContactTimelineKind =
      run.status === "applied" && rule?.action === "follow_up" ? "follow-up" : "suppression";
    events.push({
      id: `run_${run.id}`,
      at: run.appliedAt ?? run.dueAt,
      kind,
      title:
        run.status === "applied"
          ? rule
            ? automationActionLabel(rule.action)
            : run.ruleName
          : `Rule ${run.status} · ${rule?.name ?? run.ruleName}`,
      detail: [run.effect, run.reason].filter(Boolean).join(" · ") || "Automation activity",
      status: run.status,
      ruleRunId: run.id,
      href: rule?.campaignId
        ? `${basePath}/campaigns/${rule.campaignId}?stage=Overview`
        : `${basePath}/campaigns`,
    });
  }

  for (const followUp of state.followUps ?? []) {
    if (followUp.contactId !== contactId) continue;
    events.push({
      id: `followup_${followUp.id}`,
      at: followUp.dueAt,
      kind: "follow-up",
      title: `Timed follow-up · ${followUp.channel}`,
      detail: followUp.message,
      status: followUp.status,
      outcomeId: followUp.outcomeId,
      href: `${basePath}/work`,
    });
  }

  for (const assignment of state.inboxAssignments ?? []) {
    if (assignment.contactId !== contactId) continue;
    events.push({
      id: `assignment_${assignment.id}`,
      at: assignment.at,
      kind: "reply",
      title: `Conversation assigned to ${assignment.assignedTo}`,
      detail: assignment.source ? `Source: ${assignment.source}` : "Reply outcome",
      status: "assigned",
      outcomeId: assignment.outcomeId,
      href: `${basePath}/inbox?conversation=reply_${assignment.outcomeId}`,
    });
  }

  if (contact?.booked) {
    const hasBookingOutcome = state.outcomes.some(
      (outcome) => outcome.contactId === contactId && outcome.kind === "booking",
    );
    if (!hasBookingOutcome) {
      events.push({
        id: `booking_flag_${contactId}`,
        at: state.now,
        kind: "booking",
        title: "Booking recorded",
        detail: "Contact marked as booked; eligible reminders are suppressed.",
        status: "confirmed",
        href: `${basePath}/bookings`,
      });
    }
  }

  return events.sort((left, right) => right.at - left.at);
}

export function latestContactActivity(state: LabState, contactId: string) {
  const event = contactTimeline(state, contactId)[0];
  if (!event) return null;
  return {
    at: event.at,
    label: event.title,
  };
}
