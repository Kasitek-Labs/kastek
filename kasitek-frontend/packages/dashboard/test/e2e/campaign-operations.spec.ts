import { test, expect, type Page } from "@playwright/test";
import { signInSeeded } from "./helpers";
import { selectVisibleOption } from "./select-controls";

// Phase 2C operations and results run against the shared Demo Lab fixtures.
test.use({ baseURL: "http://127.0.0.1:3024" });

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

async function reset(page: Page, path = "/growth/campaigns") {
  await page.goto(path);
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("kasitek-lab:marketing") || key.startsWith("kasitek-lab:campaign-views:"))
        localStorage.removeItem(key);
    }
  });
  await page.reload();
  await expect(page.locator(".lab-content")).toBeVisible();
}

async function readLab(page: Page, scope = "growth:labs") {
  return page.evaluate((key) => {
    const raw = localStorage.getItem("kasitek-lab:marketing:" + key);
    return raw ? JSON.parse(raw) : null;
  }, scope);
}

test("Direct audience shows raw versus unique eligibility, opt-outs and explicit dynamic growth", async ({
  page,
}) => {
  const external = watchExternal(page);
  await reset(page, "/growth/campaigns/camp_vip_refill?stage=Audience");
  const content = page.locator(".lab-content");
  await expect(content).toContainText("Direct recipients");
  await expect(content).toContainText("Raw selected");
  await expect(content).toContainText("Unique eligible");
  await expect(content).toContainText("Duplicates removed");
  await expect(content).toContainText("WhatsApp ·");
  await expect(content).toContainText("Email ·");

  const growth = page.getByLabel("Allow dynamic growth after review");
  await expect(growth).not.toBeChecked();
  await growth.click();
  let dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Allow dynamic growth after review?");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(growth).not.toBeChecked();
  await growth.click();
  dialog = page.getByRole("alertdialog");
  await dialog.getByRole("button", { name: "Allow dynamic growth" }).click();
  await expect(growth).toBeChecked();
  await expect(content).toContainText("new eligible contacts still need fresh confirmation");

  await page.getByRole("button", { name: "Confirm audience" }).click();
  let state = await readLab(page);
  const campaign = state.campaigns.find((c: { id: string }) => c.id === "camp_vip_refill");
  expect(state.delivery.audiences[campaign.id].dynamicGrowth).toBe(true);
  const reviewedCount = state.delivery.audiences[campaign.id].review.whatsapp.length;
  expect(reviewedCount).toBeGreaterThan(0);

  // Add a newcomer after review: fixed snapshot does not expand until explicit confirmation.
  await page.locator("summary", { hasText: "Import fictional contacts" }).click();
  await page
    .getByLabel("CSV contacts")
    .fill("name,email,phone,city,stage,tag,consent\nNewcomer,newcomer@example.test,+27000000099,Johannesburg,Lead,VIP,yes");
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(content).toContainText("1 added");
  await page.getByRole("button", { name: "Confirm audience" }).click();
  state = await readLab(page);
  expect(state.delivery.audiences[campaign.id].review.whatsapp.length).toBeGreaterThan(
    reviewedCount,
  );
  await expect(content).toContainText("0 added");

  // Opting out after review is visible as a skip reason and preserved on reload.
  await page.getByLabel("Search recipients").fill("Newcomer");
  const row = page.locator(".lab-section-stack div", { hasText: "Newcomer" }).filter({
    has: page.getByRole("button", { name: "Simulate opt-out" }),
  }).last();
  await row.getByRole("button", { name: "Simulate opt-out" }).click();
  await expect(page.locator(".lab-content")).toContainText("No consent");
  await page.reload();
  await expect(page.locator(".lab-content")).toContainText("No consent");
  expect(external).toEqual([]);
});

test("Rule preview shows delays, entry/exit/skip reasons and holds an unavailable channel without fallback", async ({
  page,
}) => {
  const external = watchExternal(page);
  await reset(page, "/growth/campaigns/camp_alwayson_leads?stage=Rules");
  const previewButton = page.getByRole("button", { name: "Preview", exact: true }).nth(3);
  await previewButton.click();
  const preview = page.locator(".lab-content");
  await expect(preview).toContainText("24h wait preview");
  await expect(preview).toContainText("48h wait preview");
  await expect(preview).toContainText("Rechecks conditions after 24h before applying the action.");
  await expect(preview).toContainText("Branches");
  await expect(preview).toContainText("Skipped reasons");
  await expect(preview).toContainText("No alternate fallback channel is invented");

  // Record a click and simulate WhatsApp disconnected.
  await page.getByRole("button", { name: "Simulation · owner" }).click();
  const sheet = page.locator(".marketing-sheet");
  await selectVisibleOption(sheet.getByRole("combobox", { name: "Outcome" }), "click");
  const outcomesBefore = (await readLab(page)).outcomes.length;
  await sheet.getByRole("button", { name: "Record outcome" }).click();
  await expect
    .poll(async () => (await readLab(page)).outcomes.length)
    .toBe(outcomesBefore + 1);
  await selectVisibleOption(
    sheet.getByRole("combobox", { name: "Channel" }),
    "WhatsApp broadcast",
  );
  await selectVisibleOption(
    sheet.getByRole("combobox", { name: "Connection" }),
    "Disconnected",
  );
  await page.keyboard.press("Escape");
  await expect(page.locator(".lab-content")).toContainText(
    "no alternate channel is invented",
  );
  const state = await readLab(page);
  expect(state.offline).toContain("whatsapp");
  expect(external).toEqual([]);
});

