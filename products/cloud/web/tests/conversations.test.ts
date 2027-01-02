import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  EMPTY_CONVERSATION_FILTERS,
  conversationAnalyticsPath,
  conversationErrorMessage,
  conversationFilterQuery,
  conversationListPath,
  conversationRangeWindow,
  conversationQueueScope,
  deliveryStatusLabel,
  formatConversationTime,
  formatDurationMs,
  formatUsd,
  parseConversationFilters,
} from "../src/nexus-ui/features/conversationsApi.ts";
import { ApiError } from "../src/nexus-ui/api.ts";
import { WORKSPACE_NAV_GROUPS, workspaceRouteTitle } from "../src/nexus-ui/workspaceNav.tsx";
import { nexusNavigation } from "../src/app/navigation.ts";

test("conversation filters default to the last seven active days and round-trip through the route", () => {
  const defaults = parseConversationFilters(new URLSearchParams(""));
  assert.deepEqual(defaults, EMPTY_CONVERSATION_FILTERS);

  const parsed = parseConversationFilters(
    new URLSearchParams(
      "agentId=agent_1&channel=telegram&channelId=chan_1&range=24h&status=paused_handoff&deliveryFailed=1&awaiting=1&unanswered=1&flagged=1&review=needs_review&archived=archived&q=shipping",
    ),
  );
  assert.deepEqual(parsed, {
    agentId: "agent_1",
    channelKind: "telegram",
    channelId: "chan_1",
    range: "24h",
    status: "paused_handoff",
    deliveryFailed: true,
    awaitingResponse: true,
    unanswered: true,
    flagged: true,
    review: "needs_review",
    archived: "archived",
    search: "shipping",
  });

  const query = conversationFilterQuery(parsed, { tab: "all", conversationId: "cc_1" }).slice(1);
  const roundTripped = parseConversationFilters(new URLSearchParams(query));
  assert.deepEqual(roundTripped, parsed);
  assert.equal(new URLSearchParams(query).get("thread"), "cc_1");
  assert.equal(new URLSearchParams(query).get("tab"), "all");

  const fixed = parseConversationFilters(
    new URLSearchParams("agentId=someone-else&channel=website"),
    { fixedAgentId: "agent_scope" },
  );
  assert.equal(fixed.agentId, "agent_scope");
  const fixedQuery = conversationFilterQuery(fixed, { fixedAgentId: "agent_scope" });
  assert.equal(new URLSearchParams(fixedQuery).get("agentId"), null);
});

test("conversation API paths share filters between lists and analytics", () => {
  const filters = {
    ...EMPTY_CONVERSATION_FILTERS,
    agentId: "agent_1",
    channelKind: "whatsapp" as const,
    unanswered: true,
    review: "needs_review" as const,
    range: "24h" as const,
  };
  const now = new Date("2027-01-01T12:00:00.000Z");
  const list = new URLSearchParams(conversationListPath(filters, { now, limit: 25, cursor: "abc" }).split("?")[1]);
  assert.equal(list.get("agentId"), "agent_1");
  assert.equal(list.get("channelKind"), "whatsapp");
  assert.equal(list.get("unanswered"), "true");
  assert.equal(list.get("review"), "needs_review");
  assert.equal(list.get("from"), "2026-12-31T12:00:00.000Z");
  assert.equal(list.get("to"), "2027-01-01T12:00:00.000Z");
  assert.equal(list.get("limit"), "25");
  assert.equal(list.get("cursor"), "abc");

  const analytics = new URLSearchParams(conversationAnalyticsPath(filters, { now }).split("?")[1]);
  assert.equal(analytics.get("groupBy"), "hour");
  assert.equal(analytics.get("agentId"), "agent_1");
  assert.equal(analytics.get("unanswered"), "true");
  assert.equal(analytics.get("from"), "2026-12-31T12:00:00.000Z");
  assert.equal(analytics.get("q"), null);

  const daily = new URLSearchParams(
    conversationAnalyticsPath({ ...filters, range: "7d" }, { now }).split("?")[1],
  );
  assert.equal(daily.get("groupBy"), "day");
  assert.equal(daily.get("from"), "2026-12-25T12:00:00.000Z");

  const window = conversationRangeWindow("30d", now);
  assert.equal(window.from, "2026-12-02T12:00:00.000Z");
  assert.equal(window.to, "2027-01-01T12:00:00.000Z");
});

