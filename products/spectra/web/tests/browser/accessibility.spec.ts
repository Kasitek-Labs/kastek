import { expect, test, type Page } from "@playwright/test";
import { shot } from "./artifacts";
import { signIn } from "./auth";
import { startDirectFixture } from "./direct-fixture";
import { pairFixture, signInForDirect } from "./direct-pairing";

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
        const id = button.getAttribute("id");
        const label = id ? document.querySelector(`label[for="${CSS.escape(id)}"]`) : button.closest("label");
        const labelledBy = (button.getAttribute("aria-labelledby") ?? "")
          .split(/\s+/)
          .filter(Boolean)
          .map((ref) => document.getElementById(ref)?.textContent ?? "")
          .join(" ");
        const name =
          button.getAttribute("aria-label")?.trim() ||
          labelledBy.trim() ||
          button.getAttribute("title")?.trim() ||
          label?.textContent?.trim() ||
          button.textContent?.trim() ||
          button.querySelector("img")?.getAttribute("alt")?.trim() ||
          "";
        return name.length === 0;
      })
      .map((button) => button.outerHTML.slice(0, 160));
    const unnamedInputs = Array.from(document.querySelectorAll("input, select, textarea"))
      .filter(visible)
      .filter((input) => {
        if (input.getAttribute("aria-hidden") === "true") return false;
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
    "/environments",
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

  // Mobile navigation uses the shared Radix Sheet: focus moves inside, the
  // background is hidden from assistive technology, Escape restores focus.
  await page.goto("/overview");
  await page.locator("h1").first().waitFor();
  const menuTrigger = page.getByRole("button", { name: "Open navigation" });
  await menuTrigger.focus();
  await page.keyboard.press("Enter");
  const navSheet = page.getByRole("dialog", { name: "Navigation" });
  await navSheet.waitFor();
  await expect
    .poll(async () => page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]'))))
    .toBe(true);
  expect(
    await page.evaluate(() =>
      Boolean(document.querySelector(".spectra-console-root")?.closest('[aria-hidden="true"]')),
    ),
  ).toBe(true);
  await expect(navSheet.getByRole("button", { name: "Close" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(navSheet).toHaveCount(0);
  await expect
    .poll(async () => page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? ""))
    .toBe("Open navigation");

  await page.goto("/connections");
  await page.getByRole("heading", { name: "Tools, MCP & web search" }).waitFor();
  await shot(page, "a11y-mobile-connections");

  await page.setViewportSize({ width: 820, height: 1180 });
  for (const path of ["/overview", "/profiles", "/plans", "/connections", "/environments"]) {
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

  // Approved responsive breakpoints and a 200% zoom equivalent (half viewport).
  for (const [width, height, label] of [
    [320, 640, "320"],
    [768, 1024, "768"],
    [1024, 768, "1024"],
    [1440, 900, "1440"],
    [680, 450, "200%-zoom"],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const path of ["/overview", "/runs", "/connections"]) {
      await page.goto(path);
      await page.locator("h1, .page-head h1").first().waitFor();
      await page.waitForTimeout(150);
      await assertResponsiveAndNamed(page, `${path} ${label}`);
    }
  }
  await page.setViewportSize({ width: 1360, height: 900 });

  // Console follows system light/dark and reduced-motion media preferences.
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await page.goto("/overview");
  await page.locator("h1").first().waitFor();
  const mediaState = await page.evaluate(() => {
    const root = document.querySelector<HTMLElement>(
      ".kt-design:not([data-shared-design-portal-root])",
    );
    return {
      mode: root?.dataset.mode,
      motion: root?.dataset.motion,
      htmlTheme: document.documentElement.dataset.theme,
    };
  });
  await page.evaluate(() => localStorage.setItem("kasitek-spectra-theme", "system"));
  await page.reload();
  await page.locator("h1").first().waitFor();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const root = document.querySelector<HTMLElement>(
          ".kt-design:not([data-shared-design-portal-root])",
        );
        return {
          mode: root?.dataset.mode,
          motion: root?.dataset.motion,
          htmlTheme: document.documentElement.dataset.theme,
        };
      }),
    )
    .toEqual({ mode: "light", motion: "reduce", htmlTheme: "light" });
  expect(mediaState.htmlTheme === "light" || mediaState.htmlTheme === "dark").toBe(true);
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "no-preference" });
  await page.evaluate(() => localStorage.removeItem("kasitek-spectra-theme"));
  await page.reload();
  await page.locator("h1").first().waitFor();

  // Keyboard: focus search, open via Enter, move with arrows, close with Escape and restore focus.
  await page.locator(".search-trigger").focus();
  await page.keyboard.press("Enter");
  const palette = page.getByRole("dialog", { name: "Search Spectra" });
  await palette.waitFor();
  await expect
    .poll(async () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.getAttribute("aria-label") ?? ""))
    .toContain("Search pages");
  await page.keyboard.press("ArrowDown");
  await expect.poll(async () => palette.locator('[role="option"][aria-selected="true"]').count()).toBe(1);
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
    const { workspaceId } = await signInForDirect(page);
    await page.goto("/servers");
    await page.getByRole("heading", { name: "Pair a Spectra evaluation server" }).waitFor();
    await assertResponsiveAndNamed(page, "servers mobile");
    await pairFixture(page, fixture, { name: "Mobile direct", workspaceId });
    await page.getByRole("heading", { name: "Mobile direct workspace" }).waitFor();
    await page.waitForTimeout(250);
    await assertResponsiveAndNamed(page, "direct workspace mobile");

    for (const path of [
      "/direct",
      "/direct/profiles",
      "/direct/plans",
      "/direct/connections",
      "/direct/connection",
      "/direct/results",
      "/direct/suites",
      "/direct/targets",
      "/direct/library",
      "/direct/triage",
      "/direct/captures",
      "/direct/environments",
    ]) {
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
