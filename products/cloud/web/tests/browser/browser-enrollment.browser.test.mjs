import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";
import test from "node:test";
import { chromium } from "playwright";

const webRoot = fileURLToPath(new URL("../../", import.meta.url));
const agentsDir = process.env.AGENTS_DIR ?? resolve(webRoot, "../../../../agents");
const databaseUrl =
  process.env.BROWSER_ENROLLMENT_E2E_DATABASE_URL ?? process.env.DATABASE_URL;
const skipReason = !databaseUrl
  ? "Set BROWSER_ENROLLMENT_E2E_DATABASE_URL (or DATABASE_URL) to a disposable test database"
  : process.env.PLAYWRIGHT_SKIP_CHROMIUM
    ? "PLAYWRIGHT_SKIP_CHROMIUM is set"
    : "";
const RESERVED_PORTS = new Set([3160, 4160, 4301]);

async function freePort() {
  for (;;) {
    const port = await new Promise((resolvePort, reject) => {
      const server = createServer();
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        const address = server.address();
        server.close(() => {
          if (address && typeof address === "object") resolvePort(address.port);
          else reject(new Error("No free port"));
        });
      });
    });
    if (!RESERVED_PORTS.has(port)) return port;
  }
}

function redact(text, secret) {
  return secret ? String(text).split(secret).join("[redacted]") : String(text);
}

function waitForFixture(child, getStderr) {
  return new Promise((resolveReady, reject) => {
    let stdout = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(`Fixture startup timeout: ${getStderr().slice(-4000)}`));
    }, 60_000);
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
      for (const line of stdout.split("\n")) {
        if (!line.startsWith("BROWSER_ENROLLMENT_FIXTURE_READY ")) continue;
        try {
          const info = JSON.parse(line.slice("BROWSER_ENROLLMENT_FIXTURE_READY ".length));
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolveReady(info);
          }
        } catch {
          // Wait for the complete JSON line.
        }
      }
    });
    child.once("exit", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`Fixture exited (${code}): ${getStderr().slice(-4000)}`));
    });
  });
}

