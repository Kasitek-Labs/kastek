import { test, expect, type Page } from "@playwright/test";
import { signInSeeded } from "./helpers";
import { selectVisibleOption } from "./select-controls";

// Simulation/Assistant controls are Lab-only; these journeys run in Demo Lab.
test.use({ baseURL: "http://127.0.0.1:3024" });

test.beforeEach(async ({ page }) => {
  await signInSeeded(page);
});

async function reset(page: Page, path = "/growth/campaigns") {
  await page.goto(path);
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("kasitek-lab:marketing")) localStorage.removeItem(key);
    }
  });
  await page.reload();
  await expect(page.locator(".lab-content")).toBeVisible();
}

function watchExternal(page: Page) {
  const urls: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (!["127.0.0.1", "localhost"].includes(url.hostname)) urls.push(request.url());
  });
  return urls;
}

async function localDay(page: Page, offsetDays = 0) {
  return page.evaluate(
    (offset) =>
      new Intl.DateTimeFormat("en-CA", {
        timeZone: "Africa/Johannesburg",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(Date.now() + offset * 86_400_000),
    offsetDays,
  );
}

function main(page: Page, name: string | RegExp) {
  return page.getByRole("main").getByRole("button", { name, exact: typeof name === "string" });
}

async function stage(page: Page, name: string) {
  const label = name === "Content" ? "All content" : name === "Publish" ? "Publishing" : name;
  await page
    .locator(".lab-content-nav button, .lab-content-nav a")
    .filter({ hasText: label })
    .click();
}

async function newQuickCampaign(page: Page, name: string) {
  await page.getByRole("button", { name: "New campaign" }).click();
  const dialog = page.locator("[role=\"dialog\"]");
  // Step 1: Type (Quick push selected by default)
  await dialog.getByRole("button", { name: /Quick push/ }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  // Step 2: Goal
  await dialog.getByLabel("Campaign name").fill(name);
  await dialog.getByRole("button", { name: /Bookings/ }).click();
  await dialog.getByLabel("Target").fill("100");
  await dialog.getByLabel("Goal").fill("Fill Friday appointments");
  await dialog.getByRole("button", { name: "Continue" }).click();
  // Step 3: Channels
  await dialog.locator("label", { hasText: "WhatsApp broadcast" }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  // Step 4: Booking & timing (tailored branch)
  await expect(dialog).toContainText("Booking details");
  await expect(dialog).not.toContainText("Promo code");
  await dialog.getByRole("button", { name: "Continue" }).click();
  // Step 5: Review
  await dialog.getByRole("button", { name: "Create campaign" }).click();
  await expect(page.locator(".lab-content h1")).toContainText(name);
}

async function readLab(page: Page, scope = "growth:labs") {
  return page.evaluate((key) => {
    const raw = localStorage.getItem("kasitek-lab:marketing:" + key);
    return raw ? JSON.parse(raw) : null;
  }, scope);
}

test("Quick WhatsApp campaign schedules, delivers and reports results", async ({ page }) => {
  const external = watchExternal(page);
  await reset(page);
  await newQuickCampaign(page, "Playwright Friday Offer");

  await page.getByRole("button", { name: "Confirm audience" }).click();
  await main(page, /Next · Message/).click();
  await selectVisibleOption(
    page.getByRole("combobox", { name: "Approved WhatsApp template" }),
    "Spring renewal · en",
  );
  const day = await localDay(page, 1);
  await page.getByLabel("Target day").fill(day);
  await page.getByLabel(/Time ·/).fill("09:00");
  await page
    .getByLabel("Body")
    .fill("Hi {{name}}, we have a Friday opening. Reply to reserve your slot.");
  await page.getByRole("button", { name: "Confirm batch review" }).click();
  await page.getByRole("button", { name: "Submit for review" }).click();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await page
    .locator('[role="alertdialog"]')
    .getByRole("button", { name: "Approve", exact: true })
    .click();
  await stage(page, "Launch");
  await main(page, "Schedule").click();
  await page
    .locator('[role="alertdialog"]')
    .getByRole("button", { name: "Schedule", exact: true })
    .click();

  await expect(page.locator(".lab-content")).toContainText("Scheduled");
  await expect(page.locator(".lab-content h1").locator("..")).not.toContainText("Undated");

  const state = await readLab(page);
  const campaignId = state.deliverables.find((item: { title: string }) =>
    item.title.includes("Playwright Friday Offer"),
  ).campaignId;
  expect(
    state.deliverables.find((item: { campaignId: string }) => item.campaignId === campaignId)
      .scheduledDate,
  ).toBe(day);
  expect(state.delivery.attempts).toHaveLength(15);
  expect(state.campaigns.find((item: { id: string }) => item.id === campaignId).plan.start).toBe(
    day,
  );

  const due = state.delivery.attempts[0].due as number;
  await page.getByRole("button", { name: "Simulation · owner" }).click();
  let now = await page.evaluate(() => {
    const raw = localStorage.getItem("kasitek-lab:marketing:growth:labs");
    return raw ? (JSON.parse(raw).now as number) : Date.now();
  });
  while (now + 86_400_000 <= due) {
    await page.getByRole("button", { name: "+1 day" }).click();
    now += 86_400_000;
  }
  while (now <= due + 60_000) {
    await page.getByRole("button", { name: "+1 hour" }).click();
    now += 3_600_000;
  }
  await page.waitForTimeout(7000);
  await page.keyboard.press("Escape");
  await stage(page, "Results");
  await expect(page.locator(".lab-content")).toContainText("15 delivered");
  await expect(page.locator(".lab-content")).toContainText("Completed");
  expect(external).toEqual([]);
});

test("Content variants keep identity through calendar moves and review", async ({ page }) => {
  const external = watchExternal(page);
  await reset(page, "/growth/content");
  await page.getByRole("button", { name: "Create content" }).first().click();
  await page.getByRole("button", { name: /Social post/ }).click();
  await page.getByLabel("Internal title").fill("Summer menu idea");
  const firstDay = await localDay(page, 2);
  await page.getByLabel("Target date").fill(firstDay);
  await page.getByLabel(/^Time ·/).fill("09:00");
  await page
    .getByLabel("Caption", { exact: true })
    .fill("Bright, seasonal and made for slow afternoons. Meet the summer menu.");
  await page.getByRole("button", { name: "Browse media" }).click();
  const mediaDialog = page.getByRole("dialog", { name: "Media library" });
  await mediaDialog.getByRole("button", { name: /^Select / }).first().click();
  await mediaDialog.getByRole("button", { name: "Done" }).click();
  await page.getByRole("checkbox", { name: "Instagram @fieldwork.coffee" }).check();
  await page.getByRole("checkbox", { name: "Facebook Page Fieldwork Coffee Page" }).check();
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.locator(".cs-alert-success")).toContainText("Draft saved");
  await stage(page, "Content");

  const row = (title: string) => page.locator(".editorial-row", { hasText: title }).first();
  await row("Summer menu idea").getByRole("button", { name: "Repurpose" }).click();
  await page.locator("button", { hasText: "Broadcast emails" }).click();
  await page.getByLabel("Internal title").fill("Summer menu email");
  await page.getByLabel("Target day").fill(await localDay(page, 3));
  await page.getByLabel(/Time/).fill("10:00");
  await page.getByLabel("Subject").fill("The summer menu has landed");
  await page
    .getByLabel("Body")
    .fill("Bright, seasonal and made for slow afternoons. Come see the summer menu.");
  await page.getByRole("button", { name: "Save draft" }).click();

  await row("Summer menu idea").getByRole("button", { name: "Repurpose" }).click();
  await page.locator("button", { hasText: "SEO buying guides" }).click();
  await page.getByLabel("Internal title").fill("Summer menu blog");
  await page.getByLabel("Headline").fill("A summer menu for slow afternoons");
  await page.getByLabel("Author").fill("Maya");
  await page.getByLabel("Slug").fill("summer-menu");
  await page.getByLabel("Meta description").fill("A bright seasonal menu.");
  await page
    .getByLabel("Body")
    .fill("## Summer menu\n\nBright, seasonal and made for slow afternoons.");
  await page.getByRole("button", { name: "Save draft" }).click();
  await stage(page, "Content");

  await expect(row("Summer menu blog")).toContainText("Unscheduled");
  await expect(row("Summer menu email")).toContainText("Draft");
  await expect(row("Summer menu idea")).toContainText("Instagram · Facebook");

  const before = await readLab(page);
  const email = before.deliverables.find(
    (item: { title: string }) => item.title === "Summer menu email",
  );
  await stage(page, "Calendar");
  await page.getByLabel("Move Summer menu email").check();
  const moveDay = await localDay(page, 4);
  await page.getByLabel("Move to date").fill(moveDay);
  await page.getByLabel("Move to time").fill("11:30");
  await page.getByRole("button", { name: "Move selected" }).click();
  await page.locator('[role="dialog"]').getByRole("button", { name: "Move", exact: true }).click();
  await stage(page, "Content");
  await expect(row("Summer menu email")).toContainText("v2");
  const after = await readLab(page);
  const moved = after.deliverables.find((item: { id: string }) => item.id === email.id);
  expect(moved.scheduledDate).toBe(moveDay);
  expect(moved.version).toBe(email.version + 1);

  await row("Summer menu email").getByRole("button", { name: "Edit" }).click();
  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect(page).not.toHaveURL(/edit=/);
  await stage(page, "Reviews");
  await expect(page).toHaveURL(/view=reviews/);
  await page
    .locator(".editorial-row", { hasText: "Summer menu email" })
    .first()
    .getByRole("button")
    .first()
    .click();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await page
    .locator('[role="alertdialog"]')
    .getByRole("button", { name: "Approve", exact: true })
    .click();
  await expect(page.locator(".lab-content")).toContainText("Summer menu email · v3");
  await expect(page.locator(".lab-content")).toContainText("Approved");
  await stage(page, "Content");
  await row("Summer menu blog").getByRole("button", { name: "Edit" }).click();
  await selectVisibleOption(
    page.locator(".editorial-columns").getByRole("combobox", { name: "Campaign", exact: true }),
    "VIP Monthly Loyalty & Refill Club",
  );
  await page.getByRole("dialog").getByRole("button", { name: "Link to campaign", exact: true }).click();
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(row("Summer menu blog")).toContainText("VIP Monthly Loyalty & Refill Club");
  expect(external).toEqual([]);
});

test("Standalone email publish failure is retryable without duplicates", async ({ page }) => {
  const external = watchExternal(page);
  await reset(page, "/growth/content");
  await page.getByRole("button", { name: "Create content" }).first().click();
  await page.locator("button", { hasText: "Broadcast emails" }).click();
  await page.getByLabel("Internal title").fill("Standalone summer note");
  await page.getByLabel("Subject").fill("A summer note");
  await page.getByLabel("Body").fill("A short seasonal note for our subscribers.");
  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect(page).not.toHaveURL(/edit=/);
  await stage(page, "Reviews");
  await expect(page).toHaveURL(/view=reviews/);
  await page
    .locator(".editorial-row")
    .getByRole("button", { name: /Standalone summer note/ })
    .click();
  await expect(page.locator(".lab-content")).toContainText("awaiting internal review");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await page
    .locator('[role="alertdialog"]')
    .getByRole("button", { name: "Approve", exact: true })
    .click();
  await stage(page, "Publish");

  await page
    .locator("details", { hasText: "Standalone audience" })
    .locator("summary")
    .first()
    .click();
  await selectVisibleOption(
    page.getByRole("combobox", { name: "Audience channel" }),
    "Email",
  );
  await page.getByRole("button", { name: "Confirm audience" }).click();
  await page.getByRole("button", { name: "Simulation · owner" }).click();
  const simulationSheet = page.locator(".marketing-sheet");
  await selectVisibleOption(
    simulationSheet.getByRole("combobox", { name: "Channel" }),
    "Email",
  );
  await selectVisibleOption(
    simulationSheet.getByRole("combobox", { name: "Connection" }),
    "Delivery failure",
  );
  await page.keyboard.press("Escape");
  const activity = page
    .locator("section.lab-glass-card", {
      has: page.getByRole("heading", { name: "Standalone summer note" }),
    })
    .first();
  await activity.getByRole("button", { name: "Send now" }).click();
  await page.locator('[role="alertdialog"]').getByRole("button", { name: "Launch" }).click();
  const item = (await readLab(page)).deliverables.find(
    (row: { title: string }) => row.title === "Standalone summer note",
  );
  const deliveryStates = async () =>
    (await readLab(page)).delivery.attempts
      .filter((attempt: { deliverableId: string }) => attempt.deliverableId === item.id)
      .map((attempt: { status: string }) => attempt.status);
  await expect.poll(deliveryStates, { timeout: 20000 }).toEqual(Array(17).fill("failed"));

  await page.getByRole("button", { name: "Simulation · owner" }).click();
  await selectVisibleOption(
    simulationSheet.getByRole("combobox", { name: "Channel" }),
    "Email",
  );
  await selectVisibleOption(
    simulationSheet.getByRole("combobox", { name: "Connection" }),
    "Connected",
  );
  await page.keyboard.press("Escape");
  await activity.getByRole("button", { name: "Retry failed" }).click();
  await page.locator('[role="alertdialog"]').getByRole("button", { name: "Retry failed" }).click();
  await expect.poll(deliveryStates, { timeout: 20000 }).toEqual(Array(17).fill("delivered"));
  const state = await readLab(page);
  const attempts = state.delivery.attempts.filter(
    (a: { deliverableId: string }) => a.deliverableId === item.id,
  );
  expect(attempts).toHaveLength(17);
  expect(attempts.every((a: { status: string }) => a.status === "delivered")).toBe(true);
  expect(state.deliverables.find((row: { id: string }) => row.id === item.id).status).toBe(
    "published",
  );
  expect(external).toEqual([]);
});

test("Agency client scopes stay isolated and client sign-off is versioned", async ({ page }) => {
  const external = watchExternal(page);
  await reset(page, "/agency/clients/labs/campaigns");
  await newQuickCampaign(page, "Labs Agency Offer");
  await page.goto("/agency/clients/labs/campaigns");
  await expect(page.locator(".lab-content")).toContainText("Labs Agency Offer");
  await page.goto("/agency/clients/harbor/campaigns");
  await expect(page.locator(".lab-content")).not.toContainText("Labs Agency Offer");
  await newQuickCampaign(page, "Harbor Agency Offer");
  await page.goto("/agency/clients/harbor/campaigns");
  await expect(page.locator(".lab-content")).toContainText("Harbor Agency Offer");
  const keys = await page.evaluate(() =>
    Object.keys(localStorage).filter((key) => key.startsWith("kasitek-lab:marketing")),
  );
  expect(keys.sort()).toEqual([
    "kasitek-lab:marketing:agency:harbor",
    "kasitek-lab:marketing:agency:labs",
  ]);

  await page.goto("/agency/clients/labs/campaigns/camp_bfcm_2026?stage=Review");
  const title = "VIP Early Access · WhatsApp Drop";
  await page.locator(".editorial-row").getByRole("button", { name: new RegExp(title) }).click();
  await expect(page.locator(".lab-content")).toContainText("awaiting internal review");
  await page
    .locator('.lab-content textarea[aria-label="Feedback"]')
    .fill("Internal note for the team");
  await page.getByLabel("Internal only").check();
  await page.getByRole("button", { name: "Add comment" }).click();
  await selectVisibleOption(
    page.locator(".lab-content").getByRole("combobox", { name: "Workspace review" }),
    "Client",
  );
  await page.locator('[role="alertdialog"]').getByRole("button", { name: "Change policy" }).click();
  // New defaults leave the submitted internal → client workflow intact.
  await expect(page.locator(".lab-content")).toContainText("awaiting internal review");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.locator(".lab-content")).toContainText("awaiting client review");
  await page.getByRole("button", { name: "Simulation · owner" }).click();
  await selectVisibleOption(
    page.locator(".marketing-sheet").getByRole("combobox", { name: "Act as" }),
    "client",
  );
  await page.keyboard.press("Escape");
  await expect(page.locator(".lab-content")).not.toContainText("Internal note for the team");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await page
    .locator('[role="alertdialog"]')
    .getByRole("button", { name: "Approve", exact: true })
    .click();
  await expect(page.locator(".lab-content")).toContainText("Approved");
  const reviewed = (await readLab(page, "agency:labs")).deliverables.find(
    (item: { title: string }) => item.title === title,
  );
  expect(reviewed.status).toBe("approved");
  expect(reviewed.editorial.decisions.slice(-2)).toMatchObject([
    { stage: "internal", version: reviewed.version },
    { stage: "client", version: reviewed.version },
  ]);
  await page.goto("/agency/clients/labs/campaigns/camp_bfcm_2026?stage=Audience");
  await expect(page.locator(".lab-content")).toContainText("Audience details restricted");
  await page.goto("/agency/clients/labs/campaigns/camp_bfcm_2026?stage=Launch");
  await expect(page.locator(".lab-content")).toContainText("Launch access restricted");
  expect(external).toEqual([]);
});

test("Assistant proposals apply, go stale and can be rejected", async ({ page }) => {
  const external = watchExternal(page);
  await reset(page, "/growth/content");
  await page.getByRole("button", { name: "Assistant" }).click();
  const sheet = page.locator(".marketing-sheet");
  await sheet.locator("label", { hasText: "Service" }).locator("input").fill("Friday appointments");
  await sheet.locator("label", { hasText: "Discount" }).locator("input").fill("15");
  await sheet.getByRole("button", { name: "Prepare proposal" }).click();
  await expect(sheet).toContainText("15 eligible");
  await sheet.getByRole("button", { name: "Apply draft" }).click();
  await expect(page).toHaveURL(/\/growth\/campaigns\/[^/]+\?stage=Content/);
  await expect(page.locator(".lab-content h1")).toContainText(
    "Open appointments · Friday appointments",
  );

  let state = await readLab(page);
  const campaign = state.campaigns[0];
  expect(campaign.plan.objective).toBe("Bookings");
  expect(campaign.plan.target).toBe(4);
  expect(state.delivery.audiences[campaign.id].review.whatsapp).toHaveLength(15);
  expect(
    state.deliverables.find((item: { campaignId: string }) => item.campaignId === campaign.id)
      .status,
  ).toBe("draft");

  await page.getByRole("button", { name: "Assistant" }).click();
  await sheet.getByRole("button", { name: "Prepare proposal" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Simulation · owner" }).click();
  await page
    .locator(".marketing-sheet label", { hasText: "Open slots" })
    .locator("input")
    .fill("6");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Assistant" }).click();
  await expect(sheet).toContainText("Source changed. Prepare a new proposal.");
  await expect(sheet.getByRole("button", { name: "Apply draft" })).toBeDisabled();
  await sheet.getByRole("button", { name: "Reject" }).click();
  await expect(sheet).not.toContainText("Source changed. Prepare a new proposal.");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);

  await page.getByRole("button", { name: "Simulation · owner" }).click();
  await selectVisibleOption(
    page.locator(".marketing-sheet").getByRole("combobox", { name: "Act as" }),
    "editor",
  );
  await page.keyboard.press("Escape");
  await stage(page, "Launch");
  await expect(page.getByRole("button", { name: "Send now" }).first()).toBeDisabled();
  state = await readLab(page);
  expect(state.actor).toBe("editor");
  expect(external).toEqual([]);
});

test("Scoped data survives reload and reset is cancellable", async ({ page }) => {
  await reset(page);
  await newQuickCampaign(page, "Persistent Friday Offer");
  await page.reload();
  await expect(page.locator(".lab-content h1")).toContainText("Persistent Friday Offer");
  await page.getByRole("button", { name: "Simulation · owner" }).click();
  await page.getByRole("button", { name: "Reset marketing data" }).click();
  await page.locator('[role="alertdialog"]').getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator(".lab-content h1")).toContainText("Persistent Friday Offer");
  await page.getByRole("button", { name: "Reset marketing data" }).click();
  await page.locator('[role="alertdialog"]').getByRole("button", { name: "Reset" }).click();
  await page.keyboard.press("Escape");
  await page.goto("/growth/campaigns");
  await expect(page.locator(".lab-content")).not.toContainText("Persistent Friday Offer");
});

test("Campaign and content layouts fit phone and tablet widths", async ({ page }) => {
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 820, height: 1180 },
  ]) {
    await page.setViewportSize(viewport);
    for (const path of [
      "/growth/campaigns",
      "/growth/campaigns/camp_bfcm_2026?stage=Plan",
      "/growth/campaigns/camp_bfcm_2026?stage=Launch",
      "/growth/content",
      "/growth/content?view=calendar",
      "/growth/content?view=library",
      "/growth/connections",
      "/agency/overview",
      "/agency/clients/harbor/overview",
      "/agency/clients/harbor/settings",
      "/agency/clients/labs/campaigns",
    ]) {
      await page.goto(path);
      await expect(page.locator(".lab-content")).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow, path + " at " + viewport.width + "px").toBeLessThanOrEqual(2);
      await expect(page.locator("vite-error-overlay")).toHaveCount(0);
    }
  }
});


