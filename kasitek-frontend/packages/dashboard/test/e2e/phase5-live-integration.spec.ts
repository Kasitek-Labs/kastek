import { expect, test, type Page } from "@playwright/test";

import { mockStandaloneAuth, signInSeeded } from "./helpers";

const GROWTH = "http://127.0.0.1:3022";
const NORMAL_DEMO = "http://127.0.0.1:3021";

function json(status: number, body: unknown, headers?: Record<string, string>) {
  return {
    status,
    contentType: "application/json",
    headers,
    body: JSON.stringify(body),
  };
}

function liveChannelsFixture() {
  return [
    {
      id: "ch_live_ig_1",
      platform: "INSTAGRAM",
      status: "CONNECTED",
      displayName: "Studio North",
      handle: "@studio.north",
      externalAccountId: "ig_live_9001",
    },
    {
      id: "ch_live_ig_2",
      platform: "INSTAGRAM",
      status: "CONNECTED",
      displayName: "Studio South",
      handle: "@studio.south",
      externalAccountId: "ig_live_9002",
    },
    {
      id: "ch_live_fb_1",
      platform: "FACEBOOK",
      status: "NEEDS_REAUTH",
      displayName: "Studio North Page",
      handle: "Studio North Page",
      externalAccountId: "fb_live_9003",
    },
  ];
}

function liveConnectionsFixture() {
  const now = new Date().toISOString();
  return [
    {
      id: "ch_live_ig_1",
      provider: "INSTAGRAM",
      externalAccountId: "ig_live_9001",
      displayName: "Studio North",
      handle: "@studio.north",
      status: "CONNECTED",
      credentialStatus: "ACTIVE",
      healthStatus: "HEALTHY",
      capabilities: [{ key: "SOCIAL_PUBLISH", enabled: true, entitlementKey: null }],
      permissions: [],
      consumers: ["content"],
      createdAt: "2026-12-01T09:00:00.000Z",
      updatedAt: now,
    },
    {
      id: "ch_live_ig_2",
      provider: "INSTAGRAM",
      externalAccountId: "ig_live_9002",
      displayName: "Studio South",
      handle: "@studio.south",
      status: "CONNECTED",
      credentialStatus: "ACTIVE",
      healthStatus: "HEALTHY",
      capabilities: [{ key: "SOCIAL_PUBLISH", enabled: true, entitlementKey: null }],
      permissions: [],
      consumers: ["content"],
      createdAt: "2026-12-01T09:00:00.000Z",
      updatedAt: now,
    },
    {
      id: "ch_live_fb_1",
      provider: "FACEBOOK",
      externalAccountId: "fb_live_9003",
      displayName: "Studio North Page",
      handle: "Studio North Page",
      status: "NEEDS_REAUTH",
      credentialStatus: "EXPIRED",
      healthStatus: "NEEDS_ATTENTION",
      lastError: "Token expired",
      capabilities: [{ key: "SOCIAL_PUBLISH", enabled: true, entitlementKey: null }],
      permissions: [],
      consumers: ["content"],
      createdAt: "2026-12-01T09:00:00.000Z",
      updatedAt: now,
    },
  ];
}

type StatefulSocialServer = {
  posts: Array<Record<string, unknown>>;
  createdRequests: Array<{ idempotencyKey: string | null; body: Record<string, unknown> }>;
  patchRequests: Array<{ id: string; ifMatch: string | null; body: Record<string, unknown> }>;
  mediaUploads: Array<{ id: string; contentType: string | null; accepted: boolean }>;
  setRejectNextUpload: (reject: boolean) => void;
};

