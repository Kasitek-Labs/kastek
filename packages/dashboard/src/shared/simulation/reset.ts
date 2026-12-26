import { seedCampaigns, seedConversations, seedMessages } from "../data/fixtures";
import type { Campaign, Conversation, Message } from "../data/types";

type Records = { campaigns: Campaign[]; conversations: Conversation[]; messages: Message[] };

export function resetWorkspaceRecords(records: Records, orgId: string): Records {
  const originals = seedConversations.filter(c => c.orgId === orgId);
  const originalIds = new Set(originals.map(c => c.id));
  const retained = records.conversations.filter(c => c.orgId !== orgId);
  const retainedIds = new Set(retained.map(c => c.id));
  return {
    campaigns: [
      ...seedCampaigns.filter(c => c.orgId === orgId),
      ...records.campaigns.filter(c => c.orgId !== orgId),
    ],
    conversations: [...originals, ...retained],
    messages: [
      ...seedMessages.filter(m => originalIds.has(m.conversationId)),
      ...records.messages.filter(m => retainedIds.has(m.conversationId)),
    ],
  };
}
