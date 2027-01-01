import test from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { BillingEntitlementSnapshot } from "@kasitek-labs/contracts";
import { billingSnapshotToken } from "@kasitek-labs/server-support/billing-authority";
import type { Pool } from "pg";
import { buildApp } from "../src/app.js";
import { readConfig } from "../src/config.js";
import type { CoreContext } from "../src/context.js";
import { registerIdentityOrganisationRoutes } from "../src/routes/identity-organisations.js";
import { IDENTITY_ROUTES } from "../src/routes/index.js";
import {
  bearerToken,
  identityServiceTokenMatches,
  sanitizeSpectraGrant,
  spectraEntitlementFromSnapshot,
} from "../src/services/identity-organisations.js";

const TOKEN = "core-identity-service-token-value";
const BILLING_SECRET = "identity-org-billing-secret-000000000000000000";
const SNAPSHOT_SECRET = "identity-org-snapshot-secret-00000000000000000";

interface FixtureOptions {
  token?: string;
  identity?: { userId: string } | null;
  organisations?: Array<{ id: string; name: string; role: string }>;
  billing?: BillingFixture;
}

function snapshotFor(tenantId: string, overrides: Partial<BillingEntitlementSnapshot> = {}): BillingEntitlementSnapshot {
  const issuedAt = new Date();
  return {
    version: 1,
    accountId: `acct_${tenantId}`,
    product: "spectra",
    tenantId,
    revision: "1",
    access: "active",
    plan: { key: "spectra-free", name: "Spectra Pilot", version: 1 },
    subscription: null,
    features: {},
    limits: {},
    meters: {},
    credits: { balance: "0", reserved: "0", available: "0", currency: "ZAR" },
    issuedAt: issuedAt.toISOString(),
    expiresAt: new Date(issuedAt.getTime() + 300_000).toISOString(),
    ...overrides,
  };
}

interface BillingFixture {
  url: string;
  close(): Promise<void>;
}

