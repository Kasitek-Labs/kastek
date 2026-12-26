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
  // Drafts only show the summary after the user sets a schedule.
  await expect(page.locator(".cs-summary-row")).toHaveCount(0);
  await composer.locator("#cs-time").fill("11:30");
  await expect(page.locator(".cs-summary-row")).toHaveCount(2);
  await expect(page.locator(".cs-preview-tab")).toHaveCount(2);
  await expect(page.locator(".cs-summary-row").filter({ hasText: "@fieldwork.coffee" })).toHaveCount(1);
  await expect(page.locator(".cs-summary-row").filter({ hasText: "Fieldwork Coffee Page" })).toHaveCount(1);
  await expect(page.locator(".cs-preview-panel")).toContainText("@fieldwork.coffee");
  await expect(page.locator(".cs-preview-panel")).toContainText("Fieldwork Coffee Page");

  // Removing one target removes it from every derived view.
  const fbCard = page.locator('.cs-target-card[data-account="Fieldwork Coffee Page"]');
  await fbCard.locator("summary").click();
  await fbCard.getByRole("button", { name: /Remove Fieldwork Coffee Page/ }).click();
  await expect(page.locator(".cs-target-card")).toHaveCount(1);
  await expect(page.locator(".cs-summary-row")).toHaveCount(1);
  await expect(page.locator(".cs-preview-tab")).toHaveCount(1);
  await expect(page.locator(".cs-preview-panel")).not.toContainText("Fieldwork Coffee Page");
  await expect(page.locator(".cs-summary-row")).toContainText("@fieldwork.coffee");
});

test("baseline defect fixed: a name-only Quick push resumes setup and never offers empty Review", async ({
  page,
}) => {
  await reset(page, "/growth/campaigns");
  await page.getByRole("button", { name: "New campaign" }).click();
  const dialog = page.locator('[role="dialog"]');
  await dialog.getByRole("button", { name: /Quick push/ }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByLabel("Campaign name").fill("Name only quick push");
  await dialog.getByRole("button", { name: "Save draft" }).click();

  // Partial setup saves the record and resumes at the first incomplete step.
  await expect(page).toHaveURL(/\/growth\/campaigns\/[^?]+\?resume=1/);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Pick where this will run");
  await expect(dialog.getByRole("button", { name: /Channels/ })).toHaveAttribute(
    "class",
    /bg-primary/,
  );

  let state = await page.evaluate(() => {
    const raw = localStorage.getItem("kasitek-lab:marketing:growth:labs");
    return raw ? JSON.parse(raw) : null;
  });
  const saved = state.campaigns.find((c: { name: string }) => c.name === "Name only quick push");
  expect(saved.setupComplete).toBe(false);
  expect(saved.setupStep).toBe("channels");
  expect(state.deliverables.filter((d: { campaignId: string }) => d.campaignId === saved.id)).toHaveLength(0);
  expect(state.delivery.attempts).toHaveLength(0);

  // No Review or Launch nav action exists, and manual deep links do not open an
  // empty review or launch surface.
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  const campaignUrl = page.url().replace(/\?.*$/, "");
  await expect(page.locator(".lab-content-nav")).not.toContainText("Review");
  await expect(page.locator(".lab-content-nav")).not.toContainText("Launch");
  await page.goto(campaignUrl + "?stage=Review");
  await expect(page.locator(".lab-content")).toContainText("Finish campaign setup before opening Review");
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  await page.goto(campaignUrl + "?stage=Launch");
  await expect(page.locator(".lab-content")).toContainText("Finish campaign setup before opening Launch");
  await expect(page.getByRole("button", { name: /Launch now/ })).toHaveCount(0);
});
