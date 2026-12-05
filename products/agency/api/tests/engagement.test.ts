import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { buildApp } from "../src/app.js";
import { readConfig } from "../src/config.js";
import { installPgTimestampParsers } from "../src/db.js";
import { runMigrations } from "../src/migrate.js";
import { hashPassword, registerAuthRoutes } from "../src/controllers/auth.js";
import { registerSessionRoutes } from "../src/controllers/session.js";
import { registerWorkspaceEngagementRoutes } from "../src/controllers/workspace-engagement.js";
import { registerAgencyEngagementRoutes } from "../src/controllers/agency-engagement.js";
import { hashAgencyToken, newAgencyToken } from "../src/agency-session.js";

const url = process.env.TENANT_TEST_DATABASE_URL;

test(
  "Workspace engagement flow covers brief, campaign, deliverable, approval and notification",
  { skip: !url },
  async () => {
    installPgTimestampParsers();
    const admin = new pg.Pool({ connectionString: url });
    const schema = `tenant_engagement_${randomUUID().replaceAll("-", "")}`;
    await admin.query(`CREATE SCHEMA "${schema}"`);
    const pool = new pg.Pool({
      connectionString: url,
      options: `-c search_path=${schema} -c timezone=UTC`,
    });
    const config = readConfig({
      TENANT_DATABASE_URL: url,
      TENANT_PLATFORM_BASE_DOMAIN: "business.example",
      TENANT_AGENCY_BASE_DOMAIN: "agencies.example",
      TENANT_APP_BASE_URL: "http://localhost:3010",
      TENANT_SESSION_COOKIE_SECURE: "false",
      TENANT_RESEND_API_KEY: "",
    });
    try {
      await runMigrations(pool);
      const app = await buildApp(
        { pool, config },
        [
          registerAuthRoutes,
          registerSessionRoutes,
          registerWorkspaceEngagementRoutes,
          registerAgencyEngagementRoutes,
        ],
      );
      const host = "tenant-a.business.example";
      const password = "engagement fixture password";
      const passwordHash = await hashPassword(password);
      await pool.query(
        "INSERT INTO workspaces(id,slug,display_name) VALUES ('tenant-a','tenant-a','Tenant A')",
      );
      await pool.query(
        "INSERT INTO workspace_branding(workspace_id,display_name) VALUES ('tenant-a','Tenant A')",
      );
      await pool.query(
        `INSERT INTO tenant_users(id,workspace_id,email,password_hash,name,status,agency_identity_id)
         VALUES('staff-a','tenant-a','owner@tenant-a.test',$1,'Workspace Owner','active',NULL)`,
        [passwordHash],
      );
      await pool.query(
        "INSERT INTO tenant_user_roles(tenant_user_id,role) VALUES ('staff-a','owner')",
      );
      await pool.query(
        `INSERT INTO tenant_users(id,workspace_id,email,password_hash,name,status,agency_identity_id)
         VALUES('staff-b','tenant-a','reviewer@tenant-a.test',$1,'Reviewer','active',NULL)`,
        [passwordHash],
      );
      await pool.query(
        "INSERT INTO tenant_user_roles(tenant_user_id,role) VALUES ('staff-b','admin')",
      );
      await pool.query(
        `INSERT INTO tenant_users(id,workspace_id,email,password_hash,name,status,agency_identity_id)
         VALUES('staff-viewer','tenant-a','viewer@tenant-a.test',$1,'Viewer','active',NULL)`,
        [passwordHash],
      );
      await pool.query(
        "INSERT INTO tenant_user_roles(tenant_user_id,role) VALUES ('staff-viewer','viewer')",
      );
      await pool.query(
        `INSERT INTO tenant_users(id,workspace_id,email,password_hash,name,status,agency_identity_id)
         VALUES('staff-content','tenant-a','content@tenant-a.test',$1,'Content Manager','active',NULL)`,
        [passwordHash],
      );
      await pool.query(
        "INSERT INTO tenant_user_roles(tenant_user_id,role) VALUES ('staff-content','content_manager')",
      );

      const login = await app.inject({
        method: "POST",
        url: "/api/auth/session/login",
        headers: { host, origin: `http://${host}` },
        payload: { email: "owner@tenant-a.test", password },
      });
      assert.equal(login.statusCode, 200, login.body);
      const sessionCookie = login.cookies.find(
        (entry) => entry.name === config.session_cookie_name,
      );
      assert.ok(sessionCookie);
      const cookie = `${sessionCookie.name}=${sessionCookie.value}`;

      const emptyBrief = await app.inject({
        method: "GET",
        url: "/api/workspace/brief",
        headers: { host, cookie },
      });
      assert.equal(emptyBrief.statusCode, 200, emptyBrief.body);
      assert.equal(emptyBrief.json().brief.businessSummary, "");

      const savedBrief = await app.inject({
        method: "PUT",
        url: "/api/workspace/brief",
        headers: { host, cookie },
        payload: {
          businessSummary: "A neighborhood dental practice.",
          audience: "Local families and professionals.",
          offers: ["Cleanings", "Implants"],
          channels: ["Meta", "Google"],
          goals: ["More booked consultations"],
          brandVoice: "Warm and direct.",
          website: "https://dental.example",
        },
      });
      assert.equal(savedBrief.statusCode, 200, savedBrief.body);
      assert.equal(savedBrief.json().brief.businessSummary, "A neighborhood dental practice.");
      assert.deepEqual(savedBrief.json().brief.channels, ["Meta", "Google"]);
      assert.equal(savedBrief.json().brief.updatedByName, "Workspace Owner");

      const createdCampaign = await app.inject({
        method: "POST",
        url: "/api/workspace/campaigns",
        headers: { host, cookie },
        payload: {
          name: "Spring consultations",
          objective: "Book 30 consultations",
          brief: "Lead with the implant offer.",
          status: "active",
          startDate: "2026-12-10",
          endDate: "2026-12-31",
          budgetMinor: 250000,
          currency: "ZAR",
          channels: ["Meta", "Google"],
          kpi: { consultations: 30 },
        },
      });
      assert.equal(createdCampaign.statusCode, 201, createdCampaign.body);
      const campaign = createdCampaign.json().campaign;
      assert.equal(campaign.name, "Spring consultations");
      assert.equal(campaign.status, "active");
      assert.equal(campaign.budgetMinor, "250000");

      const viewerLogin = await app.inject({
        method: "POST",
        url: "/api/auth/session/login",
        headers: { host, origin: `http://${host}` },
        payload: { email: "viewer@tenant-a.test", password },
      });
      assert.equal(viewerLogin.statusCode, 200, viewerLogin.body);
      const viewerCookie = viewerLogin.cookies.find((entry) => entry.name === config.session_cookie_name);
      assert.ok(viewerCookie);
      const viewerRead = await app.inject({
        method: "GET",
        url: "/api/workspace/campaigns",
        headers: { host, cookie: `${viewerCookie.name}=${viewerCookie.value}` },
      });
      assert.equal(viewerRead.statusCode, 200, viewerRead.body);
      const viewerWrite = await app.inject({
        method: "POST",
        url: "/api/workspace/campaigns",
        headers: { host, cookie: `${viewerCookie.name}=${viewerCookie.value}` },
        payload: { name: "Should not be created" },
      });
      assert.equal(viewerWrite.statusCode, 403);

      const contentLogin = await app.inject({
        method: "POST",
        url: "/api/auth/session/login",
        headers: { host, origin: `http://${host}` },
        payload: { email: "content@tenant-a.test", password },
      });
      assert.equal(contentLogin.statusCode, 200, contentLogin.body);
      const contentCookie = contentLogin.cookies.find((entry) => entry.name === config.session_cookie_name);
      assert.ok(contentCookie);
      const contentBrief = await app.inject({
        method: "PUT",
        url: "/api/workspace/brief",
        headers: { host, cookie: `${contentCookie.name}=${contentCookie.value}` },
        payload: { businessSummary: "Updated by the content manager." },
      });
      assert.equal(contentBrief.statusCode, 200, contentBrief.body);
      assert.equal(contentBrief.json().brief.businessSummary, "Updated by the content manager.");
      assert.equal(contentBrief.json().brief.updatedByName, "Content Manager");

      const createdDeliverable = await app.inject({
        method: "POST",
        url: "/api/workspace/deliverables",
        headers: { host, cookie },
        payload: {
          campaignId: campaign.id,
          title: "Implant offer social post",
          type: "social_post",
          channel: "Meta",
          assigneeId: "staff-b",
          dueAt: "2026-12-12T10:00:00.000Z",
          content: { caption: "A new smile starts here." },
        },
      });
      assert.equal(createdDeliverable.statusCode, 201, createdDeliverable.body);
      const deliverable = createdDeliverable.json().deliverable;
      assert.equal(deliverable.status, "draft");
      assert.equal(deliverable.assignee.email, "reviewer@tenant-a.test");

      const contentApprove = await app.inject({
        method: "POST",
        url: `/api/workspace/deliverables/${deliverable.id}/approve`,
        headers: { host, cookie: `${contentCookie.name}=${contentCookie.value}` },
        payload: {},
      });
      assert.equal(contentApprove.statusCode, 403);

      const detail = await app.inject({
        method: "GET",
        url: `/api/workspace/deliverables/${deliverable.id}`,
        headers: { host, cookie },
      });
      assert.equal(detail.statusCode, 200, detail.body);
      assert.equal(detail.json().versions.length, 1);

      const updated = await app.inject({
        method: "PATCH",
        url: `/api/workspace/deliverables/${deliverable.id}`,
        headers: { host, cookie },
        payload: { content: { caption: "A new smile starts here. Book today." } },
      });
      assert.equal(updated.statusCode, 200, updated.body);
      const afterUpdate = await app.inject({
        method: "GET",
        url: `/api/workspace/deliverables/${deliverable.id}`,
        headers: { host, cookie },
      });
      assert.equal(afterUpdate.json().versions.length, 2);

      const submitted = await app.inject({
        method: "POST",
        url: `/api/workspace/deliverables/${deliverable.id}/submit`,
        headers: { host, cookie },
        payload: { note: "Ready for client review." },
      });
      assert.equal(submitted.statusCode, 200, submitted.body);
      assert.equal(submitted.json().deliverable.status, "client_review");

      const notifications = await app.inject({
        method: "GET",
        url: "/api/workspace/notifications",
        headers: { host, cookie },
      });
      assert.equal(notifications.statusCode, 200, notifications.body);
      assert.ok(notifications.json().notifications.length >= 1);
      assert.equal(notifications.json().notifications[0].kind, "approval_requested");
      const notificationId = notifications.json().notifications[0].id;
      const read = await app.inject({
        method: "POST",
        url: `/api/workspace/notifications/${notificationId}/read`,
        headers: { host, cookie },
        payload: {},
      });
      assert.equal(read.statusCode, 200, read.body);

      const comment = await app.inject({
        method: "POST",
        url: `/api/workspace/deliverables/${deliverable.id}/comments`,
        headers: { host, cookie },
        payload: { body: "Please add the booking link." },
      });
      assert.equal(comment.statusCode, 201, comment.body);
      const resolvedComment = await app.inject({
        method: "POST",
        url: `/api/workspace/deliverables/${deliverable.id}/comments/${comment.json().comment.id}/resolve`,
        headers: { host, cookie },
        payload: { resolved: true },
      });
      assert.equal(resolvedComment.statusCode, 200, resolvedComment.body);
      assert.ok(resolvedComment.json().comment.resolvedAt);

      const approved = await app.inject({
        method: "POST",
        url: `/api/workspace/deliverables/${deliverable.id}/approve`,
        headers: { host, cookie },
        payload: { note: "Approved for scheduling." },
      });
      assert.equal(approved.statusCode, 200, approved.body);
      assert.equal(approved.json().deliverable.status, "approved");

      const campaignDetail = await app.inject({
        method: "GET",
        url: `/api/workspace/campaigns/${campaign.id}`,
        headers: { host, cookie },
      });
      assert.equal(campaignDetail.statusCode, 200, campaignDetail.body);
      assert.equal(campaignDetail.json().deliverables[0].status, "approved");
      assert.equal(campaignDetail.json().campaign.pendingApprovalCount, 0);

      const metric = await app.inject({
        method: "POST",
        url: `/api/workspace/reports/${campaign.id}/metrics`,
        headers: { host, cookie },
        payload: {
          periodStart: "2026-12-10",
          periodEnd: "2026-12-31",
          metrics: { impressions: 12000, clicks: 240, consultations: 18 },
        },
      });
      assert.equal(metric.statusCode, 201, metric.body);

      const report = await app.inject({
        method: "GET",
        url: `/api/workspace/reports/${campaign.id}`,
        headers: { host, cookie },
      });
      assert.equal(report.statusCode, 200, report.body);
      assert.equal(report.json().metrics.length, 1);
      assert.equal(report.json().metrics[0].metrics.consultations, 18);

      const boundary = "engagement-asset-boundary";
      const png = Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=",
        "base64",
      );
      const multipartBody = Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="asset-test.png"\r\nContent-Type: image/png\r\n\r\n`,
        ),
        png,
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]);
      const uploadedAsset = await app.inject({
        method: "POST",
        url: `/api/workspace/assets?campaignId=${campaign.id}`,
        headers: {
          host,
          cookie,
          "content-type": `multipart/form-data; boundary=${boundary}`,
        },
        payload: multipartBody,
      });
      assert.equal(uploadedAsset.statusCode, 201, uploadedAsset.body);
      const assetId = uploadedAsset.json().asset.id;
      assert.equal(uploadedAsset.json().asset.filename, "asset-test.png");
      const assetList = await app.inject({
        method: "GET",
        url: "/api/workspace/assets",
        headers: { host, cookie },
      });
      assert.equal(assetList.statusCode, 200, assetList.body);
      assert.equal(assetList.json().assets.length, 1);
      const assetContent = await app.inject({
        method: "GET",
        url: `/api/workspace/assets/${assetId}/content`,
        headers: { host, cookie },
      });
      assert.equal(assetContent.statusCode, 200);
      assert.equal(assetContent.headers["content-type"], "image/png");
      assert.deepEqual(assetContent.rawPayload, png);
      const removedAsset = await app.inject({
        method: "DELETE",
        url: `/api/workspace/assets/${assetId}`,
        headers: { host, cookie },
      });
      assert.equal(removedAsset.statusCode, 200, removedAsset.body);

      // The agency console sees the same work through its client summary.
      await pool.query(
        "INSERT INTO agencies(id,name,slug) VALUES ('agency-a','Agency A','agency-a')",
      );
      await pool.query(
        "INSERT INTO agency_branding(agency_id,display_name) VALUES ('agency-a','Agency A')",
      );
      await pool.query(
        `INSERT INTO agency_identities(id,agency_id,email,email_verified_at,role,status,display_name)
         VALUES('identity-a','agency-a','agency@agency-a.test',NOW(),'owner','active','Agency Owner')`,
      );
      await pool.query(
        "INSERT INTO agency_businesses(agency_id,workspace_id) VALUES ('agency-a','tenant-a')",
      );
      const agencyToken = newAgencyToken();
      await pool.query(
        `INSERT INTO agency_sessions(id,agency_id,identity_id,token_hash,auth_method,expires_at,last_used_at,created_at,updated_at)
         VALUES('agency-session-a','agency-a','identity-a',$1,'password',NOW()+INTERVAL '1 day',NOW(),NOW(),NOW())`,
        [hashAgencyToken(agencyToken)],
      );
      const agencyCookie = `${config.agency_session_cookie_name}=${agencyToken}`;

      const overview = await app.inject({
        method: "GET",
        url: "/api/agency/overview",
        headers: { host: "agency-a.agencies.example", cookie: agencyCookie },
      });
      assert.equal(overview.statusCode, 200, overview.body);
      assert.equal(overview.json().overview.clients, 1);
      assert.equal(overview.json().overview.activeCampaigns, 1);
      assert.equal(overview.json().clients[0].slug, "tenant-a");

      const clientSummary = await app.inject({
        method: "GET",
        url: "/api/agency/businesses/tenant-a/summary",
        headers: { host: "agency-a.agencies.example", cookie: agencyCookie },
      });
      assert.equal(clientSummary.statusCode, 200, clientSummary.body);
      assert.equal(clientSummary.json().client.displayName, "Tenant A");
      assert.equal(clientSummary.json().brief.businessSummary, "Updated by the content manager.");
      assert.equal(clientSummary.json().summary.activeCampaigns, 1);
      assert.equal(clientSummary.json().campaigns[0].name, "Spring consultations");

      const agencyApprovals = await app.inject({
        method: "GET",
        url: "/api/agency/approvals",
        headers: { host: "agency-a.agencies.example", cookie: agencyCookie },
      });
      assert.equal(agencyApprovals.statusCode, 200, agencyApprovals.body);
      assert.equal(agencyApprovals.json().approvals.length, 0);

      const assignment = await app.inject({
        method: "POST",
        url: "/api/agency/businesses/tenant-a/assignments",
        headers: {
          host: "agency-a.agencies.example",
          origin: "http://agency-a.agencies.example",
          cookie: agencyCookie,
        },
        payload: { identityId: "identity-a", role: "lead" },
      });
      assert.equal(assignment.statusCode, 200, assignment.body);
      const assignments = await app.inject({
        method: "GET",
        url: "/api/agency/businesses/tenant-a/assignments",
        headers: { host: "agency-a.agencies.example", cookie: agencyCookie },
      });
      assert.equal(assignments.statusCode, 200, assignments.body);
      assert.equal(assignments.json().assignments[0].role, "lead");

      await app.close();
    } finally {
      await pool.end();
      await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
      await admin.end();
    }
  },
);
