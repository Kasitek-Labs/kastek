import { expect, test, type Page } from "@playwright/test";

import { signInSeeded } from "./helpers";
import { expectSelectedOption, selectVisibleOption } from "./select-controls";

const NORMAL_DEMO = "http://127.0.0.1:3021";
const LAB_DEMO = "http://127.0.0.1:3024";
const DEMO_PASSWORD = "kasi-demo-2026";
const SIM_STATE_KEY = "kasitek:sim-state:v2";
const MARKETING_KEY = "kasitek-lab:marketing:growth:labs";

test.use({ timezoneId: "America/New_York" });

async function readSimState(page: Page) {
  const raw = await page.evaluate((key) => window.localStorage.getItem(key), SIM_STATE_KEY);
  expect(raw).toBeTruthy();
  return JSON.parse(raw!) as {
    workspaces: Array<{ id: string; name: string; timezone?: string; ownerId?: string }>;
    clients: Array<{ id: string; name: string; workspaceId: string; timezone?: string }>;
  };
}

async function readMarketing(page: Page) {
  return page.evaluate((key) => {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  }, MARKETING_KEY);
}

async function chooseRadixOption(page: Page, triggerName: string, optionName: string) {
  const trigger = page.getByRole("combobox", { name: triggerName });
  await trigger.click();
  await page.getByRole("option", { name: optionName, exact: true }).click();
}

async function expectNoHorizontalOverflow(page: Page, label: string) {
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 820, height: 1180 },
    { width: 390, height: 844 },
    { width: 320, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow, `${label} at ${viewport.width}px`).toBeLessThanOrEqual(2);
    await expect(page.locator("vite-error-overlay")).toHaveCount(0);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test("Growth onboarding removes timezone prompts, detects the browser zone once and preserves saved changes", async ({
  page,
  browser,
}) => {
  await page.goto(LAB_DEMO + "/");
  await expect(
    page.getByRole("heading", { level: 1, name: "Choose a workspace." }),
  ).toBeVisible();
  await page.keyboard.press("Control+Shift+L");
  await expect(page.getByRole("heading", { name: "Lab controls" })).toBeVisible();
  await selectVisibleOption(
    page.getByRole("combobox", { name: "Scenario preset" }),
    "Blank account",
  );
  await page.getByRole("button", { name: "Apply scenario" }).click();
  await page.waitForURL((url) => url.pathname === "/growth/onboarding");

  await page.getByRole("button", { name: "For myself" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Set up your personal workspace." }),
  ).toBeVisible();
  await expect(page.getByLabel("Timezone", { exact: true })).toHaveCount(0);
  await expectNoHorizontalOverflow(page, "Growth personal onboarding");

  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "For an organization" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Set up your organization." }),
  ).toBeVisible();
  await expect(page.getByLabel("Timezone", { exact: true })).toHaveCount(0);
  await expectNoHorizontalOverflow(page, "Growth organization onboarding");

  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "For myself" }).click();
  await page.getByLabel("Display name", { exact: true }).fill("Zone Tester");
  await page.getByRole("button", { name: "Create personal workspace" }).click();
  await page.waitForURL((url) => url.pathname === "/growth/campaigns");

  let state = await readSimState(page);
  const workspace = state.workspaces.find((item) => item.name === "Zone Tester");
  expect(workspace?.timezone).toBe("America/New_York");

  await page.goto(LAB_DEMO + "/growth/workspace/settings");
  await expect(page.getByRole("combobox", { name: "Timezone" })).toContainText(
    "America/New_York",
  );
  await chooseRadixOption(page, "Timezone", "Asia/Tokyo");
  await page.getByRole("button", { name: "Save workspace" }).click();
  await expect
    .poll(async () => {
      const next = await readSimState(page);
      return next.workspaces.find((item) => item.name === "Zone Tester")?.timezone;
    })
    .toBe("Asia/Tokyo");

  await page.reload();
  await expect(page.getByRole("combobox", { name: "Timezone" })).toContainText("Asia/Tokyo");

  // Same saved records under a different browser timezone keep the saved workspace zone.
  const travelContext = await browser.newContext({
    storageState: await page.context().storageState(),
    timezoneId: "Europe/London",
  });
  const travelPage = await travelContext.newPage();
  await travelPage.goto(LAB_DEMO + "/growth/workspace/settings");
  await expect(travelPage.getByRole("combobox", { name: "Timezone" })).toContainText(
    "Asia/Tokyo",
  );
  await travelContext.close();
});

