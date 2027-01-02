import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { chromium } from "playwright";

const webRoot = fileURLToPath(new URL("../../", import.meta.url));
const viteBin = join(webRoot, "node_modules/vite/bin/vite.js");
const skip = Boolean(process.env.PLAYWRIGHT_SKIP_CHROMIUM);

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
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

async function waitForServer(url, child) {
  const deadline = Date.now() + 30_000;
  let exited = false;
  let stderr = "";
  child.once("exit", () => {
    exited = true;
  });
  child.stderr?.on("data", (chunk) => {
    stderr += String(chunk).slice(-2000);
  });
  while (Date.now() < deadline) {
    if (exited) throw new Error(`Vite exited early: ${stderr}`);
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // still starting
    }
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
  throw new Error(`Vite did not become ready at ${url}: ${stderr}`);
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
  const hover = await locator.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      hoverBackgroundColor: style.backgroundColor,
      hoverColor: style.color,
      hoverDecoration: style.textDecorationLine,
    };
  });
  return { ...rest, ...hover };
}

function createBillingApi(fixtureOrigin) {
  const now = () => new Date().toISOString();
  const state = {
    plan: { key: "kasitek-starter", name: "Starter", version: 1 },
    paid: true,
    access: "active",
    creditTopupsFeature: true,
    subscription: null,
    balance: 1_000_000n,
    expiring: 1_000_000n,
    purchased: 0n,
    invoices: [],
    ledger: [
      {
        id: "crl_1",
        type: "grant",
        amount: "1000000",
        balanceAfter: "1000000",
        reference: "starter:kasitek:acct_billing",
        createdAt: "2026-12-01T10:00:00.000Z",
      },
    ],
    grants: [{ id: "grt_1", source: "PROMOTION", amount: 1_000_000, remainingAmount: 1_000_000 }],
    checkouts: new Map(),
    sequence: 0,
    organizationRequired: false,
    organizationLinked: false,
    organizationRequests: [],
  };
  const credits = () => ({
    balance: state.balance.toString(),
    reserved: "0",
    available: state.balance.toString(),
    currency: "USD",
    expiringAvailable: state.expiring.toString(),
    purchasedAvailable: state.purchased.toString(),
    totalAvailable: state.balance.toString(),
  });
  const organizationState = () => {
    if (!state.organizationRequired) {
      return {
        mode: "standalone",
        link: null,
        organizations: [],
        canSelect: false,
      };
    }
    const organizations = [
      {
        id: "org_a",
        name: "Acme",
        membershipRole: "OWNER",
        billingOwner: true,
      },
    ];
    if (state.organizationLinked) {
      return {
        mode: "core",
        link: {
          organizationId: "org_a",
          organizationName: "Acme",
          linkedAt: now(),
        },
        organizations,
        canSelect: false,
      };
    }
    return {
      mode: "core",
      link: null,
      organizations,
      canSelect: true,
    };
  };
  const overview = () => ({
    configured: true,
    linked: !(state.organizationRequired && !state.organizationLinked),
    ...(state.organizationRequired && !state.organizationLinked
      ? { organization: null, organizationLinkRequired: true }
      : state.organizationRequired && state.organizationLinked
        ? { organization: { id: "org_a", name: "Acme" }, organizationLinkRequired: false }
        : { organization: null, organizationLinkRequired: false }),
    accountId: state.organizationRequired && !state.organizationLinked ? null : "acct_billing",
    tenantId: "ws_e2e",
    access: state.access,
    revision: "1",
    plan: state.plan,
    subscription: state.subscription,
    features: {
      "agents.feature.manage": true,
      "agents.feature.web_search": state.paid,
      ...(state.creditTopupsFeature === "missing"
        ? {}
        : {
            "platform.feature.credit_topups":
              state.creditTopupsFeature === "malformed"
                ? "true"
                : state.creditTopupsFeature,
          }),
    },
    limits: {
      "limit.agent_count": state.paid ? 3 : 1,
      "limit.web_search_monthly": state.paid ? 500 : 0,
    },
    meters: {
      web_search: { used: "2", limit: state.paid ? "250" : "0" },
      agent_ai_cost: { used: "1200", limit: null },
      agent_web_search_cost: { used: "5750", limit: null },
    },
    credits: credits(),
    usage: {
      creditsUsed: "6950",
      breakdown: [
        { meterKey: "agent_ai_cost", creditsUsed: "1200", operations: "4" },
        { meterKey: "agent_web_search_cost", creditsUsed: "5750", operations: "2" },
      ],
    },
    plans: [],
    creditPacks: [
      {
        key: "kasitek-credits-10usd",
        product: "kasitek",
        name: "$10 AI credits",
        description: "Top up $10 of managed AI and web-search credits.",
        currency: "ZAR",
        amountMinor: "24900",
        taxInclusive: false,
        taxRateBps: 0,
        grossAmountMinor: "24900",
        creditsMicroUsd: "10000000",
        expiresInDays: null,
        displayOrder: 10,
        active: true,
      },
    ],
    invoices: state.invoices,
    grants: state.grants,
    ledger: state.ledger,
  });
  const server = createServer(async (req, res) => {
    const origin = req.headers.origin ?? "*";
    res.setHeader("access-control-allow-origin", origin);
    res.setHeader("access-control-allow-credentials", "true");
    res.setHeader("access-control-allow-headers", "content-type,x-cloud-device-id");
    res.setHeader("access-control-allow-methods", "GET,POST,PUT,DELETE,OPTIONS");
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const chunks = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString("utf8");
    let body = {};
    if (raw.trim()) {
      try {
        body = JSON.parse(raw);
      } catch {
        body = {};
      }
    }
    const json = (status, value) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(value));
    };
    if (req.method === "POST" && url.pathname === "/__fixture/billing-state") {
      if (body.mode === "paid" || body.mode === "grace") {
        state.plan = { key: "kasitek-starter", name: "Starter", version: 1 };
        state.paid = true;
        state.access = body.mode === "grace" ? "grace" : "active";
        state.creditTopupsFeature = true;
      } else if (body.mode === "free-false" || body.mode === "free-missing") {
        state.plan = { key: "kasitek-free", name: "Free", version: 1 };
        state.paid = false;
        state.access = "active";
        state.creditTopupsFeature = body.mode === "free-missing" ? "missing" : false;
      }
      return json(200, { ok: true });
    }
    if (req.method === "POST" && url.pathname === "/__fixture/organization-required") {
      state.organizationRequired = true;
      state.organizationLinked = false;
      state.organizationRequests = [];
      return json(200, { ok: true });
    }
    if (req.method === "POST" && url.pathname === "/__fixture/organization-reset") {
      state.organizationRequired = false;
      state.organizationLinked = false;
      state.organizationRequests = [];
      return json(200, { ok: true });
    }
    if (req.method === "GET" && url.pathname === "/__fixture/organization-state") {
      return json(200, {
        linked: state.organizationLinked,
        requests: state.organizationRequests,
      });
    }
    if (url.pathname.startsWith("/pay/")) {
      const reference = decodeURIComponent(url.pathname.slice("/pay/".length));
      state.checkouts.set(reference, {
        ...(state.checkouts.get(reference) ?? {}),
        paid: true,
      });
      res.writeHead(302, {
        location: `${fixtureOrigin}/tests/fixtures/billing/index.html?reference=${encodeURIComponent(reference)}`,
      });
      res.end();
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/v1/session") {
      return json(200, {
        account: {
          id: "acct_1",
          email: "owner@example.com",
          displayName: "Owner",
          createdAt: "2026-01-01T00:00:00.000Z",
        },
        workspaces: [
          {
            id: "ws_e2e",
            name: "My workspace",
            slug: "my-workspace",
            role: "owner",
            createdAt: "2026-01-01T00:00:00.000Z",
          },
        ],
      });
    }
    if (req.method === "GET" && url.pathname === "/api/v1/workspaces/ws_e2e/billing/overview") {
      return json(200, { billing: overview() });
    }
    if (req.method === "GET" && url.pathname === "/api/v1/workspaces/ws_e2e/organization") {
      return json(200, organizationState());
    }
    if (req.method === "POST" && url.pathname === "/api/v1/workspaces/ws_e2e/organization") {
      state.organizationRequests.push(body);
      if (!state.organizationRequired) {
        return json(409, {
          error: { code: "ORGANIZATION_LINKING_UNAVAILABLE", message: "Organization linking is not configured" },
        });
      }
      if (body.organizationId !== "org_a") {
        return json(403, {
          error: { code: "ORGANIZATION_FORBIDDEN", message: "Organization access denied" },
        });
      }
      state.organizationLinked = true;
      return json(200, organizationState());
    }
    if (req.method === "GET" && url.pathname === "/api/v1/workspaces/ws_e2e/usage") {
      return json(200, {
        usage: {
          periodStart: "2026-12-01T00:00:00.000Z",
          periodEnd: "2027-01-01T00:00:00.000Z",
          metrics: [],
        },
      });
    }
    if (req.method === "GET" && url.pathname === "/api/v1/workspaces/ws_e2e/hosts") {
      return json(200, { hosts: [] });
    }
    if (req.method === "GET" && url.pathname === "/api/v1/workspaces/ws_e2e/connections/selection") {
      return json(200, { hostId: null, deviceId: "device-e2e" });
    }
    if (req.method === "GET" && url.pathname === "/api/v1/workspaces/ws_e2e/deployments") {
      return json(200, { deployments: [] });
    }
    if (req.method === "GET" && url.pathname === "/api/v1/workspaces/ws_e2e/entitlements") {
      return json(200, {
        entitlements: {
          configured: true,
          planKey: state.plan.key,
          planName: state.plan.name,
          features: state.paid ? ["agents.feature.web_search"] : [],
        },
      });
    }
    if (req.method === "POST" && url.pathname === "/api/v1/workspaces/ws_e2e/billing/checkout/credit-pack") {
      const reference = `ks_pack_${++state.sequence}`;
      state.checkouts.set(reference, { kind: "credit_pack", packKey: body.packKey, paid: false });
      return json(200, {
        checkout: {
          reference,
          authorizationUrl: `http://${req.headers.host}/pay/${reference}`,
          packKey: body.packKey,
          reused: false,
        },
      });
    }
    if (req.method === "POST" && /\/billing\/checkout\/[^/]+\/verify$/.test(url.pathname)) {
      const reference = decodeURIComponent(
        url.pathname.split("/billing/checkout/")[1].replace(/\/verify$/, ""),
      );
      const checkout = state.checkouts.get(reference);
      if (!checkout) return json(404, { error: { code: "NOT_FOUND", message: "Checkout not found" } });
      if (checkout.kind === "credit_pack") {
        state.purchased += 10_000_000n;
        state.balance += 10_000_000n;
        const invoice = {
          id: "inv_pack",
          invoiceNumber: "KS-2026-000002",
          status: "paid",
          currency: "ZAR",
          subtotalMinor: "24900",
          taxMinor: "0",
          totalMinor: "24900",
          taxRateBps: 0,
          taxInclusive: false,
          periodStart: null,
          periodEnd: null,
          issuedAt: now(),
          paidAt: now(),
          lines: [
            {
              id: "inl_pack",
              description: "$10 AI credits — AI credit top-up",
              quantity: 1,
              unitAmountMinor: "24900",
              amountMinor: "24900",
              product: "kasitek",
              planKey: "kasitek-credits-10usd",
            },
          ],
        };
        state.invoices.unshift(invoice);
        state.ledger.unshift({
          id: "crl_2",
          type: "grant",
          amount: "10000000",
          balanceAfter: state.balance.toString(),
          reference,
          createdAt: now(),
        });
        return json(200, {
          verification: {
            reference,
            status: "completed",
            subscriptionId: null,
            invoiceId: invoice.id,
            kind: "credit_pack",
            creditPackKey: "kasitek-credits-10usd",
            creditsGrantedMicroUsd: "10000000",
          },
        });
      }
      return json(200, {
        verification: {
          reference,
          status: "completed",
          subscriptionId: null,
          invoiceId: state.invoices[0]?.id ?? null,
          kind: checkout.kind,
        },
      });
    }
    if (req.method === "GET" && url.pathname === "/api/v1/workspaces/ws_e2e/billing/ledger") {
      return json(200, { credits: credits(), grants: state.grants, ledger: state.ledger });
    }
    if (req.method === "GET" && url.pathname === "/api/v1/workspaces/ws_e2e/billing/invoices") {
      return json(200, { invoices: state.invoices });
    }
    return json(404, { error: { code: "NOT_FOUND", message: "Not found" } });
  });
  return server;
}

