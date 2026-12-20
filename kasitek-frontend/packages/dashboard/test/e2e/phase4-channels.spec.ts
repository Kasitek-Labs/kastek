import { test, expect } from "@playwright/test";
import { signInSeeded } from "./helpers";

test.use({ baseURL: "http://127.0.0.1:3024" });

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
