import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/api/session", route => route.fulfill({ status: 401, json: { error: { code: "SIGN_IN_REQUIRED", message: "Sign in to continue" } } }));
});

test("legacy appearance keys migrate into the agents namespace and map accents to shared accents", async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem("appearance-test-seeded")) return;
    localStorage.clear();
    localStorage.setItem("kasitek-theme", "dark");
    localStorage.setItem("kasitek-accent", "indigo");
    localStorage.setItem("kasitek-density", "compact");
    localStorage.setItem("kasitek-pref-reduce-motion", "1");
    sessionStorage.setItem("appearance-test-seeded", "1");
  });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("html")).toHaveAttribute("data-accent", "teal");
  await expect(page.locator("html")).toHaveAttribute("data-density", "compact");
  await expect(page.locator("html")).toHaveClass(/v-reduce-motion/);
  await expect(page.locator(".kt-design.agents-root").first()).toHaveAttribute("data-accent", "teal");
  expect(await page.evaluate(() => ({
    theme: localStorage.getItem("kasitek-agents-theme"),
    accent: localStorage.getItem("kasitek-agents-accent"),
    density: localStorage.getItem("kasitek-agents-density"),
    motion: localStorage.getItem("kasitek-agents-motion"),
    legacyTheme: localStorage.getItem("kasitek-theme"),
    legacyAccent: localStorage.getItem("kasitek-accent"),
    legacyDensity: localStorage.getItem("kasitek-density"),
    legacyMotion: localStorage.getItem("kasitek-pref-reduce-motion"),
  }))).toEqual({
    theme: "dark",
    accent: "teal",
    density: "compact",
    motion: "reduce",
    legacyTheme: null,
    legacyAccent: null,
    legacyDensity: null,
    legacyMotion: null,
  });

  // Legacy hue families map onto shared accents while shared keys win.
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem("kasitek-theme", "light");
    localStorage.setItem("kasitek-accent", "emerald");
  });
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.locator("html")).toHaveAttribute("data-accent", "vessel");
  expect(await page.evaluate(() => ({
    accent: localStorage.getItem("kasitek-agents-accent"),
    legacyAccent: localStorage.getItem("kasitek-accent"),
  }))).toEqual({ accent: "vessel", legacyAccent: null });
});

test("system appearance follows OS changes without replacing the saved preference", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("kasitek-agents-theme", "system"));
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  expect(await page.evaluate(() => localStorage.getItem("kasitek-agents-theme"))).toBe("system");
});
