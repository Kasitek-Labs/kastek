import { test, expect } from "@playwright/test";
import { signInSeeded } from "./helpers";

for (const [accent, route] of [
  ["ripple", "/growth/campaigns"],
  ["vessel", "/agency/overview"],
] as const) {
  test(`${accent} shell supports keyboard navigation`, async ({ page }) => {
    await signInSeeded(page);
    await page.goto("http://127.0.0.1:3024" + route);
    await expect(page.locator(".lab-content")).toBeVisible();
    const shell = page.locator(".kt-app");
    await expect(shell).toBeVisible();
    await expect(page.locator("body")).toHaveAttribute("data-accent", accent);
    const topbar = shell.locator(".kasitek-pilot-topbar");
    await expect(topbar).toBeVisible();
    expect(await topbar.evaluate(el => el.clientWidth === el.parentElement!.clientWidth)).toBe(true);
    expect(await topbar.locator(".kasitek-pilot-search-trigger").evaluate(el => el.clientWidth >= el.scrollWidth)).toBe(true);
    const sidebar = shell.locator(".kt-sidebar");
    await expect(sidebar).toBeVisible();
    for (const name of [/^Account$/, /^Workspace account$/, /^Switch organisation$/, /^Switch product, current/]) {
      const button = shell.getByRole("button", { name });
      await button.click();
      await expect(page.getByRole("menuitem").first()).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(button).toBeFocused();
    }
    await page.keyboard.press("Control+k");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const notifications = shell.getByRole("button", { name: /^Notifications/ });
    await notifications.click();
    await expect(page.getByRole("button", { name: "Close notifications" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(notifications).toBeFocused();
    await page.setViewportSize({ width: 390, height: 844 });
    const trigger = shell.locator(".kt-app-menu");
    await trigger.click();
    await expect(sidebar).toBeInViewport();
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    await expect(sidebar).not.toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test("product switcher renders approved brand marks in both themes", async ({ page }) => {
  await signInSeeded(page);
  await page.goto("http://127.0.0.1:3024/growth/campaigns");
  await page.getByRole("button", { name: "Switch product, current Ripple" }).click();
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: /Ripple/ })).toBeVisible();

  for (const brand of ["ripple", "vessel"]) {
    for (const theme of ["light", "dark"]) {
      const mark = menu.locator(`img[src="/${brand}/svg/${brand}-mark-on-${theme}.svg"]`);
      await expect(mark).toHaveCount(1);
      if (theme === "light") {
        await expect(mark).toBeVisible();
        expect(await mark.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
      } else {
        await expect(mark).toBeHidden();
      }
    }
  }

  await page.evaluate(() => {
    document.documentElement.classList.add("dark");
    document.documentElement.dataset.theme = "dark";
  });

  for (const brand of ["ripple", "vessel"]) {
    await expect(menu.locator(`img[src="/${brand}/svg/${brand}-mark-on-light.svg"]`)).toBeHidden();
    const mark = menu.locator(`img[src="/${brand}/svg/${brand}-mark-on-dark.svg"]`);
    await expect(mark).toBeVisible();
    expect(await mark.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  }
});

test("Vessel client workspace uses the Vessel shell and retains its client route", async ({ page }) => {
  await signInSeeded(page);
  await page.goto("http://127.0.0.1:3024/agency/clients/labs/overview");
  const sidebar = page.locator(".kt-sidebar").first();
  await expect(sidebar.locator('a[href="/agency/clients"]')).toBeVisible();
  await expect(page).toHaveURL(/clients\/labs\/overview$/);
  await expect(page.locator("body")).toHaveAttribute("data-accent", "vessel");
});
