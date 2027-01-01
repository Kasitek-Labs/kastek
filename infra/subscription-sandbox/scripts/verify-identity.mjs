#!/usr/bin/env node
/**
 * Real local identity check for the subscription sandbox.
 *
 * Uses the browser auth UI and Ory stack (not admin-created fixture identities)
 * to register a synthetic probe account, read its captured verification code
 * from Mailpit, verify the email, sign in to Console through Hydra OIDC, and
 * trigger provider end-session so Hydra delivers a backchannel logout token to
 * Growth Core. The probe identity and Core rows are removed afterwards.
 *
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

const probeEmail = `probe-${Date.now()}-${Math.random().toString(16).slice(2, 8)}@kasitek.test`;
const probePassword = "Sandbox-probe-password-12345";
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

function verificationCode(mail) {
  const match = /\b(\d{6})\b/.exec(mail.text);
  assert(match, "Captured verification mail did not contain a 6-digit code");
  return match[1];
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
const context = await browser.newContext({
  ignoreHTTPSErrors: true,
  viewport: { width: 1280, height: 900 },
});
const page = await context.newPage();
const checks = {
  endpoints: { kratosUi: oryUiUrl, kratosAdmin: kratosAdminUrl, hydra: hydraPublicUrl, core: coreUrl, console: consoleUrl, mailpit: mailpitUrl },
};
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

  await page.goto(`${oryUiUrl}/registration`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Create account" }).waitFor();
  await page.locator('input[name="traits.email"]').fill(probeEmail);
  await page.locator('input[name="traits.name"]').fill("Sandbox Identity Probe");
  await page.locator('input[name="password"]').fill(probePassword);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByRole("heading", { name: "Check your email" }).waitFor({ timeout: 15000 });
  const registrationMail = await capturedMail(probeEmail, 0);
  checks.registration = {
    submitted: true,
    capturedMail: true,
    subjectMatched: /verify/i.test(registrationMail.subject),
    codePresent: /\b\d{6}\b/.test(registrationMail.text),
  };
  assert(checks.registration.subjectMatched, "Registration mail subject did not look like verification mail");
  assert(checks.registration.codePresent, "Registration mail did not contain a verification code");

  const beforeVerification = registrationMail.count;
  await page.goto(`${oryUiUrl}/verification`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Verify email" }).waitFor();
  await page.locator('input[name="email"]').fill(probeEmail);
  await page.getByRole("button", { name: "Send code" }).click();
  await page.getByRole("heading", { name: "Enter code" }).waitFor({ timeout: 10000 });
  const verificationMail = await capturedMail(probeEmail, beforeVerification);
  const code = verificationCode(verificationMail);
  await page.locator('input[name="code"]').fill(code);
  await page.getByRole("button", { name: "Verify" }).click();
  await page.getByRole("heading", { name: "Email verified" }).waitFor({ timeout: 10000 });
  checks.verification = { capturedMail: true, codeAccepted: true, verified: true };

  await page.goto(`${consoleUrl}/`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/login(?:\?|$)/, { timeout: 20000 });
  await page.getByRole("heading", { name: "Sign in" }).waitFor({ timeout: 10000 });
  await page.locator('input[name="identifier"]').fill(probeEmail);
  await page.locator('input[name="password"]').fill(probePassword);
  const sessionResponsePromise = page.waitForResponse(
    (response) => response.url().includes("/api/auth/console/session") && response.request().method() === "POST",
    { timeout: 30000 },
  );
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  const sessionResponse = await sessionResponsePromise;
  const sessionPayload = await sessionResponse.json();
  assert(sessionResponse.status() === 200, `Console session exchange failed with HTTP ${sessionResponse.status()}`);
  assert(typeof sessionPayload.token === "string" && sessionPayload.token, "Console session token missing");
  const meResponse = await fetch(`${coreUrl}/api/auth/me`, {
    headers: { authorization: `Bearer ${sessionPayload.token}` },
  });
  const mePayload = await meResponse.json().catch(() => ({}));
  assert(meResponse.status === 200, `Core /api/auth/me failed after Console sign-in with HTTP ${meResponse.status}`);
  checks.consoleSignIn = {
    oidcRedirectCompleted: true,
    sessionExchangeStatus: sessionResponse.status(),
    coreMeStatus: meResponse.status,
    emailMatched: mePayload.user?.email === probeEmail,
    subjectPresent: Boolean(sessionPayload.user?.id),
  };
  assert(checks.consoleSignIn.emailMatched, "Core session user did not match probe email");

  const idToken = await page.evaluate(() => {
    for (const key of Object.keys(sessionStorage)) {
      if (!key.includes("oidc.user")) continue;
      try {
        const value = JSON.parse(sessionStorage.getItem(key) ?? "");
        if (typeof value?.id_token === "string") return value.id_token;
      } catch {
        // Ignore unrelated sessionStorage entries.
      }
    }
    return null;
  });
  assert(idToken, "Console OIDC ID token was not available for provider logout");
  const logoutUrl = new URL(`${hydraPublicUrl}/oauth2/sessions/logout`);
  logoutUrl.searchParams.set("id_token_hint", idToken);
  logoutUrl.searchParams.set("client_id", "kasitek-console-public");
  logoutUrl.searchParams.set("post_logout_redirect_uri", `${consoleUrl}`);
  await page.goto(logoutUrl.href, { waitUntil: "networkidle" }).catch(() => {});
  let afterLogoutStatus = 0;
  for (let attempt = 0; attempt < 40; attempt++) {
    const response = await fetch(`${coreUrl}/api/auth/me`, {
      headers: { authorization: `Bearer ${sessionPayload.token}` },
    });
    afterLogoutStatus = response.status;
    if (afterLogoutStatus === 401) break;
    await sleep(250);
  }
  checks.providerLogout = {
    hydraEndSessionNavigated: true,
    coreSessionRevokedByBackchannel: afterLogoutStatus === 401,
    tokenStatusAfterLogout: afterLogoutStatus,
  };
  assert(checks.providerLogout.coreSessionRevokedByBackchannel, "Core session was not revoked by provider backchannel logout");
  completed = true;
} finally {
  await browser.close().catch(() => {});
  await cleanupProbe(checks);
}
checks.completed = completed;
console.log(JSON.stringify(checks, null, 2));
