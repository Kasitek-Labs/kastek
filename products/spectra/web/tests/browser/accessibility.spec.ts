import { expect, test, type Page } from "@playwright/test";
import { shot } from "./artifacts";
import { startDirectFixture } from "./direct-fixture";

async function signIn(page: Page, email: string, name: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Display name").fill(name);
  await page.getByRole("button", { name: "Continue to workspace" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

async function assertResponsiveAndNamed(page: Page, label: string): Promise<void> {
  const audit = await page.evaluate(() => {
    const doc = document.documentElement;
    const visible = (element: Element): boolean => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
    };
    const buttons = Array.from(document.querySelectorAll("button")).filter(visible);
    const unnamedButtons = buttons
      .filter((button) => {
        const name =
          button.getAttribute("aria-label")?.trim() ||
          button.getAttribute("title")?.trim() ||
          button.textContent?.trim() ||
          button.querySelector("img")?.getAttribute("alt")?.trim() ||
          "";
        return name.length === 0;
      })
      .map((button) => button.outerHTML.slice(0, 160));
    const unnamedInputs = Array.from(document.querySelectorAll("input, select, textarea"))
      .filter(visible)
      .filter((input) => {
        const id = input.getAttribute("id");
        const label = id ? document.querySelector(`label[for="${CSS.escape(id)}"]`) : input.closest("label");
        const name =
          input.getAttribute("aria-label")?.trim() ||
          input.getAttribute("title")?.trim() ||
          (label && label.textContent?.trim()) ||
          input.getAttribute("placeholder")?.trim() ||
          "";
        return name.length === 0 && input.getAttribute("type") !== "hidden";
      })
      .map((input) => input.outerHTML.slice(0, 160));
    const offenders = Array.from(document.querySelectorAll("body *"))
      .filter((element) => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && (rect.right > doc.clientWidth + 1 || rect.left < -1);
      })
      .slice(0, 8)
      .map((element) => `${element.tagName.toLowerCase()}.${String(element.className || "")} right=${Math.round(element.getBoundingClientRect().right)} width=${Math.round(element.getBoundingClientRect().width)}`);
    return {
      scrollWidth: Math.max(doc.scrollWidth, document.body.scrollWidth),
      clientWidth: doc.clientWidth,
      buttons: buttons.length,
      unnamedButtons,
      unnamedInputs,
      offenders,
    };
  });
  expect(
    audit.scrollWidth,
    `${label} horizontal overflow (${audit.scrollWidth} > ${audit.clientWidth}): ${audit.offenders.join(" | ")}`,
  ).toBeLessThanOrEqual(audit.clientWidth + 1);
  expect(audit.unnamedButtons, `${label} unnamed buttons`).toEqual([]);
  expect(audit.unnamedInputs, `${label} unnamed inputs`).toEqual([]);
}

test("managed UI remains responsive, keyboard accessible and fully named at mobile, tablet and desktop sizes", async ({ page }) => {
  const stamp = Date.now();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("heading", { level: 1 }).first().waitFor();
  await assertResponsiveAndNamed(page, "landing mobile");

  await signIn(page, `a11y.browser.${stamp}@example.com`, "Accessibility Browser");
  await page.waitForURL("**/overview");
  await page.locator("h1").first().waitFor();
  await page.waitForTimeout(250);
  await assertResponsiveAndNamed(page, "overview mobile");

  const pages = [
    "/runs",
    "/baselines",
    "/suites",
    "/profiles",
    "/plans",
    "/library",
    "/triage",
    "/captures",
    "/connections",
    "/targets",
    "/servers",
    "/settings",
  ];
  for (const path of pages) {
    await page.goto(path);
    await page.locator("h1, .page-head h1, .empty strong, .boot-screen").first().waitFor();
    await page.waitForTimeout(200);
    await assertResponsiveAndNamed(page, `${path} mobile`);
  }
  await page.goto("/connections");
  await page.getByRole("heading", { name: "Tools, MCP & web search" }).waitFor();
  await shot(page, "a11y-mobile-connections");

  await page.setViewportSize({ width: 820, height: 1180 });
  for (const path of ["/overview", "/profiles", "/plans", "/connections"]) {
    await page.goto(path);
    await page.locator("h1, .page-head h1").first().waitFor();
    await page.waitForTimeout(200);
    await assertResponsiveAndNamed(page, `${path} tablet`);
  }
  await shot(page, "a11y-tablet-profiles");

  await page.setViewportSize({ width: 1360, height: 900 });
  await page.goto("/overview");
  await page.locator("h1, .page-head h1").first().waitFor();
  await assertResponsiveAndNamed(page, "overview desktop");

  // Keyboard: focus search, open via Enter, move with arrows, close with Escape and restore focus.
  await page.locator(".search-trigger").focus();
  await page.keyboard.press("Enter");
  const palette = page.getByRole("dialog", { name: "Search Spectra" });
  await palette.waitFor();
  await expect
    .poll(async () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.getAttribute("aria-label") ?? ""))
    .toContain("Search pages");
  await page.keyboard.press("ArrowDown");
  await expect.poll(async () => palette.locator(".palette-item.active").count()).toBe(1);
  await page.keyboard.press("Escape");
  await expect(palette).toHaveCount(0);
  await expect.poll(async () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.className ?? "")).toContain("search-trigger");

  // Keyboard: Tab lands on interactive elements; modal moves focus inside and Escape restores focus.
  await page.keyboard.press("Tab");
  const tabbedTag = await page.evaluate(() => document.activeElement?.tagName ?? "");
  expect(["A", "BUTTON", "INPUT", "SELECT", "TEXTAREA"]).toContain(tabbedTag);
  await page.goto("/profiles");
  await page.getByRole("button", { name: "New profile" }).focus();
  await page.keyboard.press("Enter");
  const profileDialog = page.getByRole("dialog", { name: "New agent profile" });
  await profileDialog.waitFor();
  await expect
    .poll(async () => page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]'))))
    .toBe(true);
  await page.keyboard.press("Escape");
  await expect(profileDialog).toHaveCount(0);
  await expect.poll(async () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.textContent?.trim() ?? "")).toBe(
    "New profile",
  );
  await shot(page, "a11y-desktop-profiles");
});

test("direct UI remains responsive and named at mobile width with an active connection", async ({ page }) => {
  const fixture = await startDirectFixture({ workspaceName: "Mobile direct workspace", token: "mobile-direct-token" });
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/servers");
    await page.getByRole("heading", { name: "Connect a self-hosted Spectra server" }).waitFor();
    await assertResponsiveAndNamed(page, "servers mobile");
    await page.getByLabel("Display name (optional)").fill("Mobile direct");
    await page.getByLabel("Server URL").fill(fixture.baseUrl);
    await page.getByLabel("API token").fill(fixture.token);
    await page.getByRole("button", { name: "Test connection and open workspace" }).click();
    await page.waitForURL("**/direct");
    await page.getByRole("heading", { name: "Mobile direct workspace" }).waitFor();
    await page.waitForTimeout(250);
    await assertResponsiveAndNamed(page, "direct workspace mobile");

    for (const path of ["/direct/profiles", "/direct/plans", "/direct/connections", "/direct/connection", "/direct/results"]) {
      await page.goto(path);
      await page.locator("h1, .page-head h1, .page-head h2, .empty strong").first().waitFor();
      await page.waitForTimeout(250);
      await assertResponsiveAndNamed(page, `${path} mobile`);
    }
    await page.goto("/direct/profiles");
    await page.locator("h1").first().waitFor();
    await shot(page, "a11y-direct-mobile-profiles");
  } finally {
    await fixture.close();
  }
});
