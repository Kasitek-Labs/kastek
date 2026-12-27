import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { chromium } from "playwright";

const baseUrl = process.env.CLOUD_E2E_BASE_URL?.replace(/\/+$/, "");
const ignoreHTTPSErrors = process.env.CLOUD_E2E_IGNORE_HTTPS !== "0";
const localServerUrl = (process.env.CLOUD_E2E_LOCAL_URL ?? "http://127.0.0.1:4301").replace(/\/+$/, "");
const localServerKey = process.env.CLOUD_E2E_LOCAL_KEY ?? "local-key";
const remoteServerUrl = (process.env.CLOUD_E2E_REMOTE_URL ?? "http://127.0.0.1:4302").replace(/\/+$/, "");
const remoteServerKey = process.env.CLOUD_E2E_REMOTE_KEY ?? "remote-key";
const preferredAgentName = process.env.CLOUD_E2E_AGENT_NAME ?? "";
const screenshotDir = process.env.CLOUD_E2E_SCREENSHOTS ?? "";
if (screenshotDir) mkdirSync(screenshotDir, { recursive: true });

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function fetchServerJson(serverUrl, key, path) {
  const response = await fetch(`${serverUrl}${path}`, {
    headers: { authorization: `Bearer ${key}`, accept: "application/json" },
  });
  assert.ok(response.ok, `GET ${serverUrl}${path} returned HTTP ${response.status}`);
  return response.json();
}

async function screenshot(page, name) {
  if (!screenshotDir) return;
  await page.screenshot({ path: join(screenshotDir, `${name}.png`), fullPage: true });
}

/**
 * Completes the shared KasiTek Ory sign-in flow through the Hydra/Kratos login
 * form using the supplied test identity. Hosted and local Nexus require Ory;
 * there is no development identity fallback.
 */
async function completeSignIn(page) {
  const identifier = page.locator("input[name=identifier]");
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const current = new URL(page.url());
    const base = new URL(baseUrl);
    if (
      current.origin === base.origin &&
      !current.pathname.startsWith("/login") &&
      !current.pathname.startsWith("/api/auth/callback")
    ) {
      return;
    }
    if ((await identifier.count().catch(() => 0)) > 0) {
      const email = process.env.CLOUD_E2E_ORY_EMAIL;
      const password = process.env.CLOUD_E2E_ORY_PASSWORD;
      assert.ok(
        email && password,
        "CLOUD_E2E_ORY_EMAIL and CLOUD_E2E_ORY_PASSWORD are required when Ory prompts for sign-in",
      );
      await identifier.fill(email);
      await page.locator("input[name=password]").fill(password);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await page.waitForURL(
        (url) => url.origin === base.origin && !url.pathname.startsWith("/api/auth/callback"),
        { timeout: 30_000 },
      );
      return;
    }
    await page.waitForTimeout(150);
  }
  throw new Error(`Sign-in did not complete; current URL: ${page.url()}`);
}

async function resolveCloudIssuer() {
  try {
    const response = await fetch(`${baseUrl}/.well-known/nexus/configuration`);
    if (response.ok) {
      const payload = await response.json();
      if (typeof payload.issuer === "string" && payload.issuer) return payload.issuer.replace(/\/+$/, "");
    }
  } catch {
    // Fall back to the browser origin when the hosted deployment serves the Cloud API on the same origin.
  }
  return baseUrl;
}

async function createPairingCode(serverUrl, adminKey, workspaceId, cloudIssuer, serverBaseUrl = serverUrl) {
  const response = await fetch(`${serverUrl}/v1/pairing/requests`, {
    method: "POST",
    headers: { authorization: `Bearer ${adminKey}`, "content-type": "application/json" },
    body: JSON.stringify({
      cloudIssuer,
      cloudWorkspaceId: workspaceId,
      serverUrl: serverBaseUrl,
      product: "nexus",
      permissions: ["agents:read", "runs:read", "sessions:write", "sessions:read"],
    }),
  });
  const payload = await response.json().catch(() => ({}));
  assert.ok(response.ok, `Creating pairing code failed (${response.status}): ${JSON.stringify(payload)}`);
  assert.match(payload.code, /^nxp_/);
  return { code: payload.code, pairingId: payload.pairing?.id };
}

