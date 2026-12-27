import { test, expect, type Page } from "@playwright/test";
import { mockStandaloneAuth, signInSeeded } from "./helpers";
import { selectVisibleOption } from "./select-controls";

const NORMAL_DEMO = "http://127.0.0.1:3021";
const GROWTH = "http://127.0.0.1:3022";
const AGENCY = "http://127.0.0.1:3023";
const LAB_DEMO = "http://127.0.0.1:3024";

test.beforeEach(async ({ page }) => {
  await signInSeeded(page);
});

function watchExternal(page: Page) {
  const urls: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (!["127.0.0.1", "localhost"].includes(url.hostname)) urls.push(request.url());
  });
  return urls;
}

async function expectNoLabControls(page: Page) {
  await expect(page.locator(".lab-panel-trigger")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Simulation/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Assistant" })).toHaveCount(0);
}

test("VT03 route and role matrix keeps Lab controls off normal hosts and preserves role boundaries", async ({
  page,
}) => {
  const external = watchExternal(page);
  // Normal Demo owner sees Content Studio and Campaigns without Lab simulation controls.
  await page.goto(NORMAL_DEMO + "/growth/content");
  await expect(page.locator(".lab-content h1")).toHaveText("Content Studio");
  await expectNoLabControls(page);
  await expect(page.locator(".lab-content-nav")).toContainText("Publishing");
  await page.goto(NORMAL_DEMO + "/growth/campaigns");
  await expect(page.locator(".lab-content h1")).toHaveText("Campaigns");
  await expectNoLabControls(page);

  // Standalone Growth signed-in host uses the same shared route without Lab controls.
  await mockStandaloneAuth(page, { growth: "signed-in" });
  await page.goto(GROWTH + "/growth/content");
  await expect(page.locator(".lab-content h1")).toHaveText("Content Studio");
  await expectNoLabControls(page);
  await page.goto(GROWTH + "/growth/campaigns");
  await expect(page.locator(".lab-content h1")).toHaveText("Campaigns");
  await expectNoLabControls(page);

  // Standalone Agency signed-in host uses the shared Vessel shell without Lab controls.
  await mockStandaloneAuth(page, { agency: "signed-in" });
  await page.goto(AGENCY + "/agency/overview");
  await expect(page.locator(".lab-content h1")).toContainText("Vessel Overview");
  await expectNoLabControls(page);

  // Demo Lab owner can switch to editor and edit, while reviewer is read-only.
  await page.goto(LAB_DEMO + "/growth/content");
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("kasitek-lab:marketing")) localStorage.removeItem(key);
    }
  });
  await page.reload();
  await expect(page.locator(".lab-content h1")).toHaveText("Content Studio");
  await page.getByRole("button", { name: "Simulation · owner" }).click();
  await selectVisibleOption(page.locator(".marketing-sheet").getByLabel("Act as"), "editor");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "New content" })).toBeVisible();
  await expect(page.locator(".lab-content-nav")).toContainText("Publishing");
  await page.getByRole("button", { name: "Simulation · editor" }).click();
  await selectVisibleOption(page.locator(".marketing-sheet").getByLabel("Act as"), "reviewer");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "New content" })).toHaveCount(0);
  await expect(page.locator(".lab-content-nav")).not.toContainText("Publishing");
  await expect(page.locator(".lab-content-nav")).toContainText("Reviews");
  expect(external).toEqual([]);
});

test("VT04 Content Studio and campaign screens fit 320/390/820/1440 in light and dark themes", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.goto(LAB_DEMO + "/growth/content");
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("kasitek-lab:marketing")) localStorage.removeItem(key);
    }
  });
  await page.reload();
  await expect(page.locator(".lab-content")).toBeVisible();

  const routes: Array<[string, string]> = [
    [LAB_DEMO + "/growth/content", "Content Studio"],
    [LAB_DEMO + "/growth/campaigns", "Campaigns"],
    [LAB_DEMO + "/growth/campaigns/camp_vip_refill?stage=Audience", "VIP Monthly Loyalty & Refill Club"],
    [LAB_DEMO + "/growth/campaigns/camp_alwayson_leads?stage=Rules", "Always-On Meta & Google Lead Gen"],
    [LAB_DEMO + "/growth/campaigns/camp_alwayson_leads?stage=Plan", "Always-On Meta & Google Lead Gen"],
  ];
  for (const theme of ["light", "dark"] as const) {
    await page.evaluate((value) => localStorage.setItem("kasitek-dashboard-theme", value), theme);
    for (const [width, height] of [
      [320, 700],
      [390, 844],
      [820, 1180],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width, height });
      for (const [url, heading] of routes) {
        await page.goto(url);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await expect(page.locator(".lab-content h1")).toContainText(heading);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(overflow, `${url} at ${width} in ${theme}`).toBeLessThanOrEqual(2);
      }
    }
  }

  // Keyboard dialog focus return on the campaign operations surface.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(LAB_DEMO + "/growth/campaigns/camp_vip_refill?stage=Audience");
  const growth = page.getByLabel("Allow dynamic growth after review");
  await growth.focus();
  await page.keyboard.press("Space");
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(growth).toBeFocused();
});
