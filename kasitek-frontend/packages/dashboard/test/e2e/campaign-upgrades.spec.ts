import { test, expect, type Page } from "@playwright/test";
import { signInSeeded } from "./helpers";

const PILOT_ENABLED = process.env.VITE_RIPPLE_DESIGN_PILOT === "1";

function portfolioTab(page: Page, name: RegExp | string) {
  return PILOT_ENABLED ? page.getByRole("tab", { name }) : page.getByRole("button", { name });
}

function portfolioView(page: Page, name: string) {
  return PILOT_ENABLED
    ? page.getByRole("radio", { name, exact: true })
    : page.getByRole("button", { name, exact: true });
}

// Phase 2B campaign creation, linking and operations run against the shared
// Demo Lab fixture scopes. No network request leaves localhost.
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

async function stage(page: Page, name: string) {
  await page
    .locator(".lab-content-nav button, .lab-content-nav a")
    .filter({ hasText: name })
    .first()
    .click();
}

test("Portfolio preserves views, filters, saved views, playbooks, duplication and next actions", async ({
  page,
}) => {
  const external = watchExternal(page);
  await reset(page);
  await expect(page.locator("#new-campaign-trigger[data-slot=button].kt-btn")).toHaveCount(PILOT_ENABLED ? 1 : 0);
  if (PILOT_ENABLED) {
    await expect(page.locator(".kt-design.kasitek-design-pilot")).toBeVisible();
    const portalTokens = await page.evaluate(() => ({
      hasClass: document.body.classList.contains("kt-design"),
      ktUi: getComputedStyle(document.body).getPropertyValue("--kt-ui").trim(),
    }));
    expect(portalTokens.hasClass).toBe(true);
    expect(portalTokens.ktUi).not.toBe("");
    const dateRangeTrigger = page.getByRole("button", { name: "Filter by date range" });
    await dateRangeTrigger.click();
    await expect(page.getByRole("dialog", { name: "Choose date range" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Choose date range" })).toHaveCount(0);
  } else {
    await expect(page.locator(".kt-design")).toHaveCount(0);
  }
  await expect(page.locator("section[aria-label='Campaigns']")).toContainText(
    "Always-On Meta & Google Lead Gen",
  );
  // Board and roadmap views remain available and show the next action.
  await portfolioView(page, "Board").click();
  await expect(page.locator("section[aria-label='Campaigns']")).toContainText(
    "Review active programme",
  );
  await portfolioView(page, "Roadmap").click();
  await expect(page.locator("section[aria-label='Campaigns']")).toContainText(
    "Review held work and resume",
  );
  await portfolioView(page, "List").click();

  // Status filters and saving a named view.
  await portfolioTab(page, /^Paused/).click();
  if (PILOT_ENABLED) {
    await expect(portfolioTab(page, /^Paused/)).toHaveAttribute("aria-selected", "true");
  }
  await expect(page.locator("section[aria-label='Campaigns']")).toContainText(
    "B2B Café & Office Wholesale Outreach",
  );
  await page.getByRole("button", { name: "Save view" }).click();
  const prompt = page.getByRole("dialog");
  const viewName = prompt.getByLabel("View name");
  if (PILOT_ENABLED) {
    await expect(viewName).toHaveClass(/\bkt-input\b/);
    await expect(prompt.getByRole("button", { name: "Save view" })).toHaveClass(/\bkt-btn\b/);
  } else {
    await expect(viewName).not.toHaveClass(/\bkt-input\b/);
  }
  await viewName.fill("Paused wholesale");
  await prompt.getByRole("button", { name: "Save view" }).click();
  if (PILOT_ENABLED) {
    const savedViewsTrigger = page.getByRole("combobox", { name: "Saved campaign views" });
    await expect(savedViewsTrigger).toBeVisible();
    await portfolioTab(page, /^All/).click();
    await expect(portfolioTab(page, /^All/)).toHaveAttribute("aria-selected", "true");
    await savedViewsTrigger.click();
    const pausedOption = page.getByRole("option", { name: "Paused wholesale" });
    await expect(pausedOption).toBeVisible();
    await pausedOption.click();
  } else {
    await expect(page.getByLabel("Saved campaign views")).toContainText("Paused wholesale");
    await portfolioTab(page, /^All/).click();
    await page.getByLabel("Saved campaign views").selectOption("Paused wholesale");
  }
  await expect(page.locator("section[aria-label='Campaigns']")).toContainText(
    "B2B Café & Office Wholesale Outreach",
  );
  await expect(page.locator("section[aria-label='Campaigns']")).not.toContainText(
    "Always-On Meta & Google Lead Gen",
  );

  // Playbooks and duplication prefill New campaign without creating anything yet.
  await portfolioTab(page, /^Playbooks/).click();
  await expect(page.locator(".lab-content")).toContainText("Ongoing Always-On Lead Gen");
  await page.getByRole("button", { name: "Use playbook" }).first().click();
  let dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Campaign name")).toHaveValue("Ongoing Always-On Lead Gen");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  const before = await readLab(page);
  await portfolioTab(page, /^All/).click();
  await page.getByLabel("Search campaigns").fill("Always-On Meta");
  const row = page.locator("section[aria-label='Campaigns'] [role='button']", {
    hasText: "Always-On Meta & Google Lead Gen",
  });
  await expect(row).toContainText("open launch checks");
  await expect(row).toContainText("ready");
  await row.click();
  await expect(page.locator(".lab-content h1")).toHaveText("Always-On Meta & Google Lead Gen");
  await page.getByRole("link", { name: "Duplicate" }).click();
  dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Campaign name")).toHaveValue(
    "Always-On Meta & Google Lead Gen · Copy",
  );
  await page.keyboard.press("Escape");
  const after = await readLab(page);
  expect(after.campaigns.length).toBe(before.campaigns.length);
  expect(after.deliverables.length).toBe(before.deliverables.length);
  expect(after.delivery.attempts.length).toBe(before.delivery.attempts.length);
  expect(external).toEqual([]);
});

test("Quick push public social opens the composer without contacts or WhatsApp and cancel creates nothing", async ({
  page,
}) => {
  const external = watchExternal(page);
  await reset(page, "/growth/content");
  // Remove contacts and disconnect WhatsApp in the fixture before creating.
  await page.evaluate(() => {
    const key = "kasitek-lab:marketing:growth:labs";
    const raw = localStorage.getItem(key);
    if (!raw) return;
    const state = JSON.parse(raw);
    state.contacts = [];
    state.delivery.contacts = [];
    state.delivery.audiences = {};
    state.connections = state.connections.map((connection: { format: string; status: string }) =>
      connection.format === "whatsapp" ? { ...connection, status: "disconnected" } : connection,
    );
    state.offline = ["whatsapp", "email"];
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.reload();
  const baseline = await readLab(page);

  // Cancel before saving leaves no campaign, content or attempt.
  await page.goto("/growth/campaigns");
  await page.getByRole("button", { name: "New campaign" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /Quick push/ }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByLabel("Campaign name").fill("Cancelled quick push");
  await dialog.getByRole("button", { name: "Back", exact: true }).click();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  const afterCancel = await readLab(page);
  expect(afterCancel.campaigns.length).toBe(baseline.campaigns.length);
  expect(afterCancel.deliverables.length).toBe(baseline.deliverables.length);
  expect(afterCancel.delivery.attempts.length).toBe(baseline.delivery.attempts.length);

  // Public social quick push needs no audience and opens the social composer.
  await page.getByRole("button", { name: "New campaign" }).click();
  await dialog.getByRole("button", { name: /Quick push/ }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByLabel("Campaign name").fill("Public social quick push");
  await dialog.getByRole("button", { name: /Announcement/ }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.locator("label", { hasText: "Social post" }).click();
  await expect(dialog).toContainText("Audience & contact lists will be skipped");
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByRole("button", { name: "Create campaign" }).click();

  await expect(page).toHaveURL(/stage=Content/);
  await expect(page.locator(".lab-content-nav")).not.toContainText("Audience");
  const composer = page.getByRole("region", { name: "Content composer" });
  await expect(composer).toBeVisible();
  await page
    .getByLabel("Caption", { exact: true })
    .fill("Public social post with no contacts configured.");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.locator(".cs-alert-success")).toContainText("Draft saved");
  const state = await readLab(page);
  const campaign = state.campaigns.find(
    (entry: { name: string }) => entry.name === "Public social quick push",
  );
  expect(campaign.channels).toEqual(["social"]);
  const post = state.deliverables.find(
    (item: { campaignId: string }) => item.campaignId === campaign.id,
  );
  expect(post.body).toContain("Public social post with no contacts configured.");
  expect(external).toEqual([]);
});

test("Name-only briefs resume at the incomplete step; empty campaigns offer Add existing and Create new once", async ({
  page,
}) => {
  const external = watchExternal(page);
  await reset(page);
  await page.getByRole("button", { name: "New campaign" }).click();
  let dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /Planned launch/ }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByLabel("Campaign name").fill("Empty planned launch");
  await dialog.getByRole("button", { name: "Save draft" }).click();

  await expect(page).toHaveURL(/resume=1/);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Pick where this will run");
  // Resume completes the same campaign ID and collects optional audience.
  await dialog.locator("label", { hasText: "Social post" }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await expect(dialog).toContainText("Launch window & phases");
  await dialog.getByLabel("Intended audience").fill("Local regulars");
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByRole("button", { name: "Finish setup" }).click();
  await expect(page.locator(".lab-content h1")).toHaveText("Empty planned launch");

  let state = await readLab(page);
  const campaigns = state.campaigns.filter(
    (entry: { name: string }) => entry.name === "Empty planned launch",
  );
  expect(campaigns).toHaveLength(1);
  const campaign = campaigns[0];
  expect(campaign.setupComplete).toBe(true);
  expect(campaign.brief.intendedAudience).toBe("Local regulars");
  expect(
    state.deliverables.filter((item: { campaignId: string }) => item.campaignId === campaign.id),
  ).toHaveLength(0);

  // Empty Content stage offers each action once and hides empty Review/Launch.
  await stage(page, "Content");
  await expect(page.locator(".cs-empty")).toContainText("No linked content yet");
  await expect(page.getByRole("button", { name: "Add existing", exact: true })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Create new", exact: true })).toHaveCount(1);
  await expect(page.locator(".lab-content-nav")).not.toContainText("Review");
  await expect(page.locator(".lab-content-nav")).not.toContainText("Launch");
  await page.goto(page.url().replace(/stage=Content/, "stage=Review"));
  await expect(page.locator(".lab-content")).toContainText(
    "No reviewable or launch-ready content yet",
  );
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  await page.goto(page.url().replace(/stage=Review/, "stage=Launch"));
  await expect(page.locator(".lab-content")).toContainText(
    "No reviewable or launch-ready content yet",
  );
  await expect(page.getByRole("button", { name: /Launch now/ })).toHaveCount(0);

  // Add existing links the standalone draft with the same ID.
  await page.goto(page.url().replace(/stage=Launch/, "stage=Content"));
  await page.getByRole("button", { name: "Add existing", exact: true }).click();
  dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Add existing content");
  await dialog.getByLabel("Search standalone content").fill("Behind the blend");
  await dialog.getByRole("button", { name: /Behind the blend/ }).click();
  await expect(dialog).toContainText("Keeps one ID, edit history, notes and existing schedule");
  await dialog.getByRole("button", { name: "Link to campaign", exact: true }).click();
  await expect(page.getByRole("button", { name: "Add existing", exact: true })).toHaveCount(1);
  state = await readLab(page);
  const linked = state.deliverables.find((item: { id: string }) => item.id === "cnt_3");
  expect(linked.campaignId).toBe(campaign.id);
  expect(linked.id).toBe("cnt_3");
  expect(linked.version).toBe(1);
  expect(linked.scheduledDate).toBeTruthy();
  expect(external).toEqual([]);
});

test("Linking from either side preserves identity, previews copy/unlink and blocks moves", async ({
  page,
}) => {
  const external = watchExternal(page);
  // Seed a fresh fixture and clear persisted campaign views.
  await reset(page, "/growth/content");
  await page.evaluate(() => {
    localStorage.removeItem("kasitek-lab:campaign-views:kasitek-lab:marketing:growth:labs");
  });
  await page.getByRole("link", { name: "Content", exact: true }).first().click().catch(() => {});

  // Link an existing draft from the editor.
  await page.goto("/growth/content?query=The%20Thursday%20Pour");
  const row = page.locator(".editorial-row", { hasText: "The Thursday Pour" }).first();
  await row.getByRole("button", { name: "Edit" }).click();
  const before = await readLab(page);
  const original = before.deliverables.find((item: { id: string }) => item.id === "cnt_2");
  expect(original.comments.length).toBeGreaterThan(0);

  const campaignSelect = page.locator('.editorial-columns select[aria-label="Campaign"]');
  await campaignSelect.selectOption({ label: "Always-On Meta & Google Lead Gen" });
  let dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Keeps the same ID, edit history, comments and existing schedule");
  await dialog.getByRole("button", { name: "Link to campaign", exact: true }).click();
  await expect(campaignSelect).toHaveValue("camp_alwayson_leads");
  await expect
    .poll(async () => {
      const snapshot = await readLab(page);
      return snapshot.deliverables.find((item: { id: string }) => item.id === "cnt_2")
        ?.campaignId;
    })
    .toBe("camp_alwayson_leads");

  let state = await readLab(page);
  let saved = state.deliverables.find((item: { id: string }) => item.id === "cnt_2");
  expect(saved.campaignId).toBe("camp_alwayson_leads");
  expect(saved.id).toBe(original.id);
  expect(saved.version).toBe(original.version);
  expect(saved.scheduledDate).toBe(original.scheduledDate);
  expect(saved.comments).toEqual(original.comments);

  // Moving to another campaign is blocked; copying makes a fresh draft.
  await campaignSelect.selectOption({ label: "VIP Monthly Loyalty & Refill Club" });
  dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("One campaign per creative");
  await expect(dialog).toContainText("fresh ID");
  await dialog.getByRole("button", { name: "Copy to campaign", exact: true }).click();
  await expect
    .poll(async () => {
      const snapshot = await readLab(page);
      return snapshot.deliverables.some(
        (item: { campaignId: string; id: string }) =>
          item.campaignId === "camp_vip_refill" && item.id !== "cnt_2",
      );
    })
    .toBe(true);
  state = await readLab(page);
  saved = state.deliverables.find((item: { id: string }) => item.id === "cnt_2");
  expect(saved.campaignId).toBe("camp_alwayson_leads");
  const copy = state.deliverables.find(
    (item: { campaignId: string; id: string }) =>
      item.campaignId === "camp_vip_refill" && item.id !== "cnt_2",
  );
  expect(copy).toBeTruthy();
  expect(copy.id).not.toBe("cnt_2");
  expect(copy.title).toContain("Copy");
  expect(copy.status).toBe("draft");
  expect(copy.version).toBe(1);
  expect(copy.comments).toEqual([]);
  expect(copy.scheduledDate).toBe("");
  expect(copy.editorial?.decisions ?? []).toEqual([]);
  expect(
    state.delivery.attempts.filter((attempt: { deliverableId: string }) => attempt.deliverableId === copy.id),
  ).toHaveLength(0);

  // Unlinking keeps the same creative and returns it to standalone.
  await campaignSelect.selectOption({ label: "Standalone" });
  dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Unlink from Always-On Meta & Google Lead Gen");
  await expect(dialog).toContainText("never deletes the creative");
  await dialog.getByRole("button", { name: "Unlink", exact: true }).click();
  await expect(campaignSelect).toHaveValue("");
  await expect
    .poll(async () => {
      const snapshot = await readLab(page);
      return snapshot.deliverables.find((item: { id: string }) => item.id === "cnt_2")
        ?.campaignId;
    })
    .toBeNull();
  state = await readLab(page);
  saved = state.deliverables.find((item: { id: string }) => item.id === "cnt_2");
  expect(saved.campaignId).toBeNull();
  expect(saved.id).toBe(original.id);
  expect(saved.comments).toEqual(original.comments);
  expect(saved.scheduledDate).toBe(original.scheduledDate);
  expect(external).toEqual([]);
});

test("Cross-client linking only lists work from the current client scope", async ({ page }) => {
  const external = watchExternal(page);
  await reset(page, "/growth/content");
  await page.getByRole("button", { name: "New content" }).click();
  await page.getByRole("button", { name: "Browse media" }).click();
  const mediaDialog = page.getByRole("dialog", { name: "Media library" });
  await mediaDialog.getByRole("button", { name: /^Select Iced Pour-Over Morning Ritual/ }).click();
  await mediaDialog.getByRole("button", { name: "Done" }).click();
  await page.getByLabel("Internal title").fill("Growth-only secret draft");
  await page.getByLabel("Caption", { exact: true }).fill("Only the Growth workspace owns this draft.");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.locator(".cs-alert-success")).toContainText("Draft saved");

  await page.goto("/agency/clients/harbor/campaigns/camp_alwayson_leads?stage=Content");
  await page.getByRole("button", { name: "Add existing", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Search standalone content").fill("Growth-only secret draft");
  await expect(dialog).toContainText("No matching standalone drafts.");
  await expect(dialog).not.toContainText("Growth-only secret draft");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(external).toEqual([]);
});

test("Removing the last direct channel clears its reviewed audience", async ({ page }) => {
  const external = watchExternal(page);
  await reset(page);
  await page.getByRole("button", { name: "New campaign" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /Quick push/ }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByLabel("Campaign name").fill("Channel removal check");
  await dialog.getByRole("button", { name: /Announcement/ }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.locator("label", { hasText: "WhatsApp broadcast" }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByRole("button", { name: "Create campaign" }).click();
  await expect(page).toHaveURL(/stage=Audience/);
  await page.getByRole("button", { name: "Confirm audience" }).click();
  let state = await readLab(page);
  const campaign = state.campaigns.find(
    (entry: { name: string }) => entry.name === "Channel removal check",
  );
  expect(state.delivery.audiences[campaign.id].review.whatsapp.length).toBeGreaterThan(0);

  await page.goto(`/growth/campaigns/${campaign.id}?stage=Plan`);
  await page.getByRole("button", { name: "Edit brief" }).click();
  const edit = page.getByRole("dialog");
  await edit.getByRole("button", { name: /Channels/ }).click();
  await edit.locator("label", { hasText: "WhatsApp broadcast" }).click();
  await edit.locator("label", { hasText: "Social post" }).click();
  await edit.getByRole("button", { name: "Continue" }).click();
  await edit.getByRole("button", { name: "Continue" }).click();
  await edit.getByRole("button", { name: "Save brief" }).click();
  state = await readLab(page);
  expect(state.campaigns.find((entry: { id: string }) => entry.id === campaign.id).channels).toEqual([
    "social",
  ]);
  expect(state.delivery.audiences[campaign.id]).toBeUndefined();
  expect(external).toEqual([]);
});

test("Planned launch coordinates phases and identifies missing assets and approvals beside them", async ({
  page,
}) => {
  const external = watchExternal(page);
  await reset(page);
  await page.getByRole("button", { name: "New campaign" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /Planned launch/ }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByLabel("Campaign name").fill("Phased menu launch");
  await dialog.getByRole("button", { name: /Promotion/ }).click();
  await dialog.getByLabel("Goal").fill("Launch the new seasonal menu");
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.locator("label", { hasText: "Social post" }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByLabel("Intended audience").fill("Regulars and local offices");
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByRole("button", { name: "Create campaign" }).click();
  await expect(page.locator(".lab-content h1")).toHaveText("Phased menu launch");

  let state = await readLab(page);
  const campaign = state.campaigns.find((c: { name: string }) => c.name === "Phased menu launch");
  expect(campaign.phases.length).toBeGreaterThan(2);

  // Create a social draft inside the campaign, incomplete media and approval.
  await stage(page, "Content");
  await page.getByRole("button", { name: "Create new", exact: true }).click();
  await page.getByRole("button", { name: /Social post/ }).click();
  await page.getByLabel("Internal title").fill("Menu launch hero");
  await page.getByLabel("Caption", { exact: true }).fill("Seasonal plates and a fresh roast, ready this week.");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.locator(".cs-alert-success")).toContainText("Draft saved");

  await stage(page, "Plan");
  const phase = page.locator("section.lab-section > div", { hasText: "Preparation" }).first();
  await expect(phase).toContainText("Missing assets (1)");
  await expect(phase).toContainText("Missing approvals (1)");
  await phase.getByRole("link", { name: /Menu launch hero/ }).first().click();
  await expect(page.getByRole("region", { name: "Content composer" })).toBeVisible();
  await expect(page.getByLabel("Internal title")).toHaveValue("Menu launch hero");

  await page.goto(
    `/growth/campaigns/${campaign.id}?stage=Launch`,
  );
  await expect(page.locator(".lab-content")).toContainText("Launch readiness");
  await expect(page.getByRole("button", { name: "Launch now" }).first()).toBeDisabled();
  expect(external).toEqual([]);
});

test("Ongoing programme updates rolling target, previews cadence and missed occurrences without replay", async ({
  page,
}) => {
  const external = watchExternal(page);
  await reset(page, "/growth/campaigns/camp_alwayson_leads");
  const target = page.getByLabel("Rolling target");
  await target.fill("150");
  await target.press("Enter");
  let state = await readLab(page);
  expect(
    state.campaigns.find((c: { id: string }) => c.id === "camp_alwayson_leads").plan.target,
  ).toBe(150);

  const initialDecisions =
    state.campaigns.find((c: { id: string }) => c.id === "camp_alwayson_leads").reviewDecisions
      ?.length ?? 0;
  await page.getByRole("button", { name: /Log review/ }).click();
  await page.getByRole("button", { name: /Log review/ }).click();
  state = await readLab(page);
  let campaign = state.campaigns.find((c: { id: string }) => c.id === "camp_alwayson_leads");
  expect(campaign.reviewDecisions.length).toBe(initialDecisions + 2);

  await page.getByLabel("Review cadence").selectOption("monthly");
  const cadenceDialog = page.getByRole("dialog");
  await expect(cadenceDialog).toContainText("Change review cadence?");
  await expect(cadenceDialog).toContainText("prior review decision");
  await expect(cadenceDialog).toContainText("Only future reviews follow the new cadence");
  await cadenceDialog.getByRole("button", { name: "Change cadence" }).click();
  state = await readLab(page);
  campaign = state.campaigns.find((c: { id: string }) => c.id === "camp_alwayson_leads");
  expect(campaign.reviewCadence).toBe("monthly");
  expect(campaign.reviewDecisions.length).toBe(initialDecisions + 2);

  // Create a schedule, pause across its next occurrence, then resume explicitly.
  await stage(page, "Plan");
  await page.getByRole("button", { name: "New schedule" }).click();
  let scheduleDialog = page.getByRole("dialog");
  await scheduleDialog.getByLabel("Title").fill("Weekly programme pacing check");
  await scheduleDialog.getByLabel("Every (days)").fill("7");
  const timezone = await scheduleDialog.locator("select").first().inputValue();
  const next = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 16);
  const nextInput = scheduleDialog.getByLabel(/Next run/);
  await nextInput.fill(next);
  await scheduleDialog.getByRole("button", { name: "Save schedule" }).click();
  state = await readLab(page);
  const schedule = state.schedules.find(
    (s: { campaignId: string; title: string }) =>
      s.campaignId === "camp_alwayson_leads" && s.title === "Weekly programme pacing check",
  );
  expect(schedule).toBeTruthy();
  expect(schedule.timezone).toBeTruthy();

  const attemptsBefore = state.delivery.attempts.filter(
    (a: { campaignId: string }) => a.campaignId === "camp_alwayson_leads",
  ).length;
  await page.goto("/growth/campaigns/camp_alwayson_leads");
  await page.getByRole("button", { name: "Pause campaign" }).click();
  const pauseDialog = page.getByRole("dialog");
  await expect(pauseDialog).toContainText("Pause campaign?");
  await pauseDialog.getByRole("button", { name: "Pause and hold work" }).click();
  await expect(page.locator(".lab-content")).toContainText("Paused");
  await page.getByRole("button", { name: "Simulation · owner" }).click();
  await page.getByRole("button", { name: "+1 week" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Resume campaign" }).click();
  const resumeDialog = page.getByRole("dialog");
  await expect(resumeDialog).toContainText("Resume campaign & review missed work");
  await expect(resumeDialog).toContainText("Missed recurring occurrences (1)");
  await expect(resumeDialog).toContainText("Weekly programme pacing check");
  await resumeDialog.getByRole("button", { name: "Confirm & resume" }).click();
  await expect(page.locator(".lab-content")).toContainText("Active");

  state = await readLab(page);
  campaign = state.campaigns.find((c: { id: string }) => c.id === "camp_alwayson_leads");
  expect(campaign.status).toBe("ongoing");
  const resumed = state.schedules.find(
    (s: { campaignId: string; title: string }) =>
      s.campaignId === "camp_alwayson_leads" && s.title === "Weekly programme pacing check",
  );
  expect(resumed.history.some((h: { note: string }) => /Missed occurrence skipped/.test(h.note))).toBe(true);
  expect(resumed.nextAt).toBeGreaterThan(state.now);
  expect(
    state.delivery.attempts.filter(
      (a: { campaignId: string }) => a.campaignId === "camp_alwayson_leads",
    ).length,
  ).toBe(attemptsBefore);
  expect(external).toEqual([]);
});
