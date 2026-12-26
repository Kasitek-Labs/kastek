import { expect, test, type Page } from "@playwright/test";
import { signInSeeded } from "./helpers";
import { expectSingleSelectOption, selectVisibleOption } from "./select-controls";

const NORMAL_DEMO = "http://127.0.0.1:3021";
const LAB_DEMO = "http://127.0.0.1:3024";

test.use({ baseURL: LAB_DEMO });

async function reset(page: Page, path = "/growth/contacts") {
  await page.goto(LAB_DEMO + path);
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("kasitek-lab:marketing")) localStorage.removeItem(key);
    }
  });
  await page.reload();
  await expect(page.locator(".lab-content")).toBeVisible();
}

test("Saved segments, CSV import and contact timeline work from shared contacts", async ({
  page,
}) => {
  await signInSeeded(page);
  await reset(page);
  await page.getByRole("button", { name: "Segments", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Saved segments" })).toBeVisible();
  await expect(page.locator(".lab-content")).toContainText("VIP customers");
  await expect(page.locator(".lab-content")).toContainText("Workshop attendees");

  await page.getByRole("button", { name: "New segment" }).click();
  const dialog = page.getByRole("dialog", { name: "New segment" });
  await dialog.getByLabel("Name").fill("Repeat customers");
  await dialog.getByLabel("Description").fill("At least two purchases");
  await selectVisibleOption(
    dialog.getByRole("combobox", { name: "Condition field" }),
    "Purchase count",
  );
  await dialog.getByLabel("Condition value").fill("2");
  await dialog.getByRole("button", { name: "Save segment" }).click();
  await expect(page.locator(".lab-content")).toContainText("Repeat customers");
  const card = page.locator("article", { hasText: "Repeat customers" }).first();
  await card.getByRole("button", { name: "Preview matches" }).click();
  const preview = page.getByRole("dialog", { name: "Repeat customers" });
  await expect(preview).toContainText("Recalculation preview");
  await expect(preview).toContainText("Consent and channel eligibility are applied again at send time");
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Contacts", exact: true }).first().click();
  await page.getByRole("button", { name: "Import", exact: true }).click();
  const importDialog = page.getByRole("dialog", { name: "Import contacts" });
  await importDialog
    .getByLabel("CSV contacts")
    .fill(
      "name,email,phone,city,stage,tag,consent\nTest Person,test.person@example.test,+27821234567,Cape Town,Lead,customer,yes",
    );
  await importDialog.getByRole("button", { name: "Import contacts" }).click();
  await expect(page.locator(".lab-content")).toContainText("Test Person");

  await page.getByLabel("Search contacts").fill("Thandi");
  await page.getByRole("button", { name: "Thandi Mokoena" }).click();
  await expect(page.getByText(/Marketing timeline/i).first()).toBeVisible();
  await page.keyboard.press("Escape");
});

test("Purchase outcome links Sales, refunds once and appears on the contact timeline", async ({
  page,
}) => {
  await signInSeeded(page);
  await reset(page, "/growth/campaigns");
  await page.getByRole("button", { name: "Simulation · owner" }).click();
  const sheet = page.getByRole("dialog");
  await selectVisibleOption(sheet.getByRole("combobox", { name: "Outcome" }), "purchase");
  await selectVisibleOption(sheet.getByRole("combobox", { name: "Contact" }), /^Thandi Mokoena/);
  await sheet.getByLabel("Promo code", { exact: true }).fill("WELCOME10");
  await sheet.getByLabel("Reference").fill("ORD-E2E-1");
  await sheet.getByRole("textbox", { name: "Note" }).fill("Promo test order");
  await expect(sheet).toContainText("Subtotal R185.00");
  await sheet.getByRole("button", { name: "Record outcome" }).click();
  await page.keyboard.press("Escape");

  await page.goto(LAB_DEMO + "/growth/sales");
  await expect(page.locator(".lab-content h1")).toHaveText("Sales");
  const row = page.getByRole("row", { name: /ORD-E2E-1/ });
  await expect(row).toContainText("Thandi Mokoena");
  await expect(row).toContainText("WELCOME10");
  await expect(row).toContainText("R166.50");
  await row.getByRole("button", { name: "ORD-E2E-1" }).click();
  const detail = page.getByRole("dialog", { name: "Order ORD-E2E-1" });
  await expect(detail).toContainText("Fieldwork House Blend 250g");
  await detail.getByRole("button", { name: "Refund order" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Refund" }).click();
  await expect(page.getByRole("dialog", { name: "Order ORD-E2E-1" })).toContainText("Refunded");
  await page.keyboard.press("Escape");

  await page.goto(LAB_DEMO + "/growth/contacts?contact=contact_thandi");
  await expect(page.getByText(/Marketing timeline/i).first()).toBeVisible();
  await expect(page.getByText("Purchase refunded").first()).toBeVisible();
  await expect(page.getByText(/ORD-E2E-1/).first()).toBeVisible();
});

test("Marketing Overview drills into reconciled Results and exports the same period", async ({
  page,
}) => {
  await signInSeeded(page);
  await page.goto(NORMAL_DEMO + "/growth/workspace");
  await expect(page.locator(".lab-content h1")).toHaveText("Overview");
  for (const kpi of ["Messages received", "Campaign deliveries", "Agent runs", "Health checks"]) {
    await expect(page.getByRole("heading", { name: kpi, exact: true })).toBeVisible();
  }
  await expect(page.getByRole("heading", { name: "Needs attention" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Recent campaigns" })).toBeVisible();
  const marketingNav = page.locator(
    '.lab-sidebar a[href="/growth/marketing-overview"], .kt-sidebar a[href="/growth/marketing-overview"]',
  ).first();
  await expect(marketingNav).toContainText("Overview");
  await marketingNav.click();
  await expect(page).toHaveURL(NORMAL_DEMO + "/growth/marketing-overview");
  await expect(page.locator(".lab-content h1")).toHaveText("Marketing overview");
  const overviewContent = page.locator(".lab-content");
  const statGrid = overviewContent.locator(".lab-stats-grid");
  await expect(statGrid).toBeVisible();
  await expect(statGrid.locator(".lab-stat-card")).toHaveCount(4);
  for (const stat of ["Confirmed revenue", "Bookings", "Delivered", "Spend"]) {
    await expect(statGrid).toContainText(stat);
  }
  await expect(overviewContent.locator(".lab-kpi-grid")).toHaveCount(0);
  await expect(overviewContent.locator(".lab-overview-cards")).toHaveCount(0);
  for (const heading of [
    "Active campaigns",
    "Recommendations",
    "Today’s publishing",
    "Upcoming deadlines",
    "Approvals",
    "Failures & held work",
    "Replies",
    "Sales",
    "Bookings",
  ]) {
    await expect(page.getByRole("heading", { name: heading }).first()).toBeVisible();
  }

  await page.getByRole("link", { name: "Results", exact: true }).first().click();
  await expect(page).toHaveURL(/\/growth\/analytics\?/);
  await expect(page.locator(".lab-content h1")).toHaveText("Analytics");
  await expect(page.getByText("Measurement & Results")).toBeVisible();
  await expect(page.getByText("Current period")).toBeVisible();
  await expect(page.getByText("Previous period")).toBeVisible();
  const outcomes = page.getByLabel("Level 3 Outcomes");
  await expect(outcomes.getByText("Confirmed", { exact: true })).toBeVisible();
  await expect(outcomes.getByText("Inferred", { exact: true })).toBeVisible();
  await expect(outcomes.getByText("Unattributed", { exact: true })).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export JSON" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("marketing-results.json");
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  const payload = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
    reportType: string;
    period: { since: string; until: string };
    summary: { reconciliation: { balanced: boolean } };
  };
  expect(payload.reportType).toBe("marketing-results");
  expect(payload.period.since).toBeTruthy();
  expect(payload.period.until).toBeTruthy();
  expect(payload.summary.reconciliation.balanced).toBe(true);
});

test("Signed-in client reviewer gets read-only marketing and client-safe reporting", async ({
  page,
}) => {
  await page.goto(NORMAL_DEMO + "/agency/login");
  await page.getByLabel("Email", { exact: true }).fill("alex@example.com");
  await page.getByLabel("Password", { exact: true }).fill("kasi-demo-2026");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(NORMAL_DEMO + "/agency/clients/harbor/overview");

  await page.goto(NORMAL_DEMO + "/agency/clients/harbor/content?view=content");
  await expect(page.locator(".lab-content h1")).toHaveText("Content Studio");
  await expect(page.getByRole("button", { name: "Create content" })).toHaveCount(0);

  await page.goto(NORMAL_DEMO + "/agency/clients/harbor/campaigns");
  await expect(page.locator(".lab-content h1")).toHaveText("Campaigns");
  await expect(page.getByRole("button", { name: "New campaign" })).toBeDisabled();

  await page.goto(NORMAL_DEMO + "/agency/clients/harbor/analytics");
  await expect(page.locator(".lab-content h1")).toHaveText("Analytics");
  await expect(page.getByText("Client-safe report", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Export JSON" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Export summary" })).toBeVisible();
});


test("Agency owner assigns client team members and opens the scoped cross-client calendar", async ({
  page,
}) => {
  await signInSeeded(page);
  await page.goto(NORMAL_DEMO + "/agency/clients/harbor/overview");
  await expect(page.locator(".lab-content h1")).toHaveText("Harbor & Co · Overview");
  const team = page.getByRole("region", { name: "Client team assignment" });
  await expect(team).toContainText("2 assigned");
  await team.getByRole("button", { name: "Assign", exact: true }).first().click();
  await expect(team).toContainText("3 assigned");
  await page.reload();
  await expect(page.getByRole("region", { name: "Client team assignment" })).toContainText("3 assigned");

  await page.goto(NORMAL_DEMO + "/agency/calendar");
  await expect(page.locator(".lab-content h1")).toHaveText("Calendar");
  const clientFilter = page.getByRole("combobox", { name: "Client filter" });
  await expectSingleSelectOption(clientFilter, "Harbor & Co");
  await expectSingleSelectOption(clientFilter, "Northwind Studio");
});


test("Marketing screens fit phone, tablet and desktop and keyboard dialogs return focus", async ({
  page,
}) => {
  await signInSeeded(page);
  const routes: Array<[string, string]> = [
    [NORMAL_DEMO + "/growth/workspace", "Overview"],
    [NORMAL_DEMO + "/growth/marketing-overview", "Marketing overview"],
    [NORMAL_DEMO + "/growth/contacts", "Contacts"],
    [NORMAL_DEMO + "/growth/sales", "Sales"],
    [NORMAL_DEMO + "/growth/bookings", "Bookings"],
    [NORMAL_DEMO + "/growth/analytics", "Analytics"],
  ];
  for (const [width, height] of [
    [390, 844],
    [820, 1180],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    for (const [url, heading] of routes) {
      await page.goto(url);
      await expect(page.locator(".lab-content h1")).toContainText(heading);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(2);
    }
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(NORMAL_DEMO + "/growth/campaigns");
  const trigger = page.getByRole("button", { name: "New campaign" });
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(trigger).toBeFocused();
});


test("Campaign rules preview journeys and the unified Content publish queue opens", async ({
  page,
}) => {
  await signInSeeded(page);
  await reset(page, "/growth/campaigns/camp_alwayson_leads?stage=Rules");
  await expect(page.locator(".lab-content")).toContainText("Rules");
  await expect(page.locator(".lab-content")).toContainText(
    "Purchase stops remaining promotions",
  );
  await page.getByRole("button", { name: "New rule" }).click();
  const dialog = page.getByRole("dialog", { name: "New rule" });
  await dialog.getByLabel("Name").fill("High value booking reminder");
  await selectVisibleOption(dialog.getByRole("combobox", { name: "Trigger" }), "Booking");
  await expect(dialog).toContainText("Journey preview");
  await expect(dialog).toContainText("24h wait");
  await dialog.getByRole("button", { name: "Save rule" }).click();
  await expect(page.locator(".lab-content")).toContainText("High value booking reminder");

  await page.goto(LAB_DEMO + "/growth/content?view=overview");
  await expect(page.locator(".lab-content")).toContainText("Needs attention");
  await page.goto(LAB_DEMO + "/growth/content?view=publish");
  await expect(page.locator(".lab-content")).toContainText("Publishing queue");
});


test("Agency client workspace exposes the shared Marketing Overview with client-scoped links", async ({
  page,
}) => {
  await signInSeeded(page);
  await page.goto(NORMAL_DEMO + "/agency/clients/harbor/overview");
  const marketingNav = page
    .locator(
      '.lab-sidebar a[href="/agency/clients/harbor/marketing-overview"], .kt-sidebar a[href="/agency/clients/harbor/marketing-overview"]',
    )
    .first();
  await expect(marketingNav).toContainText("Overview");
  await marketingNav.click();
  await expect(page).toHaveURL(NORMAL_DEMO + "/agency/clients/harbor/marketing-overview");
  await expect(page.locator(".lab-content h1")).toHaveText("Marketing overview");
  await expect(page.locator(".lab-content")).toContainText("Harbor & Co");
  await expect(page.getByRole("heading", { name: "Active campaigns" })).toBeVisible();
  await expect(page.getByRole("link", { name: "View all" })).toHaveAttribute(
    "href",
    "/agency/clients/harbor/campaigns",
  );
  await expect(page.getByRole("link", { name: "Results", exact: true }).first()).toHaveAttribute(
    "href",
    /\/agency\/clients\/harbor\/analytics\?/,
  );
  expect(page.url()).not.toContain("/growth/");
});
