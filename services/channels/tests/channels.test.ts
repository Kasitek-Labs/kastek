import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import pg from "pg";
import type { FastifyInstance } from "fastify";
import {
  CHANNELS_AUTHORITY_HEADER,
  CHANNELS_WEBHOOK_SIGNATURE_HEADER,
  createChannelsAuthority,
  verifyChannelWebhookSignature,
} from "@kasitek-labs/server-support/channels-authority";
import { ChannelsClient } from "@kasitek-labs/server-support/channels-client";
import type { HttpFetch } from "@kasitek-labs/channel-providers";
import { loadConfig, type ChannelsConfig } from "../src/config.js";
import { buildApi } from "../src/api.js";
import { createPool } from "../src/db.js";
import { migrate } from "../src/migrate-main.js";
import { verifyMetaHubSignature } from "../src/webhooks.js";
import { runWorkerTick } from "../src/worker.js";

const databaseUrl = process.env.CHANNELS_TEST_DATABASE_URL;
const skip = databaseUrl
  ? false
  : "Set CHANNELS_TEST_DATABASE_URL to a disposable PostgreSQL database";

const INTERNAL_SECRET = "channels-test-internal-secret-00000000000";
const ENCRYPTION_KEY = "channels-test-encryption-key-000000000000";
const WEBHOOK_SECRET = "channels-test-webhook-secret-0000000000000";

interface RecordedCallback {
  signature: string | undefined;
  rawBody: string;
  parsed: Record<string, unknown>;
}

class CallbackReceiver {
  server!: Server;
  url!: string;
  deliveries: RecordedCallback[] = [];

  async start(): Promise<void> {
    this.server = createServer((req, res) => void this.handle(req, res));
    await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
    const address = this.server.address();
    if (!address || typeof address === "string") throw new Error("CallbackReceiver failed");
    this.url = `http://127.0.0.1:${address.port}/callback`;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const rawBody = Buffer.concat(chunks).toString("utf8");
    const sigHeader = request.headers[CHANNELS_WEBHOOK_SIGNATURE_HEADER];
    this.deliveries.push({
      signature: typeof sigHeader === "string" ? sigHeader : undefined,
      rawBody,
      parsed: rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {},
    });
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ ok: true }));
  }
}

function createFakeProviderFetch(): {
  fetchFn: HttpFetch;
  requests: Array<{ url: string; method: string; body?: string }>;
  setFailNextXPublish: (fail: boolean) => void;
  setXLikes: (likes: number) => void;
} {
  const requests: Array<{ url: string; method: string; body?: string }> = [];
  let failNextXPublish = false;
  let xPostCounter = 100;
  let xLikes = 42;
  let fbMessage = "Launching Shared Content Studio!";

  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { "content-type": "application/json" },
    });

  const fetchFn: HttpFetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith("http://127.0.0.1:")) {
      return fetch(input, init);
    }
    const method = (init?.method ?? "GET").toUpperCase();
    const body =
      init?.body instanceof URLSearchParams
        ? init.body.toString()
        : typeof init?.body === "string"
          ? init.body
          : undefined;
    requests.push({ url, method, body });

    // OAuth token & profile endpoints
    if (url.startsWith("https://api.x.com/2/oauth2/token")) {
      return json({
        access_token: "x-access-token-1",
        refresh_token: "x-refresh-token-1",
        expires_in: 7200,
        scope: "tweet.read tweet.write users.read offline.access",
      });
    }
    if (url.startsWith("https://api.x.com/2/users/me")) {
      return json({
        data: {
          id: "x-user-99",
          name: "Kasitek Brand",
          username: "kasitek_brand",
        },
      });
    }

    // X tweet publish / delete / metrics
    if (url === "https://api.x.com/2/tweets" && method === "POST") {
      if (failNextXPublish) {
        failNextXPublish = false;
        return json({ detail: "Temporary upstream failure" }, 502);
      }
      xPostCounter++;
      return json({ data: { id: `tweet_${xPostCounter}` } }, 201);
    }
    if (url.startsWith("https://api.x.com/2/tweets/") && method === "DELETE") {
      return json({ data: { deleted: true } });
    }
    if (url.startsWith("https://api.x.com/2/tweets") && method === "GET") {
      return json({
        data: {
          id: "tweet_101",
          public_metrics: {
            impression_count: 1500,
            like_count: xLikes,
            reply_count: 7,
            retweet_count: 5,
          },
        },
      });
    }

    // LinkedIn publish / pages
    if (url === "https://api.linkedin.com/rest/posts" && method === "POST") {
      return new Response(null, {
        status: 201,
        headers: { "x-restli-id": "urn:li:share:98765" },
      });
    }

    // Facebook Page update
    if (url.includes("graph.facebook.com/") && method === "GET") {
      const postId = decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "");
      return json({ id: postId, message: fbMessage, attachments: { data: [] } });
    }
    if (url.includes("graph.facebook.com/") && method === "POST") {
      const formMsg =
        typeof body === "string"
          ? new URLSearchParams(body).get("message")
          : null;
      if (formMsg !== null) fbMessage = formMsg;
      return json({ success: true });
    }

    // TikTok creator info
    if (url.includes("creator_info/query")) {
      return json({
        data: {
          creator_username: "kasitek_tok",
          privacy_level_options: ["SELF_ONLY", "PUBLIC_TO_EVERYONE"],
        },
      });
    }

    return json({ error: `Unhandled mock request: ${method} ${url}` }, 404);
  };

  return {
    fetchFn,
    requests,
    setFailNextXPublish: (fail: boolean) => {
      failNextXPublish = fail;
    },
    setXLikes: (likes: number) => {
      xLikes = likes;
    },
  };
}