test("Agency onboarding and client setup remove timezone prompts, detect the browser zone and allow client settings changes", async ({
  page,
}) => {
  const email = "zone.agency@example.com";
  const password = "AgencyDemo2026!";

  await page.goto(NORMAL_DEMO + "/agency/signup");
  await page.getByLabel("Display name", { exact: true }).fill("Zone Agency");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await page.waitForURL(
    (url) => url.pathname === "/agency/verify" && url.searchParams.get("email") === email,
  );
  await page.getByRole("link", { name: "Open verification link" }).click();
  await page.waitForURL((url) => url.pathname === "/agency/onboarding");

  await expect(
    page.getByRole("heading", { level: 1, name: "Create your agency workspace." }),
  ).toBeVisible();
  await expect(page.getByLabel("Timezone", { exact: true })).toHaveCount(0);
  await expectNoHorizontalOverflow(page, "Agency onboarding details");
  await page.getByLabel("Agency name", { exact: true }).fill("Zone Creative");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();

  await expect(
    page.getByRole("heading", { level: 1, name: "Add your first client." }),
  ).toBeVisible();
  await expect(page.getByLabel("Reporting timezone")).toHaveCount(0);
  await expect(page.getByLabel("Timezone", { exact: true })).toHaveCount(0);
  await expectNoHorizontalOverflow(page, "Agency onboarding client");
  await page.getByLabel("Client name", { exact: true }).fill("Zone Client");
  await page.getByRole("button", { name: "Create agency", exact: true }).click();
  await page.waitForURL((url) => url.pathname === "/agency/overview");

  let state = await readSimState(page);
  const agencyWorkspace = state.workspaces.find((item) => item.name === "Zone Creative");
  expect(agencyWorkspace?.timezone).toBe("America/New_York");
  const firstClient = state.clients.find((item) => item.name === "Zone Client");
  expect(firstClient?.timezone).toBe("America/New_York");

  await page.goto(NORMAL_DEMO + "/agency/clients");
  await page.getByRole("button", { name: "New client" }).click();
  const addDialog = page.getByRole("dialog", { name: "Add client" });
  await expect(addDialog).toBeVisible();
  await expect(addDialog.getByLabel("Reporting timezone")).toHaveCount(0);
  await addDialog.getByLabel("Client name", { exact: true }).fill("Second Client");
  await addDialog.getByRole("button", { name: "Add client", exact: true }).click();
  await expect(addDialog).toHaveCount(0);
  state = await readSimState(page);
  expect(state.clients.find((item) => item.name === "Second Client")?.timezone).toBe(
    "America/New_York",
  );

  await page.goto(NORMAL_DEMO + "/agency/clients/zone-client/settings");
  await expect(page.locator(".lab-content")).toContainText("Zone Client");
  await chooseRadixOption(page, "Client timezone", "Europe/Berlin");
  await page.getByRole("button", { name: "Save timezone" }).click();
  await expect
    .poll(async () => {
      const next = await readSimState(page);
      return next.clients.find((item) => item.name === "Zone Client")?.timezone;
    })
    .toBe("Europe/Berlin");
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Client timezone" })).toContainText(
    "Europe/Berlin",
  );
});

