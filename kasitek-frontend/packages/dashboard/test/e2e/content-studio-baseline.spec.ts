import { test, expect, type Page } from "@playwright/test";
import { signInSeeded } from "./helpers";

// Baseline reproduction for the two defects recorded in the Content Studio plan.
// These run against the existing shared Marketing UI in Demo Lab and document the
// behaviour that the isolated Content Studio prototype replaces. When the legacy
// composer is retired in a later phase these assertions should be inverted.
test.use({ baseURL: "http://127.0.0.1:3024" });

test.beforeEach(async ({ page }) => {
  await signInSeeded(page);
});

async function reset(page: Page, path: string) {
  await page.goto(path);
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("kasitek-lab:marketing")) localStorage.removeItem(key);
    }
  });
  await page.reload();
  await expect(page.locator(".lab-content")).toBeVisible();
}

test("baseline defect: changing Channel leaves the previous publication destination selected", async ({
  page,
}) => {
  await reset(page, "/growth/content");
  await page.getByRole("button", { name: "Create content" }).first().click();
  await page.getByRole("button", { name: /Social post/ }).click();

  const destinations = page
    .locator("div")
    .filter({ has: page.getByText("Publication destinations", { exact: true }) })
    .last();
  const instagram = destinations.locator("label", { hasText: "Instagram" }).locator("input");
  const facebook = destinations.locator("label", { hasText: "Facebook" }).locator("input");

  await expect(instagram).toBeChecked();
  await expect(facebook).toBeChecked();

  await page.getByLabel("Channel").selectOption("Instagram");

  // The channel field now says Instagram, but Facebook remains a selected
  // publication destination and the preview still includes the Facebook card.
  await expect(instagram).toBeChecked();
  await expect(facebook).toBeChecked();
  await expect(page.locator(".editorial-columns")).toContainText("Facebook Page link card");
});

test("baseline defect: a name-only Quick push offers Review without content", async ({ page }) => {
  await reset(page, "/growth/campaigns");
  await page.getByRole("button", { name: "New campaign" }).click();
  const dialog = page.locator('[role="dialog"]');
  await dialog.getByRole("button", { name: /Quick push/ }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByLabel("Campaign name").fill("Name only quick push");
  await dialog.getByRole("button", { name: "Save draft" }).click();

  await expect(page.locator(".lab-content")).toBeVisible();
  await expect(page.locator(".lab-content")).toContainText("Name only quick push");
  // The draft has no message body or account, yet the Content stage is reached
  // with a Review action available and an empty composer surface.
  await expect(page.locator(".lab-content")).toContainText("Review");
  await expect(page.getByRole("button", { name: /Next · Review/ })).toBeVisible();
});
