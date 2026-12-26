import { test, expect, type Page } from "@playwright/test";
import { signInSeeded } from "./helpers";
import { selectVisibleOption } from "./select-controls";

test.use({ baseURL: "http://127.0.0.1:3024" });

async function openFormatComposer(page: Page, formatLabel: string) {
  await signInSeeded(page);
  await page.goto("/growth/content");
  await page.getByRole("button", { name: "Create content" }).first().click();
  await page.getByRole("button", { name: formatLabel }).first().click();
}

test("article formatting uses selected text and renders a heading", async ({ page }) => {
  await signInSeeded(page);
  await page.goto("/growth/content");
  await page.getByRole("button", { name: "Create content" }).first().click();
  await page.getByText("Format requirements", { exact: true }).click();
  await expect(page.getByText("Manual completion", { exact: false }).first()).toBeVisible();
  await page.locator("button", { hasText: "SEO buying guides" }).click();
  const body = page.getByRole("textbox", { name: "Body", exact: true });
  await body.fill("Summer menu");
  await body.press("Control+a");
  await page.getByRole("button", { name: "Heading", exact: true }).click();
  await expect(body).toHaveValue("## Summer menu\n");
  await expect(page.getByRole("heading", { name: "Summer menu", exact: true })).toBeVisible();
});