test("Scenario 1: Independent series drafts without a campaign and moves single or future editions", async ({ page }) => {
  const external = watchExternal(page);
  await reset(page, "/growth/content");
  await stage(page, "Series");
  await page.getByRole("button", { name: "New series" }).click();
  await page.getByLabel("Series name").fill("Weekly Roast Note");
  await page.getByRole("button", { name: "Create series" }).click();
  await expect(page.locator(".lab-content")).toContainText("Weekly Roast Note");

  const seriesCard = page.locator(".lab-glass-card", { hasText: "Weekly Roast Note" }).first();
  await seriesCard.getByRole("button", { name: "Draft edition" }).click();
  await page.getByLabel("Internal title").fill("Weekly Roast Note · Issue 1");
  const firstDay = await localDay(page, 2);
  await page.getByLabel("Target date").fill(firstDay);
  await page.getByLabel(/^Time ·/).fill("09:00");
  await page
    .getByLabel("Caption", { exact: true })
    .fill("Fresh washed Ethiopian lots cupping on Monday morning.");
  await page.getByRole("button", { name: "Browse media" }).click();
  const mediaDialog = page.getByRole("dialog", { name: "Media library" });
  await mediaDialog.getByRole("button", { name: /^Select / }).first().click();
  await mediaDialog.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.locator(".cs-alert-success")).toContainText("Draft saved");

  let state = await readLab(page);
  const edition = state.deliverables.find((d: { title: string }) => d.title === "Weekly Roast Note · Issue 1");
  expect(edition).toBeTruthy();
  expect(edition.campaignId).toBeNull();
  expect(edition.seriesId).toBeTruthy();

  await stage(page, "Calendar");
  await expect(page.locator(".lab-content")).toContainText("Weekly Roast Note · Issue 1");
  await page.getByLabel("Move Weekly Roast Note · Issue 1").check();
  const nextDay = await localDay(page, 4);
  await page.getByLabel("Move to date").fill(nextDay);
  await page.getByLabel("Move to time").fill("10:30");
  await page.getByRole("button", { name: "Move selected" }).click();
  const dialog = page.locator("[role=\"dialog\"]");
  await expect(dialog).toContainText("Move this edition only");
  await expect(dialog).toContainText("Move this and future editions");
  await dialog.getByText("Move this and future editions").click();
  await dialog.getByRole("button", { name: "Move", exact: true }).click();

  state = await readLab(page);
  const moved = state.deliverables.find((d: { id: string }) => d.id === edition.id);
  expect(moved.scheduledDate).toBe(nextDay);
  expect(external).toEqual([]);
});