async function waitForHttp(url, child, getStderr) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Vite exited: ${getStderr().slice(-3000)}`);
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // Still starting.
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 120));
  }
  throw new Error(`Vite did not become ready at ${url}: ${getStderr().slice(-3000)}`);
}

function trackRequests(context) {
  const requests = [];
  context.on("request", (request) => {
    requests.push({
      method: request.method(),
      url: request.url(),
      headers: request.headers(),
    });
  });
  return requests;
}

function assertNoSecretInRequestQueries(requests, secret) {
  for (const request of requests) {
    const url = new URL(request.url);
    assert.equal(url.pathname.includes(secret), false, "Enrollment token must not appear in a request path");
    assert.equal(url.search.includes(secret), false, "Enrollment token must not appear in URL query parameters");
  }
}

async function assertSecretAbsent(page, secret, label) {
  const snapshot = await page.evaluate(() => ({
    href: location.href,
    text: document.body?.innerText ?? "",
    html: document.documentElement?.outerHTML ?? "",
    storage: JSON.stringify({
      local: { ...localStorage },
      session: { ...sessionStorage },
    }),
    cookie: document.cookie,
  }));
  for (const [surface, value] of Object.entries(snapshot)) {
    assert.equal(
      String(value).includes(secret),
      false,
      `${label}: enrollment token must not appear in ${surface}`,
    );
  }
}

async function assertSecretAbsentFromCookies(context, secret, label) {
  const cookies = await context.cookies();
  assert.equal(
    JSON.stringify(cookies).includes(secret),
    false,
    `${label}: enrollment token must not appear in cookies`,
  );
}

function assertScrubbedPopup(popup, agentOrigin) {
  const url = new URL(popup.url());
  assert.equal(url.origin, agentOrigin);
  assert.equal(url.pathname, "/ui/nexus/connect");
  assert.equal(url.search, "", "Approval popup must not keep the handoff in the query string");
  assert.equal(url.hash, "", "Approval popup must scrub the token fragment");
}

async function browserFetchJson(page, path, options = {}) {
  return page.evaluate(
    async ({ path, method, body }) => {
      const headers = {};
      if (body !== undefined) headers["content-type"] = "application/json";
      const deviceId = window.localStorage.getItem("kasitek-cloud:device-id");
      if (deviceId) headers["x-cloud-device-id"] = deviceId;
      const response = await fetch(path, {
        method,
        headers,
        credentials: "include",
        cache: "no-store",
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      let payload = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
      return { status: response.status, body: payload };
    },
    { path, method: options.method ?? "GET", body: options.body },
  );
}

async function agentAdminJson(agentOrigin, agentAdminKey, path) {
  const response = await fetch(`${agentOrigin}${path}`, {
    headers: { authorization: `Bearer ${agentAdminKey}`, accept: "application/json" },
  });
  const body = await response.json().catch(() => null);
  assert.ok(response.ok, `Agent Server ${path} returned HTTP ${response.status}`);
  return body;
}

test(
  "Nexus Connect browser enrollment approval",
  { skip: skipReason || undefined, timeout: 180_000 },
  async (t) => {
    let databaseName = "";
    try {
      databaseName = decodeURIComponent(new URL(databaseUrl).pathname.replace(/^\/+/, ""));
    } catch {
      throw new Error("The disposable database URL is invalid");
    }
    if (
      !databaseName ||
      /kasitek_agent_server/i.test(databaseName) ||
      ["postgres", "template0", "template1"].includes(databaseName.toLowerCase())
    ) {
      throw new Error("Refusing to use a non-disposable database for browser enrollment tests");
    }

    const [webPort, cloudPort, agentPort] = [
      await freePort(),
      await freePort(),
      await freePort(),
    ];
    const webOrigin = `http://127.0.0.1:${webPort}`;
    const fixtureScript = fileURLToPath(
      new URL("./browser-enrollment-fixture.ts", import.meta.url),
    );
    const viteBin = join(webRoot, "node_modules/vite/bin/vite.js");
    const children = [];
    let browser;
    let fixtureStderr = "";
    let viteStderr = "";
    let info;

    const stopChild = async (child) => {
      if (!child || child.exitCode !== null) return;
      await new Promise((resolveStop) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          resolveStop();
        };
        child.once("exit", finish);
        child.kill("SIGTERM");
        setTimeout(() => {
          if (child.exitCode === null) child.kill("SIGKILL");
          finish();
        }, 3000).unref();
      });
    };

    try {
      const fixture = spawn(process.execPath, ["--import", "tsx", fixtureScript], {
        cwd: webRoot,
        env: {
          ...process.env,
          AGENTS_DIR: agentsDir,
          DATABASE_URL: databaseUrl,
          BROWSER_ENROLLMENT_E2E_DATABASE_URL: databaseUrl,
          BROWSER_ENROLLMENT_WEB_ORIGIN: webOrigin,
          BROWSER_ENROLLMENT_CLOUD_PORT: String(cloudPort),
          BROWSER_ENROLLMENT_AGENT_PORT: String(agentPort),
        },
        stdio: ["ignore", "pipe", "pipe"],
      });
      children.push(fixture);
      fixture.stderr.on("data", (chunk) => {
        fixtureStderr += redact(String(chunk), databaseUrl);
      });
      info = await waitForFixture(fixture, () => fixtureStderr);

      const vite = spawn(
        process.execPath,
        [
          viteBin,
          "--host",
          "127.0.0.1",
          "--port",
          String(webPort),
          "--strictPort",
          "--logLevel",
          "error",
        ],
        {
          cwd: webRoot,
          env: { ...process.env, CLOUD_API_PROXY_TARGET: info.cloudOrigin },
          stdio: ["ignore", "ignore", "pipe"],
        },
      );
      children.push(vite);
      vite.stderr.on("data", (chunk) => {
        viteStderr += String(chunk);
      });
      await waitForHttp(`${webOrigin}/settings/connections/connect`, vite, () => viteStderr);

      browser = await chromium.launch({ headless: true });

      const adminEmail = "admin@browser-enrollment.test";
      const adminPassword = "browser-enrollment-password-123";
      const approvedPermissions = ["agents:read", "sessions:read", "sessions:write"];

      async function openContext() {
        const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
        await context.addCookies([
          {
            name: "kasitek_cloud_session",
            value: info.cloudSessionCookie,
            url: webOrigin,
            httpOnly: true,
            sameSite: "Lax",
          },
        ]);
        const requests = trackRequests(context);
        const errors = [];
        context.on("page", (page) => {
          page.on("pageerror", (error) => errors.push(String(error)));
        });
        const page = await context.newPage();
        page.setDefaultTimeout(15_000);
        page.on("pageerror", (error) => errors.push(String(error)));
        return { context, page, requests, errors };
      }

      async function openConnectPage(page) {
        await page.goto(`${webOrigin}/settings/connections/connect`, {
          waitUntil: "domcontentloaded",
        });
        await page.getByRole("heading", { name: "Connect Nexus server", exact: true }).waitFor();
        await page.getByLabel("Name", { exact: true }).waitFor();
        const session = await page.request.get(`${webOrigin}/api/v1/session`, {
          headers: { "x-cloud-device-id": "browser-enrollment-device" },
        });
        assert.equal(session.status(), 200, "Cloud session fixture must be active");
        const workspaceId = (await session.json()).workspaces[0]?.id;
        assert.ok(workspaceId, "Cloud workspace must be available");
        return workspaceId;
      }

      async function clickConnectAndCapture(context, page, workspaceId, name) {
        await page.getByLabel("Name", { exact: true }).fill(name);
        await page.getByLabel("Server URL", { exact: true }).fill(info.agentOrigin);
        const enrollmentResponsePromise = page.waitForResponse((response) => {
          const url = new URL(response.url());
          return (
            response.request().method() === "POST" &&
            url.pathname === `/api/v1/workspaces/${workspaceId}/hosts/enrollments`
          );
        });
        const popupPromise = context.waitForEvent("page", { timeout: 20_000 });
        await page.getByRole("button", { name: "Connect", exact: true }).click();
        const [popup, enrollmentResponse] = await Promise.all([
          popupPromise,
          enrollmentResponsePromise,
        ]);
        assert.equal(enrollmentResponse.status(), 201, "Enrollment creation must succeed");
        const created = await enrollmentResponse.json();
        assert.match(created.token, /^nxe_/, "Cloud must return a one-time enrollment token");
        assert.ok(created.browserApproval, "Cloud must return a browser approval handoff");
        const handoff = new URL(created.browserApproval.url);
        assert.equal(handoff.origin, info.agentOrigin);
        assert.equal(handoff.pathname, "/ui/nexus/connect");
        assert.equal(handoff.search, "", "Handoff must not put credentials in the query string");
        const fragment = new URLSearchParams(handoff.hash.slice(1));
        assert.equal(fragment.get("token"), created.token);
        assert.equal(fragment.get("cloudIssuer"), info.cloudIssuer);
        return { popup, created, token: created.token };
      }

      await t.test(
        "single Connect action, first-admin approval, auto-confirm with DPoP intersection",
        async () => {
          const { context, page, requests, errors } = await openContext();
          try {
            const workspaceId = await openConnectPage(page);

            const initialBody = await page.locator("body").innerText();
            assert.equal(
              /Setup command|Generate connection command|Confirm & connect|NEXUS_ENROLL_TOKEN|docker exec|pnpm pairing enroll/i.test(
                initialBody,
              ),
              false,
              "Connect page must not default to a terminal command screen",
            );
            assert.equal(
              await page.getByRole("button", { name: "Connect", exact: true }).count(),
              1,
              "Connect form must expose exactly one Connect action",
            );

            const { popup, created, token } = await clickConnectAndCapture(
              context,
              page,
              workspaceId,
              `Browser Enrollment ${Date.now().toString(36)}`,
            );

            await popup
              .getByRole("heading", { name: "Set up administrator", exact: true })
              .waitFor();
            assertScrubbedPopup(popup, info.agentOrigin);
            await page.getByText("Waiting for approval", { exact: true }).waitFor();

            await assertSecretAbsent(popup, token, "Agent Server setup page");
            await assertSecretAbsent(page, token, "Cloud pending page");
            await assertSecretAbsentFromCookies(context, token, "Browser context");
            assertNoSecretInRequestQueries(requests, token);

            await popup.getByLabel("Name", { exact: true }).fill("Local Enrollment Admin");
            await popup.locator("form:visible").getByLabel("Email", { exact: true }).fill(adminEmail);
            await popup.locator("form:visible").getByLabel("Password", { exact: true }).fill(adminPassword);
            const registerResponsePromise = popup.waitForResponse(
              (response) =>
                response.request().method() === "POST" &&
                new URL(response.url()).pathname === "/ui/register",
            );
            await popup.getByRole("button", { name: "Create administrator", exact: true }).click();
            const registerResponse = await registerResponsePromise;
            assert.equal(registerResponse.status(), 200, "First-admin signup must succeed");
            assert.equal((await registerResponse.json()).role, "admin");
            await popup.getByRole("button", { name: "Approve", exact: true }).waitFor();
            await popup
              .getByText("Review this server connection request.", { exact: true })
              .waitFor();

            const permissionBoxes = popup.locator('input[name="permission"]');
            await permissionBoxes.first().waitFor();
            const offered = await permissionBoxes.evaluateAll((inputs) =>
              inputs.map((input) => input.value),
            );
            assert.ok(
              offered.length > approvedPermissions.length,
              "The fixture must deselect at least one requested permission",
            );
            for (const permission of approvedPermissions) {
              assert.ok(offered.includes(permission), `Server must request ${permission}`);
            }
            await permissionBoxes.evaluateAll((inputs, keep) => {
              for (const input of inputs) input.checked = keep.includes(input.value);
            }, approvedPermissions);
            const selected = await popup
              .locator('input[name="permission"]:checked')
              .evaluateAll((inputs) => inputs.map((input) => input.value));
            assert.deepEqual(
              [...selected].sort(),
              [...approvedPermissions].sort(),
              "Only the selected server permissions should be approved",
            );

            const approveResponsePromise = popup.waitForResponse(
              (response) =>
                response.request().method() === "POST" &&
                new URL(response.url()).pathname === "/ui/nexus/connect/approve",
            );
            await popup.getByRole("button", { name: "Approve", exact: true }).click();
            const approveResponse = await approveResponsePromise;
            assert.equal(approveResponse.status(), 200, "Admin approval must succeed");
            const approved = await approveResponse.json();
            assert.equal(approved.status, "awaiting_confirmation");
            assert.deepEqual(
              [...approved.approvedPermissions].sort(),
              [...approvedPermissions].sort(),
            );
            await popup.getByRole("heading", { name: "Approved", exact: true }).waitFor();
            assert.equal(new URL(popup.url()).pathname, "/ui/nexus/connect");
            assert.equal(new URL(popup.url()).hash, "");
            await assertSecretAbsent(popup, token, "Agent Server approved page");

            await page.waitForURL(
              (url) => /^\/settings\/connections\/[^/]+\/workspace\/overview$/.test(url.pathname),
              { timeout: 30_000 },
            );
            const hostId = decodeURIComponent(
              new URL(page.url()).pathname.match(
                /\/settings\/connections\/([^/]+)\/workspace\/overview/,
              )?.[1] ?? "",
            );
            assert.ok(hostId, "Connected host id must be present in the workspace URL");
            await page
              .getByText(info.seededAgentName, { exact: false })
              .first()
              .waitFor({ timeout: 30_000 });

            const hosts = await browserFetchJson(
              page,
              `/api/v1/workspaces/${workspaceId}/hosts`,
            );
            assert.equal(hosts.status, 200);
            assert.equal(hosts.body.hosts.length, 1);
            const host = hosts.body.hosts[0];
            assert.equal(host.id, hostId);
            assert.equal(host.status, "connected");
            assert.equal(host.endpointUrl, info.agentOrigin);
            assert.equal(host.routingMode, "direct");
            assert.equal(host.pairingStatus, "active");
            assert.equal(host.cloudIssuer, info.cloudIssuer);
            assert.deepEqual(
              [...host.permissionCeiling].sort(),
              [...approvedPermissions].sort(),
              "Cloud host must keep the granted intersection",
            );

            const enrollment = await browserFetchJson(
              page,
              `/api/v1/workspaces/${workspaceId}/hosts/enrollments/${created.enrollment.id}`,
            );
            assert.equal(enrollment.status, 200);
            assert.equal(enrollment.body.enrollment.status, "connected");
            assert.equal(enrollment.body.enrollment.hostId, hostId);
            assert.deepEqual(
              [...enrollment.body.enrollment.effectivePermissions].sort(),
              [...approvedPermissions].sort(),
            );

            const pairings = await agentAdminJson(
              info.agentOrigin,
              info.agentAdminKey,
              "/v1/pairing",
            );
            assert.equal(pairings.pairings.length, 1);
            const pairing = pairings.pairings[0];
            assert.equal(pairing.status, "active");
            assert.equal(pairing.enrollmentId, created.enrollment.id);
            assert.equal(pairing.cloudIssuer, info.cloudIssuer);
            assert.deepEqual(
              [...pairing.permissionCeiling].sort(),
              [...approvedPermissions].sort(),
              "Agent Server must keep the approved permission ceiling",
            );

            const createPath = `/api/v1/workspaces/${workspaceId}/hosts/enrollments`;
            assert.equal(
              requests.filter(
                (request) =>
                  request.method === "POST" && new URL(request.url).pathname === createPath,
              ).length,
              1,
              "The browser must create one enrollment from one Connect click",
            );
            const inspectRequest = requests.find(
              (request) =>
                request.method === "POST" &&
                new URL(request.url).pathname === "/ui/nexus/connect/inspect",
            );
            assert.ok(inspectRequest, "Agent Server inspection must use the authenticated endpoint");
            assert.ok(inspectRequest.headers["x-csrf-token"], "Inspection must carry the admin CSRF token");
            const approveRequest = requests.find(
              (request) =>
                request.method === "POST" &&
                new URL(request.url).pathname === "/ui/nexus/connect/approve",
            );
            assert.ok(approveRequest?.headers["x-csrf-token"], "Approval must carry the admin CSRF token");

            const confirmPath = `/api/v1/workspaces/${workspaceId}/hosts/enrollments/${created.enrollment.id}/confirm`;
            const confirmRequest = requests.find(
              (request) =>
                request.method === "POST" && new URL(request.url).pathname === confirmPath,
            );
            assert.ok(confirmRequest, "Nexus must auto-confirm after explicit server approval");
            assert.ok(confirmRequest.headers.dpop, "Cloud confirm must include a DPoP proof");
            const finalizePath = `/api/v1/workspaces/${workspaceId}/hosts/enrollments/${created.enrollment.id}/finalize`;
            const finalizeRequest = requests.find(
              (request) =>
                request.method === "POST" && new URL(request.url).pathname === finalizePath,
            );
            assert.ok(finalizeRequest, "Nexus must finalize the direct DPoP connection");
            assert.ok(finalizeRequest.headers.dpop, "Cloud finalize must include a DPoP proof");
            const activateRequest = requests.find(
              (request) =>
                request.method === "POST" &&
                request.url === `${info.agentOrigin}/v1/pairing/enroll/activate`,
            );
            assert.ok(activateRequest, "Browser must activate the direct pairing on the Agent Server");
            assert.match(activateRequest.headers.authorization ?? "", /^DPoP /);
            assert.ok(activateRequest.headers.dpop, "Agent Server activation must include a DPoP proof");

            await assertSecretAbsent(page, token, "Connected Cloud workspace");
            await assertSecretAbsentFromCookies(context, token, "Browser context");
            assertNoSecretInRequestQueries(requests, token);
            assert.deepEqual(errors, [], "Unexpected browser errors during approval");
          } finally {
            await context.close();
          }
        },
      );

      await t.test(
        "unapproved and cancelled requests never connect; sign-in denial and Cloud cancel stay unconnected",
        async () => {
          const { context, page, requests, errors } = await openContext();
          try {
            const workspaceId = await openConnectPage(page);
            const initialHosts = await browserFetchJson(
              page,
              `/api/v1/workspaces/${workspaceId}/hosts`,
            );
            assert.equal(initialHosts.status, 200);
            const initialHostCount = initialHosts.body.hosts.length;
            const initialPairings = await agentAdminJson(
              info.agentOrigin,
              info.agentAdminKey,
              "/v1/pairing",
            );
            const initialPairingCount = initialPairings.pairings.length;

            const { popup, created, token } = await clickConnectAndCapture(
              context,
              page,
              workspaceId,
              `Cancel Enrollment ${Date.now().toString(36)}`,
            );
            await popup.getByRole("heading", { name: "Sign in", exact: true }).waitFor();
            assertScrubbedPopup(popup, info.agentOrigin);
            await page.getByText("Waiting for approval", { exact: true }).waitFor();
            await assertSecretAbsent(popup, token, "Agent Server sign-in popup");
            await assertSecretAbsent(page, token, "Cloud waiting page");
            assertNoSecretInRequestQueries(requests, token);

            const unauthorized = await popup.evaluate(
              async ({ token, cloudIssuer }) => {
                const inspectResponse = await fetch("/ui/nexus/connect/inspect", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ token, cloudIssuer }),
                });
                const inspectText = await inspectResponse.text();
                const approveResponse = await fetch("/ui/nexus/connect/approve", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({
                    transactionId: "nxc_unapproved",
                    permissions: ["agents:read"],
                  }),
                });
                return {
                  inspectStatus: inspectResponse.status,
                  approveStatus: approveResponse.status,
                  inspectText,
                };
              },
              { token, cloudIssuer: info.cloudIssuer },
            );
            assert.equal(unauthorized.inspectStatus, 401, "Unauthenticated inspect must fail closed");
            assert.equal(unauthorized.approveStatus, 401, "Unauthenticated approve must fail closed");
            assert.equal(unauthorized.inspectText.includes(token), false);

            const prematureConfirm = await browserFetchJson(
              page,
              `/api/v1/workspaces/${workspaceId}/hosts/enrollments/${created.enrollment.id}/confirm`,
              { method: "POST", body: { name: "Unapproved" } },
            );
            assert.equal(
              prematureConfirm.status,
              409,
              "Cloud must refuse confirmation before explicit server approval",
            );
            assert.equal(prematureConfirm.body?.error?.code, "ENROLLMENT_NOT_CLAIMED");

            await page.waitForTimeout(2_600);
            await page.getByText("Waiting for approval", { exact: true }).waitFor();
            assert.ok(
              new URL(page.url()).searchParams.has("enrollment"),
              "Unapproved enrollment must stay on the Connect page",
            );
            const stillPending = await browserFetchJson(
              page,
              `/api/v1/workspaces/${workspaceId}/hosts/enrollments/${created.enrollment.id}`,
            );
            assert.equal(stillPending.status, 200);
            assert.equal(stillPending.body.enrollment.status, "pending");
            const hostsBeforeApproval = await browserFetchJson(
              page,
              `/api/v1/workspaces/${workspaceId}/hosts`,
            );
            assert.equal(hostsBeforeApproval.body.hosts.length, initialHostCount);

            await popup.locator("form:visible").getByLabel("Email", { exact: true }).fill(adminEmail);
            await popup.locator("form:visible").getByLabel("Password", { exact: true }).fill(adminPassword);
            const loginResponsePromise = popup.waitForResponse(
              (response) =>
                response.request().method() === "POST" &&
                new URL(response.url()).pathname === "/ui/login",
            );
            await popup.getByRole("button", { name: "Sign in", exact: true }).click();
            const loginResponse = await loginResponsePromise;
            assert.equal(loginResponse.status(), 200, "Normal server admin sign-in must succeed");
            await popup.getByRole("button", { name: "Approve", exact: true }).waitFor();

            const denyResponsePromise = popup.waitForResponse(
              (response) =>
                response.request().method() === "POST" &&
                new URL(response.url()).pathname === "/ui/nexus/connect/deny",
            );
            await popup.getByRole("button", { name: "Deny", exact: true }).click();
            const denyResponse = await denyResponsePromise;
            assert.equal(denyResponse.status(), 200, "Server denial must succeed");
            await popup.getByRole("heading", { name: "Denied", exact: true }).waitFor();
            await assertSecretAbsent(popup, token, "Agent Server denied page");

            const hostsAfterDeny = await browserFetchJson(
              page,
              `/api/v1/workspaces/${workspaceId}/hosts`,
            );
            assert.equal(hostsAfterDeny.body.hosts.length, initialHostCount);
            const enrollmentAfterDeny = await browserFetchJson(
              page,
              `/api/v1/workspaces/${workspaceId}/hosts/enrollments/${created.enrollment.id}`,
            );
            assert.equal(enrollmentAfterDeny.body.enrollment.status, "pending");

            await page.getByRole("button", { name: "Cancel", exact: true }).click();
            await page.getByText("This connection was cancelled.", { exact: true }).waitFor();

            const cancelled = await browserFetchJson(
              page,
              `/api/v1/workspaces/${workspaceId}/hosts/enrollments/${created.enrollment.id}`,
            );
            assert.equal(cancelled.status, 200);
            assert.equal(cancelled.body.enrollment.status, "cancelled");
            const hostsAfterCancel = await browserFetchJson(
              page,
              `/api/v1/workspaces/${workspaceId}/hosts`,
            );
            assert.equal(hostsAfterCancel.body.hosts.length, initialHostCount);
            const pairingsAfterCancel = await agentAdminJson(
              info.agentOrigin,
              info.agentAdminKey,
              "/v1/pairing",
            );
            assert.equal(pairingsAfterCancel.pairings.length, initialPairingCount);

            await assertSecretAbsent(page, token, "Cloud cancelled page");
            await assertSecretAbsentFromCookies(context, token, "Browser context");
            assertNoSecretInRequestQueries(requests, token);
            assert.deepEqual(errors, [], "Unexpected browser errors during cancellation");
          } finally {
            await context.close();
          }
        },
      );
    } catch (error) {
      if (fixtureStderr) console.error("Enrollment fixture stderr:", fixtureStderr.slice(-4000));
      if (viteStderr) console.error("Enrollment Vite stderr:", viteStderr.slice(-2000));
      throw error;
    } finally {
      if (browser) await browser.close().catch(() => undefined);
      for (const child of children.reverse()) await stopChild(child);
    }
  },
);
