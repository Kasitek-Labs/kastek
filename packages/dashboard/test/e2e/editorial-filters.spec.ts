import { expect, test } from "@playwright/test";
import { signInSeeded } from "./helpers";

for (const route of ["/growth/content", "/agency/clients/labs/content"]) {
  test(`content status survives reload and clears via keyboard on ${route}`, async ({ page }) => {
    await signInSeeded(page);
    await page.goto("http://127.0.0.1:3024" + route);
    const status = page.getByRole("combobox", { name: "Filter content by status" });
    await status.click();
    await page.getByRole("option", { name: "In review", exact: true }).click();
    await expect(page).toHaveURL(/status=needs_review/);
    await page.reload();
    await expect(status).toHaveText("In review");
    await status.press("Enter");
    await page.getByRole("option", { name: "All statuses" }).press("Enter");
    await expect(status).toHaveText("All statuses");
    await expect(page).not.toHaveURL(/[?&]status=/);
  });
}
