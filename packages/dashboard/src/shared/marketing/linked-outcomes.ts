import type { Conversation, Message } from "@/shared/data/types";
import { queueRuleRuns, type FollowUpTask, type InboxAssignment, type RuleRun } from "./automation";
import type { LabState, Outcome } from "./lab-state";

const avatarTones = ["sage", "sky", "sand", "lilac", "rose", "mint", "peach"];

function toneFor(id: string) {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) {
    hash = (hash * 31 + id.charCodeAt(index)) | 0;
  }
  return avatarTones[Math.abs(hash) % avatarTones.length]!;
}

export function linkedReplyConversationId(outcomeId: string) {
  return `reply_${outcomeId}`;
}

export function isLinkedReplyConversationId(id: string) {
  return id.startsWith("reply_");
}

function outcomeIdFromConversationId(id: string) {
  return isLinkedReplyConversationId(id) ? id.slice("reply_".length) : null;
}

type LinkedContact = {
  id: string;
  name: string;
  phone: string;
  email: string;
  booked?: boolean;
};

function findContact(state: LabState, contactId: string): LinkedContact | null {
  const delivery = state.delivery.contacts.find((contact) => contact.id === contactId);
  if (delivery) return delivery;
  const legacy = state.contacts.find((contact) => contact.id === contactId);
  if (!legacy) return null;
  return {
    id: legacy.id,
    name: legacy.name,
    phone: legacy.phone,
    email: legacy.email,
  };
}

function sourceFor(state: LabState, deliverableId: string) {
  const deliverable = state.deliverables.find((item) => item.id === deliverableId) ?? null;
  const campaign = deliverable?.campaignId
    ? (state.campaigns.find((item) => item.id === deliverable.campaignId) ?? null)
    : null;
  return { deliverable, campaign };
}

function replyChannel(
  deliverable: LabState["deliverables"][number] | null,
  campaign: LabState["campaigns"][number] | null,
): "whatsapp" | "email" {
  if (deliverable?.format === "email") return "email";
  if (deliverable?.format === "whatsapp") return "whatsapp";
  if (campaign?.channels.includes("email") && !campaign.channels.includes("whatsapp")) {
    return "email";
  }
  return "whatsapp";
}

function assignmentFor(
  state: LabState,
  outcomeId: string,
  contactId: string,
): InboxAssignment | null {
  const assignments = (state.inboxAssignments ?? [])
    .filter(
      (assignment) =>
        assignment.outcomeId === outcomeId || assignment.contactId === contactId,
    )
    .sort((left, right) => right.at - left.at);
  return (
    assignments.find((assignment) => assignment.outcomeId === outcomeId) ??
    assignments[0] ??
    null
  );
}

function followUpsForOutcome(
  state: LabState,
  outcome: Outcome,
  campaignId: string | null,
) {
  return (state.followUps ?? [])
    .filter((task) => {
      if (task.contactId !== outcome.contactId) return false;
      if (task.outcomeId === outcome.id) return true;
      return campaignId ? task.campaignId === campaignId : !task.campaignId;
    })
    .sort((left, right) => right.createdAt - left.createdAt);
}

export function followUpStatusLabel(task: FollowUpTask) {
  const channel = task.channel === "email" ? "Email" : "WhatsApp";
  if (task.status === "pending") return `Follow-up pending · ${channel}`;
  if (task.status === "completed") return `Follow-up completed · ${channel}`;
  return `Follow-up cancelled · ${channel}`;
}

export type LinkedReplyMeta = {
  outcome: Outcome;
  contact: LinkedContact | null;
  deliverable: LabState["deliverables"][number] | null;
  campaign: LabState["campaigns"][number] | null;
  channel: "whatsapp" | "email";
  sourceTitle: string;
  campaignName: string | null;
  assignedTo: string;
  assignment: InboxAssignment | null;
  followUps: FollowUpTask[];
  followUp: FollowUpTask | null;
  connectionId: string;
  connectionLabel: string;
  emailSubject: string | null;
  emailFrom: string | null;
  handle: string;
  tags: string[];
};

