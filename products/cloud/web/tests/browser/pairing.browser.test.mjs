import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash, createSign, generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { createServer as createHttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import http from "node:http";
import { mkdtempSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { chromium } from "playwright";

const adminDatabaseUrl = process.env.PAIRING_E2E_PG_ADMIN_URL ?? "";
const keepArtifacts = process.env.PAIRING_E2E_KEEP === "1";
const LEGACY_SECRET = "LEGACY-RAW-SERVER-KEY";

if (!adminDatabaseUrl) {
  test("Nexus paired browser integration", { skip: "Set PAIRING_E2E_PG_ADMIN_URL to run the real pairing browser test" }, () => {});
} else {
  const kastekRoot = fileURLToPath(new URL("../../../../../", import.meta.url));
  const cloudApiRoot = fileURLToPath(new URL("../../../api/", import.meta.url));
  const cloudWebRoot = fileURLToPath(new URL("../../", import.meta.url));
  const agentsRoot = fileURLToPath(new URL("../../../../../../agents/", import.meta.url));
  const requireFromCloudApi = createRequire(new URL("../../../api/package.json", import.meta.url));
  const { Client } = requireFromCloudApi("pg");

  const runId = randomBytes(4).toString("hex");
  const dbPrefix = `nexus_pairing_e2e_${runId}`;
  const cloudDbName = `${dbPrefix}_cloud`;
  const localAgentDbName = `${dbPrefix}_agents_local`;
  const remoteAgentDbName = `${dbPrefix}_agents_remote`;
  const workDir = mkdtempSync(join(tmpdir(), "nexus-pairing-e2e-"));
  const processes = new Map();
  let oidcServer = null;
  let httpsProxy = null;
  let browser = null;
  const createdDbs = [];

  const TEST_EMAIL = "owner@example.com";
  const TEST_PASSWORD = "pairing-e2e-password";
  const TEST_NAME = "Pairing Owner";

  function freePort() {
    return new Promise((resolve, reject) => {
      const server = createHttpServer();
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        const address = server.address();
        server.close(() => {
          if (address && typeof address === "object") resolve(address.port);
          else reject(new Error("No free port"));
        });
      });
    });
  }

  function databaseUrlFor(baseUrl, databaseName) {
    const url = new URL(baseUrl);
    url.pathname = `/${databaseName}`;
    return url.toString();
  }

  async function adminClient() {
    const url = new URL(adminDatabaseUrl);
    const admin = new Client({ connectionString: databaseUrlFor(adminDatabaseUrl, "postgres") });
    await admin.connect();
    void url;
    return admin;
  }

  async function createDatabase(name, { pgvector = false } = {}) {
    const admin = await adminClient();
    try {
      const existing = await admin.query("select 1 from pg_database where datname = $1", [name]);
      if (existing.rowCount === 0) {
        await admin.query(`create database "${name}"`);
        createdDbs.push(name);
      }
    } finally {
      await admin.end();
    }
    const target = new Client({ connectionString: databaseUrlFor(adminDatabaseUrl, name) });
    await target.connect();
    try {
      if (pgvector) {
        await target.query("create extension if not exists vector");
        await target.query("create extension if not exists pg_trgm");
      }
    } finally {
      await target.end();
    }
  }

  async function dropDatabases() {
    if (keepArtifacts) return;
    const admin = await adminClient().catch(() => null);
    if (!admin) return;
    try {
      for (const name of createdDbs.reverse()) {
        await admin.query(`select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()`, [name]).catch(() => undefined);
        await admin.query(`drop database if exists "${name}"`).catch(() => undefined);
      }
    } finally {
      await admin.end();
    }
  }

  function logPath(name) {
    return join(workDir, `${name}.log`);
  }

  function tailLog(name) {
    try {
      return readFileSync(logPath(name), "utf8").slice(-4000);
    } catch {
      return "";
    }
  }

  async function waitForHttp(url, name, timeoutMs = 30_000) {
    const deadline = Date.now() + timeoutMs;
    let lastError = "";
    while (Date.now() < deadline) {
      const child = processes.get(name);
      if (child && child.exitCode !== null) {
        throw new Error(`${name} exited with ${child.exitCode}\n${tailLog(name)}`);
      }
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(1500) });
        if (response.ok) return;
        lastError = `HTTP ${response.status}`;
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error(`${name} did not become ready at ${url} (${lastError})\n${tailLog(name)}`);
  }

  function startProcess(name, command, args, options) {
    const fd = openSync(logPath(name), "a");
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: { ...process.env, ...options.env },
      stdio: ["ignore", fd, fd],
    });
    processes.set(name, child);
    return child;
  }

  async function stopProcess(name) {
    const child = processes.get(name);
    if (!child) return;
    processes.delete(name);
    if (child.exitCode !== null) return;
    await new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        resolve();
      };
      child.once("exit", finish);
      child.kill("SIGTERM");
      setTimeout(() => {
        if (child.exitCode === null) child.kill("SIGKILL");
        finish();
      }, 3000).unref();
    });
  }

  async function stopAllProcesses() {
    await Promise.all([...processes.keys()].map((name) => stopProcess(name)));
  }

  function generateCertificates() {
    const certDir = join(workDir, "certs");
    mkdirSync(certDir, { recursive: true });
    const caKey = join(certDir, "ca.key");
    const caCert = join(certDir, "ca.crt");
    const serverKey = join(certDir, "server.key");
    const serverCsr = join(certDir, "server.csr");
    const serverCert = join(certDir, "server.crt");
    const run = (args) => {
      const result = spawnSync("openssl", args, { encoding: "utf8" });
      if (result.status !== 0) throw new Error(`openssl failed: ${result.stderr}`);
    };
    run(["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", caKey, "-out", caCert, "-days", "1", "-subj", "/CN=Nexus Pairing Test CA", "-addext", "basicConstraints=critical,CA:TRUE", "-addext", "keyUsage=critical,keyCertSign,cRLSign"]);
    run(["req", "-newkey", "rsa:2048", "-nodes", "-keyout", serverKey, "-out", serverCsr, "-subj", "/CN=127.0.0.1.nip.io", "-addext", "subjectAltName=DNS:127.0.0.1.nip.io,IP:127.0.0.1"]);
    run(["x509", "-req", "-in", serverCsr, "-CA", caCert, "-CAkey", caKey, "-CAcreateserial", "-out", serverCert, "-days", "1", "-copy_extensions", "copy"]);
    return { caKey, caCert, serverKey, serverCert };
  }

  function startTestOidc(port) {
    const issuer = `http://127.0.0.1:${port}`;
    const clientId = "nexus-e2e-client";
    const clientSecret = "nexus-e2e-client-secret";
    const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const publicJwk = { ...publicKey.export({ format: "jwk" }), kid: "e2e-oidc-key", alg: "RS256", use: "sig" };
    const codes = new Map();
    const redirect = (response, location) => {
      response.writeHead(302, { location });
      response.end();
    };
    const htmlEscape = (value) => String(value).replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[character]);
    const formPage = (params, error = "") => `<!doctype html><html><head><title>Test Identity</title></head><body>
      <h1>Test Identity</h1>
      ${error ? `<p role="alert">${htmlEscape(error)}</p>` : ""}
      <form method="post" action="/authorize">
        ${Object.entries(params).map(([key, value]) => `<input type="hidden" name="${htmlEscape(key)}" value="${htmlEscape(value)}" />`).join("")}
        <label>Email <input name="identifier" autocomplete="username" /></label>
        <label>Password <input name="password" type="password" autocomplete="current-password" /></label>
        <button type="submit">Sign in</button>
      </form>
    </body></html>`;
    const server = createHttpServer((request, response) => {
      const url = new URL(request.url ?? "/", issuer);
      if (url.pathname === "/.well-known/openid-configuration") {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({
          issuer,
          authorization_endpoint: `${issuer}/authorize`,
          token_endpoint: `${issuer}/token`,
          jwks_uri: `${issuer}/jwks`,
        }));
        return;
      }
      if (url.pathname === "/jwks") {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ keys: [publicJwk] }));
        return;
      }
      if (url.pathname === "/authorize" && request.method === "GET") {
        const params = {
          response_type: url.searchParams.get("response_type") ?? "",
          client_id: url.searchParams.get("client_id") ?? "",
          redirect_uri: url.searchParams.get("redirect_uri") ?? "",
          scope: url.searchParams.get("scope") ?? "",
          state: url.searchParams.get("state") ?? "",
          nonce: url.searchParams.get("nonce") ?? "",
          code_challenge: url.searchParams.get("code_challenge") ?? "",
          code_challenge_method: url.searchParams.get("code_challenge_method") ?? "",
        };
        response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        response.end(formPage(params));
        return;
      }
      if (url.pathname === "/authorize" && request.method === "POST") {
        const chunks = [];
        request.on("data", (chunk) => chunks.push(chunk));
        request.on("end", () => {
          const form = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
          const params = Object.fromEntries(form.entries());
          if (params.identifier !== TEST_EMAIL || params.password !== TEST_PASSWORD) {
            response.writeHead(401, { "content-type": "text/html; charset=utf-8" });
            response.end(formPage(params, "Invalid test credentials"));
            return;
          }
          if (params.client_id !== clientId || params.response_type !== "code" || params.code_challenge_method !== "S256") {
            response.writeHead(400, { "content-type": "text/plain" });
            response.end("Invalid authorize request");
            return;
          }
          const code = randomBytes(24).toString("base64url");
          codes.set(code, {
            nonce: params.nonce,
            redirectUri: params.redirect_uri,
            challenge: params.code_challenge,
            clientId: params.client_id,
            email: TEST_EMAIL,
            name: TEST_NAME,
            expiresAt: Date.now() + 60_000,
          });
          const target = new URL(params.redirect_uri);
          target.searchParams.set("code", code);
          target.searchParams.set("state", params.state);
          redirect(response, target.toString());
        });
        return;
      }
      if (url.pathname === "/token" && request.method === "POST") {
        const chunks = [];
        request.on("data", (chunk) => chunks.push(chunk));
        request.on("end", () => {
          const form = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
          const code = form.get("code") ?? "";
          const tx = codes.get(code);
          codes.delete(code);
          const verifier = form.get("code_verifier") ?? "";
          const challenge = createHash("sha256").update(verifier).digest("base64url");
          if (
            !tx ||
            tx.expiresAt <= Date.now() ||
            form.get("grant_type") !== "authorization_code" ||
            form.get("client_id") !== clientId ||
            form.get("client_secret") !== clientSecret ||
            form.get("redirect_uri") !== tx.redirectUri ||
            challenge !== tx.challenge
          ) {
            response.writeHead(400, { "content-type": "application/json" });
            response.end(JSON.stringify({ error: "invalid_grant" }));
            return;
          }
          const now = Math.floor(Date.now() / 1000);
          const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT", kid: "e2e-oidc-key" })).toString("base64url");
          const payload = Buffer.from(JSON.stringify({
            iss: issuer,
            aud: clientId,
            sub: `ory|${tx.email}`,
            email: tx.email,
            name: tx.name,
            nonce: tx.nonce,
            iat: now,
            exp: now + 600,
            auth_time: now,
          })).toString("base64url");
          const signature = createSign("RSA-SHA256").update(`${header}.${payload}`).sign(privateKey).toString("base64url");
          response.writeHead(200, { "content-type": "application/json" });
          response.end(JSON.stringify({
            access_token: randomBytes(16).toString("base64url"),
            token_type: "Bearer",
            expires_in: 600,
            id_token: `${header}.${payload}.${signature}`,
          }));
        });
        return;
      }
      response.writeHead(404, { "content-type": "text/plain" });
      response.end("not found");
    });
    return new Promise((resolve) => {
      server.listen(port, "127.0.0.1", () => resolve({ server, issuer, clientId, clientSecret }));
    });
  }

  async function runCli(agentUrl, adminKey, args) {
    const result = spawnSync(
      process.execPath,
      ["--import", "tsx", "apps/api/src/pairing-cli.ts", ...args],
      {
        cwd: agentsRoot,
        env: {
          ...process.env,
          AGENTS_API_URL: agentUrl,
          AGENTS_ADMIN_API_KEY: adminKey,
        },
        encoding: "utf8",
        timeout: 30_000,
      },
    );
    if (result.status !== 0) {
      throw new Error(`pairing CLI failed: ${result.stderr}\n${result.stdout}`);
    }
    return result.stdout;
  }

  async function createAgent(baseUrl, adminKey, name) {
    const response = await fetch(`${baseUrl}/v1/workspace/agents`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${adminKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        name,
        config: { instructions: "Be helpful.", model: { model: "deterministic/scripted" } },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = await response.json().catch(() => ({}));
    assert.ok(response.ok, `Creating agent ${name} failed (${response.status}): ${JSON.stringify(body)}`);
    return body;
  }

  async function agentPairings(baseUrl, adminKey) {
    const response = await fetch(`${baseUrl}/v1/pairing`, {
      headers: { authorization: `Bearer ${adminKey}` },
      signal: AbortSignal.timeout(10_000),
    });
    assert.ok(response.ok, "Listing pairings failed");
    return (await response.json()).pairings;
  }

  async function signIn(page, webBase, returnTo = "/settings/connections") {
    await page.goto(`${webBase}/login?returnTo=${encodeURIComponent(returnTo)}`, { waitUntil: "domcontentloaded" });
    await page.getByRole("link", { name: /Continue with KasiTek Identity/ }).click();
    await page.locator('input[name="identifier"]').waitFor({ timeout: 15_000 });
    await page.locator('input[name="identifier"]').fill(TEST_EMAIL);
    await page.locator('input[name="password"]').fill(TEST_PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL((url) => url.origin === webBase && !url.pathname.startsWith("/api/auth/callback"), { timeout: 20_000 });
  }

  async function connectInBrowser(page, webBase, { name, endpointUrl, code, expectAgent, expectHostId }) {
    await page.goto(`${webBase}/settings/connections/connect`, { waitUntil: "domcontentloaded" });
    await page.getByLabel("Name", { exact: true }).fill(name);
    await page.getByLabel("Server URL", { exact: true }).fill(endpointUrl);
    await page.getByText("Advanced", { exact: true }).click();
    await page.getByLabel("Pairing code").fill(code);
    await page.getByRole("button", { name: "Connect with code", exact: true }).click();
    await page.waitForURL(/\/settings\/connections\/[^/]+\/workspace\/overview/, { timeout: 30_000 });
    const hostId = page.url().match(/connections\/([^/]+)\/workspace/)?.[1];
    assert.ok(hostId, "Connected host id should be present in the URL");
    if (expectHostId) assert.equal(hostId, expectHostId, "Re-pairing must keep the existing Cloud link id");
    await page.getByText(expectAgent, { exact: false }).first().waitFor({ timeout: 30_000 });
    return hostId;
  }

  async function storageSnapshot(page) {
    return page.evaluate(() => ({
      local: Object.fromEntries(Object.entries(localStorage)),
      session: Object.fromEntries(Object.entries(sessionStorage)),
    }));
  }

  function assertStorageSecretFree(storage, secrets) {
    const serialized = JSON.stringify(storage);
    assert.equal(serialized.includes("kasitek-cloud:direct-credentials"), false, "Legacy credential storage must be absent");
    for (const secret of secrets) {
      assert.equal(serialized.includes(secret), false, `Browser storage must not contain "${secret}"`);
    }
    for (const value of Object.values(storage.local)) {
      assert.equal(/^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(String(value)), false, "Browser storage must not persist raw JWTs");
    }
  }

  test("paired Nexus browser flow: direct and proxy connect, reload, re-login, revocation, rotation, storage and offline", { timeout: 300_000 }, async (t) => {
    const secretsToCheck = [
      "local-admin-key",
      "remote-admin-key",
      LEGACY_SECRET,
    ];
    let localCode = "";
    let remoteCode = "";
    let workspaceId = "";
    let directHostId = "";
    let proxyHostId = "";
    let remoteBaseUrl = "";
    let localBaseUrl = "";
    let cloudBaseUrl = "";
    let webBase = "";
    let oidc = null;
    const certs = generateCertificates();
    const remoteProxyLog = [];
    const browserDirectRequests = [];
    let page = null;
    let context = null;
    let localAgentEnv = null;
    let cloudApiEnv = null;
    let remotePairingId = "";
    let directPairingId = "";

    try {
      await createDatabase(cloudDbName);
      await createDatabase(localAgentDbName, { pgvector: true });
      await createDatabase(remoteAgentDbName, { pgvector: true });

      const [cloudPort, webPort, oidcPort, localAgentPort, remoteAgentPort, httpsPort] = await Promise.all([
        freePort(), freePort(), freePort(), freePort(), freePort(), freePort(),
      ]);
      cloudBaseUrl = `http://127.0.0.1:${cloudPort}`;
      webBase = `http://127.0.0.1:${webPort}`;
      localBaseUrl = `http://127.0.0.1:${localAgentPort}`;
      remoteBaseUrl = `https://127.0.0.1.nip.io:${httpsPort}`;

      oidc = await startTestOidc(oidcPort);
      oidcServer = oidc.server;

      // HTTPS reverse proxy in front of the "remote" Agent Server. It exposes a
      // public-looking HTTPS origin while capturing the gateway's DPoP headers.
      httpsProxy = createHttpsServer(
        {
          key: readFileSync(certs.serverKey),
          cert: readFileSync(certs.serverCert),
        },
        (request, response) => {
          remoteProxyLog.push({
            method: request.method,
            url: request.url,
            authorization: request.headers.authorization ?? null,
            dpop: request.headers.dpop ?? null,
            cookie: request.headers.cookie ?? null,
          });
          const upstream = http.request(
            {
              host: "127.0.0.1",
              port: remoteAgentPort,
              method: request.method,
              path: request.url,
              headers: { ...request.headers, host: `127.0.0.1:${remoteAgentPort}` },
            },
            (upstreamResponse) => {
              response.writeHead(upstreamResponse.statusCode ?? 502, upstreamResponse.headers);
              upstreamResponse.pipe(response);
            },
          );
          upstream.on("error", (error) => {
            if (!response.headersSent) response.writeHead(502, { "content-type": "application/json" });
            response.end(JSON.stringify({ error: { code: "PROXY_UNAVAILABLE", message: error.message } }));
          });
          request.pipe(upstream);
        },
      );
      await new Promise((resolve) => httpsProxy.listen(httpsPort, "127.0.0.1", resolve));

      const agentBaseEnv = (overrides) => ({
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        NODE_ENV: "development",
        DATABASE_URL: "",
        SERVER_TENANT_ID: "",
        SERVER_TENANT_NAME: "Nexus Pairing E2E",
        SERVER_PRINCIPAL_ID: "principal-admin",
        SERVER_PRINCIPAL_NAME: "Administrator",
        SERVER_PRINCIPAL_ROLE: "admin",
        EXECUTION_MODE: "inline",
        MODEL_MODE: "deterministic",
        MODEL_API_KEY: "",
        WORKER_ID: `worker-${runId}`,
        SECRETS_KEY: "pairing-e2e-secrets-key-with-at-least-32-chars",
        UI_SESSION_SECRET: "pairing-e2e-ui-session-secret-with-at-least-32-chars",
        RATE_LIMIT_PER_MINUTE: "10000",
        REGISTRATION_MODE: "invite",
        CORS_ALLOWED_ORIGINS: webBase,
        ...overrides,
      });

      localAgentEnv = {
        ...agentBaseEnv({
          PORT: String(localAgentPort),
          DATABASE_URL: databaseUrlFor(adminDatabaseUrl, localAgentDbName),
          SERVER_API_KEY: "local-admin-key",
          SERVER_TENANT_ID: "tenant-direct-e2e",
          PUBLIC_BASE_URL: localBaseUrl,
          WORKER_ID: `worker-local-${runId}`,
        }),
      };
      startProcess("agent-local", process.execPath, ["--import", "tsx", "apps/api/src/api-main.ts"], {
        cwd: agentsRoot,
        env: localAgentEnv,
      });

      startProcess("agent-remote", process.execPath, ["--import", "tsx", "apps/api/src/api-main.ts"], {
        cwd: agentsRoot,
        env: agentBaseEnv({
          PORT: String(remoteAgentPort),
          DATABASE_URL: databaseUrlFor(adminDatabaseUrl, remoteAgentDbName),
          SERVER_API_KEY: "remote-admin-key",
          SERVER_TENANT_ID: "tenant-proxy-e2e",
          PUBLIC_BASE_URL: remoteBaseUrl,
          WORKER_ID: `worker-remote-${runId}`,
        }),
      });

      await waitForHttp(`${localBaseUrl}/ready`, "agent-local");
      await waitForHttp(`http://127.0.0.1:${remoteAgentPort}/ready`, "agent-remote");

      const directAgentName = `Direct Desk ${runId}`;
      const remoteAgentName = `Remote Ops ${runId}`;
      await createAgent(localBaseUrl, "local-admin-key", directAgentName);
      await createAgent(`http://127.0.0.1:${remoteAgentPort}`, "remote-admin-key", remoteAgentName);

      const signingKey = JSON.stringify(
        generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({ format: "jwk" }),
      );
      cloudApiEnv = {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        NODE_ENV: "development",
        HOST: "127.0.0.1",
        PORT: String(cloudPort),
        CLOUD_STORE: "postgres",
        CLOUD_DATABASE_URL: databaseUrlFor(adminDatabaseUrl, cloudDbName),
        CLOUD_FRONTEND_URL: webBase,
        CLOUD_PUBLIC_URL: cloudBaseUrl,
        CLOUD_SESSION_SECRET: "pairing-e2e-cloud-session-secret-32-chars",
        CLOUD_SECRET_KEY: "b".repeat(64),
        CLOUD_TOKEN_SIGNING_KEY: signingKey,
        CLOUD_ORY_ISSUER: oidc.issuer,
        CLOUD_ORY_CLIENT_ID: oidc.clientId,
        CLOUD_ORY_CLIENT_SECRET: oidc.clientSecret,
        CLOUD_ORY_REDIRECT_URI: `${webBase}/api/auth/callback`,
        NODE_EXTRA_CA_CERTS: certs.caCert,
      };
      startProcess("cloud-api", process.execPath, ["--import", "tsx", "src/composition/server.ts"], {
        cwd: cloudApiRoot,
        env: cloudApiEnv,
      });
      await waitForHttp(`${cloudBaseUrl}/health`, "cloud-api");

      startProcess(
        "cloud-web",
        process.execPath,
        ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", String(webPort), "--strictPort"],
        {
          cwd: cloudWebRoot,
          env: {
            PATH: process.env.PATH,
            HOME: process.env.HOME,
            CLOUD_API_PROXY_TARGET: cloudBaseUrl,
          },
        },
      );
      await waitForHttp(`${webBase}/login`, "cloud-web");

      browser = await chromium.launch({ headless: true });
      context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
      await context.addInitScript(() => {
        try {
          window.localStorage.setItem(
            "kasitek-cloud:direct-credentials",
            JSON.stringify({ "legacy:host": "LEGACY-RAW-SERVER-KEY" }),
          );
        } catch {
          // Storage may be unavailable before navigation.
        }
      });
      page = await context.newPage();
      const pageErrors = [];
      page.on("request", (request) => {
        if (request.url().startsWith(localBaseUrl)) {
          browserDirectRequests.push({
            url: request.url(),
            method: request.method(),
            headers: request.headers(),
          });
        }
      });
      page.on("pageerror", (error) => {
        pageErrors.push(String(error));
      });

      await t.test("OIDC sign-in purges legacy credential storage and keeps browser storage secret-free", async () => {
        await signIn(page, webBase, "/settings/connections");
        await page.waitForURL(`${webBase}/settings/connections`, { timeout: 20_000 });
        await page.waitForTimeout(500);
        const sessionResponse = await page.request.get(`${webBase}/api/v1/session`);
        assert.equal(sessionResponse.status(), 200);
        const session = await sessionResponse.json();
        workspaceId = session.workspaces[0].id;
        assert.ok(workspaceId);
        const storage = await storageSnapshot(page);
        assertStorageSecretFree(storage, secretsToCheck);
        const legacyValue = await page.evaluate(() => localStorage.getItem("kasitek-cloud:direct-credentials"));
        assert.equal(legacyValue, null, "Legacy stored credentials must be purged on load/upgrade");
        const leaked = await page.evaluate(() => JSON.stringify(localStorage).includes("LEGACY-RAW-SERVER-KEY"));
        assert.equal(leaked, false);
      });

      await t.test("direct localhost pairing restores across same-tab reload and uses only DPoP requests", async () => {
        const cliOutput = await runCli(localBaseUrl, "local-admin-key", [
          "create",
          "--cloud-issuer", cloudBaseUrl,
          "--cloud-workspace", workspaceId,
          "--server-url", localBaseUrl,
          "--permissions", "agents:read,runs:read,sessions:write,sessions:read",
          "--ttl-seconds", "300",
          "--yes",
        ]);
        localCode = cliOutput.match(/nxp_[A-Za-z0-9_-]+/)?.[0] ?? "";
        assert.ok(localCode, "CLI should print a single-use pairing code once");
        directHostId = await connectInBrowser(page, webBase, {
          name: `Local Direct ${runId}`,
          endpointUrl: localBaseUrl,
          code: localCode,
          expectAgent: directAgentName,
        });
        directPairingId = (await agentPairings(localBaseUrl, "local-admin-key")).find((pairing) => pairing.status === "active")?.id ?? "";
        assert.ok(directPairingId, "Agent Server should record the active direct pairing");

        await page.waitForTimeout(300);
        const storage = await storageSnapshot(page);
        assertStorageSecretFree(storage, [...secretsToCheck, localCode]);
        assert.equal(typeof storage.local["kasitek-cloud:device-id"], "string");

        // Same-tab reload: in-memory tokens/keys are gone, renewal restores from the HttpOnly Cloud session + DPoP key.
        await page.reload({ waitUntil: "domcontentloaded" });
        await page.getByText(directAgentName, { exact: false }).first().waitFor({ timeout: 30_000 });
        const storageAfterReload = await storageSnapshot(page);
        assertStorageSecretFree(storageAfterReload, [...secretsToCheck, localCode]);

        const directRequests = browserDirectRequests.filter(
          (request) => request.url.includes("/v1/") && !request.url.endsWith("/v1/pairing/inspect"),
        );
        assert.ok(directRequests.length > 0, "Browser should call the local Agent Server directly");
        assert.ok(
          browserDirectRequests.some((request) => request.url.endsWith("/v1/pairing/inspect")),
          "Direct pairing should exchange the code through the browser first",
        );
        for (const request of directRequests) {
          assert.match(request.headers.authorization ?? "", /^DPoP /, `Expected DPoP auth for ${request.url}`);
          assert.ok(request.headers.dpop, `Expected DPoP proof for ${request.url}`);
          assert.equal(request.headers.cookie, undefined, "Direct requests must not carry cookies");
          assert.equal((request.headers.authorization ?? "").includes("local-admin-key"), false);
        }
        const tokenRequests = [];
        page.on("request", (request) => {
          if (request.url().endsWith(`/hosts/${directHostId}/pairing/token`)) tokenRequests.push(request.url());
        });
        await page.reload({ waitUntil: "domcontentloaded" });
        await page.getByText(directAgentName, { exact: false }).first().waitFor({ timeout: 30_000 });
        assert.ok(tokenRequests.length >= 1, "Reload should renew a short-lived token from Cloud");
      });

      await t.test("logout clears memory and returning sign-in restores the saved server link", async () => {
        await page.locator("button.shell-account-btn").click();
        await page.locator(".nexus-profile").getByRole("button", { name: "Sign out" }).click();
        await page.waitForURL(/\/login\?returnTo=/, { timeout: 15_000 });
        assert.equal((await page.request.get(`${webBase}/api/v1/session`)).status(), 401);
        const storageAfterLogout = await storageSnapshot(page);
        assertStorageSecretFree(storageAfterLogout, secretsToCheck);
        await signIn(page, webBase, `/settings/connections/${directHostId}/workspace/overview`);
        await page.waitForURL(new RegExp(`/settings/connections/${directHostId}/workspace/overview`), { timeout: 20_000 });
        await page.getByText(directAgentName, { exact: false }).first().waitFor({ timeout: 30_000 });
      });

      await t.test("offline Agent Server shows unavailable state and recovers after restart with the durable pairing", async () => {
        await stopProcess("agent-local");
        await page.goto(`${webBase}/settings/connections/${directHostId}/workspace/overview`, { waitUntil: "domcontentloaded" });
        await page.getByText("Agent Server unavailable", { exact: false }).first().waitFor({ timeout: 20_000 });
        const storageOffline = await storageSnapshot(page);
        assertStorageSecretFree(storageOffline, secretsToCheck);
        startProcess("agent-local", process.execPath, ["--import", "tsx", "apps/api/src/api-main.ts"], {
          cwd: agentsRoot,
          env: localAgentEnv,
        });
        await waitForHttp(`${localBaseUrl}/ready`, "agent-local");
        await page.getByRole("button", { name: "Retry" }).click();
        await page.getByText(directAgentName, { exact: false }).first().waitFor({ timeout: 30_000 });
      });

      await t.test("server-side revocation surfaces recovery and a new code re-pairs the same link with a rotated pairing", async () => {
        const revoked = await fetch(`${localBaseUrl}/v1/pairing/${encodeURIComponent(directPairingId)}/revoke`, {
          method: "POST",
          headers: { authorization: "Bearer local-admin-key", "content-type": "application/json" },
          body: "{}",
        });
        assert.equal(revoked.status, 200);
        await page.reload({ waitUntil: "domcontentloaded" });
        await page.getByText("Session expired or credential revoked", { exact: false }).first().waitFor({ timeout: 20_000 });
        const cliOutput = await runCli(localBaseUrl, "local-admin-key", [
          "create",
          "--cloud-issuer", cloudBaseUrl,
          "--cloud-workspace", workspaceId,
          "--server-url", localBaseUrl,
          "--permissions", "agents:read,runs:read,sessions:write,sessions:read",
          "--yes",
        ]);
        const newCode = cliOutput.match(/nxp_[A-Za-z0-9_-]+/)?.[0] ?? "";
        assert.ok(newCode);
        await connectInBrowser(page, webBase, {
          name: `Local Direct ${runId}`,
          endpointUrl: localBaseUrl,
          code: newCode,
          expectAgent: directAgentName,
          expectHostId: directHostId,
        });
        const pairings = await agentPairings(localBaseUrl, "local-admin-key");
        const oldPairing = pairings.find((pairing) => pairing.id === directPairingId);
        assert.equal(oldPairing?.status, "revoked", "Re-pairing must revoke the old local pairing");
        const active = pairings.find((pairing) => pairing.status === "active");
        assert.ok(active && active.id !== directPairingId);
        directPairingId = active.id;
      });

      await t.test("remote HTTPS pairing exchanges through the authenticated Cloud gateway and proxies per-user DPoP tokens", async () => {
        const cliOutput = await runCli(`http://127.0.0.1:${remoteAgentPort}`, "remote-admin-key", [
          "create",
          "--cloud-issuer", cloudBaseUrl,
          "--cloud-workspace", workspaceId,
          "--server-url", remoteBaseUrl,
          "--permissions", "agents:read,runs:read,sessions:write,sessions:read",
          "--yes",
        ]);
        remoteCode = cliOutput.match(/nxp_[A-Za-z0-9_-]+/)?.[0] ?? "";
        assert.ok(remoteCode);
        const remoteBrowserRequests = [];
        page.on("request", (request) => {
          if (request.url().startsWith(remoteBaseUrl)) {
            remoteBrowserRequests.push({ url: request.url(), headers: request.headers() });
          }
        });
        proxyHostId = await connectInBrowser(page, webBase, {
          name: `Remote Proxy ${runId}`,
          endpointUrl: remoteBaseUrl,
          code: remoteCode,
          expectAgent: remoteAgentName,
        });
        remotePairingId = (await agentPairings(`http://127.0.0.1:${remoteAgentPort}`, "remote-admin-key")).find(
          (pairing) => pairing.status === "active",
        )?.id ?? "";
        assert.ok(remotePairingId);
        await page.waitForTimeout(500);
        assert.equal(remoteBrowserRequests.length, 0, "Remote proxied servers must never be called directly by the browser");

        const proxiedCalls = remoteProxyLog.filter((call) => call.url !== "/v1/pairing/inspect" && call.url !== "/v1/pairing/complete");
        assert.ok(proxiedCalls.length > 0, "Cloud gateway should call the remote Agent Server");
        for (const call of proxiedCalls) {
          assert.match(call.authorization ?? "", /^DPoP /, `Proxy call ${call.url} must use DPoP delegated auth`);
          assert.ok(call.dpop, "Proxy calls must carry a DPoP proof");
          assert.equal(call.cookie, null, "Cloud gateway must not forward Cloud session cookies");
          const token = (call.authorization ?? "").slice("DPoP ".length);
          const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
          assert.equal(payload.type, "nexus-delegated-access");
          assert.equal(payload.channel, "gateway");
          assert.equal(payload.workspace, workspaceId);
          assert.equal(payload.pairing, remotePairingId);
          assert.ok(Number(payload.exp) - Number(payload.iat) <= 300);
          assert.ok(payload.cnf?.jkt);
        }
        const storage = await storageSnapshot(page);
        assertStorageSecretFree(storage, [...secretsToCheck, localCode, remoteCode]);

        // Proxy reload restores through the Cloud session cookie.
        await page.reload({ waitUntil: "domcontentloaded" });
        await page.getByText(remoteAgentName, { exact: false }).first().waitFor({ timeout: 30_000 });
      });

      await t.test("disconnect revokes both sides for direct and proxy links and clears browser memory", async () => {
        await page.goto(`${webBase}/settings/connections/${directHostId}`, { waitUntil: "domcontentloaded" });
        await page.getByRole("button", { name: "Disconnect", exact: true }).first().click();
        const directDialog = page.getByRole("dialog");
        await directDialog.waitFor({ timeout: 5000 });
        await directDialog.getByRole("button", { name: "Disconnect", exact: true }).click();
        await page.waitForURL(`${webBase}/settings/connections`, { timeout: 20_000 });
        const directPairings = await agentPairings(localBaseUrl, "local-admin-key");
        const revokedDirect = directPairings.find((pairing) => pairing.id === directPairingId);
        assert.equal(revokedDirect?.status, "revoked", "Direct disconnect must revoke the Agent Server pairing");

        await page.goto(`${webBase}/settings/connections/${proxyHostId}`, { waitUntil: "domcontentloaded" });
        await page.getByRole("button", { name: "Disconnect", exact: true }).first().click();
        const proxyDialog = page.getByRole("dialog");
        await proxyDialog.waitFor({ timeout: 5000 });
        await proxyDialog.getByRole("button", { name: "Disconnect", exact: true }).click();
        await page.waitForURL(`${webBase}/settings/connections`, { timeout: 20_000 });
        const remotePairings = await agentPairings(`http://127.0.0.1:${remoteAgentPort}`, "remote-admin-key");
        const revokedRemote = remotePairings.find((pairing) => pairing.id === remotePairingId);
        assert.equal(revokedRemote?.status, "revoked", "Proxy disconnect must revoke the remote Agent Server pairing");
        const revokeCalls = remoteProxyLog.filter((call) => call.url === "/v1/pairing/revoke");
        assert.ok(revokeCalls.length > 0);
        const revokePayload = JSON.parse(
          Buffer.from((revokeCalls.at(-1).authorization ?? "").slice("DPoP ".length).split(".")[1], "base64url").toString("utf8"),
        );
        assert.equal(revokePayload.type, "nexus-pairing-revoke");
        assert.equal(revokePayload.pairing, remotePairingId);
        const storage = await storageSnapshot(page);
        assertStorageSecretFree(storage, [...secretsToCheck, localCode, remoteCode, directPairingId, remotePairingId]);
        const remainingHosts = (await (await page.request.get(`${webBase}/api/v1/workspaces/${workspaceId}/hosts`)).json()).hosts;
        assert.equal(remainingHosts.length, 0, "Disconnected links should be removed from Cloud");
        assert.deepEqual(pageErrors, [], `Unexpected browser errors: ${pageErrors.join(" | ")}`);
      });
    } finally {
      if (browser) await browser.close().catch(() => undefined);
      await stopAllProcesses();
      if (httpsProxy) await new Promise((resolve) => httpsProxy.close(() => resolve()));
      if (oidcServer) await new Promise((resolve) => oidcServer.close(() => resolve()));
      await dropDatabases();
      if (!keepArtifacts) {
        rmSync(workDir, { recursive: true, force: true });
      } else {
        console.log(`Pairing E2E artifacts kept at ${workDir}`);
      }
    }
  });
}
