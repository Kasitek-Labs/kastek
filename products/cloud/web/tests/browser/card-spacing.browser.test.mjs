import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { chromium } from "playwright";

test("shared cards keep ordinary padding, compound insets and explicit overrides", { timeout: 30000 }, async () => {
  const socket = createServer();
  await new Promise((resolve) => socket.listen(0, "127.0.0.1", resolve));
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", String(port), "--strictPort", "--force"], { cwd: root, stdio: "ignore" });
  let browser;
  try {
    const origin = `http://127.0.0.1:${port}`;
    for (let attempt = 0; attempt < 80; attempt++) {
      try { if ((await fetch(origin)).ok) break; } catch {}
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    browser = await chromium.launch();
    const page = await browser.newPage();
    await page.goto(`${origin}/tests/fixtures/cards/`, { waitUntil: "domcontentloaded" });
    await page.getByTestId("ordinary").waitFor();
    const measure = () => page.evaluate(() => {
      const inset = (selector) => parseFloat(getComputedStyle(document.querySelector(selector)).paddingLeft);
      return {
        expected: inset('[data-testid="ordinary"]'),
        ordinary: inset('[data-testid="ordinary"]'),
        compound: inset('[data-testid="compound"]'),
        content: inset('[data-testid="compound"] > [data-slot="card-content"]'),
        header: inset('[data-testid="compound"] > [data-slot="card-header"]'),
        footer: inset('[data-testid="compound"] > [data-slot="card-footer"]'),
        flush: inset('[data-testid="flush"]'),
        custom: inset('[data-testid="custom"]'),
        nested: inset('[data-testid="nested"]'),
        nestedChild: inset('[data-testid="nested-child"]'),
      };
    });
    for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport);
      const padding = await measure();
      const frame = await page.evaluate(() => ({
        documentHeight: document.documentElement.scrollHeight,
        viewportHeight: innerHeight,
        portalHeight: document.querySelector("[data-shared-design-portal-root]").getBoundingClientRect().height,
      }));
      assert.equal(frame.portalHeight, 0, "the themed popup host must not create a second app-height box");
      assert.equal(frame.documentHeight, frame.viewportHeight, "app chrome must not scroll with the document");
      assert.ok(padding.ordinary > 0, "ordinary cards must have an inset");
      assert.equal(padding.compound, 0);
      for (const section of ["content", "header", "footer"]) assert.equal(padding[section], padding.expected, section);
      assert.equal(padding.flush, 0);
      assert.equal(padding.custom, 16);
      assert.equal(padding.nested, padding.expected, "nested compound cards must not make their ordinary parent flush");
      assert.equal(padding.nestedChild, 0);
    }
  } finally {
    await browser?.close();
    server.kill("SIGTERM");
  }
});
