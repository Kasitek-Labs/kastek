import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { Client, Pool } from "pg";
import type { CloudBillingOverview, CloudWorkspace, CloudWorkspaceOrganizationResponse } from "@kasitek-labs/contracts";
import { BillingClient } from "@kasitek-labs/server-support/billing-client";
import { buildCloudApp } from "../src/app.js";
import { runMigrations } from "../src/db/migrate.js";
import { schemaDirectory } from "../src/store/index.js";
import { PostgresCloudStore } from "../src/store/postgres.js";
import { sessionHeaders, testAccount, testConfig } from "./helpers.js";
// Integration test may exercise another product contract (boundary check skips tests).
import { buildApi as buildBillingApi } from "../../../../services/billing/src/api.js";
import { loadConfig as loadBillingConfig } from "../../../../services/billing/src/config.js";
import { createPool as createBillingPool } from "../../../../services/billing/src/db.js";
import { migrate as migrateBilling } from "../../../../services/billing/src/migrate-main.js";
import { seed as seedBilling } from "../../../../services/billing/src/seed-main.js";

const baseDatabaseUrl =
  process.env.CLOUD_TEST_DATABASE_URL ?? process.env.BILLING_TEST_DATABASE_URL ?? null;
const skip = baseDatabaseUrl
  ? false
  : "Set CLOUD_TEST_DATABASE_URL (or BILLING_TEST_DATABASE_URL) to a disposable PostgreSQL instance";

const INTERNAL_SECRET = "nexus-org-billing-internal-secret-000000000";
const SNAPSHOT_SECRET = "nexus-org-billing-snapshot-secret-0000000000";
const CORE_TOKEN = "nexus-org-core-service-token-000000000000";
const ORIGIN = "http://localhost:3000";
const TEST_ISSUER = "https://auth.example.test";

function databaseUrlFor(base: string, name: string): string {
  const [withoutQuery, ...queryParts] = base.split("?");
  const replaced = withoutQuery!.replace(/\/[^/]*$/, `/${name}`);
  return queryParts.length > 0 ? `${replaced}?${queryParts.join("?")}` : replaced;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function listen(server: Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address() as AddressInfo;
      resolve(address.port);
    });
  });
}

function close(server: Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

function startCoreStub(organizationsBySubject: Record<string, Array<Record<string, unknown>>>) {
  const calls: Array<{ subject: string; authorization: string | null }> = [];
  const server = createServer((request, response) => {
    const authorization = request.headers.authorization ?? null;
    if (authorization !== `Bearer ${CORE_TOKEN}`) {
      response.writeHead(401, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: "unauthorized" }));
      return;
    }
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const prefix = "/v1/identities/";
    if (!url.pathname.startsWith(prefix) || !url.pathname.endsWith("/organisations")) {
      response.writeHead(404, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: "not_found" }));
      return;
    }
    const rest = url.pathname.slice(prefix.length, -"/organisations".length);
    const [encodedIssuer, encodedSubject] = rest.split("/");
    if (!encodedIssuer || !encodedSubject) {
      response.writeHead(400, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: "bad_request" }));
      return;
    }
    const issuer = decodeURIComponent(encodedIssuer);
    const subject = decodeURIComponent(encodedSubject);
    calls.push({ subject, authorization });
    if (issuer !== TEST_ISSUER) {
      response.writeHead(404, { "content-type": "application/json" });
      response.end(JSON.stringify({ organisations: [] }));
      return;
    }
    response.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
    response.end(JSON.stringify({ organisations: organizationsBySubject[subject] ?? [] }));
  });
  return { server, calls };
}

