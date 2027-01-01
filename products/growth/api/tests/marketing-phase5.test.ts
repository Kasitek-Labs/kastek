import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { installPgTimestampParsers } from "../src/db.js";
import { buildApp } from "../src/app.js";
import { readConfig } from "../src/config.js";
import { registerMarketingRoutes } from "../src/routes/marketing.js";
import { registerSocialRoutes } from "../src/routes/social.js";
import { sha256 } from "../src/identity/session.js";
import {
  startBillingFixture,
  TEST_BILLING_SECRET,
  TEST_SNAPSHOT_SECRET,
} from "./support/billing-test-server.js";

installPgTimestampParsers();

const MIGRATION = new URL(
  "../../database/prisma/migrations/20261221090000_phase5_marketing_records/migration.sql",
  import.meta.url,
);

async function setupSchema(url: string) {
  const schema = `marketing_p5_${randomUUID().replaceAll("-", "")}`;
  const admin = new pg.Pool({ connectionString: url });
  await admin.query(`CREATE SCHEMA "${schema}"`);
  const pool = new pg.Pool({
    connectionString: url,
    options: `-c search_path=${schema} -c timezone=UTC`,
  });
  const close = async () => {
    await pool.end().catch(() => {});
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
  };
  try {
    await pool.query(`
      CREATE TYPE "SocialPlatform" AS ENUM('FACEBOOK','INSTAGRAM','THREADS','TIKTOK','BLUESKY','LINKEDIN','X');
      CREATE TYPE "SocialChannelStatus" AS ENUM('CONNECTED','DISCONNECTED','NEEDS_REAUTH');
      CREATE TYPE "SocialPostStatus" AS ENUM('DRAFT','SCHEDULED','PROCESSING','PUBLISHED','FAILED');
      CREATE TYPE "SocialVariantStatus" AS ENUM('DRAFT','APPROVED','NEEDS_EDITS');
      CREATE TYPE "SocialPublishJobStatus" AS ENUM('PENDING','QUEUED','PROCESSING','PUBLISHED','FAILED','CANCELED');
      CREATE TABLE "Organization"(id text PRIMARY KEY,name text,slug text,logo text,"ownerId" text,"reportingTimezone" text DEFAULT 'UTC',"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW());
      CREATE TABLE "OrganizationMember"(id text PRIMARY KEY,"orgId" text,"userId" text,role text,"joinedAt" timestamp DEFAULT NOW(),"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW());
      CREATE TABLE "User"(id text PRIMARY KEY,name text,email text,phone text,image text,"emailVerified" timestamp,"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW());
      CREATE TABLE "Session"("userId" text,"refreshToken" text,"identityCheckedAt" timestamp,"providerRefreshedAt" timestamp,"sessionToken" text,expires timestamp,"lastActivityAt" timestamp);
      CREATE TABLE "SocialChannelConnection"(id text PRIMARY KEY,"userId" text,"orgId" text,platform "SocialPlatform",status "SocialChannelStatus","displayName" text,handle text,"externalAccountId" text,metadata jsonb,"lastSyncedAt" timestamp,"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW(),"agentReviewRevision" bigint DEFAULT 1);
      CREATE TABLE "SocialPost"(id text PRIMARY KEY,"userId" text,"orgId" text,"primaryChannelId" text,title text,prompt text,content text,channels "SocialPlatform"[],status "SocialPostStatus" DEFAULT 'DRAFT',"scheduledFor" timestamp,"publishedAt" timestamp,metadata jsonb,"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW(),"agentReviewRevision" bigint DEFAULT 1);
      CREATE TABLE "SocialPostVariant"(id text PRIMARY KEY,"postId" text REFERENCES "SocialPost" ON DELETE CASCADE,"channelConnectionId" text,format text,platform "SocialPlatform",content text,status "SocialVariantStatus" DEFAULT 'DRAFT',"aiGenerated" boolean DEFAULT false,metadata jsonb,"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW());
      CREATE TABLE "SocialPostMedia"(id text PRIMARY KEY,"postId" text REFERENCES "SocialPost" ON DELETE CASCADE,"assetId" text,"sortOrder" integer DEFAULT 0,"altText" text,metadata jsonb,"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW());
      CREATE TABLE "SocialPublishJob"(id text PRIMARY KEY,"userId" text,"orgId" text,"postId" text REFERENCES "SocialPost" ON DELETE CASCADE,"variantId" text,"channelConnectionId" text,platform "SocialPlatform",status "SocialPublishJobStatus" DEFAULT 'PENDING',"scheduledFor" timestamp,"publishedAt" timestamp,"externalPostId" text,"errorMessage" text,metadata jsonb,"deliverySnapshot" jsonb,"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW());
      CREATE TABLE "ContentMediaAsset"(id text PRIMARY KEY,"orgId" text,kind text,"mimeType" text,"fileName" text,"byteSize" bigint,width integer,height integer,"durationMs" integer,"processingStatus" text,"scanStatus" text);
      CREATE TABLE "BillingUsageOutbox"(id text PRIMARY KEY,"orgId" text,"meterKey" text,quantity numeric,"sourceType" text,"sourceId" text,"idempotencyKey" text UNIQUE,metadata jsonb DEFAULT '{}'::jsonb,attempts integer DEFAULT 0,"nextAttemptAt" timestamp DEFAULT NOW(),"deliveredAt" timestamp,"lastError" text,"updatedAt" timestamp DEFAULT NOW(),"createdAt" timestamp DEFAULT NOW());
      CREATE TABLE "BillingSeatOutbox"(id text PRIMARY KEY,"tenantId" text,"membershipRef" text,action text,status text,role text,"sourceType" text,"sourceId" text,metadata jsonb DEFAULT '{}'::jsonb,revision integer DEFAULT 1,attempts integer DEFAULT 0,"nextAttemptAt" timestamp DEFAULT NOW(),"deliveredAt" timestamp,"lastError" text,"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW());
    `);
    await pool.query(await readFile(MIGRATION, "utf8"));
    return { schema, admin, pool, close };
  } catch (error) {
    await close();
    throw error;
  }
}

async function seedBase(pool: pg.Pool) {
  await pool.query(`
    INSERT INTO "User"(id,name,email,"emailVerified") VALUES
      ('owner','Owner','owner@example.test',NOW()),
      ('member','Member','member@example.test',NOW()),
      ('foreign','Foreign','foreign@example.test',NOW()),
      ('reviewer','Reviewer','reviewer@example.test',NOW()),
      ('removed','Removed','removed@example.test',NOW()),
      ('readonly-billing','Read Only Billing','readonly@example.test',NOW()),
      ('limited','Limited Plan','limited@example.test',NOW()),
      ('atlimit','At Limit','atlimit@example.test',NOW());
    INSERT INTO "Organization"(id,name,slug,"ownerId") VALUES
      ('org','Org','org','owner'),
      ('foreign-org','Foreign','foreign','foreign'),
      ('read-only-billing','Read Only Billing','read-only-billing','readonly-billing'),
      ('business-denied-marketing','Limited Plan','business-denied-marketing','limited'),
      ('meter-at-limit','Meter At Limit','meter-at-limit','atlimit');
    INSERT INTO "OrganizationMember"(id,"orgId","userId",role) VALUES
      ('m1','org','owner','OWNER'),('m2','org','member','MEMBER'),('m3','foreign-org','foreign','OWNER'),
      ('m4','org','reviewer','REVIEWER'),
      ('m5','read-only-billing','readonly-billing','OWNER'),
      ('m6','business-denied-marketing','limited','OWNER'),
      ('m7','meter-at-limit','atlimit','OWNER');
    INSERT INTO "SocialChannelConnection"(id,"userId","orgId",platform,status,"displayName",handle,"externalAccountId",metadata) VALUES
      ('ig-ok','owner','org','INSTAGRAM','CONNECTED','Studio North','@studio.north','ig_1','{}'),
      ('ig-expired','owner','org','INSTAGRAM','NEEDS_REAUTH','Studio Old','@studio.old','ig_2','{}'),
      ('foreign-ig','foreign','foreign-org','INSTAGRAM','CONNECTED','Foreign','@foreign','ig_f','{}'),
      ('ig-atlimit','atlimit','meter-at-limit','INSTAGRAM','CONNECTED','At Limit Studio','@atlimit','ig_a','{}');
  `);
  for (const [userId, token] of [
    ["owner", sha256("owner-session")],
    ["member", sha256("member-session")],
    ["foreign", sha256("foreign-session")],
    ["reviewer", sha256("reviewer-session")],
    ["removed", sha256("removed-session")],
    ["readonly-billing", sha256("readonly-billing-session")],
    ["limited", sha256("limited-session")],
    ["atlimit", sha256("atlimit-session")],
  ] as const) {
    await pool.query(
      `INSERT INTO "Session"("userId","refreshToken","identityCheckedAt","providerRefreshedAt","sessionToken",expires,"lastActivityAt")
       VALUES($1,'r',NOW(),NOW(),$2,NOW()+INTERVAL '1 day',NOW())`,
      [userId, token],
    );
  }
}

