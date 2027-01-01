import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  SignJWT,
  calculateJwkThumbprint,
  exportJWK,
  generateKeyPair,
  type JWK,
} from "jose";
import { parseBillingSnapshotToken } from "@kasitek-labs/server-support/billing-authority";
import type {
  CloudEntitlementSummary,
  CloudWorkspace,
} from "@kasitek-labs/contracts";
import { buildCloudApp } from "../src/app.js";
import { MemoryCloudStore } from "../src/store/memory.js";
import { CloudHttpError } from "../src/http/errors.js";
import { admitWorkspaceMemberSeat } from "../src/pairing/delegation.js";
import { TEST_ISSUER, sessionHeaders, testConfig as baseTestConfig } from "./helpers.js";
import { FakeBillingClient, PAID_PLAN, type FakeTenantConfig } from "./fake-billing.js";

const CLOUD_PUBLIC_URL = "https://cloud.example.test";
const ORIGIN = "https://cloud.example.test";
const SNAPSHOT_SECRET = "c".repeat(64);

function testConfig(overrides: Record<string, string> = {}) {
  return baseTestConfig(
    {
      CLOUD_PUBLIC_URL,
      CLOUD_FRONTEND_URL: CLOUD_PUBLIC_URL,
      CLOUD_BILLING_SERVICE_URL: "http://127.0.0.1:4510",
      CLOUD_BILLING_SERVICE_SECRET: "b".repeat(64),
      CLOUD_BILLING_SNAPSHOT_SECRET: SNAPSHOT_SECRET,
      ...overrides,
    },
    "d".repeat(64),
  );
}

async function setup(options: {
  tenant?: FakeTenantConfig;
  billing?: FakeBillingClient | null;
  configOverrides?: Record<string, string>;
} = {}) {
  const store = new MemoryCloudStore();
  const billing = options.billing === undefined ? new FakeBillingClient() : options.billing;
  if (billing && options.tenant) {
    billing.defaults = { ...billing.defaults, ...options.tenant };
  }
  const config = testConfig(options.configOverrides);
  const app = await buildCloudApp({
    config,
    store,
    billingClient: billing,
  });
  const headers = {
    ...sessionHeaders("owner@example.com", "Owner"),
    origin: ORIGIN,
  };
  const session = await app.inject({ method: "GET", url: "/api/v1/session", headers });
  assert.equal(session.statusCode, 200, session.body);
  const workspaceId = (session.json() as { workspaces: CloudWorkspace[] }).workspaces[0]!.id;
  return { app, store, billing, config, headers, workspaceId };
}

async function serverAssertion(input: {
  serverId: string;
  pairingId: string;
  workspaceId: string;
  cloudIssuer?: string;
  type?: string;
  product?: string;
  expiresInSeconds?: number;
}) {
  const { publicKey, privateKey } = await generateKeyPair("ES256", { extractable: true });
  const exported = await exportJWK(publicKey);
  const publicJwk: JWK = { kty: "EC", crv: "P-256", x: exported.x, y: exported.y };
  const kid = await calculateJwkThumbprint(publicJwk, "sha256");
  const now = Math.floor(Date.now() / 1000);
  const assertion = await new SignJWT({
    type: input.type ?? "nexus-entitlement-request",
    pairingId: input.pairingId,
    serverId: input.serverId,
    cloudIssuer: input.cloudIssuer ?? CLOUD_PUBLIC_URL,
    cloudWorkspaceId: input.workspaceId,
    product: input.product ?? "nexus",
    jti: randomUUID(),
  })
    .setProtectedHeader({ alg: "ES256", kid, typ: "JWT", jwk: publicJwk })
    .setIssuer(input.serverId)
    .setAudience(input.cloudIssuer ?? CLOUD_PUBLIC_URL)
    .setIssuedAt(now)
    .setExpirationTime(now + (input.expiresInSeconds ?? 60))
    .sign(privateKey);
  return { assertion, publicJwk, serverId: input.serverId, kid };
}