test(
  "Nexus verified organization mapping shares one real Billing payer with Growth and Spectra",
  { skip },
  async () => {
    if (!baseDatabaseUrl) return;
    const admin = new Client({ connectionString: baseDatabaseUrl });
    await admin.connect();
    const suffix = randomBytes(5).toString("hex");
    const cloudDatabase = `cloud_nexus_org_${suffix}`;
    const billingDatabase = `billing_nexus_org_${suffix}`;
    let cloudPool: Pool | null = null;
    let billingPool: Pool | null = null;
    let cloudApp: Awaited<ReturnType<typeof buildCloudApp>> | null = null;
    let billingApp: Awaited<ReturnType<typeof buildBillingApi>> | null = null;
    const coreStub = startCoreStub({
      "owner@example.com": [
        { id: "org_a", name: "Acme", role: "owner", membershipRole: "OWNER", billingOwner: true, entitlements: {} },
        { id: "org_b", name: "Beta", role: "owner", membershipRole: "OWNER", billingOwner: true, entitlements: {} },
        { id: "org_c", name: "Admin Only", role: "editor", membershipRole: "ADMIN", billingOwner: false, entitlements: {} },
      ],
      "member@example.com": [
        { id: "org_a", name: "Acme", role: "viewer", membershipRole: "MEMBER", billingOwner: false, entitlements: {} },
      ],
      "other@example.com": [
        { id: "org_d", name: "Other Org", role: "owner", membershipRole: "OWNER", billingOwner: true, entitlements: {} },
      ],
      "parallel@example.com": [
        { id: "org_e", name: "Parallel Org", role: "owner", membershipRole: "OWNER", billingOwner: true, entitlements: {} },
      ],
      "legacy@example.com": [
        { id: "org_f", name: "Legacy Org", role: "owner", membershipRole: "OWNER", billingOwner: true, entitlements: {} },
      ],
    });
    try {
      await admin.query(`CREATE DATABASE "${cloudDatabase}"`);
      await admin.query(`CREATE DATABASE "${billingDatabase}"`);
      const cloudUrl = databaseUrlFor(baseDatabaseUrl, cloudDatabase);
      const billingUrl = databaseUrlFor(baseDatabaseUrl, billingDatabase);

      cloudPool = new Pool({ connectionString: cloudUrl, max: 8 });
      await runMigrations(cloudPool, schemaDirectory);
      const cloudStore = new PostgresCloudStore(cloudPool);

      await migrateBilling(billingUrl);
      await seedBilling(billingUrl);
      billingPool = createBillingPool(billingUrl);
      const billingConfig = loadBillingConfig({
        BILLING_DATABASE_URL: billingUrl,
        BILLING_INTERNAL_SECRET: INTERNAL_SECRET,
        BILLING_SNAPSHOT_SECRET: SNAPSHOT_SECRET,
        BILLING_RETURN_ORIGINS: ORIGIN,
        PAYSTACK_MODE: "test",
        BILLING_FREE_PLAN_KEY: "kasitek-free",
        BILLING_TAX_RATE_BPS: "0",
        BILLING_PROMO_DAILY_MICRO_USD: "100000000",
      });
      billingApp = await buildBillingApi(billingPool, billingConfig);
      await billingApp.listen({ host: "127.0.0.1", port: 0 });
      const billingAddress = billingApp.server.address() as AddressInfo;
      const billingHttpUrl = `http://127.0.0.1:${billingAddress.port}`;

      const corePort = await listen(coreStub.server);
      const coreUrl = `http://127.0.0.1:${corePort}`;

      cloudApp = await buildCloudApp({
        config: testConfig({
          CLOUD_STORE: "postgres",
          CLOUD_DATABASE_URL: cloudUrl,
          CLOUD_FRONTEND_URL: ORIGIN,
          CLOUD_PUBLIC_URL: "http://127.0.0.1:4160",
          CLOUD_BILLING_SERVICE_URL: billingHttpUrl,
          CLOUD_BILLING_SERVICE_SECRET: INTERNAL_SECRET,
          CLOUD_BILLING_SNAPSHOT_SECRET: SNAPSHOT_SECRET,
          CLOUD_CORE_API_URL: coreUrl,
          CLOUD_CORE_SERVICE_TOKEN: CORE_TOKEN,
        }),
        store: cloudStore,
      });

      const headersFor = (email: string, name = email) => ({
        ...sessionHeaders(email, name),
        origin: ORIGIN,
      });
      const sessionWorkspace = async (email: string, name = email): Promise<{ id: string; headers: Record<string, string> }> => {
        const headers = headersFor(email, name);
        const session = await cloudApp!.inject({ method: "GET", url: "/api/v1/session", headers });
        assert.equal(session.statusCode, 200, session.body);
        const workspaceId = (session.json() as { workspaces: CloudWorkspace[] }).workspaces[0]!.id;
        return { id: workspaceId, headers };
      };
      const linkOrganization = (workspaceId: string, headers: Record<string, string>, organizationId: string) =>
        cloudApp!.inject({
          method: "POST",
          url: `/api/v1/workspaces/${workspaceId}/organization`,
          headers,
          payload: { organizationId },
        });
      const billingOverview = async (workspaceId: string, headers: Record<string, string>) => {
        const response = await cloudApp!.inject({
          method: "GET",
          url: `/api/v1/workspaces/${workspaceId}/billing/overview`,
          headers,
        });
        return { response, body: response.statusCode === 200 ? (response.json() as { billing: CloudBillingOverview }).billing : null };
      };
      const billingClient = (product: "growth" | "spectra") =>
        new BillingClient({
          url: billingHttpUrl,
          secret: INTERNAL_SECRET,
          snapshotSecret: SNAPSHOT_SECRET,
          product,
          timeoutMs: 5_000,
        });
      const growth = billingClient("growth");
      const spectra = billingClient("spectra");
      const ensureOrg = (client: BillingClient, tenantId: string, email: string, payerOrganizationId: string) =>
        client.ensureAccount({
          tenantId,
          name: "Shared Org",
          billingEmail: email,
          ownerIssuer: TEST_ISSUER,
          ownerSubject: email,
          payerOrganizationId,
        });
      const accountIdForWorkspace = async (workspaceId: string) => {
        const result = await billingPool!.query<{ billing_account_id: string }>(
          `SELECT billing_account_id FROM billing.account_links
            WHERE product='agents' AND tenant_id=$1 AND status='active'`,
          [workspaceId],
        );
        return result.rows[0]?.billing_account_id ?? null;
      };
      const payerAccountCounts = async (accountId: string) => {
        const result = await billingPool!.query<{
          subscriptions: string;
          grants: string;
          wallets: string;
        }>(
          `SELECT
             (SELECT COUNT(*)::text FROM billing.subscriptions WHERE billing_account_id=$1) AS subscriptions,
             (SELECT COUNT(*)::text FROM billing.credit_grants g
                JOIN billing.credit_accounts c ON c.id=g.account_id
               WHERE c.billing_account_id=$1 AND g.source='PROMOTION') AS grants,
             (SELECT COUNT(*)::text FROM billing.credit_accounts WHERE billing_account_id=$1) AS wallets`,
          [accountId],
        );
        return result.rows[0]!;
      };

      // Owner has two organizations; member and other users are separate identities.
      const owner = await sessionWorkspace("owner@example.com", "Owner");
      const organizationState = await cloudApp.inject({
        method: "GET",
        url: `/api/v1/workspaces/${owner.id}/organization`,
        headers: owner.headers,
      });
      assert.equal(organizationState.statusCode, 200, organizationState.body);
      const state = organizationState.json() as CloudWorkspaceOrganizationResponse;
      assert.equal(state.mode, "core");
      assert.equal(state.canSelect, true);
      assert.deepEqual(
        state.organizations.map((entry) => [entry.id, entry.membershipRole, entry.billingOwner]),
        [
          ["org_a", "OWNER", true],
          ["org_b", "OWNER", true],
          ["org_c", "ADMIN", false],
        ],
      );
      assert.ok(coreStub.calls.every((call) => call.authorization === `Bearer ${CORE_TOKEN}`));
      const beforeLink = await billingOverview(owner.id, owner.headers);
      assert.equal(beforeLink.response.statusCode, 200, beforeLink.response.body);
      assert.equal(beforeLink.body?.linked, false);
      assert.equal(beforeLink.body?.organizationLinkRequired, true);
      assert.equal(await accountIdForWorkspace(owner.id), null);

      // Unauthorized organization selection is rejected by the server.
      const member = await sessionWorkspace("member@example.com", "Member");
      const memberAccount = await testAccount(cloudStore, "member@example.com", "Member");
      await cloudStore.addWorkspaceMember(owner.id, memberAccount.id, "member");
      const memberOnOwnerWorkspace = await linkOrganization(owner.id, member.headers, "org_a");
      assert.equal(memberOnOwnerWorkspace.statusCode, 403, memberOnOwnerWorkspace.body);
      const memberOwnWorkspace = await linkOrganization(member.id, member.headers, "org_a");
      assert.equal(memberOwnWorkspace.statusCode, 403, memberOwnWorkspace.body);
      assert.equal(memberOwnWorkspace.json().error.code, "ORGANIZATION_FORBIDDEN");
      const adminRole = await linkOrganization(owner.id, owner.headers, "org_c");
      assert.equal(adminRole.statusCode, 403, adminRole.body);
      const arbitrary = await linkOrganization(owner.id, owner.headers, "org_arbitrary");
      assert.equal(arbitrary.statusCode, 403, arbitrary.body);
      const other = await sessionWorkspace("other@example.com", "Other");
      const crossWorkspace = await linkOrganization(owner.id, other.headers, "org_a");
      assert.equal(crossWorkspace.statusCode, 404, crossWorkspace.body);
      const otherOrg = await linkOrganization(other.id, other.headers, "org_a");
      assert.equal(otherOrg.statusCode, 403, otherOrg.body);

      // Verified owner links org A once; relinking to org B is rejected.
      const linkedA = await linkOrganization(owner.id, owner.headers, "org_a");
      assert.equal(linkedA.statusCode, 200, linkedA.body);
      const relink = await linkOrganization(owner.id, owner.headers, "org_b");
      assert.equal(relink.statusCode, 409, relink.body);
      assert.equal(relink.json().error.code, "ORGANIZATION_LINK_CONFLICT");
      const replayed = await linkOrganization(owner.id, owner.headers, "org_a");
      assert.equal(replayed.statusCode, 200, replayed.body);
      const persisted = await cloudPool.query<{ core_organization_id: string }>(
        `SELECT core_organization_id FROM cloud_control.organization_links WHERE workspace_id=$1`,
        [owner.id],
      );
      assert.equal(persisted.rows[0]?.core_organization_id, "org_a");

      // Nexus activation creates/links the shared payer account via workspace tenant.
      const nexusA = await billingOverview(owner.id, owner.headers);
      assert.equal(nexusA.response.statusCode, 200, nexusA.response.body);
      assert.equal(nexusA.body?.linked, true);
      assert.deepEqual(nexusA.body?.organization, { id: "org_a", name: "Acme" });
      assert.equal(nexusA.body?.tenantId, owner.id);
      assert.equal(nexusA.body?.plan?.key, "kasitek-free");
      assert.equal(nexusA.body?.credits?.balance, "1000000");
      const accountA = nexusA.body!.accountId!;
      assert.ok(accountA);
      assert.equal(await accountIdForWorkspace(owner.id), accountA);
      const accountARow = await billingPool.query<{
        payer_organization_id: string;
        billing_email: string;
      }>(
        `SELECT payer_organization_id, billing_email FROM billing.accounts WHERE id=$1`,
        [accountA],
      );
      assert.equal(accountARow.rows[0]?.payer_organization_id, "org_a");
      assert.equal(accountARow.rows[0]?.billing_email, "owner@example.com");

      // Growth and Spectra resolve the same shared payer account with one subscription/starter grant.
      const growthA = await ensureOrg(growth, "org_a", "owner@example.com", "org_a");
      const spectraA = await ensureOrg(spectra, "org_a", "owner@example.com", "org_a");
      assert.equal(growthA.accountId, accountA);
      assert.equal(spectraA.accountId, accountA);
      const linksA = await billingPool.query<{ product: string; tenant_id: string }>(
        `SELECT product, tenant_id FROM billing.account_links
          WHERE billing_account_id=$1 AND status='active' ORDER BY product`,
        [accountA],
      );
      assert.deepEqual(linksA.rows, [
        { product: "agents", tenant_id: owner.id },
        { product: "growth", tenant_id: "org_a" },
        { product: "spectra", tenant_id: "org_a" },
      ]);
      assert.deepEqual(await payerAccountCounts(accountA), {
        subscriptions: "1",
        grants: "1",
        wallets: "1",
      });
      const growthSnapshotA = await growth.snapshot("org_a", true);
      const spectraSnapshotA = await spectra.snapshot("org_a", true);
      assert.equal(growthSnapshotA.accountId, accountA);
      assert.equal(spectraSnapshotA.accountId, accountA);
      assert.equal(growthSnapshotA.plan?.key, "kasitek-free");
      assert.equal(growthSnapshotA.credits.balance, "1000000");
      const duplicatePayer = await billingPool.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM billing.accounts WHERE payer_organization_id='org_a'`,
      );
      assert.equal(duplicatePayer.rows[0]?.count, "1");

      // Same owner can create and link a genuinely separate organization with its own payer.
      const createdB = await cloudApp.inject({
        method: "POST",
        url: "/api/v1/workspaces",
        headers: owner.headers,
        payload: { name: "Beta Workspace" },
      });
      assert.equal(createdB.statusCode, 201, createdB.body);
      const workspaceB = (createdB.json() as { workspace: CloudWorkspace }).workspace;
      const linkedB = await linkOrganization(workspaceB.id, owner.headers, "org_b");
      assert.equal(linkedB.statusCode, 200, linkedB.body);
      const nexusB = await billingOverview(workspaceB.id, owner.headers);
      assert.equal(nexusB.response.statusCode, 200, nexusB.response.body);
      const accountB = nexusB.body!.accountId!;
      assert.notEqual(accountB, accountA);
      const accountBRow = await billingPool.query<{ payer_organization_id: string }>(
        `SELECT payer_organization_id FROM billing.accounts WHERE id=$1`,
        [accountB],
      );
      assert.equal(accountBRow.rows[0]?.payer_organization_id, "org_b");
      assert.deepEqual(await payerAccountCounts(accountB), {
        subscriptions: "1",
        grants: "1",
        wallets: "1",
      });
      const stillA = await billingOverview(owner.id, owner.headers);
      assert.equal(stillA.body?.accountId, accountA);

      // Unrelated organization is isolated in identity, workspace access and billing.
      const linkedD = await linkOrganization(other.id, other.headers, "org_d");
      assert.equal(linkedD.statusCode, 200, linkedD.body);
      const nexusD = await billingOverview(other.id, other.headers);
      assert.equal(nexusD.response.statusCode, 200, nexusD.response.body);
      const accountD = nexusD.body!.accountId!;
      assert.notEqual(accountD, accountA);
      assert.notEqual(accountD, accountB);
      assert.equal(nexusD.body?.organization?.id, "org_d");
      assert.deepEqual(await payerAccountCounts(accountD), {
        subscriptions: "1",
        grants: "1",
        wallets: "1",
      });
      const crossOverview = await billingOverview(owner.id, other.headers);
      assert.equal(crossOverview.response.statusCode, 404, crossOverview.response.body);
      const crossOrganization = await cloudApp.inject({
        method: "GET",
        url: `/api/v1/workspaces/${owner.id}/organization`,
        headers: other.headers,
      });
      assert.equal(crossOrganization.statusCode, 404, crossOrganization.body);
      const crossLink = await linkOrganization(owner.id, other.headers, "org_d");
      assert.equal(crossLink.statusCode, 404, crossLink.body);

      // Parallel activation from Nexus, Growth and Spectra resolves one account.
      const parallel = await sessionWorkspace("parallel@example.com", "Parallel");
      const linkedE = await linkOrganization(parallel.id, parallel.headers, "org_e");
      assert.equal(linkedE.statusCode, 200, linkedE.body);
      const [parallelNexus, parallelGrowth, parallelSpectra] = await Promise.all([
        cloudApp.inject({
          method: "GET",
          url: `/api/v1/workspaces/${parallel.id}/billing/overview`,
          headers: parallel.headers,
        }),
        ensureOrg(growth, "org_e", "parallel@example.com", "org_e"),
        ensureOrg(spectra, "org_e", "parallel@example.com", "org_e"),
      ]);
      assert.equal(parallelNexus.statusCode, 200, parallelNexus.body);
      const parallelAccount = (parallelNexus.json() as { billing: CloudBillingOverview }).billing.accountId!;
      assert.ok(parallelAccount);
      assert.equal(parallelGrowth.accountId, parallelAccount);
      assert.equal(parallelSpectra.accountId, parallelAccount);
      const linksE = await billingPool.query<{ product: string; tenant_id: string }>(
        `SELECT product, tenant_id FROM billing.account_links
          WHERE billing_account_id=$1 AND status='active' ORDER BY product`,
        [parallelAccount],
      );
      assert.deepEqual(linksE.rows, [
        { product: "agents", tenant_id: parallel.id },
        { product: "growth", tenant_id: "org_e" },
        { product: "spectra", tenant_id: "org_e" },
      ]);
      assert.deepEqual(await payerAccountCounts(parallelAccount), {
        subscriptions: "1",
        grants: "1",
        wallets: "1",
      });

      // Legacy unmapped workspace account conflicts with an existing Growth payer
      // account: report ambiguity and never auto-merge.
      const legacy = await sessionWorkspace("legacy@example.com", "Legacy");
      const legacyAgents = new BillingClient({
        url: billingHttpUrl,
        secret: INTERNAL_SECRET,
        snapshotSecret: SNAPSHOT_SECRET,
        product: "agents",
        timeoutMs: 5_000,
      });
      const legacyAccount = await legacyAgents.ensureAccount({
        tenantId: legacy.id,
        name: "Legacy Nexus",
        billingEmail: "legacy@example.com",
        ownerIssuer: TEST_ISSUER,
        ownerSubject: "legacy@example.com",
      });
      const legacyGrowth = await ensureOrg(growth, "org_f", "legacy@example.com", "org_f");
      assert.notEqual(legacyGrowth.accountId, legacyAccount.accountId);
      const linkedF = await linkOrganization(legacy.id, legacy.headers, "org_f");
      assert.equal(linkedF.statusCode, 200, linkedF.body);
      const conflictOverview = await billingOverview(legacy.id, legacy.headers);
      assert.equal(conflictOverview.response.statusCode, 409, conflictOverview.response.body);
      assert.equal(conflictOverview.response.json().error.code, "BILLING_CONFLICT");
      const legacyAccounts = await billingPool.query<{ id: string; payer_organization_id: string | null }>(
        `SELECT id, payer_organization_id FROM billing.accounts
          WHERE id = ANY($1::text[]) ORDER BY id`,
        [[legacyAccount.accountId, legacyGrowth.accountId]],
      );
      assert.deepEqual(
        new Map(legacyAccounts.rows.map((row) => [row.id, row.payer_organization_id])),
        new Map([
          [legacyAccount.accountId, null],
          [legacyGrowth.accountId, "org_f"],
        ]),
      );
    } finally {
      await cloudApp?.close().catch(() => undefined);
      await billingApp?.close().catch(() => undefined);
      await billingPool?.end().catch(() => undefined);
      await cloudPool?.end().catch(() => undefined);
      await close(coreStub.server).catch(() => undefined);
      assert.match(cloudDatabase, /^cloud_nexus_org_[a-f0-9]{10}$/);
      assert.match(billingDatabase, /^billing_nexus_org_[a-f0-9]{10}$/);
      await admin.query(`DROP DATABASE IF EXISTS "${cloudDatabase}" WITH (FORCE)`).catch(() => undefined);
      await admin.query(`DROP DATABASE IF EXISTS "${billingDatabase}" WITH (FORCE)`).catch(() => undefined);
      await admin.end().catch(() => undefined);
    }
  },
);
