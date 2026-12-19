import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

import { SESSION_KEY, signInSeeded } from "./helpers";

const NORMAL_DEMO = "http://127.0.0.1:3021";
const GROWTH = "http://127.0.0.1:3022";
const AGENCY = "http://127.0.0.1:3023";
const LAB_DEMO = "http://127.0.0.1:3024";

const SIM_STATE_KEY = "kasitek:sim-state:v2";
const FIXTURE_NOW = Date.parse("2026-12-07T10:45:00+02:00");
const DAY = 86_400_000;

type SimSubscription = {
  id: string;
  workspaceId: string;
  planId: string;
  cadence: string | null;
  status: string;
  cycleStart: number;
  cycleEnd: number;
  pendingChange: {
    kind: string;
    planId?: string;
    cadence?: string | null;
    effectiveAt: number;
    scheduledAt: number;
    blockedReason?: string;
  } | null;
  paymentMethodId: string | null;
  trialEndsAt: number | null;
  version: number;
};

type SimInvoice = {
  id: string;
  number: string;
  workspaceId: string;
  totalMinor: number;
  status: string;
  currency: string;
  description: string;
  kind: string;
  issuedAt: number;
  paymentMethodLabel: string;
};

type SimOperation = {
  id: string;
  workspaceId: string;
  quoteId?: string;
  status: string;
  type: string;
  invoiceId?: string;
};

type SimQuote = {
  id: string;
  workspaceId: string;
  toPlanId: string;
  toCadence: string | null;
  status: string;
  kind: string;
  dueNowMinor: number;
  subscriptionVersion: number;
};

type SimStateSnapshot = {
  workspaces: Array<{ id: string; name: string; contactsCount: number; sendsCount: number }>;
  memberships: Array<{ userId: string; workspaceId: string; role: string }>;
  invitations: Array<{ id: string; workspaceId: string; email: string; role: string; status: string }>;
  subscriptions: SimSubscription[];
  paymentMethods: Array<{ id: string; workspaceId: string; label: string; kind: string }>;
  invoices: SimInvoice[];
  quotes: SimQuote[];
  operations: SimOperation[];
  upgradeRequests: Array<{
    id: string;
    workspaceId: string;
    requestedByUserId: string;
    requestedByName: string;
    targetPlanId: string;
    targetCadence: string;
    reason: string;
    status: string;
  }>;
  injections: {
    declineNextPayment: boolean;
    delayedNextOperation: boolean;
    failNextAction: boolean;
    expireSessionOnNextLoad: boolean;
  };
  clockOffsetMs: number;
};

async function readSimState(page: Page): Promise<SimStateSnapshot> {
  const raw = await page.evaluate((key) => window.localStorage.getItem(key), SIM_STATE_KEY);
  expect(raw, "the simulation state should be persisted").toBeTruthy();
  return JSON.parse(raw!) as SimStateSnapshot;
}

async function browserDate(page: Page, timestamp: number): Promise<string> {
  return page.evaluate(
    (value) =>
      new Intl.DateTimeFormat("en-ZA", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Africa/Johannesburg",
      }).format(new Date(value)),
    timestamp,
  );
}

async function openLabControls(page: Page) {
  await page.keyboard.press("Control+Shift+L");
  await expect(page.getByRole("heading", { name: "Lab controls" })).toBeVisible();
}

async function applyScenario(page: Page, scenario: string) {
  await openLabControls(page);
  await page.getByLabel("Scenario preset").selectOption(scenario);
  await page.getByRole("button", { name: "Apply scenario" }).click();
  await expect(page.getByRole("heading", { name: "Lab controls" })).toHaveCount(0);
}

function paymentDialog(page: Page) {
  return page
    .getByRole("dialog")
    .filter({ has: page.getByRole("heading", { name: "Payment method" }) });
}