test("blog blocks invalid slug, renders search preview, and accepts corrected draft", async ({
  page,
}) => {
  await openFormatComposer(page, "Blog post");
  await expect(page.getByLabel("Channel capability")).toContainText("blog · cms · Article");
  await page.getByLabel("Internal title").fill("Autumn roast guide");
  await page.getByLabel("Author").fill("Maya");
  await page.getByLabel("Slug").fill("Invalid Slug");
  await page.getByRole("textbox", { name: "Body", exact: true }).fill("Pour-over basics");
  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect(page.getByRole("alert")).toContainText(/slug/i);
  await page.getByLabel("Slug").fill("autumn-roast-guide");
  await expect(page.getByText("autumn-roast-guide", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("social draft previews content and blocks submission until caption and media are set", async ({
  page,
}) => {
  await openFormatComposer(page, "Social post Organic feed posts");
  await expect(page.getByLabel("Content composer")).toBeVisible();
  const submit = page.getByRole("button", { name: "Request review" });
  await expect(submit).toBeDisabled();
  const accountCheck = page.getByLabel("Accounts").getByRole("checkbox", { name: /Instagram/i }).first();
  if (!(await accountCheck.isChecked())) await accountCheck.check();
  await page.getByPlaceholder("Write a caption").fill("Fresh single-origin drop");
  await page.getByLabel("Internal title").fill("Single origin post");
  await page.getByRole("button", { name: "Browse media" }).click();
  const mediaDialog = page.getByRole("dialog", { name: "Media library" });
  await mediaDialog.getByRole("button", { name: /^Select / }).first().click();
  await mediaDialog.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("complementary", { name: "Preview" })).toContainText("Fresh single-origin drop");
});

test("email validates reply-to, toggles mobile and desktop preview, and runs test preview", async ({
  page,
}) => {
  await openFormatComposer(page, "Email Broadcast emails");
  await expect(page.getByLabel("Channel capability")).toContainText("email · verified_sender · Broadcast");
  await page.getByLabel("Internal title").fill("Weekend roast note");
  await page.getByLabel("Subject").fill("Fresh lots this Friday");
  await page.getByLabel("Sender").fill("Fieldwork Coffee");
  await page.getByLabel("Reply to").fill("not-an-email");
  await page.getByRole("textbox", { name: "Body", exact: true }).fill("Hi {{name}}, taste our new lots.");
  await page.getByRole("button", { name: "Desktop", exact: true }).click();
  await expect(page.getByRole("button", { name: "Desktop", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect(page.getByRole("alert")).toContainText(/reply-to/i);
  await page.getByLabel("Reply to").fill("hello@example.test");
  await page.getByRole("button", { name: "Test preview" }).click();
  await expect(page.getByLabel("Test preview card")).toContainText("Simulated test");
  await expect(page.getByText(/No silent fallback/i)).toBeVisible();
  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("whatsapp supports template, language, buttons, test preview, and batch review invalidation", async ({
  page,
}) => {
  await openFormatComposer(page, "WhatsApp broadcast");
  await expect(page.getByLabel("Channel capability")).toContainText(
    "whatsapp · business_account · Template",
  );
  await page.getByLabel("Internal title").fill("VIP drop alert");
  // Initially blocked because no template is selected.
  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect(page.getByRole("alert").first()).toContainText(/template/i);
  // Draft stays saveable while blocked.
  await page.getByRole("button", { name: "Save draft" }).click();
  await openFormatComposer(page, "WhatsApp broadcast");
  await page.getByLabel("Internal title").fill("VIP drop alert");

  const templateSelect = page.getByLabel("Approved WhatsApp template");
  await selectVisibleOption(templateSelect, /bfcm_vip_early_access/);
  await selectVisibleOption(page.getByLabel("Template language"), "English (ZA)");
  await page
    .getByRole("textbox", { name: "Body", exact: true })
    .fill("Hi {{name}}, Reply BOOK to reserve.");
  await page.getByLabel("Call to action").fill("View offer");
  await page.getByLabel("Destination URL").fill("https://example.test/vip");

  await expect(page.getByText("Reply BOOK", { exact: false }).first()).toBeVisible();
  await expect(page.getByText("URL", { exact: true }).first()).toBeVisible();

  await page.getByRole("button", { name: "Test preview" }).click();
  await expect(page.getByLabel("Test preview card")).toContainText("bfcm_vip_early_access");

  // Submitting before confirming batch review is blocked.
  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect(page.getByRole("alert").last()).toContainText(/batch review/i);

  // Confirm batch review.
  await page.getByRole("button", { name: "Confirm batch review" }).click();
  await expect(page.getByRole("main").getByText("Batch review confirmed")).toBeVisible();

  // Changing language invalidates batch review immediately.
  await selectVisibleOption(page.getByLabel("Template language"), "isiZulu (ZA)");
  await expect(page.getByRole("alert").filter({ hasText: /Batch review invalidated/i })).toBeVisible();

  // Re-confirm after reviewing updated language, then submit.
  await page.getByRole("button", { name: "Confirm batch review" }).click();
  await expect(page.getByRole("main").getByText("Batch review confirmed")).toBeVisible();
  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect(page.getByText("Batch review invalidated")).toHaveCount(0);
});

test("landing page blocks invalid URL, updates checklist, and accepts corrected draft", async ({
  page,
}) => {
  await openFormatComposer(page, "Landing page");
  await expect(page.getByLabel("Channel capability")).toContainText(
    "landing_page · handoff · Handoff",
  );
  await page.getByLabel("Internal title").fill("Summer offer page");
  await page.getByLabel("Headline").fill("Summer roast club");
  await page.getByRole("textbox", { name: "Body", exact: true }).fill("Save 20% this month.");
  await page.getByLabel("Destination URL").fill("https://");
  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect(page.getByRole("alert")).toContainText(/destination/i);
  await page.getByLabel("Destination URL").fill("https://example.test/summer");
  await expect(page.getByText("Destination URL ready")).toBeVisible();
  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("paid ad blocks missing placement, previews paused export, and accepts corrected draft", async ({
  page,
}) => {
  await openFormatComposer(page, "Paid ad");
  await expect(page.getByLabel("Channel capability")).toContainText("ad · ad_account · Creative");
  await page.getByLabel("Internal title").fill("Meta coffee creative");
  await page.getByLabel("Headline").fill("Morning pour-over kit");
  await page.getByRole("textbox", { name: "Body", exact: true }).fill("Free local delivery.");
  await page.getByRole("textbox", { name: "Targeting" }).fill("Cape Town coffee drinkers");
  await page.getByLabel("Destination URL").fill("https://example.test/kit");
  await expect(page.getByText(/Paused export only/i).first()).toBeVisible();
  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect(page.getByRole("alert")).toContainText(/placement/i);
  await selectVisibleOption(page.getByLabel("Placement"), "Feed");
  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("whatsapp blocks scheduling when recipients are zero or sender is disconnected", async ({
  page,
}) => {
  await signInSeeded(page);
  await page.goto("/growth/content");
  await page.evaluate(() => {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key) continue;
      const raw = window.localStorage.getItem(key);
      if (!raw || !raw.includes('"delivery"') || !raw.includes('"connections"')) continue;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.delivery?.contacts)) {
        for (const contact of parsed.delivery.contacts) contact.consent = false;
      }
      if (Array.isArray(parsed.connections)) {
        for (const conn of parsed.connections) {
          if (conn.format === "whatsapp") conn.status = "disconnected";
        }
      }
      window.localStorage.setItem(key, JSON.stringify(parsed));
    }
  });
  await page.reload();
  await page.getByRole("button", { name: "Create content" }).first().click();
  await page.getByRole("button", { name: /WhatsApp broadcast/i }).first().click();
  await expect(page.getByText("Sender disconnected — scheduling blocked")).toBeVisible();
  await expect(page.getByText("No eligible recipients — scheduling blocked")).toBeVisible();
  await expect(page.getByText(/No silent fallback/i)).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm batch review" })).toBeDisabled();
  // Safe draft path remains available even when blocked.
  await page.getByLabel("Internal title").fill("Blocked WA draft");
  await page.getByRole("button", { name: "Save draft" }).click();
});
