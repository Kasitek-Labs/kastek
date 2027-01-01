import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import pg from "pg";
import { buildApp } from "../src/app.js";
import { readConfig } from "../src/config.js";
import { installPgTimestampParsers } from "../src/db.js";
import { sha256 } from "../src/identity/session.js";
import { registerSocialRoutes } from "../src/routes/social.js";
import { registerConnectionRoutes } from "../src/routes/connections.js";
import { registerWhatsappConnectionRoutes } from "../src/routes/whatsapp-connections.js";
import { registerEmailRoutes } from "../src/routes/email.js";
import { invalidateBillingSnapshot } from "../src/services/billing-service.js";
import {
  startBillingFixture,
  TEST_BILLING_SECRET,
  TEST_SNAPSHOT_SECRET,
} from "./support/billing-test-server.js";

installPgTimestampParsers();

const database = process.env.CORE_CONNECTION_CAPACITY_TEST_DATABASE_URL;
const skip = database
  ? false
  : "Set CORE_CONNECTION_CAPACITY_TEST_DATABASE_URL to a disposable PostgreSQL database";

const ORIGIN = "http://localhost:3000";
const SESSION_TOKEN = "capacity-owner-session";
const OWNER = "capacity-owner";

async function setupSchema(url: string) {
  const schema = `connection_capacity_${randomUUID().replaceAll("-", "")}`;
  const admin = new pg.Pool({ connectionString: url });
  await admin.query(`CREATE SCHEMA "${schema}"`);
  const pool = new pg.Pool({
    connectionString: url,
    options: `-c search_path=${schema} -c timezone=UTC`,
  });
  const close = async () => {
    await pool.end().catch(() => {});
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`).catch(() => {});
    await admin.end();
  };
  try {
    const migrations = resolve(process.cwd(), "../database/prisma/migrations");
    for (const folder of [
      "20260717120000_add_shared_connections",
      "20260831150000_add_connection_permission_center",
      "20260910100000_add_workspace_email_connections",
      "20260910120000_add_email_inbox_bindings",
      "20270101130000_connection_capacity_admission",
    ]) {
      const source = readFileSync(resolve(migrations, folder, "migration.sql"), "utf8");
      for (const query of source.match(/CREATE (?:TYPE|TABLE|UNIQUE INDEX|INDEX)[\s\S]*?;/g) ?? [])
        await pool.query(query);
    }
    await pool.query(
      readFileSync(resolve(migrations, "20260829180000_add_core_analytics_outbox/migration.sql"), "utf8"),
    );
    await pool.query(`ALTER TABLE "ExternalConnection" ADD COLUMN "agentReviewRevision" BIGINT NOT NULL DEFAULT 1 CHECK ("agentReviewRevision" > 0);`);
    await pool.query(`
      CREATE TYPE "OrgRole" AS ENUM('OWNER','ADMIN','MEMBER');
      CREATE TYPE "SocialPlatform" AS ENUM('FACEBOOK','INSTAGRAM','THREADS','TIKTOK','BLUESKY','LINKEDIN','X');
      CREATE TYPE "SocialChannelStatus" AS ENUM('CONNECTED','DISCONNECTED','NEEDS_REAUTH');
      CREATE TYPE "WhatsappConnectionQualityRating" AS ENUM('UNKNOWN','GREEN','YELLOW','RED');
      CREATE TABLE "User"(id text PRIMARY KEY,name text,email text,phone text,image text,"emailVerified" timestamp,"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW());
      CREATE TABLE "Session"(id text PRIMARY KEY,"userId" text,"refreshToken" text,"identityCheckedAt" timestamp,"providerRefreshedAt" timestamp,"sessionToken" text UNIQUE,expires timestamp,"lastActivityAt" timestamp);
      CREATE TABLE "Organization"(id text PRIMARY KEY,name text,slug text,logo text,"ownerId" text,"reportingTimezone" text DEFAULT 'UTC',"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW());
      CREATE TABLE "OrganizationMember"(id text PRIMARY KEY,"orgId" text,"userId" text,role "OrgRole","joinedAt" timestamp DEFAULT NOW(),"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW());
      CREATE TABLE "BillingSeatOutbox"(id text PRIMARY KEY,"tenantId" text,"membershipRef" text,action text,status text,role text,"sourceType" text,"sourceId" text,reason text,metadata jsonb DEFAULT '{}'::jsonb,revision integer DEFAULT 1,attempts integer DEFAULT 0,"nextAttemptAt" timestamp DEFAULT NOW(),"deliveredAt" timestamp,"lastError" text,"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW());
      CREATE TABLE "SocialChannelConnection"(id text PRIMARY KEY,"userId" text,"orgId" text,platform "SocialPlatform",status "SocialChannelStatus","displayName" text,handle text,"externalAccountId" text,"accessToken" text,"refreshToken" text,metadata jsonb,"lastSyncedAt" timestamp,"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW(),UNIQUE("orgId",platform,"externalAccountId"));
      CREATE TABLE "WhatsappConnection"(id text PRIMARY KEY,"userId" text,"orgId" text,"phoneNumberId" text UNIQUE,"phoneDisplayNumber" text,"accessTokenEncrypted" text,"wabaId" text,"authMethod" text,"currentQualityRating" "WhatsappConnectionQualityRating" DEFAULT 'UNKNOWN',"dailyLimitEstimate" integer,verified boolean DEFAULT false,"providerPermissions" jsonb,"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW());
    `);
    return { pool, close };
  } catch (error) {
    await close();
    throw error;
  }
}

test(
  "connected channel capacity admits atomically across real routes and pending provider work",
  { skip, timeout: 120000 },
  async () => {
    const db = await setupSchema(database!);
    const billing = await startBillingFixture();
    const savedEnv = {
      url: process.env.BILLING_SERVICE_URL,
      secret: process.env.BILLING_SERVICE_SECRET,
      snapshot: process.env.BILLING_SNAPSHOT_SECRET,
      fetch: globalThis.fetch,
    };
    process.env.BILLING_SERVICE_URL = billing.url;
    process.env.BILLING_SERVICE_SECRET = TEST_BILLING_SECRET;
    process.env.BILLING_SNAPSHOT_SECRET = TEST_SNAPSHOT_SECRET;

    const provider = {
      tokenCalls: 0,
      phoneCalls: 0,
      phoneListCalls: 0,
      whatsappOauthCalls: 0,
      emailTokenCalls: 0,
      emailProfileCalls: 0,
      emailTokenSeq: 0,
      emailTokenAccounts: new Map<string, string>(),
      xTokenCalls: 0,
      xProfileCalls: 0,
      xTokenSeq: 0,
      xTokenAccount: new Map<string, string>(),
      tokenSeq: 0,
      failNextToken: false,
      failOncePhones: new Set<string>(),
      tokenAccount: new Map<string, string>(),
      onToken: null as null | (() => void),
      waitToken: null as null | Promise<void>,
    };
    const json = (value: unknown, status = 200) =>
      new Response(JSON.stringify(value), {
        status,
        headers: { "content-type": "application/json" },
      });
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.startsWith("https://open.tiktokapis.com/v2/oauth/token/")) {
        provider.tokenCalls += 1;
        provider.onToken?.();
        provider.onToken = null;
        if (provider.waitToken) await provider.waitToken;
        if (provider.failNextToken) {
          provider.failNextToken = false;
          return json({ error: { code: "server_error", message: "temporary" } }, 503);
        }
        const body = new URLSearchParams(init?.body as URLSearchParams);
        const code = body.get("code") ?? "missing";
        const account = code.replace(/^code-/, "tt-");
        const token = `tok-${provider.tokenSeq++}`;
        provider.tokenAccount.set(token, account);
        return json({
          access_token: token,
          refresh_token: "refresh",
          expires_in: 3600,
          scope: "user.info.basic",
          open_id: account,
        });
      }
      if (url.startsWith("https://open.tiktokapis.com/v2/user/info/")) {
        const auth = new Headers(init?.headers).get("authorization") ?? "";
        const account = provider.tokenAccount.get(auth.replace(/^Bearer\s+/i, "")) ?? "tt-unknown";
        return json({
          data: {
            user: {
              open_id: account,
              display_name: `TikTok ${account}`,
              username: account,
            },
          },
          error: { code: "ok" },
        });
      }
      if (url.startsWith("https://graph.facebook.com/")) {
        const parsed = new URL(url);
        if (parsed.pathname.endsWith("/me/permissions"))
          return json({
            data: [
              { permission: "whatsapp_business_messaging", status: "granted" },
              { permission: "whatsapp_business_management", status: "granted" },
            ],
          });
        if (parsed.pathname.endsWith("/subscribed_apps")) return json({ success: true });
        if (parsed.pathname.endsWith("/message_templates")) return json({ data: [] });
        if (parsed.pathname.endsWith("/oauth/access_token")) {
          provider.whatsappOauthCalls += 1;
          return json({ access_token: "wa-embedded-token" });
        }
        if (parsed.pathname.endsWith("/phone_numbers")) {
          provider.phoneListCalls += 1;
          return json({
            data: ["phone-emb-1", "phone-emb-2"].map((id) => ({
              id,
              display_phone_number: `+2782${id.slice(-7).padStart(7, "0")}`,
              verified_name: `WhatsApp ${id}`,
              quality_rating: "GREEN",
              code_verification_status: "VERIFIED",
              name_status: "APPROVED",
              messaging_limit_tier: "TIER_1",
            })),
          });
        }
        const phoneId = parsed.pathname.split("/").pop() ?? "unknown";
        provider.phoneCalls += 1;
        if (provider.failOncePhones.delete(phoneId))
          return json({ error: { message: "temporary" } }, 503);
        return json({
          id: phoneId,
          display_phone_number: `+2782${phoneId.slice(-7).padStart(7, "0")}`,
          verified_name: `WhatsApp ${phoneId}`,
          quality_rating: "GREEN",
          code_verification_status: "VERIFIED",
          name_status: "APPROVED",
          messaging_limit_tier: "TIER_1",
        });
      }
      if (url.startsWith("https://api.x.com/2/oauth2/token")) {
        provider.xTokenCalls += 1;
        const body = new URLSearchParams(init?.body as URLSearchParams);
        const account = (body.get("code") ?? "missing").replace(/^code-x-/, "x-");
        const token = `xtok-${provider.xTokenSeq++}`;
        provider.xTokenAccount.set(token, account);
        return json({
          access_token: token,
          refresh_token: "x-refresh",
          expires_in: 3600,
          scope: "tweet.write tweet.read users.read offline.access",
        });
      }
      if (url.startsWith("https://api.x.com/2/users/me")) {
        provider.xProfileCalls += 1;
        const auth = new Headers(init?.headers).get("authorization") ?? "";
        const account =
          provider.xTokenAccount.get(auth.replace(/^Bearer\s+/i, "")) ?? "x-unknown";
        return json({
          data: { id: account, name: `X ${account}`, username: account },
        });
      }
      if (url.startsWith("https://oauth2.googleapis.com/token")) {
        provider.emailTokenCalls += 1;
        const body = new URLSearchParams(init?.body as URLSearchParams);
        const code = body.get("code") ?? "missing";
        const token = `gtok-${provider.emailTokenSeq++}`;
        provider.emailTokenAccounts.set(token, code);
        return json({
          access_token: token,
          refresh_token: "g-refresh",
          expires_in: 3600,
          scope:
            "openid email profile https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send",
        });
      }
      if (url.startsWith("https://openidconnect.googleapis.com/v1/userinfo")) {
        provider.emailProfileCalls += 1;
        const auth = new Headers(init?.headers).get("authorization") ?? "";
        const code =
          provider.emailTokenAccounts.get(auth.replace(/^Bearer\s+/i, "")) ??
          "code-email-missing";
        const account = code.replace(/^code-email-/, "");
        return json({
          sub: `email-${account}`,
          email: `${account}@example.test`,
          name: `Email ${account}`,
        });
      }
      return savedEnv.fetch!(input, init);
    }) as typeof fetch;

    const env = {
      ...process.env,
      DATABASE_URL: database!,
      FRONTEND_URL: ORIGIN,
      KASITEK_CORE_PUBLIC_URL: ORIGIN,
      ENVIRONMENT: "test",
      LOG_LEVEL: "silent",
      SOCIAL_TOKEN_ENCRYPTION_KEY: "connection-capacity-encryption-key",
      AUTH_TIKTOK_CLIENT_KEY: "tiktok-key",
      AUTH_TIKTOK_CLIENT_SECRET: "tiktok-secret",
      AUTH_META_APP_ID: "meta-app",
      AUTH_META_APP_SECRET: "meta-secret",
      AUTH_X_CLIENT_ID: "x-client",
      AUTH_X_CLIENT_SECRET: "x-secret",
      KASITEK_EMAIL_GOOGLE_CLIENT_ID: "google-client",
      KASITEK_EMAIL_GOOGLE_CLIENT_SECRET: "google-secret",
      KASITEK_EMAIL_GOOGLE_REDIRECT_URI: `${ORIGIN}/api/email/oauth/google/callback`,
    };
    const config = readConfig(env);
    const orgs = [
      "capacity-oauth-race",
      "capacity-oauth-reconnect",
      "capacity-oauth-fail",
      "capacity-oauth-local-fail",
      "capacity-manual",
      "capacity-whatsapp",
      "capacity-whatsapp-fail",
      "capacity-whatsapp-embedded",
      "capacity-stale-admission",
      "capacity-downgrade",
      "capacity-downgrade-over",
      "capacity-x",
      "capacity-email",
    ];
    await db.pool.query(
      `INSERT INTO "User"(id,name,email,"emailVerified") VALUES($1,'Capacity Owner','capacity@kasitek.test',NOW())`,
      [OWNER],
    );
    await db.pool.query(
      `INSERT INTO "Session"(id,"userId","refreshToken","identityCheckedAt","providerRefreshedAt","sessionToken",expires,"lastActivityAt")
       VALUES('session-capacity',$1,'r',NOW(),NOW(),$2,NOW()+INTERVAL '1 day',NOW())`,
      [OWNER, sha256(SESSION_TOKEN)],
    );
    for (const orgId of orgs) {
      await db.pool.query(
        `INSERT INTO "Organization"(id,name,slug,"ownerId") VALUES($1,$2,$1,$3)`,
        [orgId, orgId, OWNER],
      );
      await db.pool.query(
        `INSERT INTO "OrganizationMember"(id,"orgId","userId",role) VALUES($1,$2,$3,'OWNER'::"OrgRole")`,
        [`member-${orgId}`, orgId, OWNER],
      );
    }
    const context = { config, pool: db.pool };
    const app = await buildApp(context, [
      registerSocialRoutes,
      registerConnectionRoutes,
      (instance) => registerWhatsappConnectionRoutes(instance, context, { config }),
      registerEmailRoutes,
    ]);
    const headers = (org: string, write = false) => ({
      cookie: `kasitek_session=${SESSION_TOKEN}`,
      "x-kasitek-org-id": org,
      ...(write ? { origin: ORIGIN, "content-type": "application/json" } : {}),
    });
    const setChannelLimit = (org: string, limit: number) => {
      billing.state.channelLimits.set(org, limit);
      invalidateBillingSnapshot(org);
    };
    const startTikTok = async (org: string, connectionId?: string) => {
      const query = connectionId
        ? `?connectionId=${encodeURIComponent(connectionId)}&capabilities=MEDIA_PUBLISH`
        : "";
      const response = await app.inject({
        url: `/api/social/oauth/tiktok/start${query}`,
        headers: headers(org),
      });
      assert.equal(response.statusCode, 302, response.body);
      const state = new URL(response.headers.location!).searchParams.get("state")!;
      const stateCookie = response.cookies.find(
        (cookie) => cookie.name === "kasitek_social_tiktok_state",
      );
      assert.ok(stateCookie);
      return {
        state,
        cookie: `kasitek_session=${SESSION_TOKEN}; kasitek_social_tiktok_state=${stateCookie.value}`,
      };
    };
    const tiktokCallback = (org: string, flow: { state: string; cookie: string }, code: string) =>
      app.inject({
        url: `/api/social/oauth/tiktok/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(flow.state)}`,
        headers: { cookie: flow.cookie, "x-kasitek-org-id": org },
      });
    const startX = async (org: string, connectionId?: string) => {
      const query = connectionId
        ? `?connectionId=${encodeURIComponent(connectionId)}&capabilities=MEDIA_PUBLISH`
        : "";
      const response = await app.inject({
        url: `/api/social/oauth/x/start${query}`,
        headers: headers(org),
      });
      assert.equal(response.statusCode, 302, response.body);
      const state = new URL(response.headers.location!).searchParams.get("state")!;
      const stateCookie = response.cookies.find(
        (cookie) => cookie.name === "kasitek_social_x_state",
      );
      const verifierCookie = response.cookies.find(
        (cookie) => cookie.name === "kasitek_social_x_verifier",
      );
      assert.ok(stateCookie && verifierCookie);
      return {
        state,
        cookie: `kasitek_session=${SESSION_TOKEN}; kasitek_social_x_state=${stateCookie.value}; kasitek_social_x_verifier=${verifierCookie.value}`,
      };
    };
    const xCallback = (org: string, flow: { state: string; cookie: string }, code: string) =>
      app.inject({
        url: `/api/social/oauth/x/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(flow.state)}`,
        headers: { cookie: flow.cookie, "x-kasitek-org-id": org },
      });
    const startEmail = async (org: string, connectionId?: string) => {
      const query = new URLSearchParams({ returnTo: "/inbox" });
      if (connectionId) query.set("connectionId", connectionId);
      const response = await app.inject({
        url: `/api/email/oauth/google/start?${query.toString()}`,
        headers: headers(org),
      });
      assert.equal(response.statusCode, 200, response.body);
      const state = new URL(response.json().authorizationUrl).searchParams.get("state");
      assert.ok(state);
      return state!;
    };
    const emailCallback = (state: string, code: string) =>
      app.inject({
        url: `/api/email/oauth/google/callback?state=${encodeURIComponent(state)}&code=${encodeURIComponent(code)}`,
      });
    const counts = async (org: string) => {
      const result = await db.pool.query<{
        social: string;
        external: string;
        connected: string;
        pending: string;
      }>(
        `SELECT
           (SELECT count(*)::text FROM "SocialChannelConnection" WHERE "orgId"=$1) AS social,
           (SELECT count(*)::text FROM "ExternalConnection" WHERE "orgId"=$1) AS external,
           (SELECT count(*)::text FROM "ExternalConnection" WHERE "orgId"=$1 AND status='CONNECTED'::"ExternalConnectionStatus") AS connected,
           (SELECT count(*)::text FROM "ConnectionCapacityAdmission" WHERE "orgId"=$1) AS pending`,
        [org],
      );
      return result.rows[0]!;
    };
    try {
      // Two synchronized callbacks contend for the last slot. The loser is denied before provider exchange.
      const flowA = await startTikTok("capacity-oauth-race");
      const flowB = await startTikTok("capacity-oauth-race");
      let releaseGate!: () => void;
      const gate = new Promise<void>((resolveGate) => {
        releaseGate = resolveGate;
      });
      let enteredResolve!: () => void;
      const entered = new Promise<void>((resolveEntered) => {
        enteredResolve = resolveEntered;
      });
      provider.waitToken = gate;
      provider.onToken = enteredResolve;
      const first = tiktokCallback("capacity-oauth-race", flowA, "code-race-a");
      await entered;
      const callsBeforeLoser = provider.tokenCalls;
      const second = await tiktokCallback("capacity-oauth-race", flowB, "code-race-b");
      assert.equal(second.statusCode, 403, second.body);
      assert.match(second.body, /connected channel limit/);
      assert.equal(provider.tokenCalls, callsBeforeLoser, "last-slot denial happens before provider exchange");
      provider.waitToken = null;
      releaseGate();
      const won = await first;
      assert.equal(won.statusCode, 302, won.body);
      const raceCounts = await counts("capacity-oauth-race");
      assert.deepEqual(raceCounts, { social: "1", external: "1", connected: "1", pending: "0" });

      // Reconnecting the same provider account at the limit requires the OAuth start
      // to bind the selected existing connection; an unbound callback is denied
      // before provider I/O, while the verified binding reuses the same row.
      const reconnectFirst = await startTikTok("capacity-oauth-reconnect");
      const reconnectFirstResult = await tiktokCallback(
        "capacity-oauth-reconnect",
        reconnectFirst,
        "code-reconnect-a",
      );
      assert.equal(reconnectFirstResult.statusCode, 302, reconnectFirstResult.body);
      const reconnectConnection = (
        await app.inject({
          url: "/api/connections",
          headers: headers("capacity-oauth-reconnect"),
        })
      ).json().connections[0] as { id: string };
      const callsBeforeUnboundReconnect = provider.tokenCalls;
      const unboundReconnect = await startTikTok("capacity-oauth-reconnect");
      const unboundReconnectResult = await tiktokCallback(
        "capacity-oauth-reconnect",
        unboundReconnect,
        "code-reconnect-a",
      );
      assert.equal(unboundReconnectResult.statusCode, 403, unboundReconnectResult.body);
      assert.equal(
        provider.tokenCalls,
        callsBeforeUnboundReconnect,
        "unbound reconnect at capacity is denied before provider exchange",
      );
      const reconnectSecond = await startTikTok(
        "capacity-oauth-reconnect",
        reconnectConnection.id,
      );
      const reconnectSecondResult = await tiktokCallback(
        "capacity-oauth-reconnect",
        reconnectSecond,
        "code-reconnect-a",
      );
      assert.equal(reconnectSecondResult.statusCode, 302, reconnectSecondResult.body);
      assert.equal(
        provider.tokenCalls,
        callsBeforeUnboundReconnect + 1,
        "verified existing reconnect reaches provider exchange once",
      );
      const callsBeforeBoundNew = provider.tokenCalls;
      const boundNew = await startTikTok(
        "capacity-oauth-reconnect",
        reconnectConnection.id,
      );
      const boundNewResult = await tiktokCallback(
        "capacity-oauth-reconnect",
        boundNew,
        "code-reconnect-new",
      );
      assert.equal(boundNewResult.statusCode, 403, boundNewResult.body);
      assert.match(boundNewResult.body, /connected channel limit/);
      assert.equal(provider.tokenCalls, callsBeforeBoundNew + 1);
      assert.deepEqual(await counts("capacity-oauth-reconnect"), {
        social: "1",
        external: "1",
        connected: "1",
        pending: "0",
      });

      // Provider failure releases the pending admission and a retry succeeds.
      provider.failNextToken = true;
      const failFlow = await startTikTok("capacity-oauth-fail");
      const failed = await tiktokCallback("capacity-oauth-fail", failFlow, "code-fail-a");
      assert.ok(failed.statusCode >= 500, failed.body);
      assert.deepEqual(await counts("capacity-oauth-fail"), {
        social: "0",
        external: "0",
        connected: "0",
        pending: "0",
      });
      const retryFlow = await startTikTok("capacity-oauth-fail");
      const retried = await tiktokCallback("capacity-oauth-fail", retryFlow, "code-fail-a");
      assert.equal(retried.statusCode, 302, retried.body);
      assert.deepEqual(await counts("capacity-oauth-fail"), {
        social: "1",
        external: "1",
        connected: "1",
        pending: "0",
      });

      // A local projection failure rolls back source rows and releases the pending admission.
      await db.pool.query(`
        CREATE FUNCTION fail_connection_projection() RETURNS trigger AS $$
        BEGIN
          IF NEW."orgId" = 'capacity-oauth-local-fail' THEN
            RAISE EXCEPTION 'simulated projection failure';
          END IF;
          RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
        CREATE TRIGGER fail_connection_projection_trigger
          BEFORE INSERT ON "ExternalConnection"
          FOR EACH ROW EXECUTE FUNCTION fail_connection_projection();
      `);
      const localFailFlow = await startTikTok("capacity-oauth-local-fail");
      const localFailed = await tiktokCallback(
        "capacity-oauth-local-fail",
        localFailFlow,
        "code-local-a",
      );
      assert.ok(localFailed.statusCode >= 500, localFailed.body);
      assert.deepEqual(await counts("capacity-oauth-local-fail"), {
        social: "0",
        external: "0",
        connected: "0",
        pending: "0",
      });
      await db.pool.query(
        `DROP TRIGGER fail_connection_projection_trigger ON "ExternalConnection"; DROP FUNCTION fail_connection_projection();`,
      );
      const localRetryFlow = await startTikTok("capacity-oauth-local-fail");
      const localRetried = await tiktokCallback(
        "capacity-oauth-local-fail",
        localRetryFlow,
        "code-local-a",
      );
      assert.equal(localRetried.statusCode, 302, localRetried.body);
      assert.deepEqual(await counts("capacity-oauth-local-fail"), {
        social: "1",
        external: "1",
        connected: "1",
        pending: "0",
      });

      // An expired orphan admission (for example, an interrupted OAuth callback
      // after a crash) cannot hold capacity permanently; the next admission
      // purges it and counts only live reservations.
      await db.pool.query(
        `INSERT INTO "ConnectionCapacityAdmission"(id,"orgId","expiresAt")
         VALUES('stale-admission','capacity-stale-admission',NOW()-INTERVAL '1 minute')`,
      );
      const staleFlow = await startTikTok("capacity-stale-admission");
      const staleResult = await tiktokCallback(
        "capacity-stale-admission",
        staleFlow,
        "code-stale-a",
      );
      assert.equal(staleResult.statusCode, 302, staleResult.body);
      assert.deepEqual(await counts("capacity-stale-admission"), {
        social: "1",
        external: "1",
        connected: "1",
        pending: "0",
      });

      // Manual social create/reconnect and external status restore use the same locked capacity check.
      const manualHeaders = { ...headers("capacity-manual", true), "idempotency-key": "manual-a" };
      let response = await app.inject({
        method: "POST",
        url: "/api/social/channels",
        headers: manualHeaders,
        payload: {
          platform: "X",
          displayName: "Manual A",
          externalAccountId: "manual-a",
          status: "CONNECTED",
        },
      });
      assert.equal(response.statusCode, 201, response.body);
      const manualA = response.json().channel as { id: string };
      response = await app.inject({
        method: "POST",
        url: "/api/social/channels",
        headers: manualHeaders,
        payload: {
          platform: "X",
          displayName: "Manual B",
          externalAccountId: "manual-b",
          status: "CONNECTED",
        },
      });
      assert.equal(response.statusCode, 403, response.body);
      response = await app.inject({
        method: "PATCH",
        url: `/api/social/channels/${manualA.id}`,
        headers: manualHeaders,
        payload: { status: "DISCONNECTED" },
      });
      assert.equal(response.statusCode, 200, response.body);
      response = await app.inject({
        method: "POST",
        url: "/api/social/channels",
        headers: manualHeaders,
        payload: {
          platform: "X",
          displayName: "Manual B",
          externalAccountId: "manual-b",
          status: "CONNECTED",
        },
      });
      assert.equal(response.statusCode, 201, response.body);
      const manualB = response.json().channel as { id: string };
      response = await app.inject({
        method: "PATCH",
        url: `/api/social/channels/${manualA.id}`,
        headers: manualHeaders,
        payload: { status: "CONNECTED" },
      });
      assert.equal(response.statusCode, 403, response.body);
      response = await app.inject({
        method: "PATCH",
        url: "/api/connections/ext_" + manualB.id + "/status",
        headers: manualHeaders,
        payload: { status: "DISCONNECTED" },
      });
      assert.equal(response.statusCode, 200, response.body);
      response = await app.inject({
        method: "PATCH",
        url: "/api/connections/ext_" + manualA.id + "/status",
        headers: manualHeaders,
        payload: { status: "CONNECTED" },
      });
      assert.equal(response.statusCode, 200, response.body);
      response = await app.inject({
        method: "PATCH",
        url: "/api/connections/ext_" + manualB.id + "/status",
        headers: manualHeaders,
        payload: { status: "CONNECTED" },
      });
      assert.equal(response.statusCode, 403, response.body);
      const manualState = await db.pool.query<{
        connected: string;
        a_status: string;
        b_status: string;
      }>(
        `SELECT
           (SELECT count(*)::text FROM "ExternalConnection" WHERE "orgId"='capacity-manual' AND status='CONNECTED'::"ExternalConnectionStatus") AS connected,
           (SELECT status::text FROM "ExternalConnection" WHERE id=$1) AS a_status,
           (SELECT status::text FROM "ExternalConnection" WHERE id=$2) AS b_status`,
        [`ext_${manualA.id}`, `ext_${manualB.id}`],
      );
      assert.equal(manualState.rows[0]?.connected, "1");
      assert.equal(manualState.rows[0]?.b_status, "DISCONNECTED");

      // WhatsApp manual connect denies a new number before provider I/O, reconnects without double counting, and retries after provider failure.
      const whatsappPayload = (phone: string) => ({
        wabaId: "waba-capacity",
        phoneNumberId: phone,
        accessToken: `token-${phone}`,
      });
      const waHeaders = {
        ...headers("capacity-whatsapp", true),
        "x-kasitek-org-id": "capacity-whatsapp",
      };
      response = await app.inject({
        method: "POST",
        url: "/api/whatsapp/connections",
        headers: waHeaders,
        payload: whatsappPayload("phone-wa-1"),
      });
      assert.equal(response.statusCode, 201, response.body);
      const whatsappFirst = response.json();
      const phoneCallsAfterFirst = provider.phoneCalls;
      response = await app.inject({
        method: "POST",
        url: "/api/whatsapp/connections",
        headers: waHeaders,
        payload: whatsappPayload("phone-wa-2"),
      });
      assert.equal(response.statusCode, 403, response.body);
      assert.equal(provider.phoneCalls, phoneCallsAfterFirst, "capacity denial happens before WhatsApp provider I/O");
      response = await app.inject({
        method: "POST",
        url: "/api/whatsapp/connections",
        headers: waHeaders,
        payload: whatsappPayload("phone-wa-1"),
      });
      assert.equal(response.statusCode, 201, response.body);
      assert.equal(response.json().connection.id, whatsappFirst.connection.id);
      const waRows = await db.pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM "WhatsappConnection" WHERE "orgId"='capacity-whatsapp'`,
      );
      assert.equal(waRows.rows[0]?.count, "1");
      assert.deepEqual(await counts("capacity-whatsapp"), {
        social: "0",
        external: "1",
        connected: "1",
        pending: "0",
      });
      const waExternal = await db.pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM "ExternalConnection" WHERE "orgId"='capacity-whatsapp' AND "sourceType"='WHATSAPP' AND status='CONNECTED'::"ExternalConnectionStatus"`,
      );
      assert.equal(waExternal.rows[0]?.count, "1");

      provider.failOncePhones.add("phone-wa-fail");
      const failHeaders = { ...headers("capacity-whatsapp-fail", true), "x-kasitek-org-id": "capacity-whatsapp-fail" };
      response = await app.inject({
        method: "POST",
        url: "/api/whatsapp/connections",
        headers: failHeaders,
        payload: whatsappPayload("phone-wa-fail"),
      });
      assert.ok(response.statusCode >= 400, response.body);
      const waFailState = await db.pool.query<{
        source: string;
        pending: string;
      }>(
        `SELECT
           (SELECT count(*)::text FROM "WhatsappConnection" WHERE "orgId"='capacity-whatsapp-fail') AS source,
           (SELECT count(*)::text FROM "ConnectionCapacityAdmission" WHERE "orgId"='capacity-whatsapp-fail') AS pending`,
      );
      assert.deepEqual(waFailState.rows[0], { source: "0", pending: "0" });
      response = await app.inject({
        method: "POST",
        url: "/api/whatsapp/connections",
        headers: failHeaders,
        payload: whatsappPayload("phone-wa-fail"),
      });
      assert.equal(response.statusCode, 201, response.body);
      const waRetryExternal = await db.pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM "ExternalConnection" WHERE "orgId"='capacity-whatsapp-fail' AND "sourceType"='WHATSAPP' AND status='CONNECTED'::"ExternalConnectionStatus"`,
      );
      assert.equal(waRetryExternal.rows[0]?.count, "1");

      // Downgrading a workspace from three connected channels to a limit of two
      // keeps reads and reducing operations working without deleting data or
      // repairing rows manually.
      setChannelLimit("capacity-downgrade", 3);
      const downgradeHeaders = { ...headers("capacity-downgrade", true) };
      const downgradeIds: string[] = [];
      for (const label of ["a", "b", "c"]) {
        response = await app.inject({
          method: "POST",
          url: "/api/social/channels",
          headers: downgradeHeaders,
          payload: {
            platform: "X",
            displayName: `Downgrade ${label}`,
            externalAccountId: `downgrade-${label}`,
            status: "CONNECTED",
          },
        });
        assert.equal(response.statusCode, 201, response.body);
        downgradeIds.push((response.json().channel as { id: string }).id);
      }
      setChannelLimit("capacity-downgrade", 2);
      response = await app.inject({
        url: "/api/connections",
        headers: headers("capacity-downgrade"),
      });
      assert.equal(response.statusCode, 200, response.body);
      assert.equal(response.json().connections.length, 3);
      assert.ok(
        response.json().connections.every((row: { status: string }) => row.status === "CONNECTED"),
      );
      response = await app.inject({
        url: "/api/social/channels",
        headers: headers("capacity-downgrade"),
      });
      assert.equal(response.statusCode, 200, response.body);
      assert.equal(response.json().channels.length, 3);
      response = await app.inject({
        method: "PATCH",
        url: `/api/connections/ext_${downgradeIds[0]}/status`,
        headers: downgradeHeaders,
        payload: { status: "CONNECTED" },
      });
      assert.equal(response.statusCode, 200, response.body);
      response = await app.inject({
        method: "POST",
        url: "/api/social/channels",
        headers: downgradeHeaders,
        payload: {
          platform: "X",
          displayName: "Downgrade blocked",
          externalAccountId: "downgrade-blocked",
          status: "CONNECTED",
        },
      });
      assert.equal(response.statusCode, 403, response.body);
      response = await app.inject({
        method: "PATCH",
        url: `/api/connections/ext_${downgradeIds[0]}/status`,
        headers: downgradeHeaders,
        payload: { status: "DISCONNECTED" },
      });
      assert.equal(response.statusCode, 200, response.body);
      assert.equal(response.json().connection.status, "DISCONNECTED");
      response = await app.inject({
        method: "PATCH",
        url: `/api/connections/ext_${downgradeIds[0]}/status`,
        headers: downgradeHeaders,
        payload: { status: "CONNECTED" },
      });
      assert.equal(response.statusCode, 403, response.body);
      response = await app.inject({
        method: "PATCH",
        url: `/api/connections/ext_${downgradeIds[1]}/status`,
        headers: downgradeHeaders,
        payload: { status: "REVOKED" },
      });
      assert.equal(response.statusCode, 200, response.body);
      assert.equal(response.json().connection.status, "REVOKED");
      const downgradeRows = await db.pool.query<{
        social: string;
        external: string;
        connected: string;
      }>(
        `SELECT
           (SELECT count(*)::text FROM "SocialChannelConnection" WHERE "orgId"='capacity-downgrade') AS social,
           (SELECT count(*)::text FROM "ExternalConnection" WHERE "orgId"='capacity-downgrade') AS external,
           (SELECT count(*)::text FROM "ExternalConnection" WHERE "orgId"='capacity-downgrade' AND status='CONNECTED'::"ExternalConnectionStatus") AS connected`,
      );
      assert.deepEqual(downgradeRows.rows[0], {
        social: "3",
        external: "3",
        connected: "1",
      });
      response = await app.inject({
        url: "/api/connections",
        headers: headers("capacity-downgrade"),
      });
      assert.equal(response.statusCode, 200, response.body);
      assert.equal(response.json().connections.length, 3);

      // Even while a downgraded workspace remains above its limit, a reducing
      // operation is allowed rather than failing because the baseline is over.
      setChannelLimit("capacity-downgrade-over", 4);
      const overHeaders = { ...headers("capacity-downgrade-over", true) };
      const overIds: string[] = [];
      for (const label of ["a", "b", "c", "d"]) {
        response = await app.inject({
          method: "POST",
          url: "/api/social/channels",
          headers: overHeaders,
          payload: {
            platform: "X",
            displayName: `Over ${label}`,
            externalAccountId: `over-${label}`,
            status: "CONNECTED",
          },
        });
        assert.equal(response.statusCode, 201, response.body);
        overIds.push((response.json().channel as { id: string }).id);
      }
      setChannelLimit("capacity-downgrade-over", 2);
      response = await app.inject({
        method: "PATCH",
        url: `/api/connections/ext_${overIds[0]}/status`,
        headers: overHeaders,
        payload: { status: "DISCONNECTED" },
      });
      assert.equal(response.statusCode, 200, response.body);
      response = await app.inject({
        method: "PATCH",
        url: `/api/connections/ext_${overIds[1]}/status`,
        headers: overHeaders,
        payload: { status: "REVOKED" },
      });
      assert.equal(response.statusCode, 200, response.body);
      const overRows = await db.pool.query<{
        external: string;
        connected: string;
      }>(
        `SELECT
           (SELECT count(*)::text FROM "ExternalConnection" WHERE "orgId"='capacity-downgrade-over') AS external,
           (SELECT count(*)::text FROM "ExternalConnection" WHERE "orgId"='capacity-downgrade-over' AND status='CONNECTED'::"ExternalConnectionStatus") AS connected`,
      );
      assert.deepEqual(overRows.rows[0], { external: "4", connected: "2" });

      // A second OAuth provider (X) follows the same callback binding rules.
      const firstX = await startX("capacity-x");
      const firstXResult = await xCallback("capacity-x", firstX, "code-x-a");
      assert.equal(firstXResult.statusCode, 302, firstXResult.body);
      const xConnection = (
        await app.inject({ url: "/api/connections", headers: headers("capacity-x") })
      ).json().connections[0] as { id: string };
      const callsBeforeXNew = provider.xTokenCalls;
      const newX = await startX("capacity-x");
      const newXResult = await xCallback("capacity-x", newX, "code-x-new");
      assert.equal(newXResult.statusCode, 403, newXResult.body);
      assert.equal(provider.xTokenCalls, callsBeforeXNew, "new X OAuth denied before provider exchange");
      const boundX = await startX("capacity-x", xConnection.id);
      const boundXResult = await xCallback("capacity-x", boundX, "code-x-a");
      assert.equal(boundXResult.statusCode, 302, boundXResult.body);
      assert.equal(provider.xTokenCalls, callsBeforeXNew + 1);
      const boundXNew = await startX("capacity-x", xConnection.id);
      const boundXNewResult = await xCallback("capacity-x", boundXNew, "code-x-new");
      assert.equal(boundXNewResult.statusCode, 403, boundXNewResult.body);
      assert.deepEqual(await counts("capacity-x"), {
        social: "1",
        external: "1",
        connected: "1",
        pending: "0",
      });

      // Email OAuth callbacks use start-time selected connection binding too.
      const emailFirstState = await startEmail("capacity-email");
      response = await emailCallback(emailFirstState, "code-email-existing");
      assert.equal(response.statusCode, 302, response.body);
      assert.match(response.headers.location!, /email=connected/);
      const emailConnection = (
        await app.inject({
          url: "/api/email/connections",
          headers: headers("capacity-email"),
        })
      ).json().connections[0] as { id: string };
      const emailCallsBeforeNew = provider.emailTokenCalls;
      const emailNewState = await startEmail("capacity-email");
      response = await emailCallback(emailNewState, "code-email-new");
      assert.equal(response.statusCode, 302, response.body);
      assert.match(response.headers.location!, /email=error&code=forbidden/);
      assert.equal(provider.emailTokenCalls, emailCallsBeforeNew);
      const emailBoundState = await startEmail("capacity-email", emailConnection.id);
      response = await emailCallback(emailBoundState, "code-email-existing");
      assert.equal(response.statusCode, 302, response.body);
      assert.match(response.headers.location!, /email=connected/);
      assert.equal(provider.emailTokenCalls, emailCallsBeforeNew + 1);
      const emailBoundNewState = await startEmail("capacity-email", emailConnection.id);
      response = await emailCallback(emailBoundNewState, "code-email-new");
      assert.equal(response.statusCode, 302, response.body);
      assert.match(response.headers.location!, /email=error&code=forbidden/);
      assert.equal(provider.emailTokenCalls, emailCallsBeforeNew + 2);
      const emailRows = await db.pool.query<{ email: string; external: string }>(
        `SELECT
           (SELECT count(*)::text FROM "EmailConnection" WHERE "orgId"='capacity-email') AS email,
           (SELECT count(*)::text FROM "ExternalConnection" WHERE "orgId"='capacity-email') AS external`,
      );
      assert.deepEqual(emailRows.rows[0], { email: "1", external: "1" });

      // WhatsApp embedded signup denies an unverified new account before exchanging
      // the provider code, and reconnects only when the selected phone is already connected.
      const embeddedHeaders = {
        ...headers("capacity-whatsapp-embedded", true),
        "x-kasitek-org-id": "capacity-whatsapp-embedded",
      };
      response = await app.inject({
        method: "POST",
        url: "/api/whatsapp/connections",
        headers: embeddedHeaders,
        payload: whatsappPayload("phone-emb-1"),
      });
      assert.equal(response.statusCode, 201, response.body);
      const embeddedExisting = response.json().connection as { id: string };
      const oauthBeforeEmbedded = provider.whatsappOauthCalls;
      const listBeforeEmbedded = provider.phoneListCalls;
      const phonesBeforeEmbedded = provider.phoneCalls;
      response = await app.inject({
        method: "POST",
        url: "/api/whatsapp/onboarding/complete",
        headers: embeddedHeaders,
        payload: {
          code: "embedded-new",
          wabaId: "waba-capacity",
          phoneNumberId: "phone-emb-2",
        },
      });
      assert.equal(response.statusCode, 403, response.body);
      assert.equal(provider.whatsappOauthCalls, oauthBeforeEmbedded);
      assert.equal(provider.phoneListCalls, listBeforeEmbedded);
      assert.equal(provider.phoneCalls, phonesBeforeEmbedded);
      response = await app.inject({
        method: "POST",
        url: "/api/whatsapp/onboarding/complete",
        headers: embeddedHeaders,
        payload: { code: "embedded-unbound", wabaId: "waba-capacity" },
      });
      assert.equal(response.statusCode, 403, response.body);
      assert.equal(provider.whatsappOauthCalls, oauthBeforeEmbedded);
      response = await app.inject({
        method: "POST",
        url: "/api/whatsapp/onboarding/complete",
        headers: embeddedHeaders,
        payload: {
          code: "embedded-reconnect",
          wabaId: "waba-capacity",
          phoneNumberId: "phone-emb-1",
        },
      });
      assert.equal(response.statusCode, 200, response.body);
      assert.equal(response.json().connection.id, embeddedExisting.id);
      assert.ok(provider.whatsappOauthCalls > oauthBeforeEmbedded);
      assert.ok(provider.phoneListCalls > listBeforeEmbedded);
      assert.ok(provider.phoneCalls > phonesBeforeEmbedded);
      assert.deepEqual(await counts("capacity-whatsapp-embedded"), {
        social: "0",
        external: "1",
        connected: "1",
        pending: "0",
      });
    } finally {
      await app.close();
      await billing.close();
      await db.close();
      globalThis.fetch = savedEnv.fetch;
      for (const [key, value] of [
        ["BILLING_SERVICE_URL", savedEnv.url],
        ["BILLING_SERVICE_SECRET", savedEnv.secret],
        ["BILLING_SNAPSHOT_SECRET", savedEnv.snapshot],
      ] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      invalidateBillingSnapshot("capacity-oauth-race");
    }
  },
);
