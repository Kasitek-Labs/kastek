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

test("shared Content Studio requires explicit targets and derives preview, summary and delivery from them", async ({
  page,
}) => {
  await reset(page, "/growth/content");
  await page.getByRole("button", { name: "Create content" }).first().click();
  await page.getByRole("button", { name: /Social post/ }).click();

  const composer = page.getByRole("region", { name: "Content composer" });
  await expect(composer).toBeVisible();

  const instagram = page.getByRole("checkbox", { name: "Instagram @fieldwork.coffee" });
  const roastery = page.getByRole("checkbox", { name: "Instagram @fieldwork.roastery" });
  const facebook = page.getByRole("checkbox", { name: "Facebook Page Fieldwork Coffee Page" });

  // No destination is selected implicitly; the preview and delivery summary are empty.
  await expect(instagram).not.toBeChecked();
  await expect(roastery).not.toBeChecked();
  await expect(facebook).not.toBeChecked();
  await expect(page.locator(".cs-preview-empty")).toContainText(
    "Select an account to preview its post.",
  );
  await expect(page.locator(".cs-summary-row")).toHaveCount(0);

  // Selection drives the target cards, summary rows and previews together.
  await instagram.check();
  await facebook.check();
  await expect(page.locator(".cs-target-card")).toHaveCount(2);
  await expect(page.locator(".cs-summary-row")).toHaveCount(2);
  await expect(page.locator(".cs-preview-tab")).toHaveCount(2);
  await expect(page.locator(".cs-summary-row").filter({ hasText: "@fieldwork.coffee" })).toHaveCount(1);
  await expect(page.locator(".cs-summary-row").filter({ hasText: "Fieldwork Coffee Page" })).toHaveCount(1);
  await expect(page.locator(".cs-preview-panel")).toContainText("@fieldwork.coffee");
  await expect(page.locator(".cs-preview-panel")).toContainText("Fieldwork Coffee Page");

  // Removing one target removes it from every derived view.
  await page
    .locator('.cs-target-card[data-account="Fieldwork Coffee Page"]')
    .getByRole("button", { name: /Remove Fieldwork Coffee Page/ })
    .click();
  await expect(page.locator(".cs-target-card")).toHaveCount(1);
  await expect(page.locator(".cs-summary-row")).toHaveCount(1);
  await expect(page.locator(".cs-preview-tab")).toHaveCount(1);
  await expect(page.locator(".cs-preview-panel")).not.toContainText("Fieldwork Coffee Page");
  await expect(page.locator(".cs-summary-row")).toContainText("@fieldwork.coffee");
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
