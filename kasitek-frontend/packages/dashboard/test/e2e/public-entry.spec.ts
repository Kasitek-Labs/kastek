import { expect, test, type Page } from "@playwright/test";

import { SESSION_KEY, mockStandaloneAuth } from "./helpers";

const NORMAL_DEMO = "http://127.0.0.1:3021";
const GROWTH = "http://127.0.0.1:3022";
const AGENCY = "http://127.0.0.1:3023";
const LAB_DEMO = "http://127.0.0.1:3024";

function watchRequests(page: Page) {
  const external: string[] = [];
  const api: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (!["127.0.0.1", "localhost"].includes(url.hostname)) external.push(request.url());
    if (url.pathname.startsWith("/api/")) api.push(request.url());
  });
  return { external, api };
}

test("Growth public entry, aliases, pricing and guarded deep links stay local", async ({
  page,
}) => {
  await mockStandaloneAuth(page);
  const requests = watchRequests(page);

  await page.goto(GROWTH + "/");
  await expect(page).toHaveURL(GROWTH + "/growth");
  await expect(page).toHaveTitle("Ripple by KasiTek — Marketing and customer management");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Stay close to");
  await expect(page.locator(".lab-pilot-app")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Get started" })).toHaveAttribute(
    "href",
    "/growth/signup",
  );
  await expect(page.getByRole("link", { name: /Sign in/ }).first()).toHaveAttribute(
    "href",
    "/growth/login",
  );
  await expect(page.getByRole("link", { name: "Pricing" }).first()).toHaveAttribute(
    "href",
    "/growth/pricing",
  );
  const footer = page.locator("footer");
  await expect(footer.getByRole("link", { name: "Pricing" })).toHaveAttribute(
    "href",
    "/growth/pricing",
  );
  await expect(footer.getByRole("link", { name: "Privacy" })).toHaveAttribute(
    "href",
    "https://kasitek.co.za/privacy-policy",
  );
  await expect(footer.getByRole("link", { name: "Terms" })).toHaveAttribute(
    "href",
    "https://kasitek.co.za/terms",
  );

  // Protected deep links land on the public entry without rendering private chrome.
  await page.goto(GROWTH + "/growth/campaigns");
  await expect(page).toHaveURL(GROWTH + "/growth");
  await expect(page.locator(".lab-pilot-app")).toHaveCount(0);

  await page.goto(GROWTH + "/pricing");
  await expect(page).toHaveURL(GROWTH + "/growth/pricing");
  await expect(page).toHaveTitle("Pricing | Ripple");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Plans for every stage.");

  const starter = page.locator('[data-plan="starter"]');
  const growth = page.locator('[data-plan="growth"]');
  const scale = page.locator('[data-plan="scale"]');
  await expect(starter).toContainText("R0");
  await expect(growth).toContainText("R499");
  await expect(scale).toContainText("R1,299");
  await expect(starter.locator("a")).toHaveAttribute("href", "/growth/signup?plan=starter");
  await expect(growth.locator("a")).toHaveAttribute(
    "href",
    "/growth/signup?plan=growth&cadence=monthly",
  );

  await page.getByRole("button", { name: "Annual" }).click();
  await expect(growth).toContainText("R415.83");
  await expect(growth).toContainText("R4,990 billed annually");
  await expect(growth).toContainText("Save R998 compared with twelve R499 payments.");
  await expect(scale).toContainText("R1,082.50");
  await expect(scale).toContainText("Save R2,598 compared with twelve R1,299 payments.");
  await expect(growth.locator("a")).toHaveAttribute(
    "href",
    "/growth/signup?plan=growth&cadence=annual",
  );
  await expect(starter.locator("a")).toHaveAttribute("href", "/growth/signup?plan=starter");

  // The selected offer survives the navigation into the signup entry.
  await growth.locator("a").click();
  await expect(page).toHaveURL(GROWTH + "/growth/signup?plan=growth&cadence=annual");
  await expect(page).toHaveTitle("Create account | Ripple");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Create your account.");
  await expect(page.getByText("Selected offer: Growth · Annual")).toBeVisible();

  // Reference aliases resolve inside the product prefix and show real auth screens.
  await page.goto(GROWTH + "/login");
  await expect(page).toHaveURL(GROWTH + "/growth/login");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Welcome back.");
  await expect(page.getByRole("link", { name: "Continue to sign in" })).toHaveAttribute(
    "href",
    "/api/auth/login?returnTo=%2Fgrowth%2Fcampaigns",
  );
  await page.goto(GROWTH + "/register");
  await expect(page).toHaveURL(GROWTH + "/growth/signup");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Create your account.");

  // Try demo hands off to the Demo host instead of entering simulation in the real app.
  await page.goto(GROWTH + "/growth");
  const growthTryDemo = page.getByRole("link", { name: "Try demo" });
  await expect(growthTryDemo).toHaveAttribute("href", NORMAL_DEMO + "/");
  await growthTryDemo.click();
  await expect(page).toHaveURL(NORMAL_DEMO + "/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Choose a workspace.");
  await page.getByRole("button", { name: "Try Ripple demo" }).click();
  await expect(page).toHaveURL(NORMAL_DEMO + "/growth/campaigns");
  await expect(page.locator(".lab-content h1")).toContainText("Campaigns");
  await expect(page.locator(".lab-pilot-app")).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), SESSION_KEY)).toBe(
    "user_enoch",
  );

  await page.goto(NORMAL_DEMO + "/growth");
  await expect(page).toHaveURL(NORMAL_DEMO + "/growth/campaigns");

  await page.goto(NORMAL_DEMO + "/growth/pricing");
  await expect(page).toHaveURL(NORMAL_DEMO + "/growth/pricing");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Plans for every stage.");
  await expect(page.getByRole("link", { name: /Open dashboard/ }).first()).toHaveAttribute(
    "href",
    "/growth/campaigns",
  );

  // The real standalone app stays signed out and never writes a simulation session.
  await page.goto(GROWTH + "/growth/pricing");
  await expect(page).toHaveURL(GROWTH + "/growth/pricing");
  await expect(page.getByRole("link", { name: /Open dashboard/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Sign in" }).first()).toHaveAttribute(
    "href",
    "/growth/login",
  );
  expect(await page.evaluate((key) => localStorage.getItem(key), SESSION_KEY)).toBeNull();

  expect(requests.external).toEqual([]);
  expect(requests.api.every((url) => url.startsWith(GROWTH))).toBe(true);
});

