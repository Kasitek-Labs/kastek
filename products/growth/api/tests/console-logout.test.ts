import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { readFile } from "node:fs/promises";
import { generateKeyPair, SignJWT, exportJWK } from "jose";
import pg from "pg";
import { buildApp } from "../src/app.js";
import { readConfig } from "../src/config.js";
import { installPgTimestampParsers } from "../src/db.js";
import { registerAuthRoutes } from "../src/routes/auth.js";
import { registerConsoleAuthRoutes } from "../src/routes/console-auth.js";

installPgTimestampParsers();

const database = process.env.CORE_CONSOLE_LOGOUT_TEST_DATABASE_URL;
const skip = database
  ? false
  : "Set CORE_CONSOLE_LOGOUT_TEST_DATABASE_URL to a disposable PostgreSQL database";
const CONSOLE_CLIENT = "kasitek-console-public";
const GROWTH_CLIENT = "growth";
const CONSOLE_ORIGIN = "http://127.0.0.1:5180";
const LOGOUT_EVENT = "http://schemas.openid.net/event/backchannel-logout";

async function setupSchema(url: string) {
  const schema = `console_logout_${randomUUID().replaceAll("-", "")}`;
  const admin = new pg.Pool({ connectionString: url });
  await admin.query(`CREATE SCHEMA "${schema}"`);
  const pool = new pg.Pool({
    connectionString: url,
    options: `-c search_path=${schema} -c timezone=UTC`,
  });
  const close = async () => {
    await pool.end().catch(() => {});
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
  };
  try {
    await pool.query(`
      CREATE TABLE "User"(
        id text PRIMARY KEY, name text, email text, phone text, image text,
        "emailVerified" timestamp, "createdAt" timestamp DEFAULT NOW(),
        "updatedAt" timestamp DEFAULT NOW()
      );
      CREATE TABLE "ExternalIdentity"(
        issuer text, subject text, "userId" text, PRIMARY KEY(issuer,subject)
      );
      CREATE TABLE "Session"(
        id text, "userId" text, "refreshToken" text, "identityCheckedAt" timestamp,
        "providerRefreshedAt" timestamp, "sessionToken" text UNIQUE, expires timestamp,
        "lastActivityAt" timestamp, "idToken" text, "providerSid" text
      );
      CREATE TABLE "OidcLogoutReplay"(jti text PRIMARY KEY, expires timestamptz);
    `);
    return { pool, close };
  } catch (error) {
    await close();
    throw error;
  }
}

