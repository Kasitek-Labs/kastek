import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { buildCloudApp } from "../src/app.js";
import { loadCloudConfig } from "../src/config.js";
import { MemoryCloudStore } from "../src/store/memory.js";
import { TEST_ISSUER, TEST_SESSION_SECRET, testConfig } from "./helpers.js";

const DAY_SECONDS = 24 * 60 * 60;
const BASE_NOW_SECONDS = Math.floor(Date.parse("2026-01-01T00:00:00Z") / 1000);
const BASE_NOW_MS = BASE_NOW_SECONDS * 1000;

function signedSessionCookie(payload: Record<string, unknown>, secret = TEST_SESSION_SECRET): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = createHmac("sha256", secret).update(encoded).digest("base64url");
  return `kasitek_cloud_session=${encodeURIComponent(`v1.${encoded}.${signature}`)}`;
}

function sessionCookieFrom(response: { headers: Record<string, unknown> }): string | undefined {
  const raw = response.headers["set-cookie"];
  const values = Array.isArray(raw) ? raw.map(String) : raw ? [String(raw)] : [];
  return values
    .flatMap((value) => value.split(/,(?=\s*kasitek_cloud_[a-z]+=)/))
    .map((value) => value.trim())
    .find((value) => value.startsWith("kasitek_cloud_session="));
}

function decodeSessionCookie(cookie: string): Record<string, unknown> {
  const headerValue = cookie.split(";")[0]!;
  const encoded = decodeURIComponent(headerValue.slice(headerValue.indexOf("=") + 1)).split(".")[1]!;
  return JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as Record<string, unknown>;
}

function sessionPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    iss: TEST_ISSUER,
    sub: "person@example.com",
    email: "person@example.com",
    name: "Ory Person",
    issuedAt: BASE_NOW_SECONDS,
    exp: BASE_NOW_SECONDS + 7 * DAY_SECONDS,
    ...overrides,
  };
}