async function installStatefulGrowthRoutes(
  page: Page,
  initialPosts: Array<Record<string, unknown>> = [],
): Promise<StatefulSocialServer> {
  const posts = initialPosts.map((p) => structuredClone(p));
  const createdRequests: StatefulSocialServer["createdRequests"] = [];
  const patchRequests: StatefulSocialServer["patchRequests"] = [];
  const mediaUploads: StatefulSocialServer["mediaUploads"] = [];
  let rejectNextUpload = false;
  let seq = 1;

  await mockStandaloneAuth(page, { growth: "signed-in" });

  await page.route("**/api/connections", (route) =>
    route.fulfill(json(200, { connections: liveConnectionsFixture() })),
  );
  await page.route("**/api/social/channels", (route) =>
    route.fulfill(json(200, { channels: liveChannelsFixture() })),
  );
  await page.route("**/api/social/posts/insights*", (route) =>
    route.fulfill(json(200, { posts: [], metrics: {} })),
  );
  await page.route("**/api/whatsapp/**", (route) =>
    route.fulfill(json(200, { campaigns: [], templates: [], contacts: [] })),
  );
  await page.route("**/api/analytics/**", (route) =>
    route.fulfill(json(200, { metrics: [], rows: [] })),
  );

  await page.route("**/api/social/media", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    const contentType = route.request().headers()["content-type"] ?? null;
    if (rejectNextUpload) {
      rejectNextUpload = false;
      mediaUploads.push({ id: "", contentType, accepted: false });
      await route.fulfill(
        json(415, {
          error: "Unsupported media type. Upload a JPEG, PNG, or MP4 file.",
          code: "unsupported_media_type",
        }),
      );
      return;
    }
    const id = `asset_live_${seq++}`;
    mediaUploads.push({ id, contentType, accepted: true });
    await route.fulfill(
      json(201, {
        id,
        asset: {
          id,
          assetId: id,
          kind: "IMAGE",
          mimeType: "image/png",
          fileName: "studio-shot.png",
          byteSize: 128,
        },
        url: `/api/social/media/${id}`,
      }),
    );
  });

  await page.route(/\/api\/social\/media\/[^/]+$/, async (route) => {
    // 1x1 transparent PNG
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    );
    await route.fulfill({
      status: 200,
      contentType: "image/png",
      body: png,
    });
  });

  await page.route(/\/api\/social\/posts\/[^/]+$/, async (route) => {
    const method = route.request().method();
    const id = decodeURIComponent(new URL(route.request().url()).pathname.split("/").pop() ?? "");
    const idx = posts.findIndex((p) => p.id === id);
    if (method === "GET") {
      if (idx === -1) {
        await route.fulfill(json(404, { error: "Post not found" }));
        return;
      }
      await route.fulfill(json(200, { post: posts[idx] }));
      return;
    }
    if (method === "PATCH") {
      const headers = route.request().headers();
      const ifMatch = headers["if-match"] ?? null;
      const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
      patchRequests.push({ id, ifMatch, body });
      if (idx === -1) {
        await route.fulfill(json(404, { error: "Post not found" }));
        return;
      }
      const current = posts[idx]!;
      const expectedRev = String(current.updatedAt ?? "");
      const normalizedIfMatch = ifMatch ? ifMatch.replace(/^"|"$/g, "") : "";
      if (ifMatch && expectedRev && normalizedIfMatch !== expectedRev) {
        await route.fulfill(
          json(409, {
            error: "Conflict: post was updated in another session.",
            code: "revision_conflict",
            currentPost: current,
          }),
        );
        return;
      }
      const updated = {
        ...current,
        ...body,
        updatedAt: new Date(Date.now() + seq++ * 1000).toISOString(),
      };
      posts[idx] = updated;
      await route.fulfill(json(200, { post: updated }));
      return;
    }
    await route.continue();
  });

  await page.route(/\/api\/social\/posts(?:\?.*)?$/, async (route) => {
    const method = route.request().method();
    if (method === "GET") {
      await route.fulfill(json(200, { posts }));
      return;
    }
    if (method === "POST") {
      const headers = route.request().headers();
      const idempotencyKey = headers["idempotency-key"] ?? null;
      const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
      createdRequests.push({ idempotencyKey, body });
      const created = {
        id: `post_live_${seq++}`,
        title: (body.title as string | null) ?? "Untitled draft",
        content: (body.content as string) ?? "",
        channels: Array.isArray(body.channels) ? body.channels : [],
        status: "DRAFT",
        updatedAt: new Date(Date.now() + seq * 1000).toISOString(),
        variants: Array.isArray(body.variants) ? body.variants : [],
        media: Array.isArray(body.media) ? body.media : [],
        publishJobs: [],
      };
      posts.push(created);
      await route.fulfill(json(201, { post: created }));
      return;
    }
    await route.continue();
  });

  return {
    posts,
    createdRequests,
    patchRequests,
    mediaUploads,
    setRejectNextUpload: (reject: boolean) => {
      rejectNextUpload = reject;
    },
  };
}

async function openSocialComposer(page: Page) {
  const createBtn = page.getByRole("button", { name: /Create content|New content/i }).first();
  await createBtn.click();
  const socialChoice = page.getByRole("button", { name: /Social post/i }).first();
  if (await socialChoice.isVisible().catch(() => false)) {
    await socialChoice.click();
  }
  await expect(page.getByRole("region", { name: "Content composer" })).toBeVisible();
}