async function readActionStyles(locator) {
  await locator.waitFor({ state: "visible", timeout: 10_000 });
  await locator.page().mouse.move(0, 0);
  const rest = await locator.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      backgroundColor: style.backgroundColor,
      color: style.color,
      textDecorationLine: style.textDecorationLine,
    };
  });
  await locator.hover();
  const hoverDecoration = await locator.evaluate(
    (element) => getComputedStyle(element).textDecorationLine,
  );
  return { ...rest, hoverDecoration };
}

async function connectDirectInApp(page, { name, endpointUrl, code, expectedAgent, forbiddenAgent }) {
  await page.goto(`${baseUrl}/settings/connections/connect`, { waitUntil: "networkidle" });
  await page.waitForTimeout(300);
  await page.locator("input").nth(0).fill(name);
  await page.locator("input").nth(1).fill(endpointUrl);
  await page.locator("input[type=password]").fill(code);
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await page.waitForURL(/\/workspace\/overview/, { timeout: 30_000 });
  await page.getByText(expectedAgent, { exact: false }).first().waitFor({ timeout: 30_000 });
  if (forbiddenAgent) {
    assert.equal(await page.getByText(forbiddenAgent, { exact: false }).count(), 0);
  }
  return page.url().match(/connections\/([^/]+)\/workspace/)?.[1];
}