test("loopback login aliases canonicalize to the configured callback host before setting OIDC cookies", async () => {
  const issuer = "http://localhost:4444";
  const frontendUrl = "http://localhost:3160";
  const redirectUri = `${frontendUrl}/api/auth/callback`;
  const fetchImpl = (async (input: string | URL | Request) => {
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
  const config = loadCloudConfig({
    NODE_ENV: "development",
    CLOUD_STORE: "memory",
    CLOUD_FRONTEND_URL: frontendUrl,
    CLOUD_SESSION_SECRET: "session-secret-value-that-is-long-enough-1234",
    CLOUD_SECRET_KEY: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    CLOUD_ORY_ISSUER: issuer,
    CLOUD_ORY_CLIENT_ID: "nexus",
    CLOUD_ORY_CLIENT_SECRET: "client-secret-value",
    CLOUD_ORY_REDIRECT_URI: redirectUri,
  });
  const app = await buildCloudApp({ config, store: new MemoryCloudStore(), fetchImpl });
  await app.ready();

  const alias = await app.inject({
    method: "GET",
    url: "/api/auth/login?returnTo=%2Fhosts%3Fview%3Dmine",
    headers: { host: "127.0.0.1:3160" },
  });
  assert.equal(alias.statusCode, 302);
  assert.equal(alias.headers.location, `${frontendUrl}/api/auth/login?returnTo=%2Fhosts%3Fview%3Dmine`);
  assert.equal(alias.headers["set-cookie"], undefined);
  assert.equal(alias.headers["cache-control"], "no-store");

  const canonical = await app.inject({
    method: "GET",
    url: "/api/auth/login?returnTo=%2Fhosts%3Fview%3Dmine",
    headers: { host: "localhost:3160" },
  });
  assert.equal(canonical.statusCode, 302);
  const authorize = new URL(canonical.headers.location as string);
  assert.equal(authorize.origin + authorize.pathname, `${issuer}/oauth2/auth`);
  assert.equal(authorize.searchParams.get("client_id"), "nexus");
  assert.equal(authorize.searchParams.get("redirect_uri"), redirectUri);
  assert.equal(authorize.searchParams.get("code_challenge_method"), "S256");
  assert.equal(authorize.searchParams.get("response_type"), "code");
  assert.ok(authorize.searchParams.get("state"));
  assert.ok(authorize.searchParams.get("nonce"));
  const txCookie = String(canonical.headers["set-cookie"]);
  assert.match(txCookie, /^kasitek_cloud_oidc=v1\./);
  assert.match(txCookie, /Path=\/api\/auth/);
  assert.match(txCookie, /SameSite=Lax/);
  assert.doesNotMatch(txCookie, /Domain=/i);
  assert.doesNotMatch(txCookie, /Secure/i);
  await app.close();
});

test("persistent session renews an active session in the second half of its idle lifetime", async (t) => {
  const app = await buildCloudApp({
    config: testConfig({ CLOUD_FRONTEND_URL: "https://cloud.example.com" }),
    store: new MemoryCloudStore(),
  });
  await app.ready();
  t.mock.timers.enable({ apis: ["Date"], now: BASE_NOW_MS });
  try {
    const cookie = signedSessionCookie(sessionPayload());
    const early = await app.inject({
      method: "GET",
      url: "/api/v1/session",
      headers: { cookie },
    });
    assert.equal(early.statusCode, 200);
    assert.equal(sessionCookieFrom(early), undefined);

    t.mock.timers.tick(4 * DAY_SECONDS * 1000);
    const renewed = await app.inject({
      method: "GET",
      url: "/api/v1/session",
      headers: { cookie },
    });
    assert.equal(renewed.statusCode, 200);
    const setCookie = sessionCookieFrom(renewed);
    assert.ok(setCookie);
    assert.match(setCookie, /^kasitek_cloud_session=v1\./);
    assert.match(setCookie, /Path=\//);
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Lax/);
    assert.match(setCookie, /Secure/);
    assert.match(setCookie, new RegExp(`Max-Age=${7 * DAY_SECONDS}`));
    const payload = decodeSessionCookie(setCookie);
    assert.equal(payload.issuedAt, BASE_NOW_SECONDS);
    assert.equal(payload.exp, BASE_NOW_SECONDS + 11 * DAY_SECONDS);

    const withRenewedCookie = await app.inject({
      method: "GET",
      url: "/api/v1/session",
      headers: { cookie: setCookie.split(";")[0]! },
    });
    assert.equal(withRenewedCookie.statusCode, 200);
  } finally {
    await app.close();
    t.mock.timers.reset();
  }
});

test("persistent session cannot extend past 30 days from the original login", async (t) => {
  const app = await buildCloudApp({
    config: testConfig(),
    store: new MemoryCloudStore(),
  });
  await app.ready();
  t.mock.timers.enable({ apis: ["Date"], now: BASE_NOW_MS });
  try {
    let cookie = signedSessionCookie(sessionPayload());
    let elapsedDays = 0;
    for (const day of [4, 8, 12, 16, 20, 24]) {
      t.mock.timers.tick((day - elapsedDays) * DAY_SECONDS * 1000);
      elapsedDays = day;
      const response = await app.inject({
        method: "GET",
        url: "/api/v1/session",
        headers: { cookie },
      });
      assert.equal(response.statusCode, 200);
      const setCookie = sessionCookieFrom(response);
      assert.ok(setCookie);
      const payload = decodeSessionCookie(setCookie);
      assert.equal(payload.issuedAt, BASE_NOW_SECONDS);
      assert.equal(
        payload.exp,
        Math.min(BASE_NOW_SECONDS + (day + 7) * DAY_SECONDS, BASE_NOW_SECONDS + 30 * DAY_SECONDS),
      );
      cookie = setCookie.split(";")[0]!;
    }

    t.mock.timers.tick(4 * DAY_SECONDS * 1000);
    const atCap = await app.inject({
      method: "GET",
      url: "/api/v1/session",
      headers: { cookie },
    });
    assert.equal(atCap.statusCode, 200);
    assert.equal(sessionCookieFrom(atCap), undefined);

    t.mock.timers.tick(2 * DAY_SECONDS * 1000);
    const expired = await app.inject({
      method: "GET",
      url: "/api/v1/session",
      headers: { cookie },
    });
    assert.equal(expired.statusCode, 401);
    assert.equal(sessionCookieFrom(expired), undefined);
  } finally {
    await app.close();
    t.mock.timers.reset();
  }
});

test("auth rejects tampered, expired and overlong session cookies without resurrecting them", async (t) => {
  const app = await buildCloudApp({
    config: testConfig(),
    store: new MemoryCloudStore(),
  });
  await app.ready();
  t.mock.timers.enable({ apis: ["Date"], now: BASE_NOW_MS });
  try {
    const invalidCookies = [
      signedSessionCookie(sessionPayload(), "wrong-session-secret-with-at-least-32-chars"),
      signedSessionCookie(sessionPayload({ issuedAt: BASE_NOW_SECONDS - 29 * DAY_SECONDS, exp: BASE_NOW_SECONDS + 2 * DAY_SECONDS })),
      signedSessionCookie(sessionPayload({ issuedAt: BASE_NOW_SECONDS - 8 * DAY_SECONDS, exp: BASE_NOW_SECONDS - DAY_SECONDS })),
      signedSessionCookie({ iss: TEST_ISSUER, sub: "person@example.com", email: "person@example.com", name: "Ory Person", exp: BASE_NOW_SECONDS - 1 }),
    ];
    for (const cookie of invalidCookies) {
      const response = await app.inject({
        method: "GET",
        url: "/api/v1/session",
        headers: { cookie },
      });
      assert.equal(response.statusCode, 401);
      assert.equal(sessionCookieFrom(response), undefined);
    }
  } finally {
    await app.close();
    t.mock.timers.reset();
  }
});

test("valid legacy sessions upgrade with a bounded anchor while logout clears the cookie", async (t) => {
  const app = await buildCloudApp({
    config: testConfig(),
    store: new MemoryCloudStore(),
  });
  await app.ready();
  t.mock.timers.enable({ apis: ["Date"], now: BASE_NOW_MS });
  try {
    const legacyCookie = signedSessionCookie({
      iss: TEST_ISSUER,
      sub: "person@example.com",
      email: "person@example.com",
      name: "Ory Person",
      exp: BASE_NOW_SECONDS + 12 * 60 * 60,
    });
    const upgraded = await app.inject({
      method: "GET",
      url: "/api/v1/session",
      headers: { cookie: legacyCookie },
    });
    assert.equal(upgraded.statusCode, 200);
    const setCookie = sessionCookieFrom(upgraded);
    assert.ok(setCookie);
    const payload = decodeSessionCookie(setCookie);
    assert.equal(payload.issuedAt, BASE_NOW_SECONDS);
    assert.equal(payload.exp, BASE_NOW_SECONDS + 7 * DAY_SECONDS);
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Lax/);

    const logout = await app.inject({
      method: "POST",
      url: "/api/auth/logout",
      headers: { cookie: setCookie.split(";")[0]! },
    });
    assert.equal(logout.statusCode, 200);
    const logoutCookie = sessionCookieFrom(logout);
    assert.ok(logoutCookie);
    assert.match(logoutCookie, /^kasitek_cloud_session=;/);
    assert.match(logoutCookie, /Max-Age=0/);
    assert.equal(String(logout.headers["set-cookie"]).includes("Max-Age=604800"), false);
  } finally {
    await app.close();
    t.mock.timers.reset();
  }
});