// ---------------------------------------------------------------------------
// Unconditional unit tests (no database required)
// ---------------------------------------------------------------------------

test("loadConfig validates secrets, ports, and provider default apps", () => {
  assert.throws(
    () =>
      loadConfig({
        CHANNELS_DATABASE_URL: "postgresql://localhost/test",
        CHANNELS_INTERNAL_SECRET: "too-short",
        CHANNELS_ENCRYPTION_KEY: ENCRYPTION_KEY,
      }),
    /at least 32 bytes/,
  );

  const cfg = loadConfig({
    CHANNELS_ENVIRONMENT: "test",
    CHANNELS_DATABASE_URL: "postgresql://localhost/test",
    CHANNELS_INTERNAL_SECRET: INTERNAL_SECRET,
    CHANNELS_ENCRYPTION_KEY: ENCRYPTION_KEY,
    CHANNELS_PORT: "4601",
    CHANNELS_PUBLIC_URL: "https://channels.kasitek.test/ignored-path",
    AUTH_X_CLIENT_ID: "x-default-client",
    AUTH_X_CLIENT_SECRET: "x-default-secret",
  });

  assert.equal(cfg.port, 4601);
  assert.equal(cfg.publicUrl, "https://channels.kasitek.test");
  assert.equal(cfg.webhookSecret, INTERNAL_SECRET);
  assert.equal(cfg.defaultApps.x?.clientId, "x-default-client");
  assert.equal(
    cfg.defaultApps.x?.callbackUrl,
    "https://channels.kasitek.test/webhooks/x/oauth",
  );
});

test("verifyMetaHubSignature validates sha256 HMAC signatures safely", () => {
  const payload = JSON.stringify({ object: "page", entry: [{ id: "1" }] });
  const secret = "meta-app-secret-123456";
  const digest = createHmac("sha256", secret).update(payload).digest("hex");

  assert.equal(verifyMetaHubSignature(payload, `sha256=${digest}`, secret), true);
  assert.equal(verifyMetaHubSignature(`${payload} `, `sha256=${digest}`, secret), false);
  assert.equal(verifyMetaHubSignature(payload, `sha1=${digest}`, secret), false);
  assert.equal(verifyMetaHubSignature(payload, "sha256=not-hex", secret), false);
  assert.equal(verifyMetaHubSignature(payload, undefined, secret), false);
});

