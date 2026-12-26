import { test, expect, type Page } from "@playwright/test";
import { signInSeeded } from "./helpers";
import { selectVisibleOption } from "./select-controls";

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
  await selectVisibleOption(content.getByLabel("Workspace review"), "Internal");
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
      .getByRole("button", { name: new RegExp(title) })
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
  await selectVisibleOption(page.getByLabel("first_name source"), "name");
  await page.getByLabel("first_name fallback").fill("there");
  await page.getByRole("button", { name: "Confirm batch review" }).click();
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
  await clientFilter.click();
  await expect(page.getByRole("option")).toHaveText(["All clients", "Harbor & Co"]);
  await page.keyboard.press("Escape");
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
  await expect(statusFilter).toContainText("All");
  await statusFilter.click();
  await expect(page.getByRole("option")).toContainText([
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
  await page.keyboard.press("Escape");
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
  await expect(page.getByLabel("Filter by status")).toContainText("All");
  await selectVisibleOption(page.getByLabel("Filter by status"), "Uncertain");
  await expect(page.locator(".lab-content")).toContainText("Uncertain");
  await page.locator("details", { hasText: "Delivery history" }).first().click().catch(() => {});
  await expect(page.locator(".lab-content")).toContainText(
    "Reconcile the provider receipt before retrying",
  );
  expect(external).toEqual([]);
});

