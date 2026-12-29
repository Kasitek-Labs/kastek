import { test, expect } from "@playwright/test";
import { signIn } from "./auth";

test("overview keeps run setup behind New run", async ({ page }) => {
  await signIn(page, `overview.${Date.now()}@example.com`, "Overview");
  await page.waitForURL("**/overview");
  await expect(page.getByRole("heading", { name: "Recent runs" })).toBeVisible();
  await expect(page.locator("main form")).toHaveCount(0);
  await expect(page.getByText("No runs yet", { exact: true })).toBeVisible();
  for (const width of [1360, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `/tmp/spectra-overview-${width}.png` });
  }
  await page.getByRole("button", { name: "New run", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "New run" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "New run" })).toHaveCount(0);
  await page.goto("/chat");
  await expect(page.getByText("No chat subjects available", { exact: true })).toBeVisible();
  await expect(page.getByText(/Sample agent/)).toHaveCount(0);
});