async function insertPost(
  pool: pg.Pool,
  opts: { id: string; orgId?: string; content?: string; accountId?: string | null; clientId?: string | null; userId?: string },
) {
  const orgId = opts.orgId ?? "org";
  await pool.query(
    `INSERT INTO "SocialPost"(id,"userId","orgId","primaryChannelId",title,content,channels,status,metadata)
     VALUES($1,$2,$3,$4,$5,$6,ARRAY['INSTAGRAM']::"SocialPlatform"[],'DRAFT',$7::jsonb)`,
    [
      opts.id,
      opts.userId ?? "owner",
      orgId,
      opts.accountId === undefined ? "ig-ok" : opts.accountId,
      `Post ${opts.id}`,
      opts.content ?? "Shared caption",
      JSON.stringify({ version: 1, clientId: opts.clientId ?? null }),
    ],
  );
  if (opts.accountId !== null) {
    const identity =
      (opts.accountId ?? "ig-ok") === "ig-atlimit"
        ? { boundHandle: "@atlimit", boundExternalId: "ig_a" }
        : { boundHandle: "@studio.north", boundExternalId: "ig_1" };
    await pool.query(
      `INSERT INTO "SocialPostVariant"(id,"postId","channelConnectionId",format,platform,content,status,metadata)
       VALUES($1,$2,$3,'Feed','INSTAGRAM',$4,'DRAFT',$5::jsonb)`,
      [
        `var_${opts.id}`,
        opts.id,
        opts.accountId ?? "ig-ok",
        opts.content ?? "Shared caption",
        JSON.stringify(identity),
      ],
    );
    await pool.query(
      `INSERT INTO "SocialPublishJob"(id,"userId","orgId","postId","variantId","channelConnectionId",platform,status,"deliverySnapshot")
       VALUES($1,$2,$3,$4,$5,$6,'INSTAGRAM','PENDING','{}'::jsonb)`,
      [
        `job_${opts.id}`,
        opts.userId ?? "owner",
        orgId,
        opts.id,
        `var_${opts.id}`,
        opts.accountId ?? "ig-ok",
      ],
    );
  }
  return opts.id;
}

function headers(session: string, org?: string) {
  return {
    cookie: `kasitek_session=${session}${org ? `; kasitek_active_org=${org}` : ""}`,
    origin: "http://localhost:3000",
  };
}

