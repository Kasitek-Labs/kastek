import { expect, test } from "@playwright/test";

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