test("Pause, offer change and close show impact before confirmation and apply once", async ({
  page,
}) => {
  const external = watchExternal(page);
  await reset(page, "/growth/campaigns/camp_vip_refill?stage=Plan");
  // Offer change impact is shown before saving the brief.
  await page.getByRole("button", { name: "Edit brief" }).click();
  let dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /Offer & timing/ }).click();
  await dialog.getByLabel("Offer summary").fill("Updated member offer");
  await dialog.getByRole("button", { name: /Review changes/ }).click();
  await expect(dialog).toContainText("Change offer impact");
  await expect(dialog).toContainText("Accepted or complete deliveries");
  await expect(dialog).toContainText("cannot be recalled");
  await expect(dialog).toContainText("Unpublished affected content reset to draft");
  const before = await readLab(page);
  const revisionBefore = before.campaigns.find(
    (c: { id: string }) => c.id === "camp_vip_refill",
  ).plan.revision;
  await dialog.getByRole("button", { name: "Save brief" }).click();
  await expect(page.locator(".lab-content")).toContainText("Updated member offer");
  let state = await readLab(page);
  expect(
    state.campaigns.find((c: { id: string }) => c.id === "camp_vip_refill").plan.revision,
  ).toBe(revisionBefore + 1);

  // Pause preview, cancel, then confirm once.
  await page.goto("/growth/campaigns/camp_vip_refill");
  const pauseButton = page.getByRole("button", { name: "Pause campaign" });
  await pauseButton.click();
  dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Pause campaign?");
  await expect(dialog).toContainText("Accepted or complete · cannot be recalled");
  await expect(dialog).toContainText("Stoppable · held while paused");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  state = await readLab(page);
  expect(
    state.campaigns.find((c: { id: string }) => c.id === "camp_vip_refill").status,
  ).toBe("ongoing");
  await pauseButton.click();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Pause and hold work" }).click();
  await expect(page.locator(".lab-content")).toContainText("Paused");
  state = await readLab(page);
  expect(state.campaigns.find((c: { id: string }) => c.id === "camp_vip_refill").status).toBe(
    "paused",
  );

  // Resume preview lists missed work and applies once.
  await page.getByRole("button", { name: "Resume campaign" }).click();
  dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Resume campaign & review missed work");
  await expect(dialog).toContainText("Accepted or complete · kept");
  await dialog.getByRole("button", { name: "Confirm & resume" }).click();
  await expect(page.locator(".lab-content")).toContainText("Active");

  // Close preview lists pending versus accepted work.
  await page.getByRole("button", { name: "Close campaign" }).click();
  dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Operational closure");
  await expect(dialog).toContainText("Pending or held · stopped on close");
  await expect(dialog).toContainText("Accepted or complete · cannot be recalled");
  await dialog.getByLabel("Closure note").fill("Offer ended and cleanup verified");
  await dialog.getByRole("button", { name: /Close (campaign|with open)/ }).click();
  await expect(page.locator(".lab-content")).toContainText("Completed");
  state = await readLab(page);
  expect(state.campaigns.find((c: { id: string }) => c.id === "camp_vip_refill").status).toBe(
    "completed",
  );
  expect(external).toEqual([]);
});

test("Overview, campaign Results and Analytics share one reconciled period with unavailable metrics distinct", async ({
  page,
}) => {
  const external = watchExternal(page);
  await reset(page, "/growth/marketing-overview");
  const overview = page.locator(".lab-content");
  await expect(overview).toContainText("Period reconciliation");
  await expect(overview).toContainText("Confirmed");
  await expect(overview).toContainText("Inferred");
  await expect(overview).toContainText("Unattributed");
  await expect(overview).toContainText("Unavailable");
  await expect(overview).toContainText("never added to confirmed totals");
  const resultsLink = page.getByRole("link", { name: "Open matching Results" });
  const resultsHref = await resultsLink.getAttribute("href");
  expect(resultsHref).toContain("/growth/analytics?");
  const query = new URLSearchParams(resultsHref!.split("?")[1]);
  expect(query.get("since")).toBeTruthy();
  expect(query.get("until")).toBeTruthy();
  await resultsLink.click();
  await expect(page.locator(".lab-content h1")).toHaveText("Analytics");
  await expect(page.locator(".lab-content")).toContainText("Outcome reconciliation");
  await page.getByRole("button", { name: "Simulate insights disconnected" }).click();
  await expect(page.locator(".lab-content")).toContainText("Unavailable");
  await expect(page.locator(".lab-content")).toContainText("Platform reach and insights unavailable");
  expect(new URL(page.url()).searchParams.get("since")).toBe(query.get("since"));
  expect(new URL(page.url()).searchParams.get("until")).toBe(query.get("until"));

  await page.goto(
    `/growth/campaigns/camp_vip_refill?stage=Results&since=${query.get("since")}&until=${query.get("until")}`,
  );
  await expect(page.locator(".lab-content")).toContainText("Outcome reconciliation");
  await expect(page.locator(".lab-content")).toContainText("Confirmed");
  await expect(page.locator(".lab-content")).toContainText("Unavailable");
  await expect(page.locator(".lab-content")).toContainText("Confirmed revenue");
  expect(external).toEqual([]);
});
