import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import {
  SignJWT,
  calculateJwkThumbprint,
  compactVerify,
  decodeJwt,
  decodeProtectedHeader,
  exportJWK,
  generateKeyPair,
  importJWK,
  type JWK,
} from "jose";
import type { CloudWorkspace } from "@kasitek-labs/contracts";
import { buildCloudApp } from "../src/app.js";
import { MemoryCloudStore } from "../src/store/memory.js";
import type { FetchLike } from "../src/hosts/verify.js";
import { permissionsForRole } from "../src/pairing/tokens.js";
import { attachProvisionedManagedHost } from "../src/pairing/enrollment.js";
import { createCloudTokenAuthority, sha256Hex } from "../src/pairing/tokens.js";
import { TEST_ISSUER, sessionHeaders, testConfig as baseTestConfig } from "./helpers.js";

interface BrowserKey {
  privateKey: CryptoKey;
  publicJwk: JWK;
  jkt: string;
}

async function browserKey(): Promise<BrowserKey> {
  const { publicKey, privateKey } = await generateKeyPair("ES256", { extractable: true });
  const exported = await exportJWK(publicKey);
  const publicJwk: JWK = { kty: "EC", crv: "P-256", x: exported.x, y: exported.y };
  return { privateKey, publicJwk, jkt: await calculateJwkThumbprint(publicJwk, "sha256") };
}

function b64url(value: string): string {
  return createHash("sha256").update(value).digest("base64url");
}

async function dpopProof(
  key: BrowserKey,
  input: { method: string; url: string; token?: string; htu?: string; htm?: string },
): Promise<string> {
  const target = new URL(input.url);
  const payload: Record<string, unknown> = {
    htm: input.htm ?? input.method.toUpperCase(),
    htu: input.htu ?? `${target.origin}${target.pathname}`,
    iat: Math.floor(Date.now() / 1000),
    jti: `proof-${Math.random().toString(36).slice(2)}-${Date.now()}`,
  };
  if (input.token) payload.ath = b64url(input.token);
  return new SignJWT(payload)
    .setProtectedHeader({ typ: "dpop+jwt", alg: "ES256", jwk: key.publicJwk })
    .sign(key.privateKey);
}

interface ServerKey {
  privateKey: CryptoKey;
  publicJwk: JWK;
}

async function serverKey(): Promise<ServerKey> {
  const { publicKey, privateKey } = await generateKeyPair("ES256", { extractable: true });
  const exported = await exportJWK(publicKey);
  return {
    privateKey,
    publicJwk: { kty: "EC", crv: "P-256", x: exported.x, y: exported.y },
  };
}

async function signServer(key: ServerKey, payload: Record<string, unknown>): Promise<string> {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "ES256", kid: "server-key", typ: "JWT", jwk: key.publicJwk })
    .sign(key.privateKey);
}

function pairingInfoPayload(input: {
  serverId: string;
  pairingId: string;
  serverOrigin: string;
  cloudIssuer: string;
  cloudWorkspaceId: string;
  permissionCeiling?: string[];
  exp?: number;
  iat?: number;
  codeExpiresAt?: string;
}) {
  const now = Math.floor(Date.now() / 1000);
  return {
    iss: input.serverId,
    aud: input.cloudIssuer,
    type: "nexus-pairing-info",
    pairingId: input.pairingId,
    serverId: input.serverId,
    serverOrigin: input.serverOrigin,
    cloudIssuer: input.cloudIssuer,
    cloudWorkspaceId: input.cloudWorkspaceId,
    product: "nexus",
    permissionCeiling: input.permissionCeiling ?? ["agents:read", "runs:read", "sessions:write"],
    codeExpiresAt: input.codeExpiresAt ?? new Date(Date.now() + 4 * 60_000).toISOString(),
    serverVersion: "0.9.0",
    resourceKinds: ["agent", "session", "run"],
    iat: input.iat ?? now,
    exp: input.exp ?? now + 300,
    jti: `info-${Math.random()}`,
  };
}

