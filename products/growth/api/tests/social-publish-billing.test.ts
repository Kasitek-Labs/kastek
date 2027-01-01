import test from "node:test";
import assert from "node:assert/strict";
import { isolatedDatabase } from "./helpers/database-fixture.js";
import { installPgTimestampParsers } from "../src/db.js";
import { readConfig } from "../src/config.js";
import { encryptSocialSecret } from "../src/integrations/crypto.js";
import {
  createSocialPostIdempotent,
  getSocialPost,
} from "../src/services/social/posts.js";
import {
  executeSocialPublishJob,
  processDueSocialPublishJobs,
} from "../src/services/social/publishing.js";
import { runSocialPublishing } from "../src/workers/social-publishing.js";
import {
  startBillingFixture,
  TEST_BILLING_SECRET,
  TEST_SNAPSHOT_SECRET,
} from "./support/billing-test-server.js";

const database = process.env.CORE_SOCIAL_RECOVERY_TEST_DATABASE_URL;
const TABLES = [
  "SocialPost",
  "SocialPostVariant",
  "SocialPublishJob",
  "SocialPostMedia",
  "ContentMediaAsset",
  "SocialChannelConnection",
  "BillingUsageOutbox",
  "SocialWebhookEvent",
  "SocialPublishBatch",
  "SocialPublishBatchItem",
] as const;