test(
  "Phase 5 marketing API persists campaigns, reviews, audience, scheduling, fake-provider delivery, insights and isolation",
  { skip: !process.env.CORE_SOCIAL_TEST_DATABASE_URL },
  async () => {
    const url = process.env.CORE_SOCIAL_TEST_DATABASE_URL!;
    const fixture = await setupSchema(url);
    let pool = fixture.pool;
    const config = readConfig({
      DATABASE_URL: url,
      FRONTEND_URL: "http://localhost:3000",
      LOG_LEVEL: "silent",
    });
    try {
      await seedBase(pool);
      let app = await buildApp({ pool, config }, [registerMarketingRoutes, registerSocialRoutes]);
      const owner = headers("owner-session");
      const member = headers("member-session");
      const foreign = headers("foreign-session");
      const reviewer = headers("reviewer-session");
      const removed = headers("removed-session", "org");
      const readonlyBilling = headers("readonly-billing-session");
      const limited = headers("limited-session");
      const atlimit = headers("atlimit-session");

      // ── P5L03 denial matrix: roles, removed member, billing read-only and over-limit
      // Reviewer role is read-only for marketing writes and cannot edit or approve.
      assert.equal((await app.inject({ url: "/api/marketing/campaigns", headers: reviewer })).statusCode, 200);
      assert.equal(
        (await app.inject({
          method: "POST",
          url: "/api/marketing/campaigns",
          headers: reviewer,
          payload: { name: "Reviewer cannot create" },
        })).statusCode,
        403,
      );
      // Removed member with a stale active-org cookie loses all access.
      assert.equal((await app.inject({ url: "/api/marketing/campaigns", headers: removed })).statusCode, 403);
      assert.equal(
        (await app.inject({
          method: "POST",
          url: "/api/marketing/campaigns",
          headers: removed,
          payload: { name: "Removed cannot create" },
        })).statusCode,
        403,
      );
      // Billing read-only and plan-limited workspaces can read but cannot write.
      const billingFixture = await startBillingFixture();
      const savedBillingEnv = {
        url: process.env.BILLING_SERVICE_URL,
        secret: process.env.BILLING_SERVICE_SECRET,
        snapshot: process.env.BILLING_SNAPSHOT_SECRET,
      };
      try {
        process.env.BILLING_SERVICE_URL = billingFixture.url;
        process.env.BILLING_SERVICE_SECRET = TEST_BILLING_SECRET;
        process.env.BILLING_SNAPSHOT_SECRET = TEST_SNAPSHOT_SECRET;
        assert.equal((await app.inject({ url: "/api/marketing/campaigns", headers: readonlyBilling })).statusCode, 200);
        const readOnlyWrite = await app.inject({
          method: "POST",
          url: "/api/marketing/campaigns",
          headers: readonlyBilling,
          payload: { name: "Read-only write" },
        });
        assert.equal(readOnlyWrite.statusCode, 403, readOnlyWrite.body);
        assert.match(readOnlyWrite.body, /read-only/i);
        assert.equal((await app.inject({ url: "/api/marketing/campaigns", headers: limited })).statusCode, 200);
        const limitedWrite = await app.inject({
          method: "POST",
          url: "/api/marketing/campaigns",
          headers: limited,
          payload: { name: "Limited plan write" },
        });
        assert.equal(limitedWrite.statusCode, 403, limitedWrite.body);
        assert.match(limitedWrite.body, /not included/i);
      } finally {
        if (savedBillingEnv.url === undefined) delete process.env.BILLING_SERVICE_URL;
        else process.env.BILLING_SERVICE_URL = savedBillingEnv.url;
        if (savedBillingEnv.secret === undefined) delete process.env.BILLING_SERVICE_SECRET;
        else process.env.BILLING_SERVICE_SECRET = savedBillingEnv.secret;
        if (savedBillingEnv.snapshot === undefined) delete process.env.BILLING_SNAPSHOT_SECRET;
        else process.env.BILLING_SNAPSHOT_SECRET = savedBillingEnv.snapshot;
        await billingFixture.close();
      }

      // ── P5L02: durable campaign CRUD, partial brief, idempotency, stale revisions
      const created = await app.inject({
        method: "POST",
        url: "/api/marketing/campaigns",
        headers: { ...owner, "idempotency-key": "camp-create-1" },
        payload: { name: "Cold brew launch", mode: "multi_phase", setupComplete: false, setupStep: "goal", brief: { goal: "Pre-orders" } },
      });
      assert.equal(created.statusCode, 201, created.body);
      const campaign = created.json().campaign;
      assert.equal(campaign.name, "Cold brew launch");
      assert.equal(campaign.setupComplete, false);
      assert.equal(campaign.revision, 1);
      const replay = await app.inject({
        method: "POST",
        url: "/api/marketing/campaigns",
        headers: { ...owner, "idempotency-key": "camp-create-1" },
        payload: { name: "Cold brew launch", mode: "multi_phase", setupComplete: false, setupStep: "goal", brief: { goal: "Pre-orders" } },
      });
      assert.equal(replay.statusCode, 201, replay.body);
      assert.equal(replay.json().campaign.id, campaign.id);
      assert.equal((await pool.query('SELECT COUNT(*)::int AS c FROM "MarketingCampaign"')).rows[0].c, 1);
      assert.equal((await pool.query('SELECT COUNT(*)::int AS c FROM "SocialPublishJob"')).rows[0].c, 0);
      assert.equal((await pool.query('SELECT COUNT(*)::int AS c FROM "MarketingDeliveryJob"')).rows[0].c, 0);

      const updated = await app.inject({
        method: "PATCH",
        url: `/api/marketing/campaigns/${campaign.id}`,
        headers: { ...owner, "if-match": "1" },
        payload: { brief: { offerSummary: "15% off" }, setupStep: "channels" },
      });
      assert.equal(updated.statusCode, 200, updated.body);
      assert.equal(updated.json().campaign.revision, 2);
      assert.equal(updated.json().campaign.brief.offerSummary, "15% off");
      const stale = await app.inject({
        method: "PATCH",
        url: `/api/marketing/campaigns/${campaign.id}`,
        headers: { ...owner, "if-match": "1" },
        payload: { name: "Stale overwrite" },
      });
      assert.equal(stale.statusCode, 409, stale.body);
      assert.equal((await app.inject({ url: `/api/marketing/campaigns/${campaign.id}`, headers: owner })).json().campaign.name, "Cold brew launch");
      // Wrong workspace cannot read or write.
      assert.equal((await app.inject({ url: `/api/marketing/campaigns/${campaign.id}`, headers: foreign })).statusCode, 404);
      assert.equal(
        (await app.inject({
          method: "PATCH",
          url: `/api/marketing/campaigns/${campaign.id}`,
          headers: { ...foreign, "if-match": "2" },
          payload: { name: "Cross-org" },
        })).statusCode,
        404,
      );
      // Member can edit but cannot manage lifecycle.
      assert.equal(
        (await app.inject({
          method: "POST",
          url: `/api/marketing/campaigns/${campaign.id}/lifecycle`,
          headers: member,
          payload: { action: "pause" },
        })).statusCode,
        403,
      );

      // ── P5L02: linking, unlink, copy without jobs or duplicate records
      await insertPost(pool, { id: "post-1", content: "Cold brew is here" });
      await insertPost(pool, { id: "post-other-client", clientId: "client-b" });
      const linked = await app.inject({
        method: "POST",
        url: `/api/marketing/campaigns/${campaign.id}/links`,
        headers: owner,
        payload: { postId: "post-1", phaseKey: "launch" },
      });
      assert.equal(linked.statusCode, 201, linked.body);
      assert.equal(linked.json().link.postId, "post-1");
      const relinked = await app.inject({
        method: "POST",
        url: `/api/marketing/campaigns/${campaign.id}/links`,
        headers: owner,
        payload: { postId: "post-1" },
      });
      assert.equal(relinked.statusCode, 201, relinked.body);
      assert.equal(relinked.json().idempotent, true);
      assert.equal((await pool.query('SELECT COUNT(*)::int AS c FROM "MarketingCampaignContentLink"')).rows[0].c, 1);
      // Cross-client attachment and copy are blocked when the campaign belongs to another client.
      await pool.query('UPDATE "MarketingCampaign" SET "clientId"=\'client-b\' WHERE id=$1', [campaign.id]);
      await insertPost(pool, { id: "post-client-a", clientId: "client-a" });
      const crossClient = await app.inject({
        method: "POST",
        url: `/api/marketing/campaigns/${campaign.id}/links`,
        headers: owner,
        payload: { postId: "post-client-a" },
      });
      assert.equal(crossClient.statusCode, 409, crossClient.body);
      const crossClientCopy = await app.inject({
        method: "POST",
        url: `/api/marketing/campaigns/${campaign.id}/links/copy`,
        headers: owner,
        payload: { postId: "post-client-a" },
      });
      assert.equal(crossClientCopy.statusCode, 409, crossClientCopy.body);
      await pool.query('UPDATE "MarketingCampaign" SET "clientId"=NULL WHERE id=$1', [campaign.id]);
      const copied = await app.inject({
        method: "POST",
        url: `/api/marketing/campaigns/${campaign.id}/links/copy`,
        headers: owner,
        payload: { postId: "post-1" },
      });
      assert.equal(copied.statusCode, 201, copied.body);
      const copyId = copied.json().postId;
      assert.notEqual(copyId, "post-1");
      const copyRow = (await pool.query('SELECT * FROM "SocialPost" WHERE id=$1', [copyId])).rows[0];
      assert.equal(copyRow.status, "DRAFT");
      assert.equal((await pool.query('SELECT COUNT(*)::int AS c FROM "SocialPublishJob" WHERE "postId"=$1', [copyId])).rows[0].c, 0);
      assert.equal((await pool.query('SELECT COUNT(*)::int AS c FROM "MarketingDeliveryJob"')).rows[0].c, 0);
      const unlinked = await app.inject({
        method: "DELETE",
        url: `/api/marketing/campaigns/${campaign.id}/links/post-1`,
        headers: { ...owner, "if-match": "4" },
      });
      assert.equal(unlinked.statusCode, 200, unlinked.body);
      assert.equal((await pool.query('SELECT COUNT(*)::int AS c FROM "SocialPost" WHERE id=$1', ["post-1"])).rows[0].c, 1);

      // ── P5L06: authoritative review and stale approval
      const submitted = await app.inject({
        method: "POST",
        url: "/api/marketing/posts/post-1/reviews",
        headers: member,
        payload: { policy: "solo" },
      });
      assert.equal(submitted.statusCode, 201, submitted.body);
      const review = submitted.json().review;
      assert.equal(review.status, "NEEDS_REVIEW");
      assert.equal(review.creativeVersion, 1);
      assert.equal(review.destinations.length, 1);
      // Member cannot approve.
      assert.equal(
        (await app.inject({
          method: "POST",
          url: `/api/marketing/reviews/${review.id}/decision`,
          headers: member,
          payload: { decision: "approve" },
        })).statusCode,
        403,
      );
      // Wrong workspace cannot decide.
      assert.equal(
        (await app.inject({
          method: "POST",
          url: `/api/marketing/reviews/${review.id}/decision`,
          headers: foreign,
          payload: { decision: "approve" },
        })).statusCode,
        404,
      );
      const approved = await app.inject({
        method: "POST",
        url: `/api/marketing/reviews/${review.id}/decision`,
        headers: owner,
        payload: { decision: "approve", expectedRevision: 1 },
      });
      assert.equal(approved.statusCode, 200, approved.body);
      assert.equal(approved.json().review.status, "APPROVED");
      assert.equal(approved.json().review.decidedBy, "owner");
      // Direct draft save cannot mutate authoritative approval status.
      const draftSave = await app.inject({
        method: "PATCH",
        url: "/api/social/posts/post-1",
        headers: { ...owner, "if-match": "2099-01-01T00:00:00.000Z" },
        payload: { content: "Spoof approval attempt", metadata: { review: { reviewKey: "spoofed" }, _marketingReviewStatus: "NEEDS_REVIEW" } },
      });
      // If-Match uses updatedAt; ignore status if revision check rejects, otherwise verify review unchanged.
      if (draftSave.statusCode === 200) {
        const row = (await pool.query('SELECT status FROM "MarketingReview" WHERE id=$1', [review.id])).rows[0];
        assert.equal(row.status, "APPROVED");
      }
      const unchangedReview = (await app.inject({ url: `/api/marketing/reviews/${review.id}`, headers: owner })).json().review;
      assert.equal(unchangedReview.status, "APPROVED");

      // Change creative content -> approval becomes stale and decision/schedule blocked.
      await pool.query('UPDATE "SocialPost" SET content=$2, "updatedAt"=NOW() WHERE id=$1', ["post-1", "Changed caption"]);
      const staleDecision = await app.inject({
        method: "POST",
        url: `/api/marketing/reviews/${review.id}/decision`,
        headers: owner,
        payload: { decision: "approve" },
      });
      assert.equal(staleDecision.statusCode, 409, staleDecision.body);
      const staleReview = (await app.inject({ url: `/api/marketing/reviews/${review.id}`, headers: owner })).json().review;
      assert.equal(staleReview.status, "STALE");
      const preflightStale = await app.inject({
        method: "POST",
        url: "/api/marketing/posts/post-1/preflight",
        headers: owner,
        payload: { scheduledFor: "2030-01-01T12:00:00.000Z" },
      });
      assert.equal(preflightStale.statusCode, 200, preflightStale.body);
      assert.equal(preflightStale.json().ok, false);
      assert.ok(preflightStale.json().blockers.some((b: { code: string }) => b.code === "REVIEW_STALE" || b.code === "REVIEW_NOT_APPROVED"));
      // Request changes requires reason; resubmit then approve works.
      const resubmitted = await app.inject({
        method: "POST",
        url: `/api/marketing/reviews/${review.id}/decision`,
        headers: member,
        payload: { decision: "resubmit", expectedRevision: 2 },
      });
      assert.equal(resubmitted.statusCode, 200, resubmitted.body);
      assert.equal(resubmitted.json().review.status, "NEEDS_REVIEW");
      assert.equal(resubmitted.json().review.revision, 3);
      assert.equal(
        (await app.inject({
          method: "POST",
          url: `/api/marketing/reviews/${review.id}/decision`,
          headers: owner,
          payload: { decision: "request_changes" },
        })).statusCode,
        400,
      );
      const approved2 = await app.inject({
        method: "POST",
        url: `/api/marketing/reviews/${review.id}/decision`,
        headers: owner,
        payload: { decision: "approve", expectedRevision: 3 },
      });
      assert.equal(approved2.statusCode, 200, approved2.body);
      assert.equal(approved2.json().review.status, "APPROVED");
      assert.ok(approved2.json().review.decisions.length >= 4);

      // Direct draft save cannot grant approval through metadata.
      await insertPost(pool, { id: "post-spoof", content: "Original spoof caption" });
      const spoofSave = await app.inject({
        method: "PATCH",
        url: "/api/social/posts/post-spoof",
        headers: owner,
        payload: {
          content: "Spoofed draft caption",
          metadata: { _marketingReviewStatus: "APPROVED", review: { reviewKey: "spoofed" } },
        },
      });
      assert.equal(spoofSave.statusCode, 200, spoofSave.body);
      assert.notEqual(spoofSave.json().post.metadata?._marketingReviewStatus, "APPROVED");
      assert.equal(
        (await pool.query('SELECT COUNT(*)::int AS c FROM "MarketingReview" WHERE "postId"=$1', ["post-spoof"])).rows[0].c,
        0,
      );
      const spoofPreflight = await app.inject({
        method: "POST",
        url: "/api/marketing/posts/post-spoof/preflight",
        headers: owner,
        payload: { scheduledFor: "2030-01-01T12:00:00.000Z" },
      });
      assert.equal(spoofPreflight.json().ok, false, spoofPreflight.body);
      assert.ok(spoofPreflight.json().blockers.some((b: { code: string }) => b.code === "REVIEW_REQUIRED"));

      // Eager creative-change invalidation: editing content holds affected schedule,
      // marks approval stale, and a re-approved reschedule creates a new occurrence.
      await insertPost(pool, { id: "post-edit-stale", content: "Approved caption" });
      const editReviewResp = await app.inject({
        method: "POST",
        url: "/api/marketing/posts/post-edit-stale/reviews",
        headers: owner,
        payload: {},
      });
      assert.equal(editReviewResp.statusCode, 201, editReviewResp.body);
      const editReviewId = editReviewResp.json().review.id;
      assert.equal(
        (await app.inject({
          method: "POST",
          url: `/api/marketing/reviews/${editReviewId}/decision`,
          headers: owner,
          payload: { decision: "approve", expectedRevision: 1 },
        })).statusCode,
        200,
      );
      const editScheduleBody = { scheduledFor: "2030-02-01T12:00:00.000Z", timezone: "UTC" };
      const editScheduled = await app.inject({
        method: "POST",
        url: "/api/marketing/posts/post-edit-stale/schedule",
        headers: { ...owner, "idempotency-key": "edit-stale-schedule-1" },
        payload: editScheduleBody,
      });
      assert.equal(editScheduled.statusCode, 201, editScheduled.body);
      const oldOccurrence = editScheduled.json().occurrence;
      assert.equal(oldOccurrence.status, "SCHEDULED");
      assert.equal(oldOccurrence.jobs[0].status, "QUEUED");
      const receiptsBeforeEdit = (await pool.query('SELECT COUNT(*)::int AS c FROM "MarketingProviderReceipt"')).rows[0].c;
      const editedPost = await app.inject({
        method: "PATCH",
        url: "/api/social/posts/post-edit-stale",
        headers: owner,
        payload: { content: "Edited caption", metadata: { campaignId: campaign.id } },
      });
      assert.equal(editedPost.statusCode, 200, editedPost.body);
      // Eagerly invalidated without a lazy review read.
      assert.equal(
        (await pool.query('SELECT status FROM "MarketingReview" WHERE id=$1', [editReviewId])).rows[0].status,
        "STALE",
      );
      assert.equal(
        (await pool.query('SELECT status FROM "MarketingOccurrence" WHERE id=$1', [oldOccurrence.id])).rows[0].status,
        "HELD",
      );
      const heldAfterEdit = (await pool.query('SELECT status,"errorCode" FROM "MarketingDeliveryJob" WHERE "occurrenceId"=$1', [oldOccurrence.id])).rows[0];
      assert.equal(heldAfterEdit.status, "HELD");
      assert.equal(heldAfterEdit.errorCode, "CREATIVE_CHANGED");
      assert.equal((await pool.query('SELECT COUNT(*)::int AS c FROM "MarketingProviderReceipt"')).rows[0].c, receiptsBeforeEdit);
      const staleDecisionAfterEdit = await app.inject({
        method: "POST",
        url: `/api/marketing/reviews/${editReviewId}/decision`,
        headers: owner,
        payload: { decision: "approve", expectedRevision: 2 },
      });
      assert.equal(staleDecisionAfterEdit.statusCode, 409, staleDecisionAfterEdit.body);
      // Resubmit and approve the edited creative, then schedule the same time again.
      const editResubmit = await app.inject({
        method: "POST",
        url: `/api/marketing/reviews/${editReviewId}/decision`,
        headers: member,
        payload: { decision: "resubmit", expectedRevision: 2 },
      });
      assert.equal(editResubmit.statusCode, 200, editResubmit.body);
      assert.equal(editResubmit.json().review.status, "NEEDS_REVIEW");
      const editApprove = await app.inject({
        method: "POST",
        url: `/api/marketing/reviews/${editReviewId}/decision`,
        headers: owner,
        payload: { decision: "approve", expectedRevision: 3 },
      });
      assert.equal(editApprove.statusCode, 200, editApprove.body);
      const editRescheduled = await app.inject({
        method: "POST",
        url: "/api/marketing/posts/post-edit-stale/schedule",
        headers: { ...owner, "idempotency-key": "edit-stale-schedule-2" },
        payload: editScheduleBody,
      });
      assert.equal(editRescheduled.statusCode, 201, editRescheduled.body);
      assert.notEqual(editRescheduled.json().occurrence.id, oldOccurrence.id);
      assert.equal(editRescheduled.json().idempotent, undefined);
      assert.equal(editRescheduled.json().occurrence.jobs[0].status, "QUEUED");
      assert.equal(
        (await pool.query('SELECT COUNT(*)::int AS c FROM "MarketingOccurrence" WHERE "postId"=$1', ["post-edit-stale"])).rows[0].c,
        2,
      );
      // Old held schedule remains held; new occurrence dispatches once.
      const editDispatched = await app.inject({
        method: "POST",
        url: `/api/marketing/occurrences/${editRescheduled.json().occurrence.id}/dispatch`,
        headers: owner,
      });
      assert.equal(editDispatched.statusCode, 200, editDispatched.body);
      assert.equal(editDispatched.json().occurrence.jobs[0].status, "PUBLISHED");
      assert.equal(editDispatched.json().providerCalls.length, 1);
      assert.equal(
        (await pool.query('SELECT status FROM "MarketingOccurrence" WHERE id=$1', [oldOccurrence.id])).rows[0].status,
        "HELD",
      );

      // ── P5L05: contacts, consent, snapshot, dynamic growth, revocation
      const contactA = await app.inject({
        method: "POST",
        url: "/api/marketing/contacts",
        headers: owner,
        payload: { email: "a@example.test", phone: "+27110000001", fullName: "A", lists: ["vip", "launch"] },
      });
      assert.equal(contactA.statusCode, 201, contactA.body);
      const contactB = await app.inject({
        method: "POST",
        url: "/api/marketing/contacts",
        headers: owner,
        payload: { email: "b@example.test", lists: ["launch"] },
      });
      const contactC = await app.inject({
        method: "POST",
        url: "/api/marketing/contacts",
        headers: owner,
        payload: { email: "c@example.test", lists: ["vip"], consentStatus: "OPTED_OUT" },
      });
      const contactD = await app.inject({
        method: "POST",
        url: "/api/marketing/contacts",
        headers: owner,
        payload: { email: "d@example.test", lists: ["vip"], excluded: true },
      });
      assert.equal((await app.inject({ method: "POST", url: "/api/marketing/contacts", headers: owner, payload: { email: "a@example.test" } })).statusCode, 409);
      const snapshotResp = await app.inject({
        method: "POST",
        url: "/api/marketing/audience/snapshots",
        headers: owner,
        payload: { channel: "email", criteria: { lists: ["vip", "launch"] } },
      });
      assert.equal(snapshotResp.statusCode, 201, snapshotResp.body);
      const snapshot = snapshotResp.json();
      assert.equal(snapshot.summary.uniqueCount, 4);
      assert.equal(snapshot.summary.eligibleCount, 2);
      assert.equal(snapshot.summary.reasons.OPTED_OUT, 1);
      assert.equal(snapshot.summary.reasons.MANUALLY_EXCLUDED, 1);
      // Manual exclusion did not alter global consent.
      assert.equal(
        (await pool.query('SELECT "consentStatus" FROM "MarketingContact" WHERE email=$1', ["d@example.test"])).rows[0].consentStatus,
        "OPTED_IN",
      );
      // Add new contact after snapshot -> outside until explicit confirmation.
      await app.inject({
        method: "POST",
        url: "/api/marketing/contacts",
        headers: owner,
        payload: { email: "late@example.test", lists: ["vip"] },
      });
      const recheck = await app.inject({
        method: "POST",
        url: `/api/marketing/audience/snapshots/${snapshot.snapshot.id}/recheck`,
        headers: owner,
        payload: {},
      });
      assert.equal(recheck.statusCode, 200, recheck.body);
      assert.equal(recheck.json().requiresConfirmation, true);
      assert.equal(recheck.json().added, 0);
      assert.equal(recheck.json().outsideSnapshot.length, 1);
      const confirm = await app.inject({
        method: "POST",
        url: `/api/marketing/audience/snapshots/${snapshot.snapshot.id}/recheck`,
        headers: owner,
        payload: { confirmDynamic: true },
      });
      assert.equal(confirm.json().added, 1);
      // Opt out after snapshot -> recheck marks ineligible; dispatch will skip.
      const optedOut = await app.inject({
        method: "PATCH",
        url: `/api/marketing/contacts/${contactA.json().contact.id}`,
        headers: { ...owner, "if-match": "1" },
        payload: { consentStatus: "OPTED_OUT" },
      });
      assert.equal(optedOut.statusCode, 200, optedOut.body);
      assert.equal(optedOut.json().contact.consentStatus, "OPTED_OUT");
      const recheckOptout = await app.inject({
        method: "POST",
        url: `/api/marketing/audience/snapshots/${snapshot.snapshot.id}/recheck`,
        headers: owner,
        payload: {},
      });
      assert.ok(recheckOptout.json().changed.some((c: { contactId: string }) => c.contactId === contactA.json().contact.id));
      // Wrong workspace contact access denied.
      assert.equal((await app.inject({ url: `/api/marketing/audience/snapshots/${snapshot.snapshot.id}`, headers: foreign })).statusCode, 404);

      // ── P5L07: preflight blocks and schedule creates durable jobs without provider calls
      const expiredPost = await insertPost(pool, { id: "post-expired", accountId: "ig-expired" });
      await app.inject({
        method: "POST",
        url: `/api/marketing/posts/${expiredPost}/reviews`,
        headers: owner,
        payload: {},
      });
      const expiredPreflight = await app.inject({
        method: "POST",
        url: `/api/marketing/posts/${expiredPost}/preflight`,
        headers: owner,
        payload: { scheduledFor: "2030-01-01T12:00:00.000Z" },
      });
      assert.ok(expiredPreflight.json().blockers.some((b: { code: string }) => b.code === "CONNECTION_NOT_CONNECTED"));
      // Approve expired post review then verify schedule still blocked by expired connection.
      const expiredReviewId = expiredPreflight.json().reviewId ?? null;
      assert.ok(expiredReviewId);
      await app.inject({
        method: "POST",
        url: `/api/marketing/reviews/${expiredReviewId}/decision`,
        headers: owner,
        payload: { decision: "approve" },
      });
      const blockedSchedule = await app.inject({
        method: "POST",
        url: `/api/marketing/posts/${expiredPost}/schedule`,
        headers: owner,
        payload: { scheduledFor: "2030-01-01T12:00:00.000Z" },
      });
      assert.equal(blockedSchedule.statusCode, 422, blockedSchedule.body);
      assert.equal(
        (await pool.query('SELECT COUNT(*)::int AS c FROM "MarketingOccurrence" WHERE "postId"=$1', [expiredPost])).rows[0].c,
        0,
      );

      // Schedule post-1 (approved) -> one occurrence + one job, zero receipts/provider calls.
      const preflightOk = await app.inject({
        method: "POST",
        url: "/api/marketing/posts/post-1/preflight",
        headers: owner,
        payload: { scheduledFor: "2030-01-01T12:00:00.000Z" },
      });
      assert.equal(preflightOk.json().ok, true, preflightOk.body);
      const receiptsBeforeSchedule = (await pool.query('SELECT COUNT(*)::int AS c FROM "MarketingProviderReceipt"')).rows[0].c;
      const scheduleBody = { scheduledFor: "2030-01-01T12:00:00.000Z", timezone: "Africa/Johannesburg", campaignId: campaign.id };
      const scheduled = await app.inject({
        method: "POST",
        url: "/api/marketing/posts/post-1/schedule",
        headers: { ...owner, "idempotency-key": "schedule-1" },
        payload: scheduleBody,
      });
      assert.equal(scheduled.statusCode, 201, scheduled.body);
      const occurrence = scheduled.json().occurrence;
      assert.equal(occurrence.jobs.length, 1);
      assert.equal(occurrence.jobs[0].status, "QUEUED");
      assert.equal((await pool.query('SELECT COUNT(*)::int AS c FROM "MarketingProviderReceipt"')).rows[0].c, receiptsBeforeSchedule);
      // Idempotent replay does not create extra occurrence/job.
      const scheduleReplay = await app.inject({
        method: "POST",
        url: "/api/marketing/posts/post-1/schedule",
        headers: { ...owner, "idempotency-key": "schedule-1" },
        payload: scheduleBody,
      });
      assert.equal(scheduleReplay.statusCode, 200, scheduleReplay.body);
      assert.equal(scheduleReplay.json().idempotent, true);
      assert.equal(
        (await pool.query('SELECT COUNT(*)::int AS c FROM "MarketingOccurrence" WHERE "postId"=$1', ["post-1"])).rows[0].c,
        1,
      );
      assert.equal(
        (await pool.query('SELECT COUNT(*)::int AS c FROM "MarketingDeliveryJob" WHERE "postId"=$1', ["post-1"])).rows[0].c,
        1,
      );
      // Wrong workspace dispatch denied.
      assert.equal(
        (await app.inject({ method: "POST", url: `/api/marketing/occurrences/${occurrence.id}/dispatch`, headers: foreign })).statusCode,
        404,
      );

      // Concurrent review submission and concurrent schedule submit each yield one accepted record.
      await insertPost(pool, { id: "post-concurrent", content: "Concurrent submit" });
      const reviewRace = await Promise.all([
        app.inject({ method: "POST", url: "/api/marketing/posts/post-concurrent/reviews", headers: owner, payload: {} }),
        app.inject({ method: "POST", url: "/api/marketing/posts/post-concurrent/reviews", headers: owner, payload: {} }),
      ]);
      assert.deepEqual(reviewRace.map((r) => r.statusCode).sort(), [201, 201]);
      assert.equal(reviewRace[0].json().review.id, reviewRace[1].json().review.id);
      assert.equal(
        (await pool.query('SELECT COUNT(*)::int AS c FROM "MarketingReview" WHERE "postId"=$1', ["post-concurrent"])).rows[0].c,
        1,
      );
      const concurrentReviewId = reviewRace[0].json().review.id;
      await app.inject({
        method: "POST",
        url: `/api/marketing/reviews/${concurrentReviewId}/decision`,
        headers: owner,
        payload: { decision: "approve" },
      });
      const concurrentBody = {
        scheduledFor: "2030-01-06T12:00:00.000Z",
        timezone: "UTC",
      };
      const scheduleRace = await Promise.all([
        app.inject({
          method: "POST",
          url: "/api/marketing/posts/post-concurrent/schedule",
          headers: { ...owner, "idempotency-key": "schedule-race" },
          payload: concurrentBody,
        }),
        app.inject({
          method: "POST",
          url: "/api/marketing/posts/post-concurrent/schedule",
          headers: { ...owner, "idempotency-key": "schedule-race" },
          payload: concurrentBody,
        }),
      ]);
      assert.ok(scheduleRace.every((r) => [200, 201].includes(r.statusCode)), scheduleRace.map((r) => r.body).join(" | "));
      assert.equal(scheduleRace[0].json().occurrence.id, scheduleRace[1].json().occurrence.id);
      assert.equal(
        (await pool.query('SELECT COUNT(*)::int AS c FROM "MarketingOccurrence" WHERE "postId"=$1', ["post-concurrent"])).rows[0].c,
        1,
      );
      assert.equal(
        (await pool.query('SELECT COUNT(*)::int AS c FROM "MarketingDeliveryJob" WHERE "postId"=$1', ["post-concurrent"])).rows[0].c,
        1,
      );
      // Different idempotency keys with the same operation still converge on one occurrence.
      await insertPost(pool, { id: "post-concurrent-2", content: "Concurrent submit 2" });
      const review2 = await app.inject({ method: "POST", url: "/api/marketing/posts/post-concurrent-2/reviews", headers: owner, payload: {} });
      await app.inject({
        method: "POST",
        url: `/api/marketing/reviews/${review2.json().review.id}/decision`,
        headers: owner,
        payload: { decision: "approve" },
      });
      const scheduleRace2 = await Promise.all([
        app.inject({
          method: "POST",
          url: "/api/marketing/posts/post-concurrent-2/schedule",
          headers: { ...owner, "idempotency-key": "schedule-race-a" },
          payload: { scheduledFor: "2030-01-07T12:00:00.000Z", timezone: "UTC" },
        }),
        app.inject({
          method: "POST",
          url: "/api/marketing/posts/post-concurrent-2/schedule",
          headers: { ...owner, "idempotency-key": "schedule-race-b" },
          payload: { scheduledFor: "2030-01-07T12:00:00.000Z", timezone: "UTC" },
        }),
      ]);
      assert.ok(scheduleRace2.every((r) => [200, 201].includes(r.statusCode)), scheduleRace2.map((r) => r.body).join(" | "));
      assert.equal(scheduleRace2[0].json().occurrence.id, scheduleRace2[1].json().occurrence.id);
      assert.equal(
        (await pool.query('SELECT COUNT(*)::int AS c FROM "MarketingOccurrence" WHERE "postId"=$1', ["post-concurrent-2"])).rows[0].c,
        1,
      );
      assert.equal(
        (await pool.query('SELECT COUNT(*)::int AS c FROM "MarketingDeliveryJob" WHERE "postId"=$1', ["post-concurrent-2"])).rows[0].c,
        1,
      );

      // ── P5L03 over-limit meter: dispatch blocks before any provider call
      const meterBillingFixture = await startBillingFixture();
      const savedMeterEnv = {
        url: process.env.BILLING_SERVICE_URL,
        secret: process.env.BILLING_SERVICE_SECRET,
        snapshot: process.env.BILLING_SNAPSHOT_SECRET,
      };
      try {
        process.env.BILLING_SERVICE_URL = meterBillingFixture.url;
        process.env.BILLING_SERVICE_SECRET = TEST_BILLING_SECRET;
        process.env.BILLING_SNAPSHOT_SECRET = TEST_SNAPSHOT_SECRET;
        await insertPost(pool, { id: "post-atlimit", orgId: "meter-at-limit", accountId: "ig-atlimit", userId: "atlimit" });
        const atlimitReview = await app.inject({
          method: "POST",
          url: "/api/marketing/posts/post-atlimit/reviews",
          headers: atlimit,
          payload: {},
        });
        assert.equal(atlimitReview.statusCode, 201, atlimitReview.body);
        assert.equal(
          (await app.inject({
            method: "POST",
            url: `/api/marketing/reviews/${atlimitReview.json().review.id}/decision`,
            headers: atlimit,
            payload: { decision: "approve" },
          })).statusCode,
          200,
        );
        const atlimitScheduled = await app.inject({
          method: "POST",
          url: "/api/marketing/posts/post-atlimit/schedule",
          headers: atlimit,
          payload: { scheduledFor: "2030-01-08T12:00:00.000Z" },
        });
        assert.equal(atlimitScheduled.statusCode, 201, atlimitScheduled.body);
        const atlimitDispatch = await app.inject({
          method: "POST",
          url: `/api/marketing/occurrences/${atlimitScheduled.json().occurrence.id}/dispatch`,
          headers: atlimit,
        });
        assert.equal(atlimitDispatch.statusCode, 403, atlimitDispatch.body);
        assert.match(atlimitDispatch.body, /monthly limit/i);
        assert.equal(
          (await pool.query('SELECT COUNT(*)::int AS c FROM "MarketingProviderReceipt" WHERE "orgId"=$1', ["meter-at-limit"])).rows[0].c,
          0,
        );
        await insertPost(pool, { id: "post-meter-record" });
        const recordReview = await app.inject({
          method: "POST",
          url: "/api/marketing/posts/post-meter-record/reviews",
          headers: owner,
          payload: {},
        });
        assert.equal(recordReview.statusCode, 201, recordReview.body);
        assert.equal(
          (await app.inject({
            method: "POST",
            url: `/api/marketing/reviews/${recordReview.json().review.id}/decision`,
            headers: owner,
            payload: { decision: "approve" },
          })).statusCode,
          200,
        );
        const recordScheduled = await app.inject({
          method: "POST",
          url: "/api/marketing/posts/post-meter-record/schedule",
          headers: owner,
          payload: { scheduledFor: "2030-01-09T12:00:00.000Z" },
        });
        assert.equal(recordScheduled.statusCode, 201, recordScheduled.body);
        const recordOccurrence = recordScheduled.json().occurrence;
        const recordDispatch = await app.inject({
          method: "POST",
          url: `/api/marketing/occurrences/${recordOccurrence.id}/dispatch`,
          headers: owner,
        });
        assert.equal(recordDispatch.statusCode, 200, recordDispatch.body);
        assert.equal(recordDispatch.json().providerCalls.length, 1);
        const recordUsage = await pool.query(
          'SELECT "meterKey","sourceType","metadata" FROM "BillingUsageOutbox" WHERE "idempotencyKey"=$1',
          [`marketing-occurrence-publish:${recordOccurrence.id}`],
        );
        assert.equal(recordUsage.rowCount, 1);
        assert.equal(recordUsage.rows[0].meterKey, "social_publishes");
        assert.equal(
          [...meterBillingFixture.state.reservations.values()].filter(
            (entry) =>
              entry.tenantId === "org" &&
              entry.meterKey === "social_publishes" &&
              entry.status === "committed",
          ).length,
          1,
        );
      } finally {
        if (savedMeterEnv.url === undefined) delete process.env.BILLING_SERVICE_URL;
        else process.env.BILLING_SERVICE_URL = savedMeterEnv.url;
        if (savedMeterEnv.secret === undefined) delete process.env.BILLING_SERVICE_SECRET;
        else process.env.BILLING_SERVICE_SECRET = savedMeterEnv.secret;
        if (savedMeterEnv.snapshot === undefined) delete process.env.BILLING_SNAPSHOT_SECRET;
        else process.env.BILLING_SNAPSHOT_SECRET = savedMeterEnv.snapshot;
        await meterBillingFixture.close();
      }

      // ── P5L08: fake provider dispatch, dedupe, retry/hold/reconcile/revocation
      const dispatched = await app.inject({
        method: "POST",
        url: `/api/marketing/occurrences/${occurrence.id}/dispatch`,
        headers: owner,
      });
      assert.equal(dispatched.statusCode, 200, dispatched.body);
      assert.equal(dispatched.json().providerCalls.length, 1);
      assert.equal(dispatched.json().occurrence.jobs[0].status, "PUBLISHED");
      assert.match(dispatched.json().occurrence.jobs[0].externalPostId, /^fake_instagram_/);
      const jobReceiptCount = async () =>
        (await pool.query('SELECT COUNT(*)::int AS c FROM "MarketingProviderReceipt" WHERE "jobId"=$1', [occurrence.jobs[0].id])).rows[0].c as number;
      assert.equal(await jobReceiptCount(), 1);
      const redispatch = await app.inject({
        method: "POST",
        url: `/api/marketing/occurrences/${occurrence.id}/dispatch`,
        headers: owner,
      });
      assert.equal(redispatch.json().providerCalls.length, 0);
      assert.equal(await jobReceiptCount(), 1);
      assert.equal(
        (await app.inject({ method: "POST", url: `/api/marketing/jobs/${occurrence.jobs[0].id}/retry`, headers: owner })).statusCode,
        409,
      );

      // Mixed outcomes: failure retry, uncertain hold + reconcile, revoked connection held.
      await insertPost(pool, { id: "post-mixed", content: "Mixed outcomes" });
      await app.inject({ method: "POST", url: "/api/marketing/posts/post-mixed/reviews", headers: owner, payload: {} });
      const mixedReview = (await app.inject({ url: "/api/marketing/reviews?postId=post-mixed", headers: owner })).json().reviews[0];
      await app.inject({
        method: "POST",
        url: `/api/marketing/reviews/${mixedReview.id}/decision`,
        headers: owner,
        payload: { decision: "approve" },
      });
      const mixedScheduled = await app.inject({
        method: "POST",
        url: "/api/marketing/posts/post-mixed/schedule",
        headers: owner,
        payload: {
          scheduledFor: "2030-01-02T12:00:00.000Z",
          targets: [
            { platform: "INSTAGRAM", accountId: "ig-ok", variantId: "var_post-mixed", boundHandle: "@studio.north", boundExternalId: "ig_1" },
          ],
          simulateOutcome: "FAIL",
        },
      });
      assert.equal(mixedScheduled.statusCode, 201, mixedScheduled.body);
      const mixedOcc = mixedScheduled.json().occurrence;
      const mixedDispatch = await app.inject({ method: "POST", url: `/api/marketing/occurrences/${mixedOcc.id}/dispatch`, headers: owner });
      assert.equal(mixedDispatch.json().occurrence.jobs[0].status, "FAILED");
      assert.equal(mixedDispatch.json().providerCalls.length, 1);
      const retried = await app.inject({ method: "POST", url: `/api/marketing/jobs/${mixedOcc.jobs[0].id}/retry`, headers: owner });
      assert.equal(retried.statusCode, 200, retried.body);
      assert.equal(retried.json().job.status, "QUEUED");
      // Clear simulate failure and redispatch -> succeeds with same job ID and one receipt.
      await pool.query(`UPDATE "MarketingDeliveryJob" SET metadata=metadata-'simulateOutcome' WHERE id=$1`, [mixedOcc.jobs[0].id]);
      const mixedRetryDispatch = await app.inject({ method: "POST", url: `/api/marketing/occurrences/${mixedOcc.id}/dispatch`, headers: owner });
      assert.equal(mixedRetryDispatch.json().occurrence.jobs[0].status, "PUBLISHED");
      assert.equal(mixedRetryDispatch.json().occurrence.jobs[0].id, mixedOcc.jobs[0].id);
      const mixedReceipts = await pool.query(
        'SELECT status,"externalId" FROM "MarketingProviderReceipt" WHERE "jobId"=$1',
        [mixedOcc.jobs[0].id],
      );
      assert.equal(mixedReceipts.rowCount, 1);
      assert.equal(mixedReceipts.rows[0].status, "CONFIRMED");
      assert.match(String(mixedReceipts.rows[0].externalId), /^fake_instagram_/);

      await insertPost(pool, { id: "post-uncertain", content: "Uncertain" });
      await app.inject({ method: "POST", url: "/api/marketing/posts/post-uncertain/reviews", headers: owner, payload: {} });
      const uncertainReview = (await app.inject({ url: "/api/marketing/reviews?postId=post-uncertain", headers: owner })).json().reviews[0];
      await app.inject({ method: "POST", url: `/api/marketing/reviews/${uncertainReview.id}/decision`, headers: owner, payload: { decision: "approve" } });
      const uncertainScheduled = await app.inject({
        method: "POST",
        url: "/api/marketing/posts/post-uncertain/schedule",
        headers: owner,
        payload: { scheduledFor: "2030-01-03T12:00:00.000Z", simulateOutcome: "UNCERTAIN" },
      });
      const uncertainOcc = uncertainScheduled.json().occurrence;
      const uncertainDispatch = await app.inject({ method: "POST", url: `/api/marketing/occurrences/${uncertainOcc.id}/dispatch`, headers: owner });
      assert.equal(uncertainDispatch.json().occurrence.jobs[0].status, "HELD");
      assert.equal(uncertainDispatch.json().occurrence.jobs[0].errorCode, "UNCERTAIN_ACK");
      assert.equal(
        (await app.inject({ method: "POST", url: `/api/marketing/jobs/${uncertainOcc.jobs[0].id}/retry`, headers: owner })).statusCode,
        409,
      );
      // Uncertain held work is excluded from confirmed totals until reconciled.
      const beforeReconcile = await app.inject({ url: "/api/marketing/insights?postId=post-uncertain", headers: owner });
      assert.equal(beforeReconcile.json().totals.confirmedDelivery, 0);
      assert.equal(beforeReconcile.json().stale, true);
      const reconciled = await app.inject({
        method: "POST",
        url: `/api/marketing/jobs/${uncertainOcc.jobs[0].id}/reconcile`,
        headers: owner,
        payload: { outcome: "confirmed", externalId: "reconciled-1" },
      });
      assert.equal(reconciled.statusCode, 200, reconciled.body);
      assert.equal(reconciled.json().job.status, "PUBLISHED");

      // Rate-limited dispatch is held, cannot retry directly, reconciles as failed, then retries to one receipt.
      await insertPost(pool, { id: "post-rate-limit", content: "Rate limited" });
      await app.inject({ method: "POST", url: "/api/marketing/posts/post-rate-limit/reviews", headers: owner, payload: {} });
      const rateReview = (await app.inject({ url: "/api/marketing/reviews?postId=post-rate-limit", headers: owner })).json().reviews[0];
      await app.inject({ method: "POST", url: `/api/marketing/reviews/${rateReview.id}/decision`, headers: owner, payload: { decision: "approve" } });
      const rateScheduled = await app.inject({
        method: "POST",
        url: "/api/marketing/posts/post-rate-limit/schedule",
        headers: owner,
        payload: { scheduledFor: "2030-01-05T12:00:00.000Z", simulateOutcome: "RATE_LIMIT" },
      });
      const rateOcc = rateScheduled.json().occurrence;
      const rateDispatch = await app.inject({ method: "POST", url: `/api/marketing/occurrences/${rateOcc.id}/dispatch`, headers: owner });
      assert.equal(rateDispatch.json().occurrence.jobs[0].status, "HELD");
      assert.equal(rateDispatch.json().occurrence.jobs[0].errorCode, "RATE_LIMITED");
      assert.equal(
        (await app.inject({ method: "POST", url: `/api/marketing/jobs/${rateOcc.jobs[0].id}/retry`, headers: owner })).statusCode,
        409,
      );
      const rateReconciled = await app.inject({
        method: "POST",
        url: `/api/marketing/jobs/${rateOcc.jobs[0].id}/reconcile`,
        headers: owner,
        payload: { outcome: "failed" },
      });
      assert.equal(rateReconciled.statusCode, 200, rateReconciled.body);
      assert.equal(rateReconciled.json().job.status, "FAILED");
      assert.equal(rateReconciled.json().job.errorCode, "RECONCILED_FAILED");
      const rateRetried = await app.inject({ method: "POST", url: `/api/marketing/jobs/${rateOcc.jobs[0].id}/retry`, headers: owner });
      assert.equal(rateRetried.statusCode, 200, rateRetried.body);
      assert.equal(rateRetried.json().job.status, "QUEUED");
      await pool.query(`UPDATE "MarketingDeliveryJob" SET metadata=metadata-'simulateOutcome' WHERE id=$1`, [rateOcc.jobs[0].id]);
      const rateRedispatch = await app.inject({ method: "POST", url: `/api/marketing/occurrences/${rateOcc.id}/dispatch`, headers: owner });
      assert.equal(rateRedispatch.json().occurrence.jobs[0].status, "PUBLISHED");
      const rateReceipts = await pool.query(
        'SELECT status,"externalId" FROM "MarketingProviderReceipt" WHERE "jobId"=$1',
        [rateOcc.jobs[0].id],
      );
      assert.equal(rateReceipts.rowCount, 1);
      assert.equal(rateReceipts.rows[0].status, "CONFIRMED");
      assert.match(String(rateReceipts.rows[0].externalId), /^fake_instagram_/);

      // Revoked connection holds dispatch with zero provider calls.
      await insertPost(pool, { id: "post-revoked", content: "Revoked" });
      await app.inject({ method: "POST", url: "/api/marketing/posts/post-revoked/reviews", headers: owner, payload: {} });
      const revokedReview = (await app.inject({ url: "/api/marketing/reviews?postId=post-revoked", headers: owner })).json().reviews[0];
      await app.inject({ method: "POST", url: `/api/marketing/reviews/${revokedReview.id}/decision`, headers: owner, payload: { decision: "approve" } });
      const revokedScheduled = await app.inject({
        method: "POST",
        url: "/api/marketing/posts/post-revoked/schedule",
        headers: owner,
        payload: { scheduledFor: "2030-01-04T12:00:00.000Z" },
      });
      await pool.query(`UPDATE "SocialChannelConnection" SET status='DISCONNECTED' WHERE id='ig-ok'`);
      const revokedDispatch = await app.inject({
        method: "POST",
        url: `/api/marketing/occurrences/${revokedScheduled.json().occurrence.id}/dispatch`,
        headers: owner,
      });
      assert.equal(revokedDispatch.json().occurrence.jobs[0].status, "HELD");
      assert.equal(revokedDispatch.json().occurrence.jobs[0].errorCode, "CHANNEL_REVOKED");
      assert.equal(revokedDispatch.json().providerCalls.length, 0);
      await pool.query(`UPDATE "SocialChannelConnection" SET status='CONNECTED' WHERE id='ig-ok'`);

      // ── P5L04: lifecycle pause/resume/close with revision safety and idempotency
      const lifecycleCampaign = (await app.inject({
        method: "POST",
        url: "/api/marketing/campaigns",
        headers: owner,
        payload: { name: "Lifecycle campaign", status: "scheduled" },
      })).json().campaign;
      // Attach scheduled post-mixed occurrence to lifecycle campaign by direct update for lifecycle test.
      await pool.query('UPDATE "MarketingOccurrence" SET "campaignId"=$1 WHERE id=$2', [lifecycleCampaign.id, mixedOcc.id]);
      await pool.query('UPDATE "MarketingDeliveryJob" SET "campaignId"=$1 WHERE "occurrenceId"=$2', [lifecycleCampaign.id, mixedOcc.id]);
      const paused = await app.inject({
        method: "POST",
        url: `/api/marketing/campaigns/${lifecycleCampaign.id}/lifecycle`,
        headers: { ...owner, "idempotency-key": "pause-1" },
        payload: { action: "pause", expectedRevision: 1, reason: "Check stock" },
      });
      assert.equal(paused.statusCode, 200, paused.body);
      assert.equal(paused.json().campaign.status, "paused");
      assert.equal(paused.json().campaign.revision, 2);
      assert.equal(paused.json().impact.accepted >= 1, true);
      const pauseReplay = await app.inject({
        method: "POST",
        url: `/api/marketing/campaigns/${lifecycleCampaign.id}/lifecycle`,
        headers: { ...owner, "idempotency-key": "pause-1" },
        payload: { action: "pause", expectedRevision: 1, reason: "Check stock" },
      });
      assert.equal(pauseReplay.json().campaign.revision, 2);
      const staleResume = await app.inject({
        method: "POST",
        url: `/api/marketing/campaigns/${lifecycleCampaign.id}/lifecycle`,
        headers: owner,
        payload: { action: "resume", expectedRevision: 1 },
      });
      assert.equal(staleResume.statusCode, 409, staleResume.body);
      const resumed = await app.inject({
        method: "POST",
        url: `/api/marketing/campaigns/${lifecycleCampaign.id}/lifecycle`,
        headers: owner,
        payload: { action: "resume", expectedRevision: 2 },
      });
      assert.equal(resumed.statusCode, 200, resumed.body);
      assert.equal(resumed.json().campaign.emergencyPaused, false);
      const closed = await app.inject({
        method: "POST",
        url: `/api/marketing/campaigns/${lifecycleCampaign.id}/lifecycle`,
        headers: owner,
        payload: { action: "close", expectedRevision: 3, note: "Season complete" },
      });
      assert.equal(closed.statusCode, 200, closed.body);
      assert.equal(closed.json().campaign.status, "completed");
      assert.equal(closed.json().campaign.closureNote, "Season complete");

      // ── P5L09: outcomes and reconciled insights
      const order = await app.inject({
        method: "POST",
        url: "/api/marketing/outcomes",
        headers: owner,
        payload: { dedupeKey: "order-1", type: "order", status: "CONFIRMED", campaignId: campaign.id, postId: "post-1", amountMinor: 25000, currency: "ZAR", occurredAt: "2029-12-20T10:00:00.000Z" },
      });
      assert.equal(order.statusCode, 201, order.body);
      const orderReplay = await app.inject({
        method: "POST",
        url: "/api/marketing/outcomes",
        headers: owner,
        payload: { dedupeKey: "order-1", type: "order", status: "CONFIRMED", campaignId: campaign.id, postId: "post-1", amountMinor: 25000, currency: "ZAR", occurredAt: "2029-12-20T10:00:00.000Z" },
      });
      assert.equal(orderReplay.json().idempotent, true);
      await app.inject({
        method: "POST",
        url: "/api/marketing/outcomes",
        headers: owner,
        payload: { dedupeKey: "booking-1", type: "booking", status: "CONFIRMED", campaignId: campaign.id, postId: "post-1", amountMinor: 10000, currency: "ZAR", occurredAt: "2029-12-20T11:00:00.000Z" },
      });
      await app.inject({
        method: "POST",
        url: "/api/marketing/outcomes",
        headers: owner,
        payload: { dedupeKey: "refund-1", type: "refund", status: "CONFIRMED", campaignId: campaign.id, postId: "post-1", amountMinor: 5000, currency: "ZAR", occurredAt: "2029-12-20T12:00:00.000Z" },
      });
      await app.inject({
        method: "POST",
        url: "/api/marketing/outcomes",
        headers: owner,
        payload: { dedupeKey: "inferred-1", type: "order", status: "INFERRED", campaignId: campaign.id, postId: "post-1", amountMinor: 99900, currency: "ZAR", occurredAt: "2029-12-20T12:00:00.000Z" },
      });
      const insights = await app.inject({
        url: `/api/marketing/insights?campaignId=${campaign.id}&postId=post-1&from=2029-12-01T00:00:00.000Z&to=2030-01-31T00:00:00.000Z&timezone=Africa%2FJohannesburg`,
        headers: owner,
      });
      assert.equal(insights.statusCode, 200, insights.body);
      const body = insights.json();
      assert.equal(body.availability, "available");
      assert.equal(body.totals.confirmedDelivery, 1);
      assert.equal(body.totals.netRevenueMinor, 30000);
      assert.equal(body.totals.confirmedRevenueMinor, 30000);
      assert.equal(body.totals.inferredRevenueMinor, 99900);
      assert.equal(body.period.timezone, "Africa/Johannesburg");
      assert.equal(body.byPostId["post-1"].netRevenueMinor, 30000);
      // Date-only ranges use local day boundaries in the requested timezone.
      const dateOnlyInsights = await app.inject({
        url: `/api/marketing/insights?campaignId=${campaign.id}&postId=post-1&from=2029-12-20&to=2029-12-20&timezone=Africa%2FJohannesburg`,
        headers: owner,
      });
      assert.equal(dateOnlyInsights.statusCode, 200, dateOnlyInsights.body);
      assert.equal(dateOnlyInsights.json().period.timezone, "Africa/Johannesburg");
      assert.equal(dateOnlyInsights.json().totals.confirmedDelivery, 1);
      assert.equal(dateOnlyInsights.json().totals.netRevenueMinor, 30000);
      assert.equal(dateOnlyInsights.json().totals.inferredRevenueMinor, 99900);
      const emptyInsights = await app.inject({ url: "/api/marketing/insights?postId=does-not-exist", headers: owner });
      assert.equal(emptyInsights.json().availability, "unavailable");
      assert.equal(emptyInsights.json().byPostId["does-not-exist"].confirmedDelivery, null);
      const csv = await app.inject({
        url: `/api/marketing/insights/export?campaignId=${campaign.id}&postId=post-1&from=2029-12-01T00:00:00.000Z&to=2030-01-31T00:00:00.000Z&timezone=Africa%2FJohannesburg`,
        headers: owner,
      });
      assert.equal(csv.statusCode, 200);
      assert.match(csv.headers["content-type"] as string, /text\/csv/);
      assert.match(csv.body, /post-1/);
      assert.match(csv.body, /30000/);
      assert.equal((await app.inject({ url: `/api/marketing/insights?campaignId=${campaign.id}`, headers: foreign })).json().availability, "unavailable");
      // Wrong-workspace denial across contact, review and schedule routes.
      const foreignContact = await app.inject({
        method: "POST",
        url: "/api/marketing/contacts",
        headers: foreign,
        payload: { email: "foreign-contact@example.test" },
      });
      assert.equal(foreignContact.statusCode, 201, foreignContact.body);
      assert.equal(
        (await app.inject({
          method: "PATCH",
          url: `/api/marketing/contacts/${foreignContact.json().contact.id}`,
          headers: { ...owner, "if-match": "1" },
          payload: { fullName: "Cross-tenant overwrite" },
        })).statusCode,
        404,
      );
      assert.equal(
        (await app.inject({ url: `/api/marketing/reviews/${editReviewId}`, headers: foreign })).statusCode,
        404,
      );
      assert.equal(
        (await app.inject({
          method: "POST",
          url: `/api/marketing/posts/post-edit-stale/schedule`,
          headers: { ...foreign, "idempotency-key": "foreign-schedule" },
          payload: editScheduleBody,
        })).statusCode,
        404,
      );
      assert.equal(
        (await app.inject({
          method: "POST",
          url: `/api/marketing/reviews/${editReviewId}/decision`,
          headers: foreign,
          payload: { decision: "approve" },
        })).statusCode,
        404,
      );
      assert.equal(
        (await app.inject({ url: `/api/marketing/contacts`, headers: foreign })).json().contacts.length,
        1,
      );

      // ── Restart persistence: close app/pool, reopen against same migrated schema.
      await app.close();
      await pool.end();
      pool = new pg.Pool({
        connectionString: url,
        options: `-c search_path=${fixture.schema} -c timezone=UTC`,
      });
      app = await buildApp({ pool, config }, [registerMarketingRoutes, registerSocialRoutes]);
      const afterRestart = await app.inject({ url: `/api/marketing/campaigns/${campaign.id}`, headers: owner });
      assert.equal(afterRestart.statusCode, 200, afterRestart.body);
      assert.equal(afterRestart.json().campaign.name, "Cold brew launch");
      const jobsAfterRestart = (await app.inject({ url: "/api/marketing/jobs", headers: owner })).json().jobs;
      const mixedJob = jobsAfterRestart.find((job: { id: string }) => job.id === mixedOcc.jobs[0].id);
      assert.equal(mixedJob.status, "PUBLISHED");
      assert.equal((await pool.query('SELECT COUNT(*)::int AS c FROM "MarketingProviderReceipt"')).rows[0].c >= 2, true);
      const snapshotAfterRestart = await app.inject({
        url: `/api/marketing/audience/snapshots/${snapshot.snapshot.id}`,
        headers: owner,
      });
      assert.equal(snapshotAfterRestart.statusCode, 200, snapshotAfterRestart.body);
      assert.equal(snapshotAfterRestart.json().snapshot.members.length, 5);
      await app.close();
    } finally {
      await fixture.close();
    }
  },
);
