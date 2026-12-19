import { createRequire } from "node:module";

const require = createRequire(new URL("../packages/dashboard/package.json", import.meta.url));
const { chromium } = require("@playwright/test");

const browser = await chromium.launch();
try {
  const fresh = await browser.newContext();
  const page = await fresh.newPage();
  page.setDefaultTimeout(15000);

  // Signed-out public entry on each host.
  await page.goto("http://127.0.0.1:3030/");
  await page.waitForURL("http://127.0.0.1:3030/growth");
  await page.getByRole("heading", { level: 1 }).filter({ hasText: "Stay close to" }).waitFor();
  await page.goto("http://127.0.0.1:3030/growth/campaigns");
  await page.waitForURL("http://127.0.0.1:3030/growth");
  await page.goto("http://127.0.0.1:3030/pricing");
  await page.waitForURL("http://127.0.0.1:3030/growth/pricing");
  await page.getByRole("heading", { name: "Plans for every stage." }).waitFor();
  await page.goto("http://127.0.0.1:3030/register");
  await page.waitForURL("http://127.0.0.1:3030/growth/signup");
  await page.goto("http://127.0.0.1:3030/growth");
  await page.getByRole("button", { name: "Try demo" }).click();
  await page.waitForURL("http://127.0.0.1:3030/growth/campaigns");
  await page.locator(".lab-content").first().waitFor();
  console.log(page.url());

  await page.goto("http://127.0.0.1:3031/");
  await page.waitForURL("http://127.0.0.1:3031/agency");
  await page.getByRole("heading", { level: 1 }).filter({ hasText: "A workspace for" }).waitFor();
  await page.goto("http://127.0.0.1:3031/agency/overview");
  await page.waitForURL("http://127.0.0.1:3031/agency");
  await page.goto("http://127.0.0.1:3031/pricing");
  await page.waitForURL("http://127.0.0.1:3031/agency/pricing");
  await page.getByRole("heading", { name: "Plans for your agency." }).waitFor();
  await page.goto("http://127.0.0.1:3031/register");
  await page.waitForURL("http://127.0.0.1:3031/agency/signup");
  await page.goto("http://127.0.0.1:3031/agency");
  await page.getByRole("button", { name: "Try demo" }).click();
  await page.waitForURL("http://127.0.0.1:3031/agency/overview");
  await page.locator(".lab-content").first().waitFor();
  console.log(page.url());

  await page.goto("http://127.0.0.1:3032/");
  await page.waitForURL("http://127.0.0.1:3032/");
  await page.getByRole("heading", { name: "Choose a workspace." }).waitFor();
  await page.goto("http://127.0.0.1:3032/growth/campaigns");
  await page.waitForURL("http://127.0.0.1:3032/");
  await page.goto("http://127.0.0.1:3032/");
  await page.getByRole("button", { name: "Try Growth demo" }).click();
  await page.waitForURL("http://127.0.0.1:3032/growth/campaigns");
  await page.locator(".lab-content").first().waitFor();
  await page.goto("http://127.0.0.1:3032/");
  await page.getByRole("link", { name: "Resume Growth" }).click();
  await page.waitForURL("http://127.0.0.1:3032/growth/campaigns");
  console.log(page.url());
  await fresh.close();

  // Signed-in deep links, aliases and product switching.
  const signedIn = await browser.newContext();
  await signedIn.addInitScript(() => {
    try {
      localStorage.setItem("kasitek:sim-session:v1", "user_enoch");
    } catch {}
  });
  const signedInPage = await signedIn.newPage();
  signedInPage.setDefaultTimeout(15000);
  for (const [port, path, expected] of [
    [3031, "/", "/agency/overview"],
    [3031, "/growth/workspace", "/agency/overview"],
    [3030, "/agency/clients", "/growth/campaigns"],
    [3032, "/agency/overview", "/agency/overview"],
    [3032, "/", "/"],
    [3030, "/", "/growth/campaigns"],
  ]) {
    const origin = "http://127.0.0.1:" + port;
    await signedInPage.goto(origin + path);
    await signedInPage.waitForURL(origin + expected);
    if (port === 3032 && path === "/") {
      await signedInPage.getByRole("heading", { name: "Choose a workspace." }).waitFor();
    } else {
      await signedInPage.locator(".lab-content").first().waitFor();
    }
    console.log(signedInPage.url());
  }
  await signedInPage.goto("http://127.0.0.1:3030/growth/campaigns");
  await signedInPage.locator(".lab-content").first().waitFor();
  await signedInPage.getByRole("button", { name: /Switch product/ }).first().click();
  await signedInPage.getByRole("menuitem", { name: /Agency/ }).click();
  await signedInPage.waitForURL("http://127.0.0.1:3031/agency/overview");
  await signedInPage.locator(".lab-content").first().waitFor();
  console.log("Switched to", signedInPage.url());
  await signedIn.close();
} finally {
  await browser.close();
}
