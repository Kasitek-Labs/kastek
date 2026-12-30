import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "../src/nexus-ui/api.ts";
import {
  channelConflictRevision,
  channelCreateResult,
  channelErrorMessage,
  channelFieldErrorMap,
  channelFieldErrors,
  channelRotationResult,
  isChannelRevisionConflict,
  sanitizeChannel,
} from "../src/nexus-ui/features/channels/channelsApi.ts";
import {
  buildPreviewDocument,
  formatLastEvent,
  limitBoundHint,
  normalizeOriginInput,
  limitFieldMeta,
  readinessLabel,
  readinessTone,
} from "../src/nexus-ui/features/channels/channelUtils.ts";
import {
  buildCredentialPayload,
  buildRoutingConfig,
  credentialFieldHint,
  emptyMessagingRoutingDraft,
  routingDraftFromConfig,
  telegramBotIdFromToken,
} from "../src/nexus-ui/features/channels/messagingChannelUtils.ts";
import type {
  AgentChannel,
  MessagingCredentialField,
} from "../src/nexus-ui/features/channels/types.ts";

test("maps structured channel field errors and revision conflicts", () => {
  const invalid = new ApiError(400, "INVALID_CHANNEL_APPEARANCE", "Channel appearance is invalid.", {
    details: {
      fieldErrors: [
        { fieldPath: "appearance.accent", message: "Invalid hex color" },
        { fieldPath: "allowedOrigins[0]", message: "Allowed origin must use https" },
        { fieldPath: "appearance.accent", message: "Duplicate path" },
      ],
    },
  });
  assert.deepEqual(channelFieldErrors(invalid), [
    { fieldPath: "appearance.accent", message: "Invalid hex color" },
    { fieldPath: "allowedOrigins[0]", message: "Allowed origin must use https" },
    { fieldPath: "appearance.accent", message: "Duplicate path" },
  ]);
  assert.deepEqual(channelFieldErrorMap(invalid), {
    "appearance.accent": "Invalid hex color",
    "allowedOrigins[0]": "Allowed origin must use https",
  });
  assert.equal(isChannelRevisionConflict(invalid), false);

  const conflict = new ApiError(409, "REVISION_CONFLICT", "channel was updated concurrently", {
    details: { currentRevision: 4 },
  });
  assert.equal(isChannelRevisionConflict(conflict), true);
  assert.equal(channelConflictRevision(conflict), 4);
  assert.equal(channelErrorMessage(conflict), "Channel changed since it was loaded.");
  assert.equal(channelFieldErrors(conflict).length, 0);
});

test("derives readiness labels and limit metadata from server catalogue values", () => {
  assert.equal(readinessLabel(null), "Ready");
  assert.equal(readinessLabel("AGENT_NOT_DEPLOYED"), "Agent not deployed");
  assert.equal(readinessLabel("MISSING_ORIGINS"), "Add an allowed origin");
  assert.equal(readinessLabel("PUBLIC_URL_UNSET"), "Public URL not configured");
  assert.equal(readinessTone("AGENT_NOT_DEPLOYED"), "warning");
  assert.equal(readinessTone("CHANNEL_PAUSED"), "info");
  assert.equal(readinessTone(null), "success");

  assert.equal(limitFieldMeta("maxMessageChars").label, "Message length");
  assert.equal(limitFieldMeta("customFieldKey").label, "Custom Field Key");
  assert.equal(limitBoundHint({ min: 1, max: 32768, default: 4000 }), "1–32768");
  assert.equal(
    limitBoundHint({ min: 0, max: 100000, default: null, nullable: true }),
    "0–100000 · empty for no cap",
  );
});

test("wraps the server preview script in an isolated document without unescaped script tags", () => {
  const doc = buildPreviewDocument('window.x = "</script><script>alert(1)</script>";');
  assert.match(doc, /^<!doctype html>/);
  assert.match(doc, /<body><script>/);
  assert.match(doc, /<\\\/script>/);
  assert.equal((doc.match(/<\/script>/gi) ?? []).length, 1);
  assert.equal(doc.includes("</script><script>alert(1)"), false);
});

test("formats empty and invalid last-event timestamps safely", () => {
  assert.equal(formatLastEvent(null), "Never");
  assert.equal(formatLastEvent("not-a-date"), "not-a-date");
  assert.equal(readinessLabel("MISSING_CREDENTIALS"), "Missing credentials");
});

test("normalizes allowed origin input by adding https and keeping exact origins", () => {
  assert.equal(normalizeOriginInput("kasitek.co.za"), "https://kasitek.co.za");
  assert.equal(normalizeOriginInput("  www.example.com/app  "), "https://www.example.com");
  assert.equal(normalizeOriginInput("http://localhost:3000"), "http://localhost:3000");
  assert.equal(normalizeOriginInput("https://Example.com/"), "https://example.com");
  assert.equal(normalizeOriginInput("ftp://example.com"), "ftp://example.com");
  assert.equal(normalizeOriginInput(""), "");
});

function baseChannel(): AgentChannel {
  return {
    id: "ch_1",
    tenantId: "t_1",
    projectId: null,
    environmentId: null,
    agentId: "ag_1",
    kind: "whatsapp",
    name: "WhatsApp",
    status: "active",
    publicKey: "wk_1",
    revision: 3,
    config: {
      allowedOrigins: [],
      limits: {
        requestsPerMinutePerIp: 60,
        requestsPerMinutePerKey: 120,
        maxVisitorMessagesPerConversation: 100,
        maxMessageChars: 4000,
        maxConcurrentRuns: 2,
        monthlySpendCapUsd: null,
      },
      routing: { kind: "whatsapp", phoneNumberId: "12345" },
    },
    credentialsConfigured: true,
    webhookSecretConfigured: true,
    credentialHints: { appSecret: "••••abcd", accessToken: "••••wxyz" },
    lastEventAt: null,
    readiness: {
      ready: false,
      reason: "AGENT_NOT_DEPLOYED",
      credentialsConfigured: true,
      lastEventAt: null,
    },
    webhookUrl: "https://agents.example/v1/webhooks/channels/ch_1",
    createdAt: null,
    updatedAt: null,
  };
}