let fixture: Awaited<ReturnType<typeof startBillingFixture>> | undefined;
const savedEnv = new Map<string, string | undefined>();
test.before(async () => {
  if (!process.env.BILLING_SERVICE_URL) {
    fixture = await startBillingFixture();
    for (const [key, value] of Object.entries({
      BILLING_SERVICE_URL: fixture.url,
      BILLING_SERVICE_SECRET: TEST_BILLING_SECRET,
      BILLING_SNAPSHOT_SECRET: TEST_SNAPSHOT_SECRET,
    })) {
      savedEnv.set(key, process.env[key]);
      process.env[key] = value;
    }
  }
});
test.after(async () => {
  if (!fixture) return;
  await fixture.close();
  for (const [key, value] of savedEnv) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function publishFetch(
  calls: { count: number },
  id = "provider-confirmed-post",
): typeof fetch {
  return async () => {
    calls.count++;
    return new Response(
      JSON.stringify({ data: { id, text: "scheduled content" } }),
    );
  };
}

async function fixtureDatabase(prefix: string) {
  installPgTimestampParsers();
  const db = await isolatedDatabase(database!, prefix, [...TABLES]);
  const config = readConfig({
    DATABASE_URL: database!,
    SOCIAL_TOKEN_ENCRYPTION_KEY: "isolated-publish-billing-fixture",
  });
  await db.pool.query(
    'ALTER TABLE "SocialPost" ALTER COLUMN channels DROP DEFAULT; ALTER TABLE "SocialPost" ALTER COLUMN channels TYPE "SocialPlatform"[] USING channels::text[]::"SocialPlatform"[]',
  );
  const encrypted = encryptSocialSecret(config, "synthetic-provider-token");
  await db.pool.query(
    `INSERT INTO "SocialChannelConnection"(id,"userId","orgId",platform,status,"displayName","externalAccountId","accessToken",metadata,"updatedAt")
     VALUES('x','user',$1,'X','CONNECTED','Synthetic','synthetic-x',$2,'{}',NOW())`,
    ["org", encrypted],
  );
  return { db, config, encrypted };
}

async function queuedPost(pool: import("pg").Pool, org: string, key: string) {
  await pool.query(
    `INSERT INTO "SocialChannelConnection"(id,"userId","orgId",platform,status,"displayName","externalAccountId","accessToken",metadata,"updatedAt")
     VALUES('x-'||$1,'user',$2,'X','CONNECTED','Synthetic','synthetic-x',$3,'{}',NOW())
     ON CONFLICT (id) DO NOTHING`,
    [key, org, encryptSocialSecret(readConfig({ DATABASE_URL: database!, SOCIAL_TOKEN_ENCRYPTION_KEY: "isolated-publish-billing-fixture" }), "synthetic-provider-token")],
  );
  const post = await createSocialPostIdempotent(
    pool,
    "user",
    org,
    {
      content: "scheduled content",
      channels: ["X"],
      channelSelections: { X: `x-${key}` },
    },
    `draft-${key}`,
  );
  const jobId = post.publishJobs[0]!.id;
  await pool.query(
    `UPDATE "SocialPublishJob" SET status='QUEUED',"scheduledFor"=NOW()-INTERVAL '1 minute',metadata='{}'::jsonb WHERE id=$1`,
    [jobId],
  );
  return { postId: post.id, jobId };
}

test(
  "scheduled worker rechecks current plan capability and grace policy before provider calls",
  { skip: !database, timeout: 30000 },
  async () => {
    const { db, config } = await fixtureDatabase("social_worker_revoked");
    try {
      const denied = await queuedPost(db.pool, "business", "denied");
      const readOnly = await queuedPost(db.pool, "read-only-org", "readonly");
      const grace = await queuedPost(db.pool, "grace-org", "grace");
      const paid = await queuedPost(db.pool, "paid-org", "paid");
      const calls = { count: 0 };
      let abort!: AbortController;
      const logs: Record<string, unknown>[] = [];
      const completed = Promise.withResolvers<void>();
      abort = new AbortController();
      const worker = runSocialPublishing(
        db.pool,
        { SOCIAL_PUBLISH_POLL_INTERVAL_MS: "60000", SOCIAL_PUBLISH_BATCH_SIZE: "10" },
        {
          info(fields) {
            logs.push(fields);
            if (fields.event === "queue.item.completed") completed.resolve();
          },
          error(fields) {
            logs.push(fields);
          },
        },
        abort.signal,
        { config, fetch: publishFetch(calls) },
      );
      await completed.promise;
      abort.abort();
      await worker;
      assert.equal(calls.count, 2, "only the grace and paid plans reach the provider");
      for (const deniedJob of [denied.jobId, readOnly.jobId]) {
        const row = (
          await db.pool.query(
            'SELECT status::text AS status, metadata FROM "SocialPublishJob" WHERE id=$1',
            [deniedJob],
          )
        ).rows[0];
        assert.equal(row.status, "FAILED");
        assert.notEqual(row.metadata?._kasitek_outcome, "UNKNOWN");
      }
      for (const allowed of [grace.jobId, paid.jobId]) {
        const row = (
          await db.pool.query(
            'SELECT status::text AS status FROM "SocialPublishJob" WHERE id=$1',
            [allowed],
          )
        ).rows[0];
        assert.equal(row.status, "PUBLISHED");
        assert.equal(
          (await getSocialPost(db.pool, allowed === grace.jobId ? "grace-org" : "paid-org", allowed === grace.jobId ? grace.postId : paid.postId))!.status,
          "PUBLISHED",
        );
      }
      assert.equal(
        (
          await db.pool.query(
            'SELECT COUNT(*)::int AS count FROM "BillingUsageOutbox" WHERE "idempotencyKey"=ANY($1::text[])',
            [[`social-publish:${grace.jobId}`, `social-publish:${paid.jobId}`]],
          )
        ).rows[0].count,
        2,
      );
      assert.equal(
        (
          await db.pool.query(
            'SELECT COUNT(*)::int AS count FROM "BillingUsageOutbox" WHERE "idempotencyKey"=ANY($1::text[])',
            [[`social-publish:${denied.jobId}`, `social-publish:${readOnly.jobId}`]],
          )
        ).rows[0].count,
        0,
      );
      if (fixture) {
        for (const allowed of [grace.jobId, paid.jobId]) {
          const reservation = fixture.state.reservations.get(`social-publish:${allowed}`);
          assert.equal(reservation?.status, "committed");
        }
        const usageCalls = fixture.state.requests.filter(
          (request) =>
            request.path === "/internal/usage" &&
            request.body.meterKey === "social_publishes",
        );
        assert.equal(usageCalls.length, 0, "count admissions commit once without a second usage event");
      }
      assert.ok(logs.some((entry) => entry.event === "queue.item.completed"));
    } finally {
      await db.close();
    }
  },
);

test(
  "confirmed publication and usage intent commit together, roll back together and reconcile once without repeating the provider",
  { skip: !database, timeout: 30000 },
  async () => {
    const { db, config } = await fixtureDatabase("social_usage_tx");
    try {
      const { postId, jobId } = await queuedPost(db.pool, "paid-org", "tx");
      await db.pool.query(`
        CREATE FUNCTION fail_social_usage_outbox() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW."idempotencyKey" = 'social-publish:${jobId}' THEN
            RAISE EXCEPTION 'synthetic usage write failure';
          END IF;
          RETURN NEW;
        END $$;
        CREATE TRIGGER fail_social_usage_outbox BEFORE INSERT ON "BillingUsageOutbox"
        FOR EACH ROW EXECUTE FUNCTION fail_social_usage_outbox();
      `);
      const calls = { count: 0 };
      const fetch = publishFetch(calls, "provider-confirmed-tx");
      await processDueSocialPublishJobs(db.pool, 10, { config, fetch });
      assert.equal(calls.count, 1);
      assert.equal(
        (await db.pool.query('SELECT COUNT(*)::int AS count FROM "BillingUsageOutbox"')).rows[0].count,
        0,
      );
      let job = (await getSocialPost(db.pool, "paid-org", postId))!.publishJobs[0]!;
      assert.equal(job.status, "FAILED");
      assert.notEqual(job.status, "PUBLISHED");
      assert.equal(job.external_post_id, "provider-confirmed-tx");
      assert.equal(job.metadata?._kasitek_outcome, "UNKNOWN");
      assert.deepEqual(
        (job.metadata?._kasitek_publish_ambiguity as Record<string, unknown>).state,
        "provider_confirmed",
      );
      assert.equal((await getSocialPost(db.pool, "paid-org", postId))!.status, "PROCESSING");
      if (fixture) {
        const pending = fixture.state.reservations.get(`social-publish:${jobId}`);
        assert.equal(
          pending?.status,
          "pending",
          "ambiguous provider success keeps its count hold for reconciliation",
        );
      }

      await db.pool.query(
        'DROP TRIGGER fail_social_usage_outbox ON "BillingUsageOutbox"; DROP FUNCTION fail_social_usage_outbox();',
      );
      // Worker retry reconciles the saved provider confirmation without another provider call.
      await processDueSocialPublishJobs(db.pool, 10, { config, fetch });
      assert.equal(calls.count, 1, "reconciliation never repeats the provider publication");
      assert.equal(
        (await db.pool.query('SELECT COUNT(*)::int AS count FROM "BillingUsageOutbox" WHERE "idempotencyKey"=$1', [`social-publish:${jobId}`])).rows[0].count,
        1,
      );
      if (fixture) {
        assert.equal(
          fixture.state.reservations.get(`social-publish:${jobId}`)?.status,
          "committed",
        );
        assert.equal(
          fixture.state.requests.filter(
            (request) =>
              request.path === "/internal/counts/release" &&
              request.body.idempotencyKey === `social-publish:${jobId}`,
          ).length,
          0,
          "ambiguous outcome is never blindly released or retried",
        );
      }
      job = (await getSocialPost(db.pool, "paid-org", postId))!.publishJobs[0]!;
      assert.equal(job.status, "PUBLISHED");
      assert.equal(job.external_post_id, "provider-confirmed-tx");
      assert.equal((await getSocialPost(db.pool, "paid-org", postId))!.status, "PUBLISHED");

      // Replaying the successful publication is idempotent and does not duplicate usage.
      const replay = await executeSocialPublishJob(db.pool, jobId, {
        config,
        fetch: async () => {
          throw new Error("published replay must not call the provider");
        },
      });
      assert.equal(replay.status, "PUBLISHED");
      assert.equal(replay.externalPostId, "provider-confirmed-tx");
      assert.equal(calls.count, 1);
      assert.equal(
        (await db.pool.query('SELECT COUNT(*)::int AS count FROM "BillingUsageOutbox" WHERE "idempotencyKey"=$1', [`social-publish:${jobId}`])).rows[0].count,
        1,
      );
      await processDueSocialPublishJobs(db.pool, 10, { config, fetch });
      assert.equal(calls.count, 1);
      assert.equal(
        (await db.pool.query('SELECT COUNT(*)::int AS count FROM "BillingUsageOutbox" WHERE "idempotencyKey"=$1', [`social-publish:${jobId}`])).rows[0].count,
        1,
      );
      if (fixture) {
        const outboxMetadata = (
          await db.pool.query(
            'SELECT metadata FROM "BillingUsageOutbox" WHERE "idempotencyKey"=$1',
            [`social-publish:${jobId}`],
          )
        ).rows[0].metadata as Record<string, unknown>;
        assert.equal(outboxMetadata.billingCountAdmission, true);
        assert.equal(outboxMetadata.countReservationKey, `social-publish:${jobId}`);
        assert.equal(
          fixture.state.requests.filter(
            (request) =>
              request.path === "/internal/counts/commit" &&
              request.body.idempotencyKey === `social-publish:${jobId}`,
          ).length,
          1,
          "outbox commit intent is delivered idempotently once",
        );
      }
    } finally {
      await db.close();
    }
  },
);

test(
  "definitive provider failure releases the count hold and retry admits with a new attempt key",
  { skip: !database, timeout: 30000 },
  async () => {
    if (!fixture) return;
    const { db, config } = await fixtureDatabase("social_count_retry");
    try {
      const { postId, jobId } = await queuedPost(db.pool, "paid-org", "retry");
      let calls = 0;
      const failureFetch: typeof fetch = async () => {
        calls++;
        return new Response(
          JSON.stringify({ detail: "provider rejected the post" }),
          { status: 400 },
        );
      };
      await processDueSocialPublishJobs(db.pool, 10, {
        config,
        fetch: failureFetch,
      });
      assert.equal(calls, 1);
      const failed = (await getSocialPost(db.pool, "paid-org", postId))!.publishJobs[0]!;
      assert.equal(failed.status, "FAILED");
      assert.notEqual(failed.metadata?._kasitek_outcome, "UNKNOWN");
      assert.equal(
        fixture.state.reservations.get(`social-publish:${jobId}`)?.status,
        "released",
      );
      assert.equal(
        (await db.pool.query('SELECT COUNT(*)::int AS count FROM "BillingUsageOutbox"')).rows[0].count,
        0,
      );

      await db.pool.query(
        `UPDATE "SocialPublishJob" SET status='QUEUED',"scheduledFor"=NOW()-INTERVAL '1 minute',"errorMessage"=NULL WHERE id=$1`,
        [jobId],
      );
      await processDueSocialPublishJobs(db.pool, 10, {
        config,
        fetch: publishFetch({ count: 0 }, "retry-confirmed"),
      });
      assert.equal(calls, 1);
      const published = (await getSocialPost(db.pool, "paid-org", postId))!.publishJobs[0]!;
      assert.equal(published.status, "PUBLISHED");
      assert.equal(published.external_post_id, "retry-confirmed");
      assert.equal(
        fixture.state.reservations.get(`social-publish:${jobId}:attempt:2`)?.status,
        "committed",
      );
      assert.equal(
        fixture.state.requests.filter(
          (request) =>
            request.path === "/internal/counts/commit" &&
            request.body.idempotencyKey ===
              `social-publish:${jobId}:attempt:2`,
        ).length,
        1,
      );
    } finally {
      await db.close();
    }
  },
);
