import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  SignJWT,
  calculateJwkThumbprint,
  decodeJwt,
  decodeProtectedHeader,
  exportJWK,
  generateKeyPair,
  importJWK,
  jwtVerify,
  type JWK,
} from "jose";
import { TEST_ORY_ISSUER, as, createTestApp, session } from "./helpers.js";
import { createPairingService } from "../src/pairing.js";

const ISSUER = "https://spectra.example.test";

interface KeyPairMaterial {
  privateKey: CryptoKey;
  publicJwk: JWK;
  thumbprint: string;
}

async function makeKey(): Promise<KeyPairMaterial> {
  const pair = await generateKeyPair("ES256", { extractable: true });
  const exported = await exportJWK(pair.publicKey);
  const publicJwk: JWK = { kty: "EC", crv: "P-256", x: exported.x, y: exported.y };
  const thumbprint = await calculateJwkThumbprint(publicJwk, "sha256");
  return { privateKey: pair.privateKey, publicJwk, thumbprint };
}

function b64url(value: string): string {
  return createHash("sha256").update(value).digest("base64url");
}

async function dpopProof(
  key: KeyPairMaterial,
  method: string,
  path: string,
  options: { accessToken?: string; htu?: string; iat?: number; jti?: string; htm?: string; typ?: string } = {},
): Promise<string> {
  const payload: Record<string, unknown> = {
    jti: options.jti ?? `proof-${Math.random().toString(36).slice(2)}`,
    htm: options.htm ?? method,
    htu: options.htu ?? `${ISSUER}${path}`,
    iat: options.iat ?? Math.floor(Date.now() / 1000),
  };
  if (options.accessToken) payload.ath = b64url(options.accessToken);
  return await new SignJWT(payload)
    .setProtectedHeader({ typ: options.typ ?? "dpop+jwt", alg: "ES256", jwk: key.publicJwk })
    .sign(key.privateKey);
}

async function signReceipt(
  serverKey: KeyPairMaterial,
  input: {
    serverId: string;
    pairingId: string;
    nonce: string;
    tokenJti: string;
    serverUrl: string;
    workspaceId: string;
    accountId: string;
    oryIssuer: string;
    orySubject: string;
    email: string;
    name: string;
    dpopJkt: string;
    permissions: string[];
    effectivePermissions?: string[];
    overrides?: Record<string, unknown>;
    exp?: number;
    iat?: number;
  },
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const payload: Record<string, unknown> = {
    sub: input.pairingId,
    pairing: input.pairingId,
    nonce: input.nonce,
    pairing_token_jti: input.tokenJti,
    server_id: input.serverId,
    server_url: input.serverUrl,
    server_key_thumbprint: serverKey.thumbprint,
    workspace: input.workspaceId,
    issuer: ISSUER,
    account_id: input.accountId,
    ory_issuer: input.oryIssuer,
    ory_subject: input.orySubject,
    email: input.email,
    name: input.name,
    dpop_jkt: input.dpopJkt,
    permissions: input.permissions,
    effective_permissions: input.effectivePermissions ?? input.permissions,
    jti: `receipt-${Math.random().toString(36).slice(2)}`,
    ...(input.overrides ?? {}),
  };
  return await new SignJWT(payload)
    .setProtectedHeader({ typ: "spectra-pairing-receipt+jwt", alg: "ES256", kid: serverKey.thumbprint })
    .setIssuer(input.serverId)
    .setAudience(ISSUER)
    .setIssuedAt(input.iat ?? now)
    .setExpirationTime(input.exp ?? now + 300)
    .sign(serverKey.privateKey);
}

async function requestPairing(
  app: Awaited<ReturnType<typeof createTestApp>>["app"],
  workspaceId: string,
  headers: Record<string, string>,
  serverKey: KeyPairMaterial,
  dpopKey: KeyPairMaterial,
  overrides: { serverId?: string; serverUrl?: string; dpopJkt?: string } = {},
) {
  const path = `/api/workspaces/${workspaceId}/server-pairings`;
  const serverId = overrides.serverId ?? "esrv_test_server";
  const serverUrl = overrides.serverUrl ?? "https://evals.example.test";
  const proof = await dpopProof(dpopKey, "POST", path);
  return await app.inject({
    method: "POST",
    url: path,
    headers: { ...headers, dpop: proof },
    payload: {
      serverUrl,
      serverId,
      serverName: "Test evaluation server",
      serverPublicKeyJwk: serverKey.publicJwk,
      dpopPublicJwk: dpopKey.publicJwk,
    },
  });
}