test("Scenario 2: Public-only social promotion skips audience and recovers single-destination failure", async ({ page }) => {
  const external = watchExternal(page);
  await reset(page, "/growth/campaigns");
  await page.getByRole("button", { name: "New campaign" }).click();
  const dialog = page.locator("[role=\"dialog\"]");
  // Step 1: Quick push
  await dialog.getByRole("button", { name: /Quick push/ }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  // Step 2: Promotion goal
  await dialog.getByLabel("Campaign name").fill("Weekend Social Offer");
  await dialog.getByRole("button", { name: /Promotion/ }).click();
  await dialog.getByLabel("Goal").fill("Drive weekend tasting walk-ins");
  await dialog.getByRole("button", { name: "Continue" }).click();
  // Step 3: Public channel skips contacts & spend cap
  await dialog.locator("label", { hasText: "Social post" }).click();
  await expect(dialog).toContainText("Audience & contact lists will be skipped");
  await dialog.getByRole("button", { name: "Continue" }).click();
  // Step 4: Offer & timing hides Spend cap and keeps price/discount opt-in
  await expect(dialog).toContainText("Offer details");
  await expect(dialog).not.toContainText("Spend cap");
  await expect(dialog).not.toContainText("Booking URL");
  await dialog.getByRole("button", { name: "Continue" }).click();
  // Step 5: Review
  await dialog.getByRole("button", { name: "Create campaign" }).click();

  // Public-only campaign opens directly in Content and hides Audience tab
  await expect(page).toHaveURL(/stage=Content/);
  await expect(page.locator(".lab-content-nav")).not.toContainText("Audience");

  // Direct URL visit to Audience shows helpful non-blocking guidance
  const currentUrl = page.url();
  await page.goto(currentUrl.replace("stage=Content", "stage=Audience"));
  await expect(page.locator(".lab-content")).toContainText("Audience lists and contacts are only required");

  // Complete social post, approve, and publish with one destination simulated failing
  await page.goto(currentUrl);
  await expect(page.getByRole("region", { name: "Content composer" })).toBeVisible();
  await page
    .getByLabel("Caption", { exact: true })
    .fill("Drop in Saturday 10:00–15:00 for a complimentary flight.");
  await page.getByRole("button", { name: "Browse media" }).click();
  const mediaDialog = page.getByRole("dialog", { name: "Media library" });
  await mediaDialog.getByRole("button", { name: /^Select / }).first().click();
  await mediaDialog.getByRole("button", { name: "Done" }).click();
  await page.getByRole("checkbox", { name: "Instagram @fieldwork.coffee" }).check();
  await page.getByRole("checkbox", { name: "Facebook Page Fieldwork Coffee Page" }).check();
  await page.getByRole("button", { name: "Request review" }).click();
  await expect(page.locator(".cs-alert-success")).toContainText("Submitted for review");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.locator(".cs-alert-success")).toContainText("Approved");

  await stage(page, "Launch");
  const fbSelect = page.getByRole("combobox", { name: "Simulate outcome for Facebook" });
  await selectVisibleOption(fbSelect, "Simulate failure");
  await page.getByRole("button", { name: "Launch now" }).first().click();
  await page.locator("[role=\"alertdialog\"]").getByRole("button", { name: "Launch" }).click();
  await page.waitForTimeout(7000);

  await expect(page.locator(".lab-content")).toContainText("Partial · Needs recovery");
  await expect(page.locator(".lab-content")).toContainText("Receipt: rcpt_");
  const retryFb = page.getByRole("button", { name: "Retry Facebook" });
  await expect(retryFb).toBeVisible();

  let state = await readLab(page);
  const post = state.deliverables.find((d: { title: string }) => d.title.includes("Weekend Social Offer"));
  const igBefore = state.delivery.attempts.find((a: { deliverableId: string; provider?: string }) => a.deliverableId === post.id && a.provider === "instagram");
  expect(igBefore.status).toBe("published");
  expect(igBefore.providerRef).toMatch(/^rcpt_/);

  await retryFb.click();
  await page.locator("[role=\"alertdialog\"]").getByRole("button", { name: "Retry failed" }).click();
  await page.waitForTimeout(7000);

  state = await readLab(page);
  const attempts = state.delivery.attempts.filter((a: { deliverableId: string }) => a.deliverableId === post.id);
  expect(attempts.every((a: { status: string }) => a.status === "published")).toBe(true);
  const igAfter = attempts.find((a: { provider?: string }) => a.provider === "instagram");
  expect(igAfter.providerRef).toBe(igBefore.providerRef);
  expect(external).toEqual([]);
});