test("Agency public entry, separate pricing and aliases", async ({ page }) => {
  await mockStandaloneAuth(page);
  const requests = watchRequests(page);

  await page.goto(AGENCY + "/");
  await expect(page).toHaveURL(AGENCY + "/agency");
  await expect(page).toHaveTitle("E2E Workspace");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("A workspace for");
  await expect(page.locator(".lab-pilot-app")).toHaveCount(0);
  await expect(
    page.getByRole("img", {
      name: "Vessel client settings showing the client setup checklist and branding controls.",
    }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Create your agency" })).toHaveAttribute(
    "href",
    "/agency/signup",
  );
  await expect(page.getByRole("link", { name: "Create your account" })).toHaveAttribute(
    "href",
    "/agency/signup",
  );
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toHaveAttribute(
    "href",
    "/agency/login",
  );
  await expect(page.getByRole("link", { name: "Explore" })).toHaveAttribute(
    "href",
    "#possibilities",
  );
  await expect(page.getByRole("link", { name: "See how it works" })).toHaveAttribute(
    "href",
    "#possibilities",
  );

  await page.goto(AGENCY + "/agency/overview");
  await expect(page).toHaveURL(AGENCY + "/agency");
  await expect(page.locator(".lab-pilot-app")).toHaveCount(0);

  await page.goto(AGENCY + "/pricing");
  await expect(page).toHaveURL(AGENCY + "/agency/pricing");
  await expect(page).toHaveTitle("E2E Workspace");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Plans for your agency.");

  const studio = page.locator('[data-plan="studio"]');
  const partner = page.locator('[data-plan="partner"]');
  await expect(studio).toContainText("R299");
  await expect(partner).toContainText("R799");
  await expect(page.locator('[data-plan="scale"]')).toHaveCount(0);

  await page.getByRole("button", { name: "Annual" }).click();
  await expect(studio).toContainText("R249.17");
  await expect(studio).toContainText("R2,990 billed annually");
  await expect(studio).toContainText("Save R598 compared with twelve R299 payments.");
  await expect(partner).toContainText("R665.83");
  await expect(partner).toContainText("Save R1,598 compared with twelve R799 payments.");
  await expect(partner.locator("a")).toHaveAttribute(
    "href",
    "/agency/signup?plan=partner&cadence=annual",
  );

  await page.goto(AGENCY + "/login");
  await expect(page).toHaveURL(AGENCY + "/agency/login");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sign in to E2E Workspace.");
  await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
  await page.goto(AGENCY + "/register");
  await expect(page).toHaveURL(AGENCY + "/agency/signup");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Make it your business.");

  await page.goto(AGENCY + "/agency");
  const agencyTryDemo = page.getByRole("link", { name: "Try demo" });
  await expect(agencyTryDemo).toHaveAttribute("href", NORMAL_DEMO + "/");
  await agencyTryDemo.click();
  await expect(page).toHaveURL(NORMAL_DEMO + "/");
  await page.getByRole("button", { name: "Try Vessel demo" }).click();
  await expect(page).toHaveURL(NORMAL_DEMO + "/agency/overview");
  await expect(page.locator(".lab-content h1")).toContainText("Vessel Overview");

  expect(requests.external).toEqual([]);
  expect(requests.api.every((url) => url.startsWith(AGENCY))).toBe(true);
});

test("Demo chooser offers both products and seeded entry preserves an existing workspace", async ({
  page,
}) => {
  const requests = watchRequests(page);

  await page.goto(NORMAL_DEMO + "/");
  await expect(page).toHaveURL(NORMAL_DEMO + "/");
  await expect(page).toHaveTitle("Demo | KasiTek");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Choose a workspace.");

  const growthCard = page.locator('[data-product="growth"]');
  const agencyCard = page.locator('[data-product="agency"]');
  await expect(growthCard.locator("img")).toHaveAttribute(
    "src",
    "/images/public/growth-preview.jpg",
  );
  await expect(agencyCard.locator("img")).toHaveAttribute(
    "src",
    "/images/product/agency-preview.jpg",
  );
  await expect(growthCard.getByRole("button", { name: "Try Ripple demo" })).toBeVisible();
  await expect(growthCard.getByRole("link", { name: "Try Ripple signup" })).toHaveAttribute(
    "href",
    "/growth/signup",
  );
  await expect(growthCard.getByRole("link", { name: "Ripple pricing" })).toHaveAttribute(
    "href",
    "/growth/pricing",
  );
  await expect(agencyCard.getByRole("link", { name: "Vessel pricing" })).toHaveAttribute(
    "href",
    "/agency/pricing",
  );
  await expect(agencyCard.getByRole("link", { name: "Try Vessel signup" })).toHaveAttribute(
    "href",
    "/agency/signup",
  );

  // Existing workspace selection is not erased when entering the seeded demo.
  await page.evaluate(() => {
    localStorage.setItem("kasitek:selection:v1:growth:user_enoch", "e2e");
  });
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Choose a workspace.");
  await page.getByRole("button", { name: "Try Ripple demo" }).click();
  await expect(page).toHaveURL(NORMAL_DEMO + "/growth/campaigns");
  const switcher = page.getByRole("button", { name: "Switch organisation" }).first();
  await expect(switcher).toContainText("E2E Growth Second Workspace");
  expect(
    await page.evaluate(() => localStorage.getItem("kasitek:selection:v1:growth:user_enoch")),
  ).toBe("e2e");

  // Returning to the chooser offers resume for the existing session and membership.
  await page.goto(NORMAL_DEMO + "/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Choose a workspace.");
  await expect(page.getByRole("link", { name: "Resume Ripple" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Resume Vessel" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Try Ripple demo" })).toHaveCount(0);
  await page.getByRole("link", { name: "Resume Ripple" }).click();
  await expect(page).toHaveURL(NORMAL_DEMO + "/growth/campaigns");
  await expect(switcher).toContainText("E2E Growth Second Workspace");

  expect(requests.external).toEqual([]);
  expect(requests.api).toEqual([]);
});

test("Demo Lab explicitly returns to a fresh visitor and keeps Catalog guarded", async ({
  page,
}) => {
  await page.goto(LAB_DEMO + "/");
  await expect(page).toHaveURL(LAB_DEMO + "/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Choose a workspace.");

  await page.evaluate(() => {
    localStorage.setItem("kasitek:selection:v1:growth:user_enoch", "e2e");
  });
  await page.reload();
  await page.getByRole("button", { name: "Try Ripple demo" }).click();
  await expect(page).toHaveURL(LAB_DEMO + "/growth/campaigns");
  await expect(page.locator(".lab-content h1")).toContainText("Campaigns");
  expect(await page.evaluate((key) => localStorage.getItem(key), SESSION_KEY)).toBe(
    "user_enoch",
  );

  await page.evaluate(() => {
    localStorage.setItem("kasitek-lab:marketing:growth:labs", '{"sentinel":1}');
  });
  await page.goto(LAB_DEMO + "/");
  await expect(page.getByRole("link", { name: "Resume Ripple" })).toBeVisible();
  await page.getByRole("button", { name: "Fresh visitor" }).click();
  await expect(page.getByRole("button", { name: "Try Ripple demo" })).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), SESSION_KEY)).toBeNull();
  expect(
    await page.evaluate(() => localStorage.getItem("kasitek:sim-draft:onboarding:growth:user_enoch")),
  ).toBeNull();
  expect(
    await page.evaluate(() => localStorage.getItem("kasitek-lab:marketing:growth:labs")),
  ).toBe('{"sentinel":1}');

  // Signed-out Catalog deep links stay on the chooser without exposing Lab-only content.
  await page.goto(LAB_DEMO + "/growth/catalog");
  await expect(page).toHaveURL(LAB_DEMO + "/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Choose a workspace.");
  await expect(page.getByRole("heading", { name: "Catalog" })).toHaveCount(0);

  await page.goto(LAB_DEMO + "/catalog");
  await expect(page).toHaveURL(LAB_DEMO + "/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Choose a workspace.");
});
