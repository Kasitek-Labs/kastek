import { test, expect, type Page } from "@playwright/test";

async function reset(page: Page, path = "/clients/labs/campaigns") {
  await page.goto(path);
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("kasitek-lab:marketing")) localStorage.removeItem(key);
    }
  });
  await page.reload();
  await expect(page.locator(".lab-content")).toBeVisible();
}

function watchExternal(page: Page) {
  const urls: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (!["127.0.0.1", "localhost"].includes(url.hostname)) urls.push(request.url());
  });
  return urls;
}

async function localDay(page: Page, offsetDays = 0) {
  return page.evaluate(
    (offset) =>
      new Intl.DateTimeFormat("en-CA", {
        timeZone: "Africa/Johannesburg",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(Date.now() + offset * 86_400_000),
    offsetDays,
  );
}

function main(page: Page, name: string | RegExp) {
  return page.getByRole("main").getByRole("button", { name, exact: typeof name === "string" });
}

async function stage(page: Page, name: string) {
  await page
    .locator(".lab-content-nav button, .lab-content-nav a")
    .filter({ hasText: name })
    .click();
}

async function newQuickCampaign(page: Page, name: string) {
  await page.getByRole("button", { name: "New campaign" }).click();
  const dialog = page.locator("[role=\"dialog\"]");
  // Step 1: Type (Quick push selected by default)
  await dialog.getByRole("button", { name: /Quick push/ }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  // Step 2: Goal
  await dialog.getByLabel("Campaign name").fill(name);
  await dialog.getByRole("button", { name: /Bookings/ }).click();
  await dialog.getByLabel("Target").fill("100");
  await dialog.getByLabel("Goal").fill("Fill Friday appointments");
  await dialog.getByRole("button", { name: "Continue" }).click();
  // Step 3: Channels
  await dialog.locator("label", { hasText: "WhatsApp broadcast" }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  // Step 4: Booking & timing (tailored branch)
  await expect(dialog).toContainText("Booking details");
  await expect(dialog).not.toContainText("Promo code");
  await dialog.getByRole("button", { name: "Continue" }).click();
  // Step 5: Review
  await dialog.getByRole("button", { name: "Create campaign" }).click();
  await expect(page.locator(".lab-content h1")).toContainText(name);
}

async function readLab(page: Page, scope = "growth:labs") {
  return page.evaluate((key) => {
    const raw = localStorage.getItem("kasitek-lab:marketing:" + key);
    return raw ? JSON.parse(raw) : null;
  }, scope);
}

test("Agency client scopes stay isolated and client sign-off is versioned", async ({ page }) => {
  const external = watchExternal(page);
  await reset(page, "/clients/labs/campaigns");
  await newQuickCampaign(page, "Labs Agency Offer");
  await page.goto("/clients/labs/campaigns");
  await expect(page.locator(".lab-content")).toContainText("Labs Agency Offer");
  await page.goto("/clients/harbor/campaigns");
  await expect(page.locator(".lab-content")).not.toContainText("Labs Agency Offer");
  await newQuickCampaign(page, "Harbor Agency Offer");
  await page.goto("/clients/harbor/campaigns");
  await expect(page.locator(".lab-content")).toContainText("Harbor Agency Offer");
  const keys = await page.evaluate(() =>
    Object.keys(localStorage).filter((key) => key.startsWith("kasitek-lab:marketing")),
  );
  expect(keys.sort()).toEqual([
    "kasitek-lab:marketing:agency:harbor",
    "kasitek-lab:marketing:agency:labs",
  ]);

  await page.goto("/clients/labs/campaigns/camp_bfcm_2026?stage=Review");
  await page
    .locator('.lab-content textarea[aria-label="Feedback"]')
    .fill("Internal note for the team");
  await page.getByLabel("Internal only").check();
  await page.getByRole("button", { name: "Add comment" }).click();
  await page
    .locator(".lab-content select")
    .filter({ has: page.locator('option[value="client"]') })
    .selectOption("client");
  await page.locator('[role="alertdialog"]').getByRole("button", { name: "Change policy" }).click();
  await page.getByRole("button", { name: "Simulation · owner" }).click();
  await page.locator(".marketing-sheet select").first().selectOption("client");
  await page.keyboard.press("Escape");
  await expect(page.locator(".lab-content")).not.toContainText("Internal note for the team");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await page
    .locator('[role="alertdialog"]')
    .getByRole("button", { name: "Approve", exact: true })
    .click();
  await expect(page.locator(".lab-content")).toContainText("Approved");
  await page.goto("/clients/labs/campaigns/camp_bfcm_2026?stage=Audience");
  await expect(page.locator(".lab-content")).toContainText("Audience details restricted");
  await page.goto("/clients/labs/campaigns/camp_bfcm_2026?stage=Launch");
  await expect(page.locator(".lab-content")).toContainText("Launch access restricted");
  expect(external).toEqual([]);
});

test("Scenario 5: Agency cross-client overview, retainer commitments, 390px review, and isolated client connections", async ({ page }) => {
  const external = watchExternal(page);
  await reset(page, "/overview");
  await expect(page.locator(".lab-content")).toContainText("Harbor & Co");
  await expect(page.locator(".lab-content")).toContainText("Northwind Studio");

  await page.goto("/clients/harbor/overview");
  await expect(page.locator(".lab-content")).toContainText("Retainer commitments");
  await expect(page.locator(".lab-content")).toContainText("One distinct approved creative counts once");

  await page.goto("/clients/harbor/analytics");
  await expect(page.locator("[aria-label=\"Level 1 Fulfilment\"]")).toBeVisible();
  await page.getByRole("button", { name: "Sign off client summary" }).click();
  await expect(page.locator("[aria-label=\"Level 1 Fulfilment\"]")).toContainText("Signed off");

  // Tenant-isolated connection disconnect on Harbor leaves Northwind connected
  await page.goto("/clients/harbor/settings");
  await expect(page.locator(".lab-content")).toContainText("Simulation · Local mock accounts");
  await page.locator("button.lab-connection-row", { hasText: "Instagram" }).first().click();
  await page.getByRole("button", { name: "Disconnect" }).first().click();
  await page.locator("[role=\"alertdialog\"]").getByRole("button", { name: "Disconnect" }).click();
  await expect(page.locator("button.lab-connection-row", { hasText: "Instagram" }).first()).toContainText("Not connected");

  await page.goto("/clients/northwind/settings");
  await expect(page.locator("button.lab-connection-row", { hasText: "Instagram" }).first()).toContainText("Connected");
  await expect(page.locator(".lab-content")).toContainText("@northwind.studio");

  // Phone 390px client review check
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/clients/harbor/content?view=reviews");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(2);
  expect(external).toEqual([]);
});