test("Campaign scheduling defaults to the saved workspace zone, allows adjustment and preserves scheduled instants", async ({
  page,
}) => {
  await signInSeeded(page);
  await page.goto(NORMAL_DEMO + "/growth/workspace/settings");
  await chooseRadixOption(page, "Timezone", "Asia/Tokyo");
  await page.getByRole("button", { name: "Save workspace" }).click();
  await expect
    .poll(async () => {
      const next = await readSimState(page);
      return next.workspaces.find((item) => item.id === "labs")?.timezone;
    })
    .toBe("Asia/Tokyo");

  await page.goto(NORMAL_DEMO + "/growth/campaigns");
  await page.getByRole("button", { name: "New campaign" }).click();
  const dialog = page.getByRole("dialog").filter({ hasText: "New campaign" });
  await dialog.getByRole("button", { name: /Quick push/ }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByLabel("Campaign name").fill("Tokyo Schedule Test");
  await dialog.getByRole("button", { name: /Announcement/ }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.locator("label", { hasText: "Social post" }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await expectSelectedOption(
    dialog.getByRole("combobox", { name: "Campaign timezone" }),
    "Asia/Tokyo",
  );
  await expect(dialog.getByText("Workspace default")).toBeVisible();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByRole("button", { name: "Create campaign" }).click();
  await page.waitForURL(/\/growth\/campaigns\/[^/?]+\?stage=Content/);
  const campaignId = new URL(page.url()).pathname.split("/").pop()!;

  let marketing = await readMarketing(page);
  expect(marketing.campaigns.find((c: { id: string }) => c.id === campaignId).brief.timezone).toBe(
    "Asia/Tokyo",
  );

  await expect(page.getByLabel(/Time · Asia\/Tokyo/)).toBeVisible();
  await page.locator("#cs-shared-caption").fill("Scheduled timezone test post");
  await page.getByLabel("Target date").fill("2026-12-20");
  await page.getByLabel(/Time · Asia\/Tokyo/).fill("09:00");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect
    .poll(async () => {
      const next = await readMarketing(page);
      const item = next.deliverables.find(
        (entry: { campaignId: string }) => entry.campaignId === campaignId,
      );
      return `${item?.scheduledDate}:${item?.scheduledTime}`;
    })
    .toBe("2026-12-20:09:00");

  await page.goto(NORMAL_DEMO + `/growth/campaigns/${campaignId}?stage=Plan`);
  await page.getByRole("button", { name: "Edit brief" }).click();
  const editDialog = page.getByRole("dialog").filter({ hasText: "Edit campaign brief" });
  await editDialog.getByRole("button", { name: /Timing & link|Details/ }).click();
  const editCampaignZone = editDialog.getByRole("combobox", { name: "Campaign timezone" });
  await expectSelectedOption(editCampaignZone, "Asia/Tokyo");
  await selectVisibleOption(editCampaignZone, "America/New_York");
  await editDialog.getByRole("button", { name: /Review changes/ }).click();
  await editDialog.getByRole("button", { name: "Save brief" }).click();
  await expect(editDialog).toHaveCount(0);

  await expect
    .poll(async () => {
      const next = await readMarketing(page);
      const item = next.deliverables.find(
        (entry: { campaignId: string }) => entry.campaignId === campaignId,
      );
      return `${next.campaigns.find((c: { id: string }) => c.id === campaignId).brief.timezone}:${item?.scheduledDate}:${item?.scheduledTime}`;
    })
    .toBe("America/New_York:2026-12-19:19:00");

  await page.goto(NORMAL_DEMO + `/growth/campaigns/${campaignId}?stage=Launch`);
  await expect(page.locator(".lab-content")).toContainText("Schedule · America/New_York");
  const scheduleZone = page.getByRole("combobox", { name: "Schedule timezone" });
  await expectSelectedOption(scheduleZone, "America/New_York");
  await selectVisibleOption(scheduleZone, "Europe/Berlin");
  await expect(page.locator('input[type="datetime-local"]').first()).toHaveValue(
    "2026-12-20T01:00",
  );

  // Changing the workspace timezone later leaves the campaign's saved schedule zone untouched.
  await page.goto(NORMAL_DEMO + "/growth/workspace/settings");
  await chooseRadixOption(page, "Timezone", "Europe/London");
  await page.getByRole("button", { name: "Save workspace" }).click();
  await page.goto(NORMAL_DEMO + `/growth/campaigns/${campaignId}?stage=Plan`);
  await expect(page.locator(".lab-content")).toContainText("America/New_York");
  marketing = await readMarketing(page);
  const scheduled = marketing.deliverables.find(
    (entry: { campaignId: string }) => entry.campaignId === campaignId,
  );
  expect(`${scheduled.scheduledDate}:${scheduled.scheduledTime}`).toBe("2026-12-19:19:00");
});

test("Analytics buckets and displays dates in the saved workspace timezone", async ({ page }) => {
  await signInSeeded(page);
  await page.goto(NORMAL_DEMO + "/growth/workspace/settings");
  await chooseRadixOption(page, "Timezone", "America/Los_Angeles");
  await page.getByRole("button", { name: "Save workspace" }).click();

  await page.goto(NORMAL_DEMO + "/growth/analytics");
  await expect(page.locator(".lab-content")).toContainText("Dates and times in America/Los_Angeles");
  await page.evaluate((key) => {
    const raw = window.localStorage.getItem(key);
    if (!raw) throw new Error("Missing marketing state");
    const state = JSON.parse(raw) as {
      revision: number;
      delivery: { contacts: Array<{ id: string }> };
      deliverables: Array<{ id: string }>;
      outcomes: unknown[];
    };
    state.outcomes.unshift({
      id: "outcome_tz_bucket",
      kind: "click",
      contactId: state.delivery.contacts[0]!.id,
      deliverableId: state.deliverables[0]!.id,
      at: Date.parse("2026-12-07T03:30:00Z"),
      amountMinor: 0,
      reference: "LA-BUCKET-TEST",
      note: "Timezone bucket check",
    });
    state.revision += 1;
    window.localStorage.setItem(key, JSON.stringify(state));
  }, MARKETING_KEY);
  await page.reload();
  await expect(page.locator(".lab-content")).toContainText("LA-BUCKET-TEST");
  await expect(page.locator(".lab-content")).toContainText("06 Dec 2026, 19:30");

  await page.getByLabel("From").fill("2026-12-07");
  await expect(page.locator(".lab-content")).not.toContainText("LA-BUCKET-TEST");
  await page.getByLabel("From").fill("2026-12-06");
  await expect(page.locator(".lab-content")).toContainText("LA-BUCKET-TEST");
  await expect(page.locator(".lab-content")).toContainText("06 Dec 2026, 19:30");
});