export function linkedReplyMeta(state: LabState, conversationId: string): LinkedReplyMeta | null {
  const outcomeId = outcomeIdFromConversationId(conversationId);
  if (!outcomeId) return null;
  const outcome = state.outcomes.find(
    (item) => item.id === outcomeId && item.kind === "reply",
  );
  if (!outcome) return null;
  const contact = findContact(state, outcome.contactId);
  const { deliverable, campaign } = sourceFor(state, outcome.deliverableId);
  const campaignId = campaign?.id ?? deliverable?.campaignId ?? null;
  const channel = replyChannel(deliverable, campaign);
  const assignment = assignmentFor(state, outcome.id, outcome.contactId);
  const followUps = followUpsForOutcome(state, outcome, campaignId);
  const followUp = followUps[0] ?? null;
  const assignedTo = assignment?.assignedTo?.trim() || "Unassigned";
  const sourceTitle =
    deliverable?.title?.trim() || assignment?.source?.trim() || "Campaign";
  const campaignName = campaign?.name ?? null;
  const connection = (state.connections ?? []).find((item) => item.provider === channel);
  const handle =
    channel === "email"
      ? contact?.email || contact?.phone || "Contact"
      : contact?.phone || contact?.email || "Contact";
  const tags = [
    ...new Set(
      [
        "Campaign reply",
        sourceTitle,
        campaignName ?? "",
        assignment ? `Assigned to ${assignedTo}` : "Unassigned",
        followUp ? `Follow-up ${followUp.status}` : "",
      ].filter(Boolean),
    ),
  ];
  return {
    outcome,
    contact,
    deliverable,
    campaign,
    channel,
    sourceTitle,
    campaignName,
    assignedTo,
    assignment,
    followUps,
    followUp,
    connectionId: `marketing_${channel}`,
    connectionLabel: connection
      ? `${connection.name} · ${connection.selectedAccount}`
      : channel === "email"
        ? "Marketing email"
        : "Marketing WhatsApp",
    emailSubject: channel === "email" ? `Reply · ${sourceTitle}` : null,
    emailFrom: channel === "email" ? (contact?.email || handle) : null,
    handle,
    tags,
  };
}

export function linkedReplyConversations(state: LabState): Conversation[] {
  const outcomes = new Map<string, Outcome>();
  for (const outcome of state.outcomes) {
    if (outcome.kind === "reply" && !outcomes.has(outcome.id)) {
      outcomes.set(outcome.id, outcome);
    }
  }
  for (const assignment of state.inboxAssignments ?? []) {
    if (outcomes.has(assignment.outcomeId)) continue;
    const outcome = state.outcomes.find(
      (item) => item.id === assignment.outcomeId && item.kind === "reply",
    );
    if (outcome) outcomes.set(outcome.id, outcome);
  }

  const conversations: Conversation[] = [];
  for (const outcome of outcomes.values()) {
    const conversationId = linkedReplyConversationId(outcome.id);
    const meta = linkedReplyMeta(state, conversationId);
    if (!meta) continue;
    conversations.push({
      id: conversationId,
      orgId: "labs",
      customerName: meta.contact?.name ?? "Removed contact",
      phone: meta.contact?.phone ?? "",
      status: "open",
      unreadCount: 1,
      lastMessageAt: new Date(outcome.at).toISOString(),
      assignedTo: meta.assignedTo,
      channel: meta.channel,
      handle: meta.handle,
      starred: false,
      connectionId: meta.connectionId,
      connectionLabel: meta.connectionLabel,
      emailSubject: meta.emailSubject,
      emailFrom: meta.emailFrom,
      tags: meta.tags,
      avatarTone: toneFor(outcome.contactId || outcome.id),
      online: false,
    });
  }
  return conversations;
}

