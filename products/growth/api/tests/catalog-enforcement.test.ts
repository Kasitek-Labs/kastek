import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createHash, generateKeyPairSync, randomUUID } from "node:crypto";
import pg from "pg";
import { buildApp } from "../src/app.js";
import { readConfig } from "../src/config.js";
import { installPgTimestampParsers } from "../src/db.js";
import { sha256 } from "../src/identity/session.js";
import { registerAnalyticsRoutes } from "../src/routes/analytics.js";
import { registerBookingRoutes } from "../src/routes/bookings.js";
import { registerCustomerRoutes } from "../src/routes/customers.js";
import { registerInboxRoutes } from "../src/routes/inbox.js";
import { registerWhatsappInboxRoutes } from "../src/routes/whatsapp-inbox.js";
import { registerWhatsappMarketingRoutes } from "../src/routes/whatsapp.js";
import { invalidateBillingSnapshot } from "../src/services/billing-service.js";
import { encryptSocialSecret } from "../src/integrations/crypto.js";
import {
  startBillingFixture,
  TEST_BILLING_SECRET,
  TEST_SNAPSHOT_SECRET,
} from "./support/billing-test-server.js";

installPgTimestampParsers();

const database = process.env.CORE_CATALOG_ENFORCEMENT_TEST_DATABASE_URL;
const skip = database
  ? false
  : "Set CORE_CATALOG_ENFORCEMENT_TEST_DATABASE_URL to a disposable PostgreSQL database";

const ORIGIN = "http://localhost:3000";
const SESSION_TOKEN = "catalog-owner-session";
const OWNER = "catalog-owner";

