import test from "node:test";
import assert from "node:assert/strict";

import {
  accessRequestPath,
  connectionCallbackMessage,
  emailProviderSlug,
  formatConnectionChecked,
  isRequestablePermission,
  mapConnectionStatus,
  mapRealConnection,
  providerPermissionAvailable,
  providerStartPath,
  type ApiConnection,
  type RealConnectionPermission,
} from "../src/products/growth/screens/connections/real-connections";

const NOW = Date.parse("2026-12-19T10:00:00.000Z");

function connection(overrides: Partial<ApiConnection> = {}): ApiConnection {
  return {
    id: "ext_1",
    provider: "FACEBOOK",
    externalAccountId: "123456",
    displayName: "KasiTek",
    handle: null,
    status: "CONNECTED",
    credentialStatus: "ACTIVE",
    healthStatus: "HEALTHY",
    webhookStatus: "UNKNOWN",
    lastCheckedAt: "2026-12-19T09:58:00.000Z",
    lastError: null,
    metadata: {},
    capabilities: [{ key: "MESSAGING_INBOUND", enabled: true, entitlementKey: null }],
    permissions: [
      {
        key: "MESSAGING_INBOUND",
        group: "MESSAGING",
        label: "Receive messages",
        description: "Let KasiTek receive messages for this account.",
        state: "GRANTED",
        requestable: false,
        authMode: "meta_login",
      },
      {
        key: "SOCIAL_PUBLISH",
        group: "PUBLISHING",
        label: "Publish content",
        description: "Create and publish content to this account.",
        state: "GRANTED",
        requestable: false,
        authMode: "meta_login",
      },
      {
        key: "COMMENTS_MANAGE",
        group: "COMMUNITY",
        label: "Manage comments",
        description: "Read and manage supported comments and interactions.",
        state: "REQUESTABLE",
        requestable: true,
        authMode: "meta_login",
      },
    ],
    consumers: ["inbox", "content"],
    createdAt: "2026-12-01T09:00:00.000Z",
    updatedAt: "2026-12-19T09:58:00.000Z",
    ...overrides,
  };
}

test("real connections map server records into the dashboard connection shape", () => {
  const mapped = mapRealConnection(connection(), NOW);
  assert.equal(mapped.provider, "FACEBOOK");
  assert.equal(mapped.providerLabel, "Facebook");
  assert.equal(mapped.kind, "Social");
  assert.equal(mapped.status, "CONNECTED");
  assert.equal(mapped.displayName, "KasiTek");
  assert.equal(mapped.detail, "Facebook");
  assert.equal(
    mapped.meta,
    "Access: Messages, Publishing · Used in Inbox, Content",
  );
  assert.equal(mapped.lastChecked, "2m ago");
  assert.equal(mapped.authMode, "meta_login");
  assert.equal(mapped.externalAccountId, "123456");
  assert.equal(providerStartPath(mapped), "/api/social/oauth/meta/start?target=facebook");
  assert.equal(isRequestablePermission(mapped, mapped.permissions[2]!), true);
  assert.equal(isRequestablePermission(mapped, mapped.permissions[0]!), false);

  const email = mapRealConnection(
    connection({
      id: "ext_email",
      provider: "GOOGLE",
      displayName: "Owner",
      handle: "owner@gmail.com",
      healthStatus: "NEEDS_ATTENTION",
      permissions: [
        {
          key: "EMAIL_INBOUND",
          group: "EMAIL",
          label: "Receive email",
          state: "GRANTED",
          requestable: false,
        },
      ],
      consumers: [],
    }),
    NOW,
  );
  assert.equal(email.providerLabel, "Gmail");
  assert.equal(email.kind, "Messaging");
  assert.equal(email.status, "NEEDS_ATTENTION");
  assert.equal(email.detail, "owner@gmail.com");
  assert.equal(email.meta, "Access: Email");
  assert.equal(emailProviderSlug(email.provider), "google");
  assert.equal(providerStartPath(email), null);

  const disconnected = mapRealConnection(
    connection({
      id: "ext_tiktok",
      provider: "TIKTOK",
      displayName: "KasiTek Labs",
      status: "DISCONNECTED",
      healthStatus: "NEEDS_ATTENTION",
      lastError: "Access token expired",
    }),
    NOW,
  );
  assert.equal(disconnected.status, "DISCONNECTED");
  assert.equal(disconnected.meta, "Access token expired");
});