test("Live Growth loads real social accounts from API with zero seeded fixtures leaked", async ({
  page,
}) => {
  await installStatefulGrowthRoutes(page);

  await page.goto(GROWTH + "/growth/content");
  await expect(page.locator(".lab-content")).toBeVisible();
  const bodyText = await page.locator("body").innerText();
  expect(bodyText).not.toMatch(/Fieldwork Coffee|camp_bfcm_2026|Harbor/i);

  await openSocialComposer(page);
  const accountsPanel = page.getByRole("region", { name: "Accounts" });
  await expect(accountsPanel).toContainText("@studio.north");
  await expect(accountsPanel).toContainText("@studio.south");
  await expect(accountsPanel).toContainText("Studio North Page");
  await expect(accountsPanel).not.toContainText("Fieldwork Coffee");
  await expect(accountsPanel).not.toContainText("Harbor");
});

test("LI04: private draft with 0 targets persists via Idempotency-Key and stale If-Match surfaces 409 conflict without clobbering copy", async ({
  page,
}) => {
  const server = await installStatefulGrowthRoutes(page);

  await page.goto(GROWTH + "/growth/content");
  await openSocialComposer(page);

  const caption = page.locator("#cs-shared-caption");
  await caption.fill("Private live draft without targets");
  await page.getByRole("button", { name: "Save draft" }).click();

  await expect.poll(() => server.createdRequests.length).toBe(1);
  const createdReq = server.createdRequests[0]!;
  expect(createdReq.idempotencyKey).toBeTruthy();
  expect(createdReq.body.channels).toEqual([]);
  expect(server.posts[0]?.publishJobs).toEqual([]);

  const savedId = String(server.posts[0]!.id);
  const initialRev = String(server.posts[0]!.updatedAt);

  // Navigate to content list to confirm persistence from the server fixture
  await page.goto(GROWTH + "/growth/content");
  await expect(page.locator(".lab-content")).toContainText("Private live draft without targets");

  // Open the persisted draft
  await page
    .locator('[aria-label^="Open "]')
    .filter({ hasText: /Private live draft|Untitled draft/i })
    .first()
    .click();
  await expect(page.getByRole("region", { name: "Content composer" })).toBeVisible();
  await expect(page.locator("#cs-shared-caption")).toHaveValue("Private live draft without targets");

  // Simulate another session updating the server record behind this tab's back
  const targetPost = server.posts.find((p) => p.id === savedId)!;
  targetPost.updatedAt = "2026-12-20T23:59:59.000Z";
  targetPost.content = "Server update from another session";
  expect(targetPost.updatedAt).not.toBe(initialRev);

  // Save a local edit; backend receives stale If-Match and returns 409
  const localEdit = "Local edit that must survive 409 conflict";
  await page.locator("#cs-shared-caption").fill(localEdit);
  await page.getByRole("button", { name: "Save draft" }).click();

  await expect.poll(() => server.patchRequests.length).toBeGreaterThan(0);
  const patchReq = server.patchRequests[server.patchRequests.length - 1]!;
  expect(patchReq.id).toBe(savedId);
  expect(patchReq.ifMatch).toBeTruthy();

  await expect(page.getByText(/Conflict · not saved/i)).toBeVisible();
  await expect(page.locator("#cs-shared-caption")).toHaveValue(localEdit);
});

test("LI05: rejected 415 media upload keeps draft copy intact; accepted upload uses /api/social/media/:id preview URL", async ({
  page,
}) => {
  const server = await installStatefulGrowthRoutes(page);

  await page.goto(GROWTH + "/growth/content");
  await openSocialComposer(page);

  const caption = page.locator("#cs-shared-caption");
  await caption.fill("Keep this caption after 415 upload failure");

  // First upload rejected with 415
  server.setRejectNextUpload(true);
  const fileInput = page.getByLabel("Upload media");
  await fileInput.setInputFiles({
    name: "unsupported.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>"),
  });

  await expect.poll(() => server.mediaUploads.length).toBe(1);
  expect(server.mediaUploads[0]?.accepted).toBe(false);
  await expect(page.getByText(/Upload failed|Unsupported media type/i).first()).toBeVisible();
  await expect(caption).toHaveValue("Keep this caption after 415 upload failure");

  // Second upload accepted and returns authenticated /api/social/media/:id URL
  await fileInput.setInputFiles({
    name: "studio-shot.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    ),
  });

  await expect.poll(() => server.mediaUploads.length).toBe(2);
  expect(server.mediaUploads[1]?.accepted).toBe(true);
  const uploadedId = server.mediaUploads[1]!.id;
  await expect(page.locator(`img[src*="/api/social/media/${uploadedId}"]`).first()).toBeVisible();
  await expect(caption).toHaveValue("Keep this caption after 415 upload failure");
});