// ---------------------------------------------------------------------------
// Database + Fastify + Worker integration tests
// ---------------------------------------------------------------------------

let app: FastifyInstance;
let pool: pg.Pool;
let config: ChannelsConfig;
let callbackReceiver: CallbackReceiver;
let mockProviders: ReturnType<typeof createFakeProviderFetch>;
let agencyClient: ChannelsClient;
let growthClient: ChannelsClient;

before(async () => {
  if (skip) return;
  const reset = new pg.Client({ connectionString: databaseUrl });
  await reset.connect();
  await reset.query("DROP SCHEMA IF EXISTS channels CASCADE");
  await reset.end();

  await migrate(databaseUrl!);
  // Verify migration idempotency on second run
  await migrate(databaseUrl!);

  callbackReceiver = new CallbackReceiver();
  await callbackReceiver.start();
  mockProviders = createFakeProviderFetch();

  config = loadConfig({
    CHANNELS_ENVIRONMENT: "test",
    CHANNELS_DATABASE_URL: databaseUrl,
    CHANNELS_HOST: "127.0.0.1",
    CHANNELS_PORT: "4600",
    CHANNELS_PUBLIC_URL: "https://channels.kasitek.test",
    CHANNELS_INTERNAL_SECRET: INTERNAL_SECRET,
    CHANNELS_ENCRYPTION_KEY: ENCRYPTION_KEY,
    CHANNELS_WEBHOOK_SECRET: WEBHOOK_SECRET,
    CHANNELS_META_WEBHOOK_VERIFY_TOKEN: "meta-verify-token-xyz",
    AUTH_X_CLIENT_ID: "kasitek-default-x-id",
    AUTH_X_CLIENT_SECRET: "kasitek-default-x-secret",
  });

  pool = createPool(config.databaseUrl);
  app = await buildApi(pool, config, {
    fetch: mockProviders.fetchFn,
    sleep: async () => {},
  });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const address = app.server.address();
  assert(address && typeof address !== "string");
  const baseUrl = `http://127.0.0.1:${address.port}`;

  agencyClient = new ChannelsClient({
    url: baseUrl,
    secret: INTERNAL_SECRET,
    product: "agency",
  });
  growthClient = new ChannelsClient({
    url: baseUrl,
    secret: INTERNAL_SECRET,
    product: "growth",
  });
});

after(async () => {
  if (skip) return;
  await app?.close();
  await pool?.end();
  await callbackReceiver?.stop();
});

test("authority rejects unauthenticated requests and cross-product scope spoofing", { skip }, async () => {
  const unauthed = await app.inject({
    method: "GET",
    url: "/internal/connections?product=agency&tenantId=org_1",
  });
  assert.equal(unauthed.statusCode, 401);

  const spoofedHeader = createChannelsAuthority({
    secret: INTERNAL_SECRET,
    product: "agency",
    method: "GET",
    path: "/internal/connections?product=growth&tenantId=ws_1",
    body: "",
  });
  const crossProduct = await app.inject({
    method: "GET",
    url: "/internal/connections?product=growth&tenantId=ws_1",
    headers: {
      [CHANNELS_AUTHORITY_HEADER]: spoofedHeader,
    },
  });
  assert.equal(crossProduct.statusCode, 400);
});

test("BYOA provider apps encrypt secrets at rest and scope cleanly by product and tenant", { skip }, async () => {
  const tenantId = "org_byoa_1";
  const saved = await agencyClient.upsertProviderApp({
    tenantId,
    provider: "meta",
    clientId: "meta-client-123",
    clientSecret: "super-secret-meta-app-key",
    callbackUrl: "https://agency.example.com/api/channels/oauth/meta/callback",
    enabled: true,
    metadata: {},
  });
  assert.equal(saved.provider, "meta");
  assert.equal(saved.clientId, "meta-client-123");
  assert.equal(saved.hasClientSecret, true);

  const rawRow = await pool.query<{ client_secret_enc: string }>(
    `SELECT client_secret_enc FROM channels.provider_apps WHERE id = $1`,
    [saved.id],
  );
  assert.ok(rawRow.rows[0]);
  assert.equal(rawRow.rows[0].client_secret_enc.includes("super-secret-meta-app-key"), false);

  const agencyApps = await agencyClient.listProviderApps(tenantId);
  assert.equal(agencyApps.length, 1);

  const growthApps = await growthClient.listProviderApps(tenantId);
  assert.equal(growthApps.length, 0);
});

