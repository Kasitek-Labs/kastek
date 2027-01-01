#!/usr/bin/env node
/**
 * Real local-stack verification for the verified Vessel partner Console billing bridge.
 *
 * Uses genuine Ory identity (browser signup + captured Mailpit verification),
 * real Console and Vessel OIDC sessions, real Growth Core -> Agency internal
 * issuer/subject context, real Agency API, real Billing API and PostgreSQL, and
 * the real Console UI. A fresh PROBE partner org is created through the normal
 * partner OIDC flow; its paid plan is assigned with the normal Billing Admin API
 * so no payment-provider HTTP call or direct SQL financial change is used.
 *
 * Output contains statuses and identifiers only: never tokens, cookies, passwords,
 * service secrets or raw provider payloads.
 */
import http from "node:http";
import https from "node:https";
import { createRequire } from "node:module";
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const requireConsole = createRequire(resolve(root, "apps/console/package.json"));
const { chromium } = requireConsole("playwright");
const { createAdminAuthority } = await import(
  new URL("../../../packages/server-support/src/admin-authority.ts", import.meta.url).href
);

const oryUiUrl = (process.env.ORY_UI_URL ?? "https://localhost:4456").replace(/\/+$/, "");
const kratosAdminUrl = (process.env.KRATOS_ADMIN_URL ?? "http://127.0.0.1:4434").replace(/\/+$/, "");
const hydraPublicUrl = (process.env.HYDRA_PUBLIC_URL ?? "http://localhost:4444").replace(/\/+$/, "");
const coreUrl = (process.env.CORE_URL ?? "http://127.0.0.1:4000").replace(/\/+$/, "");
const consoleUrl = (process.env.CONSOLE_URL ?? "http://127.0.0.1:5180").replace(/\/+$/, "");
const vesselUrl = (process.env.VESSEL_URL ?? "http://localhost:3010").replace(/\/+$/, "");
const agencyUrl = (process.env.AGENCY_URL ?? "http://127.0.0.1:8090").replace(/\/+$/, "");
const billingUrl = (process.env.BILLING_URL ?? process.env.BILLING_SERVICE_URL ?? "http://127.0.0.1:4510").replace(/\/+$/, "");
const mailpitUrl = (process.env.MAILPIT_URL ?? "http://127.0.0.1:8025").replace(/\/+$/, "");
const runtimeDir = resolve(root, ".runtime/subscription-sandbox");
const fixtureEmail = process.env.SANDBOX_FIXTURE_PARTNER_EMAIL ?? "partner@kasitek.test";
const fixturePassword =
  process.env.SANDBOX_FIXTURE_PASSWORD ?? "Sandbox-fixture-password-12345";
const adminSecret = process.env.KASITEK_ADMIN_SERVICE_SECRET ?? "";
const serviceToken = process.env.CORE_AGENCY_SERVICE_TOKEN ?? "";

const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
const probeEmail = `probe-vessel-partner-${suffix}@kasitek.test`;
const probePassword = "Sandbox-vessel-partner-probe-password-12345";
const probeName = `PROBE Vessel Partner ${suffix}`;
const probeClientEmail = `probe-vessel-client-${suffix}@kasitek.test`;
const probeClientPassword = "Sandbox-vessel-client-probe-password-12345";
const sleep = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function localStatus(url) {
  return new Promise((resolvePromise, reject) => {
    const parsed = new URL(url);
    const client = parsed.protocol === "https:" ? https : http;
    const request = client.get(
      url,
      parsed.protocol === "https:" ? { rejectUnauthorized: false } : {},
      (response) => {
        response.resume();
        resolvePromise(response.statusCode ?? 0);
      },
    );
    request.setTimeout(3000, () => request.destroy(new Error(`timeout: ${url}`)));
    request.on("error", reject);
  });
}

function readEnvFile(path) {
  if (!readEnvFile.exists(path)) return {};
  const values = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)=(".*"|.*)$/.exec(line);
    if (!match) continue;
    let value = match[2];
    if (value.startsWith('"') && value.endsWith('"')) {
      try {
        value = JSON.parse(value);
      } catch {
        value = value.slice(1, -1);
      }
    }
    values[match[1]] = value;
  }
  return values;
}
readEnvFile.exists = (path) => {
  try {
    readFileSync(path);
    return true;
  } catch {
    return false;
  }
};

