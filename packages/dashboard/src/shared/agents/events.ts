import type { AgentRunSourceRef } from "./types";

export type AgentEventCandidate = {
  id: string;
  event:
    | "lead_created"
    | "booking_confirmed"
    | "campaign_paused"
    | "content_approved"
    | "conversation_unanswered"
    | "purchase_recorded";
  label: string;
  instruction: string;
  sourceRef?: AgentRunSourceRef;
  context?: {
    campaignId?: string;
    contactId?: string;
    conversationId?: string;
    deliverableId?: string;
  };
};

type MarketingEventState = {
  now: number;
  campaigns: Array<{
    id: string;
    name: string;
    status: string;
    emergencyPaused: boolean;
    channels: string[];
  }>;
  deliverables: Array<{
    id: string;
    title: string;
    campaignId: string | null;
    status: string;
    version: number;
  }>;
  outcomes: Array<{
    id: string;
    kind: string;
    contactId: string;
    deliverableId: string;
    at: number;
    reference?: string;
  }>;
  contacts: Array<{ id: string; name: string }>;
};

export type ConversationEventSource = {
  id: string;
  customerName: string;
  unreadCount: number;
  lastMessageAt: string;
  channel: string;
};

/**
 * Builds deterministic event candidates from recorded local state. Each id is
 * stable for the source record so trigger/run deduplication prevents repeats.
 */
export function collectAgentEvents(input: {
  marketing: MarketingEventState;
  conversations: ConversationEventSource[];
  isAgency: boolean;
  limit?: number;
}): AgentEventCandidate[] {
  const limit = input.limit ?? 12;
  const events: AgentEventCandidate[] = [];
  const contactName = (id: string) =>
    input.marketing.contacts.find((contact) => contact.id === id)?.name ?? "Contact";
  const deliverableFor = (id: string) =>
    input.marketing.deliverables.find((item) => item.id === id);
  const campaignFor = (id: string | null | undefined) =>
    id ? input.marketing.campaigns.find((campaign) => campaign.id === id) : undefined;
  const campaignHref = (campaignId: string) =>
    input.isAgency ? undefined : `/growth/campaigns/${campaignId}`;
  const contactHref = (contactId: string) =>
    input.isAgency ? undefined : `/growth/contacts?contact=${encodeURIComponent(contactId)}`;

  const outcomes = [...input.marketing.outcomes]
    .filter((outcome) => ["lead", "purchase", "booking"].includes(outcome.kind))
    .sort((left, right) => right.at - left.at)
    .slice(0, limit);
  for (const outcome of outcomes) {
    const item = deliverableFor(outcome.deliverableId);
    const campaign = campaignFor(item?.campaignId);
    if (outcome.kind === "lead") {
      const name = contactName(outcome.contactId);
      events.push({
        id: `lead_created:${outcome.id}`,
        event: "lead_created",
        label: `New lead · ${name}`,
        instruction: `Qualify the new lead from ${name}. Create one follow-up task and a qualification note.`,
        sourceRef: {
          kind: "contact",
          id: outcome.contactId,
          label: name,
          href: contactHref(outcome.contactId),
        },
        context: {
          contactId: outcome.contactId,
          campaignId: campaign?.id,
          deliverableId: outcome.deliverableId,
        },
      });
    } else if (outcome.kind === "purchase") {
      const name = contactName(outcome.contactId);
      events.push({
        id: `purchase_recorded:${outcome.id}`,
        event: "purchase_recorded",
        label: `New purchase · ${name}`,
        instruction: `Create task for new purchase from ${name} and prepare a short thank-you note.`,
        sourceRef: {
          kind: "contact",
          id: outcome.contactId,
          label: name,
          href: contactHref(outcome.contactId),
        },
        context: {
          contactId: outcome.contactId,
          campaignId: campaign?.id,
          deliverableId: outcome.deliverableId,
        },
      });
    } else {
      const name = contactName(outcome.contactId);
      events.push({
        id: `booking_confirmed:${outcome.id}`,
        event: "booking_confirmed",
        label: `Confirmed reservation · ${name}`,
        instruction: `Create task for the confirmed reservation from ${name} and prepare a short confirmation note.`,
        sourceRef: {
          kind: "contact",
          id: outcome.contactId,
          label: name,
          href: contactHref(outcome.contactId),
        },
        context: {
          contactId: outcome.contactId,
          campaignId: campaign?.id,
          deliverableId: outcome.deliverableId,
        },
      });
    }
  }

  for (const campaign of input.marketing.campaigns) {
    if (campaign.status === "paused") {
      events.push({
        id: `campaign_paused:${campaign.id}:${campaign.emergencyPaused ? "emergency" : "paused"}`,
        event: "campaign_paused",
        label: `Campaign paused · ${campaign.name}`,
        instruction: `Prepare a campaign summary for the paused campaign ${campaign.name} and recommend next steps.`,
        sourceRef: {
          kind: "campaign",
          id: campaign.id,
          label: campaign.name,
          href: campaignHref(campaign.id),
        },
        context: { campaignId: campaign.id },
      });
    }
  }

  const approved = input.marketing.deliverables
    .filter((item) => item.status === "approved")
    .slice(0, limit);
  for (const item of approved) {
    const campaign = campaignFor(item.campaignId);
    events.push({
      id: `content_approved:${item.id}:v${item.version}`,
      event: "content_approved",
      label: `Approved deliverable · ${item.title}`,
      instruction:
        "Prepare coordination for the newly approved deliverable and create a review task.",
      sourceRef: {
        kind: "content",
        id: item.id,
        label: item.title,
        href: input.isAgency
          ? undefined
          : `/growth/content?view=reviews&item=${encodeURIComponent(item.id)}`,
      },
      context: { campaignId: campaign?.id, deliverableId: item.id },
    });
  }

  const conversations = [...input.conversations]
    .filter((conversation) => conversation.unreadCount > 0)
    .sort(
      (left, right) =>
        Date.parse(right.lastMessageAt) - Date.parse(left.lastMessageAt),
    )
    .slice(0, limit);
  for (const conversation of conversations) {
    events.push({
      id: `conversation_unanswered:${conversation.id}:${conversation.lastMessageAt}`,
      event: "conversation_unanswered",
      label: `Unanswered ${conversation.channel} conversation · ${conversation.customerName}`,
      instruction: `Draft a reply for the unanswered conversation from ${conversation.customerName}.`,
      sourceRef: {
        kind: "conversation",
        id: conversation.id,
        label: conversation.customerName,
        href: input.isAgency ? undefined : "/growth/inbox",
      },
      context: { conversationId: conversation.id },
    });
  }

  return events.slice(0, limit * 2);
}