test("server pairing completes with exact bindings, short-lived DPoP tokens, replay defense and local-only ceilings", async () => {
  const ctx = await createTestApp({ SPECTRA_PAIRING_ISSUER: ISSUER });
  const { app, store } = ctx;
  const ownerHeaders = as("pair-owner@example.com", "Pair Owner");
  const { body, workspaceId } = await session(app, "pair-owner@example.com", "Pair Owner");
  const accountId = body.account.id;
  const serverKey = await makeKey();
  const dpopKey = await makeKey();

  // Discovery and JWKS are public and pinned to the configured issuer.
  const discovery = await app.inject({ method: "GET", url: "/.well-known/spectra-server-pairing" });
  assert.equal(discovery.statusCode, 200);
  assert.equal(discovery.json().issuer, ISSUER);
  assert.match(discovery.json().jwks_uri, /\/.well-known\/spectra-server-pairing\/jwks$/);
  const jwks = await app.inject({ method: "GET", url: "/.well-known/spectra-server-pairing/jwks" });
  assert.equal(jwks.statusCode, 200);
  assert.equal(jwks.json().keys[0].alg, "ES256");
  assert.equal(JSON.stringify(jwks.json()).includes("\"d\""), false);

  // Private key material in a client-supplied JWK is rejected.
  const badKeyRequest = await app.inject({
    method: "POST",
    url: `/api/workspaces/${workspaceId}/server-pairings`,
    headers: { ...ownerHeaders, dpop: await dpopProof(dpopKey, "POST", `/api/workspaces/${workspaceId}/server-pairings`) },
    payload: {
      serverUrl: "https://evals.example.test",
      serverId: "esrv_bad",
      serverPublicKeyJwk: { ...serverKey.publicJwk, d: "private" },
      dpopPublicJwk: dpopKey.publicJwk,
    },
  });
  assert.equal(badKeyRequest.statusCode, 400);

  const requested = await requestPairing(app, workspaceId, ownerHeaders, serverKey, dpopKey);
  assert.equal(requested.statusCode, 201, requested.body);
  const requestBody = requested.json();
  const pairingId = requestBody.pairing.id as string;
  assert.equal(requestBody.pairing.status, "pending");
  assert.equal(requestBody.pairing.dpopJwk, undefined);
  const pairingToken = requestBody.pairingToken as string;
  const pairingClaims = decodeJwt(pairingToken);
  const pairingHeader = decodeProtectedHeader(pairingToken);
  assert.equal(pairingHeader.alg, "ES256");
  assert.equal(pairingClaims.iss, ISSUER);
  assert.deepEqual(pairingClaims.aud, ["esrv_test_server", "https://evals.example.test"]);
  assert.equal(pairingClaims.sub, accountId);
  assert.equal(pairingClaims.workspace, workspaceId);
  assert.equal(pairingClaims.product, "spectra");
  assert.equal(pairingClaims.token_use, "pairing");
  assert.equal(pairingClaims.pairing, pairingId);
  assert.equal(pairingClaims.server_id, "esrv_test_server");
  assert.equal(pairingClaims.server_url, "https://evals.example.test");
  assert.equal(pairingClaims.server_key_thumbprint, serverKey.thumbprint);
  assert.equal((pairingClaims.cnf as { jkt?: string }).jkt, dpopKey.thumbprint);
  assert.ok((pairingClaims.exp as number) - (pairingClaims.iat as number) <= 300);
  assert.ok((pairingClaims.exp as number) > Math.floor(Date.now() / 1000));
  // Verify the pairing token signature using the published JWKS key.
  const jwksKey = await importJWK(jwks.json().keys[0] as JWK, "ES256");
  const verifiedPairingToken = await jwtVerify(pairingToken, jwksKey, { issuer: ISSUER, audience: "esrv_test_server" });
  assert.equal(verifiedPairingToken.payload.pairing, pairingId);

  const confirmPath = `/api/workspaces/${workspaceId}/server-pairings/${pairingId}/confirm`;
  const pendingRecord = await store.getServerPairing(pairingId);
  assert.ok(pendingRecord);
  const receiptInput = {
    serverId: "esrv_test_server",
    pairingId,
    nonce: pendingRecord!.challenge!,
    tokenJti: pendingRecord!.tokenJti!,
    serverUrl: "https://evals.example.test",
    workspaceId,
    accountId,
    oryIssuer: TEST_ORY_ISSUER,
    orySubject: "pair-owner@example.com",
    email: "pair-owner@example.com",
    name: "Pair Owner",
    dpopJkt: dpopKey.thumbprint,
    permissions: ["read", "run", "write"],
  };

  // Forged/mismatched receipts and wrong DPoP proofs are rejected before activation.
  const wrongReceipt = await signReceipt(serverKey, { ...receiptInput, overrides: { workspace: "00000000-0000-4000-8000-000000000000" } });
  const confirmProof = await dpopProof(dpopKey, "POST", confirmPath);
  const wrongReceiptResponse = await app.inject({
    method: "POST",
    url: confirmPath,
    headers: { ...ownerHeaders, dpop: confirmProof },
    payload: { receipt: wrongReceipt },
  });
  assert.equal(wrongReceiptResponse.statusCode, 401);
  assert.equal(wrongReceiptResponse.json().error.code, "PAIRING_RECEIPT_INVALID");
  const wrongHtuProof = await dpopProof(dpopKey, "POST", confirmPath, { htu: `${ISSUER}${confirmPath}/wrong` });
  const wrongHtu = await app.inject({
    method: "POST",
    url: confirmPath,
    headers: { ...ownerHeaders, dpop: wrongHtuProof },
    payload: { receipt: await signReceipt(serverKey, receiptInput) },
  });
  assert.equal(wrongHtu.statusCode, 401);
  assert.equal(wrongHtu.json().error.code, "PAIRING_DPOP_INVALID");
  const wrongOrigin = await app.inject({
    method: "POST",
    url: confirmPath,
    headers: { ...ownerHeaders, origin: "https://evil.example", dpop: await dpopProof(dpopKey, "POST", confirmPath) },
    payload: { receipt: await signReceipt(serverKey, receiptInput) },
  });
  assert.equal(wrongOrigin.statusCode, 403);

  const receipt = await signReceipt(serverKey, receiptInput);
  const confirmed = await app.inject({
    method: "POST",
    url: confirmPath,
    headers: { ...ownerHeaders, dpop: await dpopProof(dpopKey, "POST", confirmPath) },
    payload: { receipt },
  });
  assert.equal(confirmed.statusCode, 200, confirmed.body);
  assert.equal(confirmed.json().pairing.status, "active");
  assert.deepEqual(confirmed.json().pairing.localPermissions, ["read", "run", "write"]);
  assert.deepEqual(confirmed.json().pairing.effectivePermissions, ["read", "run", "write"]);
  // Receipt/token replay after confirmation cannot reactivate or duplicate.
  const confirmAgain = await app.inject({
    method: "POST",
    url: confirmPath,
    headers: { ...ownerHeaders, dpop: await dpopProof(dpopKey, "POST", confirmPath) },
    payload: { receipt },
  });
  assert.equal(confirmAgain.statusCode, 409);

  const tokenPath = `/api/workspaces/${workspaceId}/server-pairings/${pairingId}/token`;
  const tokenProof = await dpopProof(dpopKey, "POST", tokenPath);
  const issued = await app.inject({
    method: "POST",
    url: tokenPath,
    headers: { ...ownerHeaders, dpop: tokenProof },
    payload: {},
  });
  assert.equal(issued.statusCode, 200, issued.body);
  const tokenBody = issued.json();
  assert.equal(tokenBody.tokenType, "DPoP");
  assert.deepEqual(tokenBody.permissions, ["read", "run", "write"]);
  const accessClaims = decodeJwt(tokenBody.accessToken);
  assert.equal(accessClaims.iss, ISSUER);
  assert.deepEqual(accessClaims.aud, ["esrv_test_server", "https://evals.example.test"]);
  assert.equal(accessClaims.product, "spectra");
  assert.equal(accessClaims.token_use, "access");
  assert.equal(accessClaims.workspace, workspaceId);
  assert.equal(accessClaims.sub, accountId);
  assert.equal(accessClaims.pairing, pairingId);
  assert.equal(accessClaims.server_id, "esrv_test_server");
  assert.equal(accessClaims.server_key_thumbprint, serverKey.thumbprint);
  assert.deepEqual(accessClaims.permissions, ["read", "run", "write"]);
  assert.deepEqual(accessClaims.cnf, { jkt: dpopKey.thumbprint });
  assert.ok((accessClaims.exp as number) - (accessClaims.iat as number) <= 300);

  // DPoP proof replay, method/URI tampering, expired/future proofs and wrong key are rejected.
  const replay = await app.inject({
    method: "POST",
    url: tokenPath,
    headers: { ...ownerHeaders, dpop: tokenProof },
    payload: {},
  });
  assert.equal(replay.statusCode, 401);
  assert.equal(replay.json().error.code, "PAIRING_REPLAY");
  const wrongMethodProof = await dpopProof(dpopKey, "POST", tokenPath, { htm: "GET" });
  assert.equal((await app.inject({ method: "POST", url: tokenPath, headers: { ...ownerHeaders, dpop: wrongMethodProof }, payload: {} })).statusCode, 401);
  const oldProof = await dpopProof(dpopKey, "POST", tokenPath, { iat: Math.floor(Date.now() / 1000) - 300 });
  assert.equal((await app.inject({ method: "POST", url: tokenPath, headers: { ...ownerHeaders, dpop: oldProof }, payload: {} })).statusCode, 401);
  const futureProof = await dpopProof(dpopKey, "POST", tokenPath, { iat: Math.floor(Date.now() / 1000) + 300 });
  assert.equal((await app.inject({ method: "POST", url: tokenPath, headers: { ...ownerHeaders, dpop: futureProof }, payload: {} })).statusCode, 401);
  const attackerKey = await makeKey();
  const attackerProof = await dpopProof(attackerKey, "POST", tokenPath);
  assert.equal((await app.inject({ method: "POST", url: tokenPath, headers: { ...ownerHeaders, dpop: attackerProof }, payload: {} })).statusCode, 401);
  const badTypProof = await dpopProof(dpopKey, "POST", tokenPath, { typ: "JWT" });
  assert.equal((await app.inject({ method: "POST", url: tokenPath, headers: { ...ownerHeaders, dpop: badTypProof }, payload: {} })).statusCode, 401);

  // Wrong workspace / wrong account / wrong issuer cannot use the pairing.
  const otherSession = await session(app, "pair-viewer@example.com", "Pair Viewer");
  const otherHeaders = as("pair-viewer@example.com", "Pair Viewer");
  const wrongWorkspace = await app.inject({
    method: "POST",
    url: `/api/workspaces/${otherSession.workspaceId}/server-pairings/${pairingId}/token`,
    headers: { ...otherHeaders, dpop: await dpopProof(dpopKey, "POST", `/api/workspaces/${otherSession.workspaceId}/server-pairings/${pairingId}/token`) },
    payload: {},
  });
  assert.equal(wrongWorkspace.statusCode, 404);
  const wrongAccount = await app.inject({
    method: "POST",
    url: tokenPath,
    headers: { ...otherHeaders, dpop: await dpopProof(dpopKey, "POST", tokenPath) },
    payload: {},
  });
  assert.equal(wrongAccount.statusCode, 404);

  // Browser DPoP key rotation requires proofs from both old and new keys.
  const nextDpopKey = await makeKey();
  const rotatePath = `/api/workspaces/${workspaceId}/server-pairings/${pairingId}/rotate-key`;
  const oldRotateProof = await dpopProof(dpopKey, "POST", rotatePath);
  const newRotateProof = await dpopProof(nextDpopKey, "POST", rotatePath);
  const rotated = await app.inject({
    method: "POST",
    url: rotatePath,
    headers: { ...ownerHeaders, dpop: oldRotateProof },
    payload: { newDpopPublicJwk: nextDpopKey.publicJwk, proof: newRotateProof },
  });
  assert.equal(rotated.statusCode, 200, rotated.body);
  assert.equal(rotated.json().pairing.dpopJkt, nextDpopKey.thumbprint);
  const oldKeyToken = await app.inject({
    method: "POST",
    url: tokenPath,
    headers: { ...ownerHeaders, dpop: await dpopProof(dpopKey, "POST", tokenPath) },
    payload: {},
  });
  assert.equal(oldKeyToken.statusCode, 401);
  const newKeyToken = await app.inject({
    method: "POST",
    url: tokenPath,
    headers: { ...ownerHeaders, dpop: await dpopProof(nextDpopKey, "POST", tokenPath) },
    payload: {},
  });
  assert.equal(newKeyToken.statusCode, 200);
  assert.equal(decodeJwt(newKeyToken.json().accessToken).cnf && (decodeJwt(newKeyToken.json().accessToken).cnf as { jkt?: string }).jkt, nextDpopKey.thumbprint);

  // Evaluation server identity key rotation updates the stored public key.
  const nextServerKey = await makeKey();
  const now = Math.floor(Date.now() / 1000);
  const rotationProof = await new SignJWT({
    server_id: "esrv_test_server",
    from_thumbprint: serverKey.thumbprint,
    to_thumbprint: nextServerKey.thumbprint,
    to_public_jwk: nextServerKey.publicJwk,
    jti: "rotation-1",
    iat: now,
  })
    .setProtectedHeader({ typ: "spectra-server-key-rotation+jwt", alg: "ES256", kid: serverKey.thumbprint })
    .setIssuer("esrv_test_server")
    .setAudience("esrv_test_server")
    .setSubject("server-key-rotation")
    .sign(serverKey.privateKey);
  const rotateServerPath = `/api/workspaces/${workspaceId}/server-pairings/${pairingId}/rotate-server-key`;
  const rotatedServer = await app.inject({
    method: "POST",
    url: rotateServerPath,
    headers: { ...ownerHeaders, dpop: await dpopProof(nextDpopKey, "POST", rotateServerPath) },
    payload: { rotationProof },
  });
  assert.equal(rotatedServer.statusCode, 200, rotatedServer.body);
  assert.equal(rotatedServer.json().pairing.serverKeyThumbprint, nextServerKey.thumbprint);
  const tokenAfterServerRotation = await app.inject({
    method: "POST",
    url: tokenPath,
    headers: { ...ownerHeaders, dpop: await dpopProof(nextDpopKey, "POST", tokenPath) },
    payload: {},
  });
  assert.equal(tokenAfterServerRotation.statusCode, 200);
  assert.equal(decodeJwt(tokenAfterServerRotation.json().accessToken).server_key_thumbprint, nextServerKey.thumbprint);

  // Public pairing metadata and stored records never expose tokens, challenges or DPoP private keys.
  const listed = await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/server-pairings`, headers: ownerHeaders });
  assert.equal(listed.statusCode, 200);
  const listedText = JSON.stringify(listed.json());
  for (const forbidden of ["accessToken", "pairingToken", "dpopJwk", "dpopPublicJwk", "privateKey", "challenge", "tokenJti", "receipt"]) {
    assert.equal(listedText.includes(forbidden), false, `public pairing API leaked ${forbidden}`);
  }
  const stored = await store.getServerPairing(pairingId);
  assert.ok(stored);
  const storedText = JSON.stringify(stored);
  assert.equal(storedText.includes("accessToken"), false);
  assert.equal(storedText.includes("privateKey"), false);
  assert.equal(storedText.includes("\"d\":"), false);
  const audits = await store.listAudit(workspaceId, 50);
  const auditText = JSON.stringify(audits);
  assert.equal(auditText.includes(tokenBody.accessToken), false);
  assert.equal(auditText.includes(requestBody.pairingToken), false);
  assert.ok(audits.some((event) => event.action === "server_pairing.activated"));
  assert.ok(audits.some((event) => event.action === "server_pairing.token_issued"));

  // Revocation takes effect on the next issuance and cannot be undone.
  const revokePath = `/api/workspaces/${workspaceId}/server-pairings/${pairingId}/revoke`;
  const revoked = await app.inject({
    method: "POST",
    url: revokePath,
    headers: ownerHeaders,
    payload: { reason: "test disconnect" },
  });
  assert.equal(revoked.statusCode, 200);
  assert.equal(revoked.json().pairing.status, "revoked");
  const afterRevoke = await app.inject({
    method: "POST",
    url: tokenPath,
    headers: { ...ownerHeaders, dpop: await dpopProof(nextDpopKey, "POST", tokenPath) },
    payload: {},
  });
  assert.equal(afterRevoke.statusCode, 401);
  assert.equal(afterRevoke.json().error.code, "PAIRING_REVOKED");
  await app.close();
});

test("Spectra rechecks current workspace membership and role on every token issuance and enforces the local ceiling", async () => {
  const ctx = await createTestApp({ SPECTRA_PAIRING_ISSUER: ISSUER });
  const { app } = ctx;
  const ownerEmail = "ceiling-owner@example.com";
  const memberEmail = "ceiling-member@example.com";
  const ownerHeaders = as(ownerEmail, "Ceiling Owner");
  const memberHeaders = as(memberEmail, "Ceiling Member");
  const { workspaceId } = await session(app, ownerEmail, "Ceiling Owner");
  const memberSession = await session(app, memberEmail, "Ceiling Member");
  const invite = await app.inject({
    method: "POST",
    url: `/api/workspaces/${workspaceId}/invitations`,
    headers: ownerHeaders,
    payload: { email: memberEmail, role: "editor" },
  });
  assert.equal(invite.statusCode, 201);
  const accepted = await app.inject({
    method: "POST",
    url: "/api/invitations/accept",
    headers: memberHeaders,
    payload: { token: invite.json().token },
  });
  assert.equal(accepted.statusCode, 200);

  const serverKey = await makeKey();
  const dpopKey = await makeKey();
  const requested = await requestPairing(app, workspaceId, memberHeaders, serverKey, dpopKey);
  assert.equal(requested.statusCode, 201, requested.body);
  const pairingId = requested.json().pairing.id as string;
  const record = await ctx.store.getServerPairing(pairingId);
  assert.ok(record);
  // Member approved a local ceiling no higher than run; owner's role would allow write/manage.
  const receiptInput = {
    serverId: "esrv_test_server",
    pairingId,
    nonce: record!.challenge!,
    tokenJti: record!.tokenJti!,
    serverUrl: "https://evals.example.test",
    workspaceId,
    accountId: memberSession.body.account.id,
    oryIssuer: TEST_ORY_ISSUER,
    orySubject: memberEmail,
    email: memberEmail,
    name: "Ceiling Member",
    dpopJkt: dpopKey.thumbprint,
    permissions: ["read", "run"],
  };
  const confirmPath = `/api/workspaces/${workspaceId}/server-pairings/${pairingId}/confirm`;
  const confirmed = await app.inject({
    method: "POST",
    url: confirmPath,
    headers: { ...memberHeaders, dpop: await dpopProof(dpopKey, "POST", confirmPath) },
    payload: { receipt: await signReceipt(serverKey, receiptInput) },
  });
  assert.equal(confirmed.statusCode, 200, confirmed.body);
  assert.deepEqual(confirmed.json().pairing.effectivePermissions, ["read", "run"]);
  const tokenPath = `/api/workspaces/${workspaceId}/server-pairings/${pairingId}/token`;
  const beforeDowngrade = await app.inject({
    method: "POST",
    url: tokenPath,
    headers: { ...memberHeaders, dpop: await dpopProof(dpopKey, "POST", tokenPath) },
    payload: {},
  });
  assert.equal(beforeDowngrade.statusCode, 200);
  assert.deepEqual(beforeDowngrade.json().permissions, ["read", "run"]);

  // Viewer role reduces the issued token to read only without re-pairing.
  const downgrade = await app.inject({
    method: "PATCH",
    url: `/api/workspaces/${workspaceId}/members/${memberSession.body.account.id}`,
    headers: ownerHeaders,
    payload: { role: "viewer" },
  });
  assert.equal(downgrade.statusCode, 200);
  const afterDowngrade = await app.inject({
    method: "POST",
    url: tokenPath,
    headers: { ...memberHeaders, dpop: await dpopProof(dpopKey, "POST", tokenPath) },
    payload: {},
  });
  assert.equal(afterDowngrade.statusCode, 200);
  assert.deepEqual(afterDowngrade.json().permissions, ["read"]);

  // Removing the member stops token issuance immediately.
  const remove = await app.inject({
    method: "DELETE",
    url: `/api/workspaces/${workspaceId}/members/${memberSession.body.account.id}`,
    headers: ownerHeaders,
  });
  assert.equal(remove.statusCode, 200);
  const afterRemoval = await app.inject({
    method: "POST",
    url: tokenPath,
    headers: { ...memberHeaders, dpop: await dpopProof(dpopKey, "POST", tokenPath) },
    payload: {},
  });
  assert.equal(afterRemoval.statusCode, 404);
  await app.close();
});

test("pairing signing keys support rotation with overlapping JWKS verification", async () => {
  const ctx = await createTestApp({ SPECTRA_PAIRING_ISSUER: ISSUER });
  const service = createPairingService({ config: ctx.config, store: ctx.store });
  const initial = await service.listPublicJwks();
  assert.equal(initial.keys.length, 1);
  const initialKid = initial.keys[0]!.kid as string;
  const firstKey = await importJWK(initial.keys[0] as JWK, "ES256");
  const token = await service.signJwt({ sub: "rotation-test" });
  await jwtVerify(token, firstKey, { issuer: undefined });
  const rotated = await service.rotateSigningKey();
  assert.notEqual(rotated.kid, initialKid);
  const keys = await service.listPublicJwks();
  assert.equal(keys.keys.length, 2);
  assert.ok(keys.keys.some((key) => key.kid === initialKid));
  assert.ok(keys.keys.some((key) => key.kid === rotated.kid));
  const newToken = await service.signJwt({ sub: "rotation-test-2" });
  assert.equal(decodeProtectedHeader(newToken).kid, rotated.kid);
  const oldTokenStillVerifies = await jwtVerify(token, await importJWK(keys.keys.find((key) => key.kid === initialKid)! as JWK, "ES256"));
  assert.equal(oldTokenStillVerifies.payload.sub, "rotation-test");
  await ctx.app.close();
});

async function signEnrollmentClaim(
  serverKey: KeyPairMaterial,
  input: {
    enrollmentId: string;
    serverId?: string;
    serverName?: string;
    serverUrl?: string;
    product?: string;
    approvedPermissions?: string[];
    serverVersion?: string;
    capabilities?: string[];
    aud?: string;
    iss?: string;
    sub?: string;
    keyThumbprint?: string;
    typ?: string;
    jti?: string;
    iat?: number;
    exp?: number;
  },
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const serverId = input.serverId ?? "esrv_enroll_1";
  const payload: Record<string, unknown> = {
    type: "spectra-enrollment-claim",
    product: input.product ?? "spectra",
    iss: input.iss ?? serverId,
    sub: input.sub ?? input.enrollmentId,
    aud: input.aud ?? ISSUER,
    server_id: serverId,
    server_name: input.serverName ?? "Lab Evals Server",
    server_url: input.serverUrl ?? "https://evals-enroll.example.test",
    key_thumbprint: input.keyThumbprint ?? serverKey.thumbprint,
    approved_permissions: input.approvedPermissions ?? ["read", "run"],
    server_version: input.serverVersion ?? "0.2.0",
    capabilities: input.capabilities ?? ["workspace", "suites", "serverPairing"],
    iat: input.iat ?? now,
    exp: input.exp ?? now + 300,
    jti: input.jti ?? `claim-${Math.random().toString(36).slice(2)}`,
  };
  return await new SignJWT(payload)
    .setProtectedHeader({
      alg: "ES256",
      typ: input.typ ?? "spectra-enrollment-claim+jwt",
      kid: serverKey.thumbprint,
      jwk: serverKey.publicJwk,
    })
    .sign(serverKey.privateKey);
}

test("server enrollment discovery, create, inspect, claim, confirm and pairing completion satisfy Contract 2", async () => {
  const ctx = await createTestApp({ SPECTRA_PAIRING_ISSUER: ISSUER });
  const { app, store } = ctx;
  const ownerEmail = "enroll-owner@example.com";
  const ownerHeaders = as(ownerEmail, "Enroll Owner");
  const { body: ownerSession, workspaceId } = await session(app, ownerEmail, "Enroll Owner");
  const accountId = ownerSession.account.id;
  const serverKey = await makeKey();
  const dpopKey = await makeKey();

  // Discovery endpoints expose exact Contract 2 enrollment metadata.
  const discovery = (await app.inject({ method: "GET", url: "/.well-known/spectra-server-pairing" })).json();
  const pairingConfig = (await app.inject({ method: "GET", url: "/api/pairing/config" })).json();
  for (const doc of [discovery, pairingConfig]) {
    assert.equal(doc.product, "spectra");
    assert.equal(doc.enrollment_protocol_version, "1.0");
    assert.equal(doc.enrollment_inspect_url, `${ISSUER}/api/server-enrollments/inspect`);
    assert.equal(doc.enrollment_claim_url, `${ISSUER}/api/server-enrollments/claim`);
    assert.equal(doc.enrollment_token_ttl_seconds, 300);
  }

  // Create enrollment; verify token format, 300s TTL, hashed-only persistence, and safe commands.
  const created = await app.inject({
    method: "POST",
    url: `/api/workspaces/${workspaceId}/server-enrollments`,
    headers: ownerHeaders,
    payload: {
      name: "Primary lab server",
      expectedServerUrl: "https://evals-enroll.example.test",
      requestedPermissions: ["read", "run", "write"],
    },
  });
  assert.equal(created.statusCode, 201, created.body);
  const createdBody = created.json();
  const token = createdBody.token as string;
  const enrollmentId = createdBody.enrollment.id as string;
  assert.match(token, /^spe_[A-Za-z0-9_-]{43}$/);
  assert.equal(createdBody.enrollment.product, "spectra");
  assert.equal(createdBody.enrollment.status, "pending");
  assert.equal(createdBody.approvalUrl, `${ISSUER}/servers?enrollment=${enrollmentId}`);
  const ttlMs = Date.parse(createdBody.expiresAt) - Date.now();
  assert.ok(ttlMs > 250_000 && ttlMs <= 301_000);
  assert.equal(createdBody.commands.cli.includes(token), false);
  assert.equal(createdBody.commands.docker.includes(token), false);
  assert.equal(createdBody.commands.env.includes(token), false);
  assert.match(createdBody.commands.cli, /EVALS_ENROLL_TOKEN/);
  assert.match(createdBody.commands.cli, /--token-stdin/);
  assert.match(createdBody.commands.docker, /EVALS_ENROLL_TOKEN/);
  assert.match(createdBody.commands.docker, /--token-stdin/);

  // Stored record contains only SHA-256 hash, never plaintext token.
  const stored = await store.getServerEnrollmentById(enrollmentId);
  assert.ok(stored);
  const storedHash = createHash("sha256").update(token).digest("hex");
  assert.equal(stored!.tokenHash, storedHash);
  assert.equal(JSON.stringify(stored).includes(token), false);
  assert.equal(JSON.stringify(createdBody.enrollment).includes("tokenHash"), false);

  // Server-to-server inspect works without Origin header.
  const inspected = await app.inject({
    method: "POST",
    url: "/api/server-enrollments/inspect",
    payload: { token },
  });
  assert.equal(inspected.statusCode, 200, inspected.body);
  assert.equal(inspected.json().enrollmentId, enrollmentId);
  assert.equal(inspected.json().product, "spectra");
  assert.equal(inspected.json().issuer, ISSUER);
  assert.equal(inspected.json().workspaceId, workspaceId);
  assert.equal(inspected.json().workspaceName, "Personal workspace");
  assert.equal(inspected.json().expectedServerUrl, "https://evals-enroll.example.test");
  assert.deepEqual(inspected.json().requestedPermissions, ["read", "run", "write"]);
  assert.equal(inspected.json().approvalUrl, `${ISSUER}/servers?enrollment=${enrollmentId}`);
  assert.equal(JSON.stringify(inspected.json()).includes(token), false);

  // Server-to-server claim works without Origin header.
  const claimJwt = await signEnrollmentClaim(serverKey, {
    enrollmentId,
    approvedPermissions: ["read", "run"],
  });
  const claimed = await app.inject({
    method: "POST",
    url: "/api/server-enrollments/claim",
    payload: { token, claimJwt },
  });
  assert.equal(claimed.statusCode, 200, claimed.body);
  assert.equal(claimed.json().status, "awaiting_confirmation");
  assert.equal(claimed.json().enrollmentId, enrollmentId);
  assert.equal(claimed.json().approvalUrl, `${ISSUER}/servers?enrollment=${enrollmentId}`);

  // Idempotent retry for identical server/key/url returns 200.
  const retryClaim = await app.inject({
    method: "POST",
    url: "/api/server-enrollments/claim",
    payload: { token, claimJwt },
  });
  assert.equal(retryClaim.statusCode, 200, retryClaim.body);
  assert.equal(retryClaim.json().status, "awaiting_confirmation");

  // Competing server / key / url returns 409 ENROLLMENT_ALREADY_CLAIMED.
  const otherServerKey = await makeKey();
  const competingKeyClaim = await signEnrollmentClaim(otherServerKey, {
    enrollmentId,
    approvedPermissions: ["read", "run"],
  });
  const competingKey = await app.inject({
    method: "POST",
    url: "/api/server-enrollments/claim",
    payload: { token, claimJwt: competingKeyClaim },
  });
  assert.equal(competingKey.statusCode, 409);
  assert.equal(competingKey.json().error.code, "ENROLLMENT_ALREADY_CLAIMED");

  const competingServerClaim = await signEnrollmentClaim(serverKey, {
    enrollmentId,
    serverId: "esrv_other_server",
    approvedPermissions: ["read", "run"],
  });
  const competingServer = await app.inject({
    method: "POST",
    url: "/api/server-enrollments/claim",
    payload: { token, claimJwt: competingServerClaim },
  });
  assert.equal(competingServer.statusCode, 409);
  assert.equal(competingServer.json().error.code, "ENROLLMENT_ALREADY_CLAIMED");

  // Excessive permissions above approved_permissions are rejected at confirm.
  const confirmEnrollPath = `/api/workspaces/${workspaceId}/server-enrollments/${enrollmentId}/confirm`;
  const excessiveConfirm = await app.inject({
    method: "POST",
    url: confirmEnrollPath,
    headers: { ...ownerHeaders, dpop: await dpopProof(dpopKey, "POST", confirmEnrollPath) },
    payload: { dpopPublicJwk: dpopKey.publicJwk, permissions: ["read", "run", "write"] },
  });
  assert.equal(excessiveConfirm.statusCode, 403);

  // Valid confirm creates pending ServerPairingRecord and ES256 pairingToken.
  const confirmed = await app.inject({
    method: "POST",
    url: confirmEnrollPath,
    headers: { ...ownerHeaders, dpop: await dpopProof(dpopKey, "POST", confirmEnrollPath) },
    payload: { dpopPublicJwk: dpopKey.publicJwk },
  });
  assert.equal(confirmed.statusCode, 200, confirmed.body);
  const confirmedBody = confirmed.json();
  const pairingId = confirmedBody.pairing.id as string;
  assert.equal(confirmedBody.pairing.status, "pending");
  assert.equal(confirmedBody.claimUrl, "https://evals-enroll.example.test/api/pairing/claim");
  assert.deepEqual(confirmedBody.pairing.effectivePermissions, ["read", "run"]);
  const pairingClaims = decodeJwt(confirmedBody.pairingToken as string);
  assert.equal(pairingClaims.enrollment_id, enrollmentId);
  assert.equal(pairingClaims.product, "spectra");
  assert.deepEqual(pairingClaims.permissions, ["read", "run"]);

  // Confirming the linked pairing marks BOTH pairing active AND enrollment connected.
  const pairingRecord = await store.getServerPairing(pairingId);
  assert.ok(pairingRecord);
  const confirmPairingPath = `/api/workspaces/${workspaceId}/server-pairings/${pairingId}/confirm`;
  const receipt = await signReceipt(serverKey, {
    serverId: "esrv_enroll_1",
    pairingId,
    nonce: pairingRecord!.challenge!,
    tokenJti: pairingRecord!.tokenJti!,
    serverUrl: "https://evals-enroll.example.test",
    workspaceId,
    accountId,
    oryIssuer: TEST_ORY_ISSUER,
    orySubject: ownerEmail,
    email: ownerEmail,
    name: "Enroll Owner",
    dpopJkt: dpopKey.thumbprint,
    permissions: ["read", "run"],
  });
  const pairingConfirmed = await app.inject({
    method: "POST",
    url: confirmPairingPath,
    headers: { ...ownerHeaders, dpop: await dpopProof(dpopKey, "POST", confirmPairingPath) },
    payload: { receipt },
  });
  assert.equal(pairingConfirmed.statusCode, 200, pairingConfirmed.body);
  assert.equal(pairingConfirmed.json().pairing.status, "active");

  const statusAfter = await app.inject({
    method: "GET",
    url: `/api/workspaces/${workspaceId}/server-enrollments/${enrollmentId}`,
    headers: ownerHeaders,
  });
  assert.equal(statusAfter.statusCode, 200);
  assert.equal(statusAfter.json().enrollment.status, "connected");
  assert.ok(statusAfter.json().enrollment.confirmedAt);
  assert.equal(JSON.stringify(statusAfter.json()).includes(token), false);
  assert.equal(JSON.stringify(statusAfter.json()).includes("tokenHash"), false);

  // Reused/completed token is rejected on inspect and claim with 409 ENROLLMENT_ALREADY_COMPLETED.
  const inspectUsed = await app.inject({
    method: "POST",
    url: "/api/server-enrollments/inspect",
    payload: { token },
  });
  assert.equal(inspectUsed.statusCode, 409);
  assert.equal(inspectUsed.json().error.code, "ENROLLMENT_ALREADY_COMPLETED");

  const claimUsed = await app.inject({
    method: "POST",
    url: "/api/server-enrollments/claim",
    payload: { token, claimJwt },
  });
  assert.equal(claimUsed.statusCode, 409);
  assert.equal(claimUsed.json().error.code, "ENROLLMENT_ALREADY_COMPLETED");

  // Audits never contain plaintext enrollment token or claim JWT.
  const audits = await store.listAudit(workspaceId, 50);
  const auditText = JSON.stringify(audits);
  assert.equal(auditText.includes(token), false);
  assert.equal(auditText.includes(claimJwt), false);
  assert.ok(audits.some((event) => event.action === "server_enrollment.created"));
  assert.ok(audits.some((event) => event.action === "server_enrollment.claimed"));
  assert.ok(audits.some((event) => event.action === "server_enrollment.confirmed"));
  assert.ok(audits.some((event) => event.action === "server_enrollment.connected"));

  await app.close();
});

test("server enrollment rejects wrong product, identity substitution, expiry, cancellation, wrong workspace and unauthorized callers", async () => {
  const ctx = await createTestApp({ SPECTRA_PAIRING_ISSUER: ISSUER });
  const { app, store } = ctx;
  const ownerEmail = "enr-sec-owner@example.com";
  const viewerEmail = "enr-sec-viewer@example.com";
  const editorEmail = "enr-sec-editor@example.com";
  const outsiderEmail = "enr-sec-outsider@example.com";
  const ownerHeaders = as(ownerEmail, "Sec Owner");
  const viewerHeaders = as(viewerEmail, "Sec Viewer");
  const editorHeaders = as(editorEmail, "Sec Editor");
  const outsiderHeaders = as(outsiderEmail, "Sec Outsider");
  const { workspaceId } = await session(app, ownerEmail, "Sec Owner");
  await session(app, viewerEmail, "Sec Viewer");
  await session(app, editorEmail, "Sec Editor");
  const outsider = await session(app, outsiderEmail, "Sec Outsider");

  for (const [email, role, hdr] of [
    [viewerEmail, "viewer", viewerHeaders],
    [editorEmail, "editor", editorHeaders],
  ] as const) {
    const invite = await app.inject({
      method: "POST",
      url: `/api/workspaces/${workspaceId}/invitations`,
      headers: ownerHeaders,
      payload: { email, role },
    });
    assert.equal(invite.statusCode, 201);
    const accepted = await app.inject({
      method: "POST",
      url: "/api/invitations/accept",
      headers: hdr,
      payload: { token: invite.json().token },
    });
    assert.equal(accepted.statusCode, 200);
  }

  // Viewer and outsider cannot create enrollments.
  assert.equal(
    (await app.inject({ method: "POST", url: `/api/workspaces/${workspaceId}/server-enrollments`, headers: viewerHeaders, payload: {} })).statusCode,
    403,
  );
  assert.equal(
    (await app.inject({ method: "POST", url: `/api/workspaces/${workspaceId}/server-enrollments`, headers: outsiderHeaders, payload: {} })).statusCode,
    404,
  );
  // Editor cannot request manage permission.
  assert.equal(
    (await app.inject({
      method: "POST",
      url: `/api/workspaces/${workspaceId}/server-enrollments`,
      headers: editorHeaders,
      payload: { requestedPermissions: ["read", "manage"] },
    })).statusCode,
    403,
  );

  // Unknown token returns 404 ENROLLMENT_NOT_FOUND.
  const unknown = await app.inject({
    method: "POST",
    url: "/api/server-enrollments/inspect",
    payload: { token: "spe_unknown_token_value" },
  });
  assert.equal(unknown.statusCode, 404);
  assert.equal(unknown.json().error.code, "ENROLLMENT_NOT_FOUND");

  // Create enrollment bound to expectedServerUrl.
  const created = (await app.inject({
    method: "POST",
    url: `/api/workspaces/${workspaceId}/server-enrollments`,
    headers: editorHeaders,
    payload: { expectedServerUrl: "https://expected.example.test", requestedPermissions: ["read", "run", "write"] },
  })).json();
  const enrollmentId = created.enrollment.id as string;
  const token = created.token as string;
  const serverKey = await makeKey();
  const dpopKey = await makeKey();

  // Wrong workspace cannot view or confirm.
  assert.equal(
    (await app.inject({
      method: "GET",
      url: `/api/workspaces/${outsider.workspaceId}/server-enrollments/${enrollmentId}`,
      headers: outsiderHeaders,
    })).statusCode,
    404,
  );
  // Viewer cannot view enrollment.
  assert.equal(
    (await app.inject({
      method: "GET",
      url: `/api/workspaces/${workspaceId}/server-enrollments/${enrollmentId}`,
      headers: viewerHeaders,
    })).statusCode,
    403,
  );

  // Wrong product ('nexus') in claim is rejected.
  const nexusClaim = await signEnrollmentClaim(serverKey, {
    enrollmentId,
    product: "nexus",
    serverUrl: "https://expected.example.test",
  });
  const wrongProduct = await app.inject({
    method: "POST",
    url: "/api/server-enrollments/claim",
    payload: { token, claimJwt: nexusClaim },
  });
  assert.equal(wrongProduct.statusCode, 403);
  assert.equal(wrongProduct.json().error.code, "ENROLLMENT_PRODUCT_MISMATCH");

  // Identity substitution: wrong server_url origin.
  const wrongOriginClaim = await signEnrollmentClaim(serverKey, {
    enrollmentId,
    serverUrl: "https://evil.example.test",
  });
  const wrongOrigin = await app.inject({
    method: "POST",
    url: "/api/server-enrollments/claim",
    payload: { token, claimJwt: wrongOriginClaim },
  });
  assert.equal(wrongOrigin.statusCode, 409);
  assert.equal(wrongOrigin.json().error.code, "ENROLLMENT_SERVER_MISMATCH");

  // Identity substitution: mismatched key_thumbprint.
  const otherKey = await makeKey();
  const wrongThumbClaim = await signEnrollmentClaim(serverKey, {
    enrollmentId,
    serverUrl: "https://expected.example.test",
    keyThumbprint: otherKey.thumbprint,
  });
  assert.equal(
    (await app.inject({ method: "POST", url: "/api/server-enrollments/claim", payload: { token, claimJwt: wrongThumbClaim } })).statusCode,
    401,
  );

  // Identity substitution: iss !== server_id.
  const wrongIssClaim = await signEnrollmentClaim(serverKey, {
    enrollmentId,
    serverUrl: "https://expected.example.test",
    iss: "esrv_spoofed",
    serverId: "esrv_real",
  });
  assert.equal(
    (await app.inject({ method: "POST", url: "/api/server-enrollments/claim", payload: { token, claimJwt: wrongIssClaim } })).statusCode,
    401,
  );

  // Invalid permissions rejected.
  const badPermClaim = await signEnrollmentClaim(serverKey, {
    enrollmentId,
    serverUrl: "https://expected.example.test",
    approvedPermissions: ["read", "admin"],
  });
  assert.equal(
    (await app.inject({ method: "POST", url: "/api/server-enrollments/claim", payload: { token, claimJwt: badPermClaim } })).statusCode,
    401,
  );

  // Valid claim succeeds, but owner (different member) cannot confirm editor's enrollment.
  const validClaim = await signEnrollmentClaim(serverKey, {
    enrollmentId,
    serverUrl: "https://expected.example.test",
    approvedPermissions: ["read", "run", "write", "manage"],
  });
  assert.equal(
    (await app.inject({ method: "POST", url: "/api/server-enrollments/claim", payload: { token, claimJwt: validClaim } })).statusCode,
    200,
  );
  const confirmPath = `/api/workspaces/${workspaceId}/server-enrollments/${enrollmentId}/confirm`;
  assert.equal(
    (await app.inject({
      method: "POST",
      url: confirmPath,
      headers: { ...ownerHeaders, dpop: await dpopProof(dpopKey, "POST", confirmPath) },
      payload: { dpopPublicJwk: dpopKey.publicJwk },
    })).statusCode,
    403,
  );
  // Editor cannot exceed their role ceiling ('manage') even though server approved 'manage'.
  assert.equal(
    (await app.inject({
      method: "POST",
      url: confirmPath,
      headers: { ...editorHeaders, dpop: await dpopProof(dpopKey, "POST", confirmPath) },
      payload: { dpopPublicJwk: dpopKey.publicJwk, permissions: ["read", "manage"] },
    })).statusCode,
    403,
  );

  // Cancel transitions enrollment to cancelled and rejects inspect/claim.
  const cancelled = await app.inject({
    method: "POST",
    url: `/api/workspaces/${workspaceId}/server-enrollments/${enrollmentId}/cancel`,
    headers: editorHeaders,
    payload: {},
  });
  assert.equal(cancelled.statusCode, 200);
  assert.equal(cancelled.json().enrollment.status, "cancelled");
  assert.equal(
    (await app.inject({ method: "POST", url: "/api/server-enrollments/inspect", payload: { token } })).json().error.code,
    "ENROLLMENT_CANCELLED",
  );
  assert.equal(
    (await app.inject({ method: "POST", url: "/api/server-enrollments/claim", payload: { token, claimJwt: validClaim } })).json().error.code,
    "ENROLLMENT_CANCELLED",
  );

  // Expired enrollment lazily transitions to expired and returns 410 ENROLLMENT_EXPIRED.
  const expCreated = (await app.inject({
    method: "POST",
    url: `/api/workspaces/${workspaceId}/server-enrollments`,
    headers: ownerHeaders,
    payload: {},
  })).json();
  await store.updateServerEnrollment(expCreated.enrollment.id, {
    expiresAt: new Date(Date.now() - 10_000).toISOString(),
  });
  const expInspect = await app.inject({
    method: "POST",
    url: "/api/server-enrollments/inspect",
    payload: { token: expCreated.token },
  });
  assert.equal(expInspect.statusCode, 410);
  assert.equal(expInspect.json().error.code, "ENROLLMENT_EXPIRED");
  const expGet = await app.inject({
    method: "GET",
    url: `/api/workspaces/${workspaceId}/server-enrollments/${expCreated.enrollment.id}`,
    headers: ownerHeaders,
  });
  assert.equal(expGet.statusCode, 200);
  assert.equal(expGet.json().enrollment.status, "expired");
  const expClaim = await app.inject({
    method: "POST",
    url: "/api/server-enrollments/claim",
    payload: { token: expCreated.token, claimJwt: await signEnrollmentClaim(serverKey, { enrollmentId: expCreated.enrollment.id }) },
  });
  assert.equal(expClaim.statusCode, 410);
  assert.equal(expClaim.json().error.code, "ENROLLMENT_EXPIRED");

  await app.close();
});
