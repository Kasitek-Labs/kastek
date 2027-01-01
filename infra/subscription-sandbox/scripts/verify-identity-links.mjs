#!/usr/bin/env node
/**
 * Real local identity/mail link checks for the subscription sandbox (4.4).
 *
 * Uses the running local Ory/Core/Console/Mailpit stack, not mocks:
 *  - an expired verification link renders the local expired-link state;
 *  - a password recovery code email is captured, accepted, resets the password
 *    and the new password signs in;
 *  - an organization invitation email is captured by the local mail bridge,
 *    links to the local app, and its token is accepted through Core.
 *
 * Unique *.kasitek.test probes are removed after the run, including accepted
 * membership release and pending invitation revocation. Output contains
 * statuses only: never tokens, secrets or raw mail bodies.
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
const fixtureOrgId = "org_sbx_a";

const runId = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
const linkProbeEmail = `probe-links-${runId}@kasitek.test`;
const linkProbePassword = "Sandbox-links-probe-password-12345";
const linkProbeNewPassword = "Sandbox-links-probe-password-67890";
const inviteProbeEmail = `probe-invite-links-${runId}@kasitek.test`;
const inviteProbePassword = "Sandbox-invite-links-probe-password-12345";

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

async function mailMessages(recipient) {
  const response = await fetch(`${mailpitUrl}/api/v1/messages?limit=200`);
  if (!response.ok) throw new Error(`Mailpit HTTP ${response.status}`);
  const list = await response.json();
  return (list.messages ?? []).filter((message) =>
    JSON.stringify(message.To ?? []).toLowerCase().includes(recipient.toLowerCase()),
  );
}

async function countMail(recipient) {
  try {
    return (await mailMessages(recipient)).length;
  } catch {
    return 0;
  }
}

async function capturedMail(recipient, previousCount) {
  for (let attempt = 0; attempt < 80; attempt++) {
    let matches;
    try {
      matches = await mailMessages(recipient);
    } catch {
      await sleep(250);
      continue;
    }
    if (matches.length > previousCount) {
      const newest = [...matches].sort(
        (left, right) => new Date(right.Created ?? 0) - new Date(left.Created ?? 0),
      )[0];
      const fullResponse = await fetch(`${mailpitUrl}/api/v1/message/${newest.ID}`);
      assert(fullResponse.ok, "Could not read captured message");
      const full = await fullResponse.json();
      return {
        id: newest.ID,
        count: matches.length,
        subject: full.Subject ?? "",
        text: full.Text ?? "",
        html: full.HTML ?? "",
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

async function registerAndVerify(browser, email, password, name, checks, key) {
  const beforeRegistration = await countMail(email);
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 1280, height: 900 },
  });
  const page = await context.newPage();
  await page.goto(`${oryUiUrl}/registration`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Create account" }).waitFor();
  await page.locator('input[name="traits.email"]').fill(email);
  await page.locator('input[name="traits.name"]').fill(name);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByRole("heading", { name: "Check your email" }).waitFor({ timeout: 15000 });
  const registrationMail = await capturedMail(email, beforeRegistration);
  assert(/\b\d{6}\b/.test(registrationMail.text), "Registration mail did not contain a verification code");

  await page.goto(`${oryUiUrl}/verification`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Verify email" }).waitFor();
  await page.locator('input[name="email"]').fill(email);
  await page.getByRole("button", { name: "Send code" }).click();
  await page.getByRole("heading", { name: "Enter code" }).waitFor({ timeout: 10000 });
  const verificationMail = await capturedMail(email, registrationMail.count);
  const code = /\b(\d{6})\b/.exec(verificationMail.text)?.[1];
  assert(code, "Verification mail did not contain a 6-digit code");
  await page.locator('input[name="code"]').fill(code);
  await page.getByRole("button", { name: "Verify" }).click();
  await page.getByRole("heading", { name: "Email verified" }).waitFor({ timeout: 10000 });
  checks[key] = { mailCaptured: true, verified: true };
  return { context, page, registrationMail };
}

async function signInConsole(browser, email, password) {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 1280, height: 900 },
  });
  const page = await context.newPage();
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
  assert(sessionResponse.status() === 200, `Console session exchange failed with HTTP ${sessionResponse.status()}`);
  const payload = await sessionResponse.json();
  assert(typeof payload.token === "string" && payload.token, "Console session token missing");
  return { context, page, token: payload.token };
}

async function cleanupIdentity(email, checks) {
  const cleanup = { kratosIdentityDeleted: false, coreRowsDeleted: false };
  try {
    const lookup = await fetch(
      `${kratosAdminUrl}/admin/identities?credentials_identifier=${encodeURIComponent(email)}`,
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
        [email],
      );
      await pool.query(
        'DELETE FROM "ExternalIdentity" WHERE "userId" IN (SELECT id FROM "User" WHERE email=$1)',
        [email],
      );
      await pool.query('DELETE FROM "User" WHERE email=$1', [email]);
      cleanup.coreRowsDeleted = true;
    } catch {
      cleanup.coreRowsDeleted = false;
    } finally {
      await pool.end().catch(() => {});
    }
  }
  (checks.cleanup ??= {})[email] = cleanup;
}

const browser = await chromium.launch({ headless: true });
const contexts = [];
const checks = {
  endpoints: {
    kratosUi: oryUiUrl,
    kratosAdmin: kratosAdminUrl,
    hydra: hydraPublicUrl,
    core: coreUrl,
    console: consoleUrl,
    mailpit: mailpitUrl,
  },
};
let invitationId = null;
let invitationAccepted = false;
let inviteProbeUserId = null;
let ownerToken = null;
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

  // 1. Captured recovery code, password reset and sign-in with the new password.
  // The same real Ory probe also covers the expired verification link state.
  {
    const session = await registerAndVerify(
      browser,
      linkProbeEmail,
      linkProbePassword,
      "Identity Links Probe",
      checks,
      "signupVerification",
    );
    contexts.push(session.context);
    const page = session.page;

    await page.goto(`${oryUiUrl}/verification?flow=expired-${runId}`, {
      waitUntil: "domcontentloaded",
    });
    await page.getByRole("heading", { name: "Link expired" }).waitFor({ timeout: 10000 });
    const expiredText = await page.locator("#app").innerText();
    assert(/This verification link has expired/i.test(expiredText), "Expired verification link copy missing");
    checks.expiredVerificationLink = {
      kratosFlowLookupRejected: true,
      expiredHeadingShown: true,
      restartActionShown: /Send a new code/i.test(expiredText),
    };

    const beforeRecovery = await countMail(linkProbeEmail);
    await page.goto(`${oryUiUrl}/recovery`, { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "Reset password" }).waitFor();
    await page.locator("#recovery-email").fill(linkProbeEmail);
    await page.getByRole("button", { name: "Send code" }).click();
    await page.getByRole("heading", { name: "Enter code" }).waitFor({ timeout: 10000 });
    const recoveryMail = await capturedMail(linkProbeEmail, beforeRecovery);
    assert(/reset|recovery|code|password/i.test(recoveryMail.subject), "Recovery mail subject did not look like recovery mail");
    const code = /\b(\d{6})\b/.exec(recoveryMail.text)?.[1];
    assert(code, "Recovery mail did not contain a 6-digit code");
    await page.locator('input[name="code"]').fill(code);
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("heading", { name: "Set a new password" }).waitFor({ timeout: 10000 });
    await page.locator('input[name="password"]').fill(linkProbeNewPassword);
    await page.getByRole("button", { name: "Save password" }).click();
    await page.getByRole("heading", { name: "Password updated" }).waitFor({ timeout: 10000 });

    const freshContext = await browser.newContext({
      ignoreHTTPSErrors: true,
      viewport: { width: 1280, height: 900 },
    });
    contexts.push(freshContext);
    const loginPage = await freshContext.newPage();
    await loginPage.goto(`${oryUiUrl}/login`, { waitUntil: "networkidle" });
    await loginPage.getByRole("heading", { name: "Sign in" }).waitFor();
    await loginPage.locator('input[name="identifier"]').fill(linkProbeEmail);
    await loginPage.locator('input[name="password"]').fill(linkProbeNewPassword);
    await loginPage.getByRole("button", { name: "Sign in", exact: true }).click();
    await loginPage.getByRole("heading", { name: "Signed in" }).waitFor({ timeout: 10000 });

    checks.recovery = {
      mailCaptured: true,
      subjectMatched: true,
      codeAccepted: true,
      passwordUpdated: true,
      loginWithNewPassword: true,
    };
  }

  // 2. Captured organization invitation with local app link and real acceptance.
  {
    const fixture = await signInConsole(browser, fixtureEmail, fixturePassword);
    contexts.push(fixture.context);
    ownerToken = fixture.token;
    const beforeInvite = await countMail(inviteProbeEmail);
    const invited = await coreRequest(`/api/orgs/${fixtureOrgId}/invitations`, ownerToken, {
      method: "POST",
      body: { email: inviteProbeEmail, role: "MEMBER" },
    });
    assert(invited.status === 201, `Invitation create failed with HTTP ${invited.status}`);
    invitationId = invited.payload?.invitation?.id ?? null;
    assert(invitationId, "Invitation response missing id");

    const inviteMail = await capturedMail(inviteProbeEmail, beforeInvite);
    assert(/invited/i.test(inviteMail.subject), "Invitation mail subject did not look like an invitation");
    const linkMatch = new RegExp(
      `${consoleUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/invite/([A-Za-z0-9_-]+)`,
    ).exec(inviteMail.text) ?? /\/invite\/([A-Za-z0-9_-]+)/.exec(inviteMail.text);
    assert(linkMatch, "Invitation mail did not contain a local invitation link");
    const invitationToken = linkMatch[1];
    const parsedLink = new URL(linkMatch[0], consoleUrl);
    assert(parsedLink.origin === new URL(consoleUrl).origin, "Invitation link did not target the local app");

    const inviteSession = await registerAndVerify(
      browser,
      inviteProbeEmail,
      inviteProbePassword,
      "Invitation Links Probe",
      checks,
      "invitationSignup",
    );
    contexts.push(inviteSession.context);

    const invitedUser = await signInConsole(browser, inviteProbeEmail, inviteProbePassword);
    contexts.push(invitedUser.context);
    const me = await coreRequest("/api/auth/me", invitedUser.token);
    inviteProbeUserId = me.payload?.user?.id ?? null;
    assert(inviteProbeUserId, "Invite probe user id missing");

    const before = await coreRequest("/api/orgs", invitedUser.token);
    assert(before.status === 200, `/api/orgs before accept HTTP ${before.status}`);
    assert(
      !(before.payload?.orgs ?? []).some((org) => org.id === fixtureOrgId),
      "Invite probe already belonged to fixture organization",
    );
    const accepted = await coreRequest(
      `/api/invitations/${encodeURIComponent(invitationToken)}/accept`,
      invitedUser.token,
      { method: "POST", body: {} },
    );
    assert(accepted.status === 200, `Invitation accept failed with HTTP ${accepted.status}`);
    invitationAccepted = true;
    const after = await coreRequest("/api/orgs", invitedUser.token);
    assert(after.status === 200, `/api/orgs after accept HTTP ${after.status}`);
    const membership = (after.payload?.orgs ?? []).find((org) => org.id === fixtureOrgId);
    assert(membership && membership.role === "MEMBER", "Accepted invitation membership missing");

    checks.invitation = {
      mailCaptured: true,
      subjectMatched: true,
      localAppLink: true,
      tokenExtracted: true,
      acceptStatus: accepted.status,
      membershipRole: membership.role,
    };
  }
  completed = true;
} finally {
  await browser.close().catch(() => {});
  if (ownerToken) {
    try {
      if (invitationAccepted && inviteProbeUserId) {
        const removed = await coreRequest(
          `/api/orgs/${fixtureOrgId}/members/${encodeURIComponent(inviteProbeUserId)}`,
          ownerToken,
          { method: "DELETE" },
        );
        checks.membershipCleanupStatus = removed.status;
      } else if (invitationId) {
        const revoked = await coreRequest(
          `/api/orgs/${fixtureOrgId}/invitations/${encodeURIComponent(invitationId)}`,
          ownerToken,
          { method: "DELETE" },
        );
        checks.invitationCleanupStatus = revoked.status;
      }
    } catch {
      checks.invitationCleanupStatus = 0;
    }
  }
  await cleanupIdentity(linkProbeEmail, checks);
  await cleanupIdentity(inviteProbeEmail, checks);
  for (const context of contexts) await context.close().catch(() => {});
}
checks.completed = completed;
console.log(JSON.stringify(checks, null, 2));
