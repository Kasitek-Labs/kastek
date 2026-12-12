import { test, expect, type Page } from "@playwright/test";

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
  await page
    .locator(".lab-content-nav button, .lab-content-nav a")
    .filter({ hasText: name })
    .click();
}

async function newQuickCampaign(page: Page, name: string) {
  await page.getByRole("button", { name: "New campaign" }).click();
  await page.getByLabel("Campaign name").fill(name);
  await page.getByLabel("Approach").selectOption("quick_send");
  await page.getByLabel("Target").fill("100");
  await page.getByLabel("Goal").fill("Fill Friday appointments");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Create campaign" }).click();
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
  await page
    .getByLabel("Approved WhatsApp template")
    .selectOption({ label: "Spring renewal · en" });
  const day = await localDay(page, 1);
  await page.getByLabel("Target day").fill(day);
  await page.getByLabel(/Time ·/).fill("09:00");
  await page
    .getByLabel("Body")
    .fill("Hi {{name}}, we have a Friday opening. Reply to reserve your slot.");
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
  await page.getByLabel(/^Headline/).fill("Summer menu is here");
  const firstDay = await localDay(page, 2);
  await page.getByLabel("Target day").fill(firstDay);
  await page.getByLabel(/Time/).fill("09:00");
  await page
    .getByLabel("Caption")
    .fill("Bright, seasonal and made for slow afternoons. Meet the summer menu.");
  await page.locator("label", { hasText: "Media" }).locator("select").selectOption({ index: 1 });
  await page.getByLabel("Call to action").fill("See the menu");
  await page.getByLabel("Destination URL").fill("https://example.test/summer");
  await page.getByRole("button", { name: "Save draft" }).click();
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
  await page.locator('[role="alertdialog"]').getByRole("button", { name: "Move" }).click();
  await stage(page, "Content");
  await expect(row("Summer menu email")).toContainText("v2");
  const after = await readLab(page);
  const moved = after.deliverables.find((item: { id: string }) => item.id === email.id);
  expect(moved.scheduledDate).toBe(moveDay);
  expect(moved.version).toBe(email.version + 1);

  await row("Summer menu email").getByRole("button", { name: "Edit" }).click();
  await page.getByRole("button", { name: "Submit for review" }).click();
  await stage(page, "Reviews");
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
  await page
    .locator("select", {
      has: page.getByRole("option", { name: "VIP Monthly Loyalty & Refill Club" }),
    })
    .selectOption({ label: "VIP Monthly Loyalty & Refill Club" });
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
  await stage(page, "Reviews");
  await page
    .locator(".editorial-row", { hasText: "Standalone summer note" })
    .first()
    .getByRole("button")
    .first()
    .click();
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
  await page.getByLabel("Audience channel").selectOption("email");
  await page.getByRole("button", { name: "Confirm audience" }).click();
  await page.getByRole("button", { name: "Simulation · owner" }).click();
  await page.locator(".marketing-sheet select").nth(1).selectOption("email");
  await page.locator(".marketing-sheet select").nth(2).selectOption("fail");
  await page.keyboard.press("Escape");
  const activity = page
    .locator("section.lab-glass-card", {
      has: page.getByRole("heading", { name: "Standalone summer note" }),
    })
    .first();
  await activity.getByRole("button", { name: "Send now" }).click();
  await page.locator('[role="alertdialog"]').getByRole("button", { name: "Launch" }).click();
  await page.waitForTimeout(7000);
  let state = await readLab(page);
  const item = state.deliverables.find(
    (row: { title: string }) => row.title === "Standalone summer note",
  );
  expect(state.delivery.attempts.every((a: { status: string }) => a.status === "failed")).toBe(
    true,
  );

  await page.getByRole("button", { name: "Simulation · owner" }).click();
  await page.locator(".marketing-sheet select").nth(1).selectOption("email");
  await page.locator(".marketing-sheet select").nth(2).selectOption("connected");
  await page.keyboard.press("Escape");
  await activity.getByRole("button", { name: "Retry failed" }).click();
  await page.locator('[role="alertdialog"]').getByRole("button", { name: "Retry failed" }).click();
  await page.waitForTimeout(9000);
  state = await readLab(page);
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
  await page
    .locator('.lab-content textarea[aria-label="Feedback"]')
    .fill("Internal note for the team");
  await page.getByLabel("Internal only").check();
  await page.getByRole("button", { name: "Add comment" }).click();
  await page
    .locator(".lab-content select")
    .filter({ has: page.locator('option[value="client"]') })
    .selectOption("client");
  await page.locator('[role="alertdialog"]').getByRole("button", { name: "Change policy" }).click();
  await page.getByRole("button", { name: "Simulation · owner" }).click();
  await page.locator(".marketing-sheet select").first().selectOption("client");
  await page.keyboard.press("Escape");
  await expect(page.locator(".lab-content")).not.toContainText("Internal note for the team");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await page
    .locator('[role="alertdialog"]')
    .getByRole("button", { name: "Approve", exact: true })
    .click();
  await expect(page.locator(".lab-content")).toContainText("Approved");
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
  await page.locator(".marketing-sheet select").first().selectOption("editor");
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