test("RV06: Calendar keyboard and Move date reschedule shows DST shift preview and persists filters on return", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const external = watchExternal(page);
  await signInSeeded(page);
  await reset(page, "/growth/content?view=calendar");

  // Bulk selection bar is hidden when nothing is selected.
  await expect(page.getByLabel("Bulk calendar actions")).toHaveCount(0);

  // Set filters and view, open an item, return, and verify exact restoration from sessionStorage.
  await selectVisibleOption(page.getByLabel("Filter by channel"), "Email");
  await page.getByRole("button", { name: "Week", exact: true }).click();
  await expect(page.getByLabel("Filter by channel")).toContainText("Email");
  const persisted = await page.evaluate(() =>
    sessionStorage.getItem("kasitek-lab:marketing:growth:labs:calendar-filters"),
  );
  expect(persisted).toContain('"channelFilter":"email"');
  expect(persisted).toContain('"mode":"Week"');

  // Navigate away to an item editor and back to /growth/content?view=calendar.
  const firstAgendaItem = page.locator(".editorial-row button").first();
  if ((await firstAgendaItem.count()) > 0) {
    await firstAgendaItem.click();
    await expect(page).toHaveURL(/edit=/);
  } else {
    await page.goto(LAB_DEMO + "/growth/content?view=content");
  }
  await page.goto(LAB_DEMO + "/growth/content?view=calendar");
  await expect(page.getByLabel("Filter by channel")).toContainText("Email");
  await expect(page.getByRole("button", { name: "Week", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Reset filters" }).click();
  await expect(page.getByLabel("Filter by channel")).toContainText("All channels");

  // Seed an America/New_York campaign and item on DST spring-forward boundary (2027-03-13 -> 2027-03-14).
  await page.evaluate(() => {
    const key = "kasitek-lab:marketing:growth:labs";
    const raw = localStorage.getItem(key);
    if (!raw) return;
    const state = JSON.parse(raw);
    const campaign = state.campaigns.find((c: { id: string }) => c.id);
    campaign.brief.timezone = "America/New_York";
    state.deliverables.unshift({
      id: "rv06_dst_item",
      campaignId: campaign.id,
      phaseKey: campaign.phases[0]?.key ?? "warmup",
      format: "email",
      channelLabel: "Email",
      title: "RV06 DST Shift Test",
      headline: "Spring forward preview",
      body: "Testing DST offset shift.",
      owner: "Owner",
      status: "approved",
      version: 1,
      scheduledDate: "2027-03-13",
      scheduledDayLabel: "Sat, 13 Mar 2027",
      scheduledTime: "09:00",
      comments: [],
    });
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.goto(LAB_DEMO + "/growth/content?view=calendar");
  await page.getByRole("button", { name: "Month", exact: true }).click();
  await page.getByLabel("Calendar date").fill("2027-03-13");

  // Keyboard ArrowRight opens the unified move dialog with DST shift preview.
  const dstCard = page.locator('[data-calendar-card="rv06_dst_item"] button').first();
  await expect(dstCard).toBeVisible();
  await dstCard.focus();
  await dstCard.press("ArrowRight");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("New date")).toHaveValue("2027-03-14");
  const shiftPreview = dialog.getByTestId("timezone-shift-preview");
  await expect(shiftPreview).toContainText("America/New_York");
  await expect(shiftPreview).toContainText("DST spring-forward (+60 min)");
  await expect(shiftPreview).toContainText("UTC-05:00 → UTC-04:00");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);

  // Accessible Move date button opens the same dialog and applies the move.
  await page
    .locator('[data-calendar-card="rv06_dst_item"]')
    .getByRole("button", { name: "Move date for RV06 DST Shift Test" })
    .click();
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("New date").fill("2027-03-14");
  await expect(dialog.getByTestId("timezone-shift-preview")).toContainText(
    "DST spring-forward (+60 min)",
  );
  await dialog.getByRole("button", { name: "Move", exact: true }).click();
  await expect
    .poll(async () => {
      const state = await readLab(page);
      return state.deliverables.find((d: { id: string }) => d.id === "rv06_dst_item")
        ?.scheduledDate;
    })
    .toBe("2027-03-14");

  // Bulk bar appears ONLY when an agenda item is selected.
  await page.getByLabel("Move RV06 DST Shift Test").check();
  await expect(page.getByLabel("Bulk calendar actions")).toBeVisible();
  await page.getByRole("button", { name: "Clear selection" }).click();
  await expect(page.getByLabel("Bulk calendar actions")).toHaveCount(0);

  expect(external).toEqual([]);
});

test("RV08: Publish queue holds due attempts for missed approval and lost connection until remediation", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const external = watchExternal(page);
  await signInSeeded(page);
  await reset(page, "/growth/content?view=publish");

  await page.evaluate(() => {
    const key = "kasitek-lab:marketing:growth:labs";
    const raw = localStorage.getItem(key);
    if (!raw) return;
    const state = JSON.parse(raw);
    const due = state.now - 10_000;
    const igConn = state.connections.find((c: { provider: string }) => c.provider === "instagram");
    if (igConn) {
      igConn.status = "disconnected";
      igConn.reason = "Account disconnected";
    }
    state.deliverables.unshift(
      {
        id: "rv08_missed_approval",
        campaignId: null,
        phaseKey: "standalone",
        format: "email",
        channelLabel: "Email",
        title: "RV08 Unapproved Due Post",
        headline: "Needs review",
        body: "Still awaiting approval.",
        owner: "Owner",
        status: "needs_review",
        version: 1,
        scheduledDate: "2026-12-20",
        scheduledDayLabel: "Today",
        scheduledTime: "09:00",
        comments: [],
      },
      {
        id: "rv08_lost_connection",
        campaignId: null,
        phaseKey: "standalone",
        format: "social",
        channelLabel: "Instagram",
        title: "RV08 Disconnected Due Post",
        headline: "Connection lost",
        body: "Instagram dropped.",
        owner: "Owner",
        status: "approved",
        version: 1,
        scheduledDate: "2026-12-20",
        scheduledDayLabel: "Today",
        scheduledTime: "09:00",
        destinations: [
          {
            id: "rv08_dest_ig",
            provider: "instagram",
            label: "Instagram",
            account: "@fieldwork.coffee",
            accountId: igConn?.id ?? "conn_instagram",
            health: "disconnected",
          },
        ],
        comments: [],
      },
    );
    state.delivery.attempts.push(
      {
        id: "rv08_att_approval",
        deliverableId: "rv08_missed_approval",
        campaignId: null,
        occurrence: "once",
        destination: "Email",
        message: "Still awaiting approval.",
        at: due,
        due,
        status: "queued",
        costMinor: 0,
        version: 1,
        fingerprint: "fp1",
        history: [{ actor: "owner", status: "queued", at: due, reason: "Launch confirmed" }],
      },
      {
        id: "rv08_att_conn",
        deliverableId: "rv08_lost_connection",
        campaignId: null,
        occurrence: "once",
        destinationId: "rv08_dest_ig",
        provider: "instagram",
        destination: "Instagram · @fieldwork.coffee",
        message: "Instagram dropped.",
        at: due,
        due,
        status: "queued",
        costMinor: 0,
        version: 1,
        fingerprint: "fp2",
        history: [{ actor: "owner", status: "queued", at: due, reason: "Launch confirmed" }],
      },
    );
    localStorage.setItem(key, JSON.stringify(state));
  });

  await page.reload();
  await expect
    .poll(async () => {
      const state = await readLab(page);
      const a = state.delivery.attempts.find((x: { id: string }) => x.id === "rv08_att_approval");
      const b = state.delivery.attempts.find((x: { id: string }) => x.id === "rv08_att_conn");
      return {
        aStatus: a?.status,
        aReason: a?.history.at(-1)?.reason,
        bStatus: b?.status,
        bReason: b?.history.at(-1)?.reason,
      };
    })
    .toEqual({
      aStatus: "held",
      aReason: "Missed approval — approve and reschedule",
      bStatus: "held",
      bReason: "Connection lost — reconnect and confirm",
    });

  await expect(page.locator('[data-hold-reason="missed_approval"]')).toContainText(
    "Missed approval — approve and reschedule",
  );
  await expect(page.locator('[data-hold-reason="missed_approval"]')).toContainText(
    "Review & approve",
  );
  await expect(page.locator('[data-hold-reason="connection_lost"]')).toContainText(
    "Connection lost — reconnect and confirm",
  );
  await expect(page.locator('[data-hold-reason="connection_lost"]')).toContainText("Reconnect");
  expect(external).toEqual([]);
});

test("RV08: Uncertain attempts block retry until reconciled and completed receipts stay idempotent across reloads", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const external = watchExternal(page);
  await signInSeeded(page);
  await reset(page, "/growth/content?view=publish");

  await page.evaluate(() => {
    const key = "kasitek-lab:marketing:growth:labs";
    const raw = localStorage.getItem(key);
    if (!raw) return;
    const state = JSON.parse(raw);
    const now = state.now;
    state.deliverables.unshift({
      id: "rv08_idemp_item",
      campaignId: null,
      phaseKey: "standalone",
      format: "social",
      channelLabel: "Instagram · Facebook",
      title: "RV08 Reconcile & Idempotency",
      headline: "Multi-dest test",
      body: "Multi-dest body.",
      thumbnail: "/media/roast.jpg",
      owner: "Owner",
      status: "paused",
      version: 1,
      scheduledDate: "2026-12-20",
      scheduledDayLabel: "Today",
      scheduledTime: "10:00",
      destinations: [
        {
          id: "rv08_idemp_ig",
          provider: "instagram",
          label: "Instagram",
          account: "@fieldwork.coffee",
          accountId: "conn_instagram",
          health: "connected",
        },
        {
          id: "rv08_idemp_fb",
          provider: "facebook",
          label: "Facebook",
          account: "Fieldwork Coffee Page",
          accountId: "conn_facebook",
          health: "connected",
        },
      ],
      comments: [],
    });
    state.delivery.attempts.push(
      {
        id: "rv08_idemp_att_ig",
        deliverableId: "rv08_idemp_item",
        campaignId: null,
        occurrence: "once",
        destinationId: "rv08_idemp_ig",
        provider: "instagram",
        providerRef: "rcpt_ig_keep_1",
        destination: "Instagram · @fieldwork.coffee",
        message: "Multi-dest body.",
        at: now - 30_000,
        due: now - 60_000,
        status: "published",
        costMinor: 0,
        version: 1,
        fingerprint: "fp_ig",
        history: [
          { actor: "Simulator", status: "accepted", at: now - 40_000, reason: "Accepted" },
          {
            actor: "Simulator",
            status: "published",
            at: now - 30_000,
            reason: "Simulated receipt · rcpt_ig_keep_1",
          },
        ],
      },
      {
        id: "rv08_idemp_att_fb",
        deliverableId: "rv08_idemp_item",
        campaignId: null,
        occurrence: "once",
        destinationId: "rv08_idemp_fb",
        provider: "facebook",
        destination: "Facebook · Fieldwork Coffee Page",
        message: "Multi-dest body.",
        at: now - 20_000,
        due: now - 60_000,
        status: "unknown",
        costMinor: 0,
        version: 1,
        fingerprint: "fp_fb",
        history: [{ actor: "Simulator", status: "unknown", at: now - 20_000, reason: "Timeout" }],
      },
    );
    localStorage.setItem(key, JSON.stringify(state));
  });

  await page.reload();
  const row = page.locator("#queue-item-rv08_idemp_item");
  await expect(row).toBeVisible();

  // Uncertain attempt blocks bulk Retry failed.
  await row.getByLabel("Select RV08 Reconcile & Idempotency").check();
  await expect(
    page.getByLabel("Bulk publishing actions").getByRole("button", { name: "Retry failed" }),
  ).toBeDisabled();

  // Reconcile unknown -> Confirm failed -> Retry Facebook.
  await row.getByRole("button", { name: "Confirm failed" }).first().click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Confirm failed" }).click();
  await expect(row.getByRole("button", { name: "Retry Facebook" })).toBeVisible();
  await row.getByRole("button", { name: "Retry Facebook" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Retry failed" }).click();

  await expect
    .poll(
      async () => {
        const state = await readLab(page);
        return state.delivery.attempts.find((a: { id: string }) => a.id === "rv08_idemp_att_fb")
          ?.status;
      },
      { timeout: 15_000 },
    )
    .toBe("published");

  // Reload and assert already published IG receipt was never resent.
  await page.reload();
  const state = await readLab(page);
  const ig = state.delivery.attempts.find((a: { id: string }) => a.id === "rv08_idemp_att_ig");
  expect(ig.providerRef).toBe("rcpt_ig_keep_1");
  expect(ig.history.filter((h: { status: string }) => h.status === "accepted")).toHaveLength(1);
  expect(external).toEqual([]);
});

test("RV09: Bulk confirmation previews counts and partial-success links directly to unresolved items", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const external = watchExternal(page);
  await signInSeeded(page);
  await reset(page, "/growth/content?view=publish");

  await page.evaluate(() => {
    const key = "kasitek-lab:marketing:growth:labs";
    const raw = localStorage.getItem(key);
    if (!raw) return;
    const state = JSON.parse(raw);
    const future = state.now + 3600_000;
    state.deliverables.unshift(
      {
        id: "rv09_bulk_ok",
        campaignId: null,
        phaseKey: "standalone",
        format: "email",
        channelLabel: "Email",
        title: "RV09 Bulk Eligible",
        headline: "Ready",
        body: "Ready to resume.",
        owner: "Owner",
        status: "approved",
        version: 1,
        scheduledDate: "2026-12-21",
        scheduledDayLabel: "Tomorrow",
        scheduledTime: "10:00",
        editorial: {
          sender: "Fieldwork Coffee",
          replyTo: "hello@fieldwork.coffee",
        },
        comments: [],
      },
      {
        id: "rv09_bulk_blocked",
        campaignId: null,
        phaseKey: "standalone",
        format: "email",
        channelLabel: "Email",
        title: "RV09 Bulk Unresolved",
        headline: "Blocked",
        body: "Unapproved item.",
        owner: "Owner",
        status: "needs_review",
        version: 1,
        scheduledDate: "2026-12-21",
        scheduledDayLabel: "Tomorrow",
        scheduledTime: "11:00",
        comments: [],
      },
    );
    state.delivery.attempts.push(
      {
        id: "rv09_att_ok",
        deliverableId: "rv09_bulk_ok",
        campaignId: null,
        occurrence: "once",
        destination: "Email",
        message: "Ready to resume.",
        at: state.now,
        due: future,
        status: "held",
        costMinor: 0,
        version: 1,
        fingerprint: "fp1",
        history: [{ actor: "owner", status: "held", at: state.now, reason: "Paused manually" }],
      },
      {
        id: "rv09_att_irrev",
        deliverableId: "rv09_bulk_ok",
        campaignId: null,
        occurrence: "once",
        destination: "Email · accepted",
        message: "Already sent.",
        at: state.now,
        due: state.now - 10_000,
        status: "accepted",
        costMinor: 0,
        version: 1,
        fingerprint: "fp2",
        history: [{ actor: "Simulator", status: "accepted", at: state.now, reason: "Accepted" }],
      },
      {
        id: "rv09_att_blocked",
        deliverableId: "rv09_bulk_blocked",
        campaignId: null,
        occurrence: "once",
        destination: "Email",
        message: "Unapproved item.",
        at: state.now,
        due: future,
        status: "held",
        costMinor: 0,
        version: 1,
        fingerprint: "fp3",
        history: [
          {
            actor: "Simulator",
            status: "held",
            at: state.now,
            reason: "Missed approval — approve and reschedule",
          },
        ],
      },
    );
    localStorage.setItem(key, JSON.stringify(state));
  });

  await page.reload();
  await page.getByLabel("Select RV09 Bulk Eligible").check();
  await page.getByLabel("Select RV09 Bulk Unresolved").check();

  const bulkBar = page.getByLabel("Bulk publishing actions");
  await bulkBar.getByRole("button", { name: "Resume" }).click();
  const confirmDialog = page.getByRole("alertdialog");
  await expect(confirmDialog).toContainText("2 eligible");
  await expect(confirmDialog).toContainText("1 skipped");
  await expect(confirmDialog).toContainText("1 irreversible");
  await confirmDialog.getByRole("button", { name: "Resume" }).click();

  const resultBanner = page.getByLabel("Bulk action result");
  await expect(resultBanner).toContainText("1 updated");
  await expect(resultBanner).toContainText("1 unresolved");
  await expect(resultBanner).toContainText("RV09 Bulk Unresolved");
  await expect(resultBanner.getByRole("button", { name: "Open editor" })).toBeVisible();
  await resultBanner.getByRole("link", { name: "Open unresolved item" }).click();
  await expect(page).toHaveURL(/item=rv09_bulk_blocked/);
  await expect(page.locator("#queue-item-rv09_bulk_blocked")).toBeVisible();
  expect(external).toEqual([]);
});

test("RV09: Mobile 390x844 Emergency pause holds active work with no horizontal overflow", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const external = watchExternal(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInSeeded(page);
  await reset(page, "/growth/content?view=publish");

  await page.evaluate(() => {
    const key = "kasitek-lab:marketing:growth:labs";
    const raw = localStorage.getItem(key);
    if (!raw) return;
    const state = JSON.parse(raw);
    const future = state.now + 3600_000;
    state.deliverables.unshift({
      id: "rv09_mobile_active",
      campaignId: null,
      phaseKey: "standalone",
      format: "email",
      channelLabel: "Email",
      title: "RV09 Mobile Emergency Pause Target",
      headline: "Scheduled",
      body: "Active work.",
      owner: "Owner",
      status: "scheduled",
      version: 1,
      scheduledDate: "2026-12-21",
      scheduledDayLabel: "Tomorrow",
      scheduledTime: "12:00",
      comments: [],
    });
    state.delivery.attempts.push({
      id: "rv09_mobile_att",
      deliverableId: "rv09_mobile_active",
      campaignId: null,
      occurrence: "once",
      destination: "Email",
      message: "Active work.",
      at: state.now,
      due: future,
      status: "queued",
      costMinor: 0,
      version: 1,
      fingerprint: "fp_mob",
      history: [{ actor: "owner", status: "queued", at: state.now, reason: "Launch confirmed" }],
    });
    localStorage.setItem(key, JSON.stringify(state));
  });

  await page.reload();
  const overflowBefore = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflowBefore).toBeLessThanOrEqual(2);

  const pauseBtn = page.getByRole("button", { name: "Emergency pause", exact: true });
  await expect(pauseBtn).toBeVisible();
  await expect(pauseBtn).toBeEnabled();
  await pauseBtn.click();

  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Emergency pause all publishing?");
  await dialog.getByRole("button", { name: "Emergency pause", exact: true }).click();

  await expect
    .poll(async () => {
      const state = await readLab(page);
      const att = state.delivery.attempts.find((a: { id: string }) => a.id === "rv09_mobile_att");
      const activeCampaigns = state.campaigns.filter(
        (c: { cancelled?: boolean; emergencyPaused?: boolean; status: string }) =>
          !c.cancelled && !c.emergencyPaused && c.status !== "paused" && c.status !== "completed",
      );
      return { status: att?.status, activeCampaigns: activeCampaigns.length };
    })
    .toEqual({ status: "held", activeCampaigns: 0 });

  const overflowAfter = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflowAfter).toBeLessThanOrEqual(2);
  expect(external).toEqual([]);
});