test("Scenario 3: Operational closure stops pending dispatches and keeps independent series active", async ({ page }) => {
  const external = watchExternal(page);
  await reset(page, "/growth/campaigns/camp_bfcm_2026");
  await page.getByRole("button", { name: "Close campaign" }).click();
  const dialog = page.locator("[role=\"dialog\"]");
  await expect(dialog).toContainText("Operational closure");
  await dialog.getByLabel("Closure note").fill("Promo codes deactivated and launch banners removed.");
  await dialog.getByRole("button", { name: /Close (campaign|with open)/ }).click();

  await expect(page.locator(".lab-content")).toContainText("Completed");
  await expect(page.locator(".lab-content")).toContainText("Promo codes deactivated and launch banners removed.");

  await page.goto("/growth/content?view=series");
  await expect(page.locator(".lab-content")).toContainText("Monday Menu");
  await expect(page.locator(".lab-content")).toContainText("Active");
  expect(external).toEqual([]);
});

test("Scenario 4: Open-ended campaign pauses, reviews missed work on resume, and preserves receipts when insights disconnect", async ({ page }) => {
  const external = watchExternal(page);
  await reset(page, "/growth/campaigns/camp_alwayson_leads");
  await expect(page.locator(".lab-content")).toContainText("Active programme review");
  await page.getByRole("button", { name: "Log review (+7d)" }).click();

  await page.getByRole("button", { name: "Pause campaign" }).click();
  const pauseDialog = page.getByRole("dialog");
  await expect(pauseDialog).toContainText("Pause campaign?");
  await pauseDialog.getByRole("button", { name: "Pause and hold work" }).click();
  await expect(page.locator(".lab-content")).toContainText("Paused");

  await page.getByRole("button", { name: "Simulation · owner" }).click();
  await page.getByRole("button", { name: "+1 week" }).click();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Resume campaign" }).click();
  const dialog = page.locator("[role=\"dialog\"]");
  await expect(dialog).toContainText("Resume campaign & review missed work");
  await dialog.getByRole("button", { name: "Confirm & resume" }).click();
  await expect(page.locator(".lab-content")).toContainText("Active");

  await stage(page, "Results");
  await page.getByRole("button", { name: "Simulate insights disconnected" }).click();
  await expect(page.locator("[aria-label=\"Level 3 Outcomes\"]")).toContainText("Unknown");
  await expect(page.locator("[aria-label=\"Level 2 Publication Evidence\"]")).toContainText("Level 2 · Publication & delivery evidence");
  expect(external).toEqual([]);
});

