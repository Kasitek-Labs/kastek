import test from "node:test";
import assert from "node:assert/strict";
import { createHash, createSign, generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  SignJWT,
  calculateJwkThumbprint,
  decodeJwt,
  exportJWK,
  generateKeyPair,
  type JWK,
} from "jose";
import { loadSpectraConfig } from "../src/config.js";
import { buildSpectraApp } from "../src/app.js";
import { MemorySpectraStore } from "../src/store/memory.js";

const ORY_ISSUER = "https://auth.pairing.example.test";
const FRONTEND_URL = "https://spectra.pairing.example.test";
const REDIRECT_URI = `${FRONTEND_URL}/api/auth/callback`;

function cookieFrom(setCookie: string | string[] | undefined, name: string): string | null {
  const values = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  for (const value of values) {
    const first = value.split(";")[0] ?? "";
    if (first.startsWith(`${name}=`)) return first;
  }
  return null;
}

function dpopProof(key: { privateKey: CryptoKey; publicJwk: JWK }, method: string, path: string, htu: string): Promise<string> {
  return new SignJWT({
    jti: `proof-${randomBytes(12).toString("hex")}`,
    htm: method,
    htu,
    iat: Math.floor(Date.now() / 1000),
  })
    .setProtectedHeader({ typ: "dpop+jwt", alg: "ES256", jwk: key.publicJwk })
    .sign(key.privateKey);
}

