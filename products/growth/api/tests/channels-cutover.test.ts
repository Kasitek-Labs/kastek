import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import pg from "pg";
import {
  serializeSignedWebhookDelivery,
  verifyChannelsAuthority,
} from "@kasitek-labs/server-support/channels-authority";
import { buildApp } from "../src/app.js";
import { readConfig } from "../src/config.js";
import { installPgTimestampParsers } from "../src/db.js";
import { sha256 } from "../src/identity/session.js";
import { registerConnectionRoutes } from "../src/routes/connections.js";
import { registerSocialRoutes } from "../src/routes/social.js";
import { registerGrowthChannelWebhookRoutes } from "../src/routes/channel-webhooks.js";
import { isolatedDatabase } from "./helpers/database-fixture.js";

const dbUrl = process.env.CORE_SOCIAL_TEST_DATABASE_URL;
const channelsSecret = "growth-channels-cutover-secret-0123456789abcd";
const webhookSecret = "growth-webhook-cutover-secret-0123456789abcde";

test(
  "Growth API cutover delegates OAuth, connections, publishing, webhooks, edit, delete, and insights to services/channels without storing credentials",
  { skip: !dbUrl, timeout: 60_000 },
  async () => {
    installPgTimestampParsers();
    const inventory = new pg.Pool({ connectionString: dbUrl! });
    const omitted = new Set(["analytics_outbox"]);
    const tables = (
      await inventory.query<{ tablename: string }>(
        "SELECT tablename FROM pg_tables WHERE schemaname = 'public'",
      )
    ).rows
      .map((r) => r.tablename)
      .filter((name) => /^[A-Za-z_]+$/.test(name) && !omitted.has(name));
    await inventory.end();

    const fixture = await isolatedDatabase(dbUrl!, "channels_cutover", tables);
    await fixture.pool.query(
      'ALTER TABLE "SocialPost" ALTER COLUMN channels DROP DEFAULT; ALTER TABLE "SocialPost" ALTER COLUMN channels TYPE "SocialPlatform"[] USING channels::text[]::"SocialPlatform"[]',
    );
    await fixture.pool.query(
      await readFile(
        new URL(
          "../../database/prisma/migrations/20260829180000_add_core_analytics_outbox/migration.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );

    const orgId = "cutover-org";
    const userId = "cutover-user";
    const sessionSecret = `cutover-${randomBytes(16).toString("hex")}`;

    await fixture.pool.query(
      `INSERT INTO "User"(id, name, email, "emailVerified", "createdAt", "updatedAt")
       VALUES($1, 'Cutover Owner', 'cutover@example.test', NOW(), NOW(), NOW())`,
      [userId],
    );
    await fixture.pool.query(
      `INSERT INTO "Organization"(id, name, slug, "ownerId", "createdAt", "updatedAt")
       VALUES($1, 'Cutover Org', 'cutover-org', $2, NOW(), NOW())`,
      [orgId, userId],
    );
    await fixture.pool.query(
      `INSERT INTO "OrganizationMember"(id, "orgId", "userId", role, "joinedAt", "updatedAt")
       VALUES('cutover-member', $1, $2, 'OWNER', NOW(), NOW())`,
      [orgId, userId],
    );
    await fixture.pool.query(
      `INSERT INTO "Session"(id, "sessionToken", "userId", "refreshToken", "idToken", expires, "identityCheckedAt", "providerRefreshedAt", "lastActivityAt")
       VALUES('cutover-session', $1, $2, 'unused', 'unused', NOW() + INTERVAL '1 day', NOW() + INTERVAL '1 day', NOW() + INTERVAL '1 day', NOW())`,
      [sha256(sessionSecret), userId],
    );

    const recordedCalls: Array<{ method: string; path: string; body: Record<string, unknown> }> = [];
    let xStatus: "connected" | "disconnected" = "connected";
    let bskyStatus: "connected" | "disconnected" | null = null;
    let ttStatus: "connected" | "disconnected" | null = null;
    let fbStatus: "connected" | "disconnected" | null = null;
    let fbDeleted = false;
    let publishFailNext = false;

    const mockXConnection = {
      id: "ch_conn_x_1",
      scope: { product: "growth", tenantId: orgId },
      platform: "x",
      appProvider: "x",
      mode: "managed",
      status: "connected",
      displayName: "Growth X Account",
      handle: "@growthx",
      externalAccountId: "ext_x_101",
      avatarUrl: null,
      scopes: ["tweet.read", "tweet.write", "media.write", "users.read", "offline.access"],
      grantedCapabilities: ["publish", "media_publish", "delete", "insights"],
      capabilities: ["publish", "media_publish", "delete", "insights"],
      missingCapabilities: [],
      metadata: { scope: "tweet.read tweet.write media.write users.read offline.access" },
      connectedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const mockBskyConnection = {
      id: "ch_conn_bsky_1",
      scope: { product: "growth", tenantId: orgId },
      platform: "bluesky",
      appProvider: "bluesky",
      mode: "managed",
      status: "connected",
      displayName: "Bluesky Handle",
      handle: "@growth.bsky.social",
      externalAccountId: "did:plc:cutover1",
      avatarUrl: null,
      scopes: [],
      grantedCapabilities: ["publish", "delete"],
      capabilities: ["publish", "delete"],
      missingCapabilities: [],
      metadata: { authMethod: "oauth" },
      connectedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const mockFbConnection = {
      id: "ch_conn_fb_1",
      scope: { product: "growth", tenantId: orgId },
      platform: "facebook",
      appProvider: "meta",
      mode: "managed",
      status: "connected",
      displayName: "Growth FB Page",
      handle: "growthfb",
      externalAccountId: "page_202",
      avatarUrl: null,
      scopes: ["pages_manage_posts", "pages_read_engagement", "read_insights"],
      grantedCapabilities: ["publish", "insights"],
      capabilities: ["publish", "insights"],
      missingCapabilities: [],
      metadata: { tasks: ["CREATE_CONTENT"], permissions: ["pages_manage_posts", "pages_read_engagement"] },
      connectedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const mockTiktokConnection = {
      id: "ch_conn_tt_1",
      scope: { product: "growth", tenantId: orgId },
      platform: "tiktok",
      appProvider: "tiktok",
      mode: "managed",
      status: "connected",
      displayName: "Growth TikTok",
      handle: "@growthtt",
      externalAccountId: "tt_303",
      avatarUrl: null,
      scopes: ["video.publish", "video.list"],
      grantedCapabilities: ["publish"],
      capabilities: ["publish"],
      missingCapabilities: [],
      metadata: {},
      connectedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    function currentRemoteConnections() {
      const list = [{ ...mockXConnection, status: xStatus }];
      if (bskyStatus) list.push({ ...mockBskyConnection, status: bskyStatus });
      if (ttStatus) list.push({ ...mockTiktokConnection, status: ttStatus });
      if (fbStatus) list.push({ ...mockFbConnection, status: fbStatus });
      return list;
    }

    const channelsServer = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const rawBody = Buffer.concat(chunks).toString("utf8");
      const authorityHeader = req.headers["x-kasitek-channels-authority"];
      assert.equal(typeof authorityHeader, "string", "Missing channels authority header");
      const pathWithQuery = req.url || "/";
      await verifyChannelsAuthority(authorityHeader, {
        secret: channelsSecret,
        product: "growth",
        method: req.method || "GET",
        path: pathWithQuery,
        body: rawBody,
      });

      const parsed = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
      const pathname = pathWithQuery.split("?")[0]!;
      recordedCalls.push({ method: req.method || "GET", path: pathWithQuery, body: parsed });

      res.setHeader("content-type", "application/json");
      if (req.method === "GET" && pathname === "/internal/connections") {
        res.end(JSON.stringify({ connections: currentRemoteConnections() }));
        return;
      }
      if (req.method === "GET" && pathname === `/internal/connections/${mockXConnection.id}`) {
        res.end(JSON.stringify({ ...mockXConnection, status: xStatus, displayName: "Refreshed Growth X" }));
        return;
      }
      if (req.method === "POST" && pathname === "/internal/oauth/start") {
        res.end(
          JSON.stringify({
            authorizeUrl: `https://x.com/i/oauth2/authorize?state=st_${parsed.provider}_1`,
            state: `st_${parsed.provider}_1`,
            provider: parsed.provider,
            mode: "managed",
            expiresAt: new Date(Date.now() + 600_000).toISOString(),
          }),
        );
        return;
      }
      if (req.method === "POST" && pathname === "/internal/oauth/callback") {
        if (parsed.provider === "bluesky") {
          bskyStatus = "connected";
          res.end(
            JSON.stringify({
              scope: { product: "growth", tenantId: orgId },
              actorId: userId,
              connections: [mockBskyConnection],
              returnUrl: "https://app.example.test/connections",
            }),
          );
          return;
        }
        xStatus = "connected";
        res.end(
          JSON.stringify({
            scope: { product: "growth", tenantId: orgId },
            actorId: userId,
            connections: [mockXConnection],
            returnUrl: "https://app.example.test/connections",
          }),
        );
        return;
      }
      if (req.method === "POST" && pathname === `/internal/connections/${mockXConnection.id}/disconnect`) {
        xStatus = "disconnected";
        res.end(JSON.stringify({ ...mockXConnection, status: "disconnected" }));
        return;
      }
      if (req.method === "POST" && pathname === `/internal/connections/${mockBskyConnection.id}/disconnect`) {
        bskyStatus = "disconnected";
        res.end(JSON.stringify({ ...mockBskyConnection, status: "disconnected" }));
        return;
      }
      if (req.method === "POST" && pathname === `/internal/connections/${mockTiktokConnection.id}/disconnect`) {
        ttStatus = "disconnected";
        res.end(JSON.stringify({ ...mockTiktokConnection, status: "disconnected" }));
        return;
      }
      if (req.method === "POST" && pathname === `/internal/connections/${mockFbConnection.id}/disconnect`) {
        fbStatus = "disconnected";
        res.end(JSON.stringify({ ...mockFbConnection, status: "disconnected" }));
        return;
      }
      if (req.method === "GET" && pathname === `/internal/connections/${mockTiktokConnection.id}/tiktok-creator-info`) {
        res.end(
          JSON.stringify({
            creatorNickname: "Growth Creator",
            creatorUsername: "@growthtt",
            privacyLevelOptions: ["PUBLIC_TO_EVERYONE", "SELF_ONLY"],
            commentDisabled: false,
            duetDisabled: false,
            stitchDisabled: false,
            maxVideoPostDurationSec: 180,
          }),
        );
        return;
      }
      if (req.method === "POST" && pathname === "/internal/publish/targets") {
        if (publishFailNext) {
          publishFailNext = false;
          res.end(
            JSON.stringify({
              jobId: "ch_job_fail_1",
              status: "failed",
              platform: parsed.platform,
              errorCode: "rate_limited",
              errorMessage: "Provider rate limited test",
              attempts: 1,
            }),
          );
          return;
        }
        if (parsed.platform === "facebook") {
          res.end(
            JSON.stringify({
              jobId: "ch_job_fb_1",
              status: "processing",
              platform: "facebook",
              externalPostId: null,
              attempts: 1,
            }),
          );
          return;
        }
        res.end(
          JSON.stringify({
            jobId: "ch_job_x_1",
            status: "published",
            platform: parsed.platform,
            externalPostId: "x_ext_999",
            externalUrl: "https://x.com/growthx/status/x_ext_999",
            publishedAt: new Date().toISOString(),
            attempts: 1,
          }),
        );
        return;
      }
      if (req.method === "POST" && pathname === "/internal/publish/jobs/ch_job_fb_1/action") {
        res.end(
          JSON.stringify({
            jobId: "ch_job_fb_1",
            status: "canceled",
            platform: "facebook",
            attempts: 1,
          }),
        );
        return;
      }
      if (req.method === "POST" && pathname === "/internal/published/update") {
        res.end(
          JSON.stringify({
            externalPostId: "page_202_fb_post_1",
            externalUrl: "https://facebook.com/page_202_fb_post_1",
          }),
        );
        return;
      }
      if (req.method === "POST" && pathname === "/internal/published/delete") {
        fbDeleted = true;
        res.end(JSON.stringify({ deleted: true }));
        return;
      }
      if (req.method === "POST" && pathname === "/internal/insights/sync") {
        res.end(
          JSON.stringify({
            results: [
              {
                externalPostId: "x_ext_999",
                platform: "x",
                syncStatus: "ok",
                metrics: [
                  { metricKey: "impressions", value: 1200, availability: "available" },
                  { metricKey: "likes", value: 45, availability: "available" },
                  { metricKey: "comments", value: 6, availability: "available" },
                ],
              },
            ],
          }),
        );
        return;
      }

      res.statusCode = 404;
      res.end(JSON.stringify({ code: "not_found", message: `Unhandled ${req.method} ${pathname}` }));
    });

    await new Promise<void>((resolve) => channelsServer.listen(0, "127.0.0.1", resolve));
    const addr = channelsServer.address();
    assert.ok(addr && typeof addr !== "string");
    const channelsUrl = `http://127.0.0.1:${addr.port}`;

    const config = readConfig({
      DATABASE_URL: dbUrl!,
      ENVIRONMENT: "test",
      LOG_LEVEL: "silent",
      KASITEK_CORE_PUBLIC_URL: "https://api.example.test",
      FRONTEND_URL: "https://app.example.test",
      SOCIAL_TOKEN_ENCRYPTION_KEY: "cutover-test-social-encryption-key",
      CHANNELS_SERVICE_URL: channelsUrl,
      CHANNELS_SERVICE_SECRET: channelsSecret,
      CHANNELS_WEBHOOK_SECRET: webhookSecret,
    });

    const app = await buildApp({ pool: fixture.pool, config }, [
      registerConnectionRoutes,
      registerSocialRoutes,
      registerGrowthChannelWebhookRoutes,
    ]);

    const authHeaders = {
      cookie: `kasitek_session=${sessionSecret}; kasitek_active_org=${orgId}`,
      origin: "https://app.example.test",
    };

    try {
      // 1. OAuth start & complete delegates to services/channels and syncs DB projection with NULL tokens.
      const oauthStart = await app.inject({
        url: "/api/social/oauth/x/start",
        headers: authHeaders,
      });
      assert.equal(oauthStart.statusCode, 302, oauthStart.body);
      assert.equal(oauthStart.headers.location, "https://x.com/i/oauth2/authorize?state=st_x_1");

      const stateCookie = oauthStart.cookies.find((c) => c.name === "kasitek_social_x_state");
      assert.ok(stateCookie);

      const oauthComplete = await app.inject({
        url: `/api/social/oauth/x/complete?code=oauth_code_1&state=${encodeURIComponent(stateCookie.value)}`,
        headers: { cookie: `${authHeaders.cookie}; kasitek_social_x_state=${stateCookie.value}` },
      });
      assert.equal(oauthComplete.statusCode, 302, oauthComplete.body);
      assert.equal(oauthComplete.headers.location, "https://app.example.test/connections?connected=x");

      const xChannel = (
        await fixture.pool.query<{
          id: string;
          accessToken: string | null;
          refreshToken: string | null;
          metadata: Record<string, unknown>;
        }>(
          `SELECT id, "accessToken", "refreshToken", metadata
             FROM "SocialChannelConnection"
            WHERE "orgId" = $1 AND platform = 'X'`,
          [orgId],
        )
      ).rows[0];
      assert.ok(xChannel);
      assert.equal(xChannel.accessToken, null, "Growth projection must not store accessToken");
      assert.equal(xChannel.refreshToken, null, "Growth projection must not store refreshToken");
      assert.equal(xChannel.metadata.managedByChannelsService, true);

      // 2. GET /api/connections, GET /api/social/channels, POST /api/social/channels/:id/identity.
      const connRes = await app.inject({ url: "/api/connections", headers: authHeaders });
      assert.equal(connRes.statusCode, 200, connRes.body);
      assert.ok(connRes.json().connections.some((c: { provider: string }) => c.provider === "X"));

      const identityRes = await app.inject({
        method: "POST",
        url: `/api/social/channels/${mockXConnection.id}/identity`,
        headers: authHeaders,
      });
      assert.equal(identityRes.statusCode, 200, identityRes.body);
      assert.equal(identityRes.json().channel.displayName, "Refreshed Growth X");

      // 3. Seed media asset & publish X post -> verifies public HMAC media URL + callbackUrl forwarded.
      const assetId = `asset_${randomUUID().slice(0, 8)}`;
      await fixture.pool.query(
        `INSERT INTO "ContentMediaAsset"(id, "orgId", "uploadedById", kind, "mimeType", "fileName", "byteSize", "processingStatus", "scanStatus", "storageKey", "createdAt", "updatedAt")
         VALUES($1, $2, $3, 'IMAGE', 'image/png', 'cutover.png', 68, 'READY', 'CLEAN', 'cutover/cutover.png', NOW(), NOW())`,
        [assetId, orgId, userId],
      );

      const createXPost = await app.inject({
        method: "POST",
        url: "/api/social/posts",
        headers: authHeaders,
        payload: {
          title: "X Cutover Post",
          content: "Publishing via services/channels",
          channels: ["X"],
          channelSelections: { X: mockXConnection.id },
          media: [{ assetId, altText: "Cutover image" }],
        },
      });
      assert.equal(createXPost.statusCode, 201, createXPost.body);
      const xPostId = createXPost.json().post.id as string;

      // Failure case leaves job FAILED (not UNKNOWN) so it remains retryable.
      publishFailNext = true;
      const failedPublish = await app.inject({
        method: "POST",
        url: `/api/social/posts/${xPostId}/publish`,
        headers: authHeaders,
        payload: { platform: "X" },
      });
      assert.equal(failedPublish.statusCode, 422, failedPublish.body);
      const afterFail = (
        await fixture.pool.query<{ status: string; metadata: Record<string, unknown> }>(
          `SELECT status::text AS status, metadata FROM "SocialPublishJob" WHERE "postId" = $1`,
          [xPostId],
        )
      ).rows[0]!;
      assert.equal(afterFail.status, "FAILED");
      assert.notEqual(afterFail.metadata?._kasitek_outcome, "UNKNOWN");

      // Retry / publish succeeds and forwards public signed media URL + channels webhook URL.
      const publishX = await app.inject({
        method: "POST",
        url: `/api/social/posts/${xPostId}/publish`,
        headers: authHeaders,
        payload: { platform: "X" },
      });
      assert.equal(publishX.statusCode, 200, publishX.body);
      assert.equal(publishX.json().result.status, "PUBLISHED");
      assert.equal(publishX.json().result.externalPostId, "x_ext_999");

      const publishCall = [...recordedCalls]
        .reverse()
        .find((c) => c.path === "/internal/publish/targets");
      assert.ok(publishCall);
      assert.equal(publishCall.body.callbackUrl, "https://api.example.test/api/webhooks/channels");
      const sentMedia = publishCall.body.media as Array<{ url: string; altText: string | null }>;
      assert.equal(sentMedia.length, 1);
      assert.match(sentMedia[0]!.url, /^https:\/\/api\.example\.test\/api\/social\/media\/.*\/public\?/);

      // 4. Insights sync delegates to services/channels and persists observations.
      const syncInsightsRes = await app.inject({
        method: "POST",
        url: `/api/social/posts/${xPostId}/insights/refresh`,
        headers: authHeaders,
      });
      assert.equal(syncInsightsRes.statusCode, 200, syncInsightsRes.body);
      const insightMetrics = syncInsightsRes.json().platforms[0].metrics as Array<{
        metricKey: string;
        value: number | null;
      }>;
      assert.equal(insightMetrics.find((m) => m.metricKey === "impressions")?.value, 1200);
      assert.equal(insightMetrics.find((m) => m.metricKey === "likes")?.value, 45);

      // 5. Disconnect X via PATCH /api/connections/:id/status (respects limit.connected_channels = 1).
      const xExtConnId = (
        await fixture.pool.query<{ id: string }>(
          `SELECT id FROM "ExternalConnection" WHERE "orgId" = $1 AND "sourceType" = 'SOCIAL' AND "sourceId" = $2`,
          [orgId, mockXConnection.id],
        )
      ).rows[0]!.id;
      const disconnectRes = await app.inject({
        method: "PATCH",
        url: `/api/connections/${xExtConnId}/status`,
        headers: authHeaders,
        payload: { status: "DISCONNECTED" },
      });
      assert.equal(disconnectRes.statusCode, 200, disconnectRes.body);
      assert.equal(xStatus, "disconnected");

      // 6. Bluesky sessionless callback resolves scope/actor from channels completion and syncs projection.
      const bskyCallback = await app.inject({
        url: "/api/social/oauth/bluesky/callback?code=bsky_c&state=st_bsky&iss=https%3A%2F%2Fbsky.social",
      });
      assert.equal(bskyCallback.statusCode, 302, bskyCallback.body);
      const bskyRow = (
        await fixture.pool.query<{ id: string; accessToken: string | null }>(
          `SELECT id, "accessToken" FROM "SocialChannelConnection" WHERE "orgId" = $1 AND platform = 'BLUESKY'`,
          [orgId],
        )
      ).rows[0];
      assert.ok(bskyRow);
      assert.equal(bskyRow.accessToken, null);
      assert.equal(
        (
          await app.inject({
            method: "DELETE",
            url: `/api/social/channels/${mockBskyConnection.id}`,
            headers: authHeaders,
          })
        ).statusCode,
        200,
      );

      // 7. TikTok sync + creator info delegates to services/channels.
      ttStatus = "connected";
      const socialChannelsTt = await app.inject({ url: "/api/social/channels", headers: authHeaders });
      assert.equal(socialChannelsTt.statusCode, 200, socialChannelsTt.body);
      assert.ok(socialChannelsTt.json().channels.some((c: { id: string }) => c.id === "ch_conn_tt_1"));

      const creatorRes = await app.inject({
        url: `/api/social/channels/${mockTiktokConnection.id}/tiktok-creator-info`,
        headers: authHeaders,
      });
      assert.equal(creatorRes.statusCode, 200, creatorRes.body);
      assert.equal(creatorRes.json().creator.creatorNickname, "Growth Creator");

      assert.equal(
        (
          await app.inject({
            method: "DELETE",
            url: `/api/social/channels/${mockTiktokConnection.id}`,
            headers: authHeaders,
          })
        ).statusCode,
        200,
      );

      // 8. Async Facebook publish + signed /api/webhooks/channels completion + update-published + delete.
      fbStatus = "connected";
      const socialChannelsFb = await app.inject({ url: "/api/social/channels", headers: authHeaders });
      assert.equal(socialChannelsFb.statusCode, 200, socialChannelsFb.body);

      const createFbPost = await app.inject({
        method: "POST",
        url: "/api/social/posts",
        headers: authHeaders,
        payload: {
          title: "FB Async Post",
          content: "Initial FB content",
          channels: ["FACEBOOK"],
          channelSelections: { FACEBOOK: mockFbConnection.id },
        },
      });
      assert.equal(createFbPost.statusCode, 201, createFbPost.body);
      const fbPostId = createFbPost.json().post.id as string;

      const publishFb = await app.inject({
        method: "POST",
        url: `/api/social/posts/${fbPostId}/publish`,
        headers: authHeaders,
        payload: { platform: "FACEBOOK" },
      });
      assert.equal(publishFb.statusCode, 200, publishFb.body);
      assert.equal(publishFb.json().result.status, "PROCESSING");

      // Reject unsigned webhook delivery.
      const unsignedWebhook = await app.inject({
        method: "POST",
        url: "/api/webhooks/channels",
        headers: { "content-type": "application/json" },
        payload: JSON.stringify({ eventId: "evt_bad", eventType: "publish.completed", tenantId: orgId, product: "growth", payload: {} }),
      });
      assert.equal(unsignedWebhook.statusCode, 401);

      // Valid signed webhook completes job + post and records meter usage.
      const signedWebhook = serializeSignedWebhookDelivery(
        {
          eventId: "evt_fb_complete_1",
          provider: "meta",
          eventType: "publish.completed",
          receivedAt: new Date().toISOString(),
          payload: {
            jobId: "ch_job_fb_1",
            status: "published",
            platform: "facebook",
            externalSourceType: "social_post",
            externalSourceId: fbPostId,
            externalPostId: "page_202_fb_post_1",
            externalUrl: "https://facebook.com/page_202_fb_post_1",
            publishedAt: new Date().toISOString(),
          },
        },
        webhookSecret,
      );
      const webhookRes = await app.inject({
        method: "POST",
        url: "/api/webhooks/channels",
        headers: {
          "content-type": "application/json",
          "x-kasitek-channels-signature": signedWebhook.signature,
        },
        payload: signedWebhook.body,
      });
      assert.equal(webhookRes.statusCode, 200, webhookRes.body);

      const fbPostAfterWebhook = await app.inject({
        url: `/api/social/posts/${fbPostId}`,
        headers: authHeaders,
      });
      assert.equal(fbPostAfterWebhook.json().post.status, "PUBLISHED");
      const fbUpdatedAt = fbPostAfterWebhook.json().post.updatedAt as string;

      // Update published Facebook post delegates to services/channels without local accessToken.
      const updateFbRes = await app.inject({
        method: "POST",
        url: `/api/social/posts/${fbPostId}/update-published`,
        headers: {
          ...authHeaders,
          "idempotency-key": "cutover-fb-edit-1",
        },
        payload: {
          content: "Updated FB content via channels",
          expectedUpdatedAt: fbUpdatedAt,
        },
      });
      assert.equal(updateFbRes.statusCode, 200, updateFbRes.body);
      assert.equal(updateFbRes.json().post.content, "Updated FB content via channels");

      // Delete post with deleteFromPlatforms=true delegates to services/channels.
      const deleteFbPost = await app.inject({
        method: "DELETE",
        url: `/api/social/posts/${fbPostId}`,
        headers: {
          ...authHeaders,
          "content-type": "application/json",
        },
        payload: JSON.stringify({ deleteFromPlatforms: true }),
      });
      assert.equal(deleteFbPost.statusCode, 200, deleteFbPost.body);
      assert.equal(fbDeleted, true);

      const deleteChannelRes = await app.inject({
        method: "DELETE",
        url: `/api/social/channels/${mockFbConnection.id}`,
        headers: authHeaders,
      });
      assert.equal(deleteChannelRes.statusCode, 200, deleteChannelRes.body);
      assert.equal(fbStatus, "disconnected");
    } finally {
      await app.close();
      await new Promise<void>((resolve) => channelsServer.close(() => resolve()));
      await fixture.close();
    }
  },
);
