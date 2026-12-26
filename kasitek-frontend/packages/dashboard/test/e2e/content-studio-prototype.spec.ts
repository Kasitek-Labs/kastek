import { test, expect, type Locator, type Page } from "@playwright/test";
import { mockStandaloneAuth, signInSeeded } from "./helpers";
import { expectSelectedOption, selectVisibleOption } from "./select-controls";

const LAB = "http://127.0.0.1:3024";
const NORMAL_DEMO = "http://127.0.0.1:3021";
const GROWTH = "http://127.0.0.1:3022";
const AGENCY = "http://127.0.0.1:3023";

test.use({ baseURL: LAB });

test.beforeEach(async ({ page }) => {
  await signInSeeded(page);
});

const CONTENT_STORAGE = "kasitek-lab:marketing:growth:labs";

async function openSimulation(page: Page) {
  await page.getByRole("button", { name: /Simulation ·/ }).click();
  const sheet = page.getByRole("dialog", { name: "Simulation" });
  await expect(sheet).toBeVisible();
  return sheet;
}

async function closeSimulation(page: Page) {
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Simulation" })).toHaveCount(0);
}

async function setActor(page: Page, role: string) {
  const sheet = await openSimulation(page);
  await selectVisibleOption(sheet.getByLabel("Act as"), role);
  await closeSimulation(page);
}

async function advanceClock(page: Page, label: string, times = 1) {
  const sheet = await openSimulation(page);
  for (let index = 0; index < times; index += 1) {
    await sheet.getByRole("button", { name: label, exact: true }).click();
  }
  await closeSimulation(page);
}

const FIXTURE_PRESETS: Record<string, string> = {
  "ripple-coffee": "content-coffee",
  "ripple-empty": "content-empty",
  "vessel-harbor": "content-harbor",
  "vessel-atelier": "content-atelier",
};

const PRESET_LABELS: Record<string, string> = {
  baseline: "Coffee & retail baseline",
  salon: "Salon appointments",
  retailer: "Retailer launch",
  services: "Services lead programme",
  empty: "Empty workspace",
  "content-coffee": "Content Studio · Fieldwork Coffee",
  "content-empty": "Content Studio · Empty workspace",
  "content-harbor": "Content Studio · Harbor & Co",
  "content-atelier": "Content Studio · Harbor Atelier",
};

async function choosePreset(sheet: Locator, preset: string) {
  await selectVisibleOption(
    sheet.getByLabel("Preset"),
    PRESET_LABELS[preset] ?? preset,
  );
}

async function freshFixture(
  page: Page,
  fixture = "ripple-coffee",
  role = "owner",
  extra = "",
) {
  const preset = FIXTURE_PRESETS[fixture] ?? fixture;
  await page.goto(`${LAB}/growth/content${extra}`);
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("kasitek-lab:marketing")) localStorage.removeItem(key);
    }
  });
  await page.reload();
  const sheet = await openSimulation(page);
  const actor = sheet.getByLabel("Act as");
  await selectVisibleOption(actor, "owner");
  await expectSelectedOption(actor, "owner");
  await choosePreset(sheet, preset);
  await sheet.getByRole("button", { name: "Load preset" }).click();
  await expect(page.getByText("Preset loaded.").first()).toBeVisible();
  if (role !== "owner") await selectVisibleOption(sheet.getByLabel("Act as"), role);
  await closeSimulation(page);
  await expect(page.locator(".cs-page")).toBeVisible();
  await expect(page.locator(".cs-loading")).toHaveCount(0);
  await expect(page.locator(".cs-view-head")).toBeVisible();
}

async function openComposerItem(page: Page, title: string) {
  await page.getByRole("button", { name: `Open ${title}` }).first().click();
  await expect(page.getByRole("region", { name: "Content composer" })).toBeVisible();
}

function targetCard(page: Page, handle: string) {
  return page.locator(`.cs-target-card[data-account="${handle}"]`);
}

async function openCustomise(page: Page, handle: string) {
  const card = targetCard(page, handle);
  const isDetails = await card.evaluate((element) => element.tagName.toLowerCase() === "details");
  if (isDetails && !(await card.evaluate((element) => (element as HTMLDetailsElement).open))) {
    await card.locator("summary").click();
  }
  if (isDetails) await expect(card.locator(".cs-customise-body")).toBeVisible();
  return card;
}