function runtimeEvidence() {
  const sandboxEnv = readEnvFile(resolve(runtimeDir, "env"));
  const coreEnv = readEnvFile(resolve(runtimeDir, "core.env"));
  const agencyEnv = readEnvFile(resolve(runtimeDir, "agency.env"));
  const vesselEnv = readEnvFile(resolve(runtimeDir, "vessel.env"));
  const mode = (name) => (statSync(resolve(runtimeDir, name)).mode & 0o777).toString(8);
  return {
    modes: {
      env: mode("env"),
      coreEnv: mode("core.env"),
      agencyEnv: mode("agency.env"),
      vesselEnv: mode("vessel.env"),
    },
    coreAgencyApiUrl: coreEnv.AGENCY_API_URL ?? null,
    coreAgencyTokenMatches: Boolean(
      coreEnv.CORE_AGENCY_SERVICE_TOKEN &&
        coreEnv.CORE_AGENCY_SERVICE_TOKEN === sandboxEnv.CORE_AGENCY_SERVICE_TOKEN,
    ),
    agencyServiceTokenMatches: Boolean(
      agencyEnv.CORE_AGENCY_SERVICE_TOKEN &&
        agencyEnv.CORE_AGENCY_SERVICE_TOKEN === sandboxEnv.CORE_AGENCY_SERVICE_TOKEN,
    ),
    agencyBillingConfigured: Boolean(
      agencyEnv.BILLING_SERVICE_URL &&
        agencyEnv.BILLING_SERVICE_SECRET &&
        agencyEnv.BILLING_SNAPSHOT_SECRET,
    ),
    vesselConsoleUrl: vesselEnv.VITE_CONSOLE_URL ?? null,
  };
}

async function capturedMail(recipient, previousCount) {
  for (let attempt = 0; attempt < 80; attempt++) {
    let list;
    try {
      const response = await fetch(`${mailpitUrl}/api/v1/messages?limit=200`);
      if (!response.ok) throw new Error(`Mailpit HTTP ${response.status}`);
      list = await response.json();
    } catch {
      await sleep(250);
      continue;
    }
    const matches = (list.messages ?? []).filter((message) =>
      JSON.stringify(message.To ?? []).toLowerCase().includes(recipient.toLowerCase()),
    );
    if (matches.length > previousCount) {
      const message = matches[0];
      const fullResponse = await fetch(`${mailpitUrl}/api/v1/message/${message.ID}`);
      assert(fullResponse.ok, "Could not read captured message");
      const full = await fullResponse.json();
      return {
        id: message.ID,
        count: matches.length,
        subject: full.Subject ?? "",
        text: full.Text ?? "",
      };
    }
    await sleep(250);
  }
  throw new Error(`No captured mail for probe recipient after ${recipient}`);
}