async function removeMember(page: Page, email: string, name: string) {
  const row = page.locator("tbody tr").filter({ hasText: email });
  await expect(row).toBeVisible();
  await row.click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("heading", { name })).toBeVisible();
  await sheet.getByRole("button", { name: "Remove" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText(`Remove ${name}?`);
  await confirm.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(row).toHaveCount(0);
}

test("A08: public Growth pricing compares monthly and annual totals, savings, currency and limits", async ({
  page,
}) => {
  await page.goto(GROWTH + "/growth/pricing");
  await expect(page).toHaveTitle("Pricing | KasiTek Growth");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Plans for every stage.");

  const cadence = page.getByRole("group", { name: "Billing cadence" });
  const monthly = cadence.getByRole("button", { name: "Monthly" });
  const annual = cadence.getByRole("button", { name: "Annual" });
  await expect(monthly).toHaveAttribute("aria-pressed", "true");

  const starter = page.locator('[data-plan="starter"]');
  const growth = page.locator('[data-plan="growth"]');
  const scale = page.locator('[data-plan="scale"]');
  await expect(page.locator('[data-plan="studio"], [data-plan="partner"]')).toHaveCount(0);

  await expect(starter.getByRole("heading", { name: "Starter" })).toBeVisible();
  await expect(starter).toContainText("R0");
  await expect(starter).toContainText("Free plan");
  await expect(starter).toContainText("1,000 contacts");
  await expect(starter).toContainText("2 team members");
  await expect(starter.getByRole("link", { name: "Get started" })).toHaveAttribute(
    "href",
    "/growth/signup?plan=starter",
  );

  await expect(growth.getByRole("heading", { name: "Growth" })).toBeVisible();
  await expect(growth).toContainText("R499");
  await expect(growth).toContainText("Billed monthly");
  await expect(growth).toContainText("10,000 contacts");
  await expect(growth).toContainText("5 team members");
  await expect(growth.getByRole("link", { name: /Choose Growth/ })).toHaveAttribute(
    "href",
    "/growth/signup?plan=growth&cadence=monthly",
  );

  await expect(scale.getByRole("heading", { name: "Scale" })).toBeVisible();
  await expect(scale).toContainText("R1,299");
  await expect(scale).toContainText("Billed monthly");
  await expect(scale).toContainText("50,000 contacts");
  await expect(scale).toContainText("15 team members");
  await expect(scale.getByRole("link", { name: /Choose Scale/ })).toHaveAttribute(
    "href",
    "/growth/signup?plan=scale&cadence=monthly",
  );

  const compare = page.getByRole("region", { name: "Compare plans" });
  const compareHeaders = compare.locator("thead th");
  await expect(compareHeaders.nth(0)).toHaveText("Plan");
  await expect(compareHeaders.nth(1)).toContainText("Starter");
  await expect(compareHeaders.nth(1)).toContainText("R0");
  await expect(compareHeaders.nth(2)).toContainText("Growth");
  await expect(compareHeaders.nth(2)).toContainText("R499 / mo");
  await expect(compareHeaders.nth(3)).toContainText("Scale");
  await expect(compareHeaders.nth(3)).toContainText("R1,299 / mo");

  const compareRow = (label: string) => compare.locator("tbody tr").filter({ hasText: label });
  await expect(compareRow("Contacts").locator("td")).toHaveText(["1,000", "10,000", "50,000"]);
  await expect(compareRow("Team seats").locator("td")).toHaveText(["2", "5", "15"]);
  await expect(compareRow("Monthly price").locator("td")).toHaveText(["R0", "R499", "R1,299"]);
  await expect(compareRow("Annual price").locator("td")).toHaveText(["R0", "R4,990", "R12,990"]);

  await annual.click();
  await expect(annual).toHaveAttribute("aria-pressed", "true");
  await expect(starter).toContainText("Free plan");
  await expect(starter).toContainText("R0");
  await expect(growth).toContainText("R415.83");
  await expect(growth).toContainText("R4,990 billed annually");
  await expect(growth).toContainText("Save R998 compared with twelve R499 payments.");
  await expect(growth.getByRole("link", { name: /Choose Growth/ })).toHaveAttribute(
    "href",
    "/growth/signup?plan=growth&cadence=annual",
  );
  await expect(scale).toContainText("R1,082.50");
  await expect(scale).toContainText("R12,990 billed annually");
  await expect(scale).toContainText("Save R2,598 compared with twelve R1,299 payments.");
  await expect(scale.getByRole("link", { name: /Choose Scale/ })).toHaveAttribute(
    "href",
    "/growth/signup?plan=scale&cadence=annual",
  );

  await expect(compareHeaders.nth(1)).toContainText("R0");
  await expect(compareHeaders.nth(2)).toContainText("R4,990 / yr");
  await expect(compareHeaders.nth(3)).toContainText("R12,990 / yr");
  await expect(compareRow("Contacts").locator("td")).toHaveText(["1,000", "10,000", "50,000"]);
  await expect(compareRow("Team seats").locator("td")).toHaveText(["2", "5", "15"]);
  await expect(compareRow("Monthly price").locator("td")).toHaveText(["R0", "R499", "R1,299"]);
  await expect(compareRow("Annual price").locator("td")).toHaveText(["R0", "R4,990", "R12,990"]);

  await monthly.click();
  await expect(growth).toContainText("R499");
  await expect(growth).not.toContainText("R415.83");
});

test("A08: signed-in Growth Plans & pricing mirrors totals, savings and limits", async ({
  page,
}) => {
  await signInSeeded(page);
  await page.goto(NORMAL_DEMO + "/growth/upgrade");
  await expect(page.locator(".lab-content h1")).toHaveText("Plans & pricing");
  await expect(page.locator(".lab-content")).toContainText("LABS ORG · Growth workspace");

  const cadence = page.getByRole("group", { name: "Billing cadence" });
  const monthly = cadence.getByRole("button", { name: "monthly" });
  const annual = cadence.getByRole("button", { name: "annual" });
  await expect(monthly).toHaveAttribute("aria-pressed", "true");

  const starter = page.locator('[data-plan="starter"]');
  const growth = page.locator('[data-plan="growth"]');
  const scale = page.locator('[data-plan="scale"]');

  await expect(starter).toContainText("Starter");
  await expect(starter).toContainText("R0");
  await expect(starter).toContainText("Free plan");
  await expect(starter).toContainText("1,000 contacts · 2 team members");
  await expect(starter.getByRole("button", { name: "Downgrade to Starter" })).toBeVisible();

  await expect(growth).toContainText("Growth");
  await expect(growth).toContainText("R499");
  await expect(growth).toContainText("Billed monthly");
  await expect(growth).toContainText("10,000 contacts · 5 team members");
  await expect(growth.getByRole("button", { name: "Current plan" })).toBeDisabled();

  await expect(scale).toContainText("Scale");
  await expect(scale).toContainText("R1,299");
  await expect(scale).toContainText("Billed monthly");
  await expect(scale).toContainText("50,000 contacts · 15 team members");
  await expect(scale.getByRole("button", { name: "Upgrade to Scale" })).toBeVisible();

  await annual.click();
  await expect(annual).toHaveAttribute("aria-pressed", "true");
  await expect(starter).toContainText("R0");
  await expect(starter).toContainText("Free plan");
  await expect(growth).toContainText("R415.83");
  await expect(growth).toContainText("R4,990 billed annually");
  await expect(growth).toContainText("Save R998 compared with twelve R499 payments.");
  await expect(growth.getByRole("button", { name: "Switch to annual" })).toBeEnabled();
  await expect(scale).toContainText("R1,082.50");
  await expect(scale).toContainText("R12,990 billed annually");
  await expect(scale).toContainText("Save R2,598 compared with twelve R1,299 payments.");
  await expect(scale.getByRole("button", { name: "Upgrade to Scale" })).toBeVisible();

  const compareDetails = page.locator("details").filter({ hasText: "Compare all features" });
  await compareDetails.locator("summary").click();
  const compareTable = compareDetails.locator("table");
  await expect(compareTable).toBeVisible();
  const compareHeaders = compareTable.locator("thead th");
  await expect(compareHeaders.nth(1)).toHaveText("Starter");
  await expect(compareHeaders.nth(2)).toHaveText("Growth");
  await expect(compareHeaders.nth(3)).toHaveText("Scale");
  await expect(compareTable.locator("tbody")).toContainText("10,000 contacts");
  await expect(compareTable.locator("tbody")).toContainText("50,000 contacts");
  await expect(compareTable.locator("tbody")).toContainText("15 team members");
  const advancedRow = compareTable.locator("tbody tr").filter({ hasText: "Advanced reporting" });
  await expect(advancedRow.locator('[aria-label="Included"]')).toHaveCount(1);
  await expect(advancedRow.locator('[aria-label="Not included"]')).toHaveCount(2);
});

test("A08: Agency pricing and Plans & pricing keep their own catalog and limits", async ({
  page,
}) => {
  await page.goto(AGENCY + "/agency/pricing");
  await expect(page).toHaveTitle("Pricing | KasiTek Agency");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Plans for your agency.");

  const cadence = page.getByRole("group", { name: "Billing cadence" });
  const monthly = cadence.getByRole("button", { name: "Monthly" });
  const annual = cadence.getByRole("button", { name: "Annual" });
  await expect(monthly).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.locator('[data-plan="starter"], [data-plan="growth"], [data-plan="scale"]'),
  ).toHaveCount(0);

  const studio = page.locator('[data-plan="studio"]');
  const partner = page.locator('[data-plan="partner"]');
  await expect(studio.getByRole("heading", { name: "Studio" })).toBeVisible();
  await expect(studio).toContainText("R299");
  await expect(studio).toContainText("Billed monthly");
  await expect(studio).toContainText("Up to 10 clients");
  await expect(studio).toContainText("3 team seats");
  await expect(studio.getByRole("link", { name: /Choose Studio/ })).toHaveAttribute(
    "href",
    "/agency/signup?plan=studio&cadence=monthly",
  );

  await expect(partner.getByRole("heading", { name: "Partner" })).toBeVisible();
  await expect(partner).toContainText("R799");
  await expect(partner).toContainText("Billed monthly");
  await expect(partner).toContainText("Up to 30 clients");
  await expect(partner).toContainText("8 team seats");
  await expect(partner.getByRole("link", { name: /Choose Partner/ })).toHaveAttribute(
    "href",
    "/agency/signup?plan=partner&cadence=monthly",
  );

  const compare = page.getByRole("region", { name: "Compare plans" });
  const compareHeaders = compare.locator("thead th");
  await expect(compareHeaders.nth(1)).toContainText("Studio");
  await expect(compareHeaders.nth(1)).toContainText("R299 / mo");
  await expect(compareHeaders.nth(2)).toContainText("Partner");
  await expect(compareHeaders.nth(2)).toContainText("R799 / mo");
  const compareRow = (label: string) => compare.locator("tbody tr").filter({ hasText: label });
  await expect(compareRow("Clients").locator("td")).toHaveText(["10", "30"]);
  await expect(compareRow("Team seats").locator("td")).toHaveText(["3", "8"]);
  await expect(compareRow("Monthly price").locator("td")).toHaveText(["R299", "R799"]);
  await expect(compareRow("Annual price").locator("td")).toHaveText(["R2,990", "R7,990"]);

  await annual.click();
  await expect(studio).toContainText("R249.17");
  await expect(studio).toContainText("R2,990 billed annually");
  await expect(studio).toContainText("Save R598 compared with twelve R299 payments.");
  await expect(studio.getByRole("link", { name: /Choose Studio/ })).toHaveAttribute(
    "href",
    "/agency/signup?plan=studio&cadence=annual",
  );
  await expect(partner).toContainText("R665.83");
  await expect(partner).toContainText("R7,990 billed annually");
  await expect(partner).toContainText("Save R1,598 compared with twelve R799 payments.");
  await expect(partner.getByRole("link", { name: /Choose Partner/ })).toHaveAttribute(
    "href",
    "/agency/signup?plan=partner&cadence=annual",
  );
  await expect(compareHeaders.nth(1)).toContainText("R2,990 / yr");
  await expect(compareHeaders.nth(2)).toContainText("R7,990 / yr");
  await expect(compareRow("Clients").locator("td")).toHaveText(["10", "30"]);
  await expect(compareRow("Team seats").locator("td")).toHaveText(["3", "8"]);

  // Signed-in Agency owner sees the same separate catalog on the Plans & pricing screen.
  await page.evaluate(({ key }) => window.localStorage.setItem(key, "user_enoch"), {
    key: SESSION_KEY,
  });
  await page.goto(AGENCY + "/agency/upgrade");
  await expect(page.locator(".lab-content h1")).toHaveText("Plans & pricing");
  await expect(page.locator(".lab-content")).toContainText("KasiTek Agency · Studio workspace");
  await expect(
    page.locator('[data-plan="starter"], [data-plan="growth"], [data-plan="scale"]'),
  ).toHaveCount(0);

  const agencyCadence = page.getByRole("group", { name: "Billing cadence" });
  const agencyMonthly = agencyCadence.getByRole("button", { name: "monthly" });
  const agencyAnnual = agencyCadence.getByRole("button", { name: "annual" });
  await expect(agencyMonthly).toHaveAttribute("aria-pressed", "true");
  const agencyStudio = page.locator('[data-plan="studio"]');
  const agencyPartner = page.locator('[data-plan="partner"]');
  await expect(agencyStudio).toContainText("R299");
  await expect(agencyStudio).toContainText("10 clients · 3 team seats");
  await expect(agencyStudio.getByRole("button", { name: "Current plan" })).toBeDisabled();
  await expect(agencyPartner).toContainText("R799");
  await expect(agencyPartner).toContainText("30 clients · 8 team seats");
  await expect(agencyPartner.getByRole("button", { name: "Upgrade to Partner" })).toBeVisible();

  await agencyAnnual.click();
  await expect(agencyStudio).toContainText("R249.17");
  await expect(agencyStudio).toContainText("R2,990 billed annually");
  await expect(agencyStudio).toContainText("Save R598 compared with twelve R299 payments.");
  await expect(agencyStudio.getByRole("button", { name: "Switch to annual" })).toBeEnabled();
  await expect(agencyPartner).toContainText("R665.83");
  await expect(agencyPartner).toContainText("R7,990 billed annually");
  await expect(agencyPartner).toContainText("Save R1,598 compared with twelve R799 payments.");
  await expect(agencyPartner.getByRole("button", { name: "Upgrade to Partner" })).toBeVisible();
});