async function startOidcFixture() {
  const keys = await generateKeyPair("RS256");
  const wrongKeys = await generateKeyPair("RS256");
  const jwk = {
    ...(await exportJWK(keys.publicKey)),
    kid: "console-logout-key",
    alg: "RS256",
    use: "sig",
  };
  let issuer = "";
  const server: Server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const send = (value: unknown) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(value));
    };
    if (url.pathname === "/.well-known/openid-configuration") {
      return send({
        issuer,
        authorization_endpoint: `${issuer}/oauth2/auth`,
        token_endpoint: `${issuer}/oauth2/token`,
        jwks_uri: `${issuer}/.well-known/jwks.json`,
      });
    }
    if (
      url.pathname === "/.well-known/jwks.json" ||
      url.pathname === "/jwks"
    )
      return send({ keys: [jwk] });
    response.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("OIDC fixture failed to listen");
  issuer = `http://127.0.0.1:${address.port}`;
  async function idToken(claims: Record<string, unknown>) {
    return await new SignJWT({
      email_verified: true,
      auth_time: Math.floor(Date.now() / 1000),
      ...claims,
    })
      .setProtectedHeader({ alg: "RS256", kid: "console-logout-key" })
      .setIssuer(issuer)
      .setAudience(CONSOLE_CLIENT)
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(keys.privateKey);
  }
  async function logoutToken(
    claims: Record<string, unknown> = {},
    options: { wrongKey?: boolean } = {},
  ) {
    return await new SignJWT({
      iss: issuer,
      aud: CONSOLE_CLIENT,
      iat: Math.floor(Date.now() / 1000),
      jti: `jti-${randomUUID()}`,
      events: { [LOGOUT_EVENT]: {} },
      ...claims,
    })
      .setProtectedHeader({ alg: "RS256", kid: "console-logout-key" })
      .sign(options.wrongKey ? wrongKeys.privateKey : keys.privateKey);
  }
  return {
    issuer,
    idToken,
    logoutToken,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

test(
  "Console backchannel logout validates configured audiences and revokes only matching sessions",
  { skip, timeout: 30000 },
  async () => {
    const fixture = await setupSchema(database!);
    const oidc = await startOidcFixture();
    const app = await buildApp(
      {
        pool: fixture.pool,
        config: readConfig({
          DATABASE_URL: database!,
          FRONTEND_URL: "http://localhost:3000",
          CONSOLE_FRONTEND_URL: CONSOLE_ORIGIN,
          CONSOLE_OIDC_CLIENT_ID: CONSOLE_CLIENT,
          OIDC_ISSUER_URL: oidc.issuer,
          OIDC_CLIENT_ID: GROWTH_CLIENT,
          OIDC_CLIENT_SECRET: "fixture-secret",
          LOG_LEVEL: "silent",
        }),
      },
      [registerAuthRoutes, registerConsoleAuthRoutes],
    );
    const pool = fixture.pool;
    try {
      const signIn = async (subject: string, email: string, sid: string) => {
        const idToken = await oidc.idToken({
          sub: subject,
          email,
          name: subject,
          sid,
        });
        const response = await app.inject({
          method: "POST",
          url: "/api/auth/console/session",
          headers: { origin: CONSOLE_ORIGIN },
          payload: { idToken },
        });
        assert.equal(response.statusCode, 200, response.body);
        return (response.json() as { token: string }).token;
      };
      const me = (token: string) =>
        app.inject({
          url: "/api/auth/me",
          headers: { authorization: `Bearer ${token}` },
        });
      const backchannel = (token: string) =>
        app.inject({
          method: "POST",
          url: "/api/auth/backchannel-logout",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          payload: new URLSearchParams({ logout_token: token }).toString(),
        });
      const sessionCount = async (providerSid?: string) =>
        Number(
          (
            await pool.query(
              providerSid
                ? 'SELECT COUNT(*) FROM "Session" WHERE "providerSid"=$1'
                : 'SELECT COUNT(*) FROM "Session"',
              providerSid ? [providerSid] : [],
            )
          ).rows[0].count,
        );

      const alice1 = await signIn("sub-alice", "alice@example.test", "sid-alice-1");
      const alice2 = await signIn("sub-alice", "alice@example.test", "sid-alice-2");
      const bob = await signIn("sub-bob", "bob@example.test", "sid-bob-1");
      for (const token of [alice1, alice2, bob])
        assert.equal((await me(token)).statusCode, 200);

      // Wrong, missing, malformed, forged, wrong-issuer and wrong-event tokens fail closed.
      const invalidTokens = [
        await oidc.logoutToken({ sid: "sid-alice-1", aud: "other-client" }),
        await oidc.logoutToken({ sid: "sid-alice-1", aud: null }),
        await oidc.logoutToken({ sid: "sid-alice-1", aud: {} }),
        await oidc.logoutToken({ sid: "sid-alice-1", aud: 1 }),
        await oidc.logoutToken({ sid: "sid-alice-1", aud: true }),
        await oidc.logoutToken({ sid: "sid-alice-1", aud: [CONSOLE_CLIENT, 1] }),
        await oidc.logoutToken({ sid: "sid-alice-1", aud: [] }),
        await oidc.logoutToken({ sid: "sid-alice-1", aud: undefined }),
        await oidc.logoutToken({ sid: "sid-alice-1", iss: "https://wrong-issuer.test" }),
        await oidc.logoutToken({ sid: "sid-alice-1", events: {} }),
        await oidc.logoutToken({ sid: "sid-alice-1" }, { wrongKey: true }),
      ];
      for (const token of invalidTokens) {
        const response = await backchannel(token);
        assert.equal(response.statusCode, 401, response.body);
      }
      assert.equal(await sessionCount("sid-alice-1"), 1);
      assert.equal((await me(alice1)).statusCode, 200);

      // A Console-client sid logout revokes only that Console session.
      const consoleSidLogout = await oidc.logoutToken({
        sid: "sid-alice-1",
        sub: "sub-alice",
      });
      assert.equal((await backchannel(consoleSidLogout)).statusCode, 200);
      assert.equal(await sessionCount("sid-alice-1"), 0);
      assert.equal((await me(alice1)).statusCode, 401);
      assert.equal((await me(alice2)).statusCode, 200);
      assert.equal((await me(bob)).statusCode, 200);

      // Replaying the same jti fails closed and leaves a new session untouched.
      const replayed = await signIn(
        "sub-alice",
        "alice@example.test",
        "sid-alice-1",
      );
      assert.equal((await backchannel(consoleSidLogout)).statusCode, 401);
      assert.equal((await me(replayed)).statusCode, 200);
      assert.equal(await sessionCount("sid-alice-1"), 1);

      // The Growth confidential client audience remains accepted.
      const growthSidLogout = await oidc.logoutToken({
        sid: "sid-alice-1",
        aud: GROWTH_CLIENT,
      });
      assert.equal((await backchannel(growthSidLogout)).statusCode, 200);
      assert.equal((await me(replayed)).statusCode, 401);
      assert.equal((await me(alice2)).statusCode, 200);

      // Subject-wide Console logout removes that verified subject only.
      const subjectLogout = await oidc.logoutToken({ sub: "sub-alice" });
      assert.equal((await backchannel(subjectLogout)).statusCode, 200);
      assert.equal(await sessionCount("sid-alice-2"), 0);
      assert.equal((await me(alice2)).statusCode, 401);
      assert.equal((await me(bob)).statusCode, 200);

      // Expired and locally revoked Console sessions cannot survive provider logout.
      const expired = await signIn(
        "sub-bob",
        "bob@example.test",
        "sid-bob-expired",
      );
      await pool.query(
        'UPDATE "Session" SET expires=NOW()-INTERVAL \'1 minute\' WHERE "providerSid"=$1',
        ["sid-bob-expired"],
      );
      assert.equal((await me(expired)).statusCode, 401);
      assert.equal(await sessionCount("sid-bob-expired"), 1);
      assert.equal(
        (
          await backchannel(
            await oidc.logoutToken({ sid: "sid-bob-expired" }),
          )
        ).statusCode,
        200,
      );
      assert.equal(await sessionCount("sid-bob-expired"), 0);
      assert.equal((await me(expired)).statusCode, 401);

      const revoked = await signIn(
        "sub-bob",
        "bob@example.test",
        "sid-bob-revoked",
      );
      assert.equal(
        (
          await app.inject({
            method: "POST",
            url: "/api/auth/console/logout",
            headers: {
              authorization: `Bearer ${revoked}`,
              origin: CONSOLE_ORIGIN,
            },
          })
        ).statusCode,
        200,
      );
      assert.equal((await me(revoked)).statusCode, 401);
      assert.equal(await sessionCount("sid-bob-revoked"), 0);
      assert.equal(
        (
          await backchannel(
            await oidc.logoutToken({ sid: "sid-bob-revoked" }),
          )
        ).statusCode,
        200,
      );
      assert.equal((await me(revoked)).statusCode, 401);
      assert.equal((await me(bob)).statusCode, 200);
    } finally {
      await app.close();
      await oidc.close();
      await fixture.close();
    }
  },
);

test("Console Ory client registers backchannel logout and requires session sid", async () => {
  const directory = new URL(
    "../../../../infra/identity-ory/hydra/",
    import.meta.url,
  );
  const local = JSON.parse(
    await readFile(new URL("clients.json", directory), "utf8"),
  ) as Array<Record<string, unknown>>;
  const production = JSON.parse(
    await readFile(new URL("clients.production.json", directory), "utf8"),
  ) as Array<Record<string, unknown>>;
  const localConsole = local.find(
    (client) => client.client_id === CONSOLE_CLIENT,
  );
  const productionConsole = production.find(
    (client) => client.client_id === CONSOLE_CLIENT,
  );
  assert.equal(
    localConsole?.backchannel_logout_uri,
    "http://host.docker.internal:4000/api/auth/backchannel-logout",
  );
  assert.equal(localConsole?.backchannel_logout_session_required, true);
  assert.equal(
    productionConsole?.backchannel_logout_uri,
    "https://api.kasitek.co.za/api/auth/backchannel-logout",
  );
  assert.equal(productionConsole?.backchannel_logout_session_required, true);
});
