import { createRequire } from "node:module";

const require = createRequire(new URL("../packages/dashboard/package.json", import.meta.url));
const { chromium } = require("@playwright/test");
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(15000);
  for (const [port, path, expected] of [
    [3031, "/", "/agency/overview"],
    [3031, "/growth/workspace", "/agency/overview"],
    [3030, "/agency/clients", "/growth/campaigns"],
    [3032, "/agency/overview", "/agency/overview"],
    [3032, "/", "/growth/campaigns"],
    [3030, "/", "/growth/campaigns"],
  ]) {
    const origin = "http://127.0.0.1:" + port;
    await page.goto(origin + path);
    await page.waitForURL(origin + expected);
    await page.locator(".lab-content").first().waitFor();
    console.log(page.url());
  }
  await page.getByRole("button", { name: /Switch product/ }).first().click();
  await page.getByRole("menuitem", { name: /Agency/ }).click();
  await page.waitForURL("http://127.0.0.1:3031/agency/overview");
  await page.locator(".lab-content").first().waitFor();
  console.log("Switched to", page.url());
} finally {
  await browser.close();
}