async function setupSchema(url: string) {
  const schema = `catalog_enforcement_${randomUUID().replaceAll("-", "")}`;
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
      CREATE TYPE "OrgRole" AS ENUM('OWNER','ADMIN','MEMBER');
      CREATE TYPE "ExternalConnectionStatus" AS ENUM('CONNECTED','DISCONNECTED','NEEDS_ATTENTION','REVOKED');
      CREATE TYPE "WhatsappTemplateCategory" AS ENUM('MARKETING','UTILITY','AUTHENTICATION');
      CREATE TYPE "WhatsappTemplateStatus" AS ENUM('APPROVED','PENDING','REJECTED','DISABLED');
      CREATE TYPE "WhatsappCampaignStatus" AS ENUM('DRAFT','SCHEDULED','SENDING','PAUSED','COMPLETED','FAILED');
      CREATE TYPE "WhatsappRecipientStatus" AS ENUM('PENDING','QUEUED','SENDING','SENT','DELIVERED','READ','FAILED','BLOCKED','UNSUBSCRIBED','SKIPPED','PROCESSING');
      CREATE TABLE "User"(id text PRIMARY KEY,name text,email text,phone text,image text,"emailVerified" timestamp,"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW());
      CREATE TABLE "Session"(id text PRIMARY KEY,"userId" text,"refreshToken" text,"identityCheckedAt" timestamp,"providerRefreshedAt" timestamp,"sessionToken" text UNIQUE,expires timestamp,"lastActivityAt" timestamp);
      CREATE TABLE "Organization"(id text PRIMARY KEY,name text,slug text,logo text,"ownerId" text,"reportingTimezone" text DEFAULT 'UTC',"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW());
      CREATE TABLE "OrganizationMember"(id text PRIMARY KEY,"orgId" text,"userId" text,role "OrgRole","joinedAt" timestamp DEFAULT NOW(),"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW());
      CREATE TABLE "BillingSeatOutbox"(id text PRIMARY KEY,"tenantId" text,"membershipRef" text,action text,status text,role text,"sourceType" text,"sourceId" text,reason text,metadata jsonb DEFAULT '{}'::jsonb,revision integer DEFAULT 1,attempts integer DEFAULT 0,"nextAttemptAt" timestamp DEFAULT NOW(),"deliveredAt" timestamp,"lastError" text,"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW());
      CREATE TABLE "Conversation"(id text PRIMARY KEY,channel text,"customerIdentifier" text,"customerName" text,status text,"orgId" text,"externalConnectionId" text,"customerId" text,"lastMessageAt" timestamp,"lastReadAt" timestamp,"unreadCount" integer DEFAULT 0,starred boolean DEFAULT false,"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW());
      CREATE TABLE "Message"(id text PRIMARY KEY,"conversationId" text,sender text,content text,"contentType" text,"providerMetadata" jsonb,timestamp timestamp DEFAULT NOW());
      CREATE TABLE "SocialChannelConnection"(id text PRIMARY KEY,"userId" text,"orgId" text,platform text,status text,"displayName" text,handle text,"externalAccountId" text,"accessToken" text,"refreshToken" text,metadata jsonb,"lastSyncedAt" timestamp,"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW());
      CREATE TABLE "ExternalConnection"(id text PRIMARY KEY,"orgId" text,provider text,"sourceType" text,"sourceId" text,"displayName" text,handle text,status "ExternalConnectionStatus","credentialStatus" text,"healthStatus" text,"webhookStatus" text,"lastCheckedAt" timestamp,"lastError" text,metadata jsonb,"statusOverride" text,"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW());
      CREATE TABLE "Customer"(id text PRIMARY KEY,"orgId" text,"displayName" text,metadata jsonb,"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW());
      CREATE TABLE "CustomerIdentity"(id text PRIMARY KEY,"orgId" text,"customerId" text,channel text,"scopeId" text,"externalId" text,"identityKey" text,"displayName" text,metadata jsonb,"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW(),UNIQUE("orgId","identityKey"));
      CREATE TABLE "WhatsappContact"(id text PRIMARY KEY,"userId" text,"orgId" text,"customerId" text,phone text,"fullName" text,tags text[],location text,"listLabel" text,metadata jsonb,"optIn" boolean DEFAULT false,"optInSource" text,"optInDate" timestamp,"lastMarketingSent" timestamp,excluded boolean DEFAULT false,notes text,"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW());
      CREATE TABLE "WhatsappContactListMembership"(id text PRIMARY KEY,"userId" text,"orgId" text,"contactId" text,"listLabel" text,"fullName" text,tags text[],location text,metadata jsonb,"optIn" boolean DEFAULT false,"optInSource" text,"optInDate" timestamp,excluded boolean DEFAULT false,notes text,"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW());
      CREATE TABLE "BookingService"(id text PRIMARY KEY,"orgId" text,name text,description text,"durationMinutes" integer,active boolean DEFAULT true,"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW());
      CREATE TABLE "Booking"(id text PRIMARY KEY,"orgId" text,"serviceId" text,"customerId" text,"contactName" text,"contactPhone" text,"scheduledStart" timestamptz,"scheduledEnd" timestamptz,timezone text,status text,notes text,"createdById" text,"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW());
      CREATE TABLE "WhatsappConnection"(id text PRIMARY KEY,"userId" text,"orgId" text,"phoneNumberId" text,"phoneDisplayNumber" text,"accessTokenEncrypted" text,"wabaId" text,"authMethod" text,"currentQualityRating" text,"dailyLimitEstimate" integer,verified boolean DEFAULT false,"providerPermissions" jsonb,"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW());
      CREATE TABLE "WhatsappTemplate"(id text PRIMARY KEY,"userId" text,"orgId" text,"connectionId" text,"templateName" text,language text,category "WhatsappTemplateCategory" DEFAULT 'MARKETING',header text,body text,footer text,buttons jsonb,"variablesCount" integer DEFAULT 0,status "WhatsappTemplateStatus" DEFAULT 'PENDING',"lastSynced" timestamp,"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW(),UNIQUE("orgId","templateName",language));
      CREATE TABLE "WhatsappCampaign"(id text PRIMARY KEY,"userId" text,"orgId" text,"connectionId" text,"templateId" text,name text,description text,"templateName" text,"templateLanguage" text,"variableMappings" jsonb,"listLabel" text,"defaultBatchSize" integer,status "WhatsappCampaignStatus" DEFAULT 'DRAFT',"scheduledAt" timestamp,"launchedAt" timestamp,"completedAt" timestamp,"totalRecipients" integer DEFAULT 0,"sentCount" integer DEFAULT 0,"deliveredCount" integer DEFAULT 0,"readCount" integer DEFAULT 0,"failedCount" integer DEFAULT 0,"blockedCount" integer DEFAULT 0,"unsubscribedCount" integer DEFAULT 0,"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW());
      CREATE TABLE "WhatsappCampaignRecipient"(id text PRIMARY KEY,"campaignId" text,"contactId" text,"snapshotPhone" text,"snapshotFullName" text,"snapshotLocation" text,"snapshotListLabel" text,"snapshotMetadata" jsonb,status "WhatsappRecipientStatus" DEFAULT 'PENDING',"attemptCount" integer DEFAULT 1,"lastAttemptAt" timestamp,"waMessageId" text,"sentAt" timestamp,"deliveredAt" timestamp,"readAt" timestamp,"failedAt" timestamp,"errorCode" text,"errorMessage" text,"createdAt" timestamp DEFAULT NOW(),"updatedAt" timestamp DEFAULT NOW());
      CREATE TABLE "ConnectionCapacityAdmission"(id text PRIMARY KEY,"orgId" text NOT NULL,"expiresAt" timestamp NOT NULL,"createdAt" timestamp DEFAULT NOW());
      CREATE INDEX "ConnectionCapacityAdmission_orgId_expiresAt_idx" ON "ConnectionCapacityAdmission"("orgId","expiresAt");
    `);
    return { pool, close };
  } catch (error) {
    await close();
    throw error;
  }
}

async function seed(pool: pg.Pool) {
  await pool.query(
    `INSERT INTO "User"(id,name,email,"emailVerified") VALUES($1,'Catalog Owner','catalog@kasitek.test',NOW())`,
    [OWNER],
  );
  await pool.query(
    `INSERT INTO "Session"(id,"userId","refreshToken","identityCheckedAt","providerRefreshedAt","sessionToken",expires,"lastActivityAt")
     VALUES('session-catalog',$1,'r',NOW(),NOW(),$2,NOW()+INTERVAL '1 day',NOW())`,
    [OWNER, sha256(SESSION_TOKEN)],
  );
  for (const orgId of [
    "org-inbox",
    "org-contacts",
    "org-bookings",
    "org-templates",
    "org-campaigns",
    "org-campaign-send",
    "org-analytics",
    "read-only-inbox",
    "read-only-contacts",
    "grace-inbox",
    "grace-contacts",
    "no-access-inbox",
    "no-access-contacts",
    "no-access-bookings",
    "no-access-templates",
    "no-access-campaigns",
  ]) {
    await pool.query(
      `INSERT INTO "Organization"(id,name,slug,"ownerId") VALUES($1,$2,$1,$3)`,
      [orgId, orgId, OWNER],
    );
    await pool.query(
      `INSERT INTO "OrganizationMember"(id,"orgId","userId",role) VALUES($1,$2,$3,'OWNER'::"OrgRole")`,
      [`member-${orgId}`, orgId, OWNER],
    );
  }
  await pool.query(
    `INSERT INTO "Conversation"(id,channel,"customerIdentifier","customerName",status,"orgId","externalConnectionId","lastMessageAt","unreadCount")
     VALUES('conversation-inbox','email','email:box:customer@example.test','Catalog Customer','active','org-inbox','external-inbox',NOW(),1)`,
  );
  await pool.query(
    `INSERT INTO "ExternalConnection"(id,"orgId",provider,"sourceType","sourceId","displayName",handle,status,"credentialStatus","healthStatus","webhookStatus")
     VALUES('external-inbox','org-inbox','GOOGLE','EMAIL','mailbox','Catalog mailbox','catalog@example.test','CONNECTED'::"ExternalConnectionStatus",'VALID','HEALTHY','ACTIVE')`,
  );
  await pool.query(
    `INSERT INTO "Message"(id,"conversationId",sender,content,timestamp)
     VALUES('message-inbox','conversation-inbox','customer','Catalog inbox message',NOW())`,
  );
  await pool.query(
    `INSERT INTO "Customer"(id,"orgId","displayName") VALUES('customer-contacts','org-contacts','Catalog Contact')`,
  );
  await pool.query(
    `INSERT INTO "WhatsappContact"(id,"userId","orgId","customerId",phone,"fullName","listLabel","optIn","updatedAt")
     VALUES('contact-contacts',$1,'org-contacts','customer-contacts','+27820000123','Catalog Contact','Catalog List',true,NOW())`,
    [OWNER],
  );
  await pool.query(
    `INSERT INTO "WhatsappContactListMembership"(id,"userId","orgId","contactId","listLabel","fullName",tags,"optIn","updatedAt")
     VALUES('membership-contacts',$1,'org-contacts','contact-contacts','Catalog List','Catalog Contact',ARRAY[]::text[],true,NOW())`,
    [OWNER],
  );
  for (const [orgId, conversationId, label] of [
    ["read-only-inbox", "conversation-read-only-inbox", "Read Only Inbox"],
    ["grace-inbox", "conversation-grace-inbox", "Grace Inbox"],
  ] as const) {
    await pool.query(
      `INSERT INTO "ExternalConnection"(id,"orgId",provider,"sourceType","sourceId","displayName",status,"credentialStatus","healthStatus","webhookStatus")
       VALUES($1,$2,'GOOGLE','EMAIL','mailbox','Catalog mailbox','CONNECTED'::"ExternalConnectionStatus",'VALID','HEALTHY','ACTIVE')`,
      [`external-${orgId}`, orgId],
    );
    const whatsapp = orgId === "grace-inbox";
    if (whatsapp)
      await pool.query(
        `INSERT INTO "WhatsappConnection"(id,"userId","orgId","phoneNumberId","phoneDisplayNumber","accessTokenEncrypted","wabaId","authMethod","currentQualityRating","dailyLimitEstimate",verified,"providerPermissions")
         VALUES('connection-grace-inbox',$1,$2,'phone-grace','+27820000123','cipher','waba-grace','whatsapp_manual','UNKNOWN',100,true,'[]'::jsonb)`,
        [OWNER, orgId],
      );
    await pool.query(
      `INSERT INTO "Conversation"(id,channel,"customerIdentifier","customerName",status,"orgId","externalConnectionId","lastMessageAt","unreadCount")
       VALUES($1,$2,$3,$4,'active',$5,$6,NOW(),1)`,
      [
        conversationId,
        whatsapp ? "whatsapp" : "email",
        whatsapp ? "wa:connection-grace-inbox:+27820000123" : "email:box:customer@example.test",
        label,
        orgId,
        `external-${orgId}`,
      ],
    );
    await pool.query(
      `INSERT INTO "Message"(id,"conversationId",sender,content,timestamp)
       VALUES($1,$2,'customer','Catalog inbox message',NOW())`,
      [`message-${orgId}`, conversationId],
    );
  }
  for (const [orgId, prefix, label] of [
    ["read-only-contacts", "read-only", "Read Only Contact"],
    ["grace-contacts", "grace", "Grace Contact"],
  ] as const) {
    await pool.query(
      `INSERT INTO "Customer"(id,"orgId","displayName") VALUES($1,$2,$3)`,
      [`customer-${prefix}`, orgId, label],
    );
    await pool.query(
      `INSERT INTO "WhatsappContact"(id,"userId","orgId","customerId",phone,"fullName","listLabel","optIn","updatedAt")
       VALUES($1,$2,$3,$4,'+27820000124',$5,$6,true,NOW())`,
      [
        `contact-${prefix}`,
        OWNER,
        orgId,
        `customer-${prefix}`,
        label,
        `${label} List`,
      ],
    );
    await pool.query(
      `INSERT INTO "WhatsappContactListMembership"(id,"userId","orgId","contactId","listLabel","fullName",tags,"optIn","updatedAt")
       VALUES($1,$2,$3,$4,$5,$6,ARRAY[]::text[],true,NOW())`,
      [
        `membership-${prefix}`,
        OWNER,
        orgId,
        `contact-${prefix}`,
        `${label} List`,
        label,
      ],
    );
  }
  await pool.query(
    `INSERT INTO "BookingService"(id,"orgId",name,"durationMinutes",active)
     VALUES('service-bookings','org-bookings','Catalog Consultation',30,true)`,
  );
  const connectionSecret = encryptSocialSecret(
    readConfig({
      DATABASE_URL: database!,
      SOCIAL_TOKEN_ENCRYPTION_KEY: "catalog-enforcement-encryption-key",
    }),
    "synthetic-whatsapp-token",
  );
  await pool.query(
    `INSERT INTO "WhatsappConnection"(id,"userId","orgId","phoneNumberId","phoneDisplayNumber","accessTokenEncrypted","wabaId","authMethod","currentQualityRating","dailyLimitEstimate",verified,"providerPermissions")
     VALUES('connection-templates',$1,'org-templates','phone-1','+27820000001',$2,'waba-1','whatsapp_manual','UNKNOWN',100,true,'[]'::jsonb)`,
    [OWNER, connectionSecret],
  );
  await pool.query(
    `INSERT INTO "ExternalConnection"(id,"orgId",provider,"sourceType","sourceId","displayName",status,"credentialStatus","healthStatus","webhookStatus")
     VALUES('external-template-connection','org-templates','WHATSAPP','WHATSAPP','connection-templates','Catalog WhatsApp','CONNECTED'::"ExternalConnectionStatus",'VALID','HEALTHY','ACTIVE')`,
  );
  await pool.query(
    `INSERT INTO "WhatsappTemplate"(id,"userId","orgId","connectionId","templateName",language,category,body,status)
     VALUES('template-templates',$1,'org-templates','connection-templates','catalog_template','en','MARKETING','Hello','APPROVED'::"WhatsappTemplateStatus")`,
    [OWNER],
  );
  await pool.query(
    `INSERT INTO "WhatsappConnection"(id,"userId","orgId","phoneNumberId","phoneDisplayNumber","accessTokenEncrypted","wabaId","authMethod","currentQualityRating","dailyLimitEstimate",verified,"providerPermissions")
     VALUES('connection-campaigns',$1,'org-campaigns','phone-2','+27820000002',$2,'waba-2','whatsapp_manual','UNKNOWN',100,true,'[]'::jsonb)`,
    [OWNER, connectionSecret],
  );
  await pool.query(
    `INSERT INTO "WhatsappCampaign"(id,"userId","orgId","connectionId","templateId",name,"templateName","templateLanguage",status)
     VALUES('campaign-campaigns',$1,'org-campaigns','connection-campaigns',NULL,'Catalog Campaign','catalog_template','en','DRAFT'::"WhatsappCampaignStatus")`,
    [OWNER],
  );
  await pool.query(
    `INSERT INTO "WhatsappConnection"(id,"userId","orgId","phoneNumberId","phoneDisplayNumber","accessTokenEncrypted","wabaId","authMethod","currentQualityRating","dailyLimitEstimate",verified,"providerPermissions")
     VALUES('connection-send',$1,'org-campaign-send','phone-3','+27820000003',$2,'waba-3','whatsapp_manual','UNKNOWN',100,true,'[]'::jsonb)`,
    [OWNER, connectionSecret],
  );
  await pool.query(
    `INSERT INTO "WhatsappTemplate"(id,"userId","orgId","connectionId","templateName",language,category,body,status)
     VALUES('template-send',$1,'org-campaign-send','connection-send','send_template','en','MARKETING','Hello','APPROVED'::"WhatsappTemplateStatus")`,
    [OWNER],
  );
  await pool.query(
    `INSERT INTO "WhatsappCampaign"(id,"userId","orgId","connectionId","templateId",name,"templateName","templateLanguage",status)
     VALUES('campaign-send',$1,'org-campaign-send','connection-send','template-send','Send Campaign','send_template','en','PAUSED'::"WhatsappCampaignStatus")`,
    [OWNER],
  );
  await pool.query(
    `INSERT INTO "WhatsappCampaignRecipient"(id,"campaignId","contactId",status)
     VALUES('recipient-send','campaign-send','contact-missing','PENDING'::"WhatsappRecipientStatus")`,
  );
}

test(
  "current feature capability routes deny false, blocked or overridden snapshots and restore after refresh",
  { skip, timeout: 60000 },
  async () => {
    const db = await setupSchema(database!);
    const billing = await startBillingFixture();
    const savedEnv = {
      url: process.env.BILLING_SERVICE_URL,
      secret: process.env.BILLING_SERVICE_SECRET,
      snapshot: process.env.BILLING_SNAPSHOT_SECRET,
      fetch: globalThis.fetch,
    };
    const graphCalls = { count: 0 };
    process.env.BILLING_SERVICE_URL = billing.url;
    process.env.BILLING_SERVICE_SECRET = TEST_BILLING_SECRET;
    process.env.BILLING_SNAPSHOT_SECRET = TEST_SNAPSHOT_SECRET;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes("graph.facebook.com")) graphCalls.count += 1;
      return savedEnv.fetch!(input, init);
    }) as typeof fetch;

    const keys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const analyticsRequests: string[] = [];
    const analyticsServer = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk) => chunks.push(chunk));
      request.on("end", () => {
        const url = new URL(request.url!, "http://fixture");
        analyticsRequests.push(url.pathname);
        response.writeHead(200, { "content-type": "application/json" });
        if (url.pathname === "/internal/reporting/scopes/resolve") {
          response.end(
            JSON.stringify({
              scope_id: 17,
              root_scope_id: 17,
              scope_kind: "core_organization",
              owning_source_service: "core",
              external_source_id: url.searchParams.get("external_source_id"),
              parent_scope_id: null,
              reporting_timezone: "UTC",
            }),
          );
          return;
        }
        response.end(JSON.stringify({ scope_id: 17, rows: [], value: 42 }));
      });
    });
    await new Promise<void>((resolve) => analyticsServer.listen(0, "127.0.0.1", resolve));
    const analyticsAddress = analyticsServer.address();
    assert.ok(analyticsAddress && typeof analyticsAddress === "object");

    const config = readConfig({
      ...process.env,
      DATABASE_URL: database!,
      FRONTEND_URL: ORIGIN,
      ENVIRONMENT: "test",
      LOG_LEVEL: "silent",
      SOCIAL_TOKEN_ENCRYPTION_KEY: "catalog-enforcement-encryption-key",
      ANALYTICS_REPORTING_URL: `http://127.0.0.1:${analyticsAddress.port}`,
      ANALYTICS_REPORTING_RESOLVER_TOKEN: "resolver-private-fixture",
      ANALYTICS_REPORTING_PRIVATE_KEY: keys.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      ANALYTICS_REPORTING_KEY_ID: "catalog-test-key",
    });
    await seed(db.pool);
    const context = { config, pool: db.pool };
    const whatsappInboxOptions = {
      config,
      whatsapp: {
        listInboxConversations: async () => ({ conversations: [] }),
        listConversationMessages: async () => {
          throw new Error("Unexpected provider call");
        },
        sendConversationMessage: async () => {
          throw new Error("Unexpected provider call");
        },
        markConversationRead: async () => {
          throw new Error("Unexpected provider call");
        },
        downloadMessageAttachment: async () => {
          throw new Error("Unexpected provider call");
        },
      },
      publishEvent: async () => {},
      events: {
        publishConversationUpdated: async () => {},
        publishMessageCreated: async () => {},
        publishMessageUpdated: async () => {},
        publishMessageSendFailed: async () => {},
      },
    };
    const app = await buildApp(context, [
      (instance) => registerInboxRoutes(instance, context, whatsappInboxOptions),
      (instance) => registerWhatsappInboxRoutes(instance, context, whatsappInboxOptions as never),
      registerWhatsappMarketingRoutes,
      registerBookingRoutes,
      registerCustomerRoutes,
      registerAnalyticsRoutes,
    ]);
    const headers = (org: string, write = false) => ({
      cookie: `kasitek_session=${SESSION_TOKEN}`,
      "x-kasitek-org-id": org,
      ...(write ? { origin: ORIGIN, "content-type": "application/json" } : {}),
    });
    const setFeature = (org: string, key: string, allowed: boolean) => {
      if (allowed) billing.state.featureOverrides.delete(org);
      else billing.state.featureOverrides.set(org, { [key]: false });
      invalidateBillingSnapshot(org);
    };
    try {
      // Inbox: unified and WhatsApp direct routes enforce inbox.access.
      setFeature("org-inbox", "feature.inbox.access", false);
      let response = await app.inject({ url: "/api/inbox/conversations", headers: headers("org-inbox") });
      assert.equal(response.statusCode, 403, response.body);
      assert.match(response.body, /Shared inbox/);
      response = await app.inject({ url: "/api/whatsapp/inbox/conversations", headers: headers("org-inbox") });
      assert.equal(response.statusCode, 403, response.body);
      response = await app.inject({ url: "/api/inbox/conversations", headers: headers("no-access-inbox") });
      assert.equal(response.statusCode, 403, response.body);
      assert.match(response.body, /active billing plan/);
      setFeature("org-inbox", "feature.inbox.access", true);
      response = await app.inject({ url: "/api/inbox/conversations", headers: headers("org-inbox") });
      assert.equal(response.statusCode, 200, response.body);
      assert.equal(response.json().conversations.some((row: { id: string }) => row.id === "conversation-inbox"), true);

      // Contacts: customer detail and WhatsApp contacts require contacts.access.
      setFeature("org-contacts", "feature.contacts.access", false);
      response = await app.inject({ url: "/api/customers/customer-contacts", headers: headers("org-contacts") });
      assert.equal(response.statusCode, 403, response.body);
      response = await app.inject({ url: "/api/whatsapp/contacts", headers: headers("org-contacts") });
      assert.equal(response.statusCode, 403, response.body);
      response = await app.inject({
        method: "PATCH",
        url: "/api/whatsapp/contacts/contact-contacts",
        headers: headers("org-contacts", true),
        payload: { notes: "blocked" },
      });
      assert.equal(response.statusCode, 403, response.body);
      response = await app.inject({ url: "/api/customers/customer-contacts", headers: headers("no-access-contacts") });
      assert.equal(response.statusCode, 403, response.body);
      setFeature("org-contacts", "feature.contacts.access", true);
      response = await app.inject({ url: "/api/customers/customer-contacts", headers: headers("org-contacts") });
      assert.equal(response.statusCode, 200, response.body);
      assert.equal(response.json().customer.id, "customer-contacts");
      response = await app.inject({ url: "/api/whatsapp/contacts", headers: headers("org-contacts") });
      assert.equal(response.statusCode, 200, response.body);
      assert.equal(response.json().contacts.length, 1);

      // Bookings: all booking routes require bookings.access.
      setFeature("org-bookings", "feature.bookings.access", false);
      for (const [method, url, payload] of [
        ["GET", "/api/bookings", undefined],
        ["GET", "/api/bookings/services", undefined],
        ["POST", "/api/bookings/services", { name: "Blocked", durationMinutes: 30 }],
        ["POST", "/api/bookings", { serviceId: "service-bookings", contactName: "Blocked", scheduledStart: "2030-01-01T10:00:00Z" }],
        ["PATCH", "/api/bookings/missing", { status: "CONFIRMED" }],
        ["PATCH", "/api/bookings/services/service-bookings", { active: false }],
      ] as const) {
        response = await app.inject({
          method,
          url,
          headers: headers("org-bookings", method !== "GET"),
          ...(payload ? { payload } : {}),
        });
        assert.equal(response.statusCode, 403, `${method} ${url}: ${response.body}`);
      }
      response = await app.inject({ url: "/api/bookings/services", headers: headers("no-access-bookings") });
      assert.equal(response.statusCode, 403, response.body);
      setFeature("org-bookings", "feature.bookings.access", true);
      response = await app.inject({ url: "/api/bookings/services", headers: headers("org-bookings") });
      assert.equal(response.statusCode, 200, response.body);
      assert.equal(response.json().services[0].id, "service-bookings");

      // Templates: list/create/sync all require templates.manage; blocked sync makes zero provider calls.
      setFeature("org-templates", "feature.templates.manage", false);
      response = await app.inject({ url: "/api/whatsapp/templates", headers: headers("org-templates") });
      assert.equal(response.statusCode, 403, response.body);
      const graphBefore = graphCalls.count;
      response = await app.inject({
        method: "POST",
        url: "/api/whatsapp/connections/connection-templates/templates/sync",
        headers: headers("org-templates", true),
        payload: {},
      });
      assert.equal(response.statusCode, 403, response.body);
      assert.equal(graphCalls.count, graphBefore, "blocked template sync makes no provider call");
      response = await app.inject({ url: "/api/whatsapp/templates", headers: headers("no-access-templates") });
      assert.equal(response.statusCode, 403, response.body);
      setFeature("org-templates", "feature.templates.manage", true);
      response = await app.inject({ url: "/api/whatsapp/templates", headers: headers("org-templates") });
      assert.equal(response.statusCode, 200, response.body);
      assert.equal(response.json().templates[0].id, "template-templates");

      // Campaigns: manage gates listing/preflight; send gates queue mutations and restores.
      setFeature("org-campaigns", "feature.campaigns.manage", false);
      response = await app.inject({ url: "/api/whatsapp/campaigns", headers: headers("org-campaigns") });
      assert.equal(response.statusCode, 403, response.body);
      response = await app.inject({
        method: "POST",
        url: "/api/whatsapp/campaigns/preflight",
        headers: headers("org-campaigns", true),
        payload: { listLabel: "Catalog List" },
      });
      assert.equal(response.statusCode, 403, response.body);
      response = await app.inject({ url: "/api/whatsapp/campaigns", headers: headers("no-access-campaigns") });
      assert.equal(response.statusCode, 403, response.body);
      setFeature("org-campaigns", "feature.campaigns.manage", true);
      response = await app.inject({ url: "/api/whatsapp/campaigns", headers: headers("org-campaigns") });
      assert.equal(response.statusCode, 200, response.body);
      assert.equal(response.json().campaigns[0].id, "campaign-campaigns");

      setFeature("org-campaign-send", "feature.campaigns.send", false);
      response = await app.inject({
        method: "PATCH",
        url: "/api/whatsapp/campaigns/campaign-send",
        headers: headers("org-campaign-send", true),
        payload: { action: "resume" },
      });
      assert.equal(response.statusCode, 403, response.body);
      assert.equal(graphCalls.count, graphBefore, "blocked campaign send makes no provider call");
      response = await app.inject({
        method: "PATCH",
        url: "/api/whatsapp/campaigns/campaign-send",
        headers: headers("no-access-campaigns", true),
        payload: { action: "resume" },
      });
      assert.equal(response.statusCode, 403, response.body);
      setFeature("org-campaign-send", "feature.campaigns.send", true);
      response = await app.inject({
        method: "PATCH",
        url: "/api/whatsapp/campaigns/campaign-send",
        headers: headers("org-campaign-send", true),
        payload: { action: "resume" },
      });
      assert.equal(response.statusCode, 200, response.body);
      assert.equal(response.json().status, "SENDING");

      // Read-only snapshots keep inbox/contacts reads but deny mutations; grace writes stay allowed.
      response = await app.inject({
        url: "/api/inbox/conversations",
        headers: headers("read-only-inbox"),
      });
      assert.equal(response.statusCode, 200, response.body);
      assert.equal(
        response.json().conversations.some((row: { id: string }) => row.id === "conversation-read-only-inbox"),
        true,
      );
      response = await app.inject({
        method: "POST",
        url: "/api/inbox/conversation-read-only-inbox/messages",
        headers: headers("read-only-inbox", true),
        payload: { text: "blocked while read-only" },
      });
      assert.equal(response.statusCode, 403, response.body);
      assert.match(response.body, /read-only/);
      response = await app.inject({
        url: "/api/whatsapp/inbox/conversations",
        headers: headers("read-only-inbox"),
      });
      assert.equal(response.statusCode, 200, response.body);
      response = await app.inject({
        method: "PATCH",
        url: "/api/whatsapp/inbox/conversation-read-only-inbox",
        headers: headers("read-only-inbox", true),
        payload: { starred: true },
      });
      assert.equal(response.statusCode, 403, response.body);
      assert.match(response.body, /read-only/);
      response = await app.inject({
        url: "/api/whatsapp/contacts",
        headers: headers("read-only-contacts"),
      });
      assert.equal(response.statusCode, 200, response.body);
      assert.equal(response.json().contacts.length, 1);
      response = await app.inject({
        url: "/api/customers/customer-read-only",
        headers: headers("read-only-contacts"),
      });
      assert.equal(response.statusCode, 200, response.body);
      response = await app.inject({
        method: "PATCH",
        url: "/api/whatsapp/contacts/membership-read-only",
        headers: headers("read-only-contacts", true),
        payload: { notes: "blocked" },
      });
      assert.equal(response.statusCode, 403, response.body);
      assert.match(response.body, /read-only/);
      response = await app.inject({
        method: "PATCH",
        url: "/api/whatsapp/contacts/lists/Read%20Only%20Contact%20List",
        headers: headers("read-only-contacts", true),
        payload: { nextLabel: "Blocked List" },
      });
      assert.equal(response.statusCode, 403, response.body);
      assert.match(response.body, /read-only/);

      response = await app.inject({
        url: "/api/inbox/conversations",
        headers: headers("grace-inbox"),
      });
      assert.equal(response.statusCode, 200, response.body);
      response = await app.inject({
        method: "PATCH",
        url: "/api/whatsapp/inbox/conversation-grace-inbox",
        headers: headers("grace-inbox", true),
        payload: { starred: true },
      });
      assert.equal(response.statusCode, 200, response.body);
      const graceConversation = await db.pool.query(
        `SELECT starred FROM "Conversation" WHERE id='conversation-grace-inbox'`,
      );
      assert.equal(graceConversation.rows[0]?.starred, true);
      response = await app.inject({
        url: "/api/whatsapp/contacts",
        headers: headers("grace-contacts"),
      });
      assert.equal(response.statusCode, 200, response.body);
      response = await app.inject({
        method: "PATCH",
        url: "/api/whatsapp/contacts/membership-grace",
        headers: headers("grace-contacts", true),
        payload: { notes: "grace write" },
      });
      assert.equal(response.statusCode, 200, response.body);
      const graceContact = await db.pool.query(
        `SELECT notes FROM "WhatsappContactListMembership" WHERE id='membership-grace'`,
      );
      assert.equal(graceContact.rows[0]?.notes, "grace write");

      billing.state.accessOverrides.set("read-only-contacts", "active");
      invalidateBillingSnapshot("read-only-contacts");
      response = await app.inject({
        method: "PATCH",
        url: "/api/whatsapp/contacts/membership-read-only",
        headers: headers("read-only-contacts", true),
        payload: { notes: "restored write" },
      });
      assert.equal(response.statusCode, 200, response.body);
      const restoredContact = await db.pool.query(
        `SELECT notes FROM "WhatsappContactListMembership" WHERE id='membership-read-only'`,
      );
      assert.equal(restoredContact.rows[0]?.notes, "restored write");
      billing.state.accessOverrides.delete("read-only-contacts");
      invalidateBillingSnapshot("read-only-contacts");
      response = await app.inject({
        method: "PATCH",
        url: "/api/whatsapp/contacts/membership-read-only",
        headers: headers("read-only-contacts", true),
        payload: { notes: "blocked again" },
      });
      assert.equal(response.statusCode, 403, response.body);
      assert.match(response.body, /read-only/);

      // Analytics report query requires analytics.view; overview summary stays free.
      const report = {
        range_start: "2027-01-01T00:00:00Z",
        range_end: "2027-02-01T00:00:00Z",
        timezone: "UTC",
        metrics: ["campaign.delivery@1"],
      };
      setFeature("org-analytics", "feature.analytics.view", false);
      const analyticsBefore = analyticsRequests.length;
      response = await app.inject({
        method: "POST",
        url: "/api/analytics/query",
        headers: headers("org-analytics", true),
        payload: report,
      });
      assert.equal(response.statusCode, 403, response.body);
      assert.equal(analyticsRequests.length, analyticsBefore, "blocked analytics query does not reach reporting");
      setFeature("org-analytics", "feature.analytics.view", true);
      response = await app.inject({
        method: "POST",
        url: "/api/analytics/query",
        headers: headers("org-analytics", true),
        payload: report,
      });
      assert.equal(response.statusCode, 200, response.body);
      assert.ok(analyticsRequests.length > analyticsBefore);
    } finally {
      await app.close();
      await new Promise<void>((resolve, reject) =>
        analyticsServer.close((error) => (error ? reject(error) : resolve())),
      );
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
    }
  },
);