function receiptPayload(input: {
  serverId: string;
  pairingId: string;
  serverOrigin: string;
  cloudIssuer: string;
  cloudWorkspaceId: string;
  grantJti: string;
  permissionCeiling?: string[];
  permissions?: string[];
  serverVersion?: string | null;
}) {
  const now = Math.floor(Date.now() / 1000);
  return {
    iss: input.serverId,
    aud: input.cloudIssuer,
    type: "nexus-pairing-receipt",
    pairingId: input.pairingId,
    serverId: input.serverId,
    serverOrigin: input.serverOrigin,
    cloudIssuer: input.cloudIssuer,
    cloudWorkspaceId: input.cloudWorkspaceId,
    product: "nexus",
    permissionCeiling: input.permissionCeiling ?? ["agents:read", "runs:read", "sessions:write"],
    permissions: input.permissions ?? input.permissionCeiling ?? ["agents:read", "runs:read", "sessions:write"],
    grantJti: input.grantJti,
    completedAt: new Date().toISOString(),
    serverVersion: input.serverVersion === undefined ? "0.9.0" : input.serverVersion,
    resourceKinds: ["agent", "session", "run"],
    iat: now,
    exp: now + 300,
    jti: `receipt-${Math.random()}`,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const secretKey = "d".repeat(64);

function testConfig(overrides: Record<string, string> = {}) {
  return baseTestConfig(
    {
      CLOUD_PUBLIC_URL: "https://cloud.example.test",
      CLOUD_FRONTEND_URL: "https://cloud.example.test",
      ...overrides,
    },
    secretKey,
  );
}

async function setup(overrides: { fetchImpl?: FetchLike; store?: MemoryCloudStore } = {}) {
  const store = overrides.store ?? new MemoryCloudStore();
  const app = await buildCloudApp({
    config: testConfig(),
    store,
    ...(overrides.fetchImpl ? { fetchImpl: overrides.fetchImpl } : {}),
  });
  const ownerHeaders = sessionHeaders("owner@example.com", "Owner", {
    origin: "https://cloud.example.test",
    "x-cloud-device-id": "device-1",
  });
  const session = await app.inject({ method: "GET", url: "/api/v1/session", headers: ownerHeaders });
  assert.equal(session.statusCode, 200);
  const workspaceId = (session.json() as { workspaces: CloudWorkspace[] }).workspaces[0]!.id;
  return { app, store, workspaceId, ownerHeaders };
}

async function pairDirect(input: {
  app: Awaited<ReturnType<typeof buildCloudApp>>;
  store: MemoryCloudStore;
  workspaceId: string;
  headers: Record<string, string>;
  server: ServerKey;
  browser: BrowserKey;
  serverId?: string;
  pairingId?: string;
  endpointUrl?: string;
  ceiling?: string[];
  receiptPermissions?: string[];
  receiptKey?: ServerKey;
}) {
  const cloud = "https://cloud.example.test";
  const endpointUrl = input.endpointUrl ?? "http://127.0.0.1:4310";
  const serverId = input.serverId ?? "srv_direct_1";
  const pairingId = input.pairingId ?? `pair_${Math.random().toString(36).slice(2)}`;
  const ceiling = input.ceiling ?? ["agents:read", "runs:read", "sessions:write"];
  const info = await signServer(
    input.server,
    pairingInfoPayload({
      serverId,
      pairingId,
      serverOrigin: endpointUrl,
      cloudIssuer: cloud,
      cloudWorkspaceId: input.workspaceId,
      permissionCeiling: ceiling,
    }),
  );
  const startPath = `/api/v1/workspaces/${input.workspaceId}/hosts/pairing/start`;
  const start = await input.app.inject({
    method: "POST",
    url: startPath,
    headers: {
      ...input.headers,
      dpop: await dpopProof(input.browser, { method: "POST", url: `${cloud}${startPath}` }),
    },
    payload: {
      name: "Local server",
      endpointUrl,
      routingMode: "direct",
      code: "nxp_test_pairing_code_1234567890",
      deviceId: "device-1",
      serverInfo: info,
      clientVerification: {
        ok: true,
        category: "ok",
        serverIdentity: { tenantId: "spoofed", principalId: "spoofed", role: "admin" },
      },
    },
  });
  assert.equal(start.statusCode, 200, start.body);
  const startBody = start.json() as { pendingId: string; grantToken: string; pairing: Record<string, unknown> };
  const grant = decodeJwt(startBody.grantToken);
  const receipt = await signServer(
    input.receiptKey ?? input.server,
    receiptPayload({
      serverId,
      pairingId,
      serverOrigin: endpointUrl,
      cloudIssuer: cloud,
      cloudWorkspaceId: input.workspaceId,
      grantJti: String(grant.jti),
      permissionCeiling: ceiling,
      permissions:
        input.receiptPermissions ??
        (Array.isArray(grant.permissions) ? (grant.permissions as string[]) : ceiling),
    }),
  );
  const finalizePath = `/api/v1/workspaces/${input.workspaceId}/hosts/pairing/finalize`;
  const finalize = await input.app.inject({
    method: "POST",
    url: finalizePath,
    headers: input.headers,
    payload: { pendingId: startBody.pendingId, receipt },
  });
  return { start, startBody, grant, receipt, finalize };
}

test("direct pairing binds server identity, workspace, issuer, DPoP key and permission ceiling", async () => {
  const { app, store, workspaceId, ownerHeaders } = await setup();
  try {
    const server = await serverKey();
    const browser = await browserKey();
    const paired = await pairDirect({
      app,
      store,
      workspaceId,
      headers: ownerHeaders,
      server,
      browser,
      endpointUrl: "http://127.0.0.1:4310",
    });
    assert.equal(paired.finalize.statusCode, 200, paired.finalize.body);
    const finalized = paired.finalize.json() as { host: Record<string, unknown> };
    assert.equal(finalized.host.kind, "external");
    assert.equal(finalized.host.routingMode, "direct");
    assert.equal(finalized.host.pairingStatus, "active");
    assert.equal(finalized.host.hasCredential, false);
    assert.equal(finalized.host.serverId, "srv_direct_1");
    assert.equal(finalized.host.pairingId, finalized.host.pairingId);
    assert.equal(finalized.host.cloudIssuer, "https://cloud.example.test");
    assert.deepEqual(finalized.host.permissionCeiling, ["agents:read", "runs:read", "sessions:write"]);
    assert.equal(
      (finalized.host.serverIdentity as { tenantId: string }).tenantId,
      "srv_direct_1",
      "clientVerification must not set server identity",
    );
    assert.equal(paired.grant.aud, "srv_direct_1");
    assert.equal(paired.grant.iss, "https://cloud.example.test");
    assert.equal(paired.grant.workspace, workspaceId);
    assert.equal(paired.grant.pairing, finalized.host.pairingId);
    assert.equal(paired.grant.product, "nexus");
    assert.equal((paired.grant.cnf as { jkt?: string }).jkt, browser.jkt);
    assert.ok(Number(paired.grant.exp) - Number(paired.grant.iat) <= 300);
    const stored = await store.getHost(workspaceId, String(finalized.host.id));
    assert.ok(stored);
    assert.equal(stored!.credentialCiphertext, null);
    assert.deepEqual(stored!.serverPublicJwk, server.publicJwk as unknown as Record<string, unknown>);

    // Finalize replay is single-use.
    const replay = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/pairing/finalize`,
      headers: ownerHeaders,
      payload: { pendingId: (paired.startBody as { pendingId: string }).pendingId, receipt: paired.receipt },
    });
    assert.equal(replay.statusCode, 409);
    assert.equal((replay.json() as { error: { code: string } }).error.code, "PENDING_PAIRING_INVALID");

    // Issuing a browser access token requires a DPoP proof and binds the key.
    const hostId = String(finalized.host.id);
    const tokenPath = `/api/v1/workspaces/${workspaceId}/hosts/${hostId}/pairing/token`;
    const otherDevice = await app.inject({
      method: "POST", url: tokenPath, headers: { ...ownerHeaders, "x-cloud-device-id": "different" }, payload: {},
    });
    assert.equal(otherDevice.statusCode, 404);
    const noProof = await app.inject({ method: "POST", url: tokenPath, headers: ownerHeaders, payload: {} });
    assert.equal(noProof.statusCode, 401);
    assert.equal((noProof.json() as { error: { code: string } }).error.code, "DPOP_PROOF_INVALID");
    const wrongUri = await app.inject({
      method: "POST",
      url: tokenPath,
      headers: {
        ...ownerHeaders,
        dpop: await dpopProof(browser, {
          method: "POST",
          url: `https://cloud.example.test${tokenPath}`,
          htu: `https://cloud.example.test${tokenPath}?tampered=1`,
        }),
      },
      payload: {},
    });
    assert.equal(wrongUri.statusCode, 401);
    const issueProof = await dpopProof(browser, { method: "POST", url: `https://cloud.example.test${tokenPath}` });
    const issued = await app.inject({
      method: "POST",
      url: tokenPath,
      headers: {
        ...ownerHeaders,
        dpop: issueProof,
      },
      payload: {},
    });
    assert.equal(issued.statusCode, 200, issued.body);
    const duplicate = await app.inject({
      method: "POST", url: tokenPath, headers: { ...ownerHeaders, dpop: issueProof }, payload: {},
    });
    assert.equal(duplicate.statusCode, 401);
    assert.equal(duplicate.json().error.code, "DPOP_REPLAY");
    const access = (issued.json() as { accessToken: string }).accessToken;
    const claims = decodeJwt(access);
    assert.equal(claims.type, "nexus-delegated-access");
    assert.equal(claims.aud, "srv_direct_1");
    assert.equal(claims.workspace, workspaceId);
    assert.equal(claims.pairing, finalized.host.pairingId);
    assert.equal(claims.product, "nexus");
    assert.equal((claims.cnf as { jkt?: string }).jkt, browser.jkt);
    assert.deepEqual(claims.permissions, ["agents:read", "runs:read", "sessions:write"]);
    assert.ok(Number(claims.exp) - Number(claims.iat) <= 300);
    assert.equal(claims.sub, (await store.ensureAccount({ issuer: TEST_ISSUER, subject: "owner@example.com", email: "owner@example.com", displayName: "Owner" })).id);
  } finally {
    await app.close();
  }
});

test("direct pairing rejects wrong workspace, issuer, expiry, forged receipts, ceiling escalation and invalid proofs", async () => {
  const { app, store, workspaceId, ownerHeaders } = await setup();
  try {
    const server = await serverKey();
    const attacker = await serverKey();
    const browser = await browserKey();
    const cloud = "https://cloud.example.test";
    const startPath = `/api/v1/workspaces/${workspaceId}/hosts/pairing/start`;
    const baseInput = {
      name: "Local",
      endpointUrl: "http://127.0.0.1:4310",
      routingMode: "direct",
      code: "nxp_test_pairing_code_1234567890",
      deviceId: "device-1",
    };

    // Wrong Cloud workspace claim in signed server info.
    const wrongWorkspaceInfo = await signServer(
      server,
      pairingInfoPayload({
        serverId: "srv_1",
        pairingId: "pair_1",
        serverOrigin: baseInput.endpointUrl,
        cloudIssuer: cloud,
        cloudWorkspaceId: "11111111-1111-1111-1111-111111111111",
      }),
    );
    const wrongWorkspace = await app.inject({
      method: "POST",
      url: startPath,
      headers: { ...ownerHeaders, dpop: await dpopProof(browser, { method: "POST", url: `${cloud}${startPath}` }) },
      payload: { ...baseInput, serverInfo: wrongWorkspaceInfo },
    });
    assert.equal(wrongWorkspace.statusCode, 403);
    assert.equal((wrongWorkspace.json() as { error: { code: string } }).error.code, "WORKSPACE_MISMATCH");

    // Wrong Cloud issuer.
    const wrongIssuerInfo = await signServer(
      server,
      pairingInfoPayload({
        serverId: "srv_1",
        pairingId: "pair_1",
        serverOrigin: baseInput.endpointUrl,
        cloudIssuer: "https://other-cloud.example",
        cloudWorkspaceId: workspaceId,
      }),
    );
    const wrongIssuer = await app.inject({
      method: "POST",
      url: startPath,
      headers: { ...ownerHeaders, dpop: await dpopProof(browser, { method: "POST", url: `${cloud}${startPath}` }) },
      payload: { ...baseInput, serverInfo: wrongIssuerInfo },
    });
    assert.equal(wrongIssuer.statusCode, 403);
    assert.equal((wrongIssuer.json() as { error: { code: string } }).error.code, "ISSUER_MISMATCH");

    // Expired server info.
    const expiredInfo = await signServer(
      server,
      pairingInfoPayload({
        serverId: "srv_1",
        pairingId: "pair_1",
        serverOrigin: baseInput.endpointUrl,
        cloudIssuer: cloud,
        cloudWorkspaceId: workspaceId,
        iat: Math.floor(Date.now() / 1000) - 600,
        exp: Math.floor(Date.now() / 1000) - 10,
      }),
    );
    const expired = await app.inject({
      method: "POST",
      url: startPath,
      headers: { ...ownerHeaders, dpop: await dpopProof(browser, { method: "POST", url: `${cloud}${startPath}` }) },
      payload: { ...baseInput, serverInfo: expiredInfo },
    });
    assert.equal(expired.statusCode, 401);

    // Missing or wrong DPoP proof.
    const info = await signServer(
      server,
      pairingInfoPayload({
        serverId: "srv_1",
        pairingId: "pair_1",
        serverOrigin: baseInput.endpointUrl,
        cloudIssuer: cloud,
        cloudWorkspaceId: workspaceId,
      }),
    );
    const noProof = await app.inject({
      method: "POST",
      url: startPath,
      headers: ownerHeaders,
      payload: { ...baseInput, serverInfo: info },
    });
    assert.equal(noProof.statusCode, 401);
    const wrongProof = await app.inject({
      method: "POST",
      url: startPath,
      headers: {
        ...ownerHeaders,
        dpop: await dpopProof(browser, { method: "POST", url: "https://cloud.example.test/api/v1/other" }),
      },
      payload: { ...baseInput, serverInfo: info },
    });
    assert.equal(wrongProof.statusCode, 401);
    assert.equal((wrongProof.json() as { error: { code: string } }).error.code, "DPOP_PROOF_INVALID");

    // A receipt signed with a different key is rejected even though it is self-signed.
    const forged = await pairDirect({
      app,
      store,
      workspaceId,
      headers: ownerHeaders,
      server,
      browser,
      receiptKey: attacker,
      endpointUrl: "http://127.0.0.1:4311",
    });
    assert.equal(forged.finalize.statusCode, 401);
    assert.equal((forged.finalize.json() as { error: { code: string } }).error.code, "INVALID_SERVER_ASSERTION");

    // A receipt that claims permissions above the local ceiling is rejected.
    const escalated = await pairDirect({
      app,
      store,
      workspaceId,
      headers: ownerHeaders,
      server,
      browser,
      endpointUrl: "http://127.0.0.1:4312",
      ceiling: ["agents:read"],
      receiptPermissions: ["agents:read", "agents:write"],
    });
    assert.equal(escalated.finalize.statusCode, 403);
    assert.equal((escalated.finalize.json() as { error: { code: string } }).error.code, "PERMISSION_CEILING_EXCEEDED");

    // Members cannot initiate pairing and cannot connect a new host.
    const memberAccount = await store.ensureAccount({
      issuer: TEST_ISSUER,
      subject: "member@example.com",
      email: "member@example.com",
      displayName: "Member",
    });
    await store.addWorkspaceMember(workspaceId, memberAccount.id, "member");
    const memberHeaders = sessionHeaders("member@example.com", "Member", { origin: "https://cloud.example.test" });
    const memberStart = await app.inject({
      method: "POST",
      url: startPath,
      headers: { ...memberHeaders, dpop: await dpopProof(browser, { method: "POST", url: `${cloud}${startPath}` }) },
      payload: { ...baseInput, serverInfo: info },
    });
    assert.equal(memberStart.statusCode, 403);
  } finally {
    await app.close();
  }
});

