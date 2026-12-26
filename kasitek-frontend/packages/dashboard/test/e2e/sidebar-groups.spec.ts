import { expect, test, type Page } from "@playwright/test";
import { signInSeeded } from "./helpers";

const DEMO = "http://127.0.0.1:3024";
const SIDEBAR_GROUPS_PREFIX = "kasitek-lab:sidebar-groups:v1:";

test.beforeEach(async ({ page }) => {
  await signInSeeded(page);
});

function sidebar(page: Page) {
  return page.locator(".kt-sidebar, .lab-sidebar").first();
}

function groupToggle(page: Page, name: string) {
  return sidebar(page).getByRole("button", { name, exact: true });
}

function navLink(page: Page, name: string) {
  // Collapsed groups hide their links from the accessibility tree; keep the
  // locator resolvable so focus-safety checks can assert the hidden link is
  // not focusable (visibility assertions still run on the same locator).
  return sidebar(page).getByRole("link", { name, exact: true, includeHidden: true });
}

async function canReceiveFocus(locator: ReturnType<Page["locator"]>) {
  return locator.evaluate((element) => {
    if (!(element instanceof HTMLElement)) return false;
    element.focus();
    return document.activeElement === element;
  });
}

test("group toggles support Enter and Space, hide links from focus, persist reload and expand for the active route", async ({
  page,
}) => {
  await page.goto(DEMO + "/growth/campaigns");
  const marketing = groupToggle(page, "Marketing");
  await expect(marketing).toHaveAttribute("aria-expanded", "true");
  const campaigns = navLink(page, "Campaigns");
  await expect(campaigns).toBeVisible();
  await expect(campaigns).toHaveAttribute("aria-current", "page");

  await marketing.focus();
  await page.keyboard.press("Enter");
  await expect(marketing).toHaveAttribute("aria-expanded", "false");
  await expect(campaigns).toBeHidden();
  expect(await canReceiveFocus(campaigns)).toBe(false);

  await marketing.focus();
  await page.keyboard.press("Space");
  await expect(marketing).toHaveAttribute("aria-expanded", "true");
  await expect(campaigns).toBeVisible();

  await marketing.click();
  await expect(marketing).toHaveAttribute("aria-expanded", "false");
  await page.reload();
  await expect(groupToggle(page, "Marketing")).toHaveAttribute("aria-expanded", "false");
  await expect(navLink(page, "Campaigns")).toBeHidden();

  await page.goto(DEMO + "/growth/content");
  await expect(groupToggle(page, "Marketing")).toHaveAttribute("aria-expanded", "true");
  const content = navLink(page, "Content");
  await expect(content).toBeVisible();
  await expect(content).toHaveAttribute("aria-current", "page");
});

test("group preferences are scoped by product and workspace", async ({ page }) => {
  await page.goto(DEMO + "/growth/campaigns");
  await groupToggle(page, "Home").click();
  await expect(groupToggle(page, "Home")).toHaveAttribute("aria-expanded", "false");

  const storageKeys = await page.evaluate(
    (prefix) => Object.keys(window.localStorage).filter((key) => key.startsWith(prefix)),
    SIDEBAR_GROUPS_PREFIX,
  );
  expect(storageKeys).toContain(`${SIDEBAR_GROUPS_PREFIX}growth:labs`);

  await page.getByRole("button", { name: "Switch organisation" }).first().click();
  await page.getByRole("menuitem", { name: /E2E Growth Second Workspace/ }).first().click();
  await expect(page.getByRole("button", { name: "Switch organisation" }).first()).toContainText(
    "E2E Growth Second Workspace",
  );
  await expect(groupToggle(page, "Home")).toHaveAttribute("aria-expanded", "true");
  await groupToggle(page, "Customer").click();
  await expect(groupToggle(page, "Customer")).toHaveAttribute("aria-expanded", "false");

  const switchedKeys = await page.evaluate(
    (prefix) => Object.keys(window.localStorage).filter((key) => key.startsWith(prefix)),
    SIDEBAR_GROUPS_PREFIX,
  );
  expect(switchedKeys).toContain(`${SIDEBAR_GROUPS_PREFIX}growth:e2e`);

  await page.getByRole("button", { name: "Switch organisation" }).first().click();
  await page.getByRole("menuitem", { name: /LABS ORG/ }).first().click();
  await expect(page.getByRole("button", { name: "Switch organisation" }).first()).toContainText(
    "LABS ORG",
  );
  await expect(groupToggle(page, "Home")).toHaveAttribute("aria-expanded", "false");
  await expect(groupToggle(page, "Customer")).toHaveAttribute("aria-expanded", "true");
});