async function coreRequest(path, token, { method = "GET", orgId, body } = {}) {
  const response = await fetch(`${coreUrl}${path}`, {
    method,
    headers: {
      accept: "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(orgId ? { "x-kasitek-org-id": orgId } : {}),
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const payload = await response.json().catch(() => null);
  return { status: response.status, payload };
}

async function agencyRequest(path, { method = "GET", headers = {}, body } = {}) {
  const response = await fetch(`${agencyUrl}${path}`, {
    method,
    headers: {
      accept: "application/json",
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let payload = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = text;
  }
  return { status: response.status, payload, headers: response.headers };
}

async function billingAdmin(method, path, body) {
  const raw = body === undefined ? "" : JSON.stringify(body);
  const token = createAdminAuthority({
    secret: adminSecret,
    audience: "billing",
    method,
    path,
    body: raw,
    actor: { id: "probe-vessel-partner-verification", role: "owner" },
  });
  const response = await fetch(`${billingUrl}${path}`, {
    method,
    headers: {
      accept: "application/json",
      "x-kasitek-admin-authority": token,
      ...(raw ? { "content-type": "application/json" } : {}),
    },
    body: raw || undefined,
  });
  const text = await response.text();
  let payload = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = text;
  }
  return { status: response.status, payload };
}

async function signInOnOryUi(page, email, password) {
  await page.locator('input[name="identifier"]').waitFor({ timeout: 20000 });
  await page.locator('input[name="identifier"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

async function signInToConsole(browser, email, password) {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 1280, height: 900 },
    acceptDownloads: true,
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto(`${consoleUrl}/`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Sign in" }).click({ timeout: 20000 });
  await page.waitForURL(/\/login(?:\?|$)/, { timeout: 20000 });
  await page.getByRole("heading", { name: "Sign in" }).waitFor({ timeout: 10000 });
  const sessionResponsePromise = page.waitForResponse(
    (response) =>
      response.url().includes("/api/auth/console/session") &&
      response.request().method() === "POST",
    { timeout: 30000 },
  );
  await signInOnOryUi(page, email, password);
  const sessionResponse = await sessionResponsePromise;
  const sessionPayload = await sessionResponse.json();
  assert(
    sessionResponse.status() === 200,
    `Console session exchange failed with HTTP ${sessionResponse.status()}`,
  );
  assert(typeof sessionPayload.token === "string" && sessionPayload.token, "Session token missing");
  return { context, page, errors, token: sessionPayload.token };
}

const browser = await chromium.launch({ headless: true });
const checks = {
  labels: {
    identity: "genuine Ory verified identity via browser signup + Mailpit verification and real Console/Vessel OIDC sessions",
    billingPlan: "fixture paid plan assigned through normal Billing Admin API; no provider HTTP payment and no direct SQL balance writes",
    invoiceDocuments:
      "live partner has no provider-paid invoice; invoice PDF/credit note browser proof comes from the shared isolated fake-Paystack financial fixture",
  },
  endpoints: {
    oryUi: oryUiUrl,
    hydra: hydraPublicUrl,
    core: coreUrl,
    consoleUrl,
    vesselUrl,
    agencyUrl,
    billingUrl,
    mailpit: mailpitUrl,
  },
};
let completed = false;
let vesselContext;
let consoleSession;
let fixtureConsoleSession;
try {
  assert(adminSecret, "KASITEK_ADMIN_SERVICE_SECRET is required in the sandbox env");
  assert(serviceToken, "CORE_AGENCY_SERVICE_TOKEN is required in the sandbox env");
  const health = {
    kratosUi: await localStatus(`${oryUiUrl}/config.json`),
    hydra: await localStatus(`${hydraPublicUrl}/.well-known/openid-configuration`),
    core: await localStatus(`${coreUrl}/api/auth/me`),
    console: await localStatus(`${consoleUrl}/`),
    vessel: await localStatus(`${vesselUrl}/`),
    agency: await localStatus(`${agencyUrl}/health`),
    billing: await localStatus(`${billingUrl}/health/ready`),
    mailpit: await localStatus(`${mailpitUrl}/api/v1/info`),
  };
  checks.health = health;
  assert(health.kratosUi === 200, "Ory auth UI is not ready");
  assert(health.hydra === 200, "Hydra discovery is not ready");
  assert(health.core === 401, "Growth Core is not ready");
  assert(health.console === 200, "Console is not ready");
  assert(health.vessel === 200, "Vessel is not ready");
  assert(health.agency === 200, "Agency API is not ready");
  assert(health.billing === 200, "Billing API is not ready");
  assert(health.mailpit === 200, "Mailpit is not ready");

  checks.runtime = runtimeEvidence();
  assert(Object.values(checks.runtime.modes).every((mode) => mode === "600"), "Sandbox runtime files must be mode 0600");
  assert(checks.runtime.coreAgencyTokenMatches, "Core and sandbox CORE_AGENCY_SERVICE_TOKEN do not match");
  assert(checks.runtime.agencyServiceTokenMatches, "Agency and sandbox CORE_AGENCY_SERVICE_TOKEN do not match");
  assert(checks.runtime.coreAgencyApiUrl === agencyUrl, "Core AGENCY_API_URL does not point at the sandbox Agency API");
  assert(checks.runtime.agencyBillingConfigured, "Agency billing service config is incomplete");
  assert(checks.runtime.vesselConsoleUrl === consoleUrl, "Vessel VITE_CONSOLE_URL does not point at the sandbox Console");

  // 1. Genuine Ory signup + captured Mailpit verification.
  {
    const signupContext = await browser.newContext({
      ignoreHTTPSErrors: true,
      viewport: { width: 1280, height: 900 },
    });
    const page = await signupContext.newPage();
    try {
      await page.goto(`${oryUiUrl}/registration`, { waitUntil: "networkidle" });
      await page.getByRole("heading", { name: "Create account" }).waitFor();
      await page.locator('input[name="traits.email"]').fill(probeEmail);
      await page.locator('input[name="traits.name"]').fill(probeName);
      await page.locator('input[name="password"]').fill(probePassword);
      await page.getByRole("button", { name: "Create account" }).click();
      await page.getByRole("heading", { name: "Check your email" }).waitFor({ timeout: 15000 });
      const registrationMail = await capturedMail(probeEmail, 0);
      assert(/\b\d{6}\b/.test(registrationMail.text), "Registration mail did not contain a verification code");
      const beforeVerification = registrationMail.count;
      await page.goto(`${oryUiUrl}/verification`, { waitUntil: "networkidle" });
      await page.getByRole("heading", { name: "Verify email" }).waitFor();
      await page.locator('input[name="email"]').fill(probeEmail);
      await page.getByRole("button", { name: "Send code" }).click();
      await page.getByRole("heading", { name: "Enter code" }).waitFor({ timeout: 10000 });
      const verificationMail = await capturedMail(probeEmail, beforeVerification);
      const code = /\b(\d{6})\b/.exec(verificationMail.text)?.[1];
      assert(code, "Verification mail did not contain a 6-digit code");
      await page.locator('input[name="code"]').fill(code);
      await page.getByRole("button", { name: "Verify" }).click();
      await page.getByRole("heading", { name: "Email verified" }).waitFor({ timeout: 10000 });
      checks.identity = {
        realOrySignup: true,
        capturedVerificationMail: true,
        emailVerified: true,
      };
    } finally {
      await signupContext.close().catch(() => {});
    }
  }

  const identityLookup = await fetch(
    `${kratosAdminUrl}/admin/identities?credentials_identifier=${encodeURIComponent(probeEmail)}`,
    { headers: { accept: "application/json" } },
  );
  assert(identityLookup.ok, "Could not read the probe Ory identity");
  const identityList = await identityLookup.json();
  const probeOrySubject = Array.isArray(identityList) ? identityList[0]?.id : identityList?.id;
  assert(typeof probeOrySubject === "string" && probeOrySubject, "Probe Ory subject missing");

  // 2. Real Vessel partner OIDC login creates the verified Agency partner row/session.
  vesselContext = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 1280, height: 900 },
    acceptDownloads: true,
  });
  const vesselPage = await vesselContext.newPage();
  const vesselErrors = [];
  vesselPage.on("pageerror", (error) => vesselErrors.push(String(error)));
  await vesselPage.goto(`${vesselUrl}/agency/login?audience=partner`, { waitUntil: "networkidle" });
  await vesselPage.getByRole("heading", { name: "Welcome back." }).waitFor({ timeout: 15000 });
  await vesselPage.getByRole("button", { name: "Continue with email or passkey" }).click();
  await signInOnOryUi(vesselPage, probeEmail, probePassword);
  await vesselPage.waitForURL((url) => url.origin === new URL(vesselUrl).origin, { timeout: 30000 });
  let partnerMe = null;
  for (let attempt = 0; attempt < 60; attempt++) {
    const response = await vesselContext.request.get(`${vesselUrl}/api/tenant/api/partner/auth/me`);
    if (response.status() === 200) {
      partnerMe = await response.json();
      break;
    }
    await sleep(250);
  }
  assert(partnerMe?.partner?.id, "Vessel partner session was not established");
  const partnerId = String(partnerMe.partner.id);
  const partnerContextId = `agency_partner:${partnerId}`;
  assert(/^[A-Za-z0-9_-]{1,120}$/.test(partnerId), "Partner id is invalid");
  assert(partnerMe.partner.email === probeEmail, "Partner session email mismatch");
  checks.vesselPartner = {
    partnerOidcLogin: true,
    freshPartnerSession: true,
    partnerId,
    partnerContextId,
    displayName: partnerMe.partner.display_name ?? null,
  };

  // 3. Create two client workspaces through Vessel's normal partner API.
  async function createBusiness(name) {
    const idempotencyKey = `probe-vessel-business-${suffix}-${name.length}-${Math.random().toString(16).slice(2, 8)}`;
    const response = await vesselContext.request.post(
      `${vesselUrl}/api/tenant/api/partner/businesses`,
      {
        headers: {
          origin: vesselUrl,
          "idempotency-key": idempotencyKey,
          "content-type": "application/json",
          accept: "application/json",
        },
        data: { name, reportingTimezone: "UTC", primaryColor: "#0f766e" },
      },
    );
    const payload = await response.json().catch(() => null);
    assert(
      response.status() === 201 || response.status() === 200,
      `Business creation failed HTTP ${response.status()}`,
    );
    assert(payload?.business?.slug, "Created business slug missing");
    return payload.business;
  }
  const businessOne = await createBusiness(`PROBE Vessel Client One ${suffix}`);
  const businessTwo = await createBusiness(`PROBE Vessel Client Two ${suffix}`);
  checks.vesselPartner.businesses = [
    { slug: businessOne.slug, created: true },
    { slug: businessTwo.slug, created: true },
  ];
  assert(businessOne.slug !== businessTwo.slug, "Client workspace slugs must be distinct");

  // Vessel sidebar link uses VITE_CONSOLE_URL with canonical partner context and safe return.
  await vesselPage.goto(`${vesselUrl}/app/businesses`, { waitUntil: "networkidle" });
  const billingLink = vesselPage.getByRole("link", { name: "Billing" });
  await billingLink.waitFor({ timeout: 20000 });
  const billingHref = await billingLink.getAttribute("href");
  assert(billingHref, "Vessel partner Billing link missing");
  const billingLinkUrl = new URL(billingHref);
  const expectedReturn = `${vesselUrl}/agency/overview`;
  assert(billingLinkUrl.origin === new URL(consoleUrl).origin, `Vessel Billing link console origin mismatch: ${billingLinkUrl.origin}`);
  assert(billingLinkUrl.searchParams.get("org") === partnerContextId, "Vessel Billing link partner context mismatch");
  assert(billingLinkUrl.searchParams.get("return") === expectedReturn, "Vessel Billing link return destination mismatch");
  assert(billingLinkUrl.hash === "#subscriptions", "Vessel Billing link destination hash mismatch");
  checks.vesselPartner.billingLink = {
    href: billingHref,
    consoleOrigin: billingLinkUrl.origin,
    preservesPartnerContext: true,
    returnDestination: expectedReturn,
    safeNavigation: true,
  };

  // 4. Real Console OIDC login for the same verified Ory identity.
  consoleSession = await signInToConsole(browser, probeEmail, probePassword);
  const { page: consolePage, context: consoleContext, token: probeToken } = consoleSession;
  await consolePage
    .getByRole("heading", { level: 1, name: "Products & access" })
    .waitFor({ timeout: 20000 });
  const partnerDisplayName = (partnerMe.partner.display_name ?? "").trim() || probeEmail;
  assert(
    (await consolePage.locator("#org").innerText()).includes(partnerDisplayName),
    "Console did not show the probe partner name",
  );
  await consolePage.locator("#org").click();
  const orgPopup = consolePage.locator('#popup[aria-label="Organisation"]');
  await orgPopup.waitFor({ timeout: 10000 });
  const orgPopupText = await orgPopup.innerText();
  assert(orgPopupText.includes(partnerDisplayName), "Console organisation chooser did not show the partner name");
  assert(orgPopupText.includes("Vessel partner"), "Console organisation chooser did not label the Vessel partner context");
  assert(
    (await orgPopup.getByRole("menuitem", { name: /Manage organisation/ }).count()) === 0,
    "Partner context unexpectedly exposed Manage organisation",
  );
  await consolePage.keyboard.press("Escape");
  const consoleNav = consolePage.getByRole("navigation", { name: "Console" });
  for (const hidden of ["General", "Members"]) {
    assert(
      (await consoleNav.getByRole("button", { name: hidden, exact: true }).count()) === 0,
      `Partner context unexpectedly exposed Core-only ${hidden} navigation`,
    );
  }
  for (const visible of ["Products & access", "Subscriptions", "Usage", "Invoices"]) {
    assert(
      (await consoleNav.getByRole("button", { name: visible, exact: true }).count()) > 0,
      `Partner context missing ${visible} navigation`,
    );
  }
  checks.console = {
    oidcSessionExchangeStatus: 200,
    partnerContextShown: true,
    partnerLabelShown: true,
    coreOnlyNavigationHidden: true,
    manageOrganisationHidden: true,
    visibleNavigation: ["Products & access", "Subscriptions", "Usage", "Invoices"],
  };

  // 5. Core session -> Agency verified issuer/subject partner context.
  const orgs = await coreRequest("/api/orgs", probeToken);
  assert(orgs.status === 200, `Core /api/orgs HTTP ${orgs.status}`);
  const partnerOrg = (orgs.payload?.orgs ?? []).find((org) => org.id === partnerContextId);
  assert(partnerOrg, "Core /api/orgs did not list the verified partner context");
  assert(partnerOrg.kind === "agency_partner", "Core org kind was not agency_partner");
  assert(partnerOrg.role === "OWNER", "Agency partner context role was not OWNER");
  assert((orgs.payload?.orgs ?? []).length === 1, "Probe partner should only see its verified partner context");
  checks.console.coreContext = {
    orgId: partnerOrg.id,
    kind: partnerOrg.kind,
    role: partnerOrg.role,
    onlyVerifiedPartnerContext: true,
  };

  // 6. Read partner billing through Core -> Agency -> Billing and assign the fixture paid plan.
  const initialSummary = await coreRequest("/api/billing/console-summary", probeToken, {
    orgId: partnerContextId,
  });
  assert(initialSummary.status === 200, `Partner console-summary HTTP ${initialSummary.status}`);
  const accountId = String(initialSummary.payload?.accountId ?? "");
  assert(accountId, "Partner billing account id missing");
  const adminPath = `/admin/accounts/${encodeURIComponent(accountId)}/subscriptions/assign`;
  const planAssignment = await billingAdmin("POST", adminPath, {
    planKey: "kasitek-pro",
    reason: "PROBE Vessel partner billing fixture (no provider payment)",
  });
  assert(planAssignment.status === 200, `Billing Admin plan assignment HTTP ${planAssignment.status}`);
  checks.billing = {
    accountId,
    initialPlanKey: initialSummary.payload?.products?.[0]?.planKey ?? null,
    planAssignment: {
      via: "normal Billing Admin API",
      planKey: "kasitek-pro",
      status: planAssignment.status,
      providerPayment: false,
      directSqlBalanceWrites: false,
    },
  };

  const routeStatuses = {};
  for (const path of [
    "/api/billing/console-summary",
    "/api/billing/plans",
    "/api/billing/credits",
    "/api/billing/credit-packs",
    "/api/billing/spend-caps",
    "/api/billing/activations",
    "/api/billing/usage?range=30d",
  ]) {
    const response = await coreRequest(path, probeToken, { orgId: partnerContextId });
    routeStatuses[path] = response.status;
    assert(response.status === 200, `Partner ${path} returned HTTP ${response.status}`);
  }
  const summary = await coreRequest("/api/billing/console-summary", probeToken, {
    orgId: partnerContextId,
  });
  const summaryProduct = (summary.payload?.products ?? []).find((item) => item.planKey === "kasitek-pro");
  assert(summaryProduct, "Partner console summary did not show the assigned paid plan");
  assert(Array.isArray(summary.payload?.invoices), "Partner console summary invoices list missing");
  assert(summary.payload.orgId === partnerContextId, "Partner console summary orgId mismatch");
  assert(summary.payload.accountId === accountId, "Partner console summary accountId changed");

  const credits = await coreRequest("/api/billing/credits", probeToken, {
    orgId: partnerContextId,
  });
  assert(credits.payload?.account?.orgId === partnerContextId, "Partner credits account orgId mismatch");
  const wallet = credits.payload.account;
  const balance = Number(wallet.balance);
  const reserved = Number(wallet.reservedBalance);
  const frozen = Number(wallet.frozenBalance);
  const available = Number(wallet.availableBalance);
  assert(
    available === balance - reserved - frozen,
    `Partner wallet equation did not reconcile: ${balance}-${reserved}-${frozen}!=${available}`,
  );
  assert(balance > 0, "Assigned paid plan did not issue plan credits");
  assert(frozen === 0, "Probe partner wallet unexpectedly frozen");

  const plans = await coreRequest("/api/billing/plans", probeToken, { orgId: partnerContextId });
  assert(
    (plans.payload?.plans ?? []).some((plan) => plan.key === "kasitek-pro"),
    "Partner plans read did not include kasitek-pro",
  );
  const packs = await coreRequest("/api/billing/credit-packs", probeToken, { orgId: partnerContextId });
  assert((packs.payload?.packs ?? []).length > 0, "Partner credit packs read returned no packs");
  checks.billing.reads = {
    routeStatuses,
    subscriptionPlanKey: summaryProduct.planKey,
    subscriptionStatus: summaryProduct.subscriptionStatus,
    invoicesCount: summary.payload.invoices.length,
    invoiceListStatus: routeStatuses["/api/billing/console-summary"],
    creditPacksCount: packs.payload.packs.length,
    wallet: {
      balanceMicroUsd: balance,
      reservedMicroUsd: reserved,
      frozenMicroUsd: frozen,
      availableMicroUsd: available,
      equationReconciled: true,
      grantSources: (wallet.grants ?? []).map((grant) => grant.source),
    },
  };

  // Deep link preserves partner context + return destination in Console UI.
  await consolePage.goto(billingHref, { waitUntil: "networkidle" });
  await consolePage.getByRole("heading", { level: 1, name: "Subscriptions" }).waitFor({ timeout: 20000 });
  assert(
    (await consolePage.locator("#org").innerText()).includes(partnerDisplayName),
    "Console deep link did not preserve the partner context",
  );
  const returnLink = consolePage.getByRole("link", { name: "Return to product" });
  await returnLink.waitFor({ timeout: 10000 });
  const returnHref = await returnLink.getAttribute("href");
  assert(returnHref === expectedReturn, `Console return link mismatch: ${returnHref}`);
  checks.console.deepLink = {
    preservedPartnerContext: true,
    returnDestination: returnHref,
    subscriptionsHeading: true,
  };

  // 7. Authorized spend-cap write via the real Console UI, verified and removed through Core.
  await consolePage
    .getByRole("navigation", { name: "Console" })
    .getByRole("button", { name: "Usage", exact: true })
    .click();
  await consolePage.getByRole("heading", { level: 1, name: "Usage" }).waitFor();
  const equationText = await consolePage.getByTestId("wallet-equation").innerText();
  assert(
    /\$[\d,]+\.\d{2} balance\s+−\s+\$[\d,]+\.\d{2} reserved\s+−\s+\$[\d,]+\.\d{2} frozen\s+=\s+\$[\d,]+\.\d{2} available/.test(
      equationText,
    ),
    `Console wallet equation missing: ${equationText}`,
  );
  await consolePage.locator('.cap-form input[type="number"]').fill("25");
  await consolePage.getByRole("button", { name: "Save cap" }).click();
  await consolePage.getByText("Spend cap saved").waitFor({ timeout: 15000 });
  await consolePage.locator(".cap-list").getByText(/Vessel[\s\S]*All workspaces/).waitFor({ timeout: 10000 });
  const capsAfterWrite = await coreRequest("/api/billing/spend-caps", probeToken, {
    orgId: partnerContextId,
  });
  assert(capsAfterWrite.status === 200, `Partner spend-caps read HTTP ${capsAfterWrite.status}`);
  const savedCap = (capsAfterWrite.payload?.caps ?? []).find(
    (cap) =>
      cap.product === "agency" &&
      cap.workspaceId === null &&
      String(cap.monthlyLimitMicroUsd) === "25000000" &&
      cap.active === true,
  );
  assert(savedCap?.id, "Console spend-cap write did not persist in Billing");
  const capDelete = await coreRequest(
    `/api/billing/spend-caps/${encodeURIComponent(savedCap.id)}`,
    probeToken,
    { method: "DELETE", orgId: partnerContextId },
  );
  assert(capDelete.status === 200 || capDelete.status === 204, `Partner spend-cap delete HTTP ${capDelete.status}`);
  const capsAfterDelete = await coreRequest("/api/billing/spend-caps", probeToken, {
    orgId: partnerContextId,
  });
  assert(
    !(capsAfterDelete.payload?.caps ?? []).some((cap) => cap.id === savedCap.id),
    "Deleted spend cap still present",
  );
  checks.billing.authorizedWrite = {
    via: "Console UI spend-cap form -> Core -> Agency -> Billing/Postgres",
    savedStatus: capsAfterWrite.status,
    capId: savedCap.id,
    product: savedCap.product,
    workspaceId: savedCap.workspaceId,
    monthlyLimitMicroUsd: String(savedCap.monthlyLimitMicroUsd),
    active: savedCap.active,
    deleteStatus: capDelete.status,
    removed: true,
    walletEquationVisible: true,
  };

  // 8. Partner session on both client workspaces resolves to the same payer account/wallet.
  const partnerCookies = await vesselContext.cookies(vesselUrl);
  const partnerCookie = partnerCookies.find((cookie) => cookie.name === "kasitek.agency.partner");
  assert(partnerCookie?.value, "Partner session cookie missing after Vessel login");
  const workspaceBillings = [];
  for (const business of [businessOne, businessTwo]) {
    const response = await agencyRequest("/api/billing", {
      headers: {
        cookie: `kasitek.agency.partner=${partnerCookie.value}`,
        "x-kasitek-tenant-slug": business.slug,
      },
    });
    assert(
      response.status === 200,
      `Workspace ${business.slug} partner billing HTTP ${response.status}`,
    );
    const snapshot = response.payload?.snapshot;
    assert(snapshot?.accountId === accountId, `Workspace ${business.slug} did not resolve the partner payer account`);
    assert(
      response.payload?.account?.account?.id === accountId,
      `Workspace ${business.slug} account summary did not resolve the partner payer account`,
    );
    assert(
      String(snapshot?.credits?.balance) === String(balance),
      `Workspace ${business.slug} wallet balance differs from partner wallet`,
    );
    assert(
      snapshot?.subscription?.planKey === "kasitek-pro",
      `Workspace ${business.slug} did not show the partner paid plan`,
    );
    workspaceBillings.push({
      slug: business.slug,
      status: response.status,
      accountIdMatches: true,
      planKey: snapshot.subscription?.planKey ?? null,
      balanceMatches: true,
      balanceMicroUsd: String(snapshot.credits.balance),
    });
  }
  checks.clients = {
    workspaces: workspaceBillings,
    samePayerAccount: true,
    sameWalletBalance: true,
  };

  // 9. Portal/client user can log in but cannot use partner billing.
  const clientCreate = await agencyRequest("/api/clients", {
    method: "POST",
    headers: {
      cookie: `kasitek.agency.partner=${partnerCookie.value}`,
      "x-kasitek-tenant-slug": businessOne.slug,
    },
    body: {
      name: `PROBE Vessel Client Portal ${suffix}`,
      adminEmail: probeClientEmail,
    },
  });
  assert(clientCreate.status === 200, `Probe client creation HTTP ${clientCreate.status}`);
  const activationUrl = clientCreate.payload?.adminInvite?.activationUrl;
  assert(typeof activationUrl === "string" && activationUrl, "Client invite activation URL missing");
  const inviteToken = new URL(activationUrl).searchParams.get("token");
  assert(inviteToken, "Client invite token missing");
  const acceptInvite = await agencyRequest("/api/client-auth/accept-invite", {
    method: "POST",
    headers: { "x-kasitek-tenant-slug": businessOne.slug },
    body: { token: inviteToken, password: probeClientPassword, name: "PROBE Client Portal User" },
  });
  assert(acceptInvite.status === 200, `Client invite acceptance HTTP ${acceptInvite.status}`);
  const setCookies =
    typeof acceptInvite.headers.getSetCookie === "function" ? acceptInvite.headers.getSetCookie() : [];
  const clientCookieHeader = setCookies
    .map((value) => value.split(";")[0])
    .filter((value) => value.includes("="))
    .join("; ");
  assert(clientCookieHeader, "Client session cookie missing");
  const clientMe = await agencyRequest("/api/client-auth/me", {
    headers: {
      cookie: clientCookieHeader,
      "x-kasitek-tenant-slug": businessOne.slug,
    },
  });
  assert(clientMe.status === 200, `Client session /me HTTP ${clientMe.status}`);
  const clientBilling = await agencyRequest("/api/billing", {
    headers: {
      cookie: clientCookieHeader,
      "x-kasitek-tenant-slug": businessOne.slug,
    },
  });
  assert(clientBilling.status === 401, `Client portal session billing expected 401, got ${clientBilling.status}`);

  // 10. Unauthenticated, malformed-role/identity and cross-partner denials.
  const unauthCore = await coreRequest("/api/orgs", null);
  assert(unauthCore.status === 401, `Unauthenticated Core orgs expected 401, got ${unauthCore.status}`);
  const unauthCoreBilling = await coreRequest("/api/billing/console-summary", null, {
    orgId: partnerContextId,
  });
  assert(
    unauthCoreBilling.status === 401 || unauthCoreBilling.status === 403,
    `Unauthenticated Core billing expected 401/403, got ${unauthCoreBilling.status}`,
  );
  const unauthAgencyInternal = await agencyRequest("/internal/console/partner-contexts");
  assert(unauthAgencyInternal.status === 401, `Unauthenticated Agency internal expected 401, got ${unauthAgencyInternal.status}`);
  const unauthPortalBilling = await agencyRequest("/api/billing", {
    headers: { "x-kasitek-tenant-slug": businessOne.slug },
  });
  assert(unauthPortalBilling.status === 401, `Unauthenticated portal billing expected 401, got ${unauthPortalBilling.status}`);

  const identityHeader = (subject, issuer = "http://localhost:4444") =>
    Buffer.from(JSON.stringify({ issuer, subject }), "utf8").toString("base64url");
  const serviceHeader = { authorization: `Bearer ${serviceToken}` };
  const malformedIdentity = await agencyRequest("/internal/console/partner-contexts", {
    headers: { ...serviceHeader, "x-kasitek-console-identity": "not-base64-json" },
  });
  assert(malformedIdentity.status === 401, `Malformed Agency identity expected 401, got ${malformedIdentity.status}`);
  const nonPartnerContexts = await agencyRequest("/internal/console/partner-contexts", {
    headers: {
      ...serviceHeader,
      "x-kasitek-console-identity": identityHeader("probe-nonpartner-subject"),
    },
  });
  assert(nonPartnerContexts.status === 200, `Non-partner context lookup HTTP ${nonPartnerContexts.status}`);
  assert((nonPartnerContexts.payload?.contexts ?? []).length === 0, "Arbitrary subject received a fabricated partner context");
  const contextForProbe = await agencyRequest("/internal/console/partner-contexts", {
    headers: {
      ...serviceHeader,
      "x-kasitek-console-identity": identityHeader(probeOrySubject),
    },
  });
  assert(contextForProbe.status === 200, `Probe partner context lookup HTTP ${contextForProbe.status}`);
  assert(
    (contextForProbe.payload?.contexts ?? []).length === 1 &&
      contextForProbe.payload.contexts[0].id === partnerContextId &&
      contextForProbe.payload.contexts[0].role === "OWNER",
    "Agency internal context did not match the verified probe partner",
  );
  const agencyCrossPartner = await agencyRequest("/internal/console/api/billing/console-summary", {
    headers: {
      ...serviceHeader,
      "x-kasitek-console-identity": identityHeader(probeOrySubject),
      "x-kasitek-console-context": "agency_partner:prt_sbx_partner",
    },
  });
  assert(agencyCrossPartner.status === 403, `Agency cross-partner context expected 403, got ${agencyCrossPartner.status}`);

  fixtureConsoleSession = await signInToConsole(browser, fixtureEmail, fixturePassword);
  await fixtureConsoleSession.page
    .getByRole("heading", { level: 1, name: "Products & access" })
    .waitFor({ timeout: 20000 });
  const fixtureOrgs = await coreRequest("/api/orgs", fixtureConsoleSession.token);
  assert(fixtureOrgs.status === 200, `Fixture partner /api/orgs HTTP ${fixtureOrgs.status}`);
  assert(
    (fixtureOrgs.payload?.orgs ?? []).some((org) => org.id === "agency_partner:prt_sbx_partner"),
    "Fixture partner verified context missing",
  );
  const fixtureCrossProbe = await coreRequest("/api/billing/console-summary", fixtureConsoleSession.token, {
    orgId: partnerContextId,
  });
  assert(fixtureCrossProbe.status === 403, `Fixture partner access to probe context expected 403, got ${fixtureCrossProbe.status}`);
  const probeCrossFixture = await coreRequest("/api/billing/console-summary", probeToken, {
    orgId: "agency_partner:prt_sbx_partner",
  });
  assert(probeCrossFixture.status === 403, `Probe partner access to fixture context expected 403, got ${probeCrossFixture.status}`);

  checks.denials = {
    unauthenticatedCoreOrgs: unauthCore.status,
    unauthenticatedCoreBilling: unauthCoreBilling.status,
    unauthenticatedAgencyInternal: unauthAgencyInternal.status,
    unauthenticatedPortalBilling: unauthPortalBilling.status,
    malformedIdentity: malformedIdentity.status,
    arbitrarySubjectPartnerContexts: 0,
    agencyContextMismatch: agencyCrossPartner.status,
    clientPortalBilling: clientBilling.status,
    clientPortalSessionMe: clientMe.status,
    fixturePartnerCrossProbe: fixtureCrossProbe.status,
    probePartnerCrossFixture: probeCrossFixture.status,
  };
  checks.console.browserErrors = consoleSession.errors.length;
  checks.vesselPartner.browserErrors = vesselErrors.length;
  checks.completed = true;
  completed = true;
} finally {
  await consoleSession?.context.close().catch(() => undefined);
  await fixtureConsoleSession?.context.close().catch(() => undefined);
  await vesselContext?.close().catch(() => undefined);
  await browser.close().catch(() => undefined);
}
checks.completed = completed;
console.log(JSON.stringify(checks, null, 2));