test("pairing tokens follow live membership and role changes, and revocation blocks renewal", async () => {
  const { app, store, workspaceId, ownerHeaders } = await setup();
  try {
    const server = await serverKey();
    const ownerKey = await browserKey();
    const paired = await pairDirect({
      app,
      store,
      workspaceId,
      headers: ownerHeaders,
      server,
      browser: ownerKey,
      endpointUrl: "http://127.0.0.1:4320",
      ceiling: ["agents:read", "runs:read", "sessions:write", "agents:write", "providers:manage", "web_search:manage"],
    });
    assert.equal(paired.finalize.statusCode, 200, paired.finalize.body);
    const hostId = (paired.finalize.json() as { host: { id: string } }).host.id;

    const memberAccount = await store.ensureAccount({
      issuer: TEST_ISSUER,
      subject: "member@example.com",
      email: "member@example.com",
      displayName: "Member",
    });
    await store.addWorkspaceMember(workspaceId, memberAccount.id, "member");
    const memberHeaders = sessionHeaders("member@example.com", "Member", { "x-cloud-device-id": "device-1", origin: "https://cloud.example.test" });
    const memberKey = await browserKey();
    const tokenPath = `/api/v1/workspaces/${workspaceId}/hosts/${hostId}/pairing/token`;
    const issue = async (headers: Record<string, string>, key: BrowserKey) =>
      app.inject({
        method: "POST",
        url: tokenPath,
        headers: { ...headers, dpop: await dpopProof(key, { method: "POST", url: `https://cloud.example.test${tokenPath}` }) },
        payload: {},
      });
    const ownerIssued = await issue(ownerHeaders, ownerKey);
    assert.equal(ownerIssued.statusCode, 200, ownerIssued.body);
    const ownerPermissions = decodeJwt((ownerIssued.json() as { accessToken: string }).accessToken).permissions as string[];
    assert.ok(ownerPermissions.includes("providers:manage"));
    assert.ok(ownerPermissions.includes("web_search:manage"));
    const memberIssued = await issue(memberHeaders, memberKey);
    assert.equal(memberIssued.statusCode, 200, memberIssued.body);
    const memberClaims = decodeJwt((memberIssued.json() as { accessToken: string }).accessToken);
    // Member role gets the read/invoke subset, never agents:write/deploy.
    assert.deepEqual(memberClaims.permissions, ["agents:read", "runs:read", "sessions:write"]);

    // Live membership removal denies the next issuance immediately.
    await store.removeWorkspaceMember(workspaceId, memberAccount.id);
    const afterRemoval = await issue(memberHeaders, memberKey);
    assert.equal(afterRemoval.statusCode, 404);

    // A live downgrade changes the owner's next token permissions.
    await store.addWorkspaceMember(workspaceId, (await store.ensureAccount({
      issuer: TEST_ISSUER,
      subject: "owner@example.com",
      email: "owner@example.com",
      displayName: "Owner",
    })).id, "member");
    const downgraded = await issue(ownerHeaders, ownerKey);
    assert.equal(downgraded.statusCode, 200);
    assert.deepEqual(decodeJwt((downgraded.json() as { accessToken: string }).accessToken).permissions, [
      "agents:read",
      "runs:read",
      "sessions:write",
    ]);
    // Restore owner for revocation test.
    const ownerAccount = await store.ensureAccount({
      issuer: TEST_ISSUER,
      subject: "owner@example.com",
      email: "owner@example.com",
      displayName: "Owner",
    });
    await store.addWorkspaceMember(workspaceId, ownerAccount.id, "owner");

    // Members cannot request revocation grants; owners can.
    await store.addWorkspaceMember(workspaceId, memberAccount.id, "member");
    const revokePath = `/api/v1/workspaces/${workspaceId}/hosts/${hostId}/revoke-token`;
    const memberRevoke = await app.inject({
      method: "POST",
      url: revokePath,
      headers: { ...memberHeaders, dpop: await dpopProof(memberKey, { method: "POST", url: `https://cloud.example.test${revokePath}` }) },
      payload: {},
    });
    assert.equal(memberRevoke.statusCode, 403);
    const ownerRevoke = await app.inject({
      method: "POST",
      url: revokePath,
      headers: { ...ownerHeaders, dpop: await dpopProof(ownerKey, { method: "POST", url: `https://cloud.example.test${revokePath}` }) },
      payload: {},
    });
    assert.equal(ownerRevoke.statusCode, 200, ownerRevoke.body);
    const revokeClaims = decodeJwt((ownerRevoke.json() as { token: string }).token);
    assert.equal(revokeClaims.type, "nexus-pairing-revoke");
    assert.equal(revokeClaims.token_use, "nexus-pairing-revoke");
    assert.equal(revokeClaims.aud, "srv_direct_1");
    assert.equal((revokeClaims.cnf as { jkt?: string }).jkt, ownerKey.jkt);

    // Disconnect deletes the Cloud link; old tokens cannot be renewed.
    const deleted = await app.inject({
      method: "DELETE",
      url: `/api/v1/workspaces/${workspaceId}/hosts/${hostId}`,
      headers: ownerHeaders,
    });
    assert.equal(deleted.statusCode, 200);
    const afterDelete = await issue(ownerHeaders, ownerKey);
    assert.equal(afterDelete.statusCode, 404);
  } finally {
    await app.close();
  }
});

