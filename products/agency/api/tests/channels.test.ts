import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import pg from "pg";
import {
  serializeSignedWebhookDelivery,
  verifyChannelsAuthority,
} from "@kasitek-labs/server-support/channels-authority";
import { buildApp } from "../src/app.js";
import { readConfig } from "../src/config.js";
import { installPgTimestampParsers } from "../src/db.js";
import { runMigrations } from "../src/migrate.js";
import { hashPassword, registerAuthRoutes } from "../src/controllers/auth.js";
import { registerSessionRoutes } from "../src/controllers/session.js";
import { registerWorkspaceEngagementRoutes } from "../src/controllers/workspace-engagement.js";
import { registerAgencyChannelRoutes } from "../src/controllers/agency-channels.js";
import { registerAgencyEngagementRoutes } from "../src/controllers/agency-engagement.js";
import { hashAgencyToken, newAgencyToken } from "../src/agency-session.js";

const dbUrl = process.env.TENANT_TEST_DATABASE_URL;
const channelsSecret = "agency-channels-test-secret-0123456789abcdef";
const webhookSecret = "agency-webhook-test-secret-0123456789abcdef";

test(
  "Agency channels integration covers BYOA apps, OAuth with appTenantId, preflight, publish, webhooks, and insights",
  { skip: !dbUrl },
  async () => {
    installPgTimestampParsers();
    const admin = new pg.Pool({ connectionString: dbUrl });
    const schema = `tenant_channels_${randomUUID().replaceAll("-", "")}`;
    await admin.query(`CREATE SCHEMA "${schema}"`);
    const pool = new pg.Pool({
      connectionString: dbUrl,
      options: `-c search_path=${schema} -c timezone=UTC`,
    });

    const recordedCalls: Array<{ method: string; path: string; body: unknown }> = [];
    const providerApps = new Map<string, Record<string, unknown>>();
    const mockConnection = {
      id: "conn_x_1",
      scope: { product: "agency", tenantId: "tenant-ch" },
      platform: "x",
      appProvider: "x",
      mode: "byoa",
      status: "connected",
      displayName: "Client X",
      handle: "@clientx",
      externalAccountId: "ext_x_1",
      avatarUrl: null,
      scopes: ["tweet.read", "tweet.write", "users.read", "offline.access"],
      grantedCapabilities: ["publish", "insights"],
      capabilities: ["publish", "insights"],
      missingCapabilities: [],
      metadata: { appTenantId: "agency:agency-1" },
      connectedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const server = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const rawBody = Buffer.concat(chunks).toString("utf8");
      const authorityHeader = req.headers["x-kasitek-channels-authority"];
      assert.equal(typeof authorityHeader, "string");
      const pathWithQuery = req.url || "/";
      await verifyChannelsAuthority(authorityHeader, {
        secret: channelsSecret,
        product: "agency",
        method: req.method || "GET",
        path: pathWithQuery,
        body: rawBody,
      });

      const parsed = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
      const pathname = pathWithQuery.split("?")[0]!;
      recordedCalls.push({ method: req.method || "GET", path: pathWithQuery, body: parsed });

      res.setHeader("content-type", "application/json");
      if (req.method === "GET" && pathname === "/internal/provider-apps") {
        res.end(JSON.stringify({ providerApps: [...providerApps.values()] }));
        return;
      }
      if (req.method === "PUT" && pathname === "/internal/provider-apps") {
        const appRecord = {
          id: `app_${parsed.provider}`,
          scope: parsed.scope,
          provider: parsed.provider,
          clientId: parsed.clientId,
          hasSecret: true,
          callbackUrl: parsed.callbackUrl ?? null,
          enabled: parsed.enabled ?? true,
          metadata: parsed.metadata ?? null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        providerApps.set(String(parsed.provider), appRecord);
        res.end(JSON.stringify(appRecord));
        return;
      }
      if (req.method === "DELETE" && pathname.startsWith("/internal/provider-apps/")) {
        const provider = pathname.split("/").pop()!;
        const deleted = providerApps.delete(provider);
        res.end(JSON.stringify({ deleted }));
        return;
      }
      if (req.method === "GET" && pathname === "/internal/connections") {
        res.end(JSON.stringify({ connections: [mockConnection] }));
        return;
      }
      if (req.method === "POST" && pathname === "/internal/oauth/start") {
        res.end(
          JSON.stringify({
            authorizeUrl: "https://x.com/i/oauth2/authorize?state=st_1",
            state: "st_1",
            provider: parsed.provider,
            mode: "byoa",
            expiresAt: new Date(Date.now() + 600_000).toISOString(),
          }),
        );
        return;
      }
      if (req.method === "POST" && pathname === "/internal/oauth/callback") {
        res.end(
          JSON.stringify({
            connections: [mockConnection],
            returnUrl: "/b/tenant-ch/settings",
          }),
        );
        return;
      }
      if (req.method === "POST" && pathname === "/internal/connections/conn_x_1/linkedin-page") {
        res.end(JSON.stringify({ ...mockConnection, metadata: { organizationId: parsed.organizationId } }));
        return;
      }
      if (req.method === "POST" && pathname === "/internal/connections/conn_x_1/disconnect") {
        res.end(JSON.stringify({ ...mockConnection, status: "disconnected" }));
        return;
      }
      if (req.method === "POST" && pathname === "/internal/publish/preflight") {
        res.end(
          JSON.stringify({
            itemId: parsed.externalSourceId,
            status: "READY",
            snapshotHash: "snap_1",
            mediaCount: 1,
            targets: [
              {
                platform: "x",
                accountName: "Client X",
                handle: "@clientx",
                state: "READY",
                status: "READY",
                reasonCode: null,
                message: null,
              },
            ],
          }),
        );
        return;
      }
      if (req.method === "POST" && pathname === "/internal/publish/batches") {
        res.end(
          JSON.stringify({
            batchId: parsed.batchId,
            status: "QUEUED",
            jobs: [
              {
                jobId: "pjob_1",
                batchId: parsed.batchId,
                platform: "x",
                connectionId: "conn_x_1",
                status: "queued",
                scheduledFor: null,
              },
            ],
          }),
        );
        return;
      }
      if (req.method === "POST" && pathname === "/internal/publish/jobs/pjob_1/action") {
        res.end(
          JSON.stringify({
            jobId: "pjob_1",
            batchId: "pbat_1",
            platform: "x",
            connectionId: "conn_x_1",
            status: "published",
            externalPostId: "post_x_1",
            externalUrl: "https://x.com/i/web/status/post_x_1",
            publishedAt: new Date().toISOString(),
          }),
        );
        return;
      }
      if (req.method === "POST" && pathname === "/internal/insights/sync") {
        res.end(
          JSON.stringify({
            results: [
              {
                platform: "x",
                externalPostId: "post_x_1",
                syncStatus: "OK",
                observedAt: new Date().toISOString(),
                metrics: {
                  impressions: 420,
                  likes: 18,
                  comments: 4,
                  shares: 6,
                  clicks: 12,
                },
              },
            ],
          }),
        );
        return;
      }
      if (req.method === "GET" && pathname === "/internal/insights") {
        res.end(
          JSON.stringify({
            externalSourceId: "deliv-1",
            totalImpressions: 420,
            totalEngagements: 28,
            platforms: [
              {
                platform: "x",
                externalPostId: "post_x_1",
                syncStatus: "OK",
                observedAt: new Date().toISOString(),
                metrics: { impressions: 420, likes: 18, comments: 4, shares: 6, clicks: 12 },
              },
            ],
          }),
        );
        return;
      }

      res.statusCode = 404;
      res.end(JSON.stringify({ error: `Unhandled route: ${pathname}` }));
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const channelsUrl = `http://127.0.0.1:${address.port}`;

    const config = readConfig({
      TENANT_DATABASE_URL: dbUrl,
      TENANT_PLATFORM_BASE_DOMAIN: "business.example",
      TENANT_AGENCY_BASE_DOMAIN: "agencies.example",
      TENANT_APP_BASE_URL: "http://127.0.0.1:3010",
      TENANT_SESSION_COOKIE_SECURE: "false",
      CHANNELS_SERVICE_URL: channelsUrl,
      CHANNELS_SERVICE_SECRET: channelsSecret,
      CHANNELS_WEBHOOK_SECRET: webhookSecret,
    });

    const app = await buildApp({ pool, config }, [
      registerAuthRoutes,
      registerSessionRoutes,
      registerWorkspaceEngagementRoutes,
      registerAgencyChannelRoutes,
      registerAgencyEngagementRoutes,
    ]);

    try {
      await runMigrations(pool);
      const password = "channels fixture password";
      const passwordHash = await hashPassword(password);

      await pool.query(
        `INSERT INTO agencies(id,name,slug,status) VALUES('agency-1','Northstar Agency','northstar','active')`,
      );
      await pool.query(
        `INSERT INTO agency_identities(id,agency_id,email,password_hash,display_name,role,status)
         VALUES('ident-1','agency-1','founder@northstar.test',$1,'Founder','owner','active')`,
        [passwordHash],
      );
      const agencyToken = newAgencyToken();
      await pool.query(
        `INSERT INTO agency_sessions(id,agency_id,identity_id,token_hash,auth_method,expires_at,last_used_at,created_at,updated_at)
         VALUES('asess-1','agency-1','ident-1',$1,'password',NOW() + INTERVAL '7 days',NOW(),NOW(),NOW())`,
        [hashAgencyToken(agencyToken)],
      );
      const agencyCookie = `${config.agency_session_cookie_name}=${agencyToken}`;
      const agencyHost = "northstar.agencies.example";

      await pool.query(
        `INSERT INTO workspaces(id,slug,display_name) VALUES('tenant-ch','tenant-ch','Tenant CH')`,
      );
      await pool.query(
        `INSERT INTO agency_businesses(agency_id,workspace_id,created_by_identity_id)
         VALUES('agency-1','tenant-ch','ident-1')`,
      );
      await pool.query(
        `INSERT INTO tenant_users(id,workspace_id,email,password_hash,name,status,agency_identity_id)
         VALUES('staff-ch','tenant-ch','editor@tenant-ch.test',$1,'Editor','active',NULL)`,
        [passwordHash],
      );
      await pool.query(
        `INSERT INTO tenant_user_roles(tenant_user_id,role) VALUES('staff-ch','owner')`,
      );

      // 1. Partner BYOA provider app CRUD
      const upsertApp = await app.inject({
        method: "PUT",
        url: "/api/agency/channels/apps",
        headers: {
          host: agencyHost,
          origin: `http://${agencyHost}`,
          cookie: agencyCookie,
        },
        payload: {
          provider: "x",
          clientId: "x-client-id",
          clientSecret: "x-client-secret",
          enabled: true,
        },
      });
      assert.equal(upsertApp.statusCode, 200, upsertApp.body);
      assert.equal(upsertApp.json().providerApp.provider, "x");
      assert.equal(upsertApp.json().providerApp.scope.tenantId, "agency:agency-1");

      const listApps = await app.inject({
        method: "GET",
        url: "/api/agency/channels/apps",
        headers: { host: agencyHost, cookie: agencyCookie },
      });
      assert.equal(listApps.statusCode, 200);
      assert.equal(listApps.json().configured, true);
      assert.equal(listApps.json().providerApps.length, 1);

      // 2. Workspace login + OAuth start with partner appTenantId fallback + callback
      const tenantHost = "tenant-ch.business.example";
      const login = await app.inject({
        method: "POST",
        url: "/api/auth/session/login",
        headers: { host: tenantHost, origin: `http://${tenantHost}` },
        payload: { email: "editor@tenant-ch.test", password },
      });
      assert.equal(login.statusCode, 200);
      const wsCookie = login.cookies.find((c) => c.name === config.session_cookie_name)!;
      const cookie = `${wsCookie.name}=${wsCookie.value}`;

      const oauthStart = await app.inject({
        method: "POST",
        url: "/api/workspace/channels/oauth/start",
        headers: { host: tenantHost, cookie },
        payload: { provider: "x", returnUrl: "/b/tenant-ch/settings" },
      });
      assert.equal(oauthStart.statusCode, 200, oauthStart.body);
      assert.equal(oauthStart.json().mode, "byoa");
      const startCall = recordedCalls.find((c) => c.path === "/internal/oauth/start");
      assert.equal((startCall?.body as Record<string, unknown>)?.appTenantId, "agency:agency-1");

      const oauthCb = await app.inject({
        method: "GET",
        url: "/api/workspace/channels/oauth/x/callback?state=st_1&code=code_1",
        headers: { host: tenantHost },
      });
      assert.equal(oauthCb.statusCode, 302);
      assert.equal(
        oauthCb.headers.location,
        "/b/tenant-ch/settings?channelConnected=1&provider=x",
      );

      // 3. Create asset & deliverable, verify signed asset URL + preflight + publish + webhook + insights
      await pool.query(
        `INSERT INTO workspace_campaigns(id,workspace_id,name,status,created_at,updated_at)
         VALUES('campaign-1','tenant-ch','Launch','active',NOW(),NOW())`,
      );
      await pool.query(
        `INSERT INTO workspace_assets(id,workspace_id,kind,filename,display_name,content_type,byte_size,bytes,created_at)
         VALUES('asset-1','tenant-ch','image','hero.png','Hero Image','image/png',4,$1,NOW())`,
        [Buffer.from([1, 2, 3, 4])],
      );
      await pool.query(
        `INSERT INTO workspace_deliverables(id,workspace_id,campaign_id,title,type,channel,status,content,metadata,created_by_tenant_user_id,updated_by_tenant_user_id,created_at,updated_at)
         VALUES('deliv-1','tenant-ch','campaign-1','Launch announcement','social_post','x','approved',$1::jsonb,'{}'::jsonb,'staff-ch','staff-ch',NOW(),NOW())`,
        [
          JSON.stringify({
            body: "Hello from Agency ContentStudio!",
            channels: ["x"],
          }),
        ],
      );
      await pool.query(
        `INSERT INTO workspace_deliverable_assets(deliverable_id,asset_id,position,alt_text,created_at)
         VALUES('deliv-1','asset-1',0,'Hero alt text',NOW())`,
      );

      const repurpose = await app.inject({
        method: "POST",
        url: "/api/workspace/deliverables/deliv-1/repurpose",
        headers: { host: tenantHost, cookie },
        payload: { targets: [{ type: "email" }, { type: "blog_post" }] },
      });
      assert.equal(repurpose.statusCode, 201, repurpose.body);
      assert.equal(repurpose.json().deliverables.length, 2);
      assert.equal(repurpose.json().deliverables[0].content.type, "email");
      assert.equal(repurpose.json().deliverables[1].content.type, "blog_post");
      assert.equal(
        repurpose.json().deliverables[0].contentGroupId,
        repurpose.json().deliverables[1].contentGroupId,
      );

      await pool.query(
        `INSERT INTO workspace_deliverables(id,workspace_id,title,type,status,content,metadata,created_by_tenant_user_id,updated_by_tenant_user_id,created_at,updated_at)
         VALUES
           ('deliv-email','tenant-ch','Newsletter','email','approved',$1::jsonb,'{}'::jsonb,'staff-ch','staff-ch',NOW(),NOW()),
           ('deliv-blog','tenant-ch','Blog','blog_post','approved',$2::jsonb,'{}'::jsonb,'staff-ch','staff-ch',NOW(),NOW()),
           ('deliv-ad','tenant-ch','Ad','ad_creative','approved',$3::jsonb,'{}'::jsonb,'staff-ch','staff-ch',NOW(),NOW())`,
        [
          JSON.stringify({ type: "email", subject: "Hello", bodyMarkdown: "Email body" }),
          JSON.stringify({ type: "blog_post", headline: "Blog", bodyMarkdown: "Blog body" }),
          JSON.stringify({ type: "ad_creative", primaryText: "Ad body", headline: "Ad" }),
        ],
      );
      for (const [id, kind, marker] of [
        ["deliv-email", "email", "<p>Email body</p>"],
        ["deliv-blog", "blog", "Blog body"],
        ["deliv-ad", "ad", "paused_draft"],
      ] as const) {
        const delivery = await app.inject({
          method: "POST",
          url: `/api/workspace/deliverables/${id}/deliver`,
          headers: { host: tenantHost, cookie },
          payload: { kind },
        });
        assert.equal(delivery.statusCode, 200, delivery.body);
        const serialized = JSON.stringify(delivery.json().delivery);
        assert.ok(serialized.includes(marker), serialized);
      }

      await pool.query(
        `INSERT INTO workspace_deliverables(id,workspace_id,title,type,status,publish_at,content,metadata,created_by_tenant_user_id,updated_by_tenant_user_id,created_at,updated_at)
         VALUES
           ('deliv-approval','tenant-ch','Needs review','social_post','client_review',NOW() + INTERVAL '1 day','{}'::jsonb,'{}'::jsonb,'staff-ch','staff-ch',NOW(),NOW()),
           ('deliv-scheduled','tenant-ch','Scheduled post','social_post','scheduled',NOW() + INTERVAL '2 days','{}'::jsonb,'{}'::jsonb,'staff-ch','staff-ch',NOW(),NOW())`,
      );
      const agencyContent = await app.inject({
        method: "GET",
        url: "/api/agency/content",
        headers: { host: agencyHost, cookie: agencyCookie },
      });
      assert.equal(agencyContent.statusCode, 200, agencyContent.body);
      assert.equal(agencyContent.json().approvals.length, 1);
      assert.equal(agencyContent.json().scheduled.length, 1);

      const preflight = await app.inject({
        method: "POST",
        url: "/api/workspace/deliverables/deliv-1/preflight",
        headers: { host: tenantHost, cookie },
        payload: {},
      });
      assert.equal(preflight.statusCode, 200, preflight.body);
      assert.equal(preflight.json().preflight.status, "READY");

      const preflightCall = recordedCalls.find((c) => c.path === "/internal/publish/preflight");
      const targetMediaUrl = String(
        (((preflightCall?.body as Record<string, unknown>)?.targets as Array<Record<string, unknown>>)?.[0]
          ?.media as Array<Record<string, unknown>>)?.[0]?.url,
      );
      const parsedMediaUrl = new URL(targetMediaUrl);
      const publicAsset = await app.inject({
        method: "GET",
        url: `${parsedMediaUrl.pathname}${parsedMediaUrl.search}`,
      });
      assert.equal(publicAsset.statusCode, 200);
      assert.deepEqual(publicAsset.rawPayload, Buffer.from([1, 2, 3, 4]));

      const badAsset = await app.inject({
        method: "GET",
        url: `${parsedMediaUrl.pathname}?expires=9999999999&signature=${"0".repeat(64)}`,
      });
      assert.equal(badAsset.statusCode, 403);

      const publish = await app.inject({
        method: "POST",
        url: "/api/workspace/deliverables/deliv-1/publish",
        headers: { host: tenantHost, cookie },
        payload: { executeImmediate: false },
      });
      assert.equal(publish.statusCode, 200, publish.body);
      assert.equal(publish.json().deliverable.status, "processing");
      assert.equal(publish.json().batch.jobs[0].jobId, "pjob_1");

      // 4. Signed webhook updates deliverable to published
      const delivery = {
        eventId: "wevt_1",
        provider: "x" as const,
        eventType: "publish.published",
        receivedAt: new Date().toISOString(),
        payload: {
          jobId: "pjob_1",
          batchId: publish.json().batch.batchId,
          externalSourceId: "deliv-1",
          externalSourceType: "deliverable",
          platform: "x",
          connectionId: "conn_x_1",
          status: "published",
          externalPostId: "post_x_1",
          externalUrl: "https://x.com/i/web/status/post_x_1",
          publishedAt: new Date().toISOString(),
        },
      };
      const signedWebhook = serializeSignedWebhookDelivery(delivery, webhookSecret);
      const badSigWebhook = await app.inject({
        method: "POST",
        url: "/api/webhooks/channels",
        headers: {
          "content-type": "application/json",
          "x-kasitek-channels-signature": "t=1,v1=" + "0".repeat(64),
        },
        payload: signedWebhook.body,
      });
      assert.equal(badSigWebhook.statusCode, 401);

      const goodWebhook = await app.inject({
        method: "POST",
        url: "/api/webhooks/channels",
        headers: {
          "content-type": "application/json",
          "x-kasitek-channels-signature": signedWebhook.signature,
        },
        payload: signedWebhook.body,
      });
      assert.equal(goodWebhook.statusCode, 200, goodWebhook.body);

      const afterWebhook = await app.inject({
        method: "GET",
        url: "/api/workspace/deliverables/deliv-1",
        headers: { host: tenantHost, cookie },
      });
      assert.equal(afterWebhook.statusCode, 200);
      assert.equal(afterWebhook.json().deliverable.status, "published");
      assert.equal(
        afterWebhook.json().deliverable.externalUrl,
        "https://x.com/i/web/status/post_x_1",
      );

      // 5. Insights sync & read
      const synced = await app.inject({
        method: "POST",
        url: "/api/workspace/deliverables/deliv-1/insights/sync",
        headers: { host: tenantHost, cookie },
        payload: {},
      });
      assert.equal(synced.statusCode, 200, synced.body);
      assert.equal(synced.json().insights.totalImpressions, 420);
      const campaignMetrics = await pool.query(
        `SELECT source,metrics FROM workspace_campaign_metrics WHERE campaign_id='campaign-1'`,
      );
      assert.equal(campaignMetrics.rows.length, 1);
      assert.equal(campaignMetrics.rows[0].source, "integration");
      assert.equal(campaignMetrics.rows[0].metrics.impressions, 420);

      // 6. Disconnect + delete BYOA app
      const disc = await app.inject({
        method: "POST",
        url: "/api/workspace/channels/conn_x_1/disconnect",
        headers: { host: tenantHost, cookie },
        payload: {},
      });
      assert.equal(disc.statusCode, 200);
      assert.equal(disc.json().connection.status, "disconnected");

      const delApp = await app.inject({
        method: "DELETE",
        url: "/api/agency/channels/apps/x",
        headers: {
          host: agencyHost,
          origin: `http://${agencyHost}`,
          cookie: agencyCookie,
        },
      });
      assert.equal(delApp.statusCode, 200);
      assert.equal(delApp.json().deleted, true);
    } finally {
      await app.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await pool.end();
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.end();
    }
  },
);
