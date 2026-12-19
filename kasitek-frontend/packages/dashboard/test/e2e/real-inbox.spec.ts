import { expect, test } from "@playwright/test";

import { SESSION_KEY, mockStandaloneAuth } from "./helpers";

const GROWTH = "http://127.0.0.1:3022";

function json(status: number, body: unknown) {
  return {
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  };
}

test("standalone Growth Inbox loads, reads and replies through the real API", async ({ page }) => {
  await mockStandaloneAuth(page, { growth: "signed-in" });

  const conversations = [
    {
      id: "conv_real_1",
      channel: "whatsapp",
      customerName: "Real Customer",
      phone: "+27 82 000 0001",
      status: "active",
      lastMessageAt: "2026-12-19T09:00:00.000Z",
      lastMessage: "Can you send the quote?",
      unreadCount: 2,
      starred: false,
      connectionId: "conn_1",
      connectionLabel: "Studio line",
    },
    {
      id: "conv_real_2",
      channel: "whatsapp",
      customerName: "Second Customer",
      phone: "+27 82 000 0002",
      status: "active",
      lastMessageAt: "2026-12-18T09:00:00.000Z",
      lastMessage: "Thanks, received.",
      unreadCount: 0,
      starred: true,
      connectionId: "conn_1",
      connectionLabel: "Studio line",
    },
  ];
  const messagesByConversation: Record<string, Array<Record<string, unknown>>> = {
    conv_real_1: [
      {
        id: "msg_customer",
        conversationId: "conv_real_1",
        sender: "customer",
        content: "Hi, can you send the quote?",
        timestamp: "2026-12-19T08:55:00.000Z",
        status: "READ",
        attachments: [],
        reactions: [],
      },
      {
        id: "msg_reply",
        conversationId: "conv_real_1",
        sender: "bot",
        content: "Sure, sending it now.",
        timestamp: "2026-12-19T08:56:00.000Z",
        status: "SENT",
        attachments: [],
        reactions: [],
      },
    ],
    conv_real_2: [],
  };
  const posted: Array<Record<string, unknown>> = [];
  const readIds: string[] = [];

  await page.route("**/api/inbox/conversations", (route) =>
    route.fulfill(json(200, { conversations })),
  );
  await page.route(/\/api\/inbox\/[^/]+\/read$/, (route) => {
    const id = new URL(route.request().url()).pathname.split("/")[3]!;
    readIds.push(id);
    route.fulfill(json(200, { success: true }));
  });
  await page.route(/\/api\/inbox\/[^/]+\/messages$/, async (route) => {
    const id = new URL(route.request().url()).pathname.split("/")[3]!;
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON() as {
        text?: string;
        replyToMessageId?: string;
      };
      posted.push(body);
      const messageId = `msg_sent_${posted.length}`;
      messagesByConversation[id]!.push({
        id: messageId,
        conversationId: id,
        sender: "bot",
        content: body.text ?? "",
        timestamp: new Date().toISOString(),
        status: "SENT",
        attachments: [],
        reactions: [],
      });
      await route.fulfill(
        json(202, { success: true, messageId, status: "SENT" }),
      );
      return;
    }
    await route.fulfill(
      json(200, {
        messages: messagesByConversation[id] ?? [],
        capabilities: {
          version: 1,
          text: true,
          reply: true,
          reaction: true,
          attachments: {
            image: true,
            video: true,
            audio: true,
            document: true,
            sticker: true,
          },
          providerDelete: true,
          deliveryReceipts: true,
          readReceipts: true,
        },
      }),
    );
  });

  await page.goto(GROWTH + "/growth/inbox");
  await expect(page.locator(".lab-content h1")).toContainText("Inbox");
  await expect(page.locator(".lab-inbox-list")).toContainText("Real Customer");
  await expect(page.locator(".lab-inbox-list")).toContainText("Can you send the quote?");
  await expect(page.locator(".lab-inbox-list")).not.toContainText("Thandi Mokoena");
  await expect(page.locator(".lab-inbox-list")).toContainText("Second Customer");

  await page.locator(".lab-conversation", { hasText: "Real Customer" }).first().click();
  await expect(page.locator(".lab-thread-name")).toHaveText("Real Customer");
  await expect(page.locator(".lab-thread-body")).toContainText(
    "Hi, can you send the quote?",
  );
  await expect(page.locator(".lab-thread-body")).toContainText("Sure, sending it now.");
  await expect.poll(() => readIds).toContain("conv_real_1");

  await page.locator(".lab-inbox-page").getByLabel("Reply message").fill("Here is the quote.");
  await page.locator(".lab-inbox-page").getByRole("button", { name: "Send message" }).click();
  await expect.poll(() => posted).toEqual([{ text: "Here is the quote." }]);
  await expect(page.locator(".lab-thread-body")).toContainText("Here is the quote.");
  await expect(page.locator(".lab-message-row")).toHaveCount(3);
  await page.waitForTimeout(1600);
  await expect(page.locator(".lab-message-row")).toHaveCount(3);

  expect(await page.evaluate((key) => localStorage.getItem(key), SESSION_KEY)).toBeNull();
});