test("Scenario 5: Agency cross-client overview, retainer commitments, 390px review, and isolated client connections", async ({ page }) => {
  const external = watchExternal(page);
  await reset(page, "/agency/overview");
  await expect(page.locator(".lab-content")).toContainText("Harbor & Co");
  await expect(page.locator(".lab-content")).toContainText("Northwind Studio");

  await page.goto("/agency/clients/harbor/overview");
  await expect(page.locator(".lab-content")).toContainText("Retainer commitments");
  await expect(page.locator(".lab-content")).toContainText("One distinct approved creative counts once");

  await page.goto("/agency/clients/harbor/analytics");
  await expect(page.locator("[aria-label=\"Level 1 Fulfilment\"]")).toBeVisible();
  await page.getByRole("button", { name: "Sign off client summary" }).click();
  await expect(page.locator("[aria-label=\"Level 1 Fulfilment\"]")).toContainText("Signed off");

  // Tenant-isolated connection disconnect on Harbor leaves Northwind connected
  await page.goto("/agency/clients/harbor/settings");
  await expect(page.locator(".lab-content")).toContainText("Local demo accounts");
  await page.locator("button.lab-connection-row", { hasText: "Instagram" }).first().click();
  await page
    .getByRole("dialog", { name: "Instagram" })
    .getByRole("button", { name: "Disconnect", exact: true })
    .click();
  await page.locator("[role=\"alertdialog\"]").getByRole("button", { name: "Disconnect" }).click();
  await expect(page.locator("button.lab-connection-row", { hasText: "Instagram" }).first()).toContainText("Not connected");

  await page.goto("/agency/clients/northwind/settings");
  await expect(page.locator("button.lab-connection-row", { hasText: "Instagram" }).first()).toContainText("Connected");
  await expect(page.locator(".lab-content")).toContainText("@northwind.studio");

  // Phone 390px client review check
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/agency/clients/harbor/content?view=reviews");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(2);
  expect(external).toEqual([]);
});

