import test from "node:test";
import assert from "node:assert/strict";
import { createHash, createSign, generateKeyPairSync, randomBytes } from "node:crypto";
import { loadSpectraConfig } from "../src/config.js";
import { buildSpectraApp } from "../src/app.js";
import { MemorySpectraStore } from "../src/store/memory.js";
import { sanitizeReturnTo } from "../src/accounts/ory.js";
import { TEST_SECRET_KEY } from "./helpers.js";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

function cookieFrom(setCookie: string | string[] | undefined, name: string): string | null {
  const values = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  for (const value of values) {
    const first = value.split(";")[0] ?? "";
    if (first.startsWith(`${name}=`)) return first;
  }
  return null;
}

test("sanitizeReturnTo keeps safe relative paths and falls back to /overview", () => {
  assert.equal(sanitizeReturnTo("/runs/abc?x=1"), "/runs/abc?x=1");
  assert.equal(sanitizeReturnTo("//evil.example"), "/overview");
  assert.equal(sanitizeReturnTo("https://evil.example"), "/overview");
  assert.equal(sanitizeReturnTo("/\\evil"), "/overview");
  assert.equal(sanitizeReturnTo("/a\nb"), "/overview");
  assert.equal(sanitizeReturnTo(undefined), "/overview");
});

test("loopback login aliases canonicalize to the configured callback host before setting OIDC cookies", async () => {
  const issuer = "http://localhost:4444";
  const frontendUrl = "http://localhost:3180";
  const redirectUri = `${frontendUrl}/api/auth/callback`;
  const fetchImpl = (async (input: any) => {
    if (String(input) === `${issuer}/.well-known/openid-configuration`) {
      return new Response(
        JSON.stringify({
          issuer,
          authorization_endpoint: `${issuer}/oauth2/auth`,
          token_endpoint: `${issuer}/oauth2/token`,
          jwks_uri: `${issuer}/.well-known/jwks.json`,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    throw new Error(`unexpected fetch ${String(input)}`);
  }) as typeof fetch;
  const dir = await mkdtemp(join(tmpdir(), "spectra-ory-loopback-test-"));
  const config = loadSpectraConfig({
    NODE_ENV: "development",
    SPECTRA_STORE: "memory",
    SPECTRA_FRONTEND_URL: frontendUrl,
    SPECTRA_ARTIFACT_DIR: dir,
    SPECTRA_SESSION_SECRET: "session-secret-value-that-is-long-enough-1234",
    SPECTRA_SECRET_KEY: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    SPECTRA_ORY_ISSUER: issuer,
    SPECTRA_ORY_CLIENT_ID: "spectra",
    SPECTRA_ORY_CLIENT_SECRET: "client-secret-value",
    SPECTRA_ORY_REDIRECT_URI: redirectUri,
  });
  const app = await buildSpectraApp({ config, store: new MemorySpectraStore(), fetchImpl });
  await app.ready();

  const alias = await app.inject({
    method: "GET",
    url: "/api/auth/login?returnTo=%2Fruns%3Fview%3Dmine",
    headers: { host: "127.0.0.1:3180" },
  });
  assert.equal(alias.statusCode, 302);
  assert.equal(alias.headers.location, `${frontendUrl}/api/auth/login?returnTo=%2Fruns%3Fview%3Dmine`);
  assert.equal(alias.headers["set-cookie"], undefined);
  assert.equal(alias.headers["cache-control"], "no-store");

  const canonical = await app.inject({
    method: "GET",
    url: "/api/auth/login?returnTo=%2Fruns%3Fview%3Dmine",
    headers: { host: "localhost:3180" },
  });
  assert.equal(canonical.statusCode, 302);
  const authorize = new URL(canonical.headers.location as string);
  assert.equal(authorize.origin + authorize.pathname, `${issuer}/oauth2/auth`);
  assert.equal(authorize.searchParams.get("redirect_uri"), redirectUri);
  assert.equal(authorize.searchParams.get("code_challenge_method"), "S256");
  const txCookie = String(canonical.headers["set-cookie"]);
  assert.match(txCookie, /^kasitek_spectra_oidc=v1\./);
  assert.match(txCookie, /Path=\/api\/auth/);
  assert.match(txCookie, /SameSite=Lax/);
  assert.doesNotMatch(txCookie, /Domain=/i);
  assert.doesNotMatch(txCookie, /Secure/i);
  await app.close();
});

test("Spectra configuration fails closed unless the shared KasiTek Ory client is configured", () => {
  const base = {
    NODE_ENV: "test",
    SPECTRA_STORE: "memory",
    SPECTRA_SECRET_KEY: TEST_SECRET_KEY,
  };
  assert.throws(() => loadSpectraConfig(base), /Shared KasiTek Ory login is required/);
  assert.throws(
    () =>
      loadSpectraConfig({
        ...base,
        NODE_ENV: "production",
        SPECTRA_STORE: "postgres",
        SPECTRA_DATABASE_URL: "postgres://test:test@127.0.0.1:5432/spectra",
        SPECTRA_FRONTEND_URL: "https://spectra.example.test",
      }),
    /Shared KasiTek Ory login is required/,
  );
  assert.throws(
    () => loadSpectraConfig({ ...base, SPECTRA_AUTH_MODE: "development" }),
    /Shared KasiTek Ory login is required/,
  );
  assert.throws(
    () =>
      loadSpectraConfig({
        NODE_ENV: "test",
        SPECTRA_STORE: "memory",
        SPECTRA_ORY_ISSUER: "https://auth.example.test",
        SPECTRA_ORY_CLIENT_ID: "spectra",
        SPECTRA_ORY_CLIENT_SECRET: "client-secret-value",
        SPECTRA_ORY_REDIRECT_URI: "https://spectra.example.test/api/auth/callback",
      }),
    /SPECTRA_SESSION_SECRET/,
  );
});

test("Ory PKCE sign-in verifies state, nonce, issuer, audience and establishes a server session", async () => {
  const issuer = "https://auth.example.test";
  const clientId = "spectra";
  const frontendUrl = "https://spectra.example.test";
  const redirectUri = `${frontendUrl}/api/auth/callback`;
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "test-key", alg: "RS256", use: "sig" };
  let tokenHandler: ((claims: Record<string, unknown>, form: URLSearchParams) => Record<string, unknown>) | null = null;
  let challengeSeen = "";
  let verifierFromToken = "";
  let tokenCalls = 0;

  const fetchImpl = (async (input: any, init: any) => {
    const url = String(input);
    if (url === `${issuer}/.well-known/openid-configuration`) {
      return new Response(
        JSON.stringify({
          issuer,
          authorization_endpoint: `${issuer}/oauth2/auth`,
          token_endpoint: `${issuer}/oauth2/token`,
          jwks_uri: `${issuer}/.well-known/jwks.json`,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url === `${issuer}/.well-known/jwks.json`) {
      return new Response(JSON.stringify({ keys: [jwk] }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (url === `${issuer}/oauth2/token`) {
      tokenCalls += 1;
      const form = new URLSearchParams(String(init.body));
      verifierFromToken = form.get("code_verifier") ?? "";
      assert.equal(form.get("client_secret"), "client-secret-value");
      assert.equal(form.get("redirect_uri"), redirectUri);
      const now = Math.floor(Date.now() / 1000);
      const baseClaims: Record<string, unknown> = {
        iss: issuer,
        aud: [clientId, "other"],
        sub: "ory-user-1",
        email: "person@example.com",
        name: "Ory Person",
        exp: now + 300,
        iat: now,
        nonce: lastNonce,
        ...(tokenHandler ? tokenHandler({}, form) : {}),
      };
      const header = Buffer.from(JSON.stringify({ alg: "RS256", kid: "test-key", typ: "JWT" })).toString("base64url");
      const payload = Buffer.from(JSON.stringify(baseClaims)).toString("base64url");
      const signer = createSign("RSA-SHA256");
      signer.update(`${header}.${payload}`);
      signer.end();
      const signature = signer.sign(privateKey).toString("base64url");
      return new Response(JSON.stringify({ id_token: `${header}.${payload}.${signature}`, token_type: "Bearer" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    throw new Error(`unexpected fetch ${url}`);
  }) as typeof fetch;
  let lastNonce = "";

  const dir = await mkdtemp(join(tmpdir(), "spectra-ory-test-"));
  const config = loadSpectraConfig({
    NODE_ENV: "test",
    SPECTRA_STORE: "memory",
    SPECTRA_FRONTEND_URL: frontendUrl,
    SPECTRA_ARTIFACT_DIR: dir,
    SPECTRA_SESSION_SECRET: "session-secret-value-that-is-long-enough-1234",
    SPECTRA_SECRET_KEY: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    SPECTRA_ORY_ISSUER: issuer,
    SPECTRA_ORY_CLIENT_ID: clientId,
    SPECTRA_ORY_CLIENT_SECRET: "client-secret-value",
    SPECTRA_ORY_REDIRECT_URI: redirectUri,
  });
  const store = new MemorySpectraStore();
  const app = await buildSpectraApp({ config, store, fetchImpl });
  await app.ready();

  const startLogin = async (returnTo: string) => {
    const response = await app.inject({ method: "GET", url: `/api/auth/login?returnTo=${encodeURIComponent(returnTo)}` });
    assert.equal(response.statusCode, 302);
    const location = new URL(response.headers.location as string);
    assert.equal(location.origin + location.pathname, `${issuer}/oauth2/auth`);
    assert.equal(location.searchParams.get("client_id"), clientId);
    assert.equal(location.searchParams.get("redirect_uri"), redirectUri);
    assert.equal(location.searchParams.get("code_challenge_method"), "S256");
    assert.equal(location.searchParams.get("response_type"), "code");
    const state = location.searchParams.get("state")!;
    lastNonce = location.searchParams.get("nonce")!;
    challengeSeen = location.searchParams.get("code_challenge")!;
    const cookie = cookieFrom(response.headers["set-cookie"], "kasitek_spectra_oidc");
    assert.ok(cookie && cookie.startsWith("kasitek_spectra_oidc=v1."));
    return { state, cookie: cookie! };
  };

  const { state, cookie } = await startLogin("//evil.example");
  const callback = await app.inject({
    method: "GET",
    url: `/api/auth/callback?code=auth-code-1&state=${encodeURIComponent(state)}`,
    headers: { cookie },
  });
  assert.equal(callback.statusCode, 302);
  assert.equal(callback.headers.location, `${frontendUrl}/overview`);
  // The token exchange sent a verifier whose S256 challenge matches the authorize request.
  assert.equal(createHash("sha256").update(verifierFromToken).digest("base64url"), challengeSeen);
  const sessionCookie = cookieFrom(callback.headers["set-cookie"], "kasitek_spectra_session");
  assert.ok(sessionCookie && sessionCookie.includes("kasitek_spectra_session=v1."));
  const cleared = cookieFrom(callback.headers["set-cookie"], "kasitek_spectra_oidc");
  assert.ok(cleared === "kasitek_spectra_oidc=");
  const setCookies = callback.headers["set-cookie"] as string[];
  assert.ok(setCookies.some((value) => value.startsWith("kasitek_spectra_oidc=") && value.includes("Max-Age=0")));

  const session = await app.inject({ method: "GET", url: "/api/session", headers: { cookie: sessionCookie! } });
  assert.equal(session.statusCode, 200);
  assert.equal(session.json().account.email, "person@example.com");
  assert.equal(session.json().authMode, "ory");
  assert.equal(session.json().workspaces.length, 1);
  assert.equal(session.json().workspaces[0].role, "owner");

  // Impersonation headers are rejected when Ory auth is active, even with a valid session.
  const spoof = await app.inject({
    method: "GET",
    url: "/api/session",
    headers: { cookie: sessionCookie!, "x-spectra-account-email": "attacker@example.com" },
  });
  assert.equal(spoof.statusCode, 403);

  // Unauthenticated requests fail closed.
  const unauth = await app.inject({ method: "GET", url: "/api/session" });
  assert.equal(unauth.statusCode, 401);

  // State mismatch is rejected and does not create a session.
  const badState = await app.inject({
    method: "GET",
    url: "/api/auth/callback?code=c&state=wrong",
    headers: { cookie },
  });
  assert.equal(badState.statusCode, 401);

  // Nonce mismatch is rejected.
  const second = await startLogin("/runs");
  lastNonce = "tampered-nonce";
  const badNonce = await app.inject({
    method: "GET",
    url: `/api/auth/callback?code=c2&state=${encodeURIComponent(second.state)}`,
    headers: { cookie: second.cookie },
  });
  assert.equal(badNonce.statusCode, 401);

  // Wrong audience is rejected.
  const third = await startLogin("/runs");
  tokenHandler = () => ({ aud: "someone-else" });
  const badAudience = await app.inject({
    method: "GET",
    url: `/api/auth/callback?code=c3&state=${encodeURIComponent(third.state)}`,
    headers: { cookie: third.cookie },
  });
  assert.equal(badAudience.statusCode, 401);
  tokenHandler = null;

  // Cancelled provider flow redirects to login without a session.
  const cancelled = await app.inject({ method: "GET", url: "/api/auth/callback?error=access_denied" });
  assert.equal(cancelled.statusCode, 302);
  assert.equal(cancelled.headers.location, `${frontendUrl}/login?error=cancelled`);

  // Cross-origin mutation is rejected.
  const csrf = await app.inject({
    method: "POST",
    url: "/api/auth/logout",
    headers: { cookie: sessionCookie!, origin: "https://evil.example" },
  });
  assert.equal(csrf.statusCode, 403);
  const logout = await app.inject({
    method: "POST",
    url: "/api/auth/logout",
    headers: { cookie: sessionCookie!, origin: frontendUrl },
  });
  assert.equal(logout.statusCode, 200);
  const rawLogout = logout.headers["set-cookie"];
  const logoutCookies = Array.isArray(rawLogout) ? rawLogout : [rawLogout ?? ""];
  assert.ok(logoutCookies.some((value) => value.startsWith("kasitek_spectra_session=") && value.includes("Max-Age=0")), JSON.stringify(rawLogout));
  assert.ok(tokenCalls >= 1);
  await app.close();
});