test("proxy pairing exchanges through the Cloud gateway and proxying uses per-user DPoP delegated tokens", async () => {
  const server = await serverKey();
  const cloud = "https://cloud.example.test";
  const calls: Array<{
    url: string;
    method: string;
    authorization: string | null;
    dpop: string | null;
  }> = [];
  let completedGrant: Record<string, unknown> | null = null;
  let inspectStatus = 200;
  let inspectPayloadOverride: Record<string, unknown> | null = null;
  let currentWorkspaceId = "";
  const completeStatus = 200;
  const fetchImpl: FetchLike = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? "GET").toUpperCase();
    const headers = new Headers(init?.headers);
    calls.push({
      url,
      method,
      authorization: headers.get("authorization"),
      dpop: headers.get("dpop"),
    });
    if (url === "https://agents.example.com/v1/pairing/inspect") {
      if (inspectStatus !== 200) return jsonResponse({ error: { code: "PAIRING_CODE_INVALID", message: "bad code" } }, inspectStatus);
      const info = await signServer(
        server,
        pairingInfoPayload({
          serverId: "srv_proxy_1",
          pairingId: "pair_proxy_1",
          serverOrigin: "https://agents.example.com",
          cloudIssuer: cloud,
          cloudWorkspaceId: (inspectPayloadOverride?.cloudWorkspaceId as string) ?? currentWorkspaceId,
          permissionCeiling: ["agents:read", "runs:read", "sessions:write", "agents:write"],
        }),
      );
      return jsonResponse({ serverInfo: info });
    }
    if (url === "https://agents.example.com/v1/pairing/complete" && method === "POST") {
      if (completeStatus !== 200) return jsonResponse({ error: { code: "PAIRING_CODE_USED", message: "used" } }, completeStatus);
      const auth = headers.get("authorization") ?? "";
      assert.match(auth, /^DPoP /);
      const grant = auth.slice("DPoP ".length);
      // Validate the gateway DPoP proof against the grant's cnf and access token hash.
      completedGrant = decodeJwt(grant) as Record<string, unknown>;
      const proof = headers.get("dpop") ?? "";
      const header = decodeProtectedHeader(proof) as Record<string, unknown>;
      assert.equal(header.typ, "dpop+jwt");
      const publicKey = await importJWK(header.jwk as JWK, "ES256");
      const verified = await compactVerify(proof, publicKey);
      const proofPayload = JSON.parse(new TextDecoder().decode(verified.payload)) as Record<string, unknown>;
      assert.equal(proofPayload.htm, "POST");
      assert.equal(proofPayload.htu, "https://agents.example.com/v1/pairing/complete");
      assert.equal(proofPayload.ath, b64url(grant));
      const jkt = await calculateJwkThumbprint(header.jwk as JWK, "sha256");
      assert.equal(jkt, (completedGrant.cnf as { jkt: string }).jkt);
      const receipt = await signServer(
        server,
        receiptPayload({
          serverId: "srv_proxy_1",
          pairingId: "pair_proxy_1",
          serverOrigin: "https://agents.example.com",
          cloudIssuer: cloud,
          cloudWorkspaceId: currentWorkspaceId,
          grantJti: String(completedGrant.jti),
          permissionCeiling: ["agents:read", "runs:read", "sessions:write", "agents:write"],
          permissions: ["agents:read", "runs:read", "sessions:write", "agents:write"],
        }),
      );
      return jsonResponse({ receipt });
    }
    if (url.startsWith("https://agents.example.com/v1/workspace/agents")) {
      const auth = headers.get("authorization") ?? "";
      if (!auth.startsWith("DPoP ")) return jsonResponse({ error: { code: "DPOP_REQUIRED" } }, 401);
      const token = auth.slice("DPoP ".length);
      const proof = headers.get("dpop") ?? "";
      const header = decodeProtectedHeader(proof) as Record<string, unknown>;
      const publicKey = await importJWK(header.jwk as JWK, "ES256");
      const verified = await compactVerify(proof, publicKey);
      const proofPayload = JSON.parse(new TextDecoder().decode(verified.payload)) as Record<string, unknown>;
      assert.equal(proofPayload.ath, b64url(token));
      assert.equal(proofPayload.htm, method);
      assert.equal(proofPayload.htu, "https://agents.example.com/v1/workspace/agents");
      return jsonResponse({ agents: [{ id: "agent-1", name: "Support" }] });
    }
    if (url === "https://agents.example.com/v1/pairing/revoke") {
      assert.equal(method, "POST");
      return jsonResponse({ ok: true });
    }
    if (url === "https://agents.example.com/v1/capabilities") {
      return jsonResponse({ tenantId: "t", principalId: "p", role: "user", resourceKinds: [], defaultScope: {} });
    }
    return jsonResponse({ error: { code: "NOT_FOUND" } }, 404);
  };
  const { app, store, workspaceId, ownerHeaders } = await setup({ fetchImpl });
  currentWorkspaceId = workspaceId;
  try {
    const startPath = `/api/v1/workspaces/${workspaceId}/hosts/pairing/start`;
    const start = await app.inject({
      method: "POST",
      url: startPath,
      headers: ownerHeaders,
      payload: {
        name: "Remote server",
        endpointUrl: "https://agents.example.com",
        routingMode: "proxy",
        code: "nxp_valid_proxy_code_1234567890",
        deviceId: "device-1",
      },
    });
    assert.equal(start.statusCode, 201, start.body);
    const started = start.json() as { host: { id: string; pairingStatus: string; hasCredential: boolean; serverId: string; pairingId: string }; mode: string };
    assert.equal(started.mode, "proxy");
    assert.equal(started.host.pairingStatus, "active");
    assert.equal(started.host.hasCredential, false);
    assert.equal(started.host.serverId, "srv_proxy_1");
    assert.equal(started.host.pairingId, "pair_proxy_1");
    assert.equal(completedGrant?.aud, "srv_proxy_1");
    assert.equal(completedGrant?.workspace, workspaceId);
    assert.equal(completedGrant?.pairing, "pair_proxy_1");
    const stored = await store.getHost(workspaceId, started.host.id);
    assert.equal(stored?.credentialCiphertext, null);
    assert.equal(stored?.pairingStatus, "active");

    // Proxied request uses the per-user delegated token, never a shared key.
    const callsBefore = calls.length;
    const proxied = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/hosts/${started.host.id}/server/v1/workspace/agents`,
      headers: ownerHeaders,
    });
    assert.equal(proxied.statusCode, 200, proxied.body);
    assert.deepEqual(proxied.json(), { agents: [{ id: "agent-1", name: "Support" }] });
    const proxyCall = calls.slice(callsBefore).find((call) => call.url === "https://agents.example.com/v1/workspace/agents");
    assert.ok(proxyCall);
    const token = (proxyCall!.authorization ?? "").slice("DPoP ".length);
    const claims = decodeJwt(token);
    assert.equal(claims.type, "nexus-delegated-access");
    assert.equal(claims.aud, "srv_proxy_1");
    assert.equal(claims.workspace, workspaceId);
    assert.equal(claims.pairing, "pair_proxy_1");
    assert.equal(claims.channel, "gateway");
    assert.equal((claims.cnf as { jkt?: string }).jkt, await calculateJwkThumbprint((decodeProtectedHeader(proxyCall!.dpop ?? "") as { jwk: JWK }).jwk, "sha256"));
    assert.ok(Number(claims.exp) - Number(claims.iat) <= 300);
    assert.ok(!(proxyCall!.authorization ?? "").startsWith("Bearer "));

    // Live role downgrade changes the permissions on the next proxy request.
    const ownerAccount = await store.ensureAccount({
      issuer: TEST_ISSUER,
      subject: "owner@example.com",
      email: "owner@example.com",
      displayName: "Owner",
    });
    await store.addWorkspaceMember(workspaceId, ownerAccount.id, "member");
    const callsBeforeMember = calls.length;
    const memberProxy = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/hosts/${started.host.id}/server/v1/workspace/agents`,
      headers: ownerHeaders,
    });
    assert.equal(memberProxy.statusCode, 200, memberProxy.body);
    const memberCall = calls.slice(callsBeforeMember).find((call) => call.url === "https://agents.example.com/v1/workspace/agents");
    const memberClaims = decodeJwt((memberCall!.authorization ?? "").slice("DPoP ".length));
    assert.deepEqual(memberClaims.permissions, ["agents:read", "runs:read", "sessions:write"]);
    await store.addWorkspaceMember(workspaceId, ownerAccount.id, "owner");

    // Wrong workspace in signed server info rejects before exchanging.
    inspectPayloadOverride = { cloudWorkspaceId: "22222222-2222-2222-2222-222222222222" };
    const wrongWorkspace = await app.inject({
      method: "POST",
      url: startPath,
      headers: ownerHeaders,
      payload: {
        name: "Wrong workspace",
        endpointUrl: "https://agents.example.com",
        routingMode: "proxy",
        code: "nxp_valid_proxy_code_1234567890",
      },
    });
    assert.equal(wrongWorkspace.statusCode, 403);
    assert.equal((wrongWorkspace.json() as { error: { code: string } }).error.code, "WORKSPACE_MISMATCH");
    inspectPayloadOverride = null;

    // Remote Agent Server error is surfaced with status and does not create a host.
    inspectStatus = 404;
    const wrongCode = await app.inject({
      method: "POST",
      url: startPath,
      headers: ownerHeaders,
      payload: {
        name: "Wrong code",
        endpointUrl: "https://agents.example.com",
        routingMode: "proxy",
        code: "wrong-code-1234567890",
      },
    });
    assert.equal(wrongCode.statusCode, 404);
    assert.equal((wrongCode.json() as { error: { code: string } }).error.code, "PAIRING_CODE_INVALID");
    inspectStatus = 200;

    // Disconnect revokes on the remote Agent Server too.
    const callsBeforeDelete = calls.length;
    const deleted = await app.inject({
      method: "DELETE",
      url: `/api/v1/workspaces/${workspaceId}/hosts/${started.host.id}`,
      headers: ownerHeaders,
    });
    assert.equal(deleted.statusCode, 200, deleted.body);
    assert.equal((deleted.json() as { remoteRevoked?: boolean }).remoteRevoked, true);
    const revokeCall = calls.slice(callsBeforeDelete).find((call) => call.url === "https://agents.example.com/v1/pairing/revoke");
    assert.ok(revokeCall);
    const revokeClaims = decodeJwt((revokeCall!.authorization ?? "").slice("DPoP ".length));
    assert.equal(revokeClaims.type, "nexus-pairing-revoke");
    assert.equal(revokeClaims.aud, "srv_proxy_1");
    assert.equal(revokeClaims.pairing, "pair_proxy_1");
  } finally {
    await app.close();
  }
});