if (skip) {
  test("billing & usage browser flow", { skip: "PLAYWRIGHT_SKIP_CHROMIUM is set" }, () => {});
} else {
  describe("billing & usage browser flow", () => {
    let apiServer;
    let viteProcess;
    let browser;
    let fixtureOrigin = "";
    let apiBaseUrl = "";

    before(async () => {
      const vitePort = await freePort();
      const apiPort = await freePort();
      fixtureOrigin = `http://127.0.0.1:${vitePort}`;
      apiServer = createBillingApi(fixtureOrigin);
      await new Promise((resolve) => apiServer.listen(apiPort, "127.0.0.1", resolve));
      apiBaseUrl = `http://127.0.0.1:${apiPort}`;
      viteProcess = spawn(
        process.execPath,
        [viteBin, "--host", "127.0.0.1", "--port", String(vitePort), "--strictPort", "--logLevel", "error"],
        {
          cwd: webRoot,
          stdio: ["ignore", "ignore", "pipe"],
          env: { ...process.env, VITE_CLOUD_API_BASE: `http://127.0.0.1:${apiPort}` },
        },
      );
      await waitForServer(`${fixtureOrigin}/tests/fixtures/billing/index.html`, viteProcess);
      browser = await chromium.launch({ headless: true });
    });

    after(async () => {
      await browser?.close();
      viteProcess?.kill();
      if (apiServer) await new Promise((resolve) => apiServer.close(resolve));
    });

    test("loads wallet, links to Console plan management, buys credits and views pre-VAT invoices on desktop and mobile", async () => {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      const pageErrors = [];
      page.on("pageerror", (error) => pageErrors.push(error.message));
      try {
        await page.goto(`${fixtureOrigin}/tests/fixtures/billing/index.html`, {
          waitUntil: "networkidle",
        });
        await page.getByRole("heading", { name: "Billing & usage" }).waitFor();
        await page.getByText("$1.00", { exact: true }).first().waitFor();
        await page.getByText("Starter", { exact: true }).first().waitFor();
        const managePlan = page.getByRole("link", { name: "Manage plan →" });
        await managePlan.waitFor();
        const standaloneManageHref = new URL((await managePlan.getAttribute("href")) ?? "");
        assert.equal(standaloneManageHref.hash, "#subscriptions");
        assert.equal(standaloneManageHref.searchParams.get("org"), null);
        assert.equal(
          standaloneManageHref.searchParams.get("return"),
          `${fixtureOrigin}/tests/fixtures/billing/index.html`,
        );
        assert.equal(await page.getByRole("button", { name: "Upgrade", exact: true }).count(), 0);
        assert.equal(await page.getByRole("button", { name: "Cancel plan", exact: true }).count(), 0);

        await page.getByRole("button", { name: "Buy credits", exact: true }).click();
        const buyDialog = page.getByRole("dialog");
        await buyDialog.getByText("$10 AI credits", { exact: true }).waitFor();
        await buyDialog.getByText("R249.00", { exact: true }).waitFor();
        assert.equal(await buyDialog.getByText(/VAT/).count(), 0);
        await buyDialog.getByRole("button", { name: "Buy", exact: true }).click();

        await page.getByText("Payment confirmed. Credits added.", { exact: true }).waitFor();
        await page.getByText("$11.00 available", { exact: true }).waitFor();
        await page.getByText("$10.00", { exact: true }).first().waitFor();
        await page.getByText("Credit added", { exact: true }).first().waitFor();
        await page.getByText("+$10.00", { exact: true }).first().waitFor();

        // Invoice detail dialog hides VAT row when taxRateBps is 0.
        await page.getByRole("button", { name: /KS-2026-000002/ }).click();
        const invoiceDialog = page.getByRole("dialog");
        assert.equal(await invoiceDialog.getByText(/VAT/).count(), 0);
        await invoiceDialog.getByText("$10 AI credits — AI credit top-up", { exact: true }).waitFor();
        await invoiceDialog.getByRole("button", { name: "Close", exact: true }).last().click();
        await invoiceDialog.waitFor({ state: "detached" });

        // Tablet and mobile layouts stay within the viewport.
        for (const viewport of [
          { width: 820, height: 1100 },
          { width: 390, height: 844 },
        ]) {
          await page.setViewportSize(viewport);
          await page.waitForTimeout(100);
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth,
          );
          assert.ok(overflow <= 1, `horizontal overflow ${overflow}px at ${viewport.width}px`);
          assert.equal(await page.getByRole("button", { name: "Buy credits", exact: true }).isVisible(), true);
        }

        // Free without the entitlement denies purchase and links to Console plan management.
        await page.setViewportSize({ width: 1280, height: 900 });
        for (const mode of ["free-false", "free-missing"]) {
          await fetch(`${apiBaseUrl}/__fixture/billing-state`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ mode }),
          });
          await page.goto(`${fixtureOrigin}/tests/fixtures/billing/index.html`, {
            waitUntil: "networkidle",
          });
          await page.getByText("Free", { exact: true }).first().waitFor();
          assert.equal(
            await page.getByRole("button", { name: "Buy credits", exact: true }).count(),
            0,
          );
          const upgradePlan = page.getByRole("link", { name: "Upgrade plan →" });
          await upgradePlan.waitFor();
          const upgradeHref = new URL((await upgradePlan.getAttribute("href")) ?? "");
          assert.equal(upgradeHref.hash, "#subscriptions");
          assert.equal(upgradeHref.searchParams.get("org"), null);
          assert.equal(
            upgradeHref.searchParams.get("return"),
            `${fixtureOrigin}/tests/fixtures/billing/index.html`,
          );
          assert.equal(await page.getByRole("button", { name: "Buy", exact: true }).count(), 0);
        }
        assert.deepEqual(pageErrors, []);
      } finally {
        await fetch(`${apiBaseUrl}/__fixture/billing-state`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ mode: "paid" }),
        }).catch(() => undefined);
        await page.close();
      }
    });

    test("links the verified organization before billing activation on usage", async () => {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      const pageErrors = [];
      page.on("pageerror", (error) => pageErrors.push(error.message));
      try {
        await fetch(`${apiBaseUrl}/__fixture/organization-required`, { method: "POST" });
        await page.goto(`${fixtureOrigin}/tests/fixtures/billing/index.html?route=%2Fusage`, {
          waitUntil: "networkidle",
        });
        await page.getByRole("heading", { name: "Billing & usage" }).waitFor();
        await page.getByRole("heading", { name: "Organization", exact: true }).waitFor();
        const select = page.getByRole("combobox", { name: "Organization" });
        await select.click();
        await page.getByRole("option", { name: "Acme", exact: true }).click();
        await page.getByRole("button", { name: "Link organization", exact: true }).click();
        await page.getByText("Organization linked.", { exact: true }).waitFor();
        await page.getByText("Acme", { exact: true }).waitFor();
        await page.getByText("$1.00", { exact: true }).first().waitFor();
        assert.equal(
          await page.getByRole("button", { name: "Link organization", exact: true }).count(),
          0,
        );
        const linkedManageHref = new URL(
          (await page.getByRole("link", { name: "Manage plan →" }).getAttribute("href")) ?? "",
        );
        assert.equal(linkedManageHref.hash, "#subscriptions");
        assert.equal(linkedManageHref.searchParams.get("org"), "org_a");
        assert.equal(
          linkedManageHref.searchParams.get("return"),
          `${fixtureOrigin}/tests/fixtures/billing/index.html`,
        );
        const fixtureState = await (
          await fetch(`${apiBaseUrl}/__fixture/organization-state`)
        ).json();
        assert.equal(fixtureState.linked, true);
        assert.deepEqual(fixtureState.requests, [{ organizationId: "org_a" }]);
        assert.deepEqual(pageErrors, []);
      } finally {
        await fetch(`${apiBaseUrl}/__fixture/organization-reset`, { method: "POST" }).catch(() => undefined);
        await page.close();
      }
    });

    test("dark theme keeps Servers link buttons and Deployments buttons canonical in header and empty state", async () => {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      const pageErrors = [];
      page.on("pageerror", (error) => pageErrors.push(error.message));
      const fixtureUrl = (route) =>
        `${fixtureOrigin}/tests/fixtures/billing/index.html?route=${encodeURIComponent(route)}&theme=dark`;
      try {
        await page.goto(fixtureUrl("/settings/connections"), { waitUntil: "networkidle" });
        await page.getByRole("heading", { name: "Servers", exact: true }).waitFor({ timeout: 15_000 });
        await page.getByText("No connections yet", { exact: true }).waitFor({ timeout: 15_000 });
        assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "dark");

        const serverLinks = page.getByRole("link", { name: "Connect Agent Server", exact: true });
        await serverLinks.first().waitFor({ timeout: 10_000 });
        assert.equal(await serverLinks.count(), 2, "Servers exposes header and empty-state link buttons");
        const serversHeader = await readActionStyles(serverLinks.nth(0));
        const serversEmpty = await readActionStyles(serverLinks.nth(1));

        await page.goto(fixtureUrl("/deployments"), { waitUntil: "networkidle" });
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
          assert.equal(
            link.hoverBackgroundColor,
            button.hoverBackgroundColor,
            `Servers ${surface} link button hover background should match the native Deployments button`,
          );
          assert.equal(
            link.hoverColor,
            button.hoverColor,
            `Servers ${surface} link button hover text color should match the native Deployments button`,
          );
          assert.notEqual(
            link.hoverBackgroundColor,
            link.backgroundColor,
            `Servers ${surface} link button background should change on hover`,
          );
          assert.notEqual(
            button.hoverBackgroundColor,
            button.backgroundColor,
            `Deployments ${surface} native button background should change on hover`,
          );
        }
        assert.deepEqual(pageErrors, []);
      } finally {
        await page.close();
      }
    });

    test("production NexusDesignFoundation migrates legacy theme, persists appearance and isolates public login", async () => {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      const pageErrors = [];
      page.on("pageerror", (error) => pageErrors.push(error.message));
      const fixtureUrl = (route) =>
        `${fixtureOrigin}/tests/fixtures/billing/index.html?route=${encodeURIComponent(route)}`;
      try {
        // 1. Legacy migration from kasitek-cloud:theme -> kasitek-nexus-theme.
        await page.goto(fixtureUrl("/settings"), { waitUntil: "domcontentloaded" });
        await page.evaluate(() => {
          window.localStorage.clear();
          window.localStorage.setItem("kasitek-cloud:theme", "dark");
        });
        await page.goto(fixtureUrl("/settings"), { waitUntil: "networkidle" });
        await page.getByRole("heading", { name: "Settings", exact: true }).waitFor({ timeout: 15_000 });
        assert.deepEqual(
          await page.evaluate(() => ({
            legacy: window.localStorage.getItem("kasitek-cloud:theme"),
            migrated: window.localStorage.getItem("kasitek-nexus-theme"),
            surface: document.documentElement.dataset.surface,
            theme: document.documentElement.dataset.theme,
            rootMode: document.querySelector(".kt-design")?.getAttribute("data-mode"),
          })),
          {
            legacy: null,
            migrated: "dark",
            surface: "console",
            theme: "dark",
            rootMode: "dark",
          },
        );

        // 2. Appearance persistence across reload.
        await page.getByRole("tab", { name: "Appearance", exact: true }).click();
        await page.getByRole("button", { name: "Increase interface size", exact: true }).waitFor({ timeout: 5_000 });
        assert.equal(
          await page.getByRole("tab", { name: "Appearance", exact: true }).getAttribute("aria-selected"),
          "true",
        );
        await page.getByRole("button", { name: "Increase interface size", exact: true }).click();
        assert.equal(
          await page.evaluate(() => window.localStorage.getItem("kasitek-nexus-ui-size")),
          "15",
        );
        const uiAfterClick = await page.evaluate(() => {
          const root = document.querySelector(".kt-design");
          return root ? getComputedStyle(root).getPropertyValue("--kt-ui").trim() : "";
        });
        await page.goto(fixtureUrl("/settings?section=appearance"), { waitUntil: "networkidle" });
        await page.reload({ waitUntil: "networkidle" });
        await page.getByRole("heading", { name: "Settings", exact: true }).waitFor({ timeout: 15_000 });
        assert.equal(
          await page.getByRole("tab", { name: "Appearance", exact: true }).getAttribute("aria-selected"),
          "true",
        );
        await page.locator('[data-slot="appearance-settings"]').waitFor({ timeout: 15_000 });
        const persisted = await page.evaluate(() => {
          const root = document.querySelector(".kt-design");
          const outputs = Array.from(document.querySelectorAll('[data-slot="appearance-settings"] output')).map(
            (el) => el.textContent?.trim(),
          );
          return {
            uiSize: window.localStorage.getItem("kasitek-nexus-ui-size"),
            ktUi: root ? getComputedStyle(root).getPropertyValue("--kt-ui").trim() : "",
            outputs,
          };
        });
        assert.equal(persisted.uiSize, "15");
        assert.equal(persisted.ktUi, uiAfterClick);
        assert.ok(persisted.outputs.includes("15 px"), `Expected persisted 15 px output, got ${persisted.outputs}`);

        // 3. Public-route isolation keeps login light while preserving dark console storage.
        await page.goto(fixtureUrl("/login"), { waitUntil: "networkidle" });
        await page.getByRole("heading", { name: "Welcome to Nexus.", exact: true }).waitFor({ timeout: 15_000 });
        const loginState = await page.evaluate(() => {
          const root = document.querySelector(".kt-design.nexus-public-surface");
          return {
            surface: document.documentElement.dataset.surface,
            theme: document.documentElement.dataset.theme,
            background: root ? getComputedStyle(root).backgroundColor : null,
            storedTheme: window.localStorage.getItem("kasitek-nexus-theme"),
          };
        });
        assert.deepEqual(loginState, {
          surface: "public",
          theme: "light",
          background: "rgb(248, 247, 242)",
          storedTheme: "dark",
        });

        assert.deepEqual(pageErrors, []);
      } finally {
        await page.close();
      }
    });
  });
}