test("LI03: 500 from /api/social/posts or /api/social/channels surfaces error state with zero seeded fixtures", async ({
  page,
}) => {
  await mockStandaloneAuth(page, { growth: "signed-in" });
  await page.route("**/api/connections", (route) =>
    route.fulfill(json(200, { connections: [] })),
  );
  await page.route("**/api/social/channels", (route) =>
    route.fulfill(json(500, { error: "Channels backend error" })),
  );
  await page.route(/\/api\/social\/posts(?:\?.*)?$/, (route) =>
    route.fulfill(json(500, { error: "Posts backend error" })),
  );
  await page.route("**/api/social/posts/insights*", (route) =>
    route.fulfill(json(500, { error: "Insights backend error" })),
  );

  await page.goto(GROWTH + "/growth/content");
  await expect(page.locator(".lab-content")).toBeVisible();
  await expect(page.getByRole("alert").first()).toBeVisible();

  const domText = await page.locator("body").innerText();
  expect(domText).not.toMatch(/Fieldwork Coffee|camp_bfcm_2026|Harbor/i);
});

test("P5L03: server read-only denial is shown in the live campaign dialog without local fallback", async ({
  page,
}) => {
  await installStatefulGrowthRoutes(page);
  let createAttempts = 0;
  await page.route(/\/api\/marketing\/campaigns(?:\?.*)?$/, async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill(json(200, { campaigns: [] }));
      return;
    }
    if (route.request().method() === "POST") {
      createAttempts += 1;
      await route.fulfill(
        json(403, {
          error: "Workspace is read-only. Writes are disabled.",
          code: "forbidden",
        }),
      );
      return;
    }
    await route.continue();
  });
  await page.goto(GROWTH + "/growth/campaigns");
  await page.getByRole("button", { name: "New campaign" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /Quick push/ }).click();
  await dialog.getByRole("button", { name: /Continue/ }).click();
  await dialog.getByLabel("Campaign name").fill("Denied read-only campaign");
  await dialog.getByRole("button", { name: /Continue/ }).click();
  await dialog.locator('input[name="format_social"]').check({ force: true });
  await dialog.getByRole("button", { name: /Continue/ }).click();
  await dialog.getByRole("button", { name: /Continue/ }).click();
  await dialog.getByRole("button", { name: "Create campaign" }).click();
  await expect(dialog.getByText("Workspace is read-only. Writes are disabled.")).toBeVisible();
  await expect(dialog).toBeVisible();
  expect(createAttempts).toBe(1);
  await expect(page.locator(".lab-content")).not.toContainText("Denied read-only campaign");
});

test("Demo isolation: seeded Demo makes zero live API or non-loopback requests across Growth routes", async ({
  page,
}) => {
  await signInSeeded(page);

  const violations: string[] = [];
  const blockedPrefixes = ["/api/social/", "/api/whatsapp/", "/api/connections", "/api/billing"];

  page.on("request", (req) => {
    const rawUrl = req.url();
    if (rawUrl.startsWith("data:") || rawUrl.startsWith("blob:")) return;
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return;
    }
    const isLoopback =
      parsed.hostname === "127.0.0.1" ||
      parsed.hostname === "localhost" ||
      parsed.hostname === "::1";
    if (!isLoopback) {
      violations.push(`non-loopback: ${rawUrl}`);
      return;
    }
    if (blockedPrefixes.some((prefix) => parsed.pathname === prefix || parsed.pathname.startsWith(prefix))) {
      violations.push(`live-api: ${parsed.pathname}`);
    }
  });

  const routes = [
    "/growth/content",
    "/growth/campaigns",
    "/growth/content?view=calendar",
    "/growth/content?view=publish",
    "/growth/connections",
  ];

  for (const path of routes) {
    await page.goto(NORMAL_DEMO + path);
    await expect(page.locator(".lab-content")).toBeVisible();
    await page.waitForLoadState("networkidle");
  }

  expect(violations).toEqual([]);
});