if (!baseUrl) {
  test("hosted Nexus browser flows", { skip: "Set CLOUD_E2E_BASE_URL to run hosted Nexus browser tests" }, () => {});
} else {
  describe("hosted Nexus browser flows", () => {
    let browser;
    let context;
    let page;
    let errors = [];
    let workspaceId = "";
    let cloudIssuer = "";
    let deviceId = "";
    let localHostId = "";
    let remoteHostId = "";
    let localAgent = null;
    let remoteAgent = null;
    const runId = Date.now().toString(36);
    const localName = `Local Nexus ${runId}`;
    const remoteName = `Remote Nexus ${runId}`;

    before(async () => {
      const [localAgents, remoteAgents] = await Promise.all([
        fetchServerJson(localServerUrl, localServerKey, "/v1/workspace/agents?limit=50"),
        fetchServerJson(remoteServerUrl, remoteServerKey, "/v1/workspace/agents?limit=50"),
      ]);
      const localList = localAgents.agents ?? [];
      localAgent =
        localList.find((agent) => preferredAgentName && agent.name === preferredAgentName) ??
        localList.find((agent) => agent.liveVersion) ??
        localList[0];
      remoteAgent = (remoteAgents.agents ?? [])[0];
      assert.ok(localAgent, "Local Agent Server must expose at least one agent");
      assert.ok(remoteAgent, "Remote Agent Server must expose at least one agent");
      assert.notEqual(localAgent.name, remoteAgent.name, "Test servers must expose distinct agent inventories");

      browser = await chromium.launch({ headless: true });
      context = await browser.newContext({
        ignoreHTTPSErrors,
        viewport: { width: 1440, height: 1000 },
      });
      page = await context.newPage();
      page.on("pageerror", (error) => errors.push(String(error)));
      page.on("console", (message) => {
        if (message.type() !== "error") return;
        const text = message.text();
        if (text.includes("Failed to load resource") || text.includes("401")) return;
        errors.push(`console: ${text.slice(0, 240)}`);
      });
    });

    after(async () => {
      if (browser) await browser.close();
      assert.deepEqual(errors, [], `Unexpected browser errors: ${errors.join(" | ")}`);
    });

    test("unauthenticated deep link redirects to login and sign-in establishes a private session", async () => {
      await page.goto(`${baseUrl}/settings/connections/connect`, { waitUntil: "networkidle" });
      await page.waitForTimeout(400);
      assert.match(page.url(), /\/login\?returnTo=%2Fsettings%2Fconnections%2Fconnect/);
      await page.getByRole("link", { name: /Continue with KasiTek Identity/ }).click();
      await completeSignIn(page);
      await page.waitForURL(`${baseUrl}/settings/connections/connect`, { timeout: 30_000 });
      await page.waitForTimeout(800);
      await screenshot(page, "browser-01-signed-in");

      const authConfigResponse = await page.request.get(`${baseUrl}/api/auth/config`);
      assert.equal(authConfigResponse.status(), 200);
      assert.equal((await authConfigResponse.json()).mode, "ory");

      const sessionResponse = await page.request.get(`${baseUrl}/api/v1/session`);
      assert.equal(sessionResponse.status(), 200);
      const session = await sessionResponse.json();
      assert.ok(session.account?.email, "Session must expose an account");
      assert.ok(session.workspaces?.length >= 1, "Session must expose a workspace");

      const spoofed = await page.request.get(`${baseUrl}/api/v1/session`, {
        headers: { "x-cloud-account-email": "spoofed@example.test" },
      });
      assert.equal(spoofed.status(), 403);
      assert.equal((await spoofed.json()).error.code, "IMPERSONATION_NOT_ALLOWED");

      const cookies = await context.cookies(baseUrl);
      const sessionCookie = cookies.find((cookie) => cookie.name === "kasitek_cloud_session");
      assert.ok(sessionCookie, "Cloud session cookie must be set");
      assert.equal(sessionCookie.httpOnly, true);
      if (baseUrl.startsWith("https://")) assert.equal(sessionCookie.secure, true);

      const storage = await page.evaluate(() => ({
        local: Object.fromEntries(Object.entries(localStorage)),
        session: Object.fromEntries(Object.entries(sessionStorage)),
      }));
      const serialized = JSON.stringify(storage);
      for (const secret of [localServerKey, remoteServerKey, "access_token", "refresh_token", "id_token", "ory_ac_"]) {
        assert.equal(serialized.includes(secret), false, `Browser storage must not contain ${secret}`);
      }
      assert.equal(
        Object.keys(storage.local).some((key) => /dev.?identity|dev.?account/i.test(key)),
        false,
        "Browser storage must not contain development identity state",
      );

      // Fresh workspace per run so repeated runs never collide on connection names.
      deviceId = await page.evaluate(() => localStorage.getItem("kasitek-cloud:device-id"));
      assert.ok(deviceId, "A non-secret device id must be generated in localStorage");
      const created = await page.request.post(`${baseUrl}/api/v1/workspaces`, {
        headers: { "x-cloud-device-id": deviceId, origin: baseUrl },
        data: { name: `Browser Test ${runId}` },
      });
      assert.ok(created.ok(), `Creating test workspace failed with HTTP ${created.status()}`);
      workspaceId = (await created.json()).workspace.id;
      cloudIssuer = await resolveCloudIssuer();
      await page.evaluate((id) => localStorage.setItem("kasitek-cloud:workspace", id), workspaceId);
      await page.reload({ waitUntil: "networkidle" });
      await page.waitForTimeout(600);
    });

    test("dark theme keeps Servers link buttons and Deployments buttons canonical in header and empty state", async () => {
      await page.goto(`${baseUrl}/settings/connections`, { waitUntil: "networkidle" });
      await page.getByRole("heading", { name: "Servers", exact: true }).waitFor({ timeout: 15_000 });
      await page.getByText("No connections yet", { exact: true }).waitFor({ timeout: 15_000 });
      if ((await page.evaluate(() => document.documentElement.dataset.theme)) !== "dark") {
        await page.locator('button[aria-label="Switch to dark theme"]').click();
        await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");
      }

      const serverLinks = page.getByRole("link", { name: "Connect Agent Server", exact: true });
      await serverLinks.first().waitFor({ timeout: 10_000 });
      assert.equal(await serverLinks.count(), 2, "Servers exposes header and empty-state link buttons");
      const serversHeader = await readActionStyles(serverLinks.nth(0));
      const serversEmpty = await readActionStyles(serverLinks.nth(1));

      await page.goto(`${baseUrl}/deployments`, { waitUntil: "networkidle" });
      await page.getByRole("heading", { name: "Deployments", exact: true }).waitFor({ timeout: 15_000 });
      await page.getByText("No deployments yet", { exact: true }).waitFor({ timeout: 15_000 });
      assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "dark");

      const deploymentButtons = page.getByRole("button", { name: "New deployment", exact: true });
      await deploymentButtons.first().waitFor({ timeout: 10_000 });
      assert.equal(await deploymentButtons.count(), 2, "Deployments exposes header and empty-state buttons");
      const deploymentsHeader = await readActionStyles(deploymentButtons.nth(0));
      const deploymentsEmpty = await readActionStyles(deploymentButtons.nth(1));

      assert.equal(serversHeader.backgroundColor, serversEmpty.backgroundColor);
      assert.equal(serversHeader.color, serversEmpty.color);
      assert.equal(deploymentsHeader.backgroundColor, deploymentsEmpty.backgroundColor);
      assert.equal(deploymentsHeader.color, deploymentsEmpty.color);

      for (const [surface, link, button] of [
        ["header", serversHeader, deploymentsHeader],
        ["empty state", serversEmpty, deploymentsEmpty],
      ]) {
        assert.equal(
          link.backgroundColor,
          button.backgroundColor,
          `Servers ${surface} link button background should match the native Deployments button`,
        );
        assert.equal(
          link.color,
          button.color,
          `Servers ${surface} link button text color should match the native Deployments button`,
        );
        assert.equal(link.textDecorationLine, "none", `Servers ${surface} link button should not be underlined`);
        assert.equal(
          link.hoverDecoration,
          "none",
          `Servers ${surface} link button should not gain underline decoration on hover`,
        );
        assert.equal(
          link.hoverDecoration,
          button.hoverDecoration,
          `Servers ${surface} link button hover decoration should match the native Deployments button`,
        );
      }
    });

    test("invalid pairing code fails cleanly and paired local and remote servers connect", async () => {
      await page.goto(`${baseUrl}/settings/connections/connect`, { waitUntil: "networkidle" });
      await page.waitForTimeout(400);
      const connectButton = page.getByRole("button", { name: "Connect", exact: true });
      await page.locator("input").nth(0).fill(localName);
      await page.locator("input").nth(1).fill(localServerUrl);
      await page.locator("input[type=password]").fill("nxp_invalid_pairing_code_0000000000");
      await connectButton.click();
      const alert = page.locator("[role=alert]");
      await alert.waitFor({ timeout: 15_000 });
      assert.match(await alert.innerText(), /Pairing code|invalid|rejected/i);

      const localPairing = await createPairingCode(localServerUrl, localServerKey, workspaceId, cloudIssuer);
      await page.locator("input[type=password]").fill(localPairing.code);
      await connectButton.click();
      await page.waitForURL(/\/workspace\/overview/, { timeout: 30_000 });
      await page.getByText(localAgent.name, { exact: false }).first().waitFor({ timeout: 30_000 });
      assert.equal(await page.getByText(remoteAgent.name, { exact: false }).count(), 0);
      localHostId = page.url().match(/connections\/([^/]+)\/workspace/)?.[1] ?? "";
      assert.ok(localHostId);
      await screenshot(page, "browser-02-local-connected");

      const remotePairing = await createPairingCode(remoteServerUrl, remoteServerKey, workspaceId, cloudIssuer);
      remoteHostId = await connectDirectInApp(page, {
        name: remoteName,
        endpointUrl: remoteServerUrl,
        code: remotePairing.code,
        expectedAgent: remoteAgent.name,
        forbiddenAgent: localAgent.name,
      });
      assert.ok(remoteHostId);
      assert.notEqual(localHostId, remoteHostId);
      await screenshot(page, "browser-03-remote-connected");
    });

    test("server switcher persists selection and reload restores the paired session without stored credentials", async () => {
      await page.locator("button.shell-server[aria-haspopup=\"true\"]").click();
      await page.waitForSelector(".shell-popover");
      await page.locator(".shell-popover").getByRole("button", { name: new RegExp(`^${escapeRegex(localName)}`) }).click();
      await page.waitForURL(new RegExp(`/settings/connections/${localHostId}/workspace`), { timeout: 10_000 });
      await page.getByText(localAgent.name, { exact: false }).first().waitFor({ timeout: 20_000 });
      assert.equal(await page.getByText(remoteAgent.name, { exact: false }).count(), 0);

      const selectionResponse = await page.request.get(
        `${baseUrl}/api/v1/workspaces/${workspaceId}/connections/selection`,
        { headers: { "x-cloud-device-id": deviceId } },
      );
      assert.equal(selectionResponse.status(), 200);
      assert.equal((await selectionResponse.json()).hostId, localHostId);

      await page.reload({ waitUntil: "networkidle" });
      await page.getByText(localAgent.name, { exact: false }).first().waitFor({ timeout: 20_000 });
      assert.equal(await page.getByText(`Reconnect to ${localName}`, { exact: false }).count(), 0);
      const storage = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }));
      assert.equal(storage.includes("kasitek-cloud:direct-credentials"), false, "Legacy credential storage must be purged");
      assert.equal(storage.includes(localServerKey), false, "Raw server keys must not be persisted in the browser");
      assert.equal(/eyJ[A-Za-z0-9_-]+\./.test(storage), false, "Access tokens must stay in memory only");
      assert.equal(await page.getByText(remoteAgent.name, { exact: false }).count(), 0);
      await screenshot(page, "browser-04-reloaded");
    });

    test("menu navigation and product switcher work from the workspace shell", async () => {
      await page.getByText("Agents", { exact: true }).first().click();
      await page.waitForURL(/\/workspace\/agents/, { timeout: 10_000 });
      await page.getByText(localAgent.name, { exact: false }).first().waitFor({ timeout: 15_000 });

      await page.getByText("Activity", { exact: true }).first().click();
      await page.waitForURL(/\/workspace\/activity/, { timeout: 10_000 });
      await page.waitForTimeout(800);

      await page.getByRole("button", { name: "KasiTek products" }).click();
      const productPanel = page.getByRole("dialog", { name: "KasiTek products" });
      await productPanel.waitFor({ timeout: 5_000 });
      const productText = await productPanel.innerText();
      for (const product of ["Nexus", "Ripple", "Vessel", "KasiTek Console"]) {
        assert.match(productText, new RegExp(product));
      }
      await page.keyboard.press("Escape");

      await page.getByText("Overview", { exact: true }).first().click();
      await page.waitForURL(/\/workspace\/overview/, { timeout: 10_000 });
    });

    test("unsaved edits can be cancelled in the discard dialog and confirmed to restore the draft", async () => {
      await page.goto(
        `${baseUrl}/settings/connections/${localHostId}/workspace/agents/${localAgent.id}/configure`,
        { waitUntil: "networkidle" },
      );
      const instructions = page.locator('textarea[aria-label="Instructions"]');
      await instructions.waitFor({ timeout: 20_000 });
      const original = await instructions.inputValue();
      const edited = `${original}\n\nBrowser test edit ${runId}`;
      await instructions.fill(edited);
      await page.getByText(/Saved to draft/).waitFor({ timeout: 15_000 });
      await page.getByRole("button", { name: "Discard draft" }).first().waitFor({ timeout: 10_000 });
      await screenshot(page, "browser-05-agent-draft-edited");

      await page.getByRole("button", { name: "Discard draft" }).first().click();
      const dialog = page.getByRole("dialog", { name: new RegExp(`Discard draft for ${escapeRegex(localAgent.name)}`) });
      await dialog.waitFor({ timeout: 5_000 });
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await dialog.waitFor({ state: "hidden", timeout: 5_000 });
      assert.equal(await instructions.inputValue(), edited, "Cancelling must keep the draft edits");

      await page.getByRole("button", { name: "Discard draft" }).first().click();
      await dialog.waitFor({ timeout: 5_000 });
      await dialog.getByRole("button", { name: "Discard draft" }).click();
      await dialog.waitFor({ state: "hidden", timeout: 10_000 });
      await page.waitForFunction(
        (expected) => document.querySelector('textarea[aria-label="Instructions"]')?.value === expected,
        original,
        { timeout: 15_000 },
      );
      await page.getByText("Draft discarded. Live is unchanged.").waitFor({ timeout: 10_000 });
    });

    test("expired or revoked direct grants surface a recovery panel and reconnect cleanly", async () => {
      await page.getByText("Overview", { exact: true }).first().click();
      await page.waitForURL(/\/workspace\/overview/, { timeout: 10_000 });
      await page.getByRole("button", { name: "Refresh overview" }).waitFor({ timeout: 15_000 });

      let rejected = false;
      await page.route(
        (url) => url.origin === new URL(localServerUrl).origin && url.pathname === "/v1/workspace/agents",
        async (route) => {
          if (!rejected && route.request().method() === "GET") {
            rejected = true;
            await route.fulfill({
              status: 401,
              contentType: "application/json",
              headers: { "access-control-allow-origin": new URL(baseUrl).origin, vary: "Origin" },
              body: JSON.stringify({ error: { code: "UNAUTHORIZED", message: "Credential expired" } }),
            });
            return;
          }
          await route.continue();
        },
      );
      await page.getByRole("button", { name: "Refresh overview" }).click();
      const alert = page.locator("[role=alert]");
      await alert.waitFor({ timeout: 15_000 });
      const alertText = await alert.innerText();
      assert.match(alertText, /Session expired or credential revoked/);
      assert.match(alertText, /session expired or was revoked/i);
      await screenshot(page, "browser-06-expired-grant");

      await page.unroute(
        (url) => url.origin === new URL(localServerUrl).origin && url.pathname === "/v1/workspace/agents",
      );
      await page.getByRole("button", { name: "Re-pair server" }).click();
      await page.waitForURL(/\/settings\/connections\/connect/, { timeout: 10_000 });
      const rePair = await createPairingCode(localServerUrl, localServerKey, workspaceId, cloudIssuer);
      await page.locator("input[type=password]").fill(rePair.code);
      await page.getByRole("button", { name: "Connect", exact: true }).click();
      await page.waitForURL(/\/workspace\/overview/, { timeout: 30_000 });
      await page.getByText(localAgent.name, { exact: false }).first().waitFor({ timeout: 30_000 });
    });

    test("disconnecting revokes the pairing on both sides, removes the link and keeps server data", async () => {
      await page.goto(`${baseUrl}/settings/connections/${localHostId}`, { waitUntil: "networkidle" });
      await page.getByRole("button", { name: "Disconnect", exact: true }).first().waitFor({ timeout: 15_000 });
      await page.getByRole("button", { name: "Disconnect", exact: true }).first().click();
      const dialog = page.getByRole("dialog", { name: new RegExp(`Disconnect ${escapeRegex(localName)}`) });
      await dialog.waitFor({ timeout: 5_000 });
      assert.match(await dialog.innerText(), /both sides|not changed/i);
      await dialog.getByRole("button", { name: "Disconnect", exact: true }).click();
      await page.waitForURL(`${baseUrl}/settings/connections`, { timeout: 15_000 });
      await page.waitForTimeout(800);
      const body = await page.locator("body").innerText();
      assert.equal(body.includes(localName), false, "Disconnected link should be removed from Cloud");
      assert.match(body, new RegExp(escapeRegex(remoteName)));
      const storage = await page.evaluate(() =>
        JSON.stringify({
          local: Object.fromEntries(Object.entries(localStorage)),
          session: Object.fromEntries(Object.entries(sessionStorage)),
        }),
      );
      assert.equal(storage.includes("kasitek-cloud:direct-credentials"), false);
      assert.equal(storage.includes(localServerKey), false, "Disconnecting must forget browser access");
      const stillThere = await fetchServerJson(
        localServerUrl,
        localServerKey,
        `/v1/workspace/agents/${localAgent.id}`,
      );
      assert.ok(stillThere?.agent?.id || stillThere?.id, "Disconnecting must not delete server data");
      const pairingsResponse = await fetch(`${localServerUrl}/v1/pairing`, {
        headers: { authorization: `Bearer ${localServerKey}` },
      });
      assert.ok(pairingsResponse.ok);
      const pairings = (await pairingsResponse.json()).pairings;
      assert.ok(pairings.some((pairing) => pairing.status === "revoked"), "Disconnect must revoke the Agent Server pairing");
      await screenshot(page, "browser-08-after-disconnect");
    });

    test("sign-out clears the session and returning sign-in restores saved connections", async () => {
      await page.getByRole("button", { name: "Sign out" }).click();
      await page.waitForURL(/\/login\?returnTo=/, { timeout: 15_000 });
      assert.equal((await page.request.get(`${baseUrl}/api/v1/session`)).status(), 401);

      await page.goto(`${baseUrl}/settings/connections`, { waitUntil: "networkidle" });
      await page.waitForTimeout(500);
      assert.match(page.url(), /\/login\?returnTo=%2Fsettings%2Fconnections/);
      assert.equal((await page.request.get(`${baseUrl}/api/v1/session`)).status(), 401);

      await page.getByRole("link", { name: /Continue with KasiTek Identity/ }).click();
      await completeSignIn(page);
      await page.waitForURL(`${baseUrl}/settings/connections`, { timeout: 30_000 });
      await page.waitForTimeout(1000);
      const body = await page.locator("body").innerText();
      assert.match(body, new RegExp(escapeRegex(remoteName)));
      const session = await (await page.request.get(`${baseUrl}/api/v1/session`)).json();
      assert.ok(session.account?.email);
      await screenshot(page, "browser-07-returning-signin");
    });
  });
}
