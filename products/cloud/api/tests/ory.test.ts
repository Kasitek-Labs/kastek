import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCloudApp } from "../src/app.js";
import { loadCloudConfig } from "../src/config.js";
import { MemoryCloudStore } from "../src/store/memory.js";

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
