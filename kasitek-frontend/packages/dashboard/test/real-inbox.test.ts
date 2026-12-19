import test from "node:test";
import assert from "node:assert/strict";
import { mapRealConversation, mapRealMessage } from "../src/products/growth/screens/inbox/real-inbox";

test("real inbox maps server conversations into the existing dashboard shape", () => {
  const conversation = mapRealConversation(
    {
      id: "conv_1",
      channel: "whatsapp",
      customerName: "  Enoch  ",
      phone: "+27 82 555 0134",
      status: "active",
      lastMessageAt: "2026-08-27T11:30:39.467Z",
      lastMessage: "Thanks for reaching out",
      unreadCount: 3,
      starred: true,
      connectionId: "conn_1",
      connectionLabel: "Studio line",
    },
    "org_1",
  );
  assert.equal(conversation.orgId, "org_1");
  assert.equal(conversation.customerName, "Enoch");
  assert.equal(conversation.handle, "+27 82 555 0134");
  assert.equal(conversation.status, "open");
  assert.equal(conversation.unreadCount, 3);
  assert.equal(conversation.starred, true);
  assert.equal(conversation.lastMessage, "Thanks for reaching out");
  assert.ok(conversation.avatarTone);

  const email = mapRealConversation(
    {
      id: "conv_2",
      channel: "email",
      customerName: null,
      phone: "customer@example.test",
      connectionLabel: "Gmail · owner@gmail.com",
      subject: "Order update",
      from: "customer@example.test",
      status: "closed",
    },
    "org_1",
  );
  assert.equal(email.customerName, "customer@example.test");
  assert.equal(email.connectionProvider, "gmail");
  assert.equal(email.emailSubject, "Order update");
  assert.equal(email.status, "closed");
});

test("real inbox maps server messages, references, reactions and attachment URLs", () => {
  const message = mapRealMessage(
    {
      id: "msg_1",
      conversationId: "conv_1",
      sender: "bot",
      content: "Here is the file",
      timestamp: "2026-08-27T11:30:39.467Z",
      status: "DELIVERED",
      attachments: [
        { id: "att_1", kind: "image", fileName: "photo.jpg", byteSize: 2048 },
        { id: "att_2", kind: "file", fileName: "guide.pdf", byteSize: 1536 },
      ],
      reference: { messageId: "msg_0", previewText: "Can you send it?" },
      reactions: [
        { emoji: "👍", actorIdentifier: "workspace:conn_1", active: true },
        { emoji: "👍", actorIdentifier: "customer:1", active: true },
        { emoji: "❤️", actorIdentifier: "customer:1", active: false },
      ],
    },
    "conv_1",
    "whatsapp",
  );
  assert.equal(message.sender, "agent");
  assert.equal(message.status, "delivered");
  assert.equal(message.attachments?.length, 2);
  assert.equal(
    message.attachments?.[0]?.mediaUrl,
    "/api/whatsapp/inbox/media/msg_1/attachments/att_1",
  );
  assert.equal(message.attachments?.[0]?.kind, "image");
  assert.equal(message.attachments?.[1]?.kind, "document");
  assert.equal(message.attachments?.[1]?.sizeLabel, "2 KB");
  assert.deepEqual(message.reference, {
    messageId: "msg_0",
    preview: "Can you send it?",
  });
  assert.deepEqual(message.reactions, [{ emoji: "👍", count: 2, mine: true }]);

  const customerMessage = mapRealMessage(
    {
      id: "msg_2",
      sender: "customer",
      content: "Hello",
      status: "FAILED",
    },
    "conv_2",
    "email",
  );
  assert.equal(customerMessage.sender, "customer");
  assert.equal(customerMessage.status, "failed");
  assert.equal(customerMessage.conversationId, "conv_2");
  assert.equal(customerMessage.reactions?.length, 0);
  assert.equal(customerMessage.reference, null);

  const deletedMessage = mapRealMessage(
    {
      id: "msg_3",
      sender: "customer",
      content: "Original text",
      deletedAt: "2026-08-27T11:31:00.000Z",
      attachments: [{ id: "att_3", kind: "image", fileName: "photo.jpg" }],
    },
    "conv_1",
    "whatsapp",
  );
  assert.equal(deletedMessage.content, "Message deleted");
  assert.equal(deletedMessage.attachments, undefined);
});