test("OAuth start/callback connects account, blocks replay, and preflight validates constraints", { skip }, async () => {
  const tenantId = "ws_oauth_1";

  // Fallback to kasitek_default X app
  const started = await growthClient.startOAuth({
    tenantId,
    provider: "x",
    returnUrl: "https://app.kasitek.test/content",
  });
  assert.equal(started.mode, "kasitek_default");
  assert.match(started.authorizeUrl, /^https:\/\/(twitter|x)\.com\/i\/oauth2\/authorize/);

  const completed = await growthClient.completeOAuth({
    tenantId,
    provider: "x",
    state: started.state,
    code: "oauth-code-123",
  });
  assert.equal(completed.connections.length, 1);
  assert.equal(completed.connections[0]!.platform, "x");
  assert.equal(completed.connections[0]!.handle, "kasitek_brand");

  // Replaying consumed OAuth state must fail
  await assert.rejects(
    () =>
      growthClient.completeOAuth({
        tenantId,
        provider: "x",
        state: started.state,
        code: "oauth-code-123",
      }),
    /invalid|consumed/i,
  );

  // Preflight: valid X target + over-limit X target + missing Instagram connection
  const preflight = await growthClient.preflight({
    tenantId,
    externalSourceId: "post_preflight_1",
    targets: [
      {
        platform: "x",
        connectionId: completed.connections[0]!.id,
        text: "Short announcement",
        media: [],
      },
      {
        platform: "x",
        connectionId: completed.connections[0]!.id,
        text: "a".repeat(285),
        media: [],
      },
      {
        platform: "instagram",
        text: "Photo caption",
        media: [],
      },
    ],
  });
  assert.equal(preflight.status, "BLOCKED");
  assert.equal(preflight.targets[0]!.state, "READY");
  assert.equal(preflight.targets[1]!.reasonCode, "text_length_exceeded");
  assert.equal(preflight.targets[2]!.reasonCode, "connection_missing");
});

test("target publish delivers signed webhook callbacks, enforces idempotency, and updates/deletes published posts", { skip }, async () => {
  const tenantId = "org_pub_1";
  const xConn = await agencyClient.upsertConnection({
    tenantId,
    platform: "x",
    displayName: "Agency X",
    handle: "agency_x",
    externalAccountId: "x_acct_1",
    accessToken: "x-token",
  });
  const fbConn = await agencyClient.upsertConnection({
    tenantId,
    platform: "facebook",
    displayName: "Agency FB Page",
    externalAccountId: "123456789",
    accessToken: "fb-page-token",
  });

  callbackReceiver.deliveries = [];

  const first = await agencyClient.publishTarget({
    tenantId,
    connectionId: xConn.id,
    platform: "x",
    text: "Launching Shared Content Studio!",
    media: [],
    externalSourceId: "deliv_1",
    externalSourceType: "deliverable",
    idempotencyKey: "idem-deliv-1-x",
    callbackUrl: callbackReceiver.url,
  });
  assert.equal(first.status, "published");
  assert.equal(first.externalPostId, "tweet_101");
  assert.equal(first.externalUrl, "https://x.com/i/web/status/tweet_101");

  // Signed webhook callback arrived and verifies cleanly
  assert.equal(callbackReceiver.deliveries.length, 1);
  const delivery = callbackReceiver.deliveries[0]!;
  assert.equal(
    verifyChannelWebhookSignature(delivery.rawBody, delivery.signature, WEBHOOK_SECRET),
    true,
  );
  assert.equal(delivery.parsed.eventType, "publish.published");

  // Re-submitting with identical idempotency key does NOT create or execute a second job
  const second = await agencyClient.publishTarget({
    tenantId,
    connectionId: xConn.id,
    platform: "x",
    text: "Launching Shared Content Studio!",
    media: [],
    externalSourceId: "deliv_1",
    externalSourceType: "deliverable",
    idempotencyKey: "idem-deliv-1-x",
  });
  assert.equal(second.jobId, first.jobId);

  // Published post edit (Facebook) and delete (X)
  const fbUpdate = await agencyClient.updatePublishedPost({
    tenantId,
    connectionId: fbConn.id,
    platform: "facebook",
    externalPostId: "123456789_999",
    text: "Updated Facebook copy",
  });
  assert.equal(fbUpdate.updated, true);

  const xDelete = await agencyClient.deletePublishedPost({
    tenantId,
    connectionId: xConn.id,
    platform: "x",
    externalPostId: "tweet_101",
  });
  assert.equal(xDelete.deleted, true);
});