async function openMediaPicker(page: Page) {
  await page.getByRole("button", { name: "Browse media" }).click();
  const dialog = page.getByRole("dialog", { name: "Media library" });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function closeMediaPicker(page: Page) {
  const dialog = page.getByRole("dialog", { name: "Media library" });
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toHaveCount(0);
}

test.describe("route boundary and fixtures", () => {
  test("legacy prototype route is retired across Demo Lab, Demo, Growth and Agency", async ({
    page,
  }) => {
    // Historical evidence: /lab/content-studio used to render ContentStudioPrototypePage in
    // the Demo Lab build only. It is now retired; shared Content Studio lives on /growth/content.
    await page.goto(`${LAB}/lab/content-studio?fixture=ripple-coffee`);
    await expect(page).not.toHaveURL(/\/lab\/content-studio/);
    await expect(page.locator(".cs-page")).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText("Demo Lab prototype");

    await page.goto(`${NORMAL_DEMO}/lab/content-studio`);
    await expect(page.locator(".cs-page")).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText("Demo Lab prototype");

    await mockStandaloneAuth(page, { growth: "signed-in", agency: "signed-in" });
    await page.goto(`${GROWTH}/lab/content-studio`);
    await expect(page.locator(".cs-page")).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`${GROWTH}/growth`));

    await page.goto(`${AGENCY}/lab/content-studio`);
    await expect(page.locator(".cs-page")).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`${AGENCY}/agency`));
  });

  test("coffee, empty and Vessel fixtures carry distinct accounts, media and reviewers", async ({
    page,
  }) => {
    await freshFixture(page, "ripple-coffee");
    await expect(page.locator(".cs-view-head h2")).toHaveText("Fieldwork Coffee");
    await expect(page.locator(".cs-time")).toContainText("Sat, 19 Dec 2026");
    await page.getByRole("button", { name: "New content" }).click();
    const accounts = page.locator(".cs-account-grid");
    await expect(accounts).toContainText("@fieldwork.coffee");
    await expect(accounts).toContainText("@fieldwork.roastery");
    await expect(accounts).toContainText("Facebook Page");
    await expect(accounts).toContainText("@fieldwork.archive");
    await expect(accounts).toContainText("Expired");

    await freshFixture(page, "ripple-empty");
    await expect(page.getByRole("heading", { name: "No content yet" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Create content" })).toBeVisible();

    await freshFixture(page, "vessel-harbor", "client");
    await expect(page.locator(".cs-view-head h2")).toHaveText("Harbor & Co");
    await page.getByRole("tab", { name: /Reviews/ }).click();
    await expect(page.locator(".cs-view")).toContainText("Client review · Aisha Patel");

    await freshFixture(page, "vessel-atelier", "owner");
    await expect(page.locator(".cs-view-head h2")).toHaveText("Harbor Atelier");
    await expect(page.locator(".cs-view")).toContainText("Europe/London");
    await page.getByRole("tab", { name: /Reviews/ }).click();
    await expect(page.locator(".cs-view")).toContainText("Naledi Mokoena");
  });

  test("reset is scoped to the current fixture and corrupt data is reported as unavailable", async ({
    page,
  }) => {
    await freshFixture(page, "ripple-coffee");
    await page.getByRole("button", { name: "New content" }).click();
    await page.getByLabel("Caption", { exact: true }).fill("Unsaved-ish change");
    await expect(page.locator(".cs-save-state")).toContainText("Saved");
    await page.getByRole("button", { name: "← Back" }).click();
    await expect(page.locator(".cs-view-head")).toBeVisible();

    // Prototype storage remains isolated from the shared workspace storage.
    await page.evaluate(() => {
      localStorage.setItem("kasitek-lab:content-studio:v1:ripple-coffee", '{"keep":true}');
    });

    // Switch fixture and reset only the shared workspace data.
    const sheet = await openSimulation(page);
    await choosePreset(sheet, "content-harbor");
    await sheet.getByRole("button", { name: "Load preset" }).click();
    await expect(page.getByText("Preset loaded.").first()).toBeVisible();
    await closeSimulation(page);
    await expect(page.locator(".cs-view-head h2")).toHaveText("Harbor & Co");
    const resetSheet = await openSimulation(page);
    await resetSheet.getByRole("button", { name: "Reset marketing data" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("Reset marketing data?");
    await dialog.getByRole("button", { name: "Reset" }).click();
    await closeSimulation(page);

    const prototypeStored = await page.evaluate(() =>
      localStorage.getItem("kasitek-lab:marketing:growth:labs"),
    );
    expect(prototypeStored).toContain("keep");

    // Corrupt shared storage; it must show unavailable, not an empty account.
    await page.evaluate(() => {
      localStorage.setItem("kasitek-lab:marketing:growth:labs", "{broken");
    });
    await page.reload();
    await expect(page.getByRole("heading", { name: "Workspace data unavailable" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "No content yet" })).toHaveCount(0);
  });
});

test.describe("studio home and states", () => {
  test("home leads with recent drafts, attention, upcoming work and restores filters on return", async ({
    page,
  }) => {
    await freshFixture(page, "ripple-coffee");
    await expect(page.getByRole("region", { name: "Needs attention" })).toContainText("Awaiting review");
    await expect(page.getByRole("region", { name: "Recent drafts" })).toContainText("Cold brew launch");
    await expect(page.getByRole("region", { name: "Recent drafts" })).toContainText("Owner · Maya");
    await expect(page.getByRole("region", { name: "Upcoming work" })).toContainText("Sunday pour-over");

    await page.getByLabel("Search content").fill("festive");
    await expect(page.getByRole("region", { name: "Filtered content" })).toContainText("Festive gift tin");
    await expect(page.getByRole("region", { name: "Filtered content" })).not.toContainText("Cold brew launch");

    await page.getByRole("button", { name: "Open Festive gift tin" }).click();
    await expect(page.getByRole("region", { name: "Content composer" })).toBeVisible();
    await page.getByRole("button", { name: "← Back" }).click();
    await expect(page.getByLabel("Search content")).toHaveValue("festive");
    await expect(page.locator(".cs-card.is-selected")).toContainText("Festive gift tin");

    await page.getByLabel("Search content").fill("zzzz-no-match");
    await expect(page.getByRole("heading", { name: "No matching content" })).toBeVisible();
    await page.locator(".cs-empty").getByRole("button", { name: "Clear filters" }).click();
    await expect(page.getByRole("region", { name: "Recent drafts" })).toBeVisible();

    await page.getByRole("tab", { name: "Calendar" }).click();
    await expect(page.locator(".cs-calendar")).toBeVisible();
    await page.getByRole("tab", { name: "Series" }).click();
    await expect(page.getByRole("heading", { name: "Monday Menu" })).toBeVisible();
    await page.getByRole("tab", { name: "Publishing" }).click();
    await expect(page.locator(".cs-view")).toContainText("Simulated delivery queue");
    await page.getByRole("tab", { name: "Library" }).click();
    await expect(page.getByRole("heading", { name: "Library" })).toBeVisible();
    await page.getByRole("tab", { name: "All content" }).click();

    await page.setViewportSize({ width: 1280, height: 600 });
    await page.getByRole("button", { name: "Open Roastery note · Ethiopia" }).click();
    await expect(page.getByRole("region", { name: "Content composer" })).toBeVisible();
    await page.getByRole("button", { name: "← Back" }).click();
    await expect.poll(() => page.evaluate(() => document.querySelector(".lab-content")?.scrollTop ?? 0)).toBeGreaterThan(0);

    await setActor(page, "client");
    await page.getByRole("tab", { name: "Library" }).click();
    await expect(page.getByRole("heading", { name: "Access denied" })).toBeVisible();
  });
});

test.describe("composer accounts, overrides, previews and scheduling", () => {
  test("starts with no implicit targets, supports two Instagram accounts and removes one everywhere", async ({
    page,
  }) => {
    await freshFixture(page, "ripple-coffee");
    await page.getByRole("button", { name: "New content" }).click();
    const composer = page.getByRole("region", { name: "Content composer" });
    await expect(composer).toBeVisible();
    const editorBox = await page.locator(".cs-composer-editor").boundingBox();
    const previewBox = await page.locator(".cs-composer-preview").boundingBox();
    expect(editorBox).not.toBeNull();
    expect(previewBox).not.toBeNull();
    expect(previewBox!.x).toBeGreaterThanOrEqual(editorBox!.x + editorBox!.width);

    const igCoffee = page.getByRole("checkbox", { name: "Instagram @fieldwork.coffee" });
    const igRoastery = page.getByRole("checkbox", { name: "Instagram @fieldwork.roastery" });
    const fbPage = page.getByRole("checkbox", { name: "Facebook Page Fieldwork Coffee Page" });
    await expect(igCoffee).not.toBeChecked();
    await expect(igRoastery).not.toBeChecked();
    await expect(fbPage).not.toBeChecked();
    await expect(page.locator(".cs-preview-empty")).toContainText("Select an account to preview its post.");

    await igCoffee.check();
    await igRoastery.check();
    await expect(page.locator(".cs-preview-tab")).toHaveCount(2);
    await expect(page.locator(".cs-summary-row")).toHaveCount(0);
    await expect(page.locator(".cs-target-card")).toHaveCount(2);

    const roasteryCard = await openCustomise(page, "@fieldwork.roastery");
    await roasteryCard.getByRole("button", { name: /Remove @fieldwork.roastery/ }).click();
    await expect(page.locator(".cs-preview-tab")).toHaveCount(1);
    await expect(page.locator(".cs-summary-row")).toHaveCount(0);
    await expect(page.locator(".cs-preview-panel")).not.toContainText("@fieldwork.roastery");
  });

  test("simplified composer keeps accounts compact, media first, optional link and collapsed customise", async ({
    page,
  }) => {
    await freshFixture(page, "ripple-coffee");
    await page.getByRole("button", { name: "New content" }).click();
    const composer = page.getByRole("region", { name: "Content composer" });

    // No technical identifiers, redundant counts or premature empty warnings.
    await expect(composer).not.toContainText("conn_");
    await expect(composer).not.toContainText("ig_1784");
    await expect(composer).not.toContainText("fb_1024");
    await expect(composer).not.toContainText("No accounts selected");
    await expect(composer).not.toContainText("Select at least one account");
    await expect(composer).not.toContainText("Add a caption.");
    await expect(composer).not.toContainText("Attach media");
    await expect(composer).not.toContainText("Blocked");
    await expect(composer.getByRole("alert")).toHaveCount(0);

    // Media comes before caption and the library only opens in a dialog.
    const mediaHeading = composer.getByRole("heading", { name: "Media", exact: true });
    const caption = composer.getByLabel("Caption", { exact: true });
    await expect(mediaHeading).toBeVisible();
    await expect(caption).toBeVisible();
    expect((await mediaHeading.boundingBox())!.y).toBeLessThan((await caption.boundingBox())!.y);
    await expect(composer.locator(".cs-quick-media")).toContainText("No media selected");
    await expect(composer.locator(".cs-media-library")).toHaveCount(0);
    const picker = await openMediaPicker(page);
    await picker.getByRole("button", { name: "Select Morning ritual · pour-over" }).click();
    await closeMediaPicker(page);
    await expect(composer.locator(".cs-media-library")).toHaveCount(0);
    await expect(composer.locator(".cs-quick-media")).toContainText("Cover");
    await expect(composer.getByRole("button", { name: "Browse media" })).toBeFocused();
    await openMediaPicker(page);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Media library" })).toHaveCount(0);
    await expect(composer.getByRole("button", { name: "Browse media" })).toBeFocused();

    // Link is optional until requested.
    await expect(composer.getByLabel("Link", { exact: true })).toHaveCount(0);
    await composer.getByRole("button", { name: "Add link" }).click();
    await expect(composer.getByLabel("Link", { exact: true })).toBeVisible();

    // Campaign & series stays collapsed; title and schedule are directly accessible.
    expect(
      await composer
        .locator("details.cs-campaign-series")
        .evaluate((element) => (element as HTMLDetailsElement).open),
    ).toBe(false);
    await expect(composer.locator("details.cs-organisation")).toHaveCount(0);
    await expect(composer.getByLabel("Internal title")).toBeVisible();
    await expect(composer.getByLabel("Target date")).toBeVisible();
    await composer.getByLabel("Target date").fill("2026-12-22");
    await composer.getByLabel(/^Time · /).fill("10:30");
    await expect(composer.locator(".cs-context-row")).toContainText("Date · Tue, 22 Dec 2026 10:30");
    await composer.getByRole("button", { name: "Remove schedule" }).click();
    await expect(composer.getByLabel("Target date")).toHaveValue("");
    await expect(composer.getByLabel(/^Time · /)).toHaveValue("");
    await expect(composer.locator(".cs-context-row")).toHaveCount(0);
    await expect(composer.getByRole("button", { name: "Remove schedule" })).toHaveCount(0);
    await expect(composer.locator(".cs-schedule-summary")).toHaveCount(0);
    await expect(composer).not.toContainText("Scheduling blocked");
    await expect(composer).not.toContainText("Add an internal title.");

    // Single account uses one editor with usable format controls and no customise panel.
    await composer.getByRole("checkbox", { name: "Instagram @fieldwork.coffee" }).check();
    await expect(composer.getByLabel("Caption", { exact: true })).toHaveCount(1);
    await expect(composer.locator(".cs-customise")).toHaveCount(0);
    await expect(composer.getByLabel("Format for @fieldwork.coffee")).toBeVisible();
    await selectVisibleOption(composer.getByLabel("Format for @fieldwork.coffee"), "Story");
    await expectSelectedOption(composer.getByLabel("Format for @fieldwork.coffee"), "Story");
    await expect(composer.getByRole("button", { name: /Tailor per platform/ })).toHaveCount(0);

    // Multiple accounts expose collapsed Customise for each account.
    await composer.getByRole("checkbox", { name: "Facebook Page Fieldwork Coffee Page" }).check();
    const customise = composer.locator(".cs-customise");
    await expect(customise).toHaveCount(2);
    expect(
      await customise.evaluateAll((nodes) =>
        nodes.every((node) => !(node as HTMLDetailsElement).open),
      ),
    ).toBe(true);
    const igCustomise = customise.filter({ hasText: "@fieldwork.coffee" });
    await igCustomise.locator("summary").click();
    await expectSelectedOption(igCustomise.getByLabel("Format for @fieldwork.coffee"), "Story");
    await selectVisibleOption(igCustomise.getByLabel("Format for @fieldwork.coffee"), "Feed");
    await expectSelectedOption(igCustomise.getByLabel("Format for @fieldwork.coffee"), "Feed");

    // Removing the other account leaves the customised copy and media editable.
    await igCustomise.getByLabel("Caption for @fieldwork.coffee").fill("Coffee only");
    await igCustomise.getByLabel("Change media for @fieldwork.coffee").click();
    await igCustomise.getByLabel("Add Iced pour-over close-up for @fieldwork.coffee").click();
    await composer.getByRole("checkbox", { name: "Facebook Page Fieldwork Coffee Page" }).uncheck();
    await expect(caption).toHaveValue("Coffee only");
    await expect(composer.locator(".cs-quick-thumb")).toHaveCount(2);
    await caption.fill("Updated coffee post");
    await expect(composer.locator(".cs-preview-caption")).toContainText("Updated coffee post");
  });

  test("inline AI caption assist and platform tailoring apply only explicitly", async ({
    page,
  }) => {
    await freshFixture(page, "ripple-coffee");
    await openComposerItem(page, "Cold brew launch");
    const composer = page.getByRole("region", { name: "Content composer" });
    const originalCaption = await composer.getByLabel("Caption", { exact: true }).inputValue();

    await composer.getByRole("button", { name: "AI assist", exact: false }).click();
    await expect(
      composer.getByRole("region", { name: "AI caption assistant" }),
    ).toBeVisible();
    await composer.getByLabel("Direction").fill("friendly cold brew launch");
    await composer.getByRole("button", { name: "Generate caption" }).click();
    const generated = await composer.getByLabel("Generated caption").inputValue();
    expect(generated.toLowerCase()).toContain("friendly cold brew launch");
    await composer.getByRole("button", { name: "Use caption" }).click();
    await expect(composer.getByLabel("Caption", { exact: true })).toHaveValue(generated);
    await page.getByText("Caption applied").waitFor();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(composer.getByLabel("Caption", { exact: true })).toHaveValue(originalCaption);

    await composer.getByRole("button", { name: /Tailor per platform/ }).click();
    await expect(composer.getByRole("region", { name: "Tailor captions" })).toBeVisible();
    await composer.getByRole("button", { name: "Generate tailored captions" }).click();
    await expect(
      composer.getByRole("checkbox", { name: /Apply tailored caption to @fieldwork\.coffee/ }),
    ).toBeChecked();
    await expect(
      composer.getByRole("checkbox", { name: /Apply tailored caption to Fieldwork Coffee Page/ }),
    ).toBeChecked();
    await composer.getByRole("button", { name: "Apply selected" }).click();
    const overrides = await page.evaluate(() => {
      const state = JSON.parse(
        localStorage.getItem("kasitek-lab:marketing:growth:labs")!,
      );
      const item = state.deliverables.find(
        (entry: { title: string }) => entry.title === "Cold brew launch",
      );
      return item.editorial.targets.map(
        (target: { overrides: { caption?: string } }) => target.overrides.caption,
      );
    });
    expect(overrides.filter(Boolean)).toHaveLength(2);

    // A per-account tailor action only changes that account.
    const igCustomise = await openCustomise(page, "@fieldwork.coffee");
    await igCustomise.getByRole("button", { name: "Tailor for Instagram" }).click();
    await expect(composer.getByRole("region", { name: "Tailor captions" })).toBeVisible();
    await composer.getByLabel("Direction").fill("short story version");
    await composer.getByRole("button", { name: "Generate tailored captions" }).click();
    await expect(composer.getByRole("region", { name: "Tailor captions" })).toContainText(
      "@fieldwork.coffee",
    );
    await composer.getByRole("button", { name: "Apply", exact: true }).click();
    const tailored = await page.evaluate(() => {
      const state = JSON.parse(
        localStorage.getItem("kasitek-lab:marketing:growth:labs")!,
      );
      const item = state.deliverables.find(
        (entry: { title: string }) => entry.title === "Cold brew launch",
      );
      return item.editorial.targets.map(
        (target: { accountId: string; overrides: { caption?: string } }) => [
          target.accountId,
          target.overrides.caption,
        ],
      );
    });
    const coffeeCaption = tailored.find(([id]: [string, string]) => id === "acct_ig_fieldwork")?.[1];
    expect(coffeeCaption?.toLowerCase()).toContain("short story version");
  });

  test("existing custom captions are protected when tailoring in bulk", async ({ page }) => {
    await freshFixture(page, "ripple-coffee");
    await openComposerItem(page, "Festive gift tin");
    const composer = page.getByRole("region", { name: "Content composer" });
    await composer.getByRole("button", { name: /Tailor per platform/ }).click();
    await composer.getByRole("button", { name: "Generate tailored captions" }).click();
    await expect(composer.getByRole("region", { name: "Tailor captions" })).toContainText(
      "Already customised",
    );
    const fbCheckbox = composer.getByRole("checkbox", {
      name: /Apply tailored caption to Fieldwork Coffee Page/,
    });
    await expect(fbCheckbox).not.toBeChecked();
    const before = await page.evaluate(() => {
      const state = JSON.parse(
        localStorage.getItem("kasitek-lab:marketing:growth:labs")!,
      );
      const item = state.deliverables.find(
        (entry: { title: string }) => entry.title === "Festive gift tin",
      );
      return item.editorial.targets.find(
        (target: { accountId: string }) => target.accountId === "acct_fb_fieldwork",
      ).overrides.caption;
    });
    expect(before).toBeTruthy();
    await fbCheckbox.check();
    await composer.getByRole("button", { name: "Apply selected" }).click();
    const after = await page.evaluate(() => {
      const state = JSON.parse(
        localStorage.getItem("kasitek-lab:marketing:growth:labs")!,
      );
      const item = state.deliverables.find(
        (entry: { title: string }) => entry.title === "Festive gift tin",
      );
      return item.editorial.targets.find(
        (target: { accountId: string }) => target.accountId === "acct_fb_fieldwork",
      ).overrides.caption;
    });
    expect(after).not.toBe(before);
  });

  test("caption assistant is hidden on read-only scheduled content", async ({ page }) => {
    await freshFixture(page, "ripple-coffee");
    await page.getByRole("button", { name: /Sunday pour-over/ }).first().click();
    await expect(page.getByRole("region", { name: "Content composer" })).toBeVisible();
    const composer = page.getByRole("region", { name: "Content composer" });
    await expect(composer.getByRole("button", { name: /AI assist/ })).toHaveCount(0);
    await expect(composer.getByRole("button", { name: /Tailor per platform/ })).toHaveCount(0);
    await expect(composer.getByRole("button", { name: /Tailor for/ })).toHaveCount(0);
  });

  test("caption assistant stays usable on a narrow composer", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await freshFixture(page, "ripple-coffee");
    await openComposerItem(page, "Cold brew launch");
    const composer = page.getByRole("region", { name: "Content composer" });
    await composer.getByRole("button", { name: "AI assist", exact: false }).click();
    await expect(
      composer.getByRole("region", { name: "AI caption assistant" }),
    ).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(2);
  });

  test("microphone denial leaves the typed direction usable", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: {
          getUserMedia: async () => {
            throw new DOMException("Permission denied", "NotAllowedError");
          },
        },
      });
    });
    await freshFixture(page, "ripple-coffee");
    await openComposerItem(page, "Cold brew launch");
    const composer = page.getByRole("region", { name: "Content composer" });
    await composer.getByRole("button", { name: "AI assist", exact: false }).click();
    await composer.getByRole("button", { name: "Record direction" }).click();
    await expect(composer.getByRole("alert")).toContainText("Microphone permission was denied");
    await composer.getByLabel("Direction").fill("friendly launch direction");
    await expect(composer.getByLabel("Direction")).toHaveValue("friendly launch direction");
  });

  test("shared copy, per-account overrides, reset one override, IG carousel and FB link card previews", async ({
    page,
  }) => {
    await freshFixture(page, "ripple-coffee");
    await openComposerItem(page, "Cold brew launch");

    // Add a second shared image so carousel order is visible.
    let mediaDialog = await openMediaPicker(page);
    await mediaDialog.getByLabel("Search media").fill("Morning ritual");
    await mediaDialog.getByRole("button", { name: "Select Morning ritual · pour-over" }).click();
    await mediaDialog.getByLabel("Search media").fill("");
    await closeMediaPicker(page);

    const igTarget = await openCustomise(page, "@fieldwork.coffee");
    const fbTarget = await openCustomise(page, "Fieldwork Coffee Page");

    // Instagram carousel: order and cover.
    await selectVisibleOption(igTarget.getByLabel("Format for @fieldwork.coffee"), "Carousel");
    await expect(page.locator('.cs-preview-card[data-account="@fieldwork.coffee"]')).toHaveAttribute("data-format", "Carousel");
    await expect(page.locator('.cs-preview-card[data-account="@fieldwork.coffee"] .cs-preview-slide')).toHaveCount(2);
    await expect(page.locator(".cs-carousel-order")).toContainText("1. Iced pour-over close-up");
    await expect(page.locator(".cs-carousel-order")).toContainText("2. Morning ritual · pour-over");
    mediaDialog = await openMediaPicker(page);
    await mediaDialog
      .locator(".cs-selected-row")
      .filter({ hasText: "Morning ritual · pour-over" })
      .getByRole("button", { name: "Make cover" })
      .click();
    await closeMediaPicker(page);
    await expect(page.locator(".cs-carousel-order")).toContainText("1. Morning ritual · pour-over");
    await expect(page.locator(".cs-carousel-order")).toContainText("2. Iced pour-over close-up");

    // Remove the second image and return Instagram to a single-image feed post.
    mediaDialog = await openMediaPicker(page);
    await mediaDialog
      .locator(".cs-selected-row")
      .filter({ hasText: "Morning ritual · pour-over" })
      .getByRole("button", { name: "Remove", exact: true })
      .click();
    await closeMediaPicker(page);
    await selectVisibleOption(igTarget.getByLabel("Format for @fieldwork.coffee"), "Feed");

    // Facebook link card with its own caption and link.
    await selectVisibleOption(fbTarget.getByLabel("Format for Fieldwork Coffee Page"), "Link card");
    await selectVisibleOption(fbTarget.getByLabel("Crop for Fieldwork Coffee Page"), "1.91:1");
    await fbTarget.getByLabel("Link for Fieldwork Coffee Page").fill("https://fieldwork.coffee/cold-brew");
    await fbTarget.getByLabel("Caption for Fieldwork Coffee Page").fill("Facebook-only cold brew caption.");
    await expect(fbTarget.getByRole("button", { name: "Reset caption" })).toBeVisible();
    await page.getByRole("tab", { name: /Fieldwork Coffee Page/ }).click();
    const fbPreview = page.locator('.cs-preview-card[data-account="Fieldwork Coffee Page"]');
    await expect(fbPreview).toHaveAttribute("data-format", "Link card");
    await expect(fbPreview).toHaveAttribute("data-crop", "1.91:1");
    await expect(fbPreview.locator(".cs-fb-card")).toBeVisible();
    await expect(fbPreview).toContainText("fieldwork.coffee");
    await expect(fbPreview).toContainText("Facebook-only cold brew caption.");
    await expect(fbPreview).toContainText("https://fieldwork.coffee/cold-brew");
    await expect(fbPreview).toContainText("1.91:1 crop");
    await expect(fbPreview).toContainText("Simulated preview");

    // Shared copy change applies only to the non-overridden account.
    await page.getByLabel("Caption", { exact: true }).fill("Shared cold brew update.");
    await page.getByRole("tab", { name: /@fieldwork.coffee/ }).click();
    const igPreview = page.locator('.cs-preview-card[data-account="@fieldwork.coffee"]');
    await expect(igPreview).toContainText("Shared cold brew update.");
    await page.getByRole("tab", { name: /Fieldwork Coffee Page/ }).click();
    await expect(fbPreview).toContainText("Facebook-only cold brew caption.");
    await expect(fbTarget.getByLabel("Caption for Fieldwork Coffee Page")).toHaveValue(
      "Facebook-only cold brew caption.",
    );

    // Unsupported crop for a Facebook link card is flagged, then reset to the default crop.
    await selectVisibleOption(fbTarget.getByLabel("Crop for Fieldwork Coffee Page"), "4:5");
    await expect(fbTarget.getByRole("button", { name: "Reset crop" })).toBeVisible();
    await expect(fbPreview).toContainText("Unsupported combination");
    await expect(fbPreview).toContainText("Use a 1.91:1 crop for a Facebook link card.");
    await fbTarget.getByRole("button", { name: "Reset crop" }).click();
    await expect(fbTarget.getByRole("button", { name: "Reset caption" })).toBeVisible();
    await expect(fbTarget.getByRole("button", { name: "Reset crop" })).toHaveCount(0);
    await expect(fbPreview).toHaveAttribute("data-crop", "1.91:1");
    await expect(fbPreview).not.toContainText("Unsupported combination");
    await expect(fbPreview).toContainText("Facebook-only cold brew caption.");

    // Unsupported Instagram story crop is flagged too.
    await page.getByRole("tab", { name: /@fieldwork.coffee/ }).click();
    await selectVisibleOption(igTarget.getByLabel("Format for @fieldwork.coffee"), "Story");
    await expect(igPreview).toHaveAttribute("data-crop", "9:16");
    await selectVisibleOption(igTarget.getByLabel("Crop for @fieldwork.coffee"), "4:5");
    await expect(igPreview).toContainText("Unsupported combination");
    await expect(igPreview).toContainText("Story and Reel require a 9:16 crop.");
  });

  test("expired account is visible on an existing draft, blocks scheduling, reconnects and keeps others eligible", async ({
    page,
  }) => {
    await freshFixture(page, "ripple-coffee");
    await openComposerItem(page, "Archive promo");
    const composer = page.getByRole("region", { name: "Content composer" });
    await expect(composer).toContainText("@fieldwork.archive");
    await expect(composer).toContainText("Expired");
    const archiveCard = await openCustomise(page, "@fieldwork.archive");
    await expect(archiveCard).toContainText("Access expired");
    await expect(page.locator('.cs-summary-row[data-account="@fieldwork.archive"]')).toContainText("Blocked");
    await expect(page.locator('.cs-summary-row[data-account="@fieldwork.coffee"]')).toContainText("Eligible");
    await expect(composer.getByRole("button", { name: "Schedule", exact: true })).toBeDisabled();

    await composer
      .locator(".cs-account-card", { hasText: "@fieldwork.archive" })
      .getByRole("button", { name: "Reconnect @fieldwork.archive" })
      .click();
    await expect(archiveCard).not.toContainText("Access expired");
    await expect(page.locator('.cs-summary-row[data-account="@fieldwork.archive"]')).toContainText("Eligible");
    await expect(page.locator('.cs-summary-row[data-account="@fieldwork.coffee"]')).toContainText("Eligible");
    await expect(page.getByRole("button", { name: "Reconnect @fieldwork.archive" })).toHaveCount(0);
  });

  test("renaming an account externally requires confirmation and never silently reassigns work", async ({
    page,
  }) => {
    await freshFixture(page, "ripple-coffee");
    await openComposerItem(page, "Cold brew launch");
    const sheet = await openSimulation(page);
    await sheet.getByRole("button", { name: "Rename @fieldwork.coffee externally" }).click();
    await closeSimulation(page);
    const composer = page.getByRole("region", { name: "Content composer" });
    await expect(composer).toContainText("@fieldwork.coffee.moved");
    const movedCard = await openCustomise(page, "@fieldwork.coffee.moved");
    await expect(movedCard).toContainText("Account identity changed");
    await expect(page.locator(".cs-preview-card")).toContainText("Account identity changed");
    await expect(page.locator(".cs-preview-card")).toContainText("Work stays bound to the previous account until confirmed");
    await page
      .getByRole("button", { name: "Confirm changed external account" })
      .first()
      .click();
    await expect(movedCard).not.toContainText("Account identity changed");
    await expect(page.locator(".cs-preview-card")).not.toContainText("Work stays bound");
  });

  test("save draft without accounts or schedule survives reload; failed save keeps edits and retries", async ({
    page,
  }) => {
    await freshFixture(page, "ripple-coffee");
    await page.getByRole("button", { name: "New content" }).click();
    await page.getByLabel("Caption", { exact: true }).fill("A draft with only a caption.");
    await expect(page.locator(".cs-save-state")).toContainText("Saved");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.locator(".cs-alert-success")).toContainText("Draft saved");
    await expect(page).toHaveURL(/edit=/);

    const saved = await page.evaluate(() => {
      const raw = localStorage.getItem("kasitek-lab:marketing:growth:labs");
      const state = JSON.parse(raw!);
      const item = state.deliverables.find((entry: { body: string }) => entry.body === "A draft with only a caption.");
      return { targets: item.editorial.targets.length, campaignId: item.campaignId, date: item.scheduledDate };
    });
    expect(saved).toEqual({ targets: 0, campaignId: null, date: "" });

    await page.reload();
    await expect(page.getByLabel("Caption", { exact: true })).toHaveValue("A draft with only a caption.");
    await expect(page.getByRole("button", { name: "Request review" })).toBeDisabled();

    // Storage failure preserves the in-memory edit and shows a failed state.
    await page.evaluate(() => {
      const original = Storage.prototype.setItem;
      (window as unknown as { __restoreSetItem?: () => void }).__restoreSetItem = () => {
        Storage.prototype.setItem = original;
      };
      Storage.prototype.setItem = function () {
        throw new DOMException("Quota exceeded", "QuotaExceededError");
      };
    });
    await page.getByLabel("Caption", { exact: true }).fill("Caption kept during storage failure.");
    await expect(page.locator(".cs-save-state")).toContainText("Save failed");
    await expect(page.getByLabel("Caption", { exact: true })).toHaveValue("Caption kept during storage failure.");
    await page.evaluate(() => (window as unknown as { __restoreSetItem: () => void }).__restoreSetItem());
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(page.locator(".cs-save-state")).toContainText("Saved");
  });

  test("stale tab conflicts keep edits and let the user overwrite or reload", async ({
    page,
    context,
  }) => {
    await freshFixture(page, "ripple-coffee");
    await openComposerItem(page, "Cold brew launch");
    const other = await context.newPage();
    await other.goto(
      `${LAB}/growth/content?view=content&selected=coffee_draft_cold_brew&edit=coffee_draft_cold_brew`,
    );
    await expect(other.getByLabel("Caption", { exact: true })).toHaveValue(/Cold brew season/);

    await page.getByLabel("Caption", { exact: true }).fill("Saved in the first tab.");
    await expect(page.locator(".cs-save-state")).toContainText("Saved");
    await expect(other.locator(".cs-save-state")).toContainText("Conflict");

    await other.getByLabel("Caption", { exact: true }).fill("Second tab keeps this edit.");
    await expect(other.locator(".cs-save-state")).toContainText("Conflict");
    await expect(other.getByLabel("Caption", { exact: true })).toHaveValue("Second tab keeps this edit.");
    await other.getByRole("button", { name: "Save anyway" }).click();
    await expect(other.locator(".cs-save-state")).toContainText("Saved");
    const stored = await other.evaluate(() => {
      const state = JSON.parse(
        localStorage.getItem("kasitek-lab:marketing:growth:labs")!,
      );
      return state.deliverables.find(
        (entry: { id: string }) => entry.id === "coffee_draft_cold_brew",
      ).body;
    });
    expect(stored).toBe("Second tab keeps this edit.");
    await other.close();
  });

  test("schedule summary, review flow, idempotent scheduling and simulated publishing", async ({
    page,
  }) => {
    const external: string[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (!["127.0.0.1", "localhost"].includes(url.hostname)) external.push(request.url());
    });
    await freshFixture(page, "ripple-coffee");
    await openComposerItem(page, "Cold brew launch");
    const composer = page.getByRole("region", { name: "Content composer" });

    // Context summary and timing.
    await page.getByLabel("Target date").fill("2026-12-22");
    await page.getByLabel("Time · Africa/Johannesburg").fill("10:00");
    await expect(page.locator(".cs-context-row")).toContainText("Date · Tue, 22 Dec 2026 10:00");

    // Review requires content; cold brew has copy, title, media and accounts.
    await page.getByRole("button", { name: "Request review" }).click();
    await expect(page.locator(".cs-alert-success")).toContainText("Submitted for review");
    await expect(page.locator(".cs-schedule-summary")).toContainText("Awaiting review");
    await page.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(page.locator(".cs-alert-success")).toContainText("Approved");
    await expect(page.locator(".cs-schedule-summary")).toContainText("Approved");
    await expect(page.locator(".cs-summary-row")).toHaveCount(2);
    await expect(page.locator(".cs-summary-row").first()).toContainText("Africa/Johannesburg");
    await expect(page.locator(".cs-summary-row").first()).toContainText("22 Dec");
    await expect(composer.getByRole("button", { name: "Schedule", exact: true })).toBeEnabled();

    await composer.getByRole("button", { name: "Schedule", exact: true }).evaluate((button) => {
      const element = button as HTMLButtonElement;
      element.click();
      element.click();
    });
    await expect(page.locator(".cs-alert-success")).toContainText("Scheduled");
    await expect(composer.getByRole("button", { name: "Scheduled", exact: true })).toBeDisabled();

    const countAttempts = () =>
      page.evaluate(() => {
        const state = JSON.parse(
          localStorage.getItem("kasitek-lab:marketing:growth:labs")!,
        );
        return state.delivery.attempts.filter(
          (attempt: { deliverableId: string }) => attempt.deliverableId === "coffee_draft_cold_brew",
        ).length;
      });
    expect(await countAttempts()).toBe(2);

    // Reload must not create another job.
    await page.reload();
    await expect(page.getByRole("region", { name: "Content composer" })).toBeVisible();
    expect(await countAttempts()).toBe(2);
    await expect(composer.getByRole("button", { name: "Scheduled", exact: true })).toBeDisabled();

    // Advance deterministic time to publish the queued targets.
    await page.getByRole("button", { name: "← Back" }).click();
    await advanceClock(page, "+1 day", 3);
    await advanceClock(page, "+1 hour");
    await page.getByRole("tab", { name: "Publishing" }).click();
    await expect(page.locator(".cs-view")).toContainText("Cold brew launch");
    await expect(page.locator(".cs-view")).toContainText("Published");
    await expect(page.locator(".cs-view")).toContainText("simulated receipt, not provider-confirmed");
    expect(await countAttempts()).toBe(2);
    expect(external).toEqual([]);
  });

  test("same composer carries calendar, series and campaign context and lets it be removed", async ({
    page,
  }) => {
    await freshFixture(page, "ripple-coffee");
    await page.getByRole("tab", { name: "Calendar" }).click();
    await page.getByRole("button", { name: "Add content on 2026-12-22" }).click();
    await expect(page.locator(".cs-context-row")).toContainText("Date · Tue, 22 Dec 2026 09:00");
    await expect(page.getByLabel("Target date")).toHaveValue("2026-12-22");
    await expect(page.getByLabel(/^Time · /)).toHaveValue("09:00");
    await page.getByRole("button", { name: "Remove date context" }).click();
    await expect(page.locator(".cs-context-row")).toHaveCount(0);
    await expect(page.getByLabel("Target date")).toHaveValue("");
    await expect(page.getByLabel(/^Time · /)).toHaveValue("");
    await page.getByRole("button", { name: "← Back" }).click();

    await page.getByRole("tab", { name: "Series" }).click();
    await page.getByRole("button", { name: "Draft edition" }).first().click();
    await expect(page.locator(".cs-context-row")).toContainText("Series · Monday Menu");
    await expect(page.locator(".cs-context-row")).toContainText("Date ·");
    await page.getByRole("button", { name: "Remove series context" }).click();
    await expect(page.locator(".cs-context-row")).not.toContainText("Series ·");
    await page.getByRole("button", { name: "← Back" }).click();

    await page.goto(`${LAB}/growth/campaigns/camp_christmas_launch?stage=Content`);
    await expect(page.locator(".lab-content")).toBeVisible();
    await page.getByRole("button", { name: "Create content" }).first().click();
    await page.getByRole("button", { name: /Social post/ }).click();
    await expect(page.locator(".cs-context-row")).toContainText("Campaign ·");
    await page.getByRole("button", { name: "Remove campaign context" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Unlink", exact: true }).click();
    await expect(page.locator(".cs-context-row")).toHaveCount(0);
  });

  test("media library supports upload progress, retry, alt text, templates, archive impact and video fixtures", async ({
    page,
  }) => {
    await freshFixture(page, "ripple-coffee");
    await page.getByRole("button", { name: "New content" }).click();
    const composer = page.getByRole("region", { name: "Content composer" });

    // Persistent library is replaced by selected thumbnails and a dialog picker.
    await expect(composer.locator(".cs-media-library")).toHaveCount(0);
    await expect(composer.locator(".cs-quick-media")).toContainText("No media selected");

    // Failed upload then retry from the composer.
    const uploadInput = page.getByLabel("Upload media");
    await uploadInput.setInputFiles({
      name: "fail-photo.png",
      mimeType: "image/png",
      buffer: Buffer.from("not-a-real-png"),
    });
    await expect(composer).toContainText("Upload failed");
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(composer).toContainText("Uploaded");

    const mediaDialog = await openMediaPicker(page);
    await expect(page.locator(".cs-media-library")).toHaveCount(1);

    // Template reuse fills caption and media.
    await mediaDialog.getByRole("button", { name: "Weekend ritual" }).click();
    await expect(page.getByLabel("Caption", { exact: true })).toHaveValue(/slower morning/);

    // Alt text edit.
    const altInput = mediaDialog.getByLabel("Alt text for Morning ritual · pour-over");
    await altInput.fill("Sunlit pour-over on the counter");
    await expect(altInput).toHaveValue("Sunlit pour-over on the counter");

    // Video fixture appears with poster and duration, without a large binary.
    await mediaDialog.getByLabel("Upload media").setInputFiles({
      name: "clip.mp4",
      mimeType: "video/mp4",
      buffer: Buffer.from("fake-video-bytes"),
    });
    await expect(mediaDialog).toContainText("Uploaded");
    await mediaDialog.getByRole("tab", { name: "Videos" }).click();
    await expect(mediaDialog.locator(".cs-media-grid")).toContainText("clip.mp4");
    await expect(mediaDialog.locator(".cs-media-grid")).toContainText("0:15");

    await mediaDialog.getByRole("tab", { name: "Brand" }).click();
    await expect(mediaDialog.locator(".cs-media-grid")).toContainText("Fieldwork Coffee wordmark");

    // Archive impact confirmation.
    await mediaDialog.getByRole("tab", { name: "All", exact: true }).click();
    await mediaDialog
      .locator(".cs-media-card")
      .filter({ hasText: "Morning ritual · pour-over" })
      .getByRole("button", { name: "Archive" })
      .click();
    const archiveDialog = page.getByRole("dialog", { name: "Archive media" });
    await expect(archiveDialog).toContainText("Existing content keeps this asset");
    await archiveDialog.getByRole("button", { name: "Cancel" }).click();
    await expect(archiveDialog).toHaveCount(0);
    await closeMediaPicker(page);

    const storageSize = await page.evaluate(() => {
      const raw = localStorage.getItem("kasitek-lab:marketing:growth:labs") ?? "";
      return raw.length;
    });
    expect(storageSize).toBeLessThan(400_000);
  });
});

