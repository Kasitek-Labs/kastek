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

function baseConnection(overrides: Record<string, unknown> = {}) {
  const now = new Date().toISOString();
  return {
    id: "ext_fb",
    provider: "FACEBOOK",
    externalAccountId: "101",
    displayName: "KasiTek",
    handle: null,
    status: "CONNECTED",
    credentialStatus: "ACTIVE",
    healthStatus: "HEALTHY",
    webhookStatus: "UNKNOWN",
    lastCheckedAt: new Date(Date.now() - 120_000).toISOString(),
    lastError: null,
    metadata: {},
    capabilities: [{ key: "SOCIAL_PUBLISH", enabled: true, entitlementKey: null }],
    permissions: [
      {
        key: "SOCIAL_PUBLISH",
        group: "PUBLISHING",
        label: "Publish content",
        description: "Create and publish content to this account.",
        state: "GRANTED",
        requestable: false,
        reasonCode: null,
        authMode: "meta_login",
        verificationSource: "oauth_permissions",
      },
      {
        key: "COMMENTS_MANAGE",
        group: "COMMUNITY",
        label: "Manage comments",
        description: "Read and manage supported comments and interactions.",
        state: "REQUESTABLE",
        requestable: true,
        reasonCode: "missing_provider_permission",
        authMode: "meta_login",
        verificationSource: "oauth_permissions",
      },
    ],
    consumers: ["content"],
    createdAt: "2026-12-01T09:00:00.000Z",
    updatedAt: now,
    ...overrides,
  };
}

function fixtureConnections() {
  return [
    baseConnection(),
    baseConnection({
      id: "ext_google",
      provider: "GOOGLE",
      externalAccountId: "google-1",
      displayName: "Owner",
      handle: "owner@gmail.com",
      status: "NEEDS_ATTENTION",
      credentialStatus: "EXPIRED",
      healthStatus: "NEEDS_ATTENTION",
      permissions: [
        {
          key: "EMAIL_INBOUND",
          group: "EMAIL",
          label: "Receive email",
          description: "Sync incoming email into the workspace inbox.",
          state: "GRANTED",
          requestable: false,
          reasonCode: null,
          authMode: "google_email_oauth",
          verificationSource: "oauth_scope",
        },
      ],
      consumers: ["inbox"],
    }),
    baseConnection({
      id: "ext_linkedin",
      provider: "LINKEDIN",
      externalAccountId: "linkedin-1",
      displayName: "KasiTek Studio",
      handle: "kasitek-studio",
      permissions: [
        {
          key: "SOCIAL_PUBLISH",
          group: "PUBLISHING",
          label: "Publish content",
          description: "Create and publish content to this account.",
          state: "GRANTED",
          requestable: false,
          reasonCode: null,
          authMode: "linkedin_oauth",
          verificationSource: "oauth_permissions",
        },
      ],
    }),
    baseConnection({
      id: "ext_tiktok",
      provider: "TIKTOK",
      externalAccountId: "tiktok-1",
      displayName: "KasiTek Video",
      handle: "@kasitek",
      status: "DISCONNECTED",
      credentialStatus: "EXPIRED",
      healthStatus: "NEEDS_ATTENTION",
      lastError: "Access token expired",
      permissions: [],
      consumers: [],
    }),
  ];
}