test("publish batch, worker tick, run_now, retry, and cancel lifecycle", { skip }, async () => {
  const tenantId = "ws_worker_1";
  const xConn = await growthClient.upsertConnection({
    tenantId,
    platform: "x",
    displayName: "Growth X",
    externalAccountId: "x_w_1",
    accessToken: "x-token",
  });
  const liConn = await growthClient.upsertConnection({
    tenantId,
    platform: "linkedin",
    displayName: "Growth LinkedIn",
    externalAccountId: "li_w_1",
    accessToken: "li-token",
    metadata: { actorUrn: "urn:li:person:li_w_1", accountType: "member" },
  });

  // Batch queued without immediate execution, processed by runWorkerTick
  const batch = await growthClient.publishBatch({
    tenantId,
    externalSourceId: "post_batch_1",
    externalSourceType: "social_post",
    executeImmediate: false,
    targets: [
      {
        connectionId: xConn.id,
        platform: "x",
        text: "Batch post to X",
        media: [],
        externalSourceId: "post_batch_1",
        externalSourceType: "social_post",
        idempotencyKey: "batch-1-x",
      },
      {
        connectionId: liConn.id,
        platform: "linkedin",
        text: "Batch post to LinkedIn",
        media: [],
        externalSourceId: "post_batch_1",
        externalSourceType: "social_post",
        idempotencyKey: "batch-1-li",
      },
    ],
  });
  assert.equal(batch.status, "PROCESSING");
  assert.equal(batch.jobs.every((j) => j.status === "queued"), true);

  const tick = await runWorkerTick(pool, config, {
    fetch: mockProviders.fetchFn,
    sleep: async () => {},
  });
  assert.equal(tick.publishedJobs >= 2, true);

  const batchStatus = await pool.query<{ status: string }>(
    `SELECT status FROM channels.publish_batches WHERE id = $1`,
    [batch.batchId],
  );
  assert.equal(batchStatus.rows[0]?.status, "SUCCEEDED");

  // Failure + retry + scheduled run_now + cancel
  mockProviders.setFailNextXPublish(true);
  const failed = await growthClient.publishTarget({
    tenantId,
    connectionId: xConn.id,
    platform: "x",
    text: "Will fail once then retry",
    media: [],
    externalSourceId: "post_retry_1",
    externalSourceType: "social_post",
    idempotencyKey: "idem-retry-1",
  });
  assert.equal(failed.status, "failed");

  const retried = await growthClient.actOnJob(tenantId, failed.jobId, "retry");
  assert.equal(retried.status, "published");

  const future = new Date(Date.now() + 60 * 60_000).toISOString();
  const scheduled = await growthClient.publishTarget({
    tenantId,
    connectionId: xConn.id,
    platform: "x",
    text: "Scheduled for later",
    media: [],
    externalSourceId: "post_sched_1",
    externalSourceType: "social_post",
    idempotencyKey: "idem-sched-1",
    scheduledFor: future,
  });
  assert.equal(scheduled.status, "queued");

  const runNow = await growthClient.actOnJob(tenantId, scheduled.jobId, "run_now");
  assert.equal(runNow.status, "published");

  const toCancel = await growthClient.publishTarget({
    tenantId,
    connectionId: xConn.id,
    platform: "x",
    text: "Will be canceled",
    media: [],
    externalSourceId: "post_cancel_1",
    externalSourceType: "social_post",
    idempotencyKey: "idem-cancel-1",
    scheduledFor: future,
  });
  const canceled = await growthClient.actOnJob(tenantId, toCancel.jobId, "cancel");
  assert.equal(canceled.status, "canceled");
});

