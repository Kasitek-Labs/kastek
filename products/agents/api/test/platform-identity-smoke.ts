/** Disposable Ory Hydra smoke check; never uses the owner database or workspace. */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { Pool } from "pg";
import { buildPlatformApp } from "../src/composition/app";
import { setupPlatformSchema } from "../src/composition/setup";
import { loadPlatformConfig } from "../src/infrastructure/config";
import { PlatformIdentity } from "../src/product/identity/auth";
import { dropClosedTestDatabase } from "./support/database-cleanup";

async function run() {
  const exec = promisify(execFile);
  const postgresImage = "pgvector/pgvector:pg16-bookworm";
  const issuer = (process.env.AGENTS_OIDC_ISSUER_URL || "http://localhost:4444").replace(/\/$/, "");
  const clientId = process.env.AGENTS_OIDC_CLIENT_ID || "agents";
  const clientSecret = process.env.AGENTS_OIDC_CLIENT_SECRET || randomBytes(32).toString("base64url");
  const publicUrl = (process.env.AGENTS_PUBLIC_URL || "http://localhost:3100").replace(/\/$/, "");
  const fixture = await mkdtemp(join(tmpdir(), "agents-identity-"));
  await chmod(fixture, 0o700);
  const suffix = randomBytes(6).toString("hex");
  const databaseContainer = `kasitek-agents-identity-db-${suffix}`;
  const databaseName = `agents_identity_test_${suffix}`;
  let databaseStarted = false;
  let databaseCreated = false;
  let admin: Pool | undefined;
  let pool: Pool | undefined;
  let app: Awaited<ReturnType<typeof buildPlatformApp>> | undefined;
  let stage = "hydra discovery";
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  function check(value: unknown, message: string): asserts value {
    assert.ok(value, message);
  }

  async function docker(args: string[]): Promise<string> {
    return (await exec("docker", args, { timeout: 240_000, maxBuffer: 1_000_000 })).stdout.trim();
  }

  async function waitFor(predicate: () => Promise<boolean>, label: string, milliseconds = 30_000): Promise<void> {
    const deadline = Date.now() + milliseconds;
    while (Date.now() < deadline) {
      try {
        if (await predicate()) return;
      } catch { /* Startup may not have bound its port yet. */ }
      await sleep(500);
    }
    throw new Error(`${label} timed out`);
  }

  async function main() {
    const discoveryResponse = await fetch(`${issuer}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(5_000) });
    check(discoveryResponse.ok, `Hydra discovery failed at ${issuer}/.well-known/openid-configuration`);
    const discovery = await discoveryResponse.json() as {
      issuer?: string;
      authorization_endpoint?: string;
      token_endpoint?: string;
      jwks_uri?: string;
      end_session_endpoint?: string;
    };
    check(discovery.issuer?.replace(/\/$/, "") === issuer, "Discovery issuer did not match AGENTS_OIDC_ISSUER_URL");
    check(discovery.authorization_endpoint && discovery.token_endpoint && discovery.jwks_uri, "Hydra discovery is missing required OIDC endpoints");

    stage = "hydra signing keys";
    const jwksResponse = await fetch(discovery.jwks_uri, { signal: AbortSignal.timeout(5_000) });
    check(jwksResponse.ok, "Hydra JWKS endpoint was not reachable");
    const jwks = await jwksResponse.json() as { keys?: unknown[] };
    check(Array.isArray(jwks.keys) && jwks.keys.length > 0, "Hydra JWKS did not publish any signing keys");

    let serviceClientVerified = false;
    const serviceSecret = process.env.AGENTS_EXECUTION_CLIENT_SECRET;
    if (serviceSecret) {
      stage = "execution service credentials";
      const serviceResponse = await fetch(discovery.token_endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          authorization: `Basic ${Buffer.from(`agents-execution:${serviceSecret}`).toString("base64")}`,
        },
        body: new URLSearchParams({ grant_type: "client_credentials", scope: "execution" }),
        signal: AbortSignal.timeout(10_000),
      });
      check(serviceResponse.ok, "Execution service client_credentials token was not issued");
      const serviceTokens = await serviceResponse.json() as { access_token?: string; scope?: string };
      check(typeof serviceTokens.access_token === "string" && serviceTokens.access_token.length > 0, "Missing execution access_token");
      if (serviceTokens.access_token.split(".").length === 3) {
        const { payload } = await jwtVerify(serviceTokens.access_token, createRemoteJWKSet(new URL(discovery.jwks_uri)), {
          issuer: discovery.issuer,
          algorithms: ["RS256"],
        });
        check(!String(payload.scope ?? "").split(" ").some((scope) => ["profile", "email", "offline_access"].includes(scope)), "Service token has unrequested scopes");
      }
      serviceClientVerified = true;
    }

    stage = "disposable database startup";
    let adminUrl = process.env.AGENTS_TEST_DATABASE_URL;
    if (!adminUrl) {
      const password = randomBytes(32).toString("base64url");
      const environment = join(fixture, "postgres.env");
      await writeFile(environment, `POSTGRES_PASSWORD=${password}\n`, { mode: 0o600 });
      databaseStarted = true;
      await docker([
        "run", "-d", "--name", databaseContainer, "--memory=256m", "--cpus=2", "--env-file", environment,
        "-p", "127.0.0.1::5432", postgresImage,
      ]);
      const port = (await docker(["port", databaseContainer, "5432/tcp"])).split(":").at(-1);
      adminUrl = `postgresql://postgres:${password}@127.0.0.1:${port}/postgres`;
    }
    admin = new Pool({ connectionString: adminUrl, connectionTimeoutMillis: 2_000 });
    await waitFor(async () => { await admin!.query("SELECT 1"); return true; }, "PostgreSQL startup", 30_000);
    await admin.query(`CREATE DATABASE "${databaseName}"`);
    databaseCreated = true;
    const dbUrl = new URL(adminUrl);
    dbUrl.pathname = `/${databaseName}`;
    pool = new Pool({ connectionString: dbUrl.href });

    stage = "fresh isolated schema";
    await setupPlatformSchema(pool);

    stage = "pkce redirect and callback checks";
    if (!process.env.AGENTS_CURSOR_KEYS_JSON && !process.env.AGENTS_OIDC_CLIENT_SECRET) process.env.NODE_ENV ??= "test";
    const config = loadPlatformConfig({
      NODE_ENV: "test",
      AGENTS_DATABASE_URL: dbUrl.href,
      AGENTS_PUBLIC_URL: publicUrl,
      AGENTS_OIDC_ISSUER_URL: issuer,
      AGENTS_OIDC_CLIENT_ID: clientId,
      AGENTS_OIDC_CLIENT_SECRET: clientSecret,
    });
    const identity = new PlatformIdentity(config, pool);
    app = await buildPlatformApp({ config, pool, identity, logging: false });

    const login = await app.inject({ method: "GET", url: "/api/auth/login?returnTo=%2Fapp%2Fsettings" });
    check(login.statusCode === 302, `Expected 302 from /api/auth/login, got ${login.statusCode}`);
    const loginTarget = new URL(String(login.headers.location));
    check(loginTarget.href.startsWith(discovery.authorization_endpoint), "Login did not redirect to Hydra authorization_endpoint");
    check(loginTarget.searchParams.get("client_id") === clientId, "Login redirect client_id mismatch");
    check(loginTarget.searchParams.get("redirect_uri") === `${publicUrl}/api/auth/callback`, "Login redirect_uri mismatch");
    check(loginTarget.searchParams.get("response_type") === "code", "Login response_type must be code");
    check(loginTarget.searchParams.get("code_challenge_method") === "S256", "Login PKCE method must be S256");
    check(Boolean(loginTarget.searchParams.get("code_challenge")), "Login PKCE challenge missing");
    check(Boolean(loginTarget.searchParams.get("state")) && Boolean(loginTarget.searchParams.get("nonce")), "Login state or nonce missing");
    const loginCookie = login.cookies.find((cookie) => cookie.name === "agents_login");
    const returnCookie = login.cookies.find((cookie) => cookie.name === "agents_return");
    check(loginCookie?.httpOnly && returnCookie?.httpOnly, "Transient login cookies must be HttpOnly");

    const signup = await app.inject({ method: "GET", url: "/api/auth/signup" });
    check(signup.statusCode === 302, `Expected 302 from /api/auth/signup, got ${signup.statusCode}`);
    const signupTarget = new URL(String(signup.headers.location));
    check(signupTarget.searchParams.get("prompt") === "create", "Signup redirect must include prompt=create");

    const badState = await app.inject({
      method: "GET",
      url: "/api/auth/callback?state=incorrect-state&code=fake-code",
      cookies: { agents_login: loginCookie.value, agents_return: returnCookie.value },
    });
    check(badState.statusCode === 302 && badState.headers.location === "/auth-error?code=failed", "Mismatched state callback was not rejected");

    stage = "logout and backchannel validation";
    for (const logoutToken of [
      "malformed.jwt",
      `${Buffer.from('{"alg":"none"}').toString("base64url")}.${Buffer.from(JSON.stringify({ iss: issuer, aud: clientId, sid: "forged", iat: Math.floor(Date.now() / 1000) })).toString("base64url")}.`,
    ]) {
      const invalid = await app.inject({
        method: "POST",
        url: "/api/auth/backchannel-logout",
        payload: { logout_token: logoutToken },
      });
      check(invalid.statusCode === 400, "Malformed or unsigned backchannel logout token was accepted");
    }

    const logout = await app.inject({
      method: "POST",
      url: "/api/auth/logout",
      headers: { origin: publicUrl },
    });
    check(logout.statusCode === 200, "Local logout endpoint failed");
    const logoutBody = logout.json() as { redirectTo?: string };
    check(typeof logoutBody.redirectTo === "string" && (!discovery.end_session_endpoint || logoutBody.redirectTo.startsWith(discovery.end_session_endpoint)), "Logout did not return Hydra end_session_endpoint");

    console.log(JSON.stringify({
      provider: "ory-hydra",
      issuer,
      checks: {
        hydraDiscovery: true,
        hydraSigningKeys: true,
        pkceChallengeRedirect: true,
        signupIntentRedirect: true,
        invalidStateRejection: true,
        malformedAndUnsignedBackchannelRejection: true,
        logoutEndSessionRedirect: true,
        ...(serviceClientVerified ? { executionClientCredentials: true } : {}),
      },
      unverified: [
        "browser registration and email delivery",
        "live end-to-end Ory session logout",
        "production deployment",
      ],
    }));
  }

  let cleanupPromise: Promise<void> | undefined;
  function cleanup(): Promise<void> {
    cleanupPromise ??= (async () => {
      await app?.close().catch(() => {});
      await pool?.end().catch(() => {});
      if (databaseCreated && admin) await dropClosedTestDatabase(admin, databaseName).catch(() => {});
      await admin?.end().catch(() => {});
      if (databaseStarted) await docker(["rm", "-f", databaseContainer]).catch(() => {});
      await rm(fixture, { recursive: true, force: true });
    })();
    return cleanupPromise;
  }

  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      void cleanup().finally(() => process.exit(signal === "SIGINT" ? 130 : 143));
    });
  }

  let exitCode = 0;
  try {
    await main();
  } catch (error) {
    console.error(`Identity smoke failed at ${stage}: ${error instanceof assert.AssertionError ? error.message : error instanceof Error ? error.message : "UnknownError"}`);
    exitCode = 1;
  } finally {
    await cleanup();
  }
  process.exitCode = exitCode;
}

void run().catch(() => {
  console.error("Identity smoke could not start");
  process.exitCode = 1;
});