test.describe("Vessel client review and mobile composer", () => {
  test("Vessel client fixture approves through the shared review flow", async ({ page }) => {
    await freshFixture(page, "vessel-harbor", "owner");
    await openComposerItem(page, "Harbor holiday edit");
    await expect(page.locator(".cs-page")).toContainText("Awaiting review by Aisha Patel");
    await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "← Back" }).click();

    await setActor(page, "client");
    await openComposerItem(page, "Harbor holiday edit");
    await page.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(page.locator(".cs-alert-success")).toContainText("Approved");
    await page.getByRole("button", { name: "← Back" }).click();
    await expect(page.getByRole("region", { name: "Upcoming work" })).toContainText("Harbor holiday edit");
    await page.getByRole("tab", { name: "Library" }).click();
    await expect(page.getByRole("heading", { name: "Access denied" })).toBeVisible();
  });

  test("390px composer keeps media and caption in the first viewport and has no horizontal overflow", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await freshFixture(page, "ripple-coffee");
    await page.getByRole("button", { name: "New content" }).click();
    const caption = page.getByLabel("Caption", { exact: true });
    await expect(caption).toBeVisible();
    const captionBox = await caption.boundingBox();
    expect(captionBox).not.toBeNull();
    expect(captionBox!.y).toBeLessThan(844);
    expect(captionBox!.y + Math.min(captionBox!.height, 120)).toBeLessThanOrEqual(844);
    const quickMedia = page.locator(".cs-quick-media");
    await expect(quickMedia).toBeVisible();
    const mediaBox = await quickMedia.boundingBox();
    expect(mediaBox!.y).toBeLessThan(captionBox!.y);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(2);

    await page.getByRole("checkbox", { name: "Instagram @fieldwork.coffee" }).check();
    await page.getByRole("tab", { name: "Preview", exact: true }).click();
    await expect(page.locator(".cs-preview-panel")).toBeVisible();
    const previewOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(previewOverflow).toBeLessThanOrEqual(2);

    await page.setViewportSize({ width: 320, height: 844 });
    await page.getByRole("tab", { name: "Edit", exact: true }).click();
    const narrowOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(narrowOverflow).toBeLessThanOrEqual(2);
  });

  test("QA01 cold brew walkthrough links the draft and opens it from Content, Calendar and Campaigns", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await freshFixture(page, "ripple-coffee");
    await page.getByRole("button", { name: "New content" }).click();

    // Start with a photo and caption without accounts, campaign or schedule.
    const picker = await openMediaPicker(page);
    await picker.getByRole("button", { name: "Select Morning ritual · pour-over" }).click();
    await closeMediaPicker(page);
    await page.getByLabel("Caption", { exact: true }).fill("Cold brew, slow mornings.");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page).toHaveURL(/edit=/);

    // Reload preserves the draft.
    await page.reload();
    const composer = page.getByRole("region", { name: "Content composer" });
    await expect(composer).toBeVisible();
    await expect(page.getByLabel("Caption", { exact: true })).toHaveValue("Cold brew, slow mornings.");

    // Link the draft to a launch and date for the calendar entry.
    await page.getByLabel("Internal title").fill("Cold brew walkthrough");
    await page.locator("summary", { hasText: "Campaign & series" }).click();
    await selectVisibleOption(page.getByLabel("Campaign"), "Christmas Collection Launch");
    const linkDialog = page.getByRole("dialog");
    await expect(linkDialog).toContainText("Keeps the same ID, edit history, comments and existing schedule");
    await linkDialog.getByRole("button", { name: "Link to campaign", exact: true }).click();
    await expect(page.locator(".cs-context-row")).toContainText("Campaign · Christmas Collection Launch");
    await page.getByLabel("Target date").fill("2026-12-22");

    // Add two Instagram accounts and a Facebook Page deliberately.
    const igCoffee = page.getByRole("checkbox", { name: "Instagram @fieldwork.coffee" });
    const igRoastery = page.getByRole("checkbox", { name: "Instagram @fieldwork.roastery" });
    const fbPage = page.getByRole("checkbox", { name: "Facebook Page Fieldwork Coffee Page" });
    await igCoffee.check();
    await igRoastery.check();
    await fbPage.check();
    await expect(page.locator(".cs-preview-tab")).toHaveCount(3);
    await expect(page.locator(".cs-summary-row")).toHaveCount(3);

    // Customize different crops and verify every destination preview.
    const coffeeCard = await openCustomise(page, "@fieldwork.coffee");
    await selectVisibleOption(coffeeCard.getByLabel("Crop for @fieldwork.coffee"), "1:1");
    const roasteryCard = await openCustomise(page, "@fieldwork.roastery");
    await selectVisibleOption(roasteryCard.getByLabel("Crop for @fieldwork.roastery"), "4:5");
    const pageCard = await openCustomise(page, "Fieldwork Coffee Page");
    await selectVisibleOption(pageCard.getByLabel("Format for Fieldwork Coffee Page"), "Link card");
    await selectVisibleOption(pageCard.getByLabel("Crop for Fieldwork Coffee Page"), "1.91:1");
    await pageCard.getByLabel("Link for Fieldwork Coffee Page").fill("https://fieldwork.coffee/cold-brew");

    await page.getByRole("tab", { name: "Preview", exact: true }).click();
    await page.getByRole("tab", { name: /@fieldwork.coffee/ }).click();
    const coffeePreview = page.locator('.cs-preview-card[data-account="@fieldwork.coffee"]');
    await expect(coffeePreview).toHaveAttribute("data-crop", "1:1");
    await expect(coffeePreview).toHaveAttribute("data-format", "Feed");
    await expect(coffeePreview).toContainText("Cold brew, slow mornings.");

    await page.getByRole("tab", { name: /@fieldwork.roastery/ }).click();
    const roasteryPreview = page.locator('.cs-preview-card[data-account="@fieldwork.roastery"]');
    await expect(roasteryPreview).toHaveAttribute("data-crop", "4:5");
    await expect(roasteryPreview).toHaveAttribute("data-format", "Feed");

    await page.getByRole("tab", { name: /Fieldwork Coffee Page/ }).click();
    const fbPreview = page.locator('.cs-preview-card[data-account="Fieldwork Coffee Page"]');
    await expect(fbPreview).toHaveAttribute("data-format", "Link card");
    await expect(fbPreview).toHaveAttribute("data-crop", "1.91:1");
    await expect(fbPreview.locator(".cs-fb-card")).toBeVisible();
    await expect(fbPreview).toContainText("fieldwork.coffee");

    // Remove Facebook from preview and schedule, then re-add deliberately.
    await page.getByRole("tab", { name: "Edit", exact: true }).click();
    const facebookCard = await openCustomise(page, "Fieldwork Coffee Page");
    await facebookCard.getByRole("button", { name: /Remove Fieldwork Coffee Page/ }).click();
    await expect(page.locator(".cs-preview-tab")).toHaveCount(2);
    await expect(page.locator(".cs-summary-row")).toHaveCount(2);
    await expect(page.locator(".cs-preview-panel")).not.toContainText("Fieldwork Coffee Page");
    await fbPage.check();
    await expect(page.locator(".cs-preview-tab")).toHaveCount(3);
    const reAddedFacebook = await openCustomise(page, "Fieldwork Coffee Page");
    await expectSelectedOption(reAddedFacebook.getByLabel("Format for Fieldwork Coffee Page"), "Page post");
    await selectVisibleOption(reAddedFacebook.getByLabel("Format for Fieldwork Coffee Page"), "Link card");
    await selectVisibleOption(reAddedFacebook.getByLabel("Crop for Fieldwork Coffee Page"), "1.91:1");
    await reAddedFacebook.getByLabel("Link for Fieldwork Coffee Page").fill("https://fieldwork.coffee/cold-brew");
    await expect(page.locator(".cs-summary-row")).toHaveCount(3);

    // Save, then open the same draft from Content, Calendar and Campaigns.
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.locator(".cs-alert-success")).toContainText("Draft saved");
    await page.getByRole("button", { name: "← Back" }).click();

    await openComposerItem(page, "Cold brew walkthrough");
    await expect(page.getByLabel("Caption", { exact: true })).toHaveValue("Cold brew, slow mornings.");
    await page.getByRole("button", { name: "← Back" }).click();

    await page.getByRole("tab", { name: "Calendar" }).click();
    await expect(page.locator(".cs-view-head h2")).toHaveText("Calendar");
    await page
      .locator(".editorial-row")
      .filter({ hasText: "Cold brew walkthrough" })
      .getByRole("button", { name: /^Cold brew walkthrough/ })
      .click();
    await expect(composer).toBeVisible();
    await page.getByRole("button", { name: "← Back" }).click();

    await page.goto(`${LAB}/growth/campaigns/camp_christmas_launch?stage=Content`);
    await expect(page.locator(".lab-content")).toBeVisible();
    await expect(page.locator(".lab-content")).toContainText("Cold brew walkthrough");
    await page.getByRole("button", { name: "Open Cold brew walkthrough" }).click();
    await expect(composer).toBeVisible();
    await expect(page.locator(".cs-context-row")).toContainText("Campaign · Christmas Collection Launch");

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(2);
  });
});

test("LinkedIn document preview preserves cover order and expands a mobile caption", async ({ page }) => {
  await freshFixture(page, "ripple-coffee");
  await page.getByRole("button", { name: "New content" }).click();
  await page.getByLabel("Caption", { exact: true }).fill("Summer roastery notes. ".repeat(9) + "Last page");
  await page.getByRole("checkbox", { name: /LinkedIn Fieldwork Coffee/ }).check();
  await selectVisibleOption(page.getByLabel("Format for Fieldwork Coffee Co."), "Document");
  const picker = await openMediaPicker(page);
  await picker.getByRole("button", { name: "Select Morning ritual · pour-over" }).click();
  await picker.getByRole("button", { name: "Select Iced pour-over close-up" }).click();
  await closeMediaPicker(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("tab", { name: "Preview", exact: true }).click();
  const preview = page.locator('.cs-preview-card[data-format="Document"]');
  await expect(preview.getByLabel("Document page order")).toContainText("Cover · 1.");
  await expect(preview.getByLabel("Document page order")).toContainText("Page 2.");
  await expect(preview).not.toContainText("Last page");
  await preview.getByRole("button", { name: "More", exact: true }).click();
  await expect(preview).toContainText("Last page");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(2);
});
