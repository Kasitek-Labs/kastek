import assert from "node:assert/strict";
import test from "node:test";
import { seedCampaigns, seedConversations, seedMessages } from "../src/shared/data/fixtures";
import { resetWorkspaceRecords } from "../src/shared/simulation/reset";

test("reset restores deleted conversations and messages only for the current workspace", () => {
  const other = seedConversations.find(c => c.orgId === "e2e")!;
  const edited = { ...other, customerName: "Edited in another workspace" };
  const reply = { ...seedMessages[0], id: "local", conversationId: edited.id };
  const records = { conversations: [edited], campaigns: [], messages: [reply] };
  const result = resetWorkspaceRecords(records, "labs");
  assert.deepEqual(result.campaigns, seedCampaigns.filter(c => c.orgId === "labs"));
  assert.ok(result.conversations.includes(edited));
  assert.ok(result.messages.includes(reply));
  assert.ok(result.messages.length > 1);
  assert.deepEqual(result, resetWorkspaceRecords(result, "labs"));
});
