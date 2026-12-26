import { test, expect } from "@playwright/test";
import { parseDesignPilotFlag } from "../../src/shared/design/pilot-flag";
import { signInSeeded } from "./helpers";

function pilotEnabled(flag: string) {
  return flag === "VITE_RIPPLE_DESIGN_PILOT"
    ? parseDesignPilotFlag(process.env[flag])
    : process.env[flag] === "1";
}

for (const [accent, route, flag] of [
  ["ripple", "/growth/campaigns", "VITE_RIPPLE_DESIGN_PILOT"],
  ["vessel", "/agency/overview", "VITE_VESSEL_DESIGN_PILOT"],
] as const) {
  test(`${accent} shell respects its own flag and supports keyboard navigation`, async ({ page }) => {
    await signInSeeded(page);
    await page.goto("http://127.0.0.1:3024" + route);
    await expect(page.locator(".lab-content")).toBeVisible();
    const shell = page.locator(".kt-app");
    if (!pilotEnabled(flag)) {
      await expect(page.locator(".lab-shell")).toBeVisible();
      await expect(shell).toHaveCount(0);
      await expect(page.locator("body")).not.toHaveClass(/kt-design/);
      return;
    }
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

test("Vessel client workspace uses the Vessel shell and retains its client route", async ({ page }) => {
  await signInSeeded(page);
  await page.goto("http://127.0.0.1:3024/agency/clients/labs/overview");
  const enabled = pilotEnabled("VITE_VESSEL_DESIGN_PILOT");
  const sidebar = page.locator(enabled ? ".kt-sidebar" : ".lab-sidebar").first();
  await expect(sidebar.locator('a[href="/agency/clients"]')).toBeVisible();
  await expect(page).toHaveURL(/clients\/labs\/overview$/);
  if (enabled) await expect(page.locator("body")).toHaveAttribute("data-accent", "vessel");
});