test("A09: sixth seat upgrade declines, retries once and preserves the pending invite draft", async ({
  page,
}) => {
  await signInSeeded(page);
  await page.goto(NORMAL_DEMO + "/growth/workspace/team");
  await expect(page.locator(".lab-content h1")).toHaveText("Team");
  await expect(page.getByText("5 / 5 seats on Growth")).toBeVisible();

  await page.getByRole("button", { name: "Invite member" }).click();
  const inviteDialog = page
    .getByRole("dialog")
    .filter({ has: page.getByRole("heading", { name: "Invite member" }) });
  await expect(inviteDialog).toBeVisible();
  await inviteDialog.getByLabel("Name").fill("Nomsa Khumalo");
  await inviteDialog.getByLabel("Email").fill("nomsa@example.com");
  await inviteDialog.getByRole("button", { name: "Send invite" }).click();

  await expect(inviteDialog).toContainText("Team member limit reached");
  await expect(inviteDialog).toContainText("5 of 5 seats used on Growth. Your invite draft is saved.");
  await expect(inviteDialog).toContainText("Includes 15 team seats");
  await expect(inviteDialog.getByRole("button", { name: "Compare plans" })).toBeVisible();
  const upgradeButton = inviteDialog.getByRole("button", { name: "Upgrade to Scale" });
  await expect(upgradeButton).toBeVisible();

  const inviteDraftKey = "kasitek:sim-draft:invite:labs:user_enoch";
  await expect
    .poll(() => page.evaluate((key) => window.localStorage.getItem(key), inviteDraftKey))
    .toContain("nomsa@example.com");

  await upgradeButton.click();
  await expect(page).toHaveURL(/\/growth\/checkout\?/);
  const checkoutUrl = new URL(page.url());
  expect(checkoutUrl.pathname).toBe("/growth/checkout");
  expect(checkoutUrl.searchParams.get("plan")).toBe("scale");
  expect(checkoutUrl.searchParams.get("cadence")).toBe("monthly");
  expect(checkoutUrl.searchParams.get("returnTo")).toBe("/growth/workspace/team?invite=1");
  await expect(page.locator(".lab-content h1")).toHaveText("Review subscription");

  const summary = page.locator('aside[aria-label="Order summary"]');
  await expect(summary).toContainText("Growth → Scale");
  await expect(summary).toContainText("R649.50");
  await expect(summary).toContainText("-R249.50");
  await expect(summary.getByText("Due today", { exact: true })).toBeVisible();
  await expect(summary.getByText("R400", { exact: true })).toBeVisible();
  await expect(summary).toContainText("Immediately after confirmation");
  await expect(page.getByRole("button", { name: "Confirm change · R400" })).toBeVisible();

  // Select a declining demo card for this quote.
  await page.getByRole("button", { name: "Change", exact: true }).click();
  const dialog = paymentDialog(page);
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Add demo Visa 0002" }).click();
  await dialog.getByRole("button", { name: "Use method" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("Demo Visa ending 0002", { exact: true })).toBeVisible();

  const checkoutDraftKey = "kasitek:sim-draft:checkout:growth:user_enoch";
  const draftBefore = await page.evaluate(
    (key) => JSON.parse(window.localStorage.getItem(key)!) as Record<string, unknown>,
    checkoutDraftKey,
  );
  expect(draftBefore).toMatchObject({
    planId: "scale",
    cadence: "monthly",
    workspaceId: "labs",
  });
  const quoteId = draftBefore.quoteId as string;
  expect(typeof quoteId).toBe("string");

  await page.getByRole("button", { name: "Confirm change · R400" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Card declined. The current plan is unchanged — try another demo method or retry.",
  );
  await expect(page.locator(".lab-content h1")).toHaveText("Review subscription");

  let state = await readSimState(page);
  let labsSub = state.subscriptions.find((item) => item.workspaceId === "labs")!;
  expect(labsSub.planId).toBe("growth");
  expect(state.invoices.filter((invoice) => invoice.workspaceId === "labs")).toHaveLength(3);
  expect(state.quotes.find((quote) => quote.id === quoteId)?.status).toBe("open");
  expect(
    state.operations.filter(
      (operation) => operation.quoteId === quoteId && operation.status === "declined",
    ),
  ).toHaveLength(1);
  expect(
    state.operations.filter(
      (operation) => operation.quoteId === quoteId && operation.status === "succeeded",
    ),
  ).toHaveLength(0);

  // The declined attempt keeps the draft and old plan across a reload.
  await page.reload();
  await expect(page.locator(".lab-content h1")).toHaveText("Review subscription");
  await expect(page.getByRole("alert")).toContainText(
    "Previous attempt was declined. The current plan is unchanged.",
  );
  await expect(page.getByText("Demo Visa ending 0002", { exact: true })).toBeVisible();
  const draftAfterReload = await page.evaluate(
    (key) => JSON.parse(window.localStorage.getItem(key)!) as Record<string, unknown>,
    checkoutDraftKey,
  );
  expect(draftAfterReload.quoteId).toBe(quoteId);
  state = await readSimState(page);
  labsSub = state.subscriptions.find((item) => item.workspaceId === "labs")!;
  expect(labsSub.planId).toBe("growth");

  // Switch to a working demo card and double-submit.
  await page.getByRole("button", { name: "Change", exact: true }).click();
  const retryDialog = paymentDialog(page);
  await expect(retryDialog).toBeVisible();
  await retryDialog.getByRole("radio", { name: /Demo Visa ending 4242/ }).check();
  await retryDialog.getByRole("button", { name: "Use method" }).click();
  await expect(retryDialog).toHaveCount(0);
  await expect(page.getByText("Demo Visa ending 4242", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Confirm change · R400" }).dblclick();
  const result = page.getByTestId("checkout-result");
  await expect(result).toBeVisible();
  await expect(result.getByRole("heading", { name: "Subscription updated." })).toBeVisible();
  await expect(result).toContainText("LABS ORG is now on Scale · Monthly.");

  state = await readSimState(page);
  labsSub = state.subscriptions.find((item) => item.workspaceId === "labs")!;
  expect(labsSub.planId).toBe("scale");
  expect(labsSub.cadence).toBe("monthly");
  expect(labsSub.status).toBe("active");
  expect(
    state.operations.filter(
      (operation) => operation.quoteId === quoteId && operation.status === "succeeded",
    ),
  ).toHaveLength(1);
  expect(
    state.operations.filter(
      (operation) => operation.quoteId === quoteId && operation.status === "declined",
    ),
  ).toHaveLength(1);
  const changeInvoices = state.invoices.filter(
    (invoice) => invoice.workspaceId === "labs" && invoice.kind === "change",
  );
  expect(changeInvoices).toHaveLength(1);
  expect(changeInvoices[0]).toMatchObject({
    totalMinor: 40000,
    status: "paid",
    description: "Plan change · Scale · monthly",
  });
  await expect(result.getByRole("link", { name: "View invoice" })).toHaveAttribute(
    "href",
    `/growth/billing/invoices/${changeInvoices[0].id}`,
  );

  await result.getByRole("button", { name: "Return to task" }).click();
  await expect(page.locator(".lab-content h1")).toHaveText("Team");
  await expect(page.getByText("5 / 15 seats on Scale")).toBeVisible();
  const returnedInvite = page
    .getByRole("dialog")
    .filter({ has: page.getByRole("heading", { name: "Invite member" }) });
  await expect(returnedInvite).toBeVisible();
  await expect(returnedInvite.getByLabel("Name")).toHaveValue("Nomsa Khumalo");
  await expect(returnedInvite.getByLabel("Email")).toHaveValue("nomsa@example.com");
  await expect(page.getByText("0 pending · 1 expired")).toBeVisible();

  // Reload explicitly with ?invite=1: draft stays, nothing is auto-sent.
  await page.goto(NORMAL_DEMO + "/growth/workspace/team?invite=1");
  const reloadedInvite = page
    .getByRole("dialog")
    .filter({ has: page.getByRole("heading", { name: "Invite member" }) });
  await expect(reloadedInvite).toBeVisible();
  await expect(reloadedInvite.getByLabel("Name")).toHaveValue("Nomsa Khumalo");
  await expect(reloadedInvite.getByLabel("Email")).toHaveValue("nomsa@example.com");
  await expect(page.getByText("0 pending · 1 expired")).toBeVisible();
  await expect(page.getByText("5 / 15 seats on Scale")).toBeVisible();
  state = await readSimState(page);
  expect(
    state.invitations.filter(
      (invitation) =>
        invitation.workspaceId === "labs" &&
        invitation.email === "nomsa@example.com" &&
        invitation.status === "pending",
    ),
  ).toHaveLength(0);

  await reloadedInvite.getByRole("button", { name: "Send invite" }).click();
  await expect(reloadedInvite).toHaveCount(0);
  await expect(page.getByText("1 pending · 1 expired")).toBeVisible();
  await expect(page.getByText("nomsa@example.com", { exact: true })).toBeVisible();
  await expect(page.getByText("5 / 15 seats on Scale")).toBeVisible();
  state = await readSimState(page);
  const sentInvites = state.invitations.filter(
    (invitation) =>
      invitation.workspaceId === "labs" &&
      invitation.email === "nomsa@example.com" &&
      invitation.status === "pending",
  );
  expect(sentInvites).toHaveLength(1);
  expect(sentInvites[0]).toMatchObject({ role: "member" });
  expect(state.memberships.filter((membership) => membership.workspaceId === "labs")).toHaveLength(5);
  expect(
    await page.evaluate((key) => window.localStorage.getItem(key), inviteDraftKey),
  ).toBeNull();
});

test("A10: member requests upgrade, owner approves from billing, and stale quote requires refresh", async ({
  page,
  context,
}) => {
  await page.goto(NORMAL_DEMO + "/growth/login");
  await page.evaluate(({ key }) => window.localStorage.setItem(key, "member"), {
    key: SESSION_KEY,
  });
  await page.goto(NORMAL_DEMO + "/growth/upgrade");
  await expect(page.locator(".lab-content h1")).toHaveText("Plans & pricing");
  await expect(
    page.getByText(
      "You can request an upgrade, but only the workspace billing owner can confirm payment changes.",
    ),
  ).toBeVisible();

  await page.getByRole("button", { name: "Upgrade to Scale" }).click();
  const requestDialog = page
    .getByRole("dialog")
    .filter({ has: page.getByRole("heading", { name: "Request upgrade" }) });
  await expect(requestDialog).toBeVisible();
  await expect(requestDialog).toContainText("LABS ORG · Scale · monthly");
  await expect(requestDialog).toContainText("R1,299 per month");
  await page.getByLabel("Reason (optional)").fill("Need more seats for the support team.");
  await requestDialog.getByRole("button", { name: "Send request" }).click();
  await expect(requestDialog).toHaveCount(0);
  await expect(
    page.getByText("Upgrade request sent to the workspace billing owner for Scale."),
  ).toBeVisible();
  await expect(page.getByText("Upgrade request pending: Scale · monthly.")).toBeVisible();

  // A non-billing member cannot open a checkout quote or confirm a plan change.
  await page.goto(NORMAL_DEMO + "/growth/checkout?plan=scale&cadence=monthly");
  await expect(page.locator(".lab-content h1")).toHaveText("Review subscription");
  await expect(page.getByText("This change can't be reviewed.")).toBeVisible();
  await expect(
    page.getByText("Only the workspace billing owner can confirm a subscription change."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /^Confirm change/ })).toHaveCount(0);
  expect(
    await page.evaluate(
      (key) => window.localStorage.getItem(key),
      "kasitek:sim-draft:checkout:growth:member",
    ),
  ).toBeNull();
  let state = await readSimState(page);
  expect(state.quotes).toHaveLength(0);
  expect(
    state.upgradeRequests.filter(
      (request) =>
        request.workspaceId === "labs" &&
        request.status === "open" &&
        request.requestedByUserId === "member",
    ),
  ).toHaveLength(1);

  // The billing owner acts on the request from Settings → Billing.
  await page.evaluate(({ key }) => window.localStorage.setItem(key, "user_enoch"), {
    key: SESSION_KEY,
  });
  await page.goto(NORMAL_DEMO + "/growth/workspace/settings?section=billing");
  await expect(page.locator(".lab-content h1")).toHaveText("Settings");
  await expect(page.getByText("Sam Hill requested Scale · monthly")).toBeVisible();
  await expect(page.getByText("Need more seats for the support team.")).toBeVisible();
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page).toHaveURL(/\/growth\/checkout\?/);
  await expect(page.locator(".lab-content h1")).toHaveText("Review subscription");
  const summary = page.locator('aside[aria-label="Order summary"]');
  await expect(summary).toContainText("Growth → Scale");
  await expect(summary.getByText("R400", { exact: true })).toBeVisible();
  const confirmButton = page.getByRole("button", { name: "Confirm change · R400" });
  await expect(confirmButton).toBeEnabled();

  const checkoutDraftKey = "kasitek:sim-draft:checkout:growth:user_enoch";
  const originalDraft = await page.evaluate(
    (key) => JSON.parse(window.localStorage.getItem(key)!) as Record<string, unknown>,
    checkoutDraftKey,
  );
  expect(originalDraft).toMatchObject({
    planId: "scale",
    cadence: "monthly",
    workspaceId: "labs",
  });
  const oldQuoteId = originalDraft.quoteId as string;

  // Another tab starts a different scope (annual), superseding the open monthly quote.
  await page.evaluate((key) => {
    const scope = window as unknown as { __simStateChanged?: Promise<void> };
    scope.__simStateChanged = new Promise<void>((resolve) => {
      const onStorage = (event: StorageEvent) => {
        if (event.key === key) {
          window.removeEventListener("storage", onStorage);
          resolve();
        }
      };
      window.addEventListener("storage", onStorage);
    });
  }, SIM_STATE_KEY);

  const secondPage = await context.newPage();
  await secondPage.goto(NORMAL_DEMO + "/growth/checkout?plan=scale&cadence=annual");
  await expect(secondPage.locator(".lab-content h1")).toHaveText("Review subscription");
  await expect(
    secondPage.getByRole("button", { name: "Confirm change · R12,740.50" }),
  ).toBeVisible();
  await page.evaluate(
    () => (window as unknown as { __simStateChanged?: Promise<void> }).__simStateChanged,
  );
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  await secondPage.close();

  state = await readSimState(page);
  expect(state.quotes.find((quote) => quote.id === oldQuoteId)?.status).toBe("expired");
  expect(
    state.quotes.find((quote) => quote.workspaceId === "labs" && quote.status === "open"),
  ).toMatchObject({ toPlanId: "scale", toCadence: "annual" });

  await confirmButton.click();
  await expect(page.getByRole("alert")).toContainText(
    "This quote changed. Refresh the review before confirming again.",
  );
  await expect(confirmButton).toBeDisabled();
  await expect(page.getByRole("button", { name: "Refresh quote" })).toBeVisible();
  state = await readSimState(page);
  expect(state.subscriptions.find((item) => item.workspaceId === "labs")?.planId).toBe("growth");
  expect(state.invoices.filter((invoice) => invoice.workspaceId === "labs")).toHaveLength(3);
  expect(
    state.operations.filter(
      (operation) => operation.quoteId === oldQuoteId && operation.status === "succeeded",
    ),
  ).toHaveLength(0);

  // Refresh creates a new quote that must be reviewed and confirmed again.
  await page.getByRole("button", { name: "Refresh quote" }).click();
  await expect(
    page.getByText("This quote changed. Refresh the review before confirming again."),
  ).toHaveCount(0);
  const refreshedConfirm = page.getByRole("button", { name: "Confirm change · R400" });
  await expect(refreshedConfirm).toBeEnabled();
  state = await readSimState(page);
  const refreshedQuote = state.quotes.find(
    (quote) => quote.workspaceId === "labs" && quote.status === "open",
  );
  expect(refreshedQuote).toMatchObject({ toPlanId: "scale", toCadence: "monthly" });
  expect(refreshedQuote?.id).not.toBe(oldQuoteId);

  await refreshedConfirm.click();
  const result = page.getByTestId("checkout-result");
  await expect(result).toBeVisible();
  await expect(result).toContainText("LABS ORG is now on Scale · Monthly.");
  state = await readSimState(page);
  expect(state.subscriptions.find((item) => item.workspaceId === "labs")?.planId).toBe("scale");
  expect(
    state.invoices.filter(
      (invoice) => invoice.workspaceId === "labs" && invoice.kind === "change",
    ),
  ).toHaveLength(1);
});

test("A11: over-limit downgrade blocks, resolves usage, undoes, reschedules and applies once", async ({
  page,
}) => {
  await page.goto(LAB_DEMO + "/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Choose a workspace.");
  await applyScenario(page, "baseline");
  await expect(page).toHaveURL(LAB_DEMO + "/growth/campaigns");
  const periodEndLabel = await browserDate(page, FIXTURE_NOW + 15 * DAY);

  await page.goto(LAB_DEMO + "/growth/upgrade");
  await expect(page.locator(".lab-content h1")).toHaveText("Plans & pricing");
  const starterCard = page.locator('[data-plan="starter"]');
  await starterCard.getByRole("button", { name: "Downgrade to Starter" }).click();
  const blocked = starterCard.getByRole("alert");
  await expect(blocked).toContainText("Downgrade blocked");
  await expect(blocked).toContainText("Team members: 5 used, 2 included on Starter.");
  await expect(blocked).toContainText(
    "Free capacity before scheduling. Current usage: 5 members, 8 contacts.",
  );
  await expect(page).toHaveURL(LAB_DEMO + "/growth/upgrade");
  await blocked.getByRole("button", { name: "Manage team" }).click();

  await expect(page).toHaveURL(LAB_DEMO + "/growth/workspace/team");
  await expect(page.locator(".lab-content h1")).toHaveText("Team");
  await expect(page.getByText("5 / 5 seats on Growth")).toBeVisible();
  await removeMember(page, "lerato@labsorg.co.za", "Lerato Kgosi");
  await removeMember(page, "jordan@example.com", "Jordan Lee");
  await removeMember(page, "sam@example.com", "Sam Hill");
  await expect(page.getByText("2 / 5 seats on Growth")).toBeVisible();
  await expect(page.getByText("2 people with access to this workspace.")).toBeVisible();

  // Schedule the downgrade now that usage fits.
  await page.goto(LAB_DEMO + "/growth/upgrade");
  await starterCard.getByRole("button", { name: "Downgrade to Starter" }).click();
  await expect(page).toHaveURL(/\/growth\/checkout\?plan=starter/);
  await expect(page.locator(".lab-content h1")).toHaveText("Review subscription");
  await expect(page.getByText("Growth → Starter", { exact: true })).toBeVisible();
  const summary = page.locator('aside[aria-label="Order summary"]');
  await expect(summary).toContainText("Free");
  await expect(summary.getByText("Due today", { exact: true })).toBeVisible();
  await expect(summary.getByText("R0", { exact: true })).toBeVisible();
  await expect(summary).toContainText(`At period end · ${periodEndLabel}`);
  await expect(summary.getByText("None", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Due today R0. Free capacity is rechecked when the change takes effect."),
  ).toBeVisible();

  await page.getByRole("button", { name: "Schedule Starter" }).click();
  const scheduledResult = page.getByTestId("checkout-result");
  await expect(scheduledResult).toBeVisible();
  await expect(
    scheduledResult.getByRole("heading", {
      name: `Downgrade scheduled for ${periodEndLabel}.`,
    }),
  ).toBeVisible();
  await expect(scheduledResult).toContainText(
    `LABS ORG keeps Growth until ${periodEndLabel}, then switches to Starter.`,
  );
  await scheduledResult.getByRole("button", { name: "Return to task" }).click();

  await expect(page).toHaveURL(LAB_DEMO + "/growth/workspace/settings?section=billing");
  await expect(page.locator(".lab-content h1")).toHaveText("Settings");
  await expect(
    page.getByText(`Scheduled change to Starter on ${periodEndLabel}.`),
  ).toBeVisible();
  await expect(page.getByText(`switches to Starter on ${periodEndLabel}`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();

  // Undo removes the pending downgrade and keeps the current Growth plan active.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(
    page.getByText(`Scheduled change to Starter on ${periodEndLabel}.`),
  ).toHaveCount(0);
  await expect(page.getByText(`next charge ${periodEndLabel}`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel renewal" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
  let state = await readSimState(page);
  expect(state.subscriptions.find((item) => item.workspaceId === "labs")?.planId).toBe("growth");
  expect(state.subscriptions.find((item) => item.workspaceId === "labs")?.pendingChange).toBeNull();

  // Reschedule after undo.
  await page.goto(LAB_DEMO + "/growth/upgrade");
  await starterCard.getByRole("button", { name: "Downgrade to Starter" }).click();
  await expect(page).toHaveURL(/\/growth\/checkout\?plan=starter/);
  await expect(page.getByRole("button", { name: "Schedule Starter" })).toBeVisible();
  await page.getByRole("button", { name: "Schedule Starter" }).click();
  await expect(page.getByTestId("checkout-result")).toContainText(
    `Downgrade scheduled for ${periodEndLabel}.`,
  );
  await page.getByTestId("checkout-result").getByRole("button", { name: "Return to task" }).click();
  await expect(page).toHaveURL(LAB_DEMO + "/growth/workspace/settings?section=billing");
  await expect(
    page.getByText(`Scheduled change to Starter on ${periodEndLabel}.`),
  ).toBeVisible();

  // Advance time twice from Lab controls; the scheduled downgrade applies once.
  await openLabControls(page);
  await page.getByRole("button", { name: "+30 days" }).click();
  await expect.poll(async () => (await readSimState(page)).clockOffsetMs).toBe(30 * DAY);
  await expect
    .poll(async () => (await readSimState(page)).subscriptions.find((s) => s.workspaceId === "labs")?.planId)
    .toBe("starter");
  const afterFirstAdvance = await readSimState(page);
  const firstLabsSub = afterFirstAdvance.subscriptions.find((item) => item.workspaceId === "labs")!;
  expect(firstLabsSub.pendingChange).toBeNull();
  expect(firstLabsSub.status).toBe("active");
  const firstLabsInvoiceCount = afterFirstAdvance.invoices.filter(
    (invoice) => invoice.workspaceId === "labs",
  ).length;

  await page.getByRole("button", { name: "+30 days" }).click();
  await expect.poll(async () => (await readSimState(page)).clockOffsetMs).toBe(60 * DAY);
  const afterSecondAdvance = await readSimState(page);
  const secondLabsSub = afterSecondAdvance.subscriptions.find(
    (item) => item.workspaceId === "labs",
  )!;
  expect(secondLabsSub.planId).toBe("starter");
  expect(secondLabsSub.version).toBe(firstLabsSub.version);
  expect(secondLabsSub.cycleStart).toBe(firstLabsSub.cycleStart);
  expect(secondLabsSub.cycleEnd).toBe(firstLabsSub.cycleEnd);
  expect(secondLabsSub.pendingChange).toBeNull();
  expect(
    afterSecondAdvance.invoices.filter((invoice) => invoice.workspaceId === "labs"),
  ).toHaveLength(firstLabsInvoiceCount);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { name: "Lab controls" })).toHaveCount(0);

  // The downgraded plan and preserved workspace data remain coherent after reload.
  await expect(page.getByText("Free plan · no upcoming charge")).toBeVisible();
  await expect(
    page.getByText(`Scheduled change to Starter on ${periodEndLabel}.`),
  ).toHaveCount(0);
  const usage = page.locator(".settings-usage");
  await expect(usage).toContainText("Team members");
  await expect(usage).toContainText("2 / 2");
  await expect(usage).toContainText("Contacts");
  await expect(usage).toContainText("8 / 1,000");
  await expect(usage).toContainText("Messages sent");
  await expect(usage).toContainText("1,231 / 1,000");
  state = await readSimState(page);
  expect(state.workspaces.find((workspace) => workspace.id === "labs")).toMatchObject({
    name: "LABS ORG",
    contactsCount: 8,
    sendsCount: 1231,
  });
  expect(state.memberships.filter((membership) => membership.workspaceId === "labs")).toHaveLength(2);
  expect(state.invoices.filter((invoice) => invoice.workspaceId === "labs")).toHaveLength(3);
  await page.reload();
  await expect(page.locator(".lab-content h1")).toHaveText("Settings");
  await expect(page.getByText("Free plan · no upcoming charge")).toBeVisible();
  await expect(page.locator(".settings-usage")).toContainText("2 / 2");
});

test("A12: cancel renewal persists across reload and undo resumes the current plan", async ({
  page,
}) => {
  await signInSeeded(page);
  await page.goto(NORMAL_DEMO + "/growth/workspace/settings?section=billing");
  await expect(page.locator(".lab-content h1")).toHaveText("Settings");
  const periodEndLabel = await browserDate(page, FIXTURE_NOW + 15 * DAY);
  await expect(page.getByText(`next charge ${periodEndLabel}`)).toBeVisible();

  await page.getByRole("button", { name: "Cancel renewal" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("Cancel renewal?");
  await expect(confirm).toContainText(
    `Paid access to LABS ORG remains until ${periodEndLabel}. After that the workspace moves to Starter and data is kept.`,
  );
  await confirm.getByRole("button", { name: "Cancel renewal", exact: true }).click();
  await expect(confirm).toHaveCount(0);
  await expect(page.getByText(`Renewal cancelled. Access ends ${periodEndLabel}.`)).toBeVisible();
  await expect(page.getByText(`access ends ${periodEndLabel}`).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel renewal" })).toHaveCount(0);

  let state = await readSimState(page);
  let labsSub = state.subscriptions.find((item) => item.workspaceId === "labs")!;
  expect(labsSub.planId).toBe("growth");
  expect(labsSub.pendingChange).toMatchObject({
    kind: "cancel",
    effectiveAt: FIXTURE_NOW + 15 * DAY,
  });

  await page.reload();
  await expect(page.getByText(`Renewal cancelled. Access ends ${periodEndLabel}.`)).toBeVisible();
  await expect(page.getByText(`access ends ${periodEndLabel}`).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel renewal" })).toHaveCount(0);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText(`Renewal cancelled. Access ends ${periodEndLabel}.`)).toHaveCount(0);
  await expect(page.getByText(`next charge ${periodEndLabel}`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel renewal" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
  state = await readSimState(page);
  labsSub = state.subscriptions.find((item) => item.workspaceId === "labs")!;
  expect(labsSub.planId).toBe("growth");
  expect(labsSub.pendingChange).toBeNull();

  await page.reload();
  await expect(page.getByText(`next charge ${periodEndLabel}`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel renewal" })).toBeVisible();
  await expect(page.getByText(/Renewal cancelled\. Access ends/)).toHaveCount(0);
});

test("A12: trial ending scenario charges once after time advances and stays coherent across reloads", async ({
  page,
}) => {
  await page.goto(LAB_DEMO + "/");
  await applyScenario(page, "trial-ending");
  await expect(page).toHaveURL(LAB_DEMO + "/agency/settings?section=billing");
  await expect(page.locator(".lab-content h1")).toHaveText("Settings");

  let state = await readSimState(page);
  let agencySub = state.subscriptions.find((item) => item.workspaceId === "agency-studio")!;
  expect(agencySub.status).toBe("trialing");
  expect(agencySub.trialEndsAt).not.toBeNull();
  const trialEndLabel = await browserDate(page, agencySub.trialEndsAt!);
  const trialBanner = page.getByText(
    `Trial ends ${trialEndLabel}. Add a payment method to keep Studio after the trial.`,
  );
  await expect(trialBanner).toBeVisible();
  await expect(page.getByRole("button", { name: "Change payment method" })).toBeVisible();
  await expect(page.getByText("Studio · Trial")).toBeVisible();
  await expect(page.getByText(`trial ends ${trialEndLabel}`).first()).toBeVisible();
  await expect(page.getByText("INV-2026-0113", { exact: true })).toBeVisible();

  await page.reload();
  await expect(trialBanner).toBeVisible();
  await expect(page.getByText("Studio · Trial")).toBeVisible();
  await expect(page.getByText(`trial ends ${trialEndLabel}`).first()).toBeVisible();

  await openLabControls(page);
  await page.getByRole("button", { name: "+1 day" }).click();
  await expect.poll(async () => (await readSimState(page)).clockOffsetMs).toBe(DAY);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { name: "Lab controls" })).toHaveCount(0);

  state = await readSimState(page);
  agencySub = state.subscriptions.find((item) => item.workspaceId === "agency-studio")!;
  expect(agencySub.status).toBe("active");
  expect(agencySub.trialEndsAt).toBeNull();
  const nextChargeLabel = await browserDate(page, agencySub.cycleEnd);
  const agencyInvoices = state.invoices.filter(
    (invoice) => invoice.workspaceId === "agency-studio",
  );
  expect(agencyInvoices).toHaveLength(2);
  const trialInvoice = agencyInvoices.find((invoice) => invoice.description === "Studio after trial")!;
  expect(trialInvoice).toMatchObject({ totalMinor: 29900, status: "paid", currency: "ZAR" });

  await expect(page.getByText(`Trial ends ${trialEndLabel}`)).toHaveCount(0);
  await expect(page.getByText("Studio · Monthly")).toBeVisible();
  await expect(page.getByText(`next charge ${nextChargeLabel}`)).toBeVisible();
  await expect(page.getByText(trialInvoice.number, { exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByText("Studio · Monthly")).toBeVisible();
  await expect(page.getByText(`next charge ${nextChargeLabel}`)).toBeVisible();
  await expect(page.getByText(`Trial ends ${trialEndLabel}`)).toHaveCount(0);
  await expect(page.getByText(trialInvoice.number, { exact: true })).toBeVisible();
});

test("A12: failed renewal becomes past due and recovers after updating method and retrying", async ({
  page,
}) => {
  await page.goto(LAB_DEMO + "/");
  await applyScenario(page, "baseline");
  await page.goto(LAB_DEMO + "/growth/workspace/settings?section=billing");
  await expect(page.locator(".lab-content h1")).toHaveText("Settings");

  let state = await readSimState(page);
  let labsSub = state.subscriptions.find((item) => item.workspaceId === "labs")!;
  const originalPeriodEndLabel = await browserDate(page, labsSub.cycleEnd);
  await expect(page.getByText(`next charge ${originalPeriodEndLabel}`)).toBeVisible();
  await expect(page.getByText("INV-2026-0112", { exact: true })).toBeVisible();

  await openLabControls(page);
  await page.getByRole("button", { name: "Fail next payment: off" }).click();
  await expect(page.getByRole("button", { name: "Fail next payment: on" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "+30 days" }).click();
  await expect.poll(async () => (await readSimState(page)).clockOffsetMs).toBe(30 * DAY);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { name: "Lab controls" })).toHaveCount(0);

  const pastDueBanner = page.getByText(
    "Payment failed for LABS ORG. Update the payment method and retry the renewal to restore full access.",
  );
  await expect(pastDueBanner).toBeVisible();
  await expect(page.getByText("Growth · Past due")).toBeVisible();
  await expect(page.getByText(`next charge ${originalPeriodEndLabel}`)).toBeVisible();
  state = await readSimState(page);
  labsSub = state.subscriptions.find((item) => item.workspaceId === "labs")!;
  expect(labsSub.status).toBe("past_due");
  expect(state.injections.declineNextPayment).toBe(false);
  expect(state.invoices.filter((invoice) => invoice.workspaceId === "labs")).toHaveLength(3);

  await page.reload();
  await expect(pastDueBanner).toBeVisible();
  await expect(page.getByText("Growth · Past due")).toBeVisible();
  await expect(page.getByText("INV-2026-0112", { exact: true })).toBeVisible();

  // Add a declining card and retry: status stays past_due and no invoice is invented.
  await page.getByRole("button", { name: "Update method" }).click();
  let dialog = paymentDialog(page);
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Add demo Visa 0002" }).click();
  await dialog.getByRole("button", { name: "Use method" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("Demo Visa ending 0002", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Retry renewal" }).click();
  await expect(
    page.getByText("Payment was declined. Update the demo payment method and retry."),
  ).toBeVisible();
  await expect(pastDueBanner).toBeVisible();
  await expect(page.getByText("Growth · Past due")).toBeVisible();
  state = await readSimState(page);
  labsSub = state.subscriptions.find((item) => item.workspaceId === "labs")!;
  expect(labsSub.status).toBe("past_due");
  expect(labsSub.paymentMethodId).not.toBe("pm_demo_4242");
  expect(state.invoices.filter((invoice) => invoice.workspaceId === "labs")).toHaveLength(3);
  expect(
    state.operations.filter(
      (operation) =>
        operation.workspaceId === "labs" &&
        operation.type === "update_payment" &&
        operation.status === "declined",
    ),
  ).toHaveLength(1);

  await page.reload();
  await expect(pastDueBanner).toBeVisible();
  await expect(page.getByText("Demo Visa ending 0002", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Payment was declined. Update the demo payment method and retry."),
  ).toHaveCount(0);

  // Restore the working card and retry: active again with one paid renewal invoice.
  await page.getByRole("button", { name: "Update method" }).click();
  dialog = paymentDialog(page);
  await expect(dialog).toBeVisible();
  await dialog.getByRole("radio", { name: /Demo Visa ending 4242/ }).check();
  await dialog.getByRole("button", { name: "Use method" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("Demo Visa ending 4242", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Retry renewal" }).click();
  await expect(pastDueBanner).toHaveCount(0);
  await expect(page.getByText("Growth · Monthly")).toBeVisible();
  state = await readSimState(page);
  labsSub = state.subscriptions.find((item) => item.workspaceId === "labs")!;
  expect(labsSub.status).toBe("active");
  expect(labsSub.paymentMethodId).toBe("pm_demo_4242");
  const renewedPeriodEndLabel = await browserDate(page, labsSub.cycleEnd);
  await expect(page.getByText(`next charge ${renewedPeriodEndLabel}`)).toBeVisible();
  const renewalInvoices = state.invoices.filter(
    (invoice) => invoice.workspaceId === "labs" && invoice.description === "Growth renewal",
  );
  expect(renewalInvoices).toHaveLength(1);
  expect(renewalInvoices[0]).toMatchObject({ totalMinor: 49900, status: "paid" });

  const renewalRow = page.getByText(renewalInvoices[0].number, { exact: true }).locator("..");
  await expect(renewalRow).toContainText(/R\s*499\.00/);
  await expect(renewalRow).toContainText("Paid");

  await page.reload();
  await expect(page.getByText("Growth · Monthly")).toBeVisible();
  await expect(page.getByText(`next charge ${renewedPeriodEndLabel}`)).toBeVisible();
  await expect(page.getByText(renewalInvoices[0].number, { exact: true })).toBeVisible();
  await expect(pastDueBanner).toHaveCount(0);
});

test("A13: seeded invoices open receipts and Export downloads a marked Demo artifact", async ({
  page,
}) => {
  await signInSeeded(page);
  await page.goto(NORMAL_DEMO + "/growth/workspace/settings?section=billing");
  await expect(page.locator(".lab-content h1")).toHaveText("Settings");

  const seededInvoices = [
    { id: "inv_labs_2026_11", number: "INV-2026-0112", issuedAt: FIXTURE_NOW - 30 * DAY },
    { id: "inv_labs_2026_10", number: "INV-2026-0104", issuedAt: FIXTURE_NOW - 60 * DAY },
    { id: "inv_labs_2026_09", number: "INV-2026-0091", issuedAt: FIXTURE_NOW - 90 * DAY },
  ];
  const firstExpectedDate = await browserDate(page, seededInvoices[0].issuedAt);
  for (const invoice of seededInvoices) {
    const row = page.getByText(invoice.number, { exact: true }).locator("..");
    await expect(row).toBeVisible();
    await expect(row).toContainText(/R\s*499\.00/);
    await expect(row).toContainText("Paid");
    await expect(row.getByRole("button", { name: "View" })).toBeVisible();
  }
  const firstRow = page.getByText(seededInvoices[0].number, { exact: true }).locator("..");
  await expect(firstRow).toContainText(firstExpectedDate);

  await firstRow.getByRole("button", { name: "View" }).click();
  await expect(page).toHaveURL(
    NORMAL_DEMO + "/growth/billing/invoices/inv_labs_2026_11",
  );
  await expect(page.locator(".lab-content h1")).toHaveText("Receipt INV-2026-0112");
  await expect(page.locator(".lab-content")).toContainText("Demo receipt");
  await expect(page.locator(".lab-content")).toContainText("Growth monthly");
  await expect(page.locator(".lab-content")).toContainText("Demo Visa ending 4242");
  await expect(page.locator(".lab-content")).toContainText("Fieldwork Coffee");
  await expect(page.locator(".lab-content")).toContainText("R499");
  await expect(page.getByText("Invoice not available.")).toHaveCount(0);

  await page.goto(NORMAL_DEMO + "/growth/workspace/settings?section=billing");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("kasitek-labs-invoices-demo.json");
  const downloadPath = await download.path();
  expect(downloadPath).not.toBeNull();
  const artifact = JSON.parse(await readFile(downloadPath!, "utf8")) as {
    demo: boolean;
    workspace: string;
    workspaceId: string;
    exportedAt: string;
    invoices: Array<{
      number: string;
      amountMinor: number;
      currency: string;
      status: string;
      description: string;
    }>;
  };
  expect(artifact).toMatchObject({ demo: true, workspace: "LABS ORG", workspaceId: "labs" });
  expect(artifact.exportedAt).toBe(new Date(FIXTURE_NOW).toISOString());
  expect(artifact.invoices).toHaveLength(3);
  expect(artifact.invoices.map((invoice) => invoice.number).sort()).toEqual([
    "INV-2026-0091",
    "INV-2026-0104",
    "INV-2026-0112",
  ]);
  for (const invoice of artifact.invoices) {
    expect(invoice).toMatchObject({
      amountMinor: 49900,
      currency: "ZAR",
      status: "paid",
      description: "Growth monthly",
    });
  }
});

test("A13: a fresh free account shows no invoices and no Export action", async ({ page }) => {
  await page.goto(LAB_DEMO + "/");
  await applyScenario(page, "personal-owner");
  await expect(page).toHaveURL(LAB_DEMO + "/growth/campaigns");
  await page.goto(LAB_DEMO + "/growth/workspace/settings?section=billing");
  await expect(page.locator(".lab-content h1")).toHaveText("Settings");
  await expect(page.getByRole("button", { name: "Switch organisation" })).toContainText(
    "Ari Smith",
  );
  await expect(page.getByText("Free plan · no upcoming charge")).toBeVisible();
  await expect(
    page.getByText("No invoices yet. Your first paid invoice will appear here."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Export" })).toHaveCount(0);
  for (const number of ["INV-2026-0112", "INV-2026-0104", "INV-2026-0091"]) {
    await expect(page.getByText(number, { exact: true })).toHaveCount(0);
  }
  const state = await readSimState(page);
  const personalSub = state.subscriptions.find(
    (item) => item.workspaceId === "personal-ari",
  )!;
  expect(personalSub.planId).toBe("starter");
  expect(state.invoices.filter((invoice) => invoice.workspaceId === "personal-ari")).toHaveLength(0);
});

test("A13: another workspace's invoice URL is denied", async ({ page }) => {
  await signInSeeded(page);
  await page.goto(NORMAL_DEMO + "/growth/billing/invoices/inv_agency_2026_11");
  await expect(page.locator(".lab-content")).toContainText("Invoice not available.");
  await expect(page.locator(".lab-content")).toContainText(
    "This receipt doesn't exist for LABS ORG.",
  );
  await expect(page.getByText("Receipt INV-2026-0113")).toHaveCount(0);

  const switcher = page.getByRole("button", { name: "Switch organisation" }).first();
  await switcher.click();
  await page.getByRole("menuitem", { name: /E2E Growth Second Workspace/ }).first().click();
  await expect(switcher).toContainText("E2E Growth Second Workspace");
  await page.goto(NORMAL_DEMO + "/growth/billing/invoices/inv_labs_2026_11");
  await expect(page.locator(".lab-content")).toContainText("Invoice not available.");
  await expect(page.locator(".lab-content")).toContainText(
    "This receipt doesn't exist for E2E Growth Second Workspace.",
  );
  await expect(page.getByText("Receipt INV-2026-0112")).toHaveCount(0);
});
