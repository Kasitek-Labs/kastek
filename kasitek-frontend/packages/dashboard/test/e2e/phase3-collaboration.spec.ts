import { test, expect, type Page } from "@playwright/test";
import { signInSeeded } from "./helpers";

const NORMAL_DEMO = "http://127.0.0.1:3021";
const LAB_DEMO = "http://127.0.0.1:3024";
const DEMO_PASSWORD = "kasi-demo-2026";

test.use({ baseURL: "http://127.0.0.1:3024" });

function watchExternal(page: Page) {
  const urls: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (!["127.0.0.1", "localhost"].includes(url.hostname)) urls.push(request.url());
  });
  return urls;
}

async function fillSignIn(page: Page, email: string, password: string) {
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

async function signOut(page: Page) {
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Sign out", exact: true })
    .click();
}

async function reset(page: Page, path = "/growth/content") {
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

test("Vessel staged review snapshots stages, hides internal notes and accepts the assigned client approval", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const external = watchExternal(page);
  await page.goto(NORMAL_DEMO + "/growth/login");
  await fillSignIn(page, "iamenochchirima@gmail.com", DEMO_PASSWORD);
  await page.waitForURL((url) => url.pathname === "/growth/campaigns");
  await page.goto(NORMAL_DEMO + "/agency/clients/harbor/content?view=reviews");
  await expect(page.locator(".lab-content h1")).toHaveText("Content Studio");
  const itemTitle = "VIP Early Access · WhatsApp Drop";
  await page
    .locator(".editorial-row", { hasText: itemTitle })
    .first()
    .getByRole("button", { name: new RegExp(itemTitle) })
    .click();
  const content = page.locator(".lab-content");
  await expect(content).toContainText("Stages:");
  await expect(content).toContainText("Internal review → Client review");
  await expect(content).toContainText("awaiting internal review");
  await content.getByLabel("Feedback").fill("Private internal note before client review");
  await content.getByLabel("Internal only (hidden from client)").check();
  await content.getByRole("button", { name: "Add comment" }).click();
  await expect(content).toContainText("Private internal note before client review");

  await content.getByRole("button", { name: "Approve", exact: true }).click();
  const approveInternal = page.getByRole("alertdialog");
  await expect(approveInternal).toContainText("Approve exact version?");
  await approveInternal.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(content).toContainText("awaiting client review");
  await expect(content.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  let state = await readLab(page, "agency:harbor");
  let item = state.deliverables.find(
    (entry: { title: string }) => entry.title === itemTitle,
  );
  expect(item.status).toBe("needs_review");
  expect(item.editorial.reviewStages).toEqual(["internal", "client"]);
  expect(item.editorial.decisions.at(-1)?.stage).toBe("internal");

  // Changing the workspace default does not rewrite pending review stages.
  await content.getByLabel("Workspace review").selectOption("internal");
  const policyDialog = page.getByRole("alertdialog");
  await expect(policyDialog).toContainText("Pending reviews keep the stages captured");
  await policyDialog.getByRole("button", { name: "Change policy" }).click();
  state = await readLab(page, "agency:harbor");
  item = state.deliverables.find((entry: { title: string }) => entry.title === itemTitle);
  expect(state.library.policy).toBe("internal");
  expect(item.editorial.reviewStages).toEqual(["internal", "client"]);

  // Assigned client reviewer sees only client-safe content and can complete client approval.
  await signOut(page);
  await page.goto(NORMAL_DEMO + "/agency/login");
  await fillSignIn(page, "alex@example.com", DEMO_PASSWORD);
  await expect(page).toHaveURL(NORMAL_DEMO + "/agency/clients/harbor/overview");
  await page.goto(NORMAL_DEMO + "/agency/clients/harbor/content?view=publish");
  await expect(page.locator(".lab-content")).toContainText("Access denied");
  await page.goto(NORMAL_DEMO + "/agency/clients/harbor/content?view=reviews");
  await expect(page.locator(".lab-content h1")).toHaveText("Content Studio");
  await page
    .locator(".editorial-row", { hasText: itemTitle })
    .first()
    .getByRole("button", { name: new RegExp(itemTitle) })
    .click();
  const clientContent = page.locator(".lab-content");
  await expect(clientContent).not.toContainText("Private internal note before client review");
  await expect(clientContent).not.toContainText("Internal only");
  await expect(clientContent).toContainText("Submitted version v");
  await expect(clientContent).toContainText("only the submitted creative and its review decisions are shown");
  await clientContent.getByRole("button", { name: "Approve", exact: true }).click();
  const approveClient = page.getByRole("alertdialog");
  await expect(approveClient).toContainText("Approve exact version?");
  await approveClient.getByRole("button", { name: "Approve", exact: true }).click();
  await expect
    .poll(async () => {
      const snapshot = await readLab(page, "agency:harbor");
      return snapshot.deliverables.find(
        (entry: { title: string }) => entry.title === itemTitle,
      )?.status;
    })
    .toBe("approved");
  state = await readLab(page, "agency:harbor");
  item = state.deliverables.find((entry: { title: string }) => entry.title === itemTitle);
  expect(item.editorial.decisions.at(-1)?.stage).toBe("client");
  expect(
    state.library.notes.some(
      (note: { body: string; internal: boolean }) =>
        note.body.includes("Private internal note") && note.internal,
    ),
  ).toBe(true);
  expect(external).toEqual([]);
});

test("Mobile client reviewer requests changes and owner resubmission resets staged review", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const external = watchExternal(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(NORMAL_DEMO + "/growth/login");
  await fillSignIn(page, "iamenochchirima@gmail.com", DEMO_PASSWORD);
  await page.waitForURL((url) => url.pathname === "/growth/campaigns");
  await page.goto(NORMAL_DEMO + "/agency/clients/harbor/content?view=reviews");
  const emailTitle = "Cyber Monday · Final 6 Hours WhatsApp";
  const openReview = async (title: string) => {
    await page
      .locator(".editorial-row", { hasText: title })
      .first()
      .locator("button")
      .first()
      .click();
  };
  await openReview(emailTitle);
  await page.locator(".lab-content").getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.locator(".lab-content")).toContainText("awaiting client review");

  await signOut(page);
  await page.goto(NORMAL_DEMO + "/agency/login");
  await fillSignIn(page, "alex@example.com", DEMO_PASSWORD);
  await expect(page).toHaveURL(NORMAL_DEMO + "/agency/clients/harbor/overview");
  await page.goto(NORMAL_DEMO + "/agency/clients/harbor/content?view=reviews");
  await openReview(emailTitle);
  await expect(page.locator(".lab-content")).not.toContainText("Private internal note");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(2);
  await page.locator(".lab-content").getByRole("button", { name: "Request changes" }).click();
  const prompt = page.getByRole("dialog");
  await prompt.getByLabel("Reason").fill("Tighten the subject and resubmit");
  await prompt.getByRole("button", { name: "Request changes", exact: true }).click();
  await expect
    .poll(async () => {
      const snapshot = await readLab(page, "agency:harbor");
      return snapshot.deliverables.find(
        (entry: { title: string }) => entry.title === emailTitle,
      )?.status;
    })
    .toBe("changes_requested");
  let state = await readLab(page, "agency:harbor");
  let item = state.deliverables.find((entry: { title: string }) => entry.title === emailTitle);
  expect(item.editorial.decisions.at(-1)?.stage).toBe("client");
  expect(item.editorial.decisions.at(-1)?.reason).toBe("Tighten the subject and resubmit");

  await signOut(page);
  await page.goto(NORMAL_DEMO + "/growth/login");
  await fillSignIn(page, "iamenochchirima@gmail.com", DEMO_PASSWORD);
  await page.waitForURL((url) => url.pathname === "/growth/campaigns");
  await page.goto(
    NORMAL_DEMO +
      `/agency/clients/harbor/content?edit=${encodeURIComponent(item.id)}`,
  );
  await expect(page.getByLabel("Internal title")).toHaveValue(emailTitle);
  await page.getByLabel("first_name source").selectOption({ label: "name" });
  await page.getByLabel("first_name fallback").fill("there");
  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect
    .poll(async () => {
      const snapshot = await readLab(page, "agency:harbor");
      return snapshot.deliverables.find(
        (entry: { id: string }) => entry.id === item.id,
      )?.version;
    })
    .toBe(item.version + 1);
  state = await readLab(page, "agency:harbor");
  item = state.deliverables.find((entry: { id: string }) => entry.id === item.id);
  expect(item.status).toBe("needs_review");
  expect(item.editorial.reviewStages).toEqual(["internal", "client"]);
  expect(item.editorial.decisions).toBeUndefined();
  expect(external).toEqual([]);
});

test("Calendar separates tentative and confirmed schedules, keeps an unscheduled tray and shows future agency dates", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const external = watchExternal(page);
  await signInSeeded(page);
  await reset(page, "/growth/content?view=calendar");
  const content = page.locator(".lab-content");
  await expect(page.getByLabel("Filter by scope")).toBeVisible();
  await expect(page.getByLabel("Filter by owner")).toBeVisible();
  await expect(page.locator('[data-schedule-state="confirmed"]').first()).toBeVisible();
  await expect(page.locator('[data-schedule-state="tentative"]').first()).toBeVisible();
  const unscheduled = page.locator("details.editorial-day summary", { hasText: "Unscheduled" });
  await expect(unscheduled).toBeVisible();
  const details = page.locator("details.editorial-day").first();
  await expect(details).toHaveAttribute("open", "");
  await unscheduled.click();
  await expect(details).not.toHaveAttribute("open", "");
  await expect(content).toContainText("Tentative");
  expect(external).toEqual([]);
});

