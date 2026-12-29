import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { chromium } from "playwright";

test("shared picker saves effort, preserves it across opening, and clears it on plain models", { timeout: 30_000 }, async () => {
  const socket = createServer();
  await new Promise((resolve) => socket.listen(0, "127.0.0.1", resolve));
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", String(port), "--strictPort", "--force"], { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
  server.stderr.on("data", (chunk) => console.error(String(chunk)));
  let browser;
  try {
    const origin = `http://127.0.0.1:${port}`;
    for (let attempt = 0; attempt < 80; attempt++) {
      try { if ((await fetch(origin)).ok) break; } catch {}
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    page.setDefaultTimeout(8000);
    page.on("pageerror", (error) => console.error(error.message));
    page.on("console", (message) => { if (message.type() === "error") console.error(message.text()); });
    await page.goto(`${origin}/tests/fixtures/model-picker/`, { waitUntil: "domcontentloaded", timeout: 15000 });
    await page.getByRole("button", { name: /^Model: fixture-reasoner/ }).click();
    await page.getByRole("radio", { name: "High", exact: true }).click();
    await page.waitForFunction(() => JSON.parse(document.querySelector('[data-testid="selection"]').textContent).reasoningEffort === "high");
    assert.equal(await page.getByTestId("writes").textContent(), "1");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /^Model: fixture-reasoner/ }).click();
    assert.equal(await page.getByRole("radio", { name: "High", exact: true }).getAttribute("aria-checked"), "true");
    await page.getByRole("option", { name: /fixture-plain/ }).click();
    await page.waitForFunction(() => JSON.parse(document.querySelector('[data-testid="selection"]').textContent).model === "fixture-plain");
    assert.equal(JSON.parse(await page.getByTestId("selection").textContent()).reasoningEffort, undefined);
    assert.equal(await page.getByTestId("writes").textContent(), "2");
    await page.getByRole("button", { name: /^Model: fixture-plain/ }).click();
    assert.equal(await page.getByRole("radio", { name: "High", exact: true }).count(), 0);
    await page.getByRole("option", { name: /fixture-reasoner/ }).click();
    await page.getByRole("radio", { name: "Auto", exact: true }).click();
    assert.equal(JSON.parse(await page.getByTestId("selection").textContent()).reasoningEffort, undefined);
    assert.equal(await page.getByTestId("writes").textContent(), "3");
  } finally {
    await browser?.close();
    server.kill("SIGTERM");
  }
});
