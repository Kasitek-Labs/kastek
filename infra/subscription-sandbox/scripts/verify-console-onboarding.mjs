#!/usr/bin/env node
/**
 * Real local stack Console verification for the subscription sandbox.
 *
 * Covers:
 *  - fixture organization owner browser/HTTP billing reads (no stale 404s)
 *  - real Ory signup/verification/Console sign-in for a brand-new user with no
 *    organizations, first-organization onboarding through Core create-org and
 *    seat admission, and the Console billing reads after the organization exists
 *  - cross-organization read/write denial against fixture organization A
 *
 * The probe uses a unique *.kasitek.test identity, never calls a payment
 * provider, never resets fixtures, and removes only its own probe rows.
 * Output contains statuses only: never tokens, secrets or raw mail payloads.
 */
import http from "node:http";
import https from "node:https";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const requireConsole = createRequire(resolve(root, "apps/console/package.json"));
const requireBilling = createRequire(resolve(root, "services/billing/package.json"));
const { chromium } = requireConsole("playwright");
const pg = requireBilling("pg");

const oryUiUrl = (process.env.ORY_UI_URL ?? "https://localhost:4456").replace(/\/+$/, "");
const kratosAdminUrl = (process.env.KRATOS_ADMIN_URL ?? "http://127.0.0.1:4434").replace(/\/+$/, "");
const hydraPublicUrl = (process.env.HYDRA_PUBLIC_URL ?? "http://localhost:4444").replace(/\/+$/, "");
const coreUrl = (process.env.CORE_URL ?? "http://127.0.0.1:4000").replace(/\/+$/, "");
const consoleUrl = (process.env.CONSOLE_URL ?? "http://127.0.0.1:5180").replace(/\/+$/, "");
const mailpitUrl = (process.env.MAILPIT_URL ?? "http://127.0.0.1:8025").replace(/\/+$/, "");
const growthDatabaseUrl = process.env.GROWTH_SANDBOX_DATABASE_URL;
const fixtureEmail = process.env.SANDBOX_FIXTURE_OWNER_EMAIL ?? "owner-a@kasitek.test";
const fixturePassword =
  process.env.SANDBOX_FIXTURE_PASSWORD ?? "Sandbox-fixture-password-12345";

const probeEmail = `probe-onboard-${Date.now()}-${Math.random().toString(16).slice(2, 8)}@kasitek.test`;
const probePassword = "Sandbox-onboarding-probe-password-12345";
const probeOrganisation = `Probe Org ${Date.now()}`;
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
      authorization: `Bearer ${token}`,
      ...(orgId ? { "x-kasitek-org-id": orgId } : {}),
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const payload = await response.json().catch(() => null);
  return { status: response.status, payload };
}

async function signInWithPassword(page, email, password) {
  await page.goto(`${consoleUrl}/`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/login(?:\?|$)/, { timeout: 20000 });
  await page.getByRole("heading", { name: "Sign in" }).waitFor({ timeout: 10000 });
  await page.locator('input[name="identifier"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  const sessionResponsePromise = page.waitForResponse(
    (response) =>
      response.url().includes("/api/auth/console/session") &&
      response.request().method() === "POST",
    { timeout: 30000 },
  );
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  const sessionResponse = await sessionResponsePromise;
  assert(
    sessionResponse.status() === 200,
    `Console session exchange failed with HTTP ${sessionResponse.status()}`,
  );
  const sessionPayload = await sessionResponse.json();
  assert(typeof sessionPayload.token === "string" && sessionPayload.token, "Session token missing");
  return sessionPayload.token;
}

async function cleanupProbe(checks) {
  const cleanup = { kratosIdentityDeleted: false, coreRowsDeleted: false };
  try {
    const lookup = await fetch(
      `${kratosAdminUrl}/admin/identities?credentials_identifier=${encodeURIComponent(probeEmail)}`,
      { headers: { accept: "application/json" } },
    );
    if (lookup.ok) {
      const found = await lookup.json();
      const identityId = Array.isArray(found) ? found[0]?.id : found?.id;
      if (identityId) {
        const removed = await fetch(
          `${kratosAdminUrl}/admin/identities/${encodeURIComponent(identityId)}`,
          { method: "DELETE", headers: { accept: "application/json" } },
        );
        cleanup.kratosIdentityDeleted = removed.ok || removed.status === 404;
      } else {
        cleanup.kratosIdentityDeleted = true;
      }
    }
  } catch {
    cleanup.kratosIdentityDeleted = false;
  }
  if (growthDatabaseUrl) {
    const pool = new pg.Pool({ connectionString: growthDatabaseUrl });
    try {
      await pool.query(
        'DELETE FROM "Session" WHERE "userId" IN (SELECT id FROM "User" WHERE email=$1)',
        [probeEmail],
      );
      await pool.query(
        'DELETE FROM "ExternalIdentity" WHERE "userId" IN (SELECT id FROM "User" WHERE email=$1)',
        [probeEmail],
      );
      await pool.query('DELETE FROM "User" WHERE email=$1', [probeEmail]);
      cleanup.coreRowsDeleted = true;
    } catch {
      cleanup.coreRowsDeleted = false;
    } finally {
      await pool.end().catch(() => {});
    }
  }
  checks.cleanup = cleanup;
}