test("Campaign creation wizard adapts fields by type, objective, and channels", async ({ page }) => {
  const external = watchExternal(page);
  await reset(page, "/growth/campaigns");

  // Branch 1: Quick push + Announcement + Social post -> minimal Timing & link step
  await page.getByRole("button", { name: "New campaign" }).click();
  const dialog = page.locator("[role=\"dialog\"]");
  await dialog.getByRole("button", { name: /Quick push/ }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByLabel("Campaign name").fill("Winter Hours Notice");
  await dialog.getByRole("button", { name: /Announcement/ }).click();
  await expect(dialog).toContainText("Announcements skip pricing, promo codes, and sales targets");
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.locator("label", { hasText: "Social post" }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await expect(dialog).toContainText("Timing & link");
  await expect(dialog).not.toContainText("Promo code");
  await expect(dialog).not.toContainText("Booking URL");
  await expect(dialog).not.toContainText("Spend cap");

  // Switch back to Type -> Ongoing programme + Leads + Paid ad -> Cadence & monthly spend cap, no End date
  await dialog.getByRole("button", { name: /Type/ }).click();
  await dialog.getByRole("button", { name: /Ongoing programme/ }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByRole("button", { name: /Leads/ }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.locator("label", { hasText: "Paid ad" }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await expect(dialog).toContainText("Programme cadence");
  await expect(dialog).toContainText("Lead capture");
  await expect(dialog).toContainText("Monthly spend cap");
  await expect(dialog).not.toContainText("End date");
  await expect(dialog).not.toContainText("Launch phases");

  await dialog.getByRole("button", { name: "Continue" }).click();
  await expect(dialog).toContainText("Open-ended");
  await dialog.getByRole("button", { name: "Create campaign" }).click();
  await expect(page.locator(".lab-content h1")).toContainText("Winter Hours Notice");
  expect(external).toEqual([]);
});