test("standalone Ripple Connections loads real accounts and disconnects through the API", async ({
  page,
}) => {
  await mockStandaloneAuth(page, { growth: "signed-in" });
  const connections = fixtureConnections();
  const patches: Array<{ id: string; body: Record<string, unknown> }> = [];

  await page.route("**/api/connections", (route) =>
    route.fulfill(json(200, { connections })),
  );
  await page.route(/\/api\/connections\/[^/]+\/status$/, async (route) => {
    const id = new URL(route.request().url()).pathname.split("/")[3]!;
    const body = route.request().postDataJSON() as Record<string, unknown>;
    patches.push({ id, body });
    const current = connections.find((connection) => connection.id === id)!;
    const updated = {
      ...current,
      status: body.status === "DISCONNECTED" ? "DISCONNECTED" : "CONNECTED",
      healthStatus: body.status === "DISCONNECTED" ? "NEEDS_ATTENTION" : "HEALTHY",
      updatedAt: new Date().toISOString(),
    };
    const index = connections.findIndex((connection) => connection.id === id);
    connections[index] = updated;
    await route.fulfill(json(200, { connection: updated }));
  });

  await page.goto(GROWTH + "/growth/connections");
  await expect(page.locator(".lab-content h1")).toContainText("Connections");
  await expect(page.locator(".lab-page-surface")).toContainText("KasiTek");
  await expect(page.locator(".lab-page-surface")).toContainText("owner@gmail.com");
  await expect(page.locator(".lab-page-surface")).toContainText("KasiTek Studio");
  await expect(page.locator(".lab-page-surface")).toContainText("KasiTek Video");
  await expect(page.locator(".lab-page-surface")).not.toContainText("Local demo accounts");
  await expect(page.locator(".lab-page-surface")).not.toContainText("Fieldwork Coffee");
  await expect(page.locator(".lab-page-surface")).not.toContainText("Local mock connection");

  const tabs = page.locator(".lab-tabs .lab-tab");
  await expect(tabs.filter({ hasText: "All connections" })).toContainText("4");
  await expect(tabs.filter({ hasText: /^Connected\d/ })).toContainText("2");
  await expect(tabs.filter({ hasText: "Expired access" })).toContainText("1");
  await expect(tabs.filter({ hasText: /^Disconnected\d/ })).toContainText("1");

  await page.locator("button.lab-connection-row", { hasText: "KasiTek" }).first().click();
  await expect(page.getByRole("dialog")).toContainText("KasiTek");
  await expect(page.getByRole("dialog")).toContainText("Account ID 101");
  await expect(page.getByRole("dialog")).not.toContainText("Local mock connection");
  await page.getByRole("dialog").getByRole("button", { name: "Disconnect" }).click();
  await page
    .locator('[role="alertdialog"]')
    .getByRole("button", { name: "Disconnect" })
    .click();
  await expect.poll(() => patches).toEqual([{ id: "ext_fb", body: { status: "DISCONNECTED" } }]);
  await expect(page.getByText("KasiTek disconnected.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.locator("button.lab-connection-row", { hasText: "KasiTek" }).first(),
  ).toContainText("Not connected");

  expect(await page.evaluate((key) => localStorage.getItem(key), SESSION_KEY)).toBeNull();
});

test("standalone Ripple Connections resolves the /connections alias and callback banner", async ({
  page,
}) => {
  await mockStandaloneAuth(page, { growth: "signed-in" });
  await page.route("**/api/connections", (route) =>
    route.fulfill(json(200, { connections: fixtureConnections() })),
  );

  await page.goto(
    GROWTH + "/connections?connected=meta&facebook_count=1&instagram_count=0",
  );
  await expect(page).toHaveURL(/\/growth\/connections\?connected=meta/);
  const banner = page.getByRole("status").filter({ hasText: "did not return a linked Instagram" });
  await expect(banner).toBeVisible();
  await banner.getByRole("button", { name: "Dismiss" }).click();
  await expect(page).not.toHaveURL(/connected=meta/);
  await expect(banner).toHaveCount(0);
  await expect(page.locator(".lab-page-surface")).toContainText("KasiTek Studio");
});

test("standalone Ripple Connections reconnects email through OAuth start", async ({ page }) => {
  await mockStandaloneAuth(page, { growth: "signed-in" });
  await page.route("**/api/connections", (route) =>
    route.fulfill(json(200, { connections: fixtureConnections() })),
  );
  let startUrl = "";
  await page.route("**/api/email/oauth/google/start*", async (route) => {
    startUrl = route.request().url();
    await route.fulfill(
      json(200, {
        provider: "google",
        authorizationUrl: `${GROWTH}/growth/connections?email=connected&provider=google`,
      }),
    );
  });

  await page.goto(GROWTH + "/growth/connections");
  await page.locator("button.lab-connection-row", { hasText: "owner@gmail.com" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Reconnect" }).click();
  await expect(page).toHaveURL(/email=connected&provider=google/);
  expect(startUrl).toContain("/api/email/oauth/google/start?returnTo=%2Fgrowth%2Fconnections");
  await expect(page.getByRole("status").filter({ hasText: "Gmail connected." })).toBeVisible();
});

test("standalone Ripple Connections grants access and reconnects social through provider OAuth", async ({
  page,
}) => {
  await mockStandaloneAuth(page, { growth: "signed-in" });
  await page.route("**/api/connections", (route) =>
    route.fulfill(json(200, { connections: fixtureConnections() })),
  );
  let accessRequestUrl = "";
  await page.route("**/api/connections/ext_fb/access/request*", async (route) => {
    accessRequestUrl = route.request().url();
    await route.fulfill({
      status: 302,
      headers: { location: "/growth/connections?access=granted" },
    });
  });
  let tiktokStartUrl = "";
  await page.route("**/api/social/oauth/tiktok/start*", async (route) => {
    tiktokStartUrl = route.request().url();
    await route.fulfill({
      status: 302,
      headers: { location: "/growth/connections?connected=tiktok" },
    });
  });

  await page.goto(
    GROWTH +
      "/growth/connections?access=required&connectionId=ext_fb&provider=facebook&capabilities=COMMENTS_MANAGE",
  );
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("KasiTek");
  await expect(dialog.getByRole("checkbox", { name: "Request Manage comments" })).toBeChecked();
  await dialog.getByRole("button", { name: "Grant access" }).click();
  await expect
    .poll(() => accessRequestUrl)
    .toContain("/api/connections/ext_fb/access/request?capabilities=COMMENTS_MANAGE");
  await expect(page.getByRole("status").filter({ hasText: "Connection access updated." })).toBeVisible();

  await page.locator("button.lab-connection-row", { hasText: "KasiTek Video" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Connect" }).click();
  await expect.poll(() => tiktokStartUrl).toContain("/api/social/oauth/tiktok/start");
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Your TikTok account was connected and is ready to use in this workspace." }),
  ).toBeVisible();
});

test("standalone Ripple Connections surfaces server errors for non-admin actions", async ({
  page,
}) => {
  await mockStandaloneAuth(page, { growth: "signed-in" });
  await page.route("**/api/connections", (route) =>
    route.fulfill(json(200, { connections: fixtureConnections() })),
  );
  await page.route(/\/api\/connections\/[^/]+\/status$/, (route) =>
    route.fulfill(json(403, { error: "Admin or Owner role required", code: "forbidden" })),
  );

  await page.goto(GROWTH + "/growth/connections");
  await page.locator("button.lab-connection-row", { hasText: "KasiTek" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Disconnect" }).click();
  await page
    .locator('[role="alertdialog"]')
    .getByRole("button", { name: "Disconnect" })
    .click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Admin or Owner role required" }),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toContainText("Connected");
});