test("permissionsForRole grants provider and web search management only to owners and admins", () => {
  const ceiling = ["agents:read", "providers:manage", "web_search:manage"];
  assert.deepEqual(permissionsForRole("owner", ceiling), ceiling);
  assert.deepEqual(permissionsForRole("admin", ceiling), ceiling);
  assert.deepEqual(permissionsForRole("member", ceiling), ["agents:read"]);

  // A host ceiling never widens: management grants appear only when the server
  // itself allowed them, and a narrower host ceiling is respected verbatim.
  assert.deepEqual(permissionsForRole("owner", ["agents:read", "providers:manage"]), [
    "agents:read",
    "providers:manage",
  ]);
  assert.deepEqual(permissionsForRole("admin", ["agents:read", "web_search:manage"]), [
    "agents:read",
    "web_search:manage",
  ]);
  assert.deepEqual(permissionsForRole("member", ["agents:read", "providers:manage"]), ["agents:read"]);
  assert.deepEqual(permissionsForRole("owner", []), []);
  assert.deepEqual(permissionsForRole("owner", ["providers:manage", "not-real:grant"]), ["providers:manage"]);
});

async function signEnrollmentClaim(
  key: ServerKey,
  input: {
    serverId: string;
    enrollmentId: string;
    issuer: string;
    serverOrigin: string;
    pairingId?: string;
    approvedPermissions?: string[];
    product?: string;
    keyThumbprint?: string;
    jwk?: JWK;
    typ?: string;
    exp?: number;
    iat?: number;
  },
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const jwk = input.jwk ?? key.publicJwk;
  const thumbprint = input.keyThumbprint ?? (await calculateJwkThumbprint(jwk, "sha256"));
  return new SignJWT({
    type: "nexus-enrollment-claim",
    product: input.product ?? "nexus",
    iss: input.serverId,
    sub: input.enrollmentId,
    aud: input.issuer,
    server_id: input.serverId,
    server_origin: input.serverOrigin,
    key_thumbprint: thumbprint,
    pairing_id: input.pairingId ?? `pair_${Math.random().toString(36).slice(2)}`,
    approved_permissions: input.approvedPermissions ?? ["agents:read", "sessions:write", "runs:read"],
    server_version: "1.2.0",
    capabilities: ["agent", "session", "run"],
    iat: input.iat ?? now,
    exp: input.exp ?? now + 300,
    jti: `claim-${Math.random().toString(36).slice(2)}`,
  })
    .setProtectedHeader({
      alg: "ES256",
      typ: input.typ ?? "nexus-enrollment-claim+jwt",
      kid: thumbprint,
      jwk,
    })
    .sign(key.privateKey);
}

async function signEnrollmentReceipt(
  key: ServerKey,
  input: {
    serverId: string;
    enrollmentId: string;
    pairingId: string;
    workspaceId: string;
    issuer: string;
    serverOrigin: string;
    grantJti: string;
    permissionCeiling: string[];
    permissions: string[];
    product?: string;
  },
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    type: "nexus-pairing-receipt",
    product: input.product ?? "nexus",
    iss: input.serverId,
    aud: input.issuer,
    server_id: input.serverId,
    server_origin: input.serverOrigin,
    workspace_id: input.workspaceId,
    enrollment_id: input.enrollmentId,
    pairing_id: input.pairingId,
    grant_jti: input.grantJti,
    permission_ceiling: input.permissionCeiling,
    permissions: input.permissions,
    server_version: "1.2.0",
    capabilities: ["agent", "session", "run"],
    iat: now,
    exp: now + 300,
    jti: `receipt-${Math.random().toString(36).slice(2)}`,
  })
    .setProtectedHeader({ alg: "ES256", kid: "srv-key", typ: "JWT", jwk: key.publicJwk })
    .sign(key.privateKey);
}

test("well-known configuration advertises enrollment endpoints and TTL", async () => {
  const { app } = await setup();
  try {
    const res = await app.inject({ method: "GET", url: "/.well-known/nexus/configuration" });
    assert.equal(res.statusCode, 200);
    const body = res.json() as Record<string, unknown>;
    assert.equal(body.product, "nexus");
    assert.equal(body.enrollment_protocol_version, "1.0");
    assert.equal(body.enrollment_inspect_url, "https://cloud.example.test/v1/enrollments/inspect");
    assert.equal(body.enrollment_claim_url, "https://cloud.example.test/v1/enrollments/claim");
    assert.equal(body.enrollment_token_ttl_seconds, 300);
  } finally {
    await app.close();
  }
});