test("insights sync tracks previous_value and deltas, and provider webhooks verify BYOA secrets", { skip }, async () => {
  const tenantId = "org_ins_1";
  const xConn = await agencyClient.upsertConnection({
    tenantId,
    platform: "x",
    displayName: "Insights X",
    externalAccountId: "x_ins_1",
    accessToken: "x-token",
  });

  mockProviders.setXLikes(42);
  const firstSync = await agencyClient.syncInsights({
    tenantId,
    targets: [
      {
        connectionId: xConn.id,
        platform: "x",
        externalPostId: "tweet_101",
        externalSourceId: "deliv_ins_1",
      },
    ],
  });
  assert.equal(firstSync.results[0]!.syncStatus, "synced");

  mockProviders.setXLikes(50);
  await agencyClient.syncInsights({
    tenantId,
    targets: [
      {
        connectionId: xConn.id,
        platform: "x",
        externalPostId: "tweet_101",
        externalSourceId: "deliv_ins_1",
      },
    ],
  });

  const summary = await agencyClient.listInsights(tenantId, "deliv_ins_1");
  assert.equal(summary.platforms.length, 1);
  const likesMetric = summary.platforms[0]!.metrics.find((m) => m.metricKey === "likes");
  assert.ok(likesMetric);
  assert.equal(likesMetric.value, 50);
  assert.equal(likesMetric.previousValue, 42);
  assert.equal(likesMetric.absoluteChange, 8);

  // Meta webhook GET challenge + POST signed payload using BYOA secret stored earlier
  const challenge = await app.inject({
    method: "GET",
    url: "/webhooks/meta?hub.mode=subscribe&hub.verify_token=meta-verify-token-xyz&hub.challenge=hello-challenge",
  });
  assert.equal(challenge.statusCode, 200);
  assert.equal(challenge.body, "hello-challenge");

  const webhookBody = JSON.stringify({ object: "page", entry: [{ id: "page_1" }] });
  const sig = `sha256=${createHmac("sha256", "super-secret-meta-app-key").update(webhookBody).digest("hex")}`;
  const webhookPost = await app.inject({
    method: "POST",
    url: "/webhooks/meta",
    headers: {
      "content-type": "application/json",
      "x-hub-signature-256": sig,
    },
    payload: webhookBody,
  });
  assert.equal(webhookPost.statusCode, 200);
  assert.equal(JSON.parse(webhookPost.body).received, true);
});

test("partner-level BYOA appTenantId fallback works for child workspace OAuth flows", { skip }, async () => {
  const partnerTenant = "agency:partner_99";
  const childWorkspace = "ws_client_99";

  await agencyClient.upsertProviderApp({
    tenantId: partnerTenant,
    provider: "x",
    clientId: "partner-x-client-id",
    clientSecret: "partner-x-client-secret",
    callbackUrl: "https://agency.example.com/api/workspace/channels/oauth/x/callback",
    enabled: true,
  });

  const started = await agencyClient.startOAuth({
    tenantId: childWorkspace,
    appTenantId: partnerTenant,
    provider: "x",
    returnUrl: "https://agency.example.com/clients/ws_client_99/settings",
  });
  assert.equal(started.mode, "byoa");
  assert.ok(started.authorizeUrl.includes("client_id=partner-x-client-id"));

  const completed = await agencyClient.completeOAuth({
    tenantId: childWorkspace,
    provider: "x",
    state: started.state,
    code: "partner-auth-code",
  });
  assert.equal(completed.connections.length, 1);
  assert.equal(completed.connections[0]!.mode, "byoa");
  assert.equal(completed.connections[0]!.metadata?.appTenantId, partnerTenant);
});