export function linkedReplyMessages(state: LabState): Message[] {
  const seen = new Set<string>();
  const messages: Message[] = [];
  for (const outcome of state.outcomes) {
    if (outcome.kind !== "reply" || seen.has(outcome.id)) continue;
    seen.add(outcome.id);
    const meta = linkedReplyMeta(state, linkedReplyConversationId(outcome.id));
    if (!meta) continue;
    const content =
      outcome.note?.trim() ||
      (meta.sourceTitle ? `Replied to ${meta.sourceTitle}` : "Reply received");
    messages.push({
      id: `reply_message_${outcome.id}`,
      conversationId: linkedReplyConversationId(outcome.id),
      sender: "customer",
      content,
      timestamp: new Date(outcome.at).toISOString(),
      status: "read",
    });
  }
  return messages;
}

export function mergeInboxConversations(
  legacy: Conversation[],
  state: LabState,
): Conversation[] {
  const byId = new Map<string, Conversation>();
  for (const conversation of legacy) byId.set(conversation.id, conversation);
  for (const conversation of linkedReplyConversations(state)) {
    if (!byId.has(conversation.id)) byId.set(conversation.id, conversation);
  }
  return [...byId.values()];
}

export function mergeInboxMessages(legacy: Message[], state: LabState): Message[] {
  const byId = new Map<string, Message>();
  for (const message of legacy) byId.set(message.id, message);
  for (const message of linkedReplyMessages(state)) {
    if (!byId.has(message.id)) byId.set(message.id, message);
  }
  return [...byId.values()];
}

export type LinkedBookingReminderState = "suppressed" | "reopened" | "active";

export type LinkedBooking = {
  outcome: Outcome;
  outcomeId: string;
  reference: string;
  contactId: string;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  contactBooked: boolean;
  deliverableId: string;
  sourceTitle: string;
  campaignId: string | null;
  campaignName: string | null;
  notes: string;
  amountMinor: number;
  recordedAt: number;
  reminderState: LinkedBookingReminderState;
  reminderReopenedAt?: number;
  suppressionRuns: RuleRun[];
  followUps: FollowUpTask[];
  pendingFollowUps: number;
};

function bookingFollowUps(state: LabState, outcome: Outcome, campaignId: string | null) {
  return (state.followUps ?? [])
    .filter((task) => {
      if (task.contactId !== outcome.contactId) return false;
      if (task.outcomeId === outcome.id) return true;
      return Boolean(campaignId && task.campaignId === campaignId);
    })
    .sort((left, right) => right.createdAt - left.createdAt);
}

function buildLinkedBooking(state: LabState, outcome: Outcome): LinkedBooking {
  const contact = findContact(state, outcome.contactId);
  const { deliverable, campaign } = sourceFor(state, outcome.deliverableId);
  const campaignId = campaign?.id ?? deliverable?.campaignId ?? null;
  const runs = (state.ruleRuns ?? []).filter((run) => run.outcomeId === outcome.id);
  const suppressionRuns = runs.filter((run) => {
    if (run.status !== "applied") return false;
    const rule = state.rules?.find((item) => item.id === run.ruleId);
    if (rule) return rule.action === "suppress_reminders";
    return (
      run.ruleId === "rule_booking_suppress_reminders" ||
      /suppress.*reminder/i.test(run.ruleName)
    );
  });
  const contactBooked = Boolean(
    state.delivery.contacts.find((item) => item.id === outcome.contactId)?.booked,
  );
  const reminderState: LinkedBookingReminderState = outcome.reminderReopenedAt
    ? "reopened"
    : suppressionRuns.length > 0 || contactBooked
      ? "suppressed"
      : "active";
  const followUps = bookingFollowUps(state, outcome, campaignId);
  return {
    outcome,
    outcomeId: outcome.id,
    reference: outcome.reference?.trim() || "",
    contactId: outcome.contactId,
    contactName: contact?.name ?? "Removed contact",
    contactPhone: contact?.phone ?? "",
    contactEmail: contact?.email ?? "",
    contactBooked,
    deliverableId: outcome.deliverableId,
    sourceTitle: deliverable?.title ?? "Campaign",
    campaignId,
    campaignName: campaign?.name ?? null,
    notes: outcome.note?.trim() ?? "",
    amountMinor: outcome.amountMinor,
    recordedAt: outcome.at,
    reminderState,
    reminderReopenedAt: outcome.reminderReopenedAt,
    suppressionRuns,
    followUps,
    pendingFollowUps: followUps.filter((task) => task.status === "pending").length,
  };
}