test("Vessel and its client workspaces keep separate group preferences", async ({ page }) => {
  await page.goto(DEMO + "/agency/overview");
  await groupToggle(page, "Vessel").click();
  await expect(groupToggle(page, "Vessel")).toHaveAttribute("aria-expanded", "false");
  await page.reload();
  await expect(groupToggle(page, "Vessel")).toHaveAttribute("aria-expanded", "false");

  await page.goto(DEMO + "/agency/clients/harbor/overview");
  await expect(groupToggle(page, "Client")).toHaveAttribute("aria-expanded", "true");
  await groupToggle(page, "Client").click();
  await expect(groupToggle(page, "Client")).toHaveAttribute("aria-expanded", "false");
  await expect(groupToggle(page, "Marketing")).toHaveAttribute("aria-expanded", "true");
  await page.reload();
  await expect(groupToggle(page, "Client")).toHaveAttribute("aria-expanded", "false");

  await page.goto(DEMO + "/agency/overview");
  await expect(groupToggle(page, "Vessel")).toHaveAttribute("aria-expanded", "false");
});

test("corrupt or unavailable storage falls back to expanded groups without breaking toggles", async ({
  page,
}) => {
  await page.goto(DEMO + "/growth/campaigns");
  await page.evaluate((key) => {
    window.localStorage.setItem(key, "{not-json");
  }, `${SIDEBAR_GROUPS_PREFIX}growth:labs`);
  await page.reload();
  const home = groupToggle(page, "Home");
  await expect(home).toHaveAttribute("aria-expanded", "true");
  await home.click();
  await expect(groupToggle(page, "Home")).toHaveAttribute("aria-expanded", "false");

  await page.addInitScript((prefix) => {
    const getItem = Storage.prototype.getItem;
    const setItem = Storage.prototype.setItem;
    Storage.prototype.getItem = function (this: Storage, key: string) {
      if (key.startsWith(prefix)) throw new Error("storage blocked");
      return getItem.call(this, key);
    };
    Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
      if (key.startsWith(prefix)) throw new Error("storage blocked");
      return setItem.call(this, key, value);
    };
  }, SIDEBAR_GROUPS_PREFIX);
  await page.reload();
  await expect(groupToggle(page, "Home")).toHaveAttribute("aria-expanded", "true");
  await groupToggle(page, "Home").click();
  await expect(groupToggle(page, "Home")).toHaveAttribute("aria-expanded", "false");
  await page.reload();
  await expect(groupToggle(page, "Home")).toHaveAttribute("aria-expanded", "true");
});

test("mobile drawer and whole-sidebar collapse keep group controls and focus safe", async ({
  page,
}) => {
  await page.goto(DEMO + "/growth/campaigns");
  await expect(page.locator(".lab-content")).toBeVisible();
  test.skip((await page.locator(".kt-app").count()) === 0, "pilot shell required");

  const sidebarLocator = page.locator(".kt-sidebar");
  await page.setViewportSize({ width: 390, height: 844 });
  const trigger = page.locator(".kt-app-menu");
  await trigger.click();
  await expect(sidebarLocator).toBeInViewport();

  const marketing = groupToggle(page, "Marketing");
  await marketing.focus();
  await page.keyboard.press("Enter");
  await expect(marketing).toHaveAttribute("aria-expanded", "false");
  const campaigns = navLink(page, "Campaigns");
  await expect(campaigns).toBeHidden();
  expect(await canReceiveFocus(campaigns)).toBe(false);

  await marketing.focus();
  await page.keyboard.press("Space");
  await expect(marketing).toHaveAttribute("aria-expanded", "true");
  await expect(campaigns).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(sidebarLocator).not.toBeInViewport();

  await page.setViewportSize({ width: 1280, height: 800 });
  await sidebarLocator.locator(".kt-sidebar-toggle").click();
  await expect(sidebarLocator).toHaveAttribute("data-collapsed", "true");
  const groupToggles = sidebarLocator.locator(".kt-nav-group-toggle");
  expect(await groupToggles.count()).toBeGreaterThan(0);
  await expect(sidebarLocator.locator(".kt-nav-group-toggle:visible")).toHaveCount(0);
  expect(await canReceiveFocus(groupToggles.first())).toBe(false);
  const activeLink = sidebarLocator.locator('a[href="/growth/campaigns"]');
  await expect(activeLink).toBeVisible();
  await expect(activeLink).toHaveAttribute("aria-current", "page");

  await sidebarLocator.locator(".kt-sidebar-toggle").click();
  await expect(sidebarLocator).toHaveAttribute("data-collapsed", "false");
  await expect(groupToggle(page, "Marketing")).toHaveAttribute("aria-expanded", "true");

  // A desktop collapse must not remove group toggles from the narrow drawer:
  // the library ignores the collapsed prop while narrow.
  await sidebarLocator.locator(".kt-sidebar-toggle").click();
  await expect(sidebarLocator).toHaveAttribute("data-collapsed", "true");
  await page.setViewportSize({ width: 390, height: 844 });
  await trigger.click();
  await expect(sidebarLocator).toBeInViewport();
  await expect(sidebarLocator).toHaveAttribute("data-collapsed", "false");
  await expect(groupToggle(page, "Marketing")).toBeVisible();
});