async function startBilling(snapshots: Record<string, BillingEntitlementSnapshot>): Promise<BillingFixture> {
  const server: Server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    if (request.method === "GET" && url.pathname === "/internal/entitlements") {
      const tenantId = url.searchParams.get("tenantId") ?? "";
      const snapshot = snapshots[tenantId];
      if (!snapshot) {
        response.writeHead(404, { "content-type": "application/json" });
        response.end(JSON.stringify({ error: "not found" }));
        return;
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ snapshot, token: billingSnapshotToken(snapshot, SNAPSHOT_SECRET) }));
      return;
    }
    response.writeHead(404, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: "not found" }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function fixture(options: FixtureOptions = {}) {
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  const pool = {
    async query(sql: string, params: unknown[] = []) {
      queries.push({ sql, params });
      if (sql.includes('FROM "ExternalIdentity"')) {
        return { rows: options.identity === undefined ? [{ userId: "user-1" }] : options.identity ? [options.identity] : [] };
      }
      if (sql.includes('FROM "Organization" o')) {
        return { rows: options.organisations ?? [] };
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
  } as unknown as Pool;
  const config = readConfig({
    DATABASE_URL: "postgres://unused",
    LOG_LEVEL: "silent",
    ...(options.token === undefined ? { CORE_IDENTITY_SERVICE_TOKEN: TOKEN } : { CORE_IDENTITY_SERVICE_TOKEN: options.token }),
    ...(options.billing
      ? {
          BILLING_SERVICE_URL: options.billing.url,
          BILLING_SERVICE_SECRET: BILLING_SECRET,
          BILLING_SNAPSHOT_SECRET: SNAPSHOT_SECRET,
        }
      : {}),
  });
  const app = await buildApp({ pool, config } as CoreContext, [registerIdentityOrganisationRoutes]);
  return { app, queries };
}

test("service-token comparison rejects missing, wrong and differently-sized tokens", () => {
  assert.equal(identityServiceTokenMatches(TOKEN, TOKEN), true);
  assert.equal(identityServiceTokenMatches("other", TOKEN), false);
  assert.equal(identityServiceTokenMatches(undefined, TOKEN), false);
  assert.equal(identityServiceTokenMatches(TOKEN, undefined), false);
  assert.equal(bearerToken(`Bearer ${TOKEN}`), TOKEN);
  assert.equal(bearerToken(["Bearer other", "Bearer second"]), "other");
  assert.equal(bearerToken("Basic abc"), undefined);
  assert.equal(bearerToken(undefined), undefined);
});

test("Spectra grants fail closed unless explicitly enabled and keep only supported roles and limits", () => {
  assert.equal(sanitizeSpectraGrant(true), true);
  assert.equal(sanitizeSpectraGrant(false), undefined);
  assert.equal(sanitizeSpectraGrant(null), undefined);
  assert.equal(sanitizeSpectraGrant({ enabled: false, role: "owner" }), undefined);
  assert.equal(sanitizeSpectraGrant({ role: "owner" }), undefined);
  assert.equal(sanitizeSpectraGrant("owner"), undefined);
  assert.deepEqual(sanitizeSpectraGrant({ enabled: true, role: "editor", limits: { maxCasesPerRun: 9 } }), {
    enabled: true,
    role: "editor",
    limits: { maxCasesPerRun: 9 },
  });
  assert.deepEqual(sanitizeSpectraGrant({ enabled: true, role: "superadmin", limits: "bad" }), { enabled: true });
});

test("billing snapshots yield fail-closed Spectra entitlements and mapped limits", () => {
  assert.equal(spectraEntitlementFromSnapshot(null), undefined);
  assert.equal(spectraEntitlementFromSnapshot(snapshotFor("org", { features: { "feature.spectra.access": true }, access: "none" })), undefined);
  assert.deepEqual(spectraEntitlementFromSnapshot(snapshotFor("org", { features: { "feature.spectra.access": true }, access: "grace", limits: {} })), { enabled: true });
  assert.equal(spectraEntitlementFromSnapshot(snapshotFor("org", { features: { "feature.spectra.access": true }, access: "read_only" })), undefined);
  assert.equal(spectraEntitlementFromSnapshot(snapshotFor("org", { features: {} })), undefined);
  assert.deepEqual(
    spectraEntitlementFromSnapshot(snapshotFor("org", {
      features: { "feature.spectra.access": true },
      limits: {
        "limit.spectra.max_cases_per_run": 7,
        "limit.spectra.max_concurrent_runs": "2",
        "limit.spectra.max_cost_usd": 3.5,
        "limit.spectra.max_runs_per_day": 100,
        "limit.spectra.max_cases_per_run_extra": 1,
      },
    })),
    { enabled: true, limits: { maxCasesPerRun: 7, maxConcurrentRuns: 2, maxCostUsd: 3.5, maxRunsPerDay: 100 } },
  );
  assert.deepEqual(
    spectraEntitlementFromSnapshot(snapshotFor("org", { access: "trialing", features: { "feature.spectra.access": true } })),
    { enabled: true },
  );
});

test("identity organisations require the configured shared service token", async () => {
  const unconfigured = await fixture({ token: "" });
  try {
    const response = await unconfigured.app.inject({
      method: "GET",
      url: `/v1/identities/${encodeURIComponent("https://auth.example.test")}/subject-1/organisations`,
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    assert.equal(response.statusCode, 503);
  } finally {
    await unconfigured.app.close();
  }
  const { app } = await fixture();
  try {
    for (const headers of [{}, { authorization: "Bearer wrong" }, { authorization: `Basic ${TOKEN}` }]) {
      const response = await app.inject({
        method: "GET",
        url: `/v1/identities/${encodeURIComponent("https://auth.example.test")}/subject-1/organisations`,
        headers,
      });
      assert.equal(response.statusCode, 401);
      assert.deepEqual(response.json(), { error: "Core identity service token is invalid", code: "unauthorized" });
    }
  } finally {
    await app.close();
  }
});

test("identity organisations fail closed without billing and map active entitlements with billing", async () => {
  const noBilling = await fixture({
    organisations: [{ id: "no-billing-org", name: "No Billing", role: "OWNER" }],
  });
  try {
    const response = await noBilling.app.inject({
      method: "GET",
      url: `/v1/identities/${encodeURIComponent("https://auth.example.test")}/subject-1/organisations`,
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), {
      organisations: [
        {
          id: "no-billing-org",
          name: "No Billing",
          role: "owner",
          membershipRole: "OWNER",
          billingOwner: true,
          entitlements: {},
        },
      ],
    });
  } finally {
    await noBilling.app.close();
  }

  const billing = await startBilling({
    "org-owned": snapshotFor("org-owned", {
      features: { "feature.spectra.access": true },
      limits: { "limit.spectra.max_cases_per_run": 7, "limit.spectra.max_cost_usd": 3.5 },
    }),
    "org-admin-trialing": snapshotFor("org-admin-trialing", {
      access: "trialing",
      features: { "feature.spectra.access": true },
    }),
    "org-member-disabled": snapshotFor("org-member-disabled", { features: {} }),
  });
  const { app, queries } = await fixture({
    billing,
    organisations: [
      { id: "org-owned", name: "Owned", role: "OWNER" },
      { id: "org-admin-trialing", name: "Trialing", role: "ADMIN" },
      { id: "org-member-disabled", name: "Disabled", role: "MEMBER" },
    ],
  });
  try {
    const response = await app.inject({
      method: "GET",
      url: `/v1/identities/${encodeURIComponent("https://auth.example.test")}/${encodeURIComponent("subject/with/slash")}/organisations`,
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers["cache-control"], "no-store");
    assert.deepEqual(response.json(), {
      organisations: [
        {
          id: "org-owned",
          name: "Owned",
          role: "owner",
          membershipRole: "OWNER",
          billingOwner: true,
          entitlements: { spectra: { enabled: true, limits: { maxCasesPerRun: 7, maxCostUsd: 3.5 } } },
        },
        {
          id: "org-admin-trialing",
          name: "Trialing",
          role: "editor",
          membershipRole: "ADMIN",
          billingOwner: false,
          entitlements: { spectra: { enabled: true } },
        },
        {
          id: "org-member-disabled",
          name: "Disabled",
          role: "viewer",
          membershipRole: "MEMBER",
          billingOwner: false,
          entitlements: {},
        },
      ],
    });
    const identityQuery = queries.find((entry) => entry.sql.includes('FROM "ExternalIdentity"'));
    assert.equal(identityQuery?.params[0], "https://auth.example.test");
    assert.equal(identityQuery?.params[1], "subject/with/slash");
    const orgQuery = queries.find((entry) => entry.sql.includes('FROM "Organization" o'));
    assert.equal(orgQuery?.params[0], "user-1");
    assert.ok(orgQuery?.sql.includes('m."userId" = $1'));
  } finally {
    await app.close();
    await billing.close();
  }
});

test("Core registers the identity organisation membership route for product bridges", () => {
  assert.ok(IDENTITY_ROUTES.includes(registerIdentityOrganisationRoutes));
});

test("unlinked identities receive no organisations", async () => {
  const { app, queries } = await fixture({ identity: null, organisations: [{ id: "leak", name: "Leak", role: "OWNER" }] });
  try {
    const response = await app.inject({
      method: "GET",
      url: `/v1/identities/${encodeURIComponent("https://auth.example.test")}/unknown/organisations`,
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { organisations: [] });
    assert.equal(queries.some((entry) => entry.sql.includes('FROM "Organization" o')), false);
  } finally {
    await app.close();
  }
});
