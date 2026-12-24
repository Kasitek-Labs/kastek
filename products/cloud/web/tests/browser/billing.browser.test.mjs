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

function createBillingApi(fixtureOrigin) {
  const now = () => new Date().toISOString();
  const state = {
    plan: { key: "agents-free", name: "Free", version: 1 },
    paid: false,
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
        reference: "starter:agents:acct_billing",
        createdAt: "2026-12-01T10:00:00.000Z",
      },
    ],
    grants: [{ id: "grt_1", source: "PROMOTION", amount: 1_000_000, remainingAmount: 1_000_000 }],
    checkouts: new Map(),
    sequence: 0,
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
  const overview = () => ({
    configured: true,
    linked: true,
    accountId: "acct_billing",
    tenantId: "ws_e2e",
    access: "active",
    revision: "1",
    plan: state.plan,
    subscription: state.subscription,
    features: {
      "agents.feature.manage": true,
      "agents.feature.web_search": state.paid,
    },
    limits: {
      "limit.agent_count": state.paid ? 3 : 1,
      "limit.web_search_monthly": state.paid ? 500 : 0,
    },
    meters: {
      web_search: { used: "2", limit: state.paid ? "500" : "0" },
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
    plans: [
      {
        key: "agents-starter",
        name: "Starter",
        description: "Three agents, web search and monthly AI credits.",
        product: "agents",
        version: 1,
        versionId: "plv_starter",
        status: "active",
        interval: "monthly",
        currency: "ZAR",
        amountMinor: "35000",
        taxInclusive: true,
        taxRateBps: 1500,
        grossAmountMinor: "35000",
        creditsPerPeriod: "10000000",
        checkoutReady: true,
        effectiveFrom: "2026-01-01T00:00:00.000Z",
        effectiveTo: null,
        notes: null,
        entitlements: [],
      },
    ],
    creditPacks: [
      {
        key: "agents-credits-10usd",
        product: "agents",
        name: "$10 AI credits",
        description: "Top up $10 of managed AI and web-search credits.",
        currency: "ZAR",
        amountMinor: "19900",
        taxInclusive: true,
        taxRateBps: 1500,
        grossAmountMinor: "19900",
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
    if (req.method === "GET" && url.pathname === "/api/v1/workspaces/ws_e2e/usage") {
      return json(200, {
        usage: {
          periodStart: "2026-12-01T00:00:00.000Z",
          periodEnd: "2027-01-01T00:00:00.000Z",
          metrics: [],
        },
      });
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
    if (req.method === "POST" && url.pathname === "/api/v1/workspaces/ws_e2e/billing/checkout/subscription") {
      const reference = `ks_sub_${++state.sequence}`;
      state.checkouts.set(reference, { kind: "subscription", planKey: body.planKey, paid: false });
      return json(200, {
        checkout: {
          reference,
          authorizationUrl: `http://${req.headers.host}/pay/${reference}`,
          planKey: body.planKey,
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
          subtotalMinor: "17304",
          taxMinor: "2596",
          totalMinor: "19900",
          taxRateBps: 1500,
          taxInclusive: true,
          periodStart: null,
          periodEnd: null,
          issuedAt: now(),
          paidAt: now(),
          lines: [
            {
              id: "inl_pack",
              description: "$10 AI credits — AI credit top-up",
              quantity: 1,
              unitAmountMinor: "17304",
              amountMinor: "17304",
              product: "agents",
              planKey: "agents-credits-10usd",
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
            creditPackKey: "agents-credits-10usd",
            creditsGrantedMicroUsd: "10000000",
          },
        });
      }
      if (checkout.kind === "subscription" && !checkout.completed) {
        checkout.completed = true;
        state.paid = true;
        state.plan = { key: "agents-starter", name: "Starter", version: 1 };
        const end = new Date(Date.now() + 30 * 86_400_000).toISOString();
        state.subscription = {
          id: "sub_1",
          product: "agents",
          planKey: "agents-starter",
          planName: "Starter",
          planVersion: 1,
          status: "active",
          currentPeriodStart: now(),
          currentPeriodEnd: end,
          trialEndsAt: null,
          graceEndsAt: null,
          cancelAtPeriodEnd: false,
          provider: "paystack",
        };
        state.expiring += 10_000_000n;
        state.balance += 10_000_000n;
        const invoice = {
          id: "inv_sub",
          invoiceNumber: "KS-2026-000001",
          status: "paid",
          currency: "ZAR",
          subtotalMinor: "30435",
          taxMinor: "4565",
          totalMinor: "35000",
          taxRateBps: 1500,
          taxInclusive: true,
          periodStart: now(),
          periodEnd: end,
          issuedAt: now(),
          paidAt: now(),
          lines: [
            {
              id: "inl_sub",
              description: "Starter — one billing period",
              quantity: 1,
              unitAmountMinor: "30435",
              amountMinor: "30435",
              product: "agents",
              planKey: "agents-starter",
            },
          ],
        };
        state.invoices.unshift(invoice);
        state.ledger.unshift({
          id: "crl_3",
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
            subscriptionId: "sub_1",
            invoiceId: invoice.id,
            kind: "subscription",
          },
        });
      }
      return json(200, {
        verification: {
          reference,
          status: "completed",
          subscriptionId: checkout.kind === "subscription" ? "sub_1" : null,
          invoiceId: state.invoices[0]?.id ?? null,
          kind: checkout.kind,
        },
      });
    }
    if (req.method === "POST" && url.pathname === "/api/v1/workspaces/ws_e2e/billing/subscription/cancel") {
      if (state.subscription) state.subscription.cancelAtPeriodEnd = true;
      return json(200, { canceled: true, cancelAtPeriodEnd: true });
    }
    if (req.method === "POST" && url.pathname === "/api/v1/workspaces/ws_e2e/billing/subscription/reactivate") {
      if (state.subscription) state.subscription.cancelAtPeriodEnd = false;
      return json(200, { reactivated: true });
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

    before(async () => {
      const vitePort = await freePort();
      const apiPort = await freePort();
      fixtureOrigin = `http://127.0.0.1:${vitePort}`;
      apiServer = createBillingApi(fixtureOrigin);
      await new Promise((resolve) => apiServer.listen(apiPort, "127.0.0.1", resolve));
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

    test("loads wallet, buys credits, upgrades, views invoices and cancels on desktop and mobile", async () => {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      const pageErrors = [];
      page.on("pageerror", (error) => pageErrors.push(error.message));
      try {
        await page.goto(`${fixtureOrigin}/tests/fixtures/billing/index.html`, {
          waitUntil: "networkidle",
        });
        await page.getByRole("heading", { name: "Billing & usage" }).waitFor();
        await page.getByText("$1.00", { exact: true }).first().waitFor();
        await page.getByText("Free", { exact: true }).first().waitFor();
        await page.getByRole("button", { name: "Upgrade", exact: true }).waitFor();
        await page.getByRole("button", { name: "Buy credits", exact: true }).click();
        const buyDialog = page.locator("dialog[open]");
        await buyDialog.getByText("$10 AI credits", { exact: true }).waitFor();
        await buyDialog.getByText("R199.00 incl. VAT", { exact: true }).waitFor();
        await buyDialog.getByRole("button", { name: "Buy", exact: true }).click();

        await page.getByText("Payment confirmed. Credits added.", { exact: true }).waitFor();
        await page.getByText("$11.00 available", { exact: true }).waitFor();
        await page.getByText("$10.00", { exact: true }).first().waitFor();
        await page.getByText("Credit added", { exact: true }).first().waitFor();
        await page.getByText("+$10.00", { exact: true }).first().waitFor();

        await page.getByRole("button", { name: "Upgrade", exact: true }).click();
        await page.getByText("Payment confirmed. Subscription active.", { exact: true }).waitFor();
        await page.getByRole("heading", { name: "Starter", exact: true }).waitFor();
        await page.getByText("Paid catalog", { exact: true }).waitFor();
        await page.getByText("Included", { exact: true }).waitFor();
        await page.getByRole("button", { name: "Cancel plan", exact: true }).waitFor();
        await page.getByText("$21.00 available", { exact: true }).waitFor();

        // Invoice detail dialog.
        await page.getByRole("button", { name: /KS-2026-000002/ }).click();
        const invoiceDialog = page.locator("dialog[open]");
        await invoiceDialog.getByText("VAT (15%)", { exact: true }).waitFor();
        await invoiceDialog.getByText("$10 AI credits — AI credit top-up", { exact: true }).waitFor();
        await invoiceDialog.getByRole("button", { name: "Close", exact: true }).last().click();

        // Custom cancel confirmation and reactivation.
        await page.getByRole("button", { name: "Cancel plan", exact: true }).click();
        const cancelDialog = page.locator("dialog[open]");
        await cancelDialog.getByText("Cancel plan?", { exact: true }).waitFor();
        await cancelDialog.getByRole("button", { name: "Keep plan", exact: true }).click();
        await page.getByRole("button", { name: "Cancel plan", exact: true }).click();
        await page.locator("dialog[open]").getByRole("button", { name: "Cancel plan", exact: true }).click();
        await page.getByText("Subscription cancels at period end.", { exact: true }).waitFor();
        await page.getByText("Cancels at period end", { exact: true }).waitFor();
        await page.getByRole("button", { name: "Reactivate", exact: true }).click();
        await page.getByText("Subscription reactivated.", { exact: true }).waitFor();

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
        assert.deepEqual(pageErrors, []);
      } finally {
        await page.close();
      }
    });
  });
}