/**
 * Marketing booking records keyed once by outcome id and reference so repeated
 * renders or duplicate records never produce a second Bookings row.
 */
export function linkedBookingOutcomes(state: LabState): LinkedBooking[] {
  const seenIds = new Set<string>();
  const seenReferences = new Set<string>();
  const bookings: LinkedBooking[] = [];
  for (const outcome of state.outcomes) {
    if (outcome.kind !== "booking") continue;
    if (seenIds.has(outcome.id)) continue;
    const referenceKey = outcome.reference?.trim().toLowerCase() ?? "";
    if (referenceKey && seenReferences.has(referenceKey)) continue;
    seenIds.add(outcome.id);
    if (referenceKey) seenReferences.add(referenceKey);
    bookings.push(buildLinkedBooking(state, outcome));
  }
  return bookings;
}

export function linkedBookingOutcome(
  state: LabState,
  outcomeId: string,
): LinkedBooking | null {
  return linkedBookingOutcomes(state).find((booking) => booking.outcomeId === outcomeId) ?? null;
}

export function reopenBookingReminders(draft: LabState, outcomeId: string): boolean {
  const outcome = draft.outcomes.find(
    (item) => item.id === outcomeId && item.kind === "booking",
  );
  if (!outcome || outcome.reminderReopenedAt) return false;
  outcome.reminderReopenedAt = draft.now;
  const deliverable = draft.deliverables.find((item) => item.id === outcome.deliverableId);
  const campaignId = deliverable?.campaignId ?? null;
  for (const task of draft.followUps ?? []) {
    if (task.contactId !== outcome.contactId || task.status !== "pending") continue;
    const sameScope =
      task.outcomeId === outcome.id ||
      (campaignId ? task.campaignId === campaignId : !task.campaignId);
    if (!sameScope) continue;
    task.status = "cancelled";
    task.reason = "Reminders reopened for booking";
  }
  return true;
}

function normalisePhone(value: string) {
  return value.replace(/\D/g, "");
}

export function findMarketingContact(
  state: LabState,
  name: string,
  phone: string,
): LabState["delivery"]["contacts"][number] | null {
  const needleName = name.trim().toLowerCase();
  const digits = normalisePhone(phone);
  return (
    state.delivery.contacts.find(
      (contact) =>
        contact.name.trim().toLowerCase() === needleName ||
        (digits.length > 0 && normalisePhone(contact.phone) === digits),
    ) ?? null
  );
}

export function linkCalendarBookingOutcome(
  draft: LabState,
  input: {
    bookingId: string;
    customerName: string;
    phone: string;
    serviceName: string;
    notes: string;
  },
): boolean {
  const contact = findMarketingContact(draft, input.customerName, input.phone);
  if (!contact) return false;
  if (
    draft.outcomes.some(
      (outcome) =>
        outcome.kind === "booking" &&
        (outcome.reference === input.bookingId ||
          outcome.id === `booking_outcome_${input.bookingId}`),
    )
  ) {
    return false;
  }
  const attempt = [...draft.delivery.attempts]
    .reverse()
    .find(
      (entry) =>
        entry.contactId === contact.id &&
        entry.status === "delivered" &&
        Boolean(entry.deliverableId) &&
        draft.deliverables.some((item) => item.id === entry.deliverableId),
    );
  const outcome: Outcome = {
    id: `booking_outcome_${input.bookingId}`,
    kind: "booking",
    contactId: contact.id,
    deliverableId: attempt?.deliverableId ?? "",
    at: draft.now,
    amountMinor: 0,
    reference: input.bookingId,
    note: input.notes.trim() || input.serviceName.trim() || "Booking scheduled",
  };
  draft.outcomes.unshift(outcome);
  contact.booked = true;
  if (draft.capacity > 0) draft.capacity -= 1;
  queueRuleRuns(draft, outcome);
  return true;
}