const browser = await chromium.launch({ headless: true });
const checks = {
  endpoints: { kratosUi: oryUiUrl, hydra: hydraPublicUrl, core: coreUrl, consoleUrl, mailpit: mailpitUrl },
};
let probeToken = null;
let probeOrganisationId = null;
let completed = false;
try {
  const health = {
    kratos: await localStatus(`${oryUiUrl}/config.json`),
    hydra: await localStatus(`${hydraPublicUrl}/.well-known/openid-configuration`),
    core: await localStatus(`${coreUrl}/api/auth/me`),
    console: await localStatus(`${consoleUrl}/`),
    mailpit: await localStatus(`${mailpitUrl}/api/v1/info`),
  };
  checks.health = health;
  assert(health.kratos === 200, "Ory auth UI is not ready");
  assert(health.hydra === 200, "Hydra discovery is not ready");
  assert(health.core === 401, "Growth Core is not ready");
  assert(health.console === 200, "Console is not ready");
  assert(health.mailpit === 200, "Mailpit is not ready");

  // 1. Fixture organization owner: HTTP + browser billing reads must not 404.
  {
    const context = await browser.newContext({
      ignoreHTTPSErrors: true,
      viewport: { width: 1280, height: 900 },
    });
    const page = await context.newPage();
    try {
      const token = await signInWithPassword(page, fixtureEmail, fixturePassword);
      await page.getByRole("heading", { level: 1, name: "Products & access" }).waitFor({ timeout: 15000 });
      const orgName = (await page.locator("#org").innerText()).trim();
      assert(/Sandbox Organization A/i.test(orgName), `Fixture owner loaded unexpected org: ${orgName}`);
      const orgs = await coreRequest("/api/orgs", token);
      assert(orgs.status === 200, `Fixture /api/orgs HTTP ${orgs.status}`);
      const fixtureOrg = (orgs.payload?.orgs ?? []).find((org) => org.id === "org_sbx_a");
      assert(fixtureOrg?.role === "OWNER", "Fixture org_sbx_a owner role missing");
      const routes = [
        "/api/billing/console-summary",
        "/api/billing/plans",
        "/api/billing/credits",
        "/api/billing/credit-packs",
        "/api/billing/spend-caps",
        "/api/billing/activations",
      ];
      const statuses = {};
      for (const path of routes) {
        const response = await coreRequest(path, token, { orgId: "org_sbx_a" });
        statuses[path] = response.status;
        assert(response.status === 200, `Fixture ${path} returned HTTP ${response.status}`);
      }
      const credits = await coreRequest("/api/billing/credits", token, { orgId: "org_sbx_a" });
      assert(
        credits.payload?.account?.frozenBalance === 0,
        "Fixture billing credits response omitted frozenBalance",
      );
      checks.fixtureOwner = {
        browserLoaded: true,
        orgRole: fixtureOrg.role,
        routeStatuses: statuses,
        creditsHasFrozenBalance: true,
      };
    } finally {
      await context.close().catch(() => {});
    }
  }

  // 2. Real new user signup, mail verification, first organization onboarding.
  {
    const context = await browser.newContext({
      ignoreHTTPSErrors: true,
      viewport: { width: 1280, height: 900 },
    });
    const page = await context.newPage();
    try {
      await page.goto(`${oryUiUrl}/registration`, { waitUntil: "networkidle" });
      await page.getByRole("heading", { name: "Create account" }).waitFor();
      await page.locator('input[name="traits.email"]').fill(probeEmail);
      await page.locator('input[name="traits.name"]').fill("Console Onboarding Probe");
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

      probeToken = await signInWithPassword(page, probeEmail, probePassword);
      await page.getByTestId("onboarding-first-organisation").waitFor({ timeout: 15000 });
      await page.getByRole("heading", { level: 1, name: "Create your organisation" }).waitFor();
      assert((await page.getByText("Loading Console").count()) === 0, "Onboarding still showed Loading Console");
      const orgsBefore = await coreRequest("/api/orgs", probeToken);
      assert(orgsBefore.status === 200, `/api/orgs HTTP ${orgsBefore.status}`);
      assert((orgsBefore.payload?.orgs ?? []).length === 0, "New probe user already had organizations");

      await page.getByRole("button", { name: "Create organisation" }).click();
      await page.getByText("Enter an organisation name").waitFor();
      await page.getByLabel("Organisation name").fill(probeOrganisation);
      await page.getByRole("button", { name: "Create organisation" }).click();
      await page
        .getByRole("heading", { level: 1, name: "Products & access" })
        .waitFor({ timeout: 20000 });
      assert(
        new RegExp(probeOrganisation).test(await page.locator("#org").innerText()),
        "Created organisation name not shown in Console",
      );
      await page
        .getByRole("navigation", { name: "Console" })
        .getByRole("button", { name: "Members", exact: true })
        .click();
      await page.getByRole("heading", { level: 1, name: "Members" }).waitFor();
      assert(
        /Console Onboarding Probe[\s\S]*Owner/.test(await page.locator("#page").innerText()),
        "Created organisation owner membership not shown",
      );

      const orgsAfter = await coreRequest("/api/orgs", probeToken);
      assert(orgsAfter.status === 200, `/api/orgs HTTP ${orgsAfter.status}`);
      const created = (orgsAfter.payload?.orgs ?? []).find((org) => org.name === probeOrganisation);
      assert(created?.role === "OWNER", "Created organisation owner role missing");
      probeOrganisationId = created.id;

      const routes = [
        "/api/billing/console-summary",
        "/api/billing/plans",
        "/api/billing/credits",
        "/api/billing/credit-packs",
        "/api/billing/spend-caps",
        "/api/billing/activations",
      ];
      const statuses = {};
      for (const path of routes) {
        const response = await coreRequest(path, probeToken, { orgId: probeOrganisationId });
        statuses[path] = response.status;
        assert(response.status === 200, `New org ${path} returned HTTP ${response.status}`);
      }
      const credits = await coreRequest("/api/billing/credits", probeToken, {
        orgId: probeOrganisationId,
      });
      assert(credits.payload?.credits?.frozen === "0", "New org wallet frozen credit missing");
      assert(credits.payload?.account?.frozenBalance === 0, "New org account frozenBalance missing");

      await page
        .getByRole("navigation", { name: "Console" })
        .getByRole("button", { name: "Usage", exact: true })
        .click();
      await page.getByRole("heading", { level: 1, name: "Usage" }).waitFor();
      const walletEquation = await page.getByTestId("wallet-equation").innerText();
      const equationMatch =
        /\$([\d,]+\.\d{2}) balance\s+−\s+\$([\d,]+\.\d{2}) reserved\s+−\s+\$([\d,]+\.\d{2}) frozen\s+=\s+\$([\d,]+\.\d{2}) available/.exec(
          walletEquation,
        );
      assert(equationMatch, `Wallet equation did not show balance-reserved-frozen=available: ${walletEquation}`);
      const micros = (value) => Math.round(Number(value.replaceAll(",", "")) * 1_000_000);
      assert(
        micros(equationMatch[4]) === micros(equationMatch[1]) - micros(equationMatch[2]) - micros(equationMatch[3]),
        "Wallet equation values did not reconcile",
      );

      // 3. Cross-organization read/write denial against fixture organization A.
      const crossStatuses = {};
      const crossChecks = [
        ["GET", "/api/orgs/org_sbx_a", undefined, undefined],
        ["GET", "/api/billing/console-summary", "org_sbx_a", undefined],
        ["GET", "/api/billing/credits", "org_sbx_a", undefined],
        ["GET", "/api/billing/spend-caps", "org_sbx_a", undefined],
        [
          "PUT",
          "/api/billing/spend-caps",
          "org_sbx_a",
          { targetProduct: "growth", workspaceId: null, monthlyLimitMicroUsd: "1000000", active: true },
        ],
        [
          "POST",
          "/api/billing/checkout",
          "org_sbx_a",
          { planKey: "kasitek-pro", idempotencyKey: "probe-cross-org", returnUrl: `${consoleUrl}/?payment=complete` },
        ],
      ];
      for (const [method, path, orgId, body] of crossChecks) {
        const response = await coreRequest(path, probeToken, { method, orgId, body });
        const key = `${method} ${path}`;
        crossStatuses[key] = response.status;
        assert(response.status === 403, `${key} cross-org expected 403, got ${response.status}`);
      }

      // 4. Existing sandbox trial policy through the standard Console billing API.
      const trialBefore = await coreRequest("/api/billing/trial", probeToken, {
        orgId: probeOrganisationId,
      });
      assert(trialBefore.status === 200, `/api/billing/trial HTTP ${trialBefore.status}`);
      assert(trialBefore.payload?.eligible === true, "New organization was not trial eligible");
      assert(trialBefore.payload?.reason === "available", `Unexpected trial reason: ${trialBefore.payload?.reason}`);
      assert(trialBefore.payload?.planKey === "kasitek-pro", "Trial plan key was not kasitek-pro");
      assert(Number(trialBefore.payload?.days) === 14, "Trial days was not 14");
      const trialStarted = await coreRequest("/api/billing/trial", probeToken, {
        method: "POST",
        orgId: probeOrganisationId,
        body: {},
      });
      assert(trialStarted.status === 200, `/api/billing/trial start HTTP ${trialStarted.status}`);
      const trialSubscription = trialStarted.payload?.subscription;
      assert(trialStarted.payload?.started === true, "Trial was not started");
      assert(trialSubscription?.status === "trialing", "Trial subscription was not trialing");
      const trialEndsAt = Date.parse(trialSubscription?.trial_ends_at ?? "");
      assert(
        Number.isFinite(trialEndsAt) &&
          trialEndsAt > Date.now() + 13 * 86_400_000 &&
          trialEndsAt < Date.now() + 15 * 86_400_000,
        "Trial end date was not approximately 14 days ahead",
      );
      const trialAfter = await coreRequest("/api/billing/trial", probeToken, {
        orgId: probeOrganisationId,
      });
      assert(trialAfter.status === 200, `/api/billing/trial after start HTTP ${trialAfter.status}`);
      assert(trialAfter.payload?.eligible === false, "Trial remained eligible after start");
      assert(trialAfter.payload?.reason === "trial_active", `Trial reason after start was ${trialAfter.payload?.reason}`);
      assert(trialAfter.payload?.subscriptionId === trialSubscription.id, "Trial subscription id mismatch");
      const duplicateTrial = await coreRequest("/api/billing/trial", probeToken, {
        method: "POST",
        orgId: probeOrganisationId,
        body: {},
      });
      assert(duplicateTrial.status === 409, `Duplicate trial start expected 409, got ${duplicateTrial.status}`);

      checks.newUser = {
        signup: true,
        capturedMailVerified: true,
        consoleSession: true,
        onboardingRendered: true,
        organisationCreated: true,
        organisationRole: created.role,
        routeStatuses: statuses,
        walletEquationVisible: true,
        crossOrgStatuses: crossStatuses,
        trial: {
          eligibilityStatus: trialBefore.status,
          eligible: trialBefore.payload.eligible,
          planKey: trialBefore.payload.planKey,
          days: trialBefore.payload.days,
          startStatus: trialStarted.status,
          subscriptionStatus: trialSubscription.status,
          secondStartStatus: duplicateTrial.status,
          eligibilityAfterReason: trialAfter.payload.reason,
        },
      };
    } finally {
      await context.close().catch(() => {});
    }
  }
  completed = true;
} finally {
  await browser.close().catch(() => {});
  if (probeToken) {
    try {
      const orgs = await coreRequest("/api/orgs", probeToken);
      const targets = (orgs.payload?.orgs ?? []).filter(
        (org) => org.id === probeOrganisationId || org.name === probeOrganisation,
      );
      for (const target of targets) {
        const removed = await coreRequest(`/api/orgs/${encodeURIComponent(target.id)}`, probeToken, {
          method: "DELETE",
        }).catch(() => ({ status: 0 }));
        checks.probeOrganisationDeleteStatus = removed.status;
      }
    } catch {
      // Probe cleanup is best-effort after a failed verification.
    }
  }
  await cleanupProbe(checks);
}
checks.completed = completed;
console.log(JSON.stringify(checks, null, 2));
