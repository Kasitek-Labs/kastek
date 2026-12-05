import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test, expect, type Page } from "@playwright/test";
import pg from "pg";

const MAILPIT_URL = process.env.AGENCY_E2E_MAILPIT_URL ?? "http://127.0.0.1:8025";

function databaseUrl() {
  if (process.env.AGENCY_E2E_DATABASE_URL) return process.env.AGENCY_E2E_DATABASE_URL;
  try {
    const env = readFileSync(resolve(process.cwd(), "../api/.env"), "utf8");
    return env
      .split("\n")
      .find((line) => line.startsWith("KASITEK_TENANTS_DATABASE_URL="))
      ?.slice("KASITEK_TENANTS_DATABASE_URL=".length)
      .trim();
  } catch {
    return undefined;
  }
}

function decodeHtml(value: string) {
  return value.replaceAll("&amp;", "&");
}

async function waitForEmailLink(to: string, pathFragment: string) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const listResponse = await fetch(`${MAILPIT_URL}/api/v1/messages?limit=100`).catch(() => null);
    if (listResponse?.ok) {
      const list = (await listResponse.json()) as {
        messages?: Array<{ ID: string; To?: Array<{ Address: string }> }>;
      };
      const message = list.messages?.find((item) =>
        item.To?.some((recipient) => recipient.Address.toLowerCase() === to.toLowerCase()),
      );
      if (message) {
        const messageResponse = await fetch(`${MAILPIT_URL}/api/v1/message/${message.ID}`);
        if (messageResponse.ok) {
          const body = (await messageResponse.json()) as { HTML?: string; Text?: string };
          const content = `${body.HTML ?? ""}\n${body.Text ?? ""}`;
          const urls = content.match(/https?:\/\/[^"'<>\s]+/g) ?? [];
          const link = urls.find((value) => value.includes(pathFragment));
          if (link) return decodeHtml(link);
        }
      }
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
  }
  throw new Error(`No ${pathFragment} link for ${to} in Mailpit`);
}

async function resetSignupAttempts() {
  const url = databaseUrl();
  if (!url) return;
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(
      "DELETE FROM agency_login_attempts WHERE agency_id='platform' AND kind='signup'",
    );
  } finally {
    await client.end();
  }
}

async function cleanupAgency(email: string) {
  const url = databaseUrl();
  if (!url) return;
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const agency = (
      await client.query<{ id: string }>(
        `SELECT a.id FROM agencies a
         JOIN agency_identities i ON i.agency_id=a.id
         WHERE lower(i.email)=lower($1) LIMIT 1`,
        [email],
      )
    ).rows[0];
    if (!agency) return;
    await client.query(
      "DELETE FROM workspaces WHERE id IN (SELECT workspace_id FROM agency_businesses WHERE agency_id=$1)",
      [agency.id],
    );
    await client.query("DELETE FROM agencies WHERE id=$1", [agency.id]);
  } finally {
    await client.end();
  }
}

async function fillBrief(page: Page) {
  await page.getByRole("button", { name: "Edit profile" }).click();
  await page.locator("#brief-summary").fill("A neighborhood dental practice.");
  await page.locator("#brief-audience").fill("Local families who want a calm, modern practice.");
  await page.locator("#brief-offers").fill("Cleanings, Implants");
  await page.locator("#brief-channels").fill("Meta, Google");
  await page.locator("#brief-goals").fill("More booked consultations");
  await page.locator("#brief-voice").fill("Warm and direct.");
  await page.locator("#brief-website").fill("https://harbor-dental.example");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Business profile saved", { exact: true })).toBeVisible();
}

