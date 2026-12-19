import { test, expect } from "@playwright/test";

for (const width of [1440, 768, 390]) test(`identity entry at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  const signIn = page.getByRole("link", { name: "Continue to sign in", exact: true });
  await expect(signIn).toHaveAttribute("href", "/api/auth/login?returnTo=%2Fapp");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.getByRole("link", { name: "Create an account", exact: true }).click();
  await expect(page).toHaveURL(/\/signup\?returnTo=%2Fapp$/);
  await expect(page.getByRole("link", { name: "Continue to create account", exact: true })).toHaveAttribute(
    "href",
    "/api/auth/signup?returnTo=%2Fapp",
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/login\?returnTo=%2Fapp$/);
  await expect(page.getByRole("link", { name: "Continue to sign in", exact: true })).toHaveAttribute(
    "href",
    "/api/auth/login?returnTo=%2Fapp",
  );

  await page.goto("/auth-error?code=expired");
  await expect(page.getByRole("alert")).toContainText("expired");
  await expect(page.getByRole("link", { name: "Try again", exact: true })).toHaveAttribute("href", "/login");

  await page.goto("/login?returnTo=%2Fapp%2Ftasks");
  await expect(page.getByRole("link", { name: "Continue to sign in", exact: true })).toHaveAttribute(
    "href",
    "/api/auth/login?returnTo=%2Fapp%2Ftasks",
  );
  await page.screenshot({ path: `.artifacts/public-entry/public-login-${width}.png`, fullPage: true });
});