test("workspace entitlements return the verified signed product snapshot instead of the old stub", async () => {
  const paid: FakeTenantConfig = {
    ...PAID_PLAN,
    features: {
      "agents.feature.manage": true,
      "agents.feature.branding": true,
      "agents.feature.web_search": true,
    },
    limits: {
      "limit.agent_count": 3,
      "limit.agent_channels": 5,
      "limit.crawl_pages": 500,
      "limit.web_search_monthly": 250,
      "platform.limit.seats": 3,
    },
  };
  const { app, billing, headers, workspaceId } = await setup({ tenant: paid });
  try {
    const response = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/entitlements`,
      headers,
    });
    assert.equal(response.statusCode, 200, response.body);
    const summary = (response.json() as { entitlements: CloudEntitlementSummary }).entitlements;
    assert.equal(summary.configured, true);
    assert.equal(summary.linked, true);
    assert.equal(summary.organizationLinkRequired, false);
    assert.equal(summary.planKey, "kasitek-starter");
    assert.equal(summary.planName, "Starter");
    assert.equal(summary.access, "active");
    assert.deepEqual(summary.plan, { key: "kasitek-starter", name: "Starter", version: 1 });
    assert.ok(summary.features.includes("agents.feature.manage"));
    assert.ok(summary.features.includes("agents.feature.branding"));
    assert.equal(summary.limits["limit.agent_count"], 3);
    assert.equal(summary.limits["platform.limit.seats"], 3);
    assert.equal(summary.featureFlags?.["agents.feature.manage"], true);
    assert.equal(summary.snapshot?.tenantId, workspaceId);
    assert.equal(typeof summary.token, "string");
    const verified = parseBillingSnapshotToken(summary.token!, SNAPSHOT_SECRET);
    assert.deepEqual(verified, summary.snapshot);
    assert.equal(verified.product, "agents");
    assert.ok(billing && billing.calls.some((call) => call.method === "snapshot"));
  } finally {
    await app.close();
  }
});

test("disabled billing keeps the empty entitlement response explicit", async () => {
  const { app, headers, workspaceId } = await setup({ billing: null });
  try {
    const response = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/entitlements`,
      headers,
    });
    assert.equal(response.statusCode, 200, response.body);
    const summary = (response.json() as { entitlements: CloudEntitlementSummary }).entitlements;
    assert.equal(summary.configured, false);
    assert.equal(summary.linked, false);
    assert.equal(summary.snapshot, null);
    assert.equal(summary.token, null);
  } finally {
    await app.close();
  }
});