test("agency engagement flow from signup through publish and report", async ({ browser }) => {
  const suffix = Date.now().toString(36);
  const agencyName = `E2E Agency ${suffix}`;
  const agencyEmail = `agency-${suffix}@example.test`;
  const clientEmail = `client-${suffix}@example.test`;
  const customerEmail = `customer-${suffix}@example.test`;
  const password = "correct horse battery staple";
  const agencyContext = await browser.newContext({
    baseURL: process.env.AGENCY_E2E_BASE_URL ?? "http://agency.localhost:3010",
  });
  const agencyPage = await agencyContext.newPage();
  const clientContext = await browser.newContext();
  const clientPage = await clientContext.newPage();
  const customerContext = await browser.newContext();
  const customerPage = await customerContext.newPage();

  try {
    await resetSignupAttempts();
    await agencyPage.goto("/register");
    await agencyPage.locator("#agency-name").fill(agencyName);
    await agencyPage.locator("#agency-display-name").fill("E2E Owner");
    await agencyPage.locator("#agency-signup-email").fill(agencyEmail);
    await agencyPage.locator("#agency-signup-password").fill(password);
    await agencyPage.locator("#agency-signup-confirm-password").fill(password);
    await agencyPage.getByRole("button", { name: "Create agency" }).click();
    await expect(agencyPage.getByText("Verify your address.")).toBeVisible();

    const developmentLinkLocator = agencyPage.getByRole("link", { name: "Open verification link" });
    const developmentLink = (await developmentLinkLocator.count())
      ? await developmentLinkLocator.getAttribute("href")
      : null;
    const verificationUrl = developmentLink
      ? new URL(developmentLink, agencyPage.url()).toString()
      : await waitForEmailLink(agencyEmail, "/verify-email?token=");
    console.log("E2E verify url", verificationUrl);
    await agencyPage.goto(verificationUrl, { waitUntil: "domcontentloaded", timeout: 20_000 });
    await agencyPage.waitForURL("**/app/businesses", { timeout: 30_000 });
    const agencyOrigin = new URL(agencyPage.url()).origin;

    await agencyPage.goto(`${agencyOrigin}/onboarding`);
    await agencyPage.locator("#business-name").fill("Harbor Dental E2E");
    await agencyPage.locator("#client-admin-name").fill("Alex Client");
    await agencyPage.locator("#client-admin-email").fill(clientEmail);
    await agencyPage.getByRole("button", { name: /Create client/ }).click();
    await expect(agencyPage.getByText("Harbor Dental E2E is ready")).toBeVisible();
    await agencyPage.getByRole("button", { name: "Open client" }).click();
    await agencyPage.waitForURL(/\/app\/businesses\/[^/]+$/, { timeout: 15_000 });
    const clientId = agencyPage.url().split("/").pop();
    expect(clientId).toBeTruthy();

    const inviteUrl = await waitForEmailLink(clientEmail, "/setup?token=");
    const workspaceOrigin = new URL(inviteUrl).origin;
    await clientPage.goto(inviteUrl);
    await expect(clientPage.getByRole("heading", { name: "Set up your account" })).toBeVisible();
    await clientPage.locator("#password").fill(password);
    await clientPage.locator("#confirm-password").fill(password);
    await clientPage.getByRole("button", { name: "Complete setup" }).click();
    await clientPage.waitForURL((url) => url.pathname === "/", { timeout: 30_000 });
    await expect(clientPage.getByRole("heading", { name: "Overview" })).toBeVisible();

    await clientPage.goto(`${workspaceOrigin}/brief`);
    await fillBrief(clientPage);

    await clientPage.goto(`${workspaceOrigin}/campaigns`);
    await clientPage.getByRole("button", { name: "New campaign" }).first().click();
    await clientPage.locator("#campaign-name").fill("Spring consultations");
    await clientPage.locator("#campaign-objective").fill("Book 30 consultations.");
    await clientPage.locator("#campaign-brief").fill("Lead with the implant offer.");
    await clientPage.locator("#campaign-start").fill("2026-12-10");
    await clientPage.locator("#campaign-end").fill("2026-12-31");
    await clientPage.locator("#campaign-budget").fill("2500");
    await clientPage.locator("#campaign-channels").fill("Meta, Google");
    await clientPage.getByRole("button", { name: "Create campaign" }).click();
    await clientPage.waitForURL(/\/campaigns\/[^/]+$/, { timeout: 15_000 });
    const campaignId = clientPage.url().split("/").pop();
    expect(campaignId).toBeTruthy();

    await clientPage.getByRole("button", { name: "Edit" }).click();
    await clientPage.locator("#edit-campaign-status").selectOption("active");
    await clientPage.getByRole("button", { name: "Save campaign" }).click();
    await expect(clientPage.getByText("Campaign updated", { exact: true })).toBeVisible();

    await clientPage.getByRole("button", { name: "Add deliverable" }).first().click();
    await clientPage.locator("#deliverable-title").fill("Implant offer social post");
    await clientPage.locator("#deliverable-channel").fill("Meta");
    await clientPage.locator("#deliverable-due").fill("2026-12-12T10:00");
    await clientPage.locator("#deliverable-caption").fill("A new smile starts here. Book today.");
    await clientPage.getByRole("button", { name: "Add deliverable" }).last().click();
    await expect(clientPage.getByRole("link", { name: /Implant offer social post/ })).toBeVisible();
    await clientPage.getByRole("link", { name: /Implant offer social post/ }).click();
    await clientPage.waitForURL(/\/work\/[^/]+$/, { timeout: 15_000 });

    await clientPage.locator("textarea").first().fill("A new smile starts here. Book today. Second version.");
    await clientPage.getByRole("button", { name: "Save content" }).click();
    await expect(clientPage.getByText("Deliverable saved", { exact: true })).toBeVisible();
    await clientPage.getByRole("button", { name: "Compare" }).click();
    await expect(clientPage.getByRole("heading", { name: "Compare versions" })).toBeVisible();
    await clientPage.keyboard.press("Escape");

    await clientPage.getByRole("button", { name: "Move to internal review" }).click();
    await expect(clientPage.getByText("Internal review", { exact: true }).first()).toBeVisible();
    await clientPage.getByRole("button", { name: "Submit for client review" }).click();
    await expect(clientPage.getByText("Awaiting approval", { exact: true }).first()).toBeVisible();

    await clientPage.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(clientPage.getByText("Approved", { exact: true }).first()).toBeVisible();
    await clientPage.getByRole("button", { name: "Mark as scheduled" }).click();
    await expect(clientPage.getByText("Scheduled", { exact: true }).first()).toBeVisible();
    await clientPage.getByRole("button", { name: "Mark as published" }).click();
    await expect(clientPage.getByText("Published", { exact: true }).first()).toBeVisible();

    await clientPage.goto(`${workspaceOrigin}/reports/${campaignId}`);
    await clientPage.getByRole("button", { name: "Add metrics" }).first().click();
    await clientPage.locator("#metric-start").fill("2026-12-10");
    await clientPage.locator("#metric-end").fill("2026-12-31");
    await clientPage.locator("#metric-impressions").fill("12000");
    await clientPage.locator("#metric-clicks").fill("240");
    await clientPage.locator("#metric-leads").fill("18");
    await clientPage.getByRole("button", { name: "Save period" }).click();
    await expect(clientPage.getByText("Metrics added", { exact: true })).toBeVisible();
    await expect(clientPage.getByRole("columnheader", { name: "Impressions" })).toBeVisible();

    await clientPage.goto(`${workspaceOrigin}/clients`);
    await clientPage.getByRole("button", { name: "Add Customer" }).click();
    await clientPage.getByLabel("Customer Name").fill("Harbor Patient");
    await clientPage.getByLabel("Customer Admin Email").fill(customerEmail);
    await clientPage.getByRole("button", { name: "Create Customer" }).click();
    await clientPage.waitForURL(/\/clients\/[^/?]+/, { timeout: 15_000 });
    const customerInviteUrl = await waitForEmailLink(customerEmail, "/activate?token=");
    await customerPage.goto(customerInviteUrl);
    await expect(customerPage.getByText("Customer invitation")).toBeVisible();
    await customerPage.getByPlaceholder("Jane Doe").fill("Customer Owner");
    await customerPage.locator("#invite-password").fill(password);
    await customerPage.locator("#invite-confirm-password").fill(password);
    await customerPage.getByRole("button", { name: "Activate customer access" }).click();
    await customerPage.waitForURL("**/client", { timeout: 30_000 });
    await expect(customerPage.getByRole("link", { name: "Account", exact: true })).toBeVisible();
    await expect(customerPage.getByRole("link", { name: "Business profile" })).toHaveCount(0);
    await customerPage.getByRole("link", { name: "Account", exact: true }).click();
    await expect(customerPage.locator("#main-content").getByText(customerEmail)).toBeVisible();
    await customerPage.getByRole("link", { name: "Work", exact: true }).click();
    await expect(customerPage.getByText("Implant offer social post")).toBeVisible();
    await customerPage.getByRole("link", { name: "Reports", exact: true }).click();
    await expect(customerPage.getByText("Spring consultations")).toBeVisible();

    await agencyPage.goto(`${agencyOrigin}/app`);
    await expect(agencyPage.getByText("Harbor Dental E2E").first()).toBeVisible();
    await expect(agencyPage.getByText(/1 active/).first()).toBeVisible();
    await agencyPage.goto(`${agencyOrigin}/app/businesses/${clientId}`);
    await expect(agencyPage.getByRole("heading", { name: "Harbor Dental E2E" })).toBeVisible();
    await expect(agencyPage.getByText("Active campaigns")).toBeVisible();
    await expect(agencyPage.getByRole("button", { name: /Open workspace/ })).toHaveCount(0);
    await expect(agencyPage.getByRole("link", { name: "My clients" })).toHaveCount(0);
    await agencyPage.getByRole("link", { name: "Business profile", exact: true }).click();
    await expect(agencyPage.getByRole("heading", { name: "Business profile" })).toBeVisible();
    await expect(agencyPage.getByText("A neighborhood dental practice.")).toBeVisible();
    await expect(agencyPage.getByText("Cleanings", { exact: true })).toBeVisible();
    await agencyPage.getByRole("link", { name: "Campaigns", exact: true }).click();
    await expect(agencyPage.getByText("Spring consultations").first()).toBeVisible();
    await agencyPage.getByRole("link", { name: /Spring consultations/ }).first().click();
    await expect(agencyPage.getByRole("heading", { name: "Spring consultations" })).toBeVisible();
    await agencyPage.getByRole("link", { name: "Work", exact: true }).click();
    await expect(agencyPage.getByText("Implant offer social post").first()).toBeVisible();

    // Flag-off UI: navigation hides the engagement surfaces and direct routes redirect.
    await clientPage.route("**/public/tenant-context", async (route) => {
      const response = await route.fetch();
      const payload = (await response.json()) as { features?: unknown };
      payload.features = { engagement: false };
      await route.fulfill({ response, json: payload });
    });
    await clientPage.goto(`${workspaceOrigin}/`);
    await expect(clientPage.getByRole("link", { name: "Business profile" })).toHaveCount(0);
    await expect(clientPage.getByRole("link", { name: "Campaigns" })).toHaveCount(0);
    await clientPage.goto(`${workspaceOrigin}/brief`);
    await clientPage.waitForURL((url) => url.pathname === "/", { timeout: 15_000 });

    await agencyPage.route("**/public/agency-context", async (route) => {
      const response = await route.fetch();
      const payload = (await response.json()) as { features?: unknown };
      payload.features = { engagement: false };
      await route.fulfill({ response, json: payload });
    });
    await agencyPage.route("**/api/tenant/api/agency/session", async (route) => {
      const response = await route.fetch();
      const payload = (await response.json()) as {
        agency?: { features?: unknown } | null;
      };
      if (payload.agency) payload.agency.features = { engagement: false };
      await route.fulfill({ response, json: payload });
    });
    await agencyPage.goto(`${agencyOrigin}/app`);
    await agencyPage.waitForURL("**/app/businesses", { timeout: 15_000 });
    await expect(agencyPage.getByRole("link", { name: "Approvals" })).toHaveCount(0);
    await expect(agencyPage.getByRole("link", { name: "Overview" })).toHaveCount(0);
  } finally {
    await agencyContext.close();
    await clientContext.close();
    await customerContext.close();
    await cleanupAgency(agencyEmail).catch((error) => {
      console.warn("E2E cleanup failed:", error instanceof Error ? error.message : error);
    });
  }
});
