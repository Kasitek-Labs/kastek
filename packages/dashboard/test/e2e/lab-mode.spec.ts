import { test, expect, type Page } from "@playwright/test";
import { mockStandaloneAuth, signInSeeded } from "./helpers";

const NORMAL_DEMO = "http://127.0.0.1:3021";
const GROWTH = "http://127.0.0.1:3022";
const AGENCY = "http://127.0.0.1:3023";
const LAB_DEMO = "http://127.0.0.1:3024";

test.beforeEach(async ({ page }) => {
  await signInSeeded(page);
});

async function expectNoLabControlsOrCatalogNavigation(page: Page) {
  const sidebar = page.locator(".kt-sidebar").first();
  await expect(sidebar).toBeVisible();
  await expect(sidebar.getByRole("button", { name: "Lab", exact: true })).toHaveCount(0);
  await expect(sidebar.getByRole("link", { name: "Catalog", exact: true })).toHaveCount(0);
  await expect(page.locator(".lab-panel-trigger")).toHaveCount(0);

  await page.keyboard.press("Control+Shift+L");
  await page.waitForTimeout(200);
  await expect(page.getByRole("heading", { name: "Lab controls" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Component catalog" })).toHaveCount(0);

  await page.keyboard.press("Control+K");
  const palette = page.getByRole("dialog");
  await expect(palette).toBeVisible();
  await expect(palette.getByText("Component catalog")).toHaveCount(0);
  await expect(palette.getByText("Catalog", { exact: true })).toHaveCount(0);
  await expect(palette.getByText(/catalog/i)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(palette).toHaveCount(0);
}

test("Standalone Growth ignores Lab mode and hides Lab and Catalog", async ({ page }) => {
  await mockStandaloneAuth(page, { growth: "signed-in" });
  await page.goto(GROWTH + "/");
  await expect(page).toHaveURL(GROWTH + "/growth/campaigns");
  await expect(page.locator(".lab-content h1")).toContainText("Campaigns");
  await expectNoLabControlsOrCatalogNavigation(page);

  await page.goto(GROWTH + "/growth/catalog");
  await expect(page).toHaveURL(GROWTH + "/growth/campaigns");
  await expect(page.locator(".lab-content h1")).not.toHaveText("Catalog");

  await page.goto(GROWTH + "/catalog");
  await expect(page).toHaveURL(GROWTH + "/growth/campaigns");

  // Standalone Growth enforces a strict canonical route allowlist; foreign Agency routes
  // stay 404 without exposing Catalog or Lab controls, and Home returns to Campaigns.
  await page.goto(GROWTH + "/agency/catalog");
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Catalog" })).toHaveCount(0);
  await expect(page.locator(".lab-panel-trigger")).toHaveCount(0);
  await page.keyboard.press("Control+Shift+L");
  await expect(page.getByRole("heading", { name: "Lab controls" })).toHaveCount(0);
  await page.getByRole("link", { name: "Home" }).click();
  await expect(page).toHaveURL(GROWTH + "/growth/campaigns");

  await page.goto(GROWTH + "/growth/workspace/settings?section=appearance");
  await expect(page.locator(".lab-content h1")).toHaveText("Settings");
  await expect(page.locator(".lab-content")).toContainText("Appearance");
  await expect(page.locator(".lab-content")).toContainText("Colour mode");
  await expect(page.locator(".lab-content")).toContainText("Accent");
  await expect(page.getByRole("heading", { name: "Lab controls" })).toHaveCount(0);
});

test("Standalone Agency hides Lab, Catalog and direct catalog URLs", async ({ page }) => {
  await mockStandaloneAuth(page, { agency: "signed-in" });
  await page.goto(AGENCY + "/");
  await expect(page).toHaveURL(AGENCY + "/agency/overview");
  await expect(page.locator(".lab-content h1")).toContainText("Vessel Overview");
  await expectNoLabControlsOrCatalogNavigation(page);

  await page.goto(AGENCY + "/agency/catalog");
  await expect(page).toHaveURL(AGENCY + "/agency/overview");
  await expect(page.locator(".lab-content h1")).not.toHaveText("Catalog");

  await page.goto(AGENCY + "/catalog");
  await expect(page).toHaveURL(AGENCY + "/agency/overview");

  await page.goto(AGENCY + "/growth/catalog");
  await expect(page).toHaveURL(AGENCY + "/agency/overview");
});

test("Normal combined demo hides Lab controls and Catalog including direct URLs", async ({ page }) => {
  await page.goto(NORMAL_DEMO + "/growth/campaigns");
  await expect(page.locator(".lab-content h1")).toContainText("Campaigns");
  await expectNoLabControlsOrCatalogNavigation(page);
  await expect(page.locator("html")).not.toHaveAttribute("data-lab-controls", /.*/);

  await page.goto(NORMAL_DEMO + "/growth/catalog");
  await expect(page).toHaveURL(NORMAL_DEMO + "/growth/campaigns");
  await expect(page.locator(".lab-content h1")).not.toHaveText("Catalog");

  await page.goto(NORMAL_DEMO + "/agency/catalog");
  await expect(page).toHaveURL(NORMAL_DEMO + "/agency/overview");
  await expect(page.locator(".lab-content h1")).toContainText("Vessel Overview");
  await expectNoLabControlsOrCatalogNavigation(page);

  await page.goto(NORMAL_DEMO + "/catalog");
  await expect(page).toHaveURL(NORMAL_DEMO + "/growth/campaigns");

  await page.goto(NORMAL_DEMO + "/growth/workspace/settings?section=appearance");
  await expect(page.locator(".lab-content")).toContainText("Colour mode");
  await expect(page.locator(".lab-content")).toContainText("Accent");
});

test("Demo Lab mode exposes intact catalog only through Lab panel for both products", async ({ page }) => {
  await page.goto(LAB_DEMO + "/growth/campaigns");
  await expect(page.locator(".lab-content h1")).toContainText("Campaigns");

  // Lab and Catalog stay out of the main sidebar and command palette in Lab mode too.
  const sidebar = page.locator(".kt-sidebar").first();
  await expect(sidebar.getByRole("button", { name: "Lab", exact: true })).toHaveCount(0);
  await expect(sidebar.getByRole("link", { name: "Catalog", exact: true })).toHaveCount(0);
  await page.keyboard.press("Control+K");
  const palette = page.getByRole("dialog");
  await expect(palette).toBeVisible();
  await expect(palette.getByText("Component catalog")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(palette).toHaveCount(0);

  await page.keyboard.press("Control+Shift+L");
  await expect(page.getByRole("heading", { name: "Lab controls" })).toBeVisible();
  await page.getByRole("button", { name: "Component catalog" }).click();
  await expect(page).toHaveURL(LAB_DEMO + "/growth/catalog");
  await expect(page.locator(".lab-content h1")).toHaveText("Catalog");
  await expect(page.locator(".lab-content")).toContainText("Colour tokens");
  await expect(page.locator(".lab-content")).toContainText("Buttons");

  await page.goto(LAB_DEMO + "/agency/overview");
  await expect(page.locator(".lab-content h1")).toContainText("Vessel Overview");
  await page.keyboard.press("Control+Shift+L");
  await expect(page.getByRole("heading", { name: "Lab controls" })).toBeVisible();
  await page.getByRole("button", { name: "Component catalog" }).click();
  await expect(page).toHaveURL(LAB_DEMO + "/agency/catalog");
  await expect(page.locator(".lab-content h1")).toHaveText("Catalog");

  await page.goto(LAB_DEMO + "/catalog");
  await expect(page).toHaveURL(LAB_DEMO + "/growth/catalog");
  await expect(page.locator(".lab-content h1")).toHaveText("Catalog");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(LAB_DEMO + "/growth/catalog");
  await expect(page.locator(".lab-content h1")).toHaveText("Catalog");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(2);
});

test("the workspace reset requires confirmation in Growth Lab and stays out of Agency", async ({ page }) => {
  await page.goto(LAB_DEMO + "/growth/inbox");
  await expect(page.locator(".lab-content")).toBeVisible();
  await page.keyboard.press("Control+Shift+L");
  const reset = page.locator(".lab-lab-row").filter({ hasText: "Demo data" }).getByRole("button", { name: "Reset" });
  await reset.click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("LABS ORG");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await reset.click();
  await dialog.getByRole("button", { name: "Reset" }).click();
  await expect(page.getByText("Demo data reset.", { exact: true })).toBeVisible();
  await page.goto(LAB_DEMO + "/agency/overview");
  await expect(page.locator(".lab-content")).toBeVisible();
  await page.keyboard.press("Control+Shift+L");
  await expect(page.getByRole("heading", { name: "Lab controls" })).toBeVisible();
  await expect(reset).toHaveCount(0);
});