test("Agency calendar restricts the reviewer to the assigned client and computes the next future item", async ({
  page,
}) => {
  const external = watchExternal(page);
  await page.goto(NORMAL_DEMO + "/agency/login");
  await fillSignIn(page, "alex@example.com", DEMO_PASSWORD);
  await expect(page).toHaveURL(NORMAL_DEMO + "/agency/clients/harbor/overview");
  await page.goto(NORMAL_DEMO + "/agency/calendar");
  await expect(page.locator(".lab-content h1")).toHaveText("Calendar");
  const clientFilter = page.getByLabel("Client filter");
  await expect(clientFilter.locator("option")).toHaveText(["All clients", "Harbor & Co"]);
  await expect(page.locator(".lab-content")).toContainText("Next item");
  await expect(page.locator(".lab-content")).toContainText("Confirmed");
  await expect(page.locator(".lab-content")).not.toContainText("Northwind Studio");
  expect(external).toEqual([]);
});

test("Publishing separates blocked and uncertain work and exposes next actions in the queue", async ({
  page,
}) => {
  const external = watchExternal(page);
  await signInSeeded(page);
  await reset(page, "/growth/content?view=publish");
  const content = page.locator(".lab-content");
  await expect(content).toContainText("Publishing queue");
  const statusFilter = page.getByLabel("Filter by status");
  await expect(statusFilter.locator("option")).toContainText([
    "All",
    "Draft",
    "Scheduled",
    "Processing",
    "Accepted",
    "Confirmed",
    "Failed",
    "Uncertain",
    "Held",
    "Cancelled",
  ]);
  // A failed/uncertain synthetic attempt sorts ahead of normal scheduled work and shows next action.
  await page.evaluate(() => {
    const key = "kasitek-lab:marketing:growth:labs";
    const raw = localStorage.getItem(key);
    if (!raw) return;
    const state = JSON.parse(raw);
    const item = state.deliverables.find((entry: { campaignId: string | null }) => entry.campaignId);
    state.delivery.attempts = [
      {
        id: "attempt_uncertain_phase3",
        deliverableId: item.id,
        campaignId: item.campaignId,
        occurrence: "once",
        destinationId: "ig",
        provider: "instagram",
        destination: "Instagram · @fieldwork.coffee",
        message: "Synthetic test message",
        at: state.now,
        due: state.now - 60_000,
        status: "unknown",
        costMinor: 0,
        version: item.version,
        fingerprint: "test",
        history: [{ actor: "Simulator", status: "unknown", at: state.now, reason: "Outcome unknown" }],
      },
    ];
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.reload();
  await expect(page.locator(".lab-content")).toContainText("Uncertain");
  await expect(page.getByLabel("Filter by status")).toHaveValue("");
  await page.getByLabel("Filter by status").selectOption("uncertain");
  await expect(page.locator(".lab-content")).toContainText("Uncertain");
  await page.locator("details", { hasText: "Delivery history" }).first().click().catch(() => {});
  await expect(page.locator(".lab-content")).toContainText(
    "Reconcile the provider receipt before retrying",
  );
  expect(external).toEqual([]);
});