test("keeps one-time verify tokens out of channel state", () => {
  const channel = baseChannel();
  const withToken = { ...channel, webhookVerifyToken: "one-time-secret" };
  const sanitized = sanitizeChannel(withToken);
  assert.equal("webhookVerifyToken" in sanitized, false);
  assert.equal(JSON.stringify(sanitized).includes("one-time-secret"), false);

  const created = channelCreateResult({
    channel: { ...channel, webhookVerifyToken: "nested-token" },
    webhookVerifyToken: "top-token",
  });
  assert.equal(created.webhookVerifyToken, "top-token");
  assert.equal("webhookVerifyToken" in created.channel, false);
  assert.equal(JSON.stringify(created).includes("nested-token"), false);

  const withoutToken = channelCreateResult({ channel });
  assert.equal("webhookVerifyToken" in withoutToken, false);

  const rotated = channelRotationResult({
    channel: { ...channel, webhookVerifyToken: "rotated-token" },
  });
  assert.equal(rotated.webhookVerifyToken, "rotated-token");
  assert.equal("webhookVerifyToken" in rotated.channel, false);
  assert.throws(
    () => channelRotationResult({ channel }),
    /did not return a verify token/,
  );
});

test("builds server-compatible messaging routing payloads", () => {
  assert.deepEqual(
    buildRoutingConfig("whatsapp", {
      ...emptyMessagingRoutingDraft,
      phoneNumberId: " 12345 ",
      apiVersion: " v24.0 ",
    }),
    { kind: "whatsapp", phoneNumberId: "12345", apiVersion: "v24.0" },
  );
  assert.deepEqual(
    buildRoutingConfig("whatsapp", {
      ...emptyMessagingRoutingDraft,
      phoneNumberId: "12345",
      apiVersion: " ",
    }),
    { kind: "whatsapp", phoneNumberId: "12345" },
  );
  assert.deepEqual(
    buildRoutingConfig("facebook", {
      ...emptyMessagingRoutingDraft,
      pageId: " page-1 ",
    }),
    { kind: "facebook", pageId: "page-1", mode: "meta" },
  );
  assert.deepEqual(
    buildRoutingConfig("instagram", {
      ...emptyMessagingRoutingDraft,
      accountId: "ig-1",
      pageId: "page-1",
      mode: "meta",
    }),
    {
      kind: "instagram",
      accountId: "ig-1",
      mode: "meta",
      pageId: "page-1",
    },
  );
  assert.deepEqual(
    buildRoutingConfig("instagram", {
      ...emptyMessagingRoutingDraft,
      accountId: "ig-1",
      pageId: "page-1",
      mode: "instagram_login",
    }),
    { kind: "instagram", accountId: "ig-1", mode: "instagram_login" },
  );
  assert.deepEqual(
    buildRoutingConfig("telegram", {
      ...emptyMessagingRoutingDraft,
      botId: " 987654 ",
    }),
    { kind: "telegram", botId: "987654" },
  );

  assert.deepEqual(
    routingDraftFromConfig("instagram", {
      kind: "instagram",
      accountId: "ig-1",
      mode: "instagram_login",
    }),
    {
      ...emptyMessagingRoutingDraft,
      accountId: "ig-1",
      mode: "instagram_login",
    },
  );
  assert.deepEqual(
    routingDraftFromConfig("telegram", { kind: "whatsapp", phoneNumberId: "1" }),
    emptyMessagingRoutingDraft,
  );
});

test("collects only newly entered credentials and reads hints only from server data", () => {
  const fields: MessagingCredentialField[] = [
    { key: "appSecret", label: "App secret", required: true, secret: true },
    { key: "accessToken", label: "Access token", required: true, secret: true },
    { key: "verifyToken", label: "Webhook verify token", required: false, secret: true },
  ];
  assert.deepEqual(
    buildCredentialPayload(fields, {
      appSecret: "  app-secret  ",
      accessToken: "   ",
      verifyToken: "verify-token",
      ignored: "not-in-catalogue",
    }),
    { appSecret: "app-secret", verifyToken: "verify-token" },
  );
  assert.deepEqual(buildCredentialPayload(fields, {}), {});

  assert.equal(credentialFieldHint(fields[0]!, { appSecret: "••••abcd" }), "••••abcd");
  assert.equal(credentialFieldHint(fields[0]!, undefined), undefined);
  assert.equal(credentialFieldHint(fields[2]!, { verifyToken: "••••token" }), undefined);
});

test("preserves Meta OAuth binding metadata without leaking tokens", () => {
  const bound: AgentChannel = {
    ...baseChannel(),
    agentName: "Support Agent",
    oauthAppSource: "deployment",
    webhookUrl: "https://agents.example/v1/webhooks/meta",
  };
  const created = channelCreateResult({ channel: bound });
  assert.equal(created.channel.oauthAppSource, "deployment");
  assert.equal(created.channel.agentName, "Support Agent");
  assert.equal("webhookVerifyToken" in created, false);
});

test("derives Telegram bot ID from bot token prefix", () => {
  assert.equal(telegramBotIdFromToken("123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw"), "123456789");
  assert.equal(telegramBotIdFromToken(" 987654:abc-def "), "987654");
  assert.equal(telegramBotIdFromToken("invalid-token"), null);
  assert.equal(telegramBotIdFromToken(""), null);
});