test("real connection status and provider paths respect provider auth modes", () => {
  assert.equal(mapConnectionStatus({ status: "CONNECTED", healthStatus: "HEALTHY" }), "CONNECTED");
  assert.equal(
    mapConnectionStatus({ status: "CONNECTED", healthStatus: "NEEDS_ATTENTION" }),
    "NEEDS_ATTENTION",
  );
  assert.equal(
    mapConnectionStatus({ status: "CONNECTED", credentialStatus: "EXPIRED" }),
    "NEEDS_ATTENTION",
  );
  assert.equal(mapConnectionStatus({ status: "REVOKED" }), "NEEDS_ATTENTION");
  assert.equal(mapConnectionStatus({ status: "NOT_CONNECTED" }), "DISCONNECTED");

  const instagramDirect = mapRealConnection(
    connection({
      provider: "INSTAGRAM",
      handle: "@studio",
      permissions: [
        {
          key: "SOCIAL_PUBLISH",
          group: "PUBLISHING",
          label: "Publish content",
          state: "GRANTED",
          requestable: false,
          authMode: "instagram_login",
        },
      ],
    }),
    NOW,
  );
  assert.equal(instagramDirect.providerLabel, "Instagram");
  assert.equal(instagramDirect.detail, "@studio");
  assert.equal(instagramDirect.authMode, "instagram_login");
  assert.equal(providerStartPath(instagramDirect), "/api/social/oauth/instagram/start");

  const instagramMeta = mapRealConnection(
    connection({
      provider: "INSTAGRAM",
      permissions: [],
      metadata: { authMethod: "meta_login" },
    }),
    NOW,
  );
  assert.equal(instagramMeta.authMode, "meta_login");
  assert.equal(
    providerStartPath(instagramMeta),
    "/api/social/oauth/meta/start?target=instagram",
  );

  assert.equal(
    providerStartPath({
      provider: "BLUESKY",
      authMode: "bluesky_oauth",
      handle: "@studio",
    }),
    "/api/social/oauth/bluesky/start?handle=studio.bsky.social",
  );
  assert.equal(
    providerStartPath({ provider: "BLUESKY", authMode: "bluesky_oauth", handle: null }),
    null,
  );
  assert.equal(providerStartPath({ provider: "WHATSAPP", authMode: null, handle: null }), null);
  assert.equal(emailProviderSlug("MICROSOFT"), "microsoft");
  assert.equal(emailProviderSlug("WHATSAPP"), null);
});

test("real connection access helpers preserve provider permission restrictions", () => {
  const linkedinPermission: RealConnectionPermission = {
    key: "COMMENTS_MANAGE",
    group: "COMMUNITY",
    label: "Manage comments",
    state: "REQUESTABLE",
    requestable: true,
  };
  const linkedin = mapRealConnection(
    connection({
      provider: "LINKEDIN",
      permissions: [linkedinPermission],
    }),
    NOW,
  );
  assert.equal(providerPermissionAvailable("LINKEDIN", "SOCIAL_ANALYTICS"), false);
  assert.equal(providerPermissionAvailable("LINKEDIN", "COMMENTS_MANAGE"), false);
  assert.equal(providerPermissionAvailable("LINKEDIN", "SOCIAL_PUBLISH"), true);
  assert.equal(isRequestablePermission(linkedin, linkedinPermission), false);
  assert.equal(
    accessRequestPath("ext_1", ["MESSAGING_INBOUND", "SOCIAL_PUBLISH"]),
    "/api/connections/ext_1/access/request?capabilities=MESSAGING_INBOUND%2CSOCIAL_PUBLISH",
  );
});

test("real connection callback messages and relative check times are stable", () => {
  assert.equal(formatConnectionChecked(null, NOW), "—");
  assert.equal(formatConnectionChecked("2026-12-19T09:59:45.000Z", NOW), "just now");
  assert.equal(formatConnectionChecked("2026-12-19T09:00:00.000Z", NOW), "1h ago");
  assert.equal(formatConnectionChecked("2026-12-17T10:00:00.000Z", NOW), "2d ago");

  const metaWarning = connectionCallbackMessage(
    new URLSearchParams("connected=meta&facebook_count=2&instagram_count=0"),
  );
  assert.equal(metaWarning?.tone, "warning");
  assert.match(metaWarning?.message ?? "", /did not return a linked Instagram/);

  const metaSuccess = connectionCallbackMessage(
    new URLSearchParams("connected=meta&facebook_count=1&instagram_count=2&access=connected"),
  );
  assert.equal(metaSuccess?.tone, "success");
  assert.equal(
    metaSuccess?.message,
    "Meta connected successfully: 1 Facebook Page and 2 Instagram accounts.",
  );

  assert.equal(
    connectionCallbackMessage(new URLSearchParams("access=granted"))?.message,
    "Connection access updated.",
  );
  assert.equal(
    connectionCallbackMessage(new URLSearchParams("email=connected&provider=google"))?.message,
    "Gmail connected.",
  );
  assert.equal(
    connectionCallbackMessage(new URLSearchParams("email=error&code=access_denied"))?.tone,
    "danger",
  );
  assert.equal(
    connectionCallbackMessage(new URLSearchParams("error=provider_error"))?.message,
    "Connection could not be completed: provider_error",
  );
  assert.equal(
    connectionCallbackMessage(new URLSearchParams("access=required&provider=whatsapp"))?.message,
    "WhatsApp setup is required to grant access.",
  );
  assert.equal(
    connectionCallbackMessage(new URLSearchParams("connected=linkedin&pages_count=0"))?.message,
    "LinkedIn profile connected. No Company Pages were found for this account.",
  );
  assert.equal(connectionCallbackMessage(new URLSearchParams("")), null);
});