test("proxy enrollment lifecycle runs end-to-end without storing plaintext tokens or requiring Origin on /v1/enrollments/*", async () => {
  const server = await serverKey();
  const cloud = "https://cloud.example.test";
  let currentWorkspaceId = "";
  let currentEnrollmentId = "";
  let currentPairingId = "";
  let activateCalls = 0;

  const fetchImpl: FetchLike = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? "GET").toUpperCase();
    const headers = new Headers(init?.headers);
    if (url === "https://agents.example.com/v1/pairing/enroll/activate" && method === "POST") {
      activateCalls += 1;
      const auth = headers.get("authorization") ?? "";
      assert.match(auth, /^DPoP /);
      const grantToken = auth.slice("DPoP ".length);
      const grant = decodeJwt(grantToken);
      assert.equal(grant.type, "nexus-pairing-grant");
      assert.equal(grant.product, "nexus");
      assert.equal(grant.iss, cloud);
      assert.equal(grant.aud, "https://agents.example.com");
      assert.equal(grant.sub, "srv_enroll_proxy");
      assert.equal(grant.workspace_id, currentWorkspaceId);
      assert.equal(grant.enrollment_id, currentEnrollmentId);
      assert.equal(grant.pairing_id, currentPairingId);
      assert.deepEqual(grant.permissions, ["agents:read", "runs:read"]);
      const proof = headers.get("dpop") ?? "";
      const proofHeader = decodeProtectedHeader(proof) as { typ?: string; jwk?: JWK };
      assert.equal(proofHeader.typ, "dpop+jwt");
      const pub = await importJWK(proofHeader.jwk!, "ES256");
      const verified = await compactVerify(proof, pub);
      const proofPayload = JSON.parse(new TextDecoder().decode(verified.payload)) as Record<string, unknown>;
      assert.equal(proofPayload.htm, "POST");
      assert.equal(proofPayload.htu, "https://agents.example.com/v1/pairing/enroll/activate");
      assert.equal(proofPayload.ath, b64url(grantToken));
      assert.equal(await calculateJwkThumbprint(proofHeader.jwk!, "sha256"), (grant.cnf as { jkt: string }).jkt);
      const body = JSON.parse(String(init?.body ?? "{}")) as { enrollmentId?: string; pairingId?: string };
      assert.equal(body.enrollmentId, currentEnrollmentId);
      assert.equal(body.pairingId, currentPairingId);
      const receipt = await signEnrollmentReceipt(server, {
        serverId: "srv_enroll_proxy",
        enrollmentId: currentEnrollmentId,
        pairingId: currentPairingId,
        workspaceId: currentWorkspaceId,
        issuer: cloud,
        serverOrigin: "https://agents.example.com",
        grantJti: String(grant.jti),
        permissionCeiling: ["agents:read", "sessions:write", "runs:read"],
        permissions: ["agents:read", "runs:read"],
      });
      return jsonResponse({ receipt });
    }
    return jsonResponse({ error: { code: "NOT_FOUND" } }, 404);
  };

  const { app, store, workspaceId, ownerHeaders } = await setup({ fetchImpl });
  currentWorkspaceId = workspaceId;
  try {
    const createRes = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/enrollments`,
      headers: ownerHeaders,
      payload: {
        name: "Prod Nexus",
        expectedServerUrl: "https://agents.example.com",
        preset: "operator",
      },
    });
    assert.equal(createRes.statusCode, 201, createRes.body);
    const created = createRes.json() as {
      enrollment: { id: string; status: string; approvalUrl: string };
      token: string;
      expiresAt: string;
      commands: { docker: string; cli: string; env: string };
      approvalUrl: string;
      browserApproval: { origin: string; url: string } | null;
    };
    currentEnrollmentId = created.enrollment.id;
    assert.match(created.token, /^nxe_[A-Za-z0-9_-]{43}$/);
    assert.equal(created.approvalUrl, `${cloud}/settings/connections/new?enrollment=${created.enrollment.id}`);
    assert.ok(created.browserApproval);
    const browserApproval = new URL(created.browserApproval.url);
    assert.equal(created.browserApproval.origin, "https://agents.example.com");
    assert.equal(browserApproval.origin, "https://agents.example.com");
    assert.equal(browserApproval.pathname, "/ui/nexus/connect");
    assert.equal(browserApproval.search, "");
    assert.equal(new URLSearchParams(browserApproval.hash.slice(1)).get("token"), created.token);
    assert.equal(new URLSearchParams(browserApproval.hash.slice(1)).get("cloudIssuer"), cloud);
    assert.ok(!created.approvalUrl.includes(created.token));
    assert.ok(!created.browserApproval.url.split("#")[0]!.includes(created.token));
    assert.equal(
      created.commands.env,
      `NEXUS_ENROLL_TOKEN=${created.token}\nKASITEK_ENTITLEMENTS_URL=${cloud}`,
    );
    assert.ok(!created.commands.docker.includes(created.token), "docker command must not leak plaintext token");
    assert.ok(!created.commands.cli.includes(created.token), "cli command must not leak plaintext token");
    assert.ok(created.commands.docker.includes("NEXUS_ENROLL_TOKEN"));
    assert.ok(created.commands.cli.includes("--token-stdin"));
    assert.ok(created.commands.cli.includes("--cloud-issuer https://cloud.example.test"));
    assert.ok(created.commands.cli.includes("--server-url https://agents.example.com"));
    assert.ok(created.commands.cli.includes("--preset operator"));
    assert.ok(!created.approvalUrl.includes(created.token));

    // Only SHA-256 hash is stored in the store.
    const stored = await store.getHostEnrollmentById(workspaceId, created.enrollment.id);
    assert.ok(stored);
    assert.equal(stored!.tokenHash, sha256Hex(created.token));
    assert.ok(!JSON.stringify(stored).includes(created.token));

    // Server-to-server inspect succeeds with NO Origin header.
    const inspectRes = await app.inject({
      method: "POST",
      url: "/v1/enrollments/inspect",
      payload: { token: created.token },
    });
    assert.equal(inspectRes.statusCode, 200, inspectRes.body);
    const inspected = inspectRes.json() as Record<string, unknown>;
    assert.equal(inspected.enrollmentId, created.enrollment.id);
    assert.equal(inspected.product, "nexus");
    assert.equal(inspected.issuer, cloud);
    assert.equal(inspected.workspaceId, workspaceId);
    assert.equal(inspected.routingMode, "proxy");
    assert.equal(inspected.approvalUrl, created.approvalUrl);
    assert.ok(!JSON.stringify(inspected).includes(created.token));

    // Claim succeeds with NO Origin header.
    currentPairingId = "pair_enroll_proxy_1";
    const claimJwt = await signEnrollmentClaim(server, {
      serverId: "srv_enroll_proxy",
      enrollmentId: created.enrollment.id,
      issuer: cloud,
      serverOrigin: "https://agents.example.com",
      pairingId: currentPairingId,
      approvedPermissions: ["agents:read", "sessions:write", "runs:read"],
    });
    const claimRes = await app.inject({
      method: "POST",
      url: "/v1/enrollments/claim",
      payload: { token: created.token, claimJwt },
    });
    assert.equal(claimRes.statusCode, 200, claimRes.body);
    assert.equal(claimRes.json().status, "awaiting_confirmation");
    assert.equal(claimRes.json().pairingId, currentPairingId);

    // Idempotent retry from identical server/key/origin returns 200.
    const retryRes = await app.inject({
      method: "POST",
      url: "/v1/enrollments/claim",
      payload: { token: created.token, claimJwt },
    });
    assert.equal(retryRes.statusCode, 200, retryRes.body);
    assert.equal(retryRes.json().enrollmentId, created.enrollment.id);

    // Competing server claim returns 409 ENROLLMENT_ALREADY_CLAIMED.
    const rival = await serverKey();
    const rivalClaim = await signEnrollmentClaim(rival, {
      serverId: "srv_rival",
      enrollmentId: created.enrollment.id,
      issuer: cloud,
      serverOrigin: "https://agents.example.com",
    });
    const rivalRes = await app.inject({
      method: "POST",
      url: "/v1/enrollments/claim",
      payload: { token: created.token, claimJwt: rivalClaim },
    });
    assert.equal(rivalRes.statusCode, 409);
    assert.equal(rivalRes.json().error.code, "ENROLLMENT_ALREADY_CLAIMED");

    // Admin selecting permissions above approved ceiling is rejected.
    const excessiveConfirm = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/enrollments/${created.enrollment.id}/confirm`,
      headers: ownerHeaders,
      payload: { selectedPermissions: ["agents:read", "providers:manage"] },
    });
    assert.equal(excessiveConfirm.statusCode, 403);
    assert.equal(excessiveConfirm.json().error.code, "PERMISSION_CEILING_EXCEEDED");

    // Confirm with narrowed subset connects host via proxy gateway.
    const confirmRes = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/enrollments/${created.enrollment.id}/confirm`,
      headers: ownerHeaders,
      payload: { name: "Prod Nexus", selectedPermissions: ["agents:read", "runs:read"] },
    });
    assert.equal(confirmRes.statusCode, 200, confirmRes.body);
    const confirmed = confirmRes.json() as {
      mode: string;
      enrollment: { status: string; hostId: string };
      host: { id: string; pairingStatus: string; hasCredential: boolean; permissionCeiling: string[] };
    };
    assert.equal(confirmed.mode, "proxy");
    assert.equal(confirmed.enrollment.status, "connected");
    assert.equal(confirmed.host.pairingStatus, "active");
    assert.equal(confirmed.host.hasCredential, false);
    assert.deepEqual(confirmed.host.permissionCeiling, ["agents:read", "runs:read"]);
    assert.equal(activateCalls, 1);

    // Idempotent confirm after connected returns 200 without reactivating.
    const confirmAgain = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/enrollments/${created.enrollment.id}/confirm`,
      headers: ownerHeaders,
      payload: {},
    });
    assert.equal(confirmAgain.statusCode, 200);
    assert.equal(activateCalls, 1);

    // Reusing completed token fails with 409 ENROLLMENT_ALREADY_COMPLETED.
    const reuseInspect = await app.inject({
      method: "POST",
      url: "/v1/enrollments/inspect",
      payload: { token: created.token },
    });
    assert.equal(reuseInspect.statusCode, 409);
    assert.equal(reuseInspect.json().error.code, "ENROLLMENT_ALREADY_COMPLETED");

    // CSRF Origin check on /api/v1/* remains strictly enforced.
    const noOriginApi = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/enrollments`,
      headers: { ...ownerHeaders, origin: "" },
      payload: { name: "Blocked" },
    });
    assert.equal(noOriginApi.statusCode, 403);
  } finally {
    await app.close();
  }
});

test("enrollment create returns fragment-only browser approval for local and remote server origins", async () => {
  const { app, workspaceId, ownerHeaders } = await setup();
  const cloud = "https://cloud.example.test";
  try {
    for (const [expectedServerUrl, expectedOrigin] of [
      ["http://127.0.0.1:4310", "http://127.0.0.1:4310"],
      ["https://agents.example.com", "https://agents.example.com"],
    ] as const) {
      const response = await app.inject({
        method: "POST",
        url: `/api/v1/workspaces/${workspaceId}/hosts/enrollments`,
        headers: ownerHeaders,
        payload: { name: "Browser approval", expectedServerUrl, preset: "operator" },
      });
      assert.equal(response.statusCode, 201, response.body);
      const created = response.json() as {
        token: string;
        approvalUrl: string;
        browserApproval: { origin: string; url: string } | null;
      };
      assert.ok(created.browserApproval);
      assert.equal(created.browserApproval.origin, expectedOrigin);
      const approval = new URL(created.browserApproval.url);
      assert.equal(approval.origin, expectedOrigin);
      assert.equal(approval.pathname, "/ui/nexus/connect");
      assert.equal(approval.search, "");
      assert.equal(approval.hash.includes(created.token), true);
      assert.equal(new URLSearchParams(approval.hash.slice(1)).get("token"), created.token);
      assert.equal(new URLSearchParams(approval.hash.slice(1)).get("cloudIssuer"), cloud);
      assert.ok(!created.approvalUrl.includes(created.token));
      assert.ok(!created.browserApproval.url.split("#")[0]!.includes(created.token));
    }

    const manual = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/enrollments`,
      headers: ownerHeaders,
      payload: { name: "No expected origin" },
    });
    assert.equal(manual.statusCode, 201, manual.body);
    assert.equal((manual.json() as { browserApproval: unknown }).browserApproval, null);
    assert.ok(!String((manual.json() as { approvalUrl: string }).approvalUrl).includes((manual.json() as { token: string }).token));
  } finally {
    await app.close();
  }
});