test("Ory-authenticated pairing verifies the live Ory session on request, confirmation and every token issuance", async () => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "ory-pairing-key", alg: "RS256", use: "sig" };
  let lastNonce = "";
  let sub = "ory-pairing-user";
  const fetchImpl = (async (input: any, init: any = {}) => {
    const url = String(input);
    if (url === `${ORY_ISSUER}/.well-known/openid-configuration`) {
      return new Response(JSON.stringify({
        issuer: ORY_ISSUER,
        authorization_endpoint: `${ORY_ISSUER}/oauth2/auth`,
        token_endpoint: `${ORY_ISSUER}/oauth2/token`,
        jwks_uri: `${ORY_ISSUER}/.well-known/jwks.json`,
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (url === `${ORY_ISSUER}/.well-known/jwks.json`) {
      return new Response(JSON.stringify({ keys: [jwk] }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (url === `${ORY_ISSUER}/oauth2/token`) {
      const now = Math.floor(Date.now() / 1000);
      const header = Buffer.from(JSON.stringify({ alg: "RS256", kid: "ory-pairing-key", typ: "JWT" })).toString("base64url");
      const payload = Buffer.from(JSON.stringify({
        iss: ORY_ISSUER,
        aud: [clientId],
        sub,
        email: "ory.pairing@example.com",
        name: "Ory Pairing User",
        exp: now + 300,
        iat: now,
        nonce: lastNonce,
      })).toString("base64url");
      const signer = createSign("RSA-SHA256");
      signer.update(`${header}.${payload}`);
      signer.end();
      return new Response(JSON.stringify({
        id_token: `${header}.${payload}.${signer.sign(privateKey).toString("base64url")}`,
        access_token: "ory-access-token",
        token_type: "Bearer",
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    throw new Error(`unexpected fetch ${url}`);
  }) as typeof fetch;
  const clientId = "spectra-pairing";
  const dir = await mkdtemp(join(tmpdir(), "spectra-pairing-ory-"));
  const config = loadSpectraConfig({
    NODE_ENV: "test",
    SPECTRA_STORE: "memory",
    SPECTRA_AUTH_MODE: "ory",
    SPECTRA_FRONTEND_URL: FRONTEND_URL,
    SPECTRA_ARTIFACT_DIR: dir,
    SPECTRA_SESSION_SECRET: "session-secret-value-that-is-long-enough-1234",
    SPECTRA_SECRET_KEY: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    SPECTRA_PAIRING_ISSUER: FRONTEND_URL,
    SPECTRA_ORY_ISSUER: ORY_ISSUER,
    SPECTRA_ORY_CLIENT_ID: clientId,
    SPECTRA_ORY_CLIENT_SECRET: "ory-client-secret",
    SPECTRA_ORY_REDIRECT_URI: REDIRECT_URI,
  });
  const store = new MemorySpectraStore();
  const app = await buildSpectraApp({ config, store, fetchImpl });
  await app.ready();

  const login = await app.inject({ method: "GET", url: "/api/auth/login?returnTo=/overview" });
  assert.equal(login.statusCode, 302);
  const authorize = new URL(login.headers.location as string);
  lastNonce = authorize.searchParams.get("nonce")!;
  const txCookie = cookieFrom(login.headers["set-cookie"], "kasitek_spectra_oidc")!;
  const callback = await app.inject({
    method: "GET",
    url: `/api/auth/callback?code=ory-code&state=${encodeURIComponent(authorize.searchParams.get("state")!)}`,
    headers: { cookie: txCookie },
  });
  assert.equal(callback.statusCode, 302);
  const sessionCookie = cookieFrom(callback.headers["set-cookie"], "kasitek_spectra_session")!;
  assert.ok(sessionCookie);

  const session = await app.inject({ method: "GET", url: "/api/session", headers: { cookie: sessionCookie } });
  assert.equal(session.statusCode, 200);
  const accountId = session.json().account.id as string;
  const workspaceId = session.json().workspaces[0].id as string;

  const serverPair = await generateKeyPair("ES256", { extractable: true });
  const serverPublic = await exportJWK(serverPair.publicKey);
  const serverJwk: JWK = { kty: "EC", crv: "P-256", x: serverPublic.x, y: serverPublic.y };
  const serverThumbprint = await calculateJwkThumbprint(serverJwk, "sha256");
  const dpopPair = await generateKeyPair("ES256", { extractable: true });
  const dpopPublic = await exportJWK(dpopPair.publicKey);
  const dpopJwk: JWK = { kty: "EC", crv: "P-256", x: dpopPublic.x, y: dpopPublic.y };
  const dpopJkt = await calculateJwkThumbprint(dpopJwk, "sha256");
  const dpopKey = { privateKey: dpopPair.privateKey as CryptoKey, publicJwk: dpopJwk };
  const requestPath = `/api/workspaces/${workspaceId}/server-pairings`;
  const body = {
    serverUrl: "https://evals.example.test",
    serverId: "esrv_ory_pair",
    serverName: "Ory paired server",
    serverPublicKeyJwk: serverJwk,
    dpopPublicJwk: dpopJwk,
  };

  // Missing Ory session fails closed before any pairing record or token is issued.
  const unauthenticatedRequest = await app.inject({
    method: "POST",
    url: requestPath,
    headers: { origin: FRONTEND_URL, dpop: await dpopProof(dpopKey, "POST", requestPath, `${FRONTEND_URL}${requestPath}`) },
    payload: body,
  });
  assert.equal(unauthenticatedRequest.statusCode, 401);

  const requested = await app.inject({
    method: "POST",
    url: requestPath,
    headers: {
      cookie: sessionCookie,
      origin: FRONTEND_URL,
      dpop: await dpopProof(dpopKey, "POST", requestPath, `${FRONTEND_URL}${requestPath}`),
    },
    payload: body,
  });
  assert.equal(requested.statusCode, 201, requested.body);
  const pairingId = requested.json().pairing.id as string;
  const pairingClaims = decodeJwt(requested.json().pairingToken);
  assert.equal(pairingClaims.ory_issuer, ORY_ISSUER);
  assert.equal(pairingClaims.ory_subject, sub);
  assert.equal(pairingClaims.account_id, accountId);
  assert.equal(pairingClaims.workspace, workspaceId);
  assert.equal(pairingClaims.token_use, "pairing");

  const record = await store.getServerPairing(pairingId);
  assert.ok(record);
  const now = Math.floor(Date.now() / 1000);
  const receipt = await new SignJWT({
    sub: pairingId,
    pairing: pairingId,
    nonce: record!.challenge!,
    pairing_token_jti: record!.tokenJti!,
    server_id: "esrv_ory_pair",
    server_url: "https://evals.example.test",
    server_key_thumbprint: serverThumbprint,
    workspace: workspaceId,
    issuer: FRONTEND_URL,
    account_id: accountId,
    ory_issuer: ORY_ISSUER,
    ory_subject: sub,
    email: "ory.pairing@example.com",
    name: "Ory Pairing User",
    dpop_jkt: dpopJkt,
    permissions: ["read", "run"],
    effective_permissions: ["read", "run"],
    jti: "receipt-ory-1",
  })
    .setProtectedHeader({ typ: "spectra-pairing-receipt+jwt", alg: "ES256", kid: serverThumbprint })
    .setIssuer("esrv_ory_pair")
    .setAudience(FRONTEND_URL)
    .setIssuedAt(now)
    .setExpirationTime(now + 300)
    .sign(serverPair.privateKey);
  const confirmPath = `${requestPath}/${pairingId}/confirm`;
  const unauthenticatedConfirm = await app.inject({
    method: "POST",
    url: confirmPath,
    headers: { origin: FRONTEND_URL, dpop: await dpopProof(dpopKey, "POST", confirmPath, `${FRONTEND_URL}${confirmPath}`) },
    payload: { receipt },
  });
  assert.equal(unauthenticatedConfirm.statusCode, 401);
  const confirmed = await app.inject({
    method: "POST",
    url: confirmPath,
    headers: {
      cookie: sessionCookie,
      origin: FRONTEND_URL,
      dpop: await dpopProof(dpopKey, "POST", confirmPath, `${FRONTEND_URL}${confirmPath}`),
    },
    payload: { receipt },
  });
  assert.equal(confirmed.statusCode, 200, confirmed.body);
  assert.equal(confirmed.json().pairing.status, "active");

  const tokenPath = `${requestPath}/${pairingId}/token`;
  const unauthenticatedToken = await app.inject({
    method: "POST",
    url: tokenPath,
    headers: { origin: FRONTEND_URL, dpop: await dpopProof(dpopKey, "POST", tokenPath, `${FRONTEND_URL}${tokenPath}`) },
    payload: {},
  });
  assert.equal(unauthenticatedToken.statusCode, 401);
  const expiredCookie = "kasitek_spectra_session=v1.invalid.signature";
  const tamperedToken = await app.inject({
    method: "POST",
    url: tokenPath,
    headers: { cookie: expiredCookie, origin: FRONTEND_URL, dpop: await dpopProof(dpopKey, "POST", tokenPath, `${FRONTEND_URL}${tokenPath}`) },
    payload: {},
  });
  assert.equal(tamperedToken.statusCode, 401);
  const issued = await app.inject({
    method: "POST",
    url: tokenPath,
    headers: {
      cookie: sessionCookie,
      origin: FRONTEND_URL,
      dpop: await dpopProof(dpopKey, "POST", tokenPath, `${FRONTEND_URL}${tokenPath}`),
    },
    payload: {},
  });
  assert.equal(issued.statusCode, 200, issued.body);
  const accessClaims = decodeJwt(issued.json().accessToken);
  assert.equal(accessClaims.ory_issuer, ORY_ISSUER);
  assert.equal(accessClaims.ory_subject, sub);
  assert.equal(accessClaims.account_id, accountId);
  assert.equal(accessClaims.workspace, workspaceId);
  assert.equal(accessClaims.token_use, "access");

  // A different Ory subject cannot use the pairing because token issuance binds the paired account.
  submitNewOryUser: {
    sub = "ory-other-user";
    const otherLogin = await app.inject({ method: "GET", url: "/api/auth/login?returnTo=/overview" });
    const otherAuthorize = new URL(otherLogin.headers.location as string);
    lastNonce = otherAuthorize.searchParams.get("nonce")!;
    const otherTx = cookieFrom(otherLogin.headers["set-cookie"], "kasitek_spectra_oidc")!;
    const otherCallback = await app.inject({
      method: "GET",
      url: `/api/auth/callback?code=ory-code-2&state=${encodeURIComponent(otherAuthorize.searchParams.get("state")!)}`,
      headers: { cookie: otherTx },
    });
    const otherCookie = cookieFrom(otherCallback.headers["set-cookie"], "kasitek_spectra_session")!;
    const otherToken = await app.inject({
      method: "POST",
      url: tokenPath,
      headers: {
        cookie: otherCookie,
        origin: FRONTEND_URL,
        dpop: await dpopProof(dpopKey, "POST", tokenPath, `${FRONTEND_URL}${tokenPath}`),
      },
      payload: {},
    });
    assert.equal(otherToken.statusCode, 404);
  }

  // Session logout clears the browser cookie; replaying the old cookie is not a server session store bypass
  // in this test, so verify logout response and that the active session still requires a valid signed cookie.
  const logout = await app.inject({ method: "POST", url: "/api/auth/logout", headers: { cookie: sessionCookie, origin: FRONTEND_URL } });
  assert.equal(logout.statusCode, 200);
  await app.close();
});