test("paired Agent Server assertion fetches the signed snapshot and rejects mismatched pairings", async () => {
  const paid: FakeTenantConfig = {
    ...PAID_PLAN,
    limits: { "limit.agent_count": 3, "limit.web_search_monthly": 250 },
  };
  const { app, store, billing, workspaceId } = await setup({ tenant: paid });
  try {
    const serverId = "srv_entitlement_1";
    const pairingId = "pair_entitlement_1";
    const { assertion, publicJwk } = await serverAssertion({
      serverId,
      pairingId,
      workspaceId,
    });
    const host = await store.createHost({
      workspaceId,
      name: "Entitled server",
      kind: "external",
      endpointUrl: "http://127.0.0.1:4310",
      routingMode: "direct",
      deviceId: "device-1",
      ownerAccountId: null,
      credentialCiphertext: null,
      status: "connected",
      version: "0.1.0",
      capabilities: [],
      serverIdentity: null,
      lastCheck: null,
      lastCheckedAt: null,
      pairingId,
      pairingStatus: "active",
      serverId,
      serverOrigin: "http://127.0.0.1:4310",
      serverPublicJwk: publicJwk as unknown as Record<string, unknown>,
      permissionCeiling: ["agents:read", "agents:write"],
      cloudIssuer: CLOUD_PUBLIC_URL,
    });
    assert.ok(host.pairingId);

    const response = await app.inject({
      method: "POST",
      url: "/v1/entitlements/snapshot",
      headers: { authorization: `NexusServer ${assertion}` },
      payload: {},
    });
    assert.equal(response.statusCode, 200, response.body);
    const body = response.json() as {
      configured: boolean;
      managed: boolean;
      workspaceId: string;
      snapshot: { tenantId: string; product: string; plan: { key: string } };
      token: string;
    };
    assert.equal(body.configured, true);
    assert.equal(body.managed, true);
    assert.equal(body.workspaceId, workspaceId);
    assert.equal(body.snapshot.tenantId, workspaceId);
    assert.equal(body.snapshot.product, "agents");
    assert.equal(body.snapshot.plan.key, "kasitek-starter");
    assert.equal(parseBillingSnapshotToken(body.token, SNAPSHOT_SECRET).tenantId, workspaceId);
    assert.ok(billing && billing.calls.some((call) => call.method === "snapshot"));

    const wrongPairing = await serverAssertion({
      serverId,
      pairingId: "pair_wrong",
      workspaceId,
    });
    const rejected = await app.inject({
      method: "POST",
      url: "/v1/entitlements/snapshot",
      headers: { authorization: `NexusServer ${wrongPairing.assertion}` },
      payload: {},
    });
    assert.equal(rejected.statusCode, 403);
    assert.equal(
      (rejected.json() as { error: { code: string } }).error.code,
      "PAIRING_MISMATCH",
    );

    const wrongProduct = await serverAssertion({
      serverId,
      pairingId,
      workspaceId,
      product: "growth",
    });
    const productRejected = await app.inject({
      method: "POST",
      url: "/v1/entitlements/snapshot",
      headers: { authorization: `NexusServer ${wrongProduct.assertion}` },
      payload: {},
    });
    assert.equal(productRejected.statusCode, 403);
    assert.equal(
      (productRejected.json() as { error: { code: string } }).error.code,
      "PRODUCT_MISMATCH",
    );
  } finally {
    await app.close();
  }
});

test("Nexus delegated access uses canonical Billing seat admission and denies excess members", async () => {
  const { app, store, billing, config, workspaceId } = await setup({
    tenant: {
      ...PAID_PLAN,
      limits: {
        ...PAID_PLAN.limits,
        "platform.limit.seats": 1,
      },
    },
  });
  try {
    assert.ok(billing);
    billing.seed(workspaceId, {
      ...PAID_PLAN,
      limits: { ...PAID_PLAN.limits, "platform.limit.seats": 1 },
    });
    const ownerAccount = await store.ensureAccount({
      issuer: TEST_ISSUER,
      subject: "owner@example.com",
      email: "owner@example.com",
      displayName: "Owner",
    });
    const ownerWorkspace = await store.getWorkspace(ownerAccount.id, workspaceId);
    assert.ok(ownerWorkspace);
    await admitWorkspaceMemberSeat({
      store,
      config,
      billing,
      account: ownerAccount,
      workspace: ownerWorkspace,
    });

    const memberAccount = await store.ensureAccount({
      issuer: TEST_ISSUER,
      subject: "member@example.com",
      email: "member@example.com",
      displayName: "Member",
    });
    await store.addWorkspaceMember(workspaceId, memberAccount.id, "member");
    const memberWorkspace = await store.getWorkspace(memberAccount.id, workspaceId);
    assert.ok(memberWorkspace);
    await assert.rejects(
      () =>
        admitWorkspaceMemberSeat({
          store,
          config,
          billing,
          account: memberAccount,
          workspace: memberWorkspace,
        }),
      (error: unknown) =>
        error instanceof CloudHttpError &&
        error.statusCode === 403 &&
        error.code === "BILLING_LIMIT_REACHED",
    );

    billing.seed(workspaceId, {
      ...PAID_PLAN,
      limits: { ...PAID_PLAN.limits, "platform.limit.seats": 2 },
    });
    await admitWorkspaceMemberSeat({
      store,
      config,
      billing,
      account: memberAccount,
      workspace: memberWorkspace,
    });
  } finally {
    await app.close();
  }
});