test("conversation formatting helpers represent unknown metrics honestly", () => {
  assert.equal(formatUsd(null), "Unavailable");
  assert.equal(formatUsd(0), "$0.00");
  assert.equal(formatUsd(0.0042), "$0.0042");
  assert.equal(formatUsd(1.234), "$1.23");

  assert.equal(formatDurationMs(null), "Unavailable");
  assert.equal(formatDurationMs(850), "850 ms");
  assert.equal(formatDurationMs(1800), "1.8s");
  assert.equal(formatDurationMs(72_000), "1m 12s");

  const now = new Date("2027-01-01T12:00:00.000Z");
  assert.equal(formatConversationTime("2027-01-01T11:59:40.000Z", now), "Just now");
  assert.equal(formatConversationTime("2027-01-01T11:45:00.000Z", now), "15m ago");
  assert.equal(formatConversationTime(null, now), "Unknown");

  assert.equal(deliveryStatusLabel("generated"), "Generated");
  assert.equal(deliveryStatusLabel("delivered"), "Delivered");
  assert.equal(deliveryStatusLabel("failed"), "Failed");
  assert.equal(deliveryStatusLabel(undefined), "Unknown");
});

test("conversation errors explain an unsupported server and keep scoped denials readable", () => {
  assert.match(
    conversationErrorMessage(new ApiError(404, "HTTP_404", "Request failed with HTTP 404")),
    /Upgrade the server to a version that supports conversations/,
  );
  assert.equal(
    conversationErrorMessage(
      new ApiError(403, "FORBIDDEN", "sessions:read grant is required to view customer conversations."),
    ),
    "sessions:read grant is required to view customer conversations.",
  );
  assert.equal(
    conversationErrorMessage(new Error("network down")),
    "network down",
  );
});

test("workspace navigation exposes Conversations and routes the agent tab", () => {
  const items = WORKSPACE_NAV_GROUPS.flatMap((group) => group.items);
  const conversations = items.find((item) => item.id === "conversations");
  assert.ok(conversations);
  assert.equal(conversations.path, "/conversations");
  assert.equal(conversations.match("/conversations"), true);
  assert.equal(conversations.match("/conversations/all"), true);
  assert.equal(conversations.match("/agents/agent_1/conversations"), false);
  assert.equal(workspaceRouteTitle("/conversations"), "Conversations");

  const hostedItems = nexusNavigation("", () => {}, { path: "/conversations", go: () => {} }).flatMap(
    (group) => group.items,
  );
  const hostedConversations = hostedItems.find((item) => item.id === "conversations");
  assert.ok(hostedConversations, "hosted workspace navigation must expose Conversations");
  assert.equal(hostedConversations.active, true);

  const routes = readFileSync(new URL("../src/nexus-ui/routes.tsx", import.meta.url), "utf8");
  assert.match(routes, /ConversationsScreen/);
  assert.match(routes, /"conversations"/);
  const detail = readFileSync(
    new URL("../src/nexus-ui/features/AgentDetail.tsx", import.meta.url),
    "utf8",
  );
  assert.match(detail, /agentScope=\{\{ id: agent\.id, name: agent\.name \}\}/);
});

test("analytics links retain the selected thread and counts span all active review states", () => {
  const filters = parseConversationFilters(new URLSearchParams("channel=website&range=24h&q=shipping"));
  const scope = conversationQueueScope({
    ...filters, archived: "archived", flagged: true, deliveryFailed: true,
    review: "needs_review", unanswered: true, awaitingResponse: true,
  });
  assert.deepEqual(scope, filters);
  const url = new URLSearchParams(conversationFilterQuery(scope, { tab: "overview", conversationId: "cc_1" }));
  assert.equal(url.get("tab"), "overview");
  assert.equal(url.get("thread"), "cc_1");
});