test("direct localhost enrollment never calls the server from Cloud backend and verifies browser DPoP + receipt", async () => {
  const fetchCalls: string[] = [];
  const fetchImpl: FetchLike = async (input) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    fetchCalls.push(url);
    throw new Error(`Backend must never connect to ${url}`);
  };
  const { app, workspaceId, ownerHeaders } = await setup({ fetchImpl });
  const cloud = "https://cloud.example.test";
  try {
    const server = await serverKey();
    const browser = await browserKey();
    const otherBrowser = await browserKey();

    const createRes = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/enrollments`,
      headers: ownerHeaders,
      payload: { name: "Local Dev", preset: "operator" },
    });
    assert.equal(createRes.statusCode, 201, createRes.body);
    const created = createRes.json() as { enrollment: { id: string }; token: string };

    const claimJwt = await signEnrollmentClaim(server, {
      serverId: "srv_local_1",
      enrollmentId: created.enrollment.id,
      issuer: cloud,
      serverOrigin: "http://127.0.0.1:4310",
      pairingId: "pair_local_1",
      approvedPermissions: ["agents:read", "sessions:write", "runs:read"],
    });
    const claimRes = await app.inject({
      method: "POST",
      url: "/v1/enrollments/claim",
      payload: { token: created.token, claimJwt },
    });
    assert.equal(claimRes.statusCode, 200, claimRes.body);

    const confirmPath = `/api/v1/workspaces/${workspaceId}/hosts/enrollments/${created.enrollment.id}/confirm`;
    // Missing DPoP proof is rejected.
    const noDpop = await app.inject({ method: "POST", url: confirmPath, headers: ownerHeaders, payload: {} });
    assert.equal(noDpop.statusCode, 401);

    const confirmRes = await app.inject({
      method: "POST",
      url: confirmPath,
      headers: {
        ...ownerHeaders,
        dpop: await dpopProof(browser, { method: "POST", url: `${cloud}${confirmPath}` }),
      },
      payload: {},
    });
    assert.equal(confirmRes.statusCode, 200, confirmRes.body);
    const confirmed = confirmRes.json() as {
      mode: string;
      grantToken: string;
      activateUrl: string;
      pairingId: string;
      enrollmentId: string;
    };
    assert.equal(confirmed.mode, "direct");
    assert.equal(confirmed.activateUrl, "http://127.0.0.1:4310/v1/pairing/enroll/activate");
    assert.equal(confirmed.pairingId, "pair_local_1");
    assert.equal(confirmed.enrollmentId, created.enrollment.id);
    assert.equal(fetchCalls.length, 0);

    const grant = decodeJwt(confirmed.grantToken);
    assert.equal((grant.cnf as { jkt: string }).jkt, browser.jkt);

    const finalizePath = `/api/v1/workspaces/${workspaceId}/hosts/enrollments/${created.enrollment.id}/finalize`;
    const receipt = await signEnrollmentReceipt(server, {
      serverId: "srv_local_1",
      enrollmentId: created.enrollment.id,
      pairingId: "pair_local_1",
      workspaceId,
      issuer: cloud,
      serverOrigin: "http://127.0.0.1:4310",
      grantJti: String(grant.jti),
      permissionCeiling: ["agents:read", "sessions:write", "runs:read"],
      permissions: ["agents:read", "sessions:write", "runs:read"],
    });

    // Different browser DPoP key cannot finalize.
    const wrongKeyFinalize = await app.inject({
      method: "POST",
      url: finalizePath,
      headers: {
        ...ownerHeaders,
        dpop: await dpopProof(otherBrowser, { method: "POST", url: `${cloud}${finalizePath}` }),
      },
      payload: { receipt },
    });
    assert.equal(wrongKeyFinalize.statusCode, 401);
    assert.equal(wrongKeyFinalize.json().error.code, "DPOP_PROOF_INVALID");

    // Receipt exceeding confirmed permissions is rejected.
    const escalatedReceipt = await signEnrollmentReceipt(server, {
      serverId: "srv_local_1",
      enrollmentId: created.enrollment.id,
      pairingId: "pair_local_1",
      workspaceId,
      issuer: cloud,
      serverOrigin: "http://127.0.0.1:4310",
      grantJti: String(grant.jti),
      permissionCeiling: ["agents:read", "sessions:write", "runs:read", "providers:manage"],
      permissions: ["agents:read", "providers:manage"],
    });
    const escalatedFinalize = await app.inject({
      method: "POST",
      url: finalizePath,
      headers: {
        ...ownerHeaders,
        dpop: await dpopProof(browser, { method: "POST", url: `${cloud}${finalizePath}` }),
      },
      payload: { receipt: escalatedReceipt },
    });
    assert.equal(escalatedFinalize.statusCode, 403);
    assert.equal(escalatedFinalize.json().error.code, "PERMISSION_CEILING_EXCEEDED");

    const finalizeRes = await app.inject({
      method: "POST",
      url: finalizePath,
      headers: {
        ...ownerHeaders,
        dpop: await dpopProof(browser, { method: "POST", url: `${cloud}${finalizePath}` }),
      },
      payload: { receipt },
    });
    assert.equal(finalizeRes.statusCode, 200, finalizeRes.body);
    const finalized = finalizeRes.json() as { mode: string; host: { routingMode: string; pairingStatus: string; hasCredential: boolean } };
    assert.equal(finalized.mode, "direct");
    assert.equal(finalized.host.routingMode, "direct");
    assert.equal(finalized.host.pairingStatus, "active");
    assert.equal(finalized.host.hasCredential, false);
    assert.equal(fetchCalls.length, 0);

    // Finalize replay is rejected.
    const replay = await app.inject({
      method: "POST",
      url: finalizePath,
      headers: {
        ...ownerHeaders,
        dpop: await dpopProof(browser, { method: "POST", url: `${cloud}${finalizePath}` }),
      },
      payload: { receipt },
    });
    assert.equal(replay.statusCode, 409);
    assert.equal(replay.json().error.code, "ENROLLMENT_ALREADY_COMPLETED");
  } finally {
    await app.close();
  }
});

test("enrollment rejects expired/cancelled tokens, wrong product, tampered JWK, origin mismatch, wrong workspace and member role", async () => {
  const { app, store, workspaceId, ownerHeaders } = await setup();
  const cloud = "https://cloud.example.test";
  try {
    const server = await serverKey();

    // Create member account and another workspace.
    const memberAccount = await store.ensureAccount({
      issuer: TEST_ISSUER,
      subject: "member@example.com",
      email: "member@example.com",
      displayName: "Member",
    });
    await store.addWorkspaceMember(workspaceId, memberAccount.id, "member");
    const memberHeaders = sessionHeaders("member@example.com", "Member", { origin: cloud });
    const otherWorkspace = await store.createWorkspace(memberAccount.id, "Other Workspace", "owner");

    // Member cannot create enrollments or discover.
    assert.equal(
      (await app.inject({ method: "POST", url: `/api/v1/workspaces/${workspaceId}/hosts/enrollments`, headers: memberHeaders, payload: {} })).statusCode,
      403,
    );
    assert.equal(
      (await app.inject({ method: "POST", url: `/api/v1/workspaces/${workspaceId}/hosts/discover`, headers: memberHeaders, payload: { serverUrl: "https://agents.example.com" } })).statusCode,
      403,
    );

    const createRes = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/enrollments`,
      headers: ownerHeaders,
      payload: { name: "Pinned", expectedServerUrl: "https://pinned.example.com" },
    });
    assert.equal(createRes.statusCode, 201);
    const created = createRes.json() as { enrollment: { id: string }; token: string };

    // Wrong workspace cannot view or cancel.
    assert.equal(
      (await app.inject({ method: "GET", url: `/api/v1/workspaces/${otherWorkspace.id}/hosts/enrollments/${created.enrollment.id}`, headers: memberHeaders })).statusCode,
      404,
    );

    // Wrong product ("spectra") rejected.
    const wrongProductClaim = await signEnrollmentClaim(server, {
      serverId: "srv_sp",
      enrollmentId: created.enrollment.id,
      issuer: cloud,
      serverOrigin: "https://pinned.example.com",
      product: "spectra",
    });
    const wrongProductRes = await app.inject({
      method: "POST",
      url: "/v1/enrollments/claim",
      payload: { token: created.token, claimJwt: wrongProductClaim },
    });
    assert.equal(wrongProductRes.statusCode, 403);
    assert.equal(wrongProductRes.json().error.code, "PRODUCT_MISMATCH");

    // Tampered thumbprint rejected.
    const badThumbprint = await signEnrollmentClaim(server, {
      serverId: "srv_1",
      enrollmentId: created.enrollment.id,
      issuer: cloud,
      serverOrigin: "https://pinned.example.com",
      keyThumbprint: "tampered-thumbprint",
    });
    assert.equal(
      (await app.inject({ method: "POST", url: "/v1/enrollments/claim", payload: { token: created.token, claimJwt: badThumbprint } })).statusCode,
      401,
    );

    // Identity substitution with private JWK material rejected.
    const privateClaim = await signEnrollmentClaim(server, {
      serverId: "srv_1",
      enrollmentId: created.enrollment.id,
      issuer: cloud,
      serverOrigin: "https://pinned.example.com",
      jwk: { ...server.publicJwk, d: "secret" } as JWK,
    });
    assert.equal(
      (await app.inject({ method: "POST", url: "/v1/enrollments/claim", payload: { token: created.token, claimJwt: privateClaim } })).statusCode,
      401,
    );

    // Origin mismatch against expectedServerUrl rejected.
    const wrongOriginClaim = await signEnrollmentClaim(server, {
      serverId: "srv_1",
      enrollmentId: created.enrollment.id,
      issuer: cloud,
      serverOrigin: "https://other.example.com",
    });
    const wrongOriginRes = await app.inject({
      method: "POST",
      url: "/v1/enrollments/claim",
      payload: { token: created.token, claimJwt: wrongOriginClaim },
    });
    assert.equal(wrongOriginRes.statusCode, 403);
    assert.equal(wrongOriginRes.json().error.code, "SERVER_ORIGIN_MISMATCH");

    // Cancelled token cannot be inspected or claimed.
    const cancelRes = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/hosts/enrollments/${created.enrollment.id}/cancel`,
      headers: ownerHeaders,
      payload: {},
    });
    assert.equal(cancelRes.statusCode, 200);
    assert.equal(cancelRes.json().enrollment.status, "cancelled");
    assert.equal(
      (await app.inject({ method: "POST", url: "/v1/enrollments/inspect", payload: { token: created.token } })).statusCode,
      409,
    );

    // Expired enrollment lazily transitions to expired and returns 410.
    const expiredToken = "nxe_expired_token_1234567890123456789012345";
    const ownerAccount = await store.ensureAccount({
      issuer: TEST_ISSUER,
      subject: "owner@example.com",
      email: "owner@example.com",
      displayName: "Owner",
    });
    const expRecord = await store.createHostEnrollment({
      id: "55555555-5555-4555-8555-555555555555",
      workspaceId,
      createdByAccountId: ownerAccount.id,
      product: "nexus",
      tokenHash: sha256Hex(expiredToken),
      name: "Expired",
      deviceId: "device-1",
      routingMode: null,
      expectedServerUrl: null,
      requestedPermissions: ["agents:read"],
      expiresAt: new Date(Date.now() - 1_000).toISOString(),
    });
    const expInspect = await app.inject({ method: "POST", url: "/v1/enrollments/inspect", payload: { token: expiredToken } });
    assert.equal(expInspect.statusCode, 410);
    assert.equal(expInspect.json().error.code, "ENROLLMENT_EXPIRED");
    assert.equal((await store.getHostEnrollmentById(workspaceId, expRecord.id))?.status, "expired");
  } finally {
    await app.close();
  }
});

test("host discover returns capabilities for remote HTTPS, falls back to /health, rejects spectra and blocks SSRF loopback/private hosts", async () => {
  const calls: string[] = [];
  const fetchImpl: FetchLike = async (input) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    calls.push(url);
    if (url === "https://modern.example.com/v1/pairing/capabilities") {
      return jsonResponse({
        product: "nexus",
        protocolVersion: "1.0",
        modes: ["enrollment", "code"],
        enrollmentSupported: true,
        interactiveApprovalSupported: true,
        serverId: "srv_modern",
        serverOrigin: "https://modern.example.com",
        keyThumbprint: "abc123",
      });
    }
    if (url === "https://legacy.example.com/v1/pairing/capabilities") {
      return jsonResponse({ error: { code: "NOT_FOUND" } }, 404);
    }
    if (url === "https://legacy.example.com/health") {
      return jsonResponse({ status: "ok" });
    }
    if (url === "https://spectra.example.com/v1/pairing/capabilities") {
      return jsonResponse({ product: "spectra", modes: ["enrollment"] });
    }
    return jsonResponse({ error: { code: "NOT_FOUND" } }, 404);
  };
  const { app, workspaceId, ownerHeaders } = await setup({ fetchImpl });
  try {
    const discoverUrl = `/api/v1/workspaces/${workspaceId}/hosts/discover`;
    const modern = await app.inject({ method: "POST", url: discoverUrl, headers: ownerHeaders, payload: { serverUrl: "https://modern.example.com" } });
    assert.equal(modern.statusCode, 200);
    assert.equal(modern.json().reachable, true);
    assert.equal(modern.json().enrollmentSupported, true);
    assert.equal(modern.json().legacyCodeSupported, true);
    assert.equal(modern.json().serverId, "srv_modern");

    const legacy = await app.inject({ method: "POST", url: discoverUrl, headers: ownerHeaders, payload: { serverUrl: "https://legacy.example.com" } });
    assert.equal(legacy.statusCode, 200);
    assert.equal(legacy.json().reachable, true);
    assert.equal(legacy.json().enrollmentSupported, false);
    assert.equal(legacy.json().legacyCodeSupported, true);

    const spectra = await app.inject({ method: "POST", url: discoverUrl, headers: ownerHeaders, payload: { serverUrl: "https://spectra.example.com" } });
    assert.equal(spectra.statusCode, 403);
    assert.equal(spectra.json().error.code, "PRODUCT_MISMATCH");

    const beforeBlocked = calls.length;
    for (const blocked of [
      "http://127.0.0.1:4310",
      "https://localhost:4310",
      "https://[::1]:4310",
      "https://[::ffff:127.0.0.1]:4310",
      "https://10.0.0.5",
      "https://192.168.1.20",
      "https://169.254.169.254",
      "http://agents.example.com",
    ]) {
      const res = await app.inject({ method: "POST", url: discoverUrl, headers: ownerHeaders, payload: { serverUrl: blocked } });
      assert.equal(res.statusCode, 400, `Expected 400 for ${blocked}, got ${res.statusCode}`);
      assert.equal(res.json().error.code, "INVALID_HOST_CONFIG");
    }
    assert.equal(calls.length, beforeBlocked, "SSRF hosts must never be contacted by backend");
  } finally {
    await app.close();
  }
});

test("attachProvisionedManagedHost enforces verified assignment, product/issuer/URL checks, permission ceiling and revocation", async () => {
  const store = new MemoryCloudStore();
  const tokens = await createCloudTokenAuthority(testConfig());
  const owner = await store.ensureAccount({
    issuer: TEST_ISSUER,
    subject: "owner@example.com",
    email: "owner@example.com",
    displayName: "Owner",
  });
  const workspace = await store.createWorkspace(owner.id, "Managed WS", "owner");
  const server = await serverKey();
  const baseAssignment = {
    workspaceId: workspace.id,
    accountId: owner.id,
    name: "Managed Nexus",
    serverId: "srv_managed_1",
    serverOrigin: "https://nexus-agents.kasitek.co.za",
    serverPublicJwk: server.publicJwk,
    pairingId: "pair_managed_1",
    cloudIssuer: tokens.issuer,
    permissionCeiling: ["agents:read", "agents:invoke", "runs:read"],
    assignedBy: "provisioner-service",
    assignmentVerified: true,
    product: "nexus",
  };

  await assert.rejects(
    () => attachProvisionedManagedHost(store, tokens, { ...baseAssignment, assignmentVerified: false }),
    (err: { statusCode?: number; code?: string }) => err.statusCode === 403 && err.code === "PROVISIONING_NOT_VERIFIED",
  );
  await assert.rejects(
    () => attachProvisionedManagedHost(store, tokens, { ...baseAssignment, product: "spectra" }),
    (err: { statusCode?: number; code?: string }) => err.statusCode === 403 && err.code === "PRODUCT_MISMATCH",
  );
  await assert.rejects(
    () => attachProvisionedManagedHost(store, tokens, { ...baseAssignment, cloudIssuer: "https://other.example" }),
    (err: { statusCode?: number; code?: string }) => err.statusCode === 403 && err.code === "ISSUER_MISMATCH",
  );
  await assert.rejects(
    () => attachProvisionedManagedHost(store, tokens, { ...baseAssignment, serverOrigin: "http://127.0.0.1:4310" }),
    (err: { statusCode?: number; code?: string }) => err.statusCode === 400 && err.code === "INVALID_HOST_CONFIG",
  );
  await assert.rejects(
    () =>
      attachProvisionedManagedHost(store, tokens, {
        ...baseAssignment,
        requestedPermissions: ["agents:read", "providers:manage"],
      }),
    (err: { statusCode?: number; code?: string }) => err.statusCode === 403 && err.code === "PERMISSION_CEILING_EXCEEDED",
  );
  await assert.rejects(
    () => attachProvisionedManagedHost(store, tokens, { ...baseAssignment, revoked: true }),
    (err: { statusCode?: number; code?: string }) => err.statusCode === 409 && err.code === "PROVISIONING_REVOKED",
  );

  const attached = await attachProvisionedManagedHost(store, tokens, {
    ...baseAssignment,
    requestedPermissions: ["agents:read", "runs:read"],
  });
  assert.equal(attached.created, true);
  assert.equal(attached.host.kind, "managed");
  assert.equal(attached.host.routingMode, "proxy");
  assert.equal(attached.host.hasCredential, false);
  assert.deepEqual(attached.host.permissionCeiling, ["agents:read", "runs:read"]);

  // Once revoked, re-attaching the same pairingId is rejected.
  await store.updateHost(workspace.id, attached.host.id, { pairingStatus: "revoked" });
  await assert.rejects(
    () => attachProvisionedManagedHost(store, tokens, baseAssignment),
    (err: { statusCode?: number; code?: string }) => err.statusCode === 409 && err.code === "PROVISIONING_REVOKED",
  );
});
