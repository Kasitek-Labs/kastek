import { expect, test } from "@playwright/test";
import { signInSeeded } from "./helpers";

test.beforeEach(async ({ page }) => {
  await signInSeeded(page);
});

test("Growth restores a selected membership and Agency uses its own client context", async ({ page }) => {
  await page.goto("/growth/workspace");
  const switcher = page.getByRole("button", { name: "Switch organisation" }).first();
  await expect(switcher).toContainText("LABS ORG");
  await switcher.click();
  await page.getByRole("menuitem", { name: /E2E Growth Second Workspace/ }).first().click();
  await expect(switcher).toContainText("E2E Growth Second Workspace");
  await page.reload();
  await expect(switcher).toContainText("E2E Growth Second Workspace");
  await page.goto("/agency/clients/harbor/overview");
  await expect(page.locator(".lab-content")).toContainText(/Harbor/i);
  await page.goto("/growth/workspace");
  await expect(switcher).toContainText("E2E Growth Second Workspace");
});

test("Agency overview never opens a Growth marketing store", async ({ page }) => {
  await page.goto("/agency/overview");
  await expect(page.locator(".lab-content")).toBeVisible();
  const keys = await page.evaluate(() => Object.keys(localStorage));
  expect(keys).toContain("kasitek-lab:marketing:agency:portfolio");
  expect(keys.some(key => key.startsWith("kasitek-lab:marketing:growth:"))).toBe(false);
});
